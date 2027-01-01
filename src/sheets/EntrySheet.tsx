import { useState } from 'react'
import { type CoinDef } from '../coins'
import { COPY } from '../copy'
import {
  LEVERAGE_OPTIONS,
  calcLiquidationPrice,
  previewPosition,
  type RoomState,
  type Leverage,
  type TradeSide
} from '../engine'
import { CURRENCY_UNIT, formatBean, formatPriceBean, formatSignedPercent } from '../currency'
import { calcRefChangePct } from '../dailyOpen'
import { ChevronDownIcon } from '../Icons'
import {
  applyFormattedInputChange,
  formatNumericInput,
  formatQtyForInput,
  formatSignedBean,
  parseNumericInput
} from '../uiFormat'
import { BottomSheet, SheetTitle } from './BottomSheet'

const LEV_META: Record<Leverage, { label: string; note: string }> = {
  1: { label: '1배', note: '롱 없음 · 숏 +30%' },
  3: { label: '3배', note: '±28% 청산' },
  5: { label: '5배', note: '±16% 청산 · 기본' },
  10: { label: '10배', note: '±8% 청산 · 고위험' },
  20: { label: '20배', note: '±4% 청산 · 초고위험' }
}

function EntryPreview({ side, stake, price, leverage }: {
  side: TradeSide
  stake: number
  price: number
  leverage: Leverage
}) {
  const long = side === 'long'
  const liq = calcLiquidationPrice(side, price, leverage)
  const distance = liq == null
    ? '없음'
    : `${formatPriceBean(liq)} (${formatSignedPercent(((liq - price) / price) * 100)})`

  return (
    <div className={`entry-preview-card ${side}`}>
      <div className="ep-head">
        <span className={long ? 'color-up' : 'color-down'}>{long ? '롱' : '공매도'} {leverage}배</span>
      </div>
      <div className="ep-liq">청산 {distance}</div>
      {(long ? [5, -5] : [-5, 5]).map(change => {
        const quote = previewPosition(side, stake, price, leverage, price * (1 + change / 100))
        return (
          <div className="ep-row" key={change}>
            <span>{formatSignedPercent(change, 0)}</span>
            <strong className={quote.pnl >= 0 ? 'color-up' : 'color-down'}>
              {formatSignedBean(quote.pnl)} ({formatSignedPercent(quote.pnlPct, 0)})
            </strong>
          </div>
        )
      })}
    </div>
  )
}

type Props = {
  selectedCoin: CoinDef
  selectedRoom: RoomState
  displayedPrice?: number
  refPrice?: number
  cash: number
  entryMode: 'amount' | 'qty'
  setEntryMode: (mode: 'amount' | 'qty') => void
  leverage: Leverage
  setLeverage: (value: Leverage) => void
  pending?: boolean
  disabledReason?: string | null
  canRescue?: boolean
  onOpenRescue?: () => void
  handleEnter: (coinId: string, side: TradeSide, stake: number) => void
  triggerTap: () => void
  onClose: () => void
}

