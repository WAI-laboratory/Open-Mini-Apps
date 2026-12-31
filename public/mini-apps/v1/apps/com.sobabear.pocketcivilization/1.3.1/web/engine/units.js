/** Units: scouts, warriors and settlers, plus deterministic land combat. */

import { TERRAIN, isLandCode, isForestCode } from './terrain.js';
import { tileCost } from './pathfinding.js';
import {
  activeSettlements, distance, removeHuman, clamp,
} from './entities.js';
import { countBuildings } from './buildings.js';
import { recordEvent } from './history.js';
import { isLead, isPlayer, playerKingdom } from './campaign-state.js';
import { bonus } from './campaign-rules.js';
import {
  isExplored, isVisible, revealAround, refreshVision,
} from './fog.js';
import { siteScore } from './worldgen.js';
import {
  foundSettlement, updatePopulation, assignJobs, setSettlementKingdom,
} from './settlements.js';

export const UNIT_INFO = Object.freeze({
  scout: Object.freeze({ moves: 10, sight: 8, strength: 0, hp: 60, work: 20, cost: Object.freeze({ food: 4, wood: 4 }) }),
  warriors: Object.freeze({ moves: 7, sight: 5, strength: 10, hp: 100, work: 30, cost: Object.freeze({ wood: 6, stone: 2 }) }),
  settlers: Object.freeze({ moves: 6, sight: 5, strength: 0, hp: 60, work: 48, cost: Object.freeze({ food: 16, wood: 10 }), people: 3, minPopulation: 14 }),
});

export const UNIT_TYPES = Object.freeze(Object.keys(UNIT_INFO));
export const UNIT_STANCES = Object.freeze(['ready', 'fortified', 'exploring', 'skipped']);
const ATTACK_RANGE_UNIT = 1.5;
const ATTACK_RANGE_CITY = 3;

/** Moves per turn: Transportation adds one every two levels, some nations add more. */
export function maxMoves(world, unit) {
  const base = UNIT_INFO[unit.type]?.moves || 0;
  if (!isLead(world)) return base;
  return base + Math.floor((kingdomOf(world, unit.kingdomId)?.tech?.transport || 0) / 2) + bonus(world, unit.kingdomId, 'moves');
}

/** City work needed to train a unit. */
export function unitWork(world, kingdomId, type) {
  const work = UNIT_INFO[type].work;
  return type === 'settlers' ? Math.ceil(work / (1 + bonus(world, kingdomId, 'settlers'))) : work;
}

/* ------------------------------------------------------------- helpers */

function kingdomOf(world, id) {
  return world.maps?.kingdoms?.get(id) || (world.kingdoms || []).find((kingdom) => kingdom && kingdom.id === id) || null;
}

function unitById(world, unitId) {
  const id = Number(unitId);
  return (world.units || []).find((unit) => unit && unit.id === id) || null;
}

function inBounds(world, x, y) {
  return x >= 0 && y >= 0 && x < world.size && y < world.size;
}

function tileIndex(world, x, y) {
  return y * world.size + x;
}

function passable(world, x, y) {
  if (!inBounds(world, x, y)) return false;
  return Number.isFinite(tileCost(world.terrain[tileIndex(world, x, y)]));
}

function atWar(world, aId, bId) {
  if (!aId || !bId || aId === bId) return false;
  const a = kingdomOf(world, aId);
  const relation = a?.relations?.[bId];
  return relation?.state === 'war';
}

function unitAt(world, x, y, ignoreId = 0) {
  for (const unit of world.units || []) {
    if (!unit || unit.id === ignoreId) continue;
    if (unit.x === x && unit.y === y) return unit;
  }
  return null;
}

function foreignCityBlocked(world, kingdomId, x, y) {
  for (const settlement of activeSettlements(world)) {
    if (!settlement.kingdomId || settlement.kingdomId === kingdomId) continue;
    if (atWar(world, kingdomId, settlement.kingdomId)) continue;
    if (distance(x + 0.5, y + 0.5, settlement.x, settlement.y) <= 2 + 1e-9) return true;
  }
  return false;
}

function canOccupy(world, kingdomId, x, y, ignoreUnitId = 0) {
  if (!passable(world, x, y)) return false;
  if (unitAt(world, x, y, ignoreUnitId)) return false;
  if (foreignCityBlocked(world, kingdomId, x, y)) return false;
  return true;
}

function stepCost(code, diagonal) {
  return tileCost(code) * (diagonal ? Math.SQRT2 : 1);
}

function neighborAllowed(world, kingdomId, ignoreUnitId, x, y, dx, dy) {
  const nx = x + dx;
  const ny = y + dy;
  if (!inBounds(world, nx, ny)) return false;
  if (!Number.isFinite(tileCost(world.terrain[tileIndex(world, nx, ny)]))) return false;
  // Keep the same no-corner-cutting rule as pathfinding.findPath.
  if (dx && dy) {
    if (!isLandCode(world.terrain[tileIndex(world, x + dx, y)])) return false;
    if (!isLandCode(world.terrain[tileIndex(world, x, y + dy)])) return false;
  }
  if (unitAt(world, nx, ny, ignoreUnitId)) return false;
  if (foreignCityBlocked(world, kingdomId, nx, ny)) return false;
  return true;
}

function rangeOf(unit) {
  return UNIT_INFO[unit.type]?.sight || 5;
}

function revealPathTile(world, unit, x, y) {
  if (!world.explored) return;
  if (!isLead(world)) return;
  if (!isPlayer(world, unit.kingdomId)) return;
  revealAround(world, x, y, rangeOf(unit));
}

function syncPeople(world, unit) {
  if (!unit.people || !unit.people.length) return;
  let index = 0;
  for (const id of unit.people) {
    const human = world.maps?.humans?.get(id) || (world.humans || []).find((candidate) => candidate && candidate.id === id);
    if (!human || !human.alive) continue;
    human.x = unit.x + 0.5 + (index % 3 - 1) * 0.2;
    human.y = unit.y + 0.5 + (index % 2) * 0.16;
    index += 1;
  }
}

