import {
  kstTodayKey,
  validateTraderPayload,
  type LeaderboardStats,
  type SubmitTraderResponse,
  type TraderEntry
} from '../src/leaderboard.ts'
import { COIN_BY_ID } from '../src/coins.ts'
import {
  accountRoute,
  authenticateRequest,
  disallowedText,
  queryRoomChatMessages,
  type HubSyncEvent
} from './accounts.ts'
import type { CopyMode } from '../src/copy.ts'
import {
  HUB_INSTANCE_NAME,
  MarketHub,
  ROOM_CHAT_LIMIT,
  type DurableObjectNamespace
} from './marketHub.ts'

export { MarketHub }

interface D1Result<T = Record<string, unknown>> {
  results: T[]
  success: boolean
}

interface D1PreparedStatement {
  bind(...values: unknown[]): D1PreparedStatement
  first<T = Record<string, unknown>>(): Promise<T | null>
  all<T = Record<string, unknown>>(): Promise<D1Result<T>>
  run(): Promise<D1Result>
}

export interface D1Database {
  prepare(query: string): D1PreparedStatement
  batch(statements: D1PreparedStatement[]): Promise<D1Result[]>
}

interface AssetsFetcher {
  fetch(request: Request): Promise<Response>
}

interface Env {
  DB: D1Database
  ASSETS: AssetsFetcher
  COPY_MODE?: CopyMode
  MARKET_HUB?: DurableObjectNamespace
}

type TraderRow = {
  id: string
  day_key: string
  nickname: string
  equity: number
  max_mult: number
  betrayals: number
  bankruptcies: number
  title: string
  updated_at: string
}

const RATE_LIMIT_MAX = 30
const RATE_LIMIT_WINDOW_MS = 60_000
const ipHits = new Map<string, number[]>()

function checkRateLimit(request: Request, bucket = 'score', nowMs = Date.now()): boolean {
  const ip =
    request.headers.get('cf-connecting-ip') ||
    request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
    'unknown'
  const key = bucket + ':' + ip
  const recent = (ipHits.get(key) ?? []).filter(ts => nowMs - ts < RATE_LIMIT_WINDOW_MS)
  if (recent.length >= RATE_LIMIT_MAX) {
    ipHits.set(key, recent)
    return false
  }
  recent.push(nowMs)
  ipHits.set(key, recent)
  if (ipHits.size > 500) {
    for (const [k, v] of ipHits) {
      const f = v.filter(ts => nowMs - ts < RATE_LIMIT_WINDOW_MS)
      if (f.length) ipHits.set(k, f)
      else ipHits.delete(k)
    }
  }
  return true
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store'
    }
  })
}

function mapRow(r: TraderRow): TraderEntry {
  return {
    id: r.id,
    dayKey: r.day_key,
    nickname: disallowedText(r.nickname) ? '익명개미' : r.nickname,
    equity: r.equity,
    maxMult: r.max_mult,
    betrayals: r.betrayals,
    bankruptcies: r.bankruptcies,
    title: disallowedText(r.title) ? '개미' : r.title,
    updatedAt: r.updated_at
  }
}

