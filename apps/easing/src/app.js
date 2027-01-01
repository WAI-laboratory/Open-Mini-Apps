import { copyText, createI18n, h, header, host, render, segments, toast } from './kit/kit.js';
import { openStore } from './kit/store.js';
import { STRINGS } from './strings.js';
import {
  BEZIER_PRESETS,
  BOUNCE_MAX,
  DURATION_MAX,
  DURATION_MIN,
  DURATION_STEP,
  SPRING_PRESETS,
  Y_MAX,
  Y_MIN,
  bezierPresetId,
  clampHandle,
  cleanSettings,
  cssTransition,
  easingRange,
  formatBezier,
  formatNumber,
  sampleBezier,
  sampleSpring,
  sampleSpringCurve,
  springPresetId,
  springTiming,
} from './easing.js';

const t = createI18n(STRINGS);
document.documentElement.lang = t.locale;
document.title = t('title');
const root = document.getElementById('app');

const store = await openStore({ schema: 1, keys: ['settings'] });
const state = cleanSettings(await store.get('settings'));

// --- Saving ---------------------------------------------------------------

let saveTimer = 0;

function flushSave() {
  if (saveTimer) {
    clearTimeout(saveTimer);
    saveTimer = 0;
  }
  store.set('settings', state).catch(() => {});
}

function queueSave() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(flushSave, 150);
}

window.addEventListener('pagehide', () => {
  if (saveTimer) flushSave();
});

// --- Preview animation ----------------------------------------------------

const reducedMotion =
  typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const HOLD_MS = 400;

let current = null;
let currentP = 0;
let playing = false;
let looping = false;
let playStart = 0;
let raf = 0;

function ensureLoop() {
  if (!raf) raf = requestAnimationFrame(step);
}

function step(now) {
  raf = 0;
  if (!current || !playing) return;
  const duration = current.duration();
  const cycle = duration + HOLD_MS;
  const elapsed = Math.max(0, now - playStart);
  let p;
  if (looping) {
    p = Math.min(1, (elapsed % cycle) / duration);
  } else {
    p = Math.min(1, elapsed / duration);
    if (p >= 1) playing = false;
  }
  currentP = p;
  current.render(p);
  if (playing) ensureLoop();
}

function replay() {
  playStart = performance.now();
  playing = true;
  looping = !reducedMotion;
  currentP = 0;
  if (current) current.render(0);
  ensureLoop();
}

window.addEventListener('resize', () => {
  if (current) current.render(currentP);
});

// --- Shared pieces --------------------------------------------------------

function outputRow(labelKey) {
  const code = h('pre', { class: 'mk-output output-code', dir: 'ltr' });
  const button = h(
    'button',
    {
      type: 'button',
      class: 'mk-button secondary copy-button',
      'data-output': labelKey,
      'aria-label': `${t('copy')}: ${t(labelKey)}`,
    },
    t('copy'),
  );
  button.addEventListener('click', async () => {
    const ok = await copyText(code.textContent || '');
    toast(ok ? t('copied') : t('copyFailed'));
  });
  const node = h(
    'div',
    { class: 'output-row' },
    h('div', { class: 'output-head' }, h('span', { class: 'output-label' }, t(labelKey)), button),
    code,
  );
  return { node, code };
}

function buildPreview(initialDuration, onDuration, onDurationCommit) {
  const ball = h('span', { class: 'preview-dot' });
  const target = h('span', { class: 'preview-target' });
  const track = h('div', { class: 'preview-track', 'aria-hidden': 'true' }, target, ball);
  const stage = h('div', { class: 'preview-stage' }, track);
  const readout = h('span', { class: 'duration-value' }, t('ms', { n: initialDuration }));
  const slider = h('input', {
    class: 'duration-slider',
    type: 'range',
    min: DURATION_MIN,
    max: DURATION_MAX,
    step: DURATION_STEP,
    value: String(initialDuration),
    'aria-label': t('duration'),
  });
  slider.addEventListener('input', () => {
    const value = Number(slider.value);
    readout.textContent = t('ms', { n: value });
    onDuration(value);
  });
  slider.addEventListener('change', () => {
    if (onDurationCommit) onDurationCommit();
  });
  const replayButton = h(
    'button',
    { type: 'button', class: 'mk-button secondary replay-button', 'data-action': 'replay' },
    t('replay'),
  );
  replayButton.addEventListener('click', replay);
  const node = h(
    'section',
    { class: 'mk-section preview-section' },
    h('h2', null, t('preview')),
    h(
      'div',
      { class: 'mk-card preview-card' },
      stage,
      h(
        'div',
        { class: 'preview-controls' },
        replayButton,
        h(
          'div',
          { class: 'duration-row' },
          h('span', { class: 'duration-label' }, t('duration')),
          slider,
          readout,
        ),
      ),
    ),
  );
  return { node, track, ball, target, slider, readout };
}

