import { createI18n, h, host } from './kit/kit.js';
import { openStore } from './kit/store.js';
import { STRINGS } from './strings.js';
import {
  BACKGROUNDS,
  BUILTIN_PRESETS,
  DEFAULT_SETTINGS,
  LIMITS,
  MAX_CUSTOM_PRESETS,
  MODE_IDS,
  QUALITY_IDS,
  SYMMETRY_IDS,
  clamp,
  colorAt,
  companionColor,
  isHexColor,
  isLightColor,
  lookSnapshot,
  paletteGradient,
  presetPreview,
  qualityProfile,
  randomLook,
  seedSplats,
  shiftPalette,
  swatchGradient,
} from './presets.js';
import {
  STORE_KEYS,
  activeWorldLabel,
  isKnownName,
  makeCustomPreset,
  nextCustomId,
  sanitizeCustomPresets,
  sanitizeSettings,
  seedForSettings,
  settingsFromPreset,
  settingsWithLook,
} from './settings.js';
import {
  INITIAL_LIFECYCLE,
  chooseRenderer,
  reduceLifecycle,
  shouldAnimate,
} from './lifecycle.js';
import { ambientEmitters, autoInterval, burstSplats, flowEmitters, mirrorSplats } from './modes.js';
import { attachPointerInput, beginPointer, createPointer, endPointer, MAX_POINTERS, movePointer } from './input.js';
import { createFluidSimulation } from './simulation.js';
import { createCanvasFallback } from './fallback.js';
import {
  canShareFiles,
  captureFilename,
  downloadPng,
  sharePng,
} from './capture.js';

// MARK: - Boot

const t = createI18n(STRINGS);
document.documentElement.lang = t.locale;
document.title = t('title');

const root = document.getElementById('app');
const storeReady = openStore({ schema: 1, keys: STORE_KEYS }).catch(() => null);

const state = {
  settings: sanitizeSettings(DEFAULT_SETTINGS),
  customPresets: [],
  onboardingDone: false,
  onboardingTouched: false,
  uiHidden: false,
  editWorlds: false,
  qualityDropped: false,
};

const refs = {};
const pointers = new Map();
let engine = null;
let engineKind = 'webgl';
let engineCanvas = null;
let detachInput = null;
let lifecycle = { ...INITIAL_LIFECYCLE };
let raf = 0;
let lastFrame = 0;
let hostReady = false;
let paintSerial = 0;
let autoClock = 0;
let degradeSteps = 0;
let perf = { frames: 0, total: 0, start: 0, slowWindows: 0, warmup: 120 };
let sheetKind = null;
let captureState = null;
let restoreTimer = 0;
let onboardingTimer = 0;
let onboardingIndex = 0;
let saveTimer = 0;
let settingsPending = false;
let saveChain = Promise.resolve();
let lastTrigger = null;
let frameErrors = 0;

// MARK: - Small helpers

function formatPercent(value, min, max) {
  return `${Math.round(((value - min) / (max - min)) * 100)}%`;
}

function formatMultiplier(value) {
  return `${Number(value).toFixed(1)}×`;
}

function currentWorldName() {
  const label = activeWorldLabel(state.settings, state.customPresets);
  if (label.kind === 'surprise') return t('worlds.surprise');
  if (label.kind === 'unsaved') return t('worlds.unsaved');
  if (label.preset && label.preset.custom) return label.preset.name;
  if (label.preset) return t(`world.${label.preset.id}`);
  return t('worlds.unsaved');
}

function currentModeName() {
  return t(`mode.${state.settings.mode}`);
}

function lightLook() {
  return isLightColor(state.settings.background);
}

function isPaused() {
  return lifecycle.paused;
}

function isUiBlocked() {
  return Boolean(sheetKind) || (refs.saveDialog && refs.saveDialog.open);
}

function announce(text) {
  if (!refs.live) return;
  refs.live.textContent = '';
  window.setTimeout(() => {
    if (refs.live) refs.live.textContent = text;
  }, 30);
}

let toastNode = null;
let toastTimer = 0;

/** A toast that also works above an open dialog (top layer). */
function notify(message) {
  window.clearTimeout(toastTimer);
  if (toastNode) toastNode.remove();
  const node = h('div', { class: 'fp-toast', role: 'status', 'aria-live': 'polite' }, message);
  const hostNode =
    refs.saveDialog && refs.saveDialog.open
      ? refs.saveDialog
      : refs.sheet && refs.sheet.open
        ? refs.sheet
        : document.body;
  hostNode.append(node);
  toastNode = node;
  toastTimer = window.setTimeout(() => {
    node.remove();
    if (toastNode === node) toastNode = null;
  }, 2200);
}

function saveKey(key, value) {
  saveChain = saveChain
    .then(async () => {
      const store = await storeReady;
      if (store) await store.set(key, value);
    })
    .catch(() => {});
  return saveChain;
}

function queueSettingsSave(immediate = false) {
  window.clearTimeout(saveTimer);
  settingsPending = true;
  const write = () => {
    settingsPending = false;
    saveKey('settings', sanitizeSettings(state.settings, { customPresets: state.customPresets }));
  };
  if (immediate) write();
  else saveTimer = window.setTimeout(write, 320);
}

/** Write a debounced preference before the app is backgrounded or closed. */
function flushSettingsSave() {
  if (!settingsPending) return;
  window.clearTimeout(saveTimer);
  settingsPending = false;
  saveKey('settings', sanitizeSettings(state.settings, { customPresets: state.customPresets }));
}

function queuePresetsSave() {
  saveKey('customPresets', state.customPresets);
}

// MARK: - Theme and chrome

function refreshTheme() {
  const palette = state.settings.palette;
  const light = lightLook();
  root.dataset.surface = light ? 'light' : 'dark';
  const style = root.style;
  style.setProperty('--fp-accent-a', palette[0] || '#34f5c5');
  style.setProperty('--fp-accent-b', palette[1] || palette[0] || '#38bdf8');
  style.setProperty('--fp-accent-c', palette[2] || palette[1] || palette[0] || '#8b5cf6');
  style.setProperty('--fp-surface-bg', state.settings.background);
  document.documentElement.style.colorScheme = light ? 'light' : 'dark';
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', state.settings.background);
  if (refs.orb) refs.orb.style.background = swatchGradient(palette);
  if (refs.sheetPanel) refs.sheetPanel.style.setProperty('--fp-sheet-glow', paletteGradient(palette, 90));
}

function refreshChrome() {
  if (refs.worldName) refs.worldName.textContent = currentWorldName();
  if (refs.worldPill) {
    refs.worldPill.setAttribute('aria-label', t('ui.currentWorld', { name: currentWorldName() }));
    refs.worldPill.title = t('ui.openWorlds');
  }
  if (refs.pauseButton) {
    const paused = isPaused();
    refs.pauseButton.replaceChildren(icon(paused ? 'play' : 'pause'));
    refs.pauseButton.setAttribute('aria-label', paused ? t('ui.resume') : t('ui.pause'));
    refs.pauseButton.title = paused ? t('ui.resume') : t('ui.pause');
    refs.pauseButton.classList.toggle('is-active', paused);
  }
  if (root.classList) {
    root.classList.toggle('is-paused', isPaused());
    root.classList.toggle('is-ui-hidden', state.uiHidden);
  }
  if (refs.pausedChip) refs.pausedChip.hidden = !isPaused() || state.uiHidden;
  if (refs.restoreButton) {
    refs.restoreButton.hidden = !state.uiHidden;
    refs.restoreButton.setAttribute('aria-label', t('ui.show'));
    refs.restoreButton.title = t('ui.show');
  }
  if (refs.chrome) refs.chrome.inert = state.uiHidden;
  refreshTheme();
}

function setUiHidden(hidden) {
  if (state.uiHidden === hidden) return;
  if (hidden && sheetKind) closeSheet();
  state.uiHidden = hidden;
  refreshChrome();
  requestAnimationFrame(() => {
    if (hidden) refs.restoreButton?.focus({ preventScroll: true });
    else refs.worldPill?.focus({ preventScroll: true });
  });
  announce(hidden ? t('live.uiHidden') : t('live.uiShown'));
}

// MARK: - Engine

function renderQuality() {
  const dpr = window.devicePixelRatio || 1;
  const pixels = Math.max(1, window.innerWidth) * Math.max(1, window.innerHeight) * dpr * dpr;
  return qualityProfile(state.settings.quality, degradeSteps, pixels);
}

function engineConfig() {
  return {
    ...lookSnapshot(state.settings),
    quality: renderQuality(),
  };
}

function applyEngineConfig() {
  if (!engine) return;
  try {
    engine.setConfig(engineConfig());
    if (isPaused()) {
      engine.syncBackground?.(false);
      renderOnce();
    }
  } catch {
    mountEngine({ fallback: true });
  }
}

function renderOnce() {
  if (!engine) return;
  try {
    engine.resizeIfNeeded();
    engine.render();
  } catch {
    // A lost context is handled by its own event.
  }
}

