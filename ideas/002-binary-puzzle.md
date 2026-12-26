# 002 — Takuzu 이진 퍼즐 (Binary Puzzle)

> 실행자 지침: 단계를 순서대로 진행하고, 각 단계의 확인 명령이 통과한 뒤에만 다음으로 넘어간다.
> 중단 조건이 생기면 멈추고 보고한다. 즉흥적으로 해결하지 않는다.
> 먼저 drift를 확인한다: `git diff --stat 0994478..HEAD -- apps/sudoku/ template/ kit/kit.js kit/store.js tools/scaffold.js`
> 이 파일들이 계획 이후에 바뀌었으면 멈추고 drift를 보고한다.

- **상태**: SELECTED · **판정**: Advance · **점수**: 8/10 · **렌즈**: inside-out(스도쿠의 생성기 구조) + outside-in(transcript: 12/8 게임 조사 추천 2위)
- **공수**: S–M · **계획 시점**: `0994478`, 2026-12-25 · **의존**: 없음

## 왜 하는가

12/8 오픈소스 게임 조사에서 추천 2위가 Takuzu(`florisluiten/0hh1`, MIT)였다. 조사 메모는 "아주 좋은 퍼즐 게임입니다. 다만 '0h h1'은 Q42의 브랜드라서 이름과 디자인은 바꿔야 합니다"였다. 이 퍼즐은 아직 만들지 않았다.

규칙:
- 각 칸을 두 색(0/1) 중 하나로 채운다.
- 같은 색이 가로나 세로로 셋 연속되면 안 된다.
- 각 행과 열에 두 색이 같은 수만큼 들어간다.
- 같은 행이 두 개 있거나 같은 열이 두 개 있으면 안 된다.

"좋은 결과"의 기준:
- 6×6, 8×8, 10×10 퍼즐이 항상 **유일해**로 생성된다.
- 탭 한 번으로 색을 바꾸고, 규칙 위반은 즉시 보인다.
- 되돌리기와 힌트가 있다.
- 진행 상황과 최고 기록이 남는다.

**브랜드 회피**: 0hh1의 코드, 이름, 색, 레이아웃을 쓰지 않는다. 엔진과 UI는 이 저장소 스도쿠의 구조로 새로 작성한다. 이름은 일반명인 "Binary Puzzle"과 "이진 퍼즐"을 쓰고, 검색 태그에는 `takuzu`만 넣는다(`0h h1`은 넣지 않는다). 계약의 금지 항목인 "anything that imitates another brand"(CONTRIBUTING.md:17-19)에 해당하지 않게 하기 위해서다.

## 현재 상태

### 그대로 따라 할 모범 앱: `apps/sudoku/`

`apps/sudoku/src/sudoku.js:1-5`: 크기, 난이도, 공개 상수:

```js
export const SIZE = 9;
export const DIGITS = Array.from({ length: SIZE }, (_, index) => index + 1);
export const CELLS = Array.from({ length: SIZE * SIZE }, (_, index) => index);
export const CLUES = { easy: 43, medium: 35, hard: 27 };
export const LEVELS = Object.keys(CLUES);
```

`apps/sudoku/src/sudoku.js:96-115`: 유일해를 유지하며 칸을 지우는 생성기. **이 알고리즘을 그대로 옮긴다**:

```js
export function newGame(difficulty = 'easy', random = Math.random) {
  const target = CLUES[difficulty];
  let best;
  // Retry from a different layout if the uniqueness check prevents reaching the target.
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const { solution } = solve(CELLS.map(() => 0), 1, random);
    const givens = [...solution];
    let clues = givens.length;
    for (const cell of shuffled(CELLS, random)) {
      givens[cell] = 0;
      if (countSolutions(givens) === 1) clues -= 1;
      else givens[cell] = solution[cell];
      if (clues === target) break;
    }
    if (!best || clues < best.clues) best = { givens, solution, clues };
    if (clues === target) break;
  }
  const { givens, solution } = best;
  return { difficulty, givens, solution, values: [...givens], notes: CELLS.map(() => 0), history: [], hints: 0, elapsedMs: 0 };
}
```

