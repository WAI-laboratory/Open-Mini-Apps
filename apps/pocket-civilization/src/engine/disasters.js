/**
 * Natural disasters and weather. Every effect changes real state: crops,
 * vegetation, buildings, animals or terrain. Fires spread tile by tile.
 */

import { TERRAIN, isLandCode } from './terrain.js';
import { removeAnimal, removeHuman, clamp } from './entities.js';
import { recordEvent } from './history.js';
import { refreshWaterDistance } from './worldgen.js';

export const DISASTER_KINDS = Object.freeze([
  'rain', 'snow', 'drought', 'lightning', 'wildfire', 'flood', 'earthquake', 'meteor', 'volcano',
]);

/**
 * Visual-only padding added to a disaster effect's radius. Damage radii keep
 * the base radius; renderers that draw inside the damaged area must subtract
 * this padding with disasterDamageRadius() instead of guessing the margin.
 */
export const DISASTER_EFFECT_PADDING = Object.freeze({
  wildfire: 2,
  flood: 1,
  earthquake: 2,
  meteor: 4,
  volcano: 3,
});

/** Effect radius stored on the visual effect entry (damage radius + padding). */
export function disasterEffectRadius(type, damageRadius) {
  return damageRadius + (DISASTER_EFFECT_PADDING[type] || 0);
}

/** Base radius that actually receives human/animal/building damage. */
export function disasterDamageRadius(type, effectRadius) {
  const radius = Number(effectRadius);
  const base = Number.isFinite(radius) && radius > 0 ? radius : 0;
  return Math.max(0, base - (DISASTER_EFFECT_PADDING[type] || 0));
}

function addEffect(world, type, x, y, radius, duration, intensity = 1) {
  world.effects.push({
    id: world.nextId++,
    type,
    x,
    y,
    radius,
    started: world.tick,
    until: world.tick + duration,
    intensity,
  });
  if (world.effects.length > 24) world.effects.splice(0, world.effects.length - 24);
}

function hurtHumans(world, x, y, radius, min, max) {
  let deaths = 0;
  for (const human of world.humans) {
    if (!human.alive) continue;
    if (Math.hypot(human.x - x, human.y - y) > radius) continue;
    human.health = Math.max(0, human.health - world.rng.range(min, max));
    if (human.health <= 0) {
      removeHuman(world, human);
      deaths += 1;
    }
  }
  world.stats.deaths += deaths;
  return deaths;
}

function hurtAnimals(world, x, y, radius, min, max) {
  let deaths = 0;
  for (const animal of world.animals) {
    if (!animal.alive) continue;
    if (Math.hypot(animal.x - x, animal.y - y) > radius) continue;
    animal.health = Math.max(0, animal.health - world.rng.range(min, max));
    if (animal.health <= 0) {
      removeAnimal(world, animal);
      deaths += 1;
    }
  }
  return deaths;
}

function markDisaster(world, x, y, radius, kind = '') {
  for (const settlement of world.settlements) {
    if (!settlement.alive) continue;
    if (Math.hypot(settlement.x - x, settlement.y - y) > radius + settlement.claimRadius) continue;
    settlement.disasterAt = world.tick;
    settlement.recoveryFrom = {
      kind,
      tick: world.tick,
      population: settlement.population,
      food: settlement.resources.food,
      buildings: settlement.buildingIds.length,
    };
    if (!world.challenges.disasterRecovery) {
      world.challenges.disasterRecovery = {
        settlementId: settlement.id,
        tick: world.tick,
        kind,
        population: Math.max(1, settlement.population),
        food: Math.max(1, settlement.resources.food),
        name: settlement.name,
      };
    }
  }
}

export function damageBuildings(world, x, y, radius, amount) {
  let damaged = 0;
  for (const building of world.buildings) {
    if (!building.complete) continue;
    if (Math.hypot(building.x + 0.5 - x, building.y + 0.5 - y) > radius) continue;
    building.hp = Math.max(0, building.hp - world.rng.range(amount * 0.5, amount));
    if (building.hp <= 0) {
      building.complete = false;
      building.active = false;
      building.ruined = true;
      damaged += 1;
    }
  }
  return damaged;
}

