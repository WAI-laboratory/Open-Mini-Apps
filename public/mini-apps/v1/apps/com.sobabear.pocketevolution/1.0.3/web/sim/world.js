/**
 * Pocket Evolution — the living world.
 *
 * The world is one object of typed terrain arrays, a species registry and a
 * flat list of organisms. `stepWorld()` is a fixed 50 ms tick: environment,
 * then plants, then organisms, then births and deaths, then a stats sample.
 * The spatial hash means an organism only looks at nearby cells, and all
 * decisions draw from the world's seeded generator, so the same seed and the
 * same user actions replay exactly.
 *
 * Organism shape, colour and personality come from the genome. Nothing in this
 * file nudges a gene towards a prewritten "good" value; the only feedback is
 * energy, health, reproduction and death.
 */

import {
  clamp,
  crossoverGenome,
  dietClass,
  geneticDiversity,
  genomeDistance,
  mutateGenome,
  phenotype,
  sanitizeGenome,
} from './genome.js';
import { createRng, seedFromText } from './rng.js';
import {
  MAX_LIVING_SPECIES,
  SPECIATION_DISTANCE,
  deriveSpecies,
  makeSpeciesRecord,
  sanitizeDefinition,
} from './species.js';
import {
  BASE_WATER_LEVEL,
  DEFAULT_HEIGHT,
  DEFAULT_WIDTH,
  MAX_HEIGHT,
  MAX_WIDTH,
  averageBiomass,
  findSpawnPoint,
  forEachBrushCell,
  generateTerrain,
  isDeepWater,
  isMountain,
  isWater,
  nearestLand,
  paintBrush,
  markTerrainDirtyRect,
  passable,
  randomPassableNear,
  terrainCapacity,
  terrainSpeed,
  tileTemperature,
} from './terrain.js';
import {
  expireEvents,
  recomputeEventModifiers,
  triggerEvent,
} from './events.js';

export const TICK_SECONDS = 0.05;
export const SAMPLE_TICKS = 40;
export const MAX_POPULATION_LIMIT = 1200;
export const MIN_POPULATION_LIMIT = 20;
export const DEFAULT_POPULATION_LIMIT = 320;
export const HISTORY_LIMIT = 900;
export const ARCHIVE_LIMIT = 120;
export const EVENT_LOG_LIMIT = 220;
export const PULSE_LIMIT = 96;
export const SPECIES_RECORD_LIMIT = 260;

const PLANT_STRIDE = 6;
const GRID_CELL = 10;
const QUERY_LIMIT = 192;

const SENSE = (() => {
  const entries = [];
  for (let i = 0; i < 16; i += 1) {
    const angle = (i / 16) * Math.PI * 2;
    const reach = i % 2 === 0 ? 0.55 : 0.95;
    entries.push({ x: Math.cos(angle) * reach, y: Math.sin(angle) * reach });
  }
  return entries;
})();

const TAG_A = ['Ari', 'Bex', 'Cyd', 'Dax', 'Eli', 'Fen', 'Gia', 'Hux', 'Iri', 'Jax', 'Koa', 'Lux', 'Mira', 'Nix', 'Oli', 'Pax'];
const TAG_B = ['a', 'e', 'i', 'o', 'u'];

export function specimenTag(id) {
  const number = Math.max(1, Math.floor(id));
  return `${TAG_A[number % TAG_A.length]}${TAG_B[number % TAG_B.length]}-${String(number).padStart(3, '0')}`;
}

function finite(value, fallback = 0) {
  return Number.isFinite(value) ? value : fallback;
}

function clampInt(value, min, max) {
  const number = Math.round(Number(value));
  if (!Number.isFinite(number)) return min;
  return Math.max(min, Math.min(max, number));
}

export function normalizeSeed(seed) {
  if (typeof seed === 'string') return seedFromText(seed);
  const number = Number(seed);
  return Number.isFinite(number) ? number >>> 0 : seedFromText('pocket-evolution');
}

function createGrid(width, height, capacity) {
  const cols = Math.ceil(width / GRID_CELL);
  const rows = Math.ceil(height / GRID_CELL);
  return {
    cell: GRID_CELL,
    cols,
    rows,
    head: new Int32Array(cols * rows).fill(-1),
    next: new Int32Array(Math.max(64, capacity + 64)),
  };
}

function ensureGrid(world) {
  const needed = world.organisms.length + 64;
  if (!world.grid || world.grid.next.length < needed) {
    world.grid = createGrid(world.width, world.height, Math.max(needed, world.populationLimit));
  }
  return world.grid;
}

function makeModifiers() {
  return {
    climate: 0,
    plant: 1,
    water: 0,
    disease: 0,
    speed: 1,
    active: [],
    signature: '',
  };
}

/**
 * @param {{
 *   width?: number, height?: number, seed?: number|string, topology?: string,
 *   climate?: number, name?: string, populationLimit?: number, challenge?: any,
 *   coolingRate?: number, schedule?: Array<{at: number, type: string}>
 * }} [options]
 */
export function createWorld(options = {}) {
  const width = clampInt(options.width || DEFAULT_WIDTH, 36, MAX_WIDTH);
  const height = clampInt(options.height || DEFAULT_HEIGHT, 48, MAX_HEIGHT);
  const seed = normalizeSeed(options.seed ?? 1);
  const terrain = generateTerrain(width, height, seed, {
    topology: options.topology,
    climate: options.climate,
  });
  const rng = createRng(seed);
  const world = {
    format: 'pocket-evolution-world',
    version: 1,
    name: String(options.name || 'Petri World').slice(0, 48),
    seed,
    width,
    height,
    topology: terrain.topology,
    tick: 0,
    time: 0,
    climateBase: terrain.climate,
    climate: terrain.climate,
    baseWaterLevel: terrain.waterLevel,
    waterLevel: terrain.waterLevel,
    water: terrain.waterLevel,
    elevation: terrain.elevation,
    moisture: terrain.moisture,
    fertility: terrain.fertility,
    biomass: terrain.biomass,
    heat: terrain.heat,
    sunlight: 0.9,
    events: [],
    schedule: Array.isArray(options.schedule) ? options.schedule.map((entry) => ({ ...entry })) : [],
    modifiers: makeModifiers(),
    species: [],
    organisms: [],
    byId: new Map(),
    nextSpeciesId: 1,
    nextOrganismId: 1,
    populationLimit: clampInt(options.populationLimit || DEFAULT_POPULATION_LIMIT, MIN_POPULATION_LIMIT, MAX_POPULATION_LIMIT),
    counters: {
      births: 0,
      deaths: 0,
      speciations: 0,
      extinctions: 0,
      attacks: 0,
      meals: 0,
      lastBirths: 0,
      lastDeaths: 0,
    },
    history: { samples: [], events: [] },
    archive: [],
    pulses: [],
    rng,
    challenge: options.challenge || null,
    coolingRate: Math.max(0, finite(options.coolingRate, 0)),
    maxGeneration: 0,
    food: 0,
    terrainDirty: true,
    terrainDirtyRect: null,
    plantCursor: 0,
    grid: createGrid(width, height, options.populationLimit || DEFAULT_POPULATION_LIMIT),
    queryOut: new Int32Array(QUERY_LIMIT),
    newbornBuffer: [],
    lastSample: null,
    lastEventAt: -1,
  };
  recomputeEventModifiers(world);
  world.food = averageBiomass(world).ratio;
  return world;
}

