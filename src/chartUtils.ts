import type { Candle, RoomState } from './engine.ts'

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

export function getRoomQuotePrice(
  room: Pick<RoomState, 'phase' | 'status' | 'mult'>,
  basePrice: number
): number {
  if (room.phase === 'countdown') return basePrice
  return basePrice * room.mult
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

export function formatPredictionChange(
  currentPrice: number,
  referencePrice: number
): { pct: number; label: string; tone: 'up' | 'down' | 'flat' } {
  if (
    !Number.isFinite(currentPrice) ||
    !Number.isFinite(referencePrice) ||
    referencePrice <= 0 ||
    currentPrice === referencePrice
  ) {
    return { pct: 0, label: '0.0%', tone: 'flat' }
  }
  const pct = ((currentPrice - referencePrice) / referencePrice) * 100
  const tone = currentPrice > referencePrice ? 'up' : 'down'
  const sign = tone === 'up' ? '+' : '-'
  const shown = Math.max(0.01, Math.abs(pct))
  return { pct, label: `${sign}${shown.toFixed(2)}%`, tone }
}

const KST_OFFSET_MS = 9 * 60 * 60 * 1000

export function resolveCandleWallTimeMs(candleTime: number, roomEpochMs: number): number {
  if (!Number.isFinite(candleTime)) return roomEpochMs
  if (candleTime >= 1e12) return candleTime
  if (candleTime >= 1e9) return candleTime * 1000
  return roomEpochMs + candleTime * 1000
}

export function formatKstClock(wallTimeMs: number, timeframeSec: number): string {
  const safeMs = Number.isFinite(wallTimeMs) ? wallTimeMs : 0
  const d = new Date(safeMs + KST_OFFSET_MS)
  const hh = String(d.getUTCHours()).padStart(2, '0')
  const mm = String(d.getUTCMinutes()).padStart(2, '0')
  if (timeframeSec >= 60) return `${hh}:${mm}`
  const ss = String(d.getUTCSeconds()).padStart(2, '0')
  return `${hh}:${mm}:${ss}`
}

export type VisualVolumeBar = {
  ratio: number
  bull: boolean
  hasUserVolume: boolean
}

export function computeVisualVolumeBars(visible: readonly Candle[]): VisualVolumeBar[] {
  if (visible.length === 0) return []
  const activities: number[] = []
  const jitters: number[] = []
  const rawVols: number[] = []
  let sumAct = 0
  let maxReal = 0
  let hasZeroVol = false

  for (const cd of visible) {
    const mid = Math.max(1e-6, (cd.high + cd.low) * 0.5 || cd.close || cd.open || 1)
    const bodyRel = Math.abs(cd.close - cd.open) / mid
    const rangeRel = Math.max(0, cd.high - cd.low) / mid
    const act = bodyRel * 0.65 + rangeRel * 0.35
    activities.push(act)
    sumAct += act

    const h = Math.imul(Math.floor(cd.time * 10) ^ 0x9e3779b9, 0x45d9f3b)
    const jitter = 0.78 + (((h ^ (h >>> 16)) >>> 0) % 45) / 100
    jitters.push(jitter)

    const vol = Math.max(0, Number.isFinite(cd.volume) ? cd.volume : 0)
    rawVols.push(vol)
    if (vol === 0) hasZeroVol = true
    if (vol > maxReal) maxReal = vol
  }

  const avgAct = Math.max(1e-4, sumAct / visible.length)
  const posVols = rawVols.filter(v => v > 0).sort((a, b) => a - b)
  const medianPos =
    posVols.length === 0
      ? 0
      : posVols.length % 2 === 1
        ? posVols[(posVols.length - 1) / 2]
        : (posVols[posVols.length / 2 - 1] + posVols[posVols.length / 2]) / 2

  const totals: number[] = []
  let maxTotal = 1e-6
  for (let i = 0; i < visible.length; i++) {
    const baseScore = (0.18 + 0.52 * Math.min(2.4, activities[i] / avgAct)) * jitters[i]
    const rawVol = rawVols[i]
    const realBoost = maxReal > 0 && rawVol > 0 ? Math.sqrt(rawVol / maxReal) * 1.35 : 0
    const total = baseScore + realBoost
    totals.push(total)
    if (total > maxTotal) maxTotal = total
  }

  return visible.map((cd, i) => ({
    ratio: Math.max(0.1, Math.min(1, totals[i] / maxTotal)),
    bull: cd.close >= cd.open,
    hasUserVolume:
      rawVols[i] > 0 && (hasZeroVol || (medianPos > 0 && rawVols[i] > medianPos * 1.35))
  }))
}

export function computeNavGlassVars(transparencyPct: number): Record<string, string> {
  const pct = Math.max(0, Math.min(100, Number.isFinite(transparencyPct) ? transparencyPct : 45))
  const inv = 1 - pct / 100
  return {
    '--glass-alpha': inv <= 0 ? '0' : (0.98 * inv).toFixed(3),
    '--glass-light-top': inv <= 0 ? '0' : Math.min(1, 1.1 * inv).toFixed(3),
    '--glass-sheen': inv <= 0 ? '0' : (0.18 * inv).toFixed(3),
    '--glass-blur': `${Math.round(22 * inv)}px`,
    '--glass-sat': `${Math.round(100 + 90 * inv)}%`,
    '--glass-shadow': inv <= 0 ? '0' : inv.toFixed(3)
  }
}
