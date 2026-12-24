/**
 * Six handcrafted starting conditions. Each one builds real settlements,
 * kingdoms, buildings and people, then lets the simulation run freely.
 */

import { generateWorld, findStartSpots, spawnBand, spawnWildlife, siteScore } from './worldgen.js';
import { activeSettlements, distance, totalPopulation } from './entities.js';
import {
  addBuildingInstantly, assignJobs, foundSettlement,
  setSettlementKingdom, updatePopulation,
} from './settlements.js';
import { expandClaim } from './buildings.js';
import { formKingdom } from './kingdoms.js';
import { ensureRelation } from './diplomacy.js';
import { applyDisaster } from './disasters.js';
import { updateTradeRoutes } from './economy.js';
import { recordEvent } from './history.js';
import { isLandCode, TERRAIN } from './terrain.js';
import { createCampaignState, campaignTempers } from './campaign-state.js';
import { createUnit, unitSpawnTile, countReachableCitySites } from './units.js';
import { initFog } from './fog.js';
import { DIFFICULTIES, NATIONS, NATION_KEYS, bonus } from './campaign-rules.js';
import { hashSeed } from './rng.js';

export const SCENARIOS = Object.freeze([
  { id: 'first-civilization', type: 'continents', seed: 'first-dawn', minDistance: 8 },
  { id: 'twin-kingdoms', type: 'continents', seed: 'twin-rivers', minDistance: 14 },
  { id: 'island-nations', type: 'archipelago', seed: 'island-chain', minDistance: 20 },
  { id: 'great-drought', type: 'desert', seed: 'long-thirst', minDistance: 16 },
  { id: 'after-disaster', type: 'continents', seed: 'ashfall', minDistance: 8 },
  { id: 'age-of-trade', type: 'continents', seed: 'salt-road', minDistance: 12 },
]);

function tech(overrides = {}) {
  return {
    agriculture: 0, construction: 0, mining: 0, transport: 0, trade: 0, medicine: 0, military: 0, governance: 0,
    ...overrides,
  };
}

function makeSettlement(world, spot, options = {}) {
  const band = spawnBand(world, spot, options.population || 12);
  const settlement = foundSettlement(world, {
    x: spot.x,
    y: spot.y,
    founders: band,
    name: options.name,
    kingdomId: options.kingdomId || 0,
    resources: options.resources || { food: 24, wood: 18, stone: 8, iron: 2 },
    stability: options.stability ?? 62,
    happiness: options.happiness ?? 62,
  });
  if (!settlement) return null;
  for (const type of options.starter || []) addBuildingInstantly(world, settlement, type);
  for (const type of options.ruins || []) {
    const ruin = addBuildingInstantly(world, settlement, type, { complete: false });
    if (ruin) {
      ruin.ruined = true;
      ruin.hp = 12 + world.rng.int(0, 24);
      ruin.complete = false;
      ruin.active = false;
    }
  }
  settlement.stage = Math.max(0, options.stage ?? 0);
  if (options.capital) settlement.capital = true;
  updatePopulation(world, settlement);
  assignJobs(world, settlement);
  expandClaim(world, settlement);
  return settlement;
}

function makeKingdom(world, settlement, name, kingdomTech, era = 0) {
  const kingdom = formKingdom(world, settlement, { name, tech: kingdomTech, era });
  if (!kingdom) return null;
  kingdom.tech = { ...tech(), ...kingdomTech };
  kingdom.era = era;
  kingdom.treasury = 30 + world.rng.int(0, 20);
  return kingdom;
}

function findScenarioSpots(world, count, minDistance = 14) {
  const spots = findStartSpots(world, count, { minDistance });
  return spots;
}

function bestPair(spots, min = 14, max = 40) {
  let best = null;
  let bestDistance = Infinity;
  for (let i = 0; i < spots.length; i += 1) {
    for (let j = i + 1; j < spots.length; j += 1) {
      const d = distance(spots[i].x, spots[i].y, spots[j].x, spots[j].y);
      if (d >= min && d <= max && d < bestDistance) {
        bestDistance = d;
        best = [spots[i], spots[j]];
      }
    }
  }
  return best;
}

