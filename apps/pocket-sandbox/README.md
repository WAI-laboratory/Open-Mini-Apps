# Pocket Sandbox

A mobile-first falling-sand toy for Open Mini Apps. Pour 29 materials onto a pixel canvas and
watch them fall, flow, burn, freeze, grow and react. The world is a normal sandbox after any
experiment, and every saved world stays on the device.

- **Who it is for:** people who like to poke at a small world and see what happens, from curious
  kids to adults who remember Flash powder games. It is also a compact demo of what a mini-app can
  do without a backend.
- **Why it exists:** it is a creative toy rather than a reference page; the point is the next
  experiment, not a search result.
- **Offline:** yes. No network, account, ads, tracking or remote assets.
- **Category:** games · runtime 1 · `permissions: []` · `offline: full` · `status: draft`.

## Implementation plan (as executed)

1. Inspect the Open Mini Apps contract, kit, build checks and existing canvas games. Confirm that a
   package has no build step, uses plain ES modules, `kit/store.js` for durable data, and runtime 1.
2. Research the classic falling-sand shape (Sandspiel, The Powder Toy, Sandboxels) and pick an
   original architecture: typed arrays, a seeded RNG, a material registry, pair reactions, and one
   `ImageData` renderer.
3. Build the engine and modular material registry, then the pair-reaction index.
4. Build the canvas renderer, pointer input, tools, views and the mobile shell.
5. Add eight scenes, six challenges, local worlds, thumbnails, JSON and PNG export.
6. Test the simulation, serialization, tools, layout, browser touch flows, persistence and export;
   profile and tune the frame loop.
7. Build, screenshot, document limitations and leave publishing to the repository owner.

## Architecture

```
apps/pocket-sandbox/
  miniapp.json          manifest: games, full offline, runtime 1
  icon.svg              original pixel mark
  screenshots.js        store screenshot driver (not packaged)
  screenshots/          generated 390 × 844 / landscape captures
  src/index.html        full-bleed shell
  src/app.css           dark tool-tray UI, safe areas, host color-scheme
  src/app.js            DOM, pointer input, fixed timestep, IndexedDB documents, sheets, challenges
  src/ui.js             inline SVG icons, dialogs, share/download, formatting
  src/strings.js        English + Korean copy for every material, scene and challenge
  src/sim/materials.js  registry: ids, categories, density, color, temperature, flags
  src/sim/behaviors.js  per-material motion and state (powder, liquid, gas, fire, growth, …)
  src/sim/reactions.js  pair rules, ignition and transformation table
  src/sim/world.js      typed-array grid, fixed step, heat, charge, explosions, resize
  src/sim/render.js     palette, temperature/density/electric views, bloom buffer, canvas renderer
  src/sim/serialize.js  compact JSON, base64/RLE, validation, import/export
  src/sim/tools.js      brush geometry, line/rectangle/ellipse, flood fill, bounded undo
  src/sim/layout.js     adaptive resolution, pointer-to-cell mapping, fixed step constant
  src/sim/experiments.js normalized scene builders (8 public + hidden challenge setups)
  src/sim/challenges.js challenge sessions, progress and circuit-network analysis
  NOTICE.md             inspiration and licensing notes
  README.md             this file
```

All simulation modules are DOM-free. The renderer reads the world but never mutates it. The app owns
persistence and the UI; it never creates a DOM node per particle.

## Simulation

- The grid is stored in `Uint8Array` material/life/tint/charge, `Int16Array` temperature, and
  `Uint32Array` tick stamps/charge search state. A world is capped at 46,000 cells and 512 per side.
- A fixed 60 Hz tick is accumulated from `requestAnimationFrame`; speed 0.5×/1×/2×/4× multiplies
  ticks, with a catch-up cap. Pause and backgrounding stop the loop.
- Each cell is updated once per tick. Rows run bottom-up; horizontal traversal alternates each tick.
  Both cells of a move are stamped, so a displaced particle is never processed twice.
- Reactions are indexed in a 30 × 30 flat table. Only adjacent pairs are looked up; a random
  rotation of the four neighbours avoids a directional bias.
- Heat diffusion samples 34% of the grid per tick. Fire, lava, heat, cold and charged conductors
  radiate directly, then phase changes use temperature thresholds.
