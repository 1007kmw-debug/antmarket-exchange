import { kstTodayKey } from './leaderboard.ts'

export type MissionId = 'sl_set' | 'scale_in' | 'win_streak_3' | 'delist_survive'

export type MissionDef = {
  id: MissionId
  title: string
  desc: string
  target: number
  reward: number
}

export type DailyMissionState = {
  dayKey: string
  progress: Record<MissionId, number>
  claimed: Record<MissionId, boolean>
  winStreak: number
}

export type MissionUpdateResult = {
  state: DailyMissionState
  newlyCompleted: MissionDef | null
}

export const DAILY_MISSIONS: MissionDef[] = [
  {
    id: 'sl_set',
    title: '손절(SL) 예약 1회 설정',
    desc: '자동 청산 예약으로 리스크 기준 세우기',
    target: 1,
    reward: 150_000
  },
  {
    id: 'scale_in',
    title: '분할 진입 1회 실행',
    desc: '보유 포지션에서 물타기 또는 불타기',
    target: 1,
    reward: 200_000
  },
  {
    id: 'win_streak_3',
    title: '3연속 수익 청산',
    desc: '손실 없이 연속으로 3회 수익 실현',
    target: 3,
    reward: 400_000
  },
  {
    id: 'delist_survive',
    title: '상폐 시즌 생존 청산 1회',
    desc: '참여 종목 상장폐지 시 수익 청산 또는 손절 방어',
    target: 1,
    reward: 250_000
  }
]

const MISSION_BY_ID: Record<MissionId, MissionDef> = Object.fromEntries(
  DAILY_MISSIONS.map(m => [m.id, m])
) as Record<MissionId, MissionDef>

export function createDailyMissionState(dayKey = kstTodayKey()): DailyMissionState {
  return {
    dayKey,
    progress: {
      sl_set: 0,
      scale_in: 0,
      win_streak_3: 0,
      delist_survive: 0
    },
    claimed: {
      sl_set: false,
      scale_in: false,
      win_streak_3: false,
      delist_survive: false
    },
    winStreak: 0
  }
}

export function normalizeDailyMissionState(
  raw: unknown,
  todayKey = kstTodayKey()
): DailyMissionState {
  const fresh = createDailyMissionState(todayKey)
  if (!raw || typeof raw !== 'object') return fresh
  const obj = raw as Record<string, unknown>
  if (obj.dayKey !== todayKey) return fresh

  const rawProg = obj.progress && typeof obj.progress === 'object' ? (obj.progress as Record<string, unknown>) : {}
  const rawClaim = obj.claimed && typeof obj.claimed === 'object' ? (obj.claimed as Record<string, unknown>) : {}

  for (const def of DAILY_MISSIONS) {
    const val = Number(rawProg[def.id])
    fresh.progress[def.id] = Number.isFinite(val) ? Math.max(0, Math.min(def.target, Math.floor(val))) : 0
    fresh.claimed[def.id] = rawClaim[def.id] === true && fresh.progress[def.id] >= def.target
  }
  const streak = Number(obj.winStreak)
  fresh.winStreak = Number.isFinite(streak) ? Math.max(0, Math.floor(streak)) : 0
  return fresh
}

function advanceMission(state: DailyMissionState, id: MissionId, nextValue: number): MissionUpdateResult {
  const def = MISSION_BY_ID[id]
  const prev = state.progress[id]
  const clamped = Math.max(prev, Math.min(def.target, nextValue))
  const completedNow = prev < def.target && clamped >= def.target
  if (clamped === prev) {
    return { state, newlyCompleted: null }
  }
  return {
    state: {
      ...state,
      progress: {
        ...state.progress,
        [id]: clamped
      }
    },
    newlyCompleted: completedNow ? def : null
  }
}

export function recordSlSet(state: DailyMissionState): MissionUpdateResult {
  return advanceMission(state, 'sl_set', state.progress.sl_set + 1)
}

export function recordScaleIn(state: DailyMissionState): MissionUpdateResult {
  return advanceMission(state, 'scale_in', state.progress.scale_in + 1)
}

export function recordExitOutcome(state: DailyMissionState, pnl: number): MissionUpdateResult {
  if (pnl > 0) {
    const nextStreak = state.winStreak + 1
    const base: DailyMissionState = { ...state, winStreak: nextStreak }
    return advanceMission(base, 'win_streak_3', Math.min(3, nextStreak))
  }
  if (pnl < 0) {
    if (state.winStreak === 0) return { state, newlyCompleted: null }
    return { state: { ...state, winStreak: 0 }, newlyCompleted: null }
  }
  return { state, newlyCompleted: null }
}

export function recordDelistSurvival(state: DailyMissionState): MissionUpdateResult {
  return advanceMission(state, 'delist_survive', state.progress.delist_survive + 1)
}

export function claimMissionReward(
  state: DailyMissionState,
  id: MissionId
): { ok: true; state: DailyMissionState; reward: number; mission: MissionDef } | { ok: false } {
  const def = MISSION_BY_ID[id]
  if (!def) return { ok: false }
  if (state.claimed[id] || state.progress[id] < def.target) return { ok: false }
  return {
    ok: true,
    state: {
      ...state,
      claimed: {
        ...state.claimed,
        [id]: true
      }
    },
    reward: def.reward,
    mission: def
  }
}

export function countClaimableMissions(state: DailyMissionState): number {
  let count = 0
  for (const def of DAILY_MISSIONS) {
    if (state.progress[def.id] >= def.target && !state.claimed[def.id]) count += 1
  }
  return count
}
