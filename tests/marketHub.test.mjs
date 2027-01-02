import test from 'node:test'
import { LivePlayback } from '../src/livePlayback.ts'
import { applyMarketTick } from '../src/marketSync.ts'
import { createMarket, stepMarket } from '../src/engine.ts'
import { COIN_POOL } from '../src/coins.ts'
import { filterTalkFeed, shouldShowAiBadge } from '../src/alertFeed.ts'
import { botLine, observerTalk } from '../worker/botTalk.ts'
import assert from 'node:assert/strict'
import { createFixture } from './hubFixture.mjs'
import worker from '../worker/index.ts'
import { HUB_TICK_MS, reconcileMarketCatalog, serializeRoomSnapshot, validateChatMessage } from '../worker/marketHub.ts'

test('all 20 permanent and 4 rotating listings have distinct AI talk even after trading bots exit', () => {
  assert.equal(COIN_POOL.length, 24)
  assert.equal(COIN_POOL.filter(c => c.delistable).length, 4)
  const market = createMarket('test', () => 0.5, 'ultra-only')
  market.nowSec = 30
  const unique = new Set()
  for (const coin of COIN_POOL) {
    for (let i = 0; i < 32; i++) {
      const line = botLine(coin, i)
      assert.ok(line.trim())
      assert.ok(validateChatMessage(line).ok, line)
      if (i < 8 && i % 2 === 0) unique.add(line)
    }
    const room = { ...market.rooms.mon, coinId: coin.id, phaseElapsed: 30, feed: [], botPositions: [] }
    market.rooms[coin.id] = room
    const snap = serializeRoomSnapshot(market, coin.id, [], 30000)
    const bots = filterTalkFeed(snap.feed, 'chat')
    assert.equal(bots.length, 3)
    assert.ok(bots.every(b => b.coinId === coin.id && b.text.trim() && b.sender && shouldShowAiBadge(b)))
    assert.equal(new Set(bots.map(b => b.text)).size, 3)
    const ticks = []
    for (let t = 2; t <= 30; t += 2) {
      ticks.push(...observerTalk(coin, { ...room, phaseElapsed: t }, t, t - 2))
    }
    assert.deepEqual(ticks.reverse().map(b => b.id), bots.map(b => b.id))
    assert.deepEqual(room.feed, [])
    assert.deepEqual(observerTalk(coin, { ...room, status: 'delisted' }, 30), [])
    assert.notEqual(observerTalk(coin, { ...room, roundNum: 2 }, 30)[0].id, bots[0].id)
  }
  assert.equal(unique.size, 96)
})

test('unmapped listings use sector and general lines, recent engine messages suppress observers', () => {
  const sector = { id: 'future', theme: 'semi' }
  assert.match(botLine(sector, 0), /칩/)
  assert.ok(botLine({ ...sector, theme: 'future' }, 0).trim())
  const room = createMarket('test', () => .5).rooms.mon
  room.phaseElapsed = 8
  const coin = COIN_POOL.find(c => c.id === 'mon')
  const [item] = observerTalk(coin, room, 8)
  room.feed.unshift({ ...item, at: item.at - 1, sender: 'other' })
  assert.deepEqual(observerTalk(coin, room, 8), [])
})

test('subscribed new listing continues receiving AI talk through the hub without trading bots', async t => {
  const fx = createFixture(t)
  const conn = await fx.connectWs(await fx.createGuest('테스터'))
  const room = fx.hub.market.rooms.offtime
  room.botPositions = []
  await conn.sendClient('room.subscribe', { coinId: 'offtime' })
  for (let i = 0; i < 10; i++) {
    fx.advanceTime(HUB_TICK_MS)
    await fx.hub.alarm()
  }
  const items = conn.sent.filter(m => m.type === 'market.tick')
    .flatMap(m => m.payload.roomFeed ?? []).filter(shouldShowAiBadge)
  assert.equal(items.length, 2)
  assert.notEqual(items[0].sender, items[1].sender)
  assert.ok(items.every(i => i.coinId === 'offtime' && !room.feed.some(f => f.id === i.id)))
})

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
  assert.equal(snap.payload.coins.length, 22)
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

