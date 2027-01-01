import { createI18n, host } from './kit/kit.js';
import {
  PALETTE_ORDER,
  PALETTES,
  bloomProgress,
  bodyColor,
  bodyRadius,
  clamp,
  colorFor,
  createDragon,
  createInkGrid,
  rescaleDragon,
  rgba,
  seededRandom,
  shadeHex,
  stepDragon,
} from './dragon.js';
import { STRINGS } from './strings.js';

const t = createI18n(STRINGS);
document.documentElement.lang = t.locale;
document.title = t('title');

const canvas = document.getElementById('hl-canvas');
const ctx = canvas.getContext('2d');
const introEl = document.getElementById('hl-intro');
const introText = document.getElementById('hl-intro-text');
const kicker = document.getElementById('hl-kicker');
const titleEl = document.getElementById('hl-title');
const subEl = document.getElementById('hl-sub');
const hintEl = document.getElementById('hl-hint');
const moodsEl = document.getElementById('hl-moods');
const summonBtn = document.getElementById('hl-summon');
const clearBtn = document.getElementById('hl-clear');
const undoBtn = document.getElementById('hl-undo');
const statusEl = document.getElementById('hl-status');

kicker.textContent = t('kicker');
titleEl.textContent = t('place');
subEl.textContent = t('sub');
hintEl.textContent = t('hint');
introText.textContent = t('intro');
summonBtn.textContent = t('summon');
clearBtn.textContent = t('clear');
undoBtn.textContent = t('undo');
canvas.setAttribute('aria-label', t('canvasLabel'));
moodsEl.setAttribute('aria-label', t('moodLabel'));

// Offscreen layers: paper grain, black ink, and baked watercolour.
const paper = document.createElement('canvas');
const paperCtx = paper.getContext('2d');
const ink = document.createElement('canvas');
const inkCtx = ink.getContext('2d');
const paint = document.createElement('canvas');
const paintCtx = paint.getContext('2d');

let W = 0;
let H = 0;
let DPR = 0;
let unit = 1;
let grid = null;
let dragon = null;
let paletteId = 'ember';
let bloomCounter = 0;
let baked = 0;
let time = 0;
let eatTimer = 0;
let emberBudget = 0;
let lastTs = 0;
let raf = 0;
let running = false;
let introHidden = false;
let drawing = null;
let undo = null;
let undoTimer = 0;

const motionQuery = typeof window.matchMedia === 'function' ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
let reduceMotion = Boolean(motionQuery && motionQuery.matches);
if (motionQuery) {
  const onMotionChange = (event) => {
    reduceMotion = event.matches;
    if (reduceMotion) embers.length = 0;
  };
  if (typeof motionQuery.addEventListener === 'function') motionQuery.addEventListener('change', onMotionChange);
  else if (typeof motionQuery.addListener === 'function') motionQuery.addListener(onMotionChange);
}

const blooms = [];
const embers = [];

// ------------------------------------------------------------ paper and size

function paintPaper() {
  const base = paperCtx.createLinearGradient(0, 0, W, H);
  base.addColorStop(0, '#f9f3e6');
  base.addColorStop(0.5, '#f5eee0');
  base.addColorStop(1, '#f1e7d5');
  paperCtx.fillStyle = base;
  paperCtx.fillRect(0, 0, W, H);

  const rand = seededRandom(23);
  const grains = Math.round((W * H) / 900);
  for (let i = 0; i < grains; i += 1) {
    const x = rand() * W;
    const y = rand() * H;
    const r = 0.5 + rand() * 1.5;
    paperCtx.fillStyle = rand() < 0.5 ? 'rgba(120,96,64,0.05)' : 'rgba(255,255,255,0.2)';
    paperCtx.beginPath();
    paperCtx.arc(x, y, r, 0, Math.PI * 2);
    paperCtx.fill();
  }
  for (let i = 0; i < 26; i += 1) {
    const x = rand() * W;
    const y = rand() * H;
    const len = 14 + rand() * 30;
    const angle = rand() * Math.PI;
    paperCtx.strokeStyle = 'rgba(140,116,84,0.05)';
    paperCtx.lineWidth = 1;
    paperCtx.beginPath();
    paperCtx.moveTo(x, y);
    paperCtx.lineTo(x + Math.cos(angle) * len, y + Math.sin(angle) * len);
    paperCtx.stroke();
  }
  const vignette = paperCtx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.36, W / 2, H / 2, Math.max(W, H) * 0.78);
  vignette.addColorStop(0, 'rgba(120,90,50,0)');
  vignette.addColorStop(1, 'rgba(120,90,50,0.15)');
  paperCtx.fillStyle = vignette;
  paperCtx.fillRect(0, 0, W, H);
}