// --- Curve graph ----------------------------------------------------------

const SVG_NS = 'http://www.w3.org/2000/svg';
const GRAPH_SIZE = 320;
const GRAPH_PAD = 26;
const HANDLE_HIT = 32;

function svgNode(tag, attrs = {}) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [name, value] of Object.entries(attrs)) {
    if (value === null || value === undefined || value === false) continue;
    node.setAttribute(name, String(value));
  }
  return node;
}

function setLine(line, a, b) {
  line.setAttribute('x1', a.x);
  line.setAttribute('y1', a.y);
  line.setAttribute('x2', b.x);
  line.setAttribute('y2', b.y);
}

function createGraph(interactive, handlers = {}) {
  const guide = svgNode('line', { class: 'graph-guide' });
  const box = svgNode('rect', { class: 'graph-box', rx: 6 });
  const arm1 = svgNode('line', { class: 'graph-arm' });
  const arm2 = svgNode('line', { class: 'graph-arm' });
  const path = svgNode('path', { class: 'graph-curve' });
  const marker = svgNode('circle', { class: 'graph-marker', r: 5 });
  const handles = [];
  if (interactive) {
    for (const index of [1, 2]) {
      const group = svgNode('g', { class: 'graph-handle', 'data-handle': String(index) });
      group.append(
        svgNode('circle', { class: 'handle-hit', r: HANDLE_HIT }),
        svgNode('circle', { class: 'handle-dot', r: 8 }),
      );
      handles.push(group);
    }
  }
  const node = svgNode('svg', {
    class: `graph-svg${interactive ? ' interactive' : ''}`,
    viewBox: `0 0 ${GRAPH_SIZE} ${GRAPH_SIZE}`,
    role: 'img',
    'aria-label': t('graphLabel'),
  });
  node.append(box, guide, arm1, arm2, path, marker, ...handles);

  let metrics = null;
  let handlePoints = [];
  let activeHandle = -1;
  let dragOffset = { x: 0, y: 0 };
  let dragPointer = null;

  function applyMetrics(values) {
    let low = Math.min(...values);
    let high = Math.max(...values);
    if (!(high > low)) high = low + 1;
    const pad = (high - low) * 0.1;
    const yMin = low - pad;
    const yMax = high + pad;
    const range = yMax - yMin;
    const scale = (GRAPH_SIZE - 2 * GRAPH_PAD) / range;
    const xMin = 0.5 - range / 2;
    metrics = {
      xMin,
      yMin,
      yMax,
      scale,
      xOf: (x) => GRAPH_PAD + (x - xMin) * scale,
      yOf: (y) => GRAPH_PAD + (yMax - y) * scale,
    };
    box.setAttribute('x', metrics.xOf(0));
    box.setAttribute('y', metrics.yOf(1));
    box.setAttribute('width', scale);
    box.setAttribute('height', scale);
    guide.setAttribute('y1', GRAPH_PAD);
    guide.setAttribute('y2', GRAPH_SIZE - GRAPH_PAD);
  }

  function updateBezier(values) {
    const [x1, y1, x2, y2] = values;
    applyMetrics([0, 1, y1, y2]);
    const p0 = { x: metrics.xOf(0), y: metrics.yOf(0) };
    const p3 = { x: metrics.xOf(1), y: metrics.yOf(1) };
    const p1 = { x: metrics.xOf(x1), y: metrics.yOf(y1) };
    const p2 = { x: metrics.xOf(x2), y: metrics.yOf(y2) };
    path.setAttribute('d', `M ${p0.x} ${p0.y} C ${p1.x} ${p1.y} ${p2.x} ${p2.y} ${p3.x} ${p3.y}`);
    if (interactive) {
      setLine(arm1, p0, p1);
      setLine(arm2, p3, p2);
      handles[0].setAttribute('transform', `translate(${p1.x} ${p1.y})`);
      handles[1].setAttribute('transform', `translate(${p2.x} ${p2.y})`);
      handlePoints = [p1, p2];
    }
    return metrics;
  }

  function updateSpring(bounce) {
    const samples = sampleSpringCurve(bounce, 80);
    applyMetrics(samples.concat([0, 1]));
    let d = '';
    for (let index = 0; index < samples.length; index += 1) {
      const p = index / (samples.length - 1);
      d += `${index === 0 ? 'M' : 'L'} ${metrics.xOf(p)} ${metrics.yOf(samples[index])} `;
    }
    path.setAttribute('d', d.trim());
    return metrics;
  }

  function setPlayhead(progress, value) {
    if (!metrics) return;
    const x = metrics.xOf(progress);
    const y = metrics.yOf(value);
    guide.setAttribute('x1', x);
    guide.setAttribute('x2', x);
    marker.setAttribute('cx', x);
    marker.setAttribute('cy', y);
  }

  if (interactive) {
    const svgPoint = (event) => {
      const rect = node.getBoundingClientRect();
      if (!rect.width || !rect.height) return null;
      return {
        x: ((event.clientX - rect.left) / rect.width) * GRAPH_SIZE,
        y: ((event.clientY - rect.top) / rect.height) * GRAPH_SIZE,
      };
    };
    const unmap = (point) => {
      const x = metrics.xMin + (point.x - GRAPH_PAD) / metrics.scale;
      const y = metrics.yMax - (point.y - GRAPH_PAD) / metrics.scale;
      return clampHandle(x, y);
    };
    node.addEventListener('pointerdown', (event) => {
      if (!metrics || handlePoints.length !== 2) return;
      const point = svgPoint(event);
      if (!point) return;
      const distances = handlePoints.map((handle) => Math.hypot(point.x - handle.x, point.y - handle.y));
      const index = distances[0] <= distances[1] ? 0 : 1;
      if (distances[index] > HANDLE_HIT) return;
      activeHandle = index;
      dragPointer = event.pointerId;
      dragOffset = {
        x: handlePoints[index].x - point.x,
        y: handlePoints[index].y - point.y,
      };
      event.preventDefault();
      try {
        node.setPointerCapture(event.pointerId);
      } catch {
        // Pointer capture is optional.
      }
    });
    node.addEventListener('pointermove', (event) => {
      if (activeHandle < 0 || event.pointerId !== dragPointer) return;
      const point = svgPoint(event);
      if (!point) return;
      const target = unmap({ x: point.x + dragOffset.x, y: point.y + dragOffset.y });
      if (handlers.onDrag) handlers.onDrag(activeHandle, target.x, target.y);
    });
    const endDrag = (event) => {
      if (activeHandle < 0 || (event.pointerId !== undefined && event.pointerId !== dragPointer)) return;
      activeHandle = -1;
      dragPointer = null;
      try {
        node.releasePointerCapture(event.pointerId);
      } catch {
        // Capture may already be released.
      }
      if (handlers.onDragEnd) handlers.onDragEnd();
    };
    node.addEventListener('pointerup', endDrag);
    node.addEventListener('pointercancel', endDrag);
  }

  return { node, updateBezier, updateSpring, setPlayhead };
}