`apps/sudoku/src/sudoku.js:18-25`: Fisher–Yates `shuffled(items, random)`. 같은 함수를 새 모듈에 복사한다.

`apps/sudoku/src/sudoku.js:27-91`의 `solve(puzzle, limit, random)`는 해의 개수를 `limit`에서 멈춰 센다. `countSolutions = (puzzle) => solve(puzzle, 2).count`(`:94`). 새 엔진도 같은 시그니처로 만든다.

`apps/sudoku/src/app.js:13-16`: store 사용법(실패해도 앱이 뜬다):

```js
const KEY = 'sudoku-session';
const store = await openStore({ keys: [KEY], appId: 'com.sobabear.sudoku' }).catch(() => null);
const loaded = await store?.get(KEY).then((value) => ({ value }), () => null);
let game = cleanGame(loaded?.value?.game) ?? newGame();
```

`apps/sudoku/src/app.js:82`: 첫 렌더 뒤 `host.ready();`.

`test/apps/sudoku.test.ts:6-22`: 시드 고정 난수와 유일해 테스트 패턴:

```ts
function seededRandom(seed: number) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 2 ** 32;
  };
}

describe('Sudoku puzzles', () => {
  test.each(LEVELS)('%s puzzles target the difficulty clue count and have one solution', (level) => {
    for (const seed of [17, 42, 91]) {
      const game = newGame(level, seededRandom(seed));
      expect(game.givens.filter(Boolean)).toHaveLength(CLUES[level]);
      expect(countSolutions(game.givens)).toBe(1);
      ...
```

### 스캐폴드

`tools/scaffold.js:13`의 기본 id 규칙에 따라 `binary-puzzle`은 `com.sobabear.binarypuzzle`이 된다.

## 명령

| 목적 | 명령 | 기대 결과 |
|---|---|---|
| 스캐폴드 | `npm run miniapps -- new binary-puzzle --name "Binary Puzzle"` | `Created apps/binary-puzzle (com.sobabear.binarypuzzle, status "draft").` |
| 로직 테스트 | `npx jest test/apps/binary-puzzle.test.ts` | 모두 통과 |
| 전체 테스트 | `npx jest` | 모두 통과 |
| 공용 브라우저 | `npm run test:browser` | 모두 통과 |
| 패키지 | `npm run miniapps -- build binary-puzzle` | 오류 없음(목표 60 KB 이하) |
| 스크린샷 | `npm run miniapps -- screenshots binary-puzzle` | webp 생성 |

## 범위

- **포함**: `apps/binary-puzzle/**`, `test/apps/binary-puzzle.test.ts`.
- **제외**: `kit/`, `contract/`, `tools/`, `worker/`, `.github/`, `apps/sudoku/`(재사용은 **복사**로 하고, 스도쿠는 고치지 않는다), `releases.json`, `public/mini-apps/`.
- 하지 않을 것: 0hh1의 코드·자산 복사, "사람이 논리만으로 풀 수 있음" 보장(유일해만 보장한다), 일일 퍼즐 서버, publish.

## 단계

1. **스캐폴드.** `npm run miniapps -- new binary-puzzle --name "Binary Puzzle"`를 실행한다.
   **확인**: `node -e "console.log(require('./apps/binary-puzzle/miniapp.json').id)"` → `com.sobabear.binarypuzzle`

