# 006 — Subtitle Fix (자막 검수·보정) 디자인 스파이크 브리프

> 브리프 for a design spike. 조사하고 프로토타입만 한다. 출시하지 않는다.
> Drift check: `git diff --stat 5585949..HEAD -- apps/markdown/src/markdown.js apps/devtools/src/tools.js apps/flipbook/src/export.js docs/native-data-bridge.md docs/native-media-bridge.md docs/native-input-bridge.md docs/adr/README.md tools/lib/contract.js AGENTS.md CONTRIBUTING.md` — 결과가 비어 있지 않으면 근거 파일이 바뀐 것이므로 스파이크 전에 다시 검증한다.
> 계획 시점: `5585949` (`main`), 2027-01-02.

- **Status**: SELECTED
- **Verdict**: Advance
- **Score**: 10/10 (수요 3 · 적합 2 · 구현 2 · 근거 2 · 차별 1)
- **Lenses**: both — inside-out(저장소 텍스트 도구·`<input type=file>`·PNG/텍스트 export 패턴), outside-in(live-research: GitHub SubtitleEdit·subtitle.js·SubPlayer·AutoSubSync·srt-parser-2)
- **Effort (coarse)**: S–M (스파이크는 하루)
- **Planned at**: `5585949` on 2027-01-02

## The idea

폰이나 태블릿에서 SRT/VTT 자막을 붙여넣거나 파일로 열고, 업로드 전에 자막 품질을 빠르게 검수·보정하는 오프라인 미니앱이다. 자막 큐마다 읽기 속도(CPS, characters per second), 한 줄 최대 글자 수, 줄 수(3줄 이상), 표시 시간(너무 짧음/너무 김), 큐 겹침, 큐 사이 간격(너무 좁음/넓음), 빈 큐·중복 텍스트, 남아 있는 마크업(`<i>`, `{\an8}` 등)을 표시한다. 사용자는 문제 목록을 눌러 해당 큐로 점프하고, 오프셋 전체 이동(±ms), 공백 기준 줄바꿈, 짧은 표시 시간 연장, 겹침/짧은 간격 조정 같은 보정을 실행한 뒤 결과를 복사·공유·다운로드한다. 데스크톱 Subtitle Edit(15,551★, MIT)의 "Fix common errors" 중 모바일에서 자주 필요한 부분을 오프라인으로 가져오는 것이 목표다.

## Who wants this and why now

- **P1 Maya, 29 — 1인 숏폼 영상 크리에이터 (LOW-CONFIDENCE)**: 자동 생성 자막의 타이밍·줄바꿈이 틀어졌을 때 데스크톱 앱을 열기 번거롭다. 매주 2–4개 영상을 올리기 전에 폰에서 빠르게 검수하고 싶다.
- **P4 Alex, 33 — 독립 영화감독·영상 에세이스트 (LOW-CONFIDENCE)**: 긴 영상의 자막을 SRT/VTT로 받아 읽기 속도와 겹침을 확인한다.
- **강한 신호**: Subtitle Edit은 15,551★이며 `src/libse/Forms/FixCommonErrors/`에 `FixLongLines.cs`, `FixShortGaps.cs`, `Fix3PlusLines.cs`, `FixShortLines.cs`, `FixMarkup.cs`가 있다. `gsantiago/subtitle.js`(437★, MIT)는 SRT/WebVTT 파싱·resync·stringify를 제공하고, `zhw2590582/SubPlayer`(943★, MIT)는 브라우저 자막 편집기, `1c7/srt-parser-2`(71★, MIT)는 깨진 타임스탬프를 관대하게 파싱한다. `denizsafak/AutoSubSync`(1,308★, GPL-3.0)는 자동 싱크 수요를 보여주지만 코드는 가져오지 않는다.
- **한계**: 인터뷰·세션 기록·이 카탈로그 설치 데이터가 없다. 위 페르소나는 GitHub 인기와 저장소 구조에서 추론한 LOW-CONFIDENCE 가설이다. 이 카탈로그에 자막 도구가 없다는 점은 repo-internal 근거다.