function resize() {
  const rect = canvas.getBoundingClientRect();
  const width = Math.max(1, Math.round(rect.width || 390));
  const height = Math.max(1, Math.round(rect.height || 844));
  const dpr = Math.min(2, (typeof window !== 'undefined' && window.devicePixelRatio) || 1);
  if (width === W && height === H && dpr === DPR) return;
  W = width;
  H = height;
  DPR = dpr;
  for (const layer of [canvas, paper, ink, paint]) {
    layer.width = Math.round(W * DPR);
    layer.height = Math.round(H * DPR);
  }
  for (const layerCtx of [ctx, paperCtx, inkCtx, paintCtx]) layerCtx.setTransform(DPR, 0, 0, DPR, 0, 0);
  unit = clamp(Math.min(W, H) / 390, 0.8, 1.9);
  paintPaper();
  grid = createInkGrid(W, H, 40 * Math.min(unit, 1.3));
  if (!dragon) {
    dragon = createDragon(W * 0.5, H * 0.42, 30, 8.5 * unit);
  } else {
    rescaleDragon(dragon, 8.5 * unit);
    dragon.x = clamp(dragon.x, 18, W - 18);
    dragon.y = clamp(dragon.y, 18, H - 18);
  }
  blooms.length = 0;
  embers.length = 0;
  discardUndo();
}

// ------------------------------------------------------------ moods and controls

const moodButtons = PALETTE_ORDER.map((id) => {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'hl-mood';
  button.dataset.mood = id;
  button.title = t(`mood_${id}`);
  button.setAttribute('aria-label', t(`mood_${id}`));
  button.style.setProperty('--dot', PALETTES[id][1]);
  button.addEventListener('click', () => setPalette(id));
  moodsEl.append(button);
  return button;
});

function setPalette(id) {
  paletteId = PALETTES[id] ? id : 'ember';
  moodButtons.forEach((button) => button.setAttribute('aria-pressed', button.dataset.mood === paletteId ? 'true' : 'false'));
}
setPalette('ember');

function hideIntro() {
  if (introHidden) return;
  introHidden = true;
  introEl.classList.add('is-hidden');
}

function setStatus(message) {
  if (statusEl) statusEl.textContent = message;
}

function discardUndo() {
  if (undoTimer) clearTimeout(undoTimer);
  undoTimer = 0;
  undo = null;
  if (undoBtn) undoBtn.hidden = true;
}

function copyLayer(source) {
  const copy = document.createElement('canvas');
  copy.width = source.width;
  copy.height = source.height;
  copy.getContext('2d').drawImage(source, 0, 0);
  return copy;
}

/** Clear is destructive, so the whole painting is kept for one-tap undo. */
function clearAll() {
  if (!grid) return;
  if (grid.count() === 0 && baked === 0 && blooms.length === 0) return;
  for (const bloom of blooms) paintBloom(paintCtx, bloom, 1);
  blooms.length = 0;
  undo = { ink: copyLayer(ink), paint: copyLayer(paint), grid: grid.snapshot(), baked };
  grid.clear();
  inkCtx.clearRect(0, 0, W, H);
  paintCtx.clearRect(0, 0, W, H);
  embers.length = 0;
  baked = 0;
  bloomCounter = 0;
  undoBtn.hidden = false;
  if (undoTimer) clearTimeout(undoTimer);
  undoTimer = setTimeout(discardUndo, 8000);
  setStatus(t('clearedStatus'));
}

function undoClear() {
  if (!undo) return;
  const snapshot = undo;
  discardUndo();
  inkCtx.clearRect(0, 0, W, H);
  inkCtx.drawImage(snapshot.ink, 0, 0, W, H);
  paintCtx.clearRect(0, 0, W, H);
  paintCtx.drawImage(snapshot.paint, 0, 0, W, H);
  grid.restore(snapshot.grid);
  baked = snapshot.baked;
  setStatus(t('restoredStatus'));
}

function summon() {
  if (dragon) dragon.boost = 2.6;
}

