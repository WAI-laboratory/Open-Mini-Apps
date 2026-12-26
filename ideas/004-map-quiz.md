# 004 — 지도 퀴즈 (Map Quiz) 구현 계획

> 실행자용 계획서다. 맥락 없이 이 문서만 읽고 만들 수 있게 썼다.
> 근거: `ideas/003-geography-quiz.md`의 "스파이크 결과"(브랜치 `spike/geo-quiz`, 커밋 `f4ac2f9`).
> 계획 시점: `main` `1e07ebd`, 2026-12-25. 메인테이너가 "지도는 보여 주고 답은 보기로" 방향을 골랐다.

## 만드는 것

세계 지리 퀴즈 앱이다. 오프라인에서 동작하고 영어와 한국어를 지원한다.

- **모드 A, "이 나라는?":** 지도에 나라 하나가 강조된다. 보기 4개 중 이름을 고른다. **지도는 보여 주기만 하고 탭은 받지 않는다.**
- **모드 B, "수도는?":** 카드에 나라 이름이 나온다. 보기 4개 중 수도를 고른다.
- **범위:** 대륙 필터는 전체와 6개 대륙(Africa, Asia, Europe, North America, South America, Oceania)이다.
- **한 판:** 10문제다. 지난 판에 틀린 나라를 최대 3개까지 먼저 낸다.
- **기록:** 최고 점수를 모드와 대륙 조합마다 기기에 저장한다. 진행 중인 판은 앱을 다시 열면 이어서 한다.

**만들지 않는 것:**
- 지도를 탭해 나라를 고르는 문제. 스파이크에서 173개 중 170개 나라가 44 px보다 작았다.
- 국기
- 확대·이동 제스처
- 타이머
- 네트워크 사용

## 이름과 위치

- **스캐폴드:** `npm run miniapps -- new map-quiz --name "Map Quiz"` → id `com.sobabear.mapquiz`.
- **이름:** en "Map Quiz", ko "지도 퀴즈"
- **매니페스트:**
  - `category: "education"`, `offline: "full"`, `network: []`, `permissions: []`, `runtime: 1`, `ageRating: "4+"`, `status: "draft"`
  - tags: `geography`, `map quiz`, `countries`, `capitals`, `world`, `지리`, `지도 퀴즈`, `나라`, `수도`, `세계`
  - icon.symbol: `globe.europe.africa.fill` (다른 앱이 쓰지 않음). `icon.svg`는 템플릿을 그대로 두지 말고 새로 그린다.
- **설명:** 누구를 위한 앱이고 왜 웹 검색보다 나은지 적는다. 예: 학생과 여행 전에 지리를 익히려는 사람을 위한 앱, 오프라인, 광고·계정 없음.
- **privacy:** `collectsData: false`. 요약에 "점수와 진행 상황은 이 기기에만 저장"이라고 쓴다.

## 문제 대상: 166개국

- 지도에는 Antarctica를 뺀 **모든 피처**를 그린다. iso가 빈 Northern Cyprus와 Somaliland도 그린다. 스파이크의 `isQuizCountry`는 이 둘을 빼서 키프로스와 소말리아에 구멍이 나므로, 그리기 필터와 문제 필터를 나눈다.
- 문제는 **수도 데이터가 있는 166개국**에서만 낸다.
  - 제외되는 7개는 영토이거나 분쟁 지역이다: `EH, FK, GL, PR, PS, NC, XK`.
  - 이 7개와 iso가 빈 2개는 지도에 회색(`--land-muted`)으로만 보인다.
  - 대륙별 문제 수: Africa 50, Asia 46, Europe 38, North America 16, South America 12, Oceania 6.
- 이 규칙 하나로 영토와 분쟁 지역 정책이 정리된다. 다른 예외는 두지 않는다.

## 데이터

### 국가 지오메트리
- `spike/geo-quiz`에서 그대로 가져온다: `git show spike/geo-quiz:apps/geo-quiz-spike/src/data/countries.json > apps/map-quiz/src/data/countries.json`
- 좌표 소수 2자리, 173개 피처, 약 181 KB다.

### 수도: `apps/map-quiz/scripts/build-capitals.mjs` (Node, 커밋함)
- **입력**
  - Natural Earth 110m populated places: `https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_110m_populated_places_simple.geojson`. 실행할 때 내려받고, 저장소에는 넣지 않는다.
  - `apps/golden-hour/src/data/places.json`: 한국어 이름용. `rows`의 필드는 `[name, nameKo, region, country, lat, lon, zone, population]`이다.
  - `apps/map-quiz/src/data/countries.json`: 대상 iso 목록.
