import { COIN_BY_ID } from '../src/coins.ts'
import type { Candle, FeedItem, MarketStepInput, RoomState } from '../src/engine.ts'
import type { PublicAlert, PublicSide, TradeReceiptDto } from './contract.ts'

export const defaults = {
  combinedCrowding: true, whaleImpact: true, supportResistance: true,
  volumeBreakout: true, meanReversion: true, alerts: true, calibratedBands: true
}
export type Flow = { user: string; receipt: TradeReceiptDto; quantity: number; feedId: string }
export type AlertItem = FeedItem & { alert: PublicAlert }
type FlowTotal = { net: number; forced: number }
type Window = { at: number; amount: number }
const MIN_ALERT = 5_000_000
const STEPS = 20
const clamp = (x: number, limit: number) => Math.max(-limit, Math.min(limit, x))

// The final candle is still forming. Never use its high, low, close or turnover.
export function levels(candles: Candle[]) {
  if (candles.length < 10) return
  const bars = candles.slice(-25, -1)
  const last = bars.pop()!
  // Use the eight completed bars preceding the signal, excluding the signal itself.
  let top = -Infinity, bottom = Infinity
  let ema = bars[0].close
  let sumSquares = 0, turnover = 0
  const pivots: number[] = []
  for (let i = 0; i < bars.length; i++) {
    const b = bars[i]
    if (i >= bars.length - 8) {
      top = Math.max(top, b.high)
      bottom = Math.min(bottom, b.low)
    }
    const prev = bars[i - 1], next = bars[i + 1]
    if (prev && next) {
      if (b.high > prev.high && b.high >= next.high) pivots.push(b.high)
      if (b.low < prev.low && b.low <= next.low) pivots.push(b.low)
    }
    turnover += b.volume
    sumSquares += Math.log(b.close / b.open) ** 2
    ema += 0.2 * (b.close - ema)
  }
  ema += 0.2 * (last.close - ema)
  const sigma = Math.max(0.003, Math.sqrt(sumSquares / bars.length))
  const relativeVolume = last.volume / Math.max(1, turnover / bars.length)
  return { time: last.time, ema, sigma, pivots, relativeVolume, open: last.open, close: last.close, top, bottom }
}

export function technicalDrift(price: number, indicators: NonNullable<ReturnType<typeof levels>>,
  flags = defaults, calibrated = flags.calibratedBands) {
  const { ema, sigma, pivots, relativeVolume, open, close, top, bottom } = indicators
  const heavy = flags.volumeBreakout && relativeVolume >= 1.5
  const direction = close > top && open <= top ? 1 : close < bottom && open >= bottom ? -1 : 0
  const breakout = calibrated && heavy && direction !== 0
  let drift = 0
  if (flags.supportResistance) {
    const spacing = 10 ** Math.floor(Math.log10(price * 0.02))
    let nearest = Math.round(price / spacing) * spacing
    for (const p of pivots) if (Math.abs(p - price) < Math.abs(nearest - price)) nearest = p
    const distance = (price - nearest) / price
    const range = calibrated ? Math.min(0.018, Math.max(0.004, sigma * 0.65)) : Math.min(0.012, sigma * 0.5)
    const proximity = Math.max(0, 1 - Math.abs(distance) / range)
    const approaching = (close - open) * (nearest - open) > 0
    const strength = calibrated ? Math.min(0.001, sigma * 0.1) : Math.min(0.0014, sigma * 0.12)
    drift += Math.sign(distance) * proximity * strength * (heavy && approaching ? 0.2 : 1)
    if (breakout) {
      drift += direction * Math.min(0.0013, sigma * 0.06)
    } else if (calibrated && close <= top && close >= bottom) {
      // The range edge stops resisting as soon as price crosses it.
      const edge = top - close < close - bottom ? top : bottom
      const gap = (close - edge) / close
      const weight = Math.max(0, 1 - Math.abs(gap) / range)
      if ((price - edge) * gap > 0) {
        drift += Math.sign(gap) * weight * Math.min(0.0022, sigma * 0.18) * (heavy ? 0.2 : 1)
      }
    }
  }
  if (flags.meanReversion) {
    const z = Math.log(price / ema) / sigma
    const excess = Math.max(0, Math.abs(z) - (calibrated ? 1.9 : 2))
    const pull = Math.min(0.0018, excess * (calibrated ? 0.0009 : 0.00045))
    drift -= Math.sign(z) * pull * (breakout && direction * z > 0 ? 0.25 : 1)
  }
  return clamp(drift, 0.0025)
}

