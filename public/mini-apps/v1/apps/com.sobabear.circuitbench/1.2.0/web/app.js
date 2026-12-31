import { createI18n, h, header, host, render, segments, toast } from './kit/kit.js';
import { openStore } from './kit/store.js';
import {
  LED_COLORS,
  NODE_COUNT,
  VIEW,
  adjacent,
  cloneComponents,
  componentOnEdge,
  defaultComponent,
  edgeKey,
  formatEditable,
  formatSI,
  nextId,
  nodePoint,
  parseValue,
  sanitizeCircuit,
  solveCircuit,
} from './circuit.js';
import { DEFAULT_PRESET_ID, PRESETS, PRESET_IDS, circuitFromPreset, getPreset } from './presets.js';
import { renderBoard } from './render.js';
import { createBoardLab } from './board-view.js';
import { icon } from './icons.js';
import { STRINGS } from './strings.js';

const t = createI18n(STRINGS);
document.documentElement.lang = t.locale;
document.title = t('title');
const root = document.getElementById('app');

const store = await openStore({ schema: 1, keys: ['circuit', 'custom', 'settings', 'board', 'boardCustom', 'boardSketches', 'boardCustomParts'] });

const motionQuery = typeof window.matchMedia === 'function' ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
let reduceMotion = Boolean(motionQuery && motionQuery.matches);

function normalizeStored(raw) {
  const clean = sanitizeCircuit(raw);
  if (!clean) return null;
  if (clean.sourceId !== 'custom' && !PRESET_IDS.includes(clean.sourceId)) clean.sourceId = 'custom';
  return clean;
}

const savedSettings = await store.get('settings');
const savedCircuit = normalizeStored(await store.get('circuit'));
const savedCustom = normalizeStored(await store.get('custom'));
const boardMemory = {
  current: (await store.get('board')) || null,
  custom: (await store.get('boardCustom')) || null,
  sketches: (await store.get('boardSketches')) || null,
  partDefs: (await store.get('boardCustomParts')) || null,
};

const state = {
  circuit: savedCircuit || circuitFromPreset(DEFAULT_PRESET_ID),
  custom: savedCustom && savedCustom.components.length
    ? { sourceId: 'custom', modified: false, components: cloneComponents(savedCustom.components) }
    : null,
  settings: {
    showVoltages: savedSettings ? savedSettings.showVoltages !== false : true,
    animate: savedSettings ? savedSettings.animate !== false : true,
    mode: savedSettings && savedSettings.mode === 'board' ? 'board' : 'schematic',
    boardSound: savedSettings ? savedSettings.boardSound !== false : true,
  },
  sim: null,
  tool: 'probe',
  selectedId: null,
  selectedNode: null,
  pendingNode: null,
  drag: null,
  hint: null,
};

if (state.circuit.sourceId === 'custom') {
  if (state.circuit.components.length === 0) state.circuit = circuitFromPreset('blank');
  else state.custom = { sourceId: 'custom', modified: false, components: cloneComponents(state.circuit.components) };
}
state.sim = solveCircuit(state.circuit);

let canvasEl = null;
let hintEl = null;
let rafId = 0;
let resizeObserver = null;
let boardLab = null;

// ------------------------------------------------------------------ persistence

function persistCircuit() {
  store.set('circuit', state.circuit).catch(() => {});
  if (state.circuit.sourceId === 'custom' && state.circuit.components.length > 0) {
    state.custom = { sourceId: 'custom', modified: false, components: cloneComponents(state.circuit.components) };
    store.set('custom', state.custom).catch(() => {});
  }
}

function persistSettings() {
  store.set('settings', state.settings).catch(() => {});
}

function saveCurrentAsCustom() {
  if (!state.circuit.modified || state.circuit.components.length === 0) return;
  state.custom = { sourceId: 'custom', modified: false, components: cloneComponents(state.circuit.components) };
  store.set('custom', state.custom).catch(() => {});
}

// ------------------------------------------------------------------ state helpers

function findComponent(id) {
  return state.circuit.components.find((component) => component.id === id) || null;
}

function currentCircuitMeta() {
  if (state.circuit.sourceId !== 'custom') {
    const preset = getPreset(state.circuit.sourceId);
    if (preset) return { name: t(preset.nameKey), desc: t(preset.descKey), icon: preset.icon };
  }
  return { name: t('myCircuit'), desc: t('myCircuitDesc'), icon: 'bookmark' };
}

function statusKey(sim) {
  if (!sim || !sim.ok) return 'status.error';
  if (sim.status === 'short') return 'status.short';
  if (sim.status === 'open') return 'status.open';
  if (sim.status === 'idle') return 'status.idle';
  return 'status.flowing';
}

function warningLevel(warning) {
  return warning.code === 'battery-short' || warning.code === 'led-overcurrent' || warning.code === 'resistor-overpower' ? 'danger' : 'info';
}

