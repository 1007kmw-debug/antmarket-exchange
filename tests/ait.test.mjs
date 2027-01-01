import test from 'node:test'
import assert from 'node:assert/strict'
import { createFixture } from './hubFixture.mjs'
import { aitOrigins } from '../src/aitConfig.ts'

test('AIT preflight accepts only exact HTTPS origins, methods and headers', async t => {
  const fx = createFixture(t)
  const preflight = (origin, method = 'PATCH', headers = 'Authorization, Content-Type') =>
    fx.sendApi('me/profile', 'OPTIONS', '', undefined, {
      origin, 'access-control-request-method': method, 'access-control-request-headers': headers
    })
  for (const origin of aitOrigins) {
    const res = await preflight(origin)
    assert.equal(res.status, 204)
    assert.equal(res.headers.get('access-control-allow-origin'), origin)
    assert.equal(res.headers.get('vary'), 'Origin')
  }
  const [origin] = aitOrigins
  for (const bad of ['null', origin + '.invalid', origin.replace('https:', 'http:'), 'https://other.apps.tossmini.com']) {
    assert.equal((await preflight(bad)).status, 403)
    assert.equal((await fx.sendApi('ws', 'GET', '', undefined, { origin: bad, upgrade: 'websocket' })).status, 403)
  }
  assert.equal((await preflight(origin, 'TRACE')).status, 403)
  assert.equal((await preflight(origin, 'GET', 'x-antmarket-user-id')).status, 403)
})

test('AIT reopens the same portfolio, missions and graveyard without third-party cookies', async t => {
  const fx = createFixture(t, { random: () => 0.5 })
  const origin = aitOrigins[1]
  const guest = await fx.sendApi('session/guest', 'POST', '', {}, { origin })
  assert.equal(guest.headers.get('set-cookie'), null)
  const { publicId, sessionToken } = await guest.json()
  const cookie = 'antmarket_session=' + sessionToken
  assert.equal((await fx.sendApi('me', 'GET', cookie, undefined, { origin })).status, 401)
  assert.equal((await fx.sendApi('ws', 'GET', cookie, undefined, { origin, upgrade: 'websocket' })).status, 401)
  const call = async (path, data) => {
    const res = await fx.sendApi(path, data ? 'POST' : 'GET', '', data, {
      origin, authorization: 'Bearer ' + sessionToken
    })
    assert.equal(res.headers.get('access-control-allow-origin'), origin)
    assert.equal(res.status, 200)
    return res.json()
  }
  const connect = () => fx.connectWs({ cookie: '' }, {
    origin, 'sec-websocket-protocol': 'antmarket, session.' + sessionToken
  })
  const first = await connect()
  assert.equal(first.protocol, 'antmarket')
  await call('orders/open', { coinId: 'mon', side: 'long', leverage: 1, marginBeans: 100000 })
  const bus = fx.hub.market.rooms.latebus
  bus.rugAtSec = bus.phaseElapsed + 0.5
  fx.advanceTime(2000)
  await fx.hub.alarm()
  const before = await call('portfolio')
  const daily = await call('missions')
  assert.equal(before.positions.length, 1)
  assert.ok(daily.missions.length)
  await first.close()
  assert.equal((await call('me')).publicId, publicId)
  const second = await connect()
  const snapshot = type => second.sent.find(msg => msg.type === type).payload
  assert.equal(snapshot('session.ready').publicId, publicId)
  assert.ok(snapshot('market.snapshot').graveyard.some(g => g.coinId === 'latebus'))
  const after = await call('portfolio')
  assert.deepEqual(after.wallet, before.wallet)
  assert.deepEqual(after.positions, before.positions)
  assert.deepEqual((await call('missions')).missions, daily.missions)
})
