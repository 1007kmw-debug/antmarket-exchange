import { COIN_BY_ID } from '../src/coins.ts'
import { INITIAL_SEED, RESCUE_DURATION_SEC, completeRescue, type MarketState, type RoomState } from '../src/engine.ts'
import { calcLeveragedPnl, calcLiquidationPrice, crossesLiquidation, isLeverage } from '../src/leverage.ts'
import { disallowedText } from './accounts.ts'
import type { D1Database } from './index.ts'
import type { Flow } from './marketDynamics.ts'
import { claimReward, definition, listMissions, missionWrites } from './missions.ts'
import type {
  LeaderboardResponse, PortfolioUpdatePayload, ServerPositionDto as Position,
  TradeReceiptDto as Receipt, WalletDto, MissionClaimResponse
} from './contract.ts'

const walletColumns = `w.cash_beans AS cashBeans, w.version, w.realized_pnl AS realizedPnl,
  w.win_count AS winCount, w.loss_count AS lossCount, w.rescue_count AS rescueCount,
  w.last_rescue_at AS lastRescueAt`
type Account = { wallet: WalletDto; positions: Map<string, Position> }
export type Exit = { user: string; id: string; coin: string; price: number; type: Receipt['type']; at?: number }
type Input = Record<string, unknown>
export class OrderError extends Error {}

function check(condition: unknown, message: string): asserts condition {
  if (!condition) throw new OrderError(message)
}

function setLimits(p: Position, data: Input, price: number) {
  const long = p.side === 'long'
  for (const field of ['tpPrice', 'slPrice'] as const) {
    const value = data[field]
    if (value === undefined) continue
    check(value === null || (typeof value === 'number' && Number.isFinite(value) && value > 0),
      '예약가는 0보다 커야 합니다.')
    if (value !== null) {
      if (field === 'tpPrice') {
        check(long ? value > price : value < price, '익절가 방향을 확인해 주세요.')
      } else {
        check(long ? value < price : value > price, '손절가 방향을 확인해 주세요.')
        check(!crossesLiquidation(p.side, value, p.liqPrice), '손절가는 청산가 안쪽이어야 합니다.')
      }
    }
    p[field] = value
  }
}

function mark(room: RoomState) {
  return room.status === 'delisted' ? room.settlement!.lastTradingPrice :
    COIN_BY_ID[room.coinId].basePrice * room.mult
}

// Same gap priority as engine.checkOrders, then liquidation, then frozen settlement.
function trigger(p: Position, room: RoomState): Pick<Exit, 'type' | 'price'> | undefined {
  const price = mark(room)
  const long = p.side === 'long'
  const halted = room.status === 'delisted'
  if (p.tpPrice != null && (long ? price >= p.tpPrice : price <= p.tpPrice))
    return { type: 'tp', price: p.tpPrice }
  if (halted && long && p.slPrice != null) return { type: 'delist_shield', price: p.slPrice * 0.97 }
  if (p.slPrice != null && (long ? price <= p.slPrice : price >= p.slPrice))
    return { type: 'sl', price: p.slPrice }
  if (crossesLiquidation(p.side, price, p.liqPrice)) return { type: 'liquidation', price }
  if (halted) return long
    ? { type: 'delist_loss', price: COIN_BY_ID[p.coinId].basePrice * room.mult }
    : { type: 'delist_short', price }
}

export class Trading {
  private accounts = new Map<string, Account>()
  private db: D1Database
  private market: MarketState
  private now: () => number
  private push: (user: string, payload: PortfolioUpdatePayload) => void
  private onFlow: (flow: Flow) => void

  constructor(db: D1Database, market: MarketState, now: () => number,
    push: (user: string, payload: PortfolioUpdatePayload) => void, onFlow: (flow: Flow) => void) {
    this.db = db
    this.market = market
    this.now = now
    this.push = push
    this.onFlow = onFlow
  }

