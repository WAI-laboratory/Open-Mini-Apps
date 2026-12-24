/**
 * Pocket Evolution — world snapshots.
 *
 * Terrain layers are packed to base64 (bytes for integer layers, little-endian
 * float32 for biomass) instead of JSON number arrays, which keeps a typical
 * world small enough for IndexedDB and a shareable JSON file. The RNG state,
 * plant cursor, event schedule, history and archive travel with the world, so
 * a reload continues the same timeline rather than starting a similar one.
 */

import { clamp, clampGene, dietClass, sanitizeGenome, GENE_BY_KEY } from './genome.js';
import { seedFromText } from './rng.js';
import { SHAPE_IDS, isHex } from './species.js';
import {
  createWorld,
  hydrateWorld,
  normalizeSeed,
  recordSample,
} from './world.js';
import { averageBiomass, maxTerrainCells } from './terrain.js';
import { recomputeEventModifiers } from './events.js';

export const SAVE_FORMAT = 'pocket-evolution-world';
export const SAVE_VERSION = 1;
export const MAX_IMPORT_BYTES = 6_000_000;
export const MAX_IMPORT_ORGANISMS = 1400;
export const MAX_IMPORT_SPECIES = 120;

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

export function bytesToBase64(bytes) {
  const length = bytes.length;
  let out = '';
  for (let i = 0; i < length; i += 3) {
    const a = bytes[i];
    const b = i + 1 < length ? bytes[i + 1] : 0;
    const c = i + 2 < length ? bytes[i + 2] : 0;
    out += B64[a >> 2];
    out += B64[((a & 3) << 4) | (b >> 4)];
    out += i + 1 < length ? B64[((b & 15) << 2) | (c >> 6)] : '=';
    out += i + 2 < length ? B64[c & 63] : '=';
  }
  return out;
}

export function base64ToBytes(text) {
  if (typeof text !== 'string') return null;
  const clean = text.replace(/\s+/g, '');
  if (clean.length % 4 !== 0 || !/^[A-Za-z0-9+/]*={0,2}$/.test(clean)) return null;
  let padding = 0;
  if (clean.endsWith('==')) padding = 2;
  else if (clean.endsWith('=')) padding = 1;
  const bytes = new Uint8Array((clean.length / 4) * 3 - padding);
  let write = 0;
  for (let i = 0; i < clean.length; i += 4) {
    const a = B64.indexOf(clean[i]);
    const b = B64.indexOf(clean[i + 1]);
    const c = clean[i + 2] === '=' ? 0 : B64.indexOf(clean[i + 2]);
    const d = clean[i + 3] === '=' ? 0 : B64.indexOf(clean[i + 3]);
    if (a < 0 || b < 0 || c < 0 || d < 0) return null;
    const value = (a << 18) | (b << 12) | (c << 6) | d;
    if (write < bytes.length) bytes[write++] = (value >> 16) & 255;
    if (write < bytes.length) bytes[write++] = (value >> 8) & 255;
    if (write < bytes.length) bytes[write++] = value & 255;
  }
  return bytes;
}

function floatArrayToBase64(values) {
  const bytes = new Uint8Array(values.length * 4);
  const view = new DataView(bytes.buffer);
  for (let i = 0; i < values.length; i += 1) view.setFloat32(i * 4, values[i], true);
  return bytesToBase64(bytes);
}

function base64ToFloats(text, length) {
  const bytes = base64ToBytes(text);
  if (!bytes || bytes.length !== length * 4) return null;
  const values = new Float32Array(length);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  for (let i = 0; i < length; i += 1) values[i] = view.getFloat32(i * 4, true);
  return values;
}

function safeNumber(value, fallback = 0) {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}

function safeInt(value, fallback = 0, min = -2147483648, max = 2147483647) {
  const number = Math.round(safeNumber(value, fallback));
  return Math.max(min, Math.min(max, number));
}

function copyHistory(world) {
  const samples = (world.history?.samples || []).slice(-900).map((sample) => ({ ...sample }));
  const events = (world.history?.events || []).slice(-220).map((event) => ({ ...event }));
  return { samples, events };
}

