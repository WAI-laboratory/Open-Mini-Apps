/** Turn-based campaign choices, diplomacy, turn closure and victory. */

import {
  TURN_TICKS, LAST_TURN, SCIENCE_TARGET,
  isLead, isPlayer, playerKingdom,
} from './campaign-state.js';
import {
  TECH_KEYS, totalTech, techNeedWeights, sciencePopulation, techCost, goldFactor,
} from './technology.js';
import {
  BUILDING_INFO, BUILDING_TYPES, countBuildings, techAllows, canAfford,
  completeConstruction, claimTile, housingCapacity, storageCapacity,
} from './buildings.js';
import {
  cityProduction, startPlayerConstruction, playerBuildingSite, assignJobs, updatePopulation,
  playerBuildingWork, clearPlayerProductionItem, ensureUnitProductionStarted, completePlayerUnit, recordBuilt,
  addBuildingInstantly,
} from './settlements.js';
import {
  UNIT_INFO, hasSuggestedSite, hasUnexploredLand, unitSpawnTile, unitsTurn, unitWork,
} from './units.js';
import {
  INSPIRATIONS, WONDER_TYPES, bonus, hasNationRules,
} from './campaign-rules.js';
import {
  hasMet, refreshVision,
} from './fog.js';
import {
  createBuilding, createHuman, removeBuilding, activeSettlements, clamp, settlementPopulation,
} from './entities.js';
import {
  ensureRelation, declareWar, makePeace, formAlliance,
} from './diplomacy.js';
import { recordEvent } from './history.js';
import { isWaterCode } from './terrain.js';
import { refreshSettlementRates, pooledResource, pullPlayerResources, transferResource } from './economy.js';

export { cityProduction };

const OFFER_KINDS = ['trade', 'alliance', 'peace'];
const DIPLOMACY_IDS = ['war', 'peace', 'trade', 'alliance', 'gift'];
const BUILDING_PRODUCTION_ITEMS = BUILDING_TYPES.filter((type) => type !== 'tent');
const UNIT_PRODUCTION_ITEMS = Object.keys(UNIT_INFO);
const WEALTH_ITEM = 'wealth';
const BOLD_DRIFT_PER_TURN = 3.3;
const WONDER_SCORE = 10;
// Rivals put part of their capital's work into wonders once they are settled in.
const RIVAL_WONDER_TURN = 12;
const RIVAL_WONDER_SHARE = 0.35;
// shortcut: growth stops at this many people in the world, raise it if phones keep up.
const GROWTH_PEOPLE_LIMIT = 600;

function effectiveAtWar(kingdom) {
  return Boolean(kingdom?.atWar) || Object.values(kingdom?.relations || {}).some((relation) => relation?.state === 'war');
}

function warningImminent(world, kingdom) {
  const turn = world?.campaign?.turn ?? 0;
  return Object.values(kingdom?.relations || {}).some((relation) => {
    if (!relation || relation.state === 'war') return false;
    if (relation.warningTurn == null) return false;
    return turn - relation.warningTurn <= 5;
  });
}

function kingdomThreatened(world, kingdom) {
  return effectiveAtWar(kingdom) || warningImminent(world, kingdom);
}

/* ---------------------------------------------------------------- economy */

export function sciencePerTurn(world, kingdom) {
  if (!world || !kingdom) return 0;
  const settlements = activeSettlements(world).filter((settlement) => settlement.kingdomId === kingdom.id);
  if (!settlements.length) return 0;
  let population = 0;
  let scholars = 0;
  let workshops = 0;
  let stability = 0;
  for (const settlement of settlements) {
    population += sciencePopulation(settlement.population || 0);
    scholars += Math.min(settlement.jobCounts?.scholar || 0, 3);
    workshops += countBuildings(world, settlement, 'workshop');
    stability += settlement.stability || 0;
  }
  stability /= settlements.length;
  const food = settlements.reduce((sum, settlement) => sum + (settlement.resources.food || 0), 0);
  const foodFactor = food < population * 1.5 ? 0.55 : 1;
  const eraBoost = 1 + (kingdom.era || 0) * 0.04;
  const perCall = (population * 0.0016 + scholars * 0.008 + workshops * 0.0035)
    * (0.55 + stability / 160) * foodFactor * eraBoost * 15
    * (1 + bonus(world, kingdom.id, 'science'));
  return perCall * (TURN_TICKS / 15);
}

export function goldPerTurn(world, kingdom) {
  if (!world || !kingdom) return 0;
  let population = 0;
  let soldiers = 0;
  let markets = 0;
  for (const settlement of activeSettlements(world)) {
    if (settlement.kingdomId !== kingdom.id) continue;
    population += settlement.population || 0;
    soldiers += settlement.soldiers || 0;
    markets += countBuildings(world, settlement, 'market');
  }
  return ((population * 0.0025 + markets * 0.012) * goldFactor(world, kingdom) - soldiers * 0.012) * TURN_TICKS;
}

/* --------------------------------------------------------------- research */

function buildingUnlocks(world, kingdom, key, level) {
  const nextTech = { ...(kingdom.tech || {}), [key]: level };
  const out = [];
  for (const [buildingKey, info] of Object.entries(BUILDING_INFO)) {
    if (!info?.tech) continue;
    if (info.wonder && (!hasNationRules(world) || world.campaign.wonders[buildingKey])) continue;
    if (info.tech[key] !== level) continue;
    if (techAllows(nextTech, info.tech)) out.push(buildingKey);
  }
  return out;
}

/** Current value of an inspiration goal for the player. */
function inspirationValue(world, player, metric) {
  const cities = activeSettlements(world).filter((settlement) => settlement.kingdomId === player.id);
  const count = (type) => cities.reduce((sum, city) => sum + countBuildings(world, city, type), 0);
  if (metric === 'farms') return count('farm');
  if (metric === 'mines') return count('mine');
  if (metric === 'markets') return count('market');
  if (metric === 'barracks') return count('barracks');
  if (metric === 'buildings') return count();
  if (metric === 'cities') return cities.length;
  if (metric === 'met') return (world.campaign.met || []).length;
  if (metric === 'population') return cities.reduce((sum, city) => sum + (city.population || 0), 0);
  if (metric === 'warriors') return (world.units || []).filter((unit) => unit.kingdomId === player.id && unit.type === 'warriors').length;
  if (metric === 'wonders') return wondersOf(world, player.id).length;
  return 0;
}

/** `{ ready }` once a discount waits, otherwise the next goal, or null when none is left. */
export function inspirationStatus(world, key) {
  const player = playerKingdom(world);
  if (!player || !hasNationRules(world) || !INSPIRATIONS[key]) return null;
  const state = world.campaign.inspirations[key] || { done: 0, ready: false };
  const step = INSPIRATIONS[key][state.ready ? state.done - 1 : state.done];
  if (!step) return null;
  const [metric, goal] = step;
  return { metric, goal, value: Math.min(goal, inspirationValue(world, player, metric)), ready: state.ready };
}

function updateInspirations(world, player) {
  if (!hasNationRules(world)) return;
  for (const key of TECH_KEYS) {
    if ((player.tech?.[key] || 0) >= 9) continue;
    const status = inspirationStatus(world, key);
    if (!status || status.ready || status.value < status.goal) continue;
    world.campaign.inspirations[key] = { done: (world.campaign.inspirations[key]?.done || 0) + 1, ready: true };
    recordEvent(world, {
      key: 'inspiration',
      category: 'technology',
      params: { tech: key },
      severity: 2,
      kingdomId: player.id,
    });
  }
}

