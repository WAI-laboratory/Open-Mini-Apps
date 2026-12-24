/** Kingdom technology, era progression and military strength. */

import { ERA_NAMES, eraFor, yearOf } from './terrain.js';
import { activeSettlements, ageOf } from './entities.js';
import { countBuildings } from './buildings.js';
import { recordEvent } from './history.js';
import { isLead, isPlayer } from './campaign-state.js';
import { INSPIRATION_DISCOUNT, bonus } from './campaign-rules.js';

export const TECH_KEYS = Object.freeze([
  'agriculture', 'construction', 'mining', 'transport', 'trade', 'medicine', 'military', 'governance',
]);

export const TECH_INFO = Object.freeze({
  agriculture: { label: 'Agriculture', era: 0 },
  construction: { label: 'Construction', era: 0 },
  mining: { label: 'Mining', era: 0 },
  transport: { label: 'Transportation', era: 1 },
  trade: { label: 'Trade', era: 1 },
  medicine: { label: 'Medicine', era: 2 },
  military: { label: 'Military', era: 1 },
  governance: { label: 'Governance', era: 2 },
});

export function totalTech(kingdom) {
  return TECH_KEYS.reduce((sum, key) => sum + (kingdom.tech[key] || 0), 0);
}

/** Knowledge the player needs for the next level of one technology. */
export function techCost(world, kingdom, key) {
  const inspired = isPlayer(world, kingdom.id) && world.campaign.inspirations?.[key]?.ready;
  return (11 + totalTech(kingdom) * 2.3) * (inspired ? 1 - INSPIRATION_DISCOUNT : 1);
}

/** Campaign treasury income multiplier: trade technology, nation and wonders. */
export function goldFactor(world, kingdom) {
  return isLead(world) ? 1 + (kingdom.tech?.trade || 0) * 0.08 + bonus(world, kingdom.id, 'gold') : 1;
}

/** Population counted for science; large cities give diminishing returns. */
export function sciencePopulation(population) {
  const people = Math.max(0, Number(population) || 0);
  return Math.min(people, 40) + 0.3 * Math.max(0, people - 40);
}

export function militaryStrength(world, kingdom) {
  let soldiers = 0;
  let weapons = 0;
  let fortification = 0;
  for (const settlement of activeSettlements(world)) {
    if (settlement.kingdomId !== kingdom.id) continue;
    soldiers += settlement.soldiers || 0;
    weapons += settlement.resources.weapons || 0;
    fortification += countBuildings(world, settlement, 'watchtower') * 2
      + countBuildings(world, settlement, 'barracks') * 3
      + countBuildings(world, settlement, 'castle') * 12;
  }
  let adults = 0;
  for (const settlement of activeSettlements(world)) {
    if (settlement.kingdomId === kingdom.id) adults += settlement.adults || 0;
  }
  const tech = 1 + (kingdom.tech.military || 0) * 0.18;
  const strength = (soldiers * 1.4 + adults * 0.12 + weapons * 0.4 + fortification) * tech;
  kingdom.military = Math.max(0, Math.round(strength * 10) / 10);
  return kingdom.military;
}

export function techNeedWeights(world, kingdom, settlementList) {
  const population = settlementList.reduce((sum, settlement) => sum + settlement.population, 0);
  let food = 0;
  let wood = 0;
  let stone = 0;
  let iron = 0;
  let markets = 0;
  let workshops = 0;
  for (const settlement of settlementList) {
    food += settlement.resources.food;
    wood += settlement.resources.wood;
    stone += settlement.resources.stone;
    iron += settlement.resources.iron;
    markets += countBuildings(world, settlement, 'market');
    workshops += countBuildings(world, settlement, 'workshop');
  }
  const atWar = Boolean(kingdom.atWar);
  const needs = {
    agriculture: food < population * 3 ? 3.4 : 1.4,
    construction: wood < 20 || workshops === 0 ? 2.6 : 1.2,
    mining: stone < 18 || iron < 5 ? 2.5 : 1.1,
    transport: markets ? 1.3 : 0.7,
    trade: markets === 0 ? 2.4 : 1.5,
    medicine: population > 40 ? 1.4 : 0.6,
    military: atWar ? 4 : 0.8,
    governance: population > 30 ? 1.6 : 0.9,
  };
  return needs;
}

