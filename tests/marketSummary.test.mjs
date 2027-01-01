import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import {
  computeBalanceSummary,
  formatConciseNoticeText,
  formatNoticeDirectionLabel,
  resolveNoticeDirection
} from '../src/marketSummary.ts'

test('computeBalanceSummary handles zero games and no open positions', () => {
  const s = computeBalanceSummary({
    cashBeans: 1_000_000,
    activeMarginBeans: 0,
    openPositionCount: 0,
    unrealizedPnl: 0,
    winCount: 0,
    lossCount: 0
  })

  assert.equal(s.hasOpenPositions, false)
  assert.equal(s.availablePct, 0)
  assert.equal(s.activePct, 0)
  assert.equal(s.availableText, '1,000,000콩')
  assert.equal(s.activeMarginText, '0콩')
  assert.equal(s.unrealizedPnlTone, 'flat')
  assert.equal(s.unrealizedPnlText, '0콩')
  assert.equal(s.winRateText, '—')
  assert.equal(s.recordText, '0전')
})

test('computeBalanceSummary calculates allocation ratios, win rate, and unrealized PnL', () => {
  const profit = computeBalanceSummary({
    cashBeans: 750_000,
    activeMarginBeans: 250_000,
    openPositionCount: 2,
    unrealizedPnl: 12_400,
    winCount: 3,
    lossCount: 2
  })

  assert.equal(profit.hasOpenPositions, true)
  assert.equal(profit.availablePct, 75)
  assert.equal(profit.activePct, 25)
  assert.equal(profit.availableText, '750,000콩')
  assert.equal(profit.activeMarginText, '250,000콩')
  assert.equal(profit.unrealizedPnlTone, 'up')
  assert.equal(profit.unrealizedPnlText, '+12,400콩')
  assert.equal(profit.winRateText, '60%')
  assert.equal(profit.recordText, '3승 2패')

  const loss = computeBalanceSummary({
    cashBeans: 200_000,
    activeMarginBeans: 300_000,
    openPositionCount: 1,
    unrealizedPnl: -8_200,
    winCount: 1,
    lossCount: 2
  })

  assert.equal(loss.unrealizedPnlTone, 'down')
  assert.equal(loss.unrealizedPnlText, '-8,200콩')
  assert.equal(loss.winRateText, '33%')
  assert.equal(loss.recordText, '1승 2패')
})

test('resolveNoticeDirection respects driftBias and falls back for LIVE server driftBias 0', () => {
  assert.equal(resolveNoticeDirection(null), 'neutral')
  assert.equal(
    resolveNoticeDirection({
      id: 'custom_up',
      title: '테스트',
      effectLabel: '혼조',
      driftBias: 0.004
    }),
    'up'
  )
  assert.equal(
    resolveNoticeDirection({
      id: 'custom_down',
      title: '테스트',
      effectLabel: '혼조',
      driftBias: -0.003
    }),
    'down'
  )
  assert.equal(
    resolveNoticeDirection({
      id: 'semi_export',
      title: '반도체 수출 지표 호조',
      effectLabel: '반도체·AI 테마 상승 우세',
      driftBias: 0
    }),
    'up'
  )
  assert.equal(
    resolveNoticeDirection({
      id: 'crypto_inflow',
      title: '주요 거래소 대형 자금 유입',
      effectLabel: '디지털자산 상승 우세',
      driftBias: 0
    }),
    'up'
  )
  assert.equal(
    resolveNoticeDirection({
      id: 'bigtech_rally',
      title: '글로벌 빅테크 실적 기대감 확대',
      effectLabel: '빅테크·모빌 상승 우세',
      driftBias: 0
    }),
    'up'
  )
  assert.equal(
    resolveNoticeDirection({
      id: 'bigtech_caution',
      title: '글로벌 수급 불안 확대',
      effectLabel: '빅테크·모빌 하락 우세',
      driftBias: 0
    }),
    'down'
  )
  assert.equal(
    resolveNoticeDirection({
      id: 'platform_earnings',
      title: '국내 플랫폼 실적 경계감',
      effectLabel: '국내 플랫폼 하락 우세',
      driftBias: 0
    }),
    'down'
  )
  assert.equal(
    resolveNoticeDirection({
      id: 'market_vol',
      title: '단기 수급 쏠림 경보',
      effectLabel: '전 종목 변동성 확대',
      driftBias: 0
    }),
    'neutral'
  )

  assert.equal(formatNoticeDirectionLabel('up'), '상승 우세')
  assert.equal(formatNoticeDirectionLabel('down'), '하락 우세')
  assert.equal(formatNoticeDirectionLabel('neutral'), '변동성 주의')
})

