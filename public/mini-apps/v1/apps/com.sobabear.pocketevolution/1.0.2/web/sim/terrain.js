/**
 * Pocket Evolution — seeded terrain, climate helpers and the editor brush.
 *
 * Terrain is five small typed arrays, not objects: elevation, moisture,
 * fertility, plant biomass and a local temperature offset. Deep water and high
 * mountains block movement; shallow water is a slow, edible habitat for algae.
 * The editor writes into the same arrays the ecosystem reads, so painting a
 * desert really changes what can grow there rather than merely recolouring it.
 */

import { clamp } from './genome.js';

export const DEFAULT_WIDTH = 112;
export const DEFAULT_HEIGHT = 208;
export const MIN_WIDTH = 36;
export const MIN_HEIGHT = 48;
export const MAX_WIDTH = 220;
export const MAX_HEIGHT = 340;
export const MAX_CELLS = 56_000;
export const BASE_WATER_LEVEL = 0.3;
export const DEEP_BAND = 0.085;
export const MOUNTAIN_LEVEL = 0.79;

export const TOPOLOGIES = Object.freeze(['balanced', 'islands', 'desert', 'tundra', 'flooded']);

export function maxTerrainCells() {
  return MAX_CELLS;
}

const OCTAVES = 4;

function hash2(ix, iy, seed) {
  let h = Math.imul(ix | 0, 374761393) ^ Math.imul(iy | 0, 668265263) ^ Math.imul(seed | 0, 2246822519);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

function smooth(t) {
  return t * t * (3 - 2 * t);
}

function valueNoise(x, y, seed) {
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = smooth(x - x0);
  const fy = smooth(y - y0);
  const a = hash2(x0, y0, seed);
  const b = hash2(x0 + 1, y0, seed);
  const c = hash2(x0, y0 + 1, seed);
  const d = hash2(x0 + 1, y0 + 1, seed);
  const top = a + (b - a) * fx;
  const bottom = c + (d - c) * fx;
  return top + (bottom - top) * fy;
}

function fbm(x, y, seed, scale = 1) {
  let value = 0;
  let amplitude = 0.54;
  let frequency = scale;
  let norm = 0;
  for (let octave = 0; octave < OCTAVES; octave += 1) {
    value += valueNoise(x * frequency, y * frequency, seed + octave * 1013) * amplitude;
    norm += amplitude;
    amplitude *= 0.5;
    frequency *= 2.08;
  }
  return value / norm;
}

function assertSize(width, height) {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < MIN_WIDTH || height < MIN_HEIGHT) {
    throw new RangeError(`A world must be at least ${MIN_WIDTH} × ${MIN_HEIGHT}.`);
  }
  if (width > MAX_WIDTH || height > MAX_HEIGHT || width * height > MAX_CELLS) {
    throw new RangeError('That world is larger than the simulation allows.');
  }
}

export function terrainCapacity(world, index) {
  if (index < 0 || index >= world.elevation.length) return 0;
  const elevation = world.elevation[index] / 255;
  if (elevation > MOUNTAIN_LEVEL) return 0;
  const moisture = world.moisture[index] / 255;
  const fertility = world.fertility[index] / 255;
  if (elevation < world.waterLevel) {
    if (elevation < world.waterLevel - DEEP_BAND) return 0;
    return Math.round(18 + moisture * 32 + fertility * 68);
  }
  return Math.round(18 + fertility * 118 + moisture * 34);
}

/** The base climate is the world's; elevation and the editor's heat offset add local weather. */
export function tileTemperature(world, index) {
  const elevation = world.elevation[index] / 255;
  const heat = world.heat[index] || 0;
  return world.climate + heat + (0.5 - elevation) * 8;
}

export function isWater(world, index, level = world.waterLevel) {
  return world.elevation[index] / 255 < level;
}

export function isDeepWater(world, index, level = world.waterLevel) {
  return world.elevation[index] / 255 < level - DEEP_BAND;
}

