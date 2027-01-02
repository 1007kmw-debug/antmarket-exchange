import { COIN_BY_ID, type CoinDef } from './coins.ts'
import {
  MAX_CANDLES,
  calcPositionValue,
  exitPosition,
  type ActiveGlobalEvent,
  type Candle,
  type Delisting,
  type ExitRank,
  type FeedItem,
  type Liquidation,
  type MarketState,
  type MarketWave,
  type RoomState,
  type SimEvent,
  type TradeSide
} from './engine.ts'
import { crossesLiquidation, isLeverage, type Leverage } from './leverage.ts'
import { formatBean, formatPriceBean } from './currency.ts'
import { setMarketDailyOpen } from './dailyOpen.ts'
import { getPeakEventState, type PeakEventState } from '../worker/peakEvents.ts'
import type {
  ChatMessageDto,
  MarketSnapshotPayload,
  MarketTickPayload,
  PortfolioSnapshotPayload,
  PortfolioUpdatePayload,
  PublicCoinSummaryDto,
  PublicFeedItemDto,
  PublicGlobalEventDto,
  PublicGraveyardItemDto,
  PublicLiquidationDto,
  PublicUpcomingCoinDto,
  RoomDelistedPayload,
  RoomRelistedPayload,
  RoomSnapshotPayload,
  ServerWsMessage
} from '../worker/contract.ts'

const MAX_FEED = 36
const MAX_LIQUIDATIONS = 24
const MAX_GRAVEYARD = 30
const MAX_NOTIFICATIONS = 24

// Keep wall-clock events separate from the simulator's pausable clock.
const peakEvents = new WeakMap<MarketState, PeakEventState>()
export function marketPeakEvent(market: MarketState, now: number) {
  const state = peakEvents.get(market)
  // A start or end can fall between successive WebSocket updates.
  if (!state || now >= state.next.startsAtMs || (state.active && now >= state.active.endsAtMs)) {
    return getPeakEventState(now)
  }
  return state
}
const MAX_TRADE_LOG = 25

let syncSeq = 0
function nextSyncId(prefix: string): string {
  syncSeq += 1
  return `sync-${prefix}-${syncSeq}`
}

export function isValidWalletDto(value: unknown): boolean {
  if (!value || typeof value !== 'object') return false
  const w = value as Record<string, unknown>
  return typeof w.cashBeans === 'number' && Number.isFinite(w.cashBeans) &&
    typeof w.version === 'number' && Number.isFinite(w.version)
}

export function parsePortfolioSnapshot(msg: ServerWsMessage): PortfolioSnapshotPayload | null {
  if (msg.type !== 'portfolio.snapshot') return null
  const p = msg.payload
  if (!p || !isValidWalletDto(p.wallet) || !Array.isArray(p.positions)) return null
  return p
}

export function parsePortfolioUpdate(msg: ServerWsMessage): PortfolioUpdatePayload | null {
  if (msg.type !== 'portfolio.update') return null
  const p = msg.payload
  if (!p || !isValidWalletDto(p.wallet) || !Array.isArray(p.positions) || typeof p.reason !== 'string') return null
  return p
}

export function dispatchPortfolioWsMessage(
  msg: ServerWsMessage,
  callbacks: {
    onPortfolioSnapshot?: (payload: PortfolioSnapshotPayload, serverTime: number) => void
    onPortfolioUpdate?: (payload: PortfolioUpdatePayload, serverTime: number) => void
  }
): boolean {
  const snapshot = parsePortfolioSnapshot(msg)
  if (snapshot) {
    callbacks.onPortfolioSnapshot?.(snapshot, msg.serverTime)
    return true
  }
  const update = parsePortfolioUpdate(msg)
  if (update) {
    callbacks.onPortfolioUpdate?.(update, msg.serverTime)
    return true
  }
  return false
}

export type MarketSyncOptions = {
  serverAuthoritative?: boolean
}

export function formatChatTimeHHMM(createdAtMs: number): string {
  const d = new Date(createdAtMs)
  if (!Number.isFinite(d.getTime())) return ''
  const hh = String(d.getHours()).padStart(2, '0')
  const mm = String(d.getMinutes()).padStart(2, '0')
  return `${hh}:${mm}`
}

export function filterVisibleChats(
  chats: ChatMessageDto[],
  blockedIds: ReadonlySet<string>
): ChatMessageDto[] {
  if (blockedIds.size === 0) return chats
  return chats.filter(msg => !blockedIds.has(msg.senderId))
}

