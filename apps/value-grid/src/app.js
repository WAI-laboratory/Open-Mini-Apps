import { createI18n, h, header, host, render, segments } from './kit/kit.js';
import { openStore } from './kit/store.js';
import { STRINGS } from './strings.js';
import { cleanSettings } from './settings.js';
import { fitWithin } from './values.js';
import { drawSample } from './sample.js';

const t = createI18n(STRINGS);
document.title = t('title');

/** The working canvas never exceeds this edge; the photo lives in memory only. */
const MAX_EDGE = 1600;
const root = document.getElementById('app');
const fileInput = document.getElementById('photo-input');
const bridge = window.SnapnoteMiniApp;
const has = (operation) => bridge?.capabilities?.includes(operation) ?? false;

const store = await openStore({ schema: 1, keys: ['settings'] });
const settings = cleanSettings(await store.get('settings'), host.measurementSystem);

/** The loaded working canvas: { canvas, width, height, kind: 'sample' | 'photo' } or null. */
let photo = null;
let loading = false;
let errorMessage = '';

// --- Saving settings -------------------------------------------------------

let saveTimer = 0;

function flushSave() {
  if (saveTimer) {
    clearTimeout(saveTimer);
    saveTimer = 0;
  }
  store.set('settings', settings).catch(() => {});
}

function queueSave() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(flushSave, 150);
}

window.addEventListener('pagehide', () => {
  if (saveTimer) flushSave();
});

root.addEventListener('change', () => {
  if (saveTimer) flushSave();
});

// --- Photo pipeline -------------------------------------------------------

function decodeImage(url) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('decode'));
    image.src = url;
  });
}

/** Draws a decoded source onto the working canvas at the capped edge. */
function setPhotoFromSource(source, sourceWidth, sourceHeight, kind) {
  const size = fitWithin(sourceWidth, sourceHeight, MAX_EDGE);
  if (!size) throw new Error('size');
  const canvas = document.createElement('canvas');
  canvas.width = size.width;
  canvas.height = size.height;
  const context = canvas.getContext('2d');
  context.imageSmoothingEnabled = true;
  context.imageSmoothingQuality = 'high';
  context.drawImage(source, 0, 0, size.width, size.height);
  photo = { canvas, width: size.width, height: size.height, kind };
}

async function openBrowserFile(file) {
  const url = URL.createObjectURL(file);
  try {
    const image = await decodeImage(url);
    setPhotoFromSource(image, image.naturalWidth, image.naturalHeight, 'photo');
    return '';
  } catch {
    return t('pickFailed');
  } finally {
    URL.revokeObjectURL(url);
  }
}

function pickErrorText(response) {
  const status = String(response?.status || '');
  const code = String(response?.code || '');
  if (status === 'unsupported' || status === 'unavailable' || /unsupported|unavailable|not[_-]?supported/i.test(code)) {
    return t('pickUnsupported');
  }
  return t('pickFailed');
}

/**
 * Runs one photo load behind the loading state. The task returns an error
 * message to show, or '' on success; the previous photo stays on failure.
 */
async function runLoad(task) {
  if (loading) return;
  loading = true;
  errorMessage = '';
  draw();
  try {
    const message = await task();
    if (message) errorMessage = message;
  } catch {
    errorMessage = t('pickFailed');
  } finally {
    loading = false;
    draw();
  }
}

function loadSample() {
  return runLoad(async () => {
    const source = document.createElement('canvas');
    source.width = 1200;
    source.height = 900;
    drawSample(source.getContext('2d'), 1200, 900);
    setPhotoFromSource(source, 1200, 900, 'sample');
    return '';
  });
}

