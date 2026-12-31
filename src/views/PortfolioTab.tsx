import { COIN_BY_ID } from '../coins'
import { INITIAL_SEED, calcPositionValue, type MarketState } from '../engine'
import {
  CURRENCY_UNIT,
  formatBean,
  formatCompactBean,
  formatPriceBean,
  formatSignedPercent
} from '../currency'
import { formatSignedBean } from '../uiFormat'

type Props = {
  m: MarketState
  equity: number
  title: string
  openRoom: (coinId: string) => void
  handleResetAccount: () => void
  syncScoreNow: () => void
  showToast: (msg:string)=>void
}

export function PortfolioTab({
  m,
  equity,
  title,
  openRoom,
  handleResetAccount,
  syncScoreNow,
  showToast
}: Props) {
  return (
    <>
      <div className="section-card">
        <h3>내 콩 자산 & 칭호</h3>
        <div className="portfolio-title">{title}</div>
        <div className="stat-grid tabular">
          <div className="stat-cell">
            <span>총 자산</span>
            <strong>{formatBean(equity)}</strong>
          </div>
          <div className="stat-cell">
            <span>사용 가능 {CURRENCY_UNIT}</span>
            <strong>{formatBean(m.player.cash)}</strong>
          </div>
          <div className="stat-cell">
            <span>승 / 패</span>
            <strong>
              {m.player.wins}승 {m.player.losses}패
            </strong>
          </div>
          <div className="stat-cell">
            <span>최고 실현 수익률</span>
            <strong>{formatSignedPercent((m.player.maxMult - 1) * 100, 0)}</strong>
          </div>
          <div className="stat-cell">
            <span>발언 직후 이탈</span>
            <strong className="color-gold">{m.player.betrayals}회</strong>
          </div>
          <div className="stat-cell">
            <span>파산 구제</span>
            <strong className="color-info">{m.player.bankruptcies}회</strong>
          </div>
        </div>
      </div>

      <div className="section-card">
        <h3>보유 포지션</h3>
        {(() => {
          const openEntries = m.activeCoins
            .map(c => ({ coin: c, room: m.rooms[c.id], pos: m.player.positions[c.id] }))
            .filter(
              (e): e is {
                coin: (typeof m.activeCoins)[number]
                room: MarketState['rooms'][string]
                pos: NonNullable<MarketState['player']['positions'][string]>
              } => !!e.pos && !!e.room
            )
          if (openEntries.length === 0) {
            return <div className="muted-empty">보유 중인 포지션이 없습니다.</div>
          }
          return openEntries.map(({ coin, room, pos }) => {
            const liveVal = room.status === 'delisted' ? 0 : calcPositionValue(pos, room.mult)
            const pnl = liveVal - pos.stake
            const pct = (pnl / Math.max(1, pos.stake)) * 100
            const isProfit = pct >= 0
            return (
              <button
                key={coin.id}
                type="button"
                className="open-pos-item tabular"
                onClick={() => openRoom(coin.id)}
              >
                <div className="open-pos-head">
                  <strong>
                    {coin.emoji} {coin.name}
                    <span className={`hold-dot ${pos.side}`} style={{ marginLeft: 5 }}>
                      {pos.side === 'long' ? '롱' : '공매도'} {pos.leverage}배
                    </span>
                  </strong>
                  <strong className={isProfit ? 'color-up' : 'color-down'}>
                    {formatSignedPercent(pct)} ({formatSignedBean(pnl)})
                  </strong>
                </div>
                <div className="open-pos-meta">
                  <span>평단 {formatPriceBean(pos.avgEntryPrice)} · 진입 {formatBean(pos.stake)}</span>
                  <span>
                    수량 {pos.quantity.toLocaleString('ko-KR', { maximumFractionDigits: 2 })}
                    {pos.liquidationPrice != null ? ` · 청산 ${formatPriceBean(pos.liquidationPrice)}` : ''}
                  </span>
                </div>
              </button>
            )
          })
        })()}
      </div>

      <div className="section-card">
        <h3>최근 청산 내역</h3>
        {m.player.tradeLog.length === 0 ? (
          <div className="muted-empty">아직 청산 내역이 없습니다.</div>
        ) : (
          m.player.tradeLog.slice(0, 12).map(log => {
            const base = COIN_BY_ID[log.coinId]?.basePrice ?? 1000
            return (
              <div key={log.id} className="log-item tabular">
                <div>
                  <strong>
                    {log.coinName} ({log.side === 'long' ? '롱' : '공매도'} {log.leverage}배)
                  </strong>
                  <div className="log-sub">
                    {formatPriceBean(base * log.entryMult)} →{' '}
                    {log.frozenAtHalt
                      ? `${formatPriceBean(base * log.exitMult)} (거래정지 동결)`
                      : log.result === 'rug'
                        ? '상장폐지'
                        : log.result === 'liq'
                          ? '강제 청산'
                          : formatPriceBean(base * log.exitMult)}
                  </div>
                </div>
                <strong className={log.pnl >= 0 ? 'color-up' : 'color-down'}>
                  {formatSignedBean(log.pnl)}
                </strong>
              </div>
            )
          })
        )}
      </div>

      <div className="portfolio-actions">
        <button
          type="button"
          className="secondary-btn"
          onClick={() => {
            syncScoreNow()
            showToast('오늘의 랭킹에 현재 자산 등록 완료!')
          }}
        >
          현재 자산 오늘의 랭킹 등록
        </button>
        <button type="button" className="secondary-btn danger" onClick={handleResetAccount}>
          계좌 초기화 ({formatCompactBean(INITIAL_SEED)} 재시작)
        </button>
      </div>
    </>
  )
}
