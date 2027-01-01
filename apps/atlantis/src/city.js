/**
 * Atlantis — pure procedural Mediterranean island diorama. No DOM, no canvas.
 *
 * A sunlit harbour town is built on an asymmetric island: whitewashed houses,
 * terracotta roofs, four canals, arched bridges, quay steps, wooden docks,
 * cypresses, palms, flags, laundry, lanterns and a crystal lotus fountain in
 * the central piazza. Everything is deterministic from the seed.
 */

export const MAX_SEED_LENGTH = 32;
export const WATER_Y = 0;
export const SEA_RADIUS = 112;
export const BASE_RADIUS = 118;
export const OUTER_BASE_RADIUS = 121;

export const HARBOR = { angle: 1.85, half: 0.44, inner: 42.5 };

export const CANALS = [
  { id: 0, r0: 21, r1: 26.5 },
  { id: 1, r0: 37, r1: 42.5 },
  { id: 2, r0: 53, r1: 58.5 },
  { id: 3, r0: 70, r1: 77.5 },
];

export const BANDS = [
  { key: 'piazza', r0: 0, r1: 21, y: 1.25, top: '#ead6ad', wall: '#d8b88a' },
  { key: 'inner', r0: 26.5, r1: 37, y: 1.05, top: '#ecd6aa', wall: '#cfa87b' },
  { key: 'middle', r0: 42.5, r1: 53, y: 1.48, top: '#e4c996', wall: '#c89a6b' },
  { key: 'outer', r0: 58.5, r1: 70, y: 1.18, top: '#f0dcb2', wall: '#d2ab7e' },
  { key: 'coast', r0: 77.5, r1: null, y: 0.92, top: '#9dc95d', wall: '#bb9168' },
];

export const PODIUM = [
  { r: 11.2, h: 0.42 },
  { r: 9.2, h: 0.42 },
  { r: 7.3, h: 0.42 },
];

export const FOUNTAIN = {
  basinOuter: 7.3,
  basinInner: 6.25,
  rimTop: 2.97,
  basinY: 2.51,
  waterY: 2.74,
  waterR: 6.25,
  pedestalR: 2.25,
  pedestalTop: 3.92,
};

export const CRYSTAL = {
  baseY: 3.95,
  lowerY: 7.6,
  waistY: 10.6,
  topY: 26.5,
  radius: 2.85,
  lowerRadius: 1.65,
  petals: 8,
  petalOffset: Math.PI / 8,
};

export const LOOP_SECONDS = 76;

export const SUN_DIR = (() => {
  const v = [0.48, 0.76, -0.44];
  const len = Math.hypot(v[0], v[1], v[2]);
  return [v[0] / len, v[1] / len, v[2] / len];
})();

export const THEME = {
  skyTop: '#0f6fd6',
  skyMid: '#3fb6f0',
  skyHorizon: '#ffe7bd',
  sun: '#fff5d0',
  fog: '#f7dfbf',
  waterShallow: '#3adbc9',
  waterMid: '#1dbac8',
  waterDeep: '#0f86b2',
  foam: '#f6fffb',
  seabed: '#2bb8ae',
  seabedDeep: '#0f7a9f',
  stone: '#ead7b2',
  stoneLight: '#f8ecd4',
  stoneWarm: '#e3bd8e',
  stoneShadow: '#b78e6a',
  cobble: '#dec6a1',
  lawn: '#8fcb58',
  lawnDeep: '#63b055',
  cliff: '#c59a6d',
  walls: ['#fffaf0', '#fdf1db', '#ffe4bd', '#ffd2aa', '#f7b7a3', '#f7e5a8', '#f6f1e6', '#ffdcd0'],
  roofs: ['#db5a35', '#cf4630', '#e6763c', '#c8533e', '#e1894c', '#c1463b'],
  domes: ['#25b6c8', '#229fae', '#3ac0a9'],
  shutters: ['#1f6fbf', '#258db3', '#1d917e', '#13795a', '#d99b34', '#2c60b5'],
  doors: ['#1c5fa8', '#167c74', '#1b8f6c', '#b5482e', '#2b63b0', '#d49a30'],
  glass: '#2a4f6b',
  awnings: ['#e5533f', '#1f8fbd', '#f2b53d', '#2da57f', '#f07f6e'],
  flowers: ['#e84393', '#ff5fa2', '#ff7ab5', '#f04e8a', '#ff8b5a', '#ffd84a', '#ff4757'],
  cypress: ['#1c6647', '#27764e', '#164b39'],
  palmTrunk: '#b48652',
  palmFrond: ['#379653', '#57b55c', '#2b7c49'],
  olive: ['#6d9960', '#89ad6e', '#a7bf7c'],
  bougainvillea: ['#e84393', '#ff5fa2', '#f04e8a', '#ff7ab5'],
  lemon: '#ffd84a',
  gold: '#ffd166',
  bronze: '#b67a3d',
  crystal: '#69e2ff',
  crystalLight: '#e8fdff',
  crystalDeep: '#159bd8',
  rope: '#6d5137',
  wood: '#b37c4b',
  woodDark: '#7f5636',
  planks: ['#bd8752', '#aa7345', '#c9945d', '#b07b4a'],
  rock: ['#b58c67', '#c9a377', '#a27e5e', '#d8b58b'],
  hulls: ['#1c78c9', '#e4543d', '#1f9b83', '#f0b63a', '#f6f0e4', '#d6507d'],
  sails: ['#fff5df', '#ffe6c2', '#f7fbff', '#ffd9cc'],
};

export function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

export function lerp(a, b, t) {
  return a + (b - a) * t;
}

export function smoothstep(edge0, edge1, value) {
  const t = clamp((value - edge0) / (edge1 - edge0 || 1), 0, 1);
  return t * t * (3 - 2 * t);
}

