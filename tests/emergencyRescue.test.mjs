import test from 'node:test'
import assert from 'node:assert/strict'
import { createFixture } from './hubFixture.mjs'
import { INITIAL_SEED } from '../src/engine.ts'

async function trader(fx) {
  const user = await fx.createGuest()
  const call = async (path, data, status = 200) => {
    const res = await fx.sendApi(path, data ? 'POST' : 'GET', user.cookie, data)
    const body = await res.json()
    assert.equal(res.status, status, path + ':' + JSON.stringify(body))
    return body
  }
  return {
    ...user,
    call,
    status: () => call('wallet/emergency-rescue'),
    rescue: (status = 200, idempotencyKey) => call('wallet/emergency-rescue', { idempotencyKey }, status),
    open: (marginBeans = INITIAL_SEED) =>
      call('orders/open', { coinId: 'mon', side: 'long', leverage: 5, marginBeans }),
    portfolio: () => call('portfolio')
  }
}

test('emergency rescue grants 3x 500k free/day, then 200k per 10-min cooldown, resetting at KST midnight', async t => {
  const startMs = Date.parse('2027-01-02T23:45:00+09:00')
  const fx = createFixture(t)
  fx.advanceTime(startMs - fx.getNow())
  const a = await trader(fx)

  // Ineligible with starting cash or an open position.
  assert.equal((await a.status()).eligible, false)
  const ineligible1 = await a.rescue(400)
  assert.doesNotMatch(ineligible1.error, /수혈|파산|구제|원/)
  await a.open(INITIAL_SEED)
  assert.equal((await a.status()).eligible, false)
  const ineligible2 = await a.rescue(400)
  assert.doesNotMatch(ineligible2.error, /수혈|파산|구제|원/)

  // Liquidate position so cash drops to 0.
  fx.hub.market.rooms.mon.mult = 0.7
  fx.advanceTime(2000)
  await fx.hub.alarm()
  assert.equal((await a.portfolio()).wallet.cashBeans, 0)
  assert.equal((await a.status()).eligible, true)
  assert.equal((await a.status()).freeRemaining, 3)

  // 1st, 2nd, 3rd free rescues grant +500,000 each with no cooldown.
  for (let i = 1; i <= 3; i++) {
    const res = await a.rescue(200, `free-${i}`)
    assert.equal(res.wallet.cashBeans, 500_000)
    assert.equal(res.receipt.amountDelta, 500_000)
    assert.equal(res.rescue.freeRemaining, 3 - i)
    if (i === 1) {
      // Idempotency key returns cached response without double credit.
      const dup = await a.rescue(200, 'free-1')
      assert.deepEqual(dup, res)
    }
    if (i < 3) {
      assert.equal(res.rescue.cooldownRemainingMs, 0)
      assert.equal(res.rescue.nextRewardBeans, 500_000)
    } else {
      assert.equal(res.rescue.cooldownRemainingMs, 600_000)
      assert.equal(res.rescue.nextRewardBeans, 200_000)
    }
    fx.sql.prepare('UPDATE wallets SET cash=0 WHERE user_id=?').run(a.internalId)
    fx.restart()
  }

  // 4th rescue immediately fails during 10-minute cooldown.
  const waiting = await a.status()
  assert.equal(waiting.freeRemaining, 0)
  assert.equal(waiting.cooldownRemainingMs, 600_000)
  assert.equal(waiting.nextRewardBeans, 200_000)
  const cooldownErr = await a.rescue(400)
  assert.doesNotMatch(cooldownErr.error, /수혈|파산|구제|원/)

  // Advance 9m59s: still blocked.
  fx.advanceTime(599_000)
  await a.rescue(400)

  // Advance final 1s (10m total): basic +200,000 granted, then another 10m cooldown starts.
  fx.advanceTime(1_000)
  const basic = await a.rescue(200, 'basic-1')
  assert.equal(basic.wallet.cashBeans, 200_000)
  assert.equal(basic.receipt.amountDelta, 200_000)
  assert.equal(basic.rescue.freeRemaining, 0)
  assert.equal(basic.rescue.cooldownRemainingMs, 600_000)

  // Check portfolio history includes rescue entries.
  const portfolio = await a.portfolio()
  assert.equal(portfolio.recentTrades.filter(r => r.type === 'rescue').length, 4)

  // Advance past KST midnight (start 23:45 + 10m = 23:55 -> +6m = 00:01 next KST day).
  fx.sql.prepare('UPDATE wallets SET cash=0 WHERE user_id=?').run(a.internalId)
  fx.restart()
  fx.advanceTime(6 * 60_000)
  const nextDay = await a.status()
  assert.equal(nextDay.dayKey, '2027-01-03')
  assert.equal(nextDay.freeRemaining, 3)
  assert.equal(nextDay.cooldownRemainingMs, 0)
  assert.equal(nextDay.nextRewardBeans, 500_000)

  const resetRescue = await a.rescue(200, 'next-day-1')
  assert.equal(resetRescue.wallet.cashBeans, 500_000)
  assert.equal(resetRescue.rescue.freeRemaining, 2)
})
