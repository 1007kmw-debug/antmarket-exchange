import test from 'node:test'
import assert from 'node:assert/strict'
import {
  createMarket, stepMarket, enterPosition, setPositionOrders, calcPositionValue,
  isBankrupt, exitPosition, previewPosition, calcLiquidationPrice, DEFAULT_LEVERAGE,
  LEVERAGE_OPTIONS, INITIAL_SEED
} from '../src/engine.ts'
import { startWave, waveInterval } from '../src/marketEvents.ts'
import { COINS } from '../src/coins.ts'

const flat = () => 0.5
function fixture() {
  const m = createMarket('연습', flat)
  const r = m.rooms.mon
  r.trendUntilSec = 999
  return { m, r }
}
function quote(m, mult) {
  const r = m.rooms.mon
  r.mult = mult
  r.shillBoost = r.sellPressure = 0
  return stepMarket(m, 0.1, flat).filter(e => e.coinId === 'mon')
}

test('all boundaries and leveraged mark values agree with the order preview', () => {
  assert.equal(DEFAULT_LEVERAGE, 5)
  assert.deepEqual(LEVERAGE_OPTIONS, [1,3,5,10,20])
  const boundaries = { long: [null,720,840,920,960], short: [1300,1280,1160,1080,1040] }
  for (const side of ['long','short']) for (const [i,l] of LEVERAGE_OPTIONS.entries()) {
    const {m} = fixture()
    enterPosition(m,'mon',side,1,l)
    const p = m.player.positions.mon
    const boundary = boundaries[side][i]
    assert.equal(p.liquidationPrice, boundary)
    assert.equal(calcLiquidationPrice(side,1000,l),boundary)
    const mark = side === 'long' ? 1050 : 950
    const preview = previewPosition(side, INITIAL_SEED, 1000, l, mark)
    assert.equal(preview.pnl, 50000*l)
    assert.equal(preview.quantity, p.quantity)
    assert.equal(preview.payout, calcPositionValue(p, mark / 1000))
    if (boundary) {
      assert.equal(calcPositionValue(p, boundary/1000), 0)
      assert.ok(quote(m,boundary/1000).some(e => e.kind === 'liquidation'))
      assert.ok(isBankrupt(m))
    }
  }
})

for (const side of ['long','short']) {
  test(side + ' liquidation is isolated, logged once, and clears pending orders', () => {
    const {m,r} = fixture()
    enterPosition(m,'mon',side,0.25,20)
    enterPosition(m,'mint','long',0.5,1)
    setPositionOrders(m,'mon',{takeProfitPrice: side === 'long' ? 1200 : 800})
    const cash = m.player.cash
    const ev = quote(m,side === 'long' ? 0.95 : 1.05)
    assert.equal(ev.filter(e=>e.kind==='liquidation').length,1)
    quote(m,1)
    assert.equal(m.player.positions.mon,undefined)
    assert.ok(m.player.positions.mint)
    assert.equal(m.player.cash,cash)
    assert.equal(m.player.realizedPnl,-250000)
    assert.equal(m.player.tradeLog[0].leverage,20)
    assert.equal(m.player.tradeLog[0].result,'liq')
    assert.equal(r.liquidations.filter(l=>l.isPlayer).length,1)
    assert.equal(isBankrupt(m),false)
  })

  test(side + ' valid stop has priority over liquidation on a gap', () => {
    const {m} = fixture()
    enterPosition(m,'mon',side,1,10)
    const sign = side === 'long' ? -1 : 1
    const set = n => setPositionOrders(m,'mon',{stopLossPrice:1000 + sign*n})
    assert.equal(set(80).ok,false)
    assert.equal(set(60).ok,true)
    quote(m,1+sign*0.2)
    assert.equal(m.player.cash,400000)
    assert.equal(m.player.tradeLog.length,1)
    assert.equal(m.player.tradeLog[0].result,'loss')
  })

  test(side + ' warning and recovery have hysteresis and do not repeat per frame', () => {
    const {m} = fixture()
    enterPosition(m,'mon',side,1,10)
    const near = side === 'long' ? 0.93 : 1.07
    assert.ok(quote(m,near).some(e=>e.kind==='nearLiquidation'))
    assert.ok(!quote(m,near).some(e=>e.kind==='nearLiquidation'))
    assert.ok(quote(m,1).some(e=>e.kind==='nearMiss' && e.value < 2))
    assert.ok(!quote(m,1).some(e=>e.kind==='nearMiss'))
  })
}

test('invalid leverage never debits cash and scale preserves leverage, quantity and absolute orders', () => {
  const {m,r} = fixture()
  for(const l of [0,2,4,NaN,100]) assert.equal(enterPosition(m,'mon','long',1,l),null)
  assert.equal(m.player.cash,INITIAL_SEED)
  enterPosition(m,'mon','long',0.5,5)
  assert.ok(setPositionOrders(m,'mon',{takeProfitPrice:1500,stopLossPrice:850}).ok)
  assert.equal(enterPosition(m,'mon','long',1,10),null)
  r.mult=1.25
  enterPosition(m,'mon','long',1)
  const p=m.player.positions.mon
  assert.equal(p.leverage,5)
  assert.equal(p.quantity,4500)
  assert.equal(p.avgEntryPrice,5000000/4500)
  assert.equal(p.stopLossPrice,null)
  assert.equal(p.takeProfitPrice,1500)
  exitPosition(m,'mon',0.5)
  assert.equal(p.quantity,2250)
  assert.equal(p.takeProfitPrice,1500)
  assert.equal(p.liquidationPrice,calcLiquidationPrice('long',p.avgEntryPrice,5))
})

