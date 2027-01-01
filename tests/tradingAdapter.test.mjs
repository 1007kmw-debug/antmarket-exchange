import assert from 'node:assert/strict'
import test from 'node:test'
import {
  calcServerPositionPnl,
  calcServerTotalEquity,
  createIdempotencyManager,
  createReceiptDeduper,
  dedupKeyForUpdate,
  formatPortfolioFeedback,
  receiptToHistoryRow,
  serverPositionToUiPosition,
  shouldApplyPortfolioVersion
} from '../src/tradingAdapter.ts'

function makePos(overrides = {}) {
  return {
    id: 'pos-1',
    coinId: 'mon',
    season: 1,
    side: 'long',
    leverage: 5,
    marginBeans: 200_000,
    entryPrice: 1000,
    liqPrice: 840,
    tpPrice: null,
    slPrice: null,
    openedAt: 1_700_000_000_000,
    realizedPnl: 0,
    ...overrides
  }
}

function makeWallet(overrides = {}) {
  return {
    cashBeans: 800_000,
    realizedPnl: 0,
    winCount: 2,
    lossCount: 1,
    rescueCount: 0,
    lastRescueAt: null,
    version: 3,
    ...overrides
  }
}

test('serverPositionToUiPosition converts long/short, null TP/SL, liqPrice, and danger flag', () => {
  // 1x long with null liquidation and null TP/SL
  const p1 = serverPositionToUiPosition(
    makePos({ leverage: 1, liqPrice: null, tpPrice: null, slPrice: null }),
    1000,
    900
  )
  assert.equal(p1.side, 'long')
  assert.equal(p1.leverage, 1)
  assert.equal(p1.stake, 200_000)
  assert.equal(p1.avgEntryPrice, 1000)
  assert.equal(p1.quantity, 200)
  assert.equal(p1.liquidationPrice, null)
  assert.equal(p1.liqMult, 0)
  assert.equal(p1.takeProfitPrice, null)
  assert.equal(p1.stopLossPrice, null)
  assert.equal(p1.inDanger, false)

  // 5x short near liquidation (within 2%)
  const p2 = serverPositionToUiPosition(
    makePos({ side: 'short', leverage: 5, liqPrice: 1160, tpPrice: 850, slPrice: 1100 }),
    1000,
    1140 // distance = 20/1140 = 1.75% <= 2%
  )
  assert.equal(p2.side, 'short')
  assert.equal(p2.entryMult, 1)
  assert.equal(p2.liqMult, 1.16)
  assert.equal(p2.takeProfitPrice, 850)
  assert.equal(p2.stopLossPrice, 1100)
  assert.equal(p2.inDanger, true)
  assert.ok(p2.closestPct < 2)

  // Outside danger threshold
  const p3 = serverPositionToUiPosition(makePos({ liqPrice: 840 }), 1000, 900)
  assert.equal(p3.inDanger, false)
})

test('calcServerPositionPnl and calcServerTotalEquity match leveraged math', () => {
  const longPos = makePos({ side: 'long', leverage: 5, marginBeans: 200_000, entryPrice: 1000, liqPrice: 840 })
  const up = calcServerPositionPnl(longPos, 1100) // +10% * 5x = +50% = +100,000
  assert.equal(up.pnl, 100_000)
  assert.equal(up.payout, 300_000)
  assert.equal(up.pnlPct, 50)

  const shortPos = makePos({
    id: 'pos-2',
    coinId: 'mint',
    side: 'short',
    leverage: 3,
    marginBeans: 100_000,
    entryPrice: 2000,
    liqPrice: 2560
  })
  const down = calcServerPositionPnl(shortPos, 1800) // +10% * 3x = +30% = +30,000
  assert.equal(down.pnl, 30_000)

  const equity = calcServerTotalEquity(
    makeWallet({ cashBeans: 700_000 }),
    [longPos, shortPos],
    cid => (cid === 'mon' ? 1100 : 1800)
  )
  assert.equal(equity.unrealizedPnl, 130_000)
  assert.equal(equity.totalEquity, 700_000 + 200_000 + 100_000 + 100_000 + 30_000)
})

test('shouldApplyPortfolioVersion enforces monotonic versions unless forced', () => {
  assert.equal(shouldApplyPortfolioVersion(null, 1), true)
  assert.equal(shouldApplyPortfolioVersion(5, 4), false)
  assert.equal(shouldApplyPortfolioVersion(5, 5), true)
  assert.equal(shouldApplyPortfolioVersion(5, 6), true)
  assert.equal(shouldApplyPortfolioVersion(5, 2, true), true)
})

