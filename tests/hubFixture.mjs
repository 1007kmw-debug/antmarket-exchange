import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { readFileSync } from 'node:fs'
import worker from '../worker/index.ts'
import { MarketHub } from '../worker/marketHub.ts'
const migrations = ['0001_init', '0002_core_tables', '0003_trading_ledger', '0004_daily_missions'].map(name =>
  readFileSync(new URL(`../migrations/${name}.sql`, import.meta.url), 'utf8'))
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

export function createFixture(t, options = {}) {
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
  let calls = 0
  let seed = 1337
  const rng = options.random ?? (() => {
    seed = (seed * 1664525 + 1013904223) >>> 0
    return seed / 0x100000000
  })

  const socketEntries = new Set()
  let scheduledAlarm = null
  let lastCreatedServer = null
  const checkpoints = new Map()
  const ctx = {
    storage: {
      transaction: async run => {
        const staged = structuredClone(checkpoints)
        const result = await run({
          get: async key => staged.get(key),
          put: async (key, value) => { staged.set(key, value) },
          delete: async key => staged.delete(key)
        })
        checkpoints.clear()
        for (const [key, value] of staged) checkpoints.set(key, value)
        return result
      },
      get: async key => structuredClone(Array.isArray(key)
        ? new Map(key.filter(k => checkpoints.has(k)).map(k => [k, checkpoints.get(k)]))
        : checkpoints.get(key)),
      put: async (key, value) => { checkpoints.set(key, structuredClone(value)) },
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

  const createHub = () => new MarketHub(ctx, { DB, COPY_MODE: 'toss', ADMIN_RESET_KEY: options.adminKey }, {
    now: () => nowMs,
    random: () => { calls++; return rng() },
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

  let hub = createHub()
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
      { DB, COPY_MODE: 'toss', MARKET_HUB, ADMIN_RESET_KEY: options.adminKey }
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

  const connectWs = async (user, headers = {}) => {
    const res = await sendApi('ws', 'GET', user.cookie, undefined, { upgrade: 'websocket', ...headers })
    assert.equal(res.status, 101)
    const handle = lastCreatedServer
    return {
      protocol: res.headers.get("sec-websocket-protocol"),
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
    get hub() { return hub },
    checkpoint: key => ctx.storage.get(key),
    restart() { hub = createHub() },
    sendApi,
    createGuest,
    connectWs,
    getNow: () => nowMs,
    randomCalls: () => calls,
    advanceTime: ms => {
      nowMs += ms
    },
    getAlarm: () => scheduledAlarm
  }
}