function reseed() {
  if (!engine) return;
  const style = seedForSettings(state.settings, state.customPresets);
  const splats = seedSplats(style, state.settings.palette.length, Math.random);
  const time = performance.now() / 1000;
  for (const splat of splats) {
    const color = paintColor(splat.colorIndex * 0.71 + 0.2, time, splat.strength);
    engine.splat(splat.x, splat.y, splat.vx * state.settings.force, splat.vy * state.settings.force, color, {
      radius: state.settings.brush * splat.radius,
      strength: 1,
    });
  }
  autoClock = 0;
}

function mountEngine({ fallback = false, reason = '' } = {}) {
  stopLoop();
  if (detachInput) {
    detachInput();
    detachInput = null;
  }
  if (engine) {
    try {
      engine.dispose();
    } catch {
      // Already gone.
    }
    engine = null;
  }
  if (engineCanvas) engineCanvas.remove();
  frameErrors = 0;

  const canvas = h('canvas', {
    class: 'fp-canvas',
    id: 'fp-canvas',
    role: 'img',
    'aria-label': t('ui.canvasLabel'),
  });
  canvas.tabIndex = 0;
  refs.stage.append(canvas);

  let created = null;
  if (!fallback) {
    try {
      created = createFluidSimulation(canvas, engineConfig(), {
        onContextLost: handleContextLost,
        onContextRestored: handleContextRestored,
        onContextRestoreFailed: handleContextRestoreFailed,
      });
      engineKind = created.kind;
    } catch {
      created = null;
    }
  }

  if (!created) {
    if (!fallback) {
      canvas.remove();
      const fallbackCanvas = h('canvas', {
        class: 'fp-canvas',
        id: 'fp-canvas',
        role: 'img',
        'aria-label': t('ui.canvasLabel'),
      });
      fallbackCanvas.tabIndex = 0;
      refs.stage.append(fallbackCanvas);
      try {
        created = createCanvasFallback(fallbackCanvas, engineConfig());
        engineKind = 'canvas2d';
        engineCanvas = fallbackCanvas;
      } catch {
        fallbackCanvas.remove();
        engineCanvas = null;
        showFatal();
        return;
      }
    } else {
      try {
        created = createCanvasFallback(canvas, engineConfig());
        engineKind = 'canvas2d';
        engineCanvas = canvas;
      } catch {
        canvas.remove();
        engineCanvas = null;
        showFatal();
        return;
      }
    }
  } else {
    engineCanvas = canvas;
  }

  engine = created;
  engineKind = chooseRenderer({
    webgl2: created.kind === 'webgl2',
    webgl1: created.kind === 'webgl1',
  });
  lifecycle = reduceLifecycle(lifecycle, 'context-restored');
  hideNotice();

  detachInput = attachPointerInput(engineCanvas, {
    onStart: handlePointerStart,
    onMove: handlePointerMove,
    onEnd: handlePointerEnd,
  });

  try {
    engine.resizeIfNeeded();
  } catch {
    // It will retry on the next frame.
  }
  reseed();
  renderOnce();
  updateEngineNote();
  if (reason === 'restore') {
    notify(t('toast.fallback'));
  }
  startLoop();
}

function showFatal() {
  stopLoop();
  if (refs.fatal) refs.fatal.hidden = false;
  if (refs.chrome) refs.chrome.hidden = true;
  hostReadyNow();
}

function updateEngineNote() {
  if (refs.liteNote) refs.liteNote.hidden = engineKind !== 'canvas2d';
}
// MARK: - Lifecycle

function startLoop() {
  lifecycle = reduceLifecycle(lifecycle, 'start');
  lastFrame = 0;
  perf = { frames: 0, total: 0, start: 0, slowWindows: 0, warmup: 120 };
  scheduleLoop();
}

function stopLoop() {
  lifecycle = reduceLifecycle(lifecycle, 'stop');
  cancelLoop();
}

function cancelLoop() {
  if (raf) cancelAnimationFrame(raf);
  raf = 0;
}

function scheduleLoop() {
  if (raf || !engine || !shouldAnimate(lifecycle)) return;
  raf = requestAnimationFrame(frame);
}

function frame(now) {
  raf = 0;
  if (!engine || !shouldAnimate(lifecycle)) return;
  const elapsed = lastFrame ? Math.min(0.25, (now - lastFrame) / 1000) : 1 / 60;
  lastFrame = now;
  try {
    engine.resizeIfNeeded();
    emitAuto(elapsed, now);
    paintPointers(now);
    engine.step(elapsed);
    engine.render();
    frameErrors = 0;
    hostReadyNow();
    measurePerformance(elapsed * 1000);
  } catch {
    frameErrors += 1;
    if (frameErrors >= 4) {
      frameErrors = 0;
      if (engineKind !== 'canvas2d') mountEngine({ fallback: true, reason: 'restore' });
      else showFatal();
    }
  }
  scheduleLoop();
}

function hostReadyNow() {
  if (hostReady) return;
  hostReady = true;
  try {
    host.ready();
  } catch {
    // The web has no host bridge.
  }
}

function handleVisibility() {
  if (document.hidden) {
    flushSettingsSave();
    lifecycle = reduceLifecycle(lifecycle, 'hide');
    cancelLoop();
  } else {
    lifecycle = reduceLifecycle(lifecycle, 'show');
    lastFrame = 0;
    perf = { frames: 0, total: 0, start: 0, slowWindows: 0, warmup: 60 };
    if (shouldAnimate(lifecycle)) {
      scheduleLoop();
    } else {
      renderOnce();
    }
  }
}

function measurePerformance(ms) {
  if (document.hidden || isPaused() || !shouldAnimate(lifecycle)) return;
  if (perf.warmup > 0) {
    perf.warmup -= 1;
    return;
  }
  perf.frames += 1;
  perf.total += Math.min(80, ms);
  if (!perf.start) perf.start = performance.now();
  if (performance.now() - perf.start < 2400) return;
  const average = perf.total / Math.max(1, perf.frames);
  perf.frames = 0;
  perf.total = 0;
  perf.start = performance.now();
  if (average > 22 && degradeSteps < 2) {
    perf.slowWindows += 1;
    if (perf.slowWindows >= 2) {
      degradeSteps += 1;
      perf.slowWindows = 0;
      applyEngineConfig();
      if (!state.qualityDropped) {
        state.qualityDropped = true;
        notify(t('toast.smoother'));
      }
    }
  } else {
    perf.slowWindows = 0;
  }
}

function handleContextLost() {
  lifecycle = reduceLifecycle(lifecycle, 'context-lost');
  cancelLoop();
  window.clearTimeout(restoreTimer);
  showNotice(t('notice.restoring'), { spinner: true });
  restoreTimer = window.setTimeout(() => {
    if (lifecycle.lost) mountEngine({ fallback: true, reason: 'restore' });
  }, 2600);
}

function handleContextRestored() {
  window.clearTimeout(restoreTimer);
  lifecycle = reduceLifecycle(lifecycle, 'context-restored');
  hideNotice();
  reseed();
  lastFrame = 0;
  renderOnce();
  scheduleLoop();
}

function handleContextRestoreFailed() {
  window.clearTimeout(restoreTimer);
  mountEngine({ fallback: true, reason: 'restore' });
}

// MARK: - Painting

function paintColor(seed, time, strength = 1) {
  const color = colorAt(state.settings.palette, time, seed, state.settings.rainbow);
  // On dark worlds the dye is light: its value is added on the GPU. On a light
  // world the same palette is pigment, so store its absorption instead. A near
  // black ink then has high density and actually darkens the paper.
  const base = lightLook() ? 0.9 : 0.19;
  return color.map((channel) => (lightLook() ? 1 - channel : channel) * base * strength);
}

function pointsFor(x, y, dx, dy) {
  if (state.settings.mode === 'symmetry') return mirrorSplats(x, y, dx, dy, state.settings.symmetry);
  return [{ x, y, dx, dy, colorShift: 0 }];
}

function paintAt(x, y, dx, dy, seed, time, radius, strength = 1) {
  if (!engine) return;
  const points = pointsFor(x, y, dx, dy);
  for (const point of points) {
    const color = paintColor(seed + point.colorShift, time, strength);
    engine.splat(
      clamp(point.x, 0, 1),
      clamp(point.y, 0, 1),
      point.dx,
      point.dy,
      color,
      { radius: radius * state.settings.brush, strength: 1 },
    );
  }
}

function emitBurst(x, y, seed, now) {
  const time = now / 1000;
  const light = lightLook();
  const splats = burstSplats(x, y, state.settings.rainbow ? 20 : 16, seed);
  const force = state.settings.force;
  for (const splat of splats) {
    const strength = light ? 2.1 : 3.6;
    const color = paintColor(seed + splat.colorIndex * 0.29, time, strength);
    for (const point of pointsFor(splat.x, splat.y, splat.vx * force, splat.vy * force)) {
      engine.splat(point.x, point.y, point.dx, point.dy, color, {
        radius: state.settings.brush * splat.radius,
        strength: 1,
      });
    }
  }
}

