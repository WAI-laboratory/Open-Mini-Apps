/** Building definitions, placement rules, roads and construction. */

import { TERRAIN, isLandCode, isWaterCode } from './terrain.js';
import { createBuilding, removeBuilding, settlementPopulation } from './entities.js';

export const BUILDING_TYPES = Object.freeze([
  'tent', 'house', 'farm', 'lumberCamp', 'mine', 'storage', 'market',
  'workshop', 'blacksmith', 'barracks', 'watchtower', 'harbor', 'townHall', 'castle',
]);

export const BUILDING_INFO = Object.freeze({
  tent: { capacity: 4, cost: { wood: 2 }, work: 16, color: '#b98a4e', stage: 0, important: false },
  house: { capacity: 8, cost: { wood: 5 }, work: 34, color: '#c59a5f', stage: 0, important: false },
  farm: { cost: { wood: 4 }, work: 30, color: '#b7b449', stage: 0, important: true },
  lumberCamp: { cost: { wood: 3 }, work: 28, color: '#8a623b', stage: 0, important: true },
  mine: { cost: { wood: 6 }, work: 42, color: '#7e7d79', stage: 0, important: true },
  storage: { cost: { wood: 5 }, work: 24, color: '#9c7845', stage: 0, important: false },
  market: { cost: { wood: 8, stone: 3 }, work: 46, color: '#d7a33f', stage: 1, important: true, tech: { trade: 1 } },
  workshop: { cost: { wood: 8, stone: 4 }, work: 50, color: '#a57a52', stage: 1, important: true, tech: { construction: 1 } },
  blacksmith: { cost: { wood: 7, stone: 5, iron: 2 }, work: 52, color: '#7f6d5a', stage: 2, important: true, tech: { mining: 2 } },
  barracks: { cost: { wood: 10, stone: 6 }, work: 56, color: '#924f43', stage: 2, important: true, tech: { military: 1 } },
  watchtower: { cost: { wood: 6, stone: 8 }, work: 48, color: '#8b8372', stage: 2, important: false, tech: { military: 1 } },
  harbor: { cost: { wood: 10, stone: 4 }, work: 52, color: '#58839a', stage: 1, important: true, tech: { trade: 1 }, coast: true },
  townHall: { cost: { wood: 16, stone: 12, iron: 3 }, work: 70, color: '#c8a56b', stage: 3, important: true, tech: { governance: 2 } },
  castle: { cost: { wood: 24, stone: 24, iron: 8 }, work: 100, color: '#9d8b74', stage: 4, important: true, tech: { construction: 3, governance: 2 } },
  // Wonders: one of each per campaign world, so they are not in BUILDING_TYPES.
  // They take only city work: a city without stone nearby could never pay for materials.
  pyramids: { cost: {}, work: 130, color: '#d9b45c', stage: 1, important: true, wonder: true, tech: { construction: 1 } },
  gardens: { cost: {}, work: 140, color: '#6fa353', stage: 1, important: true, wonder: true, tech: { agriculture: 2 } },
  lighthouse: { cost: {}, work: 150, color: '#7fb2c4', stage: 1, important: true, wonder: true, tech: { trade: 1 }, coast: true },
  library: { cost: {}, work: 160, color: '#b98d62', stage: 1, important: true, wonder: true, tech: { governance: 1 } },
  colosseum: { cost: {}, work: 190, color: '#cfa277', stage: 2, important: true, wonder: true, tech: { construction: 3 } },
  greatWall: { cost: {}, work: 190, color: '#9a8f7c', stage: 1, important: true, wonder: true, tech: { military: 2 } },
});

export const BUILDING_LABELS = Object.freeze({
  tent: 'Tent',
  house: 'House',
  farm: 'Farm',
  lumberCamp: 'Lumber camp',
  mine: 'Mine',
  storage: 'Storage',
  market: 'Market',
  workshop: 'Workshop',
  blacksmith: 'Blacksmith',
  barracks: 'Barracks',
  watchtower: 'Watchtower',
  harbor: 'Harbor',
  townHall: 'Town hall',
  castle: 'Castle',
});

/** Counts complete buildings of a type without relying on a map. */
export function countBuildings(world, settlement, type = '') {
  let count = 0;
  for (const id of settlement.buildingIds) {
    const building = world.maps.buildings.get(id);
    if (!building || !building.complete) continue;
    if (type && building.type !== type) continue;
    count += 1;
  }
  return count;
}

