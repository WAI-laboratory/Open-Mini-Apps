# 002 개발 도구를 바꿔도 작성 중인 작업 유지

우선순위 P1 · 공수 S–M · 변경 위험 낮음 · 정확성 및 탭 전환 · 선행 계획 없음 · 기준 커밋 f2e73db

JSON을 정리하다가 해시를 확인하고 돌아오면 붙여넣은 내용과 옵션을 다시 설정해야 한다. 같은 도구 칩을 다시 눌러도 입력이 사라진다. 390×844 Chromium에서 두 경우를 재현했다.

## 현재 동작

- apps/devtools/src/app.js:75–92의 `views.json()`은 `const input = area({ rows: '8' })`와 옵션 상태, 출력 노드를 만들고, 입력 리스너가 내부 `run`을 호출한다. 나머지 도구도 대부분 같은 형태다.
- apps/devtools/src/app.js:319–343에서 칩 클릭은 항상 `tool = id; prefs.set('devtools.tool', id); draw();`를 호출한다. `draw()`는 `views[tool]()`로 새 화면을 만든다. kit/kit.js:146의 `render`는 자식을 교체한다.
- apps/devtools/src/app.js:26과 apps/devtools/miniapp.json의 개인정보 설명대로 선택한 도구만 기기에 저장한다. test/browser.test.ts:122는 JSON→Hash 전환과 해시 결과를 확인한다.

## 범위와 작업 순서

시작 전 `git diff --stat f2e73db..HEAD -- apps/devtools test/apps/devtools.browser.test.ts`와 작업 트리 상태를 확인한다. 쓰기 범위는 apps/devtools/src/app.js, apps/devtools/miniapp.json, apps/devtools/screenshots/*.webp, 새 test/apps/devtools.browser.test.ts와 이 계획의 상태 행이다. 순수 함수 tools.js, 공유 kit와 테스트, 네이티브 호스트와 발행 산출물은 범위 밖이다.

1. 헤더, 도구 칩, 패널을 붙이는 컨테이너, 개인정보 문구를 최초 렌더에 한 번 만든다. `Map`에 도구 ID와 `h('section', { class: 'tool', 'aria-label': t(LABELS[id]) }, views[id]())`를 연결한다. 최초 진입 때만 생성하고 이후에는 같은 노드를 다시 컨테이너에 붙인다. DOM에는 활성 패널 한 개만 붙이므로 전역 textarea 선택자와 키보드 탐색은 기존처럼 활성 폼에 닿는다. `host.ready()`는 초기 활성 패널을 표시한 뒤 호출한다.
2. 도구 클릭은 같은 ID일 때 즉시 종료하고, 다른 ID일 때 패널과 칩의 `aria-pressed`를 갱신한다. 칩과 스크롤 레일을 유지해서 포커스와 현재 칩 위치를 보존한다. 선택한 도구 ID만 기존 `prefs`에 쓴다. 폼 값, 결과, UUID와 JSON 옵션은 활성 문서 메모리에 두고 다시 로드하면 초기화한다. 기존 해시 비동기 세대 검사와 각 도구의 복사 함수를 활용한다. 타임스탬프 상대 시간은 기존 입력 또는 Now 동작 시점 기준을 유지한다.
3. 각 단계 뒤 `npm run test:browser -- --runInBand -t 'Dev Tools formats JSON'`로 기존 JSON·해시 테스트가 통과하는지 확인한다. 아래 독립 테스트로 보존과 초기화를 확인한 뒤 manifest 버전을 1.0.3에서 1.0.4로 올리고 영·한 releaseNotes를 갱신한다.

## 브라우저 회귀 테스트

새 test/apps/devtools.browser.test.ts는 test/apps/voxel-studio.browser.test.ts:6의 포트 자동 할당, 영문 로케일, 독립 브라우저 컨텍스트와 `MINIAPPS_BROWSER` 가드를 따른다. 기존 test/browser.test.ts:122처럼 입력을 실제로 타이핑하고 결과를 기다린다.

- JSON에 `{"b":1,"a":2}`를 넣고 키 정렬을 켠다. 같은 JSON 칩을 재선택한 뒤 입력, 체크박스와 정렬된 출력이 유지된다.
- Hash에 `abc`를 넣고 SHA-256 결과를 기다린다. JSON으로 돌아가면 이전 입력과 옵션이 남아 있다. Hash로 한 번 더 전환하면 이전 Hash 입력과 결과가 남고, 활성 textarea와 `.tool`은 각각 하나다. 클릭으로 포커스를 받은 칩은 패널 변경 후에도 포커스를 유지한다.
- Hash가 선택된 채 새로고침하면 Hash는 선택되어 있고 입력은 비어 있다. JSON 입력과 키 정렬도 초기화되어 있다. `localStorage`의 앱 데이터는 기존 탭 선호만 기록한다.

`MINIAPPS_BROWSER=1 npx jest test/apps/devtools.browser.test.ts --runInBand`로 위 케이스를 실행한다. 공용 브라우저 스크립트는 파일을 명시적으로 나열하므로 새 스위트를 직접 실행한다.

## 완료 확인

- 독립 브라우저 테스트, `npx jest --runInBand`, `npm run test:browser`가 통과한다.
- `npm run miniapps -- build devtools`가 성공하고 패키지는 1 MB 미만이다. `npm run miniapps -- verify`가 1.0.4 발행 준비와 `verify: ok`를 출력한다.
- `npm run miniapps -- screenshots devtools`로 라이트·다크 캡처를 갱신하고, 320px와 390px에서 영·한 칩 이동 후 활성 도구가 보이고 전환 이전의 입력이 남는지 확인한다. `git diff --check` 통과 후 이 계획 상태를 DONE으로 바꾼다.

라이브 코드의 도구가 전역 타이머나 활성 DOM 위치에 의존하기 시작했다면 캐시를 확장하기 전 그 경계를 보고한다. 이후 추가되는 도구는 분리된 동안 계속 실행되는 타이머나 구독을 검토해야 한다. 발행은 오너가 서명 키로 진행한다.