export function isMountain(world, index) {
  return world.elevation[index] / 255 > MOUNTAIN_LEVEL;
}

export function passable(world, index) {
  if (index < 0 || index >= world.elevation.length) return false;
  return !isDeepWater(world, index) && !isMountain(world, index);
}

export function terrainSpeed(world, index) {
  const elevation = world.elevation[index] / 255;
  if (elevation < world.waterLevel) return 0.54;
  if (elevation > MOUNTAIN_LEVEL) return 0;
  if (world.moisture[index] > 176 && world.fertility[index] > 160) return 0.92;
  if (world.moisture[index] < 58 && world.fertility[index] < 74) return 0.96;
  return 1;
}

export function biomeAt(world, index) {
  const elevation = world.elevation[index] / 255;
  if (elevation < world.waterLevel - DEEP_BAND) return 'deep';
  if (elevation < world.waterLevel) return 'water';
  if (elevation > MOUNTAIN_LEVEL) return 'rock';
  if (tileTemperature(world, index) < 3.5) return 'tundra';
  if (world.moisture[index] < 54 && world.fertility[index] < 74) return 'desert';
  if (world.moisture[index] > 156 && world.fertility[index] > 152) return 'forest';
  if (elevation < world.waterLevel + 0.045) return 'shore';
  if (world.fertility[index] < 70) return 'scrub';
  return 'meadow';
}

/**
 * Creates a world-sized terrain. The generator is intentionally small and
 * deterministic, with a central continent, island chains and climate variants.
 */
