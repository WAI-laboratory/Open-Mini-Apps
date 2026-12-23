/**
 * God powers. Terrain edits are undoable strokes; life, weather and civilization
 * powers change the running simulation and return a message for the UI.
 */

import {
  TERRAIN, MAX_HUMANS, MAX_ANIMALS, isLandCode, isWaterCode, nearestLand,
} from './terrain.js';
import {
  ANIMAL_INFO, createAnimal, createHuman, removeAnimal, removeBuilding,
  removeHuman, distance, clamp,
} from './entities.js';
import { applyDisaster } from './disasters.js';
import { closeAllWars, encourageAlliances } from './diplomacy.js';
import { nearestKingdom, triggerRebellion } from './kingdoms.js';
import { discoverTechnology, totalTech } from './technology.js';
import { addBuildingInstantly, abandonSettlement, foundSettlement, joinSettlement } from './settlements.js';
import { recordEvent } from './history.js';
import { clearPathCache } from './pathfinding.js';
import { refreshWaterDistance } from './worldgen.js';

const MAX_UNDO = 14;
const TERRAIN_FIELDS = ['terrain', 'elevation', 'temperature', 'moisture', 'fertility', 'vegetation', 'ore', 'roads'];

const TERRAIN_POWERS = new Set([
  'raise', 'lower', 'ocean', 'river', 'mountain', 'grass', 'forest', 'desert', 'freeze',
]);

const POWER_LABELS = {
  raise: 'Raise land',
  lower: 'Lower land',
  ocean: 'Create ocean',
  river: 'Create river',
  mountain: 'Raise mountains',
  grass: 'Paint grassland',
  forest: 'Grow forest',
  desert: 'Create desert',
  freeze: 'Freeze terrain',
  humans: 'Spawn humans',
  animals: 'Spawn animals',
  trees: 'Plant trees',
  vegetation: 'Spread vegetation',
  settlement: 'Introduce settlement',
  rain: 'Rain',
  snow: 'Snow',
  drought: 'Drought',
  lightning: 'Lightning',
  wildfire: 'Wildfire',
  flood: 'Flood',
  earthquake: 'Earthquake',
  meteor: 'Meteor',
  volcano: 'Volcanic eruption',
  bless: 'Bless settlement',
  fertility: 'Increase fertility',
  gift: 'Provide resources',
  peace: 'Establish peace',
  alliance: 'Encourage alliance',
  rebellion: 'Trigger rebellion',
  migration: 'Encourage migration',
  technology: 'Accelerate technology',
  erase: 'Erase',
  inspect: 'Inspect',
};

export function powerLabelKey(id) {
  return POWER_LABELS[id] ? id : 'inspect';
}

export function beginStroke(world, label = 'terrain') {
  if (world.activeStroke) return world.activeStroke;
  world.activeStroke = { label, tiles: new Map() };
  return world.activeStroke;
}

export function snapshotTile(world, index) {
  const stroke = world.activeStroke;
  if (!stroke || stroke.tiles.has(index)) return;
  const values = {};
  for (const field of TERRAIN_FIELDS) values[field] = world[field][index];
  stroke.tiles.set(index, values);
}

function snapshotArea(world, x, y, brush) {
  const cx = Math.floor(x);
  const cy = Math.floor(y);
  const radius = Math.max(0, Math.floor(brush / 2));
  for (let dy = -radius; dy <= radius; dy += 1) {
    for (let dx = -radius; dx <= radius; dx += 1) {
      const nx = cx + dx;
      const ny = cy + dy;
      if (nx < 0 || ny < 0 || nx >= world.size || ny >= world.size) continue;
      snapshotTile(world, ny * world.size + nx);
    }
  }
}

export function endStroke(world) {
  const stroke = world.activeStroke;
  world.activeStroke = null;
  if (!stroke || !stroke.tiles.size) return false;
  if (world.undoStack.length >= MAX_UNDO) world.undoStack.shift();
  world.undoStack.push(stroke);
  world.waterDirty = true;
  return true;
}