test('reconcileMarketCatalog refreshes stale DO names, tickers, themes, and events without altering market state', () => {
  const m = createMarket('복원테스트', () => 0.5)
  const monRoom = m.rooms.mon
  monRoom.mult = 1.37
  monRoom.roundNum = 3
  monRoom.candles.push({ time: 2, open: 1000, high: 1400, low: 990, close: 1370, volume: 42 })
  const savedCandles = structuredClone(monRoom.candles)

  m.activeCoins = m.activeCoins.map(c =>
    c.id === 'mon' ? { ...c, ticker: 'MON', name: '월요일삭제', theme: 'office', emoji: '📅' } : c
  )
  m.upcoming = [
    {
      ...m.upcoming[0],
      id: 'offtime',
      ticker: 'OFFTIME',
      name: '정시퇴근',
      theme: 'office',
      replaces: 'mon',
      at: 999
    }
  ]
  m.graveyard = [
    {
      coinId: 'mint',
      ticker: 'MINT',
      name: '민초단',
      season: 1,
      peakPrice: 3100,
      lastTradingPrice: 2000,
      survivalSec: 120,
      delistedAt: 10,
      topExits: [],
      mostTrapped: null,
      receipt: null
    }
  ]
  m.activeEvent = {
    id: 'office_lunch',
    theme: 'office',
    themeLabel: '직장인 테마',
    title: '점심시간 10분 연장 소식',
    effectLabel: '직장인 테마 상승 우세',
    driftBias: 0.004,
    volMult: 1.3,
    startedAt: 180,
    endsAt: 200
  }
  monRoom.rumor = '국회, 월요일 오전 9시 폐지 법안 초안 검토 중'
  monRoom.feed.push({
    id: 'old-rumor',
    coinId: 'mon',
    kind: 'rumor',
    text: '국회, 월요일 오전 9시 폐지 법안 초안 검토 중',
    tone: 'gold',
    at: 0
  })

  reconcileMarketCatalog(m)

  const monDef = m.activeCoins.find(c => c.id === 'mon')
  assert.equal(monDef.name, '삼선전자')
  assert.equal(monDef.ticker, 'SMSN')
  assert.equal(monDef.theme, 'semi')
  assert.equal(m.upcoming[0].name, '마이클소프트')
  assert.equal(m.upcoming[0].ticker, 'MSFX')
  assert.equal(m.upcoming[0].replaces, 'mon')
  assert.equal(m.upcoming[0].at, 999)
  assert.equal(m.graveyard[0].name, '카카온')
  assert.equal(m.graveyard[0].ticker, 'KKON')
  assert.equal(m.activeEvent.id, 'semi_export')
  assert.equal(m.activeEvent.theme, 'semi')
  assert.equal(m.activeEvent.themeLabel, '반도체·AI 테마')
  assert.equal(m.activeEvent.title, '반도체 수출 지표 호조')
  assert.equal(m.activeEvent.startedAt, 180)
  assert.equal(m.activeEvent.endsAt, 200)
  assert.equal(monRoom.mult, 1.37)
  assert.equal(monRoom.roundNum, 3)
  assert.deepEqual(monRoom.candles, savedCandles)
  assert.ok(!monRoom.rumor.includes('월요일'))
  assert.ok(!monRoom.feed.find(f => f.id === 'old-rumor').text.includes('월요일'))

  // Also verify retired commodity_safe event & replaced slots (bald, catseat, teamdue) reconcile cleanly.
  m.activeCoins = m.activeCoins.map(c =>
    c.id === 'bald' ? { ...c, ticker: 'SKNX', name: '스카이닉스', theme: 'semi' } : c
  )
  m.upcoming = [
    { ...m.upcoming[0], id: 'catseat', ticker: 'GLDB', name: '골드바', theme: 'commodity', replaces: 'bald', at: 1200 },
    { ...m.upcoming[0], id: 'teamdue', ticker: 'NGAS', name: '네추럴가스', theme: 'commodity', replaces: 'ot', at: 1300 }
  ]
  m.activeEvent = {
    id: 'commodity_safe',
    theme: 'commodity',
    themeLabel: '실물·에너지 테마',
    title: '안전자산 선호 확산',
    effectLabel: '실물·에너지 상승 우세',
    driftBias: 0.004,
    volMult: 1.3,
    startedAt: 220,
    endsAt: 240
  }
  reconcileMarketCatalog(m)

  const baldDef = m.activeCoins.find(c => c.id === 'bald')
  assert.equal(baldDef.name, '에스하닉')
  assert.equal(baldDef.ticker, 'SHNX')
  assert.equal(baldDef.theme, 'semi')
  assert.equal(m.upcoming[0].name, '구골')
  assert.equal(m.upcoming[0].ticker, 'GUGL')
  assert.equal(m.upcoming[0].theme, 'bigtech')
  assert.equal(m.upcoming[1].name, '쏙슬')
  assert.equal(m.upcoming[1].ticker, 'SXLX')
  assert.equal(m.upcoming[1].theme, 'semi')
  assert.equal(m.activeEvent.id, 'bigtech_rally')
  assert.equal(m.activeEvent.theme, 'bigtech')
  assert.equal(m.activeEvent.themeLabel, '빅테크·모빌 테마')
  assert.equal(m.activeEvent.title, '글로벌 빅테크 실적 기대감 확대')
  assert.equal(m.activeEvent.startedAt, 220)
  assert.equal(m.activeEvent.endsAt, 240)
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

test('upgrade a nine-room checkpoint with a failed halt settlement and keep active positions intact', async t => {
  const fx = createFixture(t, { random: () => 0.5 })
  const user = await fx.createGuest()
  await fx.connectWs(user)
  const legacy = createMarket('test', () => 0.5)
  assert.equal(legacy.activeCoins.length, 9)
  legacy.rooms.mon.roundNum = legacy.seasons.mon = 7
  legacy.rooms.mon.mult = 1.23
  legacy.rooms.mon.seed = 1234
  legacy.rooms.mon.room_id = 'mon-7'
  Object.assign(fx.hub.market, legacy)
  delete fx.hub.market.delistPolicy
  fx.hub.market.activeCoins = legacy.activeCoins.map(({ delistable, ...old }) => old)
  for (const coinId of ['mon', 'mint']) {
    const res = await fx.sendApi('orders/open', 'POST', user.cookie,
      { coinId, side:'long', leverage:1, marginBeans:100000 })
    assert.equal(res.status, 200)
  }
  const portfolio = async () => (await fx.sendApi('portfolio','GET',user.cookie)).json()
  const position = (await portfolio()).positions.find(p => p.coinId === 'mon')
  legacy.rooms.mint.rugAtSec = 0
  fx.sql.exec(`CREATE TRIGGER fail_halt BEFORE INSERT ON ledger_entries
    WHEN NEW.type='delist_loss' BEGIN SELECT RAISE(ABORT,'interrupted'); END`)
  await assert.rejects(fx.hub.alarm(), /interrupted/)
  fx.sql.exec('DROP TRIGGER fail_halt')
  const old = structuredClone(fx.hub.market)
  assert.equal(old.rooms.mint.status, 'delisted')
  assert.equal(old.graveyard.length, 1)
  fx.restart()
  assert.deepEqual((await portfolio()).positions, [position])
  const m = fx.hub.market
  assert.equal(m.activeCoins.length, 22)
  assert.equal(m.activeCoins.filter(c => c.delistable).length, 2)
  assert.equal(m.upcoming.length, 2)
  assert.ok(m.upcoming.every(c => c.delistable))
  assert.deepEqual(m.rooms.mon, old.rooms.mon)
  assert.deepEqual(m.graveyard, old.graveyard)
  assert.equal(m.rooms.mint.nextCoinId, 'mint')
  assert.equal(m.rooms.mint.relistAt, old.rooms.mint.relistAt)
  for (let i = 0; i < 10; i++) await fx.hub.alarm()
  fx.restart()
  assert.deepEqual((await portfolio()).positions, [position])
  assert.equal(fx.hub.market.rooms.mint.roundNum, 2)
  assert.equal(fx.hub.market.rooms.mint.status, 'active')
  assert.equal(fx.sql.prepare("SELECT COUNT(*) n FROM ledger_entries WHERE type='delist_loss'").get().n, 1)
  assert.deepEqual(fx.hub.market.graveyard, old.graveyard)
  for (let i = 0; i < 12000; i++) stepMarket(fx.hub.market, 0.1, () => 0.5)
  assert.equal(fx.hub.market.graveyard.length, 31)
  assert.deepEqual(fx.hub.market.graveyard.at(-1), old.graveyard[0])
})

test('22-asset WS envelope sizes and subscribed alarm processing cost', async t => {
  const fx = createFixture(t)
  const user = await fx.createGuest()
  const conn = await fx.connectWs(user)
  const bytes = msg => Buffer.byteLength(JSON.stringify(msg))
  const snap = conn.sent.find(m => m.type === 'market.snapshot')
  assert.equal(snap.payload.coins.filter(c => c.risk === 'high').length, 6)
  assert.equal(snap.payload.coins.filter(c => c.delistable).length, 2)
  assert.ok(snap.payload.upcoming.every(c => c.delistable))
  const res = await fx.sendApi('orders/open','POST',user.cookie,
    { coinId:'mon', side:'long', leverage:1, marginBeans:100000 })
  assert.equal(res.status, 200)
  await conn.sendClient('room.subscribe', { coinId:'mon' })
  const sizes = []
  const start = performance.now()
  for (let i = 0; i < 40; i++) {
    fx.advanceTime(HUB_TICK_MS)
    await fx.hub.alarm()
    const tick = conn.drain().find(m => m.type === 'market.tick')
    assert.equal(tick.payload.coins.length, 22)
    sizes.push(bytes(tick))
  }
  const ms = (performance.now() - start) / sizes.length
  const max = Math.max(...sizes)
  t.diagnostic(`snapshot=${bytes(snap)} B, max tick=${max} B, mean alarm=${ms.toFixed(2)} ms`)
  assert.ok(bytes(snap) < 128 * 1024 && max < 128 * 1024)
})
