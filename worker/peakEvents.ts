import type { CoinDef, CoinTheme } from '../src/coins.ts'
import type { MarketStepInput } from '../src/engine.ts'

const minute = 60_000
const day = 1440 * minute
const kst = 540 * minute
const sectors: CoinTheme[] = ['semi', 'platform', 'crypto', 'bigtech']
export const peakSchedule = [
  { id: 'bell', title: '국장 개장 벨', timeLabel: '09:00', start: 540, duration: 2 },
  { id: 'earnings', title: '점심장 실적 속보', timeLabel: '12:30', start: 750, duration: 2 },
  { id: 'whale', title: '퇴근길 고래 경보', timeLabel: '18:30', start: 1110, duration: 2 },
  { id: 'fomc', title: '미장 개장 · 가상 FOMC', timeLabel: '22:30', start: 1350, duration: 3 }
] as const

type Slot = typeof peakSchedule[number]
type EventLabel = Pick<Slot, 'id' | 'title' | 'timeLabel'>
export type ActivePeak = EventLabel & {
  subtitle: string
  direction: 'up' | 'down' | 'volatile'
  sectors: readonly CoinTheme[]
  endsAtMs: number
  remainingMs: number
}
export type PeakEventState = {
  active: ActivePeak | null
  next: EventLabel & { startsAtMs: number; remainingMs: number }
}

// Mix the local calendar day without consuming the simulator's random stream.
function dayHash(n: number) {
  const mixed = Math.imul(n ^ (n >>> 16), 0x45d9f3b)
  return (mixed ^ (mixed >>> 16)) >>> 0
}

function details(id: Slot['id'], date: number): Pick<ActivePeak, 'subtitle' | 'direction' | 'sectors'> {
  switch (id) {
    case 'bell':
      return { subtitle: '반도체·AI와 국내 플랫폼의 첫 파동', direction: 'volatile', sectors: ['semi', 'platform'] }
    case 'earnings': {
      const hash = dayHash(date)
      const up = (hash & 4) === 0
      return { subtitle: up ? '어닝 서프라이즈' : '어닝 쇼크', direction: up ? 'up' : 'down',
        sectors: [sectors[hash % sectors.length]] }
    }
    case 'whale':
      return { subtitle: '디지털자산과 고위험 종목의 대형 수급', direction: 'volatile', sectors: ['crypto'] }
    case 'fomc': {
      // Each pair of days contains both policy shocks, in date-dependent order.
      const up = ((dayHash(Math.floor(date / 2)) ^ date) & 1) === 0
      return { subtitle: up ? '비둘기파 신호' : '매파 쇼크', direction: up ? 'up' : 'down', sectors }
    }
  }
}

export function getPeakEventState(serverTimeMs: number): PeakEventState {
  const date = Math.floor((serverTimeMs + kst) / day)
  const midnight = date * day - kst
  let active: ActivePeak | null = null
  for (const slot of peakSchedule) {
    const { id, title, timeLabel } = slot
    const startsAtMs = midnight + slot.start * minute
    if (serverTimeMs < startsAtMs) {
      return { active, next: { id, title, timeLabel, startsAtMs, remainingMs: startsAtMs - serverTimeMs } }
    }
    const endsAtMs = startsAtMs + slot.duration * minute
    if (serverTimeMs < endsAtMs) {
      active = { id, title, timeLabel, ...details(id, date), endsAtMs, remainingMs: endsAtMs - serverTimeMs }
    }
  }
  const { id, title, timeLabel, start } = peakSchedule[0]
  const startsAtMs = midnight + day + start * minute
  return { active, next: { id, title, timeLabel, startsAtMs, remainingMs: startsAtMs - serverTimeMs } }
}

export function applyPeakEvent(input: MarketStepInput, coin: CoinDef, event: ActivePeak) {
  const { id, remainingMs } = event
  if (remainingMs <= 0 || (!event.sectors.includes(coin.theme) && !(id === 'whale' && coin.risk === 'high'))) return
  const u = Math.min(1, remainingMs / 30_000)
  const fade = u * u * (3 - 2 * u)
  const elapsed = (id === 'fomc' ? 180 : 120) - remainingMs / 1000
  const sign = event.direction === 'up' ? 1 : -1
  let drift: number
  let boost: number
  switch (id) {
    case 'bell':
      drift = (0.0038 * Math.exp(-elapsed / 38) + 0.001) * Math.cos(elapsed / 6)
      boost = 0.55
      break
    case 'earnings':
      drift = sign * (0.0026 + 0.0018 * Math.exp(-elapsed / 25))
      boost = 0.45
      break
    case 'whale':
      drift = 0.0045 * Math.cos(elapsed / 5) + 0.001 * Math.sin(elapsed / 2)
      boost = 0.58
      break
    case 'fomc': {
      const focus = coin.theme === 'bigtech'
      drift = sign * (focus ? 0.0032 : 0.0019) * (1 + 0.5 * Math.exp(-elapsed / 30))
      boost = focus ? 0.55 : 0.35
      break
    }
  }
  input.extraDrift = (input.extraDrift ?? 0) + drift * fade
  const base = input.volMult ?? 1
  const peak = Math.min(1.6, Math.max(1, base) + boost)
  input.volMult = Math.max(0.65, Math.min(1.6, base + (peak - base) * fade))
}
