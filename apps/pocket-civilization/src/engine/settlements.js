/**
 * Settlements: founding, claims, population, work assignment, growth, stability
 * and abandonment. Settlements own the map claim and the buildings around them.
 */

import { TERRAIN, DAYS_PER_YEAR, isLandCode, isWaterCode } from './terrain.js';
import { siteScore } from './worldgen.js';
import {
  createSettlement, createBuilding, settlementPopulation,
  distance, clamp, ageOf,
} from './entities.js';
import {
  BUILDING_INFO, BUILDING_TYPES, countBuildings, housingCapacity, storageCapacity,
  chooseBuilding, beginConstruction, completeConstruction, expandClaim, releaseClaims,
  carveRoad, claimTile,
} from './buildings.js';
import { recordEvent } from './history.js';
import { settlementName } from './names.js';

export const STAGE_KEYS = Object.freeze(['camp', 'hamlet', 'village', 'town', 'city', 'capital']);
const STAGE_POP = [0, 8, 20, 45, 90, 130];

export function stageFor(world, settlement) {
  const population = settlement.population;
  let stage = 0;
  for (let i = 0; i < STAGE_POP.length; i += 1) if (population >= STAGE_POP[i]) stage = i;
  if (stage >= 5 && !settlement.capital) stage = 4;
  return stage;
}

export function addResource(settlement, key, amount) {
  const value = Math.max(0, (settlement.resources[key] || 0) + amount);
  const capped = ['food', 'wood', 'stone', 'iron'].includes(key)
    ? Math.min(value, storageCapacityForSettlement(settlement))
    : value;
  settlement.resources[key] = capped;
  return capped;
}

function storageCapacityForSettlement(settlement) {
  // Approximate without the world; exact capacity is refreshed by settlementTick.
  return settlement.storageCap || 50;
}

export function resourceTotal(settlement) {
  return settlement.resources.food + settlement.resources.wood + settlement.resources.stone + settlement.resources.iron;
}

export function isCoastal(world, x, y) {
  for (let dy = -3; dy <= 3; dy += 1) {
    for (let dx = -3; dx <= 3; dx += 1) {
      const nx = Math.floor(x) + dx;
      const ny = Math.floor(y) + dy;
      if (nx < 0 || ny < 0 || nx >= world.size || ny >= world.size) continue;
      if (isWaterCode(world.terrain[ny * world.size + nx])) return true;
    }
  }
  return false;
}

export function findSettlementSite(world, origin, { minDistance = 8, maxDistance = 22, fromCenter = null } = {}) {
  const rng = world.rng;
  let best = null;
  let bestScore = -Infinity;
  const attempts = 160;
  for (let i = 0; i < attempts; i += 1) {
    let x;
    let y;
    if (fromCenter) {
      const angle = rng.range(0, Math.PI * 2);
      const distanceFromCenter = rng.range(minDistance, maxDistance);
      x = Math.round(fromCenter.x + Math.cos(angle) * distanceFromCenter);
      y = Math.round(fromCenter.y + Math.sin(angle) * distanceFromCenter);
    } else {
      const angle = rng.range(0, Math.PI * 2);
      const distanceFromOrigin = rng.range(minDistance, maxDistance);
      x = Math.round(origin.x + Math.cos(angle) * distanceFromOrigin);
      y = Math.round(origin.y + Math.sin(angle) * distanceFromOrigin);
    }
    if (x < 0 || y < 0 || x >= world.size || y >= world.size) continue;
    const index = y * world.size + x;
    if (!isLandCode(world.terrain[index])) continue;
    if (world.claim[index]) continue;
    let tooClose = false;
    for (const settlement of world.settlements) {
      if (!settlement.alive) continue;
      if (distance(x, y, settlement.x, settlement.y) < 9) {
        tooClose = true;
        break;
      }
    }
    if (tooClose) continue;
    let waterDistance = 20;
    for (let dy = -6; dy <= 6 && waterDistance > 6; dy += 1) {
      for (let dx = -6; dx <= 6; dx += 1) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= world.size || ny >= world.size) continue;
        if (isWaterCode(world.terrain[ny * world.size + nx])) {
          waterDistance = Math.min(waterDistance, Math.sqrt(dx * dx + dy * dy));
        }
      }
    }
    if (waterDistance > 7) continue;
    const score = siteScore(world, index, { requireUnclaimed: true }) + rng.range(0, 26) - distance(x, y, origin.x, origin.y) * 0.3;
    if (score > bestScore) {
      bestScore = score;
      best = { x: x + 0.5, y: y + 0.5, index };
    }
  }
  void minDistance;
  return best;
}

