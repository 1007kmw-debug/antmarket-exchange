import test from 'node:test'
import './balance.test.mjs'
import assert from 'node:assert/strict'
import { COINS, COIN_POOL } from '../src/coins.ts'
import { COPY, DEFAULT_COPY_MODE, getCopy } from '../src/copy.ts'
import { aggregateCandles, TIMEFRAMES, CANDLE_SEC } from '../src/chartTimeframe.ts'
import {
  computeCandleViewport,
  formatChartTime
} from '../src/chartUtils.ts'
import {
  CURRENCY_UNIT,
  formatBean,
  formatCompactBean,
  formatSignedPercent,
  formatPriceBean
} from '../src/currency.ts'
import {
  BOT_CHAT_COOLDOWN_SEC,
  GLOBAL_EVENT_CYCLE_SEC,
  GLOBAL_EVENT_DURATION_SEC,
  INITIAL_SEED,
  MAX_CANDLES,
  RUGGED_SEC,
  setPositionOrders,
  MEGAPHONE_COST,
  RESCUE_BASE_REWARD,
  RESCUE_BONUS_REWARD,
  WHALE_EQUITY,
  calcPositionValue,
  calcTotalEquity,
  countTradableCoins,
  completeRescue,
  createMarket,
  enterPosition,
  exitPosition,
  isBankrupt,
  playerTier,
  shortRugPayout,
  stepMarket,
  triggerShill
} from '../src/engine.ts'
import {
  DAILY_MISSIONS,
  claimMissionReward,
  countClaimableMissions,
  createDailyMissionState,
  normalizeDailyMissionState,
  recordDelistSurvival,
  recordExitOutcome,
  recordScaleIn,
  recordSlSet
} from '../src/missions.ts'
import {
  kstTodayKey,
  sanitizeNickname,
  summarizeTraders,
  validateTraderPayload
} from '../src/leaderboard.ts'

test('createMarket initializes all 9 live meme coin rooms', () => {
  const m = createMarket('테스트개미', () => 0.5)
  assert.equal(Object.keys(m.rooms).length, 9)
  assert.equal(new Set(COIN_POOL.map(c => c.id)).size, 24)
  assert.equal(m.upcoming.length, 2)
  assert.ok(m.activeCoins.some(c => c.lifetimeSec[1] < 60))
  assert.equal(m.player.cash, INITIAL_SEED)
  for (const c of COINS) {
    const r = m.rooms[c.id]
    assert.ok(r)
    assert.ok(r.botPositions.length > 0)
    assert.ok(r.sparkline.length >= 28)
  }
})

test('LONG entry, 50% partial exit, and full exit settle accurately', () => {
  const m = createMarket('테스터', () => 0.4)
  const room = m.rooms.mon
  room.phase = 'flying'
  room.mult = 1.5

  const ev = enterPosition(m, 'mon', 'long', 1)
  assert.equal(ev?.kind, 'order')
  assert.equal(m.player.cash, 0)
  assert.equal(m.player.positions.mon?.stake, INITIAL_SEED)

  // Price doubles from 1.5x to 3.0x
  room.mult = 3.0
  assert.equal(calcTotalEquity(m), INITIAL_SEED * 2)

  // Partial 50% exit
  const half = exitPosition(m, 'mon', 0.5)
  assert.ok(half && (half.kind === 'profit' || half.kind === 'bigProfit'))
  assert.equal(m.player.cash, INITIAL_SEED)
  assert.equal(m.player.positions.mon?.stake, INITIAL_SEED / 2)

  // Full remaining exit
  const full = exitPosition(m, 'mon', 1)
  assert.ok(full)
  assert.equal(m.player.cash, INITIAL_SEED * 2)
  assert.equal(m.player.positions.mon, undefined)
})

test('betrayal triggers when exiting within 2s of shilling on matching side', () => {
  const m = createMarket('배신장인', () => 0.3)
  const room = m.rooms.ot
  room.phase = 'flying'
  room.mult = 1.2
  enterPosition(m, 'ot', 'long', 0.5)
  const shill = triggerShill(m, 'ot', '화성 간다!!')
  assert.equal(shill?.kind, 'shill')

  m.nowSec += 0.8
  room.mult = 1.6
  const exitEv = exitPosition(m, 'ot', 1)
  assert.equal(exitEv?.kind, 'betrayal')
  assert.equal(m.player.betrayals, 1)
})

test('SHORT freezes at the last quote and liquidates on sharp spike', () => {
  const m1 = createMarket('숏장인', () => 0.5)
  const r1 = m1.rooms.mint
  r1.phase = 'flying'
  r1.mult = 1.0
  r1.rugAtSec = r1.phaseElapsed + 0.05
  enterPosition(m1, 'mint', 'short', 1)
  const pos = m1.player.positions.mint
  assert.ok(pos)
  r1.mult = 1.15
  r1.peakMult = 1.15
  stepMarket(m1, 0.05, () => 0.99)
  assert.equal(r1.phase, 'rugged')
  assert.equal(m1.player.cash, shortRugPayout(pos, m1.player.tradeLog[0].exitMult))
  assert.ok(m1.player.cash < INITIAL_SEED)
  assert.equal(m1.player.positions.mint, undefined)

  // Short liquidation
  const m2 = createMarket('청산러', () => 0.5)
  const r2 = m2.rooms.mars
  r2.phase = 'flying'
  r2.mult = 1.0
  enterPosition(m2, 'mars', 'short', 1)
  r2.mult = 2.0
  const events = stepMarket(m2, 0.05, () => 0.1)
  assert.ok(events.some(e => e.kind === 'liquidation' && e.coinId === 'mars'))
  assert.equal(r2.candles.at(-1).close, r2.mult * 10000)
  assert.equal(m2.player.positions.mars, undefined)
  assert.equal(m2.player.cash, 0)
  assert.equal(isBankrupt(m2), true)
})

