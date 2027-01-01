import {
  AI_PERSONAS,
  BOT_LONG_CHATS,
  BOT_SHORT_CHATS,
  COINS,
  COIN_POOL,
  COIN_BY_ID,
  PAID_NEWS_LONG,
  PAID_NEWS_SHORT,
  type BotPersona,
  type CoinDef
} from './coins.ts'
import {
  CURRENCY_UNIT,
  formatBean,
  formatCompactBean,
  formatPriceBean,
  formatPriceValue,
  formatStakeBean
} from './currency.ts'
import { COPY, type BotReactionKind, type GlobalEventTemplate } from './copy.ts'

import { calcLeveragedPnl, calcLiquidationPrice, crossesLiquidation, isLeverage, type Leverage } from './leverage.ts'
import { startWave as startBaseWave, updateRatios, waveInterval, waveLogReturn, type MarketWave } from './marketEvents.ts'
import type { PublicAlert } from '../worker/contract.ts'

export { LEVERAGE_OPTIONS, DEFAULT_LEVERAGE, calcLiquidationPrice, calcLeveragedPnl, previewPosition, type Leverage } from './leverage.ts'
export type { MarketWave } from './marketEvents.ts'

export {
  CURRENCY_UNIT,
  formatBean,
  formatCompactBean,
  formatPriceBean,
  formatPriceValue,
  formatStakeBean
}

export const INITIAL_SEED = 1_000_000
export const WHALE_EQUITY = 10_000_000
export const MEGAPHONE_COST = 500_000
export const BETRAYAL_WINDOW_SEC = 2.0
export const SHILL_COOLDOWN_SEC = 2.2
export const BOT_CHAT_COOLDOWN_SEC = 18
const ROOM_BOT_CHAT_GAP_SEC = 3.5
export const COUNTDOWN_SEC = 5.0
export const RUGGED_SEC = 18
export const RESCUE_DURATION_SEC = 5.0
export const RESCUE_TARGET_TAPS = 15
export const RESCUE_BASE_REWARD = 500_000
export const RESCUE_BONUS_TAPS = 25
export const RESCUE_BONUS_REWARD = 1_000_000
export const GLOBAL_EVENT_CYCLE_SEC = 180
export const GLOBAL_EVENT_DURATION_SEC = 20

export type RoomPhase = 'countdown' | 'flying' | 'rugged'
export type TradeSide = 'long' | 'short'

export type TradeMarker = {
  id: string
  time: number
  price: number
  kind: 'entry' | 'scale' | 'profit' | 'loss'
  side: TradeSide
}

export type PendingBotReaction = {
  kind: BotReactionKind
  dueAt: number
  nick: string
}

export type ActiveGlobalEvent = GlobalEventTemplate & {
  startedAt: number
  endsAt: number
}

export type ExitRank = { name: string; pnl: number; isPlayer: boolean }
export type Trapped = { name: string; entryPrice: number; loss: number }
export type Delisting = {
  lastTradingPrice: number
  coinId: string
  name: string
  ticker: string
  season: number
  peakPrice: number
  survivalSec: number
  delistedAt: number
  topExits: ExitRank[]
  mostTrapped: Trapped | null
  receipt: {
    pnl: number
    peakPrice: number
    drawdownPct: number
    survivalSec: number
    defensePrice: number | null
    label: string
  } | null
}

export type OrderPrices = {
  takeProfitPrice?: number | null
  stopLossPrice?: number | null
}

export type Position = OrderPrices & {
  leverage: Leverage
  liquidationPrice: number | null
  inDanger: boolean
  closestPct: number
  side: TradeSide
  stake: number
  quantity: number
  avgEntryPrice: number
  entryMult: number
  liqMult: number
  enteredAt: number
}

export type Liquidation = {
  id: string
  name: string
  isPlayer: boolean
  side: TradeSide
  stake: number
  leverage: Leverage
  price: number
  at: number
}

export type BotPosition = {
  leverage: Leverage
  liqMult: number
  bot: BotPersona
  side: TradeSide
  stake: number
  entryMult: number
  targetMult: number
  shilledAt: number
  exited: boolean
}

export type ParachuteEvent = {
  id: string
  name: string
  pct: number
  isWhale: boolean
  isPlayer: boolean
  isBetrayer: boolean
  xNorm: number
  yMult: number
  createdAt: number
}

export type FeedItem = {
  id: string
  coinId: string
  kind: 'shill' | 'entry' | 'exit' | 'whale' | 'betrayal' | 'squeeze' | 'rug' | 'rumor' | 'news'
  text: string
  tone: 'up' | 'down' | 'neutral' | 'gold' | 'danger'
  at: number
  fullWidth?: boolean
  sender?: string
  senderBadge?: string
  senderSide?: TradeSide
  isSelf?: boolean
  alert?: PublicAlert
}

export type TradeLogItem = {
  leverage: Leverage
  frozenAtHalt?: boolean
  id: string
  coinId: string
  coinName: string
  side: TradeSide
  stake: number
  payout: number
  pnl: number
  entryMult: number
  exitMult: number
  result: 'win' | 'loss' | 'rug' | 'liq' | 'squeeze'
  at: number
}

export const CANDLE_SEC = 2
export const MAX_CANDLES = 750

// Round-relative seconds, bean prices and volume in coin units.
export type Candle = {
  time: number
  open: number
  high: number
  low: number
  close: number
  volume: number
}

export type RoomState = {
  status: 'active' | 'delisted'
  delistedAt: number | null
  relistAt: number | null
  nextCoinId: string | null
  settlement: Delisting | null
  exits: ExitRank[]
  participated: boolean
  playerEscaped: boolean
  playerPnl: number
  defensePrice: number | null
  candles: Candle[]
  markers: TradeMarker[]
  pendingReactions: PendingBotReaction[]
  lastReactionAt: number
  trend: number
  trendUntilSec: number
  coinId: string
  phase: RoomPhase
  phaseElapsed: number
  roundNum: number
  mult: number
  prevMult: number
  peakMult: number
  history: number[]
  sparkline: number[]
  rumor: string
  rugReason: string
  longPool: number
  shortPool: number
  riders: number
  sellPressure: number
  rugAtSec: number
  activeWave: MarketWave | null
  nextWaveSec: number
  longRatio: number
  shortRatio: number
  liquidations: Liquidation[]
  shillBoost: number
  botPositions: BotPosition[]
  parachutes: ParachuteEvent[]
  feed: FeedItem[]
  lastTickDir: -1 | 0 | 1
  milestoneHit: number
}

export type PlayerState = {
  nickname: string
  cash: number
  positions: Record<string, Position | undefined>
  realizedPnl: number
  wins: number
  losses: number
  maxMult: number
  betrayals: number
  bankruptcies: number
  lastShillAt: Record<string, number>
  lastShillSide: Record<string, TradeSide>
  tradeLog: TradeLogItem[]
}

export type SimEvent = {
  kind: 'order' | 'profit' | 'bigProfit' | 'loss' | 'milestone' | 'shill' | 'paidShill' | 'betrayal' | 'squeeze' | 'rug'
    | MarketWave['kind'] | 'liquidation' | 'botLiquidation' | 'nearLiquidation' | 'nearMiss'
  liquidation?: Liquidation
  coinId: string
  value?: number
}

type DelistPolicy = 'legacy' | 'ultra-only'
const permanent = COIN_POOL.filter(c => !c.delistable)
const rotating = COIN_POOL.filter(c => c.delistable)
const rotatingSlots = 2

export type MarketState = {
  delistPolicy: DelistPolicy
  archivedCount?: number
  activeCoins: CoinDef[]
  seasons: Record<string, number>
  upcoming: (CoinDef & { replaces: string; at: number })[]
  graveyard: Delisting[]
  notifications: FeedItem[]
  nowSec: number
  rooms: Record<string, RoomState>
  player: PlayerState
  globalTicker: FeedItem[]
  hanRiverQueue: number
  activeEvent: ActiveGlobalEvent | null
  nextEventAt: number
  eventSeq: number
}