function setupFirstCivilization(world) {
  const spots = findScenarioSpots(world, 2, 10);
  if (!spots.length) return;
  makeSettlement(world, spots[0], {
    name: 'Dawnrest',
    population: 10,
    stage: 0,
    starter: ['farm', 'lumberCamp', 'storage', 'house', 'house'],
    resources: { food: 26, wood: 20, stone: 8, iron: 1 },
    stability: 72,
  });
}

function setupTwinKingdoms(world) {
  const spots = findScenarioSpots(world, 8, 10);
  const pair = bestPair(spots, 18, 38) || [spots[0], spots[1]];
  if (!pair[0] || !pair[1]) return;
  const east = makeSettlement(world, pair[0], {
    name: 'Valedorn',
    population: 30,
    stage: 2,
    starter: ['house', 'house', 'house', 'house', 'house', 'farm', 'farm', 'lumberCamp', 'storage', 'market'],
    resources: { food: 28, wood: 24, stone: 14, iron: 3 },
    stability: 66,
  });
  const west = makeSettlement(world, pair[1], {
    name: 'Kelmara',
    population: 28,
    stage: 2,
    starter: ['house', 'house', 'house', 'house', 'farm', 'farm', 'lumberCamp', 'storage', 'market'],
    resources: { food: 26, wood: 22, stone: 12, iron: 4 },
    stability: 63,
  });
  if (!east || !west) return;
  const a = makeKingdom(world, east, 'Valedorn', tech({ agriculture: 1, construction: 1, trade: 1 }), 0);
  const b = makeKingdom(world, west, 'Kelmara', tech({ agriculture: 1, military: 1, trade: 1 }), 0);
  if (!a || !b) return;
  ensureRelation(world, a, b);
  a.relations[b.id] = { score: -48, state: 'peace', since: world.tick, trade: false };
  b.relations[a.id] = { score: -48, state: 'peace', since: world.tick, trade: false };
  recordEvent(world, {
    key: 'borderDispute',
    category: 'diplomacy',
    params: { a: a.name, b: b.name },
    severity: 2,
    kingdomId: a.id,
    settlementId: east.id,
    x: east.x,
    y: east.y,
  });
}

function setupIslandNations(world) {
  const spots = findScenarioSpots(world, 5, 18);
  const picked = [];
  for (const spot of spots) {
    if (picked.every((other) => distance(spot.x, spot.y, other.x, other.y) > 24)) picked.push(spot);
    if (picked.length >= 3) break;
  }
  while (picked.length < 3 && spots[picked.length]) picked.push(spots[picked.length]);
  const names = ['Tidehold', 'Coralreach', 'Stormwatch'];
  picked.forEach((spot, index) => {
    const settlement = makeSettlement(world, spot, {
      name: names[index],
      population: 20,
      stage: 2,
      starter: ['house', 'house', 'house', 'farm', 'storage', 'harbor', 'market'],
      resources: { food: 22, wood: 18, stone: 10, iron: 2 },
      stability: 65,
    });
    if (settlement) makeKingdom(world, settlement, ['Aurelia', 'Nerida', 'Skarn'][index], tech({ trade: 1, transport: 1, agriculture: 1 }), 0);
  });
}

function setupGreatDrought(world) {
  const spots = findScenarioSpots(world, 2, 16);
  if (spots.length < 1) return;
  const capital = makeSettlement(world, spots[0], {
    name: 'Sunhollow',
    population: 26,
    stage: 2,
    starter: ['house', 'house', 'house', 'farm', 'farm', 'storage', 'market'],
    resources: { food: 7, wood: 12, stone: 8, iron: 1 },
    stability: 42,
  });
  if (!capital) return;
  const kingdom = makeKingdom(world, capital, 'Sunhollow', tech({ agriculture: 1, construction: 1 }), 0);
  if (!kingdom) return;
  if (spots[1]) {
    const hamlet = makeSettlement(world, spots[1], {
      name: 'Dustwell',
      population: 12,
      stage: 1,
      kingdomId: kingdom.id,
      starter: ['farm', 'storage', 'tent'],
      resources: { food: 4, wood: 8, stone: 4, iron: 0 },
      stability: 36,
    });
    if (hamlet) setSettlementKingdom(world, hamlet, kingdom);
  }
  applyDisaster(world, 'drought', capital.x, capital.y, { radius: 10, duration: 720, source: 'nature' });
}