export function undoTerrain(world) {
  const stroke = world.undoStack.pop();
  if (!stroke) return false;
  for (const [index, values] of stroke.tiles) {
    for (const [field, value] of Object.entries(values)) world[field][index] = value;
  }
  refreshWaterDistance(world);
  clearPathCache(world);
  world.revision.terrain += 1;
  world.revision.vegetation += 1;
  world.revision.structures += 1;
  world.waterDirty = false;
  return true;
}

function classifyEditedTile(world, index) {
  const elevation = world.elevation[index];
  const temperature = world.temperature[index];
  const moisture = world.moisture[index];
  if (elevation < 55) world.terrain[index] = TERRAIN.DEEP_OCEAN;
  else if (elevation < 100) world.terrain[index] = TERRAIN.SHALLOW;
  else if (elevation > 216) world.terrain[index] = TERRAIN.MOUNTAIN;
  else if (temperature < 52) world.terrain[index] = TERRAIN.SNOW;
  else if (moisture < 78 && temperature > 122) world.terrain[index] = TERRAIN.DESERT;
  else if (temperature > 158 && moisture > 162) world.terrain[index] = TERRAIN.JUNGLE;
  else if (moisture > 180 && elevation < 124) world.terrain[index] = TERRAIN.SWAMP;
  else if (moisture > 128) world.terrain[index] = TERRAIN.FOREST;
  else world.terrain[index] = TERRAIN.GRASS;
  if (isWaterCode(world.terrain[index])) {
    world.vegetation[index] = 0;
    world.fertility[index] = world.terrain[index] === TERRAIN.SHALLOW ? 18 : 0;
  } else {
    world.fertility[index] = clamp(world.fertility[index], 8, 95);
    world.vegetation[index] = Math.max(world.vegetation[index], world.terrain[index] === TERRAIN.FOREST ? 55 : 18);
  }
}

export function brushTiles(world, x, y, brush) {
  const cx = Math.floor(x);
  const cy = Math.floor(y);
  const radius = Math.max(0, Math.floor(brush / 2));
  const out = [];
  for (let dy = -radius; dy <= radius; dy += 1) {
    for (let dx = -radius; dx <= radius; dx += 1) {
      if (dx * dx + dy * dy > (radius + 0.5) ** 2) continue;
      const nx = cx + dx;
      const ny = cy + dy;
      if (nx < 0 || ny < 0 || nx >= world.size || ny >= world.size) continue;
      out.push(ny * world.size + nx);
    }
  }
  return out;
}

/**
 * Exact tile footprint a tool edits at the starting point. Apply and brush
 * preview both call this so size-1 planting/fertility (minimum brush 2) and
 * the river's narrower cross-section match what the player sees.
 */
export function powerFootprintTiles(world, id, x, y, brush = 1) {
  const size = world?.size || 0;
  if (!size) return [];
  const cx = Math.floor(x);
  const cy = Math.floor(y);
  if (id === 'river') {
    const width = Math.max(0, Math.floor(brush / 2));
    const out = [];
    for (let dy = -width; dy <= width; dy += 1) {
      for (let dx = -width; dx <= width; dx += 1) {
        if (dx * dx + dy * dy > width * width + 0.5) continue;
        const nx = cx + dx;
        const ny = cy + dy;
        if (nx < 0 || ny < 0 || nx >= size || ny >= size) continue;
        out.push(ny * size + nx);
      }
    }
    return out;
  }
  const effective = id === 'trees' || id === 'vegetation' || id === 'fertility'
    ? Math.max(2, brush)
    : brush;
  return brushTiles(world, x, y, effective);
}

function eraseBrushSize(brush) {
  return clamp(Math.round(Number(brush) || 1), 1, 7);
}

/** Entity deletion radius in tiles; differs from the tile footprint (1 tile at size 1). */
export function eraseEntityRadius(brush = 1) {
  return Math.max(1, Math.ceil(eraseBrushSize(brush) / 2) + 0.5);
}

