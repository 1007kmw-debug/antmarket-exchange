import type { BadgeId } from '../src/chatBadges.ts'
import { COIN_BY_ID } from '../src/coins.ts'
import { kst09SessionDay } from '../src/dailyOpen.ts'
import { INITIAL_SEED, type MarketState } from '../src/engine.ts'
import { kstTodayKey } from '../src/leaderboard.ts'
import { calcLeveragedPnl, type Leverage } from '../src/leverage.ts'
import { disallowedText } from './accounts.ts'
import type { D1Database } from './index.ts'
import { OrderError } from './trading.ts'

export const resetPath = '/api/admin/reset-league'

export function authorizedReset(request: Request, key?: string) {
  const supplied = request.headers.get('X-Admin-Reset-Key')
  if (request.method !== 'POST' || !key?.trim() || !supplied || supplied.length !== key.length) return false
  let mismatch = 0
  for (let i = 0; i < key.length; i++) mismatch |= supplied.charCodeAt(i) ^ key.charCodeAt(i)
  return mismatch === 0
}

export const leagueRoutes = new Set([
  'GET /api/rankings', 'GET /api/contest/current', 'POST /api/contest/join',
  'GET /api/prediction/today', 'POST /api/prediction/vote',
  'POST /api/duel/create', 'POST /api/duel/join', 'GET /api/duel/mine',
  'GET /api/referral/me', 'POST /api/referral/redeem'
])

const DAY = 86400000
const tiers = ['daily', 'weekly', 'monthly'] as const
type Tier = typeof tiers[number]
const rewards: Record<Tier, [number, number, number]> = {
  daily: [1_000_000, 500_000, 300_000],
  weekly: [5_000_000, 2_500_000, 1_000_000],
  monthly: [20_000_000, 10_000_000, 5_000_000]
}
const joinRewards: Record<Tier, number> = {
  daily: 50_000,
  weekly: 150_000,
  monthly: 300_000
}
const INVITE = 1_000_000
const INVITE_CAP = 20
const HIT = 100_000
const HIT_STEP = 50_000
const HIT_MAX = 300_000
const predictionReward = (priorStreak: number) =>
  Math.min(HIT_MAX, HIT + Math.max(0, priorStreak) * HIT_STEP)
type Vote = 'long' | 'short'
type Mark = { asset: number; hits: number; at: number; offset?: number }
type Player = { id: string; publicId: string; nickname: string; asset: number }
type Duel = {
  code: string
  endsAt: number
  starts: Map<string, Mark>
  final?: Map<string, Mark>
}
type Payment = { id: string; user: string; beans: number; at: number; badges?: BadgeId[] }
type Outcome = { day: string; direction: Vote | 'flat'; price: number; bonus: number; vote: Vote }
export type LeagueState = {
  day: string
  close: number
  predictionDay?: string
  predictionClose?: number
  coinId: string
  reference: number
  votes: Map<string, Vote>
  streaks: Map<string, number>
  results: Map<string, Outcome>
  hits: Map<string, number>
  today: Map<string, Mark>
  month: Map<string, Mark>
  // Preserve the monthly map and champion from existing league-v1 checkpoints.
  contest: Map<string, Mark>
  dailyContest?: Map<string, Mark>
  weeklyContest?: Map<string, Mark>
  winners?: Partial<Record<Tier, string[]>>
  champion?: string
  duels: Map<string, Duel>
  mine: Map<string, string>
  invites: Map<string, string>
  owners: Map<string, string>
  inviteCounts?: Map<string, number>
  redeemed: Set<string>
  pending: Payment[]
}

function check(ok: unknown, message: string): asserts ok {
  if (!ok) throw new OrderError(message)
}

function predDayOf(s: LeagueState) {
  return s.predictionDay ?? s.day
}

function predCloseOf(s: LeagueState) {
  return s.predictionClose ?? s.close
}

function kstDayWindow(now: number) {
  const day = kstTodayKey(now)
  return { day, close: Date.parse(day + 'T00:00:00+09:00') + DAY }
}

