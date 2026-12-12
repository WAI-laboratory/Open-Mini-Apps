/**
 * Small, seedable PRNG (mulberry32) used by the whole simulation. It is fast,
 * has 32 bits of state and is deterministic across devices. Render-only color
 * variation never touches this stream, so the same seed and the same input
 * sequence always produce the same world.
 */

export function createRng(seed = 1) {
  let state = (Number(seed) >>> 0) || 0x9e3779b9;
  const next = () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  next.state = () => state >>> 0;
  next.restore = (value) => {
    state = (Number(value) >>> 0) || 0x9e3779b9;
  };
  return next;
}

/** Stable pseudo-random byte for a cell, used only for visual variation. */
export function cellNoise(index, salt = 0) {
  let h = Math.imul((index | 0) ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul((salt | 0) + 1, 0xc2b2ae35);
  h ^= h >>> 13;
  h = Math.imul(h, 0x27d4eb2f);
  h ^= h >>> 16;
  return h & 255;
}