export function researchOptions(world) {
  if (!isLead(world)) return [];
  const kingdom = playerKingdom(world);
  if (!kingdom) return [];
  const settlements = activeSettlements(world).filter((settlement) => settlement.kingdomId === kingdom.id);
  const weights = techNeedWeights(world, kingdom, settlements);
  const available = TECH_KEYS.filter((key) => (kingdom.tech?.[key] || 0) < 9);
  let recommendedKey = null;
  let bestWeight = -Infinity;
  for (const key of available) {
    // A need that research alone cannot fix, such as no stone nearby, must not hold the advice forever.
    const weight = (weights[key] || 1) * (inspirationStatus(world, key)?.ready ? 1.6 : 1) / (1 + 0.3 * (kingdom.tech?.[key] || 0));
    if (weight > bestWeight) {
      bestWeight = weight;
      recommendedKey = key;
    }
  }
  const rate = sciencePerTurn(world, kingdom);
  return available.map((key) => {
    const cost = techCost(world, kingdom, key);
    const remaining = Math.max(0, cost - (kingdom.techPoints || 0));
    const turns = rate > 0 ? Math.max(1, Math.ceil(remaining / rate)) : null;
    const level = (kingdom.tech?.[key] || 0) + 1;
    return {
      key,
      level,
      cost,
      turns,
      unlocks: buildingUnlocks(world, kingdom, key, level),
      inspiration: inspirationStatus(world, key),
      recommended: key === recommendedKey,
    };
  });
}

export function setResearch(world, key) {
  if (!isLead(world)) return false;
  const kingdom = playerKingdom(world);
  if (!kingdom) return false;
  if (key === null) {
    world.campaign.research = null;
    return true;
  }
  if (!TECH_KEYS.includes(key)) return false;
  if ((kingdom.tech?.[key] || 0) >= 9) return false;
  world.campaign.research = key;
  return true;
}

/* ---------------------------------------------------------------- wonders */

/** Wonders whose city is still standing and belongs to the kingdom. */
export function wondersOf(world, kingdomId) {
  return Object.entries(world?.campaign?.wonders || {})
    .filter(([, id]) => {
      const city = ifMapGet(world.maps?.settlements, id);
      return Boolean(city?.alive && city.kingdomId === kingdomId);
    })
    .map(([type]) => type);
}

/** Wonders nobody has finished yet. */
export function openWonders(world) {
  return hasNationRules(world) ? WONDER_TYPES.filter((type) => !world.campaign.wonders[type]) : [];
}

function finishRivalWonder(world, player, rival, capital, type) {
  const campaign = world.campaign;
  const site = addBuildingInstantly(world, capital, type);
  campaign.wonders[type] = capital.id;
  delete campaign.rivalWonders[rival.id];
  const met = hasMet(world, rival.id);
  recordEvent(world, met ? {
    key: 'wonder',
    category: 'settlement',
    params: { kingdom: rival.name, settlement: capital.name, building: type },
    severity: 3,
    kingdomId: rival.id,
    settlementId: capital.id,
    x: site?.x ?? capital.x,
    y: site?.y ?? capital.y,
  } : { key: 'wonderFar', category: 'settlement', params: { building: type }, severity: 2 });
  // Work the player already put in comes back as gold, so losing the race is not a total loss.
  for (const [id, entry] of Object.entries(campaign.production)) {
    const city = playerSettlement(world, Number(id));
    if (!city) continue;
    if (entry.item === type) setProduction(world, city.id, null);
    if (entry.reask === type) delete entry.reask;
    const saved = campaign.production[id]?.saved;
    const amount = Math.round(saved?.[type] || 0);
    if (saved) {
      delete saved[type];
      if (!campaign.production[id].item && !campaign.production[id].reask && !Object.keys(saved).length) delete campaign.production[id];
    }
    if (entry.item !== type && !amount) continue;
    player.treasury = Math.min(99999, (player.treasury || 0) + amount);
    recordEvent(world, {
      key: 'wonderLost',
      category: 'settlement',
      params: { settlement: city.name, building: type, amount },
      severity: 3,
      kingdomId: player.id,
      settlementId: city.id,
      x: city.x,
      y: city.y,
    });
  }
}

function advanceRivalWonders(world, player) {
  const campaign = world.campaign;
  if (!hasNationRules(world) || campaign.turn < RIVAL_WONDER_TURN) return;
  for (const rival of world.kingdoms || []) {
    if (!rival?.active || rival.id === player.id) continue;
    const capital = ifMapGet(world.maps?.settlements, rival.capitalId);
    if (!capital?.alive || capital.kingdomId !== rival.id) continue;
    let project = campaign.rivalWonders[rival.id];
    if (!project || campaign.wonders[project.item]) {
      const choices = openWonders(world).filter((type) => {
        const info = BUILDING_INFO[type];
        return techAllows(rival.tech || {}, info.tech) && capital.stage >= info.stage
          && (!info.coast || settlementHasCoast(world, capital));
      });
      if (!choices.length) continue;
      // Carry the work over; ids spread rivals across different wonders.
      project = { item: choices[rival.id % choices.length], progress: project?.progress || 0 };
      campaign.rivalWonders[rival.id] = project;
    }
    project.progress += cityProduction(world, capital) * RIVAL_WONDER_SHARE;
    if (project.progress >= playerBuildingWork(world, capital, project.item)) {
      finishRivalWonder(world, player, rival, capital, project.item);
    }
  }
}

/* ------------------------------------------------------------- production */

function unitBlocked(settlement, item) {
  const info = UNIT_INFO[item];
  if (!info) return { blocked: 'item', needs: null };
  if (item === 'settlers' && (settlement.population || 0) < (info.minPopulation || 0)) {
    return { blocked: 'population', needs: info.minPopulation || null };
  }
  return { blocked: null, needs: null };
}

function shortage(world, settlement, cost) {
  const missing = {};
  for (const [key, value] of Object.entries(cost || {})) {
    const maybe = key === 'gold' && world == null ? Infinity : pooledResource(world, settlement, key);
    const deficit = value - maybe;
    if (deficit > 0.000001) missing[key] = deficit;
  }
  return missing;
}

function missingTotal(missing) {
  return Object.values(missing || {}).reduce((sum, value) => sum + value, 0);
}

// Estimates current production rates on a copy so option builders stay pure.
function estimateRates(world, settlement) {
  const copy = { ...settlement, resources: { ...(settlement.resources || {}) } };
  try {
    refreshSettlementRates(world, copy);
  } catch {
    return settlement.production || {};
  }
  return copy.production || {};
}

function gatherTurns(rates, missing) {
  let turns = 0;
  for (const [key, deficit] of Object.entries(missing || {})) {
    const rate = ((rates?.[key] || 0)) * TURN_TICKS;
    if (!(rate > 0.0001)) return null;
    turns = Math.max(turns, Math.ceil(deficit / rate));
  }
  return turns;
}

function playerSettlement(world, settlementId) {
  if (!isLead(world)) return null;
  const player = playerKingdom(world);
  if (!player) return null;
  const id = Number(settlementId);
  const settlements = Array.isArray(world.settlements) ? world.settlements : [];
  const settlement = settlements.find((candidate) => candidate && candidate.id === id)
    || ifMapGet(world.maps?.settlements, id);
  if (!settlement || !settlement.alive || settlement.kingdomId !== player.id) return null;
  return settlement;
}

function ifMapGet(map, key) {
  return map && typeof map.get === 'function' ? map.get(key) : null;
}

function settlementHasCoast(world, settlement) {
  const cx = Math.floor(settlement.x);
  const cy = Math.floor(settlement.y);
  for (let dy = -2; dy <= 2; dy += 1) {
    for (let dx = -2; dx <= 2; dx += 1) {
      const x = cx + dx;
      const y = cy + dy;
      if (x < 0 || y < 0 || x >= world.size || y >= world.size) continue;
      if (isWaterCode(world.terrain[y * world.size + x])) return true;
    }
  }
  return false;
}

