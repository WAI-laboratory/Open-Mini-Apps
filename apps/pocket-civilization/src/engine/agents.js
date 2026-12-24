/**
 * Human behaviour. A utility pass chooses one short objective at a time from
 * local information: eat, gather, build, work, rest, start a family, migrate or
 * move on. No agent ever reads the whole world map.
 */

import {
  DAYS_PER_YEAR, MAX_HUMANS, isLandCode,
  forageValue, woodValue, stoneValue, ironValue, fishValue,
} from './terrain.js';
import {
  ANIMAL_INFO, ageOf, clamp, createHuman, removeHuman,
} from './entities.js';
import { findPath } from './pathfinding.js';
import { BUILDING_INFO, countBuildings, housingCapacity } from './buildings.js';
import {
  addResource, assignJobs, foundBandSettlement, foundSettlement, joinSettlement,
  leaveSettlement, isCoastal, updatePopulation,
} from './settlements.js';
import { humanIndex as getHumanIndex, animalIndex } from './spatial.js';
import { recordEvent } from './history.js';
import { siteScore } from './worldgen.js';
import { isPlayer } from './campaign-state.js';

const HUNGER_RATE = 1.15;
const FOOD_RESTORE = 48;
const BASE_SPEED = 0.19;
const MATING_COOLDOWN = DAYS_PER_YEAR * 1.0;

function isClose(human, x, y, radius) {
  return (human.x - x) ** 2 + (human.y - y) ** 2 <= radius * radius;
}

function clearGoal(human) {
  human.path = null;
  human.pathIndex = 0;
  human.goalIndex = -1;
  human.goalKind = '';
  human.targetX = null;
  human.targetY = null;
}

function setGoal(world, human, x, y, kind, { limit = 340 } = {}) {
  const size = world.size;
  const tx = clamp(Math.floor(x), 0, size - 1);
  const ty = clamp(Math.floor(y), 0, size - 1);
  const goalIndex = ty * size + tx;
  const startIndex = clamp(Math.floor(human.y), 0, size - 1) * size + clamp(Math.floor(human.x), 0, size - 1);
  if (!isLandCode(world.terrain[goalIndex])) return false;
  if (startIndex === goalIndex) {
    human.path = [];
    human.pathIndex = 0;
    human.goalIndex = goalIndex;
    human.goalKind = kind;
    human.targetX = tx + 0.5;
    human.targetY = ty + 0.5;
    return true;
  }
  const path = findPath(world, startIndex, goalIndex, { limit });
  if (!path) {
    human.path = null;
    human.goalIndex = -1;
    human.goalKind = '';
    return false;
  }
  human.path = path;
  human.pathIndex = 0;
  human.goalIndex = goalIndex;
  human.goalKind = kind;
  human.targetX = tx + 0.5;
  human.targetY = ty + 0.5;
  return true;
}

function arrivedAtGoal(human) {
  if (human.goalIndex < 0) return false;
  if (human.path && human.pathIndex < human.path.length) return false;
  return isClose(human, human.targetX ?? human.x, human.targetY ?? human.y, 1.1);
}

function eatFromInventory(world, human) {
  if (human.hunger < 48) return false;
  if (human.inventory.food < 1) return false;
  human.inventory.food -= 1;
  human.hunger = Math.max(0, human.hunger - FOOD_RESTORE);
  human.nextEatTick = world.tick + 6;
  return true;
}

function eatFromHome(world, human) {
  if (human.hunger < 52) return false;
  const settlement = world.maps.settlements.get(human.homeId);
  if (!settlement || !settlement.alive) return false;
  const distance = Math.hypot(human.x - settlement.x, human.y - settlement.y);
  if (distance > 11) return false;
  if (settlement.resources.food < 0.9) return false;
  settlement.resources.food = Math.max(0, settlement.resources.food - 1);
  human.hunger = Math.max(0, human.hunger - FOOD_RESTORE);
  return true;
}

function die(world, human, cause = 'age') {
  if (!human.alive) return;
  removeHuman(world, human);
  world.stats.deaths += 1;
  let kingdom = null;
  for (const candidate of world.kingdoms) {
    if (candidate.active && candidate.leaderId === human.id) {
      kingdom = candidate;
      break;
    }
  }
  if (kingdom) {
    recordEvent(world, {
      key: 'leaderDied',
      category: 'succession',
      params: { name: human.name, kingdom: kingdom.name, age: Math.floor(ageOf(world, human)), cause },
      severity: 2,
      kingdomId: kingdom.id,
      settlementId: kingdom.capitalId,
      x: kingdom.capitalId ? world.maps.settlements.get(kingdom.capitalId)?.x : human.x,
      y: kingdom.capitalId ? world.maps.settlements.get(kingdom.capitalId)?.y : human.y,
    });
  }
}

