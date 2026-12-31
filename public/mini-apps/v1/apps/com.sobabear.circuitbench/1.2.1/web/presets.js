/**
 * Example circuits for Circuit Bench. Every part sits on one edge between two
 * neighboring dots of the 9 × 9 board, so the same model powers examples,
 * stored circuits and circuits drawn by hand.
 *
 * The example loops use columns 1–7 and rows 1–7, leaving one empty ring of
 * dots around them for labels and for the user's own wiring.
 */
import { cloneComponents, nodeIndex } from './circuit.js';

const N = (col, row) => nodeIndex(col, row);

function builder() {
  const list = [];
  const add = (type, a, b, extra = {}) => {
    const prefix = { battery: 'B', resistor: 'R', led: 'D', switch: 'S', wire: 'W' }[type];
    const used = new Set(list.map((component) => component.id));
    let n = 1;
    while (used.has(`${prefix}${n}`)) n += 1;
    list.push({ id: `${prefix}${n}`, type, a: N(a[0], a[1]), b: N(b[0], b[1]), ...extra });
  };
  return {
    list,
    wire: (a, b) => add('wire', a, b),
    wirePath: (points) => {
      for (let i = 0; i < points.length - 1; i += 1) add('wire', points[i], points[i + 1]);
    },
    battery: (a, b, value) => add('battery', a, b, { value }),
    resistor: (a, b, value) => add('resistor', a, b, { value }),
    led: (a, b, color) => add('led', a, b, { color }),
    toggle: (a, b, closed) => add('switch', a, b, { closed }),
  };
}

/** Default: 5 V → switch → 330 Ω → red LED → back to battery. */
function ledLoop() {
  const b = builder();
  b.battery([1, 4], [1, 5], 5);
  b.toggle([3, 1], [4, 1], true);
  b.resistor([5, 1], [6, 1], 330);
  b.led([7, 4], [7, 5], 'red');
  b.wirePath([[1, 4], [1, 3], [1, 2], [1, 1], [2, 1], [3, 1]]);
  b.wire([4, 1], [5, 1]);
  b.wirePath([[6, 1], [7, 1], [7, 2], [7, 3], [7, 4]]);
  b.wirePath([[7, 5], [7, 6], [7, 7], [6, 7], [5, 7], [4, 7], [3, 7], [2, 7], [1, 7], [1, 6], [1, 5]]);
  return b.list;
}

/** 9 V → switch → 220 Ω → 470 Ω → back. */
function seriesLoop() {
  const b = builder();
  b.battery([1, 4], [1, 5], 9);
  b.toggle([3, 1], [4, 1], true);
  b.resistor([5, 1], [6, 1], 220);
  b.resistor([7, 3], [7, 4], 470);
  b.wirePath([[1, 4], [1, 3], [1, 2], [1, 1], [2, 1], [3, 1]]);
  b.wire([4, 1], [5, 1]);
  b.wirePath([[6, 1], [7, 1], [7, 2], [7, 3]]);
  b.wirePath([[7, 4], [7, 5], [7, 6], [7, 7], [6, 7], [5, 7], [4, 7], [3, 7], [2, 7], [1, 7], [1, 6], [1, 5]]);
  return b.list;
}

/** 9 V across a 1 kΩ branch and a 2.2 kΩ branch. */
function parallelBranches() {
  const b = builder();
  b.battery([1, 4], [1, 5], 9);
  b.resistor([2, 3], [2, 4], 1000);
  b.resistor([6, 3], [6, 4], 2200);
  b.wirePath([[1, 4], [1, 3], [1, 2], [1, 1], [2, 1], [3, 1], [4, 1], [5, 1], [6, 1]]);
  b.wirePath([[1, 7], [2, 7], [3, 7], [4, 7], [5, 7], [6, 7]]);
  b.wirePath([[1, 7], [1, 6], [1, 5]]);
  b.wirePath([[2, 1], [2, 2], [2, 3]]);
  b.wirePath([[2, 4], [2, 5], [2, 6], [2, 7]]);
  b.wirePath([[6, 1], [6, 2], [6, 3]]);
  b.wirePath([[6, 4], [6, 5], [6, 6], [6, 7]]);
  return b.list;
}

