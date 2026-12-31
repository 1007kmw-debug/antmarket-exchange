import { type MarketState } from '../engine'
import { formatBean } from '../currency'
import { NICKNAME_MAX_LEN, type LeaderboardStats } from '../leaderboard'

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
  setRankTab: (tab:RankSubTab)=>void
  traderId: string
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
  traderId
}: Props) {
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