test('formatConciseNoticeText trims verbose suffixes and handles missing events', () => {
  assert.equal(formatConciseNoticeText(null), '시장 정상 거래 중')
  assert.equal(formatConciseNoticeText({ title: '   ' }), '시장 정상 거래 중')
  assert.equal(formatConciseNoticeText({ title: '반도체 수출 지표 호조' }), '반도체 수출 지표 호조')
  assert.equal(formatConciseNoticeText({ title: '단기 수급 쏠림 경보' }), '단기 수급 쏠림')
  assert.equal(formatConciseNoticeText({ title: '안전자산 선호 확산 안내' }), '안전자산 선호 확산')
  assert.equal(formatConciseNoticeText({ title: '소식' }), '소식')
})

test('marketSummary and MarketTab contain zero banned or Toss-signature expressions', () => {
  const files = [
    new URL('../src/marketSummary.ts', import.meta.url),
    new URL('../src/views/MarketTab.tsx', import.meta.url)
  ]
  const bannedPatterns = [
    /KRW/i,
    /배팅/u,
    /한강/u,
    /폐지\s*줍기/u,
    /러그풀/u,
    /먹튀/u,
    /구매하기/u,
    /판매하기/u,
    /내\s*주식/u,
    /조건\s*주문/u,
    /주식\s*모으기/u,
    /주주/u,
    /지난\s*정규장보다/u,
    /\d[\d,.]*\s*원(?![가-힣])/u
  ]

  for (const file of files) {
    const content = readFileSync(file, 'utf8')
    const strings = content.match(/'[^']*'|`[^`]*`|>[^{}<]+</g) ?? []
    for (const piece of strings) {
      const textOnly = piece.replaceAll('price-krw', '')
      for (const re of bannedPatterns) {
        assert.equal(re.test(textOnly), false, `${file.pathname} matched ${re} in ${piece}`)
      }
    }
  }
})

test('MarketTab coin-sub isolates theme badge from ellipsis truncation in both themes', () => {
  const tsx = readFileSync(new URL('../src/views/MarketTab.tsx', import.meta.url), 'utf8')
  const css = readFileSync(new URL('../src/styles/market.css', import.meta.url), 'utf8')

  assert.doesNotMatch(tsx, /MiniSparkline|market-header|spark-wrap|rider-count|room\.riders|명 참여/)
  assert.match(tsx, /className="coin-open"[^]*?index \+ 1[^]*?<AssetBadge[^]*?<span className="coin-name-text">\{coin\.name\}<\/span>\s*<span className="coin-ticker">\{coin\.ticker\}<\/span>[^]*?coin-sub"[^]*?formatPriceBean\(price\)[^]*?formatSignedPercent\(pct\)[^]*?<\/button>\s*<button[^]*?aria-pressed=\{isFav\}/)
  assert.match(tsx, /\{coin\.delistable && \(\s*<span className="coin-sub-meta">[^]*?<\/span>\s*\)\}\s*\{isEventMatch && \(\s*<span className="theme-event-tag">/)
  const coinSubJsx = tsx.match(/<span className="coin-sub">([\s\S]*?)<\/span>\s*<\/span>\s*<\/button>/)?.[1] ?? ''
  assert.doesNotMatch(coinSubJsx, /coin\.ticker/)
  assert.match(css, /\.coin-open \.coin-name\s*\{[^}]*min-width:\s*0;[^}]*overflow:\s*hidden/)
  assert.match(css, /\.coin-ticker\s*\{[^}]*flex-shrink:\s*0;[^}]*white-space:\s*nowrap/)
  assert.match(css, /\.coin-open \.coin-sub\s*\{[^}]*flex-wrap:\s*nowrap/)

  const coinSubBlock = css.match(/^\.coin-sub\s*\{[^}]*\}/m)?.[0] ?? ''
  assert.match(coinSubBlock, /display:\s*flex/)
  assert.match(coinSubBlock, /min-width:\s*0/)

  const metaBlock = css.match(/\.coin-sub-meta\s*\{[^}]*\}/)?.[0] ?? ''
  assert.match(metaBlock, /min-width:\s*0/)
  assert.match(metaBlock, /overflow:\s*hidden/)
  assert.match(metaBlock, /text-overflow:\s*ellipsis/)
  assert.match(metaBlock, /white-space:\s*nowrap/)

  const badgeBlock = css.match(/\.coin-sub\s+\.theme-event-tag\s*\{[^}]*\}/)?.[0] ?? ''
  assert.match(badgeBlock, /flex-shrink:\s*0/)
  assert.match(badgeBlock, /white-space:\s*nowrap/)
  assert.match(css, /\[data-theme='light'\]\s+\.coin-sub\s+\.theme-event-tag\s*\{[^}]*color:\s*#9a6200/)
})