function itemBlocked(world, settlement, kingdom, item, info) {
  if (!techAllows(kingdom.tech || {}, info.tech)) {
    const unmet = Object.entries(info.tech || {})
      .filter(([key, level]) => (kingdom.tech?.[key] || 0) < level)
      .map(([, level]) => level);
    return { blocked: 'tech', needs: unmet.length ? Math.max(...unmet) : null };
  }
  if (info.wonder && Object.entries(world.campaign.production).some(([id, entry]) => (
    entry?.item === item && Number(id) !== settlement.id && playerSettlement(world, Number(id))
  ))) return { blocked: 'elsewhere', needs: null };
  if (settlement.stage < info.stage) return { blocked: 'stage', needs: info.stage };
  if (info.coast && !settlementHasCoast(world, settlement)) return { blocked: 'coast', needs: null };
  if (!playerBuildingSite(world, settlement, item)) return { blocked: 'site', needs: null };
  return { blocked: null, needs: null };
}

function pendingPlayerBuilding(world, settlement) {
  if (!settlement.pendingBuild) return null;
  return ifMapGet(world.maps?.buildings, settlement.pendingBuild)
    || (world.buildings || []).find((building) => building.id === settlement.pendingBuild)
    || null;
}

/** Gold to finish at once. A wonder costs more: it should be a choice, not a reflex. */
function buyPrice(item, remaining, missing) {
  return Math.ceil(remaining * (BUILDING_INFO[item]?.wonder ? 3 : 1.2) + missingTotal(missing) * 3);
}

function refundCost(settlement, cost) {
  for (const [key, value] of Object.entries(cost || {})) {
    settlement.resources[key] = (settlement.resources[key] || 0) + value;
  }
}

function saveProductionProgress(saved, item, progress) {
  if (!(progress > 0.000001)) return;
  saved[item] = progress;
}

function buildingNeedScores(world, settlement, kingdom) {
  const counts = {};
  for (const id of settlement.buildingIds || []) {
    const building = ifMapGet(world.maps?.buildings, id)
      || (world.buildings || []).find((candidate) => candidate.id === id);
    if (building?.complete) counts[building.type] = (counts[building.type] || 0) + 1;
  }
  const population = settlementPopulation(world, settlement);
  const capacity = housingCapacity(world, settlement);
  const stock = settlement.resources || {};
  const totalStock = (stock.wood || 0) + (stock.stone || 0) + (stock.iron || 0) + (stock.food || 0) * 0.2;
  const storage = storageCapacity(world, settlement);
  const coastal = settlementHasCoast(world, settlement);
  const stage = settlement.stage || 0;
  const era = kingdom.era || 0;
  const atWar = effectiveAtWar(kingdom);
  const scores = {};
  const add = (type, score) => {
    if (!BUILDING_PRODUCTION_ITEMS.includes(type)) return;
    const value = score + (counts[type] ? 0 : 8);
    if (!(type in scores) || value > scores[type]) scores[type] = value;
  };
  if (population + 2 > capacity) add('house', 96);
  if (capacity < population + 6 && capacity < population * 1.55) add('house', 90);
  if ((stock.food < population * 3 || (counts.farm || 0) < Math.ceil(population / 12))
    && (counts.farm || 0) < Math.ceil(population / 5) + 2) add('farm', 88);
  if (((stock.wood || 0) < 18 && (counts.lumberCamp || 0) < Math.max(2, Math.ceil(population / 14)))
    || (counts.lumberCamp || 0) < 1) add('lumberCamp', 84);
  if ((counts.storage || 0) < 1 + Math.floor(population / 26)
    && (counts.storage === 0 || totalStock > storage * 0.7)) add('storage', 60);
  if ((stock.stone || 0) < 20 && (counts.mine || 0) < Math.min(3, 1 + Math.floor(population / 30))) add('mine', 72);
  if (stage >= 1 && !counts.market) add('market', 70);
  if (population >= 22 && !counts.workshop) add('workshop', 64);
  if (population >= 26 && !counts.blacksmith && (stock.iron || 0) >= 4) add('blacksmith', 58);
  if (stage >= 2 && !counts.barracks) add('barracks', atWar ? 76 : 55);
  if (stage >= 2 && (atWar || population > 45) && !counts.watchtower) add('watchtower', 48);
  if (coastal && stage >= 1 && !counts.harbor && (stock.food || 0) < population * 6) add('harbor', 52);
  if (stage >= 3 && !counts.townHall) add('townHall', 66);
  if (population > 100 && settlement.capital && !counts.castle) add('castle', 42);
  if (population + 6 > capacity) add('house', 82);
  if ((stock.food || 0) < population * 1.5 && (counts.farm || 0) < Math.ceil(population / 4) + 2) add('farm', 58);
  if ((counts.house || 0) < Math.ceil(population / 7) && capacity < population * 2) add('house', 74);
  if (era >= 2 && (counts.watchtower || 0) < 2 && population > 60) add('watchtower', 15);
  if (atWar && (counts.barracks || 0) < 2 && population > 35) add('barracks', 25);
  return scores;
}