summonBtn.addEventListener('click', summon);
clearBtn.addEventListener('click', clearAll);
undoBtn.addEventListener('click', undoClear);

// ------------------------------------------------------------ ink

function inkSegment(from, to) {
  const dist = Math.hypot(to.x - from.x, to.y - from.y);
  const width = clamp(15 - dist * 0.9, 4.5, 13) * Math.min(unit, 1.25);
  inkCtx.lineCap = 'round';
  inkCtx.lineJoin = 'round';
  // Soft bleed halo under a denser core reads like wet ink on rice paper.
  inkCtx.strokeStyle = 'rgba(30,25,32,0.13)';
  inkCtx.lineWidth = width * 1.85;
  inkCtx.beginPath();
  inkCtx.moveTo(from.x, from.y);
  inkCtx.lineTo(to.x, to.y);
  inkCtx.stroke();
  inkCtx.strokeStyle = 'rgba(24,20,28,0.9)';
  inkCtx.lineWidth = width;
  inkCtx.beginPath();
  inkCtx.moveTo(from.x, from.y);
  inkCtx.lineTo(to.x, to.y);
  inkCtx.stroke();
  grid.markSegment(from.x, from.y, to.x, to.y);
}

function inkDot(point) {
  const radius = 7 * Math.min(unit, 1.25);
  inkCtx.fillStyle = 'rgba(30,25,32,0.13)';
  inkCtx.beginPath();
  inkCtx.arc(point.x, point.y, radius * 1.7, 0, Math.PI * 2);
  inkCtx.fill();
  inkCtx.fillStyle = 'rgba(24,20,28,0.9)';
  inkCtx.beginPath();
  inkCtx.arc(point.x, point.y, radius, 0, Math.PI * 2);
  inkCtx.fill();
  grid.mark(point.x, point.y);
}

function drawStroke(points) {
  if (!Array.isArray(points) || points.length === 0 || !grid) return;
  hideIntro();
  discardUndo();
  if (points.length === 1) {
    inkDot(points[0]);
    return;
  }
  for (let i = 1; i < points.length; i += 1) inkSegment(points[i - 1], points[i]);
}

function localPoint(event) {
  const rect = canvas.getBoundingClientRect();
  return {
    x: clamp(event.clientX - rect.left, 0, W),
    y: clamp(event.clientY - rect.top, 0, H),
  };
}

canvas.addEventListener('pointerdown', (event) => {
  const point = localPoint(event);
  drawing = { id: event.pointerId, x: point.x, y: point.y };
  try {
    canvas.setPointerCapture(event.pointerId);
  } catch {
    // pointer capture is optional
  }
  hideIntro();
  discardUndo();
  inkDot(point);
});
canvas.addEventListener('pointermove', (event) => {
  if (!drawing || drawing.id !== event.pointerId) return;
  const point = localPoint(event);
  const from = { x: drawing.x, y: drawing.y };
  const moved = Math.hypot(point.x - from.x, point.y - from.y);
  if (moved < 1.2) return;
  inkSegment(from, point);
  drawing.x = point.x;
  drawing.y = point.y;
});
function endStroke(event) {
  if (drawing && drawing.id === event.pointerId) drawing = null;
}
canvas.addEventListener('pointerup', endStroke);
canvas.addEventListener('pointercancel', endStroke);
canvas.addEventListener('lostpointercapture', endStroke);

// ------------------------------------------------------------ watercolour blooms

