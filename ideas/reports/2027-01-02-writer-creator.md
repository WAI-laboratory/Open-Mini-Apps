# 작가·크리에이터 도구 아이디어 포트폴리오 — 2027-01-02

- 실행: `/ideate` 집중 리서치 (주제: 작가·크리에이터 도구, GitHub 라이브 리서치 포함)
- 기준 커밋: `5585949` (`main`)
- 대상: 신규 미니앱 (기존 앱 개선은 `plans/README.md`)
- 저장 위치: `ideas/reports/2027-01-02-writer-creator.md` (원본 스크래치 사본 있음).
- 사용자 결정: **1 Subtitle Fix SELECTED** — 스파이크 브리프 `ideas/006-subtitle-fix.md` 작성. 나머지 6개는 DEFERRED. 실행 보고서 저장소 보관 선택.

## 근거 출처와 한계 (먼저 읽기)

| 출처 유형 | 상태 | 내용 |
| --- | --- | --- |
| live-research (GitHub) | 이번 세션에서 직접 수행 | GitHub 검색·저장소 메타데이터(스타·라이선스·최근 푸시)·README·코드 검색(SubtitleEdit `FixCommonErrors` 파일 경로)·이슈 검색(QPrompt #525/#526 등). 2027-01-02 UTC 조회. 스타 수는 시점에 따라 변한다. |
| repo-internal | 이번 세션에서 직접 확인 + Explore 서브에이전트 1개 (완료·검증) | 앱 58개 카탈로그·카테고리 분포, 런타임/권한 계약, 파일 내보내기 MIME 제한, `markdown`/`devtools` 카운터, `flipbook`/`value-grid`/`voxel-studio` PNG·JSON import/export 패턴, R3/R4/R5 미사용 연산, R6 호스트 미구현, `<input type=file>` 전 런타임 지원, 이전 `/ideate` 결과(`ideas/README.md`). |
| transcript | 수행하지 않음 | 이전 실행(2026-12-25)이 12/8–12/25 세션 기록을 이미 마이닝했고 게임 요청 위주였다. 이번 주제는 사용자의 현재 요청 자체가 방향 근거다. 새 세션 기록 마이닝은 하지 않았다. |
| interview | 수행하지 않음 | 사용자가 별도 인터뷰를 요청하지 않아 생략. |

- 사용자 인터뷰·세션 기록이 없으므로 페르소나는 모두 **LOW-CONFIDENCE**다. GitHub 스타/이슈는 "이 도구가 존재하고 쓰인다"는 증거이지, 이 카탈로그 사용자가 그 도구를 원한다는 직접 증거는 아니다.
- 런타임 6(`files.pick`, `audio.record`, `audio.transcribe`)은 계약만 있고 호스트 구현이 남아 있다(`docs/native-bridge-todo.md:168-190`, OpenMiniApp 1.5.0·Snapnote 8.16.0 미완료 체크박스). 이번 아이디어는 R6 없이 동작하는 것을 기본으로 했다.
- 호스트 파일 내보내기 `files.export`는 MIME/확장자 목록이 제한된다(`docs/native-data-bridge.md:112-130`). `.srt`, `.vtt`, `.fountain` 확장자는 목록에 없다(`txt`, `md`, `json`, `csv`, `ics`, `pdf`, `png`, `jpg`, `webp`, `gif`만 허용). 그래서 자막·시나리오 아이디어는 텍스트 복사/공유 또는 브라우저 다운로드 폴백을 기본으로 하고, 호스트 파일 저장은 `.txt`/`.md` 또는 후속 계약 확장이 필요하다.
- 저장소 규칙상 서드파티 코드는 "작고, `src/`에 라이선스 헤더와 함께 직접 vendoring, MIT 호환 라이선스"만 허용한다(`CONTRIBUTING.md:36-37`). GPL 전용(QPrompt, Imaginary Teleprompter, AutoSubSync)과 CPAL/AGPL(citeproc-js)은 코드를 가져오지 않고 기능·UX 아이디어만 참고해야 한다.
- 이전 `/ideate`의 Park 항목 "음성→자막(R6)"은 R6 호스트 미출시로 계속 Park이다(`ideas/README.md:28`). 이번의 Subtitle Fix는 음성 인식이 아니라 이미 있는 SRT/VTT를 오프라인으로 검수·보정하는 다른 아이디어다.

## 페르소나 (모두 LOW-CONFIDENCE)

**P1. Maya, 29 — 1인 숏폼 영상 크리에이터 (미국)**
- Today: 폰으로 촬영·편집하고 YouTube Shorts/Reels/TikTok에 올린다. 자막은 자동 생성 후 타이밍·줄바꿈이 틀어져 데스크톱 Subtitle Edit을 쓰거나 그냥 올린다. 썸네일/커버는 다른 앱으로 만든다.
- Weekly ritual: 매주 2–4개 영상. 업로드 전 자막 읽기 속도와 줄 길이를 확인하고, 필요하면 텔레프롬프터로 대사를 읽는다.
- Frustration: 데스크톱 앱(Subtitle Edit 15.5k★, SubPlayer 943★, AutoSubSync 1.3k★)은 기능이 많지만 폰에서 빠르게 검수할 도구가 없다. QPrompt 이슈 #525(카메라 미리보기·녹화), #526(오프라인 음성 따라가기)처럼 데스크톱 텔레프롬프터도 폰 촬영 통합을 요구한다.
- 근거: live-research(GitHub) + repo-internal(카탈로그에 자막·프롬프터 앱 없음). 인터뷰 없음 → LOW.

**P2. Daniel, 41 — 뉴스레터·블로그 작가 겸 대학원생 (미국)**
- Today: Google Docs/Word로 쓰고 CMS에 붙여넣는다. 퇴고할 때 수동적인 문장, 상투어, 긴 문장을 눈으로 찾고, 가독성 점수는 웹 도구에 붙여넣어 확인한다. 과제 References는 손으로 APA/MLA 형식을 맞춘다.
- Weekly ritual: 주 1–2회 글 발행, 학기 중 주 1회 과제. 플랫폼별 제목·설명 글자수와 읽기 시간을 확인한다.
- Frustration: 오프라인·계정 없는 문장 검사기가 없다. write-good 5.1k★, proselint 4.6k★, vale 6.6k★, textlint 3.2k★는 CLI/에디터 플러그인이라 폰에서 쓰기 어렵다.
- 근거: live-research(GitHub) + repo-internal(markdown은 단어/글자/줄 수만 계산, `apps/markdown/src/markdown.js:378-387`). LOW.

**P3. Jiwon, 24 — 한국 웹소설·에세이 작가 겸 취업 준비생 (한국)**
- Today: 폰/태블릿으로 쓰고, 자소서·원고지 분량과 NEIS 바이트를 웹 계산기에 붙여넣어 확인한다. 맞춤법은 네이버/다음/부산대 웹 검사기에 의존한다.
- Weekly ritual: 매일 짧게 집필, 지원 기간에는 자소서 글자수와 원고지 매수를 반복 확인한다.
- Frustration: 글자수 계산기는 광고·네트워크가 필요하고, 한국어 맞춤법 오픈소스(hanspell 191★, py-hanspell 359★)는 전부 외부 웹 서비스 호출이라 오프라인 미니앱에 쓸 수 없다. 원고지·NEIS 계산은 간단한데 앱이 없다.
- 근거: live-research(GitHub neis-counter 150★ MIT, wongoji/genkoyoshi 소형 저장소, textlint-ja AI 글쓰기 프리셋 1.2k★) + repo-internal(한국어 로케일 지원). LOW.

**P4. Alex, 33 — 독립 영화감독·영상 에세이스트**
- Today: Fountain 문법으로 시나리오를 쓰고 VS Code의 Better Fountain(459★)이나 Afterwriting(280★)으로 미리보기·통계를 본다. 촬영 전 스토리보드를 스케치한다.
- Weekly ritual: 새 에피소드/단편마다 대본 1편, 장면 리스트와 예상 상영 시간을 확인한다.
- Frustration: 폰/태블릿에서 Fountain 레이아웃과 장면 통계를 바로 보기 어렵고, Storyboarder(4.1k★)는 데스크톱 앱이다.
- 근거: live-research(GitHub Fountain.js 271★, Better Fountain 459★, Afterwriting 280★, Storyboarder 4.1k★). LOW.

## 포트폴리오 (생존: Validate/Advance 전부)

| # | 아이디어 | 판정 | 점수 | 렌즈 | 페르소나 | 핵심 근거 | 공수 | 구현 |
|---|---|---|---|---|---|---|---|---|
| 1 | **Subtitle Fix** — SRT/VTT를 붙여넣고 읽기 속도(CPS)·줄 길이·겹침·짧은 간격을 잡아 자동 보정 | Advance | 10/10 | both | P1, P4 | SubtitleEdit 15,551★ MIT의 `FixCommonErrors` 계열(`FixLongLines`, `FixShortGaps`, `Fix3PlusLines`, `FixShortLines`, `FixMarkup`) + subtitle.js 437★ MIT + AutoSubSync 1,308★ | S–M | natural-fit |
| 2 | **Prose Lint** — 영어 원고의 수동태·군더더기·상투어·AI 말투를 표시하고 가독성·읽기 시간을 보여줌 | Advance | 10/10 | both | P2, P3 | write-good 5,114★ MIT, vale 6,594★ MIT, proselint 4,614★ BSD-3, textlint 3,238★ MIT, textlint-ja AI-writing 프리셋 1,173★ MIT, retext 2,435★ MIT | S–M | natural-fit |
| 3 | **Count & Fit** — 플랫폼별 글자수(X 가중치, Instagram/YouTube/SEO), NEIS 바이트, 원고지 매수, 말하기 시간을 한 화면에 | Advance | 8/10 | both | P1, P2, P3 | twitter/twitter-text 3,142★ Apache-2.0(공식 가중치·URL 23자 규칙), neis-counter 150★ MIT, GenkoyoshiWriter·wongoji(원고지) | S | natural-fit |
| 4 | **Screenplay (Fountain)** — Fountain 시나리오를 실시간 업계 레이아웃으로 미리 보고 장면·대사·페이지·상영 시간 통계 | Advance | 8/10 | both | P4, P1 | Better Fountain 459★ MIT, Afterwriting 280★ MIT, Fountain.js 271★ MIT, ProLoser/screenwriter 71★ MIT | M | natural-fit |
| 5 | **Teleprompter** — 스크립트를 큰 글씨로 WPM 속도에 맞춰 스크롤, 미러·속도·글자 크기·화면 켜짐 유지 | Validate | 8/10 | both | P1, P4 | QPrompt 635★ GPL-3.0(이슈 #525 카메라 미리보기·녹화, #526 오프라인 음성 따라가기), manifestinteractive 386★ MIT/GPL, Imaginary Teleprompter 300★ GPL-3.0, scrollocue 134★, voice-activated 87★ MIT | S–M | natural-fit |
| 6 | **Cover Card** — 짧은 글/인용구를 1:1·4:5·16:9·OG 카드 PNG로 만들고 공유·저장 | Validate | 8/10 | both | P1, P2 | vercel/satori 14,349★ MPL-2.0, bubkoo/html-to-image 7,281★ MIT, vercel/og-image 4,031★, rishimohan/pika 699★, ogstudio 205★ | M | natural-fit |
| 7 | **Citation** — BibTeX/RIS 또는 직접 입력한 서지로 APA·MLA·Chicago·IEEE 참고문헌 생성·복사 | Validate | 8/10 | both | P2, P3 | citation-js 219★ MIT, citation.js 242★ MIT, citeproc-js 374★(CPAL/AGPL — 코드 사용 불가), CSL 스타일 9,700+ 요구 이슈 citation-js#92 | M | new-ground |

점수: 사용자 수요 0–3 · 프로젝트 적합도 0–2 · 구현 가능성 0–2 · 근거 유형 수(live-research + repo-internal = 2) · 차별성 0–1.
- 1 Subtitle Fix: 3·2·2·2·1. 이 카탈로그에 자막 도구가 없고, 모바일에서 흔한 "올리기 전 자막 검수" 마찰을 직접 해결한다. 파일 확장자 제약만 별도 해결/우회 필요.
- 2 Prose Lint: 3·2·2·2·1. 영어 규칙이 중심이라 한국어는 문장 길이·상투어·AI 말투 등 제한적으로만 제공해야 한다. 오탐(false positive)을 "제안"으로 다루는 UX가 핵심.
- 3 Count & Fit: 2·2·2·2·0 = 8/10 (수요 2, 적합 2, 구현 2, 근거 2, 차별 0). `markdown` 카운터(`apps/markdown/src/markdown.js:378-387`)와 `devtools` Text 탭(`apps/devtools/src/tools.js:292-327`: 문자·단어·줄·바이트 + 8가지 케이스 변환)이 이미 기본 카운트를 제공하므로, 플랫폼 한도·X 가중치·NEIS 바이트·원고지·CJK 읽기 시간에 좁혀야 한다. 가장 작은 S 공수.
- 4 Screenplay: 2·2·1·2·1. Fountain 파서·미리보기는 자연스럽지만 PDF/페이지 레이아웃과 `.fountain` 파일 저장(호스트 확장자 제한)이 미해결. 검증 필요.
- 5 Teleprompter: 2·2·1·2·1. 스크롤 프롬프터 자체는 R3 `screen.keepAwake`/`screen.orientation`으로 바로 가능하지만, 호스트에 실시간 카메라 오버레이가 없어 "폰 하나로 촬영+프롬프터"가 안 된다. 그래서 점수 밴드(8, Advance)와 달리 판정은 Validate.
- 6 Cover Card: 1·2·2·2·1. 인접 OG 이미지 도구의 인기는 강하지만 "폰에서 만드는 인용 카드" 수요는 추론이다. 디자인 템플릿·시스템 폰트 품질이 승부처. 점수 밴드와 달리 Validate.
- 7 Citation: 2·2·1·2·1. 인용 스타일 엔진/데이터의 라이선스와 정확성 부담. 자체 포매터로 좁히거나 서버 없이 BibTeX/RIS 파싱 + 주요 4개 스타일만 지원하는 스파이크 필요. 점수 밴드와 달리 Validate.

## 생존 아이디어의 킬 질문 답변

### 1. Subtitle Fix
- **Q1 누가/얼마나 자주**: P1 영상 크리에이터가 업로드 전 매 영상마다. 번역·자막 제작자도 매 작업마다.
- **Q2 더 쉬워지는 일**: 15.5k★ 데스크톱 Subtitle Edit의 "Fix common errors" 중 폰에서 할 수 있는 검사(과도한 CPS, 3줄 이상, 긴 줄, 짧은 표시 시간, 겹침, 짧은 간격)를 붙여넣기만으로 즉시 잡는다.
- **Q3 지렛대**: 자막별 CPS·줄 길이·간격 계산은 순수 함수로 테스트 가능하고, subtitle.js/SRT 파서가 참고 구현을 제공한다. 네트워크·계정·미디어 권한이 필요 없다.
- **Q4 왜 여기/지금**: 창작자 카테고리(영상) 앱이 거의 없다. 저장소에는 text diff/regex/markdown 패턴과 `share.compose`/`files.export` 패턴이 이미 있다.
- **Q5 중복**: Media Prep은 영상 자르기·사진 압축만 한다. SubtitleEdit은 데스크톱 C# 앱이라 이 카탈로그와 겹치지 않는다. 기존 Park "음성→자막(R6)"은 음성 인식이고 이건 기존 자막 검수라 다르다.
- **Q6 최소 버전**: 붙여넣기/`<input type=file accept=".srt,.vtt,.txt">` 파일 열기(전 런타임에서 권한 없이 동작, `docs/native-media-bridge.md:150-154`, `apps/voxel-studio/src/app.js:75,783` 선례) → SRT/VTT 파싱 → 이슈 목록(클릭 시 해당 큐 점프) → 오프셋 이동·자동 줄바꿈·겹침/짧은 간격 보정 → 복사/공유/브라우저 `.srt` 다운로드. R1 기본, 선택 R4 `share.compose`/`clipboard.write` 또는 `files.export` `.txt`. `.srt` 확장자 저장은 호스트 계약 확장 전까지 제한.
- **Q7 형제**: Prose Lint보다 명확한 창작 워크플로(업로드 직전)에 붙는다. Count & Fit보다 대체 불가능성이 크다.
- **Q8 기회비용**: 자막 파서·보정 규칙에 S–M 공수를 쓴다. 모바일 UI에서 긴 자막 목록을 다루는 설계가 필요하다.
- **판정**: Advance. 라이선스는 MIT 계열 참고 구현뿐이라 원저작 가능.

### 2. Prose Lint
- **Q1**: P2 작가·학생·마케터가 글을 퇴고할 때 주 1–3회. P3 한국어 사용자는 제한된 규칙만.
- **Q2**: CLI/플러그인으로만 있던 영어 문장 검사와 가독성 점수를 폰에서 오프라인으로 즉시 얻는다. AI가 쓴 듯한 상투어(예: "delve", "tapestry", "it's not just X, it's Y")를 걸러내는 규칙은 2026–27년 textlint-ja AI-writing 프리셋 인기와 맞물린다.
- **Q3**: write-good·proselint·vale의 규칙을 참고해 순수 JS로 구현; 마크다운/코드 블록을 건너뛰는 처리(vale의 markup-aware, write-good 이슈 #63)와 위치 하이라이트가 차별점. R5 `speech.speak`로 문장 읽어주기는 선택 기능(현재 쓰는 앱 0개).
- **Q4**: 저장소에 markdown 렌더러·diff 뷰·regex 엔진이 있어 텍스트 분석 UI를 재사용하기 쉽다. US-first 시장과 맞는 영어 규칙이 핵심 수요.
- **Q5**: Markdown은 타이핑/미리보기, Diff는 두 문서 비교, Regex는 패턴 테스트. "내 원고 스타일 진단"은 겹치지 않는다. 한국어 맞춤법 검사기(네트워크 API)와도 다르다.
- **Q6**: 텍스트 붙여넣기 → 이슈 하이라이트 목록(규칙별 토글) → 클릭 점프 → 무시/수정 제안/복사 → 가독성·단어 수·읽기 시간·말하기 시간 카드. R1 + 선택 R4 `clipboard.write`/`share.compose`. 오프라인, 계정 없음.
- **Q7**: Type Tidy는 문장 품질이 아니라 타이포 정리라 Prose Lint의 "자동 수정" 기능으로 흡수 가능. Subtitle Fix보다 대상 사용자 폭이 넓다.
- **Q8**: 규칙 사전과 오탐 처리에 공수가 든다. 영어권 외 규칙은 정직하게 "일부 규칙만" 표기해야 한다.
- **판정**: Advance.

### 3. Count & Fit
- **Q1**: P1이 플랫폼별 캡션/제목 한도 확인 시 매 게시물마다; P2가 SEO 제목·메타 설명·과제 분량; P3가 자소서 글자수·원고지 매수·NEIS 바이트.
- **Q2**: 여러 웹 계산기와 markdown 통계를 오가던 일을 한 화면에서 끝낸다. X 가중치(CJK 2 등)와 URL 23자 규칙, 한국 NEIS 바이트(한글 3·영숫자/공백 1·엔터 2), 200자/400자 원고지 매수를 정확히 계산.
- **Q3**: twitter-text 공식 규칙(3.1k★, Apache-2.0)과 neis-counter(150★, MIT)의 계산식을 참고; 순수 함수로 테스트 가능.
- **Q4**: `markdown` 앱 카운터(`apps/markdown/src/markdown.js:378-387`)가 이미 기본 수요를 증명하지만 플랫폼 한도·원고지·바이트는 없다. /productivity/utilities 카테고리에 자연스럽다.
- **Q5**: Markdown 카운터와 겹치지 않도록 "플랫폼/원고지/바이트" 프리셋 중심으로 하고, 기본 단어 수는 결과 카드에만 둔다. 호스트 노트 앱의 글자수 기능과 겹칠 위험은 확인 필요.
- **Q6**: 텍스트 입력 → 프리셋 선택(미국 우선: X, Instagram, YouTube, SEO, Word manuscript; 한국 기기: NEIS, 원고지 200자; 일본어: 400자 원고지) → 진행 막대와 초과분 표시 → 복사. R1, 선택 R4 `clipboard.write`. S 공수.
- **Q7**: Prose Lint보다 작고 빠르게 출시 가능. 다만 차별성이 약간 낮다.
- **Q8**: 작은 공수지만 대시보드성 도구라 "한 가지 일" 원칙상 프리셋을 과도하게 늘리지 않아야 한다.
- **판정**: Advance.

### 4. Screenplay (Fountain)
- **Q1**: P4 영화감독·영상 에세이스트가 대본을 쓰거나 수정할 때; P1이 긴 영상 대본의 예상 시간을 볼 때.
- **Q2**: Fountain 문법을 그대로 쓰면 업계 표준 레이아웃 미리보기, 장면/대사/캐릭터 통계, 예상 상영 시간(1페이지≈1분)을 폰/태블릿에서 즉시 얻는다.
- **Q3**: Fountain.js/Better Fountain/Afterwriting이 검증한 파싱·레이아웃·통계 기능을 원저작 JS로 구현. 마크다운 편집기 패턴(분할 미리보기) 재사용.
- **Q4**: 저장소에 시나리오 도구가 없다. 문서 편집·미리보기·저장 패턴은 markdown 앱이 이미 증명.
- **Q5**: Markdown 앱과 저장 충돌 가능. 시나리오 전용 레이아웃·통계로 차별화. 호스트 노트 앱은 Fountain 레이아웃을 제공하지 않는다고 가정하나 확인 필요.
- **Q6**: Fountain 텍스트 입력(또는 `<input type=file accept=".fountain,.txt,.md">`로 열기) → 실시간 레이아웃 미리보기(장면 제목, 액션, 캐릭터, 대사, 전환, 제목 페이지) → 장면 목록/통계 → `.txt`/`.md`/복사 또는 브라우저 `.fountain` 다운로드. PDF 출력은 후속(호스트 `files.print`는 PDF 바이트 필요, AGENTS.md가 PDF를 호스트 네이티브 기능으로도 언급). R1, 선택 R4 `files.export`/`share.compose`.
- **Q7**: Teleprompter보다 작성·검토에 집중하고 파일 제약이 덜하다. Subtitle Fix와는 작성 vs 후반 작업으로 보완.
- **Q8**: 레이아웃/페이지네이션과 PDF 문제를 안고 가야 한다. 폰에서 장편 시나리오를 쓰는 수요는 미검증.
- **판정**: Advance(단, PDF는 스파이크에서 결정). 파일 확장자 제약 때문에 실질 가치는 미리보기·통계·복사 중심.

### 5. Teleprompter
- **Q1**: P1/P4가 영상 촬영 전 리허설이나 세컨드 스크린/태블릿/웹캠 환경에서.
- **Q2**: 스크립트를 WPM에 맞춰 자동 스크롤해 눈을 떼지 않고 읽는다. 미러 모드, 글자 크기/줄 간격, 일시정지, 속도 조절, 화면 켜짐 유지.
- **Q3**: R3 `screen.keepAwake`·`screen.orientation`(timer/metronome/pocket-beat/signal-lamp가 이미 사용)과 순수 스크롤 엔진. QPrompt·Imaginary Teleprompter는 GPL이므로 코드 복사 금지, 기능 참고만.
- **Q4**: 창작자 촬영 도구가 없고, R3 keepAwake/방향 잠금이 바로 쓸 수 있는 상태다.
- **Q5**: Timer/Countdowns와 겹치지 않는다. 호스트 카메라 기능과 결합할 수 없는 점이 최대 약점.
- **Q6**: 텍스트 저장(openStore) → 프롬프트 화면(큰 글씨, 스크롤, 속도/글자/미러/일시정지/처음으로) → keepAwake. R3, S 공수.
- **Q7**: Cover Card보다 작성 워크플로에 가깝고, QPrompt 이슈가 보여주는 수요는 크다. 다만 스크롤만으로는 약하다.
- **Q8**: "폰 하나로 촬영하며 프롬프터"가 불가능해 실제 사용이 태블릿/세컨드 폰/웹으로 제한된다. 카메라 프리뷰가 호스트에 생기면 재평가.
- **판정**: Validate. 스크롤 프롬프터+웹/태블릿 사용성을 먼저 스파이크.

### 6. Cover Card
- **Q1**: P1이 Shorts/Reels 커버·인용 카드, P2가 블로그 OG/뉴스레터 헤더를 만들 때 주 1–3회.
- **Q2**: 폰에서 글을 넣고 템플릿·비율을 골라 PNG를 만들어 바로 공유/저장. 디자인 앱 왕복을 없앤다.
- **Q3**: Canvas 2D 렌더링은 flipbook/seed-city에서 이미 PNG 생성·공유 패턴이 있고, `files.export`·`share.compose`가 `image/png`를 허용한다. 시스템 폰트로 CJK 포함 렌더 가능. Satori/html-to-image는 참고 라이브러리(MPL/MIT)지만 직접 번들하지 않고 원저작 캔버스 렌더가 가볍다.
- **Q4**: 라이프스타일/시각 도구(flipbook, wet-paint, voxel-studio, value-grid)는 있지만 "텍스트→소셜 카드"는 없다. writer/creator 교차점.
- **Q5**: Value Grid는 사진→그리드/팔레트, Media Prep은 사진·영상 편집; 텍스트 기반 카드 제작은 다르다. Flipbook과는 캔버스 기술만 공유.
- **Q6**: 텍스트/작가 입력 → 템플릿 4–6종, 비율 1:1·4:5·9:16·1200×630 → 폰트/색/정렬 조정 → PNG 공유/저장. R4 `files.export`, `share.compose`; 선택 media.pick은 배경 사진용(복잡해지면 빼기). M 공수.
- **Q7**: Typographer보다 창작 결과물이 눈에 보이고 공유 루프가 있다. 다만 디자인 품질이 낮으면 금방 버려진다.
- **Q8**: 템플릿 디자인·폰트 렌더링 품질에 시간이 든다. 폰트 파일을 번들하면 1MiB 예산이 빡빡해 시스템 폰트 의존이 필요.
- **판정**: Validate(디자인 스파이크 먼저).

### 7. Citation
- **Q1**: P2 대학원생·학부생, P3 지원자/연구자. 과제·논문 쓸 때 월 수회~주 1회.
- **Q2**: BibTeX/RIS/직접 입력에서 APA 7·MLA 9·Chicago·IEEE 형식을 만들어 복사. 참고문헌 형식 맞추는 시간을 줄인다.
- **Q3**: citation-js(MIT)가 BibTeX/RIS→CSL-JSON→스타일 출력을 제공하지만 번들 크기와 CSL 스타일 라이선스(다수 CC BY-SA) 확인 필요. citeproc-js는 CPAL/AGPL이라 번들 금지. 주요 4개 스타일 자체 포매터가 현실적.
- **Q4**: 저장소에 인용/참고문헌 앱이 없고, markdown·문서 도구와 자연스럽게 이어지지만 오프라인이라는 차별점이 있다.
- **Q5**: Markdown/Devtools와 겹치지 않음. 다만 정확성 기대가 높아 "4개 스타일, 학술 논문용"으로 명확히 제한해야 한다.
- **Q6**: BibTeX/RIS 붙여넣기 또는 폼 입력(저자·연도·제목·출판사·DOI/URL) → 스타일 선택 → 미리보기 → 복사/`.txt`/`.md`. R1 + R4 `clipboard.write`. 네트워크 DOI 조회는 오프라인 원칙상 제외(원하면 Worker 프록시 별도). M 공수.
- **Q7**: Prose Lint보다 좁고 정확성 리스크가 크다. 하지만 대학/연구 작가에게는 재사용성이 높다.
- **Q8**: 스타일 정확성·라이선스 검증 비용. 인용 스타일 라이브러리 전체를 넣으면 패키지 예산 초과 위험.
- **판정**: Validate.

## GitHub 근거 부록 (2027-01-02 조회)

| 저장소 | 스타 | 라이선스 | 이번 아이디어에서 쓰는 부분 |
| --- | ---: | --- | --- |
| SubtitleEdit/subtitleedit | 15,551 | MIT | FixCommonErrors 기능군(`src/libse/Forms/FixCommonErrors/FixLongLines.cs`, `FixShortGaps.cs`, `Fix3PlusLines.cs`, `FixShortLines.cs`, `FixMarkup.cs`), CPS·줄 길이 검사 개념 |
| gsantiago/subtitle.js | 437 | MIT | SRT/WebVTT 파싱·resync·stringify 참고 |
| zhw2590582/SubPlayer | 943 | MIT | 브라우저 자막 편집기 UX 참고(유지보수 중단 공지) |
| 1c7/srt-parser-2 | 71 | MIT | 깨진 타임스탬프 관대 파싱 |
| denizsafak/AutoSubSync | 1,308 | GPL-3.0 | 오디오 기반 자동 싱크 아이디어(코드 복사 금지) |
| btford/write-good | 5,114 | MIT | 수동태·weasel words·adverbs·clichés·wordy 규칙 |
| vale-cli/vale | 6,594 | MIT | markup-aware 산문 린트, 확장 규칙 |
| amperser/proselint | 4,614 | BSD-3-Clause | 방대한 영문 사용법·스타일 규칙 |
| textlint/textlint | 3,238 | MIT | 플러그형 자연어 린터 |
| textlint-ja/textlint-rule-preset-ai-writing | 1,173 | MIT | AI 말투 패턴 검출 프리셋(일본어; 아이디어 참고) |
| retextjs/retext | 2,435 | MIT | 자연어 AST/플러그인, smartypants·readability 계열 |
| cgiffard/TextStatistics.js | 194 | MIT | Flesch-Kincaid 등 가독성 공식 JS 구현 |
| twitter/twitter-text | 3,142 | Apache-2.0 | X 가중 글자수, URL 23자, conformance 테스트 |
| hjh010501/neis-counter | 150 | MIT | 한국 NEIS 바이트 계산(한글 3·영숫자/공백 1·엔터 2) |
| taggon/wongoji / Tsuteto/GenkoyoshiWriter | 1 / 8 | BSD-3 / MIT | 원고지 작성 유틸리티(수요는 약한 신호) |
| piersdeseilligny/betterfountain | 459 | MIT | Fountain 자동완성·미리보기·개요·통계·상영 시간 근사 |
| ifrost/afterwriting-labs | 280 | MIT(README) | Fountain→PDF, 페이지·대사 시간·장소·캐릭터 통계 |
| mattdaly/Fountain.js | 271 | MIT | Fountain 파서 참고 |
| ProLoser/screenwriter | 71 | MIT | 브라우저 Fountain 앱 |
| Cuperino/QPrompt-Teleprompter | 635 | GPL-3.0 | 텔레프롬프터 UX·이슈(#525 카메라 프리뷰·녹화, #526 오프라인 음성 따라가기) |
| manifestinteractive/teleprompter | 386 | MIT/GPL 이중 | 브라우저 프롬프터 기능(붙여넣기 텍스트 정리, 단축키, 자동 저장) |
| ImaginarySense/Imaginary-Teleprompter | 300 | GPL-3.0 | 웹 프롬프터 기능 참고 |
| soxofaan/scrollocue | 134 | — | 간단한 autocue 스크롤 |
| jlecomte/voice-activated-teleprompter | 87 | MIT | 음성 따라가기·인라인 힌트·단어 점프 UX(웹 음성인식은 호스트 미지원) |
| vercel/satori | 14,349 | MPL-2.0 | HTML/CSS→SVG OG 이미지 렌더링 개념 |
| bubkoo/html-to-image | 7,281 | MIT | DOM→PNG 아이디어 |
| vercel/og-image | 4,031 | — | OG 카드 생성 서비스 수요 |
| rishimohan/pika | 699 | — | 스크린샷·OG 이미지 디자인 |
| QuiiBz/ogstudio | 205 | — | OG 이미지 비주얼 에디터 |
| citation-js/citation-js | 219 | MIT | BibTeX/RIS/DOI→CSL-JSON→APA/Vancouver/RIS, 브라우저 지원 |
| larsgw/citation.js | 242 | MIT | Citation.js 레거시 |
| zotero/citeproc-js | 374 | CPAL/AGPL | CSL 인용 스타일 엔진(코드 사용 불가, 개념만) |
| typograf/typograf | 694 | MIT | 타이포 정리(공백·따옴표·대시·nbsp) — Park 후보 |
| wonderunit/storyboarder | 4,137 | 없음(저장소 API 기준) | 스토리보드 도구 — Park 후보 |
| ssut/py-hanspell / 9beach/hanspell | 359 / 191 | — | 한국어 맞춤법 — 외부 웹 API 호출이라 오프라인 불가(Kill) |
| hjh010501/neis-counter 등 | — | — | 위 표 참조 |

## Park (보류)

| 아이디어 | 보류 이유 | 가장 가까운 생존 아이디어 |
| --- | --- | --- |
| Type Tidy(타이포 정리: 따옴표·대시·공백, typograf 694★ MIT / retext-smartypants) | 이득이 주로 편의성이고, Prose Lint의 자동 수정/정리 모드로 흡수 가능 | 2 Prose Lint |
| Storyboard(스토리보드 패널 그리기, Storyboarder 4.1k★) | Flipbook의 캔버스 드로잉·onion skin·PNG 내보내기와 기능이 겹치고, 라이선스 미표기로 코드 재사용 불가. 데스크톱 대비 모바일 이점도 약함 | Flipbook(기존 앱) / 6 Cover Card |
| Read-aloud proofreader(R5 `speech.speak`로 원고 읽어주기) | iOS/OS의 읽어주기 접근성 기능과 겹칠 수 있고, 독립 앱보다 Prose Lint의 듣기 버튼이 적절. 현재 `speech.speak` 사용 앱 0개라는 미사용 신호는 있음 | 2 Prose Lint |
| Carousel Splitter / Instagram Grid Planner(긴 이미지 분할·피드 미리보기) | GitHub 직접 근거가 소형 저장소뿐이고 Media Prep·Cover Card와 겹침. 시각 창작 수요는 Cover Card 스파이크에서 먼저 검증 | 6 Cover Card / Media Prep |
| Writing Goal Tracker(일별 단어 수 목표·스트릭) | 호스트의 할 일/습관 기능과 겹치기 쉽고, GitHub에도 뚜렷한 대형 오픈소스가 없음(소형 WordPress 플러그인 위주) | 3 Count & Fit / Countdowns |
| Voice → Subtitle (R6 `audio.record`+`audio.transcribe`) | R6 호스트 구현이 남아 있음(`docs/native-bridge-todo.md:185-188`). 이전 `/ideate`에서도 Park된 항목이라 유지 | 1 Subtitle Fix |
| UTM Builder / Link Builder(뉴스레터·캠페인 링크) | GitHub 근거가 소형(≤73★)이고, 저장소의 Dev Tools URL 도구와 인접. 작가/크리에이터 고유 문제가 약함 | 기존 Dev Tools 개선 |

## Kill (탈락)

| 아이디어 | 탈락 이유 | 가장 가까운 생존 아이디어 |
| --- | --- | --- |
| 한국어 맞춤법 검사기(네이버·다음·부산대 API 래퍼) | `hanspell`·`py-hanspell` 등은 외부 웹 서비스 호출이 필수라 오프라인·무네트워크 원칙 위반. 자체 규칙 엔진은 범위 과대 | 2 Prose Lint(제한적 규칙) |
| AI 글쓰기 어시스턴트/리라이터 | API 키·계정·네트워크 필요, 오프라인 미니앱 정책 위반. 어떤 프로젝트에나 해당하는 범용 아이디어 | 2 Prose Lint |
| 소설 집필 플래너/아웃라인/노트(Zettlr·Manuskript류) | Snapnote가 노트 앱이고 AGENTS.md가 노트·할 일 중복을 금지. 구조화된 노트는 호스트 기능과 정면 충돌 | 기존 Markdown / 4 Screenplay |
| 캐릭터 이름 생성기·글쓰기 프롬프트 생성기 | GitHub 저장소 품질이 낮고(0–10★ 다수) 재방문 빈도·반복 업무가 약함. Pick과도 인접 | 없음(기존 Pick) |
| 유튜브 챕터/설명 생성기 | 강한 오픈소스 근거 부족, 계산이 단순해 "웹 검색보다 낫다"는 기준 약함. 스크립트/자막 앱의 부가 기능 수준 | 4 Screenplay / 1 Subtitle Fix |
| 노벨/웹소설 AI 문장 생성 | 네트워크·API 필요, 창작 윤리·저작권 문제, 범용 | 2 Prose Lint |

## 추가 repo-internal 신호 (Explore 서브에이전트 전달·직접 재확인)

- **파일 입력은 이미 전 런타임에서 무권한으로 가능**: `<input type="file">`을 두 호스트 모두 지원(`docs/native-media-bridge.md:150-154`), Voxel Studio가 JSON 프로젝트 import에 사용(`apps/voxel-studio/src/app.js:75,783`). 새 writer 앱의 `.srt/.vtt/.fountain/.txt/.md` 열기에 활용 가능. R6 `files.pick`을 기다릴 필요 없음. 단, export 확장자 allowlist는 별개.
- **카운트 중복과 CJK 공백 분할 한계**: `apps/markdown/src/markdown.js:378-387`과 `apps/devtools/src/tools.js:292-327`이 각각 카운트를 구현. 둘 다 단어 수를 공백으로만 분리해 중국어·일본어 무공백 문장은 1단어/1분으로 계산되는 약점이 있다. Count & Fit은 이 중복을 피하고 CJK 가중치·원고지·NEIS 바이트로 좁혀야 하며, 기존 앱 카운터 개선은 별도 PR 후보.
- **Runtime 3 UI 연산 대부분 미사용**: `screen.keepAwake`만 4개 앱이 사용하고 `screen.orientation`, `ui.navigation`, `ui.dialogs`, `links.compose`, `clipboard.write`는 사용 앱 0개. Teleprompter의 방향 잠금/메뉴/닫기 확인, 작성 앱의 제목·저장 메뉴에 바로 쓸 수 있다. `clipboard.read`/`write`(R4/R3, 50,000자 제한)도 미사용이라 "붙여넣기" 버튼과 복사 흐름에 활용 가능(`docs/native-data-bridge.md:139,158-164`).
- **Markdown Editor는 수입/출력이 한 방향**: `.md` 내보내기만 있고 파일 열기·HTML/PDF 출력·인쇄가 없다. 호스트 `files.open`/`files.print`를 쓰는 앱은 0개. 새 writer 앱이 `files.export`(txt/md/pdf/png)와 `<input type=file>`을 조합할 여지가 크다. 단 AGENTS.md:16은 PDF를 호스트 네이티브 기능 목록에 넣으므로 PDF 생성 기능은 호스트 중복 여부를 먼저 확인해야 한다.
- **다중 프로젝트·편집 가능 프로젝트 파일 선례**: Voxel Studio만 24개 프로젝트 슬롯과 JSON project export/import를 제공(`apps/voxel-studio/src/projects.js:7-9,79-105`). 대부분 writing/creative 앱은 단일 슬롯(`markdown` `draft`, `flipbook` `project`, `wet-paint` `painting`)이라, 브리프 작성 시 여러 원고를 다루는 writer 앱이 필요하면 이 패턴을 참고한다.
- **호스트 네이티브 경계**: `docs/adr/README.md:16-17`은 카메라·마이크·온디바이스 모델·노트 DB가 필요한 도구는 네이티브로 남긴다고 명시. Teleprompter의 카메라 오버레이 불가, AI 글쓰기 어시스턴트 Kill, 노트 플래너 Kill의 근거가 된다. `apps/markdown`이 이미 "Markdown notes"를 점유하고 있어 일반 노트 앱과 겹치면 안 된다.

## 이전 아이디어와의 관계

- 이전 `ideas/README.md`의 Kill/Park 항목 중 이번 후보와 겹치는 것은 "음성→자막(R6)" Park 하나다. R6 호스트가 아직 미출시이므로 그대로 유지.
- 스캔·OCR·번역·PDF·포커스 타이머·할 일은 AGENTS.md 금지/호스트 기능과 겹치므로 이번 후보에서도 제외.
- 새 후보는 모두 신규 미니앱이며, 기존 `markdown`·`diff`·`regex`·`flipbook`·`media-prep`·`value-grid`를 확장하지 않는다.

## 공개 사항

- 이번 실행은 전체 `/ideate deep`이 아니라 "작가·크리에이터 도구"에 좁힌 집중 리서치다. 외부 조사는 GitHub 검색·README·메타데이터·이슈에 한정했고, Reddit/HN/제품 리뷰 등 일반 웹 조사는 하지 않았다.
- 수요 근거는 대부분 GitHub 스타·이슈·README 기능 목록이다. 실제 이 카탈로그 사용자 인터뷰·세션 기록·설치 데이터는 확인하지 않았으므로 모든 페르소나는 LOW-CONFIDENCE다.
- Snapnote 네이티브 도구 목록(비공개)과의 중복은 확인하지 못했다. 특히 Prose Lint, Count & Fit, Markdown 인접 기능은 호스트 기능과 겹칠 위험이 있다.
- GitHub 스타/라이선스는 2027-01-02 UTC 기준이며 곧 변할 수 있다. 일부 저장소(`afterwriting-labs`, `manifestinteractive/teleprompter`, `wonderunit/storyboarder`)는 GitHub API 라이선스 필드와 README/실제 라이선스가 달라 원문을 직접 확인했다.
- 프롬프트 인젝션은 발견되지 않았다.
