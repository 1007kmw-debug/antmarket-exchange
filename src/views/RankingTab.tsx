import { Metric, pnlTone } from './Records'
import { memo, useState } from 'react'
import { formatBean, formatCompactBean } from '../currency'
import { formatSignedBean } from '../uiFormat'
import { tiers, tierLabels, rate, timeLeft, useLeagueRead, type Board, type LeagueUI, type Standing } from '../leagueApi'

const scopes = ['all', 'contest', 'friends']
const periods = ['today', 'month', 'all']
const metrics = ['return', 'profit', 'prediction', 'asset']
const titles = ['야수왕', '불타는 뿔', '콩 수집가']

function value(row: Standing, metric: number) {
  if (metric === 1) return formatSignedBean(row.profit)
  if (metric === 2) return row.prediction + '회 적중'
  if (metric === 3) return formatBean(row.asset)
  return rate(row.returnRate)
}

function metricTone(row: Standing, metric: number) {
  return metric < 2 ? pnlTone(row.profit) : ''
}

function Medal({ place }: { place: number }) {
  const metal = 'medal-' + place
  return <svg className="podium-medal" viewBox="0 0 52 52" aria-hidden="true">
    <defs>
      <linearGradient id={metal} x1="0" y1="0" x2="0.7" y2="1">
        <stop stopColor="var(--shine)"/>
        <stop offset=".55" stopColor="var(--metal)"/>
        <stop offset="1" stopColor="var(--edge)"/>
      </linearGradient>
    </defs>
    <circle cx="26" cy="26" r="24" fill={'url(#' + metal + ')'} stroke="var(--shine)" strokeWidth="2"/>
    <circle cx="26" cy="26" r="19.5" fill="none" stroke="currentColor" strokeOpacity=".35"/>
    <path d="M11 19a17 17 0 0 1 23-8" fill="none" stroke="white" strokeOpacity=".62" strokeLinecap="round"/>
    <text x="26" y="34" textAnchor="middle" fill="currentColor" fontSize="23" fontWeight="900">{place}</text>
  </svg>
}

const Podium = memo(function Podium({ rows, metric }: { rows: Standing[]; metric: number }) {
  return <div data-tour-id="podium" className="podium tabular">
    {[2, 1, 3].map(place => {
      const row = rows[place - 1]
      return <div key={place} className={'podium-slot place-' + place + (row ? '' : ' empty')}>
        <small className="podium-title">
          {place === 1 && <svg width="16" height="16" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
            <path d="M2 6l4.5 3L10 3l3.5 6L18 6l-1.8 8H3.8zM4 15.5h12v2H4z"/>
            <circle cx="2" cy="5" r="1.3"/><circle cx="18" cy="5" r="1.3"/><circle cx="10" cy="2" r="1.3"/>
          </svg>}
          {titles[place - 1]}
        </small>
        <strong title={row?.nickname}>{row?.nickname ?? '도전 대기'}</strong>
        <b className={row ? metricTone(row, metric) : undefined}>{row ? value(row, metric) : '—'}</b>
        {metric !== 0 && <span className={pnlTone(row?.profit)}>{row ? rate(row.returnRate) : '—'}</span>}
        <div className="podium-step" role="img" aria-label={place + '위'}><Medal place={place}/></div>
      </div>
    })}
  </div>
})