2. **엔진 `apps/binary-puzzle/src/binary.js` (DOM 없음).**
   - `SIZES = { easy: 6, medium: 8, hard: 10 }`, `LEVELS = Object.keys(SIZES)`.
   - 셀 값: `0` 빈칸, `1` 색 A, `2` 색 B. 보드는 길이 n*n의 배열이다.
   - `violations(values, n)`은 위반한 셀 인덱스의 Set을 반환한다. 위반은 세 가지다.
     - 셋 연속.
     - 행이나 열이 다 찼는데 개수가 맞지 않음. 다 차기 전이라도 한 색이 n/2를 넘으면 위반이다.
     - 다 찬 두 행(또는 두 열)이 같음.
   - `solve(puzzle, n, limit, random)`: 백트래킹. 빈칸을 행 우선으로 채우되 두 값 모두 `violations`가 없는 경우만 진행한다. 해의 개수가 `limit`에 닿으면 멈춘다. `random`이 있으면 값 순서를 섞는다.
   - `countSolutions = (puzzle, n) => solve(puzzle, n, 2).count`
   - `newGame(level, random)`: 위에 인용한 스도쿠 `newGame`과 같은 루프를 쓴다. 빈 보드를 `solve(…, 1, random)`로 채우고, 섞은 순서로 칸을 지우되 `countSolutions === 1`일 때만 지운 상태를 유지한다. 목표 힌트 비율은 easy 50%, medium 40%, hard 35%다. 반환값은 `{ level, n, givens, solution, values, history: [], hints: 0, elapsedMs: 0 }`이다.
   - `play(game, cell)`: 빈칸 → A → B → 빈칸 순환. 주어진 칸은 바꿀 수 없다. history는 최대 100개다.
   - `undo(game)`, `hintCell(game, selected)`: 틀렸거나 빈 칸 하나를 정답으로 채운다.
   - `isSolved(game)`, `cleanGame(raw)`: 잘못된 저장값이면 `null`.
   - `cleanBestTimes(raw)`: 레벨별 최고 기록(ms).
   **확인**: `node --input-type=module -e "import('./apps/binary-puzzle/src/binary.js').then(m=>{const g=m.newGame('easy');console.log(g.n, m.countSolutions(g.givens,g.n))})"` → `6 1`

3. **로직 테스트 `test/apps/binary-puzzle.test.ts`.** 아래 테스트 계획을 전부 작성한다.
   **확인**: `npx jest test/apps/binary-puzzle.test.ts` → 통과.

4. **UI `app.js`, `app.css`, `strings.js`.**
   - 헤더, 상태 줄(레벨, 시간, 최고 기록), 보드, 동작 줄(되돌리기, 힌트, 새 퍼즐), 접이식 규칙 설명.
   - 보드: n*n개의 `<button>`. 탭하면 `play`를 호출한다. 주어진 칸은 다른 모양이고 `aria-disabled`다. 위반한 칸은 테두리와 무늬로 표시한다(색만으로 구분하지 않는다).
   - 두 색은 색각 이상에서도 구분되게 한다. 예를 들어 채운 원과 빈 원처럼 **모양도 함께** 다르게 한다. 라이트와 다크 모두 대비를 확보한다.
   - `aria-label` 예: `"Row 2, column 5, blue"`.
   - 풀이를 끝내면 결과 카드를 보여 주고, 최고 기록을 갱신하고, "새 퍼즐" 버튼을 띄운다.
   - 첫 실행 안내: 상태 줄에 "탭해서 색을 바꾸세요. 같은 색 셋이 이어지면 안 돼요." 한 줄을 띄운다(b5e535f의 첫 수 안내 패턴).
   - store: 스도쿠처럼 키 하나 `'binary-session'`에 `{ game, bestTimes }`를 저장한다. `openStore({ keys: ['binary-session'] }).catch(() => null)`.
   - 시간은 화면이 보일 때만 센다(스도쿠의 `activeSince` 패턴, `apps/sudoku/src/app.js:20`).
   - 마지막에 `host.ready()`를 호출한다. `strings.js`는 `en`과 `ko` 모두 모든 키를 갖춘다.
   - 버튼의 터치 영역은 44px 이상이다(10×10 보드는 390px 폭에서 칸 약 34px이므로 보드 패딩을 최소화한다).
   **확인**: `npm run miniapps -- preview binary-puzzle`에서 easy를 한 판 끝까지 푼다. 콘솔 오류가 0이어야 한다.

5. **매니페스트.**
   - `category: "games"`, `offline: "full"`, `runtime: 1`, `network: []`, `permissions: []`, `ageRating: "4+"`, `privacy.collectsData: false`, `status: "draft"`.
   - name: en `"Binary Puzzle"`, ko `"이진 퍼즐"`.
   - subtitle: en `"Fill the grid with two colors, no three in a row"`, ko `"두 색으로 채우는 논리 퍼즐"`.
   - tags: `"logic puzzle", "binary puzzle", "takuzu", "puzzle", "brain game", "논리 퍼즐", "이진 퍼즐", "퍼즐", "두뇌 게임"`.
   **확인**: `npm run miniapps -- build binary-puzzle` → 오류 없음.