/** Places a tent at the edge of the town square. */
function placeTent(world, settlement) {
  const rng = world.rng;
  for (let attempt = 0; attempt < 16; attempt += 1) {
    const angle = rng.range(0, Math.PI * 2);
    const distanceFromCenter = rng.range(0.8, 1.8);
    const x = Math.round(settlement.x + Math.cos(angle) * distanceFromCenter);
    const y = Math.round(settlement.y + Math.sin(angle) * distanceFromCenter);
    if (x < 0 || y < 0 || x >= world.size || y >= world.size) continue;
    const index = y * world.size + x;
    if (!isLandCode(world.terrain[index])) continue;
    let occupied = false;
    for (const building of world.buildings) {
      if (building.x === x && building.y === y) {
        occupied = true;
        break;
      }
    }
    if (occupied) continue;
    const tent = createBuilding(world, { type: 'tent', x, y, settlementId: settlement.id, complete: true });
    tent.quality = 1;
    claimTile(world, settlement, x, y);
    return tent;
  }
  return null;
}

export function addBuildingInstantly(world, settlement, type, options = {}) {
  const info = BUILDING_INFO[type];
  if (!info) return null;
  for (let attempt = 0; attempt < 40; attempt += 1) {
    const angle = world.rng.range(0, Math.PI * 2);
    const distanceFromCenter = world.rng.range(1, Math.max(2, settlement.claimRadius));
    const x = Math.round(settlement.x + Math.cos(angle) * distanceFromCenter);
    const y = Math.round(settlement.y + Math.sin(angle) * distanceFromCenter);
    if (x < 0 || y < 0 || x >= world.size || y >= world.size) continue;
    const index = y * world.size + x;
    if (!isLandCode(world.terrain[index])) continue;
    if (type === 'harbor') {
      let coast = false;
      for (let dy = -1; dy <= 1 && !coast; dy += 1) {
        for (let dx = -1; dx <= 1; dx += 1) {
          if (isWaterCode(world.terrain[(y + dy) * world.size + (x + dx)])) {
            coast = true;
            break;
          }
        }
      }
      if (!coast) continue;
    }
    let occupied = false;
    for (const building of world.buildings) {
      if (building.x === x && building.y === y) {
        occupied = true;
        break;
      }
    }
    if (occupied) continue;
    if (Math.abs(x - settlement.x) < 0.2 && Math.abs(y - settlement.y) < 0.2) continue;
    const building = createBuilding(world, { type, x, y, settlementId: settlement.id, complete: options.complete !== false });
    claimTile(world, settlement, x, y);
    if (options.complete !== false) {
      if (info.capacity) settlement.storageCap = storageCapacity(world, settlement);
      carveRoad(world, settlement.x, settlement.y, x, y);
    }
    world.revision.structures += 1;
    return building;
  }
  return null;
}

export function setSettlementKingdom(world, settlement, kingdom) {
  const previous = settlement.kingdomId ? world.maps.kingdoms.get(settlement.kingdomId) : null;
  if (previous && previous.id !== (kingdom ? kingdom.id : 0)) {
    previous.settlementIds = previous.settlementIds.filter((id) => id !== settlement.id);
  }
  settlement.kingdomId = kingdom ? kingdom.id : 0;
  humanLoop: for (const human of world.humans) {
    if (!human.alive || human.homeId !== settlement.id) continue humanLoop;
    human.kingdomId = kingdom ? kingdom.id : 0;
  }
  if (kingdom) {
    if (!kingdom.settlementIds.includes(settlement.id)) kingdom.settlementIds.push(settlement.id);
    for (let i = 0; i < world.claim.length; i += 1) {
      if (world.claim[i] === settlement.id) world.owner[i] = kingdom.id;
    }
  } else {
    for (let i = 0; i < world.claim.length; i += 1) if (world.claim[i] === settlement.id) world.owner[i] = 0;
  }
  world.revision.borders += 1;
}

