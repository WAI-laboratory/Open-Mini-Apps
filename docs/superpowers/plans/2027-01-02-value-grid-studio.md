# Value & Grid Studio Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build and verify the offline Value & Grid Studio mini-app (`apps/value-grid/`): one reference photo → value study, canvas-scaled labelled grid and extracted palette, with PNG export.

**Architecture:** Pure DOM-free modules (`values.js`, `grid.js`, `palette.js`, `settings.js`) hold the math and are unit-tested in Jest. `app.js` owns settings persistence (`openStore`), the in-memory working canvas (long edge ≤ 1600 px), the Runtime 4 native bridge with browser fallbacks, the three tab views and PNG export. `sample.js` draws a deterministic sample reference. All UI copy is in `strings.js` for 11 locales.

**Tech Stack:** Plain ES modules, kit (`./kit/kit.js`, `./kit/store.js`), Canvas 2D, Runtime 4 bridge (`media.pick`, `media.read`, `files.export`) with `<input type="file">` / download fallback, Jest + Puppeteer.

**Spec:** `docs/superpowers/specs/2027-01-01-value-grid-studio-design.md`

## Global Constraints

- Change only `apps/value-grid/` and `test/apps/value-grid*.test.ts`. Never touch `kit/`, `contract/`, `tools/`, `releases.json`, `public/mini-apps/` or the shared browser test files. Do not publish; leave `status: "draft"` and commit locally only.
- Plain ES modules, no frameworks/bundlers. No inline scripts/handlers, `eval`, iframes, remote assets or root-absolute paths. No network (`network: []`, `offline: "full"`).
- Manifest: `id: "com.sobabear.value-grid"`, `slug: "value-grid"`, `category: "utilities"`, `runtime: 4`, `hosts: ["snapnote-ios", "openminiapp-android"]`, `minimumHostVersion: "8.14.2"`, `hostVersions: { "snapnote-ios": "8.14.2", "openminiapp-android": "1.3.0" }`, `permissions: ["media.pick", "media.read", "files.export"]`, `ageRating: "4+"`, `icon: { "symbol": "square.grid.2x2", "tint": "#9A4A1E" }`.
- Photo stays in memory only, longest edge ≤ 1600 px; never stored or sent. Settings only in `openStore({ schema: 1, keys: ["settings"] })`.
- `strings.js` and manifest localized fields cover all 11 locales (`en`, `ko`, `ja`, `zh-Hans`, `zh-Hant`, `fr`, `es`, `pt-BR`, `ru`, `nl`, `ar`) with matching keys/placeholders. English is US spelling; defaults follow `host.measurementSystem` (`us` → in, 8 × 10, 4 columns; else cm, 30 × 40, 6 columns). Call `host.ready()` after first render. Every native call checks `window.SnapnoteMiniApp?.capabilities` and has a browser fallback. Package budget < 1 MiB.

## Review Focus

- Extreme photo aspect ratios / very large photos: working size is capped at 1600 px without upscaling, grid rows clamp 1–40, palette still extracts without crashing.
- Invalid or out-of-range canvas dimension input and unit conversion near limits: inline error, last valid grid stays, conversion clamps to target limits.
- Cancelled, denied or failing photo picker and undecodable photos: keep the previous photo (or empty state), show a localized error, never crash.
- Empty / 1-pixel / all-transparent pixel arrays and single-color images: no NaN, no division by zero, valid palette rows/shares.
- PNG export over the 9 MiB host limit: retries at smaller long edges (1200, 900) before reporting failure; oversized bytes are never sent to `files.export`.

---

### Task 1: Scaffold app and value posterize math

**Files:**
- Create: `apps/value-grid/` via scaffold, then `apps/value-grid/src/values.js`
- Test: `test/apps/value-grid.test.ts`

**Interfaces:**
- Produces (in `src/values.js`):
  - `srgbToLinear(byte: number): number`
  - `lstarFromRgb(r: number, g: number, b: number): number` (0–100)
  - `rgbFromLstar(lstar: number): number` (0–255 gray byte)
  - `bandForLstar(lstar: number, steps: number): number` (0…steps-1, clamped)
  - `valueGray(band: number, steps: number): number`
  - `bandShares(bands: ArrayLike<number>, steps: number): number[]` (fractions summing to 1; zeros array for empty input)
  - `percentShares(shares: number[]): number[]` (integer percentages using largest-remainder, ties by lowest index, sum exactly 100; zeros input → zeros)
  - `fitWithin(width: number, height: number, maxEdge: number): { width: number; height: number } | null` (no upscale, preserves aspect, min 1)
  - `posterizeRgba(rgba: Uint8ClampedArray, width: number, height: number, steps: number, squint?: number): { data: Uint8ClampedArray; shares: number[] }` — steps clamped 2–8; squint 0–10 applies two passes of a separable box blur to the L* buffer with edge clamping (radius ≈ `round(squint * max(width, height) * 0.0015)`, 0 when squint is 0), then quantizes to equal L* bands with band-midpoint grays; returns new RGBA data and band shares.

- [ ] **Step 1: Scaffold the app**

Run: `npm run miniapps -- new value-grid --id com.sobabear.value-grid --name "Value & Grid Studio"`
Expected: creates `apps/value-grid/` with template `miniapp.json`, `icon.svg`, `src/{index.html,app.js,app.css,strings.js}`.

- [ ] **Step 2: Write failing tests for values math** in `test/apps/value-grid.test.ts`