function updateNeeds(world, human) {
  human.hunger = Math.min(100, human.hunger + HUNGER_RATE);
  human.energy = Math.max(0, human.energy - (human.path ? 0.07 : 0.025));
  if (human.hunger > 55) eatFromInventory(world, human);
  if (human.hunger > 60) eatFromHome(world, human);
  if (human.hunger > 82) {
    human.health = Math.max(0, human.health - 0.16);
  } else if (human.hunger < 45 && human.health < 100) {
    human.health = Math.min(100, human.health + 0.012);
  }
  if (human.energy < 4) human.health = Math.max(0, human.health - 0.015);
  const age = ageOf(world, human);
  if (age > 100 || human.health <= 0) {
    die(world, human, age > 100 ? 'age' : 'health');
    return false;
  }
  if (age > 60 + (human.id % 18)) {
    const over = age - (60 + (human.id % 18));
    if (world.rng.chance(0.00006 * over * over)) {
      die(world, human, 'age');
      return false;
    }
  }
  return true;
}

function depositInventory(world, human) {
  const settlement = world.maps.settlements.get(human.homeId);
  if (!settlement?.alive) return false;
  if (Math.hypot(human.x - settlement.x, human.y - settlement.y) > 3.4) {
    setGoal(world, human, settlement.x, settlement.y, 'deposit');
    human.objective = 'deposit';
    return true;
  }
  const add = (key, amount) => {
    if (amount <= 0) return;
    addResource(settlement, key, amount);
    world.stats.resourceProduced[key] = (world.stats.resourceProduced[key] || 0) + amount;
  };
  const keepFood = settlement.resources.food < settlement.population ? 1.5 : 0.5;
  add('food', Math.max(0, human.inventory.food - keepFood));
  add('wood', human.inventory.wood);
  add('stone', human.inventory.stone);
  add('iron', human.inventory.iron);
  add('tools', human.inventory.tools);
  add('weapons', human.inventory.weapons);
  add('goods', human.inventory.goods);
  human.inventory.food = Math.min(human.inventory.food, keepFood);
  for (const key of ['wood', 'stone', 'iron', 'tools', 'weapons', 'goods']) human.inventory[key] = 0;
  return false;
}

function findResource(world, human, kind, radius = 12) {
  const rng = world.rng;
  const size = world.size;
  const cx = Math.floor(human.x);
  const cy = Math.floor(human.y);
  let best = -1;
  let bestScore = 0;
  const attempts = kind === 'food' ? 56 : kind === 'wood' ? 76 : 60;
  for (let i = 0; i < attempts; i += 1) {
    const x = clamp(cx + rng.int(-radius, radius), 0, size - 1);
    const y = clamp(cy + rng.int(-radius, radius), 0, size - 1);
    const index = y * size + x;
    if (!isLandCode(world.terrain[index])) continue;
    let score = 0;
    if (kind === 'food') score = forageValue(world, index);
    else if (kind === 'wood') score = woodValue(world, index);
    else if (kind === 'stone') score = stoneValue(world, index);
    else if (kind === 'iron') score = ironValue(world, index);
    else if (kind === 'fish') {
      if (isCoastal(world, x, y)) {
        for (let dy = -1; dy <= 1; dy += 1) {
          for (let dx = -1; dx <= 1; dx += 1) {
            const nx = x + dx;
            const ny = y + dy;
            if (nx < 0 || ny < 0 || nx >= size || ny >= size) continue;
            score += fishValue(world, ny * size + nx);
          }
        }
      }
    }
    if (score <= 0) continue;
    const distance = Math.hypot(x - human.x, y - human.y);
    const weighted = score * 2.2 - distance * 0.1;
    if (weighted > bestScore) {
      bestScore = weighted;
      best = index;
    }
  }
  return best;
}

function startGather(world, human, kind) {
  const radius = kind === 'wood' ? 18 : kind === 'stone' || kind === 'iron' ? 16 : kind === 'fish' ? 14 : 13;
  const index = findResource(world, human, kind, radius);
  if (index < 0) return false;
  const x = (index % world.size) + 0.5;
  const y = Math.floor(index / world.size) + 0.5;
  if (!setGoal(world, human, x, y, `gather-${kind}`)) return false;
  human.objective = kind === 'food' ? 'forage' : kind === 'fish' ? 'fish' : kind === 'wood' ? 'wood' : kind === 'stone' ? 'stone' : 'iron';
  human.pendingGather = { kind, index };
  return true;
}

