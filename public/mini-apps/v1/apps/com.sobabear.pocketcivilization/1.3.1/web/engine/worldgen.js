/**
 * Seeded procedural world generation: elevation, climate, biomes, rivers,
 * coastlines, vegetation and the first living things.
 */

import { Rng, hashSeed, fbm, ridged, valueNoise } from './rng.js';
import {
  TERRAIN, WORLD_TYPES, OCEAN_LEVEL, DAYS_PER_YEAR,
  createTerrainArrays, isLandCode, isWaterCode, coastDistance,
} from './terrain.js';
import { createHuman, createAnimal, ANIMAL_INFO, rebuildMaps } from './entities.js';
import { settlementName } from './names.js';

const LAND_FRACTION = {
  continents: 0.46,
  islands: 0.25,
  archipelago: 0.3,
  pangaea: 0.53,
  desert: 0.45,
  frozen: 0.43,
  random: 0.46,
  empty: 1,
};

const TYPE_LABELS = {
  continents: 'Continents',
  islands: 'Islands',
  archipelago: 'Archipelago',
  pangaea: 'Pangaea',
  desert: 'Sunscorched',
  frozen: 'Frozen',
  random: 'Random',
  empty: 'Empty',
};

export function worldTypeLabel(type) {
  return TYPE_LABELS[type] || 'Continents';
}

/** The concrete terrain recipe used by a world (random resolves to one of these). */
function resolveType(rng, type) {
  const allowed = WORLD_TYPES.filter((entry) => entry !== 'random' && entry !== 'empty');
  return type === 'random' ? rng.pick(allowed) : type;
}

function centerFieldFor(type, rng, size) {
  const centers = [];
  const add = (x, y, radius, strength = 1) => centers.push({ x, y, radius, strength });
  if (type === 'pangaea') {
    add(rng.range(0.44, 0.56), rng.range(0.44, 0.56), rng.range(0.46, 0.55), 1.16);
  } else if (type === 'islands') {
    const count = rng.int(3, 5);
    for (let i = 0; i < count; i += 1) {
      add(rng.range(0.24, 0.76), rng.range(0.2, 0.8), rng.range(0.15, 0.26), rng.range(0.85, 1.12));
    }
  } else if (type === 'archipelago') {
    const count = rng.int(8, 13);
    for (let i = 0; i < count; i += 1) {
      add(rng.range(0.15, 0.85), rng.range(0.12, 0.88), rng.range(0.07, 0.16), rng.range(0.7, 1.05));
    }
  } else if (type === 'desert' || type === 'frozen') {
    const count = rng.int(2, 3);
    for (let i = 0; i < count; i += 1) {
      add(rng.range(0.28, 0.72), rng.range(0.26, 0.74), rng.range(0.32, 0.46), rng.range(0.9, 1.1));
    }
  } else {
    const count = rng.int(2, 3);
    for (let i = 0; i < count; i += 1) {
      add(rng.range(0.22, 0.78), rng.range(0.22, 0.78), rng.range(0.3, 0.43), rng.range(0.88, 1.12));
    }
  }
  return centers;
}

function centerStrength(centers, nx, ny) {
  let best = 0;
  for (const center of centers) {
    const dx = nx - center.x;
    const dy = ny - center.y;
    const distance = Math.sqrt(dx * dx + dy * dy);
    const value = Math.max(0, 1 - distance / center.radius);
    if (value > 0) best = Math.max(best, value ** 1.35 * center.strength);
  }
  return best;
}

function clampByte(value) {
  return value < 0 ? 0 : value > 255 ? 255 : Math.round(value);
}

function percentile(values, fraction) {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * fraction))];
}

/** Breadth-first distance from every ocean tile; used for beaches and site scoring. */
function computeWaterDistance(terrain, size) {
  const distance = new Uint8Array(size * size).fill(255);
  const queue = new Int32Array(size * size);
  let head = 0;
  let tail = 0;
  for (let i = 0; i < terrain.length; i += 1) {
    if (terrain[i] === TERRAIN.DEEP_OCEAN || terrain[i] === TERRAIN.SHALLOW) {
      distance[i] = 0;
      queue[tail++] = i;
    }
  }
  while (head < tail) {
    const index = queue[head++];
    const x = index % size;
    const y = Math.floor(index / size);
    const next = distance[index] + 1;
    if (next >= 255) continue;
    for (let dy = -1; dy <= 1; dy += 1) {
      for (let dx = -1; dx <= 1; dx += 1) {
        if (!dx && !dy) continue;
        const nx = x + dx;
        const ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= size || ny >= size) continue;
        const neighbor = ny * size + nx;
        if (next < distance[neighbor]) {
          distance[neighbor] = next;
          queue[tail++] = neighbor;
        }
      }
    }
  }
  return distance;
}