```ts
import {
  bandForLstar, bandShares, fitWithin, lstarFromRgb, percentShares,
  posterizeRgba, rgbFromLstar, srgbToLinear, valueGray,
} from '../../apps/value-grid/src/values.js';

test('L* endpoints and gray round trip', () => {
  expect(srgbToLinear(0)).toBe(0);
  expect(srgbToLinear(255)).toBeCloseTo(1, 6);
  expect(lstarFromRgb(0, 0, 0)).toBe(0);
  expect(lstarFromRgb(255, 255, 255)).toBeCloseTo(100, 4);
  expect(lstarFromRgb(128, 128, 128)).toBeCloseTo(53.585, 2);
  expect(rgbFromLstar(0)).toBe(0);
  expect(rgbFromLstar(100)).toBe(255);
  expect(Math.abs(rgbFromLstar(50) - 119)).toBeLessThanOrEqual(1);
  expect(lstarFromRgb(valueGray(0, 2), valueGray(0, 2), valueGray(0, 2))).toBeCloseTo(25, 0);
  expect(lstarFromRgb(valueGray(1, 2), valueGray(1, 2), valueGray(1, 2))).toBeCloseTo(75, 0);
});
test('bands clamp and shares are exact', () => {
  expect(bandForLstar(0, 4)).toBe(0);
  expect(bandForLstar(24.9, 4)).toBe(0);
  expect(bandForLstar(25, 4)).toBe(1);
  expect(bandForLstar(100, 4)).toBe(3);
  expect(bandShares([0, 0, 1, 1], 2)).toEqual([0.5, 0.5]);
  expect(bandShares([], 3)).toEqual([0, 0, 0]);
  expect(percentShares([1 / 3, 1 / 3, 1 / 3])).toEqual([34, 33, 33]);
  expect(percentShares([1 / 3, 1 / 3, 1 / 3]).reduce((a, b) => a + b, 0)).toBe(100);
});
test('posterizeRgba produces neutral grays and shares', () => {
  const rgba = new Uint8ClampedArray(4 * 4 * 4); // 4 pixels
  [0, 128, 255, 255].forEach((v, i) => rgba.set([v, v, v, 255], i * 4));
  const out = posterizeRgba(rgba, 4, 1, 2);
  expect(out.data).toHaveLength(16);
  for (let i = 0; i < 4; i += 1) {
    expect(out.data[i * 4]).toBe(out.data[i * 4 + 1]);
    expect(out.data[i * 4 + 1]).toBe(out.data[i * 4 + 2]);
  }
  expect(out.shares[0] + out.shares[1]).toBeCloseTo(1, 9);
});
test('squint blur spreads an isolated dark stripe into more dark share', () => {
  const w = 200, h = 10;
  const data = new Uint8ClampedArray(w * h * 4).fill(255);
  for (let y = 0; y < h; y += 1) for (let x = 90; x < 96; x += 1) data.set([0, 0, 0, 255], (y * w + x) * 4);
  const sharp = posterizeRgba(data, w, h, 2, 0);
  const blurred = posterizeRgba(data, w, h, 2, 10);
  expect(blurred.shares[0]).toBeGreaterThan(sharp.shares[0]);
  expect(blurred.shares[0] + blurred.shares[1]).toBeCloseTo(1, 9);
});
test('fitWithin caps large images without upscaling', () => {
  expect(fitWithin(3200, 1600, 1600)).toEqual({ width: 1600, height: 800 });
  expect(fitWithin(800, 4000, 1600)).toEqual({ width: 320, height: 1600 });
  expect(fitWithin(800, 600, 1600)).toEqual({ width: 800, height: 600 });
  expect(fitWithin(0, 100, 1600)).toBeNull();
  expect(fitWithin(100, 100, 0)).toBeNull();
});
```

- [ ] **Step 3: Run tests and confirm failure**

Run: `npx jest test/apps/value-grid.test.ts --runInBand`
Expected: FAIL because `apps/value-grid/src/values.js` is missing.

- [ ] **Step 4: Implement `apps/value-grid/src/values.js`**

Use standard CIE L\* constants (`Y > 216/24389` → `116·cbrt(Y) − 16`, else `(24389/27)·Y`), sRGB relative luminance `0.2126/0.7152/0.0722`, and sRGB companding thresholds `0.04045` / `0.0031308`. Build 256-entry lookup tables inside `posterizeRgba` for speed. Clamp `steps` to 2–8 and `squint` to 0–10. Blur only the L\* buffer with clamped edges.

- [ ] **Step 5: Run tests, then commit**

Run: `npx jest test/apps/value-grid.test.ts --runInBand` — PASS.
```bash
git add apps/value-grid test/apps/value-grid.test.ts
git commit -m "feat(value-grid): scaffold app and value posterize math"
```

---

### Task 2: Grid planning, dimension parsing and settings

**Files:**
- Create: `apps/value-grid/src/grid.js`, `apps/value-grid/src/settings.js`
- Test: append to `test/apps/value-grid.test.ts`

**Interfaces:**
- Produces (`grid.js`):
  - `DIMENSION_LIMITS = { cm: { min: 5, max: 500 }, in: { min: 2, max: 200 } }`
  - `gridPlan(width: number, height: number, columns: number): { columns: number; rows: number; cellWidth: number; cellHeight: number } | null` — null for non-finite/non-positive dims; `columns = clamp(round(columns), 2, 12)`; `rows = clamp(round(columns * height / width), 1, 40)`.
  - `cellLabel(column: number, row: number): string` — 0-based column/row → `A1`, `B1`, `C2`; support columns above 26 as AA, AB…; row index 0 → 1.
  - `parseDimension(raw: string, unit: 'cm' | 'in'): number | null` — trims, accepts comma decimal, finite and within `DIMENSION_LIMITS[unit]`, else null.
  - `convertDimension(value: number, from: 'cm' | 'in', to: 'cm' | 'in'): number` — ×/÷ 2.54 when units differ, rounds to 2 decimals, clamps to target limits.
  - `formatCompact(value: number, digits?: number): string` — max digits (default 2), trailing zeros stripped, `-0` → `0`.
