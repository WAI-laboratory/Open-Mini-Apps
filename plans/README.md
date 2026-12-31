# 미니앱 UI 개선 계획

기준 커밋 `f2e73db` (2026-12-14). 34개 미니앱의 목록과 테스트 범위를 확인하고, 도구·학습·게임에서 입력을 시작하고 결과를 확인하거나 이어 쓰는 흐름을 표본 검토했다. 390×844 모바일 Chromium에서 아래 5개 항목을 재현했다. 요청에 앱 순서가 지정되지 않아 작업 손실, 결과의 신뢰도, 다음 행동을 찾는 데 걸리는 비용을 기준으로 우선순위를 정했다.

## 구현 순서와 상태

| 순서 | 계획 | 관찰한 문제와 개선 | 공수 | 변경 위험 | 확신 | 상태 |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | [텍스트 비교](001-diff-result-copy.md) | 비교한 뒤 복사가 막혀 있고 입력을 바꾸면 이전 결과가 남는다. 현재 비교 결과에 복사 상태를 연결한다. [버튼 상태](../apps/diff/src/app.js#L229) | S | 낮음 | 높음 | DONE |
| 2 | [개발 도구](002-devtools-retain-input.md) | 같은 칩을 다시 누르거나 도구를 오가면 입력과 결과가 사라진다. 열린 문서에서 도구별 작업을 보존한다. [도구 전환](../apps/devtools/src/app.js#L319) | S–M | 낮음 | 높음 | DONE |
| 3 | [주기율표·화학](003-chemistry-solve-and-examples.md) | 오타가 계산할 빈칸으로 처리된다. 빈칸과 오류를 구분하고 계산할 값과 예제를 보여 준다. [입력 파싱](../apps/chemistry/src/app.js#L37), [기체 풀이 연결](../apps/chemistry/src/app.js#L241) | M | 낮음 | 높음 | DONE |
| 4 | [색상·대비](004-color-contrast-preview.md) | 색을 설정한 미리보기에는 글자가 없고 예문은 앱의 회색을 쓴다. 실제 조합의 글자를 표시한다. [미리보기](../apps/color/src/app.js#L163) | S–M | 낮음 | 높음 | DONE |
| 5 | [함대 추적](005-fleet-hunt-resume-placement.md) | 저장된 배치를 열면 이미 놓은 배가 선택된다. 다음에 놓을 함선과 진행 척수를 표시한다. [저장 불러오기](../apps/sea-battle/src/app.js#L40), [배치 처리](../apps/sea-battle/src/app.js#L167) | S | 낮음 | 높음 | DONE |
| 6 | [회로 실험대](006-circuit-bench-arduino.md) | 흔한 아두이노 예제가 에러로 멈추거나 틀린 값을 낸다. 정수 연산, 문법, 시간, 핀과 모듈을 실제 Uno에 맞춘다. [인터프리터](../apps/circuit-bench/src/sketch.js#L646) | L | 중간 | 높음 | DONE |
| 7 | [회로 실험대 부품](007-circuit-bench-parts.md) | 보드 실험실 부품이 13개뿐이라 흔한 키트 부품을 실습할 수 없다. Wokwi·Tinkercad·입문 키트를 조사해 9개를 추가하고, 안전한 템플릿으로 커스텀 부품을 만들게 한다. [부품 모델](../apps/circuit-bench/src/board.js), [커스텀 부품](../apps/circuit-bench/src/custom-parts.js) | M | 중간 | 높음 | DONE (1.2.0 게시 대기) |

1–5번 계획은 서로 독립적이고, 6번은 네 단계를 순서대로 진행한다. 앱 단위로 검증하며, 브라우저 회귀 테스트는 각 계획에 적힌 명령으로 추가 실행한다. 공수 S는 몇 시간, M은 하루 안팎이다. 상태는 TODO, IN PROGRESS, DONE, BLOCKED, REJECTED를 사용한다. 앱별 발행은 버전 증가와 검증 후 오너 서명으로 진행한다. [기여 방식](../CONTRIBUTING.md#before-you-open-a-pull-request), [발행 흐름](../docs/publishing.md#releasing-a-new-app-or-version)

## 구현 및 검증 결과

각 변경을 독립적인 로컬 브랜치에 커밋했다. 브랜치별 전체 Jest, 공용 브라우저 테스트, 신규 브라우저 회귀 테스트, 패키지 빌드와 `verify`를 통과하고 두 색상 모드의 스크린샷을 검토했다.

| 앱 | 버전 | 브랜치 | 커밋 | Jest | 공용 브라우저 | 신규 브라우저 | 패키지 |
| --- | --- | --- | --- | ---: | ---: | ---: | ---: |
| 텍스트 비교 | 1.0.3 | `improve/diff-ui` | `2c6f129` | 705 | 30 | 3 | 36.6 KB |
| 개발 도구 | 1.0.4 | `improve/devtools-ui` | `757d70f` | 705 | 30 | 4 | 33.4 KB |
| 주기율표·화학 | 1.0.3 | `improve/chemistry-ui` | `d9ba017` | 705 | 30 | 4 | 44.7 KB |
| 색상·대비 | 1.0.3 | `improve/color-ui` | `1d92cf8` | 706 | 30 | 4 | 44.1 KB |
| 함대 추적 | 1.0.2 | `improve/sea-battle-ui` | `52a2549` | 705 | 30 | 2 | 48.1 KB |

작업 트리는 로컬 `workspaces/Open-Mini-Apps/improve-<slug>`에 있다. 모든 커밋에서 앱별 파일 범위와 `git diff --check`를 확인했다. 320px 및 390px의 Chromium 모바일 화면에서 영·한 언어와 라이트·다크 모드를 점검했다. Runtime 6이 추가된 현재 커밋 `2d8a95d`의 패키지 도구로도 다섯 앱을 검증해 모두 `verify: ok`를 확인했다. 사용자의 발행 요청에 따라 앱별 커밋을 원격 main 기준의 발행 작업 트리에 통합했다.

## 발행 결과

- 원격 `main`의 발행 커밋 `46cef263dac60b6811744e25ceffe8a9275c8ac8`에 다섯 앱의 새 버전과 서명 카탈로그 33을 반영했다.
- 최신 원격 main 기준 전체 Jest 748개, 공용 및 신규 브라우저 테스트 47개, 패키지 검증과 사이트 빌드를 통과했다.
- [GitHub CI](https://github.com/WAI-laboratory/Open-Mini-Apps/actions/runs/50478842341)와 Cloudflare Workers Builds가 성공했다. 운영 사이트의 서명 카탈로그 원문, 다섯 개 ZIP의 SHA-256, 웹 진입점과 실행 리디렉션이 발행본과 일치하는 것을 확인했다.
- [미니앱 스토어](https://sobabear.com/mini-apps)

## 후속 UX 점검

| 앱 | 영향과 개선 후보 | 공수 | 변경 위험 | 확신 |
| --- | --- | --- | --- | --- |
| Electronics | 390px에서 More 탭 일부가 잘리고 전환 시 스크롤이 초기화된다. 앱 안에서 모드 이름을 한눈에 볼 수 있게 하고 저장된 선택 탭을 보여 준다. [세그먼트 스타일](../kit/kit.css#L114), [탭 렌더](../apps/electronics/src/app.js#L295) | S–M | 낮음 | 높음 |
| Photon Lab | 첫 단계에서 발사 버튼이 844px 높이 아래에 있고 거울을 선택하면 닫은 힌트가 다시 열린다. 발사와 다음 조작을 보드 가까이 두고 힌트와 포커스를 유지한다. [힌트](../apps/photon-lab/src/app.js#L388), [발사 버튼](../apps/photon-lab/src/app.js#L533) | M | 중간 | 높음 |
| Media Prep | 시작 6초, 끝 3초도 네이티브에 전달되어 일반 오류가 뜬다. 두 시간의 순서와 길이를 자르기 버튼 옆에서 피드백한다. [자르기 호출](../apps/media-prep/src/app.js#L103), [브리지 범위](../docs/native-media-bridge.md#operations) | S–M | 낮음 | 높음 |
| Pick | 입력을 편집한 뒤 목록의 남은 개수와 팀 결과가 이전 값으로 보인다. 편집 중에는 입력 노드를 보존하고 결과와 복사 상태만 갱신한다. [목록 편집](../apps/pick/src/app.js#L268), [팀 편집](../apps/pick/src/app.js#L386) | M | 중간 | 높음 |
| Split | 정확히 나눌 때 1센트 차이가 있으면 카드 제목 아래 큰 숫자가 한 사람 몫만 보여 준다. 금액별 인원을 같은 위계로 표시한다. [출력 카드](../apps/split/src/app.js#L190), [검증값](../test/browser.test.ts#L208) | S | 낮음 | 높음 |
| Regex Lab | 치환 입력을 비우면 결과를 숨겨 매치를 삭제했을 때의 텍스트를 확인할 수 없다. 삭제를 의도했음을 선택할 수 있게 하고 빈 결과를 표시한다. [결과 분기](../apps/regex/src/app.js#L183), [치환 함수](../apps/regex/src/regex.js#L67) | S | 낮음 | 높음 |
| Sound Finder | 더 보기를 눌렀을 때 이미 열어 둔 소리 미리보기가 닫힌다. 같은 검색의 다음 페이지를 추가할 때 열어 둔 플레이어를 유지한다. [페이지 반영](../apps/sound-finder/src/app.js#L154), [미리보기 종료](../apps/sound-finder/src/app.js#L310) | M | 중간 | 높음 |

## 기능 활용도를 높이는 방향

- **Regex Lab의 패턴 읽기.** 예제 패턴을 불러온 뒤 패턴의 각 구문이 무엇을 하는지 접이식 설명에서 확인할 수 있게 한다. 기존 설명기는 최상위 토큰 일부를 영어로 표현하므로, 영·한 문구와 지원하는 패턴 범위를 먼저 확인하는 데 M 정도가 든다. [토큰 설명기](../apps/regex/src/regex.js#L101)
- **Pocket Sandbox의 관찰 과제.** 실험 메뉴와 도구 모음의 바로가기는 이미 같은 실험 목록을 연다. 첫 사용 안내에서 기존 목록으로 연결하고, 예를 들어 빗물이 어디서 생기는지 살펴볼 한 줄 관찰 질문을 붙일 수 있다. 기존 월드 생성과 교체 확인을 재사용하는 작은 실험으로 S–M이다. [첫 안내](../apps/pocket-sandbox/src/app.js#L391), [기존 바로가기](../apps/pocket-sandbox/src/app.js#L469), [실험과 월드 규칙](../apps/pocket-sandbox/README.md#scenes-challenges-and-persistence)

## 검토하고 제외한 접근

- 전체 앱에 공통 온보딩과 새로운 테마를 도입하는 접근은 배포 범위가 넓다. 범용 kit 변경은 해당 패턴을 여러 앱에 적용할 필요가 확인된 뒤 판단한다. [공유 kit 결정](../docs/adr/README.md#0007-vanilla-es-modules-and-a-shared-kit-no-bundler), [미니앱 제품 원칙](../README.md#what-makes-a-good-mini-app)
- Media Prep의 웹 환경에서 보이는 네이티브 기능 안내는 Runtime 2 동작에 따른다. 검토할 문제는 지원 호스트에서의 구간 입력 검증이다. [브라우저 동작](../docs/native-media-bridge.md#browser-fallback)

## 기준선과 검토 범위

`npm test -- --runInBand` 705개 통과, 기본 비활성 테스트 62개 제외. `npm run test:browser -- --runInBand` 30개 통과. `npm run miniapps -- verify` 결과는 `verify: ok`였다. 위 5개 앱의 현재 소스로 빌드한 메모리 내 패키지는 각각 34,018–49,073바이트 범위였다. iOS·Android 실기기, 모든 앱의 개별 흐름, 사용 통계와 플랫폼 보안은 별도 검증 범위다.
