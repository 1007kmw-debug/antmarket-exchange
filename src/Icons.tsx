import type { CSSProperties } from 'react'
import type { CoinDef } from './coins'
import type { TradeSide } from './engine'

export function AntLogoIcon({ size = 20 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <defs>
        <linearGradient id="brand-bull-gold" x1="3" y1="2" x2="21" y2="22" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#F4C14A" />
          <stop offset="55%" stopColor="#D9961E" />
          <stop offset="100%" stopColor="#B06F0C" />
        </linearGradient>
      </defs>
      <circle
        cx="12"
        cy="12"
        r="11"
        fill="url(#brand-bull-gold)"
        stroke="#7A4C07"
        strokeOpacity="0.48"
        strokeWidth="1"
      />
      <path
        d="M4.9 5.9C5.2 9.1 7.2 11 9.7 11.3L12 10.6L14.3 11.3C16.8 11 18.8 9.1 19.1 5.9C17.5 8 15.3 8.8 12 8.8C8.7 8.8 6.5 8 4.9 5.9Z"
        fill="#1E1B16"
      />
      <path
        d="M8 11.8L12 12.6L16 11.8L14.4 16.7L12 18.5L9.6 16.7Z"
        fill="#1E1B16"
      />
    </svg>
  )
}

export function BeanIcon({ size = 13 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M16.5 4.2C11.4 3.5 5.4 7.8 4.4 13.6C3.7 17.6 6.4 20.4 10.2 19.9C15.5 19.2 20.3 13.9 20.1 8.6C20 6.1 18.6 4.5 16.5 4.2Z"
        fill="currentColor"
        fillOpacity="0.24"
        stroke="currentColor"
        strokeWidth="2"
      />
      <path d="M15.2 7.8C12.2 10.3 10.4 13.3 9.2 16.5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  )
}

export function BackChevronIcon({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M15 5L8 12L15 19" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

export function ThemeIcon({ theme, size = 15 }: { theme: 'dark' | 'light'; size?: number }) {
  if (theme === 'dark') {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <circle cx="12" cy="12" r="4.2" stroke="currentColor" strokeWidth="2" />
        <path
          d="M12 3V5.2M12 18.8V21M3 12H5.2M18.8 12H21M5.6 5.6L7.2 7.2M16.8 16.8L18.4 18.4M18.4 5.6L16.8 7.2M7.2 16.8L5.6 18.4"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
        />
      </svg>
    )
  }
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5Z"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinejoin="round"
      />
    </svg>
  )
}

export function SoundIcon({ muted, size = 15 }: { muted: boolean; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M4 9.5H8L13.5 5V19L8 14.5H4V9.5Z"
        stroke="currentColor"
        strokeWidth="1.9"
        strokeLinejoin="round"
      />
      {muted ? (
        <path d="M17 9.5L21 14.5M21 9.5L17 14.5" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" />
      ) : (
        <path
          d="M16.8 8.8A4.8 4.8 0 0 1 16.8 15.2M19.5 6.4A8.2 8.2 0 0 1 19.5 17.6"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
        />
      )}
    </svg>
  )
}

export function TargetOrderIcon({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle cx="12" cy="12" r="8.5" stroke="currentColor" strokeWidth="1.8" />
      <circle cx="12" cy="12" r="4.4" stroke="currentColor" strokeWidth="1.8" />
      <circle cx="12" cy="12" r="1.6" fill="currentColor" />
    </svg>
  )
}

export function ShieldIcon({ size = 13 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M12 3L19 6V11.8C19 16.2 16.1 19.6 12 21C7.9 19.6 5 16.2 5 11.8V6L12 3Z"
        fill="currentColor"
        fillOpacity="0.18"
        stroke="currentColor"
        strokeWidth="1.9"
        strokeLinejoin="round"
      />
      <path d="M8.8 12.1L11 14.3L15.4 9.9" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

export function LockIcon({ size = 14 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <rect x="5" y="10.5" width="14" height="10" rx="2.5" stroke="currentColor" strokeWidth="1.9" />
      <path d="M8.5 10.5V7.8A3.5 3.5 0 0 1 15.5 7.8V10.5" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" />
    </svg>
  )
}

export function StarIcon({ filled = false, size = 14 }: { filled?: boolean; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M12 3.2L14.7 8.7L20.8 9.6L16.4 13.9L17.4 20L12 17.1L6.6 20L7.6 13.9L3.2 9.6L9.3 8.7L12 3.2Z"
        fill={filled ? 'currentColor' : 'none'}
        stroke="currentColor"
        strokeWidth="1.9"
        strokeLinejoin="round"
      />
    </svg>
  )
}

export function ChevronDownIcon({ size = 14 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M6.5 9.5L12 15L17.5 9.5" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

export function MissionIcon({ size = 15 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <rect x="4" y="3.5" width="16" height="17" rx="3" stroke="currentColor" strokeWidth="1.9" />
      <path d="M8.2 9.2L10 11L13.2 7.8" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M8.2 15H15.8" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  )
}

export function AlertTriangleIcon({ size = 13 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M12 3.5L21 19.5H3L12 3.5Z"
        fill="currentColor"
        fillOpacity="0.18"
        stroke="currentColor"
        strokeWidth="1.9"
        strokeLinejoin="round"
      />
      <path d="M12 9.5V13.8" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      <circle cx="12" cy="16.8" r="1.1" fill="currentColor" />
    </svg>
  )
}

export function WaveBoltIcon({ size = 13 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M13.5 2.5L5.5 13H11.5L10.2 21.5L18.5 10.8H12.4L13.5 2.5Z"
        fill="currentColor"
        fillOpacity="0.24"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinejoin="round"
      />
    </svg>
  )
}

export function SettingsIcon({ size = 16 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle cx="12" cy="12" r="3.1" stroke="currentColor" strokeWidth="1.9" />
      <path
        d="M19.4 15A1.65 1.65 0 0 0 19.73 16.82L19.79 16.88A2 2 0 1 1 16.96 19.71L16.9 19.65A1.65 1.65 0 0 0 15.08 19.32A1.65 1.65 0 0 0 14.08 20.83V21A2 2 0 1 1 10.08 21V20.91A1.65 1.65 0 0 0 9 19.4A1.65 1.65 0 0 0 7.18 19.73L7.12 19.79A2 2 0 1 1 4.29 16.96L4.35 16.9A1.65 1.65 0 0 0 4.68 15.08A1.65 1.65 0 0 0 3.17 14.08H3A2 2 0 1 1 3 10.08H3.09A1.65 1.65 0 0 0 4.6 9A1.65 1.65 0 0 0 4.27 7.18L4.21 7.12A2 2 0 1 1 7.04 4.29L7.1 4.35A1.65 1.65 0 0 0 8.92 4.68H9A1.65 1.65 0 0 0 10 3.17V3A2 2 0 1 1 14 3V3.09A1.65 1.65 0 0 0 15 4.6A1.65 1.65 0 0 0 16.82 4.27L16.88 4.21A2 2 0 1 1 19.71 7.04L19.65 7.1A1.65 1.65 0 0 0 19.32 8.92V9A1.65 1.65 0 0 0 20.83 10H21A2 2 0 1 1 21 14H20.91A1.65 1.65 0 0 0 19.4 15Z"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinejoin="round"
      />
    </svg>
  )
}

export function MarketNavIcon({ size = 17 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M7 4V20M17 5V19" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
      <rect x="4.6" y="8" width="4.8" height="7" rx="1.2" fill="currentColor" fillOpacity="0.22" stroke="currentColor" strokeWidth="1.7" />
      <rect x="14.6" y="6.8" width="4.8" height="9.2" rx="1.2" fill="currentColor" fillOpacity="0.22" stroke="currentColor" strokeWidth="1.7" />
    </svg>
  )
}

export function WalletNavIcon({ size = 17 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M16.5 4.2C11.4 3.5 5.4 7.8 4.4 13.6C3.7 17.6 6.4 20.4 10.2 19.9C15.5 19.2 20.3 13.9 20.1 8.6C20 6.1 18.6 4.5 16.5 4.2Z"
        fill="currentColor"
        fillOpacity="0.18"
        stroke="currentColor"
        strokeWidth="1.85"
      />
      <path d="M15.2 7.8C12.2 10.3 10.4 13.3 9.2 16.5" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
    </svg>
  )
}

export function TrophyNavIcon({ size = 17 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M7 4.5H17V9.5C17 12.6 14.8 14.8 12 14.8C9.2 14.8 7 12.6 7 9.5V4.5Z"
        fill="currentColor"
        fillOpacity="0.18"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinejoin="round"
      />
      <path d="M7 6.5H4.8C4.8 9.2 5.7 10.6 7.4 10.9M17 6.5H19.2C19.2 9.2 18.3 10.6 16.6 10.9" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
      <path d="M12 14.8V18.8M8.5 19.5H15.5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  )
}

export function GuideNavIcon({ size = 17 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M5 5.2A2 2 0 0 1 7 3.5H18.5V19.5H7A2 2 0 0 0 5 21V5.2Z"
        fill="currentColor"
        fillOpacity="0.16"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinejoin="round"
      />
      <path d="M9 8.2H14.8M9 12H14.8M5 18.5H18.5" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
    </svg>
  )
}

export function AvatarBadge({
  name,
  side,
  isSelf
}: {
  name: string
  side?: TradeSide
  isSelf?: boolean
}) {
  const bg =
    side === 'long'
      ? 'rgba(240, 68, 82, 0.14)'
      : side === 'short'
        ? 'rgba(49, 130, 246, 0.14)'
        : isSelf
          ? 'rgba(245, 184, 61, 0.16)'
          : 'rgba(140, 152, 173, 0.14)'
  const borderColor =
    side === 'long'
      ? 'rgba(240, 68, 82, 0.28)'
      : side === 'short'
        ? 'rgba(49, 130, 246, 0.28)'
        : isSelf
          ? 'rgba(245, 184, 61, 0.32)'
          : 'rgba(140, 152, 173, 0.24)'
  const fg =
    side === 'long'
      ? '#f04452'
      : side === 'short'
        ? '#3182f6'
        : isSelf
          ? 'var(--brand-gold)'
          : 'var(--text-2)'
  const letter = (name.trim()[0] || '개').toUpperCase()

  return (
    <span
      className="avatar-badge"
      style={{ background: bg, borderColor, color: fg }}
      aria-hidden="true"
    >
      {letter}
    </span>
  )
}

export function AssetBadge({
  coin,
  size = 24
}: {
  coin: Pick<CoinDef, 'ticker' | 'theme' | 'badgeColor'>
  size?: number
}) {
  const iconSize = Math.max(10, Math.round(size * 0.62))
  const style = {
    width: size,
    height: size,
    '--asset-accent': coin.badgeColor
  } as CSSProperties

  return (
    <span className={`asset-badge theme-${coin.theme}`} style={style} aria-hidden="true">
      <svg width={iconSize} height={iconSize} viewBox="0 0 24 24" fill="none">
        {coin.theme === 'semi' && (
          <>
            <rect x="7" y="7" width="10" height="10" rx="2" fill="currentColor" fillOpacity="0.24" stroke="currentColor" strokeWidth="1.9" />
            <path d="M10 4V7M14 4V7M10 17V20M14 17V20M4 10H7M4 14H7M17 10H20M17 14H20" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
            <circle cx="12" cy="12" r="1.8" fill="currentColor" />
          </>
        )}
        {coin.theme === 'bigtech' && (
          <>
            <circle cx="12" cy="12" r="6.8" fill="currentColor" fillOpacity="0.16" stroke="currentColor" strokeWidth="1.8" />
            <ellipse cx="12" cy="12" rx="9.5" ry="3.7" transform="rotate(-24 12 12)" stroke="currentColor" strokeWidth="1.7" />
            <circle cx="18.2" cy="9.2" r="1.5" fill="currentColor" />
          </>
        )}
        {coin.theme === 'platform' && (
          <>
            <path d="M6.8 16.5L12 6.8L17.2 16.5H6.8Z" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" />
            <circle cx="12" cy="6.8" r="2.6" fill="currentColor" fillOpacity="0.28" stroke="currentColor" strokeWidth="1.7" />
            <circle cx="6.8" cy="16.5" r="2.4" fill="currentColor" fillOpacity="0.28" stroke="currentColor" strokeWidth="1.7" />
            <circle cx="17.2" cy="16.5" r="2.4" fill="currentColor" fillOpacity="0.28" stroke="currentColor" strokeWidth="1.7" />
          </>
        )}
        {coin.theme === 'crypto' && (
          <>
            <polygon points="12,3.2 19.6,7.6 19.6,16.4 12,20.8 4.4,16.4 4.4,7.6" fill="currentColor" fillOpacity="0.16" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />
            <polygon points="12,7.5 16.2,12 12,16.5 7.8,12" fill="currentColor" fillOpacity="0.34" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
          </>
        )}
      </svg>
    </span>
  )
}

export function CloseIcon({ size = 20 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M6 6L18 18M18 6L6 18" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" />
    </svg>
  )
}
