import test from 'node:test'
import assert from 'node:assert/strict'
import { aitOrigins } from '../src/aitConfig.ts'
import { CHAT_BADGES } from '../src/chatBadges.ts'
import { createFixture } from './hubFixture.mjs'

async function member(fx) {
  const guest = await fx.createGuest()
  const call = async (path, body, status = 200) => {
    const response = await fx.sendApi(path, body ? 'POST' : 'GET', guest.cookie, body)
    const result = await response.json()
    assert.equal(response.status, status, path + JSON.stringify(result))
    return result
  }
  const connect = async () => {
    const ws = await fx.connectWs(guest)
    await ws.sendClient('room.subscribe', { coinId: 'mon' })
    ws.drain()
    return ws
  }
  return { ...guest, call, connect, badges: () => call('badges/me') }
}

test('mini-app chat and badge routes require a valid bearer session on allowed origins', async t => {
  const fx = createFixture(t)
  const a = await member(fx)
  const ws = await a.connect()
  await ws.sendClient('chat.send', { coinId: 'mon', text: 'hello' })
  const messageId = ws.drain()[0].payload.id
  for (const origin of aitOrigins) {
    for (const [path, body] of [['badges/me'], ['badges/equip', { badgeId: null }],
      ['chat/like', { messageId }], ['chat/mon']]) {
      const send = headers => fx.sendApi(path, body ? 'POST' : 'GET', a.cookie, body, headers)
      const headers = { origin, authorization: 'Bearer ' + a.sessionToken }
      assert.equal((await send({ origin })).status, 401)
      assert.equal((await send({ ...headers, origin: origin + '.invalid' })).status, 403)
      const response = await send(headers)
      assert.equal(response.status, 200)
      assert.equal(response.headers.get('access-control-allow-origin'), origin)
    }
  }
})

test('three contest tiers grant permanent podium badges only to winners and reject forged equips', async t => {
  const fx = createFixture(t)
  const close = Date.parse('2024-01-01T00:00:00+09:00')
  fx.advanceTime(close - 60000 - fx.getNow())
  const users = []
  for (let i = 0; i < 4; i++) {
    const u = await member(fx)
    users.push(u)
    for (const tier of ['daily', 'weekly', 'monthly']) await u.call('contest/join', { tier })
    fx.sql.prepare('UPDATE wallets SET cash=cash+? WHERE user_id=?').run(400 - i, u.internalId)
  }
  const [a,b,c,d] = users
  assert.equal(new Set(CHAT_BADGES.map(b => b.id)).size, 6)
  assert.equal((await fx.sendApi('badges/me')).status, 401)
  for (const body of [{ badgeId: 'monthly_1st' }, {}, { badgeId: 'fake' }]) await a.call('badges/equip', body, 400)
  fx.advanceTime(60000)
  await fx.hub.alarm()
  fx.restart()
  assert.deepEqual((await a.badges()).unlockedBadges.sort(),
    ['asset_10m','contest_top3','daily_1st','monthly_1st','weekly_1st'])
  assert.deepEqual((await b.badges()).unlockedBadges.sort(), ['asset_10m','contest_top3'])
  assert.deepEqual((await c.badges()).unlockedBadges, ['contest_top3'])
  assert.deepEqual((await d.badges()).unlockedBadges, [])
  await a.call('badges/equip', { badgeId: 'weekly_1st' })
  fx.restart()
  assert.equal((await a.badges()).equippedBadge, 'weekly_1st')
  assert.equal((await a.call('badges/equip', { badgeId: null })).equippedBadge, null)
})

test('three settled prediction hits unlock once and survive a missed day', async t => {
  const fx = createFixture(t)
  const a = await member(fx)
  for (let i = 1; i <= 3; i++) {
    const vote = await a.call('prediction/vote', { side: 'long' })
    fx.hub.market.rooms[vote.coinId].mult *= 1.08
    fx.advanceTime(vote.remainingMs)
    await fx.hub.alarm()
    assert.deepEqual((await a.badges()).unlockedBadges, i < 3 ? [] : ['streak_3'])
  }
  fx.advanceTime(86400000)
  fx.restart()
  assert.equal((await a.call('prediction/today')).streak, 0)
  assert.deepEqual((await a.badges()).unlockedBadges, ['streak_3'])
})

test('marked equity crosses the club threshold while disconnected and stays unlocked after a fall', async t => {
  const fx = createFixture(t)
  const a = await member(fx)
  fx.sql.prepare('UPDATE wallets SET cash=9999999 WHERE user_id=?').run(a.internalId)
  await a.call('orders/open', { coinId: 'mon', side: 'long', leverage: 1, marginBeans: 100000 })
  assert.deepEqual((await a.badges()).unlockedBadges, [])
  fx.restart()
  await a.call('portfolio')
  fx.hub.market.rooms.mon.mult = 1.5
  fx.advanceTime(2000)
  await fx.hub.alarm()
  fx.hub.market.rooms.mon.mult = 0.9
  assert.deepEqual((await a.badges()).unlockedBadges, ['asset_10m'])
})

