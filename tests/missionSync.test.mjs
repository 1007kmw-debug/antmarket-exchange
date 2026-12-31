import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { ApiError, claimServerMission, fetchMissions } from '../src/api.ts'
import { createDailyMissionState, DAILY_MISSIONS, recordScaleIn } from '../src/missions.ts'
import {
  applyMissionClaim, mergeMissionList, missionClaimToast, missionErrorMessage,
  missionsExpired, missionUpdateEffect, missionView
} from '../src/missionSync.ts'
import { createReceiptDeduper, dedupKeyForUpdate, shouldApplyPortfolioVersion } from '../src/tradingAdapter.ts'

const dayKey = '2026-12-31'
const resetAt = Date.parse('2027-01-01T00:00:00+09:00')
const list = () => ({
  dayKey, resetAt, completedCount: 2, claimedCount: 1, winStreak: 2,
  missions: DAILY_MISSIONS.map(({ id, reward, target }, i) => ({
    id, rewardBeans: reward, target, progress: [1, 1, 2, 0][i],
    completed: i < 2, claimed: i === 1, claimedAt: i === 1 ? resetAt - 60000 : null
  }))
})
const paid = {
  dayKey, missionId: 'sl_set', claimedAt: resetAt - 5000, rewardBeans: 150000,
  alreadyClaimed: false, wallet: { version: 6, cashBeans: 800000 }
}

test('mission API uses the same session and a bodyless claim without a client key', async t => {
  const fetch = t.mock.method(globalThis, 'fetch', async (_, init) =>
    Response.json(init.method === 'GET' ? list() : paid))
  assert.deepEqual(await fetchMissions(), list())
  assert.deepEqual(await claimServerMission('sl_set'), paid)
  assert.deepEqual(fetch.mock.calls.map(({ arguments: [path, init] }) => {
    assert.equal(init.credentials, 'same-origin')
    assert.equal(init.body, undefined)
    assert.deepEqual(init.headers, { accept: 'application/json' })
    return [path, init.method]
  }), [['/api/missions', 'GET'], ['/api/missions/sl_set/claim', 'POST']])
})

test('LIVE view preserves server totals, independent completion flags, targets, rewards and dates', () => {
  const server = list()
  Object.assign(server.missions[2], { target: 2, rewardBeans: 510000, completed: false })
  const view = missionView(true, server, null)
  assert.equal(view.claimableCount, 1)
  for (const key of ['dayKey', 'resetAt', 'completedCount', 'claimedCount', 'winStreak']) {
    assert.equal(view[key], server[key])
  }
  assert.deepEqual(view.missions.map(({ title, desc, ...m }) => m), server.missions)
  assert.match(view.missions[0].desc, /1만콩 이상/)
  assert.match(view.missions[1].desc, /1만콩 이상/)
  assert.match(view.missions[2].desc, /전량 종료 기준/)
  assert.match(view.missions[3].desc, /시즌 순수익/)
})

test('LIVE never reads or mutates offline progress, even before the first list arrives', t => {
  const touched = () => assert.fail('unexpected offline access')
  const offline = new Proxy({}, { get: touched, set: touched })
  const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, get: touched })
  t.after(() => {
    if (original) Object.defineProperty(globalThis, 'localStorage', original)
    else delete globalThis.localStorage
  })
  assert.equal(missionView(true, null, offline), null)
  assert.equal(missionView(true, applyMissionClaim(list(), paid), offline).claimedCount, 2)
  const local = recordScaleIn(createDailyMissionState(dayKey)).state
  const view = missionView(false, list(), local)
  assert.equal(view.completedCount, 1)
  assert.equal(view.claimedCount, 0)
  assert.equal(view.missions[1].completed, true)
})

for (const alreadyClaimed of [false, true]) {
  test(`claim alreadyClaimed=${alreadyClaimed} respects wallet order and emits at most one toast`, () => {
    const response = { ...paid, alreadyClaimed }
    const ws = { reason: 'mission_reward', wallet: paid.wallet, positions: [] }
    const effect = missionUpdateEffect(ws)
    assert.deepEqual(effect, { refresh: true, silent: true })
    const toasts = [effect.silent ? null : 'WS', missionClaimToast(response)].filter(Boolean)
    assert.deepEqual(toasts, alreadyClaimed ? [] : ['+15만콩 지급'])
    const newer = { version: 7, cashBeans: 300000 }
    const accept = wallet => shouldApplyPortfolioVersion(wallet.version, response.wallet.version)
      ? response.wallet : wallet
    assert.equal(accept(newer), newer)
    assert.equal(accept({ version: 5 }), paid.wallet)
    const next = applyMissionClaim(list(), response)
    assert.equal(next.missions[0].claimed, true)
    assert.equal(next.missions[0].claimedAt, paid.claimedAt)
    assert.equal(next.claimedCount, 2)
    assert.deepEqual(applyMissionClaim(next, response), next)
    assert.equal(missionView(true, next, null).claimableCount, 0)
  })
}