  // The append-only ledger doubles as a durable queue. Only replay rows newer
  // than the cursor stored with the DO market, in the original commit order.
  async replay(cursor: string | null) {
    const rows = await this.db.prepare(`SELECT user_id,meta_json FROM ledger_entries
      WHERE rowid > COALESCE((SELECT rowid FROM ledger_entries WHERE id=?),0)
      AND coin_id IS NOT NULL AND json_type(meta_json,'$.flow')='object' ORDER BY rowid`)
      .bind(cursor).all<{ user_id: string; meta_json: string }>()
    for (const row of rows.results) {
      const { receipt, flow } = JSON.parse(row.meta_json)
      this.onFlow({ user: row.user_id, receipt, ...flow })
    }
  }

  async restore() {
    this.accounts.clear()
    const rows = await this.db.prepare(`SELECT p.user_id AS owner, p.id, p.coin_id AS coinId,
      p.season, p.side, p.leverage, p.margin_beans AS marginBeans, p.entry_price AS entryPrice,
      p.liq_price AS liqPrice, p.tp_price AS tpPrice, p.sl_price AS slPrice,
      p.opened_at AS openedAt, p.realized_pnl AS positionPnl, ${walletColumns}
      FROM user_positions p JOIN user_wallets w ON w.user_id=p.user_id WHERE p.status='open'`)
      .bind().all<Omit<Position, 'realizedPnl'> & WalletDto & { owner: string; positionPnl: number }>()
    for (const row of rows.results) {
      const { owner, positionPnl, cashBeans, version, realizedPnl, winCount, lossCount,
        rescueCount, lastRescueAt, ...position } = row
      const wallet = { cashBeans, version, realizedPnl, winCount, lossCount, rescueCount, lastRescueAt }
      const account = this.accounts.get(owner) ?? { wallet, positions: new Map<string, Position>() }
      account.positions.set(position.coinId, { ...position, realizedPnl: positionPnl })
      this.accounts.set(owner, account)
    }
  }

  private async account(user: string): Promise<Account> {
    const cached = this.accounts.get(user)
    if (cached) return cached
    const read = () => this.db.prepare(`SELECT ${walletColumns} FROM user_wallets w WHERE user_id=?`)
      .bind(user).first<WalletDto>()
    let wallet = await read()
    if (!wallet) {
      await this.db.prepare(`INSERT INTO wallets(user_id,cash,updated_at) VALUES(?,?,?)
        ON CONFLICT(user_id) DO NOTHING`).bind(user, INITIAL_SEED, new Date(this.now()).toISOString()).run()
      wallet = await read()
    }
    if (!wallet) throw new Error('Missing wallet')
    return { wallet, positions: new Map() }
  }

  async snapshot(user: string) {
    const a = await this.account(user)
    return { wallet: a.wallet, positions: [...a.positions.values()] }
  }

  get active() { return this.accounts.size > 0 }

  side(user: string, coin: string) {
    return this.accounts.get(user)?.positions.get(coin)?.side
  }

  traderCount(room: RoomState) {
    let count = 0
    for (const a of this.accounts.values()) {
      if (a.positions.get(room.coinId)?.season === room.roundNum) count++
    }
    return count
  }

  pools(room: RoomState, pending?: Map<string, Exit>) {
    let { longPool, shortPool } = room
    for (const account of this.accounts.values()) {
      const p = account.positions.get(room.coinId)
      if (!p || pending?.has(p.id) || p.season !== room.roundNum || room.status !== 'active') continue
      // Keep public pools in margin units.
      if (p.side === 'long') longPool += p.marginBeans
      else shortPool += p.marginBeans
    }
    const total = longPool + shortPool
    const shortRatio = total ? shortPool / total : 0.5
    return { longPool, shortPool, shortRatio, longRatio: 1 - shortRatio }
  }

  evaluate(pending: Map<string, Exit>) {
    for (const [user, a] of this.accounts) {
      for (const p of a.positions.values()) {
        if (pending.has(p.id)) continue
        const room = this.market.rooms[p.coinId]
        if (!room || room.roundNum !== p.season) throw new Error('Market checkpoint mismatch')
        const exit = trigger(p, room)
        if (exit) pending.set(p.id, { ...exit, user, id: p.id, coin: p.coinId })
      }
    }
  }

