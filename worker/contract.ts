import type { BadgeId } from '../src/chatBadges.ts'
import type { CopyMode } from '../src/copy.ts'
import type { MissionId } from '../src/missions.ts'
import type { PeakEventState } from './peakEvents.ts'

export type Health = { ok: true; copyMode: CopyMode; serverTime: number }
export type PublicUser = { publicId: string; nickname: string }
export type Account = PublicUser & { cash: number; copyMode: CopyMode }
export type GuestSession = Account & { guestId: string; sessionToken: string }
export const REPORT_REASONS = ['spam', 'abuse', 'harassment', 'inappropriate', 'other'] as const
export type ReportReason = typeof REPORT_REASONS[number]
export type Success = { ok: true }

export const WS_PROTOCOL_VERSION = 1 as const

export type WsEnvelope<TType extends string, TPayload> = {
  v: typeof WS_PROTOCOL_VERSION
  type: TType
  seq?: number
  requestId?: string
  serverTime: number
  payload: TPayload
}

export type PublicSide = 'long' | 'short'
export type WalletDto = {
  cashBeans: number
  realizedPnl: number
  winCount: number
  lossCount: number
  rescueCount: number
  lastRescueAt: number | null
  version: number
}
export type TpSlPatch = { tpPrice?: number | null; slPrice?: number | null }
export type OpenOrderRequest = TpSlPatch & {
  coinId: string
  side: PublicSide
  leverage: import('../src/leverage.ts').Leverage
  marginBeans: number
  idempotencyKey?: string
  season?: number
}
export type CloseOrderRequest = {
  coinId: string
  mode: 'half' | 'all'
  idempotencyKey?: string
  season?: number
}
export type ServerPositionDto = Omit<OpenOrderRequest, 'idempotencyKey'> & Required<TpSlPatch> & {
  id: string
  season: number
  entryPrice: number
  liqPrice: number | null
  openedAt: number
  realizedPnl: number
}
export type TradeReceiptDto = {
  id: string
  type: 'open' | 'add' | 'half_close' | 'close' | 'tp' | 'sl' | 'liquidation' |
    'delist_shield' | 'delist_loss' | 'delist_short' | 'rescue'
  coinId: string | null
  season: number | null
  side: PublicSide | null
  leverage: number | null
  price: number | null
  marginBeans: number
  realizedPnl: number
  amountDelta: number
  balanceAfter: number
  createdAt: number
}
export type PortfolioSnapshotPayload = { wallet: WalletDto; positions: ServerPositionDto[] }
export type PortfolioResponse = PortfolioSnapshotPayload & { recentTrades: TradeReceiptDto[] }
export type PortfolioUpdatePayload = PortfolioSnapshotPayload & {
  reason: TradeReceiptDto['type'] | 'tpsl' | 'mission_reward'
  receipt?: TradeReceiptDto
}
export type EmergencyRescueStatus = {
  dayKey: string
  freeUsed: number
  freeLimit: number
  freeRemaining: number
  freeRewardBeans: number
  fallbackRewardBeans: number
  cooldownSec: number
  cooldownRemainingMs: number
  nextRewardBeans: number
  nextAvailableAt: number | null
  eligible: boolean
}
export type EmergencyRescueResponse = PortfolioUpdatePayload & {
  rescue: EmergencyRescueStatus
}
export type DailyMissionDto = {
  id: MissionId
  progress: number
  target: number
  rewardBeans: number
  completed: boolean
  claimed: boolean
  claimedAt: number | null
}
export type MissionsResponse = {
  dayKey: string
  resetAt: number
  missions: DailyMissionDto[]
  completedCount: number
  claimedCount: number
  winStreak: number
}
export type MissionClaimResponse = {
  dayKey: string
  missionId: MissionId
  rewardBeans: number
  claimedAt: number
  alreadyClaimed: boolean
  wallet: WalletDto
}
export type LeaderboardResponse = {
  myRank: number | null
  rankings: Array<PublicUser & {
    totalEquity: number
    cashBeans: number
    unrealizedPnl: number
    returnRate: number
    winRate: number
    rank: number
  }>
}
export type PublicRisk = 'low' | 'mid' | 'high'
export type PublicTheme = 'semi' | 'bigtech' | 'platform' | 'crypto'
export type PublicPhase = 'countdown' | 'flying' | 'rugged'
export type PublicStatus = 'active' | 'delisted'

export type PublicCandle = {
  time: number
  open: number
  high: number
  low: number
  close: number
  volume: number
}

export type PublicWaveDto = {
  kind: 'shortSqueeze' | 'longFlush'
  startedAt: number
  durationSec: number
  movePct: number
}

export type PublicGlobalEventDto = {
  id: string
  theme: PublicTheme | 'all'
  themeLabel: string
  title: string
  effectLabel: string
  startedAt: number
  endsAt: number
}

export type PublicAlert = {
  source: 'bot' | 'anonymousTrader' | 'system'
  action: 'large_entry' | 'large_exit' | 'liquidation' | 'cascade'
  side: PublicSide
  leverage?: number
  sizeTier?: string
  count?: number
}

export type PublicFeedItemDto = {
  alert?: PublicAlert
  id: string
  coinId: string
  kind: 'shill' | 'entry' | 'exit' | 'whale' | 'betrayal' | 'squeeze' | 'rug' | 'rumor' | 'news'
  text: string
  tone: 'up' | 'down' | 'neutral' | 'gold' | 'danger'
  at: number
  sender?: string
  senderBadge?: string
  senderSide?: PublicSide
}

export type PublicLiquidationDto = {
  id: string
  name: string
  side: PublicSide
  leverage: number
  price: number
  stake: number
  at: number
}

