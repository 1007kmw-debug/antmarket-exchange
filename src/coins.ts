import { CURRENCY_UNIT } from './currency.ts'
import { COPY } from './copy.ts'

export type CoinRisk = 'low' | 'mid' | 'high'
export type CoinTheme = 'office' | 'food' | 'commute'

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

function meme(id: string, name: string, emoji: string, basePrice: number, risk: CoinRisk,
  theme: CoinTheme, rumor: string, reason: string, fast = false): CoinDef {
  const riskLabel = fast ? '초단타' : { low: '저위험', mid: '중위험', high: '고위험' }[risk]
  return {
    id, ticker: id.toUpperCase(), name, emoji, basePrice, risk, theme, riskLabel,
    tag: `${riskLabel} · 생활 밈`,
    badgeColor: { low: '#3b82f6', mid: '#14b8a6', high: '#ec4899' }[risk],
    lifetimeSec: fast ? [32, 58] : risk === 'high' ? [70, 165] : risk === 'mid' ? [320, 570] : [960, 2100],
    volatility: fast ? 0.022 : risk === 'high' ? 0.015 : risk === 'mid' ? 0.008 : 0.0045,
    squeezeChance: risk === 'low' ? 0.25 : 0.42,
    rumors: [rumor], rugReasons: [reason]
  }
}

export const COINS: CoinDef[] = [
  {
    id: 'mon',
    ticker: 'MON',
    name: '월요일삭제',
    tag: '안정형 · 저위험',
    badgeColor: '#3b82f6',
    emoji: '📅',
    basePrice: 1000,
    risk: 'low',
    theme: 'office',
    riskLabel: '저위험',
    lifetimeSec: [1050, 2220],
    volatility: 0.004,
    squeezeChance: 0.25,
    rumors: [
      '국회, 월요일 오전 9시 폐지 법안 초안 검토 중',
      '점심시간 2시간 연장 시범 사업 소식',
      '월요병 국가재난 지정 청원 42만 돌파'
    ],
    rugReasons: [
      '알람이 6시 59분에 울리며 현실 복귀',
      '부장님 "내일 아침 회의" 카톡 발송',
      '서버비 미납으로 강제 출근 상폐'
    ]
  },
  {
    id: 'mint',
    ticker: 'MINT',
    name: '민초단',
    tag: '진영전 · 롱숏격돌',
    badgeColor: '#14b8a6',
    emoji: '🍃',
    basePrice: 2500,
    risk: 'mid',
    theme: 'food',
    riskLabel: '중위험',
    lifetimeSec: [360, 600],
    volatility: 0.008,
    squeezeChance: 0.55,
    rumors: [
      '치약맛 논란 종결? 민초파 vs 반민초파 전면전',
      '유명 아이스크림 체인 민트 100% 메뉴 유출',
      `반민초 연합 500만${CURRENCY_UNIT} 숏 포지션 집결 중`
    ],
    rugReasons: [
      '개발자가 몰래 바닐라맛으로 갈아탐',
      '대량 반민초 숏 폭탄에 유동성 증발',
      '"사실 치약맛 맞아요" 양심선언 직후 런'
    ]
  },
  {
    id: 'bald',
    ticker: 'BALD',
    name: '김부장탈모',
    tag: '장기 추세 · 대형 테마',
    badgeColor: '#f59e0b',
    emoji: '✨',
    basePrice: 5000,
    risk: 'low',
    theme: 'office',
    riskLabel: '장기 추세',
    lifetimeSec: [900, 1920],
    volatility: 0.005,
    squeezeChance: 0.42,
    rumors: [
      '사내 관심 급증, 두피 광택 2배 소식 포착',
      '김부장 "모발이식 예약했다" 내부 정보',
      '검은콩 두유 대량 매입 공시 예정'
    ],
    rugReasons: [
      '김부장 바람 불어 가발 벗겨짐',
      '대량 차익 실현 물량으로 급락',
      '두피 반사광 눈부심으로 거래 정지'
    ]
  },
  {
    id: 'tang',
    ticker: 'TANG',
    name: '탕후루2.0',
    tag: '고위험 · 단타전용',
    badgeColor: '#ec4899',
    emoji: '🍓',
    basePrice: 800,
    risk: 'high',
    theme: 'food',
    riskLabel: '고위험',
    lifetimeSec: [90, 180],
    volatility: 0.014,
    squeezeChance: 0.35,
    rumors: [
      '혈당 스파이크 400 돌파! 개미들 매수 폭주',
      '편의점 마라탕후루 출시 임박 소식',
      '당뇨 걱정 없는 줄 알았으나... 단타 권장'
    ],
    rugReasons: [
      '유행 종료 선고, 상가 공실화 진행',
      '설탕 코팅 녹아내리며 차트 붕괴',
      '앞집 두바이초콜릿 오픈으로 급락'
    ]
  },
  {
    id: 'ot',
    ticker: 'OT',
    name: '야근수당',
    tag: '중위험 · 이슈 테마',
    badgeColor: '#8b5cf6',
    emoji: '💼',
    basePrice: 3300,
    risk: 'mid',
    theme: 'office',
    riskLabel: '변동성',
    lifetimeSec: [300, 510],
    volatility: 0.009,
    squeezeChance: 0.45,
    rumors: [
      '대표님 "올해 야근비 다 챙겨준다" (구두 약속)',
      '포괄임금제 폐지된다는 카더라 급속 확산',
      '큰손 지갑 대량 매집 포착! 변동성 주의보'
    ],
    rugReasons: [
      '"수당 대신 피자 2판 시켜놨어" 공지',
      '법인카드 한도 초과로 프로젝트 종료',
      '개발자 노트북 덮고 퇴사 선언'
    ]
  },
  {
    id: 'mars',
    ticker: COPY.coinOverrides.mars?.ticker ?? 'MARS',
    name: COPY.coinOverrides.mars?.name ?? '화성갈끄니까',
    tag: COPY.coinOverrides.mars?.tag ?? '고위험 · 로켓 단타',
    badgeColor: '#ef4444',
    emoji: COPY.coinOverrides.mars?.emoji ?? '🚀',
    basePrice: 10000,
    risk: 'high',
    theme: 'food',
    riskLabel: '고위험',
    lifetimeSec: [60, 150],
    volatility: 0.017,
    squeezeChance: 0.5,
    rumors: COPY.coinOverrides.mars?.rumors ?? [
      '옆집 형 "다음 휴가는 화성" 선언',
      '발사 성공 시 급등설, 실패 시 상장폐지 직행',
      '로켓 연료 200% 과충전, 폭발 위험 최고조'
    ],
    rugReasons: COPY.coinOverrides.mars?.rugReasons ?? [
      '발사 직후 대기권에서 공중분해',
      '급격한 유동성 이탈로 긴급 상장폐지',
      'CEO 트윗 하나에 -99.9% 직행'
    ]
  },
  meme('iceday', '아아수혈', '🧊', 1800, 'low', 'food', '얼음 추가 무료 행사 예고', '얼음 다 떨어져 미지근한 아메리카노 출고'),
  meme('pickmeal', '점메추', '🍱', 1200, 'mid', 'food', '점심 메뉴 투표 시작', '40분 토론 끝에 결국 어제 먹은 국밥집'),
  meme('latebus', '지각버스', '🚌', 650, 'high', 'commute', '다음 정류장까지 직행설', '눈앞에서 문이 닫힘', true)
]

