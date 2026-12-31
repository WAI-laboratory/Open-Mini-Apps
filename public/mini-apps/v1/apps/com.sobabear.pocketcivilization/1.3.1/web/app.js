import { copyText, createI18n, h, host, render, toast } from './kit/kit.js';
import { openStore } from './kit/store.js';
import { STRINGS } from './strings.js';
import {
  DAYS_PER_YEAR, ERA_NAMES, TERRAIN, TERRAIN_KEYS, isLandCode, isWaterCode,
  seasonOf, yearOf, forageValue, woodValue, stoneValue, ironValue, fishValue,
} from './engine/terrain.js';
import {
  ANIMAL_INFO, activeKingdoms, activeSettlements, ageOf,
  settlementAt, distance, livingHumans,
} from './engine/entities.js';
import {
  BUILDING_INFO, BUILDING_LABELS, BUILDING_TYPES, countBuildings,
  housingCapacity, storageCapacity,
} from './engine/buildings.js';
import { STAGE_KEYS } from './engine/settlements.js';
import { TECH_KEYS, TECH_INFO, totalTech, militaryStrength, eraCounts } from './engine/technology.js';
import { warsFor, allianceCount, peaceYears, relationSummary } from './engine/diplomacy.js';
import { challengeStatus, CHALLENGE_IDS } from './engine/challenges.js';
import { generateWorld, worldTypeLabel, findStartSpots } from './engine/worldgen.js';
import { drawHomestead, drawVillagerPortrait, loadArt, artVersion, artReady } from './engine/sprites.js';
import { villagerPortraitKey } from './engine/villager-art.js';
import {
  createScenario, createCampaignWorld, createObservationWorld, SCENARIOS, SCENARIO_KEYS,
} from './engine/scenarios.js';
import {
  TURN_TICKS, isLead, playerKingdom,
} from './engine/campaign-state.js';
import {
  UNIT_INFO, reachableTiles, pathPreview, moveUnit, setStance,
  citySite, suggestedSites, foundCity, attackPreview, attackTargets, attack, canExplore, maxMoves,
} from './engine/units.js';
import { isExplored, isVisible } from './engine/fog.js';
import {
  sciencePerTurn, goldPerTurn, researchOptions, setResearch,
  productionOptions, setProduction, productionStatus, buyProduction, cityProduction,
  pendingDecisions, completeTurn, diplomacyOptions, performDiplomacy,
  resolveOffer, victoryStatus, growthStatus, militaryPower,
} from './engine/campaign.js';
import { DIFFICULTIES, INSPIRATION_DISCOUNT, NATIONS, NATION_KEYS } from './engine/campaign-rules.js';
import { drawBuildingArt } from './engine/building-art.js';
import { drawUnitFigures, symbolColor } from './engine/unit-art.js';
import { createCampaignUI } from './campaign-ui.js';
import { bonusText, resolveKoreanParticles } from './campaign-text.js';
import {
  applyPower, beginStroke, brushTiles, combineErasePreviews, endStroke, erasePreview, undoTerrain, canUndo, TERRAIN_POWERS,
} from './engine/powers.js';
import { stepWorld, runTicks, warmObservationWorld } from './engine/sim.js';
import { birthsInLastYear, recordHistory, eventsFor, takeSnapshot } from './engine/history.js';
import { animalCounts } from './engine/ecosystem.js';
import {
  SAVE_FORMAT_VERSION, deserializeWorld, parseWorld, serializeWorld, stringifyWorld,
  validateWorldGraph,
} from './engine/serialize.js';
import { WorldRenderer, OVERLAY_IDS, overlayStops, worldEraName, formatPopulation } from './engine/renderer.js';
import { TRADE_PALETTE } from './engine/trade-layout.js';
import { MapController } from './engine/input.js';

const t = createI18n(STRINGS);
const tCampaign = (key, vars) => {
  const text = t(key, vars);
  return t.locale === 'ko' && typeof key === 'string' && key.startsWith('campaign.')
    ? resolveKoreanParticles(text)
    : text;
};
tCampaign.locale = t.locale;
tCampaign.dir = t.dir;
document.documentElement.lang = t.locale;
document.title = t('title');
// One color source for canvas and CSS legend (both themes use the map palette).
const routeStyle = document.documentElement.style;
routeStyle.setProperty('--pc-route-halo', TRADE_PALETTE.trade.base.halo);
routeStyle.setProperty('--pc-route-core', TRADE_PALETTE.trade.base.core);
const fmt = new Intl.NumberFormat(t.locale);
const number = (value) => fmt.format(Math.round(Number.isFinite(value) ? value : 0));
const decimal = (value, places = 1) => (Number.isFinite(value) ? value.toFixed(places) : '0');
const YEAR = DAYS_PER_YEAR;

const SPEEDS = [
  { value: 1, key: 'speed1' },
  { value: 2, key: 'speed2' },
  { value: 5, key: 'speed5' },
  { value: 10, key: 'speed10' },
  { value: 120, key: 'speedMax' },
];
const SPEED_TPS = { 1: 4, 2: 8, 5: 20, 10: 40, 120: 120 };
const POWER_GROUPS = {
  terrain: ['raise', 'lower', 'ocean', 'river', 'mountain', 'grass', 'forest', 'desert', 'freeze'],
  life: ['humans', 'animals', 'trees', 'vegetation', 'settlement'],
  nature: ['rain', 'snow', 'drought', 'lightning', 'wildfire', 'flood', 'earthquake', 'meteor', 'volcano'],
  civ: ['bless', 'fertility', 'gift', 'peace', 'alliance', 'rebellion', 'migration', 'technology'],
  tools: ['inspect', 'erase', 'undo'],
};
const DRAG_POWERS = new Set([...POWER_GROUPS.terrain, 'trees', 'vegetation', 'fertility', 'erase']);
const ANIMAL_KINDS = ['deer', 'sheep', 'rabbit', 'wolf', 'bear', 'fish'];
const CATEGORY_ICONS = { terrain: 'terrain', life: 'life', nature: 'nature', civ: 'civ', tools: 'tools' };
const CATEGORY_ORDER = ['terrain', 'life', 'nature', 'civ', 'tools'];
const DEFAULT_SETTINGS = {
  speed: 1,
  overlay: 'natural',
  brush: 3,
  category: 'terrain',
  autoCamera: true,
  autoSave: true,
  showLabels: true,
  reduceMotion: typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches,
  seenIntro: false,
  seenCampaignIntro: false,
  lastMode: 'sandbox',
  animalKind: 'deer',
  historyInterval: 30,
  camera: null,
  guideSeen: [],
  guideOff: false,
};
const MAX_SAVED_WORLDS = 6;
const MAX_IMPORT_BYTES = 12 * 1024 * 1024;
const AUTOSAVE_MS = 20000;

const ICONS = {
  inspect: ['M10 4a6 6 0 1 0 4.4 10.1M14.4 14.4 20 20'],
  menu: ['M4 7h16M4 12h16M4 17h16'],
  overlay: ['M12 3 3 8l9 5 9-5-9-5ZM3 12l9 5 9-5M3 16l9 5 9-5'],
  pause: ['M9 5v14M15 5v14'],
  play: ['M7 4l13 8-13 8V4Z'],
  fit: ['M9 4H4v5M15 4h5v5M9 20H4v-5M15 20h5v-5'],
  close: ['M6 6l12 12M18 6 6 18'],
  world: ['M12 3a9 9 0 1 0 0 18a9 9 0 0 0 0-18ZM3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18'],
  history: ['M12 7v5l3 2M4 12a8 8 0 1 0 2.1-5.5M4 4v5h5'],
  stats: ['M4 20V10M10 20V4M16 20v-7M22 20H2'],
  save: ['M4 4h13l3 3v13H4V4ZM8 4v6h8V4M8 20v-6h8v6'],
  challenges: ['M12 3a9 9 0 1 0 0 18a9 9 0 0 0 0-18ZM12 7a5 5 0 1 0 0 10a5 5 0 0 0 0-10ZM12 11a1 1 0 1 0 0 2a1 1 0 0 0 0-2Z'],
  scenario: ['M3 6l6-3 6 3 6-3v15l-6 3-6-3-6 3V6ZM9 3v15M15 6v15'],
  settings: ['M12 8a4 4 0 1 0 0 8a4 4 0 0 0 0-8ZM12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M19 5l-2 2M7 17l-2 2'],
  help: ['M12 3a9 9 0 1 0 0 18a9 9 0 0 0 0-18ZM9.5 9a2.5 2.5 0 1 1 4 2c-1 .7-1.5 1.2-1.5 3M12 18h.01'],
  eye: ['M2 12s4-6 10-6 10 6 10 6-4 6-10 6S2 12 2 12ZM12 9a3 3 0 1 0 0 6a3 3 0 0 0 0-6Z'],
  dot: ['M12 8a4 4 0 1 0 0 8a4 4 0 0 0 0-8'],
  terrain: ['M3 20h18M5 20l6-12 4 7 2-3 3 8'],
  life: ['M12 4a3 3 0 1 0 0 6a3 3 0 0 0 0-6ZM6 21c0-4 3-7 6-7s6 3 6 7'],
  nature: ['M13 2 5 14h6l-1 8 8-12h-6l1-8Z'],
  civ: ['M6 21V4M6 5h11l-2 4 2 4H6'],
  tools: ['M14 4a4 4 0 0 0-4 6L4 16l4 4 6-6a4 4 0 0 0 6-4l-3 2-2-2 2-3Z'],
  raise: ['M12 19V5M6 11l6-6 6 6M4 21h16'],
  lower: ['M12 5v14M6 13l6 6 6-6M4 3h16'],
  ocean: ['M3 9c3-2 5-2 8 0s5 2 8 0M3 14c3-2 5-2 8 0s5 2 8 0M3 19c3-2 5-2 8 0s5 2 8 0'],
  river: ['M7 3c0 5 8 5 8 10s-6 3-6 8'],
  mountain: ['M3 20h18M5 20l6-12 4 7 2-3 3 8'],
  grass: ['M12 21V9M8 21c0-5 2-8 4-10 2 2 4 5 4 10M6 21c0-3-1-6-3-8M18 21c0-3 1-6 3-8'],
  forest: ['M7 21v-8M7 13 3 16h8l-4-3ZM7 8 4 11h6L7 8ZM17 21v-5M17 16l-3 3h6l-3-3Z'],
  desert: ['M12 8a4 4 0 1 0 0 8a4 4 0 0 0 0-8ZM12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M19 5l-2 2M7 17l-2 2M5 21h14'],
  freeze: ['M12 2v20M4 7l16 10M20 7 4 17M8 4l4 3 4-3M8 20l4-3 4 3'],
  humans: ['M12 4a3 3 0 1 0 0 6a3 3 0 0 0 0-6ZM6 21c0-4 3-7 6-7s6 3 6 7'],
  animals: ['M12 13c-3 0-5 2-5 4 0 2 3 3 5 3s5-1 5-3c0-2-2-4-5-4ZM7 6a2 2 0 1 0 0 4 2 2 0 0 0 0-4ZM17 6a2 2 0 1 0 0 4 2 2 0 0 0 0-4ZM4 11a2 2 0 1 0 0 4 2 2 0 0 0 0-4ZM20 11a2 2 0 1 0 0 4 2 2 0 0 0 0-4Z'],
  trees: ['M7 21v-8M7 13 3 16h8l-4-3ZM7 8 4 11h6L7 8ZM17 21v-5M17 16l-3 3h6l-3-3Z'],
  vegetation: ['M12 21v-8M12 13c-4 0-7-3-7-7 4 0 7 3 7 7ZM12 13c4 0 7-3 7-7-4 0-7 3-7 7Z'],
  settlement: ['M3 11 12 4l9 7M5 10v10h14V10M10 20v-5h4v5'],
  rain: ['M7 16a4 4 0 0 1 .6-8A5 5 0 0 1 17 9a3.5 3.5 0 0 1 0 7H7ZM8 19l-1 2M12 19l-1 2M16 19l-1 2'],
  snow: ['M12 2v20M4 7l16 10M20 7 4 17M8 4l4 3 4-3M8 20l4-3 4 3'],
  drought: ['M12 8a3 3 0 1 0 0 6a3 3 0 0 0 0-6ZM12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M19 5l-2 2M7 17l-2 2M5 21h4l2-2 3 2 2-2h3'],
  lightning: ['M13 2 5 14h6l-1 8 8-12h-6l1-8Z'],
  wildfire: ['M12 2c2 5 6 6 6 11a6 6 0 1 1-12 0c0-3 2-5 4-7 0 3 1 4 2 4 0-3 0-5 0-8Z'],
  flood: ['M3 16c3-2 5-2 8 0s5 2 8 0M3 20c3-2 5-2 8 0s5 2 8 0M5 11V7h4v4M9 7l3-3 3 3v4H9V7Z'],
  earthquake: ['M3 6h7l3 4 3-3 5 5M3 12h5l3 4 4-2 6 4M8 20h8'],
  meteor: ['M4 4l8 8M2 9l5 5M8 2l5 5M14 12a3 3 0 1 0 0 6a3 3 0 0 0 0-6Z'],
  volcano: ['M3 21h18M7 21l5-12 5 12M10 9 8 4M12 8V3M14 9l3-5'],
  bless: ['M12 3l2.6 5.8 6.4.6-4.8 4.2 1.4 6.2L12 16.6 6.4 19.8l1.4-6.2L3 9.4l6.4-.6L12 3Z'],
  fertility: ['M12 21v-8M12 13c-4 0-7-3-7-7 4 0 7 3 7 7ZM12 13c4 0 7-3 7-7-4 0-7 3-7 7Z'],
  gift: ['M4 10h16v10H4V10ZM2 6h20v4H2V6ZM12 6v14M8 6a2 2 0 1 1 4 0a2 2 0 1 1 4 0'],
  peace: ['M12 21a9 9 0 1 0 0-18a9 9 0 0 0 0 18ZM8 12l3 3 5-6'],
  alliance: ['M4 12a4 4 0 1 0 8 0a4 4 0 1 0-8 0M12 12a4 4 0 1 0 8 0a4 4 0 1 0-8 0'],
  rebellion: ['M6 21V4M6 5h11l-2 4 2 4H6M15 3l4 4'],
  migration: ['M4 20h16M6 16l4-8 4 8M10 8h8M14 5l4 3-4 3'],
  technology: ['M12 8a4 4 0 1 0 0 8a4 4 0 0 0 0-8ZM12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M19 5l-2 2M7 17l-2 2'],
  erase: ['M4 20h16M8 16l8-8-4-4-8 8 4 4ZM12 8l4 4'],
  undo: ['M4 10h9a5 5 0 0 1 0 10H8M4 10l4-4M4 10l4 4'],
  medicine: ['M12 5v14M5 12h14'],
  military: ['M12 3l7 3v6c0 4-3 7-7 9-4-2-7-5-7-9V6l7-3Z'],
  governance: ['M3 8l9-4 9 4H3ZM5 20h14M6 10v10M10 10v10M14 10v10M18 10v10'],
  scout: ['M12 4a2.4 2.4 0 1 0 0 4.8a2.4 2.4 0 0 0 0-4.8ZM8 21c0-4 2-7 4-7s4 3 4 7M17 3v18M17 4l4 2-4 2'],
  warriors: ['M12 4a2.4 2.4 0 1 0 0 4.8a2.4 2.4 0 0 0 0-4.8ZM7 21c0-4 2-7 5-7s5 3 5 7M19 3v18M19 3l2 3-2 2M5 11l5 5M10 11l-5 5'],
  settlers: ['M3 15h13v-3l-3-3H6L3 12v3ZM7 18a2 2 0 1 0 0-4a2 2 0 0 0 0 4ZM14 18a2 2 0 1 0 0-4a2 2 0 0 0 0 4ZM6 9c1-3 6-3 7 0M18 6a2.2 2.2 0 1 0 0 4.4a2.2 2.2 0 0 0 0-4.4ZM16 21c0-3 1-5 2-5s2 2 2 5'],
};

function icon(name, size = 18) {
  const paths = ICONS[name] || ICONS.dot;
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.7');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  for (const d of paths) {
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('d', d);
    svg.append(path);
  }
  return svg;
}

function ic(name, size = 18) {
  const wrap = h('span', { class: 'pc-ic' });
  wrap.append(icon(name, size));
  return wrap;
}

// MARK: - Persistent data and the current world

function rollSeed() {
  try {
    if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
      const buffer = new Uint32Array(1);
      crypto.getRandomValues(buffer);
      return buffer[0].toString(36).toUpperCase();
    }
  } catch {
    // Fall through to Math.random.
  }
  return Math.random().toString(36).slice(2, 9).toUpperCase();
}

const WORLD_PREFIX = ['Aster', 'Verdant', 'Amber', 'Quiet', 'Far', 'Sunken', 'Bright', 'Hollow', 'Iron', 'Gentle', 'Wild', 'Old', 'Moss', 'Gilded', 'Glass', 'Raven'];
const WORLD_SUFFIX = ['Reach', 'Expanse', 'Haven', 'Frontier', 'World', 'Shores', 'Vale', 'Cradle', 'Sea', 'Land', 'Span', 'Hearth'];
function defaultWorldName(seed, type) {
  const text = String(seed || '');
  let hash = 0;
  for (let i = 0; i < text.length; i += 1) hash = (hash * 31 + text.charCodeAt(i)) >>> 0;
  return `${WORLD_PREFIX[hash % WORLD_PREFIX.length]} ${WORLD_SUFFIX[(hash >>> 5) % WORLD_SUFFIX.length]}`;
}

function createCampaign(options = {}) {
  const next = createCampaignWorld({
    seed: options.seed == null || options.seed === '' ? rollSeed() : options.seed,
    size: [64, 96, 128, 192, 256].includes(Number(options.size)) ? Number(options.size) : 128,
    type: options.type || 'continents',
    rivals: Number.isFinite(Number(options.rivals)) ? Number(options.rivals) : 2,
    name: options.name || undefined,
    nation: options.nation,
    difficulty: options.difficulty,
    locale: t.locale,
  });
  const kingdom = playerKingdom(next);
  if (kingdom?.name) next.name = kingdom.name;
  return next;
}

/** The last choice, or a familiar first one: Korea on Korean devices, Rome elsewhere. */
function defaultNation() {
  if (NATION_KEYS.includes(settings.nation)) return settings.nation;
  return host.region === 'KR' || t.locale === 'ko' ? 'korea' : 'rome';
}

const store = await openStore({ schema: 2, keys: ['settings', 'worlds', 'autosave', 'campaignAutosave'] });
let settings = { ...DEFAULT_SETTINGS, ...(await store.get('settings') || {}) };
settings.speed = SPEEDS.some((entry) => entry.value === settings.speed) ? settings.speed : 1;
settings.overlay = OVERLAY_IDS.includes(settings.overlay) ? settings.overlay : 'natural';
settings.brush = [1, 3, 5, 7].includes(settings.brush) ? settings.brush : 3;
settings.category = CATEGORY_ORDER.includes(settings.category) ? settings.category : 'terrain';
settings.historyInterval = [15, 30, 90, 360].includes(settings.historyInterval) ? settings.historyInterval : 30;
settings.paused = false;
settings.camera = validateCamera(settings.camera);
settings.lastMode = settings.lastMode === 'lead' ? 'lead' : 'sandbox';
settings.seenCampaignIntro = Boolean(settings.seenCampaignIntro);
settings.guideSeen = Array.isArray(settings.guideSeen) ? settings.guideSeen : [];
let savedWorlds = await store.get('worlds');
if (!Array.isArray(savedWorlds)) savedWorlds = [];
savedWorlds = savedWorlds.filter((entry) => entry && entry.payload && entry.payload.format).slice(0, MAX_SAVED_WORLDS);
settings.difficulty = Object.hasOwn(DIFFICULTIES, settings.difficulty || '') ? settings.difficulty : 'normal';
let world = null;
let firstRun = false;
// While the first nation picker is open the world behind it is only a backdrop.
let choosingNation = false;
let loadedAutosave = null;
let campaignSaveTurn = 0;
let sandboxSaveAvailable = false;
let sandboxSaveMeta = null;
let campaignIntroEligible = false;

