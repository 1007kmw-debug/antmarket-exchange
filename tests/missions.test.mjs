import assert from 'node:assert/strict'
import test from 'node:test'
import { DatabaseSync } from 'node:sqlite'
import { readFileSync } from 'node:fs'
import { COIN_BY_ID } from '../src/coins.ts'
import { parsePortfolioUpdate } from '../src/marketSync.ts'
import { formatPortfolioFeedback } from '../src/tradingAdapter.ts'
import { createFixture } from './hubFixture.mjs'
import { claimReward } from '../worker/missions.ts'
import worker from '../worker/index.ts'
import { ApiError, claimServerMission } from '../src/api.ts'

const base = COIN_BY_ID.mon.basePrice
const fixture = t => createFixture(t, { random: () => 0.5 })
const mission = (state, id) => state.missions.find(m => m.id === id)

async function trader(fx, coinId = 'mon') {
  const user = await fx.createGuest()
  async function call(path, method, body, status = 200) {
    const res = await fx.sendApi(path, method, user.cookie, body)
    const result = await res.json()
    assert.equal(res.status, status, JSON.stringify(result))
    return result
  }
  return {
    ...user, list: () => call('missions','GET'), wallet: () => call('portfolio','GET'),
    claim: (id, status, data) => call('missions/' + id + '/claim','POST',data,status),
    open: (opts, status) => call('orders/open','POST',
      { coinId, side:'long', leverage:1, marginBeans:100000, ...opts },status),
    limits: (opts, status) => call('positions/' + coinId + '/tpsl','PATCH',opts,status),
    close: (mode = 'all', idempotencyKey) => call('orders/close','POST',{ coinId,mode,idempotencyKey })
  }
}

test('client claim URLs preserve all mission IDs through the Worker and MarketHub with a zero-byte POST', async t => {
  const fx = fixture(t)
  const a = await trader(fx)
  const { dayKey, missions } = await a.list()
  const complete = fx.sql.prepare(`INSERT INTO user_daily_missions
    (user_id,day_key,mission_id,progress,target,completed_at,reward_beans,updated_at)
    VALUES(?,?,?,?,?,?,?,?)`)
  for (const m of missions) {
    complete.run(a.internalId, dayKey, m.id, m.target, m.target, fx.getNow(), m.rewardBeans, fx.getNow())
  }
  const env = {
    DB: fx.DB,
    MARKET_HUB: {
      idFromName: name => name,
      get: () => ({ fetch: (url, init) => fx.hub.fetch(new Request(url, init)) })
    }
  }
  t.mock.method(globalThis, 'fetch', (path, init) => {
    // workerd exposes a zero-length POST as a readable stream even without a client body.
    const request = new Request(new URL(path, 'https://localhost'), { ...init, body: init.body ?? '' })
    request.headers.set('cookie', a.cookie)
    return worker.fetch(request, env)
  })
  const ids = ['sl_set', 'scale_in', 'win_streak_3', 'delist_survive']
  for (const id of ids) {
    const result = await claimServerMission(id)
    assert.equal(result.missionId, id)
    assert.equal(result.alreadyClaimed, false)
  }
  await assert.rejects(claimServerMission('sl_unknown'), err =>
    err instanceof ApiError && err.status === 400 && err.message === '미션을 확인해 주세요.')
  assert.deepEqual(fetch.mock.calls.map(({ arguments: [path, init] }) => [init.method, path]),
    [...ids, 'sl_unknown'].map(id => ['POST', '/api/missions/' + id + '/claim']))
  assert.equal((await a.list()).claimedCount, 4)
})

