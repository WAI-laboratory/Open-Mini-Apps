/**
 * Optional challenges. Progress is computed from the living simulation each
 * year, never from a scripted counter.
 */

import { yearOf, DAYS_PER_YEAR } from './terrain.js';
import { activeKingdoms, activeSettlements, totalPopulation } from './entities.js';
import { recordEvent } from './history.js';

export const CHALLENGE_IDS = Object.freeze([
  'metropolis', 'longPeace', 'threeKingdoms', 'tradingAge', 'recovery', 'industrial',
]);

function maxSettlementPopulation(world) {
  let max = 0;
  for (const settlement of world.settlements) if (settlement.alive) max = Math.max(max, settlement.population);
  return max;
}

function activeWarCount(world) {
  let wars = 0;
  const active = activeKingdoms(world);
  for (let i = 0; i < active.length; i += 1) {
    for (let j = i + 1; j < active.length; j += 1) {
      if (active[i].relations?.[active[j].id]?.state === 'war') wars += 1;
    }
  }
  return wars;
}

function recoveryProgress(world) {
  const recovery = world.challenges.disasterRecovery;
  if (!recovery) return { value: 0, detail: 0, complete: false };
  const settlement = world.maps.settlements.get(recovery.settlementId);
  if (!settlement?.alive) {
    world.challenges.disasterRecovery = null;
    return { value: 0, detail: 0, complete: false };
  }
  const elapsed = world.tick - recovery.tick;
  if (elapsed > DAYS_PER_YEAR * 30 && !world.challenges.completed.recovery) {
    world.challenges.disasterRecovery = null;
    return { value: 0, detail: 0, complete: false };
  }
  const population = settlement.population;
  const food = settlement.resources.food;
  const targetPopulation = Math.max(recovery.population + 2, Math.ceil(recovery.population * 1.1));
  const targetFood = Math.max(6, Math.ceil(recovery.food * 1.4));
  const weatherOver = recovery.kind !== 'drought' || world.weather.droughtUntil <= world.tick;
  const raw = Math.min(1, (population / Math.max(1, targetPopulation)) * 0.6 + Math.min(1, food / Math.max(3, targetFood)) * 0.4)
    * (weatherOver ? 1 : 0.6);
  const complete = weatherOver && elapsed >= 45 && population >= targetPopulation && food >= targetFood && elapsed < DAYS_PER_YEAR * 20;
  const value = complete ? 1 : Math.min(0.96, raw);
  return { value, detail: Math.round(value * 100), complete };
}

export function evaluateChallenges(world, { record = true, force = false } = {}) {
  if (!force && world.tick % 360 !== 0) return null;
  const active = activeKingdoms(world);
  const wars = activeWarCount(world);
  const peaceYears = world.challenges.peaceStartTick && active.length >= 2 && wars === 0
    ? Math.max(0, (world.tick - world.challenges.peaceStartTick) / DAYS_PER_YEAR)
    : 0;
  const maxPopulation = maxSettlementPopulation(world);
  const routes = world.tradeRoutes.filter((route) => route.active).length;
  const tradeGold = world.stats.tradeGold || 0;
  const maxEra = world.kingdoms.reduce((max, kingdom) => (kingdom.active ? Math.max(max, kingdom.era) : max), 0);
  const recovery = recoveryProgress(world);
  const results = [
    {
      id: 'metropolis',
      value: Math.min(1, maxPopulation / 100),
      detail: maxPopulation,
      target: 100,
      complete: maxPopulation >= 100 || Boolean(world.challenges.completed.metropolis),
    },
    {
      id: 'longPeace',
      value: Math.min(1, peaceYears / 100),
      detail: Math.floor(peaceYears),
      target: 100,
      complete: peaceYears >= 100 || Boolean(world.challenges.completed.longPeace),
    },
    {
      id: 'threeKingdoms',
      value: Math.min(1, active.length / 3),
      detail: active.length,
      target: 3,
      complete: active.length >= 3 || Boolean(world.challenges.completed.threeKingdoms),
    },
    {
      id: 'tradingAge',
      value: Math.min(1, Math.min(routes / 3, tradeGold / 220)),
      detail: Math.floor(tradeGold),
      target: 220,
      complete: (routes >= 3 && tradeGold >= 220) || Boolean(world.challenges.completed.tradingAge),
    },
    {
      id: 'recovery',
      value: recovery.value,
      detail: recovery.detail,
      target: 100,
      complete: recovery.complete || Boolean(world.challenges.completed.recovery),
    },
    {
      id: 'industrial',
      value: Math.min(1, maxEra / 5),
      detail: maxEra,
      target: 5,
      complete: maxEra >= 5 || Boolean(world.challenges.completed.industrial),
    },
  ];
  for (const result of results) {
    if (!result.complete) continue;
    if (world.challenges.completed[result.id]) continue;
    world.challenges.completed[result.id] = world.tick;
    if (record) {
      recordEvent(world, {
        key: 'challenge',
        category: 'world',
        params: { challenge: result.id },
        severity: 3,
      });
    }
  }
  return results;
}

export function challengeStatus(world) {
  return evaluateChallenges(world, { record: false, force: true }) || [];
}

export function challengeProgressText(world, id) {
  const results = challengeStatus(world);
  const result = results.find((entry) => entry.id === id);
  if (!result) return { current: 0, target: 0, ratio: 0 };
  return { current: result.detail, target: result.target, ratio: result.value };
}

export function resetChallenges(world) {
  world.challenges = {
    completed: {},
    peaceStartTick: world.tick,
    disasterRecovery: null,
    tradeYears: 0,
  };
}

export function worldSummary(world) {
  return {
    year: yearOf(world.tick),
    population: totalPopulation(world),
    settlements: activeSettlements(world).length,
    kingdoms: activeKingdoms(world).length,
    animals: world.animals.reduce((sum, animal) => (animal.alive ? sum + 1 : sum), 0),
  };
}