- Produces (`settings.js`):
  - `defaultSettings(measurementSystem?: string): Settings` — `us` → `{ tab:'values', valueSteps:4, squint:0, unit:'in', canvasWidth:8, canvasHeight:10, gridColumns:4 }`; otherwise `unit:'cm', canvasWidth:30, canvasHeight:40, gridColumns:6`; same `tab/valueSteps/squint`.
  - `cleanSettings(raw: unknown, measurementSystem?: string): Settings` — tab in values/grid/palette else `values`; `valueSteps` integer clamped 2–8 else 4; `squint` integer clamped 0–10 else 0; valid `unit` else default unit; width/height finite within limits for that unit else defaults for that unit (30/40 cm, 8/10 in); `gridColumns` integer clamped 2–12 else 6 for cm / 4 for in.

- [ ] **Step 1: Append failing tests**

```ts
import { DIMENSION_LIMITS, cellLabel, convertDimension, formatCompact, gridPlan, parseDimension } from '../../apps/value-grid/src/grid.js';
import { cleanSettings, defaultSettings } from '../../apps/value-grid/src/settings.js';

test('gridPlan derives rows and cell sizes', () => {
  expect(gridPlan(30, 40, 6)).toEqual({ columns: 6, rows: 8, cellWidth: 5, cellHeight: 5 });
  expect(gridPlan(8, 10, 4)).toEqual({ columns: 4, rows: 5, cellWidth: 2, cellHeight: 2 });
  expect(gridPlan(30, 40, 99)).toMatchObject({ columns: 12 });
  expect(gridPlan(30, 40, 1)).toMatchObject({ columns: 2 });
  expect(gridPlan(30, 400, 6)?.rows).toBe(40);
  expect(gridPlan(0, 10, 4)).toBeNull();
  expect(gridPlan(10, NaN, 4)).toBeNull();
});
test('labels and dimensions', () => {
  expect(cellLabel(0, 0)).toBe('A1');
  expect(cellLabel(1, 0)).toBe('B1');
  expect(cellLabel(2, 1)).toBe('C2');
  expect(cellLabel(26, 0)).toBe('AA1');
  expect(parseDimension(' 20,5 ', 'cm')).toBe(20.5);
  expect(parseDimension('1', 'in')).toBeNull();
  expect(parseDimension('501', 'cm')).toBeNull();
  expect(parseDimension('abc', 'cm')).toBeNull();
  expect(DIMENSION_LIMITS.cm.max).toBe(500);
  expect(convertDimension(8, 'in', 'cm')).toBe(20.32);
  expect(convertDimension(20.32, 'cm', 'in')).toBe(8);
  expect(convertDimension(200, 'in', 'cm')).toBe(500);
  expect(convertDimension(500, 'cm', 'in')).toBe(196.85);
  expect(formatCompact(2.0)).toBe('2');
  expect(formatCompact(2.5)).toBe('2.5');
  expect(formatCompact(1.3333)).toBe('1.33');
  expect(formatCompact(-0)).toBe('0');
});
test('settings defaults and repair', () => {
  expect(defaultSettings('us')).toEqual({ tab: 'values', valueSteps: 4, squint: 0, unit: 'in', canvasWidth: 8, canvasHeight: 10, gridColumns: 4 });
  expect(defaultSettings('metric')).toMatchObject({ unit: 'cm', canvasWidth: 30, canvasHeight: 40, gridColumns: 6 });
  for (const raw of [undefined, null, 'x', {}, { valueSteps: 99, squint: -4, unit: 'ft', canvasWidth: -1, gridColumns: 1 }]) {
    expect(cleanSettings(raw, 'us')).toEqual(defaultSettings('us'));
  }
  const saved = { tab: 'grid', valueSteps: 6, squint: 3, unit: 'cm', canvasWidth: 40, canvasHeight: 50, gridColumns: 8 };
  expect(cleanSettings(saved, 'us')).toEqual(saved);
  expect(cleanSettings({ unit: 'cm' }, 'us')).toMatchObject({ unit: 'cm', canvasWidth: 30, canvasHeight: 40, gridColumns: 6 });
  expect(cleanSettings({ valueSteps: 1, squint: 12, gridColumns: 99 }, 'us')).toMatchObject({ valueSteps: 2, squint: 10, gridColumns: 12 });
  expect(cleanSettings({ unit: 'in', canvasWidth: 500 }, 'us')).toMatchObject({ canvasWidth: 8, canvasHeight: 10 });
});
```

- [ ] **Step 2: Run tests to confirm failure**

Run: `npx jest test/apps/value-grid.test.ts --runInBand` — FAIL (modules missing).

- [ ] **Step 3: Implement `grid.js` and `settings.js`** per Interfaces above (no DOM, no kit imports).

- [ ] **Step 4: Run tests, then commit**

Run: `npx jest test/apps/value-grid.test.ts --runInBand` — PASS.
```bash
git add apps/value-grid/src/grid.js apps/value-grid/src/settings.js test/apps/value-grid.test.ts
git commit -m "feat(value-grid): add grid planning and settings math"
```

