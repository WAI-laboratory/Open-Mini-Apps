/** Entity factories and lookups. Everything is plain data so it can be saved as JSON. */

import { DAYS_PER_YEAR, isLandCode, isWaterCode } from './terrain.js';
import { humanName } from './names.js';

export const OCCUPATIONS = Object.freeze([
  'forager', 'farmer', 'lumberjack', 'miner', 'hunter', 'fisher',
  'builder', 'trader', 'soldier', 'scholar', 'leader', 'child',
]);

export const ANIMAL_KINDS = Object.freeze(['deer', 'sheep', 'rabbit', 'wolf', 'bear', 'fish']);

export const ANIMAL_INFO = Object.freeze({
  deer: { land: true, diet: 'herb', speed: 0.22, size: 1, food: 4, color: '#9a6a42', lifespan: 16, breed: 0.018, fear: 1 },
  sheep: { land: true, diet: 'herb', speed: 0.14, size: 1, food: 4, color: '#d9d4c4', lifespan: 14, breed: 0.014, fear: 1 },
  rabbit: { land: true, diet: 'herb', speed: 0.2, size: 0, food: 2, color: '#b7a58f', lifespan: 7, breed: 0.026, fear: 1 },
  wolf: { land: true, diet: 'carn', speed: 0.26, size: 1, food: 0, color: '#727a80', lifespan: 13, breed: 0.008, fear: 0 },
  bear: { land: true, diet: 'carn', speed: 0.17, size: 2, food: 0, color: '#6b4e37', lifespan: 22, breed: 0.005, fear: 0 },
  fish: { land: false, diet: 'herb', speed: 0.12, size: 0, food: 2, color: '#7fb2c9', lifespan: 6, breed: 0.032, fear: 0 },
});

export const RESOURCE_KEYS = Object.freeze(['food', 'wood', 'stone', 'iron', 'gold', 'tools', 'weapons', 'goods']);

export function emptyResources() {
  return { food: 0, wood: 0, stone: 0, iron: 0, gold: 0, tools: 0, weapons: 0, goods: 0 };
}

export function clamp(value, min, max) {
  return value < min ? min : value > max ? max : value;
}

/** Real saves store sex as 'f'/'m'; legacy/art fixtures may spell 'female'/'male'. */
export function isFemale(human) {
  const sex = human?.sex;
  return sex === 'f' || sex === 'female';
}

export function distance(ax, ay, bx, by) {
  const dx = ax - bx;
  const dy = ay - by;
  return Math.sqrt(dx * dx + dy * dy);
}

export function distanceSq(ax, ay, bx, by) {
  const dx = ax - bx;
  const dy = ay - by;
  return dx * dx + dy * dy;
}

export function tileDistance(a, b, size) {
  const ax = a % size;
  const ay = Math.floor(a / size);
  const bx = b % size;
  const by = Math.floor(b / size);
  return Math.sqrt((ax - bx) ** 2 + (ay - by) ** 2);
}

export function ageOf(world, entity) {
  return Math.max(0, (world.tick - entity.bornTick) / DAYS_PER_YEAR);
}

/** Recognizes a live, walkable spot for a land animal. */
export function landSpot(world, x, y) {
  const tx = clamp(Math.floor(x), 0, world.size - 1);
  const ty = clamp(Math.floor(y), 0, world.size - 1);
  const index = ty * world.size + tx;
  return isLandCode(world.terrain[index]) ? index : -1;
}

export function waterSpot(world, x, y) {
  const tx = clamp(Math.floor(x), 0, world.size - 1);
  const ty = clamp(Math.floor(y), 0, world.size - 1);
  const index = ty * world.size + tx;
  return isWaterCode(world.terrain[index]) ? index : -1;
}

export function createHuman(world, options = {}) {
  const rng = world.rng;
  const sex = options.sex || (rng.chance(0.5) ? 'f' : 'm');
  const age = options.age == null ? rng.range(17, 34) : options.age;
  const homeId = options.homeId || 0;
  const human = {
    id: world.nextId++,
    name: options.name || humanName(rng, sex),
    sex,
    bornTick: Math.round(world.tick - age * DAYS_PER_YEAR),
    x: options.x ?? 0,
    y: options.y ?? 0,
    health: options.health ?? 100,
    hunger: options.hunger ?? rng.range(15, 38),
    energy: options.energy ?? rng.range(70, 100),
    occupation: options.occupation || (homeId ? 'forager' : 'forager'),
    homeId,
    kingdomId: options.kingdomId || 0,
    partnerId: 0,
    childCount: 0,
    inventory: options.food == null ? { ...emptyResources(), food: 2 } : { ...emptyResources(), food: options.food },
    traits: options.traits || {
      curiosity: rng.int(20, 90),
      sociability: rng.int(20, 90),
      bravery: rng.int(10, 90),
      industry: rng.int(20, 95),
    },
    alive: true,
    state: 'idle',
    objective: 'settle',
    activity: 'wandering',
    thinkAt: world.tick + rng.int(1, 8),
    nextEatTick: 0,
    targetX: null,
    targetY: null,
    targetIndex: -1,
    path: null,
    pathIndex: 0,
    workBuildingId: 0,
    heldGoods: 0,
    soldier: false,
    lastBirthTick: -DAYS_PER_YEAR * 4,
    lastTradeTick: 0,
  };
  world.humans.push(human);
  world.maps.humans.set(human.id, human);
  return human;
}

