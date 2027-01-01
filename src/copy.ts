import { CURRENCY_UNIT } from './currency.ts'

export type CopyMode = 'toss' | 'global'

export const DEFAULT_COPY_MODE: CopyMode = 'toss'

export type BotReactionKind = 'bigEntry' | 'scaleIn' | 'profitExit' | 'lossExit' | 'delistTrapped'
export type GlobalEventTheme = 'semi' | 'bigtech' | 'platform' | 'crypto' | 'commodity' | 'all'
export type GlobalEventTemplate = {
  id: string
  theme: GlobalEventTheme
  themeLabel: string
  title: string
  effectLabel: string
  driftBias: number
  volMult: number
}

export type CoinCopyOverride = {
  ticker: string
  name: string
  emoji: string
  tag: string
  rumors: string[]
  rugReasons: string[]
}

export type AppCopy = {
  brandName: string
  brandBadge: string
  pageTitle: string
  riskAwareness: string
  disclaimer: string
  longShills: string[]
  shortShills: string[]
  botLongChats: string[]
  botShortChats: string[]
  paidNewsLong: string[]
  paidNewsShort: string[]
  paidBroadcastLabel: (cost: string) => string
  paidBroadcastShortage: (cost: string) => string
  longBtn: string
  longEntrySub: string
  countdownEntrySub: string
  shortBtn: string
  shortBtnSub: string
  exitAllBtn: string
  exitAllSub: string
  exitHalfProfitSub: string
  exitHalfLossSub: string
  liveStartTicker: (seed: string) => string
  tierLabels: {
    ant: string
    shiller: string
    whale: string
    chaebol: string
  }
  botBadges: {
    whale: string
    shiller: string
    shorter: string
    diamond: string
    paper: string
  }
  titles: {
    betrayLegend: string
    bankruptFrequent: string
    chaebol: string
    whale: string
    highMult: string
    betraySingle: string
    winStreak: string
    bankruptOnce: string
    challenger: (seed: string) => string
  }
  perks: {
    antDesc: (seed: string) => string
    shillerName: string
    shillerDesc: (cost: string) => string
    whaleName: string
    whaleDesc: string
    chaebolName: string
    chaebolDesc: string
  }
  botNames: Record<string, string>
  botReactions: Record<BotReactionKind, ((nick: string) => string)[]>
  globalEvents: GlobalEventTemplate[]
  coinOverrides: Record<string, CoinCopyOverride>
}

