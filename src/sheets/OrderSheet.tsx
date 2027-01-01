import { useState } from 'react'
import { type CoinDef } from '../coins'
import { calcPositionValue, type Position, type RoomState } from '../engine'
import { CURRENCY_UNIT, formatPriceBean, formatSignedPercent } from '../currency'
import {
  applyFormattedInputChange,
  formatNumericInput,
  formatOrderPriceForInput,
  formatSignedBean,
  parseOrderInput
} from '../uiFormat'
import { BottomSheet, SheetTitle } from './BottomSheet'

const TP_PRESETS = [5, 10, 25, 50]
const SL_PRESETS = [3, 5, 10, 20]

function roundOrderPrice(price: number): number {
  if (price >= 1000) return Math.round(price)
  if (price >= 100) return Math.round(price * 10) / 10
  return Math.round(price * 100) / 100
}

type Props = {
  selectedCoin: CoinDef
  selectedRoom: RoomState
  displayedPrice?: number
  selectedPos: Position
  pending?: boolean
  disabledReason?: string | null
  handleSaveOrders: (tp: string, sl: string) => boolean | Promise<boolean>
  handleClearAllOrders: () => boolean | Promise<boolean>
  onClose: () => void
}

export function OrderSheet({
  selectedCoin,
  selectedRoom,
  displayedPrice,
  selectedPos,
  pending = false,
  disabledReason = null,
  handleSaveOrders,
  handleClearAllOrders,
  onClose
}: Props) {
  const initialPrice = (price?: number | null) => formatOrderPriceForInput(price)
  const [tpInput, setTpInput] = useState(() => initialPrice(selectedPos.takeProfitPrice))
  const [slInput, setSlInput] = useState(() => initialPrice(selectedPos.stopLossPrice))
  const rawPrice = displayedPrice ?? selectedCoin.basePrice * selectedRoom.mult
  const isBlocked = pending || !!disabledReason
  const revertInputs = () => {
    setTpInput(initialPrice(selectedPos.takeProfitPrice))
    setSlInput(initialPrice(selectedPos.stopLossPrice))
  }
  const onSaveClick = async () => {
    const ok = await handleSaveOrders(tpInput, slInput)
    if (!ok) revertInputs()
  }
  const onClearClick = async () => {
    const ok = await handleClearAllOrders()
    if (!ok) revertInputs()
  }
  const isShort = selectedPos.side === 'short'
  const liqPrice = selectedPos.liquidationPrice
  const tpNum = parseOrderInput(tpInput)
  const slNum = parseOrderInput(slInput)
  const previewOf = (price: number | null | 'invalid') => {
    if (price === null || price === 'invalid' || price <= 0) return null
    const pnl = calcPositionValue(selectedPos, price / selectedCoin.basePrice) - selectedPos.stake
    const pct = (pnl / Math.max(1, selectedPos.stake)) * 100
    return { pnl, pct }
  }
  const tpPreview = previewOf(tpNum)
  const slPreview = previewOf(slNum)
  const slCrossesLiq =
    liqPrice !== null &&
    typeof slNum === 'number' &&
    (isShort ? slNum >= liqPrice : slNum <= liqPrice)

  return (
    <BottomSheet label="자동 청산 예약 (TP/SL)" onClose={onClose}>
      <div className="order-sheet-head">
        <SheetTitle coin={selectedCoin} title="자동 청산 예약 (TP/SL)" detail={`${selectedPos.side === 'long' ? '롱' : '공매도'} ${selectedPos.leverage}배`} />
        <button type="button" className="order-close-btn" onClick={onClose}>
          닫기
        </button>
      </div>

      <div className="order-sheet-meta tabular">
        <span>현재가 {formatPriceBean(rawPrice)}</span>
        <span>평단 {formatPriceBean(selectedPos.avgEntryPrice)}</span>
        {liqPrice !== null && (
          <span className="color-warn">청산 {formatPriceBean(liqPrice)}</span>
        )}
      </div>

      <div className="order-sheet-guide">
        {isShort
          ? `공매도(${selectedPos.leverage}배): 손절가(SL)는 현재가와 청산가(${formatPriceBean(liqPrice!)}) 사이여야 합니다.`
          : liqPrice !== null
            ? `롱(${selectedPos.leverage}배): 손절가(SL)는 청산가(${formatPriceBean(liqPrice)})와 현재가 사이여야 합니다.`
            : `롱(1배): 손절가(SL)는 0${CURRENCY_UNIT} 초과·현재가 미만이어야 합니다.`}
        {!isShort && selectedCoin.delistable && ' 상폐 시 설정가의 97%로 정산되며 청산선에 닿으면 전액 손실이 날 수 있습니다.'}
      </div>

      <div className="order-field">
        <div className="order-field-head">
          <span className="order-label tp">익절가 (TP)</span>
          {tpPreview && (
            <span className={`tabular order-preview ${tpPreview.pnl >= 0 ? 'color-up' : 'color-down'}`}>
              예상 {formatSignedBean(tpPreview.pnl)} ({formatSignedPercent(tpPreview.pct)})
            </span>
          )}
        </div>
        <div className="order-input-row">
          <input
            type="text"
            inputMode="decimal"
            disabled={isBlocked}
            value={tpInput}
            onChange={e => {
              const el = e.target
              const { value, cursor } = applyFormattedInputChange(
                tpInput,
                el.value,
                el.selectionStart,
                { allowDecimal: true }
              )
              setTpInput(value)
              if (cursor !== null) {
                requestAnimationFrame(() => {
                  if (document.activeElement === el) {
                    el.setSelectionRange(cursor, cursor)
                  }
                })
              }
            }}
            placeholder={isShort ? '현재가보다 낮은 가격' : '현재가보다 높은 가격'}
          />
          <span className="order-unit">{CURRENCY_UNIT}</span>
          <button type="button" className="order-clear-btn" disabled={isBlocked} onClick={() => setTpInput('')}>
            해제
          </button>
        </div>
        <div className="order-preset-row">
          {TP_PRESETS.map(p => {
            const target = roundOrderPrice(rawPrice * (isShort ? 1 - p / 100 : 1 + p / 100))
            const invalidTarget =
              !Number.isFinite(target) || target <= 0 || (isShort ? target >= rawPrice : target <= rawPrice)
            return (
              <button
                key={p}
                type="button"
                className="order-preset-btn tp tabular"
                disabled={invalidTarget}
                onClick={() => setTpInput(formatNumericInput(String(target), { allowDecimal: true }))}
              >
                {isShort ? `-${p}%` : `+${p}%`}
              </button>
            )
          })}
        </div>
      </div>

      <div className="order-field">
        <div className="order-field-head">
          <span className="order-label sl">손절가 (SL)</span>
          {slPreview && (
            <span className={`tabular order-preview ${slPreview.pnl >= 0 ? 'color-up' : 'color-down'}`}>
              예상 {formatSignedBean(slPreview.pnl)} ({formatSignedPercent(slPreview.pct)})
            </span>
          )}
        </div>
        <div className="order-input-row">
          <input
            type="text"
            inputMode="decimal"
            disabled={isBlocked}
            value={slInput}
            onChange={e => {
              const el = e.target
              const { value, cursor } = applyFormattedInputChange(
                slInput,
                el.value,
                el.selectionStart,
                { allowDecimal: true }
              )
              setSlInput(value)
              if (cursor !== null) {
                requestAnimationFrame(() => {
                  if (document.activeElement === el) {
                    el.setSelectionRange(cursor, cursor)
                  }
                })
              }
            }}
            placeholder={isShort ? '현재가보다 높은 가격' : '현재가보다 낮은 가격'}
          />
          <span className="order-unit">{CURRENCY_UNIT}</span>
          <button type="button" className="order-clear-btn" disabled={isBlocked} onClick={() => setSlInput('')}>
            해제
          </button>
        </div>
        <div className="order-preset-row">
          {SL_PRESETS.map(p => {
            const target = roundOrderPrice(rawPrice * (isShort ? 1 + p / 100 : 1 - p / 100))
            const crossesLiq =
              liqPrice !== null && (isShort ? target >= liqPrice : target <= liqPrice)
            const wrongSide =
              !Number.isFinite(target) || target <= 0 || (isShort ? target <= rawPrice : target >= rawPrice)
            return (
              <button
                key={p}
                type="button"
                className="order-preset-btn sl tabular"
                disabled={crossesLiq || wrongSide}
                onClick={() => setSlInput(formatNumericInput(String(target), { allowDecimal: true }))}
              >
                {isShort ? `+${p}%` : `-${p}%`}
              </button>
            )
          })}
        </div>
        {slCrossesLiq && liqPrice !== null && (
          <div className="order-warn">
            {isShort
              ? `공매도 손절가는 청산가(${formatPriceBean(liqPrice)})보다 낮아야 저장됩니다.`
              : `롱 손절가는 청산가(${formatPriceBean(liqPrice)})보다 높아야 저장됩니다.`}
          </div>
        )}
      </div>

      <div className="order-sheet-actions">
        <button type="button" className="secondary-btn" disabled={isBlocked} onClick={() => void onClearClick()}>
          전체 해제
        </button>
        <button type="button" className="order-save-btn" disabled={isBlocked} onClick={() => void onSaveClick()}>
          {pending ? '저장 중...' : disabledReason ?? '저장'}
        </button>
      </div>
    </BottomSheet>
  )
}
