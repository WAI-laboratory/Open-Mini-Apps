/**
 * Night Street — pure lighting, sign-flicker and puddle-field logic.
 * No DOM, no WebGL: every function here is deterministic and unit-testable.
 */

export const FLICKER_TYPES = ['steady', 'breathe', 'buzz', 'stutter', 'dying', 'pulse'];

const TAU = Math.PI * 2;
const FLICKER_WEIGHTS = [
  ['steady', 0.24],
  ['breathe', 0.2],
  ['buzz', 0.16],
  ['stutter', 0.12],
  ['dying', 0.1],
  ['pulse', 0.18],
];

const clamp01 = (value) => Math.max(0, Math.min(1, value));
const fract = (value) => value - Math.floor(value);

function hashNumber(value) {
  const x = Math.sin(value * 127.1 + 311.7) * 43758.5453123;
  return x - Math.floor(x);
}

/** Weighted pick from the six neon-tube personalities. */
export function pickFlickerType(rng) {
  let roll = rng();
  for (const [type, weight] of FLICKER_WEIGHTS) {
    roll -= weight;
    if (roll <= 0) return type;
  }
  return 'steady';
}

/** Build a deterministic flicker profile from the street RNG. */
export function makeFlicker(rng) {
  return {
    type: pickFlickerType(rng),
    phase: rng() * TAU,
    seed: rng() * 1000,
    speed: 0.75 + rng() * 0.9,
  };
}

/**
 * Brightness multiplier for a sign at a given time. Always in [0, 1].
 * `calm` keeps the sign readable and almost steady for reduced-motion users.
 */
export function flickerLevel(profile, time, calm = false) {
  const { type, phase, seed, speed } = profile;
  if (calm) {
    switch (type) {
      case 'breathe':
        return clamp01(0.86 + 0.08 * Math.sin(time * 0.8 * speed + phase));
      case 'buzz':
        return clamp01(0.94 + 0.03 * Math.sin(time * 2.1 + phase));
      case 'stutter':
        return clamp01(0.92 + 0.04 * Math.sin(time * 1.1 + phase));
      case 'dying':
        return clamp01(0.7 + 0.06 * Math.sin(time * 0.7 + phase));
      case 'pulse':
        return clamp01(0.86 + 0.08 * Math.sin(time * 0.9 * speed + phase));
      default:
        return 1;
    }
  }

  switch (type) {
    case 'breathe':
      return clamp01(0.75 + 0.25 * (0.5 + 0.5 * Math.sin(time * 1.15 * speed + phase)));
    case 'buzz': {
      const ripple = 0.08 * Math.sin(time * 57 * speed + seed);
      const hum = 0.06 * Math.sin(time * 23.1 * speed + phase);
      const grit = 0.08 * (hashNumber(Math.floor(time * 16 * speed) + seed) - 0.5);
      return clamp01(0.86 + ripple + hum + grit);
    }
    case 'stutter': {
      const rate = 2.6 * speed + 0.5;
      const bucket = Math.floor(time * rate + seed);
      if (hashNumber(bucket * 1.37 + seed) > 0.72) {
        const jitter = 0.22 * hashNumber(Math.floor(time * 24) + bucket * 3.1);
        return clamp01(0.14 + jitter);
      }
      return clamp01(0.93 + 0.05 * Math.sin(time * 3.1 + phase));
    }
    case 'dying': {
      const period = 5.5 + 1.5 * hashNumber(seed * 0.73 + 4.2);
      const local = fract((time + seed * 0.37 + phase * 0.3) / period);
      if (local < 0.72) {
        return clamp01(0.06 + 0.05 * (0.5 + 0.5 * Math.sin(time * 1.3 + phase)));
      }
      const bucket = Math.floor(time * 14 + seed * 0.5);
      const dropout = hashNumber(bucket * 2.13 + seed) > 0.8 ? 0.3 : 1;
      return clamp01((0.78 + 0.22 * Math.sin(time * 41 + seed * 2.1)) * dropout);
    }
    case 'pulse': {
      const wave = 0.5 + 0.5 * Math.sin(time * 2.0 * speed + phase);
      return clamp01(0.64 + 0.36 * wave * wave);
    }
    case 'steady':
    default:
      return clamp01(0.92 + 0.06 * Math.sin(time * 0.6 * speed + phase));
  }
}