export function RankingTab({ league, openDuel }: { league: LeagueUI; openDuel: () => void }) {
  const { scope, select, tierIndex, changeTier, period, changePeriod, contest, duel, live, now } = league
  const [metric, changeMetric] = useState(0)
  const path = '/rankings?scope=' + scopes[scope] + '&period=' + (scope === 1 ? tiers[tierIndex] : periods[period]) + '&metric=' + metrics[metric]
  const result = useLeagueRead<Board>(live ? path : null, league.revision)
  const board = result?.data
  const mine = board?.me
  const active = duel && duel.status !== 'none' && duel.status !== 'finished'
  const hasUnjoinedContest = !!contest?.tiers.some(track => !track.joined)
  const periodLabels = scope === 1 ? tierLabels : ['오늘', '이번 달', '누적']
  const periodSelected = scope === 1 ? tierIndex : period
  const handlePeriodChange = scope === 1 ? changeTier : changePeriod
  return <>
    <div className="league-filters">
      <div className="rank-scope-tabs" role="tablist" aria-label="순위 범위">
        {['전체 순위', '대회', '친구'].map((label, i) => (
          <button
            key={label}
            type="button"
            role="tab"
            aria-selected={scope === i}
            className="rank-scope-btn"
            onClick={() => select(i)}
          >
            <span>{label}</span>
            {i === 1 && hasUnjoinedContest && <i className="rank-tab-dot" aria-hidden="true" />}
          </button>
        ))}
      </div>
      <div className="rank-period-seg" role="group" aria-label="집계 기간">
        {periodLabels.map((label, i) => (
          <button
            key={label}
            type="button"
            aria-pressed={periodSelected === i}
            className="rank-period-btn"
            onClick={() => handlePeriodChange(i)}
          >
            {label}
          </button>
        ))}
      </div>
      <div className="rank-metric-row" role="group" aria-label="정렬 기준">
        {['수익률', '수익콩', '예측', '총자산'].map((label, i) => (
          <button
            key={label}
            type="button"
            aria-pressed={metric === i}
            className="rank-metric-btn"
            onClick={() => changeMetric(i)}
          >
            {label}
          </button>
        ))}
      </div>
    </div>
    <section data-tour-id="contest" className="section-card league-summary">
      <div className="pair"><strong>{['야수 순위', tierLabels[tierIndex] + ' 야수왕 대회', '친구 대결'][scope]}</strong>
        <span className="stat-label">참가 <b>{board ? board.participants + '명' : '—'}</b></span>
      </div>
      {!board ? <p>{result?.failed ? '순위를 다시 불러올게요.' : league.message}</p>
        : board.endsAt ? <Metric label="마감까지">{timeLeft(board.endsAt, now)}</Metric>
        : <p>{scope === 2 ? '코드로 친구와 24시간 수익률을 겨뤄요.' : '첫 계좌부터 지금까지의 기록이에요.'}</p>}
      {scope === 0 && board && !mine && <p>{metric === 2
        ? '해당 기간에 방향 예측에 참여하면 순위에 올라요.'
        : '해당 기간에 거래하거나 포지션을 보유하면 순위에 올라요.'}</p>}
      {scope === 1 && contest && <>
        <div className="contest-prizes tabular">
          {contest.rewards.map((beans, i) => (
            <div key={i} className={`prize-slot prize-${i + 1}`}>
              <span className="prize-rank-badge">{i + 1}위</span>
              <strong className="prize-amount">{formatCompactBean(beans)}</strong>
            </div>
          ))}
        </div>
        <p>참가만 해도 <b>+{formatCompactBean(contest.joinReward)}</b>을 즉시 받아요. 참가 직후 자산 기준 수익률(0.00% 시작)로 공정하게 겨뤄요.</p>
        {contest.previousRank && <Metric label="지난 대회 · 보너스 지급 완료">{contest.previousRank}위</Metric>}
        {contest.stats ? <Metric label="참가 중 · 내 수익률" pnl={contest.stats.returnRate}>{rate(contest.stats.returnRate)}</Metric> :
          <button className="amber league-cta" disabled={league.busy || !live}
            onClick={() => league.post('/contest/join', { tier: contest.tier }, `${tierLabels[tierIndex]} 야수왕 대회 참가! +${formatCompactBean(contest.joinReward)} 지급`)}>대회 참가하기 (참가만 해도 +{formatCompactBean(contest.joinReward)})</button>}
      </>}
      {scope === 2 && <button className="amber league-cta" onClick={openDuel}>
        {active ? '대결 코드 확인' : '친구와 대결하기'}
      </button>}
    </section>
    {board && <section className="section-card league-board">
      <Podium rows={board.rankings} metric={metric}/>
      {board.rankings.slice(3).map(row => <div className="standing-row" key={row.publicId}>
        <span>{row.rank}</span><strong>{row.nickname}{row.self && ' · 나'}</strong>
        <b className={metricTone(row, metric)}>{value(row, metric)}</b>
      </div>)}
      {!board.participants && <p className="muted-empty">첫 도전자를 기다리고 있어요.</p>}
    </section>}
    <div className="my-standing pair">
      <span className="stat-label">내 순위 {mine && <b>{mine.rank}위</b>}</span>
      <b className={mine ? metricTone(mine, metric) : undefined}>{mine ? value(mine, metric) : board ? '참가 전' : '—'}</b>
    </div>
  </>
}