test('Han River rescue restores seed cash and increments bankruptcies', () => {
  const m = createMarket('거지개미', () => 0.5)
  m.player.cash = 0
  m.player.positions = {}
  assert.equal(isBankrupt(m), true)
  assert.equal(completeRescue(m, 16), RESCUE_BASE_REWARD)
  assert.equal(m.player.cash, RESCUE_BASE_REWARD)
  assert.equal(m.player.bankruptcies, 1)

  m.player.cash = 0
  assert.equal(completeRescue(m, 26), RESCUE_BONUS_REWARD)
  assert.equal(m.player.cash, RESCUE_BONUS_REWARD)
})

test('whale tier unlocks at 10M KRW and paid megaphone deducts 500k', () => {
  assert.equal(playerTier(INITIAL_SEED).id, 'ant')
  assert.equal(playerTier(WHALE_EQUITY).id, 'whale')

  const m = createMarket('고래왕', () => 0.5)
  m.player.cash = WHALE_EQUITY
  const ev = triggerShill(m, 'mars', '나스닥 상장!', true, () => 0.1)
  assert.equal(ev?.kind, 'paidShill')
  assert.equal(m.player.cash, WHALE_EQUITY - MEGAPHONE_COST)
})

test('short valuation, partial close and full close use linear exposure', () => {
  const m = createMarket('상한', () => 0.5)
  enterPosition(m, 'mon', 'short', 1)
  const pos = m.player.positions.mon
  assert.equal(calcPositionValue(pos, 0.5), 1_500_000)
  assert.equal(calcPositionValue(pos, 0.45), 1_550_000)
  m.rooms.mon.mult = 0.4
  assert.equal(calcTotalEquity(m), 1_600_000)
  exitPosition(m, 'mon', 0.5)
  assert.equal(m.player.cash, 800_000)
  exitPosition(m, 'mon')
  assert.equal(m.player.cash, 1_600_000)
  assert.equal(m.player.realizedPnl, 600_000)
  assert.equal(m.rooms.mon.markers.at(-1).kind, 'profit')
})

test('deep short TP settles once at the target price', () => {
  const m = createMarket('예약상한', () => 0.5)
  enterPosition(m, 'mon', 'short', 1)
  assert.ok(setPositionOrders(m, 'mon', { takeProfitPrice: 400 }).ok)
  m.rooms.mon.mult = 0.35
  advance(m, 2)
  assert.equal(m.player.cash, 1_600_000)
  assert.equal(m.player.tradeLog.length, 1)
  assert.equal(m.player.tradeLog[0].exitMult, 0.4)
  assert.equal(m.rooms.mon.markers.at(-1).price, 400)
})

test('tradable count excludes simultaneous halts until relisting without hiding slots', () => {
  const m = createMarket('집계', () => 0.5)
  assert.equal(countTradableCoins(m), 9)
  m.rooms.mon.rugAtSec = 0
  advance(m)
  assert.equal(countTradableCoins(m), 8)
  m.rooms.mint.rugAtSec = 0
  advance(m)
  assert.equal(countTradableCoins(m), 7)
  assert.equal(m.activeCoins.length, 9)
  advance(m, RUGGED_SEC * 10 - 1)
  assert.equal(countTradableCoins(m), 8)
  advance(m)
  assert.equal(countTradableCoins(m), 9)
})

test('percent signs reflect the displayed precision including tiny changes', () => {
  for (const value of [-0.049, -0, 0, 0.049]) assert.equal(formatSignedPercent(value), '0.0%')
  assert.equal(formatSignedPercent(-0.4, 0), '0%')
  assert.equal(formatSignedPercent(-0.051), '-0.1%')
  assert.equal(formatSignedPercent(0.051), '+0.1%')
})

test('calcPositionValue handles SHORT gain/loss curve cleanly', () => {
  const pos = { side: 'short', leverage: 1, stake: 1_000_000, quantity: 500, avgEntryPrice: 2000, entryMult: 2.0, liqMult: 2.6, enteredAt: 0 }
  assert.equal(calcPositionValue(pos, 2.0), 1_000_000)
  assert.ok(calcPositionValue(pos, 1.5) > 1_000_000)
  assert.ok(calcPositionValue(pos, 2.4) < 1_000_000)
  assert.equal(calcPositionValue(pos, 2.6), 0)
})

test('leaderboard helpers sanitize, validate, and sort rankings', () => {
  assert.equal(sanitizeNickname('  '), '익명개미')
  assert.equal(sanitizeNickname('<script>개미왕1234567890'), 'script개미왕123')
  assert.equal(
    validateTraderPayload({ equity: 5_000_000, maxMult: 3.2, betrayals: 1, bankruptcies: 0, title: '개미' }).ok,
    true
  )
  assert.equal(
    validateTraderPayload({ equity: -50, maxMult: 1, betrayals: 0, bankruptcies: 0, title: 'x' }).ok,
    false
  )
  const dayKey = kstTodayKey(Date.parse('2026-12-30T05:00:00.000Z'))
  const stats = summarizeTraders(
    [
      { id: '1', dayKey, nickname: 'A', equity: 2_000_000, maxMult: 2, betrayals: 1, bankruptcies: 4, title: 't', updatedAt: '' },
      { id: '2', dayKey, nickname: 'B', equity: 9_000_000, maxMult: 5, betrayals: 5, bankruptcies: 0, title: 't', updatedAt: '' },
      { id: '3', dayKey: '2026-12-29', nickname: 'OLD', equity: 99_000_000, maxMult: 50, betrayals: 9, bankruptcies: 9, title: 't', updatedAt: '' }
    ],
    dayKey,
    'live'
  )
  assert.equal(stats.totalTraders, 2)
  assert.deepEqual(stats.topEquity.map(e => e.id), ['2', '1'])
  assert.deepEqual(stats.topBetrayers.map(e => e.id), ['2', '1'])
  assert.deepEqual(stats.topHanRiver.map(e => e.id), ['1'])
})