export function createAnimal(world, kind, x, y, options = {}) {
  const info = ANIMAL_INFO[kind] || ANIMAL_INFO.rabbit;
  const animal = {
    id: world.nextId++,
    kind,
    x,
    y,
    bornTick: Math.round(world.tick - (options.age == null ? world.rng.range(0.5, info.lifespan * 0.55) : options.age) * DAYS_PER_YEAR),
    health: options.health ?? 100,
    hunger: options.hunger ?? world.rng.range(10, 40),
    energy: world.rng.range(60, 100),
    heading: world.rng.range(0, Math.PI * 2),
    targetX: x,
    targetY: y,
    thinkAt: world.tick + world.rng.int(1, 8),
    breedAt: world.tick + world.rng.int(100, 500),
    alive: true,
  };
  world.animals.push(animal);
  world.maps.animals.set(animal.id, animal);
  return animal;
}

export function createBuilding(world, options) {
  const building = {
    id: world.nextId++,
    type: options.type,
    x: Math.floor(options.x),
    y: Math.floor(options.y),
    settlementId: options.settlementId,
    progress: options.complete === false ? 0 : 100,
    complete: options.complete !== false,
    hp: 100,
    builtTick: options.complete === false ? 0 : world.tick,
    workers: 0,
    active: options.complete !== false,
  };
  world.buildings.push(building);
  world.maps.buildings.set(building.id, building);
  const settlement = world.maps.settlements.get(options.settlementId);
  if (settlement) settlement.buildingIds.push(building.id);
  return building;
}

export function createSettlement(world, options) {
  const settlement = {
    id: world.nextId++,
    name: options.name || 'New Camp',
    x: options.x,
    y: options.y,
    tile: Math.floor(options.y) * world.size + Math.floor(options.x),
    kingdomId: options.kingdomId || 0,
    founderId: options.founderId || 0,
    leaderId: options.founderId || 0,
    stage: options.stage ?? 0,
    population: 0,
    resources: { ...emptyResources(), ...(options.resources || {}) },
    buildingIds: [],
    foundedTick: world.tick,
    lastGrowthTick: world.tick,
    lastPopulation: 0,
    growth: 0,
    stability: options.stability ?? 65,
    happiness: options.happiness ?? 65,
    claimRadius: 2,
    blessedUntil: 0,
    disasterAt: 0,
    recoveryFrom: 0,
    pendingBuild: null,
    tech: {},
    production: { food: 0, wood: 0, stone: 0, iron: 0, gold: 0 },
    consumption: 0,
    jobCounts: {},
    populationHistory: [],
    lastEconomyTick: world.tick,
    alive: true,
    capital: false,
    siege: 0,
    siegeBy: 0,
    knownSettlementIds: [],
    tradeRouteIds: [],
  };
  world.settlements.push(settlement);
  world.maps.settlements.set(settlement.id, settlement);
  return settlement;
}

export function createKingdom(world, options) {
  const kingdom = {
    id: world.nextId++,
    name: options.name || 'New Realm',
    color: options.color || '#d1a04a',
    banner: options.banner || { pattern: 0, symbol: 0 },
    foundedTick: world.tick,
    leaderId: options.leaderId || 0,
    capitalId: options.capitalId || 0,
    settlementIds: options.settlementIds ? [...options.settlementIds] : [],
    treasury: options.treasury ?? 20,
    military: 0,
    tech: { agriculture: 0, construction: 0, mining: 0, transport: 0, trade: 0, medicine: 0, military: 0, governance: 0 },
    techPoints: 0,
    era: 0,
    relations: {},
    active: true,
    fallenTick: 0,
    lastTechTick: world.tick,
    lastDiplomacyTick: world.tick,
    peaceStreakStart: 0,
    history: [],
  };
  world.kingdoms.push(kingdom);
  world.maps.kingdoms.set(kingdom.id, kingdom);
  return kingdom;
}

export function settlementPopulation(world, settlement) {
  let count = 0;
  for (const human of world.humans) {
    if (human.alive && human.homeId === settlement.id) count += 1;
  }
  return count;
}

export function kingdomPopulation(world, kingdom) {
  let count = 0;
  for (const human of world.humans) {
    if (human.alive && human.kingdomId === kingdom.id) count += 1;
  }
  return count;
}

export function kingdomSettlements(world, kingdom) {
  const list = [];
  for (const settlement of world.settlements) {
    if (settlement.alive && settlement.kingdomId === kingdom.id) list.push(settlement);
  }
  return list;
}

export function activeKingdoms(world) {
  return world.kingdoms.filter((kingdom) => kingdom.active);
}

export function activeSettlements(world) {
  return world.settlements.filter((settlement) => settlement.alive);
}

export function livingHumans(world) {
  return world.humans.filter((human) => human.alive);
}