export function serializeWorld(world, options = {}) {
  const terrain = {
    elevation: bytesToBase64(new Uint8Array(world.elevation.buffer, world.elevation.byteOffset, world.elevation.byteLength)),
    moisture: bytesToBase64(new Uint8Array(world.moisture.buffer, world.moisture.byteOffset, world.moisture.byteLength)),
    fertility: bytesToBase64(new Uint8Array(world.fertility.buffer, world.fertility.byteOffset, world.fertility.byteLength)),
    heat: bytesToBase64(new Uint8Array(world.heat.buffer, world.heat.byteOffset, world.heat.byteLength)),
    biomass: floatArrayToBase64(world.biomass),
  };
  return {
    format: SAVE_FORMAT,
    version: SAVE_VERSION,
    savedAt: options.savedAt == null ? 0 : Number(options.savedAt) || 0,
    name: String(world.name || 'Petri World').slice(0, 48),
    seed: world.seed >>> 0,
    width: world.width,
    height: world.height,
    topology: world.topology,
    tick: world.tick,
    time: world.time,
    climateBase: world.climateBase,
    climate: world.climate,
    baseWaterLevel: world.baseWaterLevel,
    waterLevel: world.waterLevel,
    sunlight: world.sunlight,
    rngState: world.rng.getState(),
    populationLimit: world.populationLimit,
    plantCursor: world.plantCursor,
    coolingRate: world.coolingRate,
    challenge: world.challenge ? JSON.parse(JSON.stringify(world.challenge)) : null,
    modifiers: null,
    events: (world.events || []).map((event) => ({ ...event, center: event.center ? { ...event.center } : null })),
    schedule: (world.schedule || []).map((entry) => ({ ...entry })),
    counters: { ...world.counters },
    history: copyHistory(world),
    archive: (world.archive || []).slice(-120).map((entry) => ({ ...entry, genome: { ...entry.genome }, mutations: (entry.mutations || []).slice(0, 8) })),
    species: world.species.map((species) => ({
      id: species.id,
      name: species.name,
      parentId: species.parentId,
      bornAt: species.bornAt,
      extinctAt: species.extinctAt,
      generation: species.generation,
      shape: species.shape,
      primary: species.primary,
      secondary: species.secondary,
      reproduction: species.reproduction,
      mutationRate: species.mutationRate,
      typeGenome: { ...species.typeGenome },
      diet: species.diet,
      liveCount: species.liveCount,
      peakCount: species.peakCount,
      births: species.births,
      deaths: species.deaths,
      origin: species.origin,
      presetId: species.presetId,
    })),
    organisms: world.organisms.filter((org) => org.alive).map((org) => ({
      id: org.id,
      tag: org.tag,
      speciesId: org.speciesId,
      x: org.x,
      y: org.y,
      prevX: org.prevX,
      prevY: org.prevY,
      heading: org.heading,
      age: org.age,
      generation: org.generation,
      parentA: org.parentA,
      parentB: org.parentB,
      birthAt: org.birthAt,
      genome: { ...org.genome },
      mutations: (org.mutations || []).slice(0, 8),
      energy: org.energy,
      health: org.health,
      state: org.state,
      targetX: org.targetX,
      targetY: org.targetY,
      targetId: org.targetId,
      wanderAngle: org.wanderAngle,
      reproduceAt: org.reproduceAt,
      eatAt: org.eatAt,
      attackAt: org.attackAt,
      thinkAt: org.thinkAt,
      offspring: org.offspring,
      introduced: Boolean(org.introduced),
      kills: org.kills,
      meals: org.meals,
      sick: Boolean(org.sick),
      sickUntil: org.sickUntil,
      immuneUntil: org.immuneUntil,
      hitFlash: org.hitFlash,
      next: undefined,
    })),
    terrain,
    nextSpeciesId: world.nextSpeciesId,
    nextOrganismId: world.nextOrganismId,
    maxGeneration: world.maxGeneration,
  };
}

