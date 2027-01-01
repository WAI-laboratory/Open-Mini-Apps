import { createI18n, h, header, host, render, segments, toast } from './kit/kit.js';
import { openStore } from './kit/store.js';
import { STRINGS } from './strings.js';
import { cleanSettings } from './settings.js';
import { bandForLstar, fitWithin, lstarFromRgb, percentShares, posterizeRgba, valueGray } from './values.js';
import { drawSample } from './sample.js';

const t = createI18n(STRINGS);
document.title = t('title');

/** The working canvas never exceeds this edge; the photo lives in memory only. */
const MAX_EDGE = 1600;
/** Host export accepts at most 10 MiB of decoded bytes; keep a safety margin. */
const MAX_EXPORT_BYTES = 9 * 1024 * 1024;
const EXPORT_FILENAME = 'value-study.png';
const root = document.getElementById('app');
const fileInput = document.getElementById('photo-input');
const bridge = window.SnapnoteMiniApp;
const has = (operation) => bridge?.capabilities?.includes(operation) ?? false;

const store = await openStore({ schema: 1, keys: ['settings'] });
const settings = cleanSettings(await store.get('settings'), host.measurementSystem);

/**
 * The loaded working canvas:
 * { canvas, width, height, kind: 'sample' | 'photo', data: Uint8ClampedArray } or null.
 */
let photo = null;
let loading = false;
let errorMessage = '';

/** Cached posterized study: { photo, steps, squint, canvas, shares: number[] } or null. */
let study = null;
/** The mounted Values view while that tab is showing. */
let valuesView = null;
let valuesFrame = 0;
let showingOriginal = false;
let tappedLstar = null;
let exporting = false;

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
  const pixels = context.getImageData(0, 0, size.width, size.height);
  // The source pixels feed posterize and palette sampling; a new photo starts fresh.
  photo = { canvas, width: size.width, height: size.height, kind, data: pixels.data };
  study = null;
  showingOriginal = false;
  tappedLstar = null;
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

// --- Values tab ------------------------------------------------------------

function ensureStudy() {
  if (!photo) return null;
  const steps = settings.valueSteps;
  const squint = settings.squint;
  if (study && study.photo === photo && study.steps === steps && study.squint === squint) return study;
  const result = posterizeRgba(photo.data, photo.width, photo.height, steps, squint);
  const canvas = document.createElement('canvas');
  canvas.width = photo.width;
  canvas.height = photo.height;
  const context = canvas.getContext('2d');
  context.putImageData(new ImageData(result.data, photo.width, photo.height), 0, 0);
  study = { photo, steps, squint, canvas, shares: percentShares(result.shares) };
  return study;
}

function readoutText() {
  if (tappedLstar === null) return t('tapHint');
  return t('tapReadout', {
    lstar: Math.round(tappedLstar),
    step: bandForLstar(tappedLstar, settings.valueSteps) + 1,
    steps: settings.valueSteps,
  });
}

function paintValuesCanvas() {
  if (!photo || !valuesView) return;
  const context = valuesView.canvas.getContext('2d');
  context.imageSmoothingEnabled = true;
  context.imageSmoothingQuality = 'high';
  context.clearRect(0, 0, photo.width, photo.height);
  if (showingOriginal) {
    context.drawImage(photo.canvas, 0, 0);
  } else if (study) {
    context.drawImage(study.canvas, 0, 0);
  }
}

function fillBands(list, shares, steps) {
  const items = [];
  for (let band = 0; band < steps; band += 1) {
    const gray = valueGray(band, steps);
    const color = `rgb(${gray}, ${gray}, ${gray})`;
    const percent = shares[band] ?? 0;
    items.push(
      h(
        'li',
        { class: 'value-band' },
        h('span', { class: 'band-swatch', 'aria-hidden': 'true', style: `background: ${color}` }),
        h(
          'span',
          { class: 'band-bar', 'aria-hidden': 'true' },
          h('span', { class: 'band-fill', style: `width: ${percent}%; background: ${color}` }),
        ),
        h('span', { class: 'band-percent' }, t('shareValue', { percent })),
      ),
    );
  }
  list.replaceChildren(...items);
}

function updateValuesView() {
  if (!photo || !valuesView) return;
  const current = ensureStudy();
  if (!current) return;
  fillBands(valuesView.bands, current.shares, settings.valueSteps);
  paintValuesCanvas();
  valuesView.readout.textContent = readoutText();
}

function scheduleValuesUpdate() {
  if (!valuesView || valuesFrame) return;
  valuesFrame = requestAnimationFrame(() => {
    valuesFrame = 0;
    updateValuesView();
  });
}