export const COIN_POOL: CoinDef[] = [
  ...COINS,
  meme('offtime', '정시퇴근', '⏰', 2200, 'low', 'office', '오늘 회의 취소설', '5시 58분 "잠깐만요, 이것만 확인하고"'),
  meme('napday', '낮잠예약', '💤', 900, 'low', 'commute', '휴게실 빈자리 발견', '눈 감자마자 팀장님 메신저 호출'),
  meme('softbed', '이불밖', '🛏️', 1450, 'low', 'commute', '침대에서 출석 가능설', '겨울 이불 걷히며 현실 강제 소환'),
  meme('catseat', '냥이식빵', '🐈', 3700, 'low', 'commute', '고양이 무릎 착석', '집사 다리 저리자마자 고양이 무정하게 하차'),
  meme('rainbag', '우산챙김', '☔', 850, 'low', 'commute', '오후 소나기 예보', '우산 챙긴 날만 기가 막히게 화창함'),
  meme('boxgo', '택배출발', '📦', 3100, 'mid', 'commute', '오늘 도착 예정', '경비실 도착 문자와 동시에 오배송 판명'),
  meme('wkndzip', '주말순삭', '🎈', 2400, 'mid', 'office', '금요일 오후 진입', '눈 한 번 깜빡이니 일요일 밤 11시'),
  meme('paybook', '월급통장', '📒', 4200, 'mid', 'office', '급여 알림 도착', '월급 입금 3분 만에 카드값 전액 증발'),
  meme('snackpm', '오후간식', '🍪', 950, 'mid', 'food', '쿠키 상자 발견', '기대하고 열었더니 과자 봉지만 남음'),
  meme('sockpair', '양말한짝', '🧦', 780, 'mid', 'commute', '세탁기 뒤 수색 개시', '30분 찾았는데 결국 짝짝이로 출근'),
  meme('teamdue', '팀플마감', '📚', 600, 'high', 'office', '발표 자료 취합 중', '발표 10분 전 "최종_진짜최종" 파일 증발', true),
  meme('fiveleft', '퇴근5분전', '⌛', 1100, 'high', 'office', '가방 정리 완료', '컴퓨터 끄는 순간 "간단한 수정 하나만요"', true),
  meme('pantry', '탕비실과자', '🥨', 500, 'high', 'food', '새 과자 입고설', '누가 마지막 과자까지 싹쓸이해 감'),
  meme('alarmx', '알람미루기', '🔔', 750, 'high', 'commute', '딱 오 분 더', '5분만 더 자려다 50분 타임워프', true),
  meme('seatdash', '빈자리발견', '💺', 1350, 'high', 'commute', '창가 자리 포착', '앉으려는 찰나 옆 사람이 먼저 착석')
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
