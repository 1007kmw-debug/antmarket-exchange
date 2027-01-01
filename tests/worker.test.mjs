import test from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { readFileSync } from 'node:fs'
import worker from '../worker/index.ts'

const migrations = ['0001_init', '0002_core_tables'].map(name =>
  readFileSync(new URL(`../migrations/${name}.sql`, import.meta.url), 'utf8'))

let clientNumber = 0

// Run the actual migration and Worker queries against isolated, in-memory SQLite.
function fixture(t) {
  const ip = '192.0.2.' + ++clientNumber
  const sql = new DatabaseSync(':memory:')
  t.after(() => sql.close())
  for (const migration of migrations) sql.exec(migration)
  sql.exec(migrations[1])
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
        const results = statements.map(statement => statement.run())
        sql.exec('COMMIT')
        return results
      } catch (error) {
        sql.exec('ROLLBACK')
        throw error
      }
    }
  }
  const send = (path, method = 'GET', cookie = '', data, headers = {}, scheme = 'https') =>
    worker.fetch(new Request(`${scheme}://localhost/api/${path}`, {
      method, headers: { cookie, 'cf-connecting-ip': ip, ...headers }, body: JSON.stringify(data)
    }), { DB, COPY_MODE: 'toss' })
  const guest = async (guestId, current = '', scheme) => {
    const res = await send('session/guest', 'POST', current, { guestId }, {}, scheme)
    assert.equal(res.status, 200)
    const cookie = res.headers.get('set-cookie')
    return { ...await res.json(), cookie: cookie.split(';')[0], attributes: cookie }
  }
  return { sql, send, guest }
}

test('health, anonymous access and existing leaderboard routes', async t => {
  const { send } = fixture(t)
  const health = await (await send('health')).json()
  assert.equal(health.ok, true)
  assert.equal(health.copyMode, 'toss')
  assert.ok(Number.isSafeInteger(health.serverTime))
  assert.equal((await send('me')).status, 401)
  assert.equal((await send('me/blocks')).status, 401)
  assert.equal((await send('chat/reports', 'POST')).status, 401)
  assert.equal((await send('session/guest', 'POST', '', {}, { origin: 'https://elsewhere.invalid' })).status, 403)
  assert.equal((await send('score', 'POST', '', {
    nickname: '먹튀', title: '조건 주문', equity: 1000000, maxMult: 1, betrayals: 0, bankruptcies: 0
  })).status, 200)
  const stats = await (await send('stats')).json()
  assert.equal(stats.totalTraders, 1)
  assert.equal(stats.topEquity[0].nickname, '익명개미')
  assert.equal(stats.topEquity[0].title, '개미')
})

test('guest session cookie, token hash, bearer auth and expiry', async t => {
  const { send, guest, sql } = fixture(t)
  const a = await guest()
  assert.ok(a.guestId && a.publicId && a.sessionToken)
  assert.equal(a.cash, 1000000)
  assert.match(a.attributes, /HttpOnly; SameSite=Lax;.*Secure/)
  assert.doesNotMatch((await guest(undefined, '', 'http')).attributes, /Secure/)
  assert.equal(sql.prepare('SELECT count(*) AS n FROM sessions WHERE token_hash=?').get(a.sessionToken).n, 0)
  const me = await send('me', 'GET', '', undefined, { authorization: 'Bearer ' + a.sessionToken })
  assert.deepEqual(await me.json(), { publicId: a.publicId, nickname: '익명개미', cash: a.cash, copyMode: 'toss' })
  sql.exec("UPDATE sessions SET expires_at='2000-01-01T00:00:00.000Z'")
  assert.equal((await send('me', 'GET', a.cookie)).status, 401)
})

test('guest renewal rotates token without resetting cash or trusting guestId alone', async t => {
  const { send, guest, sql } = fixture(t)
  const a = await guest('guest-42')
  sql.exec('UPDATE wallets SET cash=37')
  assert.equal((await send('session/guest', 'POST', '', { guestId: a.guestId })).status, 401)
  assert.equal((await send('session/guest', 'POST', a.cookie, { guestId: 'other' })).status, 403)
  const b = await guest(a.guestId, a.cookie)
  assert.equal(b.publicId, a.publicId)
  assert.equal(b.cash, 37)
  assert.notEqual(b.sessionToken, a.sessionToken)
  assert.equal((await send('me', 'GET', a.cookie)).status, 401)
  assert.equal((await guest(undefined, b.cookie)).cash, 37)
  for (const table of ['wallets', 'users', 'sessions']) {
    assert.equal(sql.prepare('SELECT count(*) AS n FROM ' + table).get().n, 1)
  }
})

