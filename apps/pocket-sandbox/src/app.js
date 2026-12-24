/**
 * Pocket Sandbox — application shell.
 *
 * The simulation, materials, reactions, serialization, tools and scenes are
 * pure modules. This file owns the DOM, pointer input, the fixed-timestep
 * loop, IndexedDB documents, sheets and the challenge session. It never creates
 * a DOM node per particle and never updates UI state at simulation rate.
 */

import { createI18n, h, host, prefs, render } from './kit/kit.js';
import { openStore } from './kit/store.js';
import { STRINGS } from './strings.js';
import {
  AMBIENT,
  CATEGORY_MATERIALS,
  EMPTY,
  MATERIALS,
  MATERIAL_BY_KEY,
  MATERIAL_COUNT,
  SAND,
} from './sim/materials.js';
import { applyExperiment, buildExperiment, EXPERIMENTS } from './sim/experiments.js';
import {
  CHALLENGE_BY_ID,
  CHALLENGES,
  createSession,
  evaluateChallenge,
} from './sim/challenges.js';
import {
  MAX_IMPORT_BYTES,
  deserializeWorld,
  serializeWorld,
} from './sim/serialize.js';
import { createWorld } from './sim/world.js';
import { createRenderer, MODES } from './sim/render.js';
import {
  DEFAULT_SIZE,
  STEP_MS,
  chooseSimulationSize,
  needsResize,
  pointToCell,
} from './sim/layout.js';
import {
  TOOLS,
  createHistory,
  floodFill,
  paintBrush,
  paintShape,
  paintStroke,
  pickMaterial,
} from './sim/tools.js';
import { RULE_INDEX } from './sim/reactions.js';
import {
  brandMark,
  compactNumber,
  confirmAction,
  dialogButton,
  formatWhen,
  haptic,
  icon,
  iconButton,
  openDialog,
  prefersReducedMotion,
  readFileText,
  shareOrDownload,
  slugifyFile,
  toast,
} from './ui.js';

const t = createI18n(STRINGS);
document.documentElement.lang = t.locale;
document.title = t('title');

const WORLD_LIMIT = 8;
const STORE_SCHEMA = 1;
const AUTOSAVE_MS = 8500;
const THUMB_MS = 55_000;
const CHALLENGE_EVAL_MS = 380;
const SPEEDS = [0.5, 1, 2, 4];
const CATEGORY_ORDER = ['recent', 'solid', 'powder', 'liquid', 'gas', 'energy', 'organic', 'special'];
const CATEGORY_LABEL = {
  recent: 'recent',
  solid: 'solids',
  powder: 'powders',
  liquid: 'liquids',
  gas: 'gases',
  energy: 'energy',
  organic: 'organic',
  special: 'special',
};
const CATEGORY_PHASE = {
  solid: 'stateSolid',
  powder: 'statePowder',
  liquid: 'stateLiquid',
  gas: 'stateGas',
  energy: 'stateEnergy',
  organic: 'stateSpecial',
  special: 'stateSpecial',
};
const MODE_META = [
  { id: 'normal', icon: 'normal', labelKey: 'modeNormal', hintKey: 'modeNormalHint' },
  { id: 'temperature', icon: 'thermometer', labelKey: 'modeTemperature', hintKey: 'modeTemperatureHint' },
  { id: 'density', icon: 'density', labelKey: 'modeDensity', hintKey: 'modeDensityHint' },
  { id: 'electric', icon: 'bolt', labelKey: 'modeElectric', hintKey: 'modeElectricHint' },
];
const TOOL_META = {
  brush: { icon: 'brush', labelKey: 'toolBrush', hintKey: 'toolBrushHint' },
  eraser: { icon: 'eraser', labelKey: 'toolEraser', hintKey: 'toolEraserHint' },
  line: { icon: 'line', labelKey: 'toolLine', hintKey: 'toolLineHint' },
  rect: { icon: 'rect', labelKey: 'toolRect', hintKey: 'toolRectHint' },
  circle: { icon: 'circle', labelKey: 'toolCircle', hintKey: 'toolCircleHint' },
  fill: { icon: 'fill', labelKey: 'toolFill', hintKey: 'toolFillHint' },
  dropper: { icon: 'dropper', labelKey: 'toolDropper', hintKey: 'toolDropperHint' },
};
const STATE_LABEL = {
  solid: 'stateSolid',
  powder: 'statePowder',
  liquid: 'stateLiquid',
  gas: 'stateGas',
  energy: 'stateEnergy',
  special: 'stateSpecial',
};

const prefsKey = (name) => `pocketSandbox.${name}`;

function normalizeRecents(value) {
  const source = Array.isArray(value) ? value : ['sand', 'water', 'lava', 'seed'];
  const out = [];
  for (const item of source) {
    const id = typeof item === 'number' ? item : MATERIAL_BY_KEY[item];
    if (id === undefined || out.includes(id) || !MATERIALS[id]) continue;
    out.push(id);
  }
  return out.slice(0, 8);
}

let recents = normalizeRecents(prefs.get(prefsKey('recents'), ['sand', 'water', 'lava', 'seed']));
let selectedMaterial = MATERIAL_BY_KEY[prefs.get(prefsKey('material'), 'sand')] ?? SAND;
let activeTool = TOOLS.includes(prefs.get(prefsKey('tool'), 'brush')) ? prefs.get(prefsKey('tool'), 'brush') : 'brush';
let activeCategory = CATEGORY_ORDER.includes(prefs.get(prefsKey('category'), 'recent')) ? prefs.get(prefsKey('category'), 'recent') : 'recent';
let brushSize = Math.max(1, Math.min(20, Number(prefs.get(prefsKey('brush'), 5)) || 5));
let speed = SPEEDS.includes(Number(prefs.get(prefsKey('speed'), 1))) ? Number(prefs.get(prefsKey('speed'), 1)) : 1;
let viewMode = MODES.includes(prefs.get(prefsKey('mode'), 'normal')) ? prefs.get(prefsKey('mode'), 'normal') : 'normal';

const refs = {};
let store = null;
let worldsDoc = { schema: STORE_SCHEMA, currentId: '', worlds: [] };
let challengesDoc = { schema: STORE_SCHEMA, completed: {} };
let world = null;
let renderer = null;
let history = null;
let activeChallenge = null;
let paused = false;
let booted = false;
let hidden = false;
let wasRunningBeforeHide = false;
let dirty = false;
let storageWarned = false;
let lastSaveAt = 0;
let lastThumbAt = 0;
let saveTimer = 0;
let saveChain = Promise.resolve();
let saveState = 'saved';
let qualityScale = 1;
let qualityAdjustments = 0;
let lowFpsChecks = 0;
let rafId = 0;
let lastFrameAt = 0;
let accumulator = 0;
let fpsAvg = 60;
let lastReadoutAt = 0;
let lastChallengeAt = 0;
let lastAutoQualityAt = 0;
let stageObserver = null;
let resizeTimer = 0;
let activePointer = null;
let drawing = null;
let pointerRect = null;
let hintSeen = Boolean(prefs.get(prefsKey('hintSeen'), false));
let importInput = null;

const deviceMemory = (typeof navigator !== 'undefined' && navigator.deviceMemory) || 8;

// MARK: - Boot

async function boot() {
  buildShell();
  attachStaticListeners();
  const initial = measureSimulation();
  renderer = createRenderer({
    canvas: refs.canvas,
    glow: refs.glow,
    preview: refs.preview,
  });
  renderer.resize(initial.cssWidth, initial.cssHeight, Math.min(2, window.devicePixelRatio || 1));
  world = createWorld({ width: initial.width, height: initial.height, seed: seedForSession() });
  renderer.setWorld(world);
  history = createHistory();
  renderer.draw(viewMode, performance.now());

  try {
    store = await openStore({ schema: STORE_SCHEMA, keys: ['worlds', 'challenges'] });
    const [rawWorlds, rawChallenges] = await Promise.all([store.get('worlds'), store.get('challenges')]);
    challengesDoc = normalizeChallenges(rawChallenges);
    const normalized = normalizeWorlds(rawWorlds);
    if (normalized && normalized.worlds.length) {
      worldsDoc = normalized;
      const entry = worldsDoc.worlds.find((item) => item.id === worldsDoc.currentId) || worldsDoc.worlds[0];
      try {
        installEntry(entry, { initial: true });
      } catch (error) {
        console.warn('Pocket Sandbox: saved world could not be restored', error);
        createFirstWorld();
      }
    } else {
      createFirstWorld();
    }
  } catch (error) {
    console.warn('Pocket Sandbox: storage unavailable', error);
    if (!worldsDoc.worlds.length) createFirstWorld();
  }

  refreshAll();
  hideLoading();
  renderer.draw(viewMode, performance.now());
  updateReadout(performance.now(), true);
  booted = true;
  if (document.visibilityState === 'hidden') {
    hidden = true;
    wasRunningBeforeHide = !paused;
  }
  if (!paused) startLoop();
  else drawOnce();
  host.ready();
  exposeDebugApi();
}