export function productionOptions(world, settlementId) {
  if (!isLead(world)) return [];
  const kingdom = playerKingdom(world);
  const settlement = playerSettlement(world, settlementId);
  if (!kingdom || !settlement) return [];
  const workRate = Math.max(1, cityProduction(world, settlement));
  const rates = estimateRates(world, settlement);
  const campaignEntry = world.campaign.production[settlement.id];
  const savedMap = campaignEntry?.saved || {};
  const pending = pendingPlayerBuilding(world, settlement);
  const options = [];
  for (const item of [...BUILDING_PRODUCTION_ITEMS, ...openWonders(world)]) {
    const info = BUILDING_INFO[item];
    if (!info) continue;
    const cost = { ...(info.cost || {}) };
    const active = Boolean(campaignEntry && campaignEntry.item === item && pending && !pending.complete && pending.type === item);
    const missing = active ? {} : shortage(world, settlement, cost);
    const { blocked, needs } = itemBlocked(world, settlement, kingdom, item, info);
    const work = active && pending.work ? pending.work : playerBuildingWork(world, settlement, item);
    const progress = active
      ? Math.min(work, Math.max(0, Number(pending?.progress) || 0))
      : Math.min(work, Math.max(0, Number(savedMap[item]) || 0));
    const remaining = Math.max(0, work - progress);
    let turns = null;
    if (!blocked) {
      if (Object.keys(missing).length) {
        const wait = gatherTurns(rates, missing);
        turns = wait == null ? null : wait + Math.ceil(remaining / workRate);
      } else {
        turns = Math.ceil(remaining / workRate);
      }
    }
    const buyCost = buyPrice(item, remaining, missing);
    options.push({
      item,
      kind: info.wonder ? 'wonder' : 'building',
      cost,
      missing,
      turns,
      buyCost,
      blocked,
      needs,
      recommended: false,
    });
  }
  for (const item of UNIT_PRODUCTION_ITEMS) {
    const info = UNIT_INFO[item];
    if (!info) continue;
    const cost = { ...(info.cost || {}) };
    const active = Boolean(campaignEntry && campaignEntry.item === item && campaignEntry.started);
    const missing = active ? {} : shortage(world, settlement, cost);
    const { blocked, needs } = unitBlocked(settlement, item);
    const work = unitWork(world, kingdom.id, item);
    const progress = Math.min(work, Math.max(0, Number(savedMap[item]) || 0));
    const remaining = Math.max(0, work - progress);
    let turns = null;
    if (!blocked) {
      if (Object.keys(missing).length) {
        const wait = gatherTurns(rates, missing);
        turns = wait == null ? null : wait + Math.ceil(remaining / workRate);
      } else {
        turns = Math.ceil(remaining / workRate);
      }
    }
    const buyCost = buyPrice(item, remaining, missing);
    options.push({
      item,
      kind: 'unit',
      cost,
      missing,
      turns,
      buyCost,
      blocked,
      needs,
      recommended: false,
    });
  }

  options.push({
    item: WEALTH_ITEM,
    kind: 'wealth',
    cost: {},
    missing: {},
    turns: null,
    buyCost: 0,
    blocked: null,
    needs: null,
    recommended: false,
  });

  let open = options.filter((option) => !option.blocked);
  let recommended = null;
  const myCities = activeSettlements(world).filter((settlement) => settlement.kingdomId === kingdom.id).length;
  const threat = kingdomThreatened(world, kingdom);
  const defenders = (world.units || []).filter((unit) => unit && unit.type === 'warriors'
    && unit.kingdomId === kingdom.id
    && Math.hypot(unit.x + 0.5 - settlement.x, unit.y + 0.5 - settlement.y) <= 3.5).length;
  const defenseEnough = !threat || defenders >= 2;
  if (threat && defenders < 2) {
    const warriorsOption = options.find((option) => option.item === 'warriors');
    const watchtowerOption = options.find((option) => option.item === 'watchtower');
    if (warriorsOption && !warriorsOption.blocked && warriorsOption.turns != null) {
      const warriorsShort = Object.keys(warriorsOption.missing || {}).length > 0;
      if (warriorsShort && watchtowerOption && !watchtowerOption.blocked && watchtowerOption.turns != null) recommended = watchtowerOption;
      else if (!warriorsShort) recommended = warriorsOption;
      else if (watchtowerOption && !watchtowerOption.blocked && watchtowerOption.turns != null) recommended = watchtowerOption;
    } else if (watchtowerOption && !watchtowerOption.blocked && watchtowerOption.turns != null) {
      recommended = watchtowerOption;
    }
  }
  const settlersOption = options.find((option) => option.item === 'settlers');
  const queuedSettler = Object.entries(world.campaign?.production || {}).some(([id, entry]) => (
    entry?.item === 'settlers' && Boolean(playerSettlement(world, Number(id)))
  ));
  const settlerUnit = (world.units || []).some((unit) => unit && unit.kingdomId === kingdom.id
    && unit.type === 'settlers' && unit.hp > 0);
  const populationNow = settlementPopulation(world, settlement);
  const settlerReady = myCities < 4 && populationNow >= 14
    && !queuedSettler && !settlerUnit
    && settlersOption && !settlersOption.blocked && settlersOption.turns != null
    && hasSuggestedSite(world, settlement.x, settlement.y);
  // A one-city start whose capital grows very fast can keep a building need
  // score every turn and never reach the settlers branch. Once the lone
  // capital can spare people, let settlers outrank non-urgent buildings.
  // 14 founds the second city 4-5 turns sooner than 40 with the same win rate.
  const crowdedCapital = myCities === 1 && populationNow >= 14 && settlerReady;
  if (!recommended) {
    const openBuildings = open.filter((option) => option.kind === 'building');
    const candidates = openBuildings.filter((option) => option.turns != null);
    if (candidates.length) {
      const scores = buildingNeedScores(world, settlement, kingdom);
      let best = null;
      let bestScore = 0;
      for (const option of candidates) {
        const score = scores[option.item] ?? 0;
        if (score > bestScore) {
          best = option;
          bestScore = score;
        }
      }
      if (best && !(crowdedCapital && bestScore < 80)) recommended = best;
    }
  }
  if (!recommended && defenders === 0) {
    const warriorsOption = options.find((option) => option.item === 'warriors');
    if (warriorsOption && !warriorsOption.blocked && warriorsOption.turns != null) recommended = warriorsOption;
  }
  if (!recommended && settlerReady) recommended = settlersOption;
  if (!recommended) {
    const costSum = (option) => Object.values(option.cost || {}).reduce((sum, value) => sum + value, 0);
    const missingBuildings = open
      .filter((option) => option.kind === 'building' && option.turns != null
        && countBuildings(world, settlement, option.item) === 0)
      .sort((a, b) => costSum(a) - costSum(b) || a.turns - b.turns
        || BUILDING_PRODUCTION_ITEMS.indexOf(a.item) - BUILDING_PRODUCTION_ITEMS.indexOf(b.item));
    if (missingBuildings.length) recommended = missingBuildings[0];
  }
  if (!recommended) {
    recommended = open.filter((option) => option.kind === 'wonder' && option.turns != null)
      .sort((a, b) => a.turns - b.turns)[0] || null;
  }
  if (!recommended) {
    const scoutOption = options.find((option) => option.item === 'scout');
    const scouts = (world.units || []).filter((unit) => unit && unit.kingdomId === kingdom.id && unit.type === 'scout').length;
    const queuedScouts = Object.entries(world.campaign?.production || {}).filter(([id, entry]) => (
      entry?.item === 'scout' && Boolean(playerSettlement(world, Number(id)))
    )).length;
    if (scouts === 0 && queuedScouts === 0 && scoutOption && !scoutOption.blocked && scoutOption.turns != null
      && hasUnexploredLand(world, kingdom.id)) {
      recommended = scoutOption;
    }
  }
  if (!recommended) {
    recommended = options.find((option) => option.item === WEALTH_ITEM) || null;
  }
  if (recommended) recommended.recommended = true;
  if (threat) {
    const warriors = options.find((option) => option.item === 'warriors');
    if (warriors && !warriors.blocked && (kingdom.treasury || 0) + 1e-9 >= warriors.buyCost) {
      open = [warriors, ...open.filter((option) => option !== warriors)];
    }
  }
  const blockedOptions = options.filter((option) => option.blocked);
  return [...open, ...blockedOptions];
}

export function setProduction(world, settlementId, item) {
  if (!isLead(world)) return false;
  const settlement = playerSettlement(world, settlementId);
  if (!settlement) return false;
  const campaign = world.campaign;
  const key = settlement.id;
  const existing = campaign.production[key];
  if (item !== null && !BUILDING_PRODUCTION_ITEMS.includes(item) && !openWonders(world).includes(item) && !UNIT_PRODUCTION_ITEMS.includes(item) && item !== WEALTH_ITEM) return false;
  if (item !== null && existing && existing.item === item) return true;
  const unitInfo = item !== null ? UNIT_INFO[item] : null;
  const isWealth = item === WEALTH_ITEM;
  const info = item !== null && !unitInfo && !isWealth ? BUILDING_INFO[item] : null;
  if (item !== null) {
    const kingdom = playerKingdom(world);
    if (!kingdom) return false;
    if (unitInfo) {
      const block = unitBlocked(settlement, item);
      if (block.blocked) return false;
    } else if (info) {
      const block = itemBlocked(world, settlement, kingdom, item, info);
      if (block.blocked && block.blocked !== 'site') return false;
    }
  }
  const saved = existing?.saved && typeof existing.saved === 'object' ? { ...existing.saved } : {};
  const chosenRecommendation = isWealth
    ? productionOptions(world, settlement.id).find((option) => option.recommended)?.item || null
    : null;
  if (existing && existing.item) {
    const currentItem = existing.item;
    const currentUnitInfo = UNIT_INFO[currentItem];
    if (currentItem === WEALTH_ITEM) {
      // Permanent work has nothing to remove or refund.
    } else if (currentUnitInfo) {
      if (existing.started) refundCost(settlement, currentUnitInfo.cost || {});
    } else {
      const pending = pendingPlayerBuilding(world, settlement);
      if (pending && !pending.complete) {
        if (pending.type === currentItem) {
          saveProductionProgress(saved, currentItem, pending.progress || 0);
          refundCost(settlement, BUILDING_INFO[currentItem]?.cost || {});
        }
        settlement.pendingBuild = null;
        removeBuilding(world, pending);
        world.revision.structures += 1;
      } else if (pending && pending.complete) {
        settlement.pendingBuild = null;
      }
    }
  } else if (settlement.pendingBuild) {
    // Captured or stale enemy construction: clear it without refunding anything.
    const pending = pendingPlayerBuilding(world, settlement);
    settlement.pendingBuild = null;
    if (pending && !pending.complete) {
      removeBuilding(world, pending);
      world.revision.structures += 1;
    }
  }
  if (item === null) {
    if (Object.keys(saved).length) campaign.production[key] = { item: null, stalled: 0, saved };
    else delete campaign.production[key];
    return true;
  }
  const entry = { item, stalled: 0 };
  if (isWealth && chosenRecommendation && chosenRecommendation !== WEALTH_ITEM) {
    entry.wealthInstead = chosenRecommendation;
  }
  if (unitInfo) entry.started = false;
  if (Object.keys(saved).length) entry.saved = saved;
  campaign.production[key] = entry;
  if (isWealth) return true;
  if (unitInfo) {
    ensureUnitProductionStarted(world, settlement, entry);
  } else {
    pullPlayerResources(world, settlement, info.cost);
    if (canAfford(settlement, info.cost)) {
      const result = startPlayerConstruction(world, settlement, item, {
        progress: saved[item] || 0,
      });
      if (!result.ok && result.reason === 'site') entry.stalled = 1;
    }
  }
  return true;
}