let seq = 1
const nextId = (prefix: string) => `${prefix}-${seq++}`

function pick<T>(arr: T[], random: () => number): T {
  return arr[Math.floor(random() * arr.length) % arr.length]
}

function recordPrice(room: RoomState, volume = 0) {
  const time = Math.floor((room.phaseElapsed + 1e-9) / CANDLE_SEC) * CANDLE_SEC
  const price = COIN_BY_ID[room.coinId].basePrice * room.mult
  const last = room.candles[room.candles.length - 1]
  if (!last || last.time !== time) {
    const open = last?.close ?? price
    room.candles.push({ time, open, high: Math.max(open, price), low: Math.min(open, price), close: price, volume })
    if (room.candles.length > MAX_CANDLES) room.candles.shift()
    return
  }
  last.high = Math.max(last.high, price)
  last.low = Math.min(last.low, price)
  last.close = price
  last.volume += volume
}

function pushFeed(market: MarketState, room: RoomState, item: Omit<FeedItem, 'id' | 'coinId' | 'at'>, global = false, notify = false) {
  const full: FeedItem = { ...item, id: nextId('f'), coinId: room.coinId, at: market.nowSec }
  if (notify) {
    market.notifications.push(full)
    if (market.notifications.length > 50) market.notifications.shift()
  }
  room.feed.unshift(full)
  if (room.feed.length > 24) room.feed.length = 24
  if (global) {
    const coin = COIN_BY_ID[room.coinId]
    market.globalTicker.unshift({ ...full, text: `[${coin.ticker}] ${full.text}` })
    if (market.globalTicker.length > 18) market.globalTicker.length = 18
  }
}

function botBadge(bot: BotPersona): string {
  if (bot.isWhale) return COPY.botBadges.whale
  if (bot.style === 'shiller') return COPY.botBadges.shiller
  if (bot.style === 'shorter') return COPY.botBadges.shorter
  if (bot.style === 'diamond') return COPY.botBadges.diamond
  return COPY.botBadges.paper
}

function tryPushBotChat(
  market: MarketState,
  room: RoomState,
  bp: BotPosition,
  pool: string[],
  tone: 'up' | 'down',
  random: () => number
): boolean {
  if (bp.shilledAt > -50 && market.nowSec - bp.shilledAt < BOT_CHAT_COOLDOWN_SEC) return false

  const recentChats = room.feed.filter(f => f.kind === 'shill')
  const lastChat = recentChats[0]
  if (lastChat && lastChat.sender === bp.bot.name) return false

  const lastBotChat = recentChats.find(f => !f.isSelf)
  if (lastBotChat && market.nowSec - lastBotChat.at < ROOM_BOT_CHAT_GAP_SEC) return false

  const recentTexts = new Set(recentChats.slice(0, 3).map(f => f.text))
  const candidates = pool.filter(line => !recentTexts.has(line))
  if (candidates.length === 0) return false

  const phrase = pick(candidates, random)
  bp.shilledAt = market.nowSec
  pushFeed(market, room, {
    kind: 'shill',
    sender: bp.bot.name,
    senderBadge: botBadge(bp.bot),
    senderSide: bp.side,
    isSelf: false,
    text: phrase,
    tone
  })
  return true
}

function pushMarker(room: RoomState, marker: Omit<TradeMarker, 'id'>) {
  room.markers.push({ ...marker, id: nextId('m') })
  if (room.markers.length > 60) room.markers.shift()
}

function queueBotReaction(
  market: MarketState,
  room: RoomState,
  kind: BotReactionKind,
  extraSecond = false
) {
  if (kind !== 'delistTrapped' && market.nowSec - room.lastReactionAt < 8) return
  room.lastReactionAt = market.nowSec
  room.pendingReactions.push({ kind, dueAt: market.nowSec + 1.1, nick: market.player.nickname })
  if (extraSecond && room.pendingReactions.length < 2) {
    room.pendingReactions.push({ kind, dueAt: market.nowSec + 2.5, nick: market.player.nickname })
  }
  if (room.pendingReactions.length > 3) room.pendingReactions.splice(0, room.pendingReactions.length - 3)
}

function flushPendingReactions(market: MarketState, room: RoomState) {
  if (room.pendingReactions.length === 0) return
  const idx = room.pendingReactions.findIndex(r => r.dueAt <= market.nowSec)
  if (idx < 0) return

  const recentChats = room.feed.filter(f => f.kind === 'shill')
  const lastBotChat = recentChats.find(f => !f.isSelf)
  if (lastBotChat && market.nowSec - lastBotChat.at < 1.2) {
    room.pendingReactions[idx].dueAt = lastBotChat.at + 1.25
    return
  }

  const [reaction] = room.pendingReactions.splice(idx, 1)
  const lastChat = recentChats[0]
  const eligible = room.botPositions.filter(
    bp =>
      (!bp.exited || room.phase === 'rugged') &&
      bp.bot.name !== lastChat?.sender &&
      (bp.shilledAt <= -50 || market.nowSec - bp.shilledAt >= BOT_CHAT_COOLDOWN_SEC)
  )
  if (eligible.length === 0) return

  const botIdx = (Math.floor(market.nowSec * 10) + room.feed.length) % eligible.length
  const bp = eligible[botIdx]
  const recentTexts = new Set(recentChats.slice(0, 3).map(f => f.text))
  const pool = COPY.botReactions[reaction.kind].map(fn => fn(reaction.nick))
  const candidates = pool.filter(line => !recentTexts.has(line))
  if (candidates.length === 0) return

  const text = candidates[(Math.floor(market.nowSec * 10) + room.feed.length) % candidates.length]
  bp.shilledAt = market.nowSec
  pushFeed(market, room, {
    kind: 'shill',
    sender: bp.bot.name,
    senderBadge: botBadge(bp.bot),
    senderSide: bp.side,
    isSelf: false,
    text,
    tone: bp.side === 'long' ? 'up' : 'down'
  })
}

function spawnParachute(room: RoomState, p: Omit<ParachuteEvent, 'id'>) {
  room.parachutes.unshift({ ...p, id: nextId('p') })
  if (room.parachutes.length > 16) room.parachutes.length = 16
}

function seedBots(room: RoomState, coin: CoinDef, random: () => number) {
  const shuffled = [...AI_PERSONAS].sort(() => random() - 0.5)
  const count = 11 + Math.floor(random() * 8)
  const bots: BotPosition[] = []
  let longPool = 0
  let shortPool = 0
  for (let i = 0; i < count; i++) {
    const bot = shuffled[i % shuffled.length]
    const isShorter = bot.style === 'shorter' || (coin.id === 'mint' && random() < 0.42) || (coin.id !== 'mon' && random() < 0.22)
    const side: TradeSide = isShorter ? 'short' : 'long'
    const baseStake = bot.isWhale ? 2_500_000 + Math.floor(random() * 6_000_000) : 250_000 + Math.floor(random() * 900_000)
    const targetMult =
      side === 'short'
        ? 999
        : bot.style === 'paper'
          ? 1.04 + random() * 0.12
          : bot.style === 'shiller'
            ? 1.12 + random() * 0.24
            : bot.style === 'whale'
              ? 1.28 + random() * 0.5
              : 1.45 + random() * 1.2
    if (side === 'long') longPool += baseStake
    else shortPool += baseStake
    const leverage = pick<Leverage>([3, 5, 10, 20], random)
    bots.push({
      leverage,
      liqMult: calcLiquidationPrice(side, 1, leverage)!,
      bot,
      side,
      stake: baseStake,
      entryMult: 1,
      targetMult,
      shilledAt: -99,
      exited: false
    })
  }
  room.botPositions = bots
  room.longPool = longPool
  room.shortPool = shortPool
  updateRatios(room)
  room.riders = bots.filter(b => b.side === 'long').length
}

