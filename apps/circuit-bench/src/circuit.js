/**
 * Circuit Bench — pure DC circuit model, parser and modified nodal analysis.
 *
 * No DOM access here, so every calculation runs in Jest. The UI keeps the same
 * data shape: a list of two-terminal components placed on edges of a 9 × 9 grid.
 */

export const GRID = 9;
export const NODE_COUNT = GRID * GRID;

/** Logical drawing board and node spacing (the canvas scales this to fit). */
export const VIEW = 360;
export const PAD = 24;
export const CELL = 39;

/** Model constants. The UI repeats these in the "How the model works" note. */
export const BATTERY_RINT = 0.05; // ohms in series with an ideal source
export const LED_RD = 20; // ohms of dynamic series resistance when an LED conducts
export const LED_OVERCURRENT = 0.025; // A, above a typical 20 mA indicator LED
export const RESISTOR_RATED_POWER = 0.25; // W, a common 1/4 W resistor

export const RESISTOR_MIN = 0.1;
export const RESISTOR_MAX = 10e6;
export const BATTERY_MIN = 0.5;
export const BATTERY_MAX = 24;

export const LED_COLORS = {
  red: { vf: 1.8, hex: '#ff6b5e' },
  yellow: { vf: 2.0, hex: '#ffd23f' },
  green: { vf: 2.2, hex: '#5ee07a' },
  blue: { vf: 3.0, hex: '#6aa9ff' },
  white: { vf: 3.2, hex: '#f3f6f8' },
};

export const COMPONENT_TYPES = ['battery', 'resistor', 'led', 'switch', 'wire'];

function ledColorOf(color) {
  return Object.prototype.hasOwnProperty.call(LED_COLORS, color) ? color : 'red';
}

// ------------------------------------------------------------------ grid

export function validNode(index) {
  return Number.isInteger(index) && index >= 0 && index < NODE_COUNT;
}

export function nodeIndex(col, row) {
  return row * GRID + col;
}

export function nodeCol(index) {
  return index % GRID;
}

export function nodeRow(index) {
  return Math.floor(index / GRID);
}

export function nodePoint(index) {
  return { x: PAD + nodeCol(index) * CELL, y: PAD + nodeRow(index) * CELL };
}

/** True when two nodes are next to each other horizontally or vertically. */
export function adjacent(a, b) {
  if (!validNode(a) || !validNode(b)) return false;
  return Math.abs(nodeCol(a) - nodeCol(b)) + Math.abs(nodeRow(a) - nodeRow(b)) === 1;
}

/** Order-independent key for the grid edge between two neighboring nodes. */
export function edgeKey(a, b) {
  return a < b ? `${a}:${b}` : `${b}:${a}`;
}

// ------------------------------------------------------------------ values

const PREFIX = { p: 1e-12, n: 1e-9, u: 1e-6, µ: 1e-6, μ: 1e-6, m: 1e-3, k: 1e3, K: 1e3, M: 1e6, G: 1e9 };
const SI_STEPS = [
  [1e9, 'G'],
  [1e6, 'M'],
  [1e3, 'k'],
  [1, ''],
  [1e-3, 'm'],
  [1e-6, 'µ'],
  [1e-9, 'n'],
  [1e-12, 'p'],
];

/**
 * Parses a component value such as "4.7k", "330", "1M", "9V" or "5 V".
 * Returns NaN when the text is not a number or falls outside the part's range.
 * @param {string} text
 * @param {'resistor'|'battery'|string} [type]
 */
export function parseValue(text, type = '') {
  let raw = String(text ?? '').trim().replace(/[,\s]/g, '');
  if (!raw) return NaN;
  raw = raw.replace(/(ohms?|Ω|volts?|v)$/i, '');
  // The prefix class is case-sensitive on purpose: m is milli and M is mega.
  const strict = /^([+-]?(?:\d+\.?\d*|\.\d+))(?:[eE]([+-]?\d+))?([pnuµmμkKMG])?$/.exec(raw);
  if (!strict) return NaN;
  const prefix = strict[3] || '';
  if (prefix && !(prefix in PREFIX)) return NaN;
  const base = Number(`${strict[1]}${strict[2] ? `e${strict[2]}` : ''}`);
  if (!Number.isFinite(base)) return NaN;
  const value = base * (prefix ? PREFIX[prefix] : 1);
  if (!Number.isFinite(value) || value <= 0) return NaN;
  if (type === 'resistor') return value >= RESISTOR_MIN && value <= RESISTOR_MAX ? value : NaN;
  if (type === 'battery') return value >= BATTERY_MIN && value <= BATTERY_MAX ? value : NaN;
  return value;
}

