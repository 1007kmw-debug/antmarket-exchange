import type { CoinDef } from './coins.ts'
import type { RoomState } from './engine.ts'

export type MarketWave = {
  kind: 'shortSqueeze' | 'longFlush'
  startedAt: number
  durationSec: number
  movePct: number
}

// Start-to-start interval in seconds and size of the directional component.
const profiles = {
  low: [45, 90, 3, 7],
  mid: [25, 50, 5, 12],
  high: [12, 30, 8, 20],
  fast: [8, 18, 10, 25]
} as const

function profile(coin: CoinDef) {
  return profiles[coin.lifetimeSec[1] < 60 ? 'fast' : coin.risk]
}

export function waveInterval(coin: CoinDef, random: () => number) {
  const [min, max] = profile(coin)
  return min + (max - min) * random()
}

export function updateRatios(room: RoomState) {
  const total = room.shortPool + room.longPool
  room.shortRatio = total ? room.shortPool / total : 0.5
  room.longRatio = 1 - room.shortRatio
}

// Only public aggregate demand affects direction. No individual position or expiry lookup.
export function startWave(room: RoomState, coin: CoinDef, now: number, random: () => number): MarketWave {
  const [, , min, max] = profile(coin)
  const crowd = Math.max(-1, Math.min(1, (room.shortRatio - 0.35) / 0.35))
  const up = random() < 0.5 + crowd * (0.12 + 0.18 * coin.squeezeChance)
  const wave: MarketWave = {
    kind: up ? 'shortSqueeze' : 'longFlush',
    startedAt: now, durationSec: 3 + random(),
    movePct: (up ? 1 : -1) * (min + (max - min) * random())
  }
  room.activeWave = wave
  room.nextWaveSec = room.phaseElapsed + waveInterval(coin, random)
  return wave
}

// The signal describes an already printed price shock, never a guaranteed
// future drift. Follow-through and rebounds use fresh two-sided order flow.
export function waveLogReturn(room: RoomState, now: number, dt: number, random: () => number) {
  const wave = room.activeWave
  if (!wave) return 0
  const elapsed = now - wave.startedAt
  if (elapsed === 0) return Math.log1p(wave.movePct / 100)
  if (elapsed >= wave.durationSec) {
    room.activeWave = null
    return 0
  }
  const decay = 1 - elapsed / wave.durationSec
  const sigma = Math.abs(wave.movePct) / 100 * 0.42 * decay
  return (random() * 2 - 1) * sigma * Math.sqrt(3 * dt) - 0.5 * sigma * sigma * dt
}
