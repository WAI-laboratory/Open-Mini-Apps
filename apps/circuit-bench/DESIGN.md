# Circuit Bench — design and implementation

Circuit Bench is an original mini-app in Open-Mini-Apps with two connected
labs:

- **Schematic** — build and probe steady-state DC circuits on a snap-to-grid
  board with a live nodal solver, animated current, node voltages and warnings.
- **Board** — an Arduino-style virtual workbench: a Bench Mini board, a sketch
  editor, a parts tray with 22 interactive built-in parts plus reusable custom
  parts, seventeen starter sketches, a serial monitor, a pin monitor and live
  part inspectors.

It ships as a packaged web app (`com.sobabear.circuitbench`, slug
`circuit-bench`), runtime 1, fully offline, with no network origins and no
permissions.

## 1. Research

The first brief asked for a circuit-simulation mini-app that refers to an
existing community or GitHub project. The second asked for more parts and a
direction like an Arduino simulation website. The third (1.2.0) asked to
research and add more parts plus a user-facing custom part builder.

| Reference | What it contributed |
| --- | --- |
| [CircuitJS1](https://github.com/pfalstad/circuitjs1) by Paul Falstad and Iain Sharp (GPL-2.0) | The Schematic lab's interaction model: live schematic, moving current dots, node voltage readouts, in-place editing, click-to-toggle switches. |
| [Wokwi](https://wokwi.com) and its docs | Board lab shape: virtual board + parts + sketch editor + serial monitor, interactive buttons/knobs/sensors, starter sketches. The 1.2.0 research used its [Supported Hardware](https://docs.wokwi.com/getting-started/supported-hardware) list: PIR, gas, slide switch, relay, 7-segment display, stepper and joystick/rotary inputs as common next steps. |
| [Tinkercad Circuits](https://www.tinkercad.com/circuits) | Workbench feel: Arduino-style board, parts tray, RGB LED, potentiometer, photoresistor, TMP36-style temperature sensor, buzzer, servo, motor, Blink/Fade/Night light/Temp alarm-style starters. Its component library and community projects also emphasize PIR, soil moisture, gas, flame/force, relay, seven-segment, stepper and keypad parts. |
| [AVR8js](https://github.com/wokwi/avr8js) | A reference point for how real browser Arduino simulators are built (compiled AVR firmware + peripheral models); we deliberately did **not** vendor or reimplement AVR instructions. |
| Arduino starter-kit inventories (DFRobot, Keyestudio, Elecrow, BerryBase, see plan 007) | Validated which missing parts appear in beginner kits repeatedly: relay, slide switch, PIR, soil moisture, gas, flame, force, 74HC595 7-segment display and 4-wire stepper. These became the 1.2.0 built-ins; the custom builder covers the many one-pin variants (limit switches, water/rain probes, heaters, fans, lamps, alarms, joints) without hard-coding each one. |

The existing Electronics mini-app already covers static Ohm's-law, resistor-code,
LED-resistor and divider calculators. Circuit Bench is the interactive lab next
to those calculators: first a schematic workbench, now also a sketch-driven
board workbench.

## 2. Integration decisions

There are two independent architecture decisions.

### Schematic lab: independent DC solver

| Approach | Why not / why chosen |
| --- | --- |
| Vendor or fork CircuitJS1 | GPL-2.0 would relicense the combined app; its GWT bundle is much larger than the 1 MiB recommended budget; it expects its own build and assets; this repo ships readable ES modules with no bundler. |
| Embed a hosted simulator in an iframe | Frames are blocked by the runtime CSP and the app must work offline. |
| Original grid schematic + nodal solver | Fits package budget, CSP, offline rules and MIT licensing; stays readable and testable; still feels live through voltage pills, current dots, LED glow and instant readouts. |

### Board lab: original sketch interpreter, not an AVR emulator

A real Wokwi-style simulator compiles Arduino C++ to an AVR `.hex` and runs an
AVR CPU emulator. That is impossible inside this repo's constraints: no
network/backend compiler, no WebAssembly in runtime 1, no bundler, no native
code, strict CSP (no dynamic code generation), and a 1 MiB recommended budget.
Vendoring `avr8js` or an Arduino core is also a large dependency and licensing
exercise.

| Approach | Decision |
| --- | --- |
| Local AVR emulator + compiler | Out of scope: needs a compiler backend and Wasm or a large interpreter. |
| Server compile + simulated pins | Rejected: breaks offline/full and adds a backend for a mini-app. |
| Original Arduino-style subset interpreted in JavaScript | **Chosen.** Supports the teaching core (`setup`/`loop`, pins, delays, PWM, analog sensors, Serial, Servo, `tone`), runs fully offline, is small, and can give friendly line-numbered errors. |

The trade-off is explicit in the UI and manifest: Board lab is **not** an AVR
emulator or C++ compiler, numbers are double precision, and only a documented
subset is supported.

## 3. Architecture

```
apps/circuit-bench/
  miniapp.json          metadata; education, full offline, runtime 1, published 1.0.0, 1.1.0 and 1.2.0
  icon.svg              original vector mark (central LED node + four traces)
  NOTICE.md             inspiration and license boundary
  DESIGN.md             this document
  screenshots.js        store-screenshot driver (not packaged)
  screenshots/          twelve generated store images (schematic + board + custom builder)
  src/index.html        page shell
  src/circuit.js        schematic model, parser, MNA solver, sanitizer
  src/presets.js        six schematic examples + blank board
  src/render.js         schematic Canvas 2D renderer
  src/board.js          Board lab pins, parts, runtime, board I/O, readings
  src/custom-parts.js   declarative custom-part definitions and sanitizer
  src/sketch.js         generator interpreter and machine
  src/sketch-parser.js  preprocessor, lexer, parser, static checks
  src/sketch-values.js  Uno number types, text and arrays
  src/sketch-libs.js    Serial, Servo, DHT, NeoPixel, LCD and Stepper APIs
  src/sketch-library.js saved sketches and the 1.0.0 migration
  src/serial-plot.js    serial output to plot lines
  src/board-presets.js  seventeen starter sketches + virtual wiring
  src/board-render.js   workbench Canvas 2D renderer (board, wires, parts)
  src/board-view.js     Board lab DOM, editor, serial, inspector, gestures, RAF
  src/icons.js          inline stroke icon set
  src/strings.js        English and Korean copy for both labs
  src/app.js            mode switch, Schematic state/gestures, persistence
  src/app.css           workbench styling, light/dark, responsive layout
```

### Schematic lab

- **Model.** 9 × 9 lattice of dots; parts sit on edges between orthogonally
  neighboring dots. Components: battery, resistor, LED, switch, wire. Values
  accept SI text (`4.7k`, `1M`, `330`, `9V`, `1kΩ`) with range checks.
- **Solver.** Union-find supernodes for wires/closed switches; modified nodal
  analysis via dense Gaussian elimination with partial pivoting; battery Norton
  equivalent of ideal source + 0.05 Ω internal resistance; LED piecewise-linear
  forward drop + 20 Ω with on/off iteration and oscillation guard; 1e-12 S to
  ground for floating nodes; tiny gmin currents below 1 nA zeroed for display.
- **Wire currents.** Spanning tree per supernode satisfies KCL at every node and
  feeds the current-dot animation.
- **Warnings.** Short-circuited battery, LED > 25 mA, resistor > 1/4 W, open
  circuit, no battery, unstable LED iteration, solver failure.
- **Renderer.** Dark bench mat, wires, schematic symbols, LED glow, junction
  dots, current dots/static arrows, collision-avoiding part labels and voltage
  pills, selection halo, placement previews.
- **Presets.** LED loop, series loop, parallel branches, voltage divider, two
  LEDs, balanced bridge, blank board. "My circuit" keeps the last edited example.

### Board lab

**Board and pins.** The canvas board has the Arduino Uno pin layout: D2–D13 (5 V logic; PWM on
D3, D5, D6, D9, D10, D11), A0–A5 (10-bit ADC; `analogRead(0)`–`analogRead(5)` also work), a built-in L
LED on D13, and visual 5V/GND pads. D0 and D1 are reserved for Serial.

**Parts.** 22 built-in part types plus user-made custom parts, at most eight on the workbench,
each on its own pins. `PART_TERMINALS` in `board.js` is the one table for allowed and preferred pins;
`PART_INPUTS` is the one table for adjustable values, their ranges and defaults. `CUSTOM_TERMINALS`
maps each custom behavior to its pin pool.

| Part | Pins | Model |
| --- | --- | --- |
| LED | digital | Five colors; 220 Ω / 330 Ω / 1 kΩ / no resistor (overcurrent warning). 20 mA = 100% brightness. |
| RGB LED | three PWM | Three channels mixed into one color. |
| Pushbutton | digital | Wired to GND (`INPUT_PULLUP`) or to 5V with a pull-down resistor (`INPUT`, HIGH when pressed). |
| Slide switch | digital | Latched switch with the same GND/5V wiring choices; tap the card or inspector to toggle. |
| Potentiometer, photoresistor | analog | 0–100% → 0–1023. |
| Temp sensor | analog | TMP36 style: 0.5 V + 10 mV/°C, 5 V reference. |
| Soil moisture, gas, flame, force sensors | analog | 0–100% sliders → 0–1023. |
| PIR motion sensor | digital | HIGH while motion is toggled on; no pull-up needed. |
| Distance sensor | two digital | HC-SR04 style: one echo per trigger pulse, `round(cm * 2 / 0.0343)` µs. |
| DHT sensor | digital | Temperature −40–80 °C and humidity 0–100% through the `DHT` library API. |
| Relay module | digital | HIGH above half duty closes the contact; card shows the coil LED and contact arm. |
| 7-segment (74HC595) | data, clock, latch digital | `shiftOut(data, clock, MSBFIRST/LSBFIRST, byte)` loads the shift register; a rising latch copies it to segments a–g (bits 1, 2, 4, 8, 16, 32, 64, plus dp = 128). |
| Buzzer | digital | `tone`/`noTone`, or HIGH = 440 Hz. Optional Web Audio. |
| Servo motor | digital | `Servo` library API, 0–180°. |
| Stepper motor | four digital (IN1–IN4) | `Stepper` library API: construction sets the 4 pins to OUTPUT, `step(n)` advances the rotor angle by `n * 360 / stepsPerRev`. |
| DC motor | digital | PWM duty sets speed. |
| NeoPixel strip | digital | Eight pixels through the `Adafruit_NeoPixel` API; colors appear on `show()`. |
| LCD 16×2 | A4, A5 | `LiquidCrystal_I2C` API at address 0x27. |

Ground and power returns are implicit in this virtual wiring model.

**Custom parts.** `custom-parts.js` defines eight safe, declarative templates: pushbutton, switch,
analog sensor, lamp/LED, relay, motor/fan, buzzer and servo. A definition is plain JSON `{ id, name,
behavior, color }` stored under `boardCustomParts` (max 24, name max 24 characters). Adding a custom
part from the tray creates a snapshot on the board (`type: 'custom'`, pin, name, behavior, color,
plus `wiring` or `value` where needed), so saved sketches keep working even if the definition is
later edited or deleted. No user code runs; custom parts reuse the same IO, readings, rendering and
canvas gestures as built-ins. The builder sheet (tray "New part") creates, edits and deletes
definitions under "My parts"; custom definitions are sanitized with unique ids on load.

**Sketch engine.** Four DOM-free modules:

- `sketch-parser.js` — preprocessor (`#define` token substitution, `#ifdef`/`#ifndef`/`#else`),
  lexer, parser and static checks: unknown names, duplicate declarations, writes to `const` and wrong
  argument counts are reported before the sketch runs.
- `sketch-values.js` — integers are plain numbers; floats, chars and arrays are wrapped. Every store
  goes through `coerce(type, value)`, so 16-bit `int`, 8-bit `byte` and the rest wrap as on an Uno.
- `sketch-libs.js` — Serial and the five libraries (Servo, DHT, Adafruit_NeoPixel, LiquidCrystal_I2C,
  Stepper). Hardware effects go through the `io` callbacks.
- `sketch.js` — tree-walking generator interpreter and the machine.

Supported: one- and two-dimensional arrays, `char[]`, `const char*`, `String` methods, `switch`,
`do`, bit operations, `static`, `volatile`, `enum`, casts, prototypes, `sizeof`, `pulseIn`,
`shiftOut` with `MSBFIRST`/`LSBFIRST`, `attachInterrupt` on D2/D3. Not supported, with a
line-numbered error: `struct`, `class`, pointers, reference parameters, templates, function-like
macros and other libraries.

**Time.** The machine keeps its own clock. `advance(now)` runs until that clock reaches `now`, and
`delay()` continues from its own wake time, so short delays run several times per frame and do not
drift. A loop pass that does not wait costs 0.05 ms, so `while (millis() - t < 100) {}` ends. After
8,000 steps the machine hands the frame back and drops the lost time. `poll(now)` runs once per
frame and calls interrupt functions even while the sketch is in `delay()`.

Known differences from a real Uno: intermediate results do not overflow (`60 * 1000` is 60000),
floats are double precision, dividing by zero stops the sketch, and calculation speed differs.

**Starter sketches (17).** Blink, Button, Fade, Night light, Knob servo, Melody, RGB mixer, Temp
alarm, Parking sensor, Weather LCD, NeoPixel, Serial LED, Plant alarm (soil moisture + relay),
Motion alarm (PIR + LED + buzzer), Seven-segment counter (button + 74HC595), Stepper sweep
(Stepper library), Blank. Tapping a chip loads and runs it.

**Saved sketches.** `sketch-library.js` keeps up to 20 under `boardSketches`. Leaving an edited
example saves it as a new entry; nothing is overwritten. The first run brings over the single sketch
1.0.0 kept in `boardCustom` and leaves the old key alone. Delete offers Undo. Custom parts in saved
sketches survive via their sanitized snapshots. `boardCustomParts` stores the custom definition
library separately.

**Serial.** The monitor sends one line (with `\n`) to `Serial.read()` and friends. The plotter
(`serial-plot.js`) graphs up to four series from the newest 200 lines.

**Board UI flow.**

- A top segmented control switches **Schematic / Board**. The selected mode is
  persisted.
- Board runbar: Run / Pause / Resume, Reset (runtime), Sound toggle, status pill
  (Ready / Running / Paused / Error) and simulated seconds.
- Workbench card: example chips, title/Edited badge/Reset, canvas, parts tray
  (built-ins, then custom parts, then a dashed **New part** chip), contextual
  hint.
- **Custom part builder**: a bottom sheet (`openSheet`) with name, behavior,
  optional lamp color, pin-kind hint, validation, and a **My parts** list with
  Edit / Delete. Editing keeps the definition id; saving stores the definition
  locally and adds it to the tray. The sheet explains that existing board parts
  keep the settings they were added with.
- Side column: Sketch card (dark textarea, 16 px mobile / 13 px desktop, soft
  wrap, Tab inserts two spaces, Ctrl/Cmd+Enter runs, error box), Serial monitor
  with Clear, and an inspector that shows a live **Pin monitor** by default or
  the selected part's controls and readouts (including custom parts).
- The inspector uses registered live spans updated in place while running, so
  slider drags and focused inputs are never destroyed by live data. Pin changes,
  color/resistor/wiring changes, add/delete, and code edits stop and reset the
  sketch; knob/light/temperature/moisture/gas/flame/force/value changes, button/
  switch/motion toggles, and selection do not.
- Canvas gestures: tap a part card to select; hold a pushbutton card to press;
  tap a slide switch or PIR card to toggle; drag horizontally on a knob/sensor
  card (or its bar) to adjust it. Custom parts follow their behavior's gesture.
  The canvas uses `touch-action: pan-y`, so vertical swipes still scroll the page.
- Canvas accessibility: `role="img"` with a live aria-label summarizing status
  and every part (e.g., "LED D9 On 13.3 mA 67%", "Water probe A0 80% 818"),
  alongside the DOM inspector, pin monitor and sliders.

**Audio.** When Sound is on and the sketch is running with an active buzzer
(built-in or a custom buzzer), one triangle oscillator is created lazily after
a user gesture and driven at the active tone frequency; it ramps down and stops
on silence, pause, reset, error, pause/resume, leaving Board mode, or page hide.
Audio failures are swallowed.

**Persistence.** `openStore({ schema: 1, keys: ['circuit', 'custom', 'settings',
'board', 'boardCustom', 'boardSketches', 'boardCustomParts'] })` stores the
schematic state, schematic snapshot, shared settings (`showVoltages`, `animate`,
`mode`, `boardSound`), current board sketch/wiring, custom board snapshot, saved
sketches and the custom part definition library. Board code is capped at 20,000
characters. `sanitizeBoard()` drops invalid parts, duplicate/used pins, wrong
pin kinds for RGB/analog/custom behaviors, fixes ids and clamps sensor/input
values. `sanitizeCustomDefs()` drops invalid definitions, enforces unique ids
and caps the library at 24. Sensor positions and the current board are persisted
without marking the example as "Edited"; code/wiring changes do.

## 4. Testing and measurements

**1.2.0**, as recorded at release:

- `npx jest test/apps/circuit-bench.test.ts test/apps/circuit-bench-board.test.ts test/apps/circuit-bench-arduino.test.ts test/apps/circuit-bench-library.test.ts test/apps/circuit-bench-parts.test.ts --runInBand`:
  **153 tests passed** across five suites. The new `circuit-bench-parts.test.ts` adds 20 tests for
  pin allocation, sanitizing, switch/PIR/relay/analog behavior, 74HC595 shiftOut + latch, Stepper
  angles/errors, custom definition validation/edit/cap, custom inputs/outputs, copy parity and the
  four new presets.
- `MINIAPPS_BROWSER=1 npx jest test/apps/circuit-bench.browser.test.ts --runInBand`: **10 tests
  passed** — 1.0.0 data, edited sketches/undo, serial/plotter, error line, old parts at 320/390 px,
  eight new built-in parts at 320/390 px, new presets driving relay/7-seg/stepper, and a custom
  part built → used → adjusted → reloaded → edited → deleted in the real UI.
- `npm run test:browser`: **31 tests passed** across the shared browser suites.
- `npm run miniapps -- screenshots circuit-bench`: **12 store images** regenerated and reviewed,
  adding PIR alarm (dark), seven-segment counter (light) and the custom part builder (dark).
- `npm run miniapps -- build circuit-bench`: **112.5 KB package, 415.8 KB unpacked, 24 files** —
  well under the 1 MiB recommended budget.
- Before signing, the only Jest failure was the expected `published.test.ts` catalog mismatch
  (all other 65 suites passed); `verify` reported the same pre-publish note. After signing both
  pass: `npx jest test/published.test.ts test/platform.test.ts test/apps/circuit-bench*.test.ts
  --runInBand` → **7 suites / 176 tests passed** and `npm run miniapps -- verify` → `verify: ok`.
- `npm run miniapps -- publish circuit-bench`: published **1.2.0** (115,185-byte package, 24
  files, 12 screenshots), catalog signed as **sequence 64**, `publishedAt`
  `2026-12-31T06:51:43.350Z`.

**1.1.0**, as recorded at release:

- `npx jest test/apps/circuit-bench.test.ts test/apps/circuit-bench-board.test.ts test/apps/circuit-bench-arduino.test.ts test/apps/circuit-bench-library.test.ts --runInBand`:
  **133 tests passed** across four suites — schematic, board, 78 Arduino acceptance
  cases (values, syntax, timing, pins, modules, workflow) and saved sketches/plotter/library code.
- `MINIAPPS_BROWSER=1 npx jest test/apps/circuit-bench.browser.test.ts --runInBand`:
  **6 tests passed** (run twice consecutively) — opening 1.0.0 data, separate edited
  sketches and Undo, serial input driving an LED, live plotter, error-line jump, and
  every new part at 320 and 390 px with no overflow.
- `npm run test:browser`: **31 tests passed** across the existing shared browser suites.
- Full `npx jest` before signing: **65 suites / 1,370 tests passed**; the only failure was
  `published.test.ts` reporting the expected pre-publish catalog mismatch for 1.1.0
  (19 opt-in browser suites / 230 tests skipped). After signing, `test/published.test.ts`
  and `verify` pass.
- `npm run miniapps -- screenshots circuit-bench`: **9 store images** regenerated and
  reviewed, including Weather LCD (light) and Distance plotter (dark).
- `npm run miniapps -- build circuit-bench`: **99.2 KB package, 351.2 KB unpacked,
  23 files** — under the 1 MiB recommended budget.
- `npm run miniapps -- publish circuit-bench`: published **1.1.0** (101,602-byte
  package, 23 files, 9 screenshots), catalog signed as **sequence 62**, then `verify: ok`.

**1.0.0**, as recorded at release:

- `npx jest test/apps/circuit-bench.test.ts test/apps/circuit-bench-board.test.ts --runInBand`:
  **49 tests passed** (24 schematic + 25 board).
  - Schematic: grid adjacency, SI parsing/formatting/ranges, preset validity,
    en/ko copy parity, LED loop vs Ohm's law, all presets for power balance and
    KCL, open switch, series/parallel/divider/two-LED/bridge values, LED
    overcurrent, shorted battery, reversed LED, series LED convergence,
    resistor overpower, idle/empty circuits, parallel batteries, sanitizing.
  - Board: pin helpers, part allocation and limits, RGB PWM requirements,
    sanitizing, runtime reset/silence, Blink schedule, button/INPUT_PULLUP,
    floating and non-PWM warnings, Serial formatting, analog conversion and
    `map`/`round`, PWM/RGB mixing, no-resistor warning, Servo/tone/motor, built-in
    L, `#define`/functions/loops, compile/runtime errors with lines, infinite
    loop guard, no-delay `millis()` loop, all nine presets compiling and running
    3 simulated seconds with zero warnings, intended readings for Night light,
    Knob servo, RGB mixer, Temp alarm and Melody, and copy parity.
- `npx jest`: **64 suites passed, 18 skipped; 1,287 tests passed, 224 skipped**
  (the skipped suites are the opt-in browser files).
- `npm run test:browser`: **31 tests passed** across the existing shared browser
  suites and Borderfall's flows.
- Ad-hoc Puppeteer checks (not committed, per the repo rule that shared browser
  files are maintained separately), 390 × 900 phone viewport:
  - Schematic regression flow: **25/25 checks passed** (building, editing,
    probing, reset, custom snapshot, persistence, overflow at 320/390/768/1100).
  - Board flow: **57/57 checks passed**, no console errors: Blink on/off timing
    and pin monitor, pause/resume, reset, Button hold + serial, Night light
    slider and LED off, Knob servo 90→180°, RGB mixer serial/hash and canvas pot
    drag, Temp alarm 35→20 °C, Melody tone frequency, Fade, compile error and
    recovery, Reset example, runtime error line, infinite loop guard, Blank,
    six-part limit + refuse seventh with toast, delete/select-next, pin change,
    no-resistor overcurrent warning, reset restore, My sketch snapshot/restore,
    Schematic↔Board switching, reload persistence, no horizontal overflow.
  - Extra checks: canvas pushbutton hold/release, Tab insertion stopping the
    sketch, Sound toggle state, and leaving/returning while a melody runs
    without errors.
- `npm run miniapps -- screenshots circuit-bench`: seven store images written
  and reviewed: LED loop (light), Two LEDs (dark), resistor inspector (light),
  divider readout (dark), Board Blink (light), Night light workbench (dark),
  RGB mixer editor + serial + pin monitor (light).
- `npm run miniapps -- build circuit-bench`: **80.0 KB package, 295.3 KB
  unpacked, 18 files** — well under the 1 MiB recommended budget.
- `npm run miniapps -- publish circuit-bench`: published **1.0.0** (81,921-byte
  package, 18 files, 7 screenshots), catalog signed as **sequence 61**, then
  `verify: ok`.

## 5. Limitations

- **Not an AVR emulator / C++ compiler.** Board lab interprets an Arduino-style subset. There are no
  structs, classes, pointers, reference parameters or function-like macros, and no libraries beyond
  Servo, DHT, Adafruit_NeoPixel, LiquidCrystal_I2C and Stepper. Hardware timers, EEPROM and SPI are
  missing. The joystick, keypad, IR, OLED and RTC parts from larger simulators are not built in.
- **Numeric behaviour.** Stored integers wrap as on an Uno; intermediate results do not. Floats are
  double precision. `Stepper.step()` updates the angle immediately instead of blocking for the
  time implied by `setSpeed()`.
- **Fast multiplexing.** The canvas shows the state at each frame, so software PWM or a multiplexed
  display flickers instead of blending. The 7-segment part is a single common-cathode digit behind a
  74HC595; multi-digit multiplexing and decimal point are not modelled separately.
- **Virtual wiring.** Parts connect to the board by pin assignment and the
  workbench draws the jumper wires; 5V/GND returns are implicit rather than
  free-form breadboard routing. Pins are exclusive between parts. Maximum eight
  parts.
- **Sensors.** Photoresistor, temperature, potentiometer, soil moisture, gas,
  flame and force values are sliders, not physics simulations; the temperature
  sensor follows a TMP36-style curve. The photoresistor and new analog sensors are
  linear (0–100% → 0–1023). PIR motion is toggled by tapping the card.
- **Custom parts.** Eight one-pin behavior templates only; no arbitrary code,
  multi-pin custom parts or live updating of parts already placed on a board.
  Definitions live on this device (max 24), and a part snapshot in a saved sketch
  keeps its original settings if the definition is edited or deleted.
- **Audio.** Buzzer sound is an optional triangle-wave Web Audio tone; it may be
  blocked by browser autoplay policy until a user taps Run/Sound. Only the first
  active buzzer is sounded; all buzzers show visual waves.
- **Schematic lab.** Steady-state DC only; no capacitors, inductors, AC,
  dependent sources or transients; fixed 9 × 9 lattice with one part per edge;
  five part types. Adding/placing parts is pointer-driven, with the parts list
  and inspector as keyboard/screen-reader controls.
- **Testing environment.** Chromium via Puppeteer at phone, small-phone, tablet
  and desktop widths. Real iOS WKWebView and Android WebView hardware were not
  available; code uses baseline-compatible APIs and guards optional calls.

## 6. Commands

```bash
npm run miniapps -- preview circuit-bench
npm run miniapps -- screenshots circuit-bench
npx jest test/apps/circuit-bench.test.ts test/apps/circuit-bench-board.test.ts test/apps/circuit-bench-arduino.test.ts test/apps/circuit-bench-library.test.ts test/apps/circuit-bench-parts.test.ts --runInBand
MINIAPPS_BROWSER=1 npx jest test/apps/circuit-bench.browser.test.ts --runInBand
npm run miniapps -- build circuit-bench
npm run miniapps -- verify
```

Published with the owner's `sobabear-2026-a` signing key on 2026-12-31:
**1.0.0** at `2026-12-31T02:02:08.982Z` (catalog sequence 61), **1.1.0** at
`2026-12-31T03:12:06.543Z` (catalog sequence 62) and **1.2.0** at
`2026-12-31T06:51:43.350Z` (catalog sequence 64). Immutable packages, web
copies, screenshots, `releases.json` and the signed catalog live under
`public/mini-apps/v1/`; any later change needs a version bump and a fresh signed
publish. Pushing to the deploy branch publishes the static catalog to the site.