export function EntrySheet({
  selectedCoin,
  selectedRoom,
  displayedPrice,
  refPrice,
  cash,
  entryMode,
  setEntryMode,
  leverage,
  setLeverage,
  pending = false,
  disabledReason = null,
  canRescue = false,
  onOpenRescue,
  handleEnter,
  triggerTap,
  onClose
}: Props) {
  const entryPrice = displayedPrice ?? selectedCoin.basePrice * selectedRoom.mult
  const isBlocked = pending || !!disabledReason
  const livePct = calcRefChangePct(entryPrice, refPrice ?? selectedCoin.basePrice)
  const [levDropdownOpen, setLevDropdownOpen] = useState(false)
  const [entryInput, setEntryInput] = useState(() => {
    if (cash < 10_000) return ''
    const initial = Math.min(cash, Math.max(10_000, Math.floor(cash * 0.5)))
    return entryMode === 'qty' && entryPrice > 0
      ? formatQtyForInput((initial * leverage) / entryPrice)
      : formatNumericInput(String(initial), { allowDecimal: false })
  })
  const parsed = parseNumericInput(entryInput) ?? NaN
  const rawStake =
    !Number.isFinite(parsed) || parsed <= 0
      ? 0
      : entryMode === 'amount'
        ? Math.floor(parsed)
        : (parsed * entryPrice) / leverage
  const stake =
    entryMode === 'amount'
      ? rawStake
      : rawStake <= cash + 1 && Math.round(rawStake) > cash
        ? cash
        : Math.round(rawStake)
  const canPreview =
    selectedRoom.status === 'active' &&
    cash >= 10_000 &&
    Number.isSafeInteger(stake) &&
    stake >= 10_000 &&
    stake <= cash &&
    Number.isFinite(entryPrice) &&
    entryPrice > 0

  const estQty = canPreview && entryPrice > 0 ? (stake * leverage) / entryPrice : 0
  let inputError: string | null = null
  if (cash < 10_000) inputError = `최소 진입금(1만${CURRENCY_UNIT}) 이상 잔고가 필요합니다.`
  else if (entryInput.trim() === '' || !Number.isFinite(parsed) || parsed <= 0) inputError = '진입할 금액이나 수량을 입력해 주세요.'
  else if (stake < 10_000) inputError = `최소 진입금은 1만${CURRENCY_UNIT}입니다.`
  else if (stake > cash) inputError = `주문 가능 잔고(${formatBean(cash)})를 초과했습니다.`

  const switchMode = (nextMode: 'amount' | 'qty') => {
    if (nextMode === entryMode) return
    setEntryMode(nextMode)
    if (Number.isFinite(parsed) && parsed > 0 && entryPrice > 0) {
      if (nextMode === 'qty') {
        setEntryInput(formatQtyForInput((parsed * leverage) / entryPrice))
      } else {
        setEntryInput(formatNumericInput(String(Math.round((parsed * entryPrice) / leverage)), { allowDecimal: false }))
      }
    }
  }

  const fillQuickPct = (frac: number) => {
    if (cash < 10_000 || entryPrice <= 0) return
    const amt = frac >= 1 ? cash : Math.min(cash, Math.max(10_000, Math.floor(cash * frac)))
    setEntryInput(
      entryMode === 'qty'
        ? formatQtyForInput((amt * leverage) / entryPrice)
        : formatNumericInput(String(amt), { allowDecimal: false })
    )
  }

  return (
    <BottomSheet label="포지션 진입" onClose={onClose} className="entry-sheet" onContentClick={() => setLevDropdownOpen(false)}>
      <div className="order-sheet-head entry-sheet-head">
        <SheetTitle coin={selectedCoin} title="종목 진입" />
        <div className="entry-head-right" onClick={e => e.stopPropagation()}>
          <div className="lev-dropdown-wrap">
            <button
              type="button"
              className={`lev-pill lev-${leverage}`}
              aria-haspopup="listbox"
              aria-expanded={levDropdownOpen}
              onClick={() => setLevDropdownOpen(prev => !prev)}
            >
              <span>{leverage}배</span>
              <ChevronDownIcon size={12} />
            </button>
            {levDropdownOpen && (
              <div className="lev-dropdown-menu" role="listbox" aria-label="변동 배율 선택">
                {LEVERAGE_OPTIONS.map(opt => (
                  <button
                    key={opt}
                    type="button"
                    role="option"
                    aria-selected={leverage === opt}
                    className={`lev-option${leverage === opt ? ' active' : ''}`}
                    onClick={() => {
                      triggerTap()
                      if (entryMode === 'qty' && Number.isFinite(rawStake) && rawStake > 0 && entryPrice > 0) {
                        setEntryInput(formatQtyForInput((Math.min(cash, rawStake) * opt) / entryPrice))
                      }
                      setLeverage(opt)
                      setLevDropdownOpen(false)
                    }}
                  >
                    <span className={`lev-chip lev-${opt}`}>{opt}배</span>
                    <span className="lev-opt-note">{LEV_META[opt].note}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
          <button
            type="button"
            className="order-close-btn"
            onClick={onClose}
          >
            닫기
          </button>
        </div>
      </div>

      <div className="entry-sheet-body">
        <div className="entry-price-balance tabular">
          <div className="entry-price-col">
            <span className="entry-sub-label">현재가</span>
            <div className="entry-price-main">
              <strong>{formatPriceBean(entryPrice)}</strong>
              <span className={`entry-live-pct ${livePct >= 0 ? 'up' : 'down'}`}>
                {formatSignedPercent(livePct)}
              </span>
            </div>
          </div>
          <div className="entry-cash-col">
            <span className="entry-sub-label">주문 가능</span>
            <span className="entry-cash-pill">{formatBean(cash)}</span>
          </div>
        </div>

        {canRescue && onOpenRescue && (
          <div className="entry-rescue-strip">
            <span>주문 가능 콩이 부족해요 (최소 1만{CURRENCY_UNIT})</span>
            <button
              type="button"
              className="entry-rescue-btn"
              onClick={() => {
                onClose()
                onOpenRescue()
              }}
            >
              무료 콩 받기
            </button>
          </div>
        )}

        <div className="entry-order-box">
          <div className="entry-order-top">
            <div className="entry-mode-seg" role="tablist" aria-label="주문 입력 방식">
              <button
                type="button"
                role="tab"
                aria-selected={entryMode === 'amount'}
                className={`entry-mode-btn${entryMode === 'amount' ? ' active' : ''}`}
                onClick={() => switchMode('amount')}
              >
                금액 ({CURRENCY_UNIT})
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={entryMode === 'qty'}
                className={`entry-mode-btn${entryMode === 'qty' ? ' active' : ''}`}
                onClick={() => switchMode('qty')}
              >
                수량 (개)
              </button>
            </div>
            <span className="entry-conv tabular">
              {canPreview
                ? entryMode === 'amount'
                  ? `약 ${estQty.toLocaleString('ko-KR', { maximumFractionDigits: 2 })}개 · 노출 ${formatBean(stake * leverage)}`
                  : `진입금 ${formatBean(stake)} · 노출 ${formatBean(stake * leverage)}`
                : '-'}
            </span>
          </div>

          <div className={`entry-input-wrap${inputError ? ' invalid' : ''}`}>
            <input
              type="text"
              inputMode={entryMode === 'amount' ? 'numeric' : 'decimal'}
              value={entryInput}
              onChange={e => {
                const el = e.target
                const { value, cursor } = applyFormattedInputChange(
                  entryInput,
                  el.value,
                  el.selectionStart,
                  { allowDecimal: entryMode === 'qty' }
                )
                setEntryInput(value)
                if (cursor !== null) {
                  requestAnimationFrame(() => {
                    if (document.activeElement === el) {
                      el.setSelectionRange(cursor, cursor)
                    }
                  })
                }
              }}
              placeholder={entryMode === 'amount' ? '예: 250,000' : '예: 100'}
              aria-label={entryMode === 'amount' ? '진입 금액 입력' : '진입 수량 입력'}
            />
            <span className="entry-input-unit">{entryMode === 'amount' ? CURRENCY_UNIT : '개'}</span>
            {entryInput && (
              <button
                type="button"
                className="entry-clear-btn"
                aria-label="입력 지우기"
                onClick={() => setEntryInput('')}
              >
                ×
              </button>
            )}
          </div>

          <div className="entry-quick-row">
            {[
              { label: '10%', frac: 0.1 },
              { label: '25%', frac: 0.25 },
              { label: '50%', frac: 0.5 },
              { label: '최대', frac: 1 }
            ].map(opt => (
              <button
                key={opt.label}
                type="button"
                className="entry-quick-btn"
                disabled={cash < 10_000}
                onClick={() => fillQuickPct(opt.frac)}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {canPreview ? (
          <div className="entry-preview-grid tabular">
            <EntryPreview side="long" stake={stake} price={entryPrice} leverage={leverage} />
            <EntryPreview side="short" stake={stake} price={entryPrice} leverage={leverage} />
          </div>
        ) : (
          <div className="entry-risk-note warn">
            {inputError}
          </div>
        )}

        {disabledReason && (
          <div className="entry-risk-note warn">
            {disabledReason}
          </div>
        )}

        <div className="entry-risk-note">
          최대 손실: 진입금 전액 · 다른 종목 및 남은 {CURRENCY_UNIT} 유지
        </div>

        <div className="dock-row">
          <button
            type="button"
            className="btn-long"
            disabled={!canPreview || isBlocked}
            onClick={() => handleEnter(selectedCoin.id, 'long', stake)}
          >
            {pending ? '처리 중...' : COPY.longBtn}
            <small>
              {disabledReason
                ? disabledReason
                : selectedRoom.phase === 'countdown'
                  ? COPY.countdownEntrySub
                  : `${leverage}배 · ${COPY.longEntrySub}`}
            </small>
          </button>
          <button
            type="button"
            className="btn-short"
            disabled={!canPreview || isBlocked}
            onClick={() => handleEnter(selectedCoin.id, 'short', stake)}
          >
            {pending ? '처리 중...' : COPY.shortBtn}
            <small>{disabledReason ?? `${leverage}배 · ${selectedCoin.delistable ? COPY.shortBtnSub : '하락 시 배율 수익'}`}</small>
          </button>
        </div>
      </div>
    </BottomSheet>
  )
}
