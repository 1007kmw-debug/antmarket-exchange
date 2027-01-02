import { AI_PERSONAS, type CoinDef } from '../src/coins.ts'
import type { FeedItem, RoomState } from '../src/engine.ts'

// Observers have no trading position. Keep their comments out of the engine's
// feed: its cooldown and duplicate checks can change subsequent RNG calls.
const lines = new Map<string, string[]>([
  ['mon', ['삼선은 한 칸 움직여도 눈길이 가네요', '메모리 쪽이랑 같이 보시는 분?', '제 차트엔 삼선이 늘 첫 줄이에요', '삼선 보고 에스하닉 보니 온도 차가 재밌네요']],
  ['mint', ['카카온 보다가 답장할 타이밍 놓쳤어요', '메신저보다 차트를 더 자주 열게 되네', '카카온은 광고 쪽도 눈여겨보는 중', '알림은 껐는데 카카온은 자꾸 보게 돼요']],
  ['bald', ['에스하닉은 고대역폭 메모리 얘기가 제일 재밌어요', '삼선이랑 나란히 띄워 봤어요', '메모리 사이클 읽는 게 제일 어렵네요', '에스하닉은 긴 꼬리부터 보게 돼요']],
  ['tang', ['이더리온 가스비 얘기할 때가 엊그제 같은데', '비드랑 이더 중에 누가 먼저 움직일까요?', '이더리온은 큰 봉 뒤가 더 궁금해요', '이더 보려다 체인 공부까지 왔네요']],
  ['ot', ['엔비디언 칩보다 제 손이 더 뜨거워요', '그래픽카드 살 때도 이렇게 고민했는데', '엔비디언 볼 땐 에이엠닥도 같이 켜요', 'AI 칩 얘기는 들어도 들어도 새롭네요']],
  ['mars', ['비드코인은 잠깐 한눈팔기가 어렵네요', '비드가 쉬어야 다른 코인도 볼 텐데', '비드 차트는 새벽에도 궁금해요', '저는 비드부터 보고 다른 방 가요']],
  ['iceday', ['에이플 신제품보다 차트를 먼저 봤네요', '사과 한 입 먹고 한 봉 더 볼게요', '에이플은 기기보다 구독 쪽이 궁금해요', '제 관심 목록도 사과 생태계예요']],
  ['pickmeal', ['테슬러 차트에도 자율주행이 필요해요', '배터리보다 제 집중력이 먼저 닳겠어요', '테슬러는 가속보다 제동이 궁금하죠', '충전하는 동안 몇 봉이나 나올까요?']],
  ['latebus', ['도그 산책은 짧고 굵게 가죠', '시바독이랑 같이 뛰려나?', '도그는 목줄 꽉 잡고 보는 중', '꼬리 흔드는 건 귀여운데 윗꼬리는 좀…']],
  ['offtime', ['마이클소프트 보려고 탭을 또 열었어요', '클라우드 얘기만 나오면 여기부터 와요', '업데이트 기다리면서 한 봉 더 봅니다', '제 엑셀엔 마이클소프트가 첫 줄이에요']],
  ['napday', ['헌대차는 어느 구간에서 기어를 바꿀까요?', '전기차랑 하이브리드 중에 뭐가 더 궁금하세요?', '헌대차 보면서 잠깐 정차 중', '차트에도 깜빡이가 있으면 좋겠네요']],
  ['softbed', ['네이브 검색창에 캔들 뜻부터 쳐봤어요', '쇼핑 탭보다 여기를 더 오래 보네요', '네이브는 검색 광고 쪽이 궁금해요', '제 추천 목록엔 네이브가 빠지질 않아요']],
  ['catseat', ['구골에 물어봐도 다음 봉은 모르겠죠?', '검색이랑 AI를 같이 보려니 바쁘네요', '구골 지도에도 다음 고점은 없네요', '브라우저 탭 절반이 구골 얘기예요']],
  ['rainbag', ['넷플렉스 한 편 대신 차트 한 편', '다음 봉 자동 재생은 못 끄나요?', '넷플렉스는 결말보다 다음 시즌이 궁금해요', '여기 장르가 스릴러인가요?']],
  ['boxgo', ['아마준은 배송보다 클라우드가 더 궁금해요', '장바구니엔 담았는데 아직 고민 중', '아마준 차트도 당일 배송 되나요?', '배송 알림인 줄 알고 차트를 열었네요']],
  ['wkndzip', ['에이엠닥은 서버 칩 쪽을 보는 중이에요', '엔비디언이랑 번갈아 보느라 바쁘네요', '코어가 많아도 다음 봉 계산은 어렵죠', '에이엠닥 볼 때마다 컴퓨터 바꾸고 싶어요']],
  ['paybook', ['팔란티언 데이터로 이 차트도 읽을 수 있을까요?', '팔란티언은 계약 얘기가 제일 궁금해요', '분석 도구보다 제 눈을 시험하는 중', '팔란티언 보고 나면 숫자 공부가 하고 싶어요']],
  ['snackpm', ['매타 보느라 피드 새로고침을 잊었네요', '짧은 영상보다 짧은 봉에 더 빠졌어요', '매타 광고 얘기 같이 보시는 분?', '좋아요 누르는 손으로 차트를 넘기고 있어요']],
  ['sockpair', ['쿠퐁 새벽 배송 기다리며 차트 보는 중', '쿠퐁은 물류비도 같이 봐야겠죠?', '장바구니에 콩도 담기면 좋겠어요', '배송 조회랑 쿠퐁 차트만 번갈아 보네요']],
  ['teamdue', ['쏙슬은 반도체 삼총사부터 보고 와요', '세 배라니 심호흡부터 할게요', '쏙슬은 잠깐만 봐도 손에 땀이 나요', '반도체 묶음인데 체감은 놀이기구네요']],
  ['fiveleft', ['스페이스Z 발사대에서 대기 중', '로켓은 재사용해도 제 타이밍은 한 번뿐', '카운트다운 세다가 한 봉 지나갔어요', '스페이스Z는 착륙까지 봐야죠']],
  ['pantry', ['리플즈는 송금 속도만큼 빠를까요?', '리플즈 볼 땐 비드도 옆에 둬요', '파문이 어디까지 갈지 궁금하네요', '리플즈 이름부터 물결이 보여요']],
  ['alarmx', ['시바독이랑 도그 중에 누가 먼저 뛸까요?', '시바독 산책 코스가 꽤 짧네요', '귀여운 얼굴에 속도는 안 귀여워요', '시바독은 꼬리 길이부터 봅니다']],
  ['seatdash', ['쏠라나는 이름부터 속도감 있네요', '체인 속도랑 제 반응 속도는 꽤 달라요', '쏠라나랑 이더리온 같이 보는 중', '쏠라나 생태계 얘기 듣다 여기까지 왔어요']]
])

