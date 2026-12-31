import { COINS } from '../src/coins.ts'
import { createMarket, enterPosition, exitPosition, stepMarket, INITIAL_SEED } from '../src/engine.ts'
// React to the first public wave signal, not the internal wave schedule.
let seed = 91377
const rng = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296
for (const follow of [true, false]) {
  let pnl = 0, wins = 0, trades = 0
  for (let i = 0; i < 1200; i++) {
    const coin = COINS[i % COINS.length], id = coin.id
    const m = createMarket('파동', rng)
    const r = m.rooms[id]
    m.activeCoins = [coin]
    m.rooms = { [id]: r }
    for (let j = 0; j < 1050 && r.status === 'active'; j++) {
      const signal = stepMarket(m, 0.1, rng).find(e => e.kind === 'shortSqueeze' || e.kind === 'longFlush')
      if (!signal) continue
      for (let k = 0; k < 4 && r.status === 'active'; k++) stepMarket(m, 0.1, rng)
      if (r.status !== 'active') break
      const side = (signal.kind === 'shortSqueeze') === follow ? 'long' : 'short'
      enterPosition(m, id, side, 1, 20)
      for (let k = 0; k < 25 && m.player.positions[id]; k++) stepMarket(m, 0.1, rng)
      exitPosition(m, id)
      trades++
      pnl += m.player.cash - INITIAL_SEED
      if (m.player.cash > INITIAL_SEED) wins++
      break
    }
  }
  console.log({follow, trades, winPct: wins * 100 / trades, roiPct: pnl * 100 / trades / INITIAL_SEED})
}
