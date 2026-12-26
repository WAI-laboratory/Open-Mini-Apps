# 005 함대 추적에서 배치 이어 하기와 다음 행동 표시

우선순위 P2 · 공수 S · 변경 위험 낮음 · 정확성 및 게임 준비 · 선행 계획 없음 · 기준 커밋 f2e73db

배치 중 게임을 다시 열면 이미 놓인 함선이 선택된다. 390×844 Chromium에서 항공모함을 놓고 다시 로드한 뒤 A2의 빈칸을 눌렀을 때, 배는 한 척으로 그대로인 채 선택만 전함으로 바뀌었다. 배치 화면에서 다음에 놓을 함선과 완료한 척수를 같이 보면 시작 조건이 명확해진다.

## 현재 동작

- apps/sea-battle/src/app.js:40–58에서 `game: await store.get('game')`으로 상태를 복구하지만 `selected: 'carrier'`를 매번 설정한다. 정상 배치 후에는 `nextUnplaced(player)`로 다음 함선을 선택한다.
- apps/sea-battle/src/app.js:167–177은 `canPlace`로 공간을 확인한 뒤 `placeShip` 결과를 적용하고 선택을 전진시킨다. apps/sea-battle/src/battle.js:83–89의 `placeShip`은 중복 함선이나 불가능한 배치에서 같은 보드 객체를 반환한다.
- apps/sea-battle/src/app.js:220–269의 `Random`은 남은 함선만 자동으로 놓으며 모두 배치되면 Start battle이 활성화된다. test/apps/sea-battle.test.ts는 게임 로직을 검증한다.

## 범위와 작업 순서

시작 전 `git diff --stat f2e73db..HEAD -- apps/sea-battle test/apps/sea-battle.browser.test.ts`와 작업 트리를 확인한다. 쓰기 범위는 apps/sea-battle/src/app.js, app.css, strings.js, apps/sea-battle/miniapp.json, apps/sea-battle/screenshots.js와 screenshots/*.webp, 새 test/apps/sea-battle.browser.test.ts 및 이 계획의 상태 행이다. battle.js, 저장 스키마, 전투와 AI, 공유 테스트와 발행 산출물은 범위 밖이다.

1. `newGame` 초기화 직후 배치 단계에서는 `nextUnplaced(state.game.player)`를 계산하고, 다른 단계에서는 선택값을 null로 둔다. 모두 배치된 보드도 null을 사용한다. 빈칸 선박 배치에서는 `placeShip`의 결과가 기존 보드와 다를 때만 게임·선택을 변경하고 저장한다. 동일 객체이면 기존 맞지 않는 위치 안내를 쓴다. 앱의 전투 동작 `onFire`(app.js:296)의 동일 객체 반환 검사를 참고한다. 배를 다시 집어 옮기는 기존 탭 동작을 보존한다. 검증은 `npx jest test/apps/sea-battle.test.ts --runInBand`로 기존 게임 로직과 아래 저장 복구 흐름을 실행한다.
2. 보드 바로 위에 선택한 함선의 이름과 길이, 배치 척수를 짧게 표시한다. 예를 들어 “Battleship · 4 cells / 1 of 5 placed”와 “전함 · 4칸 / 5척 중 1척 배치”를 기존 `shipLength` 및 새 진행 키로 조합한다. 방향은 인접한 기존 세그먼트에 보인다. 모두 배치하면 준비 상태를 이 위치에 표시한다. 자동 배치 버튼은 “Auto-place remaining” / “남은 배 자동 배치”로 표현하고, 모두 배치됐으면 비활성화한다. 자동 배치 이후에도 실제 보드에 따라 다음 선택을 정한다. 320px에서 버튼 문구가 줄바꿈될 수 있도록 배치 화면에만 필요한 스타일을 적용한다.
3. 앱 버전을 1.0.1에서 1.0.2로 올리고 영·한 releaseNotes에 배치 이어 하기와 진행 안내를 적는다. 앱의 기존 screenshots.js 첫 캡처를 항공모함을 놓은 중간 상태로 바꿔 전함과 진행 표시를 보여 준다. 두 번째 캡처는 기존 전투 화면 흐름을 사용한다.

## 브라우저 회귀 테스트

test/apps/voxel-studio.browser.test.ts:6 패턴으로 opt-in 스위트를 만든다. EN-US의 390×844 새로운 컨텍스트에서 `[aria-label="A1, water"]`로 항공모함을 놓는다. `kit/store.js`의 공개 `openStore({ schema: 1, keys: ['game', 'stats', 'level'] })`를 테스트 페이지에서 가져오고, 읽은 `game.player.ships.length`가 1이 될 때까지 기다린 후 새로고침한다. 앱용 테스트 훅을 패키지에 넣거나 고정 지연에 의존할 필요가 없다.

- 재진입 후 전함의 `.ship-chip[aria-pressed="true"]`를 확인하고 `[aria-label="A2, water"]`를 한 번 누르면 두 척 배치와 구축함 선택이 표시된다.
- 남은 배 자동 배치 후 A1과 A2의 기존 배가 남아 있고 다섯 척, 선택 없음, 전투 시작 활성 상태를 확인한다. IndexedDB 저장 완료 후 다시 열어 같은 상태인지 확인한다.
- 놓인 배를 눌러 집으면 척수가 줄고 해당 함선이 선택된다. 선택한 함선이 보드 경계를 넘는 시작 칸을 누르면 척수와 선택이 그대로이며 기존 공간 안내가 나온다.

`MINIAPPS_BROWSER=1 npx jest test/apps/sea-battle.browser.test.ts --runInBand`로 위 시나리오를 확인한다. 공용 브라우저 명령은 파일 목록이 고정되어 있어 이 스위트는 직접 실행한다.

## 완료 확인

- 독립 스위트와 `npx jest --runInBand`, `npm run test:browser`가 통과한다. `npm run miniapps -- build sea-battle`가 1 MB 미만 패키지를 만들고 `npm run miniapps -- verify`가 1.0.2 발행 준비와 `verify: ok`를 출력한다.
- `npm run miniapps -- screenshots sea-battle`로 만든 두 캡처를 열고 320px와 390px의 영·한 라이트·다크 배치 화면에서 선택, 진행, 자동 배치, 전투 시작이 읽히는지 확인한다. `git diff --check` 통과 후 이 항목을 DONE으로 갱신한다.

기존 저장 형식에서 해당 함선들이 복구되지 않으면 선택 로직을 적용하기 전 데이터 형식 차이를 보고한다. 향후 배치 가능한 시작 칸을 시각화할 때도 `canPlace`와 실제 `placeShip` 결과를 기준으로 삼는다. 발행은 오너가 서명 키로 진행한다.
