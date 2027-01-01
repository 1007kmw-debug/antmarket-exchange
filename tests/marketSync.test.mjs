import assert from 'node:assert/strict'
import test from 'node:test'
import { COIN_BY_ID } from '../src/coins.ts'
import { getRoomLivePrice, getRoomQuotePrice } from '../src/chartUtils.ts'
import { calcRefChangePct, getCoinRefPrice } from '../src/dailyOpen.ts'
import {
  MAX_CANDLES,
  createMarket,
  enterPosition,
  setPositionOrders
} from '../src/engine.ts'
import {
  appendUniqueChat,
  applyMarketSnapshot,
  applyMarketTick,
  applyRoomDelisted,
  applyRoomRelisted,
  applyRoomSnapshot,
  dispatchPortfolioWsMessage,
  evaluateLocalPositionAtPrice,
  filterVisibleChats,
  formatChatTimeHHMM,
  parsePortfolioSnapshot,
  parsePortfolioUpdate
} from '../src/marketSync.ts'
import { interpolatePrice, LivePlayback } from '../src/livePlayback.ts'

test('price path clamps both endpoints and interpolates each segment', () => {
  const path = [120, 90]
  assert.equal(interpolatePrice(100, path, 0), 100)
  assert.equal(interpolatePrice(100, path, 0.25), 110)
  assert.equal(interpolatePrice(100, path, 0.5), 120)
  assert.equal(interpolatePrice(100, path, 0.75), 105)
  assert.equal(interpolatePrice(100, path, 1), 90)
  assert.equal(interpolatePrice(100, path, 2), 90)
})

test('live playback hides future wicks, keeps server OHLC intact and resets across rooms', () => {
  const playback = new LivePlayback()
  const base = { time: 0, open: 100, high: 101, low: 99, close: 100, volume: 2 }
  const room = { coinId: 'mon', roundNum: 1, status: 'active', phase: 'flying', candles: [base] }
  const tick = {
    subscribedCoinId: 'mon', roomPricePath: [110, 120], roomTickIntervalMs: 2000,
    coins: [makeSummary(COIN_BY_ID.mon, { price: 120, phaseElapsed: 2 })],
    roomCandles: [{ ...base, high: 118, low: 95, close: 118 },
      { ...base, time: 2, open: 118, low: 118, high: 120, close: 120 }]
  }
  playback.begin(room, tick, 0)
  room.candles = structuredClone(tick.roomCandles)
  assert.deepEqual(playback.sample(room, 0).candles, [base])
  const mid = playback.sample(room, 975)
  assert.equal(mid.price, 110)
  assert.equal(mid.candles[0].high, 110)
  assert.equal(mid.candles[0].low, 99)
  assert.equal(playback.sample(room, 1950), undefined)
  assert.deepEqual(room.candles, tick.roomCandles)
  assert.equal(playback.sample({ ...room, coinId: 'ot' }, 900), undefined)
  playback.reset()
  assert.equal(playback.sample(room, 900), undefined)
})

function makeSummary(coin, overrides = {}) {
  return {
    id: coin.id,
    ticker: coin.ticker,
    name: coin.name,
    emoji: coin.emoji,
    tag: coin.tag,
    badgeColor: coin.badgeColor,
    risk: coin.risk,
    riskLabel: coin.riskLabel,
    theme: coin.theme,
    basePrice: coin.basePrice,
    price: coin.basePrice,
    changePct: 0,
    sparkline: [1, 1.01, 1],
    roundNum: 1,
    status: 'active',
    phase: 'flying',
    phaseElapsed: 20,
    delistedAt: null,
    relistAt: null,
    nextCoinId: null,
    riders: 12,
    longRatio: 0.6,
    shortRatio: 0.4,
    lastTickDir: 0,
    rumor: '테스트 루머',
    rugReason: '테스트 사유',
    activeWave: null,
    ...overrides
  }
}

test('formatChatTimeHHMM formats valid Unix ms as 24h HH:MM', () => {
  const d = new Date(2026, 0, 1, 9, 5, 0)
  assert.equal(formatChatTimeHHMM(d.getTime()), '09:05')
  assert.equal(formatChatTimeHHMM(Number.NaN), '')
})

