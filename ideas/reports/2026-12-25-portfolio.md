# 새 미니앱 아이디어 포트폴리오 — 2026-12-25

- 실행: `/ideate` quick · 기준 커밋 `0994478` (`release/game-guides`)
- 대상: 신규 미니앱 (기존 앱 개선은 `plans/README.md`가 다룸)
- 근거 출처: 코드 분석(Explore 서브에이전트 1개, 재검증함) · 세션 기록 10개(12/8–12/25, 직접 실행) · 메인테이너 인터뷰(3문항 모두 "떠오르는 것 없음")

## 근거 요약

| 출처 유형 | 핵심 근거 |
| --- | --- |
| repo-internal | 브리지 연산 43개 중 12개만 사용 중이고, 사용하는 앱은 37개 중 3개(media-prep, voxel-studio, golden-hour)뿐이다. R3·R6 연산은 사용처가 없다. |
| repo-internal | 카테고리별 앱 수: games 14, developer 6, finance 5, utilities 5, education 3, lifestyle 3, productivity 1(countdowns). 순위 섹션에는 카테고리당 최대 2개만 노출된다(`docs/analytics.md:88-89`). |
| repo-internal | 계약 주석에 R5의 대상 앱으로 "weather, nearby-search and QR-link apps"가 적혀 있지만(`tools/lib/contract.js:115-116`) 아직 만든 앱이 없다. |
| repo-internal | golden-hour에 DST까지 처리하는 시간대 엔진(`apps/golden-hour/src/tz.js:35-161`)과 도시 6,159곳·320개 시간대·영/한 이름 데이터(`src/data/places.json`, 420 KB)가 있다. 시간대를 변환하는 앱은 없다. |
| repo-internal | earth-live에 국가 177개 GeoJSON(`apps/earth-live/src/data/countries.geo.json`, 200 KB)과 maplibre가 번들돼 있다. 교육 카테고리는 앱이 3개뿐이다. |
| transcript | 메인테이너가 직접 입력한 요청은 대부분 게임이다: "github에 open 되어있는 게임 넣을만한거 리스트업 해줘", "핀볼 이런건 없나?", "2048 게임이랑 chess 추가해줘", "또 그래픽이나 사용성 개선할만한 게임 찾아봐봐"(12/8–12/23). |
| transcript | 12/8 오픈소스 게임 조사의 추천 1–3위 중 **오목**(`saroro1/omoklib`, MIT, 렌주룰), **Takuzu**(`florisluiten/0hh1`, MIT, 브랜드명은 변경 필요), **스파이더 솔리테어**(`549763551/spider-solitaire`, MIT)는 아직 만들지 않았다. 4위 Quantum Game은 photon-lab이 됐다. |
| interview | 3문항 모두 "Nothing comes to mind" |

검증: 서브에이전트가 인용한 `contract.js:115-116`, `analytics.md:88-89`, `native-bridge-todo.md:158-161, 184-191`, `tz.js`의 export 목록, `places.json` 필드를 직접 열어 확인했다.

## 페르소나 (LOW-CONFIDENCE: repo-internal과 transcript 근거만 있음)

**P1. 짧은 세션 폰 게이머**
- 오늘: 앱 설명이 이 사용자를 겨냥한다("short sessions on a phone" pocket-civilization, "quiet moment" sudoku, "spare minutes" 2048). 게임 14개 가운데 컴퓨터와 1:1로 두는 보드게임은 체스뿐이다.
- 주간 사용: 짧은 판을 반복한다.
- 불편: 직접 근거가 없다. 메인테이너가 게임을 계속 추가해 달라고 요청한 것만 확인된다.

**P2. 여행자·원격 근무자**
- 오늘: fx-board는 "travelers, freelancers", golden-hour는 "photographers, travelers", units는 미국↔미터법 변환을 내세운다.
- 주간 사용: 환율, 단위, 일출 시간을 확인한다.
- 불편: 다른 도시의 시각을 계산할 앱이 없다. countdowns는 일부러 UTC 날짜 단위로만 센다(`apps/countdowns/src/dates.js:3`).