const storedCampaign = await store.get('campaignAutosave');
let storedSandbox = await store.get('autosave');
let campaignLoaded = null;
let sandboxLoaded = null;
if (storedCampaign && storedCampaign.format) {
  try {
    const loaded = deserializeWorld(storedCampaign);
    if (isLead(loaded.world)) campaignLoaded = { loaded, payload: storedCampaign };
  } catch (error) {
    console.warn('Pocket Civilization: campaign autosave could not be loaded', error);
  }
}
if (storedSandbox && storedSandbox.format) {
  try {
    const loaded = deserializeWorld(storedSandbox);
    if (isLead(loaded.world)) {
      // Development builds stored campaigns in the sandbox autosave slot; move it once (safe to rerun).
      if (!campaignLoaded) {
        await store.set('campaignAutosave', storedSandbox);
        campaignLoaded = { loaded, payload: storedSandbox, migrated: true };
      }
      await store.delete('autosave');
      storedSandbox = null;
    } else {
      sandboxLoaded = { loaded, payload: storedSandbox };
    }
  } catch (error) {
    console.warn('Pocket Civilization: autosave could not be loaded', error);
  }
}
const preferLead = settings.lastMode === 'lead';
const chosen = preferLead ? (campaignLoaded || sandboxLoaded) : (sandboxLoaded || campaignLoaded);
campaignSaveTurn = campaignLoaded?.loaded?.world?.campaign?.turn || 0;
sandboxSaveAvailable = Boolean(sandboxLoaded);
sandboxSaveMeta = sandboxLoaded?.loaded?.meta || null;
if (chosen) {
  world = chosen.loaded.world;
  loadedAutosave = chosen.loaded;
  if (chosen.payload.meta?.settings) applySavedSettings(chosen.payload.meta.settings);
  settings.lastMode = isLead(world) ? 'lead' : 'sandbox';
}
if (!world) {
  // A fresh install opens straight into the turn-based campaign.
  world = createCampaign({ seed: rollSeed(), size: 128, type: 'continents', rivals: 2, nation: defaultNation() });
  firstRun = true;
  settings.lastMode = 'lead';
}
campaignIntroEligible = Boolean(loadedAutosave && !isLead(world) && !settings.seenCampaignIntro);
if (world) world.historyInterval = [15, 30, 90, 360].includes(settings.historyInterval) ? settings.historyInterval : 30;
let state = {
  tool: null,
  category: settings.category,
  trayOpen: false,
  speed: settings.speed,
  paused: false,
  overlay: settings.overlay,
  brush: settings.brush,
  animalKind: settings.animalKind || 'deer',
  chronicleFilter: 'all',
  lastInteractionAt: performance.now(),
};
let lastAutoSavedAt = loadedAutosave?.meta?.savedAt || '';
let lastThumbnailAt = 0;
let thumbnailCache = loadedAutosave?.meta?.thumbnail || null;
let autosaveQueue = Promise.resolve();
let lastUiMs = 0;
let lastSheetMs = 0;
let sheetRefresh = null;
let activeDialog = null;
let activeDialogClose = null;
let cameraFlight = null;
let seenCompleted = new Set(Object.keys(world.challenges?.completed || {}));
let lastTickerText = '';
let lastLegendSignature = '';
let lastTraySignature = '';
let villageGuideOpen = false;
let settingsSaveTimer = 0;
let introShown = settings.seenIntro;
let mounted = false;

function validateCamera(value) {
  if (!value || typeof value !== 'object') return null;
  const x = Number(value.x);
  const y = Number(value.y);
  const zoom = Number(value.zoom);
  if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(zoom) || zoom <= 0) return null;
  return { x, y, zoom };
}

function applySavedSettings(raw) {
  if (!raw || typeof raw !== 'object') return;
  const restored = { ...DEFAULT_SETTINGS, ...raw };
  restored.speed = SPEEDS.some((entry) => entry.value === restored.speed) ? restored.speed : 1;
  restored.overlay = OVERLAY_IDS.includes(restored.overlay) ? restored.overlay : 'natural';
  restored.brush = [1, 3, 5, 7].includes(restored.brush) ? restored.brush : 3;
  restored.category = CATEGORY_ORDER.includes(restored.category) ? restored.category : 'terrain';
  restored.historyInterval = [15, 30, 90, 360].includes(restored.historyInterval) ? restored.historyInterval : 30;
  restored.camera = validateCamera(restored.camera);
  const seenIntro = settings.seenIntro;
  const seenCampaignIntro = settings.seenCampaignIntro || Boolean(raw.seenCampaignIntro);
  const { lastMode, guideSeen, guideOff } = settings;
  settings = {
    ...settings,
    ...restored,
    paused: false,
    seenIntro,
    seenCampaignIntro,
    lastMode,
    guideSeen,
    guideOff,
  };
}

const BANNER_SYMBOLS = ['✦', '▲', '●', '◆', '☀', '☾', '✚', '⌂'];

function bannerStyle(banner, color) {
  const pattern = Number.isInteger(banner?.pattern) ? banner.pattern : 0;
  const light = 'rgba(255,248,224,0.42)';
  const dark = 'rgba(20,30,28,0.22)';
  const patterns = [
    'none',
    `repeating-linear-gradient(90deg, ${light} 0 4px, transparent 4px 9px)`,
    `repeating-linear-gradient(0deg, ${dark} 0 3px, transparent 3px 8px)`,
    `repeating-linear-gradient(135deg, ${light} 0 3px, transparent 3px 9px)`,
    `linear-gradient(90deg, transparent 48%, ${light} 48% 52%, transparent 52%), linear-gradient(0deg, transparent 48%, ${light} 48% 52%, transparent 52%)`,
    `radial-gradient(circle at 6px 6px, ${light} 0 2px, transparent 2px)`,
  ];
  const base = color || '#c8873c';
  return `background-color:${base};color:${symbolColor(base)};background-image:${patterns[pattern % patterns.length]};background-size:12px 12px;`;
}

function bannerGlyph(banner) {
  return BANNER_SYMBOLS[(Number.isInteger(banner?.symbol) ? banner.symbol : 0) % BANNER_SYMBOLS.length];
}

// MARK: - Shell

const root = document.getElementById('app');
root.classList.add('pc-root');
let canvas;
let stage;
let renderer;
let controller;
const ui = {};
let fileInput;
let campaignUi = null;

function buildShell() {
  canvas = h('canvas', {
    id: 'pc-world',
    class: 'pc-canvas',
    tabindex: '0',
    role: 'application',
    'aria-label': t('title'),
  });
  const menuButton = h('button', {
    type: 'button', class: 'pc-icon-btn pc-menu', 'aria-label': t('menu'), title: t('menu'),
    onclick: openMenu,
  }, ic('menu', 20));
  const worldName = h('button', {
    type: 'button', class: 'pc-worldname', 'aria-label': t('saves'), onclick: openSaves,
  }, h('span', { class: 'pc-kicker' }, t('title')), h('strong', {}, world.name));
  const overlayButton = h('button', {
    type: 'button', class: 'pc-icon-btn pc-overlay-btn', 'aria-label': t('overlay'), title: t('overlay'),
    onclick: openOverlays,
  }, ic('overlay', 20));
  const stats = h('div', { class: 'pc-stats' },
    statChip('people', openStats),
    statChip('settlements', openStats),
    statChip('kingdoms', openChallenges),
  );
  const top = h('header', { class: 'pc-top' },
    h('div', { class: 'pc-top-row' }, menuButton, worldName, overlayButton),
    h('div', { class: 'pc-top-row pc-top-info' },
      h('div', { class: 'pc-clock' }, h('span', { class: 'pc-season' }), h('span', { class: 'pc-year' }), h('span', { class: 'pc-era' })),
      stats,
    ),
  );
  const sceneBadge = h('button', { type: 'button', class: 'pc-scenario-badge', onclick: openScenarios }, ic('scenario', 14), h('span', { class: 'pc-scenario-name' }));

  const legend = h('div', { class: 'pc-legend', hidden: true });

  const tray = h('section', { class: 'pc-tray', 'aria-label': t('tools'), hidden: true });

  const ticker = h('button', {
    type: 'button', class: 'pc-ticker', onclick: () => openChronicle(),
  }, h('span', { class: 'pc-ticker-dot' }), h('span', { class: 'pc-ticker-text' }, t('noEvents')));

  const simbar = h('div', { class: 'pc-simbar' },
    h('button', { type: 'button', class: 'pc-pause', 'aria-label': t('pause'), title: t('pause'), onclick: togglePause }, ic('pause', 18)),
    h('div', { class: 'pc-speeds', role: 'group', 'aria-label': t('speed') },
      ...SPEEDS.map((entry) => speedButton(entry)),
    ),
    h('button', { type: 'button', class: 'pc-icon-btn pc-fit', 'aria-label': t('fit'), title: t('fit'), onclick: () => controller.fit() }, ic('fit', 18)),
  );

  const dock = h('nav', { class: 'pc-dock', 'aria-label': t('tools') },
    h('button', {
      type: 'button', class: 'pc-dock-btn pc-dock-inspect', 'data-category': 'inspect',
      onclick: () => { setTool(null); state.trayOpen = false; paintChrome(); },
    }, ic('inspect', 20), h('span', {}, t('inspect'))),
    ...CATEGORY_ORDER.map((category) => h('button', {
      type: 'button', class: 'pc-dock-btn pc-cat', 'data-category': category,
      onclick: () => chooseCategory(category),
    }, ic(category === 'civ' ? 'civ' : CATEGORY_ICONS[category], 20), h('span', {}, t(category === 'civ' ? 'civilization' : category)))),
  );

  ui.village = villagePanel();
  const bottom = h('div', { class: 'pc-bottom' }, ui.village, legend, tray, ticker, simbar, dock);
  const hint = h('div', { class: 'pc-hint', role: 'status' });
  const campaignIntro = h('div', {
    class: 'pc-campaign-intro', hidden: true, role: 'region', 'aria-label': t('campaign.hintIntro'),
  },
    h('button', {
      type: 'button', class: 'pc-campaign-intro-main',
      onclick: () => dismissCampaignIntro(true),
    }, h('span', { class: 'pc-campaign-intro-text' }, t('campaign.hintIntro'))),
    h('button', {
      type: 'button', class: 'pc-campaign-intro-close',
      'aria-label': t('close'), title: t('close'),
      onclick: () => dismissCampaignIntro(false),
    }, ic('close', 16)),
  );
  const eraseStatus = h('div', { class: 'pc-sr-only pc-erase-status', role: 'status', 'aria-live': 'polite', 'aria-atomic': 'true' });
  stage = h('div', { class: 'pc-stage' }, canvas, h('div', { class: 'pc-vignette' }), top, sceneBadge, bottom, hint, campaignIntro, eraseStatus);
  render(root, stage);

  ui.menuButton = menuButton;
  ui.worldName = worldName;
  ui.overlayButton = overlayButton;
  ui.top = top;
  ui.bottom = bottom;
  ui.stats = stats;
  ui.clock = top.querySelector('.pc-clock');
  ui.season = top.querySelector('.pc-season');
  ui.year = top.querySelector('.pc-year');
  ui.era = top.querySelector('.pc-era');
  ui.scenarioBadge = sceneBadge;
  ui.legend = legend;
  ui.tray = tray;
  ui.ticker = ticker;
  ui.tickerText = ticker.querySelector('.pc-ticker-text');
  ui.tickerDot = ticker.querySelector('.pc-ticker-dot');
  ui.simbar = simbar;
  ui.pause = simbar.querySelector('.pc-pause');
  ui.dock = dock;
  ui.hint = hint;
  ui.campaignIntro = campaignIntro;
  ui.eraseStatus = eraseStatus;
  ui.statPeople = stats.querySelector('[data-stat="people"] strong');
  ui.statSettlements = stats.querySelector('[data-stat="settlements"] strong');
  ui.statKingdoms = stats.querySelector('[data-stat="kingdoms"] strong');
  ui.statPeopleChip = stats.querySelector('[data-stat="people"]');
  ui.statSettlementsChip = stats.querySelector('[data-stat="settlements"]');
  ui.statKingdomsChip = stats.querySelector('[data-stat="kingdoms"]');
  ui.speedButtons = [...simbar.querySelectorAll('[data-speed]')];

  fileInput = h('input', {
    type: 'file', accept: '.json,application/json', class: 'pc-file-input',
    'aria-hidden': 'true', tabindex: '-1',
    onchange: (event) => importFile(event.target.files?.[0]),
  });
  document.body.append(fileInput);

  const resize = () => {
    if (!stage || !renderer) return;
    const width = stage.clientWidth;
    const height = stage.clientHeight;
    const camera = renderer.getCamera();
    renderer.resize(width, height);
    syncViewInsets();
    renderer.setCamera(camera);
    if (canvas.width && canvas.height) paintChrome();
  };
  if (typeof ResizeObserver !== 'undefined') {
    const observer = new ResizeObserver(() => resize());
    observer.observe(stage);
    // Panel height changes only re-measure insets; they must never re-clamp or
    // re-target the camera, otherwise opening the tray could make the map jump.
    const panelObserver = new ResizeObserver(() => syncViewInsets());
    if (ui.bottom) panelObserver.observe(ui.bottom);
    if (ui.top) panelObserver.observe(ui.top);
  }
  window.addEventListener('resize', resize);
  window.addEventListener('keydown', onKeyDown);
  const hideForSave = () => {
    if (world?.mode === 'lead') {
      try {
        campaignUi?.finishImmediately();
      } catch (error) {
        console.warn('Pocket Civilization: could not finish the turn on hide', error);
      }
    }
    saveAutosave(true);
    persistSettings();
  };
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') hideForSave();
  });
  window.addEventListener('pagehide', hideForSave);
}

let hintTimer;

function syncCampaignIntro() {
  if (!ui.campaignIntro) return;
  const show = campaignIntroEligible && !isLead(world) && !settings.seenCampaignIntro;
  ui.campaignIntro.hidden = !show;
  if (show && ui.hint) ui.hint.hidden = true;
}

function dismissCampaignIntro(openSheetAfter = false) {
  settings.seenCampaignIntro = true;
  campaignIntroEligible = false;
  persistSettings();
  syncCampaignIntro();
  if (openSheetAfter) {
    closeSheet();
    openNewCampaignSheet();
  }
}

function statChip(kind, onclick) {
  const iconName = kind === 'people' ? 'humans' : kind === 'settlements' ? 'settlement' : 'civ';
  return h('button', { type: 'button', class: 'pc-stat', 'data-stat': kind, onclick, 'aria-label': t(kind) },
    h('span', { class: 'pc-stat-icon' }, ic(iconName, 14)),
    h('strong', {}, '0'),
    h('span', { class: 'pc-stat-label' }, t(kind)),
  );
}

function speedButton(entry) {
  return h('button', {
    type: 'button', class: 'pc-speed', 'data-speed': entry.value, 'aria-pressed': 'false',
    onclick: () => setSpeed(entry.value),
  }, t(entry.key));
}

// MARK: - Camera and simulation

function makeController() {
  controller = new MapController(canvas, renderer, {
    onTap: (x, y) => handleMapTap(x, y),
    onPaintStart: (x, y) => beginPaint(x, y),
    onPaintMove: (x, y) => continuePaint(x, y),
    onPaintEnd: (reason) => endPaint(reason),
    onCameraChange: (camera) => {
      settings.camera = camera;
      saveSettingsSoon();
    },
    onInteract: () => {
      state.lastInteractionAt = performance.now();
      cameraFlight = null;
    },
    onHover: () => {},
  });
  controller.setBrush(state.brush);
}

function installWorld(nextWorld, options = {}) {
  if (!nextWorld) return;
  campaignIntroEligible = Boolean(options.campaignIntro && !isLead(nextWorld) && !settings.seenCampaignIntro);
  world = nextWorld;
  if (!world.name) world.name = defaultWorldName(world.seedText || world.seed, world.type);
  if (!world.maps) world.maps = null;
  if (!world.undoStack) world.undoStack = [];
  if (!world.effects) world.effects = [];
  if (!world.fires) world.fires = [];
  if (!world.challenges) world.challenges = { completed: {}, peaceStartTick: 0, disasterRecovery: null };
  world.revision.heatStamp = 0;
  world.historyInterval = [15, 30, 90, 360].includes(settings.historyInterval) ? settings.historyInterval : 30;
  recordHistory(world, true);
  if (!world.history.length) recordHistory(world, true);
  seenCompleted = new Set(Object.keys(world.challenges.completed || {}));
  state.tool = null;
  state.trayOpen = false;
  settings.category = 'terrain';
  state.category = 'terrain';
  settings.overlay = OVERLAY_IDS.includes(settings.overlay) ? settings.overlay : 'natural';
  state.overlay = settings.overlay;
  state.brush = [1, 3, 5, 7].includes(settings.brush) ? settings.brush : 3;
  settings.brush = state.brush;
  state.speed = SPEEDS.some((entry) => entry.value === settings.speed) ? settings.speed : 1;
  state.paused = false;
  painting = false;
  paintingPower = null;
  eraseGesture = null;
  eraseStatusText = '';
  renderer.eraseOverlay = null;
  if (ui.eraseStatus) ui.eraseStatus.textContent = '';
  if (ui.hint) ui.hint.removeAttribute('aria-live');
  if (ui.trayStatusText) ui.trayStatusText.textContent = trayStatusMessage();
  renderer.setWorld(world);
  renderer.showLabels = settings.showLabels !== false;
  renderer.reducedMotion = Boolean(settings.reduceMotion);
  renderer.setOverlay(state.overlay);
  controller.setTool(null);
  renderer.setTool(null);
  controller.setBrush(state.brush);
  closeSheet(false);
  campaignUi?.attach(world);
  lastTickerText = '';
  lastLegendSignature = '';
  lastTraySignature = '';
  ui.worldName.replaceChildren(h('span', { class: 'pc-kicker' }, t('title')), h('strong', {}, world.name));
  // Refresh the HUD panels first so camera limits use the real post-install insets.
  paintChrome(true);
  const camera = options.freshView ? null : validateCamera(options.camera !== undefined ? options.camera : settings.camera);
  if (camera) {
    renderer.setCamera(camera);
  } else if (options.fit) {
    renderer.fitWorld();
  } else {
    focusInitial();
  }
  settings.camera = renderer.getCamera();
  paintChrome();
  renderer.render(performance.now());
  saveSettingsSoon();
  if (!options.silent) saveAutosave(true);
}

