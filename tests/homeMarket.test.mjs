import assert from 'node:assert/strict'
import test from 'node:test'
import { beastIndex, marketQuotes, MoveLog, sortTiles, volatility } from '../src/homeMarket.ts'

const quotes = [2, -6, 4, 0, 4].map((pct, i) => ({
  coin: { id: String(i), theme: i % 2 ? 'crypto' : 'semi', delistable: i === 1 },
  pct, halted: false
}))
const ids = (sort, theme = 'all') => sortTiles(quotes, theme, sort).map(q => q.coin.id).join('')

test('heat map sorts absolute and signed changes with stable ties, without changing input', () => {
  assert.equal(ids('range'), '12403')
  assert.equal(ids('rise'), '24031')
  assert.equal(ids('fall'), '13024')
  assert.deepEqual(quotes.map(q => q.pct), [2, -6, 4, 0, 4])
})

test('theme and delistable filters compose with sorting', () => {
  assert.equal(ids('range', 'semi'), '240')
  assert.equal(ids('rise', 'crypto'), '31')
  assert.equal(ids('fall', 'ultra'), '1')
  assert.equal(ids('fall', 'platform'), '')
})

const mood = (changes, vol = 1) => beastIndex(changes.map(pct => ({ pct, volatility: vol })))

test('empty, balanced and sub-display changes are neutral', () => {
  assert.deepEqual(mood([NaN, Infinity]), { score: 50, label: '중립', count: 0, up: 0, down: 0 })
  assert.equal(mood([]).score, 50)
  assert.equal(mood([-5, 5, 0]).score, 50)
  assert.equal(mood([0.01, -0.03]).up, 0)
})

test('index spans all five zones and saturates symmetrically at both ends', () => {
  assert.equal(mood([-60]).score, 0)
  assert.equal(mood([60]).score, 100)
  assert.deepEqual([[-6], [-3, 0], [0], [3, 0], [6]].map(a => mood(a).label),
    ['극단적 공포', '공포', '중립', '탐욕', '야수 과열'])
  assert.equal(mood([6, 0]).score, mood([600, 0]).score)
})

test('breadth, size and sampled volatility all influence sentiment', () => {
  assert.ok(mood([2, 2]).score > mood([2, 0]).score)
  assert.ok(mood([5]).score > mood([2]).score)
  assert.ok(mood([5], 1).score > mood([5], 0).score)
  assert.ok(mood([-5], 1).score < mood([-5], 0).score)
  assert.equal(volatility([]), 0)
  assert.ok(Math.abs(volatility([100, 110, 99]) - 10) < 1e-9)
})

function fixture() {
  const coin = { id: 'a', ticker: 'A', basePrice: 100 }
  const room = { roundNum: 1, phase: 'flying', status: 'active', mult: 1.05,
    candles: [{ close: 92 }], sparkline: Array(12).fill(1), liquidations: [] }
  return { nowSec: 10, rooms: { a: room }, activeCoins: [coin] }
}

test('summary prices supersede old subscribed candles and halted slots sort last', () => {
  const m = fixture()
  const [q] = marketQuotes(m)
  assert.equal(q.price, 105)
  m.rooms.a.status = 'delisted'
  const [stopped] = marketQuotes(m)
  assert.equal(stopped.trading, false)
  assert.equal(sortTiles([stopped, q], 'all', 'fall')[1], stopped)
})

test('session moves keep event-time values, order liquidations and suppress repeated snapshots', () => {
  const m = fixture()
  const log = new MoveLog()
  log.observe(m, 10000)
  m.rooms.a.mult = 0.95
  log.observe(m, 11000)
  assert.equal(log.rows.length, 1)
  assert.equal(log.rows[0].label, '급등')
  log.observe(m, 16000)
  m.rooms.a.activeWave = { kind: 'shortSqueeze', movePct: 8, startedAt: 9 }
  m.rooms.a.liquidations = [{ id: 'x', price: 108, side: 'short', at: 9.5 }]
  log.observe(m, 18000)
  log.observe(m, 18100)
  assert.deepEqual(log.rows.map(r => r.label), ['청산', '스퀴즈', '급락', '급등'])
  assert.equal(log.rows[0].at, 17500)
  assert.equal(log.rows[1].pct, 8)
})
