import { Metric, pnlTone } from './Records'
import { useState } from 'react'
import { formatPredictionChange, getRoomQuotePrice } from '../chartUtils'
import { formatBean, formatCompactBean, formatPriceBean } from '../currency'
import type { MarketState } from '../engine'
import { TrophyNavIcon, WaveBoltIcon } from '../Icons'
import { tierLabels, tiers, rate, timeLeft, useLeagueRead, type LeagueUI, type Prediction, type Referral } from '../leagueApi'
import { BottomSheet, ModalHeader } from '../sheets/BottomSheet'
import { formatSignedBean } from '../uiFormat'
import { Segments } from './Lobby'
import { PredictionClashArena } from './PredictionClashArena'

type Props = { league: LeagueUI }
type Links = Props & { rank: (scope: number) => void; openDuel: () => void }

function CodeBox({ code, league }: Props & { code: string }) {
  async function copy() {
    try {
      await navigator.clipboard.writeText(code)
      league.toast('코드를 복사했어요.')
    } catch { league.toast('코드를 길게 눌러 복사해 주세요.') }
  }
  return <div className="league-code pair"><b>{code}</b><button onClick={copy}>복사</button></div>
}

function CodeInput({ league, duel, done }: Props & { duel?: boolean; done?: () => void }) {
  const [code, change] = useState('')
  return <form className="league-input" onSubmit={async e => {
    e.preventDefault()
    const ok = await league.post(duel ? '/duel/join' : '/referral/redeem', { code },
      duel ? '24시간 대결을 시작했어요.' : '두 계좌에 각각 1,000,000콩이 지급됐어요.')
    if (ok) { change(''); done?.() }
  }}>
    <input aria-label={duel ? '대결 코드' : '초대 코드'} placeholder="코드 6자리" maxLength={6}
      autoComplete="off" autoCapitalize="characters" value={code}
      onChange={e => change(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))}/>
    <button className="amber" disabled={league.busy || code.length !== 6 || !league.live}>
      {duel ? '입장' : '등록'}
    </button>
  </form>
}

export function InviteCards({ league }: Props) {
  const result = useLeagueRead<Referral>(league.live ? '/referral/me' : null, league.revision, 30000)
  const invite = result?.data
  return <>
    <section data-tour-id="invite" className="section-card">
      <div className="pair invite-head">
        <h3>친구 초대</h3>
        <span className="reward-pill">+{formatCompactBean(invite?.reward ?? 1_000_000)}</span>
      </div>
      {invite ? <>
        <p>친구가 내 코드를 등록하면 둘 다 {formatBean(invite.reward)}을 받아요.{invite.inviteCap ? ` (초대 보상 최대 ${invite.inviteCap}회 · ${invite.inviteCount ?? 0}/${invite.inviteCap})` : ''}</p>
        <CodeBox code={invite.code} league={league}/>
      </> : <p>{result?.failed ? '초대 코드를 불러오지 못했어요.' : league.message}</p>}
    </section>
    <section className="section-card">
      <h3>초대 코드 넣기</h3>
      {invite?.redeemed ? <p>초대 보너스를 이미 받았어요.</p> : <>
        <p>다른 야수의 초대 코드는 한 번만 등록할 수 있어요.</p>
        <CodeInput league={league}/>
      </>}
    </section>
  </>
}

