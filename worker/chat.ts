import { ASSET_BADGE_TIERS, CHAT_BADGES, CLUB_THRESHOLD, type BadgeId, type BadgeProfile } from '../src/chatBadges.ts'
import { COIN_BY_ID } from '../src/coins.ts'
import type { MarketState } from '../src/engine.ts'
import { calcServerPositionPnl, calcServerTotalEquity } from '../src/tradingAdapter.ts'
import type { ChatMessageDto, PortfolioSnapshotPayload, PositionCard, TradeReceiptDto } from './contract.ts'
import type { D1Database } from './index.ts'
import type { DurableObjectStorage } from './marketHub.ts'
import { OrderError } from './trading.ts'

export const adminBadgeGrantPath = '/api/admin/badges/grant'

export function authorizedAdminBadgeGrant(request: Request, key?: string): boolean {
  const supplied = request.headers.get('X-Admin-Key')
  if (request.method !== 'POST' || !key?.trim() || !supplied || supplied.length !== key.length) return false
  let mismatch = 0
  for (let i = 0; i < key.length; i++) mismatch |= supplied.charCodeAt(i) ^ key.charCodeAt(i)
  return mismatch === 0
}

export type ChatMeta = {
  badgeId: BadgeId | null
  holdingSide: 'long' | 'short' | null
  positionCard: PositionCard | null
  likeCount: number
}

const MAX_ASSET_THRESHOLD = ASSET_BADGE_TIERS[ASSET_BADGE_TIERS.length - 1].threshold
const ALL_ASSET_BADGES: BadgeId[] = ASSET_BADGE_TIERS.map(t => t.id)
const unlockedAssetBadges = (equity: number): BadgeId[] =>
  ASSET_BADGE_TIERS.filter(tier => equity >= tier.threshold).map(tier => tier.id)

const metaKey = (id: string) => `chat-meta:${id}` as const
const likeKey = (id: string, user: string) => `chat-like:${id}:${user}`
const profileKey = (user: string) => `chat-profile:${user}` as const
const emptyMeta: ChatMeta = { badgeId: null, holdingSide: null, positionCard: null, likeCount: 0 }

export class Chat {
  private storage: DurableObjectStorage
  private market: MarketState
  private db: D1Database
  private tracking = new Map<string, PortfolioSnapshotPayload>()
  private pendingAwards = new Map<string, Set<BadgeId>>()

  constructor(storage: DurableObjectStorage, market: MarketState, db: D1Database) {
    this.storage = storage
    this.market = market
    this.db = db
  }

  private queueAwards(user: string, badges: BadgeId[]) {
    if (!badges.length) return
    let set = this.pendingAwards.get(user)
    if (!set) {
      set = new Set()
      this.pendingAwards.set(user, set)
    }
    for (const badge of badges) set.add(badge)
  }

  async profile(user: string): Promise<BadgeProfile> {
    return await this.storage.get(profileKey(user)) ?? { unlockedBadges: [], equippedBadge: null }
  }

  async award(user: string, badges: BadgeId[]) {
    const profile = await this.profile(user)
    const unlocked = new Set([...profile.unlockedBadges, ...badges])
    if (unlocked.size === profile.unlockedBadges.length) return
    await this.storage.put(profileKey(user), { ...profile, unlockedBadges: [...unlocked] })
  }

  async equip(user: string, id: unknown) {
    const profile = await this.profile(user)
    const badge = CHAT_BADGES.find(b => b.id === id)
    if (id !== null && (!badge || !profile.unlockedBadges.includes(badge.id))) {
      throw new OrderError('해금한 뱃지만 장착할 수 있어요.')
    }
    profile.equippedBadge = badge?.id ?? null
    await this.storage.put(profileKey(user), profile)
    return profile
  }

  async adminGrant(user: string, mode: 'unlock_all' | 'reset'): Promise<BadgeProfile> {
    if (mode === 'reset') {
      this.pendingAwards.delete(user)
      await this.storage.transaction(async tx => {
        await tx.delete(profileKey(user))
      })
      return { unlockedBadges: [], equippedBadge: null }
    }
    const profile = await this.profile(user)
    const next: BadgeProfile = {
      unlockedBadges: CHAT_BADGES.map(b => b.id),
      equippedBadge: profile.equippedBadge
    }
    await this.storage.put(profileKey(user), next)
    return next
  }

  private mark = (id: string) => {
    const room = this.market.rooms[id]
    return room.settlement?.lastTradingPrice ?? room.mult * COIN_BY_ID[id].basePrice
  }

