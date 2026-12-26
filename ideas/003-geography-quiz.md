# 003 — 지도 퀴즈 (Geography Quiz)

> 디자인 스파이크용 브리프다. 조사하고 프로토타입을 만들되, 출시하지 않는다.
> drift 확인: `git diff --stat 0994478..HEAD -- apps/earth-live/src/data apps/earth-live/scripts apps/golden-hour/src/data apps/golden-hour/scripts`
> 근거 파일이 크게 바뀌었으면 스파이크 전에 근거를 다시 확인한다.

- **상태**: SELECTED
- **판정**: Validate
- **점수**: 6/10 (포트폴리오 맥락은 `ideas/README.md`)
- **렌즈**: inside-out(이미 수집했지만 배경 지도로만 쓰는 데이터) / outside-in(근거 약함: repo-internal만)
- **공수(대략)**: M
- **계획 시점**: `0994478`, 2026-12-25

## 아이디어

오프라인 지도 퀴즈다. 지도에서 강조된 나라의 이름을 고르거나, 이름을 보고 지도에서 나라를 탭하거나, 나라의 수도를 맞힌다. 대륙별로 범위를 좁힐 수 있다. 틀린 나라는 나중에 다시 나온다. 한 판은 10문제이고, 대륙별 최고 점수가 기기에 남는다. 이름은 영어와 한국어로 보인다.

## 누가, 왜 지금

- 근거는 약하다(LOW). 저장소 어디에도 이 앱을 만들겠다는 의도는 없다. 교육 카테고리 앱이 3개(chemistry, earth-live, electronics)뿐이라는 것, 그리고 발견 화면 순위 섹션이 "at most two from one category"(`docs/analytics.md:88-89`)라서 게임을 더 넣어도 노출 슬롯이 늘지 않는다는 것이 이유의 전부다.
- 메인테이너가 게임을 계속 요청해 왔으므로(12/8–12/23 세션 기록), 게임 같은 재미가 있는 교육 앱은 그 방향과 카테고리 공백을 함께 채운다.
- 인터뷰에서 타깃 사용자에 대한 답은 없었다. 학생이라는 페르소나는 추정이다.

## 왜 이 프로젝트에서, 왜 싼가

- `apps/earth-live/src/data/countries.geo.json`(200 KB): Natural Earth 기반 177개 피처. 속성은 `{"iso":"FJ","name":"Fiji","continent":"Oceania","label":[177.98,-17.83]}`이고, 지오메트리는 MultiPolygon/Polygon이다. 이 중 2개(Northern Cyprus, Somaliland)는 `iso`가 비어 있어 제외해야 한다.
- 대륙별 개수: Africa 51, Asia 47, Europe 39, North America 18, South America 13, Oceania 7. 나머지 2개(open ocean, Antarctica)는 제외한다.
- **한국어 나라 이름은 데이터가 필요 없다.** `new Intl.DisplayNames(['ko'], { type: 'region' }).of('KR')`이 `'대한민국'`을 반환한다(Node에서 확인함). 영어 이름도 같은 API로 얻는다.
- 도시: `apps/golden-hour/src/data/places.json`(420 KB, 6,159곳)의 필드는 `["name","nameKo","region","country","lat","lon","zone","population"]`이다. **수도 표시는 없다.**
- 데이터 파이프라인이 두 개 있다: `apps/golden-hour/scripts/build-data.mjs`, `apps/earth-live/scripts/build-data.py`.
- maplibre(`apps/earth-live/src/maplibre-gl.js` 936 KB)는 1 MiB 예산(교육 카테고리)에 비해 너무 크다. GeoJSON을 직접 SVG path로 그리는 방식이 유력하다.

## 트레이드오프와 위험

- **작은 나라.** 110m 축척 데이터에는 작은 섬나라와 도시국가가 없다(177개뿐). 탭 퀴즈에서는 작은 나라를 누르기 어렵다. 범위를 "보이는 나라만"으로 정직하게 밝히거나, 작은 나라에는 점 표시를 더해야 한다.
- **수도 데이터가 없다.** 수도 문제를 내려면 Natural Earth populated places의 수도 플래그(`FEATURECLA`/`ADM0CAP` 계열)를 뽑는 데이터 단계를 새로 만들어야 한다.
- **정치적 경계.** 분쟁 지역(카슈미르, 서사하라 등)의 표시는 Natural Earth의 기본값을 따른다. 4+ 등급이고 전 세계에 배포되므로 민감할 수 있다. 분쟁 피처는 문제에서 빼는 정책이 필요하다.
- **차별성.** 지도 퀴즈 앱은 많다. 이 앱이 나은 점은 오프라인, 광고 없음, 한국어 이름 정도다.
- **기회비용.** 같은 공수로 오목이나 이진 퍼즐을 하나 더 다듬을 수 있다.

## 열린 질문

1. GeoJSON을 SVG로 그렸을 때 390px 폭에서 성능(첫 렌더 시간, 확대·이동)과 패키지 크기가 1 MiB 안에 들어가는가?
2. `Intl.DisplayNames`가 Snapnote의 WKWebView(iOS 최소 지원 버전)와 OpenMiniApp의 Android WebView에서 `ko`와 `en` 모두 동작하는가? 실패하면 대체 데이터가 얼마나 커지는가?
3. 수도 문제를 넣는다면, 수도 데이터를 어떤 파이프라인에서 만들 것인가(기존 두 스크립트 중 하나를 확장할지, 이 앱에 세 번째를 만들지)?
4. 작은 나라와 분쟁 지역을 어떻게 다룰 것인가(제외, 점 표시, 안내 문구)?
5. 카테고리를 education과 games 중 어디로 할 것인가? 노출 상한을 생각하면 education이 유리하다.
6. Snapnote 네이티브 도구나 게임 허브에 비슷한 기능이 있는가? 메인테이너 확인이 필요하다.