for (const side of ['long', 'short']) {
  test(side + ' scales in below listing, halves, then adds higher without changing rider count', () => {
    const m = createMarket('평단', () => 0.5)
    const r = m.rooms.mon
    const riders = r.riders
    enterPosition(m, 'mon', side, 0.5)
    r.mult = 0.5
    assert.equal(enterPosition(m, 'mon', side === 'long' ? 'short' : 'long', 1), null)
    enterPosition(m, 'mon', side, 0.5)
    const p = m.player.positions.mon
    assert.equal(p.stake, 750000)
    assert.equal(p.quantity, 1000)
    assert.equal(p.avgEntryPrice, 750)
    assert.equal(p.entryMult, 0.75)
    assert.equal(p.liqMult, side === 'short' ? 0.975 : 0)
    r.mult = 0.75
    exitPosition(m, 'mon', 0.5)
    assert.equal(p.quantity, 500)
    assert.equal(p.stake, 375000)
    assert.equal(m.player.cash, 625000)
    r.mult = 0.9
    enterPosition(m, 'mon', side, 1)
    const added = m.player.positions.mon
    assert.equal(added.quantity, 500 + 625000 / 900)
    assert.equal(added.avgEntryPrice, INITIAL_SEED / added.quantity)
    assert.equal(added.entryMult, added.avgEntryPrice / 1000)
    assert.equal(enterPosition(m, 'mon', side, 1), null)
    assert.equal(r.riders, riders + Number(side === 'long'))
    r.mult = added.entryMult
    exitPosition(m, 'mon', 1)
    assert.equal(r.riders, riders)
    assert.equal(m.player.cash, INITIAL_SEED)
  })
}

test('2s candles capture both directions, fills, rolling history, rug and reset', () => {
  const m = createMarket('캔들', () => 0.5)
  const r = m.rooms.mon
  const first = r.candles[0]
  const volume = first.volume
  enterPosition(m, 'mon', 'long', 0.5)
  assert.equal(first.volume, volume + 500)
  stepMarket(m, 0.1, () => 0.9)
  assert.ok(first.high > 1000 && first.high < 1010)
  for (let i = 0; i < 18; i++) stepMarket(m, 0.1, () => 0.1)
  assert.ok(first.low < first.open)
  assert.equal(first.close, r.mult * 1000)
  stepMarket(m, 0.1, () => 0.5)
  assert.equal(r.candles[1].time, 2)
  assert.equal(r.candles[1].open, first.close)
  for (let i = 0; i < MAX_CANDLES * 20; i++) stepMarket(m, 0.1, () => 0.5)
  assert.equal(r.candles.length, MAX_CANDLES)
  assert.equal(r.candles[0].time, 4)
  for (const c of r.candles) {
    assert.ok(c.high >= Math.max(c.open, c.close))
    assert.ok(c.low <= Math.min(c.open, c.close))
    assert.ok(c.volume > 0)
  }
  r.rugAtSec = r.phaseElapsed
  stepMarket(m, 0.1, () => 0.5)
  assert.equal(r.candles.at(-1).close, 10)
  assert.equal(m.player.tradeLog[0].result, 'rug')
  advance(m, RUGGED_SEC * 10)
  assert.equal(m.rooms.mon.candles.length, 1)
  assert.equal(m.rooms.mon.candles[0].time, 0)
  assert.notEqual(m.rooms.mon.candles, r.candles)
})

test('each risk tier has three listings and survives past 28s', () => {
  const m = createMarket('수명', () => 0.5)
  for (const [risk, min, max] of [['high', 32, 180], ['mid', 300, 600], ['low', 900, 2400]]) {
    const coins = COINS.filter(c => c.risk === risk)
    assert.equal(coins.length, 3)
    for (const c of coins) {
      const [lo, hi] = c.lifetimeSec
      assert.ok(lo >= min && hi <= max && lo < hi)
      assert.equal(m.rooms[c.id].rugAtSec, (lo + hi) / 2)
    }
  }
  for (let i = 0; i < 350; i++) stepMarket(m, 0.1, () => 0.5)
  for (const r of Object.values(m.rooms)) assert.ok(r.phase === 'flying' && r.phaseElapsed > 28)
})

test('large whale sale can end a long-lived round early', () => {
  const m = createMarket('고래', () => 0.5)
  m.player.cash = WHALE_EQUITY
  enterPosition(m, 'mon', 'long', 1)
  exitPosition(m, 'mon')
  stepMarket(m, 0.1, () => 0)
  assert.equal(m.rooms.mon.phase, 'rugged')
})

test('currency formatters output unified 콩 unit without spaces', () => {
  assert.equal(CURRENCY_UNIT, '콩')
  assert.equal(formatBean(1057), '1,057콩')
  assert.equal(formatCompactBean(1_010_000), '101만콩')
  assert.equal(formatCompactBean(-20_000), '-2만콩')
  assert.equal(formatCompactBean(500_000), '50만콩')
  assert.equal(formatCompactBean(1956), '1,956콩')
  assert.equal(formatPriceBean(1057), '1,057콩')
})