/** 9 V → 10 kΩ → open 2.88 V tap → 4.7 kΩ → back. */
function voltageDivider() {
  const b = builder();
  b.battery([1, 4], [1, 5], 9);
  b.resistor([5, 2], [5, 3], 10000);
  b.resistor([5, 4], [5, 5], 4700);
  b.wirePath([[1, 4], [1, 3], [1, 2], [1, 1], [2, 1], [3, 1], [4, 1], [5, 1]]);
  b.wire([5, 1], [5, 2]);
  b.wire([5, 3], [5, 4]);
  b.wire([5, 5], [5, 6]);
  b.wire([5, 6], [5, 7]);
  b.wirePath([[5, 7], [4, 7], [3, 7], [2, 7], [1, 7], [1, 6], [1, 5]]);
  b.wirePath([[5, 4], [6, 4], [7, 4]]);
  return b.list;
}

/** 5 V across a red LED branch (220 Ω) and a green LED branch (330 Ω). */
function twoLeds() {
  const b = builder();
  b.battery([1, 4], [1, 5], 5);
  b.resistor([2, 3], [2, 4], 220);
  b.led([2, 4], [2, 5], 'red');
  b.resistor([6, 3], [6, 4], 330);
  b.led([6, 4], [6, 5], 'green');
  b.wirePath([[1, 4], [1, 3], [1, 2], [1, 1], [2, 1], [3, 1], [4, 1], [5, 1], [6, 1]]);
  b.wirePath([[1, 7], [2, 7], [3, 7], [4, 7], [5, 7], [6, 7]]);
  b.wirePath([[1, 7], [1, 6], [1, 5]]);
  b.wirePath([[2, 1], [2, 2], [2, 3]]);
  b.wirePath([[2, 5], [2, 6], [2, 7]]);
  b.wirePath([[6, 1], [6, 2], [6, 3]]);
  b.wirePath([[6, 5], [6, 6], [6, 7]]);
  return b.list;
}

/** Balanced Wheatstone bridge: 1 kΩ : 3 kΩ and 2 kΩ : 6 kΩ with a 1 kΩ bridge. */
function balancedBridge() {
  const b = builder();
  b.battery([1, 4], [1, 5], 9);
  b.resistor([2, 2], [2, 3], 1000);
  b.resistor([2, 4], [2, 5], 3000);
  b.resistor([5, 2], [5, 3], 2000);
  b.resistor([5, 4], [5, 5], 6000);
  b.resistor([3, 4], [4, 4], 1000);
  b.wirePath([[1, 4], [1, 3], [1, 2], [1, 1], [2, 1], [3, 1], [4, 1], [5, 1]]);
  b.wirePath([[1, 7], [2, 7], [3, 7], [4, 7], [5, 7]]);
  b.wirePath([[1, 7], [1, 6], [1, 5]]);
  b.wire([2, 1], [2, 2]);
  b.wire([2, 3], [2, 4]);
  b.wire([2, 5], [2, 6]);
  b.wire([2, 6], [2, 7]);
  b.wire([5, 1], [5, 2]);
  b.wire([5, 3], [5, 4]);
  b.wire([5, 5], [5, 6]);
  b.wire([5, 6], [5, 7]);
  b.wire([2, 4], [3, 4]);
  b.wire([4, 4], [5, 4]);
  return b.list;
}

export const PRESETS = [
  { id: 'led', icon: 'led', nameKey: 'preset.led.name', chipKey: 'preset.led.chip', descKey: 'preset.led.desc', components: ledLoop() },
  { id: 'series', icon: 'resistor', nameKey: 'preset.series.name', chipKey: 'preset.series.chip', descKey: 'preset.series.desc', components: seriesLoop() },
  { id: 'parallel', icon: 'parallel', nameKey: 'preset.parallel.name', chipKey: 'preset.parallel.chip', descKey: 'preset.parallel.desc', components: parallelBranches() },
  { id: 'divider', icon: 'divider', nameKey: 'preset.divider.name', chipKey: 'preset.divider.chip', descKey: 'preset.divider.desc', components: voltageDivider() },
  { id: 'two-led', icon: 'led', nameKey: 'preset.two-led.name', chipKey: 'preset.two-led.chip', descKey: 'preset.two-led.desc', components: twoLeds() },
  { id: 'bridge', icon: 'bridge', nameKey: 'preset.bridge.name', chipKey: 'preset.bridge.chip', descKey: 'preset.bridge.desc', components: balancedBridge() },
  { id: 'blank', icon: 'blank', nameKey: 'preset.blank.name', chipKey: 'preset.blank.chip', descKey: 'preset.blank.desc', components: [] },
];

export const PRESET_IDS = PRESETS.map((preset) => preset.id);
export const DEFAULT_PRESET_ID = 'led';

export function getPreset(id) {
  return PRESETS.find((preset) => preset.id === id) || null;
}

export function circuitFromPreset(id) {
  const preset = getPreset(id);
  if (!preset) return null;
  return { sourceId: preset.id, modified: false, components: cloneComponents(preset.components) };
}
