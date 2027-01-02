import { Metric, Records } from './Records'
import { useId, useMemo, useState } from 'react'
import { peakSchedule, type PeakEventState } from '../../worker/peakEvents'
import { COIN_BY_ID } from '../coins'
import {
  COUNTDOWN_SEC,
  INITIAL_SEED,
  calcPositionValue,
  type MarketState
} from '../engine'
import { formatBean, formatPriceBean, formatSignedPercent } from '../currency'
import { calcRefChangePct, getCoinRefPrice } from '../dailyOpen'
import { formatChartTime, getRoomQuotePrice } from '../chartUtils'
import { DAILY_MISSIONS } from '../missions'
import type { MissionView } from '../missionSync'
import {
  computeBalanceSummary,
  formatConciseNoticeText,
  formatNoticeDirectionLabel,
  resolveNoticeDirection,
  type MarketBalanceInput
} from '../marketSummary'
import { AssetBadge, LockIcon, MissionIcon, StarIcon, WaveBoltIcon } from '../Icons'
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

const peakNotes = {
  bell: '반도체·AI, 국내 플랫폼 변동성 확대',
  earnings: '무작위 한 섹터에 어닝 서프라이즈 또는 쇼크',
  whale: '디지털자산과 고위험 종목의 수급 변동 확대',
  fomc: '빅테크 중심으로 전 종목에 강한 상승·하락 충격'
}

type PeakProps = { peak: PeakEventState; now: number }

function PeakAccordion({ peak: { active, next }, now }: PeakProps) {
  const [open, setOpen] = useState(false)
  const panelId = useId()
  const event = active ?? next
  const seconds = Math.max(0, Math.ceil(((active?.endsAtMs ?? next.startsAtMs) - now) / 1000))
  const parts = [Math.floor(seconds / 60) % 60, seconds % 60]
  if (!active) parts.unshift(Math.floor(seconds / 3600))
  const clock = parts.map(n => String(n).padStart(2, '0')).join(':')

  return <section className={`peak-strip${active ? ' is-live' : ''}`} aria-label="매일 빅 이벤트 일정">
    <button type="button" aria-expanded={open} aria-controls={panelId} onClick={() => setOpen(v => !v)}>
      <span className="peak-label">
        {active ? <i aria-hidden="true"/> : <WaveBoltIcon size={14}/>}
        {active ? 'LIVE' : '다음 빅 이벤트'} ·
      </span>
      <span className="peak-title">{event.timeLabel} {event.title}</span>
      <strong>{clock}</strong>
      <ExpandChevronIcon/>
    </button>
    <div className="peak-panel" id={panelId} aria-hidden={!open}>
      <div>
        <h4>매일 열리는 빅 이벤트 <span>한국 시간 · KST</span></h4>
        <ol>
          {peakSchedule.map(slot => {
            const live = slot.id === active?.id
            const badge = live ? '진행 중' : slot.id === next.id ? '다음' : null
            return <li key={slot.id} className={live ? 'live' : badge ? 'next' : undefined}>
              <time>{slot.timeLabel}</time>
              <div>
                <b>{slot.title}</b> <small>· {slot.duration}분</small>
                {badge && <em>{badge}</em>}
                <p>{peakNotes[slot.id]}</p>
              </div>
            </li>
          })}
        </ol>
      </div>
    </div>
  </section>
}

