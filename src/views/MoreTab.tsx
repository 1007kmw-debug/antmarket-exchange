import type { BadgeProfile } from '../api'
import { CHAT_BADGES } from '../chatBadges'
import { getChatBadgeDef } from '../chatFeed'
import { formatCompactBean } from '../currency'
import { GuideNavIcon, MissionIcon, SettingsIcon, TrophyNavIcon, WaveBoltIcon } from '../Icons'
import type { Missions } from './Lobby'

export default function MoreTab({ state, openMissions, guide, settings, badgeProfile, openBadges, notice, children }: Missions & {
  guide: () => void
  settings: () => void
  badgeProfile?: BadgeProfile
  openBadges?: () => void
  children: React.ReactNode
  notice: string
}) {
  const ready = state?.missions.filter(m => m.completed && !m.claimed) ?? []
  const reward = ready.reduce((sum, m) => sum + m.rewardBeans, 0)
  const unlockedCount = badgeProfile?.unlockedBadges.length ?? 0
  const equippedLabel = getChatBadgeDef(badgeProfile?.equippedBadge)?.label
  return <>
    <section className="section-card">
      <h3><WaveBoltIcon size={16}/> 공지</h3>
      <p>{notice}</p>
    </section>
    <button className="section-card pair" onClick={openMissions}>
      <strong><MissionIcon size={18}/> 일일 미션</strong>
      <span className="reward">{state ? `수령 가능 ${ready.length}건 · ${formatCompactBean(reward)}` : '상세 보기'} ›</span>
    </button>
    {openBadges && (
      <button type="button" className="section-card pair" onClick={openBadges}>
        <strong><TrophyNavIcon size={18}/> 뱃지 도감</strong>
        <span className="reward tabular">
          {equippedLabel ? `${equippedLabel} · ${unlockedCount}/${CHAT_BADGES.length}` : `보유 ${unlockedCount}/${CHAT_BADGES.length}`} ›
        </span>
      </button>
    )}
    <button className="section-card pair" data-tour-menu onClick={guide}><strong><GuideNavIcon size={18}/> 이용 안내</strong>›</button>
    <button className="section-card pair" onClick={settings}><strong><SettingsIcon size={18}/> 사운드 · 진동 · 테마 설정</strong>›</button>
    {children}
    <section className="section-card">
      <h3>콩으로 즐기는 가상 시장</h3>
      <p>야수증권은 모의 거래 시뮬레이션이에요. 콩은 게임 안에서만 사용할 수 있어요.</p>
    </section>
  </>
}
