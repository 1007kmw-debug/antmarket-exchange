import { CURRENCY_UNIT } from './currency.ts'
import { COPY } from './copy.ts'

export type CoinRisk = 'low' | 'mid' | 'high'
export type CoinTheme = 'semi' | 'bigtech' | 'platform' | 'crypto' | 'commodity'

export type CoinDef = {
  id: string
  ticker: string
  name: string
  tag: string
  badgeColor: string
  emoji: string
  basePrice: number
  risk: CoinRisk
  theme: CoinTheme
  riskLabel: string
  lifetimeSec: [number, number]
  volatility: number
  squeezeChance: number
  rumors: string[]
  rugReasons: string[]
}

const THEME_TAG: Record<CoinTheme, string> = {
  semi: '반도체·AI',
  bigtech: '빅테크·모빌',
  platform: '국내 플랫폼',
  crypto: '디지털자산',
  commodity: '실물·에너지'
}

function asset(
  id: string,
  ticker: string,
  name: string,
  badgeColor: string,
  basePrice: number,
  risk: CoinRisk,
  theme: CoinTheme,
  rumor: string,
  reason: string,
  fast = false
): CoinDef {
  const riskLabel = fast ? '초단타' : { low: '저위험', mid: '중위험', high: '고위험' }[risk]
  return {
    id,
    ticker,
    name,
    emoji: ticker.slice(0, 2),
    basePrice,
    risk,
    theme,
    riskLabel,
    tag: `${riskLabel} · ${THEME_TAG[theme]}`,
    badgeColor,
    lifetimeSec: fast ? [32, 58] : risk === 'high' ? [70, 165] : risk === 'mid' ? [320, 570] : [960, 2100],
    volatility: fast ? 0.022 : risk === 'high' ? 0.015 : risk === 'mid' ? 0.008 : 0.0045,
    squeezeChance: risk === 'low' ? 0.25 : 0.42,
    rumors: [rumor],
    rugReasons: [reason]
  }
}

