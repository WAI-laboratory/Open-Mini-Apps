/**
 * Deterministic pseudo-random generator carried over from UNDERRUN
 * (Copyright (c) 2018 Dominic Szablewski, MIT License).
 *
 * Level generation must draw the same sequence of numbers as the original
 * game so the three sector maps keep their exact floor patterns and spawns.
 */
export function createRng(seed = 0xbadc0ffe) {
  let high = 0;
  let low = 0;

  function reseed(nextSeed) {
    const value = nextSeed | 0;
    high = value || 0xbadc0ffe;
    low = value ^ 0x49616e42;
  }

  function step() {
    high = ((high << 16) + (high >> 16) + low) & 0xffffffff;
    low = (low + high) & 0xffffffff;
    return high >>> 0;
  }

  reseed(seed);

  return {
    reseed,
    /** Integer in [min, max], matching the original random_int(). */
    int(min, max) {
      const n = step() / 0xffffffff;
      return (min + n * (max - min + 1)) | 0;
    },
    /** Float in [0, 1). */
    float() {
      return step() / 0x100000000;
    },
    pick(array) {
      return array[this.int(0, array.length - 1)];
    },
  };
}
