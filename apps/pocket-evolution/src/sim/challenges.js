/**
 * Pocket Evolution — scenario definitions and objective evaluation.
 *
 * A challenge packages terrain, starting species, a schedule and a rule. The
 * rule only reads state the simulation already produces (population, climate,
 * generations, diets, species counts), so the scenario never grants a species
 * an advantage or kills a chosen organism directly. Scheduled weather is part
 * of the world and remains visible and editable.
 */

import { clamp, phenotype } from './genome.js';
import { recordHistory } from './world.js';

export const CHALLENGES = Object.freeze([
  {
    id: 'hundred-generations',
    number: '01',
    nameKey: 'challengeHundred',
    subtitleKey: 'challengeHundredSub',
    objectiveKey: 'challengeHundredObjective',
    difficultyKey: 'diffMedium',
  },
  {
    id: 'cooling-planet',
    number: '02',
    nameKey: 'challengeCooling',
    subtitleKey: 'challengeCoolingSub',
    objectiveKey: 'challengeCoolingObjective',
    difficultyKey: 'diffHard',
  },
  {
    id: 'balanced-world',
    number: '03',
    nameKey: 'challengeBalance',
    subtitleKey: 'challengeBalanceSub',
    objectiveKey: 'challengeBalanceObjective',
    difficultyKey: 'diffMedium',
  },
  {
    id: 'severe-shortage',
    number: '04',
    nameKey: 'challengeShortage',
    subtitleKey: 'challengeShortageSub',
    objectiveKey: 'challengeShortageObjective',
    difficultyKey: 'diffMedium',
  },
  {
    id: 'desert-adaptation',
    number: '05',
    nameKey: 'challengeDesert',
    subtitleKey: 'challengeDesertSub',
    objectiveKey: 'challengeDesertObjective',
    difficultyKey: 'diffHard',
  },
  {
    id: 'mass-extinction',
    number: '06',
    nameKey: 'challengeExtinction',
    subtitleKey: 'challengeExtinctionSub',
    objectiveKey: 'challengeExtinctionObjective',
    difficultyKey: 'diffHard',
  },
  {
    id: 'island-biodiversity',
    number: '07',
    nameKey: 'challengeIslands',
    subtitleKey: 'challengeIslandsSub',
    objectiveKey: 'challengeIslandsObjective',
    difficultyKey: 'diffMedium',
  },
]);

export function challengeFor(id) {
  return CHALLENGES.find((challenge) => challenge.id === id) || null;
}

function preset(name, count, genome = {}, mutationRate) {
  return { preset: name, count, genome, mutationRate };
}