export const COINS: CoinDef[] = [
  {
    id: 'mon',
    ticker: 'SMSN',
    name: '삼선전자',
    tag: '저위험 · 반도체·AI',
    badgeColor: '#2563eb',
    emoji: 'SM',
    basePrice: 1000,
    risk: 'low',
    theme: 'semi',
    riskLabel: '저위험',
    lifetimeSec: [1050, 2220],
    volatility: 0.004,
    squeezeChance: 0.25,
    rumors: [
      '차세대 메모리 수율 개선 지표 공개 임박',
      '글로벌 공급 계약 확대 기대감 유입',
      '분기 반도체 수출 잠정치 호조 관측'
    ],
    rugReasons: [
      '메모리 단가 조정 우려로 수급 급감',
      '대형 기관 차익 실현 물량 출회',
      '실적 가이던스 하향으로 거래 종료'
    ]
  },
  {
    id: 'mint',
    ticker: 'KKON',
    name: '카카온',
    tag: '중위험 · 국내 플랫폼',
    badgeColor: '#ca8a04',
    emoji: 'KK',
    basePrice: 2500,
    risk: 'mid',
    theme: 'platform',
    riskLabel: '중위험',
    lifetimeSec: [360, 600],
    volatility: 0.008,
    squeezeChance: 0.55,
    rumors: [
      '광고·커머스 부문 매출 회복세 포착',
      '신규 AI 메신저 기능 테스트 확대',
      `국내 기관 500만${CURRENCY_UNIT} 규모 숏 포지션 집결 중`
    ],
    rugReasons: [
      '규제 이슈 부각으로 투자 심리 급랭',
      '대규모 공매도 물량에 유동성 소진',
      '핵심 플랫폼 성장 둔화 공시 직후 마감'
    ]
  },
  {
    id: 'bald',
    ticker: 'SKNX',
    name: '스카이닉스',
    tag: '장기 추세 · 반도체·AI',
    badgeColor: '#0284c7',
    emoji: 'SK',
    basePrice: 5000,
    risk: 'low',
    theme: 'semi',
    riskLabel: '장기 추세',
    lifetimeSec: [900, 1920],
    volatility: 0.005,
    squeezeChance: 0.42,
    rumors: [
      '고대역폭 메모리 출하량 가속화 소식',
      'AI 데이터센터 증설 수주 확대 관측',
      '신규 패키징 라인 가동률 상승 보고'
    ],
    rugReasons: [
      '설비 투자 부담 부각으로 차익 매물 출회',
      '수급 쏠림 해소 과정에서 급락 마감',
      '단기 과열 해소 구간 진입으로 거래 정지'
    ]
  },
  {
    id: 'tang',
    ticker: 'ETRN',
    name: '이더리온',
    tag: '고위험 · 디지털자산',
    badgeColor: '#6366f1',
    emoji: 'ET',
    basePrice: 800,
    risk: 'high',
    theme: 'crypto',
    riskLabel: '고위험',
    lifetimeSec: [90, 180],
    volatility: 0.014,
    squeezeChance: 0.35,
    rumors: [
      '네트워크 수수료 소각량 급증 지표 확인',
      '레이어2 확장 업데이트 일정 확정 소식',
      '스테이킹 예치 비중 사상 최고 수준 근접'
    ],
    rugReasons: [
      '대규모 물량 언스테이킹 우려로 급락',
      '네트워크 정체 이슈 부각에 매도세 확산',
      '유동성 풀 이탈 급증으로 거래 마감'
    ]
  },
  {
    id: 'ot',
    ticker: 'NVDN',
    name: '엔비디언',
    tag: '변동성 · 반도체·AI',
    badgeColor: '#16a34a',
    emoji: 'NV',
    basePrice: 3300,
    risk: 'mid',
    theme: 'semi',
    riskLabel: '변동성',
    lifetimeSec: [300, 510],
    volatility: 0.009,
    squeezeChance: 0.45,
    rumors: [
      '차세대 AI 가속기 주문 대기량 확대',
      '클라우드 빅테크 설비 투자 상향 소식',
      '큰손 지갑 대량 유입 포착! 변동성 주의보'
    ],
    rugReasons: [
      '재고 조정 전망 확산으로 급격한 투매',
      '수출 규제 경계감에 상승분 모두 반납',
      '실적 눈높이 미달 공시 직후 시즌 마감'
    ]
  },
  {
    id: 'mars',
    ticker: 'BIDC',
    name: '비드코인',
    tag: '고위험 · 디지털자산',
    badgeColor: '#d97706',
    emoji: 'BI',
    basePrice: 10000,
    risk: 'high',
    theme: 'crypto',
    riskLabel: '고위험',
    lifetimeSec: [60, 150],
    volatility: 0.017,
    squeezeChance: 0.5,
    rumors: [
      '주요 거래소 현물 유입량 급증 신호',
      '반감기 이후 공급 축소 효과 부각',
      '단기 변동성 지표 과열 구간 진입'
    ],
    rugReasons: [
      '대규모 연쇄 청산 발생으로 급락 마감',
      '유동성 급감으로 긴급 상장폐지 처리',
      '거시 지표 충격에 -99.9% 직행'
    ]
  },
  asset('iceday', 'APLX', '에이플', '#475569', 1800, 'low', 'bigtech', '신형 플래그십 기기 사전 예약 호조', '주요 시장 판매 둔화 우려로 시즌 마감'),
  asset('pickmeal', 'TSLR', '테슬러', '#dc2626', 1200, 'mid', 'bigtech', '자율주행 업데이트 베타 배포 소식', '차량 인도량 전망 하향으로 급락 마감'),
  asset('latebus', 'DOGC', '도그코인', '#ea580c', 650, 'high', 'crypto', '온라인 커뮤니티 언급량 3배 급증', '단기 유입 자금 이탈로 초고속 마감', true)
]

