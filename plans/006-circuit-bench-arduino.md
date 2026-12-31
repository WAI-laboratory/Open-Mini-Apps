# 006 Circuit Bench를 실제 아두이노 스케치가 돌아가는 시뮬레이터로

우선순위 P1 · 공수 L · 변경 위험 중간 · 선행 계획 없음 · 기준 커밋 b060d76 · 대상 1.0.0 → 1.1.0

인터넷이나 교재의 아두이노 예제를 붙여 넣었을 때 그대로 돌아가는 것이 목표다. 정답은 [인수 테스트](../test/apps/circuit-bench-arduino.test.ts)로 고정했다. 기준 커밋은 78개 중 8개만 통과했다.

상태: DONE. `improve/circuit-bench-arduino` 브랜치에 구현했다.

## 확인한 문제

| 구분 | 현재 동작 (엔진을 직접 실행해 확인) |
| --- | --- |
| 에러 없이 틀림 | `7 / 2` → `3.50`, `int x = 3.9` → `3.90`, `map()` → 소수, `byte 255 + 1` → `256`, `float 3` 출력 → `3`, `print(x, 1)`의 자릿수 무시, `const` 재대입 허용, `#ifdef`의 양쪽 분기 모두 실행 |
| 회로가 반대 | `INPUT` 모드 버튼은 눌러도 항상 0이다. 5V와 풀다운 저항을 쓰는 예제가 동작하지 않는다 |
| 시간이 틀림 | `delay(5)` 루프가 10초에 2,000번이 아니라 601번 돈다. `while (millis() - t < 100) {}`는 에러로 멈춘다 |
| 문법 없음 | 배열, `switch`, `do`, 비트 연산, `static`, `volatile`, `uint8_t`, `1000UL`, 형 변환, `enum`, 함수 선언, `String` 메서드, `F()` |
| 보드 없음 | D10–D13, A4, A5, `analogRead(0)`, 시리얼 입력, `attachInterrupt`, `pulseIn`, `delayMicroseconds` |
| 모듈 없음 | 초음파 센서, DHT, NeoPixel, I2C LCD |
| 작업 손실 | 예제를 고친 뒤 다른 예제로 가면 `saveCustomSnapshot()`이 하나뿐인 "내 스케치"를 묻지 않고 덮어쓴다 (`board-view.js`, 코드로 확인) |

## 공통 규칙

- 쓰기 범위: `apps/circuit-bench/`, `test/apps/circuit-bench*.test.ts`. 이 밖의 파일은 수정하지 않는다.
- 새 의존성, `eval`, `new Function`, 인라인 핸들러, 네트워크, iframe, WebAssembly를 쓰지 않는다. `runtime: 1`, `permissions: []`, `network: []`를 유지한다.
- `sketch.js`와 `board.js`에는 DOM을 넣지 않는다. 화면 문구는 `strings.js`에 en과 ko를 함께 추가한다.
- 인수 테스트의 기대값은 바꾸지 않는다. 테스트가 틀렸다고 판단하면 멈추고 보고한다.
- 1.0.0에서 저장한 데이터(`board`, `boardCustom`)가 그대로 열려야 한다.
- `publish`, `catalog`, `revoke`, `keygen`, `git push`를 실행하지 않는다. `releases.json`과 `public/`을 건드리지 않는다.

## 1단계: 값과 문법 (`sketch.js`)

**값 표현.** 정수는 지금처럼 JS number다. 실수는 `class FloatValue { n }`, 문자는 `class CharValue { n }`으로 감싼다. 소수점이나 지수가 있는 리터럴은 FloatValue, `'a'`는 CharValue다. 토크나이저가 작은따옴표와 큰따옴표를 구분해야 한다. `toNumber()`와 `truthy()`가 둘을 풀게 하면 기존 호출부는 대부분 그대로 쓸 수 있다.

- 산술: 한쪽이라도 FloatValue면 결과도 FloatValue다. 아니면 정수이고 `/`는 0 쪽으로 버린다. CharValue끼리의 연산은 정수다. 0으로 나누면 지금처럼 에러다.
- 대입, 초기화, 인자 전달, `return`, `++`, 복합 대입은 모두 `coerce(type, value)` 하나를 거친다. 변수는 `{ type, isConst, value }` 셀로 저장한다.

| 타입 | coerce |
| --- | --- |
| `int` `short` `int16_t` | 16비트 부호 있음 |
| `unsigned int` `word` `uint16_t` `size_t` | 16비트 부호 없음 |
| `long` `int32_t` / `unsigned long` `uint32_t` | 32비트 부호 있음 / 없음 |
| `byte` `uint8_t` `unsigned char` / `int8_t` | 8비트 부호 없음 / 있음 |
| `char` | 8비트 부호 있음, CharValue |
| `bool` `boolean` | 0 또는 1 |
| `float` `double` | FloatValue |