function state(season: number) {
  return {
    season, indicators: undefined as ReturnType<typeof levels>, cleanupAt: 0,
    orders: new Map<string, FlowTotal>(), volume: 0, pulse: 0, decay: 0, remaining: 0,
    users: new Map<string, Window>(), roomBudget: { at: 0, amount: 0 },
    cooldowns: new Map<string, number>(), issued: [] as number[],
    liquidations: new Map<PublicSide, number[]>(), pending: [] as AlertItem[]
  }
}
type State = ReturnType<typeof state>
export type DynamicsSnapshot = { rooms: Map<string, State>; cursor: string | null }

// A token bucket limits gross pressure even across consecutive alarm ticks.
function spend(bucket: Window, time: number, requested: number, cap: number) {
  bucket.amount = Math.max(0, bucket.amount - Math.max(0, time - bucket.at) * cap / 20)
  bucket.at = time
  const used = clamp(requested, cap - bucket.amount)
  bucket.amount += Math.abs(used)
  return used
}

function preparePulse(s: State, room: RoomState, time: number) {
  const liquidity = Math.max(10_000_000, room.longPool + room.shortPool)
  let total = 0, gross = 0, net = 0, forced = 0
  for (const [user, flow] of s.orders) {
    if (!flow.net) continue
    const bucket = s.users.get(user) ?? { at: time, amount: 0 }
    const share = clamp(flow.forced / flow.net, 1)
    const raw = Math.tanh(flow.net / liquidity) * 0.009 * (1 + Math.max(0, share))
    const impact = spend(bucket, time, raw, 0.012)
    s.users.set(user, bucket)
    total += impact
    net += flow.net
    gross += Math.abs(flow.net)
    forced += impact * Math.max(0, share)
  }
  s.orders.clear()
  const strength = total ? Math.max(0, clamp(forced / total, 1)) : 0
  // Offset equal notional even when the two sides split their orders differently.
  const balanced = net * total > 0 ? total * Math.abs(net) / gross : 0
  const shock = spend(s.roomBudget, time, clamp(balanced, 0.015), 0.03)
  s.decay = 0.91 - 0.12 * strength
  s.pulse = shock * (1 - s.decay) / (1 - s.decay ** STEPS)
  s.remaining = STEPS
}

function makeAlert(s: State, flow: Flow, now: number, crowded: boolean): AlertItem | undefined {
  const { receipt: r, user } = flow
  if (!r.coinId || !r.side || !r.leverage) return
  const size = r.marginBeans * r.leverage
  if (size < MIN_ALERT) return
  const forced = r.type === 'liquidation'
  const opening = r.type === 'open' || r.type === 'add'
  const key = user + ':' + r.side + (forced ? ':forced' : '')
  if ((s.cooldowns.get(key) ?? -Infinity) + 20 > now) return
  s.cooldowns.set(key, now)
  const direction = r.side === 'long' ? '롱' : '숏'
  const alert: PublicAlert = { source: 'anonymousTrader', side: r.side,
    action: forced ? 'liquidation' : opening ? 'large_entry' : 'large_exit' }
  if (forced) {
    const times = (s.liquidations.get(r.side) ?? []).filter(at => now - at < 12)
    times.push(now)
    s.liquidations.set(r.side, times)
    if (times.length === 2) return
    if (times.length >= 3) {
      alert.action = 'cascade'
      alert.count = times.length
      times.length = 0
    }
  }
  s.issued = s.issued.filter(at => now - at < 12)
  if (s.issued.length >= (alert.action === 'cascade' ? 4 : 3)) return
  s.issued.push(now)
  let text: string
  if (alert.action === 'cascade') {
    text = '연쇄 청산 · ' + (r.side === 'short' ? '숏 스퀴즈' : '롱 투매') + ' · ' + alert.count + '건'
  } else {
    alert.sizeTier = crowded
      ? size >= 20_000_000 ? '2,000만+' : size >= 10_000_000 ? '1,000만+' : '500만+'
      : size >= 20_000_000 ? '초대형' : '대형'
    if (crowded) alert.leverage = r.leverage
    const label = forced ? '강제 청산' : opening ? '고래 진입' : '대형 정리'
    const detail = opening || forced ? '' : r.type === 'half_close' ? ' 일부' : ' 전량'
    text = label + ' · ' + (crowded ? r.leverage + '배 ' : '') + direction + detail + ' · ' + alert.sizeTier
  }
  return { id: flow.feedId, coinId: r.coinId, kind: forced ? 'squeeze' : 'whale',
    tone: forced ? 'danger' : 'gold', at: now, text, alert }
}

