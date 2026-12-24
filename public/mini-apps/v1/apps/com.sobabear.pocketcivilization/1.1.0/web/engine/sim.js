/**
 * Fixed-step simulation loop. Systems run at different cadences to keep the
 * cost bounded: agents every tick, economy every three days, politics monthly,
 * diplomacy twice a year. One call advances one simulated day.
 */

import { DAYS_PER_YEAR, yearOf } from './terrain.js';
import { humanTick, pioneerTick } from './agents.js';
import { ecosystemTick, wildlifeTick } from './ecosystem.js';
import { economyTick, tradeTick, updateTradeRoutes } from './economy.js';
import { settlementTick } from './settlements.js';
import { kingdomFormationTick, kingdomTick } from './kingdoms.js';
import { technologyTick } from './technology.js';
import { diplomacyTick, warTick } from './diplomacy.js';
import { updateDisasters, naturalEventsTick, weatherTick, disasterSummary } from './disasters.js';
import { recordHistory, takeSnapshot } from './history.js';
import { pruneDead, pruneOldWorld } from './entities.js';
import { evaluateChallenges } from './challenges.js';
import { refreshWaterDistance } from './worldgen.js';

export function stepWorld(world) {
  if (!world) return;
  world.tick += 1;
  world.year = yearOf(world.tick);

  humanTick(world);
  ecosystemTick(world);

  if (world.tick % 3 === 0) economyTick(world, 3);
  if (world.tick % 5 === 0) {
    for (const settlement of world.settlements) settlementTick(world, settlement);
  }
  if (world.tick % 15 === 0) technologyTick(world);
  if (world.tick % 30 === 0) {
    kingdomTick(world);
    warTick(world);
    tradeTick(world);
    kingdomFormationTick(world);
  }
  if (world.tick % 180 === 0) {
    diplomacyTick(world);
    updateTradeRoutes(world);
    pioneerTick(world);
  }
  if (world.tick % 360 === 0) evaluateChallenges(world);
  if (world.tick % 90 === 0) weatherTick(world);
  if (world.tick % 300 === 0) wildlifeTick(world);
  if (world.tick % 900 === 0) naturalEventsTick(world);
  updateDisasters(world);
  recordHistory(world);
  if (world.tick % 120 === 0) {
    pruneDead(world);
    world.lastPruneTick = world.tick;
  }
  if (world.tick % 3600 === 0) pruneOldWorld(world);
  if (world.waterDirty && world.tick % 45 === 0) {
    refreshWaterDistance(world);
    world.waterDirty = false;
  }
  world.rngState = world.rng.state;
}

/** Runs a number of days without rendering. Used by tests, screenshots and warm starts. */
export function runTicks(world, ticks) {
  const count = Math.max(0, Math.floor(ticks));
  for (let i = 0; i < count; i += 1) stepWorld(world);
  return world;
}

/** Fast-forward a few years at the start of an observation world. */
export function warmObservationWorld(world, years = 2) {
  runTicks(world, years * DAYS_PER_YEAR);
  recordHistory(world, true);
  world.lastHistoryTick = world.tick;
  return world;
}

export function worldFacts(world) {
  return {
    ...takeSnapshot(world),
    scenario: world.scenarioId,
    mode: world.mode,
    disasters: disasterSummary(world),
  };
}