function harvest(world, human) {
  const pending = human.pendingGather;
  if (!pending) return;
  const index = clamp(pending.index, 0, world.terrain.length - 1);
  const settlement = world.maps.settlements.get(human.homeId);
  const kind = pending.kind;
  let gained = 0;
  if (kind === 'food') {
    gained = forageValue(world, index) * 2;
    if (gained > 0) {
      world.vegetation[index] = Math.max(0, world.vegetation[index] - 8);
      human.inventory.food += gained;
    }
  } else if (kind === 'fish') {
    gained = 2 + world.rng.int(0, 2);
    human.inventory.food += gained;
  } else if (kind === 'wood') {
    gained = woodValue(world, index) * 2;
    if (gained > 0) {
      world.vegetation[index] = Math.max(0, world.vegetation[index] - 12);
      human.inventory.wood += gained;
    }
  } else if (kind === 'stone') {
    gained = stoneValue(world, index);
    human.inventory.stone += gained;
  } else if (kind === 'iron') {
    gained = ironValue(world, index);
    human.inventory.iron += gained;
  }
  if (gained > 0) world.revision.vegetation += 1;
  human.pendingGather = null;
  human.hunger = Math.min(100, human.hunger + 1.2);
  if (settlement) {
    human.objective = 'deposit';
    human.goalIndex = -1;
    human.path = null;
    human.pathIndex = 0;
    setGoal(world, human, settlement.x, settlement.y, 'deposit');
    human.thinkAt = world.tick + 2;
  } else {
    human.thinkAt = world.tick + 4;
    human.goalIndex = -1;
  }
}

function findHunt(world, human, radius = 12) {
  const index = animalIndex(world);
  const near = index.query(human.x, human.y, radius);
  let best = null;
  let bestDistance = Infinity;
  for (const animal of near) {
    if (!animal.alive) continue;
    const info = ANIMAL_INFO[animal.kind];
    if (!info || (animal.kind === 'wolf' || animal.kind === 'bear') && !human.soldier) continue;
    const d = Math.hypot(animal.x - human.x, animal.y - human.y);
    if (d < bestDistance) {
      best = animal;
      bestDistance = d;
    }
  }
  return best;
}

function startHunt(world, human) {
  const prey = findHunt(world, human, 13);
  if (!prey) return false;
  if (!setGoal(world, human, prey.x, prey.y, 'hunt')) return false;
  human.objective = 'hunt';
  human.huntId = prey.id;
  return true;
}

function finishHunt(world, human) {
  const prey = world.maps.animals.get(human.huntId);
  human.huntId = 0;
  if (!prey || !prey.alive) return false;
  if (Math.hypot(prey.x - human.x, prey.y - human.y) > 2.6) return false;
  const info = ANIMAL_INFO[prey.kind];
  prey.health = 0;
  prey.alive = false;
  world.maps.animals.delete(prey.id);
  human.inventory.food += info.food;
  world.stats.resourceProduced.food = (world.stats.resourceProduced.food || 0) + info.food;
  world.stats.hunted = (world.stats.hunted || 0) + 1;
  const home = world.maps.settlements.get(human.homeId);
  if (home) home.lastHuntTick = world.tick;
  human.hunger = Math.min(100, human.hunger + 2);
  return true;
}

function nearestOpenSettlement(world, human, radius = 24) {
  let best = null;
  let bestScore = -Infinity;
  for (const settlement of world.settlements) {
    if (!settlement.alive) continue;
    const d = Math.hypot(settlement.x - human.x, settlement.y - human.y);
    if (d > radius) continue;
    const housing = housingCapacity(world, settlement);
    const pressure = housing - settlement.population;
    const food = settlement.resources.food - settlement.population * 0.4;
    const score = pressure * 4 + food * 0.7 - d * 0.9 + settlement.stability * 0.15;
    if (score > bestScore) {
      bestScore = score;
      best = settlement;
    }
  }
  return best;
}

function nearestBandMember(world, human, radius = 8) {
  const list = [];
  for (const other of world.humans) {
    if (!other.alive || other.id === human.id || other.homeId || other.unitId) continue;
    if (ageOf(world, other) < 14) continue;
    if (Math.hypot(other.x - human.x, other.y - human.y) <= radius) list.push(other);
  }
  return list;
}

function foundFromBand(world, human, members) {
  const group = [human, ...members].slice(0, 6);
  if (!group.length) return false;
  const settlement = foundBandSettlement(world, human, group);
  if (!settlement) return false;
  human.objective = 'lead';
  human.state = 'founded';
  return true;
}

function considerSettling(world, human) {
  const nearby = nearestOpenSettlement(world, human, 22);
  const band = nearestBandMember(world, human, 8);
  const adults = [human, ...band];
  const leader = adults.slice().sort((a, b) => ageOf(world, b) - ageOf(world, a))[0];
  if (adults.length >= 2 && leader.id === human.id && world.tick > 24) {
    const index = Math.floor(human.y) * world.size + Math.floor(human.x);
    if (siteScore(world, index) > 4 && world.rng.chance(0.035)) {
      if (foundFromBand(world, human, band)) return true;
    }
  }
  if (nearby && adults.length <= 1) {
    if (Math.hypot(nearby.x - human.x, nearby.y - human.y) < 2.2) {
      if (joinSettlement(world, human, nearby)) return true;
    } else {
      setGoal(world, human, nearby.x, nearby.y, 'join');
      human.objective = 'migrate';
      return true;
    }
  }
  return false;
}