export type PublicCoinSummaryDto = {
  id: string
  ticker: string
  name: string
  emoji: string
  tag: string
  badgeColor: string
  delistable: boolean
  risk: PublicRisk
  riskLabel: string
  theme: PublicTheme
  basePrice: number
  dailyOpen?: number
  price: number
  changePct: number
  sparkline: number[]
  roundNum: number
  status: PublicStatus
  phase: PublicPhase
  phaseElapsed: number
  delistedAt: number | null
  relistAt: number | null
  nextCoinId: string | null
  riders: number
  longPool?: number
  shortPool?: number
  longRatio: number
  shortRatio: number
  lastTickDir: -1 | 0 | 1
  rumor: string
  rugReason: string
  activeWave: PublicWaveDto | null
}

export type PublicGraveyardItemDto = {
  coinId: string
  ticker: string
  name: string
  season: number
  peakPrice: number
  lastTradingPrice: number
  survivalSec: number
  delistedAt: number
  topExits: { name: string; pnl: number }[]
  mostTrapped: { name: string; entryPrice: number; loss: number } | null
}

export type PublicUpcomingCoinDto = {
  id: string
  ticker: string
  name: string
  emoji: string
  delistable: boolean
  risk: PublicRisk
  riskLabel: string
  theme: PublicTheme
  replaces: string
  rumor: string
  relistAt: number | null
}

export type PositionCard = {
  status: 'open' | 'closed'
  coinId: string
  coinName?: string
  season: number
  side: PublicSide
  leverage: number
  pnl: number
  returnPct: number
  asOf: number
}

export type ChatLike = { messageId: string; coinId: string; likeCount: number; liked?: boolean }

export type ChatMessageDto = {
  badgeId?: BadgeId | null
  holdingSide?: PublicSide | null
  positionCard?: PositionCard | null
  likeCount?: number
  liked?: boolean
  id: string
  coinId: string
  season: number
  senderId: string
  senderNickname: string
  senderSide?: PublicSide
  text: string
  createdAt: number
}

export type RoomChatResponse = {
  coinId: string
  messages: ChatMessageDto[]
}

export type WsErrorCode =
  | 'BAD_JSON'
  | 'UNKNOWN_TYPE'
  | 'INVALID_COIN'
  | 'INVALID_PAYLOAD'
  | 'CHAT_EMPTY'
  | 'CHAT_TOO_LONG'
  | 'CHAT_COOLDOWN'
  | 'CHAT_DISALLOWED'
  | 'INTERNAL_ERROR'

export type SessionReadyPayload = {
  publicId: string
  nickname: string
  copyMode: CopyMode
  blockedUserIds: string[]
}

export type MarketSnapshotPayload = {
  peakEvent: PeakEventState
  coins: PublicCoinSummaryDto[]
  graveyard: PublicGraveyardItemDto[]
  archivedCount?: number
  upcoming: PublicUpcomingCoinDto[]
  activeEvent: PublicGlobalEventDto | null
  hanRiverQueue: number
}

export type RoomSnapshotPayload = {
  longPool?: number
  shortPool?: number
  longRatio?: number
  shortRatio?: number
  coinId: string
  roundNum: number
  status: PublicStatus
  phase: PublicPhase
  candles: PublicCandle[]
  chat: ChatMessageDto[]
  feed: PublicFeedItemDto[]
  liquidations: PublicLiquidationDto[]
}

export type MarketTickPayload = {
  peakEvent: PeakEventState
  coins: PublicCoinSummaryDto[]
  activeEvent: PublicGlobalEventDto | null
  hanRiverQueue: number
  subscribedCoinId?: string
  roomCandles?: PublicCandle[]
  roomPricePath?: number[]
  roomTickIntervalMs?: number
  roomFeed?: PublicFeedItemDto[]
  roomLiquidations?: PublicLiquidationDto[]
}

export type RoomDelistedPayload = {
  coinId: string
  ticker: string
  name: string
  roundNum: number
  delistedAt: number
  relistAt: number
  peakPrice: number
  lastTradingPrice: number
  survivalSec: number
  reason: string
  nextCoinId: string | null
  graveyardItem: PublicGraveyardItemDto | null
}

export type RoomRelistedPayload = {
  oldCoinId: string
  coinId: string
  roundNum: number
  coin: PublicCoinSummaryDto
  upcoming: PublicUpcomingCoinDto[]
}

export type WsErrorPayload = {
  code: WsErrorCode
  message: string
}

export type PongPayload = {
  ts?: number
}

export type ServerWsMessage =
  | WsEnvelope<'portfolio.snapshot', PortfolioSnapshotPayload>
  | WsEnvelope<'portfolio.update', PortfolioUpdatePayload>
  | WsEnvelope<'session.ready', SessionReadyPayload>
  | WsEnvelope<'market.snapshot', MarketSnapshotPayload>
  | WsEnvelope<'room.snapshot', RoomSnapshotPayload>
  | WsEnvelope<'market.tick', MarketTickPayload>
  | WsEnvelope<'room.delisted', RoomDelistedPayload>
  | WsEnvelope<'room.relisted', RoomRelistedPayload>
  | WsEnvelope<'chat.message', ChatMessageDto>
  | WsEnvelope<'chat.like', ChatLike>
  | WsEnvelope<'pong', PongPayload>
  | WsEnvelope<'error', WsErrorPayload>

export type ClientWsMessage =
  | WsEnvelope<'room.subscribe', { coinId: string }>
  | WsEnvelope<'room.unsubscribe', { coinId?: string }>
  | WsEnvelope<'chat.send', { coinId: string; text: string; senderSide?: PublicSide; attachPosition?: boolean }>
  | WsEnvelope<'ping', { ts?: number }>
