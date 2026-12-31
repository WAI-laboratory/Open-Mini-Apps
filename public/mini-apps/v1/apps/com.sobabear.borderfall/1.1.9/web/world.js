/**
 * World generation for Borderfall.
 *
 * Everything here is deterministic from a seed. Terrain is a tile grid:
 * 0 water, 1 plains, 2 highland, 3 mountain (impassable and unclaimable).
 * Only tiles 1 and 2 are claimable. The elevation byte is kept for shading
 * and for water depth in the renderer.
 */

export const MAP_TYPES = {
  world: {
    en: 'World',
    ko: '대륙',
    landTarget: 0.44,
    frequency: 1.0,
    mountainFraction: 0.07,
    highlandFraction: 0.26,
    minBody: 28,
    warp: 0.55,
    ridges: true,
  },
  pangaea: {
    en: 'Pangaea',
    ko: '판게아',
    landTarget: 0.62,
    frequency: 0.82,
    mountainFraction: 0.08,
    highlandFraction: 0.26,
    minBody: 48,
    warp: 0.42,
    ridges: true,
  },
  archipelago: {
    en: 'Archipelago',
    ko: '군도',
    landTarget: 0.3,
    frequency: 1.62,
    mountainFraction: 0.06,
    highlandFraction: 0.3,
    minBody: 14,
    warp: 0.7,
    ridges: true,
  },
  highlands: {
    en: 'Highlands',
    ko: '고원',
    landTarget: 0.46,
    frequency: 1.14,
    mountainFraction: 0.13,
    highlandFraction: 0.4,
    minBody: 30,
    warp: 0.6,
    ridges: true,
  },
  steppe: {
    en: 'Steppe',
    ko: '초원',
    landTarget: 0.6,
    frequency: 0.94,
    mountainFraction: 0.04,
    highlandFraction: 0.46,
    minBody: 42,
    warp: 0.34,
    ridges: false,
  },
  inlandSea: {
    en: 'Inland Sea',
    ko: '내해',
    landTarget: 0.55,
    frequency: 0.98,
    mountainFraction: 0.06,
    highlandFraction: 0.3,
    minBody: 36,
    warp: 0.5,
    ridges: true,
    centralSea: true,
  },
};

export const MAP_SIZES = {
  duel: { en: 'Duel', ko: '소규모', width: 168, height: 112 },
  small: { en: 'Small', ko: '작음', width: 220, height: 150 },
  medium: { en: 'Medium', ko: '보통', width: 280, height: 190 },
  large: { en: 'Large', ko: '큼', width: 340, height: 230 },
};

export const DIFFICULTIES = ['easy', 'normal', 'hard'];
export const PERSONALITIES = ['aggressive', 'defensive', 'expansionist'];

const NAMES = {
  nameOnsets: ['Val', 'Kor', 'Ash', 'Bel', 'Dra', 'Eld', 'Fen', 'Gal', 'Hel', 'Ith', 'Jor', 'Kel', 'Lor', 'Mar', 'Nor', 'Or', 'Pel', 'Quel', 'Rav', 'Sel', 'Tal', 'Ur', 'Vor', 'Wes', 'Xan', 'Yor', 'Zar'],
  nameMiddles: ['a', 'e', 'i', 'o', 'u', 'an', 'en', 'ar', 'er', 'il', 'or', 'un', 'ath', 'eth', 'yr'],
  nameEnds: ['dor', 'mark', 'land', 'ria', 'via', 'gard', 'stan', 'heim', 'port', 'reach', 'vale', 'fall', 'mere', 'crest', 'hold', 'wyn', 'ora', 'esh'],
  mapFirst: ['Amber', 'Ashen', 'Bitter', 'Broken', 'Cobalt', 'Copper', 'Crimson', 'Dawn', 'Dusk', 'Ember', 'Faded', 'Frost', 'Golden', 'Gray', 'Green', 'Hollow', 'Iron', 'Ivory', 'Jade', 'Long', 'Misted', 'North', 'Old', 'Pale', 'Quiet', 'Red', 'Salt', 'Silver', 'South', 'Storm', 'Sunken', 'Thorn', 'Verdant', 'White', 'Wild'],
  mapSecond: ['Basin', 'Coast', 'Crossing', 'Dominion', 'Expanse', 'Frontier', 'Gulf', 'Haven', 'Isles', 'March', 'Reach', 'Rim', 'Shore', 'Steppe', 'Straits', 'Vale', 'Waste', 'Wilds'],
};