test('filterVisibleChats and appendUniqueChat deduplicate, sort, and cap', () => {
  const c1 = { id: 'm1', coinId: 'mon', season: 1, senderId: 'u1', senderNickname: 'A', text: '1', createdAt: 1000 }
  const c2 = { id: 'm2', coinId: 'mon', season: 1, senderId: 'u2', senderNickname: 'B', text: '2', createdAt: 2000 }
  const c3 = { id: 'm3', coinId: 'mon', season: 1, senderId: 'u3', senderNickname: 'C', text: '3', createdAt: 1500 }

  let list = []
  list = appendUniqueChat(list, c1, 2)
  list = appendUniqueChat(list, c2, 2)
  list = appendUniqueChat(list, c2, 2) // duplicate ignored
  assert.equal(list.length, 2)
  list = appendUniqueChat(list, c3, 2) // sorted by createdAt, oldest trimmed
  assert.deepEqual(list.map(c => c.id), ['m3', 'm2'])

  const visible = filterVisibleChats(list, new Set(['u2']))
  assert.deepEqual(visible.map(c => c.id), ['m3'])
})

test('applyMarketSnapshot and applyRoomSnapshot sync coins, graveyard, and candles', () => {
  const market = createMarket('테스터')
  const serverNow = 1_700_000_000_000
  const coins = market.activeCoins.map(c =>
    makeSummary(c, c.id === 'mon' ? { price: 1120, changePct: 12, roundNum: 2, riders: 33 } : {})
  )

  applyMarketSnapshot(
    market,
    {
      coins,
      graveyard: [
        {
          coinId: 'mint',
          ticker: 'KKON',
          name: '카카온',
          season: 1,
          peakPrice: 3200,
          lastTradingPrice: 2100,
          survivalSec: 80,
          delistedAt: serverNow - 5000,
          topExits: [{ name: '고수', pnl: 50000 }],
          mostTrapped: null
        }
      ],
      upcoming: [],
      activeEvent: null,
      hanRiverQueue: 44
    },
    serverNow
  )

  assert.equal(market.rooms.mon.roundNum, 2)
  assert.equal(market.rooms.mon.mult, 1120 / COIN_BY_ID.mon.basePrice)
  assert.equal(market.rooms.mon.riders, 33)
  assert.equal(market.hanRiverQueue, 44)
  assert.equal(market.graveyard.length, 1)
  assert.equal(market.graveyard[0].coinId, 'mint')
  assert.equal(market.graveyard[0].delistedAtMs, serverNow - 5000)

  const chats = applyRoomSnapshot(
    market,
    {
      coinId: 'mon',
      roundNum: 2,
      status: 'active',
      phase: 'flying',
      candles: [
        { time: 0, open: 1000, high: 1050, low: 990, close: 1030, volume: 10 },
        { time: 2, open: 1030, high: 1120, low: 1020, close: 1120, volume: 20 }
      ],
      chat: [
        { id: 'c2', coinId: 'mon', season: 2, senderId: 'u2', senderNickname: 'B', text: '늦음', createdAt: 2000 },
        { id: 'c1', coinId: 'mon', season: 2, senderId: 'u1', senderNickname: 'A', text: '먼저', createdAt: 1000 }
      ],
      feed: [
        { id: 'f1', coinId: 'mon', kind: 'news', text: '서버 공지', tone: 'gold', at: serverNow - 1000 }
      ],
      liquidations: []
    },
    serverNow
  )

  assert.equal(market.rooms.mon.candles.length, 2)
  assert.equal(market.rooms.mon.feed[0].id, 'f1')
  assert.deepEqual(chats.map(c => c.id), ['c1', 'c2'])
})

test('applyMarketTick upserts candles up to MAX_CANDLES and deduplicates feed items', () => {
  const market = createMarket('테스터')
  const serverNow = 1_700_000_010_000
  market.rooms.mon.phase = 'flying'
  market.rooms.mon.candles = Array.from({ length: MAX_CANDLES }, (_, i) => ({
    time: i * 2,
    open: 1000,
    high: 1010,
    low: 990,
    close: 1005,
    volume: 1
  }))
  const coins = market.activeCoins.map(c => makeSummary(c))

  applyMarketTick(
    market,
    {
      coins,
      activeEvent: null,
      hanRiverQueue: 50,
      subscribedCoinId: 'mon',
      roomCandles: [
        { time: MAX_CANDLES * 2, open: 1005, high: 1030, low: 1000, close: 1025, volume: 5 }
      ],
      roomFeed: [
        { id: 'dup-1', coinId: 'mon', kind: 'news', text: '반복', tone: 'gold', at: serverNow },
        { id: 'dup-1', coinId: 'mon', kind: 'news', text: '반복', tone: 'gold', at: serverNow }
      ],
      roomLiquidations: []
    },
    serverNow
  )

  assert.equal(market.rooms.mon.candles.length, MAX_CANDLES)
  assert.equal(market.rooms.mon.candles[MAX_CANDLES - 1].close, 1025)
  assert.equal(market.rooms.mon.feed.filter(f => f.id === 'dup-1').length, 1)
})