export class MarketDynamics {
  readonly flags: typeof defaults
  snapshot: DynamicsSnapshot = { rooms: new Map(), cursor: null }
  private seen = new Set<string>()

  constructor(flags: Partial<typeof defaults> = {}) {
    this.flags = { ...defaults, ...flags }
  }

  restore(saved?: DynamicsSnapshot) {
    this.snapshot = saved ?? { rooms: new Map(), cursor: null }
    this.seen.clear()
  }

  reset(coinId: string) { this.snapshot.rooms.delete(coinId) }

  private room(room: RoomState) {
    let s = this.snapshot.rooms.get(room.coinId)
    if (!s || s.season !== room.roundNum) {
      s = state(room.roundNum)
      this.snapshot.rooms.set(room.coinId, s)
    }
    return s
  }

  // The ledger cursor is checkpointed atomically with prices, buffers and feed.
  commit(flow: Flow, room: RoomState | undefined, time: number, crowded: boolean) {
    const r = flow.receipt
    if (this.seen.has(r.id) || this.snapshot.cursor === r.id) return
    this.seen.add(r.id)
    if (this.seen.size > 4096) this.seen.delete(this.seen.values().next().value!)
    this.snapshot.cursor = r.id
    if (!room || r.coinId !== room.coinId || room.status !== 'active' || r.season !== room.roundNum ||
        !r.side || !r.leverage || r.type.startsWith('delist_') || r.type === 'rescue') return
    const s = this.room(room)
    if (this.flags.whaleImpact) {
      const opening = r.type === 'open' || r.type === 'add'
      const signed = (opening === (r.side === 'long') ? 1 : -1) * r.marginBeans * r.leverage
      const total = s.orders.get(flow.user) ?? { net: 0, forced: 0 }
      total.net += signed
      if (r.type === 'liquidation') total.forced += signed
      s.orders.set(flow.user, total)
      s.volume += flow.quantity
    }
    const alert = this.flags.alerts && makeAlert(s, flow, time, crowded)
    if (alert) {
      room.feed.unshift(alert)
      if (room.feed.length > 24) room.feed.length = 24
      s.pending.push(alert)
    }
  }

  drain(room: RoomState) {
    return this.room(room).pending.splice(0)
  }

  get pending() {
    for (const s of this.snapshot.rooms.values()) {
      if (s.pending.length || s.orders.size || s.remaining) return true
    }
    return false
  }

  step(room: RoomState, time: number, shortRatio?: number): MarketStepInput {
    const s = this.room(room)
    const input: MarketStepInput = {}
    if (this.flags.combinedCrowding) input.combinedShortRatio = shortRatio
    if (time >= s.cleanupAt) {
      s.cleanupAt = time + 2
      for (const [id, bucket] of s.users) if (time - bucket.at >= 20) s.users.delete(id)
      for (const [id, at] of s.cooldowns) if (time - at >= 20) s.cooldowns.delete(id)
    }
    if (this.flags.supportResistance || this.flags.meanReversion) {
      if (room.candles.at(-2)?.time !== s.indicators?.time || (s.indicators && s.indicators.top === undefined)) {
        s.indicators = levels(room.candles)
      }
      if (s.indicators) {
        const coin = COIN_BY_ID[room.coinId]
        // Higher-risk tiers did not reproduce both gains on independent seeds.
        const calibrated = this.flags.calibratedBands && coin.risk !== 'high' && coin.lifetimeSec[1] >= 60
        input.extraDrift = technicalDrift(coin.basePrice * room.mult, s.indicators, this.flags, calibrated)
      }
    }
    if (this.flags.whaleImpact) {
      if (s.orders.size) preparePulse(s, room, time)
      if (s.remaining > 0) {
        input.logShock = s.pulse
        s.pulse *= s.decay
        s.remaining--
        input.extraVolume = s.volume
        s.volume = 0
      }
    }
    return input
  }
}
