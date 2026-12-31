import { ScaleInControls } from '../ScaleInControls'
import { type CoinDef, COIN_BY_ID } from '../coins'
import { type TradeReceiptDto } from '../api'
import { receiptToHistoryRow } from '../tradingAdapter'
import {
  calcLiquidationPrice,
  calcPositionValue,
  type Position,
  type RoomState,
  type Leverage,
  type MarketState,
  type TradeSide
} from '../engine'
import { CURRENCY_UNIT, formatBean, formatPriceBean, formatSignedPercent } from '../currency'
import { getRoomLivePrice } from '../chartUtils'
import { AlertTriangleIcon, TargetOrderIcon } from '../Icons'
import { formatSignedBean } from '../uiFormat'

export type OrderFilter = 'all' | 'entry' | 'exit'

type Props = {
  m: MarketState
  selectedCoin: CoinDef
  selectedRoom: RoomState
  displayedPrice?: number
  selectedPos: Position | undefined
  isSelectedDelisted: boolean
  isServerMode?: boolean
  serverRecentTrades?: TradeReceiptDto[]
  orderDisabled?: boolean
  orderFilter: OrderFilter
  setOrderFilter: (filter: OrderFilter) => void
  posDetailsOpen: boolean
  setPosDetailsOpen: React.Dispatch<React.SetStateAction<boolean>>
  handleScaleIn: (coinId: string, side: TradeSide, ratio: number) => void
  openOrderSheet: () => void
}