/** Formats a number with an SI prefix, e.g. 0.00914 A → "9.14 mA". */
export function formatSI(value, unit = '', digits = 3) {
  if (!Number.isFinite(value)) return '—';
  if (value === 0) return `0 ${unit}`.trim();
  const abs = Math.abs(value);
  const [scale, prefix] = SI_STEPS.find(([size]) => abs >= size) || SI_STEPS[SI_STEPS.length - 1];
  const text = Number((value / scale).toPrecision(digits)).toString();
  return `${text} ${prefix}${unit}`.trim();
}

/** Compact editable text for an input, e.g. 4700 Ω → "4.7k". */
export function formatEditable(value) {
  if (!Number.isFinite(value)) return '';
  const abs = Math.abs(value);
  // Keep ordinary values such as 0.5 or 330 plain; only shorten thousands and up.
  const [scale, prefix] = SI_STEPS.find(([size]) => size >= 1 && abs >= size) || [1, ''];
  return `${Number((value / scale).toPrecision(6)).toString()}${prefix}`;
}

// ------------------------------------------------------------------ components

export function defaultComponent(type, a, b, id) {
  const base = { id, type, a, b };
  if (type === 'battery') return { ...base, value: 5 };
  if (type === 'resistor') return { ...base, value: 330 };
  if (type === 'led') return { ...base, color: 'red' };
  if (type === 'switch') return { ...base, closed: true };
  return base;
}

/** Next free display id for a part type: B1, R2, D1, S1, W7… */
export function nextId(type, components) {
  const prefix = { battery: 'B', resistor: 'R', led: 'D', switch: 'S', wire: 'W' }[type] || 'X';
  const used = new Set(components.map((component) => component.id));
  let n = 1;
  while (used.has(`${prefix}${n}`)) n += 1;
  return `${prefix}${n}`;
}

export function cloneComponents(components) {
  return components.map((component) => ({ ...component }));
}

export function componentOnEdge(components, a, b) {
  const key = edgeKey(a, b);
  return components.find((component) => edgeKey(component.a, component.b) === key) || null;
}

/**
 * Validates untrusted stored data and returns a clean circuit or null.
 * Invalid parts, duplicate edges and out-of-range values are dropped.
 */
export function sanitizeCircuit(raw) {
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.components)) return null;
  const components = [];
  const seenEdges = new Set();
  const seenIds = new Set();
  for (const item of raw.components.slice(0, 200)) {
    if (!item || typeof item !== 'object' || !COMPONENT_TYPES.includes(item.type)) continue;
    const { a, b, type } = item;
    if (!validNode(a) || !validNode(b) || !adjacent(a, b)) continue;
    const key = edgeKey(a, b);
    if (seenEdges.has(key)) continue;
    let id = typeof item.id === 'string' && /^[A-Za-z][A-Za-z0-9_-]{0,11}$/.test(item.id) ? item.id : null;
    if (!id || seenIds.has(id)) id = nextId(type, components);
    const clean = { id, type, a, b };
    if (type === 'battery') {
      const value = Number(item.value);
      if (!Number.isFinite(value) || value < BATTERY_MIN || value > BATTERY_MAX) continue;
      clean.value = value;
    } else if (type === 'resistor') {
      const value = Number(item.value);
      if (!Number.isFinite(value) || value < RESISTOR_MIN || value > RESISTOR_MAX) continue;
      clean.value = value;
    } else if (type === 'led') {
      clean.color = ledColorOf(item.color);
    } else if (type === 'switch') {
      clean.closed = Boolean(item.closed);
    }
    seenEdges.add(key);
    seenIds.add(id);
    components.push(clean);
  }
  const sourceId = typeof raw.sourceId === 'string' && /^[a-z][a-z0-9-]{0,30}$/.test(raw.sourceId) ? raw.sourceId : 'custom';
  return { sourceId, modified: Boolean(raw.modified), components };
}

// ------------------------------------------------------------------ solver