/** 32-bit FNV-ish hash of an arbitrary seed value. */
export function hashSeed(value) {
  let h = 2166136261 >>> 0;
  const text = String(value);
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  h ^= h >>> 13;
  h = Math.imul(h, 0x5bd1e995);
  h ^= h >>> 15;
  return h >>> 0;
}

/** Small, fast, seedable PRNG. Returns a function in [0, 1). */
export function createRng(seed) {
  let a = typeof seed === 'number' ? seed >>> 0 : hashSeed(seed);
  return function rng() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function randomSeed() {
  const value = new Uint32Array(1);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) crypto.getRandomValues(value);
  else value[0] = Math.floor(Math.random() * 0xffffffff);
  return value[0] >>> 0;
}

function mix2(x, y, seed) {
  let h = seed ^ Math.imul(x, 0x27d4eb2d) ^ Math.imul(y, 0x165667b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function smooth(t) {
  return t * t * (3 - 2 * t);
}

function valueNoise(x, y, seed) {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = smooth(x - ix);
  const fy = smooth(y - iy);
  const a = mix2(ix, iy, seed);
  const b = mix2(ix + 1, iy, seed);
  const c = mix2(ix, iy + 1, seed);
  const d = mix2(ix + 1, iy + 1, seed);
  const top = a + (b - a) * fx;
  const bottom = c + (d - c) * fx;
  return top + (bottom - top) * fy;
}

function fbm(x, y, seed, octaves = 5) {
  let sum = 0;
  let amplitude = 0.5;
  let total = 0;
  let fx = x;
  let fy = y;
  for (let i = 0; i < octaves; i += 1) {
    sum += valueNoise(fx, fy, seed + i * 1013) * amplitude;
    total += amplitude;
    amplitude *= 0.5;
    fx *= 2.03;
    fy *= 2.01;
  }
  return sum / total;
}

function ridgeNoise(x, y, seed) {
  const value = fbm(x, y, seed, 3);
  return 1 - Math.abs(value * 2 - 1);
}

function percentileCut(values, landTarget) {
  // A 512-bin histogram keeps this O(n) and smooth enough for a coastline.
  const bins = new Uint32Array(512);
  for (let i = 0; i < values.length; i += 1) {
    const bin = Math.max(0, Math.min(511, Math.floor(values[i] * 511)));
    bins[bin] += 1;
  }
  const wanted = Math.max(1, Math.floor(values.length * (1 - landTarget)));
  let seen = 0;
  for (let bin = 0; bin < bins.length; bin += 1) {
    seen += bins[bin];
    if (seen >= wanted) return (bin + 0.5) / 512;
  }
  return 0.5;
}

/** The value separating the top `share` of the values above `floor`. */
function topShareCut(values, floor, share) {
  const bins = new Uint32Array(512);
  let total = 0;
  for (let i = 0; i < values.length; i += 1) {
    if (values[i] <= floor) continue;
    const bin = Math.max(0, Math.min(511, Math.floor(values[i] * 511)));
    bins[bin] += 1;
    total += 1;
  }
  const wanted = Math.max(1, Math.floor(total * share));
  let seen = 0;
  for (let bin = bins.length - 1; bin >= 0; bin -= 1) {
    seen += bins[bin];
    if (seen >= wanted) return (bin + 0.5) / 512;
  }
  return floor;
}

function bodySizes(terrain, width, height) {
  const seen = new Uint8Array(terrain.length);
  const sizes = [];
  const queue = new Int32Array(terrain.length);
  for (let start = 0; start < terrain.length; start += 1) {
    if (seen[start] || terrain[start] === 0) continue;
    let head = 0;
    let tail = 0;
    queue[tail++] = start;
    seen[start] = 1;
    while (head < tail) {
      const tile = queue[head++];
      const x = tile % width;
      const y = (tile / width) | 0;
      if (x > 0 && !seen[tile - 1] && terrain[tile - 1] !== 0) {
        seen[tile - 1] = 1;
        queue[tail++] = tile - 1;
      }
      if (x + 1 < width && !seen[tile + 1] && terrain[tile + 1] !== 0) {
        seen[tile + 1] = 1;
        queue[tail++] = tile + 1;
      }
      if (y > 0 && !seen[tile - width] && terrain[tile - width] !== 0) {
        seen[tile - width] = 1;
        queue[tail++] = tile - width;
      }
      if (y + 1 < height && !seen[tile + width] && terrain[tile + width] !== 0) {
        seen[tile + width] = 1;
        queue[tail++] = tile + width;
      }
    }
    sizes.push({ start, size: tail });
  }
  return sizes;
}

function removeSmallBodies(terrain, width, height, minBody) {
  const bodies = bodySizes(terrain, width, height);
  for (const body of bodies) {
    if (body.size >= minBody) continue;
    // Walk the body again through its tiles and sink it. Body sizes are small.
    const stack = [body.start];
    const done = new Uint8Array(terrain.length);
    done[body.start] = 1;
    while (stack.length) {
      const tile = stack.pop();
      terrain[tile] = 0;
      const x = tile % width;
      const y = (tile / width) | 0;
      if (x > 0 && !done[tile - 1] && terrain[tile - 1] !== 0) {
        done[tile - 1] = 1;
        stack.push(tile - 1);
      }
      if (x + 1 < width && !done[tile + 1] && terrain[tile + 1] !== 0) {
        done[tile + 1] = 1;
        stack.push(tile + 1);
      }
      if (y > 0 && !done[tile - width] && terrain[tile - width] !== 0) {
        done[tile - width] = 1;
        stack.push(tile - width);
      }
      if (y + 1 < height && !done[tile + width] && terrain[tile + width] !== 0) {
        done[tile + width] = 1;
        stack.push(tile + width);
      }
    }
  }
  return bodies.filter((body) => body.size >= minBody);
}

function makeName(rng) {
  const onset = NAMES.nameOnsets[Math.floor(rng() * NAMES.nameOnsets.length)];
  const middle = rng() < 0.35 ? NAMES.nameMiddles[Math.floor(rng() * NAMES.nameMiddles.length)] : '';
  const end = NAMES.nameEnds[Math.floor(rng() * NAMES.nameEnds.length)];
  return `${onset}${middle}${end}`;
}

function makeMapName(rng) {
  const first = NAMES.mapFirst[Math.floor(rng() * NAMES.mapFirst.length)];
  const second = NAMES.mapSecond[Math.floor(rng() * NAMES.mapSecond.length)];
  return `The ${first} ${second}`;
}

/** Distinct, readable nation names for a match. */
export function nationNames(seed, count) {
  const rng = createRng(hashSeed(`${seed}:names`));
  const names = [];
  const used = new Set();
  let guard = 0;
  while (names.length < count && guard < 400) {
    guard += 1;
    const name = makeName(rng);
    if (used.has(name)) continue;
    used.add(name);
    names.push(name);
  }
  while (names.length < count) names.push(`Realm ${names.length + 1}`);
  return names;
}

function generateOnce(seed, type, width, height) {
  const config = MAP_TYPES[type] || MAP_TYPES.world;
  const raw = new Float32Array(width * height);
  const ridgeField = new Float32Array(width * height);
  const minDim = Math.min(width, height);
  const scale = (config.frequency * 4.6) / minDim;

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const nx = x * scale;
      const ny = y * scale;
      const warpX = fbm(nx * 1.35 + 3.1, ny * 1.35 + 8.7, seed + 101, 3) - 0.5;
      const warpY = fbm(nx * 1.35 + 9.2, ny * 1.35 + 2.4, seed + 211, 3) - 0.5;
      let value = fbm(nx + warpX * config.warp, ny + warpY * config.warp, seed + 7, 5);
      if (config.ridges) {
        const ridge = ridgeNoise(nx * 2.15 + warpX, ny * 2.15 + warpY, seed + 331);
        ridgeField[y * width + x] = ridge;
        value = value * 0.82 + ridge * 0.18;
      } else {
        ridgeField[y * width + x] = fbm(nx * 2.15, ny * 2.15, seed + 331, 3);
      }

      // Keep an ocean frame around the map, but let the coastline wander.
      const edge = Math.min(x / (width - 1), 1 - x / (width - 1), y / (height - 1), 1 - y / (height - 1));
      const frame = smooth(Math.min(1, edge / 0.13));
      value = value * (0.52 + 0.48 * frame) - (1 - frame) * 0.2;

      if (config.centralSea) {
        const dx = (x / (width - 1) - 0.5) * 2;
        const dy = (y / (height - 1) - 0.5) * 2 * (height / width);
        const radius = Math.sqrt(dx * dx + dy * dy * 2.1);
        value -= 0.19 * Math.exp(-(radius * radius) / (2 * 0.31 * 0.31));
      }

      raw[y * width + x] = Math.max(0, Math.min(1, value));
    }
  }

  const cut = percentileCut(raw, config.landTarget);
  let highest = cut;
  for (let i = 0; i < raw.length; i += 1) if (raw[i] > highest) highest = raw[i];
  const mountainStart = topShareCut(raw, cut, config.mountainFraction);
  const highlandStart = topShareCut(raw, cut, config.mountainFraction + config.highlandFraction);
  const terrain = new Uint8Array(width * height);
  const elevation = new Uint8Array(width * height);
  const landTop = Math.max(0.02, highest - cut);
  for (let i = 0; i < raw.length; i += 1) {
    const value = raw[i];
    elevation[i] = Math.round(value * 255);
    if (value <= cut) {
      terrain[i] = 0;
      continue;
    }
    const ridge = ridgeField[i];
    if (value >= mountainStart && ridge > 0.32) terrain[i] = 3;
    else if (value >= highlandStart) terrain[i] = 2;
    else terrain[i] = 1;
  }

  // Always keep the outer two tiles as water so boats and panning stay sane.
  for (let x = 0; x < width; x += 1) {
    terrain[x] = 0;
    terrain[width + x] = 0;
    terrain[(height - 1) * width + x] = 0;
    terrain[(height - 2) * width + x] = 0;
  }
  for (let y = 0; y < height; y += 1) {
    terrain[y * width] = 0;
    terrain[y * width + 1] = 0;
    terrain[y * width + width - 1] = 0;
    terrain[y * width + width - 2] = 0;
  }

  removeSmallBodies(terrain, width, height, config.minBody);

  let landTiles = 0;
  for (let i = 0; i < terrain.length; i += 1) if (terrain[i] === 1 || terrain[i] === 2) landTiles += 1;
  return { terrain, elevation, landTiles };
}