function villagePanel() {
  const buttons = ['settlement', 'human'].map((type) => {
    const portrait = h('canvas', { width: 40, height: 40, 'aria-hidden': 'true' });
    const name = h('strong');
    const details = h('small');
    const button = h('button', {
      type: 'button',
      onclick: () => {
        const entity = world.maps[type === 'settlement' ? 'settlements' : 'humans'].get(Number(button.dataset.id));
        if (!entity?.alive) return;
        flyTo(entity.x, entity.y + 3, 26);
        openSelection({ type, id: entity.id });
      },
    }, portrait, h('span', {}, name, details));
    ui[type + 'Link'] = (entity, note) => {
      button.hidden = !entity;
      if (!entity) return;
      const art = artVersion();
      const uniform = type === 'human' ? (world.maps.kingdoms.get(entity.kingdomId)?.color || null) : null;
      const portraitKey = type === 'human' ? villagerPortraitKey(entity, uniform, art) : null;
      const artChanged = button.dataset.art !== String(art);
      const lookChanged = type === 'human' && button.dataset.portrait !== portraitKey;
      if (button.dataset.id !== String(entity.id) || artChanged || lookChanged) {
        button.dataset.id = entity.id;
        button.dataset.art = String(art);
        if (type === 'human') button.dataset.portrait = portraitKey;
        const ctx = portrait.getContext('2d');
        ctx.clearRect(0, 0, 40, 40);
        if (type === 'human') {
          drawVillagerPortrait(ctx, entity, 20, 36, 34, uniform);
        } else {
          drawHomestead(ctx, 'house', 21, 21, 37);
        }
      }
      if (name.textContent === entity.name && details.textContent === note) return;
      name.textContent = entity.name;
      details.textContent = note;
      button.setAttribute('aria-label', `${t(type === 'human' ? 'meet' : 'visit')} · ${entity.name} · ${note}`);
    };
    return button;
  });
  const note = h('p', { class: 'pc-village-note', hidden: true }, t('villageLife'));
  const guideButton = h('button', {
    type: 'button',
    class: 'pc-village-guide-btn',
    'aria-expanded': 'false',
    'aria-label': t('villageGuideShow'),
    title: t('villageGuideShow'),
    onclick: () => {
      villageGuideOpen = !villageGuideOpen;
      note.hidden = !villageGuideOpen;
      guideButton.setAttribute('aria-expanded', String(villageGuideOpen));
      const label = t(villageGuideOpen ? 'villageGuideHide' : 'villageGuideShow');
      guideButton.setAttribute('aria-label', label);
      guideButton.title = label;
      guideButton.replaceChildren(ic(villageGuideOpen ? 'close' : 'help', 15));
      syncViewInsets();
    },
  }, ic('help', 15));
  ui.villageNote = note;
  ui.villageGuideButton = guideButton;
  const cards = h('div', { class: 'pc-village-cards' }, ...buttons);
  return h('section', { class: 'pc-village', hidden: true }, note, h('div', { class: 'pc-village-row' }, cards, guideButton));
}

function updateVillage() {
  const village = ui.village;
  if (state.trayOpen || state.tool || state.overlay !== 'natural') {
    village.hidden = true;
    return;
  }
  const camera = renderer.camera;
  let nearest = Infinity;
  let town;
  for (const candidate of world.settlements) {
    if (!candidate.alive) continue;
    if (isLead(world) && (!isKingdomKnown(candidate.kingdomId) || !isExplored(world, candidate.x, candidate.y))) continue;
    const distance = Math.hypot(candidate.x - camera.x, candidate.y - camera.y);
    if (distance < nearest) {
      nearest = distance;
      town = candidate;
    }
  }
  if (!town) {
    const settler = world.humans.find((human) => human.alive);
    village.hidden = !settler;
    if (settler) {
      ui.villageNote.textContent = t('nomads');
      ui.settlementLink(null);
      ui.humanLink(settler, t(`activity.${activityKey(settler)}`));
    }
    return;
  }
  village.hidden = false;
  if (ui.villageNote.textContent !== t('villageLife')) ui.villageNote.textContent = t('villageLife');
  const person = world.humans.find((human) => human.alive && human.homeId === town.id && human.occupation !== 'leader')
    || world.maps.humans.get(town.leaderId);
  ui.settlementLink(town, t('supplies', { people: town.population, food: Math.floor(town.resources.food) }));
  ui.humanLink(person?.alive ? person : null, person ? t(`activity.${activityKey(person)}`) : '');
}

function focusInitial() {
  const settlement = world.settlements.find((candidate) => candidate.alive && candidate.capital)
    || world.settlements.find((candidate) => candidate.alive);
  if (settlement) {
    renderer.centerOn(settlement.x, settlement.y + 1.2, 26);
    return;
  }
  const humans = livingHumans(world);
  if (humans.length) {
    renderer.centerOn(humans[0].x, humans[0].y + 1.2, 22);
    return;
  }
  renderer.centerOn(world.size / 2, world.size / 2, Math.max(renderer.minZoom() * 1.15, 4));
}

/** Measures the real top/bottom HUD panels so the camera uses the visible map area. */
function syncViewInsets() {
  if (!stage || !renderer) return;
  const stageRect = stage.getBoundingClientRect();
  if (!stageRect.height) return;
  const topRect = ui.top?.getBoundingClientRect();
  const bottomRect = ui.bottom?.getBoundingClientRect();
  const badgeRect = ui.scenarioBadge && !ui.scenarioBadge.hidden ? ui.scenarioBadge.getBoundingClientRect() : null;
  const unitRect = document.querySelector('.pc-camp-units:not([hidden])')?.getBoundingClientRect();
  let top = topRect ? Math.max(0, Math.round(topRect.bottom - stageRect.top)) : 0;
  if (badgeRect) top = Math.max(top, Math.round(badgeRect.bottom - stageRect.top));
  let bottomPage = bottomRect ? bottomRect.top : null;
  if (unitRect && unitRect.height > 0) bottomPage = bottomPage == null ? unitRect.top : Math.min(bottomPage, unitRect.top);
  const bottom = bottomPage == null ? 0 : Math.max(0, Math.round(stageRect.bottom - bottomPage));
  renderer.setViewInsets({ top, bottom });
}

function setSpeed(value) {
  if (!SPEEDS.some((entry) => entry.value === value)) return;
  state.speed = value;
  state.paused = false;
  settings.speed = value;
  saveSettingsSoon();
  paintChrome();
}

function togglePause() {
  state.paused = !state.paused;
  paintChrome();
}

let lastFrame = performance.now();
let accumulator = 0;
let lastAutosaveCheck = performance.now();

function updateHud() {
  paintChrome();
  const completed = world.challenges?.completed || {};
  for (const key of Object.keys(completed)) {
    if (seenCompleted.has(key)) continue;
    seenCompleted.add(key);
    const title = t(`challenge.${key}.title`);
    toast(t('event.challenge', { challenge: title }));
  }
}

function frame(now) {
  if (!mounted) return;
  const delta = Math.min(220, now - lastFrame);
  lastFrame = now;
  // Holding the eraser freezes simulation time without touching pause/speed;
  // the held interval is dropped, never replayed as a catch-up burst.
  if (!state.paused && world && world.mode !== 'lead' && !eraseGesture) {
    accumulator += (delta / 1000) * (SPEED_TPS[state.speed] || 4);
    const steps = Math.min(6, Math.floor(accumulator));
    if (steps > 0) {
      accumulator -= steps;
      try {
        for (let i = 0; i < steps; i += 1) stepWorld(world);
      } catch (error) {
        console.error('Pocket Civilization simulation error', error);
        state.paused = true;
        accumulator = 0;
        toast(t('feedback.unknownPower'));
        paintChrome();
      }
    } else if (accumulator > 3) {
      accumulator = 0;
    }
  } else {
    accumulator = 0;
  }
  updateCameraFlight(now);
  try {
    renderer.render(now);
  } catch (error) {
    console.error('Pocket Civilization render error', error);
  }
  if (now - lastUiMs > 220) {
    lastUiMs = now;
    updateHud();
  }
  if (now - lastSheetMs > 1000 && sheetRefresh) {
    lastSheetMs = now;
    try {
      sheetRefresh();
    } catch {
      // A closed or rebuilding sheet can race a simulation tick; the next tick retries.
    }
  }
  if (settings.autoSave && now - lastAutosaveCheck > AUTOSAVE_MS) {
    lastAutosaveCheck = now;
    saveAutosave();
  }
  updateAutoCamera(now);
  requestAnimationFrame(frame);
}

function updateCameraFlight(now) {
  if (!cameraFlight) return;
  const progress = Math.min(1, (now - cameraFlight.start) / cameraFlight.duration);
  const eased = progress < 0.5 ? 4 * progress ** 3 : 1 - (-2 * progress + 2) ** 3 / 2;
  const from = cameraFlight.from;
  const to = cameraFlight.to;
  const camera = {
    x: from.x + (to.x - from.x) * eased,
    y: from.y + (to.y - from.y) * eased,
    zoom: from.zoom + (to.zoom - from.zoom) * eased,
  };
  renderer.setCamera(camera);
  settings.camera = renderer.getCamera();
  if (progress >= 1) {
    cameraFlight = null;
    saveSettingsSoon();
  }
}

function stopCameraFlight() {
  cameraFlight = null;
}

function flyTo(x, y, zoom = null) {
  const targetZoom = zoom || Math.max(renderer.camera.zoom, renderer.minZoom() * 2.4);
  const to = {
    x: Math.max(0, Math.min(world.size, x)),
    y: Math.max(0, Math.min(world.size, y)),
    zoom: Math.max(renderer.minZoom() * 0.85, Math.min(renderer.maxZoom(), targetZoom)),
  };
  if (settings.reduceMotion) {
    renderer.centerOn(to.x, to.y, to.zoom);
    return;
  }
  cameraFlight = {
    from: renderer.getCamera(),
    to,
    start: performance.now(),
    duration: 780,
  };
}

function updateAutoCamera(now) {
  if (!settings.autoCamera || world.mode !== 'observe' || activeDialog) return;
  if (now - state.lastInteractionAt < 16000) return;
  if (now - (state.lastAutoFocus || 0) < 14000) return;
  state.lastAutoFocus = now;
  const interesting = [...world.events].reverse().find((event) => event.x != null && event.severity >= 2 && world.tick - event.tick < YEAR * 20);
  if (interesting) {
    flyTo(interesting.x, interesting.y, Math.max(renderer.minZoom() * 2.4, 7));
    return;
  }
  const settlements = world.settlements.filter((settlement) => settlement.alive).sort((a, b) => b.population - a.population);
  if (settlements.length) {
    flyTo(settlements[0].x, settlements[0].y, Math.max(renderer.minZoom() * 2.2, 7));
  }
}

// MARK: - HUD, ticker, legend

function paintChrome(force = false) {
  stage.classList.toggle('pc-tool-active', Boolean(state.tool));
  const year = yearOf(world.tick);
  const season = seasonOf(world.tick);
  const people = livingHumans(world).length;
  const settlements = world.settlements.filter((settlement) => settlement.alive).length;
  const kingdoms = activeKingdoms(world).length;
  if (isLead(world)) {
    // The campaign HUD shows the turn line under the civilization name; the
    // sandbox clock stays out of the DOM so hidden chrome text cannot leak.
    ui.season.textContent = '';
    ui.year.textContent = '';
    ui.era.textContent = '';
  } else {
    ui.season.textContent = t(`season.${['spring', 'summer', 'autumn', 'winter'][season]}`);
    ui.year.textContent = t('worldYear', { year });
    if (world.mode === 'observe') {
      ui.era.textContent = t('observe');
    } else {
      ui.era.textContent = t(`eraShort.${worldEraName(world)}`);
    }
  }
  if (ui.statPeople) ui.statPeople.textContent = formatPopulation(people);
  if (ui.statSettlements) ui.statSettlements.textContent = number(settlements);
  if (ui.statKingdoms) ui.statKingdoms.textContent = number(kingdoms);
  if (ui.statPeopleChip) ui.statPeopleChip.setAttribute('aria-label', `${t('people')}: ${number(people)}`);
  if (ui.statSettlementsChip) ui.statSettlementsChip.setAttribute('aria-label', `${t('settlements')}: ${number(settlements)}`);
  if (ui.statKingdomsChip) ui.statKingdomsChip.setAttribute('aria-label', `${t('kingdoms')}: ${number(kingdoms)}`);
  ui.pause.replaceChildren(ic(state.paused ? 'play' : 'pause', 18));
  ui.pause.setAttribute('aria-label', state.paused ? t('resume') : t('pause'));
  ui.pause.title = state.paused ? t('resume') : t('pause');
  for (const button of ui.speedButtons) {
    const active = Number(button.dataset.speed) === state.speed && !state.paused;
    button.setAttribute('aria-pressed', active ? 'true' : 'false');
    button.classList.toggle('active', active);
  }
  ui.dock.querySelectorAll('.pc-cat').forEach((button) => {
    button.classList.toggle('active', state.trayOpen && button.dataset.category === state.category);
    button.setAttribute('aria-expanded', state.trayOpen && button.dataset.category === state.category ? 'true' : 'false');
  });
  const inspectButton = ui.dock.querySelector('.pc-dock-inspect');
  inspectButton.classList.toggle('active', !state.tool);
  inspectButton.setAttribute('aria-pressed', !state.tool ? 'true' : 'false');
  const scenarioName = world.scenarioId ? scenarioNameFor(world.scenarioId) : '';
  const showScenarioBadge = Boolean(scenarioName) && world.name !== scenarioName;
  if (showScenarioBadge) {
    ui.scenarioBadge.hidden = false;
    ui.scenarioBadge.querySelector('.pc-scenario-name').textContent = scenarioName;
  } else {
    ui.scenarioBadge.hidden = true;
  }
  const trayState = `${state.trayOpen}|${state.category}|${state.tool}|${state.brush}|${state.animalKind}|${canUndo(world)}|${world.undoStack.length}`;
  if (force || trayState !== lastTraySignature) paintTray();
  paintTicker();
  paintLegend();
  updateVillage();
  // Hint stays for tools/empty maps; analytical overlays use the legend instead
  // of floating a second panel over the map.
  ui.hint.hidden = !state.tool && (state.overlay !== 'natural' || !ui.village.hidden);
  syncCampaignIntro();
  if (!ui.campaignIntro.hidden) ui.hint.hidden = true;
  const hint = state.tool ? t(`power.${state.tool}`) : t(people ? 'tapToInspect' : 'emptyMap');
  const eraseText = eraseGesture ? eraseAnnouncementText() : '';
  const hintText = state.tool
    ? (eraseText || `${hint} · ${DRAG_POWERS.has(state.tool) ? t('brushHint') : t('tapPowerHint')}`)
    : hint;
  syncEraseStatus(eraseText);
  if (ui.hint.textContent !== hintText) {
    ui.hint.textContent = hintText;
    ui.hint.classList.remove('fading');
    clearTimeout(hintTimer);
    if (!eraseGesture) hintTimer = setTimeout(() => ui.hint.classList.add('fading'), 9000);
  }
  if (eraseGesture) ui.hint.setAttribute('aria-live', 'off');
  else if (ui.hint.getAttribute('aria-live') === 'off') ui.hint.removeAttribute('aria-live');
  if (isLead(world)) campaignUi?.update();
  syncViewInsets();
}

function paintTicker() {
  const event = [...world.events].reverse().find((candidate) => eventVisibleToPlayer(candidate));
  const text = event ? eventText(event) : t('noEvents');
  if (text !== lastTickerText) {
    lastTickerText = text;
    ui.tickerText.textContent = text;
    ui.tickerDot.className = `pc-ticker-dot ${event?.category || 'world'}`;
    if (event) ui.ticker.title = `${t('worldYear', { year: event.year })} · ${text}`;
  }
}

function paintLegend() {
  const active = knownKingdoms();
  const signature = `${state.overlay}:${active.map((kingdom) => `${kingdom.id}:${kingdom.color}`).join(',')}:${world.size}`;
  if (signature === lastLegendSignature) return;
  lastLegendSignature = signature;
  ui.legend.replaceChildren();
  if (state.overlay === 'natural' || state.overlay === 'kingdoms') {
    ui.legend.hidden = false;
    ui.legend.append(h('span', { class: 'pc-legend-hint' }, t(`overlayName.${state.overlay}`)));
    for (const kingdom of active.slice(0, 6)) {
      ui.legend.append(h('span', { class: 'pc-legend-kingdom' },
        h('i', { style: `background:${kingdom.color}` }),
        h('span', {}, kingdom.name),
      ));
    }
    if (active.length > 6) ui.legend.append(h('span', { class: 'pc-legend-more' }, `+${active.length - 6}`));
    if (!active.length) ui.legend.append(h('span', { class: 'pc-legend-hint' }, t('legend.borders')));
    return;
  }
  if (state.overlay === 'trade') {
    ui.legend.hidden = false;
    ui.legend.append(h('span', { class: 'pc-legend-hint' }, t('overlayName.trade')));
    ui.legend.append(h('span', { class: 'pc-legend-line' }));
    ui.legend.append(h('span', { class: 'pc-legend-hint' }, t('legend.routes')));
    return;
  }
  const stops = overlayStops(state.overlay);
  ui.legend.hidden = false;
  ui.legend.append(h('span', { class: 'pc-legend-hint' }, t(`overlayName.${state.overlay}`)));
  if (stops) {
    const css = stops.map((color) => `rgb(${color[0]},${color[1]},${color[2]})`).join(',');
    ui.legend.append(h('span', { class: 'pc-legend-gradient', style: `background:linear-gradient(90deg,${css})` }));
    const low = state.overlay === 'temperature' ? t('legend.cold') : state.overlay === 'fertility' ? t('legend.poor') : t('legend.low');
    const high = state.overlay === 'temperature' ? t('legend.hot') : state.overlay === 'fertility' ? t('legend.rich') : t('legend.high');
    ui.legend.append(h('span', { class: 'pc-legend-scale' }, `${low}  ${high}`));
  }
}

function scenarioNameFor(id) {
  const key = `scenario.${id}.name`;
  const translated = t(key);
  return translated === key ? id : translated;
}

// MARK: - Tool palette

function chooseCategory(category) {
  state.lastInteractionAt = performance.now();
  if (!CATEGORY_ORDER.includes(category)) return;
  if (state.trayOpen && state.category === category) {
    state.trayOpen = false;
    paintChrome();
    return;
  }
  state.category = category;
  settings.category = category;
  state.trayOpen = true;
  if (state.tool && !POWER_GROUPS[category].includes(state.tool)) state.tool = null;
  controller.setTool(state.tool);
  renderer.setTool(state.tool);
  paintChrome();
}

function setTool(tool) {
  state.lastInteractionAt = performance.now();
  const next = tool === 'inspect' ? null : tool;
  state.tool = next;
  controller.setTool(next);
  controller.setBrush(state.brush);
  renderer.setTool(next);
  renderer.setBrush(next ? state.brush : 0);
  if (next && !POWER_GROUPS[state.category].includes(next)) {
    const found = CATEGORY_ORDER.find((category) => POWER_GROUPS[category].includes(next));
    if (found) {
      state.category = found;
      settings.category = found;
    }
  }
  paintChrome();
}

function traySignature() {
  return `${state.trayOpen}|${state.category}|${state.tool}|${state.brush}|${state.animalKind}|${canUndo(world)}|${world.undoStack.length}`;
}

function trayStatusMessage() {
  if (eraseGesture) return eraseAnnouncementText();
  return state.tool
    ? `${t(`power.${state.tool}`)} · ${DRAG_POWERS.has(state.tool) ? t('brushHint') : t('tapPowerHint')}`
    : t('tapToInspect');
}