export function foundSettlement(world, options = {}) {
  const founders = (options.founders || []).filter((human) => human && human.alive);
  if (!founders.length) return null;
  const leader = options.leader && options.leader.alive ? options.leader : founders[0];
  const name = options.name || settlementName(world.rng);
  const settlement = createSettlement(world, {
    name,
    x: options.x ?? leader.x,
    y: options.y ?? leader.y,
    kingdomId: options.kingdomId || 0,
    founderId: leader.id,
    stage: options.stage ?? 0,
    resources: options.resources,
    stability: options.stability ?? 64,
    happiness: options.happiness ?? 62,
  });
  settlement.leaderId = leader.id;
  settlement.capital = Boolean(options.capital);
  settlement.claimRadius = options.claimRadius || 2;
  settlement.storageCap = 50;
  for (const human of founders) {
    human.homeId = settlement.id;
    human.kingdomId = settlement.kingdomId;
    human.occupation = human.id === leader.id ? 'leader' : 'forager';
    human.objective = 'work';
  }
  for (const human of world.humans) {
    if (human.alive && human.homeId === settlement.id) {
      human.x = settlement.x + world.rng.range(-1.2, 1.2);
      human.y = settlement.y + world.rng.range(-1.2, 1.2);
    }
  }
  placeTent(world, settlement);
  if (options.starter) {
    for (const type of options.starter) addBuildingInstantly(world, settlement, type);
  }
  expandClaim(world, settlement);
  const kingdom = world.maps.kingdoms.get(settlement.kingdomId);
  if (kingdom) {
    if (!kingdom.settlementIds.includes(settlement.id)) kingdom.settlementIds.push(settlement.id);
    if (!kingdom.capitalId) {
      kingdom.capitalId = settlement.id;
      settlement.capital = true;
    }
  }
  updatePopulation(world, settlement);
  settlement.stage = stageFor(world, settlement);
  assignJobs(world, settlement);
  world.stats.founded += 1;
  recordEvent(world, {
    key: 'founded',
    category: 'settlement',
    params: { settlement: settlement.name, founder: leader.name },
    severity: 2,
    settlementId: settlement.id,
    kingdomId: settlement.kingdomId,
    x: settlement.x,
    y: settlement.y,
  });
  return settlement;
}

/** A band of unaffiliated humans settles where they stand. */
export function foundBandSettlement(world, leader, members = []) {
  const site = findSettlementSite(world, { x: leader.x, y: leader.y }, { minDistance: 1.5, maxDistance: 8 });
  if (!site) return null;
  const founderGroup = [leader, ...members].filter((human, index, list) => human && human.alive && list.indexOf(human) === index).slice(0, 8);
  for (const human of founderGroup) {
    human.inventory.food = Math.max(0, human.inventory.food - 1);
  }
  return foundSettlement(world, {
    x: site.x,
    y: site.y,
    founders: founderGroup,
    resources: { food: 12 + founderGroup.length, wood: 10 },
    starter: ['farm'],
  });
}

export function updatePopulation(world, settlement) {
  let population = 0;
  let adults = 0;
  let children = 0;
  let soldiers = 0;
  for (const human of world.humans) {
    if (!human.alive || human.homeId !== settlement.id) continue;
    population += 1;
    const age = ageOf(world, human);
    if (age < 14) children += 1;
    else adults += 1;
    if (human.soldier) soldiers += 1;
  }
  settlement.population = population;
  settlement.adults = adults;
  settlement.children = children;
  settlement.soldiers = soldiers;
  settlement.housingCap = housingCapacity(world, settlement);
  settlement.storageCap = storageCapacity(world, settlement);
  if (population === 0) settlement.emptySince = settlement.emptySince || world.tick;
  else settlement.emptySince = 0;
  return population;
}

const JOB_ORDER = ['leader', 'builder', 'farmer', 'lumberjack', 'miner', 'fisher', 'trader', 'scholar', 'soldier', 'hunter', 'forager'];

