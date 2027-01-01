import { useEffect, useMemo, useState } from 'react'
import { AssetBadge, WaveBoltIcon } from '../Icons'
import { formatPriceBean, formatSignedPercent } from '../currency'
import type { MarketState } from '../engine'
import {
  INITIAL_MAP_ORDER,
  beastIndex,
  marketQuotes,
  reconcilePinnedIds,
  refreshMapSort,
  resolveMapTiles,
  selectMapSort,
  type BigMove,
  type MapOrderState,
  type MapSort,
  type Quote,
  type ThemeFilter
} from '../homeMarket'

const themes: [ThemeFilter, string][] = [
  ['all', '전체'], ['semi', '반도체·AI'], ['bigtech', '빅테크·모빌'],
  ['platform', '국내 플랫폼'], ['crypto', '디지털자산'], ['ultra', '초고위험']
]
const sorts: [MapSort, string][] = [
  ['default', '기본순'],
  ['range', '변동폭'],
  ['rise', '상승률'],
  ['fall', '하락률']
]
const clock = new Intl.DateTimeFormat('ko-KR', {
  timeZone: 'Asia/Seoul', hourCycle: 'h23', hour: '2-digit', minute: '2-digit', second: '2-digit'
})

function tileColor(pct: number) {
  if (Math.abs(pct) < 0.05) return 'var(--pill)'
  const weight = 10 + 90 * Math.min(1, Math.abs(pct) / 6)
  return `color-mix(in srgb, var(--heat-${pct > 0 ? 'up' : 'down'}) ${weight}%, var(--pill))`
}

function tone(pct: number) {
  return Math.abs(pct) < 0.05 ? '' : pct > 0 ? 'color-up' : 'color-down'
}

type Open = (id: string) => void

function HeatMap({ quotes, open }: { quotes: Quote[], open: Open }) {
  const [theme, setTheme] = useState<ThemeFilter>('all')
  const [order, setOrder] = useState<MapOrderState>(INITIAL_MAP_ORDER)
  const [expanded, expand] = useState(false)
  const rosterKey = quotes.map(q => q.coin.id).sort().join(',')
  useEffect(() => {
    setOrder(prev => {
      if (prev.sort === 'default') return prev
      const nextPinned = reconcilePinnedIds(quotes, prev.sort, prev.pinnedIds)
      return nextPinned === prev.pinnedIds ? prev : { ...prev, pinnedIds: nextPinned }
    })
  }, [rosterKey])
  const tiles = resolveMapTiles(quotes, theme, order.sort, order.pinnedIds)
  const visible = expanded ? tiles : tiles.slice(0, 8)
  return <section data-tour-id="heat" className="section-card heat-map">
    <h3>종목 지도 <small>{tiles.length}종</small></h3>
    <div className="map-themes" role="group" aria-label="종목 테마">
      {themes.map(([id, name]) => <button data-tour-demo key={id} aria-pressed={id === theme}
        onClick={() => { setTheme(id); expand(false) }}>{name}</button>)}
    </div>
    <div className="map-sorts" role="group" aria-label="종목 정렬">
      {sorts.map(([id, name]) => <button data-tour-demo key={id} aria-pressed={id === order.sort}
        onClick={() => setOrder(selectMapSort(quotes, id))}>{name}</button>)}
      {order.sort !== 'default' && <button type="button" data-tour-demo className="map-refresh"
        aria-label="현재 시세로 다시 정렬" title="현재 시세로 다시 정렬"
        onClick={() => setOrder(prev => refreshMapSort(prev, quotes))}>↻</button>}
    </div>
    <div className="heat-grid">
      {visible.map(({ coin, pct, halted }) =>
        <button data-tour-demo className="heat-tile" key={coin.id} onClick={() => open(coin.id)}
          style={{ backgroundColor: tileColor(halted ? 0 : pct) }}>
          <AssetBadge coin={coin} size={21}/>
          <span>{coin.name}</span>
          <b>{halted ? '거래 정지' : formatSignedPercent(pct)}</b>
        </button>)}
    </div>
    {!tiles.length && <p>이 테마에는 거래 중인 종목이 없어요.</p>}
    <div className="heat-key">
      −6% <div>{[-6,-4,-2,0,2,4,6].map(n => <i key={n} style={{ background: tileColor(n) }}/>)}</div> +6%
    </div>
    <p>오전 9시 기준가 대비 변동이 클수록 색이 짙어져요. 종목을 눌러 차트를 확인하세요.</p>
    {tiles.length > 8 && <button data-tour-demo className="map-expand" aria-expanded={expanded} onClick={() => expand(!expanded)}>
      {expanded ? '접기 ⌃' : '모두 펼치기 ⌄'}
    </button>}
  </section>
}