function startFlight(market: MarketState, room: RoomState, random: () => number) {
  room.phase = 'flying'
  room.phaseElapsed = 0
  room.mult = 1
  room.prevMult = 1
  room.peakMult = 1
  room.history = [1]
  recordPrice(room, (room.longPool + room.shortPool) / COIN_BY_ID[room.coinId].basePrice)
  const whale = room.botPositions.find(b => b.bot.isWhale)
  if (whale && random() < 0.75) {
    pushFeed(
      market,
      room,
      {
        kind: 'whale',
        text: `🐋 ${whale.bot.name} ${formatCompactBean(whale.stake)} ${whale.side === 'long' ? '롱 진입' : '숏 진입'}`,
        tone: whale.side === 'long' ? 'up' : 'down'
      },
      true
    )
  }
}

function createRoom(market: MarketState, coin: CoinDef, season: number, random: () => number) {
  const [minSec, maxSec] = coin.lifetimeSec
  const room: RoomState = {
    coinId: coin.id,
    phase: 'countdown',
    phaseElapsed: 0,
    roundNum: season,
    status: 'active',
    delistedAt: null,
    relistAt: null,
    nextCoinId: null,
    settlement: null,
    exits: [],
    participated: false,
    playerEscaped: false,
    playerPnl: 0,
    defensePrice: null,
    mult: 1,
    prevMult: 1,
    peakMult: 1,
    history: [1],
    sparkline: Array(28).fill(1),
    candles: [],
    markers: [],
    pendingReactions: [],
    lastReactionAt: -99,
    trend: 0,
    trendUntilSec: 0,
    rumor: pick(coin.rumors, random),
    rugReason: '',
    longPool: 0,
    shortPool: 0,
    riders: 0,
    sellPressure: 0,
    rugAtSec: minSec + random() * (maxSec - minSec),
    activeWave: null,
    nextWaveSec: waveInterval(coin, random),
    longRatio: 0.5,
    shortRatio: 0.5,
    liquidations: [],
    shillBoost: 0,
    botPositions: [],
    parachutes: [],
    feed: [],
    lastTickDir: 0,
    milestoneHit: 1
  }
  seedBots(room, coin, random)
  market.rooms[coin.id] = room
  market.seasons[coin.id] = season
  return room
}

// Reserve replacements in listing order. Prefer the least recently retired
// candidate in the same risk tier, including during simultaneous delistings.
function refreshUpcoming(market: MarketState) {
  const used = new Set(market.activeCoins.map(c => c.id))
  const recent = market.graveyard.map(g => g.coinId)
  const age = (id: string) => recent.includes(id) ? recent.indexOf(id) : Infinity
  const fast = (coin: CoinDef) => coin.lifetimeSec[1] < 60
  const due = (room: RoomState) => room.relistAt ??
    market.nowSec + room.rugAtSec - room.phaseElapsed + RUGGED_SEC +
    (room.phase === 'countdown' ? COUNTDOWN_SEC : 0)
  const rooms = Object.values(market.rooms).sort((a, b) =>
    Number(a.status === 'active') - Number(b.status === 'active') || due(a) - due(b))
  if (market.delistPolicy === 'ultra-only') {
    // Keep FIFO order even if sell pressure changes which room halts first.
    const waiting = [...new Set([...market.upcoming.map(u => u.id), ...rotating.map(c => c.id)])]
      .map(id => COIN_BY_ID[id]).filter(c => c?.delistable && !used.has(c.id))
    market.upcoming = rooms.filter(r => COIN_BY_ID[r.coinId].delistable).map((room, i) => {
      const next = waiting[i]
      if (room.status === 'delisted') room.nextCoinId = next.id
      return { ...next, replaces: room.coinId, at: due(room) }
    })
    return
  }
  market.upcoming = []
  for (const room of rooms) {
    if (room.status === 'active' && market.upcoming.length >= 2) break
    const coin = COIN_BY_ID[room.coinId]
    const next = coin.id === 'mon' ? coin : COIN_POOL
      .filter(c => c.risk === coin.risk && fast(c) === fast(coin) && !used.has(c.id))
      .sort((a, b) => age(b.id) - age(a.id))[0]
    used.add(next.id)
    if (room.status === 'delisted') room.nextCoinId = next.id
    if (market.upcoming.length < 2) market.upcoming.push({ ...next, replaces: coin.id, at: due(room) })
  }
}

function relist(market: MarketState, old: RoomState, random: () => number) {
  const coin = COIN_BY_ID[old.nextCoinId!]
  const season = (market.seasons[coin.id] ?? 0) + 1
  delete market.rooms[old.coinId]
  delete market.player.lastShillAt[old.coinId]
  delete market.player.lastShillSide[old.coinId]
  market.activeCoins = market.activeCoins.map(c => c.id === old.coinId ? coin : c)
  const room = createRoom(market, coin, season, random)
  startFlight(market, room, random)
  pushFeed(market, room, { kind: 'news', text: coin.delistable || market.delistPolicy === 'legacy' ? `${coin.name} 시즌 ${season} 상장` : `${coin.name} 거래 재개`, tone: 'gold' }, true)
  refreshUpcoming(market)
}

// Existing rooms remain intact, including any in-flight settlement and countdown.
export function upgradeListings(market: MarketState, random: () => number) {
  market.delistPolicy = 'ultra-only'
  // Preserve the pre-upgrade tail separately from the rolling 30 new settlements.
  market.archivedCount = market.graveyard.length
  const live = market.activeCoins.filter(c => c.delistable)
  const additions = rotating.filter(c => !market.rooms[c.id]).slice(0, rotatingSlots - live.length)
  market.activeCoins = [...permanent, ...live, ...additions]
  for (const coin of market.activeCoins) {
    const room = market.rooms[coin.id]
    if (room) {
      if (!coin.delistable && room.status === 'delisted') room.nextCoinId = coin.id
      continue
    }
    const season = (market.seasons[coin.id] ?? 0) + 1
    startFlight(market, createRoom(market, coin, season, random), random)
  }
  refreshUpcoming(market)
}

// Keep the two-argument simulator path reproducible for historical comparisons.
export function createMarket(nickname = '익명개미', random: () => number = Math.random,
  delistPolicy: DelistPolicy = 'legacy'): MarketState {
  const market: MarketState = {
    delistPolicy,
    activeCoins: delistPolicy === 'legacy' ? [...COINS] : [...permanent, ...rotating.slice(0, rotatingSlots)],
    seasons: {},
    upcoming: [],
    graveyard: [],
    notifications: [],
    nowSec: 0,
    rooms: {},
    player: {
      nickname: nickname.trim() || '익명개미',
      cash: INITIAL_SEED,
      positions: {},
      realizedPnl: 0,
      wins: 0,
      losses: 0,
      maxMult: 1,
      betrayals: 0,
      bankruptcies: 0,
      lastShillAt: {},
      lastShillSide: {},
      tradeLog: []
    },
    globalTicker: [],
    hanRiverQueue: 38 + Math.floor(random() * 44),
    activeEvent: null,
    nextEventAt: GLOBAL_EVENT_CYCLE_SEC,
    eventSeq: 0
  }

  market.activeCoins.forEach((coin) => {
    const room = createRoom(market, coin, 1, random)
    if (delistPolicy === 'legacy' && (coin.id === 'bald' || coin.id === 'ot')) {
      room.phaseElapsed = random() * COUNTDOWN_SEC
    } else {
      startFlight(market, room, random)
    }
    pushFeed(market, room, { kind: 'rumor', text: room.rumor, tone: 'gold' })
  })
  refreshUpcoming(market)

  market.globalTicker.push({
    id: nextId('f'),
    coinId: 'mars',
    kind: 'news',
    text: COPY.liveStartTicker(formatCompactBean(INITIAL_SEED)),
    tone: 'gold',
    at: 0
  })

  return market
}

