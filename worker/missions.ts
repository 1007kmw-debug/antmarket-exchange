import { kstTodayKey } from '../src/leaderboard.ts'
import { DAILY_MISSIONS, type MissionId } from '../src/missions.ts'
import type { D1Database } from './index.ts'
import type { MissionsResponse, ServerPositionDto, TradeReceiptDto } from './contract.ts'

type Reason = TradeReceiptDto['type'] | 'tpsl'
export type Halt = { coinId: string; season: number; at: number }

export function definition(id: string) {
  return DAILY_MISSIONS.find(m => m.id === id)
}

export async function listMissions(db: D1Database, user: string, now: number): Promise<MissionsResponse> {
  const dayKey = kstTodayKey(now)
  const rows = await db.prepare(`SELECT mission_id,progress,win_streak,completed_at,claimed_at,reward_beans
    FROM user_daily_missions WHERE user_id=? AND day_key=?`).bind(user, dayKey)
    .all<{ mission_id: MissionId; progress: number; win_streak: number; completed_at: number | null
      claimed_at: number | null; reward_beans: number }>()
  const missions = DAILY_MISSIONS.map(({ id, target, reward }) => {
    const row = rows.results.find(r => r.mission_id === id)
    return { id, target, progress: row?.progress ?? 0, rewardBeans: row?.reward_beans ?? reward,
      completed: row?.completed_at != null, claimed: row?.claimed_at != null, claimedAt: row?.claimed_at ?? null }
  })
  return {
    dayKey, resetAt: Date.parse(dayKey + 'T00:00:00+09:00') + 86_400_000, missions,
    winStreak: rows.results.find(r => r.mission_id === 'win_streak_3')?.win_streak ?? 0,
    completedCount: missions.filter(m => m.completed).length,
    claimedCount: missions.filter(m => m.claimed).length
  }
}

const insert = `INSERT INTO user_daily_missions
  (user_id,day_key,mission_id,progress,target,completed_at,reward_beans,updated_at)`
const once = 'ON CONFLICT(user_id,day_key,mission_id) DO NOTHING'

function complete(db: D1Database, user: string, id: MissionId, at: number) {
  const m = definition(id)!
  return db.prepare(`${insert} VALUES(?,?,?,?,?,?,?,?) ${once}`)
    .bind(user, kstTodayKey(at), id, m.target, m.target, at, m.reward, at)
}

// Only a terminal fill changes the streak. Preserve a completed day's progress on later losses.
function streak(db: D1Database, user: string, at: number, won: boolean) {
  const m = definition('win_streak_3')!
  const next = 'CASE WHEN excluded.win_streak=1 THEN win_streak+1 ELSE 0 END'
  return db.prepare(`INSERT INTO user_daily_missions
    (user_id,day_key,mission_id,progress,target,win_streak,reward_beans,updated_at)
    VALUES(?,?,?,?,?,?,?,?)
    ON CONFLICT(user_id,day_key,mission_id) DO UPDATE SET
      win_streak=${next},
      progress=CASE WHEN completed_at IS NOT NULL THEN target ELSE MIN(target,${next}) END,
      completed_at=COALESCE(completed_at,CASE WHEN (${next})>=target THEN excluded.updated_at END),
      updated_at=excluded.updated_at`)
    .bind(user, kstTodayKey(at), m.id, +won, m.target, +won, m.reward, at)
}

// Append to the same transaction as the trade. An inherited SL is not a new setting.
export function missionWrites(db: D1Database, user: string, at: number, p: ServerPositionDto,
  reason: Reason, margin: number, fillPnl: number, closed: boolean, settingStop: boolean) {
  const writes = []
  if (settingStop && p.slPrice != null && p.marginBeans >= 10_000) writes.push(complete(db, user, 'sl_set', at))
  if (reason === 'add' && margin >= 10_000) writes.push(complete(db, user, 'scale_in', at))
  if (closed && p.realizedPnl !== 0) writes.push(streak(db, user, at, p.realizedPnl > 0))
  if (reason === 'delist_shield' || (reason === 'delist_short' && fillPnl > 0)) {
    writes.push(complete(db, user, 'delist_survive', at))
  }
  return writes
}

// A trader may have left before the halt. Include losses in the season net and
// use the original server timestamp even when recovering a pending halt.
export async function settleSurvivors(db: D1Database, halts: Halt[]) {
  if (!halts.length) return
  const m = definition('delist_survive')!
  await db.batch(halts.map(({ coinId, season, at }) => db.prepare(`${insert}
    SELECT user_id,?,?,?,?,?,?,? FROM user_positions
    WHERE coin_id=? AND season=? AND status IN ('closed','liquidated')
    GROUP BY user_id HAVING SUM(realized_pnl)>0 ${once}`)
    .bind(kstTodayKey(at), m.id, m.target, m.target, at, m.reward, at, coinId, season)))
}

export async function claimReward(db: D1Database, user: string, id: MissionId, now: number) {
  const dayKey = kstTodayKey(now)
  const read = () => db.prepare(`SELECT m.claim_id,m.claimed_at,m.reward_beans,w.cash,w.version
    FROM user_daily_missions m JOIN wallets w ON w.user_id=m.user_id
    WHERE m.user_id=? AND m.day_key=? AND m.mission_id=? AND m.completed_at IS NOT NULL`)
    .bind(user, dayKey, id).first<{ claim_id: string | null; claimed_at: number | null; reward_beans: number
      cash: number; version: number }>()
  const row = await read()
  if (!row) return null
  const rewardBeans = row.reward_beans
  const summary = { dayKey, missionId: id, rewardBeans }
  if (row.claimed_at != null) return { ...summary, claimedAt: row.claimed_at, alreadyClaimed: true,
    cashBeans: row.cash, version: row.version }
  if (!Number.isSafeInteger(row.cash + rewardBeans)) throw new Error('Invalid reward balance')

  // A fresh nonce gates both writes. A losing UPDATE cannot credit the wallet,
  // even if two requests read the same unclaimed row before either batch runs.
  const nonce = crypto.randomUUID()
  const key = `mission:${dayKey}:${id}:${user}`
  await db.batch([
    db.prepare(`UPDATE user_daily_missions SET claimed_at=?,claim_id=?,updated_at=?
      WHERE user_id=? AND day_key=? AND mission_id=? AND completed_at IS NOT NULL AND claimed_at IS NULL`)
      .bind(now, nonce, now, user, dayKey, id),
    db.prepare(`UPDATE wallets SET cash=cash+?,version=version+1,updated_at=? WHERE user_id=?
      AND EXISTS(SELECT 1 FROM user_daily_missions WHERE user_id=? AND day_key=? AND mission_id=? AND claim_id=?)`)
      .bind(rewardBeans, new Date(now).toISOString(), user, user, dayKey, id, nonce),
    db.prepare(`INSERT INTO ledger_entries
      (id,user_id,type,amount_delta,balance_after,meta_json,idempotency_key,created_at)
      SELECT ?,w.user_id,'mission_reward',m.reward_beans,w.cash,?,?,?
      FROM wallets w JOIN user_daily_missions m ON m.user_id=w.user_id
      WHERE w.user_id=? AND m.day_key=? AND m.mission_id=? AND m.claim_id=?`)
      .bind(nonce, JSON.stringify({ dayKey, missionId: id }), key, now, user, dayKey, id, nonce)
  ])
  const final = await read()
  if (final?.claimed_at == null) throw new Error('Missing mission payment')
  return { ...summary, claimedAt: final.claimed_at, alreadyClaimed: final.claim_id !== nonce,
    cashBeans: final.cash, version: final.version }
}
