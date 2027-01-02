import { useEffect, useState } from 'react'
import type { BadgeId, BadgeProfile } from '../api'
import { CHAT_BADGES } from '../chatBadges'
import { getBadgeVisual } from '../chatFeed'
import { ChatBadgeAvatar, ChatTitlePill } from '../views/ChatBadgeParts'
import { BottomSheet, SheetCloseButton } from './BottomSheet'

type Props = {
  profile: BadgeProfile
  nickname: string
  busy: boolean
  isServerMode: boolean
  onEquip: (badgeId: BadgeId | null) => Promise<void> | void
  onClose: () => void
}

export function BadgeGallerySheet({
  profile,
  nickname,
  busy,
  isServerMode,
  onEquip,
  onClose
}: Props) {
  const [selected, setSelected] = useState<BadgeId | null>(profile.equippedBadge)

  useEffect(() => {
    if (!busy) setSelected(profile.equippedBadge)
  }, [profile.equippedBadge, busy])

  const unlockedSet = new Set<BadgeId>(profile.unlockedBadges)
  const unlockedCount = unlockedSet.size
  const totalCount = CHAT_BADGES.length
  const progressPct = Math.round((unlockedCount / totalCount) * 100)
  const selectedVisual = getBadgeVisual(selected)
  const isSelectedLocked = selected !== null && !unlockedSet.has(selected)
  const accentClass = selectedVisual?.accentBar ? ` badge-${selected}` : ''
  const displayNick = nickname.trim() || '야수개미'

  return (
    <BottomSheet label="뱃지 도감" className="badge-gallery-sheet" onClose={onClose}>
      <div className="badge-sheet-head">
        <div className="modal-title-group">
          <h2 className="modal-title">뱃지 도감</h2>
          <p className="modal-subtitle">대회 우승·연승으로 얻은 프레임과 칭호를 장착해요</p>
        </div>
        <div className="badge-sheet-head-right">
          <span className="modal-tint-badge gold tabular">
            보유 {unlockedCount} / {totalCount}
          </span>
          <SheetCloseButton onClose={onClose} />
        </div>
      </div>

      <div className="badge-progress-track" aria-hidden="true">
        <div className="badge-progress-fill" style={{ width: `${progressPct}%` }} />
      </div>

      <div className="badge-preview-box">
        <span className="badge-preview-label">피드 미리보기</span>
        <div className="badge-preview-card">
          <article className={`feed-post preview${accentClass}`}>
            <div className="feed-post-head">
              <ChatBadgeAvatar nickname={displayNick} badgeId={selected} />
              <div className="feed-post-ident">
                {selected && <ChatTitlePill badgeId={selected} />}
                <div className="feed-post-userline">
                  <span className={`feed-post-nick${selectedVisual?.winnerNick ? ` is-winner badge-${selected}` : ''}`}>
                    {displayNick}
                  </span>
                  <span className="feed-hold-chip long">롱 보유</span>
                  <span className="feed-post-time">방금</span>
                </div>
              </div>
            </div>
            <p className="feed-post-body">차트 흐름 보고 진입했어요. 오늘도 좋은 결과!</p>
            <div className="feed-post-actions">
              <span className="feed-like-btn static tabular">🔥 공감 12</span>
            </div>
          </article>
        </div>
      </div>

      <div className="badge-grid">
        {CHAT_BADGES.map(badge => {
          const unlocked = unlockedSet.has(badge.id)
          const active = selected === badge.id
          const visual = getBadgeVisual(badge.id)
          return (
            <button
              key={badge.id}
              type="button"
              className={`badge-card${unlocked ? ' unlocked' : ' locked'}${active ? ' selected' : ''}`}
              disabled={busy}
              aria-pressed={active}
              onClick={() => setSelected(badge.id)}
            >
              <div className="badge-card-top">
                <ChatBadgeAvatar nickname={displayNick} badgeId={badge.id} size="sm" />
                <span className={`badge-card-status${active && unlocked ? ' selected' : unlocked ? ' unlocked' : ''}`}>
                  {active && !unlocked ? '🔒 미리보기' : active ? '선택됨' : unlocked ? '보유' : '🔒'}
                </span>
              </div>
              <ChatTitlePill badgeId={badge.id} />
              <span className="badge-card-cond">{unlocked ? badge.condition : visual?.unlockHint}</span>
            </button>
          )
        })}

        <button
          type="button"
          className={`badge-card none-card${selected === null ? ' selected' : ''}`}
          disabled={busy}
          aria-pressed={selected === null}
          onClick={() => setSelected(null)}
        >
          <ChatBadgeAvatar nickname={displayNick} badgeId={null} size="sm" />
          <div className="badge-none-copy">
            <strong>꾸미기 없음</strong>
            <small>기본 원형 프로필로 표시해요</small>
          </div>
          <span className={`badge-card-status${selected === null ? ' selected' : ''}`}>
            {selected === null ? '선택됨' : '기본'}
          </span>
        </button>
      </div>

      <div className="modal-cta-stack">
        <button
          type="button"
          className="modal-primary-btn"
          disabled={busy || isSelectedLocked}
          onClick={() => { if (!isSelectedLocked) void onEquip(selected) }}
        >
          {busy ? '적용하는 중...' : isSelectedLocked ? '달성 후 장착 가능' : '장착 완료'}
        </button>
        {!isServerMode && (
          <p className="badge-local-note">실시간 서버 연결 시 뱃지 해금과 장착이 계정에 저장돼요.</p>
        )}
      </div>
    </BottomSheet>
  )
}
