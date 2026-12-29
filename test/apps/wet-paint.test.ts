import {
  ABSORB,
  PIGMENTS,
  PIGMENT_COUNT,
  PAPER_RGB,
  mixColor,
} from '../../apps/wet-paint/src/pigment.js';
import {
  BRUSH_DEFAULT,
  BRUSH_MAX,
  BRUSH_MIN,
  SIM_H,
  SIM_W,
  cleanSettings,
  clearSheet,
  createState,
  decodeState,
  dryAll,
  encodeState,
  isActive,
  render,
  restore,
  snapshot,
  stamp,
  step,
} from '../../apps/wet-paint/src/sim.js';
import { postcardFilename } from '../../apps/wet-paint/src/export.js';
import { STRINGS } from '../../apps/wet-paint/src/strings.js';

const YELLOW = 0;
const ROSE = 1;
const BLUE = 2;
const INK = 3;

describe('Wet Paint pigment mixing', () => {
  test('blank paper shows the paper color', () => {
    expect(mixColor([0, 0, 0, 0])).toEqual(PAPER_RGB);
  });

  test('yellow and blue make a green that is greener than either alone', () => {
    const mixed = mixColor([1, 0, 1, 0]);
    const yellow = mixColor([1, 0, 0, 0]);
    const blue = mixColor([0, 0, 1, 0]);
    expect(mixed[1]).toBeGreaterThan(mixed[0]);
    expect(mixed[1]).toBeGreaterThan(mixed[2]);
    expect(mixed[1]).toBeGreaterThan(yellow[1] * 0.5);
    expect(mixed[0]).toBeLessThan(yellow[0]);
    expect(mixed[2]).toBeLessThan(blue[2]);
  });

  test('rose and blue lean violet, and all three together turn dark and warm', () => {
    const violet = mixColor([0, 1, 1, 0]);
    expect(violet[2]).toBeGreaterThan(violet[1]);
    const muddy = mixColor([1, 1, 1, 0]);
    expect(muddy[0]).toBeLessThan(120);
    expect(muddy[1]).toBeLessThan(90);
    expect(muddy[2]).toBeLessThan(90);
    expect(muddy[0]).toBeGreaterThan(muddy[1]);
  });

  test('more pigment is darker and wet paper is a touch darker than dry paper', () => {
    const light = mixColor([0.5, 0, 0, 0]);
    const dark = mixColor([2, 0, 0, 0]);
    expect(dark[2]).toBeLessThan(light[2]);
    const wet = mixColor([0, 0, 0, 0], PAPER_RGB, 1);
    expect(wet[0]).toBeLessThan(PAPER_RGB[0]);
    expect(wet[0]).toBeGreaterThan(PAPER_RGB[0] - 20);
  });

  test('the palette has four distinct pigments with three-channel absorbance', () => {
    expect(PIGMENT_COUNT).toBe(4);
    expect(new Set(PIGMENTS.map((p: any) => p.id)).size).toBe(4);
    for (const channel of ABSORB) {
      expect(channel).toHaveLength(PIGMENT_COUNT);
      for (const value of channel) expect(value).toBeGreaterThan(0);
    }
  });
});

describe('Wet Paint settings', () => {
  test('cleanSettings repairs missing and out-of-range values', () => {
    expect(cleanSettings(null)).toEqual({ pigment: 0, brush: BRUSH_DEFAULT, tool: 'paint' });
    expect(cleanSettings({ pigment: 9, brush: 999, tool: 'spray' })).toEqual({
      pigment: 0,
      brush: BRUSH_MAX,
      tool: 'paint',
    });
    expect(cleanSettings({ pigment: 2, brush: 1, tool: 'water' })).toEqual({
      pigment: 2,
      brush: BRUSH_MIN,
      tool: 'water',
    });
    expect(cleanSettings({ pigment: 1.5, brush: 'big' }).pigment).toBe(0);
  });
});