  async settle(exits: Exit[]) {
    for (const exit of exits) {
      const a = this.accounts.get(exit.user)
      const p = a?.positions.get(exit.coin)
      if (a && p && p.id === exit.id) await this.close(exit.user, a, p, exit.type, exit.price, null, exit.at)
    }
  }

  private async leaderboard(user: string): Promise<LeaderboardResponse> {
    const rows = await this.db.prepare(`SELECT u.id, u.public_id AS publicId, u.nickname, ${walletColumns}
      FROM user_wallets w JOIN users u ON u.id=w.user_id`).bind()
      .all<WalletDto & { id: string; publicId: string; nickname: string }>()
    const ranked = rows.results.map(w => {
      let totalEquity = w.cashBeans
      let unrealizedPnl = 0
      for (const p of this.accounts.get(w.id)?.positions.values() ?? []) {
        const pnl = calcLeveragedPnl(p.side, p.marginBeans, p.entryPrice, mark(this.market.rooms[p.coinId]), p.leverage)
        totalEquity += p.marginBeans + pnl
        unrealizedPnl += pnl
      }
      return { self: w.id === user, publicId: w.publicId, nickname: disallowedText(w.nickname) ? '익명개미' : w.nickname,
        totalEquity, cashBeans: w.cashBeans, unrealizedPnl,
        returnRate: (totalEquity - INITIAL_SEED) / INITIAL_SEED * 100,
        winRate: w.winCount / Math.max(1, w.winCount + w.lossCount) * 100 }
    }).sort((a,b) => b.totalEquity - a.totalEquity || a.publicId.localeCompare(b.publicId))
    const myRank = ranked.findIndex(r => r.self) + 1
    return { myRank: myRank || null, rankings: ranked.slice(0, 50).map(({ self, ...row }, i) => ({ ...row, rank: i + 1 })) }
  }

