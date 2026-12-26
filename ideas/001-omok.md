# 001 — 오목 (Omok)

> 실행자 지침: 단계를 순서대로 진행하고, 각 단계의 확인 명령이 통과한 뒤에만 다음으로 넘어간다.
> 중단 조건이 생기면 멈추고 보고한다. 즉흥적으로 해결하지 않는다.
> 먼저 drift를 확인한다: `git diff --stat 0994478..HEAD -- apps/chess/src/game.js apps/chess/src/app.js apps/sudoku/src/sudoku.js template/ kit/kit.js kit/store.js tools/scaffold.js`
> 이 파일들이 계획 이후에 바뀌었으면 멈추고 drift를 보고한다.

- **상태**: SELECTED · **판정**: Advance · **점수**: 8/10 · **렌즈**: inside-out(체스 앱 구조) + outside-in(transcript: 12/8 게임 조사 추천 1위)
- **공수**: M · **계획 시점**: `0994478`, 2026-12-25 · **의존**: 없음

## 왜 하는가

12/8 오픈소스 게임 조사에서 메인테이너에게 추천한 1위가 오목이었다("한국 사용자에게 1순위로 추천"). 4위까지 중 2·3·4위의 앱 일부는 만들어졌지만 오목은 만들지 않았다. 지금 게임 14개 중 컴퓨터와 1:1로 두는 보드게임은 체스뿐이다. "좋은 결과"의 기준은 다음과 같다.
- 15×15 판에서 컴퓨터(쉬움·보통·어려움)나 옆 사람과 한 판을 끝낼 수 있다.
- 렌주 규칙을 고르면 흑의 금수(3-3, 4-4, 장목)가 정확히 막힌다.
- 휴대폰의 작은 교차점도 실수 없이 둘 수 있다. 판이 좁아 칸이 약 24px이므로 **두 번 탭해 확정**한다.
- 진행 중인 판과 전적이 기기에 남는다.

원래 아이디어는 `saroro1/omoklib`(MIT)을 쓰는 것이었다. 이 계획은 대신 **순수 엔진을 직접 작성**한다. 규칙이 작고, 외부 코드를 가져오면 라이선스·가독성 검토가 따로 필요하며, 이 저장소의 다른 게임처럼 Jest로 직접 검증하기 쉽기 때문이다.

## 현재 상태

### 그대로 따라 할 모범 앱: `apps/chess/`

`apps/chess/src/game.js:1-17`의 설정 정리 패턴(그대로 옮겨 쓸 구조):

```js
/** Game records, take-backs and results. No DOM. */
import { START_FEN } from './chess.js';

export const MODES = ['computer', 'friend'];
export const SIDES = ['w', 'b', 'random'];
export const LEVEL_IDS = ['easy', 'medium', 'hard'];

export const DEFAULT_SETTINGS = { mode: 'computer', side: 'w', level: 'medium' };

export function cleanSettings(raw) {
  const s = raw && typeof raw === 'object' ? raw : {};
  return {
    mode: MODES.includes(s.mode) ? s.mode : DEFAULT_SETTINGS.mode,
    side: SIDES.includes(s.side) ? s.side : DEFAULT_SETTINGS.side,
    level: LEVEL_IDS.includes(s.level) ? s.level : DEFAULT_SETTINGS.level,
  };
}
```

`apps/chess/src/game.js:76-99`의 전적 기록 패턴:

```js
export function emptyStats() {
  const blank = () => ({ won: 0, drawn: 0, lost: 0 });
  return { easy: blank(), medium: blank(), hard: blank() };
}
...
/** Adds a finished computer game to the record once. */
export function recordGame(stats, game) {
  if (game.mode !== 'computer' || !game.result || game.counted) return { stats, game };
  const next = cleanStats(stats);
  next[game.level][outcomeFor(game.result, game.human)] += 1;
  return { stats: next, game: { ...game, counted: true } };
}
```

