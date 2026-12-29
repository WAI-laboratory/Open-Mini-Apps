/**
 * Seed City — pure procedural city generation. No DOM, no WebGL.
 *
 * A word is hashed into a seed; the seed picks a color theme, a river, a
 * skyline and blocks. Same word, same city, on every device, offline.
 */

export const CITY_SIZE = 22;
export const BLOCK = 8;
export const PITCH = 10;
export const MAX_SEED_LENGTH = 32;

export const SEED_WORDS = [
  'seoul',
  'tokyo',
  'paris',
  'mars',
  'atlantis',
  'kyoto',
  'neon',
  'harbor',
  'aurora',
  'meadow',
  'velvet',
  'orbit',
  'lagoon',
  'ember',
  'coral',
  'zephyr',
  '서울',
  '부산',
  '제주',
  '경주',
  '여수',
  '강릉',
  '수원',
  '전주',
];

export const THEMES = [
  {
    id: 'golden',
    skyTop: '#24336a',
    skyMid: '#8a4f77',
    skyBottom: '#ef8a63',
    horizon: '#f3a377',
    sun: '#ffe7b0',
    sunX: '58%',
    sunY: '20%',
    light: [-0.55, 0.38, -0.45],
    ambient: 0.5,
    ground: '#46515a',
    road: '#4c505c',
    lot: '#7d7478',
    park: '#4f7a4a',
    water: '#3e6f9a',
    buildings: ['#d9c6a5', '#c98f73', '#8f9bb3', '#e2d4b7', '#a67c6d', '#7d8aa3'],
    trees: ['#3f6b3c', '#5a8a4a'],
    trunk: '#4a3524',
    windowLit: '#ffd68a',
    windowDark: '#2a3347',
    litRate: 0.55,
  },
  {
    id: 'noon',
    skyTop: '#3f8fe0',
    skyMid: '#7ec0f4',
    skyBottom: '#c7e8ff',
    horizon: '#d6edff',
    sun: '#ffffff',
    sunX: '72%',
    sunY: '18%',
    light: [0.45, 0.82, 0.35],
    ambient: 0.64,
    ground: '#5c6b5e',
    road: '#606773',
    lot: '#9aa0a6',
    park: '#5e9e58',
    water: '#3f8fca',
    buildings: ['#e8e2d6', '#cbd5e1', '#f1c9a8', '#b7c4cf', '#d9b8a3', '#9fb1c4'],
    trees: ['#3f7f3a', '#5d9e4c'],
    trunk: '#5a4030',
    windowLit: '#fff2c2',
    windowDark: '#33465e',
    litRate: 0.14,
  },
  {
    id: 'dusk',
    skyTop: '#12082e',
    skyMid: '#3a1c5e',
    skyBottom: '#8a3a8a',
    horizon: '#6b3478',
    sun: '#ff9bdc',
    sunX: '26%',
    sunY: '19%',
    light: [-0.3, 0.46, 0.5],
    ambient: 0.44,
    ground: '#1c1a2b',
    road: '#2a2740',
    lot: '#3a3552',
    park: '#2e5a4c',
    water: '#274b7a',
    buildings: ['#3b3f66', '#5a4b7a', '#2e3558', '#6b4e8a', '#434a7a', '#7a5a9a'],
    trees: ['#2f6b58', '#3f8a6a'],
    trunk: '#221c2c',
    windowLit: '#ffd27a',
    windowDark: '#171b33',
    litRate: 0.86,
  },
  {
    id: 'dawn',
    skyTop: '#6d7fd0',
    skyMid: '#b9a8e6',
    skyBottom: '#ffd3cc',
    horizon: '#ffd8cb',
    sun: '#fff0d0',
    sunX: '64%',
    sunY: '20%',
    light: [0.4, 0.38, -0.6],
    ambient: 0.6,
    ground: '#6d7480',
    road: '#8a8f9c',
    lot: '#c9c2c8',
    park: '#7fb08a',
    water: '#6f9ec4',
    buildings: ['#f2d7d5', '#d9cff0', '#bfe0e6', '#f4e4c8', '#e8c7d8', '#cfd8f0'],
    trees: ['#4f8570', '#6aa48a'],
    trunk: '#5a4438',
    windowLit: '#fff3c9',
    windowDark: '#3a4660',
    litRate: 0.22,
  },
];

