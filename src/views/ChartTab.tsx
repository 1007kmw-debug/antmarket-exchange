import { type ChatMessageDto } from '../api'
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
                    <strong>시즌 {s.season} 결산</strong>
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

        <div className="chart-box tall">
          <ChartCanvas
            room={selectedRoom}
            playback={playback}
            coin={selectedCoin}
            position={selectedPos}
            nowSec={nowSec}
            timeframeSec={timeframeSec}
            onTimeframeChange={setTimeframeSec}
            theme={theme}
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

        {/* 1-Line Latest 한줄톡 Preview */}
        {(() => {
          const latestMsg = selectedRoom.feed[0]
          const latestChatLocalSec = latestChat
            ? nowSec + (latestChat.createdAt - (Date.now() + serverOffsetMs)) / 1000
            : -Infinity
          const useHumanChat = !!latestChat && (!latestMsg || latestChatLocalSec >= latestMsg.at)
          const isBotPreview = !useHumanChat && !!latestMsg && latestMsg.kind === 'shill' && !latestMsg.isSelf

          return (
            <button
              type="button"
              className="chat-preview-strip"
              onClick={onShowTalk}
            >
              <span className={`live-pill compact${wsMode === 'local' ? ' is-local' : ''}`}>
                <span className="live-dot" />
                {wsMode === 'live' ? 'LIVE' : '로컬'}
              </span>
              {isBotPreview && latestMsg ? (
                <span className="chat-preview-text with-ai">
                  <span className="chat-preview-sender">{latestMsg.sender || '개미'}</span>
                  <span className="chat-ai-badge compact" aria-label="AI 봇">
                    AI
                  </span>
                  <span className="chat-preview-msg">{latestMsg.text}</span>
                </span>
              ) : (
                <span className="chat-preview-text">
                  {useHumanChat && latestChat
                    ? latestChatReported
                      ? '신고 접수된 메시지입니다'
                      : `${latestChat.senderNickname || '개미'}: ${latestChat.text}`
                    : latestMsg
                      ? latestMsg.kind === 'shill'
                        ? `${latestMsg.sender || '개미'}: ${latestMsg.text}`
                        : latestMsg.text
                      : '한줄톡에서 의견을 나눠보세요'}
                </span>
              )}
              <span className="chat-preview-arrow">›</span>
            </button>
          )
        })()}
      </div>
    )
  )
}