export function generateTerrain(width = DEFAULT_WIDTH, height = DEFAULT_HEIGHT, seed = 1, options = {}) {
  assertSize(width, height);
  const size = width * height;
  const topology = TOPOLOGIES.includes(options.topology) ? options.topology : 'balanced';
  const elevation = new Uint8Array(size);
  const moisture = new Uint8Array(size);
  const fertility = new Uint8Array(size);
  const heat = new Int8Array(size);
  const biomass = new Float32Array(size);
  const waterLevel = topology === 'flooded' ? 0.355 : BASE_WATER_LEVEL;
  const climateBase =
    topology === 'tundra' ? Number(options.climate ?? 1.5) : topology === 'desert' ? Number(options.climate ?? 27) : Number(options.climate ?? 18);

  const islandCount = topology === 'islands' ? 5 : 0;
  const islandCenters = [];
  const islandSeed = seed ^ 0x9e3779b9;
  for (let i = 0; i < islandCount; i += 1) {
    const angle = (i / islandCount) * Math.PI * 2 + hash2(i, 7, islandSeed) * 0.7;
    const radius = 0.2 + hash2(i, 11, islandSeed) * 0.14;
    islandCenters.push({
      x: width * (0.5 + Math.cos(angle) * radius),
      y: height * (0.5 + Math.sin(angle) * radius),
      r: Math.min(width, height) * (0.16 + hash2(i, 17, islandSeed) * 0.09),
    });
  }

  const noiseScale = topology === 'islands' ? 0.018 : 0.022;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const index = y * width + x;
      const nx = x / width;
      const ny = y / height;
      const detail = fbm(x, y, seed + 31, noiseScale);
      const broad = fbm(x, y, seed + 811, noiseScale * 0.42);
      const fine = fbm(x + 900, y - 410, seed + 73, 0.061);
      let value;
      if (topology === 'islands') {
        // Island chains: each bump is softened by the broad noise field so no
        // island is a perfect circle, and the gaps stay deep enough to isolate.
        let bump = 0;
        for (const center of islandCenters) {
          const dx = x - center.x;
          const dy = y - center.y;
          const distance = Math.sqrt(dx * dx + dy * dy);
          bump = Math.max(bump, Math.max(0, 1 - distance / (center.r * 1.6)));
        }
        value = 0.23 + bump * 0.46 + (detail - 0.5) * 0.22 + (broad - 0.5) * 0.14;
      } else {
        const dx = (nx - 0.5) * 1.36;
        const dy = (ny - 0.5) * 1.08;
        const radial = Math.sqrt(dx * dx + dy * dy);
        const edge = smooth(clamp((radial - 0.44) / 0.6, 0, 1));
        value = 0.61 + (detail - 0.5) * 0.3 + (broad - 0.5) * 0.34 - edge * 0.6 + (fine - 0.5) * 0.16;
        // A handful of lakes and a mountain spine.
        const lake = fbm(x + 170, y + 90, seed + 4409, 0.027);
        if (lake > 0.6) value -= (lake - 0.6) * 1.7;
        const ridge = fbm(x - 110, y + 220, seed + 7717, 0.021);
        if (ridge > 0.6) value += (ridge - 0.6) * 1.65;
      }
      if (topology === 'flooded') value -= 0.045;
      if (topology === 'desert') value += 0.035;
      elevation[index] = Math.round(clamp(value, 0.03, 0.98) * 255);
    }
  }

  // A second, offset moisture field plus the coast gradient. The result is a
  // wetter ring around lakes and sea, and dry interiors that can become desert.
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const index = y * width + x;
      const wet = fbm(x + 400, y - 250, seed + 17, 0.019);
      const dryness = fbm(x - 700, y + 310, seed + 991, 0.013);
      const elevationValue = elevation[index] / 255;
      const waterBoost = elevationValue < waterLevel ? 1 : Math.max(0, 1 - Math.abs(elevationValue - waterLevel) / 0.22);
      let value = 24 + wet * 152 + waterBoost * 64 - Math.max(0, dryness - 0.54) * 210;
      if (topology === 'desert') value *= 0.34;
      if (topology === 'flooded') value += 28;
      if (topology === 'tundra') value = 92 + wet * 80;
      moisture[index] = Math.round(clamp(value, 0, 255));
      const fertileNoise = fbm(x - 80, y + 510, seed + 29, 0.027);
      let fertile = 16 + wet * 94 + fertileNoise * 98 + waterBoost * 32 - Math.max(0, dryness - 0.58) * 190;
      if (topology === 'desert') fertile *= 0.36;
      if (topology === 'tundra') fertile *= 0.58;
      if (elevationValue > MOUNTAIN_LEVEL) fertile *= 0.22;
      fertility[index] = Math.round(clamp(fertile, 0, 255));
      if (topology === 'desert') heat[index] = 5;
      if (topology === 'tundra') heat[index] = -4;
    }
  }

  // Initial plant cover. Bare shores and dunes start thin; old forests start
  // lush, which gives the first herbivores a real choice of habitat.
  const worldStub = { width, height, elevation, moisture, fertility, biomass, heat, waterLevel, climate: climateBase };
  for (let index = 0; index < size; index += 1) {
    const capacity = terrainCapacity(worldStub, index);
    if (!capacity) continue;
    const lush = fbm(index % width, Math.floor(index / width), seed + 8803, 0.035);
    const cover = 0.25 + lush * 0.52 + (topology === 'desert' ? -0.13 : 0);
    biomass[index] = Math.round(capacity * clamp(cover, 0.04, 0.9));
  }

  return {
    width,
    height,
    seed: seed >>> 0,
    topology,
    elevation,
    moisture,
    fertility,
    biomass,
    heat,
    waterLevel,
    climate: climateBase,
  };
}

