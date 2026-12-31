import { useMemo, useState } from 'react'
import { COIN_BY_ID } from '../coins'
import {
  COUNTDOWN_SEC,
  INITIAL_SEED,
  calcPositionValue,
  countTradableCoins,
  type MarketState
} from '../engine'
import { CURRENCY_UNIT, formatBean, formatPriceBean, formatSignedPercent } from '../currency'
import { formatChartTime, getRoomLivePrice } from '../chartUtils'
import { DAILY_MISSIONS, countClaimableMissions, type DailyMissionState } from '../missions'
import {
  computeBalanceSummary,
  formatConciseNoticeText,
  formatNoticeDirectionLabel,
  resolveNoticeDirection,
  type MarketBalanceInput
} from '../marketSummary'
import { LockIcon, MissionIcon, StarIcon } from '../Icons'
import { formatSignedBean } from '../uiFormat'

export type MarketSubTab = 'active' | 'graveyard' | 'upcoming'
export type SortMode = 'all' | 'fav' | 'hot' | 'risk' | 'holding'

function SparkleIcon() {
  return (
    <svg width={13} height={13} viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
      <path d="M8 1.2L9.55 6.45L14.8 8L9.55 9.55L8 14.8L6.45 9.55L1.2 8L6.45 6.45L8 1.2Z" />
    </svg>
  )
}

