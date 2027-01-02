import { adminBadgeGrantPath, authorizedAdminBadgeGrant, Chat, type ChatMeta } from './chat.ts'
import type { BadgeProfile } from '../src/chatBadges.ts'
import { authorizedReset, League, leagueRoutes, resetPath, type LeagueState } from './league.ts'
import { COIN_BY_ID } from '../src/coins.ts'
import { observerTalk } from './botTalk.ts'
import { getPeakEventState } from './peakEvents.ts'
import { COPY, type CopyMode } from '../src/copy.ts'
import { getRoomLivePrice } from '../src/chartUtils.ts'
import { calcRefChangePct, kst09SessionDay, type DailyOpenSnapshot } from '../src/dailyOpen.ts'
import {
  MAX_CANDLES,
  createMarket,
  upgradeListings,
  stepMarket,
  type ActiveGlobalEvent,
  type Delisting,
  type FeedItem,
  type Liquidation,
  type MarketState,
  type RoomState
} from '../src/engine.ts'
import {
  disallowedText,
  queryBlockedPublicIds,
  queryReportedMessageIds,
  queryRoomChatMessages,
  type HubSyncEvent
} from './accounts.ts'
import {
  WS_PROTOCOL_VERSION,
  type ChatMessageDto,
  type MarketSnapshotPayload,
  type MarketTickPayload,
  type PublicCandle,
  type PublicCoinSummaryDto,
  type PublicFeedItemDto,
  type PublicGlobalEventDto,
  type PublicGraveyardItemDto,
  type PublicLiquidationDto,
  type PublicSide,
  type PublicUpcomingCoinDto,
  type RoomDelistedPayload,
  type RoomRelistedPayload,
  type RoomSnapshotPayload,
  type ServerWsMessage,
  type WsEnvelope,
  type WsErrorCode
} from './contract.ts'
import type { D1Database } from './index.ts'
import { Trading, OrderError, type Exit } from './trading.ts'
import { settleSurvivors, type Halt } from './missions.ts'
import { MarketDynamics, type AlertItem, type DynamicsSnapshot } from './marketDynamics.ts'
import {
  EMERGENCY_RESCUE_STORAGE_KEY,
  computeEmergencyRescueStatus,
  executeEmergencyRescue,
  type EmergencyRescueStore
} from './rescue.ts'

type Checkpoint = { market: MarketState; pending: Exit[]; seq: number; dynamics?: DynamicsSnapshot; halts?: Halt[] }

export const HUB_INSTANCE_NAME = 'market-v1'
export const HUB_TICK_MS = 2000
export const HUB_STEP_DT_SEC = 0.1
export const HUB_SUBSTEPS_PER_TICK = 20
export const CHAT_MAX_LEN = 80
export const CHAT_COOLDOWN_MS = 2200
export const ROOM_CHAT_LIMIT = 50
export const ROOM_FEED_LIMIT = 40
export const ROOM_LIQ_LIMIT = 20

const COIN_ID_RE = /^[a-z0-9_-]{1,32}$/i
const EXTRA_CHAT_BANNED =
  /카지노|바카라|토토|사설|도박|리딩방|유료방|텔레그램|오픈채팅|오픈톡|수익보장|원금보장|불법|마약|자살|자해|존나|좆|미친놈|미친년/i
const SPAM_URL_OR_CONTACT =
  /(?:https?:\/\/|www\.|t\.me\/|open\.kakao\.com|discord\.gg\/|bit\.ly\/|tinyurl\.com\/|[a-z0-9-]+\.(?:com|net|org|kr|io|gg|me|ly|xyz|shop|site)\b|[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}|(?:\+?\d{1,3}[\s.-]?)?01[016789][\s.-]?\d{3,4}[\s.-]?\d{4})/i

export interface ServerWebSocket {
  send(message: string): void
  close(code?: number, reason?: string): void
  serializeAttachment(value: unknown): void
  deserializeAttachment(): unknown
}

interface StorageTransaction {
  get(key: string): Promise<unknown>
  put(key: string, value: boolean | ChatMeta): Promise<void>
  delete(key: string): Promise<boolean>
}

export interface DurableObjectStorage {
  transaction<T>(run: (tx: StorageTransaction) => Promise<T>): Promise<T>
  get(key: `chat-profile:${string}`): Promise<BadgeProfile | undefined>
  get(keys: string[]): Promise<Map<string, unknown>>
  get(key: 'league-v1'): Promise<LeagueState | undefined>
  get(key: 'daily-open-v1'): Promise<DailyOpenSnapshot | undefined>
  get(key: 'emergency-rescue-v1'): Promise<EmergencyRescueStore | undefined>
  get(key: string): Promise<Checkpoint | undefined>
  put(key: string, value: ChatMeta | BadgeProfile | Checkpoint | LeagueState | DailyOpenSnapshot | EmergencyRescueStore): Promise<void>
  getAlarm(): Promise<number | null>
  setAlarm(scheduledTime: number | Date): Promise<void>
  deleteAlarm(): Promise<void>
}

export interface DurableObjectState {
  storage: DurableObjectStorage
  acceptWebSocket(ws: ServerWebSocket, tags?: string[]): void
  getWebSockets(tag?: string): ServerWebSocket[]
}

export interface DurableObjectId {
  toString(): string
}

export interface DurableObjectStub {
  fetch(input: Request | string, init?: RequestInit): Promise<Response>
}

export interface DurableObjectNamespace {
  idFromName(name: string): DurableObjectId
  get(id: DurableObjectId): DurableObjectStub
}

export interface MarketHubEnv {
  ADMIN_RESET_KEY?: string
  DB: D1Database
  COPY_MODE?: CopyMode
}

export type SocketAttachment = {
  userId: string
  publicId: string
  nickname: string
  copyMode: CopyMode
  subscribedCoinId: string | null
}

type WebSocketPairFactory = () => [ServerWebSocket, ServerWebSocket]

export type MarketHubOptions = {
  now?: () => number
  random?: () => number
  createWebSocketPair?: WebSocketPairFactory
  createUpgradeResponse?: (client: ServerWebSocket) => Response
}

type PendingRoomEvent =
  | { kind: 'delisted'; payload: RoomDelistedPayload }
  | { kind: 'relisted'; payload: RoomRelistedPayload }

function defaultWebSocketPair(): [ServerWebSocket, ServerWebSocket] {
  const Pair = (
    globalThis as unknown as {
      WebSocketPair?: new () => { 0: ServerWebSocket; 1: ServerWebSocket }
    }
  ).WebSocketPair
  if (!Pair) throw new Error('WebSocketPair is unavailable in this runtime')
  const pair = new Pair()
  return [pair[0], pair[1]]
}

function simSecToMs(sec: number, marketNowSec: number, serverTimeMs: number): number {
  return serverTimeMs + Math.round((sec - marketNowSec) * 1000)
}

function sanitizePublicSide(raw: unknown): PublicSide | undefined | null {
  if (raw === undefined || raw === null) return undefined
  if (raw === 'long' || raw === 'short') return raw
  return null
}

