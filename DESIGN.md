# Borderfall — design and implementation

Borderfall is a single-player territorial-conquest strategy mini-app in Open-Mini-Apps. It is an
original implementation whose mechanics are inspired by [OpenFront.io](https://openfront.io)
(AGPL-3.0). No upstream source code, maps, art, fonts, sounds or branding are included.

## 1. Research

Open-Mini-Apps packages plain ES modules into a signed catalog. A package is mounted on its own
origin under a strict CSP (`script-src 'self'`, no remote assets), runs in Snapnote, OpenMiniApp or a
plain browser. The recommended ZIP budget is 3 MiB for games and 1 MiB for other apps.
Apps have no build step, use `kit/store.js` (IndexedDB)
for durable data, `kit/kit.js` for host context and localisation, and keep pure logic in testable
modules.

Upstream OpenFront.io is a TypeScript monorepo: `packages/engine` (AGPL simulation), `engine-api`,
`engine-lib`, `shared` and a client built with a bundler and external dependencies. Its map assets
under `resources/maps` total roughly 790 MB; one `map.bin` is up to 48 MB. Code is AGPL-3.0 and the
assets are CC BY-SA 4.0 or proprietary.

## 2. Integration decision

The smallest maintainable strategy is an **independently implemented engine**, not a fork of the
upstream engine.

Why not vendor the engine:

- **Package budget.** Engine plus client source is ~8.5 MB before a map. The build warns above
  3 MiB for games and refuses ZIPs above 5 MiB. The smallest upstream maps are several MB.
- **No bundler.** The engine is TypeScript with workspace imports and zod. Mini-apps ship readable
  ES modules with no build step. Committing a generated bundle would break the repository's
  readability rule and make upstream updates unmaintainable.
- **CSP and runtime.** Upstream expects CDN assets and a client built for its own bundle and asset
  atlases. The mini-app CSP allows same-origin modules and workers, not the upstream asset bundle.
- **Licensing.** Upstream code is AGPL-3.0 and this repository is MIT. Importing the engine would
  relicense the combined application and create AGPL source-offer obligations for a signed package.
  Isolating a directory expresses intent but does not remove obligations for the combined work.
  Upstream assets are CC BY-SA or proprietary and cannot be used as original mini-app art.

The implementation keeps the mechanics (tile conquest, troop caps and growth, attack loss model,
cities, ports, factories, defense posts, silos, trade, transport ships, nukes, alliances and
betrayal, AI personalities) and implements them in original code with original procedural maps.
This is the "independently implemented alternative" allowed by the brief and is the only option that
fits the mini-app contract.

## 3. Architecture

```
apps/borderfall/
  miniapp.json          metadata; games, full offline, runtime 1
  icon.svg              original mark
  NOTICE.md             attribution and licensing
  screenshots.js        store screenshot driver (not packaged)
  screenshots/          generated store images
  src/index.html        full-bleed game shell
  src/app.js            screens, HUD, sheets, lifecycle, RAF loop, save/resume
  src/engine.js         simulation, combat, economy, diplomacy, AI, save model
  src/world.js          seeded procedural terrain, spawns, names, water checks
  src/render.js         Canvas 2D territory map, camera, gestures, effects
  src/ui.js             formatting, icons, chips, toggles, sheets, haptics
  src/strings.js        English and Korean copy + campaign definitions
  src/notice.txt        packaged attribution notice
```

`engine.js` and `world.js` are DOM-free. `ui.js` holds formatting, icons and sheet helpers; the
renderer reads the game but never mutates it; `app.js` owns the document and persistence.

### Simulation

- A fixed 100 ms tick, accumulated from `requestAnimationFrame` with a catch-up cap. The setup speed
  (0.7×–2×) multiplies ticks; the in-game control adds 1×, 2× or 4×. Backgrounding pauses and saves.
- Terrain is a `Uint8Array` (water, plains, highland, mountain). Mountains are impassable and
  unclaimable. Ownership is an `Int16Array`; fallout is a `Uint32Array` of expiry ticks. All survive
  IndexedDB structured clone.
- A seedable PRNG is stored in the state; map generation, AI decisions and tie-breaks are seeded.
- Troop cap: `2 × (tiles^0.6 × 1000 + 50,000) + city levels × 250,000`. Growth uses the same
  diminishing curve as OpenFront's rules, scaled by AI difficulty. Human cap is full; AI caps and
  growth scale from 0.64/0.58 on Easy to 1.0/1.02 on Hard.
- Attack resolution: an attack stores committed troops, a frontier of target tiles, a focus tile and
  a capture cap. Each tick it spends a budget of tile fractions, loses attackers from terrain,
  defense posts, fallout and defender density, drains defender troops per captured tile, and queues
  newly adjacent target tiles. Neutral claims are capped (180 tiles for the human, 90 for AI) so a
  single tap is a meaningful push, not a map-wide sweep. Defenders lose `troops / tiles` per tile;
  attackers pay a terrain-and-ratio cost. Defense posts multiply attacker loss by 5 and tile cost by
  3. Fallout makes a tile costlier to take (×2.5); a recent traitor defends at half strength.
- Above the cap (after losing a city or land) troops bleed off 1% of the excess per tick rather than
  vanishing at once. An upgrade keeps paying the previous level until the new one is finished.
- Economy: gold per tick, city troop caps, ports generate trade ships and gold on arrival, factories
  add income and trade value, silos unlock atom and hydrogen bombs. Transport ships carry troops to
  coastal targets; the nearest port must have a clear straight water line.
- Victory at 80% of claimable land or last side standing. After six minutes the threshold falls
  three points a minute to a floor of 30, so matches cannot stall forever. Sandbox skips the AI land
  victory and only ends at the player's threshold (or a defeat if aggressive AI is enabled).
- Population is a derived readout: `tiles × 1200 + completed city levels × 25,000`. It gives the
  report and dock a population figure without introducing a second resource economy.

### AI

Each AI has a difficulty and one of three personalities (aggressive, defensive, expansionist). On a
jittered think interval it:

- answers or proposes an alliance (max one ally), and on Hard/aggressive may betray a weakened ally;
- builds or upgrades cities, ports, factories, defense posts and silos when affordable and spaced;
- evaluates neutral border tiles and the weakest adjacent rival, excludes allies, respects a
  90-second grace period before attacking the human, commits a personality- and difficulty-scaled
  share of troops, and keeps a reserve at home;
- uses transport boats when no land target exists and a port has a clear route;
- on Hard, fires atom bombs from a completed silo at the largest rival capital in range.

The same code runs every AI and the same match can be simulated without a human; `spectator: true`
exists for that test path.

### Rendering and performance

- One offscreen canvas at map resolution owns the pixel map. Owner colours, terrain shading, fallout
  and coast foam are painted only when territory changes, throttled to about 10 Hz during battles.
  The screen draws that bitmap with nearest-neighbour scaling, then screen-space `Path2D` borders.
- Screen-space overlays: names, capitals, structures, attack arrows with moving flow dots, boats,
  missiles, trade ships, capture pulses, nuke flashes and particles. Effects are capped.
- One RAF loop, one canvas, one renderer. HUD text updates at 10 Hz only when a signature changes.
  `stopGame()` cancels the RAF loop, destroys the renderer and its listeners, and disables keep-awake.
- Pinch, pan, tap and wheel use Pointer Events; `touch-action: none`, non-passive handlers and a
  locked viewport stop page scroll, selection and double-tap zoom. Safe-area insets are applied.
- No worker is used. Measured map generation is 2–11 ms, and a 20-minute AI-only match simulates in
  about 1–3 s (0.1–0.2 ms per tick), so the simulation is not the long pole; moving it to a worker
  would add save/restore complexity without a measured win.

### Persistence and lifecycle

- `openStore({ keys: ['save', 'profile'] })` keeps the whole match (typed arrays included) in
  IndexedDB, and the record in a small profile object.
- Autosave every six seconds, on pause, and on page hide/host pause. A save is validated before it
  is offered as Continue. Ending a match clears the save and records the result.
- `host.ready()` runs after the first render. The app declares Runtime 1 and `permissions: []`, so
  it installs on every host. Native haptics and keep-awake were deliberately dropped from the
  manifest: Runtime 4 capabilities require a newer host and an approved-capability build, and a
  missing capability makes the app unlaunchable. The guarded bridge code remains harmless, and
  `navigator.vibrate` is the web fallback.
- The host's `pause`/`resume`/`back` events are handled, with document visibility as the browser
  fallback.

### Modes

- **Quick Play:** recommended World/Medium, four rivals, Normal, all rules on, then the spawn picker.
- **Custom:** terrain, size, rivals, difficulty, speed, starting gold, nukes, alliances and naval
  invasions, with a map preview and new-map seed.
- **Campaign:** Mongol Empire (steppe), Roman Empire (inland sea), Medieval Europe (highlands) and
  World Conquest (world), each with fixed rivals, era copy, rules and seeded terrain.
- **Sandbox:** unlimited gold/troops, instant construction and AI attacks off by default.

## 4. UX

Main menu → mode → setup (or campaign detail) → spawn picker → match. The HUD has a compact top bar
(pause, land/threshold, troops, gold, time, speed), a collapsible bottom dock (Attack, Build,
Diplomacy, More), a minimap above the dock and a contextual hint. Tapping neutral border claims land
immediately with 30% of the army; tapping enemy land opens a troop slider and attack confirmation;
tapping your land opens the structure or build sheet. Pause, themes, haptics, How to Play, victory
and defeat are sheets over the map. The report shows duration, peak land, tiles captured, population,
troops destroyed/lost, structures, missiles, final standings, rematch, setup and home.

## 5. Testing and measurements

Executed in this environment:

- `npx jest`: 26 suites passed, 376 tests passed, 30 skipped browser tests (the skipped suites are
  the opt-in browser files). The Borderfall suite covers map determinism and validity, land rush,
  neutral and enemy attacks, boats, alliances and betrayal, building costs/caps/upgrades, nukes, the
  overtime threshold, sandbox behaviour, JSON save/resume, deterministic replay, a complete AI-only
  match, and the en/ko string tables.
- `npm run test:browser`: 30 tests passed across the shared browser suites and Borderfall's 13 flows:
  quick start, quick claim, enemy slider, building, save/reload/resume, touch pinch plus landscape,
  custom setup, sandbox, dock/diplomacy, alliance offer, victory, campaign completion, defeat/home.
- `npm run miniapps -- build borderfall`: 84,848-byte package, 327,333 bytes unpacked, 14 files,
  within the game budget. Static checks pass.
- `npm run miniapps -- verify`: `verify: ok`.
- A local publish of 1.1.3 was used to validate the catalog/package and a quick-start of the published
  web build, but `releases.json` and `public/` are omitted from this contributor PR because the
  repository scope check reserves release artifacts for maintainers. The owner runs
  `npm run miniapps -- publish borderfall` after merge.

Performance measured with Puppeteer at 390 × 844 CSS px, DPR 2, dark theme, 4× speed, a 340 × 230
map, nine players, 13 active attacks and 40 structures:

- average frame 16.63 ms, p50 16.7 ms, p95 16.8 ms, maximum 16.8 ms, 0 frames over 20 ms, 60.1 FPS;
- the same 60.1 FPS with the whole map fitted to the screen (all borders, labels and markers visible);
- map generation 2.0–11.2 ms across all six terrain types and four sizes (Node 25, desktop);
- AI-only 20-minute match simulation: 0.8–2.6 s depending on map type.

## 6. Limitations

- This is not a fork of OpenFront's engine. It is an independent, smaller implementation; rules are
  inspired by and modelled on the upstream shape, not code-identical.
- Historical campaigns use themed procedural terrain, not licensed historical GIS maps or period
  artwork.
- Naval routes use a straight-line water check, not full water pathfinding; some coastlines cannot be
  invaded even though a real ship could sail around a headland.
- Warships, SAM launchers, trains/rail, and the upstream tribe/nation systems are not included.
  Land attacks, transport landings, nukes, trade, buildings, alliances, betrayal and AI are included.
- Population is a derived readout rather than a separate growth resource.
- The app was tested in Chromium with mobile emulation and in the repository's browser harness. Real
  iOS WKWebView and Android WebView hardware were not available in this environment; the code uses
  APIs supported by the stated host baselines and guards optional bridge calls.
- Store screenshots are captured from the web build.

## 7. Setup, test and publish

```bash
npm run miniapps -- preview borderfall        # http://localhost:4300
npm run miniapps -- screenshots borderfall    # regenerate store images
npx jest
npm run test:browser
npm run miniapps -- build borderfall
npm run miniapps -- publish borderfall        # needs the owner's signing key
npm run miniapps -- verify
```

Do not generate a signing key to bypass a missing owner key. The catalog is signed by
`sobabear-2026-a`; the app is `com.sobabear.borderfall`, slug `borderfall`, runtime 1.

## 8. Licensing and upstream modifications

No upstream OpenFront code or assets were copied or modified. See `apps/borderfall/NOTICE.md` and
`apps/borderfall/src/notice.txt`. The app uses only the repository's MIT kit and system fonts; every
map, icon and visual is original and drawn at runtime. Attribution to OpenFront.io describes
inspiration only and states that the app is unaffiliated.