function warningText(warning) {
  if (warning.code === 'battery-short') return t('warn.batteryShort', { id: warning.id, current: formatSI(warning.current, 'A') });
  if (warning.code === 'led-overcurrent') return t('warn.ledOvercurrent', { id: warning.id, current: formatSI(warning.current, 'A') });
  if (warning.code === 'resistor-overpower') return t('warn.resistorOverpower', { id: warning.id, power: formatSI(warning.power, 'W') });
  if (warning.code === 'open-circuit') return t('warn.openCircuit');
  if (warning.code === 'no-battery') return t('warn.noBattery');
  if (warning.code === 'unstable') return t('warn.unstable');
  return t('warn.solve');
}

function isOccupied(a, b) {
  return Boolean(componentOnEdge(state.circuit.components, a, b));
}

function buildLabels() {
  const labels = {};
  for (const component of state.circuit.components) {
    if (component.type === 'wire') continue;
    if (component.type === 'battery') labels[component.id] = `${component.id} ${formatSI(component.value, 'V')}`;
    else if (component.type === 'resistor') labels[component.id] = `${component.id} ${formatSI(component.value, 'Ω')}`;
    else if (component.type === 'led') labels[component.id] = `${component.id} ${t(`ledColor.${component.color}`)}`;
    else if (component.type === 'switch') labels[component.id] = `${component.id} ${component.closed ? t('closed') : t('open')}`;
  }
  return labels;
}

function hintText() {
  if (state.hint) return state.hint;
  const drag = state.drag;
  if (state.tool !== 'probe') {
    const part = t(`part.${state.tool}`);
    if (drag && drag.moved) {
      if (drag.target >= 0 && drag.target !== drag.start) {
        const valid = adjacent(drag.start, drag.target) && !isOccupied(drag.start, drag.target);
        return valid ? t('hintRelease', { part }) : t('hintNeighbor');
      }
      return t('hintDrag', { part });
    }
    const start = drag ? drag.start : state.pendingNode;
    if (start !== null && start !== undefined) return t('hintTapNeighbor', { part });
    return t(state.tool === 'wire' ? 'hintToolWire' : 'hintToolPart', { part });
  }
  if (state.selectedId) return t('hintSelected');
  if (state.selectedNode !== null) return t('hintProbed');
  if (!state.circuit.components.length) return t('hintBlank');
  return t('hintIdle');
}

function updateHintText() {
  if (hintEl) hintEl.textContent = hintText();
}

function boardAriaLabel() {
  const meta = currentCircuitMeta();
  const sim = state.sim;
  const status = t(statusKey(sim));
  if (sim && sim.ok && sim.totals.batteryCount > 0) {
    return t('boardAria', { name: meta.name, status, current: formatSI(Math.abs(sim.totals.sourceCurrent), 'A') });
  }
  return t('boardAriaEmpty', { name: meta.name, status });
}

// ------------------------------------------------------------------ edits

function afterEdit({ select = state.selectedId, selectedNode = null, keepTool = false, hint = null } = {}) {
  state.tool = keepTool ? state.tool : 'probe';
  state.selectedId = select && findComponent(select) ? select : null;
  state.selectedNode = selectedNode;
  state.pendingNode = null;
  state.drag = null;
  state.hint = hint;
  if (state.circuit.sourceId !== 'custom') state.circuit.modified = true;
  if (state.circuit.sourceId === 'custom' && state.circuit.components.length === 0) {
    state.custom = null;
    store.delete('custom').catch(() => {});
    state.circuit.sourceId = 'blank';
    state.circuit.modified = false;
  }
  state.sim = solveCircuit(state.circuit);
  persistCircuit();
  draw();
}

function placeComponent(type, a, b) {
  if (!adjacent(a, b)) return;
  if (isOccupied(a, b)) {
    toast(t('spotTaken'));
    return;
  }
  const id = nextId(type, state.circuit.components);
  const component = defaultComponent(type, a, b, id);
  state.circuit.components.push(component);
  if (type === 'wire') afterEdit({ select: null, keepTool: true, hint: t('hintWire') });
  else afterEdit({ select: id });
}

function updateValue(id, value) {
  const component = findComponent(id);
  if (!component) return;
  component.value = value;
  afterEdit({ select: id });
}

function setLedColor(id, color) {
  const component = findComponent(id);
  if (!component || component.type !== 'led' || !Object.prototype.hasOwnProperty.call(LED_COLORS, color)) return;
  if (component.color === color) return;
  component.color = color;
  afterEdit({ select: id });
}

function toggleSwitch(id, closed, { select = true } = {}) {
  const component = findComponent(id);
  if (!component || component.type !== 'switch' || component.closed === closed) return;
  component.closed = closed;
  afterEdit({ select: select ? id : state.selectedId, selectedNode: null });
}

function deleteSelected() {
  const id = state.selectedId;
  if (!id) return;
  state.circuit.components = state.circuit.components.filter((component) => component.id !== id);
  afterEdit({ select: null });
}

function selectPreset(id) {
  const current = state.circuit;
  if (id === current.sourceId) return;
  if (current.modified && current.components.length > 0) saveCurrentAsCustom();
  let next = null;
  if (id === 'custom') {
    if (!state.custom) return;
    next = { sourceId: 'custom', modified: false, components: cloneComponents(state.custom.components) };
  } else {
    next = circuitFromPreset(id);
  }
  if (!next) return;
  state.circuit = next;
  state.tool = 'probe';
  state.selectedId = null;
  state.selectedNode = null;
  state.pendingNode = null;
  state.drag = null;
  state.hint = null;
  state.sim = solveCircuit(state.circuit);
  persistCircuit();
  draw();
  revealActivePreset();
}

