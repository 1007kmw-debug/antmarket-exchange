import { useEffect, useRef, useState } from 'react'
import { ApiError, requestApi } from './api'

export type Stats = { returnRate: number; profit: number; asset: number; prediction: number; startAsset: number }
export type Standing = Stats & { rank: number; nickname: string; publicId: string; self: boolean }
export type Board = { rankings: Standing[]; me: Standing | null; participants: number; endsAt: number | null }
export const tiers = ['daily', 'weekly', 'monthly'] as const
export const tierLabels = ['일간', '주간', '월간']
type Track = {
  tier: typeof tiers[number]; participants: number; endsAt: number; joined: boolean
  rewards: number[]; joinReward: number; stats: Stats | null; previousRank: number | null
}
type Contest = Track & { tiers: Track[] }
type Duel = { status: 'none' } | {
  code: string; status: 'waiting' | 'active' | 'finished'; endsAt: number; participants: number; stats: Stats
}
export type Prediction = {
  day: string; endsAt: number; coinId: string; name: string; reference: number; price: number
  participants: number; longPct: number; shortPct: number; choice: 'long' | 'short' | null
  streak: number; reward: number
  previous: { day: string; direction: 'long' | 'short' | 'flat'; bonus: number } | null
}
export type Referral = { code: string; redeemed: boolean; reward: number; inviteCount?: number; inviteCap?: number }

export function useLeagueRead<T>(path: string | null, revision: number, interval = 6000) {
  const [result, setResult] = useState<{ path: string; data?: T; failed?: boolean }>()
  useEffect(() => {
    if (!path) return
    let disposed = false
    let timer: number
    const refresh = async () => {
      try {
        const data = await requestApi<T>(path)
        if (!disposed) setResult({ path, data })
      } catch {
        if (!disposed) setResult({ path, failed: true })
      }
      if (!disposed) timer = window.setTimeout(refresh, interval)
    }
    void refresh()
    return () => { disposed = true; window.clearTimeout(timer) }
  }, [path, revision, interval])
  return result && path === result.path ? result : undefined
}

export function useLeague(live: boolean, page: string, offset: number, toast: (msg: string) => void) {
  const [scope, select] = useState(0)
  const [tierIndex, changeTier] = useState(0)
  const [period, changePeriod] = useState(0)
  const [revision, update] = useState(0)
  const [busy, setBusy] = useState(false)
  const pending = useRef(false)
  const visible = live && ['home', 'portfolio', 'ranking'].includes(page)
  const contest = useLeagueRead<Contest>(visible ? '/contest/current?tier=' + tiers[tierIndex] : null, revision, 10000)
  const duel = useLeagueRead<Duel>(visible ? '/duel/mine' : null, revision)
  const now = Date.now() + offset
  const post = async (path: string, data: object, success: string) => {
    if (!live || pending.current) return false
    pending.current = true
    setBusy(true)
    try {
      await requestApi(path, 'POST', data)
      toast(success)
      return true
    } catch (err) {
      toast(err instanceof ApiError && err.status === 400 ? err.message : '연결을 확인하고 다시 시도해 주세요.')
      return false
    } finally {
      pending.current = false
      setBusy(false)
      update(n => n + 1)
    }
  }
  const message = !live ? '실시간 연결을 기다리고 있어요.' :
    contest?.failed || duel?.failed ? '잠시 후 다시 불러올게요.' : '기록을 불러오는 중이에요.'
  return { scope, select, tierIndex, changeTier, period, changePeriod, now, busy, revision, post, live, toast, message, contest: contest?.data, duel: duel?.data }
}
export type LeagueUI = ReturnType<typeof useLeague>

export function timeLeft(endsAt: number, now: number) {
  const s = Math.max(0, Math.ceil((endsAt - now) / 1000))
  if (!s) return '마감'
  const days = Math.floor(s / 86400)
  return (days ? days + '일 ' : '') + [Math.floor(s / 3600) % 24, Math.floor(s / 60) % 60, s % 60]
    .map(n => String(n).padStart(2, '0')).join(':')
}

export function rate(n: number) {
  const value = Number(n.toFixed(2))
  return (value > 0 ? '+' : '') + value.toFixed(2) + '%'
}
