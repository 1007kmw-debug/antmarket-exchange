import { CANDLE_SEC, type Candle } from './engine.ts'

export type TimeframeSec = typeof CANDLE_SEC | 10 | 30 | 60 | 300

export const TIMEFRAMES: readonly { sec: TimeframeSec; label: string }[] = [
  { sec: CANDLE_SEC, label: `기본(${CANDLE_SEC}초)` },
  { sec: 10, label: '10초' },
  { sec: 30, label: '30초' },
  { sec: 60, label: '1분' },
  { sec: 300, label: '5분' }
]

export function aggregateCandles(candles: readonly Candle[], timeframeSec: number): Candle[] {
  if (candles.length === 0) return []
  if (!Number.isFinite(timeframeSec) || timeframeSec <= CANDLE_SEC) {
    return candles.map(c => ({ ...c }))
  }

  const out: Candle[] = []
  for (const c of candles) {
    const bucketTime = Math.floor((c.time + 1e-9) / timeframeSec) * timeframeSec
    const prev = out[out.length - 1]
    if (!prev || prev.time !== bucketTime) {
      out.push({
        time: bucketTime,
        open: c.open,
        high: c.high,
        low: c.low,
        close: c.close,
        volume: c.volume
      })
    } else {
      if (c.high > prev.high) prev.high = c.high
      if (c.low < prev.low) prev.low = c.low
      prev.close = c.close
      prev.volume += c.volume
    }
  }
  return out
}


export { CANDLE_SEC }
