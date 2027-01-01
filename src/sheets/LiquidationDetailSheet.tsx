import { COIN_BY_ID } from '../coins'
import { CURRENCY_UNIT, formatBean, formatPriceBean } from '../currency'
import { type LiquidationNotice } from '../liquidationPopup'
import { formatChatTimeHHMM } from '../marketSync'
import { formatSignedBean } from '../uiFormat'
import { AssetBadge } from '../Icons'
import { BottomSheet } from './BottomSheet'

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
  const sideLabel = notice.side === 'short' ? '공매도' : '롱'
  const levLabel = notice.leverage != null ? `${sideLabel} ${notice.leverage}배` : sideLabel
  const timeStr = formatChatTimeHHMM(notice.createdAtMs)

  return (
    <BottomSheet label="강제 청산 상세" onClose={onClose} className="liq-detail-sheet">
      <div className="order-sheet-head">
        <div className="sheet-title-block">
          <span className="alert-badge tone-red">청산</span>
          <strong className="sheet-action-title">강제 청산 상세 내역</strong>
        </div>
        <button type="button" className="order-close-btn" onClick={onClose}>
          닫기
        </button>
      </div>

      <div className="liq-detail-grid tabular">
        <div className="liq-detail-row">
          <span>종목</span>
          <strong className="asset-badge-inline">
            {coin && <AssetBadge coin={coin} size={16} />}
            <span>{coin ? coin.name : notice.coinName}</span>
            {coin && <span className="muted-text liq-detail-ticker">{coin.ticker}</span>}
          </strong>
        </div>
        <div className="liq-detail-row">
          <span>방향 · 배율</span>
          <strong className={notice.side === 'long' ? 'color-up' : 'color-down'}>{levLabel}</strong>
        </div>
        <div className="liq-detail-row">
          <span>청산가</span>
          <strong>{notice.price != null ? formatPriceBean(notice.price) : '-'}</strong>
        </div>
        <div className="liq-detail-row">
          <span>투입 증거금</span>
          <strong>{notice.marginBeans > 0 ? formatBean(notice.marginBeans) : `0${CURRENCY_UNIT}`}</strong>
        </div>
        <div className="liq-detail-row">
          <span>실현 손익</span>
          <strong className={notice.pnl >= 0 ? 'color-up' : 'color-down'}>
            {formatSignedBean(notice.pnl)}
          </strong>
        </div>
        {timeStr && (
          <div className="liq-detail-row">
            <span>체결 시각</span>
            <strong>{timeStr}</strong>
          </div>
        )}
      </div>

      <div className="dock-row liq-detail-actions">
        <button
          type="button"
          className="btn-action-half"
          onClick={() => onGoToPositionHistory(notice.coinId)}
        >
          <span className="act-title">내 포지션 이력 보기</span>
        </button>
        {isBankrupt && (
          <button
            type="button"
            className="btn-long"
            onClick={onOpenRescue}
          >
            무료 콩 받기
          </button>
        )}
      </div>
    </BottomSheet>
  )
}
