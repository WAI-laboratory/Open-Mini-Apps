# 009 — Screenplay (Fountain) 디자인 스파이크 브리프

> 브리프 for a design spike. 조사하고 프로토타입만 한다. 출시하지 않는다.
> Drift check: `git diff --stat d009da2..HEAD -- apps/markdown/src/app.js apps/markdown/src/markdown.js docs/native-media-bridge.md docs/native-data-bridge.md docs/developer-guide.md tools/lib/contract.js AGENTS.md CONTRIBUTING.md` — 결과가 비어 있지 않으면 근거 파일이 바뀐 것이므로 스파이크 전에 다시 검증한다.
> 계획 시점: `d009da2` (`main`), 2027-01-02.

- **Status**: SELECTED
- **Verdict**: Advance
- **Score**: 8/10 (수요 2 · 적합 2 · 구현 1 · 근거 2 · 차별 1)
- **Lenses**: both — inside-out(markdown 편집·미리보기 패턴, `<input type=file>`), outside-in(live-research: Better Fountain·Afterwriting·Fountain.js)
- **Effort (coarse)**: M
- **Planned at**: `d009da2` on 2027-01-02

## The idea

Fountain 문법으로 시나리오를 쓰고, 업계 표준에 가까운 레이아웃 페이지를 실시간으로 미리 보는 오프라인 미니앱이다. 제목 페이지, 장면 제목(INT./EXT.), 액션, 인물 이름과 확장자(V.O.), 지문(parenthetical), 대사, 전환(CUT TO:, FADE OUT.), 중앙 정렬을 파싱해 종이 느낌의 시나리오 페이지로 보여 준다. 장면 수, 인물별 대사 단어 수, 액션·대사 단어 수, 예상 페이지 수(55줄/페이지), 예상 상영 시간(1페이지≈1분)을 함께 제공하고, Fountain 원문 복사와 `.fountain` 브라우저 다운로드를 지원한다.

## Who wants this and why now

- **P4 Alex, 33 — 독립 영화감독·영상 에세이스트 (LOW-CONFIDENCE)**: Fountain으로 대본을 쓰고 VS Code의 Better Fountain(459★ MIT)이나 Afterwriting(280★ MIT)으로 미리보기·통계를 본다. 폰/태블릿에서 장면·페이지·상영 시간을 바로 보고 싶다.
- **P1 Maya, 29 — 1인 숏폼·영상 크리에이터 (LOW-CONFIDENCE)**: 긴 영상의 대본을 쓰고 예상 길이를 확인할 때 간단히 사용할 수 있다.
- **신호**: `mattdaly/Fountain.js`(271★ MIT) 파서, `piersdeseilligny/betterfountain`(459★ MIT)의 레이아웃 미리보기·개요·통계·상영 시간 근사, `ifrost/afterwriting-labs`(280★ MIT)의 페이지·대사 시간·장소·캐릭터 통계가 검증된 기능군이다. `ProLoser/screenwriter`(71★ MIT)도 브라우저 Fountain 앱을 보여 준다.
- **한계**: 인터뷰·세션 기록이 없다. GitHub 저장소 인기와 저장소 구조에서 추론한 LOW-CONFIDENCE 가설이며, 시나리오 작성은 일반 대중보다 좁은 틈새 시장이다.

## Why this project, why cheap

- 58개 앱 중 시나리오·각본 도구가 없다. `markdown`이 분할 미리보기·텍스트 저장·복사 패턴을 증명하고, `diff`·`regex`·`prose-lint` 같은 DOM-free 텍스트 모듈 선례가 있다.
- Fountain 파싱·통계·페이지 추정은 순수 ES 모듈로 작성해 Jest로 고정할 수 있다. 레이아웃은 CSS(고정폭 글꼴, 들여쓰기, 종이색 카드)로 표현하므로 캔버스·외부 라이브러리가 필요 없다.
- 파일 열기는 `<input type="file">`로 모든 런타임에서 권한 없이 동작한다(`docs/native-media-bridge.md:150-154`). `.fountain`/`.txt` 대본을 바로 열 수 있다.
- Runtime 1·`permissions: []`·`network: []`·`offline: "full"`로 충분하다. 스크립트를 저장하지 않으므로 `openStore`가 필요 없다.

## Trade-offs and risks

- **Fountain 전체 문법이 아니다**: 제목 페이지, 장면 제목, 강제 전환, 액션, 인물·확장자·지문·대사, 전환, 중앙 정렬, 씬 번호, 인라인 노트 제거, 보네야드/섹션/시놉시스/페이지 브레이크 건너뛰기를 지원한다. 양쪽 대사(dual dialogue) 나란히 배치, 가사, 강제 액션 등은 단순화한다.
- **PDF 없음**: `files.export` 허용 목록에 `.fountain`이 없고(`docs/native-data-bridge.md:112-130`), AGENTS.md가 PDF를 호스트 네이티브 기능으로 언급한다. 따라서 결과물은 복사와 브라우저 `.fountain` 다운로드이며, PDF는 후속 과제다.
- **페이지·시간 추정은 근사**: 55줄/페이지, 액션 60자·대사 35자 줄바꿈, 1페이지≈1분으로 계산한다. 실제 폰트·여백·페이스에 따라 달라지므로 "예상"으로 표시하고 도움말에 가정을 밝힌다.
- **영어 중심 규칙**: Fountain의 대문자 인물 이름·전환 규칙은 영어권 관행이다. 한국어 대본은 `@인물` 강제 인물 표기나 장면 접두사가 필요할 수 있음을 안내한다.
- **호스트 중복 미확인**: Snapnote 네이티브 도구에 시나리오 포맷 도구가 있는지 확인되지 않았다. 노트 앱과 달리 Fountain 전용 레이아웃·통계가 핵심 차별점이다.

