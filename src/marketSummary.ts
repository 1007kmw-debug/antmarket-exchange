import { CURRENCY_UNIT, formatStakeBean } from './currency.ts'
import type { ActiveGlobalEvent } from './engine.ts'

export type MarketBalanceInput = {
  cashBeans: number
  activeMarginBeans: number
  openPositionCount: number
  unrealizedPnl: number
  winCount: number
  lossCount: number
}

export type MarketBalanceSummary = {
  availableBeans: number
  activeMarginBeans: number
  openCount: number
  hasOpenPositions: boolean
  totalBase: number
  availablePct: number
  activePct: number
  availableText: string
  activeMarginText: string
  unrealizedPnl: number
  unrealizedPnlTone: 'up' | 'down' | 'flat'
  unrealizedPnlText: string
  winRateText: string
  recordText: string
}

export type NoticeDirection = 'up' | 'down' | 'neutral'

function nonNegativeFinite(value: number): number {
  return Number.isFinite(value) ? Math.max(0, value) : 0
}

export function computeBalanceSummary(input: MarketBalanceInput): MarketBalanceSummary {
  const availableBeans = nonNegativeFinite(input.cashBeans)
  const activeMarginBeans = nonNegativeFinite(input.activeMarginBeans)
  const openCount = Number.isFinite(input.openPositionCount)
    ? Math.max(0, Math.floor(input.openPositionCount))
    : 0
  const hasOpenPositions = openCount > 0 && activeMarginBeans > 0
  const totalBase = availableBeans + activeMarginBeans

  let availablePct = 0
  let activePct = 0
  if (hasOpenPositions && totalBase > 0) {
    activePct = Math.max(0, Math.min(100, (activeMarginBeans / totalBase) * 100))
    availablePct = 100 - activePct
  }

  const roundedPnl = Math.round(Number.isFinite(input.unrealizedPnl) ? input.unrealizedPnl : 0)
  const unrealizedPnlTone: 'up' | 'down' | 'flat' =
    roundedPnl > 0 ? 'up' : roundedPnl < 0 ? 'down' : 'flat'
  const unrealizedPnlText =
    roundedPnl > 0
      ? `+${formatStakeBean(roundedPnl)}`
      : roundedPnl < 0
        ? `-${formatStakeBean(Math.abs(roundedPnl))}`
        : `0${CURRENCY_UNIT}`

  const wins = Number.isFinite(input.winCount) ? Math.max(0, Math.floor(input.winCount)) : 0
  const losses = Number.isFinite(input.lossCount) ? Math.max(0, Math.floor(input.lossCount)) : 0
  const totalGames = wins + losses
  const winRateText = totalGames === 0 ? '—' : `${Math.round((wins / totalGames) * 100)}%`
  const recordText = totalGames === 0 ? '0전' : `${wins}승 ${losses}패`

  return {
    availableBeans,
    activeMarginBeans,
    openCount,
    hasOpenPositions,
    totalBase,
    availablePct,
    activePct,
    availableText: formatStakeBean(availableBeans),
    activeMarginText: formatStakeBean(activeMarginBeans),
    unrealizedPnl: roundedPnl,
    unrealizedPnlTone,
    unrealizedPnlText,
    winRateText,
    recordText
  }
}

export function resolveNoticeDirection(
  event: Pick<ActiveGlobalEvent, 'id' | 'driftBias' | 'effectLabel' | 'title'> | null | undefined
): NoticeDirection {
  if (!event) return 'neutral'
  if (event.driftBias > 0.0005) return 'up'
  if (event.driftBias < -0.0005) return 'down'

  const combined = `${event.title} ${event.effectLabel}`
  if (
    event.id === 'bigtech_caution' ||
    event.id === 'platform_earnings' ||
    /하락|약세|악재|조정|매도|불안|경계/.test(combined)
  ) {
    return 'down'
  }
  if (/상승|강세|호재|반등|유입|선호/.test(combined)) {
    return 'up'
  }
  return 'neutral'
}

export function formatConciseNoticeText(
  event: Pick<ActiveGlobalEvent, 'title'> | null | undefined
): string {
  if (!event) return '시장 정상 거래 중'
  const trimmed = event.title.trim()
  if (!trimmed) return '시장 정상 거래 중'
  const stripped = trimmed.replace(/\s*(소식|개시|예보|경보|안내)$/, '').trim()
  return stripped || trimmed
}

export function formatNoticeDirectionLabel(direction: NoticeDirection): string {
  if (direction === 'up') return '상승 우세'
  if (direction === 'down') return '하락 우세'
  return '변동성 주의'
}
