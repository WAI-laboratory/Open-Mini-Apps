# Claude Code / AI로 만든 바이럴 프로젝트 (2025–2026)

> **목적**: 레딧·X·해커뉴스·GitHub·AI 커뮤니티에서 "이게 된다고?" 싶을 정도로 눈에 띄고 실제로 터진 Claude Code / AI 빌드 프로젝트를 1차 출처와 수치로 정리한다.
> **조사일**: 2026-12-29 (UTC). **범위**: 2026년 프로젝트 중심, 2026년 초 시작 프로젝트 포함.
> **한 줄 요약**: 게임·3D 월드가 가장 크게 터졌고, 그 다음이 "에이전트 무리(swarm)로 도시 하나 뚝딱", "피지컬 하드웨어/로봇 CAD", "1인 오픈소스 유틸리티" 순이다.

## 범위와 한계 (먼저 읽기)

- **무엇을 조사했나**: 레딧(r/ClaudeAI, r/ClaudeCode, r/vibecoding 등), X/Twitter, Hacker News, GitHub, Habr/Telegram, 그리고 각 프로젝트 공식 사이트·제작자 블로그. 2차 리스트 기사만 있는 항목은 빼거나 "보너스"로 분리했다.
- **직접 확인한 수치 (표기: ✅)**: GitHub 스타/포크/생성일, Docker Hub 풀 수, Hacker News 포인트/댓글은 조사일(2026-12-29)에 GitHub API, Docker Hub API, HN Algolia API로 직접 조회했다.
- **직접 확인하지 못한 수치 (표기: 📰 보도 / 📣 제작자 주장)**: 이 환경에서 레딧과 X는 직접 스크래핑이 차단되어(403/리다이렉트), 레딧 업보트는 검색 결과 스니펫에 표시된 값(시점에 따라 변동), X 조회수/좋아요는 X 글 페이지 또는 이를 인용한 트래커 수치다. 플레이어 수·매출·"100% Claude Code로 만들었다"는 주장은 대부분 제작자 자기보고이며 코드 감사는 하지 않았다.
- **해석 주의**: ① X "조회수(views)"는 노출 수이지 사람 수가 아니다. ② "플레이 수(plays/rounds)"는 고유 사용자가 아니다. ③ 레딧 업보트·스타 수는 시간이 지나면 달라진다. ④ 바이럴은 "실사용/수익"과 다르다 — 그 둘을 구분해 적었다.
- **날짜 표기**: 프로젝트가 공개·화제가 된 시점 기준. 2026년 12월 말 기준 "며칠 전" 글은 아직 수치가 안정되지 않았음을 명시했다.

## 한눈에 보는 요약표 (핵심 12선)

