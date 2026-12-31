# Circuit Bench — design and implementation

Circuit Bench is an original mini-app in Open-Mini-Apps with two connected
labs:

- **Schematic** — build and probe steady-state DC circuits on a snap-to-grid
  board with a live nodal solver, animated current, node voltages and warnings.
- **Board** — an Arduino-style virtual workbench: a Bench Mini board, a sketch
  editor, a parts tray with nine interactive parts, nine starter sketches, a
  serial monitor, a pin monitor and live part inspectors.

It ships as a packaged web app (`com.sobabear.circuitbench`, slug
`circuit-bench`), runtime 1, fully offline, with no network origins and no
permissions.

## 1. Research

The first brief asked for a circuit-simulation mini-app that refers to an
existing community or GitHub project. The second asked for more parts and a
direction like an Arduino simulation website.

| Reference | What it contributed |
| --- | --- |
| [CircuitJS1](https://github.com/pfalstad/circuitjs1) by Paul Falstad and Iain Sharp (GPL-2.0) | The Schematic lab's interaction model: live schematic, moving current dots, node voltage readouts, in-place editing, click-to-toggle switches. |
| [Wokwi](https://wokwi.com) and its docs | Board lab shape: virtual board + parts + sketch editor + serial monitor, interactive buttons/knobs/sensors, starter sketches. |
| [Tinkercad Circuits](https://www.tinkercad.com/circuits) | Workbench feel: Arduino-style board, parts tray, RGB LED, potentiometer, photoresistor, TMP36-style temperature sensor, buzzer, servo, motor, Blink/Fade/Night light/Temp alarm-style starters. |
| [AVR8js](https://github.com/wokwi/avr8js) | A reference point for how real browser Arduino simulators are built (compiled AVR firmware + peripheral models); we deliberately did **not** vendor or reimplement AVR instructions. |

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
  miniapp.json          metadata; education, full offline, runtime 1, published 1.0.0
  icon.svg              original vector mark (central LED node + four traces)
  NOTICE.md             inspiration and license boundary
  DESIGN.md             this document
  screenshots.js        store-screenshot driver (not packaged)
  screenshots/          seven generated store images (schematic + board)
  src/index.html        page shell
  src/circuit.js        schematic model, parser, MNA solver, sanitizer
  src/presets.js        six schematic examples + blank board
  src/render.js         schematic Canvas 2D renderer
  src/board.js          Board lab pins, parts, runtime, board I/O, readings
  src/sketch.js         preprocessor, parser, generator interpreter, machine
  src/board-presets.js  nine starter sketches + virtual wiring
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

**Board and pins.** Bench Mini board illustrated on canvas: D2–D9 (5 V logic;
PWM on D3, D5, D6, D9), A0–A3 (10-bit ADC, 0–1023), a built-in L LED on D13
(also `LED_BUILTIN`), and visual 5V/GND header pads. Pin header shows activity
glow while running; analog pins glow with sensor readings.

**Parts.** Nine interactive part types in the tray, maximum six per workbench,
each on exclusive pins (RGB LEDs use three PWM pins):

| Part | Pins | Interaction / model |
| --- | --- | --- |
| LED | D2–D9 | Five colors; series resistor 220 Ω / 330 Ω / 1 kΩ / None (overcurrent warning). Brightness from solved current (20 mA = 100%); PWM average voltage. |
| RGB LED | three of D3/D5/D6/D9 | Three PWM channels mixed into a hex color; glow and leads colored by channel. |
| Pushbutton | D2–D9 | Hold on canvas or toggle in inspector; works with `INPUT_PULLUP`; floating `INPUT` warns. |
| Potentiometer | A0–A3 | Knob slider 0–100%; `analogRead` = round(position × 1023). Drag bar or knob graphic on canvas. |
| Photoresistor | A0–A3 | Light 0–100%; `analogRead` = round(light × 1023); glow/rays on canvas. |
| Temp sensor | A0–A3 | −10…50 °C; TMP36-style 0.5 V + 10 mV/°C, 5 V reference, 10-bit ADC. |
| Buzzer | D2–D9 | `tone(pin, freq[, duration])`, `noTone`, or continuous digital HIGH = 440 Hz. Visual waves; optional Web Audio triangle tone at low gain. |
| Servo motor | D2–D9 | `Servo name; name.attach(pin); name.write(angle)` (0–180°); arm drawn on canvas. |
| DC motor | D2–D9 | `analogWrite` duty 0–255 sets speed; non-PWM pins act as on/off with a warning; spinning rotor visual. |

Each part is wired to the board by its pin assignment; the workbench draws
colored bezier jumper wires from the selected header pads to the part cards.
Ground/power returns are implicit in this virtual wiring model.

**Runtime and I/O.** `createRuntime()` holds pin modes (INPUT / OUTPUT /
INPUT_PULLUP), PWM outputs, tone records with expiry times, servo attachments
and angles, serial buffer (capped at 5,000 characters), structured warnings and
pressed-button state. `createBoardIO(parts, runtime)` implements:

- `pinMode`, `digitalWrite`, `digitalRead`, `analogRead`, `analogWrite`
- `tone`, `noTone`
- Servo `attach` / `write` / `detach`
- serial write
- structured warnings: `bad-pin`, `not-output`, `no-pwm`, `floating-input`,
  `not-analog`, `no-sensor`, `servo-no-attach`, `led-overcurrent`, `bad-mode`

`computeBoardReadings(parts, runtime, simTime)` converts raw state into per-part
visual readings and warnings; it never mutates state.

**Sketch engine (`sketch.js`).**

- Preprocessor: converts `#define NAME value` on the same line to an untyped
  `const` (preserving line numbers), ignores `#include`/`#pragma`/directives.
- Lexer/parser: numbers, strings/chars, identifiers, comments; declarations
  with optional type words; `setup`/`loop`; other functions with parameters and
  `return`; blocks; `if`/`else`; `while`; `for`; `break`/`continue`;
  assignments and compound assignments; prefix/postfix `++`/`--`; ternary;
  `||`, `&&`, comparisons, arithmetic, unary operators; member calls
  (`Serial.print`, `Servo.write`).
- Unsupported syntax (arrays, `switch`, `do`, bitwise operators) produces a
  parser error with a line number rather than failing silently.
- Interpreter: tree-walking generator functions (`function*`) so `delay(ms)`
  suspends without blocking the UI. Function calls catch `return`; loops catch
  `break`/`continue`; recursion depth capped at 48.
- Machine: `start(now)` runs global declarations, `setup()` and enters `loop()`;
  `advance(now)` runs until the next `delay`, or until 40 loop iterations per
  slice (so a no-delay `loop()` still shares the frame). Loop back-edges carry a
  step checkpoint; 60,000 steps in one slice without a delay raises
  "This loop runs without delay(). Add delay() or use millis()." instead of
  freezing the page.
- Built-ins: `pinMode`, `digitalWrite`, `digitalRead`, `analogRead`,
  `analogWrite`, `delay`, `millis`, `micros`, `tone`, `noTone`, `min`, `max`,
  `abs`, `round`, `floor`, `ceil`, `sqrt`, `sq`, `pow`, `constrain`, `map`,
  `random`, `randomSeed`, `Serial.begin/print/println/available/read/flush`
  (`print`/`println` support optional `DEC`/`HEX`/`BIN` second argument), and
  `Servo.attach/write/detach`.
- Constants: `HIGH`, `LOW`, `INPUT`, `OUTPUT`, `INPUT_PULLUP`, `LED_BUILTIN` (13),
  `A0`–`A3` (14–17), `DEC`, `HEX`, `BIN`, `PI`, `true`, `false`.
- Errors: `SketchError` (compile) and `SketchRuntimeError` (runtime) carry a
  line number; Board lab shows "Line N: message" in the Sketch card.

**Starter sketches (9).** Blink, Button input, PWM fade, Night light, Knob
servo, Buzzer melody, RGB mixer, Temp alarm, Blank sketch. Each pairs code with
default parts; tapping a chip loads, saves, and auto-runs it. "My sketch" keeps
the last edited sketch/wiring when switching away; the header Reset button
restores the active example and reruns it.

**Board UI flow.**

- A top segmented control switches **Schematic / Board**. The selected mode is
  persisted.
- Board runbar: Run / Pause / Resume, Reset (runtime), Sound toggle, status pill
  (Ready / Running / Paused / Error) and simulated seconds.
- Workbench card: example chips, title/Edited badge/Reset, canvas, parts tray,
  contextual hint.
- Side column: Sketch card (dark textarea, 16 px mobile / 13 px desktop, soft
  wrap, Tab inserts two spaces, Ctrl/Cmd+Enter runs, error box), Serial monitor
  with Clear, and an inspector that shows a live **Pin monitor** by default or
  the selected part's controls and readouts.
- The inspector uses registered live spans updated in place while running, so
  slider drags and focused inputs are never destroyed by live data. Pin changes,
  color/resistor changes, add/delete, and code edits stop and reset the sketch;
  knob/light/temperature changes, button presses, and selection do not.
- Canvas gestures: tap a part card to select; hold a pushbutton card to press;
  drag horizontally on a knob/sensor card (or its bar) to adjust it. The canvas
  uses `touch-action: pan-y`, so vertical swipes still scroll the page.
- Canvas accessibility: `role="img"` with a live aria-label summarizing status
  and every part (e.g., "LED D9 On 13.3 mA 67%"), alongside the DOM inspector,
  pin monitor and sliders.

**Audio.** When Sound is on and the sketch is running with an active buzzer, one
triangle oscillator is created lazily after a user gesture and driven at the
active tone frequency; it ramps down and stops on silence, pause, reset, error,
pause/resume, leaving Board mode, or page hide. Audio failures are swallowed.

**Persistence.** `openStore({ schema: 1, keys: ['circuit', 'custom', 'settings',
'board', 'boardCustom'] })` stores the schematic state, schematic snapshot,
shared settings (`showVoltages`, `animate`, `mode`, `boardSound`), current board
sketch/wiring and custom board snapshot. Board code is capped at 20,000
characters. `sanitizeBoard()` drops invalid parts, duplicate/used pins, wrong
pin kinds for RGB, fixes ids and clamps knob/light/temperature values. Sensor
positions and the current board are persisted without marking the example as
"Edited"; code/wiring changes do.

## 4. Testing and measurements

Executed in this environment:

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

- **Not an AVR emulator / C++ compiler.** Board lab interprets an Arduino-style
  subset. Libraries beyond the built-ins (`Servo`, `Serial` methods) are not
  supported; there are no arrays, classes/structs, pointers, `switch`, `do`,
  bitwise operators, interrupts, timers, EEPROM, I²C/SPI, LCD, 7-segment or
  NeoPixel parts.
- **Numeric behaviour.** All numbers are JavaScript double precision; `int`
  declarations do not truncate and integer division stays fractional. Use
  `round()`/`floor()` in sketches. `micros()` is derived from simulated
  milliseconds. `Serial.read()` currently returns −1.
- **Virtual wiring.** Parts connect to the board by pin assignment and the
  workbench draws the jumper wires; 5V/GND returns are implicit rather than
  free-form breadboard routing. Pins are exclusive between parts. Maximum six
  parts.
- **Sensors.** Photoresistor, temperature and potentiometer values are sliders,
  not physics simulations; the temperature sensor follows a TMP36-style curve.
  The photoresistor is linear (light 0–100% → 0–1023).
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
npx jest test/apps/circuit-bench.test.ts test/apps/circuit-bench-board.test.ts --runInBand
npm run miniapps -- build circuit-bench
npm run miniapps -- verify
```

Published as 1.0.0 with the owner's `sobabear-2026-a` signing key on
2026-12-31 (`publishedAt` `2026-12-31T02:02:08.982Z`). Immutable package, web
copy, screenshots, `releases.json` and the signed catalog live under
`public/mini-apps/v1/`; any later change needs a version bump and a fresh signed
publish. Pushing to the deploy branch publishes the static catalog to the site.