test('bot chat anti-spam prevents consecutive duplicate messages and enforces cooldown + feed kinds', () => {
  const m = createMarket('피드테스터', () => 0.5)
  const r = m.rooms.mint
  r.phase = 'flying'
  r.mult = 1.05

  enterPosition(m, 'mint', 'long', 0.25)
  const entryItem = r.feed[0]
  assert.equal(entryItem.kind, 'entry')
  assert.equal(entryItem.isSelf, true)
  assert.ok(entryItem.text.includes('콩'))
  assert.ok(entryItem.text.includes('진입'))

  triggerShill(m, 'mint', '아직 저점임ㅋㅋ')
  const shillItem = r.feed[0]
  assert.equal(shillItem.kind, 'shill')
  assert.equal(shillItem.isSelf, true)
  assert.equal(shillItem.sender, '피드테스터')
  assert.ok(shillItem.senderBadge && shillItem.senderBadge.length > 0)

  m.nowSec += 3
  exitPosition(m, 'mint', 1)
  const exitItem = r.feed[0]
  assert.equal(exitItem.kind, 'exit')
  assert.equal(exitItem.isSelf, true)

  // Step 60s with a deterministic PRNG and record every bot shill emitted
  let seed = 42
  const rng = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0
    return seed / 0x100000000
  }
  const m2 = createMarket('관찰자', rng)
  const room = m2.rooms.mint
  room.phase = 'flying'
  room.rugAtSec = 999
  const seen = new Set()
  const botChats = []
  for (let i = 0; i < 600; i++) {
    stepMarket(m2, 0.1, rng)
    for (const f of room.feed) {
      if (f.kind === 'shill' && !f.isSelf && !seen.has(f.id)) {
        seen.add(f.id)
        botChats.push(f)
      }
    }
  }
  botChats.sort((a, b) => a.at - b.at)
  assert.ok(botChats.length >= 2, `expected >=2 bot chats, got ${botChats.length}`)

  const lastAtByBot = new Map()
  for (let i = 0; i < botChats.length; i++) {
    const c = botChats[i]
    assert.ok(c.sender && c.senderBadge)
    if (i > 0) {
      assert.notEqual(c.sender, botChats[i - 1].sender, 'same bot spoke twice in a row')
      assert.notEqual(c.text, botChats[i - 1].text, 'same phrase appeared twice in a row')
    }
    const prevAt = lastAtByBot.get(c.sender)
    if (prevAt !== undefined) {
      assert.ok(c.at - prevAt >= BOT_CHAT_COOLDOWN_SEC - 1e-6, `cooldown violated by ${c.sender}: ${c.at - prevAt}`)
    }
    lastAtByBot.set(c.sender, c.at)
  }
})

test('aggregateCandles, formatChartTime, and computeCandleViewport handle timeframes and clamping', () => {
  const base = [
    { time: 0, open: 100, high: 110, low: 95, close: 105, volume: 10 },
    { time: 2, open: 105, high: 120, low: 100, close: 112, volume: 15 },
    { time: 4, open: 112, high: 115, low: 90, close: 98, volume: 20 },
    { time: 10, open: 98, high: 108, low: 96, close: 104, volume: 8 },
    { time: 60, open: 104, high: 130, low: 102, close: 125, volume: 30 }
  ]

  // 2s passthrough returns fresh copies
  const passthrough = aggregateCandles(base, 2)
  assert.equal(passthrough.length, 5)
  assert.notEqual(passthrough[0], base[0])

  // 10s aggregation checks OHLC and summed volume
  const agg10 = aggregateCandles(base, 10)
  assert.equal(agg10.length, 3)
  assert.deepEqual(agg10[0], { time: 0, open: 100, high: 120, low: 90, close: 98, volume: 45 })
  assert.deepEqual(agg10[1], { time: 10, open: 98, high: 108, low: 96, close: 104, volume: 8 })
  assert.deepEqual(agg10[2], { time: 60, open: 104, high: 130, low: 102, close: 125, volume: 30 })

  // 60s aggregation merges 0..10 into bucket 0, and live-updates when last candle mutates
  const agg60 = aggregateCandles(base, 60)
  assert.equal(agg60.length, 2)
  assert.deepEqual(agg60[0], { time: 0, open: 100, high: 120, low: 90, close: 104, volume: 53 })
  const liveBase = base.map((c, i) => (i === 4 ? { ...c, high: 145, close: 140, volume: 42 } : c))
  const agg60Live = aggregateCandles(liveBase, 60)
  assert.equal(agg60Live[1].high, 145)
  assert.equal(agg60Live[1].close, 140)
  assert.equal(agg60Live[1].volume, 42)

  // Time formatting
  assert.equal(formatChartTime(0), '0s')
  assert.equal(formatChartTime(30), '30s')
  assert.equal(formatChartTime(60), '1m')
  assert.equal(formatChartTime(120), '2m')
  assert.equal(formatChartTime(150), '2m30s')

  // Viewport clamping
  assert.deepEqual(computeCandleViewport(100, 5, -3), {
    startIdx: 85,
    endIdx: 100,
    visibleCount: 15,
    offsetFromEnd: 0,
    maxOffset: 85
  })
  assert.deepEqual(computeCandleViewport(100, 120, 999), {
    startIdx: 0,
    endIdx: 80,
    visibleCount: 80,
    offsetFromEnd: 20,
    maxOffset: 20
  })
  assert.deepEqual(computeCandleViewport(10, 30, 5), {
    startIdx: 0,
    endIdx: 10,
    visibleCount: 30,
    offsetFromEnd: 0,
    maxOffset: 0
  })
})

test('shill senderSide and neutral 0% exit tone propagate cleanly', () => {
  const m = createMarket('색상테스터', () => 0.5)
  const r = m.rooms.mon
  r.phase = 'flying'
  r.mult = 1.0

  // Neutral chat (no position)
  triggerShill(m, 'mon', '관망 중')
  assert.equal(r.feed[0].kind, 'shill')
  assert.equal(r.feed[0].senderSide, undefined)
  assert.equal(r.feed[0].tone, 'neutral')

  // Long chat + 0% neutral exit
  m.nowSec += 3
  enterPosition(m, 'mon', 'long', 0.5)
  triggerShill(m, 'mon', '롱 간다')
  assert.equal(r.feed[0].senderSide, 'long')
  assert.equal(r.feed[0].tone, 'up')

  m.nowSec += 3
  exitPosition(m, 'mon', 1)
  assert.equal(r.feed[0].kind, 'exit')
  assert.equal(r.feed[0].tone, 'neutral')
  assert.ok(r.feed[0].text.includes('0%'))
  assert.ok(!r.feed[0].text.includes('+0%') && !r.feed[0].text.includes('-0%'))

  // Short chat
  m.nowSec += 3
  enterPosition(m, 'mon', 'short', 0.5)
  triggerShill(m, 'mon', '숏 진입')
  assert.equal(r.feed[0].senderSide, 'short')
  assert.equal(r.feed[0].tone, 'down')

  // Bot chat carries senderSide matching bot side
  let seed = 7
  const rng = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0
    return seed / 0x100000000
  }
  const m2 = createMarket('봇확인', rng)
  const rm = m2.rooms.mint
  rm.phase = 'flying'
  rm.rugAtSec = 999
  for (let i = 0; i < 400; i++) stepMarket(m2, 0.1, rng)
  const botShills = rm.feed.filter(f => f.kind === 'shill' && !f.isSelf)
  assert.ok(botShills.length > 0)
  for (const s of botShills) {
    assert.equal(s.senderSide, rm.botPositions.find(p => p.bot.name === s.sender).side)
  }
})