// ---------------------------------------------------------------------------
// Registry and lifecycle
// ---------------------------------------------------------------------------

export function speciesById(world, id) {
  return world.species.find((species) => species.id === id) || null;
}

export function addSpecies(world, definition, options = {}) {
  const def = sanitizeDefinition(definition);
  const id = options.id || `s${world.nextSpeciesId++}`;
  const record = makeSpeciesRecord({
    id,
    definition: def,
    bornAt: world.time,
    parentId: options.parentId || null,
    generation: options.generation || 0,
    origin: options.origin || def.origin,
  });
  world.species.push(record);
  if (options.record !== false) {
    recordHistory(world, 'introduction', { speciesId: record.id, name: record.name });
  }
  return record;
}

export function refreshOrganism(org) {
  const ph = phenotype(org.genome);
  org.genome = ph.genome;
  org.mass = ph.mass;
  org.radius = ph.radius;
  org.maxEnergy = ph.maxEnergy;
  org.maxHealth = ph.maxHealth;
  org.speed = ph.speed;
  org.visionRange = ph.visionRange;
  org.lifespan = ph.lifespan;
  org.maturity = ph.maturity;
  org.basal = ph.basal;
  org.moveCost = ph.moveCost;
  org.attackPower = ph.attackPower;
  org.damageReduction = ph.damageReduction;
  org.plantEfficiency = ph.plantEfficiency;
  org.huntDrive = ph.huntDrive;
  org.decisionInterval = ph.decisionInterval;
  org.thermalOptimum = ph.thermalOptimum;
  org.thermalHalfWidth = ph.thermalHalfWidth;
  org.reproductionThreshold = ph.reproductionThreshold;
  org.reproductionCooldown = ph.reproductionCooldown;
  org.reproductionCost = ph.reproductionCost;
  org.childEnergy = ph.childEnergy;
  org.biteAmount = ph.biteAmount;
  org.foodGain = ph.foodGain;
  org.camouflaged = ph.camouflaged;
  org.dietClass = ph.diet;
  org.energy = clamp(finite(org.energy, org.maxEnergy * 0.5), 0, org.maxEnergy);
  org.health = clamp(finite(org.health, org.maxHealth), 0, org.maxHealth);
  return org;
}

function makeOrganism(world, template = {}) {
  const id = world.nextOrganismId++;
  const genome = sanitizeGenome(template.genome);
  const org = {
    id,
    tag: template.tag || specimenTag(id),
    speciesId: template.speciesId,
    alive: true,
    x: finite(template.x, world.width / 2),
    y: finite(template.y, world.height / 2),
    prevX: finite(template.x, world.width / 2),
    prevY: finite(template.y, world.height / 2),
    heading: finite(template.heading, world.rng.angle()),
    age: Math.max(0, finite(template.age, 0)),
    generation: Math.max(0, Math.floor(finite(template.generation, 0))),
    parentA: template.parentA == null ? null : template.parentA,
    parentB: template.parentB == null ? null : template.parentB,
    birthAt: world.time,
    deathAt: null,
    deathCause: null,
    genome,
    mutations: Array.isArray(template.mutations) ? template.mutations.slice(0, 8) : [],
    energy: finite(template.energy, NaN),
    health: finite(template.health, NaN),
    state: template.state || 'wander',
    targetX: finite(template.x, world.width / 2),
    targetY: finite(template.y, world.height / 2),
    targetId: -1,
    wanderAngle: world.rng.angle(),
    thinkAt: world.time + world.rng.next() * 0.4,
    eatAt: 0,
    attackAt: 0,
    reproduceAt: 0,
    offspring: Math.max(0, Math.floor(finite(template.offspring, 0))),
    introduced: Boolean(template.introduced),
    kills: 0,
    meals: 0,
    sick: false,
    sickUntil: 0,
    immuneUntil: 0,
    hitFlash: 0,
    climbingWater: false,
    wanderCount: 0,
  };
  refreshOrganism(org);
  if (!Number.isFinite(template.energy) || template.energy == null) org.energy = org.maxEnergy * 0.58;
  if (!Number.isFinite(template.health) || template.health == null) org.health = org.maxHealth * 0.92;
  org.energy = clamp(org.energy, 0, org.maxEnergy);
  org.health = clamp(org.health, 0, org.maxHealth);
  return org;
}

function registerOrganism(world, org) {
  if (!org || !org.alive) return false;
  if (world.organisms.length >= world.populationLimit) return false;
  if (!speciesById(world, org.speciesId)) return false;
  world.organisms.push(org);
  world.byId.set(org.id, org);
  const species = speciesById(world, org.speciesId);
  if (species) {
    species.liveCount += 1;
    if (!org.introduced) species.births += 1;
    if (species.liveCount > species.peakCount) species.peakCount = species.liveCount;
  }
  if (!org.introduced) world.counters.births += 1;
  if (org.generation > world.maxGeneration) world.maxGeneration = org.generation;
  pushPulse(world, { type: 'birth', x: org.x, y: org.y, speciesId: org.speciesId });
  return true;
}

function pushPulse(world, pulse) {
  if (world.pulses.length >= PULSE_LIMIT) world.pulses.shift();
  world.pulses.push(pulse);
}

export function killOrganism(world, org, cause = 'age', killer = null) {
  if (!org || !org.alive) return false;
  org.alive = false;
  org.deathAt = world.time;
  org.deathCause = cause;
  world.counters.deaths += 1;
  const species = speciesById(world, org.speciesId);
  if (species) {
    species.liveCount = Math.max(0, species.liveCount - 1);
    species.deaths += 1;
  }
  const index = Math.floor(org.y) * world.width + Math.floor(org.x);
  if (index >= 0 && index < world.biomass.length) {
    if (!isMountain(world, index)) {
      world.fertility[index] = Math.min(255, world.fertility[index] + Math.round(10 + org.mass * 6));
      if (!isDeepWater(world, index)) {
        const capacity = terrainCapacity(world, index);
        if (capacity > 0) {
          world.biomass[index] = Math.min(capacity, world.biomass[index] + Math.min(24, org.mass * 3));
        }
      }
    }
  }
  archiveOrganism(world, org, cause, killer);
  pushPulse(world, { type: 'death', x: org.x, y: org.y, speciesId: org.speciesId, cause });
  return true;
}