- `Serial.print`: FloatValue는 소수 2자리, 두 번째 인자가 있으면 그 자릿수다. CharValue는 글자로 출력한다. `HEX`, `BIN`, `OCT`, `DEC`는 정수에만 적용한다.
- `map`은 정수 계산이다. `abs`, `min`, `max`, `constrain`은 입력의 종류를 유지한다. `sqrt`, `pow`, `sin`, `cos`, `tan`, `atan2`, `log`, `exp`는 FloatValue, `round`, `floor`, `ceil`은 정수를 반환한다.

**전처리.** `#define NAME …`은 `const` 선언이 아니라 토큰 치환으로 바꾼다. 재귀 치환은 막는다. 인자가 있는 매크로는 `#define`을 포함한 문구의 SketchError다. `#ifdef`, `#ifndef`, `#else`, `#endif`를 처리하고 `#if`는 SketchError다. 줄 번호는 유지한다.

**문법.** 배열(1차원과 2차원, 크기 생략, 부분 초기화, 함수 인자는 참조 전달), `char[]`, `const char*`, `char*` 배열, `switch`(다음 case로 이어짐, 안쪽 `continue`는 바깥 루프로), `do while`, `& | ^ ~ << >>`와 그 복합 대입, `static` 지역 변수, `volatile`, 정수 타입 별칭, `u`, `l`, `ul`, `f` 접미사, `0b101`, `B101`, `(int)x`, `int(x)`, `enum`, 함수 선언, for 절의 쉼표, `sizeof`, `F()`. C++ 연산자 우선순위를 따른다. 대입 대상은 `Identifier`와 `Index` 두 가지다.

**String.** `length`, `charAt`, `[]`, `indexOf`, `substring`, `toInt`, `toFloat`, `trim`, `toLowerCase`, `toUpperCase`, `equals`, `startsWith`, `endsWith`, `replace`, `String(값[, 자릿수 또는 진법])`. `trim`과 대소문자 변환은 변수 자체를 바꾼다.

**내장 함수.** `bitRead`, `bitSet`, `bitClear`, `bitWrite`, `lowByte`, `highByte`, `isDigit`, `isAlpha`, `digitalPinToInterrupt`.

**검사.** `compileSketch()` 끝에서 AST를 한 번 훑어 SketchError를 낸다: 선언하지 않은 이름과 함수, 같은 범위의 중복 선언, `const` 재대입, 사용자 함수의 인자 개수. 문구는 `Unknown name "x".`, `Unknown function "x()".` 형식을 유지한다.

`struct`, `class`, 일반 포인터, 참조 매개변수, 템플릿은 지원하지 않는다. 줄 번호가 있는 명확한 SketchError를 낸다.

## 2단계: 시간, 핀, 시리얼 입력 (`sketch.js`, `board.js`, `board-render.js`, `board-view.js`)

**가상 시계.** 지금은 한 프레임 동안 `currentNow`가 멈춰 있다. 머신이 `clock`(ms, 소수 가능)을 갖고 `advance(now)`는 `clock`이 `now`에 닿을 때까지 실행한다.

- `delay(ms)`: `wake = clock + ms`. `wake <= now`면 `clock = wake`로 두고 같은 호출에서 계속 실행한다. 아니면 `waitUntil = wake`로 멈추고, 다음 `advance`는 `clock = wake`에서 시작한다. `now`에서 시작하면 오차가 쌓인다.
- `delayMicroseconds(us)`와 `pulseIn()`의 대기도 같은 경로를 쓴다. `millis()`와 `micros()`는 `clock`을 읽는다.
- 반복문 한 바퀴나 `loop()` 한 번이 끝났을 때 그동안 `clock`이 그대로면 0.05ms를 더한다. 그래서 `delay()`만 쓰는 스케치의 시각은 정확히 유지되고, 빈 반복문도 시간이 흐른다.
- 문장과 함수 호출을 세어 한 번의 `advance`에서 8,000을 넘으면 양보한다. 이때 `clock = now`로 맞춰 밀린 시간이 쌓이지 않게 한다. "without delay()" 에러와 40회 제한은 없앤다.
- `start(now)`도 같은 함수로 실행하고 `waitUntil`의 의미를 유지한다.