export function refreshWaterDistance(world) {
  world.waterDist = computeWaterDistance(world.terrain, world.size);
}

function generateElevation(world, type, rng) {
  const size = world.size;
  const centers = centerFieldFor(type, rng, size);
  const noiseSeed = world.seed ^ 0x9e3779b9;
  const raw = new Float32Array(size * size);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const nx = (x + 0.5) / size;
      const ny = (y + 0.5) / size;
      const edge = Math.min(nx, 1 - nx, ny, 1 - ny);
      const rim = Math.min(1, edge / 0.09);
      const field = centerStrength(centers, nx, ny);
      const base = fbm(noiseSeed, nx * 2.6, ny * 2.6, 5, 2.05, 0.52);
      const detail = ridged(noiseSeed ^ 0x51ed270b, nx * 4.6, ny * 4.6, 3);
      const value = field * 0.72 + base * 0.52 + detail * 0.13 - 0.18;
      raw[y * size + x] = Math.max(0, value) * (0.72 + 0.28 * rim);
    }
  }
  if (type === 'empty') {
    for (let i = 0; i < raw.length; i += 1) {
      raw[i] = 0.62 + valueNoise(world.seed ^ 0x7a11, i % size, Math.floor(i / size)) * 0.12;
    }
  }
  const threshold = percentile(raw, 1 - LAND_FRACTION[type]);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i += 1) {
    const value = raw[i];
    if (value <= threshold) {
      out[i] = clampByte((value / Math.max(threshold, 0.0001)) * (OCEAN_LEVEL - 1));
    } else {
      out[i] = clampByte(OCEAN_LEVEL + ((value - threshold) / Math.max(1 - threshold, 0.0001)) * (255 - OCEAN_LEVEL));
    }
  }
  return { elevation: out, centers };
}

function generateClimate(world, type, rng) {
  const size = world.size;
  const temperature = new Uint8Array(size * size);
  const moisture = new Uint8Array(size * size);
  const tempSeed = world.seed ^ 0x2545f491;
  const wetSeed = world.seed ^ 0x6a09e667;
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const index = y * size + x;
      const nx = (x + 0.5) / size;
      const ny = (y + 0.5) / size;
      const latitude = Math.abs(ny - 0.5) * 2;
      const height = Math.max(0, (world.elevation[index] - OCEAN_LEVEL) / 155);
      let temp = 236 - latitude * 118 + (fbm(tempSeed, nx * 2.2, ny * 2.2, 4) - 0.5) * 58 - height * 54;
      if (type === 'desert') temp += 24;
      if (type === 'frozen') temp -= 108;
      if (type === 'islands' || type === 'archipelago') temp += 12;
      let wet = fbm(wetSeed, nx * 2.35, ny * 2.35, 5) * 232 + (fbm(wetSeed ^ 11, nx * 5.1, ny * 5.1, 3) - 0.5) * 26;
      if (type === 'desert') wet -= 72;
      if (type === 'frozen') wet -= 8;
      if (type === 'archipelago') wet += 16;
      temperature[index] = clampByte(temp);
      moisture[index] = clampByte(wet);
    }
  }
  return { temperature, moisture };
}

