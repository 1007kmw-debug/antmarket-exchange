import assert from 'node:assert/strict'
import test from 'node:test'
import {
  LIVE_ALERT_HOLD_MS,
  compactTalkTimeline,
  createLiveTickerState,
  filterTalkFeed,
  formatAlertDisplayText,
  formatAlertMetaLabel,
  getAlertBadgeMeta,
  getTickerPriority,
  isTraderAlert,
  seedHistoricalAlerts,
  selectLiveTickerView,
  shouldShowAiBadge,
  syncLiveTickerPin
} from '../src/alertFeed.ts'

function makeFeed(overrides = {}) {
  return {
    id: 'f-1',
    coinId: 'mon',
    kind: 'whale',
    text: '고래 진입 · 5배 롱 · 1,000만+',
    tone: 'gold',
    at: 100,
    ...overrides
  }
}

test('isTraderAlert matches anonymousTrader and system alerts, excludes bots and plain feed', () => {
  assert.equal(isTraderAlert(makeFeed({ alert: { source: 'anonymousTrader', action: 'large_entry', side: 'long' } })), true)
  assert.equal(isTraderAlert(makeFeed({ alert: { source: 'anonymousTrader', action: 'large_exit', side: 'short' } })), true)
  assert.equal(isTraderAlert(makeFeed({ alert: { source: 'anonymousTrader', action: 'liquidation', side: 'long' } })), true)
  assert.equal(isTraderAlert(makeFeed({ alert: { source: 'system', action: 'cascade', side: 'short', count: 3 } })), true)
  assert.equal(isTraderAlert(makeFeed({ alert: { source: 'bot', action: 'large_entry', side: 'long' } })), false)
  assert.equal(isTraderAlert(makeFeed({ alert: undefined })), false)
})

test('getAlertBadgeMeta maps badge, tone, priority, and highlight accurately', () => {
  assert.deepEqual(getAlertBadgeMeta({ source: 'anonymousTrader', action: 'large_entry', side: 'long' }), {
    badge: '속보',
    tone: 'slate',
    priority: 1,
    highlight: false
  })
  assert.deepEqual(getAlertBadgeMeta({ source: 'anonymousTrader', action: 'large_exit', side: 'short' }), {
    badge: '속보',
    tone: 'slate',
    priority: 1,
    highlight: false
  })
  assert.deepEqual(getAlertBadgeMeta({ source: 'anonymousTrader', action: 'liquidation', side: 'long' }), {
    badge: '청산',
    tone: 'red',
    priority: 2,
    highlight: true
  })
  assert.deepEqual(getAlertBadgeMeta({ source: 'anonymousTrader', action: 'cascade', side: 'short', count: 4 }), {
    badge: '경보',
    tone: 'amber',
    priority: 3,
    highlight: true
  })
})

test('formatAlertDisplayText and formatAlertMetaLabel handle missing leverage (<5 room) cleanly', () => {
  const noLevAlert = { source: 'anonymousTrader', action: 'large_entry', side: 'short', sizeTier: '대형' }
  assert.equal(formatAlertMetaLabel(noLevAlert), '숏 · 대형')
  assert.doesNotMatch(formatAlertMetaLabel(noLevAlert), /undefined/)

  const synthesized = formatAlertDisplayText(makeFeed({ text: '', alert: noLevAlert }))
  assert.equal(synthesized, '고래 진입 · 숏 · 대형')
  assert.doesNotMatch(synthesized, /undefined/)

  const scrubbed = formatAlertDisplayText(makeFeed({ text: '강제 청산 · undefined배 롱 · 대형', alert: { source: 'anonymousTrader', action: 'liquidation', side: 'long', sizeTier: '대형' } }))
  assert.equal(scrubbed, '강제 청산 · 롱 · 대형')

  const cascade = formatAlertDisplayText(makeFeed({ text: '', alert: { source: 'system', action: 'cascade', side: 'short', count: 5 } }))
  assert.equal(cascade, '연쇄 청산 · 숏 스퀴즈 · 5건')
})