**인터럽트.** `attachInterrupt(digitalPinToInterrupt(pin), fn, RISING|FALLING|CHANGE)`와 `detachInterrupt`. D2와 D3만 허용한다. 머신에 `poll(now)`를 추가해 등록된 핀의 이전 값과 비교하고, 바뀌었으면 `delay()` 중이라도 핸들러를 끝까지 실행한다. 핸들러 안의 `delay()`는 런타임 에러다. `board-view.js`의 `tick()`은 `ready()` 전에 매 프레임 `poll()`을 부른다.

**핀.** 디지털 D2–D13, PWM 3, 5, 6, 9, 10, 11, 아날로그 A0–A5(14–19). `analogRead(0..5)`는 A0–A5로 바꾼다. D13은 내장 LED와 외부 부품이 함께 쓴다. D0과 D1은 시리얼용이라 계속 `bad-pin`이다. 캔버스 핀은 5V와 GND를 포함해 20개이므로 `PIN_STEP`을 약 17.2로 줄인다. 핀 모니터의 고정 목록도 `DIGITAL_PINS`와 `ANALOG_PINS`에서 만든다.

**버튼 배선.** 부품에 `wiring: 'gnd' | '5v'`를 추가한다. `gnd`는 지금과 같다. `5v`는 풀다운 저항이 있는 배선으로, `INPUT`과 `INPUT_PULLUP` 모두 누르면 1, 떼면 0이고 경고가 없다. 새 버튼과 1.0.0 데이터의 기본값은 `gnd`다. 읽기 규칙은 `board.js`의 함수 하나로 모으고 `digitalRead`, `digitalValueText`, 인터럽트가 함께 쓴다. 인스펙터에 배선 선택 칩을 추가한다.

**시리얼 입력.** `runtime.serialInput`(최대 1,000자)과 `pushSerialInput(runtime, text)`를 `board.js`에서 내보낸다. `available`, `read`(없으면 -1), `peek`, `readString`, `readStringUntil`, `parseInt`, `parseFloat`, `setTimeout`, `write`를 지원한다. 이미 들어온 글자만 쓰고 기다리지 않는다. 로그 아래에 입력 칸과 보내기 버튼을 둔다. Enter로도 보내고 끝에 `\n`을 붙인다. 정지 상태에서는 비활성화한다.

`Servo.read`, `writeMicroseconds`(544–2400을 0–180도로), `attached`, `attach(pin, min, max)`도 추가한다.

## 3단계: 모듈 4종과 슬롯 8개

부품의 핀 정의를 `partPins`, `freePins`, `sanitizeBoard`, `drawWires`, `pinOptionsFor`가 함께 쓰는 단자 표 하나로 모은다. `rgb` 특수 처리를 늘리지 않는다.

| type | 데이터 | 스케치 API |
| --- | --- | --- |
| `sonar` | `pins: { trig, echo }`, `distance` 2–400cm | `pulseIn(echo, HIGH)` = `Math.round(distance * 2 / 0.0343)`µs. 직전에 trig가 HIGH→LOW로 바뀐 경우만, 아니면 0. 대기 시간만큼 시계가 흐른다 |
| `dht` | `pin`, `celsius` -40–80, `humidity` 0–100 | `DHT name(pin, DHT11 또는 DHT22)`, `begin`, `readTemperature([true면 화씨])`, `readHumidity`, `isnan()`. 연결된 센서가 없으면 NaN |
| `pixels` | `pin`, LED 8개 고정 | `Adafruit_NeoPixel name(8, pin, …)`, `begin`, `setPixelColor(i, color)`와 `(i, r, g, b)`, `Color`, `setBrightness`, `clear`, `fill`, `numPixels`, `show`. `show()` 때만 화면에 반영한다 |
| `lcd` | `pins: { sda: 18, scl: 19 }` 고정 | `LiquidCrystal_I2C name(0x27, 16, 2)`, `init`, `begin`, `backlight`, `noBacklight`, `clear`, `home`, `setCursor`, `print`, `write`. `Wire.begin()`은 받아들이고 아무것도 하지 않는다 |