export function productionStatus(world, settlementId) {
  if (!isLead(world)) return null;
  const settlement = playerSettlement(world, settlementId);
  if (!settlement) return null;
  const entry = world.campaign.production[settlement.id];
  if (!entry || !entry.item) return null;
  if (entry.item === WEALTH_ITEM) {
    return { item: WEALTH_ITEM, progress: 0, work: 1, turns: null, missing: {}, buyCost: 0 };
  }
  const unitInfo = UNIT_INFO[entry.item];
  if (unitInfo) {
    const work = unitWork(world, settlement.kingdomId, entry.item);
    const progress = Math.min(work, Math.max(0, Number(entry.saved?.[entry.item]) || 0));
    const missing = entry.started ? {} : shortage(world, settlement, unitInfo.cost);
    const rate = Math.max(1, cityProduction(world, settlement));
    const remaining = Math.max(0, work - progress);
    let turns = null;
    if (entry.started) {
      turns = Math.ceil(remaining / rate);
    } else if (Object.keys(missing).length) {
      const wait = gatherTurns(estimateRates(world, settlement), missing);
      turns = wait == null ? null : wait + Math.ceil(remaining / rate);
    } else {
      turns = Math.ceil(remaining / rate);
    }
    const buyCost = buyPrice(entry.item, remaining, missing);
    return { item: entry.item, progress, work, turns, missing, buyCost };
  }
  const info = BUILDING_INFO[entry.item];
  if (!info) return null;
  const pending = pendingPlayerBuilding(world, settlement);
  const underConstruction = Boolean(pending && !pending.complete && pending.type === entry.item);
  const work = underConstruction ? (pending.work || playerBuildingWork(world, settlement, entry.item)) : playerBuildingWork(world, settlement, entry.item);
  const progress = underConstruction
    ? (pending.progress || 0)
    : Math.min(work, Math.max(0, Number(entry.saved?.[entry.item]) || 0));
  const missing = underConstruction ? {} : shortage(world, settlement, info.cost);
  const rate = Math.max(1, cityProduction(world, settlement));
  const remaining = Math.max(0, work - progress);
  let turns = null;
  if (underConstruction) {
    turns = Math.ceil(remaining / rate);
  } else if (Object.keys(missing).length) {
    const wait = gatherTurns(estimateRates(world, settlement), missing);
    turns = wait == null ? null : wait + Math.ceil(remaining / rate);
  } else {
    turns = Math.ceil(remaining / rate);
  }
  const buyCost = buyPrice(entry.item, remaining, missing);
  return { item: entry.item, progress, work, turns, missing, buyCost };
}

export function buyProduction(world, settlementId) {
  if (!isLead(world)) return { ok: false, reason: 'campaign' };
  const settlement = playerSettlement(world, settlementId);
  if (!settlement) return { ok: false, reason: 'settlement' };
  const kingdom = playerKingdom(world);
  if (!kingdom) return { ok: false, reason: 'kingdom' };
  const campaign = world.campaign;
  const entry = campaign.production[settlement.id];
  if (!entry || (!entry.item && !entry.reask)) return { ok: false, reason: 'noProduction' };
  if (!entry.item && entry.reask) {
    entry.item = entry.reask;
    delete entry.reask;
  }
  if (entry.item === WEALTH_ITEM) return { ok: false, reason: 'wealth' };
  const unitInfo = UNIT_INFO[entry.item];
  if (unitInfo) {
    const status = productionStatus(world, settlement.id);
    if (!status) return { ok: false, reason: 'noProduction' };
    if (entry.item === 'settlers' && (settlement.population || 0) < (unitInfo.minPopulation || 0)) {
      return { ok: false, reason: 'population' };
    }
    if (!unitSpawnTile(world, settlement)) return { ok: false, reason: 'site' };
    const price = status.buyCost;
    if ((kingdom.treasury || 0) + 1e-9 < price) return { ok: false, reason: 'gold' };
    if (!entry.started) {
      // Use materials on hand first; the missing part is already priced in gold.
      pullPlayerResources(world, settlement, unitInfo.cost);
      for (const [key, value] of Object.entries(unitInfo.cost || {})) {
        const spend = Math.min(settlement.resources[key] || 0, value);
        settlement.resources[key] = Math.max(0, (settlement.resources[key] || 0) - spend);
      }
      entry.started = true;
    }
    if (!entry.saved || typeof entry.saved !== 'object') entry.saved = {};
    entry.saved[entry.item] = unitWork(world, settlement.kingdomId, entry.item);
    kingdom.treasury = Math.max(0, (kingdom.treasury || 0) - price);
    const result = completePlayerUnit(world, settlement, entry);
    if (!result.ok) return { ok: false, reason: result.reason || 'site' };
    return { ok: true, reason: null };
  }
  const info = BUILDING_INFO[entry.item];
  if (!info) return { ok: false, reason: 'item' };
  const status = productionStatus(world, settlement.id);
  if (!status) return { ok: false, reason: 'noProduction' };
  const price = status.buyCost;
  if ((kingdom.treasury || 0) + 1e-9 < price) return { ok: false, reason: 'gold' };
  const pending = pendingPlayerBuilding(world, settlement);
  let building = pending && !pending.complete && pending.type === entry.item ? pending : null;
  if (!building) {
    const site = playerBuildingSite(world, settlement, entry.item);
    if (!site) return { ok: false, reason: 'site' };
    // Use materials on hand first; the missing part is already priced in gold.
    pullPlayerResources(world, settlement, info.cost);
    for (const [key, value] of Object.entries(info.cost || {})) {
      const spend = Math.min(settlement.resources[key] || 0, value);
      settlement.resources[key] = Math.max(0, (settlement.resources[key] || 0) - spend);
    }
    building = createBuilding(world, {
      type: entry.item,
      x: site.x,
      y: site.y,
      settlementId: settlement.id,
      complete: false,
    });
    const work = playerBuildingWork(world, settlement, entry.item);
    building.work = work;
    building.progress = Math.min(work, Math.max(0, Number(entry.saved?.[entry.item]) || 0));
    settlement.pendingBuild = building.id;
    claimTile(world, settlement, site.x, site.y);
    world.revision.structures += 1;
  }
  kingdom.treasury = Math.max(0, (kingdom.treasury || 0) - price);
  completeConstruction(world, building);
  recordBuilt(world, settlement, building);
  clearPlayerProductionItem(world, settlement.id, entry.item);
  updatePopulation(world, settlement);
  assignJobs(world, settlement);
  return { ok: true, reason: null };
}

/* ------------------------------------------------------------ decisions */

export function pendingDecisions(world) {
  if (!isLead(world)) return [];
  const kingdom = playerKingdom(world);
  if (!kingdom) return [];
  const campaign = world.campaign;
  const decisions = [];
  for (const offer of campaign.offers) {
    decisions.push({ type: 'offer', offerId: offer.id });
  }
  if (campaign.research === null && researchOptions(world).length > 0) {
    decisions.push({ type: 'research' });
  }
  for (const settlement of activeSettlements(world)) {
    if (settlement.kingdomId !== kingdom.id) continue;
    if (!campaign.production[settlement.id]?.item) {
      decisions.push({ type: 'production', settlementId: settlement.id });
    }
  }
  for (const unit of world.units || []) {
    if (!unit || unit.kingdomId !== kingdom.id) continue;
    if (unit.stance !== 'ready') continue;
    if (!(unit.moves > 0)) continue;
    if (unit.goal !== null) continue;
    decisions.push({ type: 'unit', unitId: unit.id });
  }
  return decisions;
}