type Props = PeakProps & {
  m: MarketState
  equity: number
  balance: MarketBalanceInput
  favorites: string[]
  missionState: MissionView | null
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
  peak,
  now,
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
      const pctOf = (c: (typeof arr)[number]) => {
        const room = m.rooms[c.id]
        if (!room || room.status === 'delisted') return -Infinity
        const refPrice = getCoinRefPrice(m, c.id, c.basePrice)
        return calcRefChangePct(getRoomQuotePrice(room, c.basePrice), refPrice)
      }
      arr.sort((a, b) => pctOf(b) - pctOf(a))
    } else if (sort === 'risk') {
      return arr.filter(c => c.risk === 'high')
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
        const claimable = missionState?.claimableCount ?? 0
        const completedCount = missionState?.completedCount ?? '–'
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
          상장 종목({m.activeCoins.length})
        </button>
        <button
          type="button"
          role="tab"
          data-tour-id="graveyard" data-tour-demo
          aria-selected={marketSubTab === 'graveyard'}
          className={`subtab-btn${marketSubTab === 'graveyard' ? ' active' : ''}`}
          onClick={() => setMarketSubTab('graveyard')}
        >
          상폐 묘지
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

      <PeakAccordion peak={peak} now={now}/>
      {marketSubTab === 'active' && (
        <>
          <div data-tour-id="filters" className="filter-bar">
            {[
              { id: 'all', label: '전체' },
              { id: 'fav', label: '★ 관심' },
              { id: 'hot', label: '급등순' },
              { id: 'risk', label: '고위험' },
              { id: 'holding', label: '보유중' }
            ].map(f => (
              <button
                key={f.id} data-tour-demo
                type="button"
                className={`filter-chip${sort === f.id ? ' active' : ''}`}
                onClick={() => setSort(f.id as SortMode)}
              >
                {f.label}
              </button>
            ))}
          </div>

          <div className="market-list">
            {filteredCoins.length === 0 ? (
              <div className="market-hint center-pad">
                {sort === 'fav'
                  ? '별표(★)를 눌러 관심 종목을 추가해 보세요!'
                  : '현재 보유 중인 종목이 없습니다. 아래 종목을 눌러 진입해 보세요!'}
              </div>
            ) : (
              filteredCoins.map((coin, index) => {
                const room = m.rooms[coin.id]
                if (!room) return null
                const pos = m.player.positions[coin.id]
                const isFav = favorites.includes(coin.id)
                const isEventMatch =
                  !!m.activeEvent &&
                  (m.activeEvent.theme === 'all' || m.activeEvent.theme === coin.theme)
                const isDelisted = room.status === 'delisted'
                const refPrice = getCoinRefPrice(m, coin.id, coin.basePrice)
                const price = isDelisted ? 0 : getRoomQuotePrice(room, coin.basePrice)
                const pct = isDelisted ? -100 : calcRefChangePct(price, refPrice)
                const posPct =
                  pos && !isDelisted
                    ? ((calcPositionValue(pos, room.mult) - pos.stake) / Math.max(1, pos.stake)) * 100
                    : 0
                const relistLeft = Math.max(0, Math.ceil((room.relistAt ?? m.nowSec) - m.nowSec))

                return (
                  <div key={coin.id} data-tour-id={index === 0 ? 'quote' : undefined} className={isDelisted ? 'coin-row delisted' : 'coin-row'}>
                    <button type="button" className="coin-open" data-tour-demo onClick={() => openRoom(coin.id)}>
                      <span className="coin-index tabular">{index + 1}</span>
                      <AssetBadge coin={coin} size={34} />
                      <span className="coin-names">
                        <span className="coin-name">
                          <span className="coin-name-text">{coin.name}</span>
                          <span className="coin-ticker">{coin.ticker}</span>
                          {coin.delistable && <span className="season-ver-badge tabular" aria-label={'시즌 ' + room.roundNum}>
                            {room.roundNum}.0
                          </span>}
                          {pos && <span className={'hold-dot ' + pos.side}>
                            {pos.side === 'long' ? '롱' : '숏'} {pos.leverage}배 {formatSignedPercent(posPct, 0)}
                          </span>}
                          {isDelisted ? <span className="chg-pill delisted">정지 · {relistLeft}초</span>
                            : room.phase === 'countdown' && <span className="chg-pill wait">
                              상장 {Math.max(0, COUNTDOWN_SEC - room.phaseElapsed).toFixed(1)}초
                            </span>}
                        </span>
                        <span className="coin-sub">
                          <b>{formatPriceBean(price)}</b>
                          <b className={pct < 0 ? 'color-down' : pct > 0 ? 'color-up' : ''}>{formatSignedPercent(pct)}</b>
                          {coin.delistable && (
                            <span className="coin-sub-meta">
                              <span className="ultra-warning">초고위험 · 상폐 주의</span>
                            </span>
                          )}
                          {isEventMatch && (
                            <span className="theme-event-tag">
                              <ThemeBoltIcon />
                              <span>테마</span>
                            </span>
                          )}
                        </span>
                      </span>
                    </button>
                    <button type="button" className={isFav ? 'fav-star-btn active' : 'fav-star-btn'}
                      aria-label={coin.name + (isFav ? ' 관심 해제' : ' 관심 등록')}
                      aria-pressed={isFav} onClick={() => toggleFavorite(coin.id)}>
                      <StarIcon filled={isFav} size={18} />
                    </button>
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
        <Graveyard m={m}/>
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
                          <AssetBadge coin={u} size={16} />
                          <span className="coin-name-text">{u.name}</span>
                          <span className="muted-text">{u.ticker}</span>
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
            초고위험 4종만 순환합니다. 거래 정지 18초 후 대기 순서대로 상장됩니다.
          </div>
        </div>
      )}
    </>
  )
}

const graveClock = new Intl.DateTimeFormat('ko-KR', {
  timeZone: 'Asia/Seoul', hourCycle: 'h23', hour: '2-digit', minute: '2-digit'
})

export function Graveyard({ m }: { m: MarketState }) {
  const [filter, setFilter] = useState('')
  const coins = new Map(m.graveyard.map(g => [g.coinId, g.name]))
  const selected = coins.has(filter) ? filter : ''
  const recent = (selected ? m.graveyard.filter(g => g.coinId === selected) : m.graveyard).slice(0, 20)
  if (!recent.length) return <div className="market-hint center-pad">아직 상장폐지된 시즌 기록이 없습니다.</div>
  return <div className="graveyard-list">
    <div data-tour-id="grave-filters" className="grave-filters" role="group" aria-label="상폐 종목">
      {[['', '전체'], ...coins].map(([id, name]) =>
        <button key={id} data-tour-demo className={'filter-chip' + (selected === id ? ' active' : '')}
          aria-pressed={selected === id} onClick={() => setFilter(id)}>{name}</button>)}
    </div>
    <Records key={selected} items={recent} initial={6} step={14}>{g => {
      const def = COIN_BY_ID[g.coinId]
      const at = 'delistedAtMs' in g && typeof g.delistedAtMs === 'number'
        ? g.delistedAtMs : Date.now() - (m.nowSec - g.delistedAt) * 1000
      return <div key={g.coinId + '-' + g.season} data-tour-id={g === recent[0] ? 'grave-record' : undefined} className="graveyard-card tabular">
        <div className="graveyard-head">
          <strong className="graveyard-title">
            {def && <AssetBadge coin={def} size={22} />}
            {g.name}
          </strong>
          <span className="survival">생존 {Math.round(g.survivalSec)}초</span>
          <time aria-label="상폐 시각 (한국 시간)">{graveClock.format(at)}</time>
        </div>
        <div className="graveyard-metrics">
          <Metric label="마지막 거래가">{formatPriceBean(g.lastTradingPrice)}</Metric>
          <Metric label="최고가">{formatPriceBean(g.peakPrice)}</Metric>
        </div>
        {g.mostTrapped && <Metric label={'최다 물림 · ' + g.mostTrapped.name} pnl={-g.mostTrapped.loss}>
          {formatSignedBean(-g.mostTrapped.loss)}
        </Metric>}
        {g.receipt && <Metric label={'내 기록 · ' + g.receipt.label} pnl={g.receipt.pnl}>
          {formatSignedBean(g.receipt.pnl)}
        </Metric>}
      </div>
    }}</Records>
  </div>
}
