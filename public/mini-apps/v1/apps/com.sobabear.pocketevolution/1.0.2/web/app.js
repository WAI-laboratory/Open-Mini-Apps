/**
 * Pocket Evolution — application shell.
 *
 * The simulation lives in sim/ and never touches the DOM. This file owns the
 * canvas, pointer gestures, chrome, sheets, persistence and the fixed-step
 * clock. HUD text updates at 5 Hz; the world renders at display rate with
 * interpolated organism positions. No DOM node is created per organism.
 */

import { copyText, createI18n, h, host, render } from './kit/kit.js';
import { openStore } from './kit/store.js';
import { STRINGS } from './strings.js';
import { icon } from './icons.js';
import {
  GENES,
  GENE_KEYS,
  genePercent,
  sanitizeGenome,
} from './sim/genome.js';
import {
  BODY_SHAPES,
  SPECIES_PALETTE,
  SPECIES_PRESETS,
  customDefinition,
  isHex,
  presetDefinition,
} from './sim/species.js';
import {
  DEFAULT_WIDTH,
  DEFAULT_HEIGHT,
  TOPOLOGIES,
} from './sim/terrain.js';
import {
  TICK_SECONDS,
  advance,
  closestOrganism,
  createWorld,
  introduceSpecies,
  lineageFor,
  paintWorld,
  populationBySpecies,
  recordSample,
  removeOrganismsInRadius,
  setPopulationLimit,
  spawnSpeciesAt,
  speciesById,
  stepWorld,
  triggerWorldEvent,
} from './sim/world.js';
import {
  activeEvents,
  recomputeEventModifiers,
} from './sim/events.js';
import {
  CHALLENGES,
  challengeFor,
  challengeSetup,
  createChallengeState,
  updateChallenge,
} from './sim/challenges.js';
import {
  createRenderer,
  drawSpeciesPreview,
} from './sim/render.js';
import {
  MAX_IMPORT_BYTES,
  parseWorldJson,
  snapshotForStorage,
  worldFromSnapshot,
  worldToJson,
} from './sim/serialize.js';
import {
  buildSpeciesTree,
  eventTimeline,
  minMax,
} from './sim/analytics.js';

const t = createI18n(STRINGS);
document.documentElement.lang = t.locale;
document.title = t('title');

const APP_VERSION = '1.0.2';
const STORE_SCHEMA = 1;
const STORE_KEYS = ['worlds', 'activeWorld', 'settings', 'challengeRecords'];
const AUTOSAVE_MS = 6500;
const THUMB_INTERVAL_MS = 45000;
const MAX_WORLDS = 12;

const TOOL_META = {
  plant: { icon: 'leaf', labelKey: 'toolPlant', sim: 'plant' },
  water: { icon: 'drop', labelKey: 'toolWater', sim: 'water' },
  mountain: { icon: 'mountain', labelKey: 'toolMountain', sim: 'mountain' },
  forest: { icon: 'tree', labelKey: 'toolForest', sim: 'forest' },
  desert: { icon: 'sun', labelKey: 'toolDesert', sim: 'desert' },
  fertile: { icon: 'sprout', labelKey: 'toolFertile', sim: 'fertile' },
  remove: { icon: 'eraser', labelKey: 'toolRemove', sim: null },
  warm: { icon: 'flame', labelKey: 'toolWarm', sim: 'tempUp' },
  cool: { icon: 'snow', labelKey: 'toolCool', sim: 'tempDown' },
  spawn: { icon: 'dna', labelKey: 'toolSpawn', sim: null },
};

const EVENT_META = {
  drought: { icon: 'sun', labelKey: 'eventDrought', hintKey: 'eventDroughtHint', toastKey: 'eventDroughtToast' },
  iceAge: { icon: 'snow', labelKey: 'eventIceAge', hintKey: 'eventIceAgeHint', toastKey: 'eventIceAgeToast' },
  heatwave: { icon: 'flame', labelKey: 'eventHeatwave', hintKey: 'eventHeatwaveHint', toastKey: 'eventHeatwaveToast' },
  flood: { icon: 'drop', labelKey: 'eventFlood', hintKey: 'eventFloodHint', toastKey: 'eventFloodToast' },
  disease: { icon: 'virus', labelKey: 'eventDisease', hintKey: 'eventDiseaseHint', toastKey: 'eventDiseaseToast' },
  meteor: { icon: 'meteor', labelKey: 'eventMeteor', hintKey: 'eventMeteorHint', toastKey: 'eventMeteorToast' },
  foodShortage: { icon: 'leaf', labelKey: 'eventFoodShortage', hintKey: 'eventFoodShortageHint', toastKey: 'eventFoodShortageToast' },
  abundance: { icon: 'sparkle', labelKey: 'eventAbundance', hintKey: 'eventAbundanceHint', toastKey: 'eventAbundanceToast' },
};

const TOPOLOGY_KEYS = {
  balanced: 'topologyBalanced',
  islands: 'topologyIslands',
  desert: 'topologyDesert',
  tundra: 'topologyTundra',
  flooded: 'topologyFlooded',
};

const PRESET_LABEL_KEYS = {
  'fast-runner': 'presetFastRunner',
  'giant-herbivore': 'presetGiantHerbivore',
  'apex-predator': 'presetApexPredator',
  swarm: 'presetSwarm',
  survivor: 'presetSurvivor',
  generalist: 'presetGeneralist',
  primordial: 'presetPrimordial',
};

const DEATH_KEYS = {
  age: 'deathAge',
  starvation: 'deathStarvation',
  predation: 'deathPredation',
  climate: 'deathClimate',
  disease: 'deathDisease',
  drowning: 'deathDrowning',
  meteor: 'deathMeteor',
  removed: 'deathRemoved',
  unknown: 'deathUnknown',
};

const BEHAVIOR_KEYS = {
  wander: 'behaviorWander',
  rest: 'behaviorRest',
  graze: 'behaviorGraze',
  hunt: 'behaviorHunt',
  flee: 'behaviorFlee',
  court: 'behaviorCourt',
  escape: 'behaviorEscape',
};

const BRUSH_SIZES = [
  { id: 0, radius: 1.8, labelKey: 'brushSmall' },
  { id: 1, radius: 4.2, labelKey: 'brushMedium' },
  { id: 2, radius: 8.5, labelKey: 'brushLarge' },
];

const CHART_COLORS = {
  dark: {
    accent: '#7df3c5',
    warm: '#ffd39a',
    danger: '#ff7b83',
    cool: '#8dcaff',
    line: 'rgba(214, 255, 241, 0.13)',
    ink: '#eafff7',
    muted: 'rgba(177, 214, 203, 0.64)',
  },
  light: {
    accent: '#0f8f6e',
    warm: '#bb7723',
    danger: '#b9444c',
    cool: '#3f73a8',
    line: 'rgba(18, 58, 45, 0.14)',
    ink: '#12271f',
    muted: 'rgba(48, 85, 71, 0.66)',
  },
};

const app = {
  store: null,
  world: null,
  worldId: null,
  setup: null,
  worlds: [],
  settings: { quality: 'auto', populationLimit: 320, speed: 1, tipsSeen: false },
  challengeRecords: {},
  renderer: null,
  running: true,
  speed: 1,
  accumulator: 0,
  lastTimestamp: 0,
  lastPausedRender: 0,
  raf: 0,
  quality: 2,
  qualityBase: 2,
  qualityCooldown: 0,
  frameTimes: [],
  selectedId: -1,
  following: false,
  tool: null,
  spawnSpeciesId: null,
  brushIndex: 1,
  onboarding: false,
  onboardingKind: 'balanced',
  sheet: null,
  saving: false,
  savePromise: Promise.resolve(),
  savePending: false,
  lastSaveAt: 0,
  lastThumbAt: 0,
  dirty: false,
  lastHudAt: 0,
  lastInspectorAt: 0,
  lastInspectorId: -1,
  lastChallengeAt: 0,
  challengeShownFor: null,
  toastTimer: 0,
  analyticsTimer: 0,
  creatorAnimation: 0,
  theme: 'dark',
  suspended: false,
  refs: {},
  pointers: new Map(),
  gesture: null,
  pointerMode: null,
  panLast: null,
  panMoved: false,
  lastPaint: null,
  exportJson: '',
  lastSaveErrorAt: 0,
};

// ---------------------------------------------------------------------------
// Small utilities
// ---------------------------------------------------------------------------

function clamp(value, min, max) {
  return value < min ? min : value > max ? max : value;
}

function tempText(celsius) {
  const value = Number.isFinite(celsius) ? celsius : 0;
  if (host.temperatureUnit === 'fahrenheit') return `${Math.round((value * 9) / 5 + 32)}°F`;
  return `${Math.round(value)}°C`;
}

function tempValue(celsius) {
  return host.temperatureUnit === 'fahrenheit' ? (celsius * 9) / 5 + 32 : celsius;
}

function formatElapsed(seconds) {
  const value = Math.max(0, Math.floor(Number(seconds) || 0));
  const minutes = Math.floor(value / 60);
  const rest = value % 60;
  return `${minutes}:${String(rest).padStart(2, '0')}`;
}

function formatShort(seconds) {
  const value = Math.max(0, Number(seconds) || 0);
  if (value < 90) return `${Math.round(value)}${t('secShort')}`;
  return `${Math.floor(value / 60)}${t('minShort')}`;
}

function formatNumber(value, digits = 0) {
  if (!Number.isFinite(value)) return '–';
  return value.toFixed(digits);
}

function formatWhen(timestamp) {
  if (!timestamp) return '–';
  try {
    return new Intl.DateTimeFormat(t.locale, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }).format(new Date(timestamp));
  } catch {
    return new Date(timestamp).toLocaleString();
  }
}

function presetLabel(id) {
  return t(PRESET_LABEL_KEYS[id] || 'customSpecies');
}

function topologyLabel(topology) {
  return t(TOPOLOGY_KEYS[topology] || 'defaultWorldName');
}

function challengeLabel(id) {
  const challenge = challengeFor(id);
  return challenge ? t(challenge.nameKey) : id;
}

function deathLabel(cause) {
  return t(DEATH_KEYS[cause] || 'deathUnknown');
}

function behaviorLabel(org) {
  if (!org) return '';
  if (org.sick) return t('behaviorSick');
  return t(BEHAVIOR_KEYS[org.state] || 'behaviorWander');
}

function dietLabel(org) {
  const diet = org && org.dietClass;
  return t(diet === 'carnivore' ? 'dietCarnivore' : diet === 'omnivore' ? 'dietOmnivore' : 'dietHerbivore');
}

function inspectorGeneLabel(key) {
  if (key === 'tolerance') return t('geneToleranceShort');
  if (key === 'thermalOptimum') return t('geneThermalOptimumShort');
  return geneLabel(key);
}

function geneLabel(key) {
  const map = {
    size: 'geneSize',
    speed: 'geneSpeed',
    vision: 'geneVision',
    metabolism: 'geneMetabolism',
    aggression: 'geneAggression',
    fertility: 'geneFertility',
    lifespan: 'geneLifespan',
    defense: 'geneDefense',
    camouflage: 'geneCamouflage',
    intelligence: 'geneIntelligence',
    tolerance: 'geneTolerance',
    thermalOptimum: 'geneThermalOptimum',
    diet: 'geneDiet',
  };
  return t(map[key] || key);
}

function geneHint(key) {
  return t(`gene${key.charAt(0).toUpperCase()}${key.slice(1)}Hint`);
}

function seedForDisplay(setup, world) {
  if (setup && setup.seedText) return setup.seedText;
  if (setup && setup.seed != null) return String(setup.seed);
  return world ? String(world.seed >>> 0) : '';
}

function randomSeed() {
  const words = ['moss', 'tide', 'amber', 'fern', 'dusk', 'coral', 'lichen', 'spore', 'ridge', 'ember', 'glow', 'drift', 'quartz', 'reed', 'mica', 'dune'];
  let word = words[Math.floor(Math.random() * words.length)];
  let number = Math.floor(Math.random() * 900 + 100);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    const values = new Uint32Array(2);
    crypto.getRandomValues(values);
    word = words[values[0] % words.length];
    number = (values[1] % 900) + 100;
  }
  return `${word}-${number}`;
}

function uid() {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) return `w${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
  return `w${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
}

function nowMs() {
  return Date.now();
}

function pruneWorlds() {
  if (app.worlds.length <= MAX_WORLDS) return;
  const removed = app.worlds.splice(MAX_WORLDS);
  if (app.store) {
    for (const record of removed) app.store.delete(`world:${record.id}`).catch(() => {});
  }
}

function currentRecord() {
  return app.worlds.find((world) => world.id === app.worldId) || null;
}

function livingSpecies() {
  return app.world ? app.world.species.filter((species) => species.liveCount > 0) : [];
}

function speciesOf(org) {
  return app.world ? speciesById(app.world, org.speciesId) : null;
}

function speciesColor(species) {
  return species && species.primary ? species.primary : '#8df7c0';
}

function brush() {
  return BRUSH_SIZES[clamp(app.brushIndex, 0, BRUSH_SIZES.length - 1)];
}

function showToast(message, duration = 2200) {
  const node = app.refs.toast;
  if (!node) return;
  node.textContent = message;
  node.hidden = false;
  node.classList.add('is-visible');
  clearTimeout(app.toastTimer);
  app.toastTimer = setTimeout(() => {
    node.classList.remove('is-visible');
    setTimeout(() => {
      node.hidden = true;
    }, 180);
  }, duration);
}

function setSaveBadge(state) {
  const node = app.refs.saveState;
  if (!node) return;
  if (node.dataset.state === state) return;
  node.dataset.state = state;
  if (state === 'saving') node.textContent = t('saving');
  else if (state === 'dirty') node.textContent = t('unsaved');
  else node.textContent = t('saved');
}

// ---------------------------------------------------------------------------
// Boot and shell
// ---------------------------------------------------------------------------

function detectTheme() {
  return window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
}

function applyTheme() {
  app.theme = detectTheme();
  document.documentElement.dataset.theme = app.theme;
  if (app.renderer) app.renderer.setTheme(app.theme);
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', app.theme === 'light' ? '#eaf2ed' : '#04070b');
  document.documentElement.style.colorScheme = app.theme;
}