describe('Wet Paint painting and simulation', () => {
  const small = () => createState(24, 24, 7);

  test('a dab wets cells inside the brush and leaves the rest blank', () => {
    const state = small();
    stamp(state, { x: 12, y: 12, radius: 3, pigment: ROSE, amount: 1.5, water: 0.8 });
    expect(state.wet[ROSE][12 * 24 + 12]).toBeGreaterThan(0);
    expect(state.water[12 * 24 + 12]).toBeGreaterThan(0);
    expect(state.wet[YELLOW][12 * 24 + 12]).toBe(0);
    expect(state.water[0]).toBe(0);
    expect(state.wet[ROSE][0]).toBe(0);
    expect(isActive(state)).toBe(true);
  });

  test('water re-dissolves settled pigment under the brush', () => {
    const state = small();
    stamp(state, { x: 12, y: 12, radius: 3, pigment: BLUE, amount: 2, water: 0.8 });
    dryAll(state);
    expect(state.wet[BLUE][12 * 24 + 12]).toBe(0);
    expect(state.dry[BLUE][12 * 24 + 12]).toBeGreaterThan(0);
    const settled = state.dry[BLUE][12 * 24 + 12];
    stamp(state, { x: 12, y: 12, radius: 3, pigment: -1, amount: 0, water: 0.4 });
    expect(state.wet[BLUE][12 * 24 + 12]).toBeGreaterThan(0);
    expect(state.dry[BLUE][12 * 24 + 12]).toBeLessThan(settled);
    expect(state.dry[BLUE][12 * 24 + 12] + state.wet[BLUE][12 * 24 + 12]).toBeCloseTo(settled, 5);
  });

  test('wet paint spreads to neighboring cells without losing mass', () => {
    const state = small();
    stamp(state, { x: 12, y: 12, radius: 3, pigment: YELLOW, amount: 2, water: 1 });
    const before = state.water.reduce((sum: number, v: number) => sum + v, 0);
    const pigmentBefore = state.wet[YELLOW].reduce((sum: number, v: number) => sum + v, 0);
    const ringIndex = 12 * 24 + 17;
    expect(state.water[ringIndex]).toBe(0);
    for (let i = 0; i < 12; i += 1) step(state);
    expect(state.water[ringIndex]).toBeGreaterThan(0);
    const after = state.water.reduce((sum: number, v: number) => sum + v, 0);
    const pigmentAfter = state.wet[YELLOW].reduce((sum: number, v: number) => sum + v, 0)
      + state.dry[YELLOW].reduce((sum: number, v: number) => sum + v, 0);
    expect(after).toBeLessThanOrEqual(before + 1e-4);
    expect(after).toBeGreaterThan(before * 0.8);
    expect(pigmentAfter).toBeGreaterThan(pigmentBefore * 0.98);
    expect(pigmentAfter).toBeLessThanOrEqual(pigmentBefore * 1.02);
  });

  test('water eventually dries, settles pigment, and stops the simulation', () => {
    const state = small();
    stamp(state, { x: 12, y: 12, radius: 3, pigment: INK, amount: 2, water: 0.6 });
    let active = true;
    let ticks = 0;
    while (active && ticks < 5000) {
      active = step(state);
      ticks += 1;
    }
    expect(active).toBe(false);
    expect(ticks).toBeGreaterThan(50);
    expect(ticks).toBeLessThan(5000);
    expect(state.water.reduce((sum: number, v: number) => sum + v, 0)).toBe(0);
    for (let p = 0; p < PIGMENT_COUNT; p += 1) {
      expect(state.wet[p].reduce((sum: number, v: number) => sum + v, 0)).toBe(0);
    }
    expect(state.dry[INK][12 * 24 + 12]).toBeGreaterThan(0);
    expect(isActive(state)).toBe(false);
    expect(step(state)).toBe(false);
  });

  test('dryAll settles everything at once and clearSheet empties the page', () => {
    const state = small();
    stamp(state, { x: 8, y: 8, radius: 4, pigment: ROSE, amount: 2, water: 1 });
    dryAll(state);
    expect(state.water.reduce((sum: number, v: number) => sum + v, 0)).toBe(0);
    expect(state.dry[ROSE][8 * 24 + 8]).toBeGreaterThan(0);
    expect(isActive(state)).toBe(false);
    clearSheet(state);
    expect(state.dry[ROSE].reduce((sum: number, v: number) => sum + v, 0)).toBe(0);
  });

  test('dry pigment is capped so repeated layers stay in range', () => {
    const state = small();
    for (let i = 0; i < 30; i += 1) {
      stamp(state, { x: 12, y: 12, radius: 3, pigment: BLUE, amount: 3, water: 0.5 });
      dryAll(state);
    }
    expect(state.dry[BLUE][12 * 24 + 12]).toBeLessThanOrEqual(5);
    expect(state.dry[BLUE][12 * 24 + 12]).toBeGreaterThan(4.5);
  });
});

