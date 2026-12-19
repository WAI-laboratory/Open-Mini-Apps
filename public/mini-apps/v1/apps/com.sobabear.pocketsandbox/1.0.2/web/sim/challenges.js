/**
 * Pocket Sandbox — optional challenges.
 *
 * Progress is measured from the state of the world itself and from counters
 * the simulation already records. Nothing is sent anywhere; the app stores the
 * completed ids in the mini-app's own IndexedDB.
 *
 * Time-based goals use simulation ticks, so pausing the world pauses the
 * challenge too.
 */

import {
  FIRE,
  GLASS,
  MATERIALS,
  METAL,
  PLANT,
  WATER,
  WOOD,
} from './materials.js';

export const CHALLENGES = Object.freeze([
  {
    id: 'grow',
    setup: 'greenhouse',
    color: '#72e6a5',
    titleKey: 'challenge.grow.title',
    descKey: 'challenge.grow.desc',
    targetKey: 'challenge.grow.target',
    target: 100,
  },
  {
    id: 'glass',
    setup: 'glass-kiln',
    color: '#91e6f2',
    titleKey: 'challenge.glass.title',
    descKey: 'challenge.glass.desc',
    targetKey: 'challenge.glass.target',
    target: 8,
  },
  {
    id: 'cycle',
    setup: 'rain-trial',
    color: '#7dc9ff',
    titleKey: 'challenge.cycle.title',
    descKey: 'challenge.cycle.desc',
    targetKey: 'challenge.cycle.target',
    target: 12,
  },
  {
    id: 'firebreak',
    setup: 'forest-fire',
    color: '#ff9b58',
    titleKey: 'challenge.firebreak.title',
    descKey: 'challenge.firebreak.desc',
    targetKey: 'challenge.firebreak.target',
    target: 3,
  },
  {
    id: 'circuit',
    setup: 'circuit-trial',
    color: '#7ce7ff',
    titleKey: 'challenge.circuit.title',
    descKey: 'challenge.circuit.desc',
    targetKey: 'challenge.circuit.target',
    target: 12,
  },
  {
    id: 'village',
    setup: 'village-lava',
    color: '#ff8a7a',
    titleKey: 'challenge.village.title',
    descKey: 'challenge.village.desc',
    targetKey: 'challenge.village.target',
    target: 30,
  },
]);

export const CHALLENGE_BY_ID = Object.freeze(Object.fromEntries(CHALLENGES.map((entry) => [entry.id, entry])));

const SIM_SECOND = 60;
const FIRE_FREE_TICKS = 3 * SIM_SECOND;
const VILLAGE_TICKS = 30 * SIM_SECOND;

function countOf(counts, ids) {
  let total = 0;
  for (const id of ids) total += counts[id] || 0;
  return total;
}

export function createSession(id, world) {
  const challenge = CHALLENGE_BY_ID[id];
  if (!challenge) throw new Error(`Unknown challenge: ${id}`);
  const counts = world.counts();
  return {
    id,
    startTick: world.tick,
    lastTick: world.tick,
    baseline: {
      plants: counts[PLANT],
      water: counts[WATER],
      wood: counts[WOOD],
      glass: counts[GLASS],
      events: { ...world.events },
    },
    fireFreeTicks: 0,
    burned: 0,
    bestCircuit: 0,
    done: false,
    failed: false,
    completedAt: 0,
  };
}

/**
 * Largest connected component of charged, conductive cells. Used by the
 * circuit challenge and by the electrical visualization readout.
 */
export function analyzeCircuit(world) {
  const size = world.width * world.height;
  const visited = new Uint8Array(size);
  const stack = new Int32Array(size);
  let best = {
    size: 0,
    span: 0,
    minX: world.width,
    maxX: 0,
    metal: 0,
    water: 0,
  };
  for (let start = 0; start < size; start += 1) {
    if (visited[start] || world.charge[start] === 0) continue;
    const material = MATERIALS[world.mat[start]];
    if (!material || material.electric <= 0) continue;
    let head = 0;
    stack[head] = start;
    head += 1;
    visited[start] = 1;
    let found = 0;
    let minX = world.width;
    let maxX = 0;
    let metal = 0;
    let water = 0;
    while (head > 0) {
      head -= 1;
      const i = stack[head];
      found += 1;
      const x = i % world.width;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (world.mat[i] === METAL) metal += 1;
      if (world.mat[i] === WATER) water += 1;
      for (let n = 0; n < 4; n += 1) {
        if (n === 0 && x === 0) continue;
        if (n === 1 && x === world.width - 1) continue;
        const j = n === 0 ? i - 1 : n === 1 ? i + 1 : n === 2 ? i - world.width : i + world.width;
        if (j < 0 || j >= size) continue;
        if (visited[j] || world.charge[j] === 0) continue;
        const next = MATERIALS[world.mat[j]];
        if (!next || next.electric <= 0) continue;
        visited[j] = 1;
        stack[head] = j;
        head += 1;
      }
    }
    const span = maxX - minX + 1;
    if (found > best.size || (found === best.size && span > best.span)) {
      best = { size: found, span, minX, maxX, metal, water };
    }
  }
  return best;
}