  async request(user: string, path: string, data: Input) {
    if (path === '/api/missions') return listMissions(this.db, user, this.now())
    const a = await this.account(user)
    const claim = /^\/api\/missions\/([^/]+)\/claim$/.exec(path)
    if (claim) {
      const mission = definition(claim[1])
      check(mission, '미션을 확인해 주세요.')
      const result = await claimReward(this.db, user, mission.id, this.now())
      check(result, '아직 달성하지 않은 미션입니다.')
      const { cashBeans, version, ...payment } = result
      a.wallet = { ...a.wallet, cashBeans, version }
      if (!payment.alreadyClaimed) {
        this.push(user, { reason: 'mission_reward', wallet: a.wallet, positions: [...a.positions.values()] })
      }
      return { ...payment, wallet: a.wallet } satisfies MissionClaimResponse
    }
    if (path === '/api/portfolio') {
      const rows = await this.db.prepare(`SELECT meta_json FROM ledger_entries
        WHERE user_id=? AND type NOT IN ('seed','mission_reward') ORDER BY created_at DESC,rowid DESC LIMIT 30`)
        .bind(user).all<{ meta_json: string }>()
      return { wallet: a.wallet, positions: [...a.positions.values()],
        recentTrades: rows.results.map(r => JSON.parse(r.meta_json).receipt) }
    }
    if (path === '/api/leaderboard') return this.leaderboard(user)

    const patch = /^\/api\/positions\/([\w-]+)\/tpsl$/.exec(path)
    let key: string | null = null
    if (!patch && data.idempotencyKey !== undefined) {
      check(typeof data.idempotencyKey === 'string' && /^[\w.:-]{1,128}$/.test(data.idempotencyKey), 'Invalid request key')
      key = user + ':' + data.idempotencyKey
      const cached = await this.db.prepare('SELECT meta_json FROM ledger_entries WHERE idempotency_key=?')
        .bind(key).first<{ meta_json: string }>()
      if (cached) {
        const { flow: _internal, ...result } = JSON.parse(cached.meta_json)
        return result as PortfolioUpdatePayload
      }
    }

    if (path === '/api/wallet/rescue') {
      check(!a.positions.size && a.wallet.cashBeans < 10_000, '복구 조건을 확인해 주세요.')
      const last = a.wallet.lastRescueAt
      check(last == null || this.now() - last >= RESCUE_DURATION_SEC * 1000, '잠시 후 다시 시도해 주세요.')
      // No trusted tap counter in phase 3-1. Never award client-reported bonus taps.
      const sandbox = { ...this.market, player: { ...this.market.player } }
      const reward = completeRescue(sandbox, 0)
      return this.commit(user, a, null, 'rescue', null, 0, reward, 0, key)
    }

    const coin = patch?.[1] ?? data.coinId
    check(typeof coin === 'string' && Object.hasOwn(this.market.rooms, coin), 'Invalid coin')
    const room = this.market.rooms[coin]
    check(room.status === 'active' && room.phase === 'flying', '거래 가능한 종목이 아닙니다.')
    check(data.season === undefined || data.season === room.roundNum, '시즌을 확인해 주세요.')
    const price = mark(room)
    const p = a.positions.get(coin)
    check(!p || p.season === room.roundNum, 'Invalid season')
    if (path === '/api/orders/open') {
      const { side, leverage, marginBeans } = data
      check(side === 'long' || side === 'short', 'Invalid side')
      check(typeof leverage === 'number' && isLeverage(leverage), 'Invalid leverage')
      check(!p || (p.side === side && p.leverage === leverage), '방향과 배율을 확인해 주세요.')
      check(typeof marginBeans === 'number' && Number.isSafeInteger(marginBeans) &&
        marginBeans >= (p ? 1 : 10000) && marginBeans <= a.wallet.cashBeans, '잔고와 진입금을 확인해 주세요.')
      const total = (p?.marginBeans ?? 0) + marginBeans
      const qty = (p ? p.marginBeans * leverage / p.entryPrice : 0) + marginBeans * leverage / price
      const entryPrice = p ? total * leverage / qty : price
      const next: Position = {
        id: p?.id ?? crypto.randomUUID(), coinId: coin, season: room.roundNum,
        side, leverage, entryPrice, marginBeans: total, liqPrice: calcLiquidationPrice(side, entryPrice, leverage),
        tpPrice: p?.tpPrice ?? null, slPrice: p?.slPrice ?? null,
        openedAt: p?.openedAt ?? this.now(), realizedPnl: p?.realizedPnl ?? 0
      }
      if (next.slPrice != null && crossesLiquidation(side, next.slPrice, next.liqPrice)) next.slPrice = null
      setLimits(next, data, price)
      return this.commit(user, a, next, p ? 'add' : 'open', price, marginBeans, -marginBeans, 0, key,
        { settingStop: data.slPrice != null })
    }
    check(p, '보유 포지션이 없습니다.')
    if (patch) {
      check('tpPrice' in data || 'slPrice' in data, 'Invalid limits')
      const next = { ...p }
      setLimits(next, data, price)
      return this.commit(user, a, next, 'tpsl', null, 0, 0, 0, null, { settingStop: data.slPrice != null })
    }
    check(path === '/api/orders/close' && (data.mode === 'half' || data.mode === 'all'), 'Invalid close mode')
    return this.close(user, a, p, data.mode === 'half' ? 'half_close' : 'close', price, key)
  }

  private close(user: string, a: Account, p: Position, type: Receipt['type'], price: number, key: string | null, at?: number) {
    const sold = type === 'half_close' ? Math.max(1, Math.floor(p.marginBeans / 2)) : p.marginBeans
    const pnl = type === 'liquidation' || type === 'delist_loss' ? -sold :
      calcLeveragedPnl(p.side, sold, p.entryPrice, price, p.leverage)
    const next = { ...p, realizedPnl: p.realizedPnl + pnl }
    const closed = sold === p.marginBeans
    if (!closed) next.marginBeans -= sold
    return this.commit(user, a, next, type, price, sold, sold + pnl, pnl, key, { closed, at })
  }

