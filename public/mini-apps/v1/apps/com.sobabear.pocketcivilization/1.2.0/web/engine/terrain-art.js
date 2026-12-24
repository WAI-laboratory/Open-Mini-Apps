/**
 * Painterly 2.5D ground art.
 *
 * Pure functions only (no DOM): tile fields, hillshade, coast/forest-edge
 * blending, dirt/farm fields, near chunks and the far map all come from the
 * same world-anchored sampling so textures stay fixed to the ground while the
 * camera pans and near/far layers agree at their seam.
 */

import { TERRAIN, isWaterCode, isLandCode, isForestCode } from './terrain.js';

export const GROUND_SCALE = 32;
export const CHUNK_TILES = 8;
export const CHUNK_PIXELS = GROUND_SCALE * CHUNK_TILES;
export const CHUNK_BYTES = CHUNK_PIXELS * CHUNK_PIXELS * 4;
export const CHUNK_CACHE_BYTES = 16 * 1024 * 1024;
export const MAX_CHUNKS = Math.max(8, Math.floor(CHUNK_CACHE_BYTES / CHUNK_BYTES));
export const CHUNK_MIN_ZOOM = 9.2;
export const OCEAN_LEVEL = 100;

export function farMapScale(size) {
  return size <= 128 ? 10 : size <= 192 ? 6 : 5;
}

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function smoothstep(a, b, v) {
  const t = clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

/** Deterministic 0..1 hash of two integer coordinates. */
export function hash2(x, y, seed = 1) {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(seed | 0, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Smooth world-anchored value noise in 0..1. */
export function valueNoise(x, y, seed = 1) {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const tx = x - xi;
  const ty = y - yi;
  const u = tx * tx * (3 - 2 * tx);
  const v = ty * ty * (3 - 2 * ty);
  const a = hash2(xi, yi, seed);
  const b = hash2(xi + 1, yi, seed);
  const c = hash2(xi, yi + 1, seed);
  const d = hash2(xi + 1, yi + 1, seed);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

/**
 * Precomputes lattice hashes and per-pixel smoothstep weights for a
 * world-anchored value-noise field evaluated over one paint tile. Replaces
 * four hash() calls per pixel with four lattice reads while matching the
 * exact same valueNoise result.
 */
function createNoiseLattice(outW, outH, x0, y0, invScale, freq, offsetX, offsetY, seedNoise) {
  const u0 = (x0 + 0.5 * invScale) * freq + offsetX;
  const du = invScale * freq;
  const v0 = (y0 + 0.5 * invScale) * freq + offsetY;
  const dv = invScale * freq;
  const ix0 = Math.floor(u0);
  const iy0 = Math.floor(v0);
  const nx = Math.floor(u0 + (outW - 1) * du) - ix0 + 2;
  const ny = Math.floor(v0 + (outH - 1) * dv) - iy0 + 2;
  const lattice = new Float32Array(nx * ny);
  for (let j = 0; j < ny; j += 1) {
    const row = j * nx;
    for (let i = 0; i < nx; i += 1) lattice[row + i] = hash2(ix0 + i, iy0 + j, seedNoise);
  }
  const xi = new Int32Array(outW);
  const xw = new Float32Array(outW);
  for (let px = 0; px < outW; px += 1) {
    const u = u0 + px * du;
    const cell = Math.floor(u);
    const t = u - cell;
    xi[px] = cell - ix0;
    xw[px] = t * t * (3 - 2 * t);
  }
  return { lattice, nx, ny, xi, xw, v0, dv, iy0 };
}

function sampleNoiseRow(sampler, rowV) {
  const cell = Math.floor(rowV);
  const t = rowV - cell;
  const yw = t * t * (3 - 2 * t);
  const yi = Math.min(sampler.ny - 2, Math.max(0, cell - sampler.iy0));
  return { row: yi * sampler.nx, yw };
}

export function fbm(x, y, seed = 1, octaves = 2) {
  let sum = 0;
  let amp = 1;
  let norm = 0;
  let fx = x;
  let fy = y;
  for (let i = 0; i < octaves; i += 1) {
    sum += valueNoise(fx, fy, seed + i * 17) * amp;
    norm += amp;
    amp *= 0.5;
    fx *= 2.03;
    fy *= 2.03;
  }
  return sum / norm;
}

/** Sun direction: upper-left (north-west) light, shadows fall lower-right. */
export function hillshade(elevWest, elevEast, elevNorth, elevSouth) {
  const dx = (elevEast - elevWest) * 0.5;
  const dy = (elevSouth - elevNorth) * 0.5;
  return 0.5 + 0.5 * Math.tanh((dx + dy) * 0.036);
}

/** Mountain relief tuning shared by the ground painter and relief features. */
export const MOUNTAIN_RELIEF = Object.freeze({
  exaggeration: 2.0,
  shadowLength: 0.65,
  lightX: -0.54,
  lightY: -0.54,
  lightZ: 0.645,
});

/**
 * World-anchored mountain height (normalised, ~0..1.2). Tile elevation gives
 * the broad massif envelope; a domain-warped ridged multifractal (with a finer
 * crag octave) supplies branching crests, eroded spurs and valleys so a range
 * never collapses into one round dome.
 */
export function rockHeightAt(wx, wy, alt, seed) {
  const env = smoothstep(0.0, 0.82, alt);
  const w1 = valueNoise(wx * 0.14 + 3.1, wy * 0.14 + 7.7, seed + 401);
  const w2 = valueNoise(wx * 0.14 + 11.4, wy * 0.14 + 2.2, seed + 402);
  const rx = wx + (w1 - 0.5) * 4.2;
  const ry = wy + (w2 - 0.5) * 4.2;
  const n1 = valueNoise(rx * 0.2 + 0.6, ry * 0.2 + 2.5, seed + 403);
  const r1 = 1 - Math.abs(n1 * 2 - 1);
  const u2 = rx * 0.74 + ry * 0.67;
  const v2 = -rx * 0.67 + ry * 0.74;
  const n2 = valueNoise(u2 * 0.43 + 4.2, v2 * 0.43 + 1.4, seed + 404);
  const r2 = 1 - Math.abs(n2 * 2 - 1);
  const u3 = rx * 0.62 - ry * 0.78;
  const v3 = rx * 0.78 + ry * 0.62;
  const n3 = valueNoise(u3 * 0.88 + 8.2, v3 * 0.88 + 5.8, seed + 405);
  const r3 = 1 - Math.abs(n3 * 2 - 1);
  const u4 = rx * 0.86 + ry * 0.51;
  const v4 = -rx * 0.51 + ry * 0.86;
  const n4 = valueNoise(u4 * 1.65 + 2.4, v4 * 1.65 + 9.1, seed + 406);
  const r4 = 1 - Math.abs(n4 * 2 - 1);
  const ridge = r1 * 0.5 + r2 * 0.28 + r3 * 0.14 + r4 * 0.08;
  const crest = ridge * ridge * (0.4 + 0.6 * ridge);
  // Interior ridges rise higher, foothill shoulders stay lower and gentler.
  return env * 0.22 + ridge * (0.34 + 0.4 * env) + env * crest * 0.3;
}

/**
 * Bicubic (Catmull-Rom) elevation sample in tile-index coordinates, clamped to
 * the map. Pure world lookup: independent of the chunk being painted.
 */
function sampleWorldElevation(elev, size, fx, fy) {
  const maxI = size - 2;
  let ix = Math.floor(fx);
  let tx = fx - ix;
  if (ix < 0) { ix = 0; tx = 0; } else if (ix > maxI) { ix = maxI; tx = 1; }
  let iy = Math.floor(fy);
  let ty = fy - iy;
  if (iy < 0) { iy = 0; ty = 0; } else if (iy > maxI) { iy = maxI; ty = 1; }
  const row0 = iy - 1;
  const rows = [0, 0, 0, 0];
  const cat = (p0, p1, p2, p3, t) => p1 + 0.5 * t * (
    (p2 - p0) + t * ((2 * p0 - 5 * p1 + 4 * p2 - p3) + t * (3 * (p1 - p2) + p3 - p0))
  );
  for (let k = 0; k < 4; k += 1) {
    const yy = clamp(row0 + k, 0, size - 1) * size;
    const x0 = clamp(ix - 1, 0, size - 1);
    const x1 = clamp(ix, 0, size - 1);
    const x2 = clamp(ix + 1, 0, size - 1);
    const x3 = clamp(ix + 2, 0, size - 1);
    rows[k] = cat(elev[yy + x0], elev[yy + x1], elev[yy + x2], elev[yy + x3], tx);
  }
  return cat(rows[0], rows[1], rows[2], rows[3], ty);
}

const LAND = {
  grassDry: [158, 157, 96],
  grassLush: [98, 143, 74],
  forestDark: [50, 86, 58],
  forestLight: [68, 110, 66],
  jungleDark: [38, 98, 56],
  jungleLight: [66, 130, 66],
  mountainLow: [122, 127, 112],
  mountainMid: [144, 140, 126],
  mountainHigh: [176, 172, 162],
  desertDry: [206, 166, 104],
  desertLight: [226, 196, 134],
  snowLight: [236, 242, 248],
  snowCool: [216, 228, 240],
  beachLight: [232, 214, 162],
  beachWarm: [214, 192, 138],
  swampDark: [72, 92, 66],
  swampLight: [92, 112, 74],
  volcanicDark: [66, 58, 58],
  volcanicLight: [92, 78, 72],
};
const SAND = [224, 204, 150];
const SNOW = [238, 244, 248];
const DIRT = [184, 152, 106];
const DIRT_DARK = [150, 118, 82];
const LITTER = [154, 114, 70];

/** Per-tile land color before lighting; includes season and climate. */
export function tileLandColor(world, tx, ty, season, out) {
  const size = world.size;
  const index = ty * size + tx;
  const code = world.terrain[index];
  const elevation = world.elevation[index];
  const moisture = world.moisture[index];
  const fertility = world.fertility[index];
  const m = moisture / 255;
  const f = fertility / 100;
  let r;
  let g;
  let b;
  if (code === TERRAIN.GRASS) {
    const t = clamp(f * 0.62 + m * 0.38, 0, 1);
    r = lerp(LAND.grassDry[0], LAND.grassLush[0], t);
    g = lerp(LAND.grassDry[1], LAND.grassLush[1], t);
    b = lerp(LAND.grassDry[2], LAND.grassLush[2], t);
  } else if (code === TERRAIN.FOREST) {
    const t = clamp(0.3 + m * 0.4 + f * 0.3, 0, 1);
    r = lerp(LAND.forestDark[0], LAND.forestLight[0], t);
    g = lerp(LAND.forestDark[1], LAND.forestLight[1], t);
    b = lerp(LAND.forestDark[2], LAND.forestLight[2], t);
  } else if (code === TERRAIN.JUNGLE) {
    const t = clamp(0.35 + m * 0.65, 0, 1);
    r = lerp(LAND.jungleDark[0], LAND.jungleLight[0], t);
    g = lerp(LAND.jungleDark[1], LAND.jungleLight[1], t);
    b = lerp(LAND.jungleDark[2], LAND.jungleLight[2], t);
  } else if (code === TERRAIN.MOUNTAIN) {
    if (elevation < 150) {
      const t = clamp((elevation - 108) / 42, 0, 1);
      r = lerp(86, 104, t);
      g = lerp(104, 112, t);
      b = lerp(78, 98, t);
    } else if (elevation < 192) {
      const t = clamp((elevation - 150) / 42, 0, 1);
      r = lerp(106, 138, t);
      g = lerp(108, 132, t);
      b = lerp(98, 120, t);
    } else {
      const t = clamp((elevation - 192) / 48, 0, 1);
      r = lerp(138, 170, t);
      g = lerp(132, 162, t);
      b = lerp(120, 148, t);
    }
  } else if (code === TERRAIN.DESERT) {
    const t = clamp(0.25 + m * 0.75 + (f - 0.4) * 0.2, 0, 1);
    r = lerp(LAND.desertDry[0], LAND.desertLight[0], t);
    g = lerp(LAND.desertDry[1], LAND.desertLight[1], t);
    b = lerp(LAND.desertDry[2], LAND.desertLight[2], t);
  } else if (code === TERRAIN.SNOW) {
    const t = clamp(0.4 + m * 0.4, 0, 1);
    r = lerp(LAND.snowCool[0], LAND.snowLight[0], t);
    g = lerp(LAND.snowCool[1], LAND.snowLight[1], t);
    b = lerp(LAND.snowCool[2], LAND.snowLight[2], t);
  } else if (code === TERRAIN.BEACH) {
    const t = clamp(0.3 + m * 0.5, 0, 1);
    r = lerp(LAND.beachWarm[0], LAND.beachLight[0], t);
    g = lerp(LAND.beachWarm[1], LAND.beachLight[1], t);
    b = lerp(LAND.beachWarm[2], LAND.beachLight[2], t);
  } else if (code === TERRAIN.SWAMP) {
    const t = clamp(0.3 + m * 0.6, 0, 1);
    r = lerp(LAND.swampDark[0], LAND.swampLight[0], t);
    g = lerp(LAND.swampDark[1], LAND.swampLight[1], t);
    b = lerp(LAND.swampDark[2], LAND.swampLight[2], t);
  } else if (code === TERRAIN.VOLCANIC) {
    const t = clamp((elevation - 110) / 110, 0, 1);
    r = lerp(LAND.volcanicDark[0], LAND.volcanicLight[0], t);
    g = lerp(LAND.volcanicDark[1], LAND.volcanicLight[1], t);
    b = lerp(LAND.volcanicDark[2], LAND.volcanicLight[2], t);
  } else {
    // Water tiles supply a sandy fringe color for land blending.
    r = SAND[0];
    g = SAND[1];
    b = SAND[2];
  }
  // Cool uplands slightly, keep lowlands warm.
  const upland = clamp((elevation - 140) / 110, 0, 1);
  r -= upland * 8;
  b += upland * 10;
  // Sunlit glades inside the forest: the same noise that thins trees.
  if (code === TERRAIN.FOREST || code === TERRAIN.JUNGLE) {
    const glade = smoothstep(0.6, 0.74, gladeAt(world, tx + 0.5, ty + 0.5));
    if (glade > 0) {
      r = lerp(r, 128, glade * 0.78);
      g = lerp(g, 158, glade * 0.78);
      b = lerp(b, 86, glade * 0.78);
    }
  }
  // Seasonal tint.
  if (season === 0) {
    g += 4;
    r -= 2;
  } else if (season === 1) {
    g += 2;
    r += 1;
  } else if (season === 2) {
    r = r * 1.08 + 8;
    g = g * 1.02 + 2;
    b = b * 0.9;
  } else {
    const frost = 0.3;
    r = lerp(r, 206, frost);
    g = lerp(g, 216, frost);
    b = lerp(b, 220, frost);
  }
  out[0] = r;
  out[1] = g;
  out[2] = b;
}

/** Large-scale glades inside forests; shared by ground art and tree placement. */
export function gladeAt(world, x, y) {
  const seed = (world.seed | 0) + 211;
  const n = valueNoise(x * 0.16 + 3.7, y * 0.16 + 8.3, seed);
  const n2 = valueNoise(x * 0.41 + 1.1, y * 0.41 + 4.9, seed + 7);
  return n * 0.72 + n2 * 0.28;
}

/**
 * Dense groves and open pockets inside woodland. Shared by ground dappling
 * and tree density so sunlit openings in the canopy line up with the floor.
 */
export function groveAt(world, x, y) {
  const seed = (world.seed | 0) + 337;
  const n = valueNoise(x * 0.23 + 2.9, y * 0.23 + 6.4, seed);
  const n2 = valueNoise(x * 0.57 + 7.2, y * 0.57 + 1.8, seed + 5);
  return n * 0.7 + n2 * 0.3;
}

/** Halo tiles computed around a ground paint region (warped sampling needs 2). */
export const GROUND_FIELD_HALO = 2;
/** Terrain neighbour radius hashed into chunk signatures (halo + margin). */
export const CHUNK_SIGNATURE_MARGIN = 6;

/**
 * Farm parcel plan derived from world coordinates and the world seed, never
 * from the view or a single frame. Neighbouring tiles inside the same coarse
 * cell share furrow direction and crop, so adjacent plots merge into larger
 * organic fields instead of repeating per-tile rectangles.
 */
export function farmTileStyle(world, tx, ty) {
  const seed = (world.seed | 0) + 1601;
  const wx = tx + 0.5;
  const wy = ty + 0.5;
  const rwx = wx + (valueNoise(wx * 0.21 + 2.3, wy * 0.21 + 7.1, seed + 11) - 0.5) * 1.5;
  const rwy = wy + (valueNoise(wx * 0.21 + 8.6, wy * 0.21 + 1.4, seed + 12) - 0.5) * 1.5;
  const rcx = Math.floor(rwx / 3.9);
  const rcy = Math.floor(rwy / 3.9);
  const rotHash = hash2(rcx + 17, rcy - 9, seed + 13);
  const rot = rotHash < 0.25 ? 0 : rotHash < 0.5 ? 1 : rotHash < 0.75 ? 2 : 3;
  const cwx = wx + (valueNoise(wx * 0.29 + 5.3, wy * 0.29 + 1.9, seed + 21) - 0.5) * 1.1;
  const cwy = wy + (valueNoise(wx * 0.29 + 3.1, wy * 0.29 + 9.7, seed + 22) - 0.5) * 1.1;
  const ccx = Math.floor(cwx / 2.65);
  const ccy = Math.floor(cwy / 2.65);
  const cropHash = hash2(ccx - 31, ccy + 47, seed + 23);
  const crop = cropHash < 0.30 ? 0 : cropHash < 0.57 ? 1 : cropHash < 0.80 ? 2 : 3;
  const tone = Math.floor(hash2(ccx + 5, ccy + 3, seed + 29) * 4);
  const variation = hash2(ccx + 11, ccy + 7, seed + 31);
  return { rot, crop, tone, variation };
}

/** Furrow direction for each rotation: rows run along (cos, sin). */
export const FARM_ROTATIONS = Object.freeze([
  { angle: 0, sin: 0, cos: 1, phase: 0.4 },
  { angle: Math.PI / 2, sin: 1, cos: 0, phase: 1.1 },
  { angle: 0.52, sin: Math.sin(0.52), cos: Math.cos(0.52), phase: 2.3 },
  { angle: -0.52, sin: Math.sin(-0.52), cos: Math.cos(-0.52), phase: 0.8 },
]);

/**
 * Seasonal crop palettes shared by the near ground painter and the far
 * structure overlay. Each entry mixes tilled soil with crop crest / tip tones.
 */
export const FARM_PALETTES = Object.freeze([
  // Spring: fresh greens, flowering clover and partly ploughed earth.
  Object.freeze([
    { soil: [96, 70, 48], crest: [146, 184, 82], tip: [190, 210, 106], freq: 7.2, coverage: 0.86, clump: 0.24 },
    { soil: [84, 62, 44], crest: [84, 142, 70], tip: [132, 178, 86], freq: 5.4, coverage: 0.78, clump: 0.58 },
    { soil: [134, 98, 66], crest: [146, 112, 76], tip: [172, 166, 104], freq: 4.4, coverage: 0.36, clump: 0.16 },
    { soil: [100, 74, 50], crest: [160, 188, 92], tip: [234, 220, 132], freq: 6.2, coverage: 0.82, clump: 0.42 },
  ]),
  // Summer: ripening grain, deep leafy rows, warm ploughed soil.
  Object.freeze([
    { soil: [98, 72, 46], crest: [168, 188, 86], tip: [214, 206, 106], freq: 7.2, coverage: 0.88, clump: 0.24 },
    { soil: [82, 62, 42], crest: [70, 136, 66], tip: [118, 172, 80], freq: 5.4, coverage: 0.80, clump: 0.60 },
    { soil: [138, 100, 66], crest: [156, 122, 82], tip: [146, 172, 92], freq: 4.4, coverage: 0.40, clump: 0.18 },
    { soil: [102, 76, 48], crest: [178, 190, 92], tip: [244, 222, 126], freq: 6.2, coverage: 0.84, clump: 0.44 },
  ]),
  // Autumn: golden stubble, olive brassica, dry ploughed earth.
  Object.freeze([
    { soil: [108, 78, 50], crest: [208, 168, 74], tip: [242, 210, 120], freq: 7.2, coverage: 0.86, clump: 0.22 },
    { soil: [94, 70, 46], crest: [128, 140, 74], tip: [170, 168, 90], freq: 5.4, coverage: 0.78, clump: 0.52 },
    { soil: [142, 102, 66], crest: [168, 128, 84], tip: [198, 174, 114], freq: 4.4, coverage: 0.38, clump: 0.16 },
    { soil: [104, 76, 48], crest: [196, 158, 80], tip: [236, 206, 132], freq: 6.2, coverage: 0.80, clump: 0.38 },
  ]),
  // Winter: pale stubble, frost on furrow troughs and fallow earth.
  Object.freeze([
    { soil: [102, 88, 72], crest: [166, 152, 124], tip: [224, 224, 216], freq: 7.2, coverage: 0.80, clump: 0.20 },
    { soil: [88, 80, 68], crest: [104, 118, 96], tip: [152, 160, 134], freq: 5.4, coverage: 0.70, clump: 0.46 },
    { soil: [128, 110, 92], crest: [146, 128, 106], tip: [206, 208, 202], freq: 4.4, coverage: 0.36, clump: 0.16 },
    { soil: [104, 92, 76], crest: [162, 154, 132], tip: [228, 228, 220], freq: 6.2, coverage: 0.76, clump: 0.34 },
  ]),
]);

export function farmCropPalette(crop, season) {
  return FARM_PALETTES[clamp(season | 0, 0, 3)][clamp(crop | 0, 0, 3)];
}

function tileWaterColor(world, tx, ty, season, out) {
  const index = ty * world.size + tx;
  const code = world.terrain[index];
  const temperature = world.temperature[index];
  const cold = temperature < 80;
  if (code === TERRAIN.RIVER) {
    out[0] = 62;
    out[1] = 138;
    out[2] = 160;
  } else if (code === TERRAIN.SHALLOW) {
    out[0] = 48;
    out[1] = 124;
    out[2] = 146;
  } else {
    out[0] = 22;
    out[1] = 62;
    out[2] = 98;
  }
  if (cold) {
    out[0] *= 0.86;
    out[1] *= 0.94;
    out[2] *= 1.02;
  }
  if (season === 3) {
    out[0] *= 0.9;
    out[1] *= 0.96;
  }
}

/**
 * Tiles owned by a finished farm's 3x3 smallholding. Water, roads (except
 * the farmhouse tile itself), tiles already claimed by another farm and
 * neighboring buildings stay clear. Shared by near ground paint and the far
 * structure overlay so both preserve the same shoreline/road boundaries.
 */
export function farmPlotTiles(world, building, claimed = null, buildings = world.buildings) {
  const out = [];
  if (!building || building.type !== 'farm' || !building.complete || building.ruined) return out;
  const size = world.size;
  for (let dy = -1; dy <= 1; dy += 1) {
    for (let dx = -1; dx <= 1; dx += 1) {
      const tx = building.x + dx;
      const ty = building.y + dy;
      if (tx < 0 || ty < 0 || tx >= size || ty >= size) continue;
      const index = ty * size + tx;
      if (!isLandCode(world.terrain[index])) continue;
      if (claimed && claimed.has(index)) continue;
      const otherBuilding = (buildings || []).some((other) => other !== building && other.x === tx && other.y === ty);
      if (otherBuilding) continue;
      const isRoad = world.roads[index] && !(tx === building.x && ty === building.y);
      if (isRoad) continue;
      out.push({ tx, ty, index, corner: Math.abs(dx) === 1 && Math.abs(dy) === 1 });
    }
  }
  return out;
}

/**
 * Stable hash of the world state that can change active farm plots or the
 * clearing/tree layout around them: terrain/road edits, building placement or
 * removal, and farm complete/ruined transitions (which do not always bump the
 * simulation revisions). Renderer caches include this without mutating world
 * revisions or save data.
 */
export function farmStateSignature(world) {
  let h = 2166136261;
  const mix = (v) => {
    h ^= v | 0;
    h = Math.imul(h, 16777619);
  };
  mix(world.seed | 0);
  mix(world.size);
  mix(world.revision?.terrain ?? 0);
  mix(world.revision?.structures ?? 0);
  const buildings = world.buildings || [];
  mix(buildings.length);
  for (let i = 0; i < buildings.length; i += 1) {
    const b = buildings[i];
    mix(b.id);
    mix(b.x);
    mix(b.y);
    const type = b.type || '';
    for (let k = 0; k < type.length; k += 1) mix(type.charCodeAt(k));
    mix((b.complete ? 1 : 0) | (b.ruined ? 2 : 0));
  }
  const settlements = world.settlements || [];
  for (let i = 0; i < settlements.length; i += 1) {
    const st = settlements[i];
    mix(st.id);
    mix(st.alive ? 1 : 0);
  }
  return `${h >>> 0}`;
}

export const FARM_SIDE_SAME = 0;
export const FARM_SIDE_PARCEL = 1;
export const FARM_SIDE_OUTSIDE = 2;
export const FARM_SIDE_ROAD = 3;

const farmLayoutCache = new WeakMap();

/**
 * Shared active-farm layout: the exact farmPlotTiles result for every
 * completed, non-ruined farm in building order (including the claimed-tile
 * rule across neighbouring farms) plus each tile's world-anchored parcel
 * style. Near ground fields, far structure painting, the clearing index and
 * tree placement all consume this one cache. It is rebuilt only when the
 * world farm-state signature changes, never every frame or per chunk.
 */
export function activeFarmLayout(world) {
  const key = farmStateSignature(world);
  const cached = farmLayoutCache.get(world);
  if (cached && cached.key === key) return cached;
  const claimed = new Set();
  const tiles = new Map();
  const byBuilding = new Map();
  const buildings = world.buildings || [];
  for (const building of buildings) {
    if (!building || building.type !== 'farm' || !building.complete || building.ruined) continue;
    const list = farmPlotTiles(world, building, claimed, buildings);
    const styled = [];
    for (const tile of list) {
      claimed.add(tile.index);
      const style = farmTileStyle(world, tile.tx, tile.ty);
      const info = {
        tx: tile.tx, ty: tile.ty, index: tile.index, corner: tile.corner,
        ownerId: building.id, rot: style.rot, crop: style.crop, tone: style.tone, variation: style.variation,
      };
      tiles.set(tile.index, info);
      styled.push(info);
    }
    byBuilding.set(building.id, styled);
  }
  const layout = { key, tiles, byBuilding, claimed };
  farmLayoutCache.set(world, layout);
  return layout;
}

/** Shared four-side boundary classification used by near and far farm art. */
export function farmSideKind(world, layout, tile, ntx, nty) {
  if (ntx < 0 || nty < 0 || ntx >= world.size || nty >= world.size) return FARM_SIDE_OUTSIDE;
  const neighbor = layout.tiles.get(nty * world.size + ntx);
  if (neighbor) {
    return neighbor.rot === tile.rot && neighbor.crop === tile.crop && neighbor.tone === tile.tone
      ? FARM_SIDE_SAME : FARM_SIDE_PARCEL;
  }
  if (world.roads[nty * world.size + ntx]) return FARM_SIDE_ROAD;
  return FARM_SIDE_OUTSIDE;
}

// Last computed global rock elevation range per world object. Keyed by the
// terrain revision so one scan per terrain change feeds palette, relief height
// field and chunk cache validity without per-frame full-world traversals.
const rockRangeCache = new WeakMap();

/** Robust 5th/95th percentile rock elevation range shared by palette + relief. */
export function rockElevationRange(world) {
  const key = `${world.seed | 0}|${world.seedText || ''}|${world.size}|${world.revision?.terrain ?? 0}`;
  const cached = rockRangeCache.get(world);
  if (cached && cached.key === key) return cached.range;
  const size = world.size;
  let mMin = 255;
  let mMax = 0;
  let mCount = 0;
  const elevHist = new Uint32Array(256);
  for (let i = 0; i < size * size; i += 1) {
    const code = world.terrain[i];
    if (code !== TERRAIN.MOUNTAIN && code !== TERRAIN.VOLCANIC) continue;
    elevHist[world.elevation[i]] += 1;
    mCount += 1;
  }
  if (mCount) {
    const loTarget = Math.max(1, Math.ceil(mCount * 0.05));
    const hiTarget = Math.max(1, Math.ceil(mCount * 0.95));
    let acc = 0;
    let gotMin = false;
    let hi = 255;
    for (let e = 0; e < 256; e += 1) {
      acc += elevHist[e];
      if (!gotMin && acc >= loTarget) { mMin = e; gotMin = true; }
      if (acc >= hiTarget) { hi = e; break; }
    }
    mMax = Math.max(mMin + 8, hi);
  } else {
    mMin = 140;
    mMax = 220;
  }
  const range = { mMin, mSpan: Math.max(12, mMax - mMin) };
  rockRangeCache.set(world, { key, range });
  return range;
}

/**
 * Builds the per-tile field grids for a rectangle of tiles (plus halo).
 * Exposed for tests and renderer chunk painting.
 */
export function computeGroundFields(world, x0, y0, tilesW, tilesH, halo, season, includeStructures = true) {
  const size = world.size;
  const ox = x0 - halo;
  const oy = y0 - halo;
  const w = tilesW + halo * 2;
  const h = tilesH + halo * 2;
  const count = w * h;
  const F = {
    ox, oy, w, h, season,
    land: new Float32Array(count),
    lr: new Float32Array(count), lg: new Float32Array(count), lb: new Float32Array(count),
    wr: new Float32Array(count), wg: new Float32Array(count), wb: new Float32Array(count),
    light: new Float32Array(count),
    shore: new Float32Array(count),
    dirt: new Float32Array(count),
    farm: new Float32Array(count),
    clear: new Float32Array(count),
    forest: new Float32Array(count),
    snow: new Float32Array(count),
    depth: new Float32Array(count),
    rock: new Float32Array(count),
    alt: new Float32Array(count),
    volc: new Float32Array(count),
    // Phase-3 fields: continuous coast/river/forest/farm inputs.
    river: new Float32Array(count),
    deep: new Float32Array(count),
    shallow: new Float32Array(count),
    seaDist: new Float32Array(count),
    beach: new Float32Array(count),
    wood: new Float32Array(count),
    grass: new Float32Array(count),
    grove: new Float32Array(count),
    farmRot: new Uint8Array(count),
    farmCrop: new Uint8Array(count),
    farmTone: new Uint8Array(count),
    farmVar: new Uint8Array(count),
    farmSides: new Uint8Array(count),
  };
  // Normalise mountain elevation across the world (cached per terrain
  // revision) so palette, relief shading and chunk cache validity share one
  // robust 5th/95th percentile basis.
  const { mMin, mSpan } = rockElevationRange(world);
  const rgb = [0, 0, 0];
  const wrgb = [0, 0, 0];
  for (let gy = 0; gy < h; gy += 1) {
    const ty = oy + gy;
    for (let gx = 0; gx < w; gx += 1) {
      const tx = ox + gx;
      const o = gy * w + gx;
      F.light[o] = 0.5;
      if (tx < 0 || ty < 0 || tx >= size || ty >= size) {
        F.wr[o] = 20; F.wg[o] = 62; F.wb[o] = 96;
        F.lr[o] = SAND[0]; F.lg[o] = SAND[1]; F.lb[o] = SAND[2];
        F.depth[o] = 1;
        F.deep[o] = 1;
        F.seaDist[o] = 5;
        continue;
      }
      const index = ty * size + tx;
      const code = world.terrain[index];
      const water = isWaterCode(code);
      tileLandColor(world, tx, ty, season, rgb);
      F.lr[o] = rgb[0]; F.lg[o] = rgb[1]; F.lb[o] = rgb[2];
      tileWaterColor(world, tx, ty, season, wrgb);
      F.wr[o] = wrgb[0]; F.wg[o] = wrgb[1]; F.wb[o] = wrgb[2];
      if (!water) {
        F.land[o] = 1;
        const forestHere = isForestCode(code);
        const gladeF = forestHere ? smoothstep(0.6, 0.74, gladeAt(world, tx + 0.5, ty + 0.5)) : 0;
        F.forest[o] = forestHere ? 1 - gladeF * 0.8 : 0;
        F.wood[o] = forestHere ? 1 : 0;
        F.grass[o] = code === TERRAIN.GRASS ? 1 : 0;
        F.beach[o] = code === TERRAIN.BEACH ? 1 : 0;
        F.grove[o] = groveAt(world, tx + 0.5, ty + 0.5);
        F.rock[o] = code === TERRAIN.MOUNTAIN || code === TERRAIN.VOLCANIC ? 1 : 0;
        // Neighbor water turns the tile edge sandy and sets the ocean depth.
        let waterNeighbors = 0;
        for (let dy = -1; dy <= 1; dy += 1) {
          for (let dx = -1; dx <= 1; dx += 1) {
            if (!dx && !dy) continue;
            const nx = tx + dx;
            const ny = ty + dy;
            if (nx < 0 || ny < 0 || nx >= size || ny >= size) continue;
            const nc = world.terrain[ny * size + nx];
            if (isWaterCode(nc)) waterNeighbors += 1;
          }
        }
        F.shore[o] = code === TERRAIN.BEACH ? 1 : waterNeighbors > 0 ? 0.62 : 0;
        if (F.rock[o]) {
          const e = world.elevation[index];
          F.alt[o] = clamp((e - mMin) / mSpan, 0, 1);
          F.volc[o] = code === TERRAIN.VOLCANIC ? 1 : 0;
          const cold = clamp((170 - world.temperature[index]) / 90, 0, 1);
          // F.snow carries the snowline altitude threshold for rock tiles.
          F.snow[o] = F.volc[o] ? 1 : clamp(0.72 - cold * 0.22, 0.42, 0.74);
        } else {
          F.snow[o] = 1;
        }
      } else {
        F.river[o] = code === TERRAIN.RIVER ? 1 : 0;
        F.deep[o] = code === TERRAIN.DEEP_OCEAN ? 1 : 0;
        F.shallow[o] = code === TERRAIN.SHALLOW ? 1 : 0;
        // Distance in tiles to nearest land. The 4-tile radius feeds the smooth
        // offshore depth gradient (deep water is saturated beyond it) and plus
        // the 2-tile field halo equals CHUNK_SIGNATURE_MARGIN so cached chunks
        // stay exact when the coast changes.
        let nearest = 4;
        let nearestLand = 5;
        for (let dy = -4; dy <= 4; dy += 1) {
          for (let dx = -4; dx <= 4; dx += 1) {
            if (!dx && !dy) continue;
            const nx = tx + dx;
            const ny = ty + dy;
            if (nx < 0 || ny < 0 || nx >= size || ny >= size) continue;
            const nc = world.terrain[ny * size + nx];
            if (isLandCode(nc)) {
              const d = Math.sqrt(dx * dx + dy * dy);
              if (d < nearestLand) nearestLand = d;
              if (d < nearest) nearest = d;
            }
          }
        }
        F.seaDist[o] = Math.min(5, nearestLand);
        const deep = code === TERRAIN.DEEP_OCEAN ? 1 : code === TERRAIN.SHALLOW ? 0.55 : 0;
        F.depth[o] = Math.min(1, (nearest - 0.45) / 2.5) * (0.35 + deep * 0.65);
        if (code === TERRAIN.RIVER) F.depth[o] = 0.18;
      }
    }
  }
  // Soften the rock boundary into a rounded 3-tap falloff and let foothills
  // spread the highest adjacent altitude a little into neighboring land tiles.
  {
    const rawRock = F.rock.slice();
    const tmp = new Float32Array(count);
    for (let gy = 0; gy < h; gy += 1) {
      const row = gy * w;
      for (let gx = 0; gx < w; gx += 1) {
        const o = row + gx;
        const left = gx > 0 ? rawRock[o - 1] : rawRock[o];
        const right = gx < w - 1 ? rawRock[o + 1] : rawRock[o];
        tmp[o] = left * 0.25 + rawRock[o] * 0.5 + right * 0.25;
      }
    }
    for (let gy = 0; gy < h; gy += 1) {
      const row = gy * w;
      for (let gx = 0; gx < w; gx += 1) {
        const o = row + gx;
        const up = gy > 0 ? tmp[o - w] : tmp[o];
        const down = gy < h - 1 ? tmp[o + w] : tmp[o];
        F.rock[o] = up * 0.25 + tmp[o] * 0.5 + down * 0.25;
      }
    }
    let curAlt = F.alt.slice();
    for (let pass = 0; pass < 2; pass += 1) {
      const nextAlt = curAlt.slice();
      for (let gy = 0; gy < h; gy += 1) {
        const row = gy * w;
        for (let gx = 0; gx < w; gx += 1) {
          const o = row + gx;
          if (rawRock[o]) continue;
          let sum = 0;
          let n = 0;
          if (gx > 0) { sum += curAlt[o - 1]; n += 1; }
          if (gx < w - 1) { sum += curAlt[o + 1]; n += 1; }
          if (gy > 0) { sum += curAlt[o - w]; n += 1; }
          if (gy < h - 1) { sum += curAlt[o + w]; n += 1; }
          if (n) {
            const spread = (sum / n) * 0.74;
            if (spread > nextAlt[o]) nextAlt[o] = spread;
          }
        }
      }
      curAlt = nextAlt;
    }
    F.alt = curAlt;
  }
  // Hillshade light field from elevation (smoothed a little across 3x3 tiles).
  for (let gy = 0; gy < h; gy += 1) {
    const ty = oy + gy;
    for (let gx = 0; gx < w; gx += 1) {
      const tx = ox + gx;
      const o = gy * w + gx;
      if (!F.land[o]) continue;
      const sample = (nx, ny) => {
        if (nx < 0 || ny < 0 || nx >= size || ny >= size) return OCEAN_LEVEL - 10;
        const ni = ny * size + nx;
        const c = world.terrain[ni];
        return isWaterCode(c) ? OCEAN_LEVEL - 10 : world.elevation[ni];
      };
      const hs = hillshade(sample(tx - 1, ty), sample(tx + 1, ty), sample(tx, ty - 1), sample(tx, ty + 1));
      F.light[o] = hs;
    }
  }
  {
    const tmp = F.light.slice();
    for (let gy = 1; gy < h - 1; gy += 1) {
      for (let gx = 1; gx < w - 1; gx += 1) {
        const o = gy * w + gx;
        if (!F.land[o]) continue;
        F.light[o] = tmp[o] * 0.4
          + (tmp[o - 1] + tmp[o + 1] + tmp[o - w] + tmp[o + w]) * 0.11
          + (tmp[o - w - 1] + tmp[o - w + 1] + tmp[o + w - 1] + tmp[o + w + 1]) * 0.04;
      }
    }
  }
  if (!includeStructures) return F;
  // Structure fields: yards, roads, farm plots and clearings.
  const bx0 = x0 - 4;
  const by0 = y0 - 4;
  const bx1 = x0 + tilesW + 4;
  const by1 = y0 + tilesH + 4;
  const localBuildings = [];
  const buildingTiles = new Set();
  for (const building of world.buildings) {
    if (building.x < bx0 || building.y < by0 || building.x > bx1 || building.y > by1) continue;
    localBuildings.push(building);
    buildingTiles.add(building.y * size + building.x);
  }
  // Roads: smooth falloff from nearby road tiles (no tile-square stamping).
  // Road tiles occupied by building footprints are driveways under roofs, not
  // street segments; skipping them prevents box-loop halos around blocks.
  for (let gy = 0; gy < h; gy += 1) {
    const ty = oy + gy;
    for (let gx = 0; gx < w; gx += 1) {
      const tx = ox + gx;
      const o = gy * w + gx;
      if (!F.land[o]) continue;
      let roadDirt = 0;
      for (let dy = -2; dy <= 2; dy += 1) {
        const ny = ty + dy;
        if (ny < 0 || ny >= size) continue;
        for (let dx = -2; dx <= 2; dx += 1) {
          const nx = tx + dx;
          if (nx < 0 || nx >= size) continue;
          if (!world.roads[ny * size + nx]) continue;
          if (buildingTiles.has(ny * size + nx)) continue;
          const d = Math.hypot(dx, dy);
          const v = clamp(1.28 - d * 0.62, 0, 1);
          if (v > roadDirt) roadDirt = v;
        }
      }
      if (roadDirt > 0) {
        // Clearing keeps trees off the road; the visible road ribbon itself is
        // painted as crisp segmented art on each ground chunk / far overlay.
        const c = Math.min(1, roadDirt * 1.04);
        if (c > F.clear[o]) F.clear[o] = c;
        const shoulder = Math.min(0.24, roadDirt * 0.26);
        if (shoulder > F.dirt[o]) F.dirt[o] = shoulder;
      }
    }
  }
  // Buildings stamp yards, dirt and clearings. Active farm tiles and parcel
  // styles come from the shared world layout, so neighbouring farms and the
  // far overlay agree on ownership and boundaries.
  const layout = activeFarmLayout(world);
  for (const building of localBuildings) {
    const isFarm = building.type === 'farm' && building.complete && !building.ruined;
    const farmSet = new Map();
    if (isFarm) {
      for (const tile of layout.byBuilding.get(building.id) || []) {
        farmSet.set(tile.index, tile.corner ? 0.68 : 1);
        const sgx = tile.tx - ox;
        const sgy = tile.ty - oy;
        if (sgx >= 0 && sgy >= 0 && sgx < w && sgy < h) {
          const so = sgy * w + sgx;
          F.farmRot[so] = tile.rot;
          F.farmCrop[so] = tile.crop;
          F.farmTone[so] = tile.tone;
          F.farmVar[so] = Math.round(tile.variation * 255);
        }
      }
    }
    const cx = building.x + 0.5;
    const cy = building.y + 0.5;
    for (let gy = 0; gy < h; gy += 1) {
      const ty = oy + gy;
      if (ty < Math.floor(cy - 2.6) || ty > Math.floor(cy + 2.6)) continue;
      for (let gx = 0; gx < w; gx += 1) {
        const tx = ox + gx;
        if (tx < Math.floor(cx - 2.6) || tx > Math.floor(cx + 2.6)) continue;
        const o = gy * w + gx;
        if (!F.land[o] || F.farm[o] > 0) continue;
        const d = Math.hypot(tx + 0.5 - cx, ty + 0.5 - cy);
        const farmValue = farmSet.get(ty * size + tx);
        if (farmValue != null) {
          // A finished farm owns a 3x3 smallholding plot around its farmhouse,
          // keeping roads, water and neighboring buildings clear.
          F.farm[o] = farmValue;
          F.clear[o] = Math.max(F.clear[o], 0.92);
          continue;
        }
        const clearV = clamp(1 - (d - 0.35) / 1.45, 0, 1);
        if (clearV > F.clear[o]) F.clear[o] = clearV;
        // Packed earth yard, strongest on the south (entrance) side.
        const southBias = ty + 0.5 >= cy ? 1 : 0.72;
        const dirtV = clamp(1 - (d - 0.45) / 0.82, 0, 1) * 0.92 * southBias;
        if (dirtV > F.dirt[o]) F.dirt[o] = dirtV;
      }
    }
  }
  // Settlement yards.
  for (const settlement of world.settlements) {
    if (!settlement.alive) continue;
    if (settlement.x < bx0 || settlement.y < by0 || settlement.x > bx1 || settlement.y > by1) continue;
    for (let gy = 0; gy < h; gy += 1) {
      const ty = oy + gy;
      if (ty < Math.floor(settlement.y - 4) || ty > Math.floor(settlement.y + 4)) continue;
      for (let gx = 0; gx < w; gx += 1) {
        const tx = ox + gx;
        if (tx < Math.floor(settlement.x - 4) || tx > Math.floor(settlement.x + 4)) continue;
        const o = gy * w + gx;
        if (!F.land[o] || F.farm[o] > 0) continue;
        const d = Math.hypot(tx + 0.5 - settlement.x, ty + 0.5 - settlement.y);
        const clearV = clamp(1 - d / 3.7, 0, 1);
        if (clearV > F.clear[o]) F.clear[o] = clearV;
        const yard = clamp(1 - d / 1.9, 0, 1);
        const dirtV = yard * 0.55;
        if (dirtV > F.dirt[o]) F.dirt[o] = dirtV;
      }
    }
  }
  // Cheap flags so ground painting skips structure/farm work in wild chunks.
  let hasFarm = false;
  let hasDirt = false;
  let hasClear = false;
  for (let i = 0; i < count; i += 1) {
    if (F.farm[i] > 0.02) hasFarm = true;
    if (F.dirt[i] > 0.014) hasDirt = true;
    if (F.clear[i] > 0.04) hasClear = true;
  }
  F.hasFarm = hasFarm;
  F.hasDirt = hasDirt;
  F.hasClear = hasClear;
  // Precompute each farm tile's four border relations (0 same parcel,
  // 1 other parcel, 2 open edge, 3 road) using the shared layout classifier.
  for (let gy = 0; gy < h; gy += 1) {
    const ty = oy + gy;
    for (let gx = 0; gx < w; gx += 1) {
      const o = gy * w + gx;
      if (F.farm[o] <= 0.1) continue;
      const tx = ox + gx;
      const tile = layout.tiles.get(ty * size + tx);
      if (!tile) continue;
      F.farmSides[o] = farmSideKind(world, layout, tile, tx - 1, ty)
        | (farmSideKind(world, layout, tile, tx + 1, ty) << 2)
        | (farmSideKind(world, layout, tile, tx, ty - 1) << 4)
        | (farmSideKind(world, layout, tile, tx, ty + 1) << 6);
    }
  }
  return F;
}

/**
 * Road network geometry in tile-centre coordinates. 4-connected paths form
 * straight lines, corners and crossings by sharing tile-centre nodes; the
 * rightmost column never links to the next row.
 */
export function collectRoadNetwork(world, minX = 0, minY = 0, maxX = world.size - 1, maxY = world.size - 1) {
  const size = world.size;
  const segments = [];
  const nodes = [];
  const x0 = Math.max(0, minX);
  const y0 = Math.max(0, minY);
  const x1 = Math.min(size - 1, maxX);
  const y1 = Math.min(size - 1, maxY);
  // Building footprint tiles are driveways hidden under roofs; ignoring them
  // here (and in ground dirt) keeps streets from forming box-shaped loops.
  const buildingTiles = new Set();
  for (const building of world.buildings || []) {
    if (building.x < 0 || building.y < 0 || building.x >= size || building.y >= size) continue;
    buildingTiles.add(building.y * size + building.x);
  }
  const hasRoad = (tx, ty) => {
    if (tx < 0 || ty < 0 || tx >= size || ty >= size) return false;
    const idx = ty * size + tx;
    return Boolean(world.roads[idx]) && !buildingTiles.has(idx);
  };
  for (let ty = y0; ty <= y1; ty += 1) {
    for (let tx = x0; tx <= x1; tx += 1) {
      if (!hasRoad(tx, ty)) continue;
      nodes.push({ tx, ty, x: tx + 0.5, y: ty + 0.5 });
      if (hasRoad(tx + 1, ty)) {
        segments.push({ x1: tx + 0.5, y1: ty + 0.5, x2: tx + 1.5, y2: ty + 0.5, horizontal: true });
      }
      if (hasRoad(tx, ty + 1)) {
        segments.push({ x1: tx + 0.5, y1: ty + 0.5, x2: tx + 0.5, y2: ty + 1.5, horizontal: false });
      }
    }
  }
  return { nodes, segments };
}

/**
 * Paints a rectangle of ground pixels. Pure: returns RGBA bytes.
 * `x0, y0` are integer tile coordinates; output covers `tilesW x tilesH`
 * tiles at `scale` pixels per tile.
 */
export function paintGroundImageData(world, options) {
  const {
    x0 = 0, y0 = 0, tilesW = 1, tilesH = 1, scale = GROUND_SCALE,
    season = 0, detail = true, includeStructures = true,
  } = options;
  const HALO = GROUND_FIELD_HALO;
  const F = computeGroundFields(world, x0, y0, tilesW, tilesH, HALO, season, includeStructures);
  const outW = Math.round(tilesW * scale);
  const outH = Math.round(tilesH * scale);
  const data = new Uint8ClampedArray(outW * outH * 4);
  const seed = world.seed | 0;
  const fw = F.w;
  const fh = F.h;
  const invScale = 1 / scale;
  const {
    land, lr, lg, lb, wr, wg, wb, light, farm, clear, forest, snow, rock, alt, volc,
    river, deep, shallow, seaDist, beach, wood, grass, grove,
    farmRot, farmCrop, farmTone, farmVar, farmSides,
  } = F;
  const maxI = fw - 2;
  const maxJ = fh - 2;
  const lx0 = F.ox;
  const ly0 = F.oy;

  // ---- Connected mountain relief height field ----------------------------
  // World-anchored ridged height field evaluated on an absolute-pixel lattice
  // and expanded into a padded per-pixel buffer. Slope lighting, curvature,
  // snowline and cast shadows therefore depend only on world coordinates:
  // neighbouring chunks and the far map agree exactly at their seams.
  let mtn = null;
  {
    let rtx0 = 1e9;
    let rty0 = 1e9;
    let rtx1 = -1e9;
    let rty1 = -1e9;
    let hasRock = false;
    for (let gy = 0; gy < fh; gy += 1) {
      const row = gy * fw;
      for (let gx = 0; gx < fw; gx += 1) {
        if (F.rock[row + gx] <= 0.004) continue;
        hasRock = true;
        const tx = F.ox + gx;
        const ty = F.oy + gy;
        if (tx < rtx0) rtx0 = tx;
        if (tx > rtx1) rtx1 = tx;
        if (ty < rty0) rty0 = ty;
        if (ty > rty1) rty1 = ty;
      }
    }
    if (hasRock) {
      const bx0 = clamp(Math.floor((rtx0 - 1 - x0) * scale), 0, outW);
      const bx1 = clamp(Math.ceil((rtx1 + 2 - x0) * scale), 0, outW);
      const by0 = clamp(Math.floor((rty0 - 1 - y0) * scale), 0, outH);
      const by1 = clamp(Math.ceil((rty1 + 2 - y0) * scale), 0, outH);
      if (bx1 > bx0 && by1 > by0) {
        const STEP = scale >= 20 ? 2 : 3;
        const padInt = Math.ceil(MOUNTAIN_RELIEF.shadowLength * 1.3 * scale) + STEP * 2 + 10;
        const wpx0 = x0 * scale;
        const wpy0 = y0 * scale;
        const absX0 = Math.floor((wpx0 + bx0 - padInt) / STEP) * STEP;
        const absY0 = Math.floor((wpy0 + by0 - padInt) / STEP) * STEP;
        const absX1 = Math.ceil((wpx0 + bx1 + padInt) / STEP) * STEP;
        const absY1 = Math.ceil((wpy0 + by1 + padInt) / STEP) * STEP;
        const gw = Math.floor((absX1 - absX0) / STEP) + 1;
        const gh = Math.floor((absY1 - absY0) / STEP) + 1;
        const hGrid = new Float32Array(gw * gh);
        const worldSize = world.size;
        const elev = world.elevation;
        const invScaleM = 1 / scale;
        const range = rockElevationRange(world);
        const rMin = range.mMin;
        const rSpan = range.mSpan;
        for (let gy = 0; gy < gh; gy += 1) {
          const wy = (absY0 + gy * STEP) * invScaleM;
          const fy = wy - 0.5;
          const row = gy * gw;
          for (let gx = 0; gx < gw; gx += 1) {
            const wx = (absX0 + gx * STEP) * invScaleM;
            const e = sampleWorldElevation(elev, worldSize, wx - 0.5, fy);
            const altV = clamp((e - rMin) / rSpan, 0, 1);
            hGrid[row + gx] = rockHeightAt(wx, wy, altV, seed);
          }
        }
        const bw = (bx1 - bx0) + padInt * 2;
        const bh = (by1 - by0) + padInt * 2;
        const hBuf = new Float32Array(bw * bh);
        const invStep = 1 / STEP;
        const colI = new Int32Array(bw);
        const colT = new Float32Array(bw);
        for (let i = 0; i < bw; i += 1) {
          const X = wpx0 + (bx0 - padInt + i) + 0.5;
          const f = (X - absX0) * invStep;
          let i0 = Math.floor(f);
          let t = f - i0;
          if (i0 < 0) { i0 = 0; t = 0; } else if (i0 > gw - 2) { i0 = gw - 2; t = 1; }
          colI[i] = i0;
          colT[i] = t;
        }
        const rowI = new Int32Array(bh);
        const rowT = new Float32Array(bh);
        for (let j = 0; j < bh; j += 1) {
          const Y = wpy0 + (by0 - padInt + j) + 0.5;
          const f = (Y - absY0) * invStep;
          let j0 = Math.floor(f);
          let t = f - j0;
          if (j0 < 0) { j0 = 0; t = 0; } else if (j0 > gh - 2) { j0 = gh - 2; t = 1; }
          rowI[j] = j0;
          rowT[j] = t;
        }
        for (let j = 0; j < bh; j += 1) {
          const j0 = rowI[j];
          const yt = rowT[j];
          const r0 = j0 * gw;
          const r1 = r0 + gw;
          const outRow = j * bw;
          for (let i = 0; i < bw; i += 1) {
            const i0 = colI[i];
            const xt = colT[i];
            const top = hGrid[r0 + i0] + (hGrid[r0 + i0 + 1] - hGrid[r0 + i0]) * xt;
            const bot = hGrid[r1 + i0] + (hGrid[r1 + i0 + 1] - hGrid[r1 + i0]) * xt;
            hBuf[outRow + i] = top + (bot - top) * yt;
          }
        }
        mtn = { hBuf, bw, bh, pad: padInt, bx0, by0, bx1, by1 };
      }
    }
  }

  const patchNoise = createNoiseLattice(outW, outH, x0, y0, invScale, 1.15, 11.3, 4.7, seed + 11);
  const detailNoise = createNoiseLattice(outW, outH, x0, y0, invScale, 4.6, 2.1, 8.4, seed + 23);
  const formNoiseA = createNoiseLattice(outW, outH, x0, y0, invScale, 0.27, 3.3, 7.1, seed + 61);
  const formNoiseB = createNoiseLattice(outW, outH, x0, y0, invScale, 0.31, 11.4, 2.9, seed + 62);
  const midNoise = createNoiseLattice(outW, outH, x0, y0, invScale, 0.78, 5.2, 6.6, seed + 67);

  const size = world.size;
  const terrain = world.terrain;
  // Connected diagonal water segments keyed by tile corner: 1 = TL-BR water
  // pair, 2 = TR-BL pair, 0 otherwise. Corners span one extra ring beyond the
  // four corners of each warped cell because a segment's capsule (and bank
  // wobble) can still reach across a cell boundary; cellMasks lists every
  // potentially contributing corner per integer cell so contributions fade
  // continuously instead of dropping when floor(warped) changes.
  const cornerOx = x0 - 2;
  const cornerOy = y0 - 2;
  const cornerW = tilesW + 5;
  const cornerH = tilesH + 5;
  const cornerKind = new Uint8Array(cornerW * cornerH);
  for (let cyi = 0; cyi < cornerH; cyi += 1) {
    const cy = cornerOy + cyi;
    if (cy <= 0 || cy >= size) continue;
    const topRow = (cy - 1) * size;
    const botRow = cy * size;
    for (let cxi = 0; cxi < cornerW; cxi += 1) {
      const cx = cornerOx + cxi;
      if (cx <= 0 || cx >= size) continue;
      const wTL = isWaterCode(terrain[topRow + cx - 1]);
      const wTR = isWaterCode(terrain[topRow + cx]);
      const wBL = isWaterCode(terrain[botRow + cx - 1]);
      const wBR = isWaterCode(terrain[botRow + cx]);
      if (wTL && wBR && !wTR && !wBL) cornerKind[cyi * cornerW + cxi] = 1;
      else if (wTR && wBL && !wTL && !wBR) cornerKind[cyi * cornerW + cxi] = 2;
    }
  }
  const cellOx = x0 - 1;
  const cellOy = y0 - 1;
  const cellW = tilesW + 2;
  const cellH = tilesH + 2;
  const cellMasks = new Uint16Array(cellW * cellH);
  for (let cyi = 0; cyi < cellH; cyi += 1) {
    const fy = cellOy + cyi;
    for (let cxi = 0; cxi < cellW; cxi += 1) {
      const fx = cellOx + cxi;
      let mask = 0;
      for (let oy = 0; oy < 4; oy += 1) {
        const gy = fy - 1 + oy - cornerOy;
        if (gy < 0 || gy >= cornerH) continue;
        for (let ox = 0; ox < 4; ox += 1) {
          const gx = fx - 1 + ox - cornerOx;
          if (gx < 0 || gx >= cornerW) continue;
          if (cornerKind[gy * cornerW + gx]) mask |= 1 << (oy * 4 + ox);
        }
      }
      cellMasks[cyi * cellW + cxi] = mask;
    }
  }
  const seasonIdx = clamp(season | 0, 0, 3);
  const seasonFarmPalettes = FARM_PALETTES[seasonIdx];
  const farmOwnedValue = 0.1;
  const gridIndexAt = (tx, ty) => {
    const gx = tx - F.ox;
    const gy = ty - F.oy;
    if (gx < 0 || gy < 0 || gx >= F.w || gy >= F.h) return -1;
    return gy * F.w + gx;
  };

  for (let py = 0; py < outH; py += 1) {
    const wy = y0 + (py + 0.5) * invScale;
    const patchRow = sampleNoiseRow(patchNoise, patchNoise.v0 + py * patchNoise.dv);
    const detailRow = sampleNoiseRow(detailNoise, detailNoise.v0 + py * detailNoise.dv);
    const formRowA = sampleNoiseRow(formNoiseA, formNoiseA.v0 + py * formNoiseA.dv);
    const formRowB = sampleNoiseRow(formNoiseB, formNoiseB.v0 + py * formNoiseB.dv);
    const midRow = sampleNoiseRow(midNoise, midNoise.v0 + py * midNoise.dv);
    const rowOut = py * outW;
    for (let px = 0; px < outW; px += 1) {
      const wx = x0 + (px + 0.5) * invScale;
      const ptxn = patchNoise.xw[px];
      const ptyn = patchRow.yw;
      const pRow = patchRow.row + patchNoise.xi[px];
      const pa = patchNoise.lattice[pRow];
      const pb = patchNoise.lattice[pRow + 1];
      const pc = patchNoise.lattice[pRow + patchNoise.nx];
      const pd = patchNoise.lattice[pRow + patchNoise.nx + 1];
      const patch = pa + (pb - pa) * ptxn + (pc - pa) * ptyn + (pa - pb - pc + pd) * ptxn * ptyn;
      const dxtn = detailNoise.xw[px];
      const dytn = detailRow.yw;
      const dRow = detailRow.row + detailNoise.xi[px];
      const da = detailNoise.lattice[dRow];
      const db = detailNoise.lattice[dRow + 1];
      const dc = detailNoise.lattice[dRow + detailNoise.nx];
      const dd = detailNoise.lattice[dRow + detailNoise.nx + 1];
      const detailN = da + (db - da) * dxtn + (dc - da) * dytn + (da - db - dc + dd) * dxtn * dytn;
      const axtn = formNoiseA.xw[px];
      const aytn = formRowA.yw;
      const aRow = formRowA.row + formNoiseA.xi[px];
      const aa = formNoiseA.lattice[aRow];
      const ab = formNoiseA.lattice[aRow + 1];
      const ac = formNoiseA.lattice[aRow + formNoiseA.nx];
      const ad = formNoiseA.lattice[aRow + formNoiseA.nx + 1];
      const formA = aa + (ab - aa) * axtn + (ac - aa) * aytn + (aa - ab - ac + ad) * axtn * aytn;
      const bxtn = formNoiseB.xw[px];
      const bytn = formRowB.yw;
      const bRow = formRowB.row + formNoiseB.xi[px];
      const ba = formNoiseB.lattice[bRow];
      const bb = formNoiseB.lattice[bRow + 1];
      const bc = formNoiseB.lattice[bRow + formNoiseB.nx];
      const bd = formNoiseB.lattice[bRow + formNoiseB.nx + 1];
      const formB = ba + (bb - ba) * bxtn + (bc - ba) * bytn + (ba - bb - bc + bd) * bxtn * bytn;
      const mxtn = midNoise.xw[px];
      const mytn = midRow.yw;
      const mRow = midRow.row + midNoise.xi[px];
      const ma = midNoise.lattice[mRow];
      const mb = midNoise.lattice[mRow + 1];
      const mc = midNoise.lattice[mRow + midNoise.nx];
      const md = midNoise.lattice[mRow + midNoise.nx + 1];
      const midN = ma + (mb - ma) * mxtn + (mc - ma) * mytn + (ma - mb - mc + md) * mxtn * mytn;

      // Warped tile-field sampling keeps coastlines, river banks and biome
      // edges world-anchored while bending them away from the tile grid.
      const warpX = (formA - 0.5) * 0.44 + (midN - 0.5) * 0.12;
      const warpY = (formB - 0.5) * 0.44 + (patch - 0.5) * 0.10;
      const wxw = wx + warpX;
      const wyw = wy + warpY;
      const sx = wxw - 0.5 - lx0;
      const sy = wyw - 0.5 - ly0;
      let i = Math.floor(sx);
      let txv = sx - i;
      if (i < 0) { i = 0; txv = 0; } else if (i > maxI) { i = maxI; txv = 1; }
      let j = Math.floor(sy);
      let tyv = sy - j;
      if (j < 0) { j = 0; tyv = 0; } else if (j > maxJ) { j = maxJ; tyv = 1; }
      const a = j * fw + i;
      const b = a + 1;
      const c = a + fw;
      const d = c + 1;
      const w00 = (1 - txv) * (1 - tyv);
      const w10 = txv * (1 - tyv);
      const w01 = (1 - txv) * tyv;
      const w11 = txv * tyv;

      // Signed distance-ish from the coastline: + on land, - in water.
      const edgeN = (formA - 0.5) * 0.15 + (patch - 0.5) * 0.13 + (detailN - 0.5) * 0.055;
      let landW = (land[a] * w00 + land[b] * w10 + land[c] * w01 + land[d] * w11) - 0.5 + edgeN;
      // Connected diagonal water tiles meet through a shared corner. Build a
      // continuous signed-distance union from every connected diagonal segment
      // that can reach this warped cell (4x4 corner candidates from cellMasks),
      // blending adjacent segments and bank widths continuously across cell
      // boundaries. Disconnected water tiles have no segment at all.
      {
        const cfx = Math.floor(wxw);
        const cfy = Math.floor(wyw);
        const cgx = cfx - cellOx;
        const cgy = cfy - cellOy;
        if (cgx >= 0 && cgy >= 0 && cgx < cellW && cgy < cellH) {
          let mask = cellMasks[cgy * cellW + cgx];
          if (mask) {
            const outer = 0.495 + (formB - 0.5) * 0.05 + (midN - 0.5) * 0.035;
            const bankWobble = (formA - 0.5) * 0.10 + (patch - 0.5) * 0.075
              + (detailN - 0.5) * 0.03 + (midN - 0.5) * 0.04;
            let capSdf = Infinity;
            while (mask) {
              const bit = mask & -mask;
              const bitIndex = 31 - Math.clz32(bit);
              mask ^= bit;
              const ox = bitIndex & 3;
              const oy = bitIndex >> 2;
              const cx = cfx - 1 + ox;
              const cy = cfy - 1 + oy;
              const kind = cornerKind[(cy - cornerOy) * cornerW + (cx - cornerOx)];
              const rx = wxw - cx;
              const ry = wyw - cy;
              // kind 1 runs TL-BR (+1,+1), kind 2 runs TR-BL (+1,-1).
              const dirY = kind === 1 ? 1 : -1;
              let along = (rx + dirY * ry) * 0.70710678;
              if (along < -0.70710678) along = -0.70710678;
              else if (along > 0.70710678) along = 0.70710678;
              const dxo = rx - along * 0.70710678;
              const dyo = ry - along * dirY * 0.70710678;
              const sdf = Math.sqrt(dxo * dxo + dyo * dyo) + bankWobble - outer;
              if (sdf < capSdf) capSdf = sdf;
            }
            if (capSdf < landW) landW = capSdf;
          }
        }
      }

      let r = 0;
      let g = 0;
      let bl = 0;
      let farmMask = 0;
      let dirtMask = 0;
      let forestF = 0;
      let dirtF = 0;
      let farmF = 0;
      let rockF = 0;
      let rockMask = 0;

      if (landW > -0.09) {
        // ---- Land (computed even in the thin blend band) ----
        r = lr[a] * w00 + lr[b] * w10 + lr[c] * w01 + lr[d] * w11;
        g = lg[a] * w00 + lg[b] * w10 + lg[c] * w01 + lg[d] * w11;
        bl = lb[a] * w00 + lb[b] * w10 + lb[c] * w01 + lb[d] * w11;
        const lgt = light[a] * w00 + light[b] * w10 + light[c] * w01 + light[d] * w11;
        const lrRaw = r;
        const lgRaw = g;
        const lbRaw = bl;
        const woodF = wood[a] * w00 + wood[b] * w10 + wood[c] * w01 + wood[d] * w11;
        // Patchy mottling + fine grain.
        const mottle = 0.93 + patch * 0.13 + (detailN - 0.5) * 0.12;
        const mult = (0.82 + lgt * 0.38) * mottle;
        r *= mult; g *= mult; bl *= mult;

        // Connected mountain relief: Lambert lighting from the NW sun, ridge
        // crest/valley curvature, directional cast shadows, a slope-aware snow
        // line and alpine meadow shoulders that blend into the forest floor.
        rockF = rock[a] * w00 + rock[b] * w10 + rock[c] * w01 + rock[d] * w11;
        if (rockF > 0.02 && mtn) {
          const altB = alt[a] * w00 + alt[b] * w10 + alt[c] * w01 + alt[d] * w11;
          const volcB = volc[a] * w00 + volc[b] * w10 + volc[c] * w01 + volc[d] * w11;
          const snowLineB = snow[a] * w00 + snow[b] * w10 + snow[c] * w01 + snow[d] * w11;
          // Break the tile-grid boundary with noise only inside the blend band.
          const wobble = (detailN - 0.5) * 0.38 * rockF * (1 - rockF) * 4;
          rockMask = smoothstep(0.03, 0.58, rockF * 1.04 + wobble);
          if (rockMask > 0.01) {
            const ixx = px - mtn.bx0 + mtn.pad;
            const iyy = py - mtn.by0 + mtn.pad;
            const idx = iyy * mtn.bw + ixx;
            const hC = mtn.hBuf[idx];
            const ex = MOUNTAIN_RELIEF.exaggeration;
            const oS = Math.max(2, Math.round(scale * 0.34));
            const ox2 = ixx + oS < mtn.bw - 1 ? ixx + oS : ixx;
            const ox1 = Math.max(0, ixx - oS);
            const oy2 = iyy + oS < mtn.bh - 1 ? iyy + oS : iyy;
            const oy1 = Math.max(0, iyy - oS);
            const invBase = scale / (2 * oS);
            let gx = (mtn.hBuf[iyy * mtn.bw + ox2] - mtn.hBuf[iyy * mtn.bw + ox1]) * invBase;
            let gy = (mtn.hBuf[oy2 * mtn.bw + ixx] - mtn.hBuf[oy1 * mtn.bw + ixx]) * invBase;
            const hL = mtn.hBuf[idx - 1];
            const hR = mtn.hBuf[idx + 1];
            const hU = mtn.hBuf[idx - mtn.bw];
            const hD = mtn.hBuf[idx + mtn.bw];
            const gxS = (hR - hL) * scale * 0.5;
            const gyS = (hD - hU) * scale * 0.5;
            gx = gx + gxS * 0.3;
            gy = gy + gyS * 0.3;
            const nx = -gx * ex;
            const ny = -gy * ex;
            const invLen = 1 / Math.sqrt(nx * nx + ny * ny + 1);
            const lambert = clamp((nx * MOUNTAIN_RELIEF.lightX + ny * MOUNTAIN_RELIEF.lightY + MOUNTAIN_RELIEF.lightZ) * invLen, 0, 1);
            const sun = smoothstep(0.32, 0.86, lambert);
            const slope = Math.sqrt(gx * gx + gy * gy) * ex;
            const steep = smoothstep(0.34, 1.25, slope);
            const lap = (hL + hR + hU + hD - 4 * hC) * scale * scale;
            const crest = clamp(-lap * 0.14, 0, 1);
            const valley = clamp(lap * 0.18, 0, 1);
            const rM = Math.max(3, Math.round(scale * 0.95));
            const hMeso = (mtn.hBuf[(iyy - rM) * mtn.bw + ixx] + mtn.hBuf[(iyy + rM) * mtn.bw + ixx]
              + mtn.hBuf[iyy * mtn.bw + ixx - rM] + mtn.hBuf[iyy * mtn.bw + ixx + rM]) * 0.25;
            const meso = clamp((hC - hMeso) * 2.2, -0.45, 0.45);
            let shadowCast = 0;
            const off = Math.round(hC * MOUNTAIN_RELIEF.shadowLength * scale * 0.70710678);
            if (off > 0) {
              const o1 = Math.min(mtn.pad - 2, off);
              const dh1 = mtn.hBuf[(iyy - o1) * mtn.bw + (ixx - o1)] - hC;
              if (dh1 > 0.05) shadowCast = smoothstep(0.05, 0.18, dh1);
              const o2 = o1 >> 1;
              if (o2 > 0) {
                const dh2 = mtn.hBuf[(iyy - o2) * mtn.bw + (ixx - o2)] - hC;
                if (dh2 > 0.065) shadowCast = Math.max(shadowCast, smoothstep(0.065, 0.21, dh2) * 0.8);
              }
            }
            const illum = clamp(sun + meso * 0.5 + crest * 0.08 - valley * 0.08, 0, 1);

            const lowMix = smoothstep(0.05, 0.38, altB);
            const highMix = smoothstep(0.5, 0.92, altB);
            const rockT = smoothstep(0.08, 0.86, illum);
            let shR = lerp(64, 66, highMix); let shG = lerp(80, 84, highMix); let shB = lerp(106, 110, highMix);
            let mdR = lerp(106, 118, highMix); let mdG = lerp(114, 124, highMix); let mdB = lerp(116, 126, highMix);
            let ltR = lerp(178, 206, highMix); let ltG = lerp(170, 194, highMix); let ltB = lerp(152, 174, highMix);
            ltR = lerp(ltR, ltR - 10, lowMix * 0.35);
            ltG = lerp(ltG, ltG - 4, lowMix * 0.35);
            ltB = lerp(ltB, ltB - 10, lowMix * 0.35);
            if (volcB > 0.01) {
              shR = lerp(shR, 34, volcB); shG = lerp(shG, 32, volcB); shB = lerp(shB, 44, volcB);
              mdR = lerp(mdR, 82, volcB); mdG = lerp(mdG, 66, volcB); mdB = lerp(mdB, 68, volcB);
              ltR = lerp(ltR, 138, volcB); ltG = lerp(ltG, 104, volcB); ltB = lerp(ltB, 88, volcB);
            }
            const strataPhase = altB * 22 + (detailN - 0.5) * 2.6 + (patch - 0.5) * 2.0;
            const strata = 1 - 4 * Math.abs(strataPhase - Math.floor(strataPhase) - 0.5);
            const crack = smoothstep(0.58, 0.86, detailN * 0.6 + (patch - 0.5) * 0.4 + (1 - sun) * 0.2) * (0.35 + steep * 0.5);
            const slab = smoothstep(0.56, 0.82, detailN * 0.52 + patch * 0.48);
            const tone = 1 + strata * 0.075 * (0.25 + steep) + (patch - 0.5) * 0.14 + (detailN - 0.5) * 0.07
              - crack * 0.2 - slab * 0.06;
            let rr;
            let rg;
            let rb;
            if (rockT < 0.34) {
              const k = rockT / 0.34;
              rr = lerp(shR, mdR, k); rg = lerp(shG, mdG, k); rb = lerp(shB, mdB, k);
            } else {
              const k = (rockT - 0.34) / 0.66;
              rr = lerp(mdR, ltR, k); rg = lerp(mdG, ltG, k); rb = lerp(mdB, ltB, k);
            }
            rr *= tone; rg *= tone; rb *= tone;
            const moss = lowMix * (1 - steep) * 0.22;
            rr = lerp(rr, rr * 0.9, moss);
            rg = lerp(rg, rg * 1.02, moss);
            rb = lerp(rb, rb * 0.84, moss);
            rr -= slab * 5; rb += slab * 4;

            const meadowSig = hC + (patch - 0.5) * 0.22 + (detailN - 0.5) * 0.06;
            const lowGrass = (1 - smoothstep(0.14, 0.34, meadowSig))
              * (1 - smoothstep(0.32, 0.8, steep) * 0.9)
              * (1 - volcB);
            if (lowGrass > 0.01) {
              const patchMix = 0.5 + 0.5 * smoothstep(0.32, 0.68, patch);
              const meadow = clamp(lowGrass * patchMix, 0, 1) * 0.92;
              let grR; let grG; let grB;
              if (season === 0) { grR = 104; grG = 140; grB = 82; }
              else if (season === 1) { grR = 96; grG = 134; grB = 76; }
              else if (season === 2) { grR = 140; grG = 136; grB = 80; }
              else { grR = 146; grG = 154; grB = 134; }
              const gs = 0.74 + illum * 0.36;
              rr = lerp(rr, grR * gs * (0.9 + patch * 0.2), meadow);
              rg = lerp(rg, grG * gs * (0.9 + patch * 0.2), meadow);
              rb = lerp(rb, grB * gs * (0.9 + patch * 0.2), meadow);
            }

            let snowMask = 0;
            if (snowLineB < 0.98 && volcB < 0.6) {
              const envN = smoothstep(0.0, 0.82, altB);
              const snowLineH = 0.45 + snowLineB * 0.48;
              const snowAlt = envN * 0.66 + hC * 0.44 + (patch - 0.5) * 0.4
                + (detailN - 0.5) * 0.14 + valley * 0.14 + (0.5 - sun) * 0.08;
              const snowDepth = smoothstep(snowLineH - 0.06, snowLineH + 0.06, snowAlt);
              if (snowDepth > 0.01) {
                const cliffExpose = clamp(steep * 0.44 * (0.65 + detailN * 0.7), 0, 0.82);
                const rib = smoothstep(0.54, 0.8, detailN * 0.55 + patch * 0.45) * 0.26;
                snowMask = clamp(snowDepth * (1 - cliffExpose) * (1 - rib) * (1 - volcB * 1.6), 0, 1);
              }
            }
            if (snowMask > 0.01) {
              const sT = smoothstep(0.14, 0.86, illum);
              const sr = sT < 0.42 ? lerp(168, 210, sT / 0.42) : lerp(210, 254, (sT - 0.42) / 0.58);
              const sg = sT < 0.42 ? lerp(186, 222, sT / 0.42) : lerp(222, 253, (sT - 0.42) / 0.58);
              const sb = sT < 0.42 ? lerp(210, 236, sT / 0.42) : lerp(236, 249, (sT - 0.42) / 0.58);
              rr = lerp(rr, sr, snowMask);
              rg = lerp(rg, sg, snowMask);
              rb = lerp(rb, sb, snowMask);
            }
            if (shadowCast > 0.005) {
              const s = shadowCast;
              rr = rr * (1 - s * 0.24) - s * 3;
              rg = rg * (1 - s * 0.19) - s * 1;
              rb = rb * (1 - s * 0.08) + s * 5;
            }
            if (volcB > 0.05) {
              const fissure = smoothstep(0.72, 0.94, detailN * 0.6 + patch * 0.4)
                * smoothstep(0.46, 0.78, altB + (hC - 0.5) * 0.2) * (1 - steep * 0.5);
              if (fissure > 0.01) {
                rr = lerp(rr, 200 + illum * 30, fissure * 0.42);
                rg = lerp(rg, 96 + illum * 40, fissure * 0.42);
                rb = lerp(rb, 46, fissure * 0.42);
              }
            }
            r = lerp(r, clamp(rr, 0, 255), rockMask);
            g = lerp(g, clamp(rg, 0, 255), rockMask);
            bl = lerp(bl, clamp(rb, 0, 255), rockMask);
          }
        }

        // ---- Forest floor and soft woodland edge -------------------------
        if (woodF > 0.008 && rockMask < 0.72) {
          const nonRock = 1 - rockMask;
          const grassF = grass[a] * w00 + grass[b] * w10 + grass[c] * w01 + grass[d] * w11;
          const groveF = woodF > 0.02 ? grove[a] * w00 + grove[b] * w10 + grove[c] * w01 + grove[d] * w11 : 0.5;
          const forestAmt = smoothstep(0.15, 0.62, woodF) * nonRock;
          if (forestAmt > 0.01) {
            const groveT = smoothstep(0.32, 0.76, groveF);
            const floorTone = 1 + (midN - 0.5) * 0.15 + (patch - 0.5) * 0.14 - (groveT - 0.5) * 0.16;
            r *= lerp(1, floorTone, forestAmt);
            g *= lerp(1, floorTone * 1.01, forestAmt);
            bl *= lerp(1, floorTone * 0.94, forestAmt);
            const leafPatch = smoothstep(0.46, 0.80, patch * 0.55 + midN * 0.45);
            if (leafPatch > 0.01) {
              const leafAmt = leafPatch * forestAmt * (0.16 + (1 - groveT) * 0.17);
              const ll = 0.84 + lgt * 0.26;
              r = lerp(r, LITTER[0] * ll, leafAmt * 0.52);
              g = lerp(g, LITTER[1] * ll, leafAmt * 0.52);
              bl = lerp(bl, LITTER[2] * ll, leafAmt * 0.52);
            }
            // Sunlit woodland pocket: grass clears the canopy floor in the
            // same world-anchored spots where grove density thins the trees.
            const openPocketF = 1 - smoothstep(0.20, 0.32, groveF);
            if (openPocketF > 0.01) {
              let glR; let glG; let glB;
              if (seasonIdx === 0) { glR = 118; glG = 158; glB = 84; }
              else if (seasonIdx === 1) { glR = 106; glG = 152; glB = 78; }
              else if (seasonIdx === 2) { glR = 160; glG = 148; glB = 84; }
              else { glR = 178; glG = 184; glB = 170; }
              const gl = openPocketF * 0.78 * forestAmt * (0.86 + lgt * 0.22);
              r = lerp(r, glR, gl);
              g = lerp(g, glG, gl);
              bl = lerp(bl, glB, gl);
            }
          }
          const woodBorder = Math.abs(woodF - 0.5);
          if (woodBorder < 0.48 && woodF > 0.015 && woodF < 0.985) {
            const edgeNoise = (midN - 0.5) * 0.20 + (patch - 0.5) * 0.14 + (detailN - 0.5) * 0.08;
            const edgeTight = 1 - smoothstep(0.045, 0.25 + edgeNoise * 0.35, woodBorder);
            const edgeWide = 1 - smoothstep(0.04, 0.45 + edgeNoise * 0.65, woodBorder);
            if (woodF >= 0.5) {
              // Inside the wood: mossy leaf-litter rim under the outer canopy.
              const rimAmt = clamp(edgeTight * 0.58 * forestAmt, 0, 0.72);
              if (rimAmt > 0.01) {
                const ll = 0.84 + lgt * 0.26;
                const mossMix = smoothstep(0.35, 0.7, midN);
                const rimR = lerp(104, 126, mossMix);
                const rimG = lerp(96, 118, mossMix);
                const rimB = lerp(60, 68, mossMix);
                r = lerp(r, rimR * ll, rimAmt);
                g = lerp(g, rimG * ll, rimAmt);
                bl = lerp(bl, rimB * ll, rimAmt);
              }
            } else {
              // Outside the wood: dappled shade and scattered leaf litter fade
              // into the meadow instead of stopping at a straight tile edge.
              const grassAmt = clamp(grassF * 1.25, 0, 1) * nonRock;
              if (grassAmt > 0.02) {
                const shadeAmt = edgeWide * 0.24 * grassAmt;
                r = lerp(r, r * 0.78, shadeAmt);
                g = lerp(g, g * 0.9, shadeAmt);
                bl = lerp(bl, bl * 0.82, shadeAmt);
                const leafDensity = smoothstep(0.22, 0.72, midN * 0.6 + patch * 0.4);
                let leafAmt = edgeWide * leafDensity * (0.22 + patch * 0.28) * grassAmt;
                if (detail && leafAmt > 0.02) {
                  const speck = hash2(Math.floor(wx * 11), Math.floor(wy * 11), seed + 71);
                  leafAmt *= 0.62 + speck * 0.62;
                }
                leafAmt = clamp(leafAmt, 0, 0.72);
                if (leafAmt > 0.01) {
                  const ll = 0.86 + lgt * 0.25;
                  const warm = season === 2 ? 0.35 : 0;
                  r = lerp(r, lerp(LITTER[0], 190, warm) * ll, leafAmt);
                  g = lerp(g, lerp(LITTER[1], 150, warm) * ll, leafAmt);
                  bl = lerp(bl, lerp(LITTER[2], 78, warm) * ll, leafAmt);
                }
              }
            }
          }
        }

        // ---- Wet shoreline rim / wet sand / damp river banks -------------
        if (landW < 0.34) {
          const riverBankF = river[a] * w00 + river[b] * w10 + river[c] * w01 + river[d] * w11;
          const beachF = beach[a] * w00 + beach[b] * w10 + beach[c] * w01 + beach[d] * w11;
          if (beachF > 0.02) {
            const wetEdge = 0.215 + (midN - 0.5) * 0.10 + (patch - 0.5) * 0.05;
            const wetAmt = (1 - smoothstep(0.045, Math.max(0.12, wetEdge), landW)) * beachF;
            if (wetAmt > 0.01) {
              const wetShade = 0.88 + lgt * 0.18;
              r = lerp(r, 156 * wetShade, wetAmt);
              g = lerp(g, 128 * wetShade, wetAmt);
              bl = lerp(bl, 84 * wetShade, wetAmt);
            }
            const edgeLine = (1 - smoothstep(0.0, 0.052, landW)) * beachF;
            if (edgeLine > 0.01) {
              r = lerp(r, 132, edgeLine * 0.5);
              g = lerp(g, 110, edgeLine * 0.5);
              bl = lerp(bl, 78, edgeLine * 0.5);
            }
            if (detail && landW > 0.12) {
              const ripple = Math.sin((wx * 2.3 + wy * 0.7) * 7.5 + patch * 4.0) * 0.5 + 0.5;
              const sandGrain = (ripple - 0.5) * 0.045 * beachF;
              r *= 1 + sandGrain; g *= 1 + sandGrain; bl *= 1 + sandGrain * 0.8;
            }
          }
          const nonBeach = clamp(1 - beachF, 0, 1);
          if (nonBeach > 0.02 && landW > 0.0) {
            const dampWidth = 0.075 + (midN - 0.5) * 0.045 + (patch - 0.5) * 0.02;
            const dampAmt = (1 - smoothstep(0.004, Math.max(0.045, dampWidth), landW)) * nonBeach;
            if (dampAmt > 0.008) {
              r = lerp(r, r * 0.78 - 2, dampAmt);
              g = lerp(g, g * 0.86, dampAmt);
              bl = lerp(bl, bl * 0.78, dampAmt);
              const siltW = riverBankF > 0.2 ? 0.036 : 0.022;
              const silt = (1 - smoothstep(0.0, siltW, landW)) * nonBeach * (0.18 + riverBankF * 0.2);
              if (silt > 0.008) {
                r = lerp(r, 162 * (0.86 + lgt * 0.22), silt);
                g = lerp(g, 142 * (0.86 + lgt * 0.22), silt);
                bl = lerp(bl, 102 * (0.86 + lgt * 0.22), silt);
              }
            }
          }
        }

        // ---- Farm plots: organic patchwork of crop parcels ---------------
        farmF = F.hasFarm ? farm[a] * w00 + farm[b] * w10 + farm[c] * w01 + farm[d] * w11 : 0;
        if (F.hasFarm && farmF > 0.02) {
          const farmNoise = (patch - 0.5) * 0.20 + (midN - 0.5) * 0.08 + (detailN - 0.5) * 0.05;
          farmMask = smoothstep(0.24, 0.72, farmF + farmNoise);
          if (farmMask > 0.01) {
            const ptx = clamp(Math.floor(wx), 0, size - 1);
            const pty = clamp(Math.floor(wy), 0, size - 1);
            let gi = gridIndexAt(ptx, pty);
            let ftx = ptx;
            let fty = pty;
            if (!(gi >= 0 && farm[gi] > farmOwnedValue)) {
              let bestD = 9;
              let bestGi = -1;
              let bestTx = ptx;
              let bestTy = pty;
              for (let oy = -1; oy <= 1; oy += 1) {
                for (let ox = -1; ox <= 1; ox += 1) {
                  const ngx = ptx + ox;
                  const ngy = pty + oy;
                  const ngi = gridIndexAt(ngx, ngy);
                  if (!(ngi >= 0 && farm[ngi] > farmOwnedValue)) continue;
                  const ddx = wx - (ngx + 0.5);
                  const ddy = wy - (ngy + 0.5);
                  const dd = ddx * ddx + ddy * ddy;
                  if (dd < bestD) { bestD = dd; bestGi = ngi; bestTx = ngx; bestTy = ngy; }
                }
              }
              gi = bestGi;
              ftx = bestTx;
              fty = bestTy;
            }
            if (gi >= 0 && farm[gi] > farmOwnedValue) {
              const rot = farmRot[gi];
              const crop = farmCrop[gi];
              const tone = farmTone[gi];
              const variation = farmVar[gi] / 255;
              const pal = seasonFarmPalettes[crop];
              const rotDef = FARM_ROTATIONS[rot];
              const palR = pal.crest[0];
              const palG = pal.crest[1];
              const palB = pal.crest[2];
              const palTipR = pal.tip[0];
              const palTipG = pal.tip[1];
              const palTipB = pal.tip[2];
              const projV = -rotDef.sin * wx + rotDef.cos * wy;
              const projU = rotDef.cos * wx + rotDef.sin * wy;
              const phase = projV * pal.freq * 6.2831853 + rotDef.phase + (midN - 0.5) * 1.0 + (patch - 0.5) * 0.6;
              const wave = Math.sin(phase);
              const slope = Math.cos(phase);
              const clump = (midN - 0.5) * 1.5 + (patch - 0.5) * 1.1 + (projU * 0.7 - Math.floor(projU * 0.7) - 0.5) * 0.5;
              const crest = smoothstep(-0.12, 0.58, wave + clump * pal.clump * 0.34 + (pal.coverage - 0.80) * 1.55);
              const tipT = smoothstep(0.58, 0.96, crest * (0.72 + clump * 0.28));
              const soilTone = (0.95 + tone * 0.024) * (0.90 + variation * 0.18);
              const crestTone = (0.92 + tone * 0.022) * (0.90 + variation * 0.16);
              const soilR = Math.min(255, pal.soil[0] + 8) * soilTone;
              const soilG = Math.min(255, pal.soil[1] + 8) * soilTone;
              const soilB = Math.min(255, pal.soil[2] + 8) * soilTone;
              const crestAmt = crest * 0.94;
              let cr = lerp(soilR, lerp(palR, palTipR, tipT) * crestTone, crestAmt);
              let cg = lerp(soilG, lerp(palG, palTipG, tipT) * crestTone, crestAmt);
              let cb = lerp(soilB, lerp(palB, palTipB, tipT) * crestTone, crestAmt);
              // NW-lit furrow emboss (subtle ridge / trough shading).
              const nDotL = 0.70710678 * (rotDef.sin - rotDef.cos);
              const relief = slope * nDotL * 0.07 + wave * 0.018;
              const cropLight = (0.84 + lgt * 0.27) * (1 + relief) * (0.95 + detailN * 0.08 + (patch - 0.5) * 0.06);
              let fr = cr * cropLight;
              let fg = cg * cropLight;
              let fb = cb * cropLight;
              if (seasonIdx === 3) {
                const frost = (1 - crest) * 0.16 * (0.4 + detailN * 0.8);
                fr = lerp(fr, 224, frost);
                fg = lerp(fg, 228, frost);
                fb = lerp(fb, 226, frost);
              }
              // Parcel edges: headland on the outside, dark baulk between
              // neighbouring parcels, and a packed-earth entry beside roads.
              const lx = wx - ftx;
              const ly = wy - fty;
              let baulkDist = 1;
              let outerDist = 1;
              let roadDist = 1;
              if (lx < 0.22 || 1 - lx < 0.22 || ly < 0.22 || 1 - ly < 0.22) {
                const sides = farmSides[gi];
                const kW = sides & 3;
                const kE = (sides >> 2) & 3;
                const kN = (sides >> 4) & 3;
                const kS = (sides >> 6) & 3;
                if (kW === 1) baulkDist = lx; else if (kW === 2) outerDist = lx; else if (kW === 3) roadDist = lx;
                if (kE === 1) baulkDist = Math.min(baulkDist, 1 - lx); else if (kE === 2) outerDist = Math.min(outerDist, 1 - lx); else if (kE === 3) roadDist = Math.min(roadDist, 1 - lx);
                if (kN === 1) baulkDist = Math.min(baulkDist, ly); else if (kN === 2) outerDist = Math.min(outerDist, ly); else if (kN === 3) roadDist = Math.min(roadDist, ly);
                if (kS === 1) baulkDist = Math.min(baulkDist, 1 - ly); else if (kS === 2) outerDist = Math.min(outerDist, 1 - ly); else if (kS === 3) roadDist = Math.min(roadDist, 1 - ly);
              }
              const edgeJitter = (midN - 0.5) * 0.032 + (detailN - 0.5) * 0.016;
              const outerRim = 1 - smoothstep(0.080, 0.122, outerDist + edgeJitter);
              if (outerRim > 0.01) {
                const hl = 0.84 + lgt * 0.24;
                const headR = lerp(pal.soil[0], 122, 0.24) * hl;
                const headG = lerp(pal.soil[1], 134, 0.24) * hl;
                const headB = lerp(pal.soil[2], 82, 0.24) * hl;
                const rim = outerRim * 0.88;
                fr = lerp(fr, headR, rim);
                fg = lerp(fg, headG, rim);
                fb = lerp(fb, headB, rim);
              }
              const roadRim = 1 - smoothstep(0.112, 0.166, roadDist + edgeJitter);
              if (roadRim > 0.01) {
                const pebble = 1 + (detailN - 0.5) * 0.12;
                const dt = (0.86 + lgt * 0.26) * pebble;
                const rim = roadRim * 0.9;
                fr = lerp(fr, DIRT[0] * dt, rim);
                fg = lerp(fg, DIRT[1] * dt, rim);
                fb = lerp(fb, DIRT[2] * dt, rim);
              }
              const baulk = 1 - smoothstep(0.018, 0.058, baulkDist + edgeJitter * 0.6);
              if (baulk > 0.01) {
                const blLight = (0.86 + lgt * 0.22) * (0.94 + detailN * 0.10);
                fr = lerp(fr, 88 * blLight, baulk * 0.88);
                fg = lerp(fg, 66 * blLight, baulk * 0.88);
                fb = lerp(fb, 44 * blLight, baulk * 0.88);
              }
              r = lerp(r, fr, farmMask);
              g = lerp(g, fg, farmMask);
              bl = lerp(bl, fb, farmMask);
            }
          }
        }

        // ---- Packed earth paths and yards --------------------------------
        dirtF = (F.hasDirt ? F.dirt[a] * w00 + F.dirt[b] * w10 + F.dirt[c] * w01 + F.dirt[d] * w11 : 0)
          + (patch - 0.5) * 0.44 + (detailN - 0.5) * 0.08;
        if (F.hasDirt && dirtF > 0.12) {
          dirtMask = smoothstep(0.44, 0.7, dirtF) * (1 - farmMask);
          if (dirtMask > 0.01) {
            const pebble = 1 + (detailN - 0.5) * 0.12;
            const dTint = (0.86 + lgt * 0.26) * pebble;
            let dr = DIRT[0] * dTint;
            let dg = DIRT[1] * dTint;
            let db = DIRT[2] * dTint;
            if (dirtF > 0.76) {
              const rut = clamp((dirtF - 0.76) * 3.6, 0, 1) * 0.4;
              dr = lerp(dr, DIRT_DARK[0] * dTint, rut);
              dg = lerp(dg, DIRT_DARK[1] * dTint, rut);
              db = lerp(db, DIRT_DARK[2] * dTint, rut);
            }
            r = lerp(r, dr, dirtMask);
            g = lerp(g, dg, dirtMask);
            bl = lerp(bl, db, dirtMask);
          }
        }

        // Soft leaf-litter halo on the forest floor toward the clearing edge.
        forestF = forest[a] * w00 + forest[b] * w10 + forest[c] * w01 + forest[d] * w11;
        const clearF = F.hasClear ? clear[a] * w00 + clear[b] * w10 + clear[c] * w01 + clear[d] * w11 : 0;
        if (F.hasClear && forestF > 0.05 && clearF > 0.04) {
          const litterBand = smoothstep(0.04, 0.2, clearF) * (1 - smoothstep(0.42, 0.86, clearF));
          if (litterBand > 0.02) {
            const speck = clamp(0.5 + (detailN - 0.5) * 0.58 + (midN - 0.5) * 0.34, 0, 1);
            const leaf = clamp(litterBand * forestF * (0.34 + speck * 0.34) * (0.82 + detailN * 0.26), 0, 0.72);
            const lt = 0.9 + lgt * 0.25;
            r = lerp(r, LITTER[0] * lt, leaf);
            g = lerp(g, LITTER[1] * lt, leaf);
            bl = lerp(bl, LITTER[2] * lt, leaf);
          }
        }

        // Extra crisp close-up ground detail (grass blades, wildflowers).
        if (detail) {
          const cellX = Math.floor(wx * 16);
          const cellY = Math.floor(wy * 16);
          const grain = hash2(cellX, cellY, seed + 37);
          const g2 = 1 + (grain - 0.5) * 0.1;
          r *= g2; g *= g2; bl *= g2;
          if (dirtF <= 0.2 && farmF <= 0.2 && landW > 0.3) {
            const fCellX = Math.floor(wx * 9);
            const fCellY = Math.floor(wy * 9);
            const flower = hash2(fCellX, fCellY, seed + 41);
            if (flower > (forestF > 0.4 ? 0.988 : 0.975) && rockF < 0.2) {
              const lfx = wx * 9 - fCellX - 0.3 - hash2(fCellX, fCellY, seed + 42) * 0.4;
              const lfy = wy * 9 - fCellY - 0.3 - hash2(fCellX, fCellY, seed + 43) * 0.4;
              if (lfx * lfx + lfy * lfy < 0.035) {
                const fcR = season === 2 ? 242 : 250;
                const fcG = season === 2 ? 214 : 236;
                const fcB = season === 2 ? 122 : 206;
                r = lerp(r, fcR, 0.78);
                g = lerp(g, fcG, 0.78);
                bl = lerp(bl, fcB, 0.78);
              }
            }
            if (forestF > 0.2 && grain > 0.79) {
              const k = (grain - 0.79) * 10;
              r += k * 2.4; g += k * 4.2; bl += k * 1.4;
            }
          }
        }
        void lrRaw; void lgRaw; void lbRaw;
      }

      if (landW < 0.09) {
        // ---- Water: continuous depth gradient, river ribbon, shore foam ----
        const riverF = river[a] * w00 + river[b] * w10 + river[c] * w01 + river[d] * w11;
        const seaDistB = seaDist[a] * w00 + seaDist[b] * w10 + seaDist[c] * w01 + seaDist[d] * w11;
        const wrBase = wr[a] * w00 + wr[b] * w10 + wr[c] * w01 + wr[d] * w11;
        const wgBase = wg[a] * w00 + wg[b] * w10 + wg[c] * w01 + wg[d] * w11;
        const wbBase = wb[a] * w00 + wb[b] * w10 + wb[c] * w01 + wb[d] * w11;
        const offNear = Math.max(0, -landW);
        const offFar = Math.max(0, seaDistB - 0.55 + (midN - 0.5) * 0.55 + (formA - 0.5) * 0.55);
        const off = Math.max(offNear, offFar);
        const shelfN = (midN - 0.5) * 0.85 + (formB - 0.5) * 0.45;
        let wrr = wrBase;
        let wgg = wgBase;
        let wbb = wbBase;
        // Lagoon / shoal band follows the organic coast and the smooth
        // offshore distance, wider on gentle shelves and narrower off cliffs.
        const shelfReach = Math.max(0.62, 0.98 + shelfN * 0.72);
        const riverMix = smoothstep(0.10, 0.72, riverF);
        const lagoonAmt = clamp((1 - smoothstep(0.03, shelfReach, off)) * (0.76 - riverMix * 0.62), 0, 1);
        wrr = lerp(wrr, 120, lagoonAmt * 0.78);
        wgg = lerp(wgg, 194, lagoonAmt * 0.74);
        wbb = lerp(wbb, 180, lagoonAmt * 0.68);
        // Deep ocean gradient from continuous distance-to-land.
        const deepMix = clamp(
          smoothstep(0.72, 2.85 + shelfN * 0.75, off) * 0.84
          + smoothstep(2.9, 5.4, off) * 0.12,
          0, 0.94,
        );
        wrr = lerp(wrr, 14, deepMix);
        wgg = lerp(wgg, 48, deepMix);
        wbb = lerp(wbb, 86, deepMix);
        // River ribbon palette: lighter shallow banks, calmer blue centre.
        if (riverMix > 0.01) {
          const riverCenter = smoothstep(0.05, 0.34, off);
          const rr2 = lerp(90, 44, riverCenter);
          const rg2 = lerp(168, 116, riverCenter);
          const rb2 = lerp(170, 146, riverCenter);
          wrr = lerp(wrr, rr2, riverMix * 0.90);
          wgg = lerp(wgg, rg2, riverMix * 0.90);
          wbb = lerp(wbb, rb2, riverMix * 0.90);
        }
        // Soft broad swells from the precomputed noise lattices (no per-pixel
        // trig) so water stays calm and cheap to paint.
        const swell = (midN - 0.5) * (detail ? 0.085 : 0.052) + (formB - 0.5) * 0.05;
        const wave = 1 + swell + (patch - 0.5) * 0.045;
        wrr *= wave; wgg *= wave; wbb *= wave;
        // Shore foam: a broken bright waterline, a fainter outer surf line and
        // tiny shallow-water caps.
        const bandA = (midN - 0.5) * 1.30 + (formA - 0.5) * 0.72 + (detailN - 0.5) * 0.22;
        const bandB = (detailN - 0.5) * 1.15 + (patch - 0.5) * 0.70 + (formB - 0.5) * 0.35;
        const foamDamp = 1 - riverMix * 0.36;
        const line1 = 1 - smoothstep(0.0, 0.066, Math.abs(landW + 0.032 + (midN - 0.5) * 0.022));
        const foamMask1 = smoothstep(-0.42, 0.46, bandA + (patch - 0.5) * 0.55);
        const foam1 = line1 * (0.32 + 0.68 * foamMask1) * foamDamp;
        const line2 = 1 - smoothstep(0.0, 0.046, Math.abs(landW + 0.185 + (midN - 0.5) * 0.08));
        const foamMask2 = smoothstep(0.0, 0.72, bandB);
        const foam2 = line2 * foamMask2 * 0.50 * foamDamp;
        const line3 = 1 - smoothstep(0.0, 0.035, Math.abs(landW + 0.315 + (midN - 0.5) * 0.10));
        const foam3 = line3 * smoothstep(0.35, 0.9, bandA) * 0.26 * foamDamp * (detail ? 1 : 0.55);
        const foam = clamp(foam1 * 0.80 + foam2 * 0.72 + foam3 * 0.6, 0, 0.92);
        if (foam > 0.012) {
          wrr = lerp(wrr, 238, foam);
          wgg = lerp(wgg, 248, foam);
          wbb = lerp(wbb, 244, foam);
        }
        if (detail) {
          const glint = hash2(Math.floor(wx * 12), Math.floor(wy * 12), seed + 83);
          if (glint > 0.935) {
            const k = (glint - 0.935) * 1.9;
            wrr += k * 24; wgg += k * 28; wbb += k * 26;
          }
        }
        if (landW < -0.09) {
          r = wrr; g = wgg; bl = wbb;
        } else {
          const t = clamp((landW + 0.09) / 0.18, 0, 1);
          r = lerp(wrr, r, t);
          g = lerp(wgg, g, t);
          bl = lerp(wbb, bl, t);
        }
      }

      const off = (rowOut + px) * 4;
      data[off] = r;
      data[off + 1] = g;
      data[off + 2] = bl;
      data[off + 3] = 255;
    }
  }
  return { data, width: outW, height: outH };
}

/**
 * Relief features anchored to each connected mountain massif: sparse hero
 * summits on the highest ground (chained so neighbours interlock), low
 * connecting ridges and smaller secondary summits that tie the chain
 * together, grassy foothill shoulders at the foot and a basalt cone on
 * volcanic tiles. Every cell is lit from the NW sun at paint time, so no
 * feature mirrors lit art at runtime. The world-anchored ground painter
 * supplies the continuous lighting, snowline and cast shadows underneath.
 */
export function mountainFeatures(world) {
  const list = [];
  const size = world.size;
  const seed = world.seed | 0;
  const isPeakTile = (code) => code === TERRAIN.MOUNTAIN || code === TERRAIN.VOLCANIC;
  let minE = 255;
  let maxE = 0;
  let mountainCount = 0;
  for (let i = 0; i < size * size; i += 1) {
    const code = world.terrain[i];
    if (code !== TERRAIN.MOUNTAIN) continue;
    mountainCount += 1;
    const e = world.elevation[i];
    if (e < minE) minE = e;
    if (e > maxE) maxE = e;
  }
  if (!mountainCount) {
    for (let i = 0; i < size * size; i += 1) {
      if (world.terrain[i] !== TERRAIN.VOLCANIC) continue;
      const e = world.elevation[i];
      if (e < minE) minE = e;
      if (e > maxE) maxE = e;
    }
  }
  const span = Math.max(12, maxE - minE);
  const norm = (e) => clamp((e - minE) / span, 0, 1);
  const seen = new Uint8Array(size * size);
  const heroSep = Math.max(4.35, size * 0.034);
  const ridgeSep = Math.max(2.5, size * 0.022);
  const footSep = Math.max(2.4, size * 0.021);

  const pickSpaced = (candidates, count, sep, placed) => {
    const chosen = [];
    for (const c of candidates) {
      if (chosen.length >= count) break;
      let ok = true;
      for (const other of placed) {
        if (Math.hypot(other.x - c.x, other.y - c.y) < sep) { ok = false; break; }
      }
      if (!ok) continue;
      for (const other of chosen) {
        if (Math.hypot(other.x - c.x, other.y - c.y) < sep) { ok = false; break; }
      }
      if (ok) chosen.push(c);
    }
    return chosen;
  };

  // Picks a cell variant that is not already used by a sibling feature nearby;
  // all relief art is lit from the NW sun, so variety comes from distinct
  // unlit height fields (including pre-mirrored cells) instead of runtime flips.
  const chooseVariant = (family, placedList, x, y, preference, radius) => {
    const n = family.length;
    const start = ((Math.floor(placedList.length * 0.61803) + Math.floor(preference * n * 997)) % n + n) % n;
    for (let k = 0; k < n; k += 1) {
      const sprite = family[(start + k) % n];
      let near = false;
      for (const o of placedList) {
        if (o.sprite === sprite && Math.hypot(o.x - x, o.y - y) < radius) { near = true; break; }
      }
      if (!near) return sprite;
    }
    return family[start];
  };

  for (let start = 0; start < size * size; start += 1) {
    if (seen[start] || !isPeakTile(world.terrain[start])) continue;
    // Collect one 8-connected massif.
    const tiles = [];
    const queue = [start];
    seen[start] = 1;
    while (queue.length) {
      const idx = queue.pop();
      tiles.push(idx);
      const tx = idx % size;
      const ty = (idx - tx) / size;
      for (let dy = -1; dy <= 1; dy += 1) {
        for (let dx = -1; dx <= 1; dx += 1) {
          if (!dx && !dy) continue;
          const nx = tx + dx;
          const ny = ty + dy;
          if (nx < 0 || ny < 0 || nx >= size || ny >= size) continue;
          const ni = ny * size + nx;
          if (seen[ni] || !isPeakTile(world.terrain[ni])) continue;
          seen[ni] = 1;
          queue.push(ni);
        }
      }
    }
    if (tiles.length < 10) continue;

    const placed = [];
    const anchorOf = (tx, ty, hx, hy) => ({
      x: tx + 0.5 + (hx - 0.5) * 0.36,
      y: ty + 0.88 + (hy - 0.5) * 0.14,
    });

    // Volcanic landmarks: one basalt cone per cluster of volcanic tiles.
    const volcanoTiles = tiles
      .filter((idx) => world.terrain[idx] === TERRAIN.VOLCANIC)
      .sort((a, b) => (world.elevation[b] - world.elevation[a]) || (a - b));
    const volcanoPoints = [];
    for (const idx of volcanoTiles) {
      const tx = idx % size;
      const ty = (idx - tx) / size;
      if (volcanoPoints.some((p) => Math.hypot(p.tx - tx, p.ty - ty) < 4.2)) continue;
      const h2 = hash2(tx + 7, ty + 3, seed + 422);
      const h3 = hash2(tx + 13, ty + 5, seed + 423);
      const pos = anchorOf(tx, ty, h2, h3);
      volcanoPoints.push({ tx, ty, x: pos.x, y: pos.y });
      const f = {
        kind: 'mountain', tx, ty, x: pos.x, y: pos.y,
        sprite: 'volcano',
        scale: 1.28 + (h2 - 0.5) * 0.1,
        flip: false,
        rank: Math.min(0.98, 0.26 + h3 * 0.24),
        id: `m:${tx}:${ty}:v`,
      };
      list.push(f);
      placed.push(f);
    }

    const ridgeTiles = tiles.filter((idx) => world.terrain[idx] === TERRAIN.MOUNTAIN);
    if (ridgeTiles.length < 10) continue;

    const candidate = (idx, salt) => {
      const tx = idx % size;
      const ty = (idx - tx) / size;
      const h1 = hash2(tx + salt, ty - salt, seed + 421);
      const h2 = hash2(tx + 7 + salt, ty + 3, seed + 422);
      const h3 = hash2(tx + 13, ty + 5 + salt, seed + 423);
      const pos = anchorOf(tx, ty, h2, h3);
      return { idx, tx, ty, x: pos.x, y: pos.y, h1, h2, h3, t: norm(world.elevation[idx]), cold: world.temperature[idx] < 90 };
    };

    // 1) Hero summits: highest ground, sparse and well separated. After each
    // seed summit, extend a chain with the best remaining summit that
    // interlocks in screen space (horizontal neighbours with a small vertical
    // step, distance still above heroSep) so nearby peaks form one range
    // instead of isolated cones. Entirely driven by elevation + placement.
    const heroSorted = ridgeTiles
      .map((idx) => {
        const c = candidate(idx, 0);
        return { ...c, score: c.t + c.h1 * 0.07 };
      })
      .sort((a, b) => (b.score - a.score) || (a.idx - b.idx));
    const maxPeaks = Math.max(1, Math.min(8, Math.round(ridgeTiles.length / (size * 0.72))));
    const heroNodes = placed.slice();
    const remaining = heroSorted.slice();
    const heroes = [];
    const farEnough = (c, nodes, sep) => nodes.every((o) => Math.hypot(o.x - c.x, o.y - c.y) >= sep);
    while (heroes.length < maxPeaks && remaining.length) {
      const seedIndex = remaining.findIndex((c) => farEnough(c, heroNodes, heroSep));
      if (seedIndex < 0) break;
      const seed = remaining.splice(seedIndex, 1)[0];
      heroes.push(seed);
      heroNodes.push(seed);
      // Chain extension: candidates that overlap the previous node in x and
      // stay within a short vertical step so their silhouettes interlock.
      while (heroes.length < maxPeaks) {
        let bestIndex = -1;
        let bestScore = -Infinity;
        for (let i = 0; i < remaining.length; i += 1) {
          const c = remaining[i];
          if (!farEnough(c, heroNodes, heroSep)) continue;
          let attach = false;
          for (const h of heroNodes) {
            const dx = Math.abs(c.x - h.x);
            const dy = Math.abs(c.y - h.y);
            if (dx >= 2.2 && dx <= 4.15 && dy <= 3.05) { attach = true; break; }
          }
          if (!attach) continue;
          const score = c.t * 0.9 + c.h1 * 0.1;
          if (score > bestScore) { bestScore = score; bestIndex = i; }
        }
        if (bestIndex < 0) break;
        const next = remaining.splice(bestIndex, 1)[0];
        heroes.push(next);
        heroNodes.push(next);
      }
    }
    if (!heroes.length && heroSorted.length) heroes.push(heroSorted[0]);
    for (const peak of heroes) {
      const { tx, ty, t, h1, h2, cold, x, y } = peak;
      const snowy = t > 0.3 || (cold && t > 0.2);
      const family = snowy
        ? ['peak_snow_a', 'peak_snow_b', 'peak_snow_c', 'peak_snow_d']
        : ['peak_rock_a', 'peak_rock_b', 'peak_rock_c', 'peak_rock_d'];
      const sprite = chooseVariant(family, placed, x, y, h1, 8.0);
      const scale = (snowy ? 1.4 : 1.34) + t * 0.46 + (h2 - 0.5) * 0.12;
      const f = {
        kind: 'mountain', tx, ty, x, y, sprite, scale,
        flip: false,
        rank: Math.min(0.98, 0.1 + (1 - t) * 0.5 + h1 * 0.05),
        id: `m:${tx}:${ty}:main`,
      };
      list.push(f);
      placed.push(f);
    }

    // 2) Secondary peaks and lower shoulders knit the chain together at
    // mid to close zoom (smaller versions of the hero summits, mixed rock/snow).
    const ridgePlaced = placed.slice();
    const ridgeSorted = ridgeTiles
      .map((idx) => {
        const c = candidate(idx, 17);
        return { ...c, score: c.t * 0.78 + c.h1 * 0.24 };
      })
      .sort((a, b) => (b.score - a.score) || (a.idx - b.idx));
    const maxRidges = Math.max(2, Math.min(12, Math.round(ridgeTiles.length / (size * 0.62))));
    const ridges = pickSpaced(ridgeSorted, maxRidges, Math.max(2.7, size * 0.024), ridgePlaced);
    for (let i = 0; i < ridges.length; i += 1) {
      const r = ridges[i];
      // Mix low connecting ridges with smaller secondary summits; ridges take
      // the lower shoulders and every other slot so they bridge peak feet.
      const lowRidge = r.t < 0.34 || i % 2 === 0;
      let sprite;
      let scale;
      if (lowRidge) {
        sprite = chooseVariant(['ridge_a', 'ridge_b', 'ridge_c'], ridgePlaced, r.x, r.y, r.h1, 6.5);
        scale = 0.9 + r.t * 0.22 + (r.h3 - 0.5) * 0.08;
      } else {
        const snowy = r.t > 0.4 || (r.cold && r.t > 0.3);
        const family = snowy
          ? ['peak_snow_a', 'peak_snow_b', 'peak_snow_c', 'peak_snow_d']
          : ['peak_rock_a', 'peak_rock_b', 'peak_rock_c', 'peak_rock_d'];
        sprite = chooseVariant(family, ridgePlaced, r.x, r.y, r.h2, 6.5);
        scale = 0.84 + r.t * 0.32 + (r.h3 - 0.5) * 0.08;
      }
      const f = {
        kind: 'mountain', tx: r.tx, ty: r.ty, x: r.x, y: r.y, sprite,
        scale,
        flip: false,
        rank: Math.min(0.97, 0.58 + r.h1 * 0.32),
        id: `m:${r.tx}:${r.ty}:ridge`,
      };
      list.push(f);
      ridgePlaced.push(f);
    }

    // 3) Grassy foothill shoulders at the low edge of the range.
    const footSorted = ridgeTiles
      .map((idx) => {
        const c = candidate(idx, 47);
        return { ...c, score: (1 - Math.abs(c.t - 0.2) * 2.2) * 0.7 + c.h1 * 0.3 };
      })
      .filter((c) => c.t < 0.4)
      .sort((a, b) => (b.score - a.score) || (a.idx - b.idx));
    const maxFoot = Math.max(1, Math.min(5, Math.round(ridgeTiles.length / 110)));
    const feet = pickSpaced(footSorted, maxFoot, footSep, ridgePlaced);
    for (const c of feet) {
      const f = {
        kind: 'mountain', tx: c.tx, ty: c.ty, x: c.x, y: c.y,
        sprite: c.h2 < 0.5 ? 'foothill_a' : 'foothill_b',
        scale: 0.84 + c.h1 * 0.16,
        flip: false,
        rank: Math.min(1, 0.9 + c.h1 * 0.1),
        id: `m:${c.tx}:${c.ty}:foot`,
      };
      list.push(f);
    }
  }
  return list;
}

/** LOD cutoff for mountain features: keeps the highest peaks when zoomed out. */
export function mountainLod(zoom) {
  if (zoom < 5) return 0.4;
  if (zoom < 8) return 0.7;
  if (zoom < 9.5) return 0.86;
  return 1;
}