export function hashString(text) {
  let hash = 2166136261;
  const value = String(text);
  for (let i = 0; i < value.length; i += 1) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

export function mulberry32(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function normalizeSeed(raw) {
  return String(raw ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MAX_SEED_LENGTH);
}

export function hexToRgb(hex) {
  const value = parseInt(String(hex).slice(1), 16);
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
}

export function rgbToHex(r, g, b) {
  const to = (n) => clamp(Math.round(n), 0, 255);
  return `#${((1 << 24) | (to(r) << 16) | (to(g) << 8) | to(b)).toString(16).slice(1)}`;
}

export function mixHex(a, b, t) {
  const k = clamp(t, 0, 1);
  const left = hexToRgb(a);
  const right = hexToRgb(b);
  return rgbToHex(left[0] + (right[0] - left[0]) * k, left[1] + (right[1] - left[1]) * k, left[2] + (right[2] - left[2]) * k);
}

export function shadeHex(hex, factor) {
  const [r, g, b] = hexToRgb(hex);
  return rgbToHex(r * factor, g * factor, b * factor);
}

/** Shortest signed angle from -PI to PI. */
export function wrapAngle(angle) {
  let value = angle;
  while (value > Math.PI) value -= Math.PI * 2;
  while (value < -Math.PI) value += Math.PI * 2;
  return value;
}

export function polar(angle, radius, y = 0) {
  return [Math.sin(angle) * radius, y, Math.cos(angle) * radius];
}

export function headingOf(yaw) {
  return { x: Math.sin(yaw), z: -Math.cos(yaw) };
}

/** Wobbly, hand-built coastline instead of a perfect circle. */
export function outerRadiusAt(angle) {
  return 86.4 + 2.3 * Math.sin(angle * 3 + 0.6) + 1.05 * Math.sin(angle * 7 + 1.1) + 0.7 * Math.sin(angle * 2 - 0.4);
}

export function isHarborAngle(angle, margin = 0) {
  return Math.abs(wrapAngle(angle - HARBOR.angle)) < HARBOR.half + margin;
}

/** True when (x, z) is dry land on the island. Pure and shared with the field texture. */
export function landAt(x, z) {
  const r = Math.hypot(x, z);
  if (r > outerRadiusAt(Math.atan2(x, z))) return false;
  if (r > HARBOR.inner && isHarborAngle(Math.atan2(x, z))) return false;
  if (r <= BANDS[0].r1) return true;
  for (let i = 1; i < BANDS.length; i += 1) {
    const band = BANDS[i];
    if (r >= band.r0 && (band.r1 == null || r <= band.r1)) return true;
  }
  return false;
}

export function bandAt(x, z) {
  if (!landAt(x, z)) return null;
  const r = Math.hypot(x, z);
  for (const band of BANDS) {
    if (r >= band.r0 && (band.r1 == null || r <= band.r1)) return band;
  }
  return null;
}

export function surfaceYAt(x, z) {
  const band = bandAt(x, z);
  return band ? band.y : WATER_Y;
}

// ------------------------------------------------------------ bridges and stairs

const BRIDGE_SPECS = [
  { canal: 0, angle: 0.34, width: 3.2, rise: 1.15, tint: 0 },
  { canal: 0, angle: 1.9, width: 3.8, rise: 1.25, tint: 1 },
  { canal: 0, angle: 3.52, width: 3.0, rise: 1.05, tint: 2 },
  { canal: 0, angle: 4.98, width: 3.4, rise: 1.2, tint: 0 },
  { canal: 1, angle: 0.72, width: 3.1, rise: 1.3, tint: 1 },
  { canal: 1, angle: 1.28, width: 3.5, rise: 1.35, tint: 2 },
  { canal: 1, angle: 3.15, width: 3.0, rise: 1.2, tint: 0 },
  { canal: 1, angle: 4.45, width: 3.4, rise: 1.3, tint: 1 },
  { canal: 1, angle: 5.84, width: 2.9, rise: 1.1, tint: 2 },
  { canal: 2, angle: -0.42, width: 3.0, rise: 1.25, tint: 0 },
  { canal: 2, angle: 0.62, width: 3.3, rise: 1.35, tint: 1 },
  { canal: 2, angle: 3.05, width: 2.8, rise: 1.2, tint: 2 },
  { canal: 2, angle: 4.3, width: 3.5, rise: 1.35, tint: 0 },
  { canal: 2, angle: 5.48, width: 3.1, rise: 1.25, tint: 1 },
  { canal: 3, angle: -0.25, width: 2.8, rise: 1.3, tint: 2 },
  { canal: 3, angle: 0.72, width: 3.2, rise: 1.35, tint: 0 },
  { canal: 3, angle: 2.72, width: 2.7, rise: 1.2, tint: 1 },
  { canal: 3, angle: 3.68, width: 3.4, rise: 1.4, tint: 2 },
  { canal: 3, angle: 4.62, width: 2.9, rise: 1.25, tint: 0 },
  { canal: 3, angle: 5.48, width: 2.6, rise: 1.1, tint: 1 },
];

const CANAL_LEVELS = [
  [BANDS[0].y, BANDS[1].y],
  [BANDS[1].y, BANDS[2].y],
  [BANDS[2].y, BANDS[3].y],
  [BANDS[3].y, BANDS[4].y],
];

function makeBridges() {
  return BRIDGE_SPECS.map((spec, index) => {
    const canal = CANALS[spec.canal];
    const [yIn, yOut] = CANAL_LEVELS[spec.canal];
    const overhang = 1.35;
    const rIn = canal.r0 - overhang;
    const rOut = canal.r1 + overhang;
    const mid = (canal.r0 + canal.r1) / 2;
    const span = rOut - rIn;
    return {
      id: `bridge-${index}`,
      canal: spec.canal,
      angle: spec.angle,
      x: Math.sin(spec.angle) * mid,
      z: Math.cos(spec.angle) * mid,
      midRadius: mid,
      rIn,
      rOut,
      span,
      width: spec.width,
      rise: spec.rise,
      yIn,
      yOut,
      tint: spec.tint,
      stone: [THEME.stone, THEME.stoneLight, THEME.stoneWarm][spec.tint % 3],
      trim: [THEME.roofs[0], THEME.domes[0], THEME.shutters[0]][spec.tint % 3],
    };
  });
}

function hitsBridge(bridges, angle, radius, half, extra = 1.2) {
  for (const bridge of bridges) {
    const arc = Math.abs(wrapAngle(angle - bridge.angle)) * Math.max(radius, 8);
    if (arc > bridge.width * 0.5 + half + extra) continue;
    const dIn = Math.abs(radius - (bridge.rIn - 0.4));
    const dOut = Math.abs(radius - (bridge.rOut + 0.4));
    if (Math.min(dIn, dOut) < half + 1.5) return true;
  }
  return false;
}

function makeStairs(bridges) {
  const stairs = [];
  const specs = [
    { canal: 0, edge: 'inner', angle: 0.92, width: 2.5 },
    { canal: 0, edge: 'inner', angle: 2.78, width: 3.0 },
    { canal: 0, edge: 'inner', angle: 5.42, width: 2.4 },
    { canal: 0, edge: 'outer', angle: 1.28, width: 2.5 },
    { canal: 0, edge: 'outer', angle: 4.18, width: 2.7 },
    { canal: 1, edge: 'inner', angle: 1.84, width: 4.0 },
    { canal: 1, edge: 'inner', angle: 2.72, width: 2.8 },
    { canal: 1, edge: 'inner', angle: 3.86, width: 2.5 },
    { canal: 1, edge: 'inner', angle: 5.14, width: 2.7 },
    { canal: 1, edge: 'outer', angle: 0.34, width: 2.4 },
    { canal: 1, edge: 'outer', angle: 2.58, width: 2.5 },
    { canal: 1, edge: 'outer', angle: 4.86, width: 2.7 },
    { canal: 2, edge: 'inner', angle: 0.18, width: 2.5 },
    { canal: 2, edge: 'inner', angle: 3.62, width: 2.8 },
    { canal: 2, edge: 'inner', angle: 4.92, width: 2.5 },
    { canal: 2, edge: 'outer', angle: 2.86, width: 2.4 },
    { canal: 2, edge: 'outer', angle: 5.06, width: 2.7 },
    { canal: 3, edge: 'inner', angle: 0.36, width: 2.4 },
    { canal: 3, edge: 'inner', angle: 3.24, width: 2.7 },
    { canal: 3, edge: 'inner', angle: 5.12, width: 2.5 },
    { canal: 3, edge: 'outer', angle: 0.2, width: 2.4 },
    { canal: 3, edge: 'outer', angle: 4.12, width: 2.6 },
  ];
  for (const [index, spec] of specs.entries()) {
    if (hitsBridge(bridges, spec.angle, spec.edge === 'inner' ? CANALS[spec.canal].r0 : CANALS[spec.canal].r1, spec.width * 0.5, 0.6)) continue;
    const canal = CANALS[spec.canal];
    const insideBand = BANDS[spec.canal];
    const outsideBand = BANDS[spec.canal + 1];
    const edgeR = spec.edge === 'inner' ? canal.r0 : canal.r1;
    const yTop = spec.edge === 'inner' ? insideBand.y : outsideBand.y;
    const dirAngle = spec.edge === 'inner' ? spec.angle : spec.angle + Math.PI;
    const steps = 4;
    const run = 0.48;
    const drop = Math.max(0.72, yTop - 0.24);
    const start = polar(spec.angle, edgeR);
    stairs.push({
      id: `stair-${index}`,
      x: start[0],
      z: start[2],
      yTop,
      dir: [Math.sin(dirAngle), Math.cos(dirAngle)],
      width: spec.width,
      steps,
      run,
      rise: drop / steps,
      color: spec.edge === 'inner' ? THEME.stoneWarm : THEME.stone,
      area: 'canal',
    });
  }
  // Steps cut into the two harbour side quays, descending into the bay.
  const sideStairs = [
    { angle: HARBOR.angle - HARBOR.half + 0.016, r: 60.5, toward: 1, width: 3.0 },
    { angle: HARBOR.angle - HARBOR.half + 0.016, r: 67.0, toward: 1, width: 2.6 },
    { angle: HARBOR.angle + HARBOR.half - 0.016, r: 63.0, toward: -1, width: 2.8 },
    { angle: HARBOR.angle + HARBOR.half - 0.016, r: 69.5, toward: -1, width: 2.5 },
  ];
  sideStairs.forEach((spec, index) => {
    const start = polar(spec.angle, spec.r);
    const tangent = [Math.cos(spec.angle) * spec.toward, -Math.sin(spec.angle) * spec.toward];
    const yTop = BANDS[3].y;
    const steps = 5;
    const drop = yTop - 0.22;
    stairs.push({
      id: `harbor-stair-${index}`,
      x: start[0],
      z: start[2],
      yTop,
      dir: tangent,
      width: spec.width,
      steps,
      run: 0.46,
      rise: drop / steps,
      color: THEME.stoneLight,
      area: 'harbor',
    });
  });
  return stairs;
}

function makeDocks() {
  const H = HARBOR.angle;
  const sideA = H - HARBOR.half - 0.014;
  const sideB = H + HARBOR.half + 0.014;
  const dockA = polar(sideA, 61.5);
  const dockB = polar(sideB, 67.5);
  const stoneStart = polar(H, 36.55);
  return [
    {
      id: 'dock-stone',
      kind: 'stone',
      x: stoneStart[0],
      z: stoneStart[2],
      y: 0.98,
      dir: [Math.sin(H), Math.cos(H)],
      length: 8.6,
      width: 4.2,
    },
    {
      id: 'dock-east',
      kind: 'wood',
      x: dockA[0],
      z: dockA[2],
      y: 0.7,
      dir: [Math.cos(sideA), -Math.sin(sideA)],
      length: 9.5,
      width: 2.1,
    },
    {
      id: 'dock-west',
      kind: 'wood',
      x: dockB[0],
      z: dockB[2],
      y: 0.7,
      dir: [-Math.cos(sideB), Math.sin(sideB)],
      length: 10.5,
      width: 2.3,
    },
  ];
}

function makeBoats() {
  const H = HARBOR.angle;
  const center = polar(H, 66);
  const center2 = polar(H, 75);
  const tan = [Math.cos(H), -Math.sin(H)];
  const rad = [Math.sin(H), Math.cos(H)];
  const pt = (angle, r) => polar(angle, r);
  const b1 = pt(H - 0.3, 56.2);
  const b2 = pt(H + 0.3, 63.2);
  const b3 = pt(H - 0.1, 47.4);
  const b7 = pt(H + 0.13, 53.2);
  return [
    {
      id: 'boat-cobalt',
      kind: 'sail',
      hull: '#1c78c9',
      stripe: '#fff3dc',
      sail: '#fff5df',
      accent: '#e4543d',
      canopy: null,
      moored: true,
      x: b1[0],
      z: b1[2],
      yaw: H - 0.3 + Math.PI / 2,
      phase: 0.4,
      length: 4.4,
    },
    {
      id: 'boat-coral',
      kind: 'gozzo',
      hull: '#e4543d',
      stripe: '#fff3dc',
      sail: null,
      accent: '#1c78c9',
      canopy: '#fff1d8',
      moored: true,
      x: b2[0],
      z: b2[2],
      yaw: H + 0.3 - Math.PI / 2,
      phase: 1.9,
      length: 4.0,
    },
    {
      id: 'boat-lemon',
      kind: 'row',
      hull: '#efb63b',
      stripe: '#c9533e',
      sail: null,
      accent: '#1f9b83',
      canopy: null,
      moored: true,
      x: b3[0],
      z: b3[2],
      yaw: H - 0.1 + Math.PI / 2,
      phase: 3.1,
      length: 3.2,
    },
    {
      id: 'boat-teal',
      kind: 'gozzo',
      hull: '#1f9b83',
      stripe: '#fff3dc',
      sail: null,
      accent: '#f0b63a',
      canopy: '#ffd9a8',
      moored: true,
      x: b7[0],
      z: b7[2],
      yaw: H + 0.13 - Math.PI / 2,
      phase: 4.4,
      length: 3.6,
    },
    {
      id: 'boat-cruiser',
      kind: 'sail',
      hull: '#f6f0e4',
      stripe: '#1c78c9',
      sail: '#fff6e4',
      accent: '#e4543d',
      canopy: null,
      moored: false,
      centerX: center[0],
      centerZ: center[2],
      tangent: tan,
      radial: rad,
      ax: 6.4,
      az: 4.0,
      speed: 0.16,
      phase: 0.5,
      length: 4.8,
    },
    {
      id: 'boat-rose',
      kind: 'gozzo',
      hull: '#d6507d',
      stripe: '#fff3dc',
      sail: null,
      accent: '#1f9b83',
      canopy: '#fff0d2',
      moored: false,
      centerX: center2[0],
      centerZ: center2[2],
      tangent: tan,
      radial: rad,
      ax: 6.0,
      az: 3.4,
      speed: -0.21,
      phase: 2.2,
      length: 4.0,
    },
    {
      id: 'boat-canal',
      kind: 'row',
      hull: '#f6f0e4',
      stripe: '#1f9b83',
      sail: null,
      accent: '#e4543d',
      canopy: null,
      moored: false,
      canal: 1,
      canalRadius: 39.75,
      startAngle: 2.95,
      speed: 0.058,
      phase: 0.8,
      length: 3.1,
    },
  ];
}

export function boatStateAt(boat, time) {
  const bob = 0.04 * Math.sin(time * 1.3 + boat.phase);
  const pitch = 0.028 * Math.sin(time * 1.05 + boat.phase * 1.4);
  const roll = 0.05 * Math.sin(time * 1.22 + boat.phase * 1.9);
  if (boat.moored) {
    return { x: boat.x, y: bob, z: boat.z, yaw: boat.yaw, pitch, roll };
  }
  if (boat.canal != null) {
    const angle = boat.startAngle + time * boat.speed;
    const x = Math.sin(angle) * boat.canalRadius;
    const z = Math.cos(angle) * boat.canalRadius;
    return {
      x,
      y: bob,
      z,
      yaw: angle + Math.PI / 2,
      pitch,
      roll: roll + 0.03 * Math.sin(time * 0.5 + boat.phase),
    };
  }
  const u = boat.phase + time * boat.speed;
  const cu = Math.cos(u);
  const su = Math.sin(u);
  const x = boat.centerX + boat.tangent[0] * boat.ax * cu + boat.radial[0] * boat.az * su;
  const z = boat.centerZ + boat.tangent[1] * boat.ax * cu + boat.radial[1] * boat.az * su;
  const vx = (-boat.tangent[0] * boat.ax * su + boat.radial[0] * boat.az * cu) * boat.speed;
  const vz = (-boat.tangent[1] * boat.ax * su + boat.radial[1] * boat.az * cu) * boat.speed;
  return {
    x,
    y: bob,
    z,
    yaw: Math.atan2(vx, vz),
    pitch,
    roll: roll + 0.055 * Math.sin(u * 1.4 + boat.phase),
  };
}

// ------------------------------------------------------------ city generation

function pickFrom(list, rng) {
  return list[Math.floor(rng() * list.length) % list.length];
}

function makeTree(rng, species, x, z, y, scale = 1) {
  const s = scale * (0.86 + rng() * 0.3);
  if (species === 'cypress') {
    const height = (6.2 + rng() * 4.2) * s;
    return {
      kind: 'tree',
      species,
      x,
      z,
      y,
      scale: s,
      height,
      size: (1.25 + rng() * 0.55) * s,
      color: pickFrom(THEME.cypress, rng),
      phase: rng() * Math.PI * 2,
      radiusFoot: 1.25 * s,
    };
  }
  if (species === 'palm') {
    const height = (4.8 + rng() * 2.0) * s;
    const lean = 0.5 + rng() * 0.75;
    const leanDir = rng() * Math.PI * 2;
    return {
      kind: 'tree',
      species,
      x,
      z,
      y,
      scale: s,
      height,
      lean,
      leanDir,
      size: 2.4 * s,
      fronds: 9 + Math.floor(rng() * 3),
      color: pickFrom(THEME.palmFrond, rng),
      trunk: THEME.palmTrunk,
      phase: rng() * Math.PI * 2,
      radiusFoot: 1.9 * s,
    };
  }
  const blossom = species === 'blossom';
  return {
    kind: 'tree',
    species: blossom ? 'blossom' : 'olive',
    x,
    z,
    y,
    scale: s,
    height: (2.2 + rng() * 1.2) * s,
    size: (2.0 + rng() * 0.75) * s,
    color: blossom
      ? rng() < 0.2
        ? THEME.lemon
        : pickFrom(THEME.bougainvillea, rng)
      : pickFrom(THEME.olive, rng),
    trunk: THEME.palmTrunk,
    blobs: 3 + Math.floor(rng() * 2),
    phase: rng() * Math.PI * 2,
    radiusFoot: 1.8 * s,
  };
}

function makeVilla(rng, band, bandKey, x, z, angle, compact = false) {
  const inner = bandKey === 'inner';
  const middle = bandKey === 'middle';
  const outer = bandKey === 'outer';
  const coast = bandKey === 'coast';
  const townhouse = (middle || inner) && rng() < (middle ? 0.38 : 0.22) && !compact;
  const w = compact ? 2.8 + rng() * 0.9 : townhouse ? 3.0 + rng() * 0.8 : 3.4 + rng() * 1.5;
  const d = compact ? 2.5 + rng() * 0.6 : townhouse ? 3.0 + rng() * 0.7 : 3.0 + rng() * 1.2;
  const floors = compact ? 1 + Math.floor(rng() * 2) : townhouse ? 3 + Math.floor(rng() * 2) : 1 + Math.floor(rng() * 3);
  const floorH = 1.45 + rng() * 0.22;
  const h = floors * floorH + 0.15;
  const roofRoll = rng();
  let roofType;
  if (townhouse) roofType = roofRoll < 0.55 ? 'gable' : 'terrace';
  else if (coast) roofType = roofRoll < 0.55 ? 'hip' : roofRoll < 0.85 ? 'gable' : 'flat';
  else roofType = roofRoll < 0.48 ? 'gable' : roofRoll < 0.8 ? 'hip' : 'flat';
  const roofColor = pickFrom(THEME.roofs, rng);
  const wall = pickFrom(THEME.walls, rng);
  const shutter = pickFrom(THEME.shutters, rng);
  const trim = pickFrom(THEME.doors, rng);
  const awningRoll = rng();
  const awning = !townhouse && (outer || inner) && awningRoll < 0.38
    ? { color: pickFrom(THEME.awnings, rng), side: rng() < 0.5 ? 1 : -1 }
    : null;
  // Mostly face outward toward the sea/canal, with occasional inward-facing houses.
  const face = rng() < 0.22 ? angle + Math.PI : angle;
  return {
    kind: 'villa',
    style: townhouse ? 'townhouse' : 'house',
    district: bandKey,
    x,
    z,
    y: band.y,
    rot: face + (rng() - 0.5) * 0.22,
    angle,
    w,
    d,
    h,
    floors,
    floorH,
    roofType,
    roofH: roofType === 'flat' || roofType === 'terrace' ? 0.32 + rng() * 0.2 : 1.15 + rng() * 0.95,
    flat: roofType === 'flat' || roofType === 'terrace',
    wall,
    wallShade: mixHex(wall, '#d9b58c', 0.18 + rng() * 0.18),
    roof: roofColor,
    shutter,
    trim,
    awning,
    chimney: rng() < 0.55,
    flowers: rng() < 0.62,
    radiusFoot: Math.hypot(w, d) / 2,
  };
}

function makeTower(rng, band, bandKey, x, z, angle) {
  return {
    kind: 'tower',
    district: bandKey,
    x,
    z,
    y: band.y,
    rot: angle + (rng() - 0.5) * 0.5,
    angle,
    radius: 1.25 + rng() * 0.4,
    h: 7.4 + rng() * 3.6,
    roofH: 2.2 + rng() * 1.1,
    wall: pickFrom(THEME.walls, rng),
    roof: pickFrom([THEME.roofs[0], THEME.roofs[1], THEME.domes[0]], rng),
    shutter: pickFrom(THEME.shutters, rng),
    radiusFoot: 1.7,
  };
}

function makeDome(rng, band, bandKey, x, z, angle) {
  return {
    kind: 'dome',
    district: bandKey,
    x,
    z,
    y: band.y,
    rot: angle,
    angle,
    radius: 2.25 + rng() * 0.55,
    drumH: 2.4 + rng() * 0.8,
    wall: pickFrom(THEME.walls, rng),
    dome: pickFrom(THEME.domes, rng),
    trim: pickFrom(THEME.shutters, rng),
    radiusFoot: 2.9,
  };
}

function makePavilion(index, angle, radius, rot) {
  const p = polar(angle, radius);
  return {
    kind: 'pavilion',
    id: `pavilion-${index}`,
    x: p[0],
    z: p[2],
    y: BANDS[1].y,
    rot,
    angle,
    size: 3.4,
    h: 2.5,
    wall: THEME.stoneLight,
    roof: index % 2 === 0 ? THEME.awnings[0] : THEME.awnings[1],
    radiusFoot: 2.7,
  };
}

function makeCampanile(angle, radius) {
  const p = polar(angle, radius);
  return {
    kind: 'campanile',
    x: p[0],
    z: p[2],
    y: BANDS[2].y,
    rot: angle,
    angle,
    w: 4.1,
    h: 18.2,
    wall: '#f3d7a0',
    trim: THEME.stoneLight,
    roof: THEME.roofs[0],
    shutter: THEME.shutters[0],
    radiusFoot: 3.4,
  };
}

function makeChurch(angle, radius, rotOffset = -0.1) {
  const p = polar(angle, radius);
  return {
    kind: 'church',
    x: p[0],
    z: p[2],
    y: BANDS[2].y,
    rot: angle + rotOffset,
    angle,
    length: 11.5,
    width: 5.4,
    h: 5.2,
    domeRadius: 3.3,
    domeDrum: 3.0,
    wall: '#fff8ea',
    roof: THEME.roofs[2],
    dome: THEME.domes[0],
    trim: THEME.stoneWarm,
    accent: THEME.shutters[0],
    radiusFoot: 6.6,
  };
}

function makeLighthouse(angle, radius) {
  const p = polar(angle, radius);
  return {
    kind: 'lighthouse',
    x: p[0],
    z: p[2],
    y: BANDS[4].y,
    rot: angle + Math.PI,
    angle,
    baseR: 2.1,
    topR: 1.35,
    h: 10.2,
    wall: '#fffaf0',
    stripe: '#d94b35',
    cap: THEME.domes[0],
    gold: THEME.gold,
    radiusFoot: 2.9,
  };
}

export function generateCity(rawSeed = 'atlantis') {
  const seed = normalizeSeed(rawSeed) || 'atlantis';
  const rng = mulberry32(hashString(`atlantis:${seed}`));
  const H = HARBOR.angle;
  const objects = [];
  const stats = {
    buildings: 0, trees: 0, villas: 0, towers: 0, domes: 0, pavilions: 0,
    cypress: 0, palms: 0, olive: 0, blossom: 0, bridges: 0, stairs: 0, boats: 0, lanterns: 0, flags: 0, bunting: 0, laundry: 0,
  };

  const bridges = makeBridges();
  const stairs = makeStairs(bridges);
  const docks = makeDocks();
  const boats = makeBoats();

  const campanile = makeCampanile(-0.95, 47.2);
  const church = makeChurch(-0.7, 48.2, -0.08);
  const lighthouse = makeLighthouse(2.47, 82.4);
  const pavilionA = makePavilion(0, H - 0.22, 33.7, H - 0.22 + Math.PI);
  const pavilionB = makePavilion(1, H + 0.2, 33.7, H + 0.2 + Math.PI);

  const reserved = [
    { x: campanile.x, z: campanile.z, r: 5.6 },
    { x: church.x, z: church.z, r: 8.2 },
    { x: lighthouse.x, z: lighthouse.z, r: 5.0 },
    { x: pavilionA.x, z: pavilionA.z, r: 4.2 },
    { x: pavilionB.x, z: pavilionB.z, r: 4.2 },
  ];

  const push = (object) => {
    objects.push(object);
    if (object.kind === 'tree') {
      stats.trees += 1;
      if (object.species === 'cypress') stats.cypress += 1;
      else if (object.species === 'palm') stats.palms += 1;
      else if (object.species === 'blossom') stats.blossom += 1;
      else stats.olive += 1;
    } else {
      stats.buildings += 1;
      if (object.kind === 'villa') stats.villas += 1;
      else if (object.kind === 'tower') stats.towers += 1;
      else if (object.kind === 'dome') stats.domes += 1;
      else if (object.kind === 'pavilion') stats.pavilions += 1;
    }
    object.id = object.id || `obj-${objects.length}`;
  };

  const blocked = (x, z, foot) => {
    for (const zone of reserved) {
      if (Math.hypot(x - zone.x, z - zone.z) < zone.r + foot) return true;
    }
    for (const other of objects) {
      if (Math.hypot(x - other.x, z - other.z) < foot + other.radiusFoot + 0.5) return true;
    }
    return false;
  };

  function addSlots({ bandIndex, start, end, count, margin, treeChance, compact = false, treeSpecies, allowTower = false }) {
    const band = BANDS[bandIndex];
    const span = end - start;
    const n = Math.max(1, Math.round(count * (span / (Math.PI * 2))));
    const step = span / n;
    for (let i = 0; i < n; i += 1) {
      const angle = start + (i + 0.42 + (rng() - 0.5) * 0.55) * step;
      const innerLimit = band.r0 + margin;
      const outerEdge = band.r1 == null ? outerRadiusAt(angle) : band.r1;
      const outerLimit = outerEdge - margin;
      if (outerLimit <= innerLimit + 0.4) continue;
      const middleR = (innerLimit + outerLimit) / 2;
      const radius = middleR + (rng() - 0.5) * (outerLimit - innerLimit) * 0.85;
      const p = polar(angle, radius);
      const x = p[0];
      const z = p[2];
      if (!landAt(x, z)) continue;
      const roll = rng();
      let object;
      if (roll < treeChance) {
        const species = treeSpecies ? pickFrom(treeSpecies, rng) : pickFrom(['cypress', 'olive', 'palm', 'blossom'], rng);
        object = makeTree(rng, species, x, z, band.y, bandIndex === 4 ? 0.95 : 1);
      } else if (allowTower && rng() < 0.08) {
        object = makeTower(rng, band, band.key, x, z, angle);
      } else {
        object = makeVilla(rng, band, band.key, x, z, angle, compact);
      }
      if (hitsBridge(bridges, angle, radius, object.radiusFoot)) continue;
      if (blocked(x, z, object.radiusFoot)) continue;
      push(object);
    }
  }

  // Inner town: full ring, dense whitewashed houses.
  addSlots({
    bandIndex: 1, start: 0.04, end: Math.PI * 2 - 0.02, count: 22, margin: 3.5,
    treeChance: 0.2, treeSpecies: ['cypress', 'blossom', 'palm', 'olive'],
  });

  // The harbour removes a wedge from the three outer bands.
  const cutStart = H + HARBOR.half + 0.075;
  const cutEnd = H - HARBOR.half + Math.PI * 2 - 0.075;
  addSlots({
    bandIndex: 2, start: cutStart, end: cutEnd, count: 27, margin: 3.5,
    treeChance: 0.2, allowTower: true,
  });
  addSlots({
    bandIndex: 3, start: cutStart + 0.03, end: cutEnd - 0.03, count: 36, margin: 3.4,
    treeChance: 0.25, treeSpecies: ['cypress', 'palm', 'blossom', 'olive'],
  });
  addSlots({
    bandIndex: 4, start: cutStart + 0.02, end: cutEnd - 0.02, count: 46, margin: 2.25,
    treeChance: 0.58, compact: true, treeSpecies: ['cypress', 'olive', 'palm', 'olive', 'cypress'],
  });

  // A few statement towers and chapels between the houses.
  const extras = [
    { kind: 'tower', bandIndex: 2, angle: 4.05, radius: 47.5 },
    { kind: 'tower', bandIndex: 3, angle: 0.15, radius: 64.4 },
    { kind: 'dome', bandIndex: 1, angle: 4.45, radius: 31.6 },
    { kind: 'dome', bandIndex: 3, angle: 3.35, radius: 64.2 },
    { kind: 'dome', bandIndex: 2, angle: 0.12, radius: 47.7 },
  ];
  for (const spec of extras) {
    const band = BANDS[spec.bandIndex];
    const p = polar(spec.angle, spec.radius);
    const object = spec.kind === 'tower'
      ? makeTower(rng, band, band.key, p[0], p[2], spec.angle)
      : makeDome(rng, band, band.key, p[0], p[2], spec.angle);
    if (!landAt(p[0], p[2]) || hitsBridge(bridges, spec.angle, spec.radius, object.radiusFoot, 1.8)) continue;
    if (blocked(p[0], p[2], object.radiusFoot)) continue;
    push(object);
  }

  // Landmarks.
  push(campanile);
  push(church);
  push(lighthouse);
  push(pavilionA);
  push(pavilionB);

  // Piazza garden: pairs of cypresses, palms and flowering trees around the fountain.
  const piazzaTrees = [
    ['cypress', 0.4, 17.4, 1.05], ['cypress', 0.5, 18.4, 0.9],
    ['palm', 1.62, 17.6, 1.0], ['blossom', 2.35, 18.0, 1.05],
    ['cypress', 3.22, 18.2, 1.0], ['palm', 4.15, 17.2, 0.95],
    ['blossom', 4.9, 18.1, 1.05], ['cypress', 5.38, 17.5, 1.1],
    ['olive', 5.95, 18.3, 1.0], ['blossom', 0.95, 19.3, 0.9],
  ];
  for (const [species, angle, radius, scale] of piazzaTrees) {
    if (hitsBridge(bridges, angle, radius, 2.0, 0.7)) continue;
    const p = polar(angle, radius);
    push(makeTree(rng, species, p[0], p[2], BANDS[0].y, scale));
  }

  // Extra coastal cypress silhouettes along the cliff edge.
  for (let i = 0; i < 16; i += 1) {
    const angle = (i / 16) * Math.PI * 2 + (rng() - 0.5) * 0.18;
    if (isHarborAngle(angle, 0.1)) continue;
    const radius = outerRadiusAt(angle) - 1.7 - rng() * 0.6;
    const p = polar(angle, radius);
    if (!landAt(p[0], p[2]) || blocked(p[0], p[2], 1.4)) continue;
    push(makeTree(rng, rng() < 0.62 ? 'cypress' : 'olive', p[0], p[2], BANDS[4].y, 0.78));
  }

  // Boats are not in `objects`; they are dynamic actors.
  stats.bridges = bridges.length;
  stats.stairs = stairs.length;
  stats.boats = boats.length;

  // ---------------------------------------------------------- flags, bunting, laundry
  const flags = [
    { x: polar(0.72, 18.9)[0], y: BANDS[0].y, z: polar(0.72, 18.9)[2], height: 6.1, color: '#e4543d', accent: '#fff3dc', dir: 0.5 },
    { x: polar(2.32, 18.6)[0], y: BANDS[0].y, z: polar(2.32, 18.6)[2], height: 5.8, color: '#1c78c9', accent: '#ffd166', dir: 2.1 },
    { x: polar(4.0, 19.0)[0], y: BANDS[0].y, z: polar(4.0, 19.0)[2], height: 6.0, color: '#f0b63a', accent: '#1f9b83', dir: 3.8 },
    { x: polar(H - 0.14, 36.2)[0], y: BANDS[1].y, z: polar(H - 0.14, 36.2)[2], height: 6.6, color: '#1f9b83', accent: '#fff3dc', dir: H },
    { x: polar(H + 0.14, 36.2)[0], y: BANDS[1].y, z: polar(H + 0.14, 36.2)[2], height: 6.6, color: '#e4543d', accent: '#fff3dc', dir: H + 0.3 },
    { x: polar(2.47, 84.6)[0], y: BANDS[4].y, z: polar(2.47, 84.6)[2], height: 6.0, color: '#1c78c9', accent: '#ffd166', dir: 2.3 },
  ];
  stats.flags = flags.length;

  const buntingColors = ['#e4543d', '#ffd166', '#1f9b83', '#1c78c9', '#ff7ab5', '#fff5df'];
  const makeBunting = (a, b, sag, count) => {
    const ax = Math.sin(a[0]) * a[1];
    const az = Math.cos(a[0]) * a[1];
    const bx = Math.sin(b[0]) * b[1];
    const bz = Math.cos(b[0]) * b[1];
    return { a: [ax, a[2], az], b: [bx, b[2], bz], sag, flags: count, colors: buntingColors };
  };
  const bunting = [
    makeBunting([0.2, 19.0, BANDS[0].y + 4.9], [0.85, 19.0, BANDS[0].y + 4.9], 0.55, 10),
    makeBunting([1.7, 19.0, BANDS[0].y + 4.9], [2.42, 19.0, BANDS[0].y + 4.9], 0.6, 10),
    makeBunting([3.25, 19.0, BANDS[0].y + 4.9], [3.95, 19.0, BANDS[0].y + 4.9], 0.55, 10),
    makeBunting([4.55, 19.0, BANDS[0].y + 4.9], [5.25, 19.0, BANDS[0].y + 4.9], 0.6, 10),
    makeBunting([H - 0.68, 64.3, BANDS[3].y + 3.8], [H - 0.56, 64.3, BANDS[3].y + 3.8], 0.42, 9),
    makeBunting([H + 0.56, 64.6, BANDS[3].y + 3.9], [H + 0.72, 64.6, BANDS[3].y + 3.9], 0.46, 10),
    makeBunting([H - 0.1, 35.6, BANDS[1].y + 4.5], [H + 0.12, 35.6, BANDS[1].y + 4.5], 0.35, 8),
  ];
  stats.bunting = bunting.length;

  const laundrySpecs = [
    { a: [H - 0.86, 64.8], b: [H - 0.72, 64.8], y: BANDS[3].y + 3.45, sag: 0.38, cloths: 5 },
    { a: [H + 0.76, 63.6], b: [H + 0.91, 63.6], y: BANDS[3].y + 3.5, sag: 0.42, cloths: 6 },
    { a: [H - 0.34, 32.7], b: [H - 0.2, 32.7], y: BANDS[1].y + 3.3, sag: 0.32, cloths: 5 },
    { a: [H + 0.34, 32.5], b: [H + 0.49, 32.5], y: BANDS[1].y + 3.25, sag: 0.34, cloths: 5 },
  ];
  const clothColors = ['#fffaf0', '#ffd166', '#1c78c9', '#e4543d', '#f7b7a3', '#8fd8d2', '#fff1c9', '#ff7ab5'];
  const laundry = laundrySpecs.map((spec, li) => {
    const a0 = polar(spec.a[0], spec.a[1]);
    const b0 = polar(spec.b[0], spec.b[1]);
    const cloths = [];
    for (let i = 0; i < spec.cloths; i += 1) {
      const u = (i + 0.55 + (rng() - 0.5) * 0.28) / spec.cloths;
      cloths.push({
        u,
        width: 0.42 + rng() * 0.3,
        length: 0.62 + rng() * 0.5,
        color: pickFrom(clothColors, rng),
        phase: rng() * Math.PI * 2,
      });
    }
    return {
      id: `laundry-${li}`,
      a: [a0[0], spec.y, a0[2]],
      b: [b0[0], spec.y, b0[2]],
      sag: spec.sag,
      cloths,
    };
  });
  stats.laundry = laundry.reduce((sum, line) => sum + line.cloths.length, 0);

  // ---------------------------------------------------------- lanterns
  const lanterns = [];
  const addLantern = (x, z, y, height = 2.55, phase = 0) => {
    lanterns.push({ x, z, y, height, phase });
  };
  let lanternPhase = 0;
  for (const angle of [0.22, 1.05, 1.98, 2.82, 3.6, 4.48, 5.25, 5.95]) {
    const p = polar(angle, 19.2);
    addLantern(p[0], p[2], BANDS[0].y, 2.8, (lanternPhase += 0.7));
  }
  bridges.forEach((bridge, index) => {
    const side = index % 2 === 0 ? 1 : -1;
    const inR = bridge.rIn - 0.55;
    const outR = bridge.rOut + 0.55;
    const inP = polar(bridge.angle + side * (bridge.width * 0.5 + 0.55) / inR, inR);
    const outP = polar(bridge.angle + side * (bridge.width * 0.5 + 0.55) / outR, outR);
    const inY = landAt(inP[0], inP[2]) ? surfaceYAt(inP[0], inP[2]) : bridge.yIn;
    const outY = landAt(outP[0], outP[2]) ? surfaceYAt(outP[0], outP[2]) : bridge.yOut;
    addLantern(inP[0], inP[2], inY, 2.35, (lanternPhase += 0.61));
    addLantern(outP[0], outP[2], outY, 2.35, (lanternPhase += 0.53));
  });
  for (const angle of [H - 0.26, H - 0.12, H + 0.12, H + 0.26]) {
    const r = 36.2;
    const x = Math.sin(angle) * r;
    const z = Math.cos(angle) * r;
    if (landAt(x, z)) addLantern(x, z, surfaceYAt(x, z), 2.85, (lanternPhase += 0.67));
  }
  stats.lanterns = lanterns.length;

  // Trees and objects are sorted back into a stable order for deterministic tests.
  // (Do not sort: layout order is already deterministic and collision checks depend on it.)

  return {
    seed,
    theme: THEME,
    sunDir: SUN_DIR,
    harbor: HARBOR,
    canals: CANALS,
    bands: BANDS,
    objects,
    stats,
    bridges,
    stairs,
    docks,
    boats,
    flags,
    bunting,
    laundry,
    lanterns,
    landmarks: {
      campanile: { x: campanile.x, z: campanile.z, height: campanile.h },
      church: { x: church.x, z: church.z, height: church.h + church.domeDrum + church.domeRadius },
      lighthouse: { x: lighthouse.x, z: lighthouse.z, height: lighthouse.h + 2.2 },
    },
    podium: PODIUM,
    fountain: FOUNTAIN,
    crystal: CRYSTAL,
    sea: { radius: SEA_RADIUS, baseRadius: BASE_RADIUS, outerBaseRadius: OUTER_BASE_RADIUS },
    flocks: [
      { cx: 4, cz: -8, radius: 48, height: 39, speed: 0.115, count: 9, size: 0.95, phase: 0.3 },
      { cx: Math.sin(H) * 64, cz: Math.cos(H) * 64, radius: 17, height: 25, speed: 0.19, count: 8, size: 0.72, phase: 1.4 },
    ],
  };
}

// ------------------------------------------------------------ auto flight spline

function controlPoint(angle, radius, y) {
  return [Math.sin(angle) * radius, y, Math.cos(angle) * radius];
}

/**
 * Closed scenic route: sweeps in low over the harbour, threads the bay, skirts
 * the lotus on the inner canal, climbs over the roofs, passes the campanile
 * and returns along the cliffs. Each item is a position and a look target.
 */
export const AUTO_WAYPOINTS = (() => {
  const H = HARBOR.angle;
  const campanile = controlPoint(-0.95, 47.2, 16.0);
  return [
    { pos: controlPoint(1.58, 101, 18.5), look: controlPoint(H, 62, 4.0) },
    { pos: controlPoint(1.82, 94, 11.5), look: controlPoint(1.92, 60, 3.0) },
    { pos: controlPoint(1.97, 77, 8.2), look: controlPoint(1.82, 50, 2.8) },
    { pos: controlPoint(1.84, 59, 8.9), look: controlPoint(1.86, 18, 9.2) },
    { pos: controlPoint(2.06, 45.5, 8.4), look: controlPoint(2.3, 27, 5.2) },
    { pos: controlPoint(2.62, 26.8, 9.2), look: [0, 10.6, 0] },
    { pos: controlPoint(3.18, 23.0, 7.9), look: [0, 10.0, 0] },
    { pos: controlPoint(3.82, 33.0, 11.2), look: controlPoint(4.5, 54, 6.0) },
    { pos: controlPoint(4.54, 47.8, 13.4), look: controlPoint(5.12, 68, 8.5) },
    { pos: controlPoint(5.12, 65.5, 14.2), look: campanile },
    { pos: controlPoint(5.52, 84.5, 11.8), look: controlPoint(5.92, 58, 7.0) },
    { pos: controlPoint(6.02, 93.5, 9.8), look: controlPoint(0.55, 72, 6.5) },
    { pos: controlPoint(0.5, 96.0, 11.0), look: controlPoint(1.15, 66, 6.5) },
    { pos: controlPoint(1.05, 95.5, 13.8), look: controlPoint(H, 52, 5.5) },
  ];
})();

function catmullRom(p0, p1, p2, p3, u) {
  const u2 = u * u;
  const u3 = u2 * u;
  const out = [0, 0, 0];
  for (let k = 0; k < 3; k += 1) {
    out[k] = 0.5 * (
      2 * p1[k]
      + (-p0[k] + p2[k]) * u
      + (2 * p0[k] - 5 * p1[k] + 4 * p2[k] - p3[k]) * u2
      + (-p0[k] + 3 * p1[k] - 3 * p2[k] + p3[k]) * u3
    );
  }
  return out;
}

function closedSample(points, seg, u) {
  const n = points.length;
  const i0 = (seg - 1 + n) % n;
  const i1 = seg % n;
  const i2 = (seg + 1) % n;
  const i3 = (seg + 2) % n;
  return catmullRom(points[i0], points[i1], points[i2], points[i3], u);
}

function buildSpline(waypoints, samplesPerSegment = 48) {
  const n = waypoints.length;
  const positions = waypoints.map((w) => w.pos);
  const looks = waypoints.map((w) => w.look);
  const table = [];
  let total = 0;
  let prev = null;
  for (let seg = 0; seg < n; seg += 1) {
    for (let j = 0; j < samplesPerSegment; j += 1) {
      const u = j / samplesPerSegment;
      const p = closedSample(positions, seg, u);
      if (prev) total += Math.hypot(p[0] - prev[0], p[1] - prev[1], p[2] - prev[2]);
      table.push({ s: total, seg, u, p });
      prev = p;
    }
  }
  const first = table[0].p;
  const last = table[table.length - 1].p;
  total += Math.hypot(first[0] - last[0], first[1] - last[1], first[2] - last[2]);
  // Normalise cumulative length into [0, total) with a sentinel at the end.
  const lookup = (distance) => {
    let d = distance % total;
    if (d < 0) d += total;
    let lo = 0;
    let hi = table.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (table[mid].s <= d) lo = mid;
      else hi = mid - 1;
    }
    const a = table[lo];
    const b = table[(lo + 1) % table.length];
    const bS = lo + 1 < table.length ? b.s : total;
    const span = bS - a.s || 1;
    const t = (d - a.s) / span;
    const wrapsSegment = lo + 1 >= table.length || b.seg !== a.seg;
    const uNext = wrapsSegment ? 1 : b.u;
    const u = a.u + (uNext - a.u) * t;
    return { seg: a.seg, u, p: a.p };
  };
  const at = (distance) => {
    const entry = lookup(distance);
    return closedSample(positions, entry.seg, entry.u);
  };
  const lookAt = (distance) => {
    const entry = lookup(distance);
    return closedSample(looks, entry.seg, entry.u);
  };
  return { length: total, at, lookAt };
}

const AUTO_SPLINE = buildSpline(AUTO_WAYPOINTS, 56);

export const AUTO_SPLINE_LENGTH = AUTO_SPLINE.length;

function normalize3(v) {
  const len = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / len, v[1] / len, v[2] / len];
}

