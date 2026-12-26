# 005 — 메트로놈 (Metronome) 구현 계획

> 실행자용 계획서다. 맥락 없이 이 문서만 읽고 만들 수 있게 썼다. 단계를 순서대로 진행하고, 각 단계의 확인 명령이 통과한 뒤에만 다음으로 넘어간다.
> 근거: 2026-12-25 경쟁사 조사(추천 6위). 툴박스 앱들은 기본 도구를 구독·광고 뒤에 두고, 카탈로그에는 음악 도구가 없다. Web Audio 코드는 이미 3개 앱에 있다.
> 계획 시점: `origin/main` `9fc736d`, 2026-12-25.
> drift 확인: `git diff --stat 9fc736d..origin/main -- template/ kit/kit.js kit/store.js tools/lib/contract.js docs/native-host-ui-bridge.md` 결과가 비어 있지 않으면 멈추고 보고한다.

**목표:** 악기 연습용 오프라인 메트로놈. 30–300 BPM, 탭 템포, 박마다 강세·무음, 박 쪼개기(1–4), 재생 중 화면 켜 두기.

**구조:** 박자 계산은 DOM 없는 `metronome.js`(Jest로 검증). 소리는 `audio.js`(Web Audio 합성음, 파일 없음). 재생 루프는 `engine.js`: 25 ms 타이머가 0.1 s 앞까지 클릭을 `AudioContext` 시계로 예약한다("two clocks" 방식). 화면은 `app.js`.

**기술:** 순수 ES 모듈, kit(`h`, `render`, `segments`, `header`, `createI18n`, `host`, `toast`), `openStore`, Web Audio, Runtime 3 `screen.keepAwake`.

## 만드는 것

- 큰 BPM 숫자, −/+ 버튼(±1), 슬라이더(30–300), 탭 템포 버튼
- 시작/정지 버튼
- 박 점 한 줄: 박 수만큼(1–12) 점이 있다. 점을 탭하면 강세 → 보통 → 무음 순으로 바뀐다. 재생 중에는 지금 박이 표시된다.
- 마디당 박 수(−/+, 1–12)와 박당 클릭 수(`segments`: 1, 2, 3, 4)
- 마지막 설정은 기기에 저장되고, 다시 열면 그대로 나온다.

**만들지 않는 것:** 프리셋·셋리스트, 템포 트레이너(점점 빨라지기), 소리 종류 선택, 앱 안 볼륨, 진동, 이탈리아어 템포 이름, 백그라운드 재생, 튜너(마이크).

## Global Constraints

- 바뀌는 파일은 `apps/metronome/**`와 `test/apps/metronome.test.ts`뿐이다. `kit/`, `contract/`, `tools/`, `worker/`, `.github/`, `test/browser.test.ts`, `test/ecosystem-apps.browser.test.ts`는 건드리지 않는다.
- inline `<script>`·`on…=` 속성, `eval`, `new Function`, iframe, 원격 리소스, `/`로 시작하는 경로를 쓰지 않는다.
- 사용자에게 보이는 모든 문구는 `strings.js`의 en/ko에 둔다. 영어는 US 철자를 쓴다.
- 첫 렌더 뒤에 `host.ready()`를 부른다.
- `status: "draft"`를 유지한다. `publish`, `catalog`, `revoke`, `keygen`은 실행하지 않는다. push하지 않는다. `releases.json`과 `public/mini-apps/`는 건드리지 않는다.
- 외부 라이브러리와 오디오 파일을 추가하지 않는다.

## Review Focus

테스트가 직접 잡지 못하지만 실제 사용자가 가장 먼저 겪을 문제다. 각 줄의 대응이 어느 Task에 있는지 표시했다.
1. **iPhone 무음 스위치를 켜면 소리가 안 난다.** WKWebView의 Web Audio는 기본적으로 무음 스위치를 따른다. → Task 2에서 `navigator.audioSession.type = 'playback'`을 지원될 때만 설정하고, 도움말에 안내한다. 실기기 확인은 메인테이너가 한다.
2. **연습 중 화면이 자동 잠금되면 소리가 끊긴다.** → Task 2에서 keepAwake와 web Wake Lock을 쓴다. 앱을 나가면(`pause`, `visibilitychange`) 정지하고, 돌아오면 정지 상태(시작 버튼)로 보인다.
3. **타이머가 몇 초 멈췄다 돌아오면 밀린 클릭이 한꺼번에 터진다.** → Task 1의 `nextClicks`가 지난 클릭은 건너뛰고 박자 격자는 유지한다(테스트 12).
4. **첫 클릭이 사라지거나 늦게 난다(autoplay 정책).** → Task 2에서 `AudioContext`를 시작 버튼의 클릭 핸들러 안에서 만들고 `resume()`한 뒤 첫 클릭을 `now + 0.05`에 예약한다.
5. **12박이면 좁은 화면(320 px)에서 점이 넘친다.** → Task 2에서 줄바꿈한다(`flex-wrap`, 탭 영역 44 px 이상). Task 3 스크린샷 4에서 확인한다.