export function countTradableCoins(market: MarketState): number {
  return market.activeCoins.filter(c => market.rooms[c.id].status === 'active').length
}

export function calcPositionValue(pos: Position, currentMult: number): number {
  return pos.stake + calcLeveragedPnl(pos.side, pos.stake, pos.entryMult, currentMult, pos.leverage)
}

export function shortRugPayout(pos: Position, lastTradingMult: number): number {
  return calcPositionValue(pos, lastTradingMult)
}

export function calcTotalEquity(market: MarketState): number {
  let total = market.player.cash
  for (const coin of market.activeCoins) {
    const pos = market.player.positions[coin.id]
    if (!pos) continue
    const room = market.rooms[coin.id]
    if (room.phase === 'rugged') continue
    total += calcPositionValue(pos, room.mult)
  }
  return Math.max(0, Math.floor(total))
}

export function playerTier(equity: number): {
  id: 'ant' | 'shiller' | 'whale' | 'chaebol'
  label: string
  icon: string
} {
  if (equity >= 50_000_000) return { id: 'chaebol', label: COPY.tierLabels.chaebol, icon: '👑' }
  if (equity >= WHALE_EQUITY) return { id: 'whale', label: COPY.tierLabels.whale, icon: '🐋' }
  if (equity >= 3_000_000) return { id: 'shiller', label: COPY.tierLabels.shiller, icon: '📢' }
  return { id: 'ant', label: COPY.tierLabels.ant, icon: '🐜' }
}

export function playerTitle(player: PlayerState, equity: number): string {
  if (player.betrayals >= 3) return COPY.titles.betrayLegend
  if (player.bankruptcies >= 3) return COPY.titles.bankruptFrequent
  if (equity >= 50_000_000) return COPY.titles.chaebol
  if (equity >= WHALE_EQUITY) return COPY.titles.whale
  if (player.maxMult >= 10) return COPY.titles.highMult
  if (player.betrayals >= 1) return COPY.titles.betraySingle
  if (player.wins >= 5 && player.losses === 0) return COPY.titles.winStreak
  if (player.bankruptcies >= 1) return COPY.titles.bankruptOnce
  return COPY.titles.challenger(formatCompactBean(INITIAL_SEED))
}

export function formatKrw(value: number): string {
  return formatBean(value)
}

export function formatCompactKrw(value: number): string {
  return formatCompactBean(value)
}

export function enterPosition(
  market: MarketState,
  coinId: string,
  side: TradeSide,
  ratio: number,
  requestedLeverage?: Leverage,
  exactStake?: number
): SimEvent | null {
  const room = market.rooms[coinId]
  const coin = COIN_BY_ID[coinId]
  if (!room || !coin || room.status !== 'active' || room.phase === 'rugged') return null

  const existing = market.player.positions[coinId]
  // Legacy four-argument callers must not silently open leveraged positions.
  const leverage = requestedLeverage ?? existing?.leverage ?? 1
  if (!isLeverage(leverage) || (existing && (existing.side !== side || existing.leverage !== leverage))) return null
  const cash = market.player.cash
  const minStake = existing ? 1 : 10_000
  let stake: number
  if (exactStake !== undefined) {
    if (!Number.isFinite(exactStake)) return null
    stake = Math.floor(exactStake)
    if (stake < minStake || stake > cash) return null
  } else {
    if (!Number.isFinite(ratio) || ratio <= 0 || cash < minStake) return null
    const clampedRatio = Math.max(0.1, Math.min(1, ratio))
    stake = clampedRatio >= 0.99 ? cash : Math.min(cash, Math.max(10_000, Math.floor(cash * clampedRatio)))
  }
  const fillPrice = coin.basePrice * room.mult
  const scaleMode = existing
    ? (side === 'long' ? fillPrice < existing.avgEntryPrice : fillPrice > existing.avgEntryPrice)
      ? '물타기'
      : '불타기'
    : null
  const addedQuantity = stake * leverage / fillPrice
  market.player.cash -= stake
  if (room.phase === 'flying') recordPrice(room, addedQuantity)
  pushMarker(room, {
    time: room.phase === 'countdown' ? 0 : room.phaseElapsed,
    price: fillPrice,
    kind: existing ? 'scale' : 'entry',
    side
  })

  const totalStake = (existing?.stake ?? 0) + stake
  const quantity = (existing?.quantity ?? 0) + addedQuantity
  const avgEntryPrice = existing ? totalStake * leverage / quantity : fillPrice
  const entryMult = existing ? avgEntryPrice / coin.basePrice : room.mult
  room.participated = true
  const liqMult = calcLiquidationPrice(side, entryMult, leverage) ?? 0
  const liquidationPrice = calcLiquidationPrice(side, avgEntryPrice, leverage)
  let stopLossPrice = existing?.stopLossPrice
  if (stopLossPrice != null && crossesLiquidation(side, stopLossPrice, liquidationPrice)) {
    stopLossPrice = null
    pushFeed(market, room, { kind: 'news', text: '청산가 변경으로 손절 예약을 해제했습니다.', tone: 'danger', isSelf: true }, false, true)
  }
  market.player.positions[coinId] = {
    leverage, liquidationPrice, inDanger: false, closestPct: 100,
    takeProfitPrice: existing?.takeProfitPrice,
    stopLossPrice,
    side,
    stake: totalStake,
    quantity,
    avgEntryPrice,
    entryMult,
    liqMult,
    enteredAt: existing?.enteredAt ?? market.nowSec
  }
  if (!existing) {
    if (side === 'long') room.riders += 1
  }

  if (side === 'long') {
    room.longPool += stake
    room.shillBoost = Math.min(1, room.shillBoost + 0.08)
  } else {
    room.shortPool += stake
    room.sellPressure = Math.min(1, room.sellPressure + 0.06)
  }

  updateRatios(room)
  const equity = calcTotalEquity(market)
  const isWhale = equity >= WHALE_EQUITY
  if (isWhale) {
    pushFeed(
      market,
      room,
      {
        kind: 'whale',
        sender: market.player.nickname,
        isSelf: true,
        text: `🐋 고래 [${market.player.nickname}] ${formatCompactBean(stake)} ${side === 'long' ? '롱' : '숏'} ${scaleMode ?? '진입'}!`,
        tone: side === 'long' ? 'up' : 'down'
      },
      true
    )
  } else {
    pushFeed(market, room, {
      kind: 'entry',
      sender: market.player.nickname,
      isSelf: true,
      text: `${market.player.nickname} · ${formatCompactBean(stake)} ${side === 'long' ? '롱' : '숏'} ${scaleMode ?? '진입'}`,
      tone: side === 'long' ? 'up' : 'down'
    })
  }

  if (existing) queueBotReaction(market, room, 'scaleIn')
  else if (stake >= 300_000) queueBotReaction(market, room, 'bigEntry')

  return { kind: 'order', coinId, value: stake }
}

