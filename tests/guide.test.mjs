import test from 'node:test'
import assert from 'node:assert/strict'
import { begin, advance, chapters, steps, spotlight, placeCard } from '../src/guide.ts'

test('guide covers the three chapters, including detail tabs and each lobby destination', () => {
  assert.equal(steps.length, 15)
  assert.deepEqual(chapters.map(c => [c.start, c.end]), [[0, 5], [6, 10], [11, 14]])
  assert.deepEqual(steps.map(s => s.page), [
    'home', 'portfolio', 'home', 'home', 'home', 'home', 'market', 'graveyard',
    'chart', 'position', 'talk', 'ranking', 'home', 'portfolio', 'more'
  ])
  assert.ok(steps.every(s => s.title && s.text && s.targets.length))
  assert.deepEqual(steps.flatMap(s => s.targets.filter(id => id.startsWith('nav-'))),
    ['nav-home', 'nav-market', 'nav-ranking', 'nav-portfolio', 'nav-more'])
})

test('a full tour marks a chapter only after its final step', () => {
  let next = begin(), completed = 0
  for (let i = 0; i < 15; i++) {
    assert.equal(next.index, i)
    const result = advance(next, 1, completed)
    next = result.next
    completed = result.completed
    assert.equal(completed, i < 5 ? 0 : i < 10 ? 1 : i < 14 ? 3 : 7)
  }
  assert.equal(next, null)
})

test('individual chapters respect previous, end and saved completion boundaries', () => {
  const second = begin(1)
  assert.deepEqual(advance(second, -1, 4), { next: second, completed: 4 })
  const last = { ...second, index: 10 }
  assert.equal(advance(last, -1, 4).next.index, 9)
  assert.deepEqual(advance(last, 1, 4), { next: null, completed: 6 })
  assert.deepEqual(advance(last, 1, 6), { next: null, completed: 6 })
})

test('spotlight is clipped to shell, safe area and top bar', () => {
  assert.deepEqual(spotlight({ x: -4, y: 14, width: 400, height: 920 }, 390, 58, 820),
    { x: 2, y: 58, width: 386, height: 762 })
  assert.equal(spotlight({ x: 20, y: 940, width: 300, height: 80 }, 390, 58, 820).height, 0)
})

test('card chooses a clear gap and stays inside the viewport on short displays', () => {
  const box = (y, height) => ({ x: 10, y, width: 340, height })
  assert.ok(placeCard([box(60, 200)], 58, 820, 144).top > 260)
  assert.ok(placeCard([box(740, 54)], 58, 820, 144).top + 144 < 740)
  const pair = placeCard([box(740, 54), box(120, 210)], 58, 820, 144)
  assert.ok(pair.top > 330 && pair.top + 144 < 740)
  for (const height of [90, 160, 300, 520, 780]) {
    const card = placeCard([box(58, height - 58)], 58, height, 190)
    assert.ok(card.top >= 58 && card.top + Math.min(card.maxHeight, 190) <= height)
  }
})