export function appendUniqueChat(
  chats: ChatMessageDto[],
  msg: ChatMessageDto,
  limit = 50
): ChatMessageDto[] {
  if (chats.some(c => c.id === msg.id)) return chats
  const next = [...chats, msg]
  next.sort((a, b) => a.createdAt - b.createdAt)
  return next.length > limit ? next.slice(next.length - limit) : next
}

function toLocalSec(unixMs: number, nowSec: number, serverTimeMs: number): number {
  return nowSec + (unixMs - serverTimeMs) / 1000
}

function toCoinDef(dto: PublicCoinSummaryDto): CoinDef {
  const existing = COIN_BY_ID[dto.id]
  if (existing) return existing
  return {
    id: dto.id,
    ticker: dto.ticker,
    name: dto.name,
    tag: dto.tag,
    badgeColor: dto.badgeColor,
    emoji: dto.emoji,
    basePrice: dto.basePrice,
    delistable: dto.delistable,
    risk: dto.risk,
    theme: dto.theme,
    riskLabel: dto.riskLabel,
    lifetimeSec: [60, 120],
    volatility: 0.01,
    squeezeChance: 0.3,
    rumors: [dto.rumor],
    rugReasons: [dto.rugReason]
  }
}

function toActiveEvent(
  dto: PublicGlobalEventDto | null,
  nowSec: number,
  serverTimeMs: number
): ActiveGlobalEvent | null {
  if (!dto) return null
  return {
    id: dto.id,
    theme: dto.theme,
    themeLabel: dto.themeLabel,
    title: dto.title,
    effectLabel: dto.effectLabel,
    driftBias: 0,
    volMult: 1,
    startedAt: toLocalSec(dto.startedAt, nowSec, serverTimeMs),
    endsAt: toLocalSec(dto.endsAt, nowSec, serverTimeMs)
  }
}

function toWave(
  dto: PublicCoinSummaryDto['activeWave'],
  nowSec: number,
  serverTimeMs: number
): MarketWave | null {
  if (!dto) return null
  return {
    kind: dto.kind,
    startedAt: toLocalSec(dto.startedAt, nowSec, serverTimeMs),
    durationSec: dto.durationSec,
    movePct: dto.movePct
  }
}

function toFeedItem(
  dto: PublicFeedItemDto,
  nowSec: number,
  serverTimeMs: number
): FeedItem {
  return {
    id: dto.id,
    coinId: dto.coinId,
    kind: dto.kind,
    text: dto.text,
    tone: dto.tone,
    at: toLocalSec(dto.at, nowSec, serverTimeMs),
    sender: dto.sender,
    senderBadge: dto.senderBadge,
    senderSide: dto.senderSide,
    ...(dto.alert && { alert: dto.alert })
  }
}

function toLiquidation(
  dto: PublicLiquidationDto,
  nowSec: number,
  serverTimeMs: number
): Liquidation {
  const lev: Leverage = isLeverage(dto.leverage) ? dto.leverage : 5
  return {
    id: dto.id,
    name: dto.name,
    isPlayer: false,
    side: dto.side,
    leverage: lev,
    price: dto.price,
    stake: dto.stake,
    at: toLocalSec(dto.at, nowSec, serverTimeMs)
  }
}

// Keep the server clock for display alongside the simulation time used by the engine.
type TimedDelisting = Delisting & { delistedAtMs: number }

function toGraveyardItem(
  dto: PublicGraveyardItemDto,
  nowSec: number,
  serverTimeMs: number,
  existing?: Delisting | null
): TimedDelisting {
  const topExits: ExitRank[] = dto.topExits.map(ex => ({
    name: ex.name,
    pnl: ex.pnl,
    isPlayer: false
  }))
  return {
    coinId: dto.coinId,
    name: dto.name,
    ticker: dto.ticker,
    season: dto.season,
    peakPrice: dto.peakPrice,
    lastTradingPrice: dto.lastTradingPrice,
    survivalSec: dto.survivalSec,
    delistedAtMs: dto.delistedAt,
    delistedAt: toLocalSec(dto.delistedAt, nowSec, serverTimeMs),
    topExits: existing?.topExits?.some(e => e.isPlayer) ? existing.topExits : topExits,
    mostTrapped: dto.mostTrapped,
    receipt: existing?.receipt ?? null
  }
}