function removeUnitFromWorld(world, unit, killPeople = true) {
  if (!unit) return;
  const index = (world.units || []).indexOf(unit);
  if (index >= 0) world.units.splice(index, 1);
  world.maps?.units?.delete(unit.id);
  if (killPeople) {
    for (const id of unit.people || []) {
      const human = world.maps?.humans?.get(id) || (world.humans || []).find((candidate) => candidate && candidate.id === id);
      if (human?.alive) removeHuman(world, human);
    }
  }
  unit.people = [];
}

/* ------------------------------------------------------------- creation */

export function createUnit(world, type, kingdomId, x, y) {
  const info = UNIT_INFO[type];
  if (!info) return null;
  const tx = Math.floor(Number(x));
  const ty = Math.floor(Number(y));
  if (!Number.isFinite(tx) || !Number.isFinite(ty)) return null;
  if (!world.units) world.units = [];
  const unit = {
    id: world.nextId++,
    type,
    kingdomId,
    x: tx,
    y: ty,
    hp: info.hp,
    moves: info.moves,
    goal: null,
    stance: 'ready',
    people: [],
  };
  unit.moves = maxMoves(world, unit);
  world.units.push(unit);
  if (world.maps) {
    if (!world.maps.units) world.maps.units = new Map();
    world.maps.units.set(unit.id, unit);
  }
  return unit;
}

/** Nearest empty passable tile next to a settlement (deterministic). */
export function unitSpawnTile(world, settlement) {
  if (!settlement) return null;
  const cx = Math.floor(settlement.x);
  const cy = Math.floor(settlement.y);
  let best = null;
  let bestDistance = Infinity;
  const maxRadius = 6;
  for (let dy = -maxRadius; dy <= maxRadius; dy += 1) {
    for (let dx = -maxRadius; dx <= maxRadius; dx += 1) {
      if (!dx && !dy) continue;
      const x = cx + dx;
      const y = cy + dy;
      if (!passable(world, x, y)) continue;
      if (unitAt(world, x, y)) continue;
      let occupied = false;
      for (const building of world.buildings || []) {
        if (building.x === x && building.y === y) {
          occupied = true;
          break;
        }
      }
      if (occupied) continue;
      for (const other of activeSettlements(world)) {
        if (Math.floor(other.x) === x && Math.floor(other.y) === y) {
          occupied = true;
          break;
        }
      }
      if (occupied) continue;
      const owner = world.owner?.[tileIndex(world, x, y)] || 0;
      if (owner && settlement.kingdomId && owner !== settlement.kingdomId) continue;
      const d = (x + 0.5 - settlement.x) ** 2 + (y + 0.5 - settlement.y) ** 2;
      if (d < bestDistance - 1e-9 || (Math.abs(d - bestDistance) <= 1e-9 && best && (y < best.y || (y === best.y && x < best.x)))) {
        bestDistance = d;
        best = { x, y };
      }
    }
  }
  return best;
}

/* ----------------------------------------------------------- movement */

function dijkstraReachable(world, unit, maxCost) {
  const size = world.size;
  const count = size * size;
  const sx = clamp(Math.floor(unit.x), 0, size - 1);
  const sy = clamp(Math.floor(unit.y), 0, size - 1);
  const start = sy * size + sx;
  const dist = new Float64Array(count).fill(Infinity);
  const closed = new Uint8Array(count);
  const heap = [];
  const push = (node) => {
    heap.push(node);
    let i = heap.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (heap[p].cost <= node.cost) break;
      heap[i] = heap[p];
      i = p;
    }
    heap[i] = node;
  };
  const pop = () => {
    const first = heap[0];
    const last = heap.pop();
    if (!heap.length) return first;
    let i = 0;
    while (true) {
      const l = i * 2 + 1;
      const r = l + 1;
      if (l >= heap.length) break;
      const c = r < heap.length && heap[r].cost < heap[l].cost ? r : l;
      if (heap[c].cost >= last.cost) break;
      heap[i] = heap[c];
      i = c;
    }
    heap[i] = last;
    return first;
  };
  dist[start] = 0;
  push({ index: start, cost: 0 });
  const reachable = new Map();
  while (heap.length) {
    const node = pop();
    const index = node.index;
    if (closed[index]) continue;
    closed[index] = 1;
    if (index !== start) reachable.set(index, node.cost);
    const x = index % size;
    const y = Math.floor(index / size);
    for (let dy = -1; dy <= 1; dy += 1) {
      for (let dx = -1; dx <= 1; dx += 1) {
        if (!dx && !dy) continue;
        if (!neighborAllowed(world, unit.kingdomId, unit.id, x, y, dx, dy)) continue;
        const nx = x + dx;
        const ny = y + dy;
        const next = ny * size + nx;
        if (closed[next]) continue;
        const cost = node.cost + stepCost(world.terrain[next], Boolean(dx && dy));
        if (cost > maxCost + 1e-9) continue;
        if (cost + 1e-12 < dist[next]) {
          dist[next] = cost;
          push({ index: next, cost });
        }
      }
    }
  }
  return reachable;
}

export function reachableTiles(world, unitId) {
  const unit = unitById(world, unitId);
  if (!unit) return new Map();
  const maxCost = Math.max(0, Number(unit.moves) || 0);
  if (maxCost <= 0) return new Map();
  return dijkstraReachable(world, unit, maxCost);
}