export function validateChatMessage(
  raw: unknown
): { ok: true; text: string } | { ok: false; code: WsErrorCode; message: string } {
  if (typeof raw !== 'string') {
    return { ok: false, code: 'CHAT_EMPTY', message: '메시지를 입력해 주세요.' }
  }
  const normalized = raw
    .normalize('NFKC')
    .replace(/[\p{Cc}\p{Cf}]/gu, '')
    .replace(/\s+/gu, ' ')
    .trim()
  if (!normalized) {
    return { ok: false, code: 'CHAT_EMPTY', message: '빈 메시지는 보낼 수 없습니다.' }
  }
  if (Array.from(normalized).length > CHAT_MAX_LEN) {
    return { ok: false, code: 'CHAT_TOO_LONG', message: `채팅은 최대 ${CHAT_MAX_LEN}자까지 입력할 수 있습니다.` }
  }
  if (disallowedText(normalized) || EXTRA_CHAT_BANNED.test(normalized.replace(/\s+/gu, ''))) {
    return { ok: false, code: 'CHAT_DISALLOWED', message: '사용할 수 없는 표현이 포함되어 있습니다.' }
  }
  if (SPAM_URL_OR_CONTACT.test(normalized)) {
    return { ok: false, code: 'CHAT_DISALLOWED', message: '외부 링크나 연락처는 공유할 수 없습니다.' }
  }
  return { ok: true, text: normalized }
}

const LEGACY_EVENT_INDEX: Record<string, number> = {
  office_lunch: 0,
  food_snack: 1,
  commute_rain: 2,
  commodity_safe: 3,
  market_vol: 5
}

export function resolveCurrentGlobalEvent(
  event: ActiveGlobalEvent | null
): ActiveGlobalEvent | null {
  if (!event) return null
  const byId = COPY.globalEvents.find(tpl => tpl.id === event.id)
  const legacyIdx = LEGACY_EVENT_INDEX[event.id]
  const tpl = byId ?? (legacyIdx !== undefined ? COPY.globalEvents[legacyIdx] : undefined)
  if (!tpl) return event
  return {
    ...event,
    id: tpl.id,
    theme: tpl.theme,
    themeLabel: tpl.themeLabel,
    title: tpl.title,
    effectLabel: tpl.effectLabel
  }
}

// Reconcile display-only catalog metadata on restored DO checkpoints without
// touching prices, candles, round numbers, timers, pools, positions, or RNG state.
export function reconcileMarketCatalog(market: MarketState): void {
  market.activeCoins = market.activeCoins.map(c => COIN_BY_ID[c.id] ?? c)
  market.upcoming = market.upcoming.map(u => {
    const fresh = COIN_BY_ID[u.id]
    return fresh ? { ...fresh, replaces: u.replaces, at: u.at } : u
  })
  market.graveyard = market.graveyard.map(g => {
    const fresh = COIN_BY_ID[g.coinId]
    return fresh ? { ...g, name: fresh.name, ticker: fresh.ticker } : g
  })
  market.activeEvent = resolveCurrentGlobalEvent(market.activeEvent)
  for (const [coinId, room] of Object.entries(market.rooms)) {
    const coin = COIN_BY_ID[coinId]
    if (!coin) continue
    if (!coin.rumors.includes(room.rumor)) {
      room.rumor = coin.rumors[0] ?? room.rumor
    }
    if (room.rugReason && !coin.rugReasons.includes(room.rugReason)) {
      room.rugReason = coin.rugReasons[0] ?? room.rugReason
    }
    for (const item of room.feed) {
      if (item.kind === 'rumor' && !coin.rumors.includes(item.text)) {
        item.text = coin.rumors[0] ?? item.text
      }
    }
  }
}

function serializeGlobalEvent(
  event: ActiveGlobalEvent | null,
  marketNowSec: number,
  serverTimeMs: number
): PublicGlobalEventDto | null {
  const current = resolveCurrentGlobalEvent(event)
  if (!current) return null
  return {
    id: current.id,
    theme: current.theme,
    themeLabel: current.themeLabel,
    title: current.title,
    effectLabel: current.effectLabel,
    startedAt: simSecToMs(current.startedAt, marketNowSec, serverTimeMs),
    endsAt: simSecToMs(current.endsAt, marketNowSec, serverTimeMs)
  }
}

function serializeFeedItem(
  item: FeedItem,
  marketNowSec: number,
  serverTimeMs: number
): PublicFeedItemDto {
  const out: PublicFeedItemDto = {
    id: item.id,
    coinId: item.coinId,
    kind: item.kind,
    text: item.text,
    tone: item.tone,
    at: simSecToMs(item.at, marketNowSec, serverTimeMs)
  }
  const alert = (item as Partial<AlertItem>).alert
  if (alert) {
    const { source, action, side, leverage, sizeTier, count } = alert
    out.alert = { source, action, side, leverage, sizeTier, count }
    return out
  }
  if (item.sender !== undefined) out.sender = item.sender
  if (item.senderBadge !== undefined) out.senderBadge = item.senderBadge
  if (item.senderSide === 'long' || item.senderSide === 'short') out.senderSide = item.senderSide
  return out
}

function serializeLiquidation(
  liq: Liquidation,
  marketNowSec: number,
  serverTimeMs: number
): PublicLiquidationDto {
  return {
    id: liq.id,
    name: liq.name,
    side: liq.side,
    leverage: liq.leverage,
    price: liq.price,
    stake: liq.stake,
    at: simSecToMs(liq.at, marketNowSec, serverTimeMs)
  }
}

function serializeCandle(candle: RoomState['candles'][number]): PublicCandle {
  return {
    time: candle.time,
    open: candle.open,
    high: candle.high,
    low: candle.low,
    close: candle.close,
    volume: candle.volume
  }
}

export function serializeGraveyardItem(
  item: Delisting,
  marketNowSec: number,
  serverTimeMs: number
): PublicGraveyardItemDto {
  const fresh = COIN_BY_ID[item.coinId]
  return {
    coinId: item.coinId,
    ticker: fresh?.ticker ?? item.ticker,
    name: fresh?.name ?? item.name,
    season: item.season,
    peakPrice: item.peakPrice,
    lastTradingPrice: item.lastTradingPrice,
    survivalSec: item.survivalSec,
    delistedAt: simSecToMs(item.delistedAt, marketNowSec, serverTimeMs),
    topExits: item.topExits.slice(0, 3).map(e => ({ name: e.name, pnl: e.pnl })),
    mostTrapped: item.mostTrapped
      ? {
          name: item.mostTrapped.name,
          entryPrice: item.mostTrapped.entryPrice,
          loss: item.mostTrapped.loss
        }
      : null
  }
}