test('server signs current holdings or last exit only for the correct user, coin and season', async t => {
  const fx = createFixture(t)
  const a = await member(fx), b = await member(fx)
  fx.sql.prepare('UPDATE wallets SET cash=10000000 WHERE user_id=?').run(a.internalId)
  const ws = await a.connect(), other = await b.connect()
  await a.call('badges/equip', { badgeId: 'asset_10m' })
  await a.call('orders/open', { coinId: 'mon', side: 'short', leverage: 3, marginBeans: 100000 })
  ws.drain()
  fx.hub.market.rooms.mon.mult = 0.95
  const data = { coinId: 'mon', text: 'test', attachPosition: true, positionCard: { pnl: 999 },
    holdingSide: 'long', badgeId: 'daily_1st' }
  await ws.sendClient('chat.send', data)
  const message = ws.drain()[0].payload
  assert.deepEqual(other.drain()[0].payload, message)
  assert.equal(message.badgeId, 'asset_10m')
  assert.equal(message.holdingSide, 'short')
  assert.deepEqual(message.positionCard, { status: 'open', side: 'short', coinId: 'mon', season: message.season,
    leverage: 3, pnl: 15000, returnPct: 15, asOf: fx.getNow() })
  fx.advanceTime(2300)
  await ws.sendClient('chat.send', { ...data, coinId: 'mint' })
  assert.equal(ws.drain()[0].payload.code, 'INVALID_PAYLOAD')
  await a.call('orders/close', { coinId: 'mon', mode: 'all' })
  ws.drain()
  await ws.sendClient('chat.send', data)
  const closed = ws.drain()[0].payload
  assert.equal(closed.holdingSide, null)
  assert.equal(closed.positionCard.status, 'closed')
  assert.equal(closed.positionCard.pnl, 15000)
  other.drain()
  await other.sendClient('chat.send', data)
  assert.equal(other.drain()[0].payload.code, 'INVALID_PAYLOAD')
  await other.sendClient('chat.send', { ...data, attachPosition: false })
  const plain = other.drain()[0].payload
  assert.equal(plain.positionCard, null)
  assert.equal(plain.badgeId, null)
  assert.equal(plain.holdingSide, null)
  await a.call('badges/equip', { badgeId: null })
  fx.restart()
  const history = (await b.call('chat/mon')).messages
  assert.deepEqual(history.find(m => m.id === message.id), message)
  fx.hub.market.rooms.mon.roundNum++
  const again = await a.connect()
  await again.sendClient('chat.send', data)
  assert.equal(again.drain()[0].payload.code, 'INVALID_PAYLOAD')
})

test('likes toggle per account, persist in both histories and respect blocks and reports', async t => {
  const fx = createFixture(t)
  const a = await member(fx), b = await member(fx), c = await member(fx)
  const ws = await a.connect(), peer = await b.connect()
  await ws.sendClient('chat.send', { coinId: 'mon', text: 'hello' })
  const messageId = ws.drain()[0].payload.id
  peer.drain()
  const like = (u, status) => u.call('chat/like', { messageId }, status)
  await b.call('chat/like', { messageId: 'missing' }, 400)
  assert.equal((await fx.sendApi('chat/like','POST','',{ messageId })).status, 401)
  assert.deepEqual(await like(b), { coinId:'mon', messageId, likeCount:1, liked:true })
  const update = ws.drain()[0]
  assert.equal(update.type, 'chat.like')
  assert.deepEqual(update.payload, { coinId:'mon', messageId, likeCount:1 })
  assert.equal(peer.drain()[0].payload.liked, true)
  await Promise.all([like(b), like(b)])
  await like(c)
  fx.restart()
  const history = (await b.call('chat/mon')).messages[0]
  assert.equal(history.likeCount, 2)
  assert.equal(history.liked, true)
  assert.equal((await a.call('chat/mon')).messages[0].liked, false)
  const sub = await fx.connectWs(b)
  await sub.sendClient('room.subscribe', { coinId: 'mon' })
  assert.deepEqual(sub.drain().find(m => m.type === 'room.snapshot').payload.chat[0], history)
  assert.equal((await like(b)).likeCount, 1)
  await b.call('chat/reports', { messageId, reason:'spam' }, 201)
  await like(b, 400)
  sub.drain()
  assert.equal((await like(c)).likeCount, 0)
  assert.equal(sub.drain().length, 0)
  await fx.sendApi('me/blocks/' + a.publicId, 'PUT', c.cookie)
  await like(c, 400)
})
