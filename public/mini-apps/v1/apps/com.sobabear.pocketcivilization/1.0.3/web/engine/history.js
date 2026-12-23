/**
 * The world chronicle and bounded statistics. Events are structured (a key and
 * parameters) so the UI can phrase them in the reader's language and exports
 * stay compact.
 */

import { DAYS_PER_YEAR, ERA_NAMES, yearOf } from './terrain.js';
import { activeKingdoms, activeSettlements, totalPopulation } from './entities.js';

export const MAX_EVENTS = 420;
export const MAX_HISTORY = 480;
export const EVENT_CATEGORIES = Object.freeze([
  'settlement', 'kingdom', 'diplomacy', 'war', 'technology', 'disaster', 'ecology', 'succession', 'rebellion', 'trade', 'world',
]);

/**
 * @param {object} world
 * @param {{key: string, category: string, params?: object, severity?: number, settlementId?: number, kingdomId?: number, x?: number, y?: number}} event
 */
export function recordEvent(world, event) {
  const tick = world.tick;
  const recent = world.events.slice(-8);
  for (let i = recent.length - 1; i >= 0; i -= 1) {
    const other = recent[i];
    if (other.key === event.key && other.settlementId === (event.settlementId || 0) && other.kingdomId === (event.kingdomId || 0) && tick - other.tick < 4) {
      return null;
    }
  }
  const entry = {
    id: world.nextEventId++,
    tick,
    year: yearOf(tick),
    day: tick % DAYS_PER_YEAR,
    key: event.key,
    category: event.category || 'world',
    params: event.params || {},
    severity: event.severity ?? 1,
    settlementId: event.settlementId || 0,
    kingdomId: event.kingdomId || 0,
    x: event.x == null ? null : Math.round(event.x * 10) / 10,
    y: event.y == null ? null : Math.round(event.y * 10) / 10,
  };
  world.events.push(entry);
  if (world.events.length > MAX_EVENTS) {
    // Keep rare high-severity chronicle entries longer than routine ones.
    const cut = world.events.findIndex((candidate) => candidate.severity < 3);
    world.events.splice(cut >= 0 ? cut : 0, 1);
  }
  return entry;
}

export function eventsFor(world, { settlementId = 0, kingdomId = 0, category = '', limit = 60 } = {}) {
  const out = [];
  for (let i = world.events.length - 1; i >= 0 && out.length < limit; i -= 1) {
    const event = world.events[i];
    if (settlementId && event.settlementId !== settlementId) continue;
    if (kingdomId && event.kingdomId !== kingdomId) continue;
    if (category && event.category !== category) continue;
    out.push(event);
  }
  return out;
}

function sumResources(world) {
  const total = { food: 0, wood: 0, stone: 0, iron: 0, gold: 0 };
  for (const settlement of world.settlements) {
    if (!settlement.alive) continue;
    for (const key of Object.keys(total)) total[key] += Math.max(0, settlement.resources[key] || 0);
  }
  return total;
}

/** A compact point-in-time summary. Kingdom entries are capped for memory. */
export function takeSnapshot(world) {
  const kingdoms = activeKingdoms(world)
    .map((kingdom) => ({
      id: kingdom.id,
      population: world.humans.reduce((sum, human) => (human.alive && human.kingdomId === kingdom.id ? sum + 1 : sum), 0),
      settlements: world.settlements.reduce((sum, settlement) => (settlement.alive && settlement.kingdomId === kingdom.id ? sum + 1 : sum), 0),
      era: kingdom.era,
      color: kingdom.color,
    }))
    .sort((a, b) => b.population - a.population)
    .slice(0, 12);
  let animals = 0;
  for (const animal of world.animals) if (animal.alive) animals += 1;
  return {
    tick: world.tick,
    year: yearOf(world.tick),
    population: totalPopulation(world),
    humans: totalPopulation(world),
    animals,
    settlements: activeSettlements(world).length,
    kingdoms: kingdoms.length,
    resources: sumResources(world),
    births: world.stats.births,
    deaths: world.stats.deaths,
    founded: world.stats.founded,
    wars: world.stats.wars,
    maxEra: world.kingdoms.reduce((max, kingdom) => (kingdom.active ? Math.max(max, kingdom.era) : max), 0),
    eraCounts: ERA_NAMES.map((_, era) => kingdoms.filter((kingdom) => kingdom.era === era).length),
    kingdoms,
  };
}

/** Records a stats point and downsamples old points instead of growing forever. */
export function recordHistory(world, force = false) {
  if (!force && world.tick - world.lastHistoryTick < world.historyInterval) return false;
  world.lastHistoryTick = world.tick;
  world.history.push(takeSnapshot(world));
  while (world.history.length > MAX_HISTORY) {
    // Throw away every second old point and halve the sampling rate.
    const kept = [];
    for (let i = 0; i < world.history.length; i += 1) {
      if (i % 2 === 0) kept.push(world.history[i]);
    }
    world.history = kept;
    world.historyInterval *= 2;
  }
  return true;
}

export function birthsInLastYear(world) {
  const from = Math.max(0, world.tick - DAYS_PER_YEAR);
  let births = 0;
  let deaths = 0;
  for (let i = world.history.length - 1; i >= 0; i -= 1) {
    const point = world.history[i];
    if (point.tick < from) break;
    if (i > 0) {
      births += Math.max(0, point.births - world.history[i - 1].births);
      deaths += Math.max(0, point.deaths - world.history[i - 1].deaths);
    }
  }
  return { births, deaths };
}

export function historySeries(world, key) {
  return world.history.map((point) => ({ year: point.year, value: point[key] || 0 }));
}
