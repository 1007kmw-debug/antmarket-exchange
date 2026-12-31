// Paired first-season scenarios. No clock, network, production data or file writes.
import { createMarket, stepMarket } from '../src/engine.ts'
import { COINS } from '../src/coins.ts'
import { MarketDynamics, levels } from '../worker/marketDynamics.ts'

const switches = ['supportResistance', 'meanReversion', 'combinedCrowding', 'whaleImpact']
const modes = { off: null, head: {}, noVolume: {}, noShock: {}, tuned: {} }
for (const name of switches) {
  modes['only-' + name] = Object.fromEntries(switches.map(k => [k, k === name]))
  modes['no-' + name] = { [name]: false }
}

function scenario(coin, seed, mode, record) {
  const enabled = modes[mode]
  let state = seed * 1009 + COINS.indexOf(coin)
  const rng = () => (state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 2 ** 32
  const market = createMarket('simulation', rng)
  market.activeCoins = [coin]
  const room = market.rooms[coin.id]
  const dynamics = new MarketDynamics({ ...enabled, alerts: false, calibratedBands: mode === 'tuned' })
  while (room.phase === 'countdown') stepMarket(market, 0.1, rng)
  const due = []
  let start, low, high, position, ratio
  const input = r => {
    const x = dynamics.step(r, market.nowSec, ratio)
    if (mode === 'noVolume') delete x.extraVolume
    if (mode === 'noShock') delete x.logShock
    return x
  }
  function trade(type, tick) {
    if (enabled) dynamics.commit({
      user: 'sim', quantity: 10_000_000 / position.price,
      receipt: { id: type + tick, type, coinId: coin.id, season: room.roundNum,
        side: position.side, leverage: 20, marginBeans: 500_000 }
    }, room, market.nowSec, false)
  }
  for (let tick = 0; room.status === 'active'; tick++) {
    const price = room.mult * coin.basePrice
    // Alternate synthetic long/short crowd regimes, plus a 20x trader every 30s.
    const short = (Math.floor(tick / 300) + seed) % 2 === 1
    if (tick % 300 === 0) {
      position = { price, side: short ? 'short' : 'long' }
      trade('open', tick)
    }
    if (tick % 200 === 0) start = low = high = price
    if (tick % 20 === 0) {
      record('checks', 1)
      const bars = room.candles
      const features = levels(bars)
      const prev = bars.slice(-10, -2)
      if (features && prev.length === 8) {
        const { close, open, ema, sigma, relativeVolume } = features
        const top = Math.max(...prev.map(b => b.high)), bottom = Math.min(...prev.map(b => b.low))
        record('ready', 1)
        const schedule = (key, value) => due.push({ tick: tick + 40, key, value })
        if ((close > top && open <= top) || (close < bottom && open >= bottom)) {
          schedule(relativeVolume >= 1.5 ? 'heavy' : 'normal', p => +(close > top ? p > top : p < bottom))
          if (relativeVolume >= 1.5) schedule('continuation', p => +((p - close) * (close - open) > 0))
        } else if (Math.min(Math.abs(close - top), Math.abs(close - bottom)) < close * 0.003) {
          record('touch', 1)
          schedule('bounce', p => +(top - close < close - bottom ? p < close : p > close))
        }
        if (Math.log(close / ema) > 2 * sigma) {
          schedule('hot', p => p / close - 1)
          schedule('hotUp', p => +(p > close))
          schedule('hotForward', p => p / price - 1)
        }
      }
      while (due[0]?.tick === tick) {
        const event = due.shift()
        record(event.key, event.value(price))
      }
    }
    const pool = 10_000_000 + (position ? 500_000 : 0)
    ratio = (room.shortPool + (short ? pool : 0)) / (room.longPool + room.shortPool + pool)
    const wave = room.activeWave
    stepMarket(market, 0.1, rng, enabled ? input : undefined)
    if (room.activeWave && !wave) record(ratio < 0.35 ? 'lowShort' : 'highShort',
      +(room.activeWave.kind === 'shortSqueeze'))
    if (room.status !== 'active') break
    const p = room.mult * coin.basePrice
    low = Math.min(low, p)
    high = Math.max(high, p)
    if (tick % 200 === 199) {
      record('long', +(low <= start * 0.96))
      record('short', +(high >= start * 1.04))
    }
    if (position) {
      position.hit ||= position.side === 'long' ? p <= position.price * 0.96 : p >= position.price * 1.04
      if (tick % 20 === 19 && (position.hit || tick % 300 === 299)) {
        trade(position.hit ? 'liquidation' : 'close', tick)
        position = undefined
      }
    }
  }
  record('life', room.settlement.survivalSec)
}

// "head" and single-feature controls freeze the ad1352f coefficients.
// Values are [percent or seconds, observations, optional paired SE vs head].
// node tests/simulateDynamics.mjs <seeds> <ablation|comma-separated modes> <all|tier> <first seed>
const [, , count = '512', selection = 'off,head,tuned', filter = 'all', first = '1'] = process.argv
const names = selection === 'ablation' ? Object.keys(modes) : selection.split(',')
// Cluster overlapping observations by seed (including same-tier coins).
// The paired SE uses each seed's contribution to the difference of two ratios.
const reference = {}
function pairedSE(sample, base, scale) {
  const influence = (s, i) => (s.sums[i] - (s.sum / s.n) * s.counts[i]) / s.n
  let squares = 0
  for (let i = 0; i < count; i++) squares += (influence(sample, i) - influence(base, i)) ** 2
  return scale * Math.sqrt(squares * count / (count - 1))
}
for (const mode of names) {
  if (!Object.hasOwn(modes, mode)) throw new Error('Unknown scenario ' + mode)
  const stats = {}
  for (let i = +first; i < +first + Number(count); i++) for (const coin of COINS) {
    const tier = coin.lifetimeSec[1] < 60 ? 'fast' : coin.risk
    if (filter !== 'all' && tier !== filter) continue
    const samples = stats[tier] ??= {}
    scenario(coin, i, mode, (key, value) => {
      const s = samples[key] ??= { n: 0, sum: 0, sums: new Float64Array(count), counts: new Uint32Array(count) }
      s.sums[i - first] += value
      s.counts[i - first]++
      s.n++
      s.sum += value
    })
  }
  for (const [tier, samples] of Object.entries(stats)) {
    const result = {}
    for (const [key, sample] of Object.entries(samples)) {
      const scale = key === 'life' ? 1 : 100
      result[key] = [+(sample.sum / sample.n * scale).toFixed(4), sample.n]
      const base = reference[tier]?.[key]
      if (base && count > 1) result[key].push(+pairedSE(sample, base, scale).toFixed(4))
    }
    if (mode === 'head') reference[tier] = samples
    console.log(JSON.stringify({ mode, tier, ...result }))
  }
}
