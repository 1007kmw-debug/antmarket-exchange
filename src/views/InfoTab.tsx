import { type CoinDef } from '../coins'
import { COPY } from '../copy'
import { type RoomState } from '../engine'
import { formatPriceBean } from '../currency'
import { formatChartTime, getRoomQuotePrice } from '../chartUtils'
import { ShieldIcon } from '../Icons'

type Props = {
  selectedRoom: RoomState
  selectedCoin: CoinDef
  isSelectedDelisted: boolean
  refPrice?: number
  hasDailyOpen?: boolean
}

export function InfoTab({
  selectedRoom,
  selectedCoin,
  isSelectedDelisted,
  refPrice,
  hasDailyOpen = false
}: Props) {
  return (
    <div className="tab-scroll-panel">
      {(() => {
        const base = selectedCoin.basePrice
        const curPrice = isSelectedDelisted ? 0 : getRoomQuotePrice(selectedRoom, base)
        let seasonLow = base
        let seasonHigh = base * Math.max(1, selectedRoom.peakMult)
        for (const cd of selectedRoom.candles) {
          if (cd.low < seasonLow) seasonLow = cd.low
          if (cd.high > seasonHigh) seasonHigh = cd.high
        }
        const span = Math.max(0.01, seasonHigh - seasonLow)
        const posPct = Math.max(0, Math.min(100, ((curPrice - seasonLow) / span) * 100))
        const longPct = Math.round(selectedRoom.longRatio * 100)
        const shortPct = Math.round(selectedRoom.shortRatio * 100)
        const survivalSec = isSelectedDelisted
          ? selectedRoom.settlement?.survivalSec ?? 0
          : selectedRoom.phaseElapsed
        const newsItems = selectedRoom.feed.filter(
          f => f.kind === 'news' || f.kind === 'rumor' || f.kind === 'whale' || f.kind === 'squeeze' || f.kind === 'rug'
        )
        return (
          <>
            {/* Season Range Bar */}
            <div className="panel-card">
              <h3>시즌 시세 범위</h3>
              <div className="range-bar-wrap">
                <div className="range-track">
                  <div className="range-fill" style={{ width: `${posPct}%` }} />
                  <span className="range-dot" style={{ left: `${posPct}%` }} />
                </div>
                <div className="range-labels tabular">
                  <div>
                    <span>시즌 최저가</span>
                    <strong className="color-down">{formatPriceBean(seasonLow)}</strong>
                  </div>
                  <div className="right">
                    <span>시즌 최고가</span>
                    <strong className="color-up">{formatPriceBean(seasonHigh)}</strong>
                  </div>
                </div>
              </div>
            </div>

            {/* 2-Column Stats */}
            <div className="panel-card">
              <h3>핵심 지표</h3>
              <div className="stat-grid tabular">
                <div className="stat-cell">
                  <span>{hasDailyOpen ? '오전 9시 시가' : '기준가'}</span>
                  <strong>{formatPriceBean(refPrice ?? base)}</strong>
                </div>
                <div className="stat-cell">
                  <span>참여자</span>
                  <strong>{selectedRoom.riders}명</strong>
                </div>
                <div className="stat-cell">
                  <span>현재가</span>
                  <strong>{isSelectedDelisted ? '상장폐지' : formatPriceBean(curPrice)}</strong>
                </div>
                <div className="stat-cell">
                  <span>위험도</span>
                  <strong>{selectedCoin.riskLabel}</strong>
                </div>
                <div className="stat-cell">
                  <span>생존 시간</span>
                  <strong>{formatChartTime(survivalSec)}</strong>
                </div>
                <div className="stat-cell">
                  <span>롱·공매도 비중</span>
                  <strong>
                    <span className="color-up">{longPct}%</span> :{' '}
                    <span className="color-down">{shortPct}%</span>
                  </strong>
                </div>
              </div>
            </div>

            {/* Recent Rumors / News */}
            <div className="panel-card">
              <h3>최근 속보 · 이슈</h3>
              {newsItems.length === 0 ? (
                <div className="muted-empty">{selectedRoom.rumor}</div>
              ) : (
                newsItems.slice(0, 6).map(item => (
                  <div key={item.id} className="info-news-row">
                    <span className={`info-news-dot tone-${item.tone}`} />
                    <span>{item.text}</span>
                  </div>
                ))
              )}
            </div>

            {/* Risk Awareness Box */}
            <div className="risk-awareness-box">
              <div className="risk-box-title">
                <ShieldIcon size={14} />
                <strong>모의 거래 리스크 안내</strong>
              </div>
              <p>{COPY.riskAwareness}</p>
              <p className="muted-text">
                {selectedCoin.delistable ? '초고위험 · 상폐 주의. ' : '상시 상장 종목입니다. '}1배 롱은 가격 청산선이 없으며, 1배 공매도는 +30% 도달 즉시 전액 손실입니다. 3·5·10·20배는 평균 진입가 대비 28·16·8·4% 불리하게 움직이면 강제 청산됩니다.
                {selectedCoin.delistable && '상장폐지 시 미청산 공매도는 마지막 정상 거래가로 동결 정산되며 보너스는 없습니다. 롱 손절(SL)은 상폐 시 설정가의 97%로 정산되며, 청산선에 닿으면 전액 손실이 발생할 수 있습니다.'}
              </p>
            </div>
          </>
        )
      })()}
    </div>
  )
}