for (const [status, error] of [
  [400, '아직 달성하지 않은 미션입니다.'], [400, '미션을 확인해 주세요.'],
  [401, 'Session required'], [503, 'Trading unavailable']
]) {
  test(`failed ${status} claim preserves unclaimed state and parses ${error}`, async t => {
    t.mock.method(globalThis, 'fetch', async () => Response.json({ error }, { status }))
    let state = list()
    await assert.rejects(async () => {
      state = applyMissionClaim(state, await claimServerMission('sl_set'))
    }, err => {
      assert.ok(err instanceof ApiError)
      assert.equal(err.status, status)
      assert.equal(err.message, error)
      const text = missionErrorMessage(err.status, err.message)
      if (status === 400) assert.equal(text, error)
      else assert.match(text, status === 401 ? /세션/ : /다시 시도/)
      return true
    })
    assert.deepEqual(state, list())
  })
}

test('network and non-JSON failures provide retry guidance', async t => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => { throw new TypeError('offline') })
  await assert.rejects(fetchMissions(), TypeError)
  assert.match(missionErrorMessage(), /다시 시도/)
  fetch.mock.mockImplementation(async () => new Response('Unavailable', { status: 503 }))
  await assert.rejects(fetchMissions(), { status: 503 })
})

test('late list cannot undo payment, and late claims cannot cross KST midnight', () => {
  const claimed = applyMissionClaim(list(), paid)
  assert.deepEqual(mergeMissionList(claimed, list()), claimed)
  const tomorrow = { ...list(), dayKey: '2027-01-01', resetAt: resetAt + 86400000 }
  assert.equal(mergeMissionList(claimed, tomorrow), tomorrow)
  assert.equal(mergeMissionList(tomorrow, claimed), tomorrow)
  assert.equal(applyMissionClaim(tomorrow, paid), tomorrow)
  assert.equal(missionsExpired(undefined, resetAt), false)
  assert.equal(missionsExpired(resetAt, resetAt - 1), false)
  assert.equal(missionsExpired(resetAt, resetAt), true)
  assert.equal(missionsExpired(resetAt, resetAt + 1), true)
})

test('trade events trigger one refresh per receipt or version, including automatic exits', () => {
  const deduper = createReceiptDeduper()
  for (const reason of ['add', 'close', 'tp', 'sl', 'liquidation', 'delist_shield', 'delist_short', 'delist_loss', 'tpsl', 'mission_reward']) {
    const payload = { reason, wallet: paid.wallet, positions: [{ slPrice: 10 }] }
    if (!['tpsl', 'mission_reward'].includes(reason)) payload.receipt = { id: reason }
    const refresh = () => deduper.markIfNew(dedupKeyForUpdate(payload)) && missionUpdateEffect(payload).refresh
    assert.equal(refresh(), true, reason)
    assert.equal(refresh(), false, reason)
  }
  for (const reason of ['rescue', 'open', 'tpsl', 'half_close']) {
    assert.equal(missionUpdateEffect({ reason, receipt: { coinId: 'mon' }, positions: [{ coinId: 'mon', slPrice: null }] }).refresh, false)
  }
})

test('mission and market UI copy contains no banned terms or signature phrases', () => {
  const banned = /원|KRW|배팅|한강|폐지\s*줍기|러그풀|먹튀|토스증권|구매하기|판매하기|내\s*주식|조건\s*주문|주식\s*모으기|주주|지난\s*정규장보다/iu
  for (const file of ['sheets/MissionSheet.tsx', 'views/MarketTab.tsx', 'missionSync.ts', 'missions.ts']) {
    const source = readFileSync(new URL('../src/' + file, import.meta.url), 'utf8')
    // Ignore the existing CSS class and JS price variable, neither is visible text.
    assert.doesNotMatch(source.replaceAll('price-krw', '').replace(/\bkrw\b/g, ''), banned, file)
  }
})