function setupAfterDisaster(world) {
  const spots = findScenarioSpots(world, 3, 10);
  if (!spots.length) return;
  const spot = spots[0];
  applyDisaster(world, 'meteor', spot.x + 7, spot.y + 2, { radius: 4, source: 'nature' });
  const settlement = makeSettlement(world, spot, {
    name: 'Ashfall',
    population: 11,
    stage: 1,
    starter: ['house', 'farm', 'storage'],
    ruins: ['house', 'farm', 'lumberCamp', 'market'],
    resources: { food: 6, wood: 5, stone: 9, iron: 1 },
    stability: 34,
  });
  if (!settlement) return;
  settlement.disasterAt = world.tick;
  settlement.recoveryFrom = { tick: world.tick, population: 11, food: 6, buildings: settlement.buildingIds.length };
  world.challenges.disasterRecovery = {
    settlementId: settlement.id,
    tick: world.tick,
    population: 11,
    food: 6,
    name: settlement.name,
  };
  recordEvent(world, {
    key: 'disaster',
    category: 'disaster',
    params: { kind: 'meteor', settlement: settlement.name, deaths: 0, buildings: 4, source: 'history' },
    severity: 3,
    settlementId: settlement.id,
    x: settlement.x,
    y: settlement.y,
  });
}

function setupAgeOfTrade(world) {
  const spots = findScenarioSpots(world, 8, 12);
  if (spots.length < 4) return;
  const pairA = bestPair(spots, 12, 34) || [spots[0], spots[1]];
  const pairB = bestPair(spots.filter((spot) => !pairA.includes(spot)), 12, 34) || [spots[2], spots[3]];
  const first = makeSettlement(world, pairA[0], {
    name: 'Saltmere',
    population: 24,
    stage: 2,
    starter: ['house', 'house', 'house', 'farm', 'market', 'storage', 'harbor'],
    resources: { food: 34, wood: 22, stone: 14, iron: 3, gold: 16 },
    stability: 72,
  });
  const second = makeSettlement(world, pairA[1], {
    name: 'Gildedford',
    population: 18,
    stage: 2,
    starter: ['house', 'house', 'house', 'farm', 'market', 'storage'],
    resources: { food: 24, wood: 18, stone: 10, iron: 2, gold: 12 },
    stability: 68,
  });
  const third = makeSettlement(world, pairB[0], {
    name: 'Amberport',
    population: 21,
    stage: 2,
    starter: ['house', 'house', 'house', 'farm', 'market', 'storage', 'harbor'],
    resources: { food: 30, wood: 18, stone: 12, iron: 3, gold: 18 },
    stability: 70,
  });
  const fourth = makeSettlement(world, pairB[1], {
    name: 'Copperwick',
    population: 16,
    stage: 1,
    starter: ['house', 'house', 'house', 'farm', 'market', 'storage'],
    resources: { food: 20, wood: 14, stone: 8, iron: 1, gold: 8 },
    stability: 62,
  });
  if (!first || !second || !third || !fourth) return;
  const a = makeKingdom(world, first, 'Mercia', tech({ trade: 2, transport: 1, agriculture: 1, construction: 1 }), 1);
  const b = makeKingdom(world, third, 'Orinth', tech({ trade: 2, transport: 1, agriculture: 1, governance: 1 }), 1);
  if (!a || !b) return;
  setSettlementKingdom(world, second, a);
  setSettlementKingdom(world, fourth, b);
  ensureRelation(world, a, b);
  a.relations[b.id] = { score: 32, state: 'peace', since: world.tick, trade: true };
  b.relations[a.id] = { score: 32, state: 'peace', since: world.tick, trade: true };
  world.stats.tradeGold = 120;
  updateTradeRoutes(world);
}

