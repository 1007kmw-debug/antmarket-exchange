import { COIN_BY_ID } from '../coins'
import { type TradeReceiptDto, type WalletDto } from '../api'
import { receiptToHistoryRow } from '../tradingAdapter'
import { INITIAL_SEED, calcPositionValue, type MarketState } from '../engine'
import {
  CURRENCY_UNIT,
  formatBean,
  formatCompactBean,
  formatPriceBean,
  formatSignedPercent
} from '../currency'
import { formatSignedBean } from '../uiFormat'
import { AssetBadge } from '../Icons'

type Props = {
  m: MarketState
  equity: number
  title: string
  isServerMode?: boolean
  serverWallet?: WalletDto | null
  serverRecentTrades?: TradeReceiptDto[]
  openRoom: (coinId: string) => void
  handleResetAccount: () => void
  syncScoreNow: () => void
  showToast: (msg:string)=>void
}

export function PortfolioTab({
  m,
  equity,
  title,
  isServerMode = false,
  serverWallet = null,
  serverRecentTrades = [],
  openRoom,
  handleResetAccount,
  syncScoreNow,
  showToast
}: Props) {
  const showServerWallet = isServerMode && !!serverWallet
  const totalGames = showServerWallet ? serverWallet.winCount + serverWallet.lossCount : 0
  const serverWinRate = showServerWallet ? (serverWallet.winCount / Math.max(1, totalGames)) * 100 : 0

  return (
    <>
      <div className="section-card">
        <h3>내 콩 자산 & 칭호</h3>
        <div className="portfolio-title">{title}</div>
        {showServerWallet ? (
          <div className="stat-grid tabular">
            <div className="stat-cell">
              <span>총 자산</span>
              <strong>{formatBean(equity)}</strong>
            </div>
            <div className="stat-cell">
              <span>사용 가능 {CURRENCY_UNIT}</span>
              <strong>{formatBean(serverWallet.cashBeans)}</strong>
            </div>
            <div className="stat-cell">
              <span>승 / 패</span>
              <strong>
                {serverWallet.winCount}승 {serverWallet.lossCount}패
              </strong>
            </div>
            <div className="stat-cell">
              <span>누적 실현 손익</span>
              <strong className={serverWallet.realizedPnl >= 0 ? 'color-up' : 'color-down'}>
                {formatSignedBean(serverWallet.realizedPnl)}
              </strong>
            </div>
            <div className="stat-cell">
              <span>승률</span>
              <strong>{totalGames > 0 ? `${serverWinRate.toFixed(1)}%` : '-'}</strong>
            </div>
            <div className="stat-cell">
              <span>파산 복구</span>
              <strong className="color-info">{serverWallet.rescueCount}회</strong>
            </div>
          </div>
        ) : (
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
        )}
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
                  <strong className="asset-badge-inline">
                    <AssetBadge coin={coin} size={16} />
                    <span>{coin.name}</span>
                    <span className={`hold-dot ${pos.side}`}>
                      {pos.side === 'long' ? '롱' : '공매도'} {pos.leverage}배
                    </span>
                  </strong>
                  <strong className={isProfit ? 'color-up' : 'color-down'}>
                    {formatSignedPercent(pct)} ({formatSignedBean(pnl)})
                  </strong>
                </div>
                {coin.delistable && <span className="ultra-warning">초고위험 · 상폐 주의</span>}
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
        <h3>{isServerMode ? '최근 거래 내역' : '최근 청산 내역'}</h3>
        {isServerMode ? (
          serverRecentTrades.length === 0 ? (
            <div className="muted-empty">아직 거래 내역이 없습니다.</div>
          ) : (
            serverRecentTrades.slice(0, 20).map(receipt => {
              const row = receiptToHistoryRow(receipt, id => COIN_BY_ID[id]?.name ?? id)
              const delta = row.kind === 'exit' ? (row.pnl ?? 0) : row.kind === 'rescue' ? (row.pnl ?? 0) : undefined
              return (
                <div key={row.id} className="log-item tabular">
                  <div>
                    <strong>
                      {row.coinName}
                      {row.side && row.leverage ? ` (${row.side === 'long' ? '롱' : '공매도'} ${row.leverage}배)` : ''}
                    </strong>
                    <div className="log-sub">
                      {row.statusLabel}
                      {row.price != null ? ` · ${formatPriceBean(row.price)}` : ''}
                      {row.kind === 'entry' ? ` · ${formatBean(row.marginBeans)}` : ''}
                    </div>
                  </div>
                  <strong className={delta === undefined ? 'muted-text' : delta >= 0 ? 'color-up' : 'color-down'}>
                    {delta === undefined ? formatBean(row.marginBeans) : formatSignedBean(delta)}
                  </strong>
                </div>
              )
            })
          )
        ) : m.player.tradeLog.length === 0 ? (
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

      {isServerMode ? (
        <div className="market-hint">
          실시간 모드에서는 자산, 거래 내역, 랭킹이 서버 기록에 자동 반영됩니다.
        </div>
      ) : (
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
      )}
    </>
  )
}