function revealActivePreset() {
  const active = root.querySelector('.cb-preset[aria-pressed="true"]');
  const row = root.querySelector('.cb-presets');
  if (!active || !row || !row.clientWidth) return;
  // Scroll only the chip row, never the page: center the active chip in view.
  const activeRect = active.getBoundingClientRect();
  const rowRect = row.getBoundingClientRect();
  const centered = row.scrollLeft + (activeRect.left - rowRect.left) + activeRect.width / 2 - row.clientWidth / 2;
  const left = Math.max(0, centered);
  if (typeof row.scrollTo === 'function') row.scrollTo({ left, behavior: 'auto' });
  else row.scrollLeft = left;
}

function resetPreset() {
  const current = state.circuit;
  if (!current.modified || current.sourceId === 'custom') return;
  const next = circuitFromPreset(current.sourceId);
  if (!next) return;
  state.circuit = next;
  state.tool = 'probe';
  state.selectedId = null;
  state.selectedNode = null;
  state.pendingNode = null;
  state.drag = null;
  state.hint = null;
  state.sim = solveCircuit(state.circuit);
  persistCircuit();
  draw();
}

function setTool(tool) {
  if (!['probe', 'wire', 'battery', 'resistor', 'led', 'switch'].includes(tool)) return;
  state.tool = tool;
  state.pendingNode = null;
  state.drag = null;
  state.hint = null;
  if (tool !== 'probe') {
    state.selectedId = null;
    state.selectedNode = null;
  }
  draw();
}

function setSelected(id) {
  if (!findComponent(id)) return;
  state.tool = 'probe';
  state.selectedId = id;
  state.selectedNode = null;
  state.pendingNode = null;
  state.drag = null;
  state.hint = null;
  draw();
}

function selectNode(node) {
  if (!Number.isInteger(node) || node < 0 || node >= NODE_COUNT) return;
  state.tool = 'probe';
  state.selectedId = null;
  state.selectedNode = node;
  state.pendingNode = null;
  state.drag = null;
  state.hint = null;
  draw();
}

function clearSelection() {
  state.selectedId = null;
  state.selectedNode = null;
  state.pendingNode = null;
  state.drag = null;
  state.hint = null;
  draw();
}

function toggleSetting(key) {
  if (key !== 'showVoltages' && key !== 'animate') return;
  state.settings[key] = !state.settings[key];
  persistSettings();
  draw();
}

// ------------------------------------------------------------------ canvas painting

function paintCanvas(time = performance.now() / 1000) {
  if (!canvasEl) return;
  renderBoard(canvasEl, {
    circuit: state.circuit,
    sim: state.sim,
    labels: buildLabels(),
    selectedId: state.selectedId,
    selectedNode: state.selectedNode,
    pendingNode: state.pendingNode,
    drag: state.drag,
    occupied: new Set(state.circuit.components.map((component) => edgeKey(component.a, component.b))),
    showVoltages: state.settings.showVoltages,
    showFlow: state.settings.animate,
    animateFlow: state.settings.animate && !reduceMotion,
    reduceMotion,
    time,
  });
}

function shouldAnimate() {
  return Boolean(state.settings.animate && !reduceMotion && !document.hidden && state.sim && state.sim.ok && state.sim.totals.activity > 1e-5);
}

function tick(timestamp) {
  rafId = 0;
  paintCanvas(timestamp / 1000);
  if (shouldAnimate()) rafId = requestAnimationFrame(tick);
}

function syncAnimation() {
  const want = shouldAnimate();
  if (want && !rafId) rafId = requestAnimationFrame(tick);
  else if (!want && rafId) {
    cancelAnimationFrame(rafId);
    rafId = 0;
    paintCanvas(performance.now() / 1000);
  }
}

// ------------------------------------------------------------------ pointer gestures on the board

function canvasPoint(canvas, event) {
  const rect = canvas.getBoundingClientRect();
  return {
    x: ((event.clientX - rect.left) / (rect.width || 1)) * VIEW,
    y: ((event.clientY - rect.top) / (rect.height || 1)) * VIEW,
  };
}

function nearestNode(point, radius) {
  let best = -1;
  let bestDistance = radius * radius;
  for (let i = 0; i < NODE_COUNT; i += 1) {
    const p = nodePoint(i);
    const dx = p.x - point.x;
    const dy = p.y - point.y;
    const distance = dx * dx + dy * dy;
    if (distance <= bestDistance) {
      bestDistance = distance;
      best = i;
    }
  }
  return best;
}

function distanceToSegment(point, a, b) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lengthSquared = dx * dx + dy * dy;
  let t = lengthSquared ? ((point.x - a.x) * dx + (point.y - a.y) * dy) / lengthSquared : 0;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(point.x - (a.x + dx * t), point.y - (a.y + dy * t));
}

