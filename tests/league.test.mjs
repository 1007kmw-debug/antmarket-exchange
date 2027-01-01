import test from 'node:test'
import assert from 'node:assert/strict'
import { createFixture } from './hubFixture.mjs'
import { aitOrigins } from '../src/aitConfig.ts'
import { leagueRoutes } from '../worker/league.ts'

async function member(fx) {
  const guest = await fx.createGuest()
  const call = async (path, data, status = 200) => {
    const res = await fx.sendApi(path, data ? 'POST' : 'GET', guest.cookie, data)
    const result = await res.json()
    assert.equal(res.status, status, path + JSON.stringify(result))
    return result
  }
  return { ...guest, call, balance: async () => (await call('portfolio')).wallet.cashBeans }
}

test('monthly return uses equity at join, keeps query parameters and freezes the prize once', async t => {
  const fx = createFixture(t)
  const a = await member(fx), b = await member(fx)
  await a.call('orders/open', { coinId: 'mon', side: 'long', leverage: 1, marginBeans: 100000 })
  fx.hub.market.rooms.mon.mult = 1.1
  const joined = await a.call('contest/join', { asset: 1 })
  assert.equal(joined.stats.startAsset, 1010000)
  await a.call('contest/join', {}, 400)
  fx.hub.market.rooms.mon.mult = 1.2
  const rank = await b.call('rankings?scope=contest&period=month&metric=profit')
  assert.equal(rank.participants, 1)
  assert.equal(rank.me, null)
  assert.equal(rank.rankings[0].value, 10000)
  assert.equal(rank.rankings[0].returnRate, 10000 / 1010000 * 100)
  assert.equal((await a.call('rankings?scope=all&period=all&metric=asset')).me.rank, 1)
  await a.call('rankings?scope=no', undefined, 400)
  fx.advanceTime(joined.endsAt - fx.getNow())
  assert.equal((await a.call('contest/current')).participants, 0)
  fx.restart()
  assert.equal(await a.balance(), 900000 + joined.reward)
  assert.equal((await a.call('contest/current')).champion, true)
})

test('prediction serializes votes, rolls at KST midnight and pays streak once across restarts', async t => {
  const fx = createFixture(t)
  const a = await member(fx), b = await member(fx)
  let today = await a.call('prediction/today')
  assert.equal(new Date(today.endsAt).getUTCHours(), 15)
  const vote = () => fx.sendApi('prediction/vote', 'POST', a.cookie, { side: 'long' })
  assert.deepEqual((await Promise.all([vote(), vote()])).map(r => r.status).sort(), [200, 400])
  assert.equal((await b.call('prediction/vote', { side: 'short' })).longPct, 50)
  fx.restart()
  assert.equal((await a.call('prediction/today')).choice, 'long')
  for (const streak of [1, 2]) {
    if (streak === 2) await a.call('prediction/vote', { side: 'long', day: today.day })
    fx.hub.market.rooms[today.coinId].mult *= 1.08
    fx.advanceTime(today.endsAt - fx.getNow())
    await fx.hub.alarm()
    await a.call('prediction/vote', { side: 'long', day: today.day }, 400)
    today = await a.call('prediction/today')
    assert.equal(today.streak, streak)
    assert.equal(today.choice, null)
    fx.restart()
    assert.equal(await a.balance(), streak === 1 ? 1050000 : 1110000)
    assert.equal(await b.balance(), 1000000)
  }
  assert.equal((await a.call('rankings?metric=prediction&period=all')).me.value, 2)
})

test('friend code starts a shared 24-hour window, excludes spectators and locks final equity', async t => {
  const fx = createFixture(t)
  const a = await member(fx), b = await member(fx), c = await member(fx)
  const { code } = await a.call('duel/create', {})
  assert.match(code, /^[A-Z0-9]{6}$/)
  await a.call('duel/join', { code }, 400)
  fx.advanceTime(1000)
  const duel = await b.call('duel/join', { code })
  assert.equal(duel.endsAt - fx.getNow(), 86400000)
  await c.call('duel/join', { code }, 400)
  fx.restart()
  assert.equal((await a.call('duel/mine')).status, 'active')
  assert.equal((await c.call('rankings?scope=friends')).participants, 0)
  fx.advanceTime(86400000)
  assert.equal((await a.call('duel/mine')).status, 'finished')
  await a.call('referral/redeem', { code: (await c.call('referral/me')).code })
  assert.equal((await a.call('rankings?scope=friends&period=all')).me.profit, 0)
})

