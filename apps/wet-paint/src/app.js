import { createI18n, h, header, host, render, toast } from './kit/kit.js';
import { openStore } from './kit/store.js';
import { PAPER_CSS, PIGMENTS } from './pigment.js';
import {
  BRUSH_MAX, BRUSH_MIN, SIM_H, SIM_W, cleanSettings, clearSheet, createState, decodeState,
  dryAll, encodeState, isActive, render as renderSheet, restore, snapshot, stamp, step,
} from './sim.js';
import { deliverBlob, postcardFilename } from './export.js';
import { STRINGS } from './strings.js';

const VIEW_W = 720;
const VIEW_H = 960;
const TICK = 1 / 60;
const UNDO_LIMIT = 4;
const SAVE_AFTER = 400;
const POSTCARD_W = 1080;
const POSTCARD_H = 1440;
const POSTCARD_MARGIN = 48;

const t = createI18n(STRINGS);
document.documentElement.lang = t.locale;
document.title = t('title');

const store = await openStore({ schema: 1, keys: ['painting', 'settings'] });
let settings = cleanSettings(await store.get('settings'));
const savedBytes = await store.get('painting');
let state = createState();
let hasSavedSheet = false;
if (savedBytes instanceof Uint8Array) {
  const decoded = decodeState(savedBytes);
  if (decoded) {
    state = decoded;
    hasSavedSheet = true;
  }
}

const undoStack = [];
let showHint = !hasSavedSheet;
let pointerId = null;
let lastStamp = null;
let raf = 0;
let lastTs = 0;
let acc = 0;
let simActive = isActive(state);
let saveTimer = 0;
let saving = Promise.resolve();
let sharing = false;

// ---------------------------------------------------------------- canvases

const rootEl = document.getElementById('app');
const canvas = h('canvas', {
  id: 'paper',
  class: 'paper-canvas',
  width: VIEW_W,
  height: VIEW_H,
  role: 'img',
  'aria-label': t('canvasLabel'),
});
const vctx = canvas.getContext('2d');

const sheetCanvas = document.createElement('canvas');
sheetCanvas.width = SIM_W;
sheetCanvas.height = SIM_H;
const sheetCtx = sheetCanvas.getContext('2d');
const sheetFrame = sheetCtx.createImageData(SIM_W, SIM_H);

let paperOverlay = null;

/** Speckle, soft fibres and slow paper mottling so the sheet reads as cotton paper. */
function makePaperOverlay(w, h, seed = 97531) {
  const layer = document.createElement('canvas');
  layer.width = w;
  layer.height = h;
  const ctx = layer.getContext('2d');
  const image = ctx.createImageData(w, h);
  const data = image.data;
  let s = seed >>> 0;
  const rnd = () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
  // Low-frequency absorbency map, sampled bilinearly: uneven pulp gives the
  // sheet a soft warm blotchiness behind the speckle.
  const cell = 22;
  const gw = Math.ceil(w / cell) + 2;
  const gh = Math.ceil(h / cell) + 2;
  const grid = new Float32Array(gw * gh);
  for (let i = 0; i < grid.length; i += 1) grid[i] = rnd();
  const mottle = (x, y) => {
    const gx = x / cell;
    const gy = y / cell;
    const xi = Math.floor(gx);
    const yi = Math.floor(gy);
    const fx = gx - xi;
    const fy = gy - yi;
    const a = grid[yi * gw + xi];
    const b = grid[yi * gw + xi + 1];
    const c = grid[(yi + 1) * gw + xi];
    const d = grid[(yi + 1) * gw + xi + 1];
    return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
  };
  const pixels = w * h;
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const i = y * w + x;
      const n = rnd();
      const alpha = (n < 0.07 ? 10 + rnd() * 16 : rnd() * 5) + mottle(x, y) * 7;
      const o = i * 4;
      data[o] = 104;
      data[o + 1] = 84;
      data[o + 2] = 58;
      data[o + 3] = alpha;
    }
  }
  ctx.putImageData(image, 0, 0);
  ctx.lineCap = 'round';
  const fibers = Math.round((w * h) / 7000);
  for (let k = 0; k < fibers; k += 1) {
    const x = rnd() * w;
    const y = rnd() * h;
    const len = 8 + rnd() * 28;
    const angle = rnd() * Math.PI;
    ctx.strokeStyle = `rgba(122, 100, 70, ${(0.05 + rnd() * 0.06).toFixed(3)})`;
    ctx.lineWidth = 0.6 + rnd() * 0.9;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.quadraticCurveTo(
      x + Math.cos(angle) * len * 0.5 + (rnd() - 0.5) * 6,
      y + Math.sin(angle) * len * 0.5 + (rnd() - 0.5) * 6,
      x + Math.cos(angle) * len,
      y + Math.sin(angle) * len,
    );
    ctx.stroke();
  }
  return layer;
}