export function serializeUpcoming(
  market: MarketState,
  serverTimeMs: number
): PublicUpcomingCoinDto[] {
  return market.upcoming.slice(0, 2).map(u => {
    const fresh = COIN_BY_ID[u.id] ?? u
    const replacedRoom = market.rooms[u.replaces]
    const relistAt =
      replacedRoom && replacedRoom.status === 'delisted' && replacedRoom.relistAt !== null
        ? simSecToMs(replacedRoom.relistAt, market.nowSec, serverTimeMs)
        : null
    return {
      id: fresh.id,
      ticker: fresh.ticker,
      name: fresh.name,
      emoji: fresh.emoji,
      delistable: fresh.delistable,
      risk: fresh.risk,
      riskLabel: fresh.riskLabel,
      theme: fresh.theme,
      replaces: u.replaces,
      rumor: fresh.rumors[0] ?? '',
      relistAt
    }
  })
}

export function serializeCoinSummary(
  market: MarketState,
  coinId: string,
  serverTimeMs: number,
  trading?: Trading,
  dailyOpenMap?: Record<string, number>
): PublicCoinSummaryDto | null {
  const coin = COIN_BY_ID[coinId]
  const room = market.rooms[coinId]
  if (!coin || !room) return null
  const isDelisted = room.status === 'delisted'
  const rawOpen = dailyOpenMap?.[coinId]
  const hasDailyOpen = typeof rawOpen === 'number' && Number.isFinite(rawOpen) && rawOpen > 0
  const refPrice = hasDailyOpen ? rawOpen : coin.basePrice
  const price = isDelisted ? 0 : getRoomLivePrice(room, coin.basePrice)
  const changePct = isDelisted ? -100 : calcRefChangePct(price, refPrice)
  return {
    id: coin.id,
    ticker: coin.ticker,
    name: coin.name,
    emoji: coin.emoji,
    tag: coin.tag,
    badgeColor: coin.badgeColor,
    delistable: coin.delistable,
    risk: coin.risk,
    riskLabel: coin.riskLabel,
    theme: coin.theme,
    basePrice: coin.basePrice,
    ...(hasDailyOpen ? { dailyOpen: rawOpen } : {}),
    price,
    changePct,
    sparkline: room.sparkline.slice(-28),
    roundNum: room.roundNum,
    status: room.status,
    phase: room.phase,
    phaseElapsed: room.phaseElapsed,
    delistedAt: room.delistedAt !== null ? simSecToMs(room.delistedAt, market.nowSec, serverTimeMs) : null,
    relistAt: room.relistAt !== null ? simSecToMs(room.relistAt, market.nowSec, serverTimeMs) : null,
    nextCoinId: room.nextCoinId,
    riders: room.riders,
    ...(trading?.pools(room) ?? {
      longPool: room.longPool, shortPool: room.shortPool, longRatio: room.longRatio, shortRatio: room.shortRatio
    }),
    lastTickDir: room.lastTickDir,
    rumor: room.rumor,
    rugReason: room.rugReason,
    activeWave: room.activeWave
      ? {
          kind: room.activeWave.kind,
          startedAt: simSecToMs(room.activeWave.startedAt, market.nowSec, serverTimeMs),
          durationSec: room.activeWave.durationSec,
          movePct: room.activeWave.movePct
        }
      : null
  }
}

export function serializeMarketSnapshot(
  market: MarketState,
  serverTimeMs: number,
  trading?: Trading,
  dailyOpenMap?: Record<string, number>
): MarketSnapshotPayload {
  const coins: PublicCoinSummaryDto[] = []
  for (const c of market.activeCoins) {
    const dto = serializeCoinSummary(market, c.id, serverTimeMs, trading, dailyOpenMap)
    if (dto) coins.push(dto)
  }
  return {
    coins,
    archivedCount: market.archivedCount,
    graveyard: market.graveyard.map(g => serializeGraveyardItem(g, market.nowSec, serverTimeMs)),
    upcoming: serializeUpcoming(market, serverTimeMs),
    activeEvent: serializeGlobalEvent(market.activeEvent, market.nowSec, serverTimeMs),
    peakEvent: getPeakEventState(serverTimeMs),
    hanRiverQueue: market.hanRiverQueue
  }
}

export function serializeRoomSnapshot(
  market: MarketState,
  coinId: string,
  chat: ChatMessageDto[],
  serverTimeMs: number,
  trading?: Trading
): RoomSnapshotPayload | null {
  const room = market.rooms[coinId]
  if (!room) return null
  return {
    coinId,
    ...(trading?.pools(room) ?? {
      longPool: room.longPool, shortPool: room.shortPool, longRatio: room.longRatio, shortRatio: room.shortRatio
    }),
    roundNum: room.roundNum,
    status: room.status,
    phase: room.phase,
    candles: room.candles.slice(-MAX_CANDLES).map(serializeCandle),
    chat,
    feed: [...room.feed, ...observerTalk(COIN_BY_ID[coinId], room, market.nowSec)]
      .sort((a, b) => b.at - a.at).slice(0, ROOM_FEED_LIMIT)
      .map(f => serializeFeedItem(f, market.nowSec, serverTimeMs)),
    liquidations: room.liquidations
      .slice(0, ROOM_LIQ_LIMIT)
      .map(l => serializeLiquidation(l, market.nowSec, serverTimeMs))
  }
}

export class MarketHub {
  private readonly ctx: DurableObjectState
  private readonly env: MarketHubEnv
  private readonly now: () => number
  private readonly random: () => number
  private readonly createWebSocketPair: WebSocketPairFactory
  private readonly createUpgradeResponse: (client: ServerWebSocket) => Response
  readonly market: MarketState
  private readonly chat: Chat
  private readonly league: League
  private readonly trading: Trading
  private readonly dynamics = new MarketDynamics()
  private dailyOpen?: DailyOpenSnapshot
  private emergencyRescue: EmergencyRescueStore = {}
  private tail = Promise.resolve()
  private loaded = false

  private seq = 0
  private readonly blockedByUser = new Map<string, Set<string>>()
  private readonly reportedByUser = new Map<string, Set<string>>()
  private readonly lastChatAtByUser = new Map<string, number>()
  private readonly lastFeedIdByCoin = new Map<string, string>()

  constructor(ctx: DurableObjectState, env: MarketHubEnv, options: MarketHubOptions = {}) {
    this.ctx = ctx
    this.env = env
    this.now = options.now ?? (() => Date.now())
    this.random = options.random ?? (() => Math.random())
    this.createWebSocketPair = options.createWebSocketPair ?? defaultWebSocketPair
    this.createUpgradeResponse =
      options.createUpgradeResponse ??
      (client => new Response(null, { status: 101, webSocket: client } as ResponseInit))
    this.market = createMarket('시장', this.random, 'ultra-only')
    this.chat = new Chat(ctx.storage, this.market, env.DB)
    this.trading = new Trading(env.DB, this.market, this.now, (user, update) => {
      this.chat.track(user, update)
      for (const ws of this.ctx.getWebSockets()) {
        if (this.getAttachment(ws)?.userId === user) this.send(ws, this.envelope('portfolio.update', update))
      }
    }, flow => {
      const coinId = flow.receipt.coinId!
      const room = this.market.rooms[coinId]
      // Replays cannot prove the original audience size. Use coarse tiers.
      const crowded = this.loaded && room && this.hasAudience(coinId) && this.trading.traderCount(room) >= 5
      this.dynamics.commit(flow, room, this.market.nowSec, crowded)
    })
    this.league = new League(env.DB, this.market, state => ctx.storage.put('league-v1', state), async users => {
      // Rebuild open-position wallet caches before any later order can spend an old balance.
      await this.trading.restore()
      const recipients = new Set(users)
      await this.chat.afterRewards(users, user => this.trading.snapshot(user))
      for (const ws of ctx.getWebSockets()) {
        const id = this.getAttachment(ws)?.userId
        if (id && recipients.has(id)) {
          const portfolio = await this.trading.snapshot(id)
          this.send(ws, this.envelope('portfolio.update', { ...portfolio, reason: 'mission_reward' as const }))
        }
      }
    }, (user, badges) => this.chat.award(user, badges))
    this.seedFeedCursors()
  }

