import { COIN_BY_ID } from '../coins'
import { CURRENCY_UNIT, formatBean, formatPriceBean } from '../currency'
import { type LiquidationNotice } from '../liquidationPopup'
import { formatChatTimeHHMM } from '../marketSync'
import { formatSignedBean } from '../uiFormat'
import { BottomSheet, ModalHeader } from './BottomSheet'

type Props = {
  notice: LiquidationNotice
  isBankrupt: boolean
  onGoToPositionHistory: (coinId: string) => void
  onOpenRescue: () => void
  onClose: () => void
}

export function LiquidationDetailSheet({
  notice,
  isBankrupt,
  onGoToPositionHistory,
  onOpenRescue,
  onClose
}: Props) {
  const coin = COIN_BY_ID[notice.coinId]
  const displayName = coin ? coin.name : notice.coinName
  const sideLabel = notice.side === 'short' ? '공매도' : '롱'
  const levLabel = notice.leverage != null ? `${sideLabel} ${notice.leverage}배` : sideLabel
  const timeStr = formatChatTimeHHMM(notice.createdAtMs)

  return (
    <BottomSheet label="강제 청산 상세" onClose={onClose} className="liq-detail-sheet">
      <ModalHeader
        title={`${displayName} 포지션이 청산됐어요`}
        subtitle="강제 청산가에 도달해 포지션이 자동 종료됐어요"
        onClose={onClose}
      />

      <div className="modal-summary-list">
        <div className="modal-kv-row">
          <span className="modal-kv-label">방향 · 배율</span>
          <span className="modal-kv-val">
            <span className="modal-tint-badge danger">청산</span>
            <span className={notice.side === 'long' ? 'color-up' : 'color-down'}>{levLabel}</span>
          </span>
        </div>
        <div className="modal-kv-row">
          <span className="modal-kv-label">청산가</span>
          <span className="modal-kv-val">{notice.price != null ? formatPriceBean(notice.price) : '-'}</span>
        </div>
        <div className="modal-kv-row">
          <span className="modal-kv-label">투입 증거금</span>
          <span className="modal-kv-val">{notice.marginBeans > 0 ? formatBean(notice.marginBeans) : `0${CURRENCY_UNIT}`}</span>
        </div>
        <div className="modal-kv-row">
          <span className="modal-kv-label">확정 손익</span>
          <span className={`modal-kv-val ${notice.pnl >= 0 ? 'color-up' : 'color-down'}`}>
            {formatSignedBean(notice.pnl)}
          </span>
        </div>
        {timeStr && (
          <div className="modal-kv-row">
            <span className="modal-kv-label">체결 시각</span>
            <span className="modal-kv-val">{timeStr}</span>
          </div>
        )}
      </div>

      <div className="modal-cta-stack">
        {isBankrupt ? (
          <>
            <button type="button" className="modal-primary-btn" onClick={onOpenRescue}>
              무료 콩 충전하기
            </button>
            <div className="modal-text-links">
              <button
                type="button"
                className="modal-text-link"
                onClick={() => onGoToPositionHistory(notice.coinId)}
              >
                내 포지션 이력 보기
              </button>
              <button type="button" className="modal-text-link" onClick={onClose}>
                닫기
              </button>
            </div>
          </>
        ) : (
          <>
            <button type="button" className="modal-primary-btn" onClick={onClose}>
              확인
            </button>
            <div className="modal-text-links">
              <button
                type="button"
                className="modal-text-link"
                onClick={() => onGoToPositionHistory(notice.coinId)}
              >
                내 포지션 이력 보기
              </button>
            </div>
          </>
        )}
      </div>
    </BottomSheet>
  )
}
