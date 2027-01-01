import test from 'node:test'
import assert from 'node:assert/strict'
import { createFixture } from './hubFixture.mjs'
import { aitOrigins } from '../src/aitConfig.ts'
import { leagueRoutes } from '../worker/league.ts'

const order = { coinId: 'mon', side: 'long', leverage: 1, marginBeans: 100000 }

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
  assert.equal(joined.joinReward, 3000000)
  assert.equal(joined.stats.startAsset, 4010000)
  assert.equal(joined.stats.profit, 0)
  assert.equal(joined.stats.returnRate, 0)
  await a.call('contest/join', {}, 400)
  fx.hub.market.rooms.mon.mult = 1.2
  const rank = await b.call('rankings?scope=contest&period=month&metric=profit')
  assert.equal(rank.participants, 1)
  assert.equal(rank.me, null)
  assert.equal(rank.rankings[0].value, 10000)
  assert.equal(rank.rankings[0].returnRate, 10000 / 4010000 * 100)
  assert.equal((await a.call('rankings?scope=all&period=all&metric=asset')).me.rank, 1)
  await a.call('rankings?scope=no', undefined, 400)
  fx.advanceTime(joined.endsAt - fx.getNow())
  assert.equal((await a.call('contest/current')).participants, 0)
  fx.restart()
  assert.equal(await a.balance(), 900000 + 3000000 + joined.reward)
  assert.equal((await a.call('contest/current')).champion, true)
})

test('prediction serializes votes, rolls at KST 09:00 and pays streak once across restarts', async t => {
  const fx = createFixture(t)
  const a = await member(fx), b = await member(fx)
  let today = await a.call('prediction/today')
  assert.equal(new Date(today.endsAt).getUTCHours(), 0)
  assert.equal(new Date(today.endsAt).getUTCMinutes(), 0)
  assert.equal(today.day, '2023-11-14')
  assert.equal(today.endsAt, Date.parse('2023-11-15T09:00:00+09:00'))
  assert.equal(today.remainingMs, today.endsAt - fx.getNow())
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
    assert.equal(await a.balance(), streak === 1 ? 1300000 : 1700000)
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
  await a.call('orders/open', order)
  for (let i = 0; i < 21; i++) {
    const peer = await member(fx)
    const opened = await fx.sendApi('orders/open', 'POST', peer.cookie, order,
      { 'cf-connecting-ip': '192.0.2.' + (i + 1) })
    assert.equal(opened.status, 200)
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
  assert.equal(fx.getAlarm(), (await a.call('rankings?period=today')).endsAt)
  fx.advanceTime((await a.call('rankings?period=today')).remainingMs)
  await fx.hub.alarm()
  assert.equal(fx.getAlarm(), (await a.call('duel/mine')).endsAt)
  await a.call('orders/open', order)
  assert.equal((await a.call('rankings?period=today')).me.profit, 0)
  assert.equal((await a.call('rankings?period=month')).me.profit, bonus.reward)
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
    assert.equal(await u.balance(), 1000400 + 4300000 - i + [26000000, 13000000, 6300000, 0][i])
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
    assert.equal(await a.balance(), 1000300 + 4300000 + [1000000, 6000000, 26000000][i])
  }
})

