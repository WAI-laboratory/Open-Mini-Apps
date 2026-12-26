# 003 화학 계산에서 빈칸과 오류를 구분하고 예제 제공

우선순위 P1 · 공수 M · 변경 위험 낮음 · 정확성 및 첫 사용 · 선행 계획 없음 · 기준 커밋 f2e73db

희석과 이상 기체 계산기는 네 값 중 사용자가 비워 둔 값을 구한다. 지금은 잘못 타이핑한 값도 빈칸으로 처리해 의도하지 않은 계산 결과를 보여 준다. 390×844 Chromium에서 이상 기체 입력에 `oops`를 넣은 채 계산 행 네 개가 나오는 것을 확인했다. 계산값을 첫 번째 결과로 제시하고, 빈 양식에서 계산 방식과 단위를 확인할 예제를 제공한다.

## 현재 동작

- apps/chemistry/src/app.js:37의 `num()`은 `text ? Number(text) : NaN`을 반환한다. `dilutionCard()`의 166행과 `gasView()`의 249행에서 그대로 계산 함수에 전달한다.
- apps/chemistry/src/chemistry.js:96과 136의 계산 함수는 유한수가 아닌 값이 정확히 하나인 경우 계산한다. 성공 시 `{ ok: true, values, solved: key }`를 반환한다. 현재 화면은 `solved.solved`를 쓰지 않고 `resultRows`에 네 값을 모두 표시한다. 두 함수는 양수인 유한 결과를 요구한다.
- 기존 test/apps/chemistry.test.ts:54, 78은 수식 및 입력 테스트다. test/ecosystem-apps.browser.test.ts:109는 해당 탭이 열리는지 확인한다.

## 범위와 작업 순서

시작 전 `git diff --stat f2e73db..HEAD -- apps/chemistry test/apps/chemistry.browser.test.ts`를 실행한다. 시작 동작과 작업 트리 변경을 확인한다. 쓰기 범위는 apps/chemistry/src/app.js, app.css, strings.js, apps/chemistry/miniapp.json, apps/chemistry/screenshots.js와 screenshots/*.webp, 새 test/apps/chemistry.browser.test.ts, 이 계획의 상태 행이다. 두 순수 풀이 함수, 나머지 계산기, 공유 테스트, kit, 네이티브 호스트와 발행 산출물은 범위 밖이다.

1. 두 계산기의 `run()`에서 키와 입력 노드를 연결한 뒤 trim한 원문으로 빈칸과 입력 오류를 판별한다. 비어 있지 않은 각 값은 `Number(raw)`로 변환하고 양수인 유한수인지 검사한다. 과학적 표기 `1e-3`을 허용한다. 입력 오류는 기존 `invalidNumber`로 안내하고 해당 필드에 `aria-invalid="true"`를 적용한다. 오류 상태를 벗어나면 표시를 지운다. 한 칸만 비었을 때 해당 키에 `NaN`을 전달해 기존 풀이 함수를 호출한다. 네 칸이 채워지면 기존 `enterThree`로 안내하고, 여러 칸이 비어 있으면 기존 입력 안내가 다음 행동을 설명한다. 유효한 입력인데 풀이 함수가 `math`를 반환하면 범위를 조절하도록 별도 영·한 문구를 표시한다. 오류나 미완성 입력에서는 이전 결과를 지운다. 검증은 `npx jest test/apps/chemistry.test.ts --runInBand`로 기존 수식 사례를 통과한 뒤 아래 브라우저 테스트를 실행한다.
2. `solved.solved` 키와 해당 필드의 현재 레이블을 사용해 “Calculated {field}” 또는 “계산한 값 · {field}”를 결과 카드 상단에 보여 준다. 예를 들어 `V₂ (mL)`의 200이 다른 세 값보다 먼저 읽혀야 한다. 기존 `resultRows()`의 `mk-card result-card`와 `value-row`를 활용한다. 입력값을 다시 확인할 수 있도록 나머지 값은 카드 하단에 정리한다. 소수 및 과학 표기의 기존 수치 표현과 단위를 보존하고 결과 영역에 polite 상태 알림을 둔다.
3. 각 계산기의 초기 빈 입력에 “Try an example” / “예제로 시작” 버튼을 둔다. 희석은 `c1=2, v1=50, c2=0.5`와 빈 `v2`를, 이상 기체는 `p=1, v=22.414, t=273.15`와 빈 `n`을 사용한다. 기존 테스트 값과 단위를 재사용한다. 사용자가 값을 하나라도 입력하면 예제 버튼을 숨기고, 버튼으로 예제를 불러온 경우 계산 결과를 표시하면서 비워 둔 필드에 포커스를 옮긴다. 예제를 이용해도 입력값 저장은 사용하지 않는다. 스크린샷 설정 예제인 apps/diff/screenshots.js를 따라 새 apps/chemistry/screenshots.js로 `1-light`는 희석 예제, `2-dark`는 이상 기체 예제 결과를 캡처한다.

## 브라우저 회귀 테스트

test/apps/voxel-studio.browser.test.ts:6의 `createServer`와 `MINIAPPS_BROWSER` 조건을 적용한다. 390×844에서 Solutions와 Gas 탭을 열고 EN-US의 버튼 및 입력 레이블을 사용한다.

- 희석 예제를 누르면 `V₂ (mL)`가 비어 있고 계산 결과 200이 카드 상단에 있다. `V₂`에 `oops`, `0`, `-1`을 각각 입력하면 해당 필드가 잘못된 입력으로 표시되고 카드가 사라진다. 값 200을 넣으면 입력 오류 표시는 지워지고 비울 칸을 안내한다. 다른 칸을 비우면 구하는 값과 레이블이 따라 바뀐다.
- 기체 예제를 누르면 `Moles (mol)`이 비어 있고 계산값은 1에 가깝다. 빈 몰 입력을 `oops`로 바꾸면 카드가 사라지고 필드가 잘못된 입력으로 표시된다. 필드를 비우면 결과가 복구된다. 입력 세 개 중 하나를 삭제하면 이전 결과가 사라진다.
- 유효한 양수 과학 표기를 사용할 수 있고, 계산 결과가 오버플로하는 유한 입력은 계산 오류로 안내된다. 공백만 있는 입력은 빈칸으로 처리된다.

`MINIAPPS_BROWSER=1 npx jest test/apps/chemistry.browser.test.ts --runInBand`에서 위 시나리오를 통과한다. 이 파일은 공용 브라우저 명령의 명시적 목록 밖에 있으므로 별도로 실행한다.

## 완료 확인

- 앱 버전을 1.0.2에서 1.0.3으로 올리고 영·한 releaseNotes에 계산 안내와 예제를 적는다.
- 독립 스위트와 `npx jest --runInBand`, `npm run test:browser`가 통과한다. `npm run miniapps -- build chemistry`가 1 MB 미만 패키지를 만들고 `npm run miniapps -- verify`가 1.0.3 발행 준비와 `verify: ok`를 출력한다.
- `npm run miniapps -- screenshots chemistry` 결과를 열어 390px 라이트·다크 화면의 단위와 계산값을 확인한다. 320px에서 한국어 입력 레이블과 결과가 잘리지 않는지 확인한다. `git diff --check` 통과 후 상태를 DONE으로 바꾼다.

풀이 함수의 공개 반환 형태나 단위가 기준 커밋과 달라진 경우 예제 수치를 먼저 재확인한다. 화면 안내에 계산 규칙이 중복되면 다음 공식 업데이트에서 함께 확인할 수 있도록 테스트에 두 예제를 남긴다. 발행은 오너가 서명 키로 진행한다.
