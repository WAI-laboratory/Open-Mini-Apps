# Value & Grid Studio — design

**Date:** 2027-01-01
**Status:** awaiting approval
**App:** `apps/value-grid/` — **Value & Grid Studio** (`com.sobabear.value-grid`, slug `value-grid`)

## Intent and why

Painters, illustrators and art students prepare a reference photo before painting or drawing: they simplify it into a few values (value study / notan), overlay a grid matched to their real canvas so they can transfer the drawing, and read the main colors of the photo. Today these are separate mobile apps (Overgrid, Value Study, Paintsight, Color Study, PaintWell and others), most of which put the useful work behind subscriptions or cloud accounts.

Value & Grid Studio puts the three jobs in one small, private, offline mini-app. Open one reference photo, move between **Values**, **Grid** and **Palette** tabs, and save the result as a PNG. Nothing leaves the device.

The user chose the integrated three-tab approach over a two-tab version with a small palette strip and over separate mini-apps.

## Goals

- Load one reference photo from the host photo picker (browser: a normal file input) and keep it in memory only.
- **Values tab:** turn the photo into a perceptual grayscale posterized to 2–8 equal CIE L\* steps, with optional "squint" blur, a share bar per value step, an original toggle, and a tap readout of L\* and step.
- **Grid tab:** overlay a labelled grid (columns A, B, C…, rows 1, 2, 3…; cell labels A1, B1… from the top left) over the whole photo, sized from a real canvas width × height (cm or inches) and a column count, with the resulting row count and cell size shown.
- **Palette tab:** extract up to 6 dominant colors with share %, CIE L\* value and a warm / cool / neutral label; tap a swatch to copy HEX, and copy the whole palette as text.
- Save the value study or gridded photo as a PNG through the host save dialog (`files.export`), or a browser download on the web.
- A built-in procedural **sample reference** so the app is useful before a photo is picked and can be screenshotted and tested deterministically.
- All settings persist in `openStore`; the photo does not.
- Full 11-locale UI and manifest, light/dark appearance, 320 px width and RTL support.

## Non-goals

- No photo retouching, cropping or cropping UI. The whole photo is gridded in Grid; the canonical aspect is the reference photo's, not the canvas's.
- No paint-mixing recipes, pigment databases or outline/line-art tracing.
- No image upload, account, sync, AI analysis or network requests of any kind.
- No storing the reference photo in IndexedDB or localStorage.
- No palette PNG export in v1 (copy HEX text instead).
- No editing of the original photo; exports are new derived images.

## Anti-goals

- Not a generic filter camera or a painting toy. Every control must support the study/transfer job.
- Not a screen full of sliders: one preview, a few controls and one save action per tab.
- Never send photo pixels or metadata off the device.

## Constraints from this repository

- Only `apps/value-grid/` and `test/apps/value-grid*.test.ts` change during implementation. Do not touch `kit/`, `contract/`, `tools/`, `releases.json` or `public/mini-apps/`.
- Plain ES modules, no build step, no frameworks. No inline scripts/handlers, `eval`, iframes, remote assets or root-absolute paths. Strings live in `strings.js` for all 11 locales (`en`, `ko`, `ja`, `zh-Hans`, `zh-Hant`, `fr`, `es`, `pt-BR`, `ru`, `nl`, `ar`); `miniapp.json` is localized the same way. Call `host.ready()` after the first render.
- US first: default unit and canvas size follow `host.measurementSystem` (`us` → inches, `8 × 10 in`, 4 grid columns for 2 in squares; otherwise metric, `30 × 40 cm`, 6 grid columns for 5 cm squares). English uses US spelling and examples.
- Pure logic lives in DOM-free modules and is tested in Jest. Screenshots come from `apps/value-grid/screenshots.js`.

## Runtime and manifest

Photo import and PNG export need the native bridges, so the app uses the same Runtime 4 footprint as `apps/media-prep`:

