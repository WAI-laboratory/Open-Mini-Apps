# 008 — Count & Fit (플랫폼 한도·원고지 계산) 디자인 스파이크 브리프

> 브리프 for a design spike. 조사하고 프로토타입만 한다. 출시하지 않는다.
> Drift check: `git diff --stat 0633a09..HEAD -- apps/markdown/src/markdown.js apps/devtools/src/tools.js docs/native-media-bridge.md docs/native-data-bridge.md tools/lib/contract.js AGENTS.md CONTRIBUTING.md` — 결과가 비어 있지 않으면 근거 파일이 바뀐 것이므로 스파이크 전에 다시 검증한다.
> 계획 시점: `0633a09` (`main`), 2027-01-02.

- **Status**: SELECTED
- **Verdict**: Advance
- **Score**: 8/10 (수요 2 · 적합 2 · 구현 2 · 근거 2 · 차별 0)
- **Lenses**: both — inside-out(저장소 카운터 중복·CJK 공백 분할 한계·`<input type=file>` 패턴), outside-in(live-research: GitHub twitter-text·neis-counter·원고지 유틸리티)
- **Effort (coarse)**: S (스파이크는 반나절)
- **Planned at**: `0633a09` on 2027-01-02

## The idea

작가와 크리에이터가 글을 올리기 전에 플랫폼별 글자수 한도와 원고 분량을 한 화면에서 확인하는 오프라인 미니앱이다. X(가중치 280), Threads(500), Instagram 캡션(2,200), YouTube 제목(100)·설명(5,000), SEO 제목(60)·메타 설명(160), 사용자 지정 한도를 선택하면 현재 사용량·남은 양/초과분과 진행 막대를 보여준다. 별도로 문자 수(이모지·결합 문자를 한 글자로), 공백 제외 글자 수, 라틴 단어 수, CJK 문자 수, X 가중치, 읽기/말하기 시간을 보여주고, 한국 기기에서는 NEIS 바이트(한글 3·영숫자/공백 1·줄바꿈 2)와 200자 원고지 매수, 일본 기기에서는 400자 원고지 매수, 그 외에는 250단어 원고지 매수를 보여준다.

## Who wants this and why now

- **P1 Maya, 29 — 1인 숏폼·소셜 크리에이터 (LOW-CONFIDENCE)**: X·Instagram·YouTube에 글을 올리기 전에 플랫폼별 글자수와 초과분을 확인한다. `twitter/twitter-text`(3,142★ Apache-2.0)는 X 공식 가중치 규칙(URL 23자, CJK·이모지 가중치)과 적합성 테스트를 제공한다.
- **P2 Daniel, 41 — 뉴스레터·블로그 작가 (LOW-CONFIDENCE)**: SEO 제목·메타 설명 한도와 영문 원고 분량(250단어/페이지), 읽기·말하기 시간을 확인한다.
- **P3 Jiwon, 24 — 한국 웹소설·에세이 작가 겸 취업 준비생 (LOW-CONFIDENCE)**: 자소서·생활기록부 바이트와 200자 원고지 매수를 확인한다. `hjh010501/neis-counter`(150★ MIT)가 같은 계산식을 보여준다.
- **강한 신호**: 기존 `markdown`(단어·글자·줄·200wpm)과 `devtools` Text 탭(문자·단어·줄·바이트 + 케이스 변환)이 기본 카운트 수요를 증명하지만, 둘 다 (1) 플랫폼별 한도·가중치, (2) NEIS 바이트·원고지, (3) CJK 문자 기반 읽기 시간이 없다. 게다가 두 앱 모두 단어 수를 공백으로만 나눠 중국어·일본어 무공백 문장을 1단어/1분으로 계산하는 약점이 있다(`apps/markdown/src/markdown.js:384`, `apps/devtools/src/tools.js:323`).
- **한계**: 인터뷰·세션 기록이 없다. GitHub 저장소 인기와 저장소 내부 구조에서 추론한 LOW-CONFIDENCE 가설이다.