export function challengeSetup(id) {
  switch (id) {
    case 'hundred-generations':
      return {
        terrain: { topology: 'balanced', climate: 19 },
        populationLimit: 320,
        species: [
          preset('fast-runner', 16, { lifespan: 0.72, fertility: 1.35 }, 0.055),
          preset('generalist', 8, { diet: 0.18 }, 0.04),
        ],
        schedule: [],
      };
    case 'cooling-planet':
      return {
        terrain: { topology: 'balanced', climate: 25 },
        coolingRate: 0.055,
        populationLimit: 360,
        species: [preset('generalist', 26, { tolerance: 0.56, thermalOptimum: 0.58 }, 0.045)],
        schedule: [],
      };
    case 'balanced-world':
      return {
        terrain: { topology: 'balanced', climate: 19 },
        populationLimit: 340,
        species: [
          preset('generalist', 28, { diet: 0.06, fertility: 1.16 }, 0.035),
          preset('apex-predator', 7, { diet: 0.95 }, 0.03),
        ],
        schedule: [],
      };
    case 'severe-shortage':
      return {
        terrain: { topology: 'balanced', climate: 20 },
        populationLimit: 320,
        species: [preset('generalist', 26, { diet: 0.08, fertility: 1.12, tolerance: 0.65 }, 0.035)],
        schedule: [{ at: 22, type: 'foodShortage' }, { at: 78, type: 'foodShortage' }],
      };
    case 'desert-adaptation':
      return {
        terrain: { topology: 'desert', climate: 30 },
        populationLimit: 300,
        species: [preset('fast-runner', 20, { thermalOptimum: 0.52, tolerance: 0.48, mutationRate: 0.07 }, 0.07)],
        schedule: [{ at: 45, type: 'heatwave' }],
      };
    case 'mass-extinction':
      return {
        terrain: { topology: 'balanced', climate: 20 },
        populationLimit: 360,
        species: [
          preset('swarm', 22, { mutationRate: 0.055 }, 0.055),
          preset('generalist', 14, { diet: 0.22, mutationRate: 0.04 }, 0.04),
          preset('survivor', 8, { mutationRate: 0.03 }, 0.03),
        ],
        preEvents: [{ type: 'meteor', radiusScale: 0.1, center: { x: 0.52, y: 0.48 } }, { type: 'disease', delay: 3 }],
        schedule: [],
      };
    case 'island-biodiversity':
      return {
        terrain: { topology: 'islands', climate: 20 },
        populationLimit: 300,
        species: [
          preset('fast-runner', 10, { diet: 0.05 }, 0.045),
          preset('survivor', 8, { mutationRate: 0.03 }, 0.03),
          preset('swarm', 12, { mutationRate: 0.05 }, 0.05),
        ],
        schedule: [],
      };
    default:
      return null;
  }
}

export function createChallengeState(id, time = 0) {
  return {
    id,
    status: 'active',
    startedAt: time,
    completedAt: null,
    progress: 0,
    flags: {},
    metrics: {},
  };
}

function diets(world) {
  let herbivores = 0;
  let omnivores = 0;
  let carnivores = 0;
  let thermalSum = 0;
  let count = 0;
  for (const org of world.organisms) {
    if (!org.alive) continue;
    count += 1;
    if (org.dietClass === 'herbivore') herbivores += 1;
    else if (org.dietClass === 'omnivore') omnivores += 1;
    else carnivores += 1;
    thermalSum += org.genome.thermalOptimum;
  }
  return {
    herbivores,
    omnivores,
    carnivores,
    averageThermal: count ? thermalSum / count : 0,
  };
}

function livingSpecies(world) {
  return world.species.filter((species) => species.liveCount > 0);
}

/**
 * Called by the app a few times a second. Returns the current objective state.
 * Timers are derived from world time so the result does not depend on frame
 * rate or how often the sheet is open.
 */