```json
{
  "id": "com.sobabear.value-grid",
  "slug": "value-grid",
  "category": "utilities",
  "runtime": 4,
  "offline": "full",
  "network": [],
  "hosts": ["snapnote-ios", "openminiapp-android"],
  "minimumHostVersion": "8.14.2",
  "hostVersions": { "snapnote-ios": "8.14.2", "openminiapp-android": "1.3.0" },
  "permissions": ["media.pick", "media.read", "files.export"],
  "ageRating": "4+",
  "icon": { "symbol": "square.grid.2x2", "tint": "#9A4A1E" },
  "status": "draft"
}
```

- `media.pick({ types: ["image"], limit: 1 })` followed by `media.read({ file, maxEdge: 2048, format: "jpeg", quality: 90 })`. Always release the picked handle with `media.release` in a `finally` path.
- `files.export({ name, mimeType: "image/png", data })` for generated PNGs (base64, decoded limit 10 MiB).
- Check `window.SnapnoteMiniApp.capabilities` per operation, like `media-prep`. Browser fallback: hidden `<input type="file" accept="image/*">`, `createImageBitmap` / `Image` + `URL.createObjectURL`, and an `<a download>` for export. Show localized errors for denied / unsupported / error results and for undecodable images; a cancelled picker leaves the current photo untouched.
- v1 is offline only, no widget. Every photo operation stays on device; no photo bytes go to storage or network.

## Product design

### Entry and shared shell

- Header from `header(title, subtitle)`.
- Empty state: a short explanation, primary **Choose photo** button, secondary **Try a sample** button, and the privacy note ("Your photo stays on this device."). The sample button renders a deterministic in-code canvas illustration (no bundled image file, no external assets) with distinct dark/mid/light areas and warm/cool colors so all three tabs show something meaningful.
- After a photo is loaded (or the sample): a compact reference bar with the source label and a **Change photo** button, then `segments` for **Values**, **Grid**, **Palette**. Switching tabs keeps the same photo and settings.
- While decoding: a loading state and disabled actions. On failure: inline error, keep previous photo if any.
- No photo is persisted. Reloading starts at the empty state with saved settings restored.

### Shared photo pipeline

- Decode into an offscreen working canvas with the longest edge capped at **1600 px** (downscaled with high-quality smoothing); keep the source canvas and an RGB/L\* cache in memory. This resolution is used for preview, tap-reading, palette sampling and PNG export, so preview and export always agree.
- Source photo orientation is respected by browser/host decoding (`createImageBitmap` / `Image`).
- Export helper `savePng(canvas, filename)`:
  - `canvas.toBlob("image/png")`; if the PNG is larger than the 9 MiB export safety margin, re-render at a smaller long edge (1200, then 900) and retry.
  - In a host with `files.export`, send base64. In the browser, trigger a download.
  - Show a toast on success/failure; filename examples: `value-study.png`, `grid-study.png`.

### Values tab

- Preview canvas of the posterized study (fit within the card, `max-width: 100%`, `max-height` around 56vh, aspect preserved), with a pointer/tap readout line under it.
- Controls:
  - **Values** range 2–8 (integer, default 4) with a readout like "4 values".
  - **Squint** range 0–10 (integer, default 0). Applied as a canvas blur before computing values, scaled to the working image size (at most about 2% of the long edge at 10), so the preview shows simplified big shapes.
  - **Show original** toggle (button or chip with `aria-pressed`) swaps the preview to the source photo; export still saves the value study.
- Processing (pure module `values.js`):
  - sRGB 8-bit → linear via a 256-entry lookup table; relative luminance `Y = 0.2126 R + 0.7152 G + 0.0722 B`; CIE `L*` 0–100 using the standard piecewise cube-root formula.
  - Quantize into `N` equal L\* bands: `band = clamp(floor(L* / 100 * N), 0, N - 1)`, band 0 darkest. Output gray for a band is the sRGB gray whose L\* is the band midpoint `(band + 0.5) * 100 / N` (inverse CIE formula + sRGB companding), so steps look perceptually even.
  - Precompute channel/L\* lookup tables so re-rendering a 1600 px image is fast; throttle slider updates with `requestAnimationFrame`.
  - Preview updates on every control change; the same routine renders the export canvas.
