import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { createMarket, stepMarket } from '../src/engine.ts'
import { COIN_BY_ID } from '../src/coins.ts'
import { applyMarketSnapshot, applyMarketTick, applyRoomSnapshot, marketPeakEvent } from '../src/marketSync.ts'
import { getPeakEventState, applyPeakEvent } from '../worker/peakEvents.ts'
import { classifyBreakingEvent, computeBreakingEventTargetDrift } from '../worker/breakingEvents.ts'
import { MarketDynamics, defaults, levels, technicalDrift } from '../worker/marketDynamics.ts'
import { createFixture } from './hubFixture.mjs'

const base = COIN_BY_ID.mon.basePrice
const makeMarket = () => createMarket('test', () => 0.5)

const kst = time => Date.parse('2027-12-31T' + time + ':00+09:00')
for (const [id, start, end, next] of [
  ['bell', '09:00', '09:02', '12:30'],
  ['earnings', '12:30', '12:32', '18:30'],
  ['whale', '18:30', '18:32', '22:30'],
  ['fomc', '22:30', '22:33', '09:00']
]) {
  test('KST peak boundaries and next start for ' + id, () => {
    const before = getPeakEventState(kst(start) - 1)
    assert.equal(before.active, null)
    assert.equal(before.next.id, id)
    assert.equal(before.next.remainingMs, 1)
    const at = getPeakEventState(kst(start))
    assert.equal(at.active.id, id)
    assert.equal(at.active.timeLabel, start)
    assert.equal(at.active.endsAtMs, kst(end))
    assert.equal(at.active.remainingMs, kst(end) - kst(start))
    assert.equal(at.next.timeLabel, next)
    assert.equal(at.next.startsAtMs, kst(next) + (id === 'fomc' ? 86400000 : 0))
    assert.equal(getPeakEventState(kst(end) - 1).active.remainingMs, 1)
    const after = getPeakEventState(kst(end))
    assert.equal(after.active, null)
    assert.equal(after.next.remainingMs, at.next.startsAtMs - kst(end))
    if (id === 'fomc') {
      assert.deepEqual(getPeakEventState(Date.parse('2028-01-01T00:00:00+09:00')).next,
        { ...after.next, remainingMs: 9 * 3600000 })
    }
  })
}

test('date selects both signs and all earnings sectors, with stable choices throughout each event', () => {
  const themes = new Set()
  for (const label of ['12:30', '22:30']) {
    const directions = new Set()
    for (let i = 0; i < 32; i++) {
      const start = kst(label) + i * 86400000
      const event = getPeakEventState(start).active
      const later = getPeakEventState(start + 50000).active
      assert.deepEqual(event, { ...later, remainingMs: later.remainingMs + 50000 })
      directions.add(event.direction)
      if (label === '12:30') {
        assert.equal(event.sectors.length, 1)
        themes.add(event.sectors[0])
      }
      const coin = Object.values(COIN_BY_ID).find(c => event.sectors.includes(c.theme))
      const input = { volMult: 1.45 }
      applyPeakEvent(input, coin, event)
      assert.equal(input.volMult, 1.6)
      assert.equal(Math.sign(input.extraDrift), event.direction === 'up' ? 1 : -1)
    }
    assert.deepEqual(directions, new Set(['up', 'down']))
  }
  assert.equal(themes.size, 4)
})

