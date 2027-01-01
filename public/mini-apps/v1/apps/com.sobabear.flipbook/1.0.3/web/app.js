import { createI18n, h, header, host, render, segments, toast } from './kit/kit.js';
import { openStore } from './kit/store.js';
import {
  BRUSH_MAX, BRUSH_MIN, DEFAULT_BRUSH, DEFAULT_FPS, FPS_OPTIONS, INK, MAX_FRAMES, ONION_ALPHA,
  PAGE_SIZE, PAPER, SHEET_CELL, SHEET_GAP, UNDO_LIMIT, addFrameState, clampIndex, cleanFps,
  cleanProject, frameAt, removeFrameState, sheetFilename, sheetLayout,
} from './flipbook.js';
import { deliverBlob } from './export.js';
import { STRINGS } from './strings.js';

const SAVE_AFTER = 500;
const THUMB = 112;

const t = createI18n(STRINGS);
document.documentElement.lang = t.locale;
document.title = t('title');

const store = await openStore({ schema: 1, keys: ['project'] });
const saved = cleanProject(await store.get('project'));

let fps = saved ? saved.fps : DEFAULT_FPS;
let onion = saved ? saved.onion : true;
let active = saved ? saved.active : 0;
let eraser = false;
let brush = DEFAULT_BRUSH;
let showHint = !saved;
let playing = false;
let playRaf = 0;
let playStart = 0;
let playIndex = -1;
let pointerId = null;
let lastPoint = null;
let saveTimer = 0;
let saving = Promise.resolve();
let sharing = false;
const undoStack = [];

function createFrame() {
  const canvas = document.createElement('canvas');
  canvas.width = PAGE_SIZE;
  canvas.height = PAGE_SIZE;
  return canvas;
}

