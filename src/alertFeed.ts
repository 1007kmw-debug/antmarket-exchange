import type { FeedItem } from './engine.ts'
import type { ChatMessageDto, PublicAlert } from '../worker/contract.ts'

export const LIVE_ALERT_HOLD_MS = 2800

export type AlertBadgeLabel = '속보' | '청산' | '경보'
export type TickerBadgeLabel = '공지' | AlertBadgeLabel
export type AlertTone = 'slate' | 'red' | 'amber'
export type TickerTone = 'neutral' | AlertTone

export type AlertBadgeMeta = {
  badge: AlertBadgeLabel
  tone: AlertTone
  priority: 1 | 2 | 3
  highlight: boolean
}

export type LiveTickerPin = {
  id: string
  priority: number
  expiresAtMs: number
}

export type LiveTickerState = {
  pin: LiveTickerPin | null
  seenIds: Set<string>
}

export type LiveTickerView = {
  kind: 'rug' | 'alert' | 'chat' | 'bot' | 'system' | 'empty'
  id: string | null
  badge?: TickerBadgeLabel
  tone: TickerTone
  highlight: boolean
  isPinned: boolean
  sender?: string
  text: string
}

const MAX_SEEN_IDS = 200
const TRADER_ALERT_ACTIONS = new Set<PublicAlert['action']>([
  'large_entry',
  'large_exit',
  'liquidation',
  'cascade'
])

export function isTraderAlert(
  item: Pick<FeedItem, 'alert'> | null | undefined
): item is { alert: PublicAlert } {
  const alert = item?.alert
  if (!alert) return false
  if (alert.source !== 'anonymousTrader' && alert.source !== 'system') return false
  return TRADER_ALERT_ACTIONS.has(alert.action)
}

export function getAlertBadgeMeta(alert: PublicAlert): AlertBadgeMeta {
  switch (alert.action) {
    case 'cascade':
      return { badge: '경보', tone: 'amber', priority: 3, highlight: true }
    case 'liquidation':
      return { badge: '청산', tone: 'red', priority: 2, highlight: true }
    case 'large_entry':
    case 'large_exit':
    default:
      return { badge: '속보', tone: 'slate', priority: 1, highlight: false }
  }
}

export function formatAlertMetaLabel(alert: PublicAlert): string {
  const sideLabel = alert.side === 'short' ? '숏' : '롱'
  const parts: string[] = []
  if (alert.action === 'cascade') {
    parts.push(alert.side === 'short' ? '숏 스퀴즈' : '롱 투매')
    if (typeof alert.count === 'number' && Number.isFinite(alert.count) && alert.count > 0) {
      parts.push(`${Math.floor(alert.count)}건`)
    }
    return parts.join(' · ')
  }
  if (typeof alert.leverage === 'number' && Number.isFinite(alert.leverage) && alert.leverage > 0) {
    parts.push(`${alert.leverage}배 ${sideLabel}`)
  } else {
    parts.push(sideLabel)
  }
  if (alert.sizeTier) parts.push(alert.sizeTier)
  return parts.join(' · ')
}

export function formatAlertDisplayText(item: Pick<FeedItem, 'text' | 'alert'>): string {
  const raw = typeof item.text === 'string' ? item.text.trim() : ''
  const cleaned = raw.replace(/\bundefined배\s*/g, '').replace(/\s*·\s*undefined\b/g, '').trim()
  if (cleaned) return cleaned
  const alert = item.alert
  if (!alert) return ''
  if (alert.action === 'cascade') {
    return `연쇄 청산 · ${formatAlertMetaLabel(alert)}`
  }
  const label =
    alert.action === 'liquidation'
      ? '강제 청산'
      : alert.action === 'large_entry'
        ? '고래 진입'
        : '대형 정리'
  return `${label} · ${formatAlertMetaLabel(alert)}`
}

export function shouldShowAiBadge(
  item: Pick<FeedItem, 'kind' | 'isSelf' | 'alert'>
): boolean {
  return item.kind === 'shill' && !item.isSelf && !item.alert
}

export function filterTalkFeed(feed: readonly FeedItem[], filter: 'all' | 'chat'): FeedItem[] {
  if (filter === 'all') return [...feed]
  return feed.filter(i => i.kind === 'shill' && !isTraderAlert(i))
}

export type TalkEntry =
  | { type: 'chat'; id: string; sortKey: number; chat: ChatMessageDto }
  | { type: 'feed'; id: string; sortKey: number; item: FeedItem; repeats?: number }

const MAX_SYSTEM_CARDS = 3

function systemKey(entry: TalkEntry) {
  if (entry.type === 'chat' || entry.item.isSelf) return null
  const item = entry.item
  if (isTraderAlert(item)) {
    const { source, action, side } = item.alert
    return [source, action, side].join(':')
  }
  if (item.kind === 'shill') return null
  // Opposite waves share a kind. Other notices may contain distinct names or headlines.
  if (item.kind === 'squeeze' && (item.tone === 'up' || item.tone === 'down')) {
    return item.kind + ':' + item.tone
  }
  return [item.kind, item.tone, item.text].join(':')
}

// Input is chronological. Fold adjacent events before trimming so chat always breaks a run.
export function compactTalkTimeline(entries: readonly TalkEntry[]): TalkEntry[] {
  const rows: TalkEntry[] = []
  let lastKey: string | null = null
  let systemCount = 0
  for (const entry of entries) {
    const key = systemKey(entry)
    const previous = rows.at(-1)
    if (key && key === lastKey && previous?.type === 'feed' && entry.type === 'feed') {
      rows[rows.length - 1] = { ...entry, id: previous.id, repeats: (previous.repeats ?? 1) + 1 }
    } else {
      if (key) systemCount++
      rows.push(entry)
    }
    lastKey = key
  }
  return rows.filter(row => !systemKey(row) || systemCount-- <= MAX_SYSTEM_CARDS)
}

