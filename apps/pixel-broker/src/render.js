/**
 * Pixel Broker — original code-drawn pixel art.
 *
 * No image assets: the town, broker, ticker tape, sky and chart are all drawn
 * as integer rectangles so they stay crisp at any size. The 3×5 bitmap font
 * keeps canvas lettering pixel-perfect without a network font.
 */

import { COLORS, STOCKS, STOCK_BY_ID, clamp } from './config.js';

// ---------------------------------------------------------------------------
// 3×5 bitmap font
// ---------------------------------------------------------------------------

const FONT_ROWS = {
  A: '010/101/111/101/101',
  B: '110/101/110/101/110',
  C: '011/100/100/100/011',
  D: '110/101/101/101/110',
  E: '111/100/110/100/111',
  F: '111/100/110/100/100',
  G: '011/100/101/101/011',
  H: '101/101/111/101/101',
  I: '111/010/010/010/111',
  J: '001/001/001/101/010',
  K: '101/101/110/101/101',
  L: '100/100/100/100/111',
  M: '101/111/111/101/101',
  N: '101/111/101/101/101',
  O: '010/101/101/101/010',
  P: '110/101/110/100/100',
  Q: '010/101/101/111/011',
  R: '110/101/110/101/101',
  S: '011/100/010/001/110',
  T: '111/010/010/010/010',
  U: '101/101/101/101/111',
  V: '101/101/101/101/010',
  W: '101/101/111/111/101',
  X: '101/101/010/101/101',
  Y: '101/101/010/010/010',
  Z: '111/001/010/100/111',
  0: '111/101/101/101/111',
  1: '010/110/010/010/111',
  2: '111/001/111/100/111',
  3: '111/001/011/001/111',
  4: '101/101/111/001/001',
  5: '111/100/111/001/111',
  6: '111/100/111/101/111',
  7: '111/001/010/010/010',
  8: '111/101/111/101/111',
  9: '111/101/111/001/111',
  '.': '000/000/000/000/010',
  ',': '000/000/000/010/100',
  ':': '000/010/000/010/000',
  ';': '000/010/000/010/100',
  '!': '010/010/010/000/010',
  '?': '111/001/010/000/010',
  '+': '000/010/111/010/000',
  '-': '000/000/111/000/000',
  '%': '101/001/010/100/101',
  $: '011/110/010/011/110',
  '/': '001/001/010/100/100',
  '#': '101/111/101/111/101',
  '(': '001/010/010/010/001',
  ')': '100/010/010/010/100',
  '*': '000/101/010/101/000',
  '=': '000/111/000/111/000',
  '<': '001/010/100/010/001',
  '>': '100/010/001/010/100',
};

export const PIXEL_GLYPHS = Object.freeze(
  Object.fromEntries(
    Object.entries(FONT_ROWS).map(([char, rows]) => [
      char,
      rows.split('/').map((row) => row.split('').map((cell) => cell === '1')),
    ]),
  ),
);

export function pixelTextWidth(text, scale = 1) {
  const length = String(text ?? '').length;
  return length ? (length * 4 - 1) * scale : 0;
}

export function drawPixelText(ctx, text, x, y, color, scale = 1, align = 'left') {
  const value = String(text ?? '').toUpperCase();
  if (!value) return 0;
  const width = pixelTextWidth(value, scale);
  let cursor = Math.round(x);
  if (align === 'center') cursor = Math.round(x - width / 2);
  else if (align === 'right') cursor = Math.round(x - width);
  const top = Math.round(y);
  ctx.fillStyle = color;
  for (let index = 0; index < value.length; index += 1) {
    const glyph = PIXEL_GLYPHS[value[index]] || PIXEL_GLYPHS['?'];
    if (value[index] !== ' ') {
      for (let row = 0; row < 5; row += 1) {
        for (let col = 0; col < 3; col += 1) {
          if (glyph[row][col]) ctx.fillRect(cursor + col * scale, top + row * scale, scale, scale);
        }
      }
    }
    cursor += 4 * scale;
  }
  return width;
}

// ---------------------------------------------------------------------------
// Colour helpers and sky keys
// ---------------------------------------------------------------------------

const rgbCache = new Map();

function hexToRgb(color) {
  const key = String(color ?? '#000000').trim();
  const cached = rgbCache.get(key);
  if (cached) return cached;
  const functional = /^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/i.exec(key);
  let rgb;
  if (functional) {
    rgb = [functional[1], functional[2], functional[3]].map((part) => clamp(Math.round(Number(part)), 0, 255));
  } else {
    const value = key.replace('#', '');
    const full = value.length === 3 ? value.split('').map((c) => c + c).join('') : value;
    const number = Number.parseInt(full, 16);
    rgb = Number.isFinite(number) ? [(number >> 16) & 255, (number >> 8) & 255, number & 255] : [0, 0, 0];
  }
  rgbCache.set(key, rgb);
  return rgb;
}

export function mixColor(from, to, amount) {
  const t = clamp(amount, 0, 1);
  const a = hexToRgb(from);
  const b = hexToRgb(to);
  const r = Math.round(a[0] + (b[0] - a[0]) * t);
  const g = Math.round(a[1] + (b[1] - a[1]) * t);
  const bl = Math.round(a[2] + (b[2] - a[2]) * t);
  return `rgb(${r},${g},${bl})`;
}

const SKY_KEYS = [
  { at: 0, top: '#27447f', mid: '#4f82c9', low: '#ffb46b', horizon: '#ffe4a8', sun: '#fff4c9', cloud: '#fff0dc', star: 0, lit: 0.25 },
  { at: 0.34, top: '#273b82', mid: '#c96f86', low: '#ffb067', horizon: '#ffe7ad', sun: '#ffe8a3', cloud: '#ffd8c4', star: 0.05, lit: 0.45 },
  { at: 0.62, top: '#1d1b55', mid: '#542a73', low: '#d95079', horizon: '#ff9a66', sun: '#ffce78', cloud: '#b7659a', star: 0.5, lit: 0.78 },
  { at: 0.84, top: '#0c1135', mid: '#171c54', low: '#2b2d78', horizon: '#51428f', sun: '#dfe6ff', cloud: '#39457a', star: 0.9, lit: 0.94 },
  { at: 1, top: '#050817', mid: '#0b1134', low: '#141d52', horizon: '#27357a', sun: '#e8eeff', cloud: '#2a3560', star: 1, lit: 1 },
];

export function skyPalette(progress) {
  const p = clamp(Number(progress) || 0, 0, 1);
  let left = SKY_KEYS[0];
  let right = SKY_KEYS[SKY_KEYS.length - 1];
  for (let i = 0; i < SKY_KEYS.length - 1; i += 1) {
    if (p >= SKY_KEYS[i].at && p <= SKY_KEYS[i + 1].at) {
      left = SKY_KEYS[i];
      right = SKY_KEYS[i + 1];
      break;
    }
  }
  const span = right.at - left.at || 1;
  const t = clamp((p - left.at) / span, 0, 1);
  const mix = (key) => mixColor(left[key], right[key], t);
  return {
    top: mix('top'),
    mid: mix('mid'),
    low: mix('low'),
    horizon: mix('horizon'),
    sun: mix('sun'),
    cloud: mix('cloud'),
    star: left.star + (right.star - left.star) * t,
    lit: left.lit + (right.lit - left.lit) * t,
  };
}