export function housingCapacity(world, settlement) {
  let capacity = 3;
  for (const id of settlement.buildingIds) {
    const building = world.maps.buildings.get(id);
    if (!building || !building.complete) continue;
    capacity += BUILDING_INFO[building.type]?.capacity || 0;
  }
  return capacity;
}

export function storageCapacity(world, settlement) {
  let capacity = 50;
  for (const id of settlement.buildingIds) {
    const building = world.maps.buildings.get(id);
    if (!building || !building.complete) continue;
    if (building.type === 'storage') capacity += 160;
    else if (building.type === 'market') capacity += 40;
    else if (building.type === 'townHall') capacity += 90;
    else if (building.type === 'castle') capacity += 120;
  }
  return capacity;
}

function hasCoast(world, x, y) {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  for (let dy = -2; dy <= 2; dy += 1) {
    for (let dx = -2; dx <= 2; dx += 1) {
      const nx = ix + dx;
      const ny = iy + dy;
      if (nx < 0 || ny < 0 || nx >= world.size || ny >= world.size) continue;
      if (isWaterCode(world.terrain[ny * world.size + nx])) return true;
    }
  }
  return false;
}

export function nearTerrain(world, x, y, codes, radius = 3) {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  for (let dy = -radius; dy <= radius; dy += 1) {
    for (let dx = -radius; dx <= radius; dx += 1) {
      const nx = ix + dx;
      const ny = iy + dy;
      if (nx < 0 || ny < 0 || nx >= world.size || ny >= world.size) continue;
      if (codes.includes(world.terrain[ny * world.size + nx])) return true;
    }
  }
  return false;
}

export function siteSuitability(world, settlement, type, x, y) {
  if (x < 0 || y < 0 || x >= world.size || y >= world.size) return -Infinity;
  const index = y * world.size + x;
  if (!isLandCode(world.terrain[index])) return -Infinity;
  if (world.terrain[index] === TERRAIN.MOUNTAIN || world.terrain[index] === TERRAIN.SNOW) return -Infinity;
  for (const building of world.buildings) {
    if (building.x === x && building.y === y) return -Infinity;
  }
  if (Math.abs(x - Math.floor(settlement.x)) < 0.1 && Math.abs(y - Math.floor(settlement.y)) < 0.1) return -Infinity;
  const info = BUILDING_INFO[type];
  if (!info) return -Infinity;
  let score = 0;
  const distance = Math.hypot(x + 0.5 - settlement.x, y + 0.5 - settlement.y);
  score -= distance * 1.6;
  if (type === 'farm') {
    if (world.fertility[index] < 22) return -Infinity;
    score += world.fertility[index] * 0.7;
    if (world.terrain[index] === TERRAIN.FOREST || world.terrain[index] === TERRAIN.JUNGLE) score -= 12;
  } else if (type === 'lumberCamp') {
    if (!nearTerrain(world, x, y, [TERRAIN.FOREST, TERRAIN.JUNGLE], 3)) return -Infinity;
    score += 8;
  } else if (type === 'mine') {
    if (!nearTerrain(world, x, y, [TERRAIN.MOUNTAIN, TERRAIN.VOLCANIC], 3)) return -Infinity;
    score += 10;
  } else if (type === 'harbor' || type === 'lighthouse') {
    if (!hasCoast(world, x, y)) return -Infinity;
    score += 12;
  } else if (type === 'house' || type === 'tent') {
    score += world.fertility[index] * 0.06;
  }
  if (world.claim[index] && world.claim[index] !== settlement.id) return -Infinity;
  return score;
}

export function findBuildingSite(world, settlement, type) {
  const rng = world.rng;
  const radius = Math.max(3, settlement.claimRadius + 1);
  let best = null;
  let bestScore = -Infinity;
  for (let i = 0; i < 90; i += 1) {
    const angle = rng.range(0, Math.PI * 2);
    const distance = rng.range(1.2, radius);
    const x = Math.round(settlement.x + Math.cos(angle) * distance);
    const y = Math.round(settlement.y + Math.sin(angle) * distance);
    const score = siteSuitability(world, settlement, type, x, y) + rng.range(0, 4);
    if (score > bestScore) {
      bestScore = score;
      best = { x, y };
    }
  }
  return best;
}

