import assert from 'node:assert/strict'
import test from 'node:test'
import {
  LIQUIDATION_POPUP_TTL_MS,
  buildLiquidationNoticeFromLocalEvent,
  buildLiquidationNoticeFromReceipt,
  formatLiquidationNoticeText,
  isLiquidationNoticeExpired,
  resolveLiquidationPopupState,
  shouldShowFloatingRescueChip,
  shouldSuppressGenericToastForReason
} from '../src/liquidationPopup.ts'
import { createReceiptDeduper } from '../src/tradingAdapter.ts'

const coinNameOf = id => (id === 'mon' ? '월요일삭제' : id)

test('buildLiquidationNoticeFromReceipt accepts liquidation only', () => {
  const now = 1_700_000_000_000
  const baseReceipt = {
    id: 'r-liq-1',
    type: 'liquidation',
    coinId: 'mon',
    season: 1,
    side: 'short',
    leverage: 10,
    price: 1080,
    marginBeans: 500_000,
    realizedPnl: -500_000,
    amountDelta: 0,
    balanceAfter: 0,
    createdAt: now
  }

  const notice = buildLiquidationNoticeFromReceipt(baseReceipt, coinNameOf, now)
  assert.ok(notice)
  assert.equal(notice.dedupKey, 'receipt:r-liq-1')
  assert.equal(notice.coinName, '월요일삭제')
  assert.equal(notice.side, 'short')
  assert.equal(notice.leverage, 10)
  assert.equal(notice.pnl, -500_000)
  assert.equal(notice.expiresAtMs, now + LIQUIDATION_POPUP_TTL_MS)

  assert.equal(buildLiquidationNoticeFromReceipt({ ...baseReceipt, type: 'tp' }, coinNameOf, now), null)
  assert.equal(buildLiquidationNoticeFromReceipt({ ...baseReceipt, type: 'sl' }, coinNameOf, now), null)
  assert.equal(buildLiquidationNoticeFromReceipt({ ...baseReceipt, type: 'delist_loss' }, coinNameOf, now), null)
})

test('buildLiquidationNoticeFromLocalEvent builds notice for liquidation event only', () => {
  const now = 1_700_000_005_000
  const ev = {
    kind: 'liquidation',
    coinId: 'mon',
    value: -200_000,
    liquidation: {
      id: 'liq-local-1',
      name: '개미',
      isPlayer: true,
      side: 'long',
      stake: 200_000,
      leverage: 5,
      price: 840,
      at: 10
    }
  }
  const notice = buildLiquidationNoticeFromLocalEvent(ev, coinNameOf, now)
  assert.ok(notice)
  assert.equal(notice.source, 'local')
  assert.equal(notice.dedupKey, 'local-liq:liq-local-1')
  assert.equal(notice.pnl, -200_000)
  assert.equal(notice.price, 840)

  assert.equal(buildLiquidationNoticeFromLocalEvent({ kind: 'loss', coinId: 'mon' }, coinNameOf, now), null)
})

test('formatLiquidationNoticeText produces clean dry copy with no banned terms or emojis', () => {
  const notice = buildLiquidationNoticeFromReceipt(
    {
      id: 'r-2',
      type: 'liquidation',
      coinId: 'mon',
      season: 1,
      side: 'long',
      leverage: 5,
      price: 840,
      marginBeans: 300_000,
      realizedPnl: -300_000,
      amountDelta: 0,
      balanceAfter: 100_000,
      createdAt: 1000
    },
    coinNameOf,
    1000
  )
  const { headline, subline } = formatLiquidationNoticeText(notice)
  assert.equal(headline, '월요일삭제 · 롱 5배 · -300,000콩')
  assert.equal(subline, '청산가 840.0콩')
  assert.doesNotMatch(headline + ' ' + subline, /!|💥|⚠|KRW|배팅|한강|러그풀|먹튀|[\d,]+\s*원/u)

  const noLev = formatLiquidationNoticeText({ ...notice, leverage: null, price: null })
  assert.equal(noLev.headline, '월요일삭제 · 롱 · -300,000콩')
  assert.equal(noLev.subline, null)
  assert.doesNotMatch(noLev.headline, /undefined|null/)
})

test('resolveLiquidationPopupState deduplicates same ID and supersedes on consecutive liquidations', () => {
  const deduper = createReceiptDeduper(10)
  const n1 = buildLiquidationNoticeFromReceipt(
    {
      id: 'r-dup',
      type: 'liquidation',
      coinId: 'mon',
      season: 1,
      side: 'long',
      leverage: 5,
      price: 840,
      marginBeans: 100_000,
      realizedPnl: -100_000,
      amountDelta: 0,
      balanceAfter: 0,
      createdAt: 1000
    },
    coinNameOf,
    1000
  )
  const n1Dup = { ...n1, expiresAtMs: 9999 }
  const n2 = { ...n1, id: 'liq-r-next', dedupKey: 'receipt:r-next', createdAtMs: 2000, expiresAtMs: 2000 + LIQUIDATION_POPUP_TTL_MS }

  const s1 = resolveLiquidationPopupState(null, n1, deduper, 1000)
  assert.equal(s1?.id, n1.id)
  const sDup = resolveLiquidationPopupState(s1, n1Dup, deduper, 1500)
  assert.equal(sDup?.expiresAtMs, n1.expiresAtMs) // duplicate ignored, TTL not reset
  const s2 = resolveLiquidationPopupState(sDup, n2, deduper, 2000)
  assert.equal(s2?.id, n2.id) // consecutive distinct liquidation cleanly replaces

  assert.equal(isLiquidationNoticeExpired(s2, 2000 + LIQUIDATION_POPUP_TTL_MS - 1), false)
  assert.equal(isLiquidationNoticeExpired(s2, 2000 + LIQUIDATION_POPUP_TTL_MS), true)
})

test('shouldSuppressGenericToastForReason and shouldShowFloatingRescueChip work accurately', () => {
  assert.equal(shouldSuppressGenericToastForReason('liquidation'), true)
  assert.equal(shouldSuppressGenericToastForReason('tp'), false)
  assert.equal(shouldSuppressGenericToastForReason('sl'), false)
  assert.equal(shouldSuppressGenericToastForReason('delist_loss'), false)
  assert.equal(shouldSuppressGenericToastForReason('rescue'), false)

  assert.equal(shouldShowFloatingRescueChip({ isBankrupt: true, rescueModalOpen: false, hasLiquidationPopup: false }), true)
  assert.equal(shouldShowFloatingRescueChip({ isBankrupt: true, rescueModalOpen: true, hasLiquidationPopup: false }), false)
  assert.equal(shouldShowFloatingRescueChip({ isBankrupt: true, rescueModalOpen: false, hasLiquidationPopup: true }), false)
  assert.equal(shouldShowFloatingRescueChip({ isBankrupt: false, rescueModalOpen: false, hasLiquidationPopup: false }), false)
})