function hitComponent(point) {
  let best = null;
  let bestDistance = Infinity;
  for (const component of state.circuit.components) {
    const distance = distanceToSegment(point, nodePoint(component.a), nodePoint(component.b));
    const limit = component.type === 'wire' ? 10 : 13.5;
    if (distance <= limit && distance < bestDistance) {
      bestDistance = distance;
      best = component;
    }
  }
  return best;
}

function onPointerDown(event) {
  const canvas = event.currentTarget;
  if (event.pointerType === 'mouse' && event.button !== 0) return;
  const point = canvasPoint(canvas, event);

  if (state.tool === 'probe') {
    const node = nearestNode(point, 13);
    if (node >= 0) {
      selectNode(node);
      return;
    }
    const component = hitComponent(point);
    if (component) {
      if (component.type === 'switch') toggleSwitch(component.id, !component.closed, { select: true });
      else setSelected(component.id);
      return;
    }
    if (state.selectedId || state.selectedNode !== null || state.hint) clearSelection();
    return;
  }

  event.preventDefault();
  const node = nearestNode(point, 20);
  if (node < 0) {
    state.pendingNode = null;
    state.hint = null;
    state.drag = null;
    paintCanvas();
    updateHintText();
    return;
  }
  state.drag = {
    pointerId: event.pointerId,
    start: node,
    target: -1,
    moved: false,
    prevPending: state.pendingNode,
    x0: event.clientX,
    y0: event.clientY,
  };
  state.hint = null;
  try {
    canvas.setPointerCapture(event.pointerId);
  } catch {
    // Pointer capture is optional (older WebViews still deliver moves on the element).
  }
  paintCanvas();
  updateHintText();
}

function onPointerMove(event) {
  const drag = state.drag;
  if (!drag || drag.pointerId !== event.pointerId) return;
  event.preventDefault();
  const dx = event.clientX - drag.x0;
  const dy = event.clientY - drag.y0;
  if (!drag.moved && dx * dx + dy * dy > 25) drag.moved = true;
  const point = canvasPoint(event.currentTarget, event);
  const found = nearestNode(point, 22);
  const nextTarget = drag.moved && found !== drag.start ? found : -1;
  if (nextTarget !== drag.target) {
    drag.target = nextTarget;
    paintCanvas();
    updateHintText();
  }
}

function onPointerUp(event) {
  const drag = state.drag;
  if (!drag || drag.pointerId !== event.pointerId) return;
  const canvas = event.currentTarget;
  state.drag = null;
  try {
    canvas.releasePointerCapture(event.pointerId);
  } catch {
    // Already released.
  }
  const tool = state.tool;

  if (drag.moved) {
    const point = canvasPoint(canvas, event);
    const target = nearestNode(point, 24);
    state.pendingNode = null;
    if (target >= 0 && target !== drag.start) {
      if (!adjacent(drag.start, target)) {
        state.hint = t('hintNeighbor');
        toast(t('connectNeighbors'));
        paintCanvas();
        updateHintText();
        return;
      }
      if (isOccupied(drag.start, target)) {
        state.hint = t('hintTaken');
        toast(t('spotTaken'));
        paintCanvas();
        updateHintText();
        return;
      }
      placeComponent(tool, drag.start, target);
      return;
    }
    state.hint = null;
    paintCanvas();
    updateHintText();
    return;
  }

  const node = drag.start;
  const previous = drag.prevPending;
  if (previous !== null && previous !== undefined && previous !== node) {
    state.pendingNode = null;
    if (!adjacent(previous, node)) {
      state.hint = t('hintNeighbor');
      toast(t('connectNeighbors'));
      paintCanvas();
      updateHintText();
      return;
    }
    if (isOccupied(previous, node)) {
      state.hint = t('hintTaken');
      toast(t('spotTaken'));
      paintCanvas();
      updateHintText();
      return;
    }
    placeComponent(tool, previous, node);
    return;
  }
  state.pendingNode = node;
  state.hint = null;
  paintCanvas();
  updateHintText();
}

function onPointerCancel(event) {
  const drag = state.drag;
  if (!drag || drag.pointerId !== event.pointerId) return;
  state.drag = null;
  state.pendingNode = null;
  state.hint = null;
  paintCanvas();
  updateHintText();
}

function mountBoard(canvas) {
  if (!canvas) return;
  canvas.addEventListener('pointerdown', onPointerDown);
  canvas.addEventListener('pointermove', onPointerMove);
  canvas.addEventListener('pointerup', onPointerUp);
  canvas.addEventListener('pointercancel', onPointerCancel);
  canvas.addEventListener('contextmenu', (event) => event.preventDefault());
  if (typeof ResizeObserver === 'function') {
    if (resizeObserver) resizeObserver.disconnect();
    resizeObserver = new ResizeObserver(() => paintCanvas(performance.now() / 1000));
    resizeObserver.observe(canvas);
  }
}

// ------------------------------------------------------------------ view builders

function statTile(label, value, hint) {
  return h('div', { class: 'cb-stat' },
    h('span', { class: 'cb-stat-label' }, label),
    h('strong', { class: 'cb-stat-value' }, value),
    hint ? h('span', { class: 'cb-stat-hint' }, hint) : null,
  );
}