export const COIN_POOL: CoinDef[] = [
  ...COINS,
  asset('offtime', 'MSFX', '마이클소프트', '#0ea5e9', 2200, 'low', 'bigtech', '기업용 클라우드 구독 성장률 상향', '라이선스 매출 둔화 신호로 거래 종료'),
  asset('napday', 'HDMB', '한대모빌', '#1d4ed8', 900, 'low', 'bigtech', '북미 친환경차 점유율 확대 지표', '물류비 상승 부담으로 수익성 악화 마감'),
  asset('softbed', 'NAVB', '네이브', '#10b981', 1450, 'low', 'platform', '검색·쇼핑 AI 추천 전환율 개선', '광고 단가 둔화 우려로 시즌 종료'),
  asset('catseat', 'GLDB', '골드바', '#eab308', 3700, 'low', 'commodity', '안전자산 선호 확산에 실물 수요 급증', '금리 급등 여파로 보유 매력 축소 마감'),
  asset('rainbag', 'SLVB', '실버바', '#64748b', 850, 'low', 'commodity', '산업용 귀금속 재고 감소 보고서 공개', '투기성 자금 이탈로 급락 마감'),
  asset('boxgo', 'AMZJ', '아마준', '#f59e0b', 3100, 'mid', 'bigtech', '당일 배송망 확장 및 물류 효율 개선', '소비 지표 둔화로 차익 물량 출회'),
  asset('wkndzip', 'AMDK', '에이엠닥', '#ef4444', 2400, 'mid', 'semi', '서버용 CPU 신규 라인업 점유율 상승', '경쟁사 단가 인하 소식에 급락 마감'),
  asset('paybook', 'COIL', '크루드오일', '#78716c', 4200, 'mid', 'commodity', '주요 산유국 감산 연장 가능성 부각', '재고 예상 상회 발표로 급락 종료'),
  asset('snackpm', 'NSDK', '나스덕', '#3b82f6', 950, 'mid', 'bigtech', '대형 기술주 실적 기대감으로 강세', '금리 경계감 확산에 지수 급락 마감'),
  asset('sockpair', 'CMON', '커머스온', '#06b6d4', 780, 'mid', 'platform', '모바일 간편결제 거래액 증가 추세', '마케팅 비용 증가 부담으로 거래 종료'),
  asset('teamdue', 'NGAS', '네추럴가스', '#0891b2', 600, 'high', 'commodity', '계절성 에너지 수요 급증 예보', '온화한 기상 전망에 가격 급락 마감', true),
  asset('fiveleft', 'QNTM', '퀀텀칩', '#7c3aed', 1100, 'high', 'semi', '신규 양자 연산 칩 시연 일정 공개', '상용화 지연 발표로 단기 자금 이탈', true),
  asset('pantry', 'RPLC', '리펄스', '#0284c7', 500, 'high', 'crypto', '해외 송금 제휴 네트워크 확장 소식', '규제 불확실성 재부각으로 급락 마감'),
  asset('alarmx', 'SHBD', '시바독', '#f97316', 750, 'high', 'crypto', '대형 거래소 거래량 상위권 재진입', '과열 해소 과정 연쇄 청산으로 마감', true),
  asset('seatdash', 'SOLN', '쏠라나', '#8b5cf6', 1350, 'high', 'crypto', '탈중앙 거래소 일간 거래량 신기록', '네트워크 일시 중단 이슈로 급락 종료')
]

export const COIN_BY_ID: Record<string, CoinDef> = Object.fromEntries(COIN_POOL.map(c => [c.id, c]))

export type BotStyle = 'diamond' | 'paper' | 'whale' | 'shiller' | 'shorter'

export type BotPersona = {
  id: string
  name: string
  style: BotStyle
  isWhale: boolean
}

export const AI_PERSONAS: BotPersona[] = [
  { id: 'b1', name: COPY.botNames.b1, style: 'whale', isWhale: true },
  { id: 'b2', name: COPY.botNames.b2, style: 'whale', isWhale: true },
  { id: 'b3', name: COPY.botNames.b3, style: 'diamond', isWhale: false },
  { id: 'b4', name: COPY.botNames.b4, style: 'paper', isWhale: false },
  { id: 'b5', name: COPY.botNames.b5, style: 'shiller', isWhale: false },
  { id: 'b6', name: COPY.botNames.b6, style: 'diamond', isWhale: false },
  { id: 'b7', name: COPY.botNames.b7, style: 'shorter', isWhale: false },
  { id: 'b8', name: COPY.botNames.b8, style: 'paper', isWhale: false },
  { id: 'b9', name: COPY.botNames.b9, style: 'shorter', isWhale: false },
  { id: 'b10', name: COPY.botNames.b10, style: 'diamond', isWhale: false },
  { id: 'b11', name: COPY.botNames.b11, style: 'shiller', isWhale: false },
  { id: 'b12', name: COPY.botNames.b12, style: 'paper', isWhale: false },
  { id: 'b13', name: COPY.botNames.b13, style: 'shiller', isWhale: false },
  { id: 'b14', name: COPY.botNames.b14, style: 'diamond', isWhale: false },
  { id: 'b15', name: COPY.botNames.b15, style: 'shorter', isWhale: false },
  { id: 'b16', name: COPY.botNames.b16, style: 'paper', isWhale: false },
  { id: 'b17', name: COPY.botNames.b17, style: 'diamond', isWhale: false },
  { id: 'b18', name: COPY.botNames.b18, style: 'paper', isWhale: false },
  { id: 'b19', name: COPY.botNames.b19, style: 'shiller', isWhale: false },
  { id: 'b20', name: COPY.botNames.b20, style: 'shorter', isWhale: false }
]

export const LONG_SHILLS = COPY.longShills
export const SHORT_SHILLS = COPY.shortShills
export const BOT_LONG_CHATS = COPY.botLongChats
export const BOT_SHORT_CHATS = COPY.botShortChats
export const PAID_NEWS_LONG = COPY.paidNewsLong
export const PAID_NEWS_SHORT = COPY.paidNewsShort
