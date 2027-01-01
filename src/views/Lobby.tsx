import { useState } from 'react'
import { BeanIcon, GuideNavIcon, MissionIcon, SettingsIcon, TrophyNavIcon, WaveBoltIcon } from '../Icons'
import { formatBean, formatCompactBean } from '../currency'
import type { MissionView } from '../missionSync'
import type { MissionId } from '../missions'

type Missions = {
  state: MissionView | null
  openMissions: () => void
}

export function HomeTab({ state, openMissions, equity, count, holdings, openAssets, trade, claim, busy, error }: Missions & {
  equity: number
  count: number
  holdings: number
  openAssets: () => void
  trade: (id?: MissionId) => void
  claim: (id: MissionId) => void
  busy: MissionId | null
  error: string | null
}) {
  return <>
    <section className="section-card vault">
      <button className="pair" onClick={openAssets}>
        <span>기본 계좌 · 총자산</span><span>자산 보기 ›</span>
      </button>
      <strong className="balance">{formatBean(equity)}</strong>
      <p>{holdings ? `보유 포지션 ${holdings}개` : '지금은 쉬고 있는 콩이에요'}</p>
      <button className="amber pair" onClick={() => trade()}>
        <span>상장 종목 {count}개 둘러보기</span><span>→</span>
      </button>
    </section>
    <section className="section-card">
      <button className="pair" onClick={openMissions}>
        <strong>일일 미션</strong><span>상세 보기 ›</span>
      </button>
      <p>매일 자정에 새로 시작해요 · {state?.completedCount ?? '–'}/4 완료</p>
      {error && <button className="secondary-btn" onClick={openMissions}>{error} · 다시 확인</button>}
      {!state && !error && <p role="status">미션을 불러오고 있어요</p>}
      {state?.missions.map(m => <div className="quest" key={m.id}>
        <span className="medal"><BeanIcon size={21}/></span>
        <div><b>{m.title}</b><small>+{formatCompactBean(m.rewardBeans)} · {m.progress}/{m.target}</small></div>
        <button className={m.completed && !m.claimed ? 'amber' : ''}
          disabled={m.claimed || (m.completed && !!busy)}
          onClick={() => m.completed ? claim(m.id) : trade(m.id)}>
          {m.claimed ? '완료' : busy === m.id ? '지급 중' : m.completed ? '수령' : '도전'}
        </button>
      </div>)}
    </section>
  </>
}

export function Segments({ labels, selected, change }: {
  labels: string[]
  selected: number
  change: (i: number) => void
}) {
  return <div className="segments">{labels.map((label, i) =>
    <button key={label} aria-pressed={selected === i} onClick={() => change(i)}>{label}</button>
  )}</div>
}

export function RankingPreview() {
  const [mode, setMode] = useState(0)
  return <section className="section-card">
    <Segments labels={['전체', '대회']} selected={mode} change={setMode}/>
    <div className="rank-preview">
      <span className="medal"><TrophyNavIcon size={36}/></span>
      <h3>{mode ? '대회 랭킹을 준비하고 있어요' : '야수들의 순위를 준비하고 있어요'}</h3>
      <p>{mode ? '대회가 열리면 참가자들의 성적을 모아 볼 수 있어요.' : '곧 다른 야수들과 콩 수익률을 비교할 수 있어요.'}</p>
    </div>
  </section>
}

export function MoreTab({ state, openMissions, guide, settings, notice, children }: Missions & {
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
    <button className="section-card pair" onClick={guide}><strong><GuideNavIcon size={18}/> 이용 안내</strong>›</button>
    <button className="section-card pair" onClick={settings}><strong><SettingsIcon size={18}/> 사운드 · 진동 · 테마 설정</strong>›</button>
    {children}
    <section className="section-card">
      <h3>콩으로 즐기는 가상 시장</h3>
      <p>야수증권은 모의 거래 시뮬레이션이에요. 콩은 현금으로 바꾸거나 실제 거래에 쓸 수 없어요.</p>
    </section>
  </>
}