---

## Task 1: 스캐폴드와 순수 모듈 `metronome.js`

**Files:**
- Create(스캐폴드): `apps/metronome/**`
- Create: `apps/metronome/src/metronome.js`
- Test: `test/apps/metronome.test.ts`

**Interfaces (Produces):**
```js
export const BPM_MIN = 30, BPM_MAX = 300, BEATS_MIN = 1, BEATS_MAX = 12;
export const SUBDIVISIONS = [1, 2, 3, 4];
export const LEVELS = ['accent', 'normal', 'mute'];
export const DEFAULT_SETTINGS; // { bpm: 120, beats: 4, subdivision: 1, accents: ['accent','normal','normal','normal'] }
export function clampBpm(value): number                 // 정수로 반올림하고 30–300으로 제한한다. 숫자가 아니면 120
export function cleanSettings(raw): Settings            // 저장값 검증. 항상 유효한 새 객체를 돌려준다
export function cycleLevel(level): 'accent'|'normal'|'mute' // accent→normal→mute→accent, 모르는 값이면 'normal'
export function tapTempo(taps: number[]): { bpm: number|null, taps: number[] }
export function nextClicks(settings, cursor, now, until): { clicks: Click[], cursor: Cursor }
// Cursor = { time: number /* 다음 클릭 시각(s) */, index: number /* 마디 안 클릭 번호 0..beats*subdivision-1 */ }
// Click  = { time: number, beat: number /* 0부터 */, sub: number /* 0부터 */, level: 'accent'|'normal'|'sub'|'mute' }
```

**규칙(테스트가 고정하는 값):**
- `cleanSettings`
  - `beats`: 정수 1–12, 아니면 4
  - `subdivision`: `SUBDIVISIONS`에 없으면 1
  - `bpm`: `clampBpm`
  - `accents`: raw가 배열이면 앞에서 `beats`개를 쓰고, `LEVELS`에 없는 값은 `'normal'`, 모자라면 `'normal'`로 채운다. 배열이 아니면 기본값(첫 박 `'accent'`, 나머지 `'normal'`)이다.
  - 박 수를 바꿀 때도 앱은 `cleanSettings({ ...settings, beats })`를 부른다. 기존 강세는 유지된다.
- `tapTempo(taps)`: `taps`는 ms 시각 목록이고 마지막이 방금 탭이다.
  - 인접 간격이 2000 ms를 넘는 곳이 있으면 그 앞을 모두 버린다.
  - 마지막 6개만 남긴다.
  - 2개 미만이면 `bpm: null`이다. 아니면 `clampBpm(60000 / 평균 간격)`이다.
  - 남긴 목록을 `taps`로 돌려준다.
- `nextClicks`
  - 클릭 간격은 `60 / bpm / subdivision`초다. k번째 클릭 시각은 `cursor.time + k * 간격`이다(더해 가며 누적하지 않는다).
  - `time < until`인 클릭만 만든다.
  - `time < now - 0.02`인 클릭은 돌려주지 않지만 cursor는 넘어간다(멈춤 복구, 격자 유지).
  - `index`는 `beats * subdivision`에서 0으로 돌아간다. `beat = floor(index / subdivision)`, `sub = index % subdivision`이다.
  - level: 그 박이 `'mute'`면 sub와 상관없이 `'mute'`, 아니면 `sub > 0`은 `'sub'`, `sub === 0`은 `accents[beat]`이다. 소리는 `'mute'`를 건너뛰지만 화면 표시에는 쓴다.

- [ ] **Step 1: 브랜치와 스캐폴드**
  ```bash
  git switch -c feat/metronome origin/main
  npm ci
  npm run miniapps -- new metronome --name "Metronome"
  ```
  확인: `apps/metronome/miniapp.json`의 id가 `com.sobabear.metronome`이다. 다르면 STOP.