---

### Task 3: Palette extraction and temperature

**Files:**
- Create: `apps/value-grid/src/palette.js`
- Test: append to `test/apps/value-grid.test.ts`

**Interfaces:**
- Produces:
  - `hexFromRgb(r: number, g: number, b: number): string` — lowercase `#rrggbb`.
  - `temperatureOf(r: number, g: number, b: number): 'warm' | 'cool' | 'neutral'` — sRGB → OKLCH; chroma < 0.04 → `neutral`; hue in `[0, 115)` or `[330, 360)` → `warm`, else `cool`.
  - `extractPalette(rgba: ArrayLike<number>, maxColors?: number): Array<{ hex: string; r: number; g: number; b: number; share: number; lstar: number; temperature: 'warm' | 'cool' | 'neutral' }>` — ignores pixels with alpha < 128; deterministic median-cut into at most `maxColors` (default 6) boxes; average RGB per box rounded; share = box pixel count / opaque pixel count; sorted share descending (ties by hex); `[]` when no opaque pixels; imports `lstarFromRgb` from `./values.js`.

- [ ] **Step 1: Append failing tests**

```ts
import { extractPalette, hexFromRgb, temperatureOf } from '../../apps/value-grid/src/palette.js';

const rgbaPixels = (list: Array<[number, number, number, number?]>) => {
  const out = new Uint8ClampedArray(list.length * 4);
  list.forEach(([r, g, b, a = 255], i) => out.set([r, g, b, a], i * 4));
  return out;
};
test('hex and temperature classification', () => {
  expect(hexFromRgb(217, 74, 43)).toBe('#d94a2b');
  expect(hexFromRgb(0, 0, 0)).toBe('#000000');
  expect(temperatureOf(217, 74, 43)).toBe('warm');
  expect(temperatureOf(230, 162, 60)).toBe('warm');
  expect(temperatureOf(43, 95, 217)).toBe('cool');
  expect(temperatureOf(47, 163, 107)).toBe('cool');
  expect(temperatureOf(128, 128, 128)).toBe('neutral');
  expect(temperatureOf(138, 133, 127)).toBe('neutral');
});
test('extractPalette handles solid, weighted, quadrants, limits and empties', () => {
  const solid = extractPalette(new Uint8ClampedArray(64).fill(255), 6);
  expect(solid).toHaveLength(1);
  expect(solid[0]).toMatchObject({ hex: '#ffffff', share: 1 });
  expect(solid[0].lstar).toBeCloseTo(100, 3);

  const weighted = extractPalette(rgbaPixels([
    ...Array.from({ length: 3 }, () => [255, 0, 0] as [number, number, number]),
    [0, 0, 255],
  ]));
  expect(weighted).toHaveLength(2);
  expect(weighted.map((c) => c.hex)).toEqual(['#ff0000', '#0000ff']);
  expect(weighted.map((c) => c.share)).toEqual([0.75, 0.25]);

  const quad = rgbaPixels([
    ...Array.from({ length: 25 }, () => [255, 0, 0] as [number, number, number]),
    ...Array.from({ length: 25 }, () => [0, 255, 0] as [number, number, number]),
    ...Array.from({ length: 25 }, () => [0, 0, 255] as [number, number, number]),
    ...Array.from({ length: 25 }, () => [255, 255, 255] as [number, number, number]),
  ]);
  const four = extractPalette(quad);
  expect(four).toHaveLength(4);
  expect(four.every((c) => Math.abs(c.share - 0.25) < 1e-9)).toBe(true);
  expect(extractPalette(quad, 2)).toHaveLength(2);
  expect(extractPalette(quad, 2).reduce((sum, c) => sum + c.share, 0)).toBeCloseTo(1, 9);
  expect(JSON.stringify(extractPalette(quad))).toBe(JSON.stringify(extractPalette(quad)));

  expect(extractPalette(rgbaPixels([[255, 0, 0, 0], [0, 0, 0, 20]]))).toEqual([]);
  const one = extractPalette(rgbaPixels([[12, 34, 56]]));
  expect(one).toHaveLength(1);
  expect(one[0].share).toBe(1);
  expect(Number.isFinite(one[0].lstar)).toBe(true);
});
```

- [ ] **Step 2: Run tests to confirm failure**

Run: `npx jest test/apps/value-grid.test.ts --runInBand` — FAIL (module missing).

- [ ] **Step 3: Implement `palette.js`** (standard sRGB → linear → OKLab/OKLCH conversion; median-cut stores pixel indices, splits the box with the largest single-channel range at its median along that channel, stops at maxColors or when no box is splittable).

- [ ] **Step 4: Run tests, then commit**

Run: `npx jest test/apps/value-grid.test.ts --runInBand` — PASS.
```bash
git add apps/value-grid/src/palette.js test/apps/value-grid.test.ts
git commit -m "feat(value-grid): add palette extraction"
```

---

### Task 4: Shell, strings, sample photo, photo import and persistence

**Files:**
- Modify: `apps/value-grid/miniapp.json`, `apps/value-grid/icon.svg`, `apps/value-grid/src/index.html`, `apps/value-grid/src/app.js`, `apps/value-grid/src/app.css`, `apps/value-grid/src/strings.js`
- Create: `apps/value-grid/src/sample.js`
- Test: `test/apps/value-grid.browser.test.ts`, append strings parity test to `test/apps/value-grid.test.ts`