function findUnitPath(world, unit, goalIndex) {
  const size = world.size;
  const count = size * size;
  if (!Number.isInteger(goalIndex) || goalIndex < 0 || goalIndex >= count) return null;
  const sx = clamp(Math.floor(unit.x), 0, size - 1);
  const sy = clamp(Math.floor(unit.y), 0, size - 1);
  const start = sy * size + sx;
  if (start === goalIndex) return [];
  if (!Number.isFinite(tileCost(world.terrain[goalIndex]))) return null;
  const gx = goalIndex % size;
  const gy = Math.floor(goalIndex / size);
  if (unitAt(world, gx, gy, unit.id)) return null;
  if (foreignCityBlocked(world, unit.kingdomId, gx, gy)) return null;

  const gScore = new Float64Array(count).fill(Infinity);
  const came = new Int32Array(count).fill(-1);
  const closed = new Uint8Array(count);
  const heap = [];
  const heuristic = (x, y) => {
    const dx = Math.abs(x - gx);
    const dy = Math.abs(y - gy);
    return (dx + dy) + (Math.SQRT2 - 2) * Math.min(dx, dy);
  };
  const push = (node) => {
    heap.push(node);
    let i = heap.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (heap[p].f <= node.f) break;
      heap[i] = heap[p];
      i = p;
    }
    heap[i] = node;
  };
  const pop = () => {
    const first = heap[0];
    const last = heap.pop();
    if (!heap.length) return first;
    let i = 0;
    while (true) {
      const l = i * 2 + 1;
      const r = l + 1;
      if (l >= heap.length) break;
      const c = r < heap.length && heap[r].f < heap[l].f ? r : l;
      if (heap[c].f >= last.f) break;
      heap[i] = heap[c];
      i = c;
    }
    heap[i] = last;
    return first;
  };
  gScore[start] = 0;
  push({ index: start, f: heuristic(sx, sy) });
  let found = false;
  let expanded = 0;
  const limit = count * 2;
  while (heap.length && expanded < limit) {
    const current = pop();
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
        if (!neighborAllowed(world, unit.kingdomId, unit.id, x, y, dx, dy)) continue;
        const nx = x + dx;
        const ny = y + dy;
        const next = ny * size + nx;
        if (closed[next]) continue;
        const tentative = gScore[index] + stepCost(world.terrain[next], Boolean(dx && dy));
        if (tentative + 1e-12 >= gScore[next]) continue;
        gScore[next] = tentative;
        came[next] = index;
        push({ index: next, f: tentative + heuristic(nx, ny) });
      }
    }
  }
  if (!found) return null;
  const path = [];
  let node = goalIndex;
  let guard = 0;
  while (node !== start && guard < count) {
    path.push(node);
    node = came[node];
    guard += 1;
  }
  if (node !== start) return null;
  path.reverse();
  return path;
}

function pathCost(world, startIndex, path) {
  let cost = 0;
  let prevX = startIndex % world.size;
  let prevY = Math.floor(startIndex / world.size);
  for (const index of path) {
    const x = index % world.size;
    const y = Math.floor(index / world.size);
    const diagonal = x !== prevX && y !== prevY;
    cost += stepCost(world.terrain[index], diagonal);
    prevX = x;
    prevY = y;
  }
  return cost;
}

function validateTargetTile(world, unit, goalIndex) {
  if (!Number.isInteger(goalIndex) || goalIndex < 0 || goalIndex >= world.size * world.size) return 'tile';
  const gx = goalIndex % world.size;
  const gy = Math.floor(goalIndex / world.size);
  if (!Number.isFinite(tileCost(world.terrain[goalIndex]))) return 'water';
  if (unitAt(world, gx, gy, unit.id)) return 'occupied';
  if (foreignCityBlocked(world, unit.kingdomId, gx, gy)) return 'peace';
  return null;
}

export function pathPreview(world, unitId, tileIndexValue) {
  const unit = unitById(world, unitId);
  if (!unit) return null;
  const goal = Number(tileIndexValue);
  if (!Number.isInteger(goal)) return null;
  const reason = validateTargetTile(world, unit, goal);
  if (reason) return null;
  const path = findUnitPath(world, unit, goal);
  if (!path) return null;
  if (path.length === 0) return { path: [], turns: 0 };
  const start = tileIndex(world, Math.floor(unit.x), Math.floor(unit.y));
  const cost = pathCost(world, start, path);
  const turns = Math.max(1, Math.ceil((cost - 1e-9) / (maxMoves(world, unit) || 6)));
  return { path, turns };
}

export function moveUnit(world, unitId, tileIndexValue) {
  const unit = unitById(world, unitId);
  if (!unit) return { ok: false, reason: 'unit', path: [] };
  const goal = Number(tileIndexValue);
  if (!Number.isInteger(goal) || goal < 0 || goal >= world.size * world.size) {
    return { ok: false, reason: 'tile', path: [] };
  }
  const start = tileIndex(world, Math.floor(unit.x), Math.floor(unit.y));
  if (goal === start) {
    unit.goal = null;
    return { ok: true, reason: null, path: [] };
  }
  if (!passable(world, goal % world.size, Math.floor(goal / world.size))) {
    return { ok: false, reason: 'water', path: [] };
  }
  const targetReason = validateTargetTile(world, unit, goal);
  if (targetReason) return { ok: false, reason: targetReason, path: [] };
  const path = findUnitPath(world, unit, goal);
  if (!path) return { ok: false, reason: 'path', path: [] };

  let remaining = Math.max(0, Number(unit.moves) || 0);
  let current = start;
  let currentX = Math.floor(unit.x);
  let currentY = Math.floor(unit.y);
  let traversed = 0;
  for (const next of path) {
    const nx = next % world.size;
    const ny = Math.floor(next / world.size);
    const diagonal = nx !== currentX && ny !== currentY;
    const cost = stepCost(world.terrain[next], diagonal);
    if (cost > remaining + 1e-9) break;
    remaining -= cost;
    current = next;
    currentX = nx;
    currentY = ny;
    unit.x = nx;
    unit.y = ny;
    traversed += 1;
    revealPathTile(world, unit, nx, ny);
  }
  unit.moves = Math.max(0, remaining);
  syncPeople(world, unit);
  if (traversed === path.length) unit.goal = null;
  else unit.goal = goal;
  if (world.explored && isLead(world)) refreshVision(world);
  return { ok: true, reason: null, path };
}