test('evaluateLocalPositionAtPrice handles TP fill, SL priority over liq, forced liq, and danger hysteresis', () => {
  // 1) Take profit
  const mTp = createMarket('테스터')
  mTp.rooms.mon.phase = 'flying'
  mTp.rooms.mon.mult = 1
  assert.ok(enterPosition(mTp, 'mon', 'long', 0.5, 5))
  assert.equal(setPositionOrders(mTp, 'mon', { takeProfitPrice: 1100 }).ok, true)
  const tpEvents = evaluateLocalPositionAtPrice(mTp, 'mon', 1120)
  assert.ok(tpEvents.length >= 1)
  assert.equal(mTp.player.positions.mon, undefined)
  assert.ok(mTp.notifications.some(n => n.text.includes('[익절 예약 체결]')))

  // 2) SL fills before liquidation on a gap tick
  const mSl = createMarket('테스터')
  mSl.rooms.mon.phase = 'flying'
  mSl.rooms.mon.mult = 1
  assert.ok(enterPosition(mSl, 'mon', 'long', 0.5, 5)) // liq = 840
  assert.equal(setPositionOrders(mSl, 'mon', { stopLossPrice: 900 }).ok, true)
  const cashBeforeSl = mSl.player.cash
  evaluateLocalPositionAtPrice(mSl, 'mon', 700) // gaps below both SL (900) and liq (840)
  assert.equal(mSl.player.positions.mon, undefined)
  assert.ok(mSl.player.cash > cashBeforeSl) // recovered partial stake at SL 900, not wiped
  assert.ok(mSl.notifications.some(n => n.text.includes('[손절 예약 체결]')))

  // 3) Danger hysteresis (<=2% danger, >=3% nearMiss) and forced liquidation
  const mLiq = createMarket('테스터')
  mLiq.rooms.mon.phase = 'flying'
  mLiq.rooms.mon.mult = 1
  assert.ok(enterPosition(mLiq, 'mon', 'long', 0.5, 5)) // liq = 840
  const evDanger = evaluateLocalPositionAtPrice(mLiq, 'mon', 855) // ~1.75% above 840
  assert.ok(evDanger.some(e => e.kind === 'nearLiquidation'))
  assert.equal(mLiq.player.positions.mon.inDanger, true)
  const evSurvive = evaluateLocalPositionAtPrice(mLiq, 'mon', 875) // ~4.0% above 840
  assert.ok(evSurvive.some(e => e.kind === 'nearMiss'))
  assert.equal(mLiq.player.positions.mon.inDanger, false)
  const evLiq = evaluateLocalPositionAtPrice(mLiq, 'mon', 835)
  assert.ok(evLiq.some(e => e.kind === 'liquidation'))
  assert.equal(mLiq.player.positions.mon, undefined)
  assert.equal(mLiq.player.tradeLog[0].result, 'liq')
})