describe('Wet Paint rendering', () => {
  test('render fills RGBA pixels: blank paper is light, dry paint is darker', () => {
    const state = createState(20, 20, 3);
    state.grain.fill(0);
    const blank = new Uint8ClampedArray(20 * 20 * 4);
    render(state, blank);
    expect(blank[3]).toBe(255);
    expect(blank[0]).toBe(PAPER_RGB[0]);
    state.dry[INK][5 * 20 + 5] = 3;
    const painted = new Uint8ClampedArray(20 * 20 * 4);
    render(state, painted);
    const at = (5 * 20 + 5) * 4;
    expect(painted[at]).toBeLessThan(blank[0] - 60);
    expect(painted[at + 3]).toBe(255);
    const far = (19 * 20 + 19) * 4;
    expect(painted[far]).toBe(blank[far]);
  });
});

describe('Wet Paint saved sheet', () => {
  test('encodeState and decodeState round-trip a painting', () => {
    const state = createState(SIM_W, SIM_H);
    stamp(state, { x: 80, y: 100, radius: 12, pigment: ROSE, amount: 1.8, water: 0.9 });
    stamp(state, { x: 100, y: 130, radius: 10, pigment: BLUE, amount: 1.2, water: 0.8 });
    for (let i = 0; i < 30; i += 1) step(state);
    const bytes = encodeState(state);
    expect(bytes).toBeInstanceOf(Uint8Array);
    const decoded = decodeState(bytes);
    expect(decoded).not.toBeNull();
    expect(decoded.w).toBe(SIM_W);
    expect(decoded.h).toBe(SIM_H);
    let maxDelta = 0;
    for (let i = 0; i < state.water.length; i += 1) {
      maxDelta = Math.max(maxDelta, Math.abs(state.water[i] - decoded.water[i]));
    }
    for (let p = 0; p < PIGMENT_COUNT; p += 1) {
      for (let i = 0; i < state.water.length; i += 1) {
        maxDelta = Math.max(maxDelta, Math.abs(state.dry[p][i] - decoded.dry[p][i]));
        maxDelta = Math.max(maxDelta, Math.abs(state.wet[p][i] - decoded.wet[p][i]));
      }
    }
    expect(maxDelta).toBeLessThan(0.022);
  });

  test('decodeState rejects wrong sizes, versions and junk', () => {
    expect(decodeState(null)).toBeNull();
    expect(decodeState(new Uint8Array(4))).toBeNull();
    const bytes = encodeState(createState(SIM_W, SIM_H));
    expect(decodeState(bytes.subarray(0, bytes.length - 10))).toBeNull();
    const wrongVersion = bytes.slice();
    wrongVersion[0] = 2;
    expect(decodeState(wrongVersion)).toBeNull();
    const wrongSize = bytes.slice();
    wrongSize[2] = 10;
    expect(decodeState(wrongSize)).toBeNull();
  });

  test('snapshot and restore undo a stroke', () => {
    const state = createState(16, 16, 5);
    const snap = snapshot(state);
    stamp(state, { x: 8, y: 8, radius: 4, pigment: YELLOW, amount: 2, water: 1 });
    expect(state.wet[YELLOW].some((v: number) => v > 0)).toBe(true);
    restore(state, snap);
    expect(state.water.every((v: number) => v === 0)).toBe(true);
    expect(state.wet[YELLOW].every((v: number) => v === 0)).toBe(true);
  });
});

describe('Wet Paint metadata and export', () => {
  test('postcardFilename stamps the date and minute', () => {
    expect(postcardFilename(new Date(2026, 11, 29, 17, 30))).toBe('wet-paint-2026-12-29-1730.jpg');
    expect(postcardFilename(new Date(2027, 0, 3, 9, 5))).toBe('wet-paint-2027-01-03-0905.jpg');
  });

  test('strings cover both languages and every pigment has a name', () => {
    const en = Object.keys(STRINGS.en).sort();
    const ko = Object.keys(STRINGS.ko).sort();
    expect(ko).toEqual(en);
    for (const key of en) {
      expect(STRINGS.en[key]).toBeTruthy();
      expect(STRINGS.ko[key]).toBeTruthy();
    }
    for (const pigment of PIGMENTS as any[]) {
      expect((STRINGS.en as any)[pigment.nameKey]).toBeTruthy();
      expect((STRINGS.ko as any)[pigment.nameKey]).toBeTruthy();
    }
  });
});