/** Reads the source pixel under the pointer; the study itself never changes the reading. */
function handleCanvasTap(event) {
  if (!photo || !valuesView) return;
  const rect = valuesView.canvas.getBoundingClientRect();
  if (!(rect.width > 0) || !(rect.height > 0)) return;
  const x = Math.min(photo.width - 1, Math.max(0, Math.floor(((event.clientX - rect.left) / rect.width) * photo.width)));
  const y = Math.min(photo.height - 1, Math.max(0, Math.floor(((event.clientY - rect.top) / rect.height) * photo.height)));
  const context = photo.canvas.getContext('2d');
  const pixel = context.getImageData(x, y, 1, 1).data;
  tappedLstar = lstarFromRgb(pixel[0], pixel[1], pixel[2]);
  valuesView.readout.textContent = readoutText();
}

function sliderControl({ control, labelKey, min, max, value, readoutClass, readoutText: initialReadout, onInput }) {
  const inputId = `value-${control}`;
  const output = initialReadout ? h('output', { class: readoutClass, for: inputId }, initialReadout) : null;
  const input = h('input', {
    id: inputId,
    class: 'value-slider',
    type: 'range',
    min,
    max,
    step: 1,
    value: String(value),
    'data-control': control,
  });
  let lastValue = String(value);
  input.addEventListener('input', () => {
    lastValue = input.value;
    onInput(input, output);
  });
  input.addEventListener('change', () => {
    if (input.value !== lastValue) {
      lastValue = input.value;
      onInput(input, output);
    }
    flushSave();
  });
  return h(
    'div',
    { class: 'value-control' },
    h('div', { class: 'control-head' }, h('label', { class: 'control-label', for: inputId }, t(labelKey)), output),
    input,
  );
}

function valuesViewNode() {
  if (!photo) return null;
  const steps = settings.valueSteps;
  const squint = settings.squint;

  const canvas = h('canvas', {
    class: 'values-canvas',
    role: 'img',
    'aria-label': t('canvasLabel'),
    width: photo.width,
    height: photo.height,
  });
  canvas.addEventListener('pointerdown', handleCanvasTap);
  canvas.addEventListener('click', handleCanvasTap);

  const bands = h('ol', { class: 'value-bands', 'aria-label': t('valueShareLabel') });
  const readout = h('p', { class: 'value-readout', 'aria-live': 'polite' }, readoutText());

  const stepsControl = sliderControl({
    control: 'steps',
    labelKey: 'valuesLabel',
    min: 2,
    max: 8,
    value: steps,
    readoutClass: 'steps-value',
    readoutText: t('stepsValue', { n: steps }),
    onInput(input, output) {
      settings.valueSteps = Math.min(8, Math.max(2, Math.round(Number(input.value) || 2)));
      if (output) output.textContent = t('stepsValue', { n: settings.valueSteps });
      queueSave();
      scheduleValuesUpdate();
    },
  });

  const squintControl = sliderControl({
    control: 'squint',
    labelKey: 'squintLabel',
    min: 0,
    max: 10,
    value: squint,
    onInput(input) {
      settings.squint = Math.min(10, Math.max(0, Math.round(Number(input.value) || 0)));
      queueSave();
      scheduleValuesUpdate();
    },
  });

  const toggle = h(
    'button',
    {
      type: 'button',
      class: 'mk-chip values-toggle',
      'data-action': 'toggle-original',
      'aria-pressed': showingOriginal ? 'true' : 'false',
    },
    t('showOriginal'),
  );
  toggle.addEventListener('click', () => {
    showingOriginal = !showingOriginal;
    toggle.setAttribute('aria-pressed', showingOriginal ? 'true' : 'false');
    paintValuesCanvas();
  });

  const saveButton = h(
    'button',
    { type: 'button', class: 'mk-button block save-button', 'data-action': 'save' },
    t('saveValueStudy'),
  );
  saveButton.addEventListener('click', () => {
    saveValueStudy();
  });

  const node = h(
    'div',
    { class: 'values-view' },
    h(
      'section',
      { class: 'mk-card values-card' },
      h('div', { class: 'values-stage' }, canvas),
      readout,
    ),
    h(
      'section',
      { class: 'mk-card values-controls' },
      stepsControl,
      squintControl,
      h('div', { class: 'values-toggle-row' }, toggle),
    ),
    h(
      'section',
      { class: 'mk-card values-share' },
      h('h2', { class: 'share-title' }, t('valueShareLabel')),
      bands,
    ),
    h('div', { class: 'values-actions' }, saveButton),
  );

  valuesView = { canvas, bands, readout, toggle, saveButton };
  updateValuesView();
  return node;
}