- Value share: a compact list or stacked bar of the `N` bands (dark → light) showing each band's percentage of pixels (one decimal or whole percent) and its gray swatch; percentages sum to 100%. This is computed from the processed image (after blur).
- Tap readout: tapping/clicking the preview reads the source pixel under the pointer and shows `L* 42 · step 3 of 4` (step = `band + 1`, darkest = 1). Show the prompt "Tap the image to read a value." before the first tap; update an `aria-live="polite"` line. Reset on a new photo.
- **Save value study PNG** button.

### Grid tab

- Preview canvas of the photo with the grid overlay drawn at working resolution, scaled by CSS like the Values preview.
- Controls card:
  - Canvas width and height text inputs (`inputmode="decimal"`, `dir="ltr"`) and a **cm / in** unit toggle (`segments` or chips). Limits: cm 5–500, in 2–200; invalid input shows an inline error and keeps the last valid grid.
  - **Grid columns** range 2–12 (integer, default 4 for US inches / 6 for metric cm), readout `6 columns`.
  - Summary line: `6 × 8 grid · 5 × 5 cm cells`, plus a short note that the photo is divided into the same rows and columns as the canvas.
- `grid.js` rules:
  - `rows = clamp(round(columns * height / width), 1, 40)`; cell sizes `width / columns` and `height / rows` in the current unit, formatted cleanly (strip trailing zeros, up to 2 decimals).
  - The whole photo is covered; no cropping. Columns are labelled `A`, `B`, `C`… (columns are capped at 12) and rows `1`, `2`, `3`…; the label for a cell is column letter + row number (`A1`, `B1`, `C1` across the top row, `A2` below).
  - Unit conversion cm ↔ in (2.54) is a pure function; toggling converts the shown dimensions and rounds to 2 decimals.
- Drawing overlay: grid lines use a two-pass stroke (dark under-stroke, light over-stroke) for visibility on any photo; labels are small rounded dark translucent badges with white text in the top-left of each cell, sized relative to the cell. The same renderer draws preview and export.
- **Save gridded photo PNG** button.

### Palette tab

- Small original-photo preview (same working canvas, no overlays) so the palette sits next to its source.
- Proportional color strip (swatch widths by share) and a list of up to 6 rows. Each row: swatch, HEX, share %, and `L* {value} · {Warm|Cool|Neutral}`.
- Extraction (`palette.js`):
  - Downscale the source to at most 96 × 96 px for sampling (fast, deterministic).
  - Median-cut quantization: repeatedly split the box with the largest channel range at the channel median until at most 6 boxes or no box can split; average each box's pixels; share = box pixel count / total. Sort by share descending. Merge near-duplicate results only if trivial to do reliably; otherwise return boxes as is.
  - Compute L\* with the same values math. Temperature: convert the average RGB to OKLCH; chroma below 0.04 → **Neutral**; otherwise hue in `[0°, 115°)` or `[330°, 360°)` → **Warm**, else **Cool**. (Red/orange/yellow warm; green/cyan/blue/purple cool.)
- Tapping a row copies its HEX (`copyText`, toast "Copied"); **Copy all** copies the hexes separated by `, ` (e.g. `#aabbcc, #112233`). No palette image export in v1.

### Settings and persistence

`openStore({ schema: 1, keys: ["settings"] })`, key `settings`:

```js
{
  tab: "values",           // "values" | "grid" | "palette"
  valueSteps: 4,           // int 2..8
  squint: 0,               // int 0..10
  unit: "in",              // "cm" | "in" — default from host.measurementSystem
  canvasWidth: 8,          // default 8 in / 30 cm
  canvasHeight: 10,        // default 10 in / 40 cm
  gridColumns: 4           // default 4 in / 6 cm
}
```

- `cleanSettings(raw, defaults)` repairs missing/invalid fields with range checks; default unit/canvas/columns derive from `host.measurementSystem`.
- Save settings on discrete changes immediately and throttle continuous slider/drag changes (~150 ms, flushed on pointer/page end) with the same pattern as other apps. Never write the photo into the store.

