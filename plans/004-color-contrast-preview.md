# 004 색상 대비에서 실제 글자색과 배경색 미리보기

우선순위 P2 · 공수 S–M · 변경 위험 낮음 · 결과 가독성 · 선행 계획 없음 · 기준 커밋 f2e73db

색상 대비 미리보기에서 색이 칠해진 영역은 비어 있고 예제 문장은 설정한 색과 다른 테마 회색으로 그려진다. 390×844 Chromium에서 미리보기 DOM의 텍스트가 비어 있고 예제의 계산된 색상이 선택한 글자색과 다른 것을 확인했다. 투명 배경은 라이트·다크 테마에 관계없이 동일한 기준에서 해석할 수 있어야 한다.

## 현재 동작

- apps/color/src/app.js:163–214의 `contrastView()`는 `h('div', { class: 'contrast-preview' })`에 전경과 배경 색을 주고 그 밖에 `h('p', { class: 'preview-label' }, t('previewText'))`를 생성한다. apps/color/src/app.css:86의 `.preview-label`은 `--muted`를 쓴다.
- apps/color/src/color.js:134–151의 `composite`는 주어진 배경 위에 전경을 합성한다. `contrastRatio`는 배경 자체가 반투명해도 RGB만 사용한다. `colorControl()`은 4자리 및 8자리 HEX 알파 값도 `parseHex`로 받는다.
- test/apps/color.test.ts:52–65는 대비와 반투명 글자색을 확인하며, test/ecosystem-apps.browser.test.ts:57–65는 비율과 팔레트가 렌더되는지 확인한다.

## 범위와 작업 순서

시작 전 `git diff --stat f2e73db..HEAD -- apps/color test/apps/color.test.ts test/apps/color.browser.test.ts`와 작업 트리를 확인한다. 쓰기 범위는 apps/color/src/app.js, app.css, color.js, strings.js, apps/color/miniapp.json, apps/color/screenshots.js와 screenshots/*.webp, test/apps/color.test.ts, 새 test/apps/color.browser.test.ts, 이 계획의 상태 행이다. 컬러 변환, 팔레트, 색각 시뮬레이션 및 공유 테스트와 kit는 범위 밖이다.

1. `previewText`의 영·한 문장으로 `.contrast-preview` 안에 일반 크기와 큰 글자 샘플을 만든다. 기존 `preview` 번역 키를 영역 이름으로 사용하고 두 줄에는 상속된 글자색을 적용한다. 큰 글자 샘플은 최소 24px 상당인 1.5rem으로 표시한다. 기존 외부 예제와 `.preview-label` 스타일을 정리한다. 기준을 설명하는 통과 여부와 비율은 샘플 바깥에서 읽을 수 있게 유지한다. 검증은 `npm run test:browser -- --runInBand -t 'Color shows contrast'`의 기존 흐름과 아래 독립 테스트로 한다.
2. 반투명 배경은 흰색 위에 올렸을 때의 색을 기준으로 삼는다. 기존 pure `composite`로 불투명 흰색 위에 선택 배경을 합성한 뒤, `toHex`와 같은 8비트 RGB로 한 번만 반올림한 값을 대비 계산과 미리보기 양쪽에서 쓴다. CSS로 표시하는 실제 배경과 대비 판정이 같은 RGB를 기준으로 해야 한다. 원래 입력 HEX 값과 기존 기본값을 보존한다. 글자 알파는 미리보기에 그대로 적용하고 비율은 기존의 글자 합성으로 구한다. 배경에 투명도가 있을 때 “Transparent backgrounds are shown over white.” / “투명한 배경은 흰색 위에 올려 표시해요.”를 샘플 바깥에 보여 준다. 복사 요약에도 반투명 배경이면 같은 합성 조건을 덧붙인다. 검증은 `npx jest test/apps/color.test.ts --runInBand`로 기존 수치와 흰색 위 알파 합성의 추가 사례가 통과해야 한다.
3. 앱 버전을 1.0.2에서 1.0.3으로 올리고 영·한 releaseNotes에 샘플 표시와 흰색 합성 기준을 설명한다. apps/diff/screenshots.js 패턴으로 Contrast 탭을 보여 주도록 apps/color/screenshots.js를 추가한다. 첫 화면은 라이트에서 불투명 조합, 두 번째는 다크에서 반투명 배경의 기준 표시를 캡처한다. 파일명은 기존 `1-light`, `2-dark`를 이어 쓴다.

## 브라우저 회귀 테스트

test/apps/voxel-studio.browser.test.ts:6을 따라 독립 서버와 컨텍스트를 사용하고 `MINIAPPS_BROWSER`로 실행을 제어한다. Contrast 탭에서 HEX 텍스트 입력에 `input` 이벤트를 보낸다.

- 불투명 `#ffffff` 글자와 `#000000` 배경에서 샘플 텍스트가 `.contrast-preview` 안에 있으며 계산된 색이 흰색과 검은색이다. 비율은 `21.00:1`이다.
- 배경만 `#00000080`으로 바꾸면 계산된 배경은 `rgb(127, 127, 127)`, 표시 비율은 `4.00:1`이다. 흰색 안내가 보이며 라이트·다크가 같은 값을 보인다. 일반 텍스트 AA와 큰 텍스트 AA 상태가 각각 실패와 통과로 표시된다.
- 원래 HEX8 입력이 새로고침 이후에도 남고, 불투명 색으로 돌렸을 때 흰색 합성 안내가 사라진다. 입력이 잘못되면 기존 입력 오류 안내가 작동한다.

`MINIAPPS_BROWSER=1 npx jest test/apps/color.browser.test.ts --runInBand`에서 독립 회귀를 검증한다. 공용 브라우저 명령은 대상 파일 목록이 고정되어 있으므로 이 파일을 직접 실행한다.

## 완료 확인

- `npx jest --runInBand`, `npm run test:browser`와 독립 회귀가 통과한다. `npm run miniapps -- build color`가 1 MB 미만 패키지를 만들고 `npm run miniapps -- verify`가 1.0.3 발행 준비와 `verify: ok`를 출력한다.
- `npm run miniapps -- screenshots color`로 만든 라이트·다크 이미지를 열고 320px와 390px에서 영·한 샘플 줄바꿈과 대비 숫자를 확인한다. `git diff --check` 통과 후 상태를 DONE으로 바꾼다.

주어진 예제 비율이 달라졌다면 입력 알파 및 합성 순서를 먼저 확인한다. 향후 사용자 선택 배경을 도입할 때는 화면, 비율, 복사 요약에 동일한 배경 기준이 반영되는지 테스트한다. 발행은 오너가 서명 키로 진행한다.
