import { createI18n, host } from './kit/kit.js';
import { autoCameraAt, clamp, generateCity, headingOf } from './city.js';
import { createAtlantisRenderer } from './render.js';
import { STRINGS } from './strings.js';

const t = createI18n(STRINGS);
document.documentElement.lang = t.locale;
document.title = t('title');

const canvas = document.getElementById('at-canvas');
const autoBtn = document.getElementById('at-auto');
const kicker = document.getElementById('at-kicker');
const titleEl = document.getElementById('at-title');
const statsEl = document.getElementById('at-stats');
const hintEl = document.getElementById('at-hint');

kicker.textContent = t('kicker');
titleEl.textContent = t('place');
canvas.setAttribute('aria-label', t('canvasLabel'));

const city = generateCity('atlantis');
const renderer = createAtlantisRenderer(canvas);
statsEl.textContent = t('stats', { buildings: city.stats.buildings, trees: city.stats.trees });
canvas.setAttribute('aria-label', t('canvasLabel'));

const FLY_SPEED = 15;
const PITCH_MIN = -0.85;
const PITCH_MAX = 0.42;
const YAW_RATE = 0.0042;
const PITCH_RATE = 0.0032;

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

function updateAutoButton() {
  autoBtn.textContent = t('autoFlight');
  autoBtn.setAttribute('aria-pressed', auto ? 'true' : 'false');
  hintEl.textContent = auto ? t('hintAuto') : t('hintManual');
}

if (motionQuery) {
  const onMotionChange = (event) => {
    reduceMotion = event.matches;
    if (reduceMotion && auto) setAuto(false);
  };
  if (typeof motionQuery.addEventListener === 'function') motionQuery.addEventListener('change', onMotionChange);
  else if (typeof motionQuery.addListener === 'function') motionQuery.addListener(onMotionChange);
}

function setAuto(next) {
  auto = Boolean(next);
  if (auto) camera = autoCameraAt(time);
  updateAutoButton();
}

function steer(dx, dy) {
  if (auto) {
    auto = false;
    updateAutoButton();
  }
  camera.yaw -= dx * YAW_RATE;
  camera.pitch = clamp(camera.pitch - dy * PITCH_RATE, PITCH_MIN, PITCH_MAX);
}

autoBtn.addEventListener('click', () => {
  setAuto(!auto);
});

canvas.addEventListener('pointerdown', (event) => {
  drag = { id: event.pointerId, x: event.clientX, y: event.clientY };
  try {
    canvas.setPointerCapture(event.pointerId);
  } catch {
    // pointer capture is optional
  }
});
canvas.addEventListener('pointermove', (event) => {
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
canvas.addEventListener('pointerup', endDrag);
canvas.addEventListener('pointercancel', endDrag);
canvas.addEventListener('lostpointercapture', endDrag);

canvas.addEventListener('keydown', (event) => {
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

function frame(ts) {
  if (!running) return;
  const dt = lastTs ? Math.min(0.05, (ts - lastTs) / 1000) : 0.016;
  lastTs = ts;
  time = (ts - startTs) / 1000;
  if (auto) {
    camera = autoCameraAt(time);
  } else if (!reduceMotion) {
    // Reduced motion keeps manual flight still: drag to look around from here.
    const heading = headingOf(camera.yaw);
    camera.x += heading.x * FLY_SPEED * dt;
    camera.z += heading.z * FLY_SPEED * dt;
  }
  renderer.render(city, camera, time);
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
  if (auto) camera = autoCameraAt(time);
  renderer.render(city, camera, time);
}

updateAutoButton();
renderer.render(city, camera, 0);
startLoop();
window.__atlantis = {
  setAuto,
  setTime,
  isAuto: () => auto,
  isReduced: () => reduceMotion,
  getCamera: () => ({ ...camera }),
  getCity: () => city,
  autoCameraAt,
};
host.ready();

document.addEventListener('visibilitychange', () => {
  if (document.hidden) stopLoop();
  else startLoop();
});
window.addEventListener('pagehide', stopLoop);
