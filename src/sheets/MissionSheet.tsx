import { formatCompactBean } from '../currency'
import { DAILY_MISSIONS, type MissionId } from '../missions'
import type { MissionView } from '../missionSync'
import { BottomSheet, ModalHeader } from './BottomSheet'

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
      <ModalHeader
        title="오늘의 미션"
        subtitle={`완료 ${missionState?.completedCount ?? '–'}/${DAILY_MISSIONS.length} · 연속 수익 ${missionState?.winStreak ?? '–'}연승 · 매일 자정 초기화`}
        onClose={onClose}
      />
      {error ? (
        <div className="mission-status" role="status">
          <span>{error}</span>
          <button type="button" className="mission-claim-btn" onClick={onRetry}>다시 불러오기</button>
        </div>
      ) : !missionState && <div className="mission-status" role="status">미션을 불러오는 중...</div>}
      <div className="mission-row-list">
        {missionState?.missions.map(def => {
          const { progress: prog, completed: done, claimed } = def
          return (
            <div key={def.id} className={`mission-row${done && !claimed ? ' ready' : ''}${claimed ? ' claimed' : ''}`}>
              <div className="mission-row-copy">
                <div className="mission-row-title">
                  <span>{def.title}</span>
                  {done && !claimed && <span className="modal-tint-badge gold">달성</span>}
                </div>
                <p className="mission-row-desc">{def.desc}</p>
              </div>
              <div className="mission-row-side">
                <div className="mission-row-meta tabular">
                  <span className="mission-row-reward">+{formatCompactBean(def.rewardBeans)}</span>
                  <span>{prog}/{def.target}</span>
                </div>
                <button
                  type="button"
                  className={`mission-claim-btn${done && !claimed ? ' ready' : ''}`}
                  disabled={!done || claimed || claimingMissionId !== null}
                  onClick={() => handleClaimMission(def.id)}
                >
                  {claimingMissionId === def.id ? '지급 중...' : claimed ? '완료' : done ? '보상 받기' : '진행 중'}
                </button>
              </div>
            </div>
          )
        })}
      </div>
      <div className="modal-cta-stack">
        <div className="modal-text-links">
          <button type="button" className="modal-text-link" onClick={onClose}>
            닫기
          </button>
        </div>
      </div>
    </BottomSheet>
  )
}