const DATE_KEY = /^(\d{4})-(\d{2})-(\d{2})$/;

export function utcDateKey(date = new Date()) {
  const d = date instanceof Date ? date : new Date(date);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/** FNV-1a plus a final avalanche, 32-bit unsigned. */
export function hashString(text) {
  const value = String(text ?? '');
  let h = 2166136261 >>> 0;
  for (let i = 0; i < value.length; i += 1) {
    h ^= value.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  h ^= h >>> 16;
  h = Math.imul(h, 2246822507) >>> 0;
  h ^= h >>> 13;
  h = Math.imul(h, 3266489909) >>> 0;
  h ^= h >>> 16;
  return h >>> 0;
}

export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** "#rrggbb" → [r, g, b] in 0..1. */
export function hexToRgb(hex) {
  const value = String(hex || '').replace('#', '');
  const full = value.length === 3 ? [...value].map((c) => c + c).join('') : value;
  const number = Number.parseInt(full, 16);
  if (!Number.isFinite(number)) return [0, 0, 0];
  return [((number >> 16) & 255) / 255, ((number >> 8) & 255) / 255, (number & 255) / 255];
}

export function rgba(hex, alpha) {
  const [r, g, b] = hexToRgb(hex);
  return `rgba(${Math.round(r * 255)}, ${Math.round(g * 255)}, ${Math.round(b * 255)}, ${alpha})`;
}

/** Trim, collapse spaces and cap at MAX_SEED_LENGTH characters. */
export function normalizeSeed(input) {
  const text = String(input ?? '').normalize('NFC').replace(/\s+/g, ' ').trim();
  return [...text].slice(0, MAX_SEED_LENGTH).join('').trim();
}

/** The rotating word of the day (UTC). */
export function dailySeedWord(date = new Date()) {
  const key = utcDateKey(date);
  return SEED_WORDS[hashString(`seed-city-day:${key}`) % SEED_WORDS.length];
}

/** Reads `{ params: { seed } }` from a `?launch=` base64url payload; "" when absent or invalid. */
export function decodeLaunchSeed(raw) {
  if (typeof raw !== 'string' || !raw) return '';
  try {
    const base64 = raw.replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
    const binary = atob(padded);
    const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
    const payload = JSON.parse(new TextDecoder().decode(bytes));
    const seed = payload && typeof payload === 'object' && payload.params && payload.params.seed;
    return typeof seed === 'string' || typeof seed === 'number' ? String(seed) : '';
  } catch {
    return '';
  }
}

/** A random seed word different from `current`. */
export function shuffleSeedWord(current, random = Math.random) {
  if (SEED_WORDS.length < 2) return SEED_WORDS[0] || 'seoul';
  let candidate = current;
  for (let attempt = 0; attempt < 8 && candidate === current; attempt += 1) {
    candidate = SEED_WORDS[Math.floor(random() * SEED_WORDS.length) % SEED_WORDS.length];
  }
  return candidate === current ? SEED_WORDS[(SEED_WORDS.indexOf(current) + 1) % SEED_WORDS.length] : candidate;
}

/**
 * Grow a city from a seed word.
 *
 * Returns { seed, key, hash, themeId, theme, boxes, stats, camera }.
 * Every box is { x, y, z, sx, sy, sz, color: [r,g,b], kind, seed }:
 * kind 0 ground/road/lot, 1 building, 2 tree, 3 water.
 */
export function generateCity(seedInput) {
  const name = normalizeSeed(seedInput) || SEED_WORDS[0];
  const key = name.toLowerCase();
  const hash = hashString(`seed-city:${key}`);
  const rng = mulberry32(hash);
  const theme = THEMES[Math.floor(rng() * THEMES.length) % THEMES.length];
  const themeId = theme.id;
  const half = (CITY_SIZE - 1) / 2;

  const phaseA = rng() * Math.PI * 2;
  const phaseB = rng() * Math.PI * 2;
  const ampA = 1.4 + rng() * 2.2;
  const ampB = 0.6 + rng() * 1.2;
  const riverHalf = 0.95 + rng() * 0.55;
  const riverU = (v) => Math.sin(v * 0.23 + phaseA) * ampA + Math.sin(v * 0.11 + phaseB) * ampB;

  const hotspots = [];
  for (let index = 0; index < 2; index += 1) {
    hotspots.push({
      u: (rng() * 2 - 1) * CITY_SIZE * 0.32,
      v: (rng() * 2 - 1) * CITY_SIZE * 0.32,
      r: 3 + rng() * 3.2,
      power: 0.35 + rng() * 0.4,
    });
  }

  const densityAt = (u, v) => {
    const central = Math.max(0, 1 - Math.hypot(u, v) / (CITY_SIZE * 0.48));
    let density = central * central * 0.85;
    for (const spot of hotspots) {
      const distance = Math.hypot(u - spot.u, v - spot.v);
      if (distance < spot.r) density = Math.max(density, 0.18 + spot.power * (1 - distance / spot.r));
    }
    return Math.min(1, density + 0.06);
  };

  const water = [];
  for (let i = 0; i < CITY_SIZE; i += 1) {
    water.push([]);
    for (let j = 0; j < CITY_SIZE; j += 1) {
      water[i].push(Math.abs(i - half - riverU(j - half)) < riverHalf);
    }
  }

  let landmark = null;
  let landmarkDistance = Infinity;
  for (let i = 0; i < CITY_SIZE; i += 1) {
    for (let j = 0; j < CITY_SIZE; j += 1) {
      if (water[i][j]) continue;
      const distance = Math.hypot(i - half, j - half);
      if (distance < landmarkDistance) {
        landmarkDistance = distance;
        landmark = { i, j };
      }
    }
  }

  const palette = theme.buildings.map(hexToRgb);
  const treePalette = theme.trees.map(hexToRgb);
  const trunkColor = hexToRgb(theme.trunk);
  const lotColor = hexToRgb(theme.lot);
  const parkColor = hexToRgb(theme.park);
  const waterColor = hexToRgb(theme.water);
  const roadColor = hexToRgb(theme.road);
  const groundColor = hexToRgb(theme.ground);

  const boxes = [];
  const addBox = (x, y, z, sx, sy, sz, color, kind, winSeed = 0) => {
    boxes.push({ x, y, z, sx, sy, sz, color, kind, seed: winSeed });
  };

  // Terrain base: a wide plain whose far edge stays past the fog.
  addBox(0, -0.5, 0, 1200, 1, 1200, groundColor, 0, 0);

  let buildings = 0;
  let tallest = 0;

  for (let i = 0; i < CITY_SIZE; i += 1) {
    for (let j = 0; j < CITY_SIZE; j += 1) {
      const u = i - half;
      const v = j - half;
      const x = u * PITCH;
      const z = v * PITCH;
      if (water[i][j]) {
        addBox(x, 0, z, PITCH, 0.1, PITCH, waterColor, 3, 0);
        continue;
      }
      const density = densityAt(u, v);
      const isLandmark = Boolean(landmark && landmark.i === i && landmark.j === j);
      const parkChance = 0.16 - density * 0.08;
      const isPark = !isLandmark && rng() < parkChance;

      addBox(x, 0.06, z, BLOCK, 0.12, BLOCK, isPark ? parkColor : lotColor, 0, 0);

      if (isPark) {
        const treeCount = 4 + Math.floor(rng() * 5);
        for (let t = 0; t < treeCount; t += 1) {
          const ox = (rng() * 2 - 1) * 2.9;
          const oz = (rng() * 2 - 1) * 2.9;
          const trunkHeight = 0.9 + rng() * 0.8;
          const crown = 1.1 + rng() * 1.0;
          addBox(x + ox, 0.12 + trunkHeight / 2, z + oz, 0.32, trunkHeight, 0.32, trunkColor, 2, 0);
          addBox(
            x + ox,
            0.12 + trunkHeight + crown / 2,
            z + oz,
            crown,
            crown,
            crown,
            treePalette[Math.floor(rng() * treePalette.length) % treePalette.length],
            2,
            0,
          );
        }
        continue;
      }

      if (!isLandmark && rng() < 0.04) continue; // an empty plaza
      buildings += 1;

      if (isLandmark) {
        const base = 5.4;
        const mainHeight = 46 + density * 34 + rng() * 12;
        const winSeed = rng();
        const color = palette[Math.floor(rng() * palette.length) % palette.length];
        addBox(x, 0.12 + mainHeight / 2, z, base, mainHeight, base, color, 1, winSeed);
        const crownHeight = mainHeight * 0.3;
        addBox(
          x,
          0.12 + mainHeight + crownHeight / 2,
          z,
          base * 0.62,
          crownHeight,
          base * 0.62,
          palette[Math.floor(winSeed * 997) % palette.length],
          1,
          winSeed + 0.37,
        );
        const spire = 10 + rng() * 8;
        addBox(x, 0.12 + mainHeight + crownHeight + spire / 2, z, 0.55, spire, 0.55, color, 1, 0);
        tallest = Math.max(tallest, 0.12 + mainHeight + crownHeight + spire);
        continue;
      }

      const subdivide = rng() < (density > 0.45 ? 0.35 : 0.6);
      const cells = subdivide
        ? [
            { ox: -1.85, oz: -1.85, w: 3.3, d: 3.3 },
            { ox: 1.85, oz: -1.85, w: 3.3, d: 3.3 },
            { ox: -1.85, oz: 1.85, w: 3.3, d: 3.3 },
            { ox: 1.85, oz: 1.85, w: 3.3, d: 3.3 },
          ]
        : [{ ox: (rng() - 0.5) * 1.2, oz: (rng() - 0.5) * 1.2, w: 4.2 + rng() * 1.8, d: 4.2 + rng() * 1.8 }];

      for (const cell of cells) {
        if (subdivide && rng() < 0.16) continue;
        const width = cell.w * (0.86 + rng() * 0.14);
        const depth = cell.d * (0.86 + rng() * 0.14);
        let height;
        if (subdivide) height = 3.2 + density * (7 + rng() * 13) + rng() * 2.4;
        else if (density > 0.6) height = 14 + density * (26 + rng() * 26);
        else height = 3.2 + density * (8 + rng() * 18) + rng() * 3.5;
        height = Math.max(2.6, height);
        const winSeed = rng();
        const color = palette[Math.floor(rng() * palette.length) % palette.length];
        addBox(x + cell.ox, 0.12 + height / 2, z + cell.oz, width, height, depth, color, 1, winSeed);
        tallest = Math.max(tallest, 0.12 + height);
        if (height > 9 && rng() < 0.45) {
          const roofW = width * (0.25 + rng() * 0.2);
          const roofD = depth * (0.25 + rng() * 0.2);
          const roofH = 0.8 + rng() * 1.4;
          addBox(
            x + cell.ox + (rng() - 0.5) * (width - roofW) * 0.6,
            0.12 + height + roofH / 2,
            z + cell.oz + (rng() - 0.5) * (depth - roofD) * 0.6,
            roofW,
            roofH,
            roofD,
            color,
            1,
            0,
          );
          tallest = Math.max(tallest, 0.12 + height + roofH);
        }
      }
    }
  }

  // Roads run along the block boundaries; across water they read as bridges.
  const roadLength = CITY_SIZE * PITCH + 16;
  for (let k = 0; k <= CITY_SIZE; k += 1) {
    const line = (k - CITY_SIZE / 2) * PITCH;
    addBox(line, 0.12, 0, 2.2, 0.1, roadLength, roadColor, 0, 0);
    addBox(0, 0.12, line, roadLength, 0.1, 2.2, roadColor, 0, 0);
  }

  const population = Math.max(120, Math.round((buildings * (16 + (hash % 17))) / 10) * 10);

  return {
    seed: name,
    key,
    hash,
    themeId,
    theme,
    boxes,
    stats: {
      buildings,
      tallest: Math.round(tallest),
      population,
      blocks: CITY_SIZE,
      boxes: boxes.length,
    },
    camera: { azimuth: rng() * Math.PI * 2 },
  };
}