export function techAllows(tech, requirements) {
  if (!requirements) return true;
  for (const [key, value] of Object.entries(requirements)) {
    if ((tech?.[key] || 0) < value) return false;
  }
  return true;
}

export function canAfford(settlement, cost) {
  for (const [key, value] of Object.entries(cost)) {
    if ((settlement.resources[key] || 0) + 0.0001 < value) return false;
  }
  return true;
}

export function payCost(settlement, cost) {
  for (const [key, value] of Object.entries(cost)) {
    settlement.resources[key] = Math.max(0, (settlement.resources[key] || 0) - value);
  }
}

function countByType(world, settlement) {
  const counts = {};
  for (const id of settlement.buildingIds) {
    const building = world.maps.buildings.get(id);
    if (building && building.complete) counts[building.type] = (counts[building.type] || 0) + 1;
  }
  return counts;
}

/**
 * Picks the next building from actual needs. It only considers buildings the
 * settlement can pay for, so construction follows the local economy.
 */
export function chooseBuilding(world, settlement, { tech = {}, era = 0, atWar = false } = {}) {
  const counts = countByType(world, settlement);
  const population = settlementPopulation(world, settlement);
  const capacity = housingCapacity(world, settlement);
  const stock = settlement.resources;
  const totalStock = stock.wood + stock.stone + stock.iron + stock.food * 0.2;
  const storage = storageCapacity(world, settlement);
  const coastal = hasCoast(world, settlement.x, settlement.y);
  const candidates = [];
  const add = (type, score) => {
    const info = BUILDING_INFO[type];
    if (!info) return;
    if (settlement.stage < info.stage) return;
    if (!techAllows(tech, info.tech)) return;
    if (info.coast && !coastal) return;
    if (!canAfford(settlement, info.cost)) return;
    candidates.push({ type, score: score + (counts[type] ? 0 : 8) });
  };
  if (population + 2 > capacity) add('house', 96);
  if (capacity < population + 6 && capacity < population * 1.55) add('house', 90);
  if ((stock.food < population * 3 || counts.farm < Math.ceil(population / 12)) && (counts.farm || 0) < Math.ceil(population / 5) + 2) add('farm', 88);
  if ((stock.wood < 18 && (counts.lumberCamp || 0) < Math.max(2, Math.ceil(population / 14))) || counts.lumberCamp < 1) add('lumberCamp', 84);
  if ((counts.storage || 0) < 1 + Math.floor(population / 26) && (counts.storage === 0 || totalStock > storage * 0.7)) add('storage', 60);
  if (stock.stone < 20 && (counts.mine || 0) < Math.min(3, 1 + Math.floor(population / 30))) add('mine', 72);
  if (settlement.stage >= 1 && !counts.market) add('market', 70);
  if (population >= 22 && !counts.workshop) add('workshop', 64);
  if (population >= 26 && !counts.blacksmith && stock.iron >= 4) add('blacksmith', 58);
  if (settlement.stage >= 2 && !counts.barracks) add('barracks', atWar ? 76 : 55);
  if (settlement.stage >= 2 && (atWar || population > 45) && !counts.watchtower) add('watchtower', 48);
  if (coastal && settlement.stage >= 1 && !counts.harbor && stock.food < population * 6) add('harbor', 52);
  if (settlement.stage >= 3 && !counts.townHall) add('townHall', 66);
  if (population > 100 && settlement.capital && !counts.castle) add('castle', 42);
  if (population + 6 > capacity) add('house', 82);
  if (stock.food < population * 1.5 && (counts.farm || 0) < Math.ceil(population / 4) + 2) add('farm', 58);
  if ((counts.house || 0) < Math.ceil(population / 7) && capacity < population * 2) add('house', 74);
  if (era >= 2 && (counts.watchtower || 0) < 2 && population > 60) add('watchtower', 15);
  if (atWar && (counts.barracks || 0) < 2 && population > 35) add('barracks', 25);
  candidates.sort((a, b) => b.score - a.score);
  return candidates[0]?.type || null;
}