async function queryStats(db: D1Database, dayKey: string): Promise<LeaderboardStats> {
  const [summary, eqRows, bRows, hRows] = await Promise.all([
    db
      .prepare(`SELECT COUNT(*) AS cnt, AVG(equity) AS avg_eq FROM traders WHERE day_key = ?`)
      .bind(dayKey)
      .first<{ cnt: number | null; avg_eq: number | null }>(),
    db
      .prepare(
        `SELECT * FROM traders WHERE day_key = ? ORDER BY equity DESC, max_mult DESC LIMIT 20`
      )
      .bind(dayKey)
      .all<TraderRow>(),
    db
      .prepare(
        `SELECT * FROM traders WHERE day_key = ? AND betrayals > 0 ORDER BY betrayals DESC, equity DESC LIMIT 10`
      )
      .bind(dayKey)
      .all<TraderRow>(),
    db
      .prepare(
        `SELECT * FROM traders WHERE day_key = ? AND bankruptcies > 0 ORDER BY bankruptcies DESC, equity ASC LIMIT 10`
      )
      .bind(dayKey)
      .all<TraderRow>()
  ])
  const totalTraders = Number(summary?.cnt ?? 0)
  return {
    dayKey,
    totalTraders,
    avgEquity: totalTraders > 0 ? Math.round(Number(summary?.avg_eq ?? 0)) : 0,
    topEquity: (eqRows.results ?? []).map(mapRow),
    topBetrayers: (bRows.results ?? []).map(mapRow),
    topHanRiver: (hRows.results ?? []).map(mapRow),
    source: 'live'
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url)
    if (!url.pathname.startsWith('/api/')) {
      return env.ASSETS.fetch(request)
    }

    if (url.pathname === '/api/stats' && request.method === 'GET') {
      try {
        return json(await queryStats(env.DB, kstTodayKey()))
      } catch {
        return json({ error: 'Database error' }, 500)
      }
    }

    if (url.pathname === '/api/score' && request.method === 'POST') {
      if (!checkRateLimit(request)) return json({ error: 'Too many requests' }, 429)
      let body: unknown
      try {
        body = await request.json()
      } catch {
        return json({ error: 'Invalid JSON' }, 400)
      }
      const validated = validateTraderPayload(body)
      if (!validated.ok) return json({ error: validated.error }, 400)

      const d = validated.data
      const dayKey = kstTodayKey()
      const id = d.id || crypto.randomUUID()
      const nowIso = new Date().toISOString()

      try {
        await env.DB
          .prepare(
            `INSERT INTO traders (id, day_key, nickname, equity, max_mult, betrayals, bankruptcies, title, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
             ON CONFLICT(id) DO UPDATE SET
               day_key = excluded.day_key,
               nickname = excluded.nickname,
               equity = excluded.equity,
               max_mult = excluded.max_mult,
               betrayals = excluded.betrayals,
               bankruptcies = excluded.bankruptcies,
               title = excluded.title,
               updated_at = excluded.updated_at`
          )
          .bind(id, dayKey, d.nickname, d.equity, d.maxMult, d.betrayals, d.bankruptcies, d.title, nowIso)
          .run()

        const [better, stats] = await Promise.all([
          env.DB
            .prepare(
              `SELECT COUNT(*) AS cnt FROM traders
               WHERE day_key = ? AND (equity > ? OR (equity = ? AND max_mult > ?))`
            )
            .bind(dayKey, d.equity, d.equity, d.maxMult)
            .first<{ cnt: number | null }>(),
          queryStats(env.DB, dayKey)
        ])

        const resp: SubmitTraderResponse = {
          id,
          rank: Number(better?.cnt ?? 0) + 1,
          stats
        }
        return json(resp)
      } catch {
        return json({ error: 'Database error' }, 500)
      }
    }

    const copyMode = env.COPY_MODE === 'global' ? 'global' : 'toss'
    if (url.pathname === '/api/health' && request.method === 'GET') {
      return json({ ok: true, copyMode, serverTime: Date.now() })
    }

    if (url.pathname === '/api/ws' && request.method === 'GET') {
      const origin = request.headers.get('origin')
      if (origin && origin !== url.origin) return json({ error: 'Invalid origin' }, 403)
      const user = await authenticateRequest(request, env.DB)
      if (!user) return json({ error: 'Session required' }, 401)
      if (request.headers.get('upgrade')?.toLowerCase() !== 'websocket') {
        return json({ error: 'Upgrade required' }, 426)
      }
      if (!env.MARKET_HUB) return json({ error: 'MarketHub unavailable' }, 503)
      const hub = env.MARKET_HUB.get(env.MARKET_HUB.idFromName(HUB_INSTANCE_NAME))
      const headers = new Headers()
      headers.set('upgrade', 'websocket')
      headers.set('x-antmarket-user-id', user.id)
      headers.set('x-antmarket-public-id', user.publicId)
      headers.set('x-antmarket-nickname', encodeURIComponent(user.nickname))
      headers.set('x-antmarket-copy-mode', copyMode)
      return hub.fetch(new Request('https://market-hub/ws', { method: 'GET', headers }))
    }

    const chatMatch = /^\/api\/chat\/([a-zA-Z0-9_-]{1,32})$/.exec(url.pathname)
    if (chatMatch && request.method === 'GET') {
      try {
        const user = await authenticateRequest(request, env.DB)
        if (!user) return json({ error: 'Session required' }, 401)
        const coinId = chatMatch[1].toLowerCase()
        if (!COIN_BY_ID[coinId]) return json({ error: 'Coin not found' }, 404)
        const messages = await queryRoomChatMessages(env.DB, user.id, coinId, ROOM_CHAT_LIMIT)
        return json({ coinId, messages })
      } catch (error) {
        console.error('Chat fetch failed', error instanceof Error ? error.name : 'Unknown')
        return json({ error: 'Database error' }, 500)
      }
    }

    if (request.method !== 'GET') {
      const origin = request.headers.get('origin')
      if (origin && origin !== url.origin) return json({ error: 'Invalid origin' }, 403)
      if (!checkRateLimit(request, 'account')) return json({ error: 'Too many requests' }, 429)
    }

    const route = request.method + ' ' + url.pathname
    if (['GET /api/missions', 'GET /api/portfolio', 'GET /api/leaderboard', 'POST /api/orders/open',
      'POST /api/orders/close', 'POST /api/wallet/rescue'].includes(route) ||
      /^POST \/api\/missions\/[^/]+\/claim$/.test(route) ||
      /^PATCH \/api\/positions\/[\w-]+\/tpsl$/.test(route)) {
      try {
        const user = await authenticateRequest(request, env.DB)
        if (!user) return json({ error: 'Session required' }, 401)
        if (!env.MARKET_HUB) return json({ error: 'MarketHub unavailable' }, 503)
        const hub = env.MARKET_HUB.get(env.MARKET_HUB.idFromName(HUB_INSTANCE_NAME))
        // workerd can expose an empty POST as a stream. MarketHub parses any body as JSON.
        const body = request.body ? (await request.text()) || undefined : undefined
        if (body && body.length > 4096) return json({ error: 'Invalid payload' }, 413)
        return await hub.fetch('https://market-hub' + url.pathname, {
          method: request.method, headers: { 'x-antmarket-user-id': user.id }, body
        })
      } catch {
        return json({ error: 'Trading unavailable' }, 503)
      }
    }

    const notifyHub = async (event: HubSyncEvent) => {
      if (!env.MARKET_HUB) return
      try {
        const hub = env.MARKET_HUB.get(env.MARKET_HUB.idFromName(HUB_INSTANCE_NAME))
        await hub.fetch('https://market-hub/internal/sync', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(event)
        })
      } catch {
        // Non-fatal: D1 remains the source of truth on reconnect.
      }
    }

    try {
      return await accountRoute(request, env.DB, copyMode, json, notifyHub)
    } catch (error) {
      console.error('Account request failed', error instanceof Error ? error.name : 'Unknown')
      return json({ error: 'Database error' }, 500)
    }
  }
}