function paintTray() {
  const tray = ui.tray;
  if (!tray) return;
  lastTraySignature = traySignature();
  tray.hidden = !state.trayOpen;
  stage.classList.toggle('pc-tray-open', state.trayOpen);
  if (!state.trayOpen) {
    ui.trayStatusText = null;
    tray.replaceChildren();
    return;
  }
  tray.replaceChildren();
  const header = h('div', { class: 'pc-tray-head' },
    h('strong', {}, t(state.category)),
    h('button', {
      type: 'button', class: 'pc-icon-btn small', 'aria-label': t('close'), title: t('close'),
      onclick: () => { state.trayOpen = false; paintChrome(); },
    }, ic('close', 16)),
  );
  const powers = h('div', { class: 'pc-powers' });
  for (const power of POWER_GROUPS[state.category]) {
    if (power === 'undo') {
      const undoButton = h('button', {
        type: 'button', class: 'pc-power pc-undo', disabled: !canUndo(world),
        onclick: () => { doUndo(); paintChrome(); },
      }, h('span', { class: 'pc-power-icon' }, ic('undo', 21)), h('span', { class: 'pc-power-label' }, t('undo')));
      powers.append(undoButton);
      continue;
    }
    const active = (power === 'inspect' && !state.tool) || state.tool === power;
    powers.append(h('button', {
      type: 'button', class: `pc-power${active ? ' active' : ''}`, 'data-power': power,
      'aria-pressed': active ? 'true' : 'false',
      onclick: () => {
        if (power === 'inspect') {
          setTool(null);
          return;
        }
        if (state.tool === power) {
          setTool(null);
          return;
        }
        setTool(power);
      },
    }, h('span', { class: 'pc-power-icon' }, ic(power, 21)), h('span', { class: 'pc-power-label' }, t(`power.${power}`))));
  }
  header.append();
  tray.append(header, powers);
  if (state.tool === 'animals') {
    const species = h('div', { class: 'pc-species' });
    for (const kind of ANIMAL_KINDS) {
      species.append(h('button', {
        type: 'button', class: `pc-chip small${state.animalKind === kind ? ' active' : ''}`,
        'aria-pressed': state.animalKind === kind ? 'true' : 'false',
        onclick: () => {
          state.animalKind = kind;
          settings.animalKind = kind;
          saveSettingsSoon();
          paintTray();
        },
      }, t(`animal.${kind}`)));
    }
    tray.append(species);
  }
  if (state.category === 'terrain' || state.category === 'life' || state.category === 'tools') {
    const brushRow = h('div', { class: 'pc-brush-row' },
      h('span', { class: 'pc-brush-label' }, `${t('brush')} · ${t('size')}`),
      ...[1, 3, 5, 7].map((size) => h('button', {
        type: 'button', class: `pc-chip small${state.brush === size ? ' active' : ''}`,
        'aria-pressed': state.brush === size ? 'true' : 'false',
        onclick: () => {
          state.brush = size;
          settings.brush = size;
          controller.setBrush(size);
          renderer.setBrush(state.tool ? size : 0);
          saveSettingsSoon();
          paintTray();
        },
      }, `${size}`)),
    );
    tray.append(brushRow);
  }
  const statusText = h('span', {}, trayStatusMessage());
  ui.trayStatusText = statusText;
  const status = h('div', { class: 'pc-tray-status' },
    h('span', { class: 'pc-status-dot' }),
    statusText,
  );
  tray.append(status);
}

function undoTerrainWithPriority() {
  const stroke = world.undoStack[world.undoStack.length - 1];
  if (stroke?.tiles) renderer.markChunksForTiles([...stroke.tiles.keys()]);
  return undoTerrain(world);
}

function doUndo() {
  if (!canUndo(world)) {
    toast(t('nothingToUndo'));
    return;
  }
  undoTerrainWithPriority();
  renderer.invalidateAll();
  toast(t('undo'));
  paintChrome();
}

// MARK: - Map gestures and god powers

function insideWorld(x, y) {
  return Number.isFinite(x) && Number.isFinite(y)
    && x >= 0 && y >= 0 && x < world.size && y < world.size;
}

function isKingdomKnown(kingdomId) {
  if (!isLead(world)) return true;
  const player = playerKingdom(world);
  if (!player) return true;
  if (Number(kingdomId) === player.id) return true;
  return Array.isArray(world.campaign?.met) && world.campaign.met.includes(Number(kingdomId));
}

function knownKingdoms() {
  return activeKingdoms(world).filter((kingdom) => isKingdomKnown(kingdom.id));
}

function handleMapTap(x, y) {
  state.lastInteractionAt = performance.now();
  cameraFlight = null;
  if (!insideWorld(x, y)) return;
  if (isLead(world)) {
    if (campaignUi?.handleMapTap(x, y)) return;
  }
  const selection = pickAt(x, y);
  if (!selection) return;
  openSelection(selection);
}

function pickAt(x, y) {
  if (!insideWorld(x, y)) return null;
  if (isLead(world) && !isExplored(world, Math.floor(x), Math.floor(y))) return null;
  // Reverse draw order: topmost visible object wins (roof, resident, animal).
  const object = renderer.pickObject(x, y);
  if (object) return object;
  const tx = Math.max(0, Math.min(world.size - 1, Math.floor(x)));
  const ty = Math.max(0, Math.min(world.size - 1, Math.floor(y)));
  const settlement = settlementAt(world, x, y, 3.1);
  if (settlement && (!isLead(world) || (isKingdomKnown(settlement.kingdomId) && isExplored(world, settlement.x, settlement.y)))) {
    return { type: 'settlement', id: settlement.id };
  }
  const index = ty * world.size + tx;
  return { type: 'tile', x: tx, y: ty, index };
}

let painting = false;
let paintingPower = null;
let eraseGesture = null;
let eraseStatusText = '';
let lastPaintAt = 0;

function eraseAnnouncementText() {
  if (!eraseGesture?.preview) return '';
  const preview = eraseGesture.preview;
  return t('eraseRelease', {
    buildings: preview.buildings.length,
    people: preview.humans.length,
    animals: preview.animals.length,
  });
}

function syncEraseStatus(text = eraseAnnouncementText()) {
  if (text !== eraseStatusText) {
    eraseStatusText = text;
    if (ui.eraseStatus && ui.eraseStatus.textContent !== text) ui.eraseStatus.textContent = text;
    if (ui.hint && eraseGesture && ui.hint.textContent !== text) {
      ui.hint.textContent = text;
      ui.hint.classList.remove('fading');
      clearTimeout(hintTimer);
    }
  }
  // The tray status is visible while the default tool panel is open. It is
  // plain text (no extra role/aria-live), so the single sr-only status region
  // remains the only live announcement containing the target counts.
  if (ui.trayStatusText) {
    const label = eraseGesture ? text : trayStatusMessage();
    if (ui.trayStatusText.textContent !== label) ui.trayStatusText.textContent = label;
  }
}

function setEraseOverlay() {
  if (!eraseGesture) {
    renderer.eraseOverlay = null;
    syncEraseStatus('');
    return;
  }
  // Keep one overlay object per gesture so renderer.drawBrush can record the
  // last actually-painted point count and frozen brush without losing it when
  // a queued move updates the overlay before the next render.
  const overlay = eraseGesture.overlay;
  overlay.points = eraseGesture.points;
  overlay.preview = eraseGesture.preview;
  renderer.eraseOverlay = overlay;
  syncEraseStatus();
}

function pushErasePoint(x, y) {
  if (!eraseGesture) return;
  const last = eraseGesture.points[eraseGesture.points.length - 1];
  if (last && Math.hypot(last.x - x, last.y - y) < 0.02) return;
  eraseGesture.points.push({ x, y });
  // The press-time brush stays frozen for the whole gesture.
  eraseGesture.preview = combineErasePreviews(
    eraseGesture.preview,
    erasePreview(world, x, y, eraseGesture.brush),
  );
  setEraseOverlay();
}

function toastPowerResult(result) {
  if (!result) return;
  const message = result.ok === false ? `feedback.${result.message}` : `feedback.${result.message || 'powerApplied'}`;
  const translated = t(message, result.params || {});
  toast(translated === message ? t('feedback.powerApplied') : translated);
}

function beginPaint(x, y) {
  if (!state.tool) return false;
  if (painting && world.activeStroke) endStroke(world);
  painting = false;
  paintingPower = null;
  if (eraseGesture) {
    eraseGesture = null;
    renderer.eraseOverlay = null;
    syncEraseStatus('');
  }
  // A stroke or power must start inside the world; touches on the surrounding
  // sea/letterbox never alter the nearest edge column or create undo history.
  if (!insideWorld(x, y)) return false;
  painting = true;
  paintingPower = state.tool;
  if (paintingPower === 'erase') {
    // Erase predicts its targets while pressed and commits only the displayed
    // path on release; the brush size and world state are frozen for the hold.
    lastPaintAt = performance.now();
    eraseGesture = {
      brush: state.brush,
      points: [{ x, y }],
      preview: erasePreview(world, x, y, state.brush),
      overlay: {
        points: [],
        preview: null,
        drawnPoints: null,
        drawnBrush: null,
      },
    };
    setEraseOverlay();
    paintChrome();
    return true;
  }
  if (TERRAIN_POWERS.has(paintingPower)) beginStroke(world, paintingPower);
  applyPowerAt(x, y, true);
  return true;
}

function continuePaint(x, y) {
  if (!painting || !paintingPower) return;
  if (!DRAG_POWERS.has(paintingPower)) return;
  if (!insideWorld(x, y)) return;
  if (paintingPower === 'erase') {
    pushErasePoint(x, y);
    return;
  }
  const now = performance.now();
  if (now - lastPaintAt < 45) return;
  lastPaintAt = now;
  applyPowerAt(x, y, false);
}

function endPaint(reason = 'up') {
  if (!painting) return;
  const wasErase = paintingPower === 'erase';
  if (!wasErase && world.activeStroke) endStroke(world);
  painting = false;
  paintingPower = null;
  if (wasErase) {
    const gesture = eraseGesture;
    const cancelled = reason === 'cancel';
    let drawnPoints = gesture?.overlay?.drawnPoints ?? null;
    let drawnBrush = gesture?.overlay?.drawnBrush ?? null;
    if (!cancelled && gesture && drawnPoints == null) {
      // A very fast tap can release before any animation frame painted its
      // preview. Try to draw that first preview on the live game canvas so
      // the shown targets and applied targets still match.
      try {
        renderer.render(performance.now());
      } catch {
        // No draw record after a render failure: leave the world untouched.
      }
      drawnPoints = gesture.overlay?.drawnPoints ?? null;
      drawnBrush = gesture.overlay?.drawnBrush ?? null;
    }
    eraseGesture = null;
    renderer.eraseOverlay = null;
    let applied = 0;
    if (!cancelled && gesture && Number.isFinite(drawnPoints) && drawnPoints > 0) {
      // Apply only the points and frozen brush that were actually painted for
      // this gesture. A gesture that never drew a preview (for example it left
      // the map before the first frame, or the forced render failed/returned
      // early) must not erase anything.
      const count = Math.min(gesture.points.length, drawnPoints);
      const brush = drawnBrush == null ? gesture.brush : drawnBrush;
      let people = 0;
      let animals = 0;
      let lastResult = null;
      for (let i = 0; i < count; i += 1) {
        const point = gesture.points[i];
        const result = applyPower(world, 'erase', point.x, point.y, { brush, kind: state.animalKind });
        renderer.markEditedArea(point.x, point.y, brush, 'erase');
        lastResult = result;
        applied += 1;
        people += result?.params?.people || 0;
        animals += result?.params?.animals || 0;
      }
      if (applied > 0) {
        toastPowerResult({ ...(lastResult || { ok: true, message: 'erased' }), params: { animals, people } });
        recordHistory(world, false);
      }
    }
    syncEraseStatus('');
    if (applied > 0) renderer.invalidateAll();
    paintChrome();
    return;
  }
  renderer.invalidateAll();
  paintChrome();
}

function applyPowerAt(x, y, first) {
  if (!paintingPower) return null;
  if (!insideWorld(x, y)) return null;
  const result = applyPower(world, paintingPower, x, y, { brush: state.brush, kind: state.animalKind });
  if (DRAG_POWERS.has(paintingPower)) renderer.markEditedArea(x, y, state.brush, paintingPower);
  if (first) toastPowerResult(result);
  recordHistory(world, false);
  if (first) paintChrome();
}

// MARK: - Sheet framework

function closeSheet(clearSelection = true) {
  const onClose = activeDialogClose;
  if (activeDialog) {
    try { activeDialog.close(); } catch { /* already closed */ }
    activeDialog.remove();
  }
  activeDialog = null;
  activeDialogClose = null;
  sheetRefresh = null;
  if (clearSelection) renderer?.setSelection(null);
  if (onClose) {
    try { onClose(); } catch { /* sheet teardown is best effort */ }
  }
}

/**
 * A modal bottom sheet. `body` is a Node or a function returning one.
 * `refresh` keeps an inspector's body live while the world moves.
 */
function showSheet({ title, subtitle = '', body, actions = [], tall = false, refresh = null, onClose = null, iconName = null }) {
  closeSheet(false);
  const bodyNode = h('div', { class: 'pc-sheet-body' });
  const paintBody = () => {
    const content = typeof body === 'function' ? body() : body;
    bodyNode.replaceChildren(...(Array.isArray(content) ? content : [content]));
  };
  paintBody();
  const closeButton = h('button', {
    type: 'button', class: 'pc-sheet-close', 'aria-label': t('close'), title: t('close'),
    onclick: () => closeSheet(),
  }, ic('close', 18));
  const head = h('div', { class: 'pc-sheet-head' },
    h('div', { class: 'pc-sheet-heading' },
      iconName ? h('span', { class: 'pc-sheet-icon' }, ic(iconName, 18)) : null,
      h('div', {}, h('h2', { class: 'pc-sheet-title' }, title), subtitle ? h('p', { class: 'pc-sheet-subtitle' }, subtitle) : null),
    ),
    closeButton,
  );
  const footer = actions.length ? h('div', { class: 'pc-sheet-footer' }, ...actions) : null;
  const dialog = h('dialog', { class: `pc-sheet${tall ? ' tall' : ''}` }, head, bodyNode, footer);
  dialog.addEventListener('cancel', (event) => {
    event.preventDefault();
    closeSheet();
  });
  dialog.addEventListener('click', (event) => {
    if (event.target === dialog) closeSheet();
  });
  document.body.append(dialog);
  dialog.showModal();
  activeDialog = dialog;
  activeDialogClose = onClose || null;
  sheetRefresh = refresh
    ? () => {
      const scroll = bodyNode.scrollTop;
      paintBody();
      bodyNode.scrollTop = scroll;
    }
    : null;
  lastSheetMs = performance.now();
  return { dialog, bodyNode, paintBody };
}

function menuRow(iconName, label, detail, action, extraClass = '') {
  return h('button', {
    type: 'button', class: `pc-menu-row${extraClass ? ` ${extraClass}` : ''}`, onclick: () => { closeSheet(); action(); },
  }, h('span', { class: 'pc-menu-icon' }, ic(iconName, 20)), h('span', { class: 'pc-menu-text' }, h('strong', {}, label), h('small', {}, detail)), h('span', { class: 'pc-menu-arrow' }, '›'));
}

function openCampaignMenu() {
  const kingdom = playerKingdom(world);
  const titleName = kingdom?.name || world.name;
  const sandboxRows = [
    menuRow('world', t('newWorld'), t('menu.newWorldHint'), () => openNewWorldSheet()),
    menuRow('scenario', t('scenarios'), t('scenario.first-civilization.subtitle'), openScenarios),
    menuRow('eye', t('observe'), t('menu.observeHint'), () => openNewWorldSheet({ mode: 'observe' })),
  ];
  const recordRows = [
    menuRow('history', t('chronicle'), t('chronicle.tapToVisit'), () => openChronicle()),
    menuRow('stats', t('statistics'), t('stats.populationOverTime'), openStats),
    menuRow('save', t('saves'), t('menu.savesHint'), openSaves),
    menuRow('overlay', t('overlay'), t('overlayHint.natural'), openOverlays),
    menuRow('settings', t('settings'), t('settings.resetHint'), openSettings),
    menuRow('help', t('help'), t('menu.helpHint'), openHelp),
  ];
  const body = h('div', { class: 'pc-menu' },
    h('button', {
      type: 'button', class: 'pc-menu-row primary', onclick: () => { closeSheet(); openNewCampaignSheet(); },
    },
      h('span', { class: 'pc-menu-icon' }, ic('civ', 20)),
      h('span', { class: 'pc-menu-text' }, h('strong', {}, t('campaign.new')), h('small', {}, t('menu.newCampaignHint'))),
      h('span', { class: 'pc-menu-arrow' }, '›'),
    ),
    sandboxSaveAvailable ? menuRow(
      'world', t('menu.continueSandbox'), t('menu.continueSandboxHint'),
      () => continueStoredAutosave('autosave'),
    ) : null,
    h('div', { class: 'pc-menu-group' }, t('menu.sandbox')),
    ...sandboxRows,
    h('div', { class: 'pc-menu-group' }, t('menu.records')),
    ...recordRows,
  );
  showSheet({
    title: t('menu'),
    subtitle: `${titleName} · ${t('worldYear', { year: yearOf(world.tick) })}`,
    body,
    iconName: 'menu',
    tall: true,
  });
}

function openMenu() {
  if (isLead(world)) {
    openCampaignMenu();
    return;
  }
  const campaignRows = [];
  if (campaignSaveTurn > 0) {
    campaignRows.push(
      menuRow('civ', t('menu.continueCampaign', { turn: campaignSaveTurn }), t('menu.continueCampaignHint'),
        () => continueStoredAutosave('campaignAutosave'), 'primary'),
      menuRow('civ', t('menu.newCampaign'), t('menu.newCampaignHint'), () => openNewCampaignSheet()),
    );
  } else {
    campaignRows.push(menuRow('civ', t('menu.leadCivilization'), t('menu.leadCivilizationHint'),
      () => openNewCampaignSheet(), 'primary'));
  }
  const rows = [
    ['world', t('newWorld'), t('menu.newWorldHint'), () => openNewWorldSheet()],
    ['scenario', t('scenarios'), t('scenario.first-civilization.subtitle'), openScenarios],
    ['eye', t('observe'), t('menu.observeHint'), () => openNewWorldSheet({ mode: 'observe' })],
    ['history', t('chronicle'), t('chronicle.tapToVisit'), () => openChronicle()],
    ['stats', t('statistics'), t('stats.populationOverTime'), openStats],
    ['challenges', t('challenges'), t('menu.challengesHint'), openChallenges],
    ['save', t('saves'), t('menu.savesHint'), openSaves],
    ['overlay', t('overlay'), t('overlayHint.natural'), openOverlays],
    ['settings', t('settings'), t('settings.resetHint'), openSettings],
    ['help', t('help'), t('menu.helpHint'), openHelp],
  ];
  const body = h('div', { class: 'pc-menu' },
    ...campaignRows,
    h('div', { class: 'pc-menu-group' }, t('menu.sandbox')),
    ...rows.map((row) => menuRow(...row)),
  );
  showSheet({
    title: t('menu'),
    subtitle: `${world.name} · ${t('worldYear', { year: yearOf(world.tick) })}`,
    body,
    iconName: 'menu',
    tall: true,
  });
}

function openHelp() {
  const lead = isLead(world);
  const body = lead
    ? h('div', { class: 'pc-help' },
      h('p', { class: 'pc-lead' }, t('help.campaign.intro')),
      section(t('help.campaign.turnOrderTitle'), h('ol', { class: 'pc-turn-order' },
        ...[1, 2, 3, 4].map((n) => h('li', {}, t(`help.campaign.turnOrder${n}`))),
      )),
      section(t('help.campaign.turnTitle'), h('p', {}, t('help.campaign.turn'))),
      section(t('help.campaign.moveTitle'), h('p', {}, t('help.campaign.move'))),
      section(t('help.campaign.actionTitle'), h('p', {}, t('help.campaign.action'))),
      section(t('help.campaign.diplomacyTitle'), h('p', {}, t('help.campaign.diplomacy'))),
      section(t('help.campaign.saveTitle'), h('p', {}, t('help.campaign.save'))),
      h('p', { class: 'pc-note' }, t('help.offline')),
    )
    : h('div', { class: 'pc-help' },
      h('p', { class: 'pc-lead' }, t('help.intro')),
      section(t('help.gestureTitle'), h('p', {}, t('help.gestures'))),
      section(t('help.powerTitle'), h('p', {}, t('help.powers'))),
      section(t('help.observeTitle'), h('p', {}, t('help.observe'))),
      section(t('help.saveTitle'), h('p', {}, t('help.save'))),
      h('p', { class: 'pc-note' }, t('help.offline')),
    );
  showSheet({
    title: t('help.title'),
    subtitle: lead ? (playerKingdom(world)?.name || t('subtitle')) : t('subtitle'),
    body,
    iconName: 'help',
    actions: [lead ? h('button', {
      type: 'button', class: 'pc-button secondary',
      onclick: () => {
        settings.guideSeen = [];
        settings.guideOff = false;
        saveSettingsSoon();
        closeSheet();
        campaignUi.update();
      },
    }, t('help.campaign.replay')) : null, h('button', { type: 'button', class: 'pc-button primary', onclick: () => closeSheet() }, t('help.close'))].filter(Boolean),
  });
}