## Why this project, why cheap

- 58개 앱 중 자막·영상 후반 도구가 없다. `media-prep`은 사진 크롭/압축·영상 자르기만 하고, `sound-finder`는 소리 검색, `markdown`·`diff`·`regex`는 텍스트 도구다.
- 파싱·CPS·줄 길이·간격 계산은 DOM 없는 순수 ES 모듈로 작성해 Jest로 고정할 수 있다. 저장소에는 이미 `apps/markdown/src/markdown.js`, `apps/diff/src/diff.js`, `apps/regex/src/regex.js` 같은 DOM-free 텍스트 모듈 선례가 있다.
- 파일 열기는 새 런타임 없이 된다: 두 호스트 모두 `<input type="file">`을 모든 런타임에서 권한 없이 지원한다(`docs/native-media-bridge.md:150-154`). Voxel Studio가 같은 방식으로 JSON 프로젝트를 import한다(`apps/voxel-studio/src/app.js:75,783`). Runtime 6 `files.pick`은 호스트 구현이 아직 없으므로(`docs/native-bridge-todo.md:185-190`) 쓰지 않는다.
- 복사/공유는 kit의 `copyText`와 Runtime 4 `share.compose`, 파일 출력은 `files.export`를 쓸 수 있다. Flipbook이 `deliverBlob`으로 PNG를 공유/저장하는 패턴이 있다(`apps/flipbook/src/export.js:15-50`). 단, `files.export` 허용 확장자에 `.srt`/`.vtt`는 없다(`docs/native-data-bridge.md:112-130`).
- 자막은 텍스트뿐이라 1MiB 비예산 안에 충분히 들어간다. 네트워크·계정·미디어 권한이 필요 없다.

## Trade-offs and risks

- **호스트 파일 저장 확장자 제약**: 호스트 `files.export`는 `txt`, `md`, `json`, `csv`, `ics`, `pdf`, `png`, `jpg`, `jpeg`, `webp`, `gif`만 허용한다(`docs/native-data-bridge.md:116-130`). `.srt`/`.vtt`를 호스트 저장 대화상자로 바로 저장할 수 없다. 우회: 결과 복사, `share.compose` 텍스트 공유(최대 50,000자, `docs/native-data-bridge.md:139`), 브라우저에서는 Blob 다운로드로 `.srt`/`.vtt` 저장, 호스트에서는 `.txt`로 저장 후 사용자가 확장자를 바꾸거나 원본 편집기에 붙여넣기. `.srt`/`.vtt`를 계약에 추가하는 것은 별도 유지보수 PR이 필요하다.
- **플랫폼별 기준이 다르다**: CPS·줄 길이 기준은 플랫폼(YouTube/Netflix/방송)과 언어(라틴 문자 42자 vs 한·중·일 전각 문자 폭)에 따라 다르다. "정답"을 주장하지 말고 프리셋과 사용자 지정 한도를 제공하되, 각 기준의 출처와 한계를 도움말에 명시해야 한다.
- **오탐과 자동 보정 위험**: 자막 검수는 제안이어야 한다. 자동 보정은 되돌리기(Undo) 가능하게 하고, 시간 연장이 다음 큐와 겹치지 않게 간격을 지켜야 한다. 원문을 파괴하는 공격적 정리는 피한다.
- **모바일 UX**: 큐가 수백~수천 개일 수 있다. 전부 렌더링하지 말고 요약/필터(심각도·규칙별)와 점프 중심으로 설계해야 한다.
- **오디오 기반 자동 싱크 없음**: AutoSubSync 같은 파형/오디오 싱크는 범위 밖이고 GPL-3.0 코드도 가져오지 않는다. 타임코드 오프셋 이동만 제공한다.
- **R6 미사용**: `files.pick`, `audio.record`, `audio.transcribe`는 쓰지 않는다. 음성→자막은 이전 `/ideate`에서 Park된 항목이며 계속 보류다(`ideas/README.md`).
- **호스트 중복 미확인**: Snapnote 비공개 네이티브 도구에 자막 편집 기능이 있는지 확인되지 않았다. 스파이크 첫 단계에서 확인하고, 중복이면 STOP.
- **라이선스**: SubtitleEdit·subtitle.js·SubPlayer·srt-parser-2는 MIT라 규칙/파서 참고는 가능하지만, 코드를 가져올 때는 작고 라이선스 헤더를 포함해야 한다(`CONTRIBUTING.md:36-37`). AutoSubSync(GPL-3.0)는 아이디어만 참고한다. 직접 구현을 우선한다.