const TOSS_COPY: AppCopy = {
  brandName: '개미마켓',
  brandBadge: 'SIM · 모의게임',
  pageTitle: '개미마켓 · SIM 모의게임',
  riskAwareness: '과열 구간 추격 진입은 손실이 빠릅니다. 미리 손절(SL) 기준을 세워보세요.',
  disclaimer: '실제 화폐·가상자산과 무관한 무료 모의 게임입니다.',
  longShills: ['상승 기대', '신중 관망', '추세 좋아 보여요', '분할 접근 중'],
  shortShills: ['고점 과열 같은데', '차익 실현 구간?', '변동성 주의보', '하락 전환 예상'],
  botLongChats: ['상승 추세 이어질까요?', '거래량 붙는 느낌!', '눌림목 구간 체크 중', '조금씩 분할 진입해요'],
  botShortChats: ['고점 과열 같은데', '차익 실현 구간?', '단기 급등 부담되네요', '하락 전환 주의해야 할 듯'],
  paidNewsLong: [
    '한줄톡 관심 급증 소식',
    `대형 참여자 500억${CURRENCY_UNIT} 규모 유입 관측`,
    '상위 자산 보유자 진입세 포착'
  ],
  paidNewsShort: [
    '단기 급등 후 대량 차익 실현 물량 포착',
    '거래량 둔화 및 변동성 경고 확산',
    '상장폐지 위험 구간 근접 주의보'
  ],
  paidBroadcastLabel: (cost: string) => `속보 띄우기 ${cost}`,
  paidBroadcastShortage: (cost: string) => `속보를 띄우려면 ${cost}이 필요합니다`,
  longBtn: '상승 진입 (LONG)',
  longEntrySub: '현재가 상승 진입',
  countdownEntrySub: '상장 시 기준가 진입',
  shortBtn: '하락 진입 (SHORT)',
  shortBtnSub: '하락 시 배율 수익 · 상폐 동결',
  exitAllBtn: '전량 청산',
  exitAllSub: '즉시 청산',
  exitHalfProfitSub: '수익 절반',
  exitHalfLossSub: '비중 절반',
  liveStartTicker: (seed: string) => `[LIVE] 개미마켓 모의 거래 시작 · 시드 ${seed} 지급`,
  tierLabels: {
    ant: '개미',
    shiller: '리더',
    whale: '고래',
    chaebol: '자산왕'
  },
  botBadges: {
    whale: '큰손',
    shiller: '리더',
    shorter: '공매도',
    diamond: '장기파',
    paper: '단타'
  },
  titles: {
    betrayLegend: '타이밍 이탈 장인',
    bankruptFrequent: '파산 구제 단골',
    chaebol: '개미마켓 자산왕',
    whale: '시장 큰손 참여자',
    highMult: '고수익 기록 보유자',
    betraySingle: '0.5초 탈출 장인',
    winStreak: '규칙 매매 승부사',
    bankruptOnce: '재도전 복구러',
    challenger: (seed: string) => `${seed} 챌린저`
  },
  perks: {
    antDesc: (seed: string) => `시드 ${seed} · 상승/하락/자동 청산 예약 및 한줄톡 참여 가능`,
    shillerName: '리더 (300만콩+)',
    shillerDesc: (cost: string) => `${cost} 속보 띄우기로 방 안 분위기에 영향`,
    whaleName: '큰손 고래 (1,000만콩+)',
    whaleDesc: '내 진입·청산 시 방 전체에 큰손 움직임 알림 자동 송출!',
    chaebolName: '개미마켓 자산왕 (5,000만콩+)',
    chaebolDesc: '오늘의 모의 게임 최상위 티어 · 랭킹 명예의 전당 등극'
  },
  botNames: {
    b1: '큰손트레이더',
    b2: '자산운용가',
    b3: '야수의심장',
    b4: '소액익절러',
    b5: '눈치탈출장인',
    b6: '반도체분석가',
    b7: '헤지전략가',
    b8: '스캘핑장인',
    b9: '하락장매니아',
    b10: '추세추종러',
    b11: '용돈투자러',
    b12: '차트분석가',
    b13: '퀀트개발자',
    b14: '장기보유러',
    b15: '신중파개미',
    b16: '분산투자러',
    b17: '분할진입파',
    b18: '단타승부사',
    b19: '속보알리미',
    b20: '하락장분석가'
  },
  botReactions: {
    bigEntry: [
      (nick: string) => `@${nick} 방금 큰 규모로 들어오시네요!`,
      (nick: string) => `@${nick} 지금 타이밍에 진입? 눈여겨봅니다`,
      (nick: string) => `@${nick} 물량 실리는 거 보니 기대되네요`
    ],
    scaleIn: [
      (nick: string) => `@${nick} 분할 진입으로 평단 관리 깔끔하네요`,
      (nick: string) => `@${nick} 추가 진입 과감하시네요!`,
      (nick: string) => `@${nick} 비중 늘리시는 거 보니 확신 있으신 듯`
    ],
    profitExit: [
      (nick: string) => `@${nick} 타이밍 좋게 익절하셨네요!`,
      (nick: string) => `@${nick} 수익 확정 축하드려요!`,
      (nick: string) => `@${nick} 깔끔하게 챙기고 나오시네요`
    ],
    lossExit: [
      (nick: string) => `@${nick} 빠른 손절 판단 좋았습니다`,
      (nick: string) => `@${nick} 리스크 관리하고 나오셨네요`,
      (nick: string) => `@${nick} 다음 기회에 복구하시면 됩니다!`
    ],
    delistTrapped: [
      (nick: string) => `@${nick} 상장폐지 아쉽네요… 다음 시즌엔 손절 예약!`,
      (nick: string) => `@${nick} 방금 급락 너무 빨랐어요 ㅠㅠ`
    ]
  },
  globalEvents: [
    {
      id: 'semi_export',
      theme: 'semi',
      themeLabel: '반도체·AI 테마',
      title: '반도체 수출 지표 호조',
      effectLabel: '반도체·AI 테마 상승 우세',
      driftBias: 0.004,
      volMult: 1.3
    },
    {
      id: 'crypto_inflow',
      theme: 'crypto',
      themeLabel: '디지털자산 테마',
      title: '주요 거래소 대형 자금 유입',
      effectLabel: '디지털자산 상승 우세',
      driftBias: 0.004,
      volMult: 1.3
    },
    {
      id: 'bigtech_caution',
      theme: 'bigtech',
      themeLabel: '빅테크·모빌 테마',
      title: '글로벌 수급 불안 확대',
      effectLabel: '빅테크·모빌 하락 우세',
      driftBias: -0.0035,
      volMult: 1.35
    },
    {
      id: 'commodity_safe',
      theme: 'commodity',
      themeLabel: '실물·에너지 테마',
      title: '안전자산 선호 확산',
      effectLabel: '실물·에너지 상승 우세',
      driftBias: 0.004,
      volMult: 1.3
    },
    {
      id: 'platform_earnings',
      theme: 'platform',
      themeLabel: '국내 플랫폼 테마',
      title: '국내 플랫폼 실적 경계감',
      effectLabel: '국내 플랫폼 하락 우세',
      driftBias: -0.0035,
      volMult: 1.35
    },
    {
      id: 'market_vol',
      theme: 'all',
      themeLabel: '전 종목',
      title: '단기 수급 쏠림 경보',
      effectLabel: '전 종목 변동성 확대',
      driftBias: 0,
      volMult: 1.35
    }
  ],
  coinOverrides: {}
}