**Interfaces:**
- `sample.js`: `export function drawSample(ctx: CanvasRenderingContext2D, width: number, height: number): void` — deterministic procedural reference with warm sky/sun, cool shadows, layered dark/mid/light shapes and several distinct hues; no external assets or random state.
- `strings.js`: `export const STRINGS` with these keys in every locale (English values below; translate all 11, keep `{placeholders}`):
  `title` "Value & Grid Studio", `subtitle` "Value study, drawing grid and palette from one photo", `choosePhoto` "Choose photo", `trySample` "Try a sample", `privacyNote` "Your photo stays on this device and is never uploaded or saved.", `changePhoto` "Change photo", `sampleName` "Sample reference", `photoName` "Reference photo", `tabsLabel` "Study tool", `tabValues` "Values", `tabGrid` "Grid", `tabPalette` "Palette", `loadingPhoto` "Loading photo…", `pickFailed` "Couldn't open that photo. Try another one.", `pickUnsupported` "Choosing a photo isn't available here.", `valuesLabel` "Values", `stepsValue` "{n} values", `squintLabel` "Squint", `showOriginal` "Show original", `valueShareLabel` "Value share", `tapHint` "Tap the image to read a value.", `tapReadout` "L* {lstar} · step {step} of {steps}", `saveValueStudy` "Save value study", `canvasLabel` "Canvas", `widthLabel` "Width", `heightLabel` "Height", `unitCm` "cm", `unitIn` "in", `columnsLabel` "Grid columns", `columnsValue` "{n} columns", `gridSummary` "{columns} × {rows} grid · {cellWidth} × {cellHeight} {unit} cells", `gridNote` "The photo is divided into the same rows and columns as your canvas.", `invalidDimension` "Enter a value from {min} to {max} {unit}.", `saveGrid` "Save gridded photo", `paletteHint` "Tap a color to copy its HEX.", `copyAll` "Copy all", `copied` "Copied", `copyFailed` "Couldn't copy", `warm` "Warm", `cool` "Cool", `neutral` "Neutral", `paletteMeta` "L* {lstar} · {temperature}", `shareValue` "{percent}%", `copyHex` "Copy {hex}", `saved` "Saved {name}", `saveFailed` "Couldn't save the PNG.", `saveUnsupported` "Saving isn't available here."
- Browser DOM contracts (used by Tasks 4–8 tests): hidden file input `#photo-input`; empty state buttons `[data-action="pick"]` and `[data-action="sample"]`; loaded shell `.photo-bar` with `[data-action="change-photo"]`, `.photo-error[role="alert"]`, `.mk-segments` with 3 buttons (Values, Grid, Palette).
- Manifest set to the Global Constraints values (`network: []`, `offline: "full"`, `runtime: 4`, hosts/versions/permissions, `status: "draft"`); English metadata for now (Task 8 localizes all fields).
- App shell behavior: `openStore({ schema: 1, keys: ["settings"] })`, `settings = cleanSettings(await store.get("settings"), host.measurementSystem)`; photo state `null`; tabs update `settings.tab` and persist; sample click builds 1200×900 canvas via `drawSample`, normalizes with `fitWithin(..., 1600)`, sets photo; while decoding show `loadingPhoto` and disable pick/change controls; pick flow uses bridge when `capabilities.includes("media.pick")` (then `media.read({ file, maxEdge: 2048, format: "jpeg", quality: 90 })`, always `media.release({ file })` in `finally`), otherwise clicks `#photo-input`; browser change reads the file via object URL + `Image`, revokes URL, normalizes with `fitWithin`; cancel keeps current photo untouched; denied/unsupported/read/decode failures show localized text in `.photo-error` and keep the previous photo; after a successful load clear `.photo-error`. Save settings with `flushSave()` immediately for discrete changes and `queueSave()` (~150 ms debounce, flushed on `pagehide` and control `change` events) for sliders; browser tests wait ~250 ms before reload. Working canvas stored in memory only; tabs can render simple placeholders for now.

- [ ] **Step 1: Append failing strings parity test**

```ts
import { STRINGS } from '../../apps/value-grid/src/strings.js';
test('all 11 locales have the same keys and placeholders', () => {
  const locales = ['en', 'ko', 'ja', 'zh-Hans', 'zh-Hant', 'fr', 'es', 'pt-BR', 'ru', 'nl', 'ar'];
  expect(Object.keys(STRINGS).sort()).toEqual([...locales].sort());
  const keys = Object.keys(STRINGS.en).sort();
  const ph = (s: string) => (s.match(/\{\w+\}/g) || []).sort();
  for (const locale of locales) {
    const table = (STRINGS as Record<string, Record<string, string>>)[locale];
    expect(Object.keys(table).sort()).toEqual(keys);
    for (const key of keys) {
      expect(table[key].trim().length).toBeGreaterThan(0);
      expect(ph(table[key])).toEqual(ph(STRINGS.en[key]));
    }
  }
});
```

- [ ] **Step 2: Write failing browser test helpers and first tests** in `test/apps/value-grid.browser.test.ts`

Follow `test/apps/easing.browser.test.ts` structure (`MINIAPPS_BROWSER` guard, `createServer('value-grid')`, `beforeAll` launches Puppeteer, `afterAll` closes). Embed `TEST_PNG_BASE64` (a small valid PNG, e.g. 32×32 with colored quadrants) and helper `openPage(browser, url, { locale, width, scheme, bridge })` that stubs `navigator.clipboard.writeText` into `document.documentElement.dataset.copiedText` and, when `bridge` is given, injects `window.SnapnoteMiniApp` before load with `runtime: 4`, `capabilities: ['files.export', 'media.pick', 'media.read']`, `ready()`, `media.pick/read/release`, `files.export` (record calls in `window.__calls`, responses configurable by mode: ok / cancelled / error / read-error). Add these tests:

