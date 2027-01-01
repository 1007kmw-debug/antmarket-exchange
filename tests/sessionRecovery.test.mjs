import test from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { readFileSync } from 'node:fs'
import worker from '../worker/index.ts'
import { ApiError, bootstrapGuestSession } from '../src/api.ts'

const migrations = ['0001_init', '0002_core_tables'].map(name =>
  readFileSync(new URL(`../migrations/${name}.sql`, import.meta.url), 'utf8'))

let clientNumber = 0

function createDbFixture(t) {
  const ip = '198.51.100.' + ++clientNumber
  const sql = new DatabaseSync(':memory:')
  t.after(() => sql.close())
  for (const migration of migrations) sql.exec(migration)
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
  const send = (path, method = 'GET', cookie = '', data, headers = {}) =>
    worker.fetch(new Request(`https://localhost/api/${path}`, {
      method,
      headers: {
        ...(cookie ? { cookie } : {}),
        'cf-connecting-ip': ip,
        ...(data ? { 'content-type': 'application/json' } : {}),
        ...headers
      },
      body: data ? JSON.stringify(data) : undefined
    }), { DB, COPY_MODE: 'toss' })
  return { sql, send }
}

const sampleAccount = (id = 'pub-1') => ({
  publicId: id,
  nickname: '익명개미',
  cash: 1_000_000,
  copyMode: 'toss'
})

const sampleGuest = (id = 'pub-2', guestId = 'guest-2') => ({
  ...sampleAccount(id),
  guestId,
  sessionToken: 'a'.repeat(64)
})

test('bootstrapGuestSession returns existing account without clearing or reissuing', async () => {
  const calls = []
  const result = await bootstrapGuestSession({
    fetchMe: async () => { calls.push('me'); return sampleAccount('existing') },
    clearSession: async () => { calls.push('clearSession') },
    clearGuestId: () => { calls.push('clearGuestId') },
    createGuestSession: async () => { calls.push('create'); return sampleGuest() }
  })
  assert.deepEqual(calls, ['me'])
  assert.equal(result?.recovered, false)
  assert.equal(result?.account.publicId, 'existing')
})

test('bootstrapGuestSession clears stale credentials before 1-shot reissue on 401', async () => {
  const calls = []
  let savedGuestId = null
  const result = await bootstrapGuestSession({
    fetchMe: async () => { calls.push('me'); throw new ApiError(401, 'Session required') },
    clearSession: async () => { calls.push('clearSession') },
    clearGuestId: () => { calls.push('clearGuestId') },
    createGuestSession: async guestId => {
      calls.push(`create:${String(guestId)}`)
      return sampleGuest('fresh', 'fresh-guest')
    },
    saveGuestId: id => { calls.push(`save:${id}`); savedGuestId = id }
  })
  assert.deepEqual(calls, ['me', 'clearSession', 'clearGuestId', 'create:undefined', 'save:fresh-guest'])
  assert.equal(savedGuestId, 'fresh-guest')
  assert.equal(result?.recovered, true)
  assert.equal(result?.account.publicId, 'fresh')
})

test('bootstrapGuestSession stops after one failed reissue and skips reissue on non-401', async () => {
  let createCalls = 0
  for (const err of [new ApiError(401, 'Session expired'), new ApiError(500, 'Boom'), new Error('Offline')]) {
    createCalls = 0
    const res = await bootstrapGuestSession({
      fetchMe: async () => { throw new ApiError(401, 'Session required') },
      clearSession: async () => {},
      createGuestSession: async () => { createCalls += 1; throw err }
    })
    assert.equal(res, null)
    assert.equal(createCalls, 1)
  }

  let cleared = false
  createCalls = 0
  const offline = await bootstrapGuestSession({
    fetchMe: async () => { throw new ApiError(503, 'Unavailable') },
    clearSession: async () => { cleared = true },
    createGuestSession: async () => { createCalls += 1; return sampleGuest() }
  })
  assert.equal(offline, null)
  assert.equal(cleared, false)
  assert.equal(createCalls, 0)
})

test('end-to-end 401 recovery clears dead cookie and issues a fresh cookie session', async t => {
  const { sql, send } = createDbFixture(t)
  let cookie = ''
  const applyCookie = res => {
    const header = res.headers.get('set-cookie') ?? ''
    if (!header) return
    const pair = header.split(';')[0]
    cookie = /Max-Age=0/i.test(header) ? '' : pair
  }

  const initialRes = await send('session/guest', 'POST', cookie, {})
  assert.equal(initialRes.status, 200)
  applyCookie(initialRes)
  const initial = await initialRes.json()
  assert.ok(cookie)

  sql.exec('DELETE FROM sessions; DELETE FROM wallets; DELETE FROM users;')

  let storedGuestId = initial.guestId
  const result = await bootstrapGuestSession({
    fetchMe: async () => {
      const res = await send('me', 'GET', cookie)
      applyCookie(res)
      if (!res.ok) throw new ApiError(res.status, 'Session required')
      return res.json()
    },
    clearSession: async () => {},
    clearGuestId: () => { storedGuestId = '' },
    saveGuestId: id => { storedGuestId = id },
    createGuestSession: async guestId => {
      assert.equal(guestId, undefined)
      assert.equal(cookie, '')
      const res = await send('session/guest', 'POST', cookie, {})
      applyCookie(res)
      assert.equal(res.status, 200)
      return res.json()
    }
  })

  assert.equal(result?.recovered, true)
  assert.notEqual(result?.account.publicId, initial.publicId)
  assert.ok(storedGuestId)
  assert.ok(cookie)
  const meAfter = await send('me', 'GET', cookie)
  assert.equal(meAfter.status, 200)
  assert.equal((await meAfter.json()).publicId, result.account.publicId)
})

test('end-to-end 401 recovery clears stale AIT bearer token before reissuing', async t => {
  const { sql, send } = createDbFixture(t)
  const initialRes = await send('session/guest', 'POST', '', {})
  assert.equal(initialRes.status, 200)
  const initial = await initialRes.json()
  let token = initial.sessionToken

  sql.exec('DELETE FROM sessions; DELETE FROM wallets; DELETE FROM users;')

  const result = await bootstrapGuestSession({
    fetchMe: async () => {
      const headers = token ? { authorization: 'Bearer ' + token } : {}
      const res = await send('me', 'GET', '', undefined, headers)
      if (!res.ok) throw new ApiError(res.status, 'Session required')
      return res.json()
    },
    clearSession: async () => { token = null },
    createGuestSession: async guestId => {
      assert.equal(guestId, undefined)
      assert.equal(token, null)
      const res = await send('session/guest', 'POST', '', {})
      assert.equal(res.status, 200)
      const next = await res.json()
      token = next.sessionToken
      return next
    }
  })

  assert.equal(result?.recovered, true)
  assert.notEqual(result?.account.publicId, initial.publicId)
  assert.ok(token)
  assert.notEqual(token, initial.sessionToken)
  const meAfter = await send('me', 'GET', '', undefined, { authorization: 'Bearer ' + token })
  assert.equal(meAfter.status, 200)
  assert.equal((await meAfter.json()).publicId, result.account.publicId)
})