export function DuelSheet({ league, close, ranks }: Props & { close: () => void; ranks: () => void }) {
  const [mode, change] = useState(0)
  const [joinCode, setJoinCode] = useState('')
  const { duel, now } = league
  const open = duel && duel.status !== 'none' && duel.status !== 'finished'
  const copyCode = async (code: string) => {
    try {
      await navigator.clipboard.writeText(code)
      league.toast('코드를 복사했어요.')
    } catch { league.toast('코드를 길게 눌러 복사해 주세요.') }
  }
  const subtitle = !duel
    ? '대결 정보를 불러오는 중이에요'
    : open
      ? duel.status === 'waiting'
        ? '코드를 친구에게 공유하면 대결이 시작돼요'
        : '24시간 수익률 대결이 진행 중이에요'
      : '두 야수가 모인 시점의 총자산으로 겨뤄요'
  return <BottomSheet className="duel-sheet" label="친구와 대결하기" onClose={close}>
    <ModalHeader title="친구와 대결하기" subtitle={subtitle} onClose={close} />
    {!duel ? (
      <div className="modal-cta-stack">
        <button type="button" className="modal-primary-btn" onClick={close}>확인</button>
      </div>
    ) : open ? <>
      <div className="modal-summary-list">
        <div className="modal-kv-row">
          <span className="modal-kv-label">대결 코드</span>
          <span className="modal-kv-val">
            <span>{duel.code}</span>
            <button type="button" className="modal-inline-copy" onClick={() => void copyCode(duel.code)}>복사</button>
          </span>
        </div>
        <div className="modal-kv-row">
          <span className="modal-kv-label">상태</span>
          <span className="modal-kv-val">
            <span className={`modal-tint-badge ${duel.status === 'waiting' ? 'gold' : 'muted'}`}>
              {duel.status === 'waiting' ? '대기 중' : '진행 중'}
            </span>
          </span>
        </div>
        <div className="modal-kv-row">
          <span className="modal-kv-label">{duel.status === 'waiting' ? '코드 만료까지' : '대결 종료까지'}</span>
          <span className="modal-kv-val">{timeLeft(duel.endsAt, now)}</span>
        </div>
      </div>
      <div className="modal-cta-stack">
        <button type="button" className="modal-primary-btn" onClick={ranks}>대결 순위 보기</button>
        <div className="modal-text-links">
          <button type="button" className="modal-text-link" onClick={close}>닫기</button>
        </div>
      </div>
    </> : <>
      <Segments labels={['코드 입장', '만들기']} selected={mode} change={change}/>
      {mode ? (
        <>
          <div className="modal-summary-list">
            <div className="modal-kv-row">
              <span className="modal-kv-label">대결 시간</span>
              <span className="modal-kv-val">24시간</span>
            </div>
            <div className="modal-kv-row">
              <span className="modal-kv-label">기준 자산</span>
              <span className="modal-kv-val">입장 시점 총자산</span>
            </div>
            <div className="modal-kv-row">
              <span className="modal-kv-label">코드 유효 시간</span>
              <span className="modal-kv-val">24시간</span>
            </div>
          </div>
          <div className="modal-cta-stack">
            <button
              type="button"
              className="modal-primary-btn"
              disabled={league.busy || !league.live}
              onClick={() => league.post('/duel/create', {}, '대결 코드를 만들었어요.')}
            >
              대결 코드 만들기
            </button>
            <div className="modal-text-links">
              <button type="button" className="modal-text-link" onClick={close}>다음에 하기</button>
            </div>
          </div>
        </>
      ) : (
        <form className="duel-code-form" onSubmit={async e => {
          e.preventDefault()
          const ok = await league.post('/duel/join', { code: joinCode }, '24시간 대결을 시작했어요.')
          if (ok) { setJoinCode(''); ranks() }
        }}>
          <input
            className="modal-single-input tabular"
            aria-label="대결 코드"
            placeholder="대결 코드 6자리"
            maxLength={6}
            autoComplete="off"
            autoCapitalize="characters"
            value={joinCode}
            onChange={e => setJoinCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))}
          />
          <div className="modal-cta-stack">
            <button
              type="submit"
              className="modal-primary-btn"
              disabled={league.busy || joinCode.length !== 6 || !league.live}
            >
              대결 입장하기
            </button>
            <div className="modal-text-links">
              <button type="button" className="modal-text-link" onClick={close}>다음에 하기</button>
            </div>
          </div>
        </form>
      )}
    </>}
  </BottomSheet>
}

