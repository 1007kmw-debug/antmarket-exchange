// node scripts/simulate-balance.mjs [rounds per strategy] [seed] [fps] [strategy prefix]
import assert from 'node:assert/strict'
import { COINS } from '../src/coins.ts'
import { createMarket, enterPosition, exitPosition, setPositionOrders, stepMarket, isBankrupt, INITIAL_SEED } from '../src/engine.ts'

const rounds = Number(process.argv[2] ?? 2400)
const seed = Number(process.argv[3] ?? 20261230)
const fps = Number(process.argv[4] ?? 10)
const prefix = process.argv[5] ?? ''
assert.ok(Number.isSafeInteger(fps) && fps >= 10 && fps <= 240)
assert.ok(Number.isSafeInteger(rounds) && rounds > 0 && Number.isSafeInteger(seed))
function rng(n) {
  return () => {
    n = (Math.imul(n, 1664525) + 1013904223) >>> 0
    return n / 4294967296
  }
}
const tiers = ['low', 'mid', 'high', 'fast']
const groups = tiers.map(t => COINS.filter(c => (c.lifetimeSec[1] < 60 ? 'fast' : c.risk) === t))
const plans = [
  ['hold-short', 1, 'short'], ['hold-long', 1, 'long'],
  ['30s-short', 1, 'short'], ['30s-long', 1, 'long'],
  ['30s-mixed', 3], ['30s-mixed', 5], ['30s-mixed', 10], ['30s-mixed', 20],
  ['30s-orders', 5], ['30s-orders', 10], ['30s-orders', 20],
  ['30s-quarter', 20]
]

function simulate(i, plan, leverage, fixedSide) {
  const group = groups[i % 4]
  const coin = group[Math.floor(i / 4) % group.length]
  const id = coin.id
  const random = rng((seed ^ Math.imul(i+1, 2654435761)) >>> 0)
  const m = createMarket('QA', random)
  // One independent initial slot per trial. Stop before any relisting.
  const room = m.rooms[id]
  m.activeCoins = [coin]
  m.rooms = { [id]: room }
  const side = fixedSide ?? (random() < 0.5 ? 'short' : 'long')
  while (room.phase === 'countdown') stepMarket(m, 1/fps, random)
  const stake = enterPosition(m, id, side, plan === '30s-quarter' ? 0.25 : 1, leverage).value
  if (plan === '30s-orders') {
    const sign = side === 'long' ? 1 : -1
    assert.ok(setPositionOrders(m, id, {
      takeProfitPrice: coin.basePrice * (1 + sign * 0.06),
      stopLossPrice: coin.basePrice * (1 - sign * 0.03)
    }).ok)
  }
  const limit = plan.startsWith('hold') ? Math.ceil(room.rugAtSec * fps) + 2 : 30 * fps
  for (let j = 0; j < limit && m.player.positions[id]; j++) stepMarket(m, 1/fps, random)
  if (m.player.positions[id]) {
    assert.ok(!plan.startsWith('hold'))
    exitPosition(m, id)
  }
  assert.equal(m.player.tradeLog.length, 1)
  const { pnl, result } = m.player.tradeLog[0]
  assert.ok(m.player.cash >= 0 && m.player.cash === INITIAL_SEED + pnl && pnl >= -stake)
  return [Number(pnl > 0), pnl / stake, pnl / INITIAL_SEED, Number(result === 'liq'), Number(isBankrupt(m))]
}

console.log('rounds=' + rounds + ' seed=' + seed + ' fps=' + fps + '; all figures in %')
console.log('strategy,leverage,win,stakeROI,cashROI,liq,bankrupt,lowROI,midROI,highROI,fastROI')
for (const [plan, leverage, side] of plans) {
  if (!plan.startsWith(prefix)) continue
  const sums = [0,0,0,0,0]
  const roi = [0,0,0,0], count = [0,0,0,0]
  for (let i = 0; i < rounds; i++) {
    const values = simulate(i, plan, leverage, side)
    values.forEach((v, k) => { sums[k] += v })
    roi[i % 4] += values[1]
    count[i % 4]++
  }
  const pct = (v, n) => n ? (100 * v / n).toFixed(2) : ''
  console.log([plan, leverage, ...sums.map(v => pct(v, rounds)), ...roi.map((v,k) => pct(v,count[k]))].join(','))
}