- [ ] **Step 2: 실패하는 테스트 작성** — `test/apps/metronome.test.ts`. import 경로는 `../../apps/metronome/src/metronome.js`다(`test/apps/binary-puzzle.test.ts` 참고). 시각 비교는 `toBeCloseTo(x, 9)`를 쓴다.
  1. `clampBpm`: 29→30, 301→300, 120.6→121, `'abc'`→120, `NaN`→120
  2. `cleanSettings(null)`이 `DEFAULT_SETTINGS`와 같고, 같은 객체 참조가 아니다.
  3. `cleanSettings({ bpm: 90, beats: 3, subdivision: 5, accents: ['mute', 'x'] })` → `{ bpm: 90, beats: 3, subdivision: 1, accents: ['mute','normal','normal'] }`
  4. `cleanSettings({ beats: 0 }).beats === 4`, `cleanSettings({ beats: 13 }).beats === 4`, `cleanSettings({ beats: 2.5 }).beats === 4`
  5. 박 줄이기·늘리기: `cleanSettings({ ...DEFAULT_SETTINGS, accents: ['accent','mute','normal','normal'], beats: 2 }).accents` → `['accent','mute']`. 같은 입력을 `beats: 6`으로 하면 → `['accent','mute','normal','normal','normal','normal']`
  6. `cycleLevel`: accent→normal, normal→mute, mute→accent, `'x'`→normal
  7. `tapTempo`: `[0,500,1000,1500]` → bpm 120. `[0,500]` → 120. `[0]` → null. `[0,500,3000,3600]` → bpm 100, taps `[3000,3600]`. 탭 9개를 500 ms 간격으로 주면 taps 길이 6. `[0,100,200]` → 300(상한)
  8. `nextClicks` 기본: settings `{bpm:120, beats:4, subdivision:1, accents:['accent','normal','normal','normal']}`, cursor `{time:0,index:0}`, now 0, until 2 → 시각 `[0,0.5,1,1.5]`, level `['accent','normal','normal','normal']`, 다음 cursor `{time:2,index:0}`
  9. 쪼개기: 같은 설정에 subdivision 2, until 1 → 4개, level `['accent','sub','normal','sub']`, 간격 0.25
  10. 셋잇단: bpm 60, subdivision 3, until 1 → 시각 `[0, 1/3, 2/3]`. cursor `{time:0,index:0}`에서 until 30까지 한 번에 부른 마지막 클릭 시각이 `89/3`과 9자리까지 같다(누적 오차 없음).
  11. 무음: accents `['accent','mute','normal','normal']`, subdivision 2, until 1 → index 2·3의 level이 `'mute'`다.
  12. 멈춤 복구: bpm 120, cursor `{time:0,index:0}`, now 1.0, until 1.1 → 클릭은 시각 1.0의 박 하나(beat 2)뿐이고, 다음 cursor는 `{time:1.5,index:3}`
  13. `until <= cursor.time`이면 클릭 0개이고 cursor는 그대로다.
  14. index 감싸기: bpm 120, beats 3, subdivision 1, 기본 accents, cursor `{time:0,index:2}`, until 1 → beat `[2,0]`

- [ ] **Step 3: 실패 확인** — `npx jest test/apps/metronome.test.ts` → import 실패로 FAIL

- [ ] **Step 4: `src/metronome.js` 구현** — 위 Interfaces와 규칙대로 한다. DOM과 `window`를 쓰지 않는다.

- [ ] **Step 5: 통과 확인** — `npx jest test/apps/metronome.test.ts` → PASS(14개)

- [ ] **Step 6: 커밋** — `git add apps/metronome test/apps/metronome.test.ts && git commit -m "Add Metronome timing logic as a draft"`

## Task 2: 소리, 재생 루프, 화면, 매니페스트

**Files:**
- Create: `apps/metronome/src/audio.js`, `apps/metronome/src/engine.js`
- Modify: `apps/metronome/src/app.js`, `app.css`, `strings.js`, `apps/metronome/miniapp.json`, `apps/metronome/icon.svg`

