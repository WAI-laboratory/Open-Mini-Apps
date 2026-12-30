/**
 * Atlantis — pure procedural garden-city generation. No DOM, no canvas.
 *
 * The city is a ringed lagoon: a crystal lotus on a stepped podium, four
 * turquoise canals, three garden rings of villas, towers and domes, eight
 * radial bridges, and an outer band of farmland and flowering trees. All of
 * it is laid out deterministically from a seed, so the same seed always
 * builds the same island on every device.
 */

export const MAX_SEED_LENGTH = 32;
export const PODIUM = [
  { r: 19, h: 1.4 },
  { r: 15, h: 1.4 },
  { r: 11, h: 1.4 },
];
export const CRYSTAL = {
  baseY: 4.2,
  waistY: 15.8,
  lowerY: 11.2,
  topY: 44,
  radius: 5,
  lowerRadius: 3,
  petals: 8,
  petalOffset: Math.PI / 8,
};
export const CANAL_RADII = [
  [20, 26],
  [40, 46],
  [62, 68],
  [86, 94],
];
export const RING_RADII = [
  [26, 40],
  [46, 62],
  [68, 86],
];
export const OUTER_RING = [94, 132];
export const BRIDGE_ANGLES = Array.from({ length: 8 }, (_, i) => (i * Math.PI) / 4);
export const FARM_SECTORS = 64;

export const THEME = {
  skyTop: '#1a6cc4',
  skyMid: '#5cb8ef',
  skyBottom: '#a9e2fb',
  horizon: '#e2f6ff',
  sun: '#fff6d2',
  fog: '#d6effa',
  oceanNear: '#1b94ad',
  oceanFar: '#9bdce9',
  water: '#23b3c2',
  waterDeep: '#187f9c',
  waterLight: '#8cebe2',
  plaza: '#f0e4c6',
  path: '#efe1bd',
  lawn: '#7dca8a',
  lawnAlt: '#6fbf86',
  farm: ['#cfe08a', '#a9cf84', '#f0d890', '#8fc79a', '#e4d59a'],
  walls: ['#f7f1e3', '#efe2c6', '#e9d9c0', '#fbf6ee', '#e6d3b5'],
  roofs: ['#e0714c', '#d0603f', '#e88c5a', '#3aa6a6'],
  domes: ['#2ec4b6', '#35b8c9', '#49c7b0', '#e9b949'],
  gold: '#f4c44e',
  crystal: '#86e6f4',
  crystalLight: '#f2feff',
  trunk: '#7b5c3e',
  blossoms: ['#ff9ec7', '#ffd3e6', '#fff6fb', '#ffb877', '#9be29b', '#f7a8d8'],
  mountains: ['#7ea8bb', '#8fb6c5', '#6f9ab0', '#84aebf'],
};

export function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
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

/** True when a spot at `radius` on `angle` would sit on a bridge lane. */
export function nearBridge(angle, radius, clearance = 2.1) {
  const half = clearance / Math.max(radius, 8) + 0.028;
  return BRIDGE_ANGLES.some((bridge) => Math.abs(wrapAngle(angle - bridge)) < half);
}

function pickFrom(list, rng) {
  return list[Math.floor(rng() * list.length) % list.length];
}

function makeTree(rng, x, z) {
  const color = pickFrom(THEME.blossoms, rng);
  const blobs = [
    { ox: 0, oy: 0, s: 1 },
    { ox: -0.58 + (rng() - 0.5) * 0.2, oy: 0.16 + (rng() - 0.5) * 0.15, s: 0.68 + rng() * 0.1 },
    { ox: 0.52 + (rng() - 0.5) * 0.2, oy: 0.1 + (rng() - 0.5) * 0.15, s: 0.7 + rng() * 0.1 },
    { ox: 0.05 + (rng() - 0.5) * 0.15, oy: -0.42, s: 0.58 + rng() * 0.1 },
  ];
  return {
    kind: 'tree',
    x,
    z,
    height: 1.5 + rng() * 1.1,
    size: 1.25 + rng() * 1.05,
    color,
    blobs,
  };
}