const SETUPS = {
  'first-civilization': setupFirstCivilization,
  'twin-kingdoms': setupTwinKingdoms,
  'island-nations': setupIslandNations,
  'great-drought': setupGreatDrought,
  'after-disaster': setupAfterDisaster,
  'age-of-trade': setupAgeOfTrade,
};

export function scenarioById(id) {
  return SCENARIOS.find((scenario) => scenario.id === id) || null;
}

export function createScenario(id, options = {}) {
  const definition = scenarioById(id);
  if (!definition) return null;
  const world = generateWorld({
    seed: options.seed || definition.seed,
    size: options.size || 128,
    type: definition.type,
    withLife: false,
    mode: 'free',
    scenarioId: id,
    name: options.name || definition.seed,
  });
  spawnWildlife(world);
  SETUPS[id](world);
  world.scenarioId = id;
  world.mode = 'free';
  world.lastHistoryTick = world.tick;
  // A fresh scenario opens on its first real chronicle entries.
  if (!world.events.length) {
    recordEvent(world, {
      key: 'scenarioStart',
      category: 'world',
      params: { scenario: id, population: totalPopulation(world) },
      severity: 2,
    });
  }
  return world;
}

function findCampaignSpots(world, count) {
  const chosen = [];
  const farEnough = (x, y) => chosen.every((spot) => distance(spot.x, spot.y, x, y) >= 24);
  for (let attempt = 0; attempt < 5 && chosen.length < count; attempt += 1) {
    const spots = findStartSpots(world, count, { minDistance: 24 });
    for (const spot of spots) {
      if (chosen.length >= count) break;
      if (farEnough(spot.x, spot.y)) chosen.push(spot);
    }
  }
  // Deterministic fallback: best legal land tile at least 24 tiles away.
  while (chosen.length < count) {
    let best = null;
    let bestScore = -Infinity;
    for (let index = 0; index < world.terrain.length; index += 1) {
      if (!isLandCode(world.terrain[index])) continue;
      const code = world.terrain[index];
      if (code === TERRAIN.MOUNTAIN || code === TERRAIN.SNOW || code === TERRAIN.VOLCANIC) continue;
      const x = (index % world.size) + 0.5;
      const y = Math.floor(index / world.size) + 0.5;
      if (!farEnough(x, y)) continue;
      const score = siteScore(world, index);
      if (score > bestScore) {
        bestScore = score;
        best = { index, x, y, score };
      }
    }
    if (!best) break;
    chosen.push(best);
  }
  return chosen;
}

function makeCampaignCapital(world, spot, { name, nation, locale } = {}) {
  const info = NATIONS[nation];
  const settlement = makeSettlement(world, spot, {
    population: 12,
    stage: 1,
    starter: ['house', 'house', 'farm', 'lumberCamp', 'storage'],
    resources: { food: 30, wood: 24, stone: 12, iron: 2, gold: 30 },
    stability: 65,
    happiness: 65,
    name: info?.cities[locale][0],
  });
  if (!settlement) return null;
  const kingdom = formKingdom(world, settlement, {
    name: name || info?.name[locale], color: info?.color, banner: info?.banner,
  });
  if (!kingdom) return null;
  kingdom.tech = { ...tech() };
  kingdom.era = 0;
  kingdom.treasury = 30;
  return { settlement, kingdom };
}

/** Nations for the rivals: distinct, never the player's, and the same for the same seed. */
function rivalNations(seed, nation) {
  return NATION_KEYS.filter((key) => key !== nation)
    .sort((a, b) => hashSeed(`${seed}:${a}`) - hashSeed(`${seed}:${b}`));
}

/**
 * Turn-based campaign: one player kingdom and one to three rivals. Without a
 * `nation` every civilization is generated and has no trait, as in 1.1.0.
 */