## Why this project, why cheap

- 계산은 모두 DOM 없는 순수 ES 모듈로 작성한다. 이모지·결합 문자 처리는 `Intl.Segmenter`, CJK 범위·X 가중치·NEIS·원고지·시간 추정은 자체 함수로 테스트 가능하다.
- 파일 열기는 `<input type="file">`로 모든 런타임에서 권한 없이 동작한다(`docs/native-media-bridge.md:150-154`). `.txt`/`.md` 초안을 바로 열 수 있다.
- Runtime 1·`permissions: []`·`network: []`·`offline: "full"`로 충분하고, 1MiB 예산 안에 쉽게 들어간다. 텍스트를 저장하지 않으므로 `openStore`가 필요 없다.
- 차별화는 "카운트 자체"가 아니라 "플랫폼 한도·가중치·원고지·CJK 시간"이다. 기존 앱과 겹치지 않도록 케이스 변환·기본 통계만 보여 주는 화면은 만들지 않는다.

## Trade-offs and risks

- **기존 앱과의 중복**: `markdown`·`devtools`와 기본 카운트가 겹친다. 한 화면의 목적을 "올리기 전 한도 맞춤"으로 좁히고, 중복된 기능(케이스 변환 등)을 넣지 않는다.
- **플랫폼 한도는 바뀐다**: X·Instagram·YouTube·SEO 한도는 정책에 따라 변한다. 앱 안에 "참고용이며 변경될 수 있음"을 표시하고, 사용자 지정 한도를 제공한다.
- **X 가중치 근사**: URL 23자, CJK·이모지 2, 그 외 1로 계산한다. twitter-text의 모든 유니코드 가중치 표를 그대로 번들하지 않으므로 일부 문자에서 1 차이가 날 수 있음을 밝힌다.
- **NEIS 바이트 근사**: 한글 3, 영숫자/공백/특수 1, 줄바꿈 2로 계산한다. 이모지 등 비ASCII는 3으로 계산하며, 실제 학교 시스템과 다를 수 있다고 표시한다.
- **원고지 관례**: 원고지는 띄어쓰기·줄바꿈·들여쓰기 계산이 도구마다 다르다. 200자/400자 원고지는 줄바꿈을 제외한 문자 수(공백 포함)를 기준으로 하고 화면에 기준을 밝힌다. 영문 원고지는 250단어/페이지(더블 스페이스) 근사치다.
- **읽기/말하기 시간**: 라틴 단어는 200/130 wpm, CJK 문자는 400/250자/분으로 추정한 근사치다. 정확한 발표 시간 보장이 아니다.
- **호스트 중복 미확인**: Snapnote 네이티브에 글자수/원고지 도구가 있는지 확인되지 않았다. 첫 단계에서 확인한다.

## Open questions

1. **프리셋 범위**: X, Threads, Instagram 캡션, YouTube 제목·설명, SEO 제목·메타 설명, 사용자 지정으로 충분한가? LinkedIn 등을 더할 가치가 있는가?
2. **가중치 정확도**: X 가중치를 이모지 ZWJ 시퀀스·국기·결합 문자에서 얼마나 정확히 셀 것인가? URL 23자 규칙은 어떤 정규식으로 처리할 것인가?
3. **한국·일본·영문 기기 분기**: NEIS·200자 원고지, 400자 원고지, 250단어 원고지 페이지를 각각 어느 로케일/지역에서 보여 줄 것인가? 다른 기기에는 숨기는가?
4. **CJK 시간 추정**: 라틴 단어와 CJK 문자를 섞은 글에서 읽기·말하기 시간을 어떻게 합산하고 표시할 것인가? 계수(400/250)의 근거를 어떻게 안내할 것인가?
5. **UI 밀도**: 한도 진행 카드 + 세부 지표 목록이 375px 폰에서 한 화면에 자연스럽게 들어가는가? 사용자 지정 한도 입력 시 포커스를 잃지 않는가?
6. **중복 확인**: Snapnote 네이티브 도구에 글자수·원고지 기능이 있는가? Markdown/Dev Tools와의 차이를 목록 문구에서 명확히 설명할 수 있는가?