- Charge is flooded through the connected conductor network when electricity touches metal, water
  or acid, then decays; this makes a long wire light up as one circuit instead of a single spark
  crawling one cell per frame.
- Explosions push mobile material radially, ignite flammable cells, convert some water to steam and
  fill the core with fire/smoke. This is the "pressure-inspired" part, not a velocity field.
- Rendering paints a reusable `Uint32Array` view of one `ImageData`, then scales the small buffer
  into the visible canvas with smoothing off. A second transparent buffer contains only emitters
  (fire, lava, electricity, heat, cold, burning fuel) for the CSS blur bloom.

## Materials (29 + empty)

| Category | Materials |
|---|---|
| Solids | Wall, Stone, Wood, Metal, Glass, Ice |
| Powders | Sand, Dirt, Salt, Snow, Coal, Charcoal, Ash |
| Liquids | Water, Oil, Lava, Acid |
| Gases | Steam, Smoke, Gas |
| Energy | Fire, Electricity, Heat, Cold |
| Organic | Seed, Plant, Fungus |
| Special | Explosive, Void |

Ice, Charcoal and Ash are generated by reactions but remain selectable. The registry carries
density, state, base/shine colors, default temperature, heat/electric conductivity, flammability,
ignition threshold, burn lifetime, flow distance and lifetime. Descriptions live in `strings.js`.

### Required interactions

| Pair / condition | Result |
|---|---|
| Water + Lava | Water → Steam, lava → Stone, extra steam/smoke |
| Water + Cold | Water → Ice |
| Ice + Heat | Ice → Water |
| Water + Heat | Water → Steam |
| Steam + Cold | Steam → Water |
| Sand + Heat / Lava | Sand → Glass |
| Fire + Wood | Ignites wood; wood burns and leaves Charcoal, Ash and smoke |
| Fire + Oil | Rapid ignition; oil turns into flame |
| Fire + Gas | Pressure explosion |
| Lava + explosive / gas | Explosion |
| Seed + Water + Dirt | Seed sprouts into a Plant; plants grow through shallow water |
| Acid + Metal | Corrosion and smoke |
| Electricity + Metal / Water | Conductive flood, sparks and charge decay |
| Fungus + Plant / Wood / Charcoal / Seed | Slow spread across organic material |
| Void + any material | Material deletion |

Extra interactions include salt/ice and salt/snow melting, acid/stone and acid/glass etching,
steam/ice condensation, snow/heat melting, lava ignition, and fire/water extinguishing.

## Scenes, challenges and persistence

The eight experiments are Volcano Eruption, Forest Ecosystem, Underwater Volcano, Rain & Evaporation,
Forest Fire, Electrical Circuit, Oil & Water, and Underground Cave. Each is built from normalized
coordinates so it works in portrait, landscape and the small preview canvases. Loading a scene
creates a world (or reuses an empty one); at eight worlds, the app asks before replacing the current
world.

Six optional challenges use the same engine: grow 100 plants, make 8 glass cells, complete a water
cycle, stop a forest fire for 3 seconds after it burned, charge a 12-cell circuit spanning half the
world, and keep 60% of a lava-threatened village standing for 30 seconds. Time-based goals use
simulation ticks, so pause stops the clock too. Only completed ids and timestamps are stored; an
in-progress challenge is not resumed after a reload (the world is).

Worlds live in `openStore({ schema: 1, keys: ['worlds', 'challenges'] })`. Each world has a name,
created/updated timestamps, a 192 × 120 thumbnail and a compact serialized state. `savedAt` changes
on save; the simulation seed and RNG state are preserved, so a reloaded world continues
deterministically. JSON export uses the same format (base64 or RLE payloads plus a material legend)
and is validated before import. PNG export captures the canvas. The web fallback uses the system
share sheet when available, otherwise a download link.

## Performance

Measured with Puppeteer/Chromium in this environment:

- 390 × 844 CSS px, DPR 2, portrait: world 144 × 209 (30,096 cells); 60 FPS, 0 frames over 20 ms.
- 900 × 900 CSS px, DPR 2, landscape: world 164 × 276 (45,264 cells, 18,972 occupied); average
  16.67 ms, p95 16.8 ms, 0 frames over 20 ms.
- Screenshots are rendered at 390 × 844; landscape at 844 × 390.
- Package: 89.0 KB zip, 321.6 KB unpacked, 21 files, under the 1 MB guidance.

