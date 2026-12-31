import type { RoomState } from './engine.ts'

export { aggregateCandles, TIMEFRAMES, type TimeframeSec } from './chartTimeframe.ts'

export const DEFAULT_VISIBLE_CANDLES = 30
export const MIN_VISIBLE_CANDLES = 15
export const MAX_VISIBLE_CANDLES = 80

export function getRoomLivePrice(
  room: Pick<RoomState, 'phase' | 'status' | 'mult' | 'candles'>,
  basePrice: number
): number {
  if (room.phase === 'countdown') return basePrice
  const last = room.candles[room.candles.length - 1]
  return last ? last.close : basePrice * room.mult
}

export function formatChartTime(sec: number): string {
  const s = Math.max(0, Math.round(sec))
  if (s < 60) return `${s}s`
  const m = Math.floor(s / 60)
  const rem = s % 60
  return rem === 0 ? `${m}m` : `${m}m${rem}s`
}

export function computeCandleViewport(
  total: number,
  visibleCount: number,
  offsetFromEnd: number
): {
  startIdx: number
  endIdx: number
  visibleCount: number
  offsetFromEnd: number
  maxOffset: number
} {
  const clampedCount = Math.max(MIN_VISIBLE_CANDLES, Math.min(MAX_VISIBLE_CANDLES, Math.round(visibleCount)))
  const safeTotal = Math.max(0, Math.floor(total))
  const maxOffset = Math.max(0, safeTotal - clampedCount)
  const clampedOffset = Math.max(0, Math.min(maxOffset, Math.round(offsetFromEnd)))
  const endIdx = Math.max(0, safeTotal - clampedOffset)
  const startIdx = Math.max(0, endIdx - clampedCount)
  return {
    startIdx,
    endIdx,
    visibleCount: clampedCount,
    offsetFromEnd: clampedOffset,
    maxOffset
  }
}
