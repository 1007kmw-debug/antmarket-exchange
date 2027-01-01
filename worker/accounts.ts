import { NICKNAME_MAX_LEN } from '../src/leaderboard.ts'
import type { CopyMode } from '../src/copy.ts'
import type { D1Database } from './index.ts'
import {
  REPORT_REASONS,
  type Account,
  type ChatMessageDto,
  type GuestSession,
  type PublicSide,
  type PublicUser
} from './contract.ts'

type Reply = (body: unknown, status?: number) => Response
export type AuthenticatedUser = PublicUser & { id: string; guestId: string; cash: number }
export type HubSyncEvent =
  | { type: 'block.add'; userId: string; blockedPublicId: string }
  | { type: 'block.remove'; userId: string; blockedPublicId: string }
  | { type: 'report.add'; userId: string; messageId: string }
  | { type: 'profile.update'; userId: string; nickname: string }
type User = AuthenticatedUser
const COOKIE = 'antmarket_session'

function hasSessionCookie(req: Request) {
  return Boolean(
    req.headers.get('cookie')?.split(';').map(c => c.trim())
      .some(c => c.startsWith(COOKIE + '='))
  )
}

function clearExpiredCookie(req: Request, response: Response) {
  if (!req.headers.has('authorization') && hasSessionCookie(req)) {
    const secure = new URL(req.url).protocol === 'https:' ? '; Secure' : ''
    response.headers.set(
      'Set-Cookie',
      `${COOKIE}=; Path=/api; HttpOnly; SameSite=Lax; Max-Age=0${secure}`
    )
  }
  return response
}
const TTL = 30 * 24 * 60 * 60
const ID = /^[A-Za-z0-9_-]{1,128}$/
const encoder = new TextEncoder()

function hex(bytes: Uint8Array) {
  return Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('')
}

async function hash(token: string) {
  return hex(new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(token))))
}

function readToken(req: Request) {
  const auth = req.headers.get('authorization')
  if (auth) return /^Bearer ([a-f0-9]{64})$/i.exec(auth)?.[1]
  const cookie = req.headers.get('cookie')?.split(';').map(c => c.trim())
    .find(c => c.startsWith(COOKIE + '='))?.slice(COOKIE.length + 1)
  return cookie && /^[a-f0-9]{64}$/.test(cookie) ? cookie : undefined
}

async function body(req: Request): Promise<Record<string, unknown> | null> {
  if (!req.body) return {}
  const value: unknown = await req.json().catch(() => null)
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown> : null
}

// Legacy leaderboard rows can contain text supplied before profile validation.
export function disallowedText(value: string) {
  const name = value.normalize('NFKC').replace(/\p{Cf}/gu, '')
  const compact = name.replace(/[\s\p{P}\p{S}]/gu, '')
  const banned = /krw|rugpull|만원|배팅|한강|폐지줍기|러그풀|먹튀|구매하기|판매하기|내주식|조건주문|주식모으기|주주|지난정규장보다|찌라시|작전주|흑우|숏충이|급락기원단|커뮤니티|tossface|tossproductsans|씨발|시발|병신|개새끼/i
  return banned.test(compact) || compact === '원' || /\d원/u.test(compact) || /(?:^|\s)원(?:$|\s)/u.test(name)
}

function nickname(raw: unknown) {
  if (typeof raw !== 'string') return null
  const name = raw.normalize('NFKC').replace(/\s+/gu, ' ').trim()
  if (!name || Array.from(name).length > NICKNAME_MAX_LEN || /[<>\p{Cc}\p{Cf}]/u.test(name)) return null
  if (disallowedText(name)) return null
  return name
}

function profile(user: User, copyMode: CopyMode): Account {
  return { publicId: user.publicId, nickname: user.nickname, cash: user.cash, copyMode }
}