// ---------------------------------------------------------------------------
// Town layout
// ---------------------------------------------------------------------------

const BUILDING_X = [8, 58, 108, 158, 208];
const BUILDING_W = 40;
const BUILDING_HEIGHT = { PIXL: 41, BOLT: 43, BREW: 35, LUNA: 42, GRID: 44 };

const DEMO_PRICES = { PIXL: 41.86, BOLT: 75.64, BREW: 16.38, LUNA: 30.74, GRID: 55.82 };
const DEMO_INITIAL = { PIXL: 38, BOLT: 72, BREW: 16, LUNA: 28, GRID: 54 };
const DEMO_CHANGES = { PIXL: 3.42, BOLT: 1.08, BREW: -0.62, LUNA: 4.15, GRID: 0.28 };

/** Where the town sits for a given canvas height and scene data. */
export function sceneLayout(width, height, data = {}) {
  const tapeHeight = 10;
  const roadHeight = 15;
  const sidewalkHeight = 5;
  const tapeY = height - tapeHeight;
  const streetTop = tapeY - roadHeight;
  const baseY = streetTop - sidewalkHeight;
  const prices = data.prices || DEMO_PRICES;
  const initial = data.initialPrices || DEMO_INITIAL;
  const mode = data.mode || 'game';
  const buildings = STOCKS.map((stock, index) => {
    const baseHeight = BUILDING_HEIGHT[stock.id] || 38;
    const ratio = initial[stock.id] > 0 ? prices[stock.id] / initial[stock.id] : 1;
    const growth = mode === 'home' ? Math.round(clamp((ratio - 1) * 10, -3, 5)) : Math.round(clamp((ratio - 1) * 16, -5, 11));
    const buildingHeight = Math.max(22, baseHeight + growth);
    const x = BUILDING_X[index];
    const top = baseY - buildingHeight;
    return {
      id: stock.id,
      x,
      w: BUILDING_W,
      top,
      height: buildingHeight,
      baseY,
      hit: { x: x - 1, y: top - 7, w: BUILDING_W + 2, h: buildingHeight + 11 },
    };
  });
  return { width, height, tapeY, streetTop, baseY, buildings };
}

/** Progress through the desk (0 dawn → 1 deep night), or a fixed mood. */
export function sceneProgress(data = {}) {
  if (Number.isFinite(data.phase)) return clamp(data.phase, 0, 1);
  if (data.mode === 'home') return 0.5;
  if (data.status === 'won') return 0.16;
  if (data.status === 'lost') return 0.94;
  const day = Math.max(1, Number(data.day) || 1);
  const days = Math.max(1, Number(data.days) || 12);
  return clamp((day - 0.55) / days, 0, 1);
}

function rect(ctx, x, y, w, h, color) {
  ctx.fillStyle = color;
  ctx.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h));
}

function patternBit(seed, lit, threshold = 0.5) {
  if (lit >= 0.985) return true;
  const value = Math.abs(Math.sin(seed * 127.1 + 311.7) * 43758.5453) % 1;
  return value < lit + threshold - 0.5;
}

// ---------------------------------------------------------------------------
// Sky, stars, sun/moon, clouds, skyline
// ---------------------------------------------------------------------------

const CLOUDS = [
  { x: 18, ny: 0.2, scale: 1 },
  { x: 108, ny: 0.5, scale: 0.8 },
  { x: 118, ny: 0.1, scale: 1.05 },
  { x: 62, ny: 0.64, scale: 0.7 },
];

const STARS = (() => {
  const stars = [];
  let seed = 7;
  for (let i = 0; i < 56; i += 1) {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    const x = seed % 256;
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    const ny = (seed % 100) / 100 * 0.7;
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    stars.push({ x, ny, phase: (seed % 100) / 16, size: seed % 9 === 0 ? 2 : 1 });
  }
  return stars;
})();

function drawSky(ctx, w, h, baseY, palette, time) {
  const bands = 12;
  for (let i = 0; i < bands; i += 1) {
    const t = i / (bands - 1);
    let color;
    if (t < 0.42) color = mixColor(palette.top, palette.mid, t / 0.42);
    else if (t < 0.74) color = mixColor(palette.mid, palette.low, (t - 0.42) / 0.32);
    else color = mixColor(palette.low, palette.horizon, (t - 0.74) / 0.26);
    const y0 = Math.floor((i / bands) * baseY);
    const y1 = Math.ceil(((i + 1) / bands) * baseY) + 1;
    rect(ctx, 0, y0, w, y1 - y0, color);
  }
  // Dither seams: a sparse checker row softens the band edges like old VGA art.
  for (let i = 1; i < bands; i += 2) {
    const y = Math.floor((i / bands) * baseY);
    const t = i / (bands - 1);
    let color;
    if (t < 0.42) color = mixColor(palette.top, palette.mid, t / 0.42);
    else if (t < 0.74) color = mixColor(palette.mid, palette.low, (t - 0.42) / 0.32);
    else color = mixColor(palette.low, palette.horizon, (t - 0.74) / 0.26);
    ctx.fillStyle = color;
    for (let x = (i % 4) * 2; x < w; x += 4) ctx.fillRect(x, y, 1, 1);
  }

  // Stars twinkle with a slow sine in the night half.
  if (palette.star > 0.03) {
    for (const star of STARS) {
      const sy = Math.round(star.ny * baseY);
      const twinkle = 0.55 + 0.45 * Math.sin(time * 1.7 + star.phase);
      ctx.globalAlpha = clamp(palette.star * (0.45 + twinkle * 0.55), 0, 1);
      rect(ctx, star.x % w, sy, star.size, star.size, star.size > 1 ? '#fff4c9' : '#dfe8ff');
    }
    ctx.globalAlpha = 1;
  }
}

function drawPixelSun(ctx, cx, cy, color, scale = 1) {
  const rows = [4, 8, 10, 10, 10, 10, 8, 4];
  const left = Math.round(cx - 5 * scale);
  const top = Math.round(cy - 4 * scale);
  rows.forEach((width, row) => {
    rect(ctx, left + ((10 - width) / 2) * scale, top + row * scale, width * scale, scale, color);
  });
  rect(ctx, left + 3 * scale, top + 2 * scale, 3 * scale, 2 * scale, mixColor(color, '#ffffff', 0.55));
}