The cap and the device-memory-aware cell size do the heavy lifting. If the smoothed frame rate is
below 48 FPS for a sustained period, the app lowers resolution once or twice (bounded), preserving
the drawing with a uniform center fit. No worker was added: profiling shows the fixed step and
renderer are comfortably inside a frame at the cap, and moving the hot loop to a worker would add
copy/save/lifecycle complexity without a measured win. Active chunks are not used; the capped grid
is scanned directly with a stamp array, which is simpler and stays fast at 46k cells.

## Tests

```bash
npx jest --runInBand --watchman=false                       # 31 app tests + repository tests
MINIAPPS_BROWSER=1 npx jest test/apps/pocket-sandbox.browser.test.ts --runInBand --watchman=false
npm run miniapps -- build pocket-sandbox
npm run miniapps -- screenshots pocket-sandbox
npm run miniapps -- verify                                  # source/catalog checks
```

The unit suite covers the registry and all required interactions, deterministic simulation, phase
changes, plant growth, corrosion, electricity floods, explosions, bounded undo, RLE/base64 and JSON
round-trips, invalid imports, scene validity, challenge end states, visualization colors, the bloom
buffer, pointer mapping and adaptive sizing. In this environment the final runs were: `npx jest` 392 passed / 28 skipped (the opt-in browser suites are
skipped by default); `test/apps/pocket-sandbox.test.ts` 31 passed; the Pocket Sandbox browser suite 11 passed;
the shared browser suites 17 passed; `npm run miniapps -- build pocket-sandbox` 89.0 KB; `verify: ok`.

The opt-in browser suite covers boot, touch drawing,
pause/resume, line + undo + redo, experiments, challenge completion and reload, multiple worlds,
landscape layout, JSON import, and PNG/JSON downloads. It uses a fresh browser context per flow and
stubs the headless Web Share shim to exercise the download fallback.

## Limitations and deliberate choices

- **No TypeScript source.** This repository's contract is explicit: mini-app packages are plain ES
  modules with no build step, and the package format does not allow `.ts` files. Adding a TypeScript
  build would break the "what you see is what ships" rule. The engine is written as strict ES
  modules with JSDoc contracts; the tests are TypeScript/Jest. This is the closest fit to the
  repository while keeping the app shippable.
- **Pressure is inspired, not simulated.** There is no velocity/pressure field; explosions use a
  radial push and heat/ignition. A full gas-pressure solver would be a larger engine and is not
  needed for the sandbox feel.
- **Not a 1:1 clone.** No upstream code, assets or reaction tables are used. The material names and
  broad interactions are familiar; the implementation, scenes, icon, copy and tuning are original.
- **Export inside custom-scheme WebViews.** Runtime 1 has no native file API. The app tries the Web
  Share API with a `File`, then falls back to an `<a download>` link. On hosts that support neither,
  the share/download step may be unavailable even though the JSON/PNG is generated; this is a
  platform limitation, not a backend dependency. A future runtime 4 version could use
  `files.export`.
- **In-progress challenges** are not restored after a reload; completed challenge ids are. The world
  and its title are restored.
- **Experiments are destructive at the eight-world limit.** The app asks before replacing the
  current world. Below the limit, a scene gets its own world.
- **Bloom is CSS-based**, so the glow is a full-screen compositor effect. On very old GPUs the
  automatic resolution reduction still applies to the simulation; the effect itself is a hint, not
  required for gameplay.
- **Screenshots** are captured from the browser build; real iOS WKWebView and Android WebView
  hardware were not available here. The app uses APIs supported by the stated host baseline
  (`dialog`, Pointer Events, ResizeObserver, IndexedDB, Canvas ImageData, `dvh`, safe-area insets).
  The optional `window.SnapnoteMiniApp.on('pause'/'resume')` path is feature-detected; the browser
  fallback is `visibilitychange`/`pagehide`.

## Publish

The source is registered as `com.sobabear.pocketsandbox`, slug `pocket-sandbox`, and is intentionally
left `draft` in this contribution. Publishing requires the owner's signing key:

```bash
npm run miniapps -- publish pocket-sandbox
npm run miniapps -- verify
```

Do not generate a signing key to bypass a missing owner key. See `NOTICE.md` for attribution and
licensing.