function buildShell() {
  const root = document.getElementById('app');
  const canvas = h('canvas', { class: 'pe-stage', 'aria-label': t('title') });
  const mark = h('span', { class: 'pe-mark' }, icon('dna', 21));
  const worldName = h('span', { class: 'pe-world-name' }, t('defaultWorldName'));
  const saveState = h('span', { class: 'pe-save-state', 'aria-live': 'polite' }, t('saved'));
  const identity = h(
    'button',
    { type: 'button', class: 'pe-identity', 'aria-label': t('worlds'), onclick: () => openWorlds() },
    mark,
    h('span', { class: 'pe-identity-text' }, h('span', { class: 'pe-brand' }, 'POCKET EVOLUTION'), h('span', { class: 'pe-world-line' }, worldName, h('i', { class: 'pe-sep' }, '·'), saveState)),
  );
  const pauseButton = h('button', { type: 'button', class: 'pe-round', 'aria-label': t('pause'), onclick: togglePause });
  const speedButton = h(
    'button',
    { type: 'button', class: 'pe-round pe-round-speed', 'aria-label': t('speed'), onclick: openSpeedSheet },
    h('span', { class: 'pe-speed-value' }, '1×'),
  );
  const menuButton = h('button', { type: 'button', class: 'pe-round', 'aria-label': t('menu'), onclick: openMenu }, icon('menu', 20));
  const top = h('header', { class: 'pe-top' }, identity, h('div', { class: 'pe-top-actions' }, pauseButton, speedButton, menuButton));

  const statLife = h('strong', { class: 'pe-stat-value' }, '0');
  const statGen = h('strong', { class: 'pe-stat-value' }, '0');
  const statFood = h('strong', { class: 'pe-stat-value' }, '0%');
  const statTemp = h('strong', { class: 'pe-stat-value' }, '18°C');
  const statTime = h('strong', { class: 'pe-stat-value pe-stat-time' }, '0:00');
  const stats = h(
    'div',
    { class: 'pe-stats', role: 'group', 'aria-label': t('title') },
    h('span', { class: 'pe-stat' }, statLife, h('small', null, t('lifeUpper'))),
    h('span', { class: 'pe-stat' }, statGen, h('small', null, t('genUpper'))),
    h('span', { class: 'pe-stat' }, statFood, h('small', null, t('foodUpper'))),
    h('span', { class: 'pe-stat' }, statTemp, h('small', null, t('tempUpper'))),
    h('span', { class: 'pe-stat pe-stat-clock' }, statTime, h('small', null, t('timeElapsed'))),
  );
  const eventsRow = h('div', { class: 'pe-event-row', hidden: true });
  const challengeChip = h('button', { type: 'button', class: 'pe-challenge-chip', hidden: true, onclick: openActiveChallenge });

  const toolTitle = h('span', { class: 'pe-tool-title' }, '');
  const brushDots = h('span', { class: 'pe-brush-dots', role: 'group', 'aria-label': t('brushSize') });
  const toolHud = h(
    'div',
    { class: 'pe-tool-hud', hidden: true },
    h('span', { class: 'pe-tool-icon' }, icon('tools', 18)),
    toolTitle,
    brushDots,
    h('button', { type: 'button', class: 'pe-tool-done', onclick: clearTool }, t('done')),
  );
  const followChip = h(
    'button',
    { type: 'button', class: 'pe-follow-chip', hidden: true, onclick: stopFollowing },
    icon('target', 15),
    h('span', {}, ''),
  );

  const dock = h(
    'nav',
    { class: 'pe-dock', 'aria-label': t('title') },
    h('button', { type: 'button', class: 'pe-dock-button', onclick: openTools }, h('span', { class: 'pe-dock-icon' }, icon('tools', 20)), h('span', null, t('tools'))),
    h('button', { type: 'button', class: 'pe-dock-button', onclick: () => openSpeciesCreator() }, h('span', { class: 'pe-dock-icon' }, icon('dna', 20)), h('span', null, t('species'))),
    h('button', { type: 'button', class: 'pe-dock-button pe-dock-center', onclick: openSpeedSheet }, h('span', { class: 'pe-dock-speed' }, h('span', { class: 'pe-dock-speed-value' }, '1×'), h('small', null, t('speed'))), h('span', { class: 'pe-dock-play', hidden: true }, icon('play', 14))),
    h('button', { type: 'button', class: 'pe-dock-button', onclick: () => openAnalytics() }, h('span', { class: 'pe-dock-icon' }, icon('chart', 20)), h('span', null, t('dataTab'))),
    h('button', { type: 'button', class: 'pe-dock-button', onclick: openWorlds }, h('span', { class: 'pe-dock-icon' }, icon('globe', 20)), h('span', null, t('worldTab'))),
  );

  const inspector = h('section', { class: 'pe-inspector', hidden: true, 'aria-label': t('inspector') });
  const brushCursor = h('div', { class: 'pe-brush-cursor', hidden: true });
  const toast = h('div', { class: 'pe-toast', role: 'status', 'aria-live': 'polite', hidden: true });
  const busy = h('div', { class: 'pe-busy', hidden: true }, h('span', { class: 'pe-busy-dot' }), h('span', { class: 'pe-busy-text' }, ''));
  const sheetRoot = h('div', { class: 'pe-sheet-root' });
  const onboarding = h('div', { class: 'pe-onboarding', hidden: true });

  const shell = h(
    'div',
    { class: 'pe-shell' },
    canvas,
    h('div', { class: 'pe-vignette' }),
    top,
    stats,
    eventsRow,
    challengeChip,
    inspector,
    h('div', { class: 'pe-bottom-cluster' }, followChip, toolHud, dock),
    brushCursor,
    toast,
    busy,
    sheetRoot,
    onboarding,
  );
  root.replaceChildren(shell);
  app.refs = {
    root,
    shell,
    canvas,
    identity,
    worldName,
    saveState,
    pauseButton,
    speedButtons: [speedButton],
    dockSpeed: dock.querySelector('.pe-dock-speed-value'),
    dockPlay: dock.querySelector('.pe-dock-play'),
    stats: { life: statLife, gen: statGen, food: statFood, temp: statTemp, time: statTime },
    eventsRow,
    challengeChip,
    toolHud,
    toolTitle,
    brushDots,
    followChip,
    inspector,
    dock,
    brushCursor,
    toast,
    busy,
    busyText: busy.querySelector('.pe-busy-text'),
    sheetRoot,
    onboarding,
    speedButton,
  };
  app.renderer = createRenderer(canvas);
  app.renderer.setTheme(app.theme);
  buildBrushDots();
  bindCanvas();
  resizeStage();
  window.addEventListener('resize', resizeStage);
  if (window.ResizeObserver) {
    const observer = new ResizeObserver(resizeStage);
    observer.observe(shell);
  }
  if (window.matchMedia) {
    const media = window.matchMedia('(prefers-color-scheme: light)');
    const onChange = () => applyTheme();
    if (media.addEventListener) media.addEventListener('change', onChange);
    else if (media.addListener) media.addListener(onChange);
  }
  document.addEventListener('visibilitychange', onVisibility);
  window.addEventListener('pagehide', () => queueSave({ thumbnail: true }));
  const native = window.SnapnoteMiniApp;
  if (native && typeof native.on === 'function') {
    native.on('pause', () => {
      queueSave({ thumbnail: true });
      app.suspended = true;
    });
    native.on('resume', () => {
      app.suspended = false;
      app.lastTimestamp = 0;
    });
  }
}

function resizeStage() {
  if (!app.renderer) return;
  const rect = app.refs.shell.getBoundingClientRect();
  app.renderer.resize(rect.width, rect.height, window.devicePixelRatio || 1);
}

function buildBrushDots() {
  const row = app.refs.brushDots;
  if (!row) return;
  render(
    row,
    BRUSH_SIZES.map((size) =>
      h(
        'button',
        {
          type: 'button',
          class: 'pe-brush-dot',
          'aria-label': t(size.labelKey),
          'aria-pressed': app.brushIndex === size.id ? 'true' : 'false',
          onclick: () => {
            app.brushIndex = size.id;
            buildBrushDots();
            updateBrushCursorPosition();
            queueSave({ thumbnail: false });
          },
        },
        h('span', { style: `width:${5 + size.id * 4}px;height:${5 + size.id * 4}px` }),
      ),
    ),
  );
}

function applyQuality() {
  const setting = app.settings.quality || 'auto';
  const memory = Number(navigator.deviceMemory) || 8;
  const base = memory <= 4 ? 1 : 2;
  app.qualityBase = base;
  if (setting === 'high') app.quality = 2;
  else if (setting === 'balanced') app.quality = 1;
  else if (setting === 'low') app.quality = 0;
  else app.quality = base;
  if (app.renderer) app.renderer.setQuality(app.quality);
  app.qualityCooldown = 0;
  app.frameTimes = [];
}

function onVisibility() {
  if (document.hidden) {
    app.suspended = true;
    queueSave({ thumbnail: true });
  } else {
    app.suspended = false;
    app.lastTimestamp = 0;
    app.accumulator = 0;
  }
}

async function boot() {
  detectTheme();
  applyTheme();
  buildShell();
  try {
    app.store = await openStore({ schema: STORE_SCHEMA, keys: STORE_KEYS });
  } catch {
    app.store = null;
  }
  if (app.store) {
    const storedSettings = await app.store.get('settings');
    if (storedSettings && typeof storedSettings === 'object') app.settings = { ...app.settings, ...storedSettings };
    const worlds = await app.store.get('worlds');
    if (Array.isArray(worlds)) app.worlds = worlds.filter((record) => record && record.id).slice(0, MAX_WORLDS);
    const records = await app.store.get('challengeRecords');
    if (records && typeof records === 'object') app.challengeRecords = records;
  }
  app.speed = [1, 2, 5, 10].includes(app.settings.speed) ? app.settings.speed : 1;
  app.qualityBase = (Number(navigator.deviceMemory) || 8) <= 4 ? 1 : 2;
  applyQuality();
  let loaded = null;
  let activeId = null;
  if (app.store) activeId = await app.store.get('activeWorld');
  const record = app.worlds.find((entry) => entry.id === activeId) || app.worlds[0];
  if (record && app.store) {
    try {
      const snapshot = await app.store.get(`world:${record.id}`);
      if (snapshot) {
        loaded = worldFromSnapshot(snapshot);
        activeId = record.id;
      }
    } catch (error) {
      console.warn('Could not open the saved world', error);
    }
  }
  if (loaded) {
    app.world = loaded;
    app.worldId = record.id;
    app.setup = record.setup || fallbackSetup(loaded);
    app.running = true;
    app.renderer.setWorld(loaded);
    app.renderer.setSelected(-1);
    app.challengeShownFor = loaded.challenge && loaded.challenge.status === 'complete' ? loaded.challenge.id : null;
    app.lastSaveAt = nowMs();
    updateWorldChrome();
    updateHud(true);
    rendererFrameOnce();
    if (loaded.challenge) updateChallenge(loaded);
  } else {
    startPreview();
    showOnboarding();
  }
  setSaveBadge('saved');
  requestAnimationFrame(frame);
  host.ready();
}

function rendererFrameOnce() {
  if (!app.world) return;
  app.renderer.render(app.world, { alpha: 1, selectedId: app.selectedId });
}

function fallbackSetup(world) {
  return { kind: 'sandbox', seed: String(world.seed), topology: world.topology, climate: world.climateBase, starters: [], name: world.name };
}

// ---------------------------------------------------------------------------
// World creation and world manager
// ---------------------------------------------------------------------------

function starterDefinitions(kind) {
  if (kind === 'genesis') {
    return [
      {
        preset: 'primordial',
        name: t('presetPrimordial'),
        count: 14,
        mutationRate: 0.1,
        genome: { size: 0.78, speed: 0.9, vision: 0.78, metabolism: 1.08, aggression: 0.24, fertility: 1.12, lifespan: 0.86, defense: 0.3, camouflage: 0.36, intelligence: 0.58, tolerance: 0.55, thermalOptimum: 0.55, diet: 0.2 },
      },
    ];
  }
  if (kind === 'desert') {
    return [
      {
        preset: 'generalist',
        name: t('starterMeadow'),
        count: 20,
        mutationRate: 0.05,
        genome: { size: 0.95, speed: 0.85, vision: 0.95, metabolism: 0.95, aggression: 0.2, fertility: 1.18, lifespan: 0.94, defense: 0.4, camouflage: 0.6, intelligence: 0.9, tolerance: 0.72, thermalOptimum: 0.67, diet: 0.06 },
      },
    ];
  }
  if (kind === 'islands') {
    return [
      { preset: 'fast-runner', name: t('starterDarter'), count: 12, mutationRate: 0.04, genome: { diet: 0.05, fertility: 1.25 } },
      { preset: 'survivor', name: t('presetSurvivor'), count: 8, mutationRate: 0.035 },
      { preset: 'apex-predator', name: t('starterHunter'), count: 4, mutationRate: 0.03 },
    ];
  }
  if (kind === 'tundra') {
    return [
      { preset: 'survivor', name: t('presetSurvivor'), count: 16, mutationRate: 0.045, genome: { thermalOptimum: 0.35, tolerance: 0.8, diet: 0.06 } },
      { preset: 'generalist', name: t('starterMeadow'), count: 10, mutationRate: 0.04, genome: { thermalOptimum: 0.4, tolerance: 0.75 } },
    ];
  }
  return [
    {
      preset: 'generalist',
      name: t('starterMeadow'),
      count: 18,
      mutationRate: 0.035,
      genome: { size: 1.02, speed: 0.9, vision: 0.95, metabolism: 0.95, aggression: 0.18, fertility: 1.18, lifespan: 1, defense: 0.42, camouflage: 0.38, intelligence: 1, tolerance: 0.56, thermalOptimum: 0.55, diet: 0.06 },
    },
    {
      preset: 'fast-runner',
      name: t('starterDarter'),
      count: 10,
      mutationRate: 0.04,
      genome: { size: 0.62, speed: 1.55, vision: 0.9, metabolism: 1.15, aggression: 0.08, fertility: 1.26, lifespan: 0.8, defense: 0.16, camouflage: 0.28, intelligence: 0.75, tolerance: 0.5, thermalOptimum: 0.55, diet: 0.06 },
    },
    {
      preset: 'apex-predator',
      name: t('starterHunter'),
      count: 4,
      mutationRate: 0.03,
      genome: { size: 1.45, speed: 1.38, vision: 1.5, metabolism: 1.24, aggression: 0.78, fertility: 0.52, lifespan: 1.05, defense: 0.48, camouflage: 0.4, intelligence: 1.3, tolerance: 0.52, thermalOptimum: 0.55, diet: 0.9 },
    },
  ];
}

function defaultSetup(kind = 'balanced', seedText = '', topology = 'balanced') {
  const normalizedKind = kind === 'balanced' || kind === 'genesis' || kind === 'desert' ? kind : 'balanced';
  const name =
    normalizedKind === 'genesis'
      ? t('defaultWorldNameGenesis')
      : normalizedKind === 'desert'
        ? t('defaultWorldNameDesert')
        : topology !== 'balanced'
          ? topologyLabel(topology)
          : t('defaultWorldName');
  const resolvedTopology = normalizedKind === 'desert' ? 'desert' : topology;
  const climate =
    normalizedKind === 'desert' || resolvedTopology === 'desert'
      ? 29
      : resolvedTopology === 'tundra'
        ? 8
        : resolvedTopology === 'flooded'
          ? 20
          : resolvedTopology === 'islands'
            ? 21
            : 19;
  return {
    kind: normalizedKind,
    seedText: seedText || randomSeed(),
    seed: seedText || null,
    topology: resolvedTopology,
    climate,
    populationLimit: app.settings.populationLimit || 320,
    name,
    starters: starterDefinitions(normalizedKind),
  };
}

function makeDefinition(entry, fallbackName) {
  const base = presetDefinition(entry?.preset || entry?.presetId || 'generalist');
  const name = entry?.name || fallbackName || presetLabel(entry?.preset || entry?.presetId || 'generalist');
  const genome = { ...base.genome, ...(entry?.genome || {}) };
  return {
    ...base,
    name: String(name).slice(0, 48),
    genome: sanitizeGenome(genome),
    shape: entry?.shape || base.shape,
    primary: isHex(entry?.primary) ? entry.primary : base.primary,
    secondary: isHex(entry?.secondary) ? entry.secondary : base.secondary,
    reproduction: entry?.reproduction || base.reproduction,
    mutationRate: entry?.mutationRate != null ? Number(entry.mutationRate) : base.mutationRate,
    origin: entry?.origin || base.origin,
    presetId: entry?.preset || entry?.presetId || base.presetId || null,
  };
}

function buildWorldFromSetup(setup) {
  const challengeId = setup.kind === 'challenge' ? setup.challengeId : null;
  const challenge = challengeId ? createChallengeState(challengeId, 0) : null;
  const world = createWorld({
    width: DEFAULT_WIDTH,
    height: DEFAULT_HEIGHT,
    seed: setup.seed ?? setup.seedText ?? randomSeed(),
    topology: setup.topology,
    climate: setup.climate,
    name: setup.name,
    populationLimit: setup.populationLimit || app.settings.populationLimit || 320,
    challenge,
    coolingRate: setup.coolingRate || 0,
    schedule: setup.schedule || [],
  });
  const entries = setup.starters || [];
  entries.forEach((entry, index) => {
    const definition = makeDefinition(entry);
    const options = { recordSample: false };
    const fraction = setup.kind === 'challenge' && setup.challengeId === 'island-biodiversity'
      ? [[0.28, 0.34], [0.72, 0.3], [0.52, 0.72]][index % 3]
      : [
          [0.5 + Math.cos(index * 2.31) * 0.17, 0.5 + Math.sin(index * 2.31) * 0.17],
          [0.5 + Math.cos(index * 2.31 + 1.1) * 0.17, 0.5 + Math.sin(index * 2.31 + 1.1) * 0.17],
        ][index % 2];
    if (fraction) {
      options.x = world.width * fraction[0];
      options.y = world.height * fraction[1];
      options.spread = 7;
    }
    introduceSpecies(world, definition, entry.count || 10, options);
  });
  if (Array.isArray(setup.preEvents)) {
    for (const preEvent of setup.preEvents) {
      if (preEvent.delay) {
        world.schedule.push({ at: world.time + Number(preEvent.delay), type: preEvent.type, intensity: preEvent.intensity });
        continue;
      }
      const options = { intensity: preEvent.intensity };
      if (preEvent.type === 'meteor') {
        options.radiusScale = preEvent.radiusScale || 0.08;
        options.center = {
          x: world.width * (preEvent.center?.x || 0.5),
          y: world.height * (preEvent.center?.y || 0.5),
        };
      }
      triggerWorldEvent(world, preEvent.type, options);
    }
  }
  world.counters.lastBirths = world.counters.births;
  recordSample(world);
  return world;
}

function startPreview() {
  const preview = buildWorldFromSetup({
    kind: 'balanced',
    seedText: randomSeed(),
    topology: 'balanced',
    climate: 19,
    name: t('defaultWorldName'),
    starters: starterDefinitions('balanced'),
    populationLimit: 320,
  });
  advance(preview, 32);
  app.world = preview;
  app.worldId = null;
  app.setup = null;
  app.running = true;
  app.renderer.setWorld(preview);
  updateHud(true);
  rendererFrameOnce();
}

async function createNewWorld(setup, options = {}) {
  if (app.worldId) {
    try {
      await queueSave({ thumbnail: true });
    } catch {
      // A failed save should not prevent the next world from opening.
    }
  }
  const world = buildWorldFromSetup(setup);
  const id = options.id || uid();
  const now = nowMs();
  const record = {
    id,
    name: world.name,
    seed: seedForDisplay(setup, world),
    seedValue: world.seed,
    createdAt: now,
    updatedAt: now,
    thumbnail: options.thumbnail || '',
    population: world.organisms.length,
    generation: world.maxGeneration,
    topology: world.topology,
    challengeId: setup.challengeId || null,
    setup: JSON.parse(JSON.stringify(setup)),
  };
  const existing = app.worlds.findIndex((entry) => entry.id === id);
  if (existing >= 0) app.worlds[existing] = record;
  else app.worlds.unshift(record);
  pruneWorlds();
  app.world = world;
  app.worldId = id;
  app.setup = record.setup;
  app.selectedId = -1;
  app.following = false;
  app.accumulator = 0;
  app.running = true;
  app.speed = options.speed || app.speed;
  app.challengeShownFor = world.challenge && world.challenge.status === 'complete' ? world.challenge.id : null;
  app.renderer.setWorld(world);
  app.renderer.setSelected(-1);
  hideOnboarding();
  clearTool();
  closeInspector();
  updateWorldChrome();
  updateHud(true);
  setSaveBadge('dirty');
  app.dirty = true;
  queueSave({ thumbnail: true });
  rendererFrameOnce();
  return world;
}