## Open questions

1. **문법 범위**: 어떤 Fountain 요소를 지원하고 어떤 요소를 명시적으로 제외할 것인가? 제목 페이지 키는 Title/Credit/Author/Authors/Source/Draft date/Contact/Copyright/Notes로 충분한가?
2. **인물 판별**: 대문자 한 줄 + 다음 줄 비어 있지 않음이라는 규칙이 오탐/누락 없이 동작하는가? `@강제`, `^` 양쪽 대사 표기, 확장자 `(V.O.)`, `(O.S.)`는?
3. **레이아웃 정확도**: 390px 폰에서 대사 들여쓰기(20%)·인물(36%)·지문(28%)과 Courier 계열 글꼴이 읽기 좋은가? 다크 모드에서 종이 카드가 과하게 밝지 않은가?
4. **페이지·시간 추정**: 55줄/페이지, 줄바꿈 폭, 1페이지≈1분 가정이 일반적인 체감과 맞는가? "예상" 표기와 면책 문구가 충분한가?
5. **출력 경로**: 복사 + 브라우저 `.fountain` 다운로드로 충분한가? PDF가 필요하면 호스트 계약/네이티브 인쇄와 어떻게 연결할 것인가?
6. **중복 확인**: Snapnote 네이티브에 시나리오/포맷 도구가 있는가? `markdown` 앱과의 차이가 목록 문구에서 명확한가?

## Spike plan

1. **근거 재확인·중복 확인 (0.5시간)** — `apps/markdown/src/app.js`, `docs/native-data-bridge.md:112-130`, `docs/native-media-bridge.md:150-154`, `AGENTS.md`를 다시 읽고 네이티브 중복을 확인한다. **알 수 있는 것**: 출력 경로와 차별화 범위.
2. **Fountain 파서 프로토타입 (2–3시간)** — 순수 모듈로 제목 페이지, 장면, 인물·지문·대사, 전환, 중앙 정렬, 노트/보네야드/섹션/시놉시스 처리를 구현하고 테스트한다. **알 수 있는 것**: 지원 문법 범위와 경계 사례.
3. **통계·페이지 추정 검증 (1시간)** — 장면 수, 인물별 대사 단어, 액션/대사 단어, 55줄/페이지와 상영 시간 근사를 샘플로 확인한다. **알 수 있는 것**: 표시 형식과 면책 문구.
4. **레이아웃 미리보기 프로토타입 (1–2시간)** — 종이 카드에 제목 페이지·장면·액션·인물·지문·대사·전환을 렌더링하고 375px 폰·다크 모드·한국어 UI에서 확인한다. **알 수 있는 것**: 들여쓰기·가독성·밀도.
5. **판단 (0.5시간)** — 아래 결정 기준에 따라 Build/Reshape/Drop을 고르고 결과를 남긴다(브랜치, `status: "draft"`). 출시·발행은 하지 않는다.

## Decision criteria

- **Build로 간다**:
  - Fountain 핵심 요소 파싱·통계·페이지 추정이 합성 샘플에서 기대값과 일치하고, 미리보기가 시나리오 페이지처럼 읽힌다.
  - 375px 폰·다크 모드에서 레이아웃이 깨지지 않고, 기존 Markdown 앱과 차별화된다.
  - 오프라인 Runtime 1, 권한 없음, 1MiB 이내, 11개 로케일 UI로 구현 가능하다.
- **Reshape로 간다**:
  - 문법 범위가 너무 좁다 → 장면·액션·인물·대사만이라도 명확히 "간단 Fountain" 도구로 좁힌다.
  - 페이지 추정이 오해를 부른다 → 페이지·시간을 빼고 장면 수·단어 수만 남긴다.
  - PDF 요구가 강하다 → 브라우저 인쇄/별도 PDF 도구로 안내.
- **Drop으로 간다**:
  - 호스트 네이티브나 기존 앱과 실질적으로 중복되거나, 모바일에서 시나리오 작성 수요가 확인되지 않는다.
  - 오프라인·권한 없음·1MiB 예산을 지킬 수 없다.

## Kickoff prompt

> Copy-paste to start this spike in any session or agent.
```text
Read /Users/sobabear/orca/workspaces/Open-Mini-Apps/elephantfish/ideas/009-screenplay.md in full before doing anything. It is a design-spike brief: follow the Spike plan, answer the Open questions, and report against its Decision criteria. Scope: an offline Fountain screenplay editor with live screenplay layout preview, cast/scene stats and page/time estimates for Open Mini Apps. Do not build beyond the spike and do not publish; prototype work stays on a branch with status "draft". Verify each step with the commands and observations named in the brief, and stop at any risk or duplicate host feature you find.
```