test('all rankings use actual positions, including flat trades and positions carried over KST boundaries', async t => {
  const fx = createFixture(t)
  const idle = await member(fx), bonusOnly = await member(fx), closed = await member(fx), held = await member(fx)
  const board = (period, metric) => idle.call('rankings?scope=all&period=' + period + '&metric=' + metric)
  await bonusOnly.call('referral/redeem', { code: (await idle.call('referral/me')).code })
  await idle.call('contest/join', { tier: 'daily' })
  assert.equal((await board('all', 'profit')).participants, 0)
  assert.equal((await idle.call('rankings?scope=contest&period=daily')).me.rank, 1)
  await closed.call('orders/open', order)
  await closed.call('orders/close', { coinId: order.coinId, mode: 'all' })
  await held.call('orders/open', order)
  await held.call('orders/open', { ...order, coinId: 'mint' })
  for (const metric of ['return', 'profit', 'asset']) {
    const result = await board('today', metric)
    assert.equal(result.me, null)
    assert.equal(result.participants, 2)
    assert.deepEqual(result.rankings.map(row => row.publicId).sort(), [closed.publicId, held.publicId].sort())
    assert.ok(result.rankings.every(row => row.returnRate === 0))
  }
  assert.ok((await closed.call('rankings')).me)
  fx.advanceTime((await board('today', 'return')).remainingMs)
  assert.deepEqual((await board('today', 'asset')).rankings.map(r => r.publicId), [held.publicId])
  assert.equal((await board('month', 'profit')).participants, 2)
  fx.advanceTime((await board('month', 'profit')).remainingMs)
  fx.restart()
  assert.equal((await board('month', 'return')).participants, 1)
  assert.equal((await board('all', 'profit')).participants, 2)
})

test('prediction rankings include unscored votes and settled misses only in the voted period', async t => {
  const fx = createFixture(t)
  const voter = await member(fx), trader = await member(fx)
  await trader.call('orders/open', order)
  const board = period => trader.call('rankings?metric=prediction&period=' + period)
  assert.equal((await board('all')).participants, 0)
  const round = await voter.call('prediction/vote', { side: 'short' })
  const today = await board('today')
  assert.equal(today.me, null)
  assert.deepEqual(today.rankings.map(r => [r.publicId, r.prediction]), [[voter.publicId, 0]])
  fx.hub.market.rooms[round.coinId].mult *= 1.1
  fx.advanceTime(round.remainingMs)
  assert.equal((await board('today')).participants, 0)
  assert.equal((await board('month')).participants, 1)
  fx.advanceTime((await board('month')).remainingMs)
  fx.restart()
  assert.equal((await board('month')).participants, 0)
  assert.equal((await board('all')).rankings[0].prediction, 0)
})

test('admin reset stays hidden for absent, blank or mismatched credentials before reaching the hub', async t => {
  const key = crypto.randomUUID()
  for (const adminKey of [undefined, '', '   ', crypto.randomUUID()]) {
    const fx = createFixture(t, { adminKey })
    const a = await member(fx)
    await a.call('contest/join', { tier: 'weekly' })
    const before = await fx.checkpoint('league-v1')
    const headers = { 'X-Admin-Reset-Key': key, origin: 'https://invalid.example' }
    assert.equal((await fx.sendApi('admin/reset-league', 'POST', a.cookie, {}, headers)).status, 404)
    assert.equal((await fx.hub.fetch(new Request('https://market-hub/api/admin/reset-league', {
      method: 'POST', headers
    }))).status, 404)
    assert.deepEqual(await fx.checkpoint('league-v1'), before)
    assert.equal(await fx.checkpoint('league-reset-v1'), undefined)
  }
})