test('0004 preserves rowids, all ledger values, keys, foreign key and seed trigger', t => {
  const db = new DatabaseSync(':memory:')
  t.after(() => db.close())
  const migrate = name => db.exec(readFileSync(new URL('../migrations/' + name + '.sql', import.meta.url),'utf8'))
  for (const name of ['0001_init','0002_core_tables','0003_trading_ledger']) migrate(name)
  const seed = id => db.exec(`INSERT INTO users(id,public_id,created_at,updated_at) VALUES('${id}','${id}','2026-01-01','2026-01-01');
    INSERT INTO wallets(user_id,updated_at) VALUES('${id}','2026-01-01');`)
  seed('a')
  db.exec(`INSERT INTO ledger_entries(rowid,id,user_id,type,coin_id,season,amount_delta,balance_after,
    meta_json,idempotency_key,created_at) VALUES(77,'x','a','open','mon',1,-10000,990000,'{}','a:x',123)`)
  const rows = () => db.prepare('SELECT rowid,* FROM ledger_entries ORDER BY rowid').all()
  const before = rows()
  const schema = () => ['index_list(ledger_entries)','index_info(ledger_user)','foreign_key_list(ledger_entries)']
    .map(q => db.prepare('PRAGMA ' + q).all())
  const constraints = schema()
  migrate('0004_daily_missions')
  assert.deepEqual(rows(), before)
  assert.deepEqual(schema(), constraints)
  assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), [])
  seed('b')
  assert.equal(rows().at(-1).id,'seed:b')
  assert.throws(() => db.exec("UPDATE ledger_entries SET type='invalid'"),/CHECK/)
  assert.throws(() => db.exec("UPDATE ledger_entries SET idempotency_key='a:x'"),/UNIQUE/)
})

test('sessions and mission whitelist required, SL and scale-in track committed qualifying writes only', async t => {
  const fx = fixture(t)
  for (const [path, method] of [['missions','GET'],['missions/sl_set/claim','POST']]) {
    assert.equal((await fx.sendApi(path,method)).status,401)
  }
  const a = await trader(fx)
  await a.claim('constructor',400)
  await a.claim('sl_set',400,{ completed:true, rewardBeans:1e9 })
  const first = await a.list()
  assert.deepEqual(first.missions.map(m => [m.id,m.target,m.rewardBeans]),[
    ['sl_set',1,150000],['scale_in',1,200000],['win_streak_3',3,400000],['delist_survive',1,250000]
  ])
  await a.open({ marginBeans:10000 })
  await a.limits({ slPrice:base },400)
  await a.open({ marginBeans:1 })
  assert.equal((await a.list()).completedCount,0)
  await a.limits({ slPrice:base * 0.9 })
  await a.limits({ slPrice:null })
  assert.equal(mission(await a.list(),'sl_set').completed,true)
  fx.sql.exec("CREATE TRIGGER fail BEFORE INSERT ON ledger_entries BEGIN SELECT RAISE(ABORT,'fail'); END")
  await a.open({ marginBeans:10000 },503)
  fx.sql.exec('DROP TRIGGER fail')
  assert.equal(mission(await a.list(),'scale_in').progress,0)
  await a.open({ marginBeans:10000 })
  assert.equal((await a.list()).completedCount,2)
  const b = await trader(fx)
  await b.open({ marginBeans:10000 })
  await b.close('half')
  await b.limits({ slPrice:base * 0.9 })
  assert.equal((await b.list()).completedCount,0)
})

test('KST day boundary hides yesterday, rejects stale claims and never replays progress', async t => {
  const fx = fixture(t), a = await trader(fx)
  const first = await a.list()
  assert.equal(first.dayKey,'2023-11-15')
  assert.equal(first.resetAt, Date.parse('2023-11-15T15:00:00Z'))
  fx.advanceTime(first.resetAt - fx.getNow() - 1)
  await a.open({ slPrice:base * 0.9 })
  const add = { marginBeans:10000, idempotencyKey:'retry' }
  await a.open(add)
  await a.claim('scale_in')
  fx.hub.market.rooms.mon.mult = 1.05
  await a.close()
  assert.equal((await a.list()).winStreak,1)
  fx.advanceTime(1)
  const day = await a.list()
  assert.equal(day.dayKey,'2023-11-16')
  assert.equal(day.winStreak,0)
  assert.ok(day.missions.every(m => !m.completed && !m.claimed && !m.progress && m.claimedAt === null))
  await a.claim('sl_set',400,{ dayKey:first.dayKey })
  await a.open(add)
  assert.equal((await a.list()).completedCount,0)
  await a.open()
  await a.open({ marginBeans:10000 })
  assert.equal((await a.claim('scale_in')).alreadyClaimed,false)
})