/* ------------------------------------------------------------- diplomacy */

function relationOf(kingdom, otherId) {
  return kingdom.relations?.[otherId] || { score: 0, state: 'peace', trade: false };
}

function hasMarket(world, kingdom) {
  return activeSettlements(world).some((settlement) => settlement.kingdomId === kingdom.id
    && countBuildings(world, settlement, 'market') + countBuildings(world, settlement, 'harbor') > 0);
}

// Same formula as militaryStrength, without mutating the kingdom.
export function militaryPower(world, kingdom) {
  let soldiers = 0;
  let weapons = 0;
  let fortification = 0;
  let adults = 0;
  for (const settlement of activeSettlements(world)) {
    if (settlement.kingdomId !== kingdom.id) continue;
    soldiers += settlement.soldiers || 0;
    weapons += settlement.resources?.weapons || 0;
    adults += settlement.adults || 0;
    fortification += countBuildings(world, settlement, 'watchtower') * 2
      + countBuildings(world, settlement, 'barracks') * 3
      + countBuildings(world, settlement, 'castle') * 12;
  }
  const tech = 1 + (kingdom.tech?.military || 0) * 0.18;
  return Math.max(0, Math.round((soldiers * 1.4 + adults * 0.12 + weapons * 0.4 + fortification) * tech * 10) / 10);
}

function findKingdom(world, kingdomId) {
  const id = Number(kingdomId);
  return (world.kingdoms || []).find((kingdom) => kingdom && kingdom.id === id) || null;
}

export function diplomacyOptions(world, otherId) {
  if (!isLead(world)) return [];
  const player = playerKingdom(world);
  const other = findKingdom(world, otherId);
  if (!player || !other || other.id === player.id || !other.active) return [];
  if (!hasMet(world, other.id)) return [];
  const relation = relationOf(player, other.id);
  const state = relation.state || 'peace';
  const score = relation.score || 0;
  const atWar = state === 'war';
  const myPower = militaryPower(world, player);
  const theirPower = militaryPower(world, other);
  const warTicks = world.tick - (relation.warStart ?? relation.since ?? world.tick);
  const options = [];
  const push = (id, reason) => options.push({ id, enabled: reason === null, reason });
  push('war', atWar ? 'already' : null);
  if (!atWar) push('peace', 'already');
  else if (warTicks < 4 * TURN_TICKS) push('peace', 'tooSoon');
  else if (myPower + 1e-9 < theirPower * 0.7) push('peace', 'tooWeak');
  else push('peace', null);
  if (atWar) push('trade', 'atWar');
  else if (relation.trade) push('trade', 'already');
  else if (score < 0) push('trade', 'score');
  else if (!hasMarket(world, player) || !hasMarket(world, other)) push('trade', 'market');
  else push('trade', null);
  if (atWar) push('alliance', 'atWar');
  else if (state === 'alliance') push('alliance', 'already');
  else if (score < 40) push('alliance', 'score');
  else push('alliance', null);
  if ((player.treasury || 0) < 20) push('gift', 'gold');
  else push('gift', null);
  return options;
}

function recordDiplomacyEvent(world, player, key, params, severity = 2, category = 'diplomacy') {
  const capital = player ? ifMapGet(world.maps?.settlements, player.capitalId) : null;
  recordEvent(world, {
    key,
    category,
    params,
    severity,
    kingdomId: player?.id || 0,
    settlementId: player?.capitalId || 0,
    x: capital?.x,
    y: capital?.y,
  });
}

function applyWar(world, player, other) {
  const relation = relationOf(player, other.id);
  if (relation.state === 'alliance') {
    for (const kingdom of world.kingdoms || []) {
      if (!kingdom || !kingdom.active || kingdom.id === player.id || kingdom.id === other.id) continue;
      if (player.relations?.[kingdom.id]) {
        player.relations[kingdom.id].score = clamp((player.relations[kingdom.id].score || 0) - 15, -100, 100);
        if (kingdom.relations?.[player.id]) {
          kingdom.relations[player.id].score = player.relations[kingdom.id].score;
        }
      }
    }
  }
  declareWar(world, player, other, 'player');
  return { ok: true, reason: null };
}

function applyTrade(world, player, other) {
  const relation = relationOf(player, other.id);
  if (relation.state === 'war') return { ok: false, reason: 'atWar' };
  ensureRelation(world, player, other);
  player.relations[other.id].trade = true;
  other.relations[player.id].trade = true;
  if (!relation.trade) {
    recordDiplomacyEvent(world, player, 'tradeAgreement', { a: player.name, b: other.name }, 2, 'trade');
  }
  return { ok: true, reason: null };
}

function applyAlliance(world, player, other) {
  const relation = relationOf(player, other.id);
  if (relation.state === 'war') return { ok: false, reason: 'atWar' };
  formAlliance(world, player, other);
  return { ok: true, reason: null };
}

function applyPeace(world, player, other) {
  const relation = relationOf(player, other.id);
  if (relation.state !== 'war') return { ok: false, reason: 'already' };
  makePeace(world, player, other);
  return { ok: true, reason: null };
}

export function performDiplomacy(world, otherId, id) {
  if (!isLead(world)) return { ok: false, reason: 'campaign' };
  if (!DIPLOMACY_IDS.includes(id)) return { ok: false, reason: 'unknown' };
  const player = playerKingdom(world);
  const other = findKingdom(world, otherId);
  if (!player || !other || other.id === player.id || !other.active) return { ok: false, reason: 'kingdom' };
  const option = diplomacyOptions(world, other.id).find((candidate) => candidate.id === id);
  if (!option) return { ok: false, reason: 'unknown' };
  if (!option.enabled) return { ok: false, reason: option.reason };
  if (id === 'war') return applyWar(world, player, other);
  if (id === 'peace') return applyPeace(world, player, other);
  if (id === 'trade') return applyTrade(world, player, other);
  if (id === 'alliance') return applyAlliance(world, player, other);
  if (id === 'gift') {
    player.treasury = Math.max(0, (player.treasury || 0) - 20);
    ensureRelation(world, player, other);
    const next = clamp((player.relations[other.id].score || 0) + 12 * (1 + bonus(world, player.id, 'gift')), -100, 100);
    player.relations[other.id].score = next;
    other.relations[player.id].score = next;
    recordDiplomacyEvent(world, player, 'giftSent', { a: player.name, b: other.name, amount: 20 }, 1, 'diplomacy');
    return { ok: true, reason: null };
  }
  return { ok: false, reason: 'unknown' };
}

export function resolveOffer(world, offerId, accept) {
  if (!isLead(world)) return { ok: false, reason: 'campaign' };
  const campaign = world.campaign;
  const index = campaign.offers.findIndex((offer) => offer.id === offerId);
  if (index < 0) return { ok: false, reason: 'missing' };
  const offer = campaign.offers[index];
  const player = playerKingdom(world);
  const other = findKingdom(world, offer.kingdomId);
  if (!player || !other || !other.active) {
    campaign.offers.splice(index, 1);
    return { ok: false, reason: 'kingdom' };
  }
  if (accept) {
    let result;
    if (offer.kind === 'trade') result = applyTrade(world, player, other);
    else if (offer.kind === 'alliance') result = applyAlliance(world, player, other);
    else result = applyPeace(world, player, other);
    if (!result.ok) return result;
  } else {
    ensureRelation(world, player, other);
    for (const [from, to] of [[player, other], [other, player]]) {
      const relation = from.relations[to.id];
      relation.offerCooldown = {
        ...(relation.offerCooldown || {}),
        [offer.kind]: campaign.turn,
      };
    }
  }
  const removeIndex = campaign.offers.findIndex((candidate) => candidate.id === offerId);
  if (removeIndex >= 0) campaign.offers.splice(removeIndex, 1);
  return { ok: true, reason: null };
}

