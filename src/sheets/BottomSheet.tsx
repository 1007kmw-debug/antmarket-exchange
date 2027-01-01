import { type CoinDef } from '../coins'
import { AssetBadge, CloseIcon } from '../Icons'

import type { ReactNode } from 'react'

type Props = {
  label: string
  onClose: () => void
  className?: string
  onContentClick?: () => void
  children: ReactNode
}

export function BottomSheet({ label, onClose, className, onContentClick, children }: Props) {
  return (
    <div className="order-sheet-backdrop" onClick={onClose}>
      <div
        className={className ? `order-sheet ${className}` : 'order-sheet'}
        role="dialog"
        aria-modal="true"
        aria-label={label}
        onClick={e => {
          e.stopPropagation()
          onContentClick?.()
        }}
      >
        {children}
      </div>
    </div>
  )
}

export function SheetCloseButton({ onClose, label = '닫기' }: { onClose: () => void; label?: string }) {
  return (
    <button type="button" className="sheet-close-x" aria-label={label} onClick={onClose}>
      <CloseIcon size={20} />
    </button>
  )
}

export function ModalHeader({ title, subtitle, onClose }: { title: string; subtitle?: string; onClose: () => void }) {
  return (
    <div className="modal-head">
      <div className="modal-title-group">
        <h2 className="modal-title">{title}</h2>
        {subtitle && <p className="modal-subtitle">{subtitle}</p>}
      </div>
      <SheetCloseButton onClose={onClose} />
    </div>
  )
}

export function SheetTitle({ coin, title, detail }: { coin: CoinDef; title: string; detail?: string }) {
  return (
    <div className="sheet-title-block">
      <span className="sheet-coin-chip">
        <AssetBadge coin={coin} size={18} />
        <span className="sheet-coin-name">{coin.name}</span>
        <span className="sheet-coin-ticker">{detail ?? coin.ticker}</span>
      </span>
      <strong className="sheet-action-title">{title}</strong>
    </div>
  )
}
