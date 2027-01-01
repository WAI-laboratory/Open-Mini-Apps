/**
 * Night Street — pure procedural street generation and walking-camera math.
 * No DOM, no canvas.
 *
 * The street is infinite: every 16-metre chunk is hashed from the seed and
 * its index into two buildings, a lamp, a vending machine, overhead lanterns
 * and occasional crosswalks. The same seed always rebuilds the same walk.
 */
import { makeFlicker, moodForSeed } from './lighting.js';

export const CHUNK = 16;
export const ROAD_HALF = 3.3;
export const STREET_HALF = 5.4;
export const EYE = 1.7;
export const WALK_SPEED = 2.3;
export const MAX_LOOK = 0.8;
export const DRAW_CHUNKS = 9;
export const FOG_COLOR = '#1a1435';
export const FOG_START = 14;
export const FOG_RANGE = 95;

export const SEEDS = ['rain', 'neon', 'harbor', 'midnight', 'seoul', 'tokyo', 'lagoon', 'ember', 'velvet', 'orbit'];

export const NEON_COLORS = ['#ff4fa3', '#45e3ff', '#ffb238', '#b07cff', '#6dff9e', '#ff5b4d', '#ffd94a'];
export const NEON_WORDS = ['NOODLE', '24H', 'MOTEL', 'OPEN', 'COFFEE', 'ARCADE', 'KARAOKE', 'BOOKS', 'BAR', 'TEA', 'RAMEN', 'PIZZA', '포차', '약국', 'PC방', '치킨', '라멘', '만화방'];
export const FACADES = ['#1d2130', '#25273a', '#2a2334', '#1e2b33', '#2b2630', '#262b3d', '#31262e', '#1c2538'];
export const WINDOW_COLORS = ['#ffd27a', '#ffc062', '#ffb04d', '#9fd8ff', '#7fe7d0', '#ff9ad5', '#ffe8b0'];
export const SHOP_COLORS = ['#ffd88a', '#ffb45e', '#9fe3ff', '#ff9dc9', '#fff0c4', '#a6f2d8'];
export const AWNING_COLORS = ['#8f2d3f', '#2f6b7a', '#b8802c', '#5a3c82', '#3d7a58', '#7a3b2e'];

export const WINDOW_MARGIN = 0.55;
export const WINDOW_ROW_START = 4.75;
export const WINDOW_ROW_STEP = 2.45;
export const WINDOW_H = 1.25;

export function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

export function mod(value, m) {
  return ((value % m) + m) % m;
}

export function hexToRgb(hex) {
  const value = parseInt(String(hex).slice(1), 16);
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
}

export function rgbToHex(r, g, b) {
  const to = (n) => clamp(Math.round(n), 0, 255);
  return `#${((1 << 24) | (to(r) << 16) | (to(g) << 8) | to(b)).toString(16).slice(1)}`;
}

export function mixHex(a, b, t) {
  const k = clamp(t, 0, 1);
  const left = hexToRgb(a);
  const right = hexToRgb(b);
  return rgbToHex(left[0] + (right[0] - left[0]) * k, left[1] + (right[1] - left[1]) * k, left[2] + (right[2] - left[2]) * k);
}

export function shadeHex(hex, factor) {
  const [r, g, b] = hexToRgb(hex);
  return rgbToHex(r * factor, g * factor, b * factor);
}

export function rgba(hex, alpha) {
  const [r, g, b] = hexToRgb(hex);
  return `rgba(${r},${g},${b},${clamp(alpha, 0, 1).toFixed(3)})`;
}

