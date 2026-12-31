/**
 * Pocket Pinball table data.
 *
 * Every table is a plain object: layout, scoring, missions, palette and music.
 * `table.js` turns the layout into collision geometry; the game and renderer
 * never contain table-specific branches. Adding a table means adding an object
 * here (and, if desired, a decoration painter in render.js).
 *
 * Extra playfield hardware (all optional, none of it changes a mission goal):
 *   minis   small pop bumpers; score `scores.mini`, not counted as the A/B/C bumpers
 *   posts   rubber posts; a lively, scoreless bounce
 *   stars   rollover stars; light all of them for `scores.starsComplete`
 *   art     painted ribbons, dotted rings, insert lights and veins (see art.js)
 *   chain   shots (see shots.js) the shot chain may light; omit for no chain
 *   saucers[].multiballEvery   every Nth capture starts multiball
 *
 * Mission types understood by the game:
 *   bumpers   hit N distinct bumpers
 *   orbits    complete both loops
 *   targets   hit N scoring targets inside the optional time limit
 *   lanes     roll over every top lane
 *   drops     clear the drop bank N times
 *   standups  hit N distinct stand-up targets
 *   multiplier reach N x
 *   multiball start multiball
 *   jackpot   score a jackpot
 *   saucer    capture the ball in a saucer N times
 */

export const TABLE_ORDER = ['neon-arcade', 'deep-space', 'cyber-city', 'ancient-temple'];

const BASE_SCORES = {
  bumper: 100,
  sling: 75,
  target: 250,
  drop: 250,
  lane: 150,
  spinner: 50,
  orbit: 500,
  skill: 2000,
  mission: 5000,
  jackpot: 10000,
  saucer: 1000,
  core: 500,
  inlane: 100,
  bankClear: 1500,
  lanesComplete: 2500,
  lanesMultiball: 1500,
  multiballExtend: 2500,
  maxMultiplier: 2500,
  extraBallPoints: 5000,
  survivalPerSecond: 25,
  allMissions: 10000,
  combo: 25,
  bonusBumper: 20,
  bonusSling: 8,
  bonusTarget: 30,
  bonusDrop: 40,
  bonusLane: 15,
  bonusSpinner: 4,
  bonusOrbit: 80,
  bonusSaucer: 150,
  bonusCore: 20,
  mini: 60,
  chain: 500,
  star: 120,
  starsComplete: 2500,
  bonusMini: 10,
  bonusStar: 15,
};

