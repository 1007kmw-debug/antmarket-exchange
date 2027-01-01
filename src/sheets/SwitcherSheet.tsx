import { type MarketState } from '../engine'
import { formatPriceBean, formatSignedPercent } from '../currency'
import { calcRefChangePct, getCoinRefPrice } from '../dailyOpen'
import { getRoomLivePrice } from '../chartUtils'
import { AssetBadge, StarIcon } from '../Icons'
import { BottomSheet } from './BottomSheet'

type Props = {
  m: MarketState
  favorites: string[]
  selectedCoinId: string | null
  toggleFavorite: (coinId: string) => void
  openRoom: (coinId: string) => void
  onClose: () => void
}

export function SwitcherSheet({
  m,
  favorites,
  selectedCoinId,
  toggleFavorite,
  openRoom,
  onClose
}: Props) {
  return (
    <BottomSheet label="종목 빠른 전환" onClose={onClose}>
      <div className="order-sheet-head">
        <strong>종목 빠른 전환</strong>
        <button type="button" className="order-close-btn" onClick={onClose}>
          닫기
        </button>
      </div>
      <div className="switcher-list">
        {[...m.activeCoins]
          .sort((a, b) => Number(favorites.includes(b.id)) - Number(favorites.includes(a.id)))
          .map(coin => {
            const room = m.rooms[coin.id]
            if (!room) return null
            const isFav = favorites.includes(coin.id)
            const isCurrent = coin.id === selectedCoinId
            const pos = m.player.positions[coin.id]
            const isDelisted = room.status === 'delisted'
            const refPrice = getCoinRefPrice(m, coin.id, coin.basePrice)
            const lp = isDelisted ? 0 : getRoomLivePrice(room, coin.basePrice)
            const pct = isDelisted ? -100 : calcRefChangePct(lp, refPrice)
            const leftSec = Math.max(0, Math.ceil((room.relistAt ?? m.nowSec) - m.nowSec))
            return (
              <div
                key={coin.id}
                role="button"
                tabIndex={0}
                className={`switcher-row${isCurrent ? ' current' : ''}${isDelisted ? ' delisted' : ''}`}
                onClick={() => openRoom(coin.id)}
                onKeyDown={e => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault()
                    openRoom(coin.id)
                  }
                }}
              >
                <button
                  type="button"
                  className={`fav-star-btn${isFav ? ' active' : ''}`}
                  aria-label={isFav ? `${coin.name} 관심 해제` : `${coin.name} 관심 등록`}
                  onClick={e => {
                    e.stopPropagation()
                    toggleFavorite(coin.id)
                  }}
                >
                  <StarIcon filled={isFav} size={14} />
                </button>
                <span className="switcher-emoji">
                  <AssetBadge coin={coin} size={20} />
                </span>
                <div className="switcher-name-col">
                  <div className="switcher-name">
                    <span className="switcher-name-text">{coin.name}</span>
                    {coin.delistable && <span className="season-ver-badge tabular" aria-label={`시즌 ${room.roundNum}`}>
                      {room.roundNum}.0
                    </span>}
                    <span className="hero-ticker">{coin.ticker}</span>
                    {pos && (
                      <span className={`hold-dot ${pos.side}`}>
                        {pos.side === 'long' ? '롱' : '공매도'} {pos.leverage}배
                      </span>
                    )}
                  </div>
                  {coin.delistable && <span className="ultra-warning">초고위험 · 상폐 주의</span>}
                </div>
                <div className="switcher-price-col tabular">
                  {isDelisted ? (
                    <span className="chg-pill delisted">정지 · {leftSec}초</span>
                  ) : (
                    <>
                      <span className="switcher-price">{formatPriceBean(lp)}</span>
                      <span className={`chg-pill ${pct >= 400 ? 'hot' : pct >= 0 ? 'up' : 'down'}`}>
                        {formatSignedPercent(pct)}
                      </span>
                    </>
                  )}
                </div>
              </div>
            )
          })}
      </div>
    </BottomSheet>
  )
}