function handlePointerStart({ id, point, timeStamp }) {
  if (isPaused()) resumePlayback(false);
  dismissOnboarding();
  if (pointers.size >= MAX_POINTERS) return;
  const pointer = createPointer(id);
  beginPointer(pointer, point, paintSerial, timeStamp);
  paintSerial = (paintSerial + 1) % 1000;
  pointer.lastPaintX = point.x;
  pointer.lastPaintY = point.y;
  pointers.set(id, pointer);
  const now = performance.now();
  paintAt(point.x, point.y, 0, 0, pointer.colorSeed, now / 1000, 1, 0.7);
  if (state.settings.mode === 'burst') emitBurst(point.x, point.y, pointer.colorSeed, now);
  scheduleLoop();
}

function handlePointerMove({ id, point }) {
  const pointer = pointers.get(id);
  if (!pointer) return;
  movePointer(pointer, point, engine ? engine.aspect : 1);
  pointer.x = point.x;
  pointer.y = point.y;
}

function handlePointerEnd({ id }) {
  const pointer = pointers.get(id);
  if (!pointer) return;
  endPointer(pointer);
  // Leave it one frame so a fast flick still paints its final segment.
  pointer.removeAfterPaint = true;
}

function paintPointers(now) {
  const force = state.settings.force;
  const aspect = engine ? engine.aspect : 1;
  const time = now / 1000;
  for (const [id, pointer] of pointers) {
    const fromX = pointer.lastPaintX ?? pointer.x;
    const fromY = pointer.lastPaintY ?? pointer.y;
    let dx = pointer.x - fromX;
    let dy = pointer.y - fromY;
    if (Math.abs(dx) + Math.abs(dy) >= 0.00035) {
      if (aspect < 1) dx *= aspect;
      if (aspect > 1) dy /= aspect;
      const distance = Math.hypot(pointer.x - fromX, pointer.y - fromY);
      if (distance > 0.0005) pointer.distance += distance;
      const steps = Math.min(3, Math.max(1, Math.ceil(distance / Math.max(0.012, state.settings.brush * 0.06))));
      for (let step = 1; step <= steps; step += 1) {
        const t = step / steps;
        const x = fromX + (pointer.x - fromX) * t;
        const y = fromY + (pointer.y - fromY) * t;
        paintAt(x, y, (dx * force) / steps, (dy * force) / steps, pointer.colorSeed, time, 1, 0.72);
      }
      pointer.lastPaintX = pointer.x;
      pointer.lastPaintY = pointer.y;
      if (pointer.distance > 0.06) dismissOnboarding();
    }
    if (pointer.removeAfterPaint && !pointer.down) pointers.delete(id);
  }
}

function emitAuto(elapsed, now) {
  const interval = autoInterval(state.settings.mode);
  if (!interval) return;
  autoClock += elapsed;
  if (autoClock < interval) return;
  autoClock = 0;
  if (!engine) return;
  const time = now / 1000;
  const emitters = state.settings.mode === 'ambient' ? ambientEmitters(time) : flowEmitters(time);
  const force = state.settings.force;
  const ambient = state.settings.mode === 'ambient';
  for (const emitter of emitters) {
    // Each emitter keeps its own hue for a long time, so neighboring currents
    // stay cyan, violet, or green instead of averaging into white.
    const color = paintColor(emitter.color + time * 0.012, time, ambient ? 0.72 : 0.78);
    engine.splat(
      clamp(emitter.x, 0, 1),
      clamp(emitter.y, 0, 1),
      emitter.vx * force * (ambient ? 0.13 : 0.12),
      emitter.vy * force * (ambient ? 0.13 : 0.12),
      color,
      { radius: state.settings.brush * (ambient ? 0.68 : 0.6), strength: 1 },
    );
  }
}

// MARK: - Playback actions

function togglePause() {
  if (isPaused()) resumePlayback(true);
  else pausePlayback();
}

function pausePlayback() {
  lifecycle = reduceLifecycle(lifecycle, 'pause');
  cancelLoop();
  renderOnce();
  pointers.clear();
  dismissOnboarding();
  refreshChrome();
  announce(t('live.paused'));
}

function resumePlayback(announceIt = true) {
  lifecycle = reduceLifecycle(lifecycle, 'resume');
  lastFrame = 0;
  scheduleLoop();
  refreshChrome();
  if (announceIt) announce(t('live.resumed'));
}

function clearCanvas() {
  dismissOnboarding();
  if (!engine) return;
  engine.clear();
  // Give a clear momentary blank canvas even in Ambient or Flow; the automatic
  // currents resume after a beat instead of instantly hiding the action.
  autoClock = -1.2;
  renderOnce();
  notify(t('toast.cleared'));
  announce(t('live.cleared'));
}

// MARK: - Worlds and settings

function applyLook({ announceWorld = false, reseedCanvas = true } = {}) {
  applyEngineConfig();
  if (reseedCanvas && engine) {
    engine.clear();
    reseed();
    if (isPaused()) renderOnce();
  }
  refreshChrome();
  if (sheetKind === 'worlds') refreshWorldSelection();
  if (announceWorld) announce(t('live.world', { name: currentWorldName() }));
}

function selectPreset(preset) {
  if (state.editWorlds) return;
  state.settings = settingsFromPreset(state.settings, preset, { customPresets: state.customPresets });
  degradeSteps = 0;
  applyLook({ announceWorld: true });
  queueSettingsSave(true);
  dismissOnboarding();
}

function randomizeWorld() {
  const look = randomLook(Math.random);
  state.settings = settingsWithLook(state.settings, look, 'surprise', { customPresets: state.customPresets });
  degradeSteps = 0;
  applyLook({ announceWorld: true });
  notify(t('toast.random'));
  queueSettingsSave(true);
  dismissOnboarding();
}

function setMode(mode) {
  if (!MODE_IDS.includes(mode) || state.settings.mode === mode) return;
  state.settings.mode = mode;
  autoClock = 0;
  applyEngineConfig();
  refreshChrome();
  if (sheetKind === 'modes') refreshModeSheet();
  queueSettingsSave();
  announce(t('live.mode', { name: currentModeName() }));
  dismissOnboarding();
}

function setSymmetry(axis) {
  if (!SYMMETRY_IDS.includes(axis)) return;
  state.settings.symmetry = axis;
  queueSettingsSave();
  if (sheetKind === 'modes') refreshModeSheet();
}

function setQuality(quality) {
  if (!QUALITY_IDS.includes(quality)) return;
  state.settings.quality = quality;
  degradeSteps = 0;
  perf.slowWindows = 0;
  state.qualityDropped = false;
  applyEngineConfig();
  queueSettingsSave();
}

function setLookValue(key, value) {
  if (LIMITS[key]) {
    state.settings[key] = clamp(value, ...LIMITS[key]);
  } else {
    state.settings[key] = value;
  }
  applyEngineConfig();
  refreshTheme();
  queueSettingsSave();
}

function setPaletteColor(index, color) {
  if (!isHexColor(color)) return;
  const palette = [...state.settings.palette];
  palette[index] = color;
  state.settings.palette = palette;
  state.settings.rainbow = false;
  applyEngineConfig();
  refreshTheme();
  queueSettingsSave();
  if (sheetKind === 'settings') refreshPaletteSelection();
}

function setPaletteFromPreset(preset) {
  state.settings.palette = [...preset.look.palette];
  state.settings.rainbow = false;
  applyEngineConfig();
  refreshTheme();
  queueSettingsSave();
  if (sheetKind === 'settings') {
    const body = refs.sheetBody;
    rebuildPaletteSection(body);
    refreshPaletteSelection();
  }
}

function shufflePalette() {
  const shift = (Math.random() * 2 - 1) * 80;
  state.settings.palette = shiftPalette(state.settings.palette, shift);
  state.settings.rainbow = false;
  applyEngineConfig();
  refreshTheme();
  queueSettingsSave();
  if (sheetKind === 'settings') {
    rebuildPaletteSection(refs.sheetBody);
    refreshPaletteSelection();
  }
}

function setBackground(background, companion) {
  if (!isHexColor(background)) return;
  const wasLight = lightLook();
  state.settings.background = background;
  state.settings.background2 = isHexColor(companion) ? companion : companionColor(background);
  applyEngineConfig();
  refreshChrome();
  queueSettingsSave();
  if (sheetKind === 'settings') refreshBackgroundSelection();
  if (wasLight !== lightLook() && engine) {
    // Dark dye is additive light; light dye is pigment absorption. Clear the
    // old representation so the whole canvas stays coherent after a flip.
    engine.clear();
    reseed();
    if (isPaused()) renderOnce();
  }
}

function resetAll() {
  state.settings = sanitizeSettings(DEFAULT_SETTINGS, { customPresets: state.customPresets });
  degradeSteps = 0;
  state.qualityDropped = false;
  applyLook({ announceWorld: true });
  queueSettingsSave(true);
  if (sheetKind === 'settings') rebuildSettingsSheetPreservingScroll();
  notify(t('toast.reset'));
  dismissOnboarding();
}

