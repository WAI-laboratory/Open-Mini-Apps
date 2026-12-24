/**
 * Versioned save format. Terrain lives in base64 typed arrays; entities stay
 * readable JSON. Imports are validated and repaired (never trusted) so a
 * malformed file cannot leave dangling references or negative inventories.
 */

import { Rng } from './rng.js';
import { SAVE_VERSION, TERRAIN_COUNT } from './terrain.js';
import { ANIMAL_KINDS, OCCUPATIONS, rebuildMaps, RESOURCE_KEYS } from './entities.js';
import { BUILDING_INFO } from './buildings.js';
import { TECH_KEYS } from './technology.js';
import { clearPathCache, tileCost } from './pathfinding.js';
import { refreshWaterDistance } from './worldgen.js';
import { cleanCampaign } from './campaign-state.js';
import { UNIT_INFO, UNIT_STANCES } from './units.js';
import { refreshVision, revealTerritory } from './fog.js';

export const SAVE_FORMAT = 'pocket-civilization-save';
export const SAVE_FORMAT_VERSION = 1;
const ARRAY_FIELDS = ['terrain', 'elevation', 'temperature', 'moisture', 'fertility', 'vegetation', 'ore', 'roads', 'owner', 'claim', 'waterDist'];
const ALLOWED_SIZES = [64, 96, 128, 192, 256];
const MAX_ENTITIES = {
  humans: 2000,
  animals: 4000,
  settlements: 400,
  kingdoms: 300,
  buildings: 4000,
  tradeRoutes: 2000,
  events: 2000,
  history: 1000,
  effects: 200,
  fires: 400,
};

