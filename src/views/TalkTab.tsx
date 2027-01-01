import { useEffect, useMemo, useRef, useState } from 'react'
import { type ChatMessageDto } from '../api'
import {
  compactTalkTimeline,
  type TalkEntry,
  filterTalkFeed,
  formatAlertDisplayText,
  getAlertBadgeMeta,
  isTraderAlert,
  shouldShowAiBadge
} from '../alertFeed'
import { type CoinDef } from '../coins'
import { type Position, type RoomState, type TradeSide } from '../engine'
import { formatChatTimeHHMM } from '../marketSync'
import { AvatarBadge } from '../Icons'

type Props = {
  selectedCoin: CoinDef
  selectedRoom: RoomState
  selectedPos: Position | undefined
  isSelectedDelisted: boolean
  talkFilter: 'all' | 'chat'
  setTalkFilter: (filter: 'all' | 'chat') => void
  roomChats: ChatMessageDto[]
  myPublicId: string
  wsMode: 'live' | 'local'
  blockedIds: ReadonlySet<string>
  reportedIds: ReadonlySet<string>
  blockedCount: number
  nowSec: number
  serverOffsetMs: number
  onSendChat: (coinId: string, text: string, side: TradeSide | undefined) => boolean
  onOpenChatAction: (msg: ChatMessageDto) => void
  onOpenBlockList: () => void
  nickname: string
}