export function setStance(world, unitId, stance) {
  const unit = unitById(world, unitId);
  if (!unit || !UNIT_STANCES.includes(stance)) return false;
  unit.stance = stance;
  return true;
}

/** The city a unit is standing in, when the city belongs to its own nation. */
export function cityOfUnit(world, unit) {
  return activeSettlements(world).find((city) => city.kingdomId === unit.kingdomId
    && Math.abs(unit.x + 0.5 - city.x) <= 1.65 && Math.abs(unit.y + 0.5 - city.y) <= 1.45) || null;
}

/* ---------------------------------------------------------- city sites */

export function citySite(world, x, y) {
  const tx = Math.floor(Number(x));
  const ty = Math.floor(Number(y));
  if (!Number.isFinite(tx) || !Number.isFinite(ty) || !inBounds(world, tx, ty)) {
    return { ok: false, reason: 'water', score: -100 };
  }
  const index = tileIndex(world, tx, ty);
  const code = world.terrain[index];
  if (!isLandCode(code)) return { ok: false, reason: 'water', score: -100 };
  if (code === TERRAIN.MOUNTAIN || code === TERRAIN.SNOW || code === TERRAIN.VOLCANIC) {
    return { ok: false, reason: 'mountain', score: -100 };
  }
  if (world.claim?.[index] || world.owner?.[index]) {
    const player = playerKingdom(world);
    if (player && (world.owner?.[index] === player.id
      || activeSettlements(world).some((settlement) => settlement.id === world.claim?.[index]
        && settlement.kingdomId === player.id))) {
      return { ok: false, reason: 'own', score: -100 };
    }
    return { ok: false, reason: 'owned', score: -100 };
  }
  for (const settlement of activeSettlements(world)) {
    if (distance(tx + 0.5, ty + 0.5, settlement.x, settlement.y) < 9 - 1e-9) {
      return { ok: false, reason: 'tooClose', score: -100 };
    }
  }
  return { ok: true, reason: null, score: siteScore(world, index) };
}

function landComponent(world, startX, startY) {
  const size = world.size;
  const count = size * size;
  const reachable = new Uint8Array(count);
  if (!passable(world, startX, startY)) return reachable;
  const queue = [tileIndex(world, startX, startY)];
  reachable[queue[0]] = 1;
  for (let head = 0; head < queue.length; head += 1) {
    const index = queue[head];
    const x = index % size;
    const y = Math.floor(index / size);
    for (let dy = -1; dy <= 1; dy += 1) {
      for (let dx = -1; dx <= 1; dx += 1) {
        if (!dx && !dy) continue;
        const nx = x + dx;
        const ny = y + dy;
        if (!passable(world, nx, ny)) continue;
        if (dx && dy) {
          if (!passable(world, x + dx, y) || !passable(world, x, y + dy)) continue;
        }
        const next = ny * size + nx;
        if (reachable[next]) continue;
        reachable[next] = 1;
        queue.push(next);
      }
    }
  }
  return reachable;
}

function hasForestNear(world, x, y, radius = 3) {
  for (let dy = -radius; dy <= radius; dy += 1) {
    for (let dx = -radius; dx <= radius; dx += 1) {
      const nx = x + dx;
      const ny = y + dy;
      if (!inBounds(world, nx, ny)) continue;
      if (isForestCode(world.terrain[tileIndex(world, nx, ny)])) return true;
    }
  }
  return false;
}

function scanSites(world, originX, originY, radius, count, stopAtFirst = false) {
  const ox = Math.floor(originX);
  const oy = Math.floor(originY);
  const component = landComponent(world, ox, oy);
  const found = [];
  const r2 = radius * radius;
  for (let dy = -radius; dy <= radius; dy += 1) {
    for (let dx = -radius; dx <= radius; dx += 1) {
      if (dx * dx + dy * dy > r2) continue;
      const x = ox + dx;
      const y = oy + dy;
      if (!inBounds(world, x, y)) continue;
      if (!isExplored(world, x, y)) continue;
      if (!component[tileIndex(world, x, y)]) continue;
      const site = citySite(world, x, y);
      if (!site.ok) continue;
      const bonus = hasForestNear(world, x, y, 3) ? 500 : 0;
      found.push({ x, y, score: site.score + bonus });
      if (stopAtFirst) return found;
    }
  }
  found.sort((a, b) => b.score - a.score || a.y - b.y || a.x - b.x);
  return found.slice(0, count);
}

export function suggestedSites(world, unitId, count = 3) {
  const unit = unitById(world, unitId);
  if (!unit) return [];
  const limit = Math.max(0, Math.floor(count));
  if (!limit) return [];
  return scanSites(world, unit.x, unit.y, 24, limit);
}

/** True when a city could send a settler somewhere legal nearby. */
export function hasSuggestedSite(world, x, y, radius = 24) {
  return scanSites(world, x, y, radius, 1, true).length > 0;
}

/**
 * Counts legal city sites on the same walkable land component as a point.
 * Fog and exploration are ignored so campaign starts can be checked before
 * the first turn. Stops once `limit` sites are found.
 */
export function countReachableCitySites(world, originX, originY, limit = 2) {
  const wanted = Math.max(1, Math.floor(Number(limit) || 1));
  const component = landComponent(world, Math.floor(originX), Math.floor(originY));
  let count = 0;
  for (let index = 0; index < component.length; index += 1) {
    if (!component[index]) continue;
    const x = index % world.size;
    const y = Math.floor(index / world.size);
    if (!citySite(world, x, y).ok) continue;
    count += 1;
    if (count >= wanted) return count;
  }
  return count;
}

