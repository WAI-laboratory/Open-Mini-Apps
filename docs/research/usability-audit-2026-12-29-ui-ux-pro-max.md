# 사용성 개선 2차 — `ui-ux-pro-max` (Daily Sense · Signal Lamp · Seed City 1.0.2)

> **날짜**: 2026-12-29 · **스킬**: `ui-ux-pro-max` (Quick Reference §1–§10 + 번들 CLI 검색)
> **대상**: 1.0.1 → **1.0.2** · **검증**: 375×812 / 1440×900 / 812×375(가로), 라이트·다크, en-US·ko-KR, 실제 렌더 + 자동 감사

## 1. 스킬 데이터 검색 기록

`scripts/search.py`로 초점 검색을 실행했고, 결과를 실제 수정에 반영했다.

| 질의 | 도메인 | 채택한 가이드 |
| --- | --- | --- |
| `auto-rotation pause focus reduced motion` | ux | Auto-Rotating Content Controls: 이전/다음·재생/정지 제공, 포커스/호버/모션 줄이기 시 정지 |
| `touch target spacing` | ux | Touch Spacing: 인접 터치 타깃 최소 8px 간격 |
| `viewport meta pinch zoom` | ux | Viewport Meta·Viewport Units: `width=device-width, initial-scale=1`, 확대 금지 금지, `dvh` 사용 |
| `toast dismiss duration` | ux | Toast Notifications: 3–5초 자동 해제 |
| `decorative icon aria hidden` → `icon accessibility label semantic` | icons | 한 가지 아이콘 패밀리, 장식 아이콘은 `aria-hidden`, 텍스트 대안 유지 (첫 질의는 결과 0 → 재시도로 확보) |
| `input label placeholder error` | ux | Input Labels: 모든 입력에 보이는 라벨 (플레이스홀더만으로 금지) |
| `disabled button loading state` | ux | Disabled States: 투명도+커서 변경, 처리 중 상태 표시 |

## 2. Quick Reference 감사 → 수정

### 2.1 접근성 (CRITICAL)

- **이모지를 구조 아이콘으로 쓰지 않음 (`no-emoji-icons`)**
  - Daily Sense: 도전 칩·제목·진행·완료 행의 🕐📏🎨🔵, 등급 사각형 🟩🟨🟧🟥, 위젯 이모지 → **직접 만든 단일 아웃라인 SVG 아이콘 패밀리**(`src/icons.js`, 24px 그리드, 1.8px 둥근 스트로크, `currentColor`, `aria-hidden="true"`)로 교체. 등급 이모지는 UI에서 제거(피드백 문구·숫자 점수로 의미 전달). 공유 카드 **텍스트**의 이모지는 소셜 콘텐츠로 유지.
  - Seed City: WebGL 폴백의 🏙️ 의사 요소 제거.
  - 위젯: 날짜 + "3 days" + "259/300 · Today's best" 텍스트 구성으로 재작성.
  - 검증: Daily Sense·Seed City UI 텍스트 노드 이모지 검출 **0건**(공유 미리보기 제외). Signal Lamp는 원래 없음.
- **자동 회전 제어 (`auto-rotation-controls`)**
  - Seed City 상단 HUD에 **Pause spin / Resume spin** 토글(44px, `aria-pressed`) 추가.
  - 포커스가 다른 컨트롤/캔버스에 있을 때 자동 회전 정지, 드래그 중 정지, `prefers-reduced-motion`이면 기본 정지 후 사용자가 명시적으로 재개 가능.
  - 검증: 초기 회전 true → 일시정지 후 Δazimuth 0 → 재개 후 +0.045 → 입력 포커스 중 0 → 블러 후 재개.
- **확대 허용 (`viewport-meta`)**: Seed City의 `maximum-scale=1, user-scalable=no` 제거 → `width=device-width, initial-scale=1, viewport-fit=cover`. (캔버스 위 핀치 줌은 `touch-action: none`으로 도시 확대에 유지)
- **드래그 대안 (`dragging-alternative`)**: Seed City 키보드 회전·줌(방향키, `+/-`) 유지 확인.
- **보이는 입력 라벨 (`input-labels`)**: Seed City 플레이스홀더 전용 입력 → `<label for="sc-input">City seed word</label>` 가시 라벨 추가(ko: 도시 시드 단어). 렌더 확인.
- 대비·포커스 링·헤딩 계층·색 비의존 의미·모션 줄이기 재검증 통과.

### 2.2 터치·인터랙션 (CRITICAL)