function advance(m, ticks = 1) {
  for (let i = 0; i < ticks; i++) stepMarket(m, 0.1, () => 0.5)
}

test('timeframes preserve immutable source and refresh the live bucket', () => {
  assert.deepEqual(TIMEFRAMES.map(t => t.sec), [CANDLE_SEC, 10, 30, 60, 300])
  const candles = [
    { time: 28, open: 7, high: 9, low: 6, close: 8, volume: 2 },
    { time: 30, open: 8, high: 11, low: 7, close: 10, volume: 3 },
    { time: 32, open: 10, high: 10, low: 5, close: 6, volume: 4 }
  ]
  const first = aggregateCandles(candles, 30)
  assert.deepEqual(first[1], { time: 30, open: 8, high: 11, low: 5, close: 6, volume: 7 })
  candles[2].close = 9
  assert.equal(aggregateCandles(candles, 30)[1].close, 9)
  assert.equal(first[1].close, 6)
  assert.equal(candles[1].volume, 3)
})

for (const side of ['long', 'short']) {
  const long = side === 'long'
  const tp = long ? 1100 : 900
  const sl = long ? 900 : 1100
  test(side + ' validates both prices atomically and supports edits and cancellation', () => {
    const m = createMarket('예약', () => 0.5)
    enterPosition(m, 'mon', side, 0.5)
    const set = patch => setPositionOrders(m, 'mon', patch)
    assert.ok(set({ takeProfitPrice: tp, stopLossPrice: sl }).ok)
    for (const v of [NaN, Infinity, -1, 0, 1000]) {
      for (const field of ['takeProfitPrice', 'stopLossPrice']) {
        assert.match(set({ [field]: v }).error, /[가-힣]/)
      }
    }
    assert.ok(!set({ takeProfitPrice: sl }).ok)
    assert.ok(!set({ takeProfitPrice: tp + 1, stopLossPrice: tp }).ok)
    if (!long) assert.ok(!set({ stopLossPrice: 1850 }).ok)
    const p = m.player.positions.mon
    assert.equal(p.takeProfitPrice, tp)
    assert.ok(set({ takeProfitPrice: tp + 1 }).ok)
    assert.equal(p.takeProfitPrice, tp + 1)
    assert.ok(set({ takeProfitPrice: null }).ok)
    assert.equal(p.takeProfitPrice, null)
    assert.equal(p.stopLossPrice, sl)
  })

  for (const profit of [true, false]) {
    test(side + (profit ? ' TP' : ' SL') + ' survives scale and half exit then fills once at limit', () => {
      const m = createMarket('체결', () => 0.5)
      enterPosition(m, 'mon', side, 0.5)
      setPositionOrders(m, 'mon', { takeProfitPrice: tp, stopLossPrice: sl })
      enterPosition(m, 'mon', side, 1)
      exitPosition(m, 'mon', 0.5)
      const p = m.player.positions.mon
      const limit = (profit ? tp : sl) / 1000
      const payout = calcPositionValue(p, limit)
      m.rooms.mon.mult = limit > 1 ? 1.2 : 0.8
      advance(m, 3)
      assert.equal(m.player.positions.mon, undefined)
      assert.equal(m.player.cash, 500000 + payout)
      assert.equal(m.player.tradeLog.length, 2)
      assert.equal(m.player.tradeLog[0].exitMult, limit)
      const tag = profit ? '[익절 예약 체결]' : '[손절 예약 체결]'
      assert.equal(m.notifications.length, 1)
      assert.ok(m.notifications[0].text.includes(tag))
      assert.ok(m.rooms.mon.feed.some(f => f.kind === 'exit' && f.text.includes(tag)))
    })
  }
}

test('delisting defends long once with slippage and archives the receipt before MON returns', () => {
  const m = createMarket('방어', () => 0.5)
  const r = m.rooms.mon
  enterPosition(m, 'mon', 'long', 1)
  setPositionOrders(m, 'mon', { stopLossPrice: 900 })
  r.peakMult = 2
  r.mult = 0.8
  r.rugAtSec = 0
  advance(m)
  assert.equal(m.player.cash, 873000)
  assert.equal(m.player.tradeLog.length, 1)
  assert.equal(r.status, 'delisted')
  assert.equal(r.relistAt - r.delistedAt, 18)
  assert.equal(enterPosition(m, 'mon', 'long', 1), null)
  assert.equal(setPositionOrders(m, 'mon', { stopLossPrice: null }).ok, false)
  assert.equal(m.graveyard[0], r.settlement)
  assert.deepEqual(r.settlement.receipt, {
    pnl: -127000, peakPrice: 2000, survivalSec: 0.1, drawdownPct: 99.5, defensePrice: 873, label: '손절 방어'
  })
  assert.ok(m.notifications.some(f => f.kind === 'rug' && f.fullWidth))
  assert.ok(r.feed.some(f => f.text.includes('손절 방어')))
  advance(m, 179)
  assert.equal(m.rooms.mon.status, 'delisted')
  advance(m)
  assert.equal(m.rooms.mon.roundNum, r.roundNum + 1)
  assert.equal(m.rooms.mon.mult, 1)
  assert.equal(m.rooms.mon.status, 'active')
})