export function ignite(world, x, y, radius = 2) {
  let count = 0;
  const cx = Math.floor(x);
  const cy = Math.floor(y);
  for (let dy = -radius; dy <= radius; dy += 1) {
    for (let dx = -radius; dx <= radius; dx += 1) {
      if (dx * dx + dy * dy > radius * radius) continue;
      const nx = cx + dx;
      const ny = cy + dy;
      if (nx < 0 || ny < 0 || nx >= world.size || ny >= world.size) continue;
      const index = ny * world.size + nx;
      if (!isLandCode(world.terrain[index])) continue;
      if (world.vegetation[index] < 4 && world.terrain[index] !== TERRAIN.VOLCANIC) continue;
      if (world.fires.some((fire) => fire.x === nx && fire.y === ny)) continue;
      world.fires.push({
        x: nx,
        y: ny,
        started: world.tick,
        until: world.tick + world.rng.int(18, 44),
        intensity: world.rng.range(0.6, 1.2),
      });
      count += 1;
      if (world.fires.length >= 160) break;
    }
  }
  return count;
}

function crater(world, x, y, radius) {
  const cx = Math.floor(x);
  const cy = Math.floor(y);
  for (let dy = -radius; dy <= radius; dy += 1) {
    for (let dx = -radius; dx <= radius; dx += 1) {
      const distance = Math.sqrt(dx * dx + dy * dy);
      if (distance > radius) continue;
      const nx = cx + dx;
      const ny = cy + dy;
      if (nx < 0 || ny < 0 || nx >= world.size || ny >= world.size) continue;
      const index = ny * world.size + nx;
      const falloff = 1 - distance / Math.max(1, radius);
      world.elevation[index] = clamp(world.elevation[index] - Math.round(70 * falloff), 0, 255);
      world.fertility[index] = clamp(Math.round(world.fertility[index] + 12 * falloff), 0, 100);
      world.vegetation[index] = Math.round(world.vegetation[index] * (1 - falloff * 0.8));
      if (distance < Math.max(1, radius * 0.4)) {
        world.terrain[index] = TERRAIN.VOLCANIC;
        world.elevation[index] = Math.max(world.elevation[index], 112);
      } else if (world.elevation[index] < 100) {
        world.terrain[index] = world.elevation[index] < 55 ? TERRAIN.DEEP_OCEAN : TERRAIN.SHALLOW;
        world.vegetation[index] = 0;
      } else if (world.terrain[index] === TERRAIN.MOUNTAIN) {
        world.terrain[index] = TERRAIN.GRASS;
      }
    }
  }
  refreshWaterDistance(world);
  world.revision.terrain += 1;
  world.revision.vegetation += 1;
}

function settleEvent(world, type, x, y, deaths, buildings, source) {
  let settlement = null;
  let best = 14;
  for (const candidate of world.settlements) {
    if (!candidate.alive) continue;
    const distance = Math.hypot(candidate.x - x, candidate.y - y);
    if (distance < best) {
      best = distance;
      settlement = candidate;
    }
  }
  recordEvent(world, {
    key: 'disaster',
    category: 'disaster',
    params: {
      kind: type,
      settlement: settlement?.name || '',
      deaths,
      buildings,
      source: source || 'nature',
    },
    severity: 3,
    settlementId: settlement?.id || 0,
    kingdomId: settlement?.kingdomId || 0,
    x,
    y,
  });
  return settlement;
}

