import { CHAT_BADGES, type BadgeId } from './chatBadges.ts'
import { COIN_BY_ID } from './coins.ts'
import { formatSignedPercent } from './currency.ts'
import { calcPositionValue, type Position, type TradeLogItem } from './engine.ts'
import { formatChatTimeHHMM } from './marketSync.ts'
import type {
  ChatLike,
  ChatMessageDto,
  PositionCard,
  PublicSide,
  TradeReceiptDto
} from '../worker/contract.ts'

export type BadgeVisualMeta = {
  id: BadgeId
  symbol: string
  unlockHint: string
  accentBar: 'gold' | 'crimson' | null
  winnerNick: boolean
}

export const BADGE_VISUAL_BY_ID: Record<BadgeId, BadgeVisualMeta> = {
  monthly_1st: {
    id: 'monthly_1st',
    symbol: '⚡',
    unlockHint: '월간 대회 1위 달성 시 해금',
    accentBar: 'gold',
    winnerNick: true
  },
  weekly_1st: {
    id: 'weekly_1st',
    symbol: '👑',
    unlockHint: '주간 대회 1위 달성 시 해금',
    accentBar: 'crimson',
    winnerNick: true
  },
  daily_1st: {
    id: 'daily_1st',
    symbol: '🥇',
    unlockHint: '일간 대회 1위 달성 시 해금',
    accentBar: null,
    winnerNick: true
  },
  contest_top3: {
    id: 'contest_top3',
    symbol: '🏅',
    unlockHint: '대회 3위 안에 들면 해금',
    accentBar: null,
    winnerNick: false
  },
  streak_3: {
    id: 'streak_3',
    symbol: '🔥',
    unlockHint: '방향 예측 3연속 적중 시 해금',
    accentBar: null,
    winnerNick: false
  },
  asset_10m: {
    id: 'asset_10m',
    symbol: '💎',
    unlockHint: '총자산 1,000만콩 달성 시 해금',
    accentBar: null,
    winnerNick: false
  },
  asset_50m: {
    id: 'asset_50m',
    symbol: '💠',
    unlockHint: '총자산 5,000만콩 달성 시 해금',
    accentBar: null,
    winnerNick: false
  },
  asset_100m: {
    id: 'asset_100m',
    symbol: '⚜️',
    unlockHint: '총자산 1억콩 달성 시 해금',
    accentBar: 'gold',
    winnerNick: true
  }
}

export function getChatBadgeDef(badgeId: BadgeId | null | undefined) {
  if (!badgeId) return null
  return CHAT_BADGES.find(b => b.id === badgeId) ?? null
}

export function getBadgeVisual(badgeId: BadgeId | null | undefined): BadgeVisualMeta | null {
  if (!badgeId) return null
  return BADGE_VISUAL_BY_ID[badgeId] ?? null
}

export function resolveChatHoldingSide(
  msg: Pick<ChatMessageDto, 'holdingSide' | 'senderSide'>
): PublicSide | null {
  if (msg.holdingSide !== undefined) return msg.holdingSide
  return msg.senderSide ?? null
}

export function formatFeedPostTime(createdAtMs: number, nowMs: number): string {
  if (!Number.isFinite(createdAtMs)) return ''
  const diffMs = nowMs - createdAtMs
  if (diffMs < 60_000) return '방금'
  if (diffMs < 3_600_000) return `${Math.floor(diffMs / 60_000)}분 전`
  return formatChatTimeHHMM(createdAtMs)
}

export function formatSignedPct2(pct: number): string {
  const v = Number.isFinite(pct) ? pct : 0
  const absRounded = Math.round(Math.abs(v) * 100) / 100
  if (absRounded === 0) return '0.00%'
  return `${v > 0 ? '+' : '-'}${absRounded.toFixed(2)}%`
}

export function applyChatLikeUpdate(
  chats: ChatMessageDto[],
  update: ChatLike
): ChatMessageDto[] {
  const idx = chats.findIndex(m => m.id === update.messageId)
  if (idx < 0) return chats
  const prev = chats[idx]
  const nextCount = Math.max(0, update.likeCount)
  const nextLiked = update.liked !== undefined ? update.liked : prev.liked
  if (prev.likeCount === nextCount && prev.liked === nextLiked) return chats
  const copy = chats.slice()
  copy[idx] = { ...prev, likeCount: nextCount, liked: nextLiked }
  return copy
}

export function applyChatLikeToMap(
  byCoin: Record<string, ChatMessageDto[]>,
  update: ChatLike
): Record<string, ChatMessageDto[]> {
  const list = byCoin[update.coinId]
  if (!list) return byCoin
  const nextList = applyChatLikeUpdate(list, update)
  if (nextList === list) return byCoin
  return { ...byCoin, [update.coinId]: nextList }
}

export function toggleOptimisticChatLike(
  chats: ChatMessageDto[],
  messageId: string
): { next: ChatMessageDto[]; previous: ChatMessageDto | null } {
  const idx = chats.findIndex(m => m.id === messageId)
  if (idx < 0) return { next: chats, previous: null }
  const prev = chats[idx]
  const liked = prev.liked !== true
  const likeCount = Math.max(0, (prev.likeCount ?? 0) + (liked ? 1 : -1))
  const copy = chats.slice()
  copy[idx] = { ...prev, liked, likeCount }
  return { next: copy, previous: prev }
}

