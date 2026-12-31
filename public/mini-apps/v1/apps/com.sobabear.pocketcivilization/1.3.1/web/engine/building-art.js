/**
 * Pocket Civilization — era-aware building, construction and ruin art.
 *
 * Every sprite is drawn procedurally into a 256-unit oblique cell (origin at
 * the building's world foot anchor, -y up, +x east) and cached by the renderer
 * as a small offscreen canvas. Deterministic inputs only: type, era, building
 * id. No DOM access in this module so pure logic stays unit-testable.
 */

import { drawWonderArt } from './wonder-art.js';

export const BUILDING_ART_SIZE = 256;
/** Offscreen cache canvas edge in pixels (256-unit cell drawn at 0.75x). */
export const BUILDING_ART_PX = 192;
/** Bounded shared cache: 192 canvases x 192² x 4B = 28.3 MiB RGBA worst case. */
export const BUILDING_ART_CACHE_LIMIT = 192;
/** Construction progress is quantised into 12 structural steps. */
export const CONSTRUCTION_STEPS = 12;

const TAU = Math.PI * 2;
const SKX = 0.36;
const SKY = 0.27;

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function hashInt(a, b = 0) {
  let h = Math.imul((a | 0) + 0x9e3779b9, 0x85ebca6b) ^ Math.imul((b | 0) + 0x7f4a7c15, 0xc2b2ae35);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  h ^= h >>> 12;
  return h >>> 0;
}

function rnd(seed, k = 0) {
  return (hashInt(seed, k) % 10000) / 10000;
}

function mixC(a, b, t) {
  return [
    Math.round(a[0] + (b[0] - a[0]) * t),
    Math.round(a[1] + (b[1] - a[1]) * t),
    Math.round(a[2] + (b[2] - a[2]) * t),
  ];
}

function shade(c, d) {
  return [clamp(Math.round(c[0] + d), 0, 255), clamp(Math.round(c[1] + d), 0, 255), clamp(Math.round(c[2] + d), 0, 255)];
}

function tintMul(c, m) {
  return [clamp(Math.round(c[0] * m), 0, 255), clamp(Math.round(c[1] * m), 0, 255), clamp(Math.round(c[2] * m), 0, 255)];
}

function css(c, a = 1) {
  if (typeof c === 'string') return c;
  if (a >= 0.999) return `rgb(${c[0] | 0},${c[1] | 0},${c[2] | 0})`;
  return `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a.toFixed(3)})`;
}

// ---------------------------------------------------------------------------
// Canvas primitives
// ---------------------------------------------------------------------------

function pathPoly(ctx, pts) {
  ctx.beginPath();
  ctx.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i += 1) ctx.lineTo(pts[i][0], pts[i][1]);
  ctx.closePath();
}

function fillPoly(ctx, pts, color, alpha = 1) {
  ctx.save();
  ctx.globalAlpha *= alpha;
  ctx.fillStyle = css(color);
  pathPoly(ctx, pts);
  ctx.fill();
  ctx.restore();
}

function fillGrad(ctx, pts, cTop, cBot, y0, y1, alpha = 1) {
  if (y1 - y0 < 0.01) y1 = y0 + 1;
  const g = ctx.createLinearGradient(0, y0, 0, y1);
  g.addColorStop(0, css(cTop));
  g.addColorStop(1, css(cBot));
  ctx.save();
  ctx.globalAlpha *= alpha;
  ctx.fillStyle = g;
  pathPoly(ctx, pts);
  ctx.fill();
  ctx.restore();
}

function strokePoly(ctx, pts, color, width = 1, close = false, alpha = 1) {
  ctx.save();
  ctx.globalAlpha *= alpha;
  ctx.strokeStyle = css(color);
  ctx.lineWidth = width;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i += 1) ctx.lineTo(pts[i][0], pts[i][1]);
  if (close) ctx.closePath();
  ctx.stroke();
  ctx.restore();
}

function line(ctx, x1, y1, x2, y2, color, width = 1, alpha = 1) {
  ctx.save();
  ctx.globalAlpha *= alpha;
  ctx.strokeStyle = css(color);
  ctx.lineWidth = width;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();
  ctx.restore();
}

function ellipse(ctx, cx, cy, rx, ry, color, opts = {}) {
  if (rx <= 0 || ry <= 0) return;
  ctx.save();
  if (opts.alpha != null) ctx.globalAlpha *= opts.alpha;
  if (opts.rot) {
    ctx.translate(cx, cy);
    ctx.rotate(opts.rot);
    ctx.translate(-cx, -cy);
  }
  ctx.fillStyle = css(color);
  ctx.beginPath();
  ctx.ellipse(cx, cy, rx, ry, 0, 0, TAU);
  ctx.fill();
  if (opts.stroke) {
    ctx.strokeStyle = css(opts.stroke);
    ctx.lineWidth = opts.sw || 1;
    ctx.stroke();
  }
  ctx.restore();
}

function roundRect(ctx, x, y, w, h, r, color, opts = {}) {
  const rr = Math.min(r, Math.abs(w) / 2, Math.abs(h) / 2);
  ctx.save();
  if (opts.alpha != null) ctx.globalAlpha *= opts.alpha;
  ctx.fillStyle = css(color);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.lineTo(x + w - rr, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rr);
  ctx.lineTo(x + w, y + h - rr);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
  ctx.lineTo(x + rr, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rr);
  ctx.lineTo(x, y + rr);
  ctx.quadraticCurveTo(x, y, x + rr, y);
  ctx.closePath();
  ctx.fill();
  if (opts.stroke) {
    ctx.strokeStyle = css(opts.stroke);
    ctx.lineWidth = opts.sw || 1;
    ctx.stroke();
  }
  ctx.restore();
}

function clipToPoly(ctx, pts, fn) {
  ctx.save();
  pathPoly(ctx, pts);
  ctx.clip();
  fn();
  ctx.restore();
}

function bilerp(quad, u, v) {
  // quad = [topL, topR, botR, botL]
  const tx = quad[0][0] + (quad[1][0] - quad[0][0]) * u;
  const ty = quad[0][1] + (quad[1][1] - quad[0][1]) * u;
  const bx = quad[3][0] + (quad[2][0] - quad[3][0]) * u;
  const by = quad[3][1] + (quad[2][1] - quad[3][1]) * u;
  return [tx + (bx - tx) * v, ty + (by - ty) * v];
}

function polylineUV(quad, n, fn) {
  const pts = [];
  for (let i = 0; i <= n; i += 1) {
    const [u, v] = fn(i / n);
    pts.push(bilerp(quad, u, v));
  }
  return pts;
}

// ---------------------------------------------------------------------------
// Palettes and material profiles
// ---------------------------------------------------------------------------

const ROOF_TONES = [
  // thatch: primitive / stone
  [[230, 200, 130], [218, 184, 114], [238, 208, 144]],
  [[204, 160, 90], [216, 172, 102], [190, 148, 82]],
  // tile: bronze / iron
  [[204, 108, 72], [218, 122, 82], [188, 94, 64]],
  [[158, 80, 62], [172, 92, 70], [142, 70, 56]],
  // slate: medieval
  [[94, 120, 156], [78, 102, 138], [110, 134, 168]],
  // patina metal: industrial
  [[68, 128, 122], [54, 110, 112], [86, 142, 132]],
];

const WALLS = {
  stone: { lit: [230, 216, 190], mid: [194, 180, 154], shade: [132, 128, 126], dark: [88, 88, 94], joint: [92, 84, 78], hi: [248, 238, 214] },
  stoneCool: { lit: [214, 204, 188], mid: [176, 168, 158], shade: [114, 114, 124], dark: [78, 80, 92], joint: [84, 82, 86], hi: [240, 232, 216] },
  stoneWarm: { lit: [232, 214, 184], mid: [198, 178, 148], shade: [138, 124, 112], dark: [92, 82, 80], joint: [98, 82, 72], hi: [250, 238, 212] },
  brick: { lit: [216, 148, 106], mid: [186, 112, 80], shade: [132, 78, 64], dark: [92, 56, 52], joint: [118, 72, 62], hi: [244, 188, 142] },
  brickDark: { lit: [194, 122, 88], mid: [164, 92, 66], shade: [116, 66, 56], dark: [80, 48, 46], joint: [102, 62, 56], hi: [222, 164, 126] },
  plaster: { lit: [246, 230, 196], mid: [224, 200, 158], shade: [166, 148, 128], dark: [108, 90, 78], joint: [120, 96, 74], hi: [255, 246, 222] },
  plasterWarm: { lit: [240, 214, 172], mid: [212, 182, 138], shade: [156, 132, 110], dark: [102, 82, 70], joint: [116, 90, 70], hi: [255, 238, 204] },
  daub: { lit: [220, 194, 146], mid: [188, 158, 114], shade: [134, 110, 86], dark: [92, 74, 62], joint: [112, 88, 66], hi: [244, 224, 180] },
  timber: { lit: [194, 148, 96], mid: [152, 110, 72], shade: [102, 74, 54], dark: [70, 50, 40], joint: [88, 62, 46], hi: [230, 188, 132] },
  darkTimber: { lit: [146, 106, 72], mid: [110, 78, 54], shade: [78, 56, 44], dark: [54, 40, 36], joint: [66, 48, 38], hi: [190, 146, 102] },
  hide: { lit: [232, 208, 168], mid: [200, 172, 132], shade: [144, 120, 96], dark: [98, 82, 68], joint: [118, 96, 76], hi: [250, 234, 204] },
  canvas: { lit: [246, 234, 204], mid: [222, 204, 166], shade: [164, 148, 122], dark: [108, 96, 82], joint: [130, 110, 86], hi: [255, 248, 228] },
  strawWall: { lit: [224, 196, 130], mid: [192, 160, 96], shade: [140, 112, 68], dark: [96, 78, 52], joint: [124, 96, 58], hi: [246, 222, 158] },
  iron: { lit: [132, 140, 148], mid: [96, 104, 114], shade: [66, 72, 84], dark: [44, 48, 58], joint: [58, 62, 70], hi: [196, 206, 214] },
};

const ROOF_META = {
  thatch: { line: -70, hi: 56 },
  tile: { line: -74, hi: 50 },
  slate: { line: -70, hi: 54 },
  metal: { line: -72, hi: 56 },
};

const C = {
  soot: [54, 46, 44],
  char: [66, 48, 40],
  charLight: [96, 72, 58],
  iron: [82, 88, 98],
  ironLight: [150, 158, 168],
  gold: [238, 196, 104],
  goldLight: [255, 232, 160],
  warmGlow: [255, 196, 108],
  amber: [244, 198, 110],
  glass: [116, 160, 178],
  leaf: [120, 152, 86],
  leafLight: [166, 190, 112],
  rope: [206, 184, 144],
  redCloth: [196, 84, 66],
  blueCloth: [84, 118, 164],
  creamCloth: [244, 228, 192],
  tealCloth: [76, 142, 136],
  water: [164, 210, 214],
  waterLight: [218, 242, 240],
};

function roofPalette(material, era, finish, seed = 0) {
  const idx = clamp(Math.floor(era || 0), 0, 5);
  const base = ROOF_TONES[idx][Math.abs(finish | 0) % 3];
  const jitter = ((seed % 7) - 3) * 3;
  const main = shade(base, jitter);
  const meta = ROOF_META[material] || ROOF_META.tile;
  return {
    material,
    main,
    hi: shade(main, meta.hi),
    lit: shade(main, meta.hi - 14),
    mid: shade(main, -12),
    shade: shade(main, meta.line * 0.62),
    deep: shade(main, meta.line),
    line: shade(main, meta.line),
    snow: [244, 240, 228],
  };
}

export function roofMaterialForEra(era) {
  const e = clamp(Math.floor(era || 0), 0, 5);
  return e <= 1 ? 'thatch' : e <= 3 ? 'tile' : e === 4 ? 'slate' : 'metal';
}

/**
 * Uniform visual scale around the foot anchor per type/era so miniature
 * buildings keep the atlas footprint and read clearly at z=6.2..26.
 */
export function buildingArtScale(type, era) {
  const e = clamp(Math.floor(Number(era) || 0), 0, 5);
  switch (type) {
    case 'tent': return 1.4;
    case 'house': return 1.22;
    case 'farm': return 1.2;
    case 'lumberCamp': return e <= 1 ? 1.14 : e <= 3 ? 1.08 : 1.05;
    case 'mine': return 1.22;
    case 'storage': return 1.12;
    case 'market': return e <= 1 ? 1.18 : e <= 3 ? 1.06 : 1;
    case 'workshop': return e <= 1 ? 1.18 : e === 2 || e === 3 ? 1.08 : e === 4 ? 1.08 : 1;
    case 'blacksmith': return e === 0 ? 1.16 : e <= 3 ? 1.1 : e === 4 ? 1.08 : 1.03;
    case 'barracks': return e <= 1 ? 1.1 : 1.04;
    case 'watchtower': return e <= 1 ? 1.12 : e <= 3 ? 1.06 : e === 4 ? 1.05 : 1;
    case 'harbor': return 1;
    case 'townHall': return e <= 1 ? 1.16 : e === 2 ? 1.08 : 1;
    case 'castle': return 1;
    default: return 1;
  }
}

function wallPalette(name, finish = 0) {
  const pal = WALLS[name] || WALLS.stone;
  if (!finish) return pal;
  const shift = (Math.abs(finish | 0) % 3 - 1) * 6;
  return {
    ...pal,
    lit: shade(pal.lit, shift),
    mid: shade(pal.mid, shift),
    hi: shade(pal.hi, shift),
  };
}

function typeSeed(type) {
  let h = 0;
  for (let i = 0; i < type.length; i += 1) h = (Math.imul(h, 31) + type.charCodeAt(i)) | 0;
  return h >>> 0;
}

/**
 * Public deterministic profile for every building / era / id (pure logic).
 *
 * The cache key is kind | type | era | finish | variant (+ construction
 * bucket). Every visual input used while painting a frame — roof palette
 * jitter (seed), gable/door direction, mirror, textures, anchors — is derived
 * from those keyed fields, never from the raw building id. Two different ids
 * that share a key therefore share one deterministic frame (and still keep
 * the full 3 finishes × 4 variants neighbourhood variety).
 */
export function buildingArtProfile(type, era, buildingId = 0) {
  const e = clamp(Math.floor(Number(era) || 0), 0, 5);
  const id = Math.abs(buildingId | 0);
  const finish = id % 3;
  const variant = (hashInt(id, e * 17 + 3) >>> 0) % 4;
  const seed = hashInt(typeSeed(type) + finish * 977 + variant * 131, e * 53 + 7);
  return {
    type,
    id,
    era: e,
    group: e >= 4 ? 2 : e >= 2 ? 1 : 0,
    sub: e % 2,
    finish,
    variant,
    mirror: (variant & 1) === 0 ? 1 : -1,
    roofMaterial: roofMaterialForEra(e),
    seed,
  };
}

export function constructionBucket(progress) {
  const p = clamp(Number(progress) || 0, 0, 1);
  return Math.min(CONSTRUCTION_STEPS - 1, Math.floor(p * CONSTRUCTION_STEPS));
}

export function buildingArtCacheKey(kind, type, era, buildingId = 0, progress = 1) {
  const prof = buildingArtProfile(type, era, buildingId);
  const base = `${prof.type}|${prof.era}|${prof.finish}|${prof.variant}`;
  if (kind === 'construction') return `c|${base}|${constructionBucket(progress)}`;
  if (kind === 'ruin') return `r|${base}`;
  return `b|${base}`;
}

/** World footprint scale keys kept from the atlas entries. */
const FOOT_META = {
  tent: { w: 1.36, h: 1.36, shadow: 0.96 },
  house: { w: 1.48, h: 1.5, shadow: 1.06 },
  farm: { w: 1.0, h: 1.0, shadow: 0.72 },
  lumberCamp: { w: 1.66, h: 1.56, shadow: 1.12 },
  mine: { w: 1.6, h: 1.55, shadow: 1.05 },
  storage: { w: 1.56, h: 1.56, shadow: 1.06 },
  market: { w: 2.06, h: 2.0, shadow: 1.3 },
  workshop: { w: 1.72, h: 1.68, shadow: 1.14 },
  blacksmith: { w: 1.68, h: 1.82, shadow: 1.12 },
  barracks: { w: 2.12, h: 2.05, shadow: 1.32 },
  watchtower: { w: 1.62, h: 2.15, shadow: 0.86 },
  harbor: { w: 1.72, h: 1.66, shadow: 1.1 },
  townHall: { w: 2.32, h: 2.36, shadow: 1.4 },
  castle: { w: 2.86, h: 2.82, shadow: 1.68 },
};

// ---------------------------------------------------------------------------
// Surface textures
// ---------------------------------------------------------------------------

function stoneTexture(ctx, pts, x0, x1, yTop, yBase, pal, opts = {}) {
  if (yBase - yTop < 4) return;
  const rowH = opts.rowH || 11;
  const colW = opts.colW || 17;
  const seed = opts.seed || 1;
  const side = Boolean(opts.side);
  const dx = opts.dx || 0;
  const dy = opts.dy || 0;
  const alpha = opts.alpha ?? 0.58;
  clipToPoly(ctx, pts, () => {
    const rows = Math.ceil((yBase - yTop) / rowH) + 1;
    for (let r = 0; r < rows; r += 1) {
      const y = yTop + r * rowH;
      const jit = (rnd(seed, r * 3 + 1) - 0.5) * 1.4;
      if (side) {
        line(ctx, x0, y + jit, x0 + dx, y - dy + jit, pal.joint, 1.1, alpha);
        for (let k = 0; k < 6; k += 1) {
          const u = (k + (r % 2) * 0.5) / 6;
          if (u > 1) continue;
          if (rnd(seed, r * 31 + k) > 0.82) continue;
          const px = x0 + dx * u;
          const py = y - dy * u;
          line(ctx, px, py - rowH + 0.8, px, py, pal.joint, 0.9, alpha * 0.8);
        }
      } else {
        line(ctx, x0, y + jit, x1, y + jit, pal.joint, 1.1, alpha);
        if (r > 0) {
          const off = (r % 2) * colW * 0.5;
          for (let x = x0 + off - colW; x < x1 + colW; x += colW) {
            const h1 = rnd(seed, r * 37 + Math.round(x / 5));
            if (h1 > 0.84) continue;
            const jx = x + (h1 - 0.5) * 4;
            if (jx > x0 + 1 && jx < x1 - 1) {
              line(ctx, jx, y - rowH + 0.7, jx, y + 0.5, pal.joint, 1.0, alpha * 0.8);
            }
            if (h1 > 0.62) {
              ctx.fillStyle = css(h1 > 0.78 ? pal.lit : pal.dark, h1 > 0.78 ? 0.16 : 0.09);
              const bx0 = Math.max(x0, x - colW * 0.5 + 1);
              const bx1 = Math.min(x1, x + colW * 0.5 - 1);
              const by0 = Math.max(yTop, y - rowH + 1);
              const by1 = Math.min(yBase, y - 1);
              if (bx1 > bx0 && by1 > by0) ctx.fillRect(bx0, by0, bx1 - bx0, by1 - by0);
            }
          }
        }
      }
    }
    // Sunlit left/top edge inside the stone face.
    if (!side) {
      line(ctx, x0 + 1.5, yTop + 1, x0 + 1.5, yBase - 1, pal.hi, 1.3, 0.28);
      line(ctx, x0 + 1, yTop + 1.2, x1 - 1, yTop + 1.2, pal.hi, 1.2, 0.24);
    }
  });
}

function brickTexture(ctx, pts, x0, x1, yTop, yBase, pal, opts = {}) {
  if (yBase - yTop < 4) return;
  const rowH = opts.rowH || 7;
  const colW = opts.colW || 13;
  const seed = opts.seed || 1;
  const side = Boolean(opts.side);
  const dx = opts.dx || 0;
  const dy = opts.dy || 0;
  const alpha = opts.alpha ?? 0.52;
  clipToPoly(ctx, pts, () => {
    const rows = Math.ceil((yBase - yTop) / rowH) + 1;
    for (let r = 0; r < rows; r += 1) {
      const y = yTop + r * rowH;
      if (side) {
        line(ctx, x0, y, x0 + dx, y - dy, pal.joint, 1.0, alpha);
        for (let k = 0; k < 5; k += 1) {
          const u = (k + (r % 2) * 0.5) / 5;
          if (u > 1) continue;
          const px = x0 + dx * u;
          const py = y - dy * u;
          line(ctx, px, py - rowH + 0.6, px, py, pal.joint, 0.9, alpha * 0.8);
        }
      } else {
        line(ctx, x0, y, x1, y, pal.joint, 1.0, alpha);
        const off = (r % 2) * colW * 0.5;
        for (let x = x0 + off - colW; x < x1 + colW; x += colW) {
          const h1 = rnd(seed, r * 41 + Math.round(x / 4));
          if (h1 < 0.88) {
            const jx = x + (h1 - 0.5) * 2;
            if (jx > x0 + 0.8 && jx < x1 - 0.8) line(ctx, jx, y - rowH + 0.5, jx, y, pal.joint, 0.95, alpha * 0.85);
          }
          if (h1 > 0.58) {
            ctx.fillStyle = css(h1 > 0.8 ? pal.lit : pal.dark, h1 > 0.8 ? 0.22 : 0.14);
            const bx0 = Math.max(x0, x - colW * 0.5 + 0.8);
            const bx1 = Math.min(x1, x + colW * 0.5 - 0.8);
            const by0 = Math.max(yTop, y - rowH + 0.8);
            const by1 = Math.min(yBase, y - 0.8);
            if (bx1 > bx0 && by1 > by0) ctx.fillRect(bx0, by0, bx1 - bx0, by1 - by0);
          }
        }
      }
    }
    if (!side) {
      line(ctx, x0 + 1.2, yTop + 1, x0 + 1.2, yBase - 1, pal.hi, 1.2, 0.22);
      line(ctx, x0 + 1, yTop + 1, x1 - 1, yTop + 1, pal.hi, 1.1, 0.2);
    }
  });
}

function plasterTexture(ctx, pts, x0, x1, yTop, yBase, pal, seed) {
  clipToPoly(ctx, pts, () => {
    for (let i = 0; i < 9; i += 1) {
      const px = x0 + rnd(seed, i * 3) * (x1 - x0);
      const py = yTop + rnd(seed, i * 3 + 1) * (yBase - yTop);
      const rx = 8 + rnd(seed, i * 3 + 2) * 18;
      ellipse(ctx, px, py, rx, rx * 0.5, rnd(seed, i) > 0.5 ? pal.hi : pal.dark, { alpha: 0.08 });
    }
    line(ctx, x0 + 1.4, yTop + 1, x0 + 1.4, yBase - 1, pal.hi, 1.4, 0.28);
  });
}

function plankTexture(ctx, pts, x0, x1, yTop, yBase, pal, opts = {}) {
  const step = opts.step || 8;
  const vertical = opts.vertical !== false;
  const seed = opts.seed || 1;
  clipToPoly(ctx, pts, () => {
    if (vertical) {
      for (let x = x0 + step; x < x1; x += step) {
        const jit = (rnd(seed, Math.round(x)) - 0.5) * 1.6;
        line(ctx, x + jit, yTop, x + jit, yBase, pal.joint, 1.3, 0.52);
        line(ctx, x + jit - 1.1, yTop, x + jit - 1.1, yBase, pal.hi, 0.9, 0.22);
      }
    } else {
      for (let y = yTop + step; y < yBase; y += step) {
        line(ctx, x0, y, x1, y, pal.joint, 1.3, 0.5);
        line(ctx, x0, y - 1.1, x1, y - 1.1, pal.hi, 0.9, 0.22);
      }
      for (let k = 0; k < 5; k += 1) {
        const kx = x0 + 4 + ((k * 37 + seed) % Math.max(8, x1 - x0 - 8));
        const ky = yTop + 5 + ((k * 53 + seed) % Math.max(8, yBase - yTop - 10));
        ellipse(ctx, kx, ky, 2.0, 1.3, pal.dark, { alpha: 0.35 });
      }
    }
  });
}

function wattleTexture(ctx, pts, x0, x1, yTop, yBase, pal, seed) {
  clipToPoly(ctx, pts, () => {
    const step = 9;
    for (let x = x0 - (yBase - yTop); x < x1; x += step) {
      line(ctx, x, yBase, x + (yBase - yTop), yTop, pal.joint, 1.5, 0.32);
      line(ctx, x + (yBase - yTop), yBase, x, yTop, pal.joint, 1.5, 0.32);
    }
    for (let i = 0; i < 5; i += 1) {
      const px = x0 + rnd(seed, i * 5) * (x1 - x0);
      const py = yTop + rnd(seed, i * 5 + 1) * (yBase - yTop);
      ellipse(ctx, px, py, 10 + rnd(seed, i) * 10, 5, pal.dark, { alpha: 0.1 });
    }
  });
}

function paintWalls(ctx, g, mat, pal, seed) {
  // Front face (sunlit, south).
  fillGrad(ctx, g.front, pal.lit, pal.mid, g.yT, g.yB);
  // Side face (shaded, east).
  fillGrad(ctx, g.side, pal.mid, pal.shade, g.yT, g.yB);
  if (mat === 'stone' || mat === 'stoneCool' || mat === 'stoneWarm') {
    stoneTexture(ctx, g.front, g.xL, g.xR, g.yT, g.yB, pal, { seed });
    stoneTexture(ctx, g.side, g.xR, g.xR + g.sideDx, g.yT, g.yB, pal, {
      seed: seed + 7, side: true, dx: g.sideDx, dy: g.sideDy, alpha: 0.5,
    });
  } else if (mat === 'brick' || mat === 'brickDark') {
    brickTexture(ctx, g.front, g.xL, g.xR, g.yT, g.yB, pal, { seed });
    brickTexture(ctx, g.side, g.xR, g.xR + g.sideDx, g.yT, g.yB, pal, {
      seed: seed + 9, side: true, dx: g.sideDx, dy: g.sideDy, alpha: 0.46,
    });
  } else if (mat === 'plaster' || mat === 'plasterWarm' || mat === 'daub') {
    plasterTexture(ctx, g.front, g.xL, g.xR, g.yT, g.yB, pal, seed);
  } else if (mat === 'planks' || mat === 'timber') {
    const p = pal;
    plankTexture(ctx, g.front, g.xL, g.xR, g.yT, g.yB, p, { seed, vertical: true });
    plankTexture(ctx, g.side, g.xR, g.xR + g.sideDx, g.yT, g.yB, p, { seed: seed + 3, vertical: true });
  } else if (mat === 'wattle') {
    wattleTexture(ctx, g.front, g.xL, g.xR, g.yT, g.yB, pal, seed);
  }
  // Front/side corner separation.
  line(ctx, g.xR, g.yB, g.xR, g.yT, pal.dark, 1.8, 0.42);
  line(ctx, g.xR - 1.1, g.yB, g.xR - 1.1, g.yT, pal.hi, 1.0, 0.28);
}

function wallGeom(cx, baseY, w, h, d) {
  const xL = cx - w / 2;
  const xR = cx + w / 2;
  const yB = baseY;
  const yT = baseY - h;
  const dx = d * SKX;
  const dy = d * SKY;
  return {
    cx, baseY, w, h, d, xL, xR, yB, yT,
    sideDx: dx,
    sideDy: dy,
    front: [[xL, yB], [xR, yB], [xR, yT], [xL, yT]],
    side: [[xR, yB], [xR + dx, yB - dy], [xR + dx, yT - dy], [xR, yT]],
  };
}

function drawTimberBeams(ctx, g, opt = {}) {
  const col = opt.color || WALLS.darkTimber;
  const top = opt.topY ?? g.yT;
  const bottom = opt.bottomY ?? g.yB;
  const posts = opt.posts ?? [0, 0.5, 1];
  const beams = opt.beams ?? [0, 0.5, 1];
  const width = opt.width || 4.4;
  for (const f of beams) {
    const y = top + (bottom - top) * f;
    line(ctx, g.xL, y, g.xR, y, col.dark, width, 0.95);
    line(ctx, g.xL, y - width * 0.42, g.xR, y - width * 0.42, col.lit, Math.max(1.2, width * 0.3), 0.85);
  }
  // side beam continuations
  for (const f of beams) {
    const y = top + (bottom - top) * f;
    line(ctx, g.xR, y, g.xR + g.sideDx, y - g.sideDy, col.dark, width * 0.85, 0.9);
  }
  for (const f of posts) {
    const x = g.xL + (g.xR - g.xL) * f;
    line(ctx, x, top, x, bottom, col.dark, width, 0.95);
    line(ctx, x - width * 0.38, top, x - width * 0.38, bottom, col.lit, Math.max(1.2, width * 0.3), 0.82);
  }
  // Side corner post.
  line(ctx, g.xR, top, g.xR, bottom, col.dark, width, 0.92);
  line(ctx, g.xR + g.sideDx, top - g.sideDy, g.xR + g.sideDx, bottom - g.sideDy, col.dark, width * 0.8, 0.86);
  if (opt.braces !== false) {
    const h = bottom - top;
    const brace = (x0, y0, x1, y1) => {
      line(ctx, x0, y0, x1, y1, col.dark, width * 0.72, 0.82);
      line(ctx, x0 + 0.8, y0 + 1.2, x1 + 0.8, y1 + 1.2, col.lit, 1.1, 0.35);
    };
    const bx = (g.xR - g.xL) * 0.2;
    brace(g.xL + 2, bottom - 1, g.xL + bx, top + h * 0.5);
    if (opt.symmetric) brace(g.xR - 2, bottom - 1, g.xR - bx, top + h * 0.5);
    if (opt.upperBrace) brace(g.xL + 2, top + h * 0.55, g.xL + bx, top + 1);
  }
}

function drawPlinth(ctx, g, mat, pal, height = 9, opt = {}) {
  const p = wallGeom(g.cx, g.yB, g.w + (opt.widen ?? 4), height, g.d + (opt.deep ?? 2));
  p.yB = g.yB + 1;
  p.yT = g.yB - height;
  p.front = [[p.xL, p.yB], [p.xR, p.yB], [p.xR, p.yT], [p.xL, p.yT]];
  p.side = [[p.xR, p.yB], [p.xR + p.sideDx, p.yB - p.sideDy], [p.xR + p.sideDx, p.yT - p.sideDy], [p.xR, p.yT]];
  fillGrad(ctx, p.front, pal.lit, pal.mid, p.yT, p.yB);
  fillGrad(ctx, p.side, pal.mid, pal.shade, p.yT, p.yB);
  if (mat === 'brick') {
    brickTexture(ctx, p.front, p.xL, p.xR, p.yT, p.yB, pal, { seed: 71, rowH: 7, colW: 13 });
    brickTexture(ctx, p.side, p.xR, p.xR + p.sideDx, p.yT, p.yB, pal, { side: true, dx: p.sideDx, dy: p.sideDy, seed: 72 });
  } else {
    stoneTexture(ctx, p.front, p.xL, p.xR, p.yT, p.yB, pal, { seed: 73, rowH: height > 18 ? 10 : 8, colW: 15 });
    stoneTexture(ctx, p.side, p.xR, p.xR + p.sideDx, p.yT, p.yB, pal, { side: true, dx: p.sideDx, dy: p.sideDy, seed: 74 });
  }
  line(ctx, p.xL, p.yT, p.xR, p.yT, pal.hi, 1.6, 0.5);
  line(ctx, p.xR, p.yT, p.xR + p.sideDx, p.yT - p.sideDy, pal.lit, 1.2, 0.28);
  return p;
}

// ---------------------------------------------------------------------------
// Roof surfaces
// ---------------------------------------------------------------------------

function roofSurface(ctx, quad, pal, material, opts = {}) {
  const seed = opts.seed || 1;
  const cols = opts.cols || 14;
  const rows = opts.rows || 6;
  const [tl, tr, br, bl] = quad;
  const yTop = Math.min(tl[1], tr[1]);
  const yBot = Math.max(bl[1], br[1]);
  // Base gradient.
  const topC = opts.flat ? pal.main : mixC(pal.hi, pal.main, opts.dark ? 0.72 : 0.36);
  const botC = opts.dark ? pal.deep : pal.mid;
  fillGrad(ctx, [tl, tr, br, bl], topC, botC, yTop, yBot);
  clipToPoly(ctx, [tl, tr, br, bl], () => {
    if (material === 'thatch') {
      const n = Math.max(12, cols * 2);
      for (let i = 0; i < n; i += 1) {
        const u = (i + 0.5) / n + (rnd(seed, i) - 0.5) * 0.02;
        const lean = (rnd(seed, i + 40) - 0.5) * 0.05;
        const p0 = bilerp(quad, u, 0.03);
        const p1 = bilerp(quad, u + lean, 0.96);
        line(ctx, p0[0], p0[1], p1[0], p1[1], i % 2 ? pal.line : pal.hi, i % 2 ? 1.6 : 1.2, i % 2 ? 0.3 : 0.32);
      }
      for (let r = 1; r < rows; r += 1) {
        const v = r / rows;
        const wave = polylineUV(quad, 14, (u) => [u, v + Math.sin(u * 16 + r * 1.7) * 0.016]);
        strokePoly(ctx, wave, pal.line, 1.8, false, 0.36);
        strokePoly(ctx, wave.map((p) => [p[0], p[1] - 1.5]), pal.hi, 1.0, false, 0.3);
      }
      // Straw ridge streaks.
      for (let i = 0; i < 20; i += 1) {
        const p = bilerp(quad, rnd(seed, i + 80), 0.1 + rnd(seed, i + 90) * 0.8);
        line(ctx, p[0], p[1], p[0] + 4 + rnd(seed, i) * 5, p[1] + 1.2, pal.line, 1.3, 0.3);
      }
    } else if (material === 'tile') {
      // Individual tile tint patches.
      for (let r = 0; r < rows; r += 1) {
        for (let c = 0; c < cols; c += 1) {
          const h1 = rnd(seed, r * 67 + c * 13 + 5);
          if (h1 < 0.42) continue;
          const u0 = c / cols;
          const u1 = (c + 1) / cols;
          const v0 = r / rows;
          const v1 = (r + 1) / rows;
          const patch = [bilerp(quad, u0, v0), bilerp(quad, u1, v0), bilerp(quad, u1, v1), bilerp(quad, u0, v1)];
          fillPoly(ctx, patch, h1 > 0.76 ? pal.hi : pal.line, h1 > 0.76 ? 0.2 : 0.17);
        }
      }
      // Vertical tile ribs and horizontal course lips.
      for (let c = 0; c <= cols; c += 1) {
        const u = c / cols;
        const a = bilerp(quad, u, 0.02);
        const b = bilerp(quad, u, 0.98);
        line(ctx, a[0], a[1], b[0], b[1], pal.line, 1.2, 0.34);
        const a2 = bilerp(quad, Math.min(1, u + 0.018), 0.06);
        line(ctx, a2[0], a2[1], b[0] + 1, b[1], pal.hi, 0.9, 0.25);
      }
      for (let r = 1; r <= rows; r += 1) {
        const v = r / rows;
        const wave = polylineUV(quad, Math.max(10, cols * 2), (u) => [u, v + Math.sin(u * cols * Math.PI * 2) * 0.012]);
        strokePoly(ctx, wave, pal.line, 1.7, false, r === rows ? 0.62 : 0.42);
        if (r < rows) strokePoly(ctx, wave.map((p) => [p[0], p[1] - 1.5]), pal.hi, 0.95, false, 0.26);
      }
      // Scalloped eave lip.
      for (let c = 0; c < cols; c += 1) {
        const u0 = c / cols;
        const u1 = (c + 1) / cols;
        const a = bilerp(quad, u0, 1.0);
        const b = bilerp(quad, u1, 1.0);
        const mid = bilerp(quad, (u0 + u1) / 2, 1.03);
        ctx.save();
        ctx.strokeStyle = css(pal.deep, 0.7);
        ctx.lineWidth = 1.7;
        ctx.beginPath();
        ctx.moveTo(a[0], a[1]);
        ctx.quadraticCurveTo(mid[0], mid[1] + 2.4, b[0], b[1]);
        ctx.stroke();
        ctx.restore();
      }
    } else if (material === 'slate') {
      for (let r = 0; r < rows; r += 1) {
        const off = (r % 2) * 0.5;
        for (let c = 0; c < cols; c += 1) {
          const h1 = rnd(seed, r * 73 + c * 19 + 3);
          if (h1 > 0.84) {
            const u0 = (c + off) / cols;
            const u1 = (c + off + 0.92) / cols;
            if (u1 > 1.01) continue;
            const v0 = r / rows;
            const v1 = (r + 0.94) / rows;
            const patch = [bilerp(quad, u0, v0), bilerp(quad, u1, v0), bilerp(quad, u1, v1), bilerp(quad, u0, v1)];
            fillPoly(ctx, patch, h1 > 0.93 ? pal.hi : pal.line, h1 > 0.93 ? 0.24 : 0.18);
          }
        }
      }
      for (let r = 1; r <= rows; r += 1) {
        const v = r / rows;
        const wave = polylineUV(quad, 12, (u) => [u, v + Math.sin(u * 9 + r) * 0.008]);
        strokePoly(ctx, wave, pal.line, 1.6, false, r === rows ? 0.58 : 0.38);
        if (r < rows) strokePoly(ctx, wave.map((p) => [p[0], p[1] - 1.4]), pal.hi, 0.9, false, 0.24);
      }
      for (let r = 0; r < rows; r += 1) {
        const off = (r % 2) * 0.5;
        for (let c = 0; c < cols; c += 1) {
          const u = (c + off) / cols;
          const a = bilerp(quad, u, r / rows);
          const b = bilerp(quad, u, (r + 1) / rows);
          if ((c + r) % 3 === 0) line(ctx, a[0], a[1], b[0], b[1], pal.line, 1.1, 0.3);
        }
      }
    } else if (material === 'metal') {
      // Standing seams.
      for (let c = 0; c <= cols; c += 1) {
        const u = c / cols;
        const a = bilerp(quad, u, 0.0);
        const b = bilerp(quad, u, 1.0);
        line(ctx, a[0], a[1], b[0], b[1], pal.line, 1.8, 0.46);
        const a2 = bilerp(quad, Math.min(1, u + 0.022), 0.0);
        const b2 = bilerp(quad, Math.min(1, u + 0.022), 1.0);
        line(ctx, a2[0], a2[1], b2[0], b2[1], pal.hi, 1.2, 0.46);
      }
      // Horizontal lap seams + rivets.
      for (let r = 1; r <= 2; r += 1) {
        const v = r / 3;
        const a = bilerp(quad, 0, v);
        const b = bilerp(quad, 1, v);
        line(ctx, a[0], a[1], b[0], b[1], pal.line, 1.4, 0.34);
        for (let c = 1; c < cols; c += 1) {
          const p = bilerp(quad, c / cols + 0.02, v);
          ellipse(ctx, p[0], p[1] - 1.1, 1.1, 1.1, pal.hi, { alpha: 0.65 });
        }
      }
      // Patina blotches + specular streak.
      for (let i = 0; i < 14; i += 1) {
        const p = bilerp(quad, rnd(seed, i * 3 + 1), 0.12 + rnd(seed, i * 3 + 2) * 0.78);
        ellipse(ctx, p[0], p[1], 5 + rnd(seed, i + 70) * 7, 2 + rnd(seed, i + 71) * 3, rnd(seed, i) > 0.55 ? pal.hi : pal.line, { alpha: 0.14 });
      }
      const s0 = bilerp(quad, 0.18, 0.08);
      const s1 = bilerp(quad, 0.34, 0.08);
      const s2 = bilerp(quad, 0.52, 0.92);
      const s3 = bilerp(quad, 0.36, 0.92);
      fillPoly(ctx, [s0, s1, s2, s3], [255, 255, 244], 0.09);
    }
  });
  if (opts.fringe && material === 'thatch') {
    for (let i = 0; i < Math.max(18, cols * 2); i += 1) {
      const u = (i + 0.5) / Math.max(18, cols * 2);
      const p = bilerp(quad, u, 0.985);
      const drop = 3 + rnd(seed, i + 200) * 5;
      line(ctx, p[0], p[1], p[0] + (rnd(seed, i + 210) - 0.5) * 4, p[1] + drop, i % 2 ? pal.main : pal.line, 1.8, 0.72);
    }
  }
}

function roofEaves(ctx, eaveL, eaveR, eaveBR, eaveBL, pal, material, opt = {}) {
  const thick = material === 'thatch' ? 4.6 : material === 'metal' ? 3.2 : 4.0;
  line(ctx, eaveL[0], eaveL[1] + 1.6, eaveR[0], eaveR[1] + 1.6, pal.deep, thick, 0.95);
  line(ctx, eaveR[0], eaveR[1] + 1.4, eaveBR[0], eaveBR[1] + 1.4, pal.line, thick * 0.9, 0.95);
  line(ctx, eaveL[0], eaveL[1] + 0.2, eaveBL[0], eaveBL[1] + 0.2, pal.shade, 2.6, 0.85);
  line(ctx, eaveL[0] + 1, eaveL[1] - 1.2, eaveR[0] - 1, eaveR[1] - 1.2, pal.hi, 1.6, material === 'thatch' ? 0.55 : 0.7);
  if (material === 'metal' || material === 'slate') {
    line(ctx, eaveL[0] + 2, eaveL[1] + 2.2, eaveR[0] - 2, eaveR[1] + 2.2, pal.hi, 1.0, 0.32);
  }
  if (opt.ridge) {
    const { ridgeL, ridgeR } = opt;
    line(ctx, ridgeL[0], ridgeL[1], ridgeR[0], ridgeR[1], pal.hi, 3.6, 0.75);
    line(ctx, ridgeL[0], ridgeL[1] + 3, ridgeR[0], ridgeR[1] + 3, pal.deep, 2.6, 0.85);
    line(ctx, ridgeL[0] - 2, ridgeL[1] - 2.6, ridgeR[0] + 2, ridgeR[1] - 2.6, pal.hi, 1.2, 0.5);
  }
}

function hipRoof(ctx, g, roofH, ov, pal, material, opts = {}) {
  const w = opts.w ?? g.w;
  const d = opts.d ?? g.d;
  const cx = opts.cx ?? g.cx;
  const yBase = (opts.baseY ?? g.yT) + (opts.lift || 0);
  const ww = w / 2 + ov;
  const dx = d * SKX;
  const dy = d * SKY;
  const eaveL = [cx - ww, yBase];
  const eaveR = [cx + ww, yBase];
  const eaveBL = [cx - ww + dx, yBase - dy];
  const eaveBR = [cx + ww + dx, yBase - dy];
  const ridgeY = yBase - roofH;
  const ridgeHalf = Math.max(opts.minRidge ?? 8, ww * (opts.ridgeFrac ?? 0.46));
  const midX = cx + dx * 0.5;
  const ridgeL = [midX - ridgeHalf, ridgeY];
  const ridgeR = [midX + ridgeHalf, ridgeY];
  const cols = opts.cols || Math.max(8, Math.round((ww * 2) / 12));
  const rows = opts.rows || Math.max(4, Math.round(roofH / 10));
  const seed = opts.seed || 1;
  // West hip (lit sliver).
  roofSurface(ctx, [ridgeL, ridgeL, eaveBL, eaveL], pal, material, {
    cols: Math.max(3, Math.round(cols * 0.4)), rows, seed: seed + 3, light: true,
  });
  // East hip (shade).
  roofSurface(ctx, [ridgeR, ridgeR, eaveBR, eaveR], pal, material, {
    cols: Math.max(3, Math.round(cols * 0.4)), rows, seed: seed + 5, dark: true,
  });
  // South slope.
  roofSurface(ctx, [ridgeL, ridgeR, eaveR, eaveL], pal, material, {
    cols, rows, seed, fringe: true,
  });
  roofEaves(ctx, eaveL, eaveR, eaveBR, eaveBL, pal, material, { ridge: true, ridgeL, ridgeR });
  if (material === 'thatch' && opts.ridgePoles !== false) {
    // Exposed ridge poles poking out on primitive roofs.
    line(ctx, ridgeL[0] - 5, ridgeL[1] + 2, ridgeR[0] + 6, ridgeR[1] + 2, WALLS.darkTimber.dark, 2.4, 0.8);
  }
  return { eaveL, eaveR, eaveBL, eaveBR, ridgeL, ridgeR, yBase, ridgeY };
}

function gableRoof(ctx, g, roofH, ov, pal, material, opts = {}) {
  const w = opts.w ?? g.w;
  const d = opts.d ?? g.d;
  const cx = opts.cx ?? g.cx;
  const yBase = opts.baseY ?? g.yT;
  const apexShift = opts.apexShift || 0;
  const dx = d * SKX;
  const dy = d * SKY;
  const eaveL = [cx - w / 2 - ov, yBase + 1];
  const eaveR = [cx + w / 2 + ov, yBase + 1];
  const eaveBL = [eaveL[0] + dx, eaveL[1] - dy];
  const eaveBR = [eaveR[0] + dx, eaveR[1] - dy];
  const apex = [cx + apexShift, yBase - roofH];
  const apexB = [apex[0] + dx, apex[1] - dy];
  // Front gable wall triangle is painted by the caller or here.
  if (opts.gableFace) {
    const { front, side, pal: wpal, seed } = opts.gableFace;
    const tri = [eaveL, eaveR, apex];
    if (side) side(ctx, tri);
    fillGrad(ctx, tri, wpal.lit, wpal.mid, apex[1], yBase);
    if (front) front(ctx, tri);
  }
  // Left roof slope (thin lit strip).
  roofSurface(ctx, [apex, apexB, eaveBL, eaveL], pal, material, {
    cols: Math.max(3, Math.round(d / 14)), rows: Math.max(3, Math.round(roofH / 11)), seed: (opts.seed || 1) + 11, light: true,
  });
  // Right roof slope (large shade side facing east).
  roofSurface(ctx, [apex, apexB, eaveBR, eaveR], pal, material, {
    cols: Math.max(6, Math.round(roofH / 11)), rows: Math.max(4, Math.round(d / 11)), seed: (opts.seed || 1) + 13, dark: true,
  });
  if (material === 'thatch') {
    // Ragged eave fringe on front edges.
    for (let i = 0; i < 13; i += 1) {
      const u = i / 12;
      const x = eaveL[0] + (eaveR[0] - eaveL[0]) * u;
      const x2 = eaveBL[0] + (eaveBR[0] - eaveBL[0]) * u;
      line(ctx, x, yBase + 1, x + (rnd(opts.seed || 1, i + 50) - 0.5) * 3, yBase + 5 + rnd(opts.seed || 1, i + 60) * 3, pal.line, 1.6, 0.6);
      line(ctx, x2, yBase - dy + 1, x2 + 1, yBase - dy + 4, pal.line, 1.4, 0.55);
    }
  } else {
    // Scalloped front edge tiles.
    const n = 8;
    for (let i = 0; i < n; i += 1) {
      const a = i / n;
      const b = (i + 1) / n;
      const p0 = [eaveL[0] + (eaveR[0] - eaveL[0]) * a, yBase + 2];
      const p1 = [eaveL[0] + (eaveR[0] - eaveL[0]) * b, yBase + 2];
      line(ctx, p0[0], p0[1], p1[0], p1[1], pal.deep, 3.6, 0.92);
    }
  }
  // Bargeboards along the front gable edges.
  const barge = material === 'metal' ? pal.deep : [88, 62, 44];
  strokePoly(ctx, [eaveL, apex], barge, 4.2, false, 0.95);
  strokePoly(ctx, [eaveR, apex], pal.deep, 4.2, false, 0.95);
  strokePoly(ctx, [[eaveL[0] + 1, eaveL[1] - 2], [apex[0], apex[1] - 2.4]], pal.hi, 1.4, false, 0.7);
  strokePoly(ctx, [[eaveR[0] - 1, eaveR[1] - 2], [apex[0], apex[1] - 2.4]], pal.hi, 1.2, false, 0.42);
  // Back barge hint.
  strokePoly(ctx, [eaveBR, apexB], pal.deep, 2.6, false, 0.7);
  line(ctx, eaveR[0], eaveR[1] + 2, eaveBR[0], eaveBR[1] + 2, pal.deep, 3.6, 0.9);
  return { eaveL, eaveR, eaveBL, eaveBR, apex, apexB, yBase };
}

function coneRoof(ctx, cx, baseY, halfW, roofH, pal, material, opts = {}) {
  const apex = [cx + (opts.lean || 0), baseY - roofH];
  const left = [cx - halfW, baseY];
  const right = [cx + halfW, baseY + 1];
  // curved base: use mid-lower control points
  const bl = [cx - halfW * 0.5, baseY + halfW * 0.16];
  const br = [cx + halfW * 0.5, baseY + halfW * 0.14];
  const base = [apex, apex, right, left];
  roofSurface(ctx, base, pal, material, {
    cols: Math.max(5, Math.round(halfW / 5)), rows: Math.max(4, Math.round(roofH / 11)), seed: (opts.seed || 1) + 17,
  });
  // Rim shadow curve.
  ctx.save();
  ctx.strokeStyle = css(pal.deep, 0.92);
  ctx.lineWidth = 3.6;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(left[0], left[1]);
  ctx.quadraticCurveTo(cx, baseY + (bl[1] - baseY) * 2.1, right[0], right[1]);
  ctx.stroke();
  ctx.strokeStyle = css(pal.hi, 0.42);
  ctx.lineWidth = 1.3;
  ctx.beginPath();
  ctx.moveTo(left[0] + 3, left[1] + 1);
  ctx.quadraticCurveTo(cx, baseY + (bl[1] - baseY) * 1.75, right[0] - 2, right[1] + 1.4);
  ctx.stroke();
  ctx.restore();
  // Lit left edge.
  line(ctx, apex[0], apex[1], left[0], left[1], pal.hi, 1.8, 0.5);
  line(ctx, apex[0], apex[1], right[0], right[1], pal.deep, 1.8, 0.6);
  ellipse(ctx, apex[0], apex[1] + 1, opts.finial || 3.2, opts.finial || 3.2, C.gold, { stroke: shade(C.gold, -50), sw: 1 });
  return { apex, left, right };
}

// ---------------------------------------------------------------------------
// Windows, doors, chimneys, flags
// ---------------------------------------------------------------------------

function drawWindow(ctx, cx, cy, w, h, opt = {}) {
  const style = opt.style || 'plain';
  const frame = opt.frame || WALLS.darkTimber.dark;
  const cool = Boolean(opt.cool);
  const glow = opt.unlit ? [74, 86, 98] : cool ? C.glass : C.amber;
  const glowLit = opt.unlit ? [102, 118, 130] : cool ? [190, 220, 228] : [255, 232, 160];
  if (style === 'slit') {
    roundRect(ctx, cx - w * 0.55, cy - h / 2, w * 1.1, h, w * 0.5, frame);
    roundRect(ctx, cx - w * 0.28, cy - h / 2 + 1.4, w * 0.56, h - 2.8, w * 0.26, opt.unlit ? [50, 56, 66] : [64, 76, 92]);
    if (!opt.unlit) roundRect(ctx, cx - w * 0.18, cy - h / 2 + 2.4, w * 0.36, h * 0.42, w * 0.18, [244, 202, 112], { alpha: 0.85 });
    return;
  }
  const radius = style === 'arch' ? w * 0.5 : style === 'round' ? w * 0.5 : style === 'industrial' ? 1.5 : 2.0;
  if (style === 'arch' || style === 'round') {
    // Outer arch frame.
    ctx.save();
    ctx.fillStyle = css(frame);
    ctx.beginPath();
    ctx.moveTo(cx - w / 2 - 2, cy + h / 2 + 2);
    ctx.lineTo(cx - w / 2 - 2, cy - h / 2 + w * 0.5);
    ctx.arc(cx, cy - h / 2 + w * 0.5, w / 2 + 2, Math.PI, 0);
    ctx.lineTo(cx + w / 2 + 2, cy + h / 2 + 2);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = css(glow);
    ctx.beginPath();
    ctx.moveTo(cx - w / 2, cy + h / 2);
    ctx.lineTo(cx - w / 2, cy - h / 2 + w * 0.5);
    ctx.arc(cx, cy - h / 2 + w * 0.5, w / 2, Math.PI, 0);
    ctx.lineTo(cx + w / 2, cy + h / 2);
    ctx.closePath();
    ctx.fill();
    // lit quadrant
    ctx.fillStyle = css(glowLit, 0.72);
    ctx.beginPath();
    ctx.moveTo(cx - w / 2, cy - h / 2 + w * 0.5);
    ctx.arc(cx, cy - h / 2 + w * 0.5, w / 2, Math.PI, Math.PI * 1.5);
    ctx.lineTo(cx, cy + h / 2);
    ctx.lineTo(cx - w / 2, cy + h / 2);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = css(frame);
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.moveTo(cx, cy - h / 2);
    ctx.lineTo(cx, cy + h / 2);
    ctx.moveTo(cx - w / 2, cy - h / 2 + w * 0.55);
    ctx.lineTo(cx + w / 2, cy - h / 2 + w * 0.55);
    ctx.stroke();
    ctx.restore();
  } else {
    // Frame + pane + mullions.
    roundRect(ctx, cx - w / 2 - 2, cy - h / 2 - 2, w + 4, h + 4, radius, frame);
    roundRect(ctx, cx - w / 2, cy - h / 2, w, h, Math.max(0.6, radius - 0.6), glow);
    // Lit quadrant.
    ctx.save();
    ctx.beginPath();
    ctx.rect(cx - w / 2, cy - h / 2, w * 0.55, h * 0.52);
    ctx.clip();
    roundRect(ctx, cx - w / 2, cy - h / 2, w, h, Math.max(0.6, radius - 0.6), glowLit, { alpha: 0.68 });
    ctx.restore();
    ctx.save();
    ctx.strokeStyle = css(frame);
    ctx.lineWidth = style === 'industrial' ? 1.2 : 1.35;
    ctx.beginPath();
    ctx.moveTo(cx, cy - h / 2);
    ctx.lineTo(cx, cy + h / 2);
    ctx.moveTo(cx - w / 2, cy);
    ctx.lineTo(cx + w / 2, cy);
    if (style === 'industrial') {
      ctx.moveTo(cx - w * 0.25, cy - h / 2);
      ctx.lineTo(cx - w * 0.25, cy + h / 2);
      ctx.moveTo(cx + w * 0.25, cy - h / 2);
      ctx.lineTo(cx + w * 0.25, cy + h / 2);
    }
    ctx.stroke();
    ctx.restore();
  }
  // Sill / lintel highlight.
  line(ctx, cx - w / 2 - 2.6, cy + h / 2 + 2.6, cx + w / 2 + 2.6, cy + h / 2 + 2.6, opt.sill || [244, 230, 198], 2.1, 0.9);
  line(ctx, cx - w / 2 - 2, cy - h / 2 - 2.4, cx + w / 2 + 2, cy - h / 2 - 2.4, shade(frame, 30), 1.2, 0.7);
  if (opt.shutters) {
    const sc = opt.shutters;
    roundRect(ctx, cx - w / 2 - 2 - w * 0.38, cy - h / 2 - 1, w * 0.36, h + 2, 1.2, sc);
    roundRect(ctx, cx + w / 2 + 2, cy - h / 2 - 1, w * 0.36, h + 2, 1.2, sc);
    line(ctx, cx - w / 2 - 2 - w * 0.2, cy - h / 2, cx - w / 2 - 2 - w * 0.2, cy + h / 2, shade(sc, -36), 1.1, 0.7);
    line(ctx, cx + w / 2 + 2 + w * 0.18, cy - h / 2, cx + w / 2 + 2 + w * 0.18, cy + h / 2, shade(sc, -36), 1.1, 0.7);
  }
}

function drawDoor(ctx, cx, yBase, w, h, opt = {}) {
  const style = opt.style || 'wood';
  const frame = opt.frame || WALLS.darkTimber.dark;
  const wood = opt.wood || [122, 82, 54];
  const woodHi = opt.woodHi || [176, 128, 84];
  const arch = style === 'arch' || style === 'gate';
  const topY = yBase - h;
  if (opt.steps) {
    for (let k = 0; k < opt.steps; k += 1) {
      const sw = w + 10 + k * 7;
      const sy = yBase + 1 + k * 3.4;
      fillPoly(ctx, [[cx - sw / 2, sy], [cx + sw / 2, sy], [cx + sw / 2 - 2, sy + 3.4], [cx - sw / 2 + 2, sy + 3.4]], k % 2 ? [178, 166, 146] : [206, 192, 168]);
      line(ctx, cx - sw / 2 + 1, sy + 0.4, cx + sw / 2 - 1, sy + 0.4, [246, 234, 206], 1.0, 0.5);
    }
  }
  // Frame.
  ctx.save();
  ctx.fillStyle = css(frame);
  if (arch) {
    ctx.beginPath();
    ctx.moveTo(cx - w / 2 - 3, yBase);
    ctx.lineTo(cx - w / 2 - 3, topY + w * 0.45);
    ctx.quadraticCurveTo(cx - w / 2 - 3, topY - 2, cx, topY - 3);
    ctx.quadraticCurveTo(cx + w / 2 + 3, topY - 2, cx + w / 2 + 3, topY + w * 0.45);
    ctx.lineTo(cx + w / 2 + 3, yBase);
    ctx.closePath();
  } else {
    ctx.rect(cx - w / 2 - 3, topY - 3, w + 6, h + 3);
  }
  ctx.fill();
  ctx.restore();
  // Leaf(s).
  const drawLeaf = (x0, x1, yy0) => {
    ctx.save();
    ctx.beginPath();
    if (arch) {
      ctx.moveTo(x0, yBase);
      ctx.lineTo(x0, yy0 + w * 0.42);
      ctx.quadraticCurveTo((x0 + x1) / 2, topY + 1, x1, yy0 + w * 0.42);
      ctx.lineTo(x1, yBase);
      ctx.closePath();
    } else {
      ctx.rect(x0, yy0, x1 - x0, yBase - yy0);
    }
    ctx.clip();
    const g = ctx.createLinearGradient(0, yy0, 0, yBase);
    g.addColorStop(0, css(woodHi));
    g.addColorStop(1, css(shade(wood, -26)));
    ctx.fillStyle = g;
    ctx.fillRect(x0, yy0 - 2, x1 - x0, yBase - yy0 + 4);
    for (let x = x0 + 6; x < x1; x += 6.5) line(ctx, x, yy0, x, yBase, shade(wood, -46), 1.3, 0.6);
    if (style === 'iron') {
      for (const yy of [yy0 + (yBase - yy0) * 0.25, yy0 + (yBase - yy0) * 0.72]) {
        ctx.fillStyle = css(C.iron, 0.92);
        ctx.fillRect(x0, yy, x1 - x0, 3.0);
        ctx.fillStyle = css(C.ironLight, 0.5);
        ctx.fillRect(x0, yy, x1 - x0, 1.0);
      }
    } else {
      line(ctx, x0, yy0 + (yBase - yy0) * 0.36, x1, yy0 + (yBase - yy0) * 0.36, shade(wood, -40), 2.0, 0.6);
      line(ctx, x0, yy0 + (yBase - yy0) * 0.72, x1, yy0 + (yBase - yy0) * 0.72, shade(wood, -40), 1.6, 0.45);
    }
    // Warm slit glow / handle.
    if (style === 'wood' && x1 - x0 > 12) {
      line(ctx, x1 - 4, yBase - h * 0.48, x1 - 4, yBase - h * 0.24, [246, 206, 112], 2.0, 0.85);
    }
    ctx.restore();
  };
  if (style === 'gate' || opt.double) {
    drawLeaf(cx - w / 2, cx - 1, topY + (arch ? w * 0.08 : 0));
    drawLeaf(cx + 1, cx + w / 2, topY + (arch ? w * 0.08 : 0));
    line(ctx, cx, topY + w * 0.1, cx, yBase, frame, 2.2, 0.95);
  } else {
    drawLeaf(cx - w / 2, cx + w / 2, topY + (arch ? -1 : 0));
  }
  // Arch stone surround highlight.
  if (arch) {
    strokePoly(ctx, [[cx - w / 2 - 4, yBase - 2], [cx - w / 2 - 4, topY + w * 0.45], [cx, topY - 4], [cx + w / 2 + 4, topY + w * 0.45], [cx + w / 2 + 4, yBase - 2]], opt.archColor || [226, 212, 186], 1.8, false, 0.75);
  } else {
    line(ctx, cx - w / 2 - 4, topY - 3.5, cx + w / 2 + 4, topY - 3.5, opt.lintel || [214, 198, 170], 2.2, 0.8);
  }
  if (opt.lamp) {
    // Small lantern beside the door.
    const lx = cx + (opt.lampSide || 1) * (w / 2 + 9);
    const ly = yBase - h * 0.62;
    line(ctx, lx, ly - 8, lx, ly - 3, frame, 1.8);
    ellipse(ctx, lx, ly, 4.2, 5.2, [250, 196, 92], { stroke: frame, sw: 1.2 });
    ellipse(ctx, lx - 1, ly - 1.2, 2.2, 2.8, [255, 236, 168], { alpha: 0.85 });
    ellipse(ctx, lx, yBase - 1, 9, 3.2, [255, 198, 96], { alpha: 0.22 });
  }
}

function drawChimney(ctx, x, topY, baseY, w, mat, pal, opt = {}) {
  if (baseY - topY < 2) return;
  const xL = x - w / 2;
  const xR = x + w / 2;
  const sideW = w * 0.34;
  fillGrad(ctx, [[xL, baseY], [xR, baseY], [xR, topY], [xL, topY]], pal.lit, pal.mid, topY, baseY);
  fillGrad(ctx, [[xR, baseY], [xR + sideW, baseY - 2], [xR + sideW, topY - 2], [xR, topY]], pal.mid, pal.shade, topY, baseY);
  if (mat === 'brick') {
    brickTexture(ctx, [[xL, baseY], [xR, baseY], [xR, topY], [xL, topY]], xL, xR, topY, baseY, pal, { seed: Math.round(x * 11 + 3), rowH: 6, colW: 10 });
  } else if (mat === 'stone') {
    stoneTexture(ctx, [[xL, baseY], [xR, baseY], [xR, topY], [xL, topY]], xL, xR, topY, baseY, pal, { seed: Math.round(x * 11 + 3), rowH: 8, colW: 11 });
  } else {
    for (let y = baseY - 7; y > topY + 2; y -= 7) line(ctx, xL, y, xR, y, pal.joint, 1.1, 0.45);
  }
  line(ctx, xR, topY, xR, baseY, pal.dark, 1.6, 0.55);
  line(ctx, xL + 0.8, topY, xL + 0.8, baseY, pal.hi, 1.2, 0.35);
  // Cap + dark flue.
  const capW = w + 7;
  roundRect(ctx, x - capW / 2, topY - 5, capW, 5.6, 1.4, mat === 'metal' ? C.iron : pal.mid, { stroke: pal.dark, sw: 1.1 });
  line(ctx, x - capW / 2 + 1, topY - 4.2, x + capW / 2 - 1, topY - 4.2, pal.hi, 1.0, 0.5);
  ellipse(ctx, x, topY - 4.2, w * 0.24, 1.7, [40, 32, 32], { alpha: 0.9 });
  if (opt.extraCap) {
    roundRect(ctx, x - capW / 2 - 1.5, topY - 8.2, capW + 3, 3.6, 1.2, pal.dark, { alpha: 0.8 });
  }
}

function flagpole(ctx, x, yBase, yTop, color = [86, 64, 46]) {
  line(ctx, x, yBase, x, yTop, color, 3.2, 1);
  line(ctx, x - 0.9, yBase, x - 0.9, yTop, shade(color, 68), 1.0, 0.6);
  ellipse(ctx, x, yTop - 1.5, 3.0, 3.0, C.gold, { stroke: shade(C.gold, -60), sw: 1 });
}

// ---------------------------------------------------------------------------
// Props and small details
// ---------------------------------------------------------------------------

const LOGS = [[158, 114, 72], [132, 94, 60], [178, 132, 84], [146, 106, 68]];

function drawLog(ctx, x, y, len, r, col, opt = {}) {
  // Ring end faces viewer-left, body recedes right-up.
  const ang = opt.ang ?? -0.18;
  const x2 = x + Math.cos(ang) * len;
  const y2 = y + Math.sin(ang) * len;
  line(ctx, x, y, x2, y2, shade(col, -42), r * 2.1);
  line(ctx, x, y - 1.2, x2, y2 - 1.2, col, r * 1.7);
  line(ctx, x, y - r * 0.55, x2, y2 - r * 0.55, shade(col, 44), r * 0.55, 0.8);
  ellipse(ctx, x, y, r * 1.05, r * 1.0, shade(col, 30), { stroke: shade(col, -50), sw: 1.2 });
  ellipse(ctx, x, y, r * 0.78, r * 0.72, [228, 194, 140]);
  ellipse(ctx, x, y, r * 0.44, r * 0.4, [186, 148, 96]);
  ellipse(ctx, x, y, r * 0.16, r * 0.14, [128, 96, 64]);
}

function drawLogPile(ctx, cx, baseY, opt = {}) {
  const seed = opt.seed || 1;
  const len = opt.len || 26;
  const r = opt.r || 5.2;
  const rows = opt.rows || [[3, 0], [3, 1], [2, 2]];
  rows.forEach(([count, row], ri) => {
    for (let i = 0; i < count; i += 1) {
      const off = (row % 2) * (r * 0.9);
      const x = cx - (count - 1) * r * 1.05 + i * r * 2.0 + off;
      const y = baseY - r - row * r * 1.72 - 1;
      drawLog(ctx, x, y, len, r * (0.94 + rnd(seed, ri * 9 + i) * 0.1), LOGS[(i + row + (opt.shade || 0)) % LOGS.length]);
    }
  });
}

function drawCrate(ctx, x, y, s, opt = {}) {
  const w = s;
  const h = s * 0.82;
  const d = s * 0.34;
  const pal = opt.pal || WALLS.timber;
  fillPoly(ctx, [[x - w / 2, y], [x + w / 2, y], [x + w / 2, y - h], [x - w / 2, y - h]], pal.lit);
  fillPoly(ctx, [[x + w / 2, y], [x + w / 2 + d, y - d * 0.7], [x + w / 2 + d, y - h - d * 0.7], [x + w / 2, y - h]], pal.shade);
  fillPoly(ctx, [[x - w / 2, y - h], [x + w / 2, y - h], [x + w / 2 + d, y - h - d * 0.7], [x - w / 2 + d, y - h - d * 0.7]], pal.mid);
  line(ctx, x - w / 2, y - 1, x + w / 2, y - 1, pal.dark, 1.3, 0.6);
  line(ctx, x - w / 2, y - h, x + w / 2, y - h, pal.dark, 1.5, 0.7);
  line(ctx, x - w / 2, y - h * 0.5, x + w / 2, y - h * 0.5, pal.dark, 1.1, 0.42);
  line(ctx, x - w / 2 + 1.5, y - 1.5, x + w / 2 - 1.5, y - h + 1.5, pal.dark, 1.4, 0.55);
  line(ctx, x + w / 2 - 1.5, y - 1.5, x - w / 2 + 1.5, y - h + 1.5, pal.dark, 1.4, 0.55);
  line(ctx, x - w / 2 + 1, y - h - 0.8, x + w / 2 - 1, y - h - 0.8, pal.hi, 1.1, 0.5);
}

function drawBarrel(ctx, x, y, w, h, opt = {}) {
  const pal = opt.pal || WALLS.timber;
  fillGrad(ctx, [[x - w / 2, y], [x + w / 2, y], [x + w * 0.42, y - h], [x - w * 0.42, y - h]], pal.lit, pal.mid, y - h, y);
  fillPoly(ctx, [[x + w * 0.08, y], [x + w / 2, y], [x + w * 0.42, y - h], [x + w * 0.06, y - h]], pal.shade, 0.65);
  for (let k = 1; k < 4; k += 1) {
    const bx = x - w * 0.44 + (w * 0.86 * k) / 4;
    line(ctx, bx, y - 1, bx + (bx - x) * -0.08, y - h + 0.5, pal.dark, 1.1, 0.55);
  }
  ellipse(ctx, x, y - h, w * 0.42, w * 0.14, shade(pal.lit, 16), { stroke: pal.dark, sw: 1.2 });
  ellipse(ctx, x, y - h, w * 0.3, w * 0.09, pal.mid, { alpha: 0.8 });
  for (const f of [0.22, 0.76]) {
    line(ctx, x - w / 2 - 0.6, y - h * f, x + w / 2 + 0.6, y - h * f, opt.hoop || C.iron, 2.2, 0.9);
    line(ctx, x - w / 2 - 0.4, y - h * f - 0.7, x + w / 2 + 0.4, y - h * f - 0.7, C.ironLight, 0.9, 0.55);
  }
  if (opt.tap) ellipse(ctx, x, y - h * 0.45, 2.2, 2.6, opt.tap);
}

function drawSack(ctx, x, y, w, h, col = [222, 194, 140]) {
  ellipse(ctx, x, y, w * 0.52, w * 0.18, [40, 40, 36], { alpha: 0.25 });
  ctx.save();
  ctx.fillStyle = css(col);
  ctx.beginPath();
  ctx.moveTo(x - w * 0.36, y);
  ctx.quadraticCurveTo(x - w * 0.62, y - h * 0.55, x - w * 0.28, y - h * 0.84);
  ctx.lineTo(x - w * 0.12, y - h * 0.94);
  ctx.lineTo(x + w * 0.12, y - h * 0.94);
  ctx.lineTo(x + w * 0.28, y - h * 0.84);
  ctx.quadraticCurveTo(x + w * 0.62, y - h * 0.55, x + w * 0.36, y);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = css(shade(col, -70), 0.65);
  ctx.lineWidth = 1.3;
  ctx.stroke();
  ctx.restore();
  ellipse(ctx, x - w * 0.14, y - h * 0.5, w * 0.22, h * 0.3, shade(col, 34), { alpha: 0.55 });
  line(ctx, x - w * 0.14, y - h * 0.86, x + w * 0.14, y - h * 0.86, shade(col, -80), 2.4, 0.8);
  line(ctx, x - w * 0.1, y - h * 0.98, x + w * 0.1, y - h * 0.98, shade(col, -30), 2.0, 0.7);
}

function drawBasket(ctx, x, y, w, h, opt = {}) {
  const col = opt.col || [186, 142, 88];
  fillPoly(ctx, [[x - w / 2, y - h], [x + w / 2, y - h], [x + w * 0.36, y], [x - w * 0.36, y]], col);
  fillPoly(ctx, [[x + w * 0.1, y - h], [x + w / 2, y - h], [x + w * 0.36, y], [x + w * 0.08, y]], shade(col, -42), 0.55);
  for (let k = 1; k < 3; k += 1) line(ctx, x - w * 0.46, y - h * (k / 3), x + w * 0.46, y - h * (k / 3), shade(col, -50), 1.1, 0.55);
  ellipse(ctx, x, y - h, w * 0.5, w * 0.16, shade(col, 30), { stroke: shade(col, -60), sw: 1.2 });
  // Produce heap.
  const produce = opt.produce || [[214, 74, 60], [240, 186, 90], [128, 170, 92], [224, 132, 74]];
  for (let i = 0; i < 4; i += 1) {
    const px = x - w * 0.28 + i * w * 0.19;
    const py = y - h - 2.2 - (i % 2) * 2.2;
    ellipse(ctx, px, py, w * 0.15, w * 0.14, produce[i % produce.length], { stroke: shade(produce[i % produce.length], -50), sw: 0.8 });
    ellipse(ctx, px - w * 0.04, py - w * 0.04, w * 0.06, w * 0.05, [255, 240, 208], { alpha: 0.5 });
  }
}

function drawAwning(ctx, topA, topB, botA, botB, c1, c2, opt = {}) {
  const stripes = opt.stripes || 6;
  const quad = [topA, topB, botB, botA];
  // Base fill + alternating stripes clipped to quad.
  fillGrad(ctx, quad, shade(c1, 26), shade(c1, -18), Math.min(topA[1], topB[1]), Math.max(botA[1], botB[1]));
  clipToPoly(ctx, quad, () => {
    for (let k = 0; k < stripes; k += 1) {
      if (k % 2 === 1) continue;
      const u0 = k / stripes;
      const u1 = (k + 1) / stripes;
      const p = [bilerp(quad, u0, 0), bilerp(quad, u1, 0), bilerp(quad, u1, 1), bilerp(quad, u0, 1)];
      fillPoly(ctx, p, c2, 0.92);
    }
    // Fold shading.
    const topMid = [(topA[0] + topB[0]) / 2, (topA[1] + topB[1]) / 2];
    const botMid = [(botA[0] + botB[0]) / 2, (botA[1] + botB[1]) / 2];
    const g = ctx.createLinearGradient(topMid[0], topMid[1], botMid[0], botMid[1]);
    g.addColorStop(0, 'rgba(255,248,224,0.28)');
    g.addColorStop(0.55, 'rgba(255,255,255,0)');
    g.addColorStop(1, 'rgba(30,24,28,0.22)');
    ctx.fillStyle = g;
    pathPoly(ctx, quad);
    ctx.fill();
    // Sag fold shadow.
    const sag = [bilerp(quad, 0.25, 0.35), bilerp(quad, 0.75, 0.35), bilerp(quad, 0.75, 0.55), bilerp(quad, 0.25, 0.55)];
    fillPoly(ctx, sag, [30, 24, 28], 0.09);
  });
  // Scalloped valance along bottom.
  if (opt.scallop !== false) {
    for (let k = 0; k < stripes; k += 1) {
      const u0 = k / stripes;
      const u1 = (k + 1) / stripes;
      const a = bilerp(quad, u0, 1);
      const b = bilerp(quad, u1, 1);
      const mid = bilerp(quad, (u0 + u1) / 2, 1.06);
      ctx.save();
      ctx.fillStyle = css(k % 2 === 0 ? c2 : c1);
      ctx.beginPath();
      ctx.moveTo(a[0], a[1]);
      ctx.lineTo(b[0], b[1]);
      ctx.quadraticCurveTo(mid[0], mid[1] + 3.6, a[0], a[1]);
      ctx.fill();
      ctx.strokeStyle = css(shade(c1, -56), 0.7);
      ctx.lineWidth = 1.1;
      ctx.stroke();
      ctx.restore();
    }
  }
  strokePoly(ctx, [topA, topB], shade(c1, 44), 2.8, false, 0.9);
  strokePoly(ctx, [topA, botA], shade(c1, -34), 2.4, false, 0.75);
  strokePoly(ctx, [topB, botB], shade(c1, -44), 2.4, false, 0.75);
  line(ctx, botA[0], botA[1] + 0.8, botB[0], botB[1] + 0.8, shade(c1, -60), 2.0, 0.8);
}

function drawRock(ctx, cx, baseY, w, h, pal, seed = 1) {
  const pts = [
    [cx - w * 0.5, baseY],
    [cx - w * 0.42, baseY - h * 0.48],
    [cx - w * 0.16, baseY - h * 0.82],
    [cx + w * 0.08, baseY - h],
    [cx + w * 0.38, baseY - h * 0.68],
    [cx + w * 0.5, baseY - h * 0.22],
    [cx + w * 0.44, baseY],
  ];
  fillPoly(ctx, pts, pal.mid);
  fillPoly(ctx, [[pts[0], pts[1], pts[2], pts[3], [cx + w * 0.04, baseY - h * 0.45], [cx - w * 0.22, baseY - h * 0.2]]], pal.lit, 0.72);
  fillPoly(ctx, [[pts[3], pts[4], pts[5], pts[6], [cx + w * 0.16, baseY - h * 0.36]]], pal.shade, 0.86);
  clipToPoly(ctx, pts, () => {
    line(ctx, cx - w * 0.3, baseY - h * 0.32, cx - w * 0.02, baseY - h * 0.56, pal.dark, 1.2, 0.5);
    line(ctx, cx + w * 0.08, baseY - h * 0.72, cx + w * 0.26, baseY - h * 0.3, pal.shade, 1.2, 0.6);
    for (let i = 0; i < 4; i += 1) {
      const px = cx - w * 0.34 + rnd(seed, i) * w * 0.6;
      const py = baseY - h * 0.18 - rnd(seed, i + 5) * h * 0.5;
      ellipse(ctx, px, py, w * 0.1, h * 0.06, rnd(seed, i + 9) > 0.5 ? pal.hi : pal.dark, { alpha: 0.2 });
    }
  });
  strokePoly(ctx, pts, pal.dark, 1.4, true, 0.55);
}

function drawPineBush(ctx, x, y, s = 1) {
  ellipse(ctx, x + 1, y - 3 * s, 8 * s, 3 * s, [32, 42, 32], { alpha: 0.35 });
  ellipse(ctx, x - 3 * s, y - 8 * s, 7 * s, 6 * s, [96, 132, 74]);
  ellipse(ctx, x + 3 * s, y - 7 * s, 6 * s, 5 * s, [78, 112, 66]);
  ellipse(ctx, x - 3 * s, y - 10 * s, 4.4 * s, 3.6 * s, [152, 176, 102], { alpha: 0.8 });
}

function drawShield(ctx, cx, cy, s, color = [178, 68, 56], trim = C.gold, type = 0) {
  fillPoly(ctx, [
    [cx - 7 * s, cy - 9 * s], [cx + 7 * s, cy - 9 * s], [cx + 7 * s, cy + 3 * s],
    [cx, cy + 10 * s], [cx - 7 * s, cy + 3 * s],
  ], color);
  strokePoly(ctx, [
    [cx - 7 * s, cy - 9 * s], [cx + 7 * s, cy - 9 * s], [cx + 7 * s, cy + 3 * s],
    [cx, cy + 10 * s], [cx - 7 * s, cy + 3 * s],
  ], shade(color, -70), 1.2, true, 0.75);
  line(ctx, cx - 5 * s, cy - 7.4 * s, cx + 5 * s, cy - 7.4 * s, trim, 1.8 * s, 0.9);
  if (type % 3 === 0) {
    line(ctx, cx, cy - 7.5 * s, cx, cy + 6.5 * s, trim, 2.0 * s, 0.9);
    line(ctx, cx - 4.2 * s, cy - 2 * s, cx + 4.2 * s, cy - 2 * s, trim, 1.8 * s, 0.9);
  } else if (type % 3 === 1) {
    ellipse(ctx, cx, cy - 1.5 * s, 3 * s, 3 * s, trim, { alpha: 0.95 });
  } else {
    fillPoly(ctx, [[cx - 4 * s, cy + 2 * s], [cx, cy - 5.5 * s], [cx + 4 * s, cy + 2 * s]], trim, 0.92);
  }
}

function drawWheel(ctx, cx, cy, r, opt = {}) {
  const rim = opt.rim || [126, 92, 58];
  const rimHi = opt.rimHi || [206, 164, 106];
  ellipse(ctx, cx + 2, cy + 2, r, r * 0.94, [34, 30, 28], { alpha: 0.28 });
  ctx.save();
  ctx.strokeStyle = css(rim);
  ctx.lineWidth = Math.max(2.6, r * 0.22);
  ctx.beginPath();
  ctx.ellipse(cx, cy, r, r * 0.94, 0, 0, TAU);
  ctx.stroke();
  ctx.strokeStyle = css(rimHi);
  ctx.lineWidth = Math.max(0.9, r * 0.08);
  ctx.beginPath();
  ctx.ellipse(cx - 0.8, cy - 0.8, r * 0.96, r * 0.9, 0, Math.PI * 0.85, Math.PI * 1.85);
  ctx.stroke();
  ctx.restore();
  const spokes = opt.spokes || 6;
  for (let k = 0; k < spokes; k += 1) {
    const a = (k / spokes) * TAU + (opt.phase || 0.3);
    line(ctx, cx, cy, cx + Math.cos(a) * r * 0.88, cy + Math.sin(a) * r * 0.84, rim, Math.max(1.8, r * 0.12), 0.95);
    line(ctx, cx, cy, cx + Math.cos(a) * r * 0.86, cy + Math.sin(a) * r * 0.82 - 0.7, rimHi, Math.max(0.7, r * 0.05), 0.5);
  }
  ellipse(ctx, cx, cy, r * 0.22, r * 0.22, [86, 64, 46], { stroke: [48, 36, 30], sw: 1.2 });
  ellipse(ctx, cx - r * 0.05, cy - r * 0.05, r * 0.09, r * 0.09, rimHi, { alpha: 0.7 });
}

function drawCog(ctx, cx, cy, r, teeth, col = [104, 112, 122], hi = [168, 178, 190]) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.fillStyle = css(col);
  ctx.beginPath();
  for (let i = 0; i < teeth * 2; i += 1) {
    const a = (i / (teeth * 2)) * TAU;
    const rr = i % 2 === 0 ? r : r * 0.78;
    const x = Math.cos(a) * rr;
    const y = Math.sin(a) * rr;
    if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  }
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = css(hi, 0.75);
  ctx.lineWidth = 1.2;
  ctx.stroke();
  ctx.fillStyle = css(shade(col, -42));
  ctx.beginPath();
  ctx.arc(0, 0, r * 0.36, 0, TAU);
  ctx.fill();
  ctx.fillStyle = css(hi, 0.8);
  ctx.beginPath();
  ctx.arc(0, 0, r * 0.16, 0, TAU);
  ctx.fill();
  ctx.restore();
}

function drawBattlement(ctx, x0, x1, y, merlonW, merlonH, color, hi, dark) {
  // Continuous parapet strip with alternating merlons above.
  fillPoly(ctx, [[x0, y + 2], [x1, y + 2], [x1, y - merlonH * 0.42], [x0, y - merlonH * 0.42]], color);
  line(ctx, x0, y - merlonH * 0.42, x1, y - merlonH * 0.42, hi, 1.2, 0.5);
  const count = Math.max(2, Math.round((x1 - x0) / (merlonW * 2.1)));
  const step = (x1 - x0 - merlonW) / Math.max(1, count - 1);
  for (let i = 0; i < count; i += 1) {
    const mx = x0 + i * step;
    fillPoly(ctx, [[mx, y - merlonH * 0.42], [mx + merlonW, y - merlonH * 0.42], [mx + merlonW, y - merlonH], [mx, y - merlonH]], color);
    line(ctx, mx + 0.8, y - merlonH + 0.6, mx + merlonW - 0.8, y - merlonH + 0.6, hi, 1.1, 0.55);
    line(ctx, mx + merlonW - 0.6, y - merlonH + 1, mx + merlonW - 0.6, y - merlonH * 0.42, dark, 1.0, 0.55);
  }
}

function drawRobustTower(ctx, cx, baseY, w, h, mat, pal, opt = {}) {
  // Cylindrical-ish stone tower: lit front, shaded right side, rows of blocks.
  const xL = cx - w / 2;
  const xR = cx + w / 2;
  const sideW = w * (opt.round ?? 0.38);
  const yT = baseY - h;
  fillGrad(ctx, [[xL, baseY], [xR, baseY], [xR, yT], [xL, yT]], pal.lit, pal.mid, yT, baseY);
  fillGrad(ctx, [[xR, baseY], [xR + sideW, baseY - sideW * 0.4], [xR + sideW, yT - sideW * 0.4], [xR, yT]], pal.mid, pal.shade, yT, baseY);
  if (mat === 'brick') {
    brickTexture(ctx, [[xL, baseY], [xR, baseY], [xR, yT], [xL, yT]], xL, xR, yT, baseY, pal, { rowH: 7, colW: 13, seed: 911 });
  } else {
    stoneTexture(ctx, [[xL, baseY], [xR, baseY], [xR, yT], [xL, yT]], xL, xR, yT, baseY, pal, { rowH: 11, colW: 16, seed: 911 });
  }
  // Curved right shading overlay.
  ctx.save();
  ctx.beginPath();
  ctx.rect(xR - w * 0.22, yT, w * 0.22, h + 1);
  ctx.clip();
  ctx.fillStyle = 'rgba(34,38,48,0.16)';
  ctx.fillRect(xR - w * 0.22, yT, w * 0.22, h + 1);
  ctx.restore();
  line(ctx, xR, yT, xR, baseY, pal.dark, 1.6, 0.5);
  // Top rim.
  line(ctx, xL + 1, yT + 1, xR - 1, yT + 1, pal.hi, 1.6, 0.55);
  return { xL, xR, yT, sideW };
}

function drawCrenelTowerTop(ctx, cx, baseY, w, pal, opt = {}) {
  // Heavy parapet with crenellations and a hint of the tower top ellipse.
  const xL = cx - w / 2 - 2;
  const xR = cx + w / 2 + 2;
  const sideW = w * 0.34;
  ellipse(ctx, cx + w * 0.12, baseY - 1, w * 0.58, w * 0.16, pal.mid);
  fillGrad(ctx, [[xL, baseY], [xR, baseY], [xR, baseY - 12], [xL, baseY - 12]], pal.lit, pal.mid, baseY - 12, baseY);
  fillPoly(ctx, [[xR, baseY], [xR + sideW, baseY - 5], [xR + sideW, baseY - 16], [xR, baseY - 12]], pal.shade);
  drawBattlement(ctx, xL - 1, xR + 1, baseY - 10, Math.max(4, w * 0.12), 12, pal.lit, pal.hi, pal.dark);
  // Right side battlement hint.
  fillPoly(ctx, [[xR + 1, baseY - 10], [xR + sideW, baseY - 15], [xR + sideW, baseY - 26], [xR + 1, baseY - 21]], pal.shade);
  line(ctx, xR + 1, baseY - 10, xR + sideW, baseY - 15, pal.dark, 1.3, 0.6);
}

function drawBoat(ctx, cx, baseY, s, opt = {}) {
  // Small moored boat; s ~ 1 = hull ~52 px wide.
  const hull = opt.hull || [164, 104, 70];
  const sail = opt.sail || C.creamCloth;
  const trim = opt.trim || C.redCloth;
  const flip = opt.flip ? -1 : 1;
  ctx.save();
  ctx.translate(cx, baseY);
  ctx.scale(flip, 1);
  // Water rings.
  ellipse(ctx, 2, 5, 32 * s, 5.2 * s, C.water, { alpha: 0.55 });
  ellipse(ctx, -6, 7, 20 * s, 2.6 * s, C.waterLight, { alpha: 0.75 });
  // Hull.
  ctx.beginPath();
  ctx.moveTo(-28 * s, -4 * s);
  ctx.lineTo(28 * s, -9 * s);
  ctx.lineTo(36 * s, -21 * s);
  ctx.lineTo(22 * s, -15 * s);
  ctx.lineTo(-22 * s, -10 * s);
  ctx.lineTo(-34 * s, -12 * s);
  ctx.closePath();
  ctx.fillStyle = css(hull);
  ctx.fill();
  ctx.strokeStyle = css(shade(hull, -70), 0.7);
  ctx.lineWidth = 1.3 * s;
  ctx.stroke();
  line(ctx, -31 * s, -9 * s, 30 * s, -15 * s, shade(hull, 46), 2.2 * s, 0.8);
  line(ctx, -24 * s, -6.5 * s, 26 * s, -11.5 * s, trim, 2.2 * s, 0.72);
  if (opt.steam) {
    // Paddle box + funnel for the industrial era.
    roundRect(ctx, -2 * s, -30 * s, 20 * s, 17 * s, 3 * s, [126, 104, 88]);
    roundRect(ctx, 5 * s, -45 * s, 6.4 * s, 18 * s, 1.4 * s, [74, 64, 64]);
    line(ctx, 4 * s, -44 * s, 12.4 * s, -44 * s, [180, 168, 158], 2.4 * s, 0.8);
    // Paddle wheel.
    drawWheel(ctx, 26 * s, -13 * s, 7 * s, { rim: [96, 74, 58], rimHi: [176, 142, 102], spokes: 6 });
  } else {
    const mastX = 2 * s;
    const mastTop = -78 * s + (opt.mastShort ? 34 * s : 0);
    line(ctx, mastX, -10 * s, mastX, mastTop, [92, 66, 46], 3.0 * s);
    line(ctx, mastX - 0.8 * s, -10 * s, mastX - 0.8 * s, mastTop, [188, 150, 98], 1.0 * s, 0.6);
    // Billowing sail.
    ctx.beginPath();
    ctx.moveTo(mastX + 2 * s, mastTop + 4 * s);
    ctx.quadraticCurveTo(mastX + 28 * s, mastTop + 16 * s, mastX + 30 * s, mastTop + 50 * s);
    ctx.quadraticCurveTo(mastX + 18 * s, mastTop + 60 * s, mastX + 2 * s, mastTop + 58 * s);
    ctx.closePath();
    const g = ctx.createLinearGradient(mastX, mastTop, mastX + 30 * s, mastTop + 58 * s);
    g.addColorStop(0, css(shade(sail, 14)));
    g.addColorStop(1, css(shade(sail, -38)));
    ctx.fillStyle = g;
    ctx.fill();
    ctx.strokeStyle = css(shade(sail, -90), 0.6);
    ctx.lineWidth = 1.2 * s;
    ctx.stroke();
    // Cloth seam + emblem stripe.
    ctx.beginPath();
    ctx.moveTo(mastX + 8 * s, mastTop + 12 * s);
    ctx.quadraticCurveTo(mastX + 16 * s, mastTop + 34 * s, mastX + 12 * s, mastTop + 55 * s);
    ctx.strokeStyle = css(shade(sail, -44), 0.5);
    ctx.stroke();
    line(ctx, mastX + 3 * s, mastTop + 36 * s, mastX + 29 * s, mastTop + 32 * s, trim, 4.2 * s, 0.9);
    line(ctx, mastX + 2 * s, mastTop + 4 * s, mastX + 30 * s, mastTop + 50 * s, [120, 90, 60], 1.6 * s, 0.7);
  }
  ctx.restore();
}

function drawCargoCluster(ctx, cx, baseY, eras, seed = 1) {
  if (eras <= 1) {
    drawCrate(ctx, cx - 10, baseY, 16, { pal: WALLS.timber });
    drawBarrel(ctx, cx + 12, baseY, 13, 17, { pal: WALLS.darkTimber });
  } else if (eras <= 3) {
    drawCrate(ctx, cx - 12, baseY, 17, { pal: WALLS.timber });
    drawCrate(ctx, cx + 5, baseY - 12, 12, { pal: WALLS.plasterWarm });
    drawBarrel(ctx, cx + 22, baseY, 13, 18, { pal: WALLS.timber });
  } else {
    drawCrate(ctx, cx - 14, baseY, 18, { pal: WALLS.timber });
    drawCrate(ctx, cx + 4, baseY - 13, 12, { pal: WALLS.plasterWarm });
    drawBarrel(ctx, cx + 22, baseY, 14, 19, { pal: WALLS.darkTimber, hoop: eras >= 5 ? C.iron : C.iron });
    drawSack(ctx, cx + 2, baseY, 14, 15, [224, 196, 142]);
  }
  ellipse(ctx, cx + 4, baseY + 1, 24, 4.2, [32, 36, 30], { alpha: 0.18 });
  void seed;
}

// Placeholder marker replaced below by full type renderers.

// ---------------------------------------------------------------------------
// Models shared by drawing and anchor lookup
// ---------------------------------------------------------------------------

const HOUSE_H = [46, 54, 58, 64, 68, 72];
const HOUSE_ROOF = [50, 50, 48, 50, 50, 50];

function houseModel(prof) {
  const { era: e, finish: f, variant } = prof;
  const w = 96 + e * 2 + (f === 1 ? 4 : 0);
  const d = 46 + (e >= 3 ? 6 : 0) + (e >= 4 ? 2 : 0);
  const h = HOUSE_H[e];
  const roofH = HOUSE_ROOF[e] + (e === 0 ? 2 : 0);
  // Keyed variant bits give all four gable/door-side combinations.
  const gable = (variant & 1) === 0;
  const doorSide = (variant & 2) === 0 ? 1 : -1;
  const doorX = doorSide * (e >= 3 ? 11 : 13);
  const chimneys = [];
  const topY = -h - roofH - 7;
  const baseY = -h - roofH * 0.25;
  if (e === 1) chimneys.push({ x: 24, w: 11, topY, baseY });
  if (e === 2) chimneys.push({ x: 24, w: 11, topY, baseY });
  if (e === 3) {
    chimneys.push({ x: -24, w: 10, topY: topY + 2, baseY });
    chimneys.push({ x: 24, w: 11, topY, baseY });
  }
  if (e === 4) {
    chimneys.push({ x: 24, w: 12, topY, baseY });
    if (f !== 0) chimneys.push({ x: -24, w: 10, topY: topY + 4, baseY });
  }
  if (e === 5) {
    chimneys.push({ x: -24, w: 12, topY: topY - 5, baseY });
    chimneys.push({ x: 24, w: 12, topY, baseY });
    if (f === 2) chimneys.push({ x: 0, w: 11, topY: topY - 2, baseY });
  }
  return { w, d, h, roofH, gable, doorX, doorSide, chimneys, topY, baseY };
}

function houseStyle(prof) {
  const e = prof.era;
  if (e === 0) return { mat: 'wattle', pal: wallPalette('daub', prof.finish), plinth: 0 };
  if (e === 1) return { mat: 'timber', pal: wallPalette('plasterWarm', prof.finish), plinth: 9 };
  if (e === 2) return { mat: 'timber', pal: wallPalette('plaster', prof.finish), plinth: 9 };
  if (e === 3) return { mat: 'timber', pal: wallPalette('plasterWarm', prof.finish), plinth: 28 };
  if (e === 4) {
    if (prof.finish === 2) return { mat: 'brick', pal: wallPalette('brick', prof.finish), plinth: 0 };
    return { mat: 'stone', pal: wallPalette('stoneWarm', prof.finish), plinth: 0 };
  }
  if (prof.finish === 2) return { mat: 'stone', pal: wallPalette('stone', prof.finish), plinth: 0 };
  return { mat: 'brick', pal: wallPalette('brick', prof.finish), plinth: 0 };
}

function drawHouse(ctx, prof) {
  const m = houseModel(prof);
  const e = prof.era;
  const st = houseStyle(prof);
  const pal = st.pal;
  const roofPal = roofPalette(prof.roofMaterial, e, prof.finish, prof.seed);
  const g = wallGeom(0, 0, m.w, m.h, m.d);

  paintWalls(ctx, g, st.mat, pal, prof.seed);

  // Timber framing overlay by era (drawn before stone plinth that covers its base).
  const timberFrames = {
    0: { posts: [0, 0.52, 1], beams: [0, 0.34, 1], braces: true },
    1: { posts: [0, 0.5, 1], beams: [0, 0.52, 1], braces: true, symmetric: true },
    2: { posts: [0, 0.34, 0.68, 1], beams: [0, 0.45, 1], braces: true, upperBrace: true },
    3: { posts: [0, 0.34, 0.7, 1], beams: [0, 0.5, 1], braces: true },
  };
  if (timberFrames[e]) {
    const opt = timberFrames[e];
    if (e === 3) {
      const upper = { ...g, yB: g.yB - 27 };
      drawTimberBeams(ctx, upper, { ...opt, bottomY: g.yB - 27, width: 4.2 });
    } else {
      const bottom = g.yB - (st.plinth ? st.plinth * 0.7 : 0);
      drawTimberBeams(ctx, g, { ...opt, bottomY: bottom, width: e === 0 ? 4.8 : 4.2 });
    }
  }
  // Stone plinth / ground floor.
  if (st.plinth) drawPlinth(ctx, g, 'stone', e === 0 ? WALLS.stoneWarm : WALLS.stone, st.plinth, { widen: 4 });

  // Era 3+ floor string course / jetty shadow.
  if (e === 3) {
    line(ctx, g.xL - 2, g.yB - 29, g.xR + 1, g.yB - 29, [74, 52, 40], 3.2, 0.8);
    line(ctx, g.xL - 2, g.yB - 31.4, g.xR + 1, g.yB - 31.4, pal.hi, 1.2, 0.55);
    line(ctx, g.xR + 1, g.yB - 29, g.xR + g.sideDx, g.yB - 29 - g.sideDy, [66, 48, 38], 2.6, 0.75);
  }
  if (e >= 4) {
    // String course + corner quoins for masonry houses.
    const yBand = g.yT + (g.yB - g.yT) * 0.48;
    line(ctx, g.xL, yBand, g.xR, yBand, pal.dark, 1.8, 0.42);
    line(ctx, g.xL, yBand - 1.5, g.xR, yBand - 1.5, pal.hi, 1.3, 0.45);
    for (const qx of [g.xL + 3, g.xR - 8]) {
      for (let k = 0; k < 7; k += 1) {
        const qy = g.yT + 4 + k * 8.2;
        if (qy > g.yB - 7) break;
        const qw = k % 2 === 0 ? 7 : 5.5;
        roundRect(ctx, qx === g.xL + 3 ? g.xL + 1.5 : g.xR - qw - 1.5, qy, qw, 6.2, 0.8, pal.hi, { alpha: 0.36 });
        line(ctx, g.xL + 1, qy + 6.3, g.xL + 9, qy + 6.3, pal.joint, 1.0, 0.35);
      }
    }
  }

  // Gable triangle or hip roof.
  if (m.gable) {
    const apexY = g.yT - m.roofH + 2;
    const tri = [[g.xL - 1, g.yT + 1], [g.xR + 1, g.yT + 1], [0, apexY]];
    fillGrad(ctx, tri, pal.lit, pal.mid, apexY, g.yT);
    if (st.mat === 'stone' || st.mat === 'brick' || st.mat === 'wattle') {
      const palFor = st.mat === 'wattle' ? pal : pal;
      if (st.mat === 'brick') {
        brickTexture(ctx, tri, g.xL, g.xR, apexY, g.yT, palFor, { seed: 13, rowH: 6, colW: 11 });
      } else if (st.mat === 'stone') {
        stoneTexture(ctx, tri, g.xL, g.xR, apexY, g.yT, palFor, { seed: 13, rowH: 9, colW: 14 });
      } else {
        wattleTexture(ctx, tri, g.xL, g.xR, apexY, g.yT, palFor, 13);
      }
    }
    line(ctx, g.xL, g.yT, g.xR, g.yT, pal.dark, 2.6, 0.7);
    line(ctx, g.xL, g.yT - 1.8, g.xR, g.yT - 1.8, pal.hi, 1.2, 0.45);
    // Gable timber framing (early/mid) or masonry vent/window.
    if (e <= 3) {
      const tcol = WALLS.darkTimber;
      const gy0 = g.yT;
      line(ctx, 0, apexY + 4, 0, gy0, tcol.dark, 4.0, 0.92);
      line(ctx, -1.2, apexY + 4, -1.2, gy0, tcol.hi, 1.2, 0.55);
      line(ctx, g.xL + 8, gy0 - (gy0 - apexY) * 0.42, g.xR - 8, gy0 - (gy0 - apexY) * 0.42, tcol.dark, 3.6, 0.9);
      line(ctx, g.xL + 12, gy0 - (gy0 - apexY) * 0.58, -4, apexY + (gy0 - apexY) * 0.22, tcol.dark, 3.0, 0.8);
      line(ctx, g.xR - 12, gy0 - (gy0 - apexY) * 0.58, 4, apexY + (gy0 - apexY) * 0.22, tcol.dark, 3.0, 0.8);
    }
    if (e >= 2) {
      // Gable attic window / vent.
      const wy = g.yT - m.roofH * 0.3;
      if (e >= 4) {
        drawWindow(ctx, 0, wy + 1, 12, 14, { style: 'round', cool: e === 5, frame: st.mat === 'brick' ? WALLS.stone.dark : WALLS.stone.dark });
        line(ctx, -11, wy + 9, 11, wy + 9, pal.hi, 1.6, 0.7);
      } else {
        drawWindow(ctx, 0, wy + 1, 11, 13, { style: 'arch', frame: WALLS.darkTimber.dark });
      }
    } else {
      // Vent slats.
      for (let k = 0; k < 3; k += 1) line(ctx, -5, g.yT - m.roofH * 0.3 + k * 4, 5, g.yT - m.roofH * 0.3 + k * 4, WALLS.darkTimber.dark, 1.8, 0.7);
    }
    gableRoof(ctx, g, m.roofH, 7, roofPal, prof.roofMaterial, { seed: prof.seed });
  } else {
    hipRoof(ctx, g, m.roofH, 7, roofPal, prof.roofMaterial, { ridgeFrac: 0.44, seed: prof.seed });
    if (e >= 4) {
      // Small front roof dormer for slate / metal roofs.
      const dy = g.yT - m.roofH * 0.42;
      const dx = -m.doorSide * 18;
      fillPoly(ctx, [[dx - 11, dy + 10], [dx + 11, dy + 10], [dx + 6, dy - 8], [dx - 6, dy - 8]], st.mat === 'brick' ? WALLS.stone.lit : pal.lit);
      fillPoly(ctx, [[dx - 14, dy + 10], [dx, dy - 12], [dx + 14, dy + 10]], roofPal.shade);
      fillPoly(ctx, [[dx - 12, dy + 10], [dx, dy - 10], [dx + 2, dy - 10], [dx - 8, dy + 10]], roofPal.hi, 0.55);
      drawWindow(ctx, dx, dy + 3.5, 9, 11, { style: 'plain', frame: WALLS.darkTimber.dark });
      line(ctx, dx - 15, dy + 11, dx + 15, dy + 11, roofPal.deep, 2.4, 0.9);
    }
    if (e === 5) {
      // Glass roof lantern on the dark / patina roof.
      const lx = m.doorSide * 16;
      const ly = g.yT - m.roofH * 0.62;
      roundRect(ctx, lx - 10, ly - 8, 20, 12, 2, [134, 174, 182], { stroke: WALLS.iron.dark, sw: 1.6 });
      line(ctx, lx, ly - 8, lx, ly + 4, WALLS.iron.dark, 1.4, 0.8);
      fillPoly(ctx, [[lx - 12, ly - 8], [lx, ly - 16], [lx + 12, ly - 8]], roofPal.hi, 0.85);
      strokePoly(ctx, [[lx - 12, ly - 8], [lx, ly - 16], [lx + 12, ly - 8]], roofPal.deep, 1.8, false, 0.8);
    }
  }

  // Chimneys above roof.
  const chimneyMat = e >= 4 ? (st.mat === 'brick' ? 'brick' : e === 5 ? 'brick' : 'stone') : e === 3 ? (prof.finish === 0 ? 'stone' : 'plaster') : 'plaster';
  const chimneyPal = chimneyMat === 'brick' ? WALLS.brickDark : chimneyMat === 'stone' ? WALLS.stone : WALLS.plasterWarm;
  for (const ch of m.chimneys) {
    drawChimney(ctx, ch.x, ch.topY, ch.baseY, ch.w, chimneyMat, chimneyPal, {});
  }

  // Windows and door on the front wall.
  const winCool = e === 5;
  const winOpt = { style: e >= 4 ? 'arch' : 'plain', cool: winCool, frame: e <= 2 ? WALLS.darkTimber.dark : WALLS.stone.dark };
  const groundY = g.yB - (e === 3 ? 16 : e >= 4 ? g.h * 0.34 : g.h * 0.48);
  const ww0 = e === 0 ? 11 : e === 1 ? 12 : 13;
  const wh0 = e === 0 ? 14 : e === 1 ? 15 : 17;
  if (e <= 2) {
    drawWindow(ctx, -m.doorSide * 27, g.yB - g.h * (e === 2 ? 0.52 : 0.5), ww0, wh0, winOpt);
    if (e >= 1) drawWindow(ctx, m.doorSide * 31, g.yB - g.h * 0.5, ww0, wh0, winOpt);
  } else {
    drawWindow(ctx, -31, groundY, 13, 17, winOpt);
    if (m.doorX <= 0) drawWindow(ctx, 31, groundY, 13, 17, winOpt);
    else drawWindow(ctx, -13, groundY, 13, 17, winOpt);
    // Upper storey windows.
    const upperY = g.yT + (e === 3 ? 15 : g.h * 0.27);
    const upperXs = e === 3 ? [-24, 24] : (prof.finish === 0 ? [-25, 25] : [-27, 0, 27]);
    for (const ux of upperXs) {
      if (e === 3 && Math.abs(ux - m.doorX) < 8) continue;
      drawWindow(ctx, ux, upperY, e === 5 ? 12 : 11, e === 5 ? 16 : 15, { ...winOpt, style: e === 5 ? 'plain' : 'arch' });
      if (e >= 4) {
        // Flower box / planter under upper windows.
        roundRect(ctx, ux - 8, upperY + 9.5, 16, 3.2, 1, [116, 78, 52]);
        ellipse(ctx, ux - 4, upperY + 8.5, 3, 2.2, C.leaf);
        ellipse(ctx, ux + 1, upperY + 8.2, 3.2, 2.4, C.leafLight);
        ellipse(ctx, ux + 5, upperY + 8.6, 2.4, 2.0, C.leaf);
        ellipse(ctx, ux - 1, upperY + 7.4, 1.3, 1.3, [226, 112, 96]);
      }
    }
  }
  // Door.
  const doorW = e === 0 ? 18 : e === 1 ? 19 : e === 2 ? 20 : 22;
  const doorH = e === 0 ? 28 : e === 1 ? 30 : e === 2 ? 32 : e === 3 ? 34 : 36;
  const doorStyle = e === 0 ? 'wood' : e === 1 ? 'wood' : e === 2 ? 'arch' : e === 3 ? 'arch' : e === 4 ? 'arch' : 'gate';
  drawDoor(ctx, m.doorX, g.yB, doorW, doorH, {
    style: doorStyle,
    double: e >= 4,
    steps: e >= 3 ? 2 : e >= 1 ? 1 : 0,
    wood: e === 5 ? [104, 70, 52] : [122, 82, 54],
    woodHi: e === 5 ? [160, 116, 78] : [180, 132, 86],
    frame: WALLS.darkTimber.dark,
    lamp: e >= 3,
    lampSide: m.doorSide,
    lintel: e >= 4 ? WALLS.stone.hi : WALLS.timber.hi,
  });

  // Protruding porch / entry canopy, era by era.
  const px = m.doorX;
  const drawPorchRoof = (topL, topR, botL, botR, material, palR) => {
    roofSurface(ctx, [topL, topR, botR, botL], palR, material, { cols: 7, rows: 3, seed: prof.seed + 44 });
    line(ctx, botL[0], botL[1] + 1, botR[0], botR[1] + 1, palR.deep, 2.8, 0.9);
    line(ctx, topL[0], topL[1] - 1, topR[0], topR[1] - 1, palR.hi, 1.3, 0.5);
  };
  if (e === 0) {
    // Flat threshold stone and a drying log bundle beside the door.
    fillPoly(ctx, [[px - 14, 2], [px + 14, 2], [px + 11, -2.6], [px - 17, -2.6]], [176, 160, 132]);
    line(ctx, px - 14, -2.6, px + 11, -2.6, [226, 212, 182], 1.3, 0.7);
    const sx = -m.doorSide * 34;
    drawLog(ctx, sx - 8, -3, 20, 3.4, LOGS[1], { ang: -0.12 });
    drawLog(ctx, sx - 4, -6.4, 20, 3.0, LOGS[2], { ang: -0.12 });
  } else if (e === 1) {
    // Lean-to thatched porch on two timber posts.
    const beamY = -46;
    drawPorchRoof([px - 19, beamY - 2], [px + 19, beamY - 2], [px - 24, -34], [px + 24, -34], 'thatch', roofPal);
    line(ctx, px - 18, -34, px - 18, 1, WALLS.darkTimber.dark, 3.4, 0.95);
    line(ctx, px + 19, -34, px + 19, 1, WALLS.darkTimber.dark, 3.4, 0.95);
    line(ctx, px - 18.8, -34, px - 18.8, 1, WALLS.timber.lit, 1.0, 0.5);
    line(ctx, px + 18.2, -34, px + 18.2, 1, WALLS.timber.lit, 1.0, 0.5);
    line(ctx, px - 20, -33, px + 21, -33, WALLS.darkTimber.dark, 2.6, 0.9);
  } else if (e === 2) {
    // Tiled entrance canopy with two posts.
    drawPorchRoof([px - 20, -56], [px + 20, -56], [px - 25, -39], [px + 25, -39], 'tile', roofPal);
    line(ctx, px - 19, -39, px - 19, 1, WALLS.darkTimber.dark, 3.2, 0.95);
    line(ctx, px + 20, -39, px + 20, 1, WALLS.darkTimber.dark, 3.2, 0.95);
    line(ctx, px - 20, -38, px + 21, -38, WALLS.darkTimber.dark, 2.4, 0.9);
    for (let k = 0; k < 5; k += 1) {
      const x = px - 22 + k * 11;
      line(ctx, x, -39, x, -43, roofPal.deep, 1.7, 0.85);
    }
  } else if (e === 3) {
    // Two-storey projecting porch / balcony over the entrance.
    const beamY = -45;
    drawPorchRoof([px - 22, -58], [px + 22, -58], [px - 26, -43], [px + 26, -43], 'tile', roofPal);
    // Posts and balcony railing.
    for (const s of [-1, 1]) {
      line(ctx, px + s * 21, -42, px + s * 21, 1, WALLS.darkTimber.dark, 3.4, 0.95);
      line(ctx, px + s * 21 - 0.9, -42, px + s * 21 - 0.9, 1, WALLS.timber.lit, 1.0, 0.45);
    }
    line(ctx, px - 23, -42, px + 23, -42, WALLS.darkTimber.dark, 3.2, 0.95);
    line(ctx, px - 23, -42.8, px + 23, -42.8, WALLS.timber.hi, 1.1, 0.5);
    for (let k = 0; k < 6; k += 1) {
      line(ctx, px - 18 + k * 7.2, beamY, px - 18 + k * 7.2, -42, WALLS.darkTimber.dark, 2.0, 0.85);
    }
    // Small balcony planter.
    roundRect(ctx, px - 15, -45, 30, 3.4, 1, [116, 78, 52]);
    for (let k = 0; k < 4; k += 1) ellipse(ctx, px - 11 + k * 7.2, -46.4, 3, 2.2, k % 2 ? C.leafLight : C.leaf);
  } else if (e === 4) {
    // Stone portico with columns, pediment and broad steps.
    const colH = 40;
    const topY = -colH - 8;
    // Steps.
    for (let k = 0; k < 2; k += 1) {
      const sw = 30 + k * 6;
      fillPoly(ctx, [[px - sw, 1 + k * 3], [px + sw, 1 + k * 3], [px + sw - 2, 4 + k * 3], [px - sw + 2, 4 + k * 3]], k ? [172, 162, 146] : [208, 196, 172]);
    }
    // Columns.
    for (const s of [-1, 1]) {
      const cx0 = px + s * 17;
      roundRect(ctx, cx0 - 3.4, topY, 6.8, colH, 1.2, WALLS.stone.lit, { stroke: WALLS.stone.joint, sw: 1.0 });
      line(ctx, cx0 - 1.4, topY + 2, cx0 - 1.4, topY + colH - 2, WALLS.stone.hi, 1.4, 0.75);
      roundRect(ctx, cx0 - 5, topY - 3, 10, 4, 1, WALLS.stone.mid);
      roundRect(ctx, cx0 - 5, topY + colH - 3, 10, 4, 1, WALLS.stone.mid);
    }
    // Entablature + pediment.
    fillPoly(ctx, [[px - 25, topY - 2], [px + 25, topY - 2], [px + 25, topY - 9], [px - 25, topY - 9]], WALLS.stone.lit);
    fillPoly(ctx, [[px - 25, topY - 2], [px + 25, topY - 2], [px + 29, topY - 2], [px + 25, topY - 3]], WALLS.stone.shade);
    fillPoly(ctx, [[px - 27, topY - 9], [px, topY - 23], [px + 27, topY - 9]], roofPal.main);
    fillPoly(ctx, [[px - 27, topY - 9], [px, topY - 23], [px + 1, topY - 23], [px - 11, topY - 9]], roofPal.hi, 0.55);
    strokePoly(ctx, [[px - 27, topY - 9], [px, topY - 23], [px + 27, topY - 9]], roofPal.deep, 2.6, false, 0.9);
    line(ctx, px - 24, topY - 9, px + 24, topY - 9, WALLS.stone.hi, 1.5, 0.7);
    // Circular relief in pediment.
    ellipse(ctx, px, topY - 14, 3.4, 3.4, C.gold, { alpha: 0.85 });
  } else {
    // Industrial brick/stone porch with glazed iron canopy and three steps.
    const glassY = -52;
    for (let k = 0; k < 3; k += 1) {
      const sw = 28 + k * 6;
      fillPoly(ctx, [[px - sw, 1 + k * 3], [px + sw, 1 + k * 3], [px + sw - 2, 4 + k * 3], [px - sw + 2, 4 + k * 3]], k === 1 ? [186, 174, 156] : k ? [166, 156, 142] : [212, 200, 178]);
    }
    // Iron posts.
    for (const s of [-1, 1]) {
      const cx0 = px + s * 19;
      line(ctx, cx0, 1, cx0, glassY + 2, WALLS.iron.dark, 2.8, 0.95);
      line(ctx, cx0 - 0.8, 1, cx0 - 0.8, glassY + 2, WALLS.iron.hi, 0.9, 0.55);
      // Decorative scroll bracket.
      line(ctx, cx0, glassY + 10, cx0 - s * 6, glassY + 1, WALLS.iron.mid, 1.8, 0.8);
    }
    // Glazed canopy roof.
    const cq = [[px - 22, glassY - 9], [px + 22, glassY - 9], [px + 26, glassY + 2], [px - 26, glassY + 2]];
    fillPoly(ctx, cq, [140, 178, 184], 0.75);
    roofSurface(ctx, cq, roofPal, 'metal', { cols: 6, rows: 2, seed: prof.seed + 77 });
    line(ctx, px - 26, glassY + 3, px + 26, glassY + 3, WALLS.iron.dark, 2.8, 0.9);
    for (let k = 0; k <= 4; k += 1) {
      const x = px - 22 + k * 11;
      line(ctx, x, glassY - 9, x + (k - 2) * 0.8, glassY + 2, WALLS.iron.dark, 1.5, 0.7);
    }
    line(ctx, px - 24, glassY - 9, px + 24, glassY - 9, roofPal.hi, 1.5, 0.7);
  }

  // Side decoration: woodpile / barrel / planter.
  const sx = m.doorSide * 1;
  if (e >= 1 && e <= 2) {
    const bx = sx * (m.w / 2 + 4);
    drawBarrel(ctx, bx, 4, 11, 16, { pal: WALLS.timber });
    drawPineBush(ctx, bx - sx * 1.5, -16, 0.55);
  } else if (e >= 4) {
    for (const s of [-1, 1]) {
      const fx = s * (m.w / 2 + (s === m.doorSide ? 3 : 4));
      roundRect(ctx, fx - 5, -8, 10, 8.4, 1.2, WALLS.stone.mid, { stroke: WALLS.stone.dark, sw: 1 });
      ellipse(ctx, fx, -13, 6.8, 5.6, C.leaf);
      ellipse(ctx, fx - 1.4, -15, 4.2, 3.4, C.leafLight);
      ellipse(ctx, fx + 2, -13.4, 1.8, 1.8, [224, 118, 96]);
    }
  }
}

function houseLocalAnchors(prof) {
  const m = houseModel(prof);
  const smoke = m.chimneys.length ? { x: m.chimneys[0].x, y: m.chimneys[0].topY - 4 } : null;
  return { smoke, flag: null };
}

// ---------------------------------------------------------------------------
// Reusable building shell (walls + gable/hip roof)
// ---------------------------------------------------------------------------

function paintGableTriangle(ctx, tri, mat, pal, seed, opt = {}) {
  const yTop = Math.min(tri[0][1], tri[1][1], tri[2][1]);
  const yBot = Math.max(tri[0][1], tri[1][1]);
  const x0 = Math.min(tri[0][0], tri[1][0], tri[2][0]);
  const x1 = Math.max(tri[0][0], tri[1][0], tri[2][0]);
  fillGrad(ctx, tri, pal.lit, pal.mid, yTop, yBot);
  if (mat === 'stone' || mat === 'stoneCool' || mat === 'stoneWarm') {
    stoneTexture(ctx, tri, x0, x1, yTop, yBot, pal, { seed, rowH: 9, colW: 14 });
  } else if (mat === 'brick' || mat === 'brickDark') {
    brickTexture(ctx, tri, x0, x1, yTop, yBot, pal, { seed, rowH: 6, colW: 11 });
  } else if (mat === 'planks' || mat === 'timber') {
    plankTexture(ctx, tri, x0, x1, yTop, yBot, pal, { seed, step: 8, vertical: true });
  } else if (mat === 'wattle') {
    wattleTexture(ctx, tri, x0, x1, yTop, yBot, pal, seed);
  } else if (mat === 'plaster' || mat === 'plasterWarm' || mat === 'daub') {
    plasterTexture(ctx, tri, x0, x1, yTop, yBot, pal, seed);
  }
  if (opt.timber) {
    const tcol = WALLS.darkTimber;
    const cx = tri[2][0];
    const apexY = tri[2][1];
    line(ctx, cx, apexY + 4, cx, yBot, tcol.dark, 4.0, 0.92);
    line(ctx, cx - 1.2, apexY + 4, cx - 1.2, yBot, tcol.hi, 1.2, 0.55);
    const cy = yBot - (yBot - apexY) * 0.42;
    line(ctx, tri[0][0] + 8, cy, tri[1][0] - 8, cy, tcol.dark, 3.6, 0.9);
    line(ctx, tri[0][0] + 12, cy - 4, cx - 4, apexY + (yBot - apexY) * 0.22, tcol.dark, 3.0, 0.8);
    line(ctx, tri[1][0] - 12, cy - 4, cx + 4, apexY + (yBot - apexY) * 0.22, tcol.dark, 3.0, 0.8);
  }
}

function drawBuildingShell(ctx, o) {
  const g = wallGeom(o.cx || 0, o.baseY || 0, o.w, o.h, o.d);
  const pal = o.pal;
  const mat = o.mat;
  paintWalls(ctx, g, mat, pal, o.seed || 1);
  if (o.timber) {
    const t = o.timber;
    const top = g.yT + (t.top || 0);
    const bottom = g.yB - (t.bottom || 0);
    drawTimberBeams(ctx, g, { ...t, topY: top, bottomY: bottom });
  }
  if (o.plinth) {
    drawPlinth(ctx, g, o.plinthMat || 'stone', o.plinthPal || WALLS.stone, o.plinth, { widen: 3 });
  }
  if (o.extraWall) o.extraWall(ctx, g);
  const material = o.material;
  const roofPal = o.roofPal;
  let roof;
  if (o.gable) {
    const tri = [[g.xL - 1, g.yT + 1], [g.xR + 1, g.yT + 1], [g.cx + (o.apexShift || 0), g.yT - o.roofH + 2]];
    paintGableTriangle(ctx, tri, mat, pal, (o.seed || 1) + 3, { timber: o.gableTimber });
    if (o.gableFeature) o.gableFeature(ctx, tri, g);
    roof = gableRoof(ctx, g, o.roofH, o.ov ?? 7, roofPal, material, { seed: o.seed || 1, w: o.w, d: o.d, apexShift: o.apexShift || 0 });
  } else {
    roof = hipRoof(ctx, g, o.roofH, o.ov ?? 7, roofPal, material, {
      seed: o.seed || 1, ridgeFrac: o.ridgeFrac ?? 0.44, minRidge: o.minRidge, cols: o.cols, rows: o.rows,
    });
  }
  return { g, roof };
}

// ---------------------------------------------------------------------------
// Side panels / openings helpers
// ---------------------------------------------------------------------------

function drawOpening(ctx, x, y, w, h, opt = {}) {
  // Dark interior opening with optional warm glow, frame and contents.
  const frame = opt.frame || WALLS.darkTimber.dark;
  fillPoly(ctx, [[x - w / 2 - 2.4, y], [x + w / 2 + 2.4, y], [x + w / 2 + 2.4, y - h - 2.4], [x - w / 2 - 2.4, y - h - 2.4]], frame);
  fillPoly(ctx, [[x - w / 2, y], [x + w / 2, y], [x + w / 2, y - h], [x - w / 2, y - h]], opt.fill || [48, 38, 34]);
  clipToPoly(ctx, [[x - w / 2, y], [x + w / 2, y], [x + w / 2, y - h], [x - w / 2, y - h]], () => {
    // Receding interior side.
    fillPoly(ctx, [[x + w * 0.12, y], [x + w / 2, y], [x + w / 2, y - h], [x + w * 0.12, y - h]], [28, 22, 24], 0.55);
    if (opt.glow) {
      const gr = ctx.createRadialGradient(x, y - h * 0.26, 1, x, y - h * 0.26, w * 0.75);
      gr.addColorStop(0, css(opt.glow, 0.75));
      gr.addColorStop(1, css(opt.glow, 0));
      ctx.fillStyle = gr;
      ctx.fillRect(x - w / 2, y - h, w, h);
    }
    if (opt.inner) opt.inner(ctx, x, y, w, h);
  });
  line(ctx, x - w / 2 - 1, y - h - 2.4, x + w / 2 + 1, y - h - 2.4, opt.beam || WALLS.timber.hi, 2.2, 0.75);
  line(ctx, x - w / 2 - 2, y, x - w / 2 - 2, y - h - 2, frame, 2.0, 0.85);
}

function drawPost(ctx, x, yBase, yTop, width = 4.2, col = WALLS.darkTimber) {
  line(ctx, x, yBase, x, yTop, col.dark, width, 0.96);
  line(ctx, x - width * 0.34, yBase, x - width * 0.34, yTop, col.lit, Math.max(1.0, width * 0.24), 0.75);
}

// ---------------------------------------------------------------------------
// Tent
// ---------------------------------------------------------------------------

function drawTent(ctx, prof) {
  const e = prof.era;
  const f = prof.finish;
  const roofPal = roofPalette(prof.roofMaterial, e, f, prof.seed);
  if (e <= 1) {
    // Hide / canvas ridge tent.
    const sc = e === 0 ? 1 : 1.08;
    const high = (78 + (f === 1 ? 5 : 0)) * sc;
    const w = (84 + (e === 1 ? 6 : 0)) * (f === 2 ? 1.04 : 1);
    // Shadow strip / ground mat.
    ellipse(ctx, 2, 2, 40 * sc, 8 * sc, [40, 36, 30], { alpha: 0.22 });
    // Rear tent panel (shade).
    fillPoly(ctx, [[-w * 0.5, -4], [w * 0.46, -8], [8, -high + 6], [-10, -high + 3]], e === 0 ? [150, 124, 96] : [176, 154, 126]);
    // Left/front lit panel.
    const mainCol = e === 0 ? [228, 204, 164] : [244, 232, 204];
    const hiCol = shade(mainCol, 16);
    const loCol = shade(mainCol, -46);
    const apex = [2, -high];
    const left = [-w * 0.52, -2];
    const front = [12, 2];
    const right = [w * 0.48, -6];
    const g = ctx.createLinearGradient(left[0], -high, front[0], 0);
    g.addColorStop(0, css(hiCol));
    g.addColorStop(0.65, css(mainCol));
    g.addColorStop(1, css(loCol));
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(left[0], left[1]);
    ctx.lineTo(apex[0], apex[1]);
    ctx.lineTo(right[0], right[1]);
    ctx.lineTo(front[0], front[1]);
    ctx.closePath();
    ctx.fill();
    // Canvas seams and folds.
    for (let k = 1; k < 5; k += 1) {
      const u = k / 5;
      const ex = left[0] + (right[0] - left[0]) * u;
      const ey = left[1] + (right[1] - left[1]) * u;
      line(ctx, apex[0], apex[1] + 4, ex, ey, loCol, 1.4, 0.5);
    }
    if (e === 1) {
      // Woven geometric band along the front eave.
      const bandPts = [];
      for (let k = 0; k <= 8; k += 1) {
        const u = k / 8;
        bandPts.push([left[0] + (front[0] - left[0]) * u, left[1] + (front[1] - left[1]) * u - 14]);
      }
      strokePoly(ctx, bandPts, [188, 100, 76], 5.0, false, 0.9);
      for (let k = 0; k < 8; k += 2) {
        const p = bandPts[k];
        fillPoly(ctx, [[p[0] - 3, p[1] + 3], [p[0], p[1] - 4], [p[0] + 3, p[1] + 3]], [244, 224, 180], 0.9);
      }
    }
    // Front opening: dark triangular flap with interior glow.
    const opening = [[front[0] - 15, front[1] - 2], [front[0] + 2, front[1] - high * 0.62], [front[0] + 16, front[1] - 2]];
    fillPoly(ctx, opening, [42, 34, 32]);
    if (e === 0) {
      const ember = ctx.createRadialGradient(front[0], front[1] - 8, 1, front[0], front[1] - 8, 15);
      ember.addColorStop(0, 'rgba(250,170,80,0.65)');
      ember.addColorStop(1, 'rgba(250,170,80,0)');
      ctx.fillStyle = ember;
      ctx.fillRect(front[0] - 18, front[1] - 26, 36, 28);
    } else {
      drawCrate(ctx, front[0] + 1, front[1] - 2, 10, { pal: WALLS.timber });
    }
    // Flap edge lit and fold.
    strokePoly(ctx, [[front[0] - 15, front[1] - 2], [front[0] + 2, front[1] - high * 0.62]], hiCol, 3.0, false, 0.9);
    strokePoly(ctx, [[front[0] + 2, front[1] - high * 0.62], [front[0] + 16, front[1] - 2]], loCol, 2.6, false, 0.9);
    // Crossed support poles at the apex.
    const poleCol = WALLS.darkTimber.dark;
    line(ctx, apex[0] - 2, apex[1] + 14, apex[0] - 14, -2, poleCol, 3.8, 0.95);
    line(ctx, apex[0] + 2, apex[1] + 12, apex[0] + 12, -2, poleCol, 3.8, 0.95);
    line(ctx, apex[0] - 2, apex[1] + 14, apex[0] - 13, -2, WALLS.timber.hi, 1.0, 0.5);
    line(ctx, apex[0] - 8, apex[1] - 1, apex[0] + 10, apex[1] - 1, poleCol, 3.2, 0.95);
    line(ctx, apex[0] - 9, apex[1] - 2, apex[0] + 10, apex[1] - 2, WALLS.timber.hi, 1.0, 0.55);
    // Laundry / decorative pennant.
    fillPoly(ctx, [[apex[0] + 8, apex[1] - 1], [apex[0] + 21, apex[1] + 3], [apex[0] + 8, apex[1] + 9]], e === 0 ? C.redCloth : C.blueCloth, 0.9);
    // Guy ropes + pegs.
    const ropeC = C.rope;
    line(ctx, apex[0], apex[1] + 5, -w * 0.56, 2, ropeC, 1.4, 0.85);
    line(ctx, apex[0], apex[1] + 5, w * 0.54, 0, ropeC, 1.4, 0.85);
    line(ctx, -w * 0.55, -3, -w * 0.55, 4, poleCol, 2.2, 0.9);
    line(ctx, w * 0.53, -5, w * 0.53, 3, poleCol, 2.2, 0.9);
    // Campfire ring / bundles.
    if (e === 0) {
      for (let k = 0; k < 6; k += 1) {
        const a = (k / 6) * TAU;
        ellipse(ctx, -30 + Math.cos(a) * 8, 4 + Math.sin(a) * 3, 3, 2.2, [152, 146, 136]);
      }
      ellipse(ctx, -30, 2.6, 5, 2.2, [250, 150, 60], { alpha: 0.8 });
      ellipse(ctx, -30, 1.6, 2.4, 1.6, [255, 224, 140], { alpha: 0.9 });
    } else {
      drawBarrel(ctx, 30, 4, 11, 15, { pal: WALLS.timber });
      drawSack(ctx, 18, 5, 12, 12, [224, 196, 146]);
    }
  } else {
    // Striped pavilion tent (bronze -> industrial), stays compact.
    const sc = 1 + (e - 2) * 0.025;
    const w = 66 * sc;
    const d = 34 * sc;
    const h = 34;
    const roofH = 44 + (e >= 4 ? 3 : 0);
    const cols = e === 2 ? [C.redCloth, C.creamCloth] : e === 3 ? [[164, 72, 62], C.creamCloth] : e === 4 ? [C.blueCloth, C.creamCloth] : [C.tealCloth, C.creamCloth];
    const g = wallGeom(0, 0, w, h, d);
    const wallPal = e === 2 ? WALLS.canvas : e === 3 ? wallPalette('plasterWarm', f) : e === 4 ? WALLS.plankLike || WALLS.canvas : WALLS.canvas;
    const pal = wallPal;
    // Deck / platform.
    if (e >= 3) {
      fillPoly(ctx, [[g.xL - 8, 1], [g.xR + 8, 1], [g.xR + g.sideDx + 9, -g.sideDy - 2], [g.xL + g.sideDx - 8, -g.sideDy - 4]], e === 5 ? [176, 164, 146] : [164, 122, 78]);
      for (let k = 0; k < 6; k += 1) line(ctx, g.xL - 6 + k * 15, 0, g.xL - 2 + k * 15 + g.sideDx, -g.sideDy - 4, [92, 66, 46], 1.1, 0.5);
      line(ctx, g.xL - 8, 1, g.xR + 8, 1, [214, 180, 126], 1.8, 0.8);
    }
    // Canvas walls.
    paintWalls(ctx, g, 'planks', e === 3 ? WALLS.plasterWarm : WALLS.canvas, prof.seed);
    // Vertical canvas stripes on walls for mid/late eras.
    if (e >= 2) {
      clipToPoly(ctx, g.front, () => {
        for (let k = 0; k < 5; k += 1) {
          if (k % 2 === 0) continue;
          fillPoly(ctx, [[g.xL + (g.w * k) / 5, g.yB], [g.xL + (g.w * (k + 1)) / 5, g.yB], [g.xL + (g.w * (k + 1)) / 5, g.yT], [g.xL + (g.w * k) / 5, g.yT]], cols[0], 0.56);
        }
      });
      if (e === 5) {
        // Iron frame posts on the canvas hall.
        for (const fx of [0, 0.5, 1]) {
          const x = g.xL + g.w * fx;
          line(ctx, x, g.yB, x, g.yT, WALLS.iron.dark, 2.8, 0.9);
          line(ctx, x - 0.8, g.yB, x - 0.8, g.yT, WALLS.iron.hi, 0.9, 0.45);
        }
      }
    }
    // Door flap (dark tent opening with tied curtains).
    drawOpening(ctx, 0, 1, 18, 25, { fill: [46, 36, 34], glow: e >= 2 ? [240, 170, 84] : null, frame: WALLS.darkTimber.dark });
    fillPoly(ctx, [[-10, 1], [-4, 1], [-2, -22], [-8, -17]], cols[1], 0.9);
    fillPoly(ctx, [[10, 1], [4, 1], [2, -22], [8, -17]], cols[0], 0.8);
    // Canopy: striped hip roof.
    const ww = w / 2 + 8;
    const dx = d * SKX;
    const dy = d * SKY;
    const eaveY = g.yT;
    const eL = [-ww, eaveY];
    const eR = [ww, eaveY];
    const eBL = [-ww + dx, eaveY - dy];
    const eBR = [ww + dx, eaveY - dy];
    const apex = [dx * 0.5, eaveY - roofH];
    // Back hips.
    fillPoly(ctx, [[apex, eBL, eL]], shade(cols[0], 28));
    fillPoly(ctx, [[apex, eR, eBR]], shade(cols[0], -44));
    // Front stripes radiating from apex to eave.
    const stripes = e === 5 ? 7 : 6;
    for (let k = 0; k < stripes; k += 1) {
      const u0 = k / stripes;
      const u1 = (k + 1) / stripes;
      const p0 = [eL[0] + (eR[0] - eL[0]) * u0, eaveY];
      const p1 = [eL[0] + (eR[0] - eL[0]) * u1, eaveY];
      const col = k % 2 === 0 ? cols[0] : cols[1];
      const gr = ctx.createLinearGradient(apex[0], apex[1], (p0[0] + p1[0]) / 2, eaveY);
      gr.addColorStop(0, css(shade(col, 34)));
      gr.addColorStop(0.6, css(col));
      gr.addColorStop(1, css(shade(col, -34)));
      ctx.fillStyle = gr;
      ctx.beginPath();
      ctx.moveTo(apex[0], apex[1]);
      ctx.lineTo(p0[0], p0[1]);
      ctx.lineTo(p1[0], p1[1]);
      ctx.closePath();
      ctx.fill();
    }
    // Scalloped valance along front eave.
    for (let k = 0; k < stripes; k += 1) {
      const u0 = k / stripes;
      const u1 = (k + 1) / stripes;
      const x0 = eL[0] + (eR[0] - eL[0]) * u0;
      const x1 = eL[0] + (eR[0] - eL[0]) * u1;
      ctx.fillStyle = css(k % 2 === 0 ? cols[0] : cols[1]);
      ctx.beginPath();
      ctx.moveTo(x0, eaveY + 1);
      ctx.lineTo(x1, eaveY + 1);
      ctx.quadraticCurveTo((x0 + x1) / 2, eaveY + 9.5, x0, eaveY + 1);
      ctx.fill();
      ctx.strokeStyle = css(shade(cols[0], -70), 0.6);
      ctx.lineWidth = 1.1;
      ctx.stroke();
    }
    line(ctx, eL[0], eaveY + 1.4, eR[0], eaveY + 1.4, shade(cols[0], -70), 2.6, 0.9);
    line(ctx, eR[0], eaveY + 1.4, eBR[0], eBR[1] + 1.4, shade(cols[0], -80), 2.4, 0.9);
    line(ctx, apex[0], apex[1], eL[0], eaveY, cols[1], 1.8, 0.55);
    line(ctx, apex[0], apex[1], eR[0], eaveY, shade(cols[0], -70), 1.8, 0.7);
    // Center pole + finial.
    line(ctx, apex[0], apex[1] + 4, apex[0], apex[1] - 20 - (e >= 4 ? 6 : 0), WALLS.darkTimber.dark, 3.0, 0.95);
    line(ctx, apex[0] - 0.8, apex[1] + 4, apex[0] - 0.8, apex[1] - 20 - (e >= 4 ? 6 : 0), WALLS.timber.hi, 1.0, 0.55);
    ellipse(ctx, apex[0], apex[1] - 21 - (e >= 4 ? 6 : 0), 3.2, 3.2, e >= 4 ? C.gold : [206, 170, 106], { stroke: shade(C.gold, -70), sw: 1 });
    if (e >= 3) {
      // Small pennant / chest / stovepipe.
      fillPoly(ctx, [[apex[0] + 1, apex[1] - 19], [apex[0] + 15, apex[1] - 15], [apex[0] + 1, apex[1] - 11]], e >= 5 ? C.tealCloth : C.redCloth, 0.95);
      drawCrate(ctx, -w / 2 - 16, 4, 14, { pal: e === 5 ? WALLS.stone : WALLS.timber });
      if (e === 4) {
        // Small stovepipe on rear slope.
        line(ctx, 20, g.yT - 6, 20, g.yT - 42, WALLS.iron.dark, 4.6, 0.95);
        line(ctx, 18.6, g.yT - 6, 18.6, g.yT - 42, C.ironLight, 1.2, 0.55);
        ellipse(ctx, 20, g.yT - 43, 5.2, 2.2, WALLS.iron.dark);
      }
      if (e === 5) {
        // Glass roof lantern and brass fittings.
        const lx = apex[0] - 2;
        const ly = apex[1] + 10;
        roundRect(ctx, lx - 9, ly - 5, 18, 10, 2, [136, 182, 190], { stroke: WALLS.iron.dark, sw: 1.6 });
        line(ctx, lx, ly - 5, lx, ly + 5, WALLS.iron.dark, 1.3, 0.8);
        fillPoly(ctx, [[lx - 11, ly - 5], [lx, ly - 12], [lx + 11, ly - 5]], roofPal.hi, 0.8);
        drawBarrel(ctx, w / 2 + 16, 4, 11, 15, { pal: WALLS.darkTimber });
      }
    } else if (e === 2) {
      drawBarrel(ctx, w / 2 + 13, 4, 11, 15, { pal: WALLS.timber });
      drawCrate(ctx, -w / 2 - 11, 4, 13, { pal: WALLS.plasterWarm });
    }
  }
}

// ---------------------------------------------------------------------------
// Farm (small prop: scarecrow, hay, tools, well / wind pump)
// ---------------------------------------------------------------------------

function drawScarecrow(ctx, x, yBase, s, e, f) {
  // Pole and cross-arm.
  drawPost(ctx, x, yBase, yBase - 84 * s, 4.4 * s, WALLS.darkTimber);
  line(ctx, x - 29 * s, yBase - 62 * s, x + 31 * s, yBase - 68 * s, WALLS.darkTimber.dark, 4.6 * s, 0.95);
  line(ctx, x - 29 * s, yBase - 63.4 * s, x + 31 * s, yBase - 69.4 * s, WALLS.timber.hi, 1.2 * s, 0.55);
  // Straw hands.
  for (const side of [-1, 1]) {
    line(ctx, x + side * 29 * s, yBase - 65 * s, x + side * 39 * s, yBase - 58 * s, [228, 194, 114], 2.8 * s, 0.95);
    line(ctx, x + side * 29 * s, yBase - 65 * s, x + side * 37 * s, yBase - 68 * s, [206, 170, 96], 2.2 * s, 0.9);
  }
  // Tunic colour by era.
  const tunic = e === 0 ? [190, 96, 66] : e === 1 ? [196, 108, 68] : e === 2 ? [206, 104, 72] : e === 3 ? [164, 80, 64] : e === 4 ? [88, 108, 146] : [76, 128, 126];
  fillPoly(ctx, [[x - 18 * s, yBase - 58 * s], [x - 11 * s, yBase - 80 * s], [x + 14 * s, yBase - 82 * s], [x + 20 * s, yBase - 60 * s], [x + 10 * s, yBase - 44 * s], [x - 12 * s, yBase - 42 * s]], tunic);
  fillPoly(ctx, [[x - 12 * s, yBase - 42 * s], [x + 10 * s, yBase - 44 * s], [x + 8 * s, yBase - 34 * s], [x - 9 * s, yBase - 33 * s]], shade(tunic, -26));
  // Straw skirt.
  for (let k = 0; k < 5; k += 1) {
    line(ctx, x - 10 * s + k * 5 * s, yBase - 42 * s, x - 13 * s + k * 6 * s, yBase - 28 * s, [230, 196, 114], 2.0 * s, 0.95);
  }
  // Patch (later eras) / belt rope.
  if (e >= 2) fillPoly(ctx, [[x - 3 * s, yBase - 66 * s], [x + 5 * s, yBase - 67 * s], [x + 6 * s, yBase - 58 * s], [x - 2 * s, yBase - 57 * s]], [236, 204, 124], 0.92);
  line(ctx, x - 14 * s, yBase - 50 * s, x + 15 * s, yBase - 52 * s, [106, 76, 50], 2.2 * s, 0.85);
  // Sack head + stitched face.
  ellipse(ctx, x, yBase - 89 * s, 12.5 * s, 11.5 * s, [222, 196, 146], { stroke: [140, 112, 78], sw: 1.2 });
  ellipse(ctx, x - 3.5 * s, yBase - 92 * s, 7.4 * s, 6.6 * s, [246, 226, 178], { alpha: 0.72 });
  ellipse(ctx, x - 4.6 * s, yBase - 90 * s, 2.0 * s, 2.2 * s, [62, 46, 40]);
  ellipse(ctx, x + 4.4 * s, yBase - 90.4 * s, 2.0 * s, 2.2 * s, [62, 46, 40]);
  line(ctx, x - 3.4 * s, yBase - 84 * s, x + 3.4 * s, yBase - 84 * s, [96, 66, 52], 1.4 * s, 0.85);
  // Hat.
  const hatCol = e === 5 ? C.iron : e <= 1 ? [186, 144, 84] : e === 4 ? [86, 106, 140] : [206, 164, 94];
  const hatHi = e === 5 ? C.ironLight : shade(hatCol, 48);
  ellipse(ctx, x, yBase - 101 * s, 24 * s, 6.6 * s, hatCol, { stroke: shade(hatCol, -70), sw: 1.2 });
  ellipse(ctx, x - 4 * s, yBase - 101.6 * s, 17 * s, 4.4 * s, hatHi, { alpha: 0.65 });
  ellipse(ctx, x, yBase - 107 * s, 9.6 * s, 8.2 * s, hatCol, { stroke: shade(hatCol, -64), sw: 1.1 });
  ellipse(ctx, x - 2.6 * s, yBase - 109 * s, 6.0 * s, 5.0 * s, hatHi, { alpha: 0.7 });
  line(ctx, x - 9.4 * s, yBase - 102.2 * s, x + 9.4 * s, yBase - 102.2 * s, e === 5 ? C.gold : [156, 112, 70], 2.2 * s, 0.9);
}

function drawHayBale(ctx, x, y, s = 1, col = [234, 200, 118]) {
  fillPoly(ctx, [[x - 17 * s, y], [x - 16 * s, y - 24 * s], [x + 14 * s, y - 28 * s], [x + 19 * s, y - 5 * s], [x + 17 * s, y + 1]], col);
  fillPoly(ctx, [[x - 16 * s, y - 24 * s], [x + 14 * s, y - 28 * s], [x + 21 * s, y - 31 * s], [x - 9 * s, y - 27 * s]], shade(col, 30));
  fillPoly(ctx, [[x + 14 * s, y - 28 * s], [x + 21 * s, y - 31 * s], [x + 24 * s, y - 8 * s], [x + 19 * s, y - 5 * s]], shade(col, -44));
  ellipse(ctx, x - 16 * s, y - 12 * s, 4.6 * s, 11 * s, shade(col, 20), { stroke: shade(col, -60), sw: 1.1 });
  for (let k = 0; k < 4; k += 1) {
    line(ctx, x - 8 * s + k * 7 * s, y - 23 * s, x - 4 * s + k * 7 * s, y - 3 * s, shade(col, -50), 1.3, 0.55);
  }
}

function drawWindPump(ctx, x, yBase) {
  // Small farm wind pump (industrial era) with lattice tower and 4-blade rotor.
  const topY = yBase - 92;
  const col = WALLS.iron;
  // Lattice legs.
  for (const s of [-1, 1]) {
    line(ctx, x + s * 15, yBase, x + s * 4.5, topY, col.dark, 2.8, 0.95);
    line(ctx, x + s * 13.2, yBase, x + s * 3.4, topY, col.hi, 0.9, 0.5);
  }
  for (let k = 0; k < 4; k += 1) {
    const y0 = yBase - k * 20;
    const y1 = yBase - (k + 1) * 20;
    const w0 = 15 - k * 2.6;
    const w1 = 15 - (k + 1) * 2.6;
    line(ctx, x - w0, y0, x + w0, y0, col.mid, 1.8, 0.9);
    line(ctx, x - w0, y0, x + w1, y1, col.mid, 1.5, 0.8);
    line(ctx, x + w0, y0, x - w1, y1, col.mid, 1.5, 0.8);
  }
  // Rotor hub + blades.
  const hubY = topY - 2;
  ellipse(ctx, x, hubY, 4.2, 4.2, col.dark, { stroke: col.hi, sw: 1.2 });
  for (let k = 0; k < 4; k += 1) {
    const a = k * Math.PI / 2 + 0.35;
    const px = x + Math.cos(a) * 22;
    const py = hubY + Math.sin(a) * 22;
    line(ctx, x, hubY, px, py, [96, 74, 58], 3.0, 0.95);
    const tx = x + Math.cos(a + 0.2) * 25;
    const ty = hubY + Math.sin(a + 0.2) * 25;
    fillPoly(ctx, [[px, py], [tx, ty], [tx - Math.sin(a) * 5, ty + Math.cos(a) * 5], [px - Math.sin(a) * 3, py + Math.cos(a) * 3]], [224, 208, 176], 0.94);
    strokePoly(ctx, [[px, py], [tx, ty], [tx - Math.sin(a) * 5, ty + Math.cos(a) * 5], [px - Math.sin(a) * 3, py + Math.cos(a) * 3]], [124, 104, 82], 0.9, true, 0.7);
  }
  // Tail vane + pump spout.
  line(ctx, x + 3, hubY, x + 30, hubY - 8, col.dark, 2.2, 0.95);
  fillPoly(ctx, [[x + 26, hubY - 12], [x + 41, hubY - 15], [x + 39, hubY + 2], [x + 24, hubY - 1]], C.redCloth, 0.92);
  line(ctx, x - 15, yBase - 6, x - 25, yBase - 2, col.dark, 3.0, 0.9);
  ellipse(ctx, x - 26, yBase - 2, 5.5, 2.2, C.water, { alpha: 0.75 });
}

function drawFarm(ctx, prof) {
  const e = prof.era;
  const f = prof.finish;
  const pal = wallPalette(e >= 4 ? 'stone' : e >= 2 ? 'plasterWarm' : 'timber', f);
  const roofPal = roofPalette(prof.roofMaterial, e, f, prof.seed);
  if (e === 0) {
    // Primitive plot: scarecrow, single hay bale, pitchfork, small basket.
    drawHayBale(ctx, -22, 3, 0.7, [226, 190, 108]);
    drawScarecrow(ctx, 10, 2, 0.8, e, f);
    line(ctx, 38, 2, 31, -42, WALLS.darkTimber.dark, 2.6, 0.95);
    for (let k = 0; k < 3; k += 1) line(ctx, 29 + k * 2.2, -41 + k * 1.0, 35 + k * 2.2, -35 + k * 1.0, WALLS.timber.hi, 1.6, 0.9);
    ellipse(ctx, -4, 3, 30, 6.5, [44, 44, 34], { alpha: 0.18 });
    drawBasket(ctx, -38, 3, 14, 10, { produce: [[214, 90, 64], [236, 190, 92], [130, 168, 88], [232, 150, 74]] });
  } else if (e === 1) {
    drawHayBale(ctx, -26, 3, 0.85, [232, 196, 114]);
    drawHayBale(ctx, -14, -12, 0.68, [222, 184, 102]);
    drawScarecrow(ctx, 14, 2, 0.86, e, f);
    drawBarrel(ctx, 40, 4, 13, 17, { pal: WALLS.timber, hoop: WALLS.darkTimber.dark });
    line(ctx, -42, 4, -42, -24, WALLS.darkTimber.dark, 2.8, 0.92);
    line(ctx, -52, -18, -32, -21, WALLS.darkTimber.dark, 2.6, 0.9);
    line(ctx, -52, -16.5, -32, -19.5, WALLS.timber.hi, 0.9, 0.5);
    ellipse(ctx, 2, 4, 36, 7, [44, 44, 34], { alpha: 0.16 });
  } else if (e === 2) {
    drawScarecrow(ctx, -12, 2, 0.94, e, f);
    drawHayBale(ctx, 26, 4, 0.95, [238, 204, 122]);
    drawHayBale(ctx, 36, -16, 0.72, [226, 190, 110]);
    // Clay amphorae / jars.
    for (const [jx, jy, sc] of [[-48, 4, 1], [-36, 5, 0.82]]) {
      ellipse(ctx, jx, jy, 7 * sc, 11 * sc, [188, 106, 76], { stroke: [112, 62, 48], sw: 1.1 });
      ellipse(ctx, jx - 2 * sc, jy - 3 * sc, 3.2 * sc, 5 * sc, [232, 156, 112], { alpha: 0.65 });
      ellipse(ctx, jx, jy - 12 * sc, 3.4 * sc, 2.2 * sc, [156, 86, 62]);
    }
    drawBasket(ctx, 50, 5, 15, 11, { produce: [[214, 74, 60], [240, 198, 96], [128, 170, 92], [224, 132, 74]] });
    ellipse(ctx, 4, 4, 42, 7.5, [44, 44, 34], { alpha: 0.16 });
  } else if (e === 3) {
    drawScarecrow(ctx, -20, 2, 1.0, e, f);
    drawHayBale(ctx, 16, 4, 0.98, [234, 198, 116]);
    drawHayBale(ctx, 28, -17, 0.8, [220, 182, 102]);
    drawHayBale(ctx, -2, -17, 0.72, [240, 206, 126]);
    // Small handcart with sacks.
    fillPoly(ctx, [[24, 4], [56, 0], [61, -13], [32, -11]], WALLS.timber.mid);
    fillPoly(ctx, [[24, 4], [56, 0], [58, -4], [27, 0]], WALLS.timber.lit);
    strokePoly(ctx, [[24, 4], [56, 0], [61, -13], [32, -11]], WALLS.darkTimber.dark, 1.8, true, 0.8);
    drawWheel(ctx, 58, 1, 9, { spokes: 5 });
    drawSack(ctx, 40, -11, 14, 13, [224, 196, 146]);
    line(ctx, 26, 2, 43, -24, WALLS.timber.dark, 2.8, 0.95);
    // Scythe leaning.
    line(ctx, -50, 4, -42, -36, WALLS.darkTimber.dark, 2.6, 0.95);
    line(ctx, -42, -36, -25, -31, [196, 202, 210], 2.4, 0.95);
    ellipse(ctx, 6, 4, 46, 8, [44, 44, 34], { alpha: 0.16 });
  } else if (e === 4) {
    // Stone well with small slate roof + scarecrow + hay bales + sacks.
    const wx = -24;
    const wy = 4;
    ctx.save();
    // Well base (stone ring).
    fillPoly(ctx, [[wx - 20, wy], [wx + 20, wy], [wx + 18, wy - 14], [wx - 18, wy - 14]], WALLS.stone.mid);
    stoneTexture(ctx, [[wx - 20, wy], [wx + 20, wy], [wx + 18, wy - 14], [wx - 18, wy - 14]], wx - 20, wx + 20, wy - 14, wy, WALLS.stone, { rowH: 7, colW: 12, seed: 61 });
    ellipse(ctx, wx, wy - 14, 18, 5, WALLS.stone.lit, { stroke: WALLS.stone.dark, sw: 1.2 });
    ellipse(ctx, wx, wy - 13.2, 13.6, 3.4, [44, 58, 66]);
    ellipse(ctx, wx - 3, wy - 13.6, 7, 1.6, [96, 134, 144], { alpha: 0.6 });
    // Posts and roof.
    drawPost(ctx, wx - 16, wy - 12, wy - 54, 3.6, WALLS.darkTimber);
    drawPost(ctx, wx + 16, wy - 12, wy - 54, 3.6, WALLS.darkTimber);
    line(ctx, wx - 15, wy - 44, wx + 15, wy - 44, WALLS.timber.dark, 2.8, 0.95);
    gableRoof(ctx, wallGeom(wx, wy - 54, 20, 2, 18), 16, 7, roofPal, 'slate', { seed: prof.seed + 5 });
    line(ctx, wx, wy - 44, wx, wy - 26, C.rope, 1.3, 0.9);
    drawBarrel(ctx, wx, wy - 25, 8, 10, { pal: WALLS.timber });
    ellipse(ctx, wx, wy - 35, 8, 2.6, WALLS.darkTimber.dark);
    ctx.restore();
    drawScarecrow(ctx, 26, 2, 0.9, e, f);
    drawHayBale(ctx, 4, 4, 0.86, [234, 198, 116]);
    drawSack(ctx, 48, 4, 15, 15, [224, 196, 146]);
    drawSack(ctx, 58, 3, 12, 12, [210, 180, 132]);
    ellipse(ctx, 12, 4, 48, 8, [44, 44, 34], { alpha: 0.16 });
  } else {
    // Industrial era: iron wind pump + hay bales + sacks + small tilled marker.
    drawWindPump(ctx, -22, 4);
    drawHayBale(ctx, 18, 4, 0.92, [236, 200, 118]);
    drawHayBale(ctx, 28, -15, 0.72, [222, 186, 106]);
    drawSack(ctx, 44, 4, 14, 14, [228, 202, 154]);
    drawBasket(ctx, 56, 4, 14, 10, { produce: [[214, 74, 60], [240, 198, 96], [128, 170, 92], [224, 132, 74]] });
    // Metal grain bin / milk churn.
    roundRect(ctx, 2, -18, 12, 20, 1.5, WALLS.iron.mid, { stroke: WALLS.iron.dark, sw: 1.1 });
    ellipse(ctx, 8, -18, 6, 2.2, C.ironLight);
    ellipse(ctx, 8, -28, 3.4, 3.6, C.ironLight, { stroke: WALLS.iron.dark, sw: 1 });
    line(ctx, 2.5, -10, 13.5, -10, WALLS.iron.hi, 1.2, 0.7);
  }
}

// ---------------------------------------------------------------------------
// Lumber camp
// ---------------------------------------------------------------------------

function drawLumberCamp(ctx, prof) {
  const e = prof.era;
  const f = prof.finish;
  const roofPal = roofPalette(prof.roofMaterial, e, f, prof.seed);
  const shedCx = -18;
  let g;
  let roof;
  if (e === 0) {
    // Rough lean-to on four posts with hide/thatch roof.
    const h = 44;
    const w = 80;
    ellipse(ctx, shedCx + 4, 2, 54, 10, [40, 36, 30], { alpha: 0.2 });
    // Back hide wall.
    fillPoly(ctx, [[shedCx - 36, -2], [shedCx + 34, -6], [shedCx + 30, -h + 2], [shedCx - 32, -h + 2]], [176, 150, 118]);
    for (let k = 0; k < 4; k += 1) line(ctx, shedCx - 30 + k * 20, -6, shedCx - 32 + k * 20, -h + 2, [118, 92, 68], 1.4, 0.5);
    // Posts.
    for (const [px, py] of [[shedCx - 38, 0], [shedCx + 34, -4], [shedCx - 8, -8], [shedCx + 52, -10]]) drawPost(ctx, px, py, py - h - 4, 4.4);
    // Slanted hide/thatch roof.
    const rq = [[shedCx - 30, -h - 6], [shedCx + 46, -h - 14], [shedCx + 64, -h + 2], [shedCx - 40, -h + 10]];
    roofSurface(ctx, rq, roofPal, 'thatch', { cols: 11, rows: 4, seed: prof.seed, fringe: true });
    strokePoly(ctx, [rq[3], rq[2]], roofPal.deep, 3.6, false, 0.9);
    strokePoly(ctx, [rq[0], rq[1]], roofPal.hi, 2.0, false, 0.6);
    // Sawbuck / workbench.
    fillPoly(ctx, [[shedCx - 32, -22], [shedCx + 8, -28], [shedCx + 16, -24], [shedCx - 24, -18]], [188, 142, 92]);
    line(ctx, shedCx - 28, -20, shedCx - 28, -2, WALLS.darkTimber.dark, 3.6);
    line(ctx, shedCx + 4, -24, shedCx + 4, -6, WALLS.darkTimber.dark, 3.6);
    // Hand saw.
    line(ctx, shedCx - 22, -25, shedCx + 2, -30, [200, 206, 212], 2.4, 0.95);
    g = null;
  } else if (e === 1) {
    // Thatched open shed on posts with plank back.
    const h = 48;
    const w = 82;
    const d = 44;
    const shell = drawBuildingShell(ctx, {
      cx: shedCx, baseY: 0, w, h, d, mat: 'planks', pal: WALLS.timber, plinth: 8, plinthPal: WALLS.stone,
      gable: false, roofH: 34, ov: 8, roofPal, material: 'thatch', seed: prof.seed, ridgeFrac: 0.42,
    });
    g = shell.g;
    roof = shell.roof;
    // Open front bay.
    drawOpening(ctx, shedCx - 4, 1, 46, 34, { fill: [48, 38, 32], frame: WALLS.darkTimber.dark });
    drawPost(ctx, shedCx - 30, 1, g.yT, 4.2);
    drawPost(ctx, shedCx + 22, 1, g.yT, 4.2);
  } else if (e === 2) {
    const shell = drawBuildingShell(ctx, {
      cx: shedCx, baseY: 0, w: 86, h: 52, d: 44, mat: 'plaster', pal: wallPalette('plasterWarm', f), plinth: 9,
      timber: { posts: [0, 0.5, 1], beams: [0, 0.5, 1], braces: true, bottom: 9 },
      gable: false, roofH: 36, ov: 8, roofPal, material: 'tile', seed: prof.seed, ridgeFrac: 0.44,
    });
    g = shell.g;
    roof = shell.roof;
    drawOpening(ctx, shedCx - 2, 1, 48, 34, { fill: [48, 38, 32], frame: WALLS.darkTimber.dark, inner: (c, x, y, w, h) => {
      for (let k = 0; k < 3; k += 1) line(c, x - w / 2 + 6 + k * 14, y - 2, x - w / 2 + 8 + k * 14, y - h + 4, [118, 84, 56], 4.2, 0.9);
    } });
    drawPost(ctx, shedCx - 29, 1, g.yT, 4.0);
    drawPost(ctx, shedCx + 28, 1, g.yT, 4.0);
    // Hoist beam with rope and hanging log.
    line(ctx, shedCx + 26, g.yT - 16, shedCx + 56, g.yT - 20, WALLS.darkTimber.dark, 4.2, 0.95);
    line(ctx, shedCx + 26, g.yT - 17.2, shedCx + 56, g.yT - 21.2, WALLS.timber.hi, 1.2, 0.6);
    line(ctx, shedCx + 50, g.yT - 19, shedCx + 50, g.yT + 12, C.rope, 1.6, 0.9);
    drawLog(ctx, shedCx + 40, g.yT + 18, 22, 5.2, LOGS[0], { ang: -0.1 });
  } else if (e === 3) {
    const shell = drawBuildingShell(ctx, {
      cx: shedCx - 2, baseY: 0, w: 90, h: 58, d: 46, mat: 'plasterWarm', pal: wallPalette('plasterWarm', f), plinth: 24,
      plinthPal: WALLS.stoneWarm,
      timber: { posts: [0, 0.5, 1], beams: [0, 0.5, 1], braces: true, top: 0, bottom: 0, upper: true },
      extraWall: (c, gg) => {
        drawTimberBeams(c, { ...gg, yB: gg.yB - 24 }, { posts: [0, 0.33, 0.66, 1], beams: [0, 0.55, 1], braces: true, width: 4.2 });
      },
      gable: true, roofH: 40, ov: 8, roofPal, material: 'tile', seed: prof.seed, gableTimber: true,
      gableFeature: (c, tri) => drawWindow(c, 0, tri[2][1] + 20, 10, 12, { style: 'arch', frame: WALLS.darkTimber.dark }),
    });
    g = shell.g;
    roof = shell.roof;
    drawOpening(ctx, shedCx - 4, 1, 48, 38, { fill: [46, 36, 32], frame: WALLS.darkTimber.dark });
    // Iron-bladed frame saw across opening.
    line(ctx, shedCx - 20, 1, shedCx - 18, g.yT + 2, WALLS.darkTimber.dark, 3.6);
    line(ctx, shedCx + 14, 1, shedCx + 12, g.yT + 2, WALLS.darkTimber.dark, 3.6);
    line(ctx, shedCx - 24, -18, shedCx + 18, -20, [188, 196, 204], 2.4, 0.95);
    // Big hoist beam + pulley.
    line(ctx, shedCx + 32, g.yT - 22, shedCx + 66, g.yT - 27, WALLS.darkTimber.dark, 4.6, 0.95);
    line(ctx, shedCx + 32, g.yT - 23.4, shedCx + 66, g.yT - 28.4, WALLS.timber.hi, 1.2, 0.6);
    line(ctx, shedCx + 34, g.yT - 14, shedCx + 60, g.yT - 23, WALLS.darkTimber.dark, 2.8, 0.85);
    drawWheel(ctx, shedCx + 58, g.yT - 24, 5.2, { rim: WALLS.darkTimber.dark, rimHi: C.ironLight, spokes: 4 });
    line(ctx, shedCx + 57, g.yT - 19, shedCx + 57, g.yT + 20, C.rope, 1.7, 0.9);
    drawLog(ctx, shedCx + 47, g.yT + 26, 22, 5.2, LOGS[1], { ang: -0.12 });
  } else if (e === 4) {
    // Stone sawmill with steep slate roof, water/saw wheel on right.
    const shell = drawBuildingShell(ctx, {
      cx: shedCx - 4, baseY: 0, w: 94, h: 64, d: 48, mat: 'stone', pal: wallPalette('stoneWarm', f), plinth: 10,
      gable: true, roofH: 44, ov: 8, roofPal, material: 'slate', seed: prof.seed,
      gableFeature: (c, tri) => {
        drawWindow(c, 0, tri[2][1] + 23, 11, 13, { style: 'arch', frame: WALLS.stone.dark });
        line(c, tri[0][0] + 10, tri[2][1] + 30, tri[1][0] - 10, tri[2][1] + 30, WALLS.stone.dark, 2.2, 0.55);
      },
    });
    g = shell.g;
    roof = shell.roof;
    drawOpening(ctx, shedCx - 6, 1, 50, 42, { fill: [44, 36, 34], frame: WALLS.darkTimber.dark, inner: (c, x, y, w, h) => {
      line(c, x - 6, y - 2, x - 6, y - h + 5, [150, 158, 166], 2.8, 0.9);
      for (let k = 0; k < 6; k += 1) line(c, x - 8 + k * 2.6, y - 2, x + 10 + k * 2.2, y - 30, [204, 208, 212], 1.0, 0.45);
    } });
    // Big saw wheel on the right flank.
    drawWheel(ctx, 66, -34, 22, { rim: WALLS.timber.dark, rimHi: WALLS.timber.hi, spokes: 8, phase: 0.2 });
    ellipse(ctx, 66, -34, 7, 7, WALLS.stone.mid, { stroke: WALLS.stone.dark, sw: 1.2 });
    // Hoist beam + rope from gable.
    line(ctx, g.xR - 6, g.yT - 24, g.xR + 26, g.yT - 30, WALLS.darkTimber.dark, 4.6, 0.95);
    line(ctx, g.xR - 6, g.yT - 25.4, g.xR + 26, g.yT - 31.4, WALLS.timber.hi, 1.2, 0.6);
    line(ctx, g.xR + 20, g.yT - 29, g.xR + 20, g.yT + 8, C.rope, 1.7, 0.9);
    drawLog(ctx, g.xR + 10, g.yT + 14, 24, 5.4, LOGS[2], { ang: -0.12 });
    // Small chimney pipe.
    drawChimney(ctx, g.xL + 22, g.yT - 52, g.yT - 10, 9, 'stone', WALLS.stoneCool);
  } else {
    // Brick steam sawmill with patina monitor roof, tall stack, iron crane and saw blade.
    const shell = drawBuildingShell(ctx, {
      cx: shedCx - 6, baseY: 0, w: 94, h: 66, d: 48, mat: 'brick', pal: wallPalette('brick', f), plinth: 12, plinthMat: 'stone', plinthPal: WALLS.stoneCool,
      gable: true, roofH: 36, ov: 8, roofPal, material: 'metal', seed: prof.seed,
      gableFeature: (c, tri) => {
        // Glass lunettes in the gable.
        drawWindow(c, 0, tri[2][1] + 22, 20, 12, { style: 'industrial', cool: true, frame: WALLS.iron.dark });
        line(c, tri[0][0] + 12, tri[2][1] + 30, tri[1][0] - 12, tri[2][1] + 30, WALLS.iron.dark, 2.6, 0.8);
      },
    });
    g = shell.g;
    roof = shell.roof;
    // Sawtooth / monitor skylight on roof.
    const mx = shedCx + 16;
    const my = g.yT - 24;
    fillPoly(ctx, [[mx - 20, my + 10], [mx - 16, my - 8], [mx + 4, my - 12], [mx + 6, my + 7]], [118, 158, 166], 0.85);
    strokePoly(ctx, [[mx - 20, my + 10], [mx - 16, my - 8], [mx + 4, my - 12], [mx + 6, my + 7]], WALLS.iron.dark, 2.0, true, 0.85);
    for (let k = 1; k < 4; k += 1) line(ctx, mx - 18 + k * 6, my - 1, mx - 17 + k * 6, my + 7, WALLS.iron.dark, 1.2, 0.65);
    // Factory opening with iron gear & circular saw.
    drawOpening(ctx, shedCx - 8, 1, 52, 44, { fill: [44, 38, 38], frame: WALLS.iron.dark, inner: (c, x, y, w, h) => {
      drawCog(c, x - 10, y - 22, 13, 8, [112, 116, 122], [186, 192, 198]);
    } });
    // Circular saw blade leaning at right.
    ellipse(ctx, 56, -16, 14, 14, [176, 184, 190], { stroke: [90, 96, 104], sw: 1.6 });
    ellipse(ctx, 56, -16, 10, 10, [204, 210, 216], { alpha: 0.55 });
    for (let k = 0; k < 12; k += 1) {
      const a = (k / 12) * TAU;
      fillPoly(ctx, [[56 + Math.cos(a) * 14, -16 + Math.sin(a) * 14], [56 + Math.cos(a + 0.2) * 18, -16 + Math.sin(a + 0.2) * 18], [56 + Math.cos(a + 0.4) * 14, -16 + Math.sin(a + 0.4) * 14]], [188, 196, 202]);
    }
    ellipse(ctx, 56, -16, 3.4, 3.4, WALLS.iron.dark);
    // Iron crane.
    line(ctx, g.xR - 4, g.yT - 20, g.xR + 30, g.yT - 32, WALLS.iron.dark, 4.6, 0.95);
    line(ctx, g.xR - 4, g.yT - 21.4, g.xR + 30, g.yT - 33.4, C.ironLight, 1.2, 0.65);
    line(ctx, g.xR + 2, g.yT - 4, g.xR + 20, g.yT - 24, WALLS.iron.dark, 2.6, 0.85);
    line(ctx, g.xR + 24, g.yT - 30, g.xR + 24, g.yT + 4, C.rope, 1.7, 0.9);
    drawLog(ctx, g.xR + 14, g.yT + 10, 22, 5.2, LOGS[0], { ang: -0.12 });
    // Tall brick smokestack at back-left.
    drawChimney(ctx, g.xL + 16, g.yT - 62, g.yT - 8, 13, 'brick', WALLS.brickDark, { extraCap: true });
  }
  // Shared foreground: log piles, planks, stump & axe.
  drawLogPile(ctx, 50, 17, {
    len: 25, r: 5.4, seed: prof.seed + 3, rows: e === 0 ? [[2, 0], [2, 1], [1, 2]] : e <= 1 ? [[3, 0], [2, 1], [1, 2]] : e <= 3 ? [[3, 0], [3, 1], [2, 2]] : [[2, 0], [2, 1], [1, 2]],
  });
  // Plank stack in later eras.
  if (e >= 2) {
    const px = e >= 4 ? 42 : 36;
    for (let row = 0; row < 4; row += 1) {
      const py = 22 - row * 4.4;
      fillPoly(ctx, [[px - 18, py], [px + 20, py - 7], [px + 27, py - 3], [px - 11, py + 4]], row % 2 ? [216, 176, 118] : [198, 156, 100]);
      line(ctx, px - 17, py - 1, px + 20, py - 8, [244, 214, 160], 1.2, 0.6);
    }
  }
  // Stump + axe on left foreground (moved forward).
  const sx = -62;
  const sy = 20;
  fillPoly(ctx, [[sx - 9, sy], [sx - 8, sy - 13], [sx + 8, sy - 13], [sx + 10, sy]], [120, 86, 56]);
  fillPoly(ctx, [[sx - 8, sy - 13], [sx + 8, sy - 13], [sx + 10, sy - 17], [sx - 6, sy - 17]], [208, 170, 116]);
  ellipse(ctx, sx, sy - 16, 8, 3.4, [176, 138, 90], { stroke: [118, 86, 56], sw: 1.1 });
  line(ctx, sx + 2, sy - 18, sx + 15, sy - 42, WALLS.timber.dark, 3.6, 0.95);
  fillPoly(ctx, [[sx + 12, sy - 40], [sx + 25, sy - 43], [sx + 22, sy - 31], [sx + 13, sy - 33]], [190, 198, 206]);
  line(ctx, sx + 14, sy - 40, sx + 23, sy - 42, [246, 250, 252], 1.2, 0.8);
}

// ---------------------------------------------------------------------------
// Mine
// ---------------------------------------------------------------------------

function drawMineCart(ctx, x, y, s = 1, opt = {}) {
  const body = opt.body || [124, 104, 92];
  const ore = opt.ore || [176, 138, 88];
  fillPoly(ctx, [[x - 17 * s, y - 17 * s], [x + 15 * s, y - 21 * s], [x + 20 * s, y - 3 * s], [x - 12 * s, y + 1 * s]], body);
  fillPoly(ctx, [[x - 17 * s, y - 17 * s], [x + 15 * s, y - 21 * s], [x + 17 * s, y - 24 * s], [x - 14 * s, y - 20 * s]], shade(body, 34));
  for (let k = 0; k < 3; k += 1) {
    fillPoly(ctx, [[x - 10 * s + k * 9 * s, y - 18 * s - k], [x + 2 * s + k * 9 * s, y - 19.5 * s - k], [x + 2 * s + k * 9 * s, y - 10 * s + k * 0.5], [x - 10 * s + k * 9 * s, y - 8.5 * s + k * 0.5]], body, 0.5);
  }
  ellipse(ctx, x - 7 * s, y - 25 * s, 10 * s, 6 * s, shade(ore, -20));
  ellipse(ctx, x + 4 * s, y - 27 * s, 8 * s, 6 * s, ore);
  ellipse(ctx, x - 1 * s, y - 29 * s, 5 * s, 3.8 * s, shade(ore, 42));
  if (opt.nugget) ellipse(ctx, x + 5 * s, y - 31 * s, 2.4 * s, 2.4 * s, opt.nugget);
  drawWheel(ctx, x - 9 * s, y, 5.6 * s, { spokes: 4, rim: opt.wheel || [72, 68, 68], rimHi: opt.wheelHi || [174, 168, 158] });
  drawWheel(ctx, x + 10 * s, y - 2 * s, 5.2 * s, { spokes: 4, rim: opt.wheel || [72, 68, 68], rimHi: opt.wheelHi || [174, 168, 158] });
}

function drawMine(ctx, prof) {
  const e = prof.era;
  const f = prof.finish;
  const roofPal = roofPalette(prof.roofMaterial, e, f, prof.seed);
  const rockPal = e <= 1 ? { lit: [186, 168, 142], mid: [146, 130, 110], shade: [102, 92, 84], dark: [68, 62, 60], hi: [222, 206, 180] }
    : e <= 3 ? { lit: [180, 172, 158], mid: [138, 132, 124], shade: [92, 92, 98], dark: [60, 62, 70], hi: [220, 212, 196] }
      : { lit: [170, 168, 164], mid: [128, 128, 130], shade: [86, 88, 96], dark: [56, 58, 68], hi: [212, 210, 202] };
  // Rock mound (bigger with era).
  drawRock(ctx, -28, 4, 72 + e * 3, 72 + e * 2, rockPal, prof.seed + 1);
  drawRock(ctx, 6, 2, 84, 84 + e * 3, rockPal, prof.seed + 2);
  drawRock(ctx, 42, 6, 62, 58 + e * 2, rockPal, prof.seed + 3);
  // Mine entrance at back-center-left.
  const ex = -8;
  const ey = 2;
  const mouthH = 38 + (e >= 3 ? 4 : 0);
  fillPoly(ctx, [[ex - 24, ey], [ex - 24, ey - mouthH], [ex, ey - mouthH - 5], [ex + 24, ey - mouthH + 1], [ex + 24, ey]], [28, 24, 26]);
  // Warm lantern glow in the tunnel.
  if (e >= 1) {
    const gr = ctx.createRadialGradient(ex - 4, ey - 14, 1, ex - 4, ey - 14, 26);
    gr.addColorStop(0, 'rgba(255,190,90,0.68)');
    gr.addColorStop(1, 'rgba(255,150,60,0)');
    ctx.fillStyle = gr;
    ctx.fillRect(ex - 28, ey - mouthH, 56, mouthH);
    ellipse(ctx, ex - 8, ey - 20, 3, 4, [255, 224, 150], { alpha: 0.9 });
  }
  // Timber gallery supports.
  const postW = e <= 1 ? 5.4 : 5.0;
  const beamCol = e >= 4 ? WALLS.darkTimber : WALLS.timber;
  drawPost(ctx, ex - 26, ey, ey - mouthH - 4, postW, beamCol);
  drawPost(ctx, ex + 26, ey, ey - mouthH - 1, postW, beamCol);
  fillPoly(ctx, [[ex - 34, ey - mouthH - 8], [ex + 34, ey - mouthH - 4], [ex + 34, ey - mouthH + 5], [ex - 34, ey - mouthH]], shade(beamCol.mid, 12));
  line(ctx, ex - 33, ey - mouthH - 7, ex + 32, ey - mouthH - 3, beamCol.hi, 1.8, 0.7);
  if (e >= 2) {
    // Stone retaining wall around the adit.
    drawRock(ctx, ex - 42, 6, 28, 44, rockPal, prof.seed + 7);
    drawRock(ctx, ex + 42, 5, 26, 38, rockPal, prof.seed + 8);
  }
  // Rails.
  const railFrom = [ex - 16, ey + 4];
  const railTo = [-66, 18];
  if (e >= 1) {
    line(ctx, railFrom[0] - 6, railFrom[1] - 2, railTo[0] - 4, railTo[1] - 2, e >= 3 ? WALLS.iron.dark : [104, 82, 62], 3.0, 0.95);
    line(ctx, railFrom[0] - 6, railFrom[1] + 3, railTo[0] - 4, railTo[1] + 3, e >= 3 ? WALLS.iron.dark : [104, 82, 62], 3.0, 0.95);
    for (let k = 0; k < 6; k += 1) {
      const t = (k + 0.5) / 6;
      const rx = railFrom[0] - 6 + (railTo[0] - 4 - (railFrom[0] - 6)) * t;
      const ry = railFrom[1] - 2 + (railTo[1] - 2 - (railFrom[1] - 2)) * t;
      line(ctx, rx - 6, ry - 1.5, rx + 5, ry + 3, e >= 3 ? WALLS.iron.mid : [128, 96, 66], 2.8, 0.9);
    }
  }
  // Cart on rails (era 1+), basket/pick for era 0.
  if (e === 0) {
    drawBasket(ctx, -48, 14, 18, 13, { col: [174, 132, 82], produce: [[156, 128, 88], [190, 160, 108], [128, 108, 80], [206, 176, 120]] });
  } else {
    drawMineCart(ctx, -46, 13, e >= 4 ? 0.96 : 0.88, {
      body: e <= 1 ? WALLS.timber.mid : e <= 3 ? [128, 108, 96] : WALLS.iron.mid,
      ore: e <= 1 ? [160, 132, 92] : e === 2 ? [188, 130, 86] : e === 3 ? [164, 132, 104] : [150, 146, 148],
      nugget: e === 2 ? C.gold : e === 3 ? C.ironLight : e === 5 ? C.goldLight : null,
      wheel: e >= 4 ? WALLS.iron.dark : [72, 68, 68],
      wheelHi: e >= 4 ? C.ironLight : [174, 168, 158],
    });
  }
  if (e === 0) {
    // Pickaxe leaning on the rock.
    line(ctx, 50, 6, 64, -32, WALLS.timber.dark, 3.8, 0.95);
    line(ctx, 49, -32, 78, -38, [162, 168, 176], 4.0, 0.95);
    line(ctx, 51, -34, 76, -39.4, [236, 242, 244], 1.2, 0.75);
  }
  // Era 2+: small winch/headframe on top.
  if (e >= 2 && e <= 3) {
    // Timber headframe A-frame over adit with pulley.
    const fx = 20;
    const fy = -58 - (e === 3 ? 10 : 0);
    line(ctx, fx - 26, ey - 2, fx, fy, beamCol.dark, 5.0, 0.96);
    line(ctx, fx + 28, ey - 2, fx + 2, fy, beamCol.dark, 5.0, 0.96);
    line(ctx, fx - 25, ey - 2, fx + 1, fy, beamCol.lit, 1.2, 0.6);
    line(ctx, fx - 14, ey - 28, fx + 14, fy + 22, beamCol.dark, 3.4, 0.9);
    line(ctx, fx + 20, ey - 26, fx - 2, fy + 18, beamCol.dark, 3.4, 0.9);
    line(ctx, fx - 2, fy + 3, fx + 26, fy - 2, beamCol.dark, 4.4, 0.95);
    line(ctx, fx - 2, fy + 1.8, fx + 26, fy - 3.2, beamCol.lit, 1.2, 0.55);
    drawWheel(ctx, fx + 20, fy + 3, e === 3 ? 7.2 : 5.6, { rim: WALLS.timber.dark, rimHi: WALLS.timber.hi, spokes: 6 });
    line(ctx, fx + 20, fy + 8, fx + 13, ey - 4, C.rope, 1.7, 0.9);
  } else if (e === 4) {
    // Stone & timber headframe with winding wheel and slate roof shed.
    const fx = 16;
    const fy = -98;
    line(ctx, fx - 30, 4, fx, fy, beamCol.dark, 6.0, 0.96);
    line(ctx, fx + 34, 2, fx + 4, fy, beamCol.dark, 6.0, 0.96);
    line(ctx, fx - 29, 4, fx + 1, fy, beamCol.lit, 1.4, 0.6);
    line(ctx, fx + 33, 2, fx + 5, fy, beamCol.lit, 1.4, 0.6);
    line(ctx, fx - 14, -44, fx + 16, -72, beamCol.dark, 3.6, 0.92);
    line(ctx, fx + 18, -44, fx - 12, -72, beamCol.dark, 3.6, 0.92);
    line(ctx, fx - 4, fy - 1, fx + 30, fy - 6, beamCol.dark, 5.0, 0.95);
    line(ctx, fx - 4, fy - 2.4, fx + 30, fy - 7.4, beamCol.lit, 1.3, 0.6);
    drawWheel(ctx, fx + 24, fy, 10, { rim: WALLS.timber.dark, rimHi: WALLS.timber.hi, spokes: 8 });
    line(ctx, fx + 24, fy + 10, fx - 8, ey - 8, C.rope, 1.8, 0.9);
    // Small slate-roof winder house beside headframe.
    const sh = drawBuildingShell(ctx, {
      cx: -46, baseY: 6, w: 46, h: 34, d: 28, mat: 'stone', pal: wallPalette('stoneWarm', f),
      gable: true, roofH: 22, ov: 5, roofPal, material: 'slate', seed: prof.seed + 21,
    });
    drawWindow(ctx, -50, sh.g.yB - 16, 10, 12, { style: 'arch', frame: WALLS.stone.dark });
    drawDoor(ctx, -38, sh.g.yB, 11, 19, { style: 'wood', wood: WALLS.timber.dark, woodHi: WALLS.timber.lit, frame: WALLS.darkTimber.dark });
  } else if (e === 5) {
    // Iron headframe + brick engine house with tall chimney + big winding wheel.
    const fx = 8;
    const fy = -116;
    const ic = WALLS.iron;
    // Lattice legs.
    for (const s of [-1, 1]) {
      line(ctx, fx + s * 30, 4, fx + s * 7, fy, ic.dark, 5.4, 0.96);
      line(ctx, fx + s * 28.4, 4, fx + s * 5.6, fy, ic.hi, 1.3, 0.55);
    }
    for (let k = 0; k < 4; k += 1) {
      const y0 = -20 - k * 22;
      const y1 = y0 - 22;
      const w0 = 26 - k * 4.6;
      const w1 = 26 - (k + 1) * 4.6;
      line(ctx, fx - w0, y0, fx + w0, y0, ic.mid, 3.0, 0.92);
      line(ctx, fx - w0, y0, fx + w1, y1, ic.mid, 2.4, 0.85);
      line(ctx, fx + w0, y0, fx - w1, y1, ic.mid, 2.4, 0.85);
    }
    line(ctx, fx - 8, fy + 2, fx + 34, fy - 4, ic.dark, 5.4, 0.96);
    line(ctx, fx - 8, fy + 0.6, fx + 34, fy - 5.4, C.ironLight, 1.4, 0.65);
    drawWheel(ctx, fx + 22, fy + 4, 15, { rim: ic.dark, rimHi: ic.hi, spokes: 8, phase: 0.2 });
    line(ctx, fx + 22, fy + 19, fx - 16, ey - 8, C.rope, 1.9, 0.9);
    // Engine house (brick) at back-left.
    const eh = drawBuildingShell(ctx, {
      cx: -48, baseY: 6, w: 48, h: 40, d: 30, mat: 'brick', pal: wallPalette('brickDark', f), plinth: 7, plinthMat: 'stone', plinthPal: WALLS.stoneCool,
      gable: true, roofH: 20, ov: 5, roofPal, material: 'metal', seed: prof.seed + 31,
      gableFeature: (c, tri) => drawWindow(c, tri[2][0], tri[2][1] + 21, 11, 10, { style: 'industrial', cool: true, frame: WALLS.iron.dark }),
    });
    drawWindow(ctx, -56, eh.g.yB - 20, 11, 13, { style: 'industrial', cool: true, frame: WALLS.iron.dark });
    drawWindow(ctx, -38, eh.g.yB - 20, 11, 13, { style: 'industrial', cool: true, frame: WALLS.iron.dark });
    drawChimney(ctx, -62, eh.g.yT - 68, eh.g.yT - 6, 12, 'brick', WALLS.brickDark, { extraCap: true });
  }
  // Ore heap / rubble at right.
  if (e >= 2) {
    drawRock(ctx, 58, 14, 28, 18, rockPal, prof.seed + 9);
  }
}

// ---------------------------------------------------------------------------
// Storage
// ---------------------------------------------------------------------------

function drawStorage(ctx, prof) {
  const e = prof.era;
  const f = prof.finish;
  const roofPal = roofPalette(prof.roofMaterial, e, f, prof.seed);
  const cfg = [
    { w: 84, h: 50, d: 42, roofH: 38, mat: 'planks', pal: WALLS.timber, plinth: 10, gable: false },
    { w: 88, h: 54, d: 44, roofH: 38, mat: 'planks', pal: WALLS.timber, plinth: 10, gable: true },
    { w: 92, h: 58, d: 46, roofH: 38, mat: 'plaster', pal: WALLS.plasterWarm, plinth: 9, gable: false },
    { w: 96, h: 64, d: 48, roofH: 40, mat: 'plasterWarm', pal: WALLS.plasterWarm, plinth: 26, gable: true },
    { w: 100, h: 68, d: 50, roofH: 42, mat: 'stone', pal: WALLS.stoneWarm, plinth: 9, gable: false },
    { w: 104, h: 70, d: 50, roofH: 38, mat: 'brick', pal: WALLS.brick, plinth: 12, gable: true },
  ][e];
  const mat = e === 5 && f === 2 ? 'stone' : cfg.mat;
  const pal = mat === 'stone' ? wallPalette('stone', f) : mat === 'plaster' || mat === 'plasterWarm' ? wallPalette(mat, f) : cfg.pal;
  const matKey = mat === 'plaster' ? 'plaster' : mat === 'plasterWarm' ? 'plaster' : mat;
  // Ground deck / steps for era 0.
  if (e === 0) {
    fillPoly(ctx, [[-56, 5], [46, 1], [66, -14], [-36, -10]], [150, 112, 72]);
    line(ctx, -56, 5, 46, 1, [222, 178, 116], 2.0, 0.8);
    for (let k = 0; k < 4; k += 1) line(ctx, -46 + k * 8, -12, -31 + k * 8, 4, [90, 64, 46], 4.0, 0.9);
  }
  let shell;
  if (cfg.gable) {
    shell = drawBuildingShell(ctx, {
      cx: -6, baseY: 0, w: cfg.w, h: cfg.h, d: cfg.d, mat: matKey, pal, plinth: cfg.plinth, plinthPal: WALLS.stone,
      timber: e === 3 ? { posts: [0, 0.5, 1], beams: [0, 0.5, 1], braces: true, upper: true } : null,
      gable: true, roofH: cfg.roofH, ov: 8, roofPal, material: prof.roofMaterial, seed: prof.seed,
      gableTimber: e <= 3,
      gableFeature: e >= 4 ? (c, tri) => drawWindow(c, tri[2][0], tri[2][1] + 22, 13, 15, { style: e === 5 ? 'industrial' : 'round', cool: e === 5, frame: mat === 'brick' ? WALLS.stone.dark : WALLS.stone.dark }) : null,
    });
  } else {
    shell = drawBuildingShell(ctx, {
      cx: -6, baseY: 0, w: cfg.w, h: cfg.h, d: cfg.d, mat: matKey, pal, plinth: cfg.plinth, plinthPal: WALLS.stone,
      timber: e === 2 ? { posts: [0, 0.36, 0.7, 1], beams: [0, 0.5, 1], braces: true } : null,
      extraWall: e === 3 ? (c, gg) => {
        drawTimberBeams(c, { ...gg, yB: gg.yB - 25 }, { posts: [0, 0.34, 0.68, 1], beams: [0, 0.5, 1], braces: true });
      } : null,
      gable: false, roofH: cfg.roofH, ov: 8, roofPal, material: prof.roofMaterial, seed: prof.seed, ridgeFrac: 0.46,
    });
  }
  const g = shell.g;
  // Loading loft door (era 2+) / vent.
  if (e === 0) {
    // Raised deck opening + ladder.
    drawOpening(ctx, -8, -10, 30, 26, { fill: [48, 36, 30], frame: WALLS.darkTimber.dark });
    line(ctx, 28, 2, 38, -44, WALLS.timber.mid, 3.0, 0.95);
    line(ctx, 34, 3, 44, -42, WALLS.timber.mid, 3.0, 0.95);
    for (let k = 0; k < 5; k += 1) line(ctx, 29.5 + k * 1.4, -6 - k * 7.5, 35.5 + k * 1.4, -5 - k * 7.5, WALLS.timber.hi, 2.0, 0.9);
  } else if (e <= 2) {
    drawOpening(ctx, -6, 1, 30, e === 0 ? 28 : 30, { fill: [46, 34, 30], frame: WALLS.darkTimber.dark, inner: (c, x, y, w, h) => {
      for (let k = 0; k < 4; k += 1) line(c, x - w / 2 + 4 + k * 7, y, x - w / 2 + 4 + k * 7, y - h, WALLS.darkTimber.dark, 1.4, 0.45);
    } });
    // Loft hoist beam over the door.
    line(ctx, -16, g.yT + 8, 20, g.yT + 4, WALLS.darkTimber.dark, 4.0, 0.95);
    line(ctx, -16, g.yT + 6.6, 20, g.yT + 2.6, WALLS.timber.hi, 1.1, 0.55);
    line(ctx, 12, g.yT + 5, 12, g.yT + 22, C.rope, 1.4, 0.9);
    fillPoly(ctx, [[-2, g.yT + 22], [12, g.yT + 24], [6, g.yT + 34]], C.rope, 0.8);
  } else {
    // Wide barn / loading door with iron bands.
    drawDoor(ctx, -8, 1, e === 5 ? 34 : 30, e === 5 ? 38 : 34, {
      style: e === 5 ? 'iron' : 'wood', double: true, steps: e >= 4 ? 1 : 0,
      wood: e >= 4 ? [108, 74, 56] : [128, 86, 56], woodHi: [186, 136, 90], frame: WALLS.darkTimber.dark,
    });
    // Loft gable/loading opening and hoist beam.
    drawOpening(ctx, -6, g.yT + 24, 18, 15, { fill: [46, 36, 32], frame: WALLS.darkTimber.dark });
    line(ctx, -20, g.yT - 4, 20, g.yT - 9, WALLS.darkTimber.dark, 4.4, 0.95);
    line(ctx, -20, g.yT - 5.4, 20, g.yT - 10.4, WALLS.timber.hi, 1.2, 0.55);
    line(ctx, 12, g.yT - 8, 12, g.yT + 14, C.rope, 1.5, 0.9);
    fillPoly(ctx, [[0, g.yT + 14], [13, g.yT + 15], [7, g.yT + 25]], C.rope, 0.85);
  }
  // Roof vents / chimneys for late eras.
  if (e === 3) drawChimney(ctx, 26, g.yT - 44, g.yT - 10, 10, 'plaster', WALLS.plasterWarm);
  if (e === 4) {
    // Roof dormer / loading gable.
    const dx = 16;
    const dy = g.yT - 15;
    fillPoly(ctx, [[dx - 13, dy + 8], [dx + 13, dy + 8], [dx + 7, dy - 10], [dx - 7, dy - 10]], pal.lit);
    fillPoly(ctx, [[dx - 16, dy + 8], [dx, dy - 16], [dx + 16, dy + 8]], roofPal.shade);
    fillPoly(ctx, [[dx - 13, dy + 8], [dx, dy - 13], [dx + 2, dy - 13], [dx - 9, dy + 8]], roofPal.hi, 0.5);
    drawWindow(ctx, dx, dy + 2, 10, 12, { style: 'arch', frame: WALLS.darkTimber.dark });
    line(ctx, dx - 17, dy + 9, dx + 17, dy + 9, roofPal.deep, 2.6, 0.9);
  }
  if (e === 5) {
    // Clerestory monitor roof + brick ventilation stack.
    const mx = 2;
    const my = g.yT - 33;
    fillPoly(ctx, [[mx - 26, my + 10], [mx - 20, my - 9], [mx + 12, my - 13], [mx + 14, my + 8]], [128, 166, 172], 0.85);
    strokePoly(ctx, [[mx - 26, my + 10], [mx - 20, my - 9], [mx + 12, my - 13], [mx + 14, my + 8]], WALLS.iron.dark, 2.2, true, 0.85);
    for (let k = 1; k < 5; k += 1) line(ctx, mx - 22 + k * 8, my - 5, mx - 23 + k * 8, my + 8, WALLS.iron.dark, 1.2, 0.65);
    fillPoly(ctx, [[mx - 26, my + 10], [mx + 14, my + 8], [mx + 20, my + 12], [mx - 30, my + 14]], roofPal.hi, 0.75);
    drawChimney(ctx, g.xL + 20, g.yT - 56, g.yT - 10, 12, 'brick', WALLS.brickDark, { extraCap: true });
  }
  // Cargo props in front: sacks, crates, barrels.
  if (e === 0) {
    drawSack(ctx, -48, 5, 16, 17);
    drawSack(ctx, -36, 5, 14, 14, [208, 178, 128]);
    drawCrate(ctx, 44, 5, 17, { pal: WALLS.timber });
    drawBarrel(ctx, 60, 7, 14, 19, { pal: WALLS.darkTimber });
  } else if (e <= 2) {
    drawCrate(ctx, 44, 5, 18, { pal: e === 2 ? WALLS.plasterWarm : WALLS.timber });
    drawCrate(ctx, 56, -7, 12, { pal: WALLS.timber });
    drawBarrel(ctx, 62, 7, 14, 19, { pal: WALLS.darkTimber });
    drawSack(ctx, -46, 5, 16, 17);
    drawSack(ctx, -33, 5, 13, 14, [208, 180, 130]);
    if (e === 2) {
      for (const [ax, ay] of [[-60, 4], [-70, 5]]) {
        ellipse(ctx, ax, ay, 6.5, 10, [186, 104, 74], { stroke: [110, 60, 48], sw: 1.1 });
        ellipse(ctx, ax - 2, ay - 3, 2.8, 4.4, [230, 154, 112], { alpha: 0.6 });
        ellipse(ctx, ax, ay - 11, 3.2, 2, [152, 84, 62]);
      }
    }
  } else if (e <= 4) {
    drawCrate(ctx, 48, 6, 20, { pal: WALLS.timber });
    drawCrate(ctx, 62, -6, 13, { pal: WALLS.plasterWarm });
    drawCrate(ctx, 34, 5, 12, { pal: WALLS.plasterWarm });
    drawBarrel(ctx, 68, 8, 15, 21, { pal: WALLS.darkTimber });
    drawBarrel(ctx, -50, 6, 14, 19, { pal: WALLS.timber });
    drawSack(ctx, -36, 6, 16, 17);
    drawSack(ctx, -23, 6, 13, 14, [208, 180, 130]);
  } else {
    drawCrate(ctx, 46, 6, 21, { pal: WALLS.timber });
    drawCrate(ctx, 62, 6, 16, { pal: WALLS.plasterWarm });
    drawCrate(ctx, 54, -9, 13, { pal: WALLS.darkTimber });
    drawBarrel(ctx, 74, 9, 15, 21, { pal: WALLS.darkTimber, hoop: C.iron });
    drawBarrel(ctx, -52, 6, 15, 20, { pal: WALLS.timber, hoop: C.iron });
    drawSack(ctx, -38, 6, 17, 18);
    drawSack(ctx, -24, 6, 14, 15, [212, 184, 136]);
    drawSack(ctx, -56, -8, 13, 13, [204, 176, 130]);
  }
}

// ---------------------------------------------------------------------------
// Market
// ---------------------------------------------------------------------------

function drawMarketStall(ctx, cx, baseY, w, topY, c1, c2, opt = {}) {
  const seed = opt.seed || 1;
  const postCol = opt.postCol || WALLS.darkTimber;
  // Posts.
  drawPost(ctx, cx - w / 2 + 4, baseY, topY + 4, 3.6, postCol);
  drawPost(ctx, cx + w / 2 - 4, baseY, topY + 4, 3.6, postCol);
  // Counter table.
  fillPoly(ctx, [[cx - w / 2 + 2, baseY - 6], [cx + w / 2 - 2, baseY - 8], [cx + w / 2 - 2, baseY - 22], [cx - w / 2 + 2, baseY - 20]], WALLS.timber.mid);
  fillPoly(ctx, [[cx - w / 2 + 2, baseY - 20], [cx + w / 2 - 2, baseY - 22], [cx + w / 2 + 6, baseY - 26], [cx - w / 2 + 10, baseY - 24]], WALLS.timber.lit);
  for (let k = 1; k < 5; k += 1) {
    const x = cx - w / 2 + 2 + ((w - 4) * k) / 5;
    line(ctx, x, baseY - 7, x, baseY - 21, WALLS.darkTimber.dark, 1.3, 0.55);
  }
  line(ctx, cx - w / 2 + 1, baseY - 5.6, cx + w / 2 - 1, baseY - 7.6, WALLS.darkTimber.dark, 2.4, 0.8);
  line(ctx, cx - w / 2 + 3, baseY - 20.6, cx + w / 2 - 4, baseY - 22.6, WALLS.timber.hi, 1.4, 0.7);
  // Goods on the counter.
  const goods = opt.goods || 'mixed';
  if (goods === 'mixed') {
    drawBasket(ctx, cx - w * 0.28, baseY - 22, 18, 10, { produce: [[214, 74, 60], [240, 190, 92], [130, 172, 88], [228, 136, 74]] });
    drawBasket(ctx, cx + w * 0.26, baseY - 23, 17, 10, { produce: [[240, 198, 96], [226, 118, 72], [148, 178, 96], [210, 84, 70]] });
    if (opt.jars) {
      ellipse(ctx, cx, baseY - 22, 6.5, 9, [184, 106, 76], { stroke: [108, 62, 48], sw: 1.1 });
      ellipse(ctx, cx - 2, baseY - 25, 2.8, 4, [232, 156, 112], { alpha: 0.6 });
    } else {
      drawCrate(ctx, cx, baseY - 22, 13, { pal: WALLS.timber });
    }
  } else if (goods === 'primitive') {
    drawBasket(ctx, cx - w * 0.28, baseY - 20, 17, 10, { produce: [[206, 86, 64], [230, 184, 90], [126, 164, 86], [222, 130, 72]] });
    ellipse(ctx, cx, baseY - 20, 8, 6, [158, 126, 92], { alpha: 0.9 });
    ellipse(ctx, cx - 2, baseY - 22, 5, 3, [206, 172, 124], { alpha: 0.8 });
    drawBasket(ctx, cx + w * 0.26, baseY - 21, 16, 10, { produce: [[188, 148, 90], [214, 170, 104], [144, 118, 82], [230, 196, 124]] });
  }
  if (seed && opt.hanging) {
    // Hanging cured goods / lantern under the awning.
    const hx = cx + (opt.hanging === 'left' ? -w * 0.3 : w * 0.28);
    line(ctx, hx, topY + 2, hx, topY + 14, C.rope, 1.3, 0.9);
    ellipse(ctx, hx, topY + 17, 4.2, 5.2, [250, 198, 94], { stroke: [92, 66, 42], sw: 1.2 });
    ellipse(ctx, hx - 1, topY + 16, 2.2, 2.8, [255, 236, 168], { alpha: 0.85 });
  }
  // Striped awning.
  const topA = [cx - w / 2 + 1, topY - 12];
  const topB = [cx + w / 2 - 1, topY - 14];
  const botA = [cx - w / 2 - 9, topY + 7];
  const botB = [cx + w / 2 + 9, topY + 5];
  drawAwning(ctx, topA, topB, botA, botB, c1, c2, { stripes: opt.stripes || 6 });
  // Counter front cloth skirt for later eras.
  if (opt.skirt) {
    fillPoly(ctx, [[cx - w / 2 + 3, baseY - 7], [cx + w / 2 - 3, baseY - 9], [cx + w / 2 - 3, baseY - 1], [cx - w / 2 + 3, baseY + 1]], opt.skirt, 0.88);
    line(ctx, cx - w / 2 + 3, baseY - 6.4, cx + w / 2 - 3, baseY - 8.4, shade(opt.skirt, 46), 1.2, 0.6);
  }
}

function drawMarket(ctx, prof) {
  const e = prof.era;
  const f = prof.finish;
  const roofPal = roofPalette(prof.roofMaterial, e, f, prof.seed);
  // Market ground cloth / plaza strip.
  if (e === 0) {
    // Barter mats and primitive stalls.
    fillPoly(ctx, [[-78, 4], [78, 0], [92, -16], [-64, -12]], [172, 148, 112], 0.85);
    line(ctx, -78, 4, 78, 0, [222, 200, 162], 1.6, 0.7);
    // Hide lean-to left.
    drawPost(ctx, -66, 2, -56, 3.8);
    drawPost(ctx, -30, 0, -58, 3.8);
    roofSurface(ctx, [[-72, -60], [-24, -62], [-18, -46], [-64, -42]], roofPal, 'thatch', { cols: 7, rows: 3, seed: prof.seed + 2, fringe: true });
    strokePoly(ctx, [[-64, -42], [-18, -46]], roofPal.deep, 3.4, false, 0.9);
    // Goods on hide mat.
    drawBasket(ctx, -48, 2, 17, 11, { produce: [[206, 86, 64], [230, 184, 90], [126, 164, 86], [222, 130, 72]] });
    drawBasket(ctx, -30, 4, 16, 10, { produce: [[188, 148, 90], [214, 170, 104], [144, 118, 82], [230, 196, 124]] });
    drawSack(ctx, -64, 4, 13, 14, [220, 192, 144]);
    // Right stall with thatched awning.
    drawMarketStall(ctx, 36, 2, 62, -58, [186, 144, 90], [226, 204, 162], { goods: 'primitive', seed: 4 });
    // Hanging dried bundles.
    line(ctx, 8, -58, 8, -40, C.rope, 1.4, 0.9);
    ellipse(ctx, 8, -36, 3.4, 5.5, [188, 130, 78], { alpha: 0.9 });
    return;
  }
  // Shared covered market hall at the back (era 1 = small thatched hall, later larger).
  const hallW = e === 1 ? 104 : e === 2 ? 124 : e === 3 ? 134 : e === 4 ? 140 : 144;
  const hallH = e === 1 ? 42 : e === 2 ? 46 : e === 3 ? 54 : e === 4 ? 62 : 64;
  const hallD = 42 + (e >= 4 ? 4 : 0);
  const hallCx = -2;
  const cfg = {
    1: { mat: 'planks', pal: WALLS.timber, plinth: 8, gable: false, roofH: 34, timber: null },
    2: { mat: 'plaster', pal: wallPalette('plaster', f), plinth: 8, gable: false, roofH: 36, timber: { posts: [0, 0.25, 0.5, 0.75, 1], beams: [0, 0.5, 1], braces: false } },
    3: { mat: 'plasterWarm', pal: wallPalette('plasterWarm', f), plinth: 24, gable: false, roofH: 38, timber: null },
    4: { mat: 'stone', pal: wallPalette('stoneWarm', f), plinth: 9, gable: false, roofH: 40, timber: null },
    5: { mat: 'brick', pal: wallPalette('brick', f), plinth: 11, gable: false, roofH: 38, timber: null },
  }[e];
  const mat = e === 5 && f === 2 ? 'stone' : cfg.mat;
  const pal = mat === 'stone' ? wallPalette('stone', f) : mat === 'plaster' || mat === 'plasterWarm' ? wallPalette(mat, f) : cfg.pal;
  const matKey = mat === 'plaster' ? 'plaster' : mat === 'plasterWarm' ? 'plaster' : mat;
  const shell = drawBuildingShell(ctx, {
    cx: hallCx, baseY: -8, w: hallW, h: hallH, d: hallD, mat: matKey, pal, plinth: cfg.plinth, plinthPal: WALLS.stone,
    timber: cfg.timber,
    extraWall: e === 3 ? (c, gg) => drawTimberBeams(c, { ...gg, yB: gg.yB - 23 }, { posts: [0, 0.22, 0.5, 0.78, 1], beams: [0, 0.55, 1], braces: false, width: 4.0 }) : null,
    gable: false, roofH: cfg.roofH, ov: 9, roofPal, material: prof.roofMaterial, seed: prof.seed + 7, ridgeFrac: e === 1 ? 0.4 : 0.5,
  });
  const g = shell.g;
  // Hall front features: colonnade / arcade.
  if (e === 1) {
    // Open timber front with posts.
    for (const x of [g.xL + 14, g.xL + 44, g.xR - 16]) drawPost(ctx, x, g.yB, g.yT, 4.0);
    drawOpening(ctx, hallCx, g.yB, 70, 27, { fill: [48, 38, 32], frame: WALLS.darkTimber.dark });
    line(ctx, g.xL, g.yT, g.xR, g.yT, WALLS.darkTimber.dark, 4.4, 0.95);
  } else {
    const bays = e === 2 ? 3 : 4;
    const margin = 12;
    const step = (g.w - margin * 2) / bays;
    if (e >= 4) {
      // Stone arcade openings.
      for (let k = 0; k < bays; k += 1) {
        const ax = g.xL + margin + step * (k + 0.5);
        const aw = Math.min(22, step * 0.66);
        fillPoly(ctx, [[ax - aw / 2, g.yB - 3], [ax - aw / 2, g.yB - 24], [ax, g.yB - 31], [ax + aw / 2, g.yB - 24], [ax + aw / 2, g.yB - 3]], [48, 40, 40]);
        fillPoly(ctx, [[ax - aw / 2 + 2.2, g.yB - 5], [ax - aw / 2 + 2.2, g.yB - 23], [ax, g.yB - 28.6], [ax, g.yB - 5]], [72, 60, 56], 0.72);
        if (k === Math.floor(bays / 2)) {
          const gr = ctx.createRadialGradient(ax, g.yB - 14, 1, ax, g.yB - 14, aw);
          gr.addColorStop(0, 'rgba(250,186,92,0.42)');
          gr.addColorStop(1, 'rgba(250,186,92,0)');
          ctx.fillStyle = gr;
          ctx.fillRect(ax - aw / 2, g.yB - 31, aw, 28);
        }
        // Arch stone outline.
        strokePoly(ctx, [[ax - aw / 2 - 1.5, g.yB - 3], [ax - aw / 2 - 1.5, g.yB - 24], [ax, g.yB - 32], [ax + aw / 2 + 1.5, g.yB - 24], [ax + aw / 2 + 1.5, g.yB - 3]], pal.hi, 1.8, false, 0.6);
      }
    } else {
      // Columns + openings for classical market hall.
      for (let k = 0; k <= bays; k += 1) {
        const x = g.xL + margin + step * k;
        if (k > 0 && k < bays) {
          roundRect(ctx, x - 2.8, g.yT + 10, 5.6, g.h - 20, 1, e === 5 ? WALLS.iron.mid : WALLS.stone.lit, { stroke: pal.dark, sw: 1 });
          if (e === 5) line(ctx, x - 1, g.yT + 10, x - 1, g.yB - 9, C.ironLight, 1.0, 0.6);
        }
      }
      for (let k = 0; k < bays; k += 1) {
        const ax = g.xL + margin + step * (k + 0.5);
        drawWindow(ctx, ax, g.yT + 22, 12, 16, { style: 'arch', cool: e === 5, frame: WALLS.darkTimber.dark });
      }
      // Wide hall door in center bay.
      drawOpening(ctx, hallCx, g.yB, 26, 32, { fill: [48, 36, 32], glow: [246, 176, 86], frame: WALLS.darkTimber.dark });
    }
    if (e === 5) {
      // Glass-roof skylight + iron ridge cresting.
      const my = g.yT - cfg.roofH + 18;
      fillPoly(ctx, [[-28, my + 10], [-22, my], [16, my - 3], [18, my + 8]], [130, 170, 178], 0.8);
      strokePoly(ctx, [[-28, my + 10], [-22, my], [16, my - 3], [18, my + 8]], WALLS.iron.dark, 1.9, true, 0.85);
      for (let k = 1; k < 4; k += 1) line(ctx, -24 + k * 10, my, -25 + k * 10, my + 9, WALLS.iron.dark, 1.1, 0.65);
    }
  }
  // Central civic gable / clock for late eras.
  if (e >= 4) {
    const gy = g.yT - cfg.roofH * 0.46;
    fillPoly(ctx, [[-16, gy + 12], [16, gy + 12], [10, gy - 12], [-10, gy - 12]], pal.lit, 1);
    fillPoly(ctx, [[-19, gy + 12], [0, gy - 18], [19, gy + 12]], roofPal.shade);
    fillPoly(ctx, [[-15, gy + 12], [0, gy - 15], [2, gy - 15], [-10, gy + 12]], roofPal.hi, 0.55);
    strokePoly(ctx, [[-19, gy + 12], [0, gy - 18], [19, gy + 12]], roofPal.deep, 2.4, false, 0.9);
    // Clock or round window.
    ellipse(ctx, 0, gy + 1, 5.6, 5.6, [242, 228, 194], { stroke: [88, 68, 50], sw: 1.6 });
    line(ctx, 0, gy + 1, 0, gy - 3, [70, 52, 42], 1.2, 0.9);
    line(ctx, 0, gy + 1, 3.2, gy + 2.4, [70, 52, 42], 1.2, 0.9);
    line(ctx, -20, gy + 13, 20, gy + 13, roofPal.deep, 2.6, 0.85);
  }
  // Front awnings & stalls (two or three), progressively richer.
  const awSet = [
    null,
    [[180, 140, 86], [226, 202, 160]],
    [C.redCloth, C.creamCloth],
    [[164, 72, 62], C.creamCloth],
    [C.redCloth, C.creamCloth],
    [C.tealCloth, C.creamCloth],
  ][e];
  const awSet2 = e === 2 ? null : e === 3 ? [C.blueCloth, C.creamCloth] : e === 4 ? [C.blueCloth, C.creamCloth] : e === 5 ? [[176, 80, 66], C.creamCloth] : null;
  const postCol = e === 5 ? WALLS.iron : WALLS.darkTimber;
  if (e === 1) {
    drawMarketStall(ctx, -32, 10, 66, -48, awSet[0], awSet[1], { goods: 'mixed', seed: 11, hanging: 'left' });
    drawMarketStall(ctx, 40, 12, 60, -44, [172, 92, 76], [232, 210, 174], { goods: 'primitive', seed: 12 });
  } else if (e === 2) {
    drawMarketStall(ctx, -36, 12, 70, -44, awSet[0], awSet[1], { goods: 'mixed', seed: 21, jars: true, hanging: 'left', skirt: [196, 88, 72] });
    drawMarketStall(ctx, 44, 12, 60, -40, [84, 118, 162], [236, 220, 186], { goods: 'mixed', seed: 22, skirt: [84, 118, 162] });
  } else if (e === 3) {
    drawMarketStall(ctx, -46, 14, 68, -46, awSet[0], awSet[1], { goods: 'mixed', seed: 31, jars: true, hanging: 'left', skirt: [172, 76, 64] });
    drawMarketStall(ctx, 28, 14, 66, -44, awSet2[0], awSet2[1], { goods: 'mixed', seed: 32, jars: true, hanging: 'right', skirt: [84, 118, 162] });
  } else if (e === 4) {
    drawMarketStall(ctx, -50, 14, 68, -44, awSet[0], awSet[1], { goods: 'mixed', seed: 41, jars: true, hanging: 'left', skirt: [176, 76, 64], postCol });
    drawMarketStall(ctx, 32, 14, 68, -42, awSet2[0], awSet2[1], { goods: 'mixed', seed: 42, jars: true, hanging: 'right', skirt: [84, 118, 162], postCol });
    drawMarketStall(ctx, 82, 12, 44, -38, [206, 164, 92], C.creamCloth, { goods: 'mixed', seed: 43 });
  } else {
    drawMarketStall(ctx, -52, 14, 66, -42, awSet[0], awSet[1], { goods: 'mixed', seed: 51, jars: true, hanging: 'left', skirt: [172, 78, 66], postCol });
    drawMarketStall(ctx, 26, 14, 66, -40, awSet2[0], awSet2[1], { goods: 'mixed', seed: 52, jars: true, hanging: 'right', skirt: [176, 78, 66], postCol });
    drawMarketStall(ctx, 78, 12, 46, -38, [90, 134, 132], C.creamCloth, { goods: 'mixed', seed: 53, postCol });
    // Hanging iron sign bracket.
    line(ctx, -66, -78, -42, -82, WALLS.iron.dark, 2.6, 0.9);
    line(ctx, -66, -78, -66, -66, WALLS.iron.dark, 2.0, 0.9);
    roundRect(ctx, -72, -66, 14, 10, 1.5, [206, 170, 100], { stroke: WALLS.iron.dark, sw: 1.4 });
    line(ctx, -67, -62, -63, -62, WALLS.darkTimber.dark, 1.6, 0.8);
    line(ctx, -65, -65, -65, -59, WALLS.darkTimber.dark, 1.6, 0.8);
  }
  // Foreground produce clutter (non-uniform per finish).
  drawBasket(ctx, -84 + (f % 2) * 4, 10, 15, 10, { produce: [[214, 74, 60], [240, 198, 96], [128, 170, 92], [224, 132, 74]] });
  if (e >= 3) drawSack(ctx, 70, 12, 14, 14, [224, 196, 146]);
  if (e >= 4) drawBarrel(ctx, -2, 16, 13, 17, { pal: WALLS.darkTimber, hoop: C.iron });
}

// ---------------------------------------------------------------------------
// Workshop
// ---------------------------------------------------------------------------

function workshopModel(prof) {
  const e = prof.era;
  if (e === 0) return { chimneys: [] };
  if (e === 1) return { chimneys: [] };
  const w = [0, 0, 86, 92, 98, 102][e];
  const h = [0, 0, 52, 58, 64, 66][e];
  const roofH = [0, 0, 36, 40, 42, 36][e];
  const topY = -h - roofH - 28;
  if (e === 2) return { chimneys: [] };
  if (e === 3) return { chimneys: [{ x: -30, topY: -h - roofH + 12, baseY: -h - 8, w: 10 }] };
  if (e === 4) return { chimneys: [{ x: 28, topY: -h - roofH - 6, baseY: -h - 10, w: 11 }] };
  return { chimneys: [{ x: -34, topY: topY - 28, baseY: -h - 8, w: 13 }] };
}

function drawWorkshop(ctx, prof) {
  const e = prof.era;
  const f = prof.finish;
  const roofPal = roofPalette(prof.roofMaterial, e, f, prof.seed);
  if (e === 0) {
    // Primitive open lean-to with hand tools, wheel, planks.
    const cx = -10;
    ellipse(ctx, cx + 6, 4, 56, 10, [40, 36, 30], { alpha: 0.2 });
    fillPoly(ctx, [[cx - 34, -2], [cx + 34, -8], [cx + 30, -44], [cx - 32, -40]], [178, 148, 112]);
    for (let k = 0; k < 4; k += 1) {
      line(ctx, cx - 28 + k * 20, -5, cx - 29 + k * 20, -42, [116, 90, 66], 1.5, 0.5);
    }
    for (const [px, py, ph] of [[cx - 40, 2, 48], [cx + 36, -2, 52], [cx - 12, -4, 52], [cx + 54, -8, 54]]) drawPost(ctx, px, py, py - ph, 4.4);
    const rq = [[cx - 32, -56], [cx + 48, -64], [cx + 68, -48], [cx - 42, -40]];
    roofSurface(ctx, rq, roofPal, 'thatch', { cols: 11, rows: 4, seed: prof.seed + 2, fringe: true });
    strokePoly(ctx, [rq[3], rq[2]], roofPal.deep, 3.8, false, 0.9);
    strokePoly(ctx, [rq[0], rq[1]], roofPal.hi, 2.0, false, 0.6);
    // Workbench.
    fillPoly(ctx, [[cx - 34, -16], [cx + 6, -22], [cx + 14, -18], [cx - 26, -12]], [204, 158, 102]);
    line(ctx, cx - 30, -14, cx - 30, 2, WALLS.darkTimber.dark, 3.8);
    line(ctx, cx + 4, -20, cx + 4, -2, WALLS.darkTimber.dark, 3.8);
    // Hammer & chisel on bench.
    line(ctx, cx - 18, -22, cx - 4, -24, WALLS.timber.dark, 2.8, 0.95);
    fillPoly(ctx, [[cx - 22, -25], [cx - 13, -25], [cx - 13, -19], [cx - 22, -19]], [152, 158, 166]);
    line(ctx, cx + 2, -24, cx + 10, -30, [190, 196, 204], 2.0, 0.9);
    // Half-built wheel at right.
    drawWheel(ctx, 46, 2, 15, { spokes: 6, phase: 0.4 });
    // Plank pile.
    for (let row = 0; row < 3; row += 1) {
      fillPoly(ctx, [[-66, 8 - row * 4], [-34, 3 - row * 4], [-27, 6 - row * 4], [-58, 12 - row * 4]], row % 2 ? [212, 170, 112] : [192, 148, 96]);
    }
  } else if (e === 1) {
    const shell = drawBuildingShell(ctx, {
      cx: -10, baseY: 0, w: 84, h: 50, d: 42, mat: 'planks', pal: WALLS.timber, plinth: 8, plinthPal: WALLS.stone,
      gable: true, roofH: 34, ov: 8, roofPal, material: 'thatch', seed: prof.seed, gableTimber: true,
    });
    const g = shell.g;
    drawOpening(ctx, g.cx - 2, 1, 52, 32, { fill: [46, 36, 32], frame: WALLS.darkTimber.dark });
    drawPost(ctx, g.xL + 12, 1, g.yT, 4.0);
    drawPost(ctx, g.xR - 12, 1, g.yT, 4.0);
    // Bench, wheel, tools inside bay.
    fillPoly(ctx, [[g.cx - 32, 12], [g.cx + 14, 4], [g.cx + 22, 8], [g.cx - 24, 16]], [194, 148, 96]);
    line(ctx, g.cx - 28, 13, g.cx - 28, 0, WALLS.darkTimber.dark, 3.6);
    line(ctx, g.cx + 10, 6, g.cx + 10, -8, WALLS.darkTimber.dark, 3.6);
    drawWheel(ctx, 44, 6, 14, { spokes: 6, phase: 0.2 });
    // Tool rack on right wall.
    for (let k = 0; k < 3; k += 1) {
      const tx = g.xR - 26 + k * 9;
      line(ctx, tx, g.yT + 10, tx, g.yT + 28, WALLS.darkTimber.dark, 2.2, 0.9);
      if (k === 0) fillPoly(ctx, [[tx - 4, g.yT + 10], [tx + 4, g.yT + 10], [tx + 4, g.yT + 4], [tx - 4, g.yT + 4]], [160, 168, 176]);
      else if (k === 1) line(ctx, tx - 4, g.yT + 14, tx + 4, g.yT + 24, [190, 196, 204], 2.4, 0.9);
      else ellipse(ctx, tx, g.yT + 12, 4, 4, [188, 152, 96]);
    }
    drawLogPile(ctx, -56, 16, { len: 20, r: 4.4, rows: [[2, 0], [1, 1]], seed: prof.seed + 4 });
  } else if (e === 2) {
    const shell = drawBuildingShell(ctx, {
      cx: -10, baseY: 0, w: 86, h: 52, d: 44, mat: 'plaster', pal: wallPalette('plasterWarm', f), plinth: 9,
      timber: { posts: [0, 0.5, 1], beams: [0, 0.5, 1], braces: true, bottom: 9 },
      gable: false, roofH: 36, ov: 8, roofPal, material: 'tile', seed: prof.seed, ridgeFrac: 0.44,
    });
    const g = shell.g;
    drawOpening(ctx, g.cx - 4, 1, 54, 34, { fill: [46, 36, 32], frame: WALLS.darkTimber.dark });
    drawPost(ctx, g.xL + 15, 1, g.yT, 4.0);
    drawPost(ctx, g.xR - 15, 1, g.yT, 4.0);
    // Workbench + cart wheel + tool rack.
    fillPoly(ctx, [[g.cx - 34, 13], [g.cx + 10, 5], [g.cx + 18, 9], [g.cx - 26, 17]], [200, 154, 100]);
    line(ctx, g.cx - 30, 14, g.cx - 30, 0, WALLS.darkTimber.dark, 3.6);
    line(ctx, g.cx + 6, 7, g.cx + 6, -7, WALLS.darkTimber.dark, 3.6);
    line(ctx, g.cx - 20, 11, g.cx + 2, 7, [196, 202, 210], 2.4, 0.9);
    drawWheel(ctx, 48, 7, 16, { spokes: 8, phase: 0.15 });
    line(ctx, 24, 14, 24, -2, WALLS.darkTimber.dark, 3.4);
    line(ctx, 46, 12, 46, -4, WALLS.darkTimber.dark, 3.4);
    // Hoist beam + rope.
    line(ctx, g.xR - 22, g.yT - 8, g.xR + 18, g.yT - 12, WALLS.darkTimber.dark, 4.4, 0.95);
    line(ctx, g.xR - 22, g.yT - 9.4, g.xR + 18, g.yT - 13.4, WALLS.timber.hi, 1.2, 0.55);
    line(ctx, g.xR + 12, g.yT - 11, g.xR + 12, g.yT + 14, C.rope, 1.5, 0.9);
    drawCrate(ctx, g.xR + 4, g.yT + 22, 15, { pal: WALLS.timber });
  } else if (e === 3) {
    const shell = drawBuildingShell(ctx, {
      cx: -12, baseY: 0, w: 92, h: 58, d: 46, mat: 'plasterWarm', pal: wallPalette('plasterWarm', f), plinth: 25,
      plinthPal: WALLS.stoneWarm,
      extraWall: (c, gg) => drawTimberBeams(c, { ...gg, yB: gg.yB - 24 }, { posts: [0, 0.33, 0.66, 1], beams: [0, 0.5, 1], braces: true, width: 4.2 }),
      gable: true, roofH: 40, ov: 8, roofPal, material: 'tile', seed: prof.seed, gableTimber: true,
    });
    const g = shell.g;
    drawOpening(ctx, g.cx - 6, 1, 54, 38, { fill: [46, 36, 32], frame: WALLS.darkTimber.dark });
    drawPost(ctx, g.xL + 16, 1, g.yT, 4.2);
    drawPost(ctx, g.xR - 16, 1, g.yT, 4.2);
    // Big beam press / lathe frame + wheel.
    fillPoly(ctx, [[g.cx - 36, 15], [g.cx + 12, 7], [g.cx + 20, 11], [g.cx - 28, 19]], [196, 150, 98]);
    line(ctx, g.cx - 32, 16, g.cx - 32, 2, WALLS.darkTimber.dark, 4.0);
    line(ctx, g.cx + 8, 9, g.cx + 8, -5, WALLS.darkTimber.dark, 4.0);
    // Screw press arch.
    line(ctx, g.cx - 22, 12, g.cx - 22, -30, WALLS.darkTimber.dark, 4.2);
    line(ctx, g.cx + 10, 8, g.cx + 10, -34, WALLS.darkTimber.dark, 4.2);
    line(ctx, g.cx - 28, -30, g.cx + 16, -36, WALLS.darkTimber.dark, 5.0, 0.95);
    line(ctx, g.cx - 28, -31.4, g.cx + 16, -37.4, WALLS.timber.hi, 1.2, 0.6);
    line(ctx, g.cx - 6, -32, g.cx - 6, -12, C.rope, 2.0, 0.9);
    line(ctx, g.cx - 18, -13, g.cx + 8, -16, WALLS.darkTimber.dark, 3.0, 0.9);
    fillPoly(ctx, [[g.cx - 24, -13], [g.cx - 8, -15], [g.cx - 8, -4], [g.cx - 24, -2]], [170, 130, 86]);
    drawWheel(ctx, 50, 8, 16, { spokes: 8, phase: 0.2 });
    // Chimney.
    const cm = workshopModel(prof).chimneys[0];
    if (cm) drawChimney(ctx, cm.x, cm.topY, cm.baseY, cm.w, 'stone', WALLS.stoneCool);
  } else if (e === 4) {
    const shell = drawBuildingShell(ctx, {
      cx: -12, baseY: 0, w: 98, h: 64, d: 48, mat: 'stone', pal: wallPalette('stoneWarm', f), plinth: 10,
      gable: true, roofH: 42, ov: 8, roofPal, material: 'slate', seed: prof.seed,
      gableFeature: (c, tri) => drawWindow(c, tri[2][0], tri[2][1] + 24, 12, 14, { style: 'arch', frame: WALLS.stone.dark }),
    });
    const g = shell.g;
    // Big arched workshop door + windows.
    drawDoor(ctx, g.cx, 1, 30, 40, { style: 'arch', double: true, steps: 1, wood: [116, 80, 58], woodHi: [188, 140, 92], frame: WALLS.darkTimber.dark });
    drawWindow(ctx, g.xL + 16, g.yB - 28, 12, 15, { style: 'arch', frame: WALLS.stone.dark });
    drawWindow(ctx, g.xR - 14, g.yB - 28, 12, 15, { style: 'arch', frame: WALLS.stone.dark });
    // Giant gear + machine frame in front right.
    drawCog(ctx, 48, -6, 20, 10, [128, 108, 82], [196, 168, 118]);
    drawCog(ctx, 64, -22, 11, 8, [118, 100, 78], [182, 156, 112]);
    fillPoly(ctx, [[24, 12], [42, 6], [50, 9], [32, 15]], [196, 150, 98]);
    line(ctx, 26, 13, 26, 0, WALLS.darkTimber.dark, 3.4);
    line(ctx, 44, 7, 44, -7, WALLS.darkTimber.dark, 3.4);
    // Tool rack / workbench on left.
    fillPoly(ctx, [[-62, 10], [-32, 5], [-26, 8], [-56, 14]], [200, 154, 100]);
    line(ctx, -58, 11, -58, -2, WALLS.darkTimber.dark, 3.6);
    line(ctx, -34, 6, -34, -8, WALLS.darkTimber.dark, 3.6);
    for (let k = 0; k < 3; k += 1) {
      line(ctx, -56 + k * 9, 6, -54 + k * 9, -18, WALLS.darkTimber.dark, 2.0, 0.9);
      ellipse(ctx, -56 + k * 9, 6, 3.2, 3.2, k === 1 ? [164, 172, 180] : [186, 150, 98]);
    }
    // Chimney.
    const cm = workshopModel(prof).chimneys[0];
    if (cm) {
      drawChimney(ctx, cm.x, cm.topY, cm.baseY, cm.w, 'stone', WALLS.stoneCool);
      line(ctx, cm.x - 14, cm.baseY - 8, cm.x + 12, cm.baseY - 8, WALLS.stoneCool.dark, 2.4, 0.8);
    }
  } else {
    // Industrial workshop: brick factory with patina monitor roof, tall stack, big gears.
    const shell = drawBuildingShell(ctx, {
      cx: -14, baseY: 0, w: 102, h: 66, d: 48, mat: 'brick', pal: wallPalette('brick', f), plinth: 12, plinthMat: 'stone', plinthPal: WALLS.stoneCool,
      gable: true, roofH: 36, ov: 8, roofPal, material: 'metal', seed: prof.seed,
      gableFeature: (c, tri) => drawWindow(c, tri[2][0], tri[2][1] + 23, 22, 13, { style: 'industrial', cool: true, frame: WALLS.iron.dark }),
    });
    const g = shell.g;
    // Sawtooth roof monitor.
    const mx = g.cx + 14;
    const my = g.yT - 24;
    fillPoly(ctx, [[mx - 20, my + 10], [mx - 16, my - 8], [mx + 4, my - 12], [mx + 6, my + 7]], [122, 162, 170], 0.85);
    strokePoly(ctx, [[mx - 20, my + 10], [mx - 16, my - 8], [mx + 4, my - 12], [mx + 6, my + 7]], WALLS.iron.dark, 2.0, true, 0.85);
    for (let k = 1; k < 4; k += 1) line(ctx, mx - 18 + k * 6, my - 1, mx - 17 + k * 6, my + 7, WALLS.iron.dark, 1.2, 0.65);
    // Factory door + windows.
    drawOpening(ctx, g.cx, 1, 34, 42, { fill: [44, 38, 38], frame: WALLS.iron.dark, inner: (c, x, y, w, h) => {
      drawWheel(c, x - 3, y - 16, 13, { rim: WALLS.iron.dark, rimHi: C.ironLight, spokes: 8, phase: 0.2 });
      for (let k = 0; k < 3; k += 1) line(c, x - w / 2 + 5, y - h + 12 + k * 10, x + w / 2 - 5, y - h + 10 + k * 10, WALLS.iron.mid, 1.6, 0.35);
    } });
    drawWindow(ctx, g.xL + 17, g.yB - 28, 13, 16, { style: 'industrial', cool: true, frame: WALLS.iron.dark });
    drawWindow(ctx, g.xR - 15, g.yB - 28, 13, 16, { style: 'industrial', cool: true, frame: WALLS.iron.dark });
    // Iron gears and machine bed front-right.
    drawCog(ctx, 50, -8, 21, 12, [108, 114, 122], [184, 192, 200]);
    drawCog(ctx, 67, -25, 11, 8, [98, 104, 112], [172, 180, 188]);
    fillPoly(ctx, [[20, 13], [44, 6], [54, 10], [30, 17]], WALLS.iron.mid);
    fillPoly(ctx, [[20, 13], [44, 6], [54, 10], [30, 17]], WALLS.iron.hi, 0.35);
    line(ctx, 24, 14, 24, 0, WALLS.iron.dark, 4.0);
    line(ctx, 48, 8, 48, -7, WALLS.iron.dark, 4.0);
    // Workbench on left with tools & wheelbarrow.
    fillPoly(ctx, [[-66, 10], [-34, 5], [-27, 8], [-58, 14]], [204, 158, 102]);
    line(ctx, -62, 11, -62, -2, WALLS.darkTimber.dark, 3.6);
    line(ctx, -36, 6, -36, -8, WALLS.darkTimber.dark, 3.6);
    line(ctx, -56, 6, -42, 2, [194, 202, 210], 2.4, 0.9);
    // Tall brick smokestack.
    const cm = workshopModel(prof).chimneys[0];
    if (cm) {
      drawChimney(ctx, cm.x, cm.topY, cm.baseY, cm.w, 'brick', WALLS.brickDark, { extraCap: true });
    }
  }
  // Foreground extras by era: tool crates / wheelbarrow.
  if (e >= 2) {
    drawCrate(ctx, 66, 16, 14, { pal: e >= 5 ? WALLS.stoneCool : WALLS.timber });
    if (e >= 4) {
      // Little handcart / wheelbarrow.
      fillPoly(ctx, [[46, 18], [72, 14], [76, 4], [54, 7]], WALLS.timber.mid);
      line(ctx, 48, 17, 66, 2, WALLS.darkTimber.dark, 2.8, 0.9);
      drawWheel(ctx, 68, 16, 6, { spokes: 4 });
    }
  }
}

function workshopLocalAnchors(prof) {
  const m = workshopModel(prof);
  const c = m.chimneys[0];
  return { smoke: c ? { x: c.x, y: c.topY - 4 } : null, flag: null };
}

// ---------------------------------------------------------------------------
// Blacksmith / forge
// ---------------------------------------------------------------------------

const SMITH_H = [50, 52, 58, 64, 66, 68];
const SMITH_ROOF = [0, 40, 42, 44, 44, 38];

function blacksmithModel(prof) {
  const e = prof.era;
  const f = prof.finish;
  const w = 84 + e * 4 + (f === 1 ? 4 : 0);
  const d = 42 + Math.min(8, e * 2);
  const h = SMITH_H[e];
  const roofH = e === 0 ? 0 : SMITH_ROOF[e];
  const chimney = { x: 24, w: 12 + (e >= 4 ? 1 : 0) };
  if (e === 0) {
    chimney.topY = -82;
    chimney.baseY = -46;
  } else if (e === 5) {
    chimney.topY = -h - roofH - 54;
    chimney.baseY = -h - roofH * 0.25;
  } else {
    chimney.topY = -h - roofH - 10;
    chimney.baseY = -h - roofH * 0.25;
  }
  return { w, d, h, roofH, chimney };
}

function drawForgeGlow(ctx, cx, cy, w, h, opt = {}) {
  // Arched furnace mouth with layered ember glow.
  const frame = opt.frame || WALLS.stone.dark;
  const arch = [[cx - w / 2 - 2.5, cy], [cx - w / 2 - 2.5, cy - h * 0.56], [cx, cy - h - 2.5], [cx + w / 2 + 2.5, cy - h * 0.56], [cx + w / 2 + 2.5, cy]];
  fillPoly(ctx, arch, frame);
  const inner = [[cx - w / 2, cy], [cx - w / 2, cy - h * 0.56], [cx, cy - h], [cx + w / 2, cy - h * 0.56], [cx + w / 2, cy]];
  fillGrad(ctx, inner, [70, 40, 34], [36, 26, 28], cy - h, cy);
  clipToPoly(ctx, inner, () => {
    const g = ctx.createRadialGradient(cx, cy - h * 0.28, 1, cx, cy - h * 0.28, w * 0.85);
    g.addColorStop(0, 'rgba(255,236,160,0.96)');
    g.addColorStop(0.36, 'rgba(250,160,62,0.9)');
    g.addColorStop(0.72, 'rgba(196,72,34,0.6)');
    g.addColorStop(1, 'rgba(90,30,20,0)');
    ctx.fillStyle = g;
    ctx.fillRect(cx - w / 2, cy - h, w, h);
    // Flames tongues.
    for (let k = 0; k < 4; k += 1) {
      const fx = cx - w * 0.28 + k * w * 0.19;
      const fh = h * (0.34 + (k % 2) * 0.22);
      fillPoly(ctx, [[fx - 3, cy], [fx, cy - fh], [fx + 3, cy]], k % 2 ? [255, 224, 138] : [255, 176, 82], 0.9);
    }
  });
  // Ground glow spill.
  if (opt.ground !== false) {
    const gg = ctx.createRadialGradient(cx, cy + 2, 1, cx, cy + 2, w * 1.25);
    gg.addColorStop(0, 'rgba(255,160,70,0.42)');
    gg.addColorStop(1, 'rgba(255,130,50,0)');
    ctx.save();
    ctx.fillStyle = gg;
    ctx.beginPath();
    ctx.ellipse(cx, cy + 2, w * 1.25, 8, 0, 0, TAU);
    ctx.fill();
    ctx.restore();
  }
  strokePoly(ctx, arch, opt.rim || WALLS.stone.lit, 1.8, false, 0.65);
}

function drawAnvil(ctx, x, yBase, s = 1, opt = {}) {
  // Stump + anvil (facing left).
  ellipse(ctx, x, yBase, 14 * s, 4.4 * s, [34, 32, 30], { alpha: 0.35 });
  fillPoly(ctx, [[x - 9 * s, yBase], [x - 7 * s, yBase - 12 * s], [x + 7 * s, yBase - 12 * s], [x + 9 * s, yBase]], [112, 80, 54]);
  fillPoly(ctx, [[x - 9 * s, yBase], [x - 7 * s, yBase - 12 * s], [x - 2 * s, yBase - 12 * s], [x - 4 * s, yBase]], [160, 118, 76]);
  ellipse(ctx, x, yBase - 12 * s, 8.4 * s, 3.0 * s, [192, 150, 98], { stroke: [102, 76, 52], sw: 1.1 });
  const iron = opt.iron || [86, 92, 104];
  const hi = opt.hi || [196, 206, 216];
  // Anvil body.
  fillPoly(ctx, [[x - 11 * s, yBase - 24 * s], [x + 11 * s, yBase - 24 * s], [x + 15 * s, yBase - 20 * s], [x + 8 * s, yBase - 18 * s], [x + 5 * s, yBase - 13 * s], [x - 5 * s, yBase - 13 * s], [x - 8 * s, yBase - 18 * s], [x - 13 * s, yBase - 20 * s]], iron);
  line(ctx, x - 10 * s, yBase - 23.4 * s, x + 12 * s, yBase - 23.4 * s, hi, 1.8 * s, 0.85);
  fillPoly(ctx, [[x - 4 * s, yBase - 15 * s], [x + 4 * s, yBase - 15 * s], [x + 4 * s, yBase - 13 * s], [x - 4 * s, yBase - 13 * s]], shade(iron, -36));
  // Hammer resting on anvil.
  line(ctx, x - 6 * s, yBase - 26 * s, x + 8 * s, yBase - 33 * s, WALLS.timber.dark, 3.0 * s, 0.95);
  fillPoly(ctx, [[x - 8 * s, yBase - 29 * s], [x - 1 * s, yBase - 31 * s], [x + 2 * s, yBase - 24 * s], [x - 5 * s, yBase - 22 * s]], hi, 0.9);
}

function drawBlacksmith(ctx, prof) {
  const e = prof.era;
  const f = prof.finish;
  const m = blacksmithModel(prof);
  const roofPal = roofPalette(prof.roofMaterial, e, f, prof.seed);
  if (e === 0) {
    // Primitive open forge: stone hearth stack, hide lean-to shelter, anvil, trough, coal.
    ellipse(ctx, 4, 4, 68, 13, [38, 34, 30], { alpha: 0.22 });
    // Stone hearth block (left/center).
    const hx = -14;
    const hg = wallGeom(hx, 2, 62, 42, 34);
    paintWalls(ctx, hg, 'stone', wallPalette('stoneWarm', f), prof.seed);
    drawForgeGlow(ctx, hx - 2, 2, 30, 32, { frame: WALLS.stone.dark, rim: WALLS.stone.hi });
    // Stone hood / chimney above.
    fillPoly(ctx, [[hx - 22, -40], [hx + 22, -43], [hx + 14, -80], [hx - 14, -82]], WALLS.stone.mid);
    fillPoly(ctx, [[hx - 22, -40], [hx, -41], [hx - 2, -81], [hx - 14, -82]], WALLS.stone.lit, 0.72);
    stoneTexture(ctx, [[hx - 22, -40], [hx + 22, -43], [hx + 14, -80], [hx - 14, -82]], hx - 22, hx + 22, -82, -40, WALLS.stone, { rowH: 8, colW: 13, seed: 77 });
    fillPoly(ctx, [[hx - 16, -85], [hx + 16, -86], [hx + 16, -81], [hx - 16, -81]], WALLS.stone.dark);
    ellipse(ctx, hx, -86, 7.5, 2.6, [38, 30, 30]);
    // Hide lean-to extending right to shelter anvil.
    for (const [px, py, ph] of [[hx + 36, 2, 58], [hx + 66, 4, 50]]) drawPost(ctx, px, py, py - ph, 4.2);
    const rq = [[hx + 14, -68], [hx + 74, -54], [hx + 84, -44], [hx + 18, -52]];
    roofSurface(ctx, rq, roofPal, 'thatch', { cols: 9, rows: 3, seed: prof.seed + 4, fringe: true });
    strokePoly(ctx, [rq[3], rq[2]], roofPal.deep, 3.4, false, 0.9);
    strokePoly(ctx, [rq[0], rq[1]], roofPal.hi, 1.8, false, 0.6);
    // Bellows beside hearth.
    fillPoly(ctx, [[hx + 26, -6], [hx + 44, -16], [hx + 48, -8], [hx + 30, 2]], [156, 116, 78]);
    fillPoly(ctx, [[hx + 26, -6], [hx + 44, -16], [hx + 46, -13], [hx + 28, -3]], [216, 180, 130], 0.8);
    line(ctx, hx + 44, -12, hx + 54, -4, WALLS.darkTimber.dark, 2.8, 0.9);
    // Anvil on stump right, trough left, coal heap.
    drawAnvil(ctx, 48, 8, 1.08, { iron: [100, 96, 96], hi: [206, 198, 184] });
    fillPoly(ctx, [[-64, 2], [-46, 0], [-48, -14], [-62, -12]], [124, 90, 62]);
    ellipse(ctx, -55, -14, 9, 2.8, [146, 190, 200]);
    ellipse(ctx, -55, -14.6, 6, 1.8, [204, 234, 236], { alpha: 0.7 });
    // Coal pile.
    for (let k = 0; k < 7; k += 1) {
      ellipse(ctx, 20 + (k % 4) * 5 - 6, 8 - (k % 3) * 3.4, 4.6, 3.6, k % 2 ? [48, 44, 48] : [66, 60, 62], { stroke: [28, 26, 30], sw: 0.8 });
    }
    return;
  }
  // Built smithy across later eras.
  const cfg = {
    1: { mat: 'stone', pal: 'stoneWarm', gable: true, plinth: 0 },
    2: { mat: 'stone', pal: 'stone', gable: false, plinth: 0 },
    3: { mat: 'stone', pal: 'stoneCool', gable: true, plinth: 0 },
    4: { mat: f === 2 ? 'brick' : 'stone', pal: f === 2 ? 'brick' : 'stoneWarm', gable: false, plinth: 0 },
    5: { mat: f === 2 ? 'stone' : 'brick', pal: f === 2 ? 'stoneCool' : 'brickDark', gable: true, plinth: 10 },
  }[e];
  const mat = cfg.mat;
  const pal = wallPalette(cfg.pal, f);
  const shell = drawBuildingShell(ctx, {
    cx: -6, baseY: 0, w: m.w, h: m.h, d: m.d, mat, pal, plinth: cfg.plinth, plinthMat: 'stone', plinthPal: WALLS.stoneCool,
    gable: cfg.gable, roofH: m.roofH, ov: e === 1 ? 9 : 8, roofPal, material: prof.roofMaterial, seed: prof.seed,
    ridgeFrac: 0.44,
    gableFeature: e === 5 ? (c, tri) => drawWindow(c, tri[2][0], tri[2][1] + 20, 17, 11, { style: 'industrial', cool: true, frame: WALLS.iron.dark }) : null,
  });
  const g = shell.g;
  // Roof monitor / iron ridge details for industrial forge.
  if (e === 5) {
    const mx = g.cx + 2;
    const my = g.yT - 20;
    fillPoly(ctx, [[mx - 22, my + 8], [mx - 18, my - 8], [mx + 6, my - 10], [mx + 8, my + 7]], [124, 164, 170], 0.86);
    strokePoly(ctx, [[mx - 22, my + 8], [mx - 18, my - 8], [mx + 6, my - 10], [mx + 8, my + 7]], WALLS.iron.dark, 2.0, true, 0.85);
    for (let k = 1; k < 4; k += 1) line(ctx, mx - 20 + k * 7, my - 2, mx - 19 + k * 7, my + 7, WALLS.iron.dark, 1.1, 0.65);
    // Iron roof ribs on the gable.
    for (let k = 0; k < 3; k += 1) {
      const yy = g.yT - 6 - k * 9;
      line(ctx, g.xL + 12 + k * 6, yy, g.xR - 12 - k * 6, yy, WALLS.iron.dark, 1.3, 0.3);
    }
  }
  // Main chimney.
  const chMat = e >= 4 ? (mat === 'brick' ? 'brick' : 'stone') : 'stone';
  const chPal = chMat === 'brick' ? WALLS.brickDark : WALLS.stoneCool;
  drawChimney(ctx, m.chimney.x, m.chimney.topY, m.chimney.baseY, m.chimney.w, chMat, chPal, { extraCap: e === 5 });
  if (e >= 3) {
    // Iron hood band around chimney base.
    fillPoly(ctx, [[m.chimney.x - 9, -m.h - 6], [m.chimney.x + 9, -m.h - 7], [m.chimney.x + 7, -m.h - 16], [m.chimney.x - 7, -m.h - 16]], WALLS.iron.mid);
    line(ctx, m.chimney.x - 8, -m.h - 7, m.chimney.x + 8, -m.h - 8, C.ironLight, 1.2, 0.6);
  }
  if (e >= 4) {
    // Secondary smoke stack / vent pipe.
    drawChimney(ctx, -m.w * 0.28, -m.h - m.roofH - 2, -m.h - m.roofH * 0.2, 9, chMat === 'brick' ? 'stone' : 'brick', chMat === 'brick' ? WALLS.stoneCool : WALLS.brickDark);
  }
  // Furnace mouth front-left.
  const fx = g.cx - (e === 2 ? 16 : 18);
  const fw = e === 1 ? 24 : e === 5 ? 32 : 28;
  const fh = e === 1 ? 26 : e === 5 ? 36 : 32;
  drawForgeGlow(ctx, fx, 2, fw, fh, { frame: pal.dark, rim: pal.hi });
  // Forge windows / glowing side window.
  if (e >= 2) {
    drawWindow(ctx, g.cx + 20, g.yB - (e >= 4 ? 34 : 30), 12, 16, { style: 'arch', frame: pal.dark });
    if (e >= 4) drawWindow(ctx, g.cx - 2, g.yB - 34, 12, 16, { style: 'arch', frame: pal.dark });
  }
  // Quench trough / barrel front-left.
  if (e <= 3) {
    fillPoly(ctx, [[g.xL - 12, 8], [g.xL + 12, 6], [g.xL + 10, -8], [g.xL - 10, -6]], [132, 94, 64]);
    ellipse(ctx, g.xL, -8, 10, 3.2, [142, 190, 202]);
    ellipse(ctx, g.xL - 1, -8.6, 6.4, 2.0, [212, 238, 240], { alpha: 0.7 });
    line(ctx, g.xL - 11, 6.8, g.xL + 11, 4.8, [192, 148, 96], 1.2, 0.55);
  } else {
    drawBarrel(ctx, g.xL - 4, 10, 16, 22, { pal: WALLS.darkTimber, hoop: C.iron, tap: C.gold });
  }
  // Tool rack on right wall (era 2+).
  if (e >= 2) {
    const rx = g.xR - 8;
    for (let k = 0; k < 3; k += 1) {
      const ry = g.yT + 14 + k * 2;
      line(ctx, rx - 12, ry, rx + 6, ry - 2, WALLS.darkTimber.dark, 2.2, 0.88);
      if (k !== 2) {
        line(ctx, rx - 6 + k * 3, ry, rx - 8 + k * 3, ry + 18, WALLS.timber.dark, 2.0, 0.9);
        ellipse(ctx, rx - 8 + k * 3, ry + 20, 3.4, 4.2, [176, 184, 192], { alpha: 0.9 });
      }
    }
  }
  // Anvil on stump front-right.
  drawAnvil(ctx, g.xR + 16, 12, e >= 4 ? 1.16 : 1.06, {
    iron: e === 5 ? [72, 78, 92] : [102, 98, 100],
    hi: e === 5 ? [204, 216, 228] : [212, 206, 194],
  });
  // Coal heap / water bucket.
  for (let k = 0; k < (e >= 4 ? 7 : 5); k += 1) {
    ellipse(ctx, g.xR + 32 + (k % 3) * 4.6 - 4, 10 - (k % 2) * 3.2 - Math.floor(k / 3) * 2, 4.2, 3.2, k % 2 ? [50, 46, 50] : [70, 64, 66], { stroke: [28, 26, 30], sw: 0.8 });
  }
  if (e === 5) {
    // Iron steam-hammer silhouette beside anvil.
    line(ctx, g.xR - 30, 4, g.xR - 30, -34, WALLS.iron.dark, 4.0, 0.95);
    line(ctx, g.xR - 34, -30, g.xR - 12, -42, WALLS.iron.dark, 4.2, 0.95);
    line(ctx, g.xR - 34, -31.4, g.xR - 12, -43.4, C.ironLight, 1.2, 0.65);
    fillPoly(ctx, [[g.xR - 38, -38], [g.xR - 26, -44], [g.xR - 22, -36], [g.xR - 34, -30]], WALLS.iron.mid);
    line(ctx, g.xR - 30, -30, g.xR - 30, -18, C.ironLight, 2.0, 0.8);
  }
}

function blacksmithLocalAnchors(prof) {
  const m = blacksmithModel(prof);
  return { smoke: { x: m.chimney.x, y: m.chimney.topY - 5 }, flag: null };
}

// ---------------------------------------------------------------------------
// Barracks
// ---------------------------------------------------------------------------

const BARRACKS_H = [50, 54, 58, 62, 66, 68];
const BARRACKS_ROOF = [40, 42, 42, 44, 44, 38];

function barracksModel(prof) {
  const e = prof.era;
  const f = prof.finish;
  const w = 108 + Math.min(22, e * 4) + (f === 1 ? 4 : 0);
  const d = 46 + Math.min(8, e * 2);
  const h = BARRACKS_H[e];
  const roofH = BARRACKS_ROOF[e];
  const flagX = -w / 2 - 8;
  const flagY = -h - roofH - (e === 0 ? 12 : e >= 4 ? 24 : 16);
  return { w, d, h, roofH, flagX, flagY };
}

function drawSpearRack(ctx, x, yBase, count = 3, scale = 1, steel = false) {
  // Wooden frame with leaning spears/halberds.
  line(ctx, x - 12 * scale, yBase, x - 10 * scale, yBase - 30 * scale, WALLS.darkTimber.dark, 3.0 * scale, 0.95);
  line(ctx, x + 12 * scale, yBase, x + 10 * scale, yBase - 30 * scale, WALLS.darkTimber.dark, 3.0 * scale, 0.95);
  line(ctx, x - 12 * scale, yBase - 12 * scale, x + 12 * scale, yBase - 13 * scale, WALLS.darkTimber.dark, 2.4 * scale, 0.9);
  for (let k = 0; k < count; k += 1) {
    const sx = x - 9 * scale + k * (18 * scale) / Math.max(1, count - 1);
    line(ctx, sx, yBase, sx + (k - 1) * 1.5 * scale, yBase - 46 * scale, WALLS.timber.dark, 2.2 * scale, 0.95);
    fillPoly(ctx, [[sx + (k - 1) * 1.5 * scale - 3 * scale, yBase - 46 * scale], [sx + (k - 1) * 1.5 * scale, yBase - 56 * scale], [sx + (k - 1) * 1.5 * scale + 3 * scale, yBase - 46 * scale]], steel ? C.ironLight : [196, 204, 212]);
  }
}

function drawTrainingDummy(ctx, x, yBase, s = 1) {
  line(ctx, x, yBase, x, yBase - 34 * s, WALLS.darkTimber.dark, 3.2 * s);
  line(ctx, x - 13 * s, yBase - 26 * s, x + 13 * s, yBase - 28 * s, WALLS.darkTimber.dark, 3.0 * s);
  ellipse(ctx, x, yBase - 40 * s, 6.4 * s, 6 * s, [214, 188, 140], { stroke: [118, 90, 62], sw: 1.1 });
  fillPoly(ctx, [[x - 9 * s, yBase - 34 * s], [x + 9 * s, yBase - 34 * s], [x + 10 * s, yBase - 12 * s], [x - 10 * s, yBase - 12 * s]], [190, 160, 106]);
  ellipse(ctx, x, yBase - 24 * s, 4 * s, 4 * s, [182, 74, 60]);
  ellipse(ctx, x, yBase - 24 * s, 1.5 * s, 1.5 * s, [240, 210, 150]);
  fillPoly(ctx, [[x - 13 * s, yBase - 28 * s], [x - 4 * s, yBase - 28 * s], [x - 4 * s, yBase - 21 * s], [x - 13 * s, yBase - 21 * s]], [192, 168, 116]);
}

function drawBarracks(ctx, prof) {
  const e = prof.era;
  const f = prof.finish;
  const m = barracksModel(prof);
  const roofPal = roofPalette(prof.roofMaterial, e, f, prof.seed);
  const cfg = {
    0: { mat: 'palisade', pal: WALLS.timber, plinth: 0, gable: false },
    1: { mat: 'timber', pal: 'plasterWarm', plinth: 16, gable: true },
    2: { mat: 'timber', pal: 'plaster', plinth: 10, gable: false },
    3: { mat: 'timber', pal: 'plasterWarm', plinth: 26, gable: false },
    4: { mat: f === 2 ? 'brick' : 'stone', pal: f === 2 ? 'brick' : 'stoneWarm', plinth: 0, gable: false },
    5: { mat: f === 2 ? 'stone' : 'brick', pal: f === 2 ? 'stoneCool' : 'brick', plinth: 10, gable: false },
  }[e];
  const pal = wallPalette(cfg.pal, f);
  let shell;
  if (e === 0) {
    // Palisade war lodge: vertical logs, thatched roof.
    const g = wallGeom(-4, 0, m.w, m.h, m.d);
    fillGrad(ctx, g.front, WALLS.timber.lit, WALLS.timber.mid, g.yT, g.yB);
    fillGrad(ctx, g.side, WALLS.timber.mid, WALLS.timber.shade, g.yT, g.yB);
    // Vertical sharpened logs on front.
    const logs = Math.round(m.w / 9);
    clipToPoly(ctx, g.front, () => {
      for (let k = 0; k <= logs; k += 1) {
        const x = g.xL + (k + 0.5) * (m.w / logs);
        const col = LOGS[k % LOGS.length];
        fillPoly(ctx, [[x - 4.4, 2], [x - 4.4, g.yT + 4 + (k % 2) * 4], [x, g.yT - 2 + (k % 2) * 4], [x + 4.4, g.yT + 4 + (k % 2) * 4], [x + 4.4, 2]], col, 0.9);
        line(ctx, x - 2.4, 2, x - 2.4, g.yT + 5, shade(col, 34), 1.4, 0.55);
        line(ctx, x + 4.2, 2, x + 4.2, g.yT + 6, [64, 46, 36], 1.4, 0.7);
      }
    });
    // Side logs.
    clipToPoly(ctx, g.side, () => {
      for (let k = 0; k < 6; k += 1) {
        const x = g.xR + k * 4.6;
        line(ctx, x, g.yB - k * 1.2, x, g.yT - k * 1.2, [58, 42, 34], 1.4, 0.65);
      }
    });
    // Horizontal binding logs.
    line(ctx, g.xL - 2, -32, g.xR + 1, -33, WALLS.darkTimber.dark, 4.6, 0.95);
    line(ctx, g.xL - 2, -33.4, g.xR + 1, -34.4, WALLS.timber.hi, 1.2, 0.55);
    line(ctx, g.xR, -32, g.xR + g.sideDx, -32 - g.sideDy, WALLS.darkTimber.dark, 3.8, 0.9);
    const roof = hipRoof(ctx, g, m.roofH, 9, roofPal, 'thatch', { seed: prof.seed, ridgeFrac: 0.42 });
    void roof;
    shell = { g, roof };
    // Central gate.
    drawOpening(ctx, g.cx, 2, 30, 38, { fill: [42, 34, 30], frame: WALLS.darkTimber.dark, glow: [244, 170, 84] });
  } else {
    shell = drawBuildingShell(ctx, {
      cx: -4, baseY: 0, w: m.w, h: m.h, d: m.d, mat: cfg.mat, pal, plinth: cfg.plinth, plinthPal: WALLS.stoneWarm,
      timber: e <= 3 ? { posts: [0, 0.25, 0.5, 0.75, 1], beams: e >= 3 ? [0, 0.5, 1] : [0, 0.52, 1], braces: true, symmetric: true } : null,
      extraWall: e === 3 ? (c, gg) => {
        drawTimberBeams(c, { ...gg, yB: gg.yB - 25 }, { posts: [0, 0.22, 0.5, 0.78, 1], beams: [0, 0.55, 1], braces: true, symmetric: true, width: 4.2 });
      } : (e >= 4 ? (c, gg) => {
        // Stone plinth + horizontal string course + merlon shadow line.
        const yBand = gg.yT + (gg.yB - gg.yT) * 0.45;
        line(c, gg.xL, yBand, gg.xR, yBand, pal.dark, 1.8, 0.42);
        line(c, gg.xL, yBand - 1.6, gg.xR, yBand - 1.6, pal.hi, 1.2, 0.45);
      } : null),
      gable: cfg.gable, roofH: m.roofH, ov: 9, roofPal, material: prof.roofMaterial, seed: prof.seed,
      ridgeFrac: 0.46,
      gableTimber: e === 1,
      gableFeature: e === 1 ? (c, tri) => drawWindow(c, tri[2][0], tri[2][1] + 20, 11, 12, { style: 'arch', frame: WALLS.darkTimber.dark }) : null,
    });
  }
  const g = shell.g;
  // Entry architecture.
  if (e === 1) {
    // Thatched gable porch with posts.
    drawPost(ctx, g.cx - 24, 2, -46, 4.2);
    drawPost(ctx, g.cx + 24, 2, -46, 4.2);
    drawDoor(ctx, g.cx, 1, 24, 32, { style: 'arch', double: true, wood: [118, 80, 54], woodHi: [180, 132, 88], frame: WALLS.darkTimber.dark });
    line(ctx, g.cx - 26, -46, g.cx + 26, -47, WALLS.darkTimber.dark, 3.6, 0.95);
  } else if (e === 2) {
    drawDoor(ctx, g.cx, 1, 26, 34, { style: 'arch', double: true, steps: 1, wood: [112, 78, 54], woodHi: [178, 132, 88], frame: WALLS.darkTimber.dark });
    // Small projecting tiled hood over the entrance.
    const rq = [[g.cx - 24, -48], [g.cx + 24, -48], [g.cx + 30, -36], [g.cx - 30, -36]];
    roofSurface(ctx, rq, roofPal, 'tile', { cols: 7, rows: 3, seed: prof.seed + 9 });
    line(ctx, g.cx - 30, -35, g.cx + 30, -35, roofPal.deep, 3.0, 0.9);
    line(ctx, g.cx - 24, -49, g.cx + 24, -49, roofPal.hi, 1.5, 0.65);
    drawPost(ctx, g.cx - 24, 1, -36, 3.6);
    drawPost(ctx, g.cx + 24, 1, -36, 3.6);
  } else if (e === 3) {
    // Stone gabled gate tower projecting above roof.
    const tw = 46;
    const ty = -m.h - m.roofH + 6;
    const tg = wallGeom(g.cx, 0, tw, m.h + m.roofH + 10, 24);
    paintWalls(ctx, { ...tg, yT: ty }, 'stone', wallPalette('stoneWarm', f), prof.seed + 6);
    // Front face only above door area; redraw texture above eaves.
    fillGrad(ctx, [[tg.xL, g.yT], [tg.xR, g.yT], [tg.xR, ty], [tg.xL, ty]], WALLS.stoneWarm.lit, WALLS.stoneWarm.mid, ty, g.yT);
    stoneTexture(ctx, [[tg.xL, g.yT], [tg.xR, g.yT], [tg.xR, ty], [tg.xL, ty]], tg.xL, tg.xR, ty, g.yT, WALLS.stoneWarm, { rowH: 9, colW: 14, seed: 81 });
    fillPoly(ctx, [[tg.xR, g.yT], [tg.xR + 12, g.yT - 7], [tg.xR + 12, ty - 7], [tg.xR, ty]], WALLS.stoneWarm.shade);
    const tri = [[tg.xL - 2, ty + 1], [tg.xR + 2, ty + 1], [g.cx, ty - 24]];
    paintGableTriangle(ctx, tri, 'stone', WALLS.stoneWarm, 82, {});
    gableRoof(ctx, wallGeom(g.cx, ty, tw, 1, 24), 24, 5, roofPal, 'tile', { seed: prof.seed + 11 });
    drawDoor(ctx, g.cx, 1, 28, 38, { style: 'arch', double: true, steps: 1, wood: [106, 74, 52], woodHi: [172, 126, 84], frame: WALLS.stone.dark });
    drawWindow(ctx, g.cx, ty - 4, 9, 12, { style: 'arch', frame: WALLS.stone.dark });
    line(ctx, tg.xL, g.yT, tg.xR, g.yT, WALLS.stoneWarm.dark, 2.2, 0.55);
  } else if (e === 4) {
    // Fortified barracks: crenellated stone gatehouse tower.
    const tw = 52;
    const ty = -m.h - 18;
    const tx0 = g.cx - tw / 2;
    const tx1 = g.cx + tw / 2;
    fillGrad(ctx, [[tx0, g.yT + 16], [tx1, g.yT + 16], [tx1, ty], [tx0, ty]], pal.lit, pal.mid, ty, g.yT);
    stoneTexture(ctx, [[tx0, g.yT + 16], [tx1, g.yT + 16], [tx1, ty], [tx0, ty]], tx0, tx1, ty, g.yT + 16, pal, { rowH: 10, colW: 15, seed: 91 });
    fillPoly(ctx, [[tx1, g.yT + 16], [tx1 + 13, g.yT + 8], [tx1 + 13, ty - 8], [tx1, ty]], pal.shade);
    line(ctx, tx1, ty, tx1, g.yT + 16, pal.dark, 1.8, 0.55);
    drawBattlement(ctx, tx0 - 3, tx1 + 3, ty, 7.2, 13, pal.lit, pal.hi, pal.dark);
    // Timber hoarding / machicolation under battlements.
    fillPoly(ctx, [[tx0 - 5, ty + 10], [tx1 + 5, ty + 10], [tx1 + 2, ty + 22], [tx0 - 2, ty + 22]], WALLS.darkTimber.mid);
    for (let k = 0; k < 6; k += 1) {
      const hx = tx0 + 2 + k * 9.2;
      line(ctx, hx, ty + 11, hx + 1, ty + 21, WALLS.darkTimber.dark, 1.5, 0.7);
    }
    line(ctx, tx0 - 5, ty + 10, tx1 + 5, ty + 10, WALLS.timber.hi, 1.4, 0.6);
    drawDoor(ctx, g.cx, 1, 30, 40, { style: 'gate', double: true, steps: 2, wood: [104, 72, 52], woodHi: [172, 128, 86], frame: WALLS.stone.dark });
    drawWindow(ctx, g.cx - 34, g.yB - 34, 11, 16, { style: 'slit', frame: pal.dark });
    drawWindow(ctx, g.cx + 34, g.yB - 34, 11, 16, { style: 'slit', frame: pal.dark });
    drawChimney(ctx, g.xR - 22, g.yT - m.roofH - 2, g.yT - m.roofH * 0.3, 11, 'stone', WALLS.stoneCool);
  } else if (e === 5) {
    // Industrial garrison block: square watch turret + iron gate + glass.
    const tw = 44;
    const ty = -m.h - 34;
    const tx1 = g.cx + 34;
    const tx0 = tx1 - tw;
    // Square turret above roof at right.
    fillGrad(ctx, [[tx0, g.yT + 8], [tx1, g.yT + 8], [tx1, ty], [tx0, ty]], pal.lit, pal.mid, ty, g.yT);
    brickTexture(ctx, [[tx0, g.yT + 8], [tx1, g.yT + 8], [tx1, ty], [tx0, ty]], tx0, tx1, ty, g.yT, pal, { rowH: 7, colW: 12, seed: 95 });
    fillPoly(ctx, [[tx1, g.yT + 8], [tx1 + 11, g.yT + 2], [tx1 + 11, ty - 6], [tx1, ty]], pal.shade);
    drawBattlement(ctx, tx0 - 2, tx1 + 2, ty, 7, 12, WALLS.stoneCool.lit, WALLS.stoneCool.hi, WALLS.stoneCool.dark);
    drawWindow(ctx, tx0 + tw / 2, ty + 22, 24, 14, { style: 'industrial', cool: true, frame: WALLS.iron.dark });
    line(ctx, tx0, ty + 10, tx1, ty + 10, pal.hi, 1.5, 0.5);
    // Iron gate with stone arch.
    drawDoor(ctx, g.cx, 1, 34, 42, { style: 'iron', double: true, steps: 2, wood: [86, 74, 70], woodHi: [154, 140, 130], frame: WALLS.stone.dark });
    // Square windows with cool glass.
    drawWindow(ctx, g.cx - 36, g.yB - 36, 13, 16, { style: 'industrial', cool: true, frame: WALLS.iron.dark });
    drawWindow(ctx, g.xL + 18, g.yB - 36, 13, 16, { style: 'industrial', cool: true, frame: WALLS.iron.dark });
    drawChimney(ctx, g.xL + 14, g.yT - m.roofH - 12, g.yT - m.roofH * 0.2, 12, 'brick', WALLS.brickDark, { extraCap: true });
  }
  // Decorative banners hanging on facade (era 2+).
  if (e >= 2) {
    const bannerCol = e === 5 ? [92, 132, 152] : e === 4 ? [150, 72, 64] : [168, 80, 64];
    for (const bx of [g.xL + 16, g.xR - 16]) {
      if (e >= 4 && Math.abs(bx - g.cx) < 34) continue;
      fillPoly(ctx, [[bx - 5, g.yT + 12], [bx + 5, g.yT + 11], [bx + 5, g.yT + 34], [bx, g.yT + 29], [bx - 5, g.yT + 34]], bannerCol, 0.92);
      line(ctx, bx, g.yT + 15, bx, g.yT + 29, C.gold, 1.6, 0.75);
      line(ctx, bx - 4, g.yT + 20, bx + 4, g.yT + 20, C.gold, 1.4, 0.7);
    }
  }
  // Shields flanking the entrance.
  const shieldY = e >= 4 ? g.yB - 46 : g.yB - g.h * 0.62;
  if (e >= 1) {
    const sc = e === 0 ? 1.0 : e >= 4 ? 1.12 : 1.0;
    drawShield(ctx, g.cx - (e >= 3 ? 40 : 34), shieldY, sc, e >= 4 ? [150, 72, 64] : [178, 68, 56], C.gold, f);
    drawShield(ctx, g.cx + (e >= 3 ? 40 : 34), shieldY, sc, e >= 4 ? [82, 108, 148] : [150, 108, 62], C.gold, f + 1);
  } else {
    drawShield(ctx, g.cx - 34, -34, 0.98, [168, 68, 56], C.gold, 0);
    drawShield(ctx, g.cx + 34, -35, 0.98, [84, 110, 148], C.gold, 1);
  }
  // Spear rack & training dummy in the yard (front corners).
  drawSpearRack(ctx, g.xR + 20, 14, 4, 1.0, e >= 5);
  if (e <= 3) drawTrainingDummy(ctx, g.xL - 14, 14, e === 0 ? 0.9 : 1.0);
  else drawBarrel(ctx, g.xL - 12, 12, 14, 19, { pal: WALLS.darkTimber, hoop: C.iron });
  if (e >= 4) drawShield(ctx, g.xL - 32, 12, 0.8, [150, 72, 64], C.gold, 0);
  // Flag pole (kingdom banner overlaid by renderer).
  flagpole(ctx, m.flagX, 4, m.flagY, WALLS.darkTimber.dark);
}

function barracksLocalAnchors(prof) {
  const m = barracksModel(prof);
  return { flag: { x: m.flagX, y: m.flagY - 2 }, smoke: null };
}

// ---------------------------------------------------------------------------
// Watchtower
// ---------------------------------------------------------------------------

const WT_H = [86, 96, 108, 118, 126, 128];
const WT_ROOF = [34, 36, 38, 40, 42, 42];
const WT_POLE = [12, 14, 16, 16, 18, 18];

function watchtowerModel(prof) {
  const e = prof.era;
  const f = prof.finish;
  const h = WT_H[e];
  const roofH = WT_ROOF[e];
  const pole = WT_POLE[e];
  const shaftH = h - 10;
  const w = e === 0 ? 46 : [0, 44, 46, 48, 52, 54][e];
  const poleX = e === 0 ? -2 : 4;
  // Must match the eave heights drawn in drawWatchtower().
  const topY = 2 - shaftH;
  let eave = topY;
  if (e === 0) eave = topY - 20;
  else if (e === 1) eave = topY - 24;
  else if (e === 2) eave = topY - 27;
  else if (e === 3) eave = topY - 12;
  else if (e === 4) eave = topY - 14;
  else eave = topY - 8 - 32;
  const apex = eave - roofH;
  const flagY = apex - pole - 2;
  return { h, roofH, pole, shaftH, w, poleX, flagY, eave, apex, finish: f };
}

function drawWatchtower(ctx, prof) {
  const e = prof.era;
  const f = prof.finish;
  const m = watchtowerModel(prof);
  const roofPal = roofPalette(prof.roofMaterial, e, f, prof.seed);
  if (e === 0) {
    // Timber watch post with platform, thatched canopy.
    const topY = -m.shaftH;
    const legCol = WALLS.timber;
    ellipse(ctx, 0, 4, 34, 8, [36, 34, 30], { alpha: 0.24 });
    // 4 splayed legs (front two + back two).
    for (const [bx, tx, back] of [[-22, -14, 0], [22, 14, 0], [-8, -9, 1], [30, 18, 1]]) {
      line(ctx, bx, 2 - back * 4, tx, topY, back ? legCol.shade : legCol.dark, back ? 4.2 : 5.0, 0.96);
      line(ctx, bx - 1.2, 2 - back * 4, tx - 1.2, topY, back ? legCol.mid : legCol.lit, 1.2, 0.6);
      ellipse(ctx, bx, 3 - back * 4, 7, 2.6, [70, 50, 36], { alpha: 0.5 });
    }
    // Cross braces.
    line(ctx, -19, -22, 12, -52, legCol.dark, 3.4, 0.9);
    line(ctx, 19, -22, -12, -52, legCol.dark, 3.4, 0.9);
    line(ctx, -16, -46, 13, -72, legCol.dark, 3.0, 0.85);
    line(ctx, 16, -46, -13, -72, legCol.dark, 3.0, 0.85);
    // Platform.
    fillPoly(ctx, [[-26, topY + 2], [26, topY + 1], [34, topY - 8], [-16, topY - 2]], [188, 144, 92]);
    fillPoly(ctx, [[-26, topY + 2], [26, topY + 1], [26, topY + 7], [-26, topY + 8]], [126, 90, 58]);
    for (let k = 0; k < 6; k += 1) line(ctx, -22 + k * 9, topY + 3, -10 + k * 9, topY - 2, [100, 72, 48], 1.4, 0.55);
    // Railing posts + top rail.
    for (const rx of [-24, -8, 8, 24]) drawPost(ctx, rx, topY + 2, topY - 22, 3.0, WALLS.darkTimber);
    line(ctx, -26, topY - 20, 26, topY - 22, WALLS.darkTimber.dark, 3.4, 0.92);
    line(ctx, -26, topY - 11, 26, topY - 12, WALLS.darkTimber.dark, 2.4, 0.82);
    // Canopy roof.
    const apexY = topY - 20 - m.roofH;
    const cL = [-26, topY - 22];
    const cR = [28, topY - 24];
    const mid = [2, apexY];
    for (let k = 0; k < 8; k += 1) {
      const p0 = [mid[0] + (cR[0] - mid[0]) * (k / 8), mid[1] + (cR[1] - mid[1]) * (k / 8)];
      const p1 = [mid[0] + (cR[0] - mid[0]) * ((k + 1) / 8), mid[1] + (cR[1] - mid[1]) * ((k + 1) / 8)];
      fillPoly(ctx, [[mid[0], mid[1]], p0, p1], k % 2 ? roofPal.main : roofPal.mid);
    }
    fillPoly(ctx, [[mid[0], mid[1]], cL, [-10, topY - 46]], roofPal.hi, 0.75);
    fillPoly(ctx, [[mid[0], mid[1]], cR, [30, topY - 46]], roofPal.shade, 0.75);
    // Thatch texture lines.
    for (let k = 1; k < 5; k += 1) {
      const t = k / 5;
      line(ctx, mid[0] + (cL[0] - mid[0]) * t, mid[1] + (cL[1] - mid[1]) * t, mid[0] + (cR[0] - mid[0]) * t, mid[1] + (cR[1] - mid[1]) * t, roofPal.line, 1.4, 0.4);
    }
    // Ragged fringe.
    for (let k = 0; k < 10; k += 1) {
      const u = k / 9;
      const x = cL[0] + (cR[0] - cL[0]) * u;
      const y = cL[1] + (cR[1] - cL[1]) * u;
      line(ctx, x, y, x + (k % 2 ? 2 : -1), y + 4 + (k % 3), roofPal.main, 1.8, 0.72);
    }
    strokePoly(ctx, [cL, cR], roofPal.deep, 3.2, false, 0.9);
    // Ladder on right.
    for (const off of [0, 8]) line(ctx, 20 + off, 2, 8 + off, topY + 4, WALLS.timber.dark, 3.0, 0.95);
    for (let k = 0; k < 5; k += 1) {
      const t = (k + 0.5) / 5;
      line(ctx, 20 - 12 * t, 2 - (2 - topY - 4) * t, 28 - 12 * t, 2 - (2 - topY - 4) * t, WALLS.timber.hi, 2.2, 0.9);
    }
    // Flag pole.
    line(ctx, m.poleX, apexY + 6, m.poleX, apexY - m.pole, WALLS.darkTimber.dark, 3.0, 0.96);
    ellipse(ctx, m.poleX, apexY - m.pole - 1, 2.8, 2.8, C.gold);
    return;
  }
  // Stone / brick tower bodies.
  const mat = e === 5 ? (f === 2 ? 'stone' : 'brick') : e === 4 ? (f === 2 ? 'brick' : 'stone') : e <= 1 ? 'stone' : f === 2 ? 'brick' : 'stone';
  const palName = e === 1 ? 'stoneWarm' : e === 2 ? 'stone' : e === 3 ? 'stoneCool' : e === 4 ? (mat === 'brick' ? 'brick' : 'stoneWarm') : (mat === 'brick' ? 'brick' : 'stoneCool');
  const pal = wallPalette(palName, f);
  const shaftH = m.shaftH;
  const w = m.w;
  // Base batter + tower shaft.
  const shaft = drawRobustTower(ctx, 0, 2, w, shaftH, mat, pal, {});
  // Stone base ring.
  drawPlinth(ctx, wallGeom(0, 2, w, 12, w * 0.6), mat === 'brick' ? 'stone' : 'stone', WALLS.stoneCool, 10, { widen: 6 });
  // Arrow slits / windows / door.
  const slitStyle = e >= 5 ? 'industrial' : 'slit';
  drawWindow(ctx, -w * 0.16, -shaftH * 0.48, e >= 5 ? 10 : 9, e >= 5 ? 14 : 18, { style: slitStyle, frame: pal.dark, cool: e === 5 });
  drawWindow(ctx, w * 0.12, -shaftH * 0.72, e >= 5 ? 10 : 8, e >= 5 ? 13 : 16, { style: slitStyle, frame: pal.dark, cool: e === 5 });
  if (e >= 2) {
    drawDoor(ctx, 0, 2, e >= 4 ? 16 : 14, e >= 4 ? 22 : 19, { style: 'arch', wood: e >= 5 ? [90, 74, 68] : [112, 78, 54], woodHi: e >= 5 ? [156, 144, 134] : [174, 128, 84], frame: pal.dark, lintel: pal.hi });
    drawWindow(ctx, 0, -shaftH * 0.32, 9, 14, { style: 'slit', frame: pal.dark });
  }
  // Top architecture by era.
  const topY = 2 - shaftH;
  let eaveY = topY;
  if (e === 1) {
    // Timber hoarding gallery.
    fillPoly(ctx, [[-w / 2 - 5, topY + 4], [w / 2 + 5, topY + 2], [w / 2 + 3, topY - 24], [-w / 2 - 3, topY - 22]], WALLS.timber.mid);
    fillPoly(ctx, [[-w / 2 - 5, topY + 4], [w / 2 + 5, topY + 2], [w / 2 + 5, topY - 4], [-w / 2 - 5, topY - 2]], WALLS.timber.dark);
    for (let k = 0; k < 6; k += 1) {
      const px = -w / 2 - 2 + k * ((w + 4) / 5);
      line(ctx, px, topY - 22, px, topY - 2, WALLS.darkTimber.dark, 2.4, 0.9);
      line(ctx, px - 0.8, topY - 22, px - 0.8, topY - 2, WALLS.timber.hi, 0.9, 0.45);
    }
    drawBattlement(ctx, -w / 2 - 4, w / 2 + 4, topY - 21, 5.2, 8, WALLS.timber.lit, WALLS.timber.hi, WALLS.darkTimber.dark);
    eaveY = topY - 24;
  } else if (e === 2) {
    // Stone corbels + timber hoarding.
    fillPoly(ctx, [[-w / 2 - 6, topY + 6], [w / 2 + 6, topY + 4], [w / 2 + 2, topY - 8], [-w / 2 - 2, topY - 6]], pal.mid);
    fillPoly(ctx, [[-w / 2 - 8, topY - 4], [w / 2 + 8, topY - 6], [w / 2 + 6, topY - 26], [-w / 2 - 6, topY - 24]], WALLS.timber.mid);
    fillPoly(ctx, [[-w / 2 - 8, topY - 4], [w / 2 + 8, topY - 6], [w / 2 + 8, topY - 11], [-w / 2 - 8, topY - 9]], WALLS.timber.dark);
    for (let k = 0; k < 7; k += 1) {
      const px = -w / 2 - 6 + k * ((w + 12) / 6);
      line(ctx, px, topY - 25, px, topY - 6, WALLS.darkTimber.dark, 2.2, 0.88);
      line(ctx, px - 0.8, topY - 25, px - 0.8, topY - 6, WALLS.timber.hi, 0.9, 0.42);
    }
    drawBattlement(ctx, -w / 2 - 7, w / 2 + 7, topY - 24, 5.6, 9, WALLS.timber.lit, WALLS.timber.hi, WALLS.darkTimber.dark);
    eaveY = topY - 27;
  } else if (e === 3) {
    drawCrenelTowerTop(ctx, 0, topY + 2, w + 4, pal, {});
    eaveY = topY - 12;
    // Banners on wall.
    for (const bx of [-w * 0.36, w * 0.34]) {
      fillPoly(ctx, [[bx - 4, topY + 26], [bx + 4, topY + 25], [bx + 4, topY + 45], [bx, topY + 41], [bx - 4, topY + 45]], [166, 76, 64], 0.92);
      line(ctx, bx, topY + 29, bx, topY + 40, C.gold, 1.3, 0.7);
    }
  } else if (e === 4) {
    // Grand stone tower: corbelled crenellated ring + wall banners.
    fillPoly(ctx, [[-w / 2 - 2, topY + 8], [w / 2 + 2, topY + 6], [w / 2 + 7, topY - 2], [-w / 2 - 7, topY]], pal.mid);
    drawCrenelTowerTop(ctx, 0, topY - 1, w + 12, pal, {});
    eaveY = topY - 14;
    for (const bx of [-w * 0.36, w * 0.36]) {
      fillPoly(ctx, [[bx - 5, topY + 30], [bx + 5, topY + 29], [bx + 5, topY + 52], [bx, topY + 47], [bx - 5, topY + 52]], mat === 'brick' ? [150, 76, 64] : [162, 78, 66], 0.94);
      drawShield(ctx, bx, topY + 38, 0.5, [150, 72, 64], C.gold, 0);
    }
  } else {
    // Industrial signal tower: iron balcony ring + glazed lantern room.
    const ww = w + 10;
    ellipse(ctx, 0, topY + 2, ww / 2 + 2, 6, WALLS.iron.dark);
    fillPoly(ctx, [[-ww / 2, topY], [ww / 2, topY], [ww / 2 + 3, topY - 8], [-ww / 2 - 3, topY - 8]], WALLS.iron.mid);
    line(ctx, -ww / 2 - 2, topY - 2, ww / 2 + 2, topY - 2, C.ironLight, 1.4, 0.7);
    // Railing.
    for (let k = 0; k <= 8; k += 1) {
      const x = -ww / 2 - 2 + k * ((ww + 4) / 8);
      line(ctx, x, topY - 3, x, topY - 13, WALLS.iron.dark, 1.8, 0.92);
      ellipse(ctx, x, topY - 14, 1.5, 1.5, C.ironLight);
    }
    line(ctx, -ww / 2 - 2, topY - 12, ww / 2 + 2, topY - 12, WALLS.iron.dark, 2.2, 0.95);
    // Glazed lantern room.
    const lw = w - 12;
    const lh = 32;
    const ly = topY - 8;
    fillGrad(ctx, [[-lw / 2, ly], [lw / 2, ly], [lw / 2, ly - lh], [-lw / 2, ly - lh]], pal.lit, pal.mid, ly - lh, ly);
    // Glass panes across front.
    for (let k = 0; k < 5; k += 1) {
      const px = -lw / 2 + 4 + k * ((lw - 8) / 4);
      fillPoly(ctx, [[px - 4.4, ly - 4], [px + 4.4, ly - 4], [px + 4.4, ly - lh + 10], [px, ly - lh + 6], [px - 4.4, ly - lh + 10]], [132, 174, 184], 0.88);
      line(ctx, px - 2, ly - lh + 12, px - 2, ly - 4, [212, 236, 240], 1.2, 0.5);
    }
    for (let k = 0; k <= 4; k += 1) {
      const x = -lw / 2 + 4 + k * ((lw - 8) / 4);
      line(ctx, x, ly - 2, x, ly - lh + 8, WALLS.iron.dark, 2.4, 0.9);
    }
    line(ctx, -lw / 2 + 2, ly - 4, lw / 2 - 2, ly - 4, WALLS.iron.dark, 2.6, 0.92);
    line(ctx, -lw / 2, ly - lh + 8, lw / 2, ly - lh + 8, WALLS.iron.dark, 2.6, 0.92);
    // Glass highlight.
    line(ctx, -lw / 2 + 8, ly - lh + 12, -lw / 2 + 14, ly - 8, [236, 248, 250], 1.6, 0.45);
    eaveY = ly - lh;
  }
  // Cone roof above eave.
  const roofHalf = e === 5 ? (w - 8) / 2 + 6 : w / 2 + (e >= 4 ? 12 : 10);
  const cone = coneRoof(ctx, 0, eaveY + (e === 2 ? 2 : 0), roofHalf, m.roofH, roofPal, prof.roofMaterial, { seed: prof.seed, finial: 3.2 });
  // Flag pole.
  line(ctx, m.poleX, cone.apex[1] + 4, m.poleX, cone.apex[1] - m.pole, WALLS.darkTimber.dark, 3.0, 0.96);
  line(ctx, m.poleX - 0.8, cone.apex[1] + 4, m.poleX - 0.8, cone.apex[1] - m.pole, WALLS.timber.hi, 1.0, 0.5);
  ellipse(ctx, m.poleX, cone.apex[1] - m.pole - 1, 2.8, 2.8, C.gold, { stroke: shade(C.gold, -70), sw: 1 });
  // Ladder (era 1-2) or base props.
  if (e === 1 || e === 2) {
    for (const off of [0, 7]) line(ctx, 22 + off, 4, 14 + off, -shaftH + 30, WALLS.timber.dark, 2.8, 0.92);
    for (let k = 0; k < 6; k += 1) {
      const t = (k + 0.5) / 6;
      line(ctx, 22 - 8 * t, 4 - (4 - (-shaftH + 30)) * t, 29 - 8 * t, 4 - (4 - (-shaftH + 30)) * t, WALLS.timber.hi, 2.0, 0.88);
    }
  }
  if (e >= 4) {
    drawPineBush(ctx, -w / 2 - 8, 4, 0.75);
    drawBarrel(ctx, w / 2 + 24, 6, 12, 16, { pal: WALLS.darkTimber, hoop: C.iron });
  }
}

function watchtowerLocalAnchors(prof) {
  const m = watchtowerModel(prof);
  return { flag: { x: m.poleX + 1, y: m.flagY - 1 }, smoke: null };
}

// ---------------------------------------------------------------------------
// Harbor
// ---------------------------------------------------------------------------

function drawHarbor(ctx, prof) {
  const e = prof.era;
  const f = prof.finish;
  const roofPal = roofPalette(prof.roofMaterial, e, f, prof.seed);
  // Land-side harbor art only: warehouse, crane, cargo and an apron/wharf on
  // the building's own land tile. The water-side pier and moored ships are
  // drawn by the renderer's real-water mooring path, so nothing is duplicated
  // or fixed to the wrong coast direction.
  // ---- Warehouse / harbor office ----
  const cfg = [
    { w: 64, h: 36, d: 32, roofH: 26, cx: -26, baseY: -2, mat: 'planks', pal: 'timber', plinth: 6, gable: true },
    { w: 74, h: 42, d: 34, roofH: 28, cx: -24, baseY: -2, mat: 'planks', pal: 'timber', plinth: 6, gable: true },
    { w: 78, h: 46, d: 36, roofH: 30, cx: -22, baseY: -2, mat: 'plaster', pal: 'plasterWarm', plinth: 8, gable: false },
    { w: 84, h: 50, d: 38, roofH: 32, cx: -22, baseY: -2, mat: 'plasterWarm', pal: 'plasterWarm', plinth: 22, gable: true },
    { w: 88, h: 54, d: 40, roofH: 34, cx: -20, baseY: -2, mat: 'stone', pal: 'stoneWarm', plinth: 9, gable: false },
    { w: 92, h: 58, d: 40, roofH: 32, cx: -20, baseY: -2, mat: 'brick', pal: 'brick', plinth: 11, gable: true },
  ][e];
  const mat = e === 5 && f === 2 ? 'stone' : e === 4 && f === 2 ? 'brick' : cfg.mat;
  const palName = mat === 'stone' ? 'stoneWarm' : mat === 'brick' ? 'brick' : mat === 'plaster' || mat === 'plasterWarm' ? 'plasterWarm' : 'timber';
  const pal = wallPalette(palName, f);
  const matKey = mat === 'plaster' || mat === 'plasterWarm' ? 'plaster' : mat;
  // Lighthouse / harbor tower (era 4+) behind the warehouse left.
  if (e >= 4) {
    const tw = e === 5 ? 26 : 24;
    const th = e === 5 ? 84 : 88;
    const tx = -66;
    const tmat = e === 5 && f === 2 ? 'stone' : 'stone';
    const tpal = wallPalette(e === 5 && f === 2 ? 'stoneCool' : 'stoneWarm', f);
    drawRobustTower(ctx, tx, 2, tw, th, tmat, tpal, {});
    drawCrenelTowerTop(ctx, tx, -th + 2, tw + 4, tpal, {});
    // Lantern room.
    const ly = -th - 10;
    for (let k = 0; k < 3; k += 1) {
      const lx = tx - 8 + k * 8;
      fillPoly(ctx, [[lx - 3, ly], [lx + 3, ly], [lx + 3, ly - 14], [lx - 3, ly - 14]], [250, 202, 96], 0.92);
      line(ctx, lx, ly, lx, ly - 14, WALLS.iron.dark, 1.6, 0.85);
    }
    line(ctx, tx - 12, ly - 14, tx + 12, ly - 14, WALLS.iron.dark, 2.6, 0.9);
    line(ctx, tx - 12, ly + 1, tx + 12, ly + 1, WALLS.iron.dark, 2.6, 0.9);
    coneRoof(ctx, tx, ly - 14, 14, 20, roofPal, e === 5 ? 'metal' : 'slate', { seed: prof.seed + 13, finial: 2.8 });
    // Lamp beam hint.
    const gr = ctx.createRadialGradient(tx, ly - 7, 1, tx, ly - 7, 34);
    gr.addColorStop(0, 'rgba(255,214,120,0.28)');
    gr.addColorStop(1, 'rgba(255,214,120,0)');
    ctx.fillStyle = gr;
    ctx.beginPath();
    ctx.arc(tx, ly - 7, 34, 0, TAU);
    ctx.fill();
  }
  let shell;
  if (cfg.gable) {
    shell = drawBuildingShell(ctx, {
      cx: cfg.cx, baseY: cfg.baseY, w: cfg.w, h: cfg.h, d: cfg.d, mat: matKey, pal, plinth: cfg.plinth, plinthMat: 'stone', plinthPal: WALLS.stoneCool,
      extraWall: e === 3 ? (c, gg) => drawTimberBeams(c, { ...gg, yB: gg.yB - 21 }, { posts: [0, 0.33, 0.66, 1], beams: [0, 0.55, 1], braces: true, width: 4.0 }) : null,
      gable: true, roofH: cfg.roofH, ov: 8, roofPal, material: prof.roofMaterial, seed: prof.seed + 2,
      gableTimber: e <= 3,
      gableFeature: e >= 4 ? (c, tri) => drawWindow(c, tri[2][0], tri[2][1] + 20, e === 5 ? 22 : 12, e === 5 ? 12 : 13, { style: e === 5 ? 'industrial' : 'arch', cool: e === 5, frame: mat === 'brick' ? WALLS.iron.dark : WALLS.stone.dark }) : null,
    });
  } else {
    shell = drawBuildingShell(ctx, {
      cx: cfg.cx, baseY: cfg.baseY, w: cfg.w, h: cfg.h, d: cfg.d, mat: matKey, pal, plinth: cfg.plinth, plinthMat: 'stone', plinthPal: WALLS.stoneCool,
      timber: e === 2 ? { posts: [0, 0.33, 0.66, 1], beams: [0, 0.5, 1], braces: true, bottom: 8 } : null,
      extraWall: e === 3 ? (c, gg) => drawTimberBeams(c, { ...gg, yB: gg.yB - 21 }, { posts: [0, 0.33, 0.66, 1], beams: [0, 0.5, 1], braces: true, width: 4.0 }) : null,
      gable: false, roofH: cfg.roofH, ov: 8, roofPal, material: prof.roofMaterial, seed: prof.seed + 2, ridgeFrac: 0.46,
    });
  }
  const g = shell.g;
  // Warehouse front: big loading door + loft opening + hoist beam.
  if (e <= 1) {
    drawOpening(ctx, g.cx + 2, g.yB, 28, 26, { fill: [46, 34, 30], frame: WALLS.darkTimber.dark, inner: (c, x, y, w, h) => {
      // Stacked net / cargo inside.
      for (let k = 0; k < 3; k += 1) line(c, x - w / 2, y - 5 - k * 7, x + w / 2, y - 5 - k * 7, [206, 184, 140], 1.3, 0.65);
      for (let k = 0; k < 4; k += 1) line(c, x - w / 2 + 4 + k * 6, y, x - w / 2 + 4 + k * 6, y - h + 6, [176, 152, 110], 1.2, 0.55);
    } });
    line(ctx, g.xR - 10, g.yT + 6, g.xR + 16, g.yT + 2, WALLS.darkTimber.dark, 4.0, 0.95);
    line(ctx, g.xR - 10, g.yT + 4.6, g.xR + 16, g.yT + 0.6, WALLS.timber.hi, 1.1, 0.55);
    line(ctx, g.xR + 8, g.yT + 4, g.xR + 8, g.yT + 24, C.rope, 1.4, 0.9);
    fillPoly(ctx, [[g.xR - 3, g.yT + 24], [g.xR + 10, g.yT + 25], [g.xR + 4, g.yT + 34]], C.rope, 0.82);
  } else {
    drawOpening(ctx, g.cx + 2, g.yB, 30, 28, { fill: [44, 36, 32], frame: WALLS.darkTimber.dark });
    drawPost(ctx, g.xL + 10, g.yB, g.yT, 4.0);
    drawPost(ctx, g.xR - 10, g.yB, g.yT, 4.0);
    drawWindow(ctx, g.cx - 6, g.yT + 16, e === 5 ? 22 : 12, e === 5 ? 12 : 13, { style: e === 5 ? 'industrial' : 'arch', cool: e === 5, frame: mat === 'brick' ? WALLS.iron.dark : WALLS.darkTimber.dark });
    line(ctx, g.xR - 16, g.yT - 8, g.xR + 28, g.yT - 14, WALLS.darkTimber.dark, 4.8, 0.95);
    line(ctx, g.xR - 16, g.yT - 9.4, g.xR + 28, g.yT - 15.4, WALLS.timber.hi, 1.2, 0.6);
    line(ctx, g.xR + 20, g.yT - 13, g.xR + 20, g.yT + 10, C.rope, 1.6, 0.9);
    drawWheel(ctx, g.xR + 16, g.yT - 10, 4.6, { rim: WALLS.darkTimber.dark, rimHi: C.ironLight, spokes: 4 });
    // Roof vent / cupola for industrial era.
    if (e === 5) {
      const cx0 = g.cx + 8;
      const cy0 = g.yT - cfg.roofH + 4;
      fillPoly(ctx, [[cx0 - 14, cy0 + 8], [cx0 - 12, cy0 - 14], [cx0 + 12, cy0 - 16], [cx0 + 14, cy0 + 6]], pal.lit);
      fillPoly(ctx, [[cx0 - 16, cy0 - 14], [cx0, cy0 - 30], [cx0 + 16, cy0 - 16]], roofPal.shade);
      strokePoly(ctx, [[cx0 - 16, cy0 - 14], [cx0, cy0 - 30], [cx0 + 16, cy0 - 16]], roofPal.deep, 2.2, false, 0.9);
      ellipse(ctx, cx0, cy0 - 3, 5.2, 5.2, [242, 228, 194], { stroke: WALLS.iron.dark, sw: 1.5 });
      line(ctx, cx0, cy0 - 3, cx0, cy0 - 6.4, [70, 52, 42], 1.2, 0.9);
      line(ctx, cx0, cy0 - 3, cx0 + 3, cy0 - 2, [70, 52, 42], 1.2, 0.9);
    }
  }

  // ---- Land-side quay apron (fixed water pier removed) ----
  if (e <= 1) {
    // Compact timber loading deck on the land tile in front of the warehouse.
    const deck = [[-76, 5], [-30, -5], [12, 0], [8, 9], [-58, 15]];
    fillGrad(ctx, deck, [200, 156, 102], [134, 98, 66], -10, 16);
    clipToPoly(ctx, deck, () => {
      for (let k = 1; k < 8; k += 1) {
        const t = k / 8;
        line(ctx, -76 + 88 * t, 5 - 15 * t - 2, -62 + 70 * t, 16 - 14 * t - 2, [92, 66, 46], 1.6, 0.5);
      }
      for (let k = 1; k < 4; k += 1) {
        const t = k / 4;
        line(ctx, -76 + 26 * t, 5 - 14 * t, 8 - 26 * t, 9 + 0 * t, [238, 200, 140], 1.1, 0.4);
      }
    });
    strokePoly(ctx, deck, [86, 60, 42], 1.6, true, 0.6);
    line(ctx, -72, 5.4, 8, 0.4, [242, 204, 144], 1.8, 0.65);
    // Short support stumps sit on land, not in water.
    for (const [px, py] of [[-66, 12], [-40, 4], [-12, 13], [6, 6]]) {
      line(ctx, px, py, px, py + 5, WALLS.darkTimber.dark, 5.0, 0.96);
      line(ctx, px - 1.4, py, px - 1.4, py + 5, WALLS.timber.lit, 1.3, 0.6);
    }
  } else {
    // Stone land-side quay apron with retaining face and loading edge.
    const top = [[-78, 4], [-8, -6], [20, 1], [14, 11], [-64, 15]];
    fillPoly(ctx, top, WALLS.stone.mid);
    fillGrad(ctx, top, WALLS.stone.lit, WALLS.stone.mid, -8, 15);
    const front = [[-64, 15], [14, 11], [14, 21], [-64, 24]];
    fillGrad(ctx, front, WALLS.stone.mid, WALLS.stone.shade, 11, 24);
    stoneTexture(ctx, front, -64, 14, 11, 24, WALLS.stone, { rowH: 7, colW: 17, seed: 131 });
    line(ctx, -64, 15.4, 14, 11.4, WALLS.stone.hi, 1.6, 0.7);
    for (let k = 0; k < 4; k += 1) {
      const bx = -58 + k * 21;
      ellipse(ctx, bx, 12 - k * 1.1, 3.4, 3.4, WALLS.stone.dark, { stroke: WALLS.stone.lit, sw: 1.2 });
    }
    // Loading steps on the land apron.
    for (let k = 0; k < 3; k += 1) line(ctx, 4 - k * 2, 12 + k * 3, 16 + k * 1.5, 10 + k * 3, WALLS.stone.lit, 2.4, 0.7);
  }

  // ---- Crane ----
  const craneX = 30;
  if (e === 0) {
    drawPost(ctx, craneX, 2, -52, 4.6, WALLS.timber);
    line(ctx, craneX - 2, -46, craneX + 22, -50, WALLS.darkTimber.dark, 3.6, 0.95);
    line(ctx, craneX + 20, -50, craneX + 20, -24, C.rope, 1.4, 0.9);
    drawBasket(ctx, craneX + 20, -18, 14, 10, { col: [176, 136, 86] });
  } else if (e <= 4) {
    const topY = e === 1 ? -62 : -72;
    drawPost(ctx, craneX, 2, topY, 4.8, WALLS.timber);
    line(ctx, craneX - 10, topY + 4, craneX + 30, topY - 4, WALLS.darkTimber.dark, 4.4, 0.95);
    line(ctx, craneX - 10, topY + 2.6, craneX + 30, topY - 5.4, WALLS.timber.hi, 1.2, 0.6);
    line(ctx, craneX - 2, topY + 14, craneX + 26, topY - 2, WALLS.darkTimber.dark, 2.8, 0.85);
    drawWheel(ctx, craneX + 24, topY - 2, 4.8, { rim: WALLS.darkTimber.dark, rimHi: C.ironLight, spokes: 4 });
    line(ctx, craneX + 24, topY + 3, craneX + 24, topY + 30, C.rope, 1.6, 0.9);
    drawCrate(ctx, craneX + 24, topY + 40, 14, { pal: e >= 3 ? WALLS.timber : WALLS.plasterWarm });
  } else {
    const ic = WALLS.iron;
    line(ctx, craneX, 2, craneX, -74, ic.dark, 4.4, 0.96);
    line(ctx, craneX - 1, 2, craneX - 1, -74, ic.hi, 1.2, 0.6);
    line(ctx, craneX - 8, -68, craneX + 34, -78, ic.dark, 4.8, 0.96);
    line(ctx, craneX - 8, -69.4, craneX + 34, -79.4, C.ironLight, 1.3, 0.65);
    line(ctx, craneX, -58, craneX + 26, -77, ic.dark, 2.6, 0.85);
    drawCog(ctx, craneX + 27, -77, 6, 8, [96, 102, 112], C.ironLight);
    line(ctx, craneX + 28, -71, craneX + 28, -36, C.rope, 1.7, 0.9);
    drawCrate(ctx, craneX + 28, -26, 15, { pal: WALLS.timber });
    // Bollards / iron rail along quay.
    for (const bx of [-48, -24, 0]) {
      roundRect(ctx, bx - 2.4, 1, 4.8, 9, 1.4, ic.dark, { stroke: ic.mid, sw: 1 });
      ellipse(ctx, bx, 1, 3.8, 1.8, ic.hi, { alpha: 0.7 });
    }
  }

  // ---- Cargo ----
  drawCargoCluster(ctx, -48, e <= 1 ? 12 : 10, e, prof.seed);
  if (e === 0) {
    // Hanging fishing net drying rack.
    line(ctx, -74, 4, -74, -36, WALLS.timber.dark, 3.0, 0.9);
    line(ctx, -50, 2, -50, -38, WALLS.timber.dark, 3.0, 0.9);
    line(ctx, -75, -34, -49, -36, WALLS.timber.dark, 2.2, 0.9);
    clipToPoly(ctx, [[-74, -34], [-50, -36], [-52, -10], [-72, -8]], () => {
      for (let k = 0; k < 5; k += 1) {
        line(ctx, -74 + k * 5, -34, -72 + k * 5, -8, [224, 208, 170], 1.2, 0.55);
        line(ctx, -73, -30 + k * 5, -51, -32 + k * 5, [224, 208, 170], 1.2, 0.55);
      }
    });
  }
  if (e >= 2) {
    drawCrate(ctx, 10, e <= 3 ? 12 : 10, 15, { pal: WALLS.timber });
    drawBarrel(ctx, 26, 12, 12, 16, { pal: WALLS.darkTimber, hoop: C.iron });
  }
  if (e >= 4) drawSack(ctx, 0, 12, 14, 14, [224, 196, 146]);
}

/** Era-aware moored ship art used only by the renderer's real-water mooring path. */
export function drawMooredBoatArt(ctx, size, opt = {}) {
  const e = clamp(Math.floor(Number(opt.era) || 0), 0, 5);
  const f = Math.abs(Number(opt.finish) || 0) % 3;
  const pulse = opt.animate ? 0.5 + 0.5 * Math.sin((Number(opt.now) || 0) / 900 + (Number(opt.seed) || 0) * 1.7) : 0.5;
  const water = opt.shallow ? [228, 248, 244] : [214, 240, 244];
  // Water contact ring (static shape; alpha breathes only while animated).
  ellipse(ctx, 0, size * 0.07, size * (0.42 + pulse * 0.04), size * (0.1 + pulse * 0.02), water, { alpha: opt.shallow ? 0.32 : 0.26 });
  ctx.save();
  ctx.strokeStyle = `rgba(238, 250, 248, ${(0.2 + pulse * 0.18).toFixed(3)})`;
  ctx.lineWidth = Math.max(0.7, size * 0.03);
  ctx.beginPath();
  ctx.ellipse(0, size * 0.07, size * 0.55, size * 0.15, 0, 0, TAU);
  ctx.stroke();
  ctx.restore();
  const hull = [[144, 102, 68], [156, 104, 70], [166, 106, 72], [154, 96, 68], [146, 92, 66], [114, 100, 92]][e];
  const sail = e === 0 ? [222, 198, 158] : e <= 2 ? C.creamCloth : e === 3 ? [236, 224, 194] : e === 4 ? [240, 232, 214] : C.creamCloth;
  const trim = e === 0 ? [166, 84, 64] : e === 1 ? [176, 84, 64] : e === 2 ? [190, 84, 64] : e === 3 ? [84, 118, 162] : e === 4 ? [80, 116, 160] : [188, 80, 64];
  const scale = size / (92 + (f % 2) * 2);
  drawBoat(ctx, 0, 0, scale, {
    hull: shade(hull, (f - 1) * 8),
    sail,
    trim,
    mastShort: e === 0,
    steam: e === 5,
  });
}

// ---------------------------------------------------------------------------
// Town hall
// ---------------------------------------------------------------------------

function townHallModel(prof) {
  const e = prof.era;
  const f = prof.finish;
  const w = [120, 126, 134, 138, 142, 146][e] + (f === 1 ? 2 : 0);
  const d = 50 + Math.min(8, e * 2);
  const h = [62, 68, 76, 84, 90, 94][e];
  const roofH = [44, 44, 44, 44, 42, 38][e];
  const flagX = 2;
  const flagY = e === 0 ? -(h + roofH + 22)
    : e === 1 ? -(h + roofH + 26)
      : e === 2 ? -(h + roofH + 28)
        : e === 3 ? -(h + roofH + 50)
          : e === 4 ? -(h + roofH + 62)
            : -(h + roofH + 78);
  return { w, d, h, roofH, flagX, flagY };
}

function drawTownHall(ctx, prof) {
  const e = prof.era;
  const f = prof.finish;
  const m = townHallModel(prof);
  const roofPal = roofPalette(prof.roofMaterial, e, f, prof.seed);
  const cx = -4;
  // Stone plinth / platform + plaza steps.
  if (e === 0) {
    // Raised timber platform on stone footings.
    fillPoly(ctx, [[cx - m.w / 2 - 14, 4], [cx + m.w / 2 + 14, 1], [cx + m.w / 2 + 22, -12], [cx - m.w / 2 - 6, -10]], [148, 112, 72]);
    line(ctx, cx - m.w / 2 - 14, 4, cx + m.w / 2 + 14, 1, [226, 182, 118], 2.0, 0.8);
    for (const sx of [-56, -24, 12, 48]) {
      fillPoly(ctx, [[cx + sx - 5, 4], [cx + sx - 4, -8], [cx + sx + 4, -8], [cx + sx + 5, 4]], WALLS.stone.mid);
    }
  } else {
    // Broad stone steps and plinth.
    for (let k = 0; k < (e >= 3 ? 3 : 2); k += 1) {
      const sw = m.w * 0.62 + k * 12;
      fillPoly(ctx, [[cx - sw, 3 + k * 3.6], [cx + sw, 3 + k * 3.6], [cx + sw - 3, 6.8 + k * 3.6], [cx - sw + 3, 6.8 + k * 3.6]], k % 2 ? [176, 166, 150] : [208, 196, 174]);
      line(ctx, cx - sw + 2, 3.4 + k * 3.6, cx + sw - 2, 3.4 + k * 3.6, [246, 234, 208], 1.2, 0.55);
    }
    fillPoly(ctx, [[cx - m.w / 2 - 8, 1], [cx + m.w / 2 + 8, 0], [cx + m.w / 2 + 14, -10], [cx - m.w / 2 - 2, -8]], [168, 158, 142]);
    line(ctx, cx - m.w / 2 - 8, 1, cx + m.w / 2 + 8, 0, [228, 216, 192], 1.6, 0.65);
  }
  const baseY = -7;
  const cfg = [
    { mat: 'planks', pal: 'timber', plinth: 0, gable: false },
    { mat: 'plaster', pal: 'plasterWarm', plinth: 12, gable: false },
    { mat: 'plaster', pal: 'plaster', plinth: 9, gable: false },
    { mat: 'stone', pal: 'stoneWarm', plinth: 11, gable: false },
    { mat: f === 2 ? 'brick' : 'stone', pal: f === 2 ? 'brick' : 'stoneCool', plinth: 9, gable: false },
    { mat: f === 2 ? 'stone' : 'brick', pal: f === 2 ? 'stoneCool' : 'brick', plinth: 11, gable: false },
  ][e];
  const mat = cfg.mat;
  const pal = wallPalette(cfg.pal, f);
  const shell = drawBuildingShell(ctx, {
    cx, baseY, w: m.w, h: m.h, d: m.d, mat, pal, plinth: cfg.plinth, plinthMat: 'stone', plinthPal: WALLS.stoneWarm,
    timber: e >= 1 && e <= 3 ? { posts: e === 1 ? [0, 0.25, 0.5, 0.75, 1] : [0, 0.2, 0.4, 0.6, 0.8, 1], beams: [0, e >= 3 ? 0.52 : 0.56, 1], braces: true, symmetric: true, bottom: e === 1 ? 8 : cfg.plinth } : null,
    extraWall: e === 4 || e === 5 ? (c, gg) => {
      const yBand = gg.yT + (gg.yB - gg.yT) * 0.46;
      line(c, gg.xL, yBand, gg.xR, yBand, pal.dark, 2.0, 0.42);
      line(c, gg.xL, yBand - 1.6, gg.xR, yBand - 1.6, pal.hi, 1.4, 0.48);
      for (const qx of [gg.xL + 2, gg.xR - 8]) {
        for (let k = 0; k < 8; k += 1) {
          const qy = gg.yT + 5 + k * 8;
          if (qy > gg.yB - 8) break;
          roundRect(c, qx, qy, k % 2 ? 5.6 : 7, 6.2, 0.8, pal.hi, { alpha: 0.32 });
        }
      }
    } : null,
    gable: false, roofH: m.roofH, ov: 9, roofPal, material: prof.roofMaterial, seed: prof.seed + 5, ridgeFrac: 0.5,
  });
  const g = shell.g;

  // Wall details: windows, door, banners.
  if (e === 0) {
    // Open-front meeting hall with heavy posts.
    drawOpening(ctx, cx, g.yB, 34, 34, { fill: [46, 36, 30], frame: WALLS.darkTimber.dark, glow: [240, 172, 86] });
    drawPost(ctx, g.xL + 12, g.yB, g.yT, 5.2, WALLS.timber);
    drawPost(ctx, g.xR - 12, g.yB, g.yT, 5.2, WALLS.timber);
    drawShield(ctx, g.xL + 32, g.yB - 30, 1.05, [168, 74, 58], C.gold, 0);
    drawShield(ctx, g.xR - 32, g.yB - 30, 1.05, [84, 112, 148], C.gold, 1);
  } else if (e === 1) {
    drawDoor(ctx, cx, g.yB, 30, 36, { style: 'arch', double: true, steps: 0, wood: [116, 78, 54], woodHi: [182, 134, 88], frame: WALLS.darkTimber.dark, lamp: true });
    drawWindow(ctx, cx - 34, g.yB - 34, 12, 15, { style: 'arch', frame: WALLS.darkTimber.dark });
    drawWindow(ctx, cx + 34, g.yB - 34, 12, 15, { style: 'arch', frame: WALLS.darkTimber.dark });
    drawShield(ctx, cx - 50, g.yB - 36, 0.9, [170, 72, 58], C.gold, f);
    drawShield(ctx, cx + 50, g.yB - 36, 0.9, [84, 112, 148], C.gold, f + 1);
  } else {
    // Classical / civic facade: columns portico, door, arched windows, banners.
    const porticoW = e >= 4 ? 64 : 54;
    const colH = e === 2 ? 46 : e === 3 ? 56 : e === 4 ? 66 : 68;
    const colBase = g.yB;
    const entY = colBase - colH;
    const colXs = e === 5 ? [-porticoW / 2 + 4, -porticoW / 6, porticoW / 6, porticoW / 2 - 4]
      : [-porticoW / 2 + 4, -porticoW / 6, porticoW / 6, porticoW / 2 - 4];
    // Central double door under portico.
    drawDoor(ctx, cx, g.yB, e >= 4 ? 28 : 24, e >= 4 ? 40 : 34, {
      style: e === 5 ? 'gate' : 'arch', double: true, steps: 0,
      wood: e === 5 ? [92, 70, 58] : [112, 76, 54], woodHi: e === 5 ? [172, 134, 96] : [184, 138, 92],
      frame: WALLS.darkTimber.dark, archColor: pal.hi,
    });
    // Arched windows on bays outside portico.
    const bayOuter = g.w / 2 - 22;
    for (const sx of [-bayOuter, bayOuter]) {
      drawWindow(ctx, cx + sx, g.yB - 34, 12, 17, { style: 'arch', frame: pal.dark, cool: e === 5 });
      if (e >= 4) drawWindow(ctx, cx + sx, g.yT + 22, 12, 16, { style: 'arch', frame: pal.dark, cool: e === 5 });
    }
    if (e >= 4) {
      // Upper-storey windows above the portico.
      for (const wx of [-22, 0, 22]) drawWindow(ctx, cx + wx, g.yT + 22, 12, 16, { style: 'arch', frame: pal.dark, cool: e === 5 });
    }
    // Columns.
    for (const off of colXs) {
      const x = cx + off;
      roundRect(ctx, x - 3.8, entY, 7.6, colH, 1.2, e === 5 ? WALLS.stone.lit : WALLS.stone.lit, { stroke: pal.dark, sw: 1.1 });
      line(ctx, x - 1.6, entY + 2, x - 1.6, colBase - 2, WALLS.stone.hi, 1.5, 0.8);
      roundRect(ctx, x - 5.6, entY - 3, 11.2, 4.4, 1, WALLS.stone.mid);
      roundRect(ctx, x - 5.6, colBase - 4, 11.2, 4.4, 1, WALLS.stone.mid);
      if (e === 5) {
        // Iron capital detail for industrial classical.
        line(ctx, x - 4.4, entY - 6, x + 4.4, entY - 6, C.gold, 1.6, 0.8);
      }
    }
    // Entablature + pediment.
    fillPoly(ctx, [[cx - porticoW / 2 - 4, entY - 3], [cx + porticoW / 2 + 4, entY - 3], [cx + porticoW / 2 + 2, entY - 13], [cx - porticoW / 2 - 2, entY - 13]], pal.lit);
    line(ctx, cx - porticoW / 2 - 3, entY - 3.4, cx + porticoW / 2 + 3, entY - 3.4, pal.hi, 1.7, 0.7);
    line(ctx, cx - porticoW / 2 - 1, entY - 9, cx + porticoW / 2 + 1, entY - 9, pal.dark, 1.8, 0.38);
    fillPoly(ctx, [[cx - porticoW / 2 - 4, entY - 13], [cx, entY - 29], [cx + porticoW / 2 + 4, entY - 13]], roofPal.main);
    fillPoly(ctx, [[cx - porticoW / 2 - 4, entY - 13], [cx, entY - 29], [cx - 4, entY - 13]], roofPal.hi, 0.55);
    strokePoly(ctx, [[cx - porticoW / 2 - 4, entY - 13], [cx, entY - 29], [cx + porticoW / 2 + 4, entY - 13]], roofPal.deep, 2.8, false, 0.9);
    line(ctx, cx - porticoW / 2 - 2, entY - 12.4, cx + porticoW / 2 + 2, entY - 12.4, pal.hi, 1.6, 0.72);
    ellipse(ctx, cx, entY - 19, 4.0, 4.0, e >= 5 ? C.gold : [206, 170, 104], { stroke: shade(C.gold, -80), sw: 1.2 });
    if (e >= 4) {
      // Hanging banners / lamps flanking the steps.
      for (const sx of [-1, 1]) {
        const bx = cx + sx * (porticoW / 2 + 12);
        fillPoly(ctx, [[bx - 5.5, g.yB - 46], [bx + 5.5, g.yB - 47], [bx + 5.5, g.yB - 20], [bx, g.yB - 25], [bx - 5.5, g.yB - 20]], e >= 5 ? [76, 128, 128] : [156, 72, 64], 0.95);
        line(ctx, bx, g.yB - 43, bx, g.yB - 27, C.gold, 1.6, 0.75);
        line(ctx, bx - 4, g.yB - 37, bx + 4, g.yB - 37, C.gold, 1.4, 0.7);
        // Lamp posts.
        const lx = cx + sx * (m.w / 2 + 4);
        line(ctx, lx, 3, lx, -32, WALLS.iron.dark, 2.8, 0.95);
        ellipse(ctx, lx, -36, 4.6, 5.6, [250, 198, 96], { stroke: WALLS.iron.dark, sw: 1.3 });
        ellipse(ctx, lx - 1, -37.4, 2.4, 3.0, [255, 236, 170], { alpha: 0.85 });
        ellipse(ctx, lx, 2, 10, 3.2, [255, 198, 96], { alpha: 0.2 });
      }
    }
  }

  // Roof crown: cupola / bell tower / clock tower / dome.
  const ridgeY = g.yT - m.roofH;
  const rcx = cx + (m.d * SKX) * 0.5;
  if (e === 0) {
    // Roof vent + carved ridge finial + flag pole.
    line(ctx, rcx, ridgeY - 4, rcx, ridgeY - 16, WALLS.darkTimber.dark, 3.2, 0.95);
    for (const s of [-1, 1]) {
      fillPoly(ctx, [[rcx + s * 2, ridgeY - 12], [rcx + s * 13, ridgeY - 22], [rcx + s * 13, ridgeY - 8]], roofPal.main);
    }
    drawPost(ctx, cx + m.flagX, ridgeY - 6, m.flagY, 3.2, WALLS.darkTimber);
  } else if (e === 1) {
    // Bell-cote: two posts + small thatch roof + bell.
    const b0 = ridgeY - 2;
    for (const s of [-1, 1]) drawPost(ctx, rcx + s * 9, b0, b0 - 18, 3.0, WALLS.darkTimber);
    line(ctx, rcx - 11, b0 - 18, rcx + 11, b0 - 18, WALLS.darkTimber.dark, 3.0, 0.95);
    ellipse(ctx, rcx, b0 - 10, 4.6, 5.6, [206, 166, 92], { stroke: [100, 74, 46], sw: 1.2 });
    fillPoly(ctx, [[rcx - 16, b0 - 18], [rcx, b0 - 32], [rcx + 16, b0 - 18]], roofPal.main);
    fillPoly(ctx, [[rcx - 16, b0 - 18], [rcx, b0 - 32], [rcx - 4, b0 - 18]], roofPal.hi, 0.6);
    strokePoly(ctx, [[rcx - 16, b0 - 18], [rcx, b0 - 32], [rcx + 16, b0 - 18]], roofPal.deep, 2.4, false, 0.9);
    drawPost(ctx, cx + m.flagX, b0 - 20, m.flagY, 3.2, WALLS.darkTimber);
  } else if (e === 2) {
    // Small tiled cupola with bell and finial.
    const b0 = ridgeY + 2;
    const cw = 18;
    fillPoly(ctx, [[rcx - cw / 2, b0], [rcx + cw / 2, b0], [rcx + cw / 2 - 1, b0 - 14], [rcx - cw / 2 + 1, b0 - 14]], pal.lit);
    line(ctx, rcx - cw / 2 + 1, b0 - 14, rcx + cw / 2 - 1, b0 - 14, pal.hi, 1.4, 0.6);
    for (const s of [-1, 1]) drawPost(ctx, rcx + s * (cw / 2 - 1), b0 - 14, b0 - 22, 2.4, WALLS.darkTimber);
    ellipse(ctx, rcx, b0 - 16, 4.2, 5.2, [206, 166, 92], { stroke: [100, 74, 46], sw: 1.1 });
    fillPoly(ctx, [[rcx - cw / 2 - 3, b0 - 21], [rcx, b0 - 36], [rcx + cw / 2 + 3, b0 - 21]], roofPal.main);
    fillPoly(ctx, [[rcx - cw / 2 - 3, b0 - 21], [rcx, b0 - 36], [rcx - 4, b0 - 21]], roofPal.hi, 0.55);
    strokePoly(ctx, [[rcx - cw / 2 - 3, b0 - 21], [rcx, b0 - 36], [rcx + cw / 2 + 3, b0 - 21]], roofPal.deep, 2.4, false, 0.9);
    drawPost(ctx, cx + m.flagX, b0 - 34, m.flagY, 3.0, WALLS.darkTimber);
  } else if (e === 3) {
    // Stone clock/bell tower on ridge.
    const tW = 28;
    const b0 = ridgeY + 8;
    const tTop = b0 - 36;
    fillGrad(ctx, [[rcx - tW / 2, b0], [rcx + tW / 2, b0], [rcx + tW / 2, tTop], [rcx - tW / 2, tTop]], pal.lit, pal.mid, tTop, b0);
    stoneTexture(ctx, [[rcx - tW / 2, b0], [rcx + tW / 2, b0], [rcx + tW / 2, tTop], [rcx - tW / 2, tTop]], rcx - tW / 2, rcx + tW / 2, tTop, b0, pal, { rowH: 8, colW: 12, seed: 61 });
    fillPoly(ctx, [[rcx + tW / 2, b0], [rcx + tW / 2 + 8, b0 - 4], [rcx + tW / 2 + 8, tTop - 4], [rcx + tW / 2, tTop]], pal.shade);
    // Bell arch opening.
    fillPoly(ctx, [[rcx - 7, tTop + 22], [rcx - 7, tTop + 10], [rcx, tTop + 4], [rcx + 7, tTop + 10], [rcx + 7, tTop + 22]], [46, 38, 36]);
    ellipse(ctx, rcx, tTop + 14, 4.2, 5.2, [214, 172, 94], { stroke: [96, 70, 44], sw: 1.1 });
    strokePoly(ctx, [[rcx - 8, tTop + 23], [rcx - 8, tTop + 10], [rcx, tTop + 3], [rcx + 8, tTop + 10], [rcx + 8, tTop + 23]], pal.hi, 1.6, false, 0.6);
    // Pyramid roof.
    fillPoly(ctx, [[rcx - tW / 2 - 4, tTop], [rcx, tTop - 20], [rcx + tW / 2 + 4, tTop]], roofPal.main);
    fillPoly(ctx, [[rcx - tW / 2 - 4, tTop], [rcx, tTop - 20], [rcx - 2, tTop]], roofPal.hi, 0.55);
    strokePoly(ctx, [[rcx - tW / 2 - 4, tTop], [rcx, tTop - 20], [rcx + tW / 2 + 4, tTop]], roofPal.deep, 2.6, false, 0.9);
    drawPost(ctx, cx + m.flagX, tTop - 20, m.flagY, 3.2, WALLS.darkTimber);
  } else if (e === 4) {
    // Grand square clock tower on ridge with slate spire.
    const tW = 32;
    const b0 = ridgeY + 10;
    const tTop = b0 - 46;
    fillGrad(ctx, [[rcx - tW / 2, b0], [rcx + tW / 2, b0], [rcx + tW / 2, tTop], [rcx - tW / 2, tTop]], pal.lit, pal.mid, tTop, b0);
    stoneTexture(ctx, [[rcx - tW / 2, b0], [rcx + tW / 2, b0], [rcx + tW / 2, tTop], [rcx - tW / 2, tTop]], rcx - tW / 2, rcx + tW / 2, tTop, b0, pal, { rowH: 9, colW: 14, seed: 71 });
    fillPoly(ctx, [[rcx + tW / 2, b0], [rcx + tW / 2 + 9, b0 - 4], [rcx + tW / 2 + 9, tTop - 4], [rcx + tW / 2, tTop]], pal.shade);
    // Cornice + clock face.
    line(ctx, rcx - tW / 2 - 2, tTop + 1, rcx + tW / 2 + 2, tTop + 1, pal.hi, 2.0, 0.7);
    line(ctx, rcx - tW / 2, tTop + 12, rcx + tW / 2, tTop + 12, pal.dark, 1.8, 0.42);
    ellipse(ctx, rcx, tTop + 24, 8.6, 8.6, [244, 232, 202], { stroke: [86, 66, 50], sw: 2.0 });
    ellipse(ctx, rcx, tTop + 24, 1.6, 1.6, [70, 52, 42]);
    line(ctx, rcx, tTop + 24, rcx, tTop + 17, [70, 52, 42], 1.6, 0.95);
    line(ctx, rcx, tTop + 24, rcx + 5, tTop + 26.4, [70, 52, 42], 1.6, 0.95);
    for (let k = 0; k < 4; k += 1) {
      const a = (k / 4) * TAU;
      ellipse(ctx, rcx + Math.cos(a) * 6.6, tTop + 24 + Math.sin(a) * 6.6, 0.9, 0.9, [86, 66, 50]);
    }
    // Steep slate spire.
    fillPoly(ctx, [[rcx - tW / 2 - 4, tTop - 2], [rcx + 2, tTop - 30], [rcx + tW / 2 + 4, tTop - 2]], roofPal.main);
    fillPoly(ctx, [[rcx - tW / 2 - 4, tTop - 2], [rcx + 2, tTop - 30], [rcx - 2, tTop - 2]], roofPal.hi, 0.55);
    fillPoly(ctx, [[rcx + tW / 2 + 4, tTop - 2], [rcx + 2, tTop - 30], [rcx + 8, tTop - 2]], roofPal.shade, 0.65);
    strokePoly(ctx, [[rcx - tW / 2 - 4, tTop - 2], [rcx + 2, tTop - 30], [rcx + tW / 2 + 4, tTop - 2]], roofPal.deep, 2.8, false, 0.92);
    line(ctx, rcx - tW / 2 - 3, tTop - 1.4, rcx + tW / 2 + 3, tTop - 1.4, roofPal.deep, 3.0, 0.9);
    ellipse(ctx, rcx + 2, tTop - 30, 3.2, 3.2, C.gold, { stroke: shade(C.gold, -70), sw: 1 });
    drawPost(ctx, cx + m.flagX, tTop - 30, m.flagY, 3.2, WALLS.darkTimber);
  } else {
    // Industrial-era city hall: ribbed verdigris dome, drum with arched windows, lantern + finial.
    const drumW = 46;
    const b0 = ridgeY + 10;
    const drumTop = b0 - 24;
    // Drum with arched windows.
    fillGrad(ctx, [[rcx - drumW / 2, b0], [rcx + drumW / 2, b0], [rcx + drumW / 2, drumTop], [rcx - drumW / 2, drumTop]], pal.lit, pal.mid, drumTop, b0);
    stoneTexture(ctx, [[rcx - drumW / 2, b0], [rcx + drumW / 2, b0], [rcx + drumW / 2, drumTop], [rcx - drumW / 2, drumTop]], rcx - drumW / 2, rcx + drumW / 2, drumTop, b0, pal, { rowH: 8, colW: 13, seed: 91 });
    fillPoly(ctx, [[rcx + drumW / 2, b0], [rcx + drumW / 2 + 8, b0 - 4], [rcx + drumW / 2 + 8, drumTop - 4], [rcx + drumW / 2, drumTop]], pal.shade);
    for (const wx of [-14, 0, 14]) drawWindow(ctx, rcx + wx, drumTop + 12, 9, 14, { style: 'arch', frame: pal.dark, cool: true });
    line(ctx, rcx - drumW / 2 - 2, drumTop + 1, rcx + drumW / 2 + 2, drumTop + 1, pal.hi, 2.0, 0.75);
    line(ctx, rcx - drumW / 2 - 1, drumTop + 2.4, rcx + drumW / 2 + 1, drumTop + 2.4, pal.dark, 2.0, 0.5);
    // Copper dome (ribbed, verdigris).
    const domeW = drumW / 2 + 4;
    const domeH = 26;
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(rcx - domeW, drumTop);
    ctx.bezierCurveTo(rcx - domeW, drumTop - domeH * 0.9, rcx - domeW * 0.5, drumTop - domeH, rcx, drumTop - domeH);
    ctx.bezierCurveTo(rcx + domeW * 0.5, drumTop - domeH, rcx + domeW, drumTop - domeH * 0.9, rcx + domeW, drumTop);
    ctx.closePath();
    const dg = ctx.createLinearGradient(rcx - domeW, drumTop - domeH, rcx + domeW, drumTop);
    dg.addColorStop(0, css(roofPal.hi));
    dg.addColorStop(0.45, css(roofPal.main));
    dg.addColorStop(1, css(roofPal.deep));
    ctx.fillStyle = dg;
    ctx.fill();
    ctx.strokeStyle = css(roofPal.deep, 0.9);
    ctx.lineWidth = 2.6;
    ctx.stroke();
    ctx.clip();
    // Vertical ribs.
    for (let k = -3; k <= 3; k += 1) {
      const rx = rcx + k * (domeW / 3.6);
      ctx.beginPath();
      ctx.moveTo(rx, drumTop + 2);
      ctx.quadraticCurveTo(rx * 0.86 + rcx * 0.14, drumTop - domeH * 0.7, rcx, drumTop - domeH + 1);
      ctx.strokeStyle = css(k < 0 ? roofPal.hi : roofPal.deep, k === 0 ? 0.5 : 0.35);
      ctx.lineWidth = 1.6;
      ctx.stroke();
    }
    // Horizontal band + rivets.
    ctx.beginPath();
    ctx.moveTo(rcx - domeW, drumTop - 3);
    ctx.quadraticCurveTo(rcx, drumTop + 3, rcx + domeW, drumTop - 3);
    ctx.strokeStyle = css(roofPal.deep, 0.6);
    ctx.lineWidth = 2.2;
    ctx.stroke();
    ctx.restore();
    // Lantern on top of dome.
    const lY = drumTop - domeH;
    roundRect(ctx, rcx - 7, lY - 12, 14, 13, 2, [134, 176, 182], { stroke: WALLS.iron.dark, sw: 1.6 });
    line(ctx, rcx - 2.4, lY - 11, rcx - 2.4, lY, WALLS.iron.dark, 1.3, 0.8);
    line(ctx, rcx + 2.4, lY - 11, rcx + 2.4, lY, WALLS.iron.dark, 1.3, 0.8);
    fillPoly(ctx, [[rcx - 10, lY - 12], [rcx, lY - 23], [rcx + 10, lY - 12]], roofPal.deep);
    line(ctx, rcx - 9, lY - 12.4, rcx + 9, lY - 12.4, roofPal.hi, 1.4, 0.6);
    ellipse(ctx, rcx, lY - 24, 3.2, 3.2, C.gold, { stroke: shade(C.gold, -70), sw: 1 });
    drawPost(ctx, cx + m.flagX, lY - 23, m.flagY, 3.2, WALLS.darkTimber);
  }

  // Foreground civic dressing: planters & lanterns for late eras.
  if (e >= 2) {
    for (const s of [-1, 1]) {
      const fx = cx + s * (m.w / 2 - 6);
      roundRect(ctx, fx - 5.5, -9, 11, 9.4, 1.4, WALLS.stone.mid, { stroke: WALLS.stone.dark, sw: 1 });
      ellipse(ctx, fx, -14.5, 7.6, 6.2, C.leaf);
      ellipse(ctx, fx - 1.6, -16.6, 4.6, 3.8, C.leafLight);
      ellipse(ctx, fx + 2.2, -15, 2.0, 2.0, [226, 116, 96]);
      if (e >= 3) {
        const lx = cx + s * (m.w / 2 + 12);
        line(ctx, lx, 4, lx, -30, WALLS.iron.dark, 2.6, 0.95);
        ellipse(ctx, lx, -34, 4.2, 5.2, [250, 198, 96], { stroke: WALLS.iron.dark, sw: 1.2 });
        ellipse(ctx, lx - 1, -35.4, 2.2, 2.8, [255, 236, 170], { alpha: 0.85 });
      }
    }
  }
}

function townHallLocalAnchors(prof) {
  const m = townHallModel(prof);
  return { flag: { x: m.flagX + 1, y: m.flagY - 1 }, smoke: null };
}

// ---------------------------------------------------------------------------
// Castle / fortress
// ---------------------------------------------------------------------------

function castleModel(prof) {
  const e = prof.era;
  const f = prof.finish;
  // Gate tower (era 0) and keep / signal tower (era 1-5) centers are shared
  // with the pole drawing so the flag anchor is the drawn pole tip.
  const keepCx = e === 0 ? 2 : 8;
  const poleOffset = e === 0 ? 2 : 9 + (f === 2 ? 1 : 0);
  const flagX = keepCx + poleOffset;
  const flagY = [-152, -172, -190, -198, -214, -222][e];
  return { keepCx, flagX, flagY };
}

function drawCurtain(ctx, x0, x1, baseY, h, mat, pal, opt = {}) {
  const topY = baseY - h;
  const front = [[x0, baseY], [x1, baseY], [x1, topY], [x0, topY]];
  fillGrad(ctx, front, pal.lit, pal.mid, topY, baseY);
  if (mat === 'brick') brickTexture(ctx, front, x0, x1, topY, baseY, pal, { rowH: 7, colW: 13, seed: opt.seed || 5 });
  else stoneTexture(ctx, front, x0, x1, topY, baseY, pal, { rowH: 11, colW: 17, seed: opt.seed || 5 });
  // Right return side.
  if (opt.sideW) {
    const sw = opt.sideW;
    const side = [[x1, baseY], [x1 + sw, baseY - sw * 0.36], [x1 + sw, topY - sw * 0.36], [x1, topY]];
    fillGrad(ctx, side, pal.mid, pal.shade, topY, baseY);
    if (mat === 'brick') brickTexture(ctx, side, x1, x1 + sw, topY, baseY, pal, { side: true, dx: sw, dy: sw * 0.36, rowH: 7, colW: 12, seed: (opt.seed || 5) + 1, alpha: 0.42 });
    else stoneTexture(ctx, side, x1, x1 + sw, topY, baseY, pal, { side: true, dx: sw, dy: sw * 0.36, rowH: 10, colW: 15, seed: (opt.seed || 5) + 1, alpha: 0.45 });
    line(ctx, x1, topY, x1 + sw, topY - sw * 0.36, pal.dark, 1.6, 0.6);
  }
  // Vertical buttresses.
  if (opt.buttresses) {
    for (let k = 1; k < opt.buttresses; k += 1) {
      const bx = x0 + ((x1 - x0) * k) / opt.buttresses;
      fillPoly(ctx, [[bx - 5, baseY], [bx + 5, baseY], [bx + 3.4, topY + 12], [bx - 3.4, topY + 12]], pal.lit, 0.7);
      line(ctx, bx + 4, baseY, bx + 2.8, topY + 12, pal.shade, 1.8, 0.7);
      line(ctx, bx - 4, baseY, bx - 2.8, topY + 12, pal.hi, 1.2, 0.45);
    }
  }
  // String course / machicolation row.
  line(ctx, x0, topY + 16, x1, topY + 16, pal.dark, 2.0, 0.42);
  line(ctx, x0, topY + 14.4, x1, topY + 15.4, pal.hi, 1.4, 0.45);
  if (opt.machicolation) {
    const n = Math.max(4, Math.round((x1 - x0) / 14));
    for (let k = 0; k < n; k += 1) {
      const mx = x0 + ((k + 0.5) * (x1 - x0)) / n;
      fillPoly(ctx, [[mx - 4.4, topY + 16], [mx + 4.4, topY + 16], [mx + 3.4, topY + 24], [mx - 3.4, topY + 24]], pal.shade, 0.8);
      line(ctx, mx - 3.4, topY + 17, mx - 3.4, topY + 24, pal.hi, 1.0, 0.35);
      line(ctx, mx + 3.4, topY + 17, mx + 3.4, topY + 24, pal.dark, 1.1, 0.55);
    }
  }
  // Parapet + crenellations.
  drawBattlement(ctx, x0, x1, topY, opt.merlonW || 7.5, opt.merlonH || 13, opt.litColor || pal.lit, pal.hi, pal.dark);
  // Small arrow slits across curtain unless hidden by gatehouse.
  const slits = opt.slits ?? 4;
  for (let k = 0; k < slits; k += 1) {
    const sx = x0 + ((k + 0.5) * (x1 - x0)) / slits;
    if (opt.gateGap && Math.abs(sx - opt.gateGap) < (opt.gateWidth || 30)) continue;
    roundRect(ctx, sx - 2.2, topY + 28, 4.4, 13, 2, [48, 52, 64]);
    line(ctx, sx, topY + 29, sx, topY + 39, pal.hi, 1.0, 0.4);
  }
  return { topY };
}

function drawFortTower(ctx, cx, baseY, w, h, mat, pal, roofPal, roofMat, opt = {}) {
  const shaft = drawRobustTower(ctx, cx, baseY, w, h, mat, pal, {});
  if (opt.plinth) {
    drawPlinth(ctx, wallGeom(cx, baseY, w, opt.plinth, w * 0.6), 'stone', opt.plinthPal || WALLS.stoneCool, opt.plinth, { widen: 5 });
  }
  // Windows/slits.
  const slitCount = opt.slits ?? (h > 100 ? 3 : 2);
  for (let k = 0; k < slitCount; k += 1) {
    const sy = baseY - h * (0.24 + (k * 0.6) / Math.max(1, slitCount - 1 || 1));
    if (k === 0 && opt.door) continue;
    drawWindow(ctx, cx - w * 0.04, sy, 7.5, 14, { style: opt.windowStyle || 'slit', frame: pal.dark, cool: opt.cool });
    if (k % 2 === 1) drawWindow(ctx, cx + w * 0.26, sy - 2, 6, 11, { style: 'slit', frame: pal.dark });
  }
  if (opt.door) {
    drawDoor(ctx, cx, baseY, 13, 20, { style: 'arch', wood: opt.doorWood || [108, 76, 54], woodHi: [174, 130, 86], frame: pal.dark, lintel: pal.hi });
  }
  // Iron bands for industrial towers.
  if (opt.ironBands) {
    for (const frac of [0.3, 0.62]) {
      const y = baseY - h * frac;
      line(ctx, cx - w / 2 - 1, y, cx + w / 2 + 1, y, WALLS.iron.dark, 3.0, 0.9);
      line(ctx, cx - w / 2 - 1, y - 1, cx + w / 2 + 1, y - 1, C.ironLight, 0.9, 0.5);
      for (const rx of [-w * 0.36, -w * 0.12, w * 0.12, w * 0.36]) ellipse(ctx, cx + rx, y, 1.4, 1.4, C.ironLight, { alpha: 0.75 });
    }
  }
  let topY = baseY - h;
  if (opt.crenel) {
    drawCrenelTowerTop(ctx, cx, topY + 2, w + 4, pal, {});
    topY -= 12;
  }
  if (opt.hasCone) {
    const halfW = (opt.coneWide ? w / 2 + (opt.coneOver || 9) : w / 2 + (opt.coneOver || 7));
    const cone = coneRoof(ctx, cx, topY + (opt.crenel ? 1 : 2), halfW, opt.coneH || 32, roofPal, roofMat, { seed: (opt.seed || 1) + 3, finial: 2.8 });
    return { apex: cone.apex, topY: cone.apex[1] };
  }
  if (opt.merlons) {
    drawBattlement(ctx, cx - w / 2 - 2, cx + w / 2 + 2, topY + 1, 7, 12, pal.lit, pal.hi, pal.dark);
  }
  return { apex: [cx, topY], topY };
}

function drawPortcullisGate(ctx, cx, baseY, w, h, opt = {}) {
  const frame = opt.frame || WALLS.stone.dark;
  const arch = [[cx - w / 2 - 3, baseY], [cx - w / 2 - 3, baseY - h * 0.52], [cx, baseY - h - 3], [cx + w / 2 + 3, baseY - h * 0.52], [cx + w / 2 + 3, baseY]];
  fillPoly(ctx, arch, frame);
  const inner = [[cx - w / 2, baseY], [cx - w / 2, baseY - h * 0.52], [cx, baseY - h], [cx + w / 2, baseY - h * 0.52], [cx + w / 2, baseY]];
  fillGrad(ctx, inner, [58, 44, 40], [30, 26, 30], baseY - h, baseY);
  clipToPoly(ctx, inner, () => {
    if (opt.glow !== false) {
      const g = ctx.createRadialGradient(cx, baseY - h * 0.35, 1, cx, baseY - h * 0.35, w * 0.8);
      g.addColorStop(0, opt.cool ? 'rgba(150,208,222,0.36)' : 'rgba(250,176,86,0.62)');
      g.addColorStop(1, 'rgba(250,176,86,0)');
      ctx.fillStyle = g;
      ctx.fillRect(cx - w / 2, baseY - h, w, h);
    }
    // Portcullis bars.
    const iron = opt.iron || WALLS.iron;
    const bars = Math.max(4, Math.round(w / 5.5));
    for (let k = 0; k <= bars; k += 1) {
      const bx = cx - w / 2 + (k * w) / bars;
      const top = baseY - h * 0.52 - Math.max(0, 1 - Math.abs((k / bars) - 0.5) * 2) * h * 0.44;
      line(ctx, bx, top, bx, baseY, iron.dark, 2.2, 0.95);
      line(ctx, bx - 0.7, top, bx - 0.7, baseY, iron.hi, 0.8, 0.5);
    }
    for (const frac of [0.28, 0.6]) {
      line(ctx, cx - w / 2, baseY - h * frac, cx + w / 2, baseY - h * frac, iron.dark, 2.0, 0.9);
      line(ctx, cx - w / 2, baseY - h * frac - 0.7, cx + w / 2, baseY - h * frac - 0.7, iron.hi, 0.7, 0.45);
    }
  });
  // Stone arch voussoirs.
  const arcPts = [];
  const segs = 7;
  for (let k = 0; k <= segs; k += 1) {
    const t = k / segs;
    const a = Math.PI * (1 - t);
    arcPts.push([cx + Math.cos(a) * (w / 2 + 3), baseY - h * 0.52 - Math.sin(a) * (h * 0.48 + 3)]);
  }
  strokePoly(ctx, arcPts, opt.stone || WALLS.stone.lit, 2.2, false, 0.75);
  if (opt.steps) {
    for (let k = 0; k < opt.steps; k += 1) {
      const sw = w + 12 + k * 8;
      fillPoly(ctx, [[cx - sw, baseY + 1 + k * 3.4], [cx + sw, baseY + 1 + k * 3.4], [cx + sw - 2, baseY + 4.4 + k * 3.4], [cx - sw + 2, baseY + 4.4 + k * 3.4]], k % 2 ? [168, 160, 146] : [204, 194, 172]);
      line(ctx, cx - sw + 2, baseY + 1.4 + k * 3.4, cx + sw - 2, baseY + 1.4 + k * 3.4, [244, 232, 206], 1.1, 0.55);
    }
  }
}

function drawCastle(ctx, prof) {
  const e = prof.era;
  const f = prof.finish;
  const m = castleModel(prof);
  const roofMat = prof.roofMaterial;
  const roofPal = roofPalette(roofMat, e, f, prof.seed);
  const stoneWarm = wallPalette('stoneWarm', f);
  const stoneCool = wallPalette('stoneCool', f);
  const stone = wallPalette('stone', f);
  const brick = wallPalette(f === 2 ? 'brickDark' : 'brick', f);
  const timber = WALLS.timber;
  const dark = WALLS.darkTimber;

  if (e === 0) {
    // Hillfort: earthen mound, timber palisade ring, thatched gate tower and corner posts.
    // Earthen mound.
    const mound = [[-108, 12], [108, 10], [96, -6], [64, -16], [-64, -16], [-96, -4]];
    fillGrad(ctx, mound, [146, 132, 92], [104, 98, 70], -16, 12);
    fillPoly(ctx, [[-108, 12], [-64, 12], [-58, 4], [-96, 0]], [118, 102, 74], 0.8);
    line(ctx, -86, -12, 88, -13, [188, 172, 118], 2.2, 0.55);
    // Rear palisade.
    for (let x = -82; x <= 86; x += 8.2) {
      const top = -74 - Math.round(Math.sin(x * 0.3) * 3);
      line(ctx, x, -10, x, top, LOGS[(Math.round(x) + 100) % LOGS.length].map((v) => v - 38), 6.2, 0.95);
      line(ctx, x - 1.6, -10, x - 1.6, top + 4, [150, 112, 76], 1.4, 0.55);
      fillPoly(ctx, [[x - 3.4, top + 1], [x, top - 5], [x + 3.4, top + 1]], LOGS[(Math.round(x) + 101) % LOGS.length].map((v) => v - 20));
    }
    // Front palisade (lower in front of gatehouse).
    for (let x = -96; x <= 96; x += 8.6) {
      if (Math.abs(x - 2) < 26) continue;
      const top = -58 - Math.round(Math.cos(x * 0.24) * 3);
      line(ctx, x, 2, x, top, LOGS[(Math.round(x) + 200) % LOGS.length], 7.2, 0.96);
      line(ctx, x - 1.8, 2, x - 1.8, top + 4, [224, 178, 118], 1.5, 0.6);
      fillPoly(ctx, [[x - 4.1, top + 1], [x, top - 6], [x + 4.1, top + 1]], LOGS[(Math.round(x) + 201) % LOGS.length].map((v) => v + 14));
    }
    line(ctx, -96, -30, -28, -32, dark.dark, 4.2, 0.92);
    line(ctx, 30, -32, 97, -30, dark.dark, 4.2, 0.92);
    line(ctx, -96, -31.4, -28, -33.4, timber.hi, 1.2, 0.5);
    // Corner watch posts.
    for (const [tx, th] of [[-82, 86], [86, 80]]) {
      ellipse(ctx, tx, 1, 28, 6, [36, 32, 28], { alpha: 0.26 });
      for (const s of [-1, 1]) line(ctx, tx + s * 11, 0, tx + s * 6, -th, timber.dark, 4.0, 0.96);
      line(ctx, tx - 10, -24, tx + 10, -28, dark.dark, 3.2, 0.9);
      line(ctx, tx - 10, -48, tx + 10, -52, dark.dark, 3.2, 0.9);
      fillPoly(ctx, [[tx - 14, -th + 2], [tx + 12, -th], [tx + 10, -th - 7], [tx - 12, -th - 5]], timber.mid);
      coneRoof(ctx, tx, -th - 5, 15, 22, roofPal, 'thatch', { seed: prof.seed + Math.round(tx), finial: 2.2 });
      line(ctx, tx, -th - 26, tx, -th - 36, dark.dark, 2.4, 0.9);
    }
    // Central gate tower.
    const gw = 64;
    const gh = 104;
    const gx = m.keepCx;
    const g = wallGeom(gx, 2, gw, gh, 34);
    fillGrad(ctx, g.front, timber.lit, timber.mid, g.yT, g.yB);
    fillGrad(ctx, g.side, timber.mid, timber.shade, g.yT, g.yB);
    // Vertical log texture on tower front.
    clipToPoly(ctx, g.front, () => {
      for (let x = g.xL + 3; x < g.xR; x += 7.4) {
        line(ctx, x, g.yB, x, g.yT, dark.dark, 1.8, 0.55);
        line(ctx, x - 1.4, g.yB, x - 1.4, g.yT, timber.hi, 1.0, 0.32);
      }
    });
    clipToPoly(ctx, g.side, () => {
      for (let k = 0; k < 5; k += 1) line(ctx, g.xR + k * 2.6, g.yB - k, g.xR + k * 2.6, g.yT - k, dark.dark, 1.6, 0.55);
    });
    // Binding beams.
    for (const yy of [-30, -82]) {
      line(ctx, g.xL - 2, yy, g.xR + 1, yy - 1, dark.dark, 5.0, 0.95);
      line(ctx, g.xL - 2, yy - 1.4, g.xR + 1, yy - 2.4, timber.hi, 1.2, 0.55);
      line(ctx, g.xR, yy, g.xR + g.sideDx, yy - g.sideDy, dark.dark, 4.2, 0.9);
    }
    hipRoof(ctx, g, 30, 8, roofPal, 'thatch', { seed: prof.seed + 7, ridgeFrac: 0.4 });
    // Gate opening.
    drawOpening(ctx, gx, 3, 30, 50, { fill: [40, 32, 30], frame: dark.dark, glow: [244, 168, 82], beam: timber.hi });
    // Crisscross portcullis logs.
    for (let k = 0; k < 3; k += 1) {
      line(ctx, gx - 13, 0 - k * 12 - 4, gx + 13, -12 - k * 12 - 4, dark.dark, 2.8, 0.85);
    }
    drawShield(ctx, gx - 24, -44, 0.95, [168, 74, 58], C.gold, 0);
    drawShield(ctx, gx + 24, -45, 0.95, [84, 112, 148], C.gold, 1);
    // Flag pole.
    flagpole(ctx, m.flagX, -gh - 28, m.flagY, dark.dark);
    return;
  }

  // Era 1-5: stone / brick castle.
  const prefixBase = e === 1 ? -14 : e === 2 ? -22 : e === 3 ? -24 : -26;
  // Foundation mound/plinth.
  const moundCol = e === 1 ? [[-106, 12], [110, 10], [96, -8], [56, -16], [-58, -16], [-94, -4]] : null;
  if (moundCol) {
    fillGrad(ctx, moundCol, [132, 142, 92], [96, 104, 72], -16, 12);
    fillPoly(ctx, [[-104, 12], [-60, 12], [-52, 2], [-92, -2]], [112, 100, 72], 0.7);
  } else {
    ellipse(ctx, 2, 6, 112, 16, [40, 42, 38], { alpha: 0.18 });
  }

  const matBase = e === 1 ? 'stone' : e === 2 ? 'stone' : e === 3 ? 'stone' : e === 4 ? (f === 2 ? 'brick' : 'stone') : 'stone';
  const palBase = e === 1 ? stoneWarm : e === 2 ? stone : e === 3 ? stoneCool : e === 4 ? (f === 2 ? brick : stoneWarm) : stoneCool;
  const matUpper = e === 5 ? (f === 2 ? 'stone' : 'brick') : matBase;
  const palUpper = e === 5 ? (f === 2 ? stoneWarm : brick) : palBase;
  const keepCx = m.keepCx;

  // ---- Rear towers & keep ----
  if (e === 1) {
    // Motte keep.
    const keep = drawBuildingShell(ctx, {
      cx: keepCx, baseY: prefixBase, w: 82, h: 94, d: 44, mat: 'stone', pal: stoneWarm, plinth: 0,
      gable: false, roofH: 36, ov: 8, roofPal, material: roofMat, seed: prof.seed + 11, ridgeFrac: 0.42,
    });
    const kg = keep.g;
    drawWindow(ctx, kg.cx - 16, kg.yT + 30, 10, 15, { style: 'arch', frame: stoneWarm.dark });
    drawWindow(ctx, kg.cx + 16, kg.yT + 30, 10, 15, { style: 'arch', frame: stoneWarm.dark });
    drawWindow(ctx, kg.cx, kg.yB - 44, 10, 15, { style: 'slit', frame: stoneWarm.dark });
    flagpole(ctx, m.flagX, kg.yT - 36, m.flagY, dark.dark);
  } else if (e === 2) {
    // Keep + rear right tower.
    drawFortTower(ctx, 48, -18, 34, 108, 'stone', stone, roofPal, roofMat, { crenel: true, hasCone: true, coneH: 28, seed: prof.seed + 21, slits: 2 });
    const keep = drawBuildingShell(ctx, {
      cx: keepCx, baseY: -20, w: 82, h: 100, d: 46, mat: 'stone', pal: stone, plinth: 0,
      gable: false, roofH: 40, ov: 8, roofPal, material: roofMat, seed: prof.seed + 22, ridgeFrac: 0.42,
    });
    const kg = keep.g;
    for (const wx of [-18, 16]) drawWindow(ctx, kg.cx + wx, kg.yT + 32, 10, 16, { style: 'arch', frame: stone.dark });
    drawShield(ctx, kg.cx, kg.yB - 58, 0.9, [168, 74, 58], C.gold, f);
    flagpole(ctx, m.flagX, kg.yT - 40, m.flagY, dark.dark);
  } else if (e === 3) {
    // Rear left tower, tall right tower, keep.
    drawFortTower(ctx, -48, -16, 34, 102, 'stone', stoneCool, roofPal, roofMat, { crenel: true, hasCone: true, coneH: 28, seed: prof.seed + 31, slits: 2 });
    drawFortTower(ctx, 56, -18, 36, 124, 'stone', stoneCool, roofPal, roofMat, { crenel: true, hasCone: true, coneH: 32, seed: prof.seed + 32, slits: 3 });
    const keep = drawBuildingShell(ctx, {
      cx: keepCx, baseY: -22, w: 86, h: 106, d: 48, mat: 'stone', pal: stoneCool, plinth: 0,
      gable: false, roofH: 42, ov: 8, roofPal, material: roofMat, seed: prof.seed + 33, ridgeFrac: 0.42,
    });
    const kg = keep.g;
    for (const wx of [-20, 0, 20]) drawWindow(ctx, kg.cx + wx, kg.yT + 32, 10, 16, { style: 'arch', frame: stoneCool.dark });
    drawWindow(ctx, kg.cx, kg.yB - 72, 9, 15, { style: 'slit', frame: stoneCool.dark });
    drawShield(ctx, kg.cx, kg.yB - 50, 0.9, [156, 72, 62], C.gold, f);
    flagpole(ctx, m.flagX, kg.yT - 42, m.flagY, dark.dark);
  } else if (e === 4) {
    // Grand castle: four tall towers + high keep.
    drawFortTower(ctx, -52, -18, 36, 112, matBase, palBase, roofPal, roofMat, { crenel: true, hasCone: true, coneH: 32, seed: prof.seed + 41, slits: 3 });
    drawFortTower(ctx, 54, -22, 38, 136, matBase, palBase, roofPal, roofMat, { crenel: true, hasCone: true, coneH: 36, seed: prof.seed + 42, slits: 3, plinth: 0 });
    const keep = drawBuildingShell(ctx, {
      cx: keepCx, baseY: -24, w: 86, h: 112, d: 50, mat: matBase, pal: palBase, plinth: 0,
      gable: false, roofH: 46, ov: 8, roofPal, material: roofMat, seed: prof.seed + 43, ridgeFrac: 0.42,
    });
    const kg = keep.g;
    for (const wx of [-22, 0, 22]) {
      drawWindow(ctx, kg.cx + wx, kg.yT + 34, 11, 18, { style: 'arch', frame: palBase.dark });
      drawWindow(ctx, kg.cx + wx, kg.yB - 40, 10, 16, { style: 'arch', frame: palBase.dark });
    }
    drawShield(ctx, kg.cx, kg.yB - 66, 0.95, [150, 72, 64], C.gold, f);
    drawChimney(ctx, kg.xR - 18, kg.yT - 46, kg.yT - 22, 10, 'stone', stoneCool);
    flagpole(ctx, m.flagX, kg.yT - 46, m.flagY, dark.dark);
  } else {
    // Industrial citadel: keep with central signal/clock tower + glazed lantern.
    drawFortTower(ctx, -50, -18, 34, 108, 'stone', stoneCool, roofPal, roofMat, { crenel: true, hasCone: true, coneH: 30, seed: prof.seed + 51, slits: 2, ironBands: true });
    drawFortTower(ctx, 56, -22, 38, 130, 'brick', brick, roofPal, roofMat, { crenel: true, hasCone: true, coneH: 34, seed: prof.seed + 52, slits: 3, ironBands: true });
    const keep = drawBuildingShell(ctx, {
      cx: keepCx, baseY: -24, w: 86, h: 100, d: 48, mat: 'brick', pal: brick, plinth: 0,
      gable: false, roofH: 32, ov: 8, roofPal, material: roofMat, seed: prof.seed + 53, ridgeFrac: 0.42,
    });
    const kg = keep.g;
    for (const wx of [-22, 0, 22]) drawWindow(ctx, kg.cx + wx, kg.yT + 26, 11, 16, { style: 'industrial', frame: WALLS.iron.dark, cool: true });
    for (const wx of [-20, 20]) drawWindow(ctx, kg.cx + wx, kg.yB - 40, 10, 15, { style: 'arch', frame: brick.dark });
    // Signal tower rising from keep roof.
    const tW = 30;
    const tBase = kg.yT - 10;
    const tTop = tBase - 42;
    const tcx = kg.cx + 2;
    fillGrad(ctx, [[tcx - tW / 2, tBase], [tcx + tW / 2, tBase], [tcx + tW / 2, tTop], [tcx - tW / 2, tTop]], stoneCool.lit, stoneCool.mid, tTop, tBase);
    stoneTexture(ctx, [[tcx - tW / 2, tBase], [tcx + tW / 2, tBase], [tcx + tW / 2, tTop], [tcx - tW / 2, tTop]], tcx - tW / 2, tcx + tW / 2, tTop, tBase, stoneCool, { rowH: 8, colW: 13, seed: 57 });
    fillPoly(ctx, [[tcx + tW / 2, tBase], [tcx + tW / 2 + 8, tBase - 4], [tcx + tW / 2 + 8, tTop - 4], [tcx + tW / 2, tTop]], stoneCool.shade);
    line(ctx, tcx - tW / 2, tTop + 11, tcx + tW / 2, tTop + 11, WALLS.iron.dark, 2.0, 0.7);
    line(ctx, tcx - tW / 2 - 2, tTop + 1, tcx + tW / 2 + 2, tTop + 1, stoneCool.hi, 2.0, 0.75);
    // Clock face.
    ellipse(ctx, tcx, tTop + 23, 9.2, 9.2, [244, 232, 202], { stroke: WALLS.iron.dark, sw: 2.2 });
    ellipse(ctx, tcx, tTop + 23, 1.6, 1.6, [70, 52, 42]);
    line(ctx, tcx, tTop + 23, tcx, tTop + 15.6, [70, 52, 42], 1.7, 0.95);
    line(ctx, tcx, tTop + 23, tcx + 5.4, tTop + 25.4, [70, 52, 42], 1.7, 0.95);
    for (let k = 0; k < 4; k += 1) {
      const a = (k / 4) * TAU;
      ellipse(ctx, tcx + Math.cos(a) * 7, tTop + 23 + Math.sin(a) * 7, 0.95, 0.95, WALLS.iron.dark);
    }
    // Glazed lantern + metal spire.
    const lY = tTop - 2;
    fillGrad(ctx, [[tcx - 9, lY], [tcx + 9, lY], [tcx + 9, lY - 12], [tcx - 9, lY - 12]], [188, 222, 226], [110, 152, 166], lY - 12, lY);
    for (const bx of [-9, -3, 3, 9]) line(ctx, tcx + bx, lY, tcx + bx, lY - 12, WALLS.iron.dark, 1.7, 0.85);
    line(ctx, tcx - 10, lY, tcx + 10, lY, WALLS.iron.dark, 2.4, 0.9);
    line(ctx, tcx - 10, lY - 12, tcx + 10, lY - 12, WALLS.iron.dark, 2.4, 0.9);
    const cone = coneRoof(ctx, tcx, lY - 12, 13, 24, roofPal, roofMat, { seed: prof.seed + 58, finial: 2.6 });
    flagpole(ctx, m.flagX, cone.apex[1], m.flagY, dark.dark);
    drawChimney(ctx, kg.xL + 14, kg.yT - 44, kg.yT - 10, 11, 'brick', WALLS.brickDark, { extraCap: true });
  }

  // ---- Curtain wall ----
  const wallBase = e === 1 ? -4 : -6;
  const wallH = e === 1 ? 42 : e === 2 ? 54 : e === 3 ? 60 : e === 4 ? 66 : 64;
  const wallX0 = e === 1 ? -84 : -94;
  const wallX1 = e === 1 ? 88 : 94;
  // Wall connects towers; front y=wallBase.
  const wall = drawCurtain(ctx, wallX0, wallX1, wallBase, wallH, matUpper, palUpper, {
    sideW: e === 1 ? 16 : 20,
    merlonW: e >= 4 ? 8 : 7.2,
    merlonH: e >= 4 ? 14 : 12,
    machicolation: e >= 3,
    buttresses: e === 5 ? 5 : 0,
    slits: e === 1 ? 3 : e === 2 ? 3 : 4,
    gateGap: e === 1 ? -4 : 0,
    gateWidth: e === 1 ? 22 : 30,
    seed: prof.seed + 70,
    litColor: matUpper === 'brick' ? palUpper.lit : palUpper.lit,
  });
  // Courtyard paving strip behind the wall (visible through gate? hint above wall? keep simple: gate path below).
  // ---- Front towers ----
  if (e === 1) {
    drawFortTower(ctx, -72, 2, 36, 74, 'stone', stoneWarm, roofPal, roofMat, { crenel: true, hasCone: true, coneH: 26, seed: prof.seed + 81, slits: 2, plinth: 8 });
    drawFortTower(ctx, 76, 2, 34, 68, 'stone', stoneWarm, roofPal, roofMat, { crenel: true, hasCone: true, coneH: 24, seed: prof.seed + 82, slits: 2, plinth: 8 });
  } else if (e === 2) {
    drawFortTower(ctx, -77, 2, 42, 86, 'stone', stone, roofPal, roofMat, { crenel: true, hasCone: true, coneH: 28, seed: prof.seed + 83, slits: 2, plinth: 9 });
    drawFortTower(ctx, 84, 2, 40, 82, 'stone', stone, roofPal, roofMat, { crenel: true, hasCone: true, coneH: 27, seed: prof.seed + 84, slits: 2, plinth: 9 });
  } else if (e === 3) {
    drawFortTower(ctx, -80, 3, 43, 96, 'stone', stoneCool, roofPal, roofMat, { crenel: true, hasCone: true, coneH: 32, seed: prof.seed + 85, slits: 3, plinth: 10 });
    drawFortTower(ctx, 88, 3, 42, 92, 'stone', stoneCool, roofPal, roofMat, { crenel: true, hasCone: true, coneH: 31, seed: prof.seed + 86, slits: 3, plinth: 10 });
  } else if (e === 4) {
    drawFortTower(ctx, -80, 3, 45, 102, matBase, palBase, roofPal, roofMat, { crenel: true, hasCone: true, coneH: 36, seed: prof.seed + 87, slits: 3, plinth: 10 });
    drawFortTower(ctx, 90, 3, 43, 96, matBase, palBase, roofPal, roofMat, { crenel: true, hasCone: true, coneH: 34, seed: prof.seed + 88, slits: 3, plinth: 10 });
  } else {
    drawFortTower(ctx, -81, 3, 45, 96, 'stone', stoneCool, roofPal, roofMat, { crenel: true, hasCone: true, coneH: 34, seed: prof.seed + 89, slits: 3, plinth: 10, ironBands: true });
    drawFortTower(ctx, 90, 3, 43, 92, 'brick', brick, roofPal, roofMat, { crenel: true, hasCone: true, coneH: 33, seed: prof.seed + 90, slits: 3, plinth: 10, ironBands: true });
  }

  // ---- Gatehouse ----
  const gateCx = e === 1 ? -4 : 2;
  const gateBase = 3;
  if (e === 1) {
    // Simple stone gatehouse arch set in palisade/curtain.
    drawGatehouseBlock(ctx, gateCx, gateBase, 42, 58, stoneWarm, roofPal, optGate(e, m, prof));
  } else if (e === 2) {
    drawGatehouseBlock(ctx, gateCx, gateBase, 48, 76, stone, roofPal, optGate(e, m, prof));
  } else if (e === 3) {
    drawGatehouseBlock(ctx, gateCx, gateBase, 56, 86, stoneCool, roofPal, optGate(e, m, prof));
  } else if (e === 4) {
    drawGatehouseBlock(ctx, gateCx, gateBase, 62, 92, matBase === 'brick' ? brick : palBase, roofPal, { ...optGate(e, m, prof), mat: matBase });
  } else {
    drawGatehouseBlock(ctx, gateCx, gateBase, 62, 88, matUpper === 'brick' ? brick : palUpper, roofPal, { ...optGate(e, m, prof), mat: matUpper });
  }

  // ---- Foreground details: gate path, banners, props ----
  // Paved approach strip from gate toward the viewer.
  fillPoly(ctx, [[gateCx - 20, 8], [gateCx + 20, 8], [gateCx + 26, 17], [gateCx - 26, 17]], [176, 166, 148], 0.8);
  line(ctx, gateCx - 20, 8, gateCx - 26, 17, [228, 218, 196], 1.4, 0.55);
  for (let k = 0; k < 4; k += 1) line(ctx, gateCx - 18 + k * 9, 9, gateCx - 22 + k * 11, 17, [110, 100, 90], 1.3, 0.45);

  // Hanging banners on curtain between towers/gatehouse.
  if (e >= 2) {
    const bcol = e === 5 ? [74, 128, 128] : e === 4 ? [156, 72, 64] : e === 3 ? [162, 76, 64] : [170, 78, 62];
    const bcol2 = e === 5 ? [172, 78, 66] : e === 4 ? [80, 114, 156] : [80, 112, 152];
    const spots = e === 2 ? [-56, 60] : e === 3 ? [-58, 62] : [-61, 63];
    spots.forEach((bx, i) => {
      const by = wall.topY + 24;
      const col = i % 2 ? bcol2 : bcol;
      fillPoly(ctx, [[bx - 7, by], [bx + 7, by], [bx + 7, by + 28], [bx, by + 22], [bx - 7, by + 28]], col, 0.95);
      line(ctx, bx, by + 4, bx, by + 22, C.gold, 1.8, 0.8);
      line(ctx, bx - 5, by + 12, bx + 5, by + 12, C.gold, 1.6, 0.75);
      ellipse(ctx, bx, by + 4, 2.2, 2.2, C.gold, { alpha: 0.9 });
    });
  }
  // Small shields on gatehouse.
  if (e >= 3) {
    drawShield(ctx, gateCx - 26, gateBase - 36, 0.78, e >= 5 ? [72, 126, 126] : [152, 72, 64], C.gold, 0);
    drawShield(ctx, gateCx + 26, gateBase - 36, 0.78, e >= 5 ? [172, 78, 66] : [82, 114, 156], C.gold, 1);
  }
  // Props: barrels/crates and pine bush at feet of towers.
  if (e >= 3) {
    drawBarrel(ctx, -68, 14, 13, 18, { pal: WALLS.darkTimber, hoop: C.iron });
    drawCrate(ctx, 70, 15, 16, { pal: matUpper === 'brick' ? WALLS.timber : WALLS.plasterWarm });
  }
  if (e >= 4) {
    drawPineBush(ctx, -101, 12, 0.8);
    drawPineBush(ctx, 107, 13, 0.75);
  }
}

function optGate(e, m, prof) {
  return {
    seed: prof.seed + 100,
    steps: e >= 3 ? 3 : 2,
    cool: e === 5,
    iron: e === 5 ? WALLS.iron : undefined,
    // Use keep tower flag for the whole castle; gatehouse gets no pole.
    era: e,
  };
}

function drawGatehouseBlock(ctx, cx, baseY, w, h, pal, roofPal, opt = {}) {
  const e = opt.era;
  const roofMat = wallPalette ? (e <= 1 ? 'thatch' : e <= 3 ? 'tile' : e === 4 ? 'slate' : 'metal') : 'tile';
  const topY = baseY - h;
  const isBrick = opt.mat ? opt.mat === 'brick' : pal === WALLS.brick || pal === WALLS.brickDark;
  // Gatehouse block: front + right side.
  const sideW = 14;
  const front = [[cx - w / 2, baseY], [cx + w / 2, baseY], [cx + w / 2, topY], [cx - w / 2, topY]];
  const side = [[cx + w / 2, baseY], [cx + w / 2 + sideW, baseY - sideW * 0.36], [cx + w / 2 + sideW, topY - sideW * 0.36], [cx + w / 2, topY]];
  fillGrad(ctx, front, pal.lit, pal.mid, topY, baseY);
  fillGrad(ctx, side, pal.mid, pal.shade, topY, baseY);
  if (isBrick) {
    brickTexture(ctx, front, cx - w / 2, cx + w / 2, topY, baseY, pal, { rowH: 7, colW: 13, seed: 111 });
    brickTexture(ctx, side, cx + w / 2, cx + w / 2 + sideW, topY, baseY, pal, { side: true, dx: sideW, dy: sideW * 0.36, rowH: 7, colW: 11, seed: 112, alpha: 0.42 });
  } else {
    stoneTexture(ctx, front, cx - w / 2, cx + w / 2, topY, baseY, pal, { rowH: 10, colW: 16, seed: 111 });
    stoneTexture(ctx, side, cx + w / 2, cx + w / 2 + sideW, topY, baseY, pal, { side: true, dx: sideW, dy: sideW * 0.36, rowH: 10, colW: 14, seed: 112, alpha: 0.45 });
  }
  // Top: battlements for all, plus twin turrets/towers on top for later eras.
  if (e <= 1) {
    // Gable tile/thatch roof over gatehouse.
    gableRoof(ctx, wallGeom(cx, topY, w, 1, 22), 22, 6, roofPal, roofMat, { seed: (opt.seed || 1) + 5 });
  } else if (e === 2) {
    drawBattlement(ctx, cx - w / 2 - 2, cx + w / 2 + 2, topY, 8, 13, pal.lit, pal.hi, pal.dark);
    fillPoly(ctx, [[cx + w / 2 + 2, topY - 1], [cx + w / 2 + 2 + sideW, topY - 1 - sideW * 0.36], [cx + w / 2 + 2 + sideW, topY - 14 - sideW * 0.36], [cx + w / 2 + 2, topY - 14]], pal.shade);
  } else {
    // Crenellated gatehouse with twin round/ square turrets.
    drawBattlement(ctx, cx - w / 2 - 2, cx + w / 2 + 2, topY, 8, 14, pal.lit, pal.hi, pal.dark);
    fillPoly(ctx, [[cx + w / 2 + 1, topY - 1], [cx + w / 2 + 1 + sideW, topY - 1 - sideW * 0.36], [cx + w / 2 + 1 + sideW, topY - 15 - sideW * 0.36], [cx + w / 2 + 1, topY - 15]], pal.shade);
    // Central small gable / clock / emblem.
    if (e >= 4) {
      // Projecting machicolation gallery.
      fillPoly(ctx, [[cx - w / 2 - 5, topY + 10], [cx + w / 2 + 5, topY + 10], [cx + w / 2 + 2, topY + 22], [cx - w / 2 - 2, topY + 22]], WALLS.darkTimber.mid);
      for (let k = 0; k < 6; k += 1) {
        const mx = cx - w / 2 + 2 + k * ((w - 4) / 5);
        line(ctx, mx, topY + 11, mx + 1, topY + 21, WALLS.darkTimber.dark, 1.7, 0.7);
      }
      line(ctx, cx - w / 2 - 5, topY + 10, cx + w / 2 + 5, topY + 10, WALLS.timber.hi, 1.4, 0.55);
    }
    // Twin turrets on top corners for era 3+.
    if (e >= 3) {
      const tw2 = e >= 4 ? 20 : 17;
      for (const s of [-1, 1]) {
        const tx = cx + s * (w / 2 - tw2 / 2 + 1);
        const th2 = e >= 4 ? 26 : 20;
        const tTop = topY - th2;
        fillGrad(ctx, [[tx - tw2 / 2, topY + 4], [tx + tw2 / 2, topY + 4], [tx + tw2 / 2, tTop], [tx - tw2 / 2, tTop]], pal.lit, pal.mid, tTop, topY);
        if (isBrick) brickTexture(ctx, [[tx - tw2 / 2, topY + 4], [tx + tw2 / 2, topY + 4], [tx + tw2 / 2, tTop], [tx - tw2 / 2, tTop]], tx - tw2 / 2, tx + tw2 / 2, tTop, topY, pal, { rowH: 6, colW: 10, seed: 120 + s });
        else stoneTexture(ctx, [[tx - tw2 / 2, topY + 4], [tx + tw2 / 2, topY + 4], [tx + tw2 / 2, tTop], [tx - tw2 / 2, tTop]], tx - tw2 / 2, tx + tw2 / 2, tTop, topY, pal, { rowH: 8, colW: 12, seed: 120 + s });
        fillPoly(ctx, [[tx + tw2 / 2, topY + 4], [tx + tw2 / 2 + 5, topY + 2], [tx + tw2 / 2 + 5, tTop - 2], [tx + tw2 / 2, tTop]], pal.shade);
        drawBattlement(ctx, tx - tw2 / 2 - 1, tx + tw2 / 2 + 1, tTop + 1, 4.8, 8, pal.lit, pal.hi, pal.dark);
        // Tiny cone roof above turret battlements.
        coneRoof(ctx, tx, tTop - 6, tw2 / 2 + 3, e >= 4 ? 22 : 17, roofPal, roofMat, { seed: (opt.seed || 1) + 40 + s, finial: 2.2 });
        drawWindow(ctx, tx, topY - 6, 6.4, 11, { style: 'slit', frame: pal.dark });
      }
    }
    if (e >= 4) {
      // Clock/emblem medallion on gatehouse top.
      ellipse(ctx, cx, topY + 4, 8.2, 8.2, [242, 228, 198], { stroke: pal.dark, sw: 2.0 });
      line(ctx, cx, topY + 4, cx, topY - 1.4, [72, 54, 42], 1.6, 0.9);
      line(ctx, cx, topY + 4, cx + 4.2, topY + 5.8, [72, 54, 42], 1.6, 0.9);
    }
  }
  // Arched portcullis gate.
  drawPortcullisGate(ctx, cx, baseY, e >= 4 ? 28 : 24, e >= 4 ? 44 : 38, {
    frame: pal.dark,
    stone: pal.hi,
    steps: opt.steps,
    cool: opt.cool,
    iron: opt.iron,
  });
  // Flanking narrow arrow loops.
  for (const s of [-1, 1]) {
    drawWindow(ctx, cx + s * (w / 2 - 8), baseY - 28, 7, 14, { style: 'slit', frame: pal.dark });
  }
}

// ---------------------------------------------------------------------------
// Construction art (driven by actual progress bucket)
// ---------------------------------------------------------------------------

const BUILD_DIMS = {
  tent: { w: 74, d: 36, h: 50, roofH: 42, bays: 2, mat: 'cloth' },
  house: { w: 100, d: 50, h: 60, roofH: 48, bays: 3, mat: 'house' },
  farm: { w: 62, d: 30, h: 26, roofH: 16, bays: 1, mat: 'farm' },
  lumberCamp: { w: 90, d: 42, h: 54, roofH: 34, bays: 3, mat: 'shed' },
  mine: { w: 84, d: 38, h: 48, roofH: 22, bays: 3, mat: 'mine' },
  storage: { w: 94, d: 44, h: 62, roofH: 36, bays: 3, mat: 'shed' },
  market: { w: 146, d: 48, h: 52, roofH: 34, bays: 5, mat: 'hall' },
  workshop: { w: 98, d: 44, h: 58, roofH: 36, bays: 3, mat: 'shed' },
  blacksmith: { w: 94, d: 44, h: 62, roofH: 40, bays: 3, mat: 'shed' },
  barracks: { w: 128, d: 50, h: 68, roofH: 42, bays: 4, mat: 'hall' },
  watchtower: { w: 52, d: 32, h: 138, roofH: 40, bays: 2, mat: 'tower' },
  harbor: { w: 86, d: 38, h: 52, roofH: 32, bays: 3, mat: 'dock' },
  townHall: { w: 136, d: 52, h: 82, roofH: 44, bays: 5, mat: 'hall' },
  castle: { w: 166, d: 56, h: 104, roofH: 42, bays: 5, mat: 'castle' },
};

function constructionPalette(prof) {
  const e = prof.era;
  if (e <= 1) return { mat: 'timber', pal: wallPalette('plasterWarm', prof.finish), stone: WALLS.stoneWarm };
  if (e <= 3) return { mat: 'stone', pal: e === 2 ? wallPalette('plaster', prof.finish) : wallPalette('stoneWarm', prof.finish), stone: WALLS.stone };
  return { mat: 'brick', pal: wallPalette(prof.finish === 2 ? 'stone' : 'brick', prof.finish), stone: WALLS.stoneCool };
}

function drawScaffold(ctx, opt) {
  const {
    cx, baseY, w, d, topY, bays = 3, alpha = 1,
  } = opt;
  const xL = cx - w / 2 - 7;
  const xR = cx + w / 2 + 7;
  const dx = d * SKX;
  const dy = d * SKY;
  const woodDark = [82, 58, 42];
  const woodMid = [156, 114, 72];
  const woodHi = [224, 182, 124];
  const height = Math.max(24, baseY - 4 - topY);
  const levels = Math.max(1, Math.min(6, Math.round(height / 30)));
  ctx.save();
  ctx.globalAlpha *= alpha;
  // Back row posts (offset up-right, shaded).
  for (let k = 0; k <= bays; k += 1) {
    const x = xL + ((xR - xL) * k) / bays + dx;
    line(ctx, x, baseY - 2 - dy, x, topY - dy, woodDark, 2.8, 0.92);
  }
  // Back ledgers.
  for (let l = 1; l <= levels; l += 1) {
    const y = baseY - 4 - (height * l) / levels;
    line(ctx, xL + dx, y - dy, xR + dx, y - dy, woodDark, 2.2, 0.8);
  }
  // Diagonal braces (front bays).
  for (let k = 0; k < bays; k += 1) {
    const x0 = xL + ((xR - xL) * k) / bays;
    const x1 = xL + ((xR - xL) * (k + 1)) / bays;
    if (k % 2 === 0) {
      line(ctx, x0 + 2, baseY - 4, x1 - 2, baseY - 4 - height * 0.52, woodMid, 2.6, 0.78);
      line(ctx, x1 - 2, baseY - 4, x0 + 2, baseY - 4 - height * 0.52, woodMid, 2.4, 0.62);
    } else {
      line(ctx, x0 + 2, baseY - 6 - height * 0.46, x1 - 2, topY + 4, woodMid, 2.6, 0.72);
    }
  }
  // Front ledgers + plank decks.
  for (let l = 0; l <= levels; l += 1) {
    const y = baseY - 4 - (height * l) / levels;
    line(ctx, xL, y, xR, y, woodDark, 3.4, 0.95);
    line(ctx, xL, y - 1.2, xR, y - 1.2, woodHi, 1.3, 0.65);
    if (l > 0) {
      // Plank deck in perspective (short strip from front to back).
      fillPoly(ctx, [[xL - 2, y - 2], [xR + 2, y - 2], [xR + 2 + dx * 0.55, y - 2 - dy * 0.55], [xL - 2 + dx * 0.55, y - 2 - dy * 0.55]], [204, 164, 110], 0.94);
      for (let b = 0; b <= bays; b += 1) {
        const bx = xL + ((xR - xL) * b) / bays;
        line(ctx, bx, y - 2, bx + dx * 0.55, y - 2 - dy * 0.55, woodDark, 1.6, 0.65);
      }
      line(ctx, xL - 2, y - 2, xR + 2, y - 2, woodHi, 1.5, 0.7);
      line(ctx, xR + 2, y - 2, xR + 2 + dx * 0.55, y - 2 - dy * 0.55, woodDark, 2.0, 0.85);
    }
  }
  // Front posts + lashings.
  for (let k = 0; k <= bays; k += 1) {
    const x = xL + ((xR - xL) * k) / bays;
    line(ctx, x, baseY + 2, x, topY, woodDark, 3.8, 0.96);
    line(ctx, x - 1.1, baseY + 2, x - 1.1, topY, woodHi, 1.2, 0.62);
    ellipse(ctx, x, baseY, 4.0, 2.0, [70, 52, 40], { alpha: 0.55 });
    for (let l = 0; l <= levels; l += 1) {
      const y = baseY - 4 - (height * l) / levels;
      ellipse(ctx, x, y, 2.6, 2.6, [196, 160, 108], { alpha: 0.9, stroke: woodDark, sw: 1.0 });
    }
  }
  // Ladder on the right.
  const lx = xR + 6;
  const ladderTop = Math.min(topY, baseY - height * 0.8);
  line(ctx, lx, baseY + 1, lx - 2, ladderTop, woodDark, 2.6, 0.95);
  line(ctx, lx + 7, baseY + 1, lx + 5, ladderTop, woodDark, 2.6, 0.95);
  const rungs = Math.max(3, Math.round((baseY - ladderTop) / 10));
  for (let r = 1; r <= rungs; r += 1) {
    const t = r / (rungs + 1);
    const y = baseY - (baseY - ladderTop) * t;
    line(ctx, lx - 2 * t, y, lx + 7 - 2 * t, y, woodHi, 1.8, 0.85);
  }
  // Hoist beam + pulley on top for large/tall builds.
  if (opt.crane) {
    const bx = cx + w * 0.18;
    line(ctx, bx, topY + 6, bx + 36, topY - 4, woodDark, 4.2, 0.95);
    line(ctx, bx, topY + 4.6, bx + 36, topY - 5.4, woodHi, 1.2, 0.62);
    line(ctx, bx + 2, topY + 14, bx + 26, topY - 1, woodMid, 2.4, 0.8);
    drawWheel(ctx, bx + 30, topY - 1, 5.2, { rim: woodDark, rimHi: woodHi, spokes: 4 });
    line(ctx, bx + 30, topY + 4, bx + 30, topY + 28, C.rope, 1.6, 0.9);
    fillPoly(ctx, [[bx + 24, topY + 28], [bx + 36, topY + 28], [bx + 30, topY + 37]], C.rope, 0.85);
  }
  ctx.restore();
}

function drawScaffoldProps(ctx, cx, baseY, era, seed, side = 1) {
  // Material piles appropriate to era: logs, stone blocks or bricks.
  if (era <= 1) {
    drawLog(ctx, cx - 44 * side, baseY - 4, 30, 4.8, LOGS[0], { ang: -0.12 });
    drawLog(ctx, cx - 40 * side, baseY - 10, 30, 4.4, LOGS[2], { ang: -0.12 });
    drawLog(ctx, cx - 36 * side, baseY - 15, 28, 4.0, LOGS[1], { ang: -0.12 });
    // Plank stack.
    for (let k = 0; k < 3; k += 1) fillPoly(ctx, [[cx + 40 * side, baseY - 2 - k * 4], [cx + 62 * side, baseY - 6 - k * 4], [cx + 68 * side, baseY - 3 - k * 4], [cx + 46 * side, baseY + 1 - k * 4]], k % 2 ? [204, 164, 108] : [182, 142, 92]);
  } else if (era <= 3) {
    for (let k = 0; k < 4; k += 1) {
      const bx = cx - 46 * side + (k % 2) * 11;
      const by = baseY - 2 - Math.floor(k / 2) * 8;
      fillPoly(ctx, [[bx, by], [bx + 17, by - 1], [bx + 20, by - 8], [bx + 3, by - 7]], WALLS.stone.lit);
      fillPoly(ctx, [[bx + 3, by - 7], [bx + 20, by - 8], [bx + 20, by - 12], [bx + 3, by - 11]], WALLS.stone.mid);
      line(ctx, bx, by, bx + 17, by - 1, WALLS.stone.dark, 1.2, 0.6);
    }
    for (let k = 0; k < 3; k += 1) drawCrate(ctx, cx + 46 * side, baseY - k * 0, 14, { pal: WALLS.timber });
  } else {
    // Brick stacks on pallets.
    for (let row = 0; row < 3; row += 1) {
      for (let c = 0; c < 3; c += 1) {
        const bx = cx - 50 * side + c * 8 + (row % 2) * 2;
        const by = baseY - 3 - row * 5;
        fillPoly(ctx, [[bx, by], [bx + 10, by - 1], [bx + 12, by - 5], [bx + 2, by - 4]], WALLS.brick.lit);
        line(ctx, bx, by, bx + 10, by - 1, WALLS.brick.dark, 1.0, 0.6);
      }
    }
    for (let row = 0; row < 2; row += 1) {
      fillPoly(ctx, [[cx + 34 * side, baseY - 2 - row * 6], [cx + 56 * side, baseY - 6 - row * 6], [cx + 62 * side, baseY - 3 - row * 6], [cx + 40 * side, baseY + 1 - row * 6]], WALLS.stone.lit);
      line(ctx, cx + 34 * side, baseY - 2 - row * 6, cx + 56 * side, baseY - 6 - row * 6, WALLS.stone.hi, 1.0, 0.6);
    }
  }
  void seed;
}

function drawSurveyStakes(ctx, dims, seed) {
  // Pegs and ribbon line around the cleared site.
  const pts = [[-dims.w / 2 - 12, 6], [dims.w / 2 + 10, 2], [dims.w / 2 + dims.d * 0.3 + 10, -dims.d * 0.2], [-dims.w / 2 + dims.d * 0.3 - 4, -dims.d * 0.16]];
  for (let i = 0; i < 4; i += 1) {
    const a = pts[i];
    const b = pts[(i + 1) % 4];
    for (let k = 1; k < 5; k += 1) {
      const t = k / 5;
      const x = a[0] + (b[0] - a[0]) * t;
      const y = a[1] + (b[1] - a[1]) * t;
      const sag = Math.sin(t * Math.PI) * 2.4;
      fillPoly(ctx, [[x - 3.4, y + 0.6 - sag], [x + 3.4, y - 0.6 - sag], [x + 2.8, y + 3.8 - sag], [x - 2.8, y + 5.0 - sag]], (k + i) % 2 ? [214, 92, 70] : [244, 226, 190], 0.95);
    }
    line(ctx, a[0], a[1], a[0], a[1] - 14, WALLS.darkTimber.dark, 3.2, 0.95);
    line(ctx, a[0] - 0.9, a[1], a[0] - 0.9, a[1] - 14, WALLS.timber.hi, 1.0, 0.55);
    ellipse(ctx, a[0], a[1] - 14, 3.2, 3.2, WALLS.timber.hi, { stroke: WALLS.darkTimber.dark, sw: 1.0 });
  }
  ellipse(ctx, 0, 4, dims.w * 0.5, dims.d * 0.2, [150, 126, 88], { alpha: 0.2 });
  void seed;
}

function drawTrussFrame(ctx, dims, cx, era, opt = {}) {
  // Exposed timber roof skeleton (ridge, rafters, tie beams).
  const w = dims.w;
  const d = dims.d;
  const topY = -dims.h;
  const ridgeY = topY - dims.roofH;
  const wood = [122, 88, 58];
  const woodHi = [206, 166, 110];
  const dx = d * SKX;
  const dy = d * SKY;
  const xL = cx - w / 2 - 6;
  const xR = cx + w / 2 + 6;
  const midX = cx + dx * 0.5;
  // Tie beam at wall plate.
  line(ctx, xL, topY, xR, topY, wood, 4.2, 0.95);
  line(ctx, xL, topY - 1.2, xR, topY - 1.2, woodHi, 1.2, 0.6);
  line(ctx, xL + dx, topY - dy, xR + dx, topY - dy, shade(wood, -34), 3.6, 0.85);
  // Ridge beam front-to-back.
  line(ctx, cx, ridgeY, cx + dx, ridgeY - dy, wood, 4.4, 0.96);
  line(ctx, cx, ridgeY - 1.2, cx + dx, ridgeY - dy - 1.2, woodHi, 1.2, 0.55);
  // Front & back rafters / trusses at intervals.
  const bays = Math.max(3, Math.round(w / 24));
  for (let k = 0; k <= bays; k += 1) {
    const t = k / bays;
    const fx = xL + (xR - xL) * t;
    const bx = fx + dx;
    if (k % 2 === 0) {
      line(ctx, fx, topY, cx, ridgeY, wood, 3.6, 0.92);
      line(ctx, fx - 0.6, topY, cx - 0.6, ridgeY, woodHi, 1.1, 0.5);
    } else {
      line(ctx, fx, topY, cx, ridgeY, wood, 2.6, 0.75);
    }
    line(ctx, bx, topY - dy, cx + dx, ridgeY - dy, shade(wood, -24), 3.0, 0.82);
    if (k % 2 === 1) {
      // King post.
      line(ctx, fx + (cx - fx) * 0.5, topY + (ridgeY - topY) * 0.5, fx + (cx - fx) * 0.5, topY, wood, 2.4, 0.7);
    }
  }
  // Purlins along the slope.
  for (const f of [0.36, 0.68]) {
    const y = topY + (ridgeY - topY) * f;
    const xl = xL + (cx - xL) * f;
    const xr = xR + (cx - xR) * f;
    line(ctx, xl, y, xr, y, wood, 2.4, 0.78);
    line(ctx, xl + dx, y - dy, xr + dx, y - dy, shade(wood, -30), 2.2, 0.7);
  }
  if (opt.chimney) {
    const chX = cx + w * 0.22;
    fillPoly(ctx, [[chX - 6, topY + 2], [chX + 6, topY + 2], [chX + 6, ridgeY - 16], [chX - 6, ridgeY - 16]], WALLS.stone.mid);
    line(ctx, chX - 5, ridgeY - 16, chX + 5, ridgeY - 17, WALLS.stone.dark, 2.6, 0.9);
  }
}

function drawFarmConstruction(ctx, prof, t) {
  const roofPal = roofPalette(prof.roofMaterial, prof.era, prof.finish, prof.seed);
  // Cleared plot, soil tilled in stages.
  const plot = [[-36, 6], [30, 2], [42, -12], [-24, -10]];
  fillPoly(ctx, plot, [168, 134, 92], 0.88);
  strokePoly(ctx, plot, [112, 86, 58], 1.8, true, 0.6);
  const rows = Math.round(2 + t * 5);
  for (let r = 0; r < rows; r += 1) {
    const y = -8 + r * (12 / 6);
    line(ctx, -28 + r * 1.2, y, 32 - r * 0.4, y - 2, r % 2 ? [118, 86, 54] : [196, 160, 106], 2.4, 0.8);
  }
  // Survey stakes / fence posts partial.
  for (const [px, py] of [[-38, 5], [32, 1], [-24, -11], [44, -13]]) {
    line(ctx, px, py, px, py - 12, WALLS.darkTimber.dark, 2.6, 0.92);
    line(ctx, px - 0.8, py, px - 0.8, py - 12, WALLS.timber.hi, 0.9, 0.5);
  }
  if (t > 0.12) {
    for (const [px, py] of [[-18, 5], [2, 3], [20, 1]]) {
      line(ctx, px, py, px, py - 11, WALLS.darkTimber.dark, 2.4, 0.9);
    }
  }
  // Seed sack & basket early.
  if (t < 0.55) drawSack(ctx, -42, 6, 13, 13, [222, 194, 144]);
  // Scarecrow skeleton rises from mid progress; hay bale completes late.
  if (t > 0.18) {
    const sx = 8;
    const h = 68 * clamp((t - 0.18) / 0.44, 0.22, 1);
    drawPost(ctx, sx, 2, 2 - h, 3.8, WALLS.darkTimber);
    if (t > 0.38) {
      line(ctx, sx - 21, 2 - h * 0.72, sx + 23, 2 - h * 0.78, WALLS.darkTimber.dark, 3.6, 0.92);
      line(ctx, sx - 21, 2 - h * 0.73, sx + 23, 2 - h * 0.79, WALLS.timber.hi, 1.0, 0.5);
    }
    if (t > 0.68) {
      const s = 0.72 * clamp((t - 0.68) / 0.22, 0.25, 1);
      drawScarecrow(ctx, sx, 2, 0.78 * (0.6 + s * 0.4), prof.era, prof.finish);
    }
  }
  if (t > 0.6) {
    const reveal = clamp((t - 0.6) / 0.35, 0.15, 1);
    ctx.save();
    ctx.beginPath();
    ctx.rect(-60, -40, 120, 40 + 8);
    ctx.clip();
    drawHayBale(ctx, -16, 4, 0.72 * reveal, [232, 196, 116]);
    ctx.restore();
  }
  if (t > 0.82) drawBasket(ctx, -40, 5, 12, 9, { produce: [[214, 74, 60], [240, 198, 96], [128, 170, 92], [224, 132, 74]] });
  void roofPal;
}

function drawTentConstruction(ctx, prof, t) {
  const roofPal = roofPalette(prof.roofMaterial, prof.era, prof.finish, prof.seed);
  // Cleared camp pad + pegs & guy ropes + rolled canvas / poles early.
  drawSurveyStakes(ctx, { w: 64, d: 30 }, prof.seed);
  if (t < 0.34) {
    // Pole bundle & rolled hide.
    drawLog(ctx, -30, 2, 34, 3.4, LOGS[1], { ang: -0.12 });
    drawLog(ctx, -26, -3, 34, 3.0, LOGS[2], { ang: -0.12 });
    fillPoly(ctx, [[14, 2], [44, -2], [48, -12], [18, -8]], prof.era <= 1 ? [214, 186, 142] : [228, 206, 172]);
    line(ctx, 20, -4, 44, -8, [128, 100, 76], 1.6, 0.55);
    line(ctx, 18, -7, 38, -10, [176, 84, 66], 2.0, 0.7);
    return;
  }
  const up = clamp((t - 0.25) / 0.5, 0.1, 1);
  const apexY = -82 * up;
  const w = 42 + 28 * up;
  // Poles.
  line(ctx, 0, 2, -10, apexY, WALLS.darkTimber.dark, 4.2, 0.95);
  line(ctx, 4, 2, 16, apexY, WALLS.darkTimber.dark, 4.2, 0.95);
  line(ctx, -9, -2, 14, apexY - 2, WALLS.darkTimber.dark, 3.4, 0.95);
  line(ctx, -8.2, -2, 14.8, apexY - 2, WALLS.timber.hi, 1.0, 0.55);
  // Partial canvas covering rises/closes with progress.
  const cover = clamp((t - 0.36) / 0.5, 0.05, 1);
  const canvasPts = [[-w * 0.54, -2], [w * 0.48, -5], [12, apexY + 4], [-4, apexY + 2]];
  ctx.save();
  ctx.beginPath();
  ctx.rect(-w * 0.6, apexY - 20, w * 1.2 * cover, Math.abs(apexY) + 40);
  ctx.clip();
  fillGrad(ctx, canvasPts, [238, 220, 182], [178, 150, 116], apexY, 0);
  line(ctx, 0, apexY + 4, -w * 0.5, -2, [126, 98, 74], 1.4, 0.5);
  line(ctx, 0, apexY + 4, w * 0.4, -5, [126, 98, 74], 1.4, 0.5);
  if (prof.era >= 2) {
    fillPoly(ctx, [[w * 0.48 - 14, -5], [w * 0.48, -5], [12, apexY + 4], [12, apexY + 12]], prof.era >= 5 ? C.tealCloth : prof.era === 4 ? C.blueCloth : C.redCloth, 0.75);
  }
  ctx.restore();
  // Exposed lath / seam on uncovered part.
  for (let k = 0; k < 3; k += 1) line(ctx, -w * 0.5 + k * 12, -4, 4 + k * 4, apexY + 8, [128, 100, 74], 1.2, 0.42);
  // Pegs & ropes.
  line(ctx, 12, apexY + 6, -w * 0.62, 3, C.rope, 1.4, 0.85);
  line(ctx, 12, apexY + 6, w * 0.56, 0, C.rope, 1.4, 0.85);
  if (t > 0.72) {
    if (prof.era <= 1) drawBasket(ctx, -44, 6, 14, 10, { produce: [[206, 86, 64], [230, 184, 90], [126, 164, 86], [222, 130, 72]] });
    else drawCrate(ctx, -44, 5, 14, { pal: WALLS.timber });
  }
  if (t > 0.8 && prof.era >= 2) line(ctx, 0, apexY, 0, apexY - 18, WALLS.darkTimber.dark, 2.8, 0.95);
  void roofPal;
}

function drawHarborConstruction(ctx, prof, t) {
  const roofPal = roofPalette(prof.roofMaterial, prof.era, prof.finish, prof.seed);
  // Water ripples.
  ellipse(ctx, 4, 13, 72, 10, C.water, { alpha: 0.38 });
  ellipse(ctx, 2, 15, 42, 4, C.waterLight, { alpha: 0.5 });
  // Pier piles driven first, deck planks laid progressively.
  const pileT = clamp((t + 0.05) / 0.25, 0.35, 1);
  const piles = [[-62, 10], [-34, 4], [-6, 12], [22, 6], [46, 12]];
  for (let k = 0; k < Math.ceil(piles.length * pileT); k += 1) {
    const [px, py] = piles[k];
    const ph = 16 + 4 * clamp(t * 2, 0, 1);
    line(ctx, px, py - 2, px, py + ph, WALLS.darkTimber.dark, 6.0, 0.95);
    line(ctx, px - 1.6, py - 2, px - 1.6, py + ph, WALLS.timber.lit, 1.4, 0.6);
    ellipse(ctx, px, py + ph, 6.4, 2.4, C.waterLight, { alpha: 0.7 });
  }
  const deckT = clamp((t - 0.18) / 0.42, 0, 1);
  if (deckT > 0) {
    const deck = [[-72, 7], [-26, -7], [-26 + 94 * deckT, -12 + 14 * deckT], [-70 + 104 * deckT, 14], [-64, 16]];
    fillGrad(ctx, deck, [198, 154, 100], [132, 96, 64], -12, 16);
    clipToPoly(ctx, deck, () => {
      for (let k = 1; k < 9; k += 1) line(ctx, -72 + k * 11, 7, -62 + k * 11, 16 - k * 0.4, [92, 66, 46], 1.5, 0.5);
    });
    line(ctx, -72, 7, -70 + 104 * deckT, 14, [236, 198, 138], 1.6, 0.7);
  }
  // Warehouse under construction (generic shell + scaffold, scaled for dock footprint).
  const dims = { ...BUILD_DIMS.harbor, w: 80 };
  const { mat, pal, stone } = constructionPalette(prof);
  const cx = -22;
  const baseY = -2;
  drawFoundation(ctx, cx, baseY, dims, stone, t);
  const wallFrac = t < 0.24 ? 0 : clamp((t - 0.24) / 0.46, 0, 1);
  if (wallFrac > 0.05) drawPartialWalls(ctx, cx, baseY, dims, wallFrac, mat, pal, prof.seed);
  const roofFrac = t < 0.68 ? 0 : clamp((t - 0.68) / 0.3, 0, 1);
  let scaffoldTop = -(dims.h * wallFrac + dims.roofH * roofFrac) - 14;
  if (wallFrac >= 0.95 && roofFrac === 0) {
    drawTrussFrame(ctx, dims, cx, prof.era, {});
    scaffoldTop = -dims.h - 22;
  }
  if (roofFrac > 0) {
    // Partial roof clipped from the left.
    ctx.save();
    ctx.beginPath();
    ctx.rect(-140, -220, 140 + (cx - dims.w / 2 - 8) + (dims.w + 28) * roofFrac, 250);
    ctx.clip();
    hipRoof(ctx, wallGeom(cx, baseY, dims.w, dims.h, dims.d), dims.roofH, 8, roofPal, prof.roofMaterial, { seed: prof.seed + 2, ridgeFrac: 0.44 });
    ctx.restore();
    if (roofFrac < 0.98) drawTrussFrame(ctx, dims, cx, prof.era, {});
  }
  if (t >= 0.05) {
    drawScaffold(ctx, { cx, baseY, w: dims.w, d: dims.d, topY: Math.min(scaffoldTop, -26), bays: 3, crane: t > 0.62 });
  }
  drawScaffoldProps(ctx, cx + 6, 10, prof.era, prof.seed, 1);
  if (t > 0.8) drawCrate(ctx, 40, 10, 14, { pal: WALLS.timber });
}

function drawMineConstruction(ctx, prof, t) {
  const rockPal = { lit: [190, 176, 154], mid: [146, 134, 118], shade: [100, 94, 90], dark: [68, 64, 64], hi: [222, 210, 190] };
  const { stone, pal } = constructionPalette(prof);
  // Partial rock mound / cut.
  const mound = clamp((t + 0.08) / 0.42, 0.34, 1);
  drawRock(ctx, -30, 4, 64 * mound, 60 * mound, rockPal, prof.seed + 1);
  drawRock(ctx, 8, 2, 78 * mound, 72 * mound, rockPal, prof.seed + 2);
  if (t < 0.24) {
    drawSurveyStakes(ctx, { w: 68, d: 28 }, prof.seed);
    drawScaffoldProps(ctx, -18, 12, prof.era, prof.seed, 1);
    return;
  }
  const ex = -6;
  const mouthH = 36 * clamp((t - 0.2) / 0.45, 0.2, 1);
  // Adit opening + timber frame growing.
  const frameT = clamp((t - 0.2) / 0.55, 0.1, 1);
  fillPoly(ctx, [[ex - 22 * frameT, 2], [ex - 22 * frameT, 2 - mouthH], [ex, 2 - mouthH - 4], [ex + 22 * frameT, 2 - mouthH + 1], [ex + 22 * frameT, 2]], [30, 26, 28]);
  if (t > 0.5) {
    const gr = ctx.createRadialGradient(ex - 4, 2 - mouthH * 0.4, 1, ex - 4, 2 - mouthH * 0.4, 24);
    gr.addColorStop(0, 'rgba(252,186,86,0.55)');
    gr.addColorStop(1, 'rgba(252,186,86,0)');
    ctx.fillStyle = gr;
    ctx.fillRect(ex - 28, 2 - mouthH - 2, 56, mouthH + 4);
  }
  const postH = mouthH + 4;
  drawPost(ctx, ex - 23 * frameT, 2, 2 - postH, 5.0, WALLS.timber);
  drawPost(ctx, ex + 23 * frameT, 2, 2 - postH, 5.0, WALLS.timber);
  if (t > 0.26) {
    fillPoly(ctx, [[ex - 32 * frameT, 2 - postH - 2], [ex + 32 * frameT, 2 - postH + 1], [ex + 32 * frameT, 2 - postH + 9], [ex - 32 * frameT, 2 - postH + 6]], WALLS.timber.mid);
    line(ctx, ex - 32 * frameT, 2 - postH - 1, ex + 32 * frameT, 2 - postH + 2, WALLS.timber.hi, 1.6, 0.65);
  }
  // Rails laid late.
  if (t > 0.5) {
    const railT = clamp((t - 0.5) / 0.3, 0.1, 1);
    line(ctx, ex - 20, 6, ex - 20 - 46 * railT, 14 + 4 * railT, prof.era >= 3 ? WALLS.iron.dark : [104, 82, 62], 2.8, 0.95);
    line(ctx, ex - 20, 11, ex - 20 - 46 * railT, 19 + 4 * railT, prof.era >= 3 ? WALLS.iron.dark : [104, 82, 62], 2.8, 0.95);
    for (let k = 0; k < 4; k += 1) {
      const tt = ((k + 0.5) / 4) * railT;
      const rx = ex - 20 - 46 * tt;
      line(ctx, rx - 6, 7 + 9 * tt, rx + 5, 12 + 9 * tt, prof.era >= 3 ? WALLS.iron.mid : [128, 96, 66], 2.6, 0.85);
    }
  }
  // Headframe rising in late stages.
  if (t > 0.62) {
    const fT2 = clamp((t - 0.62) / 0.3, 0.15, 1);
    const fx = 20;
    const fy = 2 - (58 + 40 * fT2);
    const col = WALLS.timber;
    line(ctx, fx - 26, 2, fx - 6, fy, col.dark, 4.6, 0.95);
    line(ctx, fx + 28, 2, fx + 8, fy, col.dark, 4.6, 0.95);
    line(ctx, fx - 25, 2, fx - 5, fy, col.lit, 1.2, 0.55);
    line(ctx, fx - 14, -24, fx + 14, fy + 22, col.dark, 3.2, 0.9);
    line(ctx, fx + 20, -22, fx - 2, fy + 18, col.dark, 3.2, 0.9);
    line(ctx, fx - 8, fy + 2, fx + 28, fy - 3, col.dark, 4.2, 0.95);
    line(ctx, fx - 8, fy + 0.6, fx + 28, fy - 4.4, col.lit, 1.2, 0.55);
    if (t > 0.78) drawWheel(ctx, fx + 22, fy + 3, 9, { rim: WALLS.timber.dark, rimHi: WALLS.timber.hi, spokes: 6 });
    line(ctx, fx + 22, fy + 10, fx - 10, 6, C.rope, 1.7, 0.88);
  }
  if (t > 0.3) {
    // Material / ore piles at right.
    drawRock(ctx, 58, 14, 22 * clamp(t, 0.5, 1), 15 * clamp(t, 0.5, 1), rockPal, prof.seed + 8);
  }
  void stone; void pal;
}

function drawFoundation(ctx, cx, baseY, dims, stone, t) {
  if (t <= 0) return;
  const frac = clamp((t + 0.1) / 0.24, 0.55, 1);
  const fh = 12;
  const fw = dims.w * (0.55 + 0.45 * frac);
  const g = wallGeom(cx, baseY + 1, fw, fh, dims.d * frac);
  fillGrad(ctx, g.front, stone.lit, stone.mid, g.yT, g.yB);
  fillGrad(ctx, g.side, stone.mid, stone.shade, g.yT, g.yB);
  stoneTexture(ctx, g.front, g.xL, g.xR, g.yT, g.yB, stone, { rowH: 5, colW: 13, seed: 151 });
  stoneTexture(ctx, g.side, g.xR, g.xR + g.sideDx, g.yT, g.yB, stone, { side: true, dx: g.sideDx, dy: g.sideDy, rowH: 5, colW: 11, seed: 152, alpha: 0.5 });
  line(ctx, g.xL, g.yT, g.xR, g.yT, stone.hi, 1.6, 0.65);
  line(ctx, g.xL, g.yT, g.xL, g.yB, stone.hi, 1.2, 0.45);
  // Small rebar/dowel sticks on unfinished footings.
  for (let k = 1; k < 5; k += 1) {
    const px = g.xL + ((g.xR - g.xL) * k) / 5;
    if (frac < 0.98 && k % 2 === 0) continue;
    line(ctx, px, g.yT, px, g.yT - 5, WALLS.timber.dark, 1.6, 0.65);
  }
}

function drawPartialWalls(ctx, cx, baseY, dims, frac, mat, pal, seed) {
  const h = Math.max(5, dims.h * frac);
  const g = wallGeom(cx, baseY, dims.w, h, dims.d);
  const useMat = mat === 'timber' ? 'timber' : mat === 'brick' ? 'brick' : 'stone';
  const usePal = useMat === 'timber' ? wallPalette('plasterWarm', seed % 3) : useMat === 'brick' ? WALLS.brick : pal;
  paintWalls(ctx, g, useMat === 'timber' ? 'planks' : useMat, usePal, seed);
  if (useMat === 'timber') {
    // Exposed stud bays & unfinished top plate.
    drawTimberBeams(ctx, g, { posts: [0, 0.25, 0.5, 0.75, 1], beams: [0, 0.5, 1], braces: true, width: 4.0 });
  }
  // Raw unfinished top edge.
  line(ctx, g.xL, g.yT + 1, g.xR, g.yT + 1, useMat === 'brick' ? WALLS.brick.hi : useMat === 'timber' ? WALLS.timber.hi : WALLS.stone.hi, 2.2, 0.75);
  line(ctx, g.xL, g.yT + 3, g.xR, g.yT + 3, pal.dark, 1.4, 0.35);
  line(ctx, g.xR, g.yT, g.xR + g.sideDx, g.yT - g.sideDy, pal.dark, 1.5, 0.5);
  // Exposed corner rebar/timber pins.
  for (const px of [g.xL + 3, g.xR - 3]) line(ctx, px, g.yT, px, g.yT - 6, WALLS.timber.dark, 1.8, 0.7);
}

function drawGenericFrame(ctx, prof, t) {
  const dims = BUILD_DIMS[prof.type] || BUILD_DIMS.house;
  const { mat, pal, stone } = constructionPalette(prof);
  const cx = 0;
  const baseY = 0;
  const roofPal = roofPalette(prof.roofMaterial, prof.era, prof.finish, prof.seed);
  // Cleared pad + grass scuffs.
  ellipse(ctx, 2, 4, dims.w * 0.66, dims.d * 0.36, [132, 108, 76], { alpha: 0.32 });
  ellipse(ctx, 2, 4, dims.w * 0.54, dims.d * 0.26, [158, 128, 88], { alpha: 0.36 });
  if (t < 0.3) {
    // Turned earth clods around the new footing.
    for (let k = 0; k < 10; k += 1) {
      const px = -dims.w * 0.46 + rnd(prof.seed, k + 71) * dims.w * 0.92;
      const py = 4 + (rnd(prof.seed, k + 81) - 0.5) * dims.d * 0.36;
      ellipse(ctx, px, py, 5 + rnd(prof.seed, k + 91) * 6, 2.6 + rnd(prof.seed, k + 92) * 2.2, [118, 94, 68], { alpha: 0.42 });
    }
  }
  if (t < 0.2) drawSurveyStakes(ctx, dims, prof.seed);
  drawFoundation(ctx, cx, baseY, dims, stone, t);
  const wallFrac = t < 0.22 ? 0 : clamp((t - 0.22) / 0.5, 0, 1);
  const roofFrac = t < 0.68 ? 0 : clamp((t - 0.68) / 0.3, 0, 1);
  if (wallFrac > 0.05) {
    drawPartialWalls(ctx, cx, baseY, dims, wallFrac, mat, pal, prof.seed);
    // Chimney rising with shell for chimneyed types + roof frame.
    if (wallFrac >= 0.98 && roofFrac === 0) {
      drawTrussFrame(ctx, dims, cx, prof.era, { chimney: prof.type === 'house' || prof.type === 'blacksmith' || prof.type === 'workshop' || prof.type === 'townHall' });
    } else if (wallFrac >= 0.98 && roofFrac > 0) {
      if (prof.type === 'blacksmith' || prof.type === 'workshop' || prof.type === 'house') {
        const chX = cx + dims.w * 0.24;
        const chTop = -dims.h - dims.roofH - (prof.type === 'house' ? 2 : 22) * roofFrac;
        fillPoly(ctx, [[chX - 6, -dims.h + 4], [chX + 6, -dims.h + 4], [chX + 6, chTop], [chX - 6, chTop]], mat === 'brick' ? WALLS.brick.mid : WALLS.stone.mid);
        brickTexture(ctx, [[chX - 6, -dims.h + 4], [chX + 6, -dims.h + 4], [chX + 6, chTop], [chX - 6, chTop]], chX - 6, chX + 6, chTop, -dims.h + 4, mat === 'brick' ? WALLS.brick : WALLS.stone, { rowH: 6, colW: 9, seed: 161 });
        line(ctx, chX - 6.5, chTop, chX + 6.5, chTop, mat === 'brick' ? WALLS.brick.dark : WALLS.stone.dark, 2.6, 0.9);
      }
    }
  }
  // Roof covering progress: clip from left to right.
  if (roofFrac > 0) {
    const clipLimit = cx - dims.w / 2 - 10 + (dims.w + 26) * roofFrac;
    ctx.save();
    ctx.beginPath();
    ctx.rect(-150, -230, clipLimit + 150, 260);
    ctx.clip();
    hipRoof(ctx, wallGeom(cx, baseY, dims.w, dims.h, dims.d), dims.roofH, 8, roofPal, prof.roofMaterial, { seed: prof.seed + 2, ridgeFrac: prof.type === 'watchtower' ? 0.2 : 0.44 });
    ctx.restore();
    if (roofFrac < 0.98) drawTrussFrame(ctx, dims, cx, prof.era, {});
    // Visible leading edge of tiles.
    const edgeX = clipLimit;
    line(ctx, edgeX, -dims.h - dims.roofH - 4, edgeX - 2, -dims.h + 2, roofPal.deep, 2.6, 0.85);
  } else if (wallFrac >= 0.98) {
    // Truss drawn above; keep scaffold.
  }
  // Scaffolding rises with actual walls/roof.
  const buildTop = -(dims.h * wallFrac + dims.roofH * roofFrac);
  const scaffoldStart = t >= 0.05;
  if (scaffoldStart) {
    const scTop = Math.min(-26, buildTop - 14);
    drawScaffold(ctx, {
      cx, baseY, w: dims.w, d: dims.d, topY: scTop, bays: dims.bays || 3,
      crane: t > 0.6 && (dims.bays >= 4 || dims.mat === 'tower'),
    });
  }
  // Material piles around the base (avoid covering the facade too much).
  if (t < 0.96) drawScaffoldProps(ctx, dims.w * 0.2, 14, prof.era, prof.seed, -1);
  if (t >= 0.82 && t < 0.96) {
    // Small finishing touches: buckets / ladder remnants already in scaffold; add a crate of tile/stone at right.
    drawCrate(ctx, dims.w * 0.36, 14, 13, { pal: WALLS.timber });
  }
}

function drawCastleConstruction(ctx, prof, t) {
  const dims = BUILD_DIMS.castle;
  const { mat, pal, stone } = constructionPalette(prof);
  const roofPal = roofPalette(prof.roofMaterial, prof.era, prof.finish, prof.seed);
  // Two-stage silhouette: keep block + front curtain wall + front towers under scaffold.
  ellipse(ctx, 2, 10, 104, 20, [148, 124, 88], { alpha: 0.22 });
  if (t < 0.2) drawSurveyStakes(ctx, dims, prof.seed);
  // Stone foundation strips (front curtain + keep).
  const fT = clamp((t + 0.06) / 0.24, 0.3, 1);
  fillGrad(ctx, [[-96 * fT, 8], [96 * fT, 8], [96 * fT, -3], [-96 * fT, -3]], stone.lit, stone.mid, -3, 8);
  stoneTexture(ctx, [[-96 * fT, 8], [96 * fT, 8], [96 * fT, -3], [-96 * fT, -3]], -96 * fT, 96 * fT, -3, 8, stone, { rowH: 6, colW: 15, seed: 171 });
  line(ctx, -96 * fT, -3, 96 * fT, -3, stone.hi, 1.6, 0.6);
  // Keep foundation.
  if (t > 0.02) {
    const kT = clamp((t + 0.08) / 0.24, 0.4, 1);
    fillGrad(ctx, [[-34 * kT, -8], [50 * kT, -8], [50 * kT, -18], [-34 * kT, -18]], stone.lit, stone.mid, -18, -8);
    stoneTexture(ctx, [[-34 * kT, -8], [50 * kT, -8], [50 * kT, -18], [-34 * kT, -18]], -34 * kT, 50 * kT, -18, -8, stone, { rowH: 5, colW: 13, seed: 172 });
  }
  // Walls rise in two heights: keep (tall) and curtain (60%).
  const wallFrac = t < 0.22 ? 0 : clamp((t - 0.22) / 0.52, 0, 1);
  const roofFrac = t < 0.7 ? 0 : clamp((t - 0.7) / 0.28, 0, 1);
  if (wallFrac > 0.04) {
    // Keep (taller).
    const keepDims = { w: 78, d: 42, h: 92, roofH: 38, bays: 3 };
    drawPartialWalls(ctx, 8, -18, keepDims, wallFrac, mat, pal, prof.seed + 1);
    // Front curtain wall.
    const wallDims = { w: 170, d: 44, h: 58, roofH: 0, bays: 5 };
    drawPartialWalls(ctx, 2, 4, wallDims, wallFrac * 0.86, mat, pal, prof.seed + 2);
    // Front towers rising slightly ahead.
    const twFrac = clamp(wallFrac * 1.1, 0, 1);
    for (const tx of [-80, 84]) {
      const tDims = { w: 38, d: 28, h: 86, roofH: 0, bays: 2 };
      drawPartialWalls(ctx, tx, 4, tDims, twFrac, mat, pal, prof.seed + tx);
    }
  }
  // Keep roof frame / partial roof (keep sits on the base at y=-18).
  const keepDims = { w: 78, d: 42, h: 92, roofH: 38, bays: 3 };
  if (wallFrac >= 0.98) {
    ctx.save();
    ctx.translate(0, -18);
    drawTrussFrame(ctx, keepDims, 8, prof.era, {});
    ctx.restore();
  }
  // Scaffolding towers on keep, curtain and left front tower.
  if (t >= 0.05) {
    const buildTop = -(92 * wallFrac + 38 * roofFrac);
    ctx.save();
    ctx.translate(0, -18);
    drawScaffold(ctx, { cx: 8, baseY: 0, w: 74, d: 40, topY: Math.min(-30, buildTop - 18), bays: 3, crane: t > 0.6 });
    ctx.restore();
    // Curtain scaffold.
    drawScaffold(ctx, { cx: 2, baseY: 8, w: 160, d: 40, topY: Math.min(-26, -58 * wallFrac - 18), bays: 5, crane: false });
    // Watchtower scaffold on left.
    drawScaffold(ctx, { cx: -80, baseY: 8, w: 34, d: 26, topY: Math.min(-24, -84 * wallFrac - 12), bays: 2, crane: false, alpha: 0.95 });
  }
  if (t >= 0.05) drawScaffoldProps(ctx, 50, 22, prof.era, prof.seed, -1);
  // Partial keep roof covering clipped at left.
  if (roofFrac > 0) {
    const clipLimit = 8 - 78 / 2 - 10 + (78 + 26) * roofFrac;
    ctx.save();
    ctx.beginPath();
    ctx.rect(-150, -230, clipLimit + 150, 260);
    ctx.clip();
    hipRoof(ctx, wallGeom(8, -18, 78, 92, 42), 38, 8, roofPal, prof.roofMaterial, { seed: prof.seed + 5, ridgeFrac: 0.42 });
    ctx.restore();
  }
  if (t > 0.82) {
    // Partial front battlements/crenellations growing on curtain.
    const bt = clamp((t - 0.82) / 0.16, 0, 1);
    const y = 8 - 58 * 0.86 - 1;
    drawBattlement(ctx, -84, -84 + 168 * bt, y, 7.2, 12, pal.lit, pal.hi, pal.dark);
  }
}

export function drawConstructionArt(ctx, type, era, buildingId, progress) {
  // A wonder rises in place: its own picture is revealed from the ground up.
  if (drawWonderArt(ctx, type, (constructionBucket(progress) + 1) / (CONSTRUCTION_STEPS + 1))) return;
  const prof = buildingArtProfile(type, era, buildingId);
  const bucket = constructionBucket(progress);
  const t = bucket / (CONSTRUCTION_STEPS - 1);
  if (type === 'farm') {
    drawFarmConstruction(ctx, prof, t);
    return;
  }
  if (type === 'tent') {
    drawTentConstruction(ctx, prof, t);
    return;
  }
  if (type === 'harbor') {
    drawHarborConstruction(ctx, prof, t);
    return;
  }
  if (type === 'mine') {
    drawMineConstruction(ctx, prof, t);
    return;
  }
  if (type === 'castle') {
    drawCastleConstruction(ctx, prof, t);
    return;
  }
  // farm/tent handled; generic shell for everything else, except farm
  drawGenericFrame(ctx, prof, t);
}

// ---------------------------------------------------------------------------
// Ruin art (type + era materials retained; no generic rubble)
// ---------------------------------------------------------------------------

const ROOF_DEBRIS = {
  thatch: { cols: [[224, 194, 128], [190, 156, 96], [146, 112, 70]], shard: 'strand' },
  tile: { cols: [[198, 108, 76], [166, 88, 68], [124, 64, 52]], shard: 'tile' },
  slate: { cols: [[104, 128, 160], [78, 102, 136], [54, 68, 94]], shard: 'plate' },
  metal: { cols: [[88, 140, 132], [66, 116, 114], [126, 158, 150]], shard: 'plate' },
};

function charBeam(ctx, x1, y1, x2, y2, w = 5.2) {
  line(ctx, x1, y1, x2, y2, [48, 36, 32], w, 0.96);
  line(ctx, x1 + 0.6, y1 - 1.2, x2 + 0.6, y2 - 1.2, [112, 84, 66], w * 0.34, 0.7);
  // Char cracks.
  const mx = (x1 + x2) / 2;
  const my = (y1 + y2) / 2;
  line(ctx, mx - 3, my - 1, mx + 3, my + 1.4, [32, 26, 26], w * 0.24, 0.7);
}

function ruinChunk(ctx, x, y, s, pal, seed, rot = null) {
  const a = rot ?? (rnd(seed, 3) - 0.5) * 1.8;
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(a);
  const w = s;
  const h = s * (0.45 + rnd(seed, 5) * 0.3);
  fillPoly(ctx, [[-w / 2, 0], [w / 2, 0], [w / 2 - 1, -h], [-w / 2 + 1, -h]], pal.mid);
  fillPoly(ctx, [[-w / 2, 0], [w / 2, 0], [w / 2 - 1.6, -h * 0.4], [-w / 2 + 1.6, -h * 0.4]], pal.shade, 0.6);
  line(ctx, -w / 2 + 1, -h, w / 2 - 1, -h, pal.hi, 1.2, 0.65);
  strokePoly(ctx, [[-w / 2, 0], [w / 2, 0], [w / 2 - 1, -h], [-w / 2 + 1, -h]], pal.dark, 1.1, true, 0.65);
  ctx.restore();
}

function ruinDebrisBase(ctx, prof, opt = {}) {
  const w = opt.w || 120;
  const d = opt.d || 42;
  const seed = prof.seed;
  const roofPal = roofPalette(prof.roofMaterial, prof.era, prof.finish, seed);
  const wallPal = prof.era >= 4 ? (prof.finish === 2 ? WALLS.stone : WALLS.brick) : prof.era >= 2 ? WALLS.stone : WALLS.timber;
  // Scorched patch.
  ellipse(ctx, 4, 5, w * 0.6, d * 0.56, [66, 58, 52], { alpha: 0.5 });
  ellipse(ctx, -6, 3, w * 0.38, d * 0.34, [42, 38, 36], { alpha: 0.55 });
  // Charred beams.
  const beams = opt.beams ?? 3;
  for (let k = 0; k < beams; k += 1) {
    const bx = -w * 0.38 + rnd(seed, k * 7 + 1) * w * 0.76;
    const by = -10 + rnd(seed, k * 7 + 2) * 14;
    const ang = (k % 2 ? -0.5 : 0.36) + (rnd(seed, k * 7 + 3) - 0.5) * 0.5;
    const len = 26 + rnd(seed, k * 7 + 4) * 30;
    charBeam(ctx, bx, by, bx + Math.cos(ang) * len, by - Math.abs(Math.sin(ang)) * len * 0.6 + 2, 4.2 + rnd(seed, k + 9) * 1.6);
  }
  // Roof material shards.
  const rd = ROOF_DEBRIS[prof.roofMaterial] || ROOF_DEBRIS.tile;
  for (let k = 0; k < 8; k += 1) {
    const px = -w * 0.42 + rnd(seed, k * 11 + 50) * w * 0.84;
    const py = -2 + rnd(seed, k * 11 + 51) * 9;
    const col = rd.cols[k % rd.cols.length];
    if (rd.shard === 'strand') {
      for (let j = 0; j < 4; j += 1) line(ctx, px, py - 2, px + 5 + j * 1.5, py + 2 + (j % 2), col, 1.8, 0.82);
    } else if (rd.shard === 'tile') {
      ctx.save();
      ctx.translate(px, py);
      ctx.rotate((rnd(seed, k + 70) - 0.5) * 1.4);
      fillPoly(ctx, [[-5, 0], [5, 0], [4, -4], [0, -5.4], [-4, -4]], col);
      line(ctx, -4, -1, 4, -1, shade(col, 42), 0.9, 0.6);
      ctx.restore();
    } else {
      ctx.save();
      ctx.translate(px, py);
      ctx.rotate((rnd(seed, k + 70) - 0.5) * 1.2);
      fillPoly(ctx, [[-6, 0], [6, -1], [5, -4.2], [-5, -3.4]], col);
      line(ctx, -5, -3.4, 5, -4.2, shade(col, 46), 1.0, 0.65);
      ctx.restore();
    }
  }
  // Masonry / timber chunks.
  const chunkN = opt.chunks ?? 10;
  for (let k = 0; k < chunkN; k += 1) {
    const ang = rnd(seed, k * 13 + 90) * TAU;
    const rr = Math.sqrt(rnd(seed, k * 13 + 91));
    const px = Math.cos(ang) * w * 0.44 * rr;
    const py = 2 + Math.sin(ang) * d * 0.26 * rr - (k % 3);
    const s = 5 + rnd(seed, k * 13 + 92) * 9;
    ruinChunk(ctx, px, py, s, wallPal, seed + k);
  }
  void roofPal;
}

function ruinWall(ctx, x, baseY, w, h, mat, pal, seed, opt = {}) {
  // Broken wall fragment with jagged top edge and exposed side.
  const n = Math.max(4, Math.round(w / 12));
  const pts = [];
  const sideW = opt.sideW ?? 9;
  pts.push([x - w / 2, baseY]);
  pts.push([x - w / 2, baseY - h]);
  for (let k = 1; k <= n; k += 1) {
    const t = k / (n + 1);
    const px = x - w / 2 + w * t;
    const drop = rnd(seed, k * 5 + 1) * (opt.jag ?? 18) + Math.sin(t * Math.PI) * (opt.crest ?? 0);
    pts.push([px, baseY - h + drop]);
  }
  pts.push([x + w / 2, baseY - h * (0.55 + rnd(seed, 99) * 0.3)]);
  pts.push([x + w / 2, baseY]);
  // Side sliver.
  fillPoly(ctx, [[x + w / 2, baseY], [x + w / 2 + sideW, baseY - sideW * 0.36], [x + w / 2 + sideW, baseY - h * 0.72 - sideW * 0.36], [x + w / 2, baseY - h * 0.72]], pal.shade);
  const yTop = Math.min(...pts.map((p) => p[1]));
  fillGrad(ctx, pts, pal.lit, pal.mid, yTop, baseY);
  if (mat === 'brick') brickTexture(ctx, pts, x - w / 2, x + w / 2, yTop, baseY, pal, { rowH: 7, colW: 12, seed });
  else if (mat === 'planks' || mat === 'timber') {
    plankTexture(ctx, pts, x - w / 2, x + w / 2, yTop, baseY, pal, { seed, vertical: true, step: 8 });
  } else {
    stoneTexture(ctx, pts, x - w / 2, x + w / 2, yTop, baseY, pal, { rowH: 10, colW: 15, seed });
  }
  strokePoly(ctx, pts, pal.dark, 1.8, true, 0.7);
  // Broken top highlights.
  for (let k = 1; k < pts.length - 2; k += 1) {
    line(ctx, pts[k - 1][0], pts[k - 1][1], pts[k][0], pts[k][1], pal.hi, 1.4, 0.55);
  }
  // Cracks & soot.
  line(ctx, x - w * 0.16, baseY - h * 0.72, x - w * 0.05, baseY - h * 0.38, pal.dark, 1.5, 0.55);
  ellipse(ctx, x + w * 0.1, baseY - h * 0.35, w * 0.26, h * 0.34, [40, 36, 34], { alpha: 0.24 });
  return { topY: yTop, pts };
}

function ruinTower(ctx, cx, baseY, w, h, mat, pal, seed, opt = {}) {
  const xL = cx - w / 2;
  const xR = cx + w / 2;
  const sideW = w * 0.34;
  const sideH = h * 0.14;
  const n = 4;
  const pts = [[xL, baseY], [xL, baseY - h * 0.82]];
  for (let k = 1; k < n; k += 1) {
    const t = k / n;
    pts.push([xL + w * t, baseY - h * (0.6 + rnd(seed, k * 7) * 0.34)]);
  }
  pts.push([xR, baseY - h * 0.88]);
  pts.push([xR, baseY]);
  fillPoly(ctx, [[xR, baseY], [xR + sideW, baseY - sideH], [xR + sideW, baseY - h * 0.7], [xR, baseY - h * 0.88]], pal.shade);
  fillGrad(ctx, pts, pal.lit, pal.mid, baseY - h, baseY);
  if (mat === 'brick') brickTexture(ctx, pts, xL, xR, baseY - h, baseY, pal, { rowH: 7, colW: 12, seed });
  else stoneTexture(ctx, pts, xL, xR, baseY - h, baseY, pal, { rowH: 10, colW: 14, seed });
  strokePoly(ctx, pts, pal.dark, 1.8, true, 0.7);
  // Broken top chunks / exposed soot.
  for (let k = 1; k < n; k += 1) {
    line(ctx, pts[k][0] - 6, pts[k][1] + 1, pts[k][0] + 6, pts[k][1] - 1, pal.hi, 1.5, 0.55);
  }
  ellipse(ctx, cx, baseY - h * 0.36, w * 0.42, h * 0.3, [42, 38, 36], { alpha: 0.28 });
  // Broken window slit.
  roundRect(ctx, cx - 2.6, baseY - h * 0.62, 5.2, 14, 2.4, [42, 42, 50]);
  return { topY: baseY - h, sideW };
}

function drawRuinTent(ctx, prof) {
  const e = prof.era;
  const f = prof.finish;
  const canvasCols = e <= 1 ? [[224, 200, 160], [178, 150, 116]] : e === 2 ? [C.redCloth, C.creamCloth] : e === 3 ? [[164, 72, 62], C.creamCloth] : e === 4 ? [C.blueCloth, C.creamCloth] : [C.tealCloth, C.creamCloth];
  ruinDebrisBase(ctx, prof, { w: 70, d: 30, chunks: 5, beams: 2 });
  ellipse(ctx, -2, 5, 36, 8, [122, 108, 88], { alpha: 0.45 });
  // Leaning broken poles.
  line(ctx, -20, 4, 16, -52, WALLS.darkTimber.dark, 4.0, 0.95);
  line(ctx, -21, 4, 15, -52, WALLS.timber.hi, 1.0, 0.55);
  line(ctx, 24, 4, -6, -34, WALLS.darkTimber.dark, 3.6, 0.95);
  // Torn canvas draped from the leaning pole.
  if (e <= 1) {
    fillPoly(ctx, [[-16, -44], [6, -4], [-10, 2], [-30, -18]], canvasCols[0]);
    fillPoly(ctx, [[6, -4], [16, -36], [26, -22], [14, 4]], canvasCols[1]);
    fillPoly(ctx, [[-16, -44], [-4, -22], [-18, -8], [-30, -18]], shade(canvasCols[0], -40), 0.7);
    line(ctx, -16, -44, 6, -4, [130, 102, 76], 1.4, 0.6);
  } else {
    // Torn striped shreds.
    for (let k = 0; k < 4; k += 1) {
      const x0 = -18 + k * 9;
      fillPoly(ctx, [[x0, -40 + k * 5], [x0 + 7, -38 + k * 5], [x0 + 4 + (k % 2 ? 5 : -2), -8 + k * 2], [x0 - 2, -12 + k * 2]], canvasCols[k % 2], 0.9);
    }
    strokePoly(ctx, [[-18, -42], [16, -52]], [120, 94, 70], 2.2, false, 0.7);
  }
  // Cold fire ring + scattered bundle/crate.
  ellipse(ctx, 28, 6, 13, 4.4, [104, 96, 88]);
  for (let k = 0; k < 5; k += 1) ellipse(ctx, 28 + Math.cos(k * 1.26) * 11, 5 + Math.sin(k * 1.26) * 3.2, 3.2, 2.4, [150, 144, 134]);
  ellipse(ctx, 28, 5, 6.4, 2.4, [60, 54, 52]);
  ellipse(ctx, 27, 4.4, 2.4, 1.2, [120, 80, 60]);
  if (e <= 1) {
    fillPoly(ctx, [[-42, 6], [-26, 3], [-24, -6], [-40, -3]], [156, 120, 78], 0.9);
    line(ctx, -40, 1, -26, -2, [100, 74, 52], 1.6, 0.6);
  } else {
    ruinChunk(ctx, -38, 6, 12, e >= 4 ? WALLS.stone : WALLS.timber, prof.seed + 31);
    ellipse(ctx, -44, 5, 7, 5, canvasCols[1], { alpha: 0.85 });
  }
  void f;
}

function drawRuinHouse(ctx, prof) {
  const e = prof.era;
  const f = prof.finish;
  const roofPal = roofPalette(prof.roofMaterial, e, f, prof.seed);
  const wallName = e >= 4 ? (f === 2 ? 'stoneWarm' : 'brick') : e === 3 ? 'stoneWarm' : 'plasterWarm';
  const pal = wallPalette(wallName, f);
  const mat = wallName === 'brick' ? 'brick' : (wallName === 'plasterWarm' && e < 3) ? 'planks' : 'stone';
  ruinDebrisBase(ctx, prof, { w: 112, d: 48, chunks: 12, beams: 4 });
  // L-shaped broken walls: taller left wall + lower right with door gap.
  ruinWall(ctx, -22, 4, 58, 46 + (e >= 3 ? 10 : 0), mat, pal, prof.seed + 11, { sideW: 12, jag: 16, crest: 8 });
  ruinWall(ctx, 36, 4, 34, 28 + (e >= 3 ? 6 : 0), mat, pal, prof.seed + 12, { sideW: 9, jag: 12 });
  // Broken doorway / window openings.
  if (e >= 1) {
    fillPoly(ctx, [[-38, -8], [-26, -9], [-26, -30], [-38, -30]], [44, 38, 38]);
    line(ctx, -38, -30, -26, -30, pal.dark, 2.6, 0.9);
    // Surviving window mullion fragment.
    if (e >= 2) {
      fillPoly(ctx, [[-10, -18], [2, -19], [2, -34], [-10, -33]], [48, 44, 50]);
      line(ctx, -4, -19, -4, -33, WALLS.darkTimber.dark, 1.8, 0.85);
    }
  }
  // Toppled chimney stump for chimneyed eras.
  if (e >= 1) {
    const chMat = e >= 4 ? (f === 2 ? 'stone' : 'brick') : 'stone';
    const chPal = chMat === 'brick' ? WALLS.brickDark : WALLS.stoneCool;
    fillGrad(ctx, [[24, -26], [38, -27], [36, -68], [25, -66]], chPal.lit, chPal.mid, -68, -26);
    if (chMat === 'brick') brickTexture(ctx, [[24, -26], [38, -27], [36, -68], [25, -66]], 24, 38, -68, -26, chPal, { rowH: 6, colW: 9, seed: 88 });
    else stoneTexture(ctx, [[24, -26], [38, -27], [36, -68], [25, -66]], 24, 38, -68, -26, chPal, { rowH: 8, colW: 10, seed: 88 });
    line(ctx, 25, -67, 36, -69, chPal.hi, 2.4, 0.8);
    ellipse(ctx, 30.5, -70, 5.6, 2.2, [44, 36, 36]);
    // Fallen cap stone.
    ruinChunk(ctx, 52, 8, 12, chPal, prof.seed + 41, 0.4);
  }
  // Soot streaks on wall and tumbled gable piece.
  fillPoly(ctx, [[-46, -8], [-28, -28], [-10, -6]], [56, 48, 44], 0.28);
  // Slight roof shards bigger.
  if (e >= 2) {
    ctx.save();
    ctx.translate(-52, 8);
    ctx.rotate(-0.25);
    fillPoly(ctx, [[-14, 0], [14, -2], [10, -8], [-10, -6]], roofPal.main);
    line(ctx, -12, -2, 12, -4, roofPal.hi, 1.2, 0.5);
    ctx.restore();
  }
}

function drawRuinFarm(ctx, prof) {
  const e = prof.era;
  const f = prof.finish;
  ruinDebrisBase(ctx, prof, { w: 74, d: 30, chunks: 4, beams: 2 });
  // Damaged plot strip.
  fillPoly(ctx, [[-36, 8], [30, 4], [40, -6], [-26, -4]], [146, 114, 78], 0.82);
  for (let k = 0; k < 4; k += 1) line(ctx, -30 + k * 2, 2 + k * 1.4, 30 - k, -2 + k * 1.2, [104, 76, 50], 2.0, 0.65);
  // Leaning broken scarecrow.
  line(ctx, 4, 4, 22, -46, WALLS.darkTimber.dark, 4.0, 0.95);
  line(ctx, 3, 4, 21, -46, WALLS.timber.hi, 1.0, 0.55);
  line(ctx, 2, -28, 40, -18, WALLS.darkTimber.dark, 3.8, 0.9);
  // Torn tunic hanging.
  const tunic = e >= 4 ? [88, 112, 146] : [188, 94, 66];
  fillPoly(ctx, [[8, -36], [26, -40], [30, -20], [20, -12], [6, -18]], tunic, 0.95);
  fillPoly(ctx, [[6, -18], [20, -12], [14, -2], [2, -6]], shade(tunic, -34), 0.9);
  // Straw ends.
  for (let k = 0; k < 4; k += 1) line(ctx, 38 + k * 2, -18 - k, 48 + k * 2, -12 - k * 2, [226, 192, 110], 2.0, 0.9);
  // Hat fallen on ground, sack head askew.
  ellipse(ctx, 22, 3, 17, 5, e === 5 ? C.iron : e >= 4 ? [88, 108, 142] : [196, 154, 86], { stroke: [92, 70, 48], sw: 1.2 });
  ellipse(ctx, 20, 0, 8, 6, [206, 178, 128], { alpha: 0.9 });
  // Collapsed hay bale + scattered straw.
  drawHayBale(ctx, -24, 6, 0.74, [218, 184, 106]);
  for (let k = 0; k < 8; k += 1) {
    const px = -38 + rnd(prof.seed, k + 20) * 70;
    const py = 2 + rnd(prof.seed, k + 30) * 7;
    line(ctx, px, py, px + 6, py - 2, [226, 194, 114], 1.6, 0.82);
  }
  // Broken fence post / well stones for later eras.
  if (e >= 4) {
    ruinChunk(ctx, 46, 9, 12, WALLS.stone, prof.seed + 51, 0.2);
    ruinChunk(ctx, -48, 8, 10, WALLS.stone, prof.seed + 52, -0.3);
    ellipse(ctx, 46, 4, 8, 3.2, [54, 58, 62], { alpha: 0.8 });
  }
  void f;
}

function drawRuinLumber(ctx, prof) {
  const pal = prof.era >= 4 ? WALLS.stone : prof.era >= 2 ? WALLS.plasterWarm : WALLS.timber;
  const mat = prof.era >= 4 ? 'stone' : 'planks';
  ruinDebrisBase(ctx, prof, { w: 124, d: 48, chunks: 9, beams: 4 });
  // Collapsed shed wall corner + leaning roof slab.
  ruinWall(ctx, -22, 4, 50, 40, mat, pal, prof.seed + 13, { sideW: 11, jag: 18, crest: 4 });
  const rq = [[-48, -34], [14, -46], [44, -18], [-14, -6]];
  fillGrad(ctx, rq, roofPalette(prof.roofMaterial, prof.era, prof.finish, prof.seed).mid, roofPalette(prof.roofMaterial, prof.era, prof.finish, prof.seed).shade, -46, -6);
  if (prof.roofMaterial === 'thatch') {
    for (let k = 0; k < 5; k += 1) line(ctx, -44 + k * 2, -30 + k * 4, 12 + k * 3, -42 + k * 4, [146, 112, 68], 1.4, 0.55);
  }
  strokePoly(ctx, rq, [64, 48, 40], 2.2, true, 0.85);
  // Charred logs pile.
  drawLog(ctx, 28, 2, 28, 5.0, LOGS[2], { ang: -0.14 });
  drawLog(ctx, 36, -6, 26, 4.4, [112, 82, 58], { ang: -0.2 });
  drawLog(ctx, 22, 9, 26, 4.2, LOGS[1], { ang: 0.1 });
  // Broken saw blade & stump with axe (retains lumber use).
  fillPoly(ctx, [[-42, 10], [-18, 4], [-12, 8], [-36, 14]], [158, 164, 172]);
  for (let k = 0; k < 5; k += 1) line(ctx, -40 + k * 5, 9 - k * 0.8, -39 + k * 5, 6 - k * 0.8, [96, 100, 108], 1.4, 0.65);
  ellipse(ctx, 52, 9, 10, 5.4, [104, 78, 54], { stroke: [62, 46, 36], sw: 1.2 });
  line(ctx, 50, 6, 64, -18, WALLS.timber.dark, 3.2, 0.92);
  fillPoly(ctx, [[62, -18], [76, -22], [72, -8], [62, -10]], [186, 192, 200], 0.9);
  // Scattered planks.
  fillPoly(ctx, [[-60, 12], [-24, 8], [-18, 11], [-54, 15]], [170, 128, 82]);
  fillPoly(ctx, [[-56, 8], [-22, 3], [-18, 6], [-52, 11]], [154, 114, 72]);
}

function drawRuinMine(ctx, prof) {
  const rockPal = { lit: [184, 170, 150], mid: [140, 128, 114], shade: [98, 92, 90], dark: [64, 60, 62], hi: [218, 204, 186] };
  ruinDebrisBase(ctx, prof, { w: 112, d: 42, chunks: 11, beams: 3 });
  // Collapsed rock mound shutting the adit.
  drawRock(ctx, -12, 4, 74, 62, rockPal, prof.seed + 2);
  drawRock(ctx, -42, 4, 46, 48, rockPal, prof.seed + 3);
  drawRock(ctx, 20, 4, 50, 52, rockPal, prof.seed + 5);
  // Bent / snapped adit timber frame.
  line(ctx, -30, 4, -22, -42, WALLS.timber.dark, 5.2, 0.95);
  line(ctx, -31.2, 4, -23.2, -42, WALLS.timber.hi, 1.2, 0.55);
  line(ctx, 20, 4, 30, -34, WALLS.darkTimber.dark, 5.0, 0.95);
  line(ctx, -28, -38, 8, -28, WALLS.darkTimber.dark, 4.6, 0.95);
  line(ctx, -27, -39.4, 8, -29.4, WALLS.timber.hi, 1.1, 0.5);
  // Dark fissure under collapsed beam.
  fillPoly(ctx, [[-16, 2], [-8, -26], [4, -20], [2, 2]], [26, 22, 26]);
  // Broken rails + tipped cart.
  line(ctx, -18, 8, -68, 16, [96, 88, 84], 2.8, 0.9);
  line(ctx, -18, 13, -68, 21, [96, 88, 84], 2.8, 0.9);
  ctx.save();
  ctx.translate(-46, 9);
  ctx.rotate(-0.32);
  drawMineCart(ctx, 0, 0, 0.84, { body: [112, 98, 88], ore: [150, 140, 130], nugget: null });
  ctx.restore();
  // Scattered ore lumps / pickaxe.
  for (let k = 0; k < 6; k += 1) ruinChunk(ctx, 30 + k * 5, 10 + (k % 2) * 3, 6, { lit: [190, 160, 110], mid: [140, 118, 88], shade: [88, 76, 66], dark: [62, 54, 48], hi: [230, 200, 150] }, prof.seed + k, k);
  line(ctx, 44, 12, 56, -18, WALLS.timber.dark, 3.4, 0.9);
  line(ctx, 44, -14, 68, -22, [154, 160, 168], 3.6, 0.9);
  ellipse(ctx, 58, 12, 20, 5, [60, 54, 50], { alpha: 0.2 });
}

function drawRuinStorage(ctx, prof) {
  const e = prof.era;
  const f = prof.finish;
  const wallName = e >= 4 ? (f === 2 ? 'stone' : 'brick') : e >= 2 ? 'plasterWarm' : 'planks';
  const pal = wallPalette(wallName, f);
  const mat = wallName === 'brick' ? 'brick' : wallName === 'planks' ? 'planks' : 'stone';
  ruinDebrisBase(ctx, prof, { w: 110, d: 46, chunks: 10, beams: 4 });
  ruinWall(ctx, -16, 4, 62, 42, mat, pal, prof.seed + 15, { sideW: 12, jag: 16, crest: 6 });
  ruinWall(ctx, 34, 4, 30, 24, mat, pal, prof.seed + 16, { sideW: 8, jag: 10 });
  // Collapsed gable opening with dangling door plank.
  fillPoly(ctx, [[-6, 2], [10, 1], [10, -26], [-5, -24]], [42, 34, 32]);
  fillPoly(ctx, [[8, 0], [20, -4], [18, -24], [8, -26]], [120, 84, 56], 0.95);
  line(ctx, 12, -4, 12, -22, [70, 50, 38], 1.8, 0.75);
  // Spilled goods: tipped barrel, burst sack, broken crates.
  fillPoly(ctx, [[-52, 10], [-38, 2], [-28, 6], [-42, 14]], WALLS.darkTimber.mid);
  strokePoly(ctx, [[-52, 10], [-38, 2], [-28, 6], [-42, 14]], WALLS.iron.dark, 1.8, true, 0.8);
  drawBarrel(ctx, 40, 8, 15, 20, { pal: WALLS.darkTimber, hoop: C.iron });
  ellipse(ctx, 42, -10, 7.5, 5.4, [64, 50, 44]);
  drawSack(ctx, -58, 8, 15, 15, [214, 186, 136]);
  fillPoly(ctx, [[-44, 12], [-28, 6], [-22, 12], [-36, 17]], [158, 122, 78]);
  for (let k = 0; k < 7; k += 1) ellipse(ctx, 48 + rnd(prof.seed, k + 80) * 14, 10 + rnd(prof.seed, k + 90) * 5, 2.2, 1.8, [228, 200, 132], { alpha: 0.9 });
}

function drawRuinMarket(ctx, prof) {
  const e = prof.era;
  const f = prof.finish;
  const pal = e >= 4 ? wallPalette(f === 2 ? 'stone' : 'brick', f) : wallPalette('plasterWarm', f);
  const mat = e >= 4 ? (f === 2 ? 'stone' : 'brick') : e >= 2 ? 'stone' : 'planks';
  ruinDebrisBase(ctx, prof, { w: 150, d: 46, chunks: 11, beams: 4 });
  // Collapsed hall wall behind.
  ruinWall(ctx, -22, 2, 82, 38 + (e >= 3 ? 8 : 0), mat, pal, prof.seed + 17, { sideW: 12, jag: 18, crest: 4 });
  if (e >= 3) {
    ruinWall(ctx, 28, 2, 44, 26, mat, pal, prof.seed + 18, { sideW: 9, jag: 12 });
  }
  // Toppled stall frames & torn striped awnings.
  const c1 = e <= 1 ? [184, 144, 90] : e === 2 ? C.redCloth : e === 3 ? [164, 72, 62] : e === 4 ? C.redCloth : C.tealCloth;
  const c2 = C.creamCloth;
  line(ctx, -52, 10, -20, -34, WALLS.darkTimber.dark, 3.8, 0.92);
  line(ctx, -26, 10, -54, -12, WALLS.darkTimber.dark, 3.4, 0.9);
  // Sagging torn awning.
  fillPoly(ctx, [[-66, -20], [-28, -30], [-16, -14], [-40, -6], [-58, -4]], c1, 0.92);
  for (let k = 0; k < 4; k += 1) {
    fillPoly(ctx, [[-62 + k * 11, -20 - k * 2], [-57 + k * 11, -22 - k * 2], [-48 + k * 11, -8 - k], [-53 + k * 11, -6 - k]], c2, 0.9);
  }
  strokePoly(ctx, [[-66, -20], [-28, -30]], shade(c1, 44), 2.2, false, 0.8);
  // Second torn awning right.
  fillPoly(ctx, [[20, -14], [48, -20], [62, -4], [36, 2]], e >= 3 ? C.blueCloth : c2, 0.82);
  line(ctx, 24, 4, 44, -18, WALLS.darkTimber.dark, 3.2, 0.9);
  line(ctx, 56, 8, 28, -22, WALLS.darkTimber.dark, 3.0, 0.9);
  // Spilled baskets, produce & crates.
  drawBasket(ctx, 8, 12, 16, 9, { produce: [[196, 84, 64], [226, 180, 94], [126, 154, 88], [208, 122, 74]] });
  drawCrate(ctx, 50, 10, 16, { pal: WALLS.timber });
  drawBarrel(ctx, -2, 10, 13, 17, { pal: WALLS.darkTimber, hoop: C.iron });
  for (let k = 0; k < 9; k += 1) {
    ellipse(ctx, -36 + rnd(prof.seed, k + 100) * 96, 8 + rnd(prof.seed, k + 110) * 8, 2.4, 2.0, [[206, 86, 64], [232, 190, 96], [126, 164, 86]][k % 3], { alpha: 0.9 });
  }
}

function drawRuinWorkshop(ctx, prof) {
  const e = prof.era;
  const f = prof.finish;
  const wallName = e >= 4 ? (f === 2 ? 'stone' : 'brick') : e >= 2 ? 'plasterWarm' : 'planks';
  const pal = wallPalette(wallName, f);
  const mat = wallName === 'brick' ? 'brick' : wallName === 'planks' ? 'planks' : 'stone';
  ruinDebrisBase(ctx, prof, { w: 118, d: 46, chunks: 10, beams: 4 });
  ruinWall(ctx, -24, 4, 58, 42, mat, pal, prof.seed + 19, { sideW: 12, jag: 16, crest: 4 });
  ruinWall(ctx, 34, 4, 32, 24, mat, pal, prof.seed + 20, { sideW: 8, jag: 10 });
  // Collapsed workbench & broken planks.
  fillPoly(ctx, [[-40, 12], [4, 4], [12, 9], [-32, 17]], [172, 128, 82]);
  line(ctx, -34, 13, -34, 0, WALLS.darkTimber.dark, 3.6, 0.9);
  // Toppled gear / wheel: retains workshop identity.
  ctx.save();
  ctx.translate(36, 0);
  ctx.rotate(-0.5);
  drawWheel(ctx, 0, 0, 17, { spokes: 8, phase: 0.3 });
  ctx.restore();
  ctx.save();
  ctx.translate(-52, 8);
  ctx.rotate(0.4);
  drawCog(ctx, 0, 0, 12, 9, [128, 108, 82], [196, 168, 118]);
  ctx.restore();
  // Fallen tools & beam.
  line(ctx, 8, 14, 40, 10, [186, 192, 200], 2.6, 0.9);
  fillPoly(ctx, [[36, 7], [48, 6], [49, 13], [37, 14]], [152, 158, 166]);
  charBeam(ctx, 10, 8, 58, -4, 4.0);
}

function drawRuinBlacksmith(ctx, prof) {
  const e = prof.era;
  const f = prof.finish;
  const wallName = e >= 4 ? (f === 2 ? 'stone' : 'brick') : 'stoneWarm';
  const pal = wallPalette(wallName, f);
  const mat = wallName === 'brick' ? 'brick' : 'stone';
  ruinDebrisBase(ctx, prof, { w: 104, d: 44, chunks: 11, beams: 3, beamsCount: 2 });
  // Collapsed forge building walls.
  ruinWall(ctx, -16, 4, 56, 40, mat, pal, prof.seed + 21, { sideW: 11, jag: 16, crest: 6 });
  ruinWall(ctx, 30, 4, 30, 26, mat, pal, prof.seed + 22, { sideW: 8, jag: 10 });
  // Fallen stone chimney / forge hood stump.
  const chPal = mat === 'brick' ? WALLS.brickDark : WALLS.stoneCool;
  ruinTower(ctx, 8, 4, 24, 58, mat === 'brick' ? 'brick' : 'stone', chPal, prof.seed + 23);
  ellipse(ctx, 8, -18, 8, 6, [34, 30, 30], { alpha: 0.55 });
  // Cold ruined forge mouth: soot, charcoal, no live glow.
  drawForgeGlow(ctx, -36, 4, 22, 24, { frame: [70, 62, 58], rim: [150, 138, 120], ground: false });
  ctx.save();
  ctx.fillStyle = 'rgba(34,30,32,0.55)';
  ctx.beginPath();
  ctx.rect(-54, -24, 36, 30);
  ctx.fill();
  ctx.restore();
  ellipse(ctx, -38, -4, 3.2, 2.4, [112, 62, 44], { alpha: 0.65 });
  // Fallen anvil & trough, coal spill.
  ctx.save();
  ctx.translate(38, 8);
  ctx.rotate(0.85);
  drawAnvil(ctx, 0, 0, 0.96, { iron: [96, 92, 96], hi: [196, 190, 182] });
  ctx.restore();
  fillPoly(ctx, [[-62, 12], [-40, 8], [-34, 12], [-54, 17]], [116, 86, 62]);
  for (let k = 0; k < 8; k += 1) ellipse(ctx, -6 + rnd(prof.seed, k + 120) * 30, 10 + rnd(prof.seed, k + 130) * 6, 3.6, 2.8, k % 2 ? [46, 42, 46] : [66, 60, 62], { stroke: [26, 24, 28], sw: 0.8 });
}

function drawRuinBarracks(ctx, prof) {
  const e = prof.era;
  const f = prof.finish;
  const wallName = e >= 4 ? (f === 2 ? 'brick' : 'stoneWarm') : e >= 2 ? 'plasterWarm' : 'planks';
  const pal = wallPalette(wallName, f);
  const mat = wallName === 'brick' ? 'brick' : wallName === 'planks' ? 'planks' : 'stone';
  ruinDebrisBase(ctx, prof, { w: 138, d: 50, chunks: 12, beams: 4 });
  ruinWall(ctx, -18, 4, 78, 44 + (e >= 3 ? 8 : 0), mat, pal, prof.seed + 24, { sideW: 13, jag: 18, crest: 8 });
  ruinWall(ctx, 44, 4, 36, 28, mat, pal, prof.seed + 25, { sideW: 9, jag: 12 });
  // Broken central gateway.
  const gx = -4;
  fillPoly(ctx, [[gx - 15, 2], [gx - 15, -28], [gx, -38], [gx + 15, -28], [gx + 15, 2]], [40, 34, 36]);
  strokePoly(ctx, [[gx - 17, 4], [gx - 17, -29], [gx, -40], [gx + 17, -29], [gx + 17, 4]], pal.hi, 2.2, false, 0.65);
  charBeam(ctx, gx - 16, -26, gx + 18, -6, 4.2);
  // Fallen shields, spears stuck in ground, torn banner.
  drawShield(ctx, -52, 8, 0.95, [158, 74, 62], [184, 152, 96], 0);
  ctx.save();
  ctx.translate(24, 9);
  ctx.rotate(0.9);
  drawShield(ctx, 0, 0, 0.9, [82, 106, 146], [184, 152, 96], 1);
  ctx.restore();
  for (const [sx, lean] of [[-68, -0.28], [-58, 0.18], [60, 0.3], [72, -0.12]]) {
    line(ctx, sx, 12, sx + lean * 54, -42, WALLS.timber.dark, 2.8, 0.92);
    fillPoly(ctx, [[sx + lean * 54 - 3, -42], [sx + lean * 54, -54], [sx + lean * 54 + 3, -42]], [188, 194, 202]);
  }
  // Torn banner on leaning pole.
  line(ctx, 76, 12, 58, -54, WALLS.darkTimber.dark, 3.8, 0.95);
  fillPoly(ctx, [[60, -52], [34, -40], [40, -30], [52, -34], [60, -28]], [156, 72, 64], 0.88);
  line(ctx, 54, -48, 42, -38, C.gold, 1.8, 0.7);
  // Fallen dummy / crates.
  ruinChunk(ctx, 0, 14, 15, mat === 'planks' ? WALLS.timber : pal, prof.seed + 33, 0.2);
}

function drawRuinWatchtower(ctx, prof) {
  const e = prof.era;
  const f = prof.finish;
  const mat = e >= 5 ? (f === 2 ? 'stone' : 'brick') : e >= 4 && f === 2 ? 'brick' : 'stone';
  const palName = e <= 1 ? 'stoneWarm' : e >= 5 && mat === 'brick' ? 'brickDark' : 'stoneCool';
  const pal = wallPalette(palName, f);
  ruinDebrisBase(ctx, prof, { w: 78, d: 36, chunks: 10, beams: 4 });
  // Broken tower shaft stump: retains watchtower silhouette.
  const stumpH = e === 0 ? 38 : e <= 2 ? 52 : 64;
  if (e === 0) {
    // Fallen timber post legs + platform.
    for (const [x0, x1] of [[-26, -10], [24, 4], [-10, 8], [32, 22]]) {
      line(ctx, x0, 4, x1 + 4, -stumpH, WALLS.timber.dark, 4.6, 0.95);
      line(ctx, x0 - 1, 4, x1 + 3, -stumpH, WALLS.timber.hi, 1.0, 0.5);
    }
    charBeam(ctx, -30, -28, 30, -18, 4.4);
    fillPoly(ctx, [[-26, -30], [20, -38], [34, -28], [-12, -20]], [176, 134, 86], 0.92);
    strokePoly(ctx, [[-26, -30], [20, -38], [34, -28], [-12, -20]], [86, 62, 44], 2.0, true, 0.8);
    // Broken rungs / ladder.
    for (let k = 0; k < 3; k += 1) line(ctx, -40 + k * 3, 10 - k * 8, -24 + k * 3, 8 - k * 8, WALLS.timber.dark, 2.6, 0.88);
  } else {
    const w = e <= 2 ? 40 : 44;
    ruinTower(ctx, 0, 4, w, stumpH, mat, pal, prof.seed + 27);
    // Jagged exposed core + hanging broken platform beams.
    charBeam(ctx, -w / 2 + 2, -stumpH + 12, 6, -stumpH - 6, 4.2);
    charBeam(ctx, w / 2 - 4, -stumpH + 16, 12, -stumpH + 2, 3.6);
    fillPoly(ctx, [[-14, -stumpH + 10], [10, -stumpH + 4], [16, -stumpH - 6], [-8, -stumpH - 2]], [54, 46, 44], 0.75);
  }
  // Fallen roof pieces from the cone (roof debris larger).
  const roofPal = roofPalette(prof.roofMaterial, e, f, prof.seed);
  ctx.save();
  ctx.translate(38, 10);
  ctx.rotate(0.5);
  fillPoly(ctx, [[-18, 0], [10, -6], [16, 2], [-10, 8]], roofPal.main);
  line(ctx, -14, 1, 9, -4, roofPal.hi, 1.4, 0.6);
  strokePoly(ctx, [[-18, 0], [10, -6], [16, 2], [-10, 8]], roofPal.deep, 1.8, true, 0.8);
  ctx.restore();
  // Bent flag pole with torn pennant.
  line(ctx, -30, 8, -46, -48, WALLS.darkTimber.dark, 3.4, 0.95);
  line(ctx, -46, -48, -28, -34, WALLS.darkTimber.dark, 3.0, 0.9);
  fillPoly(ctx, [[-30, -36], [-8, -28], [-14, -20], [-26, -26], [-32, -22]], [166, 78, 64], 0.85);
}

function drawRuinHarbor(ctx, prof) {
  const e = prof.era;
  const f = prof.finish;
  const wallName = e >= 4 ? (f === 2 ? 'stone' : 'brick') : e >= 2 ? 'stoneWarm' : 'planks';
  const pal = wallPalette(wallName, f);
  const mat = wallName === 'brick' ? 'brick' : wallName === 'planks' ? 'planks' : 'stone';
  const roofPal = roofPalette(prof.roofMaterial, e, f, prof.seed);
  const roofPalB = roofPalette(prof.roofMaterial, e, f, prof.seed);
  // Water around broken pier.
  ellipse(ctx, 2, 11, 76, 10, C.water, { alpha: 0.42 });
  ellipse(ctx, -8, 13, 44, 4, C.waterLight, { alpha: 0.5 });
  ruinDebrisBase(ctx, prof, { w: 110, d: 42, chunks: 11, beams: 4 });
  // Collapsed warehouse wall.
  ruinWall(ctx, -30, 2, 54, 38, mat, pal, prof.seed + 28, { sideW: 11, jag: 16, crest: 4 });
  ruinWall(ctx, 6, 2, 26, 22, mat, pal, prof.seed + 29, { sideW: 7, jag: 10 });
  // Broken pier piles and skewed planks.
  for (const [px, py, ph, tilt] of [[-66, 6, 20, -0.1], [-46, 8, 14, 0.16], [-10, 8, 18, -0.08], [26, 10, 12, 0.2], [54, 10, 16, -0.14]]) {
    const dx = Math.sin(tilt) * ph;
    line(ctx, px, py + 12, px + dx, py + 12 - ph, WALLS.darkTimber.dark, 5.6, 0.95);
    line(ctx, px - 1.3, py + 12, px - 1.3 + dx, py + 12 - ph, WALLS.timber.hi, 1.3, 0.55);
    ellipse(ctx, px, py + 13, 6.2, 2.4, C.waterLight, { alpha: 0.75 });
  }
  fillPoly(ctx, [[-70, 4], [-22, -4], [8, 6], [-36, 14]], [154, 114, 76], 0.95);
  line(ctx, -68, 5, -36, 1, [206, 164, 108], 1.4, 0.6);
  line(ctx, -36, 14, 6, 7, [82, 60, 44], 2.0, 0.8);
  charBeam(ctx, -52, 2, -14, -4, 3.8);
  // Capsized boat: hull half-sunk with broken mast.
  ctx.save();
  ctx.translate(46, 10);
  ctx.rotate(0.34);
  fillPoly(ctx, [[-26, 0], [24, -6], [32, -18], [20, -12], [-20, -8], [-32, -10]], e <= 1 ? [142, 100, 68] : e === 5 ? [108, 96, 88] : [150, 98, 70]);
  line(ctx, -28, -3, 26, -10, [206, 168, 112], 1.8, 0.65);
  line(ctx, 0, -8, 14, -42, WALLS.darkTimber.dark, 3.2, 0.9);
  ctx.restore();
  line(ctx, 50, 14, 76, 6, [96, 74, 56], 3.4, 0.85);
  // Torn sail & rope coils, floating crate.
  fillPoly(ctx, [[56, 8], [82, 4], [78, 14], [64, 16]], C.creamCloth, 0.8);
  ellipse(ctx, -48, 12, 10, 4, [190, 162, 116]);
  ellipse(ctx, -48, 11.4, 6.4, 2.4, [120, 92, 64]);
  ruinChunk(ctx, 20, 16, 13, WALLS.timber, prof.seed + 44, 0.1);
  line(ctx, 30, 12, 42, 12, C.waterLight, 2.2, 0.7);
  void roofPal; void roofPalB;
}

function drawRuinTownHall(ctx, prof) {
  const e = prof.era;
  const f = prof.finish;
  const wallName = e >= 4 ? (f === 2 ? 'brick' : 'stoneWarm') : e >= 2 ? 'stone' : e >= 1 ? 'plasterWarm' : 'timber';
  const pal = wallPalette(wallName, f);
  const mat = wallName === 'timber' ? 'planks' : wallName === 'brick' ? 'brick' : 'stone';
  ruinDebrisBase(ctx, prof, { w: 152, d: 52, chunks: 14, beams: 5 });
  // Cracked platform steps.
  fillPoly(ctx, [[-78, 8], [74, 5], [86, -4], [-66, -2]], [166, 156, 140], 0.9);
  line(ctx, -24, -2, -8, 7, [78, 70, 64], 2.2, 0.75);
  line(ctx, 26, 4, 42, -3, [78, 70, 64], 2.0, 0.7);
  line(ctx, -78, 8, 74, 5, [226, 214, 190], 1.8, 0.62);
  // Collapsed hall walls.
  ruinWall(ctx, -20, 2, 86, 44 + (e >= 3 ? 8 : 0), mat, pal, prof.seed + 30, { sideW: 13, jag: 18, crest: 6 });
  ruinWall(ctx, 48, 2, 40, 28, mat, pal, prof.seed + 31, { sideW: 9, jag: 12 });
  // Fallen portico columns: standing stubs + fallen drums.
  for (const [cx0, h] of [[-44, 16], [-24, 10], [10, 22], [36, 12]]) {
    roundRect(ctx, cx0 - 4.4, -h, 8.8, h + 2, 1.2, WALLS.stone.lit, { stroke: WALLS.stone.dark, sw: 1.1 });
    line(ctx, cx0 - 2, -h + 2, cx0 - 2, 1, WALLS.stone.hi, 1.4, 0.75);
    ellipse(ctx, cx0, -h, 5.4, 2.0, WALLS.stone.mid);
  }
  // Fallen column drums.
  for (const [dx0, dy0, rot] of [[-60, 12, 0.12], [-42, 14, -0.1], [22, 13, 0.14]]) {
    ctx.save();
    ctx.translate(dx0, dy0);
    ctx.rotate(rot);
    roundRect(ctx, -13, -5, 26, 9, 3.5, WALLS.stone.lit, { stroke: WALLS.stone.dark, sw: 1.1 });
    line(ctx, -10, -2.6, 10, -2.6, WALLS.stone.hi, 1.2, 0.65);
    ellipse(ctx, -13, 0, 2.4, 4.4, WALLS.stone.mid);
    ctx.restore();
  }
  // Broken bell / clock tower chunk at right.
  ruinTower(ctx, 48, 2, 30, 46, mat, pal, prof.seed + 32);
  // Fallen roof pediment + banners.
  const rp = roofPalette(prof.roofMaterial, e, f, prof.seed);
  ctx.save();
  ctx.translate(-46, -4);
  ctx.rotate(-0.32);
  fillPoly(ctx, [[-22, 0], [0, -18], [22, 0]], rp.main);
  line(ctx, -20, 0, 0, -17, rp.hi, 1.8, 0.65);
  strokePoly(ctx, [[-22, 0], [0, -18], [22, 0]], rp.deep, 2.2, false, 0.85);
  ctx.restore();
  fillPoly(ctx, [[62, 12], [36, -8], [30, 12], [42, 4], [54, 16]], e >= 4 ? [156, 72, 64] : [166, 80, 64], 0.86);
  ellipse(ctx, 2, -4, 10, 4, [150, 138, 120], { alpha: 0.7 });
}

function drawRuinCastle(ctx, prof) {
  const e = prof.era;
  const f = prof.finish;
  const mat = e >= 5 ? (f === 2 ? 'stone' : 'brick') : e === 4 && f === 2 ? 'brick' : 'stone';
  const palName = e === 1 ? 'stoneWarm' : e >= 5 && mat === 'brick' ? 'brickDark' : e >= 4 ? 'stoneWarm' : 'stoneCool';
  const pal = wallPalette(palName, f);
  const roofPal = roofPalette(prof.roofMaterial, e, f, prof.seed);
  ruinDebrisBase(ctx, prof, { w: 196, d: 58, chunks: 18, beams: 5 });
  // Rear collapsed keep wall remnant.
  if (e >= 1) {
    ruinWall(ctx, 10, -8, 76, 46 + (e >= 3 ? 8 : 0), mat, pal, prof.seed + 34, { sideW: 13, jag: 22, crest: 8 });
  }
  // Broken front curtain wall left & right of breached gate gap.
  ruinWall(ctx, -62, 4, 54, 44 + (e >= 3 ? 6 : 0), mat, pal, prof.seed + 35, { sideW: 10, jag: 18, crest: 6 });
  ruinWall(ctx, 62, 4, 52, 40 + (e >= 3 ? 6 : 0), mat, pal, prof.seed + 36, { sideW: 10, jag: 18, crest: 6 });
  // Breach gap: tumbled gate arch stones & bent portcullis.
  fillPoly(ctx, [[-26, 4], [-16, -30], [-4, -14], [8, -32], [20, -8], [26, 4]], [36, 32, 34], 0.82);
  charBeam(ctx, -24, -28, 22, -8, 4.6);
  for (let k = 0; k < 5; k += 1) {
    const px = -18 + k * 9;
    line(ctx, px, 2, px + 3 + k, -24 + k * 2, WALLS.iron.dark, 2.6, 0.88);
    line(ctx, px - 0.7, 2, px + 2.3 + k, -24 + k * 2, C.ironLight, 0.9, 0.5);
  }
  line(ctx, -22, -14, 26, -8, WALLS.iron.dark, 2.8, 0.9);
  // Broken tower stumps left and right.
  const stumpH = e === 0 ? 32 : e === 1 ? 42 : e === 2 ? 50 : e === 3 ? 56 : 60;
  ruinTower(ctx, -84, 4, e <= 1 ? 34 : 40, stumpH, e === 1 ? 'stone' : mat, pal, prof.seed + 37);
  ruinTower(ctx, 88, 4, e <= 1 ? 32 : 38, stumpH - 6, e === 1 ? 'stone' : mat, pal, prof.seed + 38);
  // Fallen cone roof chunks.
  ctx.save();
  ctx.translate(-52, 10);
  ctx.rotate(0.42);
  fillPoly(ctx, [[-20, 0], [12, -8], [18, 2], [-10, 10]], roofPal.main);
  line(ctx, -16, 0, 10, -6, roofPal.hi, 1.4, 0.6);
  strokePoly(ctx, [[-20, 0], [12, -8], [18, 2], [-10, 10]], roofPal.deep, 1.8, true, 0.85);
  ctx.restore();
  ctx.save();
  ctx.translate(48, 12);
  ctx.rotate(-0.5);
  fillPoly(ctx, [[-14, 0], [14, -4], [10, 6], [-10, 9]], roofPal.shade);
  strokePoly(ctx, [[-14, 0], [14, -4], [10, 6], [-10, 9]], roofPal.deep, 1.8, true, 0.85);
  ctx.restore();
  // Tattered banner on snapped pole, scattered shields/barrels.
  line(ctx, 40, 14, 66, -38, WALLS.darkTimber.dark, 3.4, 0.92);
  fillPoly(ctx, [[64, -36], [38, -26], [44, -16], [54, -22], [62, -12]], e >= 5 ? [76, 128, 126] : [156, 72, 64], 0.86);
  drawShield(ctx, -36, 12, 0.85, [150, 72, 64], [184, 152, 96], 0);
  ruinChunk(ctx, 18, 14, 16, mat === 'brick' ? WALLS.brick : pal, prof.seed + 45, 0.25);
}

export function drawRuinArt(ctx, type, era, buildingId) {
  const prof = buildingArtProfile(type, era, buildingId);
  switch (type) {
    case 'tent': drawRuinTent(ctx, prof); break;
    case 'house': drawRuinHouse(ctx, prof); break;
    case 'farm': drawRuinFarm(ctx, prof); break;
    case 'lumberCamp': drawRuinLumber(ctx, prof); break;
    case 'mine': drawRuinMine(ctx, prof); break;
    case 'storage': drawRuinStorage(ctx, prof); break;
    case 'market': drawRuinMarket(ctx, prof); break;
    case 'workshop': drawRuinWorkshop(ctx, prof); break;
    case 'blacksmith': drawRuinBlacksmith(ctx, prof); break;
    case 'barracks': drawRuinBarracks(ctx, prof); break;
    case 'watchtower': drawRuinWatchtower(ctx, prof); break;
    case 'harbor': drawRuinHarbor(ctx, prof); break;
    case 'townHall': drawRuinTownHall(ctx, prof); break;
    case 'castle': drawRuinCastle(ctx, prof); break;
    default: ruinDebrisBase(ctx, prof, {}); break;
  }
}

// ---------------------------------------------------------------------------
// Public anchors + dispatchers
// ---------------------------------------------------------------------------

export function buildingArtLocalAnchors(type, era, buildingId = 0) {
  const prof = buildingArtProfile(type, era, buildingId);
  switch (type) {
    case 'house': return houseLocalAnchors(prof);
    case 'blacksmith': return blacksmithLocalAnchors(prof);
    case 'workshop': return workshopLocalAnchors(prof);
    case 'barracks': return barracksLocalAnchors(prof);
    case 'watchtower': return watchtowerLocalAnchors(prof);
    case 'townHall': return townHallLocalAnchors(prof);
    case 'castle': {
      const m = castleModel(prof);
      return { flag: { x: m.flagX, y: m.flagY }, smoke: null };
    }
    default: return { flag: null, smoke: null };
  }
}

export function drawBuildingArt(ctx, type, era, buildingId = 0) {
  const prof = buildingArtProfile(type, era, buildingId);
  switch (type) {
    case 'tent': drawTent(ctx, prof); break;
    case 'house': drawHouse(ctx, prof); break;
    case 'farm': drawFarm(ctx, prof); break;
    case 'lumberCamp': drawLumberCamp(ctx, prof); break;
    case 'mine': drawMine(ctx, prof); break;
    case 'storage': drawStorage(ctx, prof); break;
    case 'market': drawMarket(ctx, prof); break;
    case 'workshop': drawWorkshop(ctx, prof); break;
    case 'blacksmith': drawBlacksmith(ctx, prof); break;
    case 'barracks': drawBarracks(ctx, prof); break;
    case 'watchtower': drawWatchtower(ctx, prof); break;
    case 'harbor': drawHarbor(ctx, prof); break;
    case 'townHall': drawTownHall(ctx, prof); break;
    case 'castle': drawCastle(ctx, prof); break;
    default: if (!drawWonderArt(ctx, type)) drawHouse(ctx, prof); break;
  }
}

export { FOOT_META };