  private hasAudience(coinId: string) {
    const viewers = new Set<string>()
    for (const socket of this.ctx.getWebSockets()) {
      const att = this.getAttachment(socket)
      if (att?.subscribedCoinId === coinId) viewers.add(att.userId)
      if (viewers.size >= 5) return true
    }
    return false
  }

  private seedFeedCursors() {
    for (const c of this.market.activeCoins) {
      const first = this.market.rooms[c.id]?.feed[0]
      if (first) this.lastFeedIdByCoin.set(c.id, first.id)
    }
  }

  private envelope<TType extends string, TPayload>(
    type: TType,
    payload: TPayload,
    opts?: { seq?: number; requestId?: string; serverTime?: number }
  ): WsEnvelope<TType, TPayload> {
    return {
      v: WS_PROTOCOL_VERSION,
      type,
      ...(opts?.seq !== undefined ? { seq: opts.seq } : {}),
      ...(opts?.requestId !== undefined ? { requestId: opts.requestId } : {}),
      serverTime: opts?.serverTime ?? this.now(),
      payload
    }
  }

  private send(ws: ServerWebSocket, msg: ServerWsMessage) {
    try {
      ws.send(JSON.stringify(msg))
    } catch {
      // Closed or stale socket; hibernation cleanup handles it on close/error.
    }
  }

  private sendError(ws: ServerWebSocket, code: WsErrorCode, message: string, requestId?: string) {
    this.send(ws, this.envelope('error', { code, message }, { requestId }))
  }

  private getAttachment(ws: ServerWebSocket): SocketAttachment | null {
    const raw = ws.deserializeAttachment()
    if (!raw || typeof raw !== 'object') return null
    const obj = raw as Partial<SocketAttachment>
    if (
      typeof obj.userId !== 'string' ||
      typeof obj.publicId !== 'string' ||
      typeof obj.nickname !== 'string'
    ) {
      return null
    }
    return {
      userId: obj.userId,
      publicId: obj.publicId,
      nickname: obj.nickname,
      copyMode: obj.copyMode === 'global' ? 'global' : 'toss',
      subscribedCoinId: typeof obj.subscribedCoinId === 'string' ? obj.subscribedCoinId : null
    }
  }

  private async ensureModerationLoaded(userId: string, force = false): Promise<void> {
    if (!force && this.blockedByUser.has(userId) && this.reportedByUser.has(userId)) return
    const [blocked, reported] = await Promise.all([
      queryBlockedPublicIds(this.env.DB, userId),
      queryReportedMessageIds(this.env.DB, userId)
    ])
    this.blockedByUser.set(userId, new Set(blocked))
    this.reportedByUser.set(userId, new Set(reported))
  }

  private async ensureAlarmScheduled(): Promise<void> {
    const existing = await this.ctx.storage.getAlarm()
    if (existing == null || existing > this.now() + HUB_TICK_MS) {
      await this.ctx.storage.setAlarm(this.now() + HUB_TICK_MS)
    }
  }

  private async cancelAlarmIfIdle(): Promise<void> {
    if (!this.trading.active && this.ctx.getWebSockets().length === 0) {
      if (this.league.state) await this.ctx.storage.setAlarm(this.league.deadline)
      else await this.ctx.storage.deleteAlarm()
    }
  }

  private decodeHeaderValue(raw: string | null): string {
    if (!raw) return ''
    try {
      return decodeURIComponent(raw)
    } catch {
      return raw
    }
  }

  // Awaiting D1 yields the DO input gate. Keep commands, ticks and socket reads
  // in one queue even while external I/O is in flight.
  private enqueue<T>(action: () => Promise<T>): Promise<T> {
    const run = this.tail.then(action)
    this.tail = run.then(() => {}, () => { this.loaded = false })
    return run
  }

  private async syncDailyOpen(nowMs: number): Promise<void> {
    const sessionDay = kst09SessionDay(nowMs)
    if (!this.dailyOpen || this.dailyOpen.sessionDay !== sessionDay) {
      const prices: Record<string, number> = {}
      for (const c of this.market.activeCoins) {
        const room = this.market.rooms[c.id]
        prices[c.id] = room && room.status === 'active'
          ? getRoomLivePrice(room, c.basePrice)
          : c.basePrice
      }
      this.dailyOpen = { sessionDay, prices }
      await this.ctx.storage.put('daily-open-v1', this.dailyOpen)
      return
    }
    let dirty = false
    for (const c of this.market.activeCoins) {
      const existing = this.dailyOpen.prices[c.id]
      if (typeof existing !== 'number' || !Number.isFinite(existing) || existing <= 0) {
        this.dailyOpen.prices[c.id] = c.basePrice
        dirty = true
      }
    }
    if (dirty) {
      await this.ctx.storage.put('daily-open-v1', this.dailyOpen)
    }
  }

  private serial<T>(action: () => Promise<T>): Promise<T> {
    return this.enqueue(async () => {
      if (!this.loaded) {
        const saved = await this.ctx.storage.get('trading-v1')
        await this.trading.restore()
        if (this.trading.active && !saved) throw new Error('Missing trading checkpoint')
        this.dynamics.restore(saved?.dynamics)
        if (saved) {
          Object.assign(this.market, saved.market)
          reconcileMarketCatalog(this.market)
          const migrating = saved.market.delistPolicy !== 'ultra-only'
          if (migrating) upgradeListings(this.market, this.random)
          this.seq = saved.seq
          this.seedFeedCursors()
          await this.trading.replay(this.dynamics.snapshot.cursor)
          // Already committed exits have no matching open position ID.
          await this.trading.settle(saved.pending)
          if (migrating) {
            // Older checkpoints may not have recorded a pending exit before a halt.
            // Settle only leftover halted positions before the first relist substep.
            const remaining = new Map<string, Exit>()
            this.trading.evaluate(remaining)
            await this.trading.settle([...remaining.values()].filter(e =>
              this.market.rooms[e.coin].status === 'delisted'))
          }
          await settleSurvivors(this.env.DB, saved.halts ?? [])
          if (migrating || saved.halts?.length) await this.checkpoint([])
        }
        this.chat.resetTracking()
        if (this.trading.active) {
          const open = await this.env.DB.prepare("SELECT DISTINCT user_id FROM user_positions WHERE status='open'")
            .bind().all<{ user_id: string }>()
          for (const { user_id } of open.results) this.chat.track(user_id, await this.trading.snapshot(user_id))
        }
        this.league.state = await this.ctx.storage.get('league-v1')
        this.dailyOpen = await this.ctx.storage.get('daily-open-v1')
        this.emergencyRescue = (await this.ctx.storage.get(EMERGENCY_RESCUE_STORAGE_KEY)) ?? {}
        this.loaded = true
      }
      await this.syncDailyOpen(this.now())
      await this.league.advance(this.now())
      const result = await action()
      await this.chat.flush()
      return result
    })
  }