function workBuilding(world, human, settlement, type) {
  let best = null;
  let bestDistance = Infinity;
  for (const id of settlement.buildingIds) {
    const building = world.maps.buildings.get(id);
    if (!building || !building.complete) continue;
    if (type && building.type !== type) continue;
    const d = Math.hypot(building.x + 0.5 - human.x, building.y + 0.5 - human.y);
    if (d < bestDistance) {
      bestDistance = d;
      best = building;
    }
  }
  if (!best) {
    if (Math.hypot(settlement.x - human.x, settlement.y - human.y) > 3) {
      setGoal(world, human, settlement.x, settlement.y, 'home');
      human.objective = 'return';
      return true;
    }
    human.objective = 'idle';
    return false;
  }
  const offset = ((human.id % 5) - 2) * 0.35;
  if (setGoal(world, human, best.x + 0.5 + offset, best.y + 0.5 + offset, 'work')) {
    human.objective = human.occupation === 'farmer' ? 'farm'
      : human.occupation === 'lumberjack' ? 'wood'
        : human.occupation === 'miner' ? 'mine'
          : human.occupation === 'fisher' ? 'fish'
            : human.occupation === 'trader' ? 'trade'
              : human.occupation === 'scholar' ? 'study'
                : human.occupation === 'soldier' ? 'patrol' : 'work';
    human.workBuildingId = best.id;
    return true;
  }
  return false;
}

function chooseGather(world, human, settlement) {
  const population = Math.max(1, settlement.population);
  const needed = [];
  if (settlement.resources.food < population * 1.8 + 3 || human.inventory.food < 1) needed.push('food');
  if (settlement.resources.wood < 12 && (settlement.pendingBuild || settlement.resources.wood < 4)) needed.push('wood');
  if (settlement.resources.stone < 9) needed.push('stone');
  const kingdom = world.maps.kingdoms.get(settlement.kingdomId);
  if ((kingdom?.tech?.mining || 0) >= 1 && settlement.resources.iron < 8) needed.push('iron');
  const occupationPreference = human.occupation === 'lumberjack' ? 'wood'
    : human.occupation === 'miner' ? 'stone'
      : human.occupation === 'hunter' ? 'hunt'
        : human.occupation === 'fisher' ? 'fish' : null;
  if (needed.includes(occupationPreference)) needed.unshift(occupationPreference);
  if (occupationPreference === 'hunt') {
    if (startHunt(world, human)) return true;
  } else if (occupationPreference === 'fish') {
    if (startGather(world, human, 'fish')) return true;
  } else if (occupationPreference) {
    if (startGather(world, human, occupationPreference)) return true;
  }
  for (const kind of needed) {
    if (kind === 'food' && settlement.resources.food < population * 1.4 && human.occupation === 'hunter') {
      if (startHunt(world, human)) return true;
    }
    if (startGather(world, human, kind)) return true;
  }
  if (human.occupation === 'hunter' && startHunt(world, human)) return true;
  if (startGather(world, human, 'food')) return true;
  if (startGather(world, human, 'wood')) return true;
  // Last resort: explore a little.
  const angle = world.rng.range(0, Math.PI * 2);
  const x = clamp(human.x + Math.cos(angle) * world.rng.range(3, 8), 1, world.size - 2);
  const y = clamp(human.y + Math.sin(angle) * world.rng.range(3, 8), 1, world.size - 2);
  if (setGoal(world, human, x, y, 'explore')) {
    human.objective = 'explore';
    return true;
  }
  return false;
}

