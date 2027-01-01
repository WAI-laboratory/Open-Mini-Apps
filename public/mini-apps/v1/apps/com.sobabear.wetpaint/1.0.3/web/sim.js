/**
 * Wet Paint simulation. Pure arrays, no DOM: water spreads through the paper,
 * carries suspended pigment with it, and evaporates while pigment settles into
 * the fibres. Settled pigment can be lifted again by a wet brush.
 *
 * The grid is 216 × 288 cells (3:4 paper). One step is a fixed 1/60 s tick so
 * the simulation behaves the same on 60 Hz and 120 Hz screens.
 */

import {
  ABSORB, CONC_MAX, EXP_LUT, LUT_STEP, PAPER_RGB, PIGMENT_COUNT, WATER_MAX,
} from './pigment.js';

export const SIM_W = 216;
export const SIM_H = 288;
export const PAPER_SEED = 20261229;

export const BRUSH_MIN = 3;
export const BRUSH_MAX = 22;
export const BRUSH_DEFAULT = 10;

const DIFFUSION = 0.18; // share of the water difference that crosses an edge per step
const MAX_FLUX = 0.22;
const EVAP = 0.00055; // free water lost per step: a fresh stroke stays workable for about five seconds
const SETTLE = 0.0042; // suspended pigment that settles each step
const LIFT = 0.3; // share of settled pigment a wet touch dissolves
const WET_EPS = 0.0012;
const DRY_AT = 0.0005;

function hash2(x, y, seed) {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(seed | 0, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967295;
}

function vnoise(x, y, seed) {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const fx = x - xi;
  const fy = y - yi;
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);
  const a = hash2(xi, yi, seed);
  const b = hash2(xi + 1, yi, seed);
  const c = hash2(xi, yi + 1, seed);
  const d = hash2(xi + 1, yi + 1, seed);
  return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
}

/** Paper tooth in −1..1: broad absorbency, clumps, and per-cell speckle. */
export function makeGrain(w, h, seed) {
  const grain = new Float32Array(w * h);
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const broad = vnoise(x * 0.055, y * 0.055, seed);
      const clumps = vnoise(x * 0.19, y * 0.19, seed + 17);
      const speck = hash2(x, y, seed + 31);
      grain[y * w + x] = (0.45 * broad + 0.3 * clumps + 0.25 * speck) * 2 - 1;
    }
  }
  return grain;
}

export function createState(w = SIM_W, h = SIM_H, seed = PAPER_SEED) {
  const n = w * h;
  return {
    w,
    h,
    seed,
    water: new Float32Array(n),
    wet: Array.from({ length: PIGMENT_COUNT }, () => new Float32Array(n)),
    dry: Array.from({ length: PIGMENT_COUNT }, () => new Float32Array(n)),
    grain: makeGrain(w, h, seed),
  };
}

/** Saved brush settings; repairs anything missing or out of range. */
export function cleanSettings(raw) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const pigment =
    Number.isInteger(r.pigment) && r.pigment >= 0 && r.pigment < PIGMENT_COUNT ? r.pigment : 0;
  const brush = Number.isFinite(r.brush)
    ? Math.min(BRUSH_MAX, Math.max(BRUSH_MIN, Math.round(r.brush)))
    : BRUSH_DEFAULT;
  const tool = r.tool === 'water' ? 'water' : 'paint';
  return { pigment, brush, tool };
}

/**
 * One brush dab at cell coordinates (x, y). `pigment` is a pigment index or −1
 * for water only. Water re-dissolves settled pigment under the brush; pigment
 * joins the wet film. Falls off softly so edges have a ragged paper tooth.
 */