function makeVilla(rng, x, z) {
  return {
    kind: 'villa',
    x,
    z,
    rot: rng() * Math.PI * 2,
    w: 3.2 + rng() * 1.8,
    d: 2.8 + rng() * 1.4,
    h: 2.0 + rng() * 1.6,
    roofH: 1.2 + rng() * 0.9,
    flat: rng() < 0.18,
    wall: pickFrom(THEME.walls, rng),
    roof: pickFrom(THEME.roofs, rng),
  };
}

function makeTower(rng, x, z) {
  const roofRoll = rng();
  return {
    kind: 'tower',
    x,
    z,
    rot: rng() * Math.PI * 2,
    tiers: 4 + Math.floor(rng() * 4),
    radius: 1.3 + rng() * 0.55,
    tierH: 1.9 + rng() * 0.5,
    twist: (rng() - 0.5) * 0.3,
    roofH: 2.0 + rng() * 1.2,
    wall: pickFrom(THEME.walls, rng),
    roof: roofRoll < 0.45 ? THEME.roofs[Math.floor(rng() * 2)] : roofRoll < 0.8 ? pickFrom(THEME.domes, rng) : THEME.gold,
  };
}

function makeDome(rng, x, z) {
  return {
    kind: 'dome',
    x,
    z,
    radius: 1.9 + rng() * 1.3,
    drumH: 1.3 + rng() * 1.1,
    wall: pickFrom(THEME.walls, rng),
    dome: pickFrom(THEME.domes, rng),
  };
}

function makePavilion(rng, x, z) {
  return {
    kind: 'pavilion',
    x,
    z,
    rot: rng() * Math.PI * 2,
    size: 2.1 + rng() * 0.7,
    h: 2.1 + rng() * 0.5,
    wall: pickFrom(THEME.walls, rng),
    roof: pickFrom(THEME.roofs, rng),
  };
}

function makeGardenObject(rng, ringIndex, x, z) {
  const roll = rng();
  if (ringIndex === 0) {
    if (roll < 0.3) return makeVilla(rng, x, z);
    if (roll < 0.54) return makeDome(rng, x, z);
    if (roll < 0.58) return makeTower(rng, x, z);
    if (roll < 0.68) return makePavilion(rng, x, z);
    return makeTree(rng, x, z);
  }
  if (ringIndex === 1) {
    if (roll < 0.27) return makeVilla(rng, x, z);
    if (roll < 0.52) return makeTower(rng, x, z);
    if (roll < 0.68) return makeDome(rng, x, z);
    if (roll < 0.74) return makePavilion(rng, x, z);
    return makeTree(rng, x, z);
  }
  if (ringIndex === 2) {
    if (roll < 0.32) return makeVilla(rng, x, z);
    if (roll < 0.47) return makeTower(rng, x, z);
    if (roll < 0.58) return makeDome(rng, x, z);
    if (roll < 0.64) return makePavilion(rng, x, z);
    return makeTree(rng, x, z);
  }
  if (roll < 0.64) return makeTree(rng, x, z);
  if (roll < 0.82) return makeVilla(rng, x, z);
  if (roll < 0.9) return makeDome(rng, x, z);
  if (roll < 0.96) return makeTower(rng, x, z);
  return makePavilion(rng, x, z);
}