function toBase64(bytes) {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function fromBase64(text) {
  const binary = atob(text);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function encodeArray(array) {
  const bytes = new Uint8Array(array.buffer, array.byteOffset, array.byteLength);
  return toBase64(bytes);
}

function decodeArray(text, Type, length) {
  const bytes = fromBase64(text);
  if (bytes.length !== length * Type.BYTES_PER_ELEMENT) throw new Error('save: terrain array has the wrong length');
  const copy = new Uint8Array(bytes.length);
  copy.set(bytes);
  return new Type(copy.buffer);
}

/** Ownership arrays were 16-bit in the first release; read either width. */
function decodeMapArray(text, length) {
  const bytes = fromBase64(text);
  if (bytes.length === length * 4) {
    const copy = new Uint8Array(bytes.length);
    copy.set(bytes);
    return new Uint32Array(copy.buffer);
  }
  if (bytes.length === length * 2) {
    const old = new Uint16Array(bytes.length / 2);
    for (let i = 0; i < old.length; i += 1) old[i] = bytes[i * 2] | (bytes[i * 2 + 1] << 8);
    return Uint32Array.from(old);
  }
  throw new Error('save: ownership array has the wrong length');
}

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function finite(value, fallback = 0) {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

export function serializeWorld(world, options = {}) {
  const meta = {
    format: SAVE_FORMAT,
    version: SAVE_FORMAT_VERSION,
    savedAt: new Date().toISOString(),
    name: options.name || world.name || 'Untitled world',
    worldType: world.type,
    requestedType: world.requestedType,
    seed: world.seed,
    seedText: world.seedText,
    size: world.size,
    tick: world.tick,
    year: Math.floor(world.tick / 360),
    population: world.humans.filter((human) => human.alive).length,
    settlements: world.settlements.filter((settlement) => settlement.alive).length,
    kingdoms: world.kingdoms.filter((kingdom) => kingdom.active).length,
    scenarioId: world.scenarioId || null,
    thumbnail: options.thumbnail || null,
    settings: options.settings ? clone(options.settings) : null,
  };
  const state = {
    format: 'pocket-civilization-world',
    version: SAVE_VERSION,
    name: meta.name,
    seed: world.seed,
    seedText: world.seedText,
    requestedType: world.requestedType,
    type: world.type,
    size: world.size,
    tick: world.tick,
    nextId: world.nextId,
    nextEventId: world.nextEventId,
    nextRouteId: world.nextRouteId,
    rngState: world.rng.state,
    mode: world.mode,
    scenarioId: world.scenarioId || null,
    campaign: world.campaign ? clone(world.campaign) : null,
    arrays: {},
    humans: clone(world.humans),
    animals: clone(world.animals),
    settlements: clone(world.settlements),
    kingdoms: clone(world.kingdoms),
    buildings: clone(world.buildings),
    units: clone(world.units || []),
    tradeRoutes: clone(world.tradeRoutes),
    events: clone(world.events),
    effects: clone(world.effects),
    fires: clone(world.fires),
    history: clone(world.history),
    stats: clone(world.stats),
    challenges: clone(world.challenges),
    weather: clone(world.weather),
    revision: clone(world.revision),
    historyInterval: world.historyInterval,
    lastHistoryTick: world.lastHistoryTick,
    lastPruneTick: world.lastPruneTick,
    lastTerritoryTick: world.lastTerritoryTick,
    lastPoliticsTick: world.lastPoliticsTick,
    lastAnimalTick: world.lastAnimalTick,
    lastEcosystemTick: world.lastEcosystemTick,
    ecosystemCursor: world.ecosystemCursor,
  };
  for (const field of ARRAY_FIELDS) state.arrays[field] = encodeArray(world[field]);
  if (world.explored && typeof world.explored.length === 'number' && world.explored.length === world.size * world.size) {
    state.arrays.explored = encodeArray(world.explored);
  }
  return { format: SAVE_FORMAT, version: SAVE_FORMAT_VERSION, meta, world: state };
}

export function stringifyWorld(world, options = {}) {
  return JSON.stringify(serializeWorld(world, options));
}

function assertArray(value, max, label) {
  if (!Array.isArray(value)) throw new Error(`save: ${label} is not an array`);
  if (value.length > max) throw new Error(`save: ${label} is too large`);
  return value;
}

function cleanResource(value) {
  const out = {};
  for (const key of RESOURCE_KEYS) out[key] = Math.max(0, finite(value?.[key], 0));
  return out;
}

function validName(value, fallback) {
  const text = typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, 64) : '';
  return text || fallback;
}

/**
 * Validates and rebuilds a world. Throws on anything that is not a save file.
 * @returns {{world: object, meta: object}}
 */
export function deserializeWorld(payload) {
  if (!payload || typeof payload !== 'object') throw new Error('save: not an object');
  if (payload.format !== SAVE_FORMAT || payload.version !== SAVE_FORMAT_VERSION) {
    throw new Error('save: unsupported version');
  }
  const meta = payload.meta || {};
  const state = payload.world;
  if (!state || state.format !== 'pocket-civilization-world' || state.version !== SAVE_VERSION) {
    throw new Error('save: unsupported world version');
  }
  const size = Number(state.size);
  if (!ALLOWED_SIZES.includes(size)) throw new Error('save: invalid world size');
  if (!Number.isFinite(state.tick) || state.tick < 0) throw new Error('save: invalid year');
  const count = size * size;
  const world = {
    format: 'pocket-civilization',
    version: SAVE_VERSION,
    name: validName(state.name || meta.name, 'Untitled world'),
    seed: Number(state.seed) >>> 0,
    seedText: String(state.seedText || state.seed || ''),
    requestedType: typeof state.requestedType === 'string' ? state.requestedType : 'continents',
    type: typeof state.type === 'string' ? state.type : 'continents',
    size,
    tick: Math.floor(state.tick),
    year: Math.floor(state.tick / 360),
    nextId: Math.max(1, Math.floor(finite(state.nextId, 1))),
    nextEventId: Math.max(1, Math.floor(finite(state.nextEventId, 1))),
    nextRouteId: Math.max(1, Math.floor(finite(state.nextRouteId, 1))),
    rng: new Rng(finite(state.rngState, 1) >>> 0),
    rngState: finite(state.rngState, 1) >>> 0,
    mode: state.mode === 'observe' ? 'observe' : state.mode === 'lead' ? 'lead' : 'free',
    scenarioId: typeof state.scenarioId === 'string' ? state.scenarioId : null,
    campaign: null,
    humans: [],
    animals: [],
    settlements: [],
    kingdoms: [],
    buildings: [],
    units: [],
    explored: null,
    visible: null,
    tradeRoutes: [],
    events: [],
    effects: [],
    fires: [],
    undoStack: [],
    activeStroke: null,
    history: [],
    historyInterval: Math.max(1, Math.min(1000, Math.floor(finite(state.historyInterval, 15)))),
    lastHistoryTick: Math.floor(finite(state.lastHistoryTick, 0)),
    lastPruneTick: 0,
    lastTerritoryTick: 0,
    lastPoliticsTick: 0,
    lastAnimalTick: 0,
    lastEcosystemTick: 0,
    ecosystemCursor: Math.floor(finite(state.ecosystemCursor, 0)),
    stats: {
      births: Math.max(0, Math.floor(finite(state.stats?.births, 0))),
      deaths: Math.max(0, Math.floor(finite(state.stats?.deaths, 0))),
      founded: Math.max(0, Math.floor(finite(state.stats?.founded, 0))),
      kingdomsFormed: Math.max(0, Math.floor(finite(state.stats?.kingdomsFormed, 0))),
      wars: Math.max(0, Math.floor(finite(state.stats?.wars, 0))),
      discoveries: Math.max(0, Math.floor(finite(state.stats?.discoveries, 0))),
      disasters: Math.max(0, Math.floor(finite(state.stats?.disasters, 0))),
      hunted: Math.max(0, Math.floor(finite(state.stats?.hunted, 0))),
      predated: Math.max(0, Math.floor(finite(state.stats?.predated, 0))),
      animalBirths: Math.max(0, Math.floor(finite(state.stats?.animalBirths, 0))),
      wildlifeReturned: Math.max(0, Math.floor(finite(state.stats?.wildlifeReturned, 0))),
      totalPopulationEver: Math.max(0, Math.floor(finite(state.stats?.totalPopulationEver, 0))),
      resourceProduced: {
        food: Math.max(0, finite(state.stats?.resourceProduced?.food, 0)),
        wood: Math.max(0, finite(state.stats?.resourceProduced?.wood, 0)),
        stone: Math.max(0, finite(state.stats?.resourceProduced?.stone, 0)),
        iron: Math.max(0, finite(state.stats?.resourceProduced?.iron, 0)),
        gold: Math.max(0, finite(state.stats?.resourceProduced?.gold, 0)),
      },
      tradeGold: Math.max(0, finite(state.stats?.tradeGold, 0)),
      lastBirthTick: 0,
      lastDeathTick: 0,
    },
    challenges: {
      completed: state.challenges?.completed && typeof state.challenges.completed === 'object' ? { ...state.challenges.completed } : {},
      peaceStartTick: Math.max(0, finite(state.challenges?.peaceStartTick, 0)),
      disasterRecovery: state.challenges?.disasterRecovery && typeof state.challenges.disasterRecovery === 'object'
        ? { ...state.challenges.disasterRecovery }
        : null,
      tradeYears: 0,
    },
    weather: {
      droughtUntil: Math.max(0, finite(state.weather?.droughtUntil, 0)),
      rainUntil: Math.max(0, finite(state.weather?.rainUntil, 0)),
      snowUntil: Math.max(0, finite(state.weather?.snowUntil, 0)),
      heatUntil: Math.max(0, finite(state.weather?.heatUntil, 0)),
    },
    revision: {
      terrain: Math.max(0, finite(state.revision?.terrain, 0)),
      vegetation: Math.max(0, finite(state.revision?.vegetation, 0)),
      structures: Math.max(0, finite(state.revision?.structures, 0)),
      borders: Math.max(0, finite(state.revision?.borders, 0)),
    },
    maps: null,
  };
  if (!state.arrays || typeof state.arrays !== 'object') throw new Error('save: missing terrain');
  for (const field of ARRAY_FIELDS) {
    if (field === 'waterDist') continue;
    if (typeof state.arrays[field] !== 'string') throw new Error(`save: missing ${field}`);
    if (field === 'owner' || field === 'claim') world[field] = decodeMapArray(state.arrays[field], count);
    else world[field] = decodeArray(state.arrays[field], Uint8Array, count);
  }
  if (typeof state.arrays.waterDist === 'string') {
    world.waterDist = decodeArray(state.arrays.waterDist, Uint8Array, count);
  } else {
    world.waterDist = new Uint8Array(count);
    refreshWaterDistance(world);
  }
  if (typeof state.arrays.explored === 'string') {
    world.explored = decodeArray(state.arrays.explored, Uint8Array, count);
  } else {
    world.explored = null;
  }
  for (let i = 0; i < world.terrain.length; i += 1) {
    if (world.terrain[i] >= TERRAIN_COUNT) world.terrain[i] = 0;
  }

  const ids = new Set();
  const uniqueId = (entity, label) => {
    const id = Math.floor(finite(entity.id, 0));
    if (id <= 0) throw new Error(`save: ${label} has no id`);
    if (ids.has(id)) throw new Error(`save: duplicate entity id ${id}`);
    ids.add(id);
    entity.id = id;
    return id;
  };

  const humans = assertArray(state.humans, MAX_ENTITIES.humans, 'humans');
  for (const human of humans) {
    if (!human || typeof human !== 'object') throw new Error('save: invalid human');
    if (human.alive === false) continue;
    uniqueId(human, 'human');
    human.x = finite(human.x, 0.5);
    human.y = finite(human.y, 0.5);
    if (human.x < 0 || human.y < 0 || human.x > size || human.y > size) throw new Error('save: human outside world');
    human.name = validName(human.name, 'Wanderer');
    human.sex = human.sex === 'f' ? 'f' : 'm';
    human.bornTick = Math.floor(finite(human.bornTick, world.tick));
    human.health = Math.max(0, Math.min(100, finite(human.health, 100)));
    human.hunger = Math.max(0, Math.min(100, finite(human.hunger, 30)));
    human.energy = Math.max(0, Math.min(100, finite(human.energy, 80)));
    human.homeId = Math.max(0, Math.floor(finite(human.homeId, 0)));
    human.kingdomId = Math.max(0, Math.floor(finite(human.kingdomId, 0)));
    human.partnerId = Math.max(0, Math.floor(finite(human.partnerId, 0)));
    human.inventory = cleanResource(human.inventory);
    human.occupation = OCCUPATIONS.includes(human.occupation) ? human.occupation : 'forager';
    human.objective = typeof human.objective === 'string' ? human.objective.slice(0, 30) : 'idle';
    human.activity = typeof human.activity === 'string' ? human.activity.slice(0, 30) : 'idle';
    human.traits = {
      curiosity: Math.max(0, Math.min(100, finite(human.traits?.curiosity, 50))),
      sociability: Math.max(0, Math.min(100, finite(human.traits?.sociability, 50))),
      bravery: Math.max(0, Math.min(100, finite(human.traits?.bravery, 50))),
      industry: Math.max(0, Math.min(100, finite(human.traits?.industry, 50))),
    };
    human.lastBirthTick = finite(human.lastBirthTick, world.tick);
    human.thinkAt = Math.max(0, finite(human.thinkAt, world.tick));
    human.alive = true;
    human.path = Array.isArray(human.path)
      ? human.path.filter((index) => Number.isInteger(index) && index >= 0 && index < count).slice(0, 512)
      : null;
    human.pathIndex = Math.max(0, Math.min(human.path ? human.path.length : 0, Math.floor(finite(human.pathIndex, 0))));
    human.goalIndex = Number.isInteger(human.goalIndex) && human.goalIndex >= 0 && human.goalIndex < count ? human.goalIndex : -1;
    human.targetX = Number.isFinite(human.targetX) ? human.targetX : null;
    human.targetY = Number.isFinite(human.targetY) ? human.targetY : null;
    human.goalKind = typeof human.goalKind === 'string' ? human.goalKind.slice(0, 30) : '';
    human.migrateTo = Math.max(0, Math.floor(finite(human.migrateTo, 0)));
    human.resting = Boolean(human.resting);
    human.huntId = Math.max(0, Math.floor(finite(human.huntId, 0)));
    human.pendingGather = human.pendingGather && typeof human.pendingGather === 'object'
      ? { kind: String(human.pendingGather.kind || 'food').slice(0, 20), index: Math.max(0, Math.min(count - 1, Math.floor(finite(human.pendingGather.index, 0)))) }
      : null;
    if (human.unitId != null) human.unitId = Math.max(0, Math.floor(finite(human.unitId, 0)));
    world.humans.push(human);
  }

  const animals = assertArray(state.animals, MAX_ENTITIES.animals, 'animals');
  for (const animal of animals) {
    if (!animal || typeof animal !== 'object') throw new Error('save: invalid animal');
    if (animal.alive === false) continue;
    uniqueId(animal, 'animal');
    animal.x = finite(animal.x, 0.5);
    animal.y = finite(animal.y, 0.5);
    if (animal.x < 0 || animal.y < 0 || animal.x > size || animal.y > size) throw new Error('save: animal outside world');
    if (!ANIMAL_KINDS.includes(animal.kind)) animal.kind = 'rabbit';
    animal.health = Math.max(0, Math.min(100, finite(animal.health, 100)));
    animal.hunger = Math.max(0, Math.min(100, finite(animal.hunger, 30)));
    animal.bornTick = Math.floor(finite(animal.bornTick, world.tick));
    animal.alive = true;
    world.animals.push(animal);
  }

  const settlements = assertArray(state.settlements, MAX_ENTITIES.settlements, 'settlements');
  for (const settlement of settlements) {
    if (!settlement || typeof settlement !== 'object') throw new Error('save: invalid settlement');
    uniqueId(settlement, 'settlement');
    settlement.x = finite(settlement.x, 0.5);
    settlement.y = finite(settlement.y, 0.5);
    if (settlement.x < 0 || settlement.y < 0 || settlement.x > size || settlement.y > size) throw new Error('save: settlement outside world');
    settlement.name = validName(settlement.name, 'Camp');
    settlement.resources = cleanResource(settlement.resources);
    settlement.population = Math.max(0, Math.floor(finite(settlement.population, 0)));
    settlement.kingdomId = Math.max(0, Math.floor(finite(settlement.kingdomId, 0)));
    settlement.siege = Math.max(0, Math.min(100, finite(settlement.siege, 0)));
    settlement.stage = Math.max(0, Math.min(5, Math.floor(finite(settlement.stage, 0))));
    settlement.stability = Math.max(0, Math.min(100, finite(settlement.stability, 50)));
    settlement.happiness = Math.max(0, Math.min(100, finite(settlement.happiness, settlement.stability)));
    settlement.claimRadius = Math.max(0, Math.min(12, Math.floor(finite(settlement.claimRadius, 2))));
    settlement.buildingIds = Array.isArray(settlement.buildingIds) ? settlement.buildingIds : [];
    const rawJobs = settlement.jobCounts && typeof settlement.jobCounts === 'object' ? settlement.jobCounts : {};
    settlement.jobCounts = {};
    for (const key of OCCUPATIONS) settlement.jobCounts[key] = Math.max(0, Math.floor(finite(rawJobs[key], 0)));
    const rawProduction = settlement.production && typeof settlement.production === 'object' ? settlement.production : {};
    settlement.production = Object.fromEntries(['food', 'wood', 'stone', 'iron', 'gold', 'goods'].map((key) => [key, Math.max(0, finite(rawProduction[key], 0))]));
    settlement.consumption = Math.max(0, finite(settlement.consumption, 0));
    settlement.populationHistory = Array.isArray(settlement.populationHistory) ? settlement.populationHistory.slice(-60) : [];
    settlement.alive = settlement.alive !== false;
    world.settlements.push(settlement);
  }

  const kingdoms = assertArray(state.kingdoms, MAX_ENTITIES.kingdoms, 'kingdoms');
  for (const kingdom of kingdoms) {
    if (!kingdom || typeof kingdom !== 'object') throw new Error('save: invalid kingdom');
    uniqueId(kingdom, 'kingdom');
    kingdom.name = validName(kingdom.name, 'Realm');
    kingdom.color = typeof kingdom.color === 'string' && /^#[0-9a-f]{6}$/i.test(kingdom.color) ? kingdom.color : '#c8873c';
    kingdom.tech = Object.fromEntries(TECH_KEYS.map((key) => [key, Math.max(0, Math.min(9, Math.floor(finite(kingdom.tech?.[key], 0))))]));
    kingdom.banner = kingdom.banner && typeof kingdom.banner === 'object' ? { pattern: Math.max(0, Math.floor(finite(kingdom.banner.pattern, 0))), symbol: Math.max(0, Math.floor(finite(kingdom.banner.symbol, 0))) } : { pattern: 0, symbol: 0 };
    kingdom.leaderSince = Math.max(0, finite(kingdom.leaderSince, world.tick));
    kingdom.relations = kingdom.relations && typeof kingdom.relations === 'object' ? kingdom.relations : {};
    kingdom.settlementIds = Array.isArray(kingdom.settlementIds) ? kingdom.settlementIds : [];
    kingdom.treasury = Math.max(0, finite(kingdom.treasury, 0));
    kingdom.military = Math.max(0, finite(kingdom.military, 0));
    kingdom.techPoints = Math.max(0, finite(kingdom.techPoints, 0));
    kingdom.era = Math.max(0, Math.min(5, Math.floor(finite(kingdom.era, 0))));
    kingdom.active = kingdom.active !== false;
    world.kingdoms.push(kingdom);
  }

  const buildings = assertArray(state.buildings, MAX_ENTITIES.buildings, 'buildings');
  for (const building of buildings) {
    if (!building || typeof building !== 'object') throw new Error('save: invalid building');
    uniqueId(building, 'building');
    if (typeof building.type !== 'string' || !Object.hasOwn(BUILDING_INFO, building.type)) building.type = 'house';
    building.settlementId = Math.max(0, Math.floor(finite(building.settlementId, 0)));
    building.x = Math.floor(finite(building.x, -1));
    building.y = Math.floor(finite(building.y, -1));
    if (building.x < 0 || building.y < 0 || building.x >= size || building.y >= size) throw new Error('save: building outside world');
    building.hp = Math.max(0, Math.min(100, finite(building.hp, 100)));
    building.progress = Math.max(0, finite(building.progress, 0));
    building.complete = building.complete !== false;
    building.active = building.active !== false;
    world.buildings.push(building);
  }

  const routes = assertArray(state.tradeRoutes, MAX_ENTITIES.tradeRoutes, 'trade routes');
  for (const route of routes) {
    route.a = Math.floor(finite(route.a, 0));
    route.b = Math.floor(finite(route.b, 0));
    route.id = Math.floor(finite(route.id, 0));
    route.goods = ['food', 'wood', 'stone', 'iron'].includes(route.goods) ? route.goods : 'food';
    route.active = route.active !== false;
    if (!route.a || !route.b || !route.id) throw new Error('save: invalid trade route');
    world.tradeRoutes.push(route);
  }

  const events = assertArray(state.events, MAX_ENTITIES.events, 'events');
  for (const event of events) {
    if (!event || typeof event !== 'object') continue;
    event.id = Math.floor(finite(event.id, 0));
    event.tick = Math.floor(finite(event.tick, 0));
    event.key = typeof event.key === 'string' ? event.key.slice(0, 64) : 'world';
    event.category = typeof event.category === 'string' ? event.category.slice(0, 30) : 'world';
    event.params = event.params && typeof event.params === 'object' ? event.params : {};
    world.events.push(event);
  }

  world.effects = (state.effects && Array.isArray(state.effects) ? state.effects : [])
    .filter((effect) => effect && typeof effect.type === 'string' && Number.isFinite(effect.x) && Number.isFinite(effect.y) && Number.isFinite(effect.until))
    .slice(-MAX_ENTITIES.effects);
  world.fires = (state.fires && Array.isArray(state.fires) ? state.fires : [])
    .filter((fire) => fire && Number.isFinite(fire.x) && Number.isFinite(fire.y) && Number.isFinite(fire.until))
    .slice(-MAX_ENTITIES.fires);
  world.history = (state.history && Array.isArray(state.history) ? state.history : [])
    .filter((point) => point && Number.isFinite(point.population) && Number.isFinite(point.tick))
    .slice(-MAX_ENTITIES.history);

  // Repair references rather than accepting an inconsistent graph.
  const liveSettlements = new Map();
  for (const settlement of world.settlements) if (settlement.alive) liveSettlements.set(settlement.id, settlement);
  const liveKingdoms = new Map();
  for (const kingdom of world.kingdoms) if (kingdom.active) liveKingdoms.set(kingdom.id, kingdom);
  const settlementIds = new Set(world.settlements.map((settlement) => settlement.id));
  const humanIds = new Set(world.humans.map((human) => human.id));
  const buildingById = new Map(world.buildings.map((building) => [building.id, building]));

  for (const human of world.humans) {
    if (human.homeId && !liveSettlements.has(human.homeId)) human.homeId = 0;
    if (human.kingdomId && !liveKingdoms.has(human.kingdomId)) human.kingdomId = 0;
    if (human.partnerId && !humanIds.has(human.partnerId)) human.partnerId = 0;
    const home = human.homeId ? liveSettlements.get(human.homeId) : null;
    if (home) human.kingdomId = home.kingdomId;
  }
  for (const settlement of world.settlements) {
    if (settlement.kingdomId && !liveKingdoms.has(settlement.kingdomId)) settlement.kingdomId = 0;
    settlement.buildingIds = settlement.buildingIds.filter((id) => {
      const building = buildingById.get(id);
      return Boolean(building && building.settlementId === settlement.id);
    });
    let population = 0;
    for (const human of world.humans) if (human.homeId === settlement.id) population += 1;
    settlement.population = population;
    if (!population && settlement.alive) settlement.emptySince = settlement.emptySince || world.tick;
  }
  for (const building of world.buildings) {
    if (!settlementIds.has(building.settlementId)) {
      building.settlementId = 0;
      building.complete = false;
    } else if (!liveSettlements.has(building.settlementId)) {
      building.complete = false;
      building.active = false;
      building.ruined = true;
      building.hp = 0;
    }
  }
  world.buildings = world.buildings.filter((building) => building.settlementId);
  const keptBuildings = new Set(world.buildings.map((building) => building.id));
  for (const settlement of world.settlements) {
    settlement.buildingIds = settlement.buildingIds.filter((id) => keptBuildings.has(id));
  }
  for (const kingdom of world.kingdoms) {
    kingdom.settlementIds = kingdom.settlementIds.filter((id) => liveSettlements.get(id)?.kingdomId === kingdom.id);
    if (kingdom.capitalId && !liveSettlements.has(kingdom.capitalId)) kingdom.capitalId = kingdom.settlementIds[0] || 0;
    if (kingdom.active && !kingdom.settlementIds.length) {
      kingdom.active = false;
      kingdom.fallenTick = world.tick;
      kingdom.capitalId = 0;
    }
    if (!kingdom.active) continue;
    for (const [otherId, relation] of Object.entries(kingdom.relations)) {
      if (!liveKingdoms.has(Number(otherId))) delete kingdom.relations[otherId];
      else if (!relation || typeof relation !== 'object') kingdom.relations[otherId] = { score: 0, state: 'peace', since: world.tick, trade: false };
    }
  }
  world.tradeRoutes = world.tradeRoutes.filter((route) => liveSettlements.has(route.a) && liveSettlements.has(route.b));
  for (const settlement of world.settlements) {
    settlement.tradeRouteIds = world.tradeRoutes.filter((route) => route.a === settlement.id || route.b === settlement.id).map((route) => route.id);
  }
  // Claims and owners must point at settlements and realms that exist.
  for (let i = 0; i < world.owner.length; i += 1) {
    const kingdomId = world.owner[i];
    if (kingdomId && !liveKingdoms.has(kingdomId)) world.owner[i] = 0;
    const settlementId = world.claim[i];
    if (settlementId) {
      const settlement = liveSettlements.get(settlementId);
      if (!settlement) {
        world.claim[i] = 0;
      } else if (settlement.kingdomId) {
        world.owner[i] = settlement.kingdomId;
      }
    } else if (world.owner[i]) {
      world.owner[i] = 0;
    }
  }
  for (const human of world.humans) {
    if (human.homeId && !liveSettlements.get(human.homeId)) human.homeId = 0;
  }
  const rawUnits = Array.isArray(state.units) ? state.units.slice(0, 200) : [];
  const claimedPeople = new Set();
  const unitOwners = new Map();
  for (const rawUnit of rawUnits) {
    const rawId = Math.floor(finite(rawUnit?.id, 0));
    const rawOwner = Math.floor(finite(rawUnit?.kingdomId, 0));
    if (rawId > 0 && rawOwner > 0 && liveKingdoms.has(rawOwner)) unitOwners.set(rawId, rawOwner);
  }
  for (const rawUnit of rawUnits) {
    if (!rawUnit || typeof rawUnit !== 'object') continue;
    const id = Math.floor(finite(rawUnit.id, 0));
    if (id <= 0 || ids.has(id)) continue;
    const info = UNIT_INFO[rawUnit.type];
    if (!info) continue;
    const kingdomId = Math.floor(finite(rawUnit.kingdomId, 0));
    const kingdom = kingdomId ? liveKingdoms.get(kingdomId) : null;
    if (!kingdom || !kingdom.active) continue;
    const rawX = Number(rawUnit.x);
    const rawY = Number(rawUnit.y);
    if (!Number.isFinite(rawX) || !Number.isFinite(rawY)) continue;
    const x = Math.floor(rawX);
    const y = Math.floor(rawY);
    if (x < 0 || y < 0 || x >= size || y >= size) continue;
    const index = y * size + x;
    if (!Number.isFinite(tileCost(world.terrain[index]))) continue;
    const hp = Math.max(0, Math.min(info.hp, finite(rawUnit.hp, info.hp)));
    if (hp <= 0) continue;
    const moves = Math.max(0, Math.min(info.moves + 8, finite(rawUnit.moves, info.moves)));
    let goal = null;
    if (Number.isInteger(rawUnit.goal) && rawUnit.goal >= 0 && rawUnit.goal < count) {
      const gx = rawUnit.goal % size;
      const gy = Math.floor(rawUnit.goal / size);
      if (Number.isFinite(tileCost(world.terrain[gy * size + gx]))) goal = rawUnit.goal;
    }
    const stance = UNIT_STANCES.includes(rawUnit.stance) ? rawUnit.stance : 'ready';
    const people = [];
    if (Array.isArray(rawUnit.people)) {
      for (const candidate of rawUnit.people) {
        const personId = Math.floor(finite(candidate, 0));
        if (personId > 0 && humanIds.has(personId) && !people.includes(personId) && !claimedPeople.has(personId)) people.push(personId);
        if (people.length >= 10) break;
      }
    }
    if (rawUnit.type === 'settlers' && people.length === 0) continue;
    ids.add(id);
    for (const personId of people) claimedPeople.add(personId);
    world.units.push({
      id,
      type: rawUnit.type,
      kingdomId,
      x,
      y,
      hp,
      moves,
      goal,
      stance,
      people,
    });
  }
  const fallbackKingdomId = liveKingdoms.has(Number(state.campaign?.kingdomId)) ? Number(state.campaign.kingdomId) : 0;
  for (const human of world.humans) {
    if (human.unitId > 0 && !claimedPeople.has(human.id)) {
      const oldUnitId = human.unitId;
      human.unitId = 0;
      if (!human.homeId) {
        let kingdomId = liveKingdoms.has(human.kingdomId) ? human.kingdomId : (unitOwners.get(oldUnitId) || 0);
        if (!kingdomId && liveKingdoms.has(fallbackKingdomId)) kingdomId = fallbackKingdomId;
        const kingdom = kingdomId ? liveKingdoms.get(kingdomId) : null;
        const capital = kingdom && kingdom.capitalId ? liveSettlements.get(kingdom.capitalId) : null;
        const home = capital && capital.kingdomId === kingdom.id
          ? capital
          : world.settlements.find((settlement) => settlement.alive && settlement.kingdomId === kingdomId) || null;
        if (home) {
          human.homeId = home.id;
          human.kingdomId = home.kingdomId;
        }
      }
    } else if (human.unitId > 0) {
      human.kingdomId = 0;
    }
  }
  const maxHuman = world.humans.reduce((max, entity) => Math.max(max, entity.id), 0);
  const maxAnimal = world.animals.reduce((max, entity) => Math.max(max, entity.id), 0);
  const maxSettlement = world.settlements.reduce((max, entity) => Math.max(max, entity.id), 0);
  const maxKingdom = world.kingdoms.reduce((max, entity) => Math.max(max, entity.id), 0);
  const maxBuilding = world.buildings.reduce((max, entity) => Math.max(max, entity.id), 0);
  const maxUnit = world.units.reduce((max, entity) => Math.max(max, entity.id), 0);
  world.nextId = Math.max(
    world.nextId,
    maxHuman + 1,
    maxAnimal + 1,
    maxSettlement + 1,
    maxKingdom + 1,
    maxBuilding + 1,
    maxUnit + 1,
  );
  world.nextEventId = Math.max(world.nextEventId, ...world.events.map((event) => (event.id || 0) + 1));
  world.nextRouteId = Math.max(world.nextRouteId, ...world.tradeRoutes.map((route) => (route.id || 0) + 1));
  world.rng = new Rng(finite(state.rngState, 1) >>> 0);
  world.rngState = world.rng.state;
  rebuildMaps(world);
  if (world.mode === 'lead') {
    const campaign = cleanCampaign(state.campaign, world);
    if (campaign) {
      world.mode = 'lead';
      world.campaign = campaign;
      if (!world.explored) {
        world.explored = new Uint8Array(count);
        revealTerritory(world);
      }
      world.visible = new Uint8Array(count);
      refreshVision(world);
    } else {
      world.mode = 'free';
      world.campaign = null;
      world.explored = null;
      world.visible = null;
    }
  } else {
    world.campaign = null;
    world.explored = null;
    world.visible = null;
  }
  clearPathCache(world);
  world.pathCache = { revision: -1, map: new Map() };
  return { world, meta: { ...meta, name: world.name, size, tick: world.tick } };
}

export function parseWorld(text) {
  let payload;
  try {
    payload = JSON.parse(text);
  } catch {
    throw new Error('save: the file is not valid JSON');
  }
  return deserializeWorld(payload);
}

/** True when every important reference resolves. Used by the import path and tests. */
export function validateWorldGraph(world) {
  const problems = [];
  const liveSettlements = new Set(world.settlements.filter((settlement) => settlement.alive).map((settlement) => settlement.id));
  const allSettlements = new Set(world.settlements.map((settlement) => settlement.id));
  const liveKingdoms = new Set(world.kingdoms.filter((kingdom) => kingdom.active).map((kingdom) => kingdom.id));
  const humans = new Set(world.humans.map((human) => human.id));
  for (const human of world.humans) {
    if (human.homeId && !liveSettlements.has(human.homeId)) problems.push(`human ${human.id} has a dead home`);
    if (human.kingdomId && !liveKingdoms.has(human.kingdomId)) problems.push(`human ${human.id} has a dead kingdom`);
    if (human.partnerId && !humans.has(human.partnerId)) problems.push(`human ${human.id} has a dead partner`);
    if (![human.health, human.hunger, human.energy, human.x, human.y].every(Number.isFinite)) problems.push(`human ${human.id} has invalid values`);
  }
  for (const settlement of world.settlements) {
    if (settlement.kingdomId && !liveKingdoms.has(settlement.kingdomId)) problems.push(`settlement ${settlement.id} has a dead kingdom`);
    for (const [key, value] of Object.entries(settlement.resources)) {
      if (!Number.isFinite(value) || value < 0) problems.push(`settlement ${settlement.id} has negative ${key}`);
    }
  }
  for (const kingdom of world.kingdoms) {
    if (kingdom.active && !kingdom.settlementIds.length) problems.push(`active kingdom ${kingdom.id} has no settlements`);
    if (kingdom.capitalId && !liveSettlements.has(kingdom.capitalId)) problems.push(`kingdom ${kingdom.id} has a dead capital`);
  }
  for (const building of world.buildings) {
    if (!allSettlements.has(building.settlementId)) problems.push(`building ${building.id} has a missing settlement`);
  }
  for (const route of world.tradeRoutes) {
    if (!liveSettlements.has(route.a) || !liveSettlements.has(route.b)) problems.push(`route ${route.id} has a dead endpoint`);
  }
  for (const array of ARRAY_FIELDS) {
    if (!world[array] || world[array].length !== world.size * world.size) problems.push(`${array} has the wrong length`);
  }
  return problems;
}

export { ARRAY_FIELDS };