test('createIdempotencyManager reuses keys on retry and rotates on change or clear', () => {
  let seq = 0
  const mgr = createIdempotencyManager(() => `k-${++seq}`)
  const k1 = mgr.getOrCreate('open:mon', 'long:5:100000')
  assert.equal(k1, 'k-1')
  // Network retry with same signature reuses same key
  assert.equal(mgr.getOrCreate('open:mon', 'long:5:100000'), 'k-1')
  // Different signature mints a new key
  assert.equal(mgr.getOrCreate('open:mon', 'short:5:100000'), 'k-2')
  // Clear on success/4xx forces a new key next time
  mgr.clear('open:mon')
  assert.equal(mgr.getOrCreate('open:mon', 'short:5:100000'), 'k-3')

  assert.equal(mgr.isRetryableError(new TypeError('Failed to fetch')), true)
  assert.equal(mgr.isRetryableError({ status: 503 }), true)
  assert.equal(mgr.isRetryableError({ status: 400 }), false)
  assert.equal(mgr.isRetryableError({ status: 409 }), false)
})

test('createReceiptDeduper and dedupKeyForUpdate prevent HTTP/WS duplicate feedback', () => {
  const deduper = createReceiptDeduper(2)
  const payload = {
    reason: 'open',
    wallet: makeWallet({ version: 10 }),
    positions: [],
    receipt: {
      id: 'rcpt-10',
      type: 'open',
      coinId: 'mon',
      season: 1,
      side: 'long',
      leverage: 5,
      price: 1000,
      marginBeans: 100_000,
      realizedPnl: 0,
      amountDelta: -100_000,
      balanceAfter: 900_000,
      createdAt: 1000
    }
  }
  const key = dedupKeyForUpdate(payload)
  assert.equal(key, 'receipt:rcpt-10')
  assert.equal(deduper.markIfNew(key), true)
  assert.equal(deduper.markIfNew(key), false)

  const tpslKey = dedupKeyForUpdate({ reason: 'tpsl', wallet: makeWallet({ version: 11 }), positions: [] })
  assert.equal(tpslKey, 'tpsl:v11')
  assert.equal(deduper.markIfNew(tpslKey), true)
  assert.equal(deduper.markIfNew(tpslKey), false)

  // Adding a 3rd evicts the oldest ('receipt:rcpt-10')
  assert.equal(deduper.markIfNew('receipt:rcpt-12'), true)
  assert.equal(deduper.has('receipt:rcpt-10'), false)
})

test('receiptToHistoryRow and formatPortfolioFeedback map all receipt reasons safely', () => {
  const coinNameOf = id => (id === 'mon' ? '삼선전자' : id)
  const reasons = [
    'open',
    'add',
    'half_close',
    'close',
    'tp',
    'sl',
    'liquidation',
    'delist_shield',
    'delist_loss',
    'delist_short',
    'rescue'
  ]
  for (const type of reasons) {
    const receipt = {
      id: `r-${type}`,
      type,
      coinId: type === 'rescue' ? null : 'mon',
      season: type === 'rescue' ? null : 1,
      side: type === 'rescue' ? null : 'long',
      leverage: type === 'rescue' ? null : 5,
      price: type === 'rescue' ? null : 1000,
      marginBeans: type === 'rescue' ? 0 : 100_000,
      realizedPnl: type === 'rescue' ? 0 : 15_000,
      amountDelta: type === 'rescue' ? 200_000 : 15_000,
      balanceAfter: 1_000_000,
      createdAt: 1000
    }
    const row = receiptToHistoryRow(receipt, coinNameOf)
    assert.equal(row.id, `r-${type}`)
    if (type === 'rescue') {
      assert.equal(row.kind, 'rescue')
      assert.equal(row.coinName, '무료 콩 충전')
      assert.equal(row.statusLabel, '무료 충전 지급')
    } else if (type === 'open' || type === 'add') assert.equal(row.kind, 'entry')
    else assert.equal(row.kind, 'exit')

    const fb = formatPortfolioFeedback({ reason: type, wallet: makeWallet(), positions: [], receipt }, coinNameOf)
    assert.ok(fb.toast.length > 0)
    assert.doesNotMatch(fb.toast, /KRW|배팅|한강|러그풀|먹튀|원/)
  }

  const rescueFb = formatPortfolioFeedback(
    {
      reason: 'rescue',
      wallet: makeWallet(),
      positions: [],
      receipt: {
        id: 'r-rescue-2',
        type: 'rescue',
        coinId: null,
        season: null,
        side: null,
        leverage: null,
        price: null,
        marginBeans: 0,
        realizedPnl: 0,
        amountDelta: 200_000,
        balanceAfter: 200_000,
        createdAt: 1000
      }
    },
    coinNameOf
  )
  assert.match(rescueFb.toast, /무료 콩 충전/)
  assert.match(rescueFb.toast, /200,000콩/)
  assert.doesNotMatch(rescueFb.toast, /긴급|수혈|파산|구제|원/)
})