// MARK: - Inspector

function openSelection(selection) {
  renderer.setSelection(selection);
  if (selection.type === 'human') openHumanSheet(selection.id);
  else if (selection.type === 'settlement') openSettlementSheet(selection.id);
  else if (selection.type === 'kingdom') openKingdomSheet(selection.id);
  else if (selection.type === 'animal') openAnimalSheet(selection.id);
  else if (selection.type === 'building') openBuildingSheet(selection.id);
  else if (selection.type === 'tile') openTileSheet(selection.x, selection.y);
}

function centerAction(entity) {
  closeSheet();
  flyTo(entity.x, entity.y);
}

function pct(value, max) {
  if (!max) return 0;
  return Math.max(0, Math.min(100, (value / max) * 100));
}

function meter(label, value, max, tone = '') {
  return h('div', { class: `pc-meter ${tone}` },
    h('div', { class: 'pc-meter-head' }, h('span', {}, label), h('strong', {}, max ? `${Math.round(value)} / ${Math.round(max)}` : number(value))),
    h('div', { class: 'pc-meter-track' }, h('div', { class: 'pc-meter-fill', style: `width:${pct(value, max)}%` })),
  );
}

function statRow(label, value) {
  return h('div', { class: 'pc-kv' }, h('span', {}, label), h('strong', {}, value));
}

function section(title, ...children) {
  return h('section', { class: 'pc-section' }, h('h3', {}, title), ...children);
}

function resourceLine(resources) {
  return h('div', { class: 'pc-resource-grid' },
    ...['food', 'wood', 'stone', 'iron', 'gold'].map((key) => h('div', { class: 'pc-resource' },
      h('span', {}, t(`resource.${key}`)),
      h('strong', {}, number(resources[key] || 0)),
    )),
  );
}

function humanLine(human) {
  const home = human.homeId ? world.maps.settlements.get(human.homeId) : null;
  const kingdom = human.kingdomId ? world.maps.kingdoms.get(human.kingdomId) : null;
  return `${t(`occupation.${human.occupation}`)}${home ? ` · ${home.name}` : ''}${kingdom ? ` · ${kingdom.name}` : ''}`;
}

function openHumanSheet(id) {
  const render = () => {
    const human = world.maps.humans.get(id);
    if (!human?.alive) return h('p', { class: 'pc-empty' }, t('noEvents'));
    return h('div', { class: 'pc-inspector' },
      h('div', { class: 'pc-identity' },
        h('span', { class: 'pc-avatar', style: `background:${world.maps.kingdoms.get(human.kingdomId)?.color || '#d8c69c'}` }, human.sex === 'f' ? '♀' : '♂'),
        h('div', {}, h('strong', {}, human.name), h('small', {}, humanLine(human))),
      ),
      h('div', { class: 'pc-two-col' },
        statRow(t('inspector.age'), t('inspector.years', { n: Math.floor(ageOf(world, human)) })),
        statRow(t('inspector.sex'), t(`inspector.${human.sex === 'f' ? 'female' : 'male'}`)),
        statRow(t('inspector.activity'), t(`activity.${activityKey(human)}`)),
        statRow(t('inspector.objective'), t(`activity.${activityKey(human)}`)),
      ),
      meter(t('inspector.health'), human.health, 100, human.health < 35 ? 'danger' : 'good'),
      meter(t('inspector.hunger'), human.hunger, 100, human.hunger > 70 ? 'danger' : 'warm'),
      meter(t('inspector.energy'), human.energy, 100, human.energy < 25 ? 'warn' : 'cool'),
      section(t('inspector.traits'), h('div', { class: 'pc-trait-grid' },
        ...['curiosity', 'sociability', 'bravery', 'industry'].map((trait) => h('div', { class: 'pc-trait' },
          h('span', {}, t(`inspector.${trait}`)), h('strong', {}, human.traits[trait]),
        )),
      )),
      section(t('inspector.inventory'), resourceLine(human.inventory)),
      section(t('inspector.home'), h('div', { class: 'pc-kv' },
        h('span', {}, t('inspector.home')),
        h('strong', {}, human.homeId ? world.maps.settlements.get(human.homeId)?.name || t('inspector.none') : t('inspector.none')),
      )),
    );
  };
  const human = world.maps.humans.get(id);
  showSheet({
    title: human?.name || t('inspector.human'),
    subtitle: human ? humanLine(human) : '',
    body: render,
    refresh: render,
    iconName: 'humans',
    actions: human ? [
      h('button', { type: 'button', class: 'pc-button primary', onclick: () => centerAction(human) }, ic('inspect', 16), t('inspector.center')),
      human.homeId ? h('button', { type: 'button', class: 'pc-button secondary', onclick: () => { closeSheet(); openSettlementSheet(human.homeId); } }, t('inspector.openHome')) : null,
      human.kingdomId ? h('button', { type: 'button', class: 'pc-button secondary', onclick: () => { closeSheet(); openKingdomSheet(human.kingdomId); } }, t('inspector.openKingdom')) : null,
    ].filter(Boolean) : [],
  });
}

function activityKey(human) {
  const map = {
    work: 'work', forage: 'forage', forager: 'forage', wood: 'wood', stone: 'stone', iron: 'iron', fish: 'fish', hunt: 'hunt',
    farm: 'farm', mine: 'mine', trade: 'trade', study: 'study', build: 'build', buildDone: 'build',
    deposit: 'deposit', rest: 'rest', family: 'family', child: 'child', explore: 'explore',
    migrate: 'migrate', patrol: 'patrol', lead: 'lead', return: 'return', idle: 'idle', wander: 'wander',
  };
  return map[human.objective] || 'idle';
}

function openSettlementSheet(id) {
  const guardSettlement = world.maps?.settlements?.get(id);
  if (isLead(world) && guardSettlement
    && (!isKingdomKnown(guardSettlement.kingdomId) || !isExplored(world, guardSettlement.x, guardSettlement.y))) return;
  const render = () => {
    const settlement = world.maps.settlements.get(id);
    if (!settlement?.alive) return h('p', { class: 'pc-empty' }, t('noEvents'));
    const kingdom = world.maps.kingdoms.get(settlement.kingdomId);
    const stage = t(`stage.${STAGE_KEYS[settlement.stage] || 'camp'}`);
    const growth = settlement.growth || 0;
    const resources = settlement.resources;
    const production = settlement.production || {};
    const jobs = settlement.jobCounts || {};
    const buildingCounts = {};
    for (const buildingId of settlement.buildingIds) {
      const building = world.maps.buildings.get(buildingId);
      if (!building) continue;
      const key = `${building.type}:${building.complete ? 'done' : 'open'}`;
      buildingCounts[key] = (buildingCounts[key] || 0) + 1;
    }
    return h('div', { class: 'pc-inspector' },
      h('div', { class: 'pc-identity' },
        kingdom
          ? h('span', { class: 'pc-banner', style: bannerStyle(kingdom.banner, kingdom.color) }, bannerGlyph(kingdom.banner))
          : h('span', { class: 'pc-avatar flag', style: 'background:#c9b58a' }, settlement.capital ? '★' : '⚑'),
        h('div', {}, h('strong', {}, settlement.name), h('small', {}, `${stage}${settlement.capital ? ` · ${t('inspector.capitalBadge')}` : ''}${kingdom ? ` · ${kingdom.name}` : ''}`)),
      ),
      h('div', { class: 'pc-metric-grid' },
        metricBox(t('inspector.populationLabel'), number(settlement.population)),
        metricBox(t('inspector.growth'), `${growth >= 0 ? '+' : ''}${number(growth)} / ${t('inspector.perYear')}`, growth >= 0 ? 'good' : 'danger'),
        metricBox(t('inspector.stability'), `${Math.round(settlement.stability)}%`, settlement.stability < 35 ? 'danger' : 'good'),
        metricBox(t('inspector.housing'), `${number(settlement.population)} / ${number(settlement.housingCap || housingCapacity(world, settlement))}`),
      ),
      (settlement.siege || 0) > 0 ? h('div', { class: 'pc-siege-meter', 'data-siege': String(Math.round(settlement.siege)) },
        h('div', { class: 'pc-meter-head' }, h('span', {}, t('campaign.siegeLabel', { pct: Math.round(settlement.siege) }))),
        h('div', { class: 'pc-meter-track' }, h('div', { class: 'pc-meter-fill danger', style: `width:${Math.max(0, Math.min(100, settlement.siege))}%` })),
      ) : null,
      section(t('inspector.resources'), resourceLine(resources)),
      section(t('inspector.production'), h('div', { class: 'pc-kv-list' },
        ...['food', 'wood', 'stone', 'iron', 'gold'].map((key) => statRow(t(`resource.${key}`), `${decimal(production[key] || 0, 2)} / ${t('inspector.perDay')}`)),
      )),
      section(t('inspector.buildings'), h('div', { class: 'pc-tag-wrap' },
        ...Object.entries(buildingCounts).map(([key, count]) => {
          const [type, status] = key.split(':');
          return h('span', { class: `pc-tag ${status === 'open' ? 'open' : ''}` }, `${t(`building.${type}`)}${count > 1 ? ` ×${count}` : ''}${status === 'open' ? ` · ${t('inspector.progress')}` : ''}`);
        }),
        !Object.keys(buildingCounts).length ? h('span', { class: 'pc-muted' }, t('inspector.emptyInventory')) : null,
      )),
      section(t('inspector.populationLabel'), h('div', { class: 'pc-job-grid' },
        ...['forager', 'farmer', 'lumberjack', 'miner', 'fisher', 'builder', 'trader', 'soldier', 'scholar', 'leader'].map((job) => h('div', { class: 'pc-job' },
          h('span', {}, t(`occupation.${job}`)), h('strong', {}, jobs[job] || 0),
        )),
      )),
      recentEvents('settlement', settlement.id),
    );
  };
  const settlement = world.maps.settlements.get(id);
  const kingdom = world.maps.kingdoms.get(settlement?.kingdomId);
  showSheet({
    title: settlement?.name || t('inspector.settlement'),
    subtitle: settlement ? `${t(`stage.${STAGE_KEYS[settlement.stage] || 'camp'}`)}${kingdom ? ` · ${kingdom.name}` : ''}` : '',
    body: render,
    refresh: render,
    iconName: 'settlement',
    actions: settlement ? [
      h('button', { type: 'button', class: 'pc-button primary', onclick: () => centerAction(settlement) }, ic('inspect', 16), t('inspector.center')),
      kingdom ? h('button', { type: 'button', class: 'pc-button secondary', onclick: () => { closeSheet(); openKingdomSheet(kingdom.id); } }, t('inspector.openKingdom')) : null,
      h('button', { type: 'button', class: 'pc-button secondary', onclick: () => { closeSheet(); openChronicle({ settlementId: settlement.id }); } }, t('inspector.viewChronicle')),
    ].filter(Boolean) : [],
  });
}

function metricBox(label, value, tone = '') {
  return h('div', { class: `pc-metric ${tone}` }, h('span', {}, label), h('strong', {}, value));
}

function openKingdomSheet(id) {
  if (isLead(world) && !isKingdomKnown(id)) return;
  const render = () => {
    const kingdom = world.maps.kingdoms.get(id);
    if (!kingdom) return h('p', { class: 'pc-empty' }, t('noEvents'));
    const ruler = world.maps.humans.get(kingdom.leaderId);
    const capital = world.maps.settlements.get(kingdom.capitalId);
    const population = world.humans.reduce((sum, human) => (human.alive && human.kingdomId === kingdom.id ? sum + 1 : sum), 0);
    const territory = world.owner.reduce((sum, ownerId) => (ownerId === kingdom.id ? sum + 1 : sum), 0);
    const relations = activeKingdoms(world).filter((other) => other.id !== kingdom.id).map((other) => {
      const relation = relationSummary(world, kingdom, other);
      return h('button', {
        type: 'button', class: 'pc-relation',
        onclick: () => { closeSheet(); openKingdomSheet(other.id); },
      }, h('i', { style: `background:${other.color}` }), h('span', {}, other.name), h('small', { class: relation.state }, t(`inspector.${relation.state === 'alliance' ? 'allianceState' : relation.state}`)), h('strong', {}, Math.round(relation.score)));
    });
    return h('div', { class: 'pc-inspector' },
      h('div', { class: 'pc-identity' },
        h('span', { class: 'pc-banner', style: bannerStyle(kingdom.banner, kingdom.color) }, bannerGlyph(kingdom.banner)),
        h('div', {}, h('strong', {}, kingdom.name), h('small', {}, `${t(`era.${ERA_NAMES[kingdom.era]}`)}${kingdom.active ? '' : ` · ${t('inspector.ruins')}`}`)),
      ),
      h('div', { class: 'pc-metric-grid' },
        metricBox(t('inspector.ruler'), ruler?.name || t('inspector.none')),
        metricBox(t('inspector.capital'), capital?.name || t('inspector.none')),
        metricBox(t('inspector.populationLabel'), number(population)),
        metricBox(t('inspector.military'), decimal(kingdom.military || 0)),
        metricBox(t('inspector.territory'), number(territory)),
        metricBox(t('inspector.treasury'), number(kingdom.treasury)),
      ),
      section(t('inspector.technology'), h('div', { class: 'pc-tag-wrap' },
        ...TECH_KEYS.map((key) => h('span', { class: 'pc-tag' }, `${t(`tech.${key}`)} ${kingdom.tech?.[key] || 0}`)),
      )),
      section(t('inspector.relations'), relations.length ? h('div', { class: 'pc-relation-list' }, ...relations) : h('p', { class: 'pc-muted' }, t('inspector.noKingdom'))),
      recentEvents('kingdom', kingdom.id),
    );
  };
  const kingdom = world.maps.kingdoms.get(id);
  showSheet({
    title: kingdom?.name || t('inspector.kingdom'),
    subtitle: kingdom ? `${t(`era.${ERA_NAMES[kingdom.era]}`)} · ${t('inspector.founded')} ${t('worldYear', { year: yearOf(kingdom.foundedTick) })}` : '',
    body: render,
    refresh: render,
    iconName: 'civ',
    actions: kingdom ? [
      h('button', { type: 'button', class: 'pc-button primary', onclick: () => { const capital = world.maps.settlements.get(kingdom.capitalId); if (capital) centerAction(capital); } }, ic('inspect', 16), t('inspector.center')),
      h('button', { type: 'button', class: 'pc-button secondary', onclick: () => { closeSheet(); openChronicle({ kingdomId: kingdom.id }); } }, t('inspector.viewChronicle')),
    ].filter(Boolean) : [],
  });
}

function openAnimalSheet(id) {
  const render = () => {
    const animal = world.maps.animals.get(id);
    if (!animal?.alive) return h('p', { class: 'pc-empty' }, t('noEvents'));
    return h('div', { class: 'pc-inspector' },
      h('div', { class: 'pc-identity' },
        h('span', { class: 'pc-avatar', style: `background:${ANIMAL_INFO[animal.kind]?.color || '#b9a58b'}` }, animal.kind === 'fish' ? '≈' : '•'),
        h('div', {}, h('strong', {}, t(`animal.${animal.kind}`)), h('small', {}, t('inspector.animal'))),
      ),
      h('div', { class: 'pc-two-col' },
        statRow(t('inspector.age'), t('inspector.years', { n: decimal(ageOf(world, animal), 1) })),
        statRow(t('inspector.species'), t(`animal.${animal.kind}`)),
      ),
      meter(t('inspector.health'), animal.health, 100, animal.health < 35 ? 'danger' : 'good'),
      meter(t('inspector.hunger'), animal.hunger, 100, animal.hunger > 70 ? 'warn' : 'warm'),
    );
  };
  const animal = world.maps.animals.get(id);
  showSheet({
    title: animal ? t(`animal.${animal.kind}`) : t('inspector.animal'),
    subtitle: t('inspector.animal'),
    body: render,
    refresh: render,
    iconName: 'animals',
    actions: animal ? [h('button', { type: 'button', class: 'pc-button primary', onclick: () => centerAction(animal) }, ic('inspect', 16), t('inspector.center'))] : [],
  });
}

function openBuildingSheet(id) {
  const render = () => {
    const building = world.maps.buildings.get(id);
    if (!building) return h('p', { class: 'pc-empty' }, t('noEvents'));
    const settlement = world.maps.settlements.get(building.settlementId);
    const info = BUILDING_INFO[building.type];
    const progress = Math.min(100, ((building.work || info?.work || 30) ? (building.progress / (building.work || info?.work || 30)) * 100 : 100));
    return h('div', { class: 'pc-inspector' },
      h('div', { class: 'pc-identity' },
        h('span', { class: 'pc-avatar', style: `background:${info?.color || '#b08a52'}` }, building.ruined ? '×' : '⌂'),
        h('div', {}, h('strong', {}, t(`building.${building.type}`)), h('small', {}, building.ruined ? t('inspector.ruins') : settlement?.name || '')),
      ),
      h('p', { class: 'pc-muted' }, t(`buildingHint.${building.type}`)),
      h('div', { class: 'pc-two-col' },
        statRow(t('inspector.condition'), building.ruined ? t('inspector.ruins') : `${Math.round(building.hp)}%`),
        statRow(t('inspector.progress'), building.complete ? '100%' : `${Math.round(progress)}%`),
      ),
      !building.complete && !building.ruined ? meter(t('inspector.progress'), progress, 100, 'good') : null,
      section(t('inspector.output'), h('div', { class: 'pc-kv' },
        h('span', {}, building.type === 'farm' ? t('resource.food') : building.type === 'mine' ? `${t('resource.stone')} / ${t('resource.iron')}` : building.type === 'market' ? t('resource.gold') : t('resource.goods')),
        h('strong', {}, building.complete ? t('inspector.production') : t('inspector.progress')),
      )),
    );
  };
  const building = world.maps.buildings.get(id);
  showSheet({
    title: building ? t(`building.${building.type}`) : t('inspector.building'),
    subtitle: building ? world.maps.settlements.get(building.settlementId)?.name || '' : '',
    body: render,
    refresh: render,
    iconName: 'settlement',
    actions: building ? [h('button', { type: 'button', class: 'pc-button primary', onclick: () => centerAction({ x: building.x + 0.5, y: building.y + 0.5 }) }, ic('inspect', 16), t('inspector.center'))] : [],
  });
}