test('peak scope, risk override, opening waves, end fade and isolated OFF switch', () => {
  const m = createMarket('test', () => .5, 'ultra-only')
  const d = new MarketDynamics()
  const off = new MarketDynamics({ peakEvents: false })
  const bell = getPeakEventState(kst('09:00')).active
  const whale = getPeakEventState(kst('18:30')).active
  const fomc = getPeakEventState(kst('22:30')).active
  for (const coin of m.activeCoins) {
    const room = m.rooms[coin.id]
    const baseline = off.step(room, 0)
    assert.deepEqual(off.step(room, 0, undefined, bell), baseline)
    for (const [event, matched] of [
      [bell, ['semi', 'platform'].includes(coin.theme)],
      [whale, coin.risk === 'high' || coin.theme === 'crypto'],
      [fomc, true]
    ]) {
      const input = d.step(room, 0, undefined, event)
      if (!matched) assert.deepEqual(input, baseline)
      else {
        assert.ok(input.volMult > 1 && input.volMult <= 1.6)
        assert.ok(input.extraDrift)
      }
    }
  }
  const value = (event, remainingMs, id = 'mon') => d.step(m.rooms[id], 0, undefined, { ...event, remainingMs })
  assert.ok(value(bell, 101000).extraDrift < 0)
  assert.ok(value(whale, 104000, 'mars').extraDrift < 0)
  assert.ok(Math.abs(value(fomc, 30000, 'iceday').extraDrift) > Math.abs(value(fomc, 30000).extraDrift))
  assert.ok(Math.abs(value(fomc, 15000).extraDrift) < Math.abs(value(fomc, 30000).extraDrift))
  assert.ok(value(fomc, 1).volMult < 1.000001)
  assert.deepEqual(value(fomc, 0), d.step(m.rooms.mon, 0))
})

test('hub snapshot, live tick and client countdown share the server clock at the opening bell', async t => {
  const fx = createFixture(t)
  const user = await fx.createGuest('테스터')
  fx.advanceTime(kst('09:00') - fx.getNow() - 2000)
  const conn = await fx.connectWs(user)
  const snap = conn.sent.find(msg => msg.type === 'market.snapshot')
  const m = makeMarket()
  applyMarketSnapshot(m, snap.payload, snap.serverTime)
  assert.equal(snap.payload.peakEvent.next.remainingMs, 2000)
  assert.equal(marketPeakEvent(m, snap.serverTime).active, null)
  assert.equal(marketPeakEvent(m, snap.serverTime + 2000).active.id, 'bell')
  fx.advanceTime(2000)
  await fx.hub.alarm()
  const tick = conn.sent.find(msg => msg.type === 'market.tick')
  assert.deepEqual(tick.payload.peakEvent, getPeakEventState(fx.getNow()))
  applyMarketTick(m, tick.payload, tick.serverTime, { serverAuthoritative: true })
  assert.equal(marketPeakEvent(m, tick.serverTime), tick.payload.peakEvent)
  assert.equal(marketPeakEvent(m, kst('09:02')).active, null)
})

