# 아이디어 색인

> /ideate가 만든 문서다. 마지막 실행: 2026-12-25, quick 모드, 기준 커밋 `0994478`.
> 대상은 신규 미니앱이다. 기존 앱 개선은 [`plans/README.md`](../plans/README.md)를 본다.

## 포트폴리오

판정(Verdict)은 조언자의 평가이고, 상태(Status)는 사용자의 결정이다.

| # | 아이디어 | 판정 | 점수 | 렌즈 | 공수 | 상태 | 문서 |
|---|---|---|---|---|---|---|---|
| 1 | 오목(렌주룰, 컴퓨터·두 사람 대전) | Advance | 8/10 | both | M | DONE (published 1.0.0, main 1e07ebd) | [구현 계획](001-omok.md) |
| 2 | Takuzu 이진 퍼즐 | Advance | 8/10 | both | S–M | DONE (published 1.0.0, main 731d840) | [구현 계획](002-binary-puzzle.md) |
| 3 | 세계 시계·회의 시간 플래너 | Advance | 7/10 | inside-out | S–M | DEFERRED | — |
| 4 | 스파이더 솔리테어 | Validate | 7/10 | outside-in | M | DEFERRED | — |
| 5 | 지도 퀴즈(국가·수도, 영/한) | Validate | 6/10 | inside-out | M | DONE (published 1.0.0, main 9fc736d, [구현 계획](004-map-quiz.md)) | [확인 브리프](003-geography-quiz.md) |
| 6 | 날씨(R5 현재 위치 + 서버 경로) | Validate | 5/10 | inside-out | M–L | DEFERRED | — |
| 7 | 메트로놈(R3 keepAwake) | Advance | — | outside-in(12/25 경쟁사 조사) | S | SELECTED (계획 작성) | [구현 계획](005-metronome.md) |

보류한 아이디어(DEFERRED)는 다음 실행 때 근거를 다시 확인해 점수를 매긴다.

## 보류(Park)

| 아이디어 | 보류 이유 | 가장 가까운 생존 아이디어 |
|---|---|---|
| 수평계·나침반(R5 센서) | iPhone에 나침반과 수평계가 기본으로 있고, R5는 iOS에서만 돈다 | 3 세계 시계 |
| 바코드 재고 카운터(scanCode) | 새 앱이면 Tally와 같은 일을 두 번째 방법으로 하게 된다. Tally 모드가 낫고, 스캔 규칙도 먼저 정리해야 한다 | 기존 Tally 개선 |
| 음성→자막(R6) | R6 호스트가 아직 없다 | 없음. 호스트가 출시되면 다시 평가 |
| 속도·고도계(location.watch) | 근거가 약하고 iOS에서만 돌며, 위치 데이터라 민감하다 | 6 날씨 |
| 영수증→Split 입력(text.recognize) | 신규 앱이 아니라 Split 개선이다 | 기존 Split 개선 |

## 탈락(Kill)

| 아이디어 | 탈락 이유 | 가장 가까운 생존 아이디어 |
|---|---|---|
| 공유 시트 링크 정리기(R6) | R6 호스트가 없고, Dev Tools URL 도구와 겹친다 | 기존 Dev Tools |
| 날짜·영업일 계산기 | Countdowns에 이미 있다 | 3 세계 시계 |
| 손전등 모스 부호 | 새로움 외의 효과가 없다 | 없음 |
| 단가 비교기($/oz) | 이 카탈로그만의 근거가 없다 | 기존 Units |

## 거절한 아이디어 (다시 제안하지 않음)

| 아이디어 | 거절 이유 | 실행 |
|---|---|---|
| (없음) | | |

## 신규 앱이 아닌 관찰 (별도 PR 대상)

- Borderfall은 runtime 1에 permissions가 비어 있어 `screen.keepAwake`와 `haptics.play` 호출이 실제로는 동작하지 않는다(`apps/borderfall/src/app.js:236`, `apps/borderfall/src/ui.js:269`).
- 스캔 규칙이 서로 모순된다. AGENTS.md는 QR·스캔 앱을 금지하는데, `tools/lib/contract.js:116`은 "QR-link app"을 R5 대상으로 적었다.
- kit에 브리지 헬퍼가 없어 앱마다 기능 확인과 ICS 작성을 따로 구현했다.
- README.md:96-99가 Media Prep을 아직 draft로 적고 있다.

## 실행 기록

| 날짜 | 모드 | 커밋 | 후보 | 생존 | 근거 출처 | 리뷰 페이지 |
|---|---|---|---|---|---|---|
| 2026-12-25 | quick | `0994478` | 15 | 6 (선택 3) | repo-internal(서브에이전트, 재검증), transcript(세션 기록 10개, 12/8–12/25, 직접 실행), interview(답 없음) | [비공개 페이지](https://claude.ai/artifact/D27bZfJf73TyMtD5ft8QTA) (slug `615578fa-2c7f-4472-8c3f-7ede55967d31`, 원본 `ideas/portfolio.html`) |

전체 보고서: [reports/2026-12-25-portfolio.md](reports/2026-12-25-portfolio.md)