function paintSheet() {
  renderSheet(state, sheetFrame.data);
  sheetCtx.putImageData(sheetFrame, 0, 0);
}

function drawView() {
  if (!paperOverlay) paperOverlay = makePaperOverlay(VIEW_W, VIEW_H);
  vctx.imageSmoothingEnabled = true;
  vctx.imageSmoothingQuality = 'high';
  vctx.fillStyle = PAPER_CSS;
  vctx.fillRect(0, 0, VIEW_W, VIEW_H);
  vctx.drawImage(sheetCanvas, 0, 0, VIEW_W, VIEW_H);
  vctx.drawImage(paperOverlay, 0, 0);
  // Soft turn of the sheet edge: very light, just enough to seat the paper.
  const shade = vctx.createRadialGradient(
    VIEW_W * 0.5, VIEW_H * 0.46, VIEW_W * 0.42,
    VIEW_W * 0.5, VIEW_H * 0.46, VIEW_H * 0.78,
  );
  shade.addColorStop(0, 'rgba(80, 58, 30, 0)');
  shade.addColorStop(1, 'rgba(80, 58, 30, 0.09)');
  vctx.fillStyle = shade;
  vctx.fillRect(0, 0, VIEW_W, VIEW_H);
}

function redraw() {
  paintSheet();
  drawView();
}

// ---------------------------------------------------------------- simulation loop

function wake() {
  if (!raf) {
    lastTs = 0;
    raf = requestAnimationFrame(tick);
  }
}

function tick(ts) {
  raf = 0;
  if (lastTs === 0) lastTs = ts;
  const dt = Math.min(0.05, Math.max(0, (ts - lastTs) / 1000));
  lastTs = ts;
  if (simActive) {
    acc += dt;
    let guard = 0;
    while (acc >= TICK && guard < 4) {
      simActive = step(state);
      acc -= TICK;
      guard += 1;
      if (!simActive) break;
    }
    if (acc > TICK * 4) acc = 0;
  }
  paintSheet();
  drawView();
  if (simActive || pointerId !== null) {
    raf = requestAnimationFrame(tick);
  } else {
    lastTs = 0;
    acc = 0;
    scheduleSave();
  }
}

// ---------------------------------------------------------------- saving

function scheduleSave() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(flushSave, SAVE_AFTER);
}

function flushSave() {
  clearTimeout(saveTimer);
  saveTimer = 0;
  const bytes = encodeState(state);
  saving = saving.then(() => store.set('painting', bytes)).catch(() => {});
}

function saveSettings() {
  store.set('settings', { ...settings }).catch(() => {});
}

function pushUndo(snap) {
  undoStack.push(snap || snapshot(state));
  if (undoStack.length > UNDO_LIMIT) undoStack.shift();
  updateControls();
}

// ---------------------------------------------------------------- painting input

function toCell(clientX, clientY) {
  const rect = canvas.getBoundingClientRect();
  if (!rect.width || !rect.height) return { x: 0, y: 0 };
  return {
    x: ((clientX - rect.left) / rect.width) * SIM_W,
    y: ((clientY - rect.top) / rect.height) * SIM_H,
  };
}

function stampAt(x, y) {
  const water = settings.tool === 'water';
  stamp(state, {
    x,
    y,
    radius: settings.brush,
    pigment: water ? -1 : settings.pigment,
    amount: water ? 0 : 0.5,
    water: water ? 0.22 : 0.15,
  });
  simActive = true;
}

function strokeTo(x, y) {
  if (!lastStamp) {
    stampAt(x, y);
    lastStamp = { x, y };
    return;
  }
  const dx = x - lastStamp.x;
  const dy = y - lastStamp.y;
  const dist = Math.hypot(dx, dy);
  const spacing = Math.max(1.2, settings.brush * 0.32);
  if (dist < spacing) return;
  const count = Math.min(48, Math.floor(dist / spacing));
  for (let k = 1; k <= count; k += 1) {
    const at = (k * spacing) / dist;
    stampAt(lastStamp.x + dx * at, lastStamp.y + dy * at);
  }
  const advance = (count * spacing) / dist;
  lastStamp = { x: lastStamp.x + dx * advance, y: lastStamp.y + dy * advance };
}