test('referral excludes self, credits both wallets once and refreshes open position caches', async t => {
  const fx = createFixture(t)
  const a = await member(fx), b = await member(fx)
  const ws = await fx.connectWs(a)
  await a.call('orders/open', { coinId: 'mon', side: 'long', leverage: 1, marginBeans: 100000 })
  const { code, reward } = await a.call('referral/me')
  await a.call('referral/redeem', { code }, 400)
  await b.call('referral/redeem', { code: 'bad' }, 400)
  await b.call('referral/redeem', { code })
  assert.equal(await a.balance(), 900000 + reward)
  assert.equal(ws.sent.at(-1).payload.wallet.cashBeans, 900000 + reward)
  fx.restart()
  await b.call('referral/redeem', { code }, 400)
  assert.equal(await b.balance(), 1000000 + reward)
  assert.equal((await a.call('referral/me')).code, code)
})

test('retry after committed D1 batch but lost acknowledgement cannot double credit', async t => {
  const fx = createFixture(t)
  const a = await member(fx), b = await member(fx)
  const { code, reward } = await a.call('referral/me')
  const original = fx.DB.batch
  fx.DB.batch = statements => { original(statements); throw Error('lost response') }
  await b.call('referral/redeem', { code }, 503)
  fx.DB.batch = original
  fx.restart()
  assert.equal(await b.balance(), 1000000 + reward)
  assert.equal(await a.balance(), 1000000 + reward)
  await b.call('referral/redeem', { code }, 400)
})

test('all league routes require authenticated web or allowed mini-app sessions', async t => {
  const fx = createFixture(t)
  for (const origin of aitOrigins) {
    const a = await member(fx)
    for (const route of leagueRoutes) {
      const [method, url] = route.split(' ')
      const path = url.slice(5)
      const data = method === 'POST' ? { side: 'long' } : undefined
      const headers = { origin, authorization: 'Bearer ' + a.sessionToken }
      assert.equal((await fx.sendApi(path, method, a.cookie, data, { origin })).status, 401)
      assert.equal((await fx.sendApi(path, method, '', data, { ...headers, origin: origin + '.invalid' })).status, 403)
      const res = await fx.sendApi(path, method, '', data, headers)
      assert.equal(res.headers.get('access-control-allow-origin'), origin)
      assert.equal(res.status, ['duel/join','referral/redeem'].includes(path) ? 400 : 200, path)
    }
  }
})

test('top 20 does not hide the viewer below the cutoff or leak private identifiers', async t => {
  const fx = createFixture(t)
  const a = await member(fx)
  for (let i = 0; i < 21; i++) {
    const peer = await member(fx)
    fx.sql.prepare('UPDATE wallets SET cash=cash+? WHERE user_id=?').run(i + 1, peer.internalId)
  }
  const board = await a.call('rankings?scope=all&period=all&metric=profit')
  assert.equal(board.rankings.length, 20)
  assert.equal(board.me.rank, 22)
  assert.equal(board.participants, 22)
  assert.equal(board.rankings[0].profit, 21)
  assert.equal(JSON.stringify(board).includes(a.internalId), false)
})

test('daily snapshots reset independently of month, ties pay nothing and waiting codes expire', async t => {
  const fx = createFixture(t)
  const a = await member(fx), b = await member(fx)
  const { code } = await a.call('duel/create', {})
  const prediction = await a.call('prediction/vote', { side: 'short' })
  const bonus = await a.call('referral/redeem', { code: (await b.call('referral/me')).code })
  fx.advanceTime(prediction.remainingMs)
  await fx.hub.alarm()
  const result = await a.call('prediction/today')
  assert.equal(result.previous.direction, 'flat')
  assert.equal(result.previous.bonus, 0)
  assert.equal((await a.call('rankings?period=today')).me.profit, 0)
  assert.equal((await a.call('rankings?period=month')).me.profit, bonus.reward)
  assert.equal(fx.getAlarm(), (await a.call('duel/mine')).endsAt)
  fx.advanceTime(86400000)
  await b.call('duel/join', { code }, 400)
  assert.equal((await a.call('duel/mine')).status, 'finished')
})