// --- PNG export ------------------------------------------------------------

/** Base64 for the bridge, in chunks that `String.fromCharCode` can take. */
function base64(buffer) {
  const bytes = new Uint8Array(buffer);
  let text = '';
  for (let index = 0; index < bytes.length; index += 0x8000) {
    text += String.fromCharCode(...bytes.subarray(index, index + 0x8000));
  }
  return btoa(text);
}

function toPngBlob(canvas) {
  return new Promise((resolve) => {
    if (typeof canvas.toBlob !== 'function') {
      resolve(null);
      return;
    }
    try {
      canvas.toBlob((blob) => resolve(blob || null), 'image/png');
    } catch {
      resolve(null);
    }
  });
}

function scaledCanvas(canvas, longEdge) {
  const size = fitWithin(canvas.width, canvas.height, longEdge);
  if (!size) return canvas;
  const scaled = document.createElement('canvas');
  scaled.width = size.width;
  scaled.height = size.height;
  const context = scaled.getContext('2d');
  context.imageSmoothingEnabled = true;
  context.imageSmoothingQuality = 'high';
  context.drawImage(canvas, 0, 0, size.width, size.height);
  return scaled;
}

/** Descending unique long edges, never larger than the canvas itself. */
function exportEdges(width, height) {
  const longEdge = Math.max(width, height);
  const edges = [longEdge];
  for (const candidate of [1200, 900]) {
    if (candidate < longEdge && !edges.includes(candidate)) edges.push(candidate);
  }
  return edges;
}

async function encodePng(canvas) {
  const longEdge = Math.max(canvas.width, canvas.height);
  for (const edge of exportEdges(canvas.width, canvas.height)) {
    const target = edge === longEdge ? canvas : scaledCanvas(canvas, edge);
    const blob = await toPngBlob(target);
    if (blob && blob.size <= MAX_EXPORT_BYTES) return blob;
  }
  return null;
}

function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const link = h('a', { href: url, download: filename });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

function exportFailureMessage(response) {
  const status = String(response?.status || '');
  const code = String(response?.code || '');
  if (status === 'unsupported' || status === 'unavailable' || /unsupported|unavailable|not[_-]?supported/i.test(code)) {
    return t('saveUnsupported');
  }
  return t('saveFailed');
}

async function savePng(canvas, filename) {
  const blob = await encodePng(canvas);
  if (!blob) {
    toast(t('saveFailed'));
    return;
  }
  if (has('files.export')) {
    try {
      const response = await bridge.files.export({
        name: filename,
        mimeType: 'image/png',
        data: base64(await blob.arrayBuffer()),
      });
      if (response?.status === 'ok') {
        const savedName =
          typeof response?.value?.name === 'string' && response.value.name ? response.value.name : filename;
        toast(t('saved', { name: savedName }));
      } else if (response?.status === 'cancelled') {
        // The person dismissed the save dialog: stay quiet.
      } else {
        toast(exportFailureMessage(response));
      }
    } catch {
      toast(t('saveFailed'));
    }
    return;
  }
  if (bridge) {
    toast(t('saveUnsupported'));
    return;
  }
  downloadBlob(blob, filename);
  toast(t('saved', { name: filename }));
}

async function saveValueStudy() {
  if (exporting || !photo) return;
  exporting = true;
  try {
    const current = ensureStudy();
    if (!current) {
      toast(t('saveFailed'));
      return;
    }
    await savePng(current.canvas, EXPORT_FILENAME);
  } catch {
    toast(t('saveFailed'));
  } finally {
    exporting = false;
  }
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
  if (settings.tab === 'values') {
    return h('section', { class: 'tab-panel', 'data-tab': 'values', role: 'tabpanel' }, valuesViewNode());
  }
  const key = settings.tab === 'grid' ? 'tabGrid' : 'tabPalette';
  return h(
    'section',
    { class: 'tab-panel', 'data-tab': settings.tab, role: 'tabpanel' },
    h('div', { class: 'mk-card tab-placeholder' }, h('p', { class: 'mk-note' }, t(key))),
  );
}

function draw() {
  if (valuesFrame) {
    cancelAnimationFrame(valuesFrame);
    valuesFrame = 0;
  }
  valuesView = null;
  if (!photo) {
    render(root, header(t('title'), t('subtitle')), emptyState());
    return;
  }
  render(root, header(t('title'), t('subtitle')), photoBar(), tabsRow(), tabPanel());
}

draw();
host.ready();
