import { COIN_POOL, type CoinDef, type CoinTheme } from './coins.ts'
import { calcRefChangePct, getCoinRefPrice } from './dailyOpen.ts'
import type { MarketState } from './engine.ts'

export type ThemeFilter = 'all' | CoinTheme | 'ultra'
export type MapSort = 'default' | 'range' | 'rise' | 'fall'
const CATALOG_ORDER = new Map(COIN_POOL.map((coin, index) => [coin.id, index]))
export type Quote = {
  coin: CoinDef
  price: number
  pct: number
  history: number[]
  volatility: number
  trading: boolean
  halted: boolean
}

// Mean absolute return per sample. Each room has at most 28 sparkline samples.
export function volatility(history: number[]) {
  let total = 0
  let count = 0
  for (let i = 1; i < history.length; i++) {
    const change = history[i] / history[i - 1] - 1
    if (!Number.isFinite(change)) continue
    total += Math.abs(change)
    count++
  }
  return count ? 100 * total / count : 0
}

export function marketQuotes(m: MarketState): Quote[] {
  const quotes: Quote[] = []
  for (const coin of m.activeCoins) {
    const room = m.rooms[coin.id]
    if (!room) continue
    // The summary multiplier updates even when this room's candles are unsubscribed.
    const halted = room.status !== 'active'
    const trading = !halted && room.phase === 'flying'
    const mult = trading ? room.mult : 1
    if (!Number.isFinite(mult) || mult <= 0) continue
    const refPrice = getCoinRefPrice(m, coin.id, coin.basePrice)
    const price = trading ? mult * coin.basePrice : refPrice
    const pct = trading ? calcRefChangePct(price, refPrice) : 0
    quotes.push({
      coin, trading, halted, price, pct,
      history: room.sparkline, volatility: volatility(room.sparkline)
    })
  }
  return quotes
}

export function sortTiles(quotes: Quote[], theme: ThemeFilter, sort: MapSort) {
  const filtered = quotes.filter(({ coin }) => theme === 'all' ||
    (theme === 'ultra' ? coin.delistable : coin.theme === theme))
  if (sort === 'default') {
    return filtered.sort(
      (a, b) =>
        Number(a.halted) - Number(b.halted) ||
        (CATALOG_ORDER.get(a.coin.id) ?? Infinity) - (CATALOG_ORDER.get(b.coin.id) ?? Infinity)
    )
  }
  const rank = (pct: number) => sort === 'range' ? Math.abs(pct) : sort === 'rise' ? pct : -pct
  return filtered.sort((a, b) => Number(a.halted) - Number(b.halted) || rank(b.pct) - rank(a.pct))
}

export type MapOrderState = {
  sort: MapSort
  pinnedIds: string[] | null
}

export const INITIAL_MAP_ORDER: MapOrderState = { sort: 'default', pinnedIds: null }

export function snapshotTileOrder(quotes: Quote[], sort: Exclude<MapSort, 'default'>): string[] {
  return sortTiles(quotes, 'all', sort).map(q => q.coin.id)
}

export function selectMapSort(quotes: Quote[], nextSort: MapSort): MapOrderState {
  if (nextSort === 'default') return INITIAL_MAP_ORDER
  return { sort: nextSort, pinnedIds: snapshotTileOrder(quotes, nextSort) }
}

export function refreshMapSort(state: MapOrderState, quotes: Quote[]): MapOrderState {
  if (state.sort === 'default') return state
  return { sort: state.sort, pinnedIds: snapshotTileOrder(quotes, state.sort) }
}

export function reconcilePinnedIds(
  quotes: Quote[],
  sort: MapSort,
  pinnedIds: readonly string[] | null
): string[] | null {
  if (sort === 'default') return null
  if (!pinnedIds) return snapshotTileOrder(quotes, sort)
  const liveIds = new Set(quotes.map(q => q.coin.id))
  const kept = pinnedIds.filter(id => liveIds.has(id))
  const seen = new Set(kept)
  const added = quotes.filter(q => !seen.has(q.coin.id))
  if (kept.length === pinnedIds.length && added.length === 0) {
    return pinnedIds as string[]
  }
  const sortedAdded = added.length ? sortTiles(added, 'all', sort).map(q => q.coin.id) : []
  return [...kept, ...sortedAdded]
}