function classifyTerrain(world, type) {
  const size = world.size;
  const count = size * size;
  const landElevations = [];
  for (let i = 0; i < count; i += 1) {
    if (world.elevation[i] >= OCEAN_LEVEL) landElevations.push(world.elevation[i]);
  }
  const mountainCut = Math.max(158, percentile(landElevations, 0.91));
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const index = y * size + x;
      const elevation = world.elevation[index];
      const temperature = world.temperature[index];
      const moisture = world.moisture[index];
      let code;
      if (elevation < 55) code = TERRAIN.DEEP_OCEAN;
      else if (elevation < OCEAN_LEVEL) code = TERRAIN.SHALLOW;
      else if (elevation >= mountainCut) code = TERRAIN.MOUNTAIN;
      else if (temperature < 60) code = TERRAIN.SNOW;
      else if (moisture < 78 && temperature > 122) code = TERRAIN.DESERT;
      else if (temperature > 158 && moisture > 162) code = TERRAIN.JUNGLE;
      else if (moisture > 180 && elevation < 124) code = TERRAIN.SWAMP;
      else if (moisture > 128) code = TERRAIN.FOREST;
      else code = TERRAIN.GRASS;
      world.terrain[index] = code;
    }
  }
  // Beaches follow the coastline.
  const waterDistance = computeWaterDistance(world.terrain, size);
  for (let i = 0; i < count; i += 1) {
    if (world.terrain[i] === TERRAIN.GRASS || world.terrain[i] === TERRAIN.FOREST) {
      if (world.elevation[i] < 132 && waterDistance[i] <= 2 && world.temperature[i] > 44) {
        world.terrain[i] = TERRAIN.BEACH;
      }
    }
  }
  // Guarantee volcanic landmarks on living worlds.
  if (type !== 'empty') {
    const peaks = [];
    for (let i = 0; i < count; i += 1) {
      if (world.terrain[i] === TERRAIN.MOUNTAIN) peaks.push(i);
    }
    peaks.sort((a, b) => world.elevation[b] - world.elevation[a]);
    const chosen = [];
    for (const index of peaks) {
      const x = index % size;
      const y = Math.floor(index / size);
      if (chosen.every((other) => {
        const ox = other % size;
        const oy = Math.floor(other / size);
        return (ox - x) ** 2 + (oy - y) ** 2 > (size * 0.18) ** 2;
      })) {
        chosen.push(index);
        if (chosen.length >= 2 + (type === 'islands' ? 1 : 0)) break;
      }
    }
    for (const index of chosen) {
      world.terrain[index] = TERRAIN.VOLCANIC;
      world.elevation[index] = Math.min(255, world.elevation[index] + 8);
    }
  }
}

function carveRivers(world, type, rng) {
  if (type === 'empty') return;
  const size = world.size;
  const count = size >= 192 ? 4 : 3;
  const candidates = [];
  for (let i = 0; i < world.terrain.length; i += 1) {
    if (isLandCode(world.terrain[i]) && world.elevation[i] > 155) candidates.push(i);
  }
  candidates.sort((a, b) => world.elevation[b] - world.elevation[a]);
  const top = candidates.slice(0, Math.max(12, Math.floor(candidates.length * 0.12)));
  const used = new Set();
  for (let river = 0; river < count; river += 1) {
    if (!top.length) break;
    let index = rng.pick(top);
    let guard = 0;
    while ((used.has(index) || world.terrain[index] === TERRAIN.VOLCANIC) && guard++ < 40) index = rng.pick(top);
    let x = index % size;
    let y = Math.floor(index / size);
    const visited = new Set();
    let steps = 0;
    const maxSteps = Math.floor(size * 0.8);
    while (steps < maxSteps) {
      const current = y * size + x;
      if (visited.has(current)) break;
      visited.add(current);
      used.add(current);
      if (world.terrain[current] === TERRAIN.DEEP_OCEAN || world.terrain[current] === TERRAIN.SHALLOW) break;
      if (isLandCode(world.terrain[current])) world.terrain[current] = TERRAIN.RIVER;
      let best = -1;
      let bestElevation = world.elevation[current];
      for (let dy = -1; dy <= 1; dy += 1) {
        for (let dx = -1; dx <= 1; dx += 1) {
          if (!dx && !dy) continue;
          const nx = x + dx;
          const ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= size || ny >= size) continue;
          const neighbor = ny * size + nx;
          if (visited.has(neighbor)) continue;
          const elevation = world.elevation[neighbor];
          if (elevation < bestElevation) {
            bestElevation = elevation;
            best = neighbor;
          }
        }
      }
      if (best < 0) break;
      // A little meander so rivers are not straight utility lines.
      if (steps > 3 && rng.chance(0.18)) {
        const side = best + (rng.chance(0.5) ? 1 : -1);
        if (side >= 0 && side < world.terrain.length && isLandCode(world.terrain[side])) best = side;
      }
      x = best % size;
      y = Math.floor(best / size);
      steps += 1;
    }
  }
  // Rivers moisten their banks.
  for (let i = 0; i < world.terrain.length; i += 1) {
    if (world.terrain[i] !== TERRAIN.RIVER) continue;
    const x = i % size;
    const y = Math.floor(i / size);
    for (let dy = -2; dy <= 2; dy += 1) {
      for (let dx = -2; dx <= 2; dx += 1) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= size || ny >= size) continue;
        const neighbor = ny * size + nx;
        if (!isLandCode(world.terrain[neighbor])) continue;
        world.moisture[neighbor] = clampByte(world.moisture[neighbor] + 12 - Math.max(Math.abs(dx), Math.abs(dy)) * 3);
      }
    }
  }
}

