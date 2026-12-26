# 001 텍스트 비교 결과와 복사 동작 연결

우선순위 P1 · 공수 S · 변경 위험 낮음 · 정확성 및 결과 화면 · 선행 계획 없음 · 기준 커밋 f2e73db

사용자는 비교 결과를 확인한 다음 통합 diff를 복사할 수 있어야 한다. 편집 후에는 이전 내용의 diff가 현재 입력에 대한 결과처럼 남아 있다. 390×844 Chromium에서 결과가 한 줄 추가, 한 줄 삭제로 표시된 뒤에도 복사 버튼이 비활성화된 상태를 확인했다.

## 현재 동작

- apps/diff/src/app.js:19의 `area`로 만든 입력 두 개에는 편집 핸들러가 없다. apps/diff/src/app.js:118의 `run()`은 결과를 계산하고 `lastUnified = unified(lineResult.ops, …)`로 복사할 텍스트를 갱신한다.
- apps/diff/src/app.js:229의 버튼은 처음 만들어질 때 `disabled: !lastUnified`를 평가한다. 이후 `run()`은 같은 버튼을 갱신하지 않는다. apps/diff/src/diff.js:134의 `unified()`는 변경이 없으면 빈 문자열을 반환한다.
- test/ecosystem-apps.browser.test.ts:43은 라인 결과만 확인한다. 기존 apps/diff/screenshots/1-light.webp에도 변경 줄 위의 비활성 복사 버튼이 보인다.

## 범위와 작업 순서

시작 전 `git diff --stat f2e73db..HEAD -- apps/diff test/apps/diff.browser.test.ts`와 작업 트리 상태를 확인한다. 다음 쓰기 범위에서 해당 코드가 바뀌었다면 동작을 대조하고, 전제가 다르면 보고한다. 파일 범위는 apps/diff/src/app.js, apps/diff/src/strings.js, apps/diff/miniapp.json, apps/diff/screenshots/*.webp, 새 test/apps/diff.browser.test.ts와 이 계획의 상태 행이다. 비교 엔진 diff.js, 공유 테스트, kit, 네이티브 호스트와 발행 산출물은 범위 밖이다.

1. 오래 유지되는 복사 버튼 노드 하나를 `summary`와 `diffView` 옆에서 생성한다. `lastUnified` 갱신과 `copyButton.disabled = !lastUnified` 갱신을 한 함수로 묶어 `run()`의 빈 입력, 제한 초과, 정상 결과 경로 모두에서 호출한다. 기존 `copyText`와 `toast`를 재사용한다. 버튼은 화면 결과 옆에서 유지하고, 두 입력 중 한쪽만 비어 있어도 기존처럼 추가 또는 삭제 결과를 제공한다. 검증은 `npx jest test/apps/diff.test.ts --runInBand`로 기존 라인·단어·통합 diff 테스트가 통과해야 한다.
2. 두 textarea의 `input`에서 결과, 복사할 문자열과 활성 상태를 즉시 초기화한다. 입력이 남으면 기존 `aria-live` 요약에 “Text changed. Select Compare to update.”와 “텍스트가 바뀌었어요. 비교를 눌러 결과를 갱신하세요.”를 표시한다. 둘 다 비면 기존 빈 안내를 사용한다. 입력 노드는 유지해서 붙여넣기, 커서와 키보드 포커스가 계속 동작하게 한다. Compare, Swap, Clear, 옵션 변경은 기존 `run()` 호출 경로를 유지한다. 검증은 아래 브라우저 테스트로 한다.
3. apps/diff/miniapp.json의 버전을 1.0.2에서 1.0.3으로 올리고 영·한 releaseNotes에 현재 비교 결과를 복사할 수 있다는 설명을 넣는다. `npm run miniapps -- screenshots diff` 후 결과가 보이는 라이트 캡처와 다크 캡처를 열어 복사 버튼이 실제 상태를 반영하는지 확인한다.

## 브라우저 회귀 테스트

test/apps/voxel-studio.browser.test.ts:6의 `createServer`와 `MINIAPPS_BROWSER` 조건을 사용해 독립 스위트를 만든다. EN-US로 실행하고 390×844 터치 뷰포트를 사용한다. `evaluateOnNewDocument`에서 `navigator.clipboard.writeText`를 캡처하는 목으로 바꿔 OS 권한 없이 복사된 문자열을 검사한다.

- 첫 화면에서 복사는 비활성이다. 원본 `one\ntwo`, 변경본 `one\nthree`를 비교하면 복사가 활성화되고 캡처한 텍스트에 `-two`와 `+three`가 들어 있다.
- 변경본을 실제 입력 이벤트로 `one\nfour`로 바꾸면 포커스가 유지되고, 이전 줄과 복사 가능 상태가 사라지고 다시 비교하라는 안내가 나온다. 다시 비교하면 `+four`를 복사한다.
- Swap 이후에는 추가와 삭제 방향이 바뀐다. 동일 텍스트, 둘 다 비어 있음, 제한 초과 입력 각각에서 복사할 수 없고 이전 결과가 남지 않는다.

실행은 `MINIAPPS_BROWSER=1 npx jest test/apps/diff.browser.test.ts --runInBand`로 한다. 위 시나리오와 콘솔 오류 없음이 확인되어야 한다. 새 파일은 현행 공용 브라우저 스크립트의 명시적 목록 밖에 있으므로 직접 실행한다.

## 완료 확인

- `npx jest --runInBand`, `npm run test:browser`, 위 독립 브라우저 테스트가 통과한다.
- `npm run miniapps -- build diff`가 성공하고 출력된 패키지는 1 MB 미만이다. `npm run miniapps -- verify`가 1.0.3 발행 준비와 `verify: ok`를 출력한다.
- 320px와 390px에서 영·한 요약과 복사 레이블을 확인한다. `git diff --check`가 통과하고 상태 행을 DONE으로 갱신한다.

기존 복사 실패 토스트나 패키지 버전 규칙을 우회해야 할 경우 원인을 보고한다. 단어 diff의 연산량은 후속 검토 항목이다. 발행은 오너가 서명 키로 진행한다.
