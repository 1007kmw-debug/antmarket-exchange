import test from 'node:test'
import assert from 'node:assert/strict'
import { aitOrigins } from '../src/aitConfig.ts'
import { CHAT_BADGES } from '../src/chatBadges.ts'
import { applyChatLikeToMap } from '../src/chatFeed.ts'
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
  assert.equal(new Set(CHAT_BADGES.map(b => b.id)).size, 8)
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
  assert.deepEqual(message.positionCard, { status: 'open', side: 'short', coinId: 'mon', coinName: '삼선전자', season: message.season,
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
  assert.equal(closed.positionCard.coinName, '삼선전자')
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

test('asset_50m and asset_100m unlock progressively on marked equity and survive a fall', async t => {
  const fx = createFixture(t)
  const a = await member(fx)
  fx.sql.prepare('UPDATE wallets SET cash=40000000 WHERE user_id=?').run(a.internalId)
  await a.call('orders/open', { coinId: 'mon', side: 'long', leverage: 1, marginBeans: 20000000 })
  assert.deepEqual((await a.badges()).unlockedBadges, ['asset_10m'])

  // Open deducts 20M margin from 40M cash -> remaining cash 20M.
  // At mult 1.6: totalEquity = 20M + 20M * 1.6 = 52M -> unlocks asset_50m (not asset_100m yet).
  fx.hub.market.rooms.mon.mult = 1.6
  fx.advanceTime(2000)
  await fx.hub.alarm()
  assert.deepEqual((await a.badges()).unlockedBadges.sort(), ['asset_10m', 'asset_50m'])

  // At mult 4.1: totalEquity = 20M + 20M * 4.1 = 102M -> unlocks asset_100m.
  fx.hub.market.rooms.mon.mult = 4.1
  fx.advanceTime(2000)
  await fx.hub.alarm()
  fx.restart()
  assert.deepEqual((await a.badges()).unlockedBadges.sort(), ['asset_100m', 'asset_10m', 'asset_50m'])

  // Survives equity drop after restart.
  fx.hub.market.rooms.mon.mult = 0.5
  fx.advanceTime(2000)
  await fx.hub.alarm()
  assert.deepEqual((await a.badges()).unlockedBadges.sort(), ['asset_100m', 'asset_10m', 'asset_50m'])
})

test('admin badge grant API requires ADMIN_RESET_KEY and supports unlock_all and reset', async t => {
  const adminKey = crypto.randomUUID()
  for (const configuredKey of [undefined, '', '   ', crypto.randomUUID()]) {
    const fx = createFixture(t, { adminKey: configuredKey })
    const res = await fx.sendApi('admin/badges/grant', 'POST', '', { mode: 'unlock_all', nickname: 'test' }, { 'X-Admin-Key': adminKey })
    assert.equal(res.status, 404)
    const direct = await fx.hub.fetch(new Request('https://market-hub/api/admin/badges/grant', {
      method: 'POST',
      headers: { 'X-Admin-Key': adminKey, 'content-type': 'application/json' },
      body: JSON.stringify({ mode: 'unlock_all', nickname: 'test' })
    }))
    assert.equal(direct.status, 404)
  }

  const fx = createFixture(t, { adminKey })
  const a = await member(fx)
  const b = await member(fx)
  fx.sql.prepare('UPDATE users SET nickname=? WHERE id=?').run('중복테스터', a.internalId)
  fx.sql.prepare('UPDATE users SET nickname=? WHERE id=?').run('유일테스터', b.internalId)

  const grant = (body, headers = { 'X-Admin-Key': adminKey }) =>
    fx.sendApi('admin/badges/grant', 'POST', '', body, headers)

  assert.equal((await fx.sendApi('admin/badges/grant', 'GET', '', undefined, { 'X-Admin-Key': adminKey })).status, 404)
  assert.equal((await grant({ mode: 'bad', userId: a.publicId })).status, 400)
  assert.equal((await grant({ mode: 'unlock_all' })).status, 400)
  assert.equal((await grant({ mode: 'unlock_all', userId: 'missing-id' })).status, 404)

  // Unlock by unique nickname
  const byNick = await grant({ mode: 'unlock_all', nickname: '유일테스터' })
  assert.equal(byNick.status, 200)
  const nickJson = await byNick.json()
  assert.equal(nickJson.ok, true)
  assert.equal(nickJson.user.publicId, b.publicId)
  assert.equal(nickJson.profile.unlockedBadges.length, 8)
  assert.deepEqual((await b.badges()).unlockedBadges.sort(), CHAT_BADGES.map(x => x.id).sort())

  // Duplicate nickname returns 409; specifying userId(publicId) succeeds.
  fx.sql.prepare('UPDATE users SET nickname=? WHERE id=?').run('중복테스터', b.internalId)
  assert.equal((await grant({ mode: 'unlock_all', nickname: '중복테스터' })).status, 409)
  const byPublicId = await grant({ mode: 'unlock_all', userId: a.publicId })
  assert.equal(byPublicId.status, 200)

  // Equip 1억콩 클럽 and persist across restart
  await a.call('badges/equip', { badgeId: 'asset_100m' })
  fx.restart()
  assert.equal((await a.badges()).equippedBadge, 'asset_100m')

  // Reset clears unlocks and equipped badge across restart
  const resetRes = await grant({ mode: 'reset', userId: a.internalId })
  assert.equal(resetRes.status, 200)
  const resetJson = await resetRes.json()
  assert.deepEqual(resetJson.profile, { unlockedBadges: [], equippedBadge: null })
  fx.restart()
  assert.deepEqual(await a.badges(), { unlockedBadges: [], equippedBadge: null })
})

test('real-time chat like broadcast updates device B count without toggling device B liked state and persists across reconnect', async t => {
  const fx = createFixture(t)
  const deviceA = await member(fx)
  const deviceB = await member(fx)
  const wsA = await deviceA.connect()
  const wsB = await deviceB.connect()

  await wsA.sendClient('chat.send', { coinId: 'mon', text: '실시간 공감 테스트' })
  const sentA = wsA.drain().find(e => e.type === 'chat.message').payload
  const sentB = wsB.drain().find(e => e.type === 'chat.message').payload
  let stateA = { mon: [sentA] }
  let stateB = { mon: [sentB] }
  assert.equal(stateA.mon[0].likeCount, 0)
  assert.equal(stateA.mon[0].liked, false)
  assert.equal(stateB.mon[0].likeCount, 0)
  assert.equal(stateB.mon[0].liked, false)

  // Device A toggles like ON -> B receives broadcast without liked flag.
  const likeOnRes = await deviceA.call('chat/like', { messageId: sentA.id })
  assert.deepEqual(likeOnRes, { coinId: 'mon', messageId: sentA.id, likeCount: 1, liked: true })
  const evA = wsA.drain().find(e => e.type === 'chat.like').payload
  const evB = wsB.drain().find(e => e.type === 'chat.like').payload
  assert.deepEqual(evB, { coinId: 'mon', messageId: sentA.id, likeCount: 1 })
  assert.equal('liked' in evB, false)
  stateA = applyChatLikeToMap(stateA, evA)
  stateB = applyChatLikeToMap(stateB, evB)
  assert.equal(stateA.mon[0].likeCount, 1)
  assert.equal(stateA.mon[0].liked, true)
  assert.equal(stateB.mon[0].likeCount, 1)
  assert.equal(stateB.mon[0].liked, false)

  // Room switch + DO restart + REST history preserve count and per-user liked state.
  await wsB.sendClient('room.unsubscribe', { coinId: 'mon' })
  fx.restart()
  const wsB2 = await deviceB.connect()
  const snapB = wsB2.drain()
  const snapMsgB = (await deviceB.call('chat/mon')).messages.find(m => m.id === sentA.id)
  assert.equal(snapMsgB.likeCount, 1)
  assert.equal(snapMsgB.liked, false)
  const snapMsgA = (await deviceA.call('chat/mon')).messages.find(m => m.id === sentA.id)
  assert.equal(snapMsgA.likeCount, 1)
  assert.equal(snapMsgA.liked, true)
  void snapB

  // Subscribing again delivers room.snapshot with persisted count & liked state.
  const wsB3 = await fx.connectWs(deviceB)
  await wsB3.sendClient('room.subscribe', { coinId: 'mon' })
  const roomSnapB = wsB3.drain().find(e => e.type === 'room.snapshot').payload.chat.find(m => m.id === sentA.id)
  assert.equal(roomSnapB.likeCount, 1)
  assert.equal(roomSnapB.liked, false)

  // Device A toggles like OFF -> B drops back to 0 without changing liked state.
  const likeOffRes = await deviceA.call('chat/like', { messageId: sentA.id })
  assert.deepEqual(likeOffRes, { coinId: 'mon', messageId: sentA.id, likeCount: 0, liked: false })
  const offB = wsB3.drain().find(e => e.type === 'chat.like').payload
  stateB = applyChatLikeToMap(stateB, offB)
  assert.equal(stateB.mon[0].likeCount, 0)
  assert.equal(stateB.mon[0].liked, false)
})
