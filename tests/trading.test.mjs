import test from 'node:test'
import assert from 'node:assert/strict'
import { createFixture } from './hubFixture.mjs'
import { INITIAL_SEED } from '../src/engine.ts'
import { COIN_BY_ID } from '../src/coins.ts'
import { calcLeveragedPnl } from '../src/leverage.ts'

const base = COIN_BY_ID.mon.basePrice
const order = { coinId: 'mon', side: 'long', leverage: 5, marginBeans: 100000 }

test('portfolio repairs a missing wallet once and migration preserves existing balances', async t => {
  const fx = createFixture(t)
  const a = await trader(fx)
  fx.sql.exec('DELETE FROM wallet_stats; DELETE FROM ledger_entries; DELETE FROM wallets;')
  const first = await a.portfolio()
  assert.equal(first.wallet.cashBeans, INITIAL_SEED)
  await a.open()
  const { readFileSync } = await import('node:fs')
  fx.sql.exec(readFileSync(new URL('../migrations/0003_trading_ledger.sql', import.meta.url), 'utf8'))
  assert.equal(fx.sql.prepare('SELECT cash_beans FROM user_wallets').get().cash_beans, 900000)
  assert.equal(fx.sql.prepare("SELECT count(*) n FROM ledger_entries WHERE type='seed'").get().n, 1)
})

async function trader(fx) {
  const user = await fx.createGuest()
  async function call(path, data, status = 200) {
    const method = path.includes('tpsl') ? 'PATCH' : data ? 'POST' : 'GET'
    const res = await fx.sendApi(path, method, user.cookie, data)
    const result = await res.json()
    assert.equal(res.status, status, JSON.stringify(result))
    return result
  }
  return {
    ...user, call,
    open: (data = {}, status) => call('orders/open', { ...order, ...data }, status),
    close: (mode, key) => call('orders/close', { coinId: 'mon', mode, idempotencyKey: key }),
    limits: (data, status) => call('positions/mon/tpsl', data, status),
    portfolio: () => call('portfolio')
  }
}

async function tick(fx) {
  fx.advanceTime(2000)
  await fx.hub.alarm()
}

test('session ownership, initial wallet, validation, concurrent retries and cold start', async t => {
  const fx = createFixture(t)
  assert.equal((await fx.sendApi('portfolio')).status, 401)
  const a = await trader(fx)
  assert.equal((await a.portfolio()).wallet.cashBeans, INITIAL_SEED)
  assert.equal(fx.sql.prepare("SELECT count(*) n FROM ledger_entries WHERE type='seed'").get().n, 1)
  for (const data of [{ marginBeans: 9999 }, { marginBeans: 1000001 }, { leverage: 2 },
    { coinId: 'constructor' }, { side: 'both' }, { season: 5 }, { tpPrice: base }]) await a.open(data, 400)
  const submit = () => a.open({ idempotencyKey: 'abc' })
  const [one,two] = await Promise.all([submit(), submit()])
  assert.deepEqual(one, two)
  assert.equal(one.wallet.cashBeans, 900000)
  await a.open({ side: 'short' }, 400)
  await a.open({ leverage: 3 }, 400)
  fx.hub.market.rooms.mon.mult = 0.95
  const add = await a.open()
  assert.equal(add.positions[0].entryPrice, 1000000 / (500000/base + 500000/(base*0.95)))
  assert.equal(add.wallet.cashBeans, 800000)
  await tick(fx)
  const price = fx.hub.market.rooms.mon.mult
  fx.restart()
  assert.deepEqual((await a.portfolio()).positions, add.positions)
  assert.equal(fx.hub.market.rooms.mon.mult, price)
  assert.deepEqual(await submit(), one)
  const half = await a.close('half','h')
  assert.equal(half.positions[0].marginBeans, 100000)
  assert.deepEqual(await a.close('half','h'), half)
  const end = await a.close('all','c')
  assert.deepEqual(await a.close('all','c'), end)
  assert.equal(end.positions.length, 0)
  assert.equal(end.wallet.winCount + end.wallet.lossCount, 2)
  assert.equal(end.wallet.cashBeans, INITIAL_SEED + end.wallet.realizedPnl)
  assert.equal((await a.portfolio()).recentTrades.length, 4)
})

