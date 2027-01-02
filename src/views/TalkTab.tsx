import { useEffect, useMemo, useRef, useState } from 'react'
import { type BadgeId, type ChatMessageDto } from '../api'
import {
  compactTalkTimeline,
  type TalkEntry,
  filterTalkFeed,
  formatAlertDisplayText,
  getAlertBadgeMeta,
  isTraderAlert,
  shouldShowAiBadge
} from '../alertFeed'
import {
  formatAttachChipSummary,
  formatFeedPostTime,
  getBadgeVisual,
  getChatBadgeDef,
  resolveChatHoldingSide,
  type AttachPositionCandidate
} from '../chatFeed'
import { type CoinDef } from '../coins'
import { type Position, type RoomState, type TradeSide } from '../engine'
import { formatChatTimeHHMM } from '../marketSync'
import { ChatBadgeAvatar, ChatPositionCard, ChatTitlePill } from './ChatBadgeParts'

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
  attachCandidate: AttachPositionCandidate | null
  equippedBadge: BadgeId | null
  onSendChat: (coinId: string, text: string, side: TradeSide | undefined, attachPosition: boolean) => boolean
  onToggleLike: (coinId: string, messageId: string) => void
  onOpenBadgeSheet: () => void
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
  attachCandidate,
  equippedBadge,
  onSendChat,
  onToggleLike,
  onOpenBadgeSheet,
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
  const [attachPosition, setAttachPosition] = useState(false)

  useEffect(() => {
    setAttachPosition(false)
  }, [selectedCoin.id])

  useEffect(() => {
    if (!attachCandidate && attachPosition) {
      setAttachPosition(false)
    }
  }, [attachCandidate, attachPosition])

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
    const shouldAttach = attachPosition && !!attachCandidate
    const ok = onSendChat(selectedCoin.id, trimmed, selectedPos?.side, shouldAttach)
    if (ok) {
      setDraft('')
      setAttachPosition(false)
      feedPinnedRef.current = true
      setHasUnreadFeed(false)
    }
  }

  const equippedDef = getChatBadgeDef(equippedBadge)

  const renderTimelineItems = () => {
    const snap = clockSnapshotRef.current
    const serverNowMs = snap.wallMs + serverOffsetMs

    return timeline.map(entry => {
      if (entry.type === 'chat') {
        const msg = entry.chat
        const isSelf = msg.senderId === myPublicId || msg.senderId === 'local-self'
        const isReported = reportedIds.has(msg.id)
        const badgeId = isReported ? null : (msg.badgeId ?? null)
        const visual = getBadgeVisual(badgeId)
        const holdSide = isReported ? null : resolveChatHoldingSide(msg)
        const timeStr = formatFeedPostTime(msg.createdAt, serverNowMs)
        const likeCount = Math.max(0, msg.likeCount ?? 0)
        const liked = msg.liked === true
        const canAct = !isSelf && !isReported
        const displayNick = msg.senderNickname || (isSelf ? nickname : '야수개미')
        const postClasses = [
          'feed-post',
          isSelf ? 'self' : '',
          visual?.accentBar ? `badge-${badgeId}` : ''
        ].filter(Boolean).join(' ')

        return (
          <article key={entry.id} className={postClasses}>
            <div className="feed-post-head">
              <ChatBadgeAvatar nickname={displayNick} badgeId={badgeId} />
              <div className="feed-post-ident">
                {badgeId && <ChatTitlePill badgeId={badgeId} />}
                <div className="feed-post-userline">
                  {canAct ? (
                    <button
                      type="button"
                      className={`feed-post-nick-btn${visual?.winnerNick ? ' is-winner' : ''}`}
                      onClick={() => onOpenChatAction(msg)}
                    >
                      {displayNick}
                    </button>
                  ) : (
                    <span className={`feed-post-nick${visual?.winnerNick ? ' is-winner' : ''}`}>
                      {displayNick}
                    </span>
                  )}
                  {holdSide && (
                    <span className={`feed-hold-chip ${holdSide}`}>
                      {holdSide === 'long' ? '롱 보유' : '숏 보유'}
                    </span>
                  )}
                  {timeStr && <span className="feed-post-time tabular">{timeStr}</span>}
                </div>
              </div>
              {canAct && (
                <button
                  type="button"
                  className="chat-more-btn"
                  aria-label={`${displayNick} 메시지 신고 또는 차단`}
                  onClick={() => onOpenChatAction(msg)}
                >
                  ⋯
                </button>
              )}
            </div>
            <p className={`feed-post-body${isReported ? ' reported' : ''}`}>
              {isReported ? '신고 접수된 메시지입니다' : msg.text}
            </p>
            {!isReported && msg.positionCard && <ChatPositionCard card={msg.positionCard} />}
            {!isReported && (
              <div className="feed-post-actions">
                <button
                  type="button"
                  className={`feed-like-btn tabular${liked ? ' liked' : ''}`}
                  aria-pressed={liked}
                  onClick={() => onToggleLike(selectedCoin.id, msg.id)}
                >
                  <span aria-hidden="true">🔥</span>
                  <span>공감 {likeCount}</span>
                </button>
              </div>
            )}
          </article>
        )
      }

      const item = entry.item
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
          <div key={entry.id} className="feed-sys-wrap">
            <div className="feed-alert-row">
              <div className={`feed-alert-card tone-${meta.tone}`}>
                <span className={`alert-badge tone-${meta.tone}`}>{meta.badge}</span>
                <span className="feed-alert-text tabular">{alertText}</span>
                {context}
              </div>
            </div>
          </div>
        )
      }

      if (item.kind === 'shill') {
        const isBot = shouldShowAiBadge(item)
        const sideLabel = item.senderSide === 'long' ? '롱 보유' : item.senderSide === 'short' ? '숏 보유' : null
        const mentionToken =
          isBot && nickname && item.text.startsWith(`@${nickname}`)
            ? `@${nickname}`
            : null
        return (
          <article key={entry.id} className={`feed-post${isBot ? ' is-bot' : ''}`}>
            <div className="feed-post-head">
              <ChatBadgeAvatar badgeId={null} />
              <div className="feed-post-ident">
                <div className="feed-post-userline">
                  <span className={isBot ? 'feed-post-nick is-bot' : 'feed-post-nick'}>
                    {item.isSelf ? '나' : item.sender || '야수'}
                  </span>
                  {isBot && (
                    <span className="chat-ai-badge" aria-label="AI 봇">
                      AI
                    </span>
                  )}
                  {sideLabel && item.senderSide && (
                    <span className={`feed-hold-chip ${item.senderSide}`}>{sideLabel}</span>
                  )}
                  {!sideLabel && item.senderBadge && (
                    <span className="chat-badge">{item.senderBadge}</span>
                  )}
                  <span className="feed-post-time tabular">{time}</span>
                </div>
              </div>
            </div>
            <p className={`feed-post-body${isBot ? ' is-bot' : ''}`}>
              {mentionToken ? (
                <>
                  <span className="chat-mention">{mentionToken}</span>
                  {item.text.slice(mentionToken.length)}
                </>
              ) : (
                item.text
              )}
            </p>
          </article>
        )
      }

      if (item.kind === 'entry' || item.kind === 'rumor') {
        return (
          <div key={entry.id} className="feed-sys-wrap">
            <div className="feed-sys">
              <span>{item.kind === 'rumor' ? `안내 · ${item.text}` : item.text}</span>
              {context}
            </div>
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
          <div key={entry.id} className="feed-sys-wrap">
            <div className="feed-exit-row">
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
          </div>
        )
      }

      if (item.kind === 'whale' || (item.kind === 'squeeze' && item.tone === 'danger')) {
        const cleaned = item.text.replace(/^[💥🐋🐍]+\s*/u, '').trim()
        if (item.kind === 'squeeze' && item.tone === 'danger') {
          const mLiq = cleaned.match(/^(.*?)\s*(강제 청산)!?$/)
          return (
            <div key={entry.id} className="feed-sys-wrap">
              <div className="feed-event-row">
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
            </div>
          )
        }
        const mWhale = cleaned.match(
          /^(.*?)\s*(익절 탈출|반익절|부분청산|전량 매도|롱 진입|숏 진입|롱 물타기|롱 불타기|숏 물타기|숏 불타기)!?$/
        )
        const actionWord = mWhale ? mWhale[2] : ''
        const whaleTone = /익절|롱/.test(actionWord) ? 'up' : /숏|손절/.test(actionWord) ? 'down' : 'gold'
        return (
          <div key={entry.id} className="feed-sys-wrap">
            <div className="feed-event-row">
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
          </div>
        )
      }

      return (
        <div key={entry.id} className="feed-sys-wrap">
          <div className={`feed-banner kind-${item.kind} tone-${item.tone}`}>
            <span>{item.text}</span>
            {context}
          </div>
        </div>
      )
    })
  }

  const renderBottomComposer = () => (
    <div className="talk-bottom-dock">
      <div className="chat-composer-tools">
        <button
          type="button"
          className={`chat-attach-chip tabular${attachPosition && attachCandidate ? ` active side-${attachCandidate.side}` : ''}`}
          disabled={!attachCandidate}
          aria-pressed={attachPosition && !!attachCandidate}
          onClick={() => attachCandidate && setAttachPosition(v => !v)}
        >
          <span aria-hidden="true">📈</span>
          <span>
            포지션 인증 첨부
            {attachPosition && attachCandidate ? ` (${formatAttachChipSummary(attachCandidate)})` : ''}
          </span>
        </button>
        {equippedBadge && equippedDef ? (
          <button
            type="button"
            className="chat-equipped-pill-btn"
            aria-label={`${equippedDef.label} 장착 중, 뱃지 도감 열기`}
            onClick={onOpenBadgeSheet}
          >
            <ChatTitlePill badgeId={equippedBadge} />
          </button>
        ) : (
          <button
            type="button"
            className="chat-equipped-empty-pill"
            onClick={onOpenBadgeSheet}
          >
            프로필 꾸미기
          </button>
        )}
      </div>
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
            placeholder="한줄톡을 남겨보세요..."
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
