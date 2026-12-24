/** Kingdoms, rulers, succession, colonization, rebellion and collapse. */

import { yearOf, DAYS_PER_YEAR } from './terrain.js';
import {
  createKingdom, activeSettlements, ageOf, kingdomPopulation, distance,
} from './entities.js';
import { recordEvent } from './history.js';
import { bannerFor, kingdomName } from './names.js';
import { findSettlementSite, foundSettlement, setSettlementKingdom } from './settlements.js';
import { goldFactor, militaryStrength, totalTech } from './technology.js';
import { isLead, isPlayer } from './campaign-state.js';
import { NATIONS, spareNation } from './campaign-rules.js';

export const KINGDOM_COLORS = Object.freeze([
  '#d95f4b', '#4f8fca', '#a06ac9', '#d6a33e', '#4aa879', '#d2679b',
  '#5b9aa8', '#b47a4b', '#8c9f43', '#bb5a72', '#607fc4', '#c8873c',
]);

const activeWarsFor = (world, kingdom) => Object.values(kingdom.relations || {}).filter((relation) => relation.state === 'war').length;

function pickColor(world) {
  const used = new Set(world.kingdoms.filter((kingdom) => kingdom.active).map((kingdom) => kingdom.color));
  const available = KINGDOM_COLORS.filter((color) => !used.has(color));
  return world.rng.pick(available.length ? available : KINGDOM_COLORS);
}

export function formKingdom(world, settlement, options = {}) {
  if (!settlement?.alive) return null;
  if (settlement.kingdomId) return world.maps.kingdoms.get(settlement.kingdomId) || null;
  const leader = options.leader || world.maps.humans.get(settlement.leaderId);
  if (!leader || !leader.alive) return null;
  const nation = spareNation(world);
  const look = nation
    ? { ...NATIONS[nation], name: NATIONS[nation].name[world.campaign.locale === 'ko' ? 'ko' : 'en'] }
    : options;
  const kingdom = createKingdom(world, {
    name: look.name || kingdomName(world.rng),
    color: look.color || pickColor(world),
    banner: look.banner ? { ...look.banner } : bannerFor(world.rng),
    leaderId: leader.id,
    capitalId: settlement.id,
    settlementIds: [settlement.id],
    treasury: 12,
  });
  if (nation) world.campaign.nations[kingdom.id] = nation;
  kingdom.leaderSince = world.tick;
  kingdom.tech = options.tech || kingdom.tech;
  kingdom.era = options.era || 0;
  setSettlementKingdom(world, settlement, kingdom);
  settlement.capital = true;
  leader.occupation = 'leader';
  leader.kingdomId = kingdom.id;
  world.stats.kingdomsFormed += 1;
  recordEvent(world, {
    key: 'kingdomFounded',
    category: 'kingdom',
    params: { kingdom: kingdom.name, settlement: settlement.name, leader: leader.name },
    severity: 3,
    kingdomId: kingdom.id,
    settlementId: settlement.id,
    x: settlement.x,
    y: settlement.y,
  });
  return kingdom;
}

function validSettlements(world, kingdom) {
  return activeSettlements(world).filter((settlement) => settlement.kingdomId === kingdom.id);
}

function crownSuccessor(world, kingdom, settlements) {
  const capital = world.maps.settlements.get(kingdom.capitalId)?.alive
    ? world.maps.settlements.get(kingdom.capitalId)
    : settlements.slice().sort((a, b) => b.population - a.population)[0];
  if (!capital) return null;
  let best = null;
  let bestScore = -Infinity;
  for (const human of world.humans) {
    if (!human.alive || human.homeId !== capital.id) continue;
    const age = ageOf(world, human);
    if (age < 16) continue;
    const score = human.traits.sociability * 0.5 + human.traits.industry * 0.3 + human.health * 0.3 - Math.abs(age - 38) * 0.9;
    if (score > bestScore) {
      best = human;
      bestScore = score;
    }
  }
  if (!best) return null;
  best.occupation = 'leader';
  best.kingdomId = kingdom.id;
  kingdom.leaderId = best.id;
  kingdom.leaderSince = world.tick;
  recordEvent(world, {
    key: 'succession',
    category: 'succession',
    params: { kingdom: kingdom.name, leader: best.name },
    severity: 2,
    kingdomId: kingdom.id,
    settlementId: capital.id,
    x: capital.x,
    y: capital.y,
  });
  return best;
}