// ------------------------------------------------------------ puddle field

function hashCell(ix, iy, seed) {
  let h = Math.imul(ix | 0, 374761393) ^ Math.imul(iy | 0, 668265263) ^ Math.imul(seed | 0, 982451653);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function smooth(t) {
  return t * t * (3 - 2 * t);
}

/** Seamlessly periodic value noise: x and y are in lattice units, period wraps. */
function periodicValue(x, y, period, seed) {
  const px = ((x % period) + period) % period;
  const py = ((y % period) + period) % period;
  const x0 = Math.floor(px);
  const y0 = Math.floor(py);
  const fx = smooth(px - x0);
  const fy = smooth(py - y0);
  const x1 = (x0 + 1) % period;
  const y1 = (y0 + 1) % period;
  const a = hashCell(x0 % period, y0 % period, seed);
  const b = hashCell(x1, y0 % period, seed);
  const c = hashCell(x0 % period, y1, seed);
  const d = hashCell(x1, y1, seed);
  return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
}

/** Periodic fBm over unit-square coordinates u,v in [0,1). */
function periodicFbm(u, v, period, seed, octaves = 4) {
  let sum = 0;
  let amplitude = 0.5;
  let norm = 0;
  let freq = period;
  for (let i = 0; i < octaves; i += 1) {
    sum += amplitude * periodicValue(u * freq, v * freq, freq, seed + i * 131);
    norm += amplitude;
    amplitude *= 0.5;
    freq *= 2;
  }
  return sum / norm;
}

function seedNumber(seed) {
  let hash = 2166136261;
  const text = String(seed ?? '').trim().toLowerCase();
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function rawHeight(u, v, seed) {
  const warpX = periodicFbm(u + 0.17, v + 0.31, 3, seed + 11, 2) - 0.5;
  const warpZ = periodicFbm(u + 0.53, v + 0.07, 3, seed + 29, 2) - 0.5;
  const uu = fract(u + warpX * 0.085);
  const vv = fract(v + warpZ * 0.085);
  const broad = periodicFbm(uu, vv, 4, seed + 1, 4);
  const detail = periodicFbm(uu, vv, 9, seed + 57, 3);
  return broad * 0.66 + detail * 0.34;
}

/**
 * Generate a tileable RGBA puddle field.
 * R: puddle height (thresholded in the road shader)
 * G: roughness variation
 * B,A: height-gradient normal X,Y (0.5 = neutral)
 */
export function createPuddleField(seed, size = 256) {
  const dim = Math.max(8, Math.round(size));
  const data = new Uint8Array(dim * dim * 4);
  const seedA = seedNumber(seed);
  const heights = new Float32Array(dim * dim);
  for (let y = 0; y < dim; y += 1) {
    for (let x = 0; x < dim; x += 1) {
      heights[y * dim + x] = rawHeight(x / dim, y / dim, seedA);
    }
  }
  for (let y = 0; y < dim; y += 1) {
    const up = ((y - 1 + dim) % dim) * dim;
    const down = ((y + 1) % dim) * dim;
    const row = y * dim;
    for (let x = 0; x < dim; x += 1) {
      const left = (x - 1 + dim) % dim;
      const right = (x + 1) % dim;
      const u = x / dim;
      const v = y / dim;
      const height = heights[row + x];
      const rough = periodicFbm(u + 0.41, v + 0.23, 7, seedA + 211, 3);
      const dx = heights[row + right] - heights[row + left];
      const dz = heights[down + x] - heights[up + x];
      const offset = (row + x) * 4;
      data[offset] = Math.round(clamp01(height) * 255);
      data[offset + 1] = Math.round(clamp01(rough) * 255);
      data[offset + 2] = Math.round(clamp01(0.5 + dx * 5.2) * 255);
      data[offset + 3] = Math.round(clamp01(0.5 + dz * 5.2) * 255);
    }
  }
  return { size: dim, data };
}

/** Fraction of texels whose puddle height is above `threshold` (0..1). */
export function puddleCoverage(field, threshold = 0.56) {
  const { data, size } = field;
  let count = 0;
  for (let i = 0; i < size * size; i += 1) {
    if (data[i * 4] / 255 > threshold) count += 1;
  }
  return count / (size * size);
}

// ------------------------------------------------------------ adaptive quality

/**
 * Next internal render scale after a measurement window. Slow devices step
 * down harder so they reach the 0.67 floor within a few seconds, not a minute.
 */
export function nextRenderScale(renderScale, avgMs) {
  if (!(avgMs > 18.5) || renderScale <= 0.67) return renderScale;
  const drop = avgMs > 34 ? 0.2 : avgMs > 24 ? 0.12 : 0.06;
  return Math.max(0.67, Math.round((renderScale - drop) * 100) / 100);
}

/** Recover resolution gently once frames are comfortably under budget. */
export function recoverRenderScale(renderScale, avgMs) {
  if (!(avgMs < 13.2) || renderScale >= 1) return renderScale;
  return Math.min(1, Math.round((renderScale + 0.05) * 100) / 100);
}

// ------------------------------------------------------------ seeded colour scripts

const MOODS = [
  {
    skyTop: '#04050e',
    skyMid: '#0d0b26',
    horizon: '#2a1744',
    glow: '#ff4f9a',
    fog: '#241a3f',
    primary: '#ff4fa3',
    secondary: '#45e3ff',
    fogDensity: 0.016,
  },
  {
    skyTop: '#03090f',
    skyMid: '#081c26',
    horizon: '#123544',
    glow: '#49dcff',
    fog: '#15303b',
    primary: '#45e3ff',
    secondary: '#ffb238',
    fogDensity: 0.017,
  },
  {
    skyTop: '#03050b',
    skyMid: '#081021',
    horizon: '#1b1838',
    glow: '#ff5b4d',
    fog: '#141a30',
    primary: '#ff5b4d',
    secondary: '#b07cff',
    fogDensity: 0.015,
  },
  {
    skyTop: '#08050d',
    skyMid: '#1a0b1d',
    horizon: '#3a1730',
    glow: '#ffb238',
    fog: '#2a1628',
    primary: '#ffb238',
    secondary: '#ff4fa3',
    fogDensity: 0.018,
  },
  {
    skyTop: '#020a0c',
    skyMid: '#072024',
    horizon: '#113b3a',
    glow: '#6dff9e',
    fog: '#11302f',
    primary: '#6dff9e',
    secondary: '#45e3ff',
    fogDensity: 0.016,
  },
  {
    skyTop: '#06040f',
    skyMid: '#130b2a',
    horizon: '#321a4c',
    glow: '#b07cff',
    fog: '#25183f',
    primary: '#b07cff',
    secondary: '#ff4fa3',
    fogDensity: 0.015,
  },
];

const SEED_MOOD = {
  rain: 0,
  neon: 5,
  harbor: 1,
  midnight: 2,
  seoul: 0,
  tokyo: 5,
  lagoon: 4,
  ember: 3,
  velvet: 5,
  orbit: 1,
};

/** Deterministic colour script for a seed. Known seeds map to curated moods. */
export function moodForSeed(seed) {
  const key = String(seed ?? '').trim().toLowerCase() || 'rain';
  const index = Object.prototype.hasOwnProperty.call(SEED_MOOD, key) ? SEED_MOOD[key] : seedNumber(key) % MOODS.length;
  return { ...MOODS[index] };
}
