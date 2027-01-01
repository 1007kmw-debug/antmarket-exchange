import { useState } from 'react'
import { kstTodayKey } from '../leaderboard'
import type { MarketBalanceInput } from '../marketSummary'
import { Segments } from './Lobby'
import { ProfitHistory } from './ProfitHistory'
import { Graveyard } from './MarketTab'
import { COIN_BY_ID } from '../coins'
import { type TradeReceiptDto, type WalletDto } from '../api'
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
  showToast: (msg:string)=>void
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
  showToast
}: Props) {
  const [hidden, hide] = useState(false)
  const [segment, setSegment] = useState(0)
  const days = isServerMode ? new Map<string, number>() : dailyPnl
  if (isServerMode) {
    for (const receipt of serverRecentTrades) {
      const row = receiptToHistoryRow(receipt, id => id)
      if (row.kind !== 'exit' || row.pnl == null) continue
      const day = kstTodayKey(row.createdAt)
      days.set(day, (days.get(day) ?? 0) + row.pnl)
    }
  }
  const { cashBeans, activeMarginBeans, unrealizedPnl, openPositionCount, winCount, lossCount } = balance
  const today = days.get(kstTodayKey())
  const realized = serverWallet?.realizedPnl ?? m.player.realizedPnl
  const summary = [
    openPositionCount ? `보유 포지션 ${openPositionCount}개` : '보유 중인 포지션이 없어요',
    today == null ? '오늘 기록된 청산이 없어요' : '오늘 기록된 실현 손익 ' + formatSignedBean(today),
    '누적 실현 손익 ' + formatSignedBean(realized)
  ]
  const activity = winCount + lossCount + openPositionCount
  const levels = ['입문', '탐색', '추격', '야수']
  const milestones = [0, 3, 10, 30]
  const level = milestones.filter(n => n <= activity).length - 1
  const next = milestones[level + 1]
  const progress = next ? (activity - milestones[level]) / (next - milestones[level]) : 1
  return (
    <>
      <div className="accounts">
        {['기본 계좌', '대회', '친구 대결'].map((name, i) =>
          <button key={name} aria-pressed={!i} onClick={() => i ? showToast(name + ' 계좌는 준비 중이에요') : openAccount()}>
            {name}
          </button>)}
      </div>
      <section className="section-card vault">
        <div className="pair">
          <strong>{m.player.nickname} · 총자산</strong>
          <button className="eye" aria-label={hidden ? '자산 표시' : '자산 숨기기'} onClick={() => hide(!hidden)}>
            <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
              <path d="M2 12Q12 -4 22 12Q12 28 2 12Z"/><circle cx="12" cy="12" r="3"/>
              {hidden && <path d="M3 3L21 21"/>}
            </svg>
          </button>
        </div>
        <strong className="balance">{hidden ? '•••••• 콩' : formatBean(equity)}</strong>
        <Segments labels={['포지션', '오늘', '누적']} selected={segment} change={setSegment}/>
        <div className="summary-line">{hidden && segment ? '••••••' : summary[segment]}</div>
        <p>실제 돈이 아닌 가상 모의 자산이에요</p>
        <div className="vault-actions">
          <button onClick={openAccount}>초기화/미션</button>
          <button className="amber" onClick={() => trade()}>거래하기</button>
        </div>
      </section>
      <section className="section-card metrics">
        {[
          ['보유 콩', formatBean(cashBeans + activeMarginBeans)],
          ['주문 가능 콩', formatBean(cashBeans)],
          ['평가 손익', formatSignedBean(unrealizedPnl)],
          ['수익률', formatSignedPercent(activeMarginBeans ? unrealizedPnl / activeMarginBeans * 100 : 0)]
        ].map(([name, value]) => <div className="pair" key={name}>
          <span>{name}</span><b>{hidden ? '••••••' : value}</b>
        </div>)}
      </section>
      <section className="section-card">
        <div className="pair"><strong>야수 등급</strong><b className="reward">{levels[level]}</b></div>
        <div className="level-track"><div style={{ width: progress * 100 + '%' }}/></div>
        <p>보유 {openPositionCount}건 · 승패 기록 {winCount + lossCount}건 · {next
          ? levels[level + 1] + '까지 ' + (next - activity) + '건'
          : '최고 등급 달성'}</p>
      </section>
      {!hidden && <>
        <ProfitHistory days={days} live={isServerMode}/>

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
              const isProfit = pct >= 0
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
                    <strong className={isProfit ? 'color-up' : 'color-down'}>
                      {formatSignedPercent(pct)} ({formatSignedBean(pnl)})
                    </strong>
                  </div>
                  {coin.delistable && <span className="ultra-warning">초고위험 · 상폐 주의</span>}
                  <div className="open-pos-meta">
                    <span>평단 {formatPriceBean(pos.avgEntryPrice)} · 진입 {formatBean(pos.stake)}</span>
                    <span>
                      수량 {pos.quantity.toLocaleString('ko-KR', { maximumFractionDigits: 2 })}
                      {pos.liquidationPrice != null ? ` · 청산 ${formatPriceBean(pos.liquidationPrice)}` : ''}
                    </span>
                  </div>
                </button>
              )
            })
          })()}
        </div>

        <div className="section-card">
          <h3>{isServerMode ? '최근 거래 내역' : '최근 청산 내역'}</h3>
          {isServerMode ? (
            serverRecentTrades.length === 0 ? (
              <div className="muted-empty">아직 거래 내역이 없습니다.</div>
            ) : (
              serverRecentTrades.slice(0, 20).map(receipt => {
                const row = receiptToHistoryRow(receipt, id => COIN_BY_ID[id]?.name ?? id)
                const delta = row.kind === 'exit' ? (row.pnl ?? 0) : row.kind === 'rescue' ? (row.pnl ?? 0) : undefined
                return (
                  <div key={row.id} className="log-item tabular">
                    <div>
                      <strong>
                        {row.coinName}
                        {row.side && row.leverage ? ` (${row.side === 'long' ? '롱' : '공매도'} ${row.leverage}배)` : ''}
                      </strong>
                      <div className="log-sub">
                        {row.statusLabel}
                        {row.price != null ? ` · ${formatPriceBean(row.price)}` : ''}
                        {row.kind === 'entry' ? ` · ${formatBean(row.marginBeans)}` : ''}
                      </div>
                    </div>
                    <strong className={delta === undefined ? 'muted-text' : delta >= 0 ? 'color-up' : 'color-down'}>
                      {delta === undefined ? formatBean(row.marginBeans) : formatSignedBean(delta)}
                    </strong>
                  </div>
                )
              })
            )
          ) : m.player.tradeLog.length === 0 ? (
            <div className="muted-empty">아직 청산 내역이 없습니다.</div>
          ) : (
            m.player.tradeLog.slice(0, 12).map(log => {
              const base = COIN_BY_ID[log.coinId]?.basePrice ?? 1000
              return (
                <div key={log.id} className="log-item tabular">
                  <div>
                    <strong>
                      {log.coinName} ({log.side === 'long' ? '롱' : '공매도'} {log.leverage}배)
                    </strong>
                    <div className="log-sub">
                      {formatPriceBean(base * log.entryMult)} →{' '}
                      {log.frozenAtHalt
                        ? `${formatPriceBean(base * log.exitMult)} (거래정지 동결)`
                        : log.result === 'rug'
                          ? '상장폐지'
                          : log.result === 'liq'
                            ? '강제 청산'
                            : formatPriceBean(base * log.exitMult)}
                    </div>
                  </div>
                  <strong className={log.pnl >= 0 ? 'color-up' : 'color-down'}>
                    {formatSignedBean(log.pnl)}
                  </strong>
                </div>
              )
            })
          )}
        </div>

        <section className="section-card">
          <h3>상폐 묘지</h3>
          <Graveyard m={m}/>
        </section>
      </>}
    </>
  )
}
