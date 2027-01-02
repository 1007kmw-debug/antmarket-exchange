import test from 'node:test'
import assert from 'node:assert/strict'
import { CHAT_BADGES } from '../src/chatBadges.ts'
import {
  BADGE_VISUAL_BY_ID,
  applyChatLikeToMap,
  applyChatLikeUpdate,
  executeChatLikeToggle,
  formatAttachChipSummary,
  formatFeedPostTime,
  formatPositionCardCoinName,
  formatSignedPct2,
  getAttachablePositionSummary,
  resolveChatHoldingSide,
  toggleOptimisticChatLike
} from '../src/chatFeed.ts'

function msg(overrides = {}) {
  return {
    id: 'm1',
    coinId: 'mon',
    season: 1,
    senderId: 'u1',
    senderNickname: '야수마스터',
    text: '테스트',
    createdAt: 1_700_000_000_000,
    likeCount: 2,
    liked: true,
    ...overrides
  }
}

test('all 8 CHAT_BADGES have matching visual metadata and champion accents', () => {
  assert.equal(CHAT_BADGES.length, 8)
  for (const badge of CHAT_BADGES) {
    const meta = BADGE_VISUAL_BY_ID[badge.id]
    assert.ok(meta, badge.id)
    assert.ok(meta.symbol.length > 0)
    assert.ok(meta.unlockHint.length > 0)
  }
  assert.equal(BADGE_VISUAL_BY_ID.monthly_1st.accentBar, 'gold')
  assert.equal(BADGE_VISUAL_BY_ID.weekly_1st.accentBar, 'crimson')
  assert.equal(BADGE_VISUAL_BY_ID.daily_1st.accentBar, null)
  assert.equal(BADGE_VISUAL_BY_ID.contest_top3.winnerNick, false)
  assert.equal(BADGE_VISUAL_BY_ID.asset_50m.symbol, '💠')
  assert.equal(BADGE_VISUAL_BY_ID.asset_50m.accentBar, null)
  assert.equal(BADGE_VISUAL_BY_ID.asset_50m.winnerNick, false)
  assert.equal(BADGE_VISUAL_BY_ID.asset_100m.symbol, '⚜️')
  assert.equal(BADGE_VISUAL_BY_ID.asset_100m.accentBar, 'gold')
  assert.equal(BADGE_VISUAL_BY_ID.asset_100m.winnerNick, true)
})

test('resolveChatHoldingSide preserves explicit null over legacy senderSide', () => {
  assert.equal(resolveChatHoldingSide({ holdingSide: null, senderSide: 'long' }), null)
  assert.equal(resolveChatHoldingSide({ holdingSide: 'short', senderSide: 'long' }), 'short')
  assert.equal(resolveChatHoldingSide({ senderSide: 'long' }), 'long')
  assert.equal(resolveChatHoldingSide({}), null)
})

test('formatFeedPostTime and formatSignedPct2 format relative feed times and 2-decimal returns', () => {
  const now = Date.parse('2027-01-02T15:00:00+09:00')
  assert.equal(formatFeedPostTime(now - 20_000, now), '방금')
  assert.equal(formatFeedPostTime(now - 4 * 60_000, now), '4분 전')
  assert.match(formatFeedPostTime(now - 2 * 3_600_000, now), /^\d{2}:\d{2}$/)
  assert.equal(formatSignedPct2(85.7), '+85.70%')
  assert.equal(formatSignedPct2(-12.345), '-12.35%')
  assert.equal(formatSignedPct2(-0.001), '0.00%')
  assert.equal(formatSignedPct2(Number.NaN), '0.00%')
})

test('applyChatLikeUpdate preserves viewer liked state when broadcast omits liked', () => {
  const list = [msg({ id: 'm1', likeCount: 2, liked: true }), msg({ id: 'm2', likeCount: 0, liked: false })]
  const afterBroadcast = applyChatLikeUpdate(list, { coinId: 'mon', messageId: 'm1', likeCount: 5 })
  assert.equal(afterBroadcast[0].likeCount, 5)
  assert.equal(afterBroadcast[0].liked, true)
  const afterExplicit = applyChatLikeToMap(
    { mon: afterBroadcast },
    { coinId: 'mon', messageId: 'm1', likeCount: 4, liked: false }
  )
  assert.equal(afterExplicit.mon[0].likeCount, 4)
  assert.equal(afterExplicit.mon[0].liked, false)
  assert.equal(applyChatLikeToMap(afterExplicit, { coinId: 'other', messageId: 'm1', likeCount: 9 }), afterExplicit)
})

test('toggleOptimisticChatLike flips count and clamps at zero', () => {
  const list = [msg({ id: 'm1', likeCount: 0, liked: false })]
  const on = toggleOptimisticChatLike(list, 'm1')
  assert.equal(on.next[0].liked, true)
  assert.equal(on.next[0].likeCount, 1)
  const off = toggleOptimisticChatLike(on.next, 'm1')
  assert.equal(off.next[0].liked, false)
  assert.equal(off.next[0].likeCount, 0)
})