export function setPositionOrders(market: MarketState, coinId: string, patch: OrderPrices):
  { ok: true } | { ok: false; error: string } {
  const room = market.rooms[coinId]
  const pos = market.player.positions[coinId]
  if (!room || room.status !== 'active') return { ok: false, error: '거래가 정지된 종목입니다.' }
  if (!pos) return { ok: false, error: '보유 중인 포지션이 없습니다.' }
  const base = COIN_BY_ID[coinId].basePrice
  const price = base * room.mult
  const long = pos.side === 'long'
  const tp = patch.takeProfitPrice === undefined ? pos.takeProfitPrice : patch.takeProfitPrice
  const sl = patch.stopLossPrice === undefined ? pos.stopLossPrice : patch.stopLossPrice
  for (const value of [tp, sl]) {
    if (value != null && (!Number.isFinite(value) || value <= 0))
      return { ok: false, error: `예약가는 0${CURRENCY_UNIT}보다 큰 숫자로 입력해 주세요.` }
  }
  if (tp != null && (long ? tp <= price : tp >= price))
    return { ok: false, error: long ? '롱 익절가는 현재가보다 높아야 합니다.' : '숏 익절가는 현재가보다 낮아야 합니다.' }
  if (sl != null && (long ? sl >= price : sl <= price))
    return { ok: false, error: long ? '롱 손절가는 현재가보다 낮아야 합니다.' : '숏 손절가는 현재가보다 높아야 합니다.' }
  if (sl != null && crossesLiquidation(pos.side, sl, pos.liquidationPrice))
    return { ok: false, error: long ? '롱 손절가는 청산가보다 높아야 합니다.' : '숏 손절가는 청산가보다 낮아야 합니다.' }
  pos.takeProfitPrice = tp
  pos.stopLossPrice = sl
  return { ok: true }
}

function checkOrders(market: MarketState, room: RoomState, delisting: boolean) {
  const pos = market.player.positions[room.coinId]
  if (!pos) return
  const { takeProfitPrice: tp, stopLossPrice: sl } = pos
  const base = COIN_BY_ID[room.coinId].basePrice
  const price = base * room.mult
  const long = pos.side === 'long'
  if (tp != null && (long ? price >= tp : price <= tp))
    return settleExit(market, room.coinId, 1, tp / base, '[익절 예약 체결]')
  if (delisting && long && sl != null) {
    room.defensePrice = sl * 0.97
    return settleExit(market, room.coinId, 1, room.defensePrice / base, '[손절 방어]')
  }
  if (sl != null && (long ? price <= sl : price >= sl))
    return settleExit(market, room.coinId, 1, sl / base, '[손절 예약 체결]')
}

export function exitPosition(
  market: MarketState,
  coinId: string,
  fraction: 0.5 | 1 = 1
): SimEvent | null {
  return settleExit(market, coinId, fraction)
}

function settleExit(market: MarketState, coinId: string, fraction: 0.5 | 1,
  fillMult = market.rooms[coinId]?.mult, tag?: string): SimEvent | null {
  const room = market.rooms[coinId]
  const coin = COIN_BY_ID[coinId]
  const pos = market.player.positions[coinId]
  if (!room || !coin || !pos || room.status !== 'active' || room.phase === 'rugged') return null

  const sellStake = fraction >= 1 ? pos.stake : Math.max(1, Math.floor(pos.stake * fraction))
  const quantity = pos.quantity * (sellStake / pos.stake)
  const partialPos: Position = { ...pos, stake: sellStake, quantity }
  const payout = calcPositionValue(partialPos, fillMult)
  const pnl = payout - sellStake
  if (room.phase === 'flying') recordPrice(room, quantity)
  pushMarker(room, {
    time: room.phase === 'countdown' ? 0 : room.phaseElapsed,
    price: fillMult * coin.basePrice,
    kind: pnl >= 0 ? 'profit' : 'loss',
    side: pos.side
  })
  room.playerPnl += pnl
  room.playerEscaped = true
  const pct = Math.round((pnl / Math.max(1, sellStake)) * 100)

  market.player.cash += payout
  market.player.realizedPnl += pnl
  if (pnl >= 0) {
    market.player.wins += 1
    market.player.maxMult = Math.max(market.player.maxMult, payout / sellStake)
  } else {
    market.player.losses += 1
  }

  if (pos.side === 'long') {
    room.longPool = Math.max(0, room.longPool - sellStake)
    room.sellPressure = Math.min(1, room.sellPressure + (fraction >= 1 ? 0.14 : 0.08))
  } else {
    room.shortPool = Math.max(0, room.shortPool - sellStake)
  }

  if (sellStake >= pos.stake) {
    delete market.player.positions[coinId]
    if (pos.side === 'long') room.riders = Math.max(0, room.riders - 1)
  } else {
    pos.stake -= sellStake
    pos.quantity = pos.stake * pos.leverage / pos.avgEntryPrice
  }

  const lastShillAt = market.player.lastShillAt[coinId] ?? -999
  const lastShillSide = market.player.lastShillSide[coinId]
  const isBetrayal = market.nowSec - lastShillAt <= BETRAYAL_WINDOW_SEC && lastShillSide === pos.side
  if (isBetrayal) {
    market.player.betrayals += 1
    market.player.lastShillAt[coinId] = -999
    pushFeed(
      market,
      room,
      {
        kind: 'betrayal',
        text: `🐍 [배신자] ${market.player.nickname}, 선동 ${(market.nowSec - lastShillAt).toFixed(1)}초 만에 런!`,
        tone: 'gold'
      },
      true
    )
  }

  updateRatios(room)
  const equity = calcTotalEquity(market)
  const isWhale = equity >= WHALE_EQUITY
  if (pos.side === 'long') {
    if (isWhale && sellStake >= 2_500_000) room.sellPressure = Math.min(1, room.sellPressure + 0.45)
    spawnParachute(room, {
      name: market.player.nickname,
      pct,
      isWhale,
      isPlayer: true,
      isBetrayer: isBetrayal,
      xNorm: 0.72,
      yMult: fillMult,
      createdAt: market.nowSec
    })
  }

  if (tag) {
    pushFeed(market, room, {
      kind: 'exit', sender: market.player.nickname, isSelf: true,
      text: `${tag} ${coin.name} · ${formatPriceBean(fillMult * coin.basePrice)} · 손익 ${formatBean(pnl)}`,
      tone: pnl >= 0 ? 'up' : 'down'
    }, false, true)
  } else if (isWhale && !isBetrayal) {
    pushFeed(
      market,
      room,
      {
        kind: 'whale',
        sender: market.player.nickname,
        isSelf: true,
        text: `🐋 고래 [${market.player.nickname}] ${formatCompactBean(payout)} ${fraction < 1 ? (pnl >= 0 ? '반익절' : '부분청산') : '전량 매도'}!`,
        tone: 'danger'
      },
      true
    )
  } else if (!isBetrayal) {
    const pctLabel = pct > 0 ? `+${pct}%` : pct < 0 ? `${pct}%` : '0%'
    const actionLabel =
      fraction < 1
        ? pct > 0
          ? '반익절'
          : '부분청산'
        : pct > 0
          ? '익절 탈출'
          : pct < 0
            ? '손절 탈출'
            : '탈출'
    pushFeed(market, room, {
      kind: 'exit',
      sender: market.player.nickname,
      isSelf: true,
      text: `${market.player.nickname} ${pctLabel} ${actionLabel}`,
      tone: pct > 0 ? 'up' : pct < 0 ? 'down' : 'neutral'
    })
  }

  market.player.tradeLog.unshift({
    id: nextId('t'),
    coinId,
    coinName: coin.name,
    side: pos.side,
    leverage: pos.leverage,
    stake: sellStake,
    payout,
    pnl,
    entryMult: pos.entryMult,
    exitMult: fillMult,
    result: pnl >= 0 ? 'win' : 'loss',
    at: market.nowSec
  })
  if (market.player.tradeLog.length > 25) market.player.tradeLog.length = 25

  if (isBetrayal) return { kind: 'betrayal', coinId, value: pnl }
  if (pnl > 0 && (pct >= 5 || pnl >= 100_000)) {
    queueBotReaction(market, room, 'profitExit', pnl >= 500_000 || pct >= 30)
  } else if (pnl < 0 && (pct <= -5 || pnl <= -100_000)) {
    queueBotReaction(market, room, 'lossExit')
  }
  if (pnl >= 500_000 || pct >= 120) return { kind: 'bigProfit', coinId, value: pnl }
  if (pnl >= 0) return { kind: 'profit', coinId, value: pnl }
  return { kind: 'loss', coinId, value: pnl }
}

