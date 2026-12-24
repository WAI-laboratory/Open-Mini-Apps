import { ART } from './art-atlas.js';
import { WONDERS } from './campaign-rules.js';
import { villagerLook } from './villager-art.js';
import { villagerArmPhases, villagerArmRig } from './motion-art.js';

export { ART };

const images = { trees: null, terrain: null, village: null };
const seasonCanvases = [null, null, null, null];
const eraCanvases = new Map();
let artVersionValue = 0;
let loadStarted = false;
const listeners = [];

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

export function artVersion() {
  return artVersionValue;
}

export function onArtLoaded(fn) {
  listeners.push(fn);
}

export function artReady(atlas) {
  return Boolean(images[atlas]);
}

export function loadArt() {
  if (loadStarted || typeof Image === 'undefined' || typeof document === 'undefined') return;
  loadStarted = true;
  for (const name of Object.keys(ART)) {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => {
      images[name] = img;
      if (name === 'trees') buildSeasonAtlases(img);
      if (name === 'village') eraCanvases.clear();
      artVersionValue += 1;
      for (const fn of listeners) {
        try { fn(); } catch { /* listeners are best effort */ }
      }
    };
    img.onerror = () => { /* fallback art stays active */ };
    img.src = ART[name].src;
  }
}

function buildSeasonAtlases(img) {
  const w = img.naturalWidth || img.width;
  const h = img.naturalHeight || img.height;
  seasonCanvases[0] = img;
  seasonCanvases[1] = img;
  for (const season of [2, 3]) {
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(img, 0, 0);
    let imageData;
    try {
      imageData = ctx.getImageData(0, 0, w, h);
    } catch {
      seasonCanvases[season] = img;
      continue;
    }
    const data = imageData.data;
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3] === 0) continue;
      let r = data[i];
      let g = data[i + 1];
      let b = data[i + 2];
      if (season === 2) {
        // Autumn: greens turn gold / russet, trunks stay warm brown.
        if (g >= r * 0.94) {
          const lum = r * 0.35 + g * 0.55 + b * 0.1;
          r = clamp(r * 0.95 + g * 0.62 + 24, 0, 255);
          g = clamp(g * 0.68 + lum * 0.16, 0, 255);
          b = clamp(b * 0.5 + 6, 0, 255);
        } else {
          r = clamp(r * 1.06 + 4, 0, 255);
          g = clamp(g * 0.98, 0, 255);
          b = clamp(b * 0.9, 0, 255);
        }
      } else {
        // Winter: frosty, desaturated canopies with snow-white top highlights.
        const lum = r * 0.3 + g * 0.59 + b * 0.11;
        const frost = 0.42;
        r = clamp(r * (1 - frost) + lum * frost * 1.04 + 14, 0, 255);
        g = clamp(g * (1 - frost) + lum * frost * 1.05 + 15, 0, 255);
        b = clamp(b * (1 - frost) + lum * frost * 1.12 + 18, 0, 255);
        if (lum > 132) {
          r = clamp(r + 26, 0, 255);
          g = clamp(g + 28, 0, 255);
          b = clamp(b + 26, 0, 255);
        }
      }
      data[i] = r;
      data[i + 1] = g;
      data[i + 2] = b;
    }
    ctx.putImageData(imageData, 0, 0);
    seasonCanvases[season] = canvas;
  }
}

function treeSource(season) {
  const s = season | 0;
  return seasonCanvases[s] || images.trees || null;
}

export function spriteEntry(atlasName, name) {
  return ART[atlasName]?.sprites?.[name] || null;
}

export function buildingVariant(type, era, buildingId = 0) {
  if (type === 'house') {
    const e = Math.max(0, Math.floor(era || 0));
    const id = Math.abs(buildingId | 0);
    // Each era uses its own shell family; within a material pair the shell
    // toggles by (id + era) so the same house changes across all six eras
    // while a street of houses keeps alternating silhouettes.
    if (e <= 1) return (id + e) % 2 === 0 ? 'house_thatch_a' : 'house_thatch_b';
    if (e <= 3) return (id + e) % 2 === 0 ? 'house_tile_a' : 'house_tile_b';
    if (e === 4) return 'house_stone';
    return 'house_brick';
  }
  const map = {
    tent: 'tent', farm: 'farm_prop', lumberCamp: 'lumberCamp', mine: 'mine',
    storage: 'storage', market: 'market', workshop: 'workshop', blacksmith: 'blacksmith',
    barracks: 'barracks', watchtower: 'watchtower', harbor: 'harbor',
    townHall: 'townHall', castle: 'castle',
  };
  // Wonders draw their own art; the castle entry only lends its footprint.
  return map[type] || (WONDERS[type] ? 'castle' : 'house_thatch_a');
}

/** Era material groups: early straw/timber, middle tile/stone, late slate/brick/metal. */
export function eraGroupFor(era) {
  const e = Math.max(0, Math.floor(era || 0));
  return e >= 4 ? 2 : e >= 2 ? 1 : 0;
}

// Six era palettes: straw/reed thatch, warm thatch, clay tile, deep tile,
// blue slate, verdigris metal. Within each material pair the roof finish,
// window count and chimney count all advance with the era (and id parity picks
// one of three roof tones).
const ERA_STYLES = [
  { group: 0, roofs: [[246, 216, 148], [236, 200, 130], [224, 186, 118]], alpha: 0.2, trim: '#ead29a', windows: 1, chimneys: 0, chimney: [184, 150, 112] },
  { group: 0, roofs: [[196, 142, 82], [208, 156, 94], [184, 128, 72]], alpha: 0.4, trim: '#e6ca8e', windows: 2, chimneys: 1, chimney: [166, 130, 96] },
  { group: 1, roofs: [[214, 120, 80], [198, 104, 74], [224, 134, 88]], alpha: 0.42, trim: '#eed8a8', windows: 2, chimneys: 1, chimney: [178, 112, 88] },
  { group: 1, roofs: [[164, 88, 72], [178, 98, 82], [148, 76, 66]], alpha: 0.46, trim: '#e8d2a2', windows: 3, chimneys: 2, chimney: [152, 92, 78] },
  { group: 2, roofs: [[104, 128, 158], [86, 108, 140], [120, 142, 170]], alpha: 0.46, trim: '#e8d8ac', windows: 3, chimneys: 1, chimney: [126, 122, 118] },
  { group: 2, roofs: [[70, 122, 124], [56, 104, 110], [88, 138, 136]], alpha: 0.54, trim: '#ecdfb6', windows: 4, chimneys: 2, chimney: [104, 110, 116] },
];

// Civic roof accents from the town era onward: landmarks keep warm terracotta,
// slate or dark timber tones so a skyline reads at map scale instead of every
// roof sharing the house palette.
const CIVIC_ROOFS = {
  townHall: { roofs: [[186, 96, 66], [198, 108, 74], [172, 86, 62]], alpha: 0.52, trim: '#f2d68a' },
  castle: { roofs: [[84, 98, 126], [96, 110, 138], [72, 86, 112]], alpha: 0.48, trim: '#e8dcc0' },
  market: { roofs: [[204, 96, 70], [214, 118, 82], [190, 86, 64]], alpha: 0.16, trim: '#f4dca0' },
  barracks: { roofs: [[152, 72, 60], [164, 84, 70], [138, 64, 56]], alpha: 0.46, trim: '#e6c898' },
  watchtower: { roofs: [[86, 96, 116], [98, 108, 128], [76, 86, 106]], alpha: 0.46, trim: '#e4d6b0' },
  blacksmith: { roofs: [[80, 78, 84], [92, 86, 90], [70, 70, 78]], alpha: 0.34, trim: '#d8c8a8' },
  workshop: { roofs: [[146, 102, 72], [158, 114, 82], [132, 92, 66]], alpha: 0.3, trim: '#e4cca0' },
  storage: { roofs: [[172, 136, 92], [182, 146, 100], [160, 124, 84]], alpha: 0.18, trim: '#e8d0a0' },
  harbor: { roofs: [[150, 112, 76], [162, 122, 84], [140, 102, 70]], alpha: 0.14, trim: '#e4d0a4' },
  mine: { roofs: [[112, 96, 80], [124, 106, 86], [100, 86, 74]], alpha: 0.12, trim: '#d8c8a4' },
  lumberCamp: { roofs: [[150, 114, 70], [162, 124, 78], [138, 104, 64]], alpha: 0.12, trim: '#e6cfa0' },
};

/** Deterministic era material, windows, chimneys and within-era finish. */
export function eraStyleFor(type, era, buildingId = 0) {
  const e = Math.max(0, Math.min(ERA_STYLES.length - 1, Math.floor(era || 0)));
  const group = eraGroupFor(e);
  const finish = Math.abs(buildingId | 0) % 3;
  const pal = ERA_STYLES[e];
  const civic = e >= 2 ? CIVIC_ROOFS[type] : null;
  return {
    era: e,
    eraSub: e % 2,
    group,
    finish,
    roofRgb: (civic ? civic.roofs : pal.roofs)[finish],
    roofAlpha: type === 'farm' ? 0 : civic ? civic.alpha : pal.alpha,
    trim: civic?.trim || pal.trim,
    metal: group === 2,
    windows: pal.windows,
    chimneys: pal.chimneys,
    chimneyRgb: pal.chimney,
  };
}

const ROOF_ZONES = {
  house_thatch_a: [0.15, 0.6], house_thatch_b: [0.14, 0.62], house_tile_a: [0.14, 0.62],
  house_tile_b: [0.14, 0.62], house_stone: [0.14, 0.62], house_brick: [0.12, 0.62], tent: [0.14, 0.82],
  storage: [0.12, 0.5], lumberCamp: [0.08, 0.48], market: [0.08, 0.52], workshop: [0.14, 0.5],
  blacksmith: [0.06, 0.48], barracks: [0.06, 0.5], watchtower: [0.02, 0.46], harbor: [0.12, 0.54],
  townHall: [0.06, 0.48], castle: [0.0, 0.52], mine: [0.06, 0.46],
};

function drawEraChimney(ctx, x, yTop, yBottom, w, rgb, secondary) {
  const height = yBottom - yTop;
  // Stack body with sunlit left face and shaded right face.
  ctx.fillStyle = `rgb(${Math.round(rgb[0] * 0.62)}, ${Math.round(rgb[1] * 0.62)}, ${Math.round(rgb[2] * 0.62)})`;
  ctx.fillRect(x - w / 2, yTop, w, height);
  ctx.fillStyle = `rgb(${Math.min(255, Math.round(rgb[0] * 1.16))}, ${Math.min(255, Math.round(rgb[1] * 1.12))}, ${Math.min(255, Math.round(rgb[2] * 1.04))})`;
  ctx.fillRect(x - w / 2, yTop, w * 0.42, height);
  // Brick/stone courses.
  ctx.fillStyle = 'rgba(48, 34, 28, 0.28)';
  for (let yy = yTop + 7; yy < yBottom - 2; yy += 7) ctx.fillRect(x - w / 2, yy, w, 1.2);
  // Cap slab + dark flue opening.
  ctx.fillStyle = `rgb(${Math.round(rgb[0] * 0.5)}, ${Math.round(rgb[1] * 0.5)}, ${Math.round(rgb[2] * 0.55)})`;
  ctx.fillRect(x - w * 0.68, yTop - 4, w * 1.36, 5.5);
  ctx.fillStyle = 'rgba(23, 18, 18, 0.85)';
  ctx.beginPath();
  ctx.ellipse(x, yTop - 2.5, w * 0.24, 1.7, 0, 0, Math.PI * 2);
  ctx.fill();
  if (secondary) {
    ctx.fillStyle = 'rgba(255, 236, 196, 0.22)';
    ctx.fillRect(x - w * 0.62, yTop - 4, w * 1.24, 1.2);
  }
}

function drawEraWindow(ctx, cx, cy, w, h, cool = false) {
  // Frame, glowing pane, mullions and sill.
  ctx.fillStyle = '#5b3e2a';
  ctx.fillRect(cx - w / 2 - 1.6, cy - h / 2 - 1.6, w + 3.2, h + 3.2);
  ctx.fillStyle = cool ? '#7c98ac' : '#f2c266';
  ctx.fillRect(cx - w / 2, cy - h / 2, w, h);
  ctx.fillStyle = cool ? 'rgba(196, 220, 232, 0.7)' : 'rgba(255, 236, 168, 0.85)';
  ctx.fillRect(cx - w / 2, cy - h / 2, w * 0.5, h * 0.5);
  ctx.strokeStyle = '#6d4a32';
  ctx.lineWidth = Math.max(1, w * 0.11);
  ctx.beginPath();
  ctx.moveTo(cx, cy - h / 2);
  ctx.lineTo(cx, cy + h / 2);
  ctx.moveTo(cx - w / 2, cy);
  ctx.lineTo(cx + w / 2, cy);
  ctx.stroke();
  ctx.fillStyle = '#f3e3bc';
  ctx.fillRect(cx - w / 2 - 2.2, cy + h / 2 + 1.2, w + 4.4, 2.2);
}

