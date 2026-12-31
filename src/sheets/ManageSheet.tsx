import { ScaleInControls } from '../ScaleInControls'
import { type CoinDef } from '../coins'
import { COPY } from '../copy'
import { calcPositionValue, type Position, type RoomState, type TradeSide } from '../engine'
import { formatBean, formatPriceBean, formatSignedPercent } from '../currency'
import { getRoomLivePrice } from '../chartUtils'
import { TargetOrderIcon } from '../Icons'
import { formatSignedBean } from '../uiFormat'
import { BottomSheet, SheetTitle } from './BottomSheet'

type Props = {
  selectedCoin: CoinDef
  selectedRoom: RoomState
  selectedPos: Position
  cash: number
  handleScaleIn: (coinId: string, side: TradeSide, ratio: number) => void
  handleExit: (coinId: string, fraction: 0.5 | 1) => void
  openOrderSheet: () => void
  onClose: () => void
}

export function ManageSheet({
  selectedCoin,
  selectedRoom,
  selectedPos,
  cash,
  handleScaleIn,
  handleExit,
  openOrderSheet,
  onClose
}: Props) {
  const curPrice = getRoomLivePrice(selectedRoom, selectedCoin.basePrice)
  const liveVal = calcPositionValue(selectedPos, selectedRoom.mult)
  const pnl = liveVal - selectedPos.stake
  const pct = (pnl / Math.max(1, selectedPos.stake)) * 100
  const hasOrder = selectedPos.takeProfitPrice != null || selectedPos.stopLossPrice != null
  const isProfit = pnl >= 0

  return (
    <BottomSheet label="포지션 관리" onClose={onClose}>
      <div className="order-sheet-head">
        <SheetTitle coin={selectedCoin} title="포지션 관리" />
        <button type="button" className="order-close-btn" onClick={onClose}>
          닫기
        </button>
      </div>

      <div className={`manage-hero-card tabular ${isProfit ? 'up' : 'down'}`}>
        <div className="manage-hero-top">
          <span className={`pos-side-badge ${selectedPos.side}`}>
            {selectedPos.side === 'long' ? '롱' : '공매도'} {selectedPos.leverage}배
          </span>
          <div className="pos-pnl-col">
            <strong className={`manage-pnl-big ${isProfit ? 'up' : 'down'}`}>
              {formatSignedBean(pnl)}
            </strong>
            <span className={`pos-pnl-pill ${isProfit ? 'up' : 'down'}`}>
              {formatSignedPercent(pct)}
            </span>
          </div>
        </div>
        <div className="manage-hero-metrics">
          <div className="pos-metric-box">
            <span className="pos-metric-label">평균 진입가</span>
            <strong>{formatPriceBean(selectedPos.avgEntryPrice)}</strong>
          </div>
          <div className="pos-metric-box">
            <span className="pos-metric-label">총 진입금</span>
            <strong>{formatBean(selectedPos.stake)}</strong>
          </div>
          <div className="pos-metric-box">
            <span className="pos-metric-label">강제 청산가</span>
            <strong className={selectedPos.liquidationPrice != null ? 'color-warn' : 'muted-text'}>
              {selectedPos.liquidationPrice != null ? formatPriceBean(selectedPos.liquidationPrice) : '없음'}
            </strong>
          </div>
        </div>
      </div>

      <div className="scale-card-inner">
        <ScaleInControls
          position={selectedPos}
          price={curPrice}
          cash={cash}
          onScaleIn={ratio => handleScaleIn(selectedCoin.id, selectedPos.side, ratio)}
        />
      </div>

      <button
        type="button"
        className={`auto-order-row${hasOrder ? ' active' : ''}`}
        onClick={openOrderSheet}
      >
        <span className="auto-order-icon">
          <TargetOrderIcon size={18} />
        </span>
        <div className="auto-order-copy">
          <strong>자동 청산 예약 (TP/SL)</strong>
          <span className="tabular">
            {hasOrder
              ? [
                  selectedPos.takeProfitPrice != null ? `익절 ${formatPriceBean(selectedPos.takeProfitPrice)}` : null,
                  selectedPos.stopLossPrice != null ? `손절 ${formatPriceBean(selectedPos.stopLossPrice)}` : null
                ]
                  .filter(Boolean)
                  .join(' · ')
              : '원하는 가격에 자동 익절·손절 설정'}
          </span>
        </div>
        <span className="row-chevron">›</span>
      </button>

      <div className="dock-row">
        <button
          type="button"
          className="btn-action-half"
          onClick={() => handleExit(selectedCoin.id, 0.5)}
        >
          <span className="act-title">{pnl >= 0 ? '50% 반익절' : '50% 정리'}</span>
          <small>{pnl >= 0 ? COPY.exitHalfProfitSub : COPY.exitHalfLossSub}</small>
        </button>
        <button
          type="button"
          className="btn-action-close"
          onClick={() => handleExit(selectedCoin.id, 1)}
        >
          <span className="act-title">{COPY.exitAllBtn}</span>
          <small>{COPY.exitAllSub}</small>
        </button>
      </div>
    </BottomSheet>
  )
}
