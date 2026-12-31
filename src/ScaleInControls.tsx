import { formatBean } from './currency'
import type { Position } from './engine'

type Props = {
  position: Position
  price: number
  cash: number
  disabled?: boolean
  onScaleIn: (ratio: number) => void
}

export function ScaleInControls({ position, price, cash, disabled = false, onScaleIn }: Props) {
  const { side, leverage, avgEntryPrice } = position
  const isAvgDown = side === 'long' ? price < avgEntryPrice : price > avgEntryPrice

  return (
    <>
      <div className="scale-head-row">
        <div className="scale-head-left">
          <span className={`scale-badge ${isAvgDown ? 'water' : 'fire'}`}>
            {isAvgDown ? '물타기' : '불타기'}
          </span>
          <span className="scale-lev-lock">{leverage}배 유지</span>
        </div>
        <span className="scale-cash tabular">주문 가능 {formatBean(cash)}</span>
      </div>
      <div className="scale-btn-grid">
        {[0.25, 0.5, 1].map(ratio => (
          <button
            key={ratio}
            type="button"
            className={`scale-btn${ratio === 1 ? ' allin' : ''} ${side}`}
            disabled={disabled || cash < 1}
            onClick={() => onScaleIn(ratio)}
          >
            {ratio === 1 ? '+올인' : `+${ratio * 100}%`}
          </button>
        ))}
      </div>
    </>
  )
}