export function applyDisaster(world, type, x, y, options = {}) {
  if (!DISASTER_KINDS.includes(type)) return null;
  const radius = clamp(options.radius || 4, 1, 24);
  const source = options.source || 'nature';
  let deaths = 0;
  let buildings = 0;
  if (type === 'rain') {
    world.weather.rainUntil = Math.max(world.weather.rainUntil, world.tick + (options.duration || 120));
    addEffect(world, 'rain', x, y, Math.max(radius, 8), options.duration || 120);
    const cx = Math.floor(x);
    const cy = Math.floor(y);
    for (let dy = -radius; dy <= radius; dy += 1) {
      for (let dx = -radius; dx <= radius; dx += 1) {
        const nx = cx + dx;
        const ny = cy + dy;
        if (nx < 0 || ny < 0 || nx >= world.size || ny >= world.size) continue;
        const index = ny * world.size + nx;
        world.vegetation[index] = Math.min(255, world.vegetation[index] + 5);
        world.moisture[index] = Math.min(255, world.moisture[index] + 4);
      }
    }
    recordEvent(world, { key: 'weather', category: 'disaster', params: { kind: 'rain' }, severity: 1, x, y });
    world.revision.vegetation += 1;
    return { type, radius };
  }
  if (type === 'snow') {
    world.weather.snowUntil = Math.max(world.weather.snowUntil, world.tick + (options.duration || 180));
    addEffect(world, 'snow', x, y, Math.max(radius, 9), options.duration || 180);
    recordEvent(world, { key: 'weather', category: 'disaster', params: { kind: 'snow' }, severity: 1, x, y });
    return { type, radius };
  }
  if (type === 'drought') {
    world.weather.droughtUntil = Math.max(world.weather.droughtUntil, world.tick + (options.duration || 360));
    addEffect(world, 'drought', x, y, Math.max(radius, 10), options.duration || 360);
    for (let i = 0; i < world.vegetation.length; i += 1) {
      if (isLandCode(world.terrain[i])) world.vegetation[i] = Math.round(world.vegetation[i] * 0.78);
    }
    world.revision.vegetation += 1;
    markDisaster(world, x, y, Math.max(radius, 14), 'drought');
    recordEvent(world, { key: 'weather', category: 'disaster', params: { kind: 'drought' }, severity: 3, x, y });
    world.stats.disasters += 1;
    return { type, radius };
  }
  if (type === 'lightning') {
    addEffect(world, 'lightning', x, y, 3, 8);
    ignite(world, x, y, 1);
    deaths = hurtHumans(world, x, y, 2.5, 20, 60);
    hurtAnimals(world, x, y, 3, 30, 70);
    markDisaster(world, x, y, 4, 'lightning');
    settleEvent(world, 'lightning', x, y, deaths, 0, source);
    world.stats.disasters += 1;
    return { type, radius, deaths };
  }
  if (type === 'wildfire') {
    const started = ignite(world, x, y, radius);
    addEffect(world, 'wildfire', x, y, disasterEffectRadius('wildfire', radius), 70);
    markDisaster(world, x, y, radius + 2, 'wildfire');
    settleEvent(world, 'wildfire', x, y, 0, 0, source);
    world.stats.disasters += 1;
    return { type, radius, fires: started };
  }
  if (type === 'flood') {
    const affected = [];
    const cx = Math.floor(x);
    const cy = Math.floor(y);
    for (let dy = -radius; dy <= radius; dy += 1) {
      for (let dx = -radius; dx <= radius; dx += 1) {
        if (dx * dx + dy * dy > radius * radius) continue;
        const nx = cx + dx;
        const ny = cy + dy;
        if (nx < 0 || ny < 0 || nx >= world.size || ny >= world.size) continue;
        const index = ny * world.size + nx;
        if (isLandCode(world.terrain[index])) affected.push(index);
      }
    }
    for (const index of affected) {
      world.vegetation[index] = Math.round(world.vegetation[index] * 0.3);
      world.fertility[index] = clamp(world.fertility[index] + 18, 0, 100);
    }
    deaths = hurtHumans(world, x, y, radius, 5, 22);
    hurtAnimals(world, x, y, radius, 10, 35);
    buildings = damageBuildings(world, x, y, radius, 40);
    addEffect(world, 'flood', x, y, disasterEffectRadius('flood', radius), 90);
    markDisaster(world, x, y, radius + 1, 'flood');
    settleEvent(world, 'flood', x, y, deaths, buildings, source);
    world.stats.disasters += 1;
    world.revision.vegetation += 1;
    return { type, radius, deaths, buildings };
  }
  if (type === 'earthquake') {
    deaths = hurtHumans(world, x, y, radius, 15, 55);
    hurtAnimals(world, x, y, radius, 20, 60);
    buildings = damageBuildings(world, x, y, radius, 85);
    const cx = Math.floor(x);
    const cy = Math.floor(y);
    for (let i = 0; i < 8; i += 1) {
      const index = clamp(Math.floor(cy + world.rng.int(-radius, radius)) * world.size + Math.floor(cx + world.rng.int(-radius, radius)), 0, world.elevation.length - 1);
      if (isLandCode(world.terrain[index])) {
        world.elevation[index] = clamp(world.elevation[index] - world.rng.int(8, 24), 100, 255);
        world.vegetation[index] = Math.round(world.vegetation[index] * 0.4);
      }
    }
    addEffect(world, 'earthquake', x, y, disasterEffectRadius('earthquake', radius), 45);
    markDisaster(world, x, y, radius + 1, 'earthquake');
    settleEvent(world, 'earthquake', x, y, deaths, buildings, source);
    world.stats.disasters += 1;
    world.revision.terrain += 1;
    return { type, radius, deaths, buildings };
  }
  if (type === 'meteor') {
    deaths = hurtHumans(world, x, y, radius + 1, 55, 100);
    hurtAnimals(world, x, y, radius + 1, 80, 100);
    buildings = damageBuildings(world, x, y, radius + 1, 150);
    crater(world, x, y, Math.max(2, Math.floor(radius * 0.7)));
    ignite(world, x, y, radius);
    addEffect(world, 'meteor', x, y, disasterEffectRadius('meteor', radius), 60);
    markDisaster(world, x, y, radius + 2, 'meteor');
    settleEvent(world, 'meteor', x, y, deaths, buildings, source);
    world.stats.disasters += 1;
    return { type, radius, deaths, buildings };
  }
  if (type === 'volcano') {
    deaths = hurtHumans(world, x, y, radius, 40, 90);
    hurtAnimals(world, x, y, radius, 60, 100);
    buildings = damageBuildings(world, x, y, radius, 130);
    const cx = Math.floor(x);
    const cy = Math.floor(y);
    for (let dy = -radius; dy <= radius; dy += 1) {
      for (let dx = -radius; dx <= radius; dx += 1) {
        if (dx * dx + dy * dy > radius * radius) continue;
        const nx = cx + dx;
        const ny = cy + dy;
        if (nx < 0 || ny < 0 || nx >= world.size || ny >= world.size) continue;
        const index = ny * world.size + nx;
        if (dx * dx + dy * dy < radius * radius * 0.42) {
          world.terrain[index] = TERRAIN.VOLCANIC;
          world.elevation[index] = Math.max(126, Math.min(255, world.elevation[index] + 26));
          world.vegetation[index] = 0;
        } else if (isLandCode(world.terrain[index])) {
          world.vegetation[index] = Math.round(world.vegetation[index] * 0.2);
        }
      }
    }
    refreshWaterDistance(world);
    ignite(world, x, y, radius + 1);
    addEffect(world, 'volcano', x, y, disasterEffectRadius('volcano', radius), 120);
    markDisaster(world, x, y, radius + 2, 'volcano');
    settleEvent(world, 'volcano', x, y, deaths, buildings, source);
    world.stats.disasters += 1;
    world.revision.terrain += 1;
    return { type, radius, deaths, buildings };
  }
  return null;
}