test('halt cannot fabricate a short TP, bonus or peak-based profit', () => {
  for (const [mark,cash] of [[1.1,500000],[1,1000000],[0.95,1250000]]) {
    const {m,r}=fixture()
    enterPosition(m,'mon','short',1,5)
    assert.ok(setPositionOrders(m,'mon',{takeProfitPrice:700}).ok)
    r.rugAtSec=0
    r.peakMult=2
    quote(m,mark)
    assert.equal(m.player.cash,cash)
    assert.equal(m.player.tradeLog[0].exitMult,mark)
    assert.equal(m.player.tradeLog[0].frozenAtHalt,true)
    assert.equal(r.settlement.lastTradingPrice,1000*mark)
    assert.equal(m.player.maxMult,Math.max(1,cash/INITIAL_SEED))
    assert.equal(r.settlement.receipt.pnl,cash-INITIAL_SEED)
    assert.equal(m.player.losses,Number(mark>1))
    assert.equal(m.player.wins,Number(mark<1))
    assert.ok(!m.notifications.some(n=>n.text.includes('익절 예약 체결')))
  }
})

test('leveraged profit above 99% is reflected in cash, realized return and best trade', () => {
  const { m, r } = fixture()
  enterPosition(m, 'mon', 'short', 0.25, 20)
  r.mult = 0.92
  exitPosition(m, 'mon')
  assert.equal(m.player.cash, 1_400_000)
  assert.equal(m.player.maxMult, 2.6)
  assert.equal(m.player.realizedPnl, 400_000)
})

test('first shock is already priced on the signal tick, independent of frame rate', () => {
  for (const fps of [10, 60, 120]) {
    const { m, r } = fixture()
    r.nextWaveSec = 0
    const events = stepMarket(m, 1/fps, flat)
    const wave = r.activeWave
    assert.ok(events.some(e => e.coinId === 'mon' && e.kind === wave.kind))
    assert.ok(Math.abs(r.mult - (1 + wave.movePct / 100)) < 1e-10)
    assert.equal(r.candles.at(-1).close, r.mult * 1000)
    const before = r.mult
    stepMarket(m, 1/fps, flat)
    assert.ok(Math.abs(r.mult - before) < 0.001)
  }
})

test('all nine markets survive overlapping waves, rotations and a theme event at 60 Hz', () => {
  let seed = 4321
  const rng = () => (seed = (Math.imul(seed,1664525) + 1013904223) >>> 0) / 4294967296
  const m = createMarket('검증', rng)
  const kinds = new Set()
  for (let i = 0; i < 60 * 205; i++) {
    for (const event of stepMarket(m, 1/60, rng)) kinds.add(event.kind)
    if (i % 60) continue
    assert.equal(new Set(m.activeCoins.map(c => c.id)).size, 9)
    for (const c of m.activeCoins) {
      const r = m.rooms[c.id]
      assert.ok(Number.isFinite(r.mult) && r.mult > 0)
      assert.ok(r.liquidations.length <= 24)
      assert.ok(Math.abs(r.shortRatio + r.longRatio - 1) < 1e-10)
      if (r.status !== 'active') continue
      for (const side of ['long','short']) {
        const bots = r.botPositions.filter(p => !p.exited && p.side === side)
        assert.equal(r[side+'Pool'], bots.reduce((a,p) => a + p.stake, 0))
      }
    }
  }
  assert.equal(m.eventSeq, 1)
  for (const kind of ['botLiquidation','shortSqueeze','longFlush','rug']) assert.ok(kinds.has(kind))
})

test('wave uses aggregate crowding, not individual trades; a cascade removes bot stakes once', () => {
  const {m,r}=fixture()
  const coin=COINS.find(c=>c.id==='mon')
  assert.equal(waveInterval(coin,()=>0),45)
  r.shortRatio=0.8
  assert.equal(startWave(r,coin,0,flat).kind,'shortSqueeze')
  r.shortRatio=0.05
  assert.equal(startWave(r,coin,0,flat).kind,'longFlush')
  r.activeWave=null
  r.nextWaveSec=0
  const bots=r.botPositions.slice(0,4)
  r.botPositions=bots
  for(const b of bots) Object.assign(b,{side:'short',leverage:20,liqMult:1.04})
  r.shortPool=bots.reduce((sum,b)=>sum+b.stake,0)
  r.longPool=0
  const events=quote(m,1)
  assert.equal(events.filter(e=>e.kind==='botLiquidation').length,4)
  assert.equal(r.shortPool,0)
  assert.equal(r.liquidations.length,4)
  assert.ok(events.some(e=>e.kind==='shortSqueeze'))
  assert.equal(quote(m,1).filter(e=>e.kind==='botLiquidation').length,0)
  for(let i=0;i<42;i++) stepMarket(m,0.1,flat)
  assert.equal(r.activeWave,null)
})