export function resolveMapTiles(
  quotes: Quote[],
  theme: ThemeFilter,
  sort: MapSort,
  pinnedIds: readonly string[] | null
): Quote[] {
  if (sort === 'default' || !pinnedIds) return sortTiles(quotes, theme, sort)
  const filtered = quotes.filter(({ coin }) => theme === 'all' ||
    (theme === 'ultra' ? coin.delistable : coin.theme === theme))
  const byId = new Map(filtered.map(q => [q.coin.id, q]))
  const pinned: Quote[] = []
  const seen = new Set<string>()
  for (const id of pinnedIds) {
    const q = byId.get(id)
    if (q) {
      pinned.push(q)
      seen.add(id)
    }
  }
  const added = filtered.filter(q => !seen.has(q.coin.id))
  return added.length ? [...pinned, ...sortTiles(added, theme, sort)] : pinned
}

export function beastIndex(quotes: Pick<Quote, 'pct' | 'volatility'>[]) {
  let up = 0
  let down = 0
  let count = 0
  let intensity = 0
  let noise = 0
  for (const { pct, volatility } of quotes) {
    if (!Number.isFinite(pct)) continue
    count++
    if (pct >= 0.05) up++
    if (pct <= -0.05) down++
    // Cap each contribution at the map's endpoints so one spike cannot dominate.
    intensity += Math.max(-1, Math.min(1, pct / 6))
    if (Number.isFinite(volatility)) noise += Math.max(0, volatility)
  }
  const n = count || 1
  const breadth = (up - down) / n
  const direction = 0.6 * breadth + 0.4 * intensity / n
  // Amplify a directional consensus as volatility rises, keeping a balanced market neutral.
  const score = Math.round(50 + direction * (40 + 10 * Math.min(1, noise / n)))
  const label = score < 20 ? '극단적 공포' : score < 40 ? '공포' : score <= 60 ? '중립'
    : score <= 80 ? '탐욕' : '야수 과열'
  return { score, label, up, down, count }
}

export type BigMove = {
  id: string
  ticker: string
  at: number
  label: string
  detail: string
  pct: number
}

// Session-only observations. Keep collecting when the user leaves the home tab.
export class MoveLog {
  rows: BigMove[] = []
  private waves = new Map<string, number>()
  private lastJump = new Map<string, number>()
  private liquidations = new Map<string, string>()

  observe(m: MarketState, now: number) {
    const added: BigMove[] = []
    for (const { id, ticker, basePrice } of m.activeCoins) {
      const room = m.rooms[id]
      if (!room || room.phase !== 'flying' || room.status !== 'active') continue
      const wave = room.activeWave
      const key = id + ':' + room.roundNum
      if (wave && this.waves.get(id) !== wave.movePct) {
        this.waves.set(id, wave.movePct)
        this.lastJump.set(id, now)
        const short = wave.kind === 'shortSqueeze'
        added.push({
          id: key + ':wave:' + now, ticker, at: now - Math.max(0, m.nowSec - wave.startedAt) * 1000,
          label: short ? '스퀴즈' : '투매', detail: short ? '숏 스퀴즈 발생' : '롱 투매 발생',
          pct: wave.movePct
        })
      }
      if (!wave) {
        this.waves.delete(id)
        const base = room.sparkline.at(-11)
        const pct = base && base > 0 ? (room.mult / base - 1) * 100 : 0
        if (Math.abs(pct) >= 4 && now - (this.lastJump.get(id) ?? -Infinity) >= 5000) {
          this.lastJump.set(id, now)
          added.push({ id: key + ':jump:' + now, ticker, at: now, label: pct > 0 ? '급등' : '급락',
            detail: '최근 10구간 변동', pct })
        }
      }
      const latest = room.liquidations[0]
      if (!latest || latest.id === this.liquidations.get(id)) continue
      for (const liq of room.liquidations) {
        if (liq.id === this.liquidations.get(id)) break
        const refPrice = getCoinRefPrice(m, id, basePrice)
        added.push({
          id: key + ':liq:' + liq.id, ticker, at: now - Math.max(0, m.nowSec - liq.at) * 1000,
          label: '청산', detail: (liq.side === 'short' ? '숏' : '롱') + ' 청산 · 기준가 대비',
          pct: calcRefChangePct(liq.price, refPrice)
        })
      }
      this.liquidations.set(id, latest.id)
    }
    if (added.length) {
      this.rows = [...added, ...this.rows].sort((a, b) => b.at - a.at).slice(0, 30)
    }
  }
}