  private checkpoint(pending: Exit[], halts: Halt[] = []) {
    return this.ctx.storage.put('trading-v1', {
      market: this.market, pending, halts, seq: this.seq, dynamics: this.dynamics.snapshot
    })
  }

  fetch(request: Request) {
    const pathname = new URL(request.url).pathname
    if (pathname === resetPath) {
      const headers = { 'cache-control': 'no-store' }
      if (!authorizedReset(request, this.env.ADMIN_RESET_KEY)) {
        return Promise.resolve(Response.json({ error: 'Not found' }, { status: 404, headers }))
      }
      // Keep ordering with trades and alarms, but bypass restore, replay and
      // league.advance: even a past-due round must not trigger wallet writes.
      return this.enqueue(async () => {
        const reset = await this.ctx.storage.transaction(async tx => {
          if (await tx.get('league-reset-v1')) return false
          await tx.delete('league-v1')
          await tx.put('league-reset-v1', true)
          return true
        })
        if (!reset) return Response.json({ error: 'Already reset' }, { status: 409, headers })
        this.league.clear()
        return Response.json({ ok: true }, { headers })
      })
    }
    if (pathname === adminBadgeGrantPath) {
      const headers = { 'cache-control': 'no-store' }
      if (!authorizedAdminBadgeGrant(request, this.env.ADMIN_RESET_KEY)) {
        return Promise.resolve(Response.json({ error: 'Not found' }, { status: 404, headers }))
      }
      return this.enqueue(async () => {
        const body = await request.json().catch(() => null) as Record<string, unknown> | null
        if (!body || typeof body !== 'object' || Array.isArray(body)) {
          return Response.json({ error: 'Invalid payload' }, { status: 400, headers })
        }
        const mode = body.mode
        if (mode !== 'unlock_all' && mode !== 'reset') {
          return Response.json({ error: 'Invalid mode' }, { status: 400, headers })
        }
        const userId = typeof body.userId === 'string' ? body.userId.trim() : ''
        const nickname = typeof body.nickname === 'string' ? body.nickname.trim() : ''
        if (!userId && !nickname) {
          return Response.json({ error: 'userId or nickname required' }, { status: 400, headers })
        }
        let target: { id: string; public_id: string; nickname: string } | null = null
        if (userId) {
          target = await this.env.DB
            .prepare('SELECT id, public_id, nickname FROM users WHERE id = ? OR public_id = ? LIMIT 1')
            .bind(userId, userId)
            .first<{ id: string; public_id: string; nickname: string }>()
          if (!target) return Response.json({ error: 'User not found' }, { status: 404, headers })
        } else {
          const rows = await this.env.DB
            .prepare('SELECT id, public_id, nickname FROM users WHERE nickname = ? ORDER BY updated_at DESC LIMIT 5')
            .bind(nickname)
            .all<{ id: string; public_id: string; nickname: string }>()
          if (rows.results.length === 0) {
            return Response.json({ error: 'User not found' }, { status: 404, headers })
          }
          if (rows.results.length > 1) {
            return Response.json(
              {
                error: '동일 닉네임 계정이 여러 개입니다. userId(publicId)를 지정하세요.',
                matches: rows.results.map(r => ({ publicId: r.public_id, nickname: r.nickname }))
              },
              { status: 409, headers }
            )
          }
          target = rows.results[0]
        }
        const profile = await this.chat.adminGrant(target.id, mode)
        return Response.json(
          { ok: true, mode, user: { publicId: target.public_id, nickname: target.nickname }, profile },
          { headers }
        )
      })
    }
    return this.serial(() => this.handleRequest(request))
  }