`apps/chess/src/app.js:1-28`의 부트스트랩(kit import, i18n, store 키 목록):

```js
import { copyText, createI18n, h, header, host, openSheet, render, segments, toast } from './kit/kit.js';
import { openStore } from './kit/store.js';
import { STRINGS } from './strings.js';
...
const t = createI18n(STRINGS);
document.documentElement.lang = t.locale;
document.title = t('title');
...
const store = await openStore({ schema: 1, keys: ['game', 'settings', 'stats'] });
```

`apps/chess/src/app.js:80-100`의 컴퓨터 차례 처리(그리기가 먼저 칠해지게 한 뒤 탐색):

```js
function computerTurn({ afterMoveDrawn = false } = {}) {
  if (!vsComputer() || over() || view.pos.turn === state.game.human) return;
  const game = state.game;
  if (!afterMoveDrawn) {
    if (state.busy) return;
    state.busy = true;
    draw();
  }
  // Let the board paint before the search blocks the thread.
  requestAnimationFrame(() =>
    setTimeout(async () => {
      // A new game started while the computer was waiting to move.
      if (state.game !== game) return;
      const level = LEVELS[state.game.level];
      const { move } = chooseMove(view.pos, { ...level, history: view.positions });
      state.busy = false;
      if (move) await play(move, { byComputer: true });
      else draw();
    }, 220),
  );
}
```

마지막 줄은 `host.ready();`이다(`apps/chess/src/app.js:673`). 첫 수 안내는 b5e535f 커밋의 패턴을 따른다. 상태 카드의 `detail`에 "첫 수" 안내를 띄우고, 영/한 문자열을 `strings.js`에 둔다.

### 스캐폴드

`tools/scaffold.js:13`: id를 주지 않으면 `com.sobabear.${slug.replace(/-/g, '')}`가 된다. 이 앱은 메인테이너 앱이므로 `com.sobabear.omok`을 쓴다. 템플릿은 `template/`(icon.svg, miniapp.json, src/app.css, app.js, index.html, strings.js)이다.

### kit 표면

`kit/kit.js`의 export: `createI18n`, `h`, `render`, `toast`, `copyText`, `openSheet`, `segments`, `header`, `host`(`host.region`은 "US", "KR" 또는 ""). `kit/store.js:146`: `openStore({ schema = 1, migrations = {}, keys = [], appId } = {})`.

## 명령

| 목적 | 명령 | 기대 결과 |
|---|---|---|
| 스캐폴드 | `npm run miniapps -- new omok --name "Omok"` | `Created apps/omok (com.sobabear.omok, status "draft").` |
| 로직 테스트 | `npx jest test/apps/omok.test.ts` | 모두 통과 |
| 전체 테스트 | `npx jest` | 모두 통과(기존 테스트 개수 + 새 테스트) |
| 브라우저 흐름 | `MINIAPPS_BROWSER=1 npx jest test/apps/omok.browser.test.ts` | 모두 통과 |
| 공용 브라우저 | `npm run test:browser` | 모두 통과 |
| 패키지 | `npm run miniapps -- build omok` | 오류 없음. ZIP이 3 MiB 이하(목표 100 KB 이하) |
| 스크린샷 | `npm run miniapps -- screenshots omok` | `apps/omok/screenshots/*.webp` 생성 |
| 미리보기 | `npm run miniapps -- preview omok` | http://localhost:4300 에서 동작 |

## 범위

- **포함**: `apps/omok/**`, `test/apps/omok.test.ts`, `test/apps/omok.browser.test.ts`(체스의 `test/apps/chess.browser.test.ts`가 선례다).
- **제외**: `kit/`, `contract/`, `tools/`, `worker/`, `.github/`, 다른 앱, `releases.json`, `public/mini-apps/`.
- 손대고 싶어지겠지만 하지 않을 것: `publish`, `catalog`, `revoke`, `keygen` 실행. 체스 코드를 kit으로 끌어올리는 일. 금수 판정의 완전한 재귀 구현(아래 shortcut 참고). 온라인 대전.