```ts
test('empty state loads the sample, switches tabs and keeps the photo out of storage', async () => {
  // pick + sample visible, privacy note present
  // click [data-action="sample"] -> .photo-bar visible, 3 segment buttons visible
  // click segment 2 (Grid) -> segment 2 aria-selected true
  // wait 200ms, reload -> empty state again (photo not restored) and Grid tab still selected
});
test('browser file input fallback loads an image', async () => {
  // set #photo-input.files from TEST_PNG_BASE64 via DataTransfer + change event
  // -> .photo-bar visible, sample label not shown, no .photo-error
});
test('native bridge pick/read/release loads a photo; cancel and failure keep state', async () => {
  // bridge ok: click [data-action="pick"] -> __calls has pick, read (file h1, maxEdge 2048), release (h1); .photo-bar visible
  // switch bridge pick to cancelled -> click change-photo -> photo still shown, no error
  // set pick to error -> click change-photo -> .photo-error non-empty, .photo-bar still shown
  // bridge read returns invalid image data -> .photo-error non-empty, previous photo still shown
  // browser file input with non-image bytes -> .photo-error visible, empty state kept
});
```

- [ ] **Step 3: Run tests to confirm failure**

Run: `npx jest test/apps/value-grid.test.ts --runInBand` and `MINIAPPS_BROWSER=1 npx jest test/apps/value-grid.browser.test.ts --runInBand`
Expected: FAIL (template strings/index/app missing, no shell/photo behavior).

- [ ] **Step 4: Implement shell**

Update `miniapp.json` (Global Constraints fields, English metadata, tags include `value study`, `notan`, `grid`, `drawing`, `painting`, `illustrator`, `palette`, `art`, `밸류`, `그리드`, `드로잉`, `팔레트`, `미술`), `icon.svg` (sienna rounded tile with a grid and a half-dark/half-light value motif), `index.html` (kit css, app css, `<main id="app" class="mk-app">`, hidden `#photo-input` with `accept="image/*"`), `strings.js` (all locales/keys), `app.css` (sienna `--accent: #9A4A1E`, dark-mode lighter accent like `#F0A57A`, card/canvas/swatch styles), `sample.js`, and `app.js` (store + settings, shell, sample, import pipeline, bridge helpers, `.photo-error`, `host.ready()` after first render). Use `segments` for the 3 tabs; active tab placeholder views have `.tab-panel[data-tab]`.

- [ ] **Step 5: Run JS + browser tests, then commit**

Run: `npx jest test/apps/value-grid.test.ts --runInBand` — PASS; `MINIAPPS_BROWSER=1 npx jest test/apps/value-grid.browser.test.ts --runInBand` — PASS.
```bash
git add apps/value-grid test/apps/value-grid.test.ts test/apps/value-grid.browser.test.ts
git commit -m "feat(value-grid): add shell, sample photo and bridge import"
```

---

### Task 5: Values tab, histogram, tap readout and PNG export

**Files:**
- Modify: `apps/value-grid/src/app.js`, `apps/value-grid/src/app.css`
- Test: append to `test/apps/value-grid.browser.test.ts`

**Interfaces:**
- Values view DOM contracts: `.values-canvas` (working dims, role img, localized aria-label), `[data-control="steps"]` range 2–8 step 1, `[data-control="squint"]` range 0–10 step 1, `[data-action="toggle-original"]` with `aria-pressed`, `.value-band` items (one per band, dark → light, each `.band-swatch` + percentage text from `percentShares`), `.value-readout[aria-live="polite"]` (initial `tapHint`, then `tapReadout`), `.save-button` with `data-action="save"` text `saveValueStudy`.
- Behavior: preview redraws on control change via `posterizeRgba(..., settings.valueSteps, settings.squint)` (processed canvas kept for export); toggle original draws the source canvas on `.values-canvas` (export still uses the processed study); pointerdown/click on `.values-canvas` maps client coords to working pixel, computes source `lstarFromRgb`, displays `tapReadout` with rounded L\* and `bandForLstar + 1` (reset to `tapHint` when a new photo loads); settings persisted (squint/steps/tab, `queueSave`/`flushSave`); controls update in place without rebuilding the view or losing focus.
- Export: `savePng(canvas, filename)` → PNG blob; if decoded size > 9 MiB retry at long edge 1200 then 900; if still too big show `saveFailed`; in host with `files.export` send base64 and toast `saved` with returned name; cancelled is silent; unsupported/error → localized failure toast; browser fallback creates `<a download>` and clicks it. Value study filename `value-study.png`.

- [ ] **Step 1: Append failing browser tests**

```ts
test('values tab posterizes, changes steps/squint, toggles original and reads L*', async () => {
  // click sample -> .values-canvas present, 4 .value-band, percentages sum to 100
  // canvas pixels are gray (r===g===b)
  // set steps range to 2 -> 2 .value-band; set to 8 -> 8 .value-band
  // toggle-original aria-pressed true -> canvas has at least one pixel with r !== g; false -> gray again
  // click canvas center -> .value-readout matches /L\* \d+ · step \d of \d+/
  // squint slider to 10 -> share text or canvas contents change
  // reload, click sample -> steps/squint values and band count restored
});
test('values save PNG uses files.export or browser download with retry over 9 MiB', async () => {
  // fake bridge: sample -> click .save-button -> __calls has export {name:'value-study.png', mimeType:'image/png', data starts 'iVBORw0KGgo'}
  // browser fallback (no bridge): stub HTMLAnchorElement.prototype.click -> dataset.downloaded records filename
  // oversized retry: on fake bridge page stub HTMLCanvasElement.prototype.toBlob to return >9MiB blob once then a small PNG blob; save -> toBlob called twice, one export sent, no saveFailed state
});
```