export function generateCity(rawSeed = 'atlantis') {
  const seed = normalizeSeed(rawSeed) || 'atlantis';
  const rng = mulberry32(hashString(`atlantis:${seed}`));
  const objects = [];
  const stats = { buildings: 0, trees: 0, villas: 0, towers: 0, domes: 0, pavilions: 0 };

  const push = (object) => {
    objects.push(object);
    if (object.kind === 'tree') stats.trees += 1;
    else {
      stats.buildings += 1;
      if (object.kind === 'villa') stats.villas += 1;
      if (object.kind === 'tower') stats.towers += 1;
      if (object.kind === 'dome') stats.domes += 1;
      if (object.kind === 'pavilion') stats.pavilions += 1;
    }
  };

  RING_RADII.forEach(([inner, outer], ringIndex) => {
    const mid = (inner + outer) / 2;
    const band = (outer - inner) / 2 - 2.2;
    const count = Math.round((2 * Math.PI * mid) / 8.4);
    for (let i = 0; i < count; i += 1) {
      const angle = ((i + (rng() - 0.5) * 0.45) / count) * Math.PI * 2;
      const radius = mid + (rng() - 0.5) * 2 * band * 0.85;
      const keep = rng();
      const object = makeGardenObject(rng, ringIndex, Math.sin(angle) * radius, Math.cos(angle) * radius);
      if (keep < 0.9 && !nearBridge(angle, radius)) push(object);
    }
  });

  {
    const [inner, outer] = OUTER_RING;
    const mid = (inner + outer) / 2;
    const band = (outer - inner) / 2 - 3.4;
    const count = Math.round((2 * Math.PI * mid) / 11.5);
    for (let i = 0; i < count; i += 1) {
      const angle = ((i + (rng() - 0.5) * 0.4) / count) * Math.PI * 2;
      const radius = mid + (rng() - 0.5) * 2 * band;
      const object = makeGardenObject(rng, 3, Math.sin(angle) * radius, Math.cos(angle) * radius);
      if (!nearBridge(angle, radius, 2.6)) push(object);
    }
  }

  const farm = [];
  const sector = (Math.PI * 2) / FARM_SECTORS;
  let previous = -1;
  for (let i = 0; i < FARM_SECTORS; i += 1) {
    let index = Math.floor(rng() * THEME.farm.length);
    if (index === previous) index = (index + 1 + Math.floor(rng() * (THEME.farm.length - 1))) % THEME.farm.length;
    previous = index;
    farm.push({
      a0: i * sector,
      a1: (i + 1) * sector + 0.012,
      color: THEME.farm[index],
      inner: OUTER_RING[0],
      outer: OUTER_RING[1],
    });
  }

  const glints = [];
  CANAL_RADII.forEach(([inner, outer], canalIndex) => {
    const mid = (inner + outer) / 2;
    const band = (outer - inner) / 2 - 1.6;
    for (let i = 0; i < 22; i += 1) {
      glints.push({
        radius: mid + (rng() - 0.5) * 2 * band,
        angle: rng() * Math.PI * 2,
        length: 0.8 + rng() * 1.6,
        phase: rng() * Math.PI * 2,
        canal: canalIndex,
      });
    }
  });

  const mountains = [];
  const peaks = 44;
  for (let i = 0; i < peaks; i += 1) {
    const angle = (i / peaks) * Math.PI * 2 + (rng() - 0.5) * 0.09;
    const radius = 190 + rng() * 110;
    const tall = rng() < 0.22;
    mountains.push({
      x: Math.sin(angle) * radius,
      z: Math.cos(angle) * radius,
      height: tall ? 30 + rng() * 20 : 11 + rng() * 18,
      width: tall ? 22 + rng() * 16 : 14 + rng() * 14,
      color: pickFrom(THEME.mountains, rng),
    });
  }

  return { seed, theme: THEME, objects, stats, farm, glints, mountains, podium: PODIUM, crystal: CRYSTAL };
}

/** Scenic camera path for time `t` in seconds: a slow orbit that breathes in and out. */
export function autoCameraAt(t) {
  const a = t * 0.07;
  const radius = 90 + 16 * Math.sin(t * 0.11 + 0.4);
  const y = 43 + 7 * Math.sin(t * 0.17 + 1.0);
  const x = Math.sin(a) * radius;
  const z = Math.cos(a) * radius;
  const tx = Math.cos(a);
  const tz = -Math.sin(a);
  const ix = -Math.sin(a);
  const iz = -Math.cos(a);
  const fx0 = ix + tx * 0.32;
  const fz0 = iz + tz * 0.32;
  const length = Math.hypot(fx0, fz0) || 1;
  const yaw = Math.atan2(fx0 / length, -fz0 / length);
  const pitch = -0.29 + 0.06 * Math.sin(t * 0.2 + 0.3);
  return { x, y, z, yaw, pitch };
}

/** Forward direction on the ground plane for a yaw. */
export function headingOf(yaw) {
  return { x: Math.sin(yaw), z: -Math.cos(yaw) };
}
