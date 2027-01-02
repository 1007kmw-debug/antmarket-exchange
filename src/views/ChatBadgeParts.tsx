import type { BadgeId, PositionCard } from '../api'
import { getBadgeVisual, getChatBadgeDef, formatSignedPct2 } from '../chatFeed'
import { COIN_BY_ID } from '../coins'
import { formatChatTimeHHMM } from '../marketSync'
import { formatSignedBean } from '../uiFormat'

export function MiniBullMark({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M4.9 5.9C5.2 9.1 7.2 11 9.7 11.3L12 10.6L14.3 11.3C16.8 11 18.8 9.1 19.1 5.9C17.5 8 15.3 8.8 12 8.8C8.7 8.8 6.5 8 4.9 5.9Z"
        fill="currentColor"
      />
      <path
        d="M8 11.8L12 12.6L16 11.8L14.4 16.7L12 18.5L9.6 16.7Z"
        fill="currentColor"
      />
    </svg>
  )
}

export function DefaultProfileMark({ size = 28 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle cx="12" cy="9" r="4" fill="currentColor" />
      <path d="M4.5 22C4.9 17.5 8 15 12 15C16 15 19.1 17.5 19.5 22Z" fill="currentColor" />
    </svg>
  )
}

export function ChatBadgeAvatar({
  badgeId,
  size = 'md'
}: {
  nickname?: string
  badgeId?: BadgeId | null
  size?: 'md' | 'sm'
}) {
  const visual = getBadgeVisual(badgeId)
  const sizeClass = size === 'sm' ? ' size-sm' : ''
  if (!badgeId || !visual) {
    return (
      <span className={`chat-avatar-wrap plain${sizeClass}`} aria-hidden="true">
        <span className="chat-avatar-core plain">
          <DefaultProfileMark size={size === 'sm' ? 24 : 28} />
        </span>
      </span>
    )
  }
  return (
    <span className={`chat-avatar-wrap has-badge badge-${badgeId}${sizeClass}`} aria-hidden="true">
      <span className="chat-avatar-ring" />
      <span className="chat-avatar-core">
        <MiniBullMark size={size === 'sm' ? 16 : 18} />
      </span>
      <span className="chat-avatar-sym">{visual.symbol}</span>
    </span>
  )
}

export function ChatTitlePill({ badgeId }: { badgeId: BadgeId }) {
  const def = getChatBadgeDef(badgeId)
  const visual = getBadgeVisual(badgeId)
  if (!def || !visual) return null
  return (
    <span className={`chat-title-pill badge-${badgeId}`}>
      <span>{def.label}</span>
      <span aria-hidden="true">{visual.symbol}</span>
    </span>
  )
}

export function ChatPositionCard({ card }: { card: PositionCard }) {
  const sideLabel = card.side === 'long' ? '롱' : '숏'
  const roundedPnl = Math.round(card.pnl)
  const pnlTone = roundedPnl > 0 ? 'up' : roundedPnl < 0 ? 'down' : 'flat'
  const coinName = COIN_BY_ID[card.coinId]?.name ?? card.coinId
  const timeStr = formatChatTimeHHMM(card.asOf)

  return (
    <div className="feed-pos-card">
      <div className={`feed-pos-badge ${card.side}`}>
        <strong>{sideLabel}</strong>
        <span className="tabular">{card.leverage}배</span>
      </div>
      <div className="feed-pos-body">
        <span className="feed-pos-status">
          {card.status === 'open' ? '들고 있는 포지션' : '청산한 포지션'}
        </span>
        <strong className={`feed-pos-pnl tabular ${pnlTone}`}>
          {formatSignedBean(card.pnl)} ({formatSignedPct2(card.returnPct)})
        </strong>
        <span className="feed-pos-meta tabular">
          {coinName} {card.season}.0 · {card.status === 'open' ? '인증' : '청산'} {timeStr}
        </span>
      </div>
    </div>
  )
}