function eraseInkAt(x, y, radius) {
  inkCtx.save();
  inkCtx.globalCompositeOperation = 'destination-out';
  const g = inkCtx.createRadialGradient(x, y, radius * 0.2, x, y, radius);
  g.addColorStop(0, 'rgba(0,0,0,1)');
  g.addColorStop(0.68, 'rgba(0,0,0,0.9)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  inkCtx.fillStyle = g;
  inkCtx.beginPath();
  inkCtx.arc(x, y, radius, 0, Math.PI * 2);
  inkCtx.fill();
  inkCtx.restore();
}

function blobParams(rand) {
  return {
    h1: 0.1 + rand() * 0.12,
    h2: 0.05 + rand() * 0.08,
    h3: 0.06 + rand() * 0.09,
    p1: rand() * 6.283,
    p2: rand() * 6.283,
    p3: rand() * 6.283,
    specks: Array.from({ length: 5 }, () => ({
      a: rand() * 6.283,
      d: 0.52 + rand() * 0.38,
      s: 0.018 + rand() * 0.032,
    })),
  };
}

function spawnBloom(x, y) {
  const rand = seededRandom((bloomCounter + 1) * 7919 + 17);
  const color = colorFor(paletteId, bloomCounter);
  const count = bloomCounter;
  bloomCounter += 1;
  const blobs = [{ ox: 0, oy: 0, s: 1, c: color, ...blobParams(rand) }];
  const extra = 2 + Math.floor(rand() * 2);
  for (let i = 0; i < extra; i += 1) {
    blobs.push({
      ox: (rand() - 0.5) * 1.15,
      oy: (rand() - 0.5) * 1.15,
      s: 0.48 + rand() * 0.42,
      c: colorFor(paletteId, count + i + (rand() < 0.5 ? 1 : 2)),
      ...blobParams(rand),
    });
  }
  blooms.push({
    x,
    y,
    r0: (4 + rand() * 5) * unit,
    rMax: (19 + rand() * 19) * unit,
    life: 1.5 + rand() * 0.9,
    age: 0,
    blobs,
  });
  if (blooms.length > 90) {
    const oldest = blooms.shift();
    paintBloom(paintCtx, oldest, 1);
    baked += 1;
  }
  eraseInkAt(x, y, grid.cell * 0.74);
}

/** A closed organic wash outline: a circle pushed in and out by harmonics. */
function blobPath(c, x, y, r, blob) {
  const steps = 32;
  const pts = [];
  for (let i = 0; i < steps; i += 1) {
    const a = (i / steps) * Math.PI * 2;
    const rad =
      r * (1 + blob.h1 * Math.sin(3 * a + blob.p1) + blob.h2 * Math.sin(5 * a + blob.p2) + blob.h3 * Math.sin(2 * a + blob.p3));
    pts.push([x + Math.cos(a) * rad, y + Math.sin(a) * rad]);
  }
  c.beginPath();
  const last = pts[steps - 1];
  const first = pts[0];
  c.moveTo((last[0] + first[0]) / 2, (last[1] + first[1]) / 2);
  for (let i = 0; i < steps; i += 1) {
    const cur = pts[i];
    const next = pts[(i + 1) % steps];
    c.quadraticCurveTo(cur[0], cur[1], (cur[0] + next[0]) / 2, (cur[1] + next[1]) / 2);
  }
  c.closePath();
}

function paintBloom(c, bloom, grow) {
  for (let i = 0; i < bloom.blobs.length; i += 1) {
    const blob = bloom.blobs[i];
    const r = (bloom.r0 + (bloom.rMax - bloom.r0) * grow) * blob.s;
    if (r < 0.4) continue;
    const bx = bloom.x + blob.ox * bloom.rMax * (0.3 + 0.55 * grow);
    const by = bloom.y + blob.oy * bloom.rMax * (0.3 + 0.55 * grow);
    const base = i === 0 ? 0.36 : 0.22;
    blobPath(c, bx, by, r, blob);
    const g = c.createRadialGradient(bx - r * 0.16, by - r * 0.2, r * 0.05, bx, by, r * 1.08);
    g.addColorStop(0, rgba(blob.c, base));
    g.addColorStop(0.55, rgba(blob.c, base * 0.82));
    g.addColorStop(0.86, rgba(blob.c, base * 0.52));
    g.addColorStop(1, rgba(blob.c, base * 0.14));
    c.fillStyle = g;
    c.fill();
    // Pigment pools along the drying edge of the main wash.
    if (i === 0) {
      c.strokeStyle = rgba(shadeHex(blob.c, 0.68), 0.13 * (0.35 + grow * 0.65));
      c.lineWidth = Math.max(0.8, r * 0.05);
      c.stroke();
    }
    // Granulation flecks inside the main wash.
    if (i === 0 && grow > 0.2) {
      c.fillStyle = rgba(shadeHex(blob.c, 0.62), 0.15 * grow);
      for (const speck of blob.specks) {
        const sx = bx + Math.cos(speck.a) * speck.d * r;
        const sy = by + Math.sin(speck.a) * speck.d * r;
        c.beginPath();
        c.arc(sx, sy, Math.max(0.5, r * speck.s), 0, Math.PI * 2);
        c.fill();
      }
    }
  }
}

function updateBlooms(dt) {
  for (let i = blooms.length - 1; i >= 0; i -= 1) {
    const bloom = blooms[i];
    bloom.age += dt;
    if (bloom.age >= bloom.life) {
      paintBloom(paintCtx, bloom, 1);
      baked += 1;
      blooms.splice(i, 1);
    }
  }
}

// ------------------------------------------------------------ dragon and embers

function takeNearbyCell(x, y) {
  const [c0, r0] = grid.cellOf(x, y);
  let best = null;
  let bestD = Infinity;
  for (let dr = -1; dr <= 1; dr += 1) {
    for (let dc = -1; dc <= 1; dc += 1) {
      const col = c0 + dc;
      const row = r0 + dr;
      if (!grid.has(col, row)) continue;
      const nx = clamp(x, col * grid.cell, (col + 1) * grid.cell);
      const ny = clamp(y, row * grid.cell, (row + 1) * grid.cell);
      const d = Math.hypot(nx - x, ny - y);
      if (d < bestD) {
        bestD = d;
        best = { col, row, cx: (col + 0.5) * grid.cell, cy: (row + 0.5) * grid.cell };
      }
    }
  }
  if (best && bestD <= grid.cell * 0.55) return best;
  return null;
}

function updateDragon(dt) {
  const inkTarget = grid.count() > 0 ? grid.nearest(dragon.x, dragon.y) : null;
  const target = inkTarget || {
    x: W * (0.5 + 0.33 * Math.sin(time * 0.42)),
    y: H * (0.48 + 0.26 * Math.sin(time * 0.63 + 1.1)),
  };
  if (!(reduceMotion && !inkTarget)) {
    stepDragon(dragon, target, dt, { width: W, height: H, speed: 180 * unit, turn: 3.7, margin: 18 * unit });
  }
  eatTimer += dt;
  if (inkTarget && eatTimer >= 0.04) {
    eatTimer = 0;
    const bite = takeNearbyCell(dragon.x, dragon.y);
    if (bite) {
      grid.takeCell(bite.col, bite.row);
      const jitter = seededRandom((bloomCounter + 1) * 131 + 7);
      spawnBloom(
        bite.cx + (jitter() - 0.5) * grid.cell * 0.55,
        bite.cy + (jitter() - 0.5) * grid.cell * 0.55,
      );
    }
  }
}

function spawnEmbers(dt) {
  if (reduceMotion) return;
  emberBudget += dt * 42;
  while (emberBudget >= 1) {
    emberBudget -= 1;
    const point = dragon.points[Math.floor(Math.random() * Math.min(9, dragon.points.length))];
    const spread = 6 * unit;
    embers.push({
      x: point.x + (Math.random() - 0.5) * spread,
      y: point.y + (Math.random() - 0.5) * spread,
      vx: (Math.random() - 0.5) * 24,
      vy: -10 - Math.random() * 26,
      age: 0,
      life: 0.45 + Math.random() * 0.7,
      size: (1.1 + Math.random() * 2.1) * unit,
      color: Math.random() < 0.45 ? '#ffb347' : Math.random() < 0.5 ? '#ff7a2e' : '#ffe08a',
    });
  }
  if (embers.length > 150) embers.splice(0, embers.length - 150);
}

function updateEmbers(dt) {
  spawnEmbers(dt);
  for (let i = embers.length - 1; i >= 0; i -= 1) {
    const ember = embers[i];
    ember.age += dt;
    if (ember.age >= ember.life) {
      embers.splice(i, 1);
      continue;
    }
    ember.x += (ember.vx + Math.sin(time * 5 + ember.y * 0.05) * 10) * dt;
    ember.y += ember.vy * dt;
    ember.vy -= 16 * dt;
  }
}

function drawEmbers() {
  for (const ember of embers) {
    const alpha = clamp(1 - ember.age / ember.life, 0, 1);
    ctx.fillStyle = rgba(ember.color, alpha * 0.85);
    ctx.beginPath();
    ctx.arc(ember.x, ember.y, ember.size * (0.5 + alpha * 0.5), 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawDragon() {
  const points = dragon.points;
  const n = points.length;
  const headR = 11.5 * unit;
  const head = points[0];
  const tail = points[n - 1];
  const neck = points[2];
  const angle = Math.atan2(head.y - neck.y, head.x - neck.x);
  const R = headR;

  // Warm halo: multiply keeps the paper light while tinting it like firelight.
  ctx.save();
  ctx.globalCompositeOperation = 'multiply';
  const hr = headR * 6.5;
  const halo = ctx.createRadialGradient(head.x, head.y, headR * 0.5, head.x, head.y, hr);
  halo.addColorStop(0, 'rgba(255,214,130,0.5)');
  halo.addColorStop(0.5, 'rgba(255,190,110,0.2)');
  halo.addColorStop(1, 'rgba(255,190,110,0)');
  ctx.fillStyle = halo;
  ctx.beginPath();
  ctx.arc(head.x, head.y, hr, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Spine frame: radii and both edges of a tapered ribbon.
  const radii = [];
  const left = [];
  const right = [];
  for (let i = 0; i < n; i += 1) {
    const prev = points[Math.max(0, i - 1)];
    const next = points[Math.min(n - 1, i + 1)];
    const dx = next.x - prev.x;
    const dy = next.y - prev.y;
    const len = Math.hypot(dx, dy) || 1;
    const nx = -dy / len;
    const ny = dx / len;
    const pulse = reduceMotion ? 1 : 0.88 + 0.12 * Math.sin(time * 8.5 - i * 0.5);
    const r = Math.max(0.8, bodyRadius(i, n, headR) * pulse);
    radii.push(r);
    left.push([points[i].x + nx * r, points[i].y + ny * r]);
    right.push([points[i].x - nx * r, points[i].y - ny * r]);
  }

  // One continuous serpent body, tail to head, filled with the fire gradient.
  ctx.beginPath();
  ctx.moveTo(left[0][0], left[0][1]);
  for (let i = 1; i < n; i += 1) ctx.lineTo(left[i][0], left[i][1]);
  for (let i = n - 1; i >= 0; i -= 1) ctx.lineTo(right[i][0], right[i][1]);
  ctx.closePath();
  const bodyFill = ctx.createLinearGradient(head.x, head.y, tail.x, tail.y);
  for (const stop of [0, 0.3, 0.6, 0.85, 1]) bodyFill.addColorStop(stop, bodyColor(stop));
  ctx.fillStyle = bodyFill;
  ctx.fill();
  ctx.strokeStyle = 'rgba(110, 32, 18, 0.28)';
  ctx.lineWidth = Math.max(1, unit * 1.1);
  ctx.stroke();

  // Flowing flame crest along the outer curve of the back, swept tailward.
  for (let i = 4; i < n - 3; i += 4) {
    const prev = points[i - 1];
    const next = points[i + 1];
    const dx = next.x - prev.x;
    const dy = next.y - prev.y;
    const len = Math.hypot(dx, dy) || 1;
    const tx = dx / len;
    const ty = dy / len;
    const a = points[Math.max(0, i - 2)];
    const b = points[i];
    const c = points[Math.min(n - 1, i + 2)];
    const cross = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
    const side = cross >= 0 ? -1 : 1;
    const nx = -ty * side;
    const ny = tx * side;
    const r = radii[i];
    const flick = reduceMotion ? 0.6 : 0.5 + 0.5 * Math.sin(time * 9 - i * 0.7);
    const baseX = points[i].x;
    const baseY = points[i].y;
    const bx1 = baseX - tx * r * 0.95 + nx * r * 0.2;
    const by1 = baseY - ty * r * 0.95 + ny * r * 0.2;
    const bx2 = baseX + tx * r * 0.95 + nx * r * 0.2;
    const by2 = baseY + ty * r * 0.95 + ny * r * 0.2;
    const tipX = baseX + nx * r * (1.55 + 1.0 * flick) + tx * r * (0.8 + 0.45 * flick);
    const tipY = baseY + ny * r * (1.55 + 1.0 * flick) + ty * r * (0.8 + 0.45 * flick);
    const ctrlX = baseX + nx * r * 1.05 - tx * r * 0.15;
    const ctrlY = baseY + ny * r * 1.05 - ty * r * 0.15;
    const backX = baseX + nx * r * 0.5 + tx * r * 0.45;
    const backY = baseY + ny * r * 0.5 + ty * r * 0.45;
    ctx.beginPath();
    ctx.moveTo(bx1, by1);
    ctx.quadraticCurveTo(ctrlX, ctrlY, tipX, tipY);
    ctx.quadraticCurveTo(backX, backY, bx2, by2);
    ctx.closePath();
    ctx.fillStyle = rgba(shadeHex(bodyColor(i / (n - 1)), 1.08), 0.72);
    ctx.fill();
  }

  // Soft sheen along the spine and a pale belly rim.
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = 'rgba(255, 228, 166, 0.26)';
  ctx.lineWidth = Math.max(1.2, headR * 0.26);
  ctx.beginPath();
  ctx.moveTo(points[2].x, points[2].y);
  for (let i = 3; i < n - 4; i += 1) ctx.lineTo(points[i].x, points[i].y);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(255, 214, 150, 0.32)';
  ctx.lineWidth = Math.max(1, unit * 1.6);
  ctx.beginPath();
  ctx.moveTo(right[2][0], right[2][1]);
  for (let i = 3; i < n - 2; i += 1) ctx.lineTo(right[i][0], right[i][1]);
  ctx.stroke();

  // Tail wisp curling off the last joint.
  const tailPrev = points[n - 3];
  const tlen = Math.hypot(tail.x - tailPrev.x, tail.y - tailPrev.y) || 1;
  const ttx = (tail.x - tailPrev.x) / tlen;
  const tty = (tail.y - tailPrev.y) / tlen;
  const tWave = reduceMotion ? 0.3 : Math.sin(time * 6) * 0.8;
  for (const [reach, width, alpha] of [[2.8, 1.8, 0.68], [2.1, 3.2, 0.3]]) {
    ctx.strokeStyle = rgba(bodyColor(0.92), alpha);
    ctx.lineWidth = width * unit;
    ctx.beginPath();
    ctx.moveTo(tail.x, tail.y);
    ctx.quadraticCurveTo(
      tail.x + ttx * R * reach * 0.55 - tty * R * (0.55 + tWave * 0.3),
      tail.y + tty * R * reach * 0.55 + ttx * R * (0.55 + tWave * 0.3),
      tail.x + ttx * R * reach - tty * R * (0.15 + tWave),
      tail.y + tty * R * reach + ttx * R * (0.15 + tWave),
    );
    ctx.stroke();
  }

  // Head, drawn in local coordinates with +x toward the snout.
  ctx.save();
  ctx.translate(head.x, head.y);
  ctx.rotate(angle);

  // Flame mane behind the skull.
  for (const s of [-1, 1]) {
    const flick = reduceMotion ? 0.6 : 0.55 + 0.45 * Math.sin(time * 9 + s * 1.4);
    ctx.beginPath();
    ctx.moveTo(-R * 0.45, s * R * 0.56);
    ctx.quadraticCurveTo(-R * 1.25, s * R * (0.95 + 0.5 * flick), -R * 2.05, s * R * (0.82 + 0.7 * flick));
    ctx.quadraticCurveTo(-R * 1.35, s * R * 0.72, -R * 0.7, s * R * 0.25);
    ctx.closePath();
    ctx.fillStyle = rgba(bodyColor(0.55), 0.78);
    ctx.fill();
  }

  // Antler horns sweeping back from the crown.
  ctx.lineCap = 'round';
  for (const s of [-1, 1]) {
    ctx.strokeStyle = '#8f2c1c';
    ctx.lineWidth = 2.4 * unit;
    ctx.beginPath();
    ctx.moveTo(-R * 0.22, s * R * 0.6);
    ctx.quadraticCurveTo(-R * 0.72, s * R * 1.35, -R * 1.62, s * R * 1.72);
    ctx.stroke();
    ctx.lineWidth = 1.7 * unit;
    ctx.beginPath();
    ctx.moveTo(-R * 0.68, s * R * 1.14);
    ctx.quadraticCurveTo(-R * 1.02, s * R * 1.46, -R * 0.92, s * R * 1.94);
    ctx.stroke();
  }

  // Skull and snout.
  ctx.beginPath();
  ctx.moveTo(-R * 1.05, -R * 0.9);
  ctx.bezierCurveTo(-R * 0.25, -R * 1.16, R * 0.55, -R * 0.92, R * 1.12, -R * 0.48);
  ctx.bezierCurveTo(R * 1.55, -R * 0.3, R * 1.95, -R * 0.12, R * 2.08, R * 0.02);
  ctx.bezierCurveTo(R * 1.9, R * 0.3, R * 1.3, R * 0.42, R * 0.86, R * 0.54);
  ctx.bezierCurveTo(R * 0.4, R * 0.86, -R * 0.38, R * 1.08, -R * 1.05, R * 0.9);
  ctx.bezierCurveTo(-R * 1.38, R * 0.54, -R * 1.38, -R * 0.54, -R * 1.05, -R * 0.9);
  ctx.closePath();
  const headFill = ctx.createLinearGradient(-R * 1.2, 0, R * 2, 0);
  headFill.addColorStop(0, '#c94622');
  headFill.addColorStop(0.55, '#f07a2e');
  headFill.addColorStop(1, '#ffc65c');
  ctx.fillStyle = headFill;
  ctx.fill();

  // Jaw line and brow ridges.
  ctx.strokeStyle = 'rgba(120, 34, 20, 0.5)';
  ctx.lineWidth = 1.4 * unit;
  ctx.beginPath();
  ctx.moveTo(R * 1.92, R * 0.08);
  ctx.quadraticCurveTo(R * 0.95, R * 0.38, -R * 0.42, R * 0.62);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(128, 38, 20, 0.42)';
  ctx.lineWidth = 1.2 * unit;
  for (const s of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(R * 0.2, s * R * 0.58);
    ctx.quadraticCurveTo(R * 0.62, s * R * 0.66, R * 0.98, s * R * 0.4);
    ctx.stroke();
  }

  // Bright eyes.
  for (const s of [-1, 1]) {
    ctx.save();
    ctx.translate(R * 0.62, s * R * 0.42);
    ctx.rotate(s * -0.2);
    ctx.fillStyle = '#fff7df';
    ctx.beginPath();
    ctx.ellipse(0, 0, R * 0.2, R * 0.12, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#3a140e';
    ctx.beginPath();
    ctx.arc(R * 0.06, 0, R * 0.075, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
    ctx.beginPath();
    ctx.arc(R * 0.085, -R * 0.03, R * 0.028, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Nostrils.
  ctx.fillStyle = 'rgba(92, 28, 18, 0.6)';
  for (const s of [-1, 1]) {
    ctx.beginPath();
    ctx.arc(R * 1.78, s * R * 0.11, R * 0.045, 0, Math.PI * 2);
    ctx.fill();
  }

  // Whiskers curling out ahead of the snout.
  ctx.strokeStyle = '#e26725';
  ctx.lineWidth = 1.6 * unit;
  for (const s of [-1, 1]) {
    const wave = reduceMotion ? 0.2 : Math.sin(time * 6.5 + s) * R * 0.38;
    ctx.beginPath();
    ctx.moveTo(R * 1.55, s * R * 0.22);
    ctx.bezierCurveTo(
      R * 2.4, s * (R * 0.5 + wave * 0.4),
      R * 2.8, s * (R * 1.05 + wave),
      R * 2.3, s * (R * 1.5 + wave),
    );
    ctx.stroke();
  }

  ctx.restore();
}

// ------------------------------------------------------------ frame loop

function render() {
  ctx.drawImage(paper, 0, 0, W, H);
  ctx.drawImage(paint, 0, 0, W, H);
  for (const bloom of blooms) paintBloom(ctx, bloom, bloomProgress(bloom.age, bloom.life));
  ctx.drawImage(ink, 0, 0, W, H);
  drawDragon();
  drawEmbers();
}

function frame(ts) {
  if (!running) return;
  const dt = lastTs ? Math.min(0.05, (ts - lastTs) / 1000) : 0.016;
  lastTs = ts;
  time += dt;
  resize();
  updateDragon(dt);
  updateEmbers(dt);
  updateBlooms(dt);
  render();
  raf = requestAnimationFrame(frame);
}

function startLoop() {
  if (running) return;
  running = true;
  lastTs = 0;
  raf = requestAnimationFrame(frame);
}

function stopLoop() {
  running = false;
  cancelAnimationFrame(raf);
}

resize();
render();
startLoop();
window.__huolong = {
  setPalette,
  clear: clearAll,
  undo: undoClear,
  summon,
  drawStroke,
  isReduced: () => reduceMotion,
  stats: () => ({
    ink: grid ? grid.count() : 0,
    active: blooms.length,
    baked,
    palette: paletteId,
    canUndo: Boolean(undo),
    dragon: { x: dragon.x, y: dragon.y, angle: dragon.angle },
  }),
};
host.ready();

document.addEventListener('visibilitychange', () => {
  if (document.hidden) stopLoop();
  else startLoop();
});
window.addEventListener('pagehide', stopLoop);