function buildAtSite(world, human, settlement) {
  const building = world.maps.buildings.get(settlement.pendingBuild);
  if (!building || building.complete) {
    human.objective = 'idle';
    return false;
  }
  if (isPlayer(world, settlement.kingdomId)) {
    // Player construction advances through city production, not workers.
    if (Math.hypot(building.x + 0.5 - human.x, building.y + 0.5 - human.y) < 2.2) {
      human.objective = 'build';
      human.state = 'building';
    } else if (setGoal(world, human, building.x + 0.5, building.y + 0.5, 'build')) {
      human.objective = 'build';
    }
    return true;
  }
  if (Math.hypot(building.x + 0.5 - human.x, building.y + 0.5 - human.y) < 2.2) {
    const total = building.work || BUILDING_INFO[building.type]?.work || 30;
    building.progress = Math.min(total, building.progress + 2.2 + human.traits.industry * 0.01);
    human.objective = 'build';
    human.state = 'building';
    human.energy = Math.max(0, human.energy - 0.12);
    if (building.progress >= total) {
      building.complete = true;
      building.active = true;
      building.builtTick = world.tick;
      settlement.pendingBuild = null;
      const info = BUILDING_INFO[building.type];
      human.objective = 'buildDone';
      if (info?.important && ['market', 'workshop', 'blacksmith', 'barracks', 'watchtower', 'harbor', 'townHall', 'castle', 'mine', 'storage'].includes(building.type)) {
        recordEvent(world, {
          key: 'built',
          category: 'settlement',
          params: { settlement: settlement.name, building: building.type },
          severity: 1,
          settlementId: settlement.id,
          kingdomId: settlement.kingdomId,
          x: building.x,
          y: building.y,
        });
      }
      assignJobs(world, settlement);
      updatePopulation(world, settlement);
    }
    return true;
  }
  if (setGoal(world, human, building.x + 0.5, building.y + 0.5, 'build')) {
    human.objective = 'build';
    return true;
  }
  return false;
}

function considerFamily(world, human, settlement) {
  if (human.sex !== 'f') return false;
  if (!settlement?.alive) return false;
  const age = ageOf(world, human);
  if (age < 17 || age > 40) return false;
  if (world.tick - (human.lastBirthTick || 0) < MATING_COOLDOWN) return false;
  const partner = world.maps.humans.get(human.partnerId);
  if (!partner?.alive) {
    human.partnerId = 0;
    return false;
  }
  if (partner.homeId !== human.homeId) return false;
  if (human.hunger > 48 || human.health < 54) return false;
  if (settlement.housingCap <= settlement.population + 1) return false;
  if (settlement.resources.food < Math.max(4, settlement.population * 0.7)) return false;
  const kingdom = world.maps.kingdoms.get(settlement.kingdomId);
  const medicine = kingdom?.tech?.medicine || 0;
  if (!world.rng.chance(0.11 * (1 + medicine * 0.06))) return false;
  if (world.humans.length >= MAX_HUMANS) return false;
  const child = createHuman(world, {
    x: human.x,
    y: human.y,
    age: 0,
    homeId: settlement.id,
    kingdomId: settlement.kingdomId,
  });
  child.occupation = 'child';
  child.motherId = human.id;
  child.fatherId = partner.id;
  human.lastBirthTick = world.tick;
  human.childCount += 1;
  partner.childCount += 1;
  world.stats.births += 1;
  world.stats.totalPopulationEver += 1;
  settlement.population += 1;
  human.hunger = Math.min(100, human.hunger + 6);
  human.energy = Math.max(0, human.energy - 10);
  human.objective = 'family';
  return true;
}

function pairUp(world, human) {
  if (human.partnerId) return false;
  const age = ageOf(world, human);
  if (age < 16 || age > 60) return false;
  let near = getHumanIndex(world).query(human.x, human.y, 12);
  if (!near.some((other) => other.alive && other.id !== human.id && other.sex !== human.sex && !other.partnerId && other.homeId === human.homeId && !other.unitId)) {
    near = world.humans.filter((other) => other.alive && other.id !== human.id && !other.unitId);
  }
  for (const other of near) {
    if (!other.alive || other.id === human.id || other.partnerId || other.unitId) continue;
    if (other.sex === human.sex) continue;
    if (ageOf(world, other) < 16) continue;
    if (other.homeId !== human.homeId) continue;
    if (other.health < 45) continue;
    human.partnerId = other.id;
    other.partnerId = human.id;
    human.objective = 'family';
    return true;
  }
  // If the local settlement has no partner, look for one in a nearby home.
  // One of them actually walks to the other settlement.
  let routeChecks = 0;
  for (const other of world.humans) {
    if (!other.alive || other.id === human.id || other.partnerId || other.unitId) continue;
    if (other.sex === human.sex) continue;
    const otherAge = ageOf(world, other);
    if (otherAge < 16 || otherAge > 52) continue;
    if (!other.homeId || other.homeId === human.homeId) continue;
    if (other.health < 45) continue;
    if (Math.hypot(other.x - human.x, other.y - human.y) > 26) continue;
    const otherHome = world.maps.settlements.get(other.homeId);
    if (!otherHome?.alive) continue;
    // Do not send someone across an impassable sea to a partner they can
    // never reach. A failed route simply leaves both looking elsewhere.
    const startIndex = clamp(Math.floor(human.y), 0, world.size - 1) * world.size + clamp(Math.floor(human.x), 0, world.size - 1);
    const goalIndex = clamp(Math.floor(otherHome.y), 0, world.size - 1) * world.size + clamp(Math.floor(otherHome.x), 0, world.size - 1);
    routeChecks += 1;
    if (routeChecks > 4) break;
    if (!findPath(world, startIndex, goalIndex, { limit: 420 })) continue;
    human.partnerId = other.id;
    other.partnerId = human.id;
    if (human.occupation !== 'leader' && human.homeId) {
      leaveSettlement(world, human);
      human.migrateTo = other.homeId;
      human.goalKind = '';
      human.goalIndex = -1;
      human.path = null;
      human.objective = 'migrate';
    }
    return true;
  }
  return false;
}

