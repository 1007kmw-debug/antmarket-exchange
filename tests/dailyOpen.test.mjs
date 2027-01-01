import test from 'node:test'
import assert from 'node:assert/strict'
import { createFixture } from './hubFixture.mjs'
import { COIN_BY_ID } from '../src/coins.ts'
import { calcRefChangePct, getCoinRefPrice, kst09SessionDay } from '../src/dailyOpen.ts'
import { createMarket } from '../src/engine.ts'
import { marketQuotes } from '../src/homeMarket.ts'
import { applyMarketSnapshot, applyMarketTick } from '../src/marketSync.ts'

test('kst09SessionDay flips cleanly at KST 09:00 (UTC 00:00)', () => {
  const before = Date.parse('2027-01-02T08:59:59+09:00')
  const atNine = Date.parse('2027-01-02T09:00:00+09:00')
  assert.equal(kst09SessionDay(before), '2027-01-01')
  assert.equal(kst09SessionDay(atNine), '2027-01-02')
  assert.equal(calcRefChangePct(1100, 1000), 10)
  assert.equal(calcRefChangePct(900, 1000), -10)
  assert.equal(calcRefChangePct(1000, 0), 0)
})

test('MarketHub initializes dailyOpen at 0.0%, updates pct against dailyOpen, and resets at KST 09:00', async t => {
  const fx = createFixture(t)
  fx.advanceTime(Date.parse('2027-01-02T08:59:00+09:00') - fx.getNow())
  const user = await fx.createGuest()
  const rngBefore = fx.randomCalls()
  const ws = await fx.connectWs(user)
  const snap = ws.sent.find(m => m.type === 'market.snapshot')
  assert.ok(snap)
  assert.equal(fx.randomCalls(), rngBefore)

  const monSnap = snap.payload.coins.find(c => c.id === 'mon')
  assert.equal(monSnap.dailyOpen, monSnap.price)
  assert.equal(monSnap.changePct, 0)

  // Client sync stores dailyOpen separately without distorting room.mult.
  const clientMarket = createMarket('테스터', () => 0.5, 'ultra-only')
  applyMarketSnapshot(clientMarket, snap.payload, snap.serverTime)
  assert.equal(getCoinRefPrice(clientMarket, 'mon', COIN_BY_ID.mon.basePrice), monSnap.dailyOpen)
  assert.equal(marketQuotes(clientMarket).find(q => q.coin.id === 'mon').pct, 0)

  // Force a live price move (+10% over dailyOpen) and emit a tick.
  const monBase = COIN_BY_ID.mon.basePrice
  const monRoom = fx.hub.market.rooms.mon
  monRoom.mult = (monSnap.dailyOpen * 1.1) / monBase
  ws.drain()
  fx.advanceTime(2000)
  await fx.hub.alarm()
  const tickMsg = ws.sent.find(m => m.type === 'market.tick')
  const monTick = tickMsg.payload.coins.find(c => c.id === 'mon')
  assert.equal(monTick.dailyOpen, monSnap.dailyOpen)
  assert.ok(Math.abs(monTick.changePct - ((monTick.price / monSnap.dailyOpen - 1) * 100)) < 1e-6)

  applyMarketTick(clientMarket, tickMsg.payload, tickMsg.serverTime, { serverAuthoritative: true })
  const quoteAfter = marketQuotes(clientMarket).find(q => q.coin.id === 'mon')
  assert.ok(Math.abs(quoteAfter.pct - monTick.changePct) < 1e-6)

  // Cross KST 09:00 (UTC 00:00) and verify reset persists across restart with saved market state.
  const openRes = await fx.sendApi('orders/open', 'POST', user.cookie, {
    coinId: 'mint', side: 'long', leverage: 1, marginBeans: 10_000
  })
  assert.equal(openRes.status, 200)
  fx.advanceTime(60_000)
  const wsAtNine = await fx.connectWs(user)
  const snapAtNine = wsAtNine.sent.find(m => m.type === 'market.snapshot')
  const monAtNine = snapAtNine.payload.coins.find(c => c.id === 'mon')
  assert.equal(monAtNine.dailyOpen, monAtNine.price)
  assert.ok(monAtNine.dailyOpen > monSnap.dailyOpen)
  assert.equal(monAtNine.changePct, 0)

  await fx.hub.alarm()
  const savedOpen = await fx.checkpoint('daily-open-v1')
  assert.equal(savedOpen.sessionDay, '2027-01-02')
  assert.equal(savedOpen.prices.mon, monAtNine.dailyOpen)

  fx.restart()
  const ws2 = await fx.connectWs(user)
  const snap2 = ws2.sent.find(m => m.type === 'market.snapshot')
  const monAfterReset = snap2.payload.coins.find(c => c.id === 'mon')
  assert.equal(monAfterReset.dailyOpen, savedOpen.prices.mon)
  assert.ok(Math.abs(monAfterReset.changePct - ((monAfterReset.price / savedOpen.prices.mon - 1) * 100)) < 1e-6)
})

test('relisted coin uses its basePrice as dailyOpen and offline fallback uses basePrice', async t => {
  const fx = createFixture(t, { random: () => 0.5 })
  const user = await fx.createGuest()
  const ws = await fx.connectWs(user)
  const bus = fx.hub.market.rooms.latebus
  bus.mult = 1.4
  bus.rugAtSec = bus.phaseElapsed + 0.05
  fx.advanceTime(2000)
  await fx.hub.alarm()
  for (let i = 0; i < 11; i++) {
    fx.advanceTime(2000)
    await fx.hub.alarm()
  }
  const relistMsg = ws.sent.find(m => m.type === 'room.relisted')
  assert.ok(relistMsg)
  const nextCoin = relistMsg.payload.coin
  assert.equal(nextCoin.dailyOpen, COIN_BY_ID[nextCoin.id].basePrice)

  // Offline market with no dailyOpen falls back to basePrice.
  const offline = createMarket('오프라인', () => 0.5, 'ultra-only')
  offline.rooms.mon.phase = 'flying'
  offline.rooms.mon.mult = 1.25
  assert.equal(getCoinRefPrice(offline, 'mon', COIN_BY_ID.mon.basePrice), COIN_BY_ID.mon.basePrice)
  assert.equal(marketQuotes(offline).find(q => q.coin.id === 'mon').pct, 25)
})