function saveCustomWorld(name) {
  if (state.customPresets.length >= MAX_CUSTOM_PRESETS) {
    notify(t('toast.worldLimit'));
    return false;
  }
  const clean = String(name || '').trim() || t('world.defaultName', { n: state.customPresets.length + 1 });
  const preset = makeCustomPreset(state.settings, clean, {
    id: nextCustomId(state.customPresets),
    seed: seedForSettings(state.settings, state.customPresets),
    createdAt: Date.now(),
  });
  state.customPresets = sanitizeCustomPresets([...state.customPresets, preset]);
  state.settings.presetId = preset.id;
  queuePresetsSave();
  queueSettingsSave(true);
  refreshChrome();
  if (sheetKind === 'worlds') buildWorldsSheet();
  announce(t('live.saved'));
  return true;
}

function deleteCustomWorld(id) {
  const preset = state.customPresets.find((entry) => entry.id === id);
  if (!preset) return;
  state.customPresets = state.customPresets.filter((entry) => entry.id !== id);
  if (state.settings.presetId === id) state.settings.presetId = 'custom';
  if (!state.customPresets.length) state.editWorlds = false;
  queuePresetsSave();
  queueSettingsSave(true);
  refreshChrome();
  if (sheetKind === 'worlds') buildWorldsSheet();
  notify(t('toast.deleted'));
}

// MARK: - Onboarding

const ONBOARDING = [
  { icon: 'hand', key: 'onboarding.touch' },
  { icon: 'wind', key: 'onboarding.drag' },
  { icon: 'worlds', key: 'onboarding.worlds' },
];

function startOnboarding() {
  if (state.onboardingDone || !refs.onboarding) return;
  window.clearInterval(onboardingTimer);
  onboardingIndex = 0;
  refs.onboarding.hidden = false;
  showOnboardingStep(0);
  onboardingTimer = window.setInterval(() => {
    onboardingIndex += 1;
    if (onboardingIndex >= ONBOARDING.length) {
      window.clearInterval(onboardingTimer);
      onboardingTimer = 0;
      refs.onboarding.hidden = true;
      return;
    }
    showOnboardingStep(onboardingIndex);
  }, 3600);
}

function showOnboardingStep(index) {
  const step = ONBOARDING[index];
  if (!step || !refs.onboarding) return;
  refs.onboardingText.textContent = t(step.key);
  refs.onboardingIcon.replaceChildren(icon(step.icon));
  refs.onboardingText.classList.remove('is-in');
  void refs.onboardingText.offsetWidth;
  refs.onboardingText.classList.add('is-in');
}

function dismissOnboarding() {
  if (!refs.onboarding) return;
  state.onboardingTouched = true;
  window.clearInterval(onboardingTimer);
  onboardingTimer = 0;
  refs.onboarding.hidden = true;
  if (!state.onboardingDone) {
    state.onboardingDone = true;
    saveKey('onboardingDone', true);
  }
}

// MARK: - Sheet plumbing

function openSheet(kind, { title, subtitle, body }) {
  if (!refs.sheet) return;
  dismissOnboarding();
  sheetKind = kind;
  refs.sheetTitle.textContent = title;
  refs.sheetSubtitle.textContent = subtitle || '';
  refs.sheetSubtitle.hidden = !subtitle;
  refs.sheetBody.replaceChildren(body);
  refs.sheetBody.scrollTop = 0;
  refs.sheetPanel.dataset.kind = kind;
  refs.sheet.classList.toggle('is-wide', kind === 'settings');
  if (!refs.sheet.open) {
    lastTrigger = document.activeElement;
    refs.sheet.showModal();
  }
}

function closeSheet() {
  if (!refs.sheet || !refs.sheet.open) {
    sheetKind = null;
    return;
  }
  refs.sheet.close();
}

function cleanupSheet() {
  if (captureState && captureState.url) URL.revokeObjectURL(captureState.url);
  captureState = null;
  sheetKind = null;
  state.editWorlds = false;
  refs.sheetBody.replaceChildren();
  const staleToast = refs.sheet && refs.sheet.querySelector('.fp-toast');
  if (staleToast) staleToast.remove();
  if (lastTrigger && typeof lastTrigger.focus === 'function') lastTrigger.focus({ preventScroll: true });
  lastTrigger = null;
}

function openWorlds() {
  dismissOnboarding();
  buildWorldsSheet();
}

function buildWorldsSheet() {
  const body = h('div', { class: 'fp-worlds' });
  const surprise = h(
    'button',
    {
      type: 'button',
      class: `fp-surprise-card${state.settings.presetId === 'surprise' ? ' is-selected' : ''}`,
      'data-preset': 'surprise',
      'aria-pressed': state.settings.presetId === 'surprise' ? 'true' : 'false',
      onclick: () => {
        randomizeWorld();
        refreshWorldSelection();
      },
    },
    h('span', { class: 'fp-surprise-icon' }, icon('sparkles')),
    h(
      'span',
      { class: 'fp-surprise-copy' },
      h('strong', null, t('worlds.surprise')),
      h('small', null, t('worlds.surpriseDesc')),
    ),
    h('span', { class: 'fp-surprise-arrow' }, icon('chevron')),
  );
  body.append(surprise);

  const save = h(
    'button',
    {
      type: 'button',
      class: 'fp-wide-button secondary fp-save-world',
      disabled: state.customPresets.length >= MAX_CUSTOM_PRESETS,
      onclick: () => openSaveDialog(),
    },
    icon('bookmark'),
    h('span', null, t('worlds.save')),
  );
  body.append(save);
  if (state.customPresets.length >= MAX_CUSTOM_PRESETS - 2) {
    body.append(h('p', { class: 'fp-note' }, t('worlds.limit', { n: MAX_CUSTOM_PRESETS })));
  }

  const grid = h('div', { class: 'fp-world-grid' });
  for (const preset of BUILTIN_PRESETS) {
    grid.append(worldCard(preset, t(`world.${preset.id}`), t(`world.${preset.id}.desc`), false));
  }
  body.append(grid);

  const customWrap = h('section', { class: 'fp-custom-worlds' });
  const customHead = h(
    'div',
    { class: 'fp-section-head' },
    h('h3', null, t('worlds.your')),
    state.customPresets.length
      ? h(
          'button',
          {
            type: 'button',
            class: 'fp-text-button',
            onclick: () => {
              state.editWorlds = !state.editWorlds;
              buildWorldsSheet();
            },
          },
          state.editWorlds ? t('worlds.done') : t('worlds.edit'),
        )
      : null,
  );
  customWrap.append(customHead);
  if (state.customPresets.length) {
    const customGrid = h('div', { class: 'fp-world-grid' });
    for (const preset of state.customPresets) {
      const card = worldCard(preset, preset.name, t('worlds.saved'), true, state.editWorlds);
      customGrid.append(card);
    }
    customWrap.append(customGrid);
  } else {
    customWrap.append(h('p', { class: 'fp-empty-note' }, t('worlds.empty')));
  }

  body.append(customWrap);

  openSheet('worlds', {
    title: t('worlds.title'),
    subtitle: t('worlds.subtitle'),
    body,
  });
  requestAnimationFrame(() => {
    const selected = refs.sheetBody.querySelector('[data-preset].is-selected');
    if (selected) selected.scrollIntoView({ block: 'nearest' });
  });
}

function worldCard(preset, name, description, custom, editing = false) {
  const look = preset.look || preset;
  const selected = state.settings.presetId === preset.id;
  const card = h(
    'button',
    {
      type: 'button',
      class: `fp-world-card${selected ? ' is-selected' : ''}${custom ? ' is-custom' : ''}`,
      'data-preset': preset.id,
      'aria-pressed': selected ? 'true' : 'false',
      'aria-label': t('aria.preset', { name, desc: description }),
      onclick: () => {
        if (editing) return;
        selectPreset(preset);
        refreshWorldSelection();
      },
    },
    h(
      'span',
      { class: 'fp-world-preview', style: `background: ${presetPreview({ look })}` },
      h('span', { class: 'fp-world-shine' }),
      h('span', { class: 'fp-world-check' }, icon('check')),
    ),
    h(
      'span',
      { class: 'fp-world-copy' },
      h('strong', null, name),
      h('small', null, description),
    ),
  );
  if (custom && editing) {
    const remove = h(
      'button',
      {
        type: 'button',
        class: 'fp-world-delete',
        'aria-label': t('worlds.delete', { name }),
        onclick: () => deleteCustomWorld(preset.id),
      },
      icon('close', 16),
    );
    return h('div', { class: 'fp-world-item' }, card, remove);
  }
  return card;
}

function refreshWorldSelection() {
  if (sheetKind !== 'worlds' || !refs.sheetBody) return;
  for (const card of refs.sheetBody.querySelectorAll('[data-preset]')) {
    const selected = card.dataset.preset === state.settings.presetId;
    card.classList.toggle('is-selected', selected);
    card.setAttribute('aria-pressed', selected ? 'true' : 'false');
  }
}