function paintVegetationAndSoil(world, rng) {
  const size = world.size;
  const seed = world.seed ^ 0x1b56c4e9;
  const baseFertility = {
    [TERRAIN.DEEP_OCEAN]: 0,
    [TERRAIN.SHALLOW]: 18,
    [TERRAIN.BEACH]: 16,
    [TERRAIN.GRASS]: 62,
    [TERRAIN.FOREST]: 58,
    [TERRAIN.JUNGLE]: 74,
    [TERRAIN.MOUNTAIN]: 5,
    [TERRAIN.DESERT]: 5,
    [TERRAIN.SNOW]: 2,
    [TERRAIN.SWAMP]: 40,
    [TERRAIN.RIVER]: 82,
    [TERRAIN.VOLCANIC]: 34,
  };
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const index = y * size + x;
      const code = world.terrain[index];
      const land = isLandCode(code);
      const patch = valueNoise(seed, x * 0.38, y * 0.38);
      const fine = valueNoise(seed ^ 17, x * 1.7, y * 1.7);
      let fertile = baseFertility[code] ?? 30;
      if (land) {
        fertile += (world.moisture[index] - 128) * 0.16 + (world.temperature[index] - 128) * 0.03 + (patch - 0.5) * 14;
        if (world.waterDist[index] <= 2) fertile += 8;
        const ox = x;
        const oy = y;
        let riverNear = false;
        for (let dy = -2; dy <= 2 && !riverNear; dy += 1) {
          for (let dx = -2; dx <= 2; dx += 1) {
            const nx = ox + dx;
            const ny = oy + dy;
            if (nx < 0 || ny < 0 || nx >= size || ny >= size) continue;
            if (world.terrain[ny * size + nx] === TERRAIN.RIVER) {
              riverNear = true;
              break;
            }
          }
        }
        if (riverNear) fertile += 16;
      }
      world.fertility[index] = clampByte(fertile);
      let vegetation = 0;
      if (code === TERRAIN.FOREST) vegetation = 66 + fine * 30;
      else if (code === TERRAIN.JUNGLE) vegetation = 90 + fine * 10;
      else if (code === TERRAIN.GRASS) vegetation = 22 + fine * 42;
      else if (code === TERRAIN.SWAMP) vegetation = 54 + fine * 34;
      else if (code === TERRAIN.BEACH) vegetation = fine * 7;
      else if (code === TERRAIN.DESERT) vegetation = fine * 3;
      else if (code === TERRAIN.MOUNTAIN) vegetation = fine * 9;
      else if (code === TERRAIN.SNOW) vegetation = 0;
      else if (code === TERRAIN.RIVER) vegetation = 18 + fine * 16;
      else if (code === TERRAIN.VOLCANIC) vegetation = 0;
      world.vegetation[index] = clampByte(vegetation);
      if (code === TERRAIN.MOUNTAIN || code === TERRAIN.VOLCANIC) {
        world.ore[index] = clampByte(88 + patch * 150 + fine * 20);
      } else if (code === TERRAIN.DESERT) {
        world.ore[index] = clampByte(patch * 75);
      } else {
        world.ore[index] = clampByte(patch * 46 + Math.max(0, world.elevation[index] - 130) * 0.9);
      }
    }
  }
  void rng;
}

function randomLandTile(world, rng, predicate = null, tries = 1600) {
  for (let i = 0; i < tries; i += 1) {
    const index = rng.int(0, world.terrain.length - 1);
    if (!isLandCode(world.terrain[index])) continue;
    if (predicate && !predicate(index)) continue;
    return index;
  }
  return -1;
}

function animalPredicate(world, kind) {
  if (kind === 'fish') {
    return (index) => world.terrain[index] === TERRAIN.SHALLOW && coastDistance(world, index % world.size, Math.floor(index / world.size), 3) < 3;
  }
  if (kind === 'deer' || kind === 'wolf' || kind === 'bear') {
    return (index) => [TERRAIN.FOREST, TERRAIN.JUNGLE, TERRAIN.GRASS].includes(world.terrain[index]);
  }
  return (index) => isLandCode(world.terrain[index]) && world.terrain[index] !== TERRAIN.SNOW && world.terrain[index] !== TERRAIN.DESERT;
}