function buildShell() {
  const toolButtons = TOOLS.map((tool) => {
    const meta = TOOL_META[tool];
    return h(
      'button',
      {
        type: 'button',
        class: 'ps-tool',
        'data-tool': tool,
        'aria-label': t(meta.labelKey),
        title: `${t(meta.labelKey)} · ${t(meta.hintKey)}`,
        onclick: () => setTool(tool),
      },
      icon(meta.icon, 20),
      h('span', { class: 'ps-tool-name' }, t(meta.labelKey)),
    );
  });

  const categoryButtons = CATEGORY_ORDER.map((category) =>
    h(
      'button',
      {
        type: 'button',
        class: 'ps-cat',
        role: 'tab',
        'data-category': category,
        'aria-selected': String(category === activeCategory),
        onclick: () => setCategory(category),
      },
      t(CATEGORY_LABEL[category]),
    ),
  );

  const modeButtons = MODE_META.map((mode) =>
    h(
      'button',
      {
        type: 'button',
        class: 'ps-mode',
        'data-mode': mode.id,
        'aria-pressed': String(mode.id === viewMode),
        title: t(mode.hintKey),
        onclick: () => setViewMode(mode.id),
      },
      icon(mode.icon, 18),
      h('span', null, t(mode.labelKey)),
    ),
  );

  const speedButtons = SPEEDS.map((value) =>
    h(
      'button',
      {
        type: 'button',
        class: 'ps-speed-option',
        'data-speed': String(value),
        'aria-pressed': String(value === speed),
        onclick: () => setSpeed(value),
      },
      value === 0.5 ? t('speedHalf') : `${value}×`,
    ),
  );

  const lab = h(
    'div',
    { class: 'ps-lab', hidden: true, 'aria-label': t('advanced') },
    h(
      'div',
      { class: 'ps-lab-head' },
      h('span', { class: 'ps-lab-kicker' }, t('advanced')),
      iconButton('close', t('labClose'), () => setLab(false)),
    ),
    h(
      'div',
      { class: 'ps-lab-section' },
      h('span', { class: 'ps-lab-label' }, t('view')),
      h('div', { class: 'ps-mode-grid' }, modeButtons),
    ),
    h(
      'div',
      { class: 'ps-lab-section ps-lab-row' },
      h('span', { class: 'ps-lab-label' }, t('speed')),
      h('div', { class: 'ps-speed-row' }, speedButtons),
    ),
    h(
      'div',
      { class: 'ps-lab-section ps-lab-row' },
      h('span', { class: 'ps-lab-label' }, t('brushSize')),
      h(
        'div',
        { class: 'ps-lab-brush' },
        icon('brush', 17),
        h('input', {
          type: 'range',
          min: '1',
          max: '20',
          step: '1',
          value: String(brushSize),
          'aria-label': t('brushSize'),
          oninput: (event) => setBrushSize(Number(event.target.value), { syncSlider: false, from: 'lab' }),
        }),
        h('span', { class: 'ps-lab-value' }, String(brushSize)),
      ),
    ),
    h(
      'div',
      { class: 'ps-lab-actions' },
      h('button', { type: 'button', class: 'ps-lab-action', onclick: () => stepOnce() }, icon('step', 18), t('step')),
      h('button', { type: 'button', class: 'ps-lab-action', onclick: () => saveNow() }, icon('save', 18), t('save')),
      h('button', { type: 'button', class: 'ps-lab-action', onclick: () => exportPng() }, icon('image', 18), t('exportPng')),
      h('button', { type: 'button', class: 'ps-lab-action', onclick: () => exportJson() }, icon('download', 18), t('exportWorld')),
      h('button', { type: 'button', class: 'ps-lab-action', onclick: () => resetSimulation() }, icon('reset', 18), t('resetSim')),
      h('button', { type: 'button', class: 'ps-lab-action danger', onclick: () => clearWorld() }, icon('trash', 18), t('clearCanvas')),
    ),
    h('p', { class: 'ps-lab-hint' }, t('labHint')),
    h('p', { class: 'ps-lab-stats' }, ''),
  );

  const selectedInfo = h(
    'button',
    { type: 'button', class: 'ps-material-info', onclick: () => openMaterialDetail(), 'aria-label': t('materialDetails') },
    h('span', { class: 'ps-info-swatch', 'aria-hidden': 'true' }),
    h(
      'span',
      { class: 'ps-info-text' },
      h('span', { class: 'ps-info-name' }, ''),
      h('span', { class: 'ps-info-desc' }, ''),
    ),
    h('span', { class: 'ps-info-chevron' }, icon('chevronRight', 16)),
  );

  const materialRail = h('div', { class: 'ps-material-rail', role: 'group', 'aria-label': t('materialListLabel') });

  const challengeChip = h(
    'button',
    { type: 'button', class: 'ps-challenge', hidden: true, onclick: () => openChallenges() },
    h('span', { class: 'ps-challenge-icon' }, icon('trophy', 16)),
    h(
      'span',
      { class: 'ps-challenge-text' },
      h('span', { class: 'ps-challenge-title' }, ''),
      h('span', { class: 'ps-challenge-meta' }, ''),
    ),
    h('span', { class: 'ps-challenge-track' }, h('span', { class: 'ps-challenge-fill' })),
  );

  const readout = h(
    'button',
    { type: 'button', class: 'ps-readout', onclick: () => setLab(true), 'aria-label': t('openLab') },
    h('span', { class: 'ps-readout-dot' }),
    h('span', { class: 'ps-readout-text' }, ''),
  );

  const hint = h(
    'div',
    { class: 'ps-hint', hidden: hintSeen },
    h('span', { class: 'ps-hint-icon' }, icon('sparkle', 20)),
    h(
      'span',
      { class: 'ps-hint-copy' },
      h('strong', null, t('hintTitle')),
      h('span', null, t('hintBody')),
    ),
    h('button', { type: 'button', class: 'ps-hint-close', onclick: () => dismissHint() }, t('hintDismiss')),
  );

  const shell = h(
    'div',
    { class: 'ps-shell' },
    h(
      'header',
      { class: 'ps-top' },
      h(
        'button',
        { type: 'button', class: 'ps-world-button', onclick: () => openWorlds(), 'aria-label': t('worldsButton') },
        brandMark(),
        h(
          'span',
          { class: 'ps-brand' },
          h('strong', null, t('appName')),
          h('span', { class: 'ps-world-name' }, t('worldDefault')),
        ),
      ),
      h(
        'div',
        { class: 'ps-top-actions' },
        h(
          'span',
          { class: 'ps-save-badge', 'aria-live': 'polite' },
          h('span', { class: 'ps-save-dot' }),
          h('span', { class: 'ps-save-text' }, t('saved')),
        ),
        iconButton('menu', t('menuButton'), () => openMenu(), { class: 'ps-menu-button' }),
      ),
    ),
    h(
      'div',
      { class: 'ps-main' },
      h(
        'section',
        { class: 'ps-stage', 'aria-label': t('appName') },
        h('canvas', { class: 'ps-canvas', tabindex: '0', 'aria-label': t('canvasLabel') }),
        h('canvas', { class: 'ps-glow', 'aria-hidden': 'true' }),
        h('canvas', { class: 'ps-preview', 'aria-hidden': 'true' }),
        h('span', { class: 'ps-grain', 'aria-hidden': 'true' }),
        challengeChip,
        readout,
        h('div', { class: 'ps-paused-pill', hidden: true }, icon('pause', 13), t('pausedPill')),
        hint,
        h('span', { class: 'ps-brush-cursor', hidden: true, 'aria-hidden': 'true' }),
        h(
          'div',
          { class: 'ps-loading' },
          brandMark(),
          h('span', { class: 'ps-loading-text' }, t('loading')),
          h('span', { class: 'ps-loading-bar' }, h('i')),
        ),
      ),
      h(
        'aside',
        { class: 'ps-dock', 'aria-label': t('tools') },
        selectedInfo,
        h(
          'div',
          { class: 'ps-tools-row' },
          h(
            'div',
            { class: 'ps-tools', role: 'toolbar', 'aria-label': t('tools') },
            toolButtons,
            iconButton('sliders', t('openLab'), () => toggleLab(), { class: 'ps-lab-toggle' }),
          ),
        ),
        h(
          'div',
          { class: 'ps-cats-wrap' },
          h('div', { class: 'ps-cats', role: 'tablist', 'aria-label': t('materialCategoryLabel') }, categoryButtons),
          h('span', { class: 'ps-cats-fade ps-cats-fade-left', 'aria-hidden': 'true' }, '‹'),
          h('span', { class: 'ps-cats-fade ps-cats-fade-right', 'aria-hidden': 'true' }, '›'),
        ),
        materialRail,
        h(
          'div',
          { class: 'ps-dock-shortcuts' },
          h('button', { type: 'button', class: 'ps-shortcut', onclick: () => openExperiments() }, icon('flask', 16), h('span', null, t('experiments'))),
          h('button', { type: 'button', class: 'ps-shortcut', onclick: () => openChallenges() }, icon('trophy', 16), h('span', null, t('challenges'))),
          h('button', { type: 'button', class: 'ps-shortcut', onclick: () => saveNow() }, icon('save', 16), h('span', null, t('saveNow'))),
        ),
        h(
          'div',
          { class: 'ps-live-controls' },
          h('button', { type: 'button', class: 'ps-play', onclick: () => togglePause() }),
          h('button', { type: 'button', class: 'ps-pill ps-speed-button', onclick: () => cycleSpeed() }, ''),
          h(
            'label',
            { class: 'ps-brush-control' },
            icon('brush', 16),
            h('input', {
              type: 'range',
              min: '1',
              max: '20',
              step: '1',
              value: String(brushSize),
              'aria-label': t('brushSize'),
              oninput: (event) => setBrushSize(Number(event.target.value)),
            }),
            h('span', { class: 'ps-brush-value' }, String(brushSize)),
          ),
          h('div', { class: 'ps-history' }, iconButton('undo', t('undo'), () => undo(), { class: 'ps-undo' }), iconButton('redo', t('redo'), () => redo(), { class: 'ps-redo' })),
        ),
        lab,
      ),
    ),
  );

  render(document.getElementById('app'), shell);

  Object.assign(refs, {
    shell,
    stage: shell.querySelector('.ps-stage'),
    canvas: shell.querySelector('.ps-canvas'),
    glow: shell.querySelector('.ps-glow'),
    preview: shell.querySelector('.ps-preview'),
    materialRail,
    selectedInfo,
    infoSwatch: selectedInfo.querySelector('.ps-info-swatch'),
    infoName: selectedInfo.querySelector('.ps-info-name'),
    infoDesc: selectedInfo.querySelector('.ps-info-desc'),
    categoryButtons,
    catsWrap: shell.querySelector('.ps-cats-wrap'),
    cats: shell.querySelector('.ps-cats'),
    toolButtons,
    modeButtons,
    speedButtons,
    lab,
    labStats: lab.querySelector('.ps-lab-stats'),
    labBrushInput: lab.querySelector('.ps-lab-brush input'),
    labBrushValue: lab.querySelector('.ps-lab-value'),
    playButton: shell.querySelector('.ps-play'),
    speedButton: shell.querySelector('.ps-speed-button'),
    brushInput: shell.querySelector('.ps-brush-control input'),
    brushValue: shell.querySelector('.ps-brush-value'),
    undoButton: shell.querySelector('.ps-undo'),
    redoButton: shell.querySelector('.ps-redo'),
    labToggle: shell.querySelector('.ps-lab-toggle'),
    challengeChip,
    challengeTitle: challengeChip.querySelector('.ps-challenge-title'),
    challengeMeta: challengeChip.querySelector('.ps-challenge-meta'),
    challengeFill: challengeChip.querySelector('.ps-challenge-fill'),
    readout,
    readoutText: readout.querySelector('.ps-readout-text'),
    pausedPill: shell.querySelector('.ps-paused-pill'),
    hint,
    cursor: shell.querySelector('.ps-brush-cursor'),
    loading: shell.querySelector('.ps-loading'),
    worldName: shell.querySelector('.ps-world-name'),
    saveBadge: shell.querySelector('.ps-save-badge'),
    saveText: shell.querySelector('.ps-save-text'),
    saveDot: shell.querySelector('.ps-save-dot'),
    importInput: null,
  });

  importInput = h('input', {
    type: 'file',
    accept: '.json,application/json',
    hidden: true,
    'aria-hidden': 'true',
    onchange: () => handleImportFile(importInput.files && importInput.files[0]),
  });
  document.body.append(importInput);
  refs.importInput = importInput;
  requestAnimationFrame(() => showSelectedCategory());
}

function attachStaticListeners() {
  refs.cats?.addEventListener('scroll', updateCategoryOverflow, { passive: true });
  refs.canvas.addEventListener('pointerdown', onPointerDown, { passive: false });
  refs.canvas.addEventListener('pointermove', onPointerMove, { passive: false });
  refs.canvas.addEventListener('pointerup', onPointerUp, { passive: false });
  refs.canvas.addEventListener('pointercancel', onPointerCancel, { passive: false });
  refs.canvas.addEventListener('contextmenu', (event) => event.preventDefault());
  refs.canvas.addEventListener('pointerleave', () => {
    if (!drawing) refs.cursor.hidden = true;
  });

  window.addEventListener('keydown', onKeyDown);
  document.addEventListener('visibilitychange', onVisibilityChange);
  window.addEventListener('pagehide', onPageHide);
  window.addEventListener('pageshow', onPageShow);
  window.addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = window.setTimeout(() => syncViewport(), 140);
  });

  if (typeof ResizeObserver !== 'undefined') {
    stageObserver = new ResizeObserver(() => {
      clearTimeout(resizeTimer);
      resizeTimer = window.setTimeout(() => syncViewport(), 120);
    });
    stageObserver.observe(refs.stage);
  }

  const native = typeof window !== 'undefined' ? window.SnapnoteMiniApp : null;
  if (native && typeof native.on === 'function') {
    native.on('pause', () => onHostPause());
    native.on('resume', () => onHostResume());
  }
}

// MARK: - World documents

