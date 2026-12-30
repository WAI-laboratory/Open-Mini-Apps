import { createI18n, host } from './kit/kit.js';
import {
  SEEDS,
  WALK_SPEED,
  cameraAt,
  clampLook,
  damp,
  normalizeSeed,
} from './street.js';
import { createNightRenderer } from './render.js';
import { STRINGS } from './strings.js';

const t = createI18n(STRINGS);
document.documentElement.lang = t.locale;
document.title = t('title');

const canvas = document.getElementById('ns-canvas');
const kicker = document.getElementById('ns-kicker');
const titleEl = document.getElementById('ns-title');
const subEl = document.getElementById('ns-sub');
const hintEl = document.getElementById('ns-hint');
const walkBtn = document.getElementById('ns-walk');
const freshBtn = document.getElementById('ns-fresh');

kicker.textContent = t('kicker');
titleEl.textContent = t('place');
hintEl.textContent = t('hint');
freshBtn.textContent = t('fresh');
canvas.setAttribute('aria-label', t('canvasLabel'));

const renderer = createNightRenderer(canvas);

function initialSeed() {
  try {
    const query = new URLSearchParams(location.search);
    const given = query.get('seed');
    if (given) return normalizeSeed(given);
  } catch {
    // no URL parameters
  }
  return 'rain';
}

const motionQuery = typeof window.matchMedia === 'function' ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
let reduceMotion = Boolean(motionQuery && motionQuery.matches);

let seed = initialSeed();
let z = 0;
let yaw = 0;
let lookTarget = 0;
let lookHold = 0;
let paused = reduceMotion;
let dragging = null;
let time = 0;
let lastTs = 0;
let raf = 0;
let running = false;

if (motionQuery) {
  const onMotionChange = (event) => {
    reduceMotion = event.matches;
    if (reduceMotion) setPaused(true);
  };
  if (typeof motionQuery.addEventListener === 'function') motionQuery.addEventListener('change', onMotionChange);
  else if (typeof motionQuery.addListener === 'function') motionQuery.addListener(onMotionChange);
}

function updateTexts() {
  subEl.textContent = t('seedLine', { seed });
  walkBtn.textContent = paused ? t('walk') : t('pause');
}

function setSeed(next) {
  seed = normalizeSeed(next);
  z = 0;
  yaw = 0;
  lookTarget = 0;
  lookHold = 0;
  updateTexts();
}

function setPaused(next) {
  paused = Boolean(next);
  updateTexts();
}

function nudgeLook(delta) {
  lookHold = 1.15;
  lookTarget = clampLook(lookTarget + delta);
}

walkBtn.addEventListener('click', () => {
  setPaused(!paused);
});

freshBtn.addEventListener('click', () => {
  const choices = SEEDS.filter((name) => name !== seed);
  const next = choices[Math.floor(Math.random() * choices.length)] || 'rain';
  setSeed(next);
});

canvas.addEventListener('pointerdown', (event) => {
  dragging = { id: event.pointerId, x: event.clientX };
  lookHold = 0;
  try {
    canvas.setPointerCapture(event.pointerId);
  } catch {
    // pointer capture is optional
  }
});
canvas.addEventListener('pointermove', (event) => {
  if (!dragging || dragging.id !== event.pointerId) return;
  const dx = event.clientX - dragging.x;
  dragging.x = event.clientX;
  lookTarget = clampLook(lookTarget + dx * 0.0045);
});
function endDrag(event) {
  if (dragging && dragging.id === event.pointerId) dragging = null;
}
canvas.addEventListener('pointerup', endDrag);
canvas.addEventListener('pointercancel', endDrag);
canvas.addEventListener('lostpointercapture', endDrag);

canvas.addEventListener('keydown', (event) => {
  if (event.key === 'ArrowLeft' || event.key === 'a' || event.key === 'A') {
    nudgeLook(-0.55);
    event.preventDefault();
  } else if (event.key === 'ArrowRight' || event.key === 'd' || event.key === 'D') {
    nudgeLook(0.55);
    event.preventDefault();
  } else if (event.key === ' ') {
    setPaused(!paused);
    event.preventDefault();
  }
});

function frame(ts) {
  if (!running) return;
  const dt = lastTs ? Math.min(0.05, (ts - lastTs) / 1000) : 0.016;
  lastTs = ts;
  if (!paused) z += WALK_SPEED * dt;
  // With reduced motion, pausing freezes rain, cars and neon too.
  const frozen = reduceMotion && paused;
  if (!frozen) time += dt;
  if (lookHold > 0) {
    if (lookHold !== Infinity) lookHold = Math.max(0, lookHold - dt);
  } else if (!dragging) {
    lookTarget = damp(lookTarget, 0, 1.5, dt);
    if (Math.abs(lookTarget) < 0.002) lookTarget = 0;
  }
  yaw = damp(yaw, lookTarget, 11, dt);
  renderer.render(seed, cameraAt(z, yaw), time, frozen ? 0 : dt);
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

updateTexts();
renderer.render(seed, cameraAt(z, yaw), 0, 0.016);
startLoop();

window.__nightStreet = {
  getState: () => ({ seed, z, yaw, paused, reduced: reduceMotion }),
  setSeed,
  setPaused,
  setView: (view) => {
    if (view.seed !== undefined) seed = normalizeSeed(view.seed);
    if (view.z !== undefined) z = Number(view.z) || 0;
    if (view.look !== undefined) {
      lookTarget = clampLook(Number(view.look) || 0);
      yaw = lookTarget;
      lookHold = view.hold ? Infinity : 0;
    }
    updateTexts();
  },
};
host.ready();

document.addEventListener('visibilitychange', () => {
  if (document.hidden) stopLoop();
  else startLoop();
});
window.addEventListener('pagehide', stopLoop);