export function stamp(state, { x, y, radius, pigment = -1, amount = 0, water = 0 }) {
  const { w, h, water: film, wet, dry, grain } = state;
  const r = Math.max(0.5, radius);
  const r2 = r * r;
  const x0 = Math.max(0, Math.floor(x - r));
  const x1 = Math.min(w - 1, Math.ceil(x + r));
  const y0 = Math.max(0, Math.floor(y - r));
  const y1 = Math.min(h - 1, Math.ceil(y + r));
  const lifts = water > 0;
  const adds = pigment >= 0 && amount > 0;
  for (let cy = y0; cy <= y1; cy += 1) {
    const dy = cy + 0.5 - y;
    for (let cx = x0; cx <= x1; cx += 1) {
      const dx = cx + 0.5 - x;
      const d2 = dx * dx + dy * dy;
      if (d2 >= r2) continue;
      const i = cy * w + cx;
      const t = 1 - d2 / r2;
      const edge = t * 1.45 < 1 ? t * 1.45 : 1;
      const soft = edge * edge * (3 - 2 * edge);
      const fall = soft * (0.84 + 0.16 * (grain[i] * 0.5 + 0.5));
      if (lifts) {
        const add = water * fall;
        const lift = Math.min(1, LIFT * fall * Math.min(1, add * 3));
        if (lift > 0) {
          for (let p = 0; p < PIGMENT_COUNT; p += 1) {
            const dryP = dry[p];
            const moved = dryP[i] * lift;
            if (moved > 0) {
              dryP[i] -= moved;
              wet[p][i] += moved;
            }
          }
        }
        const next = film[i] + add;
        film[i] = next > WATER_MAX ? WATER_MAX : next;
      }
      if (adds) {
        const target = wet[pigment];
        const next = target[i] + amount * fall;
        target[i] = next > CONC_MAX ? CONC_MAX : next;
      }
    }
  }
}

function settleCell(state, i, amount) {
  const { wet, dry } = state;
  for (let p = 0; p < PIGMENT_COUNT; p += 1) {
    const wetP = wet[p];
    const carried = wetP[i];
    if (carried <= 0) continue;
    const moved = carried * amount;
    const nextDry = dry[p][i] + moved;
    dry[p][i] = nextDry > CONC_MAX ? CONC_MAX : nextDry;
    wetP[i] = carried - moved;
  }
}