function archiveOrganism(world, org, cause, killer) {
  const entry = {
    id: org.id,
    tag: org.tag,
    speciesId: org.speciesId,
    generation: org.generation,
    birthAt: org.birthAt,
    deathAt: world.time,
    deathCause: cause,
    killerId: killer ? killer.id : null,
    age: org.age,
    parentA: org.parentA,
    parentB: org.parentB,
    offspring: org.offspring,
    kills: org.kills,
    meals: org.meals,
    genome: { ...org.genome },
    mutations: org.mutations.slice(0, 6),
    energy: org.energy,
    maxEnergy: org.maxEnergy,
    health: 0,
    maxHealth: org.maxHealth,
    x: org.x,
    y: org.y,
  };
  if (world.archive.length >= ARCHIVE_LIMIT) world.archive.splice(0, world.archive.length - ARCHIVE_LIMIT + 1);
  world.archive.push(entry);
}

export function archiveFor(world, id) {
  return world.archive.find((entry) => entry.id === id) || null;
}

export function organismById(world, id) {
  return world.byId.get(id) || null;
}

export function introduceSpecies(world, definition, count = 10, options = {}) {
  const species = options.species || addSpecies(world, definition, options);
  const population = clampInt(count, 0, 60);
  const center = options.x == null || options.y == null
    ? findSpawnPoint(world, world.rng, { preferFood: true })
    : { x: options.x, y: options.y };
  for (let i = 0; i < population; i += 1) {
    if (world.organisms.length >= world.populationLimit) break;
    const point = randomPassableNear(world, world.rng, center.x, center.y, Math.max(2, options.spread || 6));
    const org = makeOrganism(world, {
      speciesId: species.id,
      genome: species.typeGenome,
      x: point.x + world.rng.range(-0.4, 0.4),
      y: point.y + world.rng.range(-0.4, 0.4),
      generation: options.generation || 0,
      introduced: true,
      age: world.rng.range(0, Math.min(7, species.typeGenome.lifespan || 7)),
      energy: world.rng.range(0.55, 0.76),
    });
    registerOrganism(world, org);
  }
  if (options.recordSample !== false) recordSample(world);
  return species;
}

export function spawnSpeciesAt(world, speciesId, x, y, count = 3) {
  const species = speciesById(world, speciesId);
  if (!species) return 0;
  let spawned = 0;
  const population = clampInt(count, 0, 20);
  for (let i = 0; i < population && world.organisms.length < world.populationLimit; i += 1) {
    const point = randomPassableNear(world, world.rng, x, y, 5);
    const org = makeOrganism(world, {
      speciesId: species.id,
      genome: species.typeGenome,
      x: point.x,
      y: point.y,
      generation: 0,
      introduced: true,
      age: world.rng.range(0, 5),
      energy: world.rng.range(0.5, 0.72),
    });
    if (registerOrganism(world, org)) spawned += 1;
  }
  if (spawned) recordSample(world);
  return spawned;
}

export function setPopulationLimit(world, limit) {
  world.populationLimit = clampInt(limit, MIN_POPULATION_LIMIT, MAX_POPULATION_LIMIT);
  ensureGrid(world);
}

// ---------------------------------------------------------------------------
// Spatial queries
// ---------------------------------------------------------------------------

export function rebuildGrid(world) {
  const grid = ensureGrid(world);
  grid.head.fill(-1);
  const organisms = world.organisms;
  for (let i = 0; i < organisms.length; i += 1) {
    const org = organisms[i];
    if (!org || !org.alive) continue;
    const cx = clamp(Math.floor(org.x / grid.cell), 0, grid.cols - 1);
    const cy = clamp(Math.floor(org.y / grid.cell), 0, grid.rows - 1);
    const cell = cy * grid.cols + cx;
    grid.next[i] = grid.head[cell];
    grid.head[cell] = i;
  }
  return grid;
}

/**
 * Fills `world.queryOut` with indices of living organisms inside the radius.
 * The caller uses it immediately; no allocation happens per query.
 */
export function queryRadius(world, x, y, radius) {
  const grid = ensureGrid(world);
  const out = world.queryOut;
  const r2 = radius * radius;
  let count = 0;
  const minX = clamp(Math.floor((x - radius) / grid.cell), 0, grid.cols - 1);
  const maxX = clamp(Math.floor((x + radius) / grid.cell), 0, grid.cols - 1);
  const minY = clamp(Math.floor((y - radius) / grid.cell), 0, grid.rows - 1);
  const maxY = clamp(Math.floor((y + radius) / grid.cell), 0, grid.rows - 1);
  for (let cy = minY; cy <= maxY; cy += 1) {
    for (let cx = minX; cx <= maxX; cx += 1) {
      let at = grid.head[cy * grid.cols + cx];
      while (at !== -1) {
        const org = world.organisms[at];
        if (org && org.alive) {
          const dx = org.x - x;
          const dy = org.y - y;
          if (dx * dx + dy * dy <= r2) {
            if (count < out.length) out[count] = at;
            count += 1;
          }
        }
        at = grid.next[at];
      }
    }
  }
  return count;
}

export function closestOrganism(world, x, y, maxRadius = 8) {
  let best = null;
  let bestDistance = maxRadius * maxRadius;
  for (const org of world.organisms) {
    if (!org.alive) continue;
    const dx = org.x - x;
    const dy = org.y - y;
    const distance = dx * dx + dy * dy;
    const reach = maxRadius + org.radius;
    if (distance <= reach * reach && distance < bestDistance) {
      bestDistance = distance;
      best = org;
    }
  }
  return best;
}

// ---------------------------------------------------------------------------
// Environment and plant growth
// ---------------------------------------------------------------------------

function processSchedule(world) {
  if (!world.schedule.length) return;
  for (let i = world.schedule.length - 1; i >= 0; i -= 1) {
    const entry = world.schedule[i];
    if (!entry || entry.at > world.time) continue;
    world.schedule.splice(i, 1);
    triggerWorldEvent(world, entry.type, { center: entry.center, intensity: entry.intensity });
  }
}

export function triggerWorldEvent(world, type, options = {}) {
  const event = triggerEvent(world, type, world.rng, options);
  if (!event) return null;
  recordHistory(world, 'environment', { event: type, duration: Math.round(event.endsAt - event.startAt) });
  if (type === 'meteor' && event.center) {
    const radius = event.radius;
    for (const org of world.organisms) {
      if (!org.alive) continue;
      const dx = org.x - event.center.x;
      const dy = org.y - event.center.y;
      const distance = Math.sqrt(dx * dx + dy * dy);
      if (distance > radius) continue;
      const falloff = 1 - distance / radius;
      org.health -= 70 * falloff * event.intensity;
      org.energy = Math.max(0, org.energy - 35 * falloff);
      org.hitFlash = world.time;
      if (org.health <= 0) killOrganism(world, org, 'meteor');
    }
  }
  recomputeEventModifiers(world);
  return event;
}