## 단계

1. **스캐폴드.** `npm run miniapps -- new omok --name "Omok"`를 실행한다.
   **확인**: `ls apps/omok/src` → `app.css app.js index.html strings.js`, `node -e "console.log(require('./apps/omok/miniapp.json').status)"` → `draft`

2. **규칙 엔진 `apps/omok/src/omok.js` (DOM 없음).** 다음을 export한다.
   - `SIZE = 15`, `idx(row, col) = row * SIZE + col`, `RULES = ['freestyle', 'renju']`, `emptyBoard()`는 길이 225의 `0`(빈칸)/`1`(흑)/`2`(백) 배열.
   - `boardFrom(moves)`: 흑부터 번갈아 둔다. moves는 칸 인덱스 배열이다.
   - `runAt(board, p, color, dir)`: `p`를 지나는 `dir` 방향(`[0,1]`, `[1,0]`, `[1,1]`, `[1,-1]`)의 연속 돌 수.
   - `makesFive(board, p, color, rule)`: `p`에 두면 승리인지 판정한다. freestyle은 연속 5 이상이다. renju에서 흑은 **정확히 5**, 백은 5 이상이다.
   - `forbiddenReason(board, p, rule)`: 흑에만, renju에서만 적용한다. `null`, `'overline'`, `'double-four'`, `'double-three'` 중 하나를 반환한다. 판정 순서는 다음과 같다.
     1. 정확히 5를 만들면 `null`(오목이 금수보다 우선).
     2. 연속 6 이상이면 `'overline'`.
     3. 네 방향마다 `p`를 포함한 ±5 칸 줄만 본다. 그 줄의 빈칸 `q`에 흑을 하나 더 두면 `p`를 포함한 정확히 5가 되는 경우, 그 방향은 "4"다.
     4. "4"가 아닌 방향에서 빈칸 `q`에 두면 `p`를 포함한 "열린 4"(정확히 5가 되는 빈칸이 두 곳)가 되면, 그 방향은 "열린 3"이다.
     5. "4"가 두 방향 이상이면 `'double-four'`, "열린 3"이 두 방향 이상이면 `'double-three'`다.
     - 코드 주석: `// shortcut: counts one four/three per direction and skips the recursive check that the completing move is itself forbidden; upgrade if a player reports a wrong forbidden mark.`
   - `legalMove(board, p, color, rule)`: 빈칸이고 금수가 아니면 true.
   - `winnerAfter(moves, rule)`: `'b'`, `'w'`, `'draw'`(225칸이 다 참) 또는 `null`.
   **확인**: `node --input-type=module -e "import('./apps/omok/src/omok.js').then(m=>console.log(m.SIZE, m.RULES))"` → `15 [ 'freestyle', 'renju' ]`

3. **컴퓨터 `apps/omok/src/ai.js` (DOM 없음).** `LEVELS = { easy: {...}, medium: {...}, hard: {...} }`와 `chooseMove(moves, { level, rule, color, random })`를 만든다.
   - 후보: 기존 돌에서 거리 2 이내의 빈칸. 판이 비어 있으면 중앙 `idx(7,7)`이다. 내 색에 대해 `legalMove`를 통과한 칸만 남긴다.
   - 우선순위:
     1. 내가 바로 이기는 칸.
     2. 상대가 바로 이기는 칸을 막는 곳.
     3. 점수가 가장 높은 칸.
   - 점수: 네 방향마다 "내 돌을 놓았을 때"의 연속 수와 열린 끝 수로 값을 매긴다(5 → 100000, 열린 4 → 10000, 닫힌 4 → 1000, 열린 3 → 1000, 닫힌 3 → 100, 열린 2 → 100, 닫힌 2 → 10). "상대가 놓았을 때"의 값에 방어 가중치를 곱해 더한다.
   - 레벨:
     - easy: 방어 가중치 0.3, 상위 5개 중 무작위.
     - medium: 방어 가중치 0.9, 최고점.
     - hard: 상위 8개 후보마다 상대의 최선 응수 점수를 빼고 최댓값을 고른다(2수 읽기).
   - `random` 인자를 받아 테스트에서 시드를 고정할 수 있게 한다(`test/apps/sudoku.test.ts:6-11`의 `seededRandom` 패턴).
   **확인**: `node --input-type=module -e "import('./apps/omok/src/ai.js').then(m=>console.log(m.chooseMove([], {level:'medium', rule:'freestyle', color:'b'})))"` → `112`(= 7*15+7)