function drawMoon(ctx, x, y) {
  const rows = ['00111100', '01100000', '11000000', '11000000', '11000000', '11000000', '01100000', '00111100'];
  rows.forEach((row, dy) => {
    for (let dx = 0; dx < row.length; dx += 1) {
      if (row[dx] === '1') rect(ctx, x + dx, y + dy, 1, 1, '#e8eeff');
    }
  });
  rect(ctx, x + 2, y + 2, 1, 1, '#aebcf0');
}

function drawSkyObjects(ctx, w, baseY, palette, progress, time, homeMode = false) {
  if (homeMode) {
    // The home hero has a title on the left and a sound button on the right:
    // park the setting sun in the open sky between them.
    drawPixelSun(ctx, w - 82, 44, palette.sun, 1.35);
    return;
  }
  const dayT = clamp(progress / 0.74, 0, 1);
  const sunX = 26 + dayT * (w - 52);
  const sunY = baseY * 0.62 - Math.sin(dayT * Math.PI) * baseY * 0.44 + 3;
  if (progress < 0.78) drawPixelSun(ctx, sunX, Math.max(10, sunY), palette.sun);
  if (progress > 0.58) {
    const moonFade = clamp((progress - 0.58) / 0.2, 0, 1);
    if (moonFade > 0.25) drawMoon(ctx, w - 46, Math.round(12 + Math.max(0, baseY - 82) * 0.18));
  }
}

function drawCloud(ctx, x, y, scale, color, shade) {
  const s = Math.round(scale * 2) / 2;
  const part = (dx, dy, w, h, c) => rect(ctx, x + dx * s, y + dy * s, w * s, h * s, c);
  part(4, 0, 12, 3, color);
  part(9, -2, 9, 3, color);
  part(0, 3, 26, 3, color);
  part(4, 6, 18, 1, shade);
  part(17, 1, 6, 2, shade);
}

function drawClouds(ctx, w, baseY, palette, time) {
  const shade = mixColor(palette.cloud, palette.top, 0.35);
  const skyRoom = Math.max(20, baseY - 44);
  for (const cloud of CLOUDS) {
    const span = w + 60;
    const x = (((cloud.x + time * 2.2 * cloud.scale) % span) + span) % span - 30;
    const y = 8 + cloud.ny * skyRoom;
    drawCloud(ctx, x, y, cloud.scale, palette.cloud, shade);
  }
}

function drawDistantSkyline(ctx, w, baseY, palette) {
  const color = mixColor(palette.low, palette.top, 0.55);
  const window = mixColor(palette.sun, palette.top, 0.45);
  for (let x = 0, i = 0; x < w; x += 8, i += 1) {
    const h = 9 + ((i * 7 + 3) % 5) * 3 + (i % 3 === 0 ? 7 : 0);
    rect(ctx, x, baseY - h, 7, h, color);
    if (i % 2 === 0) rect(ctx, x + 2, baseY - h + 3, 1, 1, window);
    if (i % 4 === 1) rect(ctx, x + 4, baseY - h + 8, 1, 1, window);
  }
}

// ---------------------------------------------------------------------------
// Buildings
// ---------------------------------------------------------------------------

function drawPixl(ctx, b, palette, time, selected) {
  const { x, top, baseY, height } = b;
  const body = '#2c1848';
  const light = '#4a2a74';
  const dark = '#1a0e30';
  const pink = '#ff5d8f';
  const cyan = '#5ee6c3';
  // antenna
  rect(ctx, x + 19, top - 5, 2, 6, '#3a2a62');
  const blink = Math.sin(time * 5) > 0;
  rect(ctx, x + 18, top - 7, 4, 2, blink ? pink : '#7a2450');
  // body
  rect(ctx, x + 3, top + 1, 34, height - 1, body);
  rect(ctx, x + 3, top + 1, 2, height - 1, light);
  rect(ctx, x + 33, top + 1, 4, height - 1, dark);
  rect(ctx, x + 2, top, 36, 2, pink);
  rect(ctx, x + 2, top, 36, 1, '#ffa4be');
  // marquee sign
  rect(ctx, x + 5, top + 5, 30, 12, '#12081f');
  rect(ctx, x + 5, top + 5, 30, 1, selected ? '#ffd23f' : pink);
  rect(ctx, x + 5, top + 16, 30, 1, selected ? '#ffd23f' : '#8e2750');
  drawPixelText(ctx, 'PIXL', x + 20, top + 8, '#ffe4ee', 2, 'center');
  // neon window strips
  const windowTop = top + 20;
  const windowBottom = baseY - 14;
  for (let row = 0, y = windowTop; y <= windowBottom - 4; y += 8, row += 1) {
    for (let col = 0; col < 3; col += 1) {
      const wx = x + 8 + col * 9;
      const lit = patternBit(row * 3 + col + 11, palette.lit, 0.62);
      rect(ctx, wx, y, 6, 5, lit ? (col === 1 ? cyan : pink) : '#341b55');
      if (lit) rect(ctx, wx + 2, y + 1, 2, 3, '#fff4d6');
    }
  }
  // arcade window + door
  const gy = baseY - 12;
  rect(ctx, x + 5, gy, 20, 12, dark);
  rect(ctx, x + 6, gy + 1, 18, 10, patternBit(4, palette.lit, 0.75) ? cyan : '#1b4a58');
  rect(ctx, x + 10, gy + 3, 4, 6, '#12081f');
  rect(ctx, x + 11, gy + 5, 2, 2, pink);
  rect(ctx, x + 17, gy + 4, 4, 2, '#fff4d6');
  rect(ctx, x + 17, gy + 7, 4, 1, pink);
  rect(ctx, x + 28, gy, 8, 12, '#0d0617');
  rect(ctx, x + 28, gy, 8, 1, pink);
  rect(ctx, x + 31, gy + 4, 2, 4, patternBit(5, palette.lit, 0.8) ? '#ffd23f' : '#3b2454');
  rect(ctx, x + 34, gy + 6, 1, 2, '#ffd23f');
  // side neon line
  rect(ctx, x + 38, top + 4, 1, height - 7, '#5c2d8a');
}