function pickWithBridge() {
  return runLoad(async () => {
    const picked = await bridge.media.pick({ types: ['image'], limit: 1 });
    if (!picked || picked.status === 'cancelled') return '';
    if (picked.status !== 'ok') return pickErrorText(picked);
    const descriptor = Array.isArray(picked.value) ? picked.value[0] : picked.value;
    if (!descriptor) return t('pickFailed');
    const file = descriptor.fileHandle ?? descriptor;
    try {
      if (!has('media.read')) return t('pickUnsupported');
      const read = await bridge.media.read({ file, maxEdge: 2048, format: 'jpeg', quality: 90 });
      if (!read || read.status !== 'ok' || !read.value || typeof read.value.data !== 'string') {
        return pickErrorText(read);
      }
      const mimeType = typeof read.value.mimeType === 'string' && read.value.mimeType ? read.value.mimeType : 'image/jpeg';
      const image = await decodeImage(`data:${mimeType};base64,${read.value.data}`);
      setPhotoFromSource(image, image.naturalWidth, image.naturalHeight, 'photo');
      return '';
    } catch {
      return t('pickFailed');
    } finally {
      try {
        await bridge.media.release({ file });
      } catch {
        // The host may already have released the handle.
      }
    }
  });
}

function pickPhoto() {
  if (loading) return;
  if (!has('media.pick')) {
    if (fileInput) {
      fileInput.click();
    } else {
      errorMessage = t('pickUnsupported');
      draw();
    }
    return;
  }
  pickWithBridge();
}

if (fileInput) {
  fileInput.setAttribute('aria-label', t('choosePhoto'));
  fileInput.addEventListener('change', () => {
    const file = fileInput.files?.[0];
    fileInput.value = '';
    if (!file || loading) return;
    runLoad(() => openBrowserFile(file));
  });
}

// --- Views ----------------------------------------------------------------

function errorNode() {
  return h('p', { class: 'photo-error mk-error', role: 'alert' }, errorMessage || null);
}

function emptyState() {
  return h(
    'section',
    { class: 'mk-card empty-card' },
    h('p', { class: 'empty-lead' }, t('subtitle')),
    h(
      'div',
      { class: 'mk-actions empty-actions' },
      h(
        'button',
        {
          type: 'button',
          class: 'mk-button',
          'data-action': 'pick',
          disabled: loading,
          onclick: pickPhoto,
        },
        t('choosePhoto'),
      ),
      h(
        'button',
        {
          type: 'button',
          class: 'mk-button secondary',
          'data-action': 'sample',
          disabled: loading,
          onclick: loadSample,
        },
        t('trySample'),
      ),
    ),
    loading ? h('p', { class: 'photo-loading inline', role: 'status' }, t('loadingPhoto')) : null,
    errorNode(),
    h('p', { class: 'mk-note privacy-note' }, t('privacyNote')),
  );
}

function photoBar() {
  return h(
    'section',
    { class: 'photo-bar' },
    h(
      'div',
      { class: 'photo-bar-row' },
      h(
        'div',
        { class: 'photo-bar-label' },
        h('span', { class: 'photo-name' }, t(photo.kind === 'sample' ? 'sampleName' : 'photoName')),
        loading ? h('span', { class: 'photo-loading', role: 'status' }, t('loadingPhoto')) : null,
      ),
      h(
        'button',
        {
          type: 'button',
          class: 'mk-button secondary small',
          'data-action': 'change-photo',
          disabled: loading,
          onclick: pickPhoto,
        },
        t('changePhoto'),
      ),
    ),
    errorNode(),
  );
}

function tabsRow() {
  return segments(
    [
      { id: 'values', label: t('tabValues') },
      { id: 'grid', label: t('tabGrid') },
      { id: 'palette', label: t('tabPalette') },
    ],
    settings.tab,
    (id) => {
      if (id === settings.tab) return;
      settings.tab = id;
      flushSave();
      draw();
    },
    t('tabsLabel'),
  );
}

function tabPanel() {
  const key = settings.tab === 'grid' ? 'tabGrid' : settings.tab === 'palette' ? 'tabPalette' : 'tabValues';
  return h(
    'section',
    { class: 'tab-panel', 'data-tab': settings.tab, role: 'tabpanel' },
    h('div', { class: 'mk-card tab-placeholder' }, h('p', { class: 'mk-note' }, t(key))),
  );
}

function draw() {
  if (!photo) {
    render(root, header(t('title'), t('subtitle')), emptyState());
    return;
  }
  render(root, header(t('title'), t('subtitle')), photoBar(), tabsRow(), tabPanel());
}

draw();
host.ready();