test('authorized reset only clears league state once, with no settlement or market replay', async t => {
  const adminKey = crypto.randomUUID()
  const fx = createFixture(t, { adminKey })
  const a = await member(fx), b = await member(fx)
  await a.call('orders/open', order)
  const { code } = await a.call('referral/me')
  await b.call('referral/redeem', { code })
  const duel = await a.call('duel/create', {})
  await b.call('duel/join', { code: duel.code })
  for (const tier of ['daily', 'weekly', 'monthly']) await a.call('contest/join', { tier })
  const vote = await a.call('prediction/vote', { side: 'long' })
  fx.advanceTime(vote.remainingMs)
  const headers = { 'X-Admin-Reset-Key': adminKey }
  const reset = () => fx.sendApi('admin/reset-league', 'POST', '', undefined, headers)
  const market = structuredClone(fx.hub.market)
  const trading = await fx.checkpoint('trading-v1')
  const alarm = fx.getAlarm()
  const rng = fx.randomCalls()
  const db = () => fx.sql.prepare('SELECT total_changes() AS n').get().n
  const writes = db()
  assert.equal((await fx.sendApi('admin/reset-league', 'GET', '', undefined, headers)).status, 404)
  assert.equal((await fx.sendApi('admin/reset-league', 'POST', a.cookie)).status, 404)
  assert.deepEqual((await Promise.all([reset(), reset()])).map(r => r.status).sort(), [200, 409])
  assert.equal(await fx.checkpoint('league-v1'), undefined)
  assert.equal(await fx.checkpoint('league-reset-v1'), true)
  assert.deepEqual(await fx.checkpoint('trading-v1'), trading)
  assert.deepEqual(fx.hub.market, market)
  assert.equal(fx.getAlarm(), alarm)
  assert.equal(fx.randomCalls(), rng)
  assert.equal(db(), writes)
  assert.equal((await a.call('duel/mine')).status, 'none')
  assert.ok((await a.call('contest/current')).tiers.every(x => !x.joined && x.participants === 0))
  const next = await a.call('prediction/today')
  assert.equal(next.participants, 0)
  assert.equal(next.previous, null)
  assert.equal((await b.call('referral/me')).redeemed, false)
  await b.call('referral/redeem', { code }, 400)
  assert.equal((await a.call('portfolio')).positions.length, 1)
  await a.call('contest/join', { tier: 'weekly' })
  fx.restart()
  const after = await fx.checkpoint('league-v1')
  assert.equal((await reset()).status, 409)
  assert.deepEqual(await fx.checkpoint('league-v1'), after)
  assert.equal((await a.call('contest/current?tier=weekly')).joined, true)
})

test('referral pays 1,000,000 to both sides and caps inviter rewards at 20 invites', async t => {
  const fx = createFixture(t)
  const inviter = await member(fx)
  const ref = await inviter.call('referral/me')
  assert.equal(ref.reward, 1000000)
  assert.equal(ref.inviteCap, 20)
  assert.equal(ref.inviteCount, 0)

  for (let i = 1; i <= 21; i++) {
    const ipHeader = { 'cf-connecting-ip': `198.51.100.${i}` }
    const guestRes = await fx.sendApi('session/guest', 'POST', '', {}, ipHeader)
    assert.equal(guestRes.status, 200)
    const cookie = guestRes.headers.get('set-cookie').split(';')[0]
    const redeemRes = await fx.sendApi('referral/redeem', 'POST', cookie, { code: ref.code }, ipHeader)
    assert.equal(redeemRes.status, 200)
    const portfolioRes = await fx.sendApi('portfolio', 'GET', cookie, undefined, ipHeader)
    assert.equal((await portfolioRes.json()).wallet.cashBeans, 2000000)
  }

  const finalRef = await inviter.call('referral/me')
  assert.equal(finalRef.inviteCount, 20)
  assert.equal(await inviter.balance(), 1000000 + 20 * 1000000)
})