function updateAbiotic(world) {
  expireEvents(world);
  processSchedule(world);
  if (world.coolingRate > 0) {
    world.climateBase = Math.max(-18, world.climateBase - world.coolingRate * TICK_SECONDS);
  }
  world.climate = world.climateBase + (world.modifiers.climate || 0);
  world.waterLevel = clamp(world.baseWaterLevel + (world.modifiers.water || 0), 0.18, 0.44);
  world.water = world.waterLevel;
  world.sunlight = 0.55 + 0.45 * (0.5 + 0.5 * Math.sin(world.time * 0.035 + 1.1));
}

function growPlants(world) {
  const size = world.biomass.length;
  const visits = Math.ceil(size / PLANT_STRIDE);
  const plantFactor = (world.modifiers.plant || 1) * (0.62 + 0.38 * world.sunlight);
  for (let step = 0; step < visits; step += 1) {
    const index = (world.plantCursor + step) % size;
    const capacity = terrainCapacity(world, index);
    if (capacity <= 0) {
      if (world.biomass[index] > 0) world.biomass[index] = Math.max(0, world.biomass[index] - 0.04);
      continue;
    }
    const temperature = tileTemperature(world, index);
    const thermal = Math.exp(-Math.pow((temperature - 17) / 13.5, 2));
    const water = isWater(world, index) ? 0.8 : 0.18 + (world.moisture[index] / 255) * 0.82;
    const biomass = world.biomass[index];
    if (biomass > capacity) {
      world.biomass[index] = Math.max(capacity, biomass - 0.08);
      continue;
    }
    const deficit = capacity - biomass;
    if (deficit <= 0.1) continue;
    const perVisit = 0.0011 * TICK_SECONDS * PLANT_STRIDE;
    const growth = deficit * perVisit * (0.18 + thermal * 0.82) * water * plantFactor;
    world.biomass[index] = biomass + growth;
  }
  world.plantCursor = (world.plantCursor + visits) % size;
}

// ---------------------------------------------------------------------------
// Behaviour
// ---------------------------------------------------------------------------

function thermalHealthLoss(org, temperature) {
  const excess = Math.abs(temperature - org.thermalOptimum) - org.thermalHalfWidth;
  if (excess <= 0) return 0;
  return Math.min(4, excess * excess * 0.018);
}

function turnToward(current, desired, maxTurn) {
  let delta = desired - current;
  while (delta > Math.PI) delta -= Math.PI * 2;
  while (delta < -Math.PI) delta += Math.PI * 2;
  if (delta > maxTurn) delta = maxTurn;
  else if (delta < -maxTurn) delta = -maxTurn;
  return current + delta;
}

function canMate(org, other, time) {
  return (
    other &&
    other.alive &&
    other.speciesId === org.speciesId &&
    other.id !== org.id &&
    other.age >= other.maturity &&
    other.reproduceAt <= time &&
    other.energy >= other.reproductionThreshold * 0.78
  );
}

function canHunt(org, other) {
  if (!other || !other.alive || other.speciesId === org.speciesId) return false;
  if (org.huntDrive < 0.28) return false;
  if (other.size > org.genome.size * 1.5 && other.health > other.maxHealth * 0.42) return false;
  if (other.attackPower > org.attackPower * 1.55 && other.health > other.maxHealth * 0.6) return false;
  return true;
}

function nearLandTarget(world, org) {
  const land = nearestLand(world, org.x, org.y, 22);
  if (land) {
    org.targetX = land.x;
    org.targetY = land.y;
    org.state = 'escape';
    return true;
  }
  return false;
}

