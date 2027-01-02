import type { CoinDef } from '../src/coins.ts'
import type { ActiveGlobalEvent, MarketStepInput } from '../src/engine.ts'

export type BreakingEventProfile = {
  mode: 'reversal' | 'forward'
  pivotSec: number
  peakWindowSec: number
  pullbackStartSec: number
  durationSec: number
}

// Deterministic 32-bit FNV-1a + avalanche hash (never consumes simulator RNG).
function hashEventKey(key: string): number {
  let h = 0x811c9dc5
  for (let i = 0; i < key.length; i++) {
    h ^= key.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  h ^= h >>> 16
  h = Math.imul(h, 0x45d9f3b)
  h ^= h >>> 16
  return h >>> 0
}

export function classifyBreakingEvent(
  event: Pick<ActiveGlobalEvent, 'id' | 'startedAt' | 'endsAt' | 'driftBias'>
): BreakingEventProfile {
  const durationSec = Math.max(1, event.endsAt - event.startedAt)
  const scale = durationSec / 20
  const h = hashEventKey(`${event.id}:${Math.round(event.startedAt)}`)
  const mode: 'reversal' | 'forward' = (h & 3) === 0 ? 'reversal' : 'forward'
  const u1 = ((h >>> 2) & 0xff) / 255
  const u2 = ((h >>> 10) & 0xff) / 255
  const pivotSec = (3 + u1 * 2) * scale
  const peakWindowSec = (10 + u1 * 4) * scale
  const pullbackLenSec = (4 + u2 * 2) * scale
  const pullbackStartSec = Math.max(peakWindowSec, durationSec - pullbackLenSec)
  return { mode, pivotSec, peakWindowSec, pullbackStartSec, durationSec }
}

export function computeBreakingEventTargetDrift(
  event: Pick<ActiveGlobalEvent, 'id' | 'startedAt' | 'endsAt' | 'driftBias'>,
  nowSec: number
): number {
  if (event.driftBias === 0) return 0
  const elapsed = nowSec - event.startedAt
  if (elapsed < 0 || nowSec >= event.endsAt) return event.driftBias
  const b = event.driftBias
  const p = classifyBreakingEvent(event)
  const scale = p.durationSec / 20

  if (p.mode === 'reversal') {
    if (elapsed < p.pivotSec) {
      return b * 0.65 * (1 - elapsed / p.pivotSec)
    }
    const progress = (elapsed - p.pivotSec) / Math.max(0.5, p.durationSec - p.pivotSec)
    const ramp = Math.min(1, (elapsed - p.pivotSec) / Math.max(0.5, 2 * scale))
    return -b * 1.15 * ramp * (0.8 + 0.2 * (1 - progress))
  }

  if (elapsed < p.peakWindowSec) {
    return b * (1.05 - 0.55 * (elapsed / p.peakWindowSec))
  }
  if (elapsed < p.pullbackStartSec) {
    const fade = (elapsed - p.peakWindowSec) / Math.max(0.1, p.pullbackStartSec - p.peakWindowSec)
    return b * 0.5 * (1 - fade)
  }
  const progress = (elapsed - p.pullbackStartSec) / Math.max(0.5, p.durationSec - p.pullbackStartSec)
  return -b * (0.75 * Math.sin(Math.min(1, progress) * Math.PI * 0.85) + 0.25 * progress)
}

export function applyBreakingEventBalance(
  input: MarketStepInput,
  coin: CoinDef,
  event: ActiveGlobalEvent,
  nowSec: number
): void {
  if (event.driftBias === 0) return
  if (event.theme !== 'all' && event.theme !== coin.theme) return
  if (nowSec < event.startedAt || nowSec >= event.endsAt) return
  const targetDrift = computeBreakingEventTargetDrift(event, nowSec)
  const delta = targetDrift - event.driftBias
  if (delta !== 0) {
    input.extraDrift = (input.extraDrift ?? 0) + delta
  }
}
