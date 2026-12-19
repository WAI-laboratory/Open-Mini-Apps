/**
 * Borderfall simulation.
 *
 * Pure JavaScript: no DOM, no timers, no storage. One call to `step(state)`
 * advances exactly one 100 ms game tick and returns the events that the UI and
 * renderer may react to. All randomness goes through `state.rng`, so a seed and
 * the same intents produce the same match. Typed arrays make the state
 * structured-clone friendly for IndexedDB.
 *
 * Rules are inspired by OpenFront.io; no upstream code is included. See
 * NOTICE.md and DESIGN.md.
 */

import {
  MAP_SIZES,
  MAP_TYPES,
  DIFFICULTIES,
  PERSONALITIES,
  canSpawnAt,
  isClaimable,
  isCoastal,
  isWater,
  nationNames,
  pickAiSpawns,
  suggestSpawn,
  tileX,
  tileY,
  waterLineClear,
} from './world.js';

export const TICK_MS = 100;
export const SAVE_VERSION = 1;
export const MIN_TROOPS = 500;

export const PLAYER_COLORS = [
  '#3D9BE9', // player blue
  '#E45756', // red
  '#F2B134', // amber
  '#7B61C9', // violet
  '#2AA876', // green
  '#E07A3F', // orange
  '#D65DB1', // magenta
  '#58C7C7', // cyan
  '#9C755F', // brown
  '#8C9A48', // olive
  '#C7617A', // rose
  '#6C8EBF', // steel
];

export const BUILDING_CAPS = { city: 6, port: 4, factory: 4, defense: 6, silo: 2 };

export const BUILDINGS = {
  city: {
    id: 'city',
    cost: (n) => Math.min(250_000, 32_000 * 2 ** n),
    countIn: 'city',
    buildTicks: 20,
    maxLevel: 3,
    upgradeBase: 42_000,
  },
  port: {
    id: 'port',
    cost: (n) => Math.min(250_000, 32_000 * 2 ** n),
    countIn: 'trade',
    buildTicks: 50,
    maxLevel: 3,
    upgradeBase: 42_000,
    coastal: true,
  },
  factory: {
    id: 'factory',
    cost: (n) => Math.min(250_000, 32_000 * 2 ** n),
    countIn: 'trade',
    buildTicks: 30,
    maxLevel: 3,
    upgradeBase: 32_000,
  },
  defense: {
    id: 'defense',
    cost: (n) => Math.min(60_000, 12_000 * (n + 1)),
    countIn: 'defense',
    buildTicks: 40,
    maxLevel: 1,
    upgradeBase: 0,
  },
  silo: {
    id: 'silo',
    cost: () => 250_000,
    countIn: 'silo',
    buildTicks: 100,
    maxLevel: 1,
    upgradeBase: 0,
  },
};

export const NUKE_TYPES = {
  atom: { id: 'atom', cost: 190_000, inner: 9, outer: 20, range: 140, flightTicks: 34, damage: 0.55 },
  hydro: { id: 'hydro', cost: 1_100_000, inner: 26, outer: 42, range: 180, flightTicks: 46, damage: 0.8 },
};

const COMMAND = {
  /** Multiplies the per-tile tick fractions. 1 would wipe a young realm in a second. */
  attackScale: 4.5,
  maxTilesPerTick: 22,
  minFraction: 0.018,
  neutralLossDivisor: 5,
  borderSeedLimit: 180,
  frontierLimit: 600,
  defenseRange: 30,
  defenseMag: 5,
  defenseCost: 3,
  falloutMag: 2.5,
  falloutCost: 2.5,
  falloutTicks: 600,
  boatRange: 145,
  minBuildingDistance: 4,
  landRushTicks: 70,
  landRushTilesPerTick: 3,
  startingTroops: 34_000,
  humanGoldPerTick: 240,
  botGoldBase: 120,
  factoryGoldPerTick: 26,
  cityTroopBonus: 250_000,
  attackGraceTicks: 900,
  humanGraceTicks: { easy: 3000, normal: 1800, hard: 900 },
  attackCooldownTicks: 30,
  maxPlayerAttacks: 6,
  maxAiAttacks: 2,
  traitorTicks: 300,
  maxAllies: 1,
  allianceTicks: 3_000,
  allianceRequestTicks: 220,
  overtimeStartMinutes: 6,
  overtimeDropPerMinute: 3,
  overtimeFloor: 30,
  winThreshold: 80,
};

const DIFFICULTY = {
  easy: { cap: 0.64, growth: 0.58, thinkMin: 48, thinkMax: 78, aggression: 0.82, nukes: false },
  normal: { cap: 0.84, growth: 0.82, thinkMin: 28, thinkMax: 48, aggression: 1, nukes: false },
  hard: { cap: 1, growth: 1.02, thinkMin: 17, thinkMax: 30, aggression: 1.18, nukes: true },
};

const PERSONALITY = {
  aggressive: { enemy: 0.64, neutral: 0.34, defense: 0.5, ally: 0.8 },
  defensive: { enemy: 0.34, neutral: 0.42, defense: 1.4, ally: 0.9 },
  expansionist: { enemy: 0.44, neutral: 0.58, defense: 0.9, ally: 1 },
};

const clamp = (value, low, high) => Math.max(low, Math.min(high, value));