export function triggerShill(
  market: MarketState,
  coinId: string,
  text: string,
  paidMegaphone = false,
  random: () => number = Math.random
): SimEvent | null {
  const room = market.rooms[coinId]
  if (!room || room.status !== 'active') return null
  const pos = market.player.positions[coinId]
  const side: TradeSide = pos?.side ?? 'long'

  if (paidMegaphone) {
    if (market.player.cash < MEGAPHONE_COST) return null
    market.player.cash -= MEGAPHONE_COST
    const newsPool = side === 'long' ? PAID_NEWS_LONG : PAID_NEWS_SHORT
    const newsText = pick(newsPool, random)
    market.player.lastShillAt[coinId] = market.nowSec
    market.player.lastShillSide[coinId] = side
    if (side === 'long') {
      room.shillBoost = Math.min(1, room.shillBoost + 0.55)
      room.sellPressure = Math.max(0, room.sellPressure - 0.18)
    } else {
      room.sellPressure = Math.min(1, room.sellPressure + 0.25)
      room.shillBoost = Math.max(-0.6, room.shillBoost - 0.45)
    }
    pushFeed(
      market,
      room,
      {
        kind: 'news',
        text: `📢 [속보] ${market.player.nickname}: ${newsText}`,
        tone: 'gold'
      },
      true
    )
    return { kind: 'paidShill', coinId }
  }

  const lastAt = market.player.lastShillAt[coinId] ?? -999
  if (market.nowSec - lastAt < SHILL_COOLDOWN_SEC) return null
  market.player.lastShillAt[coinId] = market.nowSec
  market.player.lastShillSide[coinId] = side
  if (side === 'long') {
    room.shillBoost = Math.min(1, room.shillBoost + 0.14)
  } else {
    room.sellPressure = Math.min(1, room.sellPressure + 0.08)
  }
  const tier = playerTier(calcTotalEquity(market))
  pushFeed(market, room, {
    kind: 'shill',
    sender: market.player.nickname,
    senderBadge: `${tier.icon} ${tier.label}`,
    senderSide: pos?.side,
    isSelf: true,
    text,
    tone: pos?.side === 'long' ? 'up' : pos?.side === 'short' ? 'down' : 'neutral'
  })
  return { kind: 'shill', coinId }
}

function finishSeason(market: MarketState, room: RoomState, survivalSec: number, trapped: Trapped[], lastTradingPrice: number) {
  const coin = COIN_BY_ID[room.coinId]
  const peakPrice = room.peakMult * coin.basePrice
  const exits = room.exits.filter(e => e.pnl > 0)
  if (room.playerPnl > 0 && room.playerEscaped) {
    exits.push({ name: market.player.nickname, pnl: room.playerPnl, isPlayer: true })
  }
  const summary: Delisting = {
    coinId: coin.id, ticker: coin.ticker, name: coin.name, season: room.roundNum,
    survivalSec, peakPrice, lastTradingPrice, delistedAt: market.nowSec,
    topExits: exits.sort((a, b) => b.pnl - a.pnl).slice(0, 3),
    mostTrapped: trapped.sort((a, b) => b.entryPrice - a.entryPrice || b.loss - a.loss)[0] ?? null,
    receipt: room.participated ? {
      pnl: room.playerPnl, survivalSec, peakPrice,
      drawdownPct: (1 - room.mult / room.peakMult) * 100,
      defensePrice: room.defensePrice,
      label: room.defensePrice != null ? '손절 방어' : '시즌 결산'
    } : null
  }
  room.settlement = summary
  market.graveyard.unshift(summary)
  if (market.graveyard.length > 30 + (market.archivedCount ?? 0)) market.graveyard.splice(30, 1)
  refreshUpcoming(market)
}

function triggerRugpull(market: MarketState, room: RoomState, random: () => number): SimEvent {
  const coin = COIN_BY_ID[room.coinId]
  const peak = room.peakMult
  const survivalSec = room.phaseElapsed
  const lastTradingMult = room.mult
  room.activeWave = null
  room.status = 'delisted'
  room.delistedAt = market.nowSec
  room.relistAt = market.nowSec + RUGGED_SEC
  room.phase = 'rugged'
  room.mult = 0.01
  recordPrice(room)
  room.phaseElapsed = 0
  room.lastTickDir = -1
  room.rugReason = pick(coin.rugReasons, random)
  room.history.push(0.01)
  if (room.history.length > 90) room.history.shift()
  room.sparkline.push(0.01)
  if (room.sparkline.length > 28) room.sparkline.shift()

  const trapped: Trapped[] = room.botPositions.filter(b => !b.exited && b.side === 'long')
    .map(b => ({ name: b.bot.name, entryPrice: b.entryMult * coin.basePrice, loss: b.stake }))
  const survivors = trapped.length
  market.hanRiverQueue += Math.max(1, Math.min(8, survivors))

  pushFeed(
    market,
    room,
    {
      kind: 'rug', fullWidth: true,
      text: `⚠️ 상장폐지! ${room.rugReason} (최고가 ${formatPriceBean(coin.basePrice * peak)} → 0${CURRENCY_UNIT})`,
      tone: 'danger'
    },
    true, true
  )

  const pos = market.player.positions[room.coinId]
  if (pos) {
    if (pos.side === 'long') {
      trapped.push({ name: market.player.nickname, entryPrice: pos.avgEntryPrice, loss: pos.stake })
      room.playerPnl -= pos.stake
      market.player.realizedPnl -= pos.stake
      market.player.losses += 1
      market.hanRiverQueue += 1
      queueBotReaction(market, room, 'delistTrapped')
      market.player.tradeLog.unshift({
        id: nextId('t'),
        coinId: room.coinId,
        coinName: coin.name,
        side: 'long',
        leverage: pos.leverage,
        stake: pos.stake,
        payout: 0,
        pnl: -pos.stake,
        entryMult: pos.entryMult,
        exitMult: 0.01,
        result: 'rug',
        at: market.nowSec
      })
    } else {
      const payout = shortRugPayout(pos, lastTradingMult)
      const pnl = payout - pos.stake
      room.playerPnl += pnl
      market.player.cash += payout
      market.player.realizedPnl += pnl
      if (pnl > 0) market.player.wins += 1
      else if (pnl < 0) market.player.losses += 1
      market.player.maxMult = Math.max(market.player.maxMult, payout / pos.stake)
      pushMarker(room, { time: survivalSec, price: lastTradingMult * coin.basePrice,
        kind: pnl >= 0 ? 'profit' : 'loss', side: 'short' })
      market.player.tradeLog.unshift({
        frozenAtHalt: true,
        leverage: pos.leverage,
        id: nextId('t'),
        coinId: room.coinId,
        coinName: coin.name,
        side: 'short',
        stake: pos.stake,
        payout,
        pnl,
        entryMult: pos.entryMult,
        exitMult: lastTradingMult,
        result: pnl >= 0 ? 'win' : 'loss',
        at: market.nowSec
      })
      pushFeed(
        market,
        room,
        {
          kind: 'exit',
          sender: market.player.nickname,
          isSelf: true,
          text: `[거래정지] 숏 최종 거래가 ${formatPriceBean(lastTradingMult * coin.basePrice)} · 손익 ${formatBean(pnl)}`,
          tone: pnl > 0 ? 'up' : pnl < 0 ? 'down' : 'neutral'
        },
        true
      )
    }
    if (market.player.tradeLog.length > 25) market.player.tradeLog.length = 25
    delete market.player.positions[room.coinId]
  }

  market.player.cash = Math.max(0, market.player.cash)
  room.longPool = room.shortPool = room.riders = 0
  updateRatios(room)
  finishSeason(market, room, survivalSec, trapped, lastTradingMult * coin.basePrice)
  return { kind: 'rug', coinId: room.coinId, value: peak }
}