test('shouldShowAiBadge never overlaps alerts and filterTalkFeed excludes alerts under chat filter', () => {
  const botShill = makeFeed({ id: 'b1', kind: 'shill', sender: '신중파개미', isSelf: false, text: '과열 주의' })
  const alertItem = makeFeed({
    id: 'a1',
    kind: 'shill',
    sender: '신중파개미',
    isSelf: false,
    text: '고래 진입 · 롱 · 대형',
    alert: { source: 'anonymousTrader', action: 'large_entry', side: 'long' }
  })
  const selfShill = makeFeed({ id: 's1', kind: 'shill', isSelf: true, text: '내 발언' })
  const plainSys = makeFeed({ id: 'sys1', kind: 'whale', text: '일반 시스템' })

  assert.equal(shouldShowAiBadge(botShill), true)
  assert.equal(shouldShowAiBadge(alertItem), false)
  assert.equal(shouldShowAiBadge(selfShill), false)
  assert.equal(shouldShowAiBadge(plainSys), false)

  const feed = [botShill, alertItem, plainSys]
  assert.deepEqual(filterTalkFeed(feed, 'all').map(i => i.id), ['b1', 'a1', 'sys1'])
  assert.deepEqual(filterTalkFeed(feed, 'chat').map(i => i.id), ['b1'])
})

test('LIVE ticker priority order, expiration, and no re-pinning of expired IDs', () => {
  const state = createLiveTickerState()
  const baseNow = 100_000
  const entryAlert = makeFeed({
    id: 'entry-1',
    kind: 'whale',
    text: '고래 진입 · 5배 롱 · 1,000만+',
    at: 100,
    alert: { source: 'anonymousTrader', action: 'large_entry', side: 'long', leverage: 5, sizeTier: '1,000만+' }
  })
  const liqAlert = makeFeed({
    id: 'liq-1',
    kind: 'squeeze',
    tone: 'danger',
    text: '강제 청산 · 10배 롱 · 500만+',
    at: 101,
    alert: { source: 'anonymousTrader', action: 'liquidation', side: 'long', leverage: 10, sizeTier: '500만+' }
  })
  const cascadeAlert = makeFeed({
    id: 'cas-1',
    kind: 'squeeze',
    tone: 'danger',
    text: '연쇄 청산 · 숏 스퀴즈 · 4건',
    at: 102,
    alert: { source: 'system', action: 'cascade', side: 'short', count: 4 }
  })
  const rugItem = makeFeed({
    id: 'rug-1',
    kind: 'rug',
    tone: 'danger',
    text: '상장폐지 절차 진입',
    at: 103
  })
  const botChat = makeFeed({ id: 'bot-1', kind: 'shill', sender: '신중파개미', text: '차익 실현 구간', at: 104 })

  // Verify priority ranking strictly: rug > cascade > liquidation > large_entry > bot
  assert.ok(getTickerPriority(rugItem) > getTickerPriority(cascadeAlert))
  assert.ok(getTickerPriority(cascadeAlert) > getTickerPriority(liqAlert))
  assert.ok(getTickerPriority(liqAlert) > getTickerPriority(entryAlert))
  assert.ok(getTickerPriority(entryAlert) > getTickerPriority(botChat))

  // Stale alert seeded at mount never hijacks ticker
  const staleState = createLiveTickerState()
  seedHistoricalAlerts(staleState, [liqAlert], 110, LIVE_ALERT_HOLD_MS)
  syncLiveTickerPin(staleState, [botChat, liqAlert], baseNow)
  assert.equal(staleState.pin, null)
  const fallbackView = selectLiveTickerView({
    state: staleState,
    feed: [botChat, liqAlert],
    nowSec: 110,
    nowMs: baseNow
  })
  assert.equal(fallbackView.kind, 'bot')
  assert.equal(fallbackView.isPinned, false)

  // New entry alert gets pinned
  syncLiveTickerPin(state, [botChat, entryAlert], baseNow)
  assert.equal(state.pin?.id, 'entry-1')

  // Higher priority liquidation overrides entry alert immediately
  syncLiveTickerPin(state, [botChat, liqAlert, entryAlert], baseNow + 200)
  assert.equal(state.pin?.id, 'liq-1')

  // Cascade overrides liquidation
  syncLiveTickerPin(state, [cascadeAlert, botChat, liqAlert, entryAlert], baseNow + 400)
  assert.equal(state.pin?.id, 'cas-1')

  // Rug overrides cascade
  syncLiveTickerPin(state, [rugItem, cascadeAlert, botChat, liqAlert], baseNow + 600)
  assert.equal(state.pin?.id, 'rug-1')
  const rugView = selectLiveTickerView({
    state,
    feed: [rugItem, cascadeAlert, botChat, liqAlert],
    nowSec: 105,
    nowMs: baseNow + 700
  })
  assert.equal(rugView.badge, '공지')
  assert.equal(rugView.isPinned, true)

  // After expiration, expired rug/cascade/liq/entry never re-pin; newest human chat wins
  const humanChat = {
    id: 'c1',
    coinId: 'mon',
    season: 1,
    senderId: 'u1',
    senderNickname: '실유저',
    text: '반등인가요',
    createdAt: baseNow + LIVE_ALERT_HOLD_MS + 1000
  }
  syncLiveTickerPin(state, [rugItem, cascadeAlert, botChat, liqAlert], baseNow + 600 + LIVE_ALERT_HOLD_MS + 10)
  assert.equal(state.pin, null)
  const afterView = selectLiveTickerView({
    state,
    feed: [rugItem, cascadeAlert, botChat, liqAlert],
    latestChat: humanChat,
    nowSec: 105,
    nowMs: baseNow + 600 + LIVE_ALERT_HOLD_MS + 10
  })
  assert.equal(afterView.kind, 'chat')
  assert.equal(afterView.text, '실유저: 반등인가요')
  assert.equal(afterView.isPinned, false)
})