  private async handleRequest(request: Request): Promise<Response> {
    const url = new URL(request.url)

    if (url.pathname.startsWith('/api/')) {
      const user = request.headers.get('x-antmarket-user-id')
      const reply = (data: unknown, status = 200) =>
        Response.json(data, { status, headers: { 'cache-control': 'no-store' } })
      if (!user) return reply({ error: 'Session required' }, 401)
      const data = request.body ? await request.json().catch(() => null) : {}
      if (!data || typeof data !== 'object' || Array.isArray(data)) return reply({ error: 'Invalid payload' }, 400)
      try {
        if (url.pathname === '/api/badges/me' || url.pathname === '/api/badges/equip') {
          this.chat.track(user, await this.trading.snapshot(user))
          await this.chat.flush()
          return reply(url.pathname.endsWith('/equip')
            ? await this.chat.equip(user, (data as Record<string, unknown>).badgeId)
            : await this.chat.profile(user))
        }
        if (url.pathname === '/api/chat/like' && request.method === 'POST') {
          return reply(await this.toggleLike(user, (data as Record<string, unknown>).messageId))
        }
        if (url.pathname.startsWith('/api/chat/') && request.method === 'GET') {
          const coinId = url.pathname.slice('/api/chat/'.length).toLowerCase()
          if (!Object.hasOwn(COIN_BY_ID, coinId)) return reply({ error: 'Coin not found' }, 404)
          return reply({ coinId, messages: await this.chatHistory(user, coinId) })
        }
        if (leagueRoutes.has(request.method + ' ' + url.pathname)) {
          const now = this.now()
          await this.league.advance(now)
          if (!this.league.state) await this.checkpoint([])
          const result = await this.league.request(user, url, data as Record<string, unknown>, now)
          const alarm = await this.ctx.storage.getAlarm()
          if (alarm == null || alarm > this.league.deadline) await this.ctx.storage.setAlarm(this.league.deadline)
          return reply(result)
        }
        if (url.pathname === '/api/wallet/emergency-rescue' && request.method === 'GET') {
          const snap = await this.trading.snapshot(user)
          return reply(
            computeEmergencyRescueStatus(
              this.emergencyRescue[user],
              snap.wallet,
              snap.positions.length,
              this.now()
            )
          )
        }
        if (url.pathname === '/api/wallet/emergency-rescue' && request.method === 'POST') {
          const snap = await this.trading.snapshot(user)
          const result = await executeEmergencyRescue({
            db: this.env.DB,
            store: this.emergencyRescue,
            saveStore: () => this.ctx.storage.put(EMERGENCY_RESCUE_STORAGE_KEY, this.emergencyRescue),
            user,
            snapshot: snap,
            nowMs: this.now(),
            idempotencyKey: (data as Record<string, unknown>).idempotencyKey,
            onCommitted: async payload => {
              await this.trading.restore()
              for (const ws of this.ctx.getWebSockets()) {
                if (this.getAttachment(ws)?.userId === user) {
                  this.send(ws, this.envelope('portfolio.update', payload))
                }
              }
            }
          })
          return reply(result)
        }
        if (url.pathname === '/api/orders/open') {
          await this.ensureAlarmScheduled()
          if (!this.trading.active) await this.checkpoint([])
        }
        const result = await this.trading.request(user, url.pathname, data as Record<string, unknown>)
        if (url.pathname === '/api/portfolio' && 'positions' in result && result.positions) {
          this.chat.track(user, { positions: result.positions, wallet: result.wallet })
        }
        return reply(result)
      } catch (e) {
        if (e instanceof OrderError) return reply({ error: e.message }, 400)
        throw e
      }
    }

    if (url.pathname === '/internal/sync' && request.method === 'POST') {
      const event = (await request.json().catch(() => null)) as HubSyncEvent | null
      if (!event || typeof event !== 'object' || typeof event.type !== 'string') {
        return new Response(JSON.stringify({ error: 'Invalid sync event' }), { status: 400 })
      }
      this.applySyncEvent(event)
      return new Response(JSON.stringify({ ok: true }), {
        headers: { 'content-type': 'application/json; charset=utf-8' }
      })
    }

    if (url.pathname === '/ws' && request.method === 'GET') {
      const userId = request.headers.get('x-antmarket-user-id')
      const publicId = request.headers.get('x-antmarket-public-id')
      const nickname = this.decodeHeaderValue(request.headers.get('x-antmarket-nickname')) || '익명개미'
      const copyMode: CopyMode =
        request.headers.get('x-antmarket-copy-mode') === 'global' ? 'global' : 'toss'
      if (!userId || !publicId) {
        return new Response(JSON.stringify({ error: 'Session required' }), { status: 401 })
      }

      const [client, server] = this.createWebSocketPair()
      const attachment: SocketAttachment = {
        userId,
        publicId,
        nickname,
        copyMode,
        subscribedCoinId: null
      }
      this.ctx.acceptWebSocket(server)
      server.serializeAttachment(attachment)

      await this.ensureModerationLoaded(userId, true)
      await this.ensureAlarmScheduled()

      const serverTime = this.now()
      const blockedUserIds = Array.from(this.blockedByUser.get(userId) ?? [])
      this.send(
        server,
        this.envelope(
          'session.ready',
          { publicId, nickname, copyMode, blockedUserIds },
          { serverTime }
        )
      )
      const snapshot = await this.trading.snapshot(userId)
      this.chat.track(userId, snapshot)
      this.send(server, this.envelope('portfolio.snapshot', snapshot, { serverTime }))
      this.send(
        server,
        this.envelope('market.snapshot', serializeMarketSnapshot(this.market, serverTime, this.trading, this.dailyOpen?.prices), {
          seq: this.seq,
          serverTime
        })
      )

      const response = this.createUpgradeResponse(client)
      if (request.headers.get('sec-websocket-protocol') === 'antmarket') {
        response.headers.set('sec-websocket-protocol', 'antmarket')
      }
      return response
    }

    return new Response(JSON.stringify({ error: 'Not found' }), { status: 404 })
  }

  private applySyncEvent(event: HubSyncEvent) {
    if (event.type === 'block.add') {
      const set = this.blockedByUser.get(event.userId) ?? new Set<string>()
      set.add(event.blockedPublicId)
      this.blockedByUser.set(event.userId, set)
    } else if (event.type === 'block.remove') {
      this.blockedByUser.get(event.userId)?.delete(event.blockedPublicId)
    } else if (event.type === 'report.add') {
      const set = this.reportedByUser.get(event.userId) ?? new Set<string>()
      set.add(event.messageId)
      this.reportedByUser.set(event.userId, set)
    } else if (event.type === 'profile.update') {
      for (const ws of this.ctx.getWebSockets()) {
        const att = this.getAttachment(ws)
        if (att && att.userId === event.userId) {
          att.nickname = event.nickname
          ws.serializeAttachment(att)
        }
      }
    }
  }

  alarm() {
    return this.serial(() => this.advance())
  }