function updateWorldChrome() {
  if (!app.refs.worldName || !app.world) return;
  app.refs.worldName.textContent = app.world.name;
  document.title = `${app.world.name} — ${t('title')}`;
}

function saveCurrentWorld(options = {}) {
  return queueSave({ thumbnail: true, ...options });
}

function queueSave(options = {}) {
  if (!app.world || !app.worldId) return Promise.resolve();
  app.savePending = true;
  if (app.saving) return app.savePromise;
  app.saving = true;
  const run = (async () => {
    while (app.savePending) {
      app.savePending = false;
      try {
        await persistWorld(options);
      } catch (error) {
        console.warn('Save failed', error);
        if (nowMs() - app.lastSaveErrorAt > 10000) {
          app.lastSaveErrorAt = nowMs();
          showToast(t('worldSaveFailed'));
        }
      }
    }
  })();
  app.savePromise = run.finally(() => {
    app.saving = false;
  });
  return app.savePromise;
}

async function persistWorld(options = {}) {
  if (!app.store || !app.world || !app.worldId) return;
  const saveId = app.worldId;
  const record = app.worlds.find((entry) => entry.id === saveId);
  if (!record) return;
  setSaveBadge('saving');
  const snapshot = snapshotForStorage(app.world, nowMs());
  let thumbnail = null;
  const wantsThumb = options.thumbnail === true || nowMs() - app.lastThumbAt > THUMB_INTERVAL_MS;
  if (wantsThumb) {
    try {
      thumbnail = app.renderer.captureThumbnail();
      app.lastThumbAt = nowMs();
    } catch {
      thumbnail = null;
    }
  }
  record.name = app.world.name;
  record.seed = seedForDisplay(app.setup, app.world);
  record.seedValue = app.world.seed;
  record.updatedAt = nowMs();
  record.population = app.world.organisms.length;
  record.generation = app.world.maxGeneration;
  record.topology = app.world.topology;
  record.challengeId = app.world.challenge ? app.world.challenge.id : null;
  record.setup = app.setup ? JSON.parse(JSON.stringify(app.setup)) : fallbackSetup(app.world);
  if (thumbnail) record.thumbnail = thumbnail;
  await app.store.set(`world:${saveId}`, snapshot);
  await app.store.set('worlds', app.worlds);
  await app.store.set('activeWorld', app.worldId);
  app.lastSaveAt = nowMs();
  app.dirty = false;
  setSaveBadge('saved');
}

function saveSettings() {
  if (app.store) app.store.set('settings', app.settings).catch(() => {});
}

async function openWorld(id) {
  if (id === app.worldId) {
    closeSheet();
    return;
  }
  const record = app.worlds.find((entry) => entry.id === id);
  if (!record || !app.store) return;
  if (app.worldId) await queueSave({ thumbnail: true });
  try {
    const snapshot = await app.store.get(`world:${id}`);
    if (!snapshot) throw new Error('missing');
    const world = worldFromSnapshot(snapshot);
    app.world = world;
    app.worldId = id;
    app.setup = record.setup || fallbackSetup(world);
    app.selectedId = -1;
    app.following = false;
    app.accumulator = 0;
    app.running = true;
    app.renderer.setWorld(world);
    app.renderer.setSelected(-1);
    app.challengeShownFor = world.challenge && world.challenge.status === 'complete' ? world.challenge.id : null;
    app.lastSaveAt = nowMs();
    clearTool();
    closeInspector();
    hideOnboarding();
    closeSheet();
    updateWorldChrome();
    updateHud(true);
    setSaveBadge('saved');
    rendererFrameOnce();
    showToast(t('welcomeBack'));
  } catch {
    showToast(t('openWorldFailed'));
  }
}

async function deleteWorld(id) {
  const record = app.worlds.find((entry) => entry.id === id);
  if (!record) return;
  app.worlds = app.worlds.filter((entry) => entry.id !== id);
  if (app.store) {
    try {
      await app.store.delete(`world:${id}`);
      await app.store.set('worlds', app.worlds);
    } catch {
      // A missing key is already deleted.
    }
  }
  if (app.worldId === id) {
    app.world = null;
    app.worldId = null;
    app.setup = null;
    closeInspector();
    clearTool();
    if (app.worlds.length) {
      await openWorld(app.worlds[0].id);
    } else {
      startPreview();
      showOnboarding();
    }
  }
  showToast(t('deleteWorldToast'));
}

// ---------------------------------------------------------------------------
// Main loop
// ---------------------------------------------------------------------------

function frame(timestamp) {
  app.raf = requestAnimationFrame(frame);
  if (!app.world) return;
  if (app.suspended || document.hidden) {
    app.lastTimestamp = timestamp;
    return;
  }
  if (!app.lastTimestamp) app.lastTimestamp = timestamp;
  const dt = Math.min(0.25, Math.max(0, (timestamp - app.lastTimestamp) / 1000));
  app.lastTimestamp = timestamp;
  const world = app.world;
  let steps = 0;
  if (app.running) {
    app.accumulator += dt * app.speed;
    const maxSteps = 42;
    while (app.accumulator >= TICK_SECONDS && steps < maxSteps) {
      stepWorld(world);
      app.accumulator -= TICK_SECONDS;
      steps += 1;
    }
    if (app.accumulator > 0.3) app.accumulator = 0.3;
    if (steps > 0) app.dirty = true;
  }
  if (app.following) {
    const org = world.byId.get(app.selectedId);
    if (org && org.alive) {
      app.renderer.centerOn(org.x, org.y);
    } else {
      stopFollowing(true);
    }
  }
  const alpha = app.running ? clamp(app.accumulator / TICK_SECONDS, 0, 1) : 1;
  const shouldRender = app.running || !app.lastPausedRender || timestamp - app.lastPausedRender >= 66;
  if (shouldRender) {
    app.renderer.render(world, { alpha, selectedId: app.selectedId });
    app.lastPausedRender = timestamp;
    updateQuality(dt);
  }
  if (timestamp - app.lastHudAt > 180) {
    app.lastHudAt = timestamp;
    updateHud();
    updateInspector();
    updateChallengeChip();
  }
  if (app.running && nowMs() - app.lastSaveAt > AUTOSAVE_MS && app.dirty) {
    queueSave({ thumbnail: false });
  }
}

function updateQuality(dt) {
  if (!app.renderer || (app.settings.quality || 'auto') !== 'auto') return;
  app.frameTimes.push(dt);
  if (app.frameTimes.length > 90) app.frameTimes.shift();
  if (app.qualityCooldown > 0) {
    app.qualityCooldown -= dt;
    return;
  }
  if (app.frameTimes.length < 45) return;
  const average = app.frameTimes.reduce((sum, value) => sum + value, 0) / app.frameTimes.length;
  if (average > 0.027 && app.quality > 0) {
    app.quality -= 1;
    app.renderer.setQuality(app.quality);
    app.qualityCooldown = 6;
    app.frameTimes = [];
  } else if (average < 0.0155 && app.quality < app.qualityBase) {
    app.quality += 1;
    app.renderer.setQuality(app.quality);
    app.qualityCooldown = 10;
    app.frameTimes = [];
  }
}

// ---------------------------------------------------------------------------
// HUD
// ---------------------------------------------------------------------------

function updateHud(force = false) {
  if (!app.world) return;
  const world = app.world;
  const refs = app.refs;
  const species = world.species.filter((entry) => entry.liveCount > 0).length;
  const sample = world.lastSample;
  const food = sample ? sample.food : world.food;
  const foodText = `${Math.round(clamp(food || 0, 0, 1) * 100)}%`;
  refs.stats.life.textContent = String(world.organisms.length);
  refs.stats.gen.textContent = String(world.maxGeneration);
  refs.stats.food.textContent = foodText;
  refs.stats.temp.textContent = tempText(world.climate);
  refs.stats.time.textContent = formatElapsed(world.time);
  refs.stats.life.parentElement.title = t('populationShort');
  refs.stats.gen.parentElement.title = t('gen');
  refs.stats.food.parentElement.title = t('food');
  refs.stats.temp.parentElement.title = t('temperature');
  const paused = !app.running;
  if (refs.pauseButton.dataset.paused !== String(paused)) {
    refs.pauseButton.dataset.paused = String(paused);
    refs.pauseButton.replaceChildren(icon(paused ? 'play' : 'pause', 18));
    refs.pauseButton.setAttribute('aria-label', paused ? t('resume') : t('pause'));
  }
  const speedLabel = `${app.speed}×`;
  if (refs.speedButton) {
    const value = refs.speedButton.querySelector('.pe-speed-value');
    if (value) value.textContent = speedLabel;
  }
  if (refs.dockSpeed) refs.dockSpeed.textContent = speedLabel;
  if (refs.dockPlay) refs.dockPlay.hidden = !paused;
  refs.worldName.textContent = world.name;
  updateEventRow(world);
  updateToolHud();
  if (app.following && app.selectedId >= 0) {
    const org = world.byId.get(app.selectedId);
    refs.followChip.hidden = !org;
    if (org) refs.followChip.lastElementChild.textContent = org.tag;
  } else {
    refs.followChip.hidden = true;
  }
  if (app.saving) setSaveBadge('saving');
  else if (app.lastSaveAt && nowMs() - app.lastSaveAt < AUTOSAVE_MS + 3000) setSaveBadge('saved');
  else setSaveBadge('dirty');
  if (force) rendererFrameOnce();
}

function updateEventRow(world) {
  const row = app.refs.eventsRow;
  const active = activeEvents(world);
  if (!active.length) {
    row.hidden = true;
    row.replaceChildren();
    return;
  }
  row.hidden = false;
  const signature = active.map((event) => event.type).join('|');
  if (row.dataset.signature === signature) return;
  row.dataset.signature = signature;
  render(
    row,
    active.map((event) => {
      const meta = EVENT_META[event.type];
      return h(
        'button',
        { type: 'button', class: 'pe-event-chip', onclick: openTools, 'aria-label': t(meta?.labelKey || 'events') },
        icon(meta?.icon || 'pulse', 13),
        h('span', null, t(meta?.labelKey || 'events')),
        h('i', null, `${Math.max(0, Math.ceil(event.endsAt - world.time))}s`),
      );
    }),
  );
}

function updateToolHud() {
  const hud = app.refs.toolHud;
  if (!app.tool) {
    hud.hidden = true;
    return;
  }
  hud.hidden = false;
  const meta = TOOL_META[app.tool];
  let title = meta ? t(meta.labelKey) : t('tools');
  if (app.tool === 'spawn' && app.spawnSpeciesId) {
    const species = speciesById(app.world, app.spawnSpeciesId);
    if (species) title = `${t('toolSpawn')} · ${species.name}`;
  }
  app.refs.toolTitle.textContent = title;
  app.refs.shell.classList.toggle('has-tool', Boolean(app.tool));
  app.refs.toolHud.querySelector('.pe-tool-icon').replaceChildren(icon(meta?.icon || 'tools', 18));
  if (app.refs.brushDots.dataset.forTool !== app.tool) {
    app.refs.brushDots.dataset.forTool = app.tool;
    buildBrushDots();
  }
}

function updateChallengeChip() {
  const world = app.world;
  const chip = app.refs.challengeChip;
  if (app.refs.inspector && !app.refs.inspector.hidden) {
    chip.hidden = true;
    return;
  }
  if (!world || !world.challenge) {
    chip.hidden = true;
    return;
  }
  if (nowMs() - app.lastChallengeAt > 350) {
    app.lastChallengeAt = nowMs();
    const result = updateChallenge(world);
    if (result && result.complete && app.challengeShownFor !== world.challenge.id) {
      app.challengeShownFor = world.challenge.id;
      recordChallengeComplete(result);
      setTimeout(() => showChallengeComplete(result), 300);
    }
  }
  const challenge = challengeFor(world.challenge.id);
  if (!challenge) {
    chip.hidden = true;
    return;
  }
  chip.hidden = false;
  const progress = Math.round((world.challenge.progress || 0) * 100);
  chip.replaceChildren(
    icon('target', 15),
    h('span', { class: 'pe-challenge-name' }, t(challenge.nameKey)),
    h('span', { class: 'pe-challenge-progress' }, `${progress}%`),
  );
  chip.setAttribute('aria-label', `${t('challengeActive')}: ${t(challenge.nameKey)} · ${t(challenge.objectiveKey)}`);
}

function togglePause() {
  app.running = !app.running;
  app.accumulator = 0;
  app.lastPausedRender = 0;
  updateHud(true);
  if (!app.running) queueSave({ thumbnail: true });
  rendererFrameOnce();
}

function setSpeed(speed) {
  app.speed = [1, 2, 5, 10].includes(speed) ? speed : 1;
  app.settings.speed = app.speed;
  saveSettings();
  updateHud(true);
}

function recordChallengeComplete(result) {
  const record = app.challengeRecords[result.id] || {};
  app.challengeRecords[result.id] = {
    ...record,
    completedAt: nowMs(),
    bestProgress: 100,
    completed: true,
  };
  if (app.store) app.store.set('challengeRecords', app.challengeRecords).catch(() => {});
  if (app.world) queueSave({ thumbnail: true });
}

function showChallengeComplete(result) {
  const challenge = challengeFor(result.id);
  if (!challenge) return;
  const resumeAfterClose = app.running;
  if (app.running) {
    app.running = false;
    updateHud(true);
  }
  const body = h(
    'div',
    { class: 'pe-confirm' },
    h('div', { class: 'pe-challenge-emblem' }, icon('sparkle', 30)),
    h('p', { class: 'pe-body' }, t('challengeCompleteBody')),
    h('p', { class: 'pe-note' }, t(challenge.objectiveKey)),
    h(
      'div',
      { class: 'pe-actions-column' },
      h(
        'button',
        {
          type: 'button',
          class: 'pe-button primary',
          onclick: () => {
            closeSheet();
            app.running = true;
            updateHud(true);
          },
        },
        t('keepPlaying'),
      ),
      h(
        'button',
        {
          type: 'button',
          class: 'pe-button',
          onclick: () => {
            closeSheet();
            openChallenges();
          },
        },
        t('viewChallenges'),
      ),
    ),
  );
  openSheet({
    title: t('challengeCompleteTitle'),
    subtitle: t(challenge.nameKey),
    body,
    onClose: () => {
      if (resumeAfterClose && !app.running) {
        app.running = true;
        updateHud(true);
      }
    },
  });
}

// ---------------------------------------------------------------------------
// Inspector
// ---------------------------------------------------------------------------

function selectOrganism(org) {
  if (!org) {
    clearSelection();
    return;
  }
  app.selectedId = org.id;
  app.renderer.setSelected(org.id);
  app.refs.inspector.hidden = false;
  renderInspector(true);
}

function clearSelection() {
  app.selectedId = -1;
  app.lastInspectorId = -1;
  app.following = false;
  app.renderer.setSelected(-1);
  app.refs.inspector.hidden = true;
  app.refs.followChip.hidden = true;
}

function closeInspector() {
  clearSelection();
}

function updateInspector() {
  if (app.selectedId < 0 || app.refs.inspector.hidden) return;
  if (nowMs() - app.lastInspectorAt < 240) return;
  app.lastInspectorAt = nowMs();
  renderInspector(false);
}

