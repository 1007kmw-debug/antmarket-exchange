import test from 'node:test'
import { LivePlayback } from '../src/livePlayback.ts'
import { applyMarketTick } from '../src/marketSync.ts'
import { createMarket } from '../src/engine.ts'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { readFileSync } from 'node:fs'
import worker from '../worker/index.ts'
import {
  HUB_TICK_MS,
  MarketHub,
  validateChatMessage
} from '../worker/marketHub.ts'

const migrations = ['0001_init', '0002_core_tables'].map(name =>
  readFileSync(new URL(`../migrations/${name}.sql`, import.meta.url), 'utf8'))

const FORBIDDEN_KEYS = new Set([
  'rugAtSec',
  'nextWaveSec',
  'nextEventAt',
  'botPositions',
  'trendUntilSec',
  'sellPressure',
  'shillBoost',
  'guest_id',
  'guestId',
  'toss_anon_key',
  'sessionToken'
])

function assertNoPrivateData(value, secrets = [], path = '$') {
  if (typeof value === 'string') {
    for (const secret of secrets) {
      if (secret) assert.ok(!value.includes(secret), `secret leaked at ${path}`)
    }
    return
  }
  if (!value || typeof value !== 'object') return
  if (Array.isArray(value)) {
    value.forEach((item, idx) => assertNoPrivateData(item, secrets, `${path}[${idx}]`))
    return
  }
  for (const [k, v] of Object.entries(value)) {
    assert.ok(!FORBIDDEN_KEYS.has(k), `forbidden key "${k}" leaked at ${path}.${k}`)
    assertNoPrivateData(v, secrets, `${path}.${k}`)
  }
}

function makeMockSocket() {
  let attachment = null
  const sent = []
  let closed = false
  return {
    ws: {
      send(raw) {
        if (closed) throw new Error('closed')
        sent.push(JSON.parse(raw))
      },
      close() {
        closed = true
      },
      serializeAttachment(val) {
        attachment = structuredClone(val)
      },
      deserializeAttachment() {
        return attachment ? structuredClone(attachment) : null
      }
    },
    sent,
    isClosed: () => closed,
    drain() {
      return sent.splice(0, sent.length)
    }
  }
}

let clientNumber = 0

