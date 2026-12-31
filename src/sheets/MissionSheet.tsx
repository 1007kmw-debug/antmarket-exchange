import { formatCompactBean } from '../currency'
import { DAILY_MISSIONS, type MissionId } from '../missions'
import type { MissionView } from '../missionSync'
import { BottomSheet } from './BottomSheet'

type Props = {
  missionState: MissionView | null
  claimingMissionId: MissionId | null
  error: string | null
  onRetry: () => void
  handleClaimMission: (id: MissionId) => void
  onClose: () => void
}

export function MissionSheet({
  missionState,
  claimingMissionId,
  error,
  onRetry,
  handleClaimMission,
  onClose
}: Props) {
  return (
    <BottomSheet className="mission-sheet" label="오늘의 미션" onClose={onClose}>
      <div className="order-sheet-head">
        <strong>오늘의 미션 {missionState?.completedCount ?? '–'}/{DAILY_MISSIONS.length}</strong>
        <button type="button" className="order-close-btn" onClick={onClose}>
          닫기
        </button>
      </div>
      <div className="order-sheet-meta tabular">
        <span>연속 수익 {missionState?.winStreak ?? '–'}연승</span>
        <span className="color-gold">매일 00:00 KST 초기화</span>
      </div>
      {error ? (
        <div className="mission-status" role="status">
          <span>{error}</span>
          <button type="button" className="mission-claim-btn" onClick={onRetry}>다시 불러오기</button>
        </div>
      ) : !missionState && <div className="mission-status" role="status">미션을 불러오는 중...</div>}
      <div className="mission-list">
        {missionState?.missions.map(def => {
          const { progress: prog, completed: done, claimed } = def
          const pct = Math.min(100, Math.round((prog / def.target) * 100))
          return (
            <div key={def.id} className={`mission-card${done && !claimed ? ' ready' : ''}${claimed ? ' claimed' : ''}`}>
              <div className="mission-card-top">
                <div>
                  <strong>{def.title}</strong>
                  <p>{def.desc}</p>
                </div>
                <span className="mission-reward tabular">+{formatCompactBean(def.rewardBeans)}</span>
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
                  disabled={!done || claimed || claimingMissionId !== null}
                  onClick={() => handleClaimMission(def.id)}
                >
                  {claimingMissionId === def.id ? '지급 중...' : claimed ? '수령 완료' : done ? '보상 받기' : '진행 중'}
                </button>
              </div>
            </div>
          )
        })}
      </div>
    </BottomSheet>
  )
}