/** Advances the simulation by one 1/60 s tick. Returns whether anything is wet. */
export function step(state) {
  const { w, h, water, wet, dry, grain } = state;
  const n = w * h;
  let active = false;

  // 1. Evaporate, settle suspended pigment, and re-check what is still wet.
  for (let y = 0; y < h; y += 1) {
    const row = y * w;
    for (let x = 0; x < w; x += 1) {
      const i = row + x;
      const wi = water[i];
      if (wi > 0) {
        const next = wi - EVAP * (0.8 + 0.4 * (grain[i] * 0.5 + 0.5));
        if (next <= DRY_AT) {
          water[i] = 0;
          for (let p = 0; p < PIGMENT_COUNT; p += 1) {
            const wetP = wet[p];
            const carried = wetP[i];
            if (carried > 0) {
              const sum = dry[p][i] + carried;
              dry[p][i] = sum > CONC_MAX ? CONC_MAX : sum;
              wetP[i] = 0;
            }
          }
        } else {
          water[i] = next;
          // Pigment pools along the rim of a drying wash, which leaves the soft
          // dark edge watercolor is known for.
          let rim = 0;
          if (x > 0 && water[i - 1] < WET_EPS) rim += 1;
          if (x < w - 1 && water[i + 1] < WET_EPS) rim += 1;
          if (y > 0 && water[i - w] < WET_EPS) rim += 1;
          if (y < h - 1 && water[i + w] < WET_EPS) rim += 1;
          const dryness = 1 - Math.min(1, next / 0.28);
          settleCell(state, i, SETTLE + dryness * 0.04 + rim * 0.11);
          active = true;
        }
      } else {
        // Water already gone: anything still suspended settles at once.
        let lingering = false;
        for (let p = 0; p < PIGMENT_COUNT; p += 1) {
          const wetP = wet[p];
          const carried = wetP[i];
          if (carried > 0) {
            const sum = dry[p][i] + carried;
            dry[p][i] = sum > CONC_MAX ? CONC_MAX : sum;
            wetP[i] = 0;
          }
          if (wetP[i] > 0) lingering = true;
        }
        if (lingering) active = true;
      }
    }
  }

  if (!active) return false;

  // 2. Exchange water and suspended pigment across every edge. Flux carries
  // pigment at the local concentration, so nothing is created or lost.
  for (let y = 0; y < h; y += 1) {
    const row = y * w;
    for (let x = 0; x < w - 1; x += 1) {
      const i = row + x;
      const j = i + 1;
      const wi = water[i];
      const wj = water[j];
      if (wi < WET_EPS && wj < WET_EPS) continue;
      let flux = DIFFUSION * (wi - wj);
      if (flux > MAX_FLUX) flux = MAX_FLUX;
      else if (flux < -MAX_FLUX) flux = -MAX_FLUX;
      if (flux > 0) {
        if (flux > wi) flux = wi;
      } else if (flux < 0) {
        if (-flux > wj) flux = -wj;
      }
      if (flux === 0) continue;
      water[i] = wi - flux;
      water[j] = wj + flux;
      const denom = wi + wj + 0.02;
      for (let p = 0; p < PIGMENT_COUNT; p += 1) {
        const arr = wet[p];
        const a = arr[i];
        const b = arr[j];
        let moved = (flux * (a + b)) / denom;
        if (moved > 0) {
          if (moved > a) moved = a;
        } else if (moved < -b) {
          moved = -b;
        }
        if (moved !== 0) {
          arr[i] = a - moved;
          arr[j] = b + moved;
        }
      }
    }
  }
  for (let y = 0; y < h - 1; y += 1) {
    const row = y * w;
    for (let x = 0; x < w; x += 1) {
      const i = row + x;
      const j = i + w;
      const wi = water[i];
      const wj = water[j];
      if (wi < WET_EPS && wj < WET_EPS) continue;
      let flux = DIFFUSION * (wi - wj);
      if (flux > MAX_FLUX) flux = MAX_FLUX;
      else if (flux < -MAX_FLUX) flux = -MAX_FLUX;
      if (flux > 0) {
        if (flux > wi) flux = wi;
      } else if (flux < 0) {
        if (-flux > wj) flux = -wj;
      }
      if (flux === 0) continue;
      water[i] = wi - flux;
      water[j] = wj + flux;
      const denom = wi + wj + 0.02;
      for (let p = 0; p < PIGMENT_COUNT; p += 1) {
        const arr = wet[p];
        const a = arr[i];
        const b = arr[j];
        let moved = (flux * (a + b)) / denom;
        if (moved > 0) {
          if (moved > a) moved = a;
        } else if (moved < -b) {
          moved = -b;
        }
        if (moved !== 0) {
          arr[i] = a - moved;
          arr[j] = b + moved;
        }
      }
    }
  }
  return true;
}

/** Whether any free water or suspended pigment is left to settle. */
export function isActive(state) {
  const { water, wet } = state;
  for (let i = 0; i < water.length; i += 1) {
    if (water[i] > 0) return true;
    for (let p = 0; p < PIGMENT_COUNT; p += 1) {
      if (wet[p][i] > 0) return true;
    }
  }
  return false;
}

/** Fast-forwards drying: every suspended pigment settles and the film vanishes. */
export function dryAll(state) {
  const { water, wet, dry } = state;
  for (let i = 0; i < water.length; i += 1) {
    water[i] = 0;
    for (let p = 0; p < PIGMENT_COUNT; p += 1) {
      const carried = wet[p][i];
      if (carried > 0) {
        const sum = dry[p][i] + carried;
        dry[p][i] = sum > CONC_MAX ? CONC_MAX : sum;
        wet[p][i] = 0;
      }
    }
  }
}

/** Removes every pigment and drop of water from the sheet. */
export function clearSheet(state) {
  state.water.fill(0);
  for (let p = 0; p < PIGMENT_COUNT; p += 1) {
    state.wet[p].fill(0);
    state.dry[p].fill(0);
  }
}