function buildModesSheet() {
  const body = h('div', { class: 'fp-modes' });
  const grid = h('div', { class: 'fp-mode-grid' });
  const icons = { touch: 'hand', ambient: 'orbit', burst: 'burst', flow: 'wind', symmetry: 'mirror' };
  for (const mode of MODE_IDS) {
    const selected = state.settings.mode === mode;
    const card = h(
      'button',
      {
        type: 'button',
        class: `fp-mode-card${selected ? ' is-selected' : ''}`,
        'data-mode': mode,
        'aria-pressed': selected ? 'true' : 'false',
        'aria-label': t('aria.mode', { name: t(`mode.${mode}`), desc: t(`mode.${mode}.desc`) }),
        onclick: () => {
          setMode(mode);
          refreshModeSheet();
        },
      },
      h('span', { class: 'fp-mode-icon' }, icon(icons[mode])),
      h('strong', null, t(`mode.${mode}`)),
      h('small', null, t(`mode.${mode}.desc`)),
    );
    grid.append(card);
  }
  const symmetry = h(
    'div',
    { class: 'fp-symmetry', 'data-symmetry': '1' },
    h('h3', null, t('mode.symmetry.hint')),
    symmetrySegments(),
  );
  symmetry.hidden = state.settings.mode !== 'symmetry';
  body.append(grid, symmetry);
  openSheet('modes', {
    title: t('modes.title'),
    subtitle: t('modes.subtitle'),
    body,
  });
}

function symmetrySegments() {
  const wrap = h('div', { class: 'fp-segments', role: 'group', 'aria-label': t('mode.symmetry') });
  for (const axis of SYMMETRY_IDS) {
    wrap.append(
      h(
        'button',
        {
          type: 'button',
          class: state.settings.symmetry === axis ? 'is-selected' : '',
          'aria-pressed': state.settings.symmetry === axis ? 'true' : 'false',
          'data-symmetry-axis': axis,
          onclick: () => {
            setSymmetry(axis);
            refreshModeSheet();
          },
        },
        t(`symmetry.${axis}`),
      ),
    );
  }
  return wrap;
}

function refreshModeSheet() {
  if (sheetKind !== 'modes' || !refs.sheetBody) return;
  for (const card of refs.sheetBody.querySelectorAll('.fp-mode-card')) {
    const selected = card.dataset.mode === state.settings.mode;
    card.classList.toggle('is-selected', selected);
    card.setAttribute('aria-pressed', selected ? 'true' : 'false');
  }
  const symmetry = refs.sheetBody.querySelector('.fp-symmetry');
  if (symmetry) symmetry.hidden = state.settings.mode !== 'symmetry';
  for (const button of refs.sheetBody.querySelectorAll('[data-symmetry-axis]')) {
    const selected = button.dataset.symmetryAxis === state.settings.symmetry;
    button.classList.toggle('is-selected', selected);
    button.setAttribute('aria-pressed', selected ? 'true' : 'false');
  }
}

function buildSettingsSheet() {
  const body = h('div', { class: 'fp-settings' });
  body.append(paletteSection(), backgroundSection(), motionSection(), qualitySection(), advancedSection(), resetSection());
  const lite = h(
    'p',
    { class: 'fp-lite-note', hidden: engineKind !== 'canvas2d' },
    icon('info'),
    h('span', null, t('settings.liteNote')),
  );
  body.append(lite);
  openSheet('settings', {
    title: t('settings.title'),
    subtitle: t('settings.subtitle'),
    body,
  });
  refs.liteNote = lite;
  refreshPaletteSelection();
  refreshBackgroundSelection();
  updateEngineNote();
}

function section(title, ...children) {
  return h('section', { class: 'fp-settings-section' }, h('h3', null, title), ...children);
}

function paletteSection() {
  const wrap = section(
    t('settings.palette'),
    h('p', { class: 'fp-section-note' }, t('settings.tapColor')),
  );
  wrap.append(paletteSetsRow());
  const head = h(
    'div',
    { class: 'fp-subhead' },
    h('span', null, t('settings.yourColors')),
    h(
      'button',
      {
        type: 'button',
        class: 'fp-text-button',
        onclick: () => shufflePalette(),
      },
      icon('shuffle'),
      t('settings.shuffleColors'),
    ),
  );
  wrap.append(head);
  const swatches = h('div', { class: 'fp-swatches', 'data-palette-swatches': '1' });
  wrap.append(swatches);
  fillSwatches(swatches);
  return wrap;
}

function paletteSetsRow() {
  const row = h('div', { class: 'fp-palette-sets', 'data-palette-sets': '1' });
  for (const preset of BUILTIN_PRESETS) {
    const name = t(`world.${preset.id}`);
    row.append(
      h(
        'button',
        {
          type: 'button',
          class: 'fp-palette-set',
          'data-palette-set': preset.id,
          'aria-label': t('aria.paletteSet', { name }),
          'aria-pressed': 'false',
          title: name,
          onclick: () => setPaletteFromPreset(preset),
        },
        h('span', { class: 'fp-palette-bar', style: `background: ${paletteGradient(preset.look.palette)}` }),
        h('span', null, name),
      ),
    );
  }
  return row;
}

function fillSwatches(container) {
  container.replaceChildren();
  state.settings.palette.forEach((color, index) => {
    const input = h('input', {
      type: 'color',
      value: color,
      class: 'fp-color-input',
      'aria-label': t('aria.colorSwatch', { n: index + 1 }),
    });
    input.addEventListener('input', () => setPaletteColor(index, input.value));
    container.append(h('label', { class: 'fp-swatch', style: `--swatch: ${color}` }, input));
  });
}

function rebuildPaletteSection(container) {
  const old = container.querySelector('.fp-palette-sets');
  if (!old) return;
  old.replaceWith(paletteSetsRow());
  const swatches = container.querySelector('[data-palette-swatches]');
  if (swatches) fillSwatches(swatches);
}

function refreshPaletteSelection() {
  if (sheetKind !== 'settings' || !refs.sheetBody) return;
  const current = state.settings.palette.join(',').toLowerCase();
  for (const button of refs.sheetBody.querySelectorAll('[data-palette-set]')) {
    const preset = BUILTIN_PRESETS.find((entry) => entry.id === button.dataset.paletteSet);
    const selected = Boolean(preset && preset.look.palette.join(',').toLowerCase() === current);
    button.classList.toggle('is-selected', selected);
    button.setAttribute('aria-pressed', selected ? 'true' : 'false');
  }
  const swatches = refs.sheetBody.querySelector('[data-palette-swatches]');
  if (swatches) {
    const inputs = swatches.querySelectorAll('input');
    state.settings.palette.forEach((color, index) => {
      if (inputs[index] && inputs[index].value.toLowerCase() !== color.toLowerCase()) inputs[index].value = color;
      const label = inputs[index]?.parentElement;
      if (label) label.style.setProperty('--swatch', color);
    });
  }
}

function backgroundSection() {
  const wrap = section(t('settings.background'));
  const row = h('div', { class: 'fp-backgrounds', 'data-backgrounds': '1' });
  for (const background of BACKGROUNDS) {
    const name = t(`background.${background.id}`);
    const button = h(
      'button',
      {
        type: 'button',
        class: 'fp-background',
        'data-background': background.id,
        'aria-pressed': 'false',
        'aria-label': t('aria.background', { name }),
        title: name,
        onclick: () => setBackground(background.color, background.companion),
      },
      h('span', { class: 'fp-background-dot', style: `background: linear-gradient(150deg, ${background.companion}, ${background.color})` }),
      h('span', null, name),
    );
    row.append(button);
  }
  wrap.append(row);
  const custom = h(
    'label',
    { class: 'fp-custom-background' },
    h('span', null, t('settings.customColor')),
    h('input', {
      type: 'color',
      class: 'fp-color-input',
      value: state.settings.background,
      'aria-label': t('settings.customColor'),
      oninput: (event) => setBackground(event.target.value, companionColor(event.target.value)),
    }),
  );
  wrap.append(custom);
  return wrap;
}

function refreshBackgroundSelection() {
  if (sheetKind !== 'settings' || !refs.sheetBody) return;
  const current = state.settings.background.toLowerCase();
  for (const button of refs.sheetBody.querySelectorAll('[data-background]')) {
    const background = BACKGROUNDS.find((entry) => entry.id === button.dataset.background);
    const selected = Boolean(background && background.color.toLowerCase() === current);
    button.classList.toggle('is-selected', selected);
    button.setAttribute('aria-pressed', selected ? 'true' : 'false');
  }
  const custom = refs.sheetBody.querySelector('.fp-custom-background input');
  if (custom && custom.value.toLowerCase() !== current) custom.value = current;
}

