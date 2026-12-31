import {
  kstTodayKey,
  summarizeTraders,
  validateTraderPayload,
  type LeaderboardStats,
  type SubmitTraderRequest,
  type SubmitTraderResponse,
  type TraderEntry
} from './leaderboard'

import { COPY } from './copy'
import type { Account, GuestSession, Health, PublicUser, ReportReason, Success } from '../worker/contract'

export { REPORT_REASONS } from '../worker/contract'
export type { Account, GuestSession, Health, PublicUser, ReportReason, Success } from '../worker/contract'

const LOCAL_TRADERS_KEY = 'rugpull.localTraders.v3'

const SEED_BOTS: Array<Omit<TraderEntry, 'dayKey' | 'updatedAt'>> = [
  { id: 'seed-1', nickname: COPY.botNames.b1, equity: 18_420_000, maxMult: 14.8, betrayals: 2, bankruptcies: 0, title: COPY.titles.whale },
  { id: 'seed-2', nickname: COPY.botNames.b5, equity: 7_850_000, maxMult: 6.2, betrayals: 9, bankruptcies: 1, title: COPY.titles.betrayLegend },
  { id: 'seed-3', nickname: COPY.botNames.b3, equity: 5_210_000, maxMult: 11.4, betrayals: 0, bankruptcies: 2, title: COPY.titles.highMult },
  { id: 'seed-4', nickname: COPY.botNames.b8, equity: 640_000, maxMult: 2.1, betrayals: 1, bankruptcies: 7, title: COPY.titles.bankruptFrequent },
  { id: 'seed-5', nickname: '민초수호자', equity: 3_480_000, maxMult: 4.5, betrayals: 3, bankruptcies: 1, title: COPY.titles.betrayLegend },
  { id: 'seed-6', nickname: COPY.botNames.b12, equity: 2_190_000, maxMult: 1.8, betrayals: 0, bankruptcies: 0, title: COPY.titles.winStreak }
]

function readLocal(dayKey: string): TraderEntry[] {
  try {
    const raw = localStorage.getItem(LOCAL_TRADERS_KEY)
    const parsed = raw ? (JSON.parse(raw) as TraderEntry[]) : []
    const valid = Array.isArray(parsed) ? parsed.filter(e => e && e.dayKey === dayKey) : []
    if (valid.length === 0) {
      const nowIso = new Date().toISOString()
      return SEED_BOTS.map(b => ({ ...b, dayKey, updatedAt: nowIso }))
    }
    return valid
  } catch {
    const nowIso = new Date().toISOString()
    return SEED_BOTS.map(b => ({ ...b, dayKey, updatedAt: nowIso }))
  }
}

function writeLocal(entries: TraderEntry[]) {
  try {
    localStorage.setItem(LOCAL_TRADERS_KEY, JSON.stringify(entries.slice(-150)))
  } catch {}
}

export async function fetchLeaderboard(): Promise<LeaderboardStats> {
  try {
    const res = await fetch('/api/stats', { headers: { accept: 'application/json' } })
    const ct = (res.headers.get('content-type') || '').toLowerCase()
    if (res.ok && ct.includes('application/json')) {
      const data = (await res.json()) as LeaderboardStats
      if (data && Array.isArray(data.topEquity)) {
        return { ...data, source: 'live' }
      }
    }
  } catch {}
  const dayKey = kstTodayKey()
  return summarizeTraders(readLocal(dayKey), dayKey, 'local')
}

export async function syncTraderScore(payload: SubmitTraderRequest): Promise<SubmitTraderResponse> {
  try {
    const res = await fetch('/api/score', {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify(payload)
    })
    const ct = (res.headers.get('content-type') || '').toLowerCase()
    if (res.ok && ct.includes('application/json')) {
      const data = (await res.json()) as SubmitTraderResponse
      if (data && data.stats && Array.isArray(data.stats.topEquity)) {
        return { ...data, stats: { ...data.stats, source: 'live' } }
      }
    }
  } catch {}

  const dayKey = kstTodayKey()
  const entries = readLocal(dayKey)
  const validated = validateTraderPayload(payload)
  if (!validated.ok) {
    const stats = summarizeTraders(entries, dayKey, 'local')
    return { id: payload.id || '', rank: Math.max(1, stats.totalTraders), stats }
  }
  const d = validated.data
  const id =
    d.id ||
    (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `local-${Date.now()}`)
  const nowIso = new Date().toISOString()
  const idx = entries.findIndex(e => e.id === id)
  const row: TraderEntry = {
    id,
    dayKey,
    nickname: d.nickname,
    equity: d.equity,
    maxMult: d.maxMult,
    betrayals: d.betrayals,
    bankruptcies: d.bankruptcies,
    title: d.title,
    updatedAt: nowIso
  }
  if (idx >= 0) entries[idx] = row
  else entries.push(row)
  writeLocal(entries)

  const stats = summarizeTraders(entries, dayKey, 'local')
  const sorted = [...entries].sort((a, b) => b.equity - a.equity || b.maxMult - a.maxMult)
  const rank = Math.max(1, sorted.findIndex(e => e.id === id) + 1)
  return { id, rank, stats }
}

// Account operations require a live server. Browser sessions use the HttpOnly cookie.
export class ApiError extends Error {
  readonly status: number

  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

async function requestApi<T>(path: string, method = 'GET', data?: object): Promise<T> {
  const response = await fetch('/api' + path, {
    method,
    credentials: 'same-origin',
    headers: { accept: 'application/json', ...(data ? { 'content-type': 'application/json' } : {}) },
    body: data ? JSON.stringify(data) : undefined
  })
  const result = await response.json().catch(() => null)
  if (!response.ok || !result || typeof result !== 'object') {
    throw new ApiError(response.status, result?.error ?? 'Invalid API response')
  }
  return result as T
}

export const fetchHealth = () => requestApi<Health>('/health')
export const createGuestSession = (guestId?: string) =>
  requestApi<GuestSession>('/session/guest', 'POST', { guestId })
export const fetchMe = () => requestApi<Account>('/me')
export const updateProfile = (nickname: string) =>
  requestApi<Account>('/me/profile', 'PATCH', { nickname })
export const fetchBlocks = () => requestApi<{ blocks: PublicUser[] }>('/me/blocks')
export const blockUser = (publicId: string) =>
  requestApi<Success>('/me/blocks/' + encodeURIComponent(publicId), 'PUT')
export const unblockUser = (publicId: string) =>
  requestApi<Success>('/me/blocks/' + encodeURIComponent(publicId), 'DELETE')
export const reportMessage = (messageId: string, reason: ReportReason) =>
  requestApi<Success>('/chat/reports', 'POST', { messageId, reason })