export function updateChallenge(world) {
  const state = world.challenge;
  if (!state) return null;
  const challenge = challengeFor(state.id);
  if (!challenge) return null;
  const population = world.organisms.length;
  const diet = diets(world);
  const species = livingSpecies(world);
  let complete = false;
  let progress = 0;
  let statusText = '';
  const flags = state.flags || (state.flags = {});

  switch (state.id) {
    case 'hundred-generations': {
      progress = clamp(world.maxGeneration / 100, 0, 1);
      complete = world.maxGeneration >= 100 && population > 0;
      statusText = `${Math.min(100, world.maxGeneration)}/100`;
      break;
    }
    case 'cooling-planet': {
      const cold = world.climate <= 2.5 && population >= 20;
      if (cold && flags.coldSince == null) flags.coldSince = world.time;
      if (!cold) flags.coldSince = null;
      if (cold && world.time - flags.coldSince >= 18) complete = true;
      progress = cold ? clamp((world.time - flags.coldSince) / 18, 0, 1) : clamp(1 - world.climate / 25, 0, 1) * 0.6;
      statusText = `${Math.round(world.climate)}°C`;
      break;
    }
    case 'balanced-world': {
      const balanced = diet.herbivores >= 15 && diet.carnivores >= 3;
      if (balanced && flags.balanceSince == null) flags.balanceSince = world.time;
      if (!balanced) flags.balanceSince = null;
      if (balanced && world.time - flags.balanceSince >= 22) complete = true;
      progress = balanced
        ? clamp((world.time - flags.balanceSince) / 22, 0, 1)
        : clamp(Math.min(diet.herbivores / 15, diet.carnivores / 3), 0, 1) * 0.7;
      statusText = `${diet.herbivores} / ${diet.carnivores}`;
      break;
    }
    case 'severe-shortage': {
      progress = clamp(world.time / 95, 0, 1);
      complete = world.time >= 95 && population >= 15;
      statusText = `${population} alive`;
      break;
    }
    case 'desert-adaptation': {
      const adapted = diet.averageThermal >= 0.55 && population >= 15;
      if (adapted && flags.warmSince == null) flags.warmSince = world.time;
      if (!adapted) flags.warmSince = null;
      if (world.time >= 110 && adapted && world.time - flags.warmSince >= 20) complete = true;
      progress = clamp(world.time / 130, 0, 1) * 0.7 + clamp((diet.averageThermal - 0.5) / 0.1, 0, 1) * 0.3;
      statusText = `${population} alive · ${Math.round(world.climate)}°C`;
      break;
    }
    case 'mass-extinction': {
      // The scenario's meteor and disease land before the challenge starts.
      // The objective is a real recovery from a low point, not just survival.
      const hit = (world.history?.events || []).some((event) => event.type === 'environment' && event.event === 'meteor');
      if (hit) flags.wasHit = true;
      flags.lowPopulation = Math.min(flags.lowPopulation == null ? population : flags.lowPopulation, population);
      if (flags.lowPopulation <= 25) flags.wasHit = true;
      const recovered = flags.wasHit && flags.lowPopulation <= 25 && population >= 55 && species.length >= 2;
      progress = flags.wasHit ? clamp(population / 55, 0, 1) : 0.2;
      complete = recovered;
      statusText = `${population} alive · ${species.length} species`;
      break;
    }
    case 'island-biodiversity': {
      const thriving = species.filter((entry) => entry.liveCount >= 6).length;
      if (thriving >= 3 && flags.islandSince == null) flags.islandSince = world.time;
      if (thriving < 3) flags.islandSince = null;
      if (thriving >= 3 && world.time - flags.islandSince >= 28) complete = true;
      progress = thriving >= 3 ? clamp((world.time - flags.islandSince) / 28, 0, 1) : clamp(thriving / 3, 0, 1) * 0.7;
      statusText = `${thriving}/3 species`;
      break;
    }
    default:
      break;
  }
  state.progress = clamp(progress, 0, 1);
  state.metrics = {
    population,
    climate: Math.round(world.climate * 10) / 10,
    generation: world.maxGeneration,
    herbivores: diet.herbivores,
    carnivores: diet.carnivores,
    averageThermal: Math.round(diet.averageThermal * 100) / 100,
    species: species.length,
    statusText,
  };
  if (complete && state.status !== 'complete') {
    state.status = 'complete';
    state.completedAt = world.time;
    state.progress = 1;
    recordHistory(world, 'challenge', { challenge: state.id, nameKey: challenge.nameKey });
  }
  return {
    id: state.id,
    complete: state.status === 'complete',
    progress: state.progress,
    metrics: state.metrics,
    nameKey: challenge.nameKey,
    objectiveKey: challenge.objectiveKey,
  };
}

/** Average genome with phenotypes, used by the challenge and analytics sheets. */
export function challengeTraitSummary(world) {
  let total = 0;
  const sums = { size: 0, speed: 0, vision: 0, tolerance: 0, thermalOptimum: 0, diet: 0 };
  for (const org of world.organisms) {
    if (!org.alive) continue;
    total += 1;
    for (const key of Object.keys(sums)) sums[key] += org.genome[key];
  }
  if (!total) return null;
  for (const key of Object.keys(sums)) sums[key] /= total;
  return { count: total, genes: sums, phenotype: phenotype(sums) };
}
