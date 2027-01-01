export const chapters = [
  { name: '홈과 시장 흐름', start: 0, end: 5 },
  { name: '거래와 실전 기능', start: 6, end: 10 },
  { name: '대회 · 자산 · 더보기', start: 11, end: 14 }
]

export type GuidePage = 'home' | 'portfolio' | 'market' | 'ranking' | 'more' | 'chart' | 'position' | 'talk' | 'graveyard'
export type Step = { page: GuidePage; targets: string[]; title: string; text: string }

export const steps: Step[] = [
  { page: 'home', targets: ['nav-home'], title: '야수증권의 출발점, 홈',
    text: '내 콩과 오늘 할 일, 시장의 큰 움직임을 한곳에서 봐요. 홈을 눌러 계좌부터 살펴볼까요?' },
  { page: 'portfolio', targets: ['account'], title: '내 콩은 얼마나 늘었을까?',
    text: '총자산은 콩으로 표시해요. 눈 아이콘으로 금액을 숨기고 포지션·오늘·누적을 바꿔 볼 수 있어요.' },
  { page: 'home', targets: ['quests'], title: '매일 네 가지 미션',
    text: '한국 시간 자정마다 미션이 바뀌어요. 도전한 뒤 수령을 누르면 무료로 콩을 모을 수 있어요.' },
  { page: 'home', targets: ['heat'], title: '22종의 흐름을 색으로 읽어요',
    text: '상승은 빨강, 하락은 파랑이에요. 테마와 정렬을 바꿔 보고 타일을 누르면 종목 상세로 이동해요.' },
  { page: 'home', targets: ['mood'], title: '야수 심리 지수',
    text: '22종의 실시간 등락과 변동성을 0~100점으로 나타내요. 낮으면 공포, 높으면 시장이 과열된 상태예요.' },
  { page: 'home', targets: ['moves'], title: '빅 무브와 주목할 종목',
    text: '급등·급락·청산을 시간순으로 확인해요. 주목할 종목의 작은 차트를 누르면 바로 상세로 이동해요.' },
  { page: 'market', targets: ['filters', 'quote', 'nav-market'], title: '두 줄로 보는 22종 시세',
    text: '상시 20종과 초고위험 4종 중 2종이 거래돼요. 별표로 관심 종목을 모으고 필터로 골라 보세요.' },
  { page: 'graveyard', targets: ['graveyard', 'grave-filters', 'grave-record'], title: '상폐 묘지에서 지난 기록 찾기',
    text: '초고위험 4종의 생존 시간과 상폐 시각을 남겨요. 종목 이름을 누르면 해당 기록만 볼 수 있어요.' },
  { page: 'chart', targets: ['chart', 'entry'], title: '차트를 보고 진입하기',
    text: '롱은 상승, 숏은 하락에 도전해요. 배율과 가상 콩 수량을 정해요. 가이드에서는 주문이 접수되지 않아요.' },
  { page: 'position', targets: ['position'], title: '내 포지션과 손절 예약',
    text: '보유 수익률을 살펴보고 포지션 관리에서 손절가를 설정해요. 오늘의 손절 예약 미션에도 반영돼요.' },
  { page: 'talk', targets: ['talk'], title: '종목별 실시간 한줄톡',
    text: '의견을 나누고 차단 목록을 관리해요. 연속으로 올라온 같은 종류의 시스템 알림은 모아서 보여줘요.' },
  { page: 'ranking', targets: ['contest', 'podium', 'nav-ranking'], title: '세 대회에 동시에 도전',
    text: '1위 보상은 일간 100만·주간 500만·월간 2,000만콩이고, 참가만 해도 +30만·+100만·+300만콩을 바로 받아요.' },
  { page: 'home', targets: ['games'], title: '친구 대결과 오늘의 방향 예측',
    text: '6자리 코드로 친구와 겨뤄요. 매일 오전 9시 기준으로 방향을 맞히면 +30만콩~100만콩 보너스를 받아요.' },
  { page: 'portfolio', targets: ['calendar', 'nav-portfolio'], title: '자산에서 내 기록 살피기',
    text: '기본 계좌·대회·친구 대결을 전환해요. 야수 등급과 거래 배지를 보고 날짜별 손익은 달력과 그래프로 비교해요.' },
  { page: 'more', targets: ['invite', 'nav-more'], title: '초대와 설정은 더보기에서',
    text: '친구가 6자리 초대 코드를 등록하면 둘 다 100만콩을 받아요. 공지와 사운드·진동·라이트·다크 설정도 여기 있어요.' }
]

export type Progress = { index: number; start: number; end: number }
export function begin(chapter?: number): Progress {
  const { start, end } = chapter == null ? { start: 0, end: steps.length - 1 } : chapters[chapter]
  return { index: start, start, end }
}

export function advance(progress: Progress, direction: 1 | -1, completed: number) {
  const { index, start, end } = progress
  const chapter = chapters.findIndex(c => c.end === index)
  if (direction === 1 && chapter >= 0) completed |= 1 << chapter
  const next = direction === 1 && index === end ? null :
    { ...progress, index: Math.max(start, index + direction) }
  return { next, completed }
}

export type Box = { x: number; y: number; width: number; height: number }

export function spotlight(box: Box, width: number, top: number, bottom: number): Box {
  const x = Math.max(2, box.x - 3)
  const y = Math.max(top, box.y - 3)
  return { x, y, width: Math.max(0, Math.min(width - 2, box.x + box.width + 3) - x),
    height: Math.max(0, Math.min(bottom, box.y + box.height + 3) - y) }
}

// Reserve space for the controls even on short screens. The explanation can scroll.
export function placeCard(boxes: Box[], top: number, bottom: number, height: number) {
  let cursor = top
  let gap = { start: top, end: top }
  for (const box of [...boxes].sort((a, b) => a.y - b.y)) {
    if (box.y - cursor > gap.end - gap.start) gap = { start: cursor, end: box.y }
    cursor = Math.max(cursor, box.y + box.height)
  }
  if (bottom - cursor > gap.end - gap.start) gap = { start: cursor, end: bottom }
  const available = bottom - top
  const maxHeight = Math.min(available, Math.max(Math.min(height, 132), gap.end - gap.start - 20))
  const y = gap.start === top ? gap.end - height - 10 : gap.start + 10
  return { top: Math.max(top, Math.min(y, bottom - Math.min(height, maxHeight))), maxHeight }
}
