import { createI18n, host } from './kit/kit.js';
import { autoCameraAt, cameraBasis, clamp, generateCity, wrapAngle } from './city.js';
import { createAtlantisRenderer } from './render.js';
import { STRINGS } from './strings.js';

const t = createI18n(STRINGS);
document.documentElement.lang = t.locale;
document.title = t('title');

const appRoot = document.getElementById('app');
const stage = document.getElementById('at-stage');
const autoBtn = document.getElementById('at-auto');
const kicker = document.getElementById('at-kicker');
const titleEl = document.getElementById('at-title');
const statsEl = document.getElementById('at-stats');
const hintEl = document.getElementById('at-hint');

const canvasLabel = t('canvasLabel');
kicker.textContent = t('kicker');
titleEl.textContent = t('place');

const city = generateCity('atlantis');
statsEl.textContent = t('stats', { buildings: city.stats.buildings, trees: city.stats.trees });

const renderer = createAtlantisRenderer(stage, {
  city,
  label: canvasLabel,
  onModeChange: (mode) => {
    appRoot.dataset.renderer = mode;
  },
});
renderer.setLabel(canvasLabel);

const FLY_SPEED = 15;
const PITCH_MIN = -0.9;
const PITCH_MAX = 0.72;
const YAW_RATE = 0.0042;
const PITCH_RATE = 0.0032;
const BLEND_SECONDS = 1.35;

const motionQuery = typeof window.matchMedia === 'function' ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
let reduceMotion = Boolean(motionQuery && motionQuery.matches);

let auto = !reduceMotion;
let camera = autoCameraAt(0);
let time = 0;
let lastTs = 0;
let raf = 0;
let running = false;
let startTs = performance.now();
let drag = null;
let autoBlend = 1;
let blendStart = 0;
let blendFrom = null;
let hintTimer = 0;

function showHint(duration = 4200) {
  if (!hintEl) return;
  hintEl.classList.remove('is-hidden');
  window.clearTimeout(hintTimer);
  hintTimer = window.setTimeout(() => hintEl.classList.add('is-hidden'), duration);
}

function updateAutoButton() {
  autoBtn.textContent = t('autoFlight');
  autoBtn.setAttribute('aria-pressed', auto ? 'true' : 'false');
  hintEl.textContent = auto ? t('hintAuto') : t('hintManual');
}

function blendPoses(from, to, k) {
  const yawDelta = wrapAngle(to.yaw - from.yaw);
  return {
    x: from.x + (to.x - from.x) * k,
    y: from.y + (to.y - from.y) * k,
    z: from.z + (to.z - from.z) * k,
    yaw: to.yaw - yawDelta * (1 - k),
    pitch: from.pitch + (to.pitch - from.pitch) * k,
    roll: (from.roll || 0) + ((to.roll || 0) - (from.roll || 0)) * k,
  };
}

function setAuto(next, { snap = false } = {}) {
  const value = Boolean(next);
  if (value === auto) return;
  auto = value;
  if (auto) {
    if (snap || reduceMotion) {
      camera = autoCameraAt(time);
      autoBlend = 1;
    } else {
      blendFrom = { ...camera };
      blendStart = time;
      autoBlend = 0;
    }
  } else {
    autoBlend = 1;
  }
  updateAutoButton();
  showHint(3600);
}

if (motionQuery) {
  const onMotionChange = (event) => {
    reduceMotion = event.matches;
    if (reduceMotion && auto) setAuto(false, { snap: true });
  };
  if (typeof motionQuery.addEventListener === 'function') motionQuery.addEventListener('change', onMotionChange);
  else if (typeof motionQuery.addListener === 'function') motionQuery.addListener(onMotionChange);
}

function steer(dx, dy) {
  if (auto) {
    auto = false;
    autoBlend = 1;
    updateAutoButton();
    showHint(3600);
  }
  camera.yaw -= dx * YAW_RATE;
  camera.pitch = clamp(camera.pitch - dy * PITCH_RATE, PITCH_MIN, PITCH_MAX);
}

autoBtn.addEventListener('click', () => {
  setAuto(!auto);
});