function loadImage(src) {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

async function restoreFrames(list) {
  const restored = [];
  for (const src of list) {
    const canvas = createFrame();
    const img = await loadImage(src);
    if (img) canvas.getContext('2d').drawImage(img, 0, 0, PAGE_SIZE, PAGE_SIZE);
    restored.push(canvas);
  }
  return restored.length ? restored : [createFrame()];
}

const frames = saved ? await restoreFrames(saved.frames) : [createFrame()];
active = clampIndex(active, frames.length);

// ---------------------------------------------------------------- view canvas

const rootEl = document.getElementById('app');
const view = h('canvas', {
  id: 'page',
  class: 'page-canvas',
  width: PAGE_SIZE,
  height: PAGE_SIZE,
  role: 'img',
  'aria-label': t('canvasLabel'),
});
const vctx = view.getContext('2d');
const onionLayer = document.createElement('canvas');
onionLayer.width = PAGE_SIZE;
onionLayer.height = PAGE_SIZE;
const onionCtx = onionLayer.getContext('2d');
const ONION_TINT = '#4a76a8';

let hintNode = null;
let badgeNode = null;
let playBtn = null;
let onionBtn = null;
let eraserBtn = null;
let undoBtn = null;
let addBtn = null;
let clearBtn = null;
let startBtn = null;
let shareBtn = null;
let deleteBtn = null;
let sizeInput = null;
let stripNode = null;
let framesCountNode = null;
let fpsRowNode = null;

function composite(index, { layOnion = onion && !playing } = {}) {
  vctx.setTransform(1, 0, 0, 1, 0, 0);
  vctx.globalAlpha = 1;
  vctx.globalCompositeOperation = 'source-over';
  vctx.fillStyle = PAPER;
  vctx.fillRect(0, 0, PAGE_SIZE, PAGE_SIZE);
  if (layOnion && index > 0 && frames[index - 1]) {
    // Tint the previous page blue pencil so it reads apart from the ink frame.
    onionCtx.globalCompositeOperation = 'source-over';
    onionCtx.clearRect(0, 0, PAGE_SIZE, PAGE_SIZE);
    onionCtx.drawImage(frames[index - 1], 0, 0);
    onionCtx.globalCompositeOperation = 'source-in';
    onionCtx.fillStyle = ONION_TINT;
    onionCtx.fillRect(0, 0, PAGE_SIZE, PAGE_SIZE);
    onionCtx.globalCompositeOperation = 'source-over';
    vctx.globalAlpha = Math.min(0.42, ONION_ALPHA * 1.4);
    vctx.drawImage(onionLayer, 0, 0);
    vctx.globalAlpha = 1;
  }
  vctx.drawImage(frames[index], 0, 0);
}

// ---------------------------------------------------------------- drawing

function strokeSetup(ctx) {
  ctx.globalCompositeOperation = eraser ? 'destination-out' : 'source-over';
  ctx.strokeStyle = INK;
  ctx.fillStyle = INK;
  ctx.lineWidth = brush;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
}

function drawDot(point) {
  const ctx = frames[active].getContext('2d');
  ctx.save();
  strokeSetup(ctx);
  ctx.beginPath();
  ctx.arc(point.x, point.y, brush / 2, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawSegment(from, to) {
  const ctx = frames[active].getContext('2d');
  ctx.save();
  strokeSetup(ctx);
  ctx.beginPath();
  ctx.moveTo(from.x, from.y);
  ctx.lineTo(to.x, to.y);
  ctx.stroke();
  ctx.restore();
}

function pointFrom(event) {
  const rect = view.getBoundingClientRect();
  if (!rect.width || !rect.height) return { x: 0, y: 0 };
  return {
    x: ((event.clientX - rect.left) / rect.width) * PAGE_SIZE,
    y: ((event.clientY - rect.top) / rect.height) * PAGE_SIZE,
  };
}

function pushUndoSnapshot() {
  undoStack.push({ kind: 'frame', index: active, dataUrl: frames[active].toDataURL('image/png') });
  if (undoStack.length > UNDO_LIMIT) undoStack.shift();
  updateControls();
}

function pushProjectUndo() {
  undoStack.push({
    kind: 'project',
    index: active,
    frames: frames.map((frame) => frame.toDataURL('image/png')),
  });
  if (undoStack.length > UNDO_LIMIT) undoStack.shift();
  updateControls();
}

function hideHint() {
  if (!showHint) return;
  showHint = false;
  if (hintNode) hintNode.hidden = true;
}

view.addEventListener('pointerdown', (event) => {
  if (event.pointerType === 'mouse' && event.button !== 0) return;
  if (playing) {
    stopPlayback();
    event.preventDefault();
    return;
  }
  if (pointerId !== null) return;
  pointerId = event.pointerId;
  try {
    view.setPointerCapture(event.pointerId);
  } catch {
    // Pointer capture is best effort; moves still arrive while over the page.
  }
  pushUndoSnapshot();
  const point = pointFrom(event);
  lastPoint = point;
  drawDot(point);
  composite(active);
  hideHint();
  event.preventDefault();
});

view.addEventListener('pointermove', (event) => {
  if (event.pointerId !== pointerId) return;
  const point = pointFrom(event);
  if (lastPoint) drawSegment(lastPoint, point);
  else drawDot(point);
  lastPoint = point;
  composite(active);
  event.preventDefault();
});

function endStroke(event) {
  if (event.pointerId !== pointerId) return;
  pointerId = null;
  lastPoint = null;
  rebuildStrip();
  scheduleSave();
}

view.addEventListener('pointerup', endStroke);
view.addEventListener('pointercancel', endStroke);
view.addEventListener('lostpointercapture', endStroke);

// ---------------------------------------------------------------- playback

function playTick(now) {
  if (!playing) return;
  const index = frameAt(now - playStart, fps, frames.length);
  if (index !== playIndex) {
    playIndex = index;
    composite(index, { layOnion: false });
  }
  playRaf = requestAnimationFrame(playTick);
}

function togglePlay() {
  if (playing) {
    stopPlayback();
    return;
  }
  if (frames.length < 2) {
    toast(t('needFrames'));
    return;
  }
  if (pointerId !== null) return;
  playing = true;
  playStart = performance.now();
  playIndex = -1;
  hideHint();
  updateControls();
  playRaf = requestAnimationFrame(playTick);
}

function stopPlayback() {
  if (!playing) return;
  playing = false;
  cancelAnimationFrame(playRaf);
  playRaf = 0;
  playIndex = -1;
  composite(active);
  updateControls();
  scheduleSave();
}

// ---------------------------------------------------------------- saving

function scheduleSave() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(flushSave, SAVE_AFTER);
}

function flushSave() {
  clearTimeout(saveTimer);
  saveTimer = 0;
  const project = {
    version: 1,
    fps,
    onion,
    active,
    frames: frames.map((frame) => frame.toDataURL('image/png')),
    savedAt: Date.now(),
  };
  saving = saving.then(() => store.set('project', project)).catch(() => {});
}

// ---------------------------------------------------------------- controls

function updateBadge() {
  if (badgeNode) badgeNode.textContent = t('badge', { n: active + 1, total: frames.length });
}

function updateControls() {
  if (playBtn) {
    playBtn.textContent = playing ? t('stop') : t('play');
    playBtn.classList.toggle('playing', playing);
    playBtn.setAttribute('aria-pressed', playing ? 'true' : 'false');
  }
  if (onionBtn) onionBtn.setAttribute('aria-pressed', onion ? 'true' : 'false');
  if (eraserBtn) eraserBtn.setAttribute('aria-pressed', eraser ? 'true' : 'false');
  if (undoBtn) undoBtn.disabled = undoStack.length === 0;
  if (deleteBtn) deleteBtn.disabled = frames.length <= 1;
  if (sizeInput && Number(sizeInput.value) !== brush) sizeInput.value = String(brush);
}

function renderFpsRow() {
  if (!fpsRowNode) return;
  const row = segments(
    FPS_OPTIONS.map((n) => ({ id: String(n), label: t('fps', { n }) })),
    String(fps),
    (id) => setFps(Number(id)),
    t('speed'),
  );
  row.querySelectorAll('button').forEach((button, index) => {
    button.dataset.fps = String(FPS_OPTIONS[index]);
  });
  fpsRowNode.replaceChildren(row);
}

function setFps(value) {
  const next = cleanFps(value);
  if (next === fps) return;
  fps = next;
  if (playing) {
    playStart = performance.now();
    playIndex = -1;
  }
  renderFpsRow();
  scheduleSave();
}

function rebuildStrip() {
  if (!stripNode) return;
  const children = [];
  frames.forEach((frame, index) => {
    const thumb = h('canvas', {
      class: 'thumb-canvas',
      width: THUMB,
      height: THUMB,
      'aria-hidden': 'true',
    });
    const tx = thumb.getContext('2d');
    tx.fillStyle = PAPER;
    tx.fillRect(0, 0, THUMB, THUMB);
    tx.imageSmoothingEnabled = true;
    tx.imageSmoothingQuality = 'high';
    tx.drawImage(frame, 0, 0, THUMB, THUMB);
    children.push(
      h(
        'button',
        {
          type: 'button',
          class: `frame-thumb${index === active ? ' active' : ''}`,
          'data-frame': String(index),
          'aria-label': t('badge', { n: index + 1, total: frames.length }),
          'aria-current': index === active ? 'true' : 'false',
          onclick: () => selectFrame(index),
        },
        thumb,
      ),
    );
  });
  addBtn = h(
    'button',
    {
      type: 'button',
      class: 'frame-add',
      'data-action': 'add',
      'aria-label': t('addFrame'),
      disabled: frames.length >= MAX_FRAMES,
      onclick: addFrame,
    },
    h('span', { 'aria-hidden': 'true' }, '+'),
  );
  children.push(addBtn);
  stripNode.replaceChildren(...children);
  if (framesCountNode) framesCountNode.textContent = `${frames.length} / ${MAX_FRAMES}`;
  updateControls();
}

function selectFrame(index) {
  if (playing) stopPlayback();
  pointerId = null;
  lastPoint = null;
  active = clampIndex(index, frames.length);
  composite(active);
  updateBadge();
  rebuildStrip();
  scheduleSave();
}

function addFrame() {
  if (playing) stopPlayback();
  const next = addFrameState(active, frames.length);
  if (!next) {
    toast(t('full', { n: MAX_FRAMES }));
    return;
  }
  const copy = createFrame();
  copy.getContext('2d').drawImage(frames[active], 0, 0);
  frames.splice(next.index, 0, copy);
  active = next.index;
  undoStack.length = 0;
  composite(active);
  updateBadge();
  rebuildStrip();
  scheduleSave();
}

function clearFrame() {
  if (playing) stopPlayback();
  pushUndoSnapshot();
  const ctx = frames[active].getContext('2d');
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalCompositeOperation = 'source-over';
  ctx.clearRect(0, 0, PAGE_SIZE, PAGE_SIZE);
  ctx.restore();
  composite(active);
  rebuildStrip();
  scheduleSave();
  toast(t('cleared'));
}

function deleteFrame() {
  if (frames.length <= 1) return;
  if (playing) stopPlayback();
  pushProjectUndo();
  const next = removeFrameState(active, frames.length);
  frames.splice(clampIndex(active, frames.length), 1);
  active = next.index;
  composite(active);
  updateBadge();
  rebuildStrip();
  scheduleSave();
  toast(t('frameDeleted'));
}

function startOver() {
  if (playing) stopPlayback();
  pushProjectUndo();
  frames.length = 0;
  frames.push(createFrame());
  active = 0;
  showHint = true;
  if (hintNode) hintNode.hidden = false;
  composite(active);
  updateBadge();
  rebuildStrip();
  scheduleSave();
  toast(t('startedOver'));
}

async function undoLast() {
  const snap = undoStack.pop();
  if (!snap) {
    toast(t('undoEmpty'));
    updateControls();
    return;
  }
  if (playing) stopPlayback();
  if (snap.kind === 'project') {
    const restored = await restoreFrames(snap.frames);
    frames.length = 0;
    for (const frame of restored) frames.push(frame);
    active = clampIndex(typeof snap.index === 'number' ? snap.index : 0, frames.length);
    showHint = false;
    if (hintNode) hintNode.hidden = true;
  } else {
    const index = clampIndex(snap.index, frames.length);
    const img = await loadImage(snap.dataUrl);
    const ctx = frames[index].getContext('2d');
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = 'source-over';
    ctx.clearRect(0, 0, PAGE_SIZE, PAGE_SIZE);
    if (img) ctx.drawImage(img, 0, 0, PAGE_SIZE, PAGE_SIZE);
    ctx.restore();
    active = index;
  }
  composite(active);
  updateBadge();
  rebuildStrip();
  scheduleSave();
}

function toggleOnion() {
  onion = !onion;
  updateControls();
  if (!playing) composite(active);
  scheduleSave();
}

function toggleEraser() {
  eraser = !eraser;
  updateControls();
}

// ---------------------------------------------------------------- sprite sheet

function renderSheetBlob() {
  const layout = sheetLayout(frames.length, SHEET_CELL, SHEET_GAP);
  const sheet = document.createElement('canvas');
  sheet.width = layout.width;
  sheet.height = layout.height;
  const ctx = sheet.getContext('2d');
  ctx.fillStyle = '#f1ede4';
  ctx.fillRect(0, 0, layout.width, layout.height);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  for (const slot of layout.positions) {
    ctx.fillStyle = PAPER;
    ctx.fillRect(slot.x, slot.y, layout.cell, layout.cell);
    ctx.save();
    ctx.beginPath();
    ctx.rect(slot.x, slot.y, layout.cell, layout.cell);
    ctx.clip();
    ctx.drawImage(frames[slot.index], 0, 0, PAGE_SIZE, PAGE_SIZE, slot.x, slot.y, layout.cell, layout.cell);
    ctx.restore();
    ctx.strokeStyle = 'rgba(60, 50, 30, 0.16)';
    ctx.lineWidth = 2;
    ctx.strokeRect(slot.x + 1, slot.y + 1, layout.cell - 2, layout.cell - 2);
  }
  return new Promise((resolve) => {
    if (typeof sheet.toBlob !== 'function') {
      resolve(null);
      return;
    }
    sheet.toBlob((blob) => resolve(blob), 'image/png');
  });
}

async function shareSheet() {
  if (sharing) return;
  if (playing) stopPlayback();
  sharing = true;
  const label = t('share');
  if (shareBtn) {
    shareBtn.disabled = true;
    shareBtn.textContent = t('shareBusy');
  }
  try {
    const blob = await renderSheetBlob();
    if (!blob) throw new Error('no blob');
    await deliverBlob(blob, sheetFilename(), { share: true });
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

// ---------------------------------------------------------------- build

function build() {
  hintNode = h('div', { class: 'page-hint', hidden: !showHint }, t('hint'));
  badgeNode = h('div', { class: 'page-badge' });

  playBtn = h(
    'button',
    { type: 'button', class: 'mk-button play-btn', 'data-action': 'play', onclick: togglePlay },
    t('play'),
  );
  onionBtn = h(
    'button',
    { type: 'button', class: 'mk-button secondary toggle-btn', 'data-action': 'onion', onclick: toggleOnion },
    t('onion'),
  );
  eraserBtn = h(
    'button',
    { type: 'button', class: 'mk-button secondary toggle-btn', 'data-action': 'eraser', onclick: toggleEraser },
    t('eraser'),
  );
  undoBtn = h(
    'button',
    { type: 'button', class: 'mk-button secondary toggle-btn', 'data-action': 'undo', onclick: undoLast },
    t('undo'),
  );

  sizeInput = h('input', {
    id: 'fb-size',
    class: 'size-slider',
    type: 'range',
    min: BRUSH_MIN,
    max: BRUSH_MAX,
    step: 1,
    value: brush,
    oninput: (event) => {
      const value = Number(event.target.value);
      if (Number.isFinite(value)) brush = Math.min(BRUSH_MAX, Math.max(BRUSH_MIN, Math.round(value)));
    },
  });

  fpsRowNode = h('div', { class: 'fps-row' });
  framesCountNode = h('span', { class: 'frames-count' });
  clearBtn = h(
    'button',
    { type: 'button', class: 'text-button', 'data-action': 'clear', onclick: clearFrame },
    t('clear'),
  );
  startBtn = h(
    'button',
    { type: 'button', class: 'text-button', 'data-action': 'reset', onclick: startOver },
    t('startOver'),
  );
  stripNode = h('div', { class: 'frame-strip', role: 'group', 'aria-label': t('frames') });
  shareBtn = h(
    'button',
    { type: 'button', class: 'mk-button share-btn', 'data-action': 'share', onclick: shareSheet },
    t('share'),
  );
  deleteBtn = h(
    'button',
    { type: 'button', class: 'mk-button secondary delete-btn', 'data-action': 'delete', onclick: deleteFrame },
    t('delete'),
  );

  render(
    rootEl,
    header(t('title'), t('subtitle')),
    h('section', { class: 'page-card' }, h('div', { class: 'page-frame' }, view, badgeNode, hintNode)),
    h(
      'section',
      { class: 'controls-card' },
      h('div', { class: 'play-row' }, playBtn, onionBtn, eraserBtn, undoBtn),
      h(
        'div',
        { class: 'size-row' },
        h('label', { class: 'row-label', for: 'fb-size' }, t('brush')),
        sizeInput,
      ),
      h('div', { class: 'speed-row' }, h('span', { class: 'row-label' }, t('speed')), fpsRowNode),
      h(
        'div',
        { class: 'frames-head' },
        h('span', { class: 'row-label' }, t('frames'), ' ', framesCountNode),
        h('span', { class: 'frame-tools' }, clearBtn, startBtn),
      ),
      stripNode,
      h('div', { class: 'bottom-row' }, shareBtn, deleteBtn),
      h('p', { class: 'footnote' }, t('footnote')),
    ),
  );

  renderFpsRow();
  updateBadge();
  rebuildStrip();
  composite(active);
  updateControls();
}

// ---------------------------------------------------------------- lifecycle

document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    stopPlayback();
    flushSave();
  }
});

const nativeBridge = window.SnapnoteMiniApp;
if (nativeBridge?.on) {
  nativeBridge.on('pause', () => {
    stopPlayback();
    pointerId = null;
    lastPoint = null;
    flushSave();
  });
}

build();
host.ready();
