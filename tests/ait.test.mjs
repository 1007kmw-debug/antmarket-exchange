import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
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

test('AIT keeps room back button visible, handles backEvent, and reserves Toss top-right capsule clearance', () => {
  const appSrc = readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8')
  const baseCss = readFileSync(new URL('../src/styles/base.css', import.meta.url), 'utf8')
  const navCss = readFileSync(new URL('../src/styles/navigation.css', import.meta.url), 'utf8')
  const tourCss = readFileSync(new URL('../src/styles/guideTour.css', import.meta.url), 'utf8')

  assert.match(appSrc, /data-ait=\{isAit \? 'true' : undefined\}/)
  assert.equal(appSrc.includes('!isAit && selectedCoin'), false)
  assert.equal(appSrc.includes('{selectedCoin && ('), true)
  assert.match(appSrc, /else if \(selectedCoinId\)\s*\{\s*closeAllSheets\(\)\s*clearSurvivalBanner\(\)\s*lastHeroPriceRef\.current = null\s*setSelectedCoinId\(null\)/)
  assert.match(appSrc, /useEffect\(\(\) => subscribeBack\(\(\) => back\.current\(\)\), \[\]\)/)

  assert.match(baseCss, /\.top-header\s*\{[^}]*padding:\s*max\(6px,\s*env\(safe-area-inset-top\)\)\s+10px\s+6px;/)
  const aitHeaderMatch = baseCss.match(/\.app-shell\[data-ait='true'\]\s+\.top-header\s*\{[^}]*padding:\s*[^;]*?\s+(\d+)px\s+6px\s+8px;/)
  assert.ok(aitHeaderMatch, 'expected AIT top-header padding-right override')
  assert.ok(Number(aitHeaderMatch[1]) >= 108, `expected padding-right >= 108px, got ${aitHeaderMatch[1]}px`)

  const aitBackMatch = baseCss.match(/\.app-shell\[data-ait='true'\]\s+\.back-btn\s*\{([^}]*)\}/)
  assert.ok(aitBackMatch, 'expected AIT back-btn touch target override')
  const minW = aitBackMatch[1].match(/min-width:\s*(\d+)px/)
  const minH = aitBackMatch[1].match(/min-height:\s*(\d+)px/)
  assert.ok(minW && Number(minW[1]) >= 40 && Number(minW[1]) <= 44, 'back-btn min-width must be 40-44px')
  assert.ok(minH && Number(minH[1]) >= 40 && Number(minH[1]) <= 44, 'back-btn min-height must be 40-44px')

  assert.match(navCss, /\.app-shell\[data-ait='true'\]\s+\.settings-popover\s*\{/)
  assert.match(navCss, /\.app-shell\[data-ait='true'\]\s+\.liq-float-wrap\s*\{/)
  assert.match(tourCss, /\.app-shell\[data-ait='true'\]\s+\.tour-bar\s*\{[^}]*116px/)
})