function sliderRow({ label, key, min, max, step, format }) {
  const value = state.settings[key];
  const output = h('output', null, format(value));
  const fill = `${((value - min) / (max - min)) * 100}%`;
  const input = h('input', {
    type: 'range',
    min,
    max,
    step,
    value,
    class: 'fp-range',
    style: `--fill: ${fill}`,
    'aria-label': label,
  });
  input.addEventListener('input', () => {
    const next = Number(input.value);
    output.textContent = format(next);
    input.style.setProperty('--fill', `${((next - min) / (max - min)) * 100}%`);
    setLookValue(key, next);
  });
  return h('div', { class: 'fp-slider' }, h('div', { class: 'fp-slider-head' }, h('span', null, label), output), input);
}

function motionSection() {
  const wrap = section(
    t('settings.motion'),
    sliderRow({ label: t('settings.brush'), key: 'brush', min: LIMITS.brush[0], max: LIMITS.brush[1], step: 0.01, format: (value) => `${Math.round(value * 100)}%` }),
    sliderRow({ label: t('settings.force'), key: 'force', min: LIMITS.force[0], max: LIMITS.force[1], step: 100, format: (value) => formatPercent(value, LIMITS.force[0], LIMITS.force[1]) }),
    sliderRow({ label: t('settings.glow'), key: 'bloom', min: LIMITS.bloom[0], max: LIMITS.bloom[1], step: 0.05, format: (value) => formatPercent(value, LIMITS.bloom[0], LIMITS.bloom[1]) }),
    sliderRow({ label: t('settings.speed'), key: 'speed', min: LIMITS.speed[0], max: LIMITS.speed[1], step: 0.05, format: formatMultiplier }),
  );
  return wrap;
}

function qualitySection() {
  const wrap = section(t('settings.quality'));
  const segments = h('div', { class: 'fp-segments fp-quality', role: 'group', 'aria-label': t('aria.quality') });
  for (const quality of QUALITY_IDS) {
    segments.append(
      h(
        'button',
        {
          type: 'button',
          class: state.settings.quality === quality ? 'is-selected' : '',
          'aria-pressed': state.settings.quality === quality ? 'true' : 'false',
          'data-quality': quality,
          onclick: () => {
            setQuality(quality);
            for (const other of segments.querySelectorAll('button')) {
              const selected = other.dataset.quality === state.settings.quality;
              other.classList.toggle('is-selected', selected);
              other.setAttribute('aria-pressed', selected ? 'true' : 'false');
            }
          },
        },
        t(`quality.${quality}`),
      ),
    );
  }
  wrap.append(segments, h('p', { class: 'fp-section-note' }, t('settings.qualityNote')));
  return wrap;
}

function advancedSection() {
  const details = h(
    'details',
    { class: 'fp-details' },
    h(
      'summary',
      null,
      h('span', null, icon('sliders'), h('strong', null, t('settings.advanced'))),
      icon('chevron'),
    ),
  );
  const inner = h('div', { class: 'fp-details-body' });
  inner.append(
    h('p', { class: 'fp-section-note' }, t('settings.advancedNote')),
    sliderRow({ label: t('settings.swirl'), key: 'swirl', min: LIMITS.swirl[0], max: LIMITS.swirl[1], step: 1, format: (value) => `${Math.round(value)}` }),
    sliderRow({ label: t('settings.velocityFade'), key: 'velocityFade', min: LIMITS.velocityFade[0], max: LIMITS.velocityFade[1], step: 0.05, format: (value) => Number(value).toFixed(2) }),
    sliderRow({ label: t('settings.colorFade'), key: 'colorFade', min: LIMITS.colorFade[0], max: LIMITS.colorFade[1], step: 0.05, format: (value) => Number(value).toFixed(2) }),
    sliderRow({ label: t('settings.pressure'), key: 'pressure', min: LIMITS.pressure[0], max: LIMITS.pressure[1], step: 0.01, format: (value) => formatPercent(value, 0, 1) }),
    sliderRow({ label: t('settings.glowThreshold'), key: 'bloomThreshold', min: LIMITS.bloomThreshold[0], max: LIMITS.bloomThreshold[1], step: 0.01, format: (value) => formatPercent(value, LIMITS.bloomThreshold[0], LIMITS.bloomThreshold[1]) }),
  );
  details.append(inner);
  return details;
}

function resetSection() {
  return h(
    'section',
    { class: 'fp-settings-section fp-reset-section' },
    h(
      'button',
      { type: 'button', class: 'fp-reset-button', onclick: () => resetAll() },
      icon('refresh'),
      h('span', null, t('settings.reset')),
    ),
    h('p', { class: 'fp-section-note' }, t('settings.resetNote')),
  );
}

function rebuildSettingsSheetPreservingScroll() {
  if (sheetKind !== 'settings' || !refs.sheetBody) return;
  const scroll = refs.sheetBody.scrollTop;
  buildSettingsSheet();
  refs.sheetBody.scrollTop = scroll;
}

// MARK: - Save dialog

function openSaveDialog() {
  if (!refs.saveDialog) return;
  if (state.customPresets.length >= MAX_CUSTOM_PRESETS) {
    notify(t('toast.worldLimit'));
    return;
  }
  if (sheetKind === 'worlds') {
    refs.saveDialog.classList.add('over-sheet');
  } else {
    refs.saveDialog.classList.remove('over-sheet');
  }
  refs.saveInput.value = t('world.defaultName', { n: state.customPresets.length + 1 });
  refs.saveInput.setAttribute('placeholder', t('save.placeholder'));
  refs.saveButton.textContent = t('save.confirm');
  refs.saveCancel.textContent = t('save.cancel');
  refs.saveTitle.textContent = t('save.title');
  refs.saveSubtitle.textContent = t('save.subtitle');
  refs.saveLabel.textContent = t('save.name');
  refs.saveError.textContent = '';
  refs.saveDialog.showModal();
  requestAnimationFrame(() => {
    refs.saveInput.focus();
    refs.saveInput.select();
  });
}

function closeSaveDialog() {
  if (refs.saveDialog && refs.saveDialog.open) refs.saveDialog.close();
}

function confirmSave() {
  const value = refs.saveInput.value.trim();
  if (!isKnownName(value)) {
    refs.saveInput.focus();
    return;
  }
  if (saveCustomWorld(value)) {
    closeSaveDialog();
    notify(t('toast.saved'));
  } else {
    refs.saveError.textContent = t('save.limit', { n: MAX_CUSTOM_PRESETS });
  }
}

// MARK: - Capture

async function captureMoment() {
  if (!engine || engineKind === 'none') {
    notify(t('capture.unavailable'));
    return;
  }
  dismissOnboarding();
  if (refs.captureButton) refs.captureButton.classList.add('is-busy');
  try {
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const result = await engine.capture();
    if (captureState && captureState.url) URL.revokeObjectURL(captureState.url);
    captureState = {
      blob: result.blob,
      width: result.width,
      height: result.height,
      url: URL.createObjectURL(result.blob),
      name: captureFilename(currentWorldName(), new Date()),
    };
    openCaptureSheet();
    announce(t('live.capture'));
  } catch {
    notify(t('toast.captureFailed'));
  } finally {
    if (refs.captureButton) refs.captureButton.classList.remove('is-busy');
  }
}

function openCaptureSheet() {
  if (!captureState) return;
  const body = h('div', { class: 'fp-capture' });
  const frame = h(
    'figure',
    { class: 'fp-capture-frame' },
    h('img', {
      src: captureState.url,
      alt: t('capture.alt'),
      class: 'fp-capture-image',
      draggable: 'false',
    }),
  );
  const meta = h('p', { class: 'fp-capture-meta' }, t('capture.size', { width: captureState.width, height: captureState.height }));
  const hint = h('p', { class: 'fp-note' }, t('capture.hint'));
  const actions = h('div', { class: 'fp-capture-actions' });
  const save = h(
    'button',
    {
      type: 'button',
      class: 'fp-wide-button',
      onclick: () => {
        const started = downloadPng(captureState.blob, captureState.name);
        notify(started ? t('toast.captureSaved') : t('toast.captureFailed'));
      },
    },
    icon('download'),
    h('span', null, t('capture.save')),
  );
  actions.append(save);
  if (canShareFiles()) {
    actions.append(
      h(
        'button',
        {
          type: 'button',
          class: 'fp-wide-button secondary',
          onclick: async () => {
            const shared = await sharePng(captureState.blob, captureState.name, t('title'));
            if (!shared) notify(t('toast.shareFailed'));
          },
        },
        icon('share'),
        h('span', null, t('capture.share')),
      ),
    );
  }
  actions.append(
    h(
      'button',
      { type: 'button', class: 'fp-wide-button quiet', onclick: () => closeSheet() },
      t('capture.done'),
    ),
  );
  body.append(frame, meta, hint, actions);
  openSheet('capture', {
    title: t('capture.title'),
    subtitle: t('capture.subtitle'),
    body,
  });
}

// MARK: - Notice

function showNotice(text, { spinner = false } = {}) {
  if (!refs.notice) return;
  refs.notice.hidden = false;
  refs.noticeText.textContent = text;
  refs.noticeSpinner.hidden = !spinner;
}

function hideNotice() {
  if (refs.notice) refs.notice.hidden = true;
}

// MARK: - DOM