test('short pool counts stake exactly once in snapshots and every tick, with private messages', async t => {
  const fx = createFixture(t)
  const a = await trader(fx), b = await trader(fx)
  const sender = await fx.connectWs(a)
  const observer = await fx.connectWs(b)
  assert.deepEqual(sender.sent.slice(0,2).map(m => m.type), ['session.ready','portfolio.snapshot'])
  const room = fx.hub.market.rooms.mon
  const original = room.shortPool
  await a.open({ side: 'short', marginBeans: INITIAL_SEED })
  const other = await fx.connectWs(a)
  assert.equal(other.sent.find(m => m.type === 'market.snapshot').payload.coins.find(c => c.id === 'mon').shortPool,
    original + INITIAL_SEED)
  assert.equal(room.shortPool, original)
  await sender.sendClient('room.subscribe', { coinId: 'mon' })
  assert.equal(sender.sent.find(m => m.type === 'room.snapshot').payload.shortPool, original + INITIAL_SEED)
  await sender.sendClient('chat.send', { coinId: 'mon', text: 'hello', senderSide: 'long' })
  assert.equal(fx.sql.prepare('SELECT sender_side FROM chat_messages').get().sender_side, 'short')
  async function checkPool(amount) {
    await tick(fx)
    const coin = sender.drain().find(m => m.type === 'market.tick').payload.coins.find(c => c.id === 'mon')
    assert.equal(coin.shortPool, room.shortPool + amount)
    assert.equal(coin.shortRatio, coin.shortPool / (coin.longPool + coin.shortPool))
  }
  await checkPool(INITIAL_SEED)
  await checkPool(INITIAL_SEED)
  await a.close('half')
  await checkPool(500000)
  await a.close('all')
  await checkPool(0)
  assert.equal(other.sent.filter(m => m.type === 'portfolio.update').length, 2)
  assert.ok(!observer.sent.some(m => m.type === 'portfolio.update'))
})

for (const side of ['long','short']) {
  for (const reason of ['tp','sl','liquidation']) {
    test(side + ' automatic ' + reason + ' on first crossing while offline', async t => {
      const fx = createFixture(t)
      const a = await trader(fx)
      await a.open({ side })
      const sign = side === 'long' ? 1 : -1
      const tpPrice = base * (1 + sign * 0.05)
      const slPrice = base * (1 - sign * 0.05)
      await a.limits({ tpPrice: slPrice }, 400)
      await a.limits({ slPrice: tpPrice }, 400)
      await a.limits({ slPrice: base * (1 - sign * 0.2) }, 400)
      await a.limits({ tpPrice, slPrice })
      if (reason === 'liquidation') await a.limits({ tpPrice: null, slPrice: null })
      const room = fx.hub.market.rooms.mon
      room.mult = 1 + sign * (reason === 'tp' ? 0.10 : reason === 'sl' ? -0.1 : -0.22)
      await tick(fx)
      const result = await a.portfolio()
      assert.equal(result.positions.length, 0)
      assert.equal(result.recentTrades[0].type, reason)
      assert.equal(result.wallet.cashBeans, reason === 'tp' ? 1025000 : reason === 'sl' ? 975000 : 900000)
      const conn = await fx.connectWs(a)
      const coin = conn.sent.find(m => m.type === 'market.snapshot').payload.coins.find(c => c.id === 'mon')
      assert.equal(coin.longPool, room.longPool)
      assert.equal(coin.shortPool, room.shortPool)
      fx.restart()
      assert.deepEqual(await a.portfolio(), result)
    })
  }
}

test('halt shield, loss and frozen short settle privately and clear pools on relist', async t => {
  const base = COIN_BY_ID.latebus.basePrice
  const fx = createFixture(t)
  const users = [await trader(fx), await trader(fx), await trader(fx)]
  const sockets = []
  for (const u of users) sockets.push(await fx.connectWs(u))
  await users[0].open({ coinId: 'latebus', slPrice: base * 0.95 })
  await users[1].open({ coinId: 'latebus' })
  await users[2].open({ coinId: 'latebus', side: 'short' })
  for (const s of sockets) s.drain()
  const room = fx.hub.market.rooms.latebus
  room.mult = 0.98
  room.rugAtSec = room.phaseElapsed + 0.05
  await tick(fx)
  for (const [i,s] of sockets.entries()) {
    const updates = s.sent.filter(m => m.type === 'portfolio.update')
    assert.equal(updates.length, 1)
    const { reason, wallet, positions, receipt } = updates[0].payload
    assert.equal(reason, ['delist_shield','delist_loss','delist_short'][i])
    assert.equal(positions.length, 0)
    if (i === 0) assert.equal(receipt.price, base * 0.95 * 0.97)
    if (i === 1) assert.equal(wallet.cashBeans, 900000)
    if (i === 2) {
      assert.equal(receipt.price, room.settlement.lastTradingPrice)
      assert.equal(wallet.cashBeans, INITIAL_SEED + calcLeveragedPnl('short',100000,base,receipt.price,5))
    }
    const dto = s.sent.find(m => m.type === 'market.tick').payload.coins.find(c => c.id === 'latebus')
    assert.equal(dto.shortPool + dto.longPool, 0)
  }
  await users[0].open({ coinId: 'latebus' }, 400)
  for (let i=0; i<10; i++) await tick(fx)
  assert.equal(fx.hub.market.rooms.latebus, undefined)
  const next = fx.hub.market.rooms[room.nextCoinId]
  assert.equal(next.roundNum, 1)
  const coin = sockets[0].sent.filter(m => m.type === 'market.tick').at(-1).payload.coins.find(c => c.id === next.coinId)
  assert.equal(coin.shortPool, next.shortPool)
  assert.equal(coin.longPool, next.longPool)
})