function eraseTargets(world, x, y, brush, { humans = true } = {}) {
  const size = eraseBrushSize(brush);
  const radius = eraseEntityRadius(size);
  const tiles = powerFootprintTiles(world, 'erase', x, y, size);
  const buildings = [];
  for (const building of world.buildings) {
    if (Math.hypot(building.x + 0.5 - x, building.y + 0.5 - y) <= radius) buildings.push(building);
  }
  const animals = [];
  for (const animal of world.animals) {
    if (animal.alive && Math.hypot(animal.x - x, animal.y - y) <= radius) animals.push(animal);
  }
  const people = [];
  if (humans) {
    for (const human of world.humans) {
      if (human.alive && Math.hypot(human.x - x, human.y - y) <= radius) people.push(human);
    }
  }
  return { size, radius, tiles, buildings, animals, humans: people };
}

/**
 * Serializable prediction of one eraser tap: tile footprint (cleared ground)
 * plus the 1.5+ tile entity radius used for buildings, people and animals.
 */
export function erasePreview(world, x, y, brush = 1, options = {}) {
  const targets = eraseTargets(world, x, y, brush, options);
  return {
    brush: targets.size,
    radius: targets.radius,
    tiles: targets.tiles.slice(),
    buildings: targets.buildings.map((b) => b.id),
    humans: targets.humans.map((h) => h.id),
    animals: targets.animals.map((a) => a.id),
  };
}

/** Union of two erasePreview results (used while accumulating a drag path). */
export function combineErasePreviews(a, b) {
  if (!a) return { ...b, tiles: b.tiles.slice(), buildings: b.buildings.slice(), humans: b.humans.slice(), animals: b.animals.slice() };
  const union = (left, right) => [...new Set([...left, ...right])];
  return {
    brush: b.brush,
    radius: b.radius,
    tiles: union(a.tiles, b.tiles),
    buildings: union(a.buildings, b.buildings),
    humans: union(a.humans, b.humans),
    animals: union(a.animals, b.animals),
  };
}

function eraseStructures(world, x, y, brush, { humans = true } = {}) {
  const targets = eraseTargets(world, x, y, brush, { humans });
  for (const building of targets.buildings) removeBuilding(world, building);
  for (const index of targets.tiles) {
    world.roads[index] = 0;
    world.vegetation[index] = 0;
    world.claim[index] = 0;
    world.owner[index] = 0;
  }
  for (const animal of targets.animals) removeAnimal(world, animal);
  for (const human of targets.humans) removeHuman(world, human);
  const animals = targets.animals.length;
  const people = targets.humans.length;
  world.stats.deaths += people;
  world.revision.structures += 1;
  world.revision.vegetation += 1;
  world.revision.borders += 1;
  return { animals, people };
}

function carveRiver(world, x, y, brush) {
  const rng = world.rng;
  let cx = Math.floor(x);
  let cy = Math.floor(y);
  const visited = new Set();
  const maxSteps = world.size;
  for (let step = 0; step < maxSteps; step += 1) {
    if (cx < 0 || cy < 0 || cx >= world.size || cy >= world.size) break;
    const index = cy * world.size + cx;
    if (visited.has(index)) break;
    visited.add(index);
    for (const neighbor of powerFootprintTiles(world, 'river', cx + 0.5, cy + 0.5, brush)) {
      if (isLandCode(world.terrain[neighbor]) || world.terrain[neighbor] === TERRAIN.BEACH) {
        snapshotTile(world, neighbor);
        world.terrain[neighbor] = TERRAIN.RIVER;
        world.vegetation[neighbor] = Math.max(18, world.vegetation[neighbor]);
        world.fertility[neighbor] = Math.min(100, world.fertility[neighbor] + 20);
        world.elevation[neighbor] = Math.max(102, Math.min(world.elevation[neighbor], 140));
      }
    }
    if (isWaterCode(world.terrain[index])) break;
    let best = -1;
    let bestElevation = world.elevation[index];
    for (let dy = -1; dy <= 1; dy += 1) {
      for (let dx = -1; dx <= 1; dx += 1) {
        if (!dx && !dy) continue;
        const nx = cx + dx;
        const ny = cy + dy;
        if (nx < 0 || ny < 0 || nx >= world.size || ny >= world.size) continue;
        const neighbor = ny * world.size + nx;
        if (visited.has(neighbor)) continue;
        if (world.elevation[neighbor] < bestElevation) {
          bestElevation = world.elevation[neighbor];
          best = neighbor;
        }
      }
    }
    if (best < 0) break;
    cx = best % world.size;
    cy = Math.floor(best / world.size);
    if (rng.chance(0.1)) {
      const side = best + (rng.chance(0.5) ? 1 : -1);
      if (side >= 0 && side < world.terrain.length && isLandCode(world.terrain[side])) best = side;
    }
  }
  world.revision.terrain += 1;
}