const ICONS = {
  worlds: '<path d="M3 8c3-3 6-3 9 0s6 3 9 0"/><path d="M3 14c3-3 6-3 9 0s6 3 9 0"/><path d="M3 20c3-3 6-3 9 0s6 3 9 0"/>',
  hand: '<path d="M8.5 11V6.5a1.6 1.6 0 0 1 3.2 0V10"/><path d="M11.7 9V4.8a1.6 1.6 0 0 1 3.2 0V10"/><path d="M14.9 9.5V6.3a1.6 1.6 0 0 1 3.2 0v7.1a6.6 6.6 0 0 1-6.6 6.6h-1a6 6 0 0 1-5-2.7l-2.9-4.2a1.7 1.7 0 0 1 2.7-2l2.1 2.1"/>',
  orbit: '<circle cx="12" cy="12" r="2.6"/><path d="M4.2 9.3c1.1-3.1 6.4-4.2 11.5-2.1 4.1 1.7 6.5 4.9 5.5 7.2-1 2.3-5.2 3.2-9.3 1.6-4.3-1.7-6.9-4.3-5.9-6.7"/><path d="M18.4 17.9c-1.9 2.7-7.1 3-10.9.9-3-1.7-4.4-4.3-3.2-6.4"/>',
  burst: '<path d="M12 3v4"/><path d="M12 17v4"/><path d="M3 12h4"/><path d="M17 12h4"/><path d="m5.6 5.6 2.8 2.8"/><path d="m15.6 15.6 2.8 2.8"/><path d="m18.4 5.6-2.8 2.8"/><path d="m8.4 15.6-2.8 2.8"/><circle cx="12" cy="12" r="2.2"/>',
  wind: '<path d="M3 8h11a3 3 0 1 0-3-3"/><path d="M3 12h15a2.5 2.5 0 1 1-2.5 2.5"/><path d="M3 16h7a2 2 0 1 1-2 2"/>',
  mirror: '<path d="M12 3v18"/><path d="M9 7 4 12l5 5"/><path d="m15 7 5 5-5 5"/>',
  sparkles: '<path d="m12 3 1.5 4.2L18 9l-4.5 1.8L12 15l-1.5-4.2L6 9l4.5-1.8L12 3Z"/><path d="m19 14 .8 2.2L22 17l-2.2.8L19 20l-.8-2.2L16 17l2.2-.8L19 14Z"/><path d="m5 15 .7 1.8 1.8.7-1.8.7L5 20l-.7-1.8L2.5 17.5l1.8-.7L5 15Z"/>',
  dice: '<rect x="3" y="3" width="18" height="18" rx="4"/><circle cx="8.5" cy="8.5" r=".9" fill="currentColor" stroke="none"/><circle cx="15.5" cy="8.5" r=".9" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r=".9" fill="currentColor" stroke="none"/><circle cx="8.5" cy="15.5" r=".9" fill="currentColor" stroke="none"/><circle cx="15.5" cy="15.5" r=".9" fill="currentColor" stroke="none"/>',
  camera: '<path d="M4.5 7.5h3l1.5-2h6l1.5 2h3a1.5 1.5 0 0 1 1.5 1.5v8a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 17V9a1.5 1.5 0 0 1 1.5-1.5Z"/><circle cx="12" cy="13" r="3.4"/>',
  sliders: '<path d="M4 7h7"/><path d="M15 7h5"/><path d="M4 17h3"/><path d="M11 17h9"/><circle cx="13" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>',
  pause: '<rect x="7" y="5" width="3.4" height="14" rx="1.4" fill="currentColor" stroke="none"/><rect x="13.6" y="5" width="3.4" height="14" rx="1.4" fill="currentColor" stroke="none"/>',
  play: '<path d="M8 5.5v13a1 1 0 0 0 1.5.9l10-6.5a1 1 0 0 0 0-1.8l-10-6.5A1 1 0 0 0 8 5.5Z" fill="currentColor" stroke="none"/>',
  trash: '<path d="M4 7h16"/><path d="M9 7V4.5h6V7"/><path d="m6 7 1 13h10l1-13"/><path d="M10 11v5"/><path d="M14 11v5"/>',
  eye: '<path d="M2.5 12s3.5-6 9.5-6 9.5 6 9.5 6-3.5 6-9.5 6-9.5-6-9.5-6Z"/><circle cx="12" cy="12" r="2.8"/>',
  eyeOff: '<path d="m3 3 18 18"/><path d="M10.6 6.2A10.5 10.5 0 0 1 12 6c6 0 9.5 6 9.5 6a17 17 0 0 1-3.2 4.1"/><path d="M6.3 6.8A16.8 16.8 0 0 0 2.5 12S6 18 12 18a10.4 10.4 0 0 0 3.7-.7"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/>',
  close: '<path d="m6 6 12 12"/><path d="m18 6-12 12"/>',
  check: '<path d="m5 12.5 4.5 4.5L19 7"/>',
  chevron: '<path d="m9 6 6 6-6 6"/>',
  bookmark: '<path d="M7 4.5h10a1 1 0 0 1 1 1V21l-6-3.5L6 21V5.5a1 1 0 0 1 1-1Z"/>',
  download: '<path d="M12 3v12"/><path d="m7.5 10.5 4.5 4.5 4.5-4.5"/><path d="M4 18v2.5h16V18"/>',
  share: '<path d="M12 3v12"/><path d="m8 7 4-4 4 4"/><path d="M5 12v7.5a1.5 1.5 0 0 0 1.5 1.5h11a1.5 1.5 0 0 0 1.5-1.5V12"/>',
  shuffle: '<path d="M3 7h4l10 10h4"/><path d="m18 13 3 4-3 4"/><path d="M3 17h4l3-3"/><path d="m14 9 3-2h4"/><path d="m18 3 3 4-3 4"/>',
  refresh: '<path d="M20 11a8 8 0 1 0-2.3 6.4"/><path d="M20 4v7h-7"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5"/><path d="M12 8h.01"/>',
  image: '<rect x="3" y="4" width="18" height="16" rx="2.5"/><circle cx="8.5" cy="9" r="1.5"/><path d="m4 17 5-5 4 4 2.5-2.5L20 18"/>',
  pencil: '<path d="m4 20 4.5-1 10-10a2.1 2.1 0 0 0-3-3l-10 10L4 20Z"/><path d="m14 7 3 3"/>',
};

function icon(name, size = 22) {
  const span = h('span', { class: 'fp-icon', 'aria-hidden': 'true' });
  const svg = `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${ICONS[name] || ICONS.info}</svg>`;
  span.innerHTML = svg;
  return span;
}

function dockButton({ kind, iconName, label, ariaLabel, onclick }) {
  return h(
    'button',
    {
      type: 'button',
      class: 'fp-dock-button',
      'data-action': kind,
      'aria-label': ariaLabel || label,
      title: ariaLabel || label,
      onclick: (event) => {
        lastTrigger = event.currentTarget;
        onclick();
      },
    },
    icon(iconName),
    h('span', { class: 'fp-dock-label' }, label),
  );
}