4. **게임 기록 `apps/omok/src/game.js` (DOM 없음).** 위에 인용한 체스 `game.js`의 구조를 그대로 따른다.
   - `MODES = ['computer','friend']`, `SIDES = ['b','w','random']`, `LEVEL_IDS = ['easy','medium','hard']`
   - `DEFAULT_SETTINGS = { mode: 'computer', side: 'b', level: 'medium', rule }`. `rule`은 `defaultRule(region)`이 정한다. `region === 'KR'`이면 `'renju'`, 아니면 `'freestyle'`이다(AGENTS.md: 한국 관례는 한국 기기에서만).
   - `cleanSettings`, `newGame(settings, random)`, `cleanGame(raw)`. game 객체는 `{ moves: number[], mode, level, rule, human: 'b'|'w', result: null|'b'|'w'|'draw', counted }`다. `cleanGame`은 범위 밖의 인덱스, 중복 칸, 금수였던 수를 걸러 내고, 그런 수가 하나라도 있으면 `null`을 반환한다.
   - `takeBack(game)`: 컴퓨터 대전에서는 내 차례까지 되돌리고(보통 두 수), 친구 대전에서는 한 수만 되돌린다. 체스 `takeBack`과 같은 규칙이다.
   - `emptyStats`, `cleanStats`, `recordGame`, `outcomeFor`: 체스와 같다.
   **확인**: `npx jest test/apps/omok.test.ts`(5단계 뒤에 실행).

5. **로직 테스트 `test/apps/omok.test.ts`.** 아래 테스트 계획의 모든 항목을 작성한다.
   **확인**: `npx jest test/apps/omok.test.ts` → 전부 통과, 실패 0.

6. **UI `apps/omok/src/app.js`, `app.css`, `strings.js`.**
   - 맨 위부터 순서대로: 헤더, 상태 카드(`role="status"`, `aria-live="polite"`. 차례, "생각 중…", 결과, 첫 수 안내, 금수 안내), 판, 동작 줄(무르기, 새 게임, 결과 복사), 전적.
   - 판: 225개의 `<button type="button">`을 CSS grid에 놓는다. 각 버튼의 `aria-label`은 `"H8, empty"` 같은 형식이다(열 A–O, 행 1–15는 아래에서 위로). 판 배경은 바둑판 선이고, 돌은 CSS 원형이다.
   - **두 번 탭**:
     - 빈 교차점을 처음 탭하면 반투명한 미리보기 돌과 십자선을 띄운다. 상태 카드에는 "한 번 더 탭하면 둡니다"를 표시한다.
     - 같은 칸을 다시 탭하면 둔다. 다른 칸을 탭하면 미리보기가 그 칸으로 옮겨 간다.
     - 금수 칸은 미리보기를 띄우지 않고, 상태 카드에 이유(`'double-three'` 등)를 표시한다.
   - 마지막 수는 점으로 표시한다. 오목이 되면 이긴 다섯 돌을 강조한다.
   - 새 게임: `openSheet` 안에 `segments` 네 개를 둔다(모드, 색, 레벨, 규칙). 진행 중인 판이 있으면 확인을 받는다.
   - 컴퓨터 차례는 위에 인용한 체스 `computerTurn`의 rAF + setTimeout 패턴을 쓴다.
   - store: `openStore({ schema: 1, keys: ['game', 'settings', 'stats'] })`. 수를 둘 때마다 `game`을 저장한다.
   - 결과 복사: `copyText`로 "Omok · Black wins in 23 moves" 같은 한 줄을 복사한다.
   - 마지막에 `host.ready()`를 호출한다.
   - `strings.js`: `en`과 `ko` 모두 모든 키를 갖춘다. 영어는 미국식 철자를 쓴다.
   - 버튼과 컨트롤의 터치 영역은 44px 이상이다(판의 교차점은 두 번 탭으로 보완한다).
   **확인**: `npm run miniapps -- preview omok`를 실행하고 390×844 화면에서 한 판을 끝까지 둔다(컴퓨터 보통). 브라우저 콘솔에 오류가 0이어야 한다.