function toUpcomingCoin(
  dto: PublicUpcomingCoinDto,
  nowSec: number,
  serverTimeMs: number
): CoinDef & { replaces: string; at: number } {
  const base = COIN_BY_ID[dto.id]
  const def: CoinDef = base ?? {
    id: dto.id,
    ticker: dto.ticker,
    name: dto.name,
    tag: dto.riskLabel,
    badgeColor: '#64748b',
    emoji: dto.emoji,
    basePrice: 1000,
    delistable: dto.delistable,
    risk: dto.risk,
    theme: dto.theme,
    riskLabel: dto.riskLabel,
    lifetimeSec: [60, 120],
    volatility: 0.01,
    squeezeChance: 0.3,
    rumors: [dto.rumor],
    rugReasons: []
  }
  return {
    ...def,
    replaces: dto.replaces,
    at: dto.relistAt != null ? toLocalSec(dto.relistAt, nowSec, serverTimeMs) : 0
  }
}

function createEmptyRoomFromDto(
  dto: PublicCoinSummaryDto,
  nowSec: number,
  serverTimeMs: number
): RoomState {
  const mult = dto.status === 'delisted'
    ? 0.01
    : Math.max(0.01, dto.price / Math.max(1e-6, dto.basePrice))
  const spark = dto.sparkline.length > 0 ? [...dto.sparkline] : [mult]
  return {
    status: dto.status,
    delistedAt: dto.delistedAt != null ? toLocalSec(dto.delistedAt, nowSec, serverTimeMs) : null,
    relistAt: dto.relistAt != null ? toLocalSec(dto.relistAt, nowSec, serverTimeMs) : null,
    nextCoinId: dto.nextCoinId,
    settlement: null,
    exits: [],
    participated: false,
    playerEscaped: false,
    playerPnl: 0,
    defensePrice: null,
    candles: [],
    markers: [],
    pendingReactions: [],
    lastReactionAt: -999,
    trend: 0,
    trendUntilSec: 0,
    coinId: dto.id,
    phase: dto.phase,
    phaseElapsed: dto.phaseElapsed,
    roundNum: dto.roundNum,
    mult,
    prevMult: mult,
    peakMult: Math.max(mult, ...spark),
    history: [...spark],
    sparkline: spark,
    rumor: dto.rumor,
    rugReason: dto.rugReason,
    longPool: typeof dto.longPool === 'number' && Number.isFinite(dto.longPool)
      ? dto.longPool
      : Math.max(0, Math.round(dto.riders * 100_000 * dto.longRatio)),
    shortPool: typeof dto.shortPool === 'number' && Number.isFinite(dto.shortPool)
      ? dto.shortPool
      : Math.max(0, Math.round(dto.riders * 100_000 * dto.shortRatio)),
    riders: dto.riders,
    sellPressure: 0,
    rugAtSec: 999_999,
    activeWave: toWave(dto.activeWave, nowSec, serverTimeMs),
    nextWaveSec: 999_999,
    longRatio: dto.longRatio,
    shortRatio: dto.shortRatio,
    liquidations: [],
    shillBoost: 0,
    botPositions: [],
    parachutes: [],
    feed: [],
    lastTickDir: dto.lastTickDir,
    milestoneHit: 1
  }
}