  private async commit(user: string, a: Account, p: Position | null, reason: Receipt['type'] | 'tpsl',
    price: number | null, margin: number, delta: number, pnl: number, key: string | null,
    { closed = false, settingStop = false, at }: { closed?: boolean; settingStop?: boolean; at?: number } = {}) {
    const now = at ?? this.now()
    const wallet = { ...a.wallet, version: a.wallet.version + 1, cashBeans: a.wallet.cashBeans + delta }
    check(Number.isSafeInteger(wallet.cashBeans) && wallet.cashBeans >= 0, 'Invalid balance')
    if (closed || reason === 'half_close') {
      wallet.realizedPnl += pnl
      if (pnl > 0 || (pnl === 0 && reason !== 'delist_short')) wallet.winCount++
      else if (pnl < 0) wallet.lossCount++
    }
    if (reason === 'rescue') {
      wallet.rescueCount++
      wallet.lastRescueAt = now
    }
    const positions = new Map(a.positions)
    const batch = [
      this.db.prepare('UPDATE wallets SET cash=?, version=?, updated_at=? WHERE user_id=?')
        .bind(wallet.cashBeans, wallet.version, new Date(now).toISOString(), user),
      this.db.prepare(`UPDATE wallet_stats SET realized_pnl=?,win_count=?,loss_count=?,rescue_count=?,last_rescue_at=?
        WHERE user_id=?`).bind(wallet.realizedPnl, wallet.winCount, wallet.lossCount, wallet.rescueCount, wallet.lastRescueAt, user)
    ]
    if (p) {
      if (closed) positions.delete(p.coinId)
      else positions.set(p.coinId, p)
      const status = !closed ? 'open' : reason === 'liquidation' ? 'liquidated' :
        reason.startsWith('delist_') ? 'delisted' : 'closed'
      batch.push(this.db.prepare(`INSERT INTO user_positions
        (id,user_id,coin_id,season,side,leverage,margin_beans,entry_price,liq_price,tp_price,sl_price,status,
         exit_price,realized_pnl,close_reason,opened_at,closed_at,updated_at)
        VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
        ON CONFLICT(id) DO UPDATE SET margin_beans=excluded.margin_beans,entry_price=excluded.entry_price,
          liq_price=excluded.liq_price,tp_price=excluded.tp_price,sl_price=excluded.sl_price,
          status=excluded.status,exit_price=excluded.exit_price,realized_pnl=excluded.realized_pnl,
          close_reason=excluded.close_reason,closed_at=excluded.closed_at,updated_at=excluded.updated_at`)
        .bind(p.id,user,p.coinId,p.season,p.side,p.leverage,p.marginBeans,p.entryPrice,p.liqPrice,
          closed ? null : p.tpPrice,closed ? null : p.slPrice,status,closed ? price : null,p.realizedPnl,
          closed ? reason : null,p.openedAt,closed ? now : null,now))
    }
    const result: PortfolioUpdatePayload = { reason, wallet, positions: [...positions.values()] }
    let flow: Pick<Flow, 'quantity' | 'feedId'> | undefined
    if (reason !== 'tpsl') {
      const receipt: Receipt = {
        id: crypto.randomUUID(), type: reason, coinId: p?.coinId ?? null, season: p?.season ?? null,
        side: p?.side ?? null, leverage: p?.leverage ?? null, price, marginBeans: margin,
        realizedPnl: pnl, amountDelta: delta, balanceAfter: wallet.cashBeans, createdAt: now
      }
      result.receipt = receipt
      if (p && price && !reason.startsWith('delist_')) {
        const basis = reason === 'open' || reason === 'add' ? price : p.entryPrice
        flow = { quantity: margin * p.leverage / basis, feedId: crypto.randomUUID() }
      }
      batch.push(this.db.prepare(`INSERT INTO ledger_entries
        (id,user_id,type,coin_id,season,amount_delta,balance_after,meta_json,idempotency_key,created_at)
        VALUES(?,?,?,?,?,?,?,?,?,?)`).bind(receipt.id,user,reason,receipt.coinId,receipt.season,delta,
          wallet.cashBeans,JSON.stringify({ ...(key ? result : { receipt }), flow }),key,now))
    }
    if (p) batch.push(...missionWrites(this.db, user, now, p, reason, margin, pnl, closed, settingStop))
    await this.db.batch(batch)
    if (positions.size) this.accounts.set(user, { wallet, positions })
    else this.accounts.delete(user)
    if (flow && result.receipt) this.onFlow({ user, receipt: result.receipt, ...flow })
    this.push(user, result)
    return result
  }
}