function createFixture(t, options = {}) {
  const ip = '198.51.100.' + ++clientNumber
  const sql = new DatabaseSync(':memory:')
  t.after(() => sql.close())
  for (const m of migrations) sql.exec(m)

  const DB = {
    prepare(query) {
      const stmt = sql.prepare(query)
      return {
        bind(...params) {
          return {
            first: () => stmt.get(...params) ?? null,
            all: () => ({ results: stmt.all(...params) }),
            run: () => stmt.run(...params)
          }
        }
      }
    },
    batch(statements) {
      sql.exec('BEGIN')
      try {
        const results = statements.map(s => s.run())
        sql.exec('COMMIT')
        return results
      } catch (err) {
        sql.exec('ROLLBACK')
        throw err
      }
    }
  }

  let nowMs = 1_700_000_000_000
  let seed = 1337
  const rng = options.random ?? (() => {
    seed = (seed * 1664525 + 1013904223) >>> 0
    return seed / 0x100000000
  })

  const socketEntries = new Set()
  let scheduledAlarm = null
  let lastCreatedServer = null
  const ctx = {
    storage: {
      getAlarm: async () => scheduledAlarm,
      setAlarm: async at => {
        scheduledAlarm = typeof at === 'number' ? at : at.getTime()
      },
      deleteAlarm: async () => {
        scheduledAlarm = null
      }
    },
    acceptWebSocket(ws) {
      const entry = [...socketEntries].find(e => e.ws === ws)
      if (!entry) socketEntries.add({ ws, live: true })
    },
    getWebSockets() {
      return [...socketEntries]
        .filter(e => !e.isClosed?.())
        .map(e => e.ws)
    }
  }

  const hub = new MarketHub(ctx, { DB, COPY_MODE: 'toss' }, {
    now: () => nowMs,
    random: rng,
    createWebSocketPair: () => {
      const server = makeMockSocket()
      const client = makeMockSocket()
      socketEntries.add(server)
      lastCreatedServer = server
      return [client.ws, server.ws]
    },
    createUpgradeResponse: client => {
      const res = new Response(null, { status: 200 })
      Object.defineProperty(res, 'status', { value: 101 })
      Object.defineProperty(res, 'webSocket', { value: client })
      return res
    }
  })

  const MARKET_HUB = {
    idFromName(name) {
      assert.equal(name, 'market-v1')
      return { toString: () => name }
    },
    get() {
      return { fetch: (input, init) => hub.fetch(typeof input === 'string' ? new Request(input, init) : input) }
    }
  }

  const sendApi = (path, method = 'GET', cookie = '', data = undefined, headers = {}) =>
    worker.fetch(
      new Request(`https://localhost/api/${path}`, {
        method,
        headers: { cookie, 'cf-connecting-ip': ip, ...headers },
        body: data !== undefined ? JSON.stringify(data) : undefined
      }),
      { DB, COPY_MODE: 'toss', MARKET_HUB }
    )

  const createGuest = async (nickname) => {
    const res = await sendApi('session/guest', 'POST', '', {})
    assert.equal(res.status, 200)
    const setCookie = res.headers.get('set-cookie')
    const data = await res.json()
    const cookie = setCookie.split(';')[0]
    if (nickname) {
      const pRes = await sendApi('me/profile', 'PATCH', cookie, { nickname })
      assert.equal(pRes.status, 200)
      data.nickname = (await pRes.json()).nickname
    }
    const row = sql.prepare('SELECT id FROM users WHERE public_id = ?').get(data.publicId)
    return { ...data, internalId: row.id, cookie }
  }

  const connectWs = async (user) => {
    const res = await sendApi('ws', 'GET', user.cookie, undefined, { upgrade: 'websocket' })
    assert.equal(res.status, 101)
    const handle = lastCreatedServer
    return {
      ws: handle.ws,
      sent: handle.sent,
      drain: () => handle.drain(),
      sendClient: async (type, payload = {}, requestId) => {
        await hub.webSocketMessage(handle.ws, JSON.stringify({ v: 1, type, requestId, serverTime: nowMs, payload }))
      },
      close: async (code = 1000, reason = 'bye') => {
        await hub.webSocketClose(handle.ws, code, reason)
      }
    }
  }

  return {
    sql,
    DB,
    hub,
    sendApi,
    createGuest,
    connectWs,
    getNow: () => nowMs,
    advanceTime: ms => {
      nowMs += ms
    },
    getAlarm: () => scheduledAlarm
  }
}

test('GET /api/ws validates auth, origin, upgrade header, and forwards Korean nickname safely', async t => {
  const fx = createFixture(t)
  assert.equal((await fx.sendApi('ws', 'GET', '', undefined, { upgrade: 'websocket' })).status, 401)
  const user = await fx.createGuest('개미대장')
  assert.equal(
    (await fx.sendApi('ws', 'GET', user.cookie, undefined, { upgrade: 'websocket', origin: 'https://evil.invalid' })).status,
    403
  )
  assert.equal((await fx.sendApi('ws', 'GET', user.cookie)).status, 426)

  const noHubRes = await worker.fetch(
    new Request('https://localhost/api/ws', {
      method: 'GET',
      headers: { cookie: user.cookie, upgrade: 'websocket', 'cf-connecting-ip': '198.51.100.250' }
    }),
    { DB: fx.DB, COPY_MODE: 'toss' }
  )
  assert.equal(noHubRes.status, 503)

  const conn = await fx.connectWs(user)
  const ready = conn.sent.find(m => m.type === 'session.ready')
  const snap = conn.sent.find(m => m.type === 'market.snapshot')
  assert.ok(ready)
  assert.ok(snap)
  assert.equal(ready.payload.publicId, user.publicId)
  assert.equal(ready.payload.nickname, '개미대장')
  assert.equal(snap.payload.coins.length, 9)
  assert.equal(snap.payload.upcoming.length, 2)
  assertNoPrivateData([ready, snap], [user.internalId, user.guestId, user.sessionToken])
})