function ContestSummary({ league, rank, hidden, variant = 'list' }: Pick<Links, 'league' | 'rank'> & { hidden?: boolean; variant?: 'list' | 'tiles' }) {
  if (!league.contest) return <p>{league.message}</p>
  if (variant === 'tiles') {
    return (
      <div className="contest-tracks contest-tiles">
        {league.contest.tiers.map(track => {
          const i = tiers.indexOf(track.tier)
          return (
            <button
              data-tour-demo
              key={track.tier}
              type="button"
              className={`contest-tile${track.stats ? ' joined' : ''}`}
              onClick={() => {
                league.changeTier(i)
                rank(1)
              }}
            >
              <div className="contest-tile-head">
                <b>{tierLabels[i]}</b>
                <span className="contest-tile-users tabular">{track.participants}명</span>
              </div>
              <div className="contest-tile-prize">
                <small>1위 상금</small>
                <strong className="tabular">{formatCompactBean(track.rewards[0])}</strong>
              </div>
              <span className={`contest-tile-foot tabular${track.stats && hidden === false ? ' ' + pnlTone(track.stats.returnRate) : ''}`}>
                {!track.stats ? `참가 +${formatCompactBean(track.joinReward)}` : hidden === false ? rate(track.stats.returnRate) : '참가 중'}
              </span>
            </button>
          )
        })}
      </div>
    )
  }
  return <div className="contest-tracks">
    {league.contest.tiers.map(track => {
      const i = tiers.indexOf(track.tier)
      return <button data-tour-demo key={track.tier} className="pair" onClick={() => {
        league.changeTier(i)
        rank(1)
      }}>
        <b>{tierLabels[i]}</b>
        <span><b>{track.participants}명</b> · {hidden === undefined
          ? <>1위 <b>{formatCompactBean(track.rewards[0])}</b></> : <b>{timeLeft(track.endsAt, league.now)}</b>}</span>
        <strong className={hidden === false ? pnlTone(track.stats?.returnRate) : ''}>{!track.stats ? `참가 +${formatCompactBean(track.joinReward)}` : hidden === false ? rate(track.stats.returnRate) : '참가 중'} ›</strong>
      </button>
    })}
  </div>
}

export function AccountLinks({ league, rank, openDuel, account, hidden }: Links & { account: () => void; hidden: boolean }) {
  const [chip, choose] = useState(0)
  const { duel, now } = league
  const match = duel && duel.status !== 'none' ? duel : null
  const stats = match?.status === 'waiting' ? null : match?.stats
  const heading = match?.status === 'finished' ? '대결 종료' :
    match?.status === 'waiting' ? '친구 입장 대기 중' : '친구 대결'
  const end = match?.endsAt
  return <>
    <div className="accounts">
      {['기본 계좌', '대회', '친구 대결'].map((name, i) =>
        <button key={name} aria-pressed={chip === i} onClick={() => {
          if (!i && !chip) account()
          else choose(i)
        }}>{name}</button>)}
    </div>
    {chip === 1 && <section className="section-card league-summary">
      <strong>야수왕 대회 · 내 수익률</strong>
      <ContestSummary league={league} rank={rank} hidden={hidden}/>
    </section>}
    {chip === 2 && <section className="section-card league-summary">
      <div className="pair"><strong>{heading}</strong>{end && <b>{timeLeft(end, now)}</b>}</div>
      {stats && hidden ? <p>자산을 숨겼어요.</p> : stats ? <>
        <Metric label="수익률" pnl={stats.profit}>{rate(stats.returnRate)}</Metric>
        <Metric label="손익" pnl={stats.profit}>{formatSignedBean(stats.profit)}</Metric>
        <Metric label="시작 자산">{formatBean(stats.startAsset)}</Metric>
        <Metric label="현재 자산">{formatBean(stats.asset)}</Metric>
      </> : <p>{!duel ? league.message : '기본 계좌의 총자산으로 참여해요.'}</p>}
      <button className="league-cta amber" onClick={() => !stats ? openDuel() : rank(chip)}>
        {stats ? '순위 보기' : '친구와 대결하기'}
      </button>
    </section>}
  </>
}