- **수도 고르기**
  - `featurecla === "Admin-0 capital"` 또는 `adm0cap === 1`인 점을 `iso_a2`로 묶는다.
  - 한 나라에 수도가 여럿이면 이 값을 쓴다: `ZA: Pretoria`, `BO: Sucre`, `CI: Yamoussoukro`, `MM: Naypyidaw`.
  - 나머지 나라는 `featurecla === "Admin-0 capital"`인 첫 점을 쓴다.
- **한국어 이름**
  - 같은 나라의 golden-hour 장소 중 40 km 안에서 가장 가까운 곳의 `nameKo`를 쓴다.
  - 스파이크 리뷰에서 3개가 매칭되지 않았다. 직접 넣는다: `RU: 모스크바`, `YE: 사나`, `LY: 트리폴리`.
  - 끝에 붙은 행정 단위는 뗀다: `특별시`, `광역시`, `도쿄도` → `도쿄`.
  - 스크립트가 166쌍(iso, en, ko)을 출력한다. 퀴즈 답으로 어색한 이름은 스크립트의 `KO_OVERRIDES`에 넣는다.
- **출력:** `apps/map-quiz/src/data/capitals.json` = `{ "<iso>": { "en": "...", "ko": "..." } }`, 정확히 166개.
- **STOP:** 내려받기가 실패하거나, 결과가 166개가 아니면 멈추고 보고한다.

### 나라 이름
- `countryName(iso, lang)`:
  - `new Intl.DisplayNames([lang], { type: 'region' }).of(iso)`를 쓴다.
  - `Intl.DisplayNames`가 없거나, 예외가 나거나, iso를 그대로 돌려주면 데이터의 영어 `name`을 쓴다.
  - 테스트에서 Intl을 주입할 수 있게 만든다.

## 순수 모듈 (DOM 없음)

### `src/map.js`
- 스파이크의 `map.js`를 가져와 아래를 더한다.
- **`countryView(country)`:** 문제용 viewBox `[x, y, w, h]`를 돌려준다.
  - 나라의 **가장 큰 폴리곤**(투영 좌표 신발끈 면적 기준)의 bbox로 계산한다. 날짜변경선 문제(피지, 러시아)와 해외 영토 문제(프랑스령 기아나, 알래스카)를 피하기 위해서다.
  - 중심은 그 bbox의 중심이다.
  - `w = max(40, bw * 3, bh * 3 * 4 / 3)`, `h = w * 3 / 4`. 화면 비율은 4:3이다.
  - 세계(0–360 × 0–180) 밖으로 나가면 크기는 두고 위치만 민다. `w > 360`이면 세계 전체를 보여 준다.
- **`needsRing(country, view, mapPx)`:** 가장 큰 폴리곤 bbox의 화면상 짧은 변이 12 px보다 작으면 `true`.
  - 이때 앱은 label 점에 화면 반지름 14 px짜리 원을 그린다. 반지름은 viewBox 단위로 `14 * w / mapPx`다.

### `src/quiz.js`
- 스파이크의 `quiz.js`(시드 난수, 보기 4개, 판 안의 재출제)를 바탕으로 한다.
- **`startRound({ countries, capitals, mode: 'map'|'capital', continent, missed, seed })`**
  - 대상은 166개국이고, 대륙 필터를 적용한다.
  - `missed` 중 대상에 있는 나라를 최대 3개까지 먼저 넣고, 나머지는 무작위로 채워 10문제를 만든다.
  - 오답 보기 3개는 **같은 대륙에서 먼저** 뽑는다. 모자라면 전체에서 채운다.
  - 수도 모드의 보기는 그 나라들의 수도 이름이다.
- **`answer(state, choiceIso)`:** 점수, 정답 여부, 틀린 나라 목록을 갱신한다.
- **`cleanRound(raw)`:** 저장된 판을 검증한다. 길이, iso 유효성, 인덱스 범위, 보기 4개의 고유성을 확인하고, 하나라도 어긋나면 `null`을 돌려준다.
- **`nextMissed(oldMissed, roundMissed, roundCorrect)`:**
  - 이번 판에 틀린 나라를 앞에 넣고, 맞힌 나라는 뺀다.
  - 최대 20개까지만 둔다.

## 화면 (`src/app.js`)

- **header:** 제목과 부제
- **상태 줄:** 모드 · 대륙 · "3 / 10"
- **문제 카드**
  - **모드 A:** SVG 지도. viewBox는 `countryView`다.
    - 다른 나라는 `--land`, 강조 나라는 `--accent`, 제외된 7개는 `--land-muted`로 칠한다.
    - 작은 나라에는 강조 원을 그린다.
    - `role="img"`, `aria-label` = "{대륙} 지도, 나라 하나가 강조됨". **정답 이름을 라벨에 넣지 않는다.**
  - **모드 B:** 나라 이름을 크게 보여 준다.
- **보기 버튼 4개:** 2×2 배치, 높이 최소 44 px.
  - 답을 고르면 정답은 초록, 고른 오답은 빨강으로 표시한다. 색만으로 구분하지 말고 ✓/✗ 텍스트도 넣는다.
  - 그다음 "다음" 버튼이 나온다.