## 스파이크 결과 (2026-12-25, `spike/geo-quiz` f4ac2f9)

1. **크기·성능:** 통과. ZIP 72.9 KB(좌표 소수 2자리), headless Chrome 390×844 첫 렌더 중앙값 55 ms. 확대·이동은 만들지 않아 확인 못 함.
2. **`Intl.DisplayNames`:** headless Chrome에서 en/ko 10개 모두 정상(ZA는 '남아프리카'). 실제 폰 WebView는 확인 못 함 → 메인테이너가 `dev`로 확인.
3. **수도 데이터:** Natural Earth populated places의 수도 플래그로 167/173(Kosovo 보정 포함). 빠지는 7개(EH, FK, GL, PR, PS, NC, XK)는 영토·분쟁 지역. `apps/earth-live/scripts/build-data.py`가 이미 같은 110m 파일을 읽으므로 그 스크립트를 넓히는 게 자연스럽다.
4. **작은 나라:** 세계 지도(390 px)에서는 173개 중 170개가 짧은 변 44 px 미만. 대륙별로 확대해도 44 px 미만이 유럽 30/39, 아시아 38/46, 아프리카 28/50(리뷰어 측정). **지도를 탭해 나라를 고르는 문제는 불가능.** 분쟁 지역 정책은 미정.
5. **카테고리:** education 권장(노출 상한 때문).
6. **호스트 중복:** 확인 못 함 → 메인테이너 확인.

**스파이크 판정:** 카드 퀴즈로 축소.
**리뷰 의견:** 지도 탭 문제만 빼면 된다. "강조된 나라를 보고 보기 4개 중 이름 고르기"는 지도를 보여 주기만 하고 탭은 버튼으로 받으므로 작은 나라 문제가 없다(작은 나라는 강조 원 표시). 수도 문제는 카드로. 결정은 메인테이너 몫.

## 스파이크 계획 (하루)

1. `countries.geo.json`을 읽어 equirectangular 투영의 SVG path를 만드는 순수 함수를 작업 브랜치의 임시 앱(`apps/geo-quiz-spike/`)에 작성한다. **알 수 있는 시점**: 390×844 미리보기에서 세계 지도가 1초 안에 그려지고, 탭한 나라의 `iso`가 콘솔에 찍힐 때.
2. 좌표 소수점을 줄여(예: 2자리) 데이터 크기를 측정한다. **알 수 있는 시점**: `npm run miniapps -- build geo-quiz-spike`가 ZIP 크기를 보고하고, 1 MiB 대비 여유가 숫자로 나올 때.
3. 문제 생성 순수 함수(대륙 필터, 보기 4개, 오답 우선 출제)와 Jest 테스트 3개를 만든다. **알 수 있는 시점**: 시드를 고정했을 때 같은 문제 세트가 나오고, 보기에 중복이 없을 때.
4. `Intl.DisplayNames`가 기기에서 동작하는지 `npm run miniapps -- dev`로 실제 폰에서 확인한다(가능하면 iOS와 Android 둘 다). **알 수 있는 시점**: 두 호스트에서 한국어 이름 10개가 올바르게 보일 때.
5. 가장 작은 나라 10개를 탭해 본다. **알 수 있는 시점**: 몇 개가 44px 이하라서 누르기 어려운지 셀 수 있을 때.
6. 수도 데이터: Natural Earth populated places에서 수도 플래그로 뽑으면 몇 나라를 덮는지 센다(스크립트만 작성하고 커밋하지 않는다). **알 수 있는 시점**: "177개 중 N개 수도 확보"라는 숫자가 나올 때.

스파이크 브랜치는 병합하지 않는다. 결과는 이 문서의 "열린 질문" 아래에 답으로 적는다.

## 결정 기준

- **만든다**: ZIP 600 KB 이하, 첫 렌더 1초 이내, 두 호스트에서 `Intl.DisplayNames`가 동작한다. 작은 나라 문제는 점 표시로 해결할 수 있다.
- **모양을 바꾼다**: 지도 성능이나 크기가 문제면 지도 없이 "국기·이름·수도 카드 퀴즈"로 축소한다. 지도 탭 기능은 빼고 earth-live와의 데이터 재사용만 남긴다.
- **접는다**: `Intl.DisplayNames`가 한 호스트에서 안 되고 대체 데이터가 200 KB를 넘는다. 또는 호스트에 같은 기능이 이미 있다.

## 시작 프롬프트

> 다른 세션이나 에이전트에 그대로 붙여 넣어 이 스파이크를 시작한다.

```text
Read /Users/sobabear/orca/Open-Mini-Apps/ideas/003-geography-quiz.md in full before doing anything. It is a
design-spike brief: run the spike steps, answer the open questions, and
report against its decision criteria. Scope: a throwaway prototype at
apps/geo-quiz-spike/ on a spike branch, never merged or published. Do not build
beyond the spike; prototype work happens behind a flag or on a branch.
```