## Spike plan

1. **근거 재확인·중복 확인 (0.5시간)** — `apps/markdown/src/markdown.js:378-387`, `apps/devtools/src/tools.js:292-327`, `docs/native-media-bridge.md:150-154`, `AGENTS.md`를 다시 읽는다. 네이티브 중복 여부를 확인한다. **알 수 있는 것**: 차별화 범위와 입출력 경로.
2. **측정 모듈 프로토타입 (1–2시간)** — grapheme 세그먼트, 라틴 단어, CJK 문자, X 가중치(URL 23·CJK/이모지 2), NEIS 바이트, 원고지 매수, 읽기/말하기 시간, 목표 진행률을 DOM-free 모듈로 구현하고 테스트한다. **알 수 있는 것**: 각 수치가 합성 샘플에서 기대값과 일치하는지.
3. **경계값 검증 (1시간)** — 이모지(ZWJ 가족·국기·피부색), 결합 문자, URL 여러 개, 한·영·숫자 혼합, 빈 문자열, 0/음수 사용자 한도, 한도 정확히 도달/초과 케이스를 확인한다. **알 수 있는 것**: 오차 범위와 테스트 케이스.
4. **최소 UI 프로토타입 (1시간)** — 입력/파일 열기/예시/지우기, 목표 프리셋 칩, 진행 카드(사용/한도, 남음/초과, 진행 막대), 세부 지표 카드, 기준 안내·프라이버시 문구를 한 화면으로 만든다. 375px 폰·다크 모드·한국어에서 확인한다. **알 수 있는 것**: 밀도와 가독성.
5. **판단 (0.5시간)** — 아래 결정 기준에 따라 Build/Reshape/Drop을 고르고 결과를 남긴다(브랜치, `status: "draft"`). 출시·발행은 하지 않는다.

## Decision criteria

- **Build로 간다**:
  - X 가중치·NEIS·원고지·CJK 시간 계산이 합성 테스트와 실제 샘플에서 설명 가능한 결과를 내고, 한도 초과/남음 표시가 정확하다.
  - 기존 Markdown/Dev Tools와 화면 목적이 명확히 다르고, 375px에서 한 손으로 쓸 수 있다.
  - 오프라인 Runtime 1, 권한 없음, 1MiB 이내, 11개 로케일 UI로 구현 가능하다.
- **Reshape로 간다**:
  - 프리셋이 너무 많아 복잡하다 → X·Instagram·YouTube 제목·SEO·사용자 지정 등 5–6개로 줄인다.
  - 원고지·NEIS 수치가 오해를 부른다 → 기준 문구를 더 구체화하거나 해당 기기에서만 보여 준다.
  - 시간 추정이 불확실하다 → 시간을 빼고 "평균 문장 길이·문자 수" 같은 관찰 지표만 남긴다.
- **Drop으로 간다**:
  - 호스트 네이티브나 기존 앱과 실질적으로 중복되어 차별화가 성립하지 않는다.
  - 플랫폼 한도·가중치 오차를 통제할 수 없어 신뢰할 수 없다.
  - 오프라인·권한 없음·1MiB 예산을 지킬 수 없다.

## Kickoff prompt

> Copy-paste to start this spike in any session or agent.
```text
Read /Users/sobabear/orca/workspaces/Open-Mini-Apps/elephantfish/ideas/008-count-fit.md in full before doing anything. It is a design-spike brief: follow the Spike plan, answer the Open questions, and report against its Decision criteria. Scope: an offline platform-limit, Korean record-byte, manuscript-paper and CJK reading-time counter for Open Mini Apps. Do not build beyond the spike and do not publish; prototype work stays on a branch with status "draft". Verify each step with the commands and observations named in the brief, and stop at any risk or duplicate host feature you find.
```