test('other holdings prevent bankruptcy, short gets no bonus, replacements are market-local', () => {
  const m = createMarket('교체', () => 0.5)
  enterPosition(m, 'mon', 'long', 0.5)
  enterPosition(m, 'mint', 'long', 1)
  m.rooms.mint.rugAtSec = 0
  advance(m)
  assert.equal(m.player.cash, 0)
  assert.equal(isBankrupt(m), false)
  const next = m.rooms.mint.nextCoinId
  assert.ok(!COINS.some(c => c.id === next))
  advance(m, 180)
  assert.equal(m.rooms.mint, undefined)
  assert.equal(m.rooms[next].mult, 1)
  assert.equal(m.rooms[next].candles.length, 1)
  assert.ok(createMarket().rooms.mint)
  exitPosition(m, 'mon')
  const cash = m.player.cash
  enterPosition(m, next, 'short', 1)
  m.rooms[next].rugAtSec = 0
  advance(m)
  assert.ok(Math.abs(m.player.cash - cash) < cash * 0.01)
  assert.notEqual(m.rooms[next].nextCoinId, 'mint')
})

test('multiple rotations keep nine unique slots and bounded history', () => {
  const m = createMarket('시즌', () => 0.5)
  for (let i = 0; i < 4; i++) {
    for (const r of Object.values(m.rooms)) {
      r.phase = 'flying'
      r.rugAtSec = 0
    }
    advance(m, 181)
    assert.equal(new Set(m.activeCoins.map(c => c.id)).size, 9)
    assert.ok(m.activeCoins.some(c => c.lifetimeSec[1] < 60))
    for (const risk of ['low', 'mid', 'high']) assert.equal(m.activeCoins.filter(c => c.risk === risk).length, 3)
    assert.equal(Object.keys(m.rooms).length, 9)
  }
  assert.equal(m.graveyard.length, 30)
})

test('lower short average cancels only an unsafe stop and notifies the player', () => {
  const m = createMarket('재검증', () => 0.5)
  enterPosition(m, 'mon', 'short', 0.5)
  assert.ok(setPositionOrders(m, 'mon', { stopLossPrice: 1200, takeProfitPrice: 400 }).ok)
  m.rooms.mon.mult = 0.5
  enterPosition(m, 'mon', 'short', 1)
  assert.equal(m.player.positions.mon.stopLossPrice, null)
  assert.equal(m.player.positions.mon.takeProfitPrice, 400)
  assert.match(m.notifications[0].text, /해제/)
  m.rooms.mon.rugAtSec = 0
  advance(m)
  assert.equal(m.player.tradeLog.length, 1)
  assert.ok(m.player.tradeLog[0].exitMult > 0.4)
  assert.ok(m.player.cash < INITIAL_SEED * 1.3)
})

test('season ranking uses realized exits and highest remaining entry even after a partial sale', () => {
  const m = createMarket('결산', () => 0.5)
  const room = m.rooms.mon
  room.mult = 1.4
  for (const bp of room.botPositions) {
    bp.side = 'long'
    bp.targetMult = 1.1
  }
  enterPosition(m, 'mon', 'long', 1)
  exitPosition(m, 'mon', 0.5)
  room.rugAtSec = 0
  advance(m)
  const summary = m.graveyard[0]
  assert.equal(summary.topExits.length, 3)
  assert.ok(summary.topExits.every((e, i, a) => i === 0 || e.pnl <= a[i - 1].pnl))
  assert.equal(summary.mostTrapped.name, '결산')
  assert.equal(summary.receipt.pnl, -500000)
  assert.equal(m.player.cash, 500000)
})

test('copy dictionary defaults to toss mode with sanitized strings', () => {
  assert.equal(DEFAULT_COPY_MODE, 'toss')
  assert.equal(COPY.brandName, '야수증권')
  const global = getCopy('global')
  assert.equal(global.brandName, '개미비트')

  const flatStrings = [
    COPY.brandName,
    COPY.brandBadge,
    COPY.pageTitle,
    COPY.riskAwareness,
    COPY.disclaimer,
    ...COPY.longShills,
    ...COPY.shortShills,
    ...COPY.botLongChats,
    ...COPY.botShortChats,
    ...COPY.paidNewsLong,
    ...COPY.paidNewsShort,
    COPY.paidBroadcastLabel('50만콩'),
    COPY.paidBroadcastShortage('50만콩'),
    COPY.longBtn,
    COPY.shortBtn,
    COPY.shortBtnSub,
    COPY.exitAllBtn,
    COPY.exitAllSub,
    COPY.exitHalfProfitSub,
    COPY.exitHalfLossSub,
    COPY.liveStartTicker('100만콩'),
    ...Object.values(COPY.tierLabels),
    ...Object.values(COPY.botBadges),
    COPY.titles.betrayLegend,
    COPY.titles.bankruptFrequent,
    COPY.titles.chaebol,
    COPY.titles.whale,
    COPY.titles.highMult,
    COPY.titles.betraySingle,
    COPY.titles.winStreak,
    COPY.titles.bankruptOnce,
    COPY.titles.challenger('100만콩'),
    COPY.perks.antDesc('100만콩'),
    COPY.perks.shillerName,
    COPY.perks.shillerDesc('50만콩'),
    COPY.perks.whaleName,
    COPY.perks.whaleDesc,
    COPY.perks.chaebolName,
    COPY.perks.chaebolDesc,
    ...Object.values(COPY.botNames),
    ...Object.values(COPY.botReactions).flatMap(arr => arr.map(fn => fn('테스터'))),
    ...COPY.globalEvents.flatMap(ev => [ev.themeLabel, ev.title, ev.effectLabel]),
    ...DAILY_MISSIONS.flatMap(ms => [ms.title, ms.desc]),
    ...COIN_POOL.map(c => c.name)
  ]
  const joined = flatStrings.join(' | ')
  for (const banned of [
    'KRW', '만원', '배팅', '한강', '폐지 줍기', '러그풀', '먹튀', '찌라시', '작전주', '흑우', '숏충이', '급락기원단',
    '구매하기', '판매하기', '내 주식', '조건 주문', '주식 모으기', '주주', '커뮤니티', '지난 정규장보다',
    'Tossface', 'Toss Product Sans'
  ]) {
    assert.ok(!joined.includes(banned), `banned string found in toss copy: ${banned}`)
  }
  assert.ok(!/(?<!\p{L})원(?!\p{L})|\d원/u.test(joined), 'currency unit 원 leaked into toss copy')
  const newCopyJoined = [
    ...Object.values(COPY.botReactions).flatMap(arr => arr.map(fn => fn('테스터'))),
    ...COPY.globalEvents.flatMap(ev => [ev.themeLabel, ev.title, ev.effectLabel]),
    ...DAILY_MISSIONS.flatMap(ms => [ms.title, ms.desc])
  ].join(' | ')
  assert.ok(!newCopyJoined.includes('매수'), '매수 found in new toss copy')

  // Verify all 24 COIN_POOL names in toss mode are unique and free of speculative keywords
  const names = COIN_POOL.map(c => c.name)
  assert.equal(new Set(names).size, 24)
  for (const name of names) {
    for (const bad of ['화성', '떡상', '대박', '존버', '올인']) {
      assert.ok(!name.includes(bad), `speculative keyword ${bad} found in coin name: ${name}`)
    }
  }
})