function burnTile(world, fire, x, y) {
  if (x < 0 || y < 0 || x >= world.size || y >= world.size) return;
  const index = y * world.size + x;
  if (!isLandCode(world.terrain[index])) return;
  world.vegetation[index] = Math.max(0, world.vegetation[index] - 10);
  world.fertility[index] = Math.min(100, world.fertility[index] + 1);
  // People and animals in the flame can be hurt; this stays non-graphic.
  if (world.rng.chance(0.02 * fire.intensity)) {
    for (const human of world.humans) {
      if (!human.alive) continue;
      if (Math.floor(human.x) === x && Math.floor(human.y) === y) {
        human.health = Math.max(0, human.health - world.rng.range(8, 30));
        if (human.health <= 0) {
          removeHuman(world, human);
          world.stats.deaths += 1;
        }
      }
    }
    for (const animal of world.animals) {
      if (!animal.alive) continue;
      if (Math.floor(animal.x) === x && Math.floor(animal.y) === y) {
        animal.health = Math.max(0, animal.health - 60);
        if (animal.health <= 0) removeAnimal(world, animal);
      }
    }
  }
  for (const building of world.buildings) {
    if (!building.complete) continue;
    if (building.x === x && building.y === y) {
      building.hp = Math.max(0, building.hp - 0.8);
      if (building.hp <= 0) {
        building.complete = false;
        building.active = false;
        building.ruined = true;
      }
    }
  }
  world.revision.vegetation += 1;
}

