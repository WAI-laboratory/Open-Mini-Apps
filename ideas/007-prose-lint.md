# 007 — Prose Lint (영문 원고 다듬기) 디자인 스파이크 브리프

> 브리프 for a design spike. 조사하고 프로토타입만 한다. 출시하지 않는다.
> Drift check: `git diff --stat ad44c94..HEAD -- apps/markdown/src/markdown.js apps/devtools/src/tools.js docs/native-media-bridge.md docs/native-data-bridge.md docs/native-bridge-todo.md tools/lib/contract.js AGENTS.md CONTRIBUTING.md` — 결과가 비어 있지 않으면 근거 파일이 바뀐 것이므로 스파이크 전에 다시 검증한다.
> 계획 시점: `ad44c94` (`main`), 2027-01-02.

- **Status**: SELECTED
- **Verdict**: Advance
- **Score**: 10/10 (수요 3 · 적합 2 · 구현 2 · 근거 2 · 차별 1)
- **Lenses**: both — inside-out(저장소 텍스트 도구·`<input type=file>`·kit 패턴), outside-in(live-research: GitHub write-good·vale·proselint·textlint·retext·TextStatistics.js)
- **Effort (coarse)**: S–M (스파이크는 하루)
- **Planned at**: `ad44c94` on 2027-01-02

## The idea

영문 원고를 붙여넣거나 파일로 열어 오프라인으로 문장을 다듬는 미니앱이다. 가능한 수동태, 부사, 애매한 표현(weasel words), 군더더기 구문, 상투어(cliché), AI가 쓴 듯한 상투적 표현, 연속 반복 단어, 긴 문장을 표시하고, Flesch Reading Ease와 대략적인 학년 수준, 읽기 시간을 보여준다. 코드 블록·인라인 코드·URL·HTML 태그는 검사에서 제외하고, 결과는 위치·줄 번호·주변 발췌와 함께 카드로 보여준다. 원문은 절대 저장하거나 전송하지 않으며, 사용자는 문제 목록을 보고 필요한 부분만 직접 고친다.

## Who wants this and why now

- **P2 Daniel, 41 — 뉴스레터·블로그 작가 겸 대학원생 (LOW-CONFIDENCE)**: 주 1–2회 글을 발행하고 퇴고할 때 수동태·상투어·긴 문장을 눈으로 찾는다. CLI 린터(write-good 5,114★ MIT, vale 6,594★ MIT, proselint 4,614★ BSD-3-Clause, textlint 3,238★ MIT)는 강력하지만 폰에서 쓰기 어렵다.
- **P3 Jiwon, 24 — 한국 웹소설·에세이 작가 겸 취업 준비생 (LOW-CONFIDENCE)**: 영어권 독자용 소개글·지원서 영문 초안을 다듬을 때 제한적으로 도움을 받을 수 있다. 한국어 맞춤법 전체 검사는 범위 밖이다.
- **강한 신호**: 2026–27년에는 `textlint-ja/textlint-rule-preset-ai-writing`(1,173★ MIT)처럼 "AI가 쓴 듯한 문장 패턴"을 구조적으로 잡는 규칙이 등장했다. `retextjs/retext`(2,435★ MIT)는 가독성·smartypants·표현 단순화 플러그인 생태계를, `cgiffard/TextStatistics.js`(194★ MIT)는 Flesch-Kincaid 등 가독성 공식을 제공한다.
- **한계**: 인터뷰·세션 기록·설치 데이터가 없다. 페르소나는 GitHub 인기와 저장소 구조에서 추론한 LOW-CONFIDENCE 가설이다.

## Why this project, why cheap

- 58개 앱 중 문장 스타일·가독성을 검사하는 앱이 없다. `markdown`은 미리보기와 단어/글자/줄 수만, `devtools` Text 탭은 문자·단어·바이트와 대소문자 변환만, `diff`는 두 문서 비교만 한다.
- 검사 규칙·문장 분리·가독성 계산은 DOM 없는 순수 ES 모듈로 작성해 Jest로 고정할 수 있다. `apps/markdown/src/markdown.js`, `apps/diff/src/diff.js`, `apps/regex/src/regex.js`가 같은 패턴의 선례다.
- 파일 열기는 `<input type="file">`로 모든 런타임에서 권한 없이 동작한다(`docs/native-media-bridge.md:150-154`, Voxel Studio 선례 `apps/voxel-studio/src/app.js:75,783`). `.txt`/`.md` 파일을 바로 열 수 있다.
- 결과 복사는 kit의 `copyText`로 되고(`apps/diff/src/app.js:1,43-46`), Runtime 1·`permissions: []`·`network: []`·`offline: "full"`로 충분하다. 1MiB 예산 안에 쉽게 들어간다.
- 이 앱은 원문을 저장하지 않으므로 `openStore`가 필요 없다. 프라이버시 요약에 "텍스트를 저장하거나 보내지 않는다"고 정확히 쓸 수 있다.

