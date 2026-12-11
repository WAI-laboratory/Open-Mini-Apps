/** Terrain types, tile helpers and derived resources. Shared by sim and renderer. */

export const TERRAIN = Object.freeze({
  DEEP_OCEAN: 0,
  SHALLOW: 1,
  BEACH: 2,
  GRASS: 3,
  FOREST: 4,
  JUNGLE: 5,
  MOUNTAIN: 6,
  DESERT: 7,
  SNOW: 8,
  SWAMP: 9,
  RIVER: 10,
  VOLCANIC: 11,
});

export const TERRAIN_COUNT = 12;
export const TERRAIN_KEYS = Object.freeze([
  'deepOcean', 'shallow', 'beach', 'grassland', 'forest',
  'jungle', 'mountain', 'desert', 'snow', 'swamp', 'river', 'volcanic',
]);

export const WORLD_TYPES = Object.freeze([
  'continents', 'islands', 'archipelago', 'pangaea', 'desert', 'frozen', 'random', 'empty',
]);

export const OCEAN_LEVEL = 100;
export const SAVE_VERSION = 1;
export const MAX_HUMANS = 620;
export const MAX_ANIMALS = 900;
export const DAYS_PER_YEAR = 360;

export function createTerrainArrays(count) {
  return {
    terrain: new Uint8Array(count),
    elevation: new Uint8Array(count),
    temperature: new Uint8Array(count),
    moisture: new Uint8Array(count),
    fertility: new Uint8Array(count),
    vegetation: new Uint8Array(count),
    ore: new Uint8Array(count),
    roads: new Uint8Array(count),
    owner: new Uint32Array(count),
    claim: new Uint32Array(count),
    waterDist: new Uint8Array(count),
  };
}

export function isWaterCode(code) {
  return code === TERRAIN.DEEP_OCEAN || code === TERRAIN.SHALLOW || code === TERRAIN.RIVER;
}

export function isOceanCode(code) {
  return code === TERRAIN.DEEP_OCEAN || code === TERRAIN.SHALLOW;
}

export function isLandCode(code) {
  return !isWaterCode(code);
}

export function isForestCode(code) {
  return code === TERRAIN.FOREST || code === TERRAIN.JUNGLE;
}

export function isWalkable(world, x, y) {
  if (x < 0 || y < 0 || x >= world.size || y >= world.size) return false;
  return isLandCode(world.terrain[y * world.size + x]);
}

/** Tile center coordinates in tile units. */
export function tileX(index, size) {
  return (index % size) + 0.5;
}

export function tileY(index, size) {
  return Math.floor(index / size) + 0.5;
}

export function indexOf(world, x, y) {
  const tx = Math.floor(x);
  const ty = Math.floor(y);
  if (tx < 0 || ty < 0 || tx >= world.size || ty >= world.size) return -1;
  return ty * world.size + tx;
}

/** Nearest land tile to a point, searched in rings. Returns null when none. */
export function nearestLand(world, x, y, maxRadius = 10) {
  const cx = Math.max(0, Math.min(world.size - 1, Math.floor(x)));
  const cy = Math.max(0, Math.min(world.size - 1, Math.floor(y)));
  if (isLandCode(world.terrain[cy * world.size + cx])) return cy * world.size + cx;
  for (let r = 1; r <= maxRadius; r += 1) {
    let best = null;
    let bestDistance = Infinity;
    for (let dy = -r; dy <= r; dy += 1) {
      for (let dx = -r; dx <= r; dx += 1) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        const nx = cx + dx;
        const ny = cy + dy;
        if (nx < 0 || ny < 0 || nx >= world.size || ny >= world.size) continue;
        const index = ny * world.size + nx;
        if (!isLandCode(world.terrain[index])) continue;
        const distance = dx * dx + dy * dy;
        if (distance < bestDistance) {
          bestDistance = distance;
          best = index;
        }
      }
    }
    if (best !== null) return best;
  }
  return null;
}