function normalizeWorlds(raw) {
  if (!raw || raw.schema !== STORE_SCHEMA || !Array.isArray(raw.worlds)) return null;
  const seen = new Set();
  const worlds = [];
  for (const entry of raw.worlds.slice(0, WORLD_LIMIT)) {
    if (!entry || typeof entry !== 'object') continue;
    if (typeof entry.id !== 'string' || typeof entry.name !== 'string') continue;
    if (!entry.data || typeof entry.data !== 'object') continue;
    if (seen.has(entry.id)) continue;
    seen.add(entry.id);
    worlds.push({
      id: entry.id,
      name: entry.name.slice(0, 40) || t('worldDefault'),
      createdAt: Number(entry.createdAt) || Date.now(),
      updatedAt: Number(entry.updatedAt) || Date.now(),
      thumb: typeof entry.thumb === 'string' ? entry.thumb : '',
      data: entry.data,
    });
  }
  return {
    schema: STORE_SCHEMA,
    currentId: typeof raw.currentId === 'string' ? raw.currentId : '',
    worlds,
  };
}

function normalizeChallenges(raw) {
  const out = { schema: STORE_SCHEMA, completed: {} };
  if (!raw || raw.schema !== STORE_SCHEMA || !raw.completed || typeof raw.completed !== 'object') return out;
  for (const id of Object.keys(raw.completed)) {
    if (!CHALLENGE_BY_ID[id]) continue;
    const value = Number(raw.completed[id]);
    if (Number.isFinite(value) && value > 0) out.completed[id] = value;
  }
  return out;
}

function docForStore() {
  return {
    schema: STORE_SCHEMA,
    currentId: worldsDoc.currentId,
    worlds: worldsDoc.worlds.map((entry) => ({
      id: entry.id,
      name: entry.name,
      createdAt: entry.createdAt,
      updatedAt: entry.updatedAt,
      thumb: entry.thumb,
      data: entry.data,
    })),
  };
}

function createFirstWorld() {
  const dims = currentSimulationSize();
  const first = createWorld({ width: dims.width, height: dims.height, seed: seedForSession() });
  applyExperiment(first, 'welcome');
  const entry = makeEntry(t('worldDefault'), first, true);
  worldsDoc = { schema: STORE_SCHEMA, currentId: entry.id, worlds: [entry] };
  setActiveWorld(first, entry, { cancelChallenge: false });
  dirty = false;
  queuePersistDoc();
}

function makeEntry(name, sourceWorld, withThumb) {
  const id = uid();
  const cleanName = String(name || t('worldDefault')).trim().slice(0, 40) || t('worldDefault');
  return {
    id,
    name: cleanName,
    createdAt: Date.now(),
    updatedAt: Date.now(),
    thumb: withThumb ? thumbnailForWorld(sourceWorld) : '',
    data: serializeWorld(sourceWorld, { name: cleanName, id }),
  };
}

function installEntry(entry, { initial = false } = {}) {
  const next = deserializeWorld(entry.data);
  const dims = currentSimulationSize();
  if (next.width !== dims.width || next.height !== dims.height) next.resize(dims.width, dims.height);
  setActiveWorld(next, entry, { cancelChallenge: false });
  if (!initial) {
    dirty = false;
    startLoop();
  }
}

function setActiveWorld(nextWorld, entry, { cancelChallenge = true } = {}) {
  world = nextWorld;
  renderer.setWorld(world);
  if (history) history.clear();
  worldsDoc.currentId = entry.id;
  currentEntryName(entry);
  if (cancelChallenge && activeChallenge) clearChallenge();
  paused = false;
  dirty = false;
  updateWorldLabel();
  updatePlayButton();
  updateUndoRedo();
  updateSelectedInfo();
  updateChallengeChip();
  drawOnce();
}

function currentEntry() {
  return worldsDoc.worlds.find((entry) => entry.id === worldsDoc.currentId) || null;
}

function currentEntryName(entry = currentEntry()) {
  const name = entry ? entry.name : t('worldDefault');
  if (refs.worldName) refs.worldName.textContent = name;
  return name;
}

function updateWorldLabel() {
  const entry = currentEntry();
  if (refs.worldName) refs.worldName.textContent = entry ? entry.name : t('worldDefault');
}