function buildCampaignWorld({
  seed, size = 128, type = 'continents', rivals = 2, name, nation, difficulty = 'normal', locale = 'en',
} = {}, candidateSeed = seed) {
  const language = locale === 'ko' ? 'ko' : 'en';
  const chosen = typeof nation === 'string' && Object.hasOwn(NATIONS, nation) ? nation : null;
  const others = chosen ? rivalNations(seed, chosen) : [];
  const nations = {};
  const world = generateWorld({
    seed: candidateSeed,
    size,
    type,
    withLife: false,
    name,
  });
  world.mode = 'lead';
  spawnWildlife(world);
  const wantedRivals = Math.max(1, Math.min(3, Number.isFinite(Number(rivals)) ? Math.floor(Number(rivals)) : 2));
  const spots = findCampaignSpots(world, wantedRivals + 1);
  const playerEntry = makeCampaignCapital(world, spots[0], { name, nation: chosen, locale: language });
  const kingdoms = [];
  if (playerEntry) {
    kingdoms.push(playerEntry.kingdom);
    if (chosen) nations[playerEntry.kingdom.id] = chosen;
  }
  for (let i = 1; i < spots.length; i += 1) {
    const rival = others[i - 1];
    const entry = makeCampaignCapital(world, spots[i], { nation: rival, locale: language });
    if (!entry) continue;
    kingdoms.push(entry.kingdom);
    if (rival) nations[entry.kingdom.id] = rival;
  }
  for (let i = 0; i < kingdoms.length; i += 1) {
    for (let j = i + 1; j < kingdoms.length; j += 1) {
      ensureRelation(world, kingdoms[i], kingdoms[j]);
      kingdoms[i].relations[kingdoms[j].id].score = 0;
      kingdoms[j].relations[kingdoms[i].id].score = 0;
    }
  }
  const player = playerEntry?.kingdom || null;
  if (player) {
    world.campaign = createCampaignState(player.id);
    Object.assign(world.campaign, {
      nations, locale: language, difficulty: Object.hasOwn(DIFFICULTIES, difficulty) ? difficulty : 'normal',
    });
    for (const kingdom of kingdoms) {
      if (kingdom.id === player.id) continue;
      const score = bonus(world, player.id, 'relation') + bonus(world, kingdom.id, 'relation');
      player.relations[kingdom.id].score = score;
      kingdom.relations[player.id].score = score;
    }
    world.campaign.turnStartTick = world.tick;
    world.campaign.lastEventId = world.nextEventId - 1;
    world.campaign.rivalCapitals = kingdoms
      .filter((kingdom) => kingdom.id !== player.id)
      .map((kingdom) => ({ kingdomId: kingdom.id, settlementId: kingdom.capitalId }));
    world.campaign.tempers = campaignTempers(world, player.id);
    for (const type of ['scout', 'warriors']) {
      const tile = unitSpawnTile(world, playerEntry.settlement);
      if (tile) createUnit(world, type, player.id, tile.x, tile.y);
    }
    initFog(world);
  }
  world.mode = player ? 'lead' : 'free';
  world.lastHistoryTick = world.tick;
  return world;
}

/** Turn-based campaign: one player kingdom and one to three rivals. */
export function createCampaignWorld(options = {}) {
  const baseSeed = options?.seed;
  let fallback = null;
  for (let attempt = 0; attempt < 64; attempt += 1) {
    // The first attempt always uses the requested seed unchanged. Retries use
    // a deterministic suffix so a seed always maps to the same usable world.
    const candidateSeed = attempt === 0 || baseSeed == null ? baseSeed : `${baseSeed}~${attempt}`;
    const world = buildCampaignWorld(options, candidateSeed);
    fallback = world;
    const player = world.campaign
      ? (world.kingdoms || []).find((kingdom) => kingdom && kingdom.id === world.campaign.kingdomId)
      : null;
    const capital = player
      ? (world.maps?.settlements?.get?.(player.capitalId)
        || (world.settlements || []).find((settlement) => settlement.id === player.capitalId))
      : null;
    if (!capital || countReachableCitySites(world, capital.x, capital.y, 2) >= 2) return world;
  }
  return fallback;
}

/** Observation mode: a populated random map that can run on its own. */
export function createObservationWorld(options = {}) {
  const world = generateWorld({
    seed: options.seed,
    size: options.size || 128,
    type: options.type || 'continents',
    withLife: true,
    bands: 5,
    mode: 'observe',
  });
  world.mode = 'observe';
  return world;
}

export const SCENARIO_KEYS = Object.freeze(SCENARIOS.map((scenario) => scenario.id));

export { siteScore };