function migrate(world, human, settlement) {
  const target = nearestOpenSettlement(world, human, 30);
  if (!target || target.id === settlement.id) return false;
  if (housingCapacity(world, target) <= target.population + 2) return false;
  if (Math.hypot(target.x - human.x, target.y - human.y) < 2.2) {
    leaveSettlement(world, human);
    return joinSettlement(world, human, target);
  }
  if (leaveSettlement(world, human)) {
    if (setGoal(world, human, target.x, target.y, 'migrate')) {
      human.objective = 'migrate';
      human.migrateTo = target.id;
      return true;
    }
  }
  return false;
}

function decide(world, human) {
  human.lastThinkTick = world.tick;
  const age = ageOf(world, human);
  if (age >= 14 && human.occupation === 'child') human.occupation = 'forager';
  let settlement = world.maps.settlements.get(human.homeId);
  if (!settlement?.alive) {
    human.homeId = 0;
    human.kingdomId = 0;
    settlement = null;
  }
  if (human.energy < 16 || human.health < 34) {
    if (settlement) {
      if (Math.hypot(human.x - settlement.x, human.y - settlement.y) < 2.8) {
        human.resting = true;
        human.objective = 'rest';
        human.thinkAt = world.tick + 20;
        return;
      }
      if (setGoal(world, human, settlement.x, settlement.y, 'rest')) {
        human.objective = 'return';
        human.resting = true;
        human.thinkAt = world.tick + 10;
        return;
      }
    }
    human.resting = true;
    human.objective = 'rest';
    human.thinkAt = world.tick + 12;
    return;
  }
  if (human.resting) {
    if (human.energy < 72 && human.health < 72) {
      human.energy = Math.min(100, human.energy + 2.5);
      human.health = Math.min(100, human.health + 0.4);
      human.objective = 'rest';
      human.thinkAt = world.tick + 8;
      return;
    }
    human.resting = false;
  }
  if (human.hunger > 60) {
    if (eatFromInventory(world, human) || eatFromHome(world, human)) {
      human.thinkAt = world.tick + 3;
      return;
    }
  }
  if (human.pendingGather) {
    // Arrived at a resource tile and needs to harvest.
    if (arrivedAtGoal(human)) {
      harvest(world, human);
      return;
    }
  }
  if (human.huntId && arrivedAtGoal(human)) {
    if (finishHunt(world, human)) {
      human.thinkAt = world.tick + 2;
      if (settlement) {
        setGoal(world, human, settlement.x, settlement.y, 'deposit');
        human.objective = 'deposit';
      }
      return;
    }
  }
  if (!settlement) {
    if (human.migrateTo) {
      const target = world.maps.settlements.get(human.migrateTo);
      if (target?.alive) {
        if (Math.hypot(target.x - human.x, target.y - human.y) < 2.4) {
          human.migrateTo = 0;
          if (joinSettlement(world, human, target)) return;
        }
        if (setGoal(world, human, target.x, target.y, 'migrate')) {
          human.objective = 'migrate';
          return;
        }
      } else {
        human.migrateTo = 0;
      }
    }
    if (considerSettling(world, human)) return;
    if (startGather(world, human, 'food')) return;
    if (startHunt(world, human)) return;
    if (startGather(world, human, 'wood')) return;
    human.objective = 'wander';
    return;
  }
  const nearSettlement = Math.hypot(human.x - settlement.x, human.y - settlement.y) < 4;
  if (human.occupation === 'child') {
    human.objective = 'child';
    human.thinkAt = world.tick + world.rng.int(20, 50);
    if (world.rng.chance(0.3)) {
      const angle = world.rng.range(0, Math.PI * 2);
      setGoal(world, human, settlement.x + Math.cos(angle) * 3, settlement.y + Math.sin(angle) * 3, 'play');
    }
    return;
  }
  if (age > 64 && world.rng.chance(0.3)) {
    human.objective = 'rest';
    human.thinkAt = world.tick + 20;
    return;
  }
  if (human.sex === 'f') {
    pairUp(world, human);
    if (considerFamily(world, human, settlement)) return;
  }
  if (human.occupation === 'builder' && settlement.pendingBuild) {
    if (buildAtSite(world, human, settlement)) return;
  }
  // Scarcity overrides ordinary work.
  if (settlement.resources.food < settlement.population * 1.2) {
    if (chooseGather(world, human, settlement)) return;
  }
  const inventoryHasGoods = human.inventory.wood + human.inventory.stone + human.inventory.iron > 0.1;
  const excessFood = human.inventory.food > 3.5;
  if ((inventoryHasGoods || excessFood) && !nearSettlement) {
    depositInventory(world, human);
    return;
  }
  if (nearSettlement && (inventoryHasGoods || excessFood)) {
    depositInventory(world, human);
  }
  if (settlement.stability < 24 && world.rng.chance(0.02)) {
    if (migrate(world, human, settlement)) return;
  }
  if (settlement.migrationPushUntil > world.tick && world.rng.chance(0.08)) {
    if (migrate(world, human, settlement)) return;
  }
  if (settlement.pendingBuild && human.occupation === 'builder') {
    if (buildAtSite(world, human, settlement)) return;
  }
  if (human.occupation === 'soldier') {
    if (world.rng.chance(0.25) && startHunt(world, human)) return;
    if (workBuilding(world, human, settlement, 'barracks')) return;
    if (workBuilding(world, human, settlement, 'watchtower')) return;
  }
  if (human.occupation === 'leader') {
    if (Math.hypot(human.x - settlement.x, human.y - settlement.y) < 3.2) {
      human.objective = 'lead';
      human.stabilityBonus = 0.02;
      human.thinkAt = world.tick + world.rng.int(20, 45);
      return;
    }
    if (setGoal(world, human, settlement.x, settlement.y, 'lead')) {
      human.objective = 'return';
      return;
    }
  }
  const jobBuilding = human.occupation === 'farmer' ? 'farm'
    : human.occupation === 'lumberjack' ? 'lumberCamp'
      : human.occupation === 'miner' ? 'mine'
        : human.occupation === 'fisher' ? 'harbor'
          : human.occupation === 'trader' ? 'market'
            : human.occupation === 'scholar' ? 'workshop' : null;
  if (jobBuilding && countBuildings(world, settlement, jobBuilding) > 0) {
    if (workBuilding(world, human, settlement, jobBuilding)) return;
  }
  if (world.tick - (settlement.lastHuntTick || 0) > 220
    && ((human.occupation === 'hunter' && settlement.resources.food < settlement.population * 1.5)
      || settlement.resources.food < settlement.population * 0.8
      || human.inventory.food < 1)) {
    if (startHunt(world, human)) return;
  }
  if (human.occupation === 'fisher' || (isCoastal(world, settlement.x, settlement.y) && settlement.resources.food < settlement.population * 3)) {
    if (startGather(world, human, 'fish')) return;
  }
  const gatherKind = human.occupation === 'lumberjack' ? 'wood'
    : human.occupation === 'miner' ? (world.rng.chance(0.25) ? 'iron' : 'stone')
      : settlement.resources.wood < 6 ? 'wood'
        : settlement.resources.stone < 5 ? 'stone'
          : 'food';
  if (startGather(world, human, gatherKind)) return;
  human.objective = 'idle';
  human.thinkAt = world.tick + world.rng.int(10, 25);
}