function solveLinear(matrix, rhs) {
  const n = rhs.length;
  for (let col = 0; col < n; col += 1) {
    let pivot = col;
    let best = Math.abs(matrix[col][col]);
    for (let row = col + 1; row < n; row += 1) {
      const value = Math.abs(matrix[row][col]);
      if (value > best) {
        best = value;
        pivot = row;
      }
    }
    if (!(best > 1e-15)) return null;
    if (pivot !== col) {
      const swap = matrix[col];
      matrix[col] = matrix[pivot];
      matrix[pivot] = swap;
      const swapRhs = rhs[col];
      rhs[col] = rhs[pivot];
      rhs[pivot] = swapRhs;
    }
    const pivotValue = matrix[col][col];
    for (let row = col + 1; row < n; row += 1) {
      const factor = matrix[row][col] / pivotValue;
      if (factor === 0) continue;
      matrix[row][col] = 0;
      for (let k = col + 1; k < n; k += 1) matrix[row][k] -= factor * matrix[col][k];
      rhs[row] -= factor * rhs[col];
    }
  }
  const x = new Float64Array(n);
  for (let row = n - 1; row >= 0; row -= 1) {
    let sum = rhs[row];
    for (let k = row + 1; k < n; k += 1) sum -= matrix[row][k] * x[k];
    x[row] = sum / matrix[row][row];
  }
  return x;
}

/**
 * Solves a DC circuit and returns node voltages, part readings, totals and
 * warnings. Accepts a circuit ({ components }) or a component array.
 *
 * Wires and closed switches are merged into supernodes with union-find.
 * Batteries are Norton equivalents of an ideal source plus 0.05 Ω internal
 * resistance, so short circuits stay finite and measurable. LEDs are
 * piecewise-linear: off below their forward voltage, then Vf + 20 Ω.
 */