function readoutRow(label, value) {
  return h('div', { class: 'cb-row' }, h('span', { class: 'cb-row-label' }, label), h('strong', { class: 'cb-row-value' }, value));
}

function renderWarnings(warnings) {
  if (!warnings || !warnings.length) return null;
  return h('ul', { class: 'cb-warnings' }, warnings.map((warning) => {
    const level = warningLevel(warning);
    return h('li', { class: `cb-warning cb-warning-${level}` }, icon(level === 'danger' ? 'alert' : 'info', 16), h('span', null, warningText(warning)));
  }));
}

function renderSummary() {
  const sim = state.sim;
  const ok = Boolean(sim && sim.ok);
  const totals = ok ? sim.totals : null;
  const warnings = ok ? sim.warnings : [{ code: 'solve' }];
  return h('section', { class: 'mk-card cb-panel', 'aria-label': t('liveReadout') },
    h('div', { class: 'cb-panel-head' },
      h('h2', null, t('liveReadout')),
      h('span', { class: `cb-status cb-status-${ok ? sim.status : 'error'}` },
        h('span', { class: 'cb-status-dot', 'aria-hidden': 'true' }),
        t(statusKey(sim)),
      ),
    ),
    h('div', { class: 'cb-stats' },
      statTile(t('sourceCurrent'), ok ? formatSI(Math.abs(totals.sourceCurrent), 'A') : '—', t('sourceCurrentHint')),
      statTile(t('power'), ok ? formatSI(Math.abs(totals.sourcePower), 'W') : '—', t('powerHint')),
      statTile(t('parts'), ok ? String(totals.partCount) : '—', t('partsHint', { wires: ok ? totals.wireCount : 0 })),
    ),
    renderWarnings(warnings),
    ok && sim.status === 'flowing' && warnings.length === 0
      ? h('p', { class: 'cb-ok-line' }, icon('check', 15), h('span', null, t('allGood')))
      : null,
  );
}

function valueEditor(component, { label, unit, parseType, chips, hint }) {
  const input = h('input', {
    class: 'mk-input',
    type: 'text',
    inputmode: 'decimal',
    value: formatEditable(component.value),
    autocomplete: 'off',
    autocapitalize: 'off',
    autocorrect: 'off',
    spellcheck: 'false',
    'aria-label': t('valueInputLabel', { part: t(`part.${component.type}`), id: component.id }),
  });
  const error = h('p', { class: 'mk-error cb-inline-error', role: 'alert', hidden: true }, t('invalidValue'));
  const setError = (show) => {
    error.hidden = !show;
    if (show) input.setAttribute('aria-invalid', 'true');
    else input.removeAttribute('aria-invalid');
  };
  input.addEventListener('input', () => setError(!Number.isFinite(parseValue(input.value, parseType))));
  input.addEventListener('change', () => {
    const value = parseValue(input.value, parseType);
    if (Number.isFinite(value)) {
      if (Math.abs(value - component.value) > 1e-12) updateValue(component.id, value);
      else setError(false);
    } else {
      input.value = formatEditable(component.value);
      setError(true);
    }
  });
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      input.blur();
    } else if (event.key === 'Escape') {
      input.value = formatEditable(component.value);
      setError(false);
      input.blur();
    }
  });
  return h('div', { class: 'cb-editor' },
    h('label', { class: 'mk-field cb-value-field' },
      h('span', null, `${label} (${unit})`),
      h('div', { class: 'cb-input-wrap' }, input, h('span', { class: 'cb-unit', 'aria-hidden': 'true' }, unit)),
    ),
    error,
    h('div', { class: 'cb-chips', role: 'group', 'aria-label': label }, chips.map((value) => h('button', {
      type: 'button',
      class: 'cb-chip',
      'aria-pressed': Math.abs(value - component.value) < 1e-9 ? 'true' : 'false',
      onclick: () => {
        if (Math.abs(value - component.value) > 1e-12) updateValue(component.id, value);
      },
    }, formatSI(value, unit)))),
    h('p', { class: 'cb-note' }, hint),
  );
}

function ledSwatches(component) {
  return h('div', { class: 'cb-swatches', role: 'group', 'aria-label': t('ledColorLabel') }, Object.keys(LED_COLORS).map((key) => h('button', {
    type: 'button',
    class: 'cb-swatch',
    'aria-pressed': component.color === key ? 'true' : 'false',
    onclick: () => setLedColor(component.id, key),
  }, h('span', { class: `cb-swatch-dot cb-led-${key}`, 'aria-hidden': 'true' }), h('span', null, t(`ledColor.${key}`)))));
}

function switchControl(component) {
  return h('div', { class: 'cb-seg', role: 'group', 'aria-label': t('switchStateLabel') },
    h('button', { type: 'button', 'aria-pressed': component.closed ? 'true' : 'false', onclick: () => toggleSwitch(component.id, true) }, t('closed')),
    h('button', { type: 'button', 'aria-pressed': !component.closed ? 'true' : 'false', onclick: () => toggleSwitch(component.id, false) }, t('open')),
  );
}