function applyCoinSummary(
  market: MarketState,
  dto: PublicCoinSummaryDto,
  serverTimeMs: number
): RoomState {
  const existing = market.rooms[dto.id]
  if (!existing) {
    const created = createEmptyRoomFromDto(dto, market.nowSec, serverTimeMs)
    market.rooms[dto.id] = created
    market.seasons[dto.id] = dto.roundNum
    setMarketDailyOpen(market, dto.id, dto.dailyOpen)
    return created
  }

  // If server advanced to a new season on the same coin ID, reset round-local state.
  if (dto.roundNum !== existing.roundNum) {
    const fresh = createEmptyRoomFromDto(dto, market.nowSec, serverTimeMs)
    market.rooms[dto.id] = fresh
    market.seasons[dto.id] = dto.roundNum
    setMarketDailyOpen(market, dto.id, dto.dailyOpen)
    return fresh
  }

  const prevMult = existing.mult
  existing.prevMult = prevMult
  existing.status = dto.status
  existing.phase = dto.phase
  existing.phaseElapsed = dto.phaseElapsed
  existing.riders = dto.riders
  existing.longRatio = dto.longRatio
  existing.shortRatio = dto.shortRatio
  if (typeof dto.longPool === 'number' && Number.isFinite(dto.longPool) &&
      typeof dto.shortPool === 'number' && Number.isFinite(dto.shortPool)) {
    existing.longPool = dto.longPool
    existing.shortPool = dto.shortPool
  } else {
    const poolBase = Math.max(100_000, existing.longPool + existing.shortPool || dto.riders * 100_000)
    existing.longPool = Math.round(poolBase * dto.longRatio)
    existing.shortPool = Math.max(0, poolBase - existing.longPool)
  }
  existing.lastTickDir = dto.lastTickDir
  existing.rumor = dto.rumor
  existing.rugReason = dto.rugReason
  existing.nextCoinId = dto.nextCoinId
  existing.delistedAt = dto.delistedAt != null ? toLocalSec(dto.delistedAt, market.nowSec, serverTimeMs) : null
  existing.relistAt = dto.relistAt != null ? toLocalSec(dto.relistAt, market.nowSec, serverTimeMs) : null
  existing.activeWave = toWave(dto.activeWave, market.nowSec, serverTimeMs)

  if (dto.sparkline.length > 0) {
    existing.sparkline = [...dto.sparkline]
  }
  if (dto.status === 'active') {
    const nextMult = Math.max(0.01, dto.price / Math.max(1e-6, dto.basePrice))
    existing.mult = nextMult
    existing.peakMult = Math.max(existing.peakMult, nextMult, ...(dto.sparkline.length > 0 ? dto.sparkline : [nextMult]))
  }
  setMarketDailyOpen(market, dto.id, dto.dailyOpen)
  market.seasons[dto.id] = dto.roundNum
  return existing
}

function pushNotification(market: MarketState, item: FeedItem) {
  market.notifications.unshift(item)
  if (market.notifications.length > MAX_NOTIFICATIONS) {
    market.notifications.length = MAX_NOTIFICATIONS
  }
}

function upsertCandles(room: RoomState, incoming: Candle[]) {
  if (incoming.length === 0) return
  const byTime = new Map<number, Candle>()
  for (const c of room.candles) byTime.set(c.time, c)
  for (const c of incoming) byTime.set(c.time, { ...c })
  const merged = [...byTime.values()].sort((a, b) => a.time - b.time)
  room.candles = merged.length > MAX_CANDLES ? merged.slice(merged.length - MAX_CANDLES) : merged
}

function mergeFeedItems(room: RoomState, incoming: FeedItem[], replacePublic = false) {
  const localSelf = replacePublic
    ? room.feed.filter(f => f.isSelf && !incoming.some(i => i.id === f.id))
    : room.feed
  const byId = new Map<string, FeedItem>()
  for (const f of localSelf) byId.set(f.id, f)
  for (const f of incoming) byId.set(f.id, f)
  const merged = [...byId.values()].sort((a, b) => b.at - a.at)
  room.feed = merged.slice(0, MAX_FEED)
}

function mergeLiquidations(room: RoomState, incoming: Liquidation[], replacePublic = false) {
  const localSelf = replacePublic
    ? room.liquidations.filter(l => l.isPlayer && !incoming.some(i => i.id === l.id))
    : room.liquidations
  const byId = new Map<string, Liquidation>()
  for (const l of localSelf) byId.set(l.id, l)
  for (const l of incoming) byId.set(l.id, l)
  const merged = [...byId.values()].sort((a, b) => b.at - a.at)
  room.liquidations = merged.slice(0, MAX_LIQUIDATIONS)
}

export function applyMarketSnapshot(
  market: MarketState,
  payload: MarketSnapshotPayload,
  serverTimeMs: number
): void {
  peakEvents.set(market, payload.peakEvent)
  const nextCoins: CoinDef[] = payload.coins.map(toCoinDef)
  const nextIds = new Set(nextCoins.map(c => c.id))
  for (const id of Object.keys(market.rooms)) {
    if (!nextIds.has(id)) delete market.rooms[id]
  }
  market.activeCoins = nextCoins
  for (const dto of payload.coins) {
    applyCoinSummary(market, dto, serverTimeMs)
  }

  const existingByKey = new Map<string, Delisting>()
  for (const g of market.graveyard) existingByKey.set(`${g.coinId}-${g.season}`, g)
  market.archivedCount = payload.archivedCount ?? 0
  market.graveyard = payload.graveyard
    .slice(0, MAX_GRAVEYARD + market.archivedCount)
    .map(g => toGraveyardItem(g, market.nowSec, serverTimeMs, existingByKey.get(`${g.coinId}-${g.season}`)))

  market.upcoming = payload.upcoming.map(u => toUpcomingCoin(u, market.nowSec, serverTimeMs))
  market.activeEvent = toActiveEvent(payload.activeEvent, market.nowSec, serverTimeMs)
  market.hanRiverQueue = payload.hanRiverQueue
}