test('2s alarm advances market by exact 0.1s x 20 substeps, pauses when idle, resumes on reconnect, and emits delist/relist', async t => {
  const fx = createFixture(t)
  assert.equal(fx.getAlarm(), null)

  const user = await fx.createGuest('테스터')
  const conn = await fx.connectWs(user)
  assert.equal(fx.getAlarm(), fx.getNow() + HUB_TICK_MS)

  await conn.sendClient('room.subscribe', { coinId: 'mon' }, 'sub-1')
  const roomSnap = conn.sent.find(m => m.type === 'room.snapshot')
  assert.ok(roomSnap)
  assert.equal(roomSnap.requestId, 'sub-1')
  assertNoPrivateData(roomSnap, [user.internalId, user.guestId, user.sessionToken])

  const beforeSec = fx.hub.market.nowSec
  fx.advanceTime(HUB_TICK_MS)
  await fx.hub.alarm()
  const afterSec = fx.hub.market.nowSec
  assert.ok(Math.abs((afterSec - beforeSec) - 2.0) < 1e-9, `expected +2.0s, got ${afterSec - beforeSec}`)

  const tick = conn.sent.find(m => m.type === 'market.tick')
  assert.ok(tick)
  assert.equal(tick.payload.subscribedCoinId, 'mon')
  assert.ok(Array.isArray(tick.payload.roomCandles))
  const path = tick.payload.roomPricePath
  assert.equal(path.length, 10)
  assert.ok(path.every(Number.isFinite))
  assert.equal(path.at(-1), tick.payload.coins.find(c => c.id === 'mon').price)
  assert.equal(tick.payload.roomTickIntervalMs, 2000)
  assert.ok(tick.payload.coins.every(c => !('roomPricePath' in c)))
  const clientMarket = createMarket()
  const clientRoom = clientMarket.rooms.mon
  clientRoom.candles = roomSnap.payload.candles
  const playback = new LivePlayback()
  playback.begin(clientRoom, tick.payload, 0)
  applyMarketTick(clientMarket, tick.payload, tick.serverTime)
  const serverBars = structuredClone(clientRoom.candles)
  for (let frame = 0; frame < 117; frame++) {
    const display = playback.sample(clientRoom, frame * 1000 / 60)
    assert.ok(display)
    const bar = display.candles.at(-1)
    assert.equal(bar.close, display.price)
    assert.ok(bar.low <= bar.close && bar.close <= bar.high)
  }
  assert.equal(playback.sample(clientRoom, 1950), undefined)
  assert.deepEqual(clientRoom.candles, serverBars)
  assertNoPrivateData(tick, [user.internalId, user.guestId, user.sessionToken])

  // Disconnect last socket -> idle alarm cancelled; reconnect -> alarm resumed.
  await conn.close()
  assert.equal(fx.getAlarm(), null)

  const conn2 = await fx.connectWs(user)
  assert.equal(fx.getAlarm(), fx.getNow() + HUB_TICK_MS)
  fx.advanceTime(HUB_TICK_MS)
  await fx.hub.alarm()
  const lobby = conn2.drain().find(m => m.type === 'market.tick')
  assert.ok(!('roomPricePath' in lobby.payload))
  assert.ok(!('roomTickIntervalMs' in lobby.payload))
  await conn2.sendClient('room.subscribe', { coinId: 'latebus' })

  // Force an imminent delisting on 'latebus' and step until delisted & relisted.
  const bus = fx.hub.market.rooms.latebus
  bus.rugAtSec = bus.phaseElapsed + 0.5
  let sawDelisted = false
  let sawRelisted = false
  for (let i = 0; i < 12; i++) {
    fx.advanceTime(HUB_TICK_MS)
    await fx.hub.alarm()
    for (const msg of conn2.drain()) {
      assertNoPrivateData(msg, [user.internalId, user.guestId, user.sessionToken])
      if (msg.type === 'market.tick' && msg.payload.coins.some(c => c.id === 'latebus' && c.status === 'delisted')) {
        assert.ok(!('roomPricePath' in msg.payload))
      }
      if (msg.type === 'room.delisted' && msg.payload.coinId === 'latebus') {
        sawDelisted = true
        assert.ok(msg.payload.relistAt > msg.payload.delistedAt)
        assert.ok(msg.payload.reason.length > 0)
      }
      if (msg.type === 'room.relisted' && msg.payload.oldCoinId === 'latebus') {
        sawRelisted = true
        assert.equal(msg.payload.upcoming.length, 2)
      }
    }
    if (sawDelisted && sawRelisted) break
  }
  assert.equal(sawDelisted, true, 'expected room.delisted event')
  assert.equal(sawRelisted, true, 'expected room.relisted event')
  assert.ok(fx.hub.market.graveyard.length <= 30)
})