function terrainPower(world, id, x, y, brush) {
  if (id === 'river') {
    carveRiver(world, x, y, brush);
  } else {
    const tiles = powerFootprintTiles(world, id, x, y, brush);
    for (const index of tiles) {
      snapshotTile(world, index);
      if (id === 'raise') {
      world.elevation[index] = clamp(world.elevation[index] + 16, 0, 255);
      if (world.terrain[index] === TERRAIN.MOUNTAIN || world.elevation[index] > 216) world.terrain[index] = TERRAIN.MOUNTAIN;
      else classifyEditedTile(world, index);
      world.vegetation[index] = Math.min(255, world.vegetation[index] + 6);
    } else if (id === 'lower') {
      world.elevation[index] = clamp(world.elevation[index] - 16, 0, 255);
      classifyEditedTile(world, index);
    } else if (id === 'ocean') {
      world.elevation[index] = Math.min(72, 40 + Math.round(world.elevation[index] % 30));
      world.terrain[index] = world.elevation[index] < 55 ? TERRAIN.DEEP_OCEAN : TERRAIN.SHALLOW;
      world.vegetation[index] = 0;
      world.fertility[index] = 0;
      world.roads[index] = 0;
      world.claim[index] = 0;
      world.owner[index] = 0;
    } else if (id === 'mountain') {
      world.elevation[index] = clamp(world.elevation[index] + 52, 100, 255);
      world.terrain[index] = TERRAIN.MOUNTAIN;
      world.vegetation[index] = Math.min(20, world.vegetation[index]);
      world.fertility[index] = Math.min(14, world.fertility[index]);
    } else if (id === 'grass') {
      if (!isWaterCode(world.terrain[index])) {
        world.terrain[index] = TERRAIN.GRASS;
        world.moisture[index] = clamp(world.moisture[index], 60, 200);
        world.fertility[index] = Math.max(48, world.fertility[index]);
        world.vegetation[index] = Math.max(22, world.vegetation[index]);
      }
    } else if (id === 'forest') {
      if (!isWaterCode(world.terrain[index])) {
        world.terrain[index] = TERRAIN.FOREST;
        world.vegetation[index] = 82;
        world.fertility[index] = Math.max(58, world.fertility[index]);
        world.moisture[index] = Math.max(120, world.moisture[index]);
      }
    } else if (id === 'desert') {
      if (!isWaterCode(world.terrain[index])) {
        world.terrain[index] = TERRAIN.DESERT;
        world.moisture[index] = Math.min(80, world.moisture[index]);
        world.fertility[index] = Math.min(9, world.fertility[index]);
        world.vegetation[index] = 0;
      }
    } else if (id === 'freeze') {
      if (!isWaterCode(world.terrain[index])) {
        world.terrain[index] = TERRAIN.SNOW;
        world.temperature[index] = Math.min(50, world.temperature[index]);
        world.vegetation[index] = 0;
      }
    }
  }
  }
  // Anything new water covers is cleared, and people are moved ashore.
  const water = (index) => isWaterCode(world.terrain[index]);
  if (id === 'lower' || id === 'ocean' || id === 'river') {
  for (let index = 0; index < world.terrain.length; index += 1) {
    if (!water(index)) continue;
    world.roads[index] = 0;
    if (world.claim[index]) {
      world.claim[index] = 0;
      world.owner[index] = 0;
      world.revision.borders += 1;
    }
  }
  for (const building of [...world.buildings]) {
    const index = building.y * world.size + building.x;
    if (index >= 0 && index < world.terrain.length && water(index)) {
      removeBuilding(world, building);
      world.revision.structures += 1;
    }
  }
  for (const settlement of [...world.settlements]) {
    if (!settlement.alive) continue;
    const index = Math.floor(settlement.y) * world.size + Math.floor(settlement.x);
    if (water(index)) {
      abandonSettlement(world, settlement, 'drowned');
      world.revision.structures += 1;
    }
  }
  for (const human of world.humans) {
    if (!human.alive) continue;
    const index = Math.floor(human.y) * world.size + Math.floor(human.x);
    if (!water(index)) continue;
    const spot = nearestLand(world, human.x, human.y, 24);
    if (spot != null) {
      human.x = (spot % world.size) + 0.5;
      human.y = Math.floor(spot / world.size) + 0.5;
      human.path = null;
      human.goalIndex = -1;
      human.targetIndex = -1;
    }
  }
  }
  world.revision.terrain += 1;
  world.revision.vegetation += 1;
  world.waterDirty = true;
  return { ok: true, message: 'powerApplied', params: { power: id } };
}

