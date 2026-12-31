# Antigravity 작업 요청 — 개미마켓 배율·청산 UI 연결

C:\Users\82106\Desktop\rugpull에서 기존 UX를 유지하고 완성된 엔진을 연결해 줘. 작업 전 최신 소스와 BALANCE_REPORT.md를 읽어 줘. 이전 대화에 나온 예시보다 현재 타입과 함수가 우선이야.

## 범위

- 수정 허용 파일은 src/App.tsx, src/ChartCanvas.tsx, src/style.css, src/Icons.tsx, src/audio.ts, src/copy.ts.
- 엔진, leverage.ts, marketEvents.ts, 통화 모듈, 미션 규칙, 테스트, 서버, 스크립트는 수정하지 마. 엔진 결함이 발견되면 재현 조건과 함께 알려 줘.
- 기존 4탭, 차트 마커와 확대·이동, 빠른 전환, 관심 종목, 일일 미션, 테마 이벤트, 테마 색상, 한줄톡, 프로필 슬롯(handleProfileChipClick), .disclaimer-bar, 5초 파산 구제를 유지해 줘.
- 가격·손익에는 src/currency.ts의 formatPriceBean, formatBean, formatCompactBean, formatSignedPercent를 재사용해 줘. 기존 순화 문구 정책과 무료 모의 게임 안내를 유지해 줘.

## 1. 진입 시트

- src/engine.ts에서 LEVERAGE_OPTIONS, DEFAULT_LEVERAGE, type Leverage, previewPosition, calcLiquidationPrice, calcPositionValue를 가져와. 1·3·5·10·20배 중 단일 선택, 최초 5배, 이후 세션 내 직전 선택을 사용해. 선택과 실제 주문 배율이 일치해야 해.
- 최초 진입 시 현재 handleEnter 안의 enterPosition(m, coinId, side, ratio)에 다섯 번째 인자 leverage를 반드시 넘겨. 네 인자 신규 호출은 호환용 1배야. 추가 진입은 pos.leverage 고정, 배율 변경 차단. 기존 handleAdd의 네 인자 호출은 보유 배율을 자동 상속해.
- 진입금 stake는 현재 사용 가능 잔고와 선택 비율로 계산한 실제 차감액이야. 가격은 coin.basePrice * room.mult. 잔고가 부족하면 미리보기 호출과 주문을 비활성화해. previewPosition은 양의 정수 진입금과 양의 가격을 요구해.
- 롱·숏 버튼 각각의 예상 청산가와 현재가 대비 거리, 양방향 5% 변화 시 손익, 최대 손실이 진입금 전액임을 함께 표시해. 고배율을 안전하다고 표현하지 마. 예시 계산은 아래처럼 엔진 함수를 사용해.

```ts
const entry = coin.basePrice * room.mult
const quote = previewPosition(side, stake, entry, leverage)
const up = previewPosition(side, stake, entry, leverage, entry * 1.05)
const down = previewPosition(side, stake, entry, leverage, entry * 0.95)
// quote.liquidationPrice는 숫자 또는 null. quote.notional은 노출액.
// up.pnl, down.pnl은 정수 콩. pnlPct는 이미 % 단위. 수수료 없음.
```

## 2. 정산·가이드

- 1배 롱은 가격 강제 청산선 없음. 1배 숏 +30%. 3·5·10·20배는 롱 하락/숏 상승 각각 28·16·8·4%에서 진입금 전액 손실. 기준은 평균 진입가이며 청산선에 정확히 닿아도 청산돼. 다른 종목이나 남은 잔고는 유지돼.
- 손익은 방향별 가격 수익률 × 배율이야. 예전 숏 수익 상한과 +85% 안내를 App.tsx의 종목정보·가이드, copy.ts 두 모드의 shortBtnSub 등에서 모두 교체해. 1배 숏은 30% 상승 직전까지 선형 손실, 도달 즉시 전액 손실임을 설명해.
- 상장폐지 시 미청산 숏은 **마지막 정상 거래가로 동결 정산**하고 보너스가 없어. 상폐 후의 차트 바닥 가격은 체결가가 아니야. tradeLog.frozenAtHalt, tradeLog.exitMult, room.settlement?.lastTradingPrice, market.graveyard[].lastTradingPrice를 이용해. 롱은 미방어 잔여 진입금을 잃어. 롱 SL은 상폐 시 설정가의 97%로 정산하며, 이 가격이 청산선에 닿거나 넘으면 전액 손실도 가능해. 방어가 항상 성공한다고 안내하지 마.
- pos.leverage, pos.avgEntryPrice, pos.liquidationPrice, pos.quantity, pos.stake를 내 포지션·관리 시트·내 콩·보유 배지에 반영해. quantity는 배율을 반영한 노출 수량이고 stake는 실제 진입금이야. 거래 내역은 tradeLog.leverage를 표시해. maxMult는 양방향 실현 정산액/진입금의 최고값이야.
- TP/SL 미리보기와 실시간 전량 청산 손익은 calcPositionValue(pos, price / coin.basePrice) - pos.stake를 그대로 사용해. 가격을 화면 표시용으로 먼저 반올림하지 마. setPositionOrders의 한국어 오류를 표시하고, 양쪽 모두 SL이 현재가와 청산가 사이인지 안내해. 1배 롱 SL 하한은 0 초과. 20배에서 청산선 밖의 프리셋은 비활성화해. 추가 진입 시 절대 예약가 유지, 새 청산선을 벗어난 SL만 엔진이 해제하고 알림을 보내.