/* ---------------------------------------------------------------- victory */

export function victoryStatus(world) {
  const player = playerKingdom(world);
  const campaign = world?.campaign;
  const turn = campaign?.turn ?? 1;
  let held = 0;
  let total = 0;
  if (campaign && Array.isArray(campaign.rivalCapitals)) {
    total = campaign.rivalCapitals.length;
    for (const entry of campaign.rivalCapitals) {
      const settlement = ifMapGet(world.maps?.settlements, entry.settlementId)
        || (world.settlements || []).find((candidate) => candidate.id === entry.settlementId);
      if (settlement && settlement.alive && player && settlement.kingdomId === player.id) held += 1;
    }
  }
  const ranking = (world.kingdoms || [])
    .filter((kingdom) => kingdom && (kingdom.active || (player && kingdom.id === player.id)))
    .map((kingdom) => {
      let population = 0;
      for (const human of world.humans || []) {
        if (human.alive && human.kingdomId === kingdom.id) population += 1;
      }
      let cities = 0;
      for (const settlement of world.settlements || []) {
        if (settlement.alive && settlement.kingdomId === kingdom.id) cities += 1;
      }
      let territory = 0;
      for (let i = 0; i < (world.owner?.length || 0); i += 1) {
        if (world.owner[i] === kingdom.id) territory += 1;
      }
      const tech = totalTech(kingdom);
      const wonders = wondersOf(world, kingdom.id).length;
      const score = population + cities * 8 + tech * 3 + territory / 10 + wonders * WONDER_SCORE;
      return { kingdomId: kingdom.id, score, population, cities, tech, territory, wonders };
    })
    .sort((a, b) => b.score - a.score || b.population - a.population || a.kingdomId - b.kingdomId);
  return {
    turn,
    lastTurn: LAST_TURN,
    scienceTarget: SCIENCE_TARGET,
    domination: { held, total },
    ranking,
  };
}

function evaluateOutcome(world, player) {
  const campaign = world.campaign;
  if (campaign.outcome) return;
  const set = (result, kind) => {
    campaign.outcome = { result, kind, turn: campaign.turn };
  };
  const mySettlements = activeSettlements(world).filter((settlement) => settlement.kingdomId === player.id);
  if (mySettlements.length === 0) {
    set('defeat', 'conquered');
    return;
  }
  const rivals = (world.kingdoms || []).filter((kingdom) => kingdom && kingdom.active && kingdom.id !== player.id);
  if (campaign.rivalCapitals.length > 0) {
    const domination = campaign.rivalCapitals.every((entry) => {
      const settlement = ifMapGet(world.maps?.settlements, entry.settlementId)
        || (world.settlements || []).find((candidate) => candidate.id === entry.settlementId);
      const held = Boolean(settlement && settlement.alive && settlement.kingdomId === player.id);
      if (held) return true;
      const kingdom = findKingdom(world, entry.kingdomId);
      const alive = Boolean(kingdom && kingdom.active && activeSettlements(world).some((candidate) => candidate.kingdomId === kingdom.id));
      return !alive;
    });
    if (domination) {
      set('victory', 'domination');
      return;
    }
  }
  if (totalTech(player) >= SCIENCE_TARGET) {
    set('victory', 'science');
    return;
  }
  if (rivals.some((kingdom) => totalTech(kingdom) >= SCIENCE_TARGET)) {
    set('defeat', 'science');
    return;
  }
  if (campaign.turn > LAST_TURN) {
    const ranking = victoryStatus(world).ranking;
    if (ranking[0] && ranking[0].kingdomId === player.id) set('victory', 'score');
    else set('defeat', 'score');
  }
}

/* --------------------------------------------------------------- tempers */

function applyRivalTempers(world, player) {
  const campaign = world.campaign;
  if (!campaign) return;
  const temperMap = campaign.tempers || {};
  const playerPower = militaryPower(world, player);
  for (const rival of world.kingdoms || []) {
    if (!rival || !rival.active || rival.id === player.id) continue;
    ensureRelation(world, rival, player);
    const theirs = rival.relations?.[player.id];
    const mine = player.relations?.[rival.id];
    if (!theirs || !mine) continue;
    if (theirs.state === 'war') continue;
    if (theirs.state === 'alliance') {
      if (theirs.warningTurn != null) delete theirs.warningTurn;
      if (mine.warningTurn != null) delete mine.warningTurn;
      if (theirs.warningTick != null) delete theirs.warningTick;
      if (mine.warningTick != null) delete mine.warningTick;
      continue;
    }
    if (theirs.warningTurn != null && ((theirs.score || 0) >= -45 || (mine.score || 0) >= -45)) {
      delete theirs.warningTurn;
      delete mine.warningTurn;
      delete theirs.warningTick;
      delete mine.warningTick;
    }
    if (temperMap[rival.id] === 'bold' && campaign.turn >= 20) {
      const step = theirs.trade ? BOLD_DRIFT_PER_TURN * 0.4 : BOLD_DRIFT_PER_TURN;
      const next = clamp((mine.score || 0) - step, -100, 100);
      mine.score = next;
      theirs.score = next;
      const rivalPower = militaryPower(world, rival);
      if (next < -52 && rivalPower >= playerPower * 0.8) {
        declareWar(world, rival, player, 'temper');
      }
    }
  }
}

/* ------------------------------------------------------------- turn close */

function shareFoodAmongCities(world, playerId) {
  const cities = (world.settlements || []).filter((settlement) => settlement && settlement.alive && settlement.kingdomId === playerId);
  if (cities.length < 2) return;
  for (const city of cities) {
    const population = city.population || 0;
    if ((city.resources.food || 0) >= population * 3) continue;
    // A hungry city draws enough from the surplus of another city to last a few turns.
    const target = Math.max(population * 4, 30);
    const need = target - (city.resources.food || 0);
    if (need <= 1e-6) continue;
    const donors = cities
      .filter((other) => other.id !== city.id && (other.resources.food || 0) > (other.population || 0) * 3 + 1e-6)
      .sort((a, b) => ((b.resources.food || 0) - (b.population || 0)) - ((a.resources.food || 0) - (a.population || 0)) || a.id - b.id);
    let remaining = need;
    for (const donor of donors) {
      if (remaining <= 1e-6) break;
      const surplus = Math.max(0, (donor.resources.food || 0) - (donor.population || 0) * 3);
      const amount = Math.min(remaining, surplus);
      if (amount <= 1e-6) continue;
      transferResource(donor, city, 'food', amount);
      remaining -= amount;
    }
  }
}

function eventRelevant(world, event, player, mySettlementIds, mySettlementNames, metSet, nameToKingdom) {
  if (!event) return false;
  if (event.key === 'newcomer') return false;
  if (event.severity === 0) return false;
  const params = event.params || {};
  if (event.key === 'warning') {
    const warnedId = nameToKingdom.get(params.kingdom);
    return Boolean(warnedId && (warnedId === player.id || metSet.has(warnedId)));
  }
  let relevant = false;
  if (event.kingdomId === player.id) relevant = true;
  if (!relevant && event.settlementId && mySettlementIds.has(event.settlementId)) relevant = true;
  const playerName = player.name;
  if (!relevant && [params.a, params.b, params.winner, params.loser, params.enemy, params.ally, params.kingdom]
    .some((value) => value === playerName)) relevant = true;
  if (!relevant && [params.settlement, params.to, params.from, params.parent]
    .some((value) => typeof value === 'string' && mySettlementNames.has(value))) relevant = true;
  if (!relevant && ['war', 'peace', 'collapse', 'wonder', 'wonderFar'].includes(event.key)) relevant = true;
  if (!relevant) return false;
  const involved = new Set();
  if (event.kingdomId && event.kingdomId !== player.id) involved.add(event.kingdomId);
  for (const key of ['a', 'b', 'winner', 'loser', 'enemy', 'ally', 'kingdom']) {
    const id = nameToKingdom.get(params[key]);
    if (id && id !== player.id) involved.add(id);
  }
  for (const id of involved) {
    if (!metSet.has(id)) return false;
  }
  return true;
}

