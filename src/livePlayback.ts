import type { Candle, RoomState } from './engine.ts'
import type { MarketTickPayload } from '../worker/contract.ts'

export function interpolatePrice(prev: number, path: readonly number[], t: number) {
  if (!path.length || t <= 0) return prev
  if (t >= 1) return path[path.length - 1]
  const x = t * path.length
  const i = Math.floor(x)
  const from = i === 0 ? prev : path[i - 1]
  return from + (path[i] - from) * (x - i)
}

type Replay = {
  room: RoomState
  season: number
  start: number
  duration: number
  base: Candle
  path: number[]
  split: number
}

// This display-only clock never writes into engine candles or execution prices.
export class LivePlayback {
  private replay?: Replay

  reset() {
    this.replay = undefined
  }

  // Capture the current candle before applyMarketTick replaces the last two bars.
  begin(room: RoomState | undefined, tick: MarketTickPayload, now: number) {
    this.reset()
    const path = tick.roomPricePath
    const base = room?.candles.at(-1)
    if (!room || !base || room.coinId !== tick.subscribedCoinId || room.phase !== 'flying' ||
        room.status !== 'active' || !path?.length || !path.every(Number.isFinite)) return
    const coin = tick.coins.find(c => c.id === room.coinId)
    const last = tick.roomCandles?.at(-1)
    if (!coin || coin.status !== 'active' || coin.phase !== 'flying' || coin.roundNum !== room.roundNum ||
        !last || path.at(-1) !== coin.price || last.close !== coin.price ||
        !tick.roomCandles?.some(c => c.time === base.time)) return

    const interval = tick.roomTickIntervalMs ?? 2000
    if (!Number.isFinite(interval) || interval <= 0) return
    // The server may cross a candle boundary inside this tick. Replay the closing
    // bar first and reveal the new bar only once its opening time is reached.
    const split = last.time === base.time ? 1 :
      Math.min(0.95, Math.max(0.05, 1 - (coin.phaseElapsed - last.time) * 1000 / interval))
    this.replay = { room, season: room.roundNum, start: now, duration: interval * 0.975,
      base: { ...base }, path, split }
  }

  sample(room: RoomState, now: number) {
    const r = this.replay
    if (!r || r.room !== room || r.season !== room.roundNum ||
        room.status !== 'active' || room.phase !== 'flying') return
    const t = Math.max(0, (now - r.start) / r.duration)
    if (t >= 1) return // caller uses exact authoritative OHLC
    const price = interpolatePrice(r.base.close, r.path, t)
    const rolled = r.split < 1
    const second = rolled && t >= r.split
    const index = room.candles.length - (rolled && !second ? 2 : 1)
    const bar = room.candles[index]
    if (!bar) return
    const base = second ? { high: bar.open, low: bar.open } : r.base
    let high = Math.max(base.high, price)
    let low = Math.min(base.low, price)
    // Include visited points even when frames were skipped.
    for (let i = 0; i < r.path.length && i + 1 <= t * r.path.length; i++) {
      if (second && (i + 1) / r.path.length < r.split) continue
      high = Math.max(high, r.path[i])
      low = Math.min(low, r.path[i])
    }
    // Blend in extrema missed by the 200ms sampling before the bar closes.
    const progress = second ? (t - r.split) / (1 - r.split) : t / r.split
    const blend = Math.max(0, (progress - 0.7) / 0.3)
    const candles = room.candles.slice(0, index + 1)
    candles[index] = { ...bar, close: price,
      high: Math.max(price, high + (bar.high - high) * blend),
      low: Math.min(price, low + (bar.low - low) * blend) }
    return { price, candles }
  }
}