// --- Bezier tab -----------------------------------------------------------

function mountBezier() {
  const inputs = [];
  const error = h('p', { class: 'mk-error curve-error', role: 'alert' });
  const presetButtons = new Map();
  const timingRow = outputRow('timingFunction');
  const transitionRow = outputRow('transition');

  let metrics = null;
  let ease = (p) => sampleBezier(state.bezier, p);
  let bounds = { min: 0, max: 1 };

  const preview = buildPreview(
    state.bezierDuration,
    (value) => {
      state.bezierDuration = value;
      playStart = performance.now();
      currentP = 0;
      sync();
      queueSave();
    },
    flushSave,
  );

  const graph = createGraph(true, {
    onDrag: (index, x, y) => {
      const next = [...state.bezier];
      next[index * 2] = x;
      next[index * 2 + 1] = y;
      state.bezier = next;
      sync();
      queueSave();
    },
    onDragEnd: flushSave,
  });

  const FIELDS = [
    { index: 0, key: 'x1', axis: 'x' },
    { index: 1, key: 'y1', axis: 'y' },
    { index: 2, key: 'x2', axis: 'x' },
    { index: 3, key: 'y2', axis: 'y' },
  ];

  function onCurveInput(field, input) {
    const raw = input.value.trim().replace(',', '.');
    const value = Number(raw);
    const isX = field.axis === 'x';
    const min = isX ? 0 : Y_MIN;
    const max = isX ? 1 : Y_MAX;
    if (raw === '' || !Number.isFinite(value) || value < min || value > max) {
      error.textContent = t('inputError', { min: formatNumber(min), max: formatNumber(max) });
      input.setAttribute('aria-invalid', 'true');
      return;
    }
    const next = [...state.bezier];
    next[field.index] = value;
    state.bezier = next;
    sync({ skipInput: input });
    flushSave();
  }

  const fieldNodes = FIELDS.map((field) => {
    const input = h('input', {
      class: 'mk-input mono curve-input',
      type: 'text',
      inputmode: 'decimal',
      autocomplete: 'off',
      autocorrect: 'off',
      autocapitalize: 'off',
      spellcheck: 'false',
      dir: 'ltr',
      value: formatNumber(state.bezier[field.index]),
      'data-coord': field.key,
    });
    input.addEventListener('input', () => onCurveInput(field, input));
    input.addEventListener('blur', () => {
      if (!input.hasAttribute('aria-invalid')) input.value = formatNumber(state.bezier[field.index]);
    });
    inputs.push(input);
    return h('label', { class: 'curve-field' }, h('span', null, t(field.key)), input);
  });

  const presetRow = h('div', {
    class: 'mk-chips preset-row',
    role: 'group',
    'aria-label': t('presetsLabel'),
  });
  for (const preset of BEZIER_PRESETS) {
    const button = h(
      'button',
      {
        type: 'button',
        class: 'mk-chip preset-chip',
        'data-preset': preset.id,
        'aria-pressed': 'false',
      },
      t(`preset_${preset.id}`),
    );
    button.addEventListener('click', () => {
      state.bezier = [...preset.values];
      sync();
      flushSave();
    });
    presetButtons.set(preset.id, button);
    presetRow.append(button);
  }

  function renderAt(p) {
    if (!metrics) return;
    const value = ease(p);
    graph.setPlayhead(p, value);
    const trackWidth = preview.track.clientWidth;
    const dotWidth = preview.ball.offsetWidth || 34;
    const travel = Math.max(0, trackWidth - dotWidth);
    const span = bounds.max - bounds.min || 1;
    const position = (v) => ((v - bounds.min) / span) * travel;
    preview.ball.style.transform = `translate3d(${position(value)}px, -50%, 0)`;
    preview.target.style.transform = `translate3d(${position(1)}px, -50%, 0)`;
  }

  function sync(options = {}) {
    error.textContent = '';
    state.bezier.forEach((value, index) => {
      const input = inputs[index];
      if (!input) return;
      input.removeAttribute('aria-invalid');
      if (input !== options.skipInput) input.value = formatNumber(value);
    });
    metrics = graph.updateBezier(state.bezier);
    ease = (p) => sampleBezier(state.bezier, p);
    bounds = easingRange(ease, 160);
    const timing = formatBezier(state.bezier);
    timingRow.code.textContent = timing;
    transitionRow.code.textContent = cssTransition(state.bezierDuration, timing);
    const active = bezierPresetId(state.bezier);
    for (const [id, button] of presetButtons) {
      button.setAttribute('aria-pressed', id === active ? 'true' : 'false');
    }
    renderAt(currentP);
  }

  return {
    duration: () => state.bezierDuration,
    render: renderAt,
    sync,
    sections: [
      h(
        'section',
        { class: 'mk-section curve-section' },
        h('h2', null, t('curveLabel')),
        h('div', { class: 'mk-card graph-card' }, graph.node, h('div', { class: 'curve-fields' }, fieldNodes), error),
      ),
      presetRow,
      preview.node,
      h(
        'section',
        { class: 'mk-section output-section' },
        h('h2', null, t('output')),
        h('div', { class: 'mk-card output-card' }, timingRow.node, transitionRow.node),
      ),
    ],
  };
}

