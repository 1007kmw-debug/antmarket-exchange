import { formatBean } from '../currency'
import { DAILY_MISSIONS, type DailyMissionState, type MissionId } from '../missions'
import { BottomSheet } from './BottomSheet'

type Props = {
  missionState: DailyMissionState
  handleClaimMission: (id: MissionId) => void
  onClose: () => void
}

export function MissionSheet({
  missionState,
  handleClaimMission,
  onClose
}: Props) {
  return (
    <BottomSheet label="오늘의 미션" onClose={onClose}>
      <div className="order-sheet-head">
        <strong>오늘의 미션</strong>
        <button type="button" className="order-close-btn" onClick={onClose}>
          닫기
        </button>
      </div>
      <div className="order-sheet-meta tabular">
        <span>연속 수익 {missionState.winStreak}연승</span>
        <span className="color-gold">매일 자정(KST) 초기화</span>
      </div>
      <div className="mission-list">
        {DAILY_MISSIONS.map(def => {
          const prog = missionState.progress[def.id]
          const done = prog >= def.target
          const claimed = missionState.claimed[def.id]
          const pct = Math.min(100, Math.round((prog / def.target) * 100))
          return (
            <div key={def.id} className={`mission-card${done && !claimed ? ' ready' : ''}${claimed ? ' claimed' : ''}`}>
              <div className="mission-card-top">
                <div>
                  <strong>{def.title}</strong>
                  <p>{def.desc}</p>
                </div>
                <span className="mission-reward tabular">+{formatBean(def.reward)}</span>
              </div>
              <div className="mission-card-foot">
                <div className="mission-bar-wrap">
                  <div className="mission-bar">
                    <div style={{ width: `${pct}%` }} />
                  </div>
                  <span className="mission-prog tabular">
                    {prog}/{def.target}
                  </span>
                </div>
                <button
                  type="button"
                  className={`mission-claim-btn${done && !claimed ? ' ready' : ''}`}
                  disabled={!done || claimed}
                  onClick={() => handleClaimMission(def.id)}
                >
                  {claimed ? '수령 완료' : done ? '보상 받기' : '진행중'}
                </button>
              </div>
            </div>
          )
        })}
      </div>
    </BottomSheet>
  )
}