function predictionRound(m: MarketState, now: number) {
  const predictionDay = kst09SessionDay(now)
  const predictionClose = Date.parse(predictionDay + 'T00:00:00Z') + DAY
  const pool = m.activeCoins.filter(c => !c.delistable)
  const coin = pool[Math.floor(predictionClose / DAY) % pool.length]
  return { predictionDay, predictionClose, coinId: coin.id, reference: coin.basePrice * m.rooms[coin.id].mult }
}

function monthEnd(day: string) {
  const date = new Date(day)
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 1, -9)
}

function parseTier(value: unknown): Tier {
  if (value === undefined) return 'monthly'
  check(value === 'daily' || value === 'weekly' || value === 'monthly', '대회 기간을 확인해 주세요.')
  return value
}

function entrants(s: LeagueState, tier: Tier) {
  if (tier === 'daily') return s.dailyContest ??= new Map()
  if (tier === 'weekly') return s.weeklyContest ??= new Map()
  return s.contest
}

function contestEnd(s: LeagueState, tier: Tier) {
  if (tier === 'daily') return s.close
  // s.day is already a Korean calendar date. Count midnight boundaries up to Monday.
  if (tier === 'weekly') return s.close + (7 - new Date(s.day).getUTCDay()) % 7 * DAY
  return monthEnd(s.day)
}

function codeFor(s: LeagueState) {
  for (let i = 0; i < 32; i++) {
    const code = crypto.randomUUID().slice(0, 6).toUpperCase()
    if (!s.owners.has(code) && !s.duels.has(code)) return code
  }
  throw new OrderError('잠시 후 다시 시도해 주세요.')
}

function inputCode(value: unknown) {
  check(typeof value === 'string' && /^[a-z0-9]{6}$/i.test(value.trim()), '여섯 자리 코드를 확인해 주세요.')
  return value.trim().toUpperCase()
}

function mark(player: Player, hits: Map<string, number>, at: number): Mark {
  return { asset: player.asset, hits: hits.get(player.id) ?? 0, at }
}

function changes(start: Mark, end: Mark) {
  const profit = end.asset - start.asset - (start.offset ?? 0)
  return { profit, returnRate: start.asset > 0 ? profit / start.asset * 100 : 0,
    prediction: end.hits - start.hits, asset: end.asset, startAsset: start.asset }
}

type PositionRow = Player & {
  coin: string | null; side: 'long' | 'short'; margin: number; entry: number; leverage: Leverage
}

// Called only inside MarketHub's serialized queue. Wallets and open positions
// are read in the same D1 statement, against the same in-memory market marks.
export class League {
  state?: LeagueState
  private schedule?: { state: LeagueState; at: number }
  private db: D1Database
  private market: MarketState
  private save: (s: LeagueState) => Promise<void>
  private award: (user: string, badges: BadgeId[]) => Promise<void>
  private notify: (users: string[]) => Promise<void>

  constructor(db: D1Database, market: MarketState, save: (s: LeagueState) => Promise<void>,
    notify: (users: string[]) => Promise<void>, award: League['award']) {
    this.award = award
    this.db = db
    this.market = market
    this.save = save
    this.notify = notify
  }

  clear() {
    this.state = undefined
    this.schedule = undefined
  }