export function assignJobs(world, settlement) {
  const adults = [];
  for (const human of world.humans) {
    if (!human.alive || human.homeId !== settlement.id) continue;
    const age = ageOf(world, human);
    if (age < 14) human.occupation = 'child';
    else adults.push(human);
  }
  adults.sort((a, b) => b.traits.industry - a.traits.industry);
  const counts = {};
  for (const key of JOB_ORDER) counts[key] = 0;
  const population = settlement.population || adults.length;
  const farms = countBuildings(world, settlement, 'farm');
  const camps = countBuildings(world, settlement, 'lumberCamp');
  const mines = countBuildings(world, settlement, 'mine');
  const harbors = countBuildings(world, settlement, 'harbor');
  const markets = countBuildings(world, settlement, 'market');
  const workshops = countBuildings(world, settlement, 'workshop') + countBuildings(world, settlement, 'townHall');
  const barracks = countBuildings(world, settlement, 'barracks');
  const atWar = settlement.kingdomId ? Boolean(world.maps.kingdoms.get(settlement.kingdomId)?.atWar) : false;
  const quotas = {
    leader: 1,
    builder: settlement.pendingBuild ? Math.min(4, Math.max(2, Math.floor(population / 18))) : 1,
    farmer: Math.min(farms, Math.max(1, Math.round(population * 0.16))),
    lumberjack: Math.min(camps, Math.max(1, Math.round(population * 0.08))),
    miner: Math.min(mines, Math.max(1, Math.round(population * 0.07))),
    fisher: Math.min(harbors, Math.max(1, Math.round(population * 0.05))),
    trader: Math.min(markets, Math.max(1, Math.round(population * 0.04))),
    scholar: workshops ? Math.min(workshops, Math.max(1, Math.round(population * 0.035))) : 0,
    soldier: barracks ? Math.min(barracks * 3, Math.floor(population * (atWar ? 0.22 : 0.08))) : 0,
    hunter: population > 14 ? Math.min(1, Math.round(population * 0.03)) : 0,
  };
  // A starving settlement puts more hands into food work.
  if (settlement.resources.food < population * 1.5) {
    quotas.farmer += Math.min(4, Math.floor(population * 0.08));
    quotas.hunter += 2;
    quotas.scholar = 0;
  }
  for (const human of adults) {
    let chosen = 'forager';
    if (human.id === settlement.leaderId && quotas.leader > 0) {
      chosen = 'leader';
      quotas.leader -= 1;
    } else {
      for (const job of JOB_ORDER) {
        if (job === 'leader' || job === 'forager') continue;
        if (quotas[job] > 0) {
          chosen = job;
          quotas[job] -= 1;
          break;
        }
      }
    }
    human.occupation = chosen;
    human.soldier = chosen === 'soldier';
    if (chosen !== 'soldier') human.soldier = false;
    counts[chosen] = (counts[chosen] || 0) + 1;
  }
  settlement.jobCounts = counts;
  settlement.workforce = adults.length;
  settlement.soldiers = counts.soldier || 0;
  return counts;
}

export function updateStage(world, settlement) {
  const next = stageFor(world, settlement);
  if (next === settlement.stage) return;
  const previous = settlement.stage;
  settlement.stage = next;
  expandClaim(world, settlement);
  world.revision.structures += 1;
  if (next > previous) {
    recordEvent(world, {
      key: 'stageUp',
      category: 'settlement',
      params: { settlement: settlement.name, stage: STAGE_KEYS[next] },
      severity: next >= 3 ? 2 : 1,
      settlementId: settlement.id,
      kingdomId: settlement.kingdomId,
      x: settlement.x,
      y: settlement.y,
    });
  }
}