export function advanceHuman(world, human) {
  if (!human.path || human.pathIndex >= human.path.length) return;
  const node = human.path[human.pathIndex];
  const tx = (node % world.size) + 0.5;
  const ty = Math.floor(node / world.size) + 0.5;
  const dx = tx - human.x;
  const dy = ty - human.y;
  const distance = Math.hypot(dx, dy);
  const index = Math.floor(human.y) * world.size + Math.floor(human.x);
  const road = world.roads[index] > 0 ? 1.45 : 1;
  const home = human.homeId ? world.maps.settlements.get(human.homeId) : null;
  const kingdom = home ? world.maps.kingdoms.get(home.kingdomId) : null;
  const transport = 1 + Math.min(0.28, (kingdom?.tech?.transport || 0) * 0.03);
  const speed = BASE_SPEED * road * transport * (human.energy < 25 ? 0.65 : 1) * (human.hunger > 85 ? 0.7 : 1);
  if (distance <= speed || distance < 0.02) {
    human.x = tx;
    human.y = ty;
    human.pathIndex += 1;
    if (human.pathIndex >= human.path.length) {
      human.path = null;
      human.pathIndex = 0;
    }
  } else {
    human.x += (dx / distance) * speed;
    human.y += (dy / distance) * speed;
  }
  human.x = clamp(human.x, 0.5, world.size - 0.5);
  human.y = clamp(human.y, 0.5, world.size - 0.5);
}