- [ ] **Step 2: Run browser tests to confirm failure**

Run: `MINIAPPS_BROWSER=1 npx jest test/apps/value-grid.browser.test.ts --runInBand` — FAIL (no values controls).

- [ ] **Step 3: Implement values view + `savePng`**

Add the values view renderer, in-place control handlers, tap handler (read source pixel via a 1×1 `getImageData` from the source canvas), rAF-throttled posterize redraw, histogram using `percentShares`, and `savePng` with the retry edges [canvas long edge, 1200, 900] (descending unique, never upscale). Add `app.css` styles for the preview card, controls, share bars and error states.

- [ ] **Step 4: Run tests, then commit**

Run: `MINIAPPS_BROWSER=1 npx jest test/apps/value-grid.browser.test.ts --runInBand` — PASS; `npx jest test/apps/value-grid.test.ts --runInBand` — PASS.
```bash
git add apps/value-grid/src/app.js apps/value-grid/src/app.css test/apps/value-grid.browser.test.ts
git commit -m "feat(value-grid): add values tab and PNG export"
```

---

### Task 6: Grid tab

**Files:**
- Modify: `apps/value-grid/src/app.js`, `apps/value-grid/src/app.css`
- Test: append to `test/apps/value-grid.browser.test.ts`

**Interfaces:**
- Grid view DOM contracts: `.grid-canvas` (working dims), `[data-control="canvas-width"]` and `[data-control="canvas-height"]` text inputs (`inputmode="decimal"`, `dir="ltr"`), `[data-unit="cm"]` / `[data-unit="in"]` unit buttons, `[data-control="columns"]` range 2–12 step 1, `.columns-value`, `.grid-summary`, `.dimension-error[role="alert"]`, `.save-button[data-action="save"]` text `saveGrid`.
- Behavior: summary `gridSummary` with `formatCompact` cell sizes and unit label (`unitCm`/`unitIn`); invalid dimension input shows `invalidDimension` (`min`, `max`, `unit` placeholders), sets `aria-invalid`, keeps the last valid summary/canvas; valid input updates settings, clears error, redraws summary and canvas; unit toggle converts width/height with `convertDimension`, updates inputs/summary/canvas, clears error; columns change updates settings/readout/summary/canvas. Overlay draws two-pass grid lines (dark under-stroke, light over-stroke) and rounded dark label badges with white `cellLabel(col, row)` text at the top-left of each cell on a working-resolution copy of the photo. Export filename `grid-study.png` through the shared `savePng`.

- [ ] **Step 1: Append failing browser tests**

```ts
test('grid tab plans the grid, validates dimensions and converts units', async () => {
  // en-US defaults after sample + segment 2: .grid-summary contains '4 × 5 grid' and '2 × 2 in cells'
  // set [data-control="columns"] to 6 -> summary matches /6 × 8 grid/
  // set canvas-width to 'abc' -> .dimension-error non-empty, aria-invalid true, summary unchanged
  // set canvas-width to '20' -> error cleared, summary matches /6 × 3 grid · 3\.33 × 3\.33 in cells/
  // click [data-unit="cm"] -> width input 50.8, height 25.4, summary ends in ' cm cells'
  // click [data-unit="in"] -> width 20, height 10
  // reload, click sample -> grid tab active and summary/settings restored
});
test('grid save exports a PNG through the bridge', async () => {
  // fake bridge + sample + segment 2 + click .save-button
  // -> __calls export name 'grid-study.png', mimeType 'image/png', base64 PNG signature
});
```

- [ ] **Step 2: Run browser tests to confirm failure**

Run: `MINIAPPS_BROWSER=1 npx jest test/apps/value-grid.browser.test.ts --runInBand` — FAIL (grid controls missing).

- [ ] **Step 3: Implement grid view** using `gridPlan`, `parseDimension`, `convertDimension`, `formatCompact`, `cellLabel` from `grid.js`; add CSS for dimension row, unit toggle, summary and note. Persist settings with `flushSave`/`queueSave`.

- [ ] **Step 4: Run tests, then commit**

Run: `MINIAPPS_BROWSER=1 npx jest test/apps/value-grid.browser.test.ts --runInBand` — PASS.
```bash
git add apps/value-grid/src/app.js apps/value-grid/src/app.css test/apps/value-grid.browser.test.ts
git commit -m "feat(value-grid): add grid tab"
```

---

### Task 7: Palette tab

**Files:**
- Modify: `apps/value-grid/src/app.js`, `apps/value-grid/src/app.css`
- Test: append to `test/apps/value-grid.browser.test.ts`

**Interfaces:**
- Palette view DOM contracts: `.palette-photo` canvas (original source drawn, working dims), `.palette-strip` with one swatch segment per color (`flex` proportional to share, background hex), `.palette-row` buttons (`data-hex` hex, `aria-label` `copyHex`), each with swatch, `.palette-hex`, `.palette-share` (percent via `percentShares`), `.palette-meta` (`paletteMeta` with rounded L\* and localized temperature); `[data-action="copy-all"]` button; no `.save-button` in this tab; `paletteHint` note.
- Behavior: palette computed by downscaling source to ≤ 96 px long edge via `fitWithin`, drawing to a temp canvas, `getImageData`, `extractPalette(data, 6)`; row click copies that hex (`copyText`, toast `copied`/`copyFailed`); Copy all copies hexes joined `, `.