const sectors = new Map<string, string[]>([
  ['semi', ['칩 설계 쪽이 먼저 움직일까요?', '반도체끼리도 리듬이 조금씩 달라요', '메모리랑 AI 칩을 나눠서 보는 중', '반도체 지도 한 바퀴 돌고 왔어요']],
  ['platform', ['광고랑 쇼핑 중에 어디가 더 재밌으세요?', '플랫폼은 이용자 수 얘기가 궁금해요', '검색부터 결제까지 한 번에 보려니 바쁘네요', '플랫폼끼리 비교해 보니 재밌어요']],
  ['bigtech', ['빅테크는 신제품 얘기를 빼놓을 수 없죠', '기술주들 오늘 박자가 맞을까요?', '빅테크 지도 열어 놓고 보는 중', '기술주 몇 개만 봐도 시간이 훌쩍 가네요']],
  ['crypto', ['코인끼리도 리듬이 다르네요', '비드 움직임이랑 비교해 봐야겠어요', '코인 쪽은 봉 마감까지 지켜보는 편', '체인마다 분위기가 달라서 재밌어요']]
])
const common = [
  '다들 몇 초봉 보세요?', '저는 거래량부터 보고 있어요', '한 봉 더 보고 생각할게요', '아까 그 가격대 다시 올까요?',
  '차트 줄여 보니 느낌이 또 다르네요', '오늘은 콩 조금만 들고 왔어요', '직전 고점에 선 하나 그어 봤어요', '잠깐 손 떼고 흐름만 보는 중'
]

export function botLine(coin: Pick<CoinDef, 'id' | 'theme'>, slot: number) {
  const sector = sectors.get(coin.theme)
  const own = lines.get(coin.id)
  if (!own && !sector) return common[slot % common.length]
  if (slot % 2 === 0) {
    const pool = own ?? sector ?? common
    return pool[Math.floor(slot / 2) % pool.length]
  }
  if (own && sector && slot % 4 === 1) return sector[Math.floor(slot / 4) % sector.length]
  return common[Math.floor(slot / (own && sector ? 4 : 2)) % common.length]
}

// Identical slots for snapshots and deltas, including after a hub restart.
export function observerTalk(coin: CoinDef, room: RoomState, now: number, since = -Infinity): FeedItem[] {
  if (room.status !== 'active' || room.phase !== 'flying') return []
  let seed = room.roundNum
  for (const ch of coin.id) seed = (seed * 31 + ch.charCodeAt(0)) >>> 0
  const items: FeedItem[] = []
  const latest = Math.floor((room.phaseElapsed + 1e-6) / 12)
  for (let slot = latest; slot >= Math.max(0, latest - 6); slot--) {
    const elapsed = 12 * slot + 2 + 2 * ((seed + slot * 7 + slot * slot) % 3)
    const at = now - room.phaseElapsed + elapsed
    if (at <= since + 1e-6) break
    if (at > now + 1e-6) continue
    const sender = AI_PERSONAS[(seed + slot * 7) % AI_PERSONAS.length].name
    if (room.feed.some(f => f.kind === 'shill' && f.at <= at &&
      at - f.at < (f.sender === sender ? 18 : 4))) continue
    items.push({
      id: `observer-${coin.id}-${room.roundNum}-${slot}`, coinId: coin.id, at,
      sender, kind: 'shill', tone: 'neutral', text: botLine(coin, slot + (seed % 8) * 2)
    })
  }
  return items
}