test('upcoming coins never expose relistAt for active rooms', async t => {
  const fx = createFixture(t)
  const user = await fx.createGuest('관찰자')
  const conn = await fx.connectWs(user)
  const snap = conn.sent.find(m => m.type === 'market.snapshot')
  assert.equal(snap.payload.upcoming.length, 2)
  for (const u of snap.payload.upcoming) {
    assert.equal(u.relistAt, null, 'active room upcoming relistAt must be null')
  }
})

test('validateChatMessage enforces length, whitespace, banned terms, and url/phone spam rules', () => {
  assert.equal(validateChatMessage('   ').code, 'CHAT_EMPTY')
  assert.equal(validateChatMessage('가'.repeat(81)).code, 'CHAT_TOO_LONG')
  assert.equal(validateChatMessage('가'.repeat(80)).ok, true)
  assert.equal(validateChatMessage('  안녕   하세요  ').text, '안녕 하세요')
  assert.equal(validateChatMessage('씨발 뭐야').code, 'CHAT_DISALLOWED')
  assert.equal(validateChatMessage('사설 토토 들어오세요').code, 'CHAT_DISALLOWED')
  assert.equal(validateChatMessage('텔레그램 오픈톡 수익보장').code, 'CHAT_DISALLOWED')
  assert.equal(validateChatMessage('https://spam.example.com').code, 'CHAT_DISALLOWED')
  assert.equal(validateChatMessage('t.me/spamgroup').code, 'CHAT_DISALLOWED')
  assert.equal(validateChatMessage('연락처 010-1234-5678').code, 'CHAT_DISALLOWED')
})