export function spawnWildlife(world) {
  const rng = world.rng;
  let land = 0;
  let shallow = 0;
  for (let i = 0; i < world.terrain.length; i += 1) {
    if (isLandCode(world.terrain[i])) land += 1;
    if (world.terrain[i] === TERRAIN.SHALLOW) shallow += 1;
  }
  const plan = {
    deer: Math.floor(land / 140),
    rabbit: Math.floor(land / 130),
    sheep: Math.floor(land / 380),
    wolf: Math.floor(land / 1100),
    bear: Math.floor(land / 1800),
    fish: Math.floor(shallow / 190),
  };
  for (const [kind, amount] of Object.entries(plan)) {
    for (let i = 0; i < amount; i += 1) {
      const index = randomLandTile(world, rng, animalPredicate(world, kind), 900);
      if (index < 0) continue;
      const x = (index % world.size) + rng.range(0.2, 0.8);
      const y = Math.floor(index / world.size) + rng.range(0.2, 0.8);
      createAnimal(world, kind, x, y, { age: rng.range(0.8, ANIMAL_INFO[kind].lifespan * 0.7) });
    }
  }
}

/** Scores a tile for a founding band: food, freshwater, wood, shelter. */
export function siteScore(world, index, { requireUnclaimed = false } = {}) {
  if (index < 0 || !isLandCode(world.terrain[index])) return -100;
  const code = world.terrain[index];
  if (code === TERRAIN.MOUNTAIN || code === TERRAIN.SNOW || code === TERRAIN.VOLCANIC) return -100;
  if (requireUnclaimed && world.claim[index]) return -100;
  const fertility = world.fertility[index];
  let wood = 0;
  let water = 0;
  const x = index % world.size;
  const y = Math.floor(index / world.size);
  for (let dy = -4; dy <= 4; dy += 1) {
    for (let dx = -4; dx <= 4; dx += 1) {
      const nx = x + dx;
      const ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= world.size || ny >= world.size) continue;
      const other = ny * world.size + nx;
      const distance = Math.sqrt(dx * dx + dy * dy);
      if (distance > 4) continue;
      if (isWaterCode(world.terrain[other])) water += 1.4 - distance * 0.12;
      if (world.terrain[other] === TERRAIN.FOREST || world.terrain[other] === TERRAIN.JUNGLE) wood += 0.7;
    }
  }
  return fertility * 0.7 + world.vegetation[index] * 0.22 + water * 7 + wood * 2 + (code === TERRAIN.BEACH ? -6 : 0);
}

export function findStartSpots(world, count, { minDistance = 20, center = null, radius = null } = {}) {
  const rng = world.rng;
  const spots = [];
  let guard = 0;
  while (spots.length < count && guard < 5000) {
    guard += 1;
    let index;
    if (center) {
      const angle = rng.range(0, Math.PI * 2);
      const distance = rng.range(2, radius || 16);
      const x = Math.round(center.x + Math.cos(angle) * distance);
      const y = Math.round(center.y + Math.sin(angle) * distance);
      if (x < 0 || y < 0 || x >= world.size || y >= world.size) continue;
      index = y * world.size + x;
    } else {
      index = rng.int(0, world.size * world.size - 1);
    }
    if (!isLandCode(world.terrain[index])) continue;
    if (world.terrain[index] === TERRAIN.MOUNTAIN || world.terrain[index] === TERRAIN.SNOW || world.terrain[index] === TERRAIN.VOLCANIC) continue;
    const x = index % world.size;
    const y = Math.floor(index / world.size);
    if (spots.some((spot) => (spot.x - x) ** 2 + (spot.y - y) ** 2 < minDistance ** 2)) continue;
    const score = siteScore(world, index) + rng.range(0, 40);
    if (score < 10) continue;
    spots.push({ index, x: x + 0.5, y: y + 0.5, score });
  }
  spots.sort((a, b) => b.score - a.score);
  return spots.slice(0, count);
}

/** Introduces a band of unaffiliated humans. Returns the humans created. */
export function spawnBand(world, spot, size = 6) {
  const rng = world.rng;
  const band = [];
  const adults = Math.max(3, size - Math.floor(size / 4));
  for (let i = 0; i < size; i += 1) {
    const angle = rng.range(0, Math.PI * 2);
    const distance = rng.range(0.2, 1.4);
    const x = Math.min(world.size - 0.6, Math.max(0.6, spot.x + Math.cos(angle) * distance));
    const y = Math.min(world.size - 0.6, Math.max(0.6, spot.y + Math.sin(angle) * distance));
    const child = i >= adults;
    const person = createHuman(world, {
      x,
      y,
      sex: i % 2 === 0 ? 'f' : 'm',
      age: child ? rng.range(5, 13) : rng.range(18, 36),
      food: child ? 1 : 3,
    });
    person.objective = 'settle';
    person.activity = 'wandering';
    if (child) person.occupation = 'child';
    band.push(person);
  }
  return band;
}