function openTileSheet(x, y) {
  const index = y * world.size + x;
  const terrain = world.terrain[index];
  const owner = world.owner[index] ? world.maps.kingdoms.get(world.owner[index]) : null;
  const claim = world.claim[index] ? world.maps.settlements.get(world.claim[index]) : null;
  const tempC = Math.round(-18 + (world.temperature[index] / 255) * 58);
  const temp = host.temperatureUnit === 'fahrenheit' ? `${Math.round((tempC * 9) / 5 + 32)}°F` : `${tempC}°C`;
  const body = h('div', { class: 'pc-inspector' },
    h('div', { class: 'pc-identity' },
      h('span', { class: 'pc-avatar', style: 'background:#8fae6a' }, '▦'),
      h('div', {}, h('strong', {}, t(`terrainName.${TERRAIN_KEYS[terrain]}`)), h('small', {}, `${x}, ${y}`)),
    ),
    h('div', { class: 'pc-metric-grid' },
      metricBox(t('inspector.elevation'), world.elevation[index]),
      metricBox(t('inspector.temperature'), temp),
      metricBox(t('inspector.moisture'), `${world.moisture[index]}`),
      metricBox(t('inspector.fertility'), `${world.fertility[index]}`),
    ),
    section(t('inspector.resourcesAvailable'), h('div', { class: 'pc-resource-grid' },
      ...[
        [t('resource.food'), forageValue(world, index) + fishValue(world, index)],
        [t('resource.wood'), woodValue(world, index)],
        [t('resource.stone'), stoneValue(world, index)],
        [t('resource.iron'), ironValue(world, index)],
      ].map(([label, value]) => h('div', { class: 'pc-resource' }, h('span', {}, label), h('strong', {}, number(value)))),
    )),
    h('div', { class: 'pc-kv-list' },
      statRow(t('inspector.owner'), owner?.name || t('inspector.unclaimed')),
      statRow(t('inspector.claim'), claim?.name || t('inspector.unclaimed')),
      statRow(t('inspector.vegetation'), world.vegetation[index]),
    ),
    h('p', { class: 'pc-note' }, t('inspector.tileHint')),
  );
  showSheet({
    title: t(`terrainName.${TERRAIN_KEYS[terrain]}`),
    subtitle: `${x}, ${y}`,
    body,
    iconName: 'terrain',
    actions: [h('button', { type: 'button', class: 'pc-button primary', onclick: () => { closeSheet(); flyTo(x + 0.5, y + 0.5, Math.max(renderer.camera.zoom, 12)); } }, ic('inspect', 16), t('inspector.center'))],
  });
  renderer.setSelection({ type: 'tile', x, y });
}

function recentEvents(kind, id) {
  const list = eventsFor(world, { [kind === 'settlement' ? 'settlementId' : 'kingdomId']: id, limit: 5 })
    .filter((event) => eventVisibleToPlayer(event));
  return section(t('inspector.recentEvents'), list.length ? h('div', { class: 'pc-mini-log' },
    ...list.map((event) => h('button', {
      type: 'button', class: 'pc-mini-event',
      onclick: () => {
        if (event.x != null) { closeSheet(); flyTo(event.x, event.y, Math.max(renderer.minZoom() * 2.2, 8)); }
      },
    }, h('span', { class: 'pc-mini-year' }, event.year), h('span', {}, eventText(event)))),
  ) : h('p', { class: 'pc-muted' }, t('chronicle.empty')));
}

// MARK: - Event history

function eventText(event) {
  const text = eventSentence(event);
  return t.locale === 'ko' ? resolveKoreanParticles(text) : text;
}

function eventSentence(event) {
  if (!event) return '';
  const p = event.params || {};
  switch (event.key) {
    case 'founded': return t('event.founded', p);
    case 'stageUp': return t('event.stageUp', { settlement: p.settlement, stage: t(`stage.${p.stage}`) });
    case 'built': return t('event.built', { settlement: p.settlement, building: t(`building.${p.building}`) });
    case 'wonder': return t('event.wonder', { ...p, building: t(`building.${p.building}`) });
    case 'wonderFar': return t('event.wonderFar', { building: t(`building.${p.building}`) });
    case 'wonderLost': return t('event.wonderLost', { ...p, building: t(`building.${p.building}`) });
    case 'inspiration': return t('event.inspiration', { tech: t(`tech.${p.tech}`), n: Math.round(INSPIRATION_DISCOUNT * 100) });
    case 'famine': return t('event.famine', p);
    case 'abandoned': return t('event.abandoned', p);
    case 'newcomer': return t('event.newcomer', p);
    case 'unrest': return t('event.unrest', p);
    case 'kingdomFounded': return t('event.kingdomFounded', p);
    case 'succession': return t('event.succession', p);
    case 'leaderDied': return t('event.leaderDied', p);
    case 'collapse': return t('event.collapse', p);
    case 'rebellion': return t('event.rebellion', p);
    case 'colony': return t('event.colony', p);
    case 'migration': return t('event.migration', p);
    case 'tradeRoute': return t('event.tradeRoute', { a: p.a, b: p.b, goods: t(`goods.${p.goods}`) });
    case 'tradeAgreement': return t('event.tradeAgreement', p);
    case 'war': return t('event.war', p);
    case 'battle': return t('event.battle', p);
    case 'peace': return t('event.peace', p);
    case 'alliance': return t('event.alliance', p);
    case 'allianceJoined': return t('event.allianceJoined', p);
    case 'captured': return t('event.captured', p);
    case 'borderDispute': return t('event.borderDispute', p);
    case 'discovery': return t('event.discovery', { kingdom: p.kingdom, tech: t(`tech.${p.tech}`) });
    case 'era': return t('event.era', { kingdom: p.kingdom, era: t(`era.${ERA_NAMES[p.era]}`) });
    case 'disaster': return p.settlement ? t('event.disaster', { kind: t(`disaster.${p.kind}`), settlement: p.settlement }) : t('event.disasterWild', { kind: t(`disaster.${p.kind}`) });
    case 'weather': return t('event.weather', { kind: t(`disaster.${p.kind}`) });
    case 'wildlifeAttack': return t('event.wildlifeAttack', { animal: t(`animal.${p.animal}`), name: p.name });
    case 'wildlifeReturn': return t('event.wildlifeReturn', p);
    case 'blessed': return t('event.blessed', p);
    case 'gift': return t('event.gift', p);
    case 'offer': return t('event.offer', { kingdom: p.kingdom, kind: t(`offerKind.${p.kind}`) });
    case 'noSite': return t('event.noSite', { settlement: p.settlement, building: t(`building.${p.building}`) });
    case 'giftSent': return t('event.giftSent', p);
    case 'unitBuilt': return t('event.unitBuilt', { settlement: p.settlement, unit: t(`event.unitTrained.${p.unit}`) });
    case 'met': return t('event.met', p);
    case 'warning': return t('event.warning', p);
    case 'exploreDone': return t('event.exploreDone', { unit: t(`unit.${p.unit}`) });
    case 'underAttack': return t('event.underAttack', { settlement: p.settlement, kingdom: p.kingdom });
    case 'cityFailing': return t('event.cityFailing', { settlement: p.settlement, turns: p.turns });
    case 'divinePeace': return t('event.divinePeace', p);
    case 'divineAlliance': return t('event.divineAlliance', p);
    case 'challenge': return t('event.challenge', { challenge: t(`challenge.${p.challenge}.title`) });
    case 'scenarioStart': return t('event.scenarioStart', p);
    default: return t('event.unknown');
  }
}

function eventVisibleToPlayer(event) {
  if (!event) return false;
  if (!isLead(world)) return true;
  const campaign = world.campaign;
  const player = playerKingdom(world);
  if (!campaign || !player) return true;
  if (event.key === 'met' || event.key === 'warning' || event.key === 'exploreDone' || event.key === 'unitBuilt') return true;
  const metSet = new Set(Array.isArray(campaign.met) ? campaign.met : []);
  if (event.kingdomId && event.kingdomId !== player.id && !metSet.has(event.kingdomId)) return false;
  const params = event.params || {};
  const nameToId = new Map();
  for (const kingdom of world.kingdoms || []) if (kingdom?.name) nameToId.set(kingdom.name, kingdom.id);
  for (const key of ['a', 'b', 'winner', 'loser', 'enemy', 'ally', 'kingdom']) {
    const id = nameToId.get(params[key]);
    if (id && id !== player.id && !metSet.has(id)) return false;
  }
  return true;
}

function openChronicle(filter = {}) {
  let activeFilter = state.chronicleFilter || 'all';
  if (filter.category) activeFilter = filter.category;
  const container = h('div');
  const drawInto = (host, extraFilter, category) => {
    activeFilter = category;
    state.chronicleFilter = category;
    host.replaceChildren(drawLocal(extraFilter, category));
  };
  const drawLocal = (extraFilter, category) => {
    const list = [...world.events].reverse().filter((event) => {
      if (!eventVisibleToPlayer(event)) return false;
      if (extraFilter.settlementId && event.settlementId !== extraFilter.settlementId) return false;
      if (extraFilter.kingdomId && event.kingdomId !== extraFilter.kingdomId) return false;
      if (category !== 'all' && event.category !== category) return false;
      return true;
    }).slice(0, 180);
    const filters = h('div', { class: 'pc-chip-scroll' },
      ...['all', 'settlement', 'kingdom', 'diplomacy', 'war', 'technology', 'disaster', 'trade', 'succession', 'rebellion'].map((entry) => h('button', {
        type: 'button', class: `pc-chip${category === entry ? ' active' : ''}`,
        'aria-pressed': category === entry ? 'true' : 'false',
        onclick: () => drawInto(container, extraFilter, entry),
      }, t(`chronicle.${entry}`))),
    );
    const entries = h('div', { class: 'pc-event-list' });
    for (const event of list) {
      entries.append(h('button', {
        type: 'button', class: 'pc-event',
        onclick: () => {
          if (event.x != null) {
            closeSheet(false);
            flyTo(event.x, event.y, Math.max(renderer.minZoom() * 2.3, 8));
          }
        },
      },
        h('span', { class: `pc-event-mark ${event.category}` }),
        h('span', { class: 'pc-event-body' }, h('strong', {}, eventText(event)), h('small', {}, t('worldYear', { year: event.year }))),
      ));
    }
    return h('div', { class: 'pc-chronicle' },
      filters,
      h('p', { class: 'pc-note' }, t('chronicle.tapToVisit')),
      entries,
      !list.length ? h('p', { class: 'pc-empty' }, t('chronicle.empty')) : null,
    );
  };
  container.append(drawLocal(filter, activeFilter));
  const visibleCount = world.events.filter((event) => eventVisibleToPlayer(event)).length;
  showSheet({
    title: t('chronicle'),
    subtitle: `${visibleCount} ${t('chronicle.entries')}`,
    body: container,
    iconName: 'history',
    tall: true,
    onClose: () => { state.chronicleFilter = activeFilter; },
  });
}

// MARK: - Statistics

function sparkline(values, color = '#e4c46f') {
  const ns = 'http://www.w3.org/2000/svg';
  const width = 320;
  const height = 96;
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
  svg.setAttribute('class', 'pc-chart');
  const safe = values.length ? values : [0, 0];
  const max = Math.max(1, ...safe);
  const min = Math.min(0, ...safe);
  const span = max - min || 1;
  const points = safe.map((value, index) => {
    const x = safe.length <= 1 ? 0 : (index / (safe.length - 1)) * width;
    const y = height - ((value - min) / span) * (height - 10) - 5;
    return [x, y];
  });
  for (let i = 1; i <= 3; i += 1) {
    const line = document.createElementNS(ns, 'line');
    line.setAttribute('x1', '0');
    line.setAttribute('x2', String(width));
    line.setAttribute('y1', String((height / 4) * i));
    line.setAttribute('y2', String((height / 4) * i));
    line.setAttribute('stroke', 'rgba(230,220,190,0.12)');
    line.setAttribute('stroke-width', '1');
    svg.append(line);
  }
  const area = document.createElementNS(ns, 'path');
  const path = `M0 ${height} ${points.map(([x, y]) => `L${x} ${y}`).join(' ')} L${width} ${height} Z`;
  area.setAttribute('d', path);
  area.setAttribute('fill', 'rgba(228,196,111,0.14)');
  svg.append(area);
  const line = document.createElementNS(ns, 'polyline');
  line.setAttribute('points', points.map(([x, y]) => `${x},${y}`).join(' '));
  line.setAttribute('fill', 'none');
  line.setAttribute('stroke', color);
  line.setAttribute('stroke-width', '2');
  line.setAttribute('stroke-linejoin', 'round');
  line.setAttribute('stroke-linecap', 'round');
  svg.append(line);
  return svg;
}

function openStats() {
  const body = () => {
    recordHistory(world, true);
    const snapshot = takeSnapshot(world);
    const births = birthsInLastYear(world);
    const animals = animalCounts(world);
    const populations = world.history.map((point) => point.population);
    const active = knownKingdoms();
    const knownIds = new Set(active.map((kingdom) => kingdom.id));
    const trades = world.tradeRoutes.filter((route) => {
      if (!route.active) return false;
      if (!isLead(world)) return true;
      const a = world.maps.settlements.get(route.a);
      const b = world.maps.settlements.get(route.b);
      return a && b && knownIds.has(a.kingdomId) && knownIds.has(b.kingdomId);
    }).length;
    let totalTerritory = 0;
    for (const owner of world.owner) if (owner && (!isLead(world) || knownIds.has(owner))) totalTerritory += 1;
    const kingdoms = active.slice().sort((a, b) => (b.military || 0) - (a.military || 0)).slice(0, 12);
    const knownWars = active.reduce((sum, kingdom) => sum + warsFor(world, kingdom)
      .filter((other) => !isLead(world) || isKingdomKnown(other.id)).length, 0) / 2;
    const visiblePopulation = isLead(world)
      ? world.humans.reduce((sum, human) => (human.alive && isKingdomKnown(human.kingdomId) ? sum + 1 : sum), 0)
      : snapshot.population;
    return h('div', { class: 'pc-stats-sheet' },
      h('div', { class: 'pc-chart-head' }, h('span', {}, t('stats.populationOverTime')), h('strong', {}, `${number(isLead(world) ? visiblePopulation : snapshot.population)} ${t('people')}`)),
      sparkline(populations),
      h('div', { class: 'pc-chart-axis' }, h('span', {}, t('worldYear', { year: world.history[0]?.year || 0 })), h('span', {}, t('worldYear', { year: yearOf(world.tick) }))),
      h('div', { class: 'pc-metric-grid four' },
        metricBox(t('stats.totalPopulation'), number(isLead(world) ? visiblePopulation : snapshot.population)),
        metricBox(t('stats.totalSettlements'), number(snapshot.settlements)),
        metricBox(t('stats.totalKingdoms'), number(active.length)),
        metricBox(t('stats.animalLife'), number(snapshot.animals)),
        metricBox(t('stats.births'), number(births.births), 'good'),
        metricBox(t('stats.deaths'), number(births.deaths), 'danger'),
        metricBox(t('stats.activeWars'), number(knownWars)),
        metricBox(t('stats.trade'), number(trades)),
        metricBox(t('stats.territorialChanges'), t('stats.territory', { n: number(totalTerritory) })),
        metricBox(t('stats.tradeGold'), number(world.stats.tradeGold || 0)),
        metricBox(t('stats.worldAge'), t('worldYear', { year: yearOf(world.tick) })),
        metricBox(t('stats.seed'), world.seedText || String(world.seed)),
      ),
      section(t('stats.populationByKingdom'), h('div', { class: 'pc-kingdom-stats' },
        ...kingdoms.map((kingdom) => {
          const population = world.humans.reduce((sum, human) => (human.alive && human.kingdomId === kingdom.id ? sum + 1 : sum), 0);
          const max = Math.max(1, ...kingdoms.map((candidate) => world.humans.reduce((sum, human) => (human.alive && human.kingdomId === candidate.id ? sum + 1 : sum), 0)));
          return h('button', {
            type: 'button', class: 'pc-kingdom-stat',
            onclick: () => { closeSheet(); openKingdomSheet(kingdom.id); },
          }, h('span', { class: 'pc-swatch', style: `background:${kingdom.color}` }), h('span', { class: 'pc-kingdom-stat-name' }, kingdom.name), h('span', { class: 'pc-kingdom-bar' }, h('i', { style: `width:${(population / max) * 100}%;background:${kingdom.color}` })), h('strong', {}, number(population)));
        }),
        !kingdoms.length ? h('p', { class: 'pc-muted' }, t('stats.noKingdoms')) : null,
      )),
      section(t('stats.animalLife'), h('div', { class: 'pc-tag-wrap' },
        ...Object.entries(animals).map(([kind, count]) => h('span', { class: 'pc-tag' }, `${t(`animal.${kind}`)} ${count}`)),
      )),
      section(t('stats.resourceFlow'), h('div', { class: 'pc-resource-grid' },
        ...['food', 'wood', 'stone', 'iron', 'gold'].map((key) => h('div', { class: 'pc-resource' },
          h('span', {}, t(`resource.${key}`)),
          h('strong', {}, number(world.stats.resourceProduced?.[key] || 0)),
        )),
      )),
      section(t('stats.eraDistribution'), h('div', { class: 'pc-era-list' },
        ...ERA_NAMES.map((era, index) => {
          const count = active.filter((kingdom) => kingdom.era === index).length;
          const max = Math.max(1, active.length);
          return count ? h('div', { class: 'pc-era-row' }, h('span', {}, t(`era.${era}`)), h('span', { class: 'pc-kingdom-bar' }, h('i', { style: `width:${(count / max) * 100}%;background:#d4ad5f` })), h('strong', {}, count)) : null;
        }),
      )),
      h('p', { class: 'pc-note' }, `${number(world.history.length)} ${t('stats.historyPoints')} · ${t('stats.seed')} ${world.seedText || world.seed}`),
    );
  };
  showSheet({ title: t('statistics'), subtitle: world.name, body, iconName: 'stats', tall: true });
}

function openChallenges() {
  const results = challengeStatus(world);
  const rows = results.map((result) => {
    const complete = result.complete || Boolean(world.challenges.completed[result.id]);
    const title = t(`challenge.${result.id}.title`);
    const description = t(`challenge.${result.id}.description`);
    return h('div', { class: `pc-challenge${complete ? ' complete' : ''}` },
      h('div', { class: 'pc-challenge-head' },
        h('strong', {}, title),
        complete ? h('span', { class: 'pc-badge' }, t('challengeComplete')) : h('span', { class: 'pc-challenge-value' }, `${Math.round(result.value * 100)}%`),
      ),
      h('p', {}, description),
      h('div', { class: 'pc-meter-track' }, h('div', { class: 'pc-meter-fill', style: `width:${Math.round(result.value * 100)}%` })),
      h('small', {}, t('challengeProgress', { current: result.detail, target: result.target })),
    );
  });
  showSheet({
    title: t('challenges'),
    subtitle: t('menu.challengesHint'),
    iconName: 'challenges',
    body: h('div', { class: 'pc-challenges' }, ...rows),
    tall: true,
  });
}

// MARK: - New world, scenarios, overlays