export function coastDistance(world, x, y, maxRadius = 8) {
  const index = indexOf(world, x, y);
  if (index < 0) return maxRadius;
  if (isWaterCode(world.terrain[index])) return 0;
  for (let r = 1; r <= maxRadius; r += 1) {
    for (let dy = -r; dy <= r; dy += 1) {
      for (let dx = -r; dx <= r; dx += 1) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        const nx = x + dx;
        const ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= world.size || ny >= world.size) continue;
        if (isWaterCode(world.terrain[ny * world.size + nx])) return r;
      }
    }
  }
  return maxRadius;
}

export function countAdjacent(world, index, predicate) {
  const x = index % world.size;
  const y = Math.floor(index / world.size);
  let count = 0;
  for (let dy = -1; dy <= 1; dy += 1) {
    for (let dx = -1; dx <= 1; dx += 1) {
      if (!dx && !dy) continue;
      const nx = x + dx;
      const ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= world.size || ny >= world.size) continue;
      if (predicate(world.terrain[ny * world.size + nx])) count += 1;
    }
  }
  return count;
}

/** Food a forager finds on a land tile, before vegetation is spent. */
export function forageValue(world, index) {
  const code = world.terrain[index];
  const vegetation = world.vegetation[index];
  if (code === TERRAIN.GRASS) return Math.max(0, Math.round(vegetation / 18));
  if (code === TERRAIN.FOREST || code === TERRAIN.JUNGLE) return Math.max(0, Math.round(vegetation / 12));
  if (code === TERRAIN.SWAMP) return vegetation > 30 ? 2 : 0;
  if (code === TERRAIN.BEACH) return vegetation > 10 ? 1 : 0;
  return 0;
}

/** Wood available in one harvest. */
export function woodValue(world, index) {
  const code = world.terrain[index];
  const vegetation = world.vegetation[index];
  if (code === TERRAIN.FOREST) return vegetation > 25 ? 3 : vegetation > 8 ? 1 : 0;
  if (code === TERRAIN.JUNGLE) return vegetation > 25 ? 3 : vegetation > 8 ? 1 : 0;
  if (code === TERRAIN.SWAMP && vegetation > 40) return 1;
  return 0;
}

export function stoneValue(world, index) {
  const code = world.terrain[index];
  if (code === TERRAIN.MOUNTAIN || code === TERRAIN.VOLCANIC) return 2 + Math.round(world.ore[index] / 100);
  if (code === TERRAIN.DESERT && world.ore[index] > 150) return 1;
  return 0;
}

export function ironValue(world, index) {
  const code = world.terrain[index];
  if (code !== TERRAIN.MOUNTAIN && code !== TERRAIN.VOLCANIC) return 0;
  return world.ore[index] > 118 ? 1 + Math.floor(world.ore[index] / 210) : 0;
}

export function fishValue(world, index) {
  const code = world.terrain[index];
  if (code !== TERRAIN.SHALLOW) return 0;
  // Shallow water next to land is the fishing ground.
  return countAdjacent(world, index, isLandCode) > 0 ? 2 : 1;
}

/** What this tile can supply, used by the resource overlay. */
export function tileResource(world, index) {
  return {
    food: forageValue(world, index) + fishValue(world, index),
    wood: woodValue(world, index),
    stone: stoneValue(world, index),
    iron: ironValue(world, index),
  };
}

export function seasonOf(tick) {
  const day = ((tick % DAYS_PER_YEAR) + DAYS_PER_YEAR) % DAYS_PER_YEAR;
  if (day < 90) return 0; // spring
  if (day < 180) return 1; // summer
  if (day < 270) return 2; // autumn
  return 3; // winter
}

export function yearOf(tick) {
  return Math.floor(tick / DAYS_PER_YEAR);
}

export function dayOf(tick) {
  return tick % DAYS_PER_YEAR;
}

/** Season multiplier for plant growth and farm output. */
export function seasonGrowth(season) {
  return [1.18, 1.3, 0.78, 0.24][season] ?? 1;
}

export const ERA_NAMES = Object.freeze(['primitive', 'stone', 'bronze', 'iron', 'medieval', 'industrial']);
export const ERA_THRESHOLDS = Object.freeze([0, 4, 10, 18, 28, 42]);

export function eraFor(totalTech) {
  let era = 0;
  for (let i = 0; i < ERA_THRESHOLDS.length; i += 1) if (totalTech >= ERA_THRESHOLDS[i]) era = i;
  return era;
}