test('applyRoomDelisted settles long+SL defense, long loss, and frozen short payout', () => {
  const serverNow = 1_700_000_020_000

  // Long with SL -> 손절 방어 at sl * 0.97
  const mDef = createMarket('테스터')
  mDef.rooms.mon.phase = 'flying'
  mDef.rooms.mon.mult = 1
  assert.ok(enterPosition(mDef, 'mon', 'long', 0.5, 5))
  assert.equal(setPositionOrders(mDef, 'mon', { stopLossPrice: 900 }).ok, true)
  applyRoomDelisted(
    mDef,
    {
      coinId: 'mon',
      ticker: 'SMSN',
      name: '삼선전자',
      roundNum: 1,
      delistedAt: serverNow,
      relistAt: serverNow + 18_000,
      peakPrice: 1200,
      lastTradingPrice: 980,
      survivalSec: 60,
      reason: '사유',
      nextCoinId: 'mon',
      graveyardItem: null
    },
    serverNow
  )
  assert.equal(mDef.rooms.mon.status, 'delisted')
  assert.equal(mDef.player.positions.mon, undefined)
  assert.equal(mDef.rooms.mon.settlement.receipt.defensePrice, 900 * 0.97)
  assert.equal(mDef.graveyard.length, 1)
  assert.equal(mDef.graveyard[0].delistedAtMs, serverNow)

  // Long without SL -> full loss
  const mLong = createMarket('테스터')
  mLong.rooms.mon.phase = 'flying'
  mLong.rooms.mon.mult = 1
  assert.ok(enterPosition(mLong, 'mon', 'long', 0.5, 5))
  const cashAfterEnter = mLong.player.cash
  applyRoomDelisted(
    mLong,
    {
      coinId: 'mon',
      ticker: 'SMSN',
      name: '삼선전자',
      roundNum: 1,
      delistedAt: serverNow,
      relistAt: serverNow + 18_000,
      peakPrice: 1200,
      lastTradingPrice: 980,
      survivalSec: 60,
      reason: '사유',
      nextCoinId: 'mon',
      graveyardItem: null
    },
    serverNow
  )
  assert.equal(mLong.player.cash, cashAfterEnter)
  assert.equal(mLong.player.tradeLog[0].result, 'rug')

  // Short -> frozen at lastTradingPrice with frozenAtHalt: true
  const mShort = createMarket('테스터')
  mShort.rooms.mon.phase = 'flying'
  mShort.rooms.mon.mult = 1
  assert.ok(enterPosition(mShort, 'mon', 'short', 0.5, 5))
  const cashAfterShort = mShort.player.cash
  applyRoomDelisted(
    mShort,
    {
      coinId: 'mon',
      ticker: 'SMSN',
      name: '삼선전자',
      roundNum: 1,
      delistedAt: serverNow,
      relistAt: serverNow + 18_000,
      peakPrice: 1200,
      lastTradingPrice: 900, // +10% drop -> 5x short = +50% on 500k stake = +250k
      survivalSec: 60,
      reason: '사유',
      nextCoinId: 'mon',
      graveyardItem: null
    },
    serverNow
  )
  assert.equal(mShort.player.tradeLog[0].frozenAtHalt, true)
  assert.equal(mShort.player.cash, cashAfterShort + 750_000)
})

test('applyRoomRelisted handles both same-coin new season and slot replacement', () => {
  const serverNow = 1_700_000_040_000
  const market = createMarket('테스터')

  // Same-coin season increment (mon)
  const monCoin = COIN_BY_ID.mon
  const r1 = applyRoomRelisted(
    market,
    {
      oldCoinId: 'mon',
      coinId: 'mon',
      roundNum: 3,
      coin: makeSummary(monCoin, { roundNum: 3, phase: 'countdown', phaseElapsed: 0 }),
      upcoming: []
    },
    serverNow
  )
  assert.deepEqual(r1, { oldCoinId: 'mon', newCoinId: 'mon' })
  assert.equal(market.rooms.mon.roundNum, 3)
  assert.equal(market.rooms.mon.status, 'active')
  assert.equal(market.rooms.mon.phase, 'countdown')

  // Replacement of non-mon slot
  const oldId = market.activeCoins.find(c => c.id !== 'mon').id
  const replacementDef = Object.values(COIN_BY_ID).find(c => !market.activeCoins.some(a => a.id === c.id))
  const r2 = applyRoomRelisted(
    market,
    {
      oldCoinId: oldId,
      coinId: replacementDef.id,
      roundNum: 1,
      coin: makeSummary(replacementDef, { roundNum: 1, phase: 'countdown', phaseElapsed: 0 }),
      upcoming: []
    },
    serverNow
  )
  assert.deepEqual(r2, { oldCoinId: oldId, newCoinId: replacementDef.id })
  assert.equal(market.rooms[oldId], undefined)
  assert.ok(market.rooms[replacementDef.id])
  assert.ok(market.activeCoins.some(c => c.id === replacementDef.id))
})