test('trade markers record entry, scale, profit/loss, short liquidation, and reset on relist', () => {
  const m = createMarket('마커', () => 0.5)
  const r = m.rooms.mon
  r.phase = 'flying'
  r.mult = 1.0

  enterPosition(m, 'mon', 'long', 0.5)
  assert.equal(r.markers.length, 1)
  assert.equal(r.markers[0].kind, 'entry')
  assert.equal(r.markers[0].side, 'long')

  r.mult = 0.8
  enterPosition(m, 'mon', 'long', 0.5)
  assert.equal(r.markers.length, 2)
  assert.equal(r.markers[1].kind, 'scale')

  // Profit partial exit
  r.mult = 1.5
  exitPosition(m, 'mon', 0.5)
  assert.equal(r.markers.at(-1).kind, 'profit')

  // Loss full exit
  r.mult = 0.5
  exitPosition(m, 'mon', 1)
  assert.equal(r.markers.at(-1).kind, 'loss')

  // Short liquidation marker
  r.mult = 1.0
  enterPosition(m, 'mon', 'short', 1)
  r.mult = 2.0
  stepMarket(m, 0.1, () => 0.5)
  assert.equal(r.markers.at(-1).kind, 'loss')
  assert.equal(r.markers.at(-1).side, 'short')

  // Reset on delist -> relist
  r.rugAtSec = 0
  advance(m, 1)
  assert.equal(r.status, 'delisted')
  advance(m, RUGGED_SEC * 10)
  assert.equal(m.rooms.mon.status, 'active')
  assert.equal(m.rooms.mon.markers.length, 0)
})

test('bot @nickname reactions trigger after player actions and obey anti-spam cooldowns', () => {
  const m = createMarket('민수', () => 0.5)
  const r = m.rooms.mon
  r.phase = 'flying'
  r.mult = 1.0

  // Big entry (>= 300k) queues reaction
  enterPosition(m, 'mon', 'long', 0.5)
  assert.equal(r.pendingReactions.length, 1)
  advance(m, 15) // 1.5s
  const mentionsAfterEntry = r.feed.filter(f => f.kind === 'shill' && !f.isSelf && f.text.startsWith('@민수'))
  assert.equal(mentionsAfterEntry.length, 1)
  assert.ok(mentionsAfterEntry[0].senderSide === 'long' || mentionsAfterEntry[0].senderSide === 'short')

  // Advance past reaction throttle and exit with strong profit
  m.nowSec += 10
  r.mult = 1.6
  exitPosition(m, 'mon', 1)
  assert.ok(r.pendingReactions.length >= 1)
  advance(m, 30) // 3.0s
  const allMentions = r.feed.filter(f => f.kind === 'shill' && !f.isSelf && f.text.startsWith('@민수'))
  assert.ok(allMentions.length >= 2)
  // No consecutive duplicate bot sender
  const shills = r.feed.filter(f => f.kind === 'shill')
  for (let i = 1; i < shills.length; i++) {
    if (!shills[i].isSelf && !shills[i - 1].isSelf) {
      assert.notEqual(shills[i].sender, shills[i - 1].sender)
    }
  }
})

test('daily missions track progress, KST rollover, win streak, and single-use claims', () => {
  let state = createDailyMissionState('2026-12-30')
  assert.equal(countClaimableMissions(state), 0)

  // Rollover resets on new day
  const rolled = normalizeDailyMissionState({ ...state, winStreak: 2 }, '2026-12-31')
  assert.equal(rolled.dayKey, '2026-12-31')
  assert.equal(rolled.winStreak, 0)

  // SL set + claim once
  const slRes = recordSlSet(state)
  assert.equal(slRes.newlyCompleted?.id, 'sl_set')
  state = slRes.state
  assert.equal(countClaimableMissions(state), 1)
  const claimOk = claimMissionReward(state, 'sl_set')
  assert.equal(claimOk.ok, true)
  assert.equal(claimOk.reward, 150_000)
  state = claimOk.state
  assert.equal(claimMissionReward(state, 'sl_set').ok, false)

  // Scale-in
  const scRes = recordScaleIn(state)
  assert.equal(scRes.newlyCompleted?.id, 'scale_in')
  state = scRes.state

  // Win streak 3 with loss reset and post-completion retention
  state = recordExitOutcome(state, 50_000).state
  state = recordExitOutcome(state, 60_000).state
  assert.equal(state.winStreak, 2)
  state = recordExitOutcome(state, -10_000).state
  assert.equal(state.winStreak, 0)
  assert.equal(state.progress.win_streak_3, 2)
  state = recordExitOutcome(state, 10_000).state
  state = recordExitOutcome(state, 10_000).state
  const streakDone = recordExitOutcome(state, 10_000)
  assert.equal(streakDone.newlyCompleted?.id, 'win_streak_3')
  state = streakDone.state
  state = recordExitOutcome(state, -5_000).state
  assert.equal(state.progress.win_streak_3, 3)

  // Delist survival
  const dsRes = recordDelistSurvival(state)
  assert.equal(dsRes.newlyCompleted?.id, 'delist_survive')
  assert.equal(countClaimableMissions(dsRes.state), 3)
})