function reportLiquidation(market: MarketState, room: RoomState, events: SimEvent[],
  pos: Position | BotPosition, name: string, isPlayer: boolean) {
  const price = room.mult * COIN_BY_ID[room.coinId].basePrice
  const item: Liquidation = {
    id: nextId('liq'), name, isPlayer, side: pos.side, leverage: pos.leverage,
    price, stake: pos.stake, at: market.nowSec
  }
  room.liquidations.unshift(item)
  if (room.liquidations.length > 24) room.liquidations.pop()
  const side = pos.side === 'long' ? '롱' : '숏'
  pushFeed(market, room, { kind: 'squeeze', tone: 'danger', isSelf: isPlayer,
    text: `💥 ${name} ${pos.leverage}배 ${side} 강제 청산!` }, isPlayer, isPlayer)
  events.push({ kind: isPlayer ? 'liquidation' : 'botLiquidation', coinId: room.coinId,
    value: -pos.stake, liquidation: item })
}

function checkDanger(market: MarketState, room: RoomState, pos: Position, events: SimEvent[]) {
  if (!pos.liqMult) return
  const distance = Math.abs(room.mult - pos.liqMult) / room.mult * 100
  if (distance <= 2 && !pos.inDanger) {
    pos.inDanger = true
    pos.closestPct = distance
    events.push({ kind: 'nearLiquidation', coinId: room.coinId, value: distance })
  } else if (pos.inDanger) {
    pos.closestPct = Math.min(pos.closestPct, distance)
    if (distance >= 3) {
      pos.inDanger = false
      events.push({ kind: 'nearMiss', coinId: room.coinId, value: pos.closestPct })
      const bot = room.botPositions.find(b => !b.exited && market.nowSec - b.shilledAt >= BOT_CHAT_COOLDOWN_SEC)
      if (bot) tryPushBotChat(market, room, bot,
        [`@${market.player.nickname} 청산까지 ${pos.closestPct.toFixed(1)}% 남기고 살아났네요!`],
        bot.side === 'long' ? 'up' : 'down', () => 0)
    }
  }
}

export type MarketStepInput = {
  extraDrift?: number
  volMult?: number
  logShock?: number
  extraVolume?: number
  combinedShortRatio?: number
}

// Give the wave selector a temporary view without changing the bot pools.
function startWave(room: RoomState, coin: MarketState['activeCoins'][number], now: number,
  random: () => number, shortRatioOverride?: number) {
  if (shortRatioOverride === undefined) return startBaseWave(room, coin, now, random)
  const view = { ...room, shortRatio: shortRatioOverride }
  const wave = startBaseWave(view, coin, now, random)
  room.activeWave = wave
  room.nextWaveSec = view.nextWaveSec
  return wave
}

// Leave the central 0.25–4x range untouched. Outside it, decay only the excess
// log distance at 2%/s, with hard bounds as a final guard against extreme shocks.
function permanentMultiplier(previous: number, logReturn: number, dt: number) {
  const prior = Number.isFinite(previous) && previous > 0 ? previous : 1
  const excess = prior > 4 ? Math.log(prior / 4) : prior < 0.25 ? Math.log(prior / 0.25) : 0
  const next = prior * Math.exp(logReturn - 0.02 * excess * dt)
  return Math.min(10, Math.max(0.1, Number.isNaN(next) ? prior : next))
}