function renderInspector(force) {
  const world = app.world;
  if (!world || app.selectedId < 0) return;
  const lineage = lineageFor(world, app.selectedId);
  if (!lineage) {
    clearSelection();
    return;
  }
  const record = lineage.record;
  const living = lineage.living;
  const species = speciesById(world, record.speciesId);
  const color = speciesColor(species);
  const parentNames = [lineage.parentA, lineage.parentB].filter(Boolean).map((parent) => parent.tag || `#${parent.id}`);
  const childrenCount = lineage.children.length;
  const descendants = lineage.descendants;
  const behavior = living ? behaviorLabel(record) : '';
  const age = Number(record.age) || 0;
  const lifespan = living ? record.lifespan : record.lifespan || (record.maxEnergy ? 0 : 0);
  const energy = Number(record.energy) || 0;
  const maxEnergy = record.maxEnergy || 1;
  const health = Number(record.health) || 0;
  const maxHealth = record.maxHealth || 1;
  const hunger = clamp(1 - energy / Math.max(1, maxEnergy), 0, 1);
  const mutationList = (record.mutations || []).slice(-4);

  const card = h(
    'div',
    { class: 'pe-inspector-inner' },
    h(
      'div',
      { class: 'pe-inspector-head' },
      h('span', { class: 'pe-species-dot', style: `background:${color}` }),
      h(
        'div',
        { class: 'pe-inspector-title' },
        h('span', { class: 'pe-inspector-name' }, record.tag || `#${record.id}`),
        h('span', { class: 'pe-inspector-species' }, species ? species.name : t('species')),
      ),
      h(
        'button',
        { type: 'button', class: 'pe-icon-button', 'aria-label': t('close'), onclick: clearSelection },
        icon('close', 17),
      ),
    ),
    h(
      'div',
      { class: 'pe-inspector-status' },
      living
        ? h('span', { class: 'pe-status-chip' }, h('i', { class: 'pe-pulse-dot' }), behavior)
        : h('span', { class: 'pe-status-chip is-dead' }, t('died')),
      h('span', { class: 'pe-meta' }, `${t('generation')} ${record.generation}`),
      living ? h('span', { class: 'pe-meta' }, dietLabel(record)) : h('span', { class: 'pe-meta' }, t('cause') + ` ${deathLabel(record.deathCause)}`),
    ),
    living
      ? h(
          'div',
          { class: 'pe-inspector-actions' },
          h(
            'button',
            {
              type: 'button',
              class: `pe-mini-button ${app.following ? 'active' : ''}`,
              onclick: () => toggleFollow(),
            },
            icon('target', 14),
            app.following ? t('stopFollowing') : t('follow'),
          ),
          h('span', { class: 'pe-meta' }, `${t('age')} ${formatShort(age)}${lifespan ? ` / ${formatShort(lifespan)}` : ''}`),
        )
      : h(
          'div',
          { class: 'pe-inspector-actions' },
          h('span', { class: 'pe-meta' }, t('diedAt', { time: formatElapsed(record.deathAt) })),
          h('span', { class: 'pe-meta' }, `${t('age')} ${formatShort(age)}`),
        ),
    h(
      'div',
      { class: 'pe-bars' },
      barRow(t('health'), health, maxHealth, 'health', true),
      barRow(t('energy'), energy, maxEnergy, 'energy', true),
      barRow(t('hunger'), hunger, 1, 'hunger', true, true),
    ),
    h(
      'div',
      { class: 'pe-inspector-grid' },
      statCell(t('generation'), String(record.generation)),
      statCell(t('offspringCount'), String(record.offspring || 0)),
      statCell(t('parentA'), parentNames[0] || t('noParent')),
      statCell(t('parentB'), parentNames[1] || '—'),
      statCell(t('descendants'), `${descendants.length + childrenCount}`),
      statCell(t('age'), formatShort(age)),
    ),
    h(
      'div',
      { class: 'pe-inspector-section' },
      h('h4', null, t('genes')),
      h(
        'div',
        { class: 'pe-genome-grid' },
        GENES.map((gene) =>
          h(
            'div',
            { class: 'pe-gene' },
            h('span', { class: 'pe-gene-label' }, inspectorGeneLabel(gene.key)),
            h('span', { class: 'pe-gene-bar' }, h('i', { style: `width:${genePercent(gene.key, record.genome[gene.key])}%;background:${color}` })),
            h('span', { class: 'pe-gene-value' }, Number(record.genome[gene.key]).toFixed(2)),
          ),
        ),
      ),
    ),
    mutationList.length
      ? h(
          'div',
          { class: 'pe-inspector-section' },
          h('h4', null, t('mutationHistory')),
          h(
            'div',
            { class: 'pe-mutation-list' },
            mutationList.map((mutation) =>
              h(
                'span',
                { class: 'pe-mutation' },
                `${geneLabel(mutation.gene)} ${mutation.delta > 0 ? '+' : ''}${Number(mutation.delta).toFixed(2)}`,
              ),
            ),
          ),
        )
      : h('p', { class: 'pe-note' }, t('noMutations')),
    h(
      'div',
      { class: 'pe-inspector-footer' },
      descendants.length
        ? h(
            'button',
            {
              type: 'button',
              class: 'pe-button small',
              onclick: () => {
                const next = descendants[0];
                if (next) {
                  app.following = false;
                  selectOrganism(next);
                }
              },
            },
            t('inspectDescendant'),
          )
        : h('span', { class: 'pe-meta' }, t('noDescendants')),
      h('span', { class: 'pe-meta' }, living ? `${t('descendantsCount', { n: descendants.length + childrenCount })}` : t('followLost')),
    ),
    h('p', { class: 'pe-inspector-hint' }, t('inspectorHint')),
  );
  const previousScroll = app.lastInspectorId === record.id ? app.refs.inspector.scrollTop : 0;
  app.lastInspectorId = record.id;
  app.refs.inspector.replaceChildren(card);
  app.refs.inspector.scrollTop = previousScroll;
}

function barRow(label, value, max, kind, living, reverse = false) {
  const ratio = clamp(value / Math.max(0.0001, max), 0, 1);
  return h(
    'div',
    { class: `pe-bar-row pe-bar-${kind}` },
    h('span', { class: 'pe-bar-label' }, label),
    h('span', { class: 'pe-bar' }, h('i', { style: `width:${ratio * 100}%` })),
    h('span', { class: 'pe-bar-value' }, living ? (kind === 'hunger' ? `${Math.round(ratio * 100)}%` : `${Math.round(value)}`) : '—'),
  );
}

function statCell(label, value) {
  return h('div', { class: 'pe-stat-cell' }, h('span', null, label), h('strong', null, value));
}

function toggleFollow() {
  const org = app.world.byId.get(app.selectedId);
  if (!org) {
    showToast(t('followLost'));
    return;
  }
  app.following = !app.following;
  if (app.following) app.renderer.centerOn(org.x, org.y);
  renderInspector(true);
  updateHud();
}

function stopFollowing(silent = false) {
  if (!app.following) return;
  app.following = false;
  app.refs.followChip.hidden = true;
  if (!silent) renderInspector(true);
}

// ---------------------------------------------------------------------------
// Pointer input
// ---------------------------------------------------------------------------

function bindCanvas() {
  const canvas = app.refs.canvas;
  canvas.addEventListener('pointerdown', onPointerDown, { passive: false });
  canvas.addEventListener('pointermove', onPointerMove, { passive: false });
  canvas.addEventListener('pointerup', onPointerUp, { passive: false });
  canvas.addEventListener('pointercancel', onPointerCancel, { passive: false });
  canvas.addEventListener('pointerleave', () => {
    if (!app.pointers.size) app.refs.brushCursor.hidden = true;
  });
  canvas.addEventListener(
    'wheel',
    (event) => {
      event.preventDefault();
      const point = localPoint(event);
      app.renderer.zoomAt(point.x, point.y, Math.exp(-event.deltaY * 0.0015));
      app.following = false;
      hideBrushCursor();
    },
    { passive: false },
  );
  canvas.addEventListener('contextmenu', (event) => event.preventDefault());
  canvas.style.touchAction = 'none';
}

function localPoint(event) {
  const rect = app.refs.canvas.getBoundingClientRect();
  return { x: event.clientX - rect.left, y: event.clientY - rect.top };
}

function onPointerDown(event) {
  event.preventDefault();
  const point = localPoint(event);
  app.refs.canvas.setPointerCapture?.(event.pointerId);
  app.pointers.set(event.pointerId, point);
  if (app.pointers.size === 2) {
    beginGesture();
    return;
  }
  if (app.pointers.size > 2) return;
  if (app.tool) {
    app.pointerMode = 'paint';
    app.lastPaint = null;
    showBrushCursor(point);
    stampAt(point);
  } else {
    app.pointerMode = 'pan';
    app.panLast = point;
    app.panMoved = false;
    app.following = false;
    app.renderer.setSelected(app.selectedId);
  }
}

function onPointerMove(event) {
  const point = localPoint(event);
  if (app.pointers.has(event.pointerId)) app.pointers.set(event.pointerId, point);
  else if (app.tool && event.pointerType === 'mouse') showBrushCursor(point);

  if (app.gesture && app.pointers.size >= 2) {
    const [a, b] = [...app.pointers.values()];
    const distance = Math.hypot(a.x - b.x, a.y - b.y);
    const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    if (app.gesture.distance > 0) {
      const factor = distance / app.gesture.distance;
      app.renderer.zoomAt(mid.x, mid.y, clamp(factor, 0.7, 1.4));
      app.renderer.panBy(mid.x - app.gesture.mid.x, mid.y - app.gesture.mid.y);
      app.following = false;
    }
    app.gesture = { distance, mid };
    return;
  }
  if (app.pointerMode === 'paint' && app.tool) {
    showBrushCursor(point);
    const now = performance.now();
    if (!app.lastPaint || now - app.lastPaint > 45) {
      stampAt(point);
      app.lastPaint = now;
    }
    return;
  }
  if (app.pointerMode === 'pan' && app.panLast) {
    const dx = point.x - app.panLast.x;
    const dy = point.y - app.panLast.y;
    if (Math.abs(dx) + Math.abs(dy) > 2) app.panMoved = true;
    app.renderer.panBy(dx, dy);
    app.panLast = point;
  }
}

function onPointerUp(event) {
  const point = localPoint(event);
  app.pointers.delete(event.pointerId);
  app.refs.canvas.releasePointerCapture?.(event.pointerId);
  if (app.gesture) {
    if (app.pointers.size < 2) app.gesture = null;
    app.pointerMode = null;
    app.lastPaint = null;
    return;
  }
  if (app.pointerMode === 'paint') {
    stampAt(point);
    app.pointerMode = null;
    app.lastPaint = null;
    return;
  }
  if (app.pointerMode === 'pan') {
    if (!app.panMoved) handleTap(point);
    app.pointerMode = null;
    app.panLast = null;
    return;
  }
  app.pointerMode = null;
}

function onPointerCancel(event) {
  app.pointers.delete(event.pointerId);
  app.pointerMode = null;
  app.gesture = null;
  app.panLast = null;
  app.lastPaint = null;
  hideBrushCursor();
}

function beginGesture() {
  const [a, b] = [...app.pointers.values()];
  app.pointerMode = 'gesture';
  app.panLast = null;
  app.lastPaint = null;
  app.gesture = {
    distance: Math.hypot(a.x - b.x, a.y - b.y),
    mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
  };
  hideBrushCursor();
}

function handleTap(point) {
  if (!app.world) return;
  const worldPoint = app.renderer.screenToWorld(point.x, point.y);
  const scale = app.renderer.worldToScreen(worldPoint.x, worldPoint.y).scale;
  const org = closestOrganism(app.world, worldPoint.x, worldPoint.y, Math.max(2, 9 / Math.max(1, scale)));
  if (org) {
    app.following = false;
    selectOrganism(org);
  } else {
    clearSelection();
  }
}

function showBrushCursor(point) {
  if (!app.tool) return;
  const cursor = app.refs.brushCursor;
  const size = brush().radius * 2;
  const scale = app.renderer.worldToScreen(0, 0).scale;
  const pixels = size * scale;
  cursor.hidden = false;
  cursor.style.width = `${Math.max(10, pixels)}px`;
  cursor.style.height = `${Math.max(10, pixels)}px`;
  cursor.style.transform = `translate(${point.x - pixels / 2}px, ${point.y - pixels / 2}px)`;
}

function updateBrushCursorPosition() {
  // A new brush size is enough; the next pointer move repositions the ring.
  app.refs.brushCursor.hidden = true;
}

function hideBrushCursor() {
  app.refs.brushCursor.hidden = true;
}

function stampAt(point) {
  if (!app.world || !app.tool) return;
  const worldPoint = app.renderer.screenToWorld(point.x, point.y);
  if (worldPoint.x < 0 || worldPoint.y < 0 || worldPoint.x > app.world.width || worldPoint.y > app.world.height) return;
  const meta = TOOL_META[app.tool];
  if (!meta) return;
  if (app.tool === 'spawn') {
    if (!app.spawnSpeciesId) {
      showToast(t('noSpecies'));
      return;
    }
    const now = performance.now();
    if (app.lastPaint && now - app.lastPaint < 160) return;
    const added = spawnSpeciesAt(app.world, app.spawnSpeciesId, worldPoint.x, worldPoint.y, 1);
    if (added) {
      app.dirty = true;
      updateHud(true);
    } else if (app.world.organisms.length >= app.world.populationLimit) {
      showToast(t('populationFull'));
    }
    return;
  }
  if (app.tool === 'remove') {
    const removed = removeOrganismsInRadius(app.world, worldPoint.x, worldPoint.y, brush().radius);
    if (removed) {
      app.dirty = true;
      updateHud(true);
      queueSave({ thumbnail: false });
    }
    return;
  }
  const changed = paintWorld(app.world, meta.sim, worldPoint.x, worldPoint.y, brush().radius, { resample: true });
  if (changed) {
    app.dirty = true;
    app.renderer.render(app.world, { alpha: 1, selectedId: app.selectedId });
    updateHud();
    if (!app.lastPaint || performance.now() - app.lastPaint > 500) queueSave({ thumbnail: false });
  }
}

function clearTool() {
  app.tool = null;
  app.spawnSpeciesId = null;
  hideBrushCursor();
  updateToolHud();
}

function selectTool(tool, speciesId = null) {
  if (!app.world) return;
  if (tool === 'spawn') {
    if (!speciesId && !app.spawnSpeciesId) {
      const first = app.world.species.find((species) => species.liveCount > 0);
      if (!first) {
        showToast(t('noSpecies'));
        return;
      }
      speciesId = first.id;
    }
    app.spawnSpeciesId = speciesId;
  }
  app.tool = tool;
  app.pointerMode = null;
  clearSelection();
  closeSheet();
  updateToolHud();
  showToast(t('toolsHint'), 2600);
}

// ---------------------------------------------------------------------------
// Sheets
// ---------------------------------------------------------------------------

function openSheet({ title, subtitle, body, full = false, onClose = null, className = '' }) {
  closeSheet(true);
  const dialog = h('dialog', { class: `pe-sheet ${full ? 'is-full' : ''} ${className}`.trim(), 'aria-label': title, tabindex: '-1' });
  const closeButton = h('button', { type: 'button', class: 'pe-sheet-close', 'aria-label': t('close') }, icon('close', 18));
  const head = h(
    'div',
    { class: 'pe-sheet-head' },
    h('span', { class: 'pe-sheet-grab' }),
    h('div', { class: 'pe-sheet-heading' }, h('h2', null, title), subtitle ? h('p', null, subtitle) : null),
    closeButton,
  );
  const bodyWrap = h('div', { class: 'pe-sheet-body' }, body);
  dialog.append(head, bodyWrap);
  app.refs.sheetRoot.append(dialog);
  const close = (instant = false) => {
    if (!dialog.isConnected) return;
    if (onClose) onClose();
    if (instant) {
      dialog.remove();
    } else {
      dialog.classList.add('is-closing');
      setTimeout(() => dialog.remove(), 180);
    }
    if (app.sheet && app.sheet.dialog === dialog) app.sheet = null;
  };
  closeButton.addEventListener('click', () => close());
  dialog.addEventListener('cancel', (event) => {
    event.preventDefault();
    close();
  });
  dialog.addEventListener('click', (event) => {
    if (event.target === dialog) close();
  });
  document.body.classList.add('pe-sheet-open');
  dialog.showModal();
  dialog.focus();
  requestAnimationFrame(() => dialog.classList.add('is-open'));
  app.sheet = { dialog, body: bodyWrap, close, onClose };
  return app.sheet;
}

function closeSheet(instant = false) {
  const sheet = app.sheet;
  if (!sheet) return;
  app.analyticsTimer && clearInterval(app.analyticsTimer);
  app.analyticsTimer = 0;
  app.sheet = null;
  document.body.classList.remove('pe-sheet-open');
  if (sheet.onClose) sheet.onClose();
  if (instant) sheet.dialog.remove();
  else {
    sheet.dialog.classList.add('is-closing');
    setTimeout(() => sheet.dialog.remove(), 180);
  }
}

function confirmSheet({ title, body, confirmLabel, onConfirm, danger = false }) {
  let close;
  const content = h(
    'div',
    { class: 'pe-confirm' },
    h('p', { class: 'pe-body' }, body),
    h(
      'div',
      { class: 'pe-actions' },
      h('button', { type: 'button', class: 'pe-button', onclick: () => close() }, t('cancel')),
      h(
        'button',
        {
          type: 'button',
          class: `pe-button ${danger ? 'danger' : 'primary'}`,
          onclick: () => {
            close();
            onConfirm();
          },
        },
        confirmLabel,
      ),
    ),
  );
  const sheet = openSheet({ title, body: content });
  close = sheet.close;
}

// ---------------------------------------------------------------------------
// Speed sheet
// ---------------------------------------------------------------------------

