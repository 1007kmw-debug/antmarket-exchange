import { useEffect, useRef, useState } from 'react'
import { type CoinDef, LONG_SHILLS, SHORT_SHILLS } from '../coins'
import { COPY } from '../copy'
import { MEGAPHONE_COST, type Position, type RoomState, type TradeSide } from '../engine'
import { formatCompactBean } from '../currency'
import { AvatarBadge } from '../Icons'

type Props = {
  selectedCoin: CoinDef
  selectedRoom: RoomState
  selectedPos: Position | undefined
  isSelectedDelisted: boolean
  talkFilter: 'all' | 'chat'
  setTalkFilter: (filter: 'all' | 'chat') => void
  handleShill: (id: string, text: string, paid?: boolean) => void
  nickname: string
  cash: number
}

export function TalkTab({
  selectedCoin,
  selectedRoom,
  selectedPos,
  isSelectedDelisted,
  talkFilter,
  setTalkFilter,
  handleShill,
  nickname,
  cash
}: Props) {
  const feedScrollRef = useRef<HTMLDivElement | null>(null)
  const feedPinnedRef = useRef(true)
  const prevLatestFeedIdRef = useRef<string | null>(null)

  const [hasUnreadFeed, setHasUnreadFeed] = useState(false)

  // Extension slot for future mini profile popup (badges, total equity, record)
  const handleProfileChipClick = (_target: {
    nickname: string
    badge?: string
    isSelf?: boolean
    side?: TradeSide
  }) => {}


  const filtered = talkFilter === 'chat' ? selectedRoom.feed.filter(i => i.kind === 'shill') : selectedRoom.feed
  const latestVisibleFeedId = filtered[0]?.id ?? null
  const latestVisibleFeedIsSelf = !!filtered[0]?.isSelf

  const scrollFeedToBottom = () => {
    const el = feedScrollRef.current
    if (el) el.scrollTop = el.scrollHeight
    feedPinnedRef.current = true
    setHasUnreadFeed(false)
  }

  const handleFeedScroll = () => {
    const el = feedScrollRef.current
    if (!el) return
    const distFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight
    const nearBottom = distFromBottom <= 36
    feedPinnedRef.current = nearBottom
    if (nearBottom) setHasUnreadFeed(false)
  }

  useEffect(() => {
    feedPinnedRef.current = true
    setHasUnreadFeed(false)
    prevLatestFeedIdRef.current = latestVisibleFeedId
    const raf = requestAnimationFrame(() => {
      const el = feedScrollRef.current
      if (el) el.scrollTop = el.scrollHeight
    })
    return () => cancelAnimationFrame(raf)
  }, [selectedCoin.id, talkFilter])

  useEffect(() => {
    if (!latestVisibleFeedId) return
    if (latestVisibleFeedId === prevLatestFeedIdRef.current) return
    prevLatestFeedIdRef.current = latestVisibleFeedId
    if (feedPinnedRef.current || latestVisibleFeedIsSelf) {
      feedPinnedRef.current = true
      setHasUnreadFeed(false)
      requestAnimationFrame(() => {
        const el = feedScrollRef.current
        if (el) el.scrollTop = el.scrollHeight
      })
    } else {
      setHasUnreadFeed(true)
    }
  }, [latestVisibleFeedId, latestVisibleFeedIsSelf])

  const renderFeedItems = () => {
    if (filtered.length === 0) {
      return (
        <div className="feed-empty-hint">
          {talkFilter === 'chat'
            ? '아직 채팅이 없습니다. 먼저 한마디 남겨보세요.'
            : '아직 기록이 없습니다. 먼저 한마디 남겨보세요.'}
        </div>
      )
    }
    return [...filtered].reverse().map(item => {
      if (item.kind === 'shill') {
        const sideClass = item.senderSide ? ` side-${item.senderSide}` : ''
        const sideLabel = item.senderSide === 'long' ? '롱' : item.senderSide === 'short' ? '공매도' : null
        const mentionToken =
          !item.isSelf && nickname && item.text.startsWith(`@${nickname}`)
            ? `@${nickname}`
            : null
        return (
          <div key={item.id} className={`feed-chat-row${item.isSelf ? ' self' : ''}`}>
            {!item.isSelf && (
              <AvatarBadge name={item.sender || '개미'} side={item.senderSide} isSelf={false} />
            )}
            <div className={`feed-chat-col${item.isSelf ? ' self' : ''}`}>
              <button
                type="button"
                className="chat-sender-chip"
                onClick={() =>
                  handleProfileChipClick({
                    nickname: item.sender || '',
                    badge: item.senderBadge,
                    isSelf: item.isSelf,
                    side: item.senderSide
                  })
                }
              >
                <span className="chat-nick">{item.isSelf ? '나' : item.sender || '개미'}</span>
                {sideLabel && <span className={`chat-badge${sideClass}`}>{sideLabel}</span>}
                {!sideLabel && item.senderBadge && (
                  <span className="chat-badge">{item.senderBadge}</span>
                )}
              </button>
              <div className={`chat-bubble${item.isSelf ? ' self' : ''}${sideClass}`}>
                {mentionToken ? (
                  <>
                    <span className="chat-mention">{mentionToken}</span>
                    {item.text.slice(mentionToken.length)}
                  </>
                ) : (
                  item.text
                )}
              </div>
            </div>
          </div>
        )
      }

      if (item.kind === 'entry' || item.kind === 'rumor') {
        return (
          <div key={item.id} className="feed-sys">
            {item.kind === 'rumor' ? `안내 · ${item.text}` : item.text}
          </div>
        )
      }

      if (item.kind === 'exit') {
        const isZeroPct =
          item.tone === 'neutral' || /(?:^|\s)[+-]?0%(?:\s|$)/.test(item.text)
        const exitToneClass: 'up' | 'down' | 'neutral' = isZeroPct
          ? 'neutral'
          : item.tone === 'down'
            ? 'down'
            : 'up'
        const mStd = item.text.match(
          /^(.*?)\s+([+-]?\d+%\s*(?:익절 탈출|손절 탈출|반익절|부분청산|익절|손절|탈출))$/
        )
        const mBracket = !mStd
          ? item.text.match(/^(\[[^\]]+\])\s*(.*?)(?:\s*·\s*(손익\s*[+-]?[\d,]+콩))?$/)
          : null
        return (
          <div key={item.id} className="feed-exit-row">
            <span className={`feed-exit-pill tabular ${exitToneClass}`}>
              <span className={`feed-pill-dot ${exitToneClass}`} aria-hidden="true" />
              {mStd ? (
                <>
                  <span className="feed-pill-name">{mStd[1]}</span>
                  <span className={`feed-pill-key ${exitToneClass}`}>{mStd[2]}</span>
                </>
              ) : mBracket ? (
                <>
                  <span className={`feed-pill-key ${exitToneClass}`}>{mBracket[1]}</span>
                  {mBracket[2] && <span className="feed-pill-name">{mBracket[2]}</span>}
                  {mBracket[3] && <span className={`feed-pill-key ${exitToneClass}`}>{mBracket[3]}</span>}
                </>
              ) : (
                <span className={`feed-pill-key ${exitToneClass}`}>{item.text}</span>
              )}
            </span>
          </div>
        )
      }

      if (item.kind === 'whale' || (item.kind === 'squeeze' && item.tone === 'danger')) {
        const cleaned = item.text.replace(/^[💥🐋🐍]+\s*/u, '').trim()
        if (item.kind === 'squeeze' && item.tone === 'danger') {
          const mLiq = cleaned.match(/^(.*?)\s*(강제 청산)!?$/)
          return (
            <div key={item.id} className="feed-event-row">
              <span className={`feed-event-chip liq${item.isSelf ? ' is-self' : ''}`}>
                <span className="feed-pill-dot warn" aria-hidden="true" />
                {mLiq ? (
                  <>
                    <span className="feed-pill-name">{mLiq[1]}</span>
                    <span className="feed-pill-key warn">{mLiq[2]}</span>
                  </>
                ) : (
                  <span className="feed-pill-key warn">{cleaned}</span>
                )}
              </span>
            </div>
          )
        }
        const mWhale = cleaned.match(
          /^(.*?)\s*(익절 탈출|반익절|부분청산|전량 매도|롱 진입|숏 진입|롱 물타기|롱 불타기|숏 물타기|숏 불타기)!?$/
        )
        const actionWord = mWhale ? mWhale[2] : ''
        const whaleTone = /익절|롱/.test(actionWord) ? 'up' : /숏|손절/.test(actionWord) ? 'down' : 'gold'
        return (
          <div key={item.id} className="feed-event-row">
            <span className={`feed-event-chip whale${item.isSelf ? ' is-self' : ''}`}>
              <span className="feed-pill-dot gold" aria-hidden="true" />
              {mWhale ? (
                <>
                  <span className="feed-pill-name">{mWhale[1]}</span>
                  <span className={`feed-pill-key ${whaleTone}`}>{actionWord}</span>
                </>
              ) : (
                <span className="feed-pill-name">{cleaned}</span>
              )}
            </span>
          </div>
        )
      }

      return (
        <div key={item.id} className={`feed-banner kind-${item.kind} tone-${item.tone}`}>
          {item.text}
        </div>
      )
    })
  }

  const renderQuickTalkBar = (coinId: string, side: TradeSide | undefined) => {
    const shills = side === 'short' ? SHORT_SHILLS.slice(0, 2) : LONG_SHILLS.slice(0, 2)
    return (
      <div className="feed-quick-bar">
        {shills.map(txt => (
          <button
            key={txt}
            type="button"
            className="shill-btn"
            onClick={() => handleShill(coinId, txt, false)}
          >
            {txt}
          </button>
        ))}
        <button
          type="button"
          className="shill-btn paid"
          disabled={cash < MEGAPHONE_COST}
          onClick={() => handleShill(coinId, '', true)}
        >
          {COPY.paidBroadcastLabel(formatCompactBean(MEGAPHONE_COST))}
        </button>
      </div>
    )
  }

  return (
    <div className="talk-tab-wrap">
      <div className="feed-header">
        <span className="live-pill">
          <span className="live-dot" />
          LIVE
        </span>
        <span className="feed-header-title">한줄톡</span>
        <span className="feed-header-count tabular">{selectedRoom.riders}명</span>
        <div className="talk-filter-seg" role="tablist" aria-label="한줄톡 필터">
          <button
            type="button"
            role="tab"
            aria-selected={talkFilter === 'all'}
            className={`talk-filter-btn${talkFilter === 'all' ? ' active' : ''}`}
            onClick={() => setTalkFilter('all')}
          >
            전체
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={talkFilter === 'chat'}
            className={`talk-filter-btn${talkFilter === 'chat' ? ' active' : ''}`}
            onClick={() => setTalkFilter('chat')}
          >
            채팅만
          </button>
        </div>
      </div>
      <div className="room-feed-stage">
        <div ref={feedScrollRef} className="room-feed" onScroll={handleFeedScroll}>
          <div className="room-feed-list">
            {renderFeedItems()}
          </div>
        </div>
        {hasUnreadFeed && (
          <button
            type="button"
            className="feed-jump-btn"
            onClick={scrollFeedToBottom}
          >
            ↓ 새 메시지
          </button>
        )}
      </div>
      {!isSelectedDelisted && renderQuickTalkBar(selectedCoin.id, selectedPos?.side)}
    </div>
  )
}