test('chat.send enforces cooldown, does not affect price drivers, persists to D1, and respects blocks/reports', async t => {
  const fx = createFixture(t)
  const alice = await fx.createGuest('앨리스')
  const bob = await fx.createGuest('밥')

  assert.equal((await fx.sendApi('chat/mon')).status, 401)
  assert.equal((await fx.sendApi('chat/unknown-coin', 'GET', alice.cookie)).status, 404)

  const connA = await fx.connectWs(alice)
  const connB = await fx.connectWs(bob)
  await connA.sendClient('room.subscribe', { coinId: 'mon' })
  await connB.sendClient('room.subscribe', { coinId: 'mon' })
  connA.drain()
  connB.drain()

  const beforeBoost = fx.hub.market.rooms.mon.shillBoost
  const beforeSell = fx.hub.market.rooms.mon.sellPressure

  // Reject invalid payloads before accepting a valid message.
  await connA.sendClient('chat.send', { coinId: 'mon', text: '   ' }, 'c-empty')
  assert.equal(connA.drain()[0].payload.code, 'CHAT_EMPTY')

  await connA.sendClient('chat.send', { coinId: 'mon', text: 'a'.repeat(81) }, 'c-long')
  assert.equal(connA.drain()[0].payload.code, 'CHAT_TOO_LONG')

  await connA.sendClient('chat.send', { coinId: 'mon', text: '바보', senderSide: 'invalid' }, 'c-side')
  assert.equal(connA.drain()[0].payload.code, 'INVALID_PAYLOAD')

  await connA.sendClient('chat.send', { coinId: 'mon', text: '오픈채팅 https://bad.com' }, 'c-ban')
  assert.equal(connA.drain()[0].payload.code, 'CHAT_DISALLOWED')

  // Valid message persisted and delivered to both, without affecting market pressure.
  await connA.sendClient('chat.send', { coinId: 'mon', text: '  오늘 분위기 좋네요  ', senderSide: 'long' }, 'c-ok')
  const aMsgs = connA.drain()
  const bMsgs = connB.drain()
  assert.equal(aMsgs.length, 1)
  assert.equal(bMsgs.length, 1)
  assert.equal(aMsgs[0].type, 'chat.message')
  assert.equal(aMsgs[0].requestId, 'c-ok')
  assert.equal(bMsgs[0].requestId, undefined)
  assert.equal(aMsgs[0].payload.senderId, alice.publicId)
  assert.equal(aMsgs[0].payload.senderNickname, '앨리스')
  assert.equal(aMsgs[0].payload.senderSide, 'long')
  assert.equal(aMsgs[0].payload.text, '오늘 분위기 좋네요')
  assert.equal(aMsgs[0].payload.createdAt, fx.getNow())
  assert.equal(fx.hub.market.rooms.mon.shillBoost, beforeBoost)
  assert.equal(fx.hub.market.rooms.mon.sellPressure, beforeSell)
  assertNoPrivateData(aMsgs[0], [alice.internalId, alice.guestId, alice.sessionToken])

  const firstMsgId = aMsgs[0].payload.id

  // 2.2s cooldown rejection.
  fx.advanceTime(2199)
  await connA.sendClient('chat.send', { coinId: 'mon', text: '너무 빠른 전송' }, 'c-cool')
  assert.equal(connA.drain()[0].payload.code, 'CHAT_COOLDOWN')

  // Bob blocks Alice via REST -> synced to MarketHub live cache immediately.
  assert.equal((await fx.sendApi('me/blocks/' + alice.publicId, 'PUT', bob.cookie)).status, 200)
  fx.advanceTime(1) // total 2200ms elapsed
  await connA.sendClient('chat.send', { coinId: 'mon', text: '차단 후 메시지' }, 'c-blocked')
  assert.equal(connA.drain()[0].type, 'chat.message')
  assert.equal(connB.drain().length, 0, 'blocked recipient must not receive sender broadcast')

  // Bob's GET /api/chat/mon excludes Alice's messages while Alice still sees them.
  const bobChat = await (await fx.sendApi('chat/mon', 'GET', bob.cookie)).json()
  assert.equal(bobChat.messages.length, 0)
  const aliceChat = await (await fx.sendApi('chat/mon', 'GET', alice.cookie)).json()
  assert.equal(aliceChat.messages.length, 2)

  // Bob unblocks Alice, then reports Alice's first message -> only reported message is hidden.
  assert.equal((await fx.sendApi('me/blocks/' + alice.publicId, 'DELETE', bob.cookie)).status, 200)
  assert.equal(
    (await fx.sendApi('chat/reports', 'POST', bob.cookie, { messageId: firstMsgId, reason: 'spam' })).status,
    201
  )
  const bobChatAfterReport = await (await fx.sendApi('chat/mon', 'GET', bob.cookie)).json()
  assert.equal(bobChatAfterReport.messages.length, 1)
  assert.equal(bobChatAfterReport.messages[0].text, '차단 후 메시지')

  // Unblocked Bob receives Alice's renamed nickname in real time after PATCH /api/me/profile.
  assert.equal((await fx.sendApi('me/profile', 'PATCH', alice.cookie, { nickname: '새닉네임' })).status, 200)
  fx.advanceTime(2500)
  await connA.sendClient('chat.send', { coinId: 'mon', text: '닉네임 변경 확인' }, 'c-nick')
  const bAfterUnblock = connB.drain()
  assert.equal(bAfterUnblock.length, 1)
  assert.equal(bAfterUnblock[0].payload.senderNickname, '새닉네임')

  // Ping / pong and room.unsubscribe.
  await connB.sendClient('ping', { ts: 42 }, 'p-1')
  const pong = connB.drain()[0]
  assert.equal(pong.type, 'pong')
  assert.equal(pong.requestId, 'p-1')
  assert.equal(pong.payload.ts, 42)

  await connB.sendClient('room.unsubscribe')
  fx.advanceTime(2500)
  await connA.sendClient('chat.send', { coinId: 'mon', text: '구독 해제 후' })
  assert.equal(connB.drain().length, 0)
})
