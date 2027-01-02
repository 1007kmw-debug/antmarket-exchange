import type { BadgeId, BadgeProfile } from './chatBadges'
import type { ChatLike } from '../worker/contract'
export type { BadgeId, BadgeProfile } from './chatBadges'
export type { ChatLike, PositionCard } from '../worker/contract'
import { apiBase, authHeaders, clearSession, marketSocket, rememberSession, restoreSession, wsBase } from './aitBridge.ts'
export { clearSession as clearStoredSession }
import {
  kstTodayKey,
  summarizeTraders,
  validateTraderPayload,
  type LeaderboardStats,
  type SubmitTraderRequest,
  type SubmitTraderResponse,
  type TraderEntry
} from './leaderboard.ts'

import { COPY } from './copy.ts'
import type { MissionId } from './missions.ts'
export type { MissionId } from './missions.ts'
export type { PeakEventState } from '../worker/peakEvents.ts'
import type {
  EmergencyRescueResponse, EmergencyRescueStatus,
  MissionsResponse, MissionClaimResponse,
  LeaderboardResponse, PortfolioResponse, PortfolioUpdatePayload, OpenOrderRequest, CloseOrderRequest, TpSlPatch
} from '../worker/contract'
export type {
  DailyMissionDto, EmergencyRescueResponse, EmergencyRescueStatus, MissionsResponse, MissionClaimResponse,
  WalletDto, ServerPositionDto, TradeReceiptDto, PortfolioResponse, LeaderboardResponse,
  PortfolioSnapshotPayload, PortfolioUpdatePayload, OpenOrderRequest, CloseOrderRequest, TpSlPatch
} from '../worker/contract'
import type {
  Account,
  ChatMessageDto,
  ClientWsMessage,
  GuestSession,
  Health,
  MarketSnapshotPayload,
  MarketTickPayload,
  PongPayload,
  PublicCandle,
  PublicCoinSummaryDto,
  PublicFeedItemDto,
  PublicGlobalEventDto,
  PublicGraveyardItemDto,
  PublicLiquidationDto,
  PublicPhase,
  PublicRisk,
  PublicSide,
  PublicStatus,
  PublicTheme,
  PublicUpcomingCoinDto,
  PublicUser,
  PublicWaveDto,
  ReportReason,
  RoomChatResponse,
  RoomDelistedPayload,
  RoomRelistedPayload,
  RoomSnapshotPayload,
  ServerWsMessage,
  SessionReadyPayload,
  Success,
  WsEnvelope,
  WsErrorCode,
  WsErrorPayload
} from '../worker/contract'
import { WS_PROTOCOL_VERSION } from '../worker/contract.ts'

export { REPORT_REASONS, WS_PROTOCOL_VERSION } from '../worker/contract.ts'
export type {
  Account,
  ChatMessageDto,
  ClientWsMessage,
  GuestSession,
  Health,
  MarketSnapshotPayload,
  MarketTickPayload,
  PongPayload,
  PublicCandle,
  PublicCoinSummaryDto,
  PublicFeedItemDto,
  PublicGlobalEventDto,
  PublicGraveyardItemDto,
  PublicLiquidationDto,
  PublicPhase,
  PublicRisk,
  PublicSide,
  PublicStatus,
  PublicTheme,
  PublicUpcomingCoinDto,
  PublicUser,
  PublicWaveDto,
  ReportReason,
  RoomChatResponse,
  RoomDelistedPayload,
  RoomRelistedPayload,
  RoomSnapshotPayload,
  ServerWsMessage,
  SessionReadyPayload,
  Success,
  WsEnvelope,
  WsErrorCode,
  WsErrorPayload
}

const LOCAL_TRADERS_KEY = 'rugpull.localTraders.v3'

const SEED_BOTS: Array<Omit<TraderEntry, 'dayKey' | 'updatedAt'>> = [
  { id: 'seed-1', nickname: COPY.botNames.b1, equity: 18_420_000, maxMult: 14.8, betrayals: 2, bankruptcies: 0, title: COPY.titles.whale },
  { id: 'seed-2', nickname: COPY.botNames.b5, equity: 7_850_000, maxMult: 6.2, betrayals: 9, bankruptcies: 1, title: COPY.titles.betrayLegend },
  { id: 'seed-3', nickname: COPY.botNames.b3, equity: 5_210_000, maxMult: 11.4, betrayals: 0, bankruptcies: 2, title: COPY.titles.highMult },
  { id: 'seed-4', nickname: COPY.botNames.b8, equity: 640_000, maxMult: 2.1, betrayals: 1, bankruptcies: 7, title: COPY.titles.bankruptFrequent },
  { id: 'seed-5', nickname: '민초수호자', equity: 3_480_000, maxMult: 4.5, betrayals: 3, bankruptcies: 1, title: COPY.titles.betrayLegend },
  { id: 'seed-6', nickname: COPY.botNames.b12, equity: 2_190_000, maxMult: 1.8, betrayals: 0, bankruptcies: 0, title: COPY.titles.winStreak }
]

