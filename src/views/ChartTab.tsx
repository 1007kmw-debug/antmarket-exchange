import { useEffect, useRef, useState } from 'react'
import { type ChatMessageDto } from '../api'
import {
  LIVE_ALERT_HOLD_MS,
  createLiveTickerState,
  seedHistoricalAlerts,
  selectLiveTickerView,
  syncLiveTickerPin,
  type LiveTickerPin
} from '../alertFeed'
import { type CoinDef } from '../coins'
import { COPY } from '../copy'
import { type Position, type RoomState } from '../engine'
import { formatBean, formatCompactBean, formatPriceBean } from '../currency'
import { ChartCanvas, type ChartTheme } from '../ChartCanvas'
import { TIMEFRAMES, type TimeframeSec } from '../chartTimeframe'
import { formatChartTime } from '../chartUtils'
import { ShieldIcon } from '../Icons'
import { formatSignedBean } from '../uiFormat'
import type { LivePlayback } from '../livePlayback'

type Props = {
  selectedRoom: RoomState
  selectedCoin: CoinDef
  selectedPos: Position | undefined
  isSelectedDelisted: boolean
  nowSec: number
  timeframeSec: TimeframeSec
  setTimeframeSec: (tf: TimeframeSec) => void
  theme: ChartTheme
  wsMode?: 'live' | 'local'
  playback?: LivePlayback
  latestChat?: ChatMessageDto
  latestChatReported?: boolean
  serverOffsetMs?: number
  onShowTalk: () => void
}