function drawBolt(ctx, b, palette, time, selected) {
  const { x, top, baseY, height } = b;
  const orange = '#ff9d2e';
  const lightOrange = '#ffc86b';
  const darkOrange = '#b75f12';
  const body = '#472a11';
  // chimneys
  rect(ctx, x + 6, top - 1, 4, 10, '#6e431c');
  rect(ctx, x + 5, top - 2, 6, 2, orange);
  rect(ctx, x + 30, top - 3, 4, 12, '#5f3916');
  rect(ctx, x + 29, top - 4, 6, 2, orange);
  // animated smoke puffs
  for (let i = 0; i < 3; i += 1) {
    const phase = (time * 0.55 + i / 3) % 1;
    const puffX = x + 7 + i * 8 + Math.round(Math.sin(phase * 6 + i) * 1.5) + (i === 2 ? 1 : 0);
    const puffY = top - 6 - Math.round(phase * 12) + (i === 1 ? 2 : 0);
    const size = 2 + (i % 2);
    if (puffY > 2) {
      ctx.globalAlpha = clamp(1 - phase * 0.8, 0.15, 0.85);
      rect(ctx, puffX, puffY, size, size, '#c7cde0');
      ctx.globalAlpha = 1;
    }
  }
  // sawtooth roof (3 teeth)
  for (let tooth = 0; tooth < 3; tooth += 1) {
    const baseX = x + 3 + tooth * 11;
    for (let col = 0; col < 10; col += 1) {
      const h = 1 + Math.floor((col * 5) / 9);
      rect(ctx, baseX + col, top + 6 - h, 1, h, col > 6 ? darkOrange : orange);
    }
    rect(ctx, baseX, top + 6, 10, 1, lightOrange);
  }
  // body
  rect(ctx, x + 2, top + 7, 36, height - 7, body);
  rect(ctx, x + 2, top + 7, 2, height - 7, '#6b411d');
  rect(ctx, x + 34, top + 7, 4, height - 7, '#2a1708');
  // sign
  rect(ctx, x + 5, top + 12, 30, 12, '#160d05');
  rect(ctx, x + 5, top + 12, 30, 1, selected ? '#ffd23f' : orange);
  rect(ctx, x + 5, top + 23, 30, 1, '#7b3d0d');
  drawPixelText(ctx, 'BOLT', x + 20, top + 15, '#ffe2b0', 2, 'center');
  // hazard-striped loading door + office window
  const gy = baseY - 13;
  rect(ctx, x + 5, gy, 17, 13, '#1c1006');
  rect(ctx, x + 6, gy + 1, 15, 11, '#3b2410');
  for (let i = 0; i < 5; i += 1) {
    rect(ctx, x + 6 + i * 3, gy + 8, 2, 2, i % 2 === 0 ? orange : '#1c1006');
  }
  rect(ctx, x + 6, gy + 1, 15, 1, '#5e3a19');
  rect(ctx, x + 25, gy + 2, 9, 8, patternBit(3, palette.lit, 0.7) ? '#ffd76b' : '#2d1c0b');
  rect(ctx, x + 29, gy + 2, 1, 8, '#1c1006');
  rect(ctx, x + 25, gy + 5, 9, 1, '#1c1006');
  // little crates
  rect(ctx, x + 26, baseY - 4, 4, 4, '#7b4d22');
  rect(ctx, x + 31, baseY - 3, 3, 3, '#9a622c');
  // side vents
  rect(ctx, x + 36, top + 10, 1, height - 14, '#7b4d22');
}

function drawBrew(ctx, b, palette, time) {
  const { x, top, baseY, height } = b;
  const cream = '#f3d6a4';
  const brown = '#684726';
  const dark = '#3f2814';
  // roof cap
  rect(ctx, x + 2, top + 9, 36, 10, brown);
  rect(ctx, x + 2, top + 8, 36, 2, cream);
  rect(ctx, x + 2, top + 10, 36, 1, dark);
  rect(ctx, x + 34, top + 11, 4, height - 11, dark);
  rect(ctx, x + 2, top + 11, 2, height - 11, '#8a6138');
  // body
  rect(ctx, x + 4, top + 11, 34, height - 11, '#7b5630');
  rect(ctx, x + 4, top + 11, 2, height - 11, '#9c7041');
  rect(ctx, x + 34, top + 11, 4, height - 11, dark);
  // roof coffee cup
  const cupY = top + 1;
  rect(ctx, x + 16, cupY + 1, 10, 7, '#fff1d6');
  rect(ctx, x + 18, cupY + 2, 6, 2, '#6b3f1d');
  rect(ctx, x + 26, cupY + 3, 2, 3, '#fff1d6');
  rect(ctx, x + 27, cupY + 4, 1, 1, '#7b5630');
  rect(ctx, x + 13, cupY + 8, 16, 1, '#ffe4bd');
  rect(ctx, x + 16, cupY + 1, 10, 1, '#ffffff');
  // steam pixels
  for (let i = 0; i < 3; i += 1) {
    const drift = Math.sin(time * 2.4 + i * 1.7) * 1.6;
    const rise = (Math.sin(time * 1.9 + i * 2.1) + 1) * 1.5;
    const sx = x + 18 + i * 3 + Math.round(drift);
    const sy = cupY - 2 - Math.round(rise) + (i % 2);
    ctx.globalAlpha = 0.7;
    rect(ctx, sx, Math.max(2, sy), 1, 2, '#f7ead2');
    ctx.globalAlpha = 1;
  }
  // striped awning with the BREW plate
  const awningY = baseY - 19;
  for (let i = 0; i < 8; i += 1) {
    const stripe = i % 2 === 0 ? '#ff7f6e' : '#fff0d2';
    rect(ctx, x + 1 + i * 5, awningY, 5, 5, stripe);
    rect(ctx, x + 1 + i * 5, awningY + 5, 3, 1, i % 2 === 0 ? '#c9564b' : '#d8b993');
  }
  rect(ctx, x + 1, awningY, 39, 1, '#7b2f2c');
  rect(ctx, x + 12, awningY + 1, 16, 5, '#3f2814');
  drawPixelText(ctx, 'BREW', x + 20, awningY + 1, '#fff0d2', 1, 'center');
  // warm window + door
  const gy = baseY - 12;
  rect(ctx, x + 5, gy, 20, 12, dark);
  rect(ctx, x + 6, gy + 1, 18, 10, patternBit(2, palette.lit, 0.85) ? '#ffe08a' : '#3b2a1c');
  rect(ctx, x + 15, gy + 1, 1, 10, dark);
  rect(ctx, x + 6, gy + 5, 18, 1, dark);
  // tiny table and cup silhouettes inside
  rect(ctx, x + 9, gy + 7, 4, 1, '#6b3f1d');
  rect(ctx, x + 9, gy + 8, 1, 2, '#6b3f1d');
  rect(ctx, x + 18, gy + 6, 2, 2, '#6b3f1d');
  rect(ctx, x + 28, gy, 8, 12, '#2c1a0c');
  rect(ctx, x + 28, gy, 8, 1, cream);
  rect(ctx, x + 30, gy + 2, 4, 5, patternBit(9, palette.lit, 0.9) ? '#ffd76b' : '#2c1a0c');
  rect(ctx, x + 34, gy + 6, 1, 2, '#ffd23f');
  // flower box under window
  rect(ctx, x + 6, baseY - 3, 18, 2, '#3f2814');
  rect(ctx, x + 8, baseY - 4, 2, 1, '#5ee6a8');
  rect(ctx, x + 13, baseY - 4, 2, 1, '#ff9ab5');
  rect(ctx, x + 19, baseY - 4, 2, 1, '#ffd23f');
}