**P3. 카탈로그 운영자(메인테이너)**
- 오늘: Runtime 3–6의 "Publish a sample" 항목이 모두 체크되지 않았다(`docs/native-bridge-todo.md:107,142,166,191`). 최근 90일 변경은 게임에 몰려 있다.
- 불편: 브리지를 만들었지만 실제로 쓰는 앱이 없고, 순위 섹션의 카테고리 상한 때문에 게임을 더 넣어도 노출 슬롯은 늘지 않는다.

## 포트폴리오

| # | 아이디어 | 판정 | 점수 | 렌즈 | 페르소나 | 근거 | 공수 | 구현 |
|---|---|---|---|---|---|---|---|---|
| 1 | 오목(렌주룰, 컴퓨터 대전·두 사람 대전) | Advance | 8/10 | both | P1 | 12/8 추천 1위(omoklib MIT), 체스 앱의 모드와 AI 레벨 구조를 재사용 | M | natural-fit |
| 2 | Takuzu(0/1 논리 퍼즐, 새 이름) | Advance | 8/10 | both | P1 | 12/8 추천 2위, 스도쿠의 유일해 생성·메모·되돌리기 패턴을 재사용 | S–M | natural-fit |
| 3 | 세계 시계·회의 시간 플래너 | Advance | 7/10 | inside-out | P2 | `golden-hour/src/tz.js` + 도시 6,159곳, productivity 앱은 1개 | S–M | natural-fit |
| 4 | 스파이더 솔리테어 | Validate | 7/10 | outside-in | P1 | 12/8 추천 3위. 카드 UI는 저장소에 없는 새 작업 | M | new-ground |
| 5 | 지도 퀴즈(국가·수도·도시, 영/한) | Validate | 6/10 | inside-out | P1, 학생(근거 약함) | earth-live 국가 GeoJSON + golden-hour 도시의 영/한 이름 | M | natural-fit |
| 6 | 날씨(R5 현재 위치 + 서버 경로) | Validate | 5/10 | inside-out | P2 | `contract.js:115-116`이 R5 대상으로 명시 | M–L | new-ground |

점수: 사용자 수요 0–3, 프로젝트 적합도 0–2, 구현 가능성 0–2, 근거 유형 수 0–2, 차별성 0–1.
- 1 오목: 2·2·1·2·1. omoklib의 품질을 확인하지 않았다.
- 2 Takuzu: 2·2·2·2·0. 스도쿠와 같은 계열이다.
- 3 세계 시계: 1·2·2·1·1. 점수는 Validate 구간이지만 Advance로 판정했다. 남은 질문이 "Snapnote 네이티브 도구와 겹치는가" 하나이고, 스파이크 없이 메인테이너가 바로 답할 수 있다.
- 4 솔리테어: 2·2·1·2·0. 카드 렌더링과 드래그 UI가 새 작업이고, 원본 저장소가 3★이라 품질을 모른다.
- 5 지도 퀴즈: 1·1·2·1·1.
- 6 날씨: 1·2·1·1·0. 예보 제공자와 라이선스, worker 경로(별도 PR), Android OMA 1.4.0 미출시 문제가 남아 있다.

## 생존 아이디어의 탈락 질문 답변

**1 오목**
- Q1 누가: P1. 컴퓨터와 한 판 두거나 옆 사람에게 폰을 건넨다. 주 단위로 반복한다.
- Q2 효과: 한국에서 익숙한 보드게임을 렌주 금수까지 정확하게 둘 수 있다.
- Q3 지렛대: MIT 렌주 라이브러리와 체스 앱의 UI·난이도 구조가 이미 있다.
- Q4 지금 이유: 메인테이너가 고른 추천 1위인데 아직 만들지 않았다.
- Q5 중복: 체스와 같은 장르지만 다른 게임이다. 호스트 게임 허브와 겹치는지는 확인하지 못했다.
- Q6 최소 버전: 15×15 판, 컴퓨터 대전 쉬움/보통, 두 사람 대전, 무르기, 저장.
- Q7 형제: 사목(4목)보다 낫다. 한국 사용자에게 더 익숙하고, 렌주 규칙이라 깊이가 있다.
- Q8 기회비용: 게임이 이미 14개라 productivity 앱 하나를 미루게 된다.