**Interfaces:**
- Consumes: Task 1의 `cleanSettings`, `clampBpm`, `cycleLevel`, `tapTempo`, `nextClicks`, 상수들
- Produces:
  - `audio.js`: `createClicker()` → `{ start(): Promise<AudioContext|null>, play(time, level): void, now(): number }`
    - `start()`는 처음 부를 때 `AudioContext`(`webkitAudioContext` 포함)를 만든다.
    - 그 전에 `navigator.audioSession`이 있으면 `type = 'playback'`으로 둔다(try/catch).
    - 이어서 `resume()`한다. 생성자가 없으면 `null`이다.
  - `engine.js`: `createEngine({ clicker, getSettings, onBeat })` → `{ start(): Promise<boolean>, stop(): void, restartBar(): void, playing: boolean }`
    - `onBeat(beat)`은 그 박의 sub 0 클릭이 실제로 울리는 순간(`clicker.now() >= click.time`)에 불린다.
    - 정지하면 `onBeat(-1)`이다.

**정해 둔 값:**
- 클릭음: sine 오실레이터, 길이 0.04 s, attack 0.002 s, 지수 감쇠. `{accent: 1760 Hz / gain 0.9, normal: 1320 Hz / 0.6, sub: 880 Hz / 0.35}`. master gain은 0.8이다. `'mute'`는 소리를 내지 않는다. 오실레이터는 끝나면 `stop`한다(`apps/merge-drop/src/audio.js`의 `tone` 참고).
- 엔진
  - `setInterval` 25 ms마다 `nextClicks(getSettings(), cursor, now, now + 0.1)`를 부르고, `'mute'`가 아닌 클릭을 `play`한다.
  - sub 0 클릭은 화면 큐에 넣는다. `requestAnimationFrame` 루프가 시각이 지난 항목을 꺼내 `onBeat`을 부른다.
  - 시작할 때 cursor는 `{ time: now + 0.05, index: 0 }`다.
  - `restartBar()`는 다음 클릭부터 index를 0으로 되돌린다(박 수나 박당 클릭을 바꿨을 때).
  - BPM과 강세는 다음 예약부터 바로 반영된다.
  - 코드 주석: `// shortcut: main-thread timer; if a host throttles it while visible, move the tick into a Worker.`
- 화면 켜 두기 `setAwake(on)`
  - `window.SnapnoteMiniApp?.capabilities?.includes('screen.keepAwake')`면 `native.screen.keepAwake({ enabled: on })`
  - 아니면 `navigator.wakeLock?.request('screen')`, 끌 때 `release()`
  - 실패는 무시한다. 시작할 때 켜고, 정지할 때 끈다.
- 정지 조건: 정지 버튼, `document.visibilitychange`에서 hidden, `native?.on?.('pause', …)`. `stop()`은 여러 번 불려도 안전해야 한다.
- 소리를 못 내면(`start()`가 `null`) `toast(t('noAudio'))`를 띄우고 재생 상태로 바꾸지 않는다.
- 저장: `openStore({ schema: 1, keys: ['settings'] })`. 읽을 때 `cleanSettings`를 거친다. 버튼·점·segments를 누를 때마다 저장한다. 슬라이더는 `change` 이벤트에서만 저장하고, `input` 이벤트에서는 화면과 엔진만 갱신한다.

**화면 순서(위→아래):**
1. `header(t('title'), t('subtitle'))`
2. 템포 카드
   - BPM 숫자(약 72 px, `font-variant-numeric: tabular-nums`, `aria-live="polite"`) + "BPM"
   - `[−] [슬라이더] [+]` 한 줄
   - 탭 템포 버튼과 그 아래 힌트
   - 탭 목록은 메모리에만 두고 `tapTempo`로 갱신한다. bpm이 null이면 바꾸지 않는다.
3. 시작/정지 버튼: 넓은 primary 버튼, `aria-pressed`
4. 박 카드
   - 점 버튼들: `flex-wrap`, 최소 44×44 px. `aria-label` = `t('beatLabel', { n, level })`
   - 강세는 크고 채운 점, 보통은 채운 작은 점, 무음은 테두리만 있는 점으로 보인다. 색 말고 모양으로도 구분된다.
   - 지금 박은 링으로 표시한다. **live region에 넣지 않는다.**
   - `prefers-reduced-motion`이면 크기 애니메이션 없이 링만 보인다.
5. 박자 카드
   - 마디당 박 수: `[−] n [+]`(1–12)
   - 박당 클릭: `segments`(라벨 `1 2 3 4`, 각 버튼 `aria-label`은 음표 이름)