function wave(at, tone = 'up', overrides = {}) {
  const id = String(at)
  return { type: 'feed', id, sortKey: at, item: makeFeed({ id, at, kind: 'squeeze', tone, ...overrides }) }
}

test('talk folds only adjacent matching waves and keeps the latest time without mutating input', () => {
  const entries = [wave(1), wave(2), wave(3), wave(4, 'down')]
  const rows = compactTalkTimeline(entries)
  assert.deepEqual(rows.map(r => [r.id, r.item.at, r.repeats]), [['1', 3, 3], ['4', 4, undefined]])
  assert.equal(entries[0].item.at, 1)
  assert.equal(entries[0].repeats, undefined)
})

test('talk keeps three recent cards without trimming chats, AI or personal records', () => {
  const chat = { type: 'chat', id: 'chat:1', sortKey: 3 }
  const bot = wave(6, 'neutral', { kind: 'shill' })
  const own = wave(7, 'danger', { isSelf: true })
  const rows = compactTalkTimeline([wave(0), wave(1, 'down'), wave(2), chat, wave(4), wave(5, 'down'), bot, own])
  assert.deepEqual(rows, [wave(2), chat, wave(4), wave(5, 'down'), bot, own])
})

test('talk groups system cascades by side independently of the underlying liquidation count', () => {
  const cascade = (at, side) => wave(at, 'danger', {
    alert: { source: 'system', action: 'cascade', side, count: at + 2 }
  })
  const rows = compactTalkTimeline([cascade(1, 'short'), cascade(2, 'short'), cascade(3, 'long')])
  assert.equal(rows.length, 2)
  assert.equal(rows[0].repeats, 2)
  assert.equal(rows[0].item.alert.count, 4)
  assert.equal(rows[1].item.alert.side, 'long')
})