export function applyRoomSnapshot(
  market: MarketState,
  payload: RoomSnapshotPayload,
  serverTimeMs: number
): ChatMessageDto[] {
  const room = market.rooms[payload.coinId]
  if (room) {
    room.status = payload.status
    room.phase = payload.phase
    room.roundNum = payload.roundNum
    if (typeof payload.longPool === 'number' && Number.isFinite(payload.longPool)) {
      room.longPool = payload.longPool
    }
    if (typeof payload.shortPool === 'number' && Number.isFinite(payload.shortPool)) {
      room.shortPool = payload.shortPool
    }
    if (typeof payload.longRatio === 'number' && Number.isFinite(payload.longRatio)) {
      room.longRatio = payload.longRatio
    }
    if (typeof payload.shortRatio === 'number' && Number.isFinite(payload.shortRatio)) {
      room.shortRatio = payload.shortRatio
    }
    room.candles = payload.candles.slice(-MAX_CANDLES).map(c => ({ ...c }))
    mergeFeedItems(
      room,
      payload.feed.map(f => toFeedItem(f, market.nowSec, serverTimeMs)),
      true
    )
    mergeLiquidations(
      room,
      payload.liquidations.map(l => toLiquidation(l, market.nowSec, serverTimeMs)),
      true
    )
  }
  return [...payload.chat].sort((a, b) => a.createdAt - b.createdAt).slice(-50)
}

export function evaluateLocalPositionAtPrice(
  market: MarketState,
  coinId: string,
  price: number
): SimEvent[] {
  const room = market.rooms[coinId]
  const coin = COIN_BY_ID[coinId]
  const pos = market.player.positions[coinId]
  if (!room || !coin || !pos || room.status !== 'active' || room.phase !== 'flying') return []
  if (!Number.isFinite(price) || price <= 0) return []

  const events: SimEvent[] = []
  const base = coin.basePrice
  const markMult = Math.max(0.01, price / base)
  room.mult = markMult
  const long = pos.side === 'long'

  // Resting TP / SL orders take priority before forced liquidation on gap ticks.
  if (pos.takeProfitPrice != null && (long ? price >= pos.takeProfitPrice : price <= pos.takeProfitPrice)) {
    const fillPrice = pos.takeProfitPrice
    room.mult = fillPrice / base
    const ev = exitPosition(market, coinId, 1)
    room.mult = markMult
    if (ev) {
      events.push(ev)
      const pnl = ev.value ?? 0
      pushNotification(market, {
        id: nextSyncId('tp'),
        coinId,
        kind: 'exit',
        sender: market.player.nickname,
        isSelf: true,
        text: `[익절 예약 체결] ${coin.name} · ${formatPriceBean(fillPrice)} · 손익 ${formatBean(pnl)}`,
        tone: pnl >= 0 ? 'up' : 'down',
        at: market.nowSec
      })
    }
    return events
  }

  if (pos.stopLossPrice != null && (long ? price <= pos.stopLossPrice : price >= pos.stopLossPrice)) {
    const fillPrice = pos.stopLossPrice
    room.mult = fillPrice / base
    const ev = exitPosition(market, coinId, 1)
    room.mult = markMult
    if (ev) {
      events.push(ev)
      const pnl = ev.value ?? 0
      pushNotification(market, {
        id: nextSyncId('sl'),
        coinId,
        kind: 'exit',
        sender: market.player.nickname,
        isSelf: true,
        text: `[손절 예약 체결] ${coin.name} · ${formatPriceBean(fillPrice)} · 손익 ${formatBean(pnl)}`,
        tone: pnl >= 0 ? 'up' : 'down',
        at: market.nowSec
      })
    }
    return events
  }

  // Isolated forced liquidation check
  if (pos.liqMult && crossesLiquidation(pos.side, markMult, pos.liqMult)) {
    if (pos.side === 'long') {
      room.longPool = Math.max(0, room.longPool - pos.stake)
      room.riders = Math.max(0, room.riders - 1)
    } else {
      room.shortPool = Math.max(0, room.shortPool - pos.stake)
    }
    room.playerPnl -= pos.stake
    market.player.realizedPnl -= pos.stake
    market.player.losses += 1
    market.player.tradeLog.unshift({
      id: nextSyncId('liq-log'),
      coinId,
      coinName: coin.name,
      side: pos.side,
      leverage: pos.leverage,
      stake: pos.stake,
      payout: 0,
      pnl: -pos.stake,
      entryMult: pos.entryMult,
      exitMult: markMult,
      result: 'liq',
      at: market.nowSec
    })
    if (market.player.tradeLog.length > MAX_TRADE_LOG) market.player.tradeLog.length = MAX_TRADE_LOG
    room.markers.push({
      id: nextSyncId('mk'),
      time: room.phaseElapsed,
      price,
      kind: 'loss',
      side: pos.side
    })
    if (room.markers.length > 60) room.markers.shift()
    const item: Liquidation = {
      id: nextSyncId('liq'),
      name: market.player.nickname,
      isPlayer: true,
      side: pos.side,
      leverage: pos.leverage,
      price,
      stake: pos.stake,
      at: market.nowSec
    }
    room.liquidations.unshift(item)
    if (room.liquidations.length > MAX_LIQUIDATIONS) room.liquidations.pop()
    const sideLabel = pos.side === 'long' ? '롱' : '숏'
    const feedItem: FeedItem = {
      id: nextSyncId('liq-feed'),
      coinId,
      kind: 'squeeze',
      tone: 'danger',
      isSelf: true,
      text: `${market.player.nickname} ${pos.leverage}배 ${sideLabel} 강제 청산!`,
      at: market.nowSec
    }
    room.feed.unshift(feedItem)
    if (room.feed.length > MAX_FEED) room.feed.length = MAX_FEED
    delete market.player.positions[coinId]
    events.push({ kind: 'liquidation', coinId, value: -pos.stake, liquidation: item })
    return events
  }

  // Danger (<= 2%) & near-miss survival (>= 3%) hysteresis
  if (pos.liqMult) {
    const distance = (Math.abs(markMult - pos.liqMult) / markMult) * 100
    if (distance <= 2 && !pos.inDanger) {
      pos.inDanger = true
      pos.closestPct = distance
      events.push({ kind: 'nearLiquidation', coinId, value: distance })
    } else if (pos.inDanger) {
      pos.closestPct = Math.min(pos.closestPct, distance)
      if (distance >= 3) {
        pos.inDanger = false
        events.push({ kind: 'nearMiss', coinId, value: pos.closestPct })
      }
    }
  }

  return events
}