test('parsePortfolioSnapshot, parsePortfolioUpdate, and dispatchPortfolioWsMessage validate and dispatch', () => {
  const wallet = {
    cashBeans: 900_000,
    realizedPnl: 10_000,
    winCount: 1,
    lossCount: 0,
    rescueCount: 0,
    lastRescueAt: null,
    version: 4
  }
  const positions = [
    {
      id: 'p1',
      coinId: 'mon',
      season: 1,
      side: 'long',
      leverage: 5,
      marginBeans: 100_000,
      entryPrice: 1000,
      liqPrice: 840,
      tpPrice: null,
      slPrice: null,
      openedAt: 1_700_000_000_000,
      realizedPnl: 0
    }
  ]

  const snapMsg = {
    v: 1,
    type: 'portfolio.snapshot',
    serverTime: 1_700_000_001_000,
    payload: { wallet, positions }
  }
  assert.ok(parsePortfolioSnapshot(snapMsg))
  assert.equal(parsePortfolioUpdate(snapMsg), null)

  const updMsg = {
    v: 1,
    type: 'portfolio.update',
    serverTime: 1_700_000_002_000,
    payload: { reason: 'open', wallet: { ...wallet, version: 5 }, positions }
  }
  assert.ok(parsePortfolioUpdate(updMsg))
  assert.equal(parsePortfolioSnapshot(updMsg), null)

  const badMsg = {
    v: 1,
    type: 'portfolio.snapshot',
    serverTime: 1_700_000_003_000,
    payload: { wallet: { cashBeans: 'bad' }, positions: [] }
  }
  assert.equal(parsePortfolioSnapshot(badMsg), null)

  let gotSnap = null
  let gotUpd = null
  assert.equal(
    dispatchPortfolioWsMessage(snapMsg, {
      onPortfolioSnapshot: (p, t) => { gotSnap = { p, t } },
      onPortfolioUpdate: (p, t) => { gotUpd = { p, t } }
    }),
    true
  )
  assert.equal(gotSnap.t, 1_700_000_001_000)
  assert.equal(gotUpd, null)

  assert.equal(
    dispatchPortfolioWsMessage(updMsg, {
      onPortfolioSnapshot: () => {},
      onPortfolioUpdate: (p, t) => { gotUpd = { p, t } }
    }),
    true
  )
  assert.equal(gotUpd.p.reason, 'open')
  assert.equal(gotUpd.p.wallet.version, 5)
  assert.equal(dispatchPortfolioWsMessage(badMsg, {}), false)
})

test('server pools sync directly without double-counting and serverAuthoritative skips local fills', () => {
  const market = createMarket('테스터')
  const serverNow = 1_700_000_050_000
  market.rooms.mon.phase = 'flying'
  market.rooms.mon.mult = 1

  const coins = market.activeCoins.map(c =>
    makeSummary(
      c,
      c.id === 'mon'
        ? { price: 1000, longPool: 4_200_000, shortPool: 1_800_000, longRatio: 0.7, shortRatio: 0.3 }
        : {}
    )
  )
  applyMarketSnapshot(market, { coins, graveyard: [], upcoming: [], activeEvent: null, hanRiverQueue: 0 }, serverNow)
  assert.equal(market.rooms.mon.longPool, 4_200_000)
  assert.equal(market.rooms.mon.shortPool, 1_800_000)
  assert.equal(market.rooms.mon.longRatio, 0.7)

  applyRoomSnapshot(
    market,
    {
      coinId: 'mon',
      roundNum: 1,
      status: 'active',
      phase: 'flying',
      longPool: 5_000_000,
      shortPool: 2_500_000,
      longRatio: 2 / 3,
      shortRatio: 1 / 3,
      candles: [],
      chat: [],
      feed: [],
      liquidations: []
    },
    serverNow
  )
  assert.equal(market.rooms.mon.longPool, 5_000_000)
  assert.equal(market.rooms.mon.shortPool, 2_500_000)

  // Open a local mirrored position, then send a tick crossing TP/liq and a delist event in serverAuthoritative mode.
  assert.ok(enterPosition(market, 'mon', 'long', 0.5, 5))
  assert.equal(setPositionOrders(market, 'mon', { takeProfitPrice: 1100, stopLossPrice: 900 }).ok, true)
  const cashBefore = market.player.cash
  const logsBefore = market.player.tradeLog.length

  const tickCoins = market.activeCoins.map(c =>
    makeSummary(
      c,
      c.id === 'mon'
        ? { price: 700, longPool: 3_000_000, shortPool: 2_000_000, longRatio: 0.6, shortRatio: 0.4 }
        : {}
    )
  )
  applyMarketTick(
    market,
    { coins: tickCoins, activeEvent: null, hanRiverQueue: 0 },
    serverNow + 2000,
    { serverAuthoritative: true }
  )
  assert.equal(market.rooms.mon.longPool, 3_000_000)
  assert.equal(market.rooms.mon.shortPool, 2_000_000)
  assert.ok(market.player.positions.mon) // NOT liquidated/stopped locally
  assert.equal(market.player.cash, cashBefore)
  assert.equal(market.player.tradeLog.length, logsBefore)

  applyRoomDelisted(
    market,
    {
      coinId: 'mon',
      ticker: 'SMSN',
      name: '삼선전자',
      roundNum: 1,
      delistedAt: serverNow + 4000,
      relistAt: serverNow + 22_000,
      peakPrice: 1200,
      lastTradingPrice: 900,
      survivalSec: 60,
      reason: '사유',
      nextCoinId: 'mon',
      graveyardItem: null
    },
    serverNow + 4000,
    { serverAuthoritative: true }
  )
  assert.equal(market.rooms.mon.status, 'delisted')
  assert.ok(market.player.positions.mon) // NOT settled locally
  assert.equal(market.player.cash, cashBefore)
  assert.equal(market.player.tradeLog.length, logsBefore)
})