function openNewWorldSheet({ mode = 'free' } = {}) {
  const form = {
    type: 'continents',
    size: 128,
    mode: mode === 'observe' ? 'observe' : 'free',
    seed: rollSeed(),
    name: '',
    withLife: true,
  };
  const container = h('div', { class: 'pc-form' });
  const paint = () => {
    container.replaceChildren();
    const typeGrid = h('div', { class: 'pc-type-grid' },
      ...['continents', 'islands', 'archipelago', 'pangaea', 'desert', 'frozen', 'random', 'empty'].map((type) => h('button', {
        type: 'button', class: `pc-type${form.type === type ? ' active' : ''}`,
        'aria-pressed': form.type === type ? 'true' : 'false',
        onclick: () => { form.type = type; if (type === 'empty') form.withLife = false; paint(); },
      }, h('strong', {}, t(`worldType.${type}`)), h('small', {}, t(`worldTypeHint.${type}`)))),
    );
    container.append(
      section(t('mode'), h('div', { class: 'pc-segment' },
        h('button', { type: 'button', class: form.mode === 'free' ? 'active' : '', onclick: () => { form.mode = 'free'; paint(); } }, ic('terrain', 16), t('modeFree')),
        h('button', { type: 'button', class: form.mode === 'observe' ? 'active' : '', onclick: () => { form.mode = 'observe'; paint(); } }, ic('eye', 16), t('modeObservation')),
      ), h('p', { class: 'pc-note' }, form.mode === 'free' ? t('modeFreeHint') : t('modeObservationHint'))),
      section(t('worldType'), typeGrid),
      section(t('worldSize'), h('div', { class: 'pc-chip-row' },
        ...[[64, 'tiny'], [96, 'small'], [128, 'classic'], [192, 'large'], [256, 'huge']].map(([size, key]) => h('button', {
          type: 'button', class: `pc-chip${form.size === size ? ' active' : ''}`,
          'aria-pressed': form.size === size ? 'true' : 'false',
          onclick: () => { form.size = size; paint(); },
        }, `${t(`sizeOption.${key}`)} · ${size}`)),
      )),
      section(t('seed'), h('div', { class: 'pc-inline-field' },
        h('input', {
          class: 'pc-input', type: 'text', value: form.seed, maxlength: '40', placeholder: t('seedPlaceholder'),
          oninput: (event) => { form.seed = event.target.value; },
        }),
        h('button', { type: 'button', class: 'pc-button secondary compact', onclick: () => { form.seed = rollSeed(); paint(); } }, ic('world', 16), t('randomSeed')),
      )),
      section(t('worldName'), h('input', {
        class: 'pc-input', type: 'text', value: form.name, maxlength: '40', placeholder: t('worldNamePlaceholder'),
        oninput: (event) => { form.name = event.target.value; },
      })),
      form.type !== 'empty' ? h('label', { class: 'pc-toggle' },
        h('span', {}, t('startWithLife')),
        h('input', { type: 'checkbox', checked: form.withLife, onchange: (event) => { form.withLife = event.target.checked; } }),
      ) : null,
      h('p', { class: 'pc-note' }, t('regenerateHint')),
    );
  };
  paint();
  showSheet({
    title: t('newWorld'),
    subtitle: t('subtitle'),
    body: container,
    iconName: 'world',
    tall: true,
    actions: [
      h('button', { type: 'button', class: 'pc-button secondary', onclick: () => closeSheet() }, t('cancel')),
      h('button', {
        type: 'button', class: 'pc-button primary',
        onclick: async (event) => {
          const seed = form.seed.trim() || rollSeed();
          event.currentTarget.disabled = true;
          event.currentTarget.textContent = t('generating');
          toast(t('generating'));
          await new Promise((resolve) => requestAnimationFrame(() => resolve()));
          try {
            await saveAutosave(true);
            let next;
            if (form.mode === 'observe') {
              next = createObservationWorld({ seed, size: form.size, type: form.type });
              warmObservationWorld(next, form.size >= 192 ? 1 : 2);
            } else {
              next = generateWorld({
                seed,
                size: form.size,
                type: form.type,
                withLife: form.type === 'empty' ? false : form.withLife,
                mode: 'free',
              });
              if (form.withLife && form.type !== 'empty') runTicks(next, 90);
            }
            next.name = form.name.trim() || defaultWorldName(seed, form.type);
            installWorld(next, { freshView: true });
            toast(`${next.name} · ${t('worldYear', { year: yearOf(next.tick) })}`);
          } catch (error) {
            console.warn('Pocket Civilization: world generation failed', error);
            event.currentTarget.disabled = false;
            event.currentTarget.textContent = t('generateWorld');
            toast(t('worlds.loadFailed'));
          }
        },
      }, t('generateWorld')),
    ],
  });
}

/** Wonder picture for sheets, drawn by the same code as the map. */
function wonderArt(type) {
  const canvas = h('canvas', { class: 'pc-wonder-art', width: '256', height: '256', 'aria-hidden': 'true' });
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.translate(128, 226);
    drawBuildingArt(ctx, type, 0, 0);
  }
  return canvas;
}

const itemArtCache = new Map();

/** Cropped map drawing of a building, wonder or unit, so every card picture fills its frame. */
function itemArtSource(type, color, era) {
  const key = `${type}|${color}|${era}`;
  if (itemArtCache.has(key)) return itemArtCache.get(key);
  const source = h('canvas', { width: '256', height: '256' });
  const ctx = source.getContext('2d', { willReadFrequently: true });
  ctx.translate(128, 226);
  if (type === 'wealth') {
    for (const [x, count] of [[-44, 3], [44, 2], [0, 5]]) {
      for (let i = 0; i < count; i += 1) {
        ctx.beginPath();
        ctx.ellipse(x, -20 - i * 16, 40, 18, 0, 0, Math.PI * 2);
        ctx.fillStyle = i === count - 1 ? '#f1d27a' : '#d3a540';
        ctx.fill();
        ctx.strokeStyle = '#6b4810';
        ctx.lineWidth = 4;
        ctx.stroke();
      }
    }
  } else if (UNIT_INFO[type]) drawUnitFigures(ctx, type, 0, 0, 110, color);
  else drawBuildingArt(ctx, type, era, 0);
  const { data } = ctx.getImageData(0, 0, 256, 256);
  let [left, top, right, bottom] = [256, 256, 0, 0];
  for (let i = 3; i < data.length; i += 4) {
    if (data[i] < 90) continue;
    const x = (i >> 2) % 256;
    const y = (i >> 2) >> 8;
    left = Math.min(left, x);
    right = Math.max(right, x + 1);
    top = Math.min(top, y);
    bottom = Math.max(bottom, y + 1);
  }
  const art = { source, left, top, width: Math.max(1, right - left), height: Math.max(1, bottom - top) };
  itemArtCache.set(key, art);
  return art;
}

/** Card picture made by the same code as the map. */
function itemArt(type, color = '#c9a55a') {
  const canvas = h('canvas', { class: 'pc-item-art', width: '168', height: '168', 'aria-hidden': 'true', 'data-art': type });
  const { source, left, top, width, height } = itemArtSource(type, color, playerKingdom(world)?.era || 0);
  const scale = 152 / Math.max(width, height);
  const w = width * scale;
  const tall = height * scale;
  canvas.getContext('2d').drawImage(source, left, top, width, height, (168 - w) / 2, (168 - tall) / 2, w, tall);
  return canvas;
}

function openNewCampaignSheet({ welcome = false } = {}) {
  const replacing = isLead(world) && world.campaign?.turn >= 2 && !world.campaign?.outcome;
  const form = {
    type: 'continents',
    size: 128,
    rivals: 2,
    seed: rollSeed(),
    name: '',
    nation: defaultNation(),
    difficulty: settings.difficulty,
    mapOpen: false,
  };
  const container = h('div', { class: 'pc-form pc-campaign-form' });
  const nationName = (key) => NATIONS[key].name[t.locale === 'ko' ? 'ko' : 'en'];
  const startButton = h('button', { type: 'button', class: 'pc-button primary', onclick: () => start() });
  const paint = () => {
    startButton.textContent = tCampaign('campaign.startAs', { name: nationName(form.nation) });
    container.replaceChildren();
    if (replacing) {
      container.append(h('p', { class: 'pc-campaign-warning' }, t('campaign.replaceWarning')));
    }
    const types = ['continents', 'islands', 'archipelago', 'pangaea', 'desert', 'frozen'];
    const typeGrid = h('div', { class: 'pc-type-grid' },
      ...types.map((type) => h('button', {
        type: 'button', class: `pc-type${form.type === type ? ' active' : ''}`,
        'aria-pressed': form.type === type ? 'true' : 'false',
        onclick: () => { form.type = type; paint(); },
      }, h('strong', {}, t(`worldType.${type}`)), h('small', {}, t(`worldTypeHint.${type}`)))),
    );
    const sizeRow = h('div', { class: 'pc-chip-row' },
      ...[[64, 'tiny'], [96, 'small'], [128, 'classic'], [192, 'large'], [256, 'huge']].map(([size, key]) => h('button', {
        type: 'button', class: `pc-chip${form.size === size ? ' active' : ''}`,
        'aria-pressed': form.size === size ? 'true' : 'false',
        onclick: () => { form.size = size; paint(); },
      }, `${t(`sizeOption.${key}`)} · ${size}`)),
    );
    const rivalRow = h('div', { class: 'pc-chip-row' },
      ...[1, 2, 3].map((count) => h('button', {
        type: 'button', class: `pc-chip${form.rivals === count ? ' active' : ''}`,
        'aria-pressed': form.rivals === count ? 'true' : 'false',
        onclick: () => { form.rivals = count; paint(); },
      }, count === 1 ? t('campaign.rivalOne') : t('campaign.rivals', { n: count }))),
    );
    const nationGrid = h('div', { class: 'pc-type-grid pc-nation-grid' },
      ...NATION_KEYS.map((key) => {
        const nation = NATIONS[key];
        return h('button', {
          type: 'button', class: `pc-type pc-nation${form.nation === key ? ' active' : ''}`, 'data-nation': key,
          'aria-pressed': form.nation === key ? 'true' : 'false',
          autofocus: form.nation === key,
          onclick: () => { form.nation = key; paint(); container.querySelector(`[data-nation="${key}"]`)?.focus(); },
        },
          h('span', { class: 'pc-banner', style: bannerStyle(nation.banner, nation.color) }, bannerGlyph(nation.banner)),
          h('span', { class: 'pc-nation-text' },
            h('strong', {}, nationName(key)),
            h('small', {}, bonusText(t, nation.bonus))));
      }),
    );
    const rivalShare = DIFFICULTIES[form.difficulty];
    const difficultyRow = h('div', { class: 'pc-chip-row' },
      ...Object.keys(DIFFICULTIES).map((key) => h('button', {
        type: 'button', class: `pc-chip${form.difficulty === key ? ' active' : ''}`, 'data-difficulty': key,
        'aria-pressed': form.difficulty === key ? 'true' : 'false',
        onclick: () => { form.difficulty = key; paint(); container.querySelector(`[data-difficulty="${key}"]`)?.focus(); },
      }, t(`campaign.difficulty.${key}`))),
    );
    container.append(
      welcome ? nationGrid : section(t('campaign.chooseNation'), nationGrid),
      section(t('campaign.difficultyTitle'), difficultyRow, h('p', { class: 'pc-note' }, t(`campaign.difficultyHint.${form.difficulty}`, {
        science: Math.round(Math.abs(rivalShare.science || 0) * 100),
        strength: Math.round(Math.abs(rivalShare.strength || 0) * 100),
      }))),
    );
    const map = h('details', { class: 'pc-map-settings', ontoggle: (event) => { form.mapOpen = event.currentTarget.open; } });
    map.open = form.mapOpen;
    map.append(
      h('summary', {}, t('campaign.mapSettings')),
      section(t('worldType'), typeGrid),
      section(t('worldSize'), sizeRow),
      section(t('campaign.fields.rivals'), rivalRow),
      section(t('seed'), h('div', { class: 'pc-inline-field' },
        h('input', {
          class: 'pc-input', type: 'text', value: form.seed, maxlength: '40', placeholder: t('seedPlaceholder'),
          oninput: (event) => { form.seed = event.target.value; },
        }),
        h('button', {
          type: 'button', class: 'pc-button secondary compact',
          onclick: () => { form.seed = rollSeed(); paint(); },
        }, ic('world', 16), t('randomSeed')),
      )),
      section(t('campaign.fields.civName'), h('input', {
        class: 'pc-input', type: 'text', value: form.name, maxlength: '40', placeholder: t('campaign.fields.civNamePlaceholder'),
        oninput: (event) => { form.name = event.target.value; },
      })),
    );
    container.append(map);
    if (!welcome) container.append(h('p', { class: 'pc-note' }, t('regenerateHint')));
  };
  const start = async () => {
    const seed = form.seed.trim() || rollSeed();
    startButton.disabled = true;
    startButton.textContent = t('campaign.founding');
    await new Promise((resolve) => requestAnimationFrame(() => resolve()));
    try {
      await saveAutosave(true);
      const next = createCampaign({
        seed,
        size: form.size,
        type: form.type,
        rivals: form.rivals,
        name: form.name.trim() || undefined,
        nation: form.nation,
        difficulty: form.difficulty,
      });
      settings.nation = form.nation;
      settings.difficulty = form.difficulty;
      persistSettings();
      installWorld(next, { freshView: true });
      toast(t('campaign.started', { name: next.name }));
    } catch (error) {
      console.warn('Pocket Civilization: campaign creation failed', error);
      startButton.disabled = false;
      paint();
      toast(t('campaign.cannotDo'));
    }
  };
  paint();
  showSheet({
    onClose: welcome ? () => {
      choosingNation = false;
      saveAutosave(true);
    } : null,
    title: t(welcome ? 'campaign.chooseNation' : 'campaign.new'),
    subtitle: t(welcome ? 'campaign.welcomeHint' : 'campaign.newHint'),
    body: container,
    iconName: 'civ',
    tall: true,
    actions: [
      welcome ? null : h('button', { type: 'button', class: 'pc-button secondary', onclick: () => closeSheet() }, t('cancel')),
      startButton,
    ].filter(Boolean),
  });
}

function openScenarios() {
  const start = async (id) => {
    closeSheet();
    toast(t('generating'));
    try {
      await saveAutosave(true);
      const next = createScenario(id);
      if (!next) {
        toast(t('worlds.loadFailed'));
        return;
      }
      next.name = t(`scenario.${id}.name`);
      installWorld(next, { freshView: true });
      toast(next.name);
    } catch (error) {
      console.warn('Pocket Civilization: scenario creation failed', error);
      toast(t('worlds.loadFailed'));
    }
  };
  const body = h('div', { class: 'pc-scenario-list' },
    ...SCENARIO_KEYS.map((id, index) => h('div', { class: 'pc-scenario' },
      h('div', { class: 'pc-scenario-index' }, String(index + 1).padStart(2, '0')),
      h('div', { class: 'pc-scenario-text' },
        h('strong', {}, t(`scenario.${id}.name`)),
        h('small', {}, t(`scenario.${id}.subtitle`)),
        h('p', {}, t(`scenario.${id}.description`)),
      ),
      h('button', { type: 'button', class: 'pc-button primary compact', onclick: () => start(id) }, t('startScenario')),
    )),
  );
  showSheet({
    title: t('scenarios'),
    subtitle: t('regenerateHint'),
    body,
    iconName: 'scenario',
    tall: true,
  });
}

function openOverlays() {
  const current = state.overlay;
  const body = h('div', { class: 'pc-overlay-list' },
    ...OVERLAY_IDS.map((id) => {
      const stops = overlayStops(id);
      const style = stops
        ? `background:linear-gradient(90deg,${stops.map((color) => `rgb(${color[0]},${color[1]},${color[2]})`).join(',')})`
        : id === 'kingdoms'
          ? 'background:linear-gradient(90deg,#4f8fca 0 33%,#d6a33e 33% 66%,#d95f4b 66%)'
          : id === 'trade'
            ? 'background:repeating-linear-gradient(90deg,#e4c46f 0 6px,transparent 6px 12px),#233b3b'
            : 'background:linear-gradient(90deg,#17344a,#4b7a4b,#d9c47a)';
      return h('button', {
        type: 'button', class: `pc-overlay-row${current === id ? ' active' : ''}`,
        onclick: () => {
          state.overlay = id;
          settings.overlay = id;
          renderer.setOverlay(id);
          lastLegendSignature = '';
          saveSettingsSoon();
          paintChrome();
          closeSheet();
        },
      }, h('span', { class: 'pc-overlay-swatch', style }), h('span', { class: 'pc-overlay-text' }, h('strong', {}, t(`overlayName.${id}`)), h('small', {}, t(`overlayHint.${id}`))));
    }),
  );
  showSheet({ title: t('overlay'), subtitle: t(`overlayName.${current}`), body, iconName: 'overlay' });
}

// MARK: - Saves, import and export

function payloadFor({ thumbnail = thumbnailCache, withThumbnail = false } = {}) {
  return serializeWorld(world, {
    name: world.name,
    thumbnail: withThumbnail ? (renderer.thumbnail() || thumbnail) : thumbnail,
    settings: { ...settings, camera: renderer.getCamera(), speed: state.speed, overlay: state.overlay, brush: state.brush },
  });
}


async function shareWorld() {
  try {
    const payload = payloadFor({ withThumbnail: true });
    const json = JSON.stringify(payload);
    const filename = `${fileStem(world.name)}-${yearOf(world.tick)}.json`;
    const file = typeof File !== 'undefined' ? new File([json], filename, { type: 'application/json' }) : null;
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function' && file && (!navigator.canShare || navigator.canShare({ files: [file] }))) {
      await navigator.share({
        title: world.name,
        text: `${world.name} · ${t('worldYear', { year: yearOf(world.tick) })} · ${number(livingHumans(world).length)} ${t('people')}`,
        files: [file],
      });
      return;
    }
    const ok = await copyText(json);
    toast(ok ? t('worlds.copied') : t('worlds.exportFailed'));
  } catch (error) {
    if (error?.name !== 'AbortError') {
      console.warn('Pocket Civilization: share failed', error);
      toast(t('worlds.exportFailed'));
    }
  }
}

/** Resolves to the error when the save failed, so a caller can tell the player. */
function saveAutosave(force = false) {
  if (!world || choosingNation) return Promise.resolve();
  if (!force && !settings.autoSave) return Promise.resolve();
  let payload;
  try {
    const now = Date.now();
    const freshThumbnail = now - lastThumbnailAt > 60000 ? renderer.thumbnail() : null;
    if (freshThumbnail) {
      thumbnailCache = freshThumbnail;
      lastThumbnailAt = now;
    }
    // Capture the snapshot now, then write queued copies in order. This keeps
    // an explicit "save before replacing the world" from racing a periodic save.
    payload = payloadFor({ thumbnail: thumbnailCache });
  } catch (error) {
    console.warn('Pocket Civilization: autosave snapshot failed', error);
    return Promise.resolve(error);
  }
  const lead = isLead(world);
  const slot = lead ? 'campaignAutosave' : 'autosave';
  const slotMode = lead ? 'lead' : 'sandbox';
  settings.lastMode = slotMode;
  if (lead) campaignSaveTurn = world.campaign?.turn || 1;
  else {
    sandboxSaveAvailable = true;
    sandboxSaveMeta = payload.meta || null;
  }
  autosaveQueue = autosaveQueue
    .then(async () => {
      await store.set(slot, payload);
      await store.set('settings', { ...settings, lastMode: slotMode });
      lastAutoSavedAt = payload.meta.savedAt;
    })
    .catch((error) => {
      console.warn('Pocket Civilization: autosave failed', error);
      return error;
    });
  return autosaveQueue;
}

async function continueStoredAutosave(slot) {
  closeSheet();
  try {
    const payload = await store.get(slot);
    if (!payload || !payload.format) {
      toast(t('worlds.loadFailed'));
      return;
    }
    const loaded = deserializeWorld(payload);
    const wantLead = slot === 'campaignAutosave';
    if (isLead(loaded.world) !== wantLead) {
      toast(t('worlds.loadFailed'));
      return;
    }
    await saveAutosave(true);
    const savedSettings = payload.meta?.settings;
    if (savedSettings) {
      applySavedSettings(savedSettings);
      state.overlay = OVERLAY_IDS.includes(settings.overlay) ? settings.overlay : 'natural';
      state.brush = [1, 3, 5, 7].includes(settings.brush) ? settings.brush : 3;
      renderer.showLabels = settings.showLabels !== false;
      renderer.setOverlay(state.overlay);
    }
    installWorld(loaded.world, {
      camera: savedSettings?.camera,
      freshView: true,
      silent: true,
      campaignIntro: !wantLead,
    });
    await saveAutosave(true);
    toast(t('worlds.loaded'));
  } catch (error) {
    console.warn('Pocket Civilization: stored world could not be opened', error);
    toast(t('worlds.loadFailed'));
  }
}

function persistSettings() {
  settings.camera = renderer?.getCamera() || settings.camera;
  settings.speed = state.speed;
  settings.overlay = state.overlay;
  settings.brush = state.brush;
  store.set('settings', settings).catch(() => {});
}