6. **스크린샷.** `apps/binary-puzzle/screenshots.js`를 `apps/sudoku/screenshots.js`의 패턴대로 작성해 진행 중인 장면과 완료 장면을 찍는다.
   **확인**: `npm run miniapps -- screenshots binary-puzzle` → webp 생성. 라이트와 다크를 직접 본다.

7. **전체 확인.** `npx jest && npm run test:browser && npm run miniapps -- build binary-puzzle` → 통과.

## 테스트 계획

- `test.each(LEVELS)`: 시드 17, 42, 91마다 `countSolutions(givens, n) === 1`이다. `givens`의 모든 값이 `solution`과 일치한다. `solution`에는 `violations`가 없다.
- `solution`의 모든 행과 열에서 두 색의 개수가 n/2씩이다. 같은 행이나 같은 열이 없다. 셋 연속이 없다.
- `violations`:
  - `[1,1,1,…]` 행은 앞의 세 칸을 반환한다.
  - 다 찬 두 행이 같으면 두 행의 모든 칸을 반환한다.
  - n/2를 넘는 색은 위반이다.
- 빈 보드는 `countSolutions >= 2`이고, 모순된 보드는 0이다.
- `play`: 주어진 칸은 바뀌지 않는다. 빈칸 → A → B → 빈칸 순환이 맞다. `undo`로 이전 값이 돌아온다. history 길이는 100을 넘지 않는다.
- `hintCell`은 정답 값을 넣고 `hints`를 1 늘린다.
- `cleanGame`: 크기가 맞지 않거나, 값이 범위 밖이거나, `givens`와 `values`가 충돌하면 `null`이다.
- 성능: hard(10×10) `newGame`이 시드 3개에서 각각 1초 이내다.

## 완료 기준

- [ ] `npx jest` 통과
- [ ] `npm run test:browser` 통과
- [ ] `npm run miniapps -- build binary-puzzle` 오류 없음, ZIP 크기 보고
- [ ] 라이트·다크 스크린샷을 직접 확인. 두 색이 모양으로도 구분됨
- [ ] `git status --short`에 `apps/binary-puzzle/`와 `test/apps/binary-puzzle.test.ts`만 있음
- [ ] `status: "draft"`

## 중단 조건

- drift 확인에서 스도쿠, kit, 템플릿이 바뀌었다.
- hard 생성이 1초를 넘고, 목표 비율을 35%에서 40%로 올려도 해결되지 않는다.
- 같은 단계의 확인이 두 번 실패했다.
- 범위 밖 파일을 고쳐야 한다.
- **메인테이너 확인 필요**: Snapnote 게임 허브에 같은 퍼즐이 있으면 중단한다.

## 유지보수 메모

- 유일해만 보장하므로, 사람이 추론만으로는 막히는 퍼즐이 나올 수 있다. 사용자 반응이 나쁘면 "논리 풀이기로 풀리는지" 검사를 `newGame` 루프에 더한다.
- 의도적으로 뺀 것: 12×12, 일일 퍼즐, 실수 횟수 제한.
- 엔진은 스도쿠와 같은 형태라, 나중에 퍼즐 공통 모듈을 kit로 올릴 근거가 된다(별도 PR).

## 시작 프롬프트

> 다른 세션이나 에이전트에 그대로 붙여 넣어 시작한다.

```text
Read /Users/sobabear/orca/Open-Mini-Apps/ideas/002-binary-puzzle.md in full before doing anything. It is a
self-contained implementation plan: follow the executor instructions at
the top, run the drift check first, execute the steps in order verifying
each, and stop at any STOP condition. Scope: a new draft mini-app at
apps/binary-puzzle/ plus test/apps/binary-puzzle.test.ts. Work on a
branch; when done, report against the Done criteria checklist. Do not run publish.
```