function openSpeedSheet() {
  const content = h('div', { class: 'pe-stack' });
  const draw = () => {
    render(
      content,
      h(
        'div',
        { class: 'pe-speed-grid' },
        [1, 2, 5, 10].map((speed) =>
          h(
            'button',
            {
              type: 'button',
              class: `pe-speed-option ${app.speed === speed ? 'active' : ''}`,
              onclick: () => {
                setSpeed(speed);
                draw();
              },
            },
            h('strong', null, `${speed}×`),
            h('span', null, speed === 1 ? t('running') : `${speed}×`),
          ),
        ),
      ),
      h(
        'div',
        { class: 'pe-actions two' },
        h(
          'button',
          {
            type: 'button',
            class: `pe-button ${app.running ? '' : 'primary'}`,
            onclick: () => {
              togglePause();
              draw();
            },
          },
          icon(app.running ? 'pause' : 'play', 16),
          app.running ? t('pauseTime') : t('resumeTime'),
        ),
        h(
          'button',
          {
            type: 'button',
            class: 'pe-button',
            onclick: () => {
              closeSheet();
              fastForwardGeneration();
            },
          },
          icon('speed', 16),
          t('nextGeneration'),
        ),
      ),
      h(
        'button',
        {
          type: 'button',
          class: 'pe-button wide',
          onclick: () => {
            app.renderer.resetCamera(app.world);
          },
        },
        icon('reset', 16),
        t('resetCamera'),
      ),
      h('p', { class: 'pe-note' }, t('speedSheetHint')),
    );
  };
  draw();
  openSheet({ title: t('speedSheetTitle'), body: content });
}

async function fastForwardGeneration() {
  if (!app.world) return;
  const wasRunning = app.running;
  app.running = false;
  const target = app.world.maxGeneration + 1;
  let ticks = 0;
  app.refs.busy.hidden = false;
  app.refs.busyText.textContent = t('nextGenerationBusy');
  const max = 6000;
  while (ticks < max && app.world.maxGeneration < target) {
    const budget = performance.now() + 14;
    while (ticks < max && app.world.maxGeneration < target && performance.now() < budget) {
      stepWorld(app.world);
      ticks += 1;
    }
    app.renderer.render(app.world, { alpha: 1, selectedId: app.selectedId });
    updateHud();
    await new Promise((resolve) => requestAnimationFrame(resolve));
  }
  app.refs.busy.hidden = true;
  app.running = wasRunning;
  app.dirty = true;
  updateHud(true);
  queueSave({ thumbnail: true });
  if (app.world.maxGeneration >= target) showToast(t('nextGenerationDone'));
  else showToast(t('nextGenerationNone'));
}

// ---------------------------------------------------------------------------
// Menu
// ---------------------------------------------------------------------------

function openMenu() {
  const items = [
    { icon: 'globe', label: t('worlds'), onClick: () => openWorlds() },
    { icon: 'target', label: t('challenges'), onClick: () => openChallenges() },
    { icon: 'chart', label: t('analytics'), onClick: () => openAnalytics() },
    { icon: 'dna', label: t('speciesCreator'), onClick: () => openSpeciesCreator() },
    { icon: 'camera', label: t('shareWorld'), onClick: () => openCapture() },
    { icon: 'download', label: t('exportJson'), onClick: () => openData() },
    { icon: 'settings', label: t('settings'), onClick: () => openSettings() },
    { icon: 'book', label: t('tips'), onClick: () => openTips() },
    { icon: 'info', label: t('about'), onClick: () => openAbout() },
  ];
  const body = h(
    'div',
    { class: 'pe-menu' },
    h(
      'div',
      { class: 'pe-menu-head' },
      h('span', { class: 'pe-species-dot', style: `background:${app.world ? speciesColor(livingSpecies()[0]) : '#8df7c0'}` }),
      h('div', null, h('strong', null, app.world ? app.world.name : t('noWorld')), h('p', null, app.world ? t('worldSummary', { population: app.world.organisms.length, generation: app.world.maxGeneration }) : '')),
    ),
    ...items.map((item) =>
      h(
        'button',
        {
          type: 'button',
          class: 'pe-menu-row',
          onclick: () => {
            closeSheet();
            item.onClick();
          },
        },
        h('span', { class: 'pe-menu-icon' }, icon(item.icon, 19)),
        h('span', { class: 'pe-menu-label' }, item.label),
        icon('chevronRight', 15),
      ),
    ),
    h('p', { class: 'pe-note pe-menu-note' }, t('localOnly')),
  );
  openSheet({ title: t('menu'), body });
}

// ---------------------------------------------------------------------------
// Worlds
// ---------------------------------------------------------------------------

function worldThumb(record) {
  if (record && record.thumbnail) {
    return h('img', { class: 'pe-world-thumb', src: record.thumbnail, alt: '' });
  }
  return h('div', { class: 'pe-world-thumb pe-world-thumb-fallback', 'aria-hidden': 'true' }, icon('globe', 19));
}

function openWorlds() {
  const body = h('div', { class: 'pe-stack' });
  const draw = () => {
    const current = currentRecord();
    const others = app.worlds.filter((record) => record.id !== app.worldId);
    render(
      body,
      current
        ? h(
            'div',
            { class: 'pe-current-world' },
            worldThumb(current),
            h(
              'div',
              { class: 'pe-world-current-copy' },
              h('span', { class: 'pe-eyebrow' }, t('currentWorld')),
              h('strong', null, current.name),
              h('span', { class: 'pe-note' }, `${t('seed')} ${current.seed || '—'} · ${t('worldSummary', { population: app.world?.organisms.length || 0, generation: app.world?.maxGeneration || 0 })}`),
            ),
            h(
              'button',
              { type: 'button', class: 'pe-icon-button', 'aria-label': t('rename'), onclick: () => openRenameWorld() },
              icon('edit', 16) || icon('settings', 16),
            ),
          )
        : null,
      h(
        'div',
        { class: 'pe-actions' },
        h('button', { type: 'button', class: 'pe-button primary', onclick: () => openNewWorld() }, icon('plus', 17), t('newWorld')),
        h('button', { type: 'button', class: 'pe-button', onclick: () => saveCurrentWorld().then(() => showToast(t('worldSaved'))) }, icon('download', 16), t('saveNow')),
      ),
      h('h3', { class: 'pe-section-title' }, t('worlds')),
      others.length
        ? h(
            'div',
            { class: 'pe-world-list' },
            ...others.map((record) =>
              h(
                'div',
                { class: 'pe-world-card' },
                worldThumb(record),
                h(
                  'button',
                  { type: 'button', class: 'pe-world-open', onclick: () => openWorld(record.id) },
                  h('strong', null, record.name),
                  h('span', null, `${t('seed')} ${record.seed || '—'}`),
                  h('span', null, t('worldSummary', { population: record.population || 0, generation: record.generation || 0 })),
                  h('span', { class: 'pe-world-updated' }, t('worldUpdated', { time: formatWhen(record.updatedAt) })),
                ),
                h(
                  'button',
                  {
                    type: 'button',
                    class: 'pe-icon-button danger',
                    'aria-label': t('deleteWorld'),
                    onclick: () =>
                      confirmSheet({
                        title: t('deleteWorld'),
                        body: t('deleteWorldBody', { name: record.name }),
                        confirmLabel: t('confirmDelete'),
                        danger: true,
                        onConfirm: async () => {
                          await deleteWorld(record.id);
                          closeSheet();
                          if (app.worlds.length) openWorlds();
                        },
                      }),
                  },
                  icon('trash', 16),
                ),
              ),
            ),
          )
        : h('p', { class: 'pe-empty' }, t('noWorlds')),
      h('p', { class: 'pe-note' }, t('worldsHint')),
    );
  };
  draw();
  openSheet({ title: t('worlds'), body });
  app.sheet.refresh = draw;
}

function openNewWorld() {
  const state = {
    name: t('defaultWorldName'),
    seed: randomSeed(),
    topology: 'balanced',
    genesis: false,
  };
  const body = h('div', { class: 'pe-stack' });
  const draw = () => {
    render(
      body,
      h('label', { class: 'pe-field' }, h('span', null, t('worldNameLabel')), h('input', { type: 'text', class: 'pe-input', value: state.name, maxlength: 48, oninput: (event) => { state.name = event.target.value; } })),
      h('label', { class: 'pe-field' }, h('span', null, t('onboardingSeed')), h('input', { type: 'text', class: 'pe-input', value: state.seed, maxlength: 40, oninput: (event) => { state.seed = event.target.value; } })),
      h('h3', { class: 'pe-section-title' }, t('terrain')),
      h(
        'div',
        { class: 'pe-choice-row wrap' },
        TOPOLOGIES.map((topology) =>
          h(
            'button',
            {
              type: 'button',
              class: `pe-choice ${state.topology === topology ? 'active' : ''}`,
              onclick: () => {
                state.topology = topology;
                if (topology === 'desert') state.name = t('defaultWorldNameDesert');
                else if (topology === 'islands') state.name = t('defaultWorldNameIslands');
                else if (topology === 'tundra') state.name = t('defaultWorldNameTundra');
                else if (topology === 'flooded') state.name = t('defaultWorldNameFlooded');
                else state.name = t('defaultWorldName');
                draw();
              },
            },
            topologyLabel(topology),
          ),
        ),
      ),
      h(
        'button',
        {
          type: 'button',
          class: `pe-toggle ${state.genesis ? 'active' : ''}`,
          onclick: () => {
            state.genesis = !state.genesis;
            state.name = state.genesis ? t('defaultWorldNameGenesis') : state.topology === 'islands' ? t('defaultWorldNameIslands') : state.topology === 'desert' ? t('defaultWorldNameDesert') : state.topology === 'tundra' ? t('defaultWorldNameTundra') : state.topology === 'flooded' ? t('defaultWorldNameFlooded') : t('defaultWorldName');
            draw();
          },
        },
        h('span', { class: 'pe-toggle-dot' }),
        h('span', null, h('strong', null, t('onboardingGenesis')), h('small', null, t('onboardingGenesisSub'))),
      ),
      h('p', { class: 'pe-note' }, t('createNewHint')),
      h(
        'button',
        {
          type: 'button',
          class: 'pe-button primary wide',
          onclick: () => {
            const kind = state.genesis ? 'genesis' : state.topology === 'desert' ? 'desert' : 'balanced';
            const setup = defaultSetup(kind, state.seed, state.genesis ? 'balanced' : state.topology);
            setup.name = state.name.trim() || topologyLabel(setup.topology);
            setup.starters = starterDefinitions(kind);
            closeSheet();
            createNewWorld(setup);
            showToast(t('newWorldCreated'));
          },
        },
        t('onboardingStart'),
        icon('arrowRight', 17),
      ),
    );
  };
  draw();
  openSheet({ title: t('newWorld'), body });
}

function openRenameWorld() {
  const current = currentRecord();
  if (!current) return;
  let name = app.world.name;
  let close;
  const body = h(
    'div',
    { class: 'pe-stack' },
    h('label', { class: 'pe-field' }, h('span', null, t('worldNameLabel')), h('input', { type: 'text', class: 'pe-input', value: name, maxlength: 48, oninput: (event) => { name = event.target.value; } })),
    h(
      'div',
      { class: 'pe-actions' },
      h('button', { type: 'button', class: 'pe-button', onclick: () => close() }, t('cancel')),
      h(
        'button',
        {
          type: 'button',
          class: 'pe-button primary',
          onclick: () => {
            const next = name.trim();
            if (!next) return;
            app.world.name = next;
            if (current) current.name = next;
            updateWorldChrome();
            close();
            queueSave({ thumbnail: false });
            showToast(t('renameSaved'));
          },
        },
        t('save'),
      ),
    ),
  );
  const sheet = openSheet({ title: t('renameWorld'), body });
  close = sheet.close;
}

// ---------------------------------------------------------------------------
// Tools
// ---------------------------------------------------------------------------

function openTools() {
  const body = h('div', { class: 'pe-stack' });
  const draw = () => {
    const terrain = ['plant', 'water', 'mountain', 'forest', 'desert', 'fertile', 'remove', 'warm', 'cool'];
    const species = livingSpecies();
    const active = activeEvents(app.world);
    render(
      body,
      h('h3', { class: 'pe-section-title' }, t('terrain')),
      h(
        'div',
        { class: 'pe-tool-grid' },
        terrain.map((tool) => {
          const meta = TOOL_META[tool];
          return h(
            'button',
            {
              type: 'button',
              class: `pe-tool-card ${app.tool === tool ? 'active' : ''}`,
              onclick: () => selectTool(tool),
            },
            h('span', { class: 'pe-tool-card-icon' }, icon(meta.icon, 19)),
            h('span', null, t(meta.labelKey)),
          );
        }),
      ),
      h('h3', { class: 'pe-section-title' }, t('brushSize')),
      h(
        'div',
        { class: 'pe-choice-row' },
        BRUSH_SIZES.map((size) =>
          h(
            'button',
            {
              type: 'button',
              class: `pe-choice ${app.brushIndex === size.id ? 'active' : ''}`,
              onclick: () => {
                app.brushIndex = size.id;
                buildBrushDots();
                draw();
              },
            },
            t(size.labelKey),
          ),
        ),
      ),
      h('h3', { class: 'pe-section-title' }, t('spawnExisting')),
      species.length
        ? h(
            'div',
            { class: 'pe-species-list' },
            species.map((entry) =>
              h(
                'button',
                {
                  type: 'button',
                  class: 'pe-species-row',
                  onclick: () => selectTool('spawn', entry.id),
                },
                h('span', { class: 'pe-species-dot', style: `background:${entry.primary}` }),
                h('span', { class: 'pe-species-row-name' }, entry.name),
                h('span', { class: 'pe-meta' }, String(entry.liveCount)),
                icon('chevronRight', 14),
              ),
            ),
          )
        : h('p', { class: 'pe-note' }, t('noSpecies')),
      h('p', { class: 'pe-note' }, t('spawnHint')),
      h('h3', { class: 'pe-section-title' }, t('events')),
      h(
        'div',
        { class: 'pe-event-grid' },
        Object.keys(EVENT_META).map((type) => {
          const meta = EVENT_META[type];
          return h(
            'button',
            {
              type: 'button',
              class: 'pe-event-card',
              onclick: () => {
                triggerWorldEvent(app.world, type, {});
                app.dirty = true;
                const toastKey = meta.toastKey;
                closeSheet();
                showToast(t(toastKey), 2600);
                updateHud(true);
                queueSave({ thumbnail: false });
              },
            },
            h('span', { class: 'pe-event-icon' }, icon(meta.icon, 18)),
            h('strong', null, t(meta.labelKey)),
            h('span', null, t(meta.hintKey)),
          );
        }),
      ),
      h('p', { class: 'pe-note' }, t('eventsHint')),
      active.length
        ? h(
            'div',
            { class: 'pe-active-events' },
            h('h3', { class: 'pe-section-title' }, t('activeEvents')),
            active.map((event) =>
              h(
                'div',
                { class: 'pe-active-event-row' },
                icon(EVENT_META[event.type]?.icon || 'pulse', 15),
                h('span', null, t(EVENT_META[event.type]?.labelKey || 'events')),
                h('span', { class: 'pe-meta' }, `${Math.ceil(event.endsAt - app.world.time)}s`),
                h(
                  'button',
                  {
                    type: 'button',
                    class: 'pe-mini-button',
                    onclick: () => {
                      event.endsAt = app.world.time;
                      recomputeEventModifiers(app.world);
                      app.dirty = true;
                      draw();
                      updateHud(true);
                    },
                  },
                  t('clearEvent'),
                ),
              ),
            ),
          )
        : null,
      h(
        'div',
        { class: 'pe-actions' },
        h('button', { type: 'button', class: 'pe-button', onclick: () => { app.brushIndex = (app.brushIndex + 1) % 3; buildBrushDots(); draw(); } }, t('brushSize')),
        h('button', { type: 'button', class: 'pe-button primary', onclick: closeSheet }, t('done')),
      ),
      h('p', { class: 'pe-note' }, t('toolsHint')),
    );
  };
  draw();
  openSheet({ title: t('tools'), body });
}

// ---------------------------------------------------------------------------
// Species creator
// ---------------------------------------------------------------------------

function creatorStateFromPreset(presetId) {
  const def = presetDefinition(presetId);
  return {
    presetId,
    name: presetLabel(presetId === 'primordial' ? 'primordial' : presetId),
    shape: def.shape,
    primary: def.primary,
    secondary: def.secondary,
    reproduction: def.reproduction,
    mutationRate: def.mutationRate,
    genome: { ...def.genome },
    population: 10,
    paletteIndex: Math.max(0, SPECIES_PALETTE.findIndex((pair) => pair[0].toLowerCase() === def.primary.toLowerCase())),
    diet: def.genome.diet < 0.34 ? 'herbivore' : def.genome.diet < 0.68 ? 'omnivore' : 'carnivore',
  };
}