export function hashString(text) {
  let hash = 2166136261;
  const value = String(text);
  for (let i = 0; i < value.length; i += 1) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

export function mulberry32(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function normalizeSeed(raw) {
  const value = String(raw ?? '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9가-힣-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 24);
  return value || 'rain';
}

function pick(list, rng) {
  return list[Math.floor(rng() * list.length) % list.length];
}

function generateBuilding(seed, index, side) {
  const rng = mulberry32(hashString(`${seed}:${index}:${side}`));
  const gap = 0.5 + rng() * 0.9;
  const z0 = index * CHUNK + gap / 2;
  const z1 = (index + 1) * CHUNK - gap / 2;
  const length = z1 - z0;
  const height = 6.5 + Math.pow(rng(), 1.7) * 17;
  const facade = pick(FACADES, rng);
  const cols = Math.max(2, Math.floor((length - 1.2) / 1.9));
  const rows = clamp(Math.floor((height - 4.4) / WINDOW_ROW_STEP), 1, 7);

  const windows = [];
  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < cols; c += 1) {
      const color = rng() < 0.44 ? pick(WINDOW_COLORS, rng) : null;
      windows.push({ c, r, color });
    }
  }

  const shopColor = rng() < 0.85 ? pick(SHOP_COLORS, rng) : null;
  const awning = rng() < 0.5 ? pick(AWNING_COLORS, rng) : null;

  const signRoll = rng();
  const signCount = signRoll < 0.5 ? 2 : signRoll < 0.88 ? 1 : 0;
  const mood = moodForSeed(seed);
  const leadColors = [mood.primary, mood.primary, mood.secondary, mood.secondary, ...NEON_COLORS];
  const signs = [];
  for (let i = 0; i < signCount; i += 1) {
    const vertical = rng() < 0.5;
    const blade = vertical ? true : rng() < 0.5;
    signs.push({
      text: pick(NEON_WORDS, rng),
      color: pick(leadColors, rng),
      vertical,
      blade,
      y: 3.9 + rng() * Math.max(0.4, Math.min(4.0, height - 6.2)),
      z: z0 + 1.4 + rng() * Math.max(0.4, length - 2.8),
      flicker: makeFlicker(rng),
    });
  }

  const roofBox = rng() < 0.4 ? { w: 1.5 + rng() * 1.6, h: 0.9 + rng() * 1.3, z: z0 + 1.5 + rng() * Math.max(0.4, length - 3) } : null;

  const spec = { side, index, z0, z1, length, height, facade, cols, rows, windows, shopColor, awning, signs, roofBox };

  // Wall-mounted air-conditioning units below selected windows.
  const acUnits = [];
  if (rng() < 0.92) {
    for (const win of windows) {
      if (acUnits.length >= 3) break;
      if (rng() > 0.17) continue;
      const rect = windowRect(spec, win.c, win.r);
      const y = rect.y - rect.h / 2 - 0.37;
      if (y > 3.1 && y < height - 0.6) acUnits.push({ z: rect.z, y, r: win.r, c: win.c });
    }
  }
  spec.acUnits = acUnits;

  // Exterior fire-escape stairs on some taller facades.
  let stairs = null;
  if (height > 9.4 && length > 9.5 && rng() < 0.44) {
    const stairLen = 3.1 + rng() * 0.9;
    const minStart = z0 + 1.1;
    const maxStart = z1 - stairLen - 1.1;
    if (maxStart > minStart) {
      const start = minStart + rng() * (maxStart - minStart);
      stairs = {
        z0: start,
        z1: start + stairLen,
        y: 3.95,
        rows: height > 14.6 ? 2 : 1,
      };
    }
  }
  spec.stairs = stairs;

  const pipe = rng() < 0.72 ? { z: rng() < 0.5 ? z0 + 0.24 : z1 - 0.24, y0: 0, y1: Math.max(3.2, height - 0.25) } : null;
  spec.pipe = pipe;

  return spec;
}

export function windowRect(spec, c, r) {
  const cell = (spec.length - WINDOW_MARGIN * 2) / spec.cols;
  const w = Math.min(1.0, cell * 0.52);
  return {
    z: spec.z0 + WINDOW_MARGIN + (c + 0.5) * cell,
    y: WINDOW_ROW_START + r * WINDOW_ROW_STEP,
    w,
    h: WINDOW_H,
  };
}

export function generateChunk(seed, index) {
  const key = normalizeSeed(seed);
  const left = generateBuilding(key, index, -1);
  const right = generateBuilding(key, index, 1);
  const rng = mulberry32(hashString(`${key}:${index}:road`));
  const lampSide = rng() < 0.5 ? -1 : 1;
  const lamp = rng() < 0.86 ? { side: lampSide, z: index * CHUNK + CHUNK * (0.28 + rng() * 0.44) } : null;
  const lanterns = mod(index, 3) === 1;
  const crosswalk = mod(index, 4) === 0;
  const vending = rng() < 0.32 ? { side: rng() < 0.5 ? -1 : 1, z: index * CHUNK + 2 + rng() * (CHUNK - 4), color: rng() < 0.5 ? '#4fe0ff' : '#ff7ab3' } : null;

  // Overhead power lines: 2-4 sagging bundles crossing the street per chunk.
  const wires = [];
  const wireCount = 2 + Math.floor(rng() * 3);
  for (let i = 0; i < wireCount; i += 1) {
    wires.push({
      z: index * CHUNK + 1.4 + rng() * (CHUNK - 2.8),
      yLeft: 5.3 + rng() * 2.5,
      yRight: 5.3 + rng() * 2.5,
      sag: 0.28 + rng() * 0.42,
      thick: 0.02 + rng() * 0.012,
    });
  }
  const utilityPole = rng() < 0.42
    ? { side: rng() < 0.5 ? -1 : 1, z: index * CHUNK + 1.5 + rng() * (CHUNK - 3), height: 7.4 + rng() * 1.5 }
    : null;

  return { index, left, right, lamp, lanterns, crosswalk, vending, wires, utilityPole };
}

export function chunkRange(camZ) {
  const first = Math.floor((camZ - 2) / CHUNK) - 1;
  const list = [];
  for (let index = first; index < first + DRAW_CHUNKS + 2; index += 1) list.push(index);
  return list;
}

// ------------------------------------------------------------ camera and projection

export function cameraAt(z, yaw = 0, motion = null) {
  const bobX = motion && motion.bobX ? motion.bobX : 0;
  const bobY = motion && motion.bobY ? motion.bobY : 0;
  return {
    x: Math.sin(z * 0.045) * 0.45 + bobX,
    eye: EYE + Math.sin(z * 1.9) * 0.035 + bobY,
    z,
    yaw,
    pitch: motion && motion.pitch ? motion.pitch : 0,
    roll: motion && motion.roll ? motion.roll : 0,
  };
}

export function viewMetrics(width, height) {
  return { f: height * 0.8, horizon: height * 0.5, cx: width / 2, width, height };
}

/** World point → camera space [xc (right), yc (up), zc (depth along look)]. */
export function cameraSpace(cam, x, y, z) {
  const dx = x - cam.x;
  const dz = z - cam.z;
  const sin = Math.sin(cam.yaw);
  const cos = Math.cos(cam.yaw);
  return [dx * cos - dz * sin, y - cam.eye, dx * sin + dz * cos];
}

export function projectCam(metrics, cs) {
  return [metrics.cx + (cs[0] * metrics.f) / cs[2], metrics.horizon - (cs[1] * metrics.f) / cs[2]];
}

export function projectWorld(cam, width, height, x, y, z) {
  const metrics = viewMetrics(width, height);
  const cs = cameraSpace(cam, x, y, z);
  if (cs[2] <= 0.06) return null;
  const [sx, sy] = projectCam(metrics, cs);
  return { x: sx, y: sy, scale: metrics.f / cs[2], depth: cs[2] };
}

/** Exponential smoothing toward a target value. */
export function damp(current, target, rate, dt) {
  return target + (current - target) * Math.exp(-rate * dt);
}

export function clampLook(yaw) {
  return clamp(yaw, -MAX_LOOK, MAX_LOOK);
}

/** Screen-space rain drop update: falls, drifts with the wind, wraps around. */
export function advanceDrop(drop, dt, width, height) {
  drop.y += drop.speed * dt;
  drop.x -= drop.speed * 0.28 * dt;
  if (drop.y > height + 20) {
    drop.y = -30 - drop.seed * 40;
    drop.x = ((drop.seed * 7919 + 13) % 1) * (width + 140) + 40;
  }
  if (drop.x < -30) drop.x += width + 60;
  return drop;
}

export function createDrops(count, width, height, seed = 1) {
  const rng = mulberry32(seed);
  const drops = [];
  for (let i = 0; i < count; i += 1) {
    const s = rng();
    drops.push({
      x: rng() * (width + 120) - 30,
      y: rng() * height,
      len: 12 + rng() * 18,
      speed: 520 + rng() * 340,
      seed: s,
    });
  }
  return drops;
}