export function ChartTab({
  selectedRoom,
  selectedCoin,
  selectedPos,
  isSelectedDelisted,
  nowSec,
  timeframeSec,
  setTimeframeSec,
  theme,
  wsMode = 'local',
  playback,
  latestChat,
  latestChatReported = false,
  serverOffsetMs = 0,
  onShowTalk
}: Props) {
  const tickerStateRef = useRef(createLiveTickerState())
  const prevCoinIdRef = useRef<string | null>(null)
  const [tickerPin, setTickerPin] = useState<LiveTickerPin | null>(null)

  useEffect(() => {
    if (isSelectedDelisted) return
    const state = tickerStateRef.current
    if (prevCoinIdRef.current !== selectedCoin.id) {
      prevCoinIdRef.current = selectedCoin.id
      state.pin = null
      state.seenIds.clear()
      seedHistoricalAlerts(state, selectedRoom.feed, nowSec, LIVE_ALERT_HOLD_MS)
    }
    const nextPin = syncLiveTickerPin(state, selectedRoom.feed, Date.now(), LIVE_ALERT_HOLD_MS)
    setTickerPin(prev => {
      if (!prev && !nextPin) return prev
      if (prev && nextPin && prev.id === nextPin.id && prev.expiresAtMs === nextPin.expiresAtMs) {
        return prev
      }
      return nextPin ? { ...nextPin } : null
    })
  }, [selectedCoin.id, selectedRoom.feed, isSelectedDelisted, nowSec])

  useEffect(() => {
    if (!tickerPin || isSelectedDelisted) return
    const remainingMs = Math.max(16, tickerPin.expiresAtMs - Date.now())
    const timerId = window.setTimeout(() => {
      if (tickerStateRef.current.pin?.id === tickerPin.id) {
        tickerStateRef.current.pin = null
      }
      setTickerPin(prev => (prev?.id === tickerPin.id ? null : prev))
    }, remainingMs)
    return () => window.clearTimeout(timerId)
  }, [tickerPin, isSelectedDelisted])

  const nowMs = Date.now()
  const tickerView = selectLiveTickerView({
    state: { pin: tickerPin, seenIds: tickerStateRef.current.seenIds },
    feed: selectedRoom.feed,
    latestChat,
    latestChatReported,
    nowSec,
    serverOffsetMs,
    nowMs
  })

  return (
    isSelectedDelisted ? (
      <div className="chart-tab-stack delisted-stack">
        <div className="chart-box delisted-chart">
          <ChartCanvas
            room={selectedRoom}
            playback={playback}
            coin={selectedCoin}
            position={selectedPos}
            nowSec={nowSec}
            timeframeSec={timeframeSec}
            onTimeframeChange={setTimeframeSec}
            theme={theme}
            serverOffsetMs={serverOffsetMs}
            showTopTimeframeBar={false}
          />
        </div>
        <div className="settlement-panel">
          {(() => {
            const s = selectedRoom.settlement
            if (!s) return <div className="settlement-card">결산 정보를 불러오는 중입니다...</div>
            const rec = s.receipt
            return (
              <>
                <div className="settlement-card">
                  <div className="settlement-head">
                    <strong>{selectedCoin.delistable ? `시즌 ${s.season} 결산` : '거래 결산'}</strong>
                    <div className="settlement-meta-pills tabular">
                      <span>생존 {formatChartTime(s.survivalSec)}</span>
                      <span>종가 {formatPriceBean(s.lastTradingPrice)}</span>
                    </div>
                  </div>

                  {rec ? (
                    <div className={`settlement-receipt tabular ${rec.pnl >= 0 ? 'up' : 'down'}`}>
                      <div className="settlement-receipt-row">
                        <span>
                          내 시즌 손익
                          {rec.defensePrice != null && (
                            <span className="defense-chip">
                              <ShieldIcon size={11} />
                              손절 방어 {formatPriceBean(rec.defensePrice)}
                            </span>
                          )}
                        </span>
                        <strong className={rec.pnl >= 0 ? 'color-up' : 'color-down'}>
                          {formatSignedBean(rec.pnl)}
                        </strong>
                      </div>
                      <div className="settlement-receipt-sub">
                        <span>최고가 대비 낙폭 -{rec.drawdownPct.toFixed(1)}%</span>
                        <span>{rec.label}</span>
                      </div>
                    </div>
                  ) : (
                    <div className="settlement-empty">이번 시즌 미참여 · 다음 상장 대기 중</div>
                  )}

                  <div className="settlement-cols">
                    <div className="settlement-col">
                      <h4>탈출 TOP 3</h4>
                      {s.topExits.length === 0 ? (
                        <div className="settlement-empty-sm">수익 탈출 기록 없음</div>
                      ) : (
                        s.topExits.map((ex, i) => (
                          <div key={`${ex.name}-${i}`} className="settlement-list-row tabular">
                            <span className={ex.isPlayer ? 'color-gold bold' : ''}>
                              {i + 1}. {ex.name}
                              {ex.isPlayer ? '(나)' : ''}
                            </span>
                            <strong className="color-up">+{formatBean(ex.pnl)}</strong>
                          </div>
                        ))
                      )}
                    </div>
                    <div className="settlement-col">
                      <h4>최고점 물림</h4>
                      {s.mostTrapped ? (
                        <div className="settlement-trapped tabular">
                          <strong>{s.mostTrapped.name}</strong>
                          <span>진입 {formatPriceBean(s.mostTrapped.entryPrice)}</span>
                          <span className="color-down">-{formatBean(s.mostTrapped.loss)}</span>
                        </div>
                      ) : (
                        <div className="settlement-empty-sm">물림 기록 없음</div>
                      )}
                    </div>
                  </div>
                </div>

                <div className="risk-awareness-line">
                  <ShieldIcon size={13} />
                  <span>{COPY.riskAwareness}</span>
                </div>
              </>
            )
          })()}
        </div>
      </div>
    ) : (
      <div className="chart-tab-stack">
        {/* Compact Top LIVE Alert Ticker Bar */}
        <button
          type="button"
          className={`live-ticker-bar tabular${tickerView.tone !== 'neutral' ? ` alert-${tickerView.tone}` : ''}${tickerView.isPinned && tickerView.highlight ? ' is-flash' : ''}`}
          onClick={onShowTalk}
        >
          {tickerView.isPinned && tickerView.highlight && tickerView.id && (
            <span
              key={tickerView.id}
              className={`live-ticker-flash tone-${tickerView.tone}`}
              aria-hidden="true"
            />
          )}
          <span className={`live-pill compact${wsMode === 'local' ? ' is-local' : ''}`}>
            <span className="live-dot" />
            {wsMode === 'live' ? 'LIVE' : '로컬'}
          </span>
          {tickerView.badge && (
            <span className={`alert-badge compact tone-${tickerView.tone}`}>
              {tickerView.badge}
            </span>
          )}
          {tickerView.kind === 'bot' ? (
            <span className="chat-preview-text with-ai">
              <span className="chat-preview-sender">{tickerView.sender || '개미'}</span>
              <span className="chat-ai-badge compact" aria-label="AI 봇">
                AI
              </span>
              <span className="chat-preview-msg">{tickerView.text}</span>
            </span>
          ) : (
            <span className={`chat-preview-text${tickerView.tone !== 'neutral' ? ` ticker-tone-${tickerView.tone}` : ''}`}>
              {tickerView.text}
            </span>
          )}
          <span className="chat-preview-arrow">›</span>
        </button>

        {/* Top Timeframe Pills */}
        <div className="chart-tf-pills" role="tablist" aria-label="차트 봉 주기">
          {TIMEFRAMES.map(tf => (
            <button
              key={tf.sec}
              type="button"
              role="tab"
              aria-selected={timeframeSec === tf.sec}
              className={`tf-pill-btn${timeframeSec === tf.sec ? ' active' : ''}`}
              onClick={() => setTimeframeSec(tf.sec)}
            >
              {tf.label}
            </button>
          ))}
        </div>

        <div data-tour-id="chart" className="chart-box tall">
          <ChartCanvas
            room={selectedRoom}
            playback={playback}
            coin={selectedCoin}
            position={selectedPos}
            nowSec={nowSec}
            timeframeSec={timeframeSec}
            onTimeframeChange={setTimeframeSec}
            theme={theme}
            serverOffsetMs={serverOffsetMs}
            showTopTimeframeBar={false}
          />
        </div>

        {/* Thin Long/Short ratio bar */}
        {(() => {
          const longPct = Math.round(selectedRoom.longRatio * 100)
          const shortPct = Math.round(selectedRoom.shortRatio * 100)
          return (
            <div className="tug-bar-wrap">
              <div className="tug-labels tabular">
                <span className="long">롱 {longPct}% ({formatCompactBean(selectedRoom.longPool)})</span>
                <span className="short">공매도 {shortPct}% ({formatCompactBean(selectedRoom.shortPool)})</span>
              </div>
              <div className="tug-bar">
                <div className="tug-long" style={{ width: `${longPct}%` }} />
              </div>
            </div>
          )
        })()}
      </div>
    )
  )
}