- readings: `sonar { distance }`, `dht { celsius, humidity }`, `pixels { colors: ['#rrggbb' × 8] }`, `lcd { lines: [16자, 16자], backlight }`.
- 주소가 다르거나 부품이 없는 핀을 쓰면 구조화된 경고를 en과 ko로 보여 준다. 병렬 `LiquidCrystal`은 `LiquidCrystal_I2C`를 쓰라는 SketchError다.
- 입력 부품은 캔버스 드래그와 인스펙터 슬라이더로 조절한다. DHT의 드래그는 온도만 바꾸고 습도는 슬라이더로 바꾼다.
- `BOARD_MAX_PARTS`를 8로 올린다. 4번째 줄만큼 `BOARD_VIEW_H`를 430에서 516으로, `app.css`의 `aspect-ratio`를 `360 / 516`으로 함께 바꾼다. "six parts" 문구도 고친다. LCD는 카드 안에 16×2 글자가 모두 읽혀야 한다.
- 예제 4개를 추가한다: `distance`(초음파와 부저), `weather`(DHT와 LCD), `rainbow`(NeoPixel, 배열과 `for`), `serial-led`(시리얼 `1`과 `0`으로 LED 제어). 외부 예제를 복사하지 않고 새로 쓴다.

## 4단계: 작업 흐름과 출시 준비

- **스케치 보관함.** 새 키 `boardSketches`에 `{ id: 'my-1', name, code, parts }`를 최대 20개 저장한다. 처음 열 때 비어 있고 `boardCustom`이 있으면 한 번 옮긴다. 두 번 실행해도 중복되지 않아야 하고 `boardCustom`은 지우지 않는다. 고친 예제에서 다른 곳으로 가면 덮어쓰지 않고 새 항목을 만든다. 20개가 차면 이동하지 않고 하나를 지우라고 안내한다. 이름 변경, 복제, 삭제를 지원하고 삭제는 되돌리기를 제공한다. 네이티브 `confirm`과 `prompt`는 쓰지 않는다. `openStore`의 `keys`와 개인정보 설명도 갱신한다.
- **시리얼 플로터.** 시리얼 카드에서 모니터와 플로터를 전환한다. 한 줄의 숫자를 쉼표, 공백, 탭으로 나누고 `이름:값`을 지원한다. 최근 200줄, 최대 4개 선이다. 파싱은 DOM 없는 모듈로 분리해 테스트한다. 선은 색만이 아니라 범례와 최신 값으로도 구분하고 라이트와 다크에서 읽혀야 한다.
- **에러 위치.** 에러 상자에 "해당 줄로 이동" 버튼을 추가해 편집기에서 그 줄을 선택하고 보이게 스크롤한다.
- **스케치 복사.** kit의 `copyText()`로 코드를 복사한다.
- **문서와 버전.** `DESIGN.md`, 앱 안의 설명, `miniapp.json`의 설명, 태그, 개인정보를 실제 동작과 맞춘다. `version`은 `1.1.0`, `releaseNotes`는 en과 ko로 쓰고 `status`는 `published` 그대로 둔다. `screenshots.js`에 새 모듈 화면을 추가하고 다시 찍는다.

## 동작이 바뀌어 고쳐야 하는 기존 테스트

`test/apps/circuit-bench-board.test.ts`에서 아래만 수정한다. 다른 기존 테스트가 깨지면 회귀다.

- 1단계: 배열과 `switch`가 지원되지 않는다는 검사, `NOPE`의 에러 클래스(SketchRuntimeError → SketchError), RGB 믹서의 기대값(`#cb5926`, `RGB 203, 89, 38`. 정수 `map` 결과).
- 2단계: 핀 목록과 PWM 부족 검사, 새 버튼의 `wiring`, step guard 검사, `millis()` 검사(`'101\n'` → `'100\n'`).
- 3단계: 슬롯 개수 검사.

## 이번 범위에서 제외

- **AVR 에뮬레이션.** C++ 컴파일 서버가 필요해 완전 오프라인 조건과 맞지 않는다. 임의의 외부 라이브러리는 계속 돌아가지 않는다.
- 브레드보드 자유 배선, 7세그먼트 멀티플렉싱, 키패드, 스텝 디버거, EEPROM, SPI, 한국어 컴파일 에러.
- 알려진 차이: 식의 중간값은 넘치지 않는다. 실제 Uno에서 넘치는 `60 * 1000`이 여기서는 60000이다. 긴 계산 루프의 속도도 실제 칩과 다르다. 앱 안의 설명에 적는다.

## 완료 확인

- `npx jest`, `npm run test:browser`, `npm run miniapps -- build circuit-bench`(1 MiB 이하), `npm run miniapps -- verify`, `git diff --check` 통과.
- `npm run miniapps -- screenshots circuit-bench` 뒤 라이트와 다크를 눈으로 확인한다. 320px와 390px에서 핀 이름과 LCD 글자가 읽힌다.
- 1.0.0의 `board`와 `boardCustom`을 넣은 상태로 열어 스케치와 부품이 남아 있는지 확인한다.

발행은 오너가 서명 키로 진행한다.