async function issueGuest(req: Request, db: D1Database, mode: CopyMode, json: Reply,
  user: User | null, previousHash: string | null) {
  const data = await body(req)
  if (!data || (data.guestId !== undefined &&
    (typeof data.guestId !== 'string' || !ID.test(data.guestId)))) {
    return json({ error: 'Invalid guest ID' }, 400)
  }
  if (user && data.guestId !== undefined && data.guestId !== user.guestId) {
    return json({ error: 'Session mismatch' }, 403)
  }
  const guestId = user?.guestId ?? (data.guestId as string | undefined) ?? crypto.randomUUID()
  const sessionToken = hex(crypto.getRandomValues(new Uint8Array(32)))
  const digest = await hash(sessionToken)
  const now = new Date().toISOString()
  const expires = new Date(Date.now() + TTL * 1000).toISOString()
  const sessionId = crypto.randomUUID()

  if (user) {
    // Rotate only the session that proved ownership, keeping other devices independent.
    const rotated = await db.prepare(
      'UPDATE sessions SET id=?, token_hash=?, expires_at=?, created_at=? WHERE token_hash=? AND expires_at>? RETURNING id'
    ).bind(sessionId, digest, expires, now, previousHash, now).first()
    if (!rotated) return json({ error: 'Session expired' }, 401)
  } else {
    const id = crypto.randomUUID()
    // Only the winning insert can create a wallet and session for this fresh internal ID.
    await db.batch([
      db.prepare(`INSERT INTO users (id, guest_id, public_id, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?) ON CONFLICT(guest_id) DO NOTHING`)
        .bind(id, guestId, crypto.randomUUID(), now, now),
      db.prepare('INSERT INTO wallets (user_id, updated_at) SELECT id, ? FROM users WHERE id=?')
        .bind(now, id),
      db.prepare(`INSERT INTO sessions (id, user_id, token_hash, expires_at, created_at)
        SELECT ?, id, ?, ?, ? FROM users WHERE id=?`).bind(sessionId, digest, expires, now, id)
    ])
    user = await authenticated(db, digest)
    if (!user) return json({ error: 'Session required' }, 401)
  }

  const result: GuestSession = { ...profile(user, mode), guestId, sessionToken }
  const response = json(result)
  const secure = new URL(req.url).protocol === 'https:' ? '; Secure' : ''
  response.headers.set('Set-Cookie',
    `${COOKIE}=${sessionToken}; Path=/api; HttpOnly; SameSite=Lax; Max-Age=${TTL}${secure}`)
  return response
}

function authenticated(db: D1Database, digest: string) {
  return db.prepare(`SELECT u.id, u.guest_id AS guestId, u.public_id AS publicId, u.nickname, COALESCE(w.cash,0) AS cash
    FROM sessions s JOIN users u ON u.id=s.user_id LEFT JOIN wallets w ON w.user_id=u.id
    WHERE s.token_hash=? AND s.expires_at>?`).bind(digest, new Date().toISOString()).first<User>()
}

export async function authenticateRequest(req: Request, db: D1Database): Promise<AuthenticatedUser | null> {
  const token = readToken(req)
  if (!token) return null
  return authenticated(db, await hash(token))
}

export async function queryBlockedPublicIds(db: D1Database, userId: string): Promise<string[]> {
  const res = await db.prepare(
    `SELECT u.public_id AS publicId
     FROM user_blocks b JOIN users u ON u.id = b.blocked_user_id
     WHERE b.user_id = ?`
  ).bind(userId).all<{ publicId: string }>()
  return (res.results ?? []).map(r => r.publicId)
}

export async function queryReportedMessageIds(db: D1Database, userId: string): Promise<string[]> {
  const res = await db.prepare(
    `SELECT message_id AS messageId FROM chat_reports WHERE reporter_id = ?`
  ).bind(userId).all<{ messageId: string }>()
  return (res.results ?? []).map(r => r.messageId)
}

type ChatRow = {
  id: string
  coinId: string
  season: number
  senderId: string
  senderNickname: string
  senderSide: string | null
  text: string
  createdAt: number
}

export async function queryRoomChatMessages(
  db: D1Database,
  userId: string,
  coinId: string,
  limit = 50
): Promise<ChatMessageDto[]> {
  const safeLimit = Math.max(1, Math.min(100, Math.floor(limit)))
  const res = await db.prepare(
    `SELECT m.id, m.coin_id AS coinId, m.season, m.sender_id AS senderId,
            m.sender_nickname AS senderNickname, m.sender_side AS senderSide,
            m.text, m.created_at AS createdAt
     FROM chat_messages m
     WHERE m.coin_id = ? AND m.status = 'active'
       AND NOT EXISTS (
         SELECT 1 FROM user_blocks b
         JOIN users bu ON bu.id = b.blocked_user_id
         WHERE b.user_id = ? AND (bu.public_id = m.sender_id OR bu.id = m.sender_id)
       )
       AND NOT EXISTS (
         SELECT 1 FROM chat_reports r
         WHERE r.reporter_id = ? AND r.message_id = m.id
       )
     ORDER BY m.created_at DESC, m.id DESC
     LIMIT ?`
  ).bind(coinId, userId, userId, safeLimit).all<ChatRow>()
  return (res.results ?? []).reverse().map(row => {
    const senderSide: PublicSide | undefined =
      row.senderSide === 'long' || row.senderSide === 'short' ? row.senderSide : undefined
    return {
      id: row.id,
      coinId: row.coinId,
      season: Number(row.season),
      senderId: row.senderId,
      senderNickname: row.senderNickname,
      ...(senderSide ? { senderSide } : {}),
      text: row.text,
      createdAt: Number(row.createdAt)
    }
  })
}