/**
 * Generates a playable map. Retries with a lower land share when a seed
 * produces a puddle, so every match starts with real ground.
 */
export function generateWorld({ seed = randomSeed(), type = 'world', size = 'medium' } = {}) {
  const dims = MAP_SIZES[size] || MAP_SIZES.medium;
  const typeConfig = MAP_TYPES[type] || MAP_TYPES.world;
  let last = null;
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const attemptSeed = attempt === 0 ? seed : hashSeed(`${seed}:retry:${attempt}`);
    const result = generateOnce(attemptSeed, type, dims.width, dims.height);
    last = result;
    if (result.landTiles >= Math.floor(dims.width * dims.height * 0.12)) break;
  }

  const rng = createRng(hashSeed(`${seed}:map:${type}:${size}`));
  return {
    width: dims.width,
    height: dims.height,
    type,
    size,
    seed,
    terrain: last.terrain,
    elevation: last.elevation,
    landTiles: last.landTiles,
    totalTiles: dims.width * dims.height,
    name: typeConfig ? `${makeMapName(rng)}` : makeMapName(rng),
  };
}

export function tileX(world, tile) {
  return tile % world.width;
}

export function tileY(world, tile) {
  return (tile / world.width) | 0;
}

export function tileAt(world, x, y) {
  if (x < 0 || y < 0 || x >= world.width || y >= world.height) return -1;
  return y * world.width + x;
}