export function updateStability(world, settlement) {
  const population = Math.max(1, settlement.population);
  const foodNeed = population * 0.035;
  const days = foodNeed > 0 ? settlement.resources.food / foodNeed : 60;
  const housing = settlement.housingCap ? Math.min(1.4, settlement.housingCap / population) : 0.4;
  const market = countBuildings(world, settlement, 'market');
  const hall = countBuildings(world, settlement, 'townHall');
  const castle = countBuildings(world, settlement, 'castle');
  const kingdom = world.maps.kingdoms.get(settlement.kingdomId);
  let target = 38;
  target += clamp(days / 35, 0, 1) * 24;
  target += clamp((housing - 0.8) / 0.7, -1, 1) * 12;
  target += Math.min(8, market * 4);
  target += Math.min(10, hall * 6 + castle * 5);
  target += Math.min(8, (kingdom?.tech?.governance || 0) * 1.1);
  if (settlement.blessedUntil > world.tick) target += 14;
  if (settlement.recoveryFrom) target -= 4;
  if (kingdom?.atWar) target -= 15;
  if (world.weather.droughtUntil > world.tick) target -= 10;
  if (world.weather.snowUntil > world.tick) target -= 4;
  if (settlement.stage >= 3 && !hall) target -= 5;
  target = clamp(target, 5, 96);
  settlement.stability += clamp(target - settlement.stability, -2.2, 2.2);
  settlement.happiness = settlement.stability;
  if (settlement.stability < 24 && world.tick - (settlement.lastUnrestEvent || 0) > 240) {
    settlement.lastUnrestEvent = world.tick;
    recordEvent(world, {
      key: 'unrest',
      category: 'settlement',
      params: { settlement: settlement.name },
      severity: 1,
      settlementId: settlement.id,
      kingdomId: settlement.kingdomId,
      x: settlement.x,
      y: settlement.y,
    });
  }
}

function ensureLeader(world, settlement) {
  const leader = world.maps.humans.get(settlement.leaderId);
  if (leader?.alive && leader.homeId === settlement.id) return leader;
  let best = null;
  let bestScore = -1;
  for (const human of world.humans) {
    if (!human.alive || human.homeId !== settlement.id) continue;
    if (ageOf(world, human) < 16) continue;
    const score = human.health + human.traits.sociability + human.traits.industry - ageOf(world, human) * 0.3;
    if (score > bestScore) {
      best = human;
      bestScore = score;
    }
  }
  settlement.leaderId = best ? best.id : 0;
  if (best) best.occupation = 'leader';
  return best;
}

export function settlementTick(world, settlement) {
  if (!settlement.alive) return;
  updatePopulation(world, settlement);
  if (settlement.population === 0) {
    if (settlement.emptySince && world.tick - settlement.emptySince > 360 * 2) abandonSettlement(world, settlement, 'empty');
    return;
  }
  ensureLeader(world, settlement);
  // Camps without any woman of child-bearing age cannot renew themselves.
  let fertileWomen = false;
  for (const human of world.humans) {
    if (!human.alive || human.homeId !== settlement.id || human.sex !== 'f') continue;
    const age = ageOf(world, human);
    if (age >= 16 && age <= 42) {
      fertileWomen = true;
      break;
    }
  }
  if (settlement.population <= 3 && !fertileWomen && world.tick - settlement.foundedTick > DAYS_PER_YEAR * 3) {
    settlement.collapseSince = settlement.collapseSince || world.tick;
    if (world.tick - settlement.collapseSince > DAYS_PER_YEAR * 2) {
      for (const human of world.humans) {
        if (human.alive && human.homeId === settlement.id) {
          human.homeId = 0;
          human.kingdomId = 0;
          human.objective = 'migrate';
        }
      }
      abandonSettlement(world, settlement, 'empty');
      return;
    }
  } else {
    settlement.collapseSince = 0;
  }
  if (world.tick - settlement.lastGrowthTick >= 360) {
    settlement.growth = settlement.population - settlement.lastPopulation;
    settlement.lastPopulation = settlement.population;
    settlement.lastGrowthTick = world.tick;
  }
  updateStage(world, settlement);
  updateStability(world, settlement);
  if (world.tick % 20 === 0) expandClaim(world, settlement);
  if (world.tick % 30 === 0) assignJobs(world, settlement);
  if (world.tick % 12 === 0) {
    const kingdom = world.maps.kingdoms.get(settlement.kingdomId);
    const tech = kingdom?.tech || settlement.tech || {};
    if (!settlement.pendingBuild) {
      const type = chooseBuilding(world, settlement, { tech, era: kingdom?.era || 0, atWar: Boolean(kingdom?.atWar) });
      if (type) beginConstruction(world, settlement, type, { tech });
    } else {
      const pending = world.maps.buildings.get(settlement.pendingBuild);
      if (!pending) settlement.pendingBuild = null;
      else if (!pending.complete && pending.progress >= (pending.work || BUILDING_INFO[pending.type]?.work || 30)) {
        completeConstruction(world, pending);
        const info = BUILDING_INFO[pending.type];
        if (info?.important && ['market', 'workshop', 'blacksmith', 'barracks', 'watchtower', 'harbor', 'townHall', 'castle', 'mine', 'storage'].includes(pending.type)) {
          recordEvent(world, {
            key: 'built',
            category: 'settlement',
            params: { settlement: settlement.name, building: pending.type },
            severity: 1,
            settlementId: settlement.id,
            kingdomId: settlement.kingdomId,
            x: pending.x,
            y: pending.y,
          });
        }
        assignJobs(world, settlement);
      }
    }
  }
  // Famine is recorded from real stock, not a script.
  if (settlement.resources.food < settlement.population * 0.45 && world.tick - (settlement.lastFamineEvent || 0) > 720) {
    settlement.lastFamineEvent = world.tick;
    recordEvent(world, {
      key: 'famine',
      category: 'disaster',
      params: { settlement: settlement.name },
      severity: 2,
      settlementId: settlement.id,
      kingdomId: settlement.kingdomId,
      x: settlement.x,
      y: settlement.y,
    });
  }
}