function sub3(a, b) {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}

function cross3(a, b) {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}

function dot3(a, b) {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

/** Deterministic auto-flight camera pose for time `t` (seconds). */
export function autoCameraAt(t) {
  const seconds = Number.isFinite(t) ? t : 0;
  const wrapped = ((seconds % LOOP_SECONDS) + LOOP_SECONDS) % LOOP_SECONDS;
  const distance = (wrapped / LOOP_SECONDS) * AUTO_SPLINE.length;
  const pos = AUTO_SPLINE.at(distance);
  const target = AUTO_SPLINE.lookAt(distance);
  let f = normalize3(sub3(target, pos));
  const eps = 0.45;
  const before = AUTO_SPLINE.at(distance - eps);
  const after = AUTO_SPLINE.at(distance + eps);
  const tangent = normalize3(sub3(after, before));
  const accel = [
    (after[0] - 2 * pos[0] + before[0]) / (eps * eps),
    (after[1] - 2 * pos[1] + before[1]) / (eps * eps),
    (after[2] - 2 * pos[2] + before[2]) / (eps * eps),
  ];
  const right = normalize3(cross3(tangent, [0, 1, 0]));
  const lateral = dot3(accel, right);
  const roll = clamp(lateral * 4.2, -0.34, 0.34);
  // Never look exactly straight up/down; clamp the direction for a stable yaw.
  if (f[1] > 0.94) f = normalize3([f[0], 0.94, f[2]]);
  if (f[1] < -0.94) f = normalize3([f[0], -0.94, f[2]]);
  const yaw = Math.atan2(f[0], -f[2]);
  const pitch = Math.asin(clamp(f[1], -1, 1));
  return { x: pos[0], y: pos[1], z: pos[2], yaw, pitch, roll };
}

/** Camera basis vectors with positive roll banking the right wing down. */
export function cameraBasis(camera) {
  const cp = Math.cos(camera.pitch);
  const sp = Math.sin(camera.pitch);
  const sy = Math.sin(camera.yaw);
  const cy = Math.cos(camera.yaw);
  const forward = [sy * cp, sp, -cy * cp];
  const right0 = [cy, 0, sy];
  const up0 = [-sy * sp, cp, cy * sp];
  const cr = Math.cos(camera.roll || 0);
  const sr = Math.sin(camera.roll || 0);
  const right = [
    right0[0] * cr - up0[0] * sr,
    right0[1] * cr - up0[1] * sr,
    right0[2] * cr - up0[2] * sr,
  ];
  const up = [
    right0[0] * sr + up0[0] * cr,
    right0[1] * sr + up0[1] * cr,
    right0[2] * sr + up0[2] * cr,
  ];
  return { forward, right, up };
}