export function updateCapital(world, kingdom, settlements) {
  let capital = world.maps.settlements.get(kingdom.capitalId);
  if (!capital?.alive || capital.kingdomId !== kingdom.id) {
    capital = settlements.slice().sort((a, b) => b.population - a.population)[0];
    kingdom.capitalId = capital?.id || 0;
  }
  for (const settlement of world.settlements) {
    if (settlement.kingdomId === kingdom.id) settlement.capital = settlement.id === kingdom.capitalId;
  }
  if (capital) capital.capital = true;
  return capital;
}

export function collapseKingdom(world, kingdom, reason = 'collapse') {
  if (!kingdom.active) return;
  const settlements = validSettlements(world, kingdom);
  for (const settlement of settlements) {
    setSettlementKingdom(world, settlement, null);
    settlement.capital = false;
    settlement.stability = Math.max(10, settlement.stability - 20);
  }
  kingdom.active = false;
  kingdom.fallenTick = world.tick;
  kingdom.atWar = false;
  recordEvent(world, {
    key: 'collapse',
    category: 'kingdom',
    params: { kingdom: kingdom.name, reason },
    severity: 3,
    kingdomId: kingdom.id,
    settlementId: kingdom.capitalId,
    x: settlements[0]?.x,
    y: settlements[0]?.y,
  });
}

export function triggerRebellion(world, kingdom) {
  if (!kingdom?.active) return null;
  const settlements = validSettlements(world, kingdom).filter((settlement) => settlement.id !== kingdom.capitalId);
  if (!settlements.length) return null;
  const candidates = settlements.sort((a, b) => a.stability - b.stability);
  const settlement = candidates[0];
  setSettlementKingdom(world, settlement, null);
  settlement.capital = false;
  settlement.stability = Math.max(20, settlement.stability);
  const newKingdom = formKingdom(world, settlement, { name: kingdomName(world.rng) });
  if (newKingdom) {
    newKingdom.relations[kingdom.id] = { score: -65, state: 'war', since: world.tick };
    kingdom.relations[newKingdom.id] = { score: -65, state: 'war', since: world.tick };
    newKingdom.atWar = true;
    kingdom.atWar = true;
    world.stats.wars += 1;
    recordEvent(world, {
      key: 'rebellion',
      category: 'rebellion',
      params: { settlement: settlement.name, kingdom: kingdom.name, newKingdom: newKingdom.name },
      severity: 3,
      settlementId: settlement.id,
      kingdomId: kingdom.id,
      x: settlement.x,
      y: settlement.y,
    });
    if (isLead(world) && isPlayer(world, kingdom.id)) {
      if (!Array.isArray(world.campaign.met)) world.campaign.met = [];
      if (!world.campaign.met.includes(newKingdom.id)) world.campaign.met.push(newKingdom.id);
      recordEvent(world, {
        key: 'underAttack',
        category: 'war',
        params: { settlement: settlement.name, kingdom: newKingdom.name },
        severity: 3,
        settlementId: settlement.id,
        kingdomId: kingdom.id,
        x: settlement.x,
        y: settlement.y,
      });
    }
  }
  return newKingdom;
}

/** Kingdoms occasionally send real colonists to a nearby suitable site. */
function colonize(world, kingdom, settlements) {
  if (kingdom.tickColony && world.tick - kingdom.tickColony < 900) return null;
  if (world.humans.length >= 620) return null;
  const worldCap = world.size <= 128 ? 10 : world.size <= 192 ? 14 : 18;
  if (world.settlements.filter((settlement) => settlement.alive).length >= worldCap) return null;
  if (settlements.length >= 6) return null;
  const parents = settlements.filter((settlement) => settlement.population >= 28 && settlement.stability > 42);
  if (!parents.length) return null;
  if (!world.rng.chance(0.22)) return null;
  const parent = world.rng.pick(parents);
  const site = findSettlementSite(world, { x: parent.x, y: parent.y }, { minDistance: 10, maxDistance: 26 });
  if (!site) return null;
  const colonists = [];
  for (const human of world.humans) {
    if (!human.alive || human.homeId !== parent.id) continue;
    const age = ageOf(world, human);
    if (age < 17 || age > 48) continue;
    if (human.id === parent.leaderId || human.id === kingdom.leaderId) continue;
    if (human.occupation === 'soldier' && kingdom.atWar) continue;
    if (human.inventory.food < 1) continue;
    colonists.push(human);
    if (colonists.length >= 3) break;
  }
  if (colonists.length < 2) return null;
  // The parent pays for the expedition.
  if (parent.resources.food < 16 || parent.resources.wood < 12) return null;
  const bothSexes = colonists.some((human) => human.sex === 'f') && colonists.some((human) => human.sex === 'm');
  if (!bothSexes) return null;
  parent.resources.food -= 8;
  parent.resources.wood -= 5;
  const settlement = foundSettlement(world, {
    x: site.x,
    y: site.y,
    founders: colonists,
    kingdomId: kingdom.id,
    resources: { food: 12, wood: 8 },
    starter: ['farm'],
  });
  if (!settlement) return null;
  kingdom.tickColony = world.tick;
  recordEvent(world, {
    key: 'colony',
    category: 'kingdom',
    params: { kingdom: kingdom.name, settlement: settlement.name, parent: parent.name },
    severity: 2,
    kingdomId: kingdom.id,
    settlementId: settlement.id,
    x: settlement.x,
    y: settlement.y,
  });
  return settlement;
}