export function foundCity(world, unitId) {
  const unit = unitById(world, unitId);
  if (!unit) return { ok: false, reason: 'unit', settlementId: null };
  if (unit.type !== 'settlers') return { ok: false, reason: 'unit', settlementId: null };
  const site = citySite(world, unit.x, unit.y);
  if (!site.ok) return { ok: false, reason: site.reason, settlementId: null };
  const people = [];
  for (const id of unit.people || []) {
    const human = world.maps?.humans?.get(id) || (world.humans || []).find((candidate) => candidate && candidate.id === id);
    if (human?.alive) people.push(human);
  }
  if (!people.length) return { ok: false, reason: 'people', settlementId: null };
  for (const human of people) {
    human.unitId = 0;
  }
  const settlement = foundSettlement(world, {
    x: unit.x + 0.5,
    y: unit.y + 0.5,
    founders: people,
    kingdomId: unit.kingdomId,
    resources: { food: 12, wood: 10 },
    starter: ['farm'],
  });
  if (!settlement) return { ok: false, reason: 'site', settlementId: null };
  const kingdomId = unit.kingdomId;
  unit.people = [];
  removeUnitFromWorld(world, unit, false);
  if (world.explored && isLead(world) && isPlayer(world, kingdomId)) {
    refreshVision(world);
  }
  return { ok: true, reason: null, settlementId: settlement.id };
}

/* -------------------------------------------------------------- combat */

function unitPower(world, unit, fortified) {
  const info = UNIT_INFO[unit.type];
  if (!info) return 0;
  const kingdom = kingdomOf(world, unit.kingdomId);
  const military = kingdom?.tech?.military || 0;
  const hpFactor = info.hp > 0 ? clamp(unit.hp / info.hp, 0, 1) : 0;
  let power = info.strength * (1 + 0.12 * military) * (0.5 + 0.5 * hpFactor)
    * (1 + bonus(world, unit.kingdomId, 'strength'));
  if (fortified && unit.stance === 'fortified') power *= 1.25;
  return power;
}

export function cityDefense(world, settlement) {
  if (!settlement) return 0;
  let garrison = 0;
  for (const other of world?.units || []) {
    if (!other || other.kingdomId !== settlement.kingdomId || other.type !== 'warriors') continue;
    if (Math.hypot(other.x + 0.5 - settlement.x, other.y + 0.5 - settlement.y) <= 3.5) garrison += 1;
  }
  garrison = Math.min(4, garrison);
  return (1 + bonus(world, settlement.kingdomId, 'defense')) * (12
    + (settlement.soldiers || 0) * 2
    + garrison * 18
    + countBuildings(world, settlement, 'watchtower') * 5
    + countBuildings(world, settlement, 'barracks') * 4
    + countBuildings(world, settlement, 'castle') * 14);
}

function tileDistanceToSettlement(unit, settlement) {
  return distance(unit.x + 0.5, unit.y + 0.5, settlement.x, settlement.y);
}

function targetInfo(world, unit, target) {
  if (!target || typeof target !== 'object') return { reason: 'target' };
  if (target.type === 'unit') {
    const other = unitById(world, target.id);
    if (!other || other.id === unit.id) return { reason: 'target' };
    if (other.kingdomId === unit.kingdomId) return { reason: 'target' };
    if (!atWar(world, unit.kingdomId, other.kingdomId)) return { reason: 'peace' };
    if (distance(unit.x + 0.5, unit.y + 0.5, other.x + 0.5, other.y + 0.5) > ATTACK_RANGE_UNIT + 1e-9) {
      return { reason: 'range' };
    }
    if (!isVisible(world, other.x, other.y)) return { reason: 'hidden' };
    return { kind: 'unit', target: other };
  }
  if (target.type === 'settlement') {
    const settlement = world.maps?.settlements?.get(target.id)
      || (world.settlements || []).find((candidate) => candidate && candidate.id === target.id);
    if (!settlement || !settlement.alive) return { reason: 'target' };
    if (!settlement.kingdomId || settlement.kingdomId === unit.kingdomId) return { reason: 'target' };
    if (!atWar(world, unit.kingdomId, settlement.kingdomId)) return { reason: 'peace' };
    if (tileDistanceToSettlement(unit, settlement) > ATTACK_RANGE_CITY + 1e-9) return { reason: 'range' };
    if (!isExplored(world, settlement.x, settlement.y)) return { reason: 'hidden' };
    return { kind: 'settlement', target: settlement };
  }
  return { reason: 'target' };
}

export function attackPreview(world, unitId, target) {
  const unit = unitById(world, unitId);
  if (!unit) return null;
  const info = targetInfo(world, unit, target);
  if (!info.kind) return null;
  if (info.kind === 'unit') {
    const defender = info.target;
    const attack = Math.max(unitPower(world, unit, false), 0.001);
    const defense = Math.max(unitPower(world, defender, true), 0.001);
    const damageToTarget = clamp(Math.round(30 * attack / defense), 8, 60);
    const damageToUnit = clamp(Math.round((30 * defense / attack) * 0.7), 8, 60);
    return { damageToTarget, damageToUnit, captures: false };
  }
  const settlement = info.target;
  const defense = Math.max(cityDefense(world, settlement), 0.001);
  const attack = Math.max(unitPower(world, unit, false), 0.001);
  const damageToTarget = clamp(Math.round(30 * attack / defense), 8, 60);
  const damageToUnit = clamp(Math.round((30 * defense / attack) * 0.7), 8, 60);
  const captures = (settlement.siege || 0) + damageToTarget >= 100;
  return { damageToTarget, damageToUnit, captures };
}