function think(world, org) {
  const time = world.time;
  org.thinkAt = time + org.decisionInterval * (0.72 + world.rng.next() * 0.56);
  if (!org.alive) return;
  if (!passable(world, Math.floor(org.y) * world.width + Math.floor(org.x))) {
    if (nearLandTarget(world, org)) return;
  }

  const radius = Math.max(5, org.visionRange);
  const near = queryRadius(world, org.x, org.y, radius);
  let threat = null;
  let threatDistance = Infinity;
  let prey = null;
  let preyScore = -Infinity;
  let mate = null;
  let mateDistance = Infinity;
  let closeKin = 0;
  const timeNow = world.time;

  for (let i = 0; i < near; i += 1) {
    const other = world.organisms[world.queryOut[i]];
    if (!other || !other.alive || other.id === org.id) continue;
    const dx = other.x - org.x;
    const dy = other.y - org.y;
    const distanceSq = dx * dx + dy * dy;
    const distance = Math.sqrt(distanceSq);
    if (distance < 8 && other.speciesId === org.speciesId) closeKin += 1;

    // A predator can only find us within its vision reduced by our camouflage.
    const seenDistance = other.visionRange * (1 - org.camouflaged * 0.82) + other.radius;
    if (
      other.huntDrive > 0.3 &&
      other.attackPower > org.attackPower * 0.74 &&
      distance < seenDistance &&
      (other.genome.size > org.genome.size * 0.92 || other.health > other.maxHealth * 0.6)
    ) {
      if (distance < threatDistance) {
        threatDistance = distance;
        threat = other;
      }
    }

    if (canHunt(org, other)) {
      const visible = distance < org.visionRange * (1 - other.camouflaged * 0.82) + other.radius;
      if (visible) {
        const weakness = 1 + (1 - other.health / other.maxHealth) * 0.7;
        const score = (other.mass * weakness) / (distance + 2);
        if (score > preyScore) {
          preyScore = score;
          prey = other;
        }
      }
    }

    if (canMate(org, other, timeNow) && distance < mateDistance) {
      mateDistance = distance;
      mate = other;
    }
  }

  // Disease spreads where organisms are crowded. Defence and luck matter, but
  // the event does not select a species.
  if (world.modifiers.disease > 0 && !org.sick && timeNow >= org.immuneUntil) {
    const risk = 0.0022 * world.modifiers.disease * (1 + closeKin * 0.32);
    if (world.rng.chance(risk)) {
      org.sick = true;
      org.sickUntil = timeNow + 8 + world.rng.range(0, 5);
    }
  }

  if (org.sick && timeNow >= org.sickUntil) {
    org.sick = false;
    org.immuneUntil = timeNow + 24;
  }

  if (threat) {
    const away = Math.atan2(org.y - threat.y, org.x - threat.x);
    const distance = 10 + org.visionRange;
    org.targetX = clamp(org.x + Math.cos(away) * distance, 1, world.width - 2);
    org.targetY = clamp(org.y + Math.sin(away) * distance, 1, world.height - 2);
    org.state = 'flee';
    org.targetId = threat.id;
    return;
  }

  const tile = Math.floor(org.y) * world.width + Math.floor(org.x);
  if (isDeepWater(world, tile)) {
    if (nearLandTarget(world, org)) return;
  }

  // Reproduction comes before a full belly: a fed adult looks for a partner
  // or divides. The mutation rate and strategy are properties of its species.
  const ready =
    org.age >= org.maturity &&
    org.energy >= org.reproductionThreshold &&
    org.reproduceAt <= timeNow &&
    world.organisms.length + world.newbornBuffer.length < world.populationLimit;

  if (ready) {
    if (speciesReproduction(world, org) === 'sexual') {
      if (mate) {
        if (mateDistance <= org.radius + mate.radius + 2.2) {
          reproduce(world, org, mate);
          org.state = 'rest';
          return;
        }
        org.targetId = mate.id;
        org.targetX = mate.x;
        org.targetY = mate.y;
        org.state = 'court';
        return;
      }
    } else {
      reproduce(world, org, null);
      org.state = 'rest';
      return;
    }
  }

  const hungry = org.energy < org.maxEnergy * 0.88;
  const canGraze = org.plantEfficiency > 0.08 && !isDeepWater(world, tile);
  const huntingWill = org.huntDrive * (0.25 + org.genome.aggression * 1.1);
  if (huntingWill >= 0.45 && prey && org.energy < org.maxEnergy * 0.82) {
    org.targetId = prey.id;
    org.targetX = prey.x;
    org.targetY = prey.y;
    org.state = 'hunt';
    return;
  }
  if (hungry && canGraze) {
    const food = findPlantTarget(world, org);
    if (food) {
      org.targetX = food.x;
      org.targetY = food.y;
      org.state = 'graze';
      return;
    }
    if (world.biomass[tile] >= 3) {
      org.targetX = org.x;
      org.targetY = org.y;
      org.state = 'graze';
      return;
    }
  }
  if (prey && org.energy < org.maxEnergy * 0.58) {
    org.targetId = prey.id;
    org.targetX = prey.x;
    org.targetY = prey.y;
    org.state = 'hunt';
    return;
  }
  if (ready && mate) {
    org.targetId = mate.id;
    org.targetX = mate.x;
    org.targetY = mate.y;
    org.state = 'court';
    return;
  }

  org.wanderAngle += world.rng.gaussian() * 0.55;
  const distance = 5 + world.rng.next() * 9;
  org.targetX = clamp(org.x + Math.cos(org.wanderAngle) * distance, 1, world.width - 2);
  org.targetY = clamp(org.y + Math.sin(org.wanderAngle) * distance, 1, world.height - 2);
  org.targetId = -1;
  org.state = org.energy > org.maxEnergy * 0.86 ? 'rest' : 'wander';
}

function speciesReproduction(world, org) {
  const species = speciesById(world, org.speciesId);
  return species ? species.reproduction : 'asexual';
}

function findPlantTarget(world, org) {
  const current = Math.floor(org.y) * world.width + Math.floor(org.x);
  if (passable(world, current) && world.biomass[current] > 5) {
    return { x: org.x, y: org.y };
  }
  const samples = Math.max(6, Math.min(16, Math.round(6 + org.genome.intelligence * 5)));
  let best = null;
  let bestScore = 0;
  for (let i = 0; i < samples; i += 1) {
    const sense = SENSE[i];
    const distance = org.visionRange * (i % 2 === 0 ? 0.52 : 0.9);
    const x = Math.round(org.x + sense.x * distance);
    const y = Math.round(org.y + sense.y * distance);
    if (x < 0 || x >= world.width || y < 0 || y >= world.height) continue;
    const index = y * world.width + x;
    if (!passable(world, index) || isDeepWater(world, index)) continue;
    const biomass = world.biomass[index];
    if (biomass < 3) continue;
    const score = biomass * (1.1 - (i / samples) * 0.14);
    if (score > bestScore) {
      bestScore = score;
      best = { x: x + 0.5, y: y + 0.5 };
    }
  }
  return best;
}

function reproduce(world, org, mate) {
  if (world.organisms.length + world.newbornBuffer.length >= world.populationLimit) return false;
  const species = speciesById(world, org.speciesId);
  if (!species || org.energy < org.reproductionThreshold * (mate ? 0.78 : 0.9)) return false;
  if (org.reproduceAt > world.time) return false;
  if (mate && (mate.reproduceAt > world.time || !mate.alive)) return false;

  let genome;
  let mutations;
  let parentB = null;
  if (mate) {
    const crossed = crossoverGenome(org.genome, mate.genome, world.rng);
    const mutated = mutateGenome(crossed, species.mutationRate, world.rng);
    genome = mutated.genome;
    mutations = mutated.mutations;
    parentB = mate.id;
  } else {
    const mutated = mutateGenome(org.genome, species.mutationRate, world.rng);
    genome = mutated.genome;
    mutations = mutated.mutations;
  }

  const childSpecies = childSpeciesFor(world, species, genome);
  const point = mate
    ? randomPassableNear(world, world.rng, (org.x + mate.x) / 2, (org.y + mate.y) / 2, 3)
    : randomPassableNear(world, world.rng, org.x, org.y, 2.5);
  const child = makeOrganism(world, {
    speciesId: childSpecies.id,
    genome,
    x: point.x,
    y: point.y,
    generation: Math.max(org.generation, mate ? mate.generation : -1) + 1,
    parentA: org.id,
    parentB,
    mutations,
    age: 0,
    energy: 0.22,
  });
  child.energy = child.maxEnergy * 0.24;
  child.health = child.maxHealth;
  child.parentA = org.id;
  child.parentB = parentB;
  child.mutations = mutations.slice(0, 8);
  child.generation = Math.max(org.generation, mate ? mate.generation : 0) + 1;
  world.newbornBuffer.push(child);

  const cost = org.reproductionCost * (mate ? 0.62 : 1);
  org.energy = Math.max(0, org.energy - cost);
  org.reproduceAt = world.time + org.reproductionCooldown;
  org.offspring += 1;
  if (mate) {
    mate.energy = Math.max(0, mate.energy - mate.reproductionCost * 0.62);
    mate.reproduceAt = world.time + mate.reproductionCooldown;
    mate.offspring += 1;
  }
  return true;
}

function livingSpeciesCount(world) {
  return world.species.reduce((count, species) => (species.extinctAt ? count : count + 1), 0);
}