/** Writes one editor stamp. Returns true when the tile changed. */
export function paintTile(world, tool, index, edge = 0) {
  if (index < 0 || index >= world.elevation.length) return false;
  const capacity = terrainCapacity(world, index);
  switch (tool) {
    case 'water': {
      const depth = edge > 0.68 ? 48 : 34;
      world.elevation[index] = depth;
      world.moisture[index] = 255;
      world.fertility[index] = Math.min(world.fertility[index], 18);
      world.biomass[index] = 0;
      return true;
    }
    case 'mountain':
      world.elevation[index] = 226;
      world.moisture[index] = Math.min(world.moisture[index], 70);
      world.fertility[index] = Math.min(world.fertility[index], 24);
      world.biomass[index] = 0;
      return true;
    case 'forest':
      if (isDeepWater(world, index)) return false;
      world.elevation[index] = Math.max(world.elevation[index], 94);
      world.moisture[index] = 212;
      world.fertility[index] = 238;
      world.biomass[index] = Math.max(world.biomass[index], Math.round(terrainCapacity(world, index) * 0.84));
      return true;
    case 'desert':
      if (isDeepWater(world, index)) return false;
      world.elevation[index] = Math.max(world.elevation[index], 88);
      world.moisture[index] = 24;
      world.fertility[index] = 28;
      world.heat[index] = Math.min(18, world.heat[index] + 3);
      world.biomass[index] = 0;
      return true;
    case 'fertile':
      if (isDeepWater(world, index)) return false;
      world.elevation[index] = Math.max(world.elevation[index], 84);
      world.moisture[index] = 206;
      world.fertility[index] = 246;
      world.biomass[index] = Math.max(world.biomass[index], Math.round(terrainCapacity(world, index) * 0.9));
      return true;
    case 'plant': {
      if (!passable(world, index)) return false;
      const max = terrainCapacity(world, index);
      world.biomass[index] = Math.min(255, Math.max(world.biomass[index], capacity) + 74);
      return world.biomass[index] <= 255 && max > 0;
    }
    case 'tempUp':
      world.heat[index] = Math.min(24, world.heat[index] + 3);
      return true;
    case 'tempDown':
      world.heat[index] = Math.max(-24, world.heat[index] - 3);
      return true;
    case 'clear':
      world.biomass[index] = 0;
      world.heat[index] = 0;
      world.fertility[index] = Math.round(32 + world.moisture[index] * 0.22);
      return true;
    default:
      return false;
  }
}

/** Iterates a round brush with soft edges. `callback(index, edge)` gets 0..1. */
export function forEachBrushCell(world, cx, cy, radius, callback) {
  const r = Math.max(0.6, Number(radius) || 1);
  const minX = Math.max(0, Math.floor(cx - r));
  const maxX = Math.min(world.width - 1, Math.ceil(cx + r));
  const minY = Math.max(0, Math.floor(cy - r));
  const maxY = Math.min(world.height - 1, Math.ceil(cy + r));
  for (let y = minY; y <= maxY; y += 1) {
    for (let x = minX; x <= maxX; x += 1) {
      const dx = (x + 0.5 - cx) / r;
      const dy = (y + 0.5 - cy) / r;
      const distance = Math.sqrt(dx * dx + dy * dy);
      if (distance > 1) continue;
      callback(y * world.width + x, distance);
    }
  }
}

export function paintBrush(world, tool, cx, cy, radius) {
  let changed = 0;
  forEachBrushCell(world, cx, cy, radius, (index, edge) => {
    if (paintTile(world, tool, index, edge)) changed += 1;
  });
  return changed;
}

/** Records a cell-space dirty rectangle (inclusive bounds) for terrain repaint. */
export function markTerrainDirtyRect(world, minX, minY, maxX, maxY) {
  if (world.terrainDirty && !world.terrainDirtyRect) return;
  const x0 = Math.max(0, Math.min(world.width - 1, Math.floor(Math.min(minX, maxX))));
  const x1 = Math.max(0, Math.min(world.width - 1, Math.ceil(Math.max(minX, maxX))));
  const y0 = Math.max(0, Math.min(world.height - 1, Math.floor(Math.min(minY, maxY))));
  const y1 = Math.max(0, Math.min(world.height - 1, Math.ceil(Math.max(minY, maxY))));
  const rect = world.terrainDirtyRect;
  if (!rect) {
    world.terrainDirtyRect = { minX: x0, minY: y0, maxX: x1, maxY: y1 };
  } else {
    rect.minX = Math.min(rect.minX, x0);
    rect.minY = Math.min(rect.minY, y0);
    rect.maxX = Math.max(rect.maxX, x1);
    rect.maxY = Math.max(rect.maxY, y1);
  }
  world.terrainDirty = true;
}