test('global theme market events activate on cycle, emit ticker, and expire cleanly', () => {
  const m = createMarket('이벤트', () => 0.5)
  assert.equal(m.activeEvent, null)
  assert.equal(m.nextEventAt, GLOBAL_EVENT_CYCLE_SEC)

  // Jump close to trigger and step across boundary
  m.nowSec = GLOBAL_EVENT_CYCLE_SEC - 0.05
  const prevTickerLen = m.globalTicker.length
  stepMarket(m, 0.1, () => 0.5)
  assert.ok(m.activeEvent)
  assert.equal(m.activeEvent.theme, 'semi')
  assert.equal(m.nextEventAt, m.activeEvent.startedAt + GLOBAL_EVENT_CYCLE_SEC)
  assert.ok(m.globalTicker.length >= prevTickerLen)
  assert.ok(m.globalTicker[0].text.includes('돌발 이벤트'))

  // Matching office room drifts up more than non-matching food room under neutral RNG
  const monBefore = m.rooms.mon.mult
  const mintBefore = m.rooms.mint.mult
  m.rooms.mon.trend = 0
  m.rooms.mon.trendUntilSec = 9999
  m.rooms.mon.shillBoost = 0
  m.rooms.mon.sellPressure = 0
  m.rooms.mint.trend = 0
  m.rooms.mint.trendUntilSec = 9999
  m.rooms.mint.shillBoost = 0
  m.rooms.mint.sellPressure = 0
  stepMarket(m, 0.1, () => 0.5)
  assert.ok(m.rooms.mon.mult > monBefore)
  assert.equal(m.rooms.mint.mult, mintBefore)

  // Expire after duration
  m.nowSec = m.activeEvent.endsAt - 0.01
  stepMarket(m, 0.1, () => 0.5)
  assert.equal(m.activeEvent, null)
})

test('enterPosition accepts exactStake within balance limits and computes leveraged quantity', () => {
  const m = createMarket('직접입력', () => 0.5)
  const r = m.rooms.mon
  r.phase = 'flying'
  r.mult = 1.0

  // Reject below minimum and above cash
  assert.equal(enterPosition(m, 'mon', 'long', 1, 5, 9_999), null)
  assert.equal(enterPosition(m, 'mon', 'long', 1, 5, INITIAL_SEED + 1), null)
  assert.equal(enterPosition(m, 'mon', 'long', 1, 5, NaN), null)
  assert.equal(m.player.cash, INITIAL_SEED)

  // Deduct exact 50,000 beans (5% of 1,000,000) at 5x leverage
  const ev = enterPosition(m, 'mon', 'long', 1, 5, 50_000)
  assert.equal(ev?.kind, 'order')
  assert.equal(m.player.cash, INITIAL_SEED - 50_000)
  const pos = m.player.positions.mon
  assert.equal(pos.stake, 50_000)
  assert.equal(pos.leverage, 5)
  assert.equal(pos.quantity, (50_000 * 5) / 1000)
  assert.equal(pos.liquidationPrice, 840)
})

test('ultra-only keeps 20 permanent assets bounded and rotates two slots FIFO for an hour', () => {
  let seed = 17
  const rng = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32
  const m = createMarket('test', rng, 'ultra-only')
  const ultra = ['alarmx','fiveleft','latebus','teamdue']
  const core = COIN_POOL.filter(c => !c.delistable)
  assert.deepEqual(COIN_POOL.filter(c => c.delistable).map(c => c.id).sort(), ultra)
  assert.deepEqual(['low','mid','high'].map(r => core.filter(c => c.risk === r).length), [8,8,4])
  assert.deepEqual(core.filter(c => c.risk === 'high').map(c => c.id).sort(), ['mars','pantry','seatdash','tang'])
  for (const c of core) Object.assign(m.rooms[c.id], { rugAtSec: 0, sellPressure: 1 })
  for (let i = 0; i < 36000; i++) {
    const front = m.upcoming[0].id
    const before = m.activeCoins
    const events = stepMarket(m, 0.1, rng)
    if (m.activeCoins !== before) assert.ok(m.rooms[front])
    for (const e of events) if (e.kind === 'rug') assert.ok(ultra.includes(e.coinId))
    for (const c of core) {
      const room = m.rooms[c.id]
      assert.ok(room.status === 'active' && room.roundNum === 1 && room.relistAt === null)
      assert.ok(room.mult >= 0.1 && room.mult <= 10 && Number.isFinite(room.candles.at(-1).close))
    }
    assert.equal(m.activeCoins.length, 22)
    assert.equal(m.upcoming.length, 2)
    assert.equal(new Set([...m.activeCoins, ...m.upcoming].map(c => c.id)).size, 24)
    assert.ok(m.upcoming.every(c => c.delistable && ultra.includes(c.replaces)))
  }
  assert.ok(ultra.every(id => m.seasons[id] > 10))
  assert.ok(m.graveyard.every(g => ultra.includes(g.coinId)))
})

test('permanent assets keep liquidation and limit prices across extreme shocks', () => {
  for (const shock of [-1000, 1000, NaN]) {
    const m = createMarket('test', () => 0.5, 'ultra-only')
    enterPosition(m, 'mon', 'long', 0.25, 20)
    enterPosition(m, 'mars', 'long', 0.25, 1)
    assert.ok(setPositionOrders(m, 'mars', { takeProfitPrice: 11000, stopLossPrice: 9000 }).ok)
    const events = stepMarket(m, 0.1, () => 0.5, r =>
      ['mon','mars'].includes(r.coinId) ? { logShock: shock } : undefined)
    assert.equal(m.rooms.mon.mult, shock < 0 ? 0.1 : shock > 0 ? 10 : 1)
    assert.equal(events.some(e => e.kind === 'liquidation' && e.coinId === 'mon'), shock < 0)
    if (Number.isFinite(shock)) {
      assert.equal(m.player.positions.mars, undefined)
      assert.equal(m.player.tradeLog.find(l => l.coinId === 'mars').exitMult, shock < 0 ? 0.9 : 1.1)
    }
    assert.ok(Number.isFinite(m.player.cash))
  }
})