export function getTickerPriority(item: Pick<FeedItem, 'kind' | 'alert'>): number {
  if (item.kind === 'rug') return 4
  if (isTraderAlert(item)) return getAlertBadgeMeta(item.alert).priority
  return 0
}

export function createLiveTickerState(): LiveTickerState {
  return { pin: null, seenIds: new Set<string>() }
}

function rememberSeenId(state: LiveTickerState, id: string) {
  if (state.seenIds.has(id)) return
  state.seenIds.add(id)
  if (state.seenIds.size > MAX_SEEN_IDS) {
    const oldest = state.seenIds.values().next().value
    if (oldest !== undefined) state.seenIds.delete(oldest)
  }
}

export function seedHistoricalAlerts(
  state: LiveTickerState,
  feed: readonly FeedItem[],
  nowSec: number,
  holdMs = LIVE_ALERT_HOLD_MS
): void {
  const maxAgeSec = holdMs / 1000
  for (const item of feed) {
    if (getTickerPriority(item) >= 1 && nowSec - item.at > maxAgeSec) {
      rememberSeenId(state, item.id)
    }
  }
}

export function syncLiveTickerPin(
  state: LiveTickerState,
  feed: readonly FeedItem[],
  nowMs: number,
  holdMs = LIVE_ALERT_HOLD_MS
): LiveTickerPin | null {
  if (state.pin && nowMs >= state.pin.expiresAtMs) {
    state.pin = null
  }

  let best: { item: FeedItem; priority: number } | null = null
  for (const item of feed) {
    const priority = getTickerPriority(item)
    if (priority < 1) continue
    if (state.seenIds.has(item.id)) continue
    rememberSeenId(state, item.id)
    if (!best || priority > best.priority) {
      best = { item, priority }
    }
  }

  if (best && best.priority >= (state.pin?.priority ?? 0)) {
    state.pin = {
      id: best.item.id,
      priority: best.priority,
      expiresAtMs: nowMs + holdMs
    }
  }

  return state.pin
}

export function selectLiveTickerView(params: {
  state: LiveTickerState
  feed: readonly FeedItem[]
  latestChat?: ChatMessageDto
  latestChatReported?: boolean
  nowSec: number
  serverOffsetMs?: number
  nowMs: number
}): LiveTickerView {
  const {
    state,
    feed,
    latestChat,
    latestChatReported = false,
    nowSec,
    serverOffsetMs = 0,
    nowMs
  } = params

  if (state.pin && nowMs < state.pin.expiresAtMs) {
    const pinnedItem = feed.find(item => item.id === state.pin!.id)
    if (pinnedItem) {
      if (pinnedItem.kind === 'rug') {
        return {
          kind: 'rug',
          id: pinnedItem.id,
          badge: '공지',
          tone: 'red',
          highlight: true,
          isPinned: true,
          text: pinnedItem.text
        }
      }
      if (isTraderAlert(pinnedItem)) {
        const meta = getAlertBadgeMeta(pinnedItem.alert)
        return {
          kind: 'alert',
          id: pinnedItem.id,
          badge: meta.badge,
          tone: meta.tone,
          highlight: meta.highlight,
          isPinned: true,
          text: formatAlertDisplayText(pinnedItem)
        }
      }
    }
  }

  const latestMsg = feed[0]
  const latestChatLocalSec = latestChat
    ? nowSec + (latestChat.createdAt - (nowMs + serverOffsetMs)) / 1000
    : -Infinity
  const useHumanChat = !!latestChat && (!latestMsg || latestChatLocalSec >= latestMsg.at)

  if (useHumanChat && latestChat) {
    return {
      kind: 'chat',
      id: `chat:${latestChat.id}`,
      tone: 'neutral',
      highlight: false,
      isPinned: false,
      text: latestChatReported
        ? '신고 접수된 메시지입니다'
        : `${latestChat.senderNickname || '개미'}: ${latestChat.text}`
    }
  }

  if (!latestMsg) {
    return {
      kind: 'empty',
      id: null,
      tone: 'neutral',
      highlight: false,
      isPinned: false,
      text: '한줄톡에서 의견을 나눠보세요'
    }
  }

  if (latestMsg.kind === 'rug') {
    return {
      kind: 'rug',
      id: latestMsg.id,
      badge: '공지',
      tone: 'red',
      highlight: false,
      isPinned: false,
      text: latestMsg.text
    }
  }

  if (isTraderAlert(latestMsg)) {
    const meta = getAlertBadgeMeta(latestMsg.alert)
    return {
      kind: 'alert',
      id: latestMsg.id,
      badge: meta.badge,
      tone: meta.tone,
      highlight: false,
      isPinned: false,
      text: formatAlertDisplayText(latestMsg)
    }
  }

  if (shouldShowAiBadge(latestMsg)) {
    return {
      kind: 'bot',
      id: latestMsg.id,
      tone: 'neutral',
      highlight: false,
      isPinned: false,
      sender: latestMsg.sender || '개미',
      text: latestMsg.text
    }
  }

  return {
    kind: 'system',
    id: latestMsg.id,
    tone: 'neutral',
    highlight: false,
    isPinned: false,
    text: latestMsg.kind === 'shill'
      ? `${latestMsg.sender || '개미'}: ${latestMsg.text}`
      : latestMsg.text
  }
}
