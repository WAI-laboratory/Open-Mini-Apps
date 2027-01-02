# 아이디어 색인

> /ideate가 만든 문서다. 마지막 실행: 2027-01-02, 작가·크리에이터 도구 집중 리서치(GitHub 라이브 조사 포함), 기준 커밋 `5585949`. 이전 실행: 2026-12-25, quick 모드, 기준 커밋 `0994478`.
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

### 2027-01-02 작가·크리에이터 도구 (GitHub 라이브 리서치)

| # | 아이디어 | 판정 | 점수 | 렌즈 | 공수 | 상태 | 문서 |
|---|---|---|---|---|---|---|---|
| 1 | Subtitle Fix — SRT/VTT 자막 검수·보정 (CPS·줄 길이·겹침·간격) | Advance | 10/10 | both | S–M | DONE (published 1.0.0, `apps/subtitle-fix`) | [스파이크 브리프](006-subtitle-fix.md) |
| 2 | Prose Lint — 영문 원고 수동태·군더더기·AI 말투·가독성 검사 | Advance | 10/10 | both | S–M | DONE (published 1.0.0, `apps/prose-lint`) | [스파이크 브리프](007-prose-lint.md) |
| 3 | Count & Fit — 플랫폼별 글자수·NEIS 바이트·원고지·CJK 읽기/말하기 시간 | Advance | 8/10 | both | S | DONE (published 1.0.0, `apps/count-fit`) | [스파이크 브리프](008-count-fit.md) |
| 4 | Screenplay (Fountain) — 시나리오 레이아웃 미리보기·장면 통계·상영 시간 | Advance | 8/10 | both | M | DONE (published 1.0.0, `apps/screenplay`) | [스파이크 브리프](009-screenplay.md) |
| 5 | Teleprompter — WPM 자동 스크롤·미러·화면 켜짐 유지 | Validate | 8/10 | both | S–M | DEFERRED | — |
| 6 | Cover Card — 글/인용구를 1:1·4:5·16:9·OG 카드 PNG로 | Validate | 8/10 | both | M | DEFERRED | — |
| 7 | Citation — BibTeX/RIS → APA·MLA·Chicago·IEEE 참고문헌 | Validate | 8/10 | both | M | DEFERRED | — |

이 라운드는 GitHub 저장소·스타·라이선스·README·이슈(2027-01-02 UTC 조회)와 저장소 내부 구조를 근거로 했다. 인터뷰·세션 기록·설치 데이터는 없어 페르소나는 모두 LOW-CONFIDENCE다. 전체 보고서: [reports/2027-01-02-writer-creator.md](reports/2027-01-02-writer-creator.md).

## 보류(Park)

| 아이디어 | 보류 이유 | 가장 가까운 생존 아이디어 |
|---|---|---|
| 수평계·나침반(R5 센서) | iPhone에 나침반과 수평계가 기본으로 있고, R5는 iOS에서만 돈다 | 3 세계 시계 |
| 바코드 재고 카운터(scanCode) | 새 앱이면 Tally와 같은 일을 두 번째 방법으로 하게 된다. Tally 모드가 낫고, 스캔 규칙도 먼저 정리해야 한다 | 기존 Tally 개선 |
| 음성→자막(R6) | R6 호스트가 아직 없다 | 없음. 호스트가 출시되면 다시 평가 |
| 속도·고도계(location.watch) | 근거가 약하고 iOS에서만 돌며, 위치 데이터라 민감하다 | 6 날씨 |
| 영수증→Split 입력(text.recognize) | 신규 앱이 아니라 Split 개선이다 | 기존 Split 개선 |
| Type Tidy(타이포 정리: 따옴표·대시·공백, typograf 694★ MIT) | 이득이 주로 편의성이고, Prose Lint의 자동 수정/정리 모드로 흡수 가능 | 2 Prose Lint |
| Storyboard(스토리보드 패널 그리기, Storyboarder 4.1k★) | Flipbook의 캔버스 드로잉·onion skin·PNG 내보내기와 겹치고, 라이선스 미표기로 코드 재사용 불가. 데스크톱 대비 모바일 이점도 약함 | Flipbook(기존 앱) / 6 Cover Card |
| Read-aloud proofreader(R5 `speech.speak`로 원고 읽어주기) | OS 읽어주기 접근성 기능과 겹칠 수 있고, 독립 앱보다 Prose Lint의 듣기 버튼이 적절 | 2 Prose Lint |
| Carousel Splitter / Instagram Grid Planner(긴 이미지 분할·피드 미리보기) | GitHub 직접 근거가 소형 저장소뿐이고 Media Prep·Cover Card와 겹침 | 6 Cover Card / Media Prep |
| Writing Goal Tracker(일별 단어 수 목표·스트릭) | 호스트의 할 일/습관 기능과 겹치기 쉽고, GitHub에도 뚜렷한 대형 오픈소스가 없음 | 3 Count & Fit / Countdowns |
| Voice → Subtitle (R6 `audio.record`+`audio.transcribe`) | R6 호스트 구현이 남아 있음(`docs/native-bridge-todo.md:185-188`). 2026-12-25에도 Park된 항목이라 유지 | 1 Subtitle Fix |
| UTM Builder / Link Builder(뉴스레터·캠페인 링크) | GitHub 근거가 소형(≤73★)이고 Dev Tools URL 도구와 인접. 작가/크리에이터 고유 문제가 약함 | 기존 Dev Tools 개선 |