export function kingdomTick(world) {
  const active = world.kingdoms.filter((kingdom) => kingdom.active);
  for (const kingdom of active) {
    const settlements = validSettlements(world, kingdom);
    if (!settlements.length) {
      collapseKingdom(world, kingdom, 'no-settlements');
      continue;
    }
    kingdom.settlementIds = settlements.map((settlement) => settlement.id);
    for (const settlement of settlements) settlement.kingdomId = kingdom.id;
    const leader = world.maps.humans.get(kingdom.leaderId);
    if (!leader?.alive || leader.homeId === 0) {
      const successor = crownSuccessor(world, kingdom, settlements);
      if (!successor) {
        // A realm with no living adult cannot continue.
        const adults = settlements.reduce((sum, settlement) => sum + (settlement.adults || 0), 0);
        if (adults === 0) collapseKingdom(world, kingdom, 'no-heir');
        continue;
      }
    }
    updateCapital(world, kingdom, settlements);
    // Taxes, upkeep and a treasury that reacts to war.
    let population = 0;
    let soldiers = 0;
    let markets = 0;
    for (const settlement of settlements) {
      population += settlement.population;
      soldiers += settlement.soldiers || 0;
      markets += settlement.buildingIds.reduce((sum, id) => {
        const building = world.maps.buildings.get(id);
        return sum + (building?.type === 'market' && building.complete ? 1 : 0);
      }, 0);
      // The capital's palace is the kingdom's own store of gold.
    }
    kingdom.treasury += (population * 0.0025 + markets * 0.012) * 30 * goldFactor(world, kingdom);
    kingdom.treasury -= soldiers * 0.012 * 30;
    if (kingdom.treasury < 0) {
      kingdom.treasury = 0;
      for (const settlement of settlements) settlement.stability = Math.max(8, settlement.stability - 0.4);
    }
    kingdom.treasury = Math.min(99999, kingdom.treasury);
    militaryStrength(world, kingdom);
    if (world.tick % 360 === 0) {
      kingdom.atWar = activeWarsFor(world, kingdom) > 0;
      if (!kingdom.atWar && world.tick > 0 && !isPlayer(world, kingdom.id)) colonize(world, kingdom, settlements);
      // Long-running unrest can break a province away.
      for (const settlement of settlements) {
        if (settlement.id === kingdom.capitalId) continue;
        if (settlement.stability < 28 && world.rng.chance(0.1)) {
          triggerRebellion(world, kingdom);
          break;
        }
      }
    }
    kingdom.territory = countTerritory(world, kingdom);
    kingdom.totalTech = totalTech(kingdom);
  }
}

export function countTerritory(world, kingdom) {
  let count = 0;
  for (let i = 0; i < world.owner.length; i += 1) if (world.owner[i] === kingdom.id) count += 1;
  return count;
}

/** Independent settlements become kingdoms as their population grows. */
export function kingdomFormationTick(world) {
  for (const settlement of world.settlements) {
    if (!settlement.alive || settlement.kingdomId) continue;
    if (world.tick - settlement.foundedTick < 90) continue;
    const age = world.tick - settlement.foundedTick;
    if (settlement.stage >= 2) {
      formKingdom(world, settlement);
    } else if (settlement.stage >= 1 && settlement.population >= 9 && age > DAYS_PER_YEAR * 0.75) {
      formKingdom(world, settlement);
    }
  }
}

export function kingdomAge(world, kingdom) {
  return Math.max(0, yearOf(world.tick) - yearOf(kingdom.foundedTick));
}

export function successions(world, kingdom) {
  return world.events.filter((event) => event.kingdomId === kingdom.id && event.category === 'succession').length;
}

export function nearestKingdom(world, x, y, maxDistance = 30) {
  let best = null;
  let bestDistance = maxDistance;
  for (const kingdom of world.kingdoms) {
    if (!kingdom.active) continue;
    const capital = world.maps.settlements.get(kingdom.capitalId);
    if (!capital) continue;
    const distanceTo = distance(x, y, capital.x, capital.y);
    if (distanceTo < bestDistance) {
      bestDistance = distanceTo;
      best = kingdom;
    }
  }
  return best;
}