## Open questions

1. **파일 열기 검증**: `<input type="file" accept=".srt,.vtt,.txt,text/plain">`이 Snapnote 8.15.0과 OpenMiniApp 최신 빌드에서 실제로 파일 내용을 안정적으로 돌려주는가? 실패 시 텍스트 붙여넣기 폴백만으로 충분한가?
2. **포맷 범위**: SRT와 WebVTT만으로 충분한가? ASS/SSA·LRC는 후속인가? BOM·CRLF·불규칙 인덱스·VTT cue settings·타임스탬프 누락 같은 깨진 입력을 어디까지 관대하게 파싱할 것인가?
3. **규칙과 프리셋**: 어떤 검사가 실제로 유용하고 오탐이 적은가? 기본 프리셋(예: 표준 대화 17 CPS vs Netflix 성인 20 CPS, 줄 길이 42자, 최대 2줄, 최소 표시 0.8–1.0초, 큐 간격 등)을 어떤 근거로 정하고, CJK는 전각 폭 기준으로 어떻게 셀 것인가?
4. **자동 보정 범위**: 자동으로 적용해도 안전한 것은 무엇인가(긴 줄 공백 분할, 겹침 해소, 짧은 표시 시간 연장, 짧은 간격 병합, 마크업 제거)? 되돌리기·미리보기·규칙별 토글을 어떻게 설계할 것인가?
5. **출력 경로**: 복사/`share.compose` 텍스트/`.txt` 저장/브라우저 `.srt` 다운로드 중 어디까지 만들 것인가? 호스트 `files.export`에 `.srt`/`.vtt`를 추가하는 별도 계약 PR을 제안할 가치가 있는가?
6. **모바일 사용성**: 500개 이상 큐에서 요약·필터·점프 UI가 충분한가? 실제로 폰에서 "검수만" vs "보정까지" 중 어느 쪽이 더 자주 쓰이는가? (가능하면 크리에이터 2–3명에게 보여주고 반응을 기록한다.)
7. **호스트 중복**: Snapnote 네이티브 도구에 자막 생성·편집·검사 기능이 이미 있는가? 있으면 이 아이디어는 중복이므로 재평가한다.

## Spike plan