function drawLuna(ctx, b, palette, time, selected) {
  const { x, top, baseY, height } = b;
  const violet = '#a78bfa';
  const dome = '#9b82ff';
  const body = '#2c235e';
  // telescope tube and lens
  const lensGlow = Math.sin(time * 3.1) > 0.4;
  rect(ctx, x + 21, top + 6, 2, 2, '#d9ccff');
  rect(ctx, x + 23, top + 5, 2, 2, '#c7b8ff');
  rect(ctx, x + 25, top + 4, 2, 2, '#b29cff');
  rect(ctx, x + 27, top + 3, 2, 2, '#d9ccff');
  rect(ctx, x + 29, top + 2, 2, 2, lensGlow || selected ? '#ffd23f' : '#5ee6c3');
  // dome rows
  rect(ctx, x + 14, top + 1, 13, 2, '#d0c3ff');
  rect(ctx, x + 10, top + 3, 21, 2, '#b9a5ff');
  rect(ctx, x + 7, top + 5, 27, 3, dome);
  rect(ctx, x + 5, top + 8, 31, 8, '#7b63db');
  rect(ctx, x + 5, top + 8, 31, 1, '#b9a5ff');
  rect(ctx, x + 28, top + 9, 8, 7, '#5d49b5');
  rect(ctx, x + 19, top + 8, 3, 8, '#3a2d7a');
  // dome rivets
  rect(ctx, x + 9, top + 6, 1, 1, '#efe9ff');
  rect(ctx, x + 15, top + 3, 1, 1, '#efe9ff');
  // tower
  rect(ctx, x + 4, top + 16, 32, height - 16, body);
  rect(ctx, x + 4, top + 16, 2, height - 16, '#493b8f');
  rect(ctx, x + 32, top + 16, 4, height - 16, '#1c1644');
  // sign plate
  rect(ctx, x + 10, top + 17, 20, 8, '#130e2e');
  rect(ctx, x + 10, top + 17, 20, 1, selected ? '#ffd23f' : violet);
  drawPixelText(ctx, 'LUNA', x + 20, top + 18, '#e6dcff', 1, 'center');
  // star windows
  const gy = baseY - 13;
  for (let i = 0; i < 2; i += 1) {
    const wx = x + 8 + i * 7;
    const wy = top + 29 + (i % 2) * 4;
    if (wy < gy - 5) {
      const lit = patternBit(20 + i, palette.lit, 0.55);
      rect(ctx, wx, wy, 4, 4, lit ? '#ffd86b' : '#211a4c');
    }
  }
  const rightWy = top + 30;
  if (rightWy < gy - 5) rect(ctx, x + 29, rightWy, 4, 4, patternBit(30, palette.lit, 0.55) ? '#ffd86b' : '#211a4c');
  // arched observatory door
  rect(ctx, x + 15, gy, 11, 13, '#0f0b26');
  rect(ctx, x + 17, gy + 1, 7, 12, patternBit(6, palette.lit, 0.8) ? '#5ee6c3' : '#1a2a4a');
  rect(ctx, x + 15, gy, 11, 1, violet);
  rect(ctx, x + 16, gy - 1, 9, 1, violet);
  rect(ctx, x + 20, gy + 2, 1, 10, '#0f0b26');
  rect(ctx, x + 8, gy + 2, 4, 8, '#1a153f');
  rect(ctx, x + 8, gy + 4, 4, 1, '#6d58c4');
  rect(ctx, x + 30, gy + 2, 3, 8, '#1a153f');
  // little star sparkles around dome
  const spark = Math.sin(time * 2.2) > 0.2;
  if (spark) rect(ctx, x + 1, top + 4, 1, 1, '#fff4c9');
  if (!spark) rect(ctx, x + 37, top + 8, 1, 1, '#fff4c9');
}

function drawGrid(ctx, b, palette, time, selected) {
  const { x, top, baseY, height } = b;
  const teal = '#5ee6c3';
  const body = '#103f46';
  // wind turbine on the left edge
  const hubX = x + 4;
  const hubY = top + 3;
  rect(ctx, hubX, hubY + 2, 2, baseY - hubY - 2, '#9be9dc');
  rect(ctx, hubX, hubY + 2, 1, baseY - hubY - 2, '#d6fff5');
  rect(ctx, hubX - 1, hubY - 1, 4, 4, '#ffd23f');
  rect(ctx, hubX, hubY, 2, 2, '#fff4c9');
  const spin = time * 1.5;
  for (let blade = 0; blade < 3; blade += 1) {
    const angle = spin + (blade * Math.PI * 2) / 3;
    for (let step = 2; step <= 8; step += 1) {
      const px = Math.round(hubX + Math.cos(angle) * step);
      const py = Math.round(hubY + Math.sin(angle) * step);
      if (py > 1 && px >= 0 && px < 256) rect(ctx, px, py, 1, 1, blade === 0 ? '#ffffff' : '#b9f7e8');
    }
  }
  // body + stepped roof
  rect(ctx, x + 5, top + 12, 32, height - 12, body);
  rect(ctx, x + 5, top + 12, 2, height - 12, '#1f6b70');
  rect(ctx, x + 33, top + 12, 4, height - 12, '#08282e');
  rect(ctx, x + 7, top + 10, 28, 3, '#1f6b70');
  rect(ctx, x + 11, top + 8, 20, 2, '#2c8a8f');
  rect(ctx, x + 7, top + 9, 28, 1, teal);
  // sign
  rect(ctx, x + 5, top + 13, 30, 12, '#071b20');
  rect(ctx, x + 5, top + 13, 30, 1, selected ? '#ffd23f' : teal);
  rect(ctx, x + 5, top + 24, 30, 1, '#15555b');
  drawPixelText(ctx, 'GRID', x + 20, top + 16, '#d9fff7', 1, 'center');
  // lightning bolt icon to the right of the sign
  rect(ctx, x + 37, top + 15, 1, 2, '#ffd23f');
  // ground floor: battery cells and big lit window
  const gy = baseY - 13;
  rect(ctx, x + 8, gy + 1, 15, 10, patternBit(8, palette.lit, 0.8) ? '#5ee6c3' : '#124048');
  rect(ctx, x + 8, gy + 1, 15, 1, '#08282e');
  rect(ctx, x + 12, gy + 1, 1, 10, '#08282e');
  rect(ctx, x + 18, gy + 1, 1, 10, '#08282e');
  rect(ctx, x + 26, gy, 8, 13, '#071b20');
  rect(ctx, x + 27, gy + 2, 5, 7, patternBit(12, palette.lit, 0.85) ? '#d9fff7' : '#0e3038');
  rect(ctx, x + 32, gy + 6, 1, 2, '#ffd23f');
  rect(ctx, x + 8, baseY - 1, 15, 1, '#08282e');
  // transformer box
  rect(ctx, x + 36, baseY - 5, 3, 5, '#2c8a8f');
  rect(ctx, x + 36, baseY - 5, 3, 1, '#9be9dc');
}