function buildDom() {
  const stage = h('div', { class: 'fp-stage', id: 'fp-stage' });
  const orb = h('span', { class: 'fp-orb', 'aria-hidden': 'true' });
  const worldName = h('span', { class: 'fp-world-name' });
  const worldPill = h(
    'button',
    {
      type: 'button',
      class: 'fp-world-pill',
      onclick: (event) => {
        lastTrigger = event.currentTarget;
        openWorlds();
      },
    },
    orb,
    worldName,
    h('span', { class: 'fp-world-chevron' }, icon('chevron', 16)),
  );

  const pauseButton = h(
    'button',
    {
      type: 'button',
      class: 'fp-round-button',
      onclick: () => togglePause(),
    },
    icon('pause'),
  );
  const clearButton = h(
    'button',
    {
      type: 'button',
      class: 'fp-round-button',
      onclick: () => clearCanvas(),
    },
    icon('trash'),
  );
  clearButton.setAttribute('aria-label', t('ui.clear'));
  clearButton.title = t('ui.clear');
  const hideButton = h(
    'button',
    {
      type: 'button',
      class: 'fp-round-button',
      'aria-label': t('ui.hide'),
      title: t('ui.hide'),
      onclick: () => setUiHidden(true),
    },
    icon('eyeOff'),
  );

  const topbar = h(
    'div',
    { class: 'fp-topbar' },
    worldPill,
    h('div', { class: 'fp-top-actions' }, pauseButton, clearButton, hideButton),
  );

  const onboardingIcon = h('span', { class: 'fp-onboarding-icon' }, icon('hand', 16));
  const onboardingText = h('span', { class: 'fp-onboarding-text is-in' });
  const onboarding = h(
    'div',
    { class: 'fp-onboarding', role: 'status', 'aria-label': t('onboarding.label'), hidden: true },
    onboardingIcon,
    onboardingText,
  );

  const dock = h(
    'nav',
    { class: 'fp-dock', 'aria-label': t('title') },
    dockButton({ kind: 'worlds', iconName: 'worlds', label: t('ui.worlds'), onclick: () => openWorlds() }),
    dockButton({ kind: 'modes', iconName: 'hand', label: t('ui.modes'), onclick: () => buildModesSheet() }),
    dockButton({ kind: 'surprise', iconName: 'sparkles', label: t('ui.surprise'), ariaLabel: t('ui.randomize'), onclick: () => randomizeWorld() }),
    dockButton({ kind: 'capture', iconName: 'camera', label: t('ui.capture'), onclick: () => captureMoment() }),
    dockButton({ kind: 'settings', iconName: 'sliders', label: t('ui.settings'), onclick: () => buildSettingsSheet() }),
  );
  const captureButton = dock.querySelector('[data-action="capture"]');

  const chrome = h('div', { class: 'fp-chrome' }, topbar, onboarding, dock);
  const pausedChip = h(
    'button',
    {
      type: 'button',
      class: 'fp-paused-chip',
      hidden: true,
      'aria-label': t('ui.resume'),
      onclick: () => resumePlayback(true),
    },
    icon('play', 16),
    h('span', null, t('status.paused')),
  );
  const restoreButton = h(
    'button',
    {
      type: 'button',
      class: 'fp-restore',
      hidden: true,
      onclick: () => setUiHidden(false),
    },
    icon('eye'),
  );

  const noticeSpinner = h('span', { class: 'fp-spinner', 'aria-hidden': 'true' });
  const noticeText = h('span');
  const notice = h('div', { class: 'fp-notice', hidden: true, role: 'status' }, noticeSpinner, noticeText);

  const live = h('div', { class: 'mk-visually-hidden', 'aria-live': 'polite' });

  const sheetTitle = h('h2', { id: 'fp-sheet-title' });
  const sheetSubtitle = h('p', { class: 'fp-sheet-subtitle' });
  const sheetBody = h('div', { class: 'fp-sheet-body' });
  const sheetPanel = h(
    'div',
    { class: 'fp-sheet-panel' },
    h('div', { class: 'fp-sheet-handle', 'aria-hidden': 'true' }),
    h(
      'header',
      { class: 'fp-sheet-head' },
      h('div', { class: 'fp-sheet-heading' }, sheetTitle, sheetSubtitle),
      h(
        'button',
        {
          type: 'button',
          class: 'fp-sheet-close',
          'aria-label': t('ui.close'),
          onclick: () => closeSheet(),
        },
        icon('close'),
      ),
    ),
    sheetBody,
  );
  const sheet = h('dialog', { class: 'fp-sheet-shell', 'aria-labelledby': 'fp-sheet-title' }, sheetPanel);
  sheet.addEventListener('click', (event) => {
    if (event.target === sheet) closeSheet();
  });
  sheet.addEventListener('close', cleanupSheet);

  const saveInput = h('input', { type: 'text', maxlength: '32', class: 'fp-text-input' });
  const saveLabel = h('label', { class: 'fp-field-label' });
  const saveError = h('p', { class: 'fp-save-error' });
  const saveTitle = h('h2', { id: 'fp-save-title' });
  const saveSubtitle = h('p', { class: 'fp-sheet-subtitle' });
  const saveButton = h('button', { type: 'button', class: 'fp-primary-button', onclick: () => confirmSave() });
  const saveCancel = h('button', { type: 'button', class: 'fp-secondary-button', onclick: () => closeSaveDialog() });
  saveInput.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      confirmSave();
    }
  });
  const savePanel = h(
    'div',
    { class: 'fp-modal-panel' },
    h('div', { class: 'fp-modal-heading' }, saveTitle, saveSubtitle),
    h('label', { class: 'fp-field' }, saveLabel, saveInput, saveError),
    h('div', { class: 'fp-modal-actions' }, saveCancel, saveButton),
  );
  const saveDialog = h('dialog', { class: 'fp-modal-shell', 'aria-labelledby': 'fp-save-title' }, savePanel);
  saveDialog.addEventListener('click', (event) => {
    if (event.target === saveDialog) closeSaveDialog();
  });
  saveDialog.addEventListener('close', () => {
    const worldsSheetOpen = sheetKind === 'worlds';
    refs.saveDialog.classList.remove('over-sheet');
    const staleToast = refs.saveDialog.querySelector('.fp-toast');
    if (staleToast) staleToast.remove();
    if (worldsSheetOpen) {
      refs.sheet && refs.sheet.focus && refs.sheet.focus({ preventScroll: true });
    }
  });

  const fatal = h(
    'div',
    { class: 'fp-fatal', hidden: true, role: 'alertdialog', 'aria-modal': 'true' },
    h('div', { class: 'fp-fatal-panel' }, icon('image', 30), h('h2', null, t('unsupported.title')), h('p', null, t('unsupported.body')), h('small', null, t('unsupported.hint'))),
  );

  root.replaceChildren(stage, chrome, pausedChip, restoreButton, notice, live, sheet, saveDialog, fatal);

  Object.assign(refs, {
    stage,
    orb,
    worldName,
    worldPill,
    pauseButton,
    clearButton,
    hideButton,
    topbar,
    dock,
    captureButton,
    chrome,
    onboarding,
    onboardingIcon,
    onboardingText,
    pausedChip,
    restoreButton,
    notice,
    noticeSpinner,
    noticeText,
    live,
    sheet,
    sheetPanel,
    sheetTitle,
    sheetSubtitle,
    sheetBody,
    saveDialog,
    saveInput,
    saveLabel,
    saveError,
    saveTitle,
    saveSubtitle,
    saveButton,
    saveCancel,
    fatal,
    liteNote: null,
  });
}

function wireEvents() {
  document.addEventListener('visibilitychange', handleVisibility);
  window.addEventListener('pageshow', handleVisibility);
  window.addEventListener('resize', () => {
    if (!engine) return;
    engine.resizeIfNeeded();
    if (isPaused() || !shouldAnimate(lifecycle)) renderOnce();
  });
  if (window.visualViewport) {
    window.visualViewport.addEventListener('resize', () => {
      if (engine && isPaused()) renderOnce();
    });
  }
  document.addEventListener('keydown', (event) => {
    if (event.defaultPrevented) return;
    const target = event.target;
    if (target && target.closest && target.closest('input, textarea, select, [contenteditable="true"], dialog')) return;
    if (isUiBlocked()) return;
    if ((event.key === ' ' || event.code === 'Space') && target && target.closest && target.closest('button, summary, a')) return;
    if (event.key === 'Escape' && state.uiHidden) {
      event.preventDefault();
      setUiHidden(false);
    } else if (event.key === ' ' || event.code === 'Space') {
      event.preventDefault();
      togglePause();
    } else if (event.key === 'r' || event.key === 'R') {
      event.preventDefault();
      randomizeWorld();
    } else if (event.key === 'h' || event.key === 'H') {
      event.preventDefault();
      setUiHidden(!state.uiHidden);
    } else if (event.key === 'Escape' && sheetKind) {
      closeSheet();
    }
  });
  window.addEventListener('pagehide', () => {
    flushSettingsSave();
    cancelLoop();
  });
}

// MARK: - Hydration

async function hydrate() {
  const store = await storeReady;
  if (!store) {
    if (!state.onboardingTouched) startOnboarding();
    return;
  }
  const [savedRaw, customRaw, doneRaw] = await Promise.all([
    store.get('settings'),
    store.get('customPresets'),
    store.get('onboardingDone'),
  ]);
  state.customPresets = sanitizeCustomPresets(customRaw);
  const saved = savedRaw ? sanitizeSettings(savedRaw, { customPresets: state.customPresets }) : null;
  const previousVisual = lookSignature(state.settings);
  if (saved) {
    state.settings = saved;
    const visualChanged = lookSignature(saved) !== previousVisual;
    if (visualChanged) {
      applyEngineConfig();
      if (engine) {
        engine.clear();
        reseed();
        if (isPaused()) renderOnce();
      }
    } else {
      applyEngineConfig();
    }
  }
  if (!state.onboardingTouched) {
    state.onboardingDone = Boolean(doneRaw) || state.onboardingDone;
    if (!state.onboardingDone) startOnboarding();
  }
  refreshChrome();
  if (sheetKind) rebuildOpenSheet();
}

function lookSignature(settings) {
  return [
    settings.palette.join(','),
    settings.background,
    settings.background2,
    settings.brush,
    settings.force,
    settings.swirl,
    settings.velocityFade,
    settings.colorFade,
    settings.pressure,
    settings.bloom,
    settings.bloomThreshold,
    settings.speed,
    settings.rainbow,
    settings.stars,
    settings.vignette,
  ].join('|');
}

function rebuildOpenSheet() {
  if (sheetKind === 'worlds') buildWorldsSheet();
  else if (sheetKind === 'modes') buildModesSheet();
  else if (sheetKind === 'settings') buildSettingsSheet();
}

// MARK: - Start

buildDom();
wireEvents();
refreshChrome();
updateEngineNote();
mountEngine();
if (engine) {
  refreshChrome();
  hydrate();
} else {
  hydrate();
}
