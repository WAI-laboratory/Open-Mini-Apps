import { createI18n, host } from './kit/kit.js';
import {
  SEEDS,
  WALK_SPEED,
  cameraAt,
  normalizeSeed,
} from './street.js';
import { createWebGLRenderer } from './render-gl.js';
import { create2dRenderer } from './render.js';
import {
  advanceCamera,
  beginCameraDrag,
  createWalkCamera,
  dragCamera,
  endCameraDrag,
  nudgeCamera,
  setCameraYaw,
} from './camera.js';
import { STRINGS } from './strings.js';

const t = createI18n(STRINGS);
document.documentElement.lang = t.locale;
document.title = t('title');

const app = document.getElementById('app');
const hudEl = document.getElementById('ns-hud');
const kicker = document.getElementById('ns-kicker');
const titleEl = document.getElementById('ns-title');
const subEl = document.getElementById('ns-sub');
const hintEl = document.getElementById('ns-hint');
const walkBtn = document.getElementById('ns-walk');
const freshBtn = document.getElementById('ns-fresh');
let canvas = document.getElementById('ns-canvas');

kicker.textContent = t('kicker');
titleEl.textContent = t('place');
hintEl.textContent = t('hint');
freshBtn.textContent = t('fresh');
canvas.setAttribute('aria-label', t('canvasLabel'));

const params = (() => {
  try {
    return new URLSearchParams(location.search);
  } catch {
    return new URLSearchParams();
  }
})();
const force2d = params.get('renderer') === '2d';

function initialSeed() {
  const given = params.get('seed');
  if (given) return normalizeSeed(given);
  return 'rain';
}

const motionQuery = typeof window.matchMedia === 'function' ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
let reduceMotion = Boolean(motionQuery && motionQuery.matches);

let seed = initialSeed();
let z = 0;
let paused = reduceMotion;
let dragging = null;
let time = 0;
let lastTs = 0;
let raf = 0;
let running = false;
let sceneDirty = true;
let lastGlError = '';
let renderer = null;
const camState = createWalkCamera();

// ------------------------------------------------------------ HUD auto-hide

const HUD_HIDE_MS = 3600;
let hudTimer = 0;
let hudVisible = true;

function clearHudTimer() {
  if (hudTimer) {
    clearTimeout(hudTimer);
    hudTimer = 0;
  }
}

function scheduleHudHide() {
  clearHudTimer();
  if (paused) return;
  hudTimer = setTimeout(() => {
    hudTimer = 0;
    if (!paused) {
      hudVisible = false;
      hudEl.dataset.visible = 'false';
    }
  }, HUD_HIDE_MS);
}

function revealHud() {
  clearHudTimer();
  if (!hudVisible) {
    hudVisible = true;
    hudEl.dataset.visible = 'true';
  }
  scheduleHudHide();
}

function forceHudVisible() {
  clearHudTimer();
  hudVisible = true;
  hudEl.dataset.visible = 'true';
}

// ------------------------------------------------------------ renderer mounting

function finishDrag(pointerId) {
  if (dragging && (pointerId === undefined || dragging.id === pointerId)) {
    dragging = null;
    endCameraDrag(camState);
    sceneDirty = true;
  }
}

function bindCanvasEvents(node) {
  node.addEventListener('pointerdown', (event) => {
    if (event.button !== undefined && event.button !== 0) return;
    dragging = { id: event.pointerId, x: event.clientX };
    beginCameraDrag(camState);
    sceneDirty = true;
    try {
      node.setPointerCapture(event.pointerId);
    } catch {
      // pointer capture is optional; window-level pointerup still ends the drag
    }
    revealHud();
  });
  node.addEventListener('pointermove', (event) => {
    if (!dragging || dragging.id !== event.pointerId) return;
    const dx = event.clientX - dragging.x;
    dragging.x = event.clientX;
    dragCamera(camState, dx);
    sceneDirty = true;
  });
  const endDrag = (event) => finishDrag(event.pointerId);
  node.addEventListener('pointerup', endDrag);
  node.addEventListener('pointercancel', endDrag);
  node.addEventListener('lostpointercapture', endDrag);
  node.addEventListener('keydown', (event) => {
    if (event.key === 'ArrowLeft' || event.key === 'a' || event.key === 'A') {
      nudgeCamera(camState, -0.55);
      sceneDirty = true;
      revealHud();
      event.preventDefault();
    } else if (event.key === 'ArrowRight' || event.key === 'd' || event.key === 'D') {
      nudgeCamera(camState, 0.55);
      sceneDirty = true;
      revealHud();
      event.preventDefault();
    } else if (event.key === ' ') {
      setPaused(!paused);
      event.preventDefault();
    }
  });
}

function switchToFallback() {
  if (renderer && renderer.kind === 'canvas2d') return;
  clearHudTimer();
  const oldCanvas = canvas;
  const fresh = oldCanvas.cloneNode(false);
  fresh.removeAttribute('width');
  fresh.removeAttribute('height');
  oldCanvas.replaceWith(fresh);
  canvas = fresh;
  dragging = null;
  try {
    renderer?.dispose?.();
  } catch {
    // the old GL context is already going away
  }
  renderer = create2dRenderer(canvas);
  app.dataset.renderer = 'canvas2d';
  bindCanvasEvents(canvas);
  sceneDirty = true;
  revealHud();
}