function renderInspector(component) {
  const reading = state.sim && state.sim.ok ? state.sim.components[component.id] : null;
  const title = t('partTitle', { part: t(`part.${component.type}`), id: component.id });
  const body = [];

  if (component.type === 'resistor') {
    body.push(valueEditor(component, {
      label: t('resistorValueLabel'),
      unit: 'Ω',
      parseType: 'resistor',
      chips: [100, 220, 330, 1000, 4700, 10000],
      hint: t('valueHintResistor'),
    }));
    body.push(h('div', { class: 'cb-rows' },
      readoutRow(t('current'), reading ? formatSI(Math.abs(reading.current), 'A') : '—'),
      readoutRow(t('voltageDrop'), reading ? formatSI(Math.abs(reading.voltage), 'V') : '—'),
      readoutRow(t('power'), reading ? formatSI(reading.power, 'W') : '—'),
    ));
  } else if (component.type === 'battery') {
    body.push(valueEditor(component, {
      label: t('batteryValueLabel'),
      unit: 'V',
      parseType: 'battery',
      chips: [1.5, 3, 5, 9, 12],
      hint: t('valueHintBattery'),
    }));
    if (reading) {
      const stateText = reading.supplying ? t('supplying') : Math.abs(reading.outputCurrent) > 1e-6 ? t('charging') : t('idle');
      body.push(h('div', { class: 'cb-rows' },
        readoutRow(t('state'), stateText),
        readoutRow(t('current'), formatSI(Math.abs(reading.outputCurrent), 'A')),
        readoutRow(t('terminalVoltage'), formatSI(reading.terminalVoltage, 'V')),
        readoutRow(t('powerDelivered'), formatSI(Math.abs(reading.power), 'W')),
      ));
    }
    body.push(h('p', { class: 'cb-note' }, t('batteryModelNote')));
  } else if (component.type === 'led') {
    body.push(h('div', { class: 'cb-editor' },
      h('span', { class: 'cb-mini-label' }, t('ledColorLabel')),
      ledSwatches(component),
    ));
    if (reading) {
      body.push(h('div', { class: 'cb-rows' },
        readoutRow(t('state'), reading.lit ? t('on') : t('off')),
        readoutRow(t('current'), formatSI(reading.current, 'A')),
        readoutRow(t('forwardVoltage'), `${reading.forwardVoltage.toFixed(1)} V`),
        readoutRow(t('brightness'), `${Math.round(reading.brightness * 100)}%`),
      ));
    }
    body.push(h('p', { class: 'cb-note' }, t('ledModelNote')));
  } else if (component.type === 'switch') {
    body.push(switchControl(component));
    if (reading) {
      body.push(h('div', { class: 'cb-rows' },
        readoutRow(t('state'), component.closed ? t('closed') : t('open')),
        readoutRow(t('current'), formatSI(Math.abs(reading.current), 'A')),
        readoutRow(t('voltageAcross'), formatSI(Math.abs(reading.voltage), 'V')),
      ));
    }
    body.push(h('p', { class: 'cb-note' }, t('switchNote')));
  } else {
    if (reading) {
      body.push(h('div', { class: 'cb-rows' },
        readoutRow(t('current'), formatSI(Math.abs(reading.current), 'A')),
        readoutRow(t('voltageAcross'), formatSI(Math.abs(reading.voltage), 'V')),
      ));
    }
    body.push(h('p', { class: 'cb-note' }, t('wireNote')));
  }

  return h('section', { class: 'mk-card cb-panel', 'aria-label': title },
    h('div', { class: 'cb-panel-head' },
      h('div', { class: 'cb-panel-title' }, icon(component.type, 18), h('h2', null, title)),
      h('button', { type: 'button', class: 'cb-icon-btn', 'aria-label': t('clearSelection'), title: t('clearSelection'), onclick: clearSelection }, icon('close', 18)),
    ),
    ...body,
    state.sim && state.sim.ok ? renderWarnings(state.sim.warnings) : null,
    h('button', { type: 'button', class: 'mk-button secondary cb-delete', onclick: deleteSelected }, icon('trash', 16), h('span', null, t('deletePart'))),
  );
}

function renderProbe(node) {
  const sim = state.sim;
  const voltage = sim.nodes[node];
  const isGround = sim.supernodeOf[node] === sim.supernodeOf[sim.groundNode];
  return h('section', { class: 'mk-card cb-panel', 'aria-label': t('nodeProbe') },
    h('div', { class: 'cb-panel-head' },
      h('div', { class: 'cb-panel-title' }, icon('probe', 18), h('h2', null, t('nodeProbe'))),
      h('button', { type: 'button', class: 'cb-icon-btn', 'aria-label': t('clearSelection'), title: t('clearSelection'), onclick: clearSelection }, icon('close', 18)),
    ),
    h('p', { class: 'cb-probe-value' }, formatSI(voltage, 'V')),
    h('p', { class: 'cb-probe-sub' }, t('vsGround')),
    h('div', { class: 'cb-rows' },
      readoutRow(t('nodeVoltage'), formatSI(voltage, 'V')),
      readoutRow(t('reference'), isGround ? t('groundRef') : t('probeNotGround')),
    ),
  );
}