const BUILDING_DRAWERS = {
  PIXL: drawPixl,
  BOLT: drawBolt,
  BREW: drawBrew,
  LUNA: drawLuna,
  GRID: drawGrid,
};

function drawBuilding(ctx, building, palette, time, selected) {
  const stock = STOCK_BY_ID[building.id];
  if (!stock) return;
  const drawer = BUILDING_DRAWERS[building.id];
  // soft drop shadow to the right
  rect(ctx, building.x + 39, building.baseY - building.height + 4, 3, building.height - 4, 'rgba(0,0,0,0.18)');
  if (drawer) drawer(ctx, building, palette, time, selected === building.id);
  else rect(ctx, building.x + 2, building.top, 36, building.height, stock.color);
}

function drawSelection(ctx, building, time) {
  const { x, top, w, baseY } = building;
  const gold = '#ffd23f';
  const bob = Math.round(Math.sin(time * 4.5) * 1.4);
  // corner brackets
  const bracket = 6;
  const bx = x - 2;
  const by = top - 3;
  const bw = w + 4;
  const bh = baseY - top + 5;
  rect(ctx, bx, by, bracket, 1, gold);
  rect(ctx, bx, by, 1, bracket, gold);
  rect(ctx, bx + bw - bracket, by, bracket, 1, gold);
  rect(ctx, bx + bw - 1, by, 1, bracket, gold);
  rect(ctx, bx, by + bh - 1, bracket, 1, gold);
  rect(ctx, bx, by + bh - bracket, 1, bracket, gold);
  rect(ctx, bx + bw - bracket, by + bh - 1, bracket, 1, gold);
  rect(ctx, bx + bw - 1, by + bh - bracket, 1, bracket, gold);
  // bobbing pointer
  const px = x + w / 2;
  const py = top - 11 + bob;
  rect(ctx, px - 1, py, 3, 1, gold);
  rect(ctx, px - 2, py + 1, 5, 1, gold);
  rect(ctx, px - 3, py + 2, 7, 1, gold);
  rect(ctx, px - 2, py + 3, 5, 1, gold);
  rect(ctx, px - 1, py + 4, 3, 1, gold);
  rect(ctx, px, py + 5, 1, 1, gold);
  // sparkle
  const spark = Math.sin(time * 5.2) > 0.55;
  if (spark) {
    rect(ctx, x + 3, top - 1, 2, 2, '#fff4c9');
    rect(ctx, x + w - 5, top + 8, 1, 1, '#fff4c9');
  }
}

// ---------------------------------------------------------------------------
// Street, lamps, broker, ticker tape, particles
// ---------------------------------------------------------------------------

function drawGround(ctx, w, layout, palette) {
  const { baseY, streetTop, tapeY } = layout;
  // sidewalk
  rect(ctx, 0, baseY, w, streetTop - baseY, '#3d4670');
  rect(ctx, 0, baseY, w, 1, '#6c79a8');
  rect(ctx, 0, streetTop - 1, w, 1, '#232a4a');
  for (let x = 8; x < w; x += 16) rect(ctx, x, baseY + 2, 1, 2, '#2f375c');
  // road
  rect(ctx, 0, streetTop, w, tapeY - streetTop, '#171d38');
  rect(ctx, 0, streetTop, w, 1, '#0b0f22');
  for (let x = 2; x < w; x += 18) rect(ctx, x, streetTop + 8, 9, 1, '#ffd23f');
  rect(ctx, 0, tapeY - 1, w, 1, '#0b0f22');
}

function drawLamps(ctx, w, layout, palette) {
  const { streetTop } = layout;
  const lit = palette.lit > 0.42;
  const gaps = [53, 103, 153, 203, 253];
  for (const gx of gaps) {
    if (gx > w - 3) continue;
    rect(ctx, gx, streetTop - 17, 1, 16, '#1a2242');
    rect(ctx, gx, streetTop - 17, 4, 1, '#1a2242');
    rect(ctx, gx + 3, streetTop - 16, 3, 2, lit ? '#ffd98a' : '#3a456e');
    if (lit) {
      ctx.globalAlpha = 0.22;
      rect(ctx, gx + 1, streetTop - 18, 7, 6, '#ffd98a');
      ctx.globalAlpha = 1;
    }
  }
}

function drawBroker(ctx, x, top, time, stockColor) {
  const bob = Math.round(Math.sin(time * 3.6) * 0.9);
  const y = top + bob;
  // shadow
  ctx.globalAlpha = 0.35;
  rect(ctx, x - 1, top + 11, 10, 2, '#050817');
  ctx.globalAlpha = 1;
  // legs
  rect(ctx, x + 2, y + 8, 2, 4, '#161b36');
  rect(ctx, x + 5, y + 8, 2, 4, '#161b36');
  rect(ctx, x + 1, y + 11, 3, 1, '#0d1126');
  rect(ctx, x + 5, y + 11, 3, 1, '#0d1126');
  // body / jacket
  rect(ctx, x + 1, y + 4, 7, 5, '#3f6df0');
  rect(ctx, x + 1, y + 4, 1, 5, '#6c92ff');
  rect(ctx, x + 4, y + 4, 1, 4, '#f7f3e8');
  rect(ctx, x + 4, y + 5, 1, 2, stockColor || '#ffd23f');
  // arms and briefcase
  rect(ctx, x + 7, y + 5, 1, 4, '#3159c9');
  rect(ctx, x + 8, y + 8, 3, 3, '#7b4a25');
  rect(ctx, x + 8, y + 8, 3, 1, '#b47843');
  rect(ctx, x + 9, y + 7, 1, 1, '#ffd23f');
  // head
  rect(ctx, x + 2, y + 1, 5, 4, '#f3c58f');
  rect(ctx, x + 2, y, 5, 2, '#1b2142');
  rect(ctx, x + 1, y + 1, 7, 1, '#1b2142');
  rect(ctx, x + 3, y + 3, 1, 1, '#1b2142');
  rect(ctx, x + 5, y + 3, 1, 1, '#1b2142');
  rect(ctx, x + 3, y + 4, 3, 1, '#d99a6c');
}

function tickerSegments(data) {
  const prices = data.prices || DEMO_PRICES;
  const changes = data.changes || DEMO_CHANGES;
  const segments = [];
  for (const stock of STOCKS) {
    const price = Number(prices[stock.id] ?? DEMO_PRICES[stock.id]);
    const change = Number(changes[stock.id] ?? DEMO_CHANGES[stock.id] ?? 0);
    const sign = change > 0 ? '+' : '';
    segments.push({ text: `${stock.id} ${price.toFixed(2)}`, color: stock.light });
    segments.push({ text: `${sign}${change.toFixed(1)}%`, color: change >= 0 ? COLORS.green : COLORS.red });
    segments.push({ text: '///', color: '#4b5788' });
  }
  return segments;
}