function sanitizeSpecies(raw, index) {
  if (!raw || typeof raw !== 'object') return null;
  const genome = sanitizeGenome(raw.typeGenome);
  const id = String(raw.id || `s${index + 1}`).slice(0, 24);
  return {
    id,
    name: String(raw.name || 'Unnamed').slice(0, 48),
    parentId: raw.parentId == null ? null : String(raw.parentId).slice(0, 24),
    bornAt: Math.max(0, safeNumber(raw.bornAt, 0)),
    extinctAt: raw.extinctAt == null ? null : Math.max(0, safeNumber(raw.extinctAt, 0)),
    generation: Math.max(0, safeInt(raw.generation, 0, 0, 10000)),
    shape: SHAPE_IDS.includes(raw.shape) ? raw.shape : 'speck',
    primary: isHex(raw.primary) ? raw.primary : '#8df7c0',
    secondary: isHex(raw.secondary) ? raw.secondary : '#38d9ff',
    reproduction: raw.reproduction === 'sexual' ? 'sexual' : 'asexual',
    mutationRate: clamp(safeNumber(raw.mutationRate, 0.03), 0.002, 0.25),
    typeGenome: genome,
    diet: dietClass(genome),
    liveCount: Math.max(0, safeInt(raw.liveCount, 0, 0, 5000)),
    peakCount: Math.max(0, safeInt(raw.peakCount, 0, 0, 5000)),
    births: Math.max(0, safeInt(raw.births, 0, 0, 1000000)),
    deaths: Math.max(0, safeInt(raw.deaths, 0, 0, 1000000)),
    origin: typeof raw.origin === 'string' ? raw.origin.slice(0, 24) : 'imported',
    presetId: typeof raw.presetId === 'string' ? raw.presetId.slice(0, 32) : null,
  };
}

function sanitizeOrganism(raw, index, speciesIds, width, height) {
  if (!raw || typeof raw !== 'object') return null;
  const speciesId = String(raw.speciesId || '');
  if (!speciesIds.has(speciesId)) return null;
  const id = safeInt(raw.id, index + 1, 1, 1_000_000_000);
  const genome = sanitizeGenome(raw.genome);
  const mutations = Array.isArray(raw.mutations)
    ? raw.mutations
        .filter((mutation) => mutation && GENE_BY_KEY[mutation.gene] && Number.isFinite(Number(mutation.delta)))
        .slice(0, 8)
        .map((mutation) => ({ gene: mutation.gene, delta: clamp(Number(mutation.delta), -2, 2) }))
    : [];
  const x = clamp(safeNumber(raw.x, width / 2), 0.5, width - 1.5);
  const y = clamp(safeNumber(raw.y, height / 2), 0.5, height - 1.5);
  const state = ['wander', 'rest', 'graze', 'hunt', 'flee', 'court', 'escape'].includes(raw.state) ? raw.state : 'wander';
  return {
    id,
    tag: typeof raw.tag === 'string' ? raw.tag.slice(0, 16) : undefined,
    speciesId,
    alive: true,
    x,
    y,
    prevX: clamp(safeNumber(raw.prevX, x), 0.5, width - 1.5),
    prevY: clamp(safeNumber(raw.prevY, y), 0.5, height - 1.5),
    heading: safeNumber(raw.heading, 0),
    age: Math.max(0, safeNumber(raw.age, 0)),
    generation: Math.max(0, safeInt(raw.generation, 0, 0, 100000)),
    parentA: raw.parentA == null ? null : safeInt(raw.parentA, 0, 1, 1_000_000_000),
    parentB: raw.parentB == null ? null : safeInt(raw.parentB, 0, 1, 1_000_000_000),
    birthAt: Math.max(0, safeNumber(raw.birthAt, 0)),
    genome,
    mutations,
    energy: Math.max(0, safeNumber(raw.energy, 1)),
    health: Math.max(0.001, safeNumber(raw.health, 1)),
    state,
    targetX: clamp(safeNumber(raw.targetX, x), 0, width - 1),
    targetY: clamp(safeNumber(raw.targetY, y), 0, height - 1),
    targetId: safeInt(raw.targetId, -1, -1, 1_000_000_000),
    wanderAngle: safeNumber(raw.wanderAngle, 0),
    reproduceAt: Math.max(0, safeNumber(raw.reproduceAt, 0)),
    eatAt: Math.max(0, safeNumber(raw.eatAt, 0)),
    attackAt: Math.max(0, safeNumber(raw.attackAt, 0)),
    thinkAt: Math.max(0, safeNumber(raw.thinkAt, 0)),
    offspring: Math.max(0, safeInt(raw.offspring, 0, 0, 100000)),
    introduced: Boolean(raw.introduced),
    kills: Math.max(0, safeInt(raw.kills, 0, 0, 100000)),
    meals: Math.max(0, safeInt(raw.meals, 0, 0, 1_000_000)),
    sick: Boolean(raw.sick),
    sickUntil: Math.max(0, safeNumber(raw.sickUntil, 0)),
    immuneUntil: Math.max(0, safeNumber(raw.immuneUntil, 0)),
    hitFlash: Math.max(0, safeNumber(raw.hitFlash, 0)),
  };
}