function readLocal(dayKey: string): TraderEntry[] {
  try {
    const raw = localStorage.getItem(LOCAL_TRADERS_KEY)
    const parsed = raw ? (JSON.parse(raw) as TraderEntry[]) : []
    const valid = Array.isArray(parsed) ? parsed.filter(e => e && e.dayKey === dayKey) : []
    if (valid.length === 0) {
      const nowIso = new Date().toISOString()
      return SEED_BOTS.map(b => ({ ...b, dayKey, updatedAt: nowIso }))
    }
    return valid
  } catch {
    const nowIso = new Date().toISOString()
    return SEED_BOTS.map(b => ({ ...b, dayKey, updatedAt: nowIso }))
  }
}

function writeLocal(entries: TraderEntry[]) {
  try {
    localStorage.setItem(LOCAL_TRADERS_KEY, JSON.stringify(entries.slice(-150)))
  } catch {}
}

export function fetchLeaderboard(): Promise<LeaderboardStats>
export function fetchLeaderboard(mode: 'server'): Promise<LeaderboardResponse>
export async function fetchLeaderboard(mode?: 'server'): Promise<LeaderboardStats | LeaderboardResponse> {
  if (mode === 'server') return requestApi<LeaderboardResponse>('/leaderboard')
  try {
    const res = await fetch(apiBase + '/api/stats', { headers: { accept: 'application/json' } })
    const ct = (res.headers.get('content-type') || '').toLowerCase()
    if (res.ok && ct.includes('application/json')) {
      const data = (await res.json()) as LeaderboardStats
      if (data && Array.isArray(data.topEquity)) {
        return { ...data, source: 'live' }
      }
    }
  } catch {}
  const dayKey = kstTodayKey()
  return summarizeTraders(readLocal(dayKey), dayKey, 'local')
}

export async function syncTraderScore(payload: SubmitTraderRequest): Promise<SubmitTraderResponse> {
  try {
    const res = await fetch(apiBase + '/api/score', {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify(payload)
    })
    const ct = (res.headers.get('content-type') || '').toLowerCase()
    if (res.ok && ct.includes('application/json')) {
      const data = (await res.json()) as SubmitTraderResponse
      if (data && data.stats && Array.isArray(data.stats.topEquity)) {
        return { ...data, stats: { ...data.stats, source: 'live' } }
      }
    }
  } catch {}

  const dayKey = kstTodayKey()
  const entries = readLocal(dayKey)
  const validated = validateTraderPayload(payload)
  if (!validated.ok) {
    const stats = summarizeTraders(entries, dayKey, 'local')
    return { id: payload.id || '', rank: Math.max(1, stats.totalTraders), stats }
  }
  const d = validated.data
  const id =
    d.id ||
    (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `local-${Date.now()}`)
  const nowIso = new Date().toISOString()
  const idx = entries.findIndex(e => e.id === id)
  const row: TraderEntry = {
    id,
    dayKey,
    nickname: d.nickname,
    equity: d.equity,
    maxMult: d.maxMult,
    betrayals: d.betrayals,
    bankruptcies: d.bankruptcies,
    title: d.title,
    updatedAt: nowIso
  }
  if (idx >= 0) entries[idx] = row
  else entries.push(row)
  writeLocal(entries)

  const stats = summarizeTraders(entries, dayKey, 'local')
  const sorted = [...entries].sort((a, b) => b.equity - a.equity || b.maxMult - a.maxMult)
  const rank = Math.max(1, sorted.findIndex(e => e.id === id) + 1)
  return { id, rank, stats }
}