function drawTickerTape(ctx, w, h, layout, data, time, reducedMotion) {
  const { tapeY } = layout;
  rect(ctx, 0, tapeY, w, h - tapeY, '#050915');
  rect(ctx, 0, tapeY, w, 1, '#39457a');
  rect(ctx, 0, tapeY + 1, w, 1, '#111832');
  const segments = tickerSegments(data);
  const gap = 6;
  let total = 0;
  const widths = segments.map((segment) => {
    const width = pixelTextWidth(segment.text, 1);
    total += width + gap;
    return width;
  });
  if (!total) return;
  const offset = reducedMotion ? 0 : (time * 13) % total;
  const y = tapeY + 3;
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, tapeY + 1, w, h - tapeY - 1);
  ctx.clip();
  let cursor = -offset + (reducedMotion ? 4 : 0);
  for (let pass = 0; pass < 2; pass += 1) {
    for (let i = 0; i < segments.length; i += 1) {
      if (cursor + widths[i] > 0 && cursor < w) {
        drawPixelText(ctx, segments[i].text, cursor, y, segments[i].color, 1, 'left');
      }
      cursor += widths[i] + gap;
    }
    if (offset === 0 && reducedMotion) break;
  }
  ctx.restore();
}

function spawnParticles(particles, x, y, color, kind) {
  const count = kind === 'sell' ? 10 : 14;
  for (let i = 0; i < count; i += 1) {
    const angle = -Math.PI / 2 + (Math.random() - 0.5) * 2.1;
    const speed = 14 + Math.random() * 34;
    particles.push({
      x: x + (Math.random() - 0.5) * 14,
      y: y + (Math.random() - 0.5) * 6,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed - 8,
      life: 0.55 + Math.random() * 0.45,
      maxLife: 1,
      color: Math.random() < 0.35 ? '#fff4c9' : color,
      size: Math.random() < 0.3 ? 2 : 1,
    });
  }
  for (const particle of particles) particle.maxLife = particle.maxLife || particle.life;
}

function updateParticles(particles, dt) {
  for (let i = particles.length - 1; i >= 0; i -= 1) {
    const p = particles[i];
    p.life -= dt;
    if (p.life <= 0) {
      particles.splice(i, 1);
      continue;
    }
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.vy += 54 * dt;
  }
}

function drawParticles(ctx, particles) {
  for (const p of particles) {
    ctx.globalAlpha = clamp(p.life / p.maxLife, 0, 1);
    rect(ctx, p.x, p.y, p.size, p.size, p.color);
  }
  ctx.globalAlpha = 1;
}

function drawRain(ctx, w, h, time) {
  ctx.save();
  ctx.globalAlpha = 0.55;
  for (let i = 0; i < 42; i += 1) {
    const seed = (i * 73 + 19) % 251;
    const x = (seed + time * (34 + (i % 5) * 6)) % (w + 20) - 10;
    const y = ((i * 37) % (h - 12) + time * (96 + (i % 4) * 16)) % (h - 12);
    rect(ctx, x, y, 1, 4, i % 3 === 0 ? '#8fb4ff' : '#5a78bd');
  }
  ctx.restore();
}

// ---------------------------------------------------------------------------
// Scene renderer
// ---------------------------------------------------------------------------

export function drawScene(ctx, width, height, data = {}, time = 0, particles = [], reducedMotion = false) {
  ctx.imageSmoothingEnabled = false;
  ctx.clearRect(0, 0, width, height);
  const layout = sceneLayout(width, height, data);
  const progress = sceneProgress(data);
  const palette = skyPalette(progress);
  const selected = data.selected || null;
  const mode = data.mode || 'game';

  drawSky(ctx, width, height, layout.baseY, palette, time);
  drawSkyObjects(ctx, width, layout.baseY, palette, progress, time, mode === 'home');
  drawClouds(ctx, width, layout.baseY, palette, time);
  drawDistantSkyline(ctx, width, layout.baseY, palette);

  for (const building of layout.buildings) {
    drawBuilding(ctx, building, palette, time, selected);
  }
  if (selected) {
    const building = layout.buildings.find((item) => item.id === selected);
    if (building) drawSelection(ctx, building, time);
  }

  drawGround(ctx, width, layout, palette);
  drawLamps(ctx, width, layout, palette);

  // Broker stands in front of the selected tower (or the middle of town).
  if (data.showBroker !== false) {
    const building = layout.buildings.find((item) => item.id === selected) || layout.buildings[2];
    const bx = building.x + building.w / 2 - 5;
    const by = layout.streetTop - 12;
    drawBroker(ctx, bx, by, reducedMotion ? 0 : time, selected ? STOCK_BY_ID[selected].color : null);
  }

  if (particles.length) drawParticles(ctx, particles);
  if (data.rain) drawRain(ctx, width, height, time);
  if (data.tape !== false) drawTickerTape(ctx, width, height, layout, data, time, reducedMotion);
  return layout;
}

/**
 * A small scene controller for a canvas element. It owns its animation loop
 * and exposes a hit test so tapping a tower selects the ticker in the DOM UI.
 */
export function createSceneRenderer(canvas, { reducedMotion = false } = {}) {
  const ctx = canvas.getContext('2d');
  let data = {
    mode: 'game',
    prices: DEMO_PRICES,
    initialPrices: DEMO_INITIAL,
    changes: DEMO_CHANGES,
    selected: null,
    day: 1,
    days: 12,
    status: 'playing',
  };
  let particles = [];
  let raf = 0;
  let running = false;
  let last = 0;
  let time = 0;
  if (ctx) ctx.imageSmoothingEnabled = false;

  function draw() {
    if (!ctx) return;
    drawScene(ctx, canvas.width, canvas.height, data, time, particles, reducedMotion);
  }

  function frame(now) {
    if (!running) return;
    const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
    last = now;
    if (!document.hidden) {
      time += dt;
      updateParticles(particles, dt);
      draw();
    }
    raf = requestAnimationFrame(frame);
  }

  function start() {
    if (!ctx || reducedMotion) {
      draw();
      return;
    }
    if (running) return;
    running = true;
    last = typeof performance !== 'undefined' ? performance.now() : 0;
    raf = requestAnimationFrame(frame);
  }

  function stop() {
    running = false;
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
  }

  function setData(patch) {
    data = { ...data, ...patch };
    if (reducedMotion) draw();
  }

  function pulse(kind, ticker) {
    if (reducedMotion || !ctx) return;
    const layout = sceneLayout(canvas.width, canvas.height, data);
    const building = layout.buildings.find((item) => item.id === ticker) || layout.buildings[2];
    const stock = STOCK_BY_ID[ticker];
    spawnParticles(particles, building.x + building.w / 2, building.top + 4, kind === 'sell' ? COLORS.red : stock?.color || COLORS.gold, kind);
  }

  function hitTest(clientX, clientY) {
    const bounds = canvas.getBoundingClientRect();
    if (!bounds.width || !bounds.height) return null;
    const x = ((clientX - bounds.left) / bounds.width) * canvas.width;
    const y = ((clientY - bounds.top) / bounds.height) * canvas.height;
    const layout = sceneLayout(canvas.width, canvas.height, data);
    for (const building of layout.buildings) {
      const hit = building.hit;
      if (x >= hit.x && x <= hit.x + hit.w && y >= hit.y && y <= hit.y + hit.h) return building.id;
    }
    return null;
  }

  return {
    setData,
    start,
    stop,
    pulse,
    hitTest,
    draw,
    getData: () => data,
  };
}

