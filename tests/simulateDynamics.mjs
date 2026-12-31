// Paired first-season scenarios. No clock, network, production data or file writes.
import { createMarket, stepMarket } from '../src/engine.ts'
import { COINS } from '../src/coins.ts'
import { MarketDynamics, levels } from '../worker/marketDynamics.ts'

function scenario(coin, seed, enabled, record) {
  let state = seed * 1009 + COINS.indexOf(coin)
  const rng = () => (state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 2 ** 32
  const market = createMarket('simulation', rng)
  market.activeCoins = [coin]
  const room = market.rooms[coin.id]
  const dynamics = new MarketDynamics({ alerts: false })
  while (room.phase === 'countdown') stepMarket(market, 0.1, rng)
  const due = []
  let start, low, high, position, ratio
  const input = r => dynamics.step(r, market.nowSec, ratio)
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
      const bars = room.candles
      const features = levels(bars)
      const prev = bars.slice(-10, -2)
      if (features && prev.length === 8) {
        const { close, open, ema, sigma, relativeVolume } = features
        const top = Math.max(...prev.map(b => b.high)), bottom = Math.min(...prev.map(b => b.low))
        const schedule = (key, value) => due.push({ tick: tick + 40, key, value })
        if ((close > top && open <= top) || (close < bottom && open >= bottom)) {
          schedule(relativeVolume >= 1.5 ? 'heavy' : 'normal', p => +(close > top ? p > top : p < bottom))
        } else if (Math.min(Math.abs(close - top), Math.abs(close - bottom)) < close * 0.003) {
          schedule('bounce', p => +(top - close < close - bottom ? p < close : p > close))
        }
        if (Math.log(close / ema) > 2 * sigma) schedule('hot', p => p / close - 1)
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

for (const enabled of [false, true]) {
  const stats = {}
  for (let i = 1; i <= Number(process.argv[2] ?? 64); i++) for (const coin of COINS) {
    const tier = coin.lifetimeSec[1] < 60 ? 'fast' : coin.risk
    const samples = stats[tier] ??= {}
    scenario(coin, i, enabled, (key, value) => {
      const s = samples[key] ??= { n: 0, sum: 0 }
      s.n++
      s.sum += value
    })
  }
  for (const [risk, statsByKey] of Object.entries(stats)) {
    console.log(enabled, risk, Object.entries(statsByKey).map(([k, { n, sum }]) =>
      k + '=' + (sum / n * (k === 'life' ? 1 : 100)).toFixed(3) + '/' + n).join(' '))
  }
}
