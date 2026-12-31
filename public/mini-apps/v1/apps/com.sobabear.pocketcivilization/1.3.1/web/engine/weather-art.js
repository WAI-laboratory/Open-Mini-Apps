/**
 * Pure weather/disaster visual helpers: deterministic particle layouts,
 * world-anchored ground patch sites, visible-range math and weather state.
 * No DOM, no global RNG and no mutation of world state; the renderer only
 * reads these values to paint rain, snow, drought, fires and effects.
 */

import { seasonOf } from './terrain.js';

/** Small deterministic float hash (0..1) used by all visual-only geometry. */
export function visualHash(x, y, seed = 0) {
  let h = (Math.imul((x | 0) + 0x9e3779b9, 0x85ebca6b)
    ^ Math.imul((y | 0) + 0x7f4a7c15, 0xc2b2ae35)
    ^ Math.imul((seed | 0) + 0x27d4eb2f, 0x165667b1)) >>> 0;
  h ^= h >>> 15;
  h = Math.imul(h, 0x2c1b3c6d) >>> 0;
  h ^= h >>> 12;
  h = Math.imul(h, 0x297a2d39) >>> 0;
  h ^= h >>> 15;
  return (h >>> 0) / 4294967296;
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function wrap(value, span) {
  const m = value % span;
  return (m < 0 ? m + span : m) - 0;
}

/** Active weather flags derived from the simulation fields and season. */
export function weatherState(world) {
  const tick = world.tick;
  const weather = world.weather || {};
  const rain = (weather.rainUntil || 0) > tick;
  const snow = (weather.snowUntil || 0) > tick;
  const drought = (weather.droughtUntil || 0) > tick;
  const winter = !snow && seasonOf(tick) === 3;
  return { rain, snow, drought, winter, any: rain || snow || drought };
}

/** Inclusive visible tile bounds for an arbitrary camera/offset. */
export function visibleTileRange(ox, oy, zoom, width, height, size) {
  if (!(zoom > 0) || !(size > 0)) return { minX: 0, minY: 0, maxX: -1, maxY: -1 };
  const minX = Math.max(0, Math.floor(-ox / zoom));
  const minY = Math.max(0, Math.floor(-oy / zoom));
  const maxX = Math.min(size - 1, Math.floor((width - ox) / zoom));
  const maxY = Math.min(size - 1, Math.floor((height - oy) / zoom));
  if (maxX < minX || maxY < minY) return { minX: 0, minY: 0, maxX: -1, maxY: -1 };
  return { minX, minY, maxX, maxY };
}

export const WEATHER_CELL_TILES = 4;

/** Inclusive visible weather-cell bounds (clamped to the map grid). */
export function weatherCellRange(ox, oy, zoom, width, height, size, cellTiles = WEATHER_CELL_TILES) {
  const tiles = visibleTileRange(ox, oy, zoom, width, height, size);
  if (tiles.maxX < tiles.minX || tiles.maxY < tiles.minY) {
    return { minCX: 0, minCY: 0, maxCX: -1, maxCY: -1, cellTiles };
  }
  return {
    minCX: Math.floor(tiles.minX / cellTiles),
    minCY: Math.floor(tiles.minY / cellTiles),
    maxCX: Math.floor(tiles.maxX / cellTiles),
    maxCY: Math.floor(tiles.maxY / cellTiles),
    cellTiles,
  };
}

/** Deterministic world-anchored ground patch inside a weather cell (in tiles). */
export function weatherPatch(cellX, cellY, seed = 0, kindSalt = 0) {
  const gate = visualHash(cellX, cellY, seed + 101 + kindSalt);
  const dx = 0.35 + visualHash(cellX, cellY, seed + 113 + kindSalt) * (WEATHER_CELL_TILES - 0.7);
  const dy = 0.3 + visualHash(cellX, cellY, seed + 127 + kindSalt) * (WEATHER_CELL_TILES - 0.6);
  const rx = 0.42 + visualHash(cellX, cellY, seed + 131 + kindSalt) * 0.55;
  const ry = 0.24 + visualHash(cellX, cellY, seed + 137 + kindSalt) * 0.26;
  const tone = Math.floor(visualHash(cellX, cellY, seed + 139 + kindSalt) * 3) % 3;
  return { gate, x: cellX * WEATHER_CELL_TILES + dx, y: cellY * WEATHER_CELL_TILES + dy, rx, ry, tone };
}

/** World-anchored weather decoration zone size in tiles (ripples and dry tufts). */
export const WEATHER_ZONE_TILES = 2;

/** Inclusive world-zone bounds covering the visible tile range. */
export function weatherZoneRange(ox, oy, zoom, width, height, size, zoneTiles = WEATHER_ZONE_TILES) {
  const tiles = visibleTileRange(ox, oy, zoom, width, height, size);
  if (tiles.maxX < tiles.minX || tiles.maxY < tiles.minY) {
    return { minZX: 0, minZY: 0, maxZX: -1, maxZY: -1, zoneTiles };
  }
  const lastZone = Math.max(0, Math.ceil(size / zoneTiles) - 1);
  const clampZone = (value) => (value < 0 ? 0 : value > lastZone ? lastZone : value);
  return {
    minZX: clampZone(Math.floor(tiles.minX / zoneTiles)),
    minZY: clampZone(Math.floor(tiles.minY / zoneTiles)),
    maxZX: clampZone(Math.floor(tiles.maxX / zoneTiles)),
    maxZY: clampZone(Math.floor(tiles.maxY / zoneTiles)),
    zoneTiles,
  };
}

/**
 * Probability gate per visible zone for a target on-screen decoration count.
 * It depends only on viewport geometry and zoom, never on world scan order.
 */
export function zoneSampleGate(zoom, width, height, targetCount, zoneTiles = WEATHER_ZONE_TILES) {
  const area = Math.max(1, width * height);
  const value = (targetCount * zoom * zoom * zoneTiles * zoneTiles) / area;
  return Math.max(0.02, Math.min(0.85, value));
}

/**
 * Deterministic world-fixed sample for one decoration zone: gate, candidate
 * tile inside the zone, tile-space u/v offsets and a tone hash. Panning never
 * changes a zone's coordinates, so overlapping zones keep identical marks.
 */
export function weatherZoneSample(zoneX, zoneY, seed = 0, kindSalt = 0, zoneTiles = WEATHER_ZONE_TILES) {
  const gate = visualHash(zoneX, zoneY, seed + 701 + kindSalt);
  const tx = zoneX * zoneTiles + Math.floor(visualHash(zoneX, zoneY, seed + 709 + kindSalt) * zoneTiles);
  const ty = zoneY * zoneTiles + Math.floor(visualHash(zoneX, zoneY, seed + 719 + kindSalt) * zoneTiles);
  const u = visualHash(zoneX, zoneY, seed + 727 + kindSalt);
  const v = visualHash(zoneX, zoneY, seed + 733 + kindSalt);
  const tone = visualHash(zoneX, zoneY, seed + 739 + kindSalt);
  return { gate, tx, ty, u, v, tone };
}

export const RAIN_LAYER_CONFIG = Object.freeze([
  Object.freeze({ id: 'far', count: 40, lenMin: 9, lenMax: 13, speedMin: 0.55, speedMax: 0.68, lineWidth: 0.85, stroke: 'rgba(180,214,228,0.2)', highlight: null, drift: 0.3 }),
  Object.freeze({ id: 'mid', count: 30, lenMin: 16, lenMax: 24, speedMin: 0.82, speedMax: 1.0, lineWidth: 1.15, stroke: 'rgba(196,228,240,0.31)', highlight: null, drift: 0.3 }),
  Object.freeze({ id: 'near', count: 18, lenMin: 30, lenMax: 44, speedMin: 1.15, speedMax: 1.42, lineWidth: 1.55, stroke: 'rgba(218,242,250,0.42)', highlight: Object.freeze({ lineWidth: 0.6, stroke: 'rgba(240,250,255,0.26)' }), drift: 0.3 }),
]);

/** Layered rain streaks in screen space. `clock` is frozen (0) for reduced motion. */
export function rainStreaks(clock, width, height) {
  const out = {};
  for (let li = 0; li < RAIN_LAYER_CONFIG.length; li += 1) {
    const cfg = RAIN_LAYER_CONFIG[li];
    const spanW = width + 140;
    const spanH = height + 140;
    const streaks = [];
    for (let i = 0; i < cfg.count; i += 1) {
      const baseX = visualHash(i, li, 311) * spanW;
      const baseY = visualHash(i, li, 317) * spanH;
      const speed = lerp(cfg.speedMin, cfg.speedMax, visualHash(i, li, 331));
      const len = lerp(cfg.lenMin, cfg.lenMax, visualHash(i, li, 337));
      const x = wrap(baseX - clock * speed * cfg.drift, spanW) - 70;
      const y = wrap(baseY + clock * speed, spanH) - 70;
      streaks.push({ x, y, dx: -len * cfg.drift, dy: len });
    }
    out[cfg.id] = streaks;
  }
  return out;
}

export const SNOW_LAYER_CONFIG = Object.freeze([
  Object.freeze({ id: 'far', count: 42, rMin: 0.8, rMax: 1.2, speedMin: 0.04, speedMax: 0.06, alphaMin: 0.4, alphaMax: 0.55, swayMin: 4, swayMax: 8, halo: false }),
  Object.freeze({ id: 'mid', count: 32, rMin: 1.3, rMax: 1.9, speedMin: 0.065, speedMax: 0.09, alphaMin: 0.58, alphaMax: 0.76, swayMin: 8, swayMax: 14, halo: false }),
  Object.freeze({ id: 'near', count: 18, rMin: 2.1, rMax: 3.0, speedMin: 0.1, speedMax: 0.145, alphaMin: 0.78, alphaMax: 0.95, swayMin: 12, swayMax: 21, halo: true }),
]);

/** Layered snowflakes with differing radius, fall speed, sway and opacity. */
export function snowFlakes(clock, width, height) {
  const out = {};
  for (let li = 0; li < SNOW_LAYER_CONFIG.length; li += 1) {
    const cfg = SNOW_LAYER_CONFIG[li];
    const spanW = width + 60;
    const spanH = height + 60;
    const flakes = [];
    for (let i = 0; i < cfg.count; i += 1) {
      const baseX = visualHash(i, li, 401) * spanW;
      const baseY = visualHash(i, li, 409) * spanH;
      const speed = lerp(cfg.speedMin, cfg.speedMax, visualHash(i, li, 419));
      const r = lerp(cfg.rMin, cfg.rMax, visualHash(i, li, 421));
      const alpha = lerp(cfg.alphaMin, cfg.alphaMax, visualHash(i, li, 431));
      const sway = lerp(cfg.swayMin, cfg.swayMax, visualHash(i, li, 433));
      const phase = visualHash(i, li, 439) * Math.PI * 2;
      const swaySpeed = 0.0007 + visualHash(i, li, 443) * 0.0007;
      const fall = wrap(baseY + clock * speed, spanH) - 30;
      const x = wrap(baseX - clock * speed * 0.18 + Math.sin(clock * swaySpeed + phase) * sway, spanW) - 30;
      flakes.push({ x, y: fall, r, alpha, halo: cfg.halo });
    }
    out[cfg.id] = flakes;
  }
  return out;
}

export const DROUGHT_MOTE_COUNT = 22;

/** Sparse warm dust motes drifting along the wind. */
export function droughtMotes(clock, width, height) {
  const spanW = width + 110;
  const spanH = height + 50;
  const motes = [];
  for (let i = 0; i < DROUGHT_MOTE_COUNT; i += 1) {
    const baseX = visualHash(i, 0, 503) * spanW;
    const baseY = visualHash(i, 0, 509) * spanH;
    const speedX = 0.024 + visualHash(i, 0, 521) * 0.048;
    const driftY = 0.005 + visualHash(i, 0, 523) * 0.01;
    const rx = 1.2 + visualHash(i, 0, 541) * 2.6;
    const ry = 0.5 + visualHash(i, 0, 547) * 0.8;
    const alpha = 0.12 + visualHash(i, 0, 557) * 0.19;
    const phase = visualHash(i, 0, 563) * Math.PI * 2;
    const wobbleSpeed = 0.0008 + visualHash(i, 0, 569) * 0.0008;
    const x = wrap(baseX + clock * speedX, spanW) - 55;
    const y = wrap(baseY + clock * driftY + Math.sin(clock * wobbleSpeed + phase) * 6, spanH) - 25;
    motes.push({ x, y, rx, ry, alpha, phase });
  }
  return motes;
}

/** Deterministic ripple gate/phase for one water tile (world-fixed). */
export function waterRipple(tileX, tileY, seed, clock, period = 1500) {
  const gate = visualHash(tileX, tileY, seed + 601);
  const offset = visualHash(tileX, tileY, seed + 607);
  const phase = (((clock / period) + offset * 4) % 1 + 1) % 1;
  return { gate, phase, offset };
}

/** Cheap deterministic dry-grass tuft gate for one visible land tile. */
export function droughtTuft(tileX, tileY, seed) {
  const gate = visualHash(tileX, tileY, seed + 701);
  return {
    gate,
    dx: visualHash(tileX, tileY, seed + 709),
    dy: visualHash(tileX, tileY, seed + 719),
    lean: (visualHash(tileX, tileY, seed + 727) - 0.5) * 0.5,
  };
}

/** Deterministic radial dust/fissure angle list for disaster effects (no RNG). */
export function effectAngles(seed, count) {
  const angles = [];
  for (let i = 0; i < count; i += 1) {
    angles.push({
      angle: visualHash(i, 1, seed + 811) * Math.PI * 2,
      length: 0.45 + visualHash(i, 1, seed + 821) * 0.5,
      bend: (visualHash(i, 1, seed + 823) - 0.5) * 0.5,
      width: 0.5 + visualHash(i, 1, seed + 827),
    });
  }
  return angles;
}