export function applyMarketTick(
  market: MarketState,
  payload: MarketTickPayload,
  serverTimeMs: number,
  options?: MarketSyncOptions
): SimEvent[] {
  peakEvents.set(market, payload.peakEvent)
  const nextCoins = payload.coins.map(toCoinDef)
  const nextIds = new Set(nextCoins.map(c => c.id))
  for (const id of Object.keys(market.rooms)) {
    if (!nextIds.has(id)) delete market.rooms[id]
  }
  market.activeCoins = nextCoins

  const events: SimEvent[] = []
  for (const dto of payload.coins) {
    const prevWaveKind = market.rooms[dto.id]?.activeWave?.kind ?? null
    const room = applyCoinSummary(market, dto, serverTimeMs)
    if (room.activeWave && room.activeWave.kind !== prevWaveKind) {
      events.push({ kind: room.activeWave.kind, coinId: dto.id })
    }
  }

  market.activeEvent = toActiveEvent(payload.activeEvent, market.nowSec, serverTimeMs)
  market.hanRiverQueue = payload.hanRiverQueue

  if (payload.subscribedCoinId) {
    const room = market.rooms[payload.subscribedCoinId]
    if (room) {
      if (payload.roomCandles && payload.roomCandles.length > 0) {
        upsertCandles(room, payload.roomCandles)
      }
      if (payload.roomFeed && payload.roomFeed.length > 0) {
        mergeFeedItems(
          room,
          payload.roomFeed.map(f => toFeedItem(f, market.nowSec, serverTimeMs)),
          false
        )
      }
      if (payload.roomLiquidations && payload.roomLiquidations.length > 0) {
        mergeLiquidations(
          room,
          payload.roomLiquidations.map(l => toLiquidation(l, market.nowSec, serverTimeMs)),
          false
        )
      }
    }
  }

  // Evaluate local open positions only in offline/non-authoritative mode.
  if (!options?.serverAuthoritative) {
    for (const dto of payload.coins) {
      if (dto.status === 'active' && market.player.positions[dto.id]) {
        const posEvents = evaluateLocalPositionAtPrice(market, dto.id, dto.price)
        events.push(...posEvents)
      }
    }
  }

  return events
}

