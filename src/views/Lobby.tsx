import { Metric } from './Records'
import { BeanIcon, GuideNavIcon, MissionIcon, SettingsIcon, WaveBoltIcon } from '../Icons'
import { formatBean, formatCompactBean } from '../currency'
import type { MissionView } from '../missionSync'
import type { MissionId } from '../missions'

type Missions = {
  state: MissionView | null
  openMissions: () => void
}

export function HomeTab({ guide, state, openMissions, equity, count, holdings, openAssets, trade, claim, busy, error, canRescue, onOpenRescue }: Missions & {
  guide: () => void
  equity: number
  count: number
  holdings: number
  openAssets: () => void
  trade: (id?: MissionId) => void
  claim: (id: MissionId) => void
  busy: MissionId | null
  error: string | null
  canRescue?: boolean
  onOpenRescue?: () => void
}) {
  return <>
    <section className="section-card vault">
      <div className="pair">
        <button className="stat-label" onClick={openAssets}>기본 계좌 · 총자산 ›</button>
        <button className="tour-chip" onClick={guide}><GuideNavIcon size={14}/> 둘러보기</button>
      </div>
      <strong className="balance">{formatBean(equity)}</strong>
      {holdings ? <Metric label="보유 포지션">{holdings}개</Metric> : <p>지금은 쉬고 있는 콩이에요</p>}
      {canRescue && onOpenRescue ? (
        <div className="vault-actions vault-rescue-actions">
          <button type="button" className="amber vault-rescue-pill" onClick={onOpenRescue}>
            무료 콩 받기
          </button>
          <button type="button" onClick={() => trade()}>
            상장 종목 {count}개 ›
          </button>
        </div>
      ) : (
        <button className="amber pair" onClick={() => trade()}>
          <span>상장 종목 <b>{count}개</b> 둘러보기</span><span>→</span>
        </button>
      )}
    </section>
    <section data-tour-id="quests" className="section-card">
      <button data-tour-demo className="pair" onClick={openMissions}>
        <strong>일일 미션</strong><span>상세 보기 ›</span>
      </button>
      <Metric label="매일 자정에 새로 시작해요">{state?.completedCount ?? '–'}/4 완료</Metric>
      {error && <button className="secondary-btn" onClick={openMissions}>{error} · 다시 확인</button>}
      {!state && !error && <p role="status">미션을 불러오고 있어요</p>}
      {state?.missions.map(m => <div className="quest" key={m.id}>
        <span className="medal"><BeanIcon size={21}/></span>
        <div><b>{m.title}</b><small>+{formatCompactBean(m.rewardBeans)} <span className="stat-label">진행 <b>{m.progress}/{m.target}</b></span></small></div>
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
    <button className="section-card pair" data-tour-menu onClick={guide}><strong><GuideNavIcon size={18}/> 이용 안내</strong>›</button>
    <button className="section-card pair" onClick={settings}><strong><SettingsIcon size={18}/> 사운드 · 진동 · 테마 설정</strong>›</button>
    {children}
    <section className="section-card">
      <h3>콩으로 즐기는 가상 시장</h3>
      <p>야수증권은 모의 거래 시뮬레이션이에요. 콩은 게임 안에서만 사용할 수 있어요.</p>
    </section>
  </>
}