function childSpeciesFor(world, parent, genome) {
  if (genomeDistance(genome, parent.typeGenome) < SPECIATION_DISTANCE) return parent;
  if (livingSpeciesCount(world) >= MAX_LIVING_SPECIES) return parent;
  if (world.species.length >= SPECIES_RECORD_LIMIT) return parent;
  const existingNames = world.species.map((species) => species.name);
  const record = deriveSpecies({
    id: `s${world.nextSpeciesId++}`,
    parent,
    genome,
    bornAt: world.time,
    rng: world.rng,
    existingNames,
  });
  world.species.push(record);
  world.counters.speciations += 1;
  recordHistory(world, 'speciation', { speciesId: record.id, parentId: parent.id, name: record.name });
  return record;
}

function bite(world, org, prey) {
  if (world.time < org.attackAt) return;
  const damage = org.attackPower * (0.84 + world.rng.next() * 0.32);
  const blocked = damage * prey.damageReduction;
  prey.health -= damage - blocked;
  prey.hitFlash = world.time;
  world.counters.attacks += 1;
  const gain = (damage - blocked) * (0.1 + org.huntDrive * 0.28);
  org.energy = Math.min(org.maxEnergy, org.energy + gain);
  const recoil = prey.defensePower ? prey.defensePower * 0.05 : prey.damageReduction * prey.attackPower * 0.16;
  org.health = Math.max(0, org.health - recoil);
  org.attackAt = world.time + 0.72 + (1 - org.genome.aggression) * 0.18;
  if (prey.health <= 0) {
    org.kills += 1;
    const bonus = prey.mass * 5 + prey.maxEnergy * 0.1;
    org.energy = Math.min(org.maxEnergy, org.energy + bonus);
    killOrganism(world, prey, 'predation', org);
    org.state = 'rest';
    org.targetId = -1;
  }
}

function eatPlant(world, org, tile) {
  if (world.time < org.eatAt) return;
  const biomass = world.biomass[tile];
  if (biomass <= 0) return;
  const taken = Math.min(biomass, org.biteAmount);
  world.biomass[tile] = biomass - taken;
  const wet = isWater(world, tile) ? 0.82 : 1;
  org.energy = Math.min(org.maxEnergy, org.energy + taken * org.foodGain * wet);
  org.meals += 1;
  org.eatAt = world.time + 0.86;
  world.counters.meals += 1;
}

function moveOrganism(world, org, speedFactor) {
  const tile = Math.floor(org.y) * world.width + Math.floor(org.x);
  let targetX = org.targetX;
  let targetY = org.targetY;
  if (!Number.isFinite(targetX) || !Number.isFinite(targetY)) {
    targetX = org.x + Math.cos(org.heading) * 5;
    targetY = org.y + Math.sin(org.heading) * 5;
  }
  let desired = Math.atan2(targetY - org.y, targetX - org.x);
  if (org.state === 'wander' || org.state === 'rest') {
    desired += Math.sin(world.time * 2.4 + org.id * 1.7) * 0.16;
  }
  const turnRate = 1.9 + org.genome.intelligence * 1.1;
  org.heading = turnToward(org.heading, desired, turnRate * TICK_SECONDS);
  const terrain = terrainSpeed(world, tile);
  const eventSpeed = world.modifiers.speed || 1;
  const ageFactor = org.age > org.lifespan * 0.85 ? 0.78 : 1;
  const speed = org.speed * speedFactor * Math.max(0.18, terrain) * eventSpeed * ageFactor;
  let step = speed * TICK_SECONDS;
  let nx = org.x + Math.cos(org.heading) * step;
  let ny = org.y + Math.sin(org.heading) * step;
  let nextTile = Math.floor(ny) * world.width + Math.floor(nx);
  if (!passable(world, nextTile)) {
    const options = [0.9, -0.9, 1.7, -1.7, Math.PI];
    let found = false;
    for (const offset of options) {
      const heading = org.heading + offset;
      nx = org.x + Math.cos(heading) * step;
      ny = org.y + Math.sin(heading) * step;
      nextTile = Math.floor(ny) * world.width + Math.floor(nx);
      if (passable(world, nextTile)) {
        org.heading = heading;
        found = true;
        break;
      }
    }
    if (!found) {
      org.targetX = org.x;
      org.targetY = org.y;
      return 0;
    }
  }
  nx = clamp(nx, 0.5, world.width - 1.5);
  ny = clamp(ny, 0.5, world.height - 1.5);
  if (Math.abs(nx - org.x) < 1e-5 && Math.abs(ny - org.y) < 1e-5) return 0;
  const distance = Math.sqrt((nx - org.x) * (nx - org.x) + (ny - org.y) * (ny - org.y));
  org.x = nx;
  org.y = ny;
  return distance;
}