function mountRenderer() {
  if (!force2d) {
    const glRenderer = createWebGLRenderer(canvas, {
      onFallback: () => switchToFallback(),
      onError: (error) => {
        lastGlError = String((error && error.message) || error || 'webgl unavailable');
      },
    });
    if (glRenderer) {
      renderer = glRenderer;
      app.dataset.renderer = 'webgl2';
      bindCanvasEvents(canvas);
      sceneDirty = true;
      return;
    }
  }
  switchToFallback();
}

// ------------------------------------------------------------ UI and state

function updateTexts() {
  subEl.textContent = t('seedLine', { seed });
  walkBtn.textContent = paused ? t('walk') : t('pause');
}

function setSeed(next) {
  seed = normalizeSeed(next);
  z = 0;
  setCameraYaw(camState, 0);
  sceneDirty = true;
  updateTexts();
  revealHud();
}

function setPaused(next) {
  paused = Boolean(next);
  sceneDirty = true;
  updateTexts();
  if (paused) forceHudVisible();
  else revealHud();
}

walkBtn.addEventListener('click', () => {
  setPaused(!paused);
});

freshBtn.addEventListener('click', () => {
  const choices = SEEDS.filter((name) => name !== seed);
  const next = choices[Math.floor(Math.random() * choices.length)] || 'rain';
  setSeed(next);
});

// A drag must not stick if pointer capture is unavailable and the pointer is
// released outside the canvas.
window.addEventListener('pointerup', (event) => finishDrag(event.pointerId));
window.addEventListener('pointercancel', (event) => finishDrag(event.pointerId));
window.addEventListener('blur', () => finishDrag(undefined));

// Any pointer/keyboard activity reveals the HUD and restarts its idle timer.
app.addEventListener('pointermove', revealHud, { passive: true });
app.addEventListener('pointerdown', revealHud, { passive: true });
app.addEventListener('keydown', revealHud);
app.addEventListener('focusin', (event) => {
  if (event.target !== canvas) revealHud();
});
app.addEventListener('focusout', () => {
  setTimeout(revealHud, 0);
});

if (motionQuery) {
  const onMotionChange = (event) => {
    reduceMotion = event.matches;
    if (reduceMotion) setPaused(true);
    sceneDirty = true;
  };
  if (typeof motionQuery.addEventListener === 'function') motionQuery.addEventListener('change', onMotionChange);
  else if (typeof motionQuery.addListener === 'function') motionQuery.addListener(onMotionChange);
}

// ------------------------------------------------------------ frame loop

function frame(ts) {
  if (!running) return;
  raf = requestAnimationFrame(frame);
  const dt = lastTs ? Math.min(0.05, (ts - lastTs) / 1000) : 0.016;
  lastTs = ts;
  if (!paused) z += WALK_SPEED * dt;
  // Pause only stops walking, like v1: rain, cars and sign flicker keep their
  // clock running. Reduced motion + pause freezes the whole scene.
  const frozen = reduceMotion && paused;
  if (!frozen) time += dt;
  advanceCamera(camState, dt, { dragging: Boolean(dragging), walking: !paused, reduceMotion });
  const settling =
    Math.abs(camState.yaw - camState.yawTarget) > 0.0005 ||
    Math.abs(camState.yawVel) > 0.001 ||
    camState.bobAmp > 0.003;
  if (renderer && (!frozen || sceneDirty || dragging || settling)) {
    try {
      renderer.render(seed, cameraAt(z, camState.yaw, camState), time, dt, {
        paused,
        reduceMotion,
        active: !paused,
      });
      sceneDirty = false;
    } catch (error) {
      lastGlError = String((error && error.message) || error || 'render error');
      if (renderer.kind === 'webgl2') switchToFallback();
    }
  }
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

mountRenderer();
updateTexts();
renderer.render(seed, cameraAt(z, camState.yaw, camState), 0, 0.016, { paused, reduceMotion, active: false });
sceneDirty = false;
forceHudVisible();
if (!paused) scheduleHudHide();
startLoop();

window.__nightStreet = {
  getState: () => ({
    seed,
    z,
    time,
    yaw: camState.yaw,
    look: camState.yawTarget,
    paused,
    reduced: reduceMotion,
    renderer: renderer.kind,
    hudVisible,
    bobAmp: camState.bobAmp,
    quality: typeof renderer.getQuality === 'function' ? renderer.getQuality() : null,
    glError: lastGlError || null,
  }),
  setSeed,
  setPaused,
  setView: (view) => {
    if (view.seed !== undefined) seed = normalizeSeed(view.seed);
    if (view.z !== undefined) z = Number(view.z) || 0;
    if (view.look !== undefined) setCameraYaw(camState, Number(view.look) || 0, Boolean(view.hold));
    if (view.paused !== undefined) paused = Boolean(view.paused);
    sceneDirty = true;
    updateTexts();
    if (view.hud === false) {
      clearHudTimer();
      hudVisible = false;
      hudEl.dataset.visible = 'false';
    } else if (view.hud === true) {
      forceHudVisible();
    }
  },
};
host.ready();

window.addEventListener('resize', () => {
  sceneDirty = true;
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    stopLoop();
    clearHudTimer();
  } else {
    lastTs = 0;
    sceneDirty = true;
    startLoop();
    if (!paused) revealHud();
  }
});
window.addEventListener('pagehide', stopLoop);