test('rescue requires bankruptcy, no position, cooldown and one credit per request', async t => {
  const fx = createFixture(t)
  const a = await trader(fx)
  const rescue = (status,key) => a.call('wallet/rescue', { idempotencyKey: key }, status)
  await rescue(400)
  await a.open({ marginBeans: INITIAL_SEED })
  await rescue(400)
  fx.hub.market.rooms.mon.mult = 0.7
  await tick(fx)
  const result = await rescue(200,'first')
  assert.equal(result.wallet.rescueCount, 1)
  assert.equal(result.wallet.cashBeans, 200000)
  assert.deepEqual(await rescue(200,'first'), result)
  await a.open({ marginBeans: 200000 })
  fx.hub.market.rooms.mon.mult = 0.4
  await tick(fx)
  await rescue(400)
  fx.advanceTime(5000)
  assert.equal((await rescue(200)).wallet.rescueCount, 2)
})

test('live leaderboard uses positions and excludes submitted scores and internal identifiers', async t => {
  const fx = createFixture(t)
  const a = await trader(fx), b = await trader(fx)
  await a.open()
  await b.open({ side: 'short' })
  await a.call('score', { nickname: 'fake', equity: 50000000, maxMult: 20, betrayals: 0, bankruptcies: 0 })
  fx.hub.market.rooms.mon.mult = 1.1
  const result = await b.call('leaderboard')
  assert.equal(result.myRank, 2)
  assert.equal(result.rankings.length, 2)
  assert.equal(result.rankings[0].publicId, a.publicId)
  assert.equal(result.rankings[0].totalEquity, 1050000)
  assert.equal(result.rankings[1].unrealizedPnl, -50000)
  assert.deepEqual(Object.keys(result.rankings[0]).sort(),
    ['cashBeans','nickname','publicId','rank','returnRate','totalEquity','unrealizedPnl','winRate'])
  for (const u of [a,b]) for (const id of [u.internalId,u.guestId,u.sessionToken])
    assert.ok(!JSON.stringify(result).includes(id))
})

test('a failed settlement batch rolls back and replays once on wake', async t => {
  const fx = createFixture(t)
  const a = await trader(fx)
  const b = await trader(fx)
  for (const user of [a,b]) await user.open({ tpPrice: base * 1.05 })
  fx.sql.exec(`CREATE TRIGGER fail_second BEFORE INSERT ON ledger_entries
    WHEN NEW.type='tp' AND EXISTS(SELECT 1 FROM ledger_entries WHERE type='tp')
    BEGIN SELECT RAISE(ABORT,'simulated failure'); END;`)
  fx.hub.market.rooms.mon.mult = 1.1
  await assert.rejects(tick(fx), /simulated failure/)
  assert.equal(fx.sql.prepare("SELECT count(*) n FROM user_positions WHERE status='open'").get().n, 1)
  fx.sql.exec('DROP TRIGGER fail_second')
  fx.restart()
  for (const user of [a,b]) {
    const portfolio = await user.portfolio()
    assert.equal(portfolio.wallet.cashBeans, 1025000)
    assert.equal(portfolio.positions.length, 0)
    assert.deepEqual(portfolio.recentTrades.map(r => r.type), ['tp','open'])
  }
})

test('short scale-in respects order limits and does not expose private data or restricted wording', async t => {
  const fx = createFixture(t)
  const a = await trader(fx)
  const b = await trader(fx)
  const initial = await a.open({ side: 'short', slPrice: base * 1.1, idempotencyKey: 'shared' })
  const separate = await b.open({ idempotencyKey: 'shared' })
  assert.notEqual(initial.receipt.id, separate.receipt.id)
  fx.hub.market.rooms.mon.mult = 1.05
  const add = await a.open({ side: 'short' })
  assert.equal(add.positions[0].entryPrice, 1000000 / (500000/base + 500000/(base*1.05)))
  assert.equal(add.positions[0].slPrice, base * 1.1)
  const conn = await fx.connectWs(a)
  const summary = conn.sent.find(m => m.type === 'market.snapshot').payload.coins.find(c => c.id === 'mon')
  assert.equal(summary.longPool, fx.hub.market.rooms.mon.longPool + 100000)
  assert.equal(summary.shortPool, fx.hub.market.rooms.mon.shortPool + 200000)
  const outputs = [initial, separate, add, await a.portfolio(), await a.call('leaderboard'),
    await a.limits({ slPrice: base }, 400), await a.open({ leverage: 2 }, 400),
    await a.call('wallet/rescue', {}, 400), ...conn.sent.filter(m => m.type.startsWith('portfolio.'))]
  const text = JSON.stringify(outputs)
  assert.doesNotMatch(text, /원|KRW|배팅|한강|폐지\s*줍기|러그풀|먹튀|구매하기|판매하기|내 주식|조건 주문|주식 모으기|주주|지난 정규장보다/)
  assert.ok(!text.includes(a.internalId) && !text.includes(b.internalId))
})