function openSpeciesCreator(initialPreset = 'generalist') {
  if (!app.world) {
    showToast(t('creatorNeedsWorld'));
    return;
  }
  const state = creatorStateFromPreset(initialPreset);
  const body = h('div', { class: 'pe-creator' });
  let previewCanvas = null;
  let stopped = false;
  let animationFrame = 0;

  const refreshPreview = () => {
    if (!previewCanvas) return;
    drawSpeciesPreview(
      previewCanvas,
      {
        genome: state.genome,
        shape: state.shape,
        primary: state.primary,
        secondary: state.secondary,
        theme: app.theme,
      },
      performance.now() / 1000,
    );
  };

  const startAnimation = () => {
    cancelAnimationFrame(animationFrame);
    if (stopped) return;
    const tick = () => {
      if (stopped) return;
      refreshPreview();
      animationFrame = requestAnimationFrame(tick);
    };
    animationFrame = requestAnimationFrame(tick);
  };

  const build = () => {
    previewCanvas = h('canvas', { class: 'pe-creature-preview', 'aria-label': t('speciesPreviewLabel') });
    const dietControls = [
      ['herbivore', 0.08, 'dietHerbivore'],
      ['omnivore', 0.46, 'dietOmnivore'],
      ['carnivore', 0.9, 'dietCarnivore'],
    ];
    const paletteButtons = SPECIES_PALETTE.map((pair, index) =>
      h(
        'button',
        {
          type: 'button',
          class: `pe-palette ${state.paletteIndex === index ? 'active' : ''}`,
          'aria-label': `${t('colors')} ${index + 1}`,
          onclick: () => {
            state.paletteIndex = index;
            state.primary = pair[0];
            state.secondary = pair[1];
            build();
          },
        },
        h('i', { style: `background:${pair[0]}` }),
        h('i', { style: `background:${pair[1]}` }),
      ),
    );
    const geneRows = GENE_KEYS.map((key) => {
      const gene = GENES.find((entry) => entry.key === key);
      const valueLabel = h('span', { class: 'pe-range-value' }, Number(state.genome[key]).toFixed(2));
      return h(
        'label',
        { class: 'pe-range-row' },
        h('span', { class: 'pe-range-head' }, h('span', null, geneLabel(key)), valueLabel),
        h('input', {
          type: 'range',
          min: gene.min,
          max: gene.max,
          step: gene.step,
          value: state.genome[key],
          'aria-label': geneLabel(key),
          oninput: (event) => {
            state.genome[key] = Number(event.target.value);
            valueLabel.textContent = Number(state.genome[key]).toFixed(2);
            refreshPreview();
          },
        }),
        h('small', { class: 'pe-note' }, geneHint(key)),
      );
    });
    const content = h(
      'div',
      { class: 'pe-creator-body' },
      h(
        'div',
        { class: 'pe-preset-strip' },
        SPECIES_PRESETS.map((preset) =>
          h(
            'button',
            {
              type: 'button',
              class: `pe-preset-chip ${state.presetId === preset.id ? 'active' : ''}`,
              onclick: () => {
                Object.assign(state, creatorStateFromPreset(preset.id));
                build();
              },
            },
            presetLabel(preset.id),
          ),
        ),
        h(
          'button',
          {
            type: 'button',
            class: `pe-preset-chip ${state.presetId === 'custom' ? 'active' : ''}`,
            onclick: () => {
              Object.assign(state, creatorStateFromPreset('generalist'));
              state.presetId = 'custom';
              state.name = t('customSpecies');
              state.paletteIndex = 5;
              state.primary = SPECIES_PALETTE[5][0];
              state.secondary = SPECIES_PALETTE[5][1];
              build();
            },
          },
          t('custom'),
        ),
      ),
      previewCanvas,
      h(
        'label',
        { class: 'pe-field' },
        h('span', null, t('speciesName')),
        h('input', { type: 'text', class: 'pe-input', value: state.name, maxlength: 48, oninput: (event) => { state.name = event.target.value; } }),
      ),
      h('h3', { class: 'pe-section-title' }, t('shape')),
      h(
        'div',
        { class: 'pe-choice-row wrap' },
        BODY_SHAPES.map((shape) =>
          h(
            'button',
            {
              type: 'button',
              class: `pe-choice ${state.shape === shape.id ? 'active' : ''}`,
              onclick: () => {
                state.shape = shape.id;
                build();
              },
            },
            t(shape.labelKey),
          ),
        ),
      ),
      h('h3', { class: 'pe-section-title' }, t('colors')),
      h('div', { class: 'pe-palette-row' }, paletteButtons),
      h('h3', { class: 'pe-section-title' }, t('dietType')),
      h(
        'div',
        { class: 'pe-choice-row' },
        dietControls.map(([id, value, key]) =>
          h(
            'button',
            {
              type: 'button',
              class: `pe-choice ${state.diet === id ? 'active' : ''}`,
              onclick: () => {
                state.diet = id;
                state.genome.diet = value;
                build();
              },
            },
            t(key),
          ),
        ),
      ),
      h('h3', { class: 'pe-section-title' }, t('reproduction')),
      h(
        'div',
        { class: 'pe-choice-row' },
        ['asexual', 'sexual'].map((strategy) =>
          h(
            'button',
            {
              type: 'button',
              class: `pe-choice ${state.reproduction === strategy ? 'active' : ''}`,
              onclick: () => {
                state.reproduction = strategy;
                build();
              },
            },
            strategy === 'asexual' ? t('asexual') : t('sexual'),
          ),
        ),
      ),
      h(
        'label',
        { class: 'pe-range-row' },
        h('span', { class: 'pe-range-head' }, h('span', null, t('initialPopulation')), h('span', { class: 'pe-range-value' }, String(state.population))),
        h('input', {
          type: 'range',
          min: 2,
          max: 30,
          step: 1,
          value: state.population,
          'aria-label': t('initialPopulation'),
          oninput: (event) => {
            state.population = Number(event.target.value);
            const label = event.target.closest('.pe-range-row').querySelector('.pe-range-value');
            if (label) label.textContent = String(state.population);
          },
        }),
      ),
      h(
        'label',
        { class: 'pe-range-row' },
        h('span', { class: 'pe-range-head' }, h('span', null, t('mutationRate')), h('span', { class: 'pe-range-value' }, `${(state.mutationRate * 100).toFixed(1)}%`)),
        h('input', {
          type: 'range',
          min: 0.004,
          max: 0.15,
          step: 0.001,
          value: state.mutationRate,
          'aria-label': t('mutationRate'),
          oninput: (event) => {
            state.mutationRate = Number(event.target.value);
            const label = event.target.closest('.pe-range-row').querySelector('.pe-range-value');
            if (label) label.textContent = `${(state.mutationRate * 100).toFixed(1)}%`;
          },
        }),
        h('small', { class: 'pe-note' }, t('mutationHint', { n: (state.mutationRate * 100).toFixed(1) })),
      ),
      h('h3', { class: 'pe-section-title' }, t('genes')),
      h('p', { class: 'pe-note' }, t('genesHint')),
      h('div', { class: 'pe-gene-list' }, geneRows),
      h('p', { class: 'pe-note' }, t('introduceHint')),
      h(
        'button',
        {
          type: 'button',
          class: 'pe-button primary wide',
          onclick: () => {
            if (app.world.organisms.length >= app.world.populationLimit) {
              showToast(t('populationFull'));
              return;
            }
            const definition = customDefinition({
              name: state.name.trim() || t('customSpecies'),
              shape: state.shape,
              primary: state.primary,
              secondary: state.secondary,
              reproduction: state.reproduction,
              mutationRate: state.mutationRate,
              genome: state.genome,
              paletteIndex: state.paletteIndex,
              origin: 'custom',
            });
            const species = introduceSpecies(app.world, definition, state.population);
            app.selectedSpeciesId = species.id;
            app.dirty = true;
            stopped = true;
            cancelAnimationFrame(animationFrame);
            closeSheet();
            updateHud(true);
            queueSave({ thumbnail: true });
            showToast(t('introduceToast', { name: species.name }));
          },
        },
        icon('dna', 18),
        t('introduce'),
      ),
    );
    render(body, content);
    requestAnimationFrame(() => {
      const strip = body.querySelector('.pe-preset-strip');
      const active = strip && strip.querySelector('.pe-preset-chip.active');
      if (strip && active) {
        const stripBox = strip.getBoundingClientRect();
        const activeBox = active.getBoundingClientRect();
        if (activeBox.right > stripBox.right - 16) strip.scrollLeft += activeBox.right - stripBox.right + 16;
        else if (activeBox.left < stripBox.left + 16) strip.scrollLeft -= stripBox.left - activeBox.left + 16;
      }
      refreshPreview();
    });
  };

  build();
  const sheet = openSheet({
    title: t('speciesCreator'),
    subtitle: t('speciesCreatorHint'),
    body,
    full: true,
    onClose: () => {
      stopped = true;
      cancelAnimationFrame(animationFrame);
    },
  });
  requestAnimationFrame(() => {
    refreshPreview();
    startAnimation();
  });
  return sheet;
}

// ---------------------------------------------------------------------------
// Analytics
// ---------------------------------------------------------------------------

function chartColors() {
  return CHART_COLORS[app.theme] || CHART_COLORS.dark;
}

function prepareCanvas(canvas, cssHeight = 120) {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const cssWidth = Math.max(120, canvas.clientWidth || 280);
  canvas.width = Math.round(cssWidth * dpr);
  canvas.height = Math.round(cssHeight * dpr);
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { ctx, width: cssWidth, height: cssHeight };
}