function updateOrganism(world, org) {
  if (!org || !org.alive) return;
  org.prevX = org.x;
  org.prevY = org.y;
  const dt = TICK_SECONDS;
  org.age += dt;
  const tile = Math.floor(org.y) * world.width + Math.floor(org.x);
  const temperature = tileTemperature(world, tile);
  const heatLoss = thermalHealthLoss(org, temperature);
  const sickLoss = org.sick ? 1.25 : 0;

  if (!Number.isFinite(org.x) || !Number.isFinite(org.y) || !Number.isFinite(org.energy) || !Number.isFinite(org.health)) {
    killOrganism(world, org, 'unknown');
    return;
  }

  if (org.sick && world.time >= org.sickUntil) {
    org.sick = false;
    org.immuneUntil = world.time + 24;
  }

  if (world.time >= org.thinkAt) think(world, org);

  if (org.state === 'hunt' && org.targetId >= 0) {
    const prey = world.byId.get(org.targetId);
    if (prey && prey.alive) {
      org.targetX = prey.x;
      org.targetY = prey.y;
      const dx = prey.x - org.x;
      const dy = prey.y - org.y;
      if (dx * dx + dy * dy <= Math.pow(org.radius + prey.radius + 1.6, 2)) {
        bite(world, org, prey);
      }
    } else {
      org.targetId = -1;
      org.state = 'wander';
    }
  } else if (org.state === 'court' && org.targetId >= 0) {
    const mate = world.byId.get(org.targetId);
    if (mate && mate.alive && canMate(org, mate, world.time)) {
      org.targetX = mate.x;
      org.targetY = mate.y;
      const dx = mate.x - org.x;
      const dy = mate.y - org.y;
      if (dx * dx + dy * dy <= Math.pow(org.radius + mate.radius + 2.1, 2)) {
        reproduce(world, org, mate);
        org.state = 'rest';
        org.targetId = -1;
      }
    } else {
      org.targetId = -1;
      org.state = 'wander';
    }
  } else if (org.state === 'graze') {
    const currentTile = Math.floor(org.y) * world.width + Math.floor(org.x);
    const dx = org.targetX - org.x;
    const dy = org.targetY - org.y;
    const close = dx * dx + dy * dy < 2.4;
    if (close || world.biomass[currentTile] > 2) {
      eatPlant(world, org, currentTile);
    }
  }

  let speedFactor =
    org.state === 'flee' ? 1.16 : org.state === 'hunt' ? 1.08 : org.state === 'court' ? 0.86 : org.state === 'escape' ? 1.12 : org.state === 'rest' ? 0.52 : 0.7;
  if (org.state === 'graze') {
    const currentTile = Math.floor(org.y) * world.width + Math.floor(org.x);
    if (world.biomass[currentTile] > 2) speedFactor = 0.16;
    else speedFactor = 0.72;
  }
  if (isDeepWater(world, tile)) {
    speedFactor *= 0.7;
    org.health -= 4.2 * dt;
  }
  const moved = moveOrganism(world, org, speedFactor);
  const actualSpeed = moved / dt;
  const speedRatio = clamp(actualSpeed / Math.max(1, org.speed), 0, 1.6);
  const moveBurn = org.moveCost * speedRatio * speedRatio;
  const burn = (org.basal + moveBurn) * (1 + heatLoss * 0.04) * (org.sick ? 1.18 : 1);
  org.energy = Math.max(0, org.energy - burn * dt);

  let health = org.health;
  health -= heatLoss * dt;
  health -= sickLoss * dt;
  if (org.energy <= 0) health -= 2.1 * dt;
  if (org.age > org.lifespan * 0.8) {
    const old = (org.age - org.lifespan * 0.8) / (org.lifespan * 0.2);
    health -= Math.min(2.2, old * 1.2) * dt;
  }
  if (org.energy > org.maxEnergy * 0.78 && !org.sick) health += 0.24 * dt;
  org.health = Math.min(org.maxHealth, health);
  org.energy = Math.min(org.maxEnergy, Math.max(0, org.energy));

  if (org.health <= 0) {
    let cause = 'starvation';
    if (heatLoss > 0.1) cause = 'climate';
    else if (org.sick) cause = 'disease';
    else if (org.age > org.lifespan * 0.8) cause = 'age';
    else if (isDeepWater(world, tile)) cause = 'drowning';
    killOrganism(world, org, cause);
    return;
  }
  if (org.age >= org.lifespan) {
    killOrganism(world, org, 'age');
  }
}

// ---------------------------------------------------------------------------
// Simulation step
// ---------------------------------------------------------------------------

export function stepWorld(world) {
  world.tick += 1;
  world.time += TICK_SECONDS;
  updateAbiotic(world);
  growPlants(world);
  rebuildGrid(world);
  world.newbornBuffer.length = 0;
  const organisms = world.organisms;
  for (let i = 0; i < organisms.length; i += 1) {
    const org = organisms[i];
    if (org && org.alive) updateOrganism(world, org);
  }
  if (world.newbornBuffer.length) {
    for (const child of world.newbornBuffer) {
      if (!registerOrganism(world, child)) {
        // The population cap can be reached between decision and registration.
        break;
      }
    }
    world.newbornBuffer.length = 0;
  }
  compactOrganisms(world);
  if (world.tick % SAMPLE_TICKS === 0) recordSample(world);
}

function compactOrganisms(world) {
  const organisms = world.organisms;
  let write = 0;
  for (let read = 0; read < organisms.length; read += 1) {
    const org = organisms[read];
    if (org && org.alive) {
      organisms[write] = org;
      write += 1;
    } else if (org) {
      world.byId.delete(org.id);
    }
  }
  if (write !== organisms.length) organisms.length = write;
}

export function advance(world, ticks = 1) {
  const steps = Math.max(1, Math.min(20_000, Math.floor(ticks)));
  for (let i = 0; i < steps; i += 1) stepWorld(world);
  return world;
}

// ---------------------------------------------------------------------------
// Statistics, history and lineage
// ---------------------------------------------------------------------------

export function recordHistory(world, type, data = {}) {
  const entry = {
    time: Math.round(world.time * 100) / 100,
    type,
    ...data,
  };
  world.history.events.push(entry);
  if (world.history.events.length > EVENT_LOG_LIMIT) world.history.events.splice(0, world.history.events.length - EVENT_LOG_LIMIT);
  return entry;
}

export function recordSample(world) {
  for (const species of world.species) species.liveCount = 0;
  let speed = 0;
  let size = 0;
  let vision = 0;
  let lifespan = 0;
  let diet = 0;
  let tolerance = 0;
  const genomes = [];
  const stride = Math.max(1, Math.floor(world.organisms.length / 24));
  for (let i = 0; i < world.organisms.length; i += 1) {
    const org = world.organisms[i];
    if (!org.alive) continue;
    const species = speciesById(world, org.speciesId);
    if (species) species.liveCount += 1;
    speed += org.speed;
    size += org.genome.size;
    vision += org.genome.vision;
    lifespan += org.lifespan;
    diet += org.genome.diet;
    tolerance += org.genome.tolerance;
    if (i % stride === 0 && genomes.length < 24) genomes.push(org.genome);
  }
  const population = world.organisms.length;
  for (const species of world.species) {
    if (species.liveCount > species.peakCount) species.peakCount = species.liveCount;
    if (species.liveCount === 0 && species.peakCount > 0 && !species.extinctAt) {
      species.extinctAt = world.time;
      world.counters.extinctions += 1;
      recordHistory(world, 'extinction', { speciesId: species.id, name: species.name, peak: species.peakCount });
    }
  }
  const speciesCounts = {};
  for (const species of world.species) {
    if (species.liveCount > 0) speciesCounts[species.id] = species.liveCount;
  }
  const food = averageBiomass(world);
  const births = world.counters.births - world.counters.lastBirths;
  const deaths = world.counters.deaths - world.counters.lastDeaths;
  world.counters.lastBirths = world.counters.births;
  world.counters.lastDeaths = world.counters.deaths;
  const sample = {
    time: Math.round(world.time * 10) / 10,
    population,
    births,
    deaths,
    avgSpeed: population ? speed / population : 0,
    avgSize: population ? size / population : 0,
    avgVision: population ? vision / population : 0,
    avgLifespan: population ? lifespan / population : 0,
    avgDiet: population ? diet / population : 0,
    avgTolerance: population ? tolerance / population : 0,
    diversity: geneticDiversity(genomes),
    food: food.ratio,
    temp: Math.round(world.climate * 10) / 10,
    sunlight: Math.round(world.sunlight * 100) / 100,
    generation: world.maxGeneration,
    speciesCount: world.species.filter((species) => species.liveCount > 0).length,
    speciesCounts,
    events: (world.modifiers.active || []).map((event) => event.type),
  };
  world.history.samples.push(sample);
  if (world.history.samples.length > HISTORY_LIMIT) {
    world.history.samples.splice(0, world.history.samples.length - HISTORY_LIMIT);
  }
  world.food = sample.food;
  world.lastSample = sample;
  return sample;
}

