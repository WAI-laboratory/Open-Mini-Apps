import { copyText, createI18n, host } from './kit/kit.js';
import {
  MAX_SEED_LENGTH,
  dailySeedWord,
  decodeLaunchSeed,
  generateCity,
  normalizeSeed,
  rgba,
  shuffleSeedWord,
} from './city.js';
import { createCityRenderer } from './render.js';
import { canvasToPngBlob, composeCityPhoto } from './photo.js';
import { blobToBase64, deliverFile, photoFilename } from './deliver.js';
import { STRINGS } from './strings.js';

const t = createI18n(STRINGS);
document.documentElement.lang = t.locale;
document.title = t('title');

const root = document.getElementById('app');
const canvas = document.getElementById('sc-canvas');
const sky = root.querySelector('.sc-sky');
const sun = document.getElementById('sc-sun');
const kicker = document.getElementById('sc-kicker');
const fieldLabel = document.getElementById('sc-input-label');
const autoBtn = document.getElementById('sc-auto');
const titleEl = document.getElementById('sc-title');
const statsEl = document.getElementById('sc-stats');
const fallbackEl = document.getElementById('sc-fallback');
const formEl = document.getElementById('sc-form');
const inputEl = document.getElementById('sc-input');
const buildBtn = document.getElementById('sc-build');
const todayBtn = document.getElementById('sc-today');
const shuffleBtn = document.getElementById('sc-shuffle');
const shareBtn = document.getElementById('sc-share');
const saveBtn = document.getElementById('sc-save');
const hintEl = document.getElementById('sc-hint');
const toastEl = document.getElementById('sc-toast');

kicker.textContent = t('kicker');
buildBtn.textContent = t('build');
todayBtn.textContent = t('today');
shuffleBtn.textContent = t('shuffle');
shareBtn.textContent = t('share');
saveBtn.textContent = t('save');
hintEl.textContent = t('hint');
fieldLabel.textContent = t('inputLabel');
inputEl.placeholder = t('placeholder');
fallbackEl.textContent = t('webglMissing');

const todayWord = dailySeedWord();
const numberFormat = new Intl.NumberFormat(t.locale);
const formatNumber = (value) => numberFormat.format(value);

const MIN_DISTANCE = 150;
const MAX_DISTANCE = 480;
const DEFAULT_ELEVATION = 0.5;
const DEFAULT_DISTANCE = 300;

let city = null;
let renderer = null;
let camera = { azimuth: 0, elevation: DEFAULT_ELEVATION, distance: DEFAULT_DISTANCE };
let busy = false;
let toastTimer = 0;
let raf = 0;
let running = false;
let lastTs = 0;
let startTs = performance.now();
let lastInteraction = 0;
let pinchStart = 0;
const pointers = new Map();

const motionQuery = typeof window.matchMedia === 'function' ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
let reduceMotion = Boolean(motionQuery && motionQuery.matches);
let autoRotate = !reduceMotion;
let focusPaused = false;
if (motionQuery) {
  const onMotionChange = (event) => {
    reduceMotion = event.matches;
    if (reduceMotion) autoRotate = false;
    updateAutoButton();
  };
  if (typeof motionQuery.addEventListener === 'function') motionQuery.addEventListener('change', onMotionChange);
  else if (typeof motionQuery.addListener === 'function') motionQuery.addListener(onMotionChange);
}

function updateAutoButton() {
  autoBtn.textContent = autoRotate ? t('pauseSpin') : t('resumeSpin');
  autoBtn.setAttribute('aria-pressed', autoRotate ? 'true' : 'false');
}

updateAutoButton();

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function showToast(message) {
  if (!message) return;
  toastEl.textContent = message;
  toastEl.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toastEl.hidden = true;
  }, 3200);
}

function setBusy(next) {
  busy = next;
  shareBtn.disabled = next;
  saveBtn.disabled = next;
  shareBtn.setAttribute('aria-busy', next ? 'true' : 'false');
  saveBtn.setAttribute('aria-busy', next ? 'true' : 'false');
}

function showFallback() {
  renderer = null;
  root.classList.add('no-webgl');
  fallbackEl.hidden = false;
}

try {
  renderer = createCityRenderer(canvas);
} catch {
  renderer = null;
}
if (!renderer) showFallback();

function applyTheme(theme) {
  sky.style.background = `linear-gradient(180deg, ${theme.skyTop} 0%, ${theme.skyMid} 8%, ${theme.horizon} 18%, ${theme.horizon} 100%)`;
  sun.style.left = theme.sunX;
  sun.style.top = theme.sunY;
  sun.style.background = `radial-gradient(circle, ${theme.sun} 0%, ${rgba(theme.sun, 0.55)} 15%, ${rgba(theme.sun, 0.16)} 40%, ${rgba(theme.sun, 0)} 68%)`;
}

function renderOnce() {
  if (!renderer || !city) return;
  try {
    renderer.render(camera, reduceMotion ? 0 : (performance.now() - startTs) / 1000);
  } catch {
    showFallback();
  }
}