test('only final cumulative PnL counts once, neutral holds, loss resets but completion survives', async t => {
  const fx = fixture(t), a = await trader(fx)
  const room = fx.hub.market.rooms.mon
  await a.open()
  room.mult = 1.1
  for (let i = 0; i < 3; i++) await a.close('half')
  assert.equal((await a.list()).winStreak,0)
  room.mult = 0.99
  assert.ok((await a.close('all','final')).receipt.realizedPnl < 0)
  await a.close('all','final')
  assert.equal((await a.list()).winStreak,1)
  await a.open()
  await a.close()
  assert.equal((await a.list()).winStreak,1)
  const round = async move => {
    room.mult = 1
    await a.open()
    room.mult = move
    await a.close()
  }
  await round(0.98)
  assert.equal((await a.list()).winStreak,0)
  for (let i = 0; i < 3; i++) await round(1.02)
  assert.equal((await a.list()).winStreak,3)
  await round(0.98)
  await round(0.98)
  const state = await a.list()
  assert.equal(state.winStreak,0)
  assert.equal(mission(state,'win_streak_3').progress,3)
  assert.equal((await a.claim('win_streak_3')).rewardBeans,400000)
})

test('halt awards shield, positive frozen short, prior net winners only in same season', async t => {
  const fx = fixture(t)
  const users = []
  for (let i = 0; i < 6; i++) users.push(await trader(fx, 'latebus'))
  const [shield, short, loser, winner, negative, stale] = users
  await shield.open({ slPrice:COIN_BY_ID.latebus.basePrice * 0.8 })
  await short.open({ side:'short' })
  await loser.open()
  const room = fx.hub.market.rooms.latebus
  for (const a of [winner, negative, stale]) {
    room.mult = 1
    await a.open()
    room.mult = 1.1
    await a.close()
  }
  fx.sql.prepare("UPDATE user_positions SET season=99 WHERE user_id=?").run(stale.internalId)
  room.mult = 1
  await negative.open()
  room.mult = 0.8
  await negative.close()
  assert.equal((await winner.list()).completedCount,0)
  room.mult = 0.98
  room.rugAtSec = 0
  await fx.hub.alarm()
  for (const a of users) {
    const state = await a.list()
    assert.equal(mission(state,'delist_survive').completed,[shield,short,winner].includes(a))
  }
  assert.equal((await short.list()).winStreak,1)
  assert.equal((await winner.claim('delist_survive')).rewardBeans,250000)
})

test('pre-exit-only halt retries after DB failure without changing the original KST day', async t => {
  const fx = fixture(t), a = await trader(fx, 'latebus')
  await fx.connectWs(a)
  const day = await a.list()
  await a.open()
  fx.hub.market.rooms.latebus.mult = 1.1
  await a.close()
  fx.hub.market.rooms.latebus.rugAtSec = 0
  fx.sql.exec(`CREATE TRIGGER fail BEFORE INSERT ON user_daily_missions
    WHEN NEW.mission_id='delist_survive' BEGIN SELECT RAISE(ABORT,'retry'); END`)
  await assert.rejects(fx.hub.alarm(),/retry/)
  fx.sql.exec('DROP TRIGGER fail')
  fx.advanceTime(day.resetAt - fx.getNow())
  fx.restart()
  assert.equal((await a.list()).completedCount,0)
  assert.equal(fx.sql.prepare("SELECT day_key FROM user_daily_missions WHERE mission_id='delist_survive'").get().day_key,day.dayKey)
})