  private async players(user?: string, tradedSince?: number) {
    // Closed positions persist. A position carried into the window counts even
    // when there was no new order and its marked return is exactly zero.
    const filter = user ? 'WHERE u.id=?' : tradedSince == null ? '' : `WHERE EXISTS (
      SELECT 1 FROM user_positions h WHERE h.user_id=u.id
        AND (h.status='open' OR h.closed_at>=?)
    )`
    const query = this.db.prepare(`SELECT u.id,u.public_id AS publicId,u.nickname,w.cash AS asset,
      p.coin_id AS coin,p.side,p.margin_beans AS margin,p.entry_price AS entry,p.leverage
      FROM wallets w JOIN users u ON w.user_id=u.id LEFT JOIN user_positions p
      ON p.user_id=u.id AND p.status='open' ${filter}`)
    const rows = await query.bind(...(user ? [user] : tradedSince == null ? [] : [tradedSince])).all<PositionRow>()
    const players = new Map<string, Player>()
    for (const r of rows.results) {
      if (!players.has(r.id)) players.set(r.id, { id: r.id, publicId: r.publicId,
        nickname: disallowedText(r.nickname) ? '익명야수' : r.nickname, asset: r.asset })
      if (!r.coin) continue
      const room = this.market.rooms[r.coin]
      const price = room.settlement?.lastTradingPrice ?? room.mult * COIN_BY_ID[r.coin].basePrice
      players.get(r.id)!.asset += r.margin + calcLeveragedPnl(r.side, r.margin, r.entry, price, r.leverage)
    }
    return players
  }

  private async init(now: number) {
    const start = new Map<string, Mark>()
    for (const p of (await this.players()).values()) start.set(p.id, { asset: p.asset, at: now, hits: 0 })
    const state: LeagueState = {
      ...kstDayWindow(now), ...predictionRound(this.market, now), today: start, month: start, contest: new Map(), votes: new Map(),
      streaks: new Map(), results: new Map(), hits: new Map(), duels: new Map(), mine: new Map(),
      invites: new Map(), owners: new Map(), redeemed: new Set(), pending: []
    }
    await this.save(state)
    this.state = state
    return state
  }

  get deadline() {
    const s = this.state
    if (!s) return Infinity
    if (this.schedule?.state === s) return this.schedule.at
    let next = Math.min(s.close, predCloseOf(s))
    for (const duel of s.duels.values()) if (!duel.final) next = Math.min(next, duel.endsAt)
    this.schedule = { state: s, at: next }
    return next
  }

  // Persist decisions before transferring beans. A retry after a crash can
  // replay this outbox: the ledger ID guards both writes in the D1 transaction.
  private async flush(s: LeagueState) {
    if (!s.pending.length) return
    for (let i = 0; i < s.pending.length; i += 30) {
      await this.db.batch(s.pending.slice(i, i + 30).flatMap(({ user, beans, id, at }) => [
        this.db.prepare(`UPDATE wallets SET cash=cash+?,version=version+1,updated_at=?
          WHERE user_id=? AND NOT EXISTS (SELECT 1 FROM ledger_entries WHERE id=?)`)
          .bind(beans, new Date(at).toISOString(), user, id),
        this.db.prepare(`INSERT INTO ledger_entries(id,user_id,type,amount_delta,balance_after,meta_json,created_at)
          SELECT ?,user_id,'mission_reward',?,cash,?,? FROM wallets
          WHERE user_id=? AND NOT EXISTS (SELECT 1 FROM ledger_entries WHERE id=?)`)
          .bind(id, beans, JSON.stringify({ bonus: id.split(':')[1] }), at, user, id)
      ]))
    }
    // Badge grants are idempotent and replay with the same settlement outbox.
    for (const p of s.pending) if (p.badges) await this.award(p.user, p.badges)
    await this.notify([...new Set(s.pending.map(p => p.user))])
    s.pending = []
    await this.save(s)
  }

