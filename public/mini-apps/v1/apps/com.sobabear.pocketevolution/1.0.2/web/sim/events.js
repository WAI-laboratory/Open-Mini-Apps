/**
 * Pocket Evolution — environmental events.
 *
 * An event changes the same environmental variables the simulation already
 * reads: temperature, plant growth, water level, disease risk and speed. A
 * meteor additionally reshapes terrain and damages whatever is in its radius.
 * Nothing here enumerates organisms by species or picks winners.
 */

import { clamp } from './genome.js';
import { markTerrainDirtyRect, terrainCapacity } from './terrain.js';

export const EVENT_TYPES = Object.freeze([
  'drought',
  'iceAge',
  'heatwave',
  'flood',
  'disease',
  'meteor',
  'foodShortage',
  'abundance',
]);

export const EVENT_INFO = Object.freeze({
  drought: { duration: 58, climate: 4.5, plant: 0.34, water: -0.012 },
  iceAge: { duration: 72, climate: -13, plant: 0.5, speed: 0.92 },
  heatwave: { duration: 52, climate: 10, plant: 0.58, water: -0.012 },
  flood: { duration: 44, climate: -1, plant: 0.74, water: 0.078 },
  disease: { duration: 38, climate: 0, plant: 1, disease: 1 },
  meteor: { duration: 52, climate: -2.5, plant: 0.54, speed: 1 },
  foodShortage: { duration: 62, climate: 0, plant: 0.18 },
  abundance: { duration: 46, climate: 0.4, plant: 2.15 },
});

export function eventDefinition(type) {
  return EVENT_INFO[type] ? { type, ...EVENT_INFO[type] } : null;
}

export function makeEvent(type, startAt, options = {}) {
  const def = eventDefinition(type);
  if (!def) return null;
  return {
    type,
    startAt,
    endsAt: startAt + def.duration,
    center: options.center || null,
    radius: options.radius || 0,
    intensity: clamp(Number(options.intensity) || 1, 0.3, 2),
  };
}

export function activeEvents(world, time = world.time) {
  return (world.events || []).filter((event) => event.startAt <= time && event.endsAt > time);
}

/**
 * Recomputes the cached multipliers. The simulation calls this after adding or
 * expiring an event, not once per organism.
 */
export function recomputeEventModifiers(world) {
  const modifiers = world.modifiers || {
    climate: 0,
    plant: 1,
    water: 0,
    disease: 0,
    speed: 1,
    active: [],
    signature: '',
  };
  modifiers.climate = 0;
  modifiers.plant = 1;
  modifiers.water = 0;
  modifiers.disease = 0;
  modifiers.speed = 1;
  const active = [];
  for (const event of world.events || []) {
    if (event.startAt > world.time || event.endsAt <= world.time) continue;
    const def = eventDefinition(event.type);
    if (!def) continue;
    active.push(event);
    modifiers.climate += (def.climate || 0) * event.intensity;
    modifiers.plant *= def.plant == null ? 1 : def.plant;
    modifiers.water += (def.water || 0) * event.intensity;
    if (def.disease) modifiers.disease = Math.max(modifiers.disease, def.disease * event.intensity);
    if (def.speed) modifiers.speed *= def.speed;
  }
  modifiers.active = active;
  modifiers.signature = active.map((event) => event.type).join(',');
  world.modifiers = modifiers;
  return modifiers;
}

export function triggerEvent(world, type, rng, options = {}) {
  const def = eventDefinition(type);
  if (!def) return null;
  let center = options.center || null;
  let radius = 0;
  if (type === 'meteor') {
    radius = Math.round(Math.max(6, Math.min(world.width, world.height) * (options.radiusScale || 0.055)));
    if (!center) {
      // A meteor can land anywhere, including water. Its consequences come from
      // the crater it makes and the dust that follows, not from a kill list.
      center = {
        x: Math.round(6 + rng.next() * (world.width - 12)),
        y: Math.round(6 + rng.next() * (world.height - 12)),
      };
    }
    strikeMeteor(world, center, radius, rng);
  }
  const event = makeEvent(type, world.time, { center, radius, intensity: options.intensity });
  world.events.push(event);
  recomputeEventModifiers(world);
  return event;
}

function strikeMeteor(world, center, radius, rng) {
  const minX = Math.max(0, Math.floor(center.x - radius));
  const maxX = Math.min(world.width - 1, Math.ceil(center.x + radius));
  const minY = Math.max(0, Math.floor(center.y - radius));
  const maxY = Math.min(world.height - 1, Math.ceil(center.y + radius));
  for (let y = minY; y <= maxY; y += 1) {
    for (let x = minX; x <= maxX; x += 1) {
      const dx = x - center.x;
      const dy = y - center.y;
      const distance = Math.sqrt(dx * dx + dy * dy);
      if (distance > radius) continue;
      const index = y * world.width + x;
      const falloff = 1 - distance / radius;
      const elevation = world.elevation[index] / 255;
      if (falloff > 0.55) {
        world.elevation[index] = Math.round(clamp(elevation - 0.34 * falloff, 0.02, 0.99) * 255);
      } else {
        world.elevation[index] = Math.round(clamp(elevation + 0.09 * falloff, 0.02, 0.99) * 255);
      }
      world.biomass[index] = 0;
      world.moisture[index] = Math.round(clamp(world.moisture[index] + 90 * falloff, 0, 255));
      world.fertility[index] = Math.round(clamp(world.fertility[index] + 130 * falloff, 0, 255));
      world.heat[index] = Math.round(clamp(world.heat[index] + 19 * falloff, -24, 24));
      if (world.biomass[index] < terrainCapacity(world, index) && falloff < 0.3 && rng.chance(0.4)) {
        world.biomass[index] = Math.round(terrainCapacity(world, index) * 0.2);
      }
    }
  }
  markTerrainDirtyRect(world, minX, minY, maxX, maxY);
}

/** Removes expired events and reports whether the modifier cache changed. */
export function expireEvents(world) {
  if (!world.events || !world.events.length) return false;
  let changed = false;
  for (let i = world.events.length - 1; i >= 0; i -= 1) {
    if (world.events[i].endsAt <= world.time) {
      world.events.splice(i, 1);
      changed = true;
    }
  }
  if (changed) recomputeEventModifiers(world);
  return changed;
}

export function eventSummary(world) {
  return (world.modifiers?.active || []).map((event) => event.type);
}