**2 Takuzu**
- Q1: P1. 퍼즐 한 판을 짧게 푼다. 주 단위로 반복한다.
- Q2: 스도쿠와 다른 규칙의 매일 풀 거리가 생긴다.
- Q3: 스도쿠의 유일해 생성, 메모, 되돌리기, 저장 패턴을 재사용한다.
- Q4: 추천 2위인데 아직 만들지 않았다.
- Q5: 스도쿠 옆에 놓일 형제 퍼즐이다. 같은 일을 두 번째 방법으로 하는 것은 아니다.
- Q6: 6×6·8×8·10×10 크기, 유일해 생성, 실수 표시.
- Q7: 노노그램보다 낫다. 생성기가 단순하고 MIT 원본이 있다.
- Q8: 차별성 0. 게임 카테고리만 더 두꺼워진다.

**3 세계 시계·회의 시간 플래너**
- Q1: P2. 해외 일정이나 원격 회의를 잡을 때 쓴다. 주 단위로 쓴다.
- Q2: 미래의 특정 날짜에 여러 도시의 근무 시간이 겹치는 구간을 DST까지 맞게 바로 볼 수 있다.
- Q3: DST 경계 처리(Santiago, Beirut 자정 공백, `tz.js:99-103`)와 영/한 도시 검색이 이미 있다.
- Q4: productivity가 1개뿐이고, 카테고리 상한 때문에 노출 슬롯이 비어 있다.
- Q5: countdowns(날짜)와 golden-hour(빛)를 보완한다. iOS 시계 앱의 세계 시계와 겹치지만 날짜별 겹침 보기는 없다. Snapnote 네이티브 도구와 겹치는지는 확인하지 못했다.
- Q6: R1, 저장한 도시 목록, 시간 슬라이더, 근무 시간 겹침 막대. 선택 사항으로 R4 `calendar.compose`.
- Q7: 날씨보다 낫다. 서버와 위치 권한이 필요 없고 바로 만들 수 있다.
- Q8: 게임 하나를 미룬다.

**4 스파이더 솔리테어**
- Q1: P1.
- Q2: 오프라인으로 오래 붙잡을 카드 게임이 생긴다.
- Q3: 약하다. 카드 UI가 저장소에 없다.
- Q4: 추천 3위.
- Q5: 겹치는 앱 없음.
- Q6: 1·2·4무늬, 무르기, 저장.
- Q7: 클론다이크와 비슷하다. 원본의 품질을 확인해야 해서 Validate로 남겼다.
- Q8: 새 카드 UI의 유지 비용이 든다.

**5 지도 퀴즈**
- Q1: P1이나 학생. 근거가 약하다.
- Q2: 국가와 수도를 오프라인으로 익힌다.
- Q3: 이미 번들된 Natural Earth 데이터와 영/한 이름을 쓴다.
- Q4: 교육 카테고리에 앱이 3개뿐이다.
- Q5: 겹치는 앱 없음.
- Q6: 국가 찾기, 수도 맞히기, 대륙 필터.
- Q7: 타자 연습보다 낫다. 데이터가 이미 있다.
- Q8: 지도 렌더링에 드는 용량과 성능을 감당해야 한다.

**6 날씨**
- Q1: P2. 매일 쓴다.
- Q2: 위치 기반 예보를 보고, 마지막 예보는 오프라인 캐시로 남긴다.
- Q3: R5 위치, golden-hour의 도시 검색, worker 프록시 패턴이 있다.
- Q4: 계약 문서가 R5의 대상으로 명시했다.
- Q5: OS 날씨 앱과 겹친다(차별성 0).
- Q6: 현재 위치나 저장한 도시의 3일 예보.
- Q7: 세계 시계에 진다. 서버와 Android 문제가 남아 있다.
- Q8: worker 경로를 운영하고 제공자 약관을 지켜야 한다.