### Localization and accessibility

- All visible text in `strings.js` with identical key sets and `{placeholders}` across all 11 locales (add a parity test as in `test/apps/easing.test.ts`). Manifest `name`, `subtitle`, `description`, `releaseNotes`, `privacy.summary` localized for all 11.
- Every control has a programmatic label; preview canvases have `role="img"` + localized `aria-label`; tap readout is `aria-live="polite"`; interactive controls have ≥ 44 px targets; numeric inputs and HEX/readout text use `dir="ltr"`.
- Layout survives 320 px width in English, Korean and Arabic (RTL) without horizontal page overflow; colors use kit CSS variables with `--accent` for the sienna tint in light and a lighter dark-mode value.

## Technical shape

```
apps/value-grid/
  miniapp.json
  icon.svg
  screenshots.js
  screenshots/*.webp
  src/
    index.html
    app.js          # state, DOM, canvas, tabs, bridge calls, export
    app.css
    strings.js
    values.js       # pure: sRGB→L*, bands, histogram, gray lookup
    grid.js         # pure: grid plan, labels, unit conversion, formatting
    palette.js      # pure: median-cut extraction, temperature, hex
    settings.js     # pure: defaults + cleanSettings
    sample.js       # draws the deterministic sample reference on a canvas
  test/apps/value-grid.test.ts
  test/apps/value-grid.browser.test.ts
```

Pure modules export the math named above and stay DOM-free. `app.js` follows the `media-prep` pattern for the native bridge (`has(permission)` checks, cancelled/error results, base64 helpers, release handles) and kit patterns from `easing`/`color`.

## Testing and verification

- Jest unit tests for `values.js`, `grid.js`, `palette.js`, `settings.js`, plus strings parity: L\* known values (black 0, white 100, mid gray), band midpoints and histogram that sums to 100%, 2- and 8-step behavior, grid rows/cell/labels, unit round-trip, palette on synthetic solid/two-color/quadrant arrays (deterministic, ≤ 6, share sum 100%, warm red / cool blue / neutral gray), settings repair and US/metric defaults.
- Browser test (`test/apps/value-grid.browser.test.ts`, guarded by `MINIAPPS_BROWSER` like `easing.browser.test.ts`): sample button loads preview; Values steps change histogram/swatches, Show original toggles, tapping the preview updates L\* readout; Grid dimensions/columns update summary and canvas; Palette shows swatches summing to 100%, copy-all fills clipboard; fake `window.SnapnoteMiniApp` bridge test for pick → read → release and PNG `files.export` payload; settings persist across reload while the photo does not; 320 px no-overflow for en/ko/ar; no console errors.
- `screenshots.js`: every shot clicks **Try a sample** first (the photo is not persisted). Planned shots: `1-values-light` (Values, sample), `2-grid-dark` (Grid, sample), `3-palette-light` (Palette, sample). View the generated light and dark images.
- Commands: `npx jest test/apps/value-grid.test.ts --runInBand`, `MINIAPPS_BROWSER=1 npx jest test/apps/value-grid.browser.test.ts --runInBand`, `npx jest`, `npm run test:browser`, `npm run miniapps -- screenshots value-grid`, `npm run miniapps -- build value-grid` (under 1 MiB), `npm run miniapps -- verify`. Leave `status: "draft"`; publishing is the owner's step.

## Decisions left to the builder

- Exact CSS layout/spacing within the kit's cards and the look of the procedural sample illustration.
- Whether the unit toggle is `segments` or chips, and whether the value-steps / squint controls use their native range input or a stepper, as long as accessible labels, ranges and behavior above hold.
- Whether palette near-duplicate merging is worth doing; exact median-cut tie-breaking.
- Exact preview max-height value and the small blur-radius coefficient, tuned to feel right on a 390 × 844 phone.
- Icon SVG drawing (sienna `#9A4A1E` rounded tile with a grid + value half motif) and localized manifest/string wording.