6. `details` "사용 방법": 아래 `howTo1`–`howTo4`

**문구(`strings.js`):**

| key | en | ko |
|---|---|---|
| title | Metronome | 메트로놈 |
| subtitle | Steady clicks for practice | 연습할 때 쓰는 박자기 |
| slower / faster | Slower / Faster | 느리게 / 빠르게 |
| tempo | Tempo | 템포 |
| start / stop | Start / Stop | 시작 / 정지 |
| tap | Tap tempo | 탭 템포 |
| tapHint | Tap along with the music | 음악에 맞춰 여러 번 누르세요 |
| beats | Beats | 박 |
| beatLabel | Beat {n}: {level} | {n}박: {level} |
| levelAccent / levelNormal / levelMute | accent / normal / muted | 강세 / 보통 / 무음 |
| beatsPerBar | Beats per bar | 마디당 박 수 |
| fewerBeats / moreBeats | Fewer beats / More beats | 박 줄이기 / 박 늘리기 |
| clicksPerBeat | Clicks per beat | 박당 클릭 |
| sub1–sub4 | Quarter notes / Eighth notes / Triplets / Sixteenth notes | 4분음표 / 8분음표 / 셋잇단음표 / 16분음표 |
| howTo | How to use | 사용 방법 |
| howTo1 | Tap a beat to switch between accent, normal and muted. | 박을 누르면 강세, 보통, 무음 순으로 바뀝니다. |
| howTo2 | Tap tempo uses your last few taps; pause for two seconds to start over. | 탭 템포는 마지막 몇 번의 간격으로 계산합니다. 2초 쉬면 처음부터 다시 셉니다. |
| howTo3 | No sound on iPhone? Check the silent switch and the volume. | iPhone에서 소리가 안 나면 무음 스위치와 볼륨을 확인하세요. |
| howTo4 | The screen stays on while it plays. Leaving the app stops it. | 재생 중에는 화면을 켜 둡니다. 앱을 나가면 멈춥니다. |
| noAudio | Sound isn't available on this device. | 이 기기에서는 소리를 낼 수 없습니다. |

**매니페스트(`miniapp.json`, 템플릿 값에서 바꿀 것):**
- `name` `{en: "Metronome", ko: "메트로놈"}`
- `subtitle` `{en: "Tap tempo, accents and subdivisions", ko: "탭 템포, 강세, 박 쪼개기"}`
- `description.en`: "For musicians and students practicing an instrument or singing: set a tempo from 30 to 300 BPM, tap along to find a song's tempo, accent or mute any beat, and add eighth-note, triplet or sixteenth-note clicks. Works offline with no ads or account, and keeps the screen on while it plays."
- `description.ko`: "악기나 노래를 연습하는 사람을 위한 메트로놈입니다. 30–300 BPM으로 템포를 맞추고, 탭으로 곡의 템포를 찾고, 박마다 강세나 무음을 넣고, 8분음표·셋잇단·16분음표 클릭을 더할 수 있습니다. 오프라인에서 동작하고 광고와 계정이 없으며, 재생 중에는 화면을 켜 둡니다."
- `releaseNotes` `{en: "First release.", ko: "첫 출시."}`
- `category: "utilities"`
- `tags`: `metronome`, `tempo`, `bpm`, `tap tempo`, `rhythm`, `music practice`, `메트로놈`, `박자기`, `템포`, `박자`, `악기 연습`
- `icon`: `{ symbol: "metronome.fill", tint: "#D97706" }`. `icon.svg`는 새로 그린다(사다리꼴 몸통과 진자).
- `runtime: 3`
- `hosts: ["snapnote-ios", "openminiapp-android"]`
- `minimumHostVersion: "8.14.1"`
- `hostVersions: { "snapnote-ios": "8.14.1", "openminiapp-android": "1.2.0" }`
- `permissions: ["screen.keepAwake"]`
- `offline: "full"`, `network: []`, `ageRating: "4+"`, `status: "draft"`
- `privacy`: `collectsData: false`. summary en "Your tempo and beat settings stay on this device.", ko "템포와 박 설정은 이 기기에만 저장됩니다."