// --- Spring tab -----------------------------------------------------------

function mountSpring() {
  const presetButtons = new Map();
  const timingRow = outputRow('timingFunction');
  const transitionRow = outputRow('transition');

  let metrics = null;
  let ease = (p) => sampleSpring(p, state.springBounce);
  let bounds = { min: 0, max: 1 };

  const preview = buildPreview(
    state.springDuration,
    (value) => {
      state.springDuration = value;
      playStart = performance.now();
      currentP = 0;
      sync();
      queueSave();
    },
    flushSave,
  );

  const graph = createGraph(false);

  const bounceReadout = h('span', { class: 'bounce-value' }, state.springBounce.toFixed(2));
  const bounceSlider = h('input', {
    id: 'bounce-slider',
    class: 'bounce-slider',
    type: 'range',
    min: 0,
    max: BOUNCE_MAX,
    step: 0.01,
    value: String(state.springBounce),
  });
  bounceSlider.addEventListener('input', () => {
    state.springBounce = Math.round(Number(bounceSlider.value) * 100) / 100;
    sync();
    queueSave();
  });
  bounceSlider.addEventListener('change', flushSave);

  const presetRow = h('div', {
    class: 'mk-chips preset-row',
    role: 'group',
    'aria-label': t('presetsLabel'),
  });
  for (const preset of SPRING_PRESETS) {
    const button = h(
      'button',
      {
        type: 'button',
        class: 'mk-chip preset-chip',
        'data-preset': preset.id,
        'aria-pressed': 'false',
      },
      t(`preset_${preset.id}`),
    );
    button.addEventListener('click', () => {
      state.springBounce = preset.bounce;
      sync();
      flushSave();
    });
    presetButtons.set(preset.id, button);
    presetRow.append(button);
  }

  function renderAt(p) {
    if (!metrics) return;
    const value = ease(p);
    graph.setPlayhead(p, value);
    const trackWidth = preview.track.clientWidth;
    const dotWidth = preview.ball.offsetWidth || 34;
    const travel = Math.max(0, trackWidth - dotWidth);
    const span = bounds.max - bounds.min || 1;
    const position = (v) => ((v - bounds.min) / span) * travel;
    preview.ball.style.transform = `translate3d(${position(value)}px, -50%, 0)`;
    preview.target.style.transform = `translate3d(${position(1)}px, -50%, 0)`;
  }

  function sync() {
    metrics = graph.updateSpring(state.springBounce);
    ease = (p) => sampleSpring(p, state.springBounce);
    bounds = easingRange(ease, 240);
    const timing = springTiming(state.springBounce);
    timingRow.code.textContent = timing;
    transitionRow.code.textContent = cssTransition(state.springDuration, timing);
    bounceSlider.value = String(state.springBounce);
    bounceReadout.textContent = state.springBounce.toFixed(2);
    const active = springPresetId(state.springBounce);
    for (const [id, button] of presetButtons) {
      button.setAttribute('aria-pressed', id === active ? 'true' : 'false');
    }
    renderAt(currentP);
  }

  return {
    duration: () => state.springDuration,
    render: renderAt,
    sync,
    sections: [
      h(
        'section',
        { class: 'mk-section curve-section' },
        h('h2', null, t('curveLabel')),
        h('div', { class: 'mk-card graph-card' }, graph.node),
      ),
      presetRow,
      h(
        'div',
        { class: 'mk-card bounce-card' },
        h(
          'div',
          { class: 'bounce-head' },
          h('label', { class: 'bounce-label', for: 'bounce-slider' }, t('bounce')),
          bounceReadout,
        ),
        bounceSlider,
        h('p', { class: 'mk-note bounce-hint' }, t('bounceHint')),
      ),
      preview.node,
      h(
        'section',
        { class: 'mk-section output-section' },
        h('h2', null, t('output')),
        h(
          'div',
          { class: 'mk-card output-card' },
          timingRow.node,
          transitionRow.node,
          h('p', { class: 'mk-note' }, t('springNote')),
        ),
      ),
    ],
  };
}

// --- Mount ----------------------------------------------------------------

function mount() {
  const tabRow = segments(
    [
      { id: 'bezier', label: t('tabBezier') },
      { id: 'spring', label: t('tabSpring') },
    ],
    state.mode,
    (id) => {
      if (id === state.mode) return;
      state.mode = id;
      flushSave();
      mount();
    },
    t('modeLabel'),
  );
  const view = state.mode === 'spring' ? mountSpring() : mountBezier();
  current = view;
  currentP = 0;
  playing = !reducedMotion;
  looping = !reducedMotion;
  playStart = performance.now();
  render(root, header(t('title'), t('subtitle')), tabRow, ...view.sections);
  view.sync();
  if (playing) ensureLoop();
}

mount();
host.ready();