export function findLivingDescendants(world, id, limit = 12) {
  const found = [];
  let frontier = [id];
  const visited = new Set(frontier);
  for (let depth = 0; depth < 8 && found.length < limit; depth += 1) {
    const next = [];
    for (const org of world.organisms) {
      if (!org.alive) continue;
      if ((org.parentA != null && frontier.includes(org.parentA)) || (org.parentB != null && frontier.includes(org.parentB))) {
        if (!visited.has(org.id)) {
          visited.add(org.id);
          found.push(org);
          next.push(org.id);
          if (found.length >= limit) break;
        }
      }
    }
    if (!next.length) break;
    frontier = next;
  }
  return found;
}

export function lineageFor(world, id) {
  const candidate = world.byId.get(id) || null;
  const living = candidate && candidate.alive ? candidate : null;
  const archived = archiveFor(world, id);
  const record = living || archived;
  if (!record) return null;
  const parentCandidateA = record.parentA != null ? world.byId.get(record.parentA) : null;
  const parentCandidateB = record.parentB != null ? world.byId.get(record.parentB) : null;
  const parentA = (parentCandidateA && parentCandidateA.alive ? parentCandidateA : null) || (record.parentA != null ? archiveFor(world, record.parentA) : null);
  const parentB = (parentCandidateB && parentCandidateB.alive ? parentCandidateB : null) || (record.parentB != null ? archiveFor(world, record.parentB) : null);
  const children = world.organisms.filter((org) => org.alive && (org.parentA === id || org.parentB === id));
  const descendants = findLivingDescendants(world, id);
  return { record, living: Boolean(living), parentA, parentB, children, descendants };
}

export function speciesLineage(world) {
  const map = new Map();
  for (const species of world.species) {
    map.set(species.id, {
      id: species.id,
      name: species.name,
      parentId: species.parentId,
      bornAt: species.bornAt,
      extinctAt: species.extinctAt,
      liveCount: species.liveCount,
      peakCount: species.peakCount,
      color: species.primary,
      generation: species.generation,
      diet: species.diet,
    });
  }
  return map;
}

// ---------------------------------------------------------------------------
// Editor
// ---------------------------------------------------------------------------

export function paintWorld(world, tool, x, y, radius, options = {}) {
  if (!tool) return 0;
  if (tool === 'remove') {
    return removeOrganismsInRadius(world, x, y, radius);
  }
  const changed = paintBrush(world, tool, x, y, radius);
  if (changed > 0) {
    markTerrainDirtyRect(world, x - radius, y - radius, x + radius, y + radius);
    if (options.resample) recordSample(world);
  }
  return changed;
}

export function removeOrganismsInRadius(world, x, y, radius) {
  let removed = 0;
  const r2 = radius * radius;
  for (const org of world.organisms) {
    if (!org.alive) continue;
    const dx = org.x - x;
    const dy = org.y - y;
    if (dx * dx + dy * dy <= r2) {
      killOrganism(world, org, 'removed');
      removed += 1;
    }
  }
  if (removed) {
    compactOrganisms(world);
    recordSample(world);
  }
  return removed;
}

export function moveOrganismToLand(world, org) {
  if (!org) return false;
  const land = nearestLand(world, org.x, org.y, 24);
  if (!land) return false;
  org.x = land.x;
  org.y = land.y;
  org.prevX = org.x;
  org.prevY = org.y;
  return true;
}

/** Rebuilds the in-memory indexes after loading a saved world. */
export function hydrateWorld(world) {
  world.byId = new Map();
  for (const species of world.species) {
    species.liveCount = 0;
    species.peakCount = Math.max(0, species.peakCount || 0);
    species.births = Math.max(0, species.births || 0);
    species.deaths = Math.max(0, species.deaths || 0);
    species.typeGenome = sanitizeGenome(species.typeGenome);
  }
  world.speciesById = undefined;
  let maxGeneration = 0;
  for (const org of world.organisms) {
    org.alive = org.alive !== false;
    refreshOrganism(org);
    if (!org.tag) org.tag = specimenTag(org.id);
    if (org.introduced == null) org.introduced = false;
    if (!Number.isFinite(org.age)) org.age = 0;
    if (!Number.isFinite(org.energy)) org.energy = org.maxEnergy * 0.5;
    if (!Number.isFinite(org.health)) org.health = org.maxHealth * 0.8;
    org.genome = sanitizeGenome(org.genome);
    org.mutations = Array.isArray(org.mutations) ? org.mutations : [];
    org.offspring = Math.max(0, Math.floor(org.offspring || 0));
    org.generation = Math.max(0, Math.floor(org.generation || 0));
    if (org.generation > maxGeneration) maxGeneration = org.generation;
    if (org.alive) {
      world.byId.set(org.id, org);
      const species = world.species.find((entry) => entry.id === org.speciesId);
      if (species) {
        species.liveCount += 1;
        if (species.liveCount > species.peakCount) species.peakCount = species.liveCount;
      }
    }
  }
  world.maxGeneration = Math.max(world.maxGeneration || 0, maxGeneration);
  world.nextOrganismId = Math.max(world.nextOrganismId || 1, ...world.organisms.map((org) => org.id + 1), 1);
  world.nextSpeciesId = Math.max(
    world.nextSpeciesId || 1,
    ...world.species.map((species) => Number(String(species.id).replace(/[^0-9]/g, '')) + 1 || 1),
    1,
  );
  ensureGrid(world);
  rebuildGrid(world);
  recomputeEventModifiers(world);
  world.newbornBuffer = [];
  world.byId = new Map(world.organisms.filter((org) => org.alive).map((org) => [org.id, org]));
  return world;
}

export function populationBySpecies(world) {
  return world.species
    .filter((species) => species.liveCount > 0)
    .map((species) => ({ id: species.id, name: species.name, color: species.primary, count: species.liveCount }))
    .sort((a, b) => b.count - a.count);
}

export function currentGenomeAverages(world) {
  let count = 0;
  const totals = {};
  for (const gene of Object.keys(sanitizeGenome({}))) totals[gene] = 0;
  for (const org of world.organisms) {
    if (!org.alive) continue;
    count += 1;
    for (const gene of Object.keys(totals)) totals[gene] += org.genome[gene];
  }
  if (!count) return null;
  for (const gene of Object.keys(totals)) totals[gene] /= count;
  return { count, genome: totals };
}

export { BASE_WATER_LEVEL, isDeepWater, isMountain, isWater, passable, terrainCapacity, terrainSpeed, tileTemperature };
