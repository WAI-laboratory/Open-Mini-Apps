# Pocket Evolution

A miniature artificial-life ecosystem for Open Mini Apps. The player shapes a petri
dish — terrain, water, climate and weather — then watches autonomous organisms
inherit a genome, feed, hunt, court, reproduce, age and die. No outcome is scripted:
selection comes from differential survival and reproduction.

Status: **draft** (not published). Runtime 1, fully offline, no network origins,
no native permissions, no accounts and no tracking.

## Controls

- **Tap a creature** to inspect its species, generation, behavior, energy/health,
  genome, mutation history, parents and living descendants. Follow it with the camera.
- **Drag** to pan, **pinch** to zoom. In a tool mode, drag to paint.
- **Tools** paints plants, water, mountains, forest, desert, fertile soil, warmth and
  cold, removes life, and places any living species. Three brush sizes.
- **Events** adds drought, ice age, heat wave, flood, disease, meteor impact, food
  shortage or a resource bloom. Each event changes shared environmental variables.
- **Species** creates a species from seven presets or a custom genome, name, body
  shape, color pair, diet, starting population, mutation rate and reproduction strategy.
- **Data** opens population, birth/death, food, temperature, genetic-diversity,
  trait, generation, species composition, timeline and family-tree analytics.
- **Worlds** keeps multiple automatically saving worlds with thumbnails. Start a new
  seeded world, open another, rename, delete, export/import JSON and capture a share image.
- **Speed** pauses/resumes, runs at 1×/2×/5×/10×, jumps to the next generation, and
  resets the camera. The fixed simulation step is independent of rendering frame rate.
- **Challenges** has seven scenarios: 100 generations, cooling planet, balanced
  predator/prey, severe shortage, desert adaptation, mass-extinction recovery and
  island biodiversity. Genesis starts with one primitive lineage.

## Simulation

`src/sim/` is DOM-free. The shell in `src/app.js` owns Canvas, pointer input, sheets,
persistence and the fixed-step clock. `src/sim/render.js` reads the world but never
mutates it.

- **Clock:** 50 ms fixed tick from `requestAnimationFrame`; speeds multiply ticks.
- **World:** typed terrain arrays (elevation, moisture, fertility, biomass, local
  heat), seeded procedural terrain, producers on land and in shallows, decomposition
  returning fertility and plant biomass, water and mountains as barriers.
- **Organisms:** flat object list, fixed population ceiling, no DOM per organism.
  A uniform spatial hash (linked-list buckets) answers nearby-life queries; plants are
  sampled by vision rather than searched globally.
- **Behavior:** explore, graze, hunt, flee, court, rest and seek land. Vision,
  camouflage, aggression, diet, size, speed, intelligence and terrain all affect the
  outcome. Disease spreads through nearby same-species crowding.
- **Genetics:** 13 heritable genes (the twelve biological axes plus a thermal optimum).
  Each advantage is paired with a cost:
  - size increases max energy and attack, but raises basal burn and slows movement;
  - speed raises movement but costs energy quadratically;
  - vision extends sensing at a metabolic cost;
  - fertility shortens cooldowns but reduces max energy;
  - defense reduces damage but lowers speed;
  - camouflage reduces detection but narrows vision and speed;
  - tolerance widens the comfort band but reduces reserves;
  - metabolism burns more but digests faster;
  - lifespan extends life but raises maintenance and slows maturity;
  - diet trades plant efficiency for hunting;
  - aggression presses fights at a physical risk;
  - intelligence improves decisions and digestion at an energy cost.
- **Inheritance:** asexual cloning or two-parent crossover when a species reproduces
  sexually. Mutations are seeded, clamped, and recorded per individual. A descendant
  that drifts far enough from its species' reference genome becomes a daughter species;
  because sex stays inside one species, that record is a reproductive barrier.
- **Reproducibility:** one seeded generator in the world state drives every decision.
  Same seed + same actions = same world. The RNG state travels with the save.
- **Events:** drought, ice age, heat wave, flood (dynamic water level), disease,
  meteor (terrain crater + impact damage + dust), food shortage and abundance.
- **Analytics:** samples every 2 s into a capped history; charts and the species tree
  are pure derivations in `src/sim/analytics.js`.
- **Saves:** versioned JSON envelope with base64 terrain layers (byte layers + raw
  float32 biomass), species, organisms, genomes, archive, stats, event schedule and
  RNG state. Import validation rejects bad dimensions, foreign formats and oversized
  populations. IndexedDB (`kit/store.js`) keeps the active world, up to 12 worlds and
  metadata/thumbnails.

### Mobile and rendering

Canvas 2D. Terrain is painted at 4×4 sub-cells per tile (3×3 for the largest worlds)
into an offscreen canvas from bilinearly sampled elevation, moisture, fertility, biomass
and heat, with curved shorelines, foam, north-west hillshade and sub-cell vegetation
dots; periodic biomass/climate refresh is painted in sixteen horizontal strips across frames
(one strip every 0.26 s, skipped while the world is paused), and brush or meteor edits repaint
only the affected rectangle plus a one-cell interpolation margin. Organisms are screen-space
vector drawings with interpolated positions, procedural body shapes, appendages, species colors,
trails, a 1px outline, a soft shadow and a small particle pool. The camera supports pinch, pan
and wheel zoom. The chrome is HTML, never per-organism.

Quality levels drop particles/trails and support an automatic mode that reacts to
frame time. The app suspends simulation and saves when hidden or when the native host
sends `pause`. Population is configurable from 200 to 800 in Settings.

A Web Worker was considered and deliberately not used: the fixed-step simulation
stays far below the frame budget at the tested populations, so moving it would add
state-transfer and save complexity without a measured win.

## Tests

`test/apps/pocket-evolution.test.ts` (47 tests) covers deterministic RNG, gene
ranges/costs, mutation/crossover, terrain generation, resource regrowth, drought,
flood, meteor, disease, energy and starvation, asexual/sexual reproduction, predation,
population limits, thermal selection, food-driven growth, exact replay, invalid-number
guards, multi-generation runs, extinction, spatial queries, editor edits, save/load
exactness, JSON validation, lineage after death, analytics, all seven challenge
configurations and string-table parity.

```bash
npx jest test/apps/pocket-evolution.test.ts --runInBand --watchman=false
npm run test:browser        # shared browser flows plus Borderfall's suite
npm run miniapps -- build pocket-evolution
npm run miniapps -- screenshots pocket-evolution
npm run verify
```

The screenshot driver lives in `screenshots.js` and is not packaged.

Measured in headless Chromium at 390 × 844 CSS px, DPR 2, dark theme, 10× speed,
800-organism limit and 799 living organisms: 60.0 fps, average frame 16.66 ms,
p95 16.8 ms, maximum 16.9 ms over 30 seconds. The same run advanced 302 simulation
seconds and 14 generations without invalid values or console errors. At the default
320 limit the app also held 60 fps through multi-generation runs.

## Known limitations

- No audio, cloud sync, accounts or remote services.
- Web Worker is not used (see measured rationale above).
- The 100-generation challenge is intentionally a long session; 10× helps.
- Species records are capped (22 living lineages / 260 records) to bound memory.
- The individual family view shows parents, offspring count and living descendants,
  not a full per-individual graph over the entire history.
- Imported worlds start with an inferred sandbox setup; "Reset world" returns them to
  that empty setup unless the imported file carried starter definitions.
- Tested in Chromium with mobile emulation and the repository browser harness; real
  iOS WKWebView and Android WebView hardware were not available here.
- Every visual is drawn at runtime. There are no third-party art, font, audio or
  library assets.
