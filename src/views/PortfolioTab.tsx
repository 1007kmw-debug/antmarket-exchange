import { Metric, Records, pnlTone } from './Records'
import { useMemo, useState, type ComponentProps } from 'react'
import { AccountLinks } from './LeagueCards'
import { kstTodayKey } from '../leaderboard'
import type { MarketBalanceInput } from '../marketSummary'
import { Segments } from './Lobby'
import { ProfitHistory } from './ProfitHistory'
import { Graveyard } from './MarketTab'
import { COIN_BY_ID } from '../coins'
import { type BadgeProfile, type TradeReceiptDto, type WalletDto } from '../api'
import { CHAT_BADGES } from '../chatBadges'
import { getChatBadgeDef } from '../chatFeed'
import { receiptToHistoryRow } from '../tradingAdapter'
import { calcPositionValue, type MarketState } from '../engine'
import {
  formatBean,
  formatPriceBean,
  formatSignedPercent
} from '../currency'
import { formatSignedBean } from '../uiFormat'
import { AssetBadge } from '../Icons'

type Props = {
  m: MarketState
  equity: number
  balance: MarketBalanceInput
  dailyPnl: Map<string, number>
  trade: () => void
  isServerMode?: boolean
  serverWallet?: WalletDto | null
  serverRecentTrades?: TradeReceiptDto[]
  openRoom: (coinId: string) => void
  openAccount: () => void
  canRescue?: boolean
  onOpenRescue?: () => void
  badgeProfile?: BadgeProfile
  openBadges?: () => void
  links: Omit<ComponentProps<typeof AccountLinks>, 'account' | 'hidden'>
}

