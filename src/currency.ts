export const CURRENCY_UNIT = '콩'

export function formatSignedPercent(value: number, digits: 0 | 1 = 1): string {
  const magnitude = Math.abs(value).toFixed(digits)
  const sign = Number(magnitude) === 0 ? '' : value < 0 ? '-' : '+'
  return `${sign}${magnitude}%`
}

export function formatBean(value: number): string {
  const abs = Math.abs(Math.round(value))
  const sign = value < 0 ? '-' : ''
  return `${sign}${abs.toLocaleString('ko-KR')}${CURRENCY_UNIT}`
}

export function formatCompactBean(value: number): string {
  const abs = Math.abs(value)
  const sign = value < 0 ? '-' : ''
  if (abs >= 100_000_000) return `${sign}${(abs / 100_000_000).toFixed(2)}억${CURRENCY_UNIT}`
  if (abs >= 10_000) return `${sign}${Math.round(abs / 10_000).toLocaleString('ko-KR')}만${CURRENCY_UNIT}`
  return `${sign}${Math.round(abs).toLocaleString('ko-KR')}${CURRENCY_UNIT}`
}

export function formatPriceValue(price: number): string {
  if (!Number.isFinite(price)) return '0'
  if (price >= 1000) return Math.round(price).toLocaleString('ko-KR')
  if (price >= 100) return price.toFixed(1)
  return price.toFixed(2)
}

export function formatPriceBean(price: number): string {
  return `${formatPriceValue(price)}${CURRENCY_UNIT}`
}

export function formatStakeBean(amount: number): string {
  return amount >= 100_000_000 ? formatCompactBean(amount) : formatBean(amount)
}