7. **매니페스트 `apps/omok/miniapp.json`.** `apps/chess/miniapp.json`과 같은 필드를 채운다.
   - `category: "games"`, `offline: "full"`, `runtime: 1`, `network: []`, `permissions: []`, `ageRating: "4+"`, `privacy.collectsData: false`, `status: "draft"`.
   - name: en `"Omok"`, ko `"오목"`.
   - subtitle: en `"Five in a row against the computer or a friend"`, ko `"컴퓨터나 친구와 두는 오목"`.
   - description: 누구를 위한 앱인지, 그리고 렌주 금수, 두 번 탭, 오프라인을 적는다.
   - tags: `"gomoku", "five in a row", "renju", "omok", "board game", "two player", "오목", "렌주", "보드게임", "2인용"`.
   - icon: 기존 앱과 겹치지 않는 SF Symbol(예: `circle.grid.3x3.fill`)과 tint.
   **확인**: `npm run miniapps -- build omok` → 오류 없음.

8. **브라우저 흐름 `test/apps/omok.browser.test.ts`.** `test/apps/chess.browser.test.ts`의 서버, puppeteer, `seed` 헬퍼 구조를 복사해 쓴다.
   - (a) 빈 교차점을 두 번 탭하면 돌이 놓이고 상태가 바뀐다.
   - (b) renju에서 3-3 자리를 시드한 뒤 탭하면 금수 안내가 뜨고 돌이 놓이지 않는다.
   - (c) 새로고침해도 수가 유지된다.
   **확인**: `MINIAPPS_BROWSER=1 npx jest test/apps/omok.browser.test.ts` → 통과.

9. **스크린샷.** `apps/omok/screenshots.js`를 체스 `screenshots.js`처럼 작성한다. IndexedDB에 중반 판과 승리 장면을 시드한다.
   **확인**: `npm run miniapps -- screenshots omok` → webp 파일 생성. 라이트와 다크 모드를 **직접 열어 본다**.

10. **전체 확인.**
   **확인**: `npx jest && npm run test:browser && npm run miniapps -- build omok` → 모두 통과.

## 테스트 계획 (`test/apps/omok.test.ts`)

각 테스트가 실제로 단언해야 하는 것:
- `boardFrom([112, 113])`이면 112는 흑(1), 113은 백(2)이다.
- 가로·세로·두 대각선 각각에서 5목이면 `winnerAfter`가 승자를 반환한다.
- freestyle에서 6목은 승리다. renju에서 흑의 6목은 `forbiddenReason === 'overline'`이고, 백의 6목은 승리다.
- **3-3**: 흑이 (7,5), (7,6), (5,7), (6,7)에 있고 주변이 비어 있을 때, (7,7)은 renju 흑에게 `'double-three'`다. freestyle에서는 합법이고, 백에게도 합법이다.
- **4-4**: 흑이 (7,4), (7,5), (7,6), (4,7), (5,7), (6,7)에 있을 때 (7,7)은 `'double-four'`다.
- **4-3은 허용**: 한 방향이 4이고 다른 방향이 열린 3이면 `null`이다.
- **오목이 금수보다 우선**: 정확히 5를 만들면서 3-3도 되는 수는 승리다.
- 막힌 3(한쪽 끝이 백)은 열린 3으로 세지 않는다.
- `chooseMove`:
  - 빈 판에서는 112를 고른다.
  - 내가 4목이면 다섯 번째 칸을 고른다.
  - 상대가 열린 4목이면 막는다(medium과 hard).
  - renju 흑이면 금수 칸을 절대 고르지 않는다. 시드 3개로 30수를 자가 대국해 매 수 `legalMove`를 확인한다.