/** Starts a construction if the settlement can pay and a site fits. */
export function beginConstruction(world, settlement, type, { tech = {} } = {}) {
  const info = BUILDING_INFO[type];
  if (!info) return null;
  if (!techAllows(tech, info.tech)) return null;
  if (!canAfford(settlement, info.cost)) return null;
  if (settlement.pendingBuild) {
    const existing = world.maps.buildings.get(settlement.pendingBuild);
    if (existing && !existing.complete) return null;
    settlement.pendingBuild = null;
  }
  const site = findBuildingSite(world, settlement, type);
  if (!site) return null;
  payCost(settlement, info.cost);
  const building = createBuilding(world, { type, x: site.x, y: site.y, settlementId: settlement.id, complete: false });
  building.work = info.work;
  settlement.pendingBuild = building.id;
  claimTile(world, settlement, site.x, site.y);
  world.revision.structures += 1;
  return building;
}

export function completeConstruction(world, building) {
  if (!building || building.complete) return;
  building.complete = true;
  building.progress = 100;
  building.active = true;
  building.builtTick = world.tick;
  const settlement = world.maps.settlements.get(building.settlementId);
  if (settlement) {
    if (settlement.pendingBuild === building.id) settlement.pendingBuild = null;
    if (BUILDING_INFO[building.type]?.wonder && world.campaign) world.campaign.wonders[building.type] = settlement.id;
    carveRoad(world, settlement.x, settlement.y, building.x, building.y);
    world.revision.structures += 1;
  }
}

export function claimTile(world, settlement, x, y) {
  if (x < 0 || y < 0 || x >= world.size || y >= world.size) return false;
  const index = y * world.size + x;
  if (!isLandCode(world.terrain[index])) return false;
  const current = world.claim[index];
  if (current && current !== settlement.id) return false;
  const owner = world.owner[index];
  if (owner && settlement.kingdomId && owner !== settlement.kingdomId) return false;
  world.claim[index] = settlement.id;
  if (settlement.kingdomId) world.owner[index] = settlement.kingdomId;
  return true;
}

/** Grows a settlement's claim outward, never stealing another claim. */
export function expandClaim(world, settlement) {
  const radius = Math.min(9, 2 + settlement.stage + Math.floor(settlement.population / 30));
  settlement.claimRadius = Math.max(settlement.claimRadius, radius);
  const cx = Math.floor(settlement.x);
  const cy = Math.floor(settlement.y);
  let added = 0;
  for (let dy = -radius; dy <= radius; dy += 1) {
    for (let dx = -radius; dx <= radius; dx += 1) {
      if (dx * dx + dy * dy > radius * radius) continue;
      const x = cx + dx;
      const y = cy + dy;
      if (x < 0 || y < 0 || x >= world.size || y >= world.size) continue;
      const index = y * world.size + x;
      if (world.claim[index] === settlement.id) continue;
      if (world.claim[index]) continue;
      if (!isLandCode(world.terrain[index])) continue;
      if (settlement.kingdomId && world.owner[index] && world.owner[index] !== settlement.kingdomId) continue;
      world.claim[index] = settlement.id;
      if (settlement.kingdomId) world.owner[index] = settlement.kingdomId;
      added += 1;
    }
  }
  if (added) world.revision.borders += 1;
  return added;
}

export function releaseClaims(world, settlement) {
  if (!world.claim.includes(settlement.id)) return;
  for (let i = 0; i < world.claim.length; i += 1) {
    if (world.claim[i] === settlement.id) {
      world.claim[i] = 0;
      world.owner[i] = 0;
    }
  }
  world.revision.borders += 1;
}

/** Paints a short road from the centre toward a new building. */
export function carveRoad(world, x0, y0, x1, y1) {
  let x = Math.floor(x0);
  let y = Math.floor(y0);
  const targetX = Math.floor(x1);
  const targetY = Math.floor(y1);
  let guard = 0;
  while ((x !== targetX || y !== targetY) && guard++ < world.size * 2) {
    if (x !== targetX) x += Math.sign(targetX - x);
    else if (y !== targetY) y += Math.sign(targetY - y);
    if (x < 0 || y < 0 || x >= world.size || y >= world.size) break;
    const index = y * world.size + x;
    if (isLandCode(world.terrain[index])) world.roads[index] = Math.max(world.roads[index], 1);
  }
}

export function demolish(world, building) {
  if (!building) return;
  removeBuilding(world, building);
  world.revision.structures += 1;
}