export function LeagueHome({ league, rank, openDuel, market }: Links & { market: MarketState }) {
  const [folded, fold] = useState(false)
  const [impact, setImpact] = useState<{ nonce: number; side: 'up' | 'down' | null }>({ nonce: 0, side: null })
  const result = useLeagueRead<Prediction>(league.live ? '/prediction/today' : null, league.revision, 4000)
  const prediction = result?.data
  const { now, duel } = league
  const coin = market.activeCoins.find(c => c.id === prediction?.coinId)
  const room = coin && market.rooms[coin.id]
  const currentPrice = prediction ? (coin && room ? getRoomQuotePrice(room, coin.basePrice) : prediction.price) : 0
  const change = prediction ? formatPredictionChange(currentPrice, prediction.reference) : null
  return <div data-tour-id="games">
    <section className="section-card league-open">
      <h3><TrophyNavIcon size={18}/> 열린 대회 · 대결</h3>
      <p className="league-note">참가만 해도 일간 +5만콩 · 주간 +15만콩 · 월간 +30만콩을 즉시 받아요.</p>
      <ContestSummary league={league} rank={rank} variant="tiles"/>
      <button data-tour-demo className="pair" onClick={openDuel}><b>친구와 대결하기</b>
        <span>{duel?.status === 'active' ? '진행 중' : duel?.status === 'waiting' ? '코드 확인' : '코드 입장 · 만들기'} ›</span>
      </button>
    </section>
    <section className="section-card prediction">
      <button className="pair" data-tour-demo aria-expanded={!folded} onClick={() => fold(!folded)}>
        <strong><WaveBoltIcon size={18}/>오늘의 방향 예측</strong><span>{folded ? '펼치기' : '접기'}</span>
      </button>
      {!folded && (prediction ? <>
        <div className="pair streak">
          <span className="stat-label">{prediction.streak ? <><b>{prediction.streak}일</b> 연속 적중</> : '첫 적중 도전'}</span>
          <span className="stat-label">적중 시 <b>+{formatBean(prediction.reward)}</b></span>
        </div>
        <div className="pair"><strong>{prediction.name}</strong><b>{timeLeft(prediction.endsAt, now)}</b></div>
        <div className="pair quote-vote">
          <span>기준가<b>{formatPriceBean(prediction.reference)}</b></span>
          <span>
            현재가
            <b className="quote-vote-live tabular">
              <span>{formatPriceBean(currentPrice)}</span>
              {change && <small className={`quote-vote-chg ${change.tone}`}>{change.label}</small>}
            </b>
          </span>
        </div>
        <p>매일 오전 9시에 기준가와 비교해요. 보합은 적중에서 제외돼요. 맞히면 +10만~30만콩을 받아요 (연속 적중 시 5만콩씩 증가).</p>
        <div className="vote-actions">
          {(['long', 'short'] as const).map((side, i) =>
            <button key={side} aria-pressed={prediction.choice === side}
              disabled={!!prediction.choice || league.busy || now >= prediction.endsAt}
              onClick={() => {
                setImpact(prev => ({ nonce: prev.nonce + 1, side: side === 'long' ? 'up' : 'down' }))
                void league.post('/prediction/vote', { side, day: prediction.day }, '오늘의 선택을 기록했어요.')
              }}>
              {prediction.choice === side ? '✓ ' : ''}{i ? '하락 (숏)' : '상승 (롱)'}
            </button>)}
        </div>
        <PredictionClashArena longPct={prediction.longPct} participants={prediction.participants}
          userVote={prediction.choice === 'long' ? 'up' : prediction.choice === 'short' ? 'down' : null}
          impactNonce={impact.nonce} impactSide={impact.side}/>
        {prediction.previous && <p>{prediction.previous.day} · {prediction.previous.direction === 'flat' ? '보합' :
          prediction.previous.direction === 'long' ? '상승' : '하락'} · {prediction.previous.bonus
            ? <><b className="reward">+{formatBean(prediction.previous.bonus)}</b> 지급</> : '다음 적중에 도전하세요'}</p>}
      </> : <p>{result?.failed ? '예측 기록을 다시 불러올게요.' : league.message}</p>)}
    </section>
  </div>
}