## 탈락(Kill)

| 아이디어 | 탈락 이유 | 가장 가까운 생존 아이디어 |
|---|---|---|
| 공유 시트 링크 정리기(R6) | R6 호스트가 없고, Dev Tools URL 도구와 겹친다 | 기존 Dev Tools |
| 날짜·영업일 계산기 | Countdowns에 이미 있다 | 3 세계 시계 |
| 손전등 모스 부호 | 새로움 외의 효과가 없다 | 없음 |
| 단가 비교기($/oz) | 이 카탈로그만의 근거가 없다 | 기존 Units |
| 한국어 맞춤법 검사기(네이버·다음·부산대 API 래퍼) | `hanspell`·`py-hanspell` 등은 외부 웹 서비스 호출이 필수라 오프라인·무네트워크 원칙 위반 | 2 Prose Lint(제한적 규칙) |
| AI 글쓰기 어시스턴트/리라이터 | API 키·계정·네트워크 필요, 오프라인 정책 위반. 범용 아이디어 | 2 Prose Lint |
| 소설 집필 플래너/아웃라인/노트(Zettlr·Manuskript류) | Snapnote가 노트 앱이고 AGENTS.md가 노트·할 일 중복을 금지 | 기존 Markdown / 4 Screenplay |
| 캐릭터 이름 생성기·글쓰기 프롬프트 생성기 | GitHub 저장소 품질이 낮고(0–10★ 다수) 재방문 빈도·반복 업무가 약함 | 없음(기존 Pick) |
| 유튜브 챕터/설명 생성기 | 강한 오픈소스 근거 부족, 계산이 단순해 "웹 검색보다 낫다" 기준 약함 | 4 Screenplay / 1 Subtitle Fix |
| 노벨/웹소설 AI 문장 생성 | 네트워크·API 필요, 창작 윤리·저작권 문제, 범용 | 2 Prose Lint |

## 거절한 아이디어 (다시 제안하지 않음)

| 아이디어 | 거절 이유 | 실행 |
|---|---|---|
| (없음) | | |

## 신규 앱이 아닌 관찰 (별도 PR 대상)

- Borderfall은 runtime 1에 permissions가 비어 있어 `screen.keepAwake`와 `haptics.play` 호출이 실제로는 동작하지 않는다(`apps/borderfall/src/app.js:236`, `apps/borderfall/src/ui.js:269`).
- 스캔 규칙이 서로 모순된다. AGENTS.md는 QR·스캔 앱을 금지하는데, `tools/lib/contract.js:116`은 "QR-link app"을 R5 대상으로 적었다.
- kit에 브리지 헬퍼가 없어 앱마다 기능 확인과 ICS 작성을 따로 구현했다.
- README.md:96-99가 Media Prep을 아직 draft로 적고 있다.
- Markdown Editor는 `.md` 내보내기만 있고 파일 열기·HTML/PDF 출력·인쇄가 없다(`apps/markdown/src/app.js:24,112-127,267-293`). 호스트 `files.open`/`files.print`를 쓰는 앱은 0개다. 새 writer 앱은 `<input type="file">`(전 런타임 지원, `docs/native-media-bridge.md:150-154`, Voxel Studio 선례 `apps/voxel-studio/src/app.js:75,783`)과 export를 조합할 수 있다.
- `markdown`과 `devtools` Text 탭이 카운트를 중복 구현하고, 둘 다 단어 수를 공백으로만 나눠 CJK 무공백 문장이 1단어/1분으로 계산된다(`apps/markdown/src/markdown.js:378-387`, `apps/devtools/src/tools.js:292-327`). 별도 개선 PR 후보.
- Runtime 3 UI 연산은 `screen.keepAwake`만 4개 앱이 쓰고 `screen.orientation`, `ui.navigation`, `ui.dialogs`, `links.compose`, `clipboard.write`는 사용 앱이 없다. `clipboard.read`/`clipboard.write`의 50,000자 제한도 유의(`docs/native-data-bridge.md:139,158-164`).
- Voxel Studio만 다중 프로젝트 슬롯+JSON project export/import를 제공한다(`apps/voxel-studio/src/projects.js:7-9,79-105`). `markdown`·`flipbook`·`wet-paint`는 단일 슬롯이다.

## 실행 기록

| 날짜 | 모드 | 커밋 | 후보 | 생존 | 근거 출처 | 리뷰 페이지 |
|---|---|---|---|---|---|---|
| 2026-12-25 | quick | `0994478` | 15 | 6 (선택 3) | repo-internal(서브에이전트, 재검증), transcript(세션 기록 10개, 12/8–12/25, 직접 실행), interview(답 없음) | [비공개 페이지](https://claude.ai/artifact/D27bZfJf73TyMtD5ft8QTA) (slug `615578fa-2c7f-4472-8c3f-7ede55967d31`, 원본 `ideas/portfolio.html`) |
| 2027-01-02 | focused deep (writer/creator, GitHub live) | `5585949` | 20 | 7 (선택 1) | live-research(GitHub API/README/issues, 직접), repo-internal(Explore 서브에이전트 1개, 직접 재검증), transcript(이번 미수행), interview(없음) | — |

전체 보고서: [reports/2026-12-25-portfolio.md](reports/2026-12-25-portfolio.md) · [reports/2027-01-02-writer-creator.md](reports/2027-01-02-writer-creator.md)