export function applyRoomDelisted(
  market: MarketState,
  payload: RoomDelistedPayload,
  serverTimeMs: number,
  options?: MarketSyncOptions
): SimEvent[] {
  const room = market.rooms[payload.coinId]
  const coin = COIN_BY_ID[payload.coinId]
  if (!room || !coin) return []

  const base = coin.basePrice
  const delistedAtSec = toLocalSec(payload.delistedAt, market.nowSec, serverTimeMs)
  const relistAtSec = toLocalSec(payload.relistAt, market.nowSec, serverTimeMs)
  const lastTradingPrice = payload.lastTradingPrice
  const lastTradingMult = Math.max(0.01, lastTradingPrice / base)
  const peakPrice = payload.peakPrice
  const peakMult = Math.max(lastTradingMult, peakPrice / base)
  const survivalSec = payload.survivalSec
  const serverAuthoritative = !!options?.serverAuthoritative

  // Settle open player position locally only when NOT running in server-authoritative mode.
  const pos = market.player.positions[payload.coinId]
  const events: SimEvent[] = []
  if (pos && !serverAuthoritative) {
    room.participated = true
    if (pos.side === 'long' && pos.stopLossPrice != null) {
      const defensePrice = pos.stopLossPrice * 0.97
      room.defensePrice = defensePrice
      room.mult = defensePrice / base
      const ev = exitPosition(market, payload.coinId, 1)
      if (ev) events.push(ev)
      pushNotification(market, {
        id: nextSyncId('def'),
        coinId: payload.coinId,
        kind: 'exit',
        sender: market.player.nickname,
        isSelf: true,
        text: `[손절 방어] ${coin.name} · ${formatPriceBean(defensePrice)} · 상폐 직전 방어`,
        tone: room.playerPnl >= 0 ? 'up' : 'down',
        at: delistedAtSec
      })
    } else if (pos.side === 'long') {
      room.playerPnl -= pos.stake
      market.player.realizedPnl -= pos.stake
      market.player.losses += 1
      market.player.tradeLog.unshift({
        id: nextSyncId('rug-log'),
        coinId: payload.coinId,
        coinName: coin.name,
        side: 'long',
        leverage: pos.leverage,
        stake: pos.stake,
        payout: 0,
        pnl: -pos.stake,
        entryMult: pos.entryMult,
        exitMult: 0.01,
        result: 'rug',
        at: delistedAtSec
      })
      room.markers.push({
        id: nextSyncId('mk'),
        time: survivalSec,
        price: lastTradingPrice,
        kind: 'loss',
        side: 'long'
      })
      delete market.player.positions[payload.coinId]
    } else {
      // Short position frozen at lastTradingPrice with no delisting bonus.
      const payout = calcPositionValue(pos, lastTradingMult)
      const pnl = payout - pos.stake
      room.playerPnl += pnl
      market.player.cash += payout
      market.player.realizedPnl += pnl
      if (pnl > 0) market.player.wins += 1
      else if (pnl < 0) market.player.losses += 1
      market.player.maxMult = Math.max(market.player.maxMult, payout / pos.stake)
      market.player.tradeLog.unshift({
        frozenAtHalt: true,
        leverage: pos.leverage,
        id: nextSyncId('halt-log'),
        coinId: payload.coinId,
        coinName: coin.name,
        side: 'short',
        stake: pos.stake,
        payout,
        pnl,
        entryMult: pos.entryMult,
        exitMult: lastTradingMult,
        result: pnl >= 0 ? 'win' : 'loss',
        at: delistedAtSec
      })
      room.markers.push({
        id: nextSyncId('mk'),
        time: survivalSec,
        price: lastTradingPrice,
        kind: pnl >= 0 ? 'profit' : 'loss',
        side: 'short'
      })
      const feedItem: FeedItem = {
        id: nextSyncId('halt-feed'),
        coinId: payload.coinId,
        kind: 'exit',
        sender: market.player.nickname,
        isSelf: true,
        text: `[거래정지] 숏 최종 거래가 ${formatPriceBean(lastTradingPrice)} · 손익 ${formatBean(pnl)}`,
        tone: pnl > 0 ? 'up' : pnl < 0 ? 'down' : 'neutral',
        at: delistedAtSec
      }
      room.feed.unshift(feedItem)
      if (room.feed.length > MAX_FEED) room.feed.length = MAX_FEED
      delete market.player.positions[payload.coinId]
    }
    if (market.player.tradeLog.length > MAX_TRADE_LOG) market.player.tradeLog.length = MAX_TRADE_LOG
  }

  market.player.cash = Math.max(0, market.player.cash)
  room.status = 'delisted'
  room.phase = 'rugged'
  room.delistedAt = delistedAtSec
  room.relistAt = relistAtSec
  room.nextCoinId = payload.nextCoinId
  room.rugReason = payload.reason
  room.peakMult = peakMult
  room.mult = 0.01
  room.lastTickDir = -1
  room.longPool = 0
  room.shortPool = 0
  room.riders = 0
  room.sparkline.push(0.01)
  if (room.sparkline.length > 28) room.sparkline.shift()

  const receipt: Delisting['receipt'] = serverAuthoritative
    ? (room.settlement?.receipt ?? null)
    : room.participated
      ? {
          pnl: room.playerPnl,
          peakPrice,
          drawdownPct: peakPrice > 0 ? Math.max(0, (1 - lastTradingPrice / peakPrice) * 100) : 0,
          survivalSec,
          defensePrice: room.defensePrice,
          label: room.defensePrice != null
            ? '손절 방어'
            : room.playerEscaped
              ? '탈출 성공'
              : room.playerPnl >= 0
                ? '동결 정산'
                : '상폐 손실'
        }
      : null

  const baseGrave: TimedDelisting = payload.graveyardItem
    ? toGraveyardItem(payload.graveyardItem, market.nowSec, serverTimeMs)
    : {
        coinId: payload.coinId,
        name: payload.name,
        ticker: payload.ticker,
        season: payload.roundNum,
        peakPrice,
        lastTradingPrice,
        survivalSec,
        delistedAtMs: payload.delistedAt,
        delistedAt: delistedAtSec,
        topExits: [],
        mostTrapped: null,
        receipt: null
      }

  const topExits: ExitRank[] = [...baseGrave.topExits]
  if (receipt && room.playerPnl > 0) {
    topExits.push({ name: market.player.nickname, pnl: room.playerPnl, isPlayer: true })
    topExits.sort((a, b) => b.pnl - a.pnl)
  }

  const settlement: Delisting = {
    ...baseGrave,
    topExits: topExits.slice(0, 3),
    receipt
  }
  room.settlement = settlement

  const gKey = `${settlement.coinId}-${settlement.season}`
  const existingIdx = market.graveyard.findIndex(g => `${g.coinId}-${g.season}` === gKey)
  if (existingIdx >= 0) {
    market.graveyard[existingIdx] = settlement
  } else {
    market.graveyard.unshift(settlement)
    if (market.graveyard.length > MAX_GRAVEYARD + (market.archivedCount ?? 0)) market.graveyard.splice(MAX_GRAVEYARD, 1)
  }

  pushNotification(market, {
    id: nextSyncId(`rug-${payload.coinId}-${payload.roundNum}`),
    coinId: payload.coinId,
    kind: 'rug',
    text: `상장폐지! ${payload.name} (${formatPriceBean(peakPrice)} → 0콩)`,
    tone: 'danger',
    at: delistedAtSec
  })

  events.push({ kind: 'rug', coinId: payload.coinId, value: peakMult })
  return events
}

