/** UI copy for all supported locales. English is the source and fallback; see kit/kit.js createI18n. */
export const STRINGS = {
  "en": {
    "title": "Mirror Circuit",
    "subtitle": "Guide single photons with mirrors, beam splitters and sugar.",
    "levelOf": "Level {n} of {total}",
    "levels": "Levels",
    "previous": "Previous level",
    "next": "Next level",
    "fire": "Fire photon",
    "firing": "Photon in flight…",
    "reset": "Return pieces",
    "resetDone": "Pieces returned to the tray.",
    "tray": "Your pieces",
    "trayEmpty": "All pieces are on the board.",
    "route": "Fire from red. Use mirrors to reach the blue detector.",
    "trayHelp": "Tap a piece, then a square. Tap to rotate or drag back to remove.",
    "selected": "Tap a square to place: {name}",
    "boardLabel": "Optical table, {columns} by {rows} squares",
    "cellEmpty": "Empty square",
    "cellPiece": "{name}, {facing}",
    "cellFixed": "{name}, fixed, {facing}",
    "facing0": "facing right",
    "facing1": "facing up",
    "facing2": "facing left",
    "facing3": "facing down",
    "facingAny": "no direction",
    "tilt0": "horizontal",
    "tilt45": "tilted like /",
    "tilt90": "vertical",
    "tilt135": "tilted like \\",
    "fixedNote": "Pieces with a gray frame are fixed.",
    "goalAll": "Goal: get the photon to the detector every time.",
    "goalShare": "Goal: the photon reaches a detector at least {p}% of the time.",
    "goalAlways": "Goal: the photon reaches one of the detectors every time.",
    "goalEvery": "Give every detector ({n}) some chance of catching the photon.",
    "goalQuiet": "Goal: keep the alarm quiet.",
    "goalAlarm": "Don’t let the alarm go off.",
    "hints": "Hints",
    "won": "You did it!",
    "wonDetail": "{p}% chance of reaching a detector.",
    "failAlarm": "{p}% chance of setting off the alarm. Nothing else matters until that is below 1%.",
    "failDetectors": "{n} detector(s) never get the photon. Give every detector a chance!",
    "failProbability": "Only {p}% chance of reaching a detector (the goal is {goal}%). Keep trying!",
    "failNone": "No chance of the photon reaching a detector yet.",
    "clickAt": "This run, the photon was caught by: {name}.",
    "clickNone": "This run, the photon left the table.",
    "clickHelp": "Each run, one photon is caught in just one place. The percentages show the chances.",
    "solvedCount": "{n} of {total} solved",
    "solved": "Solved",
    "open": "Open",
    "current": "Current",
    "howTo": "How it works",
    "how1": "A single photon is the smallest bit of light. At a beam splitter it doesn’t pick a side: it goes both ways at once, as a wave.",
    "how2": "When the two paths meet again they interfere. They can add up or cancel out, depending on how long each path is and what it went through.",
    "how3": "Only when the photon is caught does it end up in one place. Your job is to set up the table so it ends up at the detectors.",
    "pieces": "The pieces",
    "credit": "Based on Quantum Game by Piotr Migdał, Patryk Hes and contributors (MIT License).",
    "source": "Source",
    "close": "Close",
    "allSolved": "You solved every level. Nice work!",
    "tile.Source": "Single-photon source",
    "tile.Detector": "Photon detector",
    "tile.DetectorFour": "All-around detector",
    "tile.ThinMirror": "Mirror",
    "tile.ThinSplitter": "Beam splitter",
    "tile.PolarizingSplitter": "Polarizing beam splitter",
    "tile.Polarizer": "Polarizer",
    "tile.PolarizerNS": "Single-axis polarizer",
    "tile.PolarizerWE": "Single-axis polarizer",
    "tile.SugarSolution": "Sugar solution",
    "tile.DoubleSugarSolution": "Double sugar solution",
    "tile.FaradayRotator": "Faraday rotator",
    "tile.Glass": "Glass slab",
    "tile.VacuumJar": "Vacuum jar",
    "tile.Absorber": "Filter",
    "tile.CornerCube": "Corner cube",
    "tile.Rock": "Rock",
    "tile.Mine": "Light-sensitive alarm",
    "tileInfo.Source": "Sends out one photon at a time. Tap it, or Fire photon, to start.",
    "tileInfo.Detector": "Clicks when a photon comes in through its gold window. Your goal is to get the photon here.",
    "tileInfo.DetectorFour": "Clicks when a photon comes in from any side.",
    "tileInfo.ThinMirror": "Reflects light from both sides. Turn it to steer the beam.",
    "tileInfo.ThinSplitter": "A thin slice of glass that reflects half the light and lets half through. One photon takes both paths at once.",
    "tileInfo.PolarizingSplitter": "Reflects vertically polarized light and lets horizontally polarized light through.",
    "tileInfo.Polarizer": "Lets through only light that vibrates along its stripes and absorbs the rest. Sunglasses and cameras use them.",
    "tileInfo.PolarizerNS": "Only light traveling along one axis can pass, and only if it vibrates along the stripes. Light along the other axis is blocked.",
    "tileInfo.PolarizerWE": "Only light traveling along one axis can pass, and only if it vibrates along the stripes. Light along the other axis is blocked.",
    "tileInfo.SugarSolution": "Sugar molecules are twisted, so they turn the polarization of light by 45°.",
    "tileInfo.DoubleSugarSolution": "Twice the sugar: turns the polarization of light by 90°.",
    "tileInfo.FaradayRotator": "Turns polarization by 45° with a magnet. Unlike sugar, the turn depends on which way the light goes, which makes one-way “optical diodes” possible.",
    "tileInfo.Glass": "Light is slower in glass. This slab holds it back by a quarter of a wavelength, which changes interference.",
    "tileInfo.VacuumJar": "Light is a little faster in a vacuum than in air. This jar moves it ahead by a quarter of a wavelength.",
    "tileInfo.Absorber": "Absorbs half of the light that passes through.",
    "tileInfo.CornerCube": "Sends light straight back the way it came.",
    "tileInfo.Rock": "Absorbs light. Every rock has a name!",
    "tileInfo.Mine": "Goes off if a single photon touches it. Keep the chance below 1%.",
    "level.1": "The first steps",
    "level.2": "Divide and conquer!",
    "level.3": "Not all, but everywhere",
    "level.4": "Introducing interference",
    "level.5": "Changing interference",
    "level.6": "Guiding interference",
    "level.7": "Breaking interference with a rock",
    "level.8": "Your own Michelson–Morley",
    "level.9": "Phase matters",
    "level.10": "Balance input amplitudes",
    "level.11": "Attenuate the beam",
    "level.12": "Match intensities",
    "level.13": "Rotating polarization with sugar",
    "level.14": "Make it all pass",
    "level.15": "Apples to apples",
    "level.16": "Three polarizers",
    "level.17": "Sugar recycling",
    "level.18": "Polarizing beam splitter",
    "level.19": "Optical table tennis",
    "level.20": "Perpendicular is different",
    "level.21": "The interference obstacle course",
    "level.22": "It can wait",
    "level.23": "Sagnac–Michelson–Morley",
    "level.24": "Sweet madness",
    "level.25": "Interfrenzy",
    "level.26": "Faraday and mirrors",
    "level.27": "You shouldn’t look back",
    "level.28": "Sagnac twist",
    "level.29": "Nine polarizing beam splitters",
    "level.30": "One-way mirror",
    "level.31": "Sweet Faraday",
    "level.32": "Cascade switches",
    "level.33": "Interfering polarization",
    "level.34": "A bit of a lot",
    "hint.1": [
      "Tap the laser, or Fire photon, to send a photon.",
      "Drag the mirrors from your pieces onto the board, then tap them to turn them.",
      "Pieces with a gray frame are fixed.",
      "The photon should reach the detector."
    ],
    "hint.2": [
      "Give each detector some chance of catching a photon.",
      "Each run, only one detector clicks, but the percentages show every chance."
    ],
    "hint.3": [
      "Sometimes things get tricky.",
      "But you can afford to lose 12.5% of the photons."
    ],
    "hint.4": [
      "Fire to see what happens. Surprising, isn’t it?",
      "If you don’t know what to do, copy what you saw."
    ],
    "hint.5": [
      "Comebacks can turn out either way.",
      "Glass changes interference."
    ],
    "hint.6": [
      "Interference is subtle.",
      "Use it to your advantage."
    ],
    "hint.7": [
      "Every rock has a name.",
      "One beam always gets split."
    ],
    "hint.8": [
      "This is a famous experiment from 1887.",
      "No pressure!"
    ],
    "hint.9": [
      "So, can you do it?"
    ],
    "hint.10": [
      "Interference works perfectly only when both beams are exactly as bright."
    ],
    "hint.11": [
      "Dim the beam so the alarm stays quiet."
    ],
    "hint.12": [
      "Losing some photons is a price worth paying."
    ],
    "hint.13": [
      "Light can vibrate up and down, side to side, or at an angle."
    ],
    "hint.14": [
      "Polarizers absorb light that vibrates the other way."
    ],
    "hint.16": [
      "Seems unfixable…",
      "…unless you block some light so the rest can pass."
    ],
    "hint.17": [
      "Reuse the sugar."
    ],
    "hint.18": [
      "Vertical polarization bounces…",
      "…and horizontal goes through.",
      "What about diagonal polarization?"
    ],
    "hint.20": [
      "Perpendicular polarizations do not interfere."
    ],
    "hint.21": [
      "It’s a mini-boss level!"
    ],
    "hint.23": [
      "Two interferometers for the price of one!",
      "One of them is a Sagnac interferometer: a loop light runs both ways."
    ],
    "hint.26": [
      "Faraday rotators are like sugar…",
      "…but the turn depends on the direction."
    ],
    "hint.27": [
      "This is called an optical diode."
    ],
    "hint.32": [
      "Splitting and joining…"
    ],
    "hint.33": [
      "Adding and subtracting."
    ]
  },
  "ko": {
    "title": "빛의 미로",
    "subtitle": "거울, 빔 분할기, 설탕으로 광자 하나를 길들여 보세요.",
    "levelOf": "{total}단계 중 {n}단계",
    "levels": "단계",
    "previous": "이전 단계",
    "next": "다음 단계",
    "fire": "광자 발사",
    "firing": "광자가 날아가는 중…",
    "reset": "조각 되돌리기",
    "resetDone": "조각을 모두 되돌렸어요.",
    "tray": "내 조각",
    "trayEmpty": "조각을 모두 판에 놓았어요.",
    "route": "빨간 광원에서 발사해요. 거울로 빛을 파란 검출기까지 보내세요.",
    "trayHelp": "조각을 고르고 빈칸을 눌러요. 놓은 조각을 누르면 돌고, 여기로 끌어오면 빠져요.",
    "selected": "놓을 칸을 누르세요: {name}",
    "boardLabel": "광학 테이블, {columns}×{rows}칸",
    "cellEmpty": "빈칸",
    "cellPiece": "{name}, {facing}",
    "cellFixed": "{name}, 고정됨, {facing}",
    "facing0": "오른쪽 방향",
    "facing1": "위 방향",
    "facing2": "왼쪽 방향",
    "facing3": "아래 방향",
    "facingAny": "방향 없음",
    "tilt0": "가로",
    "tilt45": "/ 모양으로 기울어짐",
    "tilt90": "세로",
    "tilt135": "\\ 모양으로 기울어짐",
    "fixedNote": "회색 테두리 조각은 고정돼 있어요.",
    "goalAll": "목표: 광자가 매번 검출기에 닿게 하세요.",
    "goalShare": "목표: 광자가 {p}% 이상의 확률로 검출기에 닿게 하세요.",
    "goalAlways": "목표: 광자가 매번 검출기 중 하나에 닿게 하세요.",
    "goalEvery": "검출기 {n}개 모두 광자를 잡을 기회가 있어야 해요.",
    "goalQuiet": "목표: 경보기가 울리지 않게 하세요.",
    "goalAlarm": "경보기가 울리면 안 돼요.",
    "hints": "힌트",
    "won": "성공!",
    "wonDetail": "검출기에 닿을 확률 {p}%.",
    "failAlarm": "경보기가 울릴 확률이 {p}%예요. 1% 아래로 낮추는 게 먼저예요.",
    "failDetectors": "광자를 한 번도 못 받는 검출기가 {n}개 있어요. 모든 검출기에 기회를 주세요!",
    "failProbability": "검출기에 닿을 확률이 {p}%뿐이에요(목표 {goal}%). 다시 해 보세요!",
    "failNone": "아직 광자가 검출기에 닿을 가능성이 없어요.",
    "clickAt": "이번에는 광자가 여기서 잡혔어요: {name}.",
    "clickNone": "이번에는 광자가 테이블 밖으로 나갔어요.",
    "clickHelp": "한 번 쏠 때마다 광자는 딱 한 곳에서만 잡혀요. 퍼센트는 각 위치의 확률이에요.",
    "solvedCount": "{total}단계 중 {n}단계 해결",
    "solved": "해결",
    "open": "열기",
    "current": "지금",
    "howTo": "원리",
    "how1": "광자는 빛의 가장 작은 알갱이예요. 빔 분할기를 만나면 한쪽을 고르지 않고, 파동처럼 두 길로 동시에 가요.",
    "how2": "두 길이 다시 만나면 간섭이 일어나요. 각 길의 길이와 지나온 물질에 따라 더해지기도 하고 서로 지워지기도 해요.",
    "how3": "광자는 잡히는 순간에야 한 곳에 있게 돼요. 광자가 검출기에서 잡히도록 테이블을 꾸며 보세요.",
    "pieces": "조각 설명",
    "credit": "Piotr Migdał, Patryk Hes 등이 만든 Quantum Game(MIT 라이선스)을 바탕으로 했어요.",
    "source": "소스",
    "close": "닫기",
    "allSolved": "모든 단계를 해결했어요. 대단해요!",
    "tile.Source": "단일 광자 광원",
    "tile.Detector": "광자 검출기",
    "tile.DetectorFour": "전방향 검출기",
    "tile.ThinMirror": "거울",
    "tile.ThinSplitter": "빔 분할기",
    "tile.PolarizingSplitter": "편광 빔 분할기",
    "tile.Polarizer": "편광판",
    "tile.PolarizerNS": "한 축 편광판",
    "tile.PolarizerWE": "한 축 편광판",
    "tile.SugarSolution": "설탕물",
    "tile.DoubleSugarSolution": "진한 설탕물",
    "tile.FaradayRotator": "패러데이 회전자",
    "tile.Glass": "유리판",
    "tile.VacuumJar": "진공 병",
    "tile.Absorber": "필터",
    "tile.CornerCube": "코너 큐브",
    "tile.Rock": "바위",
    "tile.Mine": "빛 감지 경보기",
    "tileInfo.Source": "광자를 한 번에 하나씩 내보내요. 이걸 누르거나 광자 발사를 누르면 시작해요.",
    "tileInfo.Detector": "금색 창으로 광자가 들어오면 딸깍 울려요. 광자를 여기로 보내는 게 목표예요.",
    "tileInfo.DetectorFour": "어느 쪽에서 광자가 와도 딸깍 울려요.",
    "tileInfo.ThinMirror": "양쪽 면 모두 빛을 반사해요. 돌려서 빛의 방향을 바꾸세요.",
    "tileInfo.ThinSplitter": "빛의 절반은 반사하고 절반은 통과시키는 얇은 유리예요. 광자 하나가 두 길로 동시에 가요.",
    "tileInfo.PolarizingSplitter": "수직 편광은 반사하고 수평 편광은 통과시켜요.",
    "tileInfo.Polarizer": "줄무늬 방향으로 진동하는 빛만 통과시키고 나머지는 흡수해요. 선글라스와 카메라에 쓰여요.",
    "tileInfo.PolarizerNS": "한 축을 따라 가는 빛만, 그것도 줄무늬 방향으로 진동할 때만 통과해요. 다른 축으로 가는 빛은 막혀요.",
    "tileInfo.PolarizerWE": "한 축을 따라 가는 빛만, 그것도 줄무늬 방향으로 진동할 때만 통과해요. 다른 축으로 가는 빛은 막혀요.",
    "tileInfo.SugarSolution": "설탕 분자는 비틀려 있어서 빛의 편광을 45° 돌려요.",
    "tileInfo.DoubleSugarSolution": "설탕이 두 배라 빛의 편광을 90° 돌려요.",
    "tileInfo.FaradayRotator": "자석으로 편광을 45° 돌려요. 설탕과 달리 빛이 가는 방향에 따라 도는 방향이 달라서, 한쪽으로만 빛을 보내는 “광 다이오드”를 만들 수 있어요.",
    "tileInfo.Glass": "빛은 유리 속에서 느려져요. 이 유리판은 빛을 4분의 1 파장만큼 늦춰서 간섭을 바꿔요.",
    "tileInfo.VacuumJar": "빛은 공기보다 진공에서 조금 더 빨라요. 이 병은 빛을 4분의 1 파장만큼 앞당겨요.",
    "tileInfo.Absorber": "지나가는 빛의 절반을 흡수해요.",
    "tileInfo.CornerCube": "빛을 온 방향 그대로 되돌려 보내요.",
    "tileInfo.Rock": "빛을 흡수해요. 바위마다 이름이 있어요!",
    "tileInfo.Mine": "광자 하나만 닿아도 울려요. 확률을 1% 아래로 지키세요.",
    "level.1": "첫걸음",
    "level.2": "나누어 정복하라!",
    "level.3": "전부는 아니어도 어디에나",
    "level.4": "간섭을 만나다",
    "level.5": "간섭 바꾸기",
    "level.6": "간섭 이끌기",
    "level.7": "바위로 간섭 깨기",
    "level.8": "나만의 마이컬슨-몰리",
    "level.9": "위상이 중요해",
    "level.10": "들어오는 진폭 맞추기",
    "level.11": "빛 줄이기",
    "level.12": "세기 맞추기",
    "level.13": "설탕으로 편광 돌리기",
    "level.14": "모두 통과시켜",
    "level.15": "같은 것끼리",
    "level.16": "편광판 세 장",
    "level.17": "설탕 재활용",
    "level.18": "편광 빔 분할기",
    "level.19": "광학 탁구",
    "level.20": "수직은 달라",
    "level.21": "간섭 장애물 코스",
    "level.22": "기다릴 수 있어",
    "level.23": "사냑-마이컬슨-몰리",
    "level.24": "달콤한 광기",
    "level.25": "간섭 대소동",
    "level.26": "패러데이와 거울",
    "level.27": "뒤돌아보지 마",
    "level.28": "사냑 비틀기",
    "level.29": "편광 빔 분할기 아홉 개",
    "level.30": "한쪽 거울",
    "level.31": "달콤한 패러데이",
    "level.32": "연쇄 스위치",
    "level.33": "편광 간섭",
    "level.34": "조금씩 많이",
    "hint.1": [
      "레이저나 광자 발사를 누르면 광자가 나가요.",
      "내 조각에서 거울을 판으로 끌어다 놓고, 눌러서 돌리세요.",
      "회색 테두리 조각은 고정돼 있어요.",
      "광자가 검출기에 닿아야 해요."
    ],
    "hint.2": [
      "검출기마다 광자를 잡을 기회를 주세요.",
      "한 번에 검출기 하나만 울리지만, 퍼센트로 모든 확률을 보여 줘요."
    ],
    "hint.3": [
      "가끔은 까다로워요.",
      "하지만 광자 12.5%는 잃어도 괜찮아요."
    ],
    "hint.4": [
      "쏴서 무슨 일이 생기는지 보세요. 놀랍죠?",
      "모르겠으면 본 것을 따라 해 보세요."
    ],
    "hint.5": [
      "돌아온 빛은 어느 쪽으로든 갈 수 있어요.",
      "유리는 간섭을 바꿔요."
    ],
    "hint.6": [
      "간섭은 미묘해요.",
      "그걸 이용해 보세요."
    ],
    "hint.7": [
      "바위마다 이름이 있어요.",
      "빛 하나는 늘 갈라져요."
    ],
    "hint.8": [
      "1887년의 유명한 실험이에요.",
      "부담 갖지 마세요!"
    ],
    "hint.9": [
      "자, 해낼 수 있나요?"
    ],
    "hint.10": [
      "두 빛의 밝기가 똑같을 때만 간섭이 완벽해요."
    ],
    "hint.11": [
      "빛을 약하게 해서 경보기가 울리지 않게 하세요."
    ],
    "hint.12": [
      "광자를 좀 잃는 건 치를 만한 대가예요."
    ],
    "hint.13": [
      "빛은 위아래로, 옆으로, 비스듬히 진동할 수 있어요."
    ],
    "hint.14": [
      "편광판은 다른 방향으로 진동하는 빛을 흡수해요."
    ],
    "hint.16": [
      "해결할 수 없어 보이죠…",
      "…빛을 조금 막아서 나머지가 지나가게 하면 돼요."
    ],
    "hint.17": [
      "설탕을 다시 쓰세요."
    ],
    "hint.18": [
      "수직 편광은 튕겨 나가고…",
      "…수평 편광은 통과해요.",
      "대각선 편광은 어떨까요?"
    ],
    "hint.20": [
      "서로 수직인 편광은 간섭하지 않아요."
    ],
    "hint.21": [
      "중간 보스 단계예요!"
    ],
    "hint.23": [
      "간섭계 하나 값에 두 개!",
      "하나는 빛이 양쪽으로 도는 고리, 사냑 간섭계예요."
    ],
    "hint.26": [
      "패러데이 회전자는 설탕과 비슷하지만…",
      "…방향에 따라 도는 쪽이 달라요."
    ],
    "hint.27": [
      "이걸 광 다이오드라고 해요."
    ],
    "hint.32": [
      "나누고 합치고…"
    ],
    "hint.33": [
      "더하고 빼고."
    ]
  },
  "ja": {
    "title": "ミラー回路",
    "subtitle": "ミラー、ビームスプリッター、砂糖を使用して単一光子をガイドします。",
    "levelOf": "レベル{n}/{total}",
    "levels": "レベル",
    "previous": "前のレベル",
    "next": "次のレベル",
    "fire": "ファイアフォトン",
    "firing": "飛行中のフォトン…",
    "reset": "駒を戻す",
    "resetDone": "駒をトレイに戻します。",
    "tray": "あなたの駒",
    "trayEmpty": "すべての駒がボード上にあります。",
    "route": "赤から発射します。ミラーを使用して青い検出器に到達します。",
    "trayHelp": "ピースをタップしてから正方形をタップします。タップして回転するか、後ろにドラッグして削除します。",
    "selected": "正方形をタップして配置します: {name}",
    "boardLabel": "光学テーブル、{columns} x {rows} の正方形",
    "cellEmpty": "空の四角形",
    "cellPiece": "{name}、{facing}",
    "cellFixed": "{name}、固定、{facing}",
    "facing0": "右向き",
    "facing1": "上向き",
    "facing2": "左向き",
    "facing3": "下向き",
    "facingAny": "方向なし",
    "tilt0": "水平",
    "tilt45": "/ のように傾けます",
    "tilt90": "縦",
    "tilt135": "\\のように傾いています",
    "fixedNote": "灰色の枠の部分が固定されます。",
    "goalAll": "目標: 毎回光子を検出器に到達させます。",
    "goalShare": "目標: 光子は少なくとも {p}% の確率で検出器に到達します。",
    "goalAlways": "目標: 光子は毎回いずれかの検出器に到達します。",
    "goalEvery": "すべての検出器 ({n}) にフォトンを捕捉するチャンスを与えます。",
    "goalQuiet": "目標: アラームを静かに保ちます。",
    "goalAlarm": "アラームを鳴らさないでください。",
    "hints": "ヒント",
    "won": "やったね!",
    "wonDetail": "{p}% の確率で探知機に到達します。",
    "failAlarm": "{p}% の確率でアラームが鳴ります。それが 1% 未満になるまでは何も問題ありません。",
    "failDetectors": "{n} 検出器は光子を取得しません。すべての探知機にチャンスを与えましょう!",
    "failProbability": "検出器に到達する確率は {p}% のみ (目標は {goal}%)。頑張ってください！",
    "failNone": "光子が検出器に到達する可能性はまだありません。",
    "clickAt": "この実行で、フォトンは {name} によってキャッチされました。",
    "clickNone": "この実行により、フォトンはテーブルから離れました。",
    "clickHelp": "実行ごとに、1 つのフォトンが 1 か所だけで捕捉されます。パーセンテージは可能性を示します。",
    "solvedCount": "{n}/{total} が解決されました",
    "solved": "解決しました",
    "open": "開く",
    "current": "現在",
    "howTo": "仕組み",
    "how1": "単一の光子は最小の光です。ビーム スプリッターでは、どちら側を選ぶこともなく、波として一度に両方向に進みます。",
    "how2": "2 つの道が再び交わると干渉します。各パスの長さと通過内容に応じて、それらは加算または相殺されます。",
    "how3": "フォトンが捕らえられた場合にのみ、それは 1 か所に集まります。あなたの仕事は、最終的に検出器に到達するようにテーブルをセットアップすることです。",
    "pieces": "駒",
    "credit": "Piotr Migdał、Patryk Hes および寄稿者による Quantum Game に基づいています (MIT ライセンス)。",
    "source": "ソース",
    "close": "閉じる",
    "allSolved": "すべてのレベルを解決しました。いい仕事だ！",
    "tile.Source": "単一光子源",
    "tile.Detector": "フォトン検出器",
    "tile.DetectorFour": "全周囲探知機",
    "tile.ThinMirror": "ミラー",
    "tile.ThinSplitter": "ビームスプリッター",
    "tile.PolarizingSplitter": "偏光ビームスプリッター",
    "tile.Polarizer": "偏光子",
    "tile.PolarizerNS": "単軸偏光子",
    "tile.PolarizerWE": "単軸偏光子",
    "tile.SugarSolution": "砂糖溶液",
    "tile.DoubleSugarSolution": "倍糖液",
    "tile.FaradayRotator": "ファラデー回転子",
    "tile.Glass": "ガラス板",
    "tile.VacuumJar": "真空ジャー",
    "tile.Absorber": "フィルター",
    "tile.CornerCube": "コーナーキューブ",
    "tile.Rock": "ロック",
    "tile.Mine": "光感知アラーム",
    "tileInfo.Source": "一度に 1 つのフォトンを送信します。それをタップするか、ファイアフォトンをタップして開始します。",
    "tileInfo.Detector": "フォトンが金色の窓から入ってくるとクリックします。あなたの目標は、ここでフォトンを入手することです。",
    "tileInfo.DetectorFour": "どちらかの側からフォトンが入ってくるとクリックします。",
    "tileInfo.ThinMirror": "両側からの光を反射します。回してビームを操縦します。",
    "tileInfo.ThinSplitter": "光の半分を反射し、半分を透過する薄いガラスのスライス。 1 つの光子が両方の経路を同時に通過します。",
    "tileInfo.PolarizingSplitter": "垂直偏光を反射し、水平偏光を透過します。",
    "tileInfo.Polarizer": "ストライプに沿って振動する光のみを通過させ、残りは吸収します。サングラスやカメラにも使用されています。",
    "tileInfo.PolarizerNS": "1 つの軸に沿って進む光のみが通過でき、それがストライプに沿って振動する場合に限ります。他の軸に沿った光は遮断されます。",
    "tileInfo.PolarizerWE": "1 つの軸に沿って進む光のみが通過でき、それがストライプに沿って振動する場合に限ります。他の軸に沿った光は遮断されます。",
    "tileInfo.SugarSolution": "糖分子はねじれているため、光の偏光が 45 度変わります。",
    "tileInfo.DoubleSugarSolution": "砂糖の 2 倍: 光の偏光を 90° 変えます。",
    "tileInfo.FaradayRotator": "磁石で偏波を45°回転します。砂糖とは異なり、順番は光がどの方向に進むかに依存するため、一方向の「光ダイオード」が可能になります。",
    "tileInfo.Glass": "ガラスの中では光が遅くなります。このスラブは光を波長の 4 分の 1 だけ抑制し、干渉を変化させます。",
    "tileInfo.VacuumJar": "真空中の光は空気中よりも少し速くなります。この瓶は波長の 4 分の 1 だけ前進させます。",
    "tileInfo.Absorber": "透過する光の半分を吸収します。",
    "tileInfo.CornerCube": "光を来た道にまっすぐ送り返します。",
    "tileInfo.Rock": "光を吸収します。それぞれの岩には名前があるんです！",
    "tileInfo.Mine": "単一のフォトンが触れると消灯します。確率は 1% 未満に抑えてください。",
    "level.1": "最初のステップ",
    "level.2": "分割して征服してください!",
    "level.3": "すべてではありませんが、どこでも",
    "level.4": "干渉の発生",
    "level.5": "干渉を変更する",
    "level.6": "ガイド干渉",
    "level.7": "岩との干渉を解消",
    "level.8": "あなた自身のマイケルソン・モーリー",
    "level.9": "フェーズが重要",
    "level.10": "バランス入力振幅",
    "level.11": "ビームを減衰します",
    "level.12": "強度を一致させます",
    "level.13": "砂糖で偏光を回転",
    "level.14": "すべてを通過させます",
    "level.15": "リンゴとリンゴ",
    "level.16": "3 つの偏光板",
    "level.17": "砂糖のリサイクル",
    "level.18": "偏光ビームスプリッター",
    "level.19": "光学式卓球",
    "level.20": "垂直が異なります",
    "level.21": "干渉障害物コース",
    "level.22": "待つことができます",
    "level.23": "サニャック–マイケルソン–モーリー",
    "level.24": "甘い狂気",
    "level.25": "インターフレンジー",
    "level.26": "ファラデーとミラー",
    "level.27": "振り返ってはいけない",
    "level.28": "サニャックツイスト",
    "level.29": "9 つの偏光ビームスプリッター",
    "level.30": "マジックミラー",
    "level.31": "スイート ファラデー",
    "level.32": "カスケードスイッチ",
    "level.33": "干渉偏波",
    "level.34": "ちょっと多い",
    "hint.1": [
      "レーザーをタップするか、フォトンを発射してフォトンを送信します。",
      "自分の駒のミラーをボード上にドラッグし、タップして回転させます。",
      "灰色の枠の部分が固定されます。",
      "光子は検出器に到達するはずです。"
    ],
    "hint.2": [
      "各検出器に光子を捕捉するチャンスを与えます。",
      "実行ごとに 1 つの検出器のみがクリックされますが、パーセンテージはあらゆる可能性を示します。"
    ],
    "hint.3": [
      "時には物事が難しくなることがあります。",
      "ただし、フォトンの 12.5% を失っても大丈夫です。"
    ],
    "hint.4": [
      "発砲して何が起こるかを確認します。驚きですね。",
      "何をすればよいかわからない場合は、見たものをコピーしてください。"
    ],
    "hint.5": [
      "カムバックはどちらの結果になる可能性があります。",
      "ガラスが干渉を変更します。"
    ],
    "hint.6": [
      "干渉は微妙です。",
      "有効に活用してください。"
    ],
    "hint.7": [
      "すべての岩には名前があります。",
      "1 つのビームが常に分割されます。"
    ],
    "hint.8": [
      "これは 1887 年の有名な実験です。",
      "押さないでください。"
    ],
    "hint.9": [
      "それで、できますか?"
    ],
    "hint.10": [
      "干渉は、両方のビームがまったく同じ明るさの場合にのみ完全に機能します。"
    ],
    "hint.11": [
      "アラームが静かになるようにビームを暗くします。"
    ],
    "hint.12": [
      "フォトンの一部を失うことは、支払う価値のある代償です。"
    ],
    "hint.13": [
      "ライトは上下、左右、または斜めに振動します。"
    ],
    "hint.14": [
      "偏光子は、逆に振動する光を吸収します。"
    ],
    "hint.16": [
      "修正できないようです…",
      "…光を遮断しない限り、残りの光は通過できます。"
    ],
    "hint.17": [
      "砂糖を再利用します。"
    ],
    "hint.18": [
      "垂直偏波がバウンスします…",
      "…そして水平方向が通過します。",
      "斜め偏波についてはどうですか?"
    ],
    "hint.20": [
      "垂直偏波は干渉しません。"
    ],
    "hint.21": [
      "ミニボスレベルです!"
    ],
    "hint.23": [
      "干渉計 2 つを 1 つ分の価格で!",
      "そのうちの 1 つはサニャック干渉計です。ループ ライトが双方向に動作します。"
    ],
    "hint.26": [
      "ファラデー回転子は砂糖のようなものです…",
      "…ただし、ターンは方向によって異なります。"
    ],
    "hint.27": [
      "これは光ダイオードと呼ばれます。"
    ],
    "hint.32": [
      "分割と結合…"
    ],
    "hint.33": [
      "加算と減算。"
    ]
  },
  "zh-Hans": {
    "title": "镜像电路",
    "subtitle": "用镜子、分束器和糖引导单光子。",
    "levelOf": "{total}的级别{n}",
    "levels": "级别",
    "previous": "上一级",
    "next": "下一级别",
    "fire": "发射光子",
    "firing": "飞行中的光子……",
    "reset": "返回棋子",
    "resetDone": "碎片返回托盘。",
    "tray": "你的作品",
    "trayEmpty": "所有棋子都在棋盘上。",
    "route": "红色火焰。使用镜子到达蓝色探测器。",
    "trayHelp": "点击一块，然后点击一个正方形。点击以旋转或向后拖动以删除。",
    "selected": "点击一个方块来放置：{name}",
    "boardLabel": "光学平台，{columns} × {rows} 方块",
    "cellEmpty": "空方块",
    "cellPiece": "{name}、{facing}",
    "cellFixed": "{name}，固定，{facing}",
    "facing0": "朝右",
    "facing1": "朝上",
    "facing2": "朝左",
    "facing3": "朝下",
    "facingAny": "无方向",
    "tilt0": "水平",
    "tilt45": "倾斜如/",
    "tilt90": "垂直",
    "tilt135": "倾斜如\\",
    "fixedNote": "带有灰色框的棋子被固定。",
    "goalAll": "目标：每次都让光子到达探测器。",
    "goalShare": "目标：光子至少有 {p}% 的时间到达探测器。",
    "goalAlways": "目标：光子每次到达探测器之一。",
    "goalEvery": "给每个探测器（{n}）一些捕获光子的机会。",
    "goalQuiet": "目标：保持闹钟安静。",
    "goalAlarm": "不要让闹钟响起。",
    "hints": "提示",
    "won": "你做到了！",
    "wonDetail": "到达探测器的{p}% 几率。",
    "failAlarm": "{p}%的几率触发警报。在低于 1% 之前，其他一切都不重要。",
    "failDetectors": "{n} 探测器永远不会获得光子。给每个探测器一个机会！",
    "failProbability": "只有{p}％的机会到达探测器（目标是{goal}％）。继续努力！",
    "failNone": "光子还没有机会到达探测器。",
    "clickAt": "这次运行，光子被：{name}捕获。",
    "clickNone": "这次运行，光子离开了桌子。",
    "clickHelp": "每次运行，一个光子仅被捕获在一个位置。百分比显示了机会。",
    "solvedCount": "{total}的{n}已解决",
    "solved": "已解决",
    "open": "打开",
    "current": "当前",
    "howTo": "工作原理",
    "how1": "单个光子是最小的光。在分束器处，它不会选择一边：它会像波一样同时向两个方向传播。",
    "how2": "当两条路径再次相遇时，它们会发生干涉。它们可以相加或抵消，具体取决于每条路径的长度和经过的内容。",
    "how3": "只有当光子被捕获时，它才会最终到达一个地方。您的工作是设置桌子，使其最终到达探测器。",
    "pieces": "碎片",
    "credit": "基于 Piotr Migdał、Patryk Hes 和贡献者的量子游戏（MIT 许可）。",
    "source": "来源",
    "close": "关闭",
    "allSolved": "您已解决了每个级别。干得好！",
    "tile.Source": "单光子源",
    "tile.Detector": "光子探测器",
    "tile.DetectorFour": "全能探测器",
    "tile.ThinMirror": "镜子",
    "tile.ThinSplitter": "分光器",
    "tile.PolarizingSplitter": "偏振分束器",
    "tile.Polarizer": "偏光镜",
    "tile.PolarizerNS": "单轴偏光镜",
    "tile.PolarizerWE": "单轴偏光镜",
    "tile.SugarSolution": "糖溶液",
    "tile.DoubleSugarSolution": "双糖溶液",
    "tile.FaradayRotator": "法拉第旋转器",
    "tile.Glass": "玻璃板",
    "tile.VacuumJar": "真空罐",
    "tile.Absorber": "过滤器",
    "tile.CornerCube": "角立方体",
    "tile.Rock": "摇滚",
    "tile.Mine": "光敏报警",
    "tileInfo.Source": "一次发出一个光子。点击它或发射光子即可开始。",
    "tileInfo.Detector": "当光子通过其金色窗口进入时单击。你的目标是让光子到达这里。",
    "tileInfo.DetectorFour": "当光子从任意一侧进入时单击。",
    "tileInfo.ThinMirror": "从两侧反射光线。转动它来控制光束。",
    "tileInfo.ThinSplitter": "一片薄薄的玻璃片，可反射一半光线并让一半光线透过。一个光子同时走两条路径。",
    "tileInfo.PolarizingSplitter": "反射垂直偏振光并让水平偏振光通过。",
    "tileInfo.Polarizer": "仅让沿着其条纹振动的光通过并吸收其余的光。太阳镜和相机都使用它们。",
    "tileInfo.PolarizerNS": "只有沿着一个轴传播的光才能通过，并且只有当它沿着条纹振动时。沿另一轴的光被阻挡。",
    "tileInfo.PolarizerWE": "只有沿着一个轴传播的光才能通过，并且只有当它沿着条纹振动时。沿另一轴的光被阻挡。",
    "tileInfo.SugarSolution": "糖分子是扭曲的，因此它们将光的偏振方向旋转45°。",
    "tileInfo.DoubleSugarSolution": "两倍糖：将光的偏振旋转 90°。",
    "tileInfo.FaradayRotator": "用磁铁将极化旋转 45°。与糖不同的是，转向取决于光的传播方向，这使得单向“光学二极管”成为可能。",
    "tileInfo.Glass": "光线在玻璃中变慢。这块板将其阻挡了四分之一波长，从而改变了干扰。",
    "tileInfo.VacuumJar": "光在真空中比在空气中快一点。这个罐子将其向前移动了四分之一波长。",
    "tileInfo.Absorber": "吸收一半穿过的光。",
    "tileInfo.CornerCube": "将光线直接按原路发送。",
    "tileInfo.Rock": "吸收光线。每块石头都有名字！",
    "tileInfo.Mine": "如果有单个光子接触它，就会熄灭。将机会保持在 1% 以下。",
    "level.1": "第一步",
    "level.2": "分而治之！",
    "level.3": "不是全部，但无处不在",
    "level.4": "引入干扰",
    "level.5": "改变干扰",
    "level.6": "引导干扰",
    "level.7": "用岩石打破干扰",
    "level.8": "您自己的迈克尔逊-莫雷",
    "level.9": "相位很重要",
    "level.10": "平衡输入幅度",
    "level.11": "衰减光束",
    "level.12": "匹配强度",
    "level.13": "用糖旋转偏振",
    "level.14": "让一切顺利",
    "level.15": "苹果到苹果",
    "level.16": "三个偏光镜",
    "level.17": "糖回收",
    "level.18": "偏振分束器",
    "level.19": "光学乒乓球",
    "level.20": "垂直方向不同",
    "level.21": "干扰障碍物路线",
    "level.22": "可以等",
    "level.23": "萨尼亚克-迈克尔逊-莫利",
    "level.24": "甜蜜的疯狂",
    "level.25": "Interfrenzy",
    "level.26": "法拉第和镜子",
    "level.27": "你不应该回头",
    "level.28": "萨尼亚克扭纹",
    "level.29": "九个偏振分束器",
    "level.30": "单向镜子",
    "level.31": "甜蜜的法拉第",
    "level.32": "级联开关",
    "level.33": "干扰偏振",
    "level.34": "有点多",
    "hint.1": [
      "点击激光或发射光子以发送光子。",
      "将镜子从棋子拖到棋盘上，然后点击它们以转动它们。",
      "带有灰色框的棋子被固定。",
      "光子应该到达探测器。"
    ],
    "hint.2": [
      "给每个探测器一些捕获光子的机会。",
      "每次运行，只有一个探测器点击，但百分比显示了每一次机会。"
    ],
    "hint.3": [
      "有时事情会变得棘手。",
      "但是你可以承受损失 12.5% 的光子。"
    ],
    "hint.4": [
      "开火看看会发生什么。令人惊讶，不是吗？",
      "如果您不知道该怎么做，请复制您所看到的内容。"
    ],
    "hint.5": [
      "无论哪种方式，卷土重来都可以。",
      "玻璃改变干扰。"
    ],
    "hint.6": [
      "干扰很细微。",
      "利用它来发挥你的优势。"
    ],
    "hint.7": [
      "每块岩石都有一个名字。",
      "一根光束总是被分裂。"
    ],
    "hint.8": [
      "这是1887年的一个著名实验。",
      "无压力！"
    ],
    "hint.9": [
      "那么，你能做到吗？"
    ],
    "hint.10": [
      "只有当两束光束完全一样亮时，干涉才能完美发挥作用。"
    ],
    "hint.11": [
      "调暗光束，使警报保持安静。"
    ],
    "hint.12": [
      "失去一些光子是值得付出的代价。"
    ],
    "hint.13": [
      "灯光可以上下、左右或以一定角度振动。"
    ],
    "hint.14": [
      "偏光镜吸收以相反方式振动的光。"
    ],
    "hint.16": [
      "似乎无法修复……",
      "……除非你挡住一些光，这样其余的光才能通过。"
    ],
    "hint.17": [
      "重复使用糖。"
    ],
    "hint.18": [
      "垂直偏振反射……",
      "……水平方向穿过。",
      "对角偏振怎么样？"
    ],
    "hint.20": [
      "垂直偏振不干涉。"
    ],
    "hint.21": [
      "这是一个小boss关卡！"
    ],
    "hint.23": [
      "用一台干涉仪的价格购买两台干涉仪！",
      "其中之一是萨格纳克干涉仪：环形灯双向运行。"
    ],
    "hint.26": [
      "法拉第旋转器就像糖一样……",
      "……但转弯取决于方向。"
    ],
    "hint.27": [
      "这称为光学二极管。"
    ],
    "hint.32": [
      "分裂和合并……"
    ],
    "hint.33": [
      "加法和减法。"
    ]
  },
  "zh-Hant": {
    "title": "鏡像電路",
    "subtitle": "用鏡子、分光鏡和糖引導單光子。",
    "levelOf": "{total}的等級{n}",
    "levels": "級別",
    "previous": "上一級",
    "next": "下一級別",
    "fire": "發射光子",
    "firing": "飛行中的光子…",
    "reset": "返回棋子",
    "resetDone": "碎片返回托盤。",
    "tray": "你的作品",
    "trayEmpty": "所有棋子都在棋盤上。",
    "route": "紅色火焰。使用鏡子到達藍色探測器。",
    "trayHelp": "點選一塊，然後點選一個正方形。點擊以旋轉或向後拖曳以刪除。",
    "selected": "點選一個方塊來放置：{name}",
    "boardLabel": "光學平台，{columns} × {rows} 方塊",
    "cellEmpty": "空方塊",
    "cellPiece": "{name}、{facing}",
    "cellFixed": "{name}，固定，{facing}",
    "facing0": "朝右",
    "facing1": "朝上",
    "facing2": "朝左",
    "facing3": "朝下",
    "facingAny": "無方向",
    "tilt0": "水平",
    "tilt45": "傾斜如/",
    "tilt90": "垂直",
    "tilt135": "傾斜如\\",
    "fixedNote": "帶有灰色框的棋子被固定。",
    "goalAll": "目標：每次都讓光子到達偵測器。",
    "goalShare": "目標：光子至少有 {p}% 的時間到達偵測器。",
    "goalAlways": "目標：光子每次到達探測器之一。",
    "goalEvery": "給每個探測器（{n}）一些捕捉光子的機會。",
    "goalQuiet": "目標：保持鬧鐘安靜。",
    "goalAlarm": "不要讓鬧鐘響起。",
    "hints": "提示",
    "won": "你做到了！",
    "wonDetail": "到達探測器的{p}% 幾率。",
    "failAlarm": "{p}%的幾率觸發警報。在低於 1% 之前，其他一切都不重要。",
    "failDetectors": "{n} 探測器永遠不會得到光子。給每個探測器一個機會！",
    "failProbability": "只有{p}％的機會到達探測器（目標是{goal}％）。繼續努力！",
    "failNone": "光子還沒有機會到達探測器。",
    "clickAt": "這次運行，光子被：{name}捕獲。",
    "clickNone": "這次運行，光子離開了桌子。",
    "clickHelp": "每次運行，一個光子僅被捕獲在一個位置。百分比顯示了機會。",
    "solvedCount": "{total}的{n}已解決",
    "solved": "已解決",
    "open": "打開",
    "current": "當前",
    "howTo": "工作原理",
    "how1": "單一光子是最小的光。在分束器處，它不會選擇一邊：它會像波一樣同時向兩個方向傳播。",
    "how2": "當兩條路徑再次相遇時，它們會發生干涉。它們可以相加或抵消，這取決於每條路徑的長度和經過的內容。",
    "how3": "只有當光子被捕獲時，它才會最終到達一個地方。您的工作是設置桌子，使其最終到達探測器。",
    "pieces": "碎片",
    "credit": "基於 Piotr Migdał、Patryk Hes 和貢獻者的量子遊戲（MIT 許可）。",
    "source": "來源",
    "close": "關閉",
    "allSolved": "您已解決了每個等級。幹得好！",
    "tile.Source": "單光子源",
    "tile.Detector": "光子探測器",
    "tile.DetectorFour": "全能探測器",
    "tile.ThinMirror": "鏡子",
    "tile.ThinSplitter": "分光器",
    "tile.PolarizingSplitter": "偏振分束器",
    "tile.Polarizer": "偏光鏡",
    "tile.PolarizerNS": "單軸偏光鏡",
    "tile.PolarizerWE": "單軸偏光鏡",
    "tile.SugarSolution": "糖溶液",
    "tile.DoubleSugarSolution": "雙醣溶液",
    "tile.FaradayRotator": "法拉第旋轉器",
    "tile.Glass": "玻璃板",
    "tile.VacuumJar": "真空罐",
    "tile.Absorber": "過濾器",
    "tile.CornerCube": "角立方體",
    "tile.Rock": "搖滾",
    "tile.Mine": "光敏警報",
    "tileInfo.Source": "一次發出一個光子。點擊它或發射光子即可開始。",
    "tileInfo.Detector": "當光子通過其金色視窗進入時單擊。你的目標是讓光子到達這裡。",
    "tileInfo.DetectorFour": "當光子從任何一側進入時單擊。",
    "tileInfo.ThinMirror": "從兩側反射光線。轉動它來控制光束。",
    "tileInfo.ThinSplitter": "一片薄薄的玻璃片，可反射一半光線並讓一半光線穿透。一個光子同時走兩條路徑。",
    "tileInfo.PolarizingSplitter": "反射垂直偏振光並讓水平偏振光通過。",
    "tileInfo.Polarizer": "僅讓沿著其條紋振動的光通過並吸收其餘的光。太陽眼鏡和相機都使用它們。",
    "tileInfo.PolarizerNS": "只有沿著一個軸傳播的光才能通過，並且只有當它沿著條紋振動時。沿著另一軸的光被阻擋。",
    "tileInfo.PolarizerWE": "只有沿著一個軸傳播的光才能通過，並且只有當它沿著條紋振動時。沿著另一軸的光被阻擋。",
    "tileInfo.SugarSolution": "糖分子是扭曲的，因此它們將光的偏振方向旋轉45°。",
    "tileInfo.DoubleSugarSolution": "兩倍糖：將光的偏振旋轉 90°。",
    "tileInfo.FaradayRotator": "用磁鐵將極化旋轉 45°。與糖不同的是，轉向取決於光的傳播方向，這使得單向「光學二極體」成為可能。",
    "tileInfo.Glass": "光線在玻璃中變慢。這塊板將其阻擋了四分之一波長，從而改變了乾擾。",
    "tileInfo.VacuumJar": "光在真空中比在空氣中快一點。這個罐子將其向前移動了四分之一波長。",
    "tileInfo.Absorber": "吸收一半穿過的光。",
    "tileInfo.CornerCube": "將光線直接以原路發送。",
    "tileInfo.Rock": "吸收光線。每塊石頭都有名字！",
    "tileInfo.Mine": "如果有單一光子接觸它，就會熄滅。將機會保持在 1% 以下。",
    "level.1": "第一步",
    "level.2": "分而治之！",
    "level.3": "不是全部，但無所不在",
    "level.4": "引入乾擾",
    "level.5": "改變幹擾",
    "level.6": "引導幹擾",
    "level.7": "用岩石打破幹擾",
    "level.8": "您自己的邁克爾遜-莫雷",
    "level.9": "相位很重要",
    "level.10": "平衡輸入幅度",
    "level.11": "衰減光束",
    "level.12": "匹配強度",
    "level.13": "用糖旋轉偏振",
    "level.14": "讓一切順利",
    "level.15": "蘋果到蘋果",
    "level.16": "三個偏光鏡",
    "level.17": "糖回收",
    "level.18": "偏振分束器",
    "level.19": "光學乒乓球",
    "level.20": "垂直方向不同",
    "level.21": "幹擾障礙物路線",
    "level.22": "可以等",
    "level.23": "薩尼亞克-邁克爾遜-莫利",
    "level.24": "甜蜜的瘋狂",
    "level.25": "Interfrenzy",
    "level.26": "法拉第與鏡子",
    "level.27": "你不該回頭",
    "level.28": "薩尼亞克扭紋",
    "level.29": "九個偏振分束器",
    "level.30": "單向鏡子",
    "level.31": "甜美的法拉第",
    "level.32": "級聯開關",
    "level.33": "幹擾偏振",
    "level.34": "有點多",
    "hint.1": [
      "點擊雷射或發射光子以發送光子。",
      "將鏡子從棋子拖曳到棋盤上，然後點擊它們以轉動它們。",
      "帶有灰色框的棋子被固定。",
      "光子應該到達探測器。"
    ],
    "hint.2": [
      "給每個探測器一些捕捉光子的機會。",
      "每次運行，只有一個探測器點擊，但百分比顯示了每個機會。"
    ],
    "hint.3": [
      "有時事情會變得棘手。",
      "但是你可以承受損失 12.5% 的光子。"
    ],
    "hint.4": [
      "開火看看會發生什麼事。令人驚訝，不是嗎？",
      "如果您不知道該怎麼做，請複製您所看到的內容。"
    ],
    "hint.5": [
      "無論哪種方式，捲土重來都可以。",
      "玻璃改變幹擾。"
    ],
    "hint.6": [
      "幹擾很細微。",
      "利用它來發揮你的優勢。"
    ],
    "hint.7": [
      "每塊岩石都有一個名字。",
      "一根光束總是被分裂。"
    ],
    "hint.8": [
      "這是1887年的一個著名實驗。",
      "無壓力！"
    ],
    "hint.9": [
      "那麼，你能做到嗎？"
    ],
    "hint.10": [
      "只有當兩束光束完全一樣亮時，干涉才能完美發揮作用。"
    ],
    "hint.11": [
      "調暗光束，使警報保持安靜。"
    ],
    "hint.12": [
      "失去一些光子是值得付出的代價。"
    ],
    "hint.13": [
      "燈光可以上下、左右或以一定角度振動。"
    ],
    "hint.14": [
      "偏光鏡吸收以相反方式振動的光。"
    ],
    "hint.16": [
      "似乎無法修復…",
      "……除非你擋住一些光，這樣其餘的光才能通過。"
    ],
    "hint.17": [
      "重複使用糖。"
    ],
    "hint.18": [
      "垂直偏振反射…",
      "…水平方向穿過。",
      "對角偏振怎麼樣？"
    ],
    "hint.20": [
      "垂直偏振不干涉。"
    ],
    "hint.21": [
      "這是一個小boss關卡！"
    ],
    "hint.23": [
      "用一台干涉儀的價格購買兩台干涉儀！",
      "其中之一是薩格納克乾涉儀：環形燈雙向運轉。"
    ],
    "hint.26": [
      "法拉第旋轉器就像糖一樣…",
      "…但轉彎取決於方向。"
    ],
    "hint.27": [
      "這稱為光學二極體。"
    ],
    "hint.32": [
      "分裂和合併…"
    ],
    "hint.33": [
      "加法和減法。"
    ]
  },
  "fr": {
    "title": "Circuit miroir",
    "subtitle": "Guidez les photons uniques avec des miroirs, des séparateurs de faisceaux et du sucre.",
    "levelOf": "Niveau {n} de {total}",
    "levels": "Niveaux",
    "previous": "Niveau précédent",
    "next": "Niveau suivant",
    "fire": "Photon de feu",
    "firing": "Photon en vol…",
    "reset": "Retourner les pièces",
    "resetDone": "Pièces retournées au plateau.",
    "tray": "Vos pièces",
    "trayEmpty": "Toutes les pièces sont sur le plateau.",
    "route": "Feu depuis le rouge. Utilisez des miroirs pour atteindre le détecteur bleu.",
    "trayHelp": "Appuyez sur une pièce, puis sur un carré. Appuyez pour faire pivoter ou faites glisser pour supprimer.",
    "selected": "Appuyez sur un carré pour placer : {name}",
    "boardLabel": "Table optique, {columns} par {rows} carrés",
    "cellEmpty": "Carré vide",
    "cellPiece": "{name}, {facing}",
    "cellFixed": "{name}, fixe, {facing}",
    "facing0": "vers la droite",
    "facing1": "vers le haut",
    "facing2": "vers la gauche",
    "facing3": "vers le bas",
    "facingAny": "pas de direction",
    "tilt0": "horizontal",
    "tilt45": "incliné comme /",
    "tilt90": "vertical",
    "tilt135": "incliné comme \\",
    "fixedNote": "Les pièces avec un cadre gris sont fixes.",
    "goalAll": "Objectif : amener le photon au détecteur à chaque fois.",
    "goalShare": "Objectif : le photon atteint un détecteur au moins {p}% du temps.",
    "goalAlways": "Objectif : le photon atteint à chaque fois un des détecteurs.",
    "goalEvery": "Donnez à chaque détecteur ({n}) une chance d'attraper le photon.",
    "goalQuiet": "Objectif : maintenir l'alarme silencieuse.",
    "goalAlarm": "Ne laissez pas l'alarme se déclencher.",
    "hints": "Indices",
    "won": "Vous l'avez fait !",
    "wonDetail": "{p}% de chance d'atteindre un détecteur.",
    "failAlarm": "{p}% de chance de déclencher l'alarme. Rien d'autre n'a d'importance jusqu'à ce que ce chiffre soit inférieur à 1 %.",
    "failDetectors": "le(s) détecteur(s) {n} ne reçoivent jamais le photon. Donnez une chance à chaque détecteur !",
    "failProbability": "Seulement {p}% de chance d'atteindre un détecteur (l'objectif est {goal}%). Continuez à essayer !",
    "failNone": "Aucune chance que le photon atteigne un détecteur pour l'instant.",
    "clickAt": "Cette course, le photon a été capturé par : {name}.",
    "clickNone": "Cette course, le photon a quitté la table.",
    "clickHelp": "À chaque passage, un photon est capturé à un seul endroit. Les pourcentages montrent les chances.",
    "solvedCount": "{n} de {total} résolu",
    "solved": "Résolu",
    "open": "Ouvrir",
    "current": "Actuel",
    "howTo": "Comment ça marche",
    "how1": "Un seul photon est le plus petit morceau de lumière. Sur un séparateur de faisceau, il ne choisit pas de côté : il va dans les deux sens à la fois, comme une vague.",
    "how2": "Lorsque les deux chemins se rejoignent, ils interfèrent. Ils peuvent s’additionner ou s’annuler, en fonction de la longueur de chaque chemin et de ce qu’il a traversé.",
    "how3": "Ce n'est que lorsque le photon est capturé qu'il se retrouve au même endroit. Votre travail consiste à installer la table pour qu'elle aboutisse aux détecteurs.",
    "pieces": "Les pièces",
    "credit": "Basé sur Quantum Game de Piotr Migdał, Patryk Hes et contributeurs (Licence MIT).",
    "source": "Source",
    "close": "Fermer",
    "allSolved": "Vous avez résolu tous les niveaux. Beau travail !",
    "tile.Source": "Source monophoton",
    "tile.Detector": "Détecteur de photons",
    "tile.DetectorFour": "Détecteur polyvalent",
    "tile.ThinMirror": "Miroir",
    "tile.ThinSplitter": "Séparateur de faisceau",
    "tile.PolarizingSplitter": "Séparateur de faisceau polarisant",
    "tile.Polarizer": "Polariseur",
    "tile.PolarizerNS": "Polariseur mono-axe",
    "tile.PolarizerWE": "Polariseur mono-axe",
    "tile.SugarSolution": "Solution de sucre",
    "tile.DoubleSugarSolution": "Solution double sucre",
    "tile.FaradayRotator": "Rotateur de Faraday",
    "tile.Glass": "Dalle de verre",
    "tile.VacuumJar": "Pot sous vide",
    "tile.Absorber": "Filtrer",
    "tile.CornerCube": "Cube d'angle",
    "tile.Rock": "Rocher",
    "tile.Mine": "Alarme sensible à la lumière",
    "tileInfo.Source": "envoie un photon à la fois. Appuyez dessus, ou Fire photon, pour commencer.",
    "tileInfo.Detector": "Clique lorsqu'un photon entre par sa fenêtre dorée. Votre objectif est d'obtenir le photon ici.",
    "tileInfo.DetectorFour": "Clique lorsqu'un photon arrive de n'importe quel côté.",
    "tileInfo.ThinMirror": "réfléchit la lumière des deux côtés. Tournez-le pour diriger le faisceau.",
    "tileInfo.ThinSplitter": "Une fine tranche de verre qui réfléchit la moitié de la lumière et en laisse passer la moitié. Un photon emprunte les deux chemins à la fois.",
    "tileInfo.PolarizingSplitter": "réfléchit la lumière polarisée verticalement et laisse passer la lumière polarisée horizontalement.",
    "tileInfo.Polarizer": "Laisse passer uniquement la lumière qui vibre le long de ses rayures et absorbe le reste. Les lunettes de soleil et les appareils photo les utilisent.",
    "tileInfo.PolarizerNS": "Seule la lumière voyageant le long d'un axe peut passer, et seulement si elle vibre le long des rayures. La lumière le long de l’autre axe est bloquée.",
    "tileInfo.PolarizerWE": "Seule la lumière voyageant le long d'un axe peut passer, et seulement si elle vibre le long des rayures. La lumière le long de l’autre axe est bloquée.",
    "tileInfo.SugarSolution": "Les molécules de sucre sont tordues, elles tournent donc la polarisation de la lumière de 45°.",
    "tileInfo.DoubleSugarSolution": "Deux fois plus de sucre : tourne la polarisation de la lumière de 90°.",
    "tileInfo.FaradayRotator": "Tourne la polarisation de 45° avec un aimant. Contrairement au sucre, la rotation dépend de la direction dans laquelle va la lumière, ce qui rend possible les « diodes optiques » unidirectionnelles.",
    "tileInfo.Glass": "La lumière est plus lente dans le verre. Cette dalle le retient d'un quart de longueur d'onde, ce qui modifie les interférences.",
    "tileInfo.VacuumJar": "La lumière est un peu plus rapide dans le vide que dans l'air. Ce pot le fait avancer d'un quart de longueur d'onde.",
    "tileInfo.Absorber": "Absorbe la moitié de la lumière qui le traverse.",
    "tileInfo.CornerCube": "renvoie la lumière directement d'où elle est venue.",
    "tileInfo.Rock": "Absorbe la lumière. Chaque rocher a un nom !",
    "tileInfo.Mine": "S'éteint si un seul photon le touche. Gardez la chance en dessous de 1%.",
    "level.1": "Les premiers pas",
    "level.2": "Diviser pour régner !",
    "level.3": "Pas partout, mais partout",
    "level.4": "Introduction des interférences",
    "level.5": "Modification des interférences",
    "level.6": "Interférence de guidage",
    "level.7": "Briser les interférences avec un rocher",
    "level.8": "Votre propre Michelson-Morley",
    "level.9": "La phase compte",
    "level.10": "Équilibrer les amplitudes d'entrée",
    "level.11": "Atténuer le faisceau",
    "level.12": "Faire correspondre les intensités",
    "level.13": "Polarisation rotative avec du sucre",
    "level.14": "Faites que tout passe",
    "level.15": "Des pommes aux pommes",
    "level.16": "Trois polariseurs",
    "level.17": "Recyclage du sucre",
    "level.18": "Séparateur de faisceau polarisant",
    "level.19": "Tennis de table optique",
    "level.20": "La perpendiculaire est différente",
    "level.21": "Le parcours du combattant des interférences",
    "level.22": "Ça peut attendre",
    "level.23": "Sagnac–Michelson–Morley",
    "level.24": "Douce folie",
    "level.25": "Interfrénésie",
    "level.26": "Faraday et miroirs",
    "level.27": "Vous ne devriez pas regarder en arrière",
    "level.28": "twist Sagnac",
    "level.29": "Neuf séparateurs de faisceaux polarisants",
    "level.30": "Miroir sans tain",
    "level.31": "Doux Faraday",
    "level.32": "commutateurs en cascade",
    "level.33": "Polarisation interférente",
    "level.34": "Un peu, beaucoup",
    "hint.1": [
      "appuyez sur le laser, ou sur le photon de tir, pour envoyer un photon.",
      "faites glisser les miroirs de vos pièces sur le plateau, puis appuyez dessus pour les faire pivoter.",
      "Les pièces avec un cadre gris sont fixes.",
      "Le photon doit atteindre le détecteur."
    ],
    "hint.2": [
      "Donnez à chaque détecteur une chance d'attraper un photon.",
      "À chaque exécution, un seul détecteur clique, mais les pourcentages montrent toutes les chances."
    ],
    "hint.3": [
      "Parfois, les choses se compliquent.",
      "Mais vous pouvez vous permettre de perdre 12,5% des photons."
    ],
    "hint.4": [
      "Tirez pour voir ce qui se passe. Surprenant, n'est-ce pas ?",
      "Si vous ne savez pas quoi faire, copiez ce que vous avez vu."
    ],
    "hint.5": [
      "Les retours peuvent se dérouler dans les deux sens.",
      "Le verre modifie les interférences."
    ],
    "hint.6": [
      "L'interférence est subtile.",
      "utilisez-le à votre avantage."
    ],
    "hint.7": [
      "Chaque rocher a un nom.",
      "Un faisceau est toujours divisé."
    ],
    "hint.8": [
      "Il s'agit d'une expérience célèbre de 1887.",
      "Pas de pression !"
    ],
    "hint.9": [
      "Alors, tu peux le faire ?"
    ],
    "hint.10": [
      "Les interférences ne fonctionnent parfaitement que lorsque les deux faisceaux sont exactement aussi brillants."
    ],
    "hint.11": [
      "diminuez le faisceau pour que l'alarme reste silencieuse."
    ],
    "hint.12": [
      "La perte de quelques photons est un prix qui vaut la peine d'être payé."
    ],
    "hint.13": [
      "La lumière peut vibrer de haut en bas, d'un côté à l'autre ou selon un angle."
    ],
    "hint.14": [
      "Les polariseurs absorbent la lumière qui vibre dans l'autre sens."
    ],
    "hint.16": [
      "semble irréparable…",
      "…à moins que vous bloquiez un peu de lumière pour que le reste puisse passer."
    ],
    "hint.17": [
      "Réutiliser le sucre."
    ],
    "hint.18": [
      "La polarisation verticale rebondit…",
      "…et l'horizontale passe.",
      "Qu'en est-il de la polarisation diagonale ?"
    ],
    "hint.20": [
      "Les polarisations perpendiculaires n'interfèrent pas."
    ],
    "hint.21": [
      "C'est un niveau mini-boss !"
    ],
    "hint.23": [
      "Deux interféromètres pour le prix d'un !",
      "L'un d'eux est un interféromètre Sagnac : une boucle lumineuse fonctionne dans les deux sens."
    ],
    "hint.26": [
      "Les rotateurs de Faraday sont comme le sucre…",
      "…mais le virage dépend de la direction."
    ],
    "hint.27": [
      "C'est ce qu'on appelle une diode optique."
    ],
    "hint.32": [
      "Fractionner et joindre…"
    ],
    "hint.33": [
      "Addition et soustraction."
    ]
  },
  "es": {
    "title": "Circuito espejo",
    "subtitle": "guía fotones individuales con espejos, divisores de haz y azúcar.",
    "levelOf": "Nivel {n} de {total}",
    "levels": "Niveles",
    "previous": "Nivel anterior",
    "next": "Siguiente nivel",
    "fire": "Fotón de fuego",
    "firing": "Fotón en vuelo…",
    "reset": "Devolver piezas",
    "resetDone": "Piezas devueltas a la bandeja.",
    "tray": "Tus piezas",
    "trayEmpty": "Todas las piezas están en el tablero.",
    "route": "Fuego desde rojo. Utilice espejos para llegar al detector azul.",
    "trayHelp": "toca una pieza y luego un cuadrado. Toque para rotar o arrastre hacia atrás para eliminar.",
    "selected": "toca un cuadrado para colocar: {name}",
    "boardLabel": "Mesa óptica, cuadrados {columns} por {rows}",
    "cellEmpty": "Cuadrado vacío",
    "cellPiece": "{name}, {facing}",
    "cellFixed": "{name}, fijo, {facing}",
    "facing0": "mirando hacia la derecha",
    "facing1": "hacia arriba",
    "facing2": "mirando hacia la izquierda",
    "facing3": "boca abajo",
    "facingAny": "sin dirección",
    "tilt0": "horizontal",
    "tilt45": "inclinado como /",
    "tilt90": "vertical",
    "tilt135": "inclinado como \\",
    "fixedNote": "Se fijan las piezas con marco gris.",
    "goalAll": "Objetivo: llevar el fotón al detector cada vez.",
    "goalShare": "Objetivo: el fotón llega a un detector al menos el {p}% del tiempo.",
    "goalAlways": "Objetivo: el fotón llega cada vez a uno de los detectores.",
    "goalEvery": "Dale a cada detector ({n}) alguna posibilidad de capturar el fotón.",
    "goalQuiet": "Objetivo: mantener la alarma en silencio.",
    "goalAlarm": "No dejes que suene la alarma.",
    "hints": "Consejos",
    "won": "¡Lo lograste!",
    "wonDetail": "{p}% de probabilidad de llegar a un detector.",
    "failAlarm": "{p}% de probabilidad de activar la alarma. Nada más importa hasta que esté por debajo del 1%.",
    "failDetectors": "los detectores {n} nunca obtienen el fotón. ¡Dale una oportunidad a cada detector!",
    "failProbability": "Solo un {p}% de probabilidad de alcanzar un detector (el objetivo es {goal}%). ¡Sigue intentándolo!",
    "failNone": "Aún no hay posibilidad de que el fotón llegue a un detector.",
    "clickAt": "En esta ejecución, el fotón fue capturado por: {name}.",
    "clickNone": "En esta ejecución, el fotón abandonó la mesa.",
    "clickHelp": "en cada ejecución, se captura un fotón en un solo lugar. Los porcentajes muestran las posibilidades.",
    "solvedCount": "{n} de {total} resuelto",
    "solved": "Resuelto",
    "open": "Abrir",
    "current": "Actual",
    "howTo": "cómo funciona",
    "how1": "Un solo fotón es la partícula de luz más pequeña. En un divisor de haz no elige un lado: va en ambos sentidos a la vez, como una onda.",
    "how2": "Cuando los dos caminos se vuelven a encontrar, interfieren. Pueden sumarse o anularse, dependiendo de la longitud de cada camino y de lo que atravesó.",
    "how3": "Sólo cuando el fotón es atrapado termina en un solo lugar. Tu trabajo es preparar la mesa para que termine en los detectores.",
    "pieces": "Las piezas",
    "credit": "Basado en Quantum Game de Piotr Migdał, Patryk Hes y colaboradores (licencia MIT).",
    "source": "Fuente",
    "close": "Cerrar",
    "allSolved": "resolviste todos los niveles. ¡Buen trabajo!",
    "tile.Source": "Fuente de fotón único",
    "tile.Detector": "detector de fotones",
    "tile.DetectorFour": "detector omnidireccional",
    "tile.ThinMirror": "Espejo",
    "tile.ThinSplitter": "Divisor de haz",
    "tile.PolarizingSplitter": "Divisor de haz polarizador",
    "tile.Polarizer": "Polarizador",
    "tile.PolarizerNS": "Polarizador de un solo eje",
    "tile.PolarizerWE": "Polarizador de un solo eje",
    "tile.SugarSolution": "Solución de azúcar",
    "tile.DoubleSugarSolution": "Solución doble de azúcar",
    "tile.FaradayRotator": "rotador de Faraday",
    "tile.Glass": "Losa de vidrio",
    "tile.VacuumJar": "Jarra de vacío",
    "tile.Absorber": "Filtrar",
    "tile.CornerCube": "Cubo de esquina",
    "tile.Rock": "Roca",
    "tile.Mine": "alarma sensible a la luz",
    "tileInfo.Source": "envía un fotón a la vez. Tócalo, o Disparar fotón, para comenzar.",
    "tileInfo.Detector": "hace clic cuando un fotón entra por su ventana dorada. Tu objetivo es conseguir el fotón aquí.",
    "tileInfo.DetectorFour": "hace clic cuando entra un fotón desde cualquier lado.",
    "tileInfo.ThinMirror": "Refleja la luz de ambos lados. Gírelo para dirigir el haz.",
    "tileInfo.ThinSplitter": "Una fina lámina de vidrio que refleja la mitad de la luz y deja pasar la mitad. Un fotón toma ambos caminos a la vez.",
    "tileInfo.PolarizingSplitter": "Refleja la luz polarizada verticalmente y deja pasar la luz polarizada horizontalmente.",
    "tileInfo.Polarizer": "Deja pasar sólo la luz que vibra a lo largo de sus franjas y absorbe el resto. Las gafas de sol y las cámaras las utilizan.",
    "tileInfo.PolarizerNS": "Solo puede pasar la luz que viaja a lo largo de un eje, y solo si vibra a lo largo de las franjas. La luz a lo largo del otro eje está bloqueada.",
    "tileInfo.PolarizerWE": "Solo puede pasar la luz que viaja a lo largo de un eje, y solo si vibra a lo largo de las franjas. La luz a lo largo del otro eje está bloqueada.",
    "tileInfo.SugarSolution": "Las moléculas de azúcar están retorcidas, por lo que cambian la polarización de la luz 45°.",
    "tileInfo.DoubleSugarSolution": "El doble de azúcar: gira la polarización de la luz en 90°.",
    "tileInfo.FaradayRotator": "Gira la polarización 45° con un imán. A diferencia del azúcar, el giro depende de la dirección en la que se dirige la luz, lo que hace posibles los “diodos ópticos” unidireccionales.",
    "tileInfo.Glass": "La luz es más lenta en el vidrio. Esta losa lo retiene en un cuarto de longitud de onda, lo que cambia la interferencia.",
    "tileInfo.VacuumJar": "La luz es un poco más rápida en el vacío que en el aire. Este frasco lo hace avanzar un cuarto de longitud de onda.",
    "tileInfo.Absorber": "Absorbe la mitad de la luz que pasa.",
    "tileInfo.CornerCube": "envía la luz directamente por donde vino.",
    "tileInfo.Rock": "Absorbe la luz. ¡Cada roca tiene un nombre!",
    "tileInfo.Mine": "Se apaga si un solo fotón lo toca. Mantenga la probabilidad por debajo del 1%.",
    "level.1": "Los primeros pasos",
    "level.2": "¡Divide y vencerás!",
    "level.3": "No en todos, pero en todas partes",
    "level.4": "Introducir interferencia",
    "level.5": "Cambiar interferencia",
    "level.6": "Interferencia de guía",
    "level.7": "Romper la interferencia con una roca",
    "level.8": "Tu propio Michelson-Morley",
    "level.9": "La fase importa",
    "level.10": "Equilibra las amplitudes de entrada",
    "level.11": "Atenúa el haz",
    "level.12": "Combinar intensidades",
    "level.13": "Polarización giratoria con azúcar",
    "level.14": "Haz que todo pase",
    "level.15": "Manzanas con manzanas",
    "level.16": "Tres polarizadores",
    "level.17": "Reciclaje de azúcar",
    "level.18": "Divisor de haz polarizador",
    "level.19": "Tenis de mesa óptico",
    "level.20": "Perpendicular es diferente",
    "level.21": "La carrera de obstáculos de interferencia",
    "level.22": "Puede esperar",
    "level.23": "Sagnac–Michelson–Morley",
    "level.24": "Dulce locura",
    "level.25": "Interfrenesí",
    "level.26": "Faraday y espejos",
    "level.27": "No deberías mirar atrás",
    "level.28": "giro de Sagnac",
    "level.29": "Nueve divisores de haz polarizador",
    "level.30": "espejo unidireccional",
    "level.31": "Dulce Faraday",
    "level.32": "interruptores en cascada",
    "level.33": "Polarización perturbadora",
    "level.34": "Un poco mucho",
    "hint.1": [
      "toca el láser o el fotón de fuego para enviar un fotón.",
      "arrastra los espejos de tus piezas al tablero y luego tócalos para girarlos.",
      "Se fijan las piezas con marco gris.",
      "El fotón debe llegar al detector."
    ],
    "hint.2": [
      "Dale a cada detector alguna posibilidad de capturar un fotón.",
      "En cada ejecución, solo hace clic un detector, pero los porcentajes muestran todas las posibilidades."
    ],
    "hint.3": [
      "A veces las cosas se ponen complicadas.",
      "Pero puedes permitirte perder el 12,5% de los fotones."
    ],
    "hint.4": [
      "Dispara a ver qué pasa. Sorprendente, ¿no?",
      "Si no sabes qué hacer, copia lo que viste."
    ],
    "hint.5": [
      "Las remontadas pueden ocurrir de cualquier manera.",
      "Interferencia de cambios de vidrio."
    ],
    "hint.6": [
      "La interferencia es sutil.",
      "Úsalo a tu favor."
    ],
    "hint.7": [
      "Cada roca tiene un nombre.",
      "Un haz siempre se divide."
    ],
    "hint.8": [
      "Este es un experimento famoso de 1887.",
      "¡Sin presión!"
    ],
    "hint.9": [
      "Entonces, ¿puedes hacerlo?"
    ],
    "hint.10": [
      "La interferencia funciona perfectamente sólo cuando ambos haces son exactamente igual de brillantes."
    ],
    "hint.11": [
      "atenúa el haz para que la alarma permanezca silenciosa."
    ],
    "hint.12": [
      "Perder algunos fotones es un precio que vale la pena pagar."
    ],
    "hint.13": [
      "la luz puede vibrar hacia arriba y hacia abajo, de lado a lado o en ángulo."
    ],
    "hint.14": [
      "Los polarizadores absorben la luz que vibra en sentido contrario."
    ],
    "hint.16": [
      "Parece que no se puede arreglar...",
      "…a menos que bloquees algo de luz para que el resto pueda pasar."
    ],
    "hint.17": [
      "Reutilizar el azúcar."
    ],
    "hint.18": [
      "La polarización vertical rebota…",
      "…y pasa el horizontal.",
      "¿Qué pasa con la polarización diagonal?"
    ],
    "hint.20": [
      "Las polarizaciones perpendiculares no interfieren."
    ],
    "hint.21": [
      "¡Es un nivel de minijefe!"
    ],
    "hint.23": [
      "¡Dos interferómetros por el precio de uno!",
      "Uno de ellos es un interferómetro Sagnac: una luz de bucle funciona en ambos sentidos."
    ],
    "hint.26": [
      "Los rotadores de Faraday son como el azúcar…",
      "…pero el giro depende de la dirección."
    ],
    "hint.27": [
      "Esto se llama diodo óptico."
    ],
    "hint.32": [
      "Dividir y unir…"
    ],
    "hint.33": [
      "Sumar y restar."
    ]
  },
  "pt-BR": {
    "title": "Circuito Espelho",
    "subtitle": "Guia fótons únicos com espelhos, divisores de feixe e açúcar.",
    "levelOf": "Nível {n} de {total}",
    "levels": "Níveis",
    "previous": "Nível anterior",
    "next": "Próximo nível",
    "fire": "Fóton de fogo",
    "firing": "Fóton em voo…",
    "reset": "Devolver peças",
    "resetDone": "Peças devolvidas à bandeja.",
    "tray": "Suas peças",
    "trayEmpty": "Todas as peças estão no tabuleiro.",
    "route": "Fogo do vermelho. Use espelhos para alcançar o detector azul.",
    "trayHelp": "Toque em uma peça e depois em um quadrado. Toque para girar ou arraste de volta para remover.",
    "selected": "Toque em um quadrado para colocar: {name}",
    "boardLabel": "Mesa óptica, {columns} por {rows} quadrados",
    "cellEmpty": "Quadrado vazio",
    "cellPiece": "{name}, {facing}",
    "cellFixed": "{name}, fixo, {facing}",
    "facing0": "voltado para a direita",
    "facing1": "voltado para cima",
    "facing2": "voltado para a esquerda",
    "facing3": "voltado para baixo",
    "facingAny": "sem direção",
    "tilt0": "horizontal",
    "tilt45": "inclinado como /",
    "tilt90": "vertical",
    "tilt135": "inclinado como \\",
    "fixedNote": "As peças com moldura cinza são fixas.",
    "goalAll": "Objetivo: sempre levar o fóton ao detector.",
    "goalShare": "Objetivo: o fóton atinge um detector pelo menos {p}% do tempo.",
    "goalAlways": "Objetivo: o fóton atinge um dos detectores todas as vezes.",
    "goalEvery": "Dê a cada detector ({n}) alguma chance de capturar o fóton.",
    "goalQuiet": "Objetivo: manter o alarme silencioso.",
    "goalAlarm": "Não deixe o alarme tocar.",
    "hints": "Dicas",
    "won": "Você conseguiu!",
    "wonDetail": "{p}% de chance de alcançar um detector.",
    "failAlarm": "{p}% de chance de disparar o alarme. Nada mais importa até que esteja abaixo de 1%.",
    "failDetectors": "O(s) detector(es) {n} nunca captam o fóton. Dê uma chance a cada detector!",
    "failProbability": "Apenas {p}% de chance de alcançar um detector (a meta é {goal}%). Continue tentando!",
    "failNone": "Ainda não há chance do fóton atingir um detector.",
    "clickAt": "Nesta execução, o fóton foi capturado por: {name}.",
    "clickNone": "Nesta corrida, o fóton saiu da mesa.",
    "clickHelp": "A cada corrida, um fóton é capturado em apenas um lugar. As porcentagens mostram as chances.",
    "solvedCount": "{n} de {total} resolvido",
    "solved": "Resolvido",
    "open": "Abrir",
    "current": "Atual",
    "howTo": "Como funciona",
    "how1": "Um único fóton é o menor pedaço de luz. Em um divisor de feixe ele não escolhe um lado: ele vai para os dois lados ao mesmo tempo, como uma onda.",
    "how2": "Quando os dois caminhos se encontram novamente, eles interferem. Eles podem se somar ou se anular, dependendo da extensão de cada caminho e do que ele passou.",
    "how3": "Somente quando o fóton é capturado ele acaba em um só lugar. Seu trabalho é arrumar a mesa para que ela chegue aos detectores.",
    "pieces": "As peças",
    "credit": "Baseado no Quantum Game de Piotr Migdał, Patryk Hes e colaboradores (licença MIT).",
    "source": "Fonte",
    "close": "Fechar",
    "allSolved": "Você resolveu todos os níveis. Bom trabalho!",
    "tile.Source": "Fonte de fóton único",
    "tile.Detector": "Detector de fótons",
    "tile.DetectorFour": "Detector geral",
    "tile.ThinMirror": "Espelho",
    "tile.ThinSplitter": "Divisor de feixe",
    "tile.PolarizingSplitter": "Divisor de feixe polarizador",
    "tile.Polarizer": "Polarizador",
    "tile.PolarizerNS": "Polarizador de eixo único",
    "tile.PolarizerWE": "Polarizador de eixo único",
    "tile.SugarSolution": "Solução de açúcar",
    "tile.DoubleSugarSolution": "Solução dupla de açúcar",
    "tile.FaradayRotator": "Rotador Faraday",
    "tile.Glass": "Placa de vidro",
    "tile.VacuumJar": "Jarra de vácuo",
    "tile.Absorber": "Filtro",
    "tile.CornerCube": "Cubo de canto",
    "tile.Rock": "Rocha",
    "tile.Mine": "Alarme sensível à luz",
    "tileInfo.Source": "Envia um fóton por vez. Toque nele, ou Fire photon, para começar.",
    "tileInfo.Detector": "Clica quando um fóton entra pela janela dourada. Seu objetivo é trazer o fóton aqui.",
    "tileInfo.DetectorFour": "Clica quando um fóton chega de qualquer lado.",
    "tileInfo.ThinMirror": "Reflete a luz de ambos os lados. Gire-o para direcionar o feixe.",
    "tileInfo.ThinSplitter": "Uma fatia fina de vidro que reflete metade da luz e deixa passar metade. Um fóton segue os dois caminhos ao mesmo tempo.",
    "tileInfo.PolarizingSplitter": "Reflete a luz polarizada verticalmente e permite a passagem da luz polarizada horizontalmente.",
    "tileInfo.Polarizer": "Deixa passar apenas a luz que vibra ao longo de suas listras e absorve o resto. Óculos de sol e câmeras os utilizam.",
    "tileInfo.PolarizerNS": "Somente a luz viajando ao longo de um eixo pode passar, e somente se vibrar ao longo das listras. A luz ao longo do outro eixo é bloqueada.",
    "tileInfo.PolarizerWE": "Somente a luz viajando ao longo de um eixo pode passar, e somente se vibrar ao longo das listras. A luz ao longo do outro eixo é bloqueada.",
    "tileInfo.SugarSolution": "As moléculas de açúcar são torcidas, então mudam a polarização da luz em 45°.",
    "tileInfo.DoubleSugarSolution": "O dobro do açúcar: aumenta a polarização da luz em 90°.",
    "tileInfo.FaradayRotator": "Gira a polarização em 45° com um ímã. Ao contrário do açúcar, a rotação depende da direção que a luz vai, o que torna possíveis “diodos ópticos” unidirecionais.",
    "tileInfo.Glass": "A luz é mais lenta no vidro. Esta placa o retém em um quarto de comprimento de onda, o que altera a interferência.",
    "tileInfo.VacuumJar": "A luz é um pouco mais rápida no vácuo do que no ar. Este jarro avança um quarto de comprimento de onda.",
    "tileInfo.Absorber": "Absorve metade da luz que passa.",
    "tileInfo.CornerCube": "Envia a luz diretamente de onde veio.",
    "tileInfo.Rock": "Absorve luz. Cada pedra tem um nome!",
    "tileInfo.Mine": "Apaga se um único fóton o tocar. Mantenha a chance abaixo de 1%.",
    "level.1": "Os primeiros passos",
    "level.2": "Divida e conquiste!",
    "level.3": "Nem todos, mas em todos os lugares",
    "level.4": "Apresentando interferência",
    "level.5": "Alterando interferência",
    "level.6": "Interferência de orientação",
    "level.7": "Quebrando interferência com uma pedra",
    "level.8": "Seu próprio Michelson – Morley",
    "level.9": "A fase é importante",
    "level.10": "Equilibrar amplitudes de entrada",
    "level.11": "Atenua o feixe",
    "level.12": "Combine intensidades",
    "level.13": "Polarização giratória com açúcar",
    "level.14": "Faça tudo passar",
    "level.15": "Maçãs com maçãs",
    "level.16": "Três polarizadores",
    "level.17": "Reciclagem de açúcar",
    "level.18": "Divisor de feixe polarizador",
    "level.19": "tênis de mesa óptico",
    "level.20": "Perpendicular é diferente",
    "level.21": "A pista de obstáculos de interferência",
    "level.22": "Pode esperar",
    "level.23": "Sagnac–Michelson–Morley",
    "level.24": "Doce loucura",
    "level.25": "Interfrenzy",
    "level.26": "Faraday e espelhos",
    "level.27": "Você não deveria olhar para trás",
    "level.28": "torção Sagnac",
    "level.29": "Nove divisores de feixe polarizador",
    "level.30": "Espelho unidirecional",
    "level.31": "Doce Faraday",
    "level.32": "interruptores em cascata",
    "level.33": "Polarização interferente",
    "level.34": "Um pouco demais",
    "hint.1": [
      "Toque no laser, ou Fire photon, para enviar um fóton.",
      "Arraste os espelhos das suas peças para o tabuleiro e toque neles para girá-los.",
      "As peças com moldura cinza são fixas.",
      "O fóton deve atingir o detector."
    ],
    "hint.2": [
      "Dê a cada detector alguma chance de capturar um fóton.",
      "A cada execução, apenas um detector clica, mas as porcentagens mostram todas as chances."
    ],
    "hint.3": [
      "Às vezes as coisas ficam complicadas.",
      "Mas você pode perder 12,5% dos fótons."
    ],
    "hint.4": [
      "Dispare para ver o que acontece. Surpreendente, não é?",
      "Se você não sabe o que fazer, copie o que viu."
    ],
    "hint.5": [
      "As reviravoltas podem acontecer de qualquer maneira.",
      "O vidro altera a interferência."
    ],
    "hint.6": [
      "A interferência é sutil.",
      "Use-o a seu favor."
    ],
    "hint.7": [
      "Cada pedra tem um nome.",
      "Um feixe sempre é dividido."
    ],
    "hint.8": [
      "Este é um experimento famoso de 1887.",
      "Sem pressão!"
    ],
    "hint.9": [
      "Então, você consegue?"
    ],
    "hint.10": [
      "A interferência funciona perfeitamente somente quando ambos os feixes são exatamente iguais."
    ],
    "hint.11": [
      "Diminua o feixe para que o alarme permaneça silencioso."
    ],
    "hint.12": [
      "Perder alguns fótons é um preço que vale a pena pagar."
    ],
    "hint.13": [
      "A luz pode vibrar para cima e para baixo, de um lado para o outro ou em ângulo."
    ],
    "hint.14": [
      "Os polarizadores absorvem a luz que vibra na direção oposta."
    ],
    "hint.16": [
      "Parece impossível de corrigir…",
      "… a menos que você bloqueie alguma luz para que o resto possa passar."
    ],
    "hint.17": [
      "Reutilize o açúcar."
    ],
    "hint.18": [
      "A polarização vertical salta…",
      "…e horizontal passa.",
      "E quanto à polarização diagonal?"
    ],
    "hint.20": [
      "Polarizações perpendiculares não interferem."
    ],
    "hint.21": [
      "É um nível de mini-chefe!"
    ],
    "hint.23": [
      "Dois interferômetros pelo preço de um!",
      "Um deles é um interferômetro Sagnac: uma luz circular funciona nos dois sentidos."
    ],
    "hint.26": [
      "Rotadores Faraday são como açúcar…",
      "…mas a curva depende da direção."
    ],
    "hint.27": [
      "Isso é chamado de diodo óptico."
    ],
    "hint.32": [
      "Dividindo e unindo…"
    ],
    "hint.33": [
      "Adicionando e subtraindo."
    ]
  },
  "ru": {
    "title": "Зеркальная схема",
    "subtitle": "направляйте одиночные фотоны с помощью зеркал, светоделителей и сахара.",
    "levelOf": "уровень {n} из {total}",
    "levels": "Уровни",
    "previous": "предыдущий уровень",
    "next": "следующий уровень",
    "fire": "фотон огня",
    "firing": "Фотон в полете…",
    "reset": "вернуть фигуры",
    "resetDone": "кусочки возвращаются на лоток.",
    "tray": "ваши фигуры",
    "trayEmpty": "Все фигуры находятся на доске.",
    "route": "Огонь красным. Используйте зеркала, чтобы добраться до синего детектора.",
    "trayHelp": "коснитесь фигуры, затем квадрата. Нажмите, чтобы повернуть, или перетащите назад, чтобы удалить.",
    "selected": "коснитесь квадрата, чтобы разместить: {name}",
    "boardLabel": "Оптическая таблица, квадраты {columns} на {rows}",
    "cellEmpty": "пустой квадрат",
    "cellPiece": "{name}, {facing}",
    "cellFixed": "{name}, фиксированная, {facing}",
    "facing0": "лицом вправо",
    "facing1": "лицевой стороной вверх",
    "facing2": "лицом влево",
    "facing3": "лицевой стороной вниз",
    "facingAny": "нет направления",
    "tilt0": "горизонтальная",
    "tilt45": "наклонена как /",
    "tilt90": "вертикальная",
    "tilt135": "наклонена как \\",
    "fixedNote": "фигуры с серой рамкой зафиксированы.",
    "goalAll": "Цель: каждый раз доставлять фотон в детектор.",
    "goalShare": "Цель: фотон достигает детектора как минимум в {p}% случаев.",
    "goalAlways": "Цель: фотон каждый раз достигает одного из детекторов.",
    "goalEvery": "Дайте каждому детектору ({n}) некоторый шанс поймать фотон.",
    "goalQuiet": "Цель: заставить будильник молчать.",
    "goalAlarm": "Не позволяйте будильнику сработать.",
    "hints": "Подсказки",
    "won": "Ты сделал это!",
    "wonDetail": "{p}% шанс достичь детектора.",
    "failAlarm": "{p}% шанс включения будильника. Ничто другое не имеет значения, пока оно не станет ниже 1%.",
    "failDetectors": "детектор(ы) {n} никогда не получают фотон. Дайте каждому детектору шанс!",
    "failProbability": "вероятность достижения детектора составляет только {p}% (цель — {goal}%). Продолжайте пытаться!",
    "failNone": "шансов, что фотон достигнет детектора, пока нет.",
    "clickAt": "В этом запуске фотон был пойман: {name}.",
    "clickNone": "В этом забеге фотон покинул стол.",
    "clickHelp": "при каждом проходе один фотон ловится только в одном месте. Проценты показывают шансы.",
    "solvedCount": "{n} из {total} решено",
    "solved": "решено",
    "open": "Открыть",
    "current": "Текущий",
    "howTo": "Как это работает",
    "how1": "Один фотон — это мельчайшая частица света. У светоделителя он не выбирает сторону: идет сразу в обе стороны, как волна.",
    "how2": "Когда два пути снова встречаются, они пересекаются. Они могут суммироваться или сокращаться, в зависимости от длины каждого пути и того, через что он прошел.",
    "how3": "Только когда фотон пойман, он оказывается в одном месте. Ваша задача — настроить стол так, чтобы он оказался возле детекторов.",
    "pieces": "фигуры",
    "credit": "на основе Quantum Game Петра Мигдала, Патрика Геса и других участников (лицензия MIT).",
    "source": "Источник",
    "close": "Закрыть",
    "allSolved": "вы прошли каждый уровень. Хорошая работа!",
    "tile.Source": "источник одиночных фотонов",
    "tile.Detector": "детектор фотонов",
    "tile.DetectorFour": "детектор кругового обзора",
    "tile.ThinMirror": "Зеркало",
    "tile.ThinSplitter": "светоделитель",
    "tile.PolarizingSplitter": "поляризационный светоделитель",
    "tile.Polarizer": "поляризатор",
    "tile.PolarizerNS": "одноосный поляризатор",
    "tile.PolarizerWE": "одноосный поляризатор",
    "tile.SugarSolution": "сахарный раствор",
    "tile.DoubleSugarSolution": "раствор двойного сахара",
    "tile.FaradayRotator": "ротатор Фарадея",
    "tile.Glass": "Стеклянная плита",
    "tile.VacuumJar": "вакуумная банка",
    "tile.Absorber": "Фильтр",
    "tile.CornerCube": "Угловой куб",
    "tile.Rock": "Рок",
    "tile.Mine": "Светочувствительная сигнализация",
    "tileInfo.Source": "отправляет по одному фотону за раз. Нажмите на него или на «Огненный фотон», чтобы начать.",
    "tileInfo.Detector": "щелкает, когда фотон проходит через золотое окно. Ваша цель — доставить фотон сюда.",
    "tileInfo.DetectorFour": "щелкает, когда фотон приближается с любой стороны.",
    "tileInfo.ThinMirror": "отражает свет с обеих сторон. Поверните его, чтобы направить луч.",
    "tileInfo.ThinSplitter": "тонкий кусок стекла, который отражает половину света и пропускает половину. Один фотон проходит оба пути одновременно.",
    "tileInfo.PolarizingSplitter": "отражает вертикально поляризованный свет и пропускает горизонтально поляризованный свет.",
    "tileInfo.Polarizer": "пропускает только свет, который вибрирует вдоль ее полос, и поглощает остальной свет. Их используют солнцезащитные очки и фотоаппараты.",
    "tileInfo.PolarizerNS": "может проходить только свет, движущийся вдоль одной оси, и только если он вибрирует вдоль полос. Свет вдоль другой оси блокируется.",
    "tileInfo.PolarizerWE": "может проходить только свет, движущийся вдоль одной оси, и только если он вибрирует вдоль полос. Свет вдоль другой оси блокируется.",
    "tileInfo.SugarSolution": "Молекулы сахара скручены, поэтому они меняют поляризацию света на 45°.",
    "tileInfo.DoubleSugarSolution": "Двойной сахар: поворачивает поляризацию света на 90°.",
    "tileInfo.FaradayRotator": "поворачивает поляризацию на 45° с помощью магнита. В отличие от сахара, поворот зависит от того, в какую сторону идет свет, что делает возможными односторонние «оптические диоды».",
    "tileInfo.Glass": "Свет в стекле медленнее. Эта плита удерживает его на четверть длины волны, что меняет интерференцию.",
    "tileInfo.VacuumJar": "В вакууме свет немного быстрее, чем в воздухе. Эта банка перемещает его вперед на четверть длины волны.",
    "tileInfo.Absorber": "поглощает половину проходящего света.",
    "tileInfo.CornerCube": "отправляет свет обратно туда, куда он пришел.",
    "tileInfo.Rock": "поглощает свет. У каждого камня есть имя!",
    "tileInfo.Mine": "Гаснет, если ее касается одиночный фотон. Держите шанс ниже 1%.",
    "level.1": "Первые шаги",
    "level.2": "Разделяй и властвуй!",
    "level.3": "Не все, но везде",
    "level.4": "введение помех",
    "level.5": "Изменение помех",
    "level.6": "Направляющее вмешательство",
    "level.7": "Разрушение помех камнем",
    "level.8": "Ваш собственный Майкельсон-Морли",
    "level.9": "Фаза имеет значение",
    "level.10": "баланс входных амплитуд",
    "level.11": "ослабить луч",
    "level.12": "интенсивность матча",
    "level.13": "Вращающаяся поляризация с сахаром",
    "level.14": "Пусть все пройдет успешно",
    "level.15": "Яблоки к яблокам",
    "level.16": "три поляризатора",
    "level.17": "Переработка сахара",
    "level.18": "поляризационный светоделитель",
    "level.19": "оптический настольный теннис",
    "level.20": "Перпендикуляр другой",
    "level.21": "полоса препятствий с помехами",
    "level.22": "Это может подождать",
    "level.23": "Саньяк – Мишельсон – Морли",
    "level.24": "Сладкое безумие",
    "level.25": "Межбешенство",
    "level.26": "Фарадей и зеркала",
    "level.27": "Не стоит оглядываться назад",
    "level.28": "поворот Саньяка",
    "level.29": "девять поляризационных светоделителей",
    "level.30": "одностороннее зеркало",
    "level.31": "Милый Фарадей",
    "level.32": "каскадные переключатели",
    "level.33": "мешающая поляризация",
    "level.34": "слишком много",
    "hint.1": [
      "коснитесь лазера или фотона огня, чтобы отправить фотон.",
      "перетащите зеркала со своих фигур на доску, затем коснитесь их, чтобы повернуть.",
      "фигуры с серой рамкой зафиксированы.",
      "Фотон должен достичь детектора."
    ],
    "hint.2": [
      "Дайте каждому детектору шанс поймать фотон.",
      "При каждом запуске щелкает только один детектор, но проценты показывают все шансы."
    ],
    "hint.3": [
      "иногда все становится сложнее.",
      "Но вы можете позволить себе потерять 12,5% фотонов."
    ],
    "hint.4": [
      "огонь, чтобы посмотреть, что произойдет. Удивительно, не так ли?",
      "Если вы не знаете, что делать, скопируйте то, что увидели."
    ],
    "hint.5": [
      "Возвраты могут закончиться в любом случае.",
      "Стекло меняет помехи."
    ],
    "hint.6": [
      "Помехи незначительны.",
      "используйте это в своих интересах."
    ],
    "hint.7": [
      "У каждого камня есть имя.",
      "один луч всегда расщепляется."
    ],
    "hint.8": [
      "это знаменитый эксперимент 1887 года.",
      "Никакого давления!"
    ],
    "hint.9": [
      "Итак, ты сможешь это сделать?"
    ],
    "hint.10": [
      "Интерференция работает идеально только тогда, когда оба луча одинаково яркие."
    ],
    "hint.11": [
      "Уменьшите яркость луча, чтобы будильник оставался тихим."
    ],
    "hint.12": [
      "Потеря части фотонов — это цена, которую стоит заплатить."
    ],
    "hint.13": [
      "Свет может вибрировать вверх и вниз, из стороны в сторону или под углом."
    ],
    "hint.14": [
      "поляризаторы поглощают свет, который колеблется в другую сторону."
    ],
    "hint.16": [
      "Кажется, это невозможно исправить…",
      "…если только ты не заблокируешь часть света, чтобы остальные могли пройти."
    ],
    "hint.17": [
      "повторно использовать сахар."
    ],
    "hint.18": [
      "вертикальная поляризация отскакивает…",
      "…и проходит горизонталь.",
      "А как насчет диагональной поляризации?"
    ],
    "hint.20": [
      "Перпендикулярная поляризация не мешает."
    ],
    "hint.21": [
      "Это уровень мини-босса!"
    ],
    "hint.23": [
      "Два интерферометра по цене одного!",
      "Один из них — интерферометр Саньяка: световая петля работает в обе стороны."
    ],
    "hint.26": [
      "Вращатели Фарадея — как сахар…",
      "…но поворот зависит от направления."
    ],
    "hint.27": [
      "Это называется оптическим диодом."
    ],
    "hint.32": [
      "Разделение и объединение…"
    ],
    "hint.33": [
      "Сложение и вычитание."
    ]
  },
  "nl": {
    "title": "Spiegelcircuit",
    "subtitle": "Leid afzonderlijke fotonen met spiegels, straalsplitsers en suiker.",
    "levelOf": "Niveau {n} van {total}",
    "levels": "Niveaus",
    "previous": "Vorig niveau",
    "next": "Volgend niveau",
    "fire": "Vuurfoton",
    "firing": "Foton tijdens de vlucht…",
    "reset": "Stukken retourneren",
    "resetDone": "Stukken gaan terug naar de lade.",
    "tray": "Jouw stukken",
    "trayEmpty": "Alle stukken staan ​​op het bord.",
    "route": "Vuur vanuit rood. Gebruik spiegels om de blauwe detector te bereiken.",
    "trayHelp": "Tik op een stuk en vervolgens op een vierkant. Tik om te draaien of sleep terug om te verwijderen.",
    "selected": "Tik op een vierkant om te plaatsen: {name}",
    "boardLabel": "Optische tafel, {columns} bij {rows} vierkanten",
    "cellEmpty": "leeg vierkant",
    "cellPiece": "{name}, {facing}",
    "cellFixed": "{name}, vast, {facing}",
    "facing0": "naar rechts gericht",
    "facing1": "naar boven gericht",
    "facing2": "naar links gericht",
    "facing3": "naar beneden gericht",
    "facingAny": "geen richting",
    "tilt0": "horizontaal",
    "tilt45": "gekanteld als /",
    "tilt90": "verticaal",
    "tilt135": "gekanteld als \\",
    "fixedNote": "Onderdelen met een grijs kader staan ​​vast.",
    "goalAll": "Doel: zorg ervoor dat het foton elke keer bij de detector komt.",
    "goalShare": "Doel: het foton bereikt minimaal {p}% van de tijd een detector.",
    "goalAlways": "Doel: het foton bereikt elke keer een van de detectoren.",
    "goalEvery": "Geef elke detector ({n}) een kans om het foton te vangen.",
    "goalQuiet": "Doel: het alarm stil houden.",
    "goalAlarm": "Laat het alarm niet afgaan.",
    "hints": "Tips",
    "won": "Het is je gelukt!",
    "wonDetail": "{p}% kans om een ​​detector te bereiken.",
    "failAlarm": "{p}% kans dat het alarm afgaat. Niets anders doet er toe totdat dat lager is dan 1%.",
    "failDetectors": "{n} detector(en) vangen nooit het foton op. Geef elke detector een kans!",
    "failProbability": "Slechts {p}% kans om een ​​detector te bereiken (het doel is {goal}%). Blijf proberen!",
    "failNone": "Er is nog geen kans dat het foton een detector bereikt.",
    "clickAt": "Tijdens deze run werd het foton opgevangen door: {name}.",
    "clickNone": "Tijdens deze run verliet het foton de tafel.",
    "clickHelp": "Elke run wordt één foton op slechts één plek opgevangen. De percentages geven de kansen weer.",
    "solvedCount": "{n} van {total} opgelost",
    "solved": "opgelost",
    "open": "Openen",
    "current": "Actueel",
    "howTo": "hoe het werkt",
    "how1": "Een enkel foton is het kleinste beetje licht. Bij een bundelsplitser kiest hij geen kant: hij gaat in één keer beide kanten op, als een golf.",
    "how2": "Wanneer de twee paden elkaar weer ontmoeten, interfereren ze. Ze kunnen optellen of opheffen, afhankelijk van hoe lang elk pad is en wat het heeft doorgemaakt.",
    "how3": "Pas als het foton wordt opgevangen, komt het op één plek terecht. Jouw taak is om de tafel zo op te stellen dat deze bij de detectoren terechtkomt.",
    "pieces": "De stukken",
    "credit": "Gebaseerd op Quantum Game van Piotr Migdał, Patryk Hes en medewerkers (MIT-licentie).",
    "source": "Bron",
    "close": "Sluiten",
    "allSolved": "Je hebt elk niveau opgelost. Mooi werk!",
    "tile.Source": "Bron met één foton",
    "tile.Detector": "fotonendetector",
    "tile.DetectorFour": "Rondomdetector",
    "tile.ThinMirror": "Spiegel",
    "tile.ThinSplitter": "straalsplitser",
    "tile.PolarizingSplitter": "Polariserende straalsplitser",
    "tile.Polarizer": "Polarisator",
    "tile.PolarizerNS": "Polarisator met één as",
    "tile.PolarizerWE": "Polarisator met één as",
    "tile.SugarSolution": "Suikeroplossing",
    "tile.DoubleSugarSolution": "Dubbele suikeroplossing",
    "tile.FaradayRotator": "Faraday-rotator",
    "tile.Glass": "Glasplaat",
    "tile.VacuumJar": "Vacuümpot",
    "tile.Absorber": "Filteren",
    "tile.CornerCube": "Hoekkubus",
    "tile.Rock": "Rots",
    "tile.Mine": "Lichtgevoelig alarm",
    "tileInfo.Source": "Zendt één foton tegelijk uit. Tik erop, of Vuur foton, om te beginnen.",
    "tileInfo.Detector": "Klikt wanneer een foton door zijn gouden venster binnenkomt. Je doel is om het foton hier te krijgen.",
    "tileInfo.DetectorFour": "Klikt wanneer een foton van welke kant dan ook binnenkomt.",
    "tileInfo.ThinMirror": "Reflecteert licht van beide kanten. Draai eraan om de straal te sturen.",
    "tileInfo.ThinSplitter": "Een dun schijfje glas dat de helft van het licht reflecteert en de helft doorlaat. Eén foton volgt beide paden tegelijk.",
    "tileInfo.PolarizingSplitter": "Reflecteert verticaal gepolariseerd licht en laat horizontaal gepolariseerd licht door.",
    "tileInfo.Polarizer": "Laat alleen licht door dat langs de strepen trilt en absorbeert de rest. Zonnebrillen en camera's maken er gebruik van.",
    "tileInfo.PolarizerNS": "Alleen licht dat langs één as beweegt, kan passeren, en alleen als het langs de strepen trilt. Licht langs de andere as wordt geblokkeerd.",
    "tileInfo.PolarizerWE": "Alleen licht dat langs één as beweegt, kan passeren, en alleen als het langs de strepen trilt. Licht langs de andere as wordt geblokkeerd.",
    "tileInfo.SugarSolution": "Suikermoleculen zijn gedraaid, zodat ze de polarisatie van het licht 45° draaien.",
    "tileInfo.DoubleSugarSolution": "Twee keer zoveel suiker: draait de polarisatie van het licht 90°.",
    "tileInfo.FaradayRotator": "Draait de polarisatie 45° met een magneet. In tegenstelling tot suiker hangt de draai af van de richting waarin het licht gaat, waardoor eenrichtings “optische diodes” mogelijk zijn.",
    "tileInfo.Glass": "Licht is langzamer in glas. Deze plaat houdt het een kwart golflengte tegen, waardoor de interferentie verandert.",
    "tileInfo.VacuumJar": "Licht is iets sneller in een vacuüm dan in lucht. Deze pot beweegt hem een ​​kwart golflengte vooruit.",
    "tileInfo.Absorber": "absorbeert de helft van het licht dat erdoorheen gaat.",
    "tileInfo.CornerCube": "Stuurt het licht rechtstreeks terug zoals het kwam.",
    "tileInfo.Rock": "absorbeert licht. Elke steen heeft een naam!",
    "tileInfo.Mine": "Gaat uit als een enkel foton deze aanraakt. Houd de kans onder de 1%.",
    "level.1": "De eerste stappen",
    "level.2": "Verdeel en heers!",
    "level.3": "Niet allemaal, maar overal",
    "level.4": "Introductie van interferentie",
    "level.5": "Interferentie wijzigen",
    "level.6": "Begeleidende interferentie",
    "level.7": "interferentie met een steen verbreken",
    "level.8": "Je eigen Michelson–Morley",
    "level.9": "Fase is belangrijk",
    "level.10": "Ingangsamplitudes balanceren",
    "level.11": "Verzwak de straal",
    "level.12": "Match-intensiteiten",
    "level.13": "Roterende polarisatie met suiker",
    "level.14": "laat alles voorbijgaan",
    "level.15": "Appels voor appels",
    "level.16": "Drie polarisatoren",
    "level.17": "Suikerrecycling",
    "level.18": "Polariserende straalsplitser",
    "level.19": "Optisch tafeltennis",
    "level.20": "Loodrecht is anders",
    "level.21": "De hindernisbaan",
    "level.22": "Het kan wachten",
    "level.23": "Sagnac – Michelson – Morley",
    "level.24": "Zoete waanzin",
    "level.25": "Interfrenzy",
    "level.26": "Faraday en spiegels",
    "level.27": "Je moet niet achterom kijken",
    "level.28": "Sagnac-draai",
    "level.29": "Negen polariserende bundelsplitsers",
    "level.30": "Eenrichtingsspiegel",
    "level.31": "lieve Faraday",
    "level.32": "Cascadeschakelaars",
    "level.33": "Interfererende polarisatie",
    "level.34": "Een beetje veel",
    "hint.1": [
      "Tik op de laser of het vuurfoton om een ​​foton te verzenden.",
      "Sleep de spiegels van je stukken naar het bord en tik erop om ze te draaien.",
      "Onderdelen met een grijs kader staan ​​vast.",
      "Het foton moet de detector bereiken."
    ],
    "hint.2": [
      "Geef elke detector een kans om een ​​foton te vangen.",
      "Bij elke run klikt er slechts één detector, maar de percentages laten elke kans zien."
    ],
    "hint.3": [
      "Soms worden dingen lastig.",
      "Maar je kunt het je veroorloven om 12,5% van de fotonen te verliezen."
    ],
    "hint.4": [
      "Vuur om te zien wat er gebeurt. Verrassend, nietwaar?",
      "Als u niet weet wat u moet doen, kopieer dan wat u zag."
    ],
    "hint.5": [
      "Comebacks kunnen beide kanten op gaan.",
      "Glas verandert interferentie."
    ],
    "hint.6": [
      "Interferentie is subtiel.",
      "gebruik het in uw voordeel."
    ],
    "hint.7": [
      "Elke steen heeft een naam.",
      "Eén straal wordt altijd gesplitst."
    ],
    "hint.8": [
      "Dit is een beroemd experiment uit 1887.",
      "Geen druk!"
    ],
    "hint.9": [
      "Dus, kun je het doen?"
    ],
    "hint.10": [
      "Interferentie werkt alleen perfect als beide bundels precies even helder zijn."
    ],
    "hint.11": [
      "Dim de straal zodat het alarm stil blijft."
    ],
    "hint.12": [
      "Het verliezen van enkele fotonen is een prijs die de moeite waard is."
    ],
    "hint.13": [
      "Licht kan op en neer trillen, van links naar rechts of onder een hoek."
    ],
    "hint.14": [
      "Polarisatoren absorberen licht dat de andere kant op trilt."
    ],
    "hint.16": [
      "Lijkt niet te repareren...",
      "…tenzij je wat licht blokkeert zodat de rest kan passeren."
    ],
    "hint.17": [
      "Hergebruik de suiker."
    ],
    "hint.18": [
      "Verticale polarisatie stuitert…",
      "…en horizontaal gaat door.",
      "Hoe zit het met diagonale polarisatie?"
    ],
    "hint.20": [
      "Loodrechte polarisaties interfereren niet."
    ],
    "hint.21": [
      "Het is een mini-baasniveau!"
    ],
    "hint.23": [
      "Twee interferometers voor de prijs van één!",
      "Een daarvan is een Sagnac-interferometer: een luslampje werkt in beide richtingen."
    ],
    "hint.26": [
      "Faraday-rotators zijn als suiker...",
      "…maar de draai hangt af van de richting."
    ],
    "hint.27": [
      "Dit wordt een optische diode genoemd."
    ],
    "hint.32": [
      "Splitsen en samenvoegen…"
    ],
    "hint.33": [
      "optellen en aftrekken."
    ]
  },
  "ar": {
    "title": "دائرة المرآة",
    "subtitle": "قم بتوجيه الفوتونات المفردة باستخدام المرايا ومقسمات الأشعة والسكر.",
    "levelOf": "المستوى {n} من {total}",
    "levels": "المستويات",
    "previous": "المستوى السابق",
    "next": "المستوى التالي",
    "fire": "فوتون النار",
    "firing": "الفوتون أثناء الطيران…",
    "reset": "إرجاع القطع",
    "resetDone": "تم إرجاع القطع إلى الدرج.",
    "tray": "قطعك",
    "trayEmpty": "جميع القطع موجودة على اللوحة.",
    "route": "النار من اللون الأحمر. استخدم المرايا للوصول إلى الكاشف الأزرق.",
    "trayHelp": "اضغط على قطعة، ثم على مربع. انقر للتدوير أو اسحب للخلف للإزالة.",
    "selected": "اضغط على المربع لوضعه: {name}",
    "boardLabel": "جدول بصري، {columns} بواسطة {rows} مربعات",
    "cellEmpty": "مربع فارغ",
    "cellPiece": "{name}، {facing}",
    "cellFixed": "{name}، ثابت، {facing}",
    "facing0": "يواجه اليمين",
    "facing1": "متجه للأعلى",
    "facing2": "باتجاه اليسار",
    "facing3": "متجه للأسفل",
    "facingAny": "لا يوجد اتجاه",
    "tilt0": "أفقي",
    "tilt45": "مائل مثل /",
    "tilt90": "عمودي",
    "tilt135": "مائل مثل \\",
    "fixedNote": "القطع ذات الإطار الرمادي ثابتة.",
    "goalAll": "الهدف: إيصال الفوتون إلى الكاشف في كل مرة.",
    "goalShare": "الهدف: يصل الفوتون إلى الكاشف على الأقل {p}% من الوقت.",
    "goalAlways": "الهدف: يصل الفوتون إلى أحد الكاشفات في كل مرة.",
    "goalEvery": "امنح كل كاشف ({n}) بعض الفرصة لالتقاط الفوتون.",
    "goalQuiet": "الهدف: إبقاء المنبه هادئًا.",
    "goalAlarm": "لا تدع المنبه ينطلق.",
    "hints": "تلميحات",
    "won": "لقد فعلتها!",
    "wonDetail": "{p}% فرصة الوصول للكاشف.",
    "failAlarm": "{p}% فرصة لإيقاف المنبه. لا شيء آخر يهم حتى يكون أقل من 1٪.",
    "failDetectors": "الكاشف {n} لا يحصل على الفوتون أبدًا. امنح كل كاشف فرصة!",
    "failProbability": "فرصة {p}% فقط للوصول إلى الكاشف (الهدف هو {goal}%). استمر في المحاولة!",
    "failNone": "لا توجد فرصة لوصول الفوتون إلى الكاشف بعد.",
    "clickAt": "في هذا التشغيل، تم التقاط الفوتون بواسطة: {name}.",
    "clickNone": "هذا الجري، غادر الفوتون الطاولة.",
    "clickHelp": "في كل جولة، يتم التقاط فوتون واحد في مكان واحد فقط. النسب المئوية تظهر الفرص.",
    "solvedCount": "{n} من {total} تم حله",
    "solved": "محلول",
    "open": "مفتوح",
    "current": "الحالي",
    "howTo": "كيف يعمل",
    "how1": "الفوتون الواحد هو أصغر جزء من الضوء. عند مقسم الأشعة، لا يختار جانبًا: بل يتحرك في كلا الاتجاهين في وقت واحد، كموجة.",
    "how2": "عندما يلتقي المساران مرة أخرى فإنهما يتداخلان. يمكنهم إضافة ما يصل أو إلغاؤه، اعتمادًا على طول كل مسار وما مر به.",
    "how3": "فقط عندما يتم التقاط الفوتون، ينتهي به الأمر في مكان واحد. مهمتك هي إعداد الطاولة بحيث ينتهي بها الأمر عند أجهزة الكشف.",
    "pieces": "القطع",
    "credit": "مستوحى من لعبة Quantum Game من تأليف Piotr Migdał وPatryk Hes والمساهمين (ترخيص معهد ماساتشوستس للتكنولوجيا).",
    "source": "المصدر",
    "close": "إغلاق",
    "allSolved": "لقد قمت بحل كل مستوى. عمل جميل!",
    "tile.Source": "مصدر أحادي الفوتون",
    "tile.Detector": "كاشف الفوتون",
    "tile.DetectorFour": "كاشف شامل",
    "tile.ThinMirror": "مرآة",
    "tile.ThinSplitter": "مقسم الشعاع",
    "tile.PolarizingSplitter": "مقسم شعاع الاستقطاب",
    "tile.Polarizer": "المستقطب",
    "tile.PolarizerNS": "مستقطب أحادي المحور",
    "tile.PolarizerWE": "مستقطب أحادي المحور",
    "tile.SugarSolution": "محلول السكر",
    "tile.DoubleSugarSolution": "محلول السكر المضاعف",
    "tile.FaradayRotator": "دوار فاراداي",
    "tile.Glass": "لوح زجاجي",
    "tile.VacuumJar": "جرة فراغ",
    "tile.Absorber": "تصفية",
    "tile.CornerCube": "مكعب الزاوية",
    "tile.Rock": "صخرة",
    "tile.Mine": "إنذار حساس للضوء",
    "tileInfo.Source": "يرسل فوتونًا واحدًا في كل مرة. اضغط عليه، أو أطلق الفوتون، للبدء.",
    "tileInfo.Detector": "ينقر عند دخول الفوتون عبر نافذته الذهبية. هدفك هو الحصول على الفوتون هنا.",
    "tileInfo.DetectorFour": "ينقر عندما يأتي الفوتون من أي جانب.",
    "tileInfo.ThinMirror": "يعكس الضوء من كلا الجانبين. تحويله لتوجيه الشعاع.",
    "tileInfo.ThinSplitter": "شريحة رقيقة من الزجاج تعكس نصف الضوء وتسمح بمرور النصف الآخر. ويأخذ فوتون واحد كلا المسارين في وقت واحد.",
    "tileInfo.PolarizingSplitter": "يعكس الضوء المستقطب عموديًا ويسمح بمرور الضوء المستقطب أفقيًا.",
    "tileInfo.Polarizer": "يسمح بمرور الضوء فقط الذي يهتز على طول خطوطه ويمتص الباقي. تستخدمها النظارات الشمسية والكاميرات.",
    "tileInfo.PolarizerNS": "لا يمكن أن يمر إلا الضوء المسافر على طول محور واحد، وفقط إذا اهتز على طول الخطوط. يتم حظر الضوء على طول المحور الآخر.",
    "tileInfo.PolarizerWE": "لا يمكن أن يمر إلا الضوء المسافر على طول محور واحد، وفقط إذا اهتز على طول الخطوط. يتم حظر الضوء على طول المحور الآخر.",
    "tileInfo.SugarSolution": "جزيئات السكر ملتوية، فتغير استقطاب الضوء بمقدار 45 درجة.",
    "tileInfo.DoubleSugarSolution": "ضعف السكر: يحول استقطاب الضوء بمقدار 90 درجة.",
    "tileInfo.FaradayRotator": "يحول الاستقطاب بمقدار 45 درجة بمغناطيس. على عكس السكر، يعتمد الدوران على الاتجاه الذي يذهب إليه الضوء، مما يجعل \"الثنائيات الضوئية\" أحادية الاتجاه ممكنة.",
    "tileInfo.Glass": "الضوء أبطأ في الزجاج. هذا اللوح يعيقه بمقدار ربع الطول الموجي، مما يغير التداخل.",
    "tileInfo.VacuumJar": "الضوء أسرع قليلاً في الفراغ منه في الهواء. تحركها هذه الجرة للأمام بمقدار ربع طول موجي.",
    "tileInfo.Absorber": "يمتص نصف الضوء الذي يمر من خلاله.",
    "tileInfo.CornerCube": "يرسل الضوء مباشرة إلى الخلف بالطريقة التي جاء بها.",
    "tileInfo.Rock": "يمتص الضوء. كل صخرة لها اسم!",
    "tileInfo.Mine": "ينطفئ إذا لمسه فوتون واحد. احتفظ بالفرصة أقل من 1%.",
    "level.1": "الخطوات الأولى",
    "level.2": "فرق تسد!",
    "level.3": "ليس الكل، ولكن في كل مكان",
    "level.4": "إدخال التداخل",
    "level.5": "تغيير التداخل",
    "level.6": "توجيه التداخل",
    "level.7": "تداخل الكسر مع صخرة",
    "level.8": "ميشيلسون-مورلي الخاص بك",
    "level.9": "المرحلة مهمة",
    "level.10": "موازنة سعة الإدخال",
    "level.11": "تخفيف الشعاع",
    "level.12": "تطابق الشدة",
    "level.13": "الاستقطاب الدوار مع السكر",
    "level.14": "اجعل كل شيء يمر",
    "level.15": "تفاح إلى تفاح",
    "level.16": "ثلاثة مستقطبات",
    "level.17": "إعادة تدوير السكر",
    "level.18": "مقسم شعاع الاستقطاب",
    "level.19": "تنس الطاولة البصري",
    "level.20": "العمودي مختلف",
    "level.21": "مسار عقبة التداخل",
    "level.22": "يمكنه الانتظار",
    "level.23": "سانياك-ميشيلسون-مورلي",
    "level.24": "الجنون الحلو",
    "level.25": "الهياج المتداخل",
    "level.26": "فاراداي والمرايا",
    "level.27": "لا يجب أن تنظر إلى الوراء",
    "level.28": "تطور سانياك",
    "level.29": "تسعة مقسمات شعاع مستقطبة",
    "level.30": "مرآة ذات اتجاه واحد",
    "level.31": "فاراداي الحلو",
    "level.32": "مفاتيح متتالية",
    "level.33": "الاستقطاب المتداخل",
    "level.34": "قليل من الكثير",
    "hint.1": [
      "اضغط على الليزر أو الفوتون الناري لإرسال فوتون.",
      "اسحب المرايا من قطعك إلى اللوحة، ثم اضغط عليها لقلبها.",
      "القطع ذات الإطار الرمادي ثابتة.",
      "يجب أن يصل الفوتون إلى الكاشف."
    ],
    "hint.2": [
      "امنح كل كاشف بعض الفرصة لالتقاط الفوتون.",
      "في كل تشغيل، ينقر كاشف واحد فقط، ولكن النسب المئوية تظهر كل فرصة."
    ],
    "hint.3": [
      "أحيانًا تصبح الأمور صعبة.",
      "لكن يمكنك تحمل خسارة 12.5% ​​من الفوتونات."
    ],
    "hint.4": [
      "أطلق النار لترى ما سيحدث. من المستغرب، أليس كذلك؟",
      "إذا كنت لا تعرف ماذا تفعل، انسخ ما رأيته."
    ],
    "hint.5": [
      "يمكن أن تنتهي عمليات العودة في كلتا الحالتين.",
      "الزجاج يغير التداخل."
    ],
    "hint.6": [
      "التداخل خفي.",
      "استخدمه لصالحك."
    ],
    "hint.7": [
      "كل صخرة لها اسم.",
      "يتم دائمًا تقسيم شعاع واحد."
    ],
    "hint.8": [
      "هذه تجربة مشهورة من عام 1887.",
      "لا يوجد ضغط!"
    ],
    "hint.9": [
      "إذًا، هل يمكنك فعل ذلك؟"
    ],
    "hint.10": [
      "يعمل التداخل بشكل مثالي فقط عندما يكون كلا الشعاعين ساطعين تمامًا."
    ],
    "hint.11": [
      "خافت الشعاع حتى يظل المنبه هادئًا."
    ],
    "hint.12": [
      "فقدان بعض الفوتونات هو ثمن يستحق الدفع."
    ],
    "hint.13": [
      "يمكن أن يهتز الضوء لأعلى ولأسفل، أو من جانب إلى آخر، أو بزاوية."
    ],
    "hint.14": [
      "تمتص المستقطبات الضوء الذي يهتز في الاتجاه الآخر."
    ],
    "hint.16": [
      "يبدو غير قابل للإصلاح…",
      "…إلا إذا قمت بحجب بعض الضوء حتى يتمكن الباقي من المرور."
    ],
    "hint.17": [
      "إعادة استخدام السكر."
    ],
    "hint.18": [
      "يرتد الاستقطاب العمودي…",
      "...ويمر أفقيًا.",
      "ماذا عن الاستقطاب القطري؟"
    ],
    "hint.20": [
      "الاستقطابات المتعامدة لا تتداخل."
    ],
    "hint.21": [
      "إنه مستوى الزعيم الصغير!"
    ],
    "hint.23": [
      "مقياسان للتداخل بسعر واحد!",
      "أحدها هو مقياس تداخل Sagnac: ضوء حلقي يعمل في كلا الاتجاهين."
    ],
    "hint.26": [
      "دوارات فاراداي مثل السكر…",
      "…لكن الانعطاف يعتمد على الاتجاه."
    ],
    "hint.27": [
      "يسمى هذا بالصمام الثنائي البصري."
    ],
    "hint.32": [
      "التقسيم والانضمام…"
    ],
    "hint.33": [
      "الجمع والطرح."
    ]
  }
};