  private async advance(): Promise<void> {
    const sockets = this.ctx.getWebSockets()
    if (!sockets.length && !this.trading.active && !this.dynamics.pending) {
      if (this.league.state) await this.ctx.storage.setAlarm(this.league.deadline)
      return
    }
    const persistEffects = this.dynamics.pending
    const pending = new Map<string, Exit>()

    const pendingEvents: PendingRoomEvent[] = []
    const halts: Halt[] = []
    const serverTime = this.now()
    await this.syncDailyOpen(serverTime)
    let dailyOpenDirty = false
    // Share one sample buffer per subscribed room, never across seasons.
    const paths = new Map<string, number[]>()
    for (const socket of sockets) {
      const id = this.getAttachment(socket)?.subscribedCoinId
      if (id && this.market.rooms[id]?.status === 'active') paths.set(id, [])
    }

    const tickStart = this.market.nowSec
    const peakEvent = getPeakEventState(serverTime)
    for (let step = 0; step < HUB_SUBSTEPS_PER_TICK; step++) {
      const before = this.market.activeCoins.map(c => {
        const r = this.market.rooms[c.id]
        return {
          id: c.id,
          status: r?.status ?? 'active',
          roundNum: r?.roundNum ?? 1
        }
      })

      stepMarket(this.market, HUB_STEP_DT_SEC, this.random, room => {
        const ratio = !room.activeWave && room.phaseElapsed >= room.nextWaveSec
          ? this.trading.pools(room, pending).shortRatio : undefined
        return this.dynamics.step(room, this.market.nowSec, ratio, peakEvent.active, this.market.activeEvent)
      })
      this.trading.evaluate(pending)
      this.chat.revalue()

      for (let idx = 0; idx < this.market.activeCoins.length; idx++) {
        const prev = before[idx]
        const curCoin = this.market.activeCoins[idx]
        const curRoom = this.market.rooms[curCoin.id]
        if (!curRoom) continue
        const path = paths.get(curCoin.id)
        if (path) {
          if (curRoom.status !== 'active' || prev?.id !== curCoin.id || prev.roundNum !== curRoom.roundNum) {
            paths.delete(curCoin.id)
          } else if ((step + 1) % 2 === 0) {
            path.push(getRoomLivePrice(curRoom, curCoin.basePrice))
          }
        }

        if (prev && prev.id === curCoin.id && prev.status === 'active' && curRoom.status === 'delisted') {
          const settlement = curRoom.settlement
          halts.push({ coinId: curCoin.id, season: curRoom.roundNum, at: serverTime })
          pendingEvents.push({
            kind: 'delisted',
            payload: {
              coinId: curCoin.id,
              ticker: curCoin.ticker,
              name: curCoin.name,
              roundNum: curRoom.roundNum,
              delistedAt: simSecToMs(curRoom.delistedAt ?? this.market.nowSec, this.market.nowSec, serverTime),
              relistAt: simSecToMs(curRoom.relistAt ?? this.market.nowSec, this.market.nowSec, serverTime),
              peakPrice: settlement?.peakPrice ?? curRoom.peakMult * curCoin.basePrice,
              lastTradingPrice: settlement?.lastTradingPrice ?? curCoin.basePrice,
              survivalSec: settlement?.survivalSec ?? 0,
              reason: curRoom.rugReason,
              nextCoinId: curRoom.nextCoinId,
              graveyardItem: settlement
                ? serializeGraveyardItem(settlement, this.market.nowSec, serverTime)
                : null
            }
          })
        } else if (
          prev &&
          (prev.id !== curCoin.id ||
            (prev.status === 'delisted' && curRoom.status === 'active') ||
            curRoom.roundNum > prev.roundNum)
        ) {
          this.dynamics.reset(prev.id)
          if (this.dailyOpen) {
            this.dailyOpen.prices[curCoin.id] = curCoin.basePrice
            dailyOpenDirty = true
          }
          const coinDto = serializeCoinSummary(this.market, curCoin.id, serverTime, this.trading, this.dailyOpen?.prices)
          if (coinDto) {
            pendingEvents.push({
              kind: 'relisted',
              payload: {
                oldCoinId: prev.id,
                coinId: curCoin.id,
                roundNum: curRoom.roundNum,
                coin: coinDto,
                upcoming: serializeUpcoming(this.market, serverTime)
              }
            })
          }
          if (prev.id !== curCoin.id) {
            for (const ws of sockets) {
              const att = this.getAttachment(ws)
              if (att && att.subscribedCoinId === prev.id) {
                att.subscribedCoinId = curCoin.id
                ws.serializeAttachment(att)
              }
            }
          }
        }
      }
    }

    if (pending.size || halts.length) {
      // Persist the first crossing in this tick before committing any D1 batches.
      const exits = [...pending.values()].map(exit => ({ ...exit, at: serverTime }))
      await this.checkpoint(exits, halts)
      await this.trading.settle(exits)
      await settleSurvivors(this.env.DB, halts)
    }

    for (const ev of pendingEvents) {
      this.seq += 1
      const msg: ServerWsMessage =
        ev.kind === 'delisted'
          ? this.envelope('room.delisted', ev.payload, { seq: this.seq, serverTime })
          : this.envelope('room.relisted', ev.payload, { seq: this.seq, serverTime })
      for (const ws of sockets) {
        this.send(ws, msg)
      }
    }

    if (dailyOpenDirty && this.dailyOpen) {
      await this.ctx.storage.put('daily-open-v1', this.dailyOpen)
    }

    const coinSummaries: PublicCoinSummaryDto[] = []
    for (const c of this.market.activeCoins) {
      const dto = serializeCoinSummary(this.market, c.id, serverTime, this.trading, this.dailyOpen?.prices)
      if (dto) coinSummaries.push(dto)
    }
    const activeEvent = serializeGlobalEvent(this.market.activeEvent, this.market.nowSec, serverTime)
    const feedDeltaByCoin = new Map<string, PublicFeedItemDto[]>()
    for (const c of this.market.activeCoins) {
      const room = this.market.rooms[c.id]
      if (!room) continue
      const cursor = this.lastFeedIdByCoin.get(c.id)
      const fresh: PublicFeedItemDto[] = this.dynamics.drain(room)
        .map(f => serializeFeedItem(f, this.market.nowSec, serverTime))
      for (const item of observerTalk(c, room, this.market.nowSec, tickStart)) {
        fresh.push(serializeFeedItem(item, this.market.nowSec, serverTime))
      }
      // Alerts have a separate queue so cursor resets or 12+ bot items cannot bury them.
      for (const f of room.feed) {
        if (f.id === cursor) break
        if ('alert' in f) continue
        fresh.push(serializeFeedItem(f, this.market.nowSec, serverTime))
        if (fresh.length >= 12) break
      }
      fresh.sort((a, b) => b.at - a.at)
      if (room.feed[0]) this.lastFeedIdByCoin.set(c.id, room.feed[0].id)
      if (fresh.length > 0) feedDeltaByCoin.set(c.id, fresh)
    }

    this.seq += 1
    if (this.league.state || this.trading.active || persistEffects || pending.size || pendingEvents.length) await this.checkpoint([])
    for (const ws of sockets) {
      const att = this.getAttachment(ws)
      const subId = att?.subscribedCoinId ?? null
      const payload: MarketTickPayload = {
        coins: coinSummaries,
        peakEvent,
        activeEvent,
        hanRiverQueue: this.market.hanRiverQueue
      }
      if (subId && this.market.rooms[subId]) {
        const room = this.market.rooms[subId]
        payload.subscribedCoinId = subId
        payload.roomCandles = room.candles.slice(-2).map(serializeCandle)
        const path = paths.get(subId)
        const summary = coinSummaries.find(coin => coin.id === subId)
        if (summary?.status === 'active' && summary.phase === 'flying' &&
            path?.length === HUB_SUBSTEPS_PER_TICK / 2 && path.every(Number.isFinite)) {
          path[path.length - 1] = summary.price
          payload.roomPricePath = path
          payload.roomTickIntervalMs = HUB_TICK_MS
        }
        const fresh = feedDeltaByCoin.get(subId)
        if (fresh) payload.roomFeed = fresh
        payload.roomLiquidations = room.liquidations
          .slice(0, 6)
          .map(l => serializeLiquidation(l, this.market.nowSec, serverTime))
      }
      this.send(ws, this.envelope('market.tick', payload, { seq: this.seq, serverTime }))
    }

    if (sockets.length || this.trading.active) await this.ctx.storage.setAlarm(Math.min(this.now() + HUB_TICK_MS, this.league.deadline))
    else if (this.league.state) await this.ctx.storage.setAlarm(this.league.deadline)
  }

  private async chatHistory(user: string, coinId: string) {
    const messages = await queryRoomChatMessages(this.env.DB, user, coinId, ROOM_CHAT_LIMIT)
    return this.chat.decorate(user, messages)
  }

  private async canSeeChat(user: string, sender: string, id: string) {
    await this.ensureModerationLoaded(user)
    return !this.blockedByUser.get(user)?.has(sender) && !this.reportedByUser.get(user)?.has(id)
  }