- **결과 카드:** 점수, 최고 점수(새 기록이면 표시), 틀린 나라 목록(나라 이름 → 수도), "다시 하기"
- **"새 판" 시트(`openSheet`):** 모드는 `segments`, 대륙은 `<select>`다. Binary Puzzle의 New puzzle 시트를 참고한다.
- **`details` "게임 방법":** 규칙과 출처를 넣는다. 출처 문구: "Map and capital data: Natural Earth (public domain)."
- 첫 렌더 뒤에 `host.ready()`를 부른다.
- 모든 문구는 `strings.js`에 en/ko로 둔다. 영어는 US 철자를 쓴다.
- 라이트와 다크 모두 대비 4.5:1 이상을 지킨다.

## 저장 (`openStore`)

- keys: `round`(진행 중인 판), `best`(`{ "map:all": 7, ... }`), `missed`(`{ map: [...], capital: [...] }`), `settings`(`{ mode, continent }`)
- 읽을 때는 모두 `clean*`을 거치고, 잘못된 값은 기본값으로 바꾼다.

## 테스트: `test/apps/map-quiz.test.ts`

1. **데이터:** `capitals.json`이 정확히 166개이고, 모든 en/ko가 비어 있지 않다. 제외된 7개 iso는 없다. 지오메트리의 대상 국가가 모두 `capitals`에 있다.
2. **`countryView`**
   - 피지(FJ): view 중심의 x가 340–360 사이이고 `w < 100`이다.
   - 러시아(RU): `w >= 100`이다.
   - 모든 view가 세계 안에 있다.
3. **`needsRing`:** LU는 `true`, BR은 `false`다(mapPx 326 기준).
4. **`startRound`**
   - 같은 시드면 같은 문제가 나온다.
   - 보기 4개가 고유하고 정답을 포함한다.
   - 대륙 필터가 지켜진다.
   - `missed`의 나라가 앞에 나오되 최대 3개다.
   - 수도 모드의 보기는 수도 이름이다.
5. **`cleanRound`:** 정상 판은 그대로 통과한다. 손상된 판 5종(길이, iso, 중복 보기, 인덱스 범위 밖, null)은 `null`이 된다.
6. **`countryName`:** Intl이 있으면 그 값을 쓴다. 없거나 iso를 돌려주면 영어 `name`으로 대체한다.
7. **`nextMissed`:** 앞에 넣기, 맞힌 나라 빼기, 20개 상한.

## 스크린샷 (`screenshots.js`)

`apps/binary-puzzle/screenshots.js`의 패턴을 따른다.
1. 라이트: 모드 A, Europe, 진행 중(예: 독일 강조, 3 / 10)
2. 다크: 모드 A의 작은 나라(예: 룩셈부르크, 강조 원이 보이게)
3. 라이트: 모드 B 문제
4. 다크: 결과 카드

## 순서

1. 스캐폴드 → 데이터 복사 → `build-capitals.mjs` 실행 → `capitals.json` 확인
2. `map.js`, `quiz.js`와 테스트(위 1–7)
3. `app.js`, `app.css`, `strings.js`, `miniapp.json`, `icon.svg`
4. 명령 실행:
   ```
   npx jest test/apps/map-quiz.test.ts
   npx jest
   npm run test:browser
   npm run miniapps -- build map-quiz
   npm run miniapps -- screenshots map-quiz
   ```
5. 스크린샷 4장을 직접 열어 확인한다:
   - 강조 나라와 원이 보이는지
   - 라벨이 잘리지 않는지
   - 다크 대비가 충분한지

**STOP 조건 (멈추고 보고):**
- ZIP이 300 KB를 넘을 때
- `capitals.json`이 166개가 아닐 때

(Oceania는 문제 대상이 6개국뿐이다. `startRound`가 10문제를 채우려면 같은 나라를 다시 내야 한다. 이 경우 Oceania 한 판은 6문제로 하고, 테스트로 확인한다.)

## 완료 기준

- 위 명령이 모두 통과한다. ZIP은 300 KB 이하다(education 예산은 1 MiB).
- 스크린샷이 라이트와 다크에서 모두 맞게 보인다.
- 바뀐 파일은 `apps/map-quiz/**`, `test/apps/map-quiz.test.ts`뿐이다. `status`는 `"draft"`다.

## 메인테이너가 발행 전에 확인할 것

- Snapnote 게임 허브와 네이티브 도구에 같은 기능이 없는지
- `npm run miniapps -- dev`로 실제 폰(iOS, Android)에서 한국어 나라 이름이 나오는지. Intl이 없으면 영어 이름으로 대체되는지도 함께 본다.
- 스크립트가 출력한 166개 한국어 수도 이름 목록