export function PortfolioTab({
  m,
  equity,
  balance, dailyPnl, trade,
  isServerMode = false,
  serverWallet = null,
  serverRecentTrades = [],
  openRoom,
  openAccount,
  canRescue = false,
  onOpenRescue,
  badgeProfile,
  openBadges,
  links
}: Props) {
  const [hidden, hide] = useState(false)
  const [segment, setSegment] = useState(0)
  const days = useMemo(() => {
    if (!isServerMode) return dailyPnl
    const days = new Map<string, number>()
    for (const receipt of serverRecentTrades) {
      const row = receiptToHistoryRow(receipt, id => id)
      if (row.kind !== 'exit' || row.pnl == null) continue
      const day = kstTodayKey(row.createdAt)
      days.set(day, (days.get(day) ?? 0) + row.pnl)
    }
    return days
  }, [isServerMode, dailyPnl, serverRecentTrades])
  const { cashBeans, activeMarginBeans, unrealizedPnl, openPositionCount, winCount, lossCount } = balance
  const date = kstTodayKey()
  const today = days.get(date)
  const realized = serverWallet?.realizedPnl ?? m.player.realizedPnl
  const selectedPnl = segment === 1 ? today : realized
  const summary = segment === 0
    ? openPositionCount ? <Metric label="보유 포지션">{openPositionCount}개</Metric> : '보유 중인 포지션이 없어요'
    : selectedPnl == null ? '오늘 기록된 청산이 없어요'
    : <Metric label={segment === 1 ? '오늘 기록된 실현 손익' : '누적 실현 손익'} pnl={hidden ? undefined : selectedPnl}>
        {hidden ? '••••••' : formatSignedBean(selectedPnl)}
      </Metric>
  const activity = winCount + lossCount + openPositionCount
  const levels = ['입문', '탐색', '추격', '야수']
  const milestones = [0, 3, 10, 30]
  const level = milestones.filter(n => n <= activity).length - 1
  const next = milestones[level + 1]
  const progress = next ? (activity - milestones[level]) / (next - milestones[level]) : 1
  return (
    <>
      <AccountLinks {...links} account={openAccount} hidden={hidden}/>
      <section data-tour-id="account" className="section-card vault">
        <div className="pair">
          <strong>{m.player.nickname} <small className="stat-label">총자산</small></strong>
          <button data-tour-demo className="eye" aria-label={hidden ? '자산 표시' : '자산 숨기기'} onClick={() => hide(!hidden)}>
            <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
              <path d="M2 12Q12 -4 22 12Q12 28 2 12Z"/><circle cx="12" cy="12" r="3"/>
              {hidden && <path d="M3 3L21 21"/>}
            </svg>
          </button>
        </div>
        <strong className="balance">{hidden ? '•••••• 콩' : formatBean(equity)}</strong>
        <Segments labels={['포지션', '오늘', '누적']} selected={segment} change={setSegment}/>
        <div className="summary-line">{summary}</div>
        <p>실제 돈이 아닌 가상 모의 자산이에요</p>
        <div className="vault-actions">
          <button onClick={openAccount}>초기화/미션</button>
          {canRescue && onOpenRescue ? (
            <button type="button" className="amber vault-rescue-pill" onClick={onOpenRescue}>
              무료 콩 받기
            </button>
          ) : (
            <button className="amber" onClick={() => trade()}>거래하기</button>
          )}
        </div>
      </section>
      <section className="section-card metrics">
        <Metric label="보유 콩">{hidden ? '••••••' : formatBean(cashBeans + activeMarginBeans)}</Metric>
        <Metric label="주문 가능 콩">{hidden ? '••••••' : formatBean(cashBeans)}</Metric>
        <Metric label="평가 손익" pnl={hidden ? undefined : unrealizedPnl}>
          {hidden ? '••••••' : formatSignedBean(unrealizedPnl)}
        </Metric>
        <Metric label="수익률" pnl={hidden ? undefined : unrealizedPnl}>
          {hidden ? '••••••' : formatSignedPercent(activeMarginBeans ? unrealizedPnl / activeMarginBeans * 100 : 0)}
        </Metric>
      </section>
      <section className="section-card">
        <div className="pair"><strong>야수 등급</strong><b className="reward">{levels[level]}</b></div>
        <div className="level-track"><div style={{ width: progress * 100 + '%' }}/></div>
        <div className="level-stats">
          <Metric label="보유">{openPositionCount}건</Metric>
          <Metric label="승패 기록">{winCount + lossCount}건</Metric>
          {next ? <Metric label={levels[level + 1] + '까지'}>{next - activity}건</Metric> : <b>최고 등급 달성</b>}
        </div>
        {openBadges && (() => {
          const unlockedCount = badgeProfile?.unlockedBadges.length ?? 0
          const equippedDef = getChatBadgeDef(badgeProfile?.equippedBadge)
          return (
            <button type="button" className="portfolio-badge-entry" onClick={openBadges}>
              <span className="portfolio-badge-left">
                <strong>뱃지 도감</strong>
                <span className="portfolio-badge-count tabular">
                  {equippedDef ? `${equippedDef.label} · ` : ''}보유 {unlockedCount}/{CHAT_BADGES.length}
                </span>
              </span>
              <span className="reward">꾸미기 ›</span>
            </button>
          )
        })()}
      </section>
      {!hidden && <>
        <ProfitHistory days={days} live={isServerMode} today={date}/>

        <div className="section-card">
          <h3>보유 포지션</h3>
          {(() => {
            const openEntries = m.activeCoins
              .map(c => ({ coin: c, room: m.rooms[c.id], pos: m.player.positions[c.id] }))
              .filter(
                (e): e is {
                  coin: (typeof m.activeCoins)[number]
                  room: MarketState['rooms'][string]
                  pos: NonNullable<MarketState['player']['positions'][string]>
                } => !!e.pos && !!e.room
              )
            if (openEntries.length === 0) {
              return <div className="muted-empty">보유 중인 포지션이 없습니다.</div>
            }
            return openEntries.map(({ coin, room, pos }) => {
              const liveVal = room.status === 'delisted' ? 0 : calcPositionValue(pos, room.mult)
              const pnl = liveVal - pos.stake
              const pct = (pnl / Math.max(1, pos.stake)) * 100
              return (
                <button
                  key={coin.id}
                  type="button"
                  className="open-pos-item tabular"
                  onClick={() => openRoom(coin.id)}
                >
                  <div className="open-pos-head">
                    <strong className="asset-badge-inline">
                      <AssetBadge coin={coin} size={16} />
                      <span>{coin.name}</span>
                      <span className={`hold-dot ${pos.side}`}>
                        {pos.side === 'long' ? '롱' : '공매도'} {pos.leverage}배
                      </span>
                    </strong>
                    <strong className={pnlTone(pnl)}>
                      {formatSignedPercent(pct)} ({formatSignedBean(pnl)})
                    </strong>
                  </div>
                  {coin.delistable && <span className="ultra-warning">초고위험 · 상폐 주의</span>}
                  <div className="open-pos-meta">
                    <Metric label="평단">{formatPriceBean(pos.avgEntryPrice)}</Metric>
                    <Metric label="진입">{formatBean(pos.stake)}</Metric>
                    <Metric label="수량">{pos.quantity.toLocaleString('ko-KR', { maximumFractionDigits: 2 })}</Metric>
                    {pos.liquidationPrice != null && <Metric label="청산">{formatPriceBean(pos.liquidationPrice)}</Metric>}
                  </div>
                </button>
              )
            })
          })()}
        </div>

        <div className="section-card">
          <h3>최근 거래 내역</h3>
          {isServerMode ? <Records items={serverRecentTrades} initial={5} step={5}>{receipt => {
            const row = receiptToHistoryRow(receipt, id => COIN_BY_ID[id]?.name ?? id)
            return <TradeRow key={row.id} name={row.kind === 'rescue' ? '기본 계좌' : row.coinName}
              side={row.side} leverage={row.leverage}
              event={row.kind === 'rescue' ? '무료 콩 충전' : receipt.type === 'liquidation' ? '강제 청산' : undefined}
              detail={<>{receipt.type === 'liquidation' ? '청산가' : row.statusLabel}{row.price != null && <b>{formatPriceBean(row.price)}</b>}</>}
              amount={row.kind === 'entry' ? row.marginBeans : row.pnl ?? 0} entry={row.kind === 'entry'}/>
          }}</Records> : <Records items={m.player.tradeLog} initial={5} step={5}>{log => {
            const base = COIN_BY_ID[log.coinId]?.basePrice ?? 1000
            return <TradeRow key={log.id} name={log.coinName} side={log.side} leverage={log.leverage}
              event={log.result === 'liq' ? '강제 청산' : undefined} amount={log.pnl}
              detail={<><b>{formatPriceBean(base * log.entryMult)}</b> →
                {log.frozenAtHalt ? <><b>{formatPriceBean(base * log.exitMult)}</b> 거래정지 동결</>
                  : log.result === 'rug' ? '상장폐지' : <b>{formatPriceBean(base * log.exitMult)}</b>}</>}/>
          }}</Records>}
          {!(isServerMode ? serverRecentTrades : m.player.tradeLog).length &&
            <div className="muted-empty">아직 거래 내역이 없습니다.</div>}
        </div>

        <section className="section-card">
          <h3>상폐 묘지</h3>
          <Graveyard m={m}/>
        </section>
      </>}
    </>
  )
}

function TradeRow({ name, side, leverage, event, detail, amount, entry }: {
  name: string
  side: 'long' | 'short' | null
  leverage: number | null
  event?: '무료 콩 충전' | '강제 청산'
  detail: React.ReactNode
  amount: number
  entry?: boolean
}) {
  return <div className="log-item tabular">
    <div className="log-heading">
      <strong>{name}</strong>
      {side && leverage && <span className={'hold-dot ' + side}>{side === 'long' ? '롱' : '숏'} {leverage}배</span>}
      {event && <span className={event === '무료 콩 충전' ? 'hold-dot rescue' : 'hold-dot forced'}>{event}</span>}
    </div>
    <div className="log-sub">{detail}</div>
    <strong className={entry ? '' : pnlTone(amount)}>{entry ? formatBean(amount) : formatSignedBean(amount)}</strong>
  </div>
}