export function abandonSettlement(world, settlement, reason = 'abandoned') {
  if (!settlement.alive) return;
  settlement.alive = false;
  releaseClaims(world, settlement);
  const kingdom = world.maps.kingdoms.get(settlement.kingdomId);
  if (kingdom) {
    kingdom.settlementIds = kingdom.settlementIds.filter((id) => id !== settlement.id);
    if (kingdom.capitalId === settlement.id) {
      const remaining = kingdom.settlementIds
        .map((id) => world.maps.settlements.get(id))
        .filter((candidate) => candidate?.alive)
        .sort((a, b) => b.population - a.population);
      kingdom.capitalId = remaining[0]?.id || 0;
      if (remaining[0]) remaining[0].capital = true;
    }
  }
  for (const buildingId of settlement.buildingIds) {
    const building = world.maps.buildings.get(buildingId);
    if (!building) continue;
    building.complete = false;
    building.active = false;
    building.ruined = true;
    building.hp = 0;
    building.ruinedAt = world.tick;
  }
  for (const human of world.humans) {
    if (human.alive && human.homeId === settlement.id) {
      human.homeId = 0;
      human.kingdomId = 0;
      human.objective = 'migrate';
    }
  }
  recordEvent(world, {
    key: 'abandoned',
    category: 'settlement',
    params: { settlement: settlement.name, reason },
    severity: 2,
    settlementId: settlement.id,
    kingdomId: settlement.kingdomId,
    x: settlement.x,
    y: settlement.y,
  });
  world.revision.borders += 1;
}

export function joinSettlement(world, human, settlement) {
  if (!settlement?.alive) return false;
  if (human.homeId && human.homeId !== settlement.id) {
    const previous = world.maps.settlements.get(human.homeId);
    if (previous) previous.population = Math.max(0, previous.population - 1);
  }
  human.homeId = settlement.id;
  human.kingdomId = settlement.kingdomId;
  human.objective = 'work';
  human.state = 'idle';
  human.path = null;
  human.targetIndex = -1;
  settlement.population += 1;
  if (world.tick - (settlement.lastJoinEvent || 0) > 480 && settlement.population > 5) {
    settlement.lastJoinEvent = world.tick;
    recordEvent(world, {
      key: 'newcomer',
      category: 'settlement',
      params: { settlement: settlement.name, name: human.name },
      severity: 0,
      settlementId: settlement.id,
      kingdomId: settlement.kingdomId,
      x: settlement.x,
      y: settlement.y,
    });
  }
  return true;
}

export function leaveSettlement(world, human) {
  const settlement = world.maps.settlements.get(human.homeId);
  if (settlement) settlement.population = Math.max(0, settlement.population - 1);
  human.homeId = 0;
  human.kingdomId = 0;
  human.occupation = 'forager';
  human.objective = 'migrate';
  return settlement;
}