  // League rewards refresh the trading cache. Batch cash-only checks instead
  // of loading one wallet per voter when a prediction settles.
  async afterRewards(users: string[], snapshot: (user: string) => Promise<PortfolioSnapshotPayload>) {
    for (let i = 0; i < users.length; i += 80) {
      const ids = users.slice(i, i + 80)
      const rows = await this.db.prepare(`SELECT w.user_id AS id, w.cash FROM wallets w
        WHERE w.user_id IN (${ids.map(() => '?').join(',')}) AND (w.cash>=? OR EXISTS
          (SELECT 1 FROM user_positions p WHERE p.user_id=w.user_id AND p.status='open'))`)
        .bind(...ids, CLUB_THRESHOLD).all<{ id: string; cash: number }>()
      for (const { id, cash } of rows.results) {
        if (cash >= MAX_ASSET_THRESHOLD) {
          this.tracking.delete(id)
          this.queueAwards(id, ALL_ASSET_BADGES)
        } else this.track(id, await snapshot(id))
      }
    }
    await this.flush()
  }

  resetTracking() {
    this.tracking.clear()
  }

  // Only open portfolios need revaluation. No database reads on price ticks.
  track(user: string, snapshot: PortfolioSnapshotPayload) {
    if (snapshot.positions.length) this.tracking.set(user, snapshot)
    else this.tracking.delete(user)
    this.evaluate(user, snapshot)
  }

  private evaluate(user: string, snapshot: PortfolioSnapshotPayload) {
    const equity = calcServerTotalEquity(snapshot.wallet, snapshot.positions, this.mark).totalEquity
    this.queueAwards(user, unlockedAssetBadges(equity))
    if (equity >= MAX_ASSET_THRESHOLD) this.tracking.delete(user)
  }

  revalue() {
    for (const [user, snapshot] of this.tracking) this.evaluate(user, snapshot)
  }

  async flush() {
    for (const [user, badges] of this.pendingAwards) {
      await this.award(user, [...badges])
      this.pendingAwards.delete(user)
    }
  }

  async metadata(user: string, coinId: string, season: number, positions: PortfolioSnapshotPayload['positions'],
    attach: boolean, now: number): Promise<ChatMeta> {
    const pos = positions.find(p => p.coinId === coinId && p.season === season)
    const { equippedBadge } = await this.profile(user)
    const meta = { ...emptyMeta, badgeId: equippedBadge, holdingSide: pos?.side ?? null }
    if (!attach) return meta
    const coinName = COIN_BY_ID[coinId]?.name ?? coinId
    if (pos) {
      const { pnl, pnlPct } = calcServerPositionPnl(pos, this.mark(coinId))
      meta.positionCard = { status: 'open', coinId, coinName, season, side: pos.side, leverage: pos.leverage,
        pnl, returnPct: pnlPct, asOf: now }
    } else {
      const row = await this.db.prepare(`SELECT meta_json FROM ledger_entries
        WHERE user_id=? AND coin_id=? AND season=? AND type IN
        ('close','tp','sl','liquidation','delist_shield','delist_loss','delist_short')
        ORDER BY created_at DESC, rowid DESC LIMIT 1`).bind(user, coinId, season).first<{ meta_json: string }>()
      const receipt: TradeReceiptDto | undefined = row && JSON.parse(row.meta_json).receipt
      if (!receipt?.side || !receipt.leverage || receipt.marginBeans <= 0 ||
        receipt.coinId !== coinId || receipt.season !== season) throw new OrderError('인증할 포지션이 없어요.')
      meta.positionCard = { status: 'closed', coinId, coinName, season, side: receipt.side, leverage: receipt.leverage,
        pnl: receipt.realizedPnl, returnPct: receipt.realizedPnl / receipt.marginBeans * 100, asOf: receipt.createdAt }
    }
    return meta
  }

  save(id: string, meta: ChatMeta) {
    return this.storage.put(metaKey(id), meta)
  }

  async decorate(user: string, messages: ChatMessageDto[]) {
    if (!messages.length) return messages
    // Two keys per message, at most 50 messages per room snapshot.
    const data = await this.storage.get(messages.flatMap(m => [metaKey(m.id), likeKey(m.id, user)]))
    return messages.map(m => ({ ...m, ...((data.get(metaKey(m.id)) as ChatMeta | undefined) ?? emptyMeta),
      liked: data.has(likeKey(m.id, user)) }))
  }

  toggle(user: string, id: string) {
    return this.storage.transaction(async tx => {
      const key = likeKey(id, user)
      const liked = !(await tx.get(key))
      const meta = (await tx.get(metaKey(id)) as ChatMeta | undefined) ?? emptyMeta
      const likeCount = Math.max(0, meta.likeCount + (liked ? 1 : -1))
      if (liked) await tx.put(key, true)
      else await tx.delete(key)
      await tx.put(metaKey(id), { ...meta, likeCount })
      return { liked, likeCount }
    })
  }
}