function random(state) {
  state.rng = (state.rng + 0x6d2b79f5) >>> 0;
  let t = state.rng;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

function randomInt(state, max) {
  return Math.floor(random(state) * max);
}

function pick(state, list) {
  return list.length ? list[Math.floor(random(state) * list.length)] : null;
}

function distSq(world, a, b) {
  const dx = tileX(world, a) - tileX(world, b);
  const dy = tileY(world, a) - tileY(world, b);
  return dx * dx + dy * dy;
}

function manhattan(world, a, b) {
  return Math.abs(tileX(world, a) - tileX(world, b)) + Math.abs(tileY(world, a) - tileY(world, b));
}

function neighbors(world, tile, out = []) {
  out.length = 0;
  const x = tileX(world, tile);
  const y = tileY(world, tile);
  if (x > 0) out.push(tile - 1);
  if (x + 1 < world.width) out.push(tile + 1);
  if (y > 0) out.push(tile - world.width);
  if (y + 1 < world.height) out.push(tile + world.width);
  return out;
}

function tileFree(world, tile) {
  return tile >= 0 && isClaimable(world, tile);
}

function playerOf(state, id) {
  return id >= 0 && id < state.players.length ? state.players[id] : null;
}

function alivePlayers(state) {
  return state.players.filter((player) => player.alive);
}

export function areAllied(state, a, b) {
  if (a === b) return true;
  return state.alliances.some((entry) => (entry.a === a && entry.b === b) || (entry.a === b && entry.b === a));
}

export function allianceExpiry(state, a, b) {
  const entry = state.alliances.find((one) => (one.a === a && one.b === b) || (one.a === b && one.b === a));
  return entry ? entry.expiresAt : 0;
}

function allyCount(state, id) {
  return state.alliances.filter((entry) => entry.a === id || entry.b === id).length;
}

function addAlliance(state, a, b) {
  if (a === b || areAllied(state, a, b)) return false;
  if (allyCount(state, a) >= COMMAND.maxAllies || allyCount(state, b) >= COMMAND.maxAllies) return false;
  state.alliances.push({ a, b, expiresAt: state.tick + COMMAND.allianceTicks, createdAt: state.tick });
  return true;
}

function removeAlliance(state, a, b) {
  state.alliances = state.alliances.filter((entry) => !((entry.a === a && entry.b === b) || (entry.a === b && entry.b === a)));
}

export function maxTroopsFor(state, player) {
  if (!player) return 0;
  if (state.config.sandbox && state.config.unlimited) return 1_000_000_000;
  let cityLevels = 0;
  for (const building of state.buildings) {
    if (building.owner === player.id && building.type === 'city') cityLevels += effectiveLevel(state, building);
  }
  const base = 2 * (Math.pow(Math.max(1, player.tiles), 0.6) * 1000 + 50_000) + cityLevels * COMMAND.cityTroopBonus;
  if (player.isHuman) return base;
  const profile = DIFFICULTY[player.difficulty] || DIFFICULTY.normal;
  return base * profile.cap;
}

export function troopGrowthFor(state, player) {
  const max = maxTroopsFor(state, player);
  // Above the cap (a city was lost, or land shrank) troops bleed away over a
  // few seconds instead of vanishing in a single tick.
  if (player.troops > max) return -Math.max(1, (player.troops - max) * 0.01);
  if (player.troops >= max) return 0;
  let add = 10 + Math.pow(Math.max(1, player.troops), 0.73) / 4;
  add *= 1 - player.troops / max;
  if (!player.isHuman) {
    const profile = DIFFICULTY[player.difficulty] || DIFFICULTY.normal;
    add *= profile.growth;
  }
  return Math.min(add, max - player.troops);
}

export function goldRateFor(state, player) {
  if (state.config.sandbox && state.config.unlimited) return 10_000;
  let rate = player.isHuman ? COMMAND.humanGoldPerTick : COMMAND.botGoldBase;
  for (const building of state.buildings) {
    if (building.owner !== player.id || building.type !== 'factory') continue;
    rate += COMMAND.factoryGoldPerTick * effectiveLevel(state, building);
  }
  if (!player.isHuman) {
    const profile = DIFFICULTY[player.difficulty] || DIFFICULTY.normal;
    rate *= 0.8 + profile.cap * 0.25;
  }
  return rate;
}

export function isComplete(state, building) {
  return state.tick >= building.completeAt;
}

/**
 * The level a building contributes right now. A new building gives nothing
 * until it is finished; an upgrade keeps paying the previous level while the
 * next one is under construction, so upgrading never costs what you had.
 */
export function effectiveLevel(state, building) {
  if (isComplete(state, building)) return building.level;
  return Math.max(0, building.level - 1);
}

export function buildingProgress(state, building) {
  const span = Math.max(1, building.completeAt - building.startedAt);
  return clamp((state.tick - building.startedAt) / span, 0, 1);
}

export function buildingsOf(state, playerId, type = null) {
  return state.buildings.filter((building) => building.owner === playerId && (!type || building.type === type));
}

function completedCount(state, player, group) {
  let count = 0;
  for (const building of state.buildings) {
    if (building.owner !== player.id) continue;
    const type = BUILDINGS[building.type];
    if (!type || type.countIn !== group) continue;
    count += 1;
  }
  return count;
}

export function costFor(state, player, typeId) {
  const type = BUILDINGS[typeId];
  if (!type || !player) return Infinity;
  return type.cost(completedCount(state, player, type.countIn));
}

export function upgradeCostFor(building) {
  const type = BUILDINGS[building.type];
  if (!type || type.maxLevel <= 1) return Infinity;
  return Math.floor(type.upgradeBase * building.level * 1.25);
}

export function populationOf(state, player) {
  if (!player) return 0;
  let cityLevels = 0;
  for (const building of state.buildings) {
    if (building.owner === player.id && building.type === 'city') cityLevels += effectiveLevel(state, building);
  }
  return Math.floor(player.tiles * 1200 + cityLevels * 25_000);
}

export function landShare(state, playerId) {
  const player = playerOf(state, playerId);
  if (!player || !state.world.landTiles) return 0;
  return (player.tiles / state.world.landTiles) * 100;
}

export function winThreshold(state) {
  const minutes = state.tick / 600;
  const start = state.config.overtimeStartMinutes ?? COMMAND.overtimeStartMinutes;
  if (minutes <= start) return COMMAND.winThreshold;
  const drop = Math.floor((minutes - start) * COMMAND.overtimeDropPerMinute);
  return Math.max(COMMAND.overtimeFloor, COMMAND.winThreshold - drop);
}

export function activePlayerAttacks(state, playerId) {
  return state.attacks.filter((attack) => attack.attacker === playerId);
}

export function describeTarget(state, tile) {
  const ownerId = state.owner[tile] ?? -1;
  const owner = playerOf(state, ownerId);
  const human = state.players[state.humanId];
  return {
    tile,
    ownerId,
    ownerName: owner ? owner.name : null,
    allied: ownerId >= 0 && areAllied(state, state.humanId, ownerId),
    ownerTiles: owner ? owner.tiles : 0,
    ownerTroops: owner ? Math.floor(owner.troops) : 0,
    relation: owner ? (areAllied(state, state.humanId, ownerId) ? 'ally' : 'enemy') : 'neutral',
    canAttack: canPlayerAttackTile(state, tile).ok,
    mode: canPlayerAttackTile(state, tile).mode,
    humanTroops: human ? Math.floor(human.troops) : 0,
    humanTiles: human ? human.tiles : 0,
  };
}

function canPlayerAttackTile(state, tile) {
  const human = state.players[state.humanId];
  if (!human || !human.alive) return { ok: false, mode: 'none', reason: 'dead' };
  if (!tileFree(state.world, tile)) return { ok: false, mode: 'none', reason: 'terrain' };
  const owner = state.owner[tile];
  if (owner === state.humanId) return { ok: false, mode: 'none', reason: 'own' };
  if (owner >= 0 && areAllied(state, state.humanId, owner)) return { ok: false, mode: 'none', reason: 'allied' };
  for (const next of neighbors(state.world, tile)) {
    if (state.owner[next] === state.humanId) return { ok: true, mode: 'land', reason: 'ok' };
  }
  if (!state.config.naval) return { ok: false, mode: 'none', reason: 'not-border' };
  if (!isCoastal(state.world, tile)) return { ok: false, mode: 'none', reason: 'not-border' };
  const launch = findBoatPort(state, human, tile);
  if (!launch) return { ok: false, mode: 'none', reason: 'no-port' };
  if (distSq(state.world, launch.tile, tile) > COMMAND.boatRange * COMMAND.boatRange) {
    return { ok: false, mode: 'none', reason: 'too-far' };
  }
  return { ok: true, mode: 'boat', reason: 'ok', port: launch };
}

export function canPlayerAttack(state, tile) {
  return canPlayerAttackTile(state, tile);
}

function captureTile(state, attackerId, tile, events) {
  const previous = state.owner[tile];
  if (previous === attackerId) return false;
  const attacker = playerOf(state, attackerId);
  if (!attacker || !attacker.alive) return false;
  if (previous >= 0) {
    const old = playerOf(state, previous);
    if (old) old.tiles = Math.max(0, old.tiles - 1);
    destroyBuildingOnTile(state, tile, events, 'captured');
  }
  state.owner[tile] = attackerId;
  attacker.tiles += 1;
  attacker.peakTiles = Math.max(attacker.peakTiles, attacker.tiles);
  attacker.stats.tilesCaptured += 1;
  state.mapDirty = true;
  events.push({ type: 'capture', tile, from: previous, to: attackerId });
  if (previous >= 0) {
    const old = playerOf(state, previous);
    if (old && old.tiles <= 0) eliminate(state, old, attackerId, events);
  }
  return true;
}

function destroyBuildingOnTile(state, tile, events, reason) {
  const index = state.buildings.findIndex((building) => building.tile === tile);
  if (index < 0) return null;
  const [building] = state.buildings.splice(index, 1);
  events.push({ type: 'buildingDestroyed', building, reason });
  return building;
}

function destroyAllBuildings(state, playerId, events) {
  const kept = [];
  for (const building of state.buildings) {
    if (building.owner === playerId) events.push({ type: 'buildingDestroyed', building, reason: 'eliminated' });
    else kept.push(building);
  }
  state.buildings = kept;
}

function eliminate(state, player, killerId, events) {
  if (!player.alive) return;
  player.alive = false;
  player.troops = 0;
  const gold = player.gold;
  player.gold = 0;
  const killer = playerOf(state, killerId);
  if (killer && killer.alive) killer.gold += Math.floor(gold * (player.isHuman ? 0.5 : 1));
  destroyAllBuildings(state, player.id, events);
  state.attacks = state.attacks.filter((attack) => attack.attacker !== player.id && attack.defender !== player.id);
  state.boats = state.boats.filter((boat) => boat.owner !== player.id);
  state.missiles = state.missiles.filter((missile) => missile.owner !== player.id);
  state.alliances = state.alliances.filter((entry) => entry.a !== player.id && entry.b !== player.id);
  state.allianceRequests = state.allianceRequests.filter((request) => request.from !== player.id && request.to !== player.id);
  player.tiles = 0;
  state.mapDirty = true;
  events.push({ type: 'eliminated', player: player.id, killer: killerId, gold });
}

function startAttack(state, attackerId, defenderId, targetTile, troops, events, extra = {}) {
  const attacker = playerOf(state, attackerId);
  if (!attacker || !attacker.alive) return null;
  const defender = playerOf(state, defenderId);
  if (defender && !defender.alive) return null;
  if (defender && areAllied(state, attackerId, defenderId)) return null;
  troops = Math.floor(troops);
  if (troops < MIN_TROOPS) return null;
  if (extra.free !== true && attacker.troops < troops) return null;
  const leaves = extra.leaves ?? 500;
  if (extra.free !== true && attacker.troops - troops < leaves) troops = Math.floor(attacker.troops - leaves);
  if (troops < MIN_TROOPS) return null;
  if (extra.free !== true) attacker.troops -= troops;
  const seeds = borderAgainst(state, attackerId, defenderId, targetTile);
  if (!seeds.length) {
    if (extra.free !== true) attacker.troops += troops;
    return null;
  }
  const attack = {
    id: state.next.attack++,
    attacker: attackerId,
    defender: defenderId,
    troops,
    startTroops: troops,
    target: targetTile,
    frontier: seeds,
    active: true,
    createdTick: state.tick,
    captures: 0,
    maxCaptures: defenderId === -1 ? (attacker.isHuman ? 180 : 90) : Number.MAX_SAFE_INTEGER,
    free: extra.free === true,
    beachhead: Boolean(extra.beachhead),
    source: extra.source ?? null,
  };
  state.attacks.push(attack);
  events.push({ type: 'attackStarted', attack, attacker: attackerId, defender: defenderId, target: targetTile });
  return attack;
}

/** The target side's tiles that touch the attacker. Nearest to the focus first. */
function borderAgainst(state, attackerId, defenderId, focus) {
  const world = state.world;
  const found = [];
  for (let tile = 0; tile < state.owner.length; tile += 1) {
    if (state.owner[tile] !== defenderId || !tileFree(world, tile)) continue;
    const next = neighbors(world, tile);
    for (const other of next) {
      if (state.owner[other] === attackerId) {
        found.push({ tile, d: distSq(world, tile, focus) });
        break;
      }
    }
  }
  found.sort((a, b) => a.d - b.d || a.tile - b.tile);
  return found.slice(0, COMMAND.borderSeedLimit).map((entry) => entry.tile);
}

// Pick an actual neutral border tile so the tutorial uses normal attack rules.
export function expansionTarget(state) {
  const human = state.players[state.humanId];
  if (!human?.alive || state.phase !== 'playing') return -1;
  // Prefer an upper border so the callout leaves the capital visible.
  const focus = Math.max(0, human.capital - 7 * state.world.width);
  return borderAgainst(state, human.id, -1, focus)[0] ?? -1;
}

function addFrontier(state, attack, tile) {
  if (tile < 0 || state.owner[tile] !== attack.defender) return;
  if (!tileFree(state.world, tile)) return;
  if (attack.frontier.includes(tile)) return;
  if (attack.frontier.length >= COMMAND.frontierLimit) {
    // Prune the fringe farthest from the focus so memory stays bounded.
    let worst = 0;
    let worstDistance = -1;
    for (let i = 0; i < attack.frontier.length; i += 1) {
      const d = distSq(state.world, attack.frontier[i], attack.target);
      if (d > worstDistance) {
        worstDistance = d;
        worst = i;
      }
    }
    if (distSq(state.world, tile, attack.target) >= worstDistance) return;
    attack.frontier.splice(worst, 1);
  }
  attack.frontier.push(tile);
}

function nextFrontierTile(state, attack) {
  let best = -1;
  let bestDistance = Infinity;
  for (let i = 0; i < attack.frontier.length; i += 1) {
    const tile = attack.frontier[i];
    if (state.owner[tile] !== attack.defender || !tileFree(state.world, tile)) continue;
    const d = distSq(state.world, tile, attack.target);
    if (d < bestDistance || (d === bestDistance && (best < 0 || tile < best))) {
      bestDistance = d;
      best = tile;
    }
  }
  return best;
}

function hasDefensePost(state, playerId, tile) {
  if (playerId < 0) return false;
  for (const building of state.buildings) {
    if (building.owner !== playerId || building.type !== 'defense' || !isComplete(state, building)) continue;
    if (manhattan(state.world, building.tile, tile) <= COMMAND.defenseRange + (building.level - 1) * 4) return true;
  }
  return false;
}

function attackLosses(state, attack, tile, defender) {
  const terrain = state.world.terrain[tile];
  let mag = terrain === 2 ? 100 : 80;
  let tileCost = terrain === 2 ? 20 : 16.5;
  if (defender && hasDefensePost(state, defender.id, tile)) {
    mag *= COMMAND.defenseMag;
    tileCost *= COMMAND.defenseCost;
  }
  if (state.fallout[tile] > state.tick) {
    mag *= COMMAND.falloutMag;
    tileCost *= COMMAND.falloutCost;
  }
  if (defender && defender.traitorUntil > state.tick) {
    // Betrayal leaves the traitor exposed for 30 seconds.
    mag *= 0.5;
    tileCost *= 0.8;
  }
  if (!defender) {
    return {
      attackerLoss: mag / COMMAND.neutralLossDivisor,
      defenderLoss: 0,
      fraction: clamp(2400 * tileCost / Math.max(1, attack.troops), 4, 80) / (Math.max(6, attack.frontier.length) * 2),
    };
  }
  const ratio = defender.troops / Math.max(1, attack.troops);
  const density = defender.troops / Math.max(1, defender.tiles);
  const attackerLoss = mag * clamp(ratio, 0.6, 2) * (0.463 + 0.0039 * density);
  const defenderLoss = defender.troops / Math.max(1, defender.tiles);
  const speedCost = (clamp(ratio, 0.82, 7.5) * clamp(ratio / 20, 1, 50)) / 8.55;
  const fraction = (speedCost * tileCost) / Math.max(8, attack.frontier.length);
  return { attackerLoss, defenderLoss, fraction: Math.max(COMMAND.minFraction, fraction) };
}

function advanceAttack(state, attack, events) {
  const attacker = playerOf(state, attack.attacker);
  const defender = playerOf(state, attack.defender);
  if (!attacker || !attacker.alive) return false;
  if (defender && !defender.alive) return false;
  if (defender && areAllied(state, attacker.id, defender.id)) {
    events.push({ type: 'attackBroken', attack: attack.id, byAlliance: true });
    return false;
  }
  if (defender && defender.tiles <= 0) return false;
  if (attack.troops < MIN_TROOPS) return false;
  if (attack.captures >= (attack.maxCaptures || Infinity)) return false;
  if (!attack.frontier.length) return false;

  let budget = attack.free ? 8 : 1;
  let captures = 0;
  while (budget > 0 && captures < COMMAND.maxTilesPerTick) {
    const tile = nextFrontierTile(state, attack);
    if (tile < 0) break;
    attack.frontier.splice(attack.frontier.indexOf(tile), 1);
    if (state.owner[tile] !== attack.defender) continue;
    if (!tileFree(state.world, tile)) continue;
    const touching = neighbors(state.world, tile).some((next) => state.owner[next] === attack.attacker);
    if (!touching) continue;

    const losses = attackLosses(state, attack, tile, defender);
    if (!attack.free) {
      attack.troops -= losses.attackerLoss;
      attacker.stats.troopsLost += losses.attackerLoss;
      if (attack.troops <= 0) {
        attack.troops = 0;
        return false;
      }
    }
    if (defender && losses.defenderLoss > 0) {
      const actual = Math.min(defender.troops, losses.defenderLoss);
      defender.troops -= actual;
      attacker.stats.troopsKilled += actual;
    }

    // The land changes hands only after the losses are paid.
    captureTile(state, attack.attacker, tile, events);
    attack.captures += 1;
    captures += 1;
    budget -= attack.free ? 1 : Math.max(COMMAND.minFraction, losses.fraction * COMMAND.attackScale);
    events.push({ type: 'front', tile, owner: attack.attacker, attacker: attack.attacker, defender: attack.defender });

    for (const next of neighbors(state.world, tile)) addFrontier(state, attack, next);
    if (defender && defender.tiles <= 0) break;
    if (attack.captures >= (attack.maxCaptures || Infinity)) break;
    if (!attack.frontier.length) break;
  }

  if (defender && defender.tiles <= 0) return false;
  if (attack.captures >= (attack.maxCaptures || Infinity)) return false;
  if (!attack.frontier.length) return false;
  return attack.troops >= MIN_TROOPS;
}

function endAttack(state, attack, events, refund = true) {
  const index = state.attacks.indexOf(attack);
  if (index < 0) return;
  state.attacks.splice(index, 1);
  const attacker = playerOf(state, attack.attacker);
  if (refund && attacker && attacker.alive && attack.troops > 0) {
    attacker.troops = Math.min(maxTroopsFor(state, attacker), attacker.troops + attack.troops);
  }
  events.push({ type: 'attackEnded', attack: attack.id, attacker: attack.attacker, defender: attack.defender });
}

function runAttacks(state, events) {
  for (const attack of [...state.attacks]) {
    if (!state.attacks.includes(attack)) continue;
    if (state.phase === 'ended') return;
    const alive = advanceAttack(state, attack, events);
    if (!alive) endAttack(state, attack, events, true);
  }
}

// MARK: - Land rush and neutral expansion

function expandOnce(state, player, events) {
  const world = state.world;
  let frontier = [];
  for (let tile = 0; tile < state.owner.length; tile += 1) {
    if (state.owner[tile] !== player.id) continue;
    for (const next of neighbors(world, tile)) {
      if (state.owner[next] === -1 && tileFree(world, next)) frontier.push(next);
    }
  }
  if (!frontier.length) return;
  for (let i = 0; i < COMMAND.landRushTilesPerTick && frontier.length; i += 1) {
    const at = Math.floor(random(state) * frontier.length);
    const tile = frontier.splice(at, 1)[0];
    const touching = neighbors(world, tile).some((next) => state.owner[next] === player.id);
    if (touching) captureTile(state, player.id, tile, events);
  }
}

// MARK: - Buildings

export function canPlaceBuilding(state, playerId, typeId, tile) {
  const player = playerOf(state, playerId);
  const type = BUILDINGS[typeId];
  if (!player || !player.alive || !type) return { ok: false, reason: 'type' };
  if ((BUILDING_CAPS[typeId] ?? Infinity) <= buildingsOf(state, playerId, typeId).length) return { ok: false, reason: 'limit' };
  if (tile < 0 || state.owner[tile] !== playerId) return { ok: false, reason: 'territory' };
  if (!tileFree(state.world, tile)) return { ok: false, reason: 'terrain' };
  if (type.coastal && !isCoastal(state.world, tile)) return { ok: false, reason: 'coast' };
  if (typeId === 'silo' && !state.config.nukes) return { ok: false, reason: 'disabled' };
  for (const building of state.buildings) {
    if (manhattan(state.world, building.tile, tile) < COMMAND.minBuildingDistance) return { ok: false, reason: 'space' };
  }
  return { ok: true, reason: 'ok' };
}

export function buildAt(state, playerId, typeId, tile, events = []) {
  const player = playerOf(state, playerId);
  const type = BUILDINGS[typeId];
  if (!player || !type) return { ok: false, reason: 'type' };
  const placement = canPlaceBuilding(state, playerId, typeId, tile);
  if (!placement.ok) return placement;
  const cost = costFor(state, player, typeId);
  if (player.gold < cost) return { ok: false, reason: 'gold', cost };
  player.gold -= cost;
  const buildTicks = state.config.instantBuild ? 0 : type.buildTicks;
  const building = {
    id: state.next.building++,
    type: typeId,
    owner: playerId,
    tile,
    level: 1,
    startedAt: state.tick,
    completeAt: state.tick + buildTicks,
  };
  state.buildings.push(building);
  player.stats.buildingsBuilt += 1;
  events.push({ type: 'built', building, owner: playerId, cost });
  return { ok: true, building, cost };
}

export function upgradeBuilding(state, playerId, buildingId, events = []) {
  const player = playerOf(state, playerId);
  const building = state.buildings.find((entry) => entry.id === buildingId && entry.owner === playerId);
  if (!player || !building) return { ok: false, reason: 'type' };
  const type = BUILDINGS[building.type];
  if (!type || type.maxLevel <= 1) return { ok: false, reason: 'no-upgrade' };
  if (!isComplete(state, building)) return { ok: false, reason: 'building' };
  if (building.level >= type.maxLevel) return { ok: false, reason: 'max' };
  const cost = upgradeCostFor(building);
  if (player.gold < cost) return { ok: false, reason: 'gold', cost };
  player.gold -= cost;
  building.level += 1;
  building.startedAt = state.tick;
  building.completeAt = state.tick + (state.config.instantBuild ? 0 : Math.floor(type.buildTicks * 0.75));
  events.push({ type: 'upgraded', building, owner: playerId, cost });
  return { ok: true, building, cost };
}

function findBuildingAt(state, tile) {
  return state.buildings.find((building) => building.tile === tile) || null;
}

export function buildingAt(state, tile) {
  return findBuildingAt(state, tile);
}

// MARK: - Boats and trade

function findBoatPort(state, player, targetTile) {
  let best = null;
  let bestDistance = Infinity;
  for (const building of state.buildings) {
    if (building.owner !== player.id || building.type !== 'port' || !isComplete(state, building)) continue;
    if (!waterLineClear(state.world, building.tile, targetTile)) continue;
    const d = distSq(state.world, building.tile, targetTile);
    if (d < bestDistance) {
      bestDistance = d;
      best = building;
    }
  }
  return best;
}

function startBoat(state, playerId, targetTile, troops, events) {
  const player = playerOf(state, playerId);
  if (!player || !player.alive) return { ok: false, reason: 'dead' };
  if (!state.config.naval) return { ok: false, reason: 'disabled' };
  if (state.owner[targetTile] === playerId) return { ok: false, reason: 'own' };
  if (state.owner[targetTile] >= 0 && areAllied(state, playerId, state.owner[targetTile])) {
    return { ok: false, reason: 'allied' };
  }
  if (!isCoastal(state.world, targetTile)) return { ok: false, reason: 'not-border' };
  const port = findBoatPort(state, player, targetTile);
  if (!port) return { ok: false, reason: 'no-port' };
  const distance = Math.sqrt(distSq(state.world, port.tile, targetTile));
  if (distance > COMMAND.boatRange) return { ok: false, reason: 'too-far' };
  // A boat always leaves 500 troops at home and never carries fewer than 500.
  troops = Math.floor(Math.min(Math.max(MIN_TROOPS, troops), player.troops - 500));
  if (!(troops >= MIN_TROOPS)) return { ok: false, reason: 'troops' };
  player.troops -= troops;
  const boat = {
    id: state.next.boat++,
    owner: playerId,
    from: port.tile,
    to: targetTile,
    troops,
    startTroops: troops,
    targetOwner: state.owner[targetTile],
    progress: 0,
    speed: Math.max(0.02, 2.2 / Math.max(20, distance)),
    createdTick: state.tick,
  };
  state.boats.push(boat);
  events.push({ type: 'boatStarted', boat, owner: playerId, target: targetTile });
  return { ok: true, boat };
}

function landBoat(state, boat, events) {
  const attacker = playerOf(state, boat.owner);
  if (!attacker || !attacker.alive) return;
  const target = boat.to;
  if (!tileFree(state.world, target)) return;
  const targetOwner = state.owner[target];
  if (targetOwner === boat.owner) {
    attacker.troops = Math.min(maxTroopsFor(state, attacker), attacker.troops + boat.troops);
    return;
  }
  if (targetOwner >= 0 && !playerOf(state, targetOwner)?.alive) return;
  if (targetOwner >= 0 && areAllied(state, boat.owner, targetOwner)) {
    attacker.troops = Math.min(maxTroopsFor(state, attacker), attacker.troops + boat.troops);
    return;
  }
  const defender = playerOf(state, targetOwner);
  if (defender) {
    defender.troops = Math.max(0, defender.troops - defender.troops / Math.max(1, defender.tiles));
  }
  // The landing itself costs men, then the beachhead expands.
  let landing = boat.troops;
  const landingLoss = Math.min(landing * 0.12, 5000);
  landing -= landingLoss;
  events.push({ type: 'landing', tile: target, owner: boat.owner, defender: targetOwner, troops: Math.floor(landing) });
  captureTile(state, boat.owner, target, events);
  const focus = target;
  const seeds = neighbors(state.world, target).filter((next) => state.owner[next] === targetOwner && tileFree(state.world, next));
  if (seeds.length && landing >= MIN_TROOPS) {
    const attack = {
      id: state.next.attack++,
      attacker: boat.owner,
      defender: targetOwner,
      troops: landing,
      startTroops: landing,
      target: focus,
      frontier: seeds,
      active: true,
      createdTick: state.tick,
      captures: 1,
      maxCaptures: targetOwner === -1 ? (attacker.isHuman ? 180 : 90) : Number.MAX_SAFE_INTEGER,
      free: false,
      beachhead: true,
      source: target,
    };
    state.attacks.push(attack);
    events.push({ type: 'attackStarted', attack, attacker: boat.owner, defender: targetOwner, target });
  } else if (landing > 0 && attacker.alive) {
    attacker.troops = Math.min(maxTroopsFor(state, attacker), attacker.troops + landing);
  }
  attacker.stats.troopsLost += landingLoss;
}

function runBoats(state, events) {
  for (const boat of [...state.boats]) {
    const owner = playerOf(state, boat.owner);
    if (!owner || !owner.alive) {
      state.boats.splice(state.boats.indexOf(boat), 1);
      continue;
    }
    boat.progress += boat.speed;
    if (boat.progress >= 1) {
      state.boats.splice(state.boats.indexOf(boat), 1);
      landBoat(state, boat, events);
    }
  }
}

function spawnTradeShips(state, events) {
  if (state.tick % 30 !== 0) return;
  if (state.tradeShips.length >= 10) return;
  const ports = state.buildings.filter((building) => building.type === 'port' && isComplete(state, building));
  if (ports.length < 2) return;
  for (const port of ports) {
    if (random(state) > 0.34) continue;
    const owner = playerOf(state, port.owner);
    if (!owner || !owner.alive) continue;
    const destinations = ports.filter((other) => {
      if (other.id === port.id) return false;
      const otherOwner = playerOf(state, other.owner);
      if (!otherOwner || !otherOwner.alive) return false;
      if (other.owner !== port.owner && !areAllied(state, port.owner, other.owner)) return false;
      const distance = Math.sqrt(distSq(state.world, port.tile, other.tile));
      if (distance < 22 || distance > 260) return false;
      return waterLineClear(state.world, port.tile, other.tile);
    });
    if (!destinations.length) continue;
    const destination = pick(state, destinations);
    const distance = Math.sqrt(distSq(state.world, port.tile, destination.tile));
    const level = Math.max(1, effectiveLevel(state, port));
    let factories = 0;
    for (const building of state.buildings) {
      if (building.owner === port.owner && building.type === 'factory') factories += effectiveLevel(state, building);
    }
    const value = Math.floor((650 + distance * 9) * (0.7 + level * 0.3) * (1 + factories * 0.08));
    state.tradeShips.push({
      id: state.next.trade++,
      owner: port.owner,
      targetOwner: destination.owner,
      from: port.tile,
      to: destination.tile,
      progress: 0,
      speed: Math.max(0.008, 1.3 / Math.max(30, distance)),
      value,
    });
    events.push({ type: 'tradeStarted', from: port.owner, to: destination.owner });
  }
}

function runTradeShips(state, events) {
  for (const ship of [...state.tradeShips]) {
    ship.progress += ship.speed;
    if (ship.progress < 1) continue;
    state.tradeShips.splice(state.tradeShips.indexOf(ship), 1);
    const from = playerOf(state, ship.owner);
    const to = playerOf(state, ship.targetOwner);
    if (!from || !from.alive || !to || !to.alive) continue;
    const value = ship.value;
    from.gold += Math.floor(value * 0.65);
    to.gold += Math.floor(value * 0.35);
    events.push({ type: 'tradeArrived', owner: ship.owner, targetOwner: ship.targetOwner, value, tile: ship.to });
  }
}

// MARK: - Nukes

function siloFor(state, playerId, targetTile, maxRange) {
  let best = null;
  let bestDistance = Infinity;
  for (const building of state.buildings) {
    if (building.owner !== playerId || building.type !== 'silo' || !isComplete(state, building)) continue;
    const distance = Math.sqrt(distSq(state.world, building.tile, targetTile));
    if (distance > maxRange) continue;
    if (distance < bestDistance) {
      bestDistance = distance;
      best = building;
    }
  }
  return best;
}

export function canLaunchNuke(state, playerId, typeId, targetTile) {
  const type = NUKE_TYPES[typeId];
  const player = playerOf(state, playerId);
  if (!state.config.nukes) return { ok: false, reason: 'disabled' };
  if (!type || !player) return { ok: false, reason: 'type' };
  if (!tileFree(state.world, targetTile)) return { ok: false, reason: 'terrain' };
  if (state.owner[targetTile] === playerId) return { ok: false, reason: 'own' };
  if (state.owner[targetTile] >= 0 && areAllied(state, playerId, state.owner[targetTile])) {
    return { ok: false, reason: 'allied' };
  }
  const silo = siloFor(state, playerId, targetTile, type.range);
  if (!silo) return { ok: false, reason: 'range' };
  if (player.gold < type.cost) return { ok: false, reason: 'gold', cost: type.cost };
  return { ok: true, silo, cost: type.cost };
}

function launchNuke(state, playerId, typeId, targetTile, events) {
  const check = canLaunchNuke(state, playerId, typeId, targetTile);
  if (!check.ok) return check;
  const type = NUKE_TYPES[typeId];
  const player = playerOf(state, playerId);
  player.gold -= type.cost;
  player.stats.nukesLaunched += 1;
  const missile = {
    id: state.next.missile++,
    owner: playerId,
    type: typeId,
    from: check.silo.tile,
    to: targetTile,
    progress: 0,
    startedTick: state.tick,
    flightTicks: type.flightTicks,
    targetOwner: state.owner[targetTile],
  };
  state.missiles.push(missile);
  events.push({ type: 'nukeLaunched', missile, owner: playerId, target: targetTile, targetOwner: missile.targetOwner, nuke: typeId });
  return { ok: true, missile };
}

function nukeImpact(state, missile, events) {
  const type = NUKE_TYPES[missile.type];
  const world = state.world;
  const x0 = tileX(world, missile.to);
  const y0 = tileY(world, missile.to);
  const affected = new Map();
  for (let y = Math.max(0, y0 - type.outer); y <= Math.min(world.height - 1, y0 + type.outer); y += 1) {
    for (let x = Math.max(0, x0 - type.outer); x <= Math.min(world.width - 1, x0 + type.outer); x += 1) {
      const dx = x - x0;
      const dy = y - y0;
      const d = Math.sqrt(dx * dx + dy * dy);
      if (d > type.outer) continue;
      const tile = y * world.width + x;
      if (!tileFree(world, tile)) continue;
      state.fallout[tile] = state.tick + COMMAND.falloutTicks;
      const owner = state.owner[tile];
      if (owner < 0) continue;
      const entry = affected.get(owner) || { inner: 0, outer: 0, total: 0 };
      if (d <= type.inner) entry.inner += 1;
      else entry.outer += 1;
      entry.total += 1;
      affected.set(owner, entry);
      if (findBuildingAt(state, tile)) destroyBuildingOnTile(state, tile, events, 'nuke');
    }
  }
  for (const [ownerId, entry] of affected) {
    const owner = playerOf(state, ownerId);
    if (!owner || !owner.alive) continue;
    const share = entry.total / Math.max(1, owner.tiles);
    const factor = Math.min(type.damage, share * (type.id === 'hydro' ? 1.15 : 0.95)) + (entry.inner > 0 ? 0.18 : 0);
    const loss = Math.min(owner.troops * 0.72, owner.troops * Math.min(type.damage, factor));
    owner.troops = Math.max(0, owner.troops - loss);
    const attacker = playerOf(state, missile.owner);
    if (attacker) attacker.stats.troopsKilled += loss;
  }
  const attacker = playerOf(state, missile.owner);
  const targetOwner = playerOf(state, missile.targetOwner);
  if (targetOwner && attacker && areAllied(state, attacker.id, targetOwner.id)) {
    removeAlliance(state, attacker.id, targetOwner.id);
    attacker.traitorUntil = state.tick + COMMAND.traitorTicks;
    events.push({ type: 'betrayed', player: attacker.id, other: targetOwner.id });
  }
  events.push({
    type: 'nukeImpact',
    tile: missile.to,
    owner: missile.owner,
    targetOwner: missile.targetOwner,
    hit: [...affected.keys()],
    nuke: missile.type,
    inner: type.inner,
    outer: type.outer,
  });
}

function runMissiles(state, events) {
  for (const missile of [...state.missiles]) {
    const owner = playerOf(state, missile.owner);
    if (!owner || !owner.alive) {
      state.missiles.splice(state.missiles.indexOf(missile), 1);
      continue;
    }
    missile.progress += 1 / Math.max(1, missile.flightTicks);
    if (missile.progress >= 1) {
      state.missiles.splice(state.missiles.indexOf(missile), 1);
      nukeImpact(state, missile, events);
    }
  }
}

// MARK: - Diplomacy

function proposeAlliance(state, from, to, events) {
  if (!state.config.alliances) return false;
  if (from === to || areAllied(state, from, to)) return false;
  const fromPlayer = playerOf(state, from);
  const toPlayer = playerOf(state, to);
  if (!fromPlayer || !toPlayer || !fromPlayer.alive || !toPlayer.alive) return false;
  if (allyCount(state, from) >= COMMAND.maxAllies || allyCount(state, to) >= COMMAND.maxAllies) return false;
  if (state.allianceRequests.some((request) => request.from === from && request.to === to)) return false;
  state.allianceRequests.push({ id: state.next.request++, from, to, createdAt: state.tick, expiresAt: state.tick + COMMAND.allianceRequestTicks });
  events.push({ type: 'allianceRequested', from, to });
  return true;
}

function acceptAlliance(state, requestId, events) {
  const request = state.allianceRequests.find((entry) => entry.id === requestId);
  if (!request) return false;
  state.allianceRequests = state.allianceRequests.filter((entry) => entry.id !== requestId);
  if (!addAlliance(state, request.from, request.to)) return false;
  events.push({ type: 'allianceFormed', a: request.from, b: request.to });

  return true;
}

function declineAlliance(state, requestId, events) {
  const request = state.allianceRequests.find((entry) => entry.id === requestId);
  if (!request) return false;
  state.allianceRequests = state.allianceRequests.filter((entry) => entry.id !== requestId);
  events.push({ type: 'allianceDeclined', from: request.from, to: request.to });
  return true;
}

function breakAlliance(state, breaker, other, events, reason = 'break') {
  if (!areAllied(state, breaker, other)) return false;
  removeAlliance(state, breaker, other);
  const player = playerOf(state, breaker);
  if (player) player.traitorUntil = state.tick + COMMAND.traitorTicks;
  events.push({ type: 'betrayed', player: breaker, other, reason });
  return true;
}

function pruneDiplomacy(state, events) {
  for (const request of [...state.allianceRequests]) {
    if (state.tick < request.expiresAt) continue;
    state.allianceRequests = state.allianceRequests.filter((entry) => entry.id !== request.id);
    events.push({ type: 'allianceRequestExpired', request: request.id, from: request.from, to: request.to });
  }
  for (const alliance of [...state.alliances]) {
    if (state.tick < alliance.expiresAt) continue;
    state.alliances = state.alliances.filter((entry) => entry !== alliance);
    events.push({ type: 'allianceExpired', from: alliance.a, to: alliance.b });
  }
}

// MARK: - AI

function aiThinkInterval(state, ai) {
  const profile = DIFFICULTY[ai.difficulty] || DIFFICULTY.normal;
  return profile.thinkMin + randomInt(state, profile.thinkMax - profile.thinkMin);
}

function borderReport(state, playerId) {
  const world = state.world;
  const neutral = [];
  const contacts = [];
  const byPlayer = new Map();
  for (let tile = 0; tile < state.owner.length; tile += 1) {
    if (state.owner[tile] !== playerId) continue;
    for (const next of neighbors(world, tile)) {
      const owner = state.owner[next];
      if (owner === playerId || !tileFree(world, next)) continue;
      if (owner === -1) {
        neutral.push(next);
      } else {
        let entry = byPlayer.get(owner);
        if (!entry) {
          entry = { id: owner, count: 0, tiles: [] };
          byPlayer.set(owner, entry);
          contacts.push(entry);
        }
        entry.count += 1;
        if (entry.tiles.length < 24) entry.tiles.push(next);
      }
    }
  }
  return { neutral, contacts };
}

function findOwnTile(state, playerId, options, rng) {
  const world = state.world;
  let seen = 0;
  let chosen = -1;
  for (let tile = 0; tile < state.owner.length; tile += 1) {
    if (state.owner[tile] !== playerId || !tileFree(world, tile)) continue;
    if (options.coastal && !isCoastal(world, tile)) continue;
    if (options.border) {
      const touching = neighbors(world, tile).some((next) => state.owner[next] !== playerId);
      if (!touching) continue;
    }
    if (options.near !== undefined && options.radius) {
      if (distSq(world, tile, options.near) > options.radius * options.radius) continue;
    }
    if (findBuildingAt(state, tile)) continue;
    seen += 1;
    if (rng() * seen < 1) chosen = tile;
  }
  return chosen;
}

function aiBuild(state, ai, events) {
  const player = ai;
  const difficulty = DIFFICULTY[player.difficulty] || DIFFICULTY.normal;
  const personality = PERSONALITY[player.personality] || PERSONALITY.expansionist;
  const underAttack = state.attacks.some((attack) => attack.defender === player.id);
  const cities = buildingsOf(state, player.id, 'city').filter((building) => isComplete(state, building)).length;
  const ports = buildingsOf(state, player.id, 'port').filter((building) => isComplete(state, building)).length;
  const factories = buildingsOf(state, player.id, 'factory').filter((building) => isComplete(state, building)).length;
  const silos = buildingsOf(state, player.id, 'silo').length;
  const defenses = buildingsOf(state, player.id, 'defense').filter((building) => isComplete(state, building)).length;
  const near = player.capital;
  const coast = findOwnTile(state, player.id, { coastal: true }, () => random(state));
  const standard = findOwnTile(state, player.id, { near, radius: Math.max(18, Math.sqrt(player.tiles) * 1.5) }, () => random(state));
  const border = findOwnTile(state, player.id, { border: true }, () => random(state));

  const tryBuild = (type, tile) => {
    if (tile < 0) return false;
    const result = buildAt(state, player.id, type, tile, events);
    return result.ok;
  };

  if (state.config.nukes && difficulty.nukes && silos === 0 && player.gold >= costFor(state, player, 'silo') * 1.15) {
    if (tryBuild('silo', standard >= 0 ? standard : near)) return;
  }
  if (underAttack && defenses < 2 && player.gold >= costFor(state, player, 'defense') * personality.defense) {
    if (tryBuild('defense', border >= 0 ? border : standard)) return;
  }
  if (!ports && coast >= 0 && player.gold >= costFor(state, player, 'port') * 1.1) {
    if (tryBuild('port', coast)) return;
  }
  if (cities < 2 && player.gold >= costFor(state, player, 'city') * 1.15) {
    if (tryBuild('city', standard >= 0 ? standard : near)) return;
  }
  if (ports > 0 && factories < 2 && player.gold >= costFor(state, player, 'factory') * 1.2) {
    if (tryBuild('factory', standard)) return;
  }
  if (player.gold >= costFor(state, player, 'city') * 2.2) {
    if (tryBuild('city', standard)) return;
  }
  if (defenses < 4 && player.gold >= costFor(state, player, 'defense') * 3) {
    if (tryBuild('defense', border >= 0 ? border : standard)) return;
  }
  if (difficulty === DIFFICULTY.hard && player.gold >= 260_000) {
    const upgrade = state.buildings.find(
      (building) =>
        building.owner === player.id &&
        ['city', 'port', 'factory'].includes(building.type) &&
        building.level < BUILDINGS[building.type].maxLevel &&
        isComplete(state, building),
    );
    if (upgrade) upgradeBuilding(state, player.id, upgrade.id, events);
  }
}

function aiMaybeAlliance(state, ai, events) {
  if (!state.config.alliances) return;
  // Answer requests addressed to this AI.
  for (const request of [...state.allianceRequests]) {
    if (request.to !== ai.id) continue;
    const from = playerOf(state, request.from);
    if (!from || !from.alive) {
      declineAlliance(state, request.id, events);
      continue;
    }
    const accept = aiAcceptsAlliance(state, ai, from);
    if (accept) acceptAlliance(state, request.id, events);
    else declineAlliance(state, request.id, events);
  }

  // Break a pact with a player who has become weak, when betrayal is worth it.
  if (ai.personality === 'aggressive' && ai.difficulty === 'hard' && random(state) < 0.12) {
    const human = state.players[state.humanId];
    if (human && human.alive && areAllied(state, ai.id, human.id)) {
      if (human.troops < maxTroopsFor(state, human) * 0.3 && ai.troops > human.troops * 1.6 && state.tick > 1_200) {
        breakAlliance(state, ai.id, human.id, events, 'betrayal');
        return;
      }
    }
  }

  if (allyCount(state, ai.id) >= COMMAND.maxAllies) return;
  if (state.tick - (ai.ai.lastAlliance || 0) < 900) return;
  const human = state.players[state.humanId];
  const candidates = state.players.filter(
    (other) =>
      other.alive &&
      other.id !== ai.id &&
      !areAllied(state, ai.id, other.id) &&
      allyCount(state, other.id) < COMMAND.maxAllies,
  );
  if (!candidates.length) return;
  const threat = borderReport(state, ai.id).contacts
    .map((contact) => playerOf(state, contact.id))
    .filter(Boolean)
    .sort((a, b) => b.tiles - a.tiles)[0];
  if (!threat && !human) return;
  const target =
    human &&
    human.alive &&
    !areAllied(state, ai.id, human.id) &&
    ai.personality !== 'aggressive' &&
    human.tiles > ai.tiles * 1.2 &&
    random(state) < 0.3
      ? human
      : pick(state, candidates);
  if (!target) return;
  if (target.isHuman) {
    if (proposeAlliance(state, ai.id, target.id, events)) ai.ai.lastAlliance = state.tick;
    return;
  }
  if (aiAcceptsAlliance(state, target, ai) && proposeAlliance(state, ai.id, target.id, events)) {
    acceptAlliance(state, state.allianceRequests[state.allianceRequests.length - 1].id, events);
    ai.ai.lastAlliance = state.tick;
  }
}

function aiAcceptsAlliance(state, ai, requester) {
  if (!requester.alive) return false;
  if (ai.personality === 'aggressive' && ai.tiles > requester.tiles * 1.35) return false;
  if (requester.tiles > ai.tiles * 3 && requester.troops > ai.troops * 2) return false;
  const profile = DIFFICULTY[ai.difficulty] || DIFFICULTY.normal;
  let chance = 0.58 * profile.aggression;
  if (requester.tiles < ai.tiles * 0.4) chance -= 0.25;
  if (requester.id === state.humanId && ai.difficulty === 'hard') chance -= 0.08;
  return random(state) < chance;
}

function aiMaybeNuke(state, ai, events) {
  const profile = DIFFICULTY[ai.difficulty] || DIFFICULTY.normal;
  if (!state.config.nukes || !profile.nukes) return;
  if (state.tick - (ai.ai.lastNuke || 0) < 1_500) return;
  const silo = buildingsOf(state, ai.id, 'silo').find((building) => isComplete(state, building));
  if (!silo) return;
  const type = NUKE_TYPES.atom;
  if (ai.gold < type.cost * 1.4) return;
  const target = state.players
    .filter((player) => player.alive && player.id !== ai.id && !areAllied(state, ai.id, player.id))
    .sort((a, b) => b.tiles - a.tiles)[0];
  if (!target) return;
  if (distSq(state.world, silo.tile, target.capital) > type.range * type.range) return;
  const result = launchNuke(state, ai.id, 'atom', target.capital, events);
  if (result.ok) ai.ai.lastNuke = state.tick;
}

function aiAttack(state, ai, events) {
  if (activePlayerAttacks(state, ai.id).length >= COMMAND.maxAiAttacks) return;
  const report = borderReport(state, ai.id);
  const human = state.players[state.humanId];
  if (!state.config.aggressiveAI && state.config.sandbox) return;
  const humanGrace = COMMAND.humanGraceTicks[ai.difficulty] ?? COMMAND.attackGraceTicks;

  const enemies = report.contacts
    .map((contact) => ({ contact, player: playerOf(state, contact.id) }))
    .filter((entry) => entry.player && entry.player.alive && !areAllied(state, ai.id, entry.player.id))
    .filter((entry) => !(entry.player.isHuman && state.tick < humanGrace));

  const personality = PERSONALITY[ai.personality] || PERSONALITY.expansionist;
  const profile = DIFFICULTY[ai.difficulty] || DIFFICULTY.normal;
  const underAttack = state.attacks.some((attack) => attack.defender === ai.id);
  const canExpand = report.neutral.length > 0;
  const early = state.tick < COMMAND.attackGraceTicks * 4;

  let targetTile = -1;
  let targetPlayer = null;
  const wantsNeutral = canExpand && (early || ai.personality === 'expansionist' || !enemies.length || random(state) < 0.5);
  if (wantsNeutral) {
    targetTile = pick(state, report.neutral);
  } else if (enemies.length) {
    const humanBias =
      state.config.difficulty === 'easy' ? 0.55 : state.config.difficulty === 'hard' ? -0.1 : 0.22;
    const scored = enemies
      .map((entry) => {
        const distance = Math.sqrt(distSq(state.world, ai.capital, entry.player.capital));
        // Prefer weaker neighbours, but also value a real prize and a real
        // threat. A tiny player is not worth a dogpile while larger rivals
        // are still on the board.
        const strengthEdge = Math.log2((ai.troops + 1) / (entry.player.troops + 1));
        const landEdge = Math.log2((ai.tiles + 1) / (entry.player.tiles + 1));
        const prize = Math.log2(entry.player.tiles + 1) * 0.16;
        const threat = Math.log2(entry.player.troops + 1) * 0.055;
        const score =
          strengthEdge * 0.32 +
          landEdge * 0.1 +
          prize +
          threat -
          distance * 0.0015 -
          (entry.player.isHuman ? humanBias : 0);
        return { entry, score };
      })
      .sort((a, b) => b.score - a.score);
    const chosen = scored[0];
    if (chosen) {
      if (ai.difficulty === 'easy' && chosen.entry.player.troops > ai.troops * 1.9) return;
      targetPlayer = chosen.entry.player;
      targetTile = pick(state, chosen.entry.contact.tiles);
    }
  }

  if (targetTile < 0 && report.neutral.length) targetTile = pick(state, report.neutral);
  if (targetTile < 0) {
    aiMaybeBoat(state, ai, events);
    return;
  }
  const defenderId = state.owner[targetTile];
  if (defenderId === ai.id) return;
  const defender = playerOf(state, defenderId);
  if (defender && areAllied(state, ai.id, defender.id)) return;
  if (defender?.isHuman && state.tick < humanGrace) return;

  const fraction = clamp(
    (defender ? personality.enemy : personality.neutral) * profile.aggression * (underAttack ? 0.65 : 1),
    0.18,
    0.78,
  );
  let troops = Math.floor(ai.troops * fraction);
  if (defender && defender.troops > ai.troops * 2.4 && ai.difficulty !== 'hard') return;
  if (troops < MIN_TROOPS) {
    if (report.neutral.length && ai.troops > MIN_TROOPS) troops = Math.floor(ai.troops * 0.25);
    else return;
  }
  const leaves = Math.floor(maxTroopsFor(state, ai) * (underAttack ? 0.22 : 0.12));
  troops = Math.min(troops, Math.max(0, Math.floor(ai.troops - leaves)));
  if (troops < MIN_TROOPS) return;
  const attack = startAttack(state, ai.id, defenderId, targetTile, troops, events, { leaves: 0 });
  if (!attack) aiMaybeBoat(state, ai, events);
}

function aiMaybeBoat(state, ai, events) {
  if (!state.config.naval) return;
  if (state.tick - (ai.ai.lastBoat || 0) < 700) return;
  const ports = buildingsOf(state, ai.id, 'port').filter((building) => isComplete(state, building));
  if (!ports.length) return;
  const world = state.world;
  const candidates = [];
  for (let attempt = 0; attempt < 700; attempt += 1) {
    const tile = Math.floor(random(state) * state.owner.length);
    if (!tileFree(world, tile) || !isCoastal(world, tile)) continue;
    const owner = state.owner[tile];
    if (owner === ai.id) continue;
    if (owner >= 0 && areAllied(state, ai.id, owner)) continue;
    const port = findBoatPort(state, ai, tile);
    if (!port) continue;
    if (distSq(world, port.tile, tile) > COMMAND.boatRange * COMMAND.boatRange) continue;
    candidates.push(tile);
    if (candidates.length >= 4) break;
  }
  if (!candidates.length) return;
  const target = pick(state, candidates);
  const troops = Math.floor(ai.troops * (ai.personality === 'expansionist' ? 0.34 : 0.26));
  const result = startBoat(state, ai.id, target, troops, events);
  if (result.ok) ai.ai.lastBoat = state.tick;
}

function runAI(state, events) {
  for (const ai of state.players) {
    if (!ai.alive || ai.isHuman) continue;
    if (state.tick < ai.ai.nextThink) continue;
    ai.ai.nextThink = state.tick + aiThinkInterval(state, ai);
    aiMaybeAlliance(state, ai, events);
    aiBuild(state, ai, events);
    aiMaybeNuke(state, ai, events);
    aiAttack(state, ai, events);
  }
}

// MARK: - Result

function finish(state, events, outcome, winnerId, reason) {
  if (state.phase === 'ended') return;
  state.phase = 'ended';
  state.result = { outcome, winnerId, reason, atTick: state.tick, threshold: winThreshold(state) };
  events.push({ type: 'ended', outcome, winnerId, reason });
}

function checkResult(state, events) {
  if (state.phase === 'ended') return;
  const human = state.humanId >= 0 ? state.players[state.humanId] : null;
  const alive = alivePlayers(state);
  if (!human) {
    const threshold = winThreshold(state);
    const leader = [...alive].sort((a, b) => b.tiles - a.tiles)[0];
    if (leader && landShare(state, leader.id) >= threshold) {
      finish(state, events, 'spectator', leader.id, 'land');
    } else if (alive.length === 1) {
      finish(state, events, 'spectator', alive[0].id, 'last');
    }
    return;
  }
  if (!alive.includes(human)) {
    const winner = alive.sort((a, b) => b.tiles - a.tiles)[0];
    finish(state, events, 'defeat', winner ? winner.id : -1, 'eliminated');
    return;
  }
  const threshold = winThreshold(state);
  if (human.tiles > 0 && landShare(state, human.id) >= threshold) {
    finish(state, events, 'victory', human.id, 'land');
    return;
  }
  if (state.config.sandbox) return;
  const leader = alive.sort((a, b) => b.tiles - a.tiles)[0];
  if (leader && leader.id !== human.id && landShare(state, leader.id) >= threshold) {
    finish(state, events, 'defeat', leader.id, 'land');
    return;
  }
  if (alive.length === 1 && alive[0].id === human.id && state.players.length > 1) {
    finish(state, events, 'victory', human.id, 'last');
  }
}

// MARK: - Creation

function basePlayer(id, name, colorIndex, spawn, isHuman, difficulty, personality, startingGold, startingTroops) {
  return {
    id,
    name,
    color: PLAYER_COLORS[colorIndex % PLAYER_COLORS.length],
    isHuman,
    personality,
    difficulty,
    alive: true,
    troops: startingTroops,
    gold: startingGold,
    tiles: 1,
    peakTiles: 1,
    capital: spawn,
    traitorUntil: 0,
    stats: {
      tilesCaptured: 0,
      troopsLost: 0,
      troopsKilled: 0,
      buildingsBuilt: 0,
      nukesLaunched: 0,
    },
    ai: {
      nextThink: 0,
      lastAlliance: 0,
      lastNuke: 0,
      lastBoat: 0,
      target: -1,
    },
  };
}

/**
 * Creates a match. `world` comes from generateWorld() so the spawn picker can
 * show the same terrain the match will use.
 */
export function createGame({
  world,
  humanSpawn = -1,
  opponents = 5,
  difficulty = 'normal',
  speed = 1,
  startingGold = 75_000,
  startingTroops = COMMAND.startingTroops,
  nukes = true,
  alliances = true,
  naval = true,
  sandbox = false,
  unlimited = false,
  instantBuild = false,
  aggressiveAI = true,
  scenarioId = null,
  aiNames = null,
  playerName = '',
  seed = world.seed,
  spectator = false,
} = {}) {
  if (!world || !world.terrain) throw new Error('createGame needs a generated world');
  const spawn = canSpawnAt(world, humanSpawn) ? humanSpawn : suggestSpawn(world, seed);
  const aiSpawns = pickAiSpawns(world, spawn, opponents, seed);
  const names = aiNames && aiNames.length ? aiNames : nationNames(seed, Math.max(opponents, 1));
  const players = [];
  const personalities = ['aggressive', 'defensive', 'expansionist'];
  players.push(basePlayer(0, playerName || 'Your Realm', 0, spawn, !spectator, 'normal', 'expansionist', startingGold, startingTroops));
  if (spectator) {
    players[0].isHuman = false;
    players[0].difficulty = difficulty;
    players[0].personality = 'expansionist';
  }
  for (let i = 0; i < aiSpawns.length; i += 1) {
    players.push(
      basePlayer(
        i + 1,
        names[i % names.length],
        i + 1,
        aiSpawns[i],
        false,
        difficulty,
        personalities[i % personalities.length],
        startingGold,
        startingTroops,
      ),
    );
  }
  const owner = new Int16Array(world.width * world.height).fill(-1);
  owner[spawn] = 0;
  for (let i = 1; i < players.length; i += 1) owner[players[i].capital] = i;
  const state = {
    version: SAVE_VERSION,
    seed,
    rng: (seed ^ 0x9e3779b9) >>> 0,
    tick: 0,
    phase: 'landrush',
    startedAt: Date.now(),
    speed,
    config: {
      mapType: world.type,
      mapSize: world.size,
      opponents: players.length - 1,
      difficulty,
      speed,
      startingGold,
      startingTroops,
      nukes,
      alliances,
      naval,
      sandbox,
      unlimited: Boolean(unlimited),
      instantBuild: Boolean(instantBuild),
      aggressiveAI,
      scenarioId,
      overtimeStartMinutes: COMMAND.overtimeStartMinutes,
    },
    world,
    humanId: spectator ? -1 : 0,
    spectator: Boolean(spectator),
    players,
    owner,
    fallout: new Uint32Array(world.width * world.height),
    buildings: [],
    attacks: [],
    boats: [],
    missiles: [],
    tradeShips: [],
    alliances: [],
    allianceRequests: [],
    next: { building: 1, attack: 1, boat: 1, missile: 1, trade: 1, request: 1 },
    result: null,
    mapDirty: true,
    landrushUntil: COMMAND.landRushTicks,
  };
  for (const player of players) player.ai.nextThink = COMMAND.landRushTicks + 10 + randomInt(state, 35);
  return state;
}

// MARK: - Tick

function expireTraitors(state) {
  for (const player of state.players) {
    if (player.traitorUntil && player.traitorUntil <= state.tick) player.traitorUntil = 0;
  }
}

export function step(state) {
  const events = [];
  if (!state || state.phase === 'ended') return events;
  state.tick += 1;
  expireTraitors(state);

  if (state.phase === 'landrush') {
    for (const player of state.players) {
      if (!player.alive) continue;
      if (state.config.sandbox && state.config.unlimited && player.isHuman) {
        player.troops = maxTroopsFor(state, player);
        player.gold = Math.max(player.gold, 2_000_000);
      } else {
        player.troops = Math.max(0, player.troops + troopGrowthFor(state, player));
        player.gold += goldRateFor(state, player);
      }
      expandOnce(state, player, events);
    }
    if (state.tick >= state.landrushUntil) {
      state.phase = 'playing';
      state.mapDirty = true;
      events.push({ type: 'playing' });
    }
    return events;
  }

  // Growth, income, construction, and trade.
  for (const player of state.players) {
    if (!player.alive) continue;
    if (state.config.sandbox && state.config.unlimited && player.isHuman) {
      player.troops = maxTroopsFor(state, player);
      player.gold = Math.max(player.gold, 2_000_000);
    } else {
      player.troops = Math.max(0, player.troops + troopGrowthFor(state, player));
      player.gold += goldRateFor(state, player);
    }
  }

  runAttacks(state, events);
  if (state.phase === 'ended') return events;
  runBoats(state, events);
  runMissiles(state, events);
  spawnTradeShips(state, events);
  runTradeShips(state, events);
  pruneDiplomacy(state, events);
  runAI(state, events);
  checkResult(state, events);
  return events;
}

// MARK: - Player actions

function attackTroops(player, fraction) {
  const pct = clamp(Number(fraction) || 0, 0.05, 1);
  return Math.floor(player.troops * pct);
}

export function startPlayerAttack(state, targetTile, fraction = 0.5, events = []) {
  const human = state.players[state.humanId];
  if (!human || !human.alive || state.phase === 'ended') return { ok: false, reason: 'dead' };
  if (state.phase !== 'playing') return { ok: false, reason: 'phase' };
  const check = canPlayerAttackTile(state, targetTile);
  if (!check.ok) return check;
  const owner = state.owner[targetTile];
  const troops = attackTroops(human, fraction);
  if (troops < MIN_TROOPS) return { ok: false, reason: 'troops' };
  if (activePlayerAttacks(state, human.id).length >= COMMAND.maxPlayerAttacks) {
    return { ok: false, reason: 'busy' };
  }
  if (check.mode === 'boat') {
    return startBoat(state, human.id, targetTile, troops, events);
  }
  const attack = startAttack(state, human.id, owner, targetTile, troops, events, { leaves: 0 });
  return attack ? { ok: true, attack } : { ok: false, reason: 'not-border' };
}

export function startPlayerBoat(state, targetTile, fraction = 0.3, events = []) {
  const human = state.players[state.humanId];
  if (!human || !human.alive) return { ok: false, reason: 'dead' };
  if (state.phase !== 'playing') return { ok: false, reason: 'phase' };
  return startBoat(state, human.id, targetTile, attackTroops(human, fraction), events);
}

export function retreatPlayerAttack(state, attackId, events = []) {
  const attack = state.attacks.find((entry) => entry.id === attackId && entry.attacker === state.humanId);
  if (!attack) return { ok: false, reason: 'type' };
  endAttack(state, attack, events, true);
  return { ok: true };
}

export function launchPlayerNuke(state, typeId, targetTile, events = []) {
  return launchNuke(state, state.humanId, typeId, targetTile, events);
}

export function proposePlayerAlliance(state, targetId, events = []) {
  return proposeAlliance(state, state.humanId, targetId, events)
    ? { ok: true }
    : { ok: false, reason: 'alliance' };
}

export function answerAllianceRequest(state, requestId, accept, events = []) {
  const request = state.allianceRequests.find((entry) => entry.id === requestId);
  if (!request || request.to !== state.humanId) return { ok: false, reason: 'type' };
  const ok = accept ? acceptAlliance(state, requestId, events) : declineAlliance(state, requestId, events);
  return ok ? { ok: true } : { ok: false, reason: 'type' };
}

export function breakPlayerAlliance(state, otherId, events = []) {
  const ok = breakAlliance(state, state.humanId, otherId, events, 'player');
  return ok ? { ok: true } : { ok: false, reason: 'alliance' };
}

export function playerPendingRequest(state) {
  return state.allianceRequests.find((request) => request.to === state.humanId) || null;
}

export function playerAllies(state) {
  return state.players.filter((player) => player.id !== state.humanId && player.alive && areAllied(state, state.humanId, player.id));
}

export function tradeRoutes(state) {
  return state.tradeShips;
}

// MARK: - Save and restore

export function validateSave(raw) {
  if (!raw || typeof raw !== 'object') return { ok: false, reason: 'empty' };
  if (raw.version !== SAVE_VERSION) return { ok: false, reason: 'version' };
  if (!raw.world || !raw.owner || !raw.players || !Array.isArray(raw.players)) return { ok: false, reason: 'shape' };
  if (raw.world.width * raw.world.height !== raw.owner.length) return { ok: false, reason: 'shape' };
  if (!raw.world.terrain || raw.world.terrain.length !== raw.owner.length) return { ok: false, reason: 'shape' };
  if (!raw.world.elevation || raw.world.elevation.length !== raw.owner.length) return { ok: false, reason: 'shape' };
  if (!raw.fallout || raw.fallout.length !== raw.owner.length) return { ok: false, reason: 'shape' };
  if (!raw.players.length) return { ok: false, reason: 'shape' };
  if (raw.humanId >= 0 && !raw.players[raw.humanId]) return { ok: false, reason: 'shape' };
  if (!['landrush', 'playing', 'ended'].includes(raw.phase)) return { ok: false, reason: 'phase' };
  return { ok: true };
}

/** A JSON-safe view, for tests and diagnostics (not used for IndexedDB). */
export function serializeState(state) {
  return {
    ...state,
    owner: Array.from(state.owner),
    fallout: Array.from(state.fallout),
    world: {
      ...state.world,
      terrain: Array.from(state.world.terrain),
      elevation: Array.from(state.world.elevation),
    },
  };
}

export function restoreSerialized(raw) {
  if (!raw) return null;
  const restored = {
    ...raw,
    owner: Int16Array.from(raw.owner),
    fallout: Uint32Array.from(raw.fallout),
    world: {
      ...raw.world,
      terrain: Uint8Array.from(raw.world.terrain),
      elevation: Uint8Array.from(raw.world.elevation),
    },
  };
  return validateSave(restored).ok ? restored : null;
}

export const CONFIG = {
  COMMAND,
  DIFFICULTY,
  PERSONALITY,
  MIN_TROOPS,
  MAP_TYPES,
  MAP_SIZES,
  DIFFICULTIES,
  PERSONALITIES,
};