/** Creates a complete, consistent world object. */
export function generateWorld(options = {}) {
  const size = [64, 96, 128, 192, 256].includes(options.size) ? options.size : 128;
  const seedText = options.seed == null ? String(Math.floor(Math.random() * 1e9)) : String(options.seed);
  const seed = typeof options.seed === 'number' ? options.seed >>> 0 : hashSeed(seedText);
  const rng = new Rng(seed || 1);
  const requested = WORLD_TYPES.includes(options.type) ? options.type : 'continents';
  const type = resolveType(rng, requested);
  const world = {
    format: 'pocket-civilization',
    version: 1,
    name: options.name || `${worldTypeLabel(type)} ${seedText}`.slice(0, 40),
    seed,
    seedText,
    requestedType: requested,
    type,
    size,
    tick: 0,
    year: 0,
    nextId: 1,
    nextEventId: 1,
    nextRouteId: 1,
    mode: options.mode === 'observe' ? 'observe' : 'free',
    scenarioId: options.scenarioId || null,
    rng,
    rngState: rng.state,
    ...createTerrainArrays(size * size),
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
    waterDirty: false,
    history: [],
    historyInterval: 15,
    lastHistoryTick: 0,
    stats: {
      births: 0,
      deaths: 0,
      founded: 0,
      kingdomsFormed: 0,
      wars: 0,
      discoveries: 0,
      disasters: 0,
      hunted: 0,
      predated: 0,
      animalBirths: 0,
      wildlifeReturned: 0,
      totalPopulationEver: 0,
      resourceProduced: { food: 0, wood: 0, stone: 0, iron: 0, gold: 0 },
      lastBirthTick: 0,
      lastDeathTick: 0,
    },
    challenges: {
      completed: {},
      peaceStartTick: 0,
      disasterRecovery: null,
      tradeYears: 0,
    },
    weather: { droughtUntil: 0, rainUntil: 0, snowUntil: 0, heatUntil: 0 },
    revision: { terrain: 0, vegetation: 0, structures: 0, borders: 0, heatStamp: 0 },
    maps: null,
    lastPruneTick: 0,
    lastTerritoryTick: 0,
    lastPoliticsTick: 0,
    lastAnimalTick: 0,
    lastEcosystemTick: 0,
    ecosystemCursor: 0,
  };
  world.elevation = null;
  const elevation = generateElevation(world, type, rng);
  world.elevation = elevation.elevation;
  world.centers = elevation.centers;
  const climate = generateClimate(world, type, rng);
  world.temperature = climate.temperature;
  world.moisture = climate.moisture;
  world.waterDist = computeWaterDistance(world.terrain, size);
  // First pass: oceans and rough biomes; then rivers and coasts refine them.
  classifyTerrain(world, type);
  carveRivers(world, type, rng);
  world.waterDist = computeWaterDistance(world.terrain, size);
  paintVegetationAndSoil(world, rng);
  if (type === 'empty') {
    // A blank canvas: sculptable land with no biomes, resources or life.
    world.terrain.fill(TERRAIN.GRASS);
    world.elevation.fill(142);
    world.temperature.fill(150);
    world.moisture.fill(140);
    world.fertility.fill(58);
    world.vegetation.fill(0);
    world.ore.fill(0);
    world.roads.fill(0);
    world.owner.fill(0);
    world.claim.fill(0);
    world.waterDist.fill(255);
  }
  world.rngState = rng.state;
  rebuildMaps(world);
  if (options.withLife !== false && type !== 'empty') {
    spawnWildlife(world);
    const bands = options.bands == null ? (options.mode === 'observe' ? 4 : 3) : options.bands;
    const spots = findStartSpots(world, bands, { minDistance: Math.max(16, Math.floor(size * 0.16)) });
    for (const spot of spots) spawnBand(world, spot, options.mode === 'observe' ? 8 : 7);
    if (!world.humans.length) {
      // Small islands can fail the spacing test; relax it rather than leave an empty world.
      const fallback = findStartSpots(world, 1, { minDistance: 2 });
      for (const spot of fallback) spawnBand(world, spot, options.mode === 'observe' ? 8 : 7);
    }
  }
  world.rngState = rng.state;
  return world;
}

export { LAND_FRACTION, computeWaterDistance };
