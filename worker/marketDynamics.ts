import { COIN_BY_ID } from '../src/coins.ts'
import { applyBreakingEventBalance } from './breakingEvents.ts'
import { applyPeakEvent, type ActivePeak } from './peakEvents.ts'
import type { ActiveGlobalEvent, Candle, FeedItem, MarketStepInput, RoomState } from '../src/engine.ts'
import type { PublicAlert, PublicSide, TradeReceiptDto } from './contract.ts'

export const defaults = {
  combinedCrowding: true, whaleImpact: true, supportResistance: true,
  volumeBreakout: true, meanReversion: true, alerts: true, calibratedBands: true,
  regime: true, breakoutRetest: true, volMult: true, peakEvents: true, breakingBalance: true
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

type Signal = NonNullable<ReturnType<typeof levels>>
function crossing({ close, open, top, bottom }: Signal) {
  return close > top && open <= top ? 1 : close < bottom && open >= bottom ? -1 : 0
}

export function technicalDrift(price: number, indicators: Signal,
  flags = defaults, calibrated = flags.calibratedBands, cap = 0.0025) {
  const { ema, sigma, pivots, relativeVolume, open, close, top, bottom } = indicators
  const heavy = flags.volumeBreakout && relativeVolume >= 1.5
  const direction = crossing(indicators)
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
  return clamp(drift, cap)
}

type Regime = 'range' | 'uptrend' | 'downtrend'
const driftCaps = { low: 0.0035, mid: 0.0039, high: 0.0042 }
type Retest = {
  level: number; direction: 1 | -1; sigma: number; expires: number
  advanced: boolean; bouncedAt?: number
}
type Pattern = {
  bar: number; regime: Regime; until: number; ignition: number
  quiet: boolean; retest?: Retest
}

// The phase clock uses completed bars only. Stagger transitions across symbols.
function transition(p: Pattern, signal: Signal, room: RoomState, now: number) {
  const coin = COIN_BY_ID[room.coinId]
  const high = coin.risk === 'high'
  let hash = 0
  for (const ch of coin.id) hash = Math.imul(hash, 31) + ch.charCodeAt(0)
  const { close, ema, sigma, top, bottom } = signal
  const momentum = clamp(Math.log(close / Math.sqrt(top * bottom)) / (2 * sigma), 1)
  const z = Math.log(close / ema) / sigma
  const fatigue = Math.sign(z) * Math.max(0, Math.abs(z) - 1.9)
  const bias = Math.sin(hash + signal.time * 0.17)
  const score = momentum - 0.65 * fatigue + 0.65 * bias - 0.45 * Math.log(close / coin.basePrice)
  const next = score > 0 ? 'uptrend' : 'downtrend'
  p.regime = p.regime === next || (p.regime !== 'range' && Math.abs(score) < 0.5) ? 'range' : next
  const duration = high ? 36 + 28 * Math.abs(bias) : 70 + 40 * Math.abs(bias)
  p.until = now + 2 * Math.floor(duration / 2)
  if (p.regime !== 'range') p.ignition = now
}

function updatePattern(p: Pattern, room: RoomState, signal: Signal, flags: typeof defaults, now: number) {
  p.bar = signal.time
  const { top, bottom, sigma, close, relativeVolume } = signal
  if (flags.regime && now >= p.until) transition(p, signal, room, now)
  const direction = flags.volumeBreakout && relativeVolume >= 1.5 ? crossing(signal) : 0
  if (flags.volMult) {
    if (direction) p.ignition = now
    let sum = 0
    for (let i = 2; i <= 5; i++) {
      const b = room.candles.at(-i)!
      sum += Math.log(b.close / b.open) ** 2
    }
    p.quiet = Math.sqrt(sum / 4) < 0.65 * sigma
  }
  if (!flags.breakoutRetest || COIN_BY_ID[room.coinId].risk === 'high') return
  if (direction) {
    p.retest = { direction, level: direction > 0 ? top : bottom, sigma, expires: now + 48, advanced: false }
  }
  const r = p.retest
  if (!r || r.bouncedAt !== undefined) return
  const gap = r.direction * Math.log(close / r.level) / r.sigma
  if (gap >= 0.8) r.advanced = true
  else if (r.advanced && Math.abs(gap) <= 0.45) r.bouncedAt = now
}

function patternInput(p: Pattern, room: RoomState, signal: Signal, flags: typeof defaults,
  price: number, input: MarketStepInput, now: number) {
  if (p.bar !== signal.time) updatePattern(p, room, signal, flags, now)
  const coin = COIN_BY_ID[room.coinId]
  let drift = 0
  if (flags.regime) {
    if (p.regime === 'range') {
      drift = clamp(Math.log(Math.sqrt(signal.top * signal.bottom) / price) * 0.035, 0.0007)
    } else {
      const sign = p.regime === 'uptrend' ? 1 : -1
      drift = sign * coin.volatility * 0.36
    }
  }
  const r = p.retest
  if (r) {
    if (now >= r.expires || r.direction * Math.log(price / r.level) < -1.2 * r.sigma) {
      p.retest = undefined
    } else if (r.bouncedAt !== undefined) {
      drift += r.direction * 0.004 * Math.max(0, 1 - (now - r.bouncedAt) / 8)
    }
  }
  if (flags.volMult) {
    const age = now - p.ignition
    const quiet = (flags.regime && p.regime === 'range') || p.quiet
    const mult = age < 10 ? 1.39 : age < 16 ? 1 + 0.39 * (16 - age) / 6 : quiet ? 0.72 : 1
    input.volMult = Math.max(0.65, Math.min(1.45, mult))
  }
  return drift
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
  // Ephemeral by design. A season replacement drops its key without changing the checkpoint schema.
  private patterns = new WeakMap<State, Pattern>()

  constructor(flags: Partial<typeof defaults> = {}) {
    this.flags = { ...defaults, ...flags }
  }

  restore(saved?: DynamicsSnapshot) {
    this.patterns = new WeakMap()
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
    const s = this.room(room)
    // The hub drains after a halt, when stepMarket no longer invokes step.
    if (room.status === 'delisted') this.patterns.delete(s)
    return s.pending.splice(0)
  }

  get pending() {
    for (const s of this.snapshot.rooms.values()) {
      if (s.pending.length || s.orders.size || s.remaining) return true
    }
    return false
  }

  step(room: RoomState, time: number, shortRatio?: number, peak?: ActivePeak | null,
    activeEvent?: ActiveGlobalEvent | null): MarketStepInput {
    const s = this.room(room)
    const input: MarketStepInput = {}
    if (room.status === 'delisted') this.patterns.delete(s)
    if (this.flags.combinedCrowding) input.combinedShortRatio = shortRatio
    if (time >= s.cleanupAt) {
      s.cleanupAt = time + 2
      for (const [id, bucket] of s.users) if (time - bucket.at >= 20) s.users.delete(id)
      for (const [id, at] of s.cooldowns) if (time - at >= 20) s.cooldowns.delete(id)
    }
    const coin = COIN_BY_ID[room.coinId]
    const eligible = room.status === 'active' && !coin.delistable && coin.lifetimeSec[1] >= 60
    const directional = eligible && (this.flags.regime || (this.flags.breakoutRetest && coin.risk !== 'high'))
    const extended = directional || (eligible && this.flags.volMult)
    if (this.flags.supportResistance || this.flags.meanReversion || extended) {
      if (room.candles.at(-2)?.time !== s.indicators?.time || (s.indicators && s.indicators.top === undefined)) {
        s.indicators = levels(room.candles)
      }
      if (s.indicators) {
        // Higher-risk tiers did not reproduce both gains on independent seeds.
        const calibrated = this.flags.calibratedBands && coin.risk !== 'high' && coin.lifetimeSec[1] >= 60
        const price = coin.basePrice * room.mult
        let extra = 0
        if (extended) {
          let p = this.patterns.get(s)
          if (!p) {
            p = { bar: -Infinity, regime: 'range', until: 0, ignition: -Infinity, quiet: false }
            this.patterns.set(s, p)
          }
          extra = patternInput(p, room, s.indicators, this.flags, price, input, time)
        }
        if (directional) {
          const base = technicalDrift(price, s.indicators, this.flags, calibrated, Infinity)
          input.extraDrift = clamp(base + extra, driftCaps[coin.risk])
        } else if (this.flags.supportResistance || this.flags.meanReversion) {
          input.extraDrift = technicalDrift(price, s.indicators, this.flags, calibrated)
        }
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
    if (this.flags.peakEvents && peak && room.status === 'active' && room.phase === 'flying') {
      applyPeakEvent(input, coin, peak)
    }
    if (this.flags.breakingBalance && activeEvent && room.status === 'active' && room.phase === 'flying') {
      applyBreakingEventBalance(input, coin, activeEvent, time)
    }
    return input
  }
}
