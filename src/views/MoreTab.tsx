import { GuideNavIcon, MissionIcon, SettingsIcon, WaveBoltIcon } from '../Icons'
import { formatCompactBean } from '../currency'
import type { Missions } from './Lobby'

export default function MoreTab({ state, openMissions, guide, settings, notice, children }: Missions & {
  guide: () => void
  settings: () => void
  children: React.ReactNode
  notice: string
}) {
  const ready = state?.missions.filter(m => m.completed && !m.claimed) ?? []
  const reward = ready.reduce((sum, m) => sum + m.rewardBeans, 0)
  return <>
    <section className="section-card">
      <h3><WaveBoltIcon size={16}/> 공지</h3>
      <p>{notice}</p>
    </section>
    <button className="section-card pair" onClick={openMissions}>
      <strong><MissionIcon size={18}/> 일일 미션</strong>
      <span className="reward">{state ? `수령 가능 ${ready.length}건 · ${formatCompactBean(reward)}` : '상세 보기'} ›</span>
    </button>
    <button className="section-card pair" data-tour-menu onClick={guide}><strong><GuideNavIcon size={18}/> 이용 안내</strong>›</button>
    <button className="section-card pair" onClick={settings}><strong><SettingsIcon size={18}/> 사운드 · 진동 · 테마 설정</strong>›</button>
    {children}
    <section className="section-card">
      <h3>콩으로 즐기는 가상 시장</h3>
      <p>야수증권은 모의 거래 시뮬레이션이에요. 콩은 게임 안에서만 사용할 수 있어요.</p>
    </section>
  </>
}