export function isWater(world, tile) {
  return tile >= 0 && world.terrain[tile] === 0;
}

export function isClaimable(world, tile) {
  const terrain = tile >= 0 ? world.terrain[tile] : 0;
  return terrain === 1 || terrain === 2;
}

export function isCoastal(world, tile) {
  if (!isClaimable(world, tile)) return false;
  const x = tileX(world, tile);
  const y = tileY(world, tile);
  if (isWater(world, tileAt(world, x - 1, y))) return true;
  if (isWater(world, tileAt(world, x + 1, y))) return true;
  if (isWater(world, tileAt(world, x, y - 1))) return true;
  return isWater(world, tileAt(world, x, y + 1));
}

/** Rough straight-line water check for trade ships and transport boats. */
export function waterLineClear(world, fromTile, toTile) {
  const x0 = tileX(world, fromTile);
  const y0 = tileY(world, fromTile);
  const x1 = tileX(world, toTile);
  const y1 = tileY(world, toTile);
  const steps = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0));
  if (steps === 0) return false;
  for (let i = 1; i < steps; i += 1) {
    const x = Math.round(x0 + ((x1 - x0) * i) / steps);
    const y = Math.round(y0 + ((y1 - y0) * i) / steps);
    const tile = tileAt(world, x, y);
    if (tile < 0 || world.terrain[tile] !== 0) return false;
  }
  return isCoastal(world, toTile);
}