test('contest join grants instant bonuses with 0.00% start and preserves other track returns', async t => {
  const fx = createFixture(t)
  const a = await member(fx)
  const monthly = await a.call('contest/join', { tier: 'monthly' })
  assert.equal(monthly.joinReward, 3000000)
  assert.equal(monthly.stats.startAsset, 4000000)
  assert.equal(monthly.stats.profit, 0)
  assert.equal(monthly.stats.returnRate, 0)
  assert.equal(await a.balance(), 4000000)

  fx.sql.prepare('UPDATE wallets SET cash=cash+400000 WHERE user_id=?').run(a.internalId)

  const weekly = await a.call('contest/join', { tier: 'weekly' })
  assert.equal(weekly.joinReward, 1000000)
  assert.equal(weekly.stats.profit, 0)
  assert.equal(weekly.stats.returnRate, 0)
  assert.equal(await a.balance(), 5400000)

  const daily = await a.call('contest/join', { tier: 'daily' })
  assert.equal(daily.joinReward, 300000)
  assert.equal(daily.stats.profit, 0)
  assert.equal(daily.stats.returnRate, 0)
  assert.equal(await a.balance(), 5700000)

  const check = await a.call('contest/current')
  const byTier = Object.fromEntries(check.tiers.map(x => [x.tier, x]))
  assert.equal(byTier.monthly.stats.profit, 400000)
  assert.equal(byTier.monthly.stats.returnRate, 10)
  assert.equal(byTier.weekly.stats.profit, 0)
  assert.equal(byTier.weekly.stats.returnRate, 0)
  assert.equal(byTier.daily.stats.profit, 0)
  assert.equal(byTier.daily.stats.returnRate, 0)

  fx.restart()
  await a.call('contest/join', { tier: 'daily' }, 400)
  assert.equal(await a.balance(), 5700000)

  fx.advanceTime(daily.endsAt - fx.getNow())
  await fx.hub.alarm()
  const nextDaily = await a.call('contest/join', { tier: 'daily' })
  assert.equal(nextDaily.stats.profit, 0)
  assert.equal(nextDaily.stats.returnRate, 0)
  assert.equal(await a.balance(), 5700000 + 1000000 + 300000)
})

test('prediction rewards scale from 300,000 up to a 1,000,000 streak cap', async t => {
  const fx = createFixture(t)
  const a = await member(fx)
  const expected = [300000, 400000, 500000, 600000, 700000, 800000, 900000, 1000000, 1000000]
  let total = 1000000

  for (const reward of expected) {
    const today = await a.call('prediction/today')
    assert.equal(today.reward, reward)
    await a.call('prediction/vote', { side: 'long', day: today.day })
    fx.hub.market.rooms[today.coinId].mult *= 1.05
    fx.advanceTime(today.endsAt - fx.getNow())
    await fx.hub.alarm()
    total += reward
    assert.equal(await a.balance(), total)
  }

  assert.equal((await a.call('prediction/today')).reward, 1000000)
})

test('prediction stays open across KST midnight and settles at KST 09:00 (UTC 00:00)', async t => {
  const fx = createFixture(t)
  fx.advanceTime(Date.parse('2027-01-02T23:55:00+09:00') - fx.getNow())
  const a = await member(fx)
  const initial = await a.call('prediction/today')
  assert.equal(initial.day, '2027-01-02')
  assert.equal(initial.endsAt, Date.parse('2027-01-03T09:00:00+09:00'))
  assert.equal(new Date(initial.endsAt).getUTCHours(), 0)
  await a.call('prediction/vote', { side: 'long', day: initial.day })

  // Advance 10m across KST midnight to 2027-01-03T00:05:00+09:00: round stays open.
  fx.advanceTime(10 * 60_000)
  await fx.hub.alarm()
  const afterMidnight = await a.call('prediction/today')
  assert.equal(afterMidnight.day, '2027-01-02')
  assert.equal(afterMidnight.choice, 'long')
  assert.equal(afterMidnight.previous, null)

  // Move coin up and advance to 2027-01-03T09:00:00+09:00 (UTC 00:00): round settles.
  fx.hub.market.rooms[initial.coinId].mult *= 1.05
  fx.advanceTime(Date.parse('2027-01-03T09:00:00+09:00') - fx.getNow())
  await fx.hub.alarm()
  const next = await a.call('prediction/today')
  assert.equal(next.day, '2027-01-03')
  assert.equal(next.choice, null)
  assert.equal(new Date(next.endsAt).getUTCHours(), 0)
  assert.equal(next.previous.day, '2027-01-02')
  assert.equal(next.previous.bonus, 300000)
  assert.equal(await a.balance(), 1300000)
})