/**
 * How a city grows: food beyond a three-turn reserve and a free home bring in
 * one adult per turn. Births alone take 64 turns to become a worker, so without
 * this a city would sit on its food for most of a campaign.
 */
export function growthStatus(world, settlement) {
  if (!hasNationRules(world) || !settlement?.alive) return null;
  const population = settlement.population || 0;
  const food = settlement.resources?.food || 0;
  const medicine = world.maps?.kingdoms?.get(settlement.kingdomId)?.tech?.medicine || 0;
  const cost = (10 + population ** 1.8) * (1 - 0.05 * medicine);
  const goal = population * 3 + cost;
  const blocked = housingCapacity(world, settlement) <= population ? 'homes'
    : (settlement.stability || 0) < 40 || (settlement.siege || 0) > 0 ? 'unrest' : null;
  return { blocked, food, goal, cost, ready: !blocked && food >= goal };
}

function growCities(world) {
  for (const settlement of activeSettlements(world)) {
    if (!settlement.kingdomId || world.humans.length >= GROWTH_PEOPLE_LIMIT) continue;
    const growth = growthStatus(world, settlement);
    if (!growth?.ready) continue;
    settlement.resources.food -= growth.cost;
    const person = createHuman(world, {
      x: settlement.x, y: settlement.y, homeId: settlement.id, kingdomId: settlement.kingdomId,
    });
    person.objective = 'work';
    updatePopulation(world, settlement);
    assignJobs(world, settlement);
  }
}

export function completeTurn(world) {
  if (!isLead(world)) return null;
  const player = playerKingdom(world);
  if (!player) return null;
  const campaign = world.campaign;
  const playerId = player.id;

  // Drop production selections for cities that no longer belong to the player.
  for (const key of Object.keys(campaign.production)) {
    const settlement = playerSettlement(world, Number(key));
    if (!settlement) delete campaign.production[key];
  }

  // Previously stalled choices are cleared with a reported noSite event.
  const stalled = [];
  for (const [key, entry] of Object.entries(campaign.production)) {
    if (entry.item && entry.stalled > 0) stalled.push({ key, entry, settlement: playerSettlement(world, Number(key)) });
  }
  for (const { key, entry, settlement } of stalled) {
    const buildingItem = entry.item;
    if (entry.saved && typeof entry.saved === 'object' && Object.keys(entry.saved).length) {
      entry.item = null;
      entry.stalled = 0;
      if (entry.started !== undefined) delete entry.started;
    } else {
      delete campaign.production[key];
    }
    if (settlement) {
      recordEvent(world, {
        key: 'noSite',
        category: 'settlement',
        params: { settlement: settlement.name, building: buildingItem },
        severity: 2,
        settlementId: settlement.id,
        kingdomId: settlement.kingdomId,
        x: settlement.x,
        y: settlement.y,
      });
    }
  }

  // Try to start selected works whose materials became available.
  for (const [key, entry] of Object.entries(campaign.production)) {
    if (!entry.item || entry.stalled > 0) continue;
    const settlement = playerSettlement(world, Number(key));
    if (!settlement) continue;
    if (UNIT_INFO[entry.item]) {
      if (!entry.started) ensureUnitProductionStarted(world, settlement, entry);
      continue;
    }
    const info = BUILDING_INFO[entry.item];
    if (!info) continue;
    const pending = settlement.pendingBuild
      ? (ifMapGet(world.maps?.buildings, settlement.pendingBuild)
        || (world.buildings || []).find((building) => building.id === settlement.pendingBuild))
      : null;
    if (pending && !pending.complete) continue;
    pullPlayerResources(world, settlement, info.cost);
    if (!canAfford(settlement, info.cost)) continue;
    const savedProgress = Math.max(0, Number(entry.saved?.[entry.item]) || 0);
    const result = startPlayerConstruction(world, settlement, entry.item, { progress: savedProgress });
    if (!result.ok && result.reason === 'site') entry.stalled = 1;
  }

  shareFoodAmongCities(world, playerId);
  growCities(world);
  for (const settlement of activeSettlements(world)) {
    if (settlement.kingdomId !== playerId) continue;
    if (campaign.production[settlement.id]?.item !== WEALTH_ITEM) continue;
    const income = Math.round(cityProduction(world, settlement) * 0.25);
    if (income > 0) player.treasury = Math.min(99999, (player.treasury || 0) + income);
  }

  // A chosen job that can no longer gather what it needs is asked again once,
  // keeping its saved progress and an explicit stalled notice for the sheet.
  for (const [key, entry] of Object.entries(campaign.production)) {
    if (!entry.item || entry.item === 'wealth') continue;
    const settlement = playerSettlement(world, Number(key));
    if (!settlement) continue;
    const status = productionStatus(world, settlement.id);
    if (!status || status.turns != null) continue;
    const item = entry.item;
    const next = { item: null, stalled: 0, reask: item };
    if (entry.saved && typeof entry.saved === 'object' && Object.keys(entry.saved).length) next.saved = { ...entry.saved };
    campaign.production[key] = next;
  }

  // Remove offers from kingdoms that vanished or whose premise is gone.
  campaign.offers = campaign.offers.filter((offer) => {
    const other = findKingdom(world, offer.kingdomId);
    if (!other || !other.active || other.id === playerId) return false;
    if (!OFFER_KINDS.includes(offer.kind)) return false;
    const relation = relationOf(player, other.id);
    if ((offer.kind === 'trade' || offer.kind === 'alliance') && relation.state === 'war') return false;
    if (offer.kind === 'peace' && relation.state !== 'war') return false;
    return true;
  });

  advanceRivalWonders(world, player);
  updateInspirations(world, player);
  unitsTurn(world);

  campaign.turn += 1;
  campaign.turnStartTick = world.tick;
  applyRivalTempers(world, player);
  // Wealth is permanent work, but it yields whenever the city's recommendation
  // changes to something else. A saved choice stays only for the same advice.
  for (const settlement of activeSettlements(world)) {
    if (settlement.kingdomId !== playerId) continue;
    const entry = campaign.production[settlement.id];
    if (entry?.item !== WEALTH_ITEM) continue;
    const best = productionOptions(world, settlement.id).find((option) => option.recommended);
    if (!best || best.item === WEALTH_ITEM) continue;
    if (entry.wealthInstead && entry.wealthInstead === best.item) continue;
    delete campaign.production[settlement.id];
  }
  evaluateOutcome(world, player);
  if (world.explored) refreshVision(world);

  const oldEventId = campaign.lastEventId || 0;
  const mySettlementIds = new Set(activeSettlements(world)
    .filter((settlement) => settlement.kingdomId === playerId)
    .map((settlement) => settlement.id));
  const mySettlementNames = new Set(activeSettlements(world)
    .filter((settlement) => settlement.kingdomId === playerId)
    .map((settlement) => settlement.name));
  const metSet = new Set(Array.isArray(campaign.met) ? campaign.met : []);
  const nameToKingdom = new Map();
  for (const kingdom of world.kingdoms || []) {
    if (kingdom?.name) nameToKingdom.set(kingdom.name, kingdom.id);
  }
  const items = (world.events || [])
    .filter((event) => event.id > oldEventId
      && eventRelevant(world, event, player, mySettlementIds, mySettlementNames, metSet, nameToKingdom))
    .sort((a, b) => (b.severity || 0) - (a.severity || 0) || a.id - b.id)
    .slice(0, 6);
  campaign.lastEventId = Math.max(oldEventId, (world.nextEventId || 1) - 1);
  return { turn: campaign.turn, items, outcome: campaign.outcome };
}

export { OFFER_KINDS };