  async advance(now: number) {
    const s = this.state
    if (!s) return
    if (s.predictionDay == null || s.predictionClose == null) {
      if (s.votes.size === 0) Object.assign(s, predictionRound(this.market, now))
      else { s.predictionDay = s.day; s.predictionClose = s.close }
      this.schedule = undefined
      await this.save(s)
    }
    if (s.pending.length) await this.flush(s)
    if (now < this.deadline) return
    this.schedule = undefined
    const players = await this.players()
    const marks = new Map<string, Mark>()
    for (const p of players.values()) marks.set(p.id, mark(p, s.hits, now))
    for (const duel of s.duels.values()) {
      if (duel.final || duel.endsAt > now) continue
      duel.final = new Map()
      for (const user of duel.starts.keys()) duel.final.set(user, marks.get(user)!)
    }
    const predClose = predCloseOf(s)
    if (now >= predClose) {
      const predDay = predDayOf(s)
      const nextPred = predictionRound(this.market, now)
      const price = this.market.rooms[s.coinId].mult * COIN_BY_ID[s.coinId].basePrice
      const direction = price === s.reference ? 'flat' : price > s.reference ? 'long' : 'short'
      const streaks = new Map<string, number>()
      for (const [user, vote] of s.votes) {
        let bonus = 0
        if (direction === vote) {
          const prevStreak = s.streaks.get(user) ?? 0
          const streak = prevStreak + 1
          streaks.set(user, streak)
          s.hits.set(user, (s.hits.get(user) ?? 0) + 1)
          bonus = predictionReward(prevStreak)
          s.pending.push({ user, id: 'league:vote:' + predDay + ':' + user, at: predClose, beans: bonus,
            badges: streak >= 3 ? ['streak_3'] : undefined })
        }
        s.results.set(user, { day: predDay, direction, price, vote, bonus })
      }
      s.streaks = now >= predClose + DAY ? new Map() : streaks
      s.votes.clear()
      Object.assign(s, nextPred)
    }
    if (now >= s.close) {
      const nextDay = kstDayWindow(now)
      s.today = marks
      // Use one pre-payment market snapshot for all simultaneous finishes.
      const winners = s.winners ??= {}
      for (const tier of tiers) {
        const at = contestEnd(s, tier)
        if (now < at) continue
        const starts = entrants(s, tier)
        const podium = this.board(s, players, '', 'contest', tier, 'return', now).rankings.slice(0, 3)
        winners[tier] = podium.map(row => row.publicId)
        for (const row of podium) {
          const winner = [...players.values()].find(p => p.publicId === row.publicId)!
          s.pending.push({ user: winner.id, id: `league:contest:${tier}:${at}:${row.rank}`,
            at, beans: rewards[tier][row.rank - 1],
            badges: row.rank === 1 ? ['contest_top3', `${tier}_1st`] : ['contest_top3'] })
        }
        starts.clear()
        if (tier === 'monthly') {
          s.month = marks
          s.champion = podium[0]?.publicId
        }
      }
      Object.assign(s, nextDay)
    }
    await this.save(s)
    await this.flush(s)
  }

  private board(s: LeagueState, players: Map<string, Player>, user: string, scope: string,
    period: string, metric: string, now: number) {
    // Older clients only had the monthly contest and used general ranking periods.
    const legacy = ['today', 'month', 'all'].includes(period)
    const tier = scope === 'contest' ? parseTier(legacy ? 'monthly' : period) : null
    check(['all', 'contest', 'friends'].includes(scope) && (tier || legacy)
      && ['return', 'profit', 'prediction', 'asset'].includes(metric), '순위 조건을 확인해 주세요.')
    const duel = s.duels.get(s.mine.get(user) ?? '')
    const starts = tier ? entrants(s, tier) : scope === 'friends' ? duel?.starts : undefined
    // A finished duel always shows its sealed result, even after another KST rollover.
    const baseline = tier || (scope === 'friends' && duel?.final) ? undefined :
      period === 'today' ? s.today : period === 'month' ? s.month : undefined
    const votingSince = period === 'today' ? predDayOf(s) : period === 'month' ? s.day.slice(0, 7) + '-01' : ''
    const rows = []
    for (const p of players.values()) {
      if (scope === 'all' && metric === 'prediction' && !s.votes.has(p.id)) {
        // results holds the last settled vote, including misses and ties.
        const last = s.results.get(p.id)
        if (!last || last.day < votingSince) continue
      }
      const joined = starts?.get(p.id)
      if (scope !== 'all' && !joined) continue
      const end = scope === 'friends' && duel?.final ? duel.final.get(p.id)! : mark(p, s.hits, now)
      const ref = baseline?.get(p.id)
      const start = ref && ref.at <= end.at && (!joined || ref.at > joined.at) ? ref :
        joined ?? { asset: INITIAL_SEED, hits: 0, at: 0 }
      const stats = changes(start, end)
      const value = metric === 'return' ? stats.returnRate : metric === 'asset' ? stats.asset :
        metric === 'profit' ? stats.profit : stats.prediction
      rows.push({ publicId: p.publicId, nickname: p.nickname, self: p.id === user, ...stats, value })
    }
    rows.sort((a, b) => b.value - a.value || a.publicId.localeCompare(b.publicId))
    const ranked = rows.map((row, i) => ({ ...row, rank: i + 1 }))
    const close = tier ? contestEnd(s, tier) : scope === 'friends' ? duel?.endsAt : period === 'month'
      ? monthEnd(s.day) : period === 'today' ? (metric === 'prediction' ? predCloseOf(s) : s.close) : undefined
    const endsAt = !tier && period === 'today' && close && !(scope === 'all' && metric === 'prediction')
      ? Math.min(close, s.close) : close ?? null
    return { tier, rankings: ranked.slice(0, 20), me: ranked.find(r => r.self) ?? null, participants: rows.length,
      endsAt, serverTime: now, remainingMs: endsAt == null ? null : Math.max(0, endsAt - now) }
  }