test('rebranded coins and copy contain zero legacy meme names, banned terms, or real brand names', () => {
  const coinsSrc = readFileSync(new URL('../src/coins.ts', import.meta.url), 'utf8')
  const copySrc = readFileSync(new URL('../src/copy.ts', import.meta.url), 'utf8')
  const combined = `${coinsSrc}\n${copySrc}`

  const forbidden = [
    '월요일삭제', '민초단', '김부장탈모', '탕후루', '야근수당', '금요점심', '화성갈끄니까',
    '아아수혈', '점메추', '지각버스', '정시퇴근', '낮잠예약', '이불밖', '냥이식빵',
    '우산챙김', '택배출발', '주말순삭', '월급통장', '오후간식', '양말한짝', '팀플마감',
    '퇴근5분전', '탕비실과자', '알람미루기', '빈자리발견',
    '스카이닉스', 'SKNX', '한대모빌', 'HDMB', '골드바', 'GLDB', '실버바', 'SLVB',
    '나스덕', 'NSDK', '커머스온', 'CMON', '크루드오일', 'COIL', '네추럴가스', 'NGAS',
    '퀀텀칩', 'QNTM', '리펄스', 'RPLC',
    '직장인 테마', '식음료 테마', '일상·통근', '점심시간', '오후 간식 타임', '소나기',
    '실물·에너지', '귀금속', '오일', 'commodity',
    '삼성전자', 'SK하이닉스', '하이닉스', '엔비디아', '애플', '마이크로소프트', '테슬라', '현대차',
    '구글', '넷플릭스', '메타', '쿠팡', '팔란티어', '속슬', '스페이스X',
    '카카오', '네이버', '비트코인', '이더리움', '솔라나', '도지코인', '나스닥',
    'BTC', 'ETH', 'NVDA', 'AAPL', 'MSFT', 'TSLA', 'SOXL', 'META', 'GOOGL', 'NFLX', 'CPNG', 'PLTR', 'XRP', '005930',
    'KRW', '배팅', '한강', '폐지 줍기', '러그풀', '먹튀', '원유', '원자재', '원인',
    '구매하기', '판매하기', '내 주식', '조건 주문', '주식 모으기', '주주', '지난 정규장보다'
  ]
  for (const term of forbidden) {
    assert.equal(combined.includes(term), false, `unexpected forbidden term found: ${term}`)
  }
  assert.equal(/(?<![가-힣])리플(?!즈)/u.test(combined), false, 'unexpected real coin name 리플')
  assert.equal(/원/u.test(coinsSrc), false, 'unexpected 원 character in src/coins.ts')
})