export function PositionTab({
  m,
  selectedCoin,
  selectedRoom,
  displayedPrice,
  selectedPos,
  isSelectedDelisted,
  isServerMode = false,
  serverRecentTrades = [],
  orderDisabled = false,
  orderFilter,
  setOrderFilter,
  posDetailsOpen,
  setPosDetailsOpen,
  handleScaleIn,
  openOrderSheet
}: Props) {
  return (
    <div className="tab-scroll-panel">
      {selectedPos && !isSelectedDelisted ? (
        (() => {
          const curPrice = displayedPrice ?? getRoomLivePrice(selectedRoom, selectedCoin.basePrice)
          const liveVal = calcPositionValue(selectedPos, displayedPrice == null ? selectedRoom.mult : curPrice / selectedCoin.basePrice)
          const pnl = liveVal - selectedPos.stake
          const pct = (pnl / Math.max(1, selectedPos.stake)) * 100
          const isProfit = pct >= 0
          const liqPrice =
            selectedPos.liquidationPrice ??
            calcLiquidationPrice(selectedPos.side, selectedPos.avgEntryPrice, selectedPos.leverage)
          const liqDistPct =
            liqPrice != null && curPrice > 0 ? ((liqPrice - curPrice) / curPrice) * 100 : null
          const notional = selectedPos.stake * selectedPos.leverage
          return (
            <>
              <div className={`pos-hero-card tabular ${isProfit ? 'up' : 'down'}${selectedPos.inDanger ? ' in-danger' : ''}`}>
                <div className="pos-hero-top">
                  <div className="pos-hero-badges">
                    <span className={`pos-side-badge ${selectedPos.side}`}>
                      {selectedPos.side === 'long' ? '롱' : '공매도'} {selectedPos.leverage}배
                    </span>
                    {selectedPos.inDanger && (
                      <span className="pos-danger-pill">
                        <AlertTriangleIcon size={10} />
                        청산 임박
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    className="pos-toggle-btn"
                    aria-expanded={posDetailsOpen}
                    onClick={() => setPosDetailsOpen(prev => !prev)}
                  >
                    {posDetailsOpen ? '접기 ▴' : '상세 ▾'}
                  </button>
                </div>

                <div className="pos-hero-val-row">
                  <div className="pos-val-col">
                    <span className="pos-metric-label">현재 평가액</span>
                    <strong className="pos-eval-big">{formatBean(liveVal)}</strong>
                  </div>
                  <div className="pos-pnl-col">
                    <strong className={`pos-pnl-big ${isProfit ? 'up' : 'down'}`}>
                      {formatSignedBean(pnl)}
                    </strong>
                    <span className={`pos-pnl-pill ${isProfit ? 'up' : 'down'}`}>
                      {formatSignedPercent(pct)}
                    </span>
                  </div>
                </div>

                <div className="pos-hero-metrics">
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
                    <strong className={liqPrice != null ? (selectedPos.inDanger ? 'color-up' : 'color-warn') : 'muted-text'}>
                      {liqPrice != null ? formatPriceBean(liqPrice) : '없음'}
                    </strong>
                    {liqPrice != null && liqDistPct != null && (
                      <small className={selectedPos.inDanger ? 'color-up' : 'color-warn'}>
                        {formatSignedPercent(liqDistPct)}
                      </small>
                    )}
                  </div>
                </div>

                {posDetailsOpen && (
                  <div className="pos-extra-grid">
                    <div>
                      <span>노출 수량</span>
                      <strong>{selectedPos.quantity.toLocaleString('ko-KR', { maximumFractionDigits: 2 })}개</strong>
                    </div>
                    <div>
                      <span>총 노출액</span>
                      <strong>{formatBean(notional)}</strong>
                    </div>
                    <div>
                      <span>주문 가능 {CURRENCY_UNIT}</span>
                      <strong>{formatBean(m.player.cash)}</strong>
                    </div>
                  </div>
                )}
              </div>

              <div className="panel-card scale-panel">
                <ScaleInControls
                  position={selectedPos}
                  price={curPrice}
                  cash={m.player.cash}
                  disabled={orderDisabled}
                  onScaleIn={ratio => handleScaleIn(selectedCoin.id, selectedPos.side, ratio)}
                />
              </div>
            </>
          )
        })()
      ) : (
        <div className="panel-card empty-pos-card">
          <strong>현재 보유 중인 포지션이 없습니다</strong>
          <p>하단의 진입하기 버튼으로 상승(롱) 또는 하락(공매도) 포지션에 참여해 보세요.</p>
        </div>
      )}

      {/* Prominent Auto-Order Row */}
      <button
        type="button"
        className={`auto-order-row${selectedPos?.takeProfitPrice != null || selectedPos?.stopLossPrice != null ? ' active' : ''}`}
        disabled={orderDisabled}
        onClick={openOrderSheet}
      >
        <span className="auto-order-icon">
          <TargetOrderIcon size={18} />
        </span>
        <div className="auto-order-copy">
          <strong>자동 청산 예약 (TP/SL)</strong>
          <span className="tabular">
            {selectedPos && (selectedPos.takeProfitPrice != null || selectedPos.stopLossPrice != null)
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

      {/* Order History with Filter */}
      <div className="panel-card">
        <div className="panel-head-row">
          <h3>주문 내역</h3>
          <div className="mini-filter-group">
            {[
              { id: 'all', label: '전체' },
              { id: 'entry', label: '진입' },
              { id: 'exit', label: '청산' }
            ].map(f => (
              <button
                key={f.id}
                type="button"
                className={`mini-filter-btn${orderFilter === f.id ? ' active' : ''}`}
                onClick={() => setOrderFilter(f.id as OrderFilter)}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>
        {(() => {
          type HistoryRow = {
            id: string
            type: 'entry' | 'exit'
            side: TradeSide
            leverage: Leverage
            price: number
            stake: number
            pnl?: number
            statusLabel: string
            frozenAtHalt?: boolean
          }
          const rows: HistoryRow[] = []
          if (selectedPos) {
            rows.push({
              id: 'open-pos',
              type: 'entry',
              side: selectedPos.side,
              leverage: selectedPos.leverage,
              price: selectedPos.avgEntryPrice,
              stake: selectedPos.stake,
              statusLabel: '보유 중'
            })
          }
          if (isServerMode) {
            for (const receipt of serverRecentTrades) {
              if (receipt.coinId !== selectedCoin.id) continue
              const converted = receiptToHistoryRow(receipt, id => COIN_BY_ID[id]?.name ?? id)
              if (converted.kind === 'rescue' || !converted.side || !converted.leverage) continue
              rows.push({
                id: converted.id,
                type: converted.kind,
                side: converted.side,
                leverage: converted.leverage,
                price: converted.price ?? selectedCoin.basePrice,
                stake: converted.marginBeans,
                pnl: converted.pnl,
                frozenAtHalt: converted.frozenAtHalt,
                statusLabel: converted.statusLabel
              })
            }
          } else {
            for (const lg of m.player.tradeLog.filter(l => l.coinId === selectedCoin.id)) {
              const base = COIN_BY_ID[lg.coinId]?.basePrice ?? selectedCoin.basePrice
              rows.push({
                id: `${lg.id}-exit`,
                type: 'exit',
                side: lg.side,
                leverage: lg.leverage,
                price: base * lg.exitMult,
                stake: lg.stake,
                pnl: lg.pnl,
                frozenAtHalt: lg.frozenAtHalt,
                statusLabel: lg.frozenAtHalt
                  ? '거래정지 동결'
                  : lg.result === 'rug'
                    ? '상장폐지'
                    : lg.result === 'liq'
                      ? '강제 청산'
                      : '청산 완료'
              })
              rows.push({
                id: `${lg.id}-entry`,
                type: 'entry',
                side: lg.side,
                leverage: lg.leverage,
                price: base * lg.entryMult,
                stake: lg.stake,
                statusLabel: '진입'
              })
            }
          }
          const filtered = orderFilter === 'all' ? rows : rows.filter(r => r.type === orderFilter)
          if (filtered.length === 0) {
            return <div className="muted-empty center-pad">표시할 주문 내역이 없습니다.</div>
          }
          return filtered.slice(0, 14).map(row => (
            <div key={row.id} className="order-history-row tabular">
              <div className="order-history-left">
                <span className={`hist-type-tag ${row.type} ${row.side}`}>
                  {row.type === 'entry' ? '진입' : '청산'} · {row.side === 'long' ? '롱' : '공매도'} {row.leverage}배
                </span>
                <span className="muted-text">{row.statusLabel}</span>
              </div>
              <div className="order-history-right">
                <strong>
                  {row.statusLabel === '상장폐지' && !row.frozenAtHalt
                    ? `0${CURRENCY_UNIT}`
                    : formatPriceBean(row.price)}
                </strong>
                <small className={row.pnl === undefined ? '' : row.pnl >= 0 ? 'color-up' : 'color-down'}>
                  {row.pnl === undefined
                    ? formatBean(row.stake)
                    : formatSignedBean(row.pnl)}
                </small>
              </div>
            </div>
          ))
        })()}
      </div>
    </div>
  )
}