## Trade-offs and risks

- **영어 전용**: 규칙과 가독성 공식은 영어 산문 기준이다. 한국어 맞춤법 검사기(`hanspell`·`py-hanspell`)는 네이버·다음·부산대 웹 API 호출이 필요해 오프라인 원칙 위반이고, 한국어 형태소 분석 규칙 엔진은 범위를 넘는다. UI는 11개 언어로 제공하되 "영어 산문 기준"임을 앱 안에 명시해야 한다.
- **오탐**: 수동태·부사·weasel·AI 말투 규칙은 문맥을 완벽히 이해하지 못한다. "제안"으로 표현하고, 문제 카드에 원문 발췌를 보여 주며, 자동 수정은 하지 않는다.
- **AI 말투 판정의 민감성**: 특정 표현("delve into", "tapestry", "it's not just X, it's Y" 등)을 "가능성"으로만 표시한다. 작가를 평가하거나 AI 사용을 단정하지 않는다.
- **가독성 공식의 한계**: 음절 추정과 Flesch 공식은 근사치이며, 학술·기술 문서에는 과소/과대 평가될 수 있다. 점수와 함께 "영어 산문 기준 근사치"임을 표시한다.
- **코드/URL 제외**: 마크다운 초안에서 펜스 코드·인라인 코드·URL·HTML 태그를 검사하면 오탐이 늘어난다(write-good 이슈 #63). 같은 길이의 공백으로 마스킹해 오프셋을 유지하고 원문 발췌만 복원한다.
- **호스트 중복 미확인**: Snapnote 네이티브 도구에 문장 스타일 검사가 있는지 확인되지 않았다. 번역·OCR과는 다른 기능이지만 첫 단계에서 중복 여부를 확인한다.
- **라이선스**: write-good·vale·textlint·retext·TextStatistics.js는 MIT, proselint는 BSD-3-Clause라 규칙 아이디어 참고는 가능하다. 코드를 가져오면 작고 라이선스 헤더를 포함해야 하며(`CONTRIBUTING.md:36-37`), 가능하면 자체 규칙 사전으로 구현한다.

## Open questions

1. **규칙 범위**: 수동태, 부사, weasel, 군더더기, 상투어, AI 말투, 반복 단어, 긴 문장 중 어떤 규칙이 오탐 없이 유용한가? 초기엔 몇 개로 좁힐 것인가?
2. **임계값**: 긴 문장 기준(예: 30단어), 부사 허용 목록(only, early, likely 등), weasel 목록, AI 말투 목록과 패턴을 어떤 근거로 정할 것인가?
3. **가독성**: Flesch Reading Ease와 학년 수준을 보여 줄 때 음절 추정 오차를 어떻게 표시할 것인가? 읽기 시간은 200 wpm(기존 markdown 앱과 동일)으로 할 것인가?
4. **마스킹**: 펜스 코드·인라인 코드·URL·HTML 태그·마크다운 링크 목적지를 같은 길이로 마스킹하는 방식이 오프셋과 발췌를 안정적으로 유지하는가?
5. **UI**: 문제 카드에 줄 번호·규칙 이름·원문 발췌(일치 부분 강조)·대체 표현 제안을 어떻게 보여 줄 것인가? 긴 원고에서 목록이 길어질 때 필터와 200개 상한으로 충분한가?
6. **중복 확인**: Snapnote 네이티브에 문장 스타일/가독성 검사 기능이 있는가? 또 이미 있는 Markdown·Dev Tools·Diff와 사용자에게 혼동될 만큼 겹치지 않는가?

## Spike plan

1. **근거 재확인·중복 확인 (0.5시간)** — `AGENTS.md`, `CONTRIBUTING.md:36-37`, `docs/native-media-bridge.md:150-154`, `apps/markdown/src/markdown.js:378-387`, `apps/devtools/src/tools.js:292-327`, `apps/diff/src/app.js:1-46`을 다시 읽는다. Snapnote 네이티브 도구 중복 여부를 메인테이너에게 묻는다. **알 수 있는 것**: 금지/중복 범위와 사용할 수 있는 입출력 경로.
2. **규칙·문장 분리 프로토타입 (2–3시간)** — DOM-free 모듈로 마스킹, 문장 분리, 단어/음절 추정, 규칙 8종(수동태, 부사, weasel, 군더더기, 상투어, AI 말투, 반복 단어, 긴 문장)을 구현하고 합성 샘플과 직접 쓴 원고 3–4개(또는 공개 도메인 짧은 글)로 오탐을 기록한다. **알 수 있는 것**: 규칙별 정밀도와 임계값.
3. **가독성 공식 검증 (1시간)** — Flesch Reading Ease·Flesch-Kincaid Grade의 계산을 알려진 예시로 검증하고, 음절 추정의 한계를 기록한다. **알 수 있는 것**: 점수 표시 방식과 면책 문구.
4. **오프셋/마스킹 검증 (1시간)** — 코드 블록·인라인 코드·URL·HTML 태그가 섞인 마크다운 원고에서 이슈 오프셋이 원문 발췌와 정확히 맞는지 테스트한다. **알 수 있는 것**: 마스킹이 줄 번호·발췌를 깨뜨리지 않는지.
5. **최소 UI 프로토타입 (1–2시간)** — 입력/파일 열기/예시/지우기, 요약(문제 수·가독성·읽기 시간), 필터 칩, 문제 카드, 복사 버튼을 갖춘 한 화면을 만든다. 375px 폰·다크 모드에서 확인한다. **알 수 있는 것**: 퇴고 흐름이 한 손으로 끝나는지.
6. **판단 (0.5시간)** — 아래 결정 기준에 따라 Build/Reshape/Drop을 고르고 결과를 남긴다(브랜치, `status: "draft"`). 출시·발행은 하지 않는다.

## Decision criteria

- **Build로 간다**:
  - 규칙 8종과 가독성 계산이 합성 샘플에서 오탐이 통제 가능하고 설명 가능한 결과를 낸다.
  - 마스킹 후에도 이슈 오프셋·줄 번호·발췌가 정확하다.
  - 오프라인 Runtime 1, 권한 없음, 1MiB 이내, 11개 로케일 UI로 구현 가능하다.
  - 기존 Markdown/Dev Tools/Diff와 사용자 가치가 명확히 다르다(스타일 진단 vs 작성/카운트/비교).
- **Reshape로 간다**:
  - 오탐이 많다 → 규칙을 줄이고 "AI 말투" 같은 민감한 규칙은 별도 토글로 분리하거나 설명형 힌트만 제공.
  - 가독성 점수가 오해를 부른다 → 점수 대신 "평균 문장 길이·긴 문장 비율" 같은 관찰 지표로 바꾼다.
  - Markdown/Dev Tools와 혼동된다 → 이름·설명을 "영문 퇴고 도우미"로 좁히고 Markdown 앱에서 링크하지 않는다.
- **Drop으로 간다**:
  - 호스트 네이티브에 같은 기능이 이미 있거나, 영어 전용이라는 한계를 설명해도 대상 사용자 가치가 약하다.
  - 오프라인·권한 없음·1MiB 예산을 지킬 수 없다.
  - 규칙 오탐을 통제할 수 없어 신뢰할 수 있는 제안을 제공하지 못한다.

## Kickoff prompt

> Copy-paste to start this spike in any session or agent.
```text
Read /Users/sobabear/orca/workspaces/Open-Mini-Apps/elephantfish/ideas/007-prose-lint.md in full before doing anything. It is a design-spike brief: follow the Spike plan, answer the Open questions, and report against its Decision criteria. Scope: an offline English prose style and readability checker for Open Mini Apps. Do not build beyond the spike and do not publish; prototype work stays on a branch with status "draft". Verify each step with the commands and observations named in the brief, and stop at any risk or duplicate host feature you find.
```
