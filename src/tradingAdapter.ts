import { calcLeveragedPnl, isLeverage, type Leverage } from './leverage.ts'
import { CURRENCY_UNIT, formatBean, formatPriceBean, formatSignedPercent } from './currency.ts'
import type { Position, TradeSide } from './engine.ts'
import type {
  PortfolioUpdatePayload,
  ServerPositionDto,
  TradeReceiptDto,
  WalletDto
} from '../worker/contract.ts'

export type FeedbackAudioKind =
  | 'order'
  | 'profit'
  | 'bigProfit'
  | 'loss'
  | 'liquidation'
  | 'rug'
  | 'rescue'
  | 'tap'
  | 'none'

export type FeedbackHapticKind = 'tap' | 'order' | 'profit' | 'bigProfit' | 'loss' | 'alert' | 'none'

export type PortfolioFeedback = {
  toast: string
  audio: FeedbackAudioKind
  haptic: FeedbackHapticKind
  banner?: string
  isDelistSettlement?: boolean
}

export type ServerHistoryRow = {
  id: string
  kind: 'entry' | 'exit' | 'rescue'
  coinId: string | null
  coinName: string
  side: TradeSide | null
  leverage: Leverage | null
  price: number | null
  marginBeans: number
  pnl: number | undefined
  statusLabel: string
  frozenAtHalt: boolean
  createdAt: number
}

function formatSignedBeansLocal(amount: number): string {
  const rounded = Math.round(amount)
  if (rounded > 0) return `+${formatBean(rounded)}`
  if (rounded < 0) return `-${formatBean(Math.abs(rounded))}`
  return `0${CURRENCY_UNIT}`
}

export function serverPositionToUiPosition(
  dto: ServerPositionDto,
  coinBasePrice: number,
  currentPrice?: number
): Position {
  const safeBase = Math.max(1e-9, coinBasePrice)
  const safeEntry = Math.max(1e-9, dto.entryPrice)
  const lev: Leverage = isLeverage(dto.leverage) ? dto.leverage : 5
  const liqPrice = dto.liqPrice ?? null
  let inDanger = false
  let closestPct = 999
  if (liqPrice != null && currentPrice != null && Number.isFinite(currentPrice) && currentPrice > 0) {
    const dist = (Math.abs(currentPrice - liqPrice) / currentPrice) * 100
    closestPct = dist
    inDanger = dist <= 2
  }
  return {
    side: dto.side,
    leverage: lev,
    stake: dto.marginBeans,
    quantity: (dto.marginBeans * lev) / safeEntry,
    avgEntryPrice: dto.entryPrice,
    entryMult: dto.entryPrice / safeBase,
    liquidationPrice: liqPrice,
    liqMult: liqPrice != null ? liqPrice / safeBase : 0,
    takeProfitPrice: dto.tpPrice ?? null,
    stopLossPrice: dto.slPrice ?? null,
    enteredAt: dto.openedAt / 1000,
    inDanger,
    closestPct
  }
}

export function calcServerPositionPnl(
  dto: ServerPositionDto,
  markPrice: number
): { pnl: number; payout: number; pnlPct: number } {
  const safeMark = Number.isFinite(markPrice) && markPrice >= 0 ? markPrice : dto.entryPrice
  const lev: Leverage = isLeverage(dto.leverage) ? dto.leverage : 5
  const pnl = calcLeveragedPnl(dto.side, dto.marginBeans, dto.entryPrice, safeMark, lev)
  const payout = Math.max(0, dto.marginBeans + pnl)
  const pnlPct = (pnl / Math.max(1, dto.marginBeans)) * 100
  return { pnl, payout, pnlPct }
}

export function calcServerTotalEquity(
  wallet: WalletDto,
  positions: readonly ServerPositionDto[],
  getMarkPrice: (coinId: string) => number
): { totalEquity: number; unrealizedPnl: number } {
  let totalEquity = wallet.cashBeans
  let unrealizedPnl = 0
  for (const pos of positions) {
    const mark = getMarkPrice(pos.coinId)
    const { pnl } = calcServerPositionPnl(pos, mark)
    totalEquity += pos.marginBeans + pnl
    unrealizedPnl += pnl
  }
  return { totalEquity, unrealizedPnl }
}

