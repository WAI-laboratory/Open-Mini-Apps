/**
 * Local A* over the tile grid. Agents only path to places they can see or that
 * their settlement knows about, and every search is capped so a crowded world
 * cannot stall the frame. Successful routes are cached for a short while.
 */

import { TERRAIN, isLandCode } from './terrain.js';

const CACHE_SIZE = 320;

const COST = new Float32Array(12);
COST[TERRAIN.DEEP_OCEAN] = Infinity;
COST[TERRAIN.SHALLOW] = Infinity;
COST[TERRAIN.BEACH] = 1.05;
COST[TERRAIN.GRASS] = 1;
COST[TERRAIN.FOREST] = 1.28;
COST[TERRAIN.JUNGLE] = 1.48;
COST[TERRAIN.MOUNTAIN] = 2.2;
COST[TERRAIN.DESERT] = 1.25;
COST[TERRAIN.SNOW] = 1.55;
COST[TERRAIN.SWAMP] = 1.65;
COST[TERRAIN.RIVER] = 1.7;
COST[TERRAIN.VOLCANIC] = 2.6;

/** Terrain movement cost used by unit paths and by findPath. */
export function tileCost(code) {
  return COST[code] ?? 2;
}

function heapPush(heap, node) {
  heap.push(node);
  let index = heap.length - 1;
  while (index > 0) {
    const parent = (index - 1) >> 1;
    if (heap[parent].f <= node.f) break;
    heap[index] = heap[parent];
    index = parent;
  }
  heap[index] = node;
}

function heapPop(heap) {
  const first = heap[0];
  const last = heap.pop();
  if (!heap.length) return first;
  let index = 0;
  while (true) {
    const left = index * 2 + 1;
    const right = left + 1;
    if (left >= heap.length) break;
    const child = right < heap.length && heap[right].f < heap[left].f ? right : left;
    if (heap[child].f >= last.f) break;
    heap[index] = heap[child];
    index = child;
  }
  heap[index] = last;
  return first;
}

export function ensurePathCache(world) {
  if (!world.pathCache) world.pathCache = { revision: -1, map: new Map() };
  return world.pathCache;
}

export function clearPathCache(world) {
  if (world.pathCache) world.pathCache.map.clear();
}

function cacheGet(cache, key) {
  const value = cache.map.get(key);
  if (value !== undefined) {
    // Refresh LRU position.
    cache.map.delete(key);
    cache.map.set(key, value);
  }
  return value;
}

function cacheSet(cache, key, value) {
  cache.map.set(key, value);
  while (cache.map.size > CACHE_SIZE) cache.map.delete(cache.map.keys().next().value);
}

function heuristic(ax, ay, bx, by) {
  const dx = Math.abs(ax - bx);
  const dy = Math.abs(ay - by);
  return (dx + dy) + (Math.SQRT2 - 2) * Math.min(dx, dy);
}

/**
 * @returns {number[]|null} tile indexes from the tile after start to goal.
 * @param {{limit?: number}} [options]
 */
export function findPath(world, startIndex, goalIndex, options = {}) {
  const size = world.size;
  if (startIndex === goalIndex) return [];
  if (startIndex < 0 || goalIndex < 0 || startIndex >= size * size || goalIndex >= size * size) return null;
  if (!isLandCode(world.terrain[goalIndex]) || !isLandCode(world.terrain[startIndex])) return null;
  const cache = ensurePathCache(world);
  if (cache.revision !== world.revision.terrain) {
    cache.revision = world.revision.terrain;
    cache.map.clear();
  }
  const key = `${startIndex}>${goalIndex}`;
  const cached = cacheGet(cache, key);
  if (cached !== undefined) return cached === null ? null : cached;

  const limit = options.limit || 320;
  const sx = startIndex % size;
  const sy = Math.floor(startIndex / size);
  const gx = goalIndex % size;
  const gy = Math.floor(goalIndex / size);

  const open = [];
  const gScore = new Float32Array(size * size).fill(Infinity);
  const cameFrom = new Int32Array(size * size).fill(-1);
  const closed = new Uint8Array(size * size);
  gScore[startIndex] = 0;
  heapPush(open, { index: startIndex, f: heuristic(sx, sy, gx, gy) });
  let expanded = 0;
  let found = false;

  while (open.length && expanded < limit) {
    const current = heapPop(open);
    const index = current.index;
    if (closed[index]) continue;
    closed[index] = 1;
    expanded += 1;
    if (index === goalIndex) {
      found = true;
      break;
    }
    const x = index % size;
    const y = Math.floor(index / size);
    for (let dy = -1; dy <= 1; dy += 1) {
      for (let dx = -1; dx <= 1; dx += 1) {
        if (!dx && !dy) continue;
        const nx = x + dx;
        const ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= size || ny >= size) continue;
        const next = ny * size + nx;
        const code = world.terrain[next];
        const step = COST[code] ?? 2;
        if (!Number.isFinite(step)) continue;
        // No corner cutting across blocked water.
        if (dx && dy) {
          if (!isLandCode(world.terrain[y * size + nx]) || !isLandCode(world.terrain[ny * size + x])) continue;
        }
        const tentative = gScore[index] + step * (dx && dy ? Math.SQRT2 : 1);
        if (tentative >= gScore[next]) continue;
        gScore[next] = tentative;
        cameFrom[next] = index;
        heapPush(open, { index: next, f: tentative + heuristic(nx, ny, gx, gy) });
      }
    }
  }

  let path = null;
  if (found) {
    path = [];
    let node = goalIndex;
    let guard = 0;
    while (node !== startIndex && guard < size * size) {
      path.push(node);
      node = cameFrom[node];
      guard += 1;
    }
    if (node !== startIndex) path = null;
    else path.reverse();
  }
  cacheSet(cache, key, path);
  return path;
}

/** Walks in a straight line as far as terrain allows; used as a cheap fallback. */
export function directStep(world, startIndex, goalIndex) {
  const size = world.size;
  const sx = startIndex % size;
  const sy = Math.floor(startIndex / size);
  const gx = goalIndex % size;
  const gy = Math.floor(goalIndex / size);
  let best = -1;
  let bestDistance = (sx - gx) ** 2 + (sy - gy) ** 2;
  for (let dy = -1; dy <= 1; dy += 1) {
    for (let dx = -1; dx <= 1; dx += 1) {
      if (!dx && !dy) continue;
      const nx = sx + dx;
      const ny = sy + dy;
      if (nx < 0 || ny < 0 || nx >= size || ny >= size) continue;
      const next = ny * size + nx;
      if (!isLandCode(world.terrain[next])) continue;
      const distance = (nx - gx) ** 2 + (ny - gy) ** 2;
      if (distance < bestDistance) {
        bestDistance = distance;
        best = next;
      }
    }
  }
  return best;
}