function eraCanvasFor(spriteName, style) {
  const img = images.village;
  const entry = spriteEntry('village', spriteName);
  if (!img || !entry || typeof document === 'undefined') return null;
  const key = `${spriteName}|${style.era}|${style.group}|${style.finish}|${style.windows}|${style.chimneys}|${style.roofAlpha}|${style.roofRgb.join(',')}`;
  const cached = eraCanvases.get(key);
  if (cached) return cached;
  try {
    const canvas = document.createElement('canvas');
    canvas.width = entry.w;
    canvas.height = entry.h;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(img, entry.x, entry.y, entry.w, entry.h, 0, 0, entry.w, entry.h);
    const zone = ROOF_ZONES[spriteName] || [0.1, 0.52];
    if (style.roofAlpha > 0.01) {
      const roofGrad = ctx.createLinearGradient(0, entry.h * zone[0], 0, entry.h * zone[1]);
      const [r0, g0, b0] = style.roofRgb;
      roofGrad.addColorStop(0, `rgba(${Math.min(255, r0 + 18)}, ${Math.min(255, g0 + 16)}, ${Math.min(255, b0 + 12)}, ${style.roofAlpha})`);
      roofGrad.addColorStop(0.62, `rgba(${r0}, ${g0}, ${b0}, ${style.roofAlpha})`);
      roofGrad.addColorStop(1, `rgba(${Math.round(r0 * 0.74)}, ${Math.round(g0 * 0.74)}, ${Math.round(b0 * 0.78)}, ${style.roofAlpha})`);
      ctx.save();
      ctx.globalCompositeOperation = 'source-atop';
      ctx.fillStyle = roofGrad;
      ctx.fillRect(0, entry.h * zone[0], entry.w, entry.h * (zone[1] - zone[0]));
      ctx.restore();
    }
    // Houses receive their era's exact window and chimney counts.
    if (spriteName.startsWith('house_')) {
      const cRgb = style.chimneyRgb || [160, 120, 96];
      const stacks = [
        { x: entry.w * 0.695, top: entry.h * 0.226, bottom: entry.h * 0.45, w: entry.w * 0.066 },
        { x: entry.w * 0.43, top: entry.h * 0.274, bottom: entry.h * 0.43, w: entry.w * 0.058 },
      ];
      for (let c = 0; c < Math.min(stacks.length, style.chimneys || 0); c += 1) {
        const st = stacks[c];
        drawEraChimney(ctx, st.x, st.top, st.bottom, st.w, cRgb, c === 0);
      }
      const count = Math.max(1, Math.min(4, style.windows || 1));
      const wallY = entry.h * 0.772;
      const x0 = entry.w * 0.505;
      const x1 = entry.w * 0.7;
      const winW = entry.w * 0.05;
      const winH = entry.h * 0.066;
      for (let i = 0; i < count; i += 1) {
        const t = count === 1 ? 0.5 : i / (count - 1);
        drawEraWindow(ctx, x0 + (x1 - x0) * t, wallY, winW, winH, false);
      }
      // Small gable vent marks the metal-slate final era.
      if (style.metal && style.era >= 5) {
        ctx.fillStyle = 'rgba(224, 236, 240, 0.8)';
        ctx.beginPath();
        ctx.arc(entry.w * 0.548, entry.h * 0.405, entry.w * 0.018, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = 'rgba(52, 66, 74, 0.65)';
        ctx.lineWidth = 1.6;
        ctx.stroke();
      }
    }
    eraCanvases.set(key, canvas);
    return canvas;
  } catch {
    return null;
  }
}

/** Draws a sprite sheet cell with its ground anchor at (screenX, screenY). */
export function drawAtlasSprite(ctx, atlasName, name, screenX, screenY, zoom, opts = {}) {
  const entry = spriteEntry(atlasName, name);
  if (!entry) return null;
  const scale = opts.scale == null ? 1 : opts.scale;
  const destW = entry.worldW * zoom * scale;
  const destH = entry.worldH * zoom * scale;
  const dx = screenX - destW * (entry.anchorX / entry.w);
  const dy = screenY - destH * (entry.anchorY / entry.h);
  const rect = { x: dx, y: dy, w: destW, h: destH };
  const eraCanvas = atlasName === 'village' && opts.eraStyle ? eraCanvasFor(name, opts.eraStyle) : null;
  const source = eraCanvas || (atlasName === 'trees' ? treeSource(opts.season || 0) : images[atlasName]);
  if (!source) {
    drawFallbackSprite(ctx, atlasName, name, dx, dy, destW, destH, entry);
    return rect;
  }
  ctx.save();
  if (opts.alpha != null) ctx.globalAlpha *= opts.alpha;
  if (opts.flip) {
    const mid = dx + destW / 2;
    ctx.translate(mid, 0);
    ctx.scale(-1, 1);
    ctx.translate(-mid, 0);
  }
  ctx.imageSmoothingEnabled = true;
  if ('imageSmoothingQuality' in ctx) ctx.imageSmoothingQuality = 'high';
  if (eraCanvas) {
    ctx.drawImage(eraCanvas, 0, 0, entry.w, entry.h, dx, dy, destW, destH);
  } else {
    ctx.drawImage(source, entry.x, entry.y, entry.w, entry.h, dx, dy, destW, destH);
  }
  ctx.restore();
  return rect;
}

function drawFallbackSprite(ctx, atlas, name, x, y, w, h, entry) {
  ctx.save();
  const kind = entry.kind || '';
  if (atlas === 'trees') {
    if (name.includes('bush')) {
      ctx.fillStyle = '#4f7a4c';
      ctx.beginPath();
      ctx.ellipse(x + w * 0.5, y + h * 0.72, w * 0.3, h * 0.22, 0, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.fillStyle = '#6b4a32';
      ctx.fillRect(x + w * 0.46, y + h * 0.62, w * 0.08, h * 0.3);
      const conifer = name === 'pine' || name === 'fir';
      if (conifer) {
        ctx.fillStyle = '#2f6450';
        ctx.beginPath();
        ctx.moveTo(x + w * 0.5, y + h * 0.1);
        ctx.lineTo(x + w * 0.82, y + h * 0.82);
        ctx.lineTo(x + w * 0.18, y + h * 0.82);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = '#4a8460';
        ctx.beginPath();
        ctx.moveTo(x + w * 0.5, y + h * 0.1);
        ctx.lineTo(x + w * 0.5, y + h * 0.82);
        ctx.lineTo(x + w * 0.18, y + h * 0.82);
        ctx.closePath();
        ctx.fill();
      } else {
        ctx.fillStyle = '#3e6d43';
        ctx.beginPath();
        ctx.arc(x + w * 0.5, y + h * 0.42, w * 0.34, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#6d9b54';
        ctx.beginPath();
        ctx.arc(x + w * 0.4, y + h * 0.34, w * 0.22, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  } else if (atlas === 'terrain') {
    ctx.fillStyle = name === 'volcano' ? '#463c3e' : name === 'foothill_a' || name === 'foothill_b' ? '#6d8058' : '#8e9190';
    ctx.beginPath();
    ctx.moveTo(x + w * 0.5, y + h * 0.12);
    ctx.lineTo(x + w * 0.92, y + h * 0.9);
    ctx.lineTo(x + w * 0.08, y + h * 0.9);
    ctx.closePath();
    ctx.fill();
    if (name.includes('snow')) {
      ctx.fillStyle = '#eef2f2';
      ctx.beginPath();
      ctx.moveTo(x + w * 0.5, y + h * 0.12);
      ctx.lineTo(x + w * 0.66, y + h * 0.44);
      ctx.lineTo(x + w * 0.34, y + h * 0.44);
      ctx.closePath();
      ctx.fill();
    }
  } else {
    // Simple house / tent silhouette.
    ctx.fillStyle = '#b98f62';
    ctx.fillRect(x + w * 0.26, y + h * 0.56, w * 0.48, h * 0.28);
    ctx.fillStyle = kind === 'tent' ? '#d8bd8c' : '#c97a4d';
    ctx.beginPath();
    ctx.moveTo(x + w * 0.2, y + h * 0.58);
    ctx.lineTo(x + w * 0.5, y + h * 0.3);
    ctx.lineTo(x + w * 0.8, y + h * 0.58);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
}

// ---------------------------------------------------------------------------
// Colour helpers
// ---------------------------------------------------------------------------

function parseHex(hex) {
  if (!hex || hex[0] !== '#') return [180, 140, 96];
  let value = hex.slice(1);
  if (value.length === 3) value = value.split('').map((c) => c + c).join('');
  const n = parseInt(value, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function toCss(rgb, alpha = 1) {
  const r = clamp(Math.round(rgb[0]), 0, 255);
  const g = clamp(Math.round(rgb[1]), 0, 255);
  const b = clamp(Math.round(rgb[2]), 0, 255);
  return alpha >= 1 ? `rgb(${r},${g},${b})` : `rgba(${r},${g},${b},${alpha})`;
}

function tintHex(hex, amount) {
  return toCss(parseHex(hex).map((c) => c + amount));
}

function mixHex(a, b, t) {
  const pa = parseHex(a);
  const pb = parseHex(b);
  return toCss([pa[0] + (pb[0] - pa[0]) * t, pa[1] + (pb[1] - pa[1]) * t, pa[2] + (pb[2] - pa[2]) * t]);
}

function roundRect(ctx, x, y, w, h, r) {
  const rr = Math.min(r, Math.abs(w) / 2, Math.abs(h) / 2);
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
}

// ---------------------------------------------------------------------------
// Villagers (shared by map and portraits)
// ---------------------------------------------------------------------------

const OCCUPATION_BUILD = Object.freeze({
  forager: { body: 0.96, arm: 0.064 },
  farmer: { body: 0.98, arm: 0.066 },
  lumberjack: { body: 1.13, arm: 0.078 },
  miner: { body: 1.12, arm: 0.078 },
  hunter: { body: 1.0, arm: 0.066 },
  fisher: { body: 1.0, arm: 0.066 },
  builder: { body: 1.06, arm: 0.074 },
  trader: { body: 1.02, arm: 0.068 },
  soldier: { body: 1.12, arm: 0.072 },
  scholar: { body: 0.93, arm: 0.068 },
  leader: { body: 1.04, arm: 0.068 },
  child: { body: 1.04, arm: 0.062 },
});

function fillOval(ctx, x, y, rx, ry, rotation = 0) {
  ctx.beginPath();
  ctx.ellipse(x, y, rx, ry, rotation, 0, Math.PI * 2);
  ctx.fill();
}

function fillPoly(ctx, points) {
  ctx.beginPath();
  ctx.moveTo(points[0][0], points[0][1]);
  for (let i = 1; i < points.length; i += 1) ctx.lineTo(points[i][0], points[i][1]);
  ctx.closePath();
  ctx.fill();
}

function strokeLine(ctx, x1, y1, x2, y2, width, color, cap = 'round') {
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.lineCap = cap;
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();
}

function drawWovenBasket(ctx, look, H, bx, by, scale = 1, detail = false) {
  const w = H * 0.22 * scale;
  const h = H * 0.25 * scale;
  // handle loop
  ctx.strokeStyle = '#7a5634';
  ctx.lineWidth = Math.max(0.9, H * 0.028 * scale);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(bx - w * 0.4, by - h * 0.46);
  ctx.quadraticCurveTo(bx, by - h * 1.25, bx + w * 0.4, by - h * 0.46);
  ctx.stroke();
  // gathered greens and berries peeking above the rim
  ctx.fillStyle = '#5f8f45';
  fillOval(ctx, bx - w * 0.2, by - h * 0.55, w * 0.26, h * 0.2, -0.5);
  fillOval(ctx, bx + w * 0.12, by - h * 0.58, w * 0.24, h * 0.19, 0.35);
  fillOval(ctx, bx - w * 0.02, by - h * 0.68, w * 0.2, h * 0.18, 0.1);
  ctx.fillStyle = '#c9583f';
  fillOval(ctx, bx + w * 0.22, by - h * 0.54, w * 0.09, h * 0.08);
  fillOval(ctx, bx - w * 0.22, by - h * 0.52, w * 0.08, h * 0.075);
  ctx.fillStyle = '#e3bd5c';
  fillOval(ctx, bx + w * 0.02, by - h * 0.62, w * 0.08, h * 0.08);
  // basket body
  ctx.fillStyle = '#9b6d3f';
  roundRect(ctx, bx - w * 0.5, by - h * 0.48, w, h, w * 0.28);
  ctx.fill();
  ctx.fillStyle = '#c18c51';
  roundRect(ctx, bx - w * 0.48, by - h * 0.46, w * 0.44, h * 0.88, w * 0.22);
  ctx.fill();
  ctx.fillStyle = '#7d5630';
  roundRect(ctx, bx - w * 0.54, by - h * 0.52, w * 1.08, h * 0.16, w * 0.08);
  ctx.fill();
  if (detail) {
    ctx.strokeStyle = 'rgba(92, 58, 30, 0.55)';
    ctx.lineWidth = Math.max(0.6, H * 0.012);
    for (let i = -1; i <= 1; i += 1) {
      ctx.beginPath();
      ctx.moveTo(bx + i * w * 0.22, by - h * 0.34);
      ctx.lineTo(bx + i * w * 0.26, by + h * 0.4);
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.moveTo(bx - w * 0.42, by + h * 0.02);
    ctx.lineTo(bx + w * 0.42, by + h * 0.02);
    ctx.stroke();
  }
}

function drawTraderPack(ctx, look, H, px, py, detail = false) {
  const w = H * 0.25;
  const h = H * 0.34;
  // bedroll strapped on top, sticking above the shoulder
  ctx.fillStyle = '#b75f45';
  roundRect(ctx, px - w * 0.72, py - h * 0.92, w * 1.5, h * 0.22, h * 0.1);
  ctx.fill();
  ctx.fillStyle = '#d68563';
  roundRect(ctx, px - w * 0.68, py - h * 0.9, w * 1.25, h * 0.08, h * 0.04);
  ctx.fill();
  ctx.fillStyle = '#8d452f';
  fillOval(ctx, px - w * 0.72, py - h * 0.81, w * 0.09, h * 0.1);
  fillOval(ctx, px + w * 0.78, py - h * 0.81, w * 0.09, h * 0.1);
  // main pack
  ctx.fillStyle = '#8a6a44';
  roundRect(ctx, px - w * 0.5, py - h * 0.68, w, h, w * 0.22);
  ctx.fill();
  ctx.fillStyle = '#ad8757';
  roundRect(ctx, px - w * 0.46, py - h * 0.64, w * 0.5, h * 0.82, w * 0.18);
  ctx.fill();
  // rolled mat and hanging pot
  ctx.fillStyle = '#d9b56c';
  roundRect(ctx, px + w * 0.06, py - h * 0.55, w * 0.42, h * 0.36, w * 0.1);
  ctx.fill();
  ctx.fillStyle = '#a67f45';
  strokeLine(ctx, px + w * 0.09, py - h * 0.46, px + w * 0.45, py - h * 0.46, Math.max(0.7, H * 0.014), '#a67f45');
  strokeLine(ctx, px + w * 0.09, py - h * 0.32, px + w * 0.45, py - h * 0.32, Math.max(0.7, H * 0.014), '#a67f45');
  ctx.strokeStyle = '#5e4a35';
  ctx.lineWidth = Math.max(0.8, H * 0.016);
  ctx.beginPath();
  ctx.moveTo(px + w * 0.32, py - h * 0.55);
  ctx.quadraticCurveTo(px + w * 0.5, py - h * 0.3, px + w * 0.42, py + h * 0.08);
  ctx.stroke();
  ctx.fillStyle = '#c9983e';
  fillOval(ctx, px + w * 0.42, py + h * 0.14, w * 0.14, h * 0.1);
  if (detail) {
    ctx.fillStyle = '#f0c45a';
    fillOval(ctx, px + w * 0.42, py + h * 0.12, w * 0.06, h * 0.045);
    ctx.strokeStyle = '#6e5032';
    ctx.lineWidth = Math.max(0.6, H * 0.012);
    ctx.beginPath();
    ctx.moveTo(px - w * 0.32, py - h * 0.6);
    ctx.quadraticCurveTo(px, py - h * 0.28, px + w * 0.32, py - h * 0.6);
    ctx.stroke();
  }
}

function drawSimplePack(ctx, look, H, px, py, detail = false) {
  const w = H * 0.2;
  const h = H * 0.27;
  ctx.fillStyle = '#7b5a3a';
  roundRect(ctx, px - w * 0.5, py - h * 0.55, w, h, w * 0.22);
  ctx.fill();
  ctx.fillStyle = '#a17b4f';
  roundRect(ctx, px - w * 0.45, py - h * 0.5, w * 0.42, h * 0.82, w * 0.18);
  ctx.fill();
  ctx.fillStyle = '#5f7f3f';
  fillOval(ctx, px + w * 0.12, py - h * 0.48, w * 0.22, h * 0.16);
  ctx.fill();
  if (detail) {
    ctx.fillStyle = '#c9583f';
    fillOval(ctx, px - w * 0.2, py - h * 0.42, w * 0.1, h * 0.08);
    ctx.fillStyle = '#e3bd5c';
    fillOval(ctx, px + w * 0.08, py - h * 0.42, w * 0.09, h * 0.075);
  }
}

function drawBuilderPack(ctx, look, H, px, py, detail = false) {
  const w = H * 0.22;
  const h = H * 0.27;
  // bundle of planks and a rolled plan sticking out behind the shoulder
  ctx.fillStyle = '#b9854e';
  ctx.beginPath();
  ctx.moveTo(px - w * 0.46, py + h * 0.42);
  ctx.lineTo(px - w * 0.34, py - h * 0.72);
  ctx.lineTo(px + w * 0.18, py - h * 0.62);
  ctx.lineTo(px + w * 0.08, py + h * 0.48);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#dcb176';
  ctx.beginPath();
  ctx.moveTo(px - w * 0.28, py + h * 0.42);
  ctx.lineTo(px - w * 0.18, py - h * 0.66);
  ctx.lineTo(px - w * 0.03, py - h * 0.63);
  ctx.lineTo(px - w * 0.12, py + h * 0.44);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#efe4c8';
  roundRect(ctx, px - w * 0.58, py - h * 0.86, w * 0.72, h * 0.22, h * 0.08);
  ctx.fill();
  ctx.fillStyle = '#c9b68e';
  fillOval(ctx, px - w * 0.58, py - h * 0.75, w * 0.09, h * 0.11);
  // strapped tool satchel below
  ctx.fillStyle = '#7b5a3a';
  roundRect(ctx, px - w * 0.5, py - h * 0.38, w, h, w * 0.22);
  ctx.fill();
  ctx.fillStyle = '#a17b4f';
  roundRect(ctx, px - w * 0.44, py - h * 0.32, w * 0.42, h * 0.78, w * 0.16);
  ctx.fill();
  ctx.fillStyle = '#e0c69a';
  roundRect(ctx, px - w * 0.42, py - h * 0.18, w * 0.84, h * 0.13, h * 0.04);
  ctx.fill();
  ctx.fillStyle = '#c9983e';
  fillOval(ctx, px, py - h * 0.11, w * 0.12, h * 0.085);
  if (detail) {
    ctx.strokeStyle = 'rgba(92, 58, 30, 0.45)';
    ctx.lineWidth = Math.max(0.6, H * 0.012);
    ctx.beginPath();
    ctx.moveTo(px - w * 0.12, py - h * 0.66);
    ctx.lineTo(px - w * 0.2, py + h * 0.42);
    ctx.moveTo(px + w * 0.02, py - h * 0.63);
    ctx.lineTo(px - w * 0.06, py + h * 0.42);
    ctx.stroke();
  }
}

function drawLeaderCape(ctx, look, H, upperX, shoulderW, shoulderY, back) {
  const capeColor = look.uniform ? tintHex(look.uniform, -48) : '#8f3f36';
  const capeLight = tintHex(capeColor, 22);
  const hemY = -H * 0.1;
  if (back) {
    ctx.fillStyle = capeColor;
    ctx.beginPath();
    ctx.moveTo(upperX - shoulderW * 1.1, shoulderY);
    ctx.quadraticCurveTo(upperX - shoulderW * 1.55, -H * 0.42, upperX - shoulderW * 1.22, hemY);
    ctx.quadraticCurveTo(upperX, hemY + H * 0.04, upperX + shoulderW * 1.22, hemY);
    ctx.quadraticCurveTo(upperX + shoulderW * 1.55, -H * 0.42, upperX + shoulderW * 1.1, shoulderY);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = capeLight;
    ctx.beginPath();
    ctx.moveTo(upperX - shoulderW * 0.72, shoulderY + H * 0.02);
    ctx.quadraticCurveTo(upperX - shoulderW * 1.05, -H * 0.42, upperX - shoulderW * 0.82, hemY - H * 0.02);
    ctx.lineTo(upperX - shoulderW * 0.45, hemY - H * 0.02);
    ctx.quadraticCurveTo(upperX - shoulderW * 0.55, -H * 0.42, upperX - shoulderW * 0.28, shoulderY + H * 0.02);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = look.gold;
    ctx.lineWidth = Math.max(0.8, H * 0.025);
    ctx.beginPath();
    ctx.moveTo(upperX - shoulderW * 1.2, hemY - H * 0.02);
    ctx.quadraticCurveTo(upperX, hemY + H * 0.02, upperX + shoulderW * 1.2, hemY - H * 0.02);
    ctx.stroke();
  } else {
    // Front: drape flaring out behind both sides of the body.
    ctx.fillStyle = capeColor;
    ctx.beginPath();
    ctx.moveTo(upperX - shoulderW * 1.02, shoulderY + H * 0.01);
    ctx.quadraticCurveTo(upperX - shoulderW * 1.55, -H * 0.46, upperX - shoulderW * 1.18, hemY + H * 0.02);
    ctx.lineTo(upperX - shoulderW * 0.65, hemY + H * 0.03);
    ctx.quadraticCurveTo(upperX - shoulderW * 0.98, -H * 0.38, upperX - shoulderW * 0.72, shoulderY + H * 0.04);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(upperX + shoulderW * 1.02, shoulderY + H * 0.01);
    ctx.quadraticCurveTo(upperX + shoulderW * 1.5, -H * 0.46, upperX + shoulderW * 1.16, hemY + H * 0.02);
    ctx.lineTo(upperX + shoulderW * 0.66, hemY + H * 0.03);
    ctx.quadraticCurveTo(upperX + shoulderW * 0.96, -H * 0.38, upperX + shoulderW * 0.72, shoulderY + H * 0.04);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = 'rgba(255, 232, 168, 0.26)';
    ctx.fillRect(upperX - shoulderW * 1.12, shoulderY + H * 0.04, H * 0.04, -H * 0.46 - shoulderY);
    ctx.strokeStyle = look.gold;
    ctx.lineWidth = Math.max(0.7, H * 0.02);
    ctx.beginPath();
    ctx.moveTo(upperX - shoulderW * 1.18, hemY + H * 0.02);
    ctx.lineTo(upperX - shoulderW * 0.68, hemY + H * 0.03);
    ctx.moveTo(upperX + shoulderW * 1.16, hemY + H * 0.02);
    ctx.lineTo(upperX + shoulderW * 0.68, hemY + H * 0.03);
    ctx.stroke();
  }
  // standing collar behind the head
  ctx.fillStyle = capeLight;
  ctx.beginPath();
  ctx.moveTo(upperX - shoulderW * 0.72, shoulderY + H * 0.01);
  ctx.lineTo(upperX - shoulderW * 0.95, shoulderY - H * 0.11);
  ctx.lineTo(upperX - shoulderW * 0.25, shoulderY - H * 0.01);
  ctx.lineTo(upperX + shoulderW * 0.25, shoulderY - H * 0.01);
  ctx.lineTo(upperX + shoulderW * 0.95, shoulderY - H * 0.11);
  ctx.lineTo(upperX + shoulderW * 0.72, shoulderY + H * 0.01);
  ctx.closePath();
  ctx.fill();
}

function drawQuiver(ctx, look, H, qx, qy, back) {
  ctx.save();
  ctx.translate(qx, qy);
  ctx.rotate(back ? -0.28 : -0.4);
  // fletched arrows
  const arrowColors = ['#cf5a43', '#f2e5c4', '#cf5a43'];
  for (let i = -1; i <= 1; i += 1) {
    const ax = i * H * 0.026;
    strokeLine(ctx, ax, -H * 0.11, ax + i * H * 0.01, -H * 0.23, Math.max(0.8, H * 0.014), '#8a5f3b');
    ctx.fillStyle = arrowColors[i + 1];
    fillPoly(ctx, [
      [ax - H * 0.02, -H * 0.18], [ax + H * 0.015 + i * H * 0.01, -H * 0.25], [ax + H * 0.024, -H * 0.18],
    ]);
  }
  ctx.fillStyle = '#7b5a3c';
  roundRect(ctx, -H * 0.045, -H * 0.13, H * 0.09, H * 0.18, H * 0.025);
  ctx.fill();
  ctx.fillStyle = '#a47b51';
  roundRect(ctx, -H * 0.04, -H * 0.12, H * 0.04, H * 0.15, H * 0.018);
  ctx.fill();
  ctx.strokeStyle = '#5f402a';
  ctx.lineWidth = Math.max(0.8, H * 0.018);
  ctx.beginPath();
  ctx.moveTo(-H * 0.045, -H * 0.08);
  ctx.lineTo(H * 0.045, -H * 0.08);
  ctx.stroke();
  ctx.restore();
}

function drawSoldierShield(ctx, look, H, sx, sy, scale = 1, back = false) {
  const rx = H * (back ? 0.15 : 0.095) * scale;
  const ry = H * (back ? 0.17 : 0.135) * scale;
  ctx.fillStyle = look.uniform ? look.tunicDark : look.tunicDark;
  fillOval(ctx, sx, sy, rx, ry);
  ctx.strokeStyle = look.gold;
  ctx.lineWidth = Math.max(0.9, H * 0.026 * scale);
  ctx.beginPath();
  ctx.ellipse(sx, sy, rx * 0.84, ry * 0.86, 0, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = look.trim || look.accent;
  fillOval(ctx, sx, sy, rx * 0.45, ry * 0.45);
  ctx.fillStyle = look.steelLight;
  fillOval(ctx, sx, sy, Math.max(0.6, rx * 0.18), Math.max(0.6, ry * 0.18));
  if (back) {
    // boss + two arm straps on the reverse
    ctx.strokeStyle = '#6e5033';
    ctx.lineWidth = Math.max(0.8, H * 0.02);
    ctx.beginPath();
    ctx.moveTo(sx - rx * 0.55, sy - ry * 0.15);
    ctx.lineTo(sx + rx * 0.55, sy - ry * 0.15);
    ctx.moveTo(sx - rx * 0.55, sy + ry * 0.18);
    ctx.lineTo(sx + rx * 0.55, sy + ry * 0.18);
    ctx.stroke();
  }
}

function drawHeadwear(ctx, look, H, headX, headY, headR, back, fine) {
  const occupation = look.occupation;
  const uniformAccent = look.uniform || '#c24e42';
  if (occupation === 'farmer') {
    ctx.fillStyle = '#c79b55';
    ctx.beginPath();
    ctx.ellipse(headX, headY - headR * 0.52, headR * 1.75, headR * 0.46, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#e5c47f';
    ctx.beginPath();
    ctx.ellipse(headX - headR * 0.22, headY - headR * 0.58, headR * 1.25, headR * 0.3, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#d9b56c';
    ctx.beginPath();
    ctx.arc(headX, headY - headR * 0.62, headR * 0.68, Math.PI, 0);
    ctx.fill();
    ctx.fillStyle = '#efd99c';
    ctx.beginPath();
    ctx.ellipse(headX - headR * 0.22, headY - headR * 0.98, headR * 0.34, headR * 0.16, -0.25, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#9d5f3e';
    roundRect(ctx, headX - headR * 0.62, headY - headR * 0.82, headR * 1.24, headR * 0.16, headR * 0.05);
    ctx.fill();
    if (fine) {
      ctx.strokeStyle = 'rgba(135, 86, 45, 0.55)';
      ctx.lineWidth = Math.max(0.7, H * 0.014);
      ctx.beginPath();
      ctx.arc(headX, headY - headR * 0.6, headR * 1.15, 0.15, Math.PI - 0.15);
      ctx.stroke();
    }
  } else if (occupation === 'soldier') {
    // crest / plume in the kingdom colour
    ctx.fillStyle = uniformAccent;
    ctx.beginPath();
    ctx.moveTo(headX - headR * 0.12, headY - headR * 0.92);
    ctx.quadraticCurveTo(headX - headR * 1.05, headY - headR * 1.52, headX - headR * 1.36, headY - headR * 0.86);
    ctx.quadraticCurveTo(headX - headR * 0.86, headY - headR * 1.1, headX - headR * 0.25, headY - headR * 0.68);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = 'rgba(255, 245, 214, 0.32)';
    ctx.beginPath();
    ctx.ellipse(headX - headR * 0.68, headY - headR * 1.14, headR * 0.44, headR * 0.13, -0.45, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = look.headwearDark;
    ctx.beginPath();
    ctx.arc(headX, headY - headR * 0.14, headR * 1.12, Math.PI, 0);
    ctx.fill();
    ctx.fillStyle = look.headwear || '#c3ccd1';
    ctx.beginPath();
    ctx.arc(headX, headY - headR * 0.18, headR * 1.04, Math.PI, 0);
    ctx.fill();
    ctx.fillStyle = look.steelLight;
    ctx.beginPath();
    ctx.ellipse(headX - headR * 0.32, headY - headR * 0.62, headR * 0.42, headR * 0.16, -0.35, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = look.leatherDark;
    roundRect(ctx, headX - headR * 1.08, headY - headR * 0.22, headR * 2.16, headR * 0.22, headR * 0.06);
    ctx.fill();
    // cheek guards + nasal
    ctx.fillStyle = look.headwearDark;
    fillPoly(ctx, [
      [headX - headR * 1.02, headY - headR * 0.08], [headX - headR * 0.68, headY - headR * 0.08],
      [headX - headR * 0.72, headY + headR * 0.42], [headX - headR * 0.98, headY + headR * 0.26],
    ]);
    ctx.fillStyle = look.headwear || '#c3ccd1';
    roundRect(ctx, headX + headR * 0.04, headY - headR * 0.25, headR * 0.14, headR * 0.62, headR * 0.05);
    ctx.fill();
    // gold helm rim
    ctx.strokeStyle = look.gold;
    ctx.lineWidth = Math.max(0.7, H * 0.015);
    ctx.beginPath();
    ctx.arc(headX, headY - headR * 0.16, headR * 1.0, Math.PI, 0);
    ctx.stroke();
  } else if (occupation === 'miner') {
    ctx.fillStyle = look.headwearDark || '#6b5b3f';
    ctx.beginPath();
    ctx.arc(headX, headY - headR * 0.18, headR * 1.1, Math.PI, 0);
    ctx.fill();
    ctx.fillStyle = look.headwear || '#d0a24e';
    ctx.beginPath();
    ctx.arc(headX, headY - headR * 0.22, headR * 1.02, Math.PI, 0);
    ctx.fill();
    ctx.fillStyle = look.headwearLight || '#f4e09a';
    ctx.beginPath();
    ctx.ellipse(headX - headR * 0.26, headY - headR * 0.72, headR * 0.4, headR * 0.13, -0.3, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#6b5334';
    roundRect(ctx, headX - headR * 1.1, headY - headR * 0.24, headR * 2.2, headR * 0.15, headR * 0.05);
    ctx.fill();
    // lamp on the front of the helmet
    ctx.fillStyle = '#6e5a3a';
    ctx.beginPath();
    ctx.arc(headX + headR * 0.18, headY - headR * 0.64, headR * 0.32, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffe07a';
    ctx.beginPath();
    ctx.arc(headX + headR * 0.18, headY - headR * 0.64, headR * 0.21, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#fffbe0';
    ctx.beginPath();
    ctx.arc(headX + headR * 0.12, headY - headR * 0.7, headR * 0.085, 0, Math.PI * 2);
    ctx.fill();
  } else if (occupation === 'hunter') {
    const hood = look.headwear || '#4d6a3e';
    ctx.fillStyle = hood;
    ctx.beginPath();
    ctx.arc(headX, headY - headR * 0.2, headR * 1.12, Math.PI * 1.02, Math.PI * 2.02);
    ctx.quadraticCurveTo(headX + headR * 0.78, headY - headR * 0.28, headX + headR * 0.3, headY - headR * 0.36);
    ctx.quadraticCurveTo(headX - headR * 0.3, headY - headR * 0.2, headX - headR * 1.1, headY + headR * 0.12);
    ctx.closePath();
    ctx.fill();
    // pointed hood tail
    fillPoly(ctx, [
      [headX - headR * 0.6, headY - headR * 0.62], [headX - headR * 1.15, headY - headR * 1.08],
      [headX - headR * 0.22, headY - headR * 0.88],
    ]);
    ctx.fillStyle = tintHex(hood, 24);
    ctx.beginPath();
    ctx.ellipse(headX - headR * 0.28, headY - headR * 0.8, headR * 0.4, headR * 0.13, -0.3, 0, Math.PI * 2);
    ctx.fill();
    // red feather
    ctx.fillStyle = look.accent;
    ctx.beginPath();
    ctx.moveTo(headX + headR * 0.45, headY - headR * 0.88);
    ctx.quadraticCurveTo(headX + headR * 0.95, headY - headR * 1.55, headX + headR * 0.45, headY - headR * 1.72);
    ctx.quadraticCurveTo(headX + headR * 0.62, headY - headR * 1.25, headX + headR * 0.28, headY - headR * 0.92);
    ctx.closePath();
    ctx.fill();
    if (fine) {
      strokeLine(ctx, headX + headR * 0.4, headY - headR * 0.93, headX + headR * 0.5, headY - headR * 1.64, Math.max(0.7, H * 0.011), '#f2d998');
    }
  } else if (occupation === 'fisher') {
    ctx.fillStyle = look.headwearDark || '#2f5f6a';
    ctx.beginPath();
    ctx.ellipse(headX, headY - headR * 0.38, headR * 1.52, headR * 0.36, -0.05, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = look.headwear || '#3f7a86';
    ctx.beginPath();
    ctx.arc(headX, headY - headR * 0.42, headR * 0.76, Math.PI, 0);
    ctx.fill();
    ctx.fillStyle = tintHex(look.headwear || '#3f7a86', 26);
    ctx.beginPath();
    ctx.ellipse(headX - headR * 0.24, headY - headR * 0.78, headR * 0.34, headR * 0.13, -0.25, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = look.accent;
    roundRect(ctx, headX - headR * 0.7, headY - headR * 0.58, headR * 1.4, headR * 0.13, headR * 0.04);
    ctx.fill();
    ctx.fillStyle = look.headwearDark || '#2f5f6a';
    ctx.beginPath();
    ctx.moveTo(headX - headR * 1.1, headY - headR * 0.2);
    ctx.quadraticCurveTo(headX - headR * 1.45, headY + headR * 0.2, headX - headR * 0.85, headY + headR * 0.34);
    ctx.lineTo(headX - headR * 0.8, headY - headR * 0.1);
    ctx.closePath();
    ctx.fill();
  } else if (occupation === 'builder') {
    ctx.fillStyle = look.capColor || '#8a6542';
    ctx.beginPath();
    ctx.arc(headX, headY - headR * 0.45, headR * 0.98, Math.PI, 0);
    ctx.fill();
    ctx.fillStyle = look.capColor ? tintHex(look.capColor, 26) : '#ab8158';
    ctx.beginPath();
    ctx.ellipse(headX - headR * 0.24, headY - headR * 0.82, headR * 0.46, headR * 0.16, -0.25, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = look.capColor ? tintHex(look.capColor, -32) : '#5f462e';
    ctx.beginPath();
    ctx.ellipse(headX + headR * 0.74, headY - headR * 0.36, headR * 0.62, headR * 0.16, 0.14, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = look.leatherDark;
    roundRect(ctx, headX - headR * 0.95, headY - headR * 0.32, headR * 1.9, headR * 0.13, headR * 0.04);
    ctx.fill();
    if (fine) {
      strokeLine(ctx, headX + headR * 0.55, headY - headR * 0.2, headX + headR * 0.72, headY + headR * 0.04, Math.max(0.8, H * 0.016), '#e3bd5c');
      strokeLine(ctx, headX + headR * 0.72, headY + headR * 0.04, headX + headR * 0.72, headY + headR * 0.12, Math.max(0.8, H * 0.016), '#6e5033');
    }
  } else if (occupation === 'trader') {
    ctx.fillStyle = look.headwearDark || '#7a5a32';
    ctx.beginPath();
    ctx.ellipse(headX, headY - headR * 0.42, headR * 1.12, headR * 0.62, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = look.headwear || '#b88a4e';
    ctx.beginPath();
    ctx.ellipse(headX - headR * 0.05, headY - headR * 0.58, headR * 1.06, headR * 0.52, -0.12, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = tintHex(look.headwear || '#b88a4e', 26);
    ctx.beginPath();
    ctx.ellipse(headX - headR * 0.18, headY - headR * 0.86, headR * 0.72, headR * 0.22, -0.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = look.leatherDark;
    ctx.lineWidth = Math.max(0.8, H * 0.02);
    ctx.beginPath();
    ctx.ellipse(headX, headY - headR * 0.42, headR * 0.88, headR * 0.3, -0.12, 0.2, Math.PI - 0.2);
    ctx.stroke();
    ctx.fillStyle = look.gold;
    fillOval(ctx, headX + headR * 0.18, headY - headR * 0.66, headR * 0.16, headR * 0.18);
    ctx.fillStyle = look.goldLight;
    fillOval(ctx, headX + headR * 0.14, headY - headR * 0.7, headR * 0.06, headR * 0.07);
  } else if (occupation === 'scholar') {
    ctx.fillStyle = look.headwear || '#4c4a76';
    ctx.beginPath();
    ctx.arc(headX, headY - headR * 0.38, headR * 0.98, Math.PI, 0);
    ctx.fill();
    ctx.fillStyle = look.headwearDark || '#353459';
    fillPoly(ctx, [
      [headX, headY - headR * 1.48], [headX + headR * 1.28, headY - headR * 0.92],
      [headX, headY - headR * 0.62], [headX - headR * 1.28, headY - headR * 0.92],
    ]);
    ctx.fillStyle = look.headwear || '#4c4a76';
    fillPoly(ctx, [
      [headX, headY - headR * 1.4], [headX + headR * 1.16, headY - headR * 0.92],
      [headX, headY - headR * 0.7], [headX - headR * 1.16, headY - headR * 0.92],
    ]);
    ctx.strokeStyle = look.gold;
    ctx.lineWidth = Math.max(0.8, H * 0.018);
    ctx.beginPath();
    ctx.moveTo(headX + headR * 0.62, headY - headR * 0.98);
    ctx.lineTo(headX + headR * 0.82, headY - headR * 0.5);
    ctx.stroke();
    ctx.fillStyle = look.gold;
    fillOval(ctx, headX + headR * 0.82, headY - headR * 0.48, headR * 0.13, headR * 0.15);
  } else if (occupation === 'leader') {
    ctx.fillStyle = look.gold;
    ctx.beginPath();
    ctx.moveTo(headX - headR * 0.82, headY - headR * 0.58);
    ctx.lineTo(headX - headR * 0.92, headY - headR * 1.24);
    ctx.lineTo(headX - headR * 0.4, headY - headR * 0.9);
    ctx.lineTo(headX, headY - headR * 1.42);
    ctx.lineTo(headX + headR * 0.4, headY - headR * 0.9);
    ctx.lineTo(headX + headR * 0.92, headY - headR * 1.24);
    ctx.lineTo(headX + headR * 0.82, headY - headR * 0.58);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = look.goldLight;
    fillPoly(ctx, [
      [headX - headR * 0.68, headY - headR * 0.72], [headX - headR * 0.72, headY - headR * 1.08],
      [headX - headR * 0.36, headY - headR * 0.86], [headX, headY - headR * 1.2],
      [headX + headR * 0.32, headY - headR * 0.86], [headX - headR * 0.1, headY - headR * 0.78],
    ]);
    ctx.fillStyle = '#c9583f';
    fillOval(ctx, headX, headY - headR * 0.76, headR * 0.12, headR * 0.12);
    ctx.fillStyle = '#3f7e89';
    fillOval(ctx, headX - headR * 0.46, headY - headR * 0.76, headR * 0.085, headR * 0.085);
    fillOval(ctx, headX + headR * 0.46, headY - headR * 0.76, headR * 0.085, headR * 0.085);
    ctx.fillStyle = look.gold;
    roundRect(ctx, headX - headR * 0.86, headY - headR * 0.7, headR * 1.72, headR * 0.16, headR * 0.05);
    ctx.fill();
  } else if (occupation === 'forager') {
    ctx.fillStyle = look.accent;
    ctx.beginPath();
    ctx.arc(headX, headY - headR * 0.34, headR * 1.04, Math.PI * 1.02, Math.PI * 2.0);
    ctx.quadraticCurveTo(headX + headR * 0.4, headY - headR * 0.5, headX + headR * 0.08, headY - headR * 0.46);
    ctx.quadraticCurveTo(headX - headR * 0.4, headY - headR * 0.4, headX - headR * 1.02, headY - headR * 0.1);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = look.accentLight || tintHex(look.accent, 28);
    ctx.beginPath();
    ctx.ellipse(headX - headR * 0.22, headY - headR * 0.78, headR * 0.46, headR * 0.15, -0.35, 0, Math.PI * 2);
    ctx.fill();
    // knotted scarf tails behind the head
    ctx.fillStyle = look.accentDark || tintHex(look.accent, -40);
    fillPoly(ctx, [
      [headX - headR * 0.94, headY - headR * 0.24], [headX - headR * 1.26, headY + headR * 0.12],
      [headX - headR * 0.85, headY + headR * 0.22], [headX - headR * 0.8, headY - headR * 0.05],
    ]);
  } else if (occupation === 'lumberjack') {
    ctx.fillStyle = '#433428';
    ctx.beginPath();
    ctx.arc(headX, headY - headR * 0.42, headR * 1.04, Math.PI, 0);
    ctx.fill();
    ctx.fillStyle = look.tunicDark;
    ctx.beginPath();
    ctx.arc(headX, headY - headR * 0.34, headR * 1.08, Math.PI, 0);
    ctx.fill();
    ctx.fillStyle = look.tunicLight;
    ctx.beginPath();
    ctx.ellipse(headX - headR * 0.22, headY - headR * 0.86, headR * 0.4, headR * 0.13, -0.25, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#433428';
    roundRect(ctx, headX - headR * 1.05, headY - headR * 0.5, headR * 2.1, headR * 0.22, headR * 0.08);
    ctx.fill();
  }
}

/**
 * Draws a villager with feet at (x, y), full body height `size`.
 * `step` is the walk phase (-1..1); `uniform` is the kingdom colour.
 * The look is resolved once by villagerLook so cache, near, selection and
 * portrait paths share the same identity.
 */
export function drawVillager(ctx, human, x, y, size, step = 0, uniform = null, opts = {}) {
  const look = opts.look || villagerLook(human, uniform);
  const occupation = look.occupation;
  const child = look.child;
  const H = size;
  if (!(H > 0.5)) return;
  const fine = opts.detail !== false && H >= 11;
  const portrait = Boolean(opts.portrait);
  const poseInput = opts.pose || null;
  const moving = poseInput && typeof poseInput.moving === 'boolean'
    ? poseInput.moving && !child
    : Boolean(opts.moving) && !child;
  const back = (poseInput && typeof poseInput.back === 'boolean' ? poseInput.back : Boolean(opts.back)) && !portrait;
  const working = poseInput && typeof poseInput.working === 'boolean'
    ? poseInput.working && !child
    : Boolean(opts.working) && !child;
  const workSwing = poseInput && typeof poseInput.workSwing === 'number'
    ? poseInput.workSwing
    : working && typeof opts.workSwing === 'number' ? opts.workSwing : 0;
  const carrying = poseInput && typeof poseInput.carrying === 'boolean'
    ? poseInput.carrying
    : opts.carrying != null ? Boolean(opts.carrying) : occupation === 'trader';
  const facing = (poseInput && poseInput.facing === -1) || opts.facing === -1 ? -1 : 1;
  const stepValue = poseInput && typeof poseInput.step === 'number'
    ? poseInput.step
    : moving ? step : 0;
  const phase = moving ? stepValue : 0;
  const posePhases = poseInput && typeof poseInput.armSwing === 'number'
    && typeof poseInput.shoulderTilt === 'number' && typeof poseInput.loadSway === 'number'
    ? poseInput
    : villagerArmPhases({
      moving, working, carrying, step: phase, workSwing,
      workTilt: working ? workSwing * 0.12 : 0,
    });
  const build = OCCUPATION_BUILD[occupation] || OCCUPATION_BUILD.forager;

  const bob = (moving ? Math.abs(Math.cos(stepValue * Math.PI * 0.5)) * H * 0.024 : 0)
    + (working ? Math.max(0, workSwing) * H * 0.018 : 0);
  const stride = H * 0.072 * phase;
  const legSpread = working ? H * 0.066 : H * 0.052;
  const stepA = phase; // leg phase pair; arms come from the shared pure pose/rig
  const stepB = -phase;

  ctx.save();
  ctx.translate(x, y - bob);
  ctx.scale(facing, 1);

  const bodyScale = build.body * (child ? 1.02 : look.female ? 0.91 : 1);
  const legH = H * (child ? 0.255 : 0.33);
  const hipY = -legH;
  const gatherCrouch = working && occupation === 'forager' ? H * 0.038 : 0;
  const shoulderY = -H * (child ? 0.575 : 0.645) + gatherCrouch;
  const headR = H * (child ? 0.205 : 0.168);
  const headY = -H + headR * 1.02 + gatherCrouch;
  const shoulderW = H * (child ? 0.145 : look.female ? 0.15 : 0.168) * bodyScale;
  const waistW = H * (child ? 0.13 : look.female ? 0.116 : 0.126) * bodyScale;
  const armW = H * build.arm * (child ? 0.96 : look.female ? 0.9 : 1);
  const upperX = (carrying ? H * 0.018 : 0) + (working ? workSwing * H * 0.012 : 0) + (working && occupation === 'forager' ? H * 0.025 : 0);
  const hemY = occupation === 'scholar'
    ? -H * 0.07
    : occupation === 'leader'
      ? hipY + H * 0.03
      : hipY + H * (child ? 0.02 : 0.045);
  const shoulderLift = (posePhases.shoulderTilt || 0) * H * 0.55;
  const nearShoulder = { x: upperX + shoulderW * 0.9, y: shoulderY + H * 0.03 + shoulderLift };
  const farShoulder = { x: upperX - shoulderW * 0.9, y: shoulderY + H * 0.03 - shoulderLift };
  const rig = villagerArmRig({
    occupation,
    pose: { ...posePhases, moving, working, carrying, step: phase, workSwing },
    H,
    upperX,
    shoulderY,
    shoulderW,
    nearShoulder,
    farShoulder,
  });
  const { farHand, nearHand, packShift, gripsPack } = rig;

  const drawLeg = (footX, lift, shade, kneeForward = 0) => {
    const pantColor = shade ? look.pantsShade : look.pants;
    const bootColor = shade ? '#38271c' : look.boots;
    const topX = (footX * 0.25) + upperX * 0.65;
    const topY = hipY - H * 0.015;
    const kneeY = (topY + (-lift)) * 0.5 + H * 0.01;
    const kneeX = footX * 0.78 + upperX * 0.22 + kneeForward;
    const bootH = H * (child ? 0.064 : occupation === 'fisher' ? 0.085 : 0.072);
    ctx.strokeStyle = pantColor;
    ctx.lineWidth = H * (child ? 0.094 : 0.079) * (occupation === 'miner' || occupation === 'lumberjack' ? 1.05 : 1);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(topX, topY);
    ctx.lineTo(kneeX, kneeY);
    ctx.lineTo(footX, -lift - bootH * 0.55);
    ctx.stroke();
    // boot (toe points forward, bottom rests exactly on the planted ground line)
    ctx.fillStyle = bootColor;
    roundRect(ctx, footX - H * 0.036, -lift - bootH, H * 0.105, bootH, H * 0.03);
    ctx.fill();
    if (!shade) {
      ctx.fillStyle = look.bootsLight;
      roundRect(ctx, footX - H * 0.03, -lift - bootH + H * 0.008, H * 0.055, bootH * 0.32, H * 0.014);
      ctx.fill();
    }
  };

  const drawArm = (side, shoulder, hand, sleeve, skinTone, rolled = false) => {
    const sx = shoulder.x;
    const sy = shoulder.y;
    const hx = hand.x;
    const hy = hand.y;
    const ex = (sx + hx) * 0.5 + side * H * 0.022;
    const ey = (sy + hy) * 0.5 + H * 0.028;
    ctx.strokeStyle = sleeve;
    ctx.lineWidth = armW;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.quadraticCurveTo(ex, ey, hx, hy);
    ctx.stroke();
    if (rolled) {
      ctx.strokeStyle = skinTone;
      ctx.lineWidth = armW * 0.66;
      ctx.beginPath();
      ctx.moveTo((sx + hx) * 0.45 + 0.02 * H, (sy + hy) * 0.45);
      ctx.quadraticCurveTo(ex, ey, hx, hy);
      ctx.stroke();
    } else if (fine) {
      ctx.fillStyle = sleeve === look.tunic ? look.tunicLight : sleeve;
      fillOval(ctx, sx - side * H * 0.005, sy - H * 0.012, armW * 0.62, armW * 0.46);
    }
    ctx.fillStyle = skinTone;
    ctx.beginPath();
    ctx.arc(hx, hy, armW * 0.5, 0, Math.PI * 2);
    ctx.fill();
  };

  const hasBasket = occupation === 'forager';
  const hasTraderPack = occupation === 'trader';
  const hasQuiver = occupation === 'hunter';
  const hasCape = occupation === 'leader';
  const simplePack = carrying && !hasTraderPack && !hasBasket && occupation !== 'builder' && occupation !== 'child';

  const drawBackItems = () => {
    if (hasCape) drawLeaderCape(ctx, look, H, upperX, shoulderW, shoulderY, back);
    if (hasBasket) {
      if (back) drawWovenBasket(ctx, look, H, upperX, shoulderY + H * 0.17, 1.22, fine);
      else drawWovenBasket(ctx, look, H, upperX - shoulderW - H * 0.045, shoulderY + H * 0.1, 1.16, fine);
    }
    if (hasTraderPack) {
      if (back) drawTraderPack(ctx, look, H * 1.1, upperX, shoulderY + H * 0.18, fine);
      else drawTraderPack(ctx, look, H * 1.16, upperX - shoulderW - H * 0.085, shoulderY + H * 0.13, fine);
    }
    if (hasQuiver) {
      drawQuiver(ctx, look, H, back ? upperX + shoulderW * 0.35 : upperX - shoulderW * 0.8, shoulderY + H * 0.02, back);
    }
    if (occupation === 'builder' && carrying) {
      const px = back ? upperX : upperX - shoulderW - H * 0.055;
      const py = shoulderY + H * (back ? 0.18 : 0.12);
      const drawLoad = () => drawBuilderPack(ctx, look, H, px, py, fine);
      if (packShift.x || packShift.y) {
        ctx.save();
        ctx.translate(packShift.x, packShift.y);
        drawLoad();
        ctx.restore();
      } else {
        drawLoad();
      }
    } else if (occupation === 'builder' && back) {
      // empty-handed builder seen from behind keeps a small tool roll strap
      ctx.strokeStyle = '#c99358';
      ctx.lineWidth = Math.max(1, H * 0.03);
      ctx.beginPath();
      ctx.moveTo(upperX - shoulderW * 0.78, shoulderY + H * 0.15);
      ctx.lineTo(upperX + shoulderW * 0.1, shoulderY - H * 0.08);
      ctx.stroke();
    }
    if (simplePack) {
      const drawLoad = () => {
        if (back) drawSimplePack(ctx, look, H, upperX, shoulderY + H * 0.2, fine);
        else drawSimplePack(ctx, look, H, upperX - shoulderW * 0.88, shoulderY + H * 0.17, fine);
      };
      if (packShift.x || packShift.y) {
        ctx.save();
        ctx.translate(packShift.x, packShift.y);
        drawLoad();
        ctx.restore();
      } else {
        drawLoad();
      }
    }
  };

  if (!back) drawBackItems();

  // --- Legs -----------------------------------------------------------------
  const kneeBend = working ? H * 0.012 : 0;
  if (moving) {
    const liftA = Math.max(0, -stepA) * H * 0.048;
    const liftB = Math.max(0, -stepB) * H * 0.048;
    drawLeg(upperX * 0.3 - legSpread - stride, liftA, true, kneeBend);
    drawLeg(upperX * 0.3 + legSpread + stride, liftB, false, kneeBend);
  } else {
    drawLeg(upperX * 0.3 - legSpread, 0, true, kneeBend);
    drawLeg(upperX * 0.3 + legSpread, 0, false, kneeBend);
  }

  // --- Far arm --------------------------------------------------------------
  if (!gripsPack) drawArm(-1, farShoulder, farHand, look.tunicDark, look.skinShade, false);

  // --- Torso ----------------------------------------------------------------
  const hemExtra = occupation === 'scholar' ? waistW * 1.32 : waistW * (child ? 1.08 : 1.04);
  ctx.fillStyle = look.tunic;
  ctx.beginPath();
  ctx.moveTo(upperX - shoulderW, farShoulder.y - H * 0.012);
  ctx.quadraticCurveTo(upperX, shoulderY - H * 0.03, upperX + shoulderW, nearShoulder.y - H * 0.012);
  ctx.lineTo(upperX + waistW, hipY - H * 0.015);
  ctx.lineTo(upperX + hemExtra, hemY);
  ctx.quadraticCurveTo(upperX, hemY + H * 0.032, upperX - hemExtra, hemY);
  ctx.lineTo(upperX - waistW, hipY - H * 0.015);
  ctx.closePath();
  ctx.fill();
  // sunlit upper-left plane
  ctx.fillStyle = look.tunicLight;
  ctx.beginPath();
  ctx.moveTo(upperX - shoulderW * 0.9, shoulderY + H * 0.03);
  ctx.quadraticCurveTo(upperX - shoulderW * 0.3, shoulderY - H * 0.005, upperX - shoulderW * 0.05, shoulderY + H * 0.02);
  ctx.lineTo(upperX - waistW * 0.32, hipY);
  ctx.lineTo(upperX - waistW * 0.88, hipY);
  ctx.closePath();
  ctx.fill();
  // shaded right side
  ctx.fillStyle = look.tunicDark;
  ctx.beginPath();
  ctx.moveTo(upperX + shoulderW, shoulderY + H * 0.018);
  ctx.lineTo(upperX + shoulderW * 0.42, shoulderY + H * 0.02);
  ctx.lineTo(upperX + waistW * 0.44, hipY);
  ctx.lineTo(upperX + waistW, hipY - H * 0.015);
  ctx.closePath();
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(upperX + waistW * 0.94, hipY - H * 0.01);
  ctx.lineTo(upperX + hemExtra, hemY);
  ctx.quadraticCurveTo(upperX + hemExtra * 0.55, hemY + H * 0.015, upperX + hemExtra * 0.3, hemY + H * 0.02);
  ctx.lineTo(upperX + waistW * 0.35, hipY + H * 0.02);
  ctx.closePath();
  ctx.fill();

  // Occupation garments over the torso (front view only; the back view is
  // covered by capes, packs, baskets, quivers and back-mounted shields).
  if (occupation === 'forager' && !back) {
    ctx.strokeStyle = look.leatherDark;
    ctx.lineWidth = Math.max(0.8, H * 0.024);
    ctx.beginPath();
    ctx.moveTo(upperX - shoulderW * 0.72, shoulderY + H * 0.01);
    ctx.quadraticCurveTo(upperX - shoulderW * 0.15, shoulderY + H * 0.12, upperX + waistW * 0.72, hipY + H * 0.02);
    ctx.stroke();
  }
  if (!back) {
  if (occupation === 'farmer' || occupation === 'fisher') {
    // linen apron / work smock
    const apronTop = shoulderY + H * 0.075;
    const apronBottom = occupation === 'fisher' ? hipY + H * 0.005 : hemY + H * 0.012;
    ctx.fillStyle = occupation === 'fisher' ? '#d9d3b4' : look.cream;
    ctx.beginPath();
    ctx.moveTo(upperX - waistW * 0.65, apronTop);
    ctx.lineTo(upperX + waistW * 0.65, apronTop);
    ctx.lineTo(upperX + waistW * 0.92, apronBottom);
    ctx.quadraticCurveTo(upperX, apronBottom + H * 0.035, upperX - waistW * 0.92, apronBottom);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = 'rgba(120, 96, 62, 0.18)';
    ctx.fillRect(upperX + waistW * 0.3, apronTop + H * 0.03, waistW * 0.28, apronBottom - apronTop - H * 0.04);
    // straps
    strokeLine(ctx, upperX - waistW * 0.58, apronTop, upperX - shoulderW * 0.55, shoulderY + H * 0.015, Math.max(0.8, H * 0.024), look.leather || '#8a5f3b');
    strokeLine(ctx, upperX + waistW * 0.58, apronTop, upperX + shoulderW * 0.55, shoulderY + H * 0.015, Math.max(0.8, H * 0.024), look.leatherDark || '#5f402a');
  } else if (occupation === 'lumberjack') {
    // open flannel/leather vest and braces
    ctx.fillStyle = look.tunicDeep;
    ctx.beginPath();
    ctx.moveTo(upperX - shoulderW * 0.98, shoulderY + H * 0.02);
    ctx.lineTo(upperX - shoulderW * 0.42, shoulderY + H * 0.02);
    ctx.lineTo(upperX - waistW * 0.55, hipY);
    ctx.lineTo(upperX - waistW * 0.96, hipY);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(upperX + shoulderW * 0.96, shoulderY + H * 0.02);
    ctx.lineTo(upperX + shoulderW * 0.44, shoulderY + H * 0.02);
    ctx.lineTo(upperX + waistW * 0.55, hipY);
    ctx.lineTo(upperX + waistW * 0.96, hipY);
    ctx.closePath();
    ctx.fill();
    // suspenders
    strokeLine(ctx, upperX - waistW * 0.5, hipY, upperX - shoulderW * 0.58, shoulderY + H * 0.015, Math.max(0.9, H * 0.026), look.accent);
    strokeLine(ctx, upperX + waistW * 0.5, hipY, upperX + shoulderW * 0.58, shoulderY + H * 0.015, Math.max(0.9, H * 0.026), look.accentDark || tintHex(look.accent, -40));
    if (fine) {
      ctx.strokeStyle = 'rgba(255, 235, 200, 0.32)';
      ctx.lineWidth = Math.max(0.6, H * 0.011);
      ctx.beginPath();
      ctx.moveTo(upperX - shoulderW * 0.79, shoulderY + H * 0.1);
      ctx.lineTo(upperX + shoulderW * 0.79, shoulderY + H * 0.1);
      ctx.moveTo(upperX - shoulderW * 0.75, shoulderY + H * 0.17);
      ctx.lineTo(upperX + shoulderW * 0.75, shoulderY + H * 0.17);
      ctx.stroke();
    }
  } else if (occupation === 'miner') {
    // padded shoulder yoke + ore-stained work jacket
    ctx.fillStyle = look.tunicDark;
    ctx.beginPath();
    ctx.moveTo(upperX - shoulderW * 1.04, shoulderY + H * 0.075);
    ctx.quadraticCurveTo(upperX - shoulderW * 0.35, shoulderY + H * 0.02, upperX, shoulderY + H * 0.07);
    ctx.quadraticCurveTo(upperX + shoulderW * 0.35, shoulderY + H * 0.02, upperX + shoulderW * 1.04, shoulderY + H * 0.075);
    ctx.lineTo(upperX + shoulderW * 0.84, shoulderY + H * 0.145);
    ctx.quadraticCurveTo(upperX, shoulderY + H * 0.09, upperX - shoulderW * 0.84, shoulderY + H * 0.145);
    ctx.closePath();
    ctx.fill();
    strokeLine(ctx, upperX, shoulderY + H * 0.07, upperX, hipY - H * 0.02, Math.max(0.8, H * 0.02), look.tunicLight);
    ctx.fillStyle = look.leatherDark;
    roundRect(ctx, upperX - waistW * 0.32, hipY - H * 0.03, waistW * 0.64, H * 0.075, H * 0.02);
    ctx.fill();
    ctx.fillStyle = look.accent;
    fillOval(ctx, upperX, hipY + H * 0.008, H * 0.033, H * 0.03);
  } else if (occupation === 'builder') {
    // leather tool vest and belt pouches
    ctx.fillStyle = look.leather;
    ctx.beginPath();
    ctx.moveTo(upperX - shoulderW * 0.98, shoulderY + H * 0.025);
    ctx.lineTo(upperX - shoulderW * 0.42, shoulderY + H * 0.025);
    ctx.lineTo(upperX - waistW * 0.52, hipY - H * 0.01);
    ctx.lineTo(upperX - waistW * 0.98, hipY - H * 0.01);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(upperX + shoulderW * 0.98, shoulderY + H * 0.025);
    ctx.lineTo(upperX + shoulderW * 0.42, shoulderY + H * 0.025);
    ctx.lineTo(upperX + waistW * 0.52, hipY - H * 0.01);
    ctx.lineTo(upperX + waistW * 0.98, hipY - H * 0.01);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = look.leatherDark;
    roundRect(ctx, upperX - waistW * 0.55, hipY - H * 0.035, waistW * 1.45, H * 0.085, H * 0.018);
    ctx.fill();
    ctx.fillStyle = '#c9983e';
    fillOval(ctx, upperX - waistW * 0.78, hipY + H * 0.015, H * 0.034, H * 0.038);
    ctx.fillStyle = '#aeb7bc';
    strokeLine(ctx, upperX + waistW * 0.18, hipY - H * 0.02, upperX + waistW * 0.3, hipY + H * 0.065, Math.max(1, H * 0.025), '#8a5f3b');
    strokeLine(ctx, upperX + waistW * 0.2, hipY + H * 0.065, upperX + waistW * 0.36, hipY + H * 0.065, Math.max(1, H * 0.03), '#aeb7bc');
  } else if (occupation === 'hunter') {
    // diagonal quiver strap + rough leather chest patch
    const strap = look.leatherDark;
    ctx.strokeStyle = strap;
    ctx.lineWidth = Math.max(0.9, H * 0.028);
    ctx.beginPath();
    ctx.moveTo(upperX - shoulderW * 0.72, shoulderY + H * 0.015);
    ctx.lineTo(upperX + waistW * 0.65, hipY + H * 0.015);
    ctx.stroke();
    ctx.fillStyle = look.tunicDark;
    roundRect(ctx, upperX - waistW * 0.55, hipY - H * 0.04, waistW * 1.1, H * 0.075, H * 0.02);
    ctx.fill();
    ctx.fillStyle = look.accent;
    fillOval(ctx, upperX - waistW * 0.3, hipY - H * 0.003, H * 0.028, H * 0.03);
  } else if (occupation === 'trader') {
    // sash + coin pouch at the belt
    ctx.fillStyle = look.gold;
    ctx.beginPath();
    ctx.moveTo(upperX - shoulderW * 0.85, shoulderY + H * 0.035);
    ctx.lineTo(upperX - shoulderW * 0.5, shoulderY + H * 0.03);
    ctx.lineTo(upperX + waistW * 0.62, hipY - H * 0.02);
    ctx.lineTo(upperX + waistW * 0.3, hipY - H * 0.02);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = look.leather;
    roundRect(ctx, upperX + waistW * 0.35, hipY - H * 0.015, H * 0.085, H * 0.1, H * 0.025);
    ctx.fill();
    ctx.fillStyle = look.gold;
    fillOval(ctx, upperX + waistW * 0.35 + H * 0.043, hipY + H * 0.015, H * 0.03, H * 0.028);
  } else if (occupation === 'soldier') {
    // steel cuirass with a kingdom tabard stripe
    ctx.fillStyle = look.steel;
    ctx.beginPath();
    ctx.moveTo(upperX - shoulderW * 0.92, shoulderY + H * 0.06);
    ctx.quadraticCurveTo(upperX, shoulderY + H * 0.02, upperX + shoulderW * 0.92, shoulderY + H * 0.06);
    ctx.lineTo(upperX + waistW * 0.96, hipY + H * 0.005);
    ctx.quadraticCurveTo(upperX, hipY + H * 0.045, upperX - waistW * 0.96, hipY + H * 0.005);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = look.steelLight;
    ctx.beginPath();
    ctx.moveTo(upperX - shoulderW * 0.78, shoulderY + H * 0.075);
    ctx.quadraticCurveTo(upperX - shoulderW * 0.25, shoulderY + H * 0.045, upperX - shoulderW * 0.08, shoulderY + H * 0.065);
    ctx.lineTo(upperX - waistW * 0.2, hipY - H * 0.025);
    ctx.lineTo(upperX - waistW * 0.74, hipY - H * 0.02);
    ctx.closePath();
    ctx.fill();
    // tabard in the kingdom colour
    ctx.fillStyle = look.tunic;
    roundRect(ctx, upperX - H * 0.028, shoulderY + H * 0.06, H * 0.056, hipY - shoulderY - H * 0.04, H * 0.012);
    ctx.fill();
    ctx.fillStyle = look.gold;
    fillOval(ctx, upperX, shoulderY + H * 0.13, H * 0.031, H * 0.031);
    // pauldrons
    ctx.fillStyle = look.steelDark;
    fillOval(ctx, upperX - shoulderW * 1.02, shoulderY + H * 0.05, H * 0.082, H * 0.07, -0.15);
    fillOval(ctx, upperX + shoulderW * 1.02, shoulderY + H * 0.05, H * 0.082, H * 0.07, 0.15);
    ctx.fillStyle = look.steelLight;
    fillOval(ctx, upperX - shoulderW * 1.02, shoulderY + H * 0.035, H * 0.05, H * 0.04, -0.15);
    fillOval(ctx, upperX + shoulderW * 1.02, shoulderY + H * 0.035, H * 0.05, H * 0.04, 0.15);
    // armoured skirt strips
    ctx.fillStyle = look.steelDark;
    for (let i = -1; i <= 1; i += 1) {
      roundRect(ctx, upperX + i * waistW * 0.55 - H * 0.03, hipY, H * 0.06, H * 0.09, H * 0.02);
      ctx.fill();
    }
  } else if (occupation === 'scholar') {
    // cream stole, rope belt and long robe trim
    ctx.fillStyle = look.accent;
    ctx.beginPath();
    ctx.moveTo(upperX - shoulderW * 0.46, shoulderY + H * 0.025);
    ctx.lineTo(upperX - shoulderW * 0.18, shoulderY + H * 0.025);
    ctx.lineTo(upperX - waistW * 0.12, hemY - H * 0.01);
    ctx.lineTo(upperX - waistW * 0.42, hemY - H * 0.01);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = look.accentLight || tintHex(look.accent, 28);
    ctx.beginPath();
    ctx.moveTo(upperX - shoulderW * 0.38, shoulderY + H * 0.04);
    ctx.lineTo(upperX - shoulderW * 0.28, shoulderY + H * 0.04);
    ctx.lineTo(upperX - waistW * 0.25, hemY - H * 0.025);
    ctx.lineTo(upperX - waistW * 0.35, hemY - H * 0.025);
    ctx.closePath();
    ctx.fill();
    // rope belt
    ctx.strokeStyle = '#e0c98f';
    ctx.lineWidth = Math.max(1, H * 0.032);
    ctx.beginPath();
    ctx.moveTo(upperX - waistW * 1.02, hipY + H * 0.01);
    ctx.quadraticCurveTo(upperX, hipY + H * 0.045, upperX + waistW * 1.02, hipY + H * 0.01);
    ctx.stroke();
    ctx.fillStyle = look.accentDark || tintHex(look.accent, -40);
    fillOval(ctx, upperX + waistW * 0.5, hipY + H * 0.075, H * 0.035, H * 0.045);
    // leather tome cover under the arm when not holding it in front
    ctx.fillStyle = '#6e3f3a';
    roundRect(ctx, upperX + waistW * 0.18, shoulderY + H * 0.14, H * 0.16, H * 0.1, H * 0.015);
    ctx.fill();
    ctx.fillStyle = look.cream;
    roundRect(ctx, upperX + waistW * 0.22, shoulderY + H * 0.15, H * 0.115, H * 0.07, H * 0.01);
    ctx.fill();
    // hem trim
    ctx.strokeStyle = look.accent;
    ctx.lineWidth = Math.max(0.8, H * 0.022);
    ctx.beginPath();
    ctx.moveTo(upperX - hemExtra * 0.94, hemY - H * 0.015);
    ctx.quadraticCurveTo(upperX, hemY + H * 0.012, upperX + hemExtra * 0.94, hemY - H * 0.015);
    ctx.stroke();
  } else if (occupation === 'leader') {
    // fur mantle + gold trim
    ctx.fillStyle = '#f2e5c4';
    ctx.beginPath();
    ctx.moveTo(upperX - shoulderW * 1.03, shoulderY + H * 0.035);
    ctx.quadraticCurveTo(upperX - shoulderW * 0.5, shoulderY + H * 0.005, upperX, shoulderY + H * 0.055);
    ctx.quadraticCurveTo(upperX + shoulderW * 0.5, shoulderY + H * 0.005, upperX + shoulderW * 1.03, shoulderY + H * 0.035);
    ctx.quadraticCurveTo(upperX + shoulderW * 0.7, shoulderY + H * 0.14, upperX + waistW * 0.55, shoulderY + H * 0.14);
    ctx.quadraticCurveTo(upperX, shoulderY + H * 0.115, upperX - waistW * 0.55, shoulderY + H * 0.14);
    ctx.quadraticCurveTo(upperX - shoulderW * 0.7, shoulderY + H * 0.14, upperX - shoulderW * 1.03, shoulderY + H * 0.035);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = 'rgba(180, 160, 122, 0.4)';
    fillOval(ctx, upperX + shoulderW * 0.45, shoulderY + H * 0.095, shoulderW * 0.45, H * 0.024);
    ctx.fillStyle = look.gold;
    roundRect(ctx, upperX - H * 0.024, shoulderY + H * 0.09, H * 0.048, hipY - shoulderY - H * 0.06, H * 0.012);
    ctx.fill();
    fillOval(ctx, upperX, shoulderY + H * 0.1, H * 0.045, H * 0.045);
    ctx.fillStyle = '#c9583f';
    fillOval(ctx, upperX, shoulderY + H * 0.1, H * 0.02, H * 0.02);
  } else if (occupation === 'child') {
    // little cross-belt + tunic hem trim
    strokeLine(ctx, upperX - shoulderW * 0.8, shoulderY + H * 0.03, upperX + waistW * 0.7, hipY + H * 0.02, Math.max(0.8, H * 0.022), look.accent);
    ctx.fillStyle = look.accentLight || tintHex(look.accent, 28);
    roundRect(ctx, upperX - waistW * 0.98, hemY - H * 0.025, waistW * 1.96, H * 0.04, H * 0.014);
    ctx.fill();
  } else if (occupation === 'forager') {
    ctx.fillStyle = look.tunicDark;
    roundRect(ctx, upperX - waistW * 0.55, hipY - H * 0.035, waistW * 1.1, H * 0.07, H * 0.02);
    ctx.fill();
    ctx.fillStyle = look.accent;
    fillOval(ctx, upperX - waistW * 0.65, hipY + H * 0.01, H * 0.032, H * 0.04);
  }

  // Shared belt (skip where a garment already defines its own).
  if (occupation !== 'scholar' && occupation !== 'soldier' && occupation !== 'forager' && occupation !== 'child') {
    const beltY = hipY - H * 0.025;
    ctx.fillStyle = occupation === 'leader' ? look.gold : look.leatherDark;
    roundRect(ctx, upperX - waistW * 1.01, beltY, waistW * 2.02, H * 0.045, H * 0.012);
    ctx.fill();
    ctx.fillStyle = occupation === 'leader' ? look.goldLight : (look.uniform ? '#f2d998' : look.accent);
    roundRect(ctx, upperX - waistW * 0.24, beltY + H * 0.008, waistW * 0.48, H * 0.026, H * 0.008);
    ctx.fill();
  }
  if (occupation === 'child') {
    ctx.fillStyle = look.accentDark || tintHex(look.accent, -40);
    roundRect(ctx, upperX - waistW * 0.85, hipY - H * 0.02, waistW * 1.7, H * 0.04, H * 0.012);
    ctx.fill();
  }
  }

  // Back items / shield when walking away cover the torso.
  if (back) drawBackItems();
  if (occupation === 'soldier') {
    if (back) drawSoldierShield(ctx, look, H, upperX, shoulderY + H * 0.16, 1, true);
    else drawSoldierShield(ctx, look, H, upperX - shoulderW * 0.86, shoulderY + H * 0.17, 1, false);
  }
  // Pack straps connect the shoulders to the gripping hands (and follow the
  // same tilted shoulders + packShift as the load behind them).
  if (gripsPack && !back) {
    const strapW = Math.max(0.8, H * 0.024);
    strokeLine(ctx, nearShoulder.x - H * 0.01, nearShoulder.y + H * 0.005, nearHand.x, nearHand.y, strapW, look.leatherDark);
    strokeLine(ctx, farShoulder.x + H * 0.01, farShoulder.y + H * 0.005, farHand.x, farHand.y, strapW, look.leather);
  }
  if (gripsPack) drawArm(-1, farShoulder, farHand, look.tunicDark, look.skinShade, false);

  // --- Near arm + held tools ------------------------------------------------
  const toolSwing = working ? workSwing : 0;
  const rolled = occupation === 'lumberjack' || occupation === 'builder' || occupation === 'miner';

  // Occupation props (drawn before the near forearm so fingers overlap handles).
  const drawProps = () => {
    const hx = nearHand.x;
    const hy = nearHand.y;
    const pivotTool = (angle, draw) => {
      if (working) {
        ctx.save();
        ctx.translate(hx, hy);
        ctx.rotate(toolSwing * angle);
        ctx.translate(-hx, -hy);
        draw();
        ctx.restore();
      } else {
        draw();
      }
    };
    if (occupation === 'farmer') {
      pivotTool(0.6, () => {
        // long-handled hoe carried upright, steel blade silhouetted near the shoulder
        strokeLine(ctx, hx + H * 0.02, hy + H * 0.33, hx - H * 0.07, hy - H * 0.42, Math.max(1.2, H * 0.038), look.wood);
        strokeLine(ctx, hx + H * 0.005, hy + H * 0.3, hx - H * 0.08, hy - H * 0.4, Math.max(0.5, H * 0.013), '#d6a46e');
        ctx.fillStyle = look.steelDark;
        ctx.beginPath();
        ctx.moveTo(hx - H * 0.09, hy - H * 0.43);
        ctx.lineTo(hx + H * 0.11, hy - H * 0.37);
        ctx.lineTo(hx + H * 0.09, hy - H * 0.25);
        ctx.lineTo(hx - H * 0.15, hy - H * 0.32);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = look.steel;
        ctx.beginPath();
        ctx.moveTo(hx - H * 0.085, hy - H * 0.405);
        ctx.lineTo(hx + H * 0.095, hy - H * 0.35);
        ctx.lineTo(hx + H * 0.075, hy - H * 0.285);
        ctx.lineTo(hx - H * 0.125, hy - H * 0.34);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = look.steelLight;
        ctx.beginPath();
        ctx.moveTo(hx + H * 0.03, hy - H * 0.385);
        ctx.lineTo(hx + H * 0.095, hy - H * 0.36);
        ctx.lineTo(hx + H * 0.08, hy - H * 0.305);
        ctx.lineTo(hx + H * 0.03, hy - H * 0.325);
        ctx.closePath();
        ctx.fill();
      });
    } else if (occupation === 'lumberjack') {
      pivotTool(0.82, () => {
        // axe handle leans back over the shoulder, big bright head silhouetted left of the head
        strokeLine(ctx, hx, hy, hx - H * 0.27, hy - H * 0.42, Math.max(1.4, H * 0.044), '#8a5f3b');
        ctx.strokeStyle = '#c18d5a';
        ctx.lineWidth = Math.max(0.6, H * 0.013);
        ctx.beginPath();
        ctx.moveTo(hx - H * 0.015, hy - H * 0.02);
        ctx.lineTo(hx - H * 0.255, hy - H * 0.4);
        ctx.stroke();
        ctx.fillStyle = look.steelDark;
        ctx.beginPath();
        ctx.moveTo(hx - H * 0.22, hy - H * 0.6);
        ctx.quadraticCurveTo(hx - H * 0.51, hy - H * 0.53, hx - H * 0.45, hy - H * 0.24);
        ctx.quadraticCurveTo(hx - H * 0.34, hy - H * 0.36, hx - H * 0.21, hy - H * 0.38);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = look.steel;
        ctx.beginPath();
        ctx.moveTo(hx - H * 0.235, hy - H * 0.56);
        ctx.quadraticCurveTo(hx - H * 0.46, hy - H * 0.5, hx - H * 0.41, hy - H * 0.29);
        ctx.quadraticCurveTo(hx - H * 0.33, hy - H * 0.39, hx - H * 0.225, hy - H * 0.42);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = look.steelLight;
        ctx.beginPath();
        ctx.moveTo(hx - H * 0.26, hy - H * 0.5);
        ctx.quadraticCurveTo(hx - H * 0.42, hy - H * 0.46, hx - H * 0.395, hy - H * 0.33);
        ctx.quadraticCurveTo(hx - H * 0.33, hy - H * 0.42, hx - H * 0.265, hy - H * 0.44);
        ctx.closePath();
        ctx.fill();
      });
    } else if (occupation === 'miner') {
      pivotTool(0.84, () => {
        strokeLine(ctx, hx, hy + H * 0.12, hx + H * 0.11, hy - H * 0.4, Math.max(1.3, H * 0.038), '#8a5f3b');
        ctx.strokeStyle = look.steelDark;
        ctx.lineWidth = Math.max(1.8, H * 0.07);
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.arc(hx + H * 0.11, hy - H * 0.33, H * 0.17, Math.PI * 1.06, Math.PI * 1.94);
        ctx.stroke();
        ctx.strokeStyle = look.steel;
        ctx.lineWidth = Math.max(1.4, H * 0.056);
        ctx.beginPath();
        ctx.arc(hx + H * 0.11, hy - H * 0.33, H * 0.17, Math.PI * 1.08, Math.PI * 1.92);
        ctx.stroke();
        ctx.strokeStyle = look.steelLight;
        ctx.lineWidth = Math.max(0.7, H * 0.02);
        ctx.beginPath();
        ctx.arc(hx + H * 0.11, hy - H * 0.33, H * 0.19, Math.PI * 1.26, Math.PI * 1.62);
        ctx.stroke();
      });
    } else if (occupation === 'builder') {
      if (!(carrying && !working)) {
        pivotTool(0.8, () => {
          strokeLine(ctx, hx, hy + H * 0.08, hx + H * 0.08, hy - H * 0.19, Math.max(1.2, H * 0.036), '#8a5f3b');
          ctx.save();
          ctx.translate(hx + H * 0.095, hy - H * 0.215);
          ctx.rotate(0.55);
          ctx.fillStyle = look.steelDark;
          roundRect(ctx, -H * 0.105, -H * 0.06, H * 0.21, H * 0.11, H * 0.025);
          ctx.fill();
          ctx.fillStyle = look.steel;
          roundRect(ctx, -H * 0.095, -H * 0.055, H * 0.19, H * 0.09, H * 0.022);
          ctx.fill();
          ctx.fillStyle = look.steelLight;
          roundRect(ctx, -H * 0.075, -H * 0.043, H * 0.07, H * 0.038, H * 0.012);
          ctx.fill();
          ctx.fillStyle = look.steelDark;
          roundRect(ctx, H * 0.036, -H * 0.043, H * 0.05, H * 0.075, H * 0.014);
          ctx.fill();
          ctx.restore();
        });
      }
    } else if (occupation === 'hunter') {
      pivotTool(0.3, () => {
        // recurved wooden bow and taut string
        ctx.strokeStyle = '#9a6a3e';
        ctx.lineWidth = Math.max(1.3, H * 0.034);
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(hx - H * 0.015, hy - H * 0.18);
        ctx.quadraticCurveTo(hx + H * 0.13, hy - H * 0.02, hx - H * 0.015, hy + H * 0.18);
        ctx.stroke();
        ctx.strokeStyle = '#e3c58f';
        ctx.lineWidth = Math.max(0.7, H * 0.012);
        ctx.beginPath();
        ctx.moveTo(hx - H * 0.015, hy - H * 0.18);
        ctx.lineTo(hx - (working ? H * 0.065 : H * 0.02), hy);
        ctx.lineTo(hx - H * 0.015, hy + H * 0.18);
        ctx.stroke();
        if (working) {
          strokeLine(ctx, hx - H * 0.06, hy, hx + H * 0.16, hy, Math.max(0.9, H * 0.02), '#d9c08a');
          ctx.fillStyle = look.steelLight;
          fillPoly(ctx, [[hx + H * 0.16, hy], [hx + H * 0.12, hy - H * 0.035], [hx + H * 0.12, hy + H * 0.035]]);
          ctx.fillStyle = look.accent;
          fillPoly(ctx, [[hx - H * 0.065, hy], [hx - H * 0.01, hy - H * 0.032], [hx - H * 0.02, hy], [hx - H * 0.01, hy + H * 0.032]]);
        }
      });
    } else if (occupation === 'fisher') {
      pivotTool(0.26, () => {
        strokeLine(ctx, hx, hy + H * 0.05, hx + H * 0.35, hy - H * 0.34, Math.max(1.1, H * 0.028), '#8a6a44');
        ctx.strokeStyle = 'rgba(245, 240, 220, 0.8)';
        ctx.lineWidth = Math.max(0.65, H * 0.011);
        ctx.beginPath();
        ctx.moveTo(hx + H * 0.35, hy - H * 0.34);
        ctx.quadraticCurveTo(hx + H * 0.38, hy - H * 0.12, hx + H * 0.31, hy + H * 0.08);
        ctx.stroke();
        ctx.fillStyle = '#d9584a';
        ctx.beginPath();
        ctx.arc(hx + H * 0.31, hy + H * 0.095, Math.max(0.8, H * 0.028), 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = look.cream;
        ctx.beginPath();
        ctx.arc(hx + H * 0.31, hy + H * 0.082, Math.max(0.4, H * 0.012), 0, Math.PI * 2);
        ctx.fill();
      });
    } else if (occupation === 'trader') {
      // coin purse in hand
      ctx.fillStyle = look.leather;
      roundRect(ctx, hx - H * 0.045, hy - H * 0.03, H * 0.09, H * 0.1, H * 0.025);
      ctx.fill();
      ctx.fillStyle = look.gold;
      fillOval(ctx, hx, hy + H * 0.025, H * 0.04, H * 0.04);
      ctx.fillStyle = look.goldLight;
      fillOval(ctx, hx - H * 0.012, hy + H * 0.012, H * 0.015, H * 0.015);
    } else if (occupation === 'soldier') {
      pivotTool(0.22, () => {
        const sx = hx + H * 0.035;
        strokeLine(ctx, sx, hy + H * 0.45, sx, hy - H * 0.55, Math.max(1.3, H * 0.034), '#7b5a3c');
        ctx.fillStyle = look.tunic;
        fillPoly(ctx, [[sx, hy - H * 0.5], [sx + H * 0.095, hy - H * 0.44], [sx, hy - H * 0.38]]);
        ctx.fillStyle = look.steel;
        fillPoly(ctx, [
          [sx, hy - H * 0.7], [sx + H * 0.058, hy - H * 0.55], [sx, hy - H * 0.5], [sx - H * 0.058, hy - H * 0.55],
        ]);
        ctx.fillStyle = look.steelLight;
        fillPoly(ctx, [[sx, hy - H * 0.69], [sx + H * 0.028, hy - H * 0.56], [sx, hy - H * 0.53]]);
      });
    } else if (occupation === 'scholar') {
      pivotTool(0.18, () => {
        ctx.save();
        ctx.translate(hx + H * 0.075, hy - H * 0.02);
        ctx.rotate(-0.17 - (working ? toolSwing * 0.1 : 0));
        ctx.fillStyle = '#6e3f3a';
        roundRect(ctx, -H * 0.105, -H * 0.088, H * 0.21, H * 0.16, H * 0.022);
        ctx.fill();
        ctx.fillStyle = look.cream;
        roundRect(ctx, -H * 0.09, -H * 0.075, H * 0.077, H * 0.13, H * 0.015);
        ctx.fill();
        roundRect(ctx, H * 0.012, -H * 0.075, H * 0.077, H * 0.13, H * 0.015);
        ctx.fill();
        ctx.fillStyle = '#d9c9a4';
        ctx.fillRect(-H * 0.008, -H * 0.075, H * 0.016, H * 0.13);
        if (fine) {
          ctx.strokeStyle = 'rgba(120, 92, 60, 0.55)';
          ctx.lineWidth = Math.max(0.5, H * 0.01);
          ctx.beginPath();
          ctx.moveTo(-H * 0.07, -H * 0.035);
          ctx.lineTo(-H * 0.025, -H * 0.035);
          ctx.moveTo(-H * 0.07, -H * 0.005);
          ctx.lineTo(-H * 0.025, -H * 0.005);
          ctx.moveTo(H * 0.025, -H * 0.035);
          ctx.lineTo(H * 0.07, -H * 0.035);
          ctx.moveTo(H * 0.025, -H * 0.005);
          ctx.lineTo(H * 0.07, -H * 0.005);
          ctx.stroke();
        }
        ctx.restore();
      });
    } else if (occupation === 'leader') {
      pivotTool(0.2, () => {
        const sx = hx + H * 0.035;
        strokeLine(ctx, sx, hy + H * 0.25, sx + H * 0.015, hy - H * 0.44, Math.max(1.4, H * 0.042), '#b88a3e');
        ctx.strokeStyle = '#f0c752';
        ctx.lineWidth = Math.max(0.6, H * 0.014);
        ctx.beginPath();
        ctx.moveTo(sx - H * 0.008, hy + H * 0.22);
        ctx.lineTo(sx + H * 0.006, hy - H * 0.42);
        ctx.stroke();
        ctx.fillStyle = look.gold;
        ctx.beginPath();
        ctx.arc(sx + H * 0.015, hy - H * 0.49, H * 0.085, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = look.goldLight;
        ctx.beginPath();
        ctx.arc(sx + H * 0.005, hy - H * 0.51, H * 0.036, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#c9583f';
        ctx.beginPath();
        ctx.arc(sx + H * 0.025, hy - H * 0.465, H * 0.026, 0, Math.PI * 2);
        ctx.fill();
      });
    } else if (occupation === 'child') {
      // colourful toy ball in hand
      const bx = hx + H * 0.045;
      const by = hy + H * 0.06;
      ctx.fillStyle = look.accent;
      ctx.beginPath();
      ctx.arc(bx, by, H * 0.072, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = look.cream;
      ctx.beginPath();
      ctx.arc(bx - H * 0.022, by - H * 0.022, H * 0.03, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#3f7e89';
      ctx.beginPath();
      ctx.arc(bx + H * 0.032, by + H * 0.016, H * 0.022, 0, Math.PI * 2);
      ctx.fill();
    } else if (occupation === 'forager') {
      // gathered leafy sprig in hand
      strokeLine(ctx, hx, hy + H * 0.03, hx + H * 0.045, hy - H * 0.11, Math.max(1, H * 0.026), '#7a5634');
      ctx.fillStyle = '#5f8f45';
      fillOval(ctx, hx + H * 0.055, hy - H * 0.13, H * 0.05, H * 0.028, -0.5);
      fillOval(ctx, hx + H * 0.015, hy - H * 0.125, H * 0.04, H * 0.022, 0.4);
      fillOval(ctx, hx + H * 0.005, hy - H * 0.07, H * 0.035, H * 0.02, -0.2);
      ctx.fillStyle = '#c9583f';
      ctx.beginPath();
      ctx.arc(hx + H * 0.04, hy - H * 0.095, H * 0.022, 0, Math.PI * 2);
      ctx.fill();
    }
  };
  drawProps();
  drawArm(1, nearShoulder, nearHand, look.tunic, look.skin, rolled);
  // Hand redraw over handle for a clean grip.
  ctx.fillStyle = look.skin;
  ctx.beginPath();
  ctx.arc(nearHand.x, nearHand.y, armW * 0.48, 0, Math.PI * 2);
  ctx.fill();

  // --- Head -----------------------------------------------------------------
  const headX = upperX;
  // neck
  ctx.fillStyle = look.skinShade;
  roundRect(ctx, headX - H * 0.036, headY + headR * 0.65, H * 0.072, H * 0.07, H * 0.02);
  ctx.fill();
  // ears when back view shows both sides; front shows far ear
  if (!back) {
    ctx.fillStyle = look.skinShade;
    fillOval(ctx, headX - headR * 0.92, headY + headR * 0.12, headR * 0.16, headR * 0.24);
  }
  // hair mass behind the head for female styles (detail LOD)
  if (!back && look.female && fine) {
    ctx.fillStyle = look.hairDark;
    if (look.hairStyle === 'loose') {
      fillOval(ctx, headX - headR * 0.15, headY + headR * 0.34, headR * 1.02, headR * 0.92);
      ctx.fillStyle = look.hair;
      fillOval(ctx, headX - headR * 0.5, headY + headR * 0.5, headR * 0.4, headR * 0.6, 0.2);
      fillOval(ctx, headX + headR * 0.42, headY + headR * 0.48, headR * 0.34, headR * 0.52, -0.2);
    } else if (look.hairStyle === 'braid') {
      ctx.fillStyle = look.hair;
      ctx.beginPath();
      ctx.moveTo(headX - headR * 0.85, headY + headR * 0.05);
      ctx.quadraticCurveTo(headX - headR * 1.35, headY + headR * 0.62, headX - headR * 0.98, headY + headR * 1.06);
      ctx.quadraticCurveTo(headX - headR * 0.7, headY + headR * 0.68, headX - headR * 0.62, headY + headR * 0.26);
      ctx.closePath();
      ctx.fill();
    }
  }
  // head shape
  ctx.fillStyle = look.skin;
  fillOval(ctx, headX, headY, headR * (child ? 0.98 : 0.93), headR, 0);
  // soft shade on the lower-right
  ctx.fillStyle = look.skinShade;
  ctx.beginPath();
  ctx.ellipse(headX + headR * 0.2, headY + headR * 0.08, headR * 0.78, headR * 0.88, 0.1, -Math.PI * 0.5, Math.PI * 0.5);
  ctx.ellipse(headX + headR * 0.05, headY + headR * 0.06, headR * 0.7, headR * 0.82, 0, Math.PI * 0.5, -Math.PI * 0.5, true);
  ctx.fill();
  // sunlit cheek plane
  ctx.fillStyle = look.skinLight;
  fillOval(ctx, headX - headR * 0.3, headY - headR * 0.18, headR * 0.38, headR * 0.42, -0.3);

  if (back) {
    // back of the head: hair fills the silhouette, ears peek out
    ctx.fillStyle = look.hair;
    fillOval(ctx, headX, headY + headR * 0.12, headR * 0.94, headR * 0.9);
    ctx.fillStyle = look.skin;
    fillOval(ctx, headX - headR * 0.95, headY + headR * 0.12, headR * 0.15, headR * 0.22);
    fillOval(ctx, headX + headR * 0.95, headY + headR * 0.12, headR * 0.15, headR * 0.22);
    ctx.fillStyle = look.hairLight;
    fillOval(ctx, headX - headR * 0.28, headY - headR * 0.36, headR * 0.32, headR * 0.17, -0.35);
    if (look.female && fine) {
      if (look.hairStyle === 'bun') fillOval(ctx, headX - headR * 0.1, headY - headR * 0.86, headR * 0.38, headR * 0.32);
      if (look.hairStyle === 'braid') {
        ctx.fillStyle = look.hairDark;
        roundRect(ctx, headX - headR * 0.2, headY + headR * 0.35, headR * 0.4, headR * 0.95, headR * 0.18);
        ctx.fill();
      }
    }
  } else {
    // hair cap / fringe
    ctx.fillStyle = look.hair;
    ctx.beginPath();
    ctx.arc(headX, headY - headR * 0.12, headR * 0.98, Math.PI * 0.98, Math.PI * 2.02);
    ctx.quadraticCurveTo(headX + headR * 0.42, headY - headR * 0.28, headX + headR * 0.1, headY - headR * 0.2);
    ctx.quadraticCurveTo(headX - headR * 0.5, headY - headR * 0.1, headX - headR * 0.96, headY + headR * 0.08);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = look.hairLight;
    fillOval(ctx, headX - headR * 0.32, headY - headR * 0.62, headR * 0.36, headR * 0.16, -0.35);
    if (look.female && fine) {
      if (look.hairStyle === 'bun') {
        ctx.fillStyle = look.hair;
        ctx.beginPath();
        ctx.arc(headX - headR * 0.2, headY - headR * 0.95, headR * 0.38, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = look.hairLight;
        ctx.beginPath();
        ctx.arc(headX - headR * 0.28, headY - headR * 1.04, headR * 0.14, 0, Math.PI * 2);
        ctx.fill();
      } else if (look.hairStyle === 'braid') {
        ctx.fillStyle = look.hair;
        ctx.beginPath();
        ctx.arc(headX - headR * 0.84, headY - headR * 0.05, headR * 0.28, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = look.accent;
        fillOval(ctx, headX - headR * 0.92, headY + headR * 0.92, headR * 0.16, headR * 0.12, -0.3);
      } else {
        ctx.fillStyle = look.hair;
        fillOval(ctx, headX - headR * 0.88, headY + headR * 0.18, headR * 0.28, headR * 0.62, 0.2);
      }
    }
    if (look.beard && fine) {
      ctx.fillStyle = look.hair;
      ctx.beginPath();
      ctx.ellipse(headX, headY + headR * 0.64, headR * 0.74, headR * 0.48, 0, 0, Math.PI);
      ctx.fill();
      ctx.fillStyle = look.hairLight;
      fillOval(ctx, headX - headR * 0.2, headY + headR * 0.58, headR * 0.24, headR * 0.12);
    } else if (look.stubble && fine) {
      ctx.fillStyle = 'rgba(80, 56, 40, 0.22)';
      ctx.beginPath();
      ctx.ellipse(headX, headY + headR * 0.56, headR * 0.62, headR * 0.34, 0, 0, Math.PI);
      ctx.fill();
    }
    if (fine) {
      const eyeY = headY + headR * 0.12;
      const eyeR = headR * (child ? 0.16 : 0.12);
      ctx.fillStyle = '#2e2420';
      fillOval(ctx, headX - headR * 0.34, eyeY, eyeR * 0.9, eyeR * 1.15);
      fillOval(ctx, headX + headR * 0.24, eyeY, eyeR * 0.9, eyeR * 1.15);
      ctx.fillStyle = 'rgba(255,255,255,0.72)';
      ctx.beginPath();
      ctx.arc(headX - headR * 0.37, eyeY - headR * 0.045, eyeR * 0.34, 0, Math.PI * 2);
      ctx.arc(headX + headR * 0.21, eyeY - headR * 0.045, eyeR * 0.34, 0, Math.PI * 2);
      ctx.fill();
      // brows
      ctx.strokeStyle = look.hairDark;
      ctx.lineWidth = Math.max(0.6, H * 0.013);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(headX - headR * 0.5, eyeY - headR * 0.24);
      ctx.lineTo(headX - headR * 0.2, eyeY - headR * 0.28);
      ctx.moveTo(headX + headR * 0.1, eyeY - headR * 0.28);
      ctx.lineTo(headX + headR * 0.4, eyeY - headR * 0.23);
      ctx.stroke();
      // smile + nose
      ctx.strokeStyle = 'rgba(110,62,48,0.72)';
      ctx.lineWidth = Math.max(0.6, H * 0.015);
      ctx.beginPath();
      ctx.arc(headX - headR * 0.04, headY + headR * 0.3, headR * (child ? 0.26 : 0.22), 0.14 * Math.PI, 0.86 * Math.PI);
      ctx.stroke();
      ctx.fillStyle = 'rgba(130, 74, 52, 0.32)';
      fillOval(ctx, headX - headR * 0.04, headY + headR * 0.18, headR * 0.09, headR * 0.08);
      // cheeks
      ctx.fillStyle = 'rgba(214,120,96,0.26)';
      ctx.beginPath();
      ctx.arc(headX - headR * 0.52, headY + headR * 0.36, headR * 0.16, 0, Math.PI * 2);
      ctx.arc(headX + headR * 0.4, headY + headR * 0.36, headR * 0.16, 0, Math.PI * 2);
      ctx.fill();
    } else if (opts.detail !== false && H >= 9.5) {
      ctx.fillStyle = '#2e2420';
      ctx.fillRect(headX - headR * 0.38, headY, Math.max(0.8, headR * 0.18), Math.max(0.8, headR * 0.2));
      ctx.fillRect(headX + headR * 0.14, headY, Math.max(0.8, headR * 0.18), Math.max(0.8, headR * 0.2));
    }
  }
  // headwear on top (still visible from behind)
  if (occupation !== 'child') drawHeadwear(ctx, look, H, headX, headY, headR, back, fine);
  else {
    // child hair accents: pigtails / cowlick
    if (look.female) {
      ctx.fillStyle = look.hair;
      ctx.beginPath();
      ctx.arc(headX - headR * 0.95, headY - headR * 0.25, headR * 0.3, 0, Math.PI * 2);
      ctx.arc(headX + headR * 0.95, headY - headR * 0.25, headR * 0.3, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = look.accent;
      fillOval(ctx, headX - headR * 1.05, headY - headR * 0.48, headR * 0.16, headR * 0.16);
      fillOval(ctx, headX + headR * 1.05, headY - headR * 0.48, headR * 0.16, headR * 0.16);
    } else {
      ctx.fillStyle = look.hair;
      fillPoly(ctx, [
        [headX - headR * 0.16, headY - headR * 0.9], [headX + headR * 0.08, headY - headR * 1.32],
        [headX + headR * 0.3, headY - headR * 0.86],
      ]);
    }
  }
  if (portrait) {
    ctx.strokeStyle = 'rgba(255,236,196,0.42)';
    ctx.lineWidth = Math.max(1, H * 0.02);
    ctx.beginPath();
    ctx.arc(headX, headY, headR * 0.98, Math.PI * 1.02, Math.PI * 1.58);
    ctx.stroke();
  }
  ctx.restore();
}

// ---------------------------------------------------------------------------
// Animals
// ---------------------------------------------------------------------------

const ANIMAL_COLORS = {
  deer: ['#b07a4a', '#d8a870', '#75502f'],
  sheep: ['#ece6d3', '#fdf9ee', '#5d554c'],
  rabbit: ['#b68d5e', '#e8d4b0', '#7d5e3f'],
  wolf: ['#727e87', '#aab4ba', '#414c55'],
  bear: ['#6d4a33', '#966c4b', '#3c291d'],
  fish: ['#7cc2d5', '#e2f5f8', '#3d7f98'],
};

function animalLeg(ctx, xTop, yTop, xFoot, footLift, color, W, thick = 1, jointBend = 0) {
  const midY = (yTop + (-footLift)) * 0.5;
  const kneeX = xTop + (xFoot - xTop) * 0.45 + jointBend;
  const ankleX = xFoot;
  ctx.strokeStyle = color;
  ctx.lineWidth = W * 0.062 * thick;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(xTop, yTop);
  ctx.lineTo(kneeX, midY);
  ctx.lineTo(ankleX, -footLift - W * 0.045);
  ctx.stroke();
  ctx.fillStyle = '#3e2f24';
  roundRect(ctx, ankleX - W * 0.035, -footLift - W * 0.052, W * 0.085, W * 0.055, W * 0.02);
  ctx.fill();
}

export function drawAnimalSprite(ctx, animal, x, y, width, opts = {}) {
  const kind = animal.kind || 'rabbit';
  const colors = ANIMAL_COLORS[kind] || ANIMAL_COLORS.rabbit;
  const W = width;
  if (!(W > 0.8)) return;
  const facing = opts.facing === -1 ? -1 : 1;
  const phase = opts.phase || 0;
  const moving = Boolean(opts.moving);
  const detail = opts.detail !== false && W >= 12;

  if (kind === 'fish') {
    const flap = moving ? Math.sin(phase) : 0;
    ctx.save();
    ctx.translate(x, y + (opts.bob || 0));
    // soft ripple ring behind the body
    ctx.fillStyle = 'rgba(214, 242, 244, 0.22)';
    fillOval(ctx, 0, W * 0.04, W * 0.72, W * 0.22);
    ctx.scale(facing, 1);
    // tail fin (forks and drives the swim)
    ctx.save();
    ctx.translate(-W * 0.32, 0);
    ctx.rotate(flap * 0.56);
    ctx.fillStyle = colors[0];
    ctx.beginPath();
    ctx.moveTo(W * 0.04, 0);
    ctx.quadraticCurveTo(-W * 0.16, -W * 0.08, -W * 0.37, -W * 0.27);
    ctx.quadraticCurveTo(-W * 0.27, -W * 0.03, -W * 0.32, 0);
    ctx.quadraticCurveTo(-W * 0.27, W * 0.03, -W * 0.37, W * 0.27);
    ctx.quadraticCurveTo(-W * 0.16, W * 0.08, W * 0.04, 0);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = colors[2];
    ctx.lineWidth = Math.max(0.7, W * 0.033);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-W * 0.03, 0);
    ctx.lineTo(-W * 0.27, -W * 0.14);
    ctx.moveTo(-W * 0.03, 0);
    ctx.lineTo(-W * 0.29, 0);
    ctx.moveTo(-W * 0.03, 0);
    ctx.lineTo(-W * 0.27, W * 0.14);
    ctx.stroke();
    ctx.restore();
    // dorsal + belly fins
    ctx.fillStyle = colors[0];
    fillPoly(ctx, [
      [-W * 0.19, -W * 0.13], [-W * 0.03, -W * 0.31], [W * 0.11, -W * 0.12],
    ]);
    fillPoly(ctx, [
      [-W * 0.11, W * 0.14], [W * 0.01, W * 0.29], [W * 0.12, W * 0.12],
    ]);
    ctx.fillStyle = colors[2];
    fillPoly(ctx, [
      [-W * 0.14, -W * 0.15], [-W * 0.04, -W * 0.25], [W * 0.04, -W * 0.14],
    ]);
    // streamlined body
    ctx.fillStyle = colors[0];
    ctx.beginPath();
    ctx.moveTo(W * 0.48, W * 0.01);
    ctx.quadraticCurveTo(W * 0.25, -W * 0.23, -W * 0.08, -W * 0.18 + flap * W * 0.02);
    ctx.quadraticCurveTo(-W * 0.28, -W * 0.12, -W * 0.36, flap * W * 0.03);
    ctx.quadraticCurveTo(-W * 0.28, W * 0.13, -W * 0.06, W * 0.18 + flap * W * 0.02);
    ctx.quadraticCurveTo(W * 0.24, W * 0.21, W * 0.48, W * 0.01);
    ctx.closePath();
    ctx.fill();
    // dark back ridge and bright flank / belly
    ctx.fillStyle = colors[2];
    fillOval(ctx, W * 0.04, -W * 0.13 + flap * W * 0.015, W * 0.24, W * 0.045, -0.16);
    ctx.fillStyle = colors[1];
    ctx.beginPath();
    ctx.moveTo(W * 0.39, W * 0.03);
    ctx.quadraticCurveTo(W * 0.12, W * 0.02, -W * 0.16, W * 0.06);
    ctx.quadraticCurveTo(W * 0.06, W * 0.18, W * 0.35, W * 0.09);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.55)';
    fillOval(ctx, W * 0.08, -W * 0.075, W * 0.16, W * 0.035, -0.12);
    // eye + gill
    ctx.fillStyle = '#f7fbff';
    ctx.beginPath();
    ctx.arc(W * 0.29, -W * 0.035, Math.max(0.7, W * 0.045), 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#23343c';
    ctx.beginPath();
    ctx.arc(W * 0.3, -W * 0.035, Math.max(0.45, W * 0.024), 0, Math.PI * 2);
    ctx.fill();
    if (detail) {
      ctx.strokeStyle = 'rgba(40, 94, 114, 0.45)';
      ctx.lineWidth = Math.max(0.5, W * 0.016);
      ctx.beginPath();
      ctx.arc(W * 0.18, 0, W * 0.08, -0.7, 0.7);
      ctx.stroke();
    }
    ctx.restore();
    return;
  }

  const H = W * (kind === 'deer' ? 1.06 : kind === 'sheep' ? 0.82 : kind === 'rabbit' ? 0.86 : kind === 'wolf' ? 0.80 : 0.88);
  const walk = moving ? Math.sin(phase) : 0;
  const hop = kind === 'rabbit' && moving ? Math.max(0, Math.sin(phase)) * W * 0.16 : 0;

  ctx.save();
  ctx.translate(x, y - hop);
  ctx.scale(facing, 1);

  if (kind === 'deer') {
    const bodyY = -W * 0.64;
    const legTop = -W * 0.57;
    const nod = moving ? Math.sin(phase * 2) * W * 0.014 : 0;
    // far legs (dark), diagonal trot pairs
    const stepA = walk;
    const stepB = -walk;
    animalLeg(ctx, -W * 0.24, legTop, -W * 0.27 + stepA * W * 0.085, Math.max(0, stepA) * W * 0.068, colors[2], W, 0.92, -W * 0.02);
    animalLeg(ctx, W * 0.27, legTop, W * 0.25 + stepB * W * 0.085, Math.max(0, stepB) * W * 0.068, colors[2], W, 0.92, W * 0.015);
    // near legs (lit)
    animalLeg(ctx, -W * 0.33, legTop, -W * 0.34 + stepB * W * 0.085, Math.max(0, stepB) * W * 0.068, colors[0], W, 1, -W * 0.025);
    animalLeg(ctx, W * 0.21, legTop, W * 0.30 + stepA * W * 0.085, Math.max(0, stepA) * W * 0.068, colors[0], W, 1, W * 0.02);
    // tail
    ctx.fillStyle = '#f0dcc0';
    fillOval(ctx, -W * 0.36, bodyY - W * 0.06, W * 0.055, W * 0.075, -0.35);
    // body
    ctx.fillStyle = colors[0];
    fillOval(ctx, -W * 0.02, bodyY, W * 0.35, W * 0.19, -0.04);
    ctx.fillStyle = colors[1];
    fillOval(ctx, -W * 0.08, bodyY - W * 0.075, W * 0.25, W * 0.105, -0.08);
    ctx.fillStyle = '#ead5b4';
    fillOval(ctx, W * 0.05, bodyY + W * 0.105, W * 0.23, W * 0.07, -0.02);
    if (detail) {
      ctx.fillStyle = 'rgba(246, 226, 196, 0.75)';
      for (let i = 0; i < 3; i += 1) {
        fillOval(ctx, -W * 0.2 + i * W * 0.11, bodyY - W * 0.13, W * 0.025, W * 0.02);
      }
    }
    // long neck
    ctx.strokeStyle = colors[0];
    ctx.lineWidth = W * 0.15;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(W * 0.2, bodyY - W * 0.05);
    ctx.quadraticCurveTo(W * 0.27, bodyY - W * 0.22 + nod, W * 0.32, -W * 0.94 + nod);
    ctx.stroke();
    ctx.strokeStyle = colors[1];
    ctx.lineWidth = W * 0.06;
    ctx.beginPath();
    ctx.moveTo(W * 0.24, bodyY - W * 0.13);
    ctx.quadraticCurveTo(W * 0.295, bodyY - W * 0.25 + nod, W * 0.315, -W * 0.92 + nod);
    ctx.stroke();
    // pale throat
    ctx.strokeStyle = '#ecd8ba';
    ctx.lineWidth = W * 0.04;
    ctx.beginPath();
    ctx.moveTo(W * 0.34, bodyY - W * 0.14);
    ctx.lineTo(W * 0.365, -W * 0.88 + nod);
    ctx.stroke();
    // head + ears + muzzle
    const headX = W * 0.36;
    const headY = -W * 0.95 + nod;
    ctx.fillStyle = colors[0];
    fillOval(ctx, headX, headY, W * 0.135, W * 0.095, 0.18);
    fillOval(ctx, headX + W * 0.075, headY + W * 0.025, W * 0.085, W * 0.06, 0.18);
    ctx.fillStyle = colors[1];
    fillOval(ctx, headX - W * 0.02, headY - W * 0.035, W * 0.09, W * 0.045, 0.1);
    ctx.fillStyle = colors[2];
    ctx.beginPath();
    ctx.ellipse(headX - W * 0.085, headY - W * 0.085, W * 0.055, W * 0.022, -0.6, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#3a2b22';
    fillOval(ctx, headX + W * 0.13, headY + W * 0.04, W * 0.026, W * 0.02);
    // antlers (tall, branching silhouette)
    ctx.strokeStyle = '#e2cda3';
    ctx.lineWidth = Math.max(1, W * 0.036);
    ctx.lineCap = 'round';
    for (const side of [-1, 1]) {
      const bx = headX - W * 0.03 + side * W * 0.035;
      const by = headY - W * 0.075;
      ctx.beginPath();
      ctx.moveTo(bx, by);
      ctx.quadraticCurveTo(bx - W * 0.04, by - W * 0.11, bx - W * 0.14 + side * W * 0.05, by - W * 0.2);
      ctx.moveTo(bx - W * 0.07, by - W * 0.105);
      ctx.lineTo(bx - W * 0.18 + side * W * 0.02, by - W * 0.12);
      ctx.moveTo(bx - W * 0.11 + side * W * 0.03, by - W * 0.16);
      ctx.lineTo(bx - W * 0.06 + side * W * 0.06, by - W * 0.25);
      ctx.stroke();
    }
    if (detail) {
      ctx.fillStyle = '#2f241c';
      ctx.beginPath();
      ctx.arc(headX + W * 0.035, headY - W * 0.015, Math.max(0.7, W * 0.025), 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (kind === 'sheep') {
    const sway = moving ? Math.sin(phase) * W * 0.022 : 0;
    const bodyY = -W * 0.48 + sway;
    const legTop = -W * 0.36;
    const stepA = moving ? Math.sin(phase) * W * 0.055 : 0;
    animalLeg(ctx, -W * 0.25, legTop, -W * 0.27 - stepA, Math.max(0, walk) * W * 0.045, colors[2], W, 0.78);
    animalLeg(ctx, W * 0.18, legTop, W * 0.16 + stepA, Math.max(0, -walk) * W * 0.045, colors[2], W, 0.78);
    animalLeg(ctx, -W * 0.32, legTop, -W * 0.33 + stepA, Math.max(0, -walk) * W * 0.045, colors[2], W, 0.78);
    animalLeg(ctx, W * 0.25, legTop, W * 0.26 - stepA, Math.max(0, walk) * W * 0.045, colors[2], W, 0.78);
    // fluffy tail
    ctx.fillStyle = colors[1];
    ctx.beginPath();
    ctx.arc(-W * 0.43, bodyY - W * 0.06, W * 0.08, 0, Math.PI * 2);
    ctx.fill();
    // wool cloud: shaded lower mass, then bright clumps around the silhouette
    ctx.fillStyle = colors[2];
    fillOval(ctx, -W * 0.04, bodyY + W * 0.14, W * 0.34, W * 0.14);
    ctx.fillStyle = colors[0];
    fillOval(ctx, -W * 0.04, bodyY, W * 0.38, W * 0.235);
    const clumps = [
      [-0.34, -0.04, 0.13], [-0.23, -0.19, 0.15], [-0.04, -0.25, 0.16], [0.16, -0.2, 0.15],
      [0.31, -0.07, 0.13], [0.28, 0.1, 0.12], [0.1, 0.16, 0.13], [-0.12, 0.18, 0.14], [-0.3, 0.11, 0.12],
    ];
    for (let i = 0; i < clumps.length; i += 1) {
      ctx.fillStyle = i % 2 === 0 ? colors[1] : colors[0];
      ctx.beginPath();
      ctx.arc(-W * 0.04 + clumps[i][0] * W, bodyY + clumps[i][1] * W, clumps[i][2] * W, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = 'rgba(255,255,255,0.55)';
    fillOval(ctx, -W * 0.14, bodyY - W * 0.22, W * 0.16, W * 0.07, -0.25);
    // dark face with wool cap
    const headX = W * 0.35;
    const headY = bodyY - W * 0.02;
    ctx.fillStyle = colors[2];
    fillOval(ctx, headX, headY, W * 0.12, W * 0.105, 0.18);
    fillOval(ctx, headX + W * 0.07, headY + W * 0.035, W * 0.07, W * 0.06, 0.15);
    ctx.fillStyle = colors[1];
    ctx.beginPath();
    ctx.arc(headX - W * 0.02, headY - W * 0.1, W * 0.085, 0, Math.PI * 2);
    ctx.fill();
    // ears
    ctx.fillStyle = colors[2];
    ctx.beginPath();
    ctx.ellipse(headX - W * 0.07, headY - W * 0.01, W * 0.075, W * 0.032, -0.35, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(headX + W * 0.1, headY - W * 0.01, W * 0.065, W * 0.03, 0.35, 0, Math.PI * 2);
    ctx.fill();
    if (detail) {
      ctx.fillStyle = '#1f1b18';
      ctx.beginPath();
      ctx.arc(headX + W * 0.03, headY - W * 0.025, Math.max(0.6, W * 0.022), 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#e5d9c2';
      fillOval(ctx, headX + W * 0.09, headY + W * 0.055, W * 0.035, W * 0.022);
    }
  } else if (kind === 'rabbit') {
    const stretch = moving ? Math.sin(phase) : 0;
    const air = Math.max(0, stretch);
    const squash = moving ? Math.max(0, -stretch) * W * 0.025 : 0;
    const bodyY = -W * 0.31 - air * W * 0.035 + squash;
    const tilt = moving ? -air * 0.12 + squash * 0.4 : 0;
    // cotton tail
    ctx.fillStyle = '#fbf7ec';
    ctx.beginPath();
    ctx.arc(-W * 0.35, bodyY - W * 0.01, W * 0.085, 0, Math.PI * 2);
    ctx.fill();
    // big hind foot + haunch (tucked while airborne)
    const footTuck = air * W * 0.085;
    ctx.fillStyle = colors[2];
    fillOval(ctx, -W * 0.16, -W * 0.04 - footTuck, W * 0.17, W * 0.05, -0.08 - tilt);
    ctx.fillStyle = colors[0];
    fillOval(ctx, -W * 0.14, bodyY, W * (0.2 + air * 0.02), W * (0.2 - air * 0.015), -0.15 + tilt);
    // body
    ctx.fillStyle = colors[0];
    fillOval(ctx, -W * 0.04, bodyY, W * (0.31 + air * 0.025), W * (0.22 - air * 0.02), -0.18 + tilt);
    ctx.fillStyle = colors[1];
    fillOval(ctx, W * 0.01, bodyY + W * 0.07, W * 0.2, W * 0.12, -0.12 + tilt);
    ctx.fillStyle = colors[1];
    fillOval(ctx, -W * 0.2, bodyY - W * 0.08, W * 0.12, W * 0.06, -0.3 + tilt);
    // front paws tucked or resting
    ctx.fillStyle = colors[0];
    const pawY = -W * (moving ? 0.12 + air * 0.06 : 0.05) - footTuck * 0.4;
    fillOval(ctx, W * 0.15, pawY, W * 0.045, W * 0.085, 0.15 + tilt);
    fillOval(ctx, W * 0.22, pawY + W * 0.015, W * 0.04, W * 0.075, 0.15 + tilt);
    // head
    const headX = W * 0.21 + air * W * 0.015;
    const headY = bodyY - W * 0.17 + air * W * 0.015;
    ctx.fillStyle = colors[0];
    ctx.beginPath();
    ctx.arc(headX, headY, W * 0.15, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = colors[1];
    fillOval(ctx, headX + W * 0.08, headY + W * 0.04, W * 0.085, W * 0.065);
    ctx.fillStyle = '#e7a7a0';
    fillOval(ctx, headX + W * 0.15, headY + W * 0.02, W * 0.028, W * 0.025);
    // long ears swept back while hopping
    const earBack = moving ? air * 0.62 + 0.12 : 0;
    for (const [ox, rot] of [[-0.02, -0.28 - earBack], [0.07, -0.02 - earBack]]) {
      ctx.save();
      ctx.translate(headX + ox * W, headY - W * 0.11);
      ctx.rotate(rot);
      ctx.fillStyle = colors[0];
      fillOval(ctx, 0, -W * 0.14, W * 0.05, W * 0.185);
      ctx.fillStyle = '#efb9b0';
      fillOval(ctx, 0, -W * 0.14, W * 0.024, W * 0.115);
      ctx.restore();
    }
    if (detail) {
      ctx.fillStyle = '#2c211b';
      ctx.beginPath();
      ctx.arc(headX + W * 0.055, headY - W * 0.025, Math.max(0.7, W * 0.026), 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (kind === 'wolf') {
    const sway = moving ? Math.sin(phase) * W * 0.012 : 0;
    const bodyY = -W * 0.52 + sway;
    const legTop = -W * 0.46;
    const stepA = walk;
    const stepB = -walk;
    // tail: bushy, sweeping low behind
    ctx.save();
    ctx.translate(-W * 0.38, bodyY - W * 0.02);
    ctx.rotate((moving ? Math.sin(phase * 2) * 0.12 : 0) - 0.15);
    ctx.strokeStyle = colors[0];
    ctx.lineWidth = W * 0.15;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.quadraticCurveTo(-W * 0.22, -W * 0.08, -W * 0.4, W * 0.06);
    ctx.stroke();
    ctx.strokeStyle = colors[2];
    ctx.lineWidth = W * 0.09;
    ctx.beginPath();
    ctx.moveTo(-W * 0.25, -W * 0.015);
    ctx.quadraticCurveTo(-W * 0.34, W * 0.01, -W * 0.4, W * 0.06);
    ctx.stroke();
    ctx.restore();
    // far legs
    animalLeg(ctx, -W * 0.27, legTop, -W * 0.3 + stepB * W * 0.09, Math.max(0, stepB) * W * 0.062, colors[2], W, 0.9, -W * 0.035);
    animalLeg(ctx, W * 0.21, legTop, W * 0.2 + stepA * W * 0.09, Math.max(0, stepA) * W * 0.062, colors[2], W, 0.9, W * 0.02);
    // near legs
    animalLeg(ctx, -W * 0.34, legTop, -W * 0.36 + stepA * W * 0.09, Math.max(0, stepA) * W * 0.062, colors[0], W, 0.95, -W * 0.04);
    animalLeg(ctx, W * 0.26, legTop, W * 0.3 + stepB * W * 0.09, Math.max(0, stepB) * W * 0.062, colors[0], W, 0.95, W * 0.025);
    // lean body, ruff and darker back
    ctx.fillStyle = colors[0];
    fillOval(ctx, -W * 0.04, bodyY, W * 0.42, W * 0.165, -0.04);
    ctx.fillStyle = colors[2];
    fillOval(ctx, -W * 0.06, bodyY - W * 0.1, W * 0.32, W * 0.065, -0.06);
    ctx.fillStyle = colors[1];
    fillOval(ctx, W * 0.06, bodyY + W * 0.085, W * 0.24, W * 0.065, 0.02);
    // neck and low head
    ctx.fillStyle = colors[0];
    fillOval(ctx, W * 0.3, bodyY - W * 0.02, W * 0.15, W * 0.12, -0.2);
    const headX = W * 0.4;
    const headY = bodyY + W * 0.0;
    ctx.fillStyle = colors[0];
    fillOval(ctx, headX, headY, W * 0.145, W * 0.105, 0.12);
    // chest ruff
    ctx.fillStyle = colors[1];
    fillOval(ctx, W * 0.27, bodyY + W * 0.09, W * 0.09, W * 0.1, 0.15);
    // pointed ears
    ctx.fillStyle = colors[0];
    fillPoly(ctx, [
      [headX - W * 0.08, headY - W * 0.07], [headX - W * 0.1, headY - W * 0.23], [headX + W * 0.02, headY - W * 0.09],
    ]);
    fillPoly(ctx, [
      [headX + W * 0.03, headY - W * 0.09], [headX + W * 0.08, headY - W * 0.22], [headX + W * 0.13, headY - W * 0.05],
    ]);
    ctx.fillStyle = colors[2];
    fillPoly(ctx, [
      [headX - W * 0.065, headY - W * 0.09], [headX - W * 0.085, headY - W * 0.185], [headX - W * 0.015, headY - W * 0.1],
    ]);
    fillPoly(ctx, [
      [headX + W * 0.05, headY - W * 0.09], [headX + W * 0.082, headY - W * 0.175], [headX + W * 0.105, headY - W * 0.06],
    ]);
    // muzzle + nose
    ctx.fillStyle = colors[1];
    fillOval(ctx, headX + W * 0.115, headY + W * 0.045, W * 0.085, W * 0.055, 0.12);
    ctx.fillStyle = '#1f2428';
    fillOval(ctx, headX + W * 0.18, headY + W * 0.03, W * 0.032, W * 0.028);
    if (detail) {
      ctx.fillStyle = '#f0d48a';
      ctx.beginPath();
      ctx.arc(headX + W * 0.055, headY - W * 0.015, Math.max(0.8, W * 0.026), 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#23282c';
      ctx.beginPath();
      ctx.arc(headX + W * 0.06, headY - W * 0.015, Math.max(0.45, W * 0.014), 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (kind === 'bear') {
    const sway = moving ? Math.sin(phase * 0.85) * W * 0.028 : 0;
    const bobY = moving ? Math.abs(Math.sin(phase * 0.85)) * W * 0.018 : 0;
    const bodyY = -W * 0.46 - bobY + sway * 0.3;
    const legTop = -W * 0.42;
    const stepA = moving ? Math.sin(phase * 0.85) * W * 0.068 : 0;
    const stepB = -stepA;
    const liftA = moving ? Math.max(0, Math.sin(phase * 0.85)) * W * 0.05 : 0;
    const liftB = moving ? Math.max(0, -Math.sin(phase * 0.85)) * W * 0.05 : 0;
    // far legs: thick columns with wide paws
    animalLeg(ctx, -W * 0.26, legTop, -W * 0.28 + stepB, liftB, colors[2], W, 1.7, -W * 0.02);
    animalLeg(ctx, W * 0.19, legTop, W * 0.2 + stepA, liftA, colors[2], W, 1.7, W * 0.015);
    // rear + barrel body + signature shoulder hump
    ctx.fillStyle = colors[0];
    fillOval(ctx, -W * 0.03, bodyY, W * 0.45, W * 0.27, -0.03);
    fillOval(ctx, W * 0.11, bodyY - W * 0.18, W * 0.25, W * 0.2, -0.12);
    ctx.fillStyle = colors[1];
    fillOval(ctx, -W * 0.06, bodyY - W * 0.13, W * 0.3, W * 0.12, -0.12);
    fillOval(ctx, W * 0.13, bodyY - W * 0.26, W * 0.18, W * 0.105, -0.1);
    ctx.fillStyle = 'rgba(40, 26, 16, 0.3)';
    fillOval(ctx, -W * 0.04, bodyY + W * 0.17, W * 0.36, W * 0.1);
    // near legs
    animalLeg(ctx, -W * 0.33, legTop, -W * 0.36 + stepA, liftA, colors[0], W, 1.72, -W * 0.025);
    animalLeg(ctx, W * 0.26, legTop, W * 0.28 + stepB, liftB, colors[0], W, 1.72, W * 0.02);
    // head, round ears, pale muzzle
    const headX = W * 0.39 + sway * 0.4;
    const headY = bodyY - W * 0.075;
    ctx.fillStyle = colors[0];
    ctx.beginPath();
    ctx.arc(headX - W * 0.1, headY - W * 0.15, W * 0.06, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(headX + W * 0.1, headY - W * 0.14, W * 0.06, 0, Math.PI * 2);
    ctx.fill();
    fillOval(ctx, headX, headY, W * 0.185, W * 0.16, 0.08);
    ctx.fillStyle = colors[1];
    fillOval(ctx, headX + W * 0.09, headY + W * 0.055, W * 0.11, W * 0.08, 0.1);
    ctx.fillStyle = '#d8b48c';
    fillOval(ctx, headX + W * 0.105, headY + W * 0.065, W * 0.085, W * 0.06, 0.1);
    ctx.fillStyle = '#2a1e18';
    fillOval(ctx, headX + W * 0.175, headY + W * 0.045, W * 0.04, W * 0.033);
    if (detail) {
      ctx.fillStyle = '#2a1e18';
      ctx.beginPath();
      ctx.arc(headX + W * 0.025, headY - W * 0.025, Math.max(0.8, W * 0.026), 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(40, 26, 16, 0.35)';
      ctx.lineWidth = Math.max(0.6, W * 0.015);
      ctx.beginPath();
      ctx.arc(headX + W * 0.1, headY + W * 0.105, W * 0.045, 0.1 * Math.PI, 0.9 * Math.PI);
      ctx.stroke();
    }
  }
  ctx.restore();
}

// ---------------------------------------------------------------------------
// Bottom-panel portraits (reuse the same atlas / character art)
// ---------------------------------------------------------------------------

export function drawHomestead(ctx, type, x, y, size) {
  const name = type === 'farm' ? 'farm_prop' : 'house_thatch_a';
  const entry = spriteEntry('village', name);
  if (!entry) return;
  const destW = size * 1.88;
  const destH = size * 1.88;
  const ax = x - destW * (entry.anchorX / entry.w);
  const ay = y + size * 0.34 - destH * (entry.anchorY / entry.h);
  const source = images.village;
  ctx.save();
  ctx.imageSmoothingEnabled = true;
  if ('imageSmoothingQuality' in ctx) ctx.imageSmoothingQuality = 'high';
  if (source) {
    ctx.drawImage(source, entry.x, entry.y, entry.w, entry.h, ax, ay, destW, destH);
  } else {
    drawFallbackSprite(ctx, 'village', name, ax, ay, destW, destH, entry);
  }
  ctx.restore();
}

function drawPortraitBadge(ctx, look, cx, cy, r) {
  // dark medallion with a small occupation glyph, fully inside the 40x40 button
  ctx.fillStyle = '#173a36';
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = look.gold;
  ctx.lineWidth = Math.max(1, r * 0.18);
  ctx.stroke();
  const s = r * 0.62;
  ctx.save();
  ctx.translate(cx, cy);
  const occ = look.occupation;
  if (occ === 'farmer') {
    ctx.strokeStyle = '#f2cf68';
    ctx.lineWidth = Math.max(1, r * 0.16);
    ctx.beginPath();
    ctx.moveTo(-s * 0.2, s * 0.85);
    ctx.lineTo(-s * 0.2, -s * 0.8);
    ctx.stroke();
    ctx.fillStyle = '#f2cf68';
    for (const side of [-1, 1]) {
      for (let i = 0; i < 2; i += 1) {
        fillOval(ctx, -s * 0.2 + side * s * 0.32, -s * 0.45 + i * s * 0.42, s * 0.25, s * 0.15, side * 0.65);
      }
    }
  } else if (occ === 'lumberjack') {
    ctx.strokeStyle = '#e3c58f';
    ctx.lineWidth = Math.max(1, r * 0.16);
    ctx.beginPath();
    ctx.moveTo(-s * 0.55, s * 0.8);
    ctx.lineTo(s * 0.3, -s * 0.75);
    ctx.stroke();
    ctx.fillStyle = '#eef2f3';
    fillPoly(ctx, [[s * 0.05, -s * 0.9], [s * 0.85, -s * 0.45], [s * 0.45, -s * 0.05], [s * 0.12, -s * 0.35]]);
  } else if (occ === 'miner') {
    ctx.strokeStyle = '#e3c58f';
    ctx.lineWidth = Math.max(1, r * 0.16);
    ctx.beginPath();
    ctx.moveTo(-s * 0.15, s * 0.85);
    ctx.lineTo(s * 0.1, -s * 0.7);
    ctx.stroke();
    ctx.strokeStyle = '#eef2f3';
    ctx.lineWidth = Math.max(1.2, r * 0.2);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(0, -s * 0.2, s * 0.7, Math.PI * 1.12, Math.PI * 1.88);
    ctx.stroke();
  } else if (occ === 'hunter') {
    ctx.strokeStyle = '#e3c58f';
    ctx.lineWidth = Math.max(1, r * 0.18);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(-s * 0.15, 0, s * 0.72, -Math.PI * 0.45, Math.PI * 0.45);
    ctx.stroke();
    ctx.strokeStyle = '#f6ecd0';
    ctx.lineWidth = Math.max(0.7, r * 0.1);
    ctx.beginPath();
    ctx.moveTo(s * 0.35, -s * 0.55);
    ctx.lineTo(s * 0.35, s * 0.55);
    ctx.stroke();
    ctx.strokeStyle = '#f2cf68';
    ctx.lineWidth = Math.max(0.8, r * 0.12);
    ctx.beginPath();
    ctx.moveTo(-s * 0.35, 0);
    ctx.lineTo(s * 0.75, 0);
    ctx.stroke();
  } else if (occ === 'fisher') {
    ctx.fillStyle = '#9ad6e4';
    fillOval(ctx, -s * 0.08, 0, s * 0.55, s * 0.28);
    fillPoly(ctx, [[-s * 0.5, 0], [-s * 0.92, -s * 0.42], [-s * 0.82, 0], [-s * 0.92, s * 0.42]]);
    ctx.fillStyle = '#173a36';
    ctx.beginPath();
    ctx.arc(s * 0.28, -s * 0.06, Math.max(0.6, r * 0.07), 0, Math.PI * 2);
    ctx.fill();
  } else if (occ === 'builder') {
    ctx.strokeStyle = '#e3c58f';
    ctx.lineWidth = Math.max(1, r * 0.16);
    ctx.beginPath();
    ctx.moveTo(-s * 0.45, s * 0.8);
    ctx.lineTo(s * 0.25, -s * 0.55);
    ctx.stroke();
    ctx.save();
    ctx.translate(s * 0.3, -s * 0.65);
    ctx.rotate(0.55);
    ctx.fillStyle = '#eef2f3';
    roundRect(ctx, -s * 0.55, -s * 0.26, s * 1.1, s * 0.52, s * 0.12);
    ctx.fill();
    ctx.restore();
  } else if (occ === 'trader') {
    ctx.fillStyle = '#f2cf68';
    ctx.beginPath();
    ctx.arc(0, 0, s * 0.72, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#a8782c';
    ctx.beginPath();
    ctx.arc(0, 0, s * 0.52, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#f2cf68';
    ctx.beginPath();
    ctx.arc(0, 0, s * 0.36, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#fff0a8';
    fillOval(ctx, -s * 0.18, -s * 0.2, s * 0.16, s * 0.12);
  } else if (occ === 'soldier') {
    ctx.fillStyle = '#e8d9b8';
    ctx.beginPath();
    ctx.moveTo(-s * 0.6, -s * 0.55);
    ctx.lineTo(s * 0.6, -s * 0.55);
    ctx.lineTo(s * 0.6, s * 0.1);
    ctx.quadraticCurveTo(s * 0.3, s * 0.6, 0, s * 0.85);
    ctx.quadraticCurveTo(-s * 0.3, s * 0.6, -s * 0.6, s * 0.1);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#c9583f';
    ctx.fillRect(-s * 0.07, -s * 0.38, s * 0.14, s * 0.86);
    ctx.fillRect(-s * 0.34, -s * 0.16, s * 0.68, s * 0.14);
  } else if (occ === 'scholar') {
    ctx.fillStyle = '#f4ead2';
    fillPoly(ctx, [[-s * 0.75, -s * 0.45], [0, -s * 0.62], [0, s * 0.55], [-s * 0.75, s * 0.4]]);
    fillPoly(ctx, [[s * 0.75, -s * 0.45], [0, -s * 0.62], [0, s * 0.55], [s * 0.75, s * 0.4]]);
    ctx.strokeStyle = '#a8782c';
    ctx.lineWidth = Math.max(0.7, r * 0.11);
    ctx.beginPath();
    ctx.moveTo(0, -s * 0.6);
    ctx.lineTo(0, s * 0.55);
    ctx.stroke();
  } else if (occ === 'leader') {
    ctx.fillStyle = '#f2cf68';
    fillPoly(ctx, [
      [-s * 0.75, s * 0.42], [-s * 0.8, -s * 0.35], [-s * 0.35, 0], [0, -s * 0.62],
      [s * 0.35, 0], [s * 0.8, -s * 0.35], [s * 0.75, s * 0.42],
    ]);
    ctx.fillStyle = '#c9583f';
    fillOval(ctx, 0, s * 0.28, s * 0.14, s * 0.14);
  } else if (occ === 'child') {
    ctx.fillStyle = '#ef7a5c';
    ctx.beginPath();
    ctx.arc(0, 0, s * 0.7, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#fff0c8';
    fillOval(ctx, -s * 0.22, -s * 0.24, s * 0.18, s * 0.14);
    ctx.fillStyle = '#3f7e89';
    fillOval(ctx, s * 0.26, s * 0.15, s * 0.17, s * 0.17);
  } else {
    // forager basket
    ctx.fillStyle = '#d9b56c';
    ctx.beginPath();
    ctx.moveTo(-s * 0.6, -s * 0.2);
    ctx.lineTo(s * 0.6, -s * 0.2);
    ctx.lineTo(s * 0.4, s * 0.65);
    ctx.lineTo(-s * 0.4, s * 0.65);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#f2e5c4';
    ctx.lineWidth = Math.max(0.8, r * 0.12);
    ctx.beginPath();
    ctx.arc(0, -s * 0.18, s * 0.42, Math.PI, 0);
    ctx.stroke();
    ctx.fillStyle = '#5f8f45';
    fillOval(ctx, -s * 0.2, -s * 0.32, s * 0.24, s * 0.14, -0.5);
    fillOval(ctx, s * 0.18, -s * 0.34, s * 0.22, s * 0.13, 0.4);
    ctx.fillStyle = '#c9583f';
    fillOval(ctx, s * 0.02, -s * 0.32, s * 0.13, s * 0.12);
  }
  ctx.restore();
}

/**
 * 40x40-friendly bust portrait: face, shoulders and occupation marker inside a
 * round badge. Keeps the (x, y, size) convention: feet baseline at y, full
 * figure height `size`, bounding box centred on x.
 */
export function drawVillagerPortrait(ctx, human, x, y, size, uniform = null) {
  const look = villagerLook(human, uniform);
  const R = size * 0.5;
  const cx = x;
  const cy = y - R;
  ctx.save();
  // circular background tinted by the kingdom/occupation colour
  const bgBase = look.uniform || look.tunic;
  const bgLight = mixHex(bgBase, '#fff4d8', 0.62);
  const bgMid = mixHex(bgBase, '#c9d3a0', 0.55);
  const grad = ctx.createLinearGradient(cx, cy - R, cx, cy + R);
  grad.addColorStop(0, bgLight);
  grad.addColorStop(1, bgMid);
  ctx.beginPath();
  ctx.arc(cx, cy, R * 0.95, 0, Math.PI * 2);
  ctx.fillStyle = grad;
  ctx.fill();
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, R * 0.95, 0, Math.PI * 2);
  ctx.clip();

  const P = size;
  // soft landscape bands behind the bust
  ctx.fillStyle = 'rgba(255, 246, 220, 0.28)';
  ctx.beginPath();
  ctx.arc(cx - R * 0.35, cy - R * 0.44, R * 0.58, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = mixHex(bgBase, '#4f6d4e', 0.45);
  ctx.beginPath();
  ctx.moveTo(cx - R, cy + R * 0.52);
  ctx.quadraticCurveTo(cx - R * 0.35, cy + R * 0.22, cx + R * 0.1, cy + R * 0.48);
  ctx.quadraticCurveTo(cx + R * 0.55, cy + R * 0.3, cx + R, cy + R * 0.5);
  ctx.lineTo(cx + R, cy + R);
  ctx.lineTo(cx - R, cy + R);
  ctx.closePath();
  ctx.fill();

  // occupation props peeking behind shoulders
  const shoulderY = cy + R * 0.42;
  const shoulderW = R * 0.72;
  const headR = P * 0.225;
  const headY = cy - P * 0.06;
  if (look.occupation === 'forager') {
    drawWovenBasket(ctx, look, P * 0.72, cx - R * 0.62, cy + R * 0.28, 1.35, true);
  } else if (look.occupation === 'hunter') {
    drawQuiver(ctx, look, P * 0.78, cx - R * 0.55, cy + R * 0.12, false);
    ctx.strokeStyle = '#9a6a3e';
    ctx.lineWidth = Math.max(1.2, P * 0.035);
    ctx.beginPath();
    ctx.arc(cx + R * 0.7, cy + R * 0.25, R * 0.55, -Math.PI * 0.75, Math.PI * 0.15);
    ctx.stroke();
  } else if (look.occupation === 'trader') {
    drawTraderPack(ctx, look, P * 0.8, cx - R * 0.66, cy + R * 0.35, true);
  } else if (look.occupation === 'soldier') {
    drawSoldierShield(ctx, look, P * 0.86, cx - R * 0.74, cy + R * 0.46, 1.25, false);
    // spear shaft behind the opposite shoulder
    strokeLine(ctx, cx + R * 0.74, cy + R * 0.95, cx + R * 0.76, cy - R * 0.7, Math.max(1.2, P * 0.03), '#7b5a3c');
    ctx.fillStyle = look.steel;
    fillPoly(ctx, [
      [cx + R * 0.76, cy - R * 0.98], [cx + R * 0.88, cy - R * 0.72],
      [cx + R * 0.76, cy - R * 0.62], [cx + R * 0.64, cy - R * 0.72],
    ]);
  } else if (look.occupation === 'fisher') {
    strokeLine(ctx, cx + R * 0.45, cy + R * 0.85, cx + R * 0.9, cy - R * 0.55, Math.max(1.1, P * 0.028), '#8a6a44');
    ctx.strokeStyle = 'rgba(245, 240, 220, 0.85)';
    ctx.lineWidth = Math.max(0.7, P * 0.014);
    ctx.beginPath();
    ctx.moveTo(cx + R * 0.9, cy - R * 0.55);
    ctx.quadraticCurveTo(cx + R * 0.98, cy, cx + R * 0.84, cy + R * 0.45);
    ctx.stroke();
  } else if (look.occupation === 'farmer') {
    strokeLine(ctx, cx + R * 0.58, cy + R * 0.95, cx + R * 0.62, cy - R * 0.35, Math.max(1.2, P * 0.03), '#8a5f3b');
    ctx.fillStyle = look.steel;
    fillPoly(ctx, [
      [cx + R * 0.58, cy - R * 0.35], [cx + R * 0.92, cy - R * 0.25],
      [cx + R * 0.88, cy - R * 0.08], [cx + R * 0.58, cy - R * 0.18],
    ]);
  } else if (look.occupation === 'lumberjack') {
    strokeLine(ctx, cx + R * 0.52, cy + R * 0.62, cx - R * 0.25, cy - R * 0.62, Math.max(1.4, P * 0.038), '#8a5f3b');
    ctx.fillStyle = look.steel;
    ctx.beginPath();
    ctx.moveTo(cx - R * 0.14, cy - R * 0.7);
    ctx.quadraticCurveTo(cx - R * 0.78, cy - R * 0.62, cx - R * 0.68, cy - R * 0.16);
    ctx.quadraticCurveTo(cx - R * 0.42, cy - R * 0.36, cx - R * 0.12, cy - R * 0.42);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = look.steelLight;
    ctx.beginPath();
    ctx.moveTo(cx - R * 0.2, cy - R * 0.62);
    ctx.quadraticCurveTo(cx - R * 0.62, cy - R * 0.56, cx - R * 0.58, cy - R * 0.28);
    ctx.quadraticCurveTo(cx - R * 0.38, cy - R * 0.42, cx - R * 0.2, cy - R * 0.46);
    ctx.closePath();
    ctx.fill();
  } else if (look.occupation === 'miner') {
    strokeLine(ctx, cx + R * 0.58, cy + R * 0.85, cx + R * 0.54, cy - R * 0.55, Math.max(1.2, P * 0.03), '#8a5f3b');
    ctx.strokeStyle = look.steel;
    ctx.lineWidth = Math.max(1.4, P * 0.044);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(cx + R * 0.54, cy - R * 0.42, R * 0.36, Math.PI * 1.1, Math.PI * 1.9);
    ctx.stroke();
  } else if (look.occupation === 'builder') {
    strokeLine(ctx, cx + R * 0.56, cy + R * 0.72, cx + R * 0.68, cy + R * 0.1, Math.max(1.2, P * 0.032), '#8a5f3b');
    ctx.save();
    ctx.translate(cx + R * 0.7, cy + R * 0.02);
    ctx.rotate(0.5);
    ctx.fillStyle = look.steel;
    roundRect(ctx, -P * 0.085, -P * 0.05, P * 0.17, P * 0.095, P * 0.02);
    ctx.fill();
    ctx.fillStyle = look.steelLight;
    roundRect(ctx, -P * 0.07, -P * 0.04, P * 0.06, P * 0.038, P * 0.01);
    ctx.fill();
    ctx.restore();
  } else if (look.occupation === 'leader') {
    strokeLine(ctx, cx + R * 0.66, cy + R * 0.9, cx + R * 0.72, cy - R * 0.42, Math.max(1.3, P * 0.034), '#b88a3e');
    ctx.fillStyle = look.gold;
    ctx.beginPath();
    ctx.arc(cx + R * 0.72, cy - R * 0.52, P * 0.075, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = look.goldLight;
    ctx.beginPath();
    ctx.arc(cx + R * 0.69, cy - R * 0.55, P * 0.03, 0, Math.PI * 2);
    ctx.fill();
  } else if (look.occupation === 'scholar') {
    // scroll case on the back shoulder
    ctx.save();
    ctx.translate(cx - R * 0.58, cy + R * 0.2);
    ctx.rotate(0.35);
    ctx.fillStyle = '#e3d4ae';
    roundRect(ctx, -P * 0.035, -P * 0.16, P * 0.07, P * 0.32, P * 0.02);
    ctx.fill();
    ctx.fillStyle = '#7b4a3e';
    ctx.fillRect(-P * 0.035, -P * 0.03, P * 0.07, P * 0.055);
    ctx.restore();
  } else if (look.occupation === 'child') {
    ctx.fillStyle = look.accent;
    ctx.beginPath();
    ctx.arc(cx - R * 0.66, cy + R * 0.5, P * 0.08, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = look.cream;
    ctx.beginPath();
    ctx.arc(cx - R * 0.7, cy + R * 0.46, P * 0.032, 0, Math.PI * 2);
    ctx.fill();
  }

  // shoulders / upper body
  const bodyH = P * 0.34;
  ctx.fillStyle = look.tunic;
  ctx.beginPath();
  ctx.moveTo(cx - shoulderW * 1.12, shoulderY + bodyH);
  ctx.quadraticCurveTo(cx - shoulderW * 1.02, shoulderY - P * 0.04, cx - shoulderW * 0.38, shoulderY - P * 0.02);
  ctx.lineTo(cx + shoulderW * 0.38, shoulderY - P * 0.02);
  ctx.quadraticCurveTo(cx + shoulderW * 1.02, shoulderY - P * 0.04, cx + shoulderW * 1.12, shoulderY + bodyH);
  ctx.lineTo(cx + shoulderW * 1.12, cy + R * 1.2);
  ctx.lineTo(cx - shoulderW * 1.12, cy + R * 1.2);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = look.tunicLight;
  ctx.beginPath();
  ctx.moveTo(cx - shoulderW * 1.08, shoulderY + bodyH);
  ctx.quadraticCurveTo(cx - shoulderW * 0.96, shoulderY, cx - shoulderW * 0.42, shoulderY);
  ctx.lineTo(cx - shoulderW * 0.3, shoulderY + bodyH);
  ctx.lineTo(cx - shoulderW * 0.95, shoulderY + bodyH);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = look.tunicDark;
  ctx.beginPath();
  ctx.moveTo(cx + shoulderW * 1.12, shoulderY + bodyH);
  ctx.quadraticCurveTo(cx + shoulderW * 1.02, shoulderY - P * 0.04, cx + shoulderW * 0.5, shoulderY - P * 0.015);
  ctx.lineTo(cx + shoulderW * 0.42, shoulderY + bodyH);
  ctx.closePath();
  ctx.fill();

  // occupation collar / garment marker on the bust
  const occ = look.occupation;
  if (occ === 'farmer' || occ === 'fisher') {
    ctx.fillStyle = occ === 'fisher' ? '#d9d3b4' : look.cream;
    roundRect(ctx, cx - shoulderW * 0.42, shoulderY - P * 0.01, shoulderW * 0.84, bodyH + P * 0.04, P * 0.025);
    ctx.fill();
    strokeLine(ctx, cx - shoulderW * 0.34, shoulderY + P * 0.01, cx - shoulderW * 0.75, shoulderY - P * 0.03, P * 0.025, look.leather);
    strokeLine(ctx, cx + shoulderW * 0.34, shoulderY + P * 0.01, cx + shoulderW * 0.75, shoulderY - P * 0.03, P * 0.025, look.leatherDark);
  } else if (occ === 'lumberjack' || occ === 'builder') {
    ctx.fillStyle = occ === 'builder' ? look.leather : look.tunicDeep;
    ctx.beginPath();
    ctx.moveTo(cx - shoulderW * 0.95, shoulderY);
    ctx.lineTo(cx - shoulderW * 0.32, shoulderY);
    ctx.lineTo(cx - shoulderW * 0.46, shoulderY + bodyH);
    ctx.lineTo(cx - shoulderW * 1.0, shoulderY + bodyH);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(cx + shoulderW * 0.95, shoulderY);
    ctx.lineTo(cx + shoulderW * 0.32, shoulderY);
    ctx.lineTo(cx + shoulderW * 0.46, shoulderY + bodyH);
    ctx.lineTo(cx + shoulderW * 1.0, shoulderY + bodyH);
    ctx.closePath();
    ctx.fill();
    if (occ === 'lumberjack') {
      strokeLine(ctx, cx - shoulderW * 0.4, shoulderY, cx - shoulderW * 0.5, shoulderY + bodyH, P * 0.03, look.accent);
      strokeLine(ctx, cx + shoulderW * 0.4, shoulderY, cx + shoulderW * 0.5, shoulderY + bodyH, P * 0.03, look.accentDark || tintHex(look.accent, -40));
    }
  } else if (occ === 'soldier') {
    ctx.fillStyle = look.steel;
    roundRect(ctx, cx - shoulderW * 0.72, shoulderY - P * 0.02, shoulderW * 1.44, bodyH + P * 0.08, P * 0.03);
    ctx.fill();
    ctx.fillStyle = look.steelLight;
    fillOval(ctx, cx - shoulderW * 0.5, shoulderY + P * 0.02, shoulderW * 0.5, P * 0.05, -0.05);
    ctx.fillStyle = look.tunic;
    roundRect(ctx, cx - P * 0.03, shoulderY - P * 0.005, P * 0.06, bodyH + P * 0.05, P * 0.015);
    ctx.fill();
    ctx.fillStyle = look.gold;
    fillOval(ctx, cx, shoulderY + P * 0.13, P * 0.035, P * 0.035);
    ctx.fillStyle = look.steelDark;
    fillOval(ctx, cx - shoulderW * 0.98, shoulderY + P * 0.01, P * 0.085, P * 0.07, -0.1);
    fillOval(ctx, cx + shoulderW * 0.98, shoulderY + P * 0.01, P * 0.085, P * 0.07, 0.1);
  } else if (occ === 'scholar') {
    ctx.fillStyle = look.accent;
    ctx.beginPath();
    ctx.moveTo(cx - shoulderW * 0.42, shoulderY);
    ctx.lineTo(cx - shoulderW * 0.06, shoulderY);
    ctx.lineTo(cx - shoulderW * 0.02, shoulderY + bodyH);
    ctx.lineTo(cx - shoulderW * 0.42, shoulderY + bodyH);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = look.accentLight || tintHex(look.accent, 28);
    ctx.beginPath();
    ctx.moveTo(cx - shoulderW * 0.32, shoulderY + P * 0.01);
    ctx.lineTo(cx - shoulderW * 0.14, shoulderY + P * 0.01);
    ctx.lineTo(cx - shoulderW * 0.12, shoulderY + bodyH);
    ctx.lineTo(cx - shoulderW * 0.3, shoulderY + bodyH);
    ctx.closePath();
    ctx.fill();
  } else if (occ === 'leader') {
    ctx.fillStyle = '#f2e5c4';
    ctx.beginPath();
    ctx.moveTo(cx - shoulderW * 1.05, shoulderY + P * 0.06);
    ctx.quadraticCurveTo(cx - shoulderW * 0.5, shoulderY - P * 0.03, cx, shoulderY + P * 0.04);
    ctx.quadraticCurveTo(cx + shoulderW * 0.5, shoulderY - P * 0.03, cx + shoulderW * 1.05, shoulderY + P * 0.06);
    ctx.quadraticCurveTo(cx + shoulderW * 0.7, shoulderY + P * 0.15, cx, shoulderY + P * 0.13);
    ctx.quadraticCurveTo(cx - shoulderW * 0.7, shoulderY + P * 0.15, cx - shoulderW * 1.05, shoulderY + P * 0.06);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = look.gold;
    roundRect(ctx, cx - P * 0.028, shoulderY + P * 0.06, P * 0.056, bodyH, P * 0.015);
    ctx.fill();
    fillOval(ctx, cx, shoulderY + P * 0.105, P * 0.05, P * 0.05);
    ctx.fillStyle = '#c9583f';
    fillOval(ctx, cx, shoulderY + P * 0.105, P * 0.022, P * 0.022);
  } else if (occ === 'trader') {
    ctx.fillStyle = look.gold;
    ctx.beginPath();
    ctx.moveTo(cx - shoulderW * 0.95, shoulderY + P * 0.01);
    ctx.lineTo(cx - shoulderW * 0.55, shoulderY);
    ctx.lineTo(cx + shoulderW * 0.62, shoulderY + bodyH);
    ctx.lineTo(cx + shoulderW * 0.32, shoulderY + bodyH);
    ctx.closePath();
    ctx.fill();
  } else if (occ === 'hunter') {
    strokeLine(ctx, cx - shoulderW * 0.78, shoulderY, cx + shoulderW * 0.55, shoulderY + bodyH, P * 0.038, look.leatherDark);
  } else if (occ === 'forager') {
    ctx.fillStyle = look.leatherDark;
    roundRect(ctx, cx - shoulderW * 0.72, shoulderY + P * 0.035, shoulderW * 1.44, P * 0.09, P * 0.015);
    ctx.fill();
    ctx.fillStyle = look.accent;
    fillOval(ctx, cx - shoulderW * 0.82, shoulderY + P * 0.08, P * 0.05, P * 0.06);
    ctx.fillStyle = look.tunicLight;
    ctx.beginPath();
    ctx.moveTo(cx - shoulderW * 1.0, shoulderY + bodyH);
    ctx.lineTo(cx - shoulderW * 0.36, shoulderY + P * 0.02);
    ctx.lineTo(cx - shoulderW * 0.2, shoulderY + P * 0.055);
    ctx.lineTo(cx - shoulderW * 0.82, shoulderY + bodyH);
    ctx.closePath();
    ctx.fill();
  } else if (occ === 'miner') {
    ctx.fillStyle = look.tunicDark;
    roundRect(ctx, cx - shoulderW * 0.98, shoulderY - P * 0.025, shoulderW * 1.96, P * 0.095, P * 0.03);
    ctx.fill();
    ctx.fillStyle = look.accent;
    fillOval(ctx, cx, shoulderY + P * 0.09, P * 0.045, P * 0.045);
  } else if (occ === 'child') {
    ctx.fillStyle = look.accentLight || tintHex(look.accent, 28);
    roundRect(ctx, cx - shoulderW * 0.52, shoulderY + P * 0.015, shoulderW * 1.04, P * 0.065, P * 0.02);
    ctx.fill();
    strokeLine(ctx, cx - shoulderW * 0.7, shoulderY, cx + shoulderW * 0.58, shoulderY + bodyH, P * 0.028, look.accent);
  }

  // neck
  ctx.fillStyle = look.skinShade;
  roundRect(ctx, cx - P * 0.072, headY + headR * 0.75, P * 0.144, P * 0.16, P * 0.03);
  ctx.fill();

  // hair behind the head
  ctx.fillStyle = look.hairDark;
  if (look.female) {
    if (look.hairStyle === 'loose') {
      fillOval(ctx, cx, headY + headR * 0.42, headR * 1.14, headR * 1.02);
      ctx.fillStyle = look.hair;
      fillOval(ctx, cx - headR * 0.78, headY + headR * 0.46, headR * 0.35, headR * 0.72, 0.15);
      fillOval(ctx, cx + headR * 0.78, headY + headR * 0.46, headR * 0.35, headR * 0.72, -0.15);
    } else if (look.hairStyle === 'braid') {
      ctx.fillStyle = look.hair;
      roundRect(ctx, cx - headR * 1.15, headY + headR * 0.2, headR * 0.42, headR * 1.45, headR * 0.2);
      ctx.fill();
    }
  }

  // head with warm light from the upper-left
  ctx.fillStyle = look.skin;
  fillOval(ctx, cx, headY, headR * 0.98, headR * 1.02);
  ctx.fillStyle = look.skinShade;
  ctx.beginPath();
  ctx.ellipse(cx + headR * 0.26, headY + headR * 0.1, headR * 0.76, headR * 0.86, 0.08, -Math.PI * 0.5, Math.PI * 0.5);
  ctx.ellipse(cx + headR * 0.06, headY + headR * 0.06, headR * 0.7, headR * 0.8, 0, Math.PI * 0.5, -Math.PI * 0.5, true);
  ctx.fill();
  ctx.fillStyle = look.skinLight;
  fillOval(ctx, cx - headR * 0.34, headY - headR * 0.2, headR * 0.36, headR * 0.42, -0.3);
  // ears
  ctx.fillStyle = look.skinShade;
  fillOval(ctx, cx - headR * 0.95, headY + headR * 0.1, headR * 0.16, headR * 0.24);
  fillOval(ctx, cx + headR * 0.95, headY + headR * 0.1, headR * 0.16, headR * 0.24);

  // hair cap + style
  ctx.fillStyle = look.hair;
  ctx.beginPath();
  ctx.arc(cx, headY - headR * 0.12, headR * 0.98, Math.PI * 0.98, Math.PI * 2.02);
  ctx.quadraticCurveTo(cx + headR * 0.44, headY - headR * 0.28, cx + headR * 0.12, headY - headR * 0.2);
  ctx.quadraticCurveTo(cx - headR * 0.5, headY - headR * 0.1, cx - headR * 0.96, headY + headR * 0.08);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = look.hairLight;
  fillOval(ctx, cx - headR * 0.3, headY - headR * 0.62, headR * 0.36, headR * 0.16, -0.35);
  if (look.female) {
    if (look.hairStyle === 'bun') {
      ctx.fillStyle = look.hair;
      ctx.beginPath();
      ctx.arc(cx - headR * 0.15, headY - headR * 1.0, headR * 0.4, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = look.hairLight;
      ctx.beginPath();
      ctx.arc(cx - headR * 0.25, headY - headR * 1.1, headR * 0.14, 0, Math.PI * 2);
      ctx.fill();
    } else if (look.hairStyle === 'braid') {
      ctx.fillStyle = look.accent;
      fillOval(ctx, cx - headR * 1.12, headY + headR * 0.78, headR * 0.22, headR * 0.16, 0.2);
    } else {
      ctx.fillStyle = look.hair;
      fillOval(ctx, cx - headR * 0.86, headY + headR * 0.2, headR * 0.27, headR * 0.62, 0.2);
      fillOval(ctx, cx + headR * 0.86, headY + headR * 0.2, headR * 0.27, headR * 0.62, -0.2);
    }
  } else if (look.hairStyle === 'side') {
    ctx.fillStyle = look.hairDark;
    fillOval(ctx, cx + headR * 0.5, headY - headR * 0.4, headR * 0.44, headR * 0.24, 0.4);
  } else if (look.hairStyle === 'crop') {
    ctx.fillStyle = look.hairDark;
    fillOval(ctx, cx + headR * 0.42, headY - headR * 0.56, headR * 0.32, headR * 0.18, 0.4);
  }
  if (look.beard) {
    ctx.fillStyle = look.hair;
    ctx.beginPath();
    ctx.ellipse(cx, headY + headR * 0.64, headR * 0.79, headR * 0.54, 0, 0, Math.PI);
    ctx.fill();
    ctx.fillStyle = look.hairLight;
    fillOval(ctx, cx - headR * 0.22, headY + headR * 0.6, headR * 0.24, headR * 0.12);
  } else if (look.stubble) {
    ctx.fillStyle = 'rgba(80, 56, 40, 0.2)';
    ctx.beginPath();
    ctx.ellipse(cx, headY + headR * 0.58, headR * 0.68, headR * 0.36, 0, 0, Math.PI);
    ctx.fill();
  }

  // friendly face
  const eyeY = headY + headR * 0.1;
  const eyeR = headR * (look.child ? 0.15 : 0.12);
  ctx.fillStyle = '#2e2420';
  fillOval(ctx, cx - headR * 0.34, eyeY, eyeR * 0.92, eyeR * 1.16);
  fillOval(ctx, cx + headR * 0.24, eyeY, eyeR * 0.92, eyeR * 1.16);
  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  ctx.beginPath();
  ctx.arc(cx - headR * 0.37, eyeY - headR * 0.045, eyeR * 0.38, 0, Math.PI * 2);
  ctx.arc(cx + headR * 0.21, eyeY - headR * 0.045, eyeR * 0.38, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = look.hairDark;
  ctx.lineWidth = Math.max(0.8, P * 0.018);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(cx - headR * 0.52, eyeY - headR * 0.25);
  ctx.lineTo(cx - headR * 0.18, eyeY - headR * 0.3);
  ctx.moveTo(cx + headR * 0.08, eyeY - headR * 0.3);
  ctx.lineTo(cx + headR * 0.42, eyeY - headR * 0.24);
  ctx.stroke();
  ctx.fillStyle = 'rgba(130, 74, 52, 0.32)';
  fillOval(ctx, cx - headR * 0.04, headY + headR * 0.19, headR * 0.09, headR * 0.085);
  ctx.strokeStyle = 'rgba(110,62,48,0.75)';
  ctx.lineWidth = Math.max(0.8, P * 0.02);
  ctx.beginPath();
  ctx.arc(cx - headR * 0.04, headY + headR * 0.32, headR * 0.25, 0.14 * Math.PI, 0.86 * Math.PI);
  ctx.stroke();
  ctx.fillStyle = 'rgba(214,120,96,0.3)';
  ctx.beginPath();
  ctx.arc(cx - headR * 0.54, headY + headR * 0.38, headR * 0.17, 0, Math.PI * 2);
  ctx.arc(cx + headR * 0.42, headY + headR * 0.38, headR * 0.17, 0, Math.PI * 2);
  ctx.fill();

  // shared occupation headwear at portrait scale
  if (look.occupation !== 'child') drawHeadwear(ctx, look, P, cx, headY, headR, false, true);
  else {
    ctx.fillStyle = look.hair;
    if (look.female) {
      ctx.beginPath();
      ctx.arc(cx - headR * 0.98, headY - headR * 0.24, headR * 0.32, 0, Math.PI * 2);
      ctx.arc(cx + headR * 0.98, headY - headR * 0.24, headR * 0.32, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = look.accent;
      fillOval(ctx, cx - headR * 1.08, headY - headR * 0.48, headR * 0.16, headR * 0.16);
      fillOval(ctx, cx + headR * 1.08, headY - headR * 0.48, headR * 0.16, headR * 0.16);
    } else {
      ctx.fillStyle = look.hair;
      fillPoly(ctx, [
        [cx - headR * 0.18, headY - headR * 0.9], [cx + headR * 0.08, headY - headR * 1.34],
        [cx + headR * 0.32, headY - headR * 0.86],
      ]);
    }
  }

  // held book for the scholar appears in front of the bust
  if (look.occupation === 'scholar') {
    ctx.save();
    ctx.translate(cx + shoulderW * 0.52, shoulderY + P * 0.09);
    ctx.rotate(-0.14);
    ctx.fillStyle = '#7b4a3e';
    roundRect(ctx, -P * 0.15, -P * 0.11, P * 0.3, P * 0.21, P * 0.03);
    ctx.fill();
    ctx.fillStyle = look.cream;
    roundRect(ctx, -P * 0.125, -P * 0.095, P * 0.11, P * 0.17, P * 0.018);
    ctx.fill();
    roundRect(ctx, P * 0.014, -P * 0.095, P * 0.11, P * 0.17, P * 0.018);
    ctx.fill();
    ctx.fillStyle = '#d9c9a4';
    ctx.fillRect(-P * 0.012, -P * 0.095, P * 0.024, P * 0.17);
    ctx.restore();
  }

  ctx.restore();

  // occupation marker badge at the lower-right edge of the disc
  drawPortraitBadge(ctx, look, cx + R * 0.62, cy + R * 0.54, R * 0.315);

  // rim: kingdom/occupation coloured ring with a sunlit arc
  ctx.strokeStyle = mixHex(bgBase, '#312c24', 0.45);
  ctx.lineWidth = Math.max(1.4, R * 0.085);
  ctx.beginPath();
  ctx.arc(cx, cy, R * 0.95, 0, Math.PI * 2);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(255, 246, 214, 0.55)';
  ctx.lineWidth = Math.max(0.8, R * 0.035);
  ctx.beginPath();
  ctx.arc(cx, cy, R * 0.9, Math.PI * 1.05, Math.PI * 1.5);
  ctx.stroke();
  ctx.restore();
}
