import { kstTodayKey } from '../src/leaderboard.ts'
import type {
  EmergencyRescueResponse,
  EmergencyRescueStatus,
  PortfolioUpdatePayload,
  ServerPositionDto,
  TradeReceiptDto,
  WalletDto
} from './contract.ts'
import type { D1Database } from './index.ts'
import { OrderError } from './trading.ts'

export const EMERGENCY_RESCUE_STORAGE_KEY = 'emergency-rescue-v1'
export const EMERGENCY_FREE_LIMIT = 3
export const EMERGENCY_FREE_REWARD = 200_000
export const EMERGENCY_BASIC_REWARD = 100_000
export const EMERGENCY_COOLDOWN_MS = 10 * 60 * 1000
export const EMERGENCY_ELIGIBLE_MAX_CASH = 10_000

export type EmergencyRescueRecord = {
  dayKey: string
  freeUsed: number
  lastRescueAt: number | null
}

export type EmergencyRescueStore = Record<string, EmergencyRescueRecord>

export function computeEmergencyRescueStatus(
  record: EmergencyRescueRecord | undefined,
  wallet: WalletDto,
  openPositions: number,
  nowMs: number
): EmergencyRescueStatus {
  const dayKey = kstTodayKey(nowMs)
  const freeUsed =
    !record || record.dayKey !== dayKey
      ? 0
      : Math.min(EMERGENCY_FREE_LIMIT, Math.max(0, Math.floor(record.freeUsed)))
  const freeRemaining = EMERGENCY_FREE_LIMIT - freeUsed
  const lastRescueAt = record?.lastRescueAt ?? null
  const cooldownRemainingMs =
    freeRemaining > 0 || lastRescueAt == null
      ? 0
      : Math.max(0, lastRescueAt + EMERGENCY_COOLDOWN_MS - nowMs)
  const nextRewardBeans = freeRemaining > 0 ? EMERGENCY_FREE_REWARD : EMERGENCY_BASIC_REWARD
  const nextAvailableAt = cooldownRemainingMs > 0 ? lastRescueAt! + EMERGENCY_COOLDOWN_MS : null
  const eligible = openPositions === 0 && wallet.cashBeans < EMERGENCY_ELIGIBLE_MAX_CASH
  return {
    dayKey,
    freeUsed,
    freeLimit: EMERGENCY_FREE_LIMIT,
    freeRemaining,
    freeRewardBeans: EMERGENCY_FREE_REWARD,
    fallbackRewardBeans: EMERGENCY_BASIC_REWARD,
    cooldownSec: EMERGENCY_COOLDOWN_MS / 1000,
    cooldownRemainingMs,
    nextRewardBeans,
    nextAvailableAt,
    eligible
  }
}

export async function executeEmergencyRescue(params: {
  db: D1Database
  store: EmergencyRescueStore
  saveStore: () => Promise<void>
  user: string
  snapshot: { wallet: WalletDto; positions: ServerPositionDto[] }
  nowMs: number
  idempotencyKey?: unknown
  onCommitted: (payload: PortfolioUpdatePayload) => Promise<void>
}): Promise<EmergencyRescueResponse> {
  const { db, store, saveStore, user, snapshot, nowMs, idempotencyKey, onCommitted } = params
  let key: string | null = null
  if (idempotencyKey !== undefined) {
    if (typeof idempotencyKey !== 'string' || !/^[\w.:-]{1,128}$/.test(idempotencyKey)) {
      throw new OrderError('Invalid request key')
    }
    key = user + ':' + idempotencyKey
    const cached = await db
      .prepare('SELECT meta_json FROM ledger_entries WHERE idempotency_key=?')
      .bind(key)
      .first<{ meta_json: string }>()
    if (cached) {
      return JSON.parse(cached.meta_json) as EmergencyRescueResponse
    }
  }

  if (snapshot.positions.length > 0 || snapshot.wallet.cashBeans >= EMERGENCY_ELIGIBLE_MAX_CASH) {
    throw new OrderError('보유 콩이 1만콩 미만이고 열린 포지션이 없어야 무료 콩을 받을 수 있어요.')
  }

  const status = computeEmergencyRescueStatus(store[user], snapshot.wallet, 0, nowMs)
  if (status.freeRemaining === 0 && status.cooldownRemainingMs > 0) {
    throw new OrderError('오늘 무료 충전 3회를 모두 사용했어요. 10분 후 다시 시도해 주세요.')
  }

  const reward = status.nextRewardBeans
  const wallet: WalletDto = {
    ...snapshot.wallet,
    cashBeans: snapshot.wallet.cashBeans + reward,
    version: snapshot.wallet.version + 1,
    rescueCount: snapshot.wallet.rescueCount + 1,
    lastRescueAt: nowMs
  }
  const receipt: TradeReceiptDto = {
    id: crypto.randomUUID(),
    type: 'rescue',
    coinId: null,
    season: null,
    side: null,
    leverage: null,
    price: null,
    marginBeans: 0,
    realizedPnl: 0,
    amountDelta: reward,
    balanceAfter: wallet.cashBeans,
    createdAt: nowMs
  }
  const nextRecord: EmergencyRescueRecord = {
    dayKey: status.dayKey,
    freeUsed: status.freeRemaining > 0 ? status.freeUsed + 1 : status.freeUsed,
    lastRescueAt: nowMs
  }
  const nextStatus = computeEmergencyRescueStatus(nextRecord, wallet, 0, nowMs)
  const result: EmergencyRescueResponse = {
    reason: 'rescue',
    wallet,
    positions: [],
    receipt,
    rescue: nextStatus
  }

  await db.batch([
    db
      .prepare('UPDATE wallets SET cash=?, version=?, updated_at=? WHERE user_id=?')
      .bind(wallet.cashBeans, wallet.version, new Date(nowMs).toISOString(), user),
    db
      .prepare('UPDATE wallet_stats SET rescue_count=?, last_rescue_at=? WHERE user_id=?')
      .bind(wallet.rescueCount, wallet.lastRescueAt, user),
    db
      .prepare(
        `INSERT INTO ledger_entries
        (id,user_id,type,coin_id,season,amount_delta,balance_after,meta_json,idempotency_key,created_at)
        VALUES(?,?,'rescue',NULL,NULL,?,?,?,?,?)`
      )
      .bind(receipt.id, user, reward, wallet.cashBeans, JSON.stringify(result), key, nowMs)
  ])

  store[user] = nextRecord
  await saveStore()
  await onCommitted({ reason: 'rescue', wallet, positions: [], receipt })
  return result
}