export function revertChatLike(
  byCoin: Record<string, ChatMessageDto[]>,
  coinId: string,
  messageId: string,
  previous: Pick<ChatMessageDto, 'likeCount' | 'liked'>
): Record<string, ChatMessageDto[]> {
  const list = byCoin[coinId]
  if (!list) return byCoin
  const idx = list.findIndex(item => item.id === messageId)
  if (idx < 0) return byCoin
  const next = list.slice()
  next[idx] = { ...next[idx], likeCount: previous.likeCount ?? 0, liked: previous.liked ?? false }
  return { ...byCoin, [coinId]: next }
}

export async function executeChatLikeToggle(params: {
  coinId: string
  messageId: string
  isLive: boolean
  busyIds: Set<string>
  getCurrentChats: () => Record<string, ChatMessageDto[]>
  setChats: (updater: (prev: Record<string, ChatMessageDto[]>) => Record<string, ChatMessageDto[]>) => void
  sendLike: (messageId: string) => Promise<ChatLike>
  onError?: (err: unknown) => void
}): Promise<boolean> {
  const { coinId, messageId, isLive, busyIds, getCurrentChats, setChats, sendLike, onError } = params
  if (busyIds.has(messageId)) return false
  const list = getCurrentChats()[coinId]
  const current = list?.find(item => item.id === messageId)
  if (!current) return false
  const fallback = { likeCount: current.likeCount ?? 0, liked: current.liked ?? false }

  setChats(prev => {
    const prevList = prev[coinId]
    if (!prevList) return prev
    const res = toggleOptimisticChatLike(prevList, messageId)
    return res.next === prevList ? prev : { ...prev, [coinId]: res.next }
  })

  if (!isLive || messageId.startsWith('local-')) return true

  busyIds.add(messageId)
  try {
    const res = await sendLike(messageId)
    setChats(prev => applyChatLikeToMap(prev, res))
    return true
  } catch (err) {
    setChats(prev => revertChatLike(prev, coinId, messageId, fallback))
    onError?.(err)
    return false
  } finally {
    busyIds.delete(messageId)
  }
}

const CLOSED_RECEIPT_TYPES = new Set<TradeReceiptDto['type']>([
  'close',
  'tp',
  'sl',
  'liquidation',
  'delist_shield',
  'delist_loss',
  'delist_short'
])

export type AttachPositionCandidate = PositionCard

export function getAttachablePositionSummary(params: {
  coinId: string
  season: number
  basePrice: number
  livePrice: number
  openPos: Position | undefined
  isServerMode: boolean
  serverRecentTrades: TradeReceiptDto[]
  localTradeLog: TradeLogItem[]
  nowMs: number
}): AttachPositionCandidate | null {
  const {
    coinId,
    season,
    basePrice,
    livePrice,
    openPos,
    isServerMode,
    serverRecentTrades,
    localTradeLog,
    nowMs
  } = params

  const coinName = COIN_BY_ID[coinId]?.name ?? coinId

  if (openPos && basePrice > 0 && livePrice > 0) {
    const val = calcPositionValue(openPos, livePrice / basePrice)
    const pnl = val - openPos.stake
    const returnPct = openPos.stake > 0 ? (pnl / openPos.stake) * 100 : 0
    return {
      status: 'open',
      coinId,
      coinName,
      season,
      side: openPos.side,
      leverage: openPos.leverage,
      pnl,
      returnPct,
      asOf: nowMs
    }
  }

  if (isServerMode) {
    const receipt = serverRecentTrades.find(
      r =>
        r.coinId === coinId &&
        r.season === season &&
        CLOSED_RECEIPT_TYPES.has(r.type) &&
        (r.side === 'long' || r.side === 'short') &&
        r.leverage != null &&
        r.leverage > 0 &&
        r.marginBeans > 0
    )
    if (!receipt || !receipt.side || !receipt.leverage) return null
    return {
      status: 'closed',
      coinId,
      coinName,
      season,
      side: receipt.side,
      leverage: receipt.leverage,
      pnl: receipt.realizedPnl,
      returnPct: (receipt.realizedPnl / receipt.marginBeans) * 100,
      asOf: receipt.createdAt
    }
  }

  const log = localTradeLog.find(entry => entry.coinId === coinId && entry.stake > 0)
  if (!log) return null
  return {
    status: 'closed',
    coinId,
    coinName,
    season,
    side: log.side,
    leverage: log.leverage,
    pnl: log.pnl,
    returnPct: (log.pnl / log.stake) * 100,
    asOf: nowMs
  }
}

export function formatPositionCardCoinName(
  card: Pick<PositionCard, 'coinId' | 'coinName'>
): string {
  return (card.coinName ?? COIN_BY_ID[card.coinId]?.name ?? card.coinId).replace(/\s+\d+\.\d+$/, '')
}

export function formatAttachChipSummary(candidate: AttachPositionCandidate): string {
  const sideLabel = candidate.side === 'long' ? '롱' : '숏'
  return `${sideLabel} ${candidate.leverage}배 ${formatSignedPercent(candidate.returnPct)}`
}