- **인접 타깃 8px 간격 (`touch-spacing`)**: Signal Lamp 속도 버튼 그룹 간격 4→8px. 375px에서도 4개 버튼 한 줄 유지. Seed City 액션 그리드 gap 8px, Daily Sense 스텝 버튼 gap 8px 확인.
- **커서 (`cursor-pointer`)**: 모든 앱의 버튼·스위치·range·summary에 `cursor: pointer`, 입력에 `text`, 비활성 버튼에 `not-allowed`+투명도.
- **호버/프레스/비활성 상태 (`state-clarity`, `disabled-states`)**: `@media (hover: hover)`에서만 호버 스타일 추가(1차 버튼 짙어짐, 보조 버튼·스텝·속도·칩·자동회전 토글). 프레스 상태 유지.
- **처리 중 버튼 (`loading-buttons`)**: Seed City Share/Save가 사진 생성·공유 중 비활성 + `aria-busy="true"` → 완료 후 해제.

### 2.3 레이아웃·반응형 (HIGH)

- **`100dvh` (`viewport-units`)**: Daily Sense·Signal Lamp `.mk-app { min-height: 100dvh }`.
- **가로 화면 (`orientation-support`)**: Seed City에 `@media (max-height: 520px)` 컴팩트 HUD — 812×375에서 상단 HUD 하단 113px / 하단 패널 상단 225px로 겹침 없음, 가로 오버플로 없음. Daily Sense·Signal Lamp는 자연 스크롤.
- 375·1440 모두 가로 오버플로 없음.

### 2.4 피드백·폼 (MEDIUM)

- **토스트 3–5초 (`toast-dismiss`)**: Seed City 토스트 2.2s → 3.2s. Daily Sense·Signal Lamp는 공유 `kit` 토스트(1.8s, `role=status`) 사용 — 공유 인프라라 이번 범위에서 변경하지 않음(한계로 기록).
- **오류·성공 피드백**: 기존 토스트(저장/공유 실패, 링크 복사) 유지, `aria-live="polite"` 확인.
- **진행 표시·뒤로가기**: Daily Sense 도전 진행 세그먼트 + Exit, Signal Lamp 진행 바 + Stop 유지.

### 2.5 그 외 확인

- **애니메이션**: 새 호버 전환은 색/투명도만, 레이아웃 이동 없음. `easing` 규칙의 "상수 속도 진행/회전에는 선형 허용"이 기존 타이머·자동 회전 예외를 뒷받침.
- **컬러/타이포**: 1차 감사 토큰 유지. 새 요소(자동회전 토글 흰 배경 `#0b1220` 글자, 패널 위 라벨 rgba(255,255,255,.82)) 포함 대비 재계산 **이슈 0**.
- **차트/데이터**: 차트 없음(해당 없음). 숫자 열은 tabular-nums 유지.

## 3. 검증 결과

- **대비**: 전 앱·전 상태(라이트/다크, Seed City 최악 밝은 배경) — 실패 **0**, placeholder 6.33 / 6.63 / 5.15.
- **타깃**: 44px 미달 **0**.
- **타이포**: Daily Sense {14.1, 17, 24.5}(+완료 50.8), Signal Lamp {14.1, 17, 24.5}(+램프 51), Seed City {14.1, 17, 29.4}; 입력 17px.
- **UI 이모지**: Daily Sense·Seed City **0건**(공유 카드 텍스트 제외).
- **자동 회전**: Pause/Resume·포커스 정지·reduced-motion 기본 정지 모두 통과.
- **스모크(실플레이)**: 3앱 전 흐름 통과 (Daily: color→count→time·새로고침·위젯 / Signal: 입력 정규화·재생·정지·SOS·20WPM / Seed City: 빌드·섞기·오늘·드래그·줌·저장·공유·`?seed=mars`).
- **테스트**: `npx jest` 전체 통과, `npm run test:browser` 31 통과, `verify: ok`.

## 4. 변경 파일 (1.0.2)

- Daily Sense: `src/icons.js` 신규, `src/app.js`, `src/app.css`, `src/widget.js`, `src/widget.css`, `src/strings.js`, `miniapp.json`, 스크린샷.
- Signal Lamp: `src/app.css`, `miniapp.json`, 스크린샷.
- Seed City: `src/index.html`, `src/app.js`, `src/app.css`, `src/strings.js`, `miniapp.json`, 스크린샷.
- 발행: `public/mini-apps/v1/.../1.0.2`, `releases.json`, 카탈로그 재서명.