## 3. 차트·한줄톡·피드백

- ChartCanvas.tsx의 숏 전용 liqPrice 분기를 pos?.liquidationPrice ?? null로 교체해. 1배 롱에 가짜 0선을 그리지 마. 실시간 차트의 롱은 청산선 아래, 숏은 위를 옅게 음영 처리해. 가격·거리·배율을 표시하고 범위 밖은 가장자리 표시로 처리해. 과거 조회·줌·봉 전환·테마 변경에도 타점과 캔들을 가리지 않게 해.
- room.longRatio, shortRatio는 0~1이고, 양쪽 풀이 모두 비면 0.5씩이야. room.activeWave는 null 또는 {kind, startedAt, durationSec, movePct}. startedAt은 market.nowSec 기준이고 movePct는 이미 반영된 첫 충격의 부호 있는 %야. 향후 방향을 보장하는 신호로 표현하지 마. 내부 nextWaveSec·rugAtSec 등은 표시하지 마.
- App.tsx 애니메이션 루프의 stepMarket 반환 이벤트 필터와 playEvent를 함께 수정해. shortSqueeze / longFlush는 해당 방에서만 3~4초 효과. 옛 squeeze 이벤트에 의존하지 마. botLiquidation / liquidation에는 ev.liquidation이 있으며 {id,name,isPlayer,side,leverage,price,stake,at} 형태야. room.liquidations는 최신순 24건. 같은 이벤트는 id로 중복 제거하고 차트에는 최대 3~4건만 묶어서 노출해. 한줄톡에는 기존 kind='squeeze' 피드가 이미 들어가므로 중복 생성하지 마.
- nearLiquidation은 현재가와 청산가 거리 2% 이내 진입 시, nearMiss는 3% 이상 회복 시 1회 발생해. ev.value는 각각 현재 거리와 가장 가까웠던 거리(% 단위). pos.inDanger, pos.closestPct를 참고해. 봇 멘션은 엔진이 도배 방지 조건에 따라 생성해. 햅틱은 기존 지원 여부·음소거 가드를 따르고 모션 줄이기를 존중해.
- 플레이어 강제 청산은 liquidation 이벤트와 market.notifications의 danger 알림이 동시에 와. 효과음·햅틱·토스트를 두 번 내지 마. 강제 청산에서 연승 초기화와 점수 동기화가 빠지지 않게 해. 상폐 시 숏 수익을 직접 탈출 미션으로 잘못 집계하지 않도록 frozenAtHalt를 확인해. 미션 판정은 기존 헬퍼로 처리하고 내역 ID로 중복 반영을 막아.

## 4. 검증 및 보고

- PowerShell에서 npx.cmd tsc --noEmit, npm.cmd test, npm.cmd run build를 실행해. 기존 서버는 유지해.
- 390px 및 좁은 화면, 다크/라이트에서 진입·추가·반익절·전량·자동 청산을 확인해. 1,000콩 기준 5배 롱/숏 청산가는 840/1,160콩, 20배는 960/1,040콩. 20배 숏이 920콩에 정산되면 +160%여야 해.
- 1배 롱 선 숨김, 20배 SL 오류, 다른 방에서 내 포지션 청산 알림, 종목 교체 시 시트·연출 정리, 남은 잔고와 파산 구제를 확인해.
- 수정 파일, 실행 결과, 실제로 확인하지 못한 항목과 남은 이슈를 보고해 줘.