export async function accountRoute(
  req: Request,
  db: D1Database,
  mode: CopyMode,
  json: Reply,
  onSync?: (event: HubSyncEvent) => Promise<void> | void
) {
  const path = new URL(req.url).pathname
  const route = req.method + ' ' + path
  const block = /^\/api\/me\/blocks\/([a-zA-Z0-9_-]{1,128})$/.exec(path)
  const blocks = block && (req.method === 'PUT' || req.method === 'DELETE')
  if (!blocks && !['POST /api/session/guest', 'GET /api/me', 'PATCH /api/me/profile',
    'GET /api/me/blocks', 'POST /api/chat/reports'].includes(route)) {
    return json({ error: 'Not found' }, 404)
  }

  const token = readToken(req)
  const digest = token ? await hash(token) : null
  const user = digest ? await authenticated(db, digest) : null
  if (route === 'POST /api/session/guest') {
    if (!user && (token || req.headers.has('authorization'))) return clearExpiredCookie(req, json({ error: 'Session expired' }, 401))
    return issueGuest(req, db, mode, json, user, digest)
  }
  if (!user) return clearExpiredCookie(req, json({ error: 'Session required' }, 401))
  if (route === 'GET /api/me') return json(profile(user, mode))

  const now = new Date().toISOString()
  if (route === 'PATCH /api/me/profile') {
    const name = nickname((await body(req))?.nickname)
    if (!name) return json({ error: '사용할 수 없는 닉네임입니다. 1~12자로 입력해 주세요.' }, 400)
    await db.prepare('UPDATE users SET nickname=?, updated_at=? WHERE id=?').bind(name, now, user.id).run()
    await onSync?.({ type: 'profile.update', userId: user.id, nickname: name })
    return json(profile({ ...user, nickname: name }, mode))
  }
  if (route === 'GET /api/me/blocks') {
    const list = await db.prepare(`SELECT u.public_id AS publicId, u.nickname
      FROM user_blocks b JOIN users u ON u.id=b.blocked_user_id
      WHERE b.user_id=? ORDER BY b.created_at DESC, u.public_id`).bind(user.id).all<PublicUser>()
    return json({ blocks: list.results })
  }
  if (blocks) {
    if (block[1] === user.publicId) return json({ error: '자신은 차단할 수 없습니다.' }, 400)
    const target = await db.prepare('SELECT id FROM users WHERE public_id=?').bind(block[1]).first<{ id: string }>()
    if (!target) return json({ error: 'User not found' }, 404)
    if (req.method === 'PUT') {
      await db.prepare(`INSERT INTO user_blocks (user_id, blocked_user_id, created_at)
        VALUES (?, ?, ?) ON CONFLICT(user_id, blocked_user_id) DO NOTHING`).bind(user.id, target.id, now).run()
      await onSync?.({ type: 'block.add', userId: user.id, blockedPublicId: block[1] })
    } else {
      await db.prepare('DELETE FROM user_blocks WHERE user_id=? AND blocked_user_id=?').bind(user.id, target.id).run()
      await onSync?.({ type: 'block.remove', userId: user.id, blockedPublicId: block[1] })
    }
    return json({ ok: true })
  }

  const data = await body(req)
  if (!data || typeof data.messageId !== 'string' || !ID.test(data.messageId) ||
    !REPORT_REASONS.some(reason => reason === data.reason)) {
    return json({ error: 'Invalid report' }, 400)
  }
  const message = await db.prepare('SELECT sender_id FROM chat_messages WHERE id=?')
    .bind(data.messageId).first<{ sender_id: string }>()
  if (!message) return json({ error: 'Message not found' }, 404)
  if (message.sender_id === user.id || message.sender_id === user.publicId) {
    return json({ error: 'Cannot report own message' }, 400)
  }
  const inserted = await db.prepare(`INSERT INTO chat_reports (id, message_id, reporter_id, reason, created_at)
    VALUES (?, ?, ?, ?, ?) ON CONFLICT(message_id, reporter_id) DO NOTHING RETURNING id`)
    .bind(crypto.randomUUID(), data.messageId, user.id, data.reason, now).first()
  if (inserted) {
    await onSync?.({ type: 'report.add', userId: user.id, messageId: data.messageId })
  }
  return inserted ? json({ ok: true }, 201) : json({ error: 'Already reported' }, 409)
}
