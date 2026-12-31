import { formatCompactBean } from './currency.ts'

export type TraderEntry = {
  id: string
  dayKey: string
  nickname: string
  equity: number
  maxMult: number
  betrayals: number
  bankruptcies: number
  title: string
  updatedAt: string
}

export type LeaderboardStats = {
  dayKey: string
  totalTraders: number
  avgEquity: number
  topEquity: TraderEntry[]
  topBetrayers: TraderEntry[]
  topHanRiver: TraderEntry[]
  source?: 'live' | 'local'
}

export type SubmitTraderRequest = {
  id?: string
  nickname?: string
  equity: number
  maxMult: number
  betrayals: number
  bankruptcies: number
  title: string
}

export type SubmitTraderResponse = {
  id: string
  rank: number
  stats: LeaderboardStats
}

export const NICKNAME_MAX_LEN = 12
export const DEFAULT_TRADER_NICK = '익명개미'

export function kstTodayKey(nowMs = Date.now()): string {
  const kst = new Date(nowMs + 9 * 60 * 60 * 1000)
  const y = kst.getUTCFullYear()
  const m = String(kst.getUTCMonth() + 1).padStart(2, '0')
  const d = String(kst.getUTCDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

export function sanitizeText(raw: unknown, maxLen: number): string {
  if (typeof raw !== 'string') return ''
  const cleaned = raw
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .replace(/[<>]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
  return Array.from(cleaned).slice(0, maxLen).join('')
}

export function sanitizeNickname(raw?: string, fallback = DEFAULT_TRADER_NICK): string {
  const cleaned = sanitizeText(raw, NICKNAME_MAX_LEN)
  return cleaned || fallback
}

export function validateTraderPayload(
  input: unknown
):
  | {
      ok: true
      data: {
        id?: string
        nickname: string
        equity: number
        maxMult: number
        betrayals: number
        bankruptcies: number
        title: string
      }
    }
  | { ok: false; error: string } {
  if (!input || typeof input !== 'object') return { ok: false, error: 'Invalid payload' }
  const obj = input as Record<string, unknown>

  const equity = Number(obj.equity)
  if (!Number.isFinite(equity) || equity < 0 || equity > 100_000_000_000) {
    return { ok: false, error: 'Invalid equity' }
  }
  const maxMult = Number(obj.maxMult)
  if (!Number.isFinite(maxMult) || maxMult < 0 || maxMult > 1000) {
    return { ok: false, error: 'Invalid maxMult' }
  }
  const betrayals = Number(obj.betrayals)
  if (!Number.isInteger(betrayals) || betrayals < 0 || betrayals > 10_000) {
    return { ok: false, error: 'Invalid betrayals' }
  }
  const bankruptcies = Number(obj.bankruptcies)
  if (!Number.isInteger(bankruptcies) || bankruptcies < 0 || bankruptcies > 10_000) {
    return { ok: false, error: 'Invalid bankruptcies' }
  }

  let id: string | undefined
  if (obj.id !== undefined && obj.id !== null && obj.id !== '') {
    if (typeof obj.id !== 'string' || obj.id.length > 64 || !/^[a-zA-Z0-9_-]+$/.test(obj.id)) {
      return { ok: false, error: 'Invalid id' }
    }
    id = obj.id
  }

  return {
    ok: true,
    data: {
      id,
      nickname: sanitizeNickname(typeof obj.nickname === 'string' ? obj.nickname : undefined),
      equity: Math.floor(equity),
      maxMult: Math.round(maxMult * 100) / 100,
      betrayals,
      bankruptcies,
      title: sanitizeText(obj.title, 40) || `🐜 ${formatCompactBean(1_000_000)} 챌린저`
    }
  }
}

export function summarizeTraders(
  entries: TraderEntry[],
  dayKey: string,
  source: 'live' | 'local' = 'local'
): LeaderboardStats {
  const today = entries.filter(e => e.dayKey === dayKey)
  const totalTraders = today.length
  const avgEquity =
    totalTraders === 0 ? 0 : Math.round(today.reduce((sum, e) => sum + e.equity, 0) / totalTraders)

  const topEquity = [...today]
    .sort((a, b) => b.equity - a.equity || b.maxMult - a.maxMult)
    .slice(0, 20)
  const topBetrayers = [...today]
    .filter(e => e.betrayals > 0)
    .sort((a, b) => b.betrayals - a.betrayals || b.equity - a.equity)
    .slice(0, 10)
  const topHanRiver = [...today]
    .filter(e => e.bankruptcies > 0)
    .sort((a, b) => b.bankruptcies - a.bankruptcies || a.equity - b.equity)
    .slice(0, 10)

  return { dayKey, totalTraders, avgEquity, topEquity, topBetrayers, topHanRiver, source }
}
