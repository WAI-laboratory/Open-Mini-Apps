/**
 * Seeded random numbers. The whole simulation draws from one generator whose
 * 32-bit state is saved with the world, so a seed plus the same interventions
 * replays the same history.
 */

/** Turns a seed string into a 32-bit unsigned integer. */
export function hashSeed(value) {
  const text = String(value == null ? '' : value);
  let h = 2166136261 >>> 0;
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

/** Mulberry32. Returns a new state and a value in [0, 1). */
export function nextRandom(state) {
  const s = (state + 0x6d2b79f5) >>> 0;
  let t = s;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return { state: s, value: ((t ^ (t >>> 14)) >>> 0) / 4294967296 };
}

/** A tiny random source around one mutable 32-bit state. */
export class Rng {
  constructor(state = 1) {
    this.state = state >>> 0 || 1;
  }

  /** @returns {number} in [0, 1) */
  next() {
    const { state, value } = nextRandom(this.state);
    this.state = state;
    return value;
  }

  /** Integer in [min, max] inclusive. */
  int(min, max) {
    if (max <= min) return min;
    return min + Math.floor(this.next() * (max - min + 1));
  }

  /** Float in [min, max). */
  range(min, max) {
    return min + this.next() * (max - min);
  }

  chance(probability) {
    return this.next() < probability;
  }

  pick(list) {
    if (!list || !list.length) return undefined;
    return list[Math.floor(this.next() * list.length)];
  }

  /** Weighted pick. `weight(item)` or parallel weights. */
  weighted(list, weight) {
    let total = 0;
    for (const item of list) total += Math.max(0, weight(item));
    if (total <= 0) return this.pick(list);
    let roll = this.next() * total;
    for (const item of list) {
      roll -= Math.max(0, weight(item));
      if (roll <= 0) return item;
    }
    return list[list.length - 1];
  }

  shuffle(list) {
    for (let i = list.length - 1; i > 0; i -= 1) {
      const j = Math.floor(this.next() * (i + 1));
      const value = list[i];
      list[i] = list[j];
      list[j] = value;
    }
    return list;
  }
}

/**
 * Stateless value noise helpers. Lattice values come from a hash of the seed
 * and coordinates, so generation does not depend on sample order.
 */
function hash2(seed, x, y) {
  let h = (seed ^ Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263)) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

const smooth = (t) => t * t * (3 - 2 * t);

/** Value noise in [0, 1). */
export function valueNoise(seed, x, y) {
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = smooth(x - x0);
  const fy = smooth(y - y0);
  const a = hash2(seed, x0, y0);
  const b = hash2(seed, x0 + 1, y0);
  const c = hash2(seed, x0, y0 + 1);
  const d = hash2(seed, x0 + 1, y0 + 1);
  return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
}

/** Fractal value noise in [0, 1). */
export function fbm(seed, x, y, octaves = 4, lacunarity = 2, gain = 0.5) {
  let amplitude = 1;
  let frequency = 1;
  let sum = 0;
  let norm = 0;
  for (let i = 0; i < octaves; i += 1) {
    sum += amplitude * valueNoise(seed + i * 1013, x * frequency, y * frequency);
    norm += amplitude;
    amplitude *= gain;
    frequency *= lacunarity;
  }
  return sum / norm;
}

/** Ridged noise, good for mountain chains. */
export function ridged(seed, x, y, octaves = 4) {
  let amplitude = 1;
  let frequency = 1;
  let sum = 0;
  let norm = 0;
  for (let i = 0; i < octaves; i += 1) {
    const n = 1 - Math.abs(valueNoise(seed + i * 373, x * frequency, y * frequency) * 2 - 1);
    sum += amplitude * n * n;
    norm += amplitude;
    amplitude *= 0.5;
    frequency *= 2.07;
  }
  return sum / norm;
}
