export type DailyOpenSnapshot = {
  sessionDay: string
  prices: Record<string, number>
}

// UTC 00:00:00 === KST 09:00:00, so the UTC calendar date flips at 09:00 KST daily.
export function kst09SessionDay(nowMs: number): string {
  const d = new Date(nowMs)
  if (!Number.isFinite(d.getTime())) return new Date(0).toISOString().slice(0, 10)
  return d.toISOString().slice(0, 10)
}

export function calcRefChangePct(price: number, refPrice: number): number {
  if (!Number.isFinite(price) || !Number.isFinite(refPrice) || refPrice <= 0) return 0
  return ((price - refPrice) / refPrice) * 100
}

const marketDailyOpens = new WeakMap<object, Record<string, number>>()

export function setMarketDailyOpen(market: object, coinId: string, dailyOpen?: number): void {
  if (typeof dailyOpen !== 'number' || !Number.isFinite(dailyOpen) || dailyOpen <= 0) return
  let map = marketDailyOpens.get(market)
  if (!map) {
    map = Object.create(null) as Record<string, number>
    marketDailyOpens.set(market, map)
  }
  map[coinId] = dailyOpen
}

export function getCoinRefPrice(market: object, coinId: string, basePrice: number): number {
  const open = marketDailyOpens.get(market)?.[coinId]
  return typeof open === 'number' && Number.isFinite(open) && open > 0 ? open : basePrice
}

export function hasMarketDailyOpen(market: object, coinId: string): boolean {
  const open = marketDailyOpens.get(market)?.[coinId]
  return typeof open === 'number' && Number.isFinite(open) && open > 0
}
