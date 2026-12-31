import type { DailyMissionDto, MissionClaimResponse, MissionsResponse, PortfolioUpdatePayload } from './api.ts'
import { formatCompactBean } from './currency.ts'
import { DAILY_MISSIONS, type DailyMissionState, type MissionId } from './missions.ts'

const rules: Record<MissionId, string> = {
  sl_set: '증거금 1만콩 이상 포지션에 손절가 설정',
  scale_in: '같은 방향으로 1만콩 이상 추가 진입',
  win_streak_3: '전량 종료 기준, 누적 손익이 3회 연속 흑자',
  delist_survive: '상폐 시 시즌 순수익, 공매도 수익 또는 손절 방어'
}

export type MissionView = Omit<MissionsResponse, 'missions' | 'resetAt'> & {
  resetAt: number | null
  claimableCount: number
  missions: (DailyMissionDto & { title: string; desc: string })[]
}

export function missionView(live: boolean, server: MissionsResponse | null, local: DailyMissionState | null): MissionView | null {
  if (live) {
    if (!server) return null
    const missions = server.missions.map(m => ({
      ...m, title: DAILY_MISSIONS.find(def => def.id === m.id)!.title, desc: rules[m.id]
    }))
    return { ...server, missions, claimableCount: missions.filter(m => m.completed && !m.claimed).length }
  }
  if (!local) return null
  const missions = DAILY_MISSIONS.map(({ id, title, desc, reward, target }) => ({
    id, title, desc, target, rewardBeans: reward, progress: local.progress[id],
    completed: local.progress[id] >= target, claimed: local.claimed[id], claimedAt: null
  }))
  const completedCount = missions.filter(m => m.completed).length
  const claimedCount = missions.filter(m => m.claimed).length
  return {
    dayKey: local.dayKey, winStreak: local.winStreak, resetAt: null, missions,
    completedCount, claimedCount, claimableCount: completedCount - claimedCount
  }
}

export function missionsExpired(resetAt: number | undefined, now: number) {
  return resetAt !== undefined && now >= resetAt
}

export function missionUpdateEffect({ reason, positions, receipt }: PortfolioUpdatePayload) {
  const silent = reason === 'mission_reward'
  if (reason === 'tpsl' || reason === 'open') {
    const refresh = positions.some(p => p.slPrice != null && (!receipt?.coinId || p.coinId === receipt.coinId))
    return { refresh, silent }
  }
  if (reason === 'half_close') {
    // A half close can sell the final bean of margin.
    return { refresh: !positions.some(p => p.coinId === receipt?.coinId), silent }
  }
  return { refresh: reason !== 'rescue', silent }
}

// A list requested before the POST can arrive after it. Claims are final within a day.
export function mergeMissionList(current: MissionsResponse | null, incoming: MissionsResponse): MissionsResponse {
  if (!current || incoming.dayKey > current.dayKey) return incoming
  if (incoming.dayKey < current.dayKey) return current
  const missions = incoming.missions.map(m =>
    m.claimed ? m : current.missions.find(prev => prev.id === m.id && prev.claimed) ?? m
  )
  return { ...incoming, missions, claimedCount: missions.filter(m => m.claimed).length }
}

export function applyMissionClaim(current: MissionsResponse | null, res: MissionClaimResponse) {
  if (!current || current.dayKey !== res.dayKey) return current
  const missions = current.missions.map(m => m.id === res.missionId
    ? { ...m, completed: true, claimed: true, claimedAt: res.claimedAt, rewardBeans: res.rewardBeans }
    : m)
  return { ...current, missions, claimedCount: missions.filter(m => m.claimed).length }
}

export function missionClaimToast(res: MissionClaimResponse) {
  return res.alreadyClaimed ? null : `+${formatCompactBean(res.rewardBeans)} 지급`
}

export function missionErrorMessage(status?: number, message?: string) {
  if (message && /[가-힣]/u.test(message)) return message
  if (status === 401) return '세션이 만료되었습니다. 새로고침해 주세요.'
  if (status === 400) return '미션을 확인해 주세요.'
  return '미션 요청에 실패했습니다. 잠시 후 다시 시도해 주세요.'
}