export function shouldApplyPortfolioVersion(
  currentVersion: number | null,
  incomingVersion: number,
  force = false
): boolean {
  if (force || currentVersion === null) return true
  if (!Number.isFinite(incomingVersion)) return false
  return incomingVersion >= currentVersion
}

function generateIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  return `idem-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
}

export function createIdempotencyManager(makeKey: () => string = generateIdempotencyKey) {
  const slots = new Map<string, { signature: string; key: string }>()
  return {
    getOrCreate(actionKey: string, signature: string): string {
      const existing = slots.get(actionKey)
      if (existing && existing.signature === signature) return existing.key
      const key = makeKey()
      slots.set(actionKey, { signature, key })
      return key
    },
    clear(actionKey: string): void {
      slots.delete(actionKey)
    },
    clearAll(): void {
      slots.clear()
    },
    isRetryableError(err: unknown): boolean {
      if (err && typeof err === 'object' && 'status' in err) {
        const status = (err as { status?: unknown }).status
        if (typeof status === 'number') return status >= 500
      }
      return true
    }
  }
}

export function dedupKeyForUpdate(payload: PortfolioUpdatePayload): string {
  if (payload.receipt?.id) return `receipt:${payload.receipt.id}`
  return `${payload.reason}:v${payload.wallet.version}`
}

export function createReceiptDeduper(maxSize = 120) {
  const seen = new Set<string>()
  return {
    markIfNew(key: string): boolean {
      if (seen.has(key)) return false
      seen.add(key)
      if (seen.size > maxSize) {
        const oldest = seen.values().next().value
        if (oldest !== undefined) seen.delete(oldest)
      }
      return true
    },
    has(key: string): boolean {
      return seen.has(key)
    },
    clear(): void {
      seen.clear()
    }
  }
}

export function receiptToHistoryRow(
  receipt: TradeReceiptDto,
  coinNameOf: (coinId: string) => string
): ServerHistoryRow {
  const lev: Leverage | null =
    receipt.leverage != null && isLeverage(receipt.leverage) ? receipt.leverage : null
  const coinName = receipt.coinId ? coinNameOf(receipt.coinId) : '지갑'

  if (receipt.type === 'open' || receipt.type === 'add') {
    return {
      id: receipt.id,
      kind: 'entry',
      coinId: receipt.coinId,
      coinName,
      side: receipt.side,
      leverage: lev,
      price: receipt.price,
      marginBeans: receipt.marginBeans,
      pnl: undefined,
      statusLabel: receipt.type === 'add' ? '추가 진입' : '진입',
      frozenAtHalt: false,
      createdAt: receipt.createdAt
    }
  }

  if (receipt.type === 'rescue') {
    return {
      id: receipt.id,
      kind: 'rescue',
      coinId: null,
      coinName: '무료 콩 충전',
      side: null,
      leverage: null,
      price: null,
      marginBeans: 0,
      pnl: receipt.amountDelta,
      statusLabel: '무료 충전 지급',
      frozenAtHalt: false,
      createdAt: receipt.createdAt
    }
  }

  const statusMap: Record<Exclude<TradeReceiptDto['type'], 'open' | 'add' | 'rescue'>, string> = {
    half_close: '50% 부분 청산',
    close: '청산 완료',
    tp: '익절 예약 체결',
    sl: '손절 예약 체결',
    liquidation: '강제 청산',
    delist_shield: '손절 방어',
    delist_loss: '상장폐지',
    delist_short: '거래정지 동결'
  }

  return {
    id: receipt.id,
    kind: 'exit',
    coinId: receipt.coinId,
    coinName,
    side: receipt.side,
    leverage: lev,
    price: receipt.price,
    marginBeans: receipt.marginBeans,
    pnl: receipt.realizedPnl,
    statusLabel: statusMap[receipt.type],
    frozenAtHalt: receipt.type === 'delist_short',
    createdAt: receipt.createdAt
  }
}

export function formatPortfolioFeedback(
  payload: PortfolioUpdatePayload,
  coinNameOf: (coinId: string) => string
): PortfolioFeedback {
  const r = payload.receipt
  const coinName = r?.coinId ? coinNameOf(r.coinId) : '종목'
  const sideLabel = r?.side === 'short' ? '공매도' : '롱'
  const levLabel = r?.leverage != null ? `${r.leverage}배 ` : ''
  const pnl = r?.realizedPnl ?? 0
  const pnlText = formatSignedBeansLocal(pnl)
  const pct = r && r.marginBeans > 0 ? (pnl / r.marginBeans) * 100 : 0
  const isBig = pnl >= 500_000 || pct >= 120

  switch (payload.reason) {
    case 'mission_reward':
      return { toast: '미션 보상이 지급되었습니다.', audio: 'none', haptic: 'none' }
    case 'open':
      return {
        toast: `${coinName} ${sideLabel} ${levLabel}진입 완료 (${formatBean(r?.marginBeans ?? 0)})`,
        audio: 'order',
        haptic: 'order'
      }
    case 'add':
      return {
        toast: `${coinName} ${sideLabel} 추가 진입 완료 (+${formatBean(r?.marginBeans ?? 0)})`,
        audio: 'order',
        haptic: 'order'
      }
    case 'half_close':
      return {
        toast: `${coinName} 50% 청산 · ${pnlText} (${formatSignedPercent(pct, 1)})`,
        audio: pnl >= 0 ? (isBig ? 'bigProfit' : 'profit') : 'loss',
        haptic: pnl >= 0 ? (isBig ? 'bigProfit' : 'profit') : 'loss'
      }
    case 'close':
      return {
        toast: `${coinName} 전량 청산 · ${pnlText} (${formatSignedPercent(pct, 1)})`,
        audio: pnl >= 0 ? (isBig ? 'bigProfit' : 'profit') : 'loss',
        haptic: pnl >= 0 ? (isBig ? 'bigProfit' : 'profit') : 'loss'
      }
    case 'tpsl':
      return {
        toast: '자동 청산 예약 (TP/SL)이 저장되었습니다.',
        audio: 'none',
        haptic: 'tap'
      }
    case 'tp':
      return {
        toast: `[익절 예약 체결] ${coinName} · ${pnlText}`,
        audio: isBig ? 'bigProfit' : 'profit',
        haptic: isBig ? 'bigProfit' : 'profit',
        banner: `${coinName} 익절 예약 체결 ${pnlText}`
      }
    case 'sl':
      return {
        toast: `[손절 예약 체결] ${coinName} · ${pnlText}`,
        audio: 'loss',
        haptic: 'loss',
        banner: `${coinName} 손절 예약 체결 ${pnlText}`
      }
    case 'liquidation':
      return {
        toast: `${coinName} ${levLabel}${sideLabel} 강제 청산 · ${pnlText}`,
        audio: 'liquidation',
        haptic: 'alert',
        banner: `${coinName} ${levLabel}${sideLabel} 강제 청산`
      }
    case 'delist_shield':
      return {
        toast: `[손절 방어] ${coinName} · ${r?.price != null ? formatPriceBean(r.price) + ' · ' : ''}${pnlText}`,
        audio: pnl >= 0 ? 'profit' : 'loss',
        haptic: 'alert',
        banner: `${coinName} 손절 방어 정산 ${pnlText}`,
        isDelistSettlement: true
      }
    case 'delist_loss':
      return {
        toast: `[상장폐지] ${coinName} 롱 정산 · ${pnlText}`,
        audio: 'rug',
        haptic: 'alert',
        isDelistSettlement: true
      }
    case 'delist_short':
      return {
        toast: `[거래정지 동결] ${coinName} 공매도 · ${pnlText}`,
        audio: pnl >= 0 ? 'profit' : 'loss',
        haptic: pnl >= 0 ? 'profit' : 'loss',
        isDelistSettlement: true
      }
    case 'rescue':
      return {
        toast: `무료 콩 충전 완료 · +${formatBean(r?.amountDelta ?? 500_000)} 지급`,
        audio: 'rescue',
        haptic: 'profit'
      }
    default:
      return {
        toast: '지갑 상태가 갱신되었습니다.',
        audio: 'none',
        haptic: 'none'
      }
  }
}
