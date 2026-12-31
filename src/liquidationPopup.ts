import { CURRENCY_UNIT, formatBean, formatPriceBean } from './currency.ts'
import type { SimEvent, TradeSide } from './engine.ts'
import type { TradeReceiptDto } from '../worker/contract.ts'

export const LIQUIDATION_POPUP_TTL_MS = 5500

export type LiquidationNotice = {
  id: string
  dedupKey: string
  coinId: string
  coinName: string
  side: TradeSide
  leverage: number | null
  price: number | null
  pnl: number
  marginBeans: number
  createdAtMs: number
  expiresAtMs: number
  source: 'server' | 'local'
}

export type LiquidationNoticeText = {
  headline: string
  subline: string | null
}

function formatSignedBeansLocal(amount: number): string {
  const rounded = Math.round(amount)
  if (rounded > 0) return `+${formatBean(rounded)}`
  if (rounded < 0) return `-${formatBean(Math.abs(rounded))}`
  return `0${CURRENCY_UNIT}`
}

export function buildLiquidationNoticeFromReceipt(
  receipt: TradeReceiptDto | undefined | null,
  coinNameOf: (coinId: string) => string,
  nowMs: number,
  ttlMs = LIQUIDATION_POPUP_TTL_MS
): LiquidationNotice | null {
  if (!receipt || receipt.type !== 'liquidation' || !receipt.coinId) return null
  const safeTtl = Math.max(1000, ttlMs)
  return {
    id: `liq-${receipt.id}`,
    dedupKey: `receipt:${receipt.id}`,
    coinId: receipt.coinId,
    coinName: coinNameOf(receipt.coinId),
    side: receipt.side === 'short' ? 'short' : 'long',
    leverage: typeof receipt.leverage === 'number' && receipt.leverage > 0 ? receipt.leverage : null,
    price: typeof receipt.price === 'number' && receipt.price > 0 ? receipt.price : null,
    pnl: receipt.realizedPnl,
    marginBeans: Math.max(0, receipt.marginBeans),
    createdAtMs: receipt.createdAt || nowMs,
    expiresAtMs: nowMs + safeTtl,
    source: 'server'
  }
}

export function buildLiquidationNoticeFromLocalEvent(
  ev: SimEvent | undefined | null,
  coinNameOf: (coinId: string) => string,
  nowMs: number,
  ttlMs = LIQUIDATION_POPUP_TTL_MS
): LiquidationNotice | null {
  if (!ev || ev.kind !== 'liquidation') return null
  const safeTtl = Math.max(1000, ttlMs)
  const liq = ev.liquidation
  const stake = liq?.stake ?? Math.abs(ev.value ?? 0)
  const dedupKey = liq?.id ? `local-liq:${liq.id}` : `local-liq:${ev.coinId}:${nowMs}`
  return {
    id: dedupKey,
    dedupKey,
    coinId: ev.coinId,
    coinName: coinNameOf(ev.coinId),
    side: liq?.side === 'short' ? 'short' : 'long',
    leverage: typeof liq?.leverage === 'number' && liq.leverage > 0 ? liq.leverage : null,
    price: typeof liq?.price === 'number' && liq.price > 0 ? liq.price : null,
    pnl: -Math.abs(stake),
    marginBeans: Math.max(0, stake),
    createdAtMs: nowMs,
    expiresAtMs: nowMs + safeTtl,
    source: 'local'
  }
}

export function formatLiquidationNoticeText(notice: LiquidationNotice): LiquidationNoticeText {
  const sideLabel = notice.side === 'short' ? '공매도' : '롱'
  const levPart =
    notice.leverage != null && Number.isFinite(notice.leverage) && notice.leverage > 0
      ? `${sideLabel} ${notice.leverage}배`
      : sideLabel
  const headline = `${notice.coinName} · ${levPart} · ${formatSignedBeansLocal(notice.pnl)}`
  const subline =
    notice.price != null && Number.isFinite(notice.price) && notice.price > 0
      ? `청산가 ${formatPriceBean(notice.price)}`
      : null
  return { headline, subline }
}

export function shouldSuppressGenericToastForReason(reason: string): boolean {
  return reason === 'liquidation'
}

export function isLiquidationNoticeExpired(
  notice: LiquidationNotice | null,
  nowMs: number
): boolean {
  if (!notice) return true
  return nowMs >= notice.expiresAtMs
}

export function resolveLiquidationPopupState(
  current: LiquidationNotice | null,
  incoming: LiquidationNotice | null,
  deduper: { markIfNew: (key: string) => boolean },
  nowMs: number
): LiquidationNotice | null {
  const active = current && !isLiquidationNoticeExpired(current, nowMs) ? current : null
  if (!incoming) return active
  if (!deduper.markIfNew(incoming.dedupKey)) return active
  return incoming
}

export function shouldShowFloatingRescueChip(params: {
  isBankrupt: boolean
  rescueModalOpen: boolean
  hasLiquidationPopup: boolean
}): boolean {
  return params.isBankrupt && !params.rescueModalOpen && !params.hasLiquidationPopup
}