/** Spends accumulated knowledge to unlock one technology level. */
export function discoverTechnology(world, kingdom) {
  const settlements = activeSettlements(world).filter((settlement) => settlement.kingdomId === kingdom.id);
  if (!settlements.length) return null;
  const weights = techNeedWeights(world, kingdom, settlements);
  const candidates = TECH_KEYS.filter((key) => (kingdom.tech[key] || 0) < 9);
  if (!candidates.length) return null;
  const key = world.rng.weighted(candidates, (candidate) => weights[candidate] || 1);
  kingdom.tech[key] = (kingdom.tech[key] || 0) + 1;
  const total = totalTech(kingdom);
  const era = eraFor(total);
  const previousEra = kingdom.era;
  kingdom.era = era;
  kingdom.techPoints = Math.max(0, kingdom.techPoints - (11 + total * 2.3));
  world.stats.discoveries += 1;
  recordEvent(world, {
    key: 'discovery',
    category: 'technology',
    params: { kingdom: kingdom.name, tech: key, level: kingdom.tech[key] },
    severity: 1,
    kingdomId: kingdom.id,
    settlementId: kingdom.capitalId,
    x: settlements[0].x,
    y: settlements[0].y,
  });
  if (era > previousEra) {
    recordEvent(world, {
      key: 'era',
      category: 'technology',
      params: { kingdom: kingdom.name, era },
      severity: 3,
      kingdomId: kingdom.id,
      settlementId: kingdom.capitalId,
      x: settlements[0].x,
      y: settlements[0].y,
    });
  }
  return { key, level: kingdom.tech[key], era };
}

export function technologyTick(world) {
  for (const kingdom of world.kingdoms) {
    if (!kingdom.active) continue;
    const settlements = activeSettlements(world).filter((settlement) => settlement.kingdomId === kingdom.id);
    if (!settlements.length) continue;
    let population = 0;
    let scholars = 0;
    let workshops = 0;
    let stability = 0;
    const campaignScience = isLead(world);
    for (const settlement of settlements) {
      population += campaignScience ? sciencePopulation(settlement.population) : settlement.population;
      scholars += Math.min(settlement.jobCounts?.scholar || 0, 3);
      workshops += countBuildings(world, settlement, 'workshop');
      stability += settlement.stability;
    }
    stability /= settlements.length;
    const food = settlements.reduce((sum, settlement) => sum + settlement.resources.food, 0);
    const foodFactor = food < population * 1.5 ? 0.55 : 1;
    const eraBoost = 1 + kingdom.era * 0.04;
    // technologyTick runs every 15 days; convert the daily rate to one call.
    const gain = (population * 0.0016 + scholars * 0.008 + workshops * 0.0035) * (0.55 + stability / 160) * foodFactor * eraBoost * 15
      * (1 + bonus(world, kingdom.id, 'science'));
    if (isPlayer(world, kingdom.id)) {
      const campaign = world.campaign;
      kingdom.techPoints += gain;
      const key = campaign.research;
      const threshold = techCost(world, kingdom, key);
      if (key && TECH_KEYS.includes(key) && (kingdom.tech[key] || 0) < 9 && kingdom.techPoints >= threshold) {
        kingdom.tech[key] = (kingdom.tech[key] || 0) + 1;
        const total = totalTech(kingdom);
        const era = eraFor(total);
        const previousEra = kingdom.era;
        kingdom.era = era;
        kingdom.techPoints = Math.max(0, kingdom.techPoints - (11 + total * 2.3));
        world.stats.discoveries += 1;
        recordEvent(world, {
          key: 'discovery',
          category: 'technology',
          params: { kingdom: kingdom.name, tech: key, level: kingdom.tech[key] },
          severity: 1,
          kingdomId: kingdom.id,
          settlementId: kingdom.capitalId,
          x: settlements[0].x,
          y: settlements[0].y,
        });
        if (era > previousEra) {
          recordEvent(world, {
            key: 'era',
            category: 'technology',
            params: { kingdom: kingdom.name, era },
            severity: 3,
            kingdomId: kingdom.id,
            settlementId: kingdom.capitalId,
            x: settlements[0].x,
            y: settlements[0].y,
          });
        }
        campaign.research = null;
        if (campaign.inspirations?.[key]) campaign.inspirations[key].ready = false;
      } else if (kingdom.techPoints > threshold) {
        kingdom.techPoints = threshold;
      }
      militaryStrength(world, kingdom);
      continue;
    }
    kingdom.techPoints += gain;
    const threshold = 11 + totalTech(kingdom) * 2.3;
    if (kingdom.techPoints >= threshold) discoverTechnology(world, kingdom);
    militaryStrength(world, kingdom);
  }
}

/** Years of the current ruler's reign. */
export function reignYears(world, kingdom) {
  const leader = kingdom.leaderId ? world.maps.humans.get(kingdom.leaderId) : null;
  if (!leader) return 0;
  return Math.max(0, yearOf(world.tick) - Math.max(0, yearOf(leader.bornTick + 18 * 360)));
}

export function eraCounts(world) {
  const counts = ERA_NAMES.map(() => 0);
  for (const kingdom of world.kingdoms) if (kingdom.active) counts[kingdom.era] += 1;
  return counts;
}

export function kingdomPopulation(world, kingdom) {
  let sum = 0;
  for (const human of world.humans) if (human.alive && human.kingdomId === kingdom.id) sum += 1;
  return sum;
}

export function oldestAdults(world, settlement, count = 3) {
  return world.humans
    .filter((human) => human.alive && human.homeId === settlement.id && ageOf(world, human) >= 16)
    .sort((a, b) => ageOf(world, b) - ageOf(world, a))
    .slice(0, count);
}