export const TABLES = {
  'neon-arcade': {
    id: 'neon-arcade',
    order: 0,
    name: { en: 'Neon Arcade', ko: '네온 아케이드' },
    tagline: {
      en: 'Sunburst ramps, chrome bumpers and a kicker hidden in the sun.',
      ko: '선버스트 램프와 크롬 범퍼, 태양 속에 숨은 키커.',
    },
    skill: {
      en: 'Beginner-friendly. Chase the flashing shot, then feed the sunset kicker four times for multiball.',
      ko: '초보자에게 좋아요. 번쩍이는 샷을 쫓고, 선셋 키커에 네 번 넣어 멀티볼을 터뜨리세요.',
    },
    theme: {
      bg: '#05030f',
      bg2: '#100a29',
      bed: '#08081c',
      bed2: '#0c0a24',
      primary: '#00eaff',
      secondary: '#ff2bd6',
      accent: '#ffd84a',
      ink: '#f2f8ff',
      rail: '#2bf4ff',
      rail2: '#ff4fdc',
      bumperA: '#ff2bd6',
      bumperB: '#00eaff',
      bumperC: '#ffd84a',
      target: '#7df9ff',
      drop: '#ff5ce1',
      sling: '#ff3dde',
      post: '#9d8cff',
      drain: '#ff2bd6',
      sun: '#ff5b9d',
      ball: '#eafcff',
    },
    decor: 'print',
    audio: { root: 55, scale: [0, 3, 5, 7, 10], tempo: 112, wave: 'triangle' },
    scores: { ...BASE_SCORES },
    bumpers: [
      { id: 'neon-a', x: 154, y: 286, r: 20, label: 'A' },
      { id: 'neon-b', x: 246, y: 286, r: 20, label: 'B' },
      { id: 'neon-c', x: 200, y: 354, r: 20, label: 'C' },
    ],
    standups: [
      { id: 'neon-p', x: 126, y: 448, r: 10, label: 'P', group: 'pin' },
      { id: 'neon-i', x: 200, y: 456, r: 10, label: 'I', group: 'pin' },
      { id: 'neon-n', x: 274, y: 448, r: 10, label: 'N', group: 'pin' },
    ],
    dropBanks: [
      {
        id: 'neon-bank',
        name: { en: 'Drop Zone', ko: '드롭 존' },
        targets: [
          { id: 'neon-d1', x: 298, y: 320, label: '1' },
          { id: 'neon-d2', x: 298, y: 358, label: '2' },
          { id: 'neon-d3', x: 298, y: 396, label: '3' },
        ],
      },
    ],
    spinner: { id: 'neon-spinner', x: 56, y: 458, w: 38, h: 16, label: 'SPIN' },
    minis: [
      { id: 'neon-m1', x: 104, y: 216, r: 11 },
      { id: 'neon-m2', x: 200, y: 194, r: 11 },
      { id: 'neon-m3', x: 296, y: 216, r: 11 },
    ],
    posts: [
      { id: 'neon-p1', x: 152, y: 206, r: 6 },
      { id: 'neon-p2', x: 248, y: 206, r: 6 },
    ],
    stars: [
      { id: 'neon-s1', x: 31, y: 404, r: 12 },
      { id: 'neon-s2', x: 31, y: 318, r: 12 },
      { id: 'neon-s3', x: 325, y: 318, r: 12 },
      { id: 'neon-s4', x: 325, y: 404, r: 12 },
    ],
    art: {
      // Printed look: flat spot colours and heavy outlines, like a screen-printed
      // playfield, instead of glow on black.
      style: 'print',
      ring: { x: 200, y: 246, r: 104, count: 34, colors: ['secondary', 'primary', 'accent'] },
      confetti: { seed: 5, count: 52, colors: ['primary', 'secondary', 'accent'] },
      inserts: [
        { x: 66, y: 194, shape: 'diamond', size: 5, color: 'primary' },
        { x: 66, y: 218, shape: 'diamond', size: 5, color: 'secondary' },
        { x: 66, y: 242, shape: 'diamond', size: 5, color: 'accent' },
        { x: 334, y: 194, shape: 'diamond', size: 5, color: 'accent' },
        { x: 334, y: 218, shape: 'diamond', size: 5, color: 'secondary' },
        { x: 334, y: 242, shape: 'diamond', size: 5, color: 'primary' },
        { x: 168, y: 476, shape: 'arrow', size: 7, color: 'secondary', angle: -0.3 },
        { x: 232, y: 476, shape: 'arrow', size: 7, color: 'primary', angle: 0.3 },
        { x: 200, y: 520, shape: 'tri', size: 6, color: 'accent', angle: Math.PI },
      ],
    },
    // The sun is a kicker: it swallows the ball, spits it down into the bumper
    // cluster, and every fourth capture starts multiball.
    saucers: [
      {
        id: 'neon-kicker',
        x: 200,
        y: 246,
        r: 15,
        kind: 'kicker',
        hold: 0.75,
        multiballEvery: 4,
        eject: { x: 0, y: 1, speed: 380, spread: 0.7 },
        name: { en: 'Sunset Kicker', ko: '선셋 키커' },
      },
    ],
    // Shots the chain may light, in no particular order (see shots.js).
    chain: ['orbit-left', 'orbit-right', 'kicker', 'drops', 'standups', 'spinner', 'minis', 'lanes'],
    flagships: [],
    topLanes: [
      { id: 'neon-n1', x: 54, y: 132, letter: 'N' },
      { id: 'neon-e1', x: 137, y: 132, letter: 'E' },
      { id: 'neon-o1', x: 220, y: 132, letter: 'O' },
      { id: 'neon-n2', x: 303, y: 132, letter: 'N' },
    ],
    missionSet: {
      en: 'Spell NEON',
      ko: 'NEON 완성',
    },
    missions: [
      {
        id: 'bumper-blitz',
        type: 'bumpers',
        goal: 3,
        name: { en: 'Bumper Blitz', ko: '범퍼 블리츠' },
        hint: { en: 'Hit all three bumpers.', ko: '세 범퍼를 모두 맞히세요.' },
        reward: 4000,
      },
      {
        id: 'neon-circuit',
        type: 'orbits',
        goal: 2,
        name: { en: 'Neon Circuit', ko: '네온 서킷' },
        hint: { en: 'Complete the left and right loops.', ko: '왼쪽과 오른쪽 루프를 완성하세요.' },
        reward: 5000,
      },
      {
        id: 'target-rush',
        type: 'targets',
        goal: 5,
        seconds: 15,
        name: { en: 'Target Rush', ko: '타깃 러시' },
        hint: { en: 'Hit five targets in 15 seconds.', ko: '15초 안에 타깃 다섯 개를 맞히세요.' },
        reward: 5000,
      },
      {
        id: 'spell-neon',
        type: 'lanes',
        goal: 4,
        name: { en: 'Spell NEON', ko: 'NEON 완성' },
        hint: { en: 'Roll over all four top lanes.', ko: '상단 레인 네 개를 모두 통과하세요.' },
        reward: 6000,
      },
      {
        id: 'drop-zone',
        type: 'drops',
        goal: 1,
        name: { en: 'Drop Zone', ko: '드롭 존' },
        hint: { en: 'Clear the drop target bank.', ko: '드롭 타깃 뱅크를 모두 쓰러뜨리세요.' },
        reward: 5000,
      },
      {
        id: 'overdrive',
        type: 'multiplier',
        goal: 5,
        name: { en: 'Overdrive', ko: '오버드라이브' },
        hint: { en: 'Complete both inlanes to reach 5×.', ko: '양쪽 인레인을 완성해 5배에 도달하세요.' },
        reward: 5000,
      },
      {
        id: 'multiball-mayhem',
        type: 'multiball',
        goal: 1,
        name: { en: 'Multiball Mayhem', ko: '멀티볼 메이헴' },
        hint: { en: 'Light all four top lanes to start multiball.', ko: '상단 레인 네 개를 점등해 멀티볼을 시작하세요.' },
        reward: 6000,
      },
      {
        id: 'jackpot',
        type: 'jackpot',
        goal: 1,
        name: { en: 'Jackpot', ko: '잭팟' },
        hint: { en: 'Complete a loop during multiball.', ko: '멀티볼 중 루프를 완성하세요.' },
        reward: 8000,
      },
    ],
    unlock: null,
  },

  'deep-space': {
    id: 'deep-space',
    order: 1,
    name: { en: 'Deep Space', ko: '딥 스페이스' },
    tagline: {
      en: 'Orbital rings, asteroid bumpers and a hungry black hole.',
      ko: '궤도 링과 소행성 범퍼, 그리고 배고픈 블랙홀.',
    },
    skill: {
      en: 'The black hole captures the ball, pays out, then spits it back out.',
      ko: '블랙홀이 공을 잡았다가 점수를 주고 다시 내보내요.',
    },
    theme: {
      bg: '#02040d',
      bg2: '#07162c',
      bed: '#040a17',
      bed2: '#081529',
      primary: '#7bd7ff',
      secondary: '#8b7dff',
      accent: '#ffe27a',
      ink: '#f3f9ff',
      rail: '#86e5ff',
      rail2: '#9a8cff',
      bumperA: '#8b7dff',
      bumperB: '#54d8ff',
      bumperC: '#ffca6d',
      target: '#9fe8ff',
      drop: '#a596ff',
      sling: '#7c9dff',
      post: '#b8d4ff',
      drain: '#9a8cff',
      sun: '#7bd7ff',
      ball: '#f0fbff',
    },
    decor: 'space',
    audio: { root: 49, scale: [0, 2, 3, 7, 9], tempo: 96, wave: 'sine' },
    scores: { ...BASE_SCORES, spinner: 60, saucer: 1500, jackpot: 12500, orbit: 600 },
    bumpers: [
      { id: 'space-a', x: 150, y: 280, r: 20, label: 'A' },
      { id: 'space-b', x: 250, y: 280, r: 20, label: 'B' },
      { id: 'space-c', x: 200, y: 350, r: 20, label: 'C' },
    ],
    standups: [
      { id: 'space-s', x: 104, y: 432, r: 10, label: 'S', group: 'warp' },
      { id: 'space-o', x: 200, y: 472, r: 10, label: 'O', group: 'warp' },
      { id: 'space-s2', x: 296, y: 432, r: 10, label: 'S', group: 'warp' },
    ],
    dropBanks: [
      {
        id: 'space-bank',
        name: { en: 'Asteroid Belt', ko: '소행성대' },
        targets: [
          { id: 'space-d1', x: 84, y: 330, label: 'I' },
          { id: 'space-d2', x: 84, y: 366, label: 'I' },
          { id: 'space-d3', x: 84, y: 402, label: 'I' },
        ],
      },
    ],
    spinner: { id: 'space-spinner', x: 328, y: 462, w: 30, h: 16, label: 'WARP' },
    minis: [
      { id: 'space-m1', x: 108, y: 206, r: 11 },
      { id: 'space-m2', x: 200, y: 224, r: 11 },
      { id: 'space-m3', x: 292, y: 206, r: 11 },
    ],
    posts: [
      { id: 'space-p1', x: 154, y: 215, r: 6 },
      { id: 'space-p2', x: 246, y: 215, r: 6 },
    ],
    stars: [
      { id: 'space-s1', x: 31, y: 404, r: 12 },
      { id: 'space-s2', x: 31, y: 318, r: 12 },
      { id: 'space-s3', x: 325, y: 318, r: 12 },
      { id: 'space-s4', x: 325, y: 404, r: 12 },
    ],
    art: {
      ring: { x: 200, y: 422, r: 70, count: 26, colors: ['primary', 'secondary', 'accent'] },
      swooshes: [
        { points: [[30, 250], [110, 214], [190, 172], [282, 150]], width: 14, colors: ['secondary', 'primary'] },
        { points: [[330, 330], [286, 292], [232, 262], [180, 256]], width: 12, colors: ['primary', 'secondary'] },
      ],
      inserts: [
        { x: 62, y: 214, shape: 'diamond', size: 4.5, color: 'accent' },
        { x: 340, y: 214, shape: 'diamond', size: 4.5, color: 'accent' },
        { x: 56, y: 480, shape: 'tri', size: 5.5, color: 'secondary', angle: 0.4 },
        { x: 318, y: 508, shape: 'tri', size: 5.5, color: 'primary', angle: -0.4 },
        { x: 150, y: 442, shape: 'arrow', size: 6, color: 'primary', angle: -0.5 },
        { x: 250, y: 442, shape: 'arrow', size: 6, color: 'secondary', angle: 0.5 },
        { x: 200, y: 478, shape: 'chevron', size: 5.5, color: 'accent' },
      ],
      veins: { style: 'lightning', seed: 23, count: 4, colors: ['secondary', 'primary'] },
    },
    saucers: [
      {
        id: 'black-hole',
        x: 200,
        y: 422,
        r: 18,
        kind: 'blackhole',
        hold: 0.9,
        eject: { x: -0.52, y: -0.66, speed: 500 },
        name: { en: 'Black Hole', ko: '블랙홀' },
      },
    ],
    flagships: [],
    topLanes: [
      { id: 'space-w', x: 54, y: 132, letter: 'W' },
      { id: 'space-a1', x: 137, y: 132, letter: 'A' },
      { id: 'space-r', x: 220, y: 132, letter: 'R' },
      { id: 'space-p', x: 303, y: 132, letter: 'P' },
    ],
    missionSet: { en: 'Spell WARP', ko: 'WARP 완성' },
    missions: [
      {
        id: 'asteroid-belt',
        type: 'bumpers',
        goal: 3,
        name: { en: 'Asteroid Belt', ko: '소행성대' },
        hint: { en: 'Hit all three asteroid bumpers.', ko: '소행성 범퍼 세 개를 모두 맞히세요.' },
        reward: 4000,
      },
      {
        id: 'orbital-insertion',
        type: 'orbits',
        goal: 2,
        name: { en: 'Orbital Insertion', ko: '궤도 진입' },
        hint: { en: 'Complete the left and right orbits.', ko: '왼쪽과 오른쪽 궤도를 완성하세요.' },
        reward: 5500,
      },
      {
        id: 'warp-lanes',
        type: 'lanes',
        goal: 4,
        name: { en: 'Warp Lanes', ko: '워프 레인' },
        hint: { en: 'Light W, A, R and P at the top.', ko: '상단의 W, A, R, P를 점등하세요.' },
        reward: 6000,
      },
      {
        id: 'event-horizon',
        type: 'saucer',
        goal: 2,
        name: { en: 'Event Horizon', ko: '사건의 지평선' },
        hint: { en: 'Feed the black hole twice.', ko: '블랙홀에 두 번 공을 넣으세요.' },
        reward: 7000,
      },
      {
        id: 'asteroid-harvest',
        type: 'drops',
        goal: 1,
        name: { en: 'Asteroid Harvest', ko: '소행성 채굴' },
        hint: { en: 'Clear the asteroid drop bank.', ko: '소행성 드롭 뱅크를 모두 쓰러뜨리세요.' },
        reward: 5000,
      },
      {
        id: 'signal-lock',
        type: 'targets',
        goal: 5,
        seconds: 15,
        name: { en: 'Signal Lock', ko: '신호 고정' },
        hint: { en: 'Hit five targets in 15 seconds.', ko: '15초 안에 타깃 다섯 개를 맞히세요.' },
        reward: 5000,
      },
      {
        id: 'multiball',
        type: 'multiball',
        goal: 1,
        name: { en: 'Deep Space Multiball', ko: '딥 스페이스 멀티볼' },
        hint: { en: 'Light WARP to launch a second and third ball.', ko: 'WARP를 완성해 두 번째, 세 번째 공을 띄우세요.' },
        reward: 6000,
      },
      {
        id: 'singularity',
        type: 'jackpot',
        goal: 1,
        name: { en: 'Singularity Jackpot', ko: '특이점 잭팟' },
        hint: { en: 'Complete an orbit during multiball.', ko: '멀티볼 중 궤도를 완성하세요.' },
        reward: 9000,
      },
    ],
    unlock: 'score_100k',
  },

  'cyber-city': {
    id: 'cyber-city',
    order: 2,
    name: { en: 'Cyber City', ko: '사이버 시티' },
    tagline: {
      en: 'Data highways, a firewall of drop targets and an energy core.',
      ko: '데이터 고속도로, 드롭 타깃 방화벽, 그리고 에너지 코어.',
    },
    skill: {
      en: 'Light D-A-T-A, then strike the core for the energy jackpot.',
      ko: 'D-A-T-A를 점등한 뒤 코어를 맞혀 에너지 잭팟을 터뜨리세요.',
    },
    theme: {
      bg: '#020a0c',
      bg2: '#06202a',
      bed: '#041216',
      bed2: '#07212a',
      primary: '#4dffd2',
      secondary: '#ff8a3d',
      accent: '#ffe35c',
      ink: '#edfffb',
      rail: '#4dffd2',
      rail2: '#ff9a4d',
      bumperA: '#4dffd2',
      bumperB: '#ff9a4d',
      bumperC: '#ffe35c',
      target: '#8affda',
      drop: '#ffa35c',
      sling: '#52ffcf',
      post: '#b9fff0',
      drain: '#ff8a3d',
      sun: '#4dffd2',
      ball: '#f2fffc',
    },
    decor: 'city',
    audio: { root: 58, scale: [0, 2, 4, 7, 9], tempo: 124, wave: 'square' },
    scores: { ...BASE_SCORES, orbit: 750, core: 750, jackpot: 15000, drop: 300 },
    bumpers: [
      { id: 'city-a', x: 200, y: 268, r: 20, label: 'A' },
      { id: 'city-b', x: 142, y: 320, r: 20, label: 'B' },
      { id: 'city-c', x: 258, y: 320, r: 20, label: 'C' },
    ],
    standups: [
      { id: 'city-d', x: 96, y: 350, r: 10, label: 'D', group: 'data' },
      { id: 'city-a1', x: 96, y: 408, r: 10, label: 'A', group: 'data' },
      { id: 'city-t', x: 304, y: 350, r: 10, label: 'T', group: 'data' },
      { id: 'city-a2', x: 304, y: 408, r: 10, label: 'A', group: 'data' },
    ],
    dropBanks: [
      {
        id: 'city-bank',
        name: { en: 'Firewall', ko: '방화벽' },
        targets: [
          { id: 'city-d1', x: 140, y: 478, label: 'F' },
          { id: 'city-d2', x: 200, y: 478, label: 'W' },
          { id: 'city-d3', x: 260, y: 478, label: 'F' },
        ],
      },
    ],
    spinner: { id: 'city-spinner', x: 328, y: 448, w: 28, h: 16, label: 'NET' },
    minis: [
      { id: 'city-m1', x: 96, y: 238, r: 11 },
      { id: 'city-m2', x: 200, y: 196, r: 11 },
      { id: 'city-m3', x: 304, y: 238, r: 11 },
    ],
    posts: [
      { id: 'city-p1', x: 150, y: 230, r: 6 },
      { id: 'city-p2', x: 250, y: 230, r: 6 },
      { id: 'city-p3', x: 108, y: 278, r: 6 },
      { id: 'city-p4', x: 292, y: 278, r: 6 },
    ],
    stars: [
      { id: 'city-s1', x: 31, y: 404, r: 12 },
      { id: 'city-s2', x: 31, y: 318, r: 12 },
      { id: 'city-s3', x: 325, y: 318, r: 12 },
      { id: 'city-s4', x: 325, y: 404, r: 12 },
    ],
    art: {
      ring: { x: 200, y: 395, r: 38, count: 20, colors: ['primary', 'secondary'] },
      swooshes: [
        { points: [[40, 190], [130, 190], [168, 232], [250, 232]], width: 12, colors: ['primary', 'secondary'] },
        { points: [[150, 556], [176, 544], [224, 544], [250, 556]], width: 9, colors: ['secondary', 'primary'] },
      ],
      inserts: [
        { x: 64, y: 292, shape: 'chevron', size: 5.5, color: 'primary' },
        { x: 64, y: 270, shape: 'chevron', size: 5.5, color: 'primary' },
        { x: 64, y: 248, shape: 'chevron', size: 5.5, color: 'primary' },
        { x: 336, y: 292, shape: 'chevron', size: 5.5, color: 'secondary' },
        { x: 336, y: 270, shape: 'chevron', size: 5.5, color: 'secondary' },
        { x: 336, y: 248, shape: 'chevron', size: 5.5, color: 'secondary' },
        { x: 200, y: 232, shape: 'diamond', size: 5, color: 'accent' },
        { x: 200, y: 556, shape: 'tri', size: 5.5, color: 'accent', angle: Math.PI },
      ],
      veins: { style: 'circuit', seed: 37, count: 7, colors: ['primary', 'secondary'] },
    },
    saucers: [],
    core: {
      id: 'energy-core',
      x: 200,
      y: 395,
      r: 14,
      group: 'data',
      label: 'CORE',
      name: { en: 'Energy Core', ko: '에너지 코어' },
    },
    flagships: [],
    topLanes: [
      { id: 'city-d1l', x: 54, y: 132, letter: 'D' },
      { id: 'city-a1l', x: 137, y: 132, letter: 'A' },
      { id: 'city-t1l', x: 220, y: 132, letter: 'T' },
      { id: 'city-a2l', x: 303, y: 132, letter: 'A' },
    ],
    missionSet: { en: 'Spell DATA', ko: 'DATA 완성' },
    missions: [
      {
        id: 'city-grid',
        type: 'bumpers',
        goal: 3,
        name: { en: 'City Grid', ko: '도시 그리드' },
        hint: { en: 'Hit all three power bumpers.', ko: '전력 범퍼 세 개를 모두 맞히세요.' },
        reward: 4000,
      },
      {
        id: 'data-circuit',
        type: 'orbits',
        goal: 2,
        name: { en: 'Data Circuit', ko: '데이터 서킷' },
        hint: { en: 'Complete both highway loops.', ko: '양쪽 고속도로 루프를 완성하세요.' },
        reward: 6000,
      },
      {
        id: 'firewall',
        type: 'drops',
        goal: 1,
        name: { en: 'Firewall', ko: '방화벽' },
        hint: { en: 'Drop the three firewall targets.', ko: '방화벽 타깃 세 개를 쓰러뜨리세요.' },
        reward: 5000,
      },
      {
        id: 'data-storm',
        type: 'targets',
        goal: 6,
        seconds: 15,
        name: { en: 'Data Storm', ko: '데이터 스톰' },
        hint: { en: 'Hit six targets in 15 seconds.', ko: '15초 안에 타깃 여섯 개를 맞히세요.' },
        reward: 6000,
      },
      {
        id: 'core-breach',
        type: 'standups',
        goal: 4,
        name: { en: 'Core Breach', ko: '코어 브리치' },
        hint: { en: 'Light all four DATA targets to charge the core.', ko: 'DATA 타깃 네 개를 점등해 코어를 충전하세요.' },
        reward: 7000,
      },
      {
        id: 'overclock',
        type: 'multiplier',
        goal: 5,
        name: { en: 'Overclock', ko: '오버클록' },
        hint: { en: 'Complete both inlanes to reach 5×.', ko: '양쪽 인레인을 완성해 5배에 도달하세요.' },
        reward: 5000,
      },
      {
        id: 'data-flood',
        type: 'lanes',
        goal: 4,
        name: { en: 'Data Flood', ko: '데이터 플러드' },
        hint: { en: 'Light D-A-T-A at the top.', ko: '상단의 D-A-T-A를 점등하세요.' },
        reward: 6000,
      },
      {
        id: 'energy-jackpot',
        type: 'jackpot',
        goal: 1,
        name: { en: 'Energy Jackpot', ko: '에너지 잭팟' },
        hint: { en: 'Hit the charged core, or complete a loop in multiball.', ko: '충전된 코어를 맞히거나 멀티볼 중 루프를 완성하세요.' },
        reward: 9000,
      },
    ],
    unlock: 'missions_5',
  },

  'ancient-temple': {
    id: 'ancient-temple',
    order: 3,
    name: { en: 'Ancient Temple', ko: '고대 신전' },
    tagline: {
      en: 'Golden stone, hidden glyphs and a trap that pays in treasure.',
      ko: '황금 석재와 숨겨진 문자, 보물로 돌아오는 함정.',
    },
    skill: {
      en: 'The trap swallows the ball and spits it back. Treasure prefers the bold.',
      ko: '함정이 공을 삼켰다가 다시 뱉어내요. 보물은 용감한 자의 것이에요.',
    },
    theme: {
      bg: '#0b0602',
      bg2: '#231304',
      bed: '#120b04',
      bed2: '#231606',
      primary: '#ffc94d',
      secondary: '#ff7a3c',
      accent: '#8dffcf',
      ink: '#fff7e6',
      rail: '#ffd36b',
      rail2: '#ff9a4d',
      bumperA: '#ffc94d',
      bumperB: '#ff7a3c',
      bumperC: '#8dffcf',
      target: '#ffe18a',
      drop: '#ffb35c',
      sling: '#ffd36b',
      post: '#e8cfa0',
      drain: '#ff7a3c',
      sun: '#ffc94d',
      ball: '#fff6df',
    },
    decor: 'temple',
    audio: { root: 43, scale: [0, 2, 3, 7, 8], tempo: 88, wave: 'triangle' },
    scores: { ...BASE_SCORES, target: 300, saucer: 1250, jackpot: 20000 },
    bumpers: [
      { id: 'temple-a', x: 150, y: 290, r: 20, label: 'A' },
      { id: 'temple-b', x: 250, y: 290, r: 20, label: 'B' },
      { id: 'temple-c', x: 200, y: 355, r: 20, label: 'C' },
    ],
    standups: [
      { id: 'temple-s1', x: 94, y: 330, r: 10, label: '☥', group: 'glyph' },
      { id: 'temple-s2', x: 94, y: 385, r: 10, label: '☥', group: 'glyph' },
      { id: 'temple-s3', x: 94, y: 440, r: 10, label: '☥', group: 'glyph' },
    ],
    dropBanks: [
      {
        id: 'temple-bank',
        name: { en: 'Scarab Vault', ko: '스카라브 금고' },
        targets: [
          { id: 'temple-d1', x: 302, y: 330, label: '◆' },
          { id: 'temple-d2', x: 302, y: 368, label: '◆' },
          { id: 'temple-d3', x: 302, y: 406, label: '◆' },
        ],
      },
    ],
    spinner: { id: 'temple-spinner', x: 46, y: 466, w: 32, h: 16, label: 'SUN' },
    minis: [
      { id: 'temple-m1', x: 98, y: 222, r: 11 },
      { id: 'temple-m2', x: 200, y: 208, r: 11 },
      { id: 'temple-m3', x: 302, y: 222, r: 11 },
    ],
    posts: [
      { id: 'temple-p1', x: 149, y: 215, r: 6 },
      { id: 'temple-p2', x: 251, y: 215, r: 6 },
    ],
    stars: [
      { id: 'temple-s1', x: 31, y: 404, r: 12 },
      { id: 'temple-s2', x: 31, y: 318, r: 12 },
      { id: 'temple-s3', x: 325, y: 318, r: 12 },
      { id: 'temple-s4', x: 325, y: 404, r: 12 },
    ],
    art: {
      ring: { x: 200, y: 250, r: 98, count: 32, colors: ['primary', 'secondary', 'accent'] },
      swooshes: [
        { points: [[78, 500], [84, 452], [116, 406], [150, 360]], width: 14, colors: ['secondary', 'primary'] },
        { points: [[322, 500], [316, 456], [290, 430], [250, 392]], width: 14, colors: ['primary', 'accent'] },
      ],
      inserts: [
        { x: 64, y: 200, shape: 'diamond', size: 5.5, color: 'primary' },
        { x: 64, y: 232, shape: 'diamond', size: 5.5, color: 'secondary' },
        { x: 336, y: 200, shape: 'diamond', size: 5.5, color: 'secondary' },
        { x: 336, y: 232, shape: 'diamond', size: 5.5, color: 'primary' },
        { x: 130, y: 462, shape: 'tri', size: 5.5, color: 'accent', angle: -0.5 },
        { x: 270, y: 462, shape: 'tri', size: 5.5, color: 'accent', angle: 0.5 },
        { x: 200, y: 476, shape: 'arrow', size: 6.5, color: 'secondary' },
        { x: 200, y: 540, shape: 'diamond', size: 5, color: 'primary' },
      ],
      veins: { style: 'crack', seed: 53, count: 5, colors: ['primary', 'accent'] },
    },
    saucers: [
      {
        id: 'temple-trap',
        x: 200,
        y: 425,
        r: 18,
        kind: 'trap',
        hold: 1.0,
        eject: { x: 0.52, y: -0.7, speed: 480 },
        name: { en: 'Trap Door', ko: '함정문' },
      },
    ],
    flagships: [],
    topLanes: [
      { id: 'temple-g', x: 54, y: 132, letter: 'G' },
      { id: 'temple-o', x: 137, y: 132, letter: 'O' },
      { id: 'temple-l', x: 220, y: 132, letter: 'L' },
      { id: 'temple-d', x: 303, y: 132, letter: 'D' },
    ],
    missionSet: { en: 'Spell GOLD', ko: 'GOLD 완성' },
    missions: [
      {
        id: 'idol-hunt',
        type: 'bumpers',
        goal: 3,
        name: { en: 'Idol Hunt', ko: '우상 사냥' },
        hint: { en: 'Hit all three stone bumpers.', ko: '돌 범퍼 세 개를 모두 맞히세요.' },
        reward: 4000,
      },
      {
        id: 'temple-circuit',
        type: 'orbits',
        goal: 2,
        name: { en: 'Sunken Passage', ko: '수몰된 통로' },
        hint: { en: 'Complete the left and right passages.', ko: '왼쪽과 오른쪽 통로를 완성하세요.' },
        reward: 6000,
      },
      {
        id: 'glyph',
        type: 'standups',
        goal: 3,
        name: { en: 'Glyph Reader', ko: '문자 해독' },
        hint: { en: 'Wake all three glyph targets.', ko: '문자 타깃 세 개를 모두 깨우세요.' },
        reward: 5000,
      },
      {
        id: 'scarab-vault',
        type: 'drops',
        goal: 1,
        name: { en: 'Scarab Vault', ko: '스카라브 금고' },
        hint: { en: 'Clear the scarab drop targets.', ko: '스카라브 드롭 타깃을 모두 쓰러뜨리세요.' },
        reward: 6000,
      },
      {
        id: 'trap',
        type: 'saucer',
        goal: 2,
        name: { en: 'Trap Door', ko: '함정문' },
        hint: { en: 'Feed the trap door twice.', ko: '함정문에 두 번 공을 넣으세요.' },
        reward: 7000,
      },
      {
        id: 'gold',
        type: 'lanes',
        goal: 4,
        name: { en: 'Spell GOLD', ko: 'GOLD 완성' },
        hint: { en: 'Light G-O-L-D at the top.', ko: '상단의 G-O-L-D를 점등하세요.' },
        reward: 7000,
      },
      {
        id: 'temple-multiball',
        type: 'multiball',
        goal: 1,
        name: { en: 'Idol Multiball', ko: '우상 멀티볼' },
        hint: { en: 'Light GOLD to wake two more balls.', ko: 'GOLD를 완성해 두 개의 공을 더 깨우세요.' },
        reward: 7000,
      },
      {
        id: 'treasure',
        type: 'jackpot',
        goal: 1,
        name: { en: 'Treasure Chamber', ko: '보물의 방' },
        hint: { en: 'Complete a passage during multiball.', ko: '멀티볼 중 통로를 완성하세요.' },
        reward: 10000,
      },
    ],
    unlock: 'score_1m',
  },
};

export function tableList() {
  return TABLE_ORDER.map((id) => TABLES[id]);
}

export function tableById(id) {
  return TABLES[id] || TABLES['neon-arcade'];
}

/** "en", "en-US" or a mission object -> the best available string. */
export function localized(value, locale = 'en') {
  if (typeof value === 'string') return value;
  if (!value) return '';
  const wanted = String(locale || 'en');
  const language = wanted.split(/[-_]/)[0];
  return value[wanted] || value[language] || value.en || Object.values(value)[0] || '';
}

export const MODES = ['classic', 'time', 'survival', 'zen'];