function uid() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  return `w${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
}

function seedForSession() {
  return (Math.floor(Math.random() * 0xffffffff) >>> 0) || 1;
}

function currentSimulationSize() {
  const rect = refs.stage ? refs.stage.getBoundingClientRect() : null;
  if (!rect || rect.width < 24 || rect.height < 24) return { ...DEFAULT_SIZE };
  return chooseSimulationSize(rect.width, rect.height, { deviceMemory, quality: qualityScale });
}

function measureSimulation() {
  const rect = refs.stage.getBoundingClientRect();
  const cssWidth = Math.max(1, rect.width);
  const cssHeight = Math.max(1, rect.height);
  const size = chooseSimulationSize(cssWidth, cssHeight, { deviceMemory, quality: qualityScale });
  return { ...size, cssWidth, cssHeight };
}

// MARK: - Persistence

function queuePersistDoc() {
  saveChain = saveChain
    .then(async () => {
      if (!store) return;
      await store.set('worlds', docForStore());
    })
    .catch((error) => {
      console.warn('Pocket Sandbox: world document was not saved', error);
      if (!storageWarned) {
        storageWarned = true;
        toast(t('storageWarning'), 'warn');
      }
    });
  return saveChain;
}

function persistCurrent({ thumb = false, force = false, quiet = false } = {}) {
  if (!world || !worldsDoc) return Promise.resolve(false);
  const entry = currentEntry();
  if (!entry) return Promise.resolve(false);
  if (!force && !dirty) return Promise.resolve(false);
  const now = Date.now();
  const wantsThumb = thumb || now - lastThumbAt > THUMB_MS;
  entry.name = String(entry.name || t('worldDefault')).trim().slice(0, 40) || t('worldDefault');
  entry.updatedAt = now;
  entry.data = serializeWorld(world, { name: entry.name, id: entry.id });
  if (wantsThumb) {
    entry.thumb = makeThumbnail();
    lastThumbAt = now;
  }
  dirty = false;
  setSaveState('saving');
  saveChain = saveChain
    .then(async () => {
      if (!store) return;
      await store.set('worlds', docForStore());
      lastSaveAt = Date.now();
      setSaveState('saved');
      if (store.volatile && !storageWarned) {
        storageWarned = true;
        toast(t('storageWarning'), 'warn');
      } else if (!quiet && force) {
        toast(t('savedToast'));
      }
    })
    .catch((error) => {
      console.warn('Pocket Sandbox: world was not saved', error);
      dirty = true;
      setSaveState('error');
      if (!quiet) toast(t('saveFailed'), 'warn');
    });
  return saveChain;
}

function scheduleSave(delay = 2200) {
  clearTimeout(saveTimer);
  saveTimer = window.setTimeout(() => {
    persistCurrent({ thumb: false });
  }, delay);
}

function maybeAutosave(now) {
  if (!dirty) return;
  if (now - lastSaveAt < AUTOSAVE_MS) return;
  persistCurrent({ thumb: now - lastThumbAt > THUMB_MS, quiet: true });
}

function setSaveState(next) {
  saveState = next;
  if (!refs.saveBadge) return;
  refs.saveBadge.dataset.state = next;
  refs.saveText.textContent = next === 'saving' ? t('saving') : next === 'error' ? t('saveFailed') : t('saved');
}

function makeThumbnail() {
  try {
    const target = document.createElement('canvas');
    target.width = 192;
    target.height = 120;
    const ctx = target.getContext('2d');
    ctx.fillStyle = '#06070c';
    ctx.fillRect(0, 0, target.width, target.height);
    const source = renderer.snapshot();
    const scale = Math.max(target.width / source.width, target.height / source.height);
    const w = Math.max(1, Math.round(source.width * scale));
    const h = Math.max(1, Math.round(source.height * scale));
    const x = Math.floor((target.width - w) / 2);
    const y = Math.floor((target.height - h) * 0.86);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(source, x, y, w, h);
    return target.toDataURL('image/webp', 0.72);
  } catch {
    return '';
  }
}

function thumbnailForWorld(sourceWorld) {
  try {
    const target = document.createElement('canvas');
    target.width = 192;
    target.height = 120;
    renderer.drawPreview(target, sourceWorld, 'normal', 0, { mode: 'cover', focusY: 0.86 });
    return target.toDataURL('image/webp', 0.72);
  } catch {
    return '';
  }
}

// MARK: - Loop

function startLoop() {
  if (rafId || paused || hidden) return;
  lastFrameAt = performance.now();
  accumulator = 0;
  rafId = requestAnimationFrame(frame);
}

function stopLoop() {
  if (rafId) cancelAnimationFrame(rafId);
  rafId = 0;
}

function frame(now) {
  rafId = 0;
  if (paused || hidden) return;
  const delta = Math.min(120, Math.max(0, now - lastFrameAt || 16.7));
  lastFrameAt = now;
  fpsAvg = fpsAvg * 0.92 + (1000 / Math.max(1, delta)) * 0.08;
  accumulator += delta * speed;
  const maxSteps = speed >= 4 ? 5 : speed >= 2 ? 3 : 2;
  let steps = 0;
  while (accumulator >= STEP_MS && steps < maxSteps) {
    world.step();
    accumulator -= STEP_MS;
    steps += 1;
  }
  if (accumulator > STEP_MS * 8) accumulator = 0;
  if (steps) dirty = true;

  renderer.draw(viewMode, now);
  if (now - lastReadoutAt > 550) {
    updateReadout(now);
    lastReadoutAt = now;
  }
  if (activeChallenge && !activeChallenge.handled && now - lastChallengeAt > CHALLENGE_EVAL_MS) {
    lastChallengeAt = now;
    evaluateActiveChallenge();
  }
  maybeAutosave(now);
  maybeAutoQuality(now);
  rafId = requestAnimationFrame(frame);
}

function drawOnce() {
  if (!renderer || !world) return;
  renderer.draw(viewMode, performance.now());
}

function maybeAutoQuality(now) {
  if (now - lastAutoQualityAt < 7000) return;
  if (qualityAdjustments >= 2) return;
  if (world.width * world.height < 16_000) return;
  if (fpsAvg >= 46) {
    lowFpsChecks = 0;
    return;
  }
  lowFpsChecks += 1;
  // One slow frame at a menu transition is not a slow device. Require two
  // sustained checks after the warm-up before changing the resolution.
  if (lowFpsChecks < 2) return;
  lowFpsChecks = 0;
  qualityAdjustments += 1;
  qualityScale = Math.min(1.6, qualityScale + 0.18);
  lastAutoQualityAt = now;
  syncViewport(true);
}

// MARK: - Viewport and input

function syncViewport(force = false) {
  if (!refs.stage || !renderer || !world) return;
  const rect = refs.stage.getBoundingClientRect();
  if (rect.width < 24 || rect.height < 24) return;
  renderer.resize(rect.width, rect.height, Math.min(2, window.devicePixelRatio || 1));
  const next = chooseSimulationSize(rect.width, rect.height, { deviceMemory, quality: qualityScale });
  if (force || needsResize(world.width, world.height, next.width, next.height)) {
    world.resize(next.width, next.height);
    renderer.setWorld(world);
    history.clear();
    updateUndoRedo();
    dirty = true;
    scheduleSave(1200);
  }
  drawOnce();
  updateCategoryOverflow();
}

function pointerCell(event) {
  pointerRect = refs.canvas.getBoundingClientRect();
  return pointToCell(event.clientX, event.clientY, pointerRect, world.width, world.height);
}

function onPointerDown(event) {
  if (!booted || !world) return;
  if (activePointer !== null) return;
  if (event.pointerType === 'mouse' && event.button !== 0) return;
  event.preventDefault();
  refs.canvas.focus({ preventScroll: true });
  activePointer = event.pointerId;
  try {
    refs.canvas.setPointerCapture(event.pointerId);
  } catch {
    // Capture is optional.
  }
  const cell = pointerCell(event);
  beginDraw(cell, event.pointerType);
  if (!drawing) {
    try {
      refs.canvas.releasePointerCapture(event.pointerId);
    } catch {
      // Nothing to release.
    }
    activePointer = null;
  }
}

function onPointerMove(event) {
  if (!booted || !world) return;
  if (event.pointerType === 'mouse') {
    lastCursorPoint = event;
    if (!drawing) updateCursor(event);
  }
  if (activePointer !== event.pointerId || !drawing) return;
  event.preventDefault();
  const cell = pointerCell(event);
  moveDraw(cell);
}

function onPointerUp(event) {
  if (activePointer !== event.pointerId) return;
  event.preventDefault();
  finishDraw(true);
  try {
    refs.canvas.releasePointerCapture(event.pointerId);
  } catch {
    // Already released.
  }
  activePointer = null;
}

function onPointerCancel(event) {
  if (activePointer !== event.pointerId) return;
  finishDraw(false);
  activePointer = null;
}

function updateCursor(event) {
  const rect = refs.canvas.getBoundingClientRect();
  const cellSize = rect.width / Math.max(1, world.width);
  const diameter = Math.max(8, brushSize * cellSize);
  refs.cursor.style.width = `${diameter}px`;
  refs.cursor.style.height = `${diameter}px`;
  refs.cursor.style.left = `${event.clientX - rect.left}px`;
  refs.cursor.style.top = `${event.clientY - rect.top}px`;
  refs.cursor.hidden = false;
}

function beginDraw(cell, pointerType) {
  dismissHint(false);
  const material = activeTool === 'eraser' ? EMPTY : selectedMaterial;
  if (activeTool === 'dropper') {
    const picked = pickMaterial(world, cell.x, cell.y, Math.max(3, brushSize));
    if (picked === EMPTY) {
      toast(t('emptyCell'), 'warn');
    } else {
      selectMaterial(picked, { addRecent: true });
      haptic('light');
    }
    return;
  }
  if (activeTool === 'fill') {
    history.push(world);
    const changed = floodFill(world, cell.x, cell.y, material);
    if (!changed) {
      history.undo(world);
      toast(t('fillNothing'), 'warn');
    } else {
      afterDraw(changed);
      haptic('medium');
    }
    return;
  }
  if (activeTool === 'brush' || activeTool === 'eraser') {
    history.push(world);
    drawing = { mode: 'stroke', material, last: cell };
    const changed = paintBrush(world, cell.x, cell.y, material, brushSize);
    if (changed) afterDraw(changed);
    haptic('light');
    return;
  }
  drawing = { mode: 'shape', start: cell, current: cell, material, tool: activeTool };
  drawShapePreview();
}

function moveDraw(cell) {
  if (!drawing) return;
  if (drawing.mode === 'stroke') {
    if (cell.x === drawing.last.x && cell.y === drawing.last.y) return;
    const changed = paintStroke(world, drawing.last, cell, drawing.material, brushSize);
    drawing.last = cell;
    if (changed) afterDraw(changed);
  } else {
    drawing.current = cell;
    drawShapePreview();
  }
}

function finishDraw(commit) {
  if (!drawing) return;
  const current = drawing;
  drawing = null;
  clearPreview();
  refs.cursor.hidden = true;
  if (current.mode === 'shape') {
    if (commit) {
      history.push(world);
      const changed = paintShape(world, current.tool || activeTool, current.start, current.current, current.material, brushSize);
      if (!changed) history.undo(world);
      afterDraw(changed);
    }
  } else {
    afterDraw(1);
  }
  updateUndoRedo();
  scheduleSave();
}

function afterDraw(changed = 1) {
  if (changed > 0) {
    dirty = true;
    if (paused) drawOnce();
    updateUndoRedo();
    evaluateActiveChallenge();
    scheduleSave(1800);
  }
}

function drawShapePreview() {
  if (!drawing || drawing.mode !== 'shape') return;
  const ctx = refs.preview.getContext('2d');
  const width = refs.preview.width;
  const height = refs.preview.height;
  ctx.clearRect(0, 0, width, height);
  const rect = refs.canvas.getBoundingClientRect();
  const dpr = width / Math.max(1, rect.width);
  const toScreen = (cell) => ({
    x: ((cell.x + 0.5) / world.width) * width,
    y: ((cell.y + 0.5) / world.height) * height,
  });
  const a = toScreen(drawing.start);
  const b = toScreen(drawing.current);
  const line = Math.max(1.5 * dpr, (brushSize / world.width) * width);
  const tool = drawing.tool || activeTool;
  ctx.save();
  ctx.strokeStyle = 'rgba(126, 240, 201, 0.94)';
  ctx.lineWidth = Math.max(1.5 * dpr, 1.5);
  ctx.setLineDash([5 * dpr, 5 * dpr]);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.fillStyle = 'rgba(126, 240, 201, 0.1)';
  if (tool === 'line') {
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
    if (line > 2 * dpr) {
      ctx.globalAlpha = 0.18;
      ctx.lineWidth = line;
      ctx.stroke();
    }
  } else if (tool === 'rect') {
    const x = Math.min(a.x, b.x) - (width / world.width) / 2;
    const y = Math.min(a.y, b.y) - (height / world.height) / 2;
    const w = Math.abs(b.x - a.x) + width / world.width;
    const h = Math.abs(b.y - a.y) + height / world.height;
    ctx.beginPath();
    ctx.rect(x, y, w, h);
    ctx.fill();
    ctx.stroke();
  } else {
    const cx = (a.x + b.x) / 2;
    const cy = (a.y + b.y) / 2;
    const rx = Math.max(width / world.width / 2, Math.abs(b.x - a.x) / 2);
    const ry = Math.max(height / world.height / 2, Math.abs(b.y - a.y) / 2);
    ctx.beginPath();
    ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }
  ctx.restore();
}

function clearPreview() {
  const ctx = refs.preview.getContext('2d');
  ctx.clearRect(0, 0, refs.preview.width, refs.preview.height);
}

function dismissHint(animate = true) {
  if (!refs.hint || refs.hint.hidden) return;
  hintSeen = true;
  prefs.set(prefsKey('hintSeen'), true);
  refs.hint.classList.toggle('is-hiding', animate);
  window.setTimeout(() => {
    refs.hint.hidden = true;
    refs.hint.classList.remove('is-hiding');
  }, animate ? 260 : 0);
}

// MARK: - Controls

function setTool(tool) {
  if (!TOOLS.includes(tool)) return;
  activeTool = tool;
  prefs.set(prefsKey('tool'), tool);
  updateToolButtons();
  updateSelectedInfo();
  haptic('light');
}

function setCategory(category) {
  if (!CATEGORY_ORDER.includes(category)) return;
  activeCategory = category;
  prefs.set(prefsKey('category'), category);
  updateCategoryButtons();
  renderMaterialRail();
}

function setMaterialFromKey(key) {
  const id = MATERIAL_BY_KEY[key];
  if (id === undefined) return;
  selectMaterial(id, { addRecent: true });
}

function selectMaterial(id, { addRecent = false } = {}) {
  if (!MATERIALS[id] || id === EMPTY) return;
  selectedMaterial = id;
  if (addRecent) {
    recents = [id, ...recents.filter((entry) => entry !== id)].slice(0, 8);
    prefs.set(prefsKey('recents'), recents);
    prefs.set(prefsKey('material'), MATERIALS[id].key);
    renderMaterialRail();
  }
  prefs.set(prefsKey('material'), MATERIALS[id].key);
  updateSelectedInfo();
  if (activeCategory === 'recent' && addRecent) renderMaterialRail();
  haptic('light');
}

function setBrushSize(value, { syncSlider = true, from = null } = {}) {
  brushSize = Math.max(1, Math.min(20, Math.round(Number(value) || 1)));
  prefs.set(prefsKey('brush'), brushSize);
  if (syncSlider) {
    if (refs.brushInput) refs.brushInput.value = String(brushSize);
    if (refs.labBrushInput) refs.labBrushInput.value = String(brushSize);
  } else {
    if (from !== 'lab' && refs.labBrushInput) refs.labBrushInput.value = String(brushSize);
    if (refs.brushInput) refs.brushInput.value = String(brushSize);
  }
  if (refs.brushValue) refs.brushValue.textContent = String(brushSize);
  if (refs.labBrushValue) refs.labBrushValue.textContent = String(brushSize);
  updateCursorForLastPointer();
}

let lastCursorPoint = null;
function updateCursorForLastPointer() {
  if (!lastCursorPoint || !refs.cursor) return;
  updateCursor(lastCursorPoint);
}

function setSpeed(value) {
  const next = SPEEDS.includes(Number(value)) ? Number(value) : 1;
  speed = next;
  prefs.set(prefsKey('speed'), next);
  updateSpeedButtons();
  accumulator = 0;
}

function cycleSpeed() {
  const index = SPEEDS.indexOf(speed);
  setSpeed(SPEEDS[(index + 1) % SPEEDS.length]);
}

function setViewMode(next) {
  if (!MODES.includes(next)) return;
  viewMode = next;
  prefs.set(prefsKey('mode'), next);
  updateModeButtons();
  drawOnce();
  updateReadout(performance.now(), true);
}

function togglePause() {
  if (paused) {
    paused = false;
    updatePlayButton();
    startLoop();
    scheduleSave(500);
  } else {
    paused = true;
    updatePlayButton();
    stopLoop();
    drawOnce();
    evaluateActiveChallenge();
    persistCurrent({ thumb: true, quiet: true });
  }
}

function stepOnce() {
  if (!world) return;
  world.step();
  dirty = true;
  drawOnce();
  updateReadout(performance.now(), true);
  evaluateActiveChallenge();
  scheduleSave(1200);
  haptic('light');
}

function toggleLab() {
  setLab(refs.lab.hidden);
}

function setLab(open) {
  refs.lab.hidden = !open;
  refs.labToggle.classList.toggle('is-active', open);
  refs.labToggle.setAttribute('aria-expanded', String(open));
  if (open) {
    refs.labStats.textContent = t('labStats', { fps: Math.round(fpsAvg), cells: compactNumber(world ? world.occupied() : 0) });
  }
}

function undo() {
  if (!history || !history.undo(world)) {
    toast(t('noUndo'), 'warn');
    return;
  }
  dirty = true;
  drawOnce();
  updateUndoRedo();
  updateReadout(performance.now(), true);
  scheduleSave(1000);
}

function redo() {
  if (!history || !history.redo(world)) {
    toast(t('noRedo'), 'warn');
    return;
  }
  dirty = true;
  drawOnce();
  updateUndoRedo();
  updateReadout(performance.now(), true);
  scheduleSave(1000);
}

async function clearWorld() {
  const confirmed = await confirmAction({
    title: t('clearTitle'),
    body: t('clearBody'),
    confirm: t('clearCanvas'),
    cancel: t('cancel'),
    danger: true,
  });
  if (!confirmed) return;
  history.push(world);
  world.clear();
  dirty = true;
  updateUndoRedo();
  drawOnce();
  updateReadout(performance.now(), true);
  scheduleSave(1000);
  haptic('medium');
}

async function resetSimulation() {
  const confirmed = await confirmAction({
    title: t('resetTitle'),
    body: t('resetBody'),
    confirm: t('resetSim'),
    cancel: t('cancel'),
  });
  if (!confirmed) return;
  history.push(world);
  const transient = new Set([
    MATERIAL_BY_KEY.fire,
    MATERIAL_BY_KEY.smoke,
    MATERIAL_BY_KEY.steam,
    MATERIAL_BY_KEY.gas,
    MATERIAL_BY_KEY.heat,
    MATERIAL_BY_KEY.cold,
    MATERIAL_BY_KEY.electricity,
  ]);
  for (let i = 0; i < world.mat.length; i += 1) {
    world.temp[i] = AMBIENT;
    world.charge[i] = 0;
    world.life[i] = 0;
    if (transient.has(world.mat[i])) world.remove(i);
  }
  dirty = true;
  drawOnce();
  updateUndoRedo();
  updateReadout(performance.now(), true);
  scheduleSave(1000);
  toast(t('resetSim'));
}

// MARK: - Rendering state to the UI

function updateToolButtons() {
  for (const button of refs.toolButtons) {
    const selected = button.dataset.tool === activeTool;
    button.classList.toggle('is-selected', selected);
    button.setAttribute('aria-pressed', String(selected));
  }
}

function updateCategoryButtons() {
  for (const button of refs.categoryButtons) {
    button.setAttribute('aria-selected', String(button.dataset.category === activeCategory));
    button.classList.toggle('is-selected', button.dataset.category === activeCategory);
  }
  showSelectedCategory();
}

/** Keeps the selected tab in view and shows edge hints when the row scrolls. */
function updateCategoryOverflow() {
  if (!refs.cats || !refs.catsWrap) return;
  const max = refs.cats.scrollWidth - refs.cats.clientWidth;
  const left = refs.cats.scrollLeft > 1;
  const right = max - refs.cats.scrollLeft > 1;
  refs.catsWrap.classList.toggle('can-left', left);
  refs.catsWrap.classList.toggle('can-right', right);
}

function showSelectedCategory() {
  const button = refs.categoryButtons?.find((entry) => entry.dataset.category === activeCategory);
  if (button) {
    try {
      button.scrollIntoView({ inline: 'nearest', block: 'nearest' });
    } catch {
      button.scrollIntoView();
    }
  }
  updateCategoryOverflow();
}

function updateModeButtons() {
  for (const button of refs.modeButtons) {
    const selected = button.dataset.mode === viewMode;
    button.classList.toggle('is-selected', selected);
    button.setAttribute('aria-pressed', String(selected));
  }
}

function updateSpeedButtons() {
  if (refs.speedButton) refs.speedButton.textContent = speed === 0.5 ? t('speedHalf') : `${speed}×`;
  for (const button of refs.speedButtons) {
    const selected = Number(button.dataset.speed) === speed;
    button.classList.toggle('is-selected', selected);
    button.setAttribute('aria-pressed', String(selected));
  }
}

function updateUndoRedo() {
  const canUndo = Boolean(history && history.canUndo);
  const canRedo = Boolean(history && history.canRedo);
  refs.undoButton.disabled = !canUndo;
  refs.redoButton.disabled = !canRedo;
}

function updatePlayButton() {
  if (!refs.playButton) return;
  render(refs.playButton, icon(paused ? 'play' : 'pause', 22));
  refs.playButton.classList.toggle('is-paused', paused);
  refs.playButton.setAttribute('aria-label', paused ? t('play') : t('pause'));
  refs.playButton.title = paused ? t('play') : t('pause');
  refs.pausedPill.hidden = !paused;
}

function updateSelectedInfo() {
  const material = MATERIALS[selectedMaterial];
  if (!material) return;
  refs.infoSwatch.style.setProperty('--c1', `rgb(${material.base.join(',')})`);
  refs.infoSwatch.style.setProperty('--c2', `rgb(${material.shine.join(',')})`);
  const toolMeta = TOOL_META[activeTool];
  const materialName = t(`mat.${material.key}.name`);
  const toolName = t(toolMeta.labelKey);
  refs.infoName.textContent = activeTool === 'eraser' || activeTool === 'dropper'
    ? toolName : `${materialName} · ${toolName}`;
  const description =
    activeTool === 'eraser'
      ? t('toolEraserHint')
      : activeTool === 'dropper'
        ? t('toolDropperHint')
        : activeTool === 'fill'
          ? t('toolFillHint')
          : activeTool === 'line' || activeTool === 'rect' || activeTool === 'circle'
            ? t(toolMeta.hintKey)
            : t(`mat.${material.key}.desc`);
  refs.infoDesc.textContent = description;
}

function renderMaterialRail() {
  if (!refs.materialRail) return;
  const ids = activeCategory === 'recent' ? recents : CATEGORY_MATERIALS[activeCategory] || [];
  refs.materialRail.replaceChildren();
  if (!ids.length) {
    refs.materialRail.append(h('p', { class: 'ps-rail-empty' }, t('recentEmpty')));
    return;
  }
  for (const id of ids) {
    const material = MATERIALS[id];
    if (!material) continue;
    const name = t(`mat.${material.key}.name`);
    const button = h(
      'button',
      {
        type: 'button',
        class: 'ps-swatch',
        'data-material-key': material.key,
        'data-material-id': String(id),
        'aria-label': `${name}. ${t(`mat.${material.key}.desc`)}`,
        'aria-pressed': String(id === selectedMaterial),
        title: t(`mat.${material.key}.desc`),
        onclick: () => selectMaterial(id, { addRecent: true }),
      },
      h(
        'span',
        {
          class: 'ps-swatch-pixels',
          style: `--c1:rgb(${material.base.join(',')});--c2:rgb(${material.shine.join(',')})`,
          'aria-hidden': 'true',
        },
        material.generated ? h('i', { class: 'ps-generated-dot' }) : null,
      ),
      h('span', { class: 'ps-swatch-name' }, name),
    );
    button.classList.toggle('is-selected', id === selectedMaterial);
    refs.materialRail.append(button);
  }
}

function updateReadout(now = performance.now(), force = false) {
  if (!world || !refs.readoutText) return;
  if (!force && now - lastReadoutAt < 450) return;
  const mode = MODE_META.find((entry) => entry.id === viewMode) || MODE_META[0];
  const occupied = world.occupied();
  refs.readoutText.textContent = `${t(mode.labelKey)} · ${t('cells', { n: compactNumber(occupied) })}`;
  if (refs.labStats) refs.labStats.textContent = t('labStats', { fps: Math.round(fpsAvg), cells: compactNumber(occupied) });
  if (refs.labBrushValue) refs.labBrushValue.textContent = String(brushSize);
}

function refreshAll() {
  updateToolButtons();
  updateCategoryButtons();
  updateModeButtons();
  updateSpeedButtons();
  updateUndoRedo();
  updatePlayButton();
  updateSelectedInfo();
  renderMaterialRail();
  updateWorldLabel();
  updateChallengeChip();
  if (refs.brushInput) refs.brushInput.value = String(brushSize);
  if (refs.labBrushInput) refs.labBrushInput.value = String(brushSize);
  if (refs.brushValue) refs.brushValue.textContent = String(brushSize);
  if (refs.labBrushValue) refs.labBrushValue.textContent = String(brushSize);
  refs.lab.hidden = true;
  refs.labToggle.setAttribute('aria-expanded', 'false');
  refs.labToggle.classList.remove('is-active');
}

// MARK: - Challenge session

function updateChallengeChip() {
  if (!refs.challengeChip) return;
  if (!activeChallenge) {
    refs.challengeChip.hidden = true;
    refs.stage.classList.remove('has-challenge');
    return;
  }
  const challenge = CHALLENGE_BY_ID[activeChallenge.id];
  if (!challenge) {
    refs.challengeChip.hidden = true;
    refs.stage.classList.remove('has-challenge');
    return;
  }
  refs.challengeChip.hidden = false;
  refs.stage.classList.add('has-challenge');
  const result = activeChallenge.result || { progress: 0 };
  refs.challengeTitle.textContent = t(challenge.titleKey);
  refs.challengeMeta.textContent =
    activeChallenge.handled && result.complete
      ? t('challengeDone')
      : activeChallenge.handled && result.failed
        ? t('challengeFailed')
        : t('challengeProgress', { n: Math.round((result.progress || 0) * 100) });
  refs.challengeFill.style.width = `${Math.round((result.progress || 0) * 100)}%`;
  refs.challengeChip.classList.toggle('is-complete', Boolean(result.complete));
  refs.challengeChip.classList.toggle('is-failed', Boolean(result.failed));
  refs.challengeChip.setAttribute('aria-label', `${t(challenge.titleKey)}. ${t('challengeProgressA11y', { n: Math.round((result.progress || 0) * 100) })}`);
}

function evaluateActiveChallenge() {
  if (!activeChallenge || activeChallenge.handled || !world) return;
  const result = evaluateChallenge(activeChallenge.id, world, activeChallenge.session);
  activeChallenge.result = result;
  updateChallengeChip();
  if (result.complete) handleChallengeFinished(true);
  else if (result.failed) handleChallengeFinished(false);
}

function handleChallengeFinished(success) {
  if (!activeChallenge || activeChallenge.handled) return;
  lastChallengeId = activeChallenge.id;
  activeChallenge.handled = true;
  activeChallenge.result = activeChallenge.result || {};
  activeChallenge.result.complete = success;
  activeChallenge.result.failed = !success;
  activeChallenge.result.progress = success ? 1 : activeChallenge.result.progress || 0;
  updateChallengeChip();
  paused = true;
  stopLoop();
  updatePlayButton();
  drawOnce();
  const challenge = CHALLENGE_BY_ID[activeChallenge.id];
  const name = challenge ? t(challenge.titleKey) : t('challengeName');
  if (success) {
    challengesDoc.completed[activeChallenge.id] = Date.now();
    store
      ?.set('challenges', challengesDoc)
      .catch((error) => console.warn('Pocket Sandbox: challenge progress was not saved', error));
    confetti();
    haptic('strong');
  } else {
    haptic('medium');
  }
  persistCurrent({ thumb: true, force: true, quiet: true });
  const resultView = h(
    'div',
    { class: `ps-result ${success ? 'is-win' : 'is-loss'}` },
    h('span', { class: 'ps-result-badge' }, icon(success ? 'trophy' : 'reset', 30)),
    h('p', { class: 'ps-result-copy' }, t(success ? 'challengeCompleteBody' : 'challengeFailedBody', { name })),
    h(
      'div',
      { class: 'ps-result-meta' },
      h('span', null, t('goal')),
      h('strong', null, challenge ? t(challenge.targetKey) : ''),
    ),
  );
  const sheet = openDialog({
    label: t(success ? 'challengeCompleteTitle' : 'challengeFailedTitle'),
    content: resultView,
    footer: h(
      'div',
      { class: 'ps-dialog-actions' },
      success
        ? dialogButton(t('challengeKeepPlaying'), () => finishChallengeDialog(sheet), 'primary')
        : dialogButton(t('challengeKeepPlaying'), () => finishChallengeDialog(sheet), 'ghost'),
      success
        ? null
        : dialogButton(t('challengeRetry'), () => {
            sheet.close(null);
            retryChallenge();
          }, 'primary'),
    ),
    onClose: () => finishChallengeDialog(sheet, true),
  });
}

let finishingDialog = false;
function finishChallengeDialog(sheet, fromClose = false) {
  if (finishingDialog) return;
  finishingDialog = true;
  if (!fromClose) sheet.close(true);
  clearChallenge();
  paused = false;
  updatePlayButton();
  startLoop();
  queueMicrotask(() => {
    finishingDialog = false;
  });
}

function clearChallenge() {
  activeChallenge = null;
  updateChallengeChip();
}

async function startChallenge(id) {
  const challenge = CHALLENGE_BY_ID[id];
  if (!challenge) return false;
  closeSheets();
  if (activeChallenge && !activeChallenge.handled) clearChallenge();
  const room = await ensureSceneRoom();
  if (!room) return false;
  await persistCurrent({ thumb: true, force: true, quiet: true });
  const dims = currentSimulationSize();
  const scene = createWorld({ width: dims.width, height: dims.height, seed: seedForSession() });
  applyExperiment(scene, challenge.setup);
  const name = t(challenge.titleKey);
  if (room === 'new') {
    const entry = makeEntry(name, scene, true);
    worldsDoc.worlds.push(entry);
    setActiveWorld(scene, entry, { cancelChallenge: false });
  } else {
    applyExperiment(world, challenge.setup);
    history.clear();
    renderer.setWorld(world);
    const entry = currentEntry();
    if (entry) {
      entry.name = name;
      entry.updatedAt = Date.now();
    }
    updateWorldLabel();
  }
  lastChallengeId = id;
  activeChallenge = {
    id,
    session: createSession(id, world),
    result: { progress: 0, current: 0, target: 1, detail: {} },
    handled: false,
  };
  paused = false;
  dirty = true;
  updatePlayButton();
  updateChallengeChip();
  refreshAll();
  drawOnce();
  startLoop();
  await persistCurrent({ thumb: true, force: true, quiet: true });
  toast(t('challengeStarted', { name }));
  return true;
}

function retryChallenge(id = activeChallenge?.id || lastChallengeId) {
  lastChallengeId = id;
  const challenge = CHALLENGE_BY_ID[id];
  if (!challenge) return;
  clearChallenge();
  applyExperiment(world, challenge.setup);
  history.clear();
  renderer.setWorld(world);
  paused = false;
  dirty = true;
  activeChallenge = {
    id,
    session: createSession(id, world),
    result: { progress: 0, current: 0, target: 1, detail: {} },
    handled: false,
  };
  updatePlayButton();
  updateChallengeChip();
  drawOnce();
  startLoop();
  scheduleSave(1000);
  toast(t('challengeStarted', { name: t(challenge.titleKey) }));
}

let lastChallengeId = null;

// MARK: - Scenes

async function ensureSceneRoom() {
  const atLimit = worldsDoc.worlds.length >= WORLD_LIMIT;
  if (!atLimit && world.occupied() === 0) return 'reuse';
  if (!atLimit) return 'new';
  if (world.occupied() === 0) return 'reuse';
  const replace = await confirmAction({
    title: t('sceneReplaceTitle'),
    body: t('sceneReplaceBody'),
    confirm: t('sceneReplaceConfirm'),
    cancel: t('cancel'),
    danger: true,
  });
  return replace ? 'replace' : null;
}

async function loadExperimentScene(id) {
  const experiment = EXPERIMENTS.find((entry) => entry.id === id);
  if (!experiment) return;
  closeSheets();
  if (activeChallenge && !activeChallenge.handled) clearChallenge();
  const room = await ensureSceneRoom();
  if (!room) return;
  await persistCurrent({ thumb: true, force: true, quiet: true });
  const name = t(experiment.titleKey);
  if (room === 'new') {
    const dims = currentSimulationSize();
    const scene = createWorld({ width: dims.width, height: dims.height, seed: seedForSession() });
    applyExperiment(scene, id);
    const entry = makeEntry(name, scene, true);
    worldsDoc.worlds.push(entry);
    setActiveWorld(scene, entry, { cancelChallenge: false });
  } else {
    applyExperiment(world, id);
    history.clear();
    renderer.setWorld(world);
    const entry = currentEntry();
    if (entry) {
      entry.name = name;
      entry.updatedAt = Date.now();
    }
    updateWorldLabel();
  }
  paused = false;
  dirty = true;
  updatePlayButton();
  refreshAll();
  drawOnce();
  startLoop();
  await persistCurrent({ thumb: true, force: true, quiet: true });
  toast(t('experimentLoaded', { name }));
}

// MARK: - World library UI

function closeSheets() {
  for (const dialog of document.querySelectorAll('dialog.ps-dialog')) {
    try {
      dialog.close();
    } catch {
      // Already closed.
    }
    dialog.remove();
  }
  document.documentElement.classList.remove('ps-dialog-open');
}

async function switchWorld(id) {
  if (id === worldsDoc.currentId) {
    closeSheets();
    return;
  }
  const entry = worldsDoc.worlds.find((item) => item.id === id);
  if (!entry) return;
  closeSheets();
  await persistCurrent({ thumb: true, force: true, quiet: true });
  try {
    installEntry(entry);
    paused = false;
    updatePlayButton();
    startLoop();
    drawOnce();
    scheduleSave(600);
  } catch (error) {
    console.warn('Pocket Sandbox: could not load world', error);
    toast(t('worldLoadFailed'), 'warn');
  }
}

async function createBlankWorld() {
  if (worldsDoc.worlds.length >= WORLD_LIMIT) {
    toast(t('worldMax'), 'warn');
    openWorlds();
    return;
  }
  await persistCurrent({ thumb: true, force: true, quiet: true });
  const dims = currentSimulationSize();
  const next = createWorld({ width: dims.width, height: dims.height, seed: seedForSession() });
  const count = worldsDoc.worlds.length + 1;
  const entry = makeEntry(`${t('worldDefault')} ${count}`, next, true);
  worldsDoc.worlds.push(entry);
  setActiveWorld(next, entry);
  paused = false;
  updatePlayButton();
  refreshAll();
  drawOnce();
  startLoop();
  await queuePersistDoc();
  closeSheets();
  toast(t('worldCreatedToast'));
}

async function duplicateCurrentWorld() {
  if (worldsDoc.worlds.length >= WORLD_LIMIT) {
    toast(t('worldMax'), 'warn');
    return;
  }
  await persistCurrent({ thumb: true, force: true, quiet: true });
  const source = currentEntry();
  if (!source) return;
  const copyWorld = deserializeWorld(source.data);
  const dims = currentSimulationSize();
  copyWorld.resize(dims.width, dims.height);
  const name = `${source.name} copy`.slice(0, 40);
  const entry = makeEntry(name, copyWorld, true);
  worldsDoc.worlds.push(entry);
  setActiveWorld(copyWorld, entry);
  paused = false;
  updatePlayButton();
  refreshAll();
  drawOnce();
  startLoop();
  await queuePersistDoc();
  closeSheets();
  toast(t('worldDuplicated'));
}

async function deleteWorld(entry) {
  closeSheets();
  const confirmed = await confirmAction({
    title: t('worldDeleteTitle', { name: entry.name }),
    body: t('worldDeleteBody'),
    confirm: t('delete'),
    cancel: t('cancel'),
    danger: true,
  });
  if (!confirmed) {
    openWorlds();
    return;
  }
  const index = worldsDoc.worlds.findIndex((item) => item.id === entry.id);
  if (index < 0) return;
  const deletingCurrent = entry.id === worldsDoc.currentId;
  worldsDoc.worlds.splice(index, 1);
  if (deletingCurrent) {
    if (!worldsDoc.worlds.length) {
      worldsDoc.currentId = '';
      const dims = currentSimulationSize();
      const next = createWorld({ width: dims.width, height: dims.height, seed: seedForSession() });
      const created = makeEntry(t('worldDefault'), next, true);
      worldsDoc.worlds.push(created);
      worldsDoc.currentId = created.id;
      setActiveWorld(next, created);
    } else {
      const nextEntry = worldsDoc.worlds[Math.min(index, worldsDoc.worlds.length - 1)];
      worldsDoc.currentId = nextEntry.id;
      try {
        installEntry(nextEntry);
      } catch (error) {
        console.warn('Pocket Sandbox: could not load the next world', error);
      }
    }
  }
  dirty = false;
  await queuePersistDoc();
  updateWorldLabel();
  refreshAll();
  drawOnce();
  toast(t('worldDeleted'));
  openWorlds();
}

async function renameWorld(entry) {
  closeSheets();
  const nextName = await openNameDialog(entry.name, entry.id === worldsDoc.currentId);
  if (!nextName) {
    openWorlds();
    return;
  }
  entry.name = nextName;
  entry.updatedAt = Date.now();
  if (entry.data && typeof entry.data === 'object') {
    entry.data.meta = { ...(entry.data.meta || {}), name: nextName };
  }
  if (entry.id === worldsDoc.currentId) {
    dirty = true;
    await persistCurrent({ thumb: false, force: true, quiet: true });
  } else {
    await queuePersistDoc();
  }
  updateWorldLabel();
  toast(t('savedToast'));
  openWorlds();
}

function openNameDialog(initial, isCurrent) {
  return new Promise((resolve) => {
    const input = h('input', {
      class: 'ps-input',
      type: 'text',
      maxlength: '40',
      value: initial,
      'aria-label': t('saveNameLabel'),
      placeholder: t('worldNamePlaceholder'),
    });
    let settled = false;
    const finish = (value) => {
      if (settled) return;
      settled = true;
      resolve(value);
      sheet.close(value);
    };
    const save = () => {
      const value = input.value.trim().slice(0, 40);
      finish(value || initial || t('worldDefault'));
    };
    input.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') {
        event.preventDefault();
        save();
      }
    });
    const sheet = openDialog({
      label: t('worldName'),
      content: h('div', { class: 'ps-form' }, h('span', { class: 'ps-field-label' }, t('saveNameLabel')), input, h('p', { class: 'ps-dialog-copy' }, isCurrent ? t('autosaveNote') : '')),
      footer: h(
        'div',
        { class: 'ps-dialog-actions' },
        dialogButton(t('cancel'), () => finish(null), 'ghost'),
        dialogButton(t('save'), save, 'primary'),
      ),
      onClose: () => {
        if (!settled) {
          settled = true;
          resolve(null);
        }
      },
    });
    window.setTimeout(() => input.focus(), 40);
  });
}

function openWorlds() {
  const body = h('div', { class: 'ps-worlds' });
  body.append(h('p', { class: 'ps-dialog-copy' }, t('worldLibraryDesc')));
  const count = h('p', { class: 'ps-world-count' }, t('worldCount', { n: worldsDoc.worlds.length, max: WORLD_LIMIT }));
  body.append(count);
  if (!worldsDoc.worlds.length) body.append(h('p', { class: 'ps-empty' }, t('noWorlds')));
  for (const entry of worldsDoc.worlds) {
    const current = entry.id === worldsDoc.currentId;
    const thumb = entry.thumb
      ? h('img', { class: 'ps-world-thumb', src: entry.thumb, alt: '', loading: 'lazy' })
      : h('span', { class: 'ps-world-thumb ps-world-thumb-empty', 'aria-hidden': 'true' }, icon('grid', 22));
    const name = h('span', { class: 'ps-world-name-row' }, h('strong', null, entry.name));
    const meta = h('span', { class: 'ps-world-meta' }, t('worldEdited', { when: formatWhen(entry.updatedAt, t.locale) }));
    const load = h(
      'button',
      { type: 'button', class: 'ps-world-load', onclick: () => switchWorld(entry.id), disabled: current },
      icon(current ? 'check' : 'chevronRight', 17),
      current ? t('worldCurrent') : t('loadWorld'),
    );
    const actions = h(
      'div',
      { class: 'ps-world-actions' },
      iconButton('pencil', t('rename'), () => renameWorld(entry)),
      iconButton('trash', t('delete'), () => deleteWorld(entry)),
    );
    body.append(
      h(
        'div',
        { class: `ps-world-row ${current ? 'is-current' : ''}` },
        thumb,
        h('span', { class: 'ps-world-text' }, name, meta),
        h('div', { class: 'ps-world-side' }, load, actions),
      ),
    );
  }
  const footer = h(
    'div',
    { class: 'ps-dialog-actions ps-dialog-actions-wrap' },
    dialogButton(t('newWorld'), () => createBlankWorld(), 'ghost'),
    dialogButton(t('duplicate'), () => duplicateCurrentWorld(), 'ghost'),
    dialogButton(t('importWorld'), () => triggerImport(), 'ghost'),
    dialogButton(t('close'), () => closeSheets(), 'primary'),
  );
  openDialog({
    label: t('worldLibrary'),
    content: body,
    footer,
    className: 'ps-sheet-worlds',
  });
}

function triggerImport() {
  if (worldsDoc.worlds.length >= WORLD_LIMIT) {
    toast(t('worldMax'), 'warn');
    return;
  }
  importInput.value = '';
  importInput.click();
}

async function handleImportFile(file) {
  if (!file) return;
  try {
    const text = await readFileText(file, MAX_IMPORT_BYTES);
    const raw = JSON.parse(text);
    const importedWorld = deserializeWorld(raw);
    if (worldsDoc.worlds.length >= WORLD_LIMIT) {
      toast(t('worldMax'), 'warn');
      return;
    }
    closeSheets();
    await persistCurrent({ thumb: true, force: true, quiet: true });
    const fallbackName = file.name.replace(/\.json$/i, '').slice(0, 40);
    const name = String(raw.meta?.name || fallbackName || t('worldDefault')).trim().slice(0, 40) || t('worldDefault');
    if (!raw.meta || typeof raw.meta !== 'object') raw.meta = {};
    raw.meta.name = name;
    const entry = {
      id: uid(),
      name,
      createdAt: Date.now(),
      updatedAt: Date.now(),
      thumb: thumbnailForWorld(importedWorld),
      data: raw,
    };
    worldsDoc.worlds.push(entry);
    installEntry(entry);
    paused = false;
    updatePlayButton();
    refreshAll();
    startLoop();
    await queuePersistDoc();
    toast(t('worldImported', { name }));
  } catch (error) {
    console.warn('Pocket Sandbox: import failed', error);
    toast(t('worldImportError'), 'warn');
  }
}

// MARK: - Sheets and menus

function openMenu() {
  const rows = [
    {
      icon: 'worlds',
      label: t('menuWorlds'),
      detail: currentEntry()?.name || t('worldDefault'),
      onclick: () => openWorlds(),
    },
    {
      icon: 'save',
      label: t('saveNow'),
      detail: t('autosaveNote'),
      onclick: async () => {
        closeSheets();
        await saveNow();
      },
    },
    {
      icon: 'plus',
      label: t('freeSandbox'),
      detail: t('freeSandboxDetail'),
      onclick: () => {
        closeSheets();
        createBlankWorld();
      },
    },
    {
      icon: 'flask',
      label: t('experiments'),
      detail: t('menuExperimentsDetail'),
      onclick: () => openExperiments(),
    },
    {
      icon: 'trophy',
      label: t('challenges'),
      detail: `${t('menuChallengesDetail')} · ${t('challengeOf', { done: Object.keys(challengesDoc.completed).length, total: CHALLENGES.length })}`,
      onclick: () => openChallenges(),
    },
    {
      icon: 'image',
      label: t('exportPng'),
      detail: t('menuPngDetail'),
      onclick: () => {
        closeSheets();
        exportPng();
      },
    },
    {
      icon: 'download',
      label: t('exportWorld'),
      detail: t('menuJsonDetail'),
      onclick: () => {
        closeSheets();
        exportJson();
      },
    },
    {
      icon: 'upload',
      label: t('importWorld'),
      detail: t('menuImportDetail'),
      onclick: () => triggerImport(),
    },
    {
      icon: 'help',
      label: t('help'),
      detail: t('menuHelpDetail'),
      onclick: () => openHelp(),
    },
    {
      icon: 'info',
      label: t('about'),
      detail: t('menuAboutDetail'),
      onclick: () => openAbout(),
    },
  ];
  const viewRow = h(
    'div',
    { class: 'ps-menu-view' },
    h('span', { class: 'ps-menu-section-label' }, t('menuViewSection')),
    h(
      'div',
      { class: 'ps-view-chips' },
      MODE_META.map((mode) =>
        h(
          'button',
          {
            type: 'button',
            class: `ps-view-chip ${mode.id === viewMode ? 'is-selected' : ''}`,
            onclick: () => {
              setViewMode(mode.id);
              closeSheets();
            },
          },
          icon(mode.icon, 16),
          t(mode.labelKey),
        ),
      ),
    ),
  );
  const content = h(
    'div',
    { class: 'ps-menu' },
    h(
      'div',
      { class: 'ps-menu-intro' },
      h('strong', null, t('menuTitle')),
      h('span', null, t('menuSubtitle')),
    ),
    h('div', { class: 'ps-menu-list' }, rows.map((row) =>
      h(
        'button',
        { type: 'button', class: 'ps-menu-row', onclick: row.onclick },
        h('span', { class: 'ps-menu-icon' }, icon(row.icon, 19)),
        h('span', { class: 'ps-menu-text' }, h('strong', null, row.label), h('span', null, row.detail)),
        h('span', { class: 'ps-menu-chevron' }, icon('chevronRight', 16)),
      ),
    )),
    viewRow,
    h('p', { class: 'ps-dialog-note' }, t('aboutInspiration')),
    h('p', { class: 'ps-dialog-note ps-version' }, t('aboutVersion', { version: host.appVersion || '1.0.0' })),
  );
  openDialog({ label: t('menu'), content, className: 'ps-sheet-menu' });
}

function openHelp() {
  const tips = [
    ['helpTip1Title', 'helpTip1'],
    ['helpTip2Title', 'helpTip2'],
    ['helpTip3Title', 'helpTip3'],
    ['helpTip4Title', 'helpTip4'],
    ['helpTip5Title', 'helpTip5'],
    ['helpTip6Title', 'helpTip6'],
    ['helpTip7Title', 'helpTip7'],
  ];
  const content = h(
    'div',
    { class: 'ps-help' },
    h('p', { class: 'ps-dialog-copy' }, t('helpIntro')),
    h(
      'ol',
      { class: 'ps-tips' },
      tips.map(([title, body], index) =>
        h(
          'li',
          null,
          h('span', { class: 'ps-tip-index' }, String(index + 1)),
          h('span', null, h('strong', null, t(title)), h('span', null, t(body))),
        ),
      ),
    ),
    h('p', { class: 'ps-privacy' }, icon('check', 16), t('helpPrivacy')),
  );
  openDialog({ label: t('helpTitle'), content, footer: h('div', { class: 'ps-dialog-actions' }, dialogButton(t('close'), () => closeSheets(), 'primary')) });
}

function openAbout() {
  const content = h(
    'div',
    { class: 'ps-about' },
    h('p', null, t('aboutP1')),
    h('p', null, t('aboutP2')),
    h('p', null, t('aboutP3')),
    h('p', { class: 'ps-about-license' }, t('aboutLicense')),
    h('p', { class: 'ps-dialog-note' }, t('aboutVersion', { version: host.appVersion || '1.0.0' })),
  );
  openDialog({ label: t('aboutTitle'), content, footer: h('div', { class: 'ps-dialog-actions' }, dialogButton(t('close'), () => closeSheets(), 'primary')) });
}

function openExperiments() {
  const grid = h('div', { class: 'ps-experiments' });
  for (const experiment of EXPERIMENTS) {
    const preview = h('canvas', { class: 'ps-exp-preview', 'aria-hidden': 'true' });
    const card = h(
      'button',
      { type: 'button', class: 'ps-exp-card', onclick: () => loadExperimentScene(experiment.id) },
      preview,
      h(
        'span',
        { class: 'ps-exp-copy' },
        h('strong', null, t(experiment.titleKey)),
        h('span', null, t(experiment.descKey)),
      ),
      h('span', { class: 'ps-exp-go' }, icon('chevronRight', 16)),
    );
    grid.append(card);
    requestAnimationFrame(() => {
      try {
        const previewWorld = buildExperiment(experiment.id, { width: 112, height: 72 });
        preview.width = 224;
        preview.height = 144;
        renderer.drawPreview(preview, previewWorld, 'normal', 0);
      } catch {
        // A preview failure should never block the list.
      }
    });
  }
  openDialog({
    label: t('experiments'),
    content: h('div', null, h('p', { class: 'ps-dialog-copy' }, t('experimentIntro')), grid, h('p', { class: 'ps-dialog-note' }, t('experimentsFooter'))),
    className: 'ps-sheet-experiments',
  });
}

function openChallenges() {
  const content = h(
    'div',
    { class: 'ps-challenges' },
    h('p', { class: 'ps-dialog-copy' }, t('challengeIntro')),
    h('p', { class: 'ps-challenge-count' }, t('challengeOf', { done: Object.keys(challengesDoc.completed).length, total: CHALLENGES.length })),
  );
  for (const challenge of CHALLENGES) {
    const completedAt = challengesDoc.completed[challenge.id];
    const isActive = activeChallenge && activeChallenge.id === challenge.id;
    const result = isActive ? activeChallenge.result : null;
    const progress = result ? Math.round((result.progress || 0) * 100) : completedAt ? 100 : 0;
    const preview = h('canvas', { class: 'ps-challenge-preview', 'aria-hidden': 'true' });
    const progressBar = h('span', { class: 'ps-challenge-bar' }, h('i', { style: `width:${progress}%` }));
    const buttonLabel = isActive ? t('challengeRestart') : completedAt ? t('challengePlayAgain') : t('challengeStart');
    const card = h(
      'div',
      { class: `ps-challenge-card ${completedAt ? 'is-complete' : ''} ${isActive ? 'is-active' : ''}`, style: `--challenge:${challenge.color}` },
      preview,
      h(
        'div',
        { class: 'ps-challenge-copy' },
        h('div', { class: 'ps-challenge-flags' }, completedAt ? h('span', { class: 'ps-flag is-good' }, icon('check', 12), t('challengeDone')) : isActive ? h('span', { class: 'ps-flag' }, t('challengeActive')) : null),
        h('strong', null, t(challenge.titleKey)),
        h('p', null, t(challenge.descKey)),
        h('div', { class: 'ps-challenge-target' }, h('span', null, t('goal')), h('span', null, t(challenge.targetKey))),
        progressBar,
        result ? h('span', { class: 'ps-challenge-current' }, challengeMetric(challenge.id, result)) : null,
      ),
      h(
        'button',
        {
          type: 'button',
          class: 'ps-challenge-start',
          onclick: () => {
            if (isActive) {
              closeSheets();
              retryChallenge();
            } else {
              startChallenge(challenge.id);
            }
          },
        },
        buttonLabel,
        icon('chevronRight', 15),
      ),
    );
    content.append(card);
    requestAnimationFrame(() => {
      try {
        const previewWorld = buildExperiment(challenge.setup, { width: 82, height: 82 });
        preview.width = 164;
        preview.height = 164;
        renderer.drawPreview(preview, previewWorld, 'normal', 0);
      } catch {
        // Ignore a preview failure.
      }
    });
  }
  content.append(h('p', { class: 'ps-dialog-note' }, t('challengeFooter')));
  openDialog({ label: t('challengeSheetTitle'), content, className: 'ps-sheet-challenges' });
}

function challengeMetric(id, result) {
  const current = result && Number.isFinite(result.current) ? result.current : 0;
  switch (id) {
    case 'grow':
      return t('challengeGrowMetric', { current: Math.round(current) });
    case 'glass':
      return t('challengeGlassMetric', { current: Math.round(current) });
    case 'cycle':
      return t('challengeCycleMetric', { current: Math.round(current) });
    case 'firebreak':
      return t('challengeFireMetric', { current: result?.detail?.fireFree ?? 0 });
    case 'circuit':
      return t('challengeCircuitMetric', { current: Math.round(current) });
    case 'village':
      return t('challengeVillageMetric', { current: Math.max(0, Math.round(current)) });
    default:
      return '';
  }
}

function openMaterialDetail() {
  const material = MATERIALS[selectedMaterial];
  if (!material) return;
  const reactions = [];
  for (const other of MATERIALS) {
    if (!other || other.id === material.id || other.id === EMPTY) continue;
    // Pair list is cheap enough for one sheet.
    if (testReaction(material.id, other.id)) reactions.push(other);
  }
  const swatch = h('span', {
    class: 'ps-detail-swatch',
    style: `--c1:rgb(${material.base.join(',')});--c2:rgb(${material.shine.join(',')})`,
    'aria-hidden': 'true',
  });
  const property = (label, value) => h('div', { class: 'ps-detail-property' }, h('span', null, label), h('strong', null, value));
  const content = h(
    'div',
    { class: 'ps-detail' },
    h('div', { class: 'ps-detail-head' }, swatch, h('div', null, h('strong', null, t(`mat.${material.key}.name`)), h('span', null, t(`mat.${material.key}.desc`)))),
    material.generated ? h('p', { class: 'ps-generated-note' }, t('materialGeneratedHint')) : null,
    h(
      'div',
      { class: 'ps-detail-grid' },
      property(t('state'), t(STATE_LABEL[material.state] || 'stateSpecial')),
      property(t('density'), String(material.density)),
      property(t('temperature'), `${material.temp}°`),
      property(t('conductivity'), material.electric > 0 ? t('yes') : t('no')),
      property(t('flammable'), material.flammable > 0 ? t('yes') : t('no')),
      property(t('generated'), material.generated ? t('yes') : t('no')),
    ),
    h(
      'div',
      { class: 'ps-reacts' },
      h('span', { class: 'ps-field-label' }, t('reactsWith')),
      reactions.length
        ? h(
            'div',
            { class: 'ps-reaction-chips' },
            reactions.map((other) =>
              h(
                'button',
                {
                  type: 'button',
                  class: 'ps-reaction-chip',
                  onclick: () => {
                    selectMaterial(other.id, { addRecent: true });
                    closeSheets();
                  },
                },
                h('i', { style: `background:rgb(${other.base.join(',')})` }),
                t(`mat.${other.key}.name`),
              ),
            ),
          )
        : h('span', { class: 'ps-muted' }, t('noReactions')),
    ),
    h('p', { class: 'ps-dialog-note' }, t('materialSheetHint')),
  );
  openDialog({
    label: t(`mat.${material.key}.name`),
    content,
    footer: h(
      'div',
      { class: 'ps-dialog-actions' },
      dialogButton(t('close'), () => closeSheets(), 'ghost'),
      dialogButton(t('selectMaterial'), () => {
        selectMaterial(material.id, { addRecent: true });
        closeSheets();
      }, 'primary'),
    ),
    className: 'ps-sheet-material',
  });
}

function testReaction(a, b) {
  return Boolean(RULE_INDEX[a * MATERIAL_COUNT + b]);
}

// MARK: - Export

async function saveNow() {
  await persistCurrent({ thumb: true, force: true, quiet: false });
  if (store?.volatile) toast(t('storageWarning'), 'warn');
}

async function exportJson() {
  if (!world) return;
  try {
    await persistCurrent({ thumb: false, force: true, quiet: true });
    const data = serializeWorld(world, { name: currentEntry()?.name || t('worldDefault'), id: worldsDoc.currentId });
    const blob = new Blob([JSON.stringify(data)], { type: 'application/json' });
    const filename = `${slugifyFile(data.meta.name)}-${new Date().toISOString().slice(0, 10)}.json`;
    const result = await shareOrDownload(blob, filename, t('exportWorld'));
    if (result === 'failed') toast(t('exportFailed'), 'warn');
    else toast(t('worldExported'));
  } catch (error) {
    console.warn('Pocket Sandbox: export failed', error);
    toast(t('exportFailed'), 'warn');
  }
}

function canvasBlob() {
  return new Promise((resolve) => {
    if (typeof refs.canvas.toBlob === 'function') {
      refs.canvas.toBlob((blob) => resolve(blob), 'image/png');
    } else {
      resolve(null);
    }
  });
}

function dataUrlToBlob(dataUrl) {
  try {
    const [head, payload] = String(dataUrl).split(',');
    const mime = /:(.*?);/.exec(head)?.[1] || 'image/png';
    const binary = atob(payload);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
    return new Blob([bytes], { type: mime });
  } catch {
    return null;
  }
}

async function exportPng() {
  try {
    await persistCurrent({ thumb: false, force: true, quiet: true });
    let blob = await canvasBlob();
    if (!blob) blob = dataUrlToBlob(refs.canvas.toDataURL('image/png'));
    if (!blob) {
      toast(t('exportFailed'), 'warn');
      return;
    }
    const filename = `${slugifyFile(currentEntry()?.name || t('worldDefault'))}-${new Date().toISOString().slice(0, 10)}.png`;
    const result = await shareOrDownload(blob, filename, t('exportPng'));
    if (result === 'failed') toast(t('exportFailed'), 'warn');
    else toast(t('pngExported'));
  } catch (error) {
    console.warn('Pocket Sandbox: PNG export failed', error);
    toast(t('exportFailed'), 'warn');
  }
}

// MARK: - Lifecycle

function onVisibilityChange() {
  if (document.visibilityState === 'hidden') onHostPause();
  else onHostResume();
}

function onHostPause() {
  if (hidden) return;
  hidden = true;
  wasRunningBeforeHide = !paused;
  stopLoop();
  persistCurrent({ thumb: true, force: false, quiet: true });
}

function onHostResume() {
  if (!hidden) return;
  hidden = false;
  if (wasRunningBeforeHide && !paused) startLoop();
  else drawOnce();
}

function onPageHide() {
  hidden = true;
  wasRunningBeforeHide = !paused;
  stopLoop();
  persistCurrent({ thumb: true, force: false, quiet: true });
}

function onPageShow() {
  if (hidden) {
    hidden = false;
    if (wasRunningBeforeHide && !paused) startLoop();
    else drawOnce();
  }
}

function cleanup() {
  stopLoop();
  clearTimeout(saveTimer);
  clearTimeout(resizeTimer);
  if (stageObserver) stageObserver.disconnect();
  stageObserver = null;
  if (renderer) renderer.destroy();
  renderer = null;
  world = null;
}

window.addEventListener('unload', cleanup);

function onKeyDown(event) {
  const target = event.target;
  if (target && (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement || target instanceof HTMLButtonElement)) return;
  if (document.querySelector('dialog.ps-dialog')) {
    if (event.key === 'Escape') {
      // The dialog's own cancel event handles it.
    }
    return;
  }
  if (event.metaKey || event.ctrlKey) {
    if (event.key.toLowerCase() === 'z') {
      event.preventDefault();
      if (event.shiftKey) redo();
      else undo();
    }
    return;
  }
  if (event.key === ' ') {
    event.preventDefault();
    togglePause();
    return;
  }
  if (event.key === '[') {
    event.preventDefault();
    setBrushSize(brushSize - 1);
    return;
  }
  if (event.key === ']') {
    event.preventDefault();
    setBrushSize(brushSize + 1);
    return;
  }
  const toolIndex = Number(event.key);
  if (toolIndex >= 1 && toolIndex <= TOOLS.length) {
    event.preventDefault();
    setTool(TOOLS[toolIndex - 1]);
    return;
  }
  if (event.key.toLowerCase() === 'b') setTool('brush');
  else if (event.key.toLowerCase() === 'e') setTool('eraser');
  else if (event.key === '?') openHelp();
}

// MARK: - Loading and debug

function hideLoading() {
  if (!refs.loading) return;
  refs.loading.classList.add('is-hidden');
  window.setTimeout(() => {
    refs.loading.hidden = true;
  }, 520);
}

function confetti() {
  if (prefersReducedMotion()) return;
  const layer = h('div', { class: 'ps-confetti', 'aria-hidden': 'true' });
  for (let i = 0; i < 28; i += 1) {
    layer.append(
      h('i', {
        style: `--x:${Math.random() * 100}%;--d:${Math.random() * 0.5 + 0.5}s;--r:${Math.random() * 360}deg;--c:${
          ['#7ef0c9', '#ffd166', '#79c8ff', '#ff8d6b', '#e9f7f0'][i % 5]
        }`,
      }),
    );
  }
  document.body.append(layer);
  window.setTimeout(() => layer.remove(), 2800);
}

function exposeDebugApi() {
  window.__pocketSandbox = {
    get world() {
      return world;
    },
    get renderer() {
      return renderer;
    },
    get state() {
      return {
        paused,
        mode: viewMode,
        tool: activeTool,
        material: MATERIALS[selectedMaterial]?.key,
        speed,
        brushSize,
        currentId: worldsDoc.currentId,
        worldName: currentEntry()?.name || '',
        activeChallenge: activeChallenge?.id || null,
        completed: Object.keys(challengesDoc.completed),
        fps: fpsAvg,
        saveState,
      };
    },
    loadExperiment(id) {
      closeSheets();
      if (activeChallenge) clearChallenge();
      applyExperiment(world, id);
      const experiment = EXPERIMENTS.find((entry) => entry.id === id);
      if (experiment) {
        const entry = currentEntry();
        if (entry) entry.name = t(experiment.titleKey);
        updateWorldLabel();
      }
      history.clear();
      renderer.setWorld(world);
      paused = true;
      updatePlayButton();
      drawOnce();
      updateReadout(performance.now(), true);
      updateUndoRedo();
    },
    beginChallenge(id) {
      return startChallenge(id);
    },
    selectMaterial(key) {
      setMaterialFromKey(key);
    },
    setMode(mode) {
      setViewMode(mode);
    },
    selectTool(tool) {
      setTool(tool);
    },
    pause() {
      if (!paused) togglePause();
    },
    play() {
      if (paused) togglePause();
    },
    step(count = 1) {
      for (let i = 0; i < Math.max(1, Math.min(600, count)); i += 1) world.step();
      dirty = true;
      drawOnce();
      updateReadout(performance.now(), true);
      evaluateActiveChallenge();
    },
    clear() {
      world.clear();
      history.clear();
      history.push(world);
      dirty = true;
      drawOnce();
      updateUndoRedo();
      updateReadout(performance.now(), true);
    },
    paint(key, x, y, size = 4) {
      const id = MATERIAL_BY_KEY[key];
      if (id === undefined) return false;
      history.push(world);
      const changed = paintBrush(world, x, y, id, size);
      afterDraw(changed);
      return changed;
    },
    counts() {
      const counts = world.counts();
      const out = {};
      for (const material of MATERIALS) if (material && !material.hidden) out[material.key] = counts[material.id];
      return out;
    },
    saveNow,
    openWorlds,
    openExperiments,
    openChallenges,
    openMenu,
    render() {
      drawOnce();
    },
  };
}

// Keep the boot error visible rather than a blank screen.
boot().catch((error) => {
  console.error('Pocket Sandbox failed to boot', error);
  const root = document.getElementById('app');
  if (root) {
    render(
      root,
      h(
        'div',
        { class: 'ps-boot-error' },
        h('h1', null, t('appName')),
        h('p', null, t('errorGeneric')),
        h('button', { type: 'button', class: 'ps-button primary', onclick: () => location.reload() }, t('retry')),
      ),
    );
  }
  host.ready();
});
