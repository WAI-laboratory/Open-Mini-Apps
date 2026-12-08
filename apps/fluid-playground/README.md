# Fluid Playground

An immersive, mobile-first fluid canvas for Open Mini Apps. Ten hand-tuned
worlds, five ways to play, persistent settings and custom looks, and PNG
capture. The app is packaged as a Runtime 1 mini-app with no network access,
no permissions, and full offline support.

- **Slug:** `fluid-playground`
- **ID:** `com.sobabear.fluidplayground`
- **Status:** draft (not published)

## Experience

- **Worlds:** Aurora, Nebula, Lava, Ocean, Rainbow, Ink, Cyberpunk, Galaxy,
  Pastel Dream, Midnight Gold, plus Surprise and saved custom looks.
- **Modes:** Touch, Ambient, Burst, Flow, Symmetry (Sides, Top & bottom, or
  Four-way).
- **Look controls:** palette sets and editable swatches, background swatches,
  brush size, fluid force, glow, speed, quality, and an Advanced section with
  swirl, velocity fade, color fade, pressure, and glow threshold.
- **Actions:** pause/resume, clear, hide interface, randomize, save a look,
  reset, and capture.
- **Comfort:** safe-area layout, portrait and landscape, hidden-interface
  restore, non-blocking first-run tips, light and dark canvas surfaces,
  reduced-motion CSS, focus styles, and large touch targets.

## Architecture

| File | Responsibility |
|---|---|
| `src/simulation.js` | WebGL 1/2 fluid solver, framebuffers, quality resizing, context recovery, RGBA8 capture |
| `src/shaders.js` | GLSL sources (MIT, adapted from WebGL-Fluid-Simulation) |
| `src/fallback.js` | Lightweight Canvas 2D renderer used when WebGL/float targets are unavailable |
| `src/presets.js` | Worlds, palettes, quality profiles, color math, seeded compositions, random looks |
| `src/settings.js` | Validation, clamping, serialization, custom-world persistence shapes |
| `src/modes.js` | Ambient/flow emitter geometry, bursts, mirroring |
| `src/input.js` | Pointer Events glue and testable coordinate helpers |
| `src/capture.js` | Pixel flipping, PNG encoding fallback, download and Web Share helpers |
| `src/lifecycle.js` | Pause/hidden/context-loss animation state and renderer choice |
| `src/app.js` | UI, sheets, persistence, animation loop, accessibility |
| `src/app.css` | Mobile-first glass interface and responsive layouts |

The fluid simulation is adapted from Pavel Dobryakov's MIT-licensed
[WebGL-Fluid-Simulation](https://github.com/PavelDoGreat/WebGL-Fluid-Simulation).
The full notice is at `THIRD_PARTY_NOTICES.md` and inside the package as
`src/THIRD_PARTY_NOTICES.txt`.

## Testing

- `npx jest` — includes 34 Fluid Playground tests for presets, palettes,
  settings validation and round-trips, custom worlds, modes, input geometry,
  quality selection, capture helpers, unsupported renderer choice, and
  lifecycle/context-loss states.
- `npm run test:browser` — repository-wide browser tests.
- `npm run miniapps -- build fluid-playground`
- `npm run miniapps -- screenshots fluid-playground`
- `npm run miniapps -- verify`

Additional manual browser checks during development covered:

- WebGL 2 and a forced WebGL 1 context (Metal/ANGLE on a development Mac);
- no WebGL at all, the Canvas 2D fallback, and capture in fallback mode;
- a forced WebGL context loss both with and without restoration, including the
  automatic fallback after the restore timeout;
- portrait (390 × 844), small portrait (320 × 568), and landscape (844 × 390);
- light and dark host color schemes (the canvas surface intentionally sets its
  own chrome contrast);
- onboarding persistence, saved-world reload, quality switching, presets,
  pause, hide/restore, capture preview, and no external network requests;
- 60 fps at Balanced and High on the development machine's headless Chromium
  at 390 × 844 @2×.

## Not verified on a physical device

This app has **not** been run on a physical iPhone (Snapnote/WKWebView) or
Android device (OpenMiniApp/WebView). Before release, verify on real hardware:

1. Touch and multi-touch feel, including a fast flick's final frame and
   pointer capture near the screen edges.
2. GPU/thermal behavior over several minutes in Ambient mode, and the adaptive
   quality reduction under sustained load.
3. Actual WebGL 1-only and low-end GPU devices, including half-float render
   target availability and the manual-filtering path.
4. Context loss recovery and the fallback timer on the host WebViews.
5. Native sheet/dialog focus behavior, safe-area insets on notched devices,
   and landscape orientation changes.
6. The host's handling of the PNG download anchor, long-press image saving,
   and `navigator.share` file sharing.
7. Backgrounding/relaunch, and the persistence of settings, custom worlds, and
   the onboarding flag in the host's IndexedDB store.

The Canvas 2D fallback is deliberately a light approximation (soft moving dye
clouds), not a fluid solver; it keeps the app usable and visually calm when
WebGL is unavailable.