/**
 * Validates the envelope and returns a normalized save object. Errors are
 * strings suitable for the import sheet; they never throw on hostile input.
 */
export function validateWorldData(data) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return { ok: false, error: 'Not a Pocket Evolution world.' };
  if (data.format !== SAVE_FORMAT) return { ok: false, error: 'That file is not a Pocket Evolution world.' };
  if (data.version !== SAVE_VERSION) return { ok: false, error: `This world uses save format ${data.version || '?'}; this app reads version ${SAVE_VERSION}.` };
  const width = safeInt(data.width, 0, 36, 220);
  const height = safeInt(data.height, 0, 48, 340);
  if (!width || !height || width * height > maxTerrainCells()) return { ok: false, error: 'The world dimensions are invalid or too large.' };
  if (!data.terrain || typeof data.terrain !== 'object') return { ok: false, error: 'The world has no terrain.' };
  const expected = width * height;
  const elevation = base64ToBytes(data.terrain.elevation);
  const moisture = base64ToBytes(data.terrain.moisture);
  const fertility = base64ToBytes(data.terrain.fertility);
  const heat = base64ToBytes(data.terrain.heat);
  const biomass = base64ToFloats(data.terrain.biomass, expected);
  if (!elevation || !moisture || !fertility || !heat || !biomass) return { ok: false, error: 'The terrain data is incomplete.' };
  if ([elevation, moisture, fertility, heat].some((layer) => layer.length !== expected)) {
    return { ok: false, error: 'The terrain layers do not match the world size.' };
  }
  if (!Array.isArray(data.species) || data.species.length > MAX_IMPORT_SPECIES) return { ok: false, error: 'The species list is missing or too large.' };
  if (!Array.isArray(data.organisms) || data.organisms.length > MAX_IMPORT_ORGANISMS) return { ok: false, error: 'The organism list is missing or too large.' };
  return { ok: true, width, height, elevation, moisture, fertility, heat, biomass };
}