export function TalkTab({
  selectedCoin,
  selectedRoom,
  selectedPos,
  isSelectedDelisted,
  talkFilter,
  setTalkFilter,
  roomChats,
  myPublicId,
  wsMode,
  blockedIds,
  reportedIds,
  blockedCount,
  nowSec,
  serverOffsetMs,
  onSendChat,
  onOpenChatAction,
  onOpenBlockList,
  nickname
}: Props) {
  const feedScrollRef = useRef<HTMLDivElement | null>(null)
  const feedPinnedRef = useRef(true)
  const prevLatestIdRef = useRef<string | null>(null)
  const clockSnapshotRef = useRef<{ nowSec: number; wallMs: number }>({ nowSec, wallMs: Date.now() })
  if (Math.abs(nowSec - clockSnapshotRef.current.nowSec) > 0.05) {
    clockSnapshotRef.current = { nowSec, wallMs: Date.now() }
  }

  const [hasUnreadFeed, setHasUnreadFeed] = useState(false)
  const [draft, setDraft] = useState('')

  const timeline = useMemo<TalkEntry[]>(() => {
    const snap = clockSnapshotRef.current
    const serverNowMs = snap.wallMs + serverOffsetMs
    const chatItems: TalkEntry[] = roomChats
      .filter(msg => !blockedIds.has(msg.senderId))
      .map(chat => ({
        type: 'chat',
        id: `chat:${chat.id}`,
        sortKey: snap.nowSec + (chat.createdAt - serverNowMs) / 1000,
        chat
      }))

    const rawFeed = filterTalkFeed(selectedRoom.feed, talkFilter)
    const feedItems: TalkEntry[] = rawFeed.reverse().map(item => ({
      type: 'feed',
      id: `feed:${item.id}`,
      sortKey: item.at,
      item
    }))

    return compactTalkTimeline([...chatItems, ...feedItems].sort((a, b) => a.sortKey - b.sortKey))
    // Local simulation prepends to the same array in place.
  }, [roomChats, blockedIds, selectedRoom.feed, selectedRoom.feed[0]?.id, talkFilter, serverOffsetMs])

  const hasUserChat = timeline.some(row => row.type === 'chat' ||
    (row.item.kind === 'shill' && row.item.isSelf))

  const latestEntry = timeline[timeline.length - 1]
  const latestVisibleId = latestEntry?.id ?? null
  const latestVisibleIsSelf = latestEntry
    ? latestEntry.type === 'chat'
      ? latestEntry.chat.senderId === myPublicId || latestEntry.chat.senderId === 'local-self'
      : !!latestEntry.item.isSelf
    : false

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
    prevLatestIdRef.current = latestVisibleId
    const raf = requestAnimationFrame(() => {
      const el = feedScrollRef.current
      if (el) el.scrollTop = el.scrollHeight
    })
    return () => cancelAnimationFrame(raf)
  }, [selectedCoin.id, talkFilter])

  useEffect(() => {
    if (!latestVisibleId) return
    if (latestVisibleId === prevLatestIdRef.current) return
    prevLatestIdRef.current = latestVisibleId
    if (feedPinnedRef.current || latestVisibleIsSelf) {
      feedPinnedRef.current = true
      setHasUnreadFeed(false)
      requestAnimationFrame(() => {
        const el = feedScrollRef.current
        if (el) el.scrollTop = el.scrollHeight
      })
    } else {
      setHasUnreadFeed(true)
    }
  }, [latestVisibleId, latestVisibleIsSelf])

  const submitDraft = () => {
    const trimmed = draft.trim()
    if (!trimmed) return
    const ok = onSendChat(selectedCoin.id, trimmed, selectedPos?.side)
    if (ok) {
      setDraft('')
      feedPinnedRef.current = true
      setHasUnreadFeed(false)
    }
  }

  const renderTimelineItems = () => {
    return timeline.map(entry => {
      if (entry.type === 'chat') {
        const msg = entry.chat
        const isSelf = msg.senderId === myPublicId || msg.senderId === 'local-self'
        const isReported = reportedIds.has(msg.id)
        const sideClass = msg.senderSide ? ` side-${msg.senderSide}` : ''
        const sideLabel = msg.senderSide === 'long' ? '롱' : msg.senderSide === 'short' ? '공매도' : null
        const timeStr = formatChatTimeHHMM(msg.createdAt)
        const canAct = !isSelf && !isReported

        return (
          <div key={entry.id} className={`feed-chat-row${isSelf ? ' self' : ''}`}>
            {!isSelf && (
              <AvatarBadge
                name={msg.senderNickname || '개미'}
                side={isReported ? undefined : msg.senderSide}
                isSelf={false}
              />
            )}
            <div className={`feed-chat-col${isSelf ? ' self' : ''}`}>
              <div className={`chat-meta-row${isSelf ? ' self' : ''}`}>
                {canAct ? (
                  <button
                    type="button"
                    className="chat-sender-chip"
                    onClick={() => onOpenChatAction(msg)}
                  >
                    <span className="chat-nick">{msg.senderNickname || '개미'}</span>
                    {sideLabel && <span className={`chat-badge${sideClass}`}>{sideLabel}</span>}
                  </button>
                ) : (
                  <div className="chat-sender-chip static">
                    <span className="chat-nick">{isSelf ? '나' : msg.senderNickname || '개미'}</span>
                    {!isReported && sideLabel && <span className={`chat-badge${sideClass}`}>{sideLabel}</span>}
                  </div>
                )}
                {timeStr && <span className="chat-time tabular">{timeStr}</span>}
                {canAct && (
                  <button
                    type="button"
                    className="chat-more-btn"
                    aria-label={`${msg.senderNickname || '사용자'} 메시지 신고 또는 차단`}
                    onClick={() => onOpenChatAction(msg)}
                  >
                    ⋯
                  </button>
                )}
              </div>
              <div
                className={`chat-bubble is-human${isSelf ? ' self' : ''}${isReported ? ' reported' : sideClass}`}
              >
                {isReported ? '신고 접수된 메시지입니다' : msg.text}
              </div>
            </div>
          </div>
        )
      }

      const item = entry.item
      const snap = clockSnapshotRef.current
      const time = formatChatTimeHHMM(snap.wallMs + serverOffsetMs + (item.at - snap.nowSec) * 1000)
      const context = (
        <span className="feed-context tabular">
          {entry.repeats && <span className="feed-repeat">×{entry.repeats}</span>}
          <span className="chat-time">{time}</span>
        </span>
      )
      if (isTraderAlert(item)) {
        const meta = getAlertBadgeMeta(item.alert)
        const alertText = formatAlertDisplayText(item)
        return (
          <div key={entry.id} className="feed-alert-row">
            <div className={`feed-alert-card tone-${meta.tone}`}>
              <span className={`alert-badge tone-${meta.tone}`}>{meta.badge}</span>
              <span className="feed-alert-text tabular">{alertText}</span>
              {context}
            </div>
          </div>
        )
      }

      if (item.kind === 'shill') {
        const isBot = shouldShowAiBadge(item)
        const sideClass = item.senderSide ? ` side-${item.senderSide}` : ''
        const sideLabel = item.senderSide === 'long' ? '롱' : item.senderSide === 'short' ? '공매도' : null
        const mentionToken =
          isBot && nickname && item.text.startsWith(`@${nickname}`)
            ? `@${nickname}`
            : null
        return (
          <div key={entry.id} className={`feed-chat-row${item.isSelf ? ' self' : ''}${isBot ? ' is-bot' : ''}`}>
            {isBot && (
              <AvatarBadge name={item.sender || '개미'} side={item.senderSide} isSelf={false} />
            )}
            <div className={`feed-chat-col${item.isSelf ? ' self' : ''}`}>
              <div className={`chat-meta-row${item.isSelf ? ' self' : ''}`}>
                <div className="chat-sender-chip static">
                  <span className={isBot ? 'chat-nick is-bot' : 'chat-nick'}>
                    {item.isSelf ? '나' : item.sender || '개미'}
                  </span>
                  {isBot && (
                    <span className="chat-ai-badge" aria-label="AI 봇">
                      AI
                    </span>
                  )}
                  {sideLabel && <span className={`chat-badge${sideClass}`}>{sideLabel}</span>}
                  {!sideLabel && item.senderBadge && (
                    <span className="chat-badge">{item.senderBadge}</span>
                  )}
                </div>
                <span className="chat-time tabular">{time}</span>
              </div>
              <div className={`chat-bubble${item.isSelf ? ' self' : ''}${isBot ? ' is-bot' : ''}${sideClass}`}>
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
          <div key={entry.id} className="feed-sys">
            <span>{item.kind === 'rumor' ? `안내 · ${item.text}` : item.text}</span>
            {context}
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
          <div key={entry.id} className="feed-exit-row">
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
            {context}
          </div>
        )
      }

      if (item.kind === 'whale' || (item.kind === 'squeeze' && item.tone === 'danger')) {
        const cleaned = item.text.replace(/^[💥🐋🐍]+\s*/u, '').trim()
        if (item.kind === 'squeeze' && item.tone === 'danger') {
          const mLiq = cleaned.match(/^(.*?)\s*(강제 청산)!?$/)
          return (
            <div key={entry.id} className="feed-event-row">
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
              {context}
            </div>
          )
        }
        const mWhale = cleaned.match(
          /^(.*?)\s*(익절 탈출|반익절|부분청산|전량 매도|롱 진입|숏 진입|롱 물타기|롱 불타기|숏 물타기|숏 불타기)!?$/
        )
        const actionWord = mWhale ? mWhale[2] : ''
        const whaleTone = /익절|롱/.test(actionWord) ? 'up' : /숏|손절/.test(actionWord) ? 'down' : 'gold'
        return (
          <div key={entry.id} className="feed-event-row">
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
            {context}
          </div>
        )
      }

      return (
        <div key={entry.id} className={`feed-banner kind-${item.kind} tone-${item.tone}`}>
          <span>{item.text}</span>
          {context}
        </div>
      )
    })
  }

  const renderBottomComposer = () => (
    <div className="talk-bottom-dock">
      <form
        className="chat-composer"
        onSubmit={e => {
          e.preventDefault()
          submitDraft()
        }}
      >
        <div className="chat-input-wrap">
          <input
            type="text"
            className="chat-input"
            maxLength={80}
            value={draft}
            onChange={e => setDraft(e.target.value)}
            onKeyDown={e => {
              if (e.key === 'Enter' && e.nativeEvent.isComposing) {
                e.preventDefault()
              }
            }}
            placeholder="의견을 입력해 보세요 (최대 80자)"
            aria-label="한줄톡 메시지 입력"
            autoComplete="off"
            enterKeyHint="send"
          />
          {draft.length >= 60 && (
            <span className="chat-count tabular">{draft.length}/80</span>
          )}
        </div>
        <button
          type="submit"
          className="chat-send-btn"
          disabled={draft.trim().length === 0}
        >
          전송
        </button>
      </form>
    </div>
  )

  return (
    <div className="talk-tab-wrap">
      <div className="feed-header">
        <span className={`live-pill${wsMode === 'local' ? ' is-local' : ''}`}>
          <span className="live-dot" />
          {wsMode === 'live' ? 'LIVE' : '로컬'}
        </span>
        <span className="feed-header-title">한줄톡</span>
        {selectedRoom.riders > 1 && (
          <span className="feed-header-count tabular">{selectedRoom.riders}명</span>
        )}
        <div className="feed-header-right">
          <button
            type="button"
            className="talk-block-btn"
            onClick={onOpenBlockList}
          >
            <span>차단 관리</span>
            {blockedCount > 0 && <span className="talk-block-count tabular">{blockedCount}</span>}
          </button>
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
      </div>
      <div className="room-feed-stage">
        <div ref={feedScrollRef} className="room-feed" onScroll={handleFeedScroll}>
          <div className="room-feed-list">
            {renderTimelineItems()}
            {!hasUserChat && (
              <div className="feed-empty-hint">
                {isSelectedDelisted ? '남겨진 의견이 없어요.' : '첫 한줄 의견을 남겨보세요'}
              </div>
            )}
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
      {!isSelectedDelisted && renderBottomComposer()}
    </div>
  )
}
