import test from 'node:test'
import assert from 'node:assert/strict'
import {
  computeNavGlassVars,
  computeVisualVolumeBars,
  formatKstClock,
  formatPredictionChange,
  resolveCandleWallTimeMs
} from '../src/chartUtils.ts'

test('formatPredictionChange handles up, down, micro moves, and flat/invalid values', () => {
  assert.deepEqual(formatPredictionChange(1003.2, 1000), {
    pct: (1003.2 - 1000) / 1000 * 100,
    label: '+0.32%',
    tone: 'up'
  })
  assert.deepEqual(formatPredictionChange(996.8, 1000), {
    pct: (996.8 - 1000) / 1000 * 100,
    label: '-0.32%',
    tone: 'down'
  })
  assert.equal(formatPredictionChange(1000.01, 1000).label, '+0.01%')
  assert.equal(formatPredictionChange(1000.01, 1000).tone, 'up')
  assert.equal(formatPredictionChange(999.99, 1000).label, '-0.01%')
  assert.equal(formatPredictionChange(999.99, 1000).tone, 'down')
  assert.deepEqual(formatPredictionChange(1000, 1000), { pct: 0, label: '0.0%', tone: 'flat' })
  assert.deepEqual(formatPredictionChange(1000, 0), { pct: 0, label: '0.0%', tone: 'flat' })
  assert.deepEqual(formatPredictionChange(NaN, 1000), { pct: 0, label: '0.0%', tone: 'flat' })
})

test('resolveCandleWallTimeMs and formatKstClock format KST clocks across timeframes', () => {
  const epochMs = Date.parse('2027-01-01T15:58:10Z') // 2027-01-02 00:58:10 KST
  assert.equal(resolveCandleWallTimeMs(50, epochMs), epochMs + 50_000)
  assert.equal(resolveCandleWallTimeMs(1_700_000_000, epochMs), 1_700_000_000_000)
  assert.equal(resolveCandleWallTimeMs(1_700_000_000_123, epochMs), 1_700_000_000_123)

  const utcMidnightRoll = Date.parse('2027-01-01T20:28:10Z') // 2027-01-02 05:28:10 KST
  assert.equal(formatKstClock(utcMidnightRoll, 2), '05:28:10')
  assert.equal(formatKstClock(utcMidnightRoll, 10), '05:28:10')
  assert.equal(formatKstClock(utcMidnightRoll, 30), '05:28:10')
  assert.equal(formatKstClock(utcMidnightRoll, 60), '05:28')
  assert.equal(formatKstClock(utcMidnightRoll, 300), '05:28')

  const kstMidnight = Date.parse('2027-01-01T15:00:05Z') // 2027-01-02 00:00:05 KST
  assert.equal(formatKstClock(kstMidnight, 2), '00:00:05')
  assert.equal(formatKstClock(kstMidnight, 60), '00:00')
})

test('computeNavGlassVars maps 0% solid, 45% glass, and 100% fully clear', () => {
  const solid = computeNavGlassVars(0)
  assert.equal(solid['--glass-alpha'], '0.980')
  assert.equal(solid['--glass-light-top'], '1.000')
  assert.equal(solid['--glass-blur'], '22px')
  assert.equal(solid['--glass-shadow'], '1.000')

  const mid = computeNavGlassVars(45)
  assert.equal(mid['--glass-alpha'], '0.539')
  assert.equal(mid['--glass-blur'], '12px')

  const clear = computeNavGlassVars(100)
  assert.equal(clear['--glass-alpha'], '0')
  assert.equal(clear['--glass-light-top'], '0')
  assert.equal(clear['--glass-sheen'], '0')
  assert.equal(clear['--glass-blur'], '0px')
  assert.equal(clear['--glass-sat'], '100%')
  assert.equal(clear['--glass-shadow'], '0')
})

test('computeVisualVolumeBars fills zero-volume bars deterministically from OHLC and emphasizes real user volume', () => {
  const zeroCandles = [
    { time: 0, open: 1000, high: 1001, low: 999, close: 1000, volume: 0 }, // flat doji
    { time: 2, open: 1000, high: 1030, low: 995, close: 1025, volume: 0 }, // large bull swing
    { time: 4, open: 1025, high: 1027, low: 990, close: 1000, volume: 0 }  // large bear swing
  ]
  const bars1 = computeVisualVolumeBars(zeroCandles)
  const bars2 = computeVisualVolumeBars(zeroCandles)
  assert.deepEqual(bars1, bars2)
  assert.ok(zeroCandles.every(c => c.volume === 0))
  assert.ok(bars1.every(b => b.ratio >= 0.1 && b.ratio <= 1 && !b.hasUserVolume))
  assert.equal(bars1[0].bull, true)
  assert.equal(bars1[1].bull, true)
  assert.equal(bars1[2].bull, false)
  assert.ok(bars1[1].ratio > bars1[0].ratio)
  assert.ok(bars1[2].ratio > bars1[0].ratio)

  // Real user volume clearly spikes above zero-volume neighbors while keeping baseline visible.
  const mixedCandles = zeroCandles.map((c, i) => (i === 1 ? { ...c, volume: 500 } : c))
  const mixed = computeVisualVolumeBars(mixedCandles)
  assert.equal(mixed[1].hasUserVolume, true)
  assert.equal(mixed[0].hasUserVolume, false)
  assert.equal(mixed[1].ratio, 1)
  assert.ok(mixed[0].ratio >= 0.1)
  assert.ok(mixed[1].ratio > mixed[2].ratio)
  assert.deepEqual(computeVisualVolumeBars([]), [])
})