const GLOBAL_COPY: AppCopy = {
  brandName: '개미비트',
  brandBadge: 'SIM · ARCADE',
  pageTitle: '개미비트 · SIM — 모의 자산 차트 게임',
  riskAwareness: '과열 구간 추격 진입은 손실이 빠릅니다. 미리 손절(SL) 기준을 세워보세요.',
  disclaimer: '실제 화폐·가상자산과 무관한 무료 모의 게임입니다.',
  longShills: ['화성 간다!!', '지금 팔면 흑우', '아직 저점임ㅋㅋ', '끝까지 존버!!'],
  shortShills: ['곧 상폐임ㅋㅋ', '고점 과열각', '차익 실현 시작', '급락 주의보'],
  botLongChats: ['화성 간다!! 아직 저점', '이거 진짜 간다ㅋㅋ', '눌림목 매수 찬스!', '지금 팔면 아쉬울걸'],
  botShortChats: ['곧 상폐임ㅋㅋ', '고점 냄새 나는데?', '차익 실현 구간!', '단기 급등 부담되네요'],
  paidNewsLong: [
    '글로벌 거래소 상장 임박설 유포 중',
    `기관 500억${CURRENCY_UNIT} 몰래 매집 중이라 주장`,
    '전설의 고래가 매수 버튼 올렸다고 외침'
  ],
  paidNewsShort: [
    '대량 매도 물량 출회 소식 확산',
    '거래량 급감·유의종목 지정설 유포 중',
    '내일 아침 상장폐지 심사설 배포'
  ],
  paidBroadcastLabel: (cost: string) => `찌라시 ${cost}`,
  paidBroadcastShortage: (cost: string) => `보유 ${cost}이 필요합니다`,
  longBtn: '떡상 매수 (LONG)',
  longEntrySub: '현재가 추격 진입',
  countdownEntrySub: '상장 시 기준가 진입',
  shortBtn: '떡락 저주 (SHORT)',
  shortBtnSub: '하락 시 배율 수익 · 상폐 동결',
  exitAllBtn: '전량 청산',
  exitAllSub: '즉시 청산',
  exitHalfProfitSub: '수익 절반',
  exitHalfLossSub: '비중 절반',
  liveStartTicker: (seed: string) => `[LIVE] 개미비트 실시간 거래 시작 · 시드 ${seed} 지급`,
  tierLabels: {
    ant: '개미',
    shiller: '선동가',
    whale: '고래',
    chaebol: '재벌'
  },
  botBadges: {
    whale: '고래',
    shiller: '선동가',
    shorter: '공매도',
    diamond: '존버',
    paper: '단타'
  },
  titles: {
    betrayLegend: '전설의 선동 배신자',
    bankruptFrequent: '파산 구제 단골',
    chaebol: '개미비트 재벌',
    whale: '여의도 큰손 세력',
    highMult: '화성 원정대장',
    betraySingle: '0.5초 탈출 장인',
    winStreak: '강철 멘탈 승부사',
    bankruptOnce: '단기 알바 복구러',
    challenger: (seed: string) => `${seed} 챌린저`
  },
  perks: {
    antDesc: (seed: string) => `시드 ${seed} · 롱/숏/반익절 및 무료 발언 가능`,
    shillerName: '선동가 (300만콩+)',
    shillerDesc: (cost: string) => `${cost} 확성기 속보로 AI 참여자 분위기 조종`,
    whaleName: '여의도 고래 (1,000만콩+)',
    whaleDesc: '내 매수·매도 시 방 전체에 고래 경고 속보 자동 송출!',
    chaebolName: '개미비트 재벌 (5,000만콩+)',
    chaebolDesc: '오늘의 거래소 최상위 티어 · 랭킹 명예의 전당 등극'
  },
  botNames: {
    b1: '여의도고래',
    b2: '강남건물주',
    b3: '야수의심장',
    b4: '겁쟁이1.3배런',
    b5: '눈치탈출장인',
    b6: '반도체분석가',
    b7: '헤지전략가',
    b8: '스캘핑장인',
    b9: '하락장매니아',
    b10: '추세추종러',
    b11: '모멘텀트레이더',
    b12: '차트분석가',
    b13: '퀀트개발자',
    b14: '물린존버왕',
    b15: '신중파개미',
    b16: '분산투자러',
    b17: '분할진입파',
    b18: '단타승부사',
    b19: '속보알리미',
    b20: '하락장승리자'
  },
  botReactions: {
    bigEntry: [
      (nick: string) => `@${nick} 헐 방금 큰손 진입 ㄷㄷ`,
      (nick: string) => `@${nick} 이 타이밍에 베팅? 야수의 심장!`,
      (nick: string) => `@${nick} 같이 탑승할까요ㅋㅋ`
    ],
    scaleIn: [
      (nick: string) => `@${nick} 물타기/불타기 야무지네요ㅋㅋ`,
      (nick: string) => `@${nick} 추가 진입 과감한데요!`,
      (nick: string) => `@${nick} 평단 관리 장인 등판`
    ],
    profitExit: [
      (nick: string) => `@${nick} 기가 막히게 익절 런ㄷㄷ`,
      (nick: string) => `@${nick} 수익 확정 축하요ㅋㅋ`,
      (nick: string) => `@${nick} 나도 따라 나올걸!`
    ],
    lossExit: [
      (nick: string) => `@${nick} 빠른 손절 인정합니다`,
      (nick: string) => `@${nick} 생존 우선이죠 다음 판 가즈아`,
      (nick: string) => `@${nick} 방어력 좋았어요`
    ],
    delistTrapped: [
      (nick: string) => `@${nick} 상폐 직격 ㅠㅠ 다음엔 손절 예약 필수!`,
      (nick: string) => `@${nick} 방금 급락 속도 실화냐`
    ]
  },
  globalEvents: [
    {
      id: 'semi_export',
      theme: 'semi',
      themeLabel: '반도체·AI 테마',
      title: '반도체 수출 지표 호조',
      effectLabel: '반도체·AI 테마 상승 우세',
      driftBias: 0.004,
      volMult: 1.3
    },
    {
      id: 'crypto_inflow',
      theme: 'crypto',
      themeLabel: '디지털자산 테마',
      title: '주요 거래소 대형 자금 유입',
      effectLabel: '디지털자산 상승 우세',
      driftBias: 0.004,
      volMult: 1.3
    },
    {
      id: 'bigtech_caution',
      theme: 'bigtech',
      themeLabel: '빅테크·모빌 테마',
      title: '글로벌 수급 불안 확대',
      effectLabel: '빅테크·모빌 하락 우세',
      driftBias: -0.0035,
      volMult: 1.35
    },
    {
      id: 'commodity_safe',
      theme: 'commodity',
      themeLabel: '실물·에너지 테마',
      title: '안전자산 선호 확산',
      effectLabel: '실물·에너지 상승 우세',
      driftBias: 0.004,
      volMult: 1.3
    },
    {
      id: 'platform_earnings',
      theme: 'platform',
      themeLabel: '국내 플랫폼 테마',
      title: '국내 플랫폼 실적 경계감',
      effectLabel: '국내 플랫폼 하락 우세',
      driftBias: -0.0035,
      volMult: 1.35
    },
    {
      id: 'market_vol',
      theme: 'all',
      themeLabel: '전 종목',
      title: '단기 수급 쏠림 경보',
      effectLabel: '전 종목 변동성 확대',
      driftBias: 0,
      volMult: 1.35
    }
  ],
  coinOverrides: {}
}

export function getCopy(mode: CopyMode = DEFAULT_COPY_MODE): AppCopy {
  return mode === 'global' ? GLOBAL_COPY : TOSS_COPY
}

export const COPY: AppCopy = getCopy(DEFAULT_COPY_MODE)
