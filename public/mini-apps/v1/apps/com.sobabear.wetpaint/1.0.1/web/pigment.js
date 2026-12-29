/**
 * Wet Paint pigment and paper color math. Pure functions, no DOM.
 *
 * Pigments mix the way real washes do, by absorbing light: each pigment has an
 * absorbance per channel, concentrations add, and what reaches the eye is the
 * paper multiplied by the remaining light (Beer–Lambert). Yellow and blue
 * make green, rose and blue make violet, and all three together make a warm
 * dark brown, so the palette behaves like a small paint box.
 */

export const PIGMENTS = [
  { id: 'yellow', nameKey: 'pigYellow', swatch: '#E6B81C', absorb: [0.03, 0.05, 1.1] },
  { id: 'rose', nameKey: 'pigRose', swatch: '#C93A63', absorb: [0.1, 1.25, 0.5] },
  { id: 'blue', nameKey: 'pigBlue', swatch: '#2F58B5', absorb: [1.15, 0.45, 0.06] },
  { id: 'ink', nameKey: 'pigInk', swatch: '#3B3D46', absorb: [0.85, 0.82, 0.78] },
];

export const PIGMENT_COUNT = PIGMENTS.length;

/** Warm cotton paper; a different value per channel so washes feel sunny. */
export const PAPER_RGB = [249, 245, 236];
export const PAPER_CSS = '#f9f5ec';

export const WATER_MAX = 1.25;
export const CONC_MAX = 5;

/** Absorbance laid out channel-first: ABSORB[channel][pigment]. */
export const ABSORB = [0, 1, 2].map((channel) => PIGMENTS.map((pigment) => pigment.absorb[channel]));

// A lookup table for exp(-d) keeps the per-cell shading loop free of Math.exp.
export const LUT_STEP = 1 / 64;
export const LUT_MAX = 8;
export const EXP_LUT = (() => {
  const size = Math.ceil(LUT_MAX / LUT_STEP) + 1;
  const table = new Float32Array(size);
  for (let i = 0; i < size; i += 1) table[i] = Math.exp(-i * LUT_STEP);
  return table;
})();

const clampByte = (value) => (value < 0 ? 0 : value > 255 ? 255 : Math.round(value));

/**
 * The color of a cell for a concentration per pigment (same order as PIGMENTS)
 * on paper. `water` is the free water film (0–1.25); a wet film darkens the
 * paper slightly, as wet paper does.
 */
export function mixColor(concentrations, paper = PAPER_RGB, water = 0) {
  const film = water > 0.02 ? Math.min(1, water) * 0.045 : 0;
  return [0, 1, 2].map((channel) => {
    let density = film;
    for (let p = 0; p < PIGMENT_COUNT; p += 1) {
      const c = Number(concentrations[p]) || 0;
      density += c * ABSORB[channel][p];
    }
    const reflectance = Math.exp(-density);
    return clampByte(paper[channel] * reflectance);
  });
}
