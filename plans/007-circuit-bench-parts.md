# 007 Circuit Bench 부품 확장과 커스텀 부품 만들기

우선순위 P1 · 공수 M · 변경 위험 중간 · 선행 계획 [006](006-circuit-bench-arduino.md) · 기준 커밋 c559c45 · 대상 1.1.0 → 1.2.0

사용자 요청: "부품이 너무 적은거 같다. 부품더 추가해줘 조사해숴, 그리고 커스텀하게 유저가 부품 만들 수 있는것도 넣어줘"

상태: DONE (1.2.0 서명·게시 완료)

## 조사

실제 아두이노 시뮬레이터와 입문 키트의 부품 구성을 확인했다.

| 출처 | 확인한 내용 | 반영 |
| --- | --- | --- |
| [Wokwi Supported Hardware](https://docs.wokwi.com/getting-started/supported-hardware) | 센서(PIR, 가스, 광·온도), 입력(슬라이드 스위치, 조이스틱, 로터리 인코더, 키패드), 표시(7세그먼트, LCD/OLED), 모터(서보, 스텝), 기타(릴레이, 부저, 시프트 레지스터) | PIR, 슬라이드 스위치, 가스, 릴레이, 7세그먼트, 스텝 모터를 우선 추가 |
| [Tinkercad Circuits Component Library](https://www.tinkercad.com/help-center/component-library), Tinkercad 프로젝트·튜토리얼 검색 결과 | 푸시버튼·슬라이드 스위치·피에조·서보·DC/기어 모터·TMP36·광센서·HC-SR04·PIR·토양 수분·힘·가스·4×4 키패드·16×2 LCD·7세그먼트·릴레이·스텝 모터 | 토양 수분·힘·불꽃, 7세그먼트, 스텝 모터를 추가 |
| 아두이노 입문 키트 구성(DFRobot, Keyestudio, Elecrow, BerryBase, Prototype DIY 등) | 릴레이 모듈, PIR, 토양 수분, 가스, 불꽃, 슬라이드 스위치, 74HC595 7세그먼트, 4선 스텝 모터(28BYJ-48/ULN2003)가 반복 등장 | 한 핀에 연결하는 부품은 기본 제공하고, 나머지 변형(리미트 스위치, 물/비 감지, 히터, 팬, 램프, 알람, 관절 등)은 커스텀 부품 템플릿으로 해결 |

키패드·조이스틱·OLED·RTC·IR 리모컨은 라이브러리와 핀이 더 필요해 이번 범위에서 제외했다. 대신 한 핀으로 동작하는 입력·출력 변형을 사용자가 직접 만들 수 있게 했다.

## 추가한 기본 부품 9가지 (13 → 22)

| 부품 | 핀 | 동작 |
| --- | --- | --- |
| 릴레이 모듈 | 디지털 1 | `digitalWrite` HIGH(또는 PWM 절반 이상)에 접점이 닫히고 코일 LED가 켜짐 |
| 슬라이드 스위치 | 디지털 1 | 누른 상태가 유지되는 래치 입력. GND/5V 배선과 `INPUT_PULLUP`/`INPUT` 지원 |
| PIR 움직임 센서 | 디지털 1 | 카드를 누르거나 인스펙터에서 움직임을 토글하면 HIGH |
| 토양 수분 센서 | 아날로그 1 | 0–100% 슬라이더 → 0–1023 |
| 가스 센서 | 아날로그 1 | 0–100% 슬라이더 → 0–1023 |
| 불꽃 센서 | 아날로그 1 | 0–100% 슬라이더 → 0–1023 |
| 힘 센서 | 아날로그 1 | 0–100% 슬라이더 → 0–1023 |
| 7세그먼트 (74HC595) | 디지털 3 (DATA, CLOCK, LATCH) | `shiftOut(data, clock, MSBFIRST/LSBFIRST, byte)` 후 LATCH 상승 에지에서 a–g 세그먼트 표시 |
| 스텝 모터 | 디지털 4 (IN1–IN4) | `Stepper(steps, in1, in2, in3, in4)`, `setSpeed()`, `step()`로 회전각 계산 |

인터프리터에는 `shiftOut()`, `MSBFIRST`/`LSBFIRST`, `Stepper` 라이브러리를 추가했다.

## 예제 4개 추가 (13 → 17)

- **화분 알림** (`plant-alarm`): A0 토양 수분 센서, D7 릴레이. 마르면 릴레이 켜짐.
- **움직임 경보** (`motion-alarm`): D2 PIR, D8 부저, D9 LED. 움직임 감지 시 LED·부저.
- **7세그먼트 카운터** (`seven-counter`): D2 버튼, D4–D6 74HC595 7세그먼트. 누를 때마다 0→9.
- **스텝 모터 회전** (`stepper-sweep`): D8–D11 스텝 모터가 0.6초마다 90° 회전.

## 커스텀 부품

- **템플릿 8가지**: 푸시버튼, 스위치, 아날로그 센서, 램프/LED, 릴레이, 모터/팬, 부저, 서보.
- **안전한 선언형 모델**: 사용자 코드를 실행하지 않고 `{ id, name, behavior, color }` JSON만 저장한다.
- **만들기·관리**: 트레이의 점선 "새 부품" 칩 → 바텀 시트에서 이름, 동작 방식, (램프일 때) 색 선택. "내 부품" 목록에서 편집·삭제. 최대 24개, 이름 24자.
- **핀 자동 배정**: 동작 방식에 따라 빈 디지털 핀 또는 A0–A5 중 하나를 자동으로 잡는다.
- **스냅샷**: 보드에 추가한 커스텀 부품은 정의를 복사해 저장하므로, 정의를 수정·삭제하거나 다른 스케치를 열어도 기존 스케치의 부품이 계속 동작한다.
- **저장**: 새 IndexedDB 키 `boardCustomParts`에 보관. `sanitizeCustomDefs()`가 잘못된 정의를 버리고 id 중복을 고치며 24개로 제한한다.
- **UI**: 트레이·인스펙터·캔버스 렌더러·와이어·ARIA 요약·오디오(커스텀 부저)가 기존 기본 부품과 같은 경로를 탄다.

## 변경 파일

- `apps/circuit-bench/src/custom-parts.js` (신규): 템플릿 메타데이터, id/이름/정의 정리·검증.
- `apps/circuit-bench/src/board.js`: 새 부품 터미널·입력·핀 풀, `shiftOut`/74HC595 래치, `Stepper` 콜백, 커스텀 부품 생성·정리·런타임 읽기.
- `apps/circuit-bench/src/sketch.js`, `sketch-libs.js`: `shiftOut` 내장 함수, `MSBFIRST`/`LSBFIRST`, `Stepper` 라이브러리.
- `apps/circuit-bench/src/board-presets.js`: 새 예제 4개.
- `apps/circuit-bench/src/board-render.js`: 새 부품 9종·커스텀 부품 그래픽과 상태 표시.
- `apps/circuit-bench/src/board-view.js`, `app.css`, `icons.js`: 트레이 사용자 부품, 빌더 시트, 새 부품 인스펙터·제스처.
- `apps/circuit-bench/src/strings.js`: 영어·한국어 카피(부품, 예제, 빌더, 힌트).
- `apps/circuit-bench/src/app.js`: `boardCustomParts` 저장 키.
- `apps/circuit-bench/miniapp.json`: 1.2.0, 설명·태그·개인정보 요약·릴리스 노트.
- `apps/circuit-bench/screenshots.js`, `screenshots/`: 10–12번 스크린샷 3장 추가(총 12장).
- `test/apps/circuit-bench-parts.test.ts` (신규): 부품·커스텀·예제 테스트 20개.
- `test/apps/circuit-bench-board.test.ts`, `circuit-bench.browser.test.ts`: 기대값 갱신, 새 부품·예제·커스텀 흐름 브라우저 테스트.

## 검증

- 관련 단위 테스트 5개 스위트 **153개 통과** (신규 20개 포함).
- Circuit Bench 브라우저 테스트 **10개 통과** (320/390px 새 부품 카드, 새 예제, 커스텀 부품 생성→사용→조절→새로고침→편집→삭제).
- 공용 브라우저 테스트 **31개 통과**.
- 스크린샷 12장 생성·검토, `npm run miniapps -- build circuit-bench`: **112.5 KB 패키지, 415.8 KB unpacked, 24 files**.
- `npm run miniapps -- publish circuit-bench`: **1.2.0 게시** (115,185바이트, 24개 파일, 스크린샷 12장), 카탈로그 **시퀀스 64**, `publishedAt` `2026-12-31T06:51:43.350Z`, `verify: ok`.
- 게시 후 `test/published.test.ts`, `platform.test.ts`, Circuit Bench 테스트 5개 스위트: **7개 스위트 / 176개 테스트 통과**.

## 남은 일

- 없음. `main`에 푸시하면 Cloudflare 배포가 갱신된다.