export function updateHuman(world, human) {
  if (!human.alive) return;
  if (!updateNeeds(world, human)) return;
  if (human.hunger > 62 && (eatFromInventory(world, human) || eatFromHome(world, human))) {
    // Eating is instantaneous; the next decision can wait a moment.
    human.thinkAt = Math.min(human.thinkAt, world.tick + 3);
  }
  if (human.resting && human.goalKind !== 'rest') {
    // Walk back to the settlement before resting.
    if (human.homeId) {
      const settlement = world.maps.settlements.get(human.homeId);
      if (settlement && Math.hypot(settlement.x - human.x, settlement.y - human.y) < 3) human.resting = true;
    }
  }
  if (human.resting) {
    human.energy = Math.min(100, human.energy + 1.3);
    human.health = Math.min(100, human.health + 0.22);
    human.objective = 'rest';
  }
  if (human.goalKind?.startsWith('gather') && arrivedAtGoal(human) && human.pendingGather) {
    harvest(world, human);
  }
  advanceHuman(world, human);
  if (world.tick >= human.thinkAt) {
    human.thinkAt = world.tick + world.rng.int(8, 22);
    decide(world, human);
  }
}

export function humanTick(world) {
  for (const human of world.humans) {
    if (human.alive && !human.unitId) updateHuman(world, human);
  }
}

/** A human leader can send a family out to settle new land. */
export function pioneerTick(world) {
  if (world.humans.length >= MAX_HUMANS) return;
  const aliveSettlements = world.settlements.filter((settlement) => settlement.alive).length;
  if (aliveSettlements >= (world.size <= 128 ? 10 : world.size <= 192 ? 14 : 18)) return;
  for (const settlement of world.settlements) {
    if (!settlement.alive) continue;
    if (isPlayer(world, settlement.kingdomId)) continue;
    if (world.tick - (settlement.lastPioneerTick || 0) < DAYS_PER_YEAR * 4) continue;
    if (settlement.population < 28 || settlement.stability < 45) continue;
    if (settlement.resources.food < settlement.population * 2.5 || settlement.resources.wood < 14) continue;
    if (!world.rng.chance(0.14)) continue;
    const candidates = [];
    for (const human of world.humans) {
      if (!human.alive || human.homeId !== settlement.id) continue;
      const age = ageOf(world, human);
      if (age < 18 || age > 44) continue;
      if (human.id === settlement.leaderId) continue;
      if (human.occupation === 'soldier' && world.maps.kingdoms.get(settlement.kingdomId)?.atWar) continue;
      candidates.push(human);
    }
    if (candidates.length < 2) continue;
    world.rng.shuffle(candidates);
    const settlers = [];
    for (const sex of ['f', 'm']) {
      const match = candidates.find((candidate) => candidate.sex === sex && !settlers.includes(candidate));
      if (match) settlers.push(match);
    }
    for (const candidate of candidates) {
      if (settlers.length >= 3) break;
      if (!settlers.includes(candidate)) settlers.push(candidate);
    }
    settlers.length = Math.min(3, settlers.length);
    const site = (() => {
      const rng = world.rng;
      for (let i = 0; i < 90; i += 1) {
        const angle = rng.range(0, Math.PI * 2);
        const distance = rng.range(10, 24);
        const x = Math.round(settlement.x + Math.cos(angle) * distance);
        const y = Math.round(settlement.y + Math.sin(angle) * distance);
        if (x < 0 || y < 0 || x >= world.size || y >= world.size) continue;
        const index = y * world.size + x;
        if (!isLandCode(world.terrain[index]) || world.claim[index]) continue;
        let tooClose = false;
        for (const other of world.settlements) {
          if (!other.alive) continue;
          if (Math.hypot(x - other.x, y - other.y) < 9) {
            tooClose = true;
            break;
          }
        }
        if (tooClose) continue;
        if (siteScore(world, index) < 6) continue;
        return { x: x + 0.5, y: y + 0.5 };
      }
      return null;
    })();
    if (!site) continue;
    settlement.resources.food -= 6;
    settlement.resources.wood -= 5;
    settlement.lastPioneerTick = world.tick;
    const child = foundSettlement(world, {
      x: site.x,
      y: site.y,
      founders: settlers,
      kingdomId: settlement.kingdomId,
      resources: { food: 10, wood: 8 },
      starter: ['farm'],
    });
    if (child) {
      recordEvent(world, {
        key: 'migration',
        category: 'settlement',
        params: { from: settlement.name, to: child.name },
        severity: 1,
        settlementId: child.id,
        kingdomId: child.kingdomId,
        x: child.x,
        y: child.y,
      });
    }
  }
}

export function activityLabelKey(human) {
  const map = {
    forager: 'forage', wood: 'wood', stone: 'stone', iron: 'iron', fish: 'fish',
    hunt: 'hunt', farm: 'farm', mine: 'mine', trade: 'trade', study: 'study',
    build: 'build', buildDone: 'build', deposit: 'deposit', rest: 'rest',
    family: 'family', child: 'child', explore: 'explore', migrate: 'migrate',
    patrol: 'patrol', lead: 'lead', return: 'return', idle: 'idle', wander: 'wander',
  };
  return map[human.objective] || 'idle';
}