function drawLineChart(canvas, series, options = {}) {
  const { ctx, width, height } = prepareCanvas(canvas, options.height || 120);
  const colors = chartColors();
  const all = series.flatMap((entry) => entry.points || []);
  if (!all.length) {
    ctx.fillStyle = colors.muted;
    ctx.font = '500 11px -apple-system, BlinkMacSystemFont, system-ui, sans-serif';
    ctx.fillText(t('chartEmpty'), 8, height / 2);
    return;
  }
  const xRange = minMax(all.map((point) => point.x));
  const yRange = options.fixed
    ? { min: options.min, max: options.max }
    : minMax(all.map((point) => point.y));
  const minX = xRange.min;
  const maxX = Math.max(xRange.max, minX + 0.001);
  const minY = options.fixed ? options.min : yRange.min;
  const maxY = options.fixed ? options.max : yRange.max;
  const pad = { left: 8, right: 8, top: 16, bottom: 20 };
  const graphW = width - pad.left - pad.right;
  const graphH = height - pad.top - pad.bottom;
  ctx.clearRect(0, 0, width, height);
  ctx.strokeStyle = colors.line;
  ctx.lineWidth = 1;
  for (let i = 0; i <= 2; i += 1) {
    const y = pad.top + (graphH * i) / 2;
    ctx.beginPath();
    ctx.moveTo(pad.left, y);
    ctx.lineTo(width - pad.right, y);
    ctx.stroke();
  }
  // A single dashed baseline for the founding comparison is chart-specific.
  if (options.baseline != null) {
    const y = pad.top + graphH - ((options.baseline - minY) / Math.max(0.0001, maxY - minY)) * graphH;
    ctx.strokeStyle = colors.line;
    ctx.setLineDash([3, 4]);
    ctx.beginPath();
    ctx.moveTo(pad.left, y);
    ctx.lineTo(width - pad.right, y);
    ctx.stroke();
    ctx.setLineDash([]);
  }
  const xAt = (x) => pad.left + ((x - minX) / (maxX - minX)) * graphW;
  const yAt = (y) => pad.top + graphH - ((clamp(y, minY, maxY) - minY) / Math.max(0.0001, maxY - minY)) * graphH;
  series.forEach((entry, index) => {
    if (!entry.points.length) return;
    const color = entry.color || colors.accent;
    if (entry.fill !== false) {
      const gradient = ctx.createLinearGradient(0, pad.top, 0, pad.top + graphH);
      gradient.addColorStop(0, hexAlpha(color, 0.2));
      gradient.addColorStop(1, hexAlpha(color, 0.01));
      ctx.fillStyle = gradient;
      ctx.beginPath();
      ctx.moveTo(xAt(entry.points[0].x), pad.top + graphH);
      for (const point of entry.points) ctx.lineTo(xAt(point.x), yAt(point.y));
      ctx.lineTo(xAt(entry.points[entry.points.length - 1].x), pad.top + graphH);
      ctx.closePath();
      ctx.fill();
    }
    ctx.strokeStyle = color;
    ctx.lineWidth = index === 0 ? 1.8 : 1.4;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    entry.points.forEach((point, pointIndex) => {
      const x = xAt(point.x);
      const y = yAt(point.y);
      if (pointIndex === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.stroke();
    const last = entry.points[entry.points.length - 1];
    ctx.beginPath();
    ctx.arc(xAt(last.x), yAt(last.y), 2.3, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
  });
  ctx.fillStyle = colors.muted;
  ctx.font = '500 11px -apple-system, BlinkMacSystemFont, system-ui, sans-serif';
  ctx.fillText(options.xStart || formatElapsed(minX), pad.left, height - 5);
  const endLabel = options.xEnd || formatElapsed(maxX);
  ctx.textAlign = 'right';
  ctx.fillText(endLabel, width - pad.right, height - 5);
  ctx.textAlign = 'left';
  if (options.yLabels) {
    ctx.fillStyle = colors.muted;
    ctx.fillText(options.yLabels(maxY), pad.left, pad.top - 4);
  }
}

function hexAlpha(hex, alpha) {
  if (!isHex(hex)) return `rgba(125, 243, 197, ${alpha})`;
  const value = parseInt(hex.slice(1), 16);
  return `rgba(${(value >> 16) & 255}, ${(value >> 8) & 255}, ${value & 255}, ${alpha})`;
}

function openAnalytics(initialTab = 'world') {
  let activeTab = ['world', 'life', 'lineage'].includes(initialTab) ? initialTab : 'world';
  const getSamples = () => (app.world?.history?.samples || []).slice(-240);
  const colors = chartColors();
  const chartDefs = [];
  const body = h('div', { class: 'pe-analytics' });
  const formatChartValue = (key, value) => {
    if (key === 'population' || key === 'births' || key === 'generation') return String(Math.round(value));
    if (key === 'food' || key === 'diversity') return `${Math.round(value)}%`;
    if (key === 'temp') return `${Math.round(value)}°`;
    if (key === 'lifespan') return `${Math.round(value)}s`;
    if (key === 'size') return value.toFixed(2);
    if (key === 'speed') return value.toFixed(1);
    return value.toFixed(1);
  };
  const chartCard = (key, title, seriesBuilder, options = {}) => {
    const value = h('span', { class: 'pe-chart-latest' }, '');
    const canvas = h('canvas', { class: 'pe-chart-canvas' });
    const legend = options.legend
      ? h('div', { class: 'pe-chart-legend' }, options.legend.map(([color, label]) => h('span', null, h('i', { style: `background:${color}` }), label)))
      : null;
    const card = h('div', { class: 'pe-chart-card' }, h('div', { class: 'pe-chart-head' }, h('span', null, title), value), canvas, legend);
    chartDefs.push({ key, canvas, value, seriesBuilder, options });
    return card;
  };
  const worldPanel = h(
    'div',
    { class: 'pe-analytics-panel', 'data-panel': 'world' },
    chartCard('population', t('chartPopulation'), () => [{ points: getSamples().map((sample) => ({ x: sample.time, y: sample.population })), color: colors.accent }]),
    chartCard(
      'births',
      t('chartBirthsDeaths'),
      () => [
        { points: getSamples().map((sample) => ({ x: sample.time, y: sample.births })), color: colors.accent },
        { points: getSamples().map((sample) => ({ x: sample.time, y: sample.deaths })), color: colors.danger, fill: false },
      ],
      { legend: [[colors.accent, t('births')], [colors.danger, t('deaths')]] },
    ),
    chartCard('food', t('chartFood'), () => [{ points: getSamples().map((sample) => ({ x: sample.time, y: sample.food * 100 })), color: colors.warm }], { fixed: true, min: 0, max: 100 }),
    chartCard('temp', t('chartTemperature'), () => [{ points: getSamples().map((sample) => ({ x: sample.time, y: tempValue(sample.temp) })), color: colors.cool }], { yLabels: (value) => `${Math.round(value)}°` }),
    h('div', { class: 'pe-chart-note' }, t('analyticsHint')),
  );
  const lifePanel = h(
    'div',
    { class: 'pe-analytics-panel', 'data-panel': 'life' },
    chartCard('diversity', t('chartDiversity'), () => [{ points: getSamples().map((sample) => ({ x: sample.time, y: sample.diversity * 100 })), color: colors.accent }], { fixed: true, min: 0, max: 100 }),
    chartCard('speed', t('chartSpeed'), () => [{ points: getSamples().map((sample) => ({ x: sample.time, y: sample.avgSpeed })), color: colors.warm }], { yLabels: (value) => `${value.toFixed(0)}` }),
    chartCard('size', t('chartSize'), () => [{ points: getSamples().map((sample) => ({ x: sample.time, y: sample.avgSize })), color: colors.accent }], { yLabels: (value) => value.toFixed(1) }),
    chartCard('lifespan', t('chartLifespan'), () => [{ points: getSamples().map((sample) => ({ x: sample.time, y: sample.avgLifespan })), color: colors.cool }], { yLabels: (value) => `${Math.round(value)}s` }),
    chartCard('generation', t('chartGeneration'), () => [{ points: getSamples().map((sample) => ({ x: sample.time, y: sample.generation })), color: colors.warm }], { yLabels: (value) => String(Math.round(value)) }),
    h('h3', { class: 'pe-section-title' }, t('populationBySpecies')),
    (() => {
      const host = h('div', { class: 'pe-composition-host' });
      host._refresh = () => render(host, speciesComposition());
      host._refresh();
      return host;
    })(),
  );
  const lineagePanel = h('div', { class: 'pe-analytics-panel', 'data-panel': 'lineage' }, familyTreePanel(), ancestorPanel(), timelinePanel(), speciesRoster());
  const tabs = h(
    'div',
    { class: 'pe-tabs', role: 'tablist', 'aria-label': t('analytics') },
    [
      ['world', t('tabWorld')],
      ['life', t('tabLife')],
      ['lineage', t('tabLineage')],
    ].map(([id, label]) =>
      h(
        'button',
        {
          type: 'button',
          role: 'tab',
          'aria-selected': activeTab === id ? 'true' : 'false',
          onclick: () => {
            activeTab = id;
            tabs.querySelectorAll('button').forEach((button) => button.setAttribute('aria-selected', button.textContent === label ? 'true' : 'false'));
            for (const panel of [worldPanel, lifePanel, lineagePanel]) panel.hidden = panel.dataset.panel !== id;
            drawCharts();
            if (id === 'lineage') requestAnimationFrame(() => drawFamilyTree(lineagePanel));
          },
        },
        label,
      ),
    ),
  );
  const summaryLine = h(
    'p',
    { class: 'pe-analytics-summary' },
    t('summaryWorld', {
      population: app.world.organisms.length,
      species: livingSpecies().length,
      generations: app.world.maxGeneration,
    }),
  );
  render(body, summaryLine, tabs, worldPanel, lifePanel, lineagePanel);
  worldPanel.hidden = activeTab !== 'world';
  lifePanel.hidden = activeTab !== 'life';
  lineagePanel.hidden = activeTab !== 'lineage';

  function drawCharts() {
    for (const def of chartDefs) {
      const points = def.seriesBuilder();
      drawLineChart(def.canvas, points, def.options);
      const last = points[0]?.points?.[points[0].points.length - 1];
      if (def.value && last) def.value.textContent = formatChartValue(def.key, last.y);
    }
  }
  const sheet = openSheet({ title: t('analytics'), subtitle: t('analyticsHint'), body, full: true });
  requestAnimationFrame(() => {
    drawCharts();
    drawFamilyTree(lineagePanel);
    const compositionHost = lifePanel.querySelector('.pe-composition-host');
    if (compositionHost && compositionHost._refresh) compositionHost._refresh();
    app.analyticsTimer = setInterval(() => {
      if (!sheet.dialog.isConnected) return;
      summaryLine.textContent = t('summaryWorld', {
        population: app.world.organisms.length,
        species: livingSpecies().length,
        generations: app.world.maxGeneration,
      });
      for (const def of chartDefs) {
        const points = def.seriesBuilder();
        drawLineChart(def.canvas, points, def.options);
        const last = points[0]?.points?.[points[0].points.length - 1];
        if (def.value && last) def.value.textContent = formatChartValue(def.key, last.y);
      }
      drawFamilyTree(lineagePanel);
      const liveComposition = lifePanel.querySelector('.pe-composition-host');
      if (liveComposition && liveComposition._refresh) liveComposition._refresh();
    }, 2400);
  });
  setTimeout(drawCharts, 60);
}

function ancestorPanel() {
  const living = app.world.species.filter((species) => species.liveCount > 0);
  if (!living.length) return h('p', { class: 'pe-note' }, t('noSpeciesData'));
  const rootOf = (species) => {
    let current = species;
    const visited = new Set();
    while (current && current.parentId && !visited.has(current.parentId)) {
      visited.add(current.parentId);
      const parent = app.world.species.find((entry) => entry.id === current.parentId);
      if (!parent) break;
      current = parent;
    }
    return current || species;
  };
  const rows = living.slice(0, 6).map((species) => {
    const members = app.world.organisms.filter((org) => org.alive && org.speciesId === species.id);
    if (!members.length) return null;
    const keys = ['size', 'speed', 'vision', 'thermalOptimum'];
    const values = Object.fromEntries(keys.map((key) => [key, members.reduce((sum, org) => sum + org.genome[key], 0) / members.length]));
    const ancestor = rootOf(species);
    const changes = keys
      .map((key) => ({ key, delta: values[key] - ancestor.typeGenome[key] }))
      .filter((entry) => Math.abs(entry.delta) > 0.015)
      .sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta))
      .slice(0, 3);
    return h(
      'div',
      { class: 'pe-ancestor-row' },
      h('span', { class: 'pe-species-dot', style: `background:${species.primary}` }),
      h('span', { class: 'pe-ancestor-name' }, species.name),
      h(
        'span',
        { class: 'pe-ancestor-deltas' },
        changes.length
          ? changes.map((entry) =>
              h(
                'span',
                { class: entry.delta > 0 ? 'up' : 'down' },
                `${geneLabel(entry.key)} ${entry.delta > 0 ? '+' : ''}${entry.delta.toFixed(2)}`,
              ),
            )
          : h('span', null, t('noMutations')),
      ),
    );
  });
  return h(
    'div',
    { class: 'pe-ancestors' },
    h('h3', { class: 'pe-section-title' }, t('ancestorComparison')),
    h('p', { class: 'pe-note' }, t('ancestorHint')),
    rows,
  );
}

function speciesComposition() {
  const species = populationBySpecies(app.world);
  if (!species.length) return h('p', { class: 'pe-note' }, t('noSpeciesData'));
  const total = species.reduce((sum, entry) => sum + entry.count, 0);
  return h(
    'div',
    { class: 'pe-composition' },
    h('div', { class: 'pe-composition-bar' }, species.map((entry) => h('span', { style: `width:${(entry.count / total) * 100}%;background:${entry.color}` }))),
    h(
      'div',
      { class: 'pe-composition-list' },
      species.slice(0, 8).map((entry) =>
        h(
          'div',
          { class: 'pe-composition-row' },
          h('span', { class: 'pe-species-dot', style: `background:${entry.color}` }),
          h('span', { class: 'pe-composition-name' }, entry.name),
          h('strong', null, String(entry.count)),
        ),
      ),
      species.length > 8 ? h('span', { class: 'pe-note' }, t('chartSpeciesMore', { n: species.length - 8 })) : null,
    ),
  );
}

function familyTreePanel() {
  const canvas = h('canvas', { class: 'pe-tree-canvas' });
  const panel = h(
    'div',
    { class: 'pe-tree-panel' },
    h('h3', { class: 'pe-section-title' }, t('speciesFamilyTree')),
    canvas,
    h('p', { class: 'pe-note' }, t('treeHint')),
  );
  panel._treeCanvas = canvas;
  return panel;
}

function fitTreeLabel(ctx, name, suffix, maxWidth) {
  const full = `${name}${suffix}`;
  if (ctx.measureText(full).width <= maxWidth) return full;
  const suffixWidth = ctx.measureText(suffix).width;
  const tail = '…';
  const tailWidth = ctx.measureText(tail).width;
  const available = maxWidth - suffixWidth - tailWidth;
  if (available < 6) return suffix.trim() || tail;
  let cut = String(name);
  while (cut.length > 0 && ctx.measureText(cut).width > available) cut = cut.slice(0, -1);
  return `${cut || ''}${tail}${suffix}`;
}

function drawFamilyTree(panel) {
  const canvas = panel._treeCanvas || panel.querySelector?.('.pe-tree-canvas');
  if (!canvas) return;
  const tree = buildSpeciesTree(app.world, { maxNodes: 22 });
  const cssWidth = Math.max(120, canvas.clientWidth || 280);
  const topPad = 26;
  const rowStep = 42;
  const byDepth = new Map();
  for (const node of tree.nodes) {
    if (!byDepth.has(node.depth)) byDepth.set(node.depth, []);
    byDepth.get(node.depth).push(node);
  }
  const depths = [...byDepth.keys()].sort((a, b) => a - b);
  const perRow = Math.max(2, Math.floor(cssWidth / 52));
  const positions = new Map();
  const rows = [];
  let rowCursor = 0;
  for (const depth of depths) {
    const list = byDepth.get(depth);
    for (let offset = 0; offset < list.length; offset += perRow) {
      const chunk = list.slice(offset, offset + perRow);
      const y = topPad + rowCursor * rowStep;
      chunk.forEach((node, index) => {
        const x = ((index + 1) / (chunk.length + 1)) * cssWidth;
        positions.set(node.id, {
          x,
          y,
          rowIndex: index,
          spacing: cssWidth / (chunk.length + 1),
        });
      });
      rows.push(chunk);
      rowCursor += 1;
    }
  }
  const totalRows = Math.max(1, rows.length);
  const treeHeight = Math.max(156, topPad + (totalRows - 1) * rowStep + 46);
  const { ctx, width } = prepareCanvas(canvas, treeHeight);
  canvas.style.height = `${treeHeight}px`;
  ctx.clearRect(0, 0, width, treeHeight);
  const colors = chartColors();

  ctx.save();
  for (const edge of tree.edges) {
    const from = positions.get(edge.from);
    const to = positions.get(edge.to);
    if (!from || !to) continue;
    ctx.strokeStyle = hexAlpha(edge.color || colors.accent, 0.4);
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(from.x, from.y);
    ctx.bezierCurveTo(from.x, (from.y + to.y) / 2, to.x, (from.y + to.y) / 2, to.x, to.y);
    ctx.stroke();
  }

  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  ctx.font = '500 11px -apple-system, BlinkMacSystemFont, system-ui, sans-serif';
  for (const node of tree.nodes) {
    const pos = positions.get(node.id);
    if (!pos) continue;
    ctx.beginPath();
    ctx.arc(pos.x, pos.y, 6, 0, Math.PI * 2);
    ctx.fillStyle = node.extinct ? 'transparent' : node.color;
    ctx.globalAlpha = node.extinct ? 0.62 : 1;
    if (!node.extinct) ctx.fill();
    if (node.extinct) {
      ctx.strokeStyle = node.color;
      ctx.lineWidth = 1.6;
      ctx.stroke();
    }
    ctx.globalAlpha = 1;

    if (node.liveCount > 0 || node.depth < 3) {
      const suffix = node.liveCount > 0 ? ` · ${node.liveCount}` : '';
      const maxWidth = Math.max(30, Math.min(width - 12, pos.spacing * 2 - 8));
      const label = fitTreeLabel(ctx, node.name.length > 22 ? `${node.name.slice(0, 21)}…` : node.name, suffix, maxWidth);
      const labelWidth = ctx.measureText(label).width;
      let tx = pos.x;
      if (tx - labelWidth / 2 < 4) tx = 4 + labelWidth / 2;
      if (tx + labelWidth / 2 > width - 4) tx = width - 4 - labelWidth / 2;
      const offset = 17 + (pos.rowIndex % 2) * 13;
      ctx.fillStyle = node.liveCount > 0 ? colors.ink : colors.muted;
      ctx.fillText(label, tx, pos.y + offset);
    }
  }
  ctx.restore();
}

function timelinePanel() {
  const events = eventTimeline(app.world, 14);
  return h(
    'div',
    { class: 'pe-timeline' },
    h('h3', { class: 'pe-section-title' }, t('evolutionTimeline')),
    events.length
      ? h(
          'div',
          { class: 'pe-timeline-list' },
          events.map((event) => {
            const species = event.speciesId ? app.world.species.find((entry) => entry.id === event.speciesId) : null;
            const label =
              event.type === 'speciation'
                ? t('timelineSpeciation')
                : event.type === 'extinction'
                  ? t('timelineExtinction')
                  : event.type === 'environment'
                    ? `${t('timelineEnvironment')} · ${t(EVENT_META[event.event]?.labelKey || 'events')}`
                    : event.type === 'introduction'
                      ? t('timelineIntroduction')
                      : event.type === 'challenge'
                        ? t('timelineChallenge')
                        : t('timelineEnvironment');
            return h(
              'div',
              { class: 'pe-timeline-row' },
              h('span', { class: 'pe-timeline-time' }, formatElapsed(event.time)),
              h('span', { class: 'pe-timeline-icon' }, icon(event.type === 'extinction' ? 'close' : event.type === 'speciation' ? 'dna' : 'pulse', 13)),
              h('span', { class: 'pe-timeline-label' }, `${label}${species ? ` · ${species.name}` : event.name ? ` · ${event.name}` : ''}`),
            );
          }),
        )
      : h('p', { class: 'pe-note' }, t('noHistory')),
  );
}

function speciesRoster() {
  const species = [...app.world.species].sort((a, b) => b.liveCount - a.liveCount || b.bornAt - a.bornAt);
  return h(
    'div',
    { class: 'pe-roster' },
    h('h3', { class: 'pe-section-title' }, t('species')),
    h(
      'div',
      { class: 'pe-roster-list' },
      species.slice(0, 16).map((entry) =>
        h(
          'div',
          { class: `pe-roster-row ${entry.extinctAt ? 'is-extinct' : ''}` },
          h('span', { class: 'pe-species-dot', style: `background:${entry.primary}` }),
          h('span', { class: 'pe-roster-name' }, entry.name),
          h('span', { class: 'pe-meta' }, entry.extinctAt ? t('extinct') : `${entry.liveCount} ${t('living')}`),
          h('span', { class: 'pe-meta pe-roster-gen' }, `G${entry.generation}`),
        ),
      ),
    ),
  );
}

// ---------------------------------------------------------------------------
// Challenges
// ---------------------------------------------------------------------------

function openChallenges() {
  const body = h('div', { class: 'pe-stack' });
  const activeId = app.world?.challenge?.id || null;
  render(
    body,
    h(
      'div',
      { class: 'pe-challenge-list' },
      CHALLENGES.map((challenge) => {
        const record = app.challengeRecords[challenge.id] || {};
        const active = activeId === challenge.id;
        const progress = active ? app.world.challenge.progress || 0 : record.bestProgress || 0;
        return h(
          'div',
          { class: `pe-challenge-card ${active ? 'is-active' : ''} ${record.completed ? 'is-complete' : ''}` },
          h(
            'div',
            { class: 'pe-challenge-top' },
            h('span', { class: 'pe-challenge-number' }, challenge.number),
            h('span', { class: 'pe-challenge-difficulty' }, t(challenge.difficultyKey)),
            record.completed ? h('span', { class: 'pe-challenge-done' }, icon('check', 12), t('completed')) : null,
          ),
          h('strong', { class: 'pe-challenge-title' }, t(challenge.nameKey)),
          h('p', { class: 'pe-challenge-sub' }, t(challenge.subtitleKey)),
          h('p', { class: 'pe-challenge-objective' }, t(challenge.objectiveKey)),
          progress > 0 ? h('div', { class: 'pe-challenge-bar' }, h('i', { style: `width:${Math.round(progress * 100)}%` })) : null,
          h(
            'div',
            { class: 'pe-challenge-actions' },
            h(
              'button',
              {
                type: 'button',
                class: `pe-button ${active ? '' : 'primary'} small`,
                onclick: () => {
                  if (active) {
                    closeSheet();
                    openActiveChallenge();
                    return;
                  }
                  const go = () => startChallenge(challenge.id);
                  if (app.world?.challenge) {
                    confirmSheet({
                      title: t('startChallenge'),
                      body: t('challengeReplaceBody'),
                      confirmLabel: t('startChallenge'),
                      onConfirm: go,
                    });
                  } else {
                    go();
                  }
                },
              },
              active ? t('challengeActive') : t('startChallenge'),
            ),
          ),
        );
      }),
    ),
  );
  openSheet({ title: t('challenges'), subtitle: t('challengesHint'), body, full: true });
}

function openActiveChallenge() {
  const state = app.world?.challenge;
  if (!state) return;
  const challenge = challengeFor(state.id);
  if (!challenge) return;
  const result = updateChallenge(app.world);
  const progress = Math.round((state.progress || 0) * 100);
  const body = h(
    'div',
    { class: 'pe-stack' },
    h('span', { class: 'pe-challenge-number' }, challenge.number),
    h('p', { class: 'pe-body' }, t(challenge.objectiveKey)),
    h('div', { class: 'pe-challenge-bar large' }, h('i', { style: `width:${progress}%` })),
    h('p', { class: 'pe-note' }, result?.metrics?.statusText || ''),
    state.status === 'complete'
      ? h(
          'div',
          { class: 'pe-stack' },
          h('div', { class: 'pe-complete-banner' }, icon('check', 16), t('completed')),
          h(
            'button',
            {
              type: 'button',
              class: 'pe-button primary wide',
              onclick: () => {
                closeSheet();
                app.running = true;
                updateHud(true);
              },
            },
            t('keepPlaying'),
          ),
        )
      : h(
          'button',
          {
            type: 'button',
            class: 'pe-button danger wide',
            onclick: () =>
              confirmSheet({
                title: t('abandonChallenge'),
                body: t('challengeFailed'),
                confirmLabel: t('abandon'),
                danger: true,
                onConfirm: () => {
                  app.world.challenge = null;
                  app.challengeShownFor = null;
                  closeSheet();
                  updateHud(true);
                  queueSave({ thumbnail: false });
                  showToast(t('challengeAbandoned'));
                },
              }),
          },
          t('abandonChallenge'),
        ),
  );
  openSheet({ title: t(challenge.nameKey), subtitle: t(shadowSubtitle(challenge)), body });
}

function shadowSubtitle(challenge) {
  return t(challenge.subtitleKey);
}

function startChallenge(id) {
  const config = challengeSetup(id);
  const challenge = challengeFor(id);
  if (!config || !challenge) return;
  const seedText = randomSeed();
  const setup = {
    kind: 'challenge',
    challengeId: id,
    seedText,
    seed: null,
    topology: config.terrain.topology,
    climate: config.terrain.climate,
    coolingRate: config.coolingRate || 0,
    populationLimit: config.populationLimit || 320,
    schedule: (config.schedule || []).map((entry) => ({ ...entry })),
    preEvents: (config.preEvents || []).map((entry) => ({ ...entry })),
    starters: config.species.map((entry) => ({ ...entry })),
    name: t(challenge.nameKey),
  };
  closeSheet();
  closeInspector();
  createNewWorld(setup);
  showToast(t('challengeStarted'));
}

// ---------------------------------------------------------------------------
// Settings and about
// ---------------------------------------------------------------------------

function openSettings() {
  const body = h('div', { class: 'pe-stack' });
  const draw = () => {
    render(
      body,
      h('h3', { class: 'pe-section-title' }, t('populationLimit')),
      h(
        'div',
        { class: 'pe-choice-row' },
        [200, 320, 500, 800].map((limit) =>
          h(
            'button',
            {
              type: 'button',
              class: `pe-choice ${app.world?.populationLimit === limit ? 'active' : ''}`,
              onclick: () => {
                app.settings.populationLimit = limit;
                if (app.setup) app.setup.populationLimit = limit;
                setPopulationLimit(app.world, limit);
                saveSettings();
                app.dirty = true;
                draw();
                updateHud(true);
                showToast(t('populationLimitChanged'));
              },
            },
            String(limit),
          ),
        ),
      ),
      h('p', { class: 'pe-note' }, t('populationLimitHint')),
      h('h3', { class: 'pe-section-title' }, t('quality')),
      h(
        'div',
        { class: 'pe-choice-row' },
        [
          ['auto', t('qualityAuto')],
          ['high', t('qualityHigh')],
          ['balanced', t('qualityBalanced')],
          ['low', t('qualityLow')],
        ].map(([id, label]) =>
          h(
            'button',
            {
              type: 'button',
              class: `pe-choice ${app.settings.quality === id ? 'active' : ''}`,
              onclick: () => {
                app.settings.quality = id;
                saveSettings();
                applyQuality();
                draw();
                showToast(t('qualityChanged'));
              },
            },
            label,
          ),
        ),
      ),
      h('p', { class: 'pe-note' }, t('qualityAutoNote')),
      h('div', { class: 'pe-settings-info' },
        h('span', null, `${t('seedLabel')}: ${seedForDisplay(app.setup, app.world)}`),
        h('span', null, `${t('simTimeLabel')}: ${formatElapsed(app.world.time)}`),
        h('span', null, t('autoSaveHint')),
      ),
      h(
        'button',
        {
          type: 'button',
          class: 'pe-button wide',
          onclick: () => {
            copyText(seedForDisplay(app.setup, app.world)).then((ok) => showToast(ok ? t('seedCopied') : t('copyFailed')));
          },
        },
        icon('copy', 16),
        t('seedLabel'),
      ),
      h(
        'button',
        {
          type: 'button',
          class: 'pe-button danger wide',
          onclick: () => {
            confirmSheet({
              title: t('resetWorld'),
              body: t('resetWorldBody', { name: app.world.name }),
              confirmLabel: t('reset'),
              danger: true,
              onConfirm: resetCurrentWorld,
            });
          },
        },
        icon('reset', 16),
        t('resetWorld'),
      ),
    );
  };
  draw();
  openSheet({ title: t('settings'), body });
}

async function resetCurrentWorld() {
  if (!app.world) return;
  const setup = app.setup ? JSON.parse(JSON.stringify(app.setup)) : fallbackSetup(app.world);
  setup.name = app.world.name;
  const id = app.worldId;
  if (app.worldId) await queueSave({ thumbnail: true });
  const world = buildWorldFromSetup(setup);
  const record = app.worlds.find((entry) => entry.id === id);
  if (record) {
    record.updatedAt = nowMs();
    record.population = world.organisms.length;
    record.generation = world.maxGeneration;
    record.thumbnail = '';
    record.setup = JSON.parse(JSON.stringify(setup));
  }
  app.world = world;
  app.worldId = id;
  app.setup = record ? record.setup : setup;
  app.selectedId = -1;
  app.following = false;
  app.accumulator = 0;
  app.running = true;
  app.challengeShownFor = world.challenge && world.challenge.status === 'complete' ? world.challenge.id : null;
  app.renderer.setWorld(world);
  clearTool();
  closeInspector();
  closeSheet();
  updateWorldChrome();
  updateHud(true);
  app.dirty = true;
  queueSave({ thumbnail: true });
  showToast(t('resetToast'));
}

function openAbout() {
  const body = h(
    'div',
    { class: 'pe-about' },
    h('div', { class: 'pe-about-mark' }, icon('dna', 34)),
    h('p', { class: 'pe-body' }, t('aboutBody')),
    h('p', { class: 'pe-body muted' }, t('aboutInspired')),
    h('h3', { class: 'pe-section-title' }, t('privacyTitle')),
    h('p', { class: 'pe-body' }, t('privacyBody')),
    h('div', { class: 'pe-about-meta' },
      h('span', null, t('version', { version: APP_VERSION })),
      h('span', null, t('localOnly')),
      h('span', null, t('sourceNote')),
    ),
  );
  openSheet({ title: t('about'), body });
}

function openTips() {
  const cards = [
    ['eye', 'tipInspectTitle', 'tipInspectBody'],
    ['tools', 'tipPaintTitle', 'tipPaintBody'],
    ['clock', 'tipTimeTitle', 'tipTimeBody'],
    ['download', 'tipSaveTitle', 'tipSaveBody'],
  ];
  const body = h(
    'div',
    { class: 'pe-tips' },
    cards.map(([iconName, titleKey, bodyKey], index) =>
      h(
        'div',
        { class: 'pe-tip-card' },
        h('span', { class: 'pe-tip-number' }, String(index + 1).padStart(2, '0')),
        h('span', { class: 'pe-tip-icon' }, icon(iconName, 20)),
        h('strong', null, t(titleKey)),
        h('p', null, t(bodyKey)),
      ),
    ),
    h(
      'button',
      {
        type: 'button',
        class: 'pe-button primary wide',
        onclick: () => {
          app.settings.tipsSeen = true;
          saveSettings();
          closeSheet();
        },
      },
      t('gotIt'),
    ),
  );
  openSheet({ title: t('tipsTitle'), subtitle: t('tips'), body });
}

// ---------------------------------------------------------------------------
// Capture, export and import
// ---------------------------------------------------------------------------

function openCapture() {
  if (!app.world) return;
  const summary = t('summaryWorld', {
    population: app.world.organisms.length,
    species: livingSpecies().length,
    generations: app.world.maxGeneration,
  });
  let dataUrl = '';
  try {
    dataUrl = app.renderer.captureShareImage(app.world, { summary });
  } catch {
    dataUrl = app.renderer.captureThumbnail();
  }
  const body = h(
    'div',
    { class: 'pe-capture' },
    h('img', { class: 'pe-capture-image', src: dataUrl, alt: t('shareWorld') }),
    h(
      'div',
      { class: 'pe-actions' },
      h(
        'button',
        {
          type: 'button',
          class: 'pe-button primary',
          onclick: () => {
            downloadDataUrl(dataUrl, `pocket-evolution-${Date.now()}.png`);
            showToast(t('downloaded'));
          },
        },
        icon('download', 17),
        t('downloadImage'),
      ),
      h(
        'button',
        {
          type: 'button',
          class: 'pe-button',
          onclick: () => shareImage(dataUrl, summary),
        },
        icon('share', 16),
        t('share'),
      ),
    ),
    h('p', { class: 'pe-note' }, t('imageHint')),
  );
  openSheet({ title: t('shareWorld'), subtitle: t('shareWorldHint'), body });
}

function dataUrlToBlob(dataUrl) {
  const [meta, encoded] = String(dataUrl).split(',');
  const mime = /^data:([^;]+)/.exec(meta || '')?.[1] || 'image/png';
  const binary = atob(encoded || '');
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return new Blob([bytes], { type: mime });
}

async function shareImage(dataUrl, summary) {
  try {
    const blob = dataUrlToBlob(dataUrl);
    const file = new File([blob], 'pocket-evolution.png', { type: 'image/png' });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      await navigator.share({ files: [file], title: t('title'), text: summary });
      return;
    }
    showToast(t('shareUnavailable'), 3000);
  } catch {
    showToast(t('shareUnavailable'), 3000);
  }
}

function downloadText(filename, text, mimeType = 'application/json') {
  try {
    const blob = new Blob([text], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const anchor = h('a', { href: url, download: filename });
    document.body.append(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    return true;
  } catch {
    return false;
  }
}

function downloadDataUrl(dataUrl, filename) {
  try {
    const anchor = h('a', { href: dataUrl, download: filename });
    document.body.append(anchor);
    anchor.click();
    anchor.remove();
    return true;
  } catch {
    return false;
  }
}

function openData() {
  const body = h('div', { class: 'pe-stack' });
  let importText = '';
  let fileInput = null;
  let error = null;
  const draw = () => {
    render(
      body,
      h('h3', { class: 'pe-section-title' }, t('exportJson')),
      h('p', { class: 'pe-note' }, t('exportHint')),
      h(
        'div',
        { class: 'pe-actions' },
        h(
          'button',
          {
            type: 'button',
            class: 'pe-button primary',
            onclick: () => {
              app.exportJson = worldToJson(app.world, { savedAt: nowMs() });
              downloadText(`pocket-evolution-${Date.now()}.json`, app.exportJson);
              showToast(t('downloaded'));
            },
          },
          icon('download', 16),
          t('exportJson'),
        ),
        h(
          'button',
          {
            type: 'button',
            class: 'pe-button',
            onclick: () => {
              app.exportJson = worldToJson(app.world, { savedAt: nowMs() });
              copyText(app.exportJson)
                .then((ok) => showToast(ok ? t('copied') : t('copyFailed')))
                .catch(() => showToast(t('copyFailed')));
            },
          },
          icon('copy', 16),
          t('copyJson'),
        ),
      ),
      h('h3', { class: 'pe-section-title' }, t('importJson')),
      h('p', { class: 'pe-note' }, t('importHint')),
      h('textarea', {
        class: 'pe-textarea',
        rows: 5,
        placeholder: t('pastePlaceholder'),
        oninput: (event) => {
          importText = event.target.value;
        },
      }),
      h(
        'div',
        { class: 'pe-actions' },
        h(
          'label',
          { class: 'pe-button file-button' },
          icon('upload', 16),
          t('chooseFile'),
          (fileInput = h('input', {
            type: 'file',
            accept: '.json,application/json',
            hidden: true,
            onchange: (event) => {
              const file = event.target.files && event.target.files[0];
              if (!file) return;
              if (file.size > MAX_IMPORT_BYTES) {
                showToast(t('importTooLarge'));
                return;
              }
              const reader = new FileReader();
              reader.onload = () => {
                importText = String(reader.result || '');
                const area = body.querySelector('.pe-textarea');
                if (area) area.value = importText;
                showToast(file.name);
              };
              reader.onerror = () => showToast(t('unknownError'));
              reader.readAsText(file);
            },
          })),
        ),
        h(
          'button',
          {
            type: 'button',
            class: 'pe-button primary',
            onclick: async () => {
              const parsed = parseWorldJson(importText);
              if (!parsed.ok) {
                error = parsed.error;
                showToast(t('invalidWorld', { error: error }), 3200);
                return;
              }
              const imported = parsed.world;
              if (app.worldId) await queueSave({ thumbnail: true });
              imported.name = imported.name || t('defaultWorldName');
              const setup = {
                kind: 'sandbox',
                seedText: String(imported.seed),
                seed: imported.seed,
                topology: imported.topology,
                climate: imported.climateBase,
                name: imported.name,
                starters: [],
              };
              const recordId = uid();
              const record = {
                id: recordId,
                name: imported.name,
                seed: String(imported.seed),
                seedValue: imported.seed,
                createdAt: nowMs(),
                updatedAt: nowMs(),
                thumbnail: '',
                population: imported.organisms.length,
                generation: imported.maxGeneration,
                topology: imported.topology,
                challengeId: imported.challenge ? imported.challenge.id : null,
                setup,
              };
              app.worlds.unshift(record);
              pruneWorlds();
              app.world = imported;
              app.worldId = recordId;
              app.setup = setup;
              app.selectedId = -1;
              app.following = false;
              app.running = true;
              app.renderer.setWorld(imported);
              app.renderer.setSelected(-1);
              app.challengeShownFor = imported.challenge && imported.challenge.status === 'complete' ? imported.challenge.id : null;
              clearTool();
              closeInspector();
              closeSheet();
              updateWorldChrome();
              updateHud(true);
              app.dirty = true;
              queueSave({ thumbnail: true });
              showToast(t('importSuccess'));
            },
          },
          icon('upload', 16),
          t('importButton'),
        ),
      ),
      h('p', { class: 'pe-note' }, error || ''),
    );
  };
  draw();
  openSheet({ title: t('dataTab'), subtitle: t('localOnly'), body });
}

// ---------------------------------------------------------------------------
// Onboarding
// ---------------------------------------------------------------------------

function showOnboarding() {
  app.onboarding = true;
  app.refs.shell.classList.add('is-onboarding');
  const overlay = app.refs.onboarding;
  overlay.hidden = false;
  let kind = 'balanced';
  let seed = '';
  const cards = [
    ['balanced', 'onboardingBalanced', 'onboardingBalancedSub', 'leaf'],
    ['genesis', 'onboardingGenesis', 'onboardingGenesisSub', 'sparkle'],
    ['desert', 'onboardingDesert', 'onboardingDesertSub', 'sun'],
  ];
  let startButton = null;
  const updateStartButton = () => {
    if (!startButton) return;
    const label = kind === 'genesis' ? t('onboardingStartGenesis') : t('onboardingStart');
    if (startButton.firstChild) startButton.firstChild.nodeValue = label;
  };
  const cardNodes = cards.map(([id, titleKey, subKey, iconName]) =>
    h(
      'button',
      {
        type: 'button',
        class: `pe-onboard-card ${kind === id ? 'active' : ''}`,
        onclick: () => {
          kind = id;
          cardNodes.forEach((node) => {
            const active = node.dataset.kind === id;
            node.classList.toggle('active', active);
            node.setAttribute('aria-pressed', String(active));
          });
          updateStartButton();
        },
        'data-kind': id,
        'aria-pressed': String(kind === id),
      },
      h('span', { class: 'pe-onboard-icon' }, icon(iconName, 20)),
      h('strong', null, t(titleKey)),
      h('span', null, t(subKey)),
    ),
  );
  const seedInput = h('input', {
    type: 'text',
    class: 'pe-input',
    maxlength: 40,
    placeholder: t('onboardingSeedPlaceholder'),
    'aria-label': t('onboardingSeed'),
    oninput: (event) => {
      seed = event.target.value;
    },
  });
  render(
    overlay,
    h(
      'div',
      { class: 'pe-onboarding-inner' },
      h('div', { class: 'pe-onboarding-brand' }, h('span', { class: 'pe-mark large' }, icon('dna', 28)), h('span', null, t('onboardingEyebrow'))),
      h('h1', null, t('onboardingTitle')),
      h('p', { class: 'pe-onboarding-body' }, t('onboardingBody')),
      h('div', { class: 'pe-onboard-cards' }, cardNodes),
      h('label', { class: 'pe-seed-field' }, h('span', null, t('onboardingSeed')), seedInput),
      h('p', { class: 'pe-note pe-seed-note' }, t('onboardingSeedHint')),
      (startButton = h(
        'button',
        {
          type: 'button',
          class: 'pe-button primary pe-onboard-start',
          onclick: () => {
            const setup = defaultSetup(kind, seed, kind === 'desert' ? 'desert' : 'balanced');
            setup.name =
              kind === 'genesis'
                ? t('defaultWorldNameGenesis')
                : kind === 'desert'
                  ? t('defaultWorldNameDesert')
                  : t('defaultWorldName');
            setup.starters = starterDefinitions(kind);
            app.onboarding = false;
            overlay.hidden = true;
            createNewWorld(setup);
            showToast(t('newWorldCreated'));
          },
        },
        kind === 'genesis' ? t('onboardingStartGenesis') : t('onboardingStart'),
        icon('arrowRight', 18),
      )),
      h(
        'button',
        {
          type: 'button',
          class: 'pe-onboard-link',
          onclick: () => openChallenges(),
        },
        t('onboardingChallenges'),
      ),
      h('p', { class: 'pe-onboarding-note' }, t('onboardingNote')),
      h('p', { class: 'pe-onboarding-tip' }, t('onboardingTip')),
    ),
  );
}

function hideOnboarding() {
  app.onboarding = false;
  app.refs.shell.classList.remove('is-onboarding');
  app.refs.onboarding.hidden = true;
}

// ---------------------------------------------------------------------------
// Start
// ---------------------------------------------------------------------------

if (typeof window !== 'undefined') window.__pocketEvolution = app;

boot().catch((error) => {
  console.error('Pocket Evolution failed to start', error && error.stack ? error.stack : error);
  const root = document.getElementById('app');
  if (root) {
    root.replaceChildren(
      h(
        'div',
        { class: 'pe-fatal' },
        h('h1', null, t('title')),
        h('p', null, t('unknownError')),
        h('button', { type: 'button', class: 'pe-button primary', onclick: () => location.reload() }, t('resume')),
      ),
    );
  }
  host.ready();
});