/** RGBA bytes (length w * h * 4) for the current sheet. */
export function render(state, out) {
  const { water, wet, dry, grain } = state;
  const n = state.w * state.h;
  const inv = 1 / LUT_STEP;
  const maxIndex = EXP_LUT.length - 1;
  for (let i = 0; i < n; i += 1) {
    const g = grain[i];
    const wi = water[i];
    const wetFilm = wi > 0.02 ? wi * 0.045 : 0;
    const filmShade = wi > 0.02 ? 1 - 0.05 * Math.min(1, wi) : 1;
    const tooth = 1 + 0.05 * g;
    const speck = g > 0 ? 0.14 * g : 0;
    const granulation = 1 + 0.42 * g;
    const o = i * 4;
    for (let channel = 0; channel < 3; channel += 1) {
      const absorb = ABSORB[channel];
      let density = wetFilm;
      for (let p = 0; p < PIGMENT_COUNT; p += 1) {
        density += (dry[p][i] + wet[p][i]) * absorb[p];
      }
      density *= granulation;
      let index = (density * inv) | 0;
      if (index > maxIndex) index = maxIndex;
      const reflectance = EXP_LUT[index];
      let value = PAPER_RGB[channel] * tooth * reflectance;
      value *= 1 - speck * (1 - reflectance);
      value *= filmShade;
      out[o + channel] = value < 0 ? 0 : value > 255 ? 255 : value;
    }
    out[o + 3] = 255;
  }
}

const toByte = (value) => {
  const scaled = Math.round(value * 255);
  return scaled < 0 ? 0 : scaled > 255 ? 255 : scaled;
};

/** Compact bytes for the store: one byte per water cell and per wet/dry pigment. */
export function encodeState(state) {
  const n = state.w * state.h;
  const bytes = new Uint8Array(12 + n * (1 + 2 * PIGMENT_COUNT));
  const view = new DataView(bytes.buffer);
  view.setUint8(0, 1);
  view.setUint8(1, PIGMENT_COUNT);
  view.setUint16(2, state.w, true);
  view.setUint16(4, state.h, true);
  view.setUint32(6, state.seed >>> 0, true);
  let o = 12;
  for (let i = 0; i < n; i += 1) bytes[o + i] = toByte(state.water[i] / WATER_MAX);
  o += n;
  for (let p = 0; p < PIGMENT_COUNT; p += 1) {
    const wetP = state.wet[p];
    for (let i = 0; i < n; i += 1) bytes[o + i] = toByte(wetP[i] / CONC_MAX);
    o += n;
  }
  for (let p = 0; p < PIGMENT_COUNT; p += 1) {
    const dryP = state.dry[p];
    for (let i = 0; i < n; i += 1) bytes[o + i] = toByte(dryP[i] / CONC_MAX);
    o += n;
  }
  return bytes;
}

/** Reads bytes from encodeState; returns null when they do not fit this build. */
export function decodeState(bytes) {
  if (!(bytes instanceof Uint8Array) || bytes.length < 12) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint8(0) !== 1 || view.getUint8(1) !== PIGMENT_COUNT) return null;
  const w = view.getUint16(2, true);
  const h = view.getUint16(4, true);
  if (w !== SIM_W || h !== SIM_H) return null;
  const seed = view.getUint32(6, true);
  const n = w * h;
  if (bytes.length !== 12 + n * (1 + 2 * PIGMENT_COUNT)) return null;
  const state = createState(w, h, seed);
  const waterScale = WATER_MAX / 255;
  const concScale = CONC_MAX / 255;
  let o = 12;
  for (let i = 0; i < n; i += 1) state.water[i] = bytes[o + i] * waterScale;
  o += n;
  for (let p = 0; p < PIGMENT_COUNT; p += 1) {
    const wetP = state.wet[p];
    for (let i = 0; i < n; i += 1) wetP[i] = bytes[o + i] * concScale;
    o += n;
  }
  for (let p = 0; p < PIGMENT_COUNT; p += 1) {
    const dryP = state.dry[p];
    for (let i = 0; i < n; i += 1) dryP[i] = bytes[o + i] * concScale;
    o += n;
  }
  return state;
}

/** In-memory copy of the wet and dry layers, for undo. */
export function snapshot(state) {
  return {
    water: state.water.slice(),
    wet: state.wet.map((layer) => layer.slice()),
    dry: state.dry.map((layer) => layer.slice()),
  };
}

export function restore(state, snap) {
  state.water.set(snap.water);
  for (let p = 0; p < PIGMENT_COUNT; p += 1) {
    state.wet[p].set(snap.wet[p]);
    state.dry[p].set(snap.dry[p]);
  }
}