export function attackTargets(world, unitId) {
  const unit = unitById(world, unitId);
  if (!unit) return [];
  const targets = [];
  for (const other of world.units || []) {
    if (!other || other.id === unit.id) continue;
    if (other.kingdomId === unit.kingdomId) continue;
    if (!atWar(world, unit.kingdomId, other.kingdomId)) continue;
    if (distance(unit.x + 0.5, unit.y + 0.5, other.x + 0.5, other.y + 0.5) > ATTACK_RANGE_UNIT + 1e-9) continue;
    if (!isVisible(world, other.x, other.y)) continue;
    targets.push({ type: 'unit', id: other.id });
  }
  for (const settlement of activeSettlements(world)) {
    if (!settlement.kingdomId || settlement.kingdomId === unit.kingdomId) continue;
    if (!atWar(world, unit.kingdomId, settlement.kingdomId)) continue;
    if (tileDistanceToSettlement(unit, settlement) > ATTACK_RANGE_CITY + 1e-9) continue;
    if (!isExplored(world, settlement.x, settlement.y)) continue;
    targets.push({ type: 'settlement', id: settlement.id });
  }
  return targets;
}

function markFought(world, unit) {
  if (!world._unitFought) world._unitFought = new Set();
  world._unitFought.add(unit.id);
}

function markSiegeAttacked(world, settlement) {
  if (!world._siegeAttacked) world._siegeAttacked = new Set();
  world._siegeAttacked.add(settlement.id);
}

export function attack(world, unitId, target) {
  const fail = (reason) => ({ ok: false, reason, damageToTarget: 0, damageToUnit: 0, captured: false, killed: false });
  const unit = unitById(world, unitId);
  if (!unit) return fail('unit');
  const info = targetInfo(world, unit, target);
  if (!info.kind) return fail(info.reason || 'target');
  const preview = attackPreview(world, unitId, target);
  if (!preview) return fail(info.reason || 'target');
  unit.moves = 0;
  unit.goal = null;
  markFought(world, unit);
  let captured = false;
  let killed = false;
  if (info.kind === 'unit') {
    const defender = info.target;
    defender.hp = Math.max(0, defender.hp - preview.damageToTarget);
    markFought(world, defender);
    if (defender.hp <= 0) {
      killed = true;
      removeUnitFromWorld(world, defender, true);
    }
    unit.hp = Math.max(0, unit.hp - preview.damageToUnit);
    if (unit.hp <= 0) removeUnitFromWorld(world, unit, true);
  } else {
    const settlement = info.target;
    const attackerKingdomForNotice = kingdomOf(world, unit.kingdomId);
    if (isLead(world) && isPlayer(world, settlement.kingdomId) && !isPlayer(world, unit.kingdomId)) {
      if (!world._underAttackNotified) world._underAttackNotified = new Set();
      if (!world._underAttackNotified.has(settlement.id)) {
        world._underAttackNotified.add(settlement.id);
        recordEvent(world, {
          key: 'underAttack',
          category: 'war',
          params: { settlement: settlement.name, kingdom: attackerKingdomForNotice?.name || '' },
          severity: 3,
          settlementId: settlement.id,
          kingdomId: settlement.kingdomId,
          x: settlement.x,
          y: settlement.y,
        });
      }
    }
    settlement.siege = Math.min(100, Math.max(0, (settlement.siege || 0) + preview.damageToTarget));
    markSiegeAttacked(world, settlement);
    if (settlement.siege >= 100) {
      const attackerKingdom = kingdomOf(world, unit.kingdomId);
      const defenderKingdom = kingdomOf(world, settlement.kingdomId);
      if (attackerKingdom) {
        settlement.siege = 0;
        setSettlementKingdom(world, settlement, attackerKingdom);
        settlement.capital = false;
        captured = true;
        recordEvent(world, {
          key: 'captured',
          category: 'war',
          params: { settlement: settlement.name, winner: attackerKingdom.name, loser: defenderKingdom?.name || '' },
          severity: 3,
          settlementId: settlement.id,
          kingdomId: attackerKingdom.id,
          x: settlement.x,
          y: settlement.y,
        });
      }
    }
    unit.hp = Math.max(0, unit.hp - preview.damageToUnit);
    if (unit.hp <= 0) removeUnitFromWorld(world, unit, true);
  }
  return {
    ok: true,
    reason: null,
    damageToTarget: preview.damageToTarget,
    damageToUnit: preview.damageToUnit,
    captured,
    killed,
  };
}

/* --------------------------------------------------------- unit orders */

export function canExplore(world, unitId) {
  const unit = unitById(world, unitId);
  if (!unit) return false;
  if (!world.explored) return false;
  return exploreTarget(world, unit) >= 0;
}

/** True when land connected to this kingdom still has unexplored tiles. */
export function hasUnexploredLand(world, kingdomId) {
  if (!world?.explored) return false;
  const size = world.size;
  const count = size * size;
  const seen = new Uint8Array(count);
  const queue = [];
  const add = (x, y) => {
    const tx = Math.floor(Number(x));
    const ty = Math.floor(Number(y));
    if (!inBounds(world, tx, ty)) return;
    const index = tileIndex(world, tx, ty);
    if (seen[index] || !passable(world, tx, ty)) return;
    seen[index] = 1;
    queue.push(index);
  };
  for (const settlement of world.settlements || []) {
    if (settlement && settlement.alive && settlement.kingdomId === kingdomId) add(settlement.x, settlement.y);
  }
  for (const unit of world.units || []) {
    if (unit && unit.kingdomId === kingdomId) add(unit.x, unit.y);
  }
  for (let head = 0; head < queue.length; head += 1) {
    const index = queue[head];
    if (!world.explored[index]) return true;
    const x = index % size;
    const y = Math.floor(index / size);
    for (let dy = -1; dy <= 1; dy += 1) {
      for (let dx = -1; dx <= 1; dx += 1) {
        if (!dx && !dy) continue;
        const nx = x + dx;
        const ny = y + dy;
        if (!passable(world, nx, ny)) continue;
        if (dx && dy && (!passable(world, x + dx, y) || !passable(world, x, y + dy))) continue;
        add(nx, ny);
      }
    }
  }
  return false;
}