// Account operations require a live server. Browser sessions use the HttpOnly cookie.
export class ApiError extends Error {
  readonly status: number

  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

export async function requestApi<T>(path: string, method = 'GET', data?: object): Promise<T> {
  const response = await fetch(apiBase + '/api' + path, {
    method,
    credentials: 'same-origin',
    headers: { ...authHeaders(), accept: 'application/json', ...(data ? { 'content-type': 'application/json' } : {}) },
    body: data ? JSON.stringify(data) : undefined
  })
  const result = await response.json().catch(() => null)
  if (!response.ok || !result || typeof result !== 'object') {
    const message = typeof result?.error === 'string' ? result.error.trim() : ''
    throw new ApiError(response.status, message || 'Invalid API response')
  }
  return result as T
}

export const fetchHealth = () => requestApi<Health>('/health')
export const fetchPortfolio = () => requestApi<PortfolioResponse>('/portfolio')
export const fetchMissions = () => requestApi<MissionsResponse>('/missions')
export const claimServerMission = (missionId: MissionId) =>
  requestApi<MissionClaimResponse>('/missions/' + encodeURIComponent(missionId) + '/claim', 'POST')
export const openOrder = (data: OpenOrderRequest) =>
  requestApi<PortfolioUpdatePayload>('/orders/open', 'POST', data)
export const closeOrder = (data: CloseOrderRequest) =>
  requestApi<PortfolioUpdatePayload>('/orders/close', 'POST', data)
export const updatePositionTpSl = (coinId: string, patch: TpSlPatch) =>
  requestApi<PortfolioUpdatePayload>('/positions/' + encodeURIComponent(coinId) + '/tpsl', 'PATCH', patch)
export const requestWalletRescue = (idempotencyKey?: string) =>
  requestApi<PortfolioUpdatePayload>('/wallet/rescue', 'POST', { idempotencyKey })
export const fetchEmergencyRescueStatus = () =>
  requestApi<EmergencyRescueStatus>('/wallet/emergency-rescue')
export const requestEmergencyRescue = (idempotencyKey?: string) =>
  requestApi<EmergencyRescueResponse>('/wallet/emergency-rescue', 'POST', { idempotencyKey })
export async function createGuestSession(guestId?: string) {
  const session = await requestApi<GuestSession>('/session/guest', 'POST', guestId ? { guestId } : {})
  await rememberSession(session.sessionToken)
  return session
}
export async function fetchMe() {
  await restoreSession()
  return requestApi<Account>('/me')
}

export type SessionRecoveryDeps = {
  fetchMe?: () => Promise<Account>
  createGuestSession?: (guestId?: string) => Promise<GuestSession>
  clearSession?: () => Promise<void>
  clearGuestId?: () => void
  saveGuestId?: (guestId: string) => void
}

export type BootstrapSessionResult = {
  account: Account
  recovered: boolean
}

export async function reissueGuestSession(
  deps: Pick<SessionRecoveryDeps, 'createGuestSession' | 'clearSession' | 'clearGuestId' | 'saveGuestId'> = {}
): Promise<GuestSession> {
  const create = deps.createGuestSession ?? createGuestSession
  const clear = deps.clearSession ?? clearSession
  await clear()
  deps.clearGuestId?.()
  const session = await create(undefined)
  deps.saveGuestId?.(session.guestId)
  return session
}

export async function bootstrapGuestSession(
  deps: SessionRecoveryDeps = {}
): Promise<BootstrapSessionResult | null> {
  const loadMe = deps.fetchMe ?? fetchMe
  try {
    const account = await loadMe()
    return { account, recovered: false }
  } catch (err) {
    if (!(err instanceof ApiError) || err.status !== 401) return null
  }
  // 1-shot recovery only: clear expired credentials and issue a fresh guest session once.
  try {
    const session = await reissueGuestSession(deps)
    return { account: session, recovered: true }
  } catch {
    return null
  }
}
export const updateProfile = (nickname: string) =>
  requestApi<Account>('/me/profile', 'PATCH', { nickname })
export const fetchBlocks = () => requestApi<{ blocks: PublicUser[] }>('/me/blocks')
export const blockUser = (publicId: string) =>
  requestApi<Success>('/me/blocks/' + encodeURIComponent(publicId), 'PUT')
export const unblockUser = (publicId: string) =>
  requestApi<Success>('/me/blocks/' + encodeURIComponent(publicId), 'DELETE')
export const reportMessage = (messageId: string, reason: ReportReason) =>
  requestApi<Success>('/chat/reports', 'POST', { messageId, reason })
export const fetchChatBadges = () => requestApi<BadgeProfile>('/badges/me')
export const equipChatBadge = (badgeId: BadgeId | null) =>
  requestApi<BadgeProfile>('/badges/equip', 'POST', { badgeId })
export const toggleChatLike = (messageId: string) =>
  requestApi<ChatLike>('/chat/like', 'POST', { messageId })
export const fetchRoomChat = (coinId: string) =>
  requestApi<RoomChatResponse>('/chat/' + encodeURIComponent(coinId))

export type MarketSocketOptions = {
  url?: string
  reconnect?: boolean
  maxReconnectDelayMs?: number
  onOpen?: () => void
  onClose?: (event: CloseEvent) => void
  onError?: (event: Event) => void
  onMessage?: (message: ServerWsMessage) => void
}

export type MarketSocketClient = {
  subscribe: (coinId: string, requestId?: string) => boolean
  unsubscribe: (coinId?: string, requestId?: string) => boolean
  sendChat: (coinId: string, text: string, senderSide?: PublicSide, requestId?: string, attachPosition?: boolean) => boolean
  ping: (requestId?: string) => boolean
  close: (code?: number, reason?: string) => void
  readyState: () => number
}

function defaultWsUrl(): string {
  if (wsBase) return wsBase + '/api/ws'
  const proto = typeof location !== 'undefined' && location.protocol === 'https:' ? 'wss:' : 'ws:'
  const host = typeof location !== 'undefined' ? location.host : 'localhost'
  return `${proto}//${host}/api/ws`
}

export function connectMarketSocket(options: MarketSocketOptions = {}): MarketSocketClient {
  const targetUrl = options.url ?? defaultWsUrl()
  const autoReconnect = options.reconnect ?? true
  const maxDelay = options.maxReconnectDelayMs ?? 15_000

  let ws: WebSocket | null = null
  let closedManually = false
  let attempt = 0
  let reconnectTimer: number | null = null

  const clearTimer = () => {
    if (reconnectTimer !== null && typeof window !== 'undefined') {
      window.clearTimeout(reconnectTimer)
      reconnectTimer = null
    }
  }

  const open = () => {
    if (closedManually) return
    const socket = marketSocket(targetUrl)
    ws = socket

    socket.addEventListener('open', () => {
      attempt = 0
      options.onOpen?.()
    })

    socket.addEventListener('message', event => {
      if (typeof event.data !== 'string') return
      try {
        const parsed = JSON.parse(event.data) as ServerWsMessage
        if (parsed && typeof parsed === 'object' && parsed.v === WS_PROTOCOL_VERSION && typeof parsed.type === 'string') {
          options.onMessage?.(parsed)
        }
      } catch {}
    })

    socket.addEventListener('error', event => {
      options.onError?.(event)
    })

    socket.addEventListener('close', event => {
      if (ws === socket) ws = null
      options.onClose?.(event)
      if (closedManually || !autoReconnect || event.code === 4001 || event.code === 4401) return
      const delay = Math.min(maxDelay, 1000 * Math.pow(2, attempt))
      attempt += 1
      if (typeof window !== 'undefined') {
        reconnectTimer = window.setTimeout(open, delay)
      }
    })
  }

  const send = (msg: ClientWsMessage): boolean => {
    if (!ws || ws.readyState !== WebSocket.OPEN) return false
    ws.send(JSON.stringify(msg))
    return true
  }

  open()

  return {
    subscribe: (coinId, requestId) =>
      send({ v: WS_PROTOCOL_VERSION, type: 'room.subscribe', requestId, serverTime: Date.now(), payload: { coinId } }),
    unsubscribe: (coinId, requestId) =>
      send({
        v: WS_PROTOCOL_VERSION,
        type: 'room.unsubscribe',
        requestId,
        serverTime: Date.now(),
        payload: coinId ? { coinId } : {}
      }),
    sendChat: (coinId, text, senderSide, requestId, attachPosition) =>
      send({
        v: WS_PROTOCOL_VERSION,
        type: 'chat.send',
        requestId,
        serverTime: Date.now(),
        payload: { coinId, text, senderSide, attachPosition }
      }),
    ping: requestId =>
      send({ v: WS_PROTOCOL_VERSION, type: 'ping', requestId, serverTime: Date.now(), payload: { ts: Date.now() } }),
    close: (code = 1000, reason = 'Client closed') => {
      closedManually = true
      clearTimer()
      if (ws) {
        try {
          ws.close(code, reason)
        } catch {}
        ws = null
      }
    },
    readyState: () => (ws ? ws.readyState : WebSocket.CLOSED)
  }
}