export function livingAnimals(world) {
  return world.animals.filter((animal) => animal.alive);
}

export function totalPopulation(world) {
  let count = 0;
  for (const human of world.humans) if (human.alive) count += 1;
  return count;
}

export function removeHuman(world, human) {
  human.alive = false;
  human.partnerId = 0;
  world.maps.humans.delete(human.id);
  for (const other of world.humans) {
    if (other.alive && other.partnerId === human.id) other.partnerId = 0;
  }
  if (human.homeId) {
    const settlement = world.maps.settlements.get(human.homeId);
    if (settlement) settlement.population = Math.max(0, settlement.population - 1);
  }
}

export function removeAnimal(world, animal) {
  animal.alive = false;
  world.maps.animals.delete(animal.id);
}

export function removeBuilding(world, building) {
  world.maps.buildings.delete(building.id);
  const index = world.buildings.indexOf(building);
  if (index >= 0) world.buildings.splice(index, 1);
  const settlement = world.maps.settlements.get(building.settlementId);
  if (settlement) settlement.buildingIds = settlement.buildingIds.filter((id) => id !== building.id);
}

export function buildingAt(world, x, y) {
  for (const building of world.buildings) {
    if (building.x === x && building.y === y) return building;
  }
  return null;
}

export function humanAt(world, x, y, radius = 1.4) {
  let best = null;
  let bestDistance = radius * radius;
  for (const human of world.humans) {
    if (!human.alive) continue;
    const dx = human.x - x;
    const dy = human.y - y;
    const d = dx * dx + dy * dy;
    if (d <= bestDistance) {
      best = human;
      bestDistance = d;
    }
  }
  return best;
}

export function animalAt(world, x, y, radius = 1.2) {
  let best = null;
  let bestDistance = radius * radius;
  for (const animal of world.animals) {
    if (!animal.alive) continue;
    const dx = animal.x - x;
    const dy = animal.y - y;
    const d = dx * dx + dy * dy;
    if (d <= bestDistance) {
      best = animal;
      bestDistance = d;
    }
  }
  return best;
}

export function settlementAt(world, x, y, radius = 2.4) {
  let best = null;
  let bestDistance = radius * radius;
  for (const settlement of world.settlements) {
    if (!settlement.alive) continue;
    const dx = settlement.x - x;
    const dy = settlement.y - y;
    const d = dx * dx + dy * dy;
    if (d <= bestDistance) {
      best = settlement;
      bestDistance = d;
    }
  }
  return best;
}

/** Rebuilds transient maps after import. */
export function rebuildMaps(world) {
  world.maps = {
    humans: new Map(),
    animals: new Map(),
    settlements: new Map(),
    kingdoms: new Map(),
    buildings: new Map(),
    units: new Map(),
  };
  for (const human of world.humans) if (human.alive) world.maps.humans.set(human.id, human);
  for (const animal of world.animals) if (animal.alive) world.maps.animals.set(animal.id, animal);
  for (const settlement of world.settlements) world.maps.settlements.set(settlement.id, settlement);
  for (const kingdom of world.kingdoms) world.maps.kingdoms.set(kingdom.id, kingdom);
  for (const building of world.buildings) world.maps.buildings.set(building.id, building);
  for (const unit of world.units || []) if (unit) world.maps.units.set(unit.id, unit);
}

export function pruneDead(world) {
  world.humans = world.humans.filter((human) => human.alive);
  world.animals = world.animals.filter((animal) => animal.alive);
}

/** Keeps long simulations bounded: old ruins and forgotten realms are archived. */
export function pruneOldWorld(world) {
  const cutoffSettlement = world.tick - DAYS_PER_YEAR * 45;
  const removedSettlements = new Set();
  world.settlements = world.settlements.filter((settlement) => {
    if (settlement.alive) return true;
    const ended = settlement.emptySince || settlement.disasterAt || settlement.foundedTick;
    if (ended < cutoffSettlement) {
      removedSettlements.add(settlement.id);
      world.maps.settlements.delete(settlement.id);
      return false;
    }
    return true;
  });
  if (removedSettlements.size) {
    world.buildings = world.buildings.filter((building) => {
      if (!removedSettlements.has(building.settlementId)) return true;
      world.maps.buildings.delete(building.id);
      return false;
    });
  }
  const cutoffKingdom = world.tick - DAYS_PER_YEAR * 140;
  const removedKingdoms = new Set();
  world.kingdoms = world.kingdoms.filter((kingdom) => {
    if (kingdom.active || kingdom.fallenTick > cutoffKingdom) return true;
    removedKingdoms.add(kingdom.id);
    world.maps.kingdoms.delete(kingdom.id);
    return false;
  });
  if (removedKingdoms.size) {
    for (const kingdom of world.kingdoms) {
      for (const id of Object.keys(kingdom.relations || {})) {
        if (removedKingdoms.has(Number(id))) delete kingdom.relations[id];
      }
    }
    for (const settlement of world.settlements) {
      if (settlement.kingdomId && removedKingdoms.has(settlement.kingdomId)) settlement.kingdomId = 0;
    }
  }
}