export function evaluateChallenge(id, world, session) {
  if (!session || session.id !== id || session.done) {
    return { progress: session && session.done ? 1 : 0, complete: Boolean(session && session.done), failed: false, current: 0, target: 1 };
  }
  const counts = world.counts();
  const events = world.events;
  const baseline = session.baseline;
  const delta = Math.max(0, world.tick - session.lastTick);
  session.lastTick = world.tick;
  let current = 0;
  let target = 1;
  let progress = 0;
  let complete = false;
  let failed = false;

  if (id === 'grow') {
    current = Math.max(0, counts[PLANT] - baseline.plants);
    target = 100;
    progress = Math.min(1, current / target);
    complete = current >= target;
  } else if (id === 'glass') {
    current = Math.max(0, events.glassMade - baseline.events.glassMade);
    target = 8;
    progress = Math.min(1, current / target);
    complete = current >= target;
  } else if (id === 'cycle') {
    const evaporated = Math.max(0, events.evaporations - baseline.events.evaporations);
    const condensed = Math.max(0, events.condensations - baseline.events.condensations);
    current = Math.min(evaporated, condensed);
    target = 12;
    progress = Math.min(1, evaporated / 18) * 0.5 + Math.min(1, condensed / 12) * 0.5;
    complete = evaporated >= 18 && condensed >= 12 && counts[WATER] >= 20;
    if (world.tick - session.startTick < 30) progress *= 0.6;
  } else if (id === 'firebreak') {
    const remaining = counts[PLANT] + counts[WOOD];
    const burned = Math.max(0, baseline.plants + baseline.wood - remaining);
    session.burned = burned;
    const fire = counts[FIRE];
    if (fire > 0) session.fireFreeTicks = 0;
    else if (burned >= 12) session.fireFreeTicks += delta;
    current = Math.min(3, session.fireFreeTicks / 60);
    target = 3;
    progress =
      Math.min(1, burned / 12) * 0.35 +
      Math.min(1, session.fireFreeTicks / FIRE_FREE_TICKS) * 0.65;
    complete = burned >= 12 && session.fireFreeTicks >= FIRE_FREE_TICKS && remaining >= 20;
    if (burned >= 12 && remaining < 20) failed = true;
  } else if (id === 'circuit') {
    const network = analyzeCircuit(world);
    current = network.size;
    target = 12;
    const spanGoal = world.width * 0.5;
    progress = Math.min(1, network.size / 12) * 0.6 + Math.min(1, network.span / spanGoal) * 0.4;
    complete = network.size >= 12 && network.span >= spanGoal && network.metal >= 4;
    session.bestCircuit = Math.max(session.bestCircuit, network.size);
  } else if (id === 'village') {
    // The huts are wood. Plants can regrow around the village, so counting
    // them as "village integrity" would hide the damage the lava is doing.
    const integrity = counts[WOOD];
    const base = baseline.wood;
    const ratio = base > 0 ? integrity / base : 1;
    const elapsed = world.tick - session.startTick;
    current = Math.max(0, Math.floor(elapsed / 60));
    target = 30;
    progress = Math.min(1, elapsed / VILLAGE_TICKS) * 0.6 + Math.max(0, Math.min(1, ratio)) * 0.4;
    if (ratio < 0.35) failed = true;
    if (elapsed >= VILLAGE_TICKS && ratio >= 0.6) complete = true;
    if (elapsed >= VILLAGE_TICKS && ratio < 0.6) failed = true;
  }

  if (complete) {
    session.done = true;
    session.completedAt = Date.now();
    progress = 1;
  }
  if (failed) {
    session.failed = true;
  }
  return {
    progress: Math.max(0, Math.min(1, progress)),
    complete,
    failed,
    current: Math.round(current * 10) / 10,
    target,
    detail: { burned: session.burned, fireFree: Math.round((session.fireFreeTicks / 60) * 10) / 10 },
  };
}

/** A compact status line for the challenge chip. */
export function challengeSummary(id, result, t) {
  const challenge = CHALLENGE_BY_ID[id];
  if (!challenge) return '';
  if (result.complete) return t('challenge.done');
  if (result.failed) return t('challenge.failed');
  return t('challenge.progress', { n: Math.round(result.progress * 100) });
}
