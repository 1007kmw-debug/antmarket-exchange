import { formatBean } from './currency'

export function formatSignedBean(value: number): string {
  const rounded = Math.round(value)
  if (rounded === 0) return formatBean(0)
  return `${rounded > 0 ? '+' : ''}${formatBean(rounded)}`
}

export function parseOrderInput(raw: string): number | null | 'invalid' {
  const cleaned = raw.replace(/,/g, '').trim()
  if (!cleaned) return null
  const num = Number(cleaned)
  if (!Number.isFinite(num)) return 'invalid'
  return num
}