function hideHint() {
  if (!showHint) return;
  showHint = false;
  if (hintNode) hintNode.hidden = true;
}

canvas.addEventListener('pointerdown', (event) => {
  if (pointerId !== null) return;
  if (event.pointerType === 'mouse' && event.button !== 0) return;
  pointerId = event.pointerId;
  try {
    canvas.setPointerCapture(event.pointerId);
  } catch {
    // Pointer capture is best effort; moves still arrive while over the canvas.
  }
  pushUndo(snapshot(state));
  lastStamp = null;
  const point = toCell(event.clientX, event.clientY);
  strokeTo(point.x, point.y);
  hideHint();
  wake();
  event.preventDefault();
});

canvas.addEventListener('pointermove', (event) => {
  if (event.pointerId !== pointerId) return;
  const point = toCell(event.clientX, event.clientY);
  strokeTo(point.x, point.y);
  wake();
  event.preventDefault();
});

function endStroke(event) {
  if (event.pointerId !== pointerId) return;
  pointerId = null;
  lastStamp = null;
  wake();
}

canvas.addEventListener('pointerup', endStroke);
canvas.addEventListener('pointercancel', endStroke);
canvas.addEventListener('lostpointercapture', endStroke);

// ---------------------------------------------------------------- postcard

function renderPostcard() {
  const card = document.createElement('canvas');
  card.width = POSTCARD_W;
  card.height = POSTCARD_H;
  const ctx = card.getContext('2d');
  const innerW = POSTCARD_W - POSTCARD_MARGIN * 2;
  const innerH = POSTCARD_H - POSTCARD_MARGIN * 2;
  ctx.fillStyle = '#fbf8f2';
  ctx.fillRect(0, 0, POSTCARD_W, POSTCARD_H);
  ctx.fillStyle = 'rgba(74, 58, 36, 0.10)';
  ctx.fillRect(POSTCARD_MARGIN + 2, POSTCARD_MARGIN + 4, innerW, innerH);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(sheetCanvas, 0, 0, SIM_W, SIM_H, POSTCARD_MARGIN, POSTCARD_MARGIN, innerW, innerH);
  // Grain is built at half size and scaled up: softer tooth, and the PNG stays small.
  const grain = makePaperOverlay(Math.ceil(innerW / 2), Math.ceil(innerH / 2), 24680);
  ctx.save();
  ctx.beginPath();
  ctx.rect(POSTCARD_MARGIN, POSTCARD_MARGIN, innerW, innerH);
  ctx.clip();
  ctx.drawImage(grain, POSTCARD_MARGIN, POSTCARD_MARGIN, innerW, innerH);
  ctx.restore();
  return new Promise((resolve) => {
    if (typeof card.toBlob !== 'function') {
      resolve(null);
      return;
    }
    // JPEG at high quality keeps the postcard around a tenth of a megabyte,
    // where the paper grain makes a PNG several megabytes.
    card.toBlob((blob) => resolve(blob), 'image/jpeg', 0.93);
  });
}

// ---------------------------------------------------------------- controls

let hintNode = null;
let waterButton = null;
let sizeInput = null;
let undoBtn = null;
let shareBtn = null;
const swatches = [];

function updateControls() {
  swatches.forEach(({ button, index }) => {
    const selected = settings.tool === 'paint' && settings.pigment === index;
    button.setAttribute('aria-pressed', selected ? 'true' : 'false');
  });
  if (waterButton) waterButton.setAttribute('aria-pressed', settings.tool === 'water' ? 'true' : 'false');
  if (undoBtn) undoBtn.disabled = undoStack.length === 0;
  if (sizeInput && Number(sizeInput.value) !== settings.brush) sizeInput.value = String(settings.brush);
}

function choosePigment(index) {
  settings = { ...settings, tool: 'paint', pigment: index };
  saveSettings();
  updateControls();
}

function chooseWater() {
  settings = { ...settings, tool: settings.tool === 'water' ? 'paint' : 'water' };
  saveSettings();
  updateControls();
}