export function stepMarket(
  market: MarketState,
  dtSec: number,
  random: () => number = Math.random,
  dynamics?: MarketStepInput | ((room: RoomState) => MarketStepInput | undefined)
): SimEvent[] {
  const dt = Math.max(0, Math.min(0.1, dtSec))
  if (dt <= 0) return []
  market.nowSec += dt
  if (market.activeEvent && market.nowSec + 1e-9 >= market.activeEvent.endsAt) {
    market.activeEvent = null
  }
  if (!market.activeEvent && market.nowSec + 1e-9 >= market.nextEventAt) {
    const tpl = COPY.globalEvents[market.eventSeq % COPY.globalEvents.length]
    market.eventSeq += 1
    market.activeEvent = {
      ...tpl,
      startedAt: market.nowSec,
      endsAt: market.nowSec + GLOBAL_EVENT_DURATION_SEC
    }
    market.nextEventAt = market.nowSec + GLOBAL_EVENT_CYCLE_SEC
    market.globalTicker.unshift({
      id: nextId('f'),
      coinId: market.activeCoins[0]?.id ?? 'mon',
      kind: 'news',
      text: `⚡ [돌발 이벤트] ${tpl.title} · ${tpl.effectLabel}`,
      tone: 'gold',
      at: market.nowSec
    })
    if (market.globalTicker.length > 18) market.globalTicker.length = 18
  }
  const events: SimEvent[] = []

  for (const coin of market.activeCoins) {
    const room = market.rooms[coin.id]
    room.phaseElapsed += dt
    room.parachutes = room.parachutes.filter(p => market.nowSec - p.createdAt < 2.6)

    if (room.phase === 'countdown') {
      if (room.phaseElapsed >= COUNTDOWN_SEC) {
        startFlight(market, room, random)
      }
      continue
    }

    if (room.phase === 'rugged') {
      flushPendingReactions(market, room)
      if (room.relistAt != null && market.nowSec + 1e-9 >= room.relistAt) {
        relist(market, room, random)
      }
      continue
    }

    // Flying phase
    flushPendingReactions(market, room)
    room.prevMult = room.mult
    room.shillBoost *= Math.max(0, 1 - dt * 0.16)
    room.sellPressure = Math.max(0, room.sellPressure - dt * 0.05)

    // Hold a directional bias for several seconds, with independent tick noise.
    if (room.phaseElapsed >= room.trendUntilSec) {
      room.trend = (random() - 0.46) * coin.volatility
      room.trendUntilSec = room.phaseElapsed + 5 + random() * 12
    }
    const evMatch =
      market.activeEvent &&
      (market.activeEvent.theme === 'all' || market.activeEvent.theme === coin.theme)
        ? market.activeEvent
        : null
    const eventDrift = evMatch ? evMatch.driftBias : 0
    const eventVolMult = evMatch ? evMatch.volMult : 1
    const input = typeof dynamics === 'function' ? dynamics(room) : dynamics
    const drift = room.trend + room.shillBoost * 0.006 - room.sellPressure * 0.025 + eventDrift
    const noise = (random() * 2 - 1) * coin.volatility * eventVolMult * Math.sqrt(3 * dt)
    updateRatios(room)
    if (!room.activeWave && room.phaseElapsed >= room.nextWaveSec) {
      const wave = startWave(room, coin, market.nowSec, random, input?.combinedShortRatio)
      const up = wave.kind === 'shortSqueeze'
      pushFeed(market, room, { kind: 'squeeze', tone: up ? 'up' : 'down',
        text: up ? '⚡ 숏 스퀴즈 · 매수세 급증' : '⚡ 롱 투매 · 매도세 급증' })
      events.push({ kind: wave.kind, coinId: coin.id })
    }
    const impulse = waveLogReturn(room, market.nowSec, dt, random)
    const logReturn = input
      ? (drift + (input.extraDrift ?? 0)) * dt + noise * (input.volMult ?? 1) + impulse + (input.logShock ?? 0)
      : drift * dt + noise + impulse
    const protectedAsset = market.delistPolicy === 'ultra-only' && !coin.delistable
    room.mult = protectedAsset
      ? permanentMultiplier(room.prevMult, logReturn, dt)
      : Math.max(0.05, room.prevMult * Math.exp(logReturn))
    room.peakMult = Math.max(room.peakMult, room.mult)

    // Sample chart history at smooth pace
    if (Math.floor(room.phaseElapsed * 10) !== Math.floor((room.phaseElapsed - dt) * 10)) {
      room.history.push(room.mult)
      if (room.history.length > 90) room.history.shift()
      room.sparkline.push(room.mult)
      if (room.sparkline.length > 28) room.sparkline.shift()
    }

    // Milestones
    for (const m of [2, 5, 10, 20, 50]) {
      if (room.mult >= m && room.milestoneHit < m) {
        room.milestoneHit = m
        events.push({ kind: 'milestone', coinId: coin.id, value: m })
        if (m >= 5) {
          pushFeed(market, room, { kind: 'news', text: `🔥 기준가 대비 +${(m - 1) * 100}% 돌파! 과열 주의`, tone: 'gold' }, m >= 10)
        }
      }
    }

    room.lastTickDir = room.mult > room.prevMult ? 1 : room.mult < room.prevMult ? -1 : 0
    // Simulated background turnover plus explicit fills in this tick.
    const price = coin.basePrice * room.mult
    let volume = (room.longPool + room.shortPool) * (0.005 + 0.02 * room.sellPressure) * dt / price
    if (input?.extraVolume) volume += input.extraVolume

    // AI bots shill and bail with parachutes
    for (const bp of room.botPositions) {
      if (bp.exited) continue
      if (crossesLiquidation(bp.side, room.mult, bp.liqMult)) {
        bp.exited = true
        if (bp.side === 'long') {
          room.longPool = Math.max(0, room.longPool - bp.stake)
          room.riders = Math.max(0, room.riders - 1)
        } else {
          room.shortPool = Math.max(0, room.shortPool - bp.stake)
        }
        volume += bp.stake * bp.leverage / (coin.basePrice * bp.entryMult)
        reportLiquidation(market, room, events, bp, bp.bot.name, false)
        continue
      }
      if (bp.side === 'long') {
        if (bp.bot.style === 'shiller' && bp.shilledAt < 0 && room.mult >= 1.10 && random() < dt * 0.65) {
          tryPushBotChat(market, room, bp, BOT_LONG_CHATS, 'up', random)
        }
        const effectiveTarget = bp.targetMult * (1 + room.shillBoost * 0.25)
        const panicExit = room.sellPressure > 0.35 && random() < dt * room.sellPressure * 1.4
        if (room.mult >= effectiveTarget || panicExit) {
          bp.exited = true
          room.exits.push({ name: bp.bot.name, isPlayer: false,
            pnl: calcLeveragedPnl(bp.side, bp.stake, bp.entryMult, room.mult, bp.leverage) })
          volume += bp.stake * bp.leverage / (coin.basePrice * bp.entryMult)
          const pct = Math.round((room.mult / bp.entryMult - 1) * bp.leverage * 100)
          room.longPool = Math.max(0, room.longPool - bp.stake)
          room.riders = Math.max(0, room.riders - 1)
          room.sellPressure = Math.min(1, room.sellPressure + (bp.bot.isWhale ? 0.48 : 0.055))
          const isBetrayer = bp.shilledAt > 0 && market.nowSec - bp.shilledAt <= BETRAYAL_WINDOW_SEC
          spawnParachute(room, {
            name: bp.bot.name,
            pct,
            isWhale: bp.bot.isWhale,
            isPlayer: false,
            isBetrayer,
            xNorm: 0.45 + random() * 0.38,
            yMult: room.mult,
            createdAt: market.nowSec
          })
          if (isBetrayer) {
            pushFeed(market, room, { kind: 'betrayal', text: `🐍 ${bp.bot.name}, 선동 직후 +${pct}% 런!`, tone: 'gold' })
          } else if (bp.bot.isWhale) {
            pushFeed(market, room, { kind: 'whale', text: `🐋 ${bp.bot.name} ${formatCompactBean(bp.stake)} 익절 탈출!`, tone: 'danger' }, true)
          } else {
            const latestExit = room.feed.find(f => f.kind === 'exit')
            if (!latestExit || market.nowSec - latestExit.at >= 4.0) {
              const botExitText =
                pct > 0
                  ? `${bp.bot.name} +${pct}% 익절`
                  : pct < 0
                    ? `${bp.bot.name} ${pct}% 손절`
                    : `${bp.bot.name} 0% 탈출`
              pushFeed(market, room, {
                kind: 'exit',
                sender: bp.bot.name,
                text: botExitText,
                tone: pct > 0 ? 'up' : pct < 0 ? 'down' : 'neutral'
              })
            }
          }
        }
      } else if (bp.bot.style === 'shorter' && random() < dt * 0.14) {
        tryPushBotChat(market, room, bp, BOT_SHORT_CHATS, 'down', random)
      }
    }

    const pressureHazard = !protectedAsset && room.sellPressure > 0.35 && random() < dt * (room.sellPressure - 0.35) * 0.35
    const delisting = !protectedAsset && (room.phaseElapsed >= room.rugAtSec || pressureHazard)
    const fill = checkOrders(market, room, delisting)
    if (fill) events.push(fill)

    // Resting orders inside the boundary take priority on gap ticks.
    const playerPos = market.player.positions[coin.id]
    if (playerPos && playerPos.liqMult && crossesLiquidation(playerPos.side, room.mult, playerPos.liqMult)) {
      if (playerPos.side === 'long') {
        room.longPool = Math.max(0, room.longPool - playerPos.stake)
        room.riders = Math.max(0, room.riders - 1)
      } else {
        room.shortPool = Math.max(0, room.shortPool - playerPos.stake)
      }
      volume += playerPos.quantity
      room.playerPnl -= playerPos.stake
      market.player.realizedPnl -= playerPos.stake
      market.player.losses += 1
      market.player.tradeLog.unshift({
        id: nextId('t'),
        coinId: coin.id,
        coinName: coin.name,
        side: playerPos.side,
        leverage: playerPos.leverage,
        stake: playerPos.stake,
        payout: 0,
        pnl: -playerPos.stake,
        entryMult: playerPos.entryMult,
        exitMult: room.mult,
        result: 'liq',
        at: market.nowSec
      })
      if (market.player.tradeLog.length > 25) market.player.tradeLog.length = 25
      pushMarker(room, {
        time: room.phaseElapsed,
        price: room.mult * coin.basePrice,
        kind: 'loss',
        side: playerPos.side
      })
      delete market.player.positions[coin.id]
      reportLiquidation(market, room, events, playerPos, market.player.nickname, true)
    } else if (playerPos && !delisting) {
      checkDanger(market, room, playerPos, events)
    }
    updateRatios(room)

    recordPrice(room, volume)
    if (delisting) {
      events.push(triggerRugpull(market, room, random))
    }
  }

  return events
}

export function isBankrupt(market: MarketState): boolean {
  return calcTotalEquity(market) < 10_000 && !Object.values(market.player.positions).some(Boolean)
}

export function completeRescue(market: MarketState, taps: number): number {
  const safeTaps = Math.max(0, Math.floor(taps))
  const reward =
    safeTaps >= RESCUE_BONUS_TAPS
      ? RESCUE_BONUS_REWARD
      : safeTaps >= RESCUE_TARGET_TAPS
        ? RESCUE_BASE_REWARD
        : Math.max(200_000, safeTaps * 30_000)
  market.player.cash += reward
  market.player.bankruptcies += 1
  market.hanRiverQueue = Math.max(12, market.hanRiverQueue - 1)
  return reward
}