test('getRoomQuotePrice tracks latest applyMarketTick price even when stale candles remain', () => {
  const market = createMarket('테스터')
  const base = COIN_BY_ID.mon.basePrice
  const serverNow = 1_700_000_020_000
  market.rooms.mon.phase = 'flying'
  market.rooms.mon.candles = [
    { time: 0, open: base, high: base, low: base, close: base, volume: 5 }
  ]

  applyMarketTick(
    market,
    {
      coins: market.activeCoins.map(c =>
        makeSummary(c, c.id === 'mon' ? { price: 1185, dailyOpen: 1000, changePct: 18.5 } : {})
      ),
      activeEvent: null,
      hanRiverQueue: 0,
      subscribedCoinId: null,
      roomCandles: [],
      roomFeed: [],
      roomLiquidations: []
    },
    serverNow
  )

  const quotePrice = getRoomQuotePrice(market.rooms.mon, base)
  assert.ok(Math.abs(quotePrice - 1185) < 1e-6)
  assert.ok(Math.abs(calcRefChangePct(quotePrice, getCoinRefPrice(market, 'mon', base)) - 18.5) < 1e-6)
  // Legacy candle-based helper keeps returning the stale candle close.
  assert.equal(getRoomLivePrice(market.rooms.mon, base), base)

  // Countdown phase always reports basePrice.
  market.rooms.mon.phase = 'countdown'
  assert.equal(getRoomQuotePrice(market.rooms.mon, base), base)
})

test('getRoomQuotePrice keeps updating after leaving a detail room subscribed via applyRoomSnapshot', () => {
  const market = createMarket('테스터')
  const base = COIN_BY_ID.mon.basePrice
  const serverNow = 1_700_000_030_000
  applyRoomSnapshot(
    market,
    {
      coinId: 'mon',
      roundNum: 1,
      status: 'active',
      phase: 'flying',
      candles: [
        { time: 0, open: 1000, high: 1120, low: 1000, close: 1120, volume: 12 }
      ],
      chat: [],
      feed: [],
      liquidations: []
    },
    serverNow
  )
  market.rooms.mon.mult = 1120 / base
  assert.ok(Math.abs(getRoomQuotePrice(market.rooms.mon, base) - 1120) < 1e-6)

  // Subsequent ticks subscribe to another coin ('mint'), leaving 'mon' candles stale at 1120.
  for (const nextPrice of [1240, 960]) {
    applyMarketTick(
      market,
      {
        coins: market.activeCoins.map(c =>
          makeSummary(c, c.id === 'mon' ? { price: nextPrice, dailyOpen: 1000 } : {})
        ),
        activeEvent: null,
        hanRiverQueue: 0,
        subscribedCoinId: 'mint',
        roomCandles: [{ time: 2, open: 1000, high: 1010, low: 990, close: 1005, volume: 3 }],
        roomFeed: [],
        roomLiquidations: []
      },
      serverNow + nextPrice
    )
    assert.ok(Math.abs(getRoomQuotePrice(market.rooms.mon, base) - nextPrice) < 1e-6)
    assert.equal(getRoomLivePrice(market.rooms.mon, base), 1120)
  }
})
