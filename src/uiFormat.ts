import { formatBean } from './currency.ts'

export type NumericInputOptions = {
  allowDecimal?: boolean
  maxDecimals?: number
}

export function formatSignedBean(value: number): string {
  const rounded = Math.round(value)
  if (rounded === 0) return formatBean(0)
  return `${rounded > 0 ? '+' : ''}${formatBean(rounded)}`
}

function addThousandsCommas(digits: string): string {
  return digits.replace(/\B(?=(\d{3})+(?!\d))/g, ',')
}

export function formatNumericInput(raw: string, opts: NumericInputOptions = {}): string {
  const allowDecimal = !!opts.allowDecimal
  if (!allowDecimal) {
    const digits = raw.replace(/\D+/g, '')
    if (!digits) return ''
    return addThousandsCommas(digits.replace(/^0+(?=\d)/, ''))
  }

  const kept = raw.replace(/[^0-9.]+/g, '')
  if (!kept) return ''
  const dotIdx = kept.indexOf('.')
  if (dotIdx === -1) {
    return addThousandsCommas(kept.replace(/^0+(?=\d)/, ''))
  }

  let intPart = kept.slice(0, dotIdx)
  let fracPart = kept.slice(dotIdx + 1).replace(/\./g, '')
  if (opts.maxDecimals != null) {
    fracPart = fracPart.slice(0, Math.max(0, opts.maxDecimals))
  }
  intPart = intPart ? intPart.replace(/^0+(?=\d)/, '') : '0'
  return `${addThousandsCommas(intPart)}.${fracPart}`
}

export function formatQtyForInput(qty: number): string {
  if (!Number.isFinite(qty) || qty <= 0) return ''
  const raw = qty >= 100
    ? String(Math.floor(qty * 100) / 100)
    : qty.toFixed(2).replace(/\.?0+$/, '')
  return formatNumericInput(raw, { allowDecimal: true })
}

export function formatOrderPriceForInput(price?: number | null): string {
  if (price == null || !Number.isFinite(price) || price <= 0) return ''
  const rounded =
    price >= 1000
      ? Math.round(price)
      : price >= 100
        ? Math.round(price * 10) / 10
        : Math.round(price * 100) / 100
  return formatNumericInput(String(rounded), { allowDecimal: true })
}

export function parseNumericInput(raw: string): number | null {
  const cleaned = raw.replace(/,/g, '').trim()
  if (!cleaned || cleaned === '.' || !/^\d+(?:\.\d*)?$/.test(cleaned)) return null
  const num = Number(cleaned)
  return Number.isFinite(num) ? num : null
}

export function parseOrderInput(raw: string): number | null | 'invalid' {
  const cleaned = raw.replace(/,/g, '').trim()
  if (!cleaned) return null
  const num = parseNumericInput(cleaned)
  return num === null ? 'invalid' : num
}

export function applyFormattedInputChange(
  prevFormatted: string,
  nextRaw: string,
  nextCursor: number | null,
  opts: NumericInputOptions = {}
): { value: string; cursor: number | null } {
  const allowDecimal = !!opts.allowDecimal
  let adjustedRaw = nextRaw
  let adjustedCursor = nextCursor

  // Backspacing directly over a thousands comma deletes the digit preceding it.
  if (
    nextCursor !== null &&
    nextCursor > 0 &&
    nextRaw.length === prevFormatted.length - 1 &&
    prevFormatted[nextCursor] === ',' &&
    prevFormatted.slice(0, nextCursor) + prevFormatted.slice(nextCursor + 1) === nextRaw
  ) {
    adjustedRaw = nextRaw.slice(0, nextCursor - 1) + nextRaw.slice(nextCursor)
    adjustedCursor = nextCursor - 1
  }

  const value = formatNumericInput(adjustedRaw, opts)
  if (adjustedCursor === null) return { value, cursor: null }

  const rawKept = allowDecimal ? adjustedRaw.replace(/[^0-9.]+/g, '') : adjustedRaw.replace(/\D+/g, '')
  let sigCount = 0
  let seenDot = false
  const prefix = adjustedRaw.slice(0, adjustedCursor)
  for (const ch of prefix) {
    if (ch >= '0' && ch <= '9') sigCount += 1
    else if (allowDecimal && ch === '.' && !seenDot) {
      sigCount += 1
      seenDot = true
    }
  }
  if (allowDecimal && rawKept.startsWith('.') && sigCount > 0) {
    sigCount += 1
  }
  const leadingZeros = /^0+(?=\d)/.exec(rawKept)?.[0].length ?? 0
  if (leadingZeros > 0 && !rawKept.startsWith('0.')) {
    sigCount = Math.max(0, sigCount - leadingZeros)
  }

  if (sigCount <= 0) return { value, cursor: 0 }
  let seen = 0
  for (let i = 0; i < value.length; i++) {
    if (value[i] !== ',') {
      seen += 1
      if (seen === sigCount) return { value, cursor: i + 1 }
    }
  }
  return { value, cursor: value.length }
}