function setSeed(raw, { updateInput = true } = {}) {
  let next;
  try {
    next = generateCity(normalizeSeed(raw).slice(0, MAX_SEED_LENGTH) || todayWord);
  } catch {
    return;
  }
  city = next;
  if (updateInput) inputEl.value = city.seed;
  titleEl.textContent = city.seed;
  canvas.setAttribute('aria-label', t('canvasLabel', { seed: city.seed }));
  statsEl.textContent = t('stats', {
    buildings: formatNumber(city.stats.buildings),
    tallest: formatNumber(city.stats.tallest),
    people: formatNumber(city.stats.population),
  });
  applyTheme(city.theme);
  camera = { azimuth: city.camera.azimuth, elevation: DEFAULT_ELEVATION, distance: DEFAULT_DISTANCE };
  pointers.clear();
  pinchStart = 0;
  lastInteraction = performance.now();
  if (renderer) {
    try {
      renderer.setCity(city);
    } catch {
      showFallback();
    }
  }
  renderOnce();
}

// ------------------------------------------------------------ camera loop

function frame(ts) {
  if (!running) return;
  const dt = lastTs ? Math.min(0.05, (ts - lastTs) / 1000) : 0.016;
  lastTs = ts;
  if (autoRotate && !focusPaused && pointers.size === 0 && ts - lastInteraction > 2200) {
    camera.azimuth += dt * 0.045;
  }
  if (renderer && city) {
    try {
      renderer.render(camera, reduceMotion ? 0 : (ts - startTs) / 1000);
    } catch {
      showFallback();
    }
  }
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

function pointerGap() {
  const values = [...pointers.values()];
  if (values.length < 2) return 0;
  return Math.hypot(values[0].x - values[1].x, values[0].y - values[1].y);
}

canvas.addEventListener('pointerdown', (event) => {
  pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
  lastInteraction = performance.now();
  try {
    canvas.setPointerCapture(event.pointerId);
  } catch {
    // capture is optional
  }
  if (pointers.size === 2) pinchStart = pointerGap();
});

canvas.addEventListener('pointermove', (event) => {
  const previous = pointers.get(event.pointerId);
  if (!previous) return;
  const current = { x: event.clientX, y: event.clientY };
  pointers.set(event.pointerId, current);
  lastInteraction = performance.now();
  if (pointers.size === 1) {
    const dx = current.x - previous.x;
    const dy = current.y - previous.y;
    camera.azimuth -= dx * 0.006;
    camera.elevation = clamp(camera.elevation - dy * 0.004, 0.16, 1.02);
  } else if (pointers.size === 2) {
    const gap = pointerGap();
    if (pinchStart > 0 && gap > 0) {
      camera.distance = clamp(camera.distance * (pinchStart / gap), MIN_DISTANCE, MAX_DISTANCE);
    }
    pinchStart = gap;
  }
});

function endPointer(event) {
  pointers.delete(event.pointerId);
  pinchStart = pointers.size >= 2 ? pointerGap() : 0;
  lastInteraction = performance.now();
}

canvas.addEventListener('pointerup', endPointer);
canvas.addEventListener('pointercancel', endPointer);
canvas.addEventListener('lostpointercapture', endPointer);
canvas.addEventListener(
  'wheel',
  (event) => {
    event.preventDefault();
    camera.distance = clamp(camera.distance * Math.exp(event.deltaY * 0.0012), MIN_DISTANCE, MAX_DISTANCE);
    lastInteraction = performance.now();
  },
  { passive: false },
);
canvas.addEventListener('keydown', (event) => {
  let handled = true;
  switch (event.key) {
    case 'ArrowLeft':
      camera.azimuth -= 0.12;
      break;
    case 'ArrowRight':
      camera.azimuth += 0.12;
      break;
    case 'ArrowUp':
      camera.elevation = clamp(camera.elevation + 0.06, 0.16, 1.02);
      break;
    case 'ArrowDown':
      camera.elevation = clamp(camera.elevation - 0.06, 0.16, 1.02);
      break;
    case '+':
    case '=':
      camera.distance = clamp(camera.distance * 0.92, MIN_DISTANCE, MAX_DISTANCE);
      break;
    case '-':
    case '_':
      camera.distance = clamp(camera.distance * 1.08, MIN_DISTANCE, MAX_DISTANCE);
      break;
    default:
      handled = false;
  }
  if (handled) {
    event.preventDefault();
    lastInteraction = performance.now();
  }
});

// ------------------------------------------------------------ photo and share

function currentPhotoBlob() {
  if (!city || !renderer) return Promise.resolve(null);
  renderOnce();
  const photo = composeCityPhoto(canvas, city.theme);
  return canvasToPngBlob(photo);
}

async function savePhoto() {
  if (busy || !city) return;
  setBusy(true);
  try {
    const blob = await currentPhotoBlob();
    if (!blob) {
      showToast(t('photoFailed'));
      return;
    }
    const result = await deliverFile(blob, photoFilename(city.seed));
    if (result === 'ok') showToast(t('photoSaved'));
    else if (result === 'failed') showToast(t('photoFailed'));
  } catch {
    showToast(t('photoFailed'));
  } finally {
    setBusy(false);
  }
}

function fallbackLink() {
  const base = `${String(host.platformOrigin || 'https://sobabear.com').replace(/\/$/, '')}/mini-apps/seed-city`;
  return `${base}?seed=${encodeURIComponent(city.seed)}`;
}

async function shareCity() {
  if (busy || !city) return;
  setBusy(true);
  try {
    const native = typeof window !== 'undefined' ? window.SnapnoteMiniApp : undefined;
    const can = (operation) => Boolean(native?.capabilities?.includes(operation));
    let link = fallbackLink();
    if (can('share.appLink')) {
      try {
        const result = await native.share.appLink({ path: '/city', params: { seed: city.seed } });
        if (result && result.status === 'ok' && result.value && result.value.url) link = result.value.url;
      } catch {
        // keep the plain link
      }
    }
    const text = t('shareText', { seed: city.seed, buildings: formatNumber(city.stats.buildings) });
    const blob = await currentPhotoBlob();

    if (can('share.compose')) {
      try {
        const payload = { text, url: link };
        if (blob && blob.size <= 5 * 1024 * 1024) {
          payload.files = [{ name: photoFilename(city.seed), mimeType: 'image/png', data: await blobToBase64(blob) }];
        }
        const result = await native.share.compose(payload);
        if (result && (result.status === 'ok' || result.status === 'cancelled')) return;
      } catch {
        // fall through to the web paths
      }
    }
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        if (blob && typeof navigator.canShare === 'function') {
          const file = new File([blob], photoFilename(city.seed), { type: 'image/png' });
          if (navigator.canShare({ files: [file] })) {
            await navigator.share({ text, files: [file] });
            return;
          }
        }
        await navigator.share({ text, url: link });
        return;
      } catch (error) {
        if (error && error.name === 'AbortError') return;
      }
    }
    const copied = await copyText(`${text}\n${link}`);
    showToast(copied ? t('copied') : t('shareFailed'));
  } catch {
    showToast(t('shareFailed'));
  } finally {
    setBusy(false);
  }
}