- [ ] **Step 1:** 위 파일들을 작성한다.
- [ ] **Step 2: 매니페스트·규칙 확인** — `npm run miniapps -- build metronome` → 에러 없음. runtime 3 관련 오류가 나면 메시지를 그대로 들고 STOP.
- [ ] **Step 3: 손으로 확인** — `npm run miniapps -- preview metronome`(http://localhost:4300)를 Chrome으로 열고 다음을 확인한다:
  - 시작하면 첫 클릭이 바로 난다.
  - 120 BPM에서 박 점이 1→4로 돈다.
  - 무음 박은 점은 움직이지만 소리가 없다.
  - 박 수를 바꾸면 다음 클릭부터 1박에서 시작한다.
  - 탭 4번(약 0.5 s 간격) → 약 120
  - 탭을 바꾸면 정지된다.
  - 새로고침하면 설정이 남아 있다.
  - 콘솔 에러가 없다.
- [ ] **Step 4: 전체 테스트** — `npx jest` → PASS
- [ ] **Step 5: 커밋** — `git add apps/metronome && git commit -m "Add Metronome player and screen"`

## Task 3: 스크린샷과 최종 확인

**Files:** Create `apps/metronome/screenshots.js`(패키지에 들어가지 않음). `apps/binary-puzzle/screenshots.js`의 IndexedDB 시드 방식을 따른다. 키는 `'settings'`이고 값은 settings 객체다. 저장 후 reload한다.

| 이름 | scheme | locale | 시드 |
|---|---|---|---|
| 1-default-light | light | en-US | 기본값(120, 4박, 1) |
| 2-waltz-dark | dark | en-US | bpm 90, beats 3, subdivision 2, accents `['accent','normal','mute']` |
| 3-korean-light | light | ko-KR | bpm 72, beats 6, subdivision 3, accents `['accent','normal','normal','accent','normal','normal']` |
| 4-twelve-dark | dark | en-US | bpm 200, beats 12, subdivision 4, 첫 박만 accent |

- [ ] **Step 1:** `screenshots.js`를 작성한다.
- [ ] **Step 2: 실행**
  ```bash
  npx jest
  npm run test:browser
  npm run miniapps -- build metronome
  npm run miniapps -- screenshots metronome
  ```
- [ ] **Step 3: 스크린샷 4장을 직접 열어 확인한다:**
  - 12박 점이 넘치지 않고 줄바꿈되는지
  - 무음 점이 모양으로 구분되는지
  - 다크 대비가 충분한지
  - 한국어가 잘리지 않는지
- [ ] **Step 4: 커밋** — `git add apps/metronome && git commit -m "Add Metronome screenshots"`

## STOP 조건 (멈추고 보고)

- drift 확인이나 Step 1의 id 확인이 실패할 때
- 위 목록 밖의 파일을 고쳐야 할 때(kit, contract, 공유 브라우저 테스트 포함)
- 같은 테스트가 세 번 고쳐도 실패할 때
- ZIP이 100 KB를 넘을 때(utilities 예산은 1 MiB, 이 앱은 수십 KB여야 정상)
- `build`가 이 문서에 없는 매니페스트 필드를 요구할 때

## 완료 기준

- Task 3 Step 2의 명령이 모두 통과한다.
- 스크린샷 4장이 라이트·다크에서 맞게 보인다.
- 바뀐 파일은 `apps/metronome/**`와 `test/apps/metronome.test.ts`뿐이다(`git diff --stat origin/main`). `status`는 `"draft"`다.

## 보고 형식

```
branch: feat/metronome
commits: <hash 제목> × n
files: git diff --stat origin/main 결과
jest: <통과/실패 수>
test:browser: <결과 요약>
build: <ZIP 크기, 경고>
screenshots: <4장 경로와 눈으로 본 결과 한 줄씩>
STOP/의문점: <없으면 "없음">
```

## 메인테이너가 발행 전에 확인할 것 (실기기)

- `npm run miniapps -- dev`로 iPhone에서 확인한다.
  - **무음 스위치를 켜도** 소리가 나는지
  - 음악 앱 재생이 끊기는지(`playback` 세션의 부작용). 끊기는 게 싫으면 `audioSession` 줄을 빼고 도움말 3번만 남긴다.
- 5분 재생 중 화면이 꺼지지 않는지(iOS, Android)
- 300 BPM × 4(초당 20클릭)에서 2분 동안 박이 밀리지 않는지
- 홈으로 나갔다 오면 정지 상태인지
- Snapnote 네이티브 도구에 메트로놈이 없는지