  async request(user: string, url: URL, data: Record<string, unknown>, now: number) {
    const s = this.state ?? await this.init(now)
    const path = url.pathname
    const q = url.searchParams
    if (path === '/api/rankings') {
      const scope = q.get('scope') ?? 'all'
      const period = q.get('period') ?? 'today'
      const metric = q.get('metric') ?? 'return'
      const since = period === 'today' ? s.close - DAY : period === 'month'
        ? Date.parse(s.day.slice(0, 7) + '-01T00:00:00+09:00') : 0
      const players = scope === 'all' && metric !== 'prediction' ? await this.players(undefined, since) : await this.players()
      return this.board(s, players, user, scope, period, metric, now)
    }
    if (path.startsWith('/api/prediction/')) {
      const predDay = predDayOf(s)
      const predClose = predCloseOf(s)
      if (path.endsWith('/vote')) {
        check(data.day === undefined || data.day === predDay, '새 회차가 시작됐어요.')
        check(!s.votes.has(user), '이미 선택했어요.')
        const side = data.side
        check(side === 'long' || side === 'short', '방향을 선택해 주세요.')
        s.votes.set(user, side)
        await this.save(s)
      }
      const coin = COIN_BY_ID[s.coinId]
      const total = s.votes.size
      const longs = [...s.votes.values()].filter(v => v === 'long').length
      const longPct = total ? Math.round(100 * longs / total) : 50
      const streak = s.streaks.get(user) ?? 0
      return { day: predDay, endsAt: predClose, remainingMs: Math.max(0, predClose - now), coinId: coin.id, name: coin.name,
        reference: s.reference, price: coin.basePrice * this.market.rooms[coin.id].mult,
        participants: total, longPct, shortPct: 100 - longPct, choice: s.votes.get(user) ?? null,
        streak, reward: predictionReward(streak), previous: s.results.get(user) ?? null }
    }
    if (path.startsWith('/api/referral/')) {
      const counts = s.inviteCounts ??= new Map()
      if (path.endsWith('/redeem')) {
        const owner = s.owners.get(inputCode(data.code))
        check(owner && owner !== user, '다른 야수의 초대 코드를 확인해 주세요.')
        check(!s.redeemed.has(user), '이미 초대 코드를 등록했어요.')
        s.redeemed.add(user)
        s.pending.push({ user, beans: INVITE, id: 'league:invite:' + user + ':' + user, at: now })
        const count = counts.get(owner) ?? 0
        if (count < INVITE_CAP) {
          counts.set(owner, count + 1)
          s.pending.push({ user: owner, beans: INVITE, id: 'league:invite:' + user + ':' + owner, at: now })
        }
      }
      if (!s.invites.has(user)) {
        const code = codeFor(s)
        s.invites.set(user, code)
        s.owners.set(code, user)
        await this.save(s)
      } else if (s.pending.length) await this.save(s)
      await this.flush(s)
      return {
        code: s.invites.get(user)!,
        redeemed: s.redeemed.has(user),
        reward: INVITE,
        inviteCount: counts.get(user) ?? 0,
        inviteCap: INVITE_CAP
      }
    }
    if (path === '/api/duel/mine' && !s.mine.has(user)) return { status: 'none' }
    const p = (await this.players(user)).get(user)
    check(p, '기본 계좌를 확인해 주세요.')
    const current = mark(p, s.hits, now)
    if (path.startsWith('/api/contest/')) {
      const joining = path.endsWith('/join')
      const tier = parseTier(joining ? data.tier : q.get('tier') ?? undefined)
      let latest = current
      if (joining) {
        const starts = entrants(s, tier)
        check(!starts.has(user), '이미 참가했어요.')
        check(current.asset > 0, '보유 콩을 확인해 주세요.')
        const bonus = joinRewards[tier]
        const endsAt = contestEnd(s, tier)
        latest = { ...current, asset: current.asset + bonus }
        starts.set(user, latest)
        for (const other of tiers) {
          if (other === tier) continue
          const prev = entrants(s, other).get(user)
          if (prev) prev.offset = (prev.offset ?? 0) + bonus
        }
        const activeDuel = s.duels.get(s.mine.get(user) ?? '')
        if (activeDuel && !activeDuel.final) {
          const duelStart = activeDuel.starts.get(user)
          if (duelStart) duelStart.offset = (duelStart.offset ?? 0) + bonus
        }
        s.pending.push({ user, beans: bonus, id: `league:join:${tier}:${endsAt}:${user}`, at: now })
        await this.save(s)
        await this.flush(s)
      }
      const summaries = tiers.map(track => {
        const starts = entrants(s, track)
        const start = starts.get(user)
        const previous = s.winners?.[track] ?? (track === 'monthly' && s.champion ? [s.champion] : [])
        const place = previous.indexOf(p.publicId) + 1
        return { tier: track, participants: starts.size, endsAt: contestEnd(s, track),
          rewards: rewards[track], reward: rewards[track][0], joinReward: joinRewards[track], joined: !!start,
          stats: start ? changes(start, latest) : null, champion: place === 1, previousRank: place || null }
      })
      return { month: s.day.slice(0, 7), ...summaries.find(entry => entry.tier === tier), tiers: summaries }
    }
    let duel = s.duels.get(s.mine.get(user) ?? '')
    if (path !== '/api/duel/mine') {
      const previous = duel
      check(!duel || duel.final, '이미 열린 대결이 있어요.')
      check(current.asset > 0, '보유 콩을 확인해 주세요.')
      if (path.endsWith('/create')) {
        duel = { code: codeFor(s), endsAt: now + DAY, starts: new Map([[user, current]]) }
        s.duels.set(duel.code, duel)
      } else {
        const target = s.duels.get(inputCode(data.code))
        check(target && !target.final && target.starts.size === 1 && !target.starts.has(user), '입장 가능한 대결 코드를 확인해 주세요.')
        const host = target.starts.keys().next().value!
        const hostPlayer = (await this.players(host)).get(host)
        check(hostPlayer, '대결 상대를 확인해 주세요.')
        const hostMark = mark(hostPlayer, s.hits, now)
        check(hostMark.asset > 0, '상대의 보유 콩이 부족해요.')
        target.starts.set(host, hostMark)
        target.starts.set(user, current)
        target.endsAt = now + DAY
        duel = target
      }
      this.schedule = undefined
      s.mine.set(user, duel.code)
      if (previous && [...previous.starts.keys()].every(id => s.mine.get(id) !== previous.code)) {
        s.duels.delete(previous.code)
      }
      await this.save(s)
    }
    return duel ? { code: duel.code, endsAt: duel.endsAt, participants: duel.starts.size,
      status: duel.final ? 'finished' : duel.starts.size === 1 ? 'waiting' : 'active',
      stats: changes(duel.starts.get(user)!, duel.final?.get(user) ?? current) } : { status: 'none' }
  }
}
