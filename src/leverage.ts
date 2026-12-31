import type { TradeSide } from './engine.ts'

export const LEVERAGE_OPTIONS = [1, 3, 5, 10, 20] as const
export type Leverage = typeof LEVERAGE_OPTIONS[number]
export const DEFAULT_LEVERAGE: Leverage = 5

export function isLeverage(value: number): value is Leverage {
  return LEVERAGE_OPTIONS.some(n => n === value)
}

// Percentage points from average entry. A zero boundary means no liquidation.
const DISTANCE = { 1: 30, 3: 28, 5: 16, 10: 8, 20: 4 } as const
export function calcLiquidationPrice(side: TradeSide, entry: number, leverage: Leverage): number | null {
  if (side === 'long' && leverage === 1) return null
  return entry * (100 + (side === 'long' ? -1 : 1) * DISTANCE[leverage]) / 100
}

export function crossesLiquidation(side: TradeSide, price: number, boundary: number | null) {
  return boundary != null && (side === 'long' ? price <= boundary : price >= boundary)
}

// Entry and mark must use the same unit (price or listing multiple).
export function calcLeveragedPnl(side: TradeSide, stake: number, entry: number, mark: number, leverage: Leverage) {
  if (crossesLiquidation(side, mark, calcLiquidationPrice(side, entry, leverage))) return -stake
  const change = (mark - entry) / entry * (side === 'long' ? 1 : -1)
  const gain = stake * change * leverage
  // Snap floating point errors at integer boundaries before settling whole beans.
  const rounded = Math.round(gain)
  return Math.max(-stake, Math.abs(gain - rounded) < 1e-8 ? rounded : Math.floor(gain))
}

export function previewPosition(side: TradeSide, stake: number, entryPrice: number,
  leverage: Leverage = DEFAULT_LEVERAGE, markPrice = entryPrice) {
  if (!isLeverage(leverage) || !Number.isSafeInteger(stake) || stake <= 0 ||
      !Number.isFinite(entryPrice) || entryPrice <= 0 || !Number.isFinite(markPrice) || markPrice < 0)
    throw new RangeError('진입금, 가격과 배율을 확인해 주세요.')
  const pnl = calcLeveragedPnl(side, stake, entryPrice, markPrice, leverage)
  return {
    side, leverage, stake, entryPrice, notional: stake * leverage,
    quantity: stake * leverage / entryPrice,
    liquidationPrice: calcLiquidationPrice(side, entryPrice, leverage),
    pnl, payout: stake + pnl, pnlPct: pnl / stake * 100
  }
}
