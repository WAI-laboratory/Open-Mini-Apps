/**
 * Pocket Evolution — deterministic random numbers.
 *
 * Every simulation decision draws from this generator, so a seed plus the same
 * user actions always produces the same living world. The state is a single
 * uint32 and is saved with the world, which lets a reloaded world continue
 * exactly where it stopped. Rendering effects use their own throwaway numbers
 * and never touch this state.
 */

const TWO_PI = Math.PI * 2;

/** FNV-1a over a string, with an xorshift finish so short names still spread. */
export function seedFromText(value) {
  const text = String(value == null ? '' : value);
  let hash = 2166136261 >>> 0;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 16777619) >>> 0;
  }
  hash ^= hash >>> 16;
  hash = Math.imul(hash, 0x7feb352d) >>> 0;
  hash ^= hash >>> 15;
  hash = Math.imul(hash, 0x846ca68b) >>> 0;
  hash ^= hash >>> 16;
  return hash >>> 0;
}

export function createRng(seed = 1) {
  const initial = (Number.isFinite(seed) ? seed : seedFromText(seed)) >>> 0;
  let state = initial || 0x9e3779b9;

  const rng = {
    seed: initial,

    /** Uniform [0, 1). */
    next() {
      state = (state + 0x6d2b79f5) >>> 0;
      let t = state;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    },

    /** Integer in [0, count). */
    int(count) {
      const n = Math.floor(count);
      if (n <= 0) return 0;
      return Math.floor(rng.next() * n);
    },

    range(min, max) {
      return min + rng.next() * (max - min);
    },

    chance(probability) {
      return rng.next() < probability;
    },

    /** Roughly normal, without keeping a second cached uniform. */
    gaussian() {
      const u = Math.max(1e-7, rng.next());
      const v = rng.next();
      return Math.sqrt(-2 * Math.log(u)) * Math.cos(TWO_PI * v);
    },

    pick(list) {
      return list.length ? list[rng.int(list.length)] : undefined;
    },

    shuffle(list) {
      for (let i = list.length - 1; i > 0; i -= 1) {
        const j = rng.int(i + 1);
        const value = list[i];
        list[i] = list[j];
        list[j] = value;
      }
      return list;
    },

    angle() {
      return rng.next() * TWO_PI;
    },

    /** A child stream, useful for isolated decisions without advancing this one. */
    fork(salt = 0) {
      return createRng((state ^ Math.imul((salt + 1) >>> 0, 0x85ebca6b)) >>> 0);
    },

    getState() {
      return state >>> 0;
    },

    setState(value) {
      const next = Number(value) >>> 0;
      state = next || 0x9e3779b9;
    },

    clone() {
      const copy = createRng(rng.seed);
      copy.setState(state);
      return copy;
    },
  };

  return rng;
}