/** Searches for a passable tile near a point. Falls back to the center. */
export function findSpawnPoint(world, rng, options = {}) {
  const preferWater = Boolean(options.preferWater);
  const preferFood = options.preferFood !== false;
  let best = -1;
  let bestScore = -Infinity;
  for (let attempt = 0; attempt < 260; attempt += 1) {
    const x = options.x == null ? rng.int(world.width) : clamp(Math.round(options.x + rng.gaussian() * (options.spread || 5)), 1, world.width - 2);
    const y = options.y == null ? rng.int(world.height) : clamp(Math.round(options.y + rng.gaussian() * (options.spread || 5)), 1, world.height - 2);
    const index = y * world.width + x;
    if (!passable(world, index)) continue;
    const wet = isWater(world, index);
    if (preferWater && !wet) continue;
    if (!preferWater && wet && attempt < 200) continue;
    let score = terrainCapacity(world, index);
    if (preferFood) score += world.biomass[index] * 0.8;
    if (options.y == null) {
      score += (1 - Math.min(1, Math.abs(x / world.width - 0.5) * 2)) * 30;
      score += (1 - Math.min(1, Math.abs(y / world.height - 0.5) * 2)) * 10;
    }
    if (score > bestScore) {
      bestScore = score;
      best = index;
    }
  }
  if (best < 0) {
    const center = Math.floor(world.height / 2) * world.width + Math.floor(world.width / 2);
    if (passable(world, center)) return { x: center % world.width, y: Math.floor(center / world.width), index: center };
    for (let index = 0; index < world.elevation.length; index += 1) {
      if (passable(world, index)) return { x: index % world.width, y: Math.floor(index / world.width), index };
    }
    return { x: Math.floor(world.width / 2), y: Math.floor(world.height / 2), index: center };
  }
  return { x: best % world.width, y: Math.floor(best / world.width), index: best };
}

export function randomPassableNear(world, rng, x, y, spread = 3) {
  for (let attempt = 0; attempt < 24; attempt += 1) {
    const nx = clamp(Math.round(x + rng.range(-spread, spread)), 1, world.width - 2);
    const ny = clamp(Math.round(y + rng.range(-spread, spread)), 1, world.height - 2);
    const index = ny * world.width + nx;
    if (passable(world, index)) return { x: nx, y: ny, index };
  }
  return findSpawnPoint(world, rng, { x, y, spread: spread + 2 });
}

/** Used by the flood event: nearest passable tile in a ring around a point. */
export function nearestLand(world, x, y, maxRadius = 18) {
  const startX = clamp(Math.round(x), 0, world.width - 1);
  const startY = clamp(Math.round(y), 0, world.height - 1);
  for (let radius = 0; radius <= maxRadius; radius += 1) {
    for (let dy = -radius; dy <= radius; dy += 1) {
      for (let dx = -radius; dx <= radius; dx += 1) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== radius) continue;
        const nx = startX + dx;
        const ny = startY + dy;
        if (nx < 0 || nx >= world.width || ny < 0 || ny >= world.height) continue;
        const index = ny * world.width + nx;
        if (passable(world, index) && !isWater(world, index)) return { x: nx, y: ny, index };
      }
    }
  }
  return null;
}

export function averageBiomass(world) {
  let land = 0;
  let total = 0;
  let capacity = 0;
  for (let index = 0; index < world.biomass.length; index += 1) {
    if (isDeepWater(world, index) || isMountain(world, index)) continue;
    land += 1;
    total += world.biomass[index];
    capacity += terrainCapacity(world, index);
  }
  return { land, total, capacity, ratio: capacity ? total / capacity : 0, fill: land ? total / land : 0 };
}

export function tileLinked(world, index) {
  return {
    temperature: tileTemperature(world, index),
    biome: biomeAt(world, index),
    capacity: terrainCapacity(world, index),
  };
}