export function updateDisasters(world) {
  if (world.tick % 3 !== 0) return;
  const survivors = [];
  for (const fire of world.fires) {
    burnTile(world, fire, fire.x, fire.y);
    // Spread into dry, vegetated neighbours.
    const raining = world.weather.rainUntil > world.tick;
    if (!raining && world.tick - fire.started < fire.until - fire.started - 4) {
      for (let dy = -1; dy <= 1; dy += 1) {
        for (let dx = -1; dx <= 1; dx += 1) {
          if (!dx && !dy) continue;
          if (!world.rng.chance(0.18)) continue;
          const nx = fire.x + dx;
          const ny = fire.y + dy;
          if (nx < 0 || ny < 0 || nx >= world.size || ny >= world.size) continue;
          const index = ny * world.size + nx;
          if (!isLandCode(world.terrain[index]) || world.vegetation[index] < 12) continue;
          if (world.fires.some((other) => other.x === nx && other.y === ny)) continue;
          survivors.push({ x: nx, y: ny, started: world.tick, until: world.tick + world.rng.int(18, 48), intensity: fire.intensity * 0.95 });
          if (survivors.length > 170) break;
        }
      }
    }
    if (world.tick < fire.until && !(raining && world.rng.chance(0.3))) survivors.push(fire);
  }
  world.fires = survivors.slice(0, 180);
  // A settlement caught in a fire remembers the day.
  if (world.fires.length) {
    for (const settlement of world.settlements) {
      if (!settlement.alive) continue;
      for (const fire of world.fires) {
        if (Math.hypot(fire.x + 0.5 - settlement.x, fire.y + 0.5 - settlement.y) < settlement.claimRadius + 1) {
          markDisaster(world, fire.x, fire.y, 2, 'wildfire');
          break;
        }
      }
    }
  }
  world.effects = world.effects.filter((effect) => effect.until > world.tick);
}

/** Natural disasters keep idle worlds eventful, but stay rare. */
export function naturalEventsTick(world) {
  if (world.tick < 500 || world.tick % 900 !== 0) return;
  if (!world.settlements.some((settlement) => settlement.alive)) return;
  if (!world.rng.chance(0.22)) return;
  const settlement = world.rng.pick(world.settlements.filter((candidate) => candidate.alive));
  if (!settlement) return;
  const kinds = ['wildfire', 'flood', 'earthquake', 'drought', 'meteor', 'volcano', 'lightning'];
  const kind = world.rng.pick(kinds);
  const angle = world.rng.range(0, Math.PI * 2);
  const distance = world.rng.range(0, settlement.claimRadius + 3);
  const x = settlement.x + Math.cos(angle) * distance;
  const y = settlement.y + Math.sin(angle) * distance;
  const radii = { wildfire: 3, flood: 5, earthquake: 4, drought: 8, meteor: 4, volcano: 3, lightning: 1 };
  applyDisaster(world, kind, x, y, { radius: radii[kind] || 3, source: 'nature' });
}

/** Seasonal weather that is visible and feeds the ecosystem. */
export function weatherTick(world) {
  if (world.tick % 90 !== 0) return;
  const season = Math.floor((world.tick % 360) / 90);
  if (season === 3 && world.rng.chance(0.6)) {
    world.weather.snowUntil = world.tick + 90;
  }
  if (season === 1 && world.rng.chance(0.35)) {
    world.weather.rainUntil = world.tick + 45;
  }
}

export function disasterSummary(world) {
  return {
    fires: world.fires.length,
    effects: world.effects.map((effect) => effect.type),
    drought: world.weather.droughtUntil > world.tick,
    rain: world.weather.rainUntil > world.tick,
    snow: world.weather.snowUntil > world.tick,
  };
}