export function applyRoomRelisted(
  market: MarketState,
  payload: RoomRelistedPayload,
  serverTimeMs: number
): { oldCoinId: string; newCoinId: string } {
  const newDef = toCoinDef(payload.coin)
  const slotIdx = market.activeCoins.findIndex(c => c.id === payload.oldCoinId)
  if (slotIdx >= 0) {
    market.activeCoins[slotIdx] = newDef
  } else if (!market.activeCoins.some(c => c.id === newDef.id)) {
    market.activeCoins.push(newDef)
  }

  if (payload.oldCoinId !== payload.coinId) {
    delete market.rooms[payload.oldCoinId]
    delete market.player.positions[payload.oldCoinId]
  }

  const freshRoom = createEmptyRoomFromDto(payload.coin, market.nowSec, serverTimeMs)
  freshRoom.roundNum = payload.roundNum
  market.rooms[payload.coinId] = freshRoom
  market.seasons[payload.coinId] = payload.roundNum
  market.upcoming = payload.upcoming.map(u => toUpcomingCoin(u, market.nowSec, serverTimeMs))

  return { oldCoinId: payload.oldCoinId, newCoinId: payload.coinId }
}

export function isPlayerChatSide(side: TradeSide | undefined): side is 'long' | 'short' {
  return side === 'long' || side === 'short'
}