export function solveCircuit(input) {
  const source = Array.isArray(input) ? input : input && input.components;
  const components = Array.isArray(source) ? source.filter((c) => c && COMPONENT_TYPES.includes(c.type) && validNode(c.a) && validNode(c.b) && adjacent(c.a, c.b)) : [];
  const emptyNodes = () => new Array(NODE_COUNT).fill(0);
  if (!Array.isArray(source)) {
    return { ok: false, error: 'invalid', nodes: emptyNodes(), supernodeOf: [], components: {}, totals: {}, warnings: [{ code: 'solve' }], status: 'error' };
  }

  // 1. Merge nodes joined by wires and closed switches.
  const parent = Array.from({ length: NODE_COUNT }, (_, i) => i);
  const find = (x) => {
    let node = x;
    while (parent[node] !== node) {
      parent[node] = parent[parent[node]];
      node = parent[node];
    }
    return node;
  };
  const union = (a, b) => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent[rb] = ra;
  };
  for (const c of components) {
    if (c.type === 'wire' || (c.type === 'switch' && c.closed)) union(c.a, c.b);
  }

  const firstBattery = components.find((c) => c.type === 'battery');
  const firstPart = components.find((c) => c.type !== 'wire');
  const groundNode = firstBattery ? firstBattery.b : firstPart ? firstPart.a : 0;
  const groundRoot = find(groundNode);

  const rootToSuper = new Map();
  const supernodeOf = new Array(NODE_COUNT);
  for (let i = 0; i < NODE_COUNT; i += 1) {
    const root = find(i);
    if (!rootToSuper.has(root)) rootToSuper.set(root, rootToSuper.size);
    supernodeOf[i] = rootToSuper.get(root);
  }
  const superCount = rootToSuper.size;
  const groundSuper = supernodeOf[groundNode];
  const indexOf = new Array(superCount).fill(-1);
  let unknownCount = 0;
  for (let s = 0; s < superCount; s += 1) {
    if (s !== groundSuper) {
      indexOf[s] = unknownCount;
      unknownCount += 1;
    }
  }

  // 2. Build and solve the linear system for a given set of LED states.
  const ledComponents = components.filter((c) => c.type === 'led');
  const ledIndex = new Map(ledComponents.map((c, i) => [c.id, i]));
  const vfFor = (c) => LED_COLORS[ledColorOf(c.color)].vf;

  const solveFor = (states) => {
    const matrix = Array.from({ length: unknownCount }, () => new Float64Array(unknownCount));
    const rhs = new Float64Array(unknownCount);
    for (let i = 0; i < unknownCount; i += 1) matrix[i][i] += 1e-12; // gmin keeps floating nodes finite

    const stampG = (a, b, g) => {
      const sa = supernodeOf[a];
      const sb = supernodeOf[b];
      if (sa === sb) return;
      const ia = indexOf[sa];
      const ib = indexOf[sb];
      if (ia >= 0) matrix[ia][ia] += g;
      if (ib >= 0) matrix[ib][ib] += g;
      if (ia >= 0 && ib >= 0) {
        matrix[ia][ib] -= g;
        matrix[ib][ia] -= g;
      }
    };
    const inject = (node, amount) => {
      const i = indexOf[supernodeOf[node]];
      if (i >= 0) rhs[i] += amount;
    };

    for (const c of components) {
      if (c.type === 'battery') {
        const g = 1 / BATTERY_RINT;
        stampG(c.a, c.b, g);
        const current = c.value * g;
        inject(c.a, current);
        inject(c.b, -current);
      } else if (c.type === 'resistor') {
        if (!(c.value > 0)) continue;
        stampG(c.a, c.b, 1 / c.value);
      } else if (c.type === 'led' && states[ledIndex.get(c.id)]) {
        const g = 1 / LED_RD;
        stampG(c.a, c.b, g);
        const current = vfFor(c) * g;
        inject(c.a, current);
        inject(c.b, -current);
      }
    }
    if (unknownCount === 0) return emptyNodes();
    const x = solveLinear(matrix, rhs);
    if (!x) return null;
    const voltages = new Array(NODE_COUNT);
    for (let i = 0; i < NODE_COUNT; i += 1) {
      const s = supernodeOf[i];
      voltages[i] = s === groundSuper ? 0 : x[indexOf[s]];
    }
    return voltages;
  };

  // 3. Iterate LED on/off states until they agree with the solved voltages.
  let states = ledComponents.map(() => false);
  let voltages = null;
  let converged = true;
  let iterations = 0;
  const seen = new Set();
  for (let iter = 0; iter < 40; iter += 1) {
    iterations = iter + 1;
    const key = states.map((on) => (on ? '1' : '0')).join('');
    if (seen.has(key)) {
      converged = false;
      break;
    }
    seen.add(key);
    const solved = solveFor(states);
    if (!solved) {
      return { ok: false, error: 'solve', nodes: emptyNodes(), supernodeOf, components: {}, totals: {}, warnings: [{ code: 'solve' }], status: 'error' };
    }
    voltages = solved;
    let changed = false;
    const next = ledComponents.map((c, i) => {
      const drop = solved[c.a] - solved[c.b];
      const vf = vfFor(c);
      if (states[i]) {
        const current = (drop - vf) / LED_RD;
        if (current < -1e-12) {
          changed = true;
          return false;
        }
        return true;
      }
      if (drop > vf + 1e-9) {
        changed = true;
        return true;
      }
      return false;
    });
    if (!changed) break;
    states = next;
  }
  // Always make sure voltages correspond to the final states (also after an
  // oscillation guard break).
  const finalVoltages = solveFor(states);
  if (finalVoltages) voltages = finalVoltages;
  if (!voltages) {
    return { ok: false, error: 'solve', nodes: emptyNodes(), supernodeOf, components: {}, totals: {}, warnings: [{ code: 'solve' }], status: 'error' };
  }

  // 4. Per-component readings.
  const readings = {};
  const warnings = [];
  const supply = new Float64Array(NODE_COUNT);
  let batteryCount = 0;
  let resistorCount = 0;
  let ledCount = 0;
  let switchCount = 0;
  let wireCount = 0;
  let sourceCurrent = 0;
  let sourcePower = 0;
  let loadPower = 0;
  let activity = 0;
  let hasShort = false;

  for (const c of components) {
    const voltage = voltages[c.a] - voltages[c.b];
    let current = 0;
    let power = 0;
    let extra = {};
    if (c.type === 'battery') {
      batteryCount += 1;
      current = (voltage - c.value) / BATTERY_RINT; // conventional current a → b inside the battery
      // gmin keeps floating nodes solvable; hide the picoamp leakage it leaves behind.
      if (Math.abs(current) < 1e-9) current = 0;
      const outputCurrent = current === 0 ? 0 : -current; // current leaving the + terminal
      const terminalPower = voltage * outputCurrent;
      sourceCurrent += outputCurrent;
      sourcePower += terminalPower;
      activity += Math.abs(outputCurrent);
      power = terminalPower;
      if (supernodeOf[c.a] === supernodeOf[c.b] || Math.abs(outputCurrent) > 50) {
        hasShort = true;
        warnings.push({ code: 'battery-short', id: c.id, current: Math.abs(outputCurrent) });
      }
      extra = { terminalVoltage: voltage, outputCurrent, supplying: outputCurrent >= 0 };
    } else if (c.type === 'resistor') {
      resistorCount += 1;
      current = voltage / c.value;
      if (Math.abs(current) < 1e-9) current = 0;
      power = current * current * c.value;
      loadPower += power;
      activity += Math.abs(current);
      if (power > RESISTOR_RATED_POWER + 1e-12) warnings.push({ code: 'resistor-overpower', id: c.id, power });
    } else if (c.type === 'led') {
      ledCount += 1;
      const on = Boolean(states[ledIndex.get(c.id)]);
      const vf = vfFor(c);
      if (on) {
        current = (voltage - vf) / LED_RD;
        if (current < 0 && current > -1e-9) current = 0;
      }
      if (current < 0 || Math.abs(current) < 1e-9) current = 0;
      power = voltage * current;
      loadPower += power;
      activity += current;
      const lit = on && current > 1e-5;
      extra = {
        on,
        lit,
        forwardVoltage: vf,
        brightness: Math.min(1, Math.max(0, current / 0.02)),
        color: ledColorOf(c.color),
      };
      if (current > LED_OVERCURRENT + 1e-12) warnings.push({ code: 'led-overcurrent', id: c.id, current });
    } else if (c.type === 'switch') {
      switchCount += 1;
      extra = { closed: Boolean(c.closed) };
    } else if (c.type === 'wire') {
      wireCount += 1;
    }
    readings[c.id] = { id: c.id, type: c.type, a: c.a, b: c.b, voltage, current, power, ...extra };
    supply[c.a] -= current;
    supply[c.b] += current;
  }

  // 5. Distribute currents through ideal wires and closed switches.
  // A spanning tree per supernode carries the net supply of each subtree; the
  // remaining non-tree edges carry zero. This satisfies KCL at every node.
  const wireAdj = Array.from({ length: NODE_COUNT }, () => []);
  for (const c of components) {
    if ((c.type === 'wire' || (c.type === 'switch' && c.closed)) && c.a !== c.b) {
      wireAdj[c.a].push({ to: c.b, component: c });
      wireAdj[c.b].push({ to: c.a, component: c });
    }
  }
  const visited = new Uint8Array(NODE_COUNT);
  const flows = new Map();
  for (let start = 0; start < NODE_COUNT; start += 1) {
    if (visited[start] || wireAdj[start].length === 0) continue;
    const order = [];
    const parentNode = new Array(NODE_COUNT).fill(-1);
    const parentComponent = new Array(NODE_COUNT).fill(null);
    const stack = [start];
    visited[start] = 1;
    while (stack.length) {
      const node = stack.pop();
      order.push(node);
      for (const edge of wireAdj[node]) {
        if (visited[edge.to]) continue;
        visited[edge.to] = 1;
        parentNode[edge.to] = node;
        parentComponent[edge.to] = edge.component;
        stack.push(edge.to);
      }
    }
    const subtree = new Float64Array(NODE_COUNT);
    for (const node of order) subtree[node] = supply[node];
    for (let k = order.length - 1; k >= 1; k -= 1) {
      const node = order[k];
      const parent = parentNode[node];
      const component = parentComponent[node];
      const flowToParent = subtree[node];
      const signed = component.a === node && component.b === parent ? flowToParent : -flowToParent;
      flows.set(component.id, Math.abs(signed) < 1e-9 ? 0 : signed);
      subtree[parent] += flowToParent;
    }
  }
  for (const c of components) {
    if (c.type === 'wire' || (c.type === 'switch' && c.closed)) {
      readings[c.id].current = flows.get(c.id) || 0;
    }
  }

  // 6. Status and informational warnings.
  if (batteryCount === 0) {
    warnings.unshift({ code: 'no-battery' });
  } else if (activity < 1e-6) {
    warnings.unshift({ code: 'open-circuit' });
  }
  if (!converged) warnings.push({ code: 'unstable' });

  let status = 'flowing';
  if (hasShort) status = 'short';
  else if (batteryCount === 0) status = 'idle';
  else if (activity < 1e-6) status = 'open';

  return {
    ok: true,
    error: null,
    nodes: voltages,
    supernodeOf,
    groundNode,
    components: readings,
    totals: {
      batteryCount,
      resistorCount,
      ledCount,
      switchCount,
      wireCount,
      partCount: batteryCount + resistorCount + ledCount + switchCount,
      sourceCurrent,
      sourcePower,
      loadPower,
      activity,
    },
    warnings,
    status,
    converged,
    iterations,
  };
}