function undoLast() {
  const snap = undoStack.pop();
  if (!snap) {
    toast(t('undoEmpty'));
    updateControls();
    return;
  }
  restore(state, snap);
  simActive = isActive(state);
  updateControls();
  if (simActive) wake();
  else {
    redraw();
    scheduleSave();
  }
}

function drySheet() {
  dryAll(state);
  simActive = false;
  acc = 0;
  redraw();
  scheduleSave();
  toast(t('dried'));
}

function clearPage() {
  pushUndo(snapshot(state));
  clearSheet(state);
  simActive = false;
  acc = 0;
  redraw();
  scheduleSave();
  toast(t('cleared'));
}

async function sharePostcard() {
  if (sharing) return;
  sharing = true;
  const label = t('share');
  if (shareBtn) {
    shareBtn.disabled = true;
    shareBtn.textContent = t('shareBusy');
  }
  try {
    paintSheet();
    const blob = await renderPostcard();
    if (!blob) throw new Error('no blob');
    await deliverBlob(blob, postcardFilename(), { share: true });
  } catch {
    toast(t('shareFailed'));
  } finally {
    sharing = false;
    if (shareBtn) {
      shareBtn.disabled = false;
      shareBtn.textContent = label;
    }
  }
}

function build() {
  const paletteButtons = PIGMENTS.map((pigment, index) => {
    const button = h('button', {
      type: 'button',
      class: 'swatch',
      'data-pigment': pigment.id,
      'aria-label': t(pigment.nameKey),
      'aria-pressed': 'false',
      style: `--sw:${pigment.swatch}`,
      onclick: () => choosePigment(index),
    });
    swatches.push({ button, index });
    return button;
  });

  waterButton = h(
    'button',
    {
      type: 'button',
      class: 'swatch water',
      'data-tool': 'water',
      'aria-label': t('water'),
      'aria-pressed': 'false',
      onclick: chooseWater,
    },
    h('span', { class: 'drop', 'aria-hidden': 'true' }),
  );

  hintNode = h('div', { class: 'paper-hint', hidden: !showHint }, t('hint'));

  sizeInput = h('input', {
    id: 'wp-size',
    class: 'size-slider',
    type: 'range',
    min: BRUSH_MIN,
    max: BRUSH_MAX,
    step: 1,
    value: settings.brush,
    oninput: (event) => {
      const value = Number(event.target.value);
      if (Number.isFinite(value)) settings = { ...settings, brush: value };
    },
    onchange: () => {
      settings = cleanSettings(settings);
      saveSettings();
      updateControls();
    },
  });

  undoBtn = h(
    'button',
    { type: 'button', class: 'mk-button secondary tool-button', 'data-action': 'undo', onclick: undoLast },
    t('undo'),
  );
  const dryBtn = h(
    'button',
    { type: 'button', class: 'mk-button secondary tool-button', 'data-action': 'dry', onclick: drySheet },
    t('dry'),
  );
  const clearBtn = h(
    'button',
    { type: 'button', class: 'mk-button secondary tool-button', 'data-action': 'clear', onclick: clearPage },
    t('clear'),
  );
  shareBtn = h(
    'button',
    { type: 'button', class: 'mk-button block share-button', 'data-action': 'share', onclick: sharePostcard },
    t('share'),
  );

  render(
    rootEl,
    header(t('title'), t('subtitle')),
    h('section', { class: 'paper-card' }, h('div', { class: 'paper-frame' }, canvas, hintNode)),
    h(
      'section',
      { class: 'tool-card' },
      h(
        'div',
        { class: 'palette-row', role: 'group', 'aria-label': t('palette') },
        paletteButtons,
        waterButton,
      ),
      h(
        'div',
        { class: 'size-row' },
        h('label', { class: 'size-label', for: 'wp-size' }, t('brushSize')),
        sizeInput,
      ),
      h('div', { class: 'action-row' }, undoBtn, dryBtn, clearBtn),
      shareBtn,
      h('p', { class: 'footnote' }, t('footnote')),
    ),
  );
  updateControls();
}

// ---------------------------------------------------------------- lifecycle

document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    flushSave();
  } else if (isActive(state)) {
    simActive = true;
    wake();
  }
});

const nativeBridge = window.SnapnoteMiniApp;
if (nativeBridge?.on) {
  nativeBridge.on('pause', () => {
    pointerId = null;
    lastStamp = null;
    flushSave();
  });
}

build();
paintSheet();
drawView();
host.ready();
if (simActive) wake();