function componentNeighbors(world, unit, x, y) {
  const size = world.size;
  const out = [];
  for (let dy = -1; dy <= 1; dy += 1) {
    for (let dx = -1; dx <= 1; dx += 1) {
      if (!dx && !dy) continue;
      const nx = x + dx;
      const ny = y + dy;
      if (!passable(world, nx, ny)) continue;
      if (dx && dy) {
        if (!isLandCode(world.terrain[tileIndex(world, x + dx, y)])) continue;
        if (!isLandCode(world.terrain[tileIndex(world, x, y + dy)])) continue;
      }
      if (foreignCityBlocked(world, unit.kingdomId, nx, ny)) continue;
      out.push(ny * size + nx);
    }
  }
  return out;
}

function exploreTarget(world, unit) {
  const size = world.size;
  const count = size * size;
  const startX = clamp(Math.floor(unit.x), 0, size - 1);
  const startY = clamp(Math.floor(unit.y), 0, size - 1);
  const start = startY * size + startX;
  const depth = new Int32Array(count).fill(-1);
  const unknownPath = new Int16Array(count);
  const queue = [start];
  depth[start] = 0;
  let nearest = -1;
  let nearestDepth = Infinity;
  for (let head = 0; head < queue.length; head += 1) {
    const index = queue[head];
    const d = depth[index];
    if (!world.explored[index] && d < nearestDepth) {
      nearest = index;
      nearestDepth = d;
    }
    const x = index % size;
    const y = Math.floor(index / size);
    for (const next of componentNeighbors(world, unit, x, y)) {
      if (depth[next] !== -1) continue;
      depth[next] = d + 1;
      unknownPath[next] = unknownPath[index] + (world.explored[next] ? 0 : 1);
      queue.push(next);
    }
  }
  if (nearest < 0) return -1;
  const sight = UNIT_INFO[unit.type]?.sight || 5;
  const r2 = sight * sight;
  let best = nearest;
  let bestValue = -Infinity;
  const limit = Math.max(nearestDepth + 22, 34);
  for (const index of queue) {
    if (world.explored[index]) continue;
    const d = depth[index];
    if (d > limit) continue;
    const x = index % size;
    const y = Math.floor(index / size);
    let gain = 0;
    for (let dy = -sight; dy <= sight; dy += 1) {
      const ny = y + dy;
      if (ny < 0 || ny >= size) continue;
      for (let dx = -sight; dx <= sight; dx += 1) {
        if (dx * dx + dy * dy > r2) continue;
        const nx = x + dx;
        if (nx < 0 || nx >= size) continue;
        const ni = ny * size + nx;
        if (world.explored[ni]) continue;
        if (!Number.isFinite(tileCost(world.terrain[ni]))) continue;
        gain += 1;
      }
    }
    const value = (gain + unknownPath[index] * 1.5) / (d + 2) - d * 0.1;
    if (value > bestValue + 1e-9) {
      bestValue = value;
      best = index;
    }
  }
  return best;
}

function rememberExploreDirection(world, unit, target) {
  const tx = target % world.size;
  const ty = Math.floor(target / world.size);
  const dx = Math.sign(tx - Math.floor(unit.x));
  const dy = Math.sign(ty - Math.floor(unit.y));
  if (!dx && !dy) return;
  if (!world._unitExploreDir) world._unitExploreDir = new Map();
  world._unitExploreDir.set(unit.id, [dx, dy]);
}

function clearBlockedGoal(world, unit, reason) {
  if (reason === 'path' || reason === 'occupied' || reason === 'peace' || reason === 'water' || reason === 'tile') {
    unit.goal = null;
    unit.stance = 'ready';
  }
}

function advancePlayerUnit(world, unit) {
  if (unit.goal != null) {
    const result = moveUnit(world, unit.id, unit.goal);
    if (!result.ok) clearBlockedGoal(world, unit, result.reason);
  }
  if (unit.stance === 'exploring') {
    let guard = 0;
    while (unit.stance === 'exploring' && unit.goal == null && guard < 6) {
      guard += 1;
      const target = exploreTarget(world, unit);
      if (target < 0) {
        unit.stance = 'fortified';
        recordEvent(world, {
          key: 'exploreDone',
          category: 'world',
          params: { unit: unit.type },
          severity: 1,
          kingdomId: unit.kingdomId,
          settlementId: 0,
          x: unit.x,
          y: unit.y,
        });
        break;
      }
      rememberExploreDirection(world, unit, target);
      const result = moveUnit(world, unit.id, target);
      if (!result.ok) {
        unit.stance = 'ready';
        break;
      }
      if (result.path.length === 0) {
        // Already on the frontier tile; reveal it and continue searching.
        revealPathTile(world, unit, unit.x, unit.y);
        continue;
      }
      if (unit.goal == null && unit.moves > 1e-6) continue;
    }
  }
}

function spawnRivalWarriors(world) {
  if (!isLead(world)) return 0;
  const campaign = world.campaign;
  if (!campaign || campaign.turn % 5 !== 0) return 0;
  const player = playerKingdom(world);
  if (!player) return 0;
  let spawned = 0;
  const playerCities = activeSettlements(world).filter((settlement) => settlement.kingdomId === player.id);
  if (!playerCities.length) return 0;
  for (const rival of world.kingdoms || []) {
    if (!rival || !rival.active || rival.id === player.id) continue;
    if (!atWar(world, rival.id, player.id)) continue;
    const warriors = (world.units || []).filter((unit) => unit && unit.kingdomId === rival.id && unit.type === 'warriors');
    if (warriors.length >= 3) continue;
    let home = null;
    let bestDistance = Infinity;
    for (const settlement of activeSettlements(world)) {
      if (settlement.kingdomId !== rival.id) continue;
      for (const city of playerCities) {
        const d = distance(settlement.x, settlement.y, city.x, city.y);
        if (d < bestDistance) {
          bestDistance = d;
          home = settlement;
        }
      }
    }
    if (!home) continue;
    const tile = unitSpawnTile(world, home);
    if (!tile) continue;
    if (createUnit(world, 'warriors', rival.id, tile.x, tile.y)) spawned += 1;
  }
  return spawned;
}