test('unchanged 675f120 reference path and RNG sequence with omitted and disabled dynamics', () => {
  for (const off of [false, true]) {
    const d = new MarketDynamics(Object.fromEntries(Object.keys(defaults).map(k => [k, false])))
    let seed = 987, calls = 0
    const random = () => {
      calls++
      return (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32
    }
    const m = createMarket('test', random)
    const hash = createHash('sha256')
    for (let i = 0; i < 2400; i++) {
      stepMarket(m, 0.1, random, off ? r => d.step(r, m.nowSec, 1, null, m.activeEvent) : undefined)
      hash.update(JSON.stringify(m.activeCoins.map(c => {
        const r = m.rooms[c.id]
        return [r.mult, r.candles.at(-1), r.roundNum]
      })))
    }
    assert.equal(calls, 50782)
    assert.equal(hash.digest('hex'), 'ff7138f2fc6ea4ab274e9d5a172aaab4a13e8b39743ff8bad2a4abc1e932a2ff')
  }
})

let id = 0
function flow(type = 'open', side = 'long', margin = 500000, user = 'u') {
  return { user, quantity: margin * 20 / base, feedId: 'alert-' + ++id,
    receipt: { id: 'receipt-' + id, type, side, leverage: 20, marginBeans: margin, coinId: 'mon', season: 1 } }
}

function pulse(...flows) {
  const d = new MarketDynamics()
  const room = makeMarket().rooms.mon
  for (const f of flows) d.commit(f, room, 0, false)
  const samples = Array.from({ length: 21 }, (_, i) => d.step(room, i / 10))
  const sum = k => samples.reduce((v, x) => v + (x[k] ?? 0), 0)
  return { samples, shock: sum('logShock'), volume: sum('extraVolume'), alerts: d.drain(room) }
}

test('exposure direction, partial quantity, exclusions, deduplication and decay', () => {
  for (const side of ['long','short']) {
    const sign = side === 'long' ? 1 : -1
    for (const type of ['open','add']) assert.ok(pulse(flow(type,side)).shock * sign > 0)
    for (const type of ['half_close','close','tp','sl','liquidation']) {
      assert.ok(pulse(flow(type,side)).shock * sign < 0)
    }
  }
  const f = flow()
  const p = pulse(f, f)
  assert.equal(p.alerts.length, 1)
  assert.equal(p.volume, f.quantity)
  assert.equal(pulse(flow('half_close','long',250000)).volume, p.volume / 2)
  assert.equal(pulse(f, flow('close')).shock, 0)
  assert.equal(pulse(f, flow('open','short',500000,'other')).shock, 0)
  assert.equal(pulse(flow('delist_shield'), flow('rescue'), flow('delist_short'), flow('delist_loss')).volume, 0)
  assert.equal(pulse(flow('open','long',10000)).alerts.length, 0)
  for (let i = 1; i < 20; i++) assert.ok(p.samples[i].logShock < p.samples[i - 1].logShock)
  assert.equal(p.samples[20].logShock, undefined)
  const forced = pulse(flow('liquidation','short'))
  assert.ok(forced.shock > p.shock)
  assert.ok(forced.samples[0].logShock > p.samples[0].logShock)
  const huge = Array.from({ length: 50 }, (_, i) => flow('liquidation','short',1e10,'u'+i))
  assert.ok(pulse(...huge).shock <= 0.01500001)
  assert.ok(pulse(...huge.map(f => ({ ...f, user: 'one' }))).shock <= 0.01200001)
})

test('repeated same-user orders exhaust budget and respect side cooldown', () => {
  const d = new MarketDynamics(), r = makeMarket().rooms.mon
  const repeat = time => {
    d.commit(flow('open','short',1e9),r,time,true)
    return Array.from({ length:20 }, (_, i) => d.step(r,time + i/10).logShock)
      .reduce((sum,x) => sum - x,0)
  }
  const first = repeat(0)
  repeat(2)
  const third = repeat(4)
  assert.ok(third > 0 && third < first / 5)
  assert.equal(d.drain(r).length,1)
  assert.equal(repeat(26),first)
  assert.equal(d.drain(r).length,1)
})

test('only completed candles determine levels, volume weakens resistance and EMA acts outside band', () => {
  const bars = Array.from({ length: 10 }, (_, time) => ({ time, open: 99, high: 100, low: 98, close: 99, volume: 5 }))
  assert.equal(levels(bars.slice(1)), undefined)
  bars[4].high = 101
  bars[6].low = 97
  bars[8].close = 99.95
  const normal = levels(bars)
  assert.deepEqual(normal.pivots, [101,97])
  Object.assign(bars[9], { high: 1e8, low: 0, close: 55, volume: 1e9 })
  assert.deepEqual(levels(bars), normal)
  bars[8].volume = 20
  const heavy = levels(bars)
  const flags = { ...defaults, meanReversion: false }
  assert.ok(technicalDrift(99.95, normal, flags) < technicalDrift(99.95, heavy, flags))
  assert.ok(technicalDrift(99.95, heavy, flags) < 0)
  assert.ok(technicalDrift(100.05, normal, flags) > 0)
  const ema = { ...defaults, supportResistance: false }
  assert.equal(technicalDrift(normal.ema, normal, ema), 0)
  assert.equal(technicalDrift(180, normal, ema), -0.0018)
  assert.equal(technicalDrift(50, normal, ema), 0.0018)
})

test('range response distinguishes inside closes from high-turnover breaks in both directions', () => {
  const bars = Array.from({ length: 12 }, (_, time) => ({
    time, open: 100, close: 100, high: 102, low: 98, volume: 10
  }))
  bars[1].high = 125
  bars[10].high = 110
  bars[11].low = 70
  const signal = levels(bars)
  assert.equal(signal.top, 102)
  assert.equal(signal.bottom, 98)
  const range = { ...defaults, meanReversion: false }
  const pull = { ...defaults, supportResistance: false }
  for (const sign of [-1, 1]) {
    const edge = 100 + sign * 2
    const inside = { ...signal, close: edge - sign * 0.1 }
    assert.ok(sign * technicalDrift(inside.close, inside, range) < 0)
    const broken = { ...signal, close: edge + sign, relativeVolume: 1.5 }
    const quiet = { ...broken, relativeVolume: 1.49 }
    assert.ok(sign * technicalDrift(broken.close, broken, range) > 0)
    const full = technicalDrift(quiet.close, quiet, pull)
    assert.ok(full * sign < 0)
    assert.equal(technicalDrift(broken.close, broken, pull), full / 4)
    assert.equal(technicalDrift(broken.close, broken, { ...pull, volumeBreakout: false }), full)
  }
})

test('calibration is restricted to low and medium risk; stale checkpoint indicators refresh', () => {
  const market = makeMarket()
  for (const coin of market.activeCoins) {
    const room = market.rooms[coin.id]
    const price = coin.basePrice
    room.candles = Array.from({ length: 10 }, (_, time) => ({
      time, open: price, close: price, high: price * 1.001, low: price * 0.98, volume: 5
    }))
    const d = new MarketDynamics()
    const old = new MarketDynamics({ calibratedBands: false })
    const value = d.step(room, 1).extraDrift
    const baseline = old.step(room, 1).extraDrift
    if (coin.risk === 'high') assert.equal(value, baseline)
    else assert.ok(value < baseline)
    delete d.snapshot.rooms.get(coin.id).indicators.top
    assert.equal(d.step(room, 2).extraDrift, value)
  }
})

const legacy = { regime: false, breakoutRetest: false, volMult: false }
const isolated = { ...legacy, supportResistance: false, meanReversion: false }
function flatRoom(id = 'mon') {
  const room = makeMarket().rooms[id]
  const p = COIN_BY_ID[id].basePrice
  room.candles = Array.from({ length: 25 }, (_, i) => ({
    time: i * 2, open: p, close: p, high: p * 1.01, low: p * 0.99, volume: 10
  }))
  return room
}

function closeBar(room, mult, volume = 10) {
  const bar = room.candles.at(-1)
  room.mult = mult
  const price = mult * COIN_BY_ID[room.coinId].basePrice
  Object.assign(bar, { close: price, high: Math.max(bar.high, price), low: Math.min(bar.low, price), volume })
  room.candles.push({ time: bar.time + 2, open: price, close: price, high: price, low: price, volume: 0 })
}

test('disabled layers retain the existing drift, and ultra assets bypass all three', () => {
  for (const id of ['mon', 'mint', 'tang', 'latebus']) {
    const r = flatRoom(id)
    closeBar(r, 1.03, 20)
    const old = new MarketDynamics(legacy).step(r, 50)
    assert.equal(old.extraDrift, technicalDrift(r.mult * COIN_BY_ID[id].basePrice,
      levels(r.candles), defaults, COIN_BY_ID[id].risk !== 'high'))
    assert.equal(old.volMult, undefined)
    assert.equal(new MarketDynamics({ ...legacy, volMult: true }).step(r, 50).extraDrift, old.extraDrift)
    if (id === 'latebus') assert.deepEqual(new MarketDynamics().step(r, 50), old)
  }
})

test('regime holds its direction, then changes on a completed bar within the tier window', () => {
  for (const id of ['mon', 'mint', 'tang']) {
    const r = flatRoom(id)
    const d = new MarketDynamics({ ...isolated, regime: true })
    const first = d.step(r, 48)
    assert.ok(first.extraDrift)
    assert.equal(first.volMult, undefined)
    assert.equal(new MarketDynamics(isolated).step(r, 48).extraDrift, undefined)
    const high = id === 'tang'
    let changed = false
    for (let t = 2; t <= (high ? 64 : 110); t += 2) {
      closeBar(r, 1)
      if (d.step(r, 48 + t).extraDrift !== first.extraDrift) {
        assert.ok(t >= (high ? 36 : 70))
        changed = true
        break
      }
    }
    assert.ok(changed)
  }
})

test('retest requires volume and follow-through, bounces once on either side and decays', () => {
  for (const sign of [-1, 1]) {
    for (const [volume, move, expected] of [[15, .014, true], [14, .014, false], [15, .011, false]]) {
      const r = flatRoom()
      const d = new MarketDynamics({ ...isolated, breakoutRetest: true })
      closeBar(r, 1 + sign * move, volume)
      assert.equal(d.step(r, 50).extraDrift, 0)
      closeBar(r, 1 + sign * .01)
      const hit = sign * d.step(r, 52).extraDrift
      assert.equal(hit > 0, expected)
      if (expected) {
        assert.equal(hit, .0035)
        assert.ok(sign * d.step(r, 56).extraDrift < hit)
        closeBar(r, 1 + sign * .01)
        assert.equal(d.step(r, 62).extraDrift, 0)
      }
    }
  }
})

test('fakeout, expiry, season changes and halts discard breakout memory', () => {
  for (const action of ['fakeout', 'expiry', 'season', 'halt', 'reset']) {
    const r = flatRoom()
    const d = new MarketDynamics({ ...isolated, breakoutRetest: true })
    closeBar(r, 1.015, 20)
    d.step(r, 50)
    if (action === 'fakeout') { r.mult = 1.005; d.step(r, 50.1) }
    if (action === 'season') r.roundNum++
    if (action === 'halt') { r.status = 'delisted'; d.drain(r); r.status = 'active' }
    if (action === 'reset') d.reset(r.coinId)
    closeBar(r, 1.01)
    assert.equal(d.step(r, action === 'expiry' ? 98 : 52).extraDrift, 0)
  }
})

test('volatility contracts on quiet closes, expands on heavy breaks and fades within bounds', () => {
  const r = flatRoom()
  const d = new MarketDynamics({ ...isolated, volMult: true })
  const quiet = d.step(r, 48).volMult
  assert.ok(quiet >= .70 && quiet <= .85)
  r.candles.at(-1).volume = 1e8
  assert.equal(d.step(r, 49).volMult, quiet)
  closeBar(r, 1.015, 15)
  let previous = 1.45
  for (let t = 0; t <= 16; t++) {
    const { volMult, extraDrift } = d.step(r, 50 + t)
    assert.equal(extraDrift, undefined)
    assert.ok(volMult >= .65 && volMult <= 1.45 && volMult <= previous)
    if (t <= 9) assert.ok(volMult >= 1.2 && volMult <= 1.4)
    previous = volMult
  }
  assert.equal(previous, 1)
})

test('combined crowding changes first wave only, shock is recorded in OHLC without sell pressure', () => {
  for (const ratio of [0,1]) {
    const market = makeMarket(), room = market.rooms.mon
    const pools = [room.longPool,room.shortPool]
    room.nextWaveSec = 0
    const before = room.candles.at(-1).volume
    stepMarket(market, 0.1, () => 0.5, r => r === room
      ? { combinedShortRatio: ratio, logShock: 0.001, extraVolume: 123 } : undefined)
    assert.equal(room.activeWave.kind, ratio ? 'shortSqueeze' : 'longFlush')
    assert.deepEqual([room.longPool,room.shortPool], pools)
    assert.equal(room.sellPressure, 0)
    const bar = room.candles.at(-1)
    assert.equal(bar.close, room.mult * base)
    assert.equal(bar.high, Math.max(bar.open,bar.close))
    assert.ok(Math.abs(bar.volume - before - (pools[0]+pools[1])*0.005*0.1/bar.close - 123) < 1e-7)
  }
})

test('room limits, distinct-user cascade and new season reset', () => {
  const d = new MarketDynamics(), r = makeMarket().rooms.mon
  for (let i = 0; i < 8; i++) d.commit(flow('liquidation','short',600000,'u'+i),r,i,true)
  const alerts = d.drain(r)
  assert.ok(alerts.length <= 4)
  assert.equal(alerts[0].alert.sizeTier,'1,000만+')
  assert.equal(alerts[1].text,'연쇄 청산 · 숏 스퀴즈 · 3건')
  assert.ok(alerts.every(a => a.kind === 'squeeze' && a.tone === 'danger'))
  r.roundNum++
  assert.equal(d.step(r,9).logShock,undefined)
  assert.equal(d.snapshot.rooms.get('mon').liquidations.size,0)
  assert.equal(d.snapshot.rooms.get('mon').cooldowns.size,0)
  assert.equal(d.snapshot.rooms.get('mon').indicators,undefined)
})

const order = { coinId:'mon', marginBeans:654321, side:'long', leverage:20, idempotencyKey:'unique-secret' }
async function alarm(fx) {
  fx.advanceTime(2000)
  await fx.hub.alarm()
}

test('manual D1 failure, replay before tick, two private sockets, public snapshot and tick metadata', async t => {
  const fx = createFixture(t, { random: () => 0.5 })
  const a = await fx.createGuest('PrivateA'), b = await fx.createGuest('PrivateB')
  const one = await fx.connectWs(a), two = await fx.connectWs(b)
  const open = () => fx.sendApi('orders/open','POST',a.cookie,order)
  fx.sql.exec("CREATE TRIGGER fail BEFORE INSERT ON ledger_entries BEGIN SELECT RAISE(ABORT,'rollback'); END")
  assert.equal((await open()).status,503)
  assert.equal(fx.hub.dynamics.pending,false)
  assert.ok(!fx.hub.market.rooms.mon.feed.some(f => f.alert))
  fx.sql.exec('DROP TRIGGER fail')
  const result = await (await open()).json()
  assert.ok(result.receipt)
  assert.deepEqual(await (await open()).json(), result)
  assert.equal(one.sent.filter(m => m.type === 'portfolio.update').length,1)
  assert.ok(!two.sent.some(m => m.type === 'portfolio.update'))
  const feedId = fx.hub.market.rooms.mon.feed.find(f => f.alert).id
  fx.restart()
  await one.sendClient('room.subscribe',{ coinId:'mon' })
  await two.sendClient('room.subscribe',{ coinId:'mon' })
  const snap = two.drain().find(m => m.type === 'room.snapshot')
  const alerts = snap.payload.feed.filter(f => f.alert)
  assert.equal(alerts.length,1)
  assert.equal(alerts[0].id, feedId)
  assert.equal(alerts[0].kind,'whale')
  assert.equal(alerts[0].text,'고래 진입 · 롱 · 대형')
  const raw = JSON.stringify(alerts)
  for (const key of [a.nickname,a.internalId,a.publicId,result.receipt.id,result.positions[0].id,
    order.idempotencyKey,'marginBeans','price','realizedPnl','sender','shill']) assert.ok(!raw.includes(key))
  assert.doesNotMatch(raw,/원|KRW|배팅|한강|폐지 줍기|러그풀|먹튀|!/)
  assert.deepEqual(Object.keys(alerts[0].alert).sort(),['action','side','sizeTier','source'])
  assert.equal(fx.sql.prepare('SELECT count(*) n FROM chat_messages').get().n,0)
  const client = makeMarket()
  applyRoomSnapshot(client,snap.payload,snap.serverTime)
  assert.deepEqual(client.rooms.mon.feed.find(f => f.alert).alert,alerts[0].alert)
  assert.equal(fx.hub.dynamics.snapshot.rooms.get('mon').volume,order.marginBeans * 20 / base)
  const room = fx.hub.market.rooms.mon
  for (let i = 0; i < 15; i++) room.feed.unshift({
    id:'bot-'+i, coinId:'mon', kind:'news', at:fx.hub.market.nowSec, text:'news', tone:'neutral'
  })
  await alarm(fx)
  for (const socket of [one,two]) {
    const tick = socket.drain().find(m => m.type === 'market.tick')
    assert.equal(tick.payload.roomFeed.length,12)
    assert.deepEqual(tick.payload.roomFeed.filter(f => f.alert).map(f => f.id), [feedId])
    applyMarketTick(client,tick.payload,tick.serverTime)
    assert.deepEqual(client.rooms.mon.feed.filter(f => f.alert).map(f => f.alert),[alerts[0].alert])
  }
  fx.restart()
  await alarm(fx)
  assert.equal(fx.hub.dynamics.snapshot.rooms.get('mon').volume,0)
  assert.ok(!two.drain().find(m => m.type === 'market.tick').payload.roomFeed?.some(f => f.alert))
})

test('automatic liquidation queues next tick once across failed second batch and cold restart', async t => {
  const base = COIN_BY_ID.latebus.basePrice
  const fx = createFixture(t, { random: () => 0.5 })
  const users = [await fx.createGuest(),await fx.createGuest()]
  for (const u of users) assert.equal((await fx.sendApi('orders/open','POST',u.cookie,{ ...order, coinId:'latebus' })).status,200)
  fx.sql.exec(`CREATE TRIGGER fail_second BEFORE INSERT ON ledger_entries
    WHEN NEW.type='liquidation' AND EXISTS(SELECT 1 FROM ledger_entries WHERE type='liquidation')
    BEGIN SELECT RAISE(ABORT,'rollback'); END`)
  fx.hub.market.rooms.latebus.mult = 0.90
  await assert.rejects(alarm(fx),/rollback/)
  fx.sql.exec('DROP TRIGGER fail_second')
  fx.restart()
  await fx.sendApi('portfolio','GET',users[0].cookie)
  const queued = () => fx.hub.dynamics.snapshot.rooms.get('latebus')
  assert.equal(queued().volume,2 * order.marginBeans * 20 / base)
  assert.equal(queued().pending.filter(f => f.alert.action === 'liquidation').length,1)
  const socket = await fx.connectWs(users[1])
  await socket.sendClient('room.subscribe',{coinId:'latebus'})
  await alarm(fx)
  assert.equal(queued().volume,0)
  assert.ok(queued().pulse < 0)
  fx.restart()
  await alarm(fx)
  assert.equal(queued().volume,0)
  assert.equal(queued().remaining,0)
  assert.equal(fx.sql.prepare("SELECT count(*) n FROM ledger_entries WHERE type='liquidation'").get().n,2)
  // Cycle through both waiting assets before the original asset returns.
  let id = 'latebus'
  for (let i = 0; i < 3; i++) {
    const room = fx.hub.market.rooms[id]
    room.rugAtSec = 0
    await alarm(fx)
    id = room.nextCoinId
    room.relistAt = fx.hub.market.nowSec
    await alarm(fx)
  }
  assert.equal(fx.hub.market.rooms.latebus.roundNum,2)
  assert.equal(queued().season,2)
  assert.equal(queued().users.size,0)
  assert.equal(queued().volume,0)
  assert.ok(!fx.hub.market.rooms.latebus.feed.some(f => f.alert))
})

test('breaking news balance adds 25% reversal and 75% late pullback without consuming RNG', () => {
  const modes = { reversal: 0, forward: 0 }
  let sampleReversal = null
  let sampleForward = null
  for (let i = 0; i < 400; i++) {
    const ev = {
      id: i % 2 === 0 ? 'semi_export' : 'platform_earnings',
      theme: i % 2 === 0 ? 'semi' : 'platform',
      themeLabel: '테마',
      title: '속보 테스트',
      effectLabel: '테스트',
      driftBias: i % 2 === 0 ? 0.004 : -0.0035,
      volMult: 1.3,
      startedAt: 180 * (i + 1),
      endsAt: 180 * (i + 1) + 20
    }
    const profile = classifyBreakingEvent(ev)
    modes[profile.mode] += 1
    assert.ok(profile.pivotSec >= 3 && profile.pivotSec <= 5)
    assert.ok(profile.peakWindowSec >= 10 && profile.peakWindowSec <= 14)
    const pullbackLen = profile.durationSec - profile.pullbackStartSec
    assert.ok(pullbackLen >= 4 && pullbackLen <= 6)
    if (!sampleReversal && profile.mode === 'reversal') sampleReversal = { ev, profile }
    if (!sampleForward && profile.mode === 'forward') sampleForward = { ev, profile }
  }
  assert.ok(modes.reversal >= 80 && modes.reversal <= 120, `unexpected reversal count: ${modes.reversal}`)
  assert.ok(sampleReversal && sampleForward)

  // 25% reversal: brief initial headline move followed by opposite reversal.
  const revSign = Math.sign(sampleReversal.ev.driftBias)
  const revEarly = computeBreakingEventTargetDrift(sampleReversal.ev, sampleReversal.ev.startedAt + 0.5)
  const revLate = computeBreakingEventTargetDrift(sampleReversal.ev, sampleReversal.ev.startedAt + sampleReversal.profile.pivotSec + 2.5)
  assert.equal(Math.sign(revEarly), revSign)
  assert.equal(Math.sign(revLate), -revSign)
  let revSum = 0
  for (let t = 0; t < 200; t++) {
    revSum += computeBreakingEventTargetDrift(sampleReversal.ev, sampleReversal.ev.startedAt + t * 0.1) * 0.1
  }
  assert.equal(Math.sign(revSum), -revSign)

  // 75% forward: strong first 10~14s move, pullback during final 4~6s, overall net headline direction.
  const fwdSign = Math.sign(sampleForward.ev.driftBias)
  const fwdEarly = computeBreakingEventTargetDrift(sampleForward.ev, sampleForward.ev.startedAt + 2)
  const fwdLate = computeBreakingEventTargetDrift(sampleForward.ev, sampleForward.ev.startedAt + sampleForward.profile.pullbackStartSec + 1.5)
  assert.equal(Math.sign(fwdEarly), fwdSign)
  assert.equal(Math.sign(fwdLate), -fwdSign)
  let fwdSum = 0
  for (let t = 0; t < 200; t++) {
    fwdSum += computeBreakingEventTargetDrift(sampleForward.ev, sampleForward.ev.startedAt + t * 0.1) * 0.1
  }
  assert.equal(Math.sign(fwdSum), fwdSign)

  // Flag gating, non-matching theme, and zero-drift event remain isolated.
  const m = makeMarket()
  const on = new MarketDynamics()
  const off = new MarketDynamics({ breakingBalance: false })
  const room = m.rooms.mon // theme: semi
  const at = sampleReversal.ev.startedAt + sampleReversal.profile.pivotSec + 3
  const baseInput = off.step(room, at, undefined, null, sampleReversal.ev)
  assert.deepEqual(baseInput, off.step(room, at, undefined, null, null))
  const neutralEv = { ...sampleReversal.ev, driftBias: 0 }
  assert.deepEqual(on.step(room, at, undefined, null, neutralEv), on.step(room, at, undefined, null, null))
  const otherThemeEv = { ...sampleReversal.ev, theme: 'crypto' }
  assert.deepEqual(on.step(room, at, undefined, null, otherThemeEv), on.step(room, at, undefined, null, null))
  const activeEv = { ...sampleReversal.ev, theme: 'semi' }
  const balanced = on.step(room, at, undefined, null, activeEv)
  const baseline = on.step(room, at, undefined, null, null)
  assert.ok(balanced.extraDrift !== baseline.extraDrift)

  // Enabled breakingBalance itself consumes 0 calls from simulator random.
  const dyn = new MarketDynamics({ ...Object.fromEntries(Object.keys(defaults).map(k => [k, false])), breakingBalance: true })
  let calls = 0
  const spyRandom = () => { calls++; return 0.5 }
  const mk = createMarket('test', spyRandom)
  mk.activeEvent = activeEv
  mk.nowSec = at
  const callsBeforeStep = calls
  for (const c of mk.activeCoins) {
    const out = dyn.step(mk.rooms[c.id], mk.nowSec, undefined, null, mk.activeEvent)
    void out
  }
  assert.equal(calls, callsBeforeStep)
})