test('one atomic payment across concurrent claims, retries, restart and private portfolio updates', async t => {
  const fx = fixture(t), a = await trader(fx), b = await trader(fx)
  const mine = await fx.connectWs(a), other = await fx.connectWs(b)
  await a.open({ slPrice:base * 0.95 })
  await b.claim('sl_set',400,{ user_id:a.internalId })
  const before = await a.wallet()
  mine.drain()
  other.drain()
  const snapshot = () => structuredClone([fx.hub.dynamics.snapshot, fx.hub.market.rooms.mon.sellPressure,
    fx.hub.market.rooms.mon.feed])
  const market = snapshot()
  const responses = await Promise.all([a.claim('sl_set'),a.claim('sl_set',200,{ rewardBeans:1e9 })])
  const paid = responses.find(r => !r.alreadyClaimed)
  assert.equal(responses.filter(r => r.alreadyClaimed).length,1)
  assert.equal(paid.wallet.cashBeans, before.wallet.cashBeans + 150000)
  assert.equal(paid.wallet.version, before.wallet.version + 1)
  assert.deepEqual(market,snapshot())
  assert.equal(other.sent.length,0)
  assert.equal(mine.sent.length,1)
  const update = parsePortfolioUpdate(mine.sent[0])
  assert.equal(update.reason,'mission_reward')
  assert.equal(update.receipt,undefined)
  assert.equal(formatPortfolioFeedback(update, () => '').audio,'none')
  assert.deepEqual(update.wallet,paid.wallet)
  assert.deepEqual(update.positions,before.positions)
  assert.equal((await a.list()).claimedCount,1)
  assert.deepEqual((await a.wallet()).recentTrades,before.recentTrades)
  await a.open({ marginBeans:1 })
  fx.restart()
  const retry = await a.claim('sl_set')
  assert.equal(retry.alreadyClaimed,true)
  assert.equal(retry.claimedAt,paid.claimedAt)
  assert.equal(retry.wallet.cashBeans,paid.wallet.cashBeans - 1)
  assert.equal(fx.sql.prepare("SELECT count(*) n FROM ledger_entries WHERE type='mission_reward'").get().n,1)
  await b.open({ slPrice:base * 0.95 })
  assert.equal((await b.claim('sl_set')).alreadyClaimed,false)
  assert.equal(fx.sql.prepare("SELECT count(*) n FROM ledger_entries WHERE type='mission_reward'").get().n,2)
})

test('D1 nonce protects two concurrent reads even without the DO queue', async t => {
  const fx = fixture(t), a = await trader(fx)
  await a.open({ slPrice:base * 0.95 })
  const pay = () => claimReward(fx.DB, a.internalId, 'sl_set', fx.getNow())
  const results = await Promise.all([pay(),pay()])
  assert.deepEqual(results.map(r => r.alreadyClaimed).sort(), [false,true])
  assert.ok(results.every(r => r.cashBeans === 1050000 && r.version === 3))
  assert.equal(fx.sql.prepare("SELECT count(*) n FROM ledger_entries WHERE type='mission_reward'").get().n,1)
})

test('automatic TP and liquidation settle streaks once across restart', async t => {
  const fx = fixture(t), a = await trader(fx)
  await a.open({ tpPrice:base * 1.05 })
  fx.hub.market.rooms.mon.mult = 1.1
  await fx.hub.alarm()
  fx.restart()
  assert.equal((await a.list()).winStreak,1)
  await a.open({ leverage:20 })
  fx.hub.market.rooms.mon.mult = 0.9
  await fx.hub.alarm()
  assert.equal((await a.list()).winStreak,0)
})

test('failed reward ledger write rolls back wallet and claim, retry credits once', async t => {
  const fx = fixture(t), a = await trader(fx)
  await a.open({ slPrice:base * 0.95 })
  const original = await a.wallet()
  const socket = await fx.connectWs(a)
  socket.drain()
  fx.sql.exec(`CREATE TRIGGER fail BEFORE INSERT ON ledger_entries
    WHEN NEW.type='mission_reward' BEGIN SELECT RAISE(ABORT,'fail'); END`)
  await a.claim('sl_set',503)
  assert.equal(socket.sent.length,0)
  fx.sql.exec('DROP TRIGGER fail')
  fx.restart()
  assert.deepEqual(await a.wallet(), original)
  assert.equal((await a.list()).claimedCount,0)
  assert.equal((await a.claim('sl_set')).alreadyClaimed,false)
  assert.equal((await a.claim('sl_set')).alreadyClaimed,true)
})

test('each ultra asset pays delist_survive once after an actual shield settlement', async t => {
  const fx = fixture(t)
  for (const id of ['latebus', 'teamdue', 'fiveleft', 'alarmx']) {
    const a = await trader(fx, id)
    await fx.connectWs(a)
    await a.open({ slPrice: COIN_BY_ID[id].basePrice * 0.8 })
    const room = fx.hub.market.rooms[id]
    room.rugAtSec = 0
    await fx.hub.alarm()
    assert.equal(room.status, 'delisted')
    assert.equal(mission(await a.list(),'delist_survive').completed, true)
    const paid = await a.claim('delist_survive')
    assert.equal(paid.rewardBeans, 250000)
    assert.equal(paid.alreadyClaimed, false)
    assert.equal((await a.claim('delist_survive')).alreadyClaimed, true)
    room.relistAt = fx.hub.market.nowSec
    await fx.hub.alarm()
  }
})
