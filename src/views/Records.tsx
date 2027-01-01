import { useState, type ReactNode } from 'react'

export function pnlTone(value = 0) {
  return value > 0 ? 'color-up' : value < 0 ? 'color-down' : ''
}

export function Metric({ label, children, pnl }: { label: string; children: ReactNode; pnl?: number }) {
  return <span className="metric">
    <span>{label}</span><b className={pnlTone(pnl)}>{children}</b>
  </span>
}

export function Records<T>({ items, initial, step, children }: {
  items: T[]
  initial: number
  step: number
  children: (item: T) => ReactNode
}) {
  const [limit, setLimit] = useState(initial)
  const remaining = items.length - limit
  return <>
    {items.slice(0, limit).map(children)}
    {items.length > initial && <div className="record-actions">
      {remaining > 0 && <button onClick={() => setLimit(limit + step)}>더 보기 (남은 {remaining}건)</button>}
      {limit > initial && <button onClick={e => {
        e.currentTarget.closest('.graveyard-list, .section-card')?.scrollIntoView({ block: 'start' })
        setLimit(initial)
      }}>접기</button>}
    </div>}
  </>
}