function renderPanel() {
  const selected = state.selectedId ? findComponent(state.selectedId) : null;
  if (selected) return renderInspector(selected);
  if (state.selectedNode !== null && state.sim && state.sim.ok) return renderProbe(state.selectedNode);
  return renderSummary();
}

function renderParts() {
  const sim = state.sim;
  const parts = state.circuit.components.filter((component) => component.type !== 'wire');
  const wireCount = state.circuit.components.length - parts.length;
  const readings = sim && sim.ok ? sim.components : {};
  const rows = parts.map((component) => {
    const reading = readings[component.id];
    let detail = '';
    if (component.type === 'battery') {
      detail = `${formatSI(component.value, 'V')} · ${reading ? formatSI(Math.abs(reading.outputCurrent), 'A') : '—'}`;
    } else if (component.type === 'resistor') {
      detail = `${formatSI(component.value, 'Ω')} · ${reading ? formatSI(Math.abs(reading.current), 'A') : '—'}`;
    } else if (component.type === 'led') {
      detail = `${t(`ledColor.${component.color}`)} · ${reading && reading.lit ? t('on') : t('off')} · ${reading ? formatSI(reading.current, 'A') : '—'}`;
    } else if (component.type === 'switch') {
      detail = `${component.closed ? t('closed') : t('open')} · ${reading ? formatSI(Math.abs(reading.current), 'A') : '—'}`;
    }
    const name = t('partTitle', { part: t(`part.${component.type}`), id: component.id });
    const selected = state.selectedId === component.id;
    return h('button', {
      type: 'button',
      class: 'cb-part',
      'data-part': component.id,
      'aria-pressed': selected ? 'true' : 'false',
      onclick: () => setSelected(component.id),
    },
      h('span', { class: 'cb-part-icon' }, icon(component.type, 18)),
      h('span', { class: 'cb-part-main' },
        h('span', { class: 'cb-part-name' }, name),
        h('span', { class: 'cb-part-detail' }, detail),
      ),
      h('span', { class: 'cb-part-chevron' }, icon('chevron', 15)),
    );
  });
  return h('section', { class: 'mk-card cb-parts', 'aria-label': t('partsTitle', { n: parts.length }) },
    h('div', { class: 'cb-parts-head' },
      h('h2', null, t('partsTitle', { n: parts.length })),
      wireCount > 0 ? h('span', { class: 'cb-parts-count' }, t('partsCount', { n: wireCount })) : null,
    ),
    parts.length
      ? h('div', { class: 'cb-part-list' }, rows)
      : h('div', { class: 'cb-parts-empty' }, h('strong', null, t('noPartsTitle')), h('p', null, t('noParts'))),
  );
}

function presetButton(id, label, iconName, active, description) {
  return h('button', {
    type: 'button',
    class: 'cb-preset',
    'data-preset': id,
    'aria-pressed': active ? 'true' : 'false',
    title: description,
    onclick: () => selectPreset(id),
  }, icon(iconName, 15), h('span', null, label));
}

function renderPresets() {
  const current = state.circuit;
  const items = [];
  if (state.custom) items.push(presetButton('custom', t('myCircuit'), 'bookmark', current.sourceId === 'custom', t('myCircuitDesc')));
  for (const preset of PRESETS) {
    items.push(presetButton(preset.id, t(preset.chipKey), preset.icon, current.sourceId === preset.id, t(preset.descKey)));
  }
  return h('nav', { class: 'cb-presets', 'aria-label': t('examplesLabel') }, items);
}

function renderBoardCard(hintNode) {
  const meta = currentCircuitMeta();
  const modified = state.circuit.modified && state.circuit.sourceId !== 'custom';
  const tools = [
    { id: 'probe', icon: 'probe' },
    { id: 'wire', icon: 'wire' },
    { id: 'battery', icon: 'battery' },
    { id: 'resistor', icon: 'resistor' },
    { id: 'led', icon: 'led' },
    { id: 'switch', icon: 'switch' },
  ];
  const canvas = h('canvas', {
    class: `cb-canvas${state.tool !== 'probe' ? ' tooling' : ''}`,
    role: 'img',
    'aria-label': boardAriaLabel(),
  }, t('canvasFallback'));
  return h('section', { class: 'cb-board-card', 'aria-label': t('boardSection') },
    h('div', { class: 'cb-board-head' },
      h('div', { class: 'cb-board-title' },
        h('h2', null, meta.name),
        modified ? h('span', { class: 'cb-badge' }, t('edited')) : null,
        modified
          ? h('button', { type: 'button', class: 'cb-text-btn', onclick: resetPreset }, icon('reset', 15), h('span', null, t('reset')))
          : null,
      ),
      h('p', { class: 'cb-board-sub' }, meta.desc),
    ),
    h('div', { class: 'cb-board-wrap' }, canvas),
    h('div', { class: 'cb-tools', role: 'toolbar', 'aria-label': t('toolsLabel') }, tools.map((tool) => h('button', {
      type: 'button',
      class: 'cb-tool',
      'data-tool': tool.id,
      'aria-pressed': state.tool === tool.id ? 'true' : 'false',
      onclick: () => setTool(tool.id),
    }, icon(tool.icon, 20), h('span', null, t(`tool.${tool.id}`))))),
    h('div', { class: 'cb-display' },
      h('button', {
        type: 'button', class: 'cb-toggle', 'aria-pressed': state.settings.showVoltages ? 'true' : 'false',
        onclick: () => toggleSetting('showVoltages'),
      }, icon('volt', 15), h('span', null, t('toggleVoltages'))),
      h('button', {
        type: 'button', class: 'cb-toggle', 'aria-pressed': state.settings.animate ? 'true' : 'false',
        onclick: () => toggleSetting('animate'),
      }, icon('flow', 15), h('span', null, t('toggleFlow'))),
      reduceMotion && state.settings.animate ? h('p', { class: 'cb-reduced' }, t('reducedMotion')) : null,
    ),
    hintNode,
  );
}