function saveSettingsSoon() {
  clearTimeout(settingsSaveTimer);
  settingsSaveTimer = setTimeout(persistSettings, 700);
}

function formatWhen(iso) {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  try {
    return new Intl.DateTimeFormat(t.locale, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }).format(date);
  } catch {
    return date.toLocaleString();
  }
}

function fileStem(name) {
  return String(name || 'pocket-civilization').toLowerCase().replace(/[^a-z0-9\uac00-\ud7a3]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48) || 'pocket-civilization';
}

function downloadBlob(blob, filename) {
  try {
    const url = URL.createObjectURL(blob);
    const link = h('a', { href: url, download: filename, class: 'pc-download' });
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
    return true;
  } catch {
    return false;
  }
}

async function saveCopy() {
  const suggested = `${world.name} ${t('worlds.saveCopy')}`;
  let name;
  try {
    name = window.prompt(t('worlds.namePrompt'), suggested);
  } catch {
    name = suggested;
  }
  if (name == null) return;
  name = String(name).trim().slice(0, 40) || suggested;
  world.name = name;
  ui.worldName.replaceChildren(h('span', { class: 'pc-kicker' }, t('title')), h('strong', {}, world.name));
  try {
    const payload = payloadFor({ withThumbnail: true });
    payload.meta.name = name;
    const entry = { id: `w${Date.now()}`, payload };
    savedWorlds.unshift(entry);
    while (savedWorlds.length > MAX_SAVED_WORLDS) savedWorlds.pop();
    await store.set('worlds', savedWorlds);
    await saveAutosave(true);
    toast(t('worlds.saved'));
    openSaves();
  } catch (error) {
    console.warn(error);
    toast(t('worlds.saveFailed'));
  }
}

function openSaves() {
  const body = () => {
    const current = h('div', { class: 'pc-current-world' },
      thumbnailCache ? h('img', { class: 'pc-thumb', src: thumbnailCache, alt: '' }) : h('div', { class: 'pc-thumb placeholder' }),
      h('div', { class: 'pc-current-meta' },
        h('strong', {}, world.name),
        h('small', {}, `${t(`worldType.${world.type}`)} · ${t('worldYear', { year: yearOf(world.tick) })} · ${number(livingHumans(world).length)} ${t('people')}`),
        h('small', {}, lastAutoSavedAt ? `${t('worlds.autosaved')} · ${formatWhen(lastAutoSavedAt)}` : t('worlds.noAutosave')),
      ),
    );
    const savedRows = savedWorlds.map((entry) => {
      const meta = entry.payload?.meta || {};
      return h('div', { class: 'pc-save-row' },
        meta.thumbnail ? h('img', { class: 'pc-thumb small', src: meta.thumbnail, alt: '' }) : h('div', { class: 'pc-thumb small placeholder' }),
        h('div', { class: 'pc-save-meta' },
          h('strong', {}, meta.name || t('worlds.currentWorld')),
          h('small', {}, `${t('worldYear', { year: meta.year || 0 })} · ${number(meta.population || 0)} ${t('people')} · ${formatWhen(meta.savedAt)}`),
        ),
        h('div', { class: 'pc-save-actions' },
          h('button', { type: 'button', class: 'pc-link', onclick: () => loadSaved(entry) }, t('worlds.loadWorld')),
          h('button', { type: 'button', class: 'pc-link danger', onclick: () => deleteSaved(entry) }, t('worlds.deleteWorld')),
        ),
      );
    });
    return h('div', { class: 'pc-saves' },
      h('div', { class: 'pc-save-actions primary-actions' },
        h('button', { type: 'button', class: 'pc-button primary', onclick: saveCopy }, ic('save', 16), t('worlds.saveCopy')),
        h('button', { type: 'button', class: 'pc-button secondary', onclick: () => { closeSheet(); fileInput.click(); } }, ic('world', 16), t('worlds.importJson')),
        h('button', { type: 'button', class: 'pc-button secondary', onclick: shareWorld }, ic('overlay', 16), t('worlds.shareCurrent')),
      ),
      section(t('worlds.currentWorld'), current),
      section(t('worlds.savedWorlds'), savedRows.length ? h('div', { class: 'pc-save-list' }, ...savedRows) : h('p', { class: 'pc-muted' }, t('worlds.noSaved'))),
      section(t('worlds.exportJson'), h('div', { class: 'pc-save-actions wrap' },
        h('button', { type: 'button', class: 'pc-button secondary', onclick: exportJson }, ic('save', 16), t('worlds.exportJson')),
        h('button', { type: 'button', class: 'pc-button secondary', onclick: exportPng }, ic('overlay', 16), t('worlds.exportPng')),
        h('button', { type: 'button', class: 'pc-button secondary', onclick: copyWorldJson }, ic('history', 16), t('worlds.copyJson')),
      )),
      h('p', { class: 'pc-note' }, t('worlds.memoryNote')),
      h('button', { type: 'button', class: 'pc-button danger block', onclick: resetWorld }, t('worlds.resetWorld')),
    );
  };
  showSheet({
    title: t('saves'),
    subtitle: world.name,
    body,
    iconName: 'save',
    tall: true,
  });
}

async function loadSaved(entry) {
  const name = entry.payload?.meta?.name || t('worlds.currentWorld');
  if (!window.confirm(t('worlds.loadConfirm', { name }))) return;
  closeSheet();
  await saveAutosave(true);
  try {
    const loaded = deserializeWorld(entry.payload);
    const problems = validateWorldGraph(loaded.world);
    if (problems.length) console.warn('Pocket Civilization: repaired imported world', problems.slice(0, 8));
    const savedSettings = entry.payload.meta?.settings;
    if (savedSettings) {
      applySavedSettings(savedSettings);
      state.overlay = OVERLAY_IDS.includes(settings.overlay) ? settings.overlay : 'natural';
      state.brush = [1, 3, 5, 7].includes(settings.brush) ? settings.brush : 3;
      renderer.showLabels = settings.showLabels !== false;
    }
    installWorld(loaded.world, { camera: savedSettings?.camera, freshView: true, silent: true });
    await saveAutosave(true);
    toast(t('worlds.loaded'));
  } catch (error) {
    console.warn(error);
    toast(t('worlds.loadFailed'));
  }
}

async function deleteSaved(entry) {
  const name = entry.payload?.meta?.name || t('worlds.currentWorld');
  if (!window.confirm(t('worlds.deleteConfirm', { name }))) return;
  savedWorlds = savedWorlds.filter((candidate) => candidate.id !== entry.id);
  await store.set('worlds', savedWorlds);
  toast(t('worlds.deleteSaved'));
  openSaves();
}

async function exportJson() {
  try {
    const payload = payloadFor({ withThumbnail: true });
    const text = JSON.stringify(payload);
    const blob = new Blob([text], { type: 'application/json' });
    if (!downloadBlob(blob, `${fileStem(world.name)}-${yearOf(world.tick)}.json`)) toast(t('worlds.exportFailed'));
    else toast(t('worlds.exportStarted'));
  } catch {
    toast(t('worlds.exportFailed'));
  }
}

async function copyWorldJson() {
  try {
    const text = stringifyWorld(world, {
      name: world.name,
      thumbnail: thumbnailCache,
      settings: { ...settings, camera: renderer.getCamera(), speed: state.speed, overlay: state.overlay, brush: state.brush, historyInterval: world.historyInterval },
    });
    const ok = await copyText(text);
    toast(ok ? t('worlds.copied') : t('worlds.exportFailed'));
  } catch {
    toast(t('worlds.exportFailed'));
  }
}

async function exportPng() {
  try {
    const canvas = renderer.exportCanvas(state.overlay, {
      title: world.name,
      line: `${t('worldYear', { year: yearOf(world.tick) })} · ${number(livingHumans(world).length)} ${t('people')} · ${number(world.settlements.filter((settlement) => settlement.alive).length)} ${t('settlements')} · ${number(activeKingdoms(world).length)} ${t('kingdoms')} · ${t('stats.seed')} ${world.seedText || world.seed}`,
    });
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
    if (!blob) throw new Error('No PNG');
    if (!downloadBlob(blob, `${fileStem(world.name)}-${yearOf(world.tick)}.png`)) throw new Error('No download');
    toast(t('worlds.exportStarted'));
  } catch (error) {
    console.warn(error);
    toast(t('worlds.exportFailed'));
  }
}

async function importFile(file) {
  if (!file) return;
  fileInput.value = '';
  if (file.size > MAX_IMPORT_BYTES) {
    toast(t('worlds.fileTooBig'));
    return;
  }
  try {
    const text = await file.text();
    const imported = parseWorld(text);
    const problems = validateWorldGraph(imported.world);
    if (problems.length > 24) throw new Error('invalid graph');
    closeSheet();
    await saveAutosave(true);
    imported.world.name = imported.meta?.name || imported.world.name;
    installWorld(imported.world, { camera: imported.meta?.settings?.camera, freshView: true, silent: true });
    await saveAutosave(true);
    toast(t('worlds.imported'));
  } catch (error) {
    console.warn('Pocket Civilization: import failed', error);
    toast(t('worlds.importInvalid'));
  }
}

async function resetWorld() {
  if (!window.confirm(t('worlds.resetConfirm'))) return;
  closeSheet();
  await autosaveQueue.catch(() => {});
  try {
    await store.delete('campaignAutosave');
    await store.delete('autosave');
  } catch (error) {
    console.warn('Pocket Civilization: autosave slots could not be cleared', error);
  }
  campaignSaveTurn = 0;
  sandboxSaveAvailable = false;
  sandboxSaveMeta = null;
  const seed = rollSeed();
  const next = generateWorld({ seed, size: 128, type: 'continents', withLife: true, mode: 'free' });
  runTicks(next, 360);
  next.name = defaultWorldName(seed, 'continents');
  installWorld(next, { freshView: true, silent: true });
  await saveAutosave(true);
  toast(t('newWorld'));
}

// MARK: - Options

function openSettings() {
  const body = h('div', { class: 'pc-settings' },
    toggleRow(t('settings.autoCamera'), settings.autoCamera, (checked) => {
      settings.autoCamera = checked;
      saveSettingsSoon();
    }, t('settings.autoCameraHint')),
    toggleRow(t('settings.autoSave'), settings.autoSave, (checked) => {
      settings.autoSave = checked;
      saveSettingsSoon();
    }),
    toggleRow(t('settings.showLabels'), settings.showLabels !== false, (checked) => {
      settings.showLabels = checked;
      renderer.showLabels = checked;
      saveSettingsSoon();
    }),
    toggleRow(t('settings.reduceMotion'), settings.reduceMotion, (checked) => {
      settings.reduceMotion = checked;
      renderer.reducedMotion = checked;
      saveSettingsSoon();
    }),
    section(t('settings.history'), h('select', {
      class: 'pc-input',
      onchange: (event) => {
        const value = Number(event.target.value);
        if (![15, 30, 90, 360].includes(value)) return;
        settings.historyInterval = value;
        world.historyInterval = value;
        saveSettingsSoon();
        toast(t('settings.historyHint'));
      },
    },
      ...[15, 30, 90, 360].map((value) => h('option', {
        value,
        selected: settings.historyInterval === value,
      }, `${t(value === 15 ? 'settings.historyDetailed' : value === 30 ? 'settings.historyBalanced' : value === 90 ? 'settings.historySeasonal' : 'settings.historyYearly')} · ${value}`)),
    ), h('p', { class: 'pc-note' }, t('settings.historyHint'))),
    h('p', { class: 'pc-note' }, t('settings.resetHint')),
  );
  showSheet({ title: t('settings'), body, iconName: 'settings' });
}

function toggleRow(label, checked, onchange, hint = '') {
  return h('label', { class: 'pc-toggle-row' },
    h('span', {}, h('strong', {}, label), hint ? h('small', {}, hint) : null),
    h('input', { type: 'checkbox', checked, onchange: (event) => onchange(event.target.checked) }),
  );
}

// MARK: - Keyboard

function onKeyDown(event) {
  if (isLead(world)) {
    if (activeDialog) {
      if (event.key === 'Escape') {
        event.preventDefault();
        closeSheet();
      }
      return;
    }
    const active = document.activeElement;
    const onCanvas = active === canvas;
    const onDocument = !active || active === document.body || active === document.documentElement;
    if (!onCanvas && !onDocument) return;
    const target = event.target;
    if (target instanceof HTMLElement && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return;
    if (event.key === 'Enter' || event.key === ' ' || event.code === 'Space') {
      event.preventDefault();
      if (!event.repeat) campaignUi?.triggerAction();
    }
    return;
  }
  if (activeDialog && event.key !== 'Escape') return;
  const target = event.target;
  if (target instanceof HTMLElement && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return;
  if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'z') {
    event.preventDefault();
    doUndo();
    return;
  }
  if (event.key === ' ') {
    event.preventDefault();
    togglePause();
    return;
  }
  if (event.key === 'Escape' && !activeDialog) {
    setTool(null);
    state.trayOpen = false;
    paintChrome();
  }
}

// MARK: - Boot

buildShell();
renderer = new WorldRenderer(canvas, world);
renderer.stageNames = STAGE_KEYS.map((key) => t(`stage.${key}`));
renderer.resize(stage.clientWidth, stage.clientHeight);
makeController();
campaignUi = createCampaignUI({
  t: tCampaign, h, ic, number, bannerStyle, bannerGlyph,
  getWorld: () => world,
  getRenderer: () => renderer,
  flyTo,
  stopCameraFlight,
  showSheet,
  closeSheet,
  toast,
  saveNow: () => saveAutosave(true),
  isReducedMotion: () => Boolean(settings.reduceMotion),
  openNewCampaignSheet,
  eventText,
  growthStatus,
  militaryPower,
  maxMoves,
  wonderArt,
  itemArt,
  openCityInfo: (id) => openSelection({ type: 'settlement', id }),
  guide: {
    wants: (step) => !settings.guideOff && !settings.guideSeen.includes(step),
    done: (step) => {
      if (settings.guideSeen.includes(step)) return;
      settings.guideSeen = [...settings.guideSeen, step];
      saveSettingsSoon();
    },
    stop: () => {
      settings.guideOff = true;
      saveSettingsSoon();
    },
  },
  syncViewInsets,
  isLead,
  playerKingdom,
  activeSettlements,
  activeKingdoms,
  ERA_NAMES,
  STAGE_KEYS,
  BUILDING_INFO,
  totalTech,
  seasonOf,
  yearOf,
  sciencePerTurn,
  goldPerTurn,
  researchOptions,
  setResearch,
  productionOptions,
  setProduction,
  productionStatus,
  buyProduction,
  cityProduction,
  pendingDecisions,
  completeTurn,
  diplomacyOptions,
  performDiplomacy,
  resolveOffer,
  victoryStatus,
  stepWorld,
  TURN_TICKS,
  UNIT_INFO,
  reachableTiles,
  pathPreview,
  moveUnit,
  setStance,
  citySite,
  suggestedSites,
  foundCity,
  attackPreview,
  attackTargets,
  attack,
  canExplore,
  isExplored,
  isVisible,
});
campaignUi.mount({
  topRow: ui.top.querySelector('.pc-top-row'),
  top: ui.top,
  bottom: ui.bottom,
  stage,
});
renderer.labelDetail = (settlement) => campaignUi?.labelDetail(settlement) || null;
campaignUi.attach(world);
syncCampaignIntro();
renderer.setOverlay(state.overlay);
renderer.showLabels = settings.showLabels !== false;
renderer.reducedMotion = Boolean(settings.reduceMotion);
ui.worldName.replaceChildren(h('span', { class: 'pc-kicker' }, t('title')), h('strong', {}, world.name));
// Render the chrome once so inset measurement includes the campaign or village cards.
paintChrome(true);
const initialCamera = validateCamera(settings.camera);
if (initialCamera) renderer.setCamera(initialCamera);
else focusInitial();
if (world.mode === 'observe') {
  // Observation worlds begin with a confident view of their liveliest town.
  const settlement = world.settlements.find((candidate) => candidate.alive);
  if (settlement) renderer.centerOn(settlement.x, settlement.y, Math.max(renderer.minZoom() * 2.3, 7));
}
controller.setBrush(state.brush);
renderer.setTool(null);
renderer.setBrush(0);
paintChrome();
renderer.render(performance.now());
mounted = true;
requestAnimationFrame(frame);
host.ready();
if (firstRun) {
  choosingNation = true;
  openNewCampaignSheet({ welcome: true });
}
// Local sprite atlases load after the first frame; the fallback art draws meanwhile.
loadArt();
if (!introShown) {
  settings.seenIntro = true;
  saveSettingsSoon();
}
setTimeout(() => saveAutosave(true), 1400);

// Debug surface for store screenshots and the project's browser tests. It is
// never used by the game itself and exposes only local, in-memory controls.
window.__pocketCivilization = {
  getWorld: () => world,
  getRenderer: () => renderer,
  artReady: () => artReady('trees') && artReady('terrain') && artReady('village'),
  install: (next) => installWorld(next, { fit: false }),
  scenario: (id) => {
    const next = createScenario(id);
    if (!next) return null;
    next.name = t(`scenario.${id}.name`);
    installWorld(next, { freshView: true });
    return next;
  },
  campaign: (options = {}) => {
    const next = createCampaign(options);
    installWorld(next, { freshView: true });
    return next;
  },
  endTurn: () => (campaignUi ? campaignUi.endTurn() : Promise.resolve(null)),
  decisions: () => pendingDecisions(world),
  selectUnit: (id) => campaignUi?.selectUnit(id),
  observe: (seed, options = {}) => {
    const opts = typeof options === 'number' ? { size: options } : (options || {});
    const next = createObservationWorld({ seed, ...opts });
    warmObservationWorld(next, 2);
    next.name = defaultWorldName(seed || next.seedText, 'continents');
    installWorld(next, { freshView: true });
    return next;
  },
  step: (ticks) => { runTicks(world, ticks); paintChrome(); renderer.render(performance.now()); },
  getCamera: () => renderer.getCamera(),
  screenToWorld: (x, y) => renderer.screenToWorld(x, y),
  worldToScreen: (x, y) => renderer.worldToScreen(x, y),
  setCamera: (x, y, zoom) => { renderer.centerOn(x, y, zoom); settings.camera = renderer.getCamera(); renderer.render(performance.now()); },
  setOverlay: (id) => { if (!OVERLAY_IDS.includes(id)) return; state.overlay = id; settings.overlay = id; renderer.setOverlay(id); lastLegendSignature = ''; paintChrome(); },
  setAutoCamera: (value) => { settings.autoCamera = Boolean(value); },
  setPaused: (value) => { state.paused = Boolean(value); paintChrome(); },
  select: (selection) => { renderer.setSelection(selection); openSelection(selection); },
  save: () => saveCopy(),
  continueCampaign: () => continueStoredAutosave('campaignAutosave'),
  continueSandbox: () => continueStoredAutosave('autosave'),
  serialize: () => serializeWorld(world, { name: world.name }),
  parse: (payload) => deserializeWorld(payload).world,
  brushTiles: (target, x, y, brush) => brushTiles(target, x, y, brush),
  erasePreview: (x, y, brush) => erasePreview(world, x, y, brush == null ? state.brush : brush),
  applyPower: (id, x, y, options = {}) => {
    const result = applyPower(world, id, x, y, options);
    if (DRAG_POWERS.has(id)) renderer.markEditedArea(x, y, options.brush || 1, id);
    return result;
  },
  undoTerrain: () => undoTerrainWithPriority(),
  openOverlays,
  openChronicle,
  openKingdom: (id) => openKingdomSheet(id),
  openSettlement: (id) => openSettlementSheet(id),
  openMenu,
  openStats,
  openChallenges,
  openSaves,
  openScenarios,
  openHelp,
  saveFormatVersion: SAVE_FORMAT_VERSION,
};