function blockingUnit(world, unit, playerId) {
  let best = null;
  let bestDistance = Infinity;
  for (const other of world.units || []) {
    if (!other || other.id === unit.id || other.kingdomId !== playerId) continue;
    const d = distance(unit.x + 0.5, unit.y + 0.5, other.x + 0.5, other.y + 0.5);
    if (d > ATTACK_RANGE_UNIT + 1e-9) continue;
    if (!isVisible(world, other.x, other.y)) continue;
    if (d < bestDistance - 1e-9 || (Math.abs(d - bestDistance) <= 1e-9 && best && other.id < best.id)) {
      best = other;
      bestDistance = d;
    }
  }
  return best;
}

function rivalAttackGoal(world, unit, city) {
  const size = world.size;
  const cx = Math.floor(city.x);
  const cy = Math.floor(city.y);
  const candidates = [];
  for (let dy = -3; dy <= 3; dy += 1) {
    for (let dx = -3; dx <= 3; dx += 1) {
      const x = cx + dx;
      const y = cy + dy;
      if (!passable(world, x, y)) continue;
      if (distance(x + 0.5, y + 0.5, city.x, city.y) > ATTACK_RANGE_CITY + 1e-9) continue;
      const d = Math.hypot(x - unit.x, y - unit.y);
      candidates.push({ x, y, index: y * size + x, d });
    }
  }
  candidates.sort((a, b) => a.d - b.d || a.y - b.y || a.x - b.x);
  for (const candidate of candidates) {
    if (unitAt(world, candidate.x, candidate.y, unit.id)) continue;
    if (pathPreview(world, unit.id, candidate.index)) return candidate.index;
  }
  return -1;
}

function runRivalAi(world, unit) {
  if (!isLead(world)) return;
  const player = playerKingdom(world);
  if (!player) return;
  if (!atWar(world, unit.kingdomId, player.id)) {
    if (unit.goal != null) {
      const result = moveUnit(world, unit.id, unit.goal);
      if (!result.ok) clearBlockedGoal(world, unit, result.reason);
    }
    return;
  }
  const cities = activeSettlements(world).filter((settlement) => settlement.kingdomId === player.id);
  if (!cities.length) return;
  const blocker = blockingUnit(world, unit, player.id);
  if (blocker) {
    if (unit.moves > 0) attack(world, unit.id, { type: 'unit', id: blocker.id });
    return;
  }
  let target = null;
  let best = Infinity;
  for (const city of cities) {
    const d = tileDistanceToSettlement(unit, city);
    if (d < best) {
      best = d;
      target = city;
    }
  }
  if (!target) return;
  if (best <= ATTACK_RANGE_CITY + 1e-9) {
    if (unit.moves > 0) attack(world, unit.id, { type: 'settlement', id: target.id });
    return;
  }
  if (unit.moves <= 0) return;
  // Walk to a reachable tile within attack range of the city; the city center
  // itself may be occupied by a defending unit.
  const goal = rivalAttackGoal(world, unit, target);
  if (goal < 0) {
    unit.goal = null;
    unit.stance = 'ready';
    return;
  }
  const result = moveUnit(world, unit.id, goal);
  if (!result.ok) {
    unit.goal = null;
    unit.stance = 'ready';
    return;
  }
  if (tileDistanceToSettlement(unit, target) <= ATTACK_RANGE_CITY + 1e-9) {
    attack(world, unit.id, { type: 'settlement', id: target.id });
  }
}

export function unitsTurn(world) {
  if (!world || !Array.isArray(world.units)) return;
  if (!world._unitFought) world._unitFought = new Set();
  if (!world._siegeAttacked) world._siegeAttacked = new Set();
  world._underAttackNotified = new Set();
  spawnRivalWarriors(world);
  const units = [...world.units];
  for (const unit of units) {
    const info = UNIT_INFO[unit.type];
    if (!info) continue;
    unit.moves = maxMoves(world, unit);
    if (unit.stance === 'skipped') {
      unit.stance = 'ready';
      continue;
    }
    if (isPlayer(world, unit.kingdomId)) {
      if (isLead(world)) advancePlayerUnit(world, unit);
      else if (unit.goal != null) {
        const result = moveUnit(world, unit.id, unit.goal);
        if (!result.ok) clearBlockedGoal(world, unit, result.reason);
      }
    } else if (isLead(world)) {
      runRivalAi(world, unit);
    }
  }
  for (const unit of [...(world.units || [])]) {
    const info = UNIT_INFO[unit.type];
    if (!info) continue;
    if (world._unitFought.has(unit.id)) continue;
    const index = tileIndex(world, Math.floor(unit.x), Math.floor(unit.y));
    const inTerritory = unit.kingdomId && world.owner?.[index] === unit.kingdomId;
    unit.hp = Math.min(info.hp, unit.hp + (inTerritory ? 20 : 10));
  }
  world._unitFought.clear();
  for (const settlement of world.settlements || []) {
    if (!settlement) continue;
    if ((settlement.siege || 0) > 0 && !world._siegeAttacked.has(settlement.id)) {
      settlement.siege = Math.max(0, settlement.siege - 10);
    }
  }
  world._siegeAttacked.clear();
  if (world.explored && isLead(world)) refreshVision(world);
}