function ExpandChevronIcon() {
  return (
    <svg width={13} height={13} viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path
        d="M4 6L8 10L12 6"
        stroke="currentColor"
        strokeWidth="1.9"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}

function ThemeBoltIcon() {
  return (
    <svg width={8} height={9} viewBox="0 0 10 12" fill="currentColor" aria-hidden="true">
      <path d="M5.8 0.5L1 6.7H4.7L4.2 11.5L9 5.3H5.3L5.8 0.5Z" />
    </svg>
  )
}

function MiniSparkline({ data, phase }: { data: number[]; phase: string }) {
  const pts = data.length >= 2 ? data : [1, 1]
  const min = Math.min(...pts, 0.9)
  const max = Math.max(...pts, 1.15)
  const span = Math.max(0.05, max - min)
  const w = 54
  const h = 22
  const d = pts
    .map((v, i) => {
      const x = (i / Math.max(1, pts.length - 1)) * w
      const y = h - 2 - ((v - min) / span) * (h - 4)
      return `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`
    })
    .join(' ')
  const last = pts[pts.length - 1]
  const color = phase === 'rugged' ? '#3182f6' : last >= 5 ? '#f5b83d' : last >= 1 ? '#f04452' : '#3182f6'
  return (
    <svg width={40} height={19} viewBox={`0 0 ${w} ${h}`} aria-hidden="true">
      <path d={d} fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

type Props = {
  m: MarketState
  equity: number
  balance: MarketBalanceInput
  favorites: string[]
  missionState: DailyMissionState
  toggleFavorite: (coinId: string) => void
  openRoom: (coinId: string) => void
  marketSubTab: MarketSubTab
  setMarketSubTab: (tab: MarketSubTab) => void
  sort: SortMode
  setSort: (sort: SortMode) => void
  onMissions: () => void
  onOpenPortfolio: () => void
}

export function MarketTab({
  m,
  equity,
  balance,
  favorites,
  missionState,
  toggleFavorite,
  openRoom,
  marketSubTab,
  setMarketSubTab,
  sort,
  setSort,
  onMissions,
  onOpenPortfolio
}: Props) {
  const [noticeOpen, setNoticeOpen] = useState(false)
  const totalPnl = equity - INITIAL_SEED
  const totalPnlPct = (totalPnl / INITIAL_SEED) * 100
  const summary = computeBalanceSummary(balance)
  const activeEvent = m.activeEvent
  const noticeDir = resolveNoticeDirection(activeEvent)
  const conciseNotice = formatConciseNoticeText(activeEvent)
  const noticeLeftSec = activeEvent ? Math.max(0, Math.ceil(activeEvent.endsAt - m.nowSec)) : 0
  const filteredCoins = useMemo(() => {
    const arr = [...m.activeCoins]
    if (sort === 'fav') {
      return arr.filter(c => favorites.includes(c.id))
    }
    if (sort === 'hot') {
      arr.sort((a, b) => (m.rooms[b.id]?.mult ?? 0) - (m.rooms[a.id]?.mult ?? 0))
    } else if (sort === 'risk') {
      const rank = { high: 3, mid: 2, low: 1 }
      arr.sort((a, b) => rank[b.risk] - rank[a.risk])
    } else if (sort === 'holding') {
      return arr.filter(c => !!m.player.positions[c.id])
    }
    return arr
  }, [sort, favorites, m.activeCoins, m.player.positions, Math.floor(m.nowSec * 2)])

  return (
    <>
      <section className={`realtime-notice-card${noticeOpen ? ' expanded' : ''}`} aria-label="실시간 공지">
        <button
          type="button"
          className="realtime-notice-trigger"
          aria-expanded={noticeOpen}
          onClick={() => setNoticeOpen(v => !v)}
        >
          <span className="realtime-notice-lead">
            <SparkleIcon />
            <span>실시간 공지</span>
          </span>
          <span className="realtime-notice-main">
            <span className="realtime-notice-text">{conciseNotice}</span>
            {noticeDir === 'up' ? (
              <span className="realtime-notice-dir up" aria-label="상승 우세">▲</span>
            ) : noticeDir === 'down' ? (
              <span className="realtime-notice-dir down" aria-label="하락 우세">▼</span>
            ) : (
              <span className="realtime-notice-dot" aria-hidden="true" />
            )}
          </span>
          <span className="realtime-notice-right">
            {activeEvent && (
              <span className="realtime-notice-timer tabular">{noticeLeftSec}s</span>
            )}
            <span className={`realtime-notice-chevron${noticeOpen ? ' open' : ''}`}>
              <ExpandChevronIcon />
            </span>
          </span>
        </button>
        <div className={`realtime-notice-expand${noticeOpen ? ' open' : ''}`} aria-hidden={!noticeOpen}>
          <div className="realtime-notice-expand-inner">
            <div className="realtime-notice-detail">
              {activeEvent ? (
                <>
                  <strong className="realtime-notice-title">{activeEvent.title}</strong>
                  <p className="realtime-notice-desc">{activeEvent.effectLabel}</p>
                  <div className="realtime-notice-meta tabular">
                    <span className="realtime-notice-chip">영향 테마 · {activeEvent.themeLabel}</span>
                    <span className={`realtime-notice-chip tone-${noticeDir}`}>
                      {formatNoticeDirectionLabel(noticeDir)}
                    </span>
                    <span className="realtime-notice-chip">남은 시간 {noticeLeftSec}초</span>
                  </div>
                </>
              ) : (
                <>
                  <strong className="realtime-notice-title">시장 정상 거래 중</strong>
                  <p className="realtime-notice-desc">
                    현재 진행 중인 특별 공지가 없습니다. 전 종목 정상 변동성으로 거래 중입니다.
                  </p>
                  <div className="realtime-notice-meta">
                    <span className="realtime-notice-chip">영향 테마 · 전 종목</span>
                    <span className="realtime-notice-chip">상태 · 정상 거래</span>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      </section>

      <div className="equity-card">
        <div className="equity-top">
          <span>총 보유자산</span>
          <button
            type="button"
            className="equity-portfolio-link"
            onClick={onOpenPortfolio}
          >
            내 콩 ›
          </button>
        </div>
        <div className="equity-main">
          <span className="equity-value tabular">{formatBean(equity)}</span>
          <span className={`equity-pnl tabular ${totalPnl >= 0 ? 'up' : 'down'}`}>
            {formatSignedPercent(totalPnlPct)}
          </span>
        </div>
        <div className="equity-alloc-track" aria-label="자산 운용 비중">
          {summary.hasOpenPositions && (
            <>
              {summary.availablePct > 0 && (
                <span
                  className="equity-alloc-seg avail"
                  style={{ width: `${summary.availablePct.toFixed(1)}%` }}
                />
              )}
              {summary.activePct > 0 && (
                <span
                  className="equity-alloc-seg active"
                  style={{ width: `${summary.activePct.toFixed(1)}%` }}
                />
              )}
            </>
          )}
        </div>
        <div className="equity-inset-grid tabular">
          <div className="equity-inset-cell">
            <span className="equity-inset-label">주문 가능</span>
            <strong className="equity-inset-value">{summary.availableText}</strong>
          </div>
          <div className="equity-inset-cell">
            <span className="equity-inset-label">운용 중</span>
            <strong className="equity-inset-value">{summary.activeMarginText}</strong>
            {summary.openCount > 0 && (
              <span className={`equity-inset-sub ${summary.unrealizedPnlTone}`}>
                {summary.unrealizedPnlText}
              </span>
            )}
          </div>
          <div className="equity-inset-cell">
            <span className="equity-inset-label">승률</span>
            <strong className="equity-inset-value">{summary.winRateText}</strong>
            <span className="equity-inset-sub">{summary.recordText}</span>
          </div>
        </div>
      </div>

      {(() => {
        const claimable = countClaimableMissions(missionState)
        const completedCount = DAILY_MISSIONS.filter(
          def => missionState.progress[def.id] >= def.target
        ).length
        return (
          <button
            type="button"
            className={`mission-strip-btn${claimable > 0 ? ' has-reward' : ''}`}
            onClick={onMissions}
          >
            <span className="mission-strip-left">
              <MissionIcon size={15} />
              <strong>오늘의 미션</strong>
              <span className="mission-strip-count tabular">
                {completedCount}/{DAILY_MISSIONS.length}
              </span>
            </span>
            <span className={`mission-strip-cta${claimable > 0 ? ' ready' : ''}`}>
              {claimable > 0 ? `보상 받기 (${claimable})` : '챌린지 보기 ›'}
            </span>
          </button>
        )
      })()}

      <div className="market-subtabs" role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={marketSubTab === 'active'}
          className={`subtab-btn${marketSubTab === 'active' ? ' active' : ''}`}
          onClick={() => setMarketSubTab('active')}
        >
          거래 가능({countTradableCoins(m)})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={marketSubTab === 'graveyard'}
          className={`subtab-btn${marketSubTab === 'graveyard' ? ' active' : ''}`}
          onClick={() => setMarketSubTab('graveyard')}
        >
          상폐 묘지({m.graveyard.length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={marketSubTab === 'upcoming'}
          className={`subtab-btn${marketSubTab === 'upcoming' ? ' active' : ''}`}
          onClick={() => setMarketSubTab('upcoming')}
        >
          상장 예정({m.upcoming.length})
        </button>
      </div>

      {marketSubTab === 'active' && (
        <>
          <div className="filter-bar">
            {[
              { id: 'all', label: '전체' },
              { id: 'fav', label: '★ 관심' },
              { id: 'hot', label: '급등순' },
              { id: 'risk', label: '고위험' },
              { id: 'holding', label: '보유중' }
            ].map(f => (
              <button
                key={f.id}
                type="button"
                className={`filter-chip${sort === f.id ? ' active' : ''}`}
                onClick={() => setSort(f.id as SortMode)}
              >
                {f.label}
              </button>
            ))}
          </div>

          <div className="market-header">
            <span>종목명</span>
            <span>추이</span>
            <span>현재가</span>
            <span>등락 / 상태</span>
          </div>

          <div className="market-list">
            {filteredCoins.length === 0 ? (
              <div className="market-hint center-pad">
                {sort === 'fav'
                  ? '별표(★)를 눌러 관심 종목을 추가해 보세요!'
                  : '현재 보유 중인 종목이 없습니다. 아래 종목을 눌러 진입해 보세요!'}
              </div>
            ) : (
              filteredCoins.map(coin => {
                const room = m.rooms[coin.id]
                if (!room) return null
                const pos = m.player.positions[coin.id]
                const isFav = favorites.includes(coin.id)
                const isEventMatch =
                  !!m.activeEvent &&
                  (m.activeEvent.theme === 'all' || m.activeEvent.theme === coin.theme)
                const isDelisted = room.status === 'delisted'
                const krw = isDelisted ? 0 : getRoomLivePrice(room, coin.basePrice)
                const pct = (krw / coin.basePrice - 1) * 100
                const posPct =
                  pos && !isDelisted
                    ? ((calcPositionValue(pos, room.mult) - pos.stake) / Math.max(1, pos.stake)) * 100
                    : 0
                const relistLeft = Math.max(0, Math.ceil((room.relistAt ?? m.nowSec) - m.nowSec))
                const replaceLabel = room.nextCoinId === coin.id ? '재상장' : '교체'

                return (
                  <div
                    key={coin.id}
                    role="button"
                    tabIndex={0}
                    className={`coin-row${isDelisted ? ' delisted' : ''}`}
                    onClick={() => openRoom(coin.id)}
                    onKeyDown={e => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault()
                        openRoom(coin.id)
                      }
                    }}
                  >
                    <div className="coin-info">
                      <button
                        type="button"
                        className={`fav-star-btn${isFav ? ' active' : ''}`}
                        aria-label={isFav ? `${coin.name} 관심 해제` : `${coin.name} 관심 등록`}
                        onClick={e => {
                          e.stopPropagation()
                          toggleFavorite(coin.id)
                        }}
                      >
                        <StarIcon filled={isFav} size={13} />
                      </button>
                      <div
                        className="coin-icon"
                        style={{
                          background: `${coin.badgeColor}20`,
                          border: `1px solid ${coin.badgeColor}4f`
                        }}
                      >
                        {coin.emoji}
                      </div>
                      <div className="coin-names">
                        <div className="coin-name">
                          <span className="coin-name-text">{coin.name}</span>
                          <span className="season-ver-badge tabular" aria-label={`시즌 ${room.roundNum}`}>
                            {room.roundNum}.0
                          </span>
                          {pos && (
                            <span className={`hold-dot ${pos.side}`}>
                              {pos.side === 'long' ? '롱' : '공매도'} {pos.leverage}배{' '}
                              {formatSignedPercent(posPct, 0)}
                            </span>
                          )}
                        </div>
                        <div className="coin-sub">
                          <span className="coin-sub-meta">
                            {coin.ticker} · {coin.riskLabel}
                          </span>
                          {isEventMatch && (
                            <span className="theme-event-tag">
                              <ThemeBoltIcon />
                              <span>테마</span>
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="spark-wrap">
                      <MiniSparkline data={room.sparkline} phase={room.phase} />
                    </div>

                    <div className="price-col tabular">
                      <div
                        className={`price-krw ${
                          isDelisted ? 'muted' : pct >= 400 ? 'hot' : pct >= 0 ? 'up' : 'down'
                        }`}
                      >
                        {isDelisted ? `0${CURRENCY_UNIT}` : formatPriceBean(krw)}
                      </div>
                      {(isDelisted || room.phase === 'countdown') && (
                        <div className="price-mult">
                          {isDelisted ? '결산 보기' : '상장 대기'}
                        </div>
                      )}
                    </div>

                    <div className="chg-col tabular">
                      {isDelisted ? (
                        <span className="chg-pill delisted">
                          거래정지 · {relistLeft}초 후 {replaceLabel}
                        </span>
                      ) : room.phase === 'countdown' ? (
                        <span className="chg-pill wait">
                          상장 {Math.max(0, COUNTDOWN_SEC - room.phaseElapsed).toFixed(1)}s
                        </span>
                      ) : (
                        <span className={`chg-pill ${pct >= 400 ? 'hot' : pct >= 0 ? 'up' : 'down'}`}>
                          {formatSignedPercent(pct)}
                        </span>
                      )}
                      <span className="rider-count">
                        {isDelisted ? '클릭해 결산 확인' : `${room.riders}명 참여`}
                      </span>
                    </div>
                  </div>
                )
              })
            )}
          </div>

          <div className="market-hint">
            종목을 선택하면 4탭 차트 화면으로 입장합니다. <strong>자동 청산 예약 (TP/SL)</strong>으로 손절 기준을 미리 세워 보세요.
          </div>
        </>
      )}

      {marketSubTab === 'graveyard' && (
        <div className="graveyard-list">
          {m.graveyard.length === 0 ? (
            <div className="market-hint center-pad">아직 상장폐지된 시즌 기록이 없습니다.</div>
          ) : (
            m.graveyard.map((g, idx) => {
              const def = COIN_BY_ID[g.coinId]
              return (
                <div key={`${g.coinId}-${g.season}-${idx}`} className="graveyard-card tabular">
                  <div className="graveyard-head">
                    <strong className="graveyard-title">
                      <span>{def?.emoji ?? '·'}</span>
                      <span>{g.name}</span>
                      <span className="season-ver-badge tabular" aria-label={`시즌 ${g.season}`}>
                        {g.season}.0
                      </span>
                      <span className="muted-text graveyard-ticker">{g.ticker}</span>
                    </strong>
                  </div>
                  <div className="graveyard-metrics">
                    <div>
                      <span>마지막 거래가</span>
                      <strong>{formatPriceBean(g.lastTradingPrice)}</strong>
                    </div>
                    <div>
                      <span>최고가</span>
                      <strong className="color-up">{formatPriceBean(g.peakPrice)}</strong>
                    </div>
                    <div className="right">
                      <span>최다 물림 ({formatChartTime(g.survivalSec)})</span>
                      <strong className="color-down">
                        {g.mostTrapped
                          ? `${g.mostTrapped.name} -${formatBean(g.mostTrapped.loss)}`
                          : '-'}
                      </strong>
                    </div>
                  </div>
                  {g.receipt && (
                    <div className={`graveyard-my ${g.receipt.pnl >= 0 ? 'up' : 'down'}`}>
                      <span>내 기록 ({g.receipt.label})</span>
                      <strong>
                        {formatSignedBean(g.receipt.pnl)}
                      </strong>
                    </div>
                  )}
                </div>
              )
            })
          )}
        </div>
      )}

      {marketSubTab === 'upcoming' && (
        <div className="upcoming-list">
          {m.upcoming.length === 0 ? (
            <div className="market-hint center-pad">예정된 신규 상장 정보가 없습니다.</div>
          ) : (
            m.upcoming.map(u => {
              const replacesDef = COIN_BY_ID[u.replaces]
              const etaSec = Math.max(0, Math.ceil(u.at - m.nowSec))
              return (
                <div key={`${u.id}-${u.replaces}`} className="upcoming-card">
                  <div className="upcoming-head">
                    <div className="coin-info">
                      <div className="upcoming-lock">
                        <LockIcon size={14} />
                      </div>
                      <div className="coin-names">
                        <div className="coin-name">
                          {u.emoji} {u.name} <span className="muted-text">{u.ticker}</span>
                        </div>
                        <div className="coin-sub">
                          {u.riskLabel} · {replacesDef ? `${replacesDef.name} 후속` : '신규 슬롯'}
                        </div>
                      </div>
                    </div>
                    <span className="upcoming-eta tabular">약 {formatChartTime(etaSec)}</span>
                  </div>
                  <div className="upcoming-rumor">“{u.rumors[0]}”</div>
                </div>
              )
            })
          )}
          <div className="market-hint">
            상장 예정 종목은 기존 슬롯이 상장폐지된 뒤 18초 정리 시간을 거쳐 자동 개장됩니다.
          </div>
        </div>
      )}
    </>
  )
}