function Sentiment({ quotes }: { quotes: Quote[] }) {
  const { up, down, count, score, label } = beastIndex(quotes)
  const note = score < 20 ? '강한 하락세가 시장 전반에 번졌어요.'
    : score < 40 ? '하락 쪽으로 무게가 기울었어요.'
    : score <= 60 ? '아직 뚜렷한 쏠림이 없어요.'
    : score <= 80 ? '상승 쪽으로 힘이 실리고 있어요.' : '강한 상승세에 시장이 달아올랐어요.'
  return <section data-tour-id="mood" className="section-card sentiment">
    <div className="pair"><strong>야수 심리 지수</strong><b className="reward">{label}</b></div>
    <div className="pair mood-value">
      <b>{score}<small>점</small></b>
      <span>상승 <strong className="color-up">{up}</strong> · 보합 <strong>{count - up - down}</strong> · 하락 <strong className="color-down">{down}</strong></span>
    </div>
    <div className="mood-track" role="meter" aria-label="야수 심리 지수" aria-valuemin={0} aria-valuemax={100}
      aria-valuenow={score} aria-valuetext={score + '점 ' + label}>
      <i style={{ left: score + '%' }}/>
    </div>
    <div className="pair mood-scale"><span>공포</span><span>중립</span><span>과열</span></div>
    <p>{count ? note : '시세를 기다리고 있어요.'}</p>
  </section>
}

function Moves({ rows }: { rows: BigMove[] }) {
  const [expanded, expand] = useState(false)
  return <section className="section-card big-moves">
    <div className="pair">
      <strong><WaveBoltIcon size={18}/>실시간 빅 무브</strong>
      {rows.length > 3 && <button aria-expanded={expanded} onClick={() => expand(!expanded)}>
        {expanded ? '접기' : '모두 보기'}
      </button>}
    </div>
    {!rows.length && <p className="muted-empty">큰 움직임이 잡히면 여기에 표시돼요.</p>}
    {(expanded ? rows : rows.slice(0, 3)).map(row =>
      <div className="move-line" key={row.id}>
        <b className={row.label === '청산' ? 'closed' : row.pct > 0 ? 'rise' : 'fall'}>{row.label}</b>
        <div><strong>{row.ticker}</strong> <time>{clock.format(row.at)}</time><small>{row.detail}</small></div>
        <strong className={tone(row.pct)}>{formatSignedPercent(row.pct)}</strong>
      </div>)}
    <p>가상 시뮬레이션 기록이에요. 실제 금융 거래와 무관해요.</p>
  </section>
}

function Spark({ history }: { history: number[] }) {
  const data = history.length > 1 ? history : [1, 1]
  const min = Math.min(...data)
  const range = Math.max(...data) - min
  const y = (v: number) => range ? 39 - (v - min) / range * 34 : 22
  const points = data.map((v, i) => `${2 + i / (data.length - 1) * 124},${y(v).toFixed(1)}`)
  return <svg viewBox="0 0 130 44" aria-hidden="true">
    <polyline points={points.join(' ')} fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round"/>
    <circle cx="126" cy={y(data[data.length - 1])} r="3" fill="currentColor"/>
  </svg>
}

type Props = {
  market: MarketState
  live: boolean
  moves: BigMove[]
  open: Open
  trade: () => void
}

export function HomeMarket({ market, live, moves, open, trade }: Props) {
  const quotes = marketQuotes(market)
  const active = quotes.filter(q => q.trading)
  // Keep the strip steady between five-second rankings while prices continue to update.
  const group = active.map(q => q.coin.id).join(',')
  const windowId = Math.floor(market.nowSec / 5)
  const leaderIds = useMemo(() => [...active]
    .sort((a, b) => b.volatility - a.volatility)
    .slice(0, 6).map(q => q.coin.id), [group, windowId])
  const leaders = leaderIds.map(id => active.find(q => q.coin.id === id)!)
  return <>
    <HeatMap quotes={quotes} open={open}/>
    <Sentiment quotes={active}/>
    <div data-tour-id="moves">
      <Moves rows={moves}/>
      <section className="section-card spotlight">
        <div className="pair"><strong>주목할 종목</strong><button data-tour-demo onClick={() => trade()}>전체 종목 보기 ›</button></div>
        <p>최근 변동성이 큰 종목을 5초마다 골라요.</p>
        <div className="spark-strip">
          {leaders.map(({ coin, price, pct, history }) =>
            <button data-tour-demo key={coin.id} onClick={() => open(coin.id)}>
              <span className="pair"><AssetBadge coin={coin} size={23}/>{coin.ticker}
                <small>{live ? 'LIVE' : '모의'}</small></span>
              <strong>{coin.name}</strong>
              <span className={tone(pct)}><Spark history={history}/></span>
              <span className="pair">{formatPriceBean(price)}<b className={tone(pct)}>{formatSignedPercent(pct)}</b></span>
            </button>)}
        </div>
        {!leaders.length && <p>거래가 시작되면 차트가 표시돼요.</p>}
      </section>
    </div>
  </>
}
