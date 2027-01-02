import { Metric } from './Records'
import { memo, useState } from 'react'
import { formatSignedBean } from '../uiFormat'
import { Segments } from './Lobby'

const pnlUnits = [[1, ''], [1e3, '천'], [1e4, '만'], [1e8, '억'], [1e12, '조'], [1e16, '경']] as const

function compactPnl(value: number) {
  const amount = Math.abs(Math.round(value))
  if (!amount) return '0'
  for (const [i, [scale, unit]] of pnlUnits.entries()) {
    const n = amount / scale
    const rounded = n < 10 ? Math.round(n * 10) / 10 : Math.round(n)
    // Promote rounded boundaries too, so 9,999 reads as 1만 instead of 10천.
    if (rounded * scale >= (pnlUnits[i + 1]?.[0] ?? Infinity)) continue
    return (value > 0 ? '+' : '-') + rounded + unit
  }
  return formatSignedBean(value)
}

export const ProfitHistory = memo(function ProfitHistory({ days, live, today }: {
  days: Map<string, number>, live: boolean, today: string
}) {
  const [view, setView] = useState(0)
  const [offset, setOffset] = useState(0)
  const [selected, select] = useState('')
  const first = new Date(today.slice(0, 7) + '-01T00:00:00Z')
  first.setUTCMonth(first.getUTCMonth() + offset)
  const month = first.toISOString().slice(0, 7)
  const length = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate()
  const dates = Array.from({ length }, (_, i) => month + '-' + String(i + 1).padStart(2, '0'))
  const entries = dates.filter(d => days.has(d))
  const values = entries.map(d => days.get(d)!)
  const total = values.reduce((a, b) => a + b, 0)
  const max = Math.max(1, ...values.map(Math.abs))
  const points = entries.map((d, i) => ({
    date: d, x: 8 + (Number(d.slice(-2)) - 1) * 284 / (length - 1), y: 60 - values[i] / max * 50
  }))
  const focus = entries.includes(selected) ? selected : entries.at(-1)
  return <section data-tour-id="calendar" className="section-card profits">
    <div className="pair">
      <strong>날짜별 손익</strong>
      <Segments labels={['달력', '그래프']} selected={view} change={setView}/>
    </div>
    <div className="pair month">
      <button data-tour-demo aria-label="지난달" onClick={() => setOffset(offset - 1)}>‹</button>
      <b>{first.getUTCFullYear()}년 {first.getUTCMonth() + 1}월</b>
      <button data-tour-demo aria-label="다음 달" disabled={!offset} onClick={() => setOffset(offset + 1)}>›</button>
    </div>
    {view === 0 ? <div className="calendar">
      {[...'일월화수목금토'].map(day => <small key={day}>{day}</small>)}
      {dates.map((d, i) => {
        const pnl = days.get(d)
        return <button data-tour-demo key={d} style={i ? undefined : { gridColumnStart: first.getUTCDay() + 1 }}
          aria-label={pnl == null ? undefined : (i + 1) + '일 ' + formatSignedBean(pnl)}
          disabled={pnl == null} aria-pressed={focus === d} onClick={() => select(d)}
          className={pnl == null ? '' : pnl > 0 ? 'gain' : pnl < 0 ? 'loss' : 'flat'}>
          <span>{i + 1}</span>
          {pnl != null && <b>{compactPnl(pnl)}</b>}
        </button>
      })}
    </div> : focus && <>
      <svg viewBox="0 0 300 120" aria-label="일별 실현 손익">
        <path d="M0 60H300" stroke="var(--muted)" strokeDasharray="3 4"/>
        <polyline fill="none" stroke="var(--brand-gold)" strokeWidth="2.5"
          points={points.map(p => p.x + ',' + p.y).join(' ')}/>
        {points.map(p => <g key={p.date} onClick={() => select(p.date)}>
          <circle cx={p.x} cy={p.y} r={focus === p.date ? 5 : 3} fill="var(--brand-gold)"/>
          <circle cx={p.x} cy={p.y} r={9} fill="transparent"/>
        </g>)}
      </svg>
      <div className="pair"><small>1일</small><small>0콩 기준</small><small>{length}일</small></div>
    </>}
    {focus ? <div className="subtotal">
      <Metric label={Number(focus.slice(-2)) + '일 손익'} pnl={days.get(focus)}>{formatSignedBean(days.get(focus)!)}</Metric>
      <Metric label="월 합계" pnl={total}>{formatSignedBean(total)}</Metric>
    </div> : <p className="muted-empty">이달에 기록된 청산 손익이 없어요.</p>}
    <p>{live ? '최근 거래 내역' : '이번 실행 중 기록한 청산'} 기준 · 한국 시간</p>
  </section>
// Offline P&L is updated in place, so only skip unchanged server snapshots.
}, (prev, next) => prev.live && next.live && prev.days === next.days && prev.today === next.today)