| # | 프로젝트 | 카테고리 | 플랫폼 | 핵심 바이럴 지표 | 링크 |
| --- | --- | --- | --- | --- | --- |
| 1 | **Git City** | 바이럴 3D 웹사이트 | 레딧 · X · 웹 | 6,033★ ✅ · 2개월 18만 방문·SNS 500만 뷰·5,000★ 📰 | [thegitcity.com](https://www.thegitcity.com/) · [GitHub](https://github.com/srizzon/git-city) |
| 2 | **VIPER 11** | 브라우저 전투기 시뮬레이터 | 레딧 · X · 웹 | 레딧 1.1K 업보트 📰 · 2주 2.5만→2개월 ~15만 플레이어·DAU 1.4만 📣 | [viperoneone.com](https://viperoneone.com/) |
| 3 | **Capybara Delivery** | 바이브 잼 우승 게임 | 레딧 · X | $25,000 우승 · 2주/2.7만 줄/188 커밋 📣 · 레딧 952 업보트 📰 | [플레이](https://capybara-vibejam26.leocoout.dev/) |
| 4 | **Dialed** (Color/Sound/Time) | 캐주얼 브라우저 게임 | 레딧 · 웹 | 누적 2,600만+ 완료 플레이·239개국 📰 · 90일 약 3,000만 플레이 📰 | [dialed.gg](https://dialed.gg/) |
| 5 | **GeoSports** | 데일리 스포츠 지리 게임 | X · 웹 | 12시간 제작 📣 · 한 달 100만 유저 📰 · 1,500만 라운드 📣 | [geosports.app](https://geosports.app/) |
| 6 | **Bike Around NYC** | 100+ 에이전트 3D 도시 | X · 웹 | X 약 335만 뷰·2.2만 좋아요 📰 · Opus 5.6 출시 당일 | [bikearoundnyc.com](https://bikearoundnyc.com/) |
| 7 | **St. Petersburg 1:1** | 50 에이전트 3D 도시 | Telegram · Habr · 웹 | 건물 10만+·7.5MB·약 50 에이전트 📣 · Habr 리치 23K 📰 | [ptikh.net/spb](https://ptikh.net/spb) |
| 8 | **text-to-cad** | 하드웨어/로봇 CAD 에이전트 | X · GitHub | 29,535★ ✅ · X 90.5만 뷰 + 61.7만 뷰 📰 | [GitHub](https://github.com/earthtojake/text-to-cad) |
| 9 | **Grained** | 물리 모래시계(앱 차단) | 레딧 · XDA | XDA "5개 야생 프로젝트" 보도 📰 · 프로토타입→PCB 생산 📣 | [ramonvandijk.ai](https://ramonvandijk.ai/en/projects/grained/) |
| 10 | **HolyArrs** | 셀프호스팅 미디어 서버 | GitHub · HN · 레딧 | 4,449★ ✅ · 도커 50.2만 풀 ✅ · HN 172p ✅ · 레딧 752p 📰 | [GitHub](https://github.com/HolyArrs/HolyArrs) |
| 11 | **Claude Code Game Studios** | 49-에이전트 게임 스튜디오 템플릿 | GitHub · X | 44,973★ ✅ · 6,003 포크 ✅ · X 4.1만 뷰 📰 | [GitHub](https://github.com/Donchitos/Claude-Code-Game-Studios) |
| 12 | **cinetic** | 런치 필름 모션 디자인 스킬 | GitHub · X | 15,521★ ✅ · X 69.7만 뷰 📰 · 30일 +1.3만★ 📰 | [GitHub](https://github.com/Leonxlnx/cinetic) |

---

# 상세 12선

## 1. Git City — GitHub 프로필이 3D 픽셀 도시의 건물이 되는 사이트

- **한 줄 요약**: GitHub 유저 한 명 = 픽셀 아트 빌딩 한 채. 커밋이 많을수록 건물이 높아지고, 저장소가 많을수록 밑면이 넓어지며, 최근 활동이 있으면 창문에 불이 켜진다.
- **만든 사람 / 링크**: Samuel Rizzon (브라질, 29세, X [@samuelrizzondev](https://x.com/samuelrizzondev)) · [thegitcity.com](https://www.thegitcity.com/) · [GitHub srizzon/git-city](https://github.com/srizzon/git-city)
- **무엇이 신기한가**:
  - X에서 본 "도시를 렌더링한다"는 아이디어에서 출발해 **첫 버전을 하루 만에** 공개. The Next Web 인터뷰에 따르면 "코드는 한 줄도 손으로 쓰지 않고" 전부 Claude Code로 만들었다. 스택은 Next.js + Three.js + Supabase + Vercel. ([Reddit](https://www.reddit.com/r/ClaudeAI/comments/1rhf4s4/i_vibe_coded_a_3d_city_with_claude_code_in_1_day/), [TNW](https://thenextweb.com/news/inside-the-mind-of-a-viral-indie-hacker))
  - "거대한 채팅 로그"가 아니라 **공유가 내장된 제품**으로 설계: 모든 액션에 X 공유 버튼, 한 건물이 다른 건물을 공격하면 대상에게 메일이 가서 복수하러 돌아오게 만들었다. ([TNW](https://thenextweb.com/news/inside-the-mind-of-a-viral-indie-hacker))
- **바이럴 증거**:
  - 런칭 레딧 글 제목이 "하루 만에 Claude Code로 3D 도시 바이브 코딩. GitHub 개발자 한 명당 건물 하나. **조회 50만+, 스타 400+**"였고, 당시 "거의 1만 명의 개발자가 도시에 입주"했다고 한다. ([Reddit r/ClaudeAI, 2026년 2월](https://www.reddit.com/r/ClaudeAI/comments/1rhf4s4/i_vibe_coded_a_3d_city_with_claude_code_in_1_day/))
  - 공개 두 달 뒤 TNW가 전한 수치: 첫 주에 도시 건물이 1.2만 → 4만 채, 당시 8만 채 이상. **방문자 18만 명, SNS 조회 500만+, GitHub 스타 5,000, 기여자 약 20명**, 스폰서 건물로 **$2,000** 수익. ([TNW, 2026-06-04](https://thenextweb.com/news/inside-the-mind-of-a-viral-indie-hacker))
  - 조사일 GitHub API 기준 **6,033★ / 291 포크** (2026-02-20 생성). ([GitHub](https://github.com/srizzon/git-city))
- **주의 / 한계**:
  - 제작자는 초보가 아니라 경력 개발자다(전 직장 TOTVS에서 전자서명 제품 주도). "바이브 코딩"은 코드 작성 방식이지 경험치가 0이라는 뜻이 아니다. ([TNW](https://thenextweb.com/news/inside-the-mind-of-a-viral-indie-hacker))
  - 유명세 대비 수익은 작다: Stripe 연동 추적 기준 누적 **$1,606**(2026-12-09, 최근 30일 $0). ([shippedandpaid](https://shippedandpaid.com/cases/git-city-3d-github-city-1-6k-stripe-verified-claude-code))
  - "하루"는 첫 버전 기준이고 이후 매일 업데이트했다.

## 2. VIPER 11 — 한 명이 Claude Opus 5.5로 만든 브라우저 전투기 시뮬레이터

- **한 줄 요약**: 설치·계정 없이 브라우저에서 F-16C, F-35C, F/A-18E를 몰고 7개 실제 공항과 항모에서 이륙, 12개 캠페인 미션과 1v1 랭크 도그파이트를 즐기는 무료 비행 시뮬레이터.
- **만든 사람 / 링크**: apek (솔로 개발자, X [@apekshik](https://x.com/apekshik)) · [viperoneone.com](https://viperoneone.com/) · [개발 노트 15편](https://viperoneone.com/notes/) · [itch.io](https://apekshik.itch.io/viper-11)
- **무엇이 신기한가**:
  - 실제 F-16 조종석 뒤 GoPro 영상처럼 보이는 **피쉬아이 왜곡**, 긁힘/빗방울이 맺히는 캐노피 셰이더, 브라우저 안에서 돌아가는 멀티플레이 방·랭크 래더를 혼자 구현.
  - 제작자는 **Claude Opus 5.5와 fal 모델**로 만들었고, 미션·사운드·로딩 최적화·트레일러 등 여러 작업을 **각자 다른 브랜치의 에이전트**에게 맡긴 뒤 직접 리뷰해 머지했다고 밝혔다. ([Reddit, 2026-11-05](https://www.reddit.com/r/ClaudeAI/comments/1xobggp/i_built_a_hyper_realistic_fighter_jet_simulator/))
  - three.js 공식 X가 소개하며 사이트 상단에 노출됐다. ([threejs.cc 항목](https://threejs.cc/en/item/viperoneone-com), X 글 `2112069934306275371`, `2113943412441530527`)
- **바이럴 증거**:
  - 런칭 레딧 글: **1.1K 업보트 / 131 댓글** (검색 스니펫 기준). 글에서 "2주 동안 25,000명 플레이, 하루 약 1,000명"이라고 주장. ([Reddit r/ClaudeAI](https://www.reddit.com/r/ClaudeAI/comments/1xobggp/i_built_a_hyper_realistic_fighter_jet_simulator/))
  - X 사용자 Xiao Tan(@tvytlx)의 정리 스레드(2026-11-06)가 중국어권으로 확산. ([X](https://x.com/tvytlx/status/2118392901894033875), [Ludens Media](https://www.ludens.com.tw/viper-11-browser-fighter-jet-simulator-claude))
  - 12월 10일 제작자 업데이트: **DAU 14,000, 두 달간 약 150,000 플레이어**. ([BrowserGaming](https://browsergaming.com/games/viper-11))
- **주의 / 한계**:
  - 모든 플레이어 수는 제작자 자기보고이며 제3자 분석 수치가 없다.
  - itch.io AI 고지에서 코드·이미지·사운드 3항목 모두 AI 사용을 체크했다. ([Ludens Media](https://www.ludens.com.tw/viper-11-browser-fighter-jet-simulator-claude))
  - "트위터에서 터졌다"는 표현은 X·중국어 커뮤니티 확산을 가리킨다.

## 3. Capybara Delivery — 2주 만에 만든 게임으로 Vibe Jam 2026에서 $25,000 수상

- **한 줄 요약**: 카피바라가 스쿠터를 타고 음식을 배달하며 쌓인 주문을 떨어뜨리지 않으려는 3D 브라우저 게임. Cursor Vibe Jam 2026(전체 코드의 90%+를 AI가 작성해야 하는 대회)에서 **945개 출품작 중 1위**.
- **만든 사람 / 링크**: Leo (X [@leocooout](https://x.com/leocooout), TikTok iOS 아키텍처 팀, 경력 9년) · [게임 플레이](https://capybara-vibejam26.leocoout.dev/) · [Medium 회고](https://leocoout.medium.com/how-i-made-25k-in-15-days-with-a-game-built-entirely-by-claude-code-94b3b817f0ce)
- **무엇이 신기한가**:
  - **약 2주, 27,000줄 이상, 188 커밋, 도구 비용 약 $150 미만**. 코드는 Claude Code(Opus 4.7) + Three.js, 텍스처/일러스트는 GPT Image·Grok, 3D 모델은 Tripo3D, 음악은 Suno·ElevenLabs. ([Medium](https://leocoout.medium.com/how-i-made-25k-in-15-days-with-a-game-built-entirely-by-claude-code-94b3b817f0ce), [36kr](https://36kr.com/p/3896358295029383))
  - 작업 방식: 새 기능은 **맥락 없는 새 세션**에서, 버그 수정은 **프로젝트를 잘 아는 장기 세션**에서. Claude Code 세션 2~3개를 동시에 돌려 맵/UI/물리로 나눴다. ([36kr](https://36kr.com/p/3896358295029383))
  - 정직한 디테일: **3D 맵은 AI가 못 해서 직접 블록 하나씩 배치**했다. ([antihype](https://antihype.com.br/c/games/brasileiro-vence-vibe-coding-jogo-capivara))
- **바이럴 증거**:
  - 주최자 Pieter Levels의 수상 발표(2026-06-17): **1위 $25,000**. ([levels.io](https://levels.io/vibe-jam-2026-winners-quality) — 이 글에 인용된 X 글 조회 378,637·좋아요 544) ([X](https://x.com/levelsio/status/2067364066193203333))
  - 레딧 r/vibecoding "I won $25k with a capybara game entirely made with Claude Code" — **952 업보트 / 83 댓글**. ([Reddit](https://www.reddit.com/r/vibecoding/comments/1urz4mc/i_won_25k_with_a_capybara_game_entirely_made_with/)) r/ClaudeAI에도 동시 게시. ([Reddit](https://www.reddit.com/r/ClaudeAI/comments/1urzr1q/i_just_made_25k_usd_with_my_capybara_game_built/))
  - 언론 보도: MacObserver, Wccftech, 36kr 등. ([MacObserver, 2026-07-14](https://www.macobserver.com/news/ios-developer-wins-25000-after-building-entire-game-with-claude-code-in-two-weeks))
- **주의 / 한계**:
  - 상금 외의 상업적 성과(매출·리텐션)는 공개되지 않았다.
  - 제작자는 iOS 엔지니어 9년차이며, 첫 게임이지만 코딩 경력은 있다. "AI가 전부 했다"는 코드·에셋 생성 얘기지 기획·테스트까지 AI가 한 건 아니다.

## 4. Dialed (Color / Sound / Time …) — 6시간에 만든 색 기억 게임이 누적 2,600만 플레이

- **한 줄 요약**: 색을 잠깐 보여주고 슬라이더로 똑같이 재현하게 하는 `Color`를 시작으로, 소리·시간·모양 등을 맞히는 무료 브라우저 미니게임 모음. 가입·앱 설치 불필요.
- **만든 사람 / 링크**: Geoff Teehan(결제사 Lightspark 최고디자인책임자, 전 Meta 디자인 VP, Teehan+Lax 공동창업자)과 아들 Sam Teehan · [dialed.gg](https://dialed.gg/)
- **무엇이 신기한가**:
  - Geoff는 코드를 거의 몰랐지만, 2026년 2월 **Claude + Cursor + Figma로 6시간 만에** 첫 버전을 만들었다. 첫 게임은 **8,000줄짜리 단일 HTML 파일**(멀티플레이·일일 챌린지·리더보드·안티치트 포함). ([BetaKit](https://betakit.com/meet-the-father-son-duo-hoping-to-turn-their-ai-side-project-into-a-gaming-company), [Reddit](https://www.reddit.com/r/ClaudeAI/comments/1t5ui23/threebrowsergamesbuiltwithclaude25mplays/))
  - 아들 Sam이 합류해 Next.js + TypeScript로 옮기며 게임을 계속 추가했다. "엔지니어 0명, 투자 0원, 아빠와 아들 둘뿐"이라고 제작자가 레딧에 썼다.
- **바이럴 증거**:
  - 런칭 레딧 글 "Three browser games built with Claude (25M plays)" — **245 업보트 / 102 댓글** (2026-05-07). ([Reddit](https://www.reddit.com/r/ClaudeAI/comments/1t5ui23/threebrowsergamesbuiltwithclaude25mplays/))
  - 2026-04-19 업데이트: 두 게임 합계 **약 1,500만 플레이, 동시접속 약 9,000명**, The Verge·kottke.org·FlowingData 보도. ([Reddit r/SideProject](https://www.reddit.com/r/SideProject/comments/1sq0aip/an_update_on_the_dumb_color_game_i_posted_here_2))
  - BetaKit(2026-06-18): **완료 플레이 2,600만+, 239개국, 유료 마케팅 0원**. ([BetaKit](https://betakit.com/meet-the-father-son-duo-hoping-to-turn-their-ai-side-project-into-a-gaming-company))
  - Fast Company(2026-05-18): 4개 미니게임이 90일 동안 **약 3,000만 플레이, 2,000만 방문**. ([Fast Company](https://www.fastcompany.com/91541596/dialed-color-matching-game))
  - 수익: 광고로 **월 "low tens of thousands"달러**라고 제작자가 주장(자기보고). ([BetaKit](https://betakit.com/meet-the-father-son-duo-hoping-to-turn-their-ai-side-project-into-a-gaming-company))
- **주의 / 한계**:
  - "플레이"는 고유 사용자가 아니다. 동시접속 9,000명(4월) 같은 스냅샷은 시점에 따라 크게 달라진다.
  - 매출은 자기보고다. Geoff는 프로 디자이너 출신이라 "AI 덕에 디자인까지 해결"됐다기보다 완성도 기준이 높았다는 해석이 가능하다.

## 5. GeoSports — 주말 12시간에 만든 스포츠 지리 퀴즈, 한 달에 100만 유저

- **한 줄 요약**: 매일 5개의 스포츠 명장면이 일어난 위치를 세계지도에서 찍는 데일리 게임. 가까울수록 고득점.
- **만든 사람 / 링크**: Frank Michael Smith(스포츠 영상 크리에이터, 소셜 팔로워 350만~400만+) · [geosports.app](https://geosports.app/) · [제작기 뉴스레터](https://fmsnewsletter.beehiiv.com/p/geosports)
- **무엇이 신기한가**:
  - "소프트웨어 공학은 거의 모른다"는 제작자가 2026년 5월 어느 주말 **Claude Code와 수백 번 주고받으며 12시간 만에** 첫 플레이 가능 버전을 만들고 그날 바로 출시했다. 처음엔 Vercel·도메인 설정도 스크린샷을 Claude에게 보내 물어봤다. ([뉴스레터](https://fmsnewsletter.beehiiv.com/p/geosports), [Aiolum](https://aiolum.com/story/geosports))
  - 출시 후 **커뮤니티 피드백·질문 작성은 본인이 직접** 유지했다("AI는 스포츠 팬의 맥박을 모른다"). ([Daily AI Games](https://www.dailyaigames.com/blog/ai-generated-browser-games-roundup))
- **바이럴 증거**:
  - Day 1 79명 → Day 2 575명 → Day 3 스포츠 뉴스레터(Kendall Baker) 소개 후 **오전에 DAU 4,000 돌파**. ([뉴스레터](https://fmsnewsletter.beehiiv.com/p/geosports))
  - X 게시물(2026-05-11): 출시 7일 만에 **총 플레이 366K, 피크 DAU 150K, X 유입 165K, 마케팅 비용 $0**. ([MadRobot이 인용한 X](https://madrobot.blog/2026/10/10/geosports-vibe-coded-claude-code-12-hours-million-players), [X](https://x.com/frankmikesmith/status/2053832493673963808))
  - Sportico(2026-05-28): 5월 말까지 **고유 사용자 100만 명**, 평일 약 95,000명. ([Sportico](https://www.sportico.com/business/tech/2026/geosports-trivia-game-creator-viral-wordle-1234901573), [MadRobot](https://madrobot.blog/2026/10/10/geosports-vibe-coded-claude-code-12-hours-million-players))
  - X(2026-09-02): **누적 1,500만 라운드** 돌파, 앱 출시. ([X](https://x.com/frankmikesmith/status/2095149237839208741))
  - 수익: 2026년 9월 기준 **월 약 $40K**(대부분 광고, 제작자 발언으로 보도). ([startupmeridian](https://startupmeridian.com/startups/geosports), [Aiolum](https://aiolum.com/story/geosports))
- **주의 / 한계**:
  - 제작자는 이미 팔로워 400만+인 배포 채널을 갖고 있었다. "AI만으로 터졌다"기보다 "기존 오디언스 + 데일리 공유 포맷 + 빠른 제작"의 결합.
  - 제작 시간은 뉴스레터 12시간 vs 인터뷰 8시간으로 엇갈린다. ([Aiolum](https://aiolum.com/story/geosports))
  - 출시 몇 달 뒤 개발은 4인 팀(Rhino Studios)으로 넘어갔다. ([MadRobot](https://madrobot.blog/2026/10/10/geosports-vibe-coded-claude-code-12-hours-million-players))

## 6. Bike Around NYC — Anthropic 직원이 Opus 5.6 출시일에 100+ 에이전트로 맨해튼을 재건

- **한 줄 요약**: 브라우저에서 맨해튼 상공을 날아 원하는 거리에 내려 자전거로 달리는 3D 게임. 세 개의 에이전트 무리가 코드로 도시를 다시 만들었다.
- **만든 사람 / 링크**: Anmol Tukrel (Anthropic Member of Technical Staff, X [@anmoltukrel](https://x.com/anmoltukrel)) · [bikearoundnyc.com](https://bikearoundnyc.com/) · [X 스레드](https://x.com/anmoltukrel/status/2135147978532737435)
- **무엇이 신기한가**:
  - 2026-12-21 Claude Opus 5.6 출시일에 맞춰 공개. **100개가 넘는 Opus 5.6 에이전트**가 OpenStreetMap·Overture Maps·NYC Open Data를 재료로 three.js 도시를 만든 모델 테스트 데모다.
  - 작업 분해가 포인트: **한 에이전트는 나무만**, 다른 에이전트는 **자전거 도크 670개를 전부 검증**. 에이전트들이 **로봇 사이클리스트**를 만들어 막히는 지점을 찾아내게 했고, "make it faster"만 받은 팀이 초기 로딩 48초를 20초 이하로 줄였다. ([X](https://x.com/anmoltukrel/status/2135147978532737435), [Useful AI 정리](https://usefulai.com/stories/anmol-tukrel-bike-around-nyc))
- **바이럴 증거**:
  - X 게시물(2026-12-21): **조회 335만, 좋아요 21,892, 북마크 19,039, 리포스트 1,624, 인용 666**. 이후 집계에서는 약 380만 뷰·좋아요 23,000+. ([X 페이지 스냅샷](https://teapawt.org/anmoltukrel/status/2135147978532737435), [EvalCases](https://www.evalcases.com/cases/bike-around-manhattan-3d-city-opus-5-6-agents), [Forschung & Wissen](https://www.forschung-und-wissen.de/nachrichten/technik/claude-baut-im-schwarm-ganz-manhattan-im-browser-nach-133718124))
  - 보도: Inven Global, Notebookcheck, Forschung & Wissen, The Free Tech, YouTube 영상(1.6만 뷰) 등. ([Inven Global](https://www.invenglobal.com/articles/30341/100-claude-opus-56-agents-rebuild-manhattan-and-you-can-bike-through-it), [Notebookcheck](https://www.notebookcheck.net/Anthropic-staffer-used-100-Claude-Opus-5-6-agents-to-build-a-rideable-3D-Manhattan-with-670-bike-docks.1486897.0.html))
  - r/TopologyAI 등 레딧으로 2차 확산. ([Inven Global](https://www.invenglobal.com/articles/30341/100-claude-opus-56-agents-rebuild-manhattan-and-you-can-bike-through-it))
- **주의 / 한계**:
  - **Anthropic 직원의 모델 테스트 데모**이지 공식 제품이 아니다. 게임 플레이어 수는 공개되지 않았다.
  - "100+ 에이전트"는 제작자 주장이며 작업 로그는 공개되지 않았다. 거리·건물·나무·도크는 공공 데이터 기반이지만 **상점 이름 등은 전부 지어낸 것**이다. 사용자들은 글리치와 높은 메모리 사용을 보고했다. ([EasyTicket 분석](https://easyticket.co.kr/en/posts/2026/%eb%b0%94%ec%9d%b4%ed%81%ac-%ec%96%b4%eb%9d%bc%ec%9a%b4%eb%93%9c-%eb%89%b4%ec%9a%95-%eb%a7%a8%ed%95%b4%ed%8a%bc-%ec%9e%90%ec%a0%84%ea%b1%b0-%ec%9b%b9%ea%b2%8c%ec%9e%84), [The Free Tech](https://thefreetech.com/news/100-claude-ai-agents-collaborate-to-rebuild-manhattan-in-stunning-3d))

## 7. St. Petersburg 1:1 — 약 50개 Claude Code 에이전트가 하루 만에 상트페테르부르크를 브라우저에

- **한 줄 요약**: OpenStreetMap 데이터로 만든 1:1 스케일 상트페테르부르크. 건물 10만+ 채, 도보·"Жигули" 자동차·보트·패러글라이더 이동, 날씨/시간대, 1824년 대홍수 모드, 현지 밈(라스콜니코프, 두로프가 돈을 뿌리는 장면 등)까지.
- **만든 사람 / 링크**: Pyotr Tikhomirov (ptikh, 러시아) · [ptikh.net/spb](https://ptikh.net/spb) · [Telegram 원문](https://t.me/ptikhai/120) · [Habr 기사](https://habr.com/ru/articles/1125730/)
- **무엇이 신기한가**:
  - **게임 엔진 없음, 기성 3D 모델 없음, 오디오 파일 없음.** 7.5MB짜리 단일 JavaScript 파일 + Three.js + OpenStreetMap이며 건물·사람·차·소리는 전부 브라우저에서 코드로 생성된다. ([Habr](https://habr.com/ru/articles/1125730/), [vc.ru](https://vc.ru/ai/3357654-3d-kopiya-sankt-peterburga-v-brauzere))
  - 제작자에 따르면 **Claude Code + Opus 5.6, 약 50개 에이전트, 약 24시간(첫 글에선 14시간·6MB)**, $100 구독의 주간 한도의 절반 정도를 썼다. "더 디테일하게 만들 수도 있었지만 내 발이 짧고 구독이 $100이라"는 농담도 남겼다. ([Habr](https://habr.com/ru/articles/1125730/), [vgtimes](https://vgtimes.com/gaming-news/178782-claude-opus-5.6-helped-build-a-11-st.-petersburg-browser-game.html))
- **바이럴 증거**:
  - Habr 뉴스 글(2026-12-27): **리치 23K, 좋아요 +38, 댓글 21**. ([Habr](https://habr.com/ru/articles/1125730/))
  - 러시아 테크 매체 연쇄 보도: kod.ru(2026-12-26), vc.ru, vgtimes, itzine, anti-malware.ru, dimonvideo, runet.news 등. ([kod.ru](https://kod.ru/peterburg-gta-claude-opus), [vgtimes](https://vgtimes.com/gaming-news/178782-claude-opus-5.6-helped-build-a-11-st.-petersburg-browser-game.html), [vc.ru](https://vc.ru/ai/3357654-3d-kopiya-sankt-peterburga-v-brauzere))
  - 결과물은 [ptikh.net/spb](https://ptikh.net/spb)에서 무료 공개(2026-12-29 접속 확인).
- **주의 / 한계**:
  - 규모·시간·에이전트 수는 전부 제작자 추정치이며 독립 검증이 없다. 첫 글(14시간·6MB)과 후속 글(약 24시간·7.5MB)의 수치가 다르다.
  - "50개 에이전트"가 정확히 무엇을 병렬로 했는지에 대한 로그는 공개되지 않았다.

## 8. text-to-cad — Claude에게 "휴머노이드 로봇 설계해줘"라고 했더니 2시간·140만 토큰 만에 CAD가 나왔다

- **한 줄 요약**: 코딩 에이전트가 Python(build123d/OpenCASCADE)으로 파라메트릭 3D 모델을 짜고 STEP·STL·3MF·DXF·GLB·URDF 등으로 내보내게 해주는 오픈소스 플러그인/스킬 모음. "물리적 제품을 AI로 설계"하는 카테고리를 연 대표 주자.
- **만든 사람 / 링크**: Jake Fitzgerald (X [@earthtojake](https://x.com/earthtojake)) · [GitHub earthtojake/text-to-cad](https://github.com/earthtojake/text-to-cad) · [texttocad.dev](https://texttocad.dev/)
- **무엇이 신기한가**:
  - 2026-06-10 X: "Claude Fable 5에게 휴머노이드 로봇을 설계해달라고 했더니 **2시간·140만 토큰** 뒤에 이게 나왔다." 결과물은 관절 약 25~30 자유도의 로봇, STEP 파일, **URDF 키네마틱스**, 뷰어. ([X](https://x.com/earthtojake/status/2064535702138990855), [AlphaSignal](https://alphasignal.ai/news/claude-designed-a-full-humanoid-robot-using-this-open-source-cad-harness))
  - 2026-11-10 X: Claude Fable 5.2가 **하룻밤 사이** CAD 파일 세트 + **MuJoCo 시뮬레이션** + Blender 시즐 릴을 생성. ([X](https://x.com/earthtojake/status/2120247469900800316))
  - 메시(mesh)가 아니라 **코드로 표현되는 파라메트릭 모델**이라 diff·버전관리·리팩터가 가능하고, 3D 프린팅·판금·CNC 서비스, 로봇 URDF/SDF로 바로 이어진다. ([GitHub](https://github.com/earthtojake/text-to-cad))
- **바이럴 증거**:
  - 첫 X 글(2026-06-10): **조회 904.8K, 좋아요 약 3.6K, 북마크 1.4K, 리포스트 235**. ([X](https://x.com/earthtojake/status/2064535702138990855))
  - 두 번째 X 글(2026-11-10): **조회 617.2K, 좋아요 593, 북마크 303**. ([X](https://x.com/earthtojake/status/2120247469900800316), [whatpeoplemade](https://www.whatpeoplemade.com/i/overnight-claude-fable-5-2-designed-a-humanoid-robot-800316.html))
  - GitHub **29,535★ / 2,831 포크** (2026-04-22 생성, 2026-12-29 API). ([GitHub](https://github.com/earthtojake/text-to-cad))
- **주의 / 한계**:
  - 나온 건 **CAD 파일과 시뮬레이션**이지 실제로 조립·검증된 로봇이 아니다. 제조 가능성(FEA·공차·부품 수급) 검증은 사람 몫이며, AlphaSignal도 규제 산업에는 부적합하다고 짚었다. ([AlphaSignal](https://alphasignal.ai/news/claude-designed-a-full-humanoid-robot-using-this-open-source-cad-harness))
  - 로봇 영상이 화제성의 핵심이라 "실제로 만들 수 있나"라는 회의론이 댓글에 달렸다.

## 9. Grained — 뒤집으면 아이폰의 방해 앱을 잠그는 물리 모래시계

- **한 줄 요약**: 책상 위 모래시계를 뒤집으면 집중 세션이 시작되고, LED로 남은 시간이 흐르며, 블루투스로 연결된 아이폰이 인스타·틱톡 같은 앱을 잠근다. 쉬는 시간에는 지정한 앱(예: WhatsApp)만 열리고, 중간에 끄려면 일어나서 NFC 키에 폰을 대야 한다.
- **만든 사람 / 링크**: Ramon van Dijk (네덜란드, u/[RamonvanDijk](https://www.reddit.com/user/RamonvanDijk/)) · [프로젝트 페이지](https://ramonvandijk.ai/en/projects/grained/) · [대기명단 grained.app](https://grained.app/) · [YouTube](https://youtu.be/6AnBGinCgA4)
- **무엇이 신기한가**:
  - "모두가 소프트웨어만 만드는데, 물리 제품은 Claude Code가 어떻게 할까?"라는 질문에서 시작. **ESP32-C3(MicroPython) + 가속도 센서 + OLED + BLE + NFC**, Expo/React Native 아이폰 앱은 **Apple Screen Time API**로 앱을 단계별 차단. ([Reddit, 2026-11-06](https://www.reddit.com/r/ClaudeCode/comments/1xphb90/everyone_builds_software_with_claude_code_i/))
  - 하드웨어까지 확장: **LED 211개가 들어간 4층 KiCad PCB**(LIS2DH12, MCP73832), Blender로 모델링한 3D 프린팅 케이스. Claude Code가 펌웨어·앱·PCB·케이스·영상 편집까지 도왔다.
  - 솔직한 회고: "소프트웨어는 Claude가 직접 실행해 볼 수 있지만 하드웨어는 피드백 루프가 사람을 거친다. BLE 광고가 조용히 멈추는 버그는 테스트가 못 잡고 실물에서만 나왔다."
- **바이럴 증거**:
  - 레딧 r/ClaudeCode 글은 **63 업보트 / 19 댓글**로 시작은 소박했다. ([Reddit](https://www.reddit.com/r/ClaudeCode/comments/1xphb90/everyone_builds_software_with_claude_code_i/), [aiwitness 미러](https://aiwitness.kr/community/1xphb90))
  - 이후 XDA가 "Claude Code로 만든 5개의 야생 프로젝트" 중 하나로 소개(2026-11-22~23)하며 확산. ([XDA](https://www.xda-developers.com/someone-used-claude-code-to-build-hourglass-one-of-five-projects), [Yuphora](https://yuphora.com/news/claude-code-projects-hourglass-planets-browser-worlds))
  - 제작자 페이지(2026-12): **첫 회로기판이 생산에 들어갔다**고 밝혔다. ([ramonvandijk.ai](https://ramonvandijk.ai/en/projects/grained/))
- **주의 / 한계**:
  - 레딧 글 시점에는 **브레드보드 프로토타입**이었고 PCB는 주문 전이었다. 지금도 완제품이 아니라 대기명단을 받는 단계다.
  - "Claude Code로 전부 만들었다"는 자기보고이며, 제작자 스스로 가격·수요를 모르겠다고 인정했다.

## 10. HolyArrs — 6개 앱을 16MB Go 바이너리 하나로 대체한 셀프호스팅 미디어 서버

- **한 줄 요약**: Sonarr·Radarr·Lidarr·Bazarr·Prowlarr·Seerr(소위 \*arr 스택)를 한 앱으로 합친 미디어 관리 서버. 요청·자막·캘린더·알림·플러그인까지 포함하고, 다운로더(qBittorrent/SABnzbd)와 플레이어(Plex/Jellyfin/Emby)에 붙는다.
- **만든 사람 / 링크**: CoderLuii (보안 엔지니어, [GitHub](https://github.com/CoderLuii)) · [GitHub HolyArrs/HolyArrs](https://github.com/HolyArrs/HolyArrs) · [holyarrs.com](https://holyarrs.com/) · [Docker Hub](https://hub.docker.com/r/holyarrs/holyarrs)
- **무엇이 신기한가**:
  - README 실측: **16.1MB vs 기존 6앱 685.0MB, 유휴 RAM 92.9MiB vs 793.4MiB, 기동 0.51초 vs 13.73초** — 약 43배 작고 8.5배 가볍다. ([GitHub README](https://github.com/HolyArrs/HolyArrs))
  - Claude Code로 만들어 **공개 9일 만에 스타 1,500·Docker 풀 2.4만·릴리스 26개·이슈 309개 종료**라는 속도를 냈다. 제작자는 하루 16시간 이상 이슈를 처리했다고 밝혔다. ([AI Frontier Post](https://aifrontierpost.com/articles/holyarrs-17mb-netflix-style-media-server), [DEV](https://dev.to/coderluii/how-i-fit-a-whole-media-server-app-into-15-mb-with-claude-code-4hgj))
  - Docker 이미지 안에 셸이 없고, MCP 서버로 AI 비서가 라이브러리를 조작할 수 있게 해뒀다.
- **바이럴 증거**:
  - **Show HN 1위**: "A 15 MB self-hosted Netflix and Spotify for your media server" — **172 포인트 / 2026-11-10**. ([HN](https://news.ycombinator.com/item?id=50439000))
  - 레딧 r/ClaudeAI "Claude Code is insane. My entire self-hosted Netflix is 17 MB." — **752 포인트**. ([Reddit, 2026-11-18](https://www.reddit.com/r/ClaudeAI/comments/1xzcsdg/claude_code_is_insane_my_selfhosted/))
  - 공개 8일 차 제작자 집계: **1,445★, Docker 풀 23,763, 릴리스 26개, 종료 이슈 309개, 디스코드 299명**. ([Reddit](https://www.reddit.com/r/ClaudeAI/comments/1xzcsdg/claude_code_is_insane_my_selfhosted/), [AI Frontier Post](https://aifrontierpost.com/articles/holyarrs-17mb-netflix-style-media-server))
  - 조사일 기준 **4,449★ / 294 포크 / 1,757 커밋** (2026-11-09 생성), Docker Hub **풀 502,372회**. ([GitHub API](https://github.com/HolyArrs/HolyArrs), [Docker Hub API](https://hub.docker.com/r/holyarrs/holyarrs))
- **주의 / 한계**:
  - 아직 **베타**, AGPL-3.0. 다운로더 자체를 대체하지는 못한다.
  - Docker 풀 수는 업데이트·CI·재설치를 포함하므로 고유 설치 수가 아니다. 16시간×며칠 노동이 들어간 결과이지 "클릭 한 번"은 아니다.
  - 자기 서버에 비밀번호·인덱서 키를 두는 앱이므로, 인터넷에 그대로 노출하지 말고 VPN/리버스 프록시를 쓰라고 README가 경고한다.

## 11. Claude Code Game Studios — Claude Code를 49개 에이전트의 게임 스튜디오로 바꾸는 템플릿

- **한 줄 요약**: 클론해서 Claude Code로 열면 49개 서브에이전트(디렉터·리드·전문가 3계층), 75개 스킬, 15개 훅, 14개 규칙, 62개 문서 템플릿이 있는 "게임 스튜디오"처럼 동작하는 MIT 라이선스 저장소. Web·Godot 4·Unity·Unreal 5 지원.
- **만든 사람 / 링크**: Donchitos (GitHub) · [GitHub Donchitos/Claude-Code-Game-Studios](https://github.com/Donchitos/Claude-Code-Game-Studios)
- **무엇이 신기한가**:
  - 애플리케이션이 아니라 **마크다운/프롬프트/훅 묶음**인데도 2026년 GitHub에서 가장 많이 스타된 Claude Code 프로젝트 중 하나가 됐다(2026-02-12 생성).
  - "한 번의 거대한 프롬프트" 대신 기획→설계→스토리→개발→QA→출시까지 단계별 슬래시 커맨드(`/prototype`, `/start`, `/dev-story`, `/gate-check` 등)로 나눈다. ([GitHub](https://github.com/Donchitos/Claude-Code-Game-Studios), [agentsroom 분석](https://agentsroom.dev/blog/claude-code-game-studios-what-it-is))
- **바이럴 증거**:
  - 조사일 **44,973★ / 6,003 포크** (2026-12-29 API). 최근 30일 +3,561★, 12월 하루 평균 약 +127★. ([GitHub](https://github.com/Donchitos/Claude-Code-Game-Studios), [whatstrending](https://whatstrending.ai/repos/Donchitos/Claude-Code-Game-Studios))
  - X @RoundtableSpace 소개 글(2026-10-30): **조회 41.1K, 좋아요 519, 북마크 709**. ([X](https://x.com/RoundtableSpace/status/2116051221945471445))
  - 레딧 r/BestGitHubRepos가 "28k stars"로 소개(2026년 10~11월), 이후에도 꾸준히 증가. ([Reddit](https://www.reddit.com/r/BestGitHubRepos/comments/1xh202w/claude_code_game_studios_turn_a_single_claude/))
- **주의 / 한계**:
  - **실사용 효용은 논쟁 중**: 같은 미니 게임을 일반 Claude Code는 38초·$0.15에 만들었는데 이 템플릿은 19분·$5·266턴이 걸렸고, 결과물은 오히려 일반 쪽이 더 예뻤다는 비교 글. ([Reddit](https://www.reddit.com/r/ClaudeAI/comments/1xjzqfp/claude_code_game_studios_took_19_minutes_and_5_to/))
  - 2026-12-06 직접 설치 리뷰: 기능은 맞게 만들었지만 비용 $1.36에 **49개 에이전트 중 하나도 실행되지 않았다**. ([Mythstead](https://mythstead.com/blog/claude-code-game-studios-review))
  - r/gamedev에서 "Flappy Bird 클론 설계 문서에 2시간·50만 토큰"이라는 불만도 나왔다(구버전). README도 가장 무거운 설정이 가장 나쁜 게임을 만들었다고 인정한다. ([developersdigest](https://www.developersdigest.tech/blog/claude-code-game-studios-49-agents-rigor-analysis-2026))
  - 즉 "스타 수 = 품질"이 아니며, 구조가 필요할 때만 켜는 게 낫다.

## 12. cinetic — "런치 필름을 코드로" 만드는 모션 디자인 스킬, 3개월 만에 1.5만 스타

- **한 줄 요약**: Claude Code·Codex 같은 코딩 에이전트에게 "런치 영상 만들어줘"라고 하면 스크립트→모션→음악 컷→렌더→검수까지 해서 **영상 + 수정 가능한 코드**를 내주는 MIT 스킬/플러그인.
- **만든 사람 / 링크**: Leon Lin (X [@LexnLin](https://x.com/LexnLin)) · [GitHub Leonxlnx/cinetic](https://github.com/Leonxlnx/cinetic)
- **무엇이 신기한가**:
  - 결과가 mp4에서 끝나지 않고 **코드가 남아서** 한 단어만 바꿔도 영상이 다시 렌더된다. Remotion·HyperFrames와도 엮인다. v3.1(2026-12-26)은 단어 안에서 움직이는 샷, 경로를 따라 휘는 타이포, 단어별 보이스 타이밍을 추가. ([GitHub](https://github.com/Leonxlnx/cinetic), [paper.kim](https://paper.kim/en/posts/opensource/2026-12-28-cinetic))
  - Claude Code 전용이 아니라 Codex·Cursor 등에서도 쓰는 **에이전트 스킬**이라는 점이 2026년 트렌드를 보여준다.
- **바이럴 증거**:
  - 조사일 **15,521★ / 982 포크** (2026-09-28 생성, 2026-12-29 API). GitTrend 기준 12월 13~26일 +11,939★, 최고의 날 12월 21일 +1,985★. ([GitHub](https://github.com/Leonxlnx/cinetic), [GitTrend](https://gittrend.io/repo/Leonxlnx/cinetic))
  - X 런치 영상(v3, 2026-12-16): **조회 696,696, 좋아요 6,337, 저장 8,748, 리포스트 279**. ([FirstHour](https://directory.firsthourmedia.com/cinetic-v3-launch-video), [X](https://x.com/LexnLin/status/2133244776971698626))
  - GitHub 30일 트렌드 +13,209★, 12월 28일 주간 2위. ([Upstar](https://upstar.dev/t/claude-code?p=month), [OSY Studio](https://osystudio.com/en/blog/new-claude-code-repos))
- **주의 / 한계**:
  - 성장이 거의 **GitHub Trending**에서 나왔고 HN·레딧의 독립 사용 후기는 적다. ([andrew.ooo 리뷰](https://andrew.ooo/posts/cinetic-review-motion-design-skill-coding-agents))
  - Python·FFmpeg·유능한 에이전트가 필요하고, 음악/사운드 라이선스는 사용자 책임이다. ([TechMeasured](https://techmeasured.com/repos/cinetic-studio-3-1-coding-agent-motion-design-launch-films-mit-what-it-does-limits))
  - 스타 수가 많아도 실제 프로덕션 사용 사례는 아직 공개 사례 중심이다.

---

# 보너스: 짧게 훑는 다른 바이럴 프로젝트

| 프로젝트 | 무엇 | 바이럴 지표 / 링크 |
| --- | --- | --- |
| **Slopstrap** | 사이트를 일부러 "급하게 바이브 코딩한 것처럼" 보이게 만드는 풍자 CSS/JS. (Claude Code로 만든 건 아님 — AI 슬롭 미학 풍자) | HN **827포인트 / 153댓글** (2026-11-20) · [HN](https://news.ycombinator.com/item?id=50576012) · [사이트](https://slopstrap.mikelacher.com/) |
| **O'Neill Cylinder** | 인터스텔라 쿠퍼 스테이션에서 영감받은 34km 회전 우주 거주지. WebGPU 직접 구현, 라이브러리 0개. 40시간·**14억 토큰** 소모(제작자) | 2026-12-29 레딧 공개, 26★ · [Reddit](https://www.reddit.com/r/ClaudeAI/comments/1yv2jl7/i_built_interstellars_oneill_cylinder_with_claude/) · [GitHub](https://github.com/userpx1/oneill-cylinder) · [플레이](https://oneill-cylinder.astra-11-worker.workers.dev) (소스 비공개) |
| **Aretu CAD humanoid** | 기계공학자가 직접 만든 C++ CAD 앱에 Claude Code(Opus 5.6)를 붙여 **520개 부품·1.7m 휴머노이드**를 24시간 안에 설계 | 2026-12-28~29 레딧 · [r/ClaudeAI](https://www.reddit.com/r/ClaudeAI/comments/1ytk4yf/i_used_claude_code_opus_5_6_to_design_this_entire/), [r/ClaudeCode](https://www.reddit.com/r/ClaudeCode/comments/1ytlpic) · CAD 모델만(키네마틱 데모), 실물·동역학 검증 없음 |
| **Claudigotchi** | Claude Code 활동을 먹이로 삼는 ESP32 실물 타마고치. 훅→데몬→시리얼→ESP32, 방치하면 R2-D2 소리로 소리침 | 2026-03-30 레딧, 13★ · [Reddit](https://www.reddit.com/r/ClaudeAI/comments/1s7lwao/i_built_a_physical_tamagotchi_that_feeds_on_my) · [GitHub](https://github.com/jsprpalm/claudigotchi) |
| **38-0-0** | Claude Code로 **하룻밤** 만든 영국 축구 드래프트 게임. 영국 App Store 게임 1위(포트나이트 제침) | 첫 주 웹 방문 **180만**, 앱 심사 4일 vs 제작 1일 · [Mobilegamer.biz, 2026-06-11](https://mobilegamer.biz/the-uks-number-one-ios-game-38-0-0-was-built-overnight-by-an-amateur-using-claude-code) |
| **Rob a Garden** | 정원 턴제 하이스트 3D 브라우저 게임. Claude Code로 **4일(하루 3시간)** 제작 | 5주 만에 **75만 플레이**, CrazyGames 9.2/10(11,429 평가) · [Daily AI Games, 2026-12-06](https://www.dailyaigames.com/blog/rob-a-garden) |
| **Subway Surfing (단일 HTML)** | Leo(@Leo_Elory)가 Opus 5.6에게 시켜 **7시간** 만에 만든 지하철 서핑 게임. 게임 엔진 없이 HTML 파일 하나 | X **760만 뷰, 3.8K 좋아요** (2026-12-24) · [X](https://x.com/Leo_Elory/status/2136176405067223504) · [whatpeoplemade](https://www.whatpeoplemade.com/i/a-hyperrealistic-subway-surfing-game-from-one-html-file-223504.html) |
| **Doodle shooter** | Evan Milenko가 Claude로 만든 멀티플레이 슈터. 만들 때 대부분 밖에서 버거 먹고 있었음(제작자) | 8일 만에 **150개국 4만+ 플레이어**, X 데모 **200만 임프레션**, Boris Cherny(Claude Code 창시자) 반응 · [Pirate Wires, 2026-09-15](https://piratewires.com/p/how-to-make-a-viral-video-game-with) |
| **World of ClaudeCraft** | Claude Fable 5로 48시간 만에 시작한 오픈소스 WoW풍 브라우저 MMORPG | GitHub 2,390★ ✅ · 플레이어 3만+ (미확인) · [GitHub](https://github.com/levy-street/world-of-claudecraft) · [사이트](https://worldofclaudecraft.com/) |
| **Monid** | "Clay를 죽였다"며 Clay의 에이전트 버전을 **Claude Code 안에** 만든 오픈소스 런치 영상 | X **17.3만 뷰, 620 좋아요, 886 저장** (2026-12-15) · [FirstHour](https://directory.firsthourmedia.com/claude-code-agentic-version-of-clay-launch-video) · [X](https://x.com/MonidHQ/status/2132921132311363942) |
| **17세의 Blender YouTube Shorts** | 고등학생이 Claude Code + Blender Python(headless)으로 3D Shorts 13편 제작 | 총 9.5만 뷰(최고 3.8만) · [Reddit](https://www.reddit.com/r/ClaudeAI/comments/1xlk43r/i_had_claude_code_build_13_3d_youtube_shorts_in) |
| **Token Clicker** | AI 붐을 풍자하는 방치형 클리커. Claude Code로 기획 커밋부터 출시까지 **19시간 39분** | [블로그](http://julienrenaux.fr/2026/09/28/token-clicker) · [tokenclicker.ai](https://tokenclicker.ai/) |

---

# 패턴 정리: 2026년에 Claude Code로 터진 것들의 공통점

1. **게임이 최강의 바이럴 포맷**: VIPER 11, Dialed, GeoSports, Capybara, 38-0-0, Rob a Garden 모두 "링크 클릭 → 즉시 플레이 → 결과 공유" 구조다. 3D(Three.js) + 짧은 세션 + 공유 카드가 반복된다.
2. **"하루/주말/2주" 스토리 + 제작 과정 공개**: Git City(하루), GeoSports(12시간), Capybara(2주), St. Petersburg(하루) 모두 제작 기간·비용·토큰을 숫자로 공개했고, 그 숫자 자체가 콘텐츠가 됐다.
3. **에이전트 swarm이 새로운 스펙**: 50개(St. Petersburg), 100+개(Bike Around NYC) 에이전트를 "작은 작업으로 쪼개서" 굴리는 이야기가 2026년 말의 화두다.
4. **소프트웨어 밖으로**: Grained(모래시계), text-to-cad(로봇 CAD), Aretu CAD, Claudigotchi — 펌웨어·PCB·3D 프린팅·CAD까지 Claude Code가 들어갔다. 단, 실물 검증은 여전히 사람 몫이라는 게 공통된 회고다.
5. **1인 오픈소스 유틸리티의 반란**: HolyArrs는 게임이 아닌데도 HN 1위·레딧 752포인트·도커 50만 풀을 찍었다. "거대 스택을 작고 단순한 하나로"가 통했다.
6. **메타 도구의 스타 인플레이션**: Claude Code Game Studios(4.5만★), cinetic(1.5만★), text-to-cad(3만★)처럼 "다른 사람이 AI로 만들게 해주는 도구"가 거대한 스타를 모았지만, 실사용 효용(토큰 오버헤드, 에이전트가 실제로 도는지)은 별도 검증이 필요하다.

---

# How to verify / follow-up

## 이 문서의 숫자를 다시 확인하는 방법

```bash
# GitHub 스타/포크/생성일 (2026-12-29 조회값)
for r in srizzon/git-city HolyArrs/HolyArrs Donchitos/Claude-Code-Game-Studios \
         Leonxlnx/cinetic earthtojake/text-to-cad; do
  curl -s -H "Accept: application/vnd.github+json" "https://api.github.com/repos/$r" \
    | python3 -c "import sys,json;d=json.load(sys.stdin);print(d['full_name'],d['stargazers_count'],d['forks_count'],d['created_at'])"
done

# Docker Hub 풀 수
curl -s https://hub.docker.com/v2/repositories/holyarrs/holyarrs/ \
  | python3 -c "import sys,json;d=json.load(sys.stdin);print(d['pull_count'])"

# Hacker News 포인트/댓글 (Algolia)
curl -s "https://hn.algolia.com/api/v1/items/50439000" | python3 -c "import sys,json;d=json.load(sys.stdin);print(d['title'],d['points'])"
curl -s "https://hn.algolia.com/api/v1/items/50576012" | python3 -c "import sys,json;d=json.load(sys.stdin);print(d['title'],d['points'])"
```

## 확인할 때 주의할 점

- **레딧**: 이 조사 환경에서는 reddit.com 직접 요청이 403으로 막혀 업보트를 검색 스니펫으로만 확인했다. 브라우저로 각 글 URL을 열어 (a) 현재 업보트/댓글, (b) 작성자 계정, (c) 댓글의 회의론(예: "AI가 다 만든 게 맞나", "이거 수치 부풀린 거 아님?")을 직접 보는 게 좋다. 레딧 점수는 글마다 시점에 따라 수백 단위로 변한다.
- **X**: 조회수·좋아요·북마크는 로그인해야 정확히 보이며, 시간이 지나면 계속 늘어난다. 이 문서의 X 수치는 "특정 시점 스냅샷"으로만 읽어야 한다. 또한 조회수는 노출 수이므로 "사람 수"로 인용하지 말 것.
- **플레이어/매출 수치**: 대부분 제작자 자기보고다. 가능하면 제3자 데이터(SteamDB, CrazyGames 페이지, App Store 순위, 언론의 독립 확인)로 교차검증하고, 불가능하면 "제작자 주장"이라고 명시한다.
- **"Claude Code로 만들었다"**: 자기보고다. 확인 방법 — itch.io AI 고지, GitHub 커밋의 `Co-Authored-By: Claude`, 저장소의 `.claude/`·`CLAUDE.md`·`AGENTS.md` 존재, 제작자의 빌드 로그/프롬프트 공개 여부. 반대로 "AI가 못 해서 손으로 한 부분"(예: Capybara의 3D 맵, GeoSports의 질문 작성)도 찾아보면 과장을 걸러낼 수 있다.
- **직접 해보기 (2026-12-29 기준 모두 200 응답)**:
  - 게임: [capybara-vibejam26.leocoout.dev](https://capybara-vibejam26.leocoout.dev/), [dialed.gg](https://dialed.gg/), [geosports.app](https://geosports.app/), [viperoneone.com](https://viperoneone.com/), [bikearoundnyc.com](https://bikearoundnyc.com/), [ptikh.net/spb](https://ptikh.net/spb)
  - 체험/웹: [thegitcity.com](https://www.thegitcity.com/), [oneill-cylinder.astra-11-worker.workers.dev](https://oneill-cylinder.astra-11-worker.workers.dev), [slopstrap.mikelacher.com](https://slopstrap.mikelacher.com/), [grained.app](https://grained.app/)
  - 저장소: [HolyArrs](https://github.com/HolyArrs/HolyArrs), [text-to-cad](https://github.com/earthtojake/text-to-cad), [cinetic](https://github.com/Leonxlnx/cinetic), [Claude Code Game Studios](https://github.com/Donchitos/Claude-Code-Game-Studios), [claudigotchi](https://github.com/jsprpalm/claudigotchi), [world-of-claudecraft](https://github.com/levy-street/world-of-claudecraft)

## 후속 조사 아이디어

- **한국 사례**: 이번 조사는 영어·러시아어권 중심이었다. 국내 r/ClaudeAI·X·디스콰이엇 등에서 "Claude Code로 만든" 한국 프로젝트를 별도로 찾아보면 좋다.
- **2025년 프로젝트**: 이 문서는 2026년에 초점을 맞췄다. 2025년의 `fly.pieter.com`(Pieter Levels, 3시간 제작·첫 달 89,000 플레이어·$87,000), `Claude Code Plays Pokémon`, `Superpowers` 같은 사례는 "전사(前史)"로 따로 정리할 가치가 있다.
- **수익 검증**: Git City는 Stripe 검증 $1,606, Dialed는 월 $10K~$30K(자기보고), GeoSports는 월 ~$40K(보도)로 편차가 크다. "바이럴 → 수익"이 실제로 이어졌는지 비교하면 재미있는 후속 글이 된다.
- **에이전트 swarm 재현**: Bike Around NYC와 St. Petersburg의 "작은 작업으로 쪼개기" 원칙은 Open-Mini-Apps 같은 저장소에서도 바로 시험해 볼 수 있는 패턴이다.