stage.addEventListener('pointerdown', (event) => {
  drag = { id: event.pointerId, x: event.clientX, y: event.clientY };
  try {
    stage.setPointerCapture(event.pointerId);
  } catch {
    // pointer capture is optional
  }
});
stage.addEventListener('pointermove', (event) => {
  if (!drag || drag.id !== event.pointerId) return;
  const dx = event.clientX - drag.x;
  const dy = event.clientY - drag.y;
  drag.x = event.clientX;
  drag.y = event.clientY;
  if (dx || dy) steer(dx, dy);
});
function endDrag(event) {
  if (drag && drag.id === event.pointerId) drag = null;
}
stage.addEventListener('pointerup', endDrag);
stage.addEventListener('pointercancel', endDrag);
stage.addEventListener('lostpointercapture', endDrag);

stage.addEventListener('keydown', (event) => {
  const step = 16;
  let handled = true;
  switch (event.key) {
    case 'ArrowLeft':
    case 'a':
    case 'A':
      steer(-step, 0);
      break;
    case 'ArrowRight':
    case 'd':
    case 'D':
      steer(step, 0);
      break;
    case 'ArrowUp':
    case 'w':
    case 'W':
      steer(0, -step);
      break;
    case 'ArrowDown':
    case 's':
    case 'S':
      steer(0, step);
      break;
    default:
      handled = false;
  }
  if (handled) event.preventDefault();
});

function applyAutoPose() {
  const target = autoCameraAt(time);
  if (autoBlend >= 1) {
    camera = target;
    return;
  }
  const k = clamp((time - blendStart) / BLEND_SECONDS, 0, 1);
  const eased = k * k * (3 - 2 * k);
  camera = blendPoses(blendFrom || target, target, eased);
  if (k >= 1) {
    autoBlend = 1;
    camera = target;
  }
}

function applyManualMovement(dt) {
  const forward = cameraBasis(camera).forward;
  camera.x += forward[0] * FLY_SPEED * dt;
  camera.y += forward[1] * FLY_SPEED * dt;
  camera.z += forward[2] * FLY_SPEED * dt;
  const radius = Math.hypot(camera.x, camera.z);
  const maxRadius = 126;
  if (radius > maxRadius) {
    camera.x *= maxRadius / radius;
    camera.z *= maxRadius / radius;
  }
  camera.y = clamp(camera.y, 3.6, 58);
  camera.roll = (camera.roll || 0) * Math.max(0, 1 - dt * 3.2);
}

function ambientTime(value) {
  // Reduced motion still keeps the diorama alive, at a quarter of the pace.
  return reduceMotion ? value * 0.25 : value;
}

function frame(ts) {
  if (!running) return;
  const dt = lastTs ? Math.min(0.05, Math.max(0, (ts - lastTs) / 1000)) : 0.016;
  lastTs = ts;
  time = Math.max(0, (ts - startTs) / 1000);
  if (auto) applyAutoPose();
  else if (!reduceMotion) applyManualMovement(dt);
  renderer.render(camera, ambientTime(time));
  if (renderer.setFrameTime) renderer.setFrameTime(dt * 1000);
  raf = requestAnimationFrame(frame);
}

function startLoop() {
  if (running) return;
  running = true;
  lastTs = 0;
  startTs = performance.now() - time * 1000;
  raf = requestAnimationFrame(frame);
}

function stopLoop() {
  running = false;
  cancelAnimationFrame(raf);
}

function setTime(seconds) {
  time = Math.max(0, Number(seconds) || 0);
  startTs = performance.now() - time * 1000;
  if (auto) {
    camera = autoCameraAt(time);
    autoBlend = 1;
  }
  renderer.render(camera, ambientTime(time));
}

updateAutoButton();
renderer.render(camera, 0);
showHint(5200);
startLoop();

window.__atlantis = {
  setAuto: (next) => setAuto(next, { snap: true }),
  setTime,
  isAuto: () => auto,
  isReduced: () => reduceMotion,
  getCamera: () => ({ ...camera }),
  getCity: () => city,
  getRenderer: () => renderer.getInfo(),
  getMode: () => renderer.getMode(),
  autoCameraAt,
};
host.ready();

document.addEventListener('visibilitychange', () => {
  if (document.hidden) stopLoop();
  else startLoop();
});
window.addEventListener('pagehide', stopLoop);