function claimableAround(world, tile) {
  const x = tileX(world, tile);
  const y = tileY(world, tile);
  let count = 0;
  for (let dy = -1; dy <= 1; dy += 1) {
    for (let dx = -1; dx <= 1; dx += 1) {
      if (isClaimable(world, tileAt(world, x + dx, y + dy))) count += 1;
    }
  }
  return count;
}

export function canSpawnAt(world, tile) {
  return isClaimable(world, tile) && claimableAround(world, tile) >= 7;
}

/** Suggests a legal, central-ish spawn with room around it. */
export function suggestSpawn(world, seed = 1) {
  const rng = createRng(hashSeed(`${seed}:spawn`));
  let best = -1;
  let bestScore = -Infinity;
  const tries = Math.min(4000, world.totalTiles);
  for (let i = 0; i < tries; i += 1) {
    const tile = Math.floor(rng() * world.totalTiles);
    if (!canSpawnAt(world, tile)) continue;
    const x = tileX(world, tile);
    const y = tileY(world, tile);
    const fromEdge = Math.min(x, y, world.width - x, world.height - y);
    const score = claimableAround(world, tile) * 2 + fromEdge * 0.1 + rng() * 3;
    if (score > bestScore) {
      bestScore = score;
      best = tile;
    }
  }
  if (best >= 0) return best;
  for (let tile = 0; tile < world.totalTiles; tile += 1) if (canSpawnAt(world, tile)) return tile;
  return -1;
}

function distanceSq(world, a, b) {
  const dx = tileX(world, a) - tileX(world, b);
  const dy = tileY(world, a) - tileY(world, b);
  return dx * dx + dy * dy;
}

/**
 * Picks AI capitals far from the player and from each other. Returns up to
 * `count` distinct claimable tiles.
 */
export function pickAiSpawns(world, humanSpawn, count, seed = 1) {
  const rng = createRng(hashSeed(`${seed}:ai-spawns:${humanSpawn}`));
  const chosen = humanSpawn >= 0 ? [humanSpawn] : [];
  const target = chosen.length + Math.max(0, count);
  const minMin = Math.min(world.width, world.height);
  let minDistance = minMin * 0.3;
  const candidates = [];
  const tries = Math.min(9000, world.totalTiles * 2);
  for (let i = 0; i < tries; i += 1) {
    const tile = Math.floor(rng() * world.totalTiles);
    if (!canSpawnAt(world, tile)) continue;
    let tooClose = false;
    for (const spawn of chosen) {
      if (distanceSq(world, tile, spawn) < minDistance * minDistance) {
        tooClose = true;
        break;
      }
    }
    if (tooClose) continue;
    candidates.push(tile);
  }

  // Greedy farthest-point sampling keeps capitals spread and deterministic.
  while (chosen.length < target && candidates.length) {
    let bestIndex = 0;
    let bestScore = -1;
    for (let i = 0; i < Math.min(candidates.length, 900); i += 1) {
      const tile = candidates[i];
      let nearest = Infinity;
      for (const spawn of chosen) nearest = Math.min(nearest, distanceSq(world, tile, spawn));
      if (nearest > bestScore) {
        bestScore = nearest;
        bestIndex = i;
      }
    }
    chosen.push(candidates.splice(bestIndex, 1)[0]);
  }

  // If the map is crowded, lower the spacing and fill the rest.
  if (chosen.length < target) {
    minDistance = 0;
    for (let tile = 0; tile < world.totalTiles && chosen.length < target; tile += 1) {
      if (!canSpawnAt(world, tile)) continue;
      if (chosen.includes(tile)) continue;
      chosen.push(tile);
    }
  }
  return chosen.slice(humanSpawn >= 0 ? 1 : 0);
}