function addPowerEffect(world, id, x, y, radius = 3) {
  world.effects.push({
    id: world.nextId++,
    type: `power:${id}`,
    x,
    y,
    radius,
    started: world.tick,
    until: world.tick + 28,
    intensity: 1,
  });
  if (world.effects.length > 28) world.effects.shift();
}

function topSettlement(world, x, y, radius = 18) {
  let best = null;
  let bestDistance = radius;
  for (const settlement of world.settlements) {
    if (!settlement.alive) continue;
    const d = distance(x, y, settlement.x, settlement.y);
    if (d < bestDistance) {
      bestDistance = d;
      best = settlement;
    }
  }
  return best;
}

function spawnHumansAt(world, x, y, amount = 6) {
  let living = 0;
  for (const human of world.humans) if (human.alive) living += 1;
  amount = Math.min(amount, Math.max(0, MAX_HUMANS - living));
  if (amount <= 0) return 0;
  const index = nearestLand(world, x, y, 14);
  if (index == null) return 0;
  const cx = (index % world.size) + 0.5;
  const cy = Math.floor(index / world.size) + 0.5;
  let count = 0;
  for (let i = 0; i < amount; i += 1) {
    const angle = world.rng.range(0, Math.PI * 2);
    const radius = world.rng.range(0.2, 1.8);
    const human = createHuman(world, {
      x: cx + Math.cos(angle) * radius,
      y: cy + Math.sin(angle) * radius,
      sex: i % 2 === 0 ? 'f' : 'm',
      age: world.rng.range(18, 38),
      food: 3,
    });
    human.objective = 'settle';
    count += 1;
  }
  return count;
}

function spawnAnimalsAt(world, x, y, kind = 'deer', amount = 6) {
  const info = ANIMAL_INFO[kind] || ANIMAL_INFO.deer;
  let living = 0;
  for (const animal of world.animals) if (animal.alive) living += 1;
  amount = Math.min(amount, Math.max(0, MAX_ANIMALS - living));
  if (amount <= 0) return 0;
  let count = 0;
  for (let i = 0; i < amount; i += 1) {
    let spot = null;
    if (info.land) spot = nearestLand(world, x + world.rng.range(-4, 4), y + world.rng.range(-4, 4), 10);
    else {
      for (let attempt = 0; attempt < 40; attempt += 1) {
        const nx = Math.floor(x + world.rng.range(-6, 6));
        const ny = Math.floor(y + world.rng.range(-6, 6));
        if (nx < 0 || ny < 0 || nx >= world.size || ny >= world.size) continue;
        const index = ny * world.size + nx;
        if (world.terrain[index] === TERRAIN.SHALLOW || world.terrain[index] === TERRAIN.DEEP_OCEAN) {
          spot = index;
          break;
        }
      }
    }
    if (spot == null) continue;
    const ax = (spot % world.size) + world.rng.range(0.2, 0.8);
    const ay = Math.floor(spot / world.size) + world.rng.range(0.2, 0.8);
    createAnimal(world, kind, ax, ay, { age: world.rng.range(0.5, 4) });
    count += 1;
  }
  return count;
}

