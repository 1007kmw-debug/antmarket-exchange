import { INITIAL_SEED, type MarketState } from '../engine'
import { type LeaderboardResponse, type WalletDto } from '../api'
import { formatBean, formatSignedPercent } from '../currency'
import { NICKNAME_MAX_LEN, type LeaderboardStats } from '../leaderboard'
import { formatSignedBean } from '../uiFormat'

export type RankSubTab = 'equity' | 'betray' | 'hanriver'

type Props = {
  m: MarketState
  stats: LeaderboardStats | null
  nickname: string
  setNickname: (name: string) => void
  nickSaved: boolean
  setNickSaved: (saved: boolean) => void
  handleSaveNick: (event: React.FormEvent) => void
  rankTab: RankSubTab
  setRankTab: (tab: RankSubTab) => void
  traderId: string
  isServerMode?: boolean
  serverLeaderboard?: LeaderboardResponse | null
  serverLeaderboardLoading?: boolean
  myPublicId?: string
  myEquity?: number
  myWallet?: WalletDto | null
  onRefreshServerLeaderboard?: () => void
}

export function RankingTab({
  m,
  stats,
  nickname,
  setNickname,
  nickSaved,
  setNickSaved,
  handleSaveNick,
  rankTab,
  setRankTab,
  traderId,
  isServerMode = false,
  serverLeaderboard = null,
  serverLeaderboardLoading = false,
  myPublicId = '',
  myEquity = 0,
  myWallet = null,
  onRefreshServerLeaderboard
}: Props) {
  if (isServerMode) {
    const rankings = serverLeaderboard?.rankings ?? []
    const myRank = serverLeaderboard?.myRank ?? null
    const myServerEntry = myPublicId ? rankings.find(r => r.publicId === myPublicId) : undefined
    const displayEquity = myServerEntry?.totalEquity ?? myEquity
    const displayUnrealized = myServerEntry?.unrealizedPnl ?? (myWallet ? myEquity - myWallet.cashBeans : 0)
    const displayReturn = myServerEntry?.returnRate ?? ((displayEquity - INITIAL_SEED) / INITIAL_SEED) * 100
    const displayWinRate = myServerEntry?.winRate ?? (
      myWallet
        ? (myWallet.winCount / Math.max(1, myWallet.winCount + myWallet.lossCount)) * 100
        : 0
    )

    return (
      <>
        <div className="section-card">
          <div className="rank-head-row">
            <h3>실시간 랭킹 · 실제 유저</h3>
            <button
              type="button"
              className="rank-refresh-btn"
              disabled={serverLeaderboardLoading}
              onClick={onRefreshServerLeaderboard}
            >
              {serverLeaderboardLoading ? '갱신 중...' : '새로고침'}
            </button>
          </div>
          <form className="nick-form" onSubmit={handleSaveNick}>
            <input
              type="text"
              maxLength={NICKNAME_MAX_LEN}
              value={nickname}
              onChange={e => {
                setNickname(e.target.value)
                setNickSaved(false)
              }}
              placeholder="닉네임 (최대 12자)"
            />
            <button type="submit">{nickSaved ? '저장됨' : '저장'}</button>
          </form>

          <div className="rank-my-card tabular">
            <div className="rank-my-main">
              <div className="rank-my-left">
                <span className="rank-my-badge">
                  {myRank != null ? `${myRank}위` : '집계 중'}
                </span>
                <div className="rank-user">
                  <div className="rank-name">
                    {nickname} <span className="color-gold small-tag">(나)</span>
                  </div>
                  <div className="rank-sub">
                    수익률{' '}
                    <span className={displayReturn >= 0 ? 'color-up' : 'color-down'}>
                      {formatSignedPercent(displayReturn, 1)}
                    </span>
                    {' · '}승률 {displayWinRate.toFixed(0)}%
                  </div>
                </div>
              </div>
              <div className="rank-score">
                <span className="color-gold">{formatBean(displayEquity)}</span>
                <div className={`rank-sub ${displayUnrealized >= 0 ? 'color-up' : 'color-down'}`}>
                  평가 {formatSignedBean(displayUnrealized)}
                </div>
              </div>
            </div>
            {myRank != null && myRank > 50 && (
              <div className="rank-my-note">현재 상위 50위 밖 · 총 자산 기준 실시간 집계</div>
            )}
          </div>
        </div>

        <div className="section-card">
          <h3>TOP 50</h3>
          {serverLeaderboardLoading && rankings.length === 0 ? (
            <div className="muted-empty center-pad">실제 유저 랭킹을 불러오는 중입니다...</div>
          ) : rankings.length === 0 ? (
            <div className="muted-empty center-pad">아직 집계된 유저가 없습니다.</div>
          ) : (
            rankings.map(entry => {
              const isMe = !!myPublicId && entry.publicId === myPublicId
              return (
                <div key={entry.publicId} className={`rank-item${isMe ? ' is-me' : ''}`}>
                  <span className={`rank-num tabular${entry.rank <= 3 ? ' top' : ''}`}>
                    {entry.rank}
                  </span>
                  <div className="rank-user">
                    <div className="rank-name">
                      {entry.nickname}{' '}
                      {isMe && <span className="color-gold small-tag">(나)</span>}
                    </div>
                    <div className="rank-title tabular">
                      가용 {formatBean(entry.cashBeans)} · 승률 {entry.winRate.toFixed(0)}%
                    </div>
                  </div>
                  <div className="rank-score tabular">
                    <span className="color-gold">{formatBean(entry.totalEquity)}</span>
                    <div className={`rank-sub ${entry.returnRate >= 0 ? 'color-up' : 'color-down'}`}>
                      {formatSignedPercent(entry.returnRate, 1)}
                    </div>
                  </div>
                </div>
              )
            })
          )}
        </div>
      </>
    )
  }

  const rankList = stats
    ? rankTab === 'equity'
      ? stats.topEquity
      : rankTab === 'betray'
        ? stats.topBetrayers
        : stats.topHanRiver
    : []

  return (
    <>
      <div className="section-card">
        <h3>오늘의 랭킹 {stats?.source === 'local' ? '· 로컬' : '· 실시간'}</h3>
        <form className="nick-form" onSubmit={handleSaveNick}>
          <input
            type="text"
            maxLength={NICKNAME_MAX_LEN}
            value={nickname}
            onChange={e => {
              setNickname(e.target.value)
              setNickSaved(false)
            }}
            placeholder="닉네임 (최대 12자)"
          />
          <button type="submit">{nickSaved ? '저장됨' : '저장'}</button>
        </form>
        <div className="rank-summary tabular">
          참가 {stats?.totalTraders ?? 0}명 · 오늘 평균 자산{' '}
          <strong className="color-gold">{formatBean(stats?.avgEquity ?? 0)}</strong>
        </div>
        <div className="rank-queue-line tabular">
          <span>실시간 파산 구제 대기</span>
          <strong className="color-info">{m.hanRiverQueue}명</strong>
        </div>
      </div>

      <div className="filter-bar">
        {[
          { id: 'equity', label: '자산 TOP 20' },
          { id: 'betray', label: '이탈왕' },
          { id: 'hanriver', label: '파산왕' }
        ].map(rt => (
          <button
            key={rt.id}
            type="button"
            className={`filter-chip${rankTab === rt.id ? ' active' : ''}`}
            onClick={() => setRankTab(rt.id as RankSubTab)}
          >
            {rt.label}
          </button>
        ))}
      </div>

      <div className="section-card">
        {rankList.length === 0 ? (
          <div className="muted-empty center-pad">
            아직 기록이 없습니다. 첫 번째 주인공이 되어보세요!
          </div>
        ) : (
          rankList.map((entry, idx) => {
            const isMe = !!traderId && entry.id === traderId
            return (
              <div key={entry.id} className={`rank-item${isMe ? ' is-me' : ''}`}>
                <span className={`rank-num tabular${idx < 3 ? ' top' : ''}`}>{idx + 1}</span>
                <div className="rank-user">
                  <div className="rank-name">
                    {entry.nickname}{' '}
                    {isMe && <span className="color-gold small-tag">(나)</span>}
                  </div>
                  <div className="rank-title">{entry.title}</div>
                </div>
                <div className="rank-score tabular">
                  {rankTab === 'equity' ? (
                    <>
                      <span className="color-gold">{formatBean(entry.equity)}</span>
                      <div className="rank-sub">
                        최고 +{Math.max(0, Math.round((entry.maxMult - 1) * 100))}%
                      </div>
                    </>
                  ) : rankTab === 'betray' ? (
                    <span className="color-gold">{entry.betrayals}회</span>
                  ) : (
                    <span className="color-info">{entry.bankruptcies}회</span>
                  )}
                </div>
              </div>
            )
          })
        )}
      </div>
    </>
  )
}