test('getAttachablePositionSummary matches open position, closed receipt rules, and offline fallback', () => {
  const openPos = {
    coinId: 'mon',
    side: 'long',
    leverage: 10,
    stake: 500_000,
    entryMult: 1,
    avgEntryPrice: 1000,
    quantity: 500,
    openedAt: 0,
    inDanger: false,
    closestPct: 100
  }
  const openSummary = getAttachablePositionSummary({
    coinId: 'mon',
    season: 2,
    basePrice: 1000,
    livePrice: 1085.7,
    openPos,
    isServerMode: true,
    serverRecentTrades: [],
    localTradeLog: [],
    nowMs: 12345
  })
  assert.equal(openSummary.status, 'open')
  assert.equal(openSummary.leverage, 10)
  assert.equal(formatAttachChipSummary(openSummary), '롱 10배 +85.7%')

  const closedReceipt = {
    id: 'r1',
    type: 'close',
    coinId: 'mon',
    season: 2,
    side: 'short',
    leverage: 5,
    price: 900,
    marginBeans: 200_000,
    realizedPnl: 40_000,
    amountDelta: 240_000,
    balanceAfter: 1_040_000,
    createdAt: 5555
  }
  const closed = getAttachablePositionSummary({
    coinId: 'mon',
    season: 2,
    basePrice: 1000,
    livePrice: 1000,
    openPos: undefined,
    isServerMode: true,
    serverRecentTrades: [
      { ...closedReceipt, id: 'wrong-season', season: 1 },
      { ...closedReceipt, id: 'zero-margin', marginBeans: 0 },
      { ...closedReceipt, id: 'wrong-type', type: 'open' },
      closedReceipt
    ],
    localTradeLog: [],
    nowMs: 9999
  })
  assert.deepEqual(closed, {
    status: 'closed',
    coinId: 'mon',
    coinName: '삼선전자',
    season: 2,
    side: 'short',
    leverage: 5,
    pnl: 40_000,
    returnPct: 20,
    asOf: 5555
  })
  assert.equal(formatPositionCardCoinName(closed), '삼선전자')
  assert.equal(formatPositionCardCoinName({ coinId: 'mon' }), '삼선전자')
  assert.equal(formatPositionCardCoinName({ coinId: 'mon', coinName: '삼선전자 3.0' }), '삼선전자')

  const offline = getAttachablePositionSummary({
    coinId: 'mon',
    season: 1,
    basePrice: 1000,
    livePrice: 1000,
    openPos: undefined,
    isServerMode: false,
    serverRecentTrades: [],
    localTradeLog: [
      {
        id: 't1',
        coinId: 'mon',
        coinName: '삼선전자',
        side: 'long',
        leverage: 3,
        stake: 100_000,
        payout: 120_000,
        pnl: 20_000,
        entryMult: 1,
        exitMult: 1.06,
        result: 'win',
        at: 10
      }
    ],
    nowMs: 7777
  })
  assert.equal(offline.status, 'closed')
  assert.equal(offline.returnPct, 20)
})

test('executeChatLikeToggle fires sendLike even when setChats defers updaters (React 19 batching) and rolls back on error', async () => {
  let state = { mon: [msg({ id: 'm1', likeCount: 2, liked: false })] }
  const queued = []
  const flush = () => {
    while (queued.length) {
      const fn = queued.shift()
      state = fn(state)
    }
  }
  const setChats = updater => { queued.push(updater) }
  const busyIds = new Set()
  const calls = []
  const errors = []

  const ok = await executeChatLikeToggle({
    coinId: 'mon',
    messageId: 'm1',
    isLive: true,
    busyIds,
    getCurrentChats: () => state,
    setChats,
    sendLike: async id => {
      calls.push(id)
      return { coinId: 'mon', messageId: id, likeCount: 4, liked: true }
    },
    onError: err => errors.push(err)
  })
  assert.equal(ok, true)
  assert.deepEqual(calls, ['m1'])
  assert.equal(busyIds.size, 0)
  assert.equal(errors.length, 0)
  flush()
  assert.equal(state.mon[0].likeCount, 4)
  assert.equal(state.mon[0].liked, true)

  // Rejection rolls back cleanly to pre-click values and clears busyIds.
  const failed = await executeChatLikeToggle({
    coinId: 'mon',
    messageId: 'm1',
    isLive: true,
    busyIds,
    getCurrentChats: () => state,
    setChats,
    sendLike: async () => { throw new Error('network down') },
    onError: err => errors.push(err)
  })
  assert.equal(failed, false)
  assert.equal(busyIds.size, 0)
  assert.equal(errors.length, 1)
  flush()
  assert.equal(state.mon[0].likeCount, 4)
  assert.equal(state.mon[0].liked, true)

  // Offline / local messages update optimistically without calling sendLike.
  state = { mon: [msg({ id: 'local-1', likeCount: 0, liked: false })] }
  calls.length = 0
  await executeChatLikeToggle({
    coinId: 'mon',
    messageId: 'local-1',
    isLive: true,
    busyIds,
    getCurrentChats: () => state,
    setChats,
    sendLike: async id => {
      calls.push(id)
      return { coinId: 'mon', messageId: id, likeCount: 1, liked: true }
    }
  })
  assert.deepEqual(calls, [])
  flush()
  assert.equal(state.mon[0].likeCount, 1)
  assert.equal(state.mon[0].liked, true)
})