export const HOME_SCENE = Object.freeze({
  mode: 'home',
  phase: 0.52,
  prices: DEMO_PRICES,
  initialPrices: DEMO_INITIAL,
  changes: DEMO_CHANGES,
  selected: null,
  day: 1,
  days: 12,
  status: 'playing',
  showBroker: true,
});

// ---------------------------------------------------------------------------
// Chart
// ---------------------------------------------------------------------------

function drawDashedSteppedLine(ctx, points, xFor, yFor, color, thickness = 1, dash = 3, gap = 3) {
  if (!points.length) return;
  if (points.length === 1) {
    rect(ctx, xFor(0), yFor(points[0]), 1, 1, color);
    return;
  }
  for (let i = 0; i < points.length - 1; i += 1) {
    const x0 = Math.round(xFor(i));
    const x1 = Math.round(xFor(i + 1));
    const y0 = Math.round(yFor(points[i]));
    const y1 = Math.round(yFor(points[i + 1]));
    for (let x = x0; x <= x1; x += 1) {
      if ((x - x0) % (dash + gap) < dash) rect(ctx, x, y0, 1, thickness, color);
    }
    if (x1 !== x0) {
      const step = y1 >= y0 ? 1 : -1;
      for (let y = y0; y !== y1 + step; y += step) {
        if (Math.abs(y - y0) % (dash + gap) < dash) rect(ctx, x1, y, 1, 1, color);
      }
    }
  }
}

function drawSolidSteppedLine(ctx, points, xFor, yFor, color, thickness = 2) {
  if (!points.length) return;
  if (points.length === 1) {
    rect(ctx, xFor(0) - 1, yFor(points[0]) - 1, 3, 3, color);
    return;
  }
  for (let i = 0; i < points.length - 1; i += 1) {
    const x0 = Math.round(xFor(i));
    const x1 = Math.round(xFor(i + 1));
    const y0 = Math.round(yFor(points[i]));
    const y1 = Math.round(yFor(points[i + 1]));
    const left = Math.min(x0, x1);
    const width = Math.abs(x1 - x0) + 1;
    rect(ctx, left, y0 - Math.floor(thickness / 2), width, thickness, color);
    const top = Math.min(y0, y1);
    const height = Math.abs(y1 - y0) + thickness;
    rect(ctx, x1 - Math.floor(thickness / 2), top - Math.floor(thickness / 2) + 1, thickness, Math.max(1, height - 1), color);
  }
  // soften corners with a single pixel for a connected octagonal step
  for (let i = 1; i < points.length - 1; i += 1) {
    rect(ctx, Math.round(xFor(i)), Math.round(yFor(points[i])), 1, 1, color);
  }
}

/**
 * Draw the stepped price chart against the town index. The x-axis always
 * spans the whole desk so progress reads at a glance.
 */
export function drawChart(canvas, { history = [], ticker = 'PIXL', trades = [], days = 12 } = {}) {
  const ctx = canvas.getContext && canvas.getContext('2d');
  if (!ctx) return;
  const w = canvas.width;
  const h = canvas.height;
  ctx.imageSmoothingEnabled = false;
  ctx.clearRect(0, 0, w, h);
  rect(ctx, 0, 0, w, h, '#0a0f24');

  const left = 5;
  const right = w - 6;
  const top = 7;
  const bottom = h - 8;
  const stock = STOCK_BY_ID[ticker] || STOCKS[0];
  const lineColor = stock.light || stock.color;

  // dotted grid
  ctx.globalAlpha = 0.65;
  for (let row = 0; row <= 3; row += 1) {
    const y = Math.round(top + (row / 3) * (bottom - top));
    for (let x = left; x <= right; x += 4) rect(ctx, x, y, 2, 1, '#26325e');
  }
  ctx.globalAlpha = 1;
  for (let dayMark = 5; dayMark < days; dayMark += 5) {
    const x = Math.round(left + (dayMark / days) * (right - left));
    for (let y = top; y <= bottom; y += 4) rect(ctx, x, y, 1, 2, '#1d2749');
  }

  if (!history.length) return;
  const stockValues = history.map((point) => Number(point.prices?.[ticker]) || 1);
  const indexValues = history.map((point) => Number(point.index) || 100);
  let min = Math.min(...stockValues, ...indexValues);
  let max = Math.max(...stockValues, ...indexValues);
  if (!(max > min)) {
    const pad = Math.max(1, Math.abs(max) * 0.05);
    min -= pad;
    max += pad;
  }
  const pad = (max - min) * 0.12;
  min -= pad;
  max += pad;
  const span = Math.max(1, days);
  const xFor = (index) => left + (Math.min(index, span) / span) * (right - left);
  const yFor = (value) => bottom - ((value - min) / (max - min)) * (bottom - top);

  drawDashedSteppedLine(ctx, indexValues, xFor, yFor, '#7380b8', 1, 3, 3);
  drawSolidSteppedLine(ctx, stockValues, xFor, yFor, lineColor, 2);

  // Trade markers for this ticker: the last 12 stay readable.
  const markers = (Array.isArray(trades) ? trades : []).filter((trade) => trade.ticker === ticker && trade.day - 1 < history.length).slice(-12);
  for (const trade of markers) {
    const x = Math.round(xFor(trade.day - 1));
    const y = Math.round(yFor(history[trade.day - 1].prices[ticker]));
    if (trade.side === 'buy') {
      rect(ctx, x, y + 3, 1, 1, COLORS.green);
      rect(ctx, x - 1, y + 4, 3, 1, COLORS.green);
      rect(ctx, x - 2, y + 5, 5, 1, COLORS.green);
    } else {
      rect(ctx, x - 2, y - 5, 5, 1, COLORS.red);
      rect(ctx, x - 1, y - 4, 3, 1, COLORS.red);
      rect(ctx, x, y - 3, 1, 1, COLORS.red);
    }
  }

  // Glowing current point with a dark halo.
  const endX = Math.round(xFor(history.length - 1));
  const endY = Math.round(yFor(stockValues[stockValues.length - 1]));
  rect(ctx, endX - 2, endY - 2, 5, 5, '#0a0f24');
  rect(ctx, endX - 1, endY - 1, 3, 3, '#ffffff');
  rect(ctx, endX, endY, 1, 1, stock.color);
}

export { DEMO_PRICES, DEMO_INITIAL, DEMO_CHANGES };