function renderSchematicAbout() {
  return h('details', { class: 'mk-card cb-about' },
    h('summary', null, t('aboutModel')),
    h('div', { class: 'cb-about-body' },
      h('p', null, t('aboutModelText1')),
      h('p', null, t('aboutModelText2')),
      h('p', null, t('aboutModelText3')),
    ),
  );
}

function renderCreditNotes() {
  return [
    h('p', { class: 'mk-note cb-credit' },
      t('creditPrefix'),
      h('a', { href: 'https://github.com/pfalstad/circuitjs1', target: '_blank', rel: 'noopener noreferrer' }, 'CircuitJS1'),
      t('creditSuffix'),
    ),
    h('p', { class: 'mk-note' }, t('privacyNote')),
  ];
}

function renderModeSegments() {
  return segments(
    [
      { id: 'schematic', label: t('mode.schematic') },
      { id: 'board', label: t('mode.board') },
    ],
    state.settings.mode,
    setMode,
    t('mode.label'),
  );
}

function setMode(mode) {
  if (mode !== 'schematic' && mode !== 'board') return;
  if (state.settings.mode === mode) return;
  state.settings.mode = mode;
  persistSettings();
  if (mode === 'board') {
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
    if (resizeObserver) {
      resizeObserver.disconnect();
      resizeObserver = null;
    }
    canvasEl = null;
    hintEl = null;
  } else if (boardLab) {
    boardLab.destroy();
    boardLab = null;
  }
  draw();
}

function drawBoardMode() {
  if (rafId) {
    cancelAnimationFrame(rafId);
    rafId = 0;
  }
  if (resizeObserver) {
    resizeObserver.disconnect();
    resizeObserver = null;
  }
  canvasEl = null;
  hintEl = null;
  if (boardLab) {
    boardLab.destroy();
    boardLab = null;
  }
  const hostNode = h('div', { class: 'cb-board-lab' });
  render(root, header(t('title'), t('subtitle')), renderModeSegments(), hostNode, renderCreditNotes());
  boardLab = createBoardLab({
    container: hostNode,
    t,
    store,
    settings: state.settings,
    persistSettings,
    boardMemory,
    isReducedMotion: () => reduceMotion,
  });
}

// ------------------------------------------------------------------ root render

function draw() {
  if (state.settings.mode === 'board') {
    drawBoardMode();
    return;
  }
  if (boardLab) {
    boardLab.destroy();
    boardLab = null;
  }
  state.sim = solveCircuit(state.circuit);
  if (state.selectedId && !findComponent(state.selectedId)) state.selectedId = null;
  if (state.selectedNode !== null && (state.selectedNode < 0 || state.selectedNode >= NODE_COUNT)) state.selectedNode = null;
  const hintNode = h('p', { class: 'cb-hint', role: 'status', 'aria-live': 'polite' }, hintText());
  render(
    root,
    header(t('title'), t('subtitle')),
    renderModeSegments(),
    renderPresets(),
    h('div', { class: 'cb-grid' },
      renderBoardCard(hintNode),
      h('aside', { class: 'cb-side' }, renderPanel(), renderParts()),
    ),
    renderSchematicAbout(),
    renderCreditNotes(),
  );
  canvasEl = root.querySelector('.cb-canvas');
  hintEl = hintNode;
  mountBoard(canvasEl);
  paintCanvas(performance.now() / 1000);
  syncAnimation();
}

if (motionQuery) {
  const onMotionChange = (event) => {
    reduceMotion = event.matches;
    if (state.settings.mode === 'board') boardLab?.motionChanged();
    else draw();
  };
  if (typeof motionQuery.addEventListener === 'function') motionQuery.addEventListener('change', onMotionChange);
  else if (typeof motionQuery.addListener === 'function') motionQuery.addListener(onMotionChange);
}

document.addEventListener('visibilitychange', () => {
  if (state.settings.mode !== 'schematic') return;
  if (document.hidden) {
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
  } else {
    paintCanvas(performance.now() / 1000);
    syncAnimation();
  }
});

draw();
if (state.settings.mode === 'schematic') revealActivePreset();
host.ready();