- `cleanGame`: 범위 밖, 중복, 잘못된 형식의 입력이면 `null`을 반환한다.
- `takeBack`: 컴퓨터 대전에서 사람이 흑일 때 두 수를 되돌린다. 사람이 백이고 컴퓨터의 첫 수만 있으면 그대로 둔다. 친구 대전에서는 한 수를 되돌린다.
- `recordGame`: 같은 판은 한 번만 집계한다.
- `defaultRule('KR') === 'renju'`, `defaultRule('US') === 'freestyle'`.
- 성능: hard의 `chooseMove`가 중반 판(돌 40개)에서 500ms 안에 끝난다(`Date.now()`로 측정).

## 완료 기준

- [ ] `npx jest` 통과(새 테스트 포함)
- [ ] `npm run test:browser`와 `MINIAPPS_BROWSER=1 npx jest test/apps/omok.browser.test.ts` 통과
- [ ] `npm run miniapps -- build omok` 오류 없음, ZIP 크기 보고
- [ ] `npm run miniapps -- screenshots omok`를 실행하고 라이트·다크 스크린샷을 직접 확인
- [ ] `git status --short`에 범위 밖 파일이 없음(`apps/omok/`, `test/apps/omok*.ts`만)
- [ ] `apps/omok/miniapp.json`의 `status`가 `"draft"`

## 중단 조건

- 0단계 drift 확인에서 체스·스도쿠·kit·템플릿이 바뀌었다.
- 스캐폴드가 `already taken`으로 실패했다(이미 omok가 있다는 뜻).
- 같은 단계의 확인이 두 번 연속 실패했다.
- hard AI가 중반 판에서 1초를 넘기고, 후보를 8개에서 줄여도 해결되지 않는다.
- `kit/`, `tools/` 등 범위 밖 파일을 고쳐야만 진행할 수 있다.
- **메인테이너 확인 필요**: Snapnote 게임 허브에 오목이 이미 있으면 AGENTS.md("games in the hub" 제외)에 걸린다. 시작 전에 메인테이너에게 확인하고, 있으면 중단한다.

## 유지보수 메모

- 금수 판정의 shortcut(방향당 한 개만 세고 재귀 확인은 생략)은 드문 형태(같은 줄의 4-4 등)를 놓칠 수 있다. 사용자 신고가 오면 `forbiddenReason`만 고치면 된다.
- 의도적으로 뺀 것: 오프닝 규칙(스왑 등), 기보 공유 형식, 시간 제한, 13×13 판.
- 이후 쉬워지는 것: 같은 엔진으로 "오늘의 오목 문제(묘수풀이)"를 추가할 수 있다.

## 시작 프롬프트

> 다른 세션이나 에이전트에 그대로 붙여 넣어 시작한다.

```text
Read /Users/sobabear/orca/Open-Mini-Apps/ideas/001-omok.md in full before doing anything. It is a
self-contained implementation plan: follow the executor instructions at
the top, run the drift check first, execute the steps in order verifying
each, and stop at any STOP condition. Scope: a new draft mini-app at
apps/omok/ plus test/apps/omok.test.ts and test/apps/omok.browser.test.ts. Work on a
branch; when done, report against the Done criteria checklist. Do not run publish.
```