1. **근거 재확인과 호스트 중복 확인 (0.5시간)** — `AGENTS.md`, `docs/native-data-bridge.md:112-130`, `docs/native-media-bridge.md:150-154`, `docs/native-bridge-todo.md:168-190`, `apps/flipbook/src/export.js`, `apps/voxel-studio/src/app.js:75,783`을 다시 읽는다. 메인테이너에게 Snapnote 네이티브 자막 기능 여부를 묻는다. **알 수 있는 것**: 사용 가능한 출력 경로와 금지/중복 여부.
2. **파일 입력·출력 실험 (1시간)** — `npm run miniapps -- preview`와 가능하면 `dev`로 Snapnote/OpenMiniApp에서 `<input type="file">`로 작은 `.srt`/`.vtt`를 연다. 브라우저에서 `.srt` 다운로드, `copyText`, `navigator.share`/`share.compose` 폴백을 확인한다. **알 수 있는 것**: 호스트에서 파일 열기가 되는지, 어떤 출력 경로가 실제로 동작하는지.
3. **순수 파서·검수 프로토타입 (2–3시간)** — 저작권 없는 합성 자막 5–8개(SRT, VTT, BOM, CRLF, 겹침, 3줄, 짧은 큐, 깨진 타임스탬프 포함)를 만들고 DOM-free 모듈로 파싱·큐 모델·검사 규칙을 구현한다. 깨진 입력 처리 결과를 표로 기록한다. **알 수 있는 것**: 지원 포맷 범위와 파서 견고성.
4. **보정 변환과 안전성 실험 (1–2시간)** — 줄 분할, 표시 시간 연장, 겹침 이동, 간격 병합, 마크업 제거를 순수 함수로 프로토타입하고 원본 불변·되돌리기 가능성을 테스트한다. **알 수 있는 것**: 자동 보정해도 되는 규칙과 제안만 해야 하는 규칙.
5. **최소 UI 스케치 (1시간)** — 요약 카드(총 큐·문제 수·심각도), 필터 칩, 문제 목록→큐 점프, 결과 복사 버튼만 있는 한 화면을 프로토타입한다. 긴 목록은 페이지네이션/가상 목록 필요 여부를 본다. **알 수 있는 것**: 폰 화면에서 검수 흐름이 한 손으로 끝나는지.
6. **판단 (0.5시간)** — 아래 결정 기준에 따라 Build/Reshape/Drop을 고르고, 실제 파일을 남긴다(브랜치, `status: "draft"`). 출시·발행은 하지 않는다.

## Decision criteria

- **Build로 간다**:
  - 파일 열기(또는 붙여넣기)와 출력 경로(복사/공유/다운로드 중 최소 하나)가 호스트에서 실제로 동작한다.
  - 합성 샘플과 일반 자동 생성 자막에서 파서가 큐를 보존하고, 검사 규칙이 "도움이 된다"고 판단될 만큼 오탐이 적다.
  - 자동 보정은 되돌리기 가능하고 큐 시간·텍스트를 망가뜨리지 않는다.
  - ZIP이 1MiB 안에 들고, R1/R4 범위에서 네트워크 없이 동작한다.
- **Reshape로 간다**:
  - 호스트 `.srt` 저장이 꼭 필요하지만 계약상 불가 → "검수 리포트 + 복사" 도구로 좁히거나, `.srt/.vtt` 허용을 별도 계약 PR로 제안.
  - 자동 보정 위험이 크다 → 제안·점프·수동 수정만 남기고 자동 보정 제거.
  - 폰에서는 검수 수요가 약하고 데스크톱에서만 유용하다 → Park하고 Cover Card/Prose Lint 쪽으로 우선순위 이동.
- **Drop으로 간다**:
  - Snapnote 네이티브에 같은 기능이 이미 있거나, 파일 열기·붙여넣기·복사조차 호스트에서 불안정하다.
  - CPS·줄 길이 기준이 플랫폼마다 너무 달라 신뢰할 수 있는 기본값을 제시할 수 없다.
  - 오프라인 유지가 불가능하거나 패키지 예산을 넘는다.

## Kickoff prompt

> Copy-paste to start this spike in any session or agent.
```text
Read /Users/sobabear/orca/workspaces/Open-Mini-Apps/elephantfish/ideas/006-subtitle-fix.md in full before doing anything. It is a design-spike brief: follow the Spike plan, answer the Open questions, and report against its Decision criteria. Scope: an offline SRT/VTT subtitle QA and fix mini-app for Open Mini Apps. Do not build beyond the spike and do not publish; prototype work stays on a branch with status "draft". Verify each step with the commands and observations named in the brief, and stop at any risk or duplicate host feature you find.
```