## Park (보류)

| 아이디어 | 이유 | 가장 가까운 생존 아이디어 |
| --- | --- | --- |
| 수평계·나침반(R5 motion·heading 센서) | iPhone에 나침반과 측정 앱의 수평계가 있고, R5는 iOS에서만 돈다 | 3 세계 시계 |
| 바코드 재고 카운터(scanCode) | 새 앱으로 만들면 Tally와 같은 일을 두 번째 방법으로 하게 된다. Tally 모드로 하는 편이 낫고, 스캔 금지 규칙을 먼저 정리해야 한다 | 기존 Tally 개선 |
| 음성→자막(R6 audio.transcribe) | R6를 구현한 호스트가 아직 없다(Snapnote 8.16, OMA 1.5 미출시) | 없음. 호스트가 출시되면 다시 평가 |
| 속도·고도계(location.watch) | 근거가 약하고 iOS에서만 돌며, 위치 데이터라 민감하다 | 6 날씨 |
| 영수증→Split 품목 입력(text.recognize) | 신규 앱이 아니라 Split 개선이고, 스캔 규칙이 걸린다 | 기존 Split 개선 |

## Kill (탈락)

| 아이디어 | 이유 | 가장 가까운 생존 아이디어 |
| --- | --- | --- |
| 공유 시트 링크 정리기(R6 launch.context) | R6 호스트가 없고 수요 근거도 없다. Dev Tools의 URL 도구가 같은 일을 한다 | 기존 Dev Tools |
| 날짜·영업일 계산기 | Countdowns에 날짜 계산기가 이미 있다 | 3 세계 시계 |
| 손전등 모스 부호(torch.set) | 새로움 말고는 효과가 없다(Q2) | 없음 |
| 단가 비교기($/oz) | 이 카탈로그만의 근거가 없는 범용 아이디어다(Hard Rule 4) | 기존 Units |

## 신규 앱이 아닌 관찰 (별도 PR 대상)

- Borderfall은 `screen.keepAwake`와 `haptics.play`를 호출하지만 runtime 1이고 permissions가 비어 있어, 이 호출은 실제로 동작하지 않는다(`apps/borderfall/src/app.js:236`, `ui.js:269`).
- `kit/`에 브리지 헬퍼(`can(op)`, 파일 저장, 캘린더 추가, 클립보드)가 없다. 앱마다 같은 코드를 따로 구현했다(golden-hour `device.js:21`, media-prep `app.js:18`, 두 개의 ICS writer). kit 변경은 별도 PR이다.
- 스캔 규칙이 서로 모순된다. AGENTS.md·README·CONTRIBUTING은 QR·OCR·스캔 앱을 금지하는데, `contract.js:116`은 "QR-link app"을 R5 대상으로 적었다. 스캔 연산 4개가 그래서 쓰이지 않는다.
- README:96-99는 Media Prep을 아직 draft로 적고 있다. 실제로는 published다.

## 공개 사항

- 사용자 측 근거가 얇다(degrade 2단계). 인터뷰 답이 없었고, 세션 기록의 마찰 패턴은 0건이며, 메인테이너의 게임 요청 이력만 있다. 그래서 페르소나는 모두 LOW-CONFIDENCE다.
- 외부 리서치(웹·GitHub)는 quick 모드라 하지 않았다. 12/8 게임 조사 결과를 재사용했고, 그 조사는 빌드 구조와 에셋 라이선스를 확인하지 않았다.
- Snapnote 네이티브 도구 약 45개 목록(`research.md`)과 게임 허브 목록은 비공개라 중복을 확인하지 못했다. 가장 큰 위험은 아이디어 1–3, 6이 호스트 기능과 겹치는 것이다.
- 세션 기록 마이닝은 서브에이전트가 아니라 내가 직접 했다. 독립 검증이 없으므로 해당 근거의 확신을 한 단계 낮췄다.
- 프롬프트 인젝션은 발견되지 않았다. `contract/fixtures/test-signing-key.json`은 테스트 전용 키이고 trusted-keys에 없어 교체할 필요가 없다.