export function deserializeWorld(data) {
  const checked = validateWorldData(data);
  if (!checked.ok) throw new Error(checked.error);
  const seed = normalizeSeed(data.seed == null ? 1 : data.seed);
  const world = createWorld({
    width: checked.width,
    height: checked.height,
    seed,
    topology: data.topology,
    name: String(data.name || 'Imported World').slice(0, 48),
    populationLimit: safeInt(data.populationLimit, 320, 20, 1200),
    climate: safeNumber(data.climateBase, 18),
    coolingRate: Math.max(0, safeNumber(data.coolingRate, 0)),
    challenge: data.challenge && typeof data.challenge === 'object' ? JSON.parse(JSON.stringify(data.challenge)) : null,
  });
  world.elevation = checked.elevation;
  world.moisture = checked.moisture;
  world.fertility = checked.fertility;
  world.heat = new Int8Array(checked.heat.buffer, checked.heat.byteOffset, checked.heat.byteLength);
  world.biomass = checked.biomass;
  world.tick = Math.max(0, safeInt(data.tick, 0, 0, 1_000_000_000));
  world.time = Math.max(0, safeNumber(data.time, 0));
  world.climateBase = safeNumber(data.climateBase, 18);
  world.climate = safeNumber(data.climate, world.climateBase);
  world.baseWaterLevel = safeNumber(data.baseWaterLevel, world.baseWaterLevel);
  world.waterLevel = clamp(safeNumber(data.waterLevel, world.baseWaterLevel), 0.18, 0.44);
  world.water = world.waterLevel;
  world.sunlight = clamp(safeNumber(data.sunlight, 0.9), 0, 1);
  world.plantCursor = Math.max(0, safeInt(data.plantCursor, 0, 0, checked.width * checked.height));
  world.maxGeneration = Math.max(0, safeInt(data.maxGeneration, 0, 0, 100000));
  world.rng.setState(safeInt(data.rngState, 1, 0, 0xffffffff));
  world.events = Array.isArray(data.events)
    ? data.events
        .filter((event) => event && typeof event.type === 'string')
        .slice(-12)
        .map((event) => ({
          type: String(event.type).slice(0, 24),
          startAt: Math.max(0, safeNumber(event.startAt, 0)),
          endsAt: Math.max(0, safeNumber(event.endsAt, 0)),
          center: event.center && Number.isFinite(Number(event.center.x)) ? { x: safeNumber(event.center.x, world.width / 2), y: safeNumber(event.center.y, world.height / 2) } : null,
          radius: Math.max(0, safeNumber(event.radius, 0)),
          intensity: clamp(safeNumber(event.intensity, 1), 0.3, 2),
        }))
    : [];
  world.schedule = Array.isArray(data.schedule)
    ? data.schedule
        .filter((entry) => entry && typeof entry.type === 'string' && Number.isFinite(Number(entry.at)))
        .slice(0, 60)
        .map((entry) => ({ at: Math.max(0, safeNumber(entry.at, 0)), type: String(entry.type).slice(0, 24), intensity: clamp(safeNumber(entry.intensity, 1), 0.3, 2) }))
    : [];
  world.counters = {
    births: Math.max(0, safeInt(data.counters?.births, 0, 0, 1_000_000_000)),
    deaths: Math.max(0, safeInt(data.counters?.deaths, 0, 0, 1_000_000_000)),
    speciations: Math.max(0, safeInt(data.counters?.speciations, 0, 0, 1_000_000)),
    extinctions: Math.max(0, safeInt(data.counters?.extinctions, 0, 0, 1_000_000)),
    attacks: Math.max(0, safeInt(data.counters?.attacks, 0, 0, 1_000_000_000)),
    meals: Math.max(0, safeInt(data.counters?.meals, 0, 0, 1_000_000_000)),
    lastBirths: Math.max(0, safeInt(data.counters?.lastBirths, 0, 0, 1_000_000_000)),
    lastDeaths: Math.max(0, safeInt(data.counters?.lastDeaths, 0, 0, 1_000_000_000)),
  };
  world.history = {
    samples: Array.isArray(data.history?.samples) ? data.history.samples.slice(-900).filter((sample) => sample && Number.isFinite(Number(sample.time))) : [],
    events: Array.isArray(data.history?.events) ? data.history.events.slice(-220).filter((event) => event && typeof event.type === 'string') : [],
  };
  world.species = data.species
    .map((species, index) => sanitizeSpecies(species, index))
    .filter(Boolean);
  const speciesIds = new Set(world.species.map((species) => species.id));
  const seen = new Set();
  world.organisms = data.organisms
    .map((org, index) => sanitizeOrganism(org, index, speciesIds, world.width, world.height))
    .filter((org) => {
      if (!org || seen.has(org.id)) return false;
      seen.add(org.id);
      return true;
    });
  world.nextSpeciesId = Math.max(
    safeInt(data.nextSpeciesId, 1, 1, 1_000_000),
    ...world.species.map((species) => (Number(String(species.id).replace(/[^0-9]/g, '')) || 0) + 1),
  );
  world.nextOrganismId = Math.max(
    safeInt(data.nextOrganismId, 1, 1, 1_000_000_000),
    ...world.organisms.map((org) => org.id + 1),
  );
  world.archive = Array.isArray(data.archive)
    ? data.archive
        .filter((entry) => entry && Number.isFinite(Number(entry.id)))
        .slice(-120)
        .map((entry) => ({ ...entry, genome: sanitizeGenome(entry.genome), mutations: Array.isArray(entry.mutations) ? entry.mutations.slice(0, 8) : [] }))
    : [];
  recomputeEventModifiers(world);
  hydrateWorld(world);
  world.terrainDirty = true;
  world.terrainDirtyRect = null;
  world.food = averageBiomass(world).ratio;
  world.lastSample = world.history.samples[world.history.samples.length - 1] || recordSample(world);
  return world;
}

export function worldToJson(world, options = {}) {
  return JSON.stringify(serializeWorld(world, options));
}

export function parseWorldJson(text) {
  if (typeof text !== 'string' || text.length > MAX_IMPORT_BYTES) {
    return { ok: false, error: 'That world file is too large.' };
  }
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    return { ok: false, error: 'That is not valid JSON.' };
  }
  try {
    const world = deserializeWorld(data);
    return { ok: true, world };
  } catch (error) {
    return { ok: false, error: error && error.message ? error.message : 'That world could not be read.' };
  }
}

/** A copy that can be stored in IndexedDB without keeping typed arrays alive. */
export function snapshotForStorage(world, savedAt = 0) {
  return serializeWorld(world, { savedAt });
}

export function worldFromSnapshot(snapshot) {
  return deserializeWorld(snapshot);
}

export { seedFromText };