test('three independent KST rounds pay nine places once on a shared Monday month boundary', async t => {
  const fx = createFixture(t)
  const close = Date.parse('2024-01-01T00:00:00+09:00')
  fx.advanceTime(close - 60000 - fx.getNow())
  const users = []
  const prizes = {
    daily: [1000000, 500000, 300000],
    weekly: [5000000, 2500000, 1000000],
    monthly: [20000000, 10000000, 5000000]
  }
  for (let i = 0; i < 4; i++) {
    const u = await member(fx)
    users.push(u)
    for (const tier of Object.keys(prizes)) {
      const joined = await u.call('contest/join', { tier })
      assert.equal(joined.tier, tier)
      assert.equal(joined.endsAt, close)
      assert.deepEqual(joined.rewards, prizes[tier])
      await u.call('contest/join', { tier }, 400)
    }
    fx.sql.prepare('UPDATE wallets SET cash=cash+? WHERE user_id=?').run(400 - i, u.internalId)
  }
  fx.restart()
  for (const tier of Object.keys(prizes)) {
    const current = await users[0].call('contest/current?tier=' + tier)
    assert.equal(current.tier, tier)
    assert.deepEqual(current.tiers.map(x => x.participants), [4, 4, 4])
    const board = await users[0].call('rankings?scope=contest&period=' + tier + '&metric=return')
    assert.equal(board.endsAt, close)
    assert.deepEqual(board.rankings.map(r => r.publicId), users.map(u => u.publicId))
  }
  fx.advanceTime(60000)
  await fx.hub.alarm()
  fx.restart()
  for (const [i, u] of users.entries()) {
    const { tiers } = await u.call('contest/current')
    for (const track of tiers) {
      assert.equal(track.joined, false)
      assert.equal(track.previousRank, i < 3 ? i + 1 : null)
    }
    assert.equal(await u.balance(), 1000400 - i + [26000000, 13000000, 6300000, 0][i])
  }
  const ledger = fx.sql.prepare("SELECT id, amount_delta FROM ledger_entries WHERE id LIKE 'league:contest:%'").all()
  assert.equal(ledger.length, 9)
  for (const { id, amount_delta } of ledger) {
    const [, , tier, at, rank] = id.split(':')
    assert.equal(Number(at), close)
    assert.equal(amount_delta, prizes[tier][rank - 1])
  }
})

test('each track keeps its own entry equity and resets only on its KST boundary', async t => {
  const fx = createFixture(t)
  const a = await member(fx)
  await a.call('contest/join', { tier: 'other' }, 400)
  await a.call('contest/current?tier=other', undefined, 400)
  await a.call('rankings?scope=contest&period=other', undefined, 400)
  for (const tier of ['monthly', 'weekly', 'daily']) {
    await a.call('contest/join', { tier })
    fx.sql.prepare('UPDATE wallets SET cash=cash+100 WHERE user_id=?').run(a.internalId)
  }
  const { tiers } = await a.call('contest/current')
  assert.deepEqual(tiers.map(x => x.stats.profit), [100, 200, 300])
  assert.deepEqual(tiers.map(x => x.endsAt), ['2023-11-16','2023-11-20','2023-12-01']
    .map(day => Date.parse(day + 'T00:00:00+09:00')))
  for (const [i, track] of tiers.entries()) {
    fx.advanceTime(track.endsAt - fx.getNow())
    await fx.hub.alarm()
    fx.restart()
    const current = await a.call('contest/current')
    assert.deepEqual(current.tiers.map(x => x.joined), tiers.map((_, j) => j > i))
    assert.equal(await a.balance(), 1000300 + [1000000, 6000000, 26000000][i])
  }
})