- [ ] **Step 1: Append failing browser tests**

```ts
test('palette tab extracts swatches, shows share/value/temperature and copies HEX', async () => {
  // click sample + segment 3
  // .palette-row count between 2 and 6; each hex matches /^#[0-9a-f]{6}$/
  // displayed .palette-share percentages sum to 100
  // each .palette-meta matches /L\* \d+ · (Warm|Cool|Neutral)/
  // .palette-strip children count === .palette-row count; no .save-button
  // click first row -> copiedText === its data-hex; click copy-all -> copiedText === hexes.join(', ')
});
```

- [ ] **Step 2: Run browser tests to confirm failure**

Run: `MINIAPPS_BROWSER=1 npx jest test/apps/value-grid.browser.test.ts --runInBand` — FAIL (palette DOM missing).

- [ ] **Step 3: Implement palette view** using `extractPalette`, `percentShares` (from `values.js`) and kit `copyText`/`toast`; add CSS for strip, rows, swatches and meta text.

- [ ] **Step 4: Run tests, then commit**

Run: `MINIAPPS_BROWSER=1 npx jest test/apps/value-grid.browser.test.ts --runInBand` — PASS.
```bash
git add apps/value-grid/src/app.js apps/value-grid/src/app.css test/apps/value-grid.browser.test.ts
git commit -m "feat(value-grid): add palette tab"
```

---

### Task 8: Localization, screenshots and final verification

**Files:**
- Modify: `apps/value-grid/miniapp.json`, `apps/value-grid/src/strings.js`, `apps/value-grid/src/app.css` (polish)
- Create: `apps/value-grid/screenshots.js`, `apps/value-grid/screenshots/1-values-light.webp`, `2-grid-dark.webp`, `3-palette-light.webp`
- Test: add final layout/RTL test to `test/apps/value-grid.browser.test.ts`, add manifest-locale completeness assertion to `test/apps/value-grid.test.ts`

**Interfaces:**
- Manifest localized for all 11 locales:
  - `name`: en "Value & Grid Studio", ko "밸류·그리드 스튜디오" (translate others naturally, ≤ 30 chars each)
  - `subtitle`: en "Value study, drawing grid and palette from one photo"
  - `description` en: "Turn one reference photo into a value study, a drawing grid scaled to your canvas, and a color palette. Load a photo or try the sample: posterize it into 2–8 values, add a grid with A1 labels for the canvas size you are painting, and copy the dominant HEX colors. Everything runs on your device, and the photo is never uploaded or saved." (translate all locales)
  - `releaseNotes` en: "First release: value study, canvas-scaled drawing grid and palette from one photo."
  - `privacy.summary` en: "The photo you choose is processed on your device and is never uploaded or saved. Only your settings stay on this device."
- `screenshots.js`: exports `{ shots: [...] }` like `apps/easing/screenshots.js`: `1-values-light` (light; click sample, wait `.values-canvas`), `2-grid-dark` (dark; click sample, wait, click segment 2, wait `.grid-summary`), `3-palette-light` (light; click sample, wait, click segment 3, wait `.palette-row`).

- [ ] **Step 1: Add failing layout test**

```ts
test.each([
  { locale: 'en-US', width: 320 },
  { locale: 'ko-KR', width: 390 },
  { locale: 'ar', width: 320 },
])('fits the viewport on every tab at $width px ($locale)', async ({ locale, width }) => {
  // sample; check document scrollWidth - innerWidth <= 1
  // visit all 3 tabs; check overflow <= 1 on each; collect no console errors
});
```

- [ ] **Step 2: Run test, fix layout/CSS and complete localization**

Run: `MINIAPPS_BROWSER=1 npx jest test/apps/value-grid.browser.test.ts --runInBand` — confirm new test passes after CSS fixes (padding, flex-wrap, long labels, `dir="ltr"` inputs, swatch rows). Complete `miniapp.json` translations for all 11 locales; add a Jest check that `miniapp.json` fields `name`, `subtitle`, `description`, `releaseNotes` and `privacy.summary` have non-empty strings for all 11 locales; verify `npx jest test/apps/value-grid.test.ts --runInBand` passes.

- [ ] **Step 3: Create `screenshots.js` and render screenshots**

Run: `npm run miniapps -- screenshots value-grid`
Expected: writes the 3 `.webp` files. Open all three with the image reader and check light/dark, readable grid labels, histogram and palette rows; adjust `sample.js`/CSS/text sizes if any cut off or unreadable, rerun screenshots until they look right.

- [ ] **Step 4: Run full verification**

Run:
- `npx jest` (full suite passes)
- `npm run test:browser` (shared browser suites pass)
- `MINIAPPS_BROWSER=1 npx jest test/apps/value-grid.browser.test.ts --runInBand` (all app flows pass)
- `npm run miniapps -- build value-grid` (package < 1 MiB, no warnings)
- `npm run miniapps -- verify` (`verify: ok`; note about draft is expected)
- `git status --short` (only `apps/value-grid/` and `test/apps/value-grid*.test.ts` changes)

- [ ] **Step 5: Commit**

```bash
git add apps/value-grid test/apps/value-grid.test.ts test/apps/value-grid.browser.test.ts
git commit -m "chore(value-grid): localize, add screenshots and verify"
```