  private async toggleLike(user: string, id: unknown) {
    if (typeof id !== 'string' || !/^[a-zA-Z0-9_-]{1,128}$/.test(id)) throw new OrderError('글을 확인해 주세요.')
    const row = await this.env.DB.prepare(
      "SELECT coin_id, sender_id FROM chat_messages WHERE id=? AND status='active'"
    ).bind(id).first<{ coin_id: string; sender_id: string }>()
    if (!row || !await this.canSeeChat(user, row.sender_id, id)) throw new OrderError('글을 확인해 주세요.')
    const { liked, likeCount } = await this.chat.toggle(user, id)
    const update = { coinId: row.coin_id, messageId: id, likeCount }
    this.seq++
    for (const peer of this.ctx.getWebSockets()) {
      const att = this.getAttachment(peer)
      if (!att || att.subscribedCoinId !== row.coin_id || !await this.canSeeChat(att.userId, row.sender_id, id)) continue
      this.send(peer, this.envelope('chat.like', att.userId === user ? { ...update, liked } : update, { seq: this.seq }))
    }
    return { ...update, liked }
  }

  webSocketMessage(ws: ServerWebSocket, message: string | ArrayBuffer) {
    return this.serial(() => this.handleMessage(ws, message))
  }

  private async handleMessage(ws: ServerWebSocket, message: string | ArrayBuffer): Promise<void> {
    const att = this.getAttachment(ws)
    if (!att) {
      ws.close(4401, 'Session required')
      return
    }

    let rawText: string
    if (typeof message === 'string') {
      rawText = message
    } else {
      rawText = new TextDecoder().decode(message)
    }

    let parsed: Record<string, unknown>
    try {
      const data: unknown = JSON.parse(rawText)
      if (!data || typeof data !== 'object' || Array.isArray(data)) {
        this.sendError(ws, 'BAD_JSON', 'Invalid JSON envelope')
        return
      }
      parsed = data as Record<string, unknown>
    } catch {
      this.sendError(ws, 'BAD_JSON', 'Invalid JSON envelope')
      return
    }

    const type = typeof parsed.type === 'string' ? parsed.type : ''
    const requestId = typeof parsed.requestId === 'string' ? parsed.requestId.slice(0, 64) : undefined
    const payload =
      parsed.payload && typeof parsed.payload === 'object' && !Array.isArray(parsed.payload)
        ? (parsed.payload as Record<string, unknown>)
        : {}

    if (type === 'ping') {
      const ts = typeof payload.ts === 'number' && Number.isFinite(payload.ts) ? payload.ts : undefined
      this.send(ws, this.envelope('pong', ts !== undefined ? { ts } : {}, { requestId }))
      return
    }

    if (type === 'room.subscribe') {
      const coinId = typeof payload.coinId === 'string' ? payload.coinId.trim().toLowerCase() : ''
      if (!COIN_ID_RE.test(coinId) || !this.market.rooms[coinId]) {
        this.sendError(ws, 'INVALID_COIN', '존재하지 않는 종목입니다.', requestId)
        return
      }
      att.subscribedCoinId = coinId
      ws.serializeAttachment(att)
      const chat = await this.chatHistory(att.userId, coinId)
      const serverTime = this.now()
      const snap = serializeRoomSnapshot(this.market, coinId, chat, serverTime, this.trading)
      if (!snap) {
        this.sendError(ws, 'INVALID_COIN', '존재하지 않는 종목입니다.', requestId)
        return
      }
      this.send(ws, this.envelope('room.snapshot', snap, { seq: this.seq, requestId, serverTime }))
      return
    }

    if (type === 'room.unsubscribe') {
      att.subscribedCoinId = null
      ws.serializeAttachment(att)
      return
    }

    if (type === 'chat.send') {
      const coinId = typeof payload.coinId === 'string' ? payload.coinId.trim().toLowerCase() : ''
      const room = COIN_ID_RE.test(coinId) ? this.market.rooms[coinId] : undefined
      if (!room) {
        this.sendError(ws, 'INVALID_COIN', '채팅을 보낼 수 없는 종목입니다.', requestId)
        return
      }
      const held = this.trading.side(att.userId, coinId)
      const senderSide = held ?? sanitizePublicSide(payload.senderSide)
      if (senderSide === null) {
        this.sendError(ws, 'INVALID_PAYLOAD', '잘못된 포지션 표기입니다.', requestId)
        return
      }
      const check = validateChatMessage(payload.text)
      if (!check.ok) {
        this.sendError(ws, check.code, check.message, requestId)
        return
      }

      const nowMs = this.now()
      const lastAt = this.lastChatAtByUser.get(att.userId) ?? -Infinity
      if (nowMs - lastAt < CHAT_COOLDOWN_MS) {
        const waitSec = ((CHAT_COOLDOWN_MS - (nowMs - lastAt)) / 1000).toFixed(1)
        this.sendError(ws, 'CHAT_COOLDOWN', `${waitSec}초 후 다시 전송할 수 있습니다.`, requestId)
        return
      }
      let meta: ChatMeta
      try {
        meta = await this.chat.metadata(att.userId, coinId, room.roundNum,
          held ? (await this.trading.snapshot(att.userId)).positions : [], payload.attachPosition === true, nowMs)
      } catch (e) {
        if (!(e instanceof OrderError)) throw e
        this.sendError(ws, 'INVALID_PAYLOAD', e.message, requestId)
        return
      }
      this.lastChatAtByUser.set(att.userId, nowMs)

      // Pure conversation channel: never modifies room.shillBoost or room.sellPressure.
      const msgDto: ChatMessageDto = {
        ...meta, liked: false,
        id: crypto.randomUUID(),
        coinId,
        season: room.roundNum,
        senderId: att.publicId,
        senderNickname: att.nickname,
        ...(senderSide ? { senderSide } : {}),
        text: check.text,
        createdAt: nowMs
      }

      await this.chat.save(msgDto.id, meta)
      await this.env.DB.prepare(
        `INSERT INTO chat_messages (id, coin_id, season, sender_id, sender_nickname, sender_side, text, created_at, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'active')`
      )
        .bind(
          msgDto.id,
          msgDto.coinId,
          msgDto.season,
          msgDto.senderId,
          msgDto.senderNickname,
          msgDto.senderSide ?? null,
          msgDto.text,
          msgDto.createdAt
        )
        .run()

      this.seq += 1
      const sockets = this.ctx.getWebSockets()
      for (const peer of sockets) {
        const peerAtt = this.getAttachment(peer)
        if (!peerAtt || peerAtt.subscribedCoinId !== coinId) continue
        if (!await this.canSeeChat(peerAtt.userId, att.publicId, msgDto.id) ||
          this.blockedByUser.get(peerAtt.userId)?.has(att.userId)) continue
        this.send(
          peer,
          this.envelope('chat.message', msgDto, {
            seq: this.seq,
            serverTime: nowMs,
            ...(peer === ws && requestId ? { requestId } : {})
          })
        )
      }
      return
    }

    this.sendError(ws, 'UNKNOWN_TYPE', '알 수 없는 메시지 유형입니다.', requestId)
  }

  async webSocketClose(ws: ServerWebSocket, code: number, reason: string): Promise<void> {
    try {
      ws.close(code, reason)
    } catch {}
    await this.serial(() => this.cancelAlarmIfIdle())
  }

  async webSocketError(ws: ServerWebSocket): Promise<void> {
    try {
      ws.close(1011, 'Socket error')
    } catch {}
    await this.serial(() => this.cancelAlarmIfIdle())
  }
}
