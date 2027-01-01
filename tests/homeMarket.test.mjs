import assert from 'node:assert/strict'
import test from 'node:test'
import {
  INITIAL_MAP_ORDER,
  beastIndex,
  marketQuotes,
  MoveLog,
  reconcilePinnedIds,
  refreshMapSort,
  resolveMapTiles,
  selectMapSort,
  sortTiles,
  volatility
} from '../src/homeMarket.ts'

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

test('default sort follows COIN_POOL catalog order, composes with themes, and puts halted last', () => {
  const sample = [
    { coin: { id: 'mars', theme: 'crypto', delistable: false }, pct: 12, halted: false },
    { coin: { id: 'mon', theme: 'semi', delistable: false }, pct: -1, halted: false },
    { coin: { id: 'latebus', theme: 'crypto', delistable: true }, pct: 0, halted: true },
    { coin: { id: 'bald', theme: 'semi', delistable: false }, pct: 9, halted: false },
    { coin: { id: 'mint', theme: 'platform', delistable: false }, pct: -8, halted: false }
  ]
  assert.deepEqual(sortTiles(sample, 'all', 'default').map(q => q.coin.id), ['mon', 'mint', 'bald', 'mars', 'latebus'])
  assert.deepEqual(sortTiles(sample, 'semi', 'default').map(q => q.coin.id), ['mon', 'bald'])
  assert.deepEqual(sortTiles(sample, 'ultra', 'default').map(q => q.coin.id), ['latebus'])
})

test('dynamic sorts pin snapshot order across ticks and re-sort only on re-tap or refresh', () => {
  const q1 = [
    { coin: { id: 'a', theme: 'semi', delistable: false }, pct: 5, price: 105, halted: false },
    { coin: { id: 'b', theme: 'semi', delistable: false }, pct: 2, price: 102, halted: false },
    { coin: { id: 'c', theme: 'crypto', delistable: false }, pct: -4, price: 96, halted: false }
  ]
  assert.equal(INITIAL_MAP_ORDER.sort, 'default')
  assert.equal(INITIAL_MAP_ORDER.pinnedIds, null)

  const pinnedRise = selectMapSort(q1, 'rise')
  assert.deepEqual(pinnedRise.pinnedIds, ['a', 'b', 'c'])

  // Simulate 1s price tick flipping rankings completely.
  const q2 = [
    { coin: { id: 'a', theme: 'semi', delistable: false }, pct: -3, price: 97, halted: false },
    { coin: { id: 'b', theme: 'semi', delistable: false }, pct: 1, price: 101, halted: false },
    { coin: { id: 'c', theme: 'crypto', delistable: false }, pct: 9, price: 109, halted: false }
  ]
  const afterTick = resolveMapTiles(q2, 'all', pinnedRise.sort, pinnedRise.pinnedIds)
  assert.deepEqual(afterTick.map(q => q.coin.id), ['a', 'b', 'c'])
  assert.deepEqual(afterTick.map(q => q.pct), [-3, 1, 9])

  // Re-tapping the active sort chip re-snapshots once.
  const retapped = selectMapSort(q2, 'rise')
  assert.deepEqual(retapped.pinnedIds, ['c', 'b', 'a'])

  // Refresh button re-snapshots the active dynamic sort once.
  const q3 = [
    { coin: { id: 'a', theme: 'semi', delistable: false }, pct: 12, price: 112, halted: false },
    { coin: { id: 'b', theme: 'semi', delistable: false }, pct: 4, price: 104, halted: false },
    { coin: { id: 'c', theme: 'crypto', delistable: false }, pct: 2, price: 102, halted: false }
  ]
  const refreshed = refreshMapSort(retapped, q3)
  assert.deepEqual(refreshed.pinnedIds, ['a', 'b', 'c'])

  // Switching back to default clears pinnedIds.
  assert.deepEqual(selectMapSort(q3, 'default'), INITIAL_MAP_ORDER)
})

test('roster change drops delisted coins and appends newly listed coins without reshuffling kept tiles', () => {
  const initial = [
    { coin: { id: 'a', theme: 'semi', delistable: false }, pct: 8, halted: false },
    { coin: { id: 'b', theme: 'semi', delistable: false }, pct: 3, halted: false },
    { coin: { id: 'c', theme: 'crypto', delistable: true }, pct: 1, halted: false }
  ]
  const state = selectMapSort(initial, 'rise')
  assert.deepEqual(state.pinnedIds, ['a', 'b', 'c'])

  // Same roster with reversed prices keeps the exact same array reference.
  const sameRoster = [
    { coin: { id: 'a', theme: 'semi', delistable: false }, pct: -2, halted: false },
    { coin: { id: 'b', theme: 'semi', delistable: false }, pct: 9, halted: false },
    { coin: { id: 'c', theme: 'crypto', delistable: true }, pct: 5, halted: false }
  ]
  assert.equal(reconcilePinnedIds(sameRoster, state.sort, state.pinnedIds), state.pinnedIds)

  // 'c' delists and 'd' newly lists while 'b' overtakes 'a'.
  const rotated = [
    { coin: { id: 'a', theme: 'semi', delistable: false }, pct: -2, halted: false },
    { coin: { id: 'b', theme: 'semi', delistable: false }, pct: 9, halted: false },
    { coin: { id: 'd', theme: 'crypto', delistable: true }, pct: 4, halted: false }
  ]
  const nextPinned = reconcilePinnedIds(rotated, state.sort, state.pinnedIds)
  assert.deepEqual(nextPinned, ['a', 'b', 'd'])
  assert.deepEqual(resolveMapTiles(rotated, 'all', state.sort, nextPinned).map(q => q.coin.id), ['a', 'b', 'd'])
})