// ------------------------------------------------------------ launch context

async function initialSeed() {
  const native = typeof window !== 'undefined' ? window.SnapnoteMiniApp : undefined;
  if (native?.capabilities?.includes('launch.context')) {
    try {
      const context = await native.launch.getContext();
      if (context && context.status === 'ok' && context.value && context.value.params && context.value.params.seed !== undefined) {
        return String(context.value.params.seed);
      }
    } catch {
      // fall back to the page URL
    }
  }
  try {
    const query = new URLSearchParams(location.search);
    const direct = query.get('seed');
    if (direct) return direct;
    const launch = query.get('launch');
    if (launch) return decodeLaunchSeed(launch);
  } catch {
    // no URL parameters
  }
  return '';
}

function watchLaunch() {
  const native = typeof window !== 'undefined' ? window.SnapnoteMiniApp : undefined;
  if (typeof native?.on === 'function' && native?.capabilities?.includes('launch.context')) {
    native.on('launch', (context) => {
      const seed = context && context.params ? context.params.seed : undefined;
      if (seed !== undefined && seed !== null) setSeed(String(seed));
    });
  }
}

// ------------------------------------------------------------ boot

formEl.addEventListener('submit', (event) => {
  event.preventDefault();
  const clean = normalizeSeed(inputEl.value);
  if (!clean) {
    inputEl.value = todayWord;
    setSeed(todayWord);
  } else {
    setSeed(clean);
  }
  inputEl.blur();
});
todayBtn.addEventListener('click', () => {
  setSeed(todayWord);
  inputEl.blur();
});
shuffleBtn.addEventListener('click', () => {
  setSeed(shuffleSeedWord(city ? city.seed : ''));
  inputEl.blur();
});
shareBtn.addEventListener('click', () => {
  shareCity();
});
saveBtn.addEventListener('click', () => {
  savePhoto();
});
inputEl.addEventListener('focus', () => {
  try {
    inputEl.select();
  } catch {
    // selection is a convenience
  }
});
autoBtn.addEventListener('click', () => {
  autoRotate = !autoRotate;
  lastInteraction = performance.now();
  updateAutoButton();
});
const syncFocusPause = () => {
  const active = document.activeElement;
  focusPaused = Boolean(active && active !== autoBtn && active !== canvas && root.contains(active));
};
root.addEventListener('focusin', syncFocusPause);
root.addEventListener('focusout', () => {
  setTimeout(syncFocusPause, 0);
});

startTs = performance.now();
const bootSeed = await initialSeed();
setSeed(bootSeed || todayWord);
watchLaunch();
startLoop();
window.__seedCity = {
  setSeed: (seed) => setSeed(seed),
  getCity: () => city,
  getCamera: () => ({ ...camera }),
  hasRenderer: () => Boolean(renderer),
  getMotion: () => ({ autoRotate, focusPaused, reduceMotion }),
};
host.ready();

document.addEventListener('visibilitychange', () => {
  if (document.hidden) stopLoop();
  else startLoop();
});
window.addEventListener('pagehide', () => stopLoop());