function foundPlayerSettlement(world, x, y) {
  const index = nearestLand(world, x, y, 16);
  if (index == null) return null;
  const cx = (index % world.size) + 0.5;
  const cy = Math.floor(index / world.size) + 0.5;
  const people = spawnHumansAt(world, cx, cy, 7);
  if (!people) return null;
  const founders = world.humans.slice(-people);
  const settlement = foundSettlement(world, {
    x: cx,
    y: cy,
    founders,
    resources: { food: 26, wood: 22, stone: 10, iron: 2 },
    starter: ['storage'],
  });
  if (settlement) {
    addBuildingInstantly(world, settlement, 'farm');
    addBuildingInstantly(world, settlement, 'lumberCamp');
    addBuildingInstantly(world, settlement, 'house');
    joinSettlement(world, founders[0], settlement);
  }
  return settlement;
}

/**
 * Runs one god action. UI calls this on tap or while dragging with a power armed.
 */
export function applyPower(world, id, x, y, options = {}) {
  const brush = clamp(Math.round(options.brush || 1), 1, 7);
  const autoStroke = TERRAIN_POWERS.has(id) && !world.activeStroke;
  if (autoStroke) beginStroke(world, id);
  if (TERRAIN_POWERS.has(id)) {
    snapshotArea(world, x, y, brush);
    const result = terrainPower(world, id, x, y, brush);
    addPowerEffect(world, id, x, y, Math.max(2, brush));
    if (autoStroke) endStroke(world);
    return { ...result, coords: { x, y } };
  }
  let result = { ok: true, message: 'powerApplied', params: { power: id } };
  if (id === 'humans') {
    const count = spawnHumansAt(world, x, y, 6 + (brush > 2 ? 4 : 0));
    result = { ok: count > 0, message: count ? 'peopleArrived' : 'noLandHere', params: { n: count } };
  } else if (id === 'animals') {
    const kind = options.kind || 'deer';
    const count = spawnAnimalsAt(world, x, y, kind, 4 + brush);
    result = { ok: count > 0, message: 'animalsArrived', params: { n: count, kind } };
  } else if (id === 'trees' || id === 'vegetation') {
    const tiles = powerFootprintTiles(world, id, x, y, brush);
    for (const index of tiles) {
      if (!isLandCode(world.terrain[index])) continue;
      if (id === 'trees') {
        world.terrain[index] = TERRAIN.FOREST;
        world.vegetation[index] = 85;
        world.fertility[index] = Math.max(55, world.fertility[index]);
      } else {
        world.vegetation[index] = Math.min(255, world.vegetation[index] + 45);
      }
    }
    world.revision.terrain += 1;
    world.revision.vegetation += 1;
    result = { ok: true, message: id === 'trees' ? 'treesPlanted' : 'vegetationSpread', params: {} };
  } else if (id === 'settlement') {
    const settlement = foundPlayerSettlement(world, x, y);
    result = settlement
      ? { ok: true, message: 'settlementFounded', params: { settlement: settlement.name }, x: settlement.x, y: settlement.y }
      : { ok: false, message: 'noLandHere', params: {} };
  } else if (['rain', 'snow', 'drought', 'lightning', 'wildfire', 'flood', 'earthquake', 'meteor', 'volcano'].includes(id)) {
    const outcome = applyDisaster(world, id, x, y, { radius: Math.max(2, brush + 1), source: 'god' });
    result = { ok: Boolean(outcome), message: 'disasterStruck', params: { power: id } };
  } else if (id === 'bless') {
    const settlement = topSettlement(world, x, y, 18);
    if (!settlement) result = { ok: false, message: 'noSettlementNearby', params: {} };
    else {
      settlement.blessedUntil = world.tick + 360 * 8;
      settlement.stability = Math.min(100, settlement.stability + 18);
      recordEvent(world, {
        key: 'blessed', category: 'kingdom', params: { settlement: settlement.name }, severity: 2,
        settlementId: settlement.id, kingdomId: settlement.kingdomId, x: settlement.x, y: settlement.y,
      });
      result = { ok: true, message: 'blessed', params: { settlement: settlement.name } };
    }
  } else if (id === 'fertility') {
    const tiles = powerFootprintTiles(world, id, x, y, brush);
    let touched = 0;
    for (const index of tiles) {
      if (!isLandCode(world.terrain[index])) continue;
      world.fertility[index] = Math.min(100, world.fertility[index] + 28);
      world.vegetation[index] = Math.min(255, world.vegetation[index] + 18);
      touched += 1;
    }
    world.revision.vegetation += 1;
    result = { ok: touched > 0, message: 'fertilityRaised', params: { n: touched } };
  } else if (id === 'gift') {
    const settlement = topSettlement(world, x, y, 24);
    if (!settlement) result = { ok: false, message: 'noSettlementNearby', params: {} };
    else {
      settlement.resources.food += 45;
      settlement.resources.wood += 30;
      settlement.resources.stone += 20;
      settlement.resources.iron += 10;
      settlement.resources.gold += 20;
      settlement.stability = Math.min(100, settlement.stability + 8);
      recordEvent(world, {
        key: 'gift', category: 'kingdom', params: { settlement: settlement.name }, severity: 1,
        settlementId: settlement.id, kingdomId: settlement.kingdomId, x: settlement.x, y: settlement.y,
      });
      result = { ok: true, message: 'resourcesGiven', params: { settlement: settlement.name } };
    }
  } else if (id === 'peace') {
    const count = closeAllWars(world);
    if (count) recordEvent(world, { key: 'divinePeace', category: 'diplomacy', params: { n: count }, severity: 3, x, y });
    result = { ok: true, message: count ? 'peaceMade' : 'alreadyAtPeace', params: { n: count } };
  } else if (id === 'alliance') {
    const count = encourageAlliances(world);
    if (count) recordEvent(world, { key: 'divineAlliance', category: 'diplomacy', params: { n: count }, severity: 2, x, y });
    result = { ok: count > 0, message: count ? 'alliancesEncouraged' : 'notEnoughKingdoms', params: { n: count } };
  } else if (id === 'rebellion') {
    const kingdom = nearestKingdom(world, x, y, 60);
    const reborn = kingdom ? triggerRebellion(world, kingdom) : null;
    result = reborn
      ? { ok: true, message: 'rebellionStarted', params: { kingdom: reborn.name } }
      : { ok: false, message: 'noKingdomNearby', params: {} };
  } else if (id === 'migration') {
    const settlement = topSettlement(world, x, y, 22);
    if (!settlement) result = { ok: false, message: 'noSettlementNearby', params: {} };
    else {
      settlement.migrationPushUntil = world.tick + 900;
      settlement.stability = Math.max(5, settlement.stability - 3);
      result = { ok: true, message: 'migrationEncouraged', params: { settlement: settlement.name } };
    }
  } else if (id === 'technology') {
    const kingdom = nearestKingdom(world, x, y, 70);
    if (!kingdom) result = { ok: false, message: 'noKingdomNearby', params: {} };
    else {
      const threshold = 11 + totalTech(kingdom) * 2.3;
      kingdom.techPoints += threshold * 0.85;
      if (kingdom.techPoints >= threshold) discoverTechnology(world, kingdom);
      result = { ok: true, message: 'knowledgeGifted', params: { kingdom: kingdom.name } };
    }
  } else if (id === 'erase') {
    const removed = eraseStructures(world, x, y, brush, { humans: true });
    result = { ok: true, message: 'erased', params: removed };
  } else if (id === 'inspect') {
    result = { ok: true, message: 'inspectMode', params: {} };
  } else {
    result = { ok: false, message: 'unknownPower', params: {} };
  }
  addPowerEffect(world, id, x, y, Math.max(2, brush));
  world.rngState = world.rng.state;
  return { ...result, coords: { x, y } };
}

/** Applies brush-sized terrain changes without adding a separate undo entry. */
export function continueStroke(world, id, x, y, options = {}) {
  if (!world.activeStroke) beginStroke(world, id);
  return applyPower(world, id, x, y, options);
}

export function strokeCount(world) {
  return world.undoStack.length;
}

export function canUndo(world) {
  return world.undoStack.length > 0;
}

export { TERRAIN_POWERS, spawnHumansAt, spawnAnimalsAt };