test('profile enforces nickname length, normalization and filtered terms', async t => {
  const { send, guest } = fixture(t)
  const a = await guest()
  const patch = nickname => send('me/profile', 'PATCH', a.cookie, { nickname })
  for (const name of [' ', 'a'.repeat(13), 'ＫＲＷ', '배 팅', '조건 주문', '먹튀', '주주', 5]) {
    assert.equal((await patch(name)).status, 400)
  }
  assert.equal((await patch('a'.repeat(12))).status, 200)
  assert.equal((await patch('  개미   대장 ')).status, 200)
  assert.equal((await (await send('me', 'GET', a.cookie)).json()).nickname, '개미 대장')
})

test('blocks are private, idempotent, reversible and reject self', async t => {
  const { guest, send } = fixture(t)
  const a = await guest()
  const b = await guest()
  const list = async user => (await (await send('me/blocks', 'GET', user.cookie)).json()).blocks
  const change = (target, method) => send('me/blocks/' + target, method, a.cookie)
  assert.equal((await change(a.publicId, 'PUT')).status, 400)
  assert.equal((await change('unknown', 'PUT')).status, 404)
  for (let i = 0; i < 2; i++) assert.equal((await change(b.publicId, 'PUT')).status, 200)
  assert.deepEqual(await list(a), [{ publicId: b.publicId, nickname: b.nickname }])
  assert.deepEqual(await list(b), [])
  assert.equal((await change(b.publicId, 'DELETE')).status, 200)
  assert.deepEqual(await list(a), [])
})

test('reports check message, reason and uniqueness per reporter', async t => {
  const { guest, send, sql } = fixture(t)
  const a = await guest()
  const b = await guest()
  const report = (user, reason) => send('chat/reports', 'POST', user.cookie, { messageId: 'msg-1', reason })
  assert.equal((await report(a, 'spam')).status, 404)
  sql.exec(`INSERT INTO chat_messages(id,coin_id,season,sender_id,sender_nickname,text,created_at)
    VALUES ('msg-1','mon',1,'bot','bot','example',0)`)
  assert.equal((await report(a, 'invalid')).status, 400)
  assert.equal((await report(a, 'spam')).status, 201)
  assert.equal((await report(a, 'abuse')).status, 409)
  assert.equal((await report(b, 'spam')).status, 201)
  assert.equal(sql.prepare('SELECT count(*) AS n FROM chat_reports').get().n, 2)
})

test('expired or deleted session cookie is cleared on 401 while bearer auth sets no cookie', async t => {
  const { send, guest, sql } = fixture(t)
  const a = await guest()
  sql.exec('DELETE FROM sessions; DELETE FROM wallets; DELETE FROM users;')

  const meRes = await send('me', 'GET', a.cookie)
  assert.equal(meRes.status, 401)
  assert.match(meRes.headers.get('set-cookie') ?? '', /^antmarket_session=; Path=\/api; HttpOnly; SameSite=Lax; Max-Age=0; Secure$/)

  const guestRes = await send('session/guest', 'POST', a.cookie, {})
  assert.equal(guestRes.status, 401)
  assert.match(guestRes.headers.get('set-cookie') ?? '', /^antmarket_session=; Path=\/api; HttpOnly; SameSite=Lax; Max-Age=0; Secure$/)

  const reissued = await guest()
  assert.notEqual(reissued.publicId, a.publicId)
  assert.equal((await send('me', 'GET', reissued.cookie)).status, 200)

  const bearerRes = await send('me', 'GET', a.cookie, undefined, { authorization: 'Bearer ' + a.sessionToken })
  assert.equal(bearerRes.status, 401)
  assert.equal(bearerRes.headers.get('set-cookie'), null)
})
