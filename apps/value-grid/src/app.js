import { copyText, createI18n, h, header, host, render, segments, toast } from './kit/kit.js';
import { openStore } from './kit/store.js';
import { STRINGS } from './strings.js';
import { cleanSettings } from './settings.js';
import {
  DIMENSION_LIMITS,
  cellLabel,
  convertDimension,
  formatCompact,
  gridPlan,
  parseDimension,
} from './grid.js';
import { bandForLstar, fitWithin, lstarFromRgb, percentShares, posterizeRgba, valueGray } from './values.js';
import { extractPalette } from './palette.js';
import { drawSample } from './sample.js';

const t = createI18n(STRINGS);
document.title = t('title');

/** The working canvas never exceeds this edge; the photo lives in memory only. */
const MAX_EDGE = 1600;
/** Host export accepts at most 10 MiB of decoded bytes; keep a safety margin. */
const MAX_EXPORT_BYTES = 9 * 1024 * 1024;
const EXPORT_FILENAME = 'value-study.png';
const GRID_FILENAME = 'grid-study.png';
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
/** Cached palette for the current photo: { photo, colors, percents } or null. */
let paletteCache = null;
/** The mounted Values view while that tab is showing. */
let valuesView = null;
/** The mounted Grid view while that tab is showing. */
let gridView = null;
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
  paletteCache = null;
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
  const readout = h('p', { class: 'value-readout', 'aria-live': 'polite', dir: 'ltr' }, readoutText());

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

// --- Grid tab --------------------------------------------------------------

function gridUnitLabel(unit) {
  return t(unit === 'cm' ? 'unitCm' : 'unitIn');
}

function gridSummaryText(plan, unit) {
  return t('gridSummary', {
    columns: plan.columns,
    rows: plan.rows,
    cellWidth: formatCompact(plan.cellWidth),
    cellHeight: formatCompact(plan.cellHeight),
    unit: gridUnitLabel(unit),
  });
}

function gridErrorText(unit) {
  const limits = DIMENSION_LIMITS[unit];
  return t('invalidDimension', { min: limits.min, max: limits.max, unit: gridUnitLabel(unit) });
}

function roundedRectPath(context, x, y, width, height, radius) {
  const r = Math.max(0, Math.min(radius, width / 2, height / 2));
  context.beginPath();
  context.moveTo(x + r, y);
  context.lineTo(x + width - r, y);
  context.arcTo(x + width, y, x + width, y + r, r);
  context.lineTo(x + width, y + height - r);
  context.arcTo(x + width, y + height, x + width - r, y + height, r);
  context.lineTo(x + r, y + height);
  context.arcTo(x, y + height, x, y + height - r, r);
  context.lineTo(x, y + r);
  context.arcTo(x, y, x + r, y, r);
  context.closePath();
}

/** Pixel-centred grid line positions across `span`, edges kept inside the canvas. */
function gridLinePositions(count, span) {
  const positions = [];
  for (let index = 0; index <= count; index += 1) {
    const raw = Math.round((index * span) / count) + 0.5;
    positions.push(Math.min(span - 0.5, Math.max(0.5, raw)));
  }
  return positions;
}

/**
 * Draws the photo and the grid overlay at working resolution. Lines use a dark
 * under-stroke and a light over-stroke; each cell gets a rounded dark badge
 * with its label (A1, B1…) at the top-left. Preview and export share this.
 */
function paintGridCanvas(canvas) {
  if (!photo) return;
  const width = photo.width;
  const height = photo.height;
  const context = canvas.getContext('2d');
  context.clearRect(0, 0, width, height);
  context.imageSmoothingEnabled = true;
  context.imageSmoothingQuality = 'high';
  context.drawImage(photo.canvas, 0, 0, width, height);

  const plan = gridPlan(settings.canvasWidth, settings.canvasHeight, settings.gridColumns);
  if (!plan) return;

  const verticals = gridLinePositions(plan.columns, width);
  const horizontals = gridLinePositions(plan.rows, height);
  const base = Math.max(2, Math.round(Math.min(width, height) / 350));

  context.lineCap = 'butt';
  for (const [color, lineWidth] of [
    ['rgba(0, 0, 0, 0.6)', base * 2],
    ['rgba(255, 255, 255, 0.9)', base],
  ]) {
    context.strokeStyle = color;
    context.lineWidth = lineWidth;
    context.beginPath();
    for (const x of verticals) {
      context.moveTo(x, 0);
      context.lineTo(x, height);
    }
    for (const y of horizontals) {
      context.moveTo(0, y);
      context.lineTo(width, y);
    }
    context.stroke();
  }

  const cellWidth = width / plan.columns;
  const cellHeight = height / plan.rows;
  const shortCell = Math.min(cellWidth, cellHeight);
  const fontSize = Math.min(26, Math.max(6, Math.floor(shortCell * 0.3)));
  const padX = Math.max(2, Math.round(fontSize * 0.32));
  const padY = Math.max(1, Math.round(fontSize * 0.22));
  const inset = Math.max(1, Math.round(shortCell * 0.06));
  const badgeHeight = fontSize + padY * 2;

  context.font = `600 ${fontSize}px system-ui, -apple-system, "Segoe UI", sans-serif`;
  context.textBaseline = 'middle';
  context.textAlign = 'left';
  for (let row = 0; row < plan.rows; row += 1) {
    for (let column = 0; column < plan.columns; column += 1) {
      if (badgeHeight > cellHeight - inset * 2) continue;
      const label = cellLabel(column, row);
      const badgeWidth = context.measureText(label).width + padX * 2;
      if (badgeWidth > cellWidth - inset * 2) continue;
      const x = Math.round(column * cellWidth) + inset;
      const y = Math.round(row * cellHeight) + inset;
      context.fillStyle = 'rgba(18, 18, 18, 0.72)';
      roundedRectPath(context, x, y, badgeWidth, badgeHeight, Math.min(5, badgeHeight * 0.3));
      context.fill();
      context.fillStyle = '#ffffff';
      context.fillText(label, x + padX, y + badgeHeight / 2 + 0.5);
    }
  }
}

function updateGridDisplay(view) {
  const plan = gridPlan(settings.canvasWidth, settings.canvasHeight, settings.gridColumns);
  view.columnsValue.textContent = t('columnsValue', { n: settings.gridColumns });
  view.summary.textContent = plan ? gridSummaryText(plan, settings.unit) : '';
  for (const [unit, button] of Object.entries(view.unitButtons)) {
    button.setAttribute('aria-pressed', unit === settings.unit ? 'true' : 'false');
  }
  paintGridCanvas(view.canvas);
}

function clearGridErrors(view) {
  view.error.textContent = '';
  view.widthInput.removeAttribute('aria-invalid');
  view.heightInput.removeAttribute('aria-invalid');
}

/**
 * Parses one dimension input. An invalid value shows the inline error and
 * leaves settings, summary and canvas on the last valid grid.
 */
function applyDimensionInput(view, input) {
  const unit = settings.unit;
  const field = input === view.widthInput ? 'canvasWidth' : 'canvasHeight';
  const other = input === view.widthInput ? view.heightInput : view.widthInput;
  const parsed = parseDimension(input.value, unit);
  if (parsed === null) {
    view.error.textContent = gridErrorText(unit);
    input.setAttribute('aria-invalid', 'true');
    return false;
  }
  input.removeAttribute('aria-invalid');
  if (parseDimension(other.value, unit) === null) {
    view.error.textContent = gridErrorText(unit);
    other.setAttribute('aria-invalid', 'true');
  } else {
    view.error.textContent = '';
  }
  if (parsed !== settings[field]) {
    settings[field] = parsed;
    updateGridDisplay(view);
    queueSave();
  }
  return true;
}

function switchGridUnit(view, unit) {
  if (unit === settings.unit) return;
  if (unit !== 'cm' && unit !== 'in') return;
  settings.canvasWidth = convertDimension(settings.canvasWidth, settings.unit, unit);
  settings.canvasHeight = convertDimension(settings.canvasHeight, settings.unit, unit);
  settings.unit = unit;
  view.widthInput.value = String(settings.canvasWidth);
  view.heightInput.value = String(settings.canvasHeight);
  clearGridErrors(view);
  updateGridDisplay(view);
  flushSave();
}

function gridViewNode() {
  if (!photo) return null;
  const canvas = h('canvas', {
    class: 'grid-canvas',
    role: 'img',
    'aria-label': t('canvasLabel'),
    width: photo.width,
    height: photo.height,
  });
  const summary = h('p', { class: 'grid-summary', 'aria-live': 'polite', dir: 'ltr' });
  const error = h('p', { class: 'dimension-error mk-error', role: 'alert' });

  const widthInput = h('input', {
    id: 'grid-width',
    class: 'mk-input dimension-input',
    type: 'text',
    inputmode: 'decimal',
    dir: 'ltr',
    autocomplete: 'off',
    autocapitalize: 'off',
    spellcheck: 'false',
    value: String(settings.canvasWidth),
    'data-control': 'canvas-width',
  });
  const heightInput = h('input', {
    id: 'grid-height',
    class: 'mk-input dimension-input',
    type: 'text',
    inputmode: 'decimal',
    dir: 'ltr',
    autocomplete: 'off',
    autocapitalize: 'off',
    spellcheck: 'false',
    value: String(settings.canvasHeight),
    'data-control': 'canvas-height',
  });

  const view = {
    canvas,
    summary,
    error,
    widthInput,
    heightInput,
    unitButtons: {},
    columnsValue: null,
    saveButton: null,
  };

  const unitToggle = h('div', { class: 'unit-toggle' });
  for (const unit of ['cm', 'in']) {
    const button = h(
      'button',
      {
        type: 'button',
        class: 'mk-chip unit-button',
        'data-unit': unit,
        'aria-pressed': settings.unit === unit ? 'true' : 'false',
      },
      t(unit === 'cm' ? 'unitCm' : 'unitIn'),
    );
    button.addEventListener('click', () => switchGridUnit(view, unit));
    view.unitButtons[unit] = button;
    unitToggle.append(button);
  }

  for (const input of [widthInput, heightInput]) {
    input.addEventListener('input', () => {
      applyDimensionInput(view, input);
    });
    input.addEventListener('change', () => {
      if (applyDimensionInput(view, input)) flushSave();
    });
  }

  const columnsControl = sliderControl({
    control: 'columns',
    labelKey: 'columnsLabel',
    min: 2,
    max: 12,
    value: settings.gridColumns,
    readoutClass: 'columns-value',
    readoutText: t('columnsValue', { n: settings.gridColumns }),
    onInput(input) {
      settings.gridColumns = Math.min(12, Math.max(2, Math.round(Number(input.value) || 2)));
      updateGridDisplay(view);
      queueSave();
    },
  });
  view.columnsValue = columnsControl.querySelector('.columns-value');

  const saveButton = h(
    'button',
    { type: 'button', class: 'mk-button block save-button', 'data-action': 'save' },
    t('saveGrid'),
  );
  saveButton.addEventListener('click', () => {
    saveGridStudy();
  });
  view.saveButton = saveButton;

  const node = h(
    'div',
    { class: 'grid-view' },
    h('section', { class: 'mk-card grid-card' }, h('div', { class: 'grid-stage' }, canvas)),
    h(
      'section',
      { class: 'mk-card grid-controls' },
      h(
        'div',
        { class: 'dimension-row' },
        h(
          'label',
          { class: 'dimension-field', for: 'grid-width' },
          h('span', { class: 'control-label' }, t('widthLabel')),
          widthInput,
        ),
        h(
          'label',
          { class: 'dimension-field', for: 'grid-height' },
          h('span', { class: 'control-label' }, t('heightLabel')),
          heightInput,
        ),
        unitToggle,
      ),
      error,
      columnsControl,
      h(
        'div',
        { class: 'grid-details' },
        summary,
        h('p', { class: 'mk-note grid-note' }, t('gridNote')),
      ),
    ),
    h('div', { class: 'grid-actions' }, saveButton),
  );

  gridView = view;
  updateGridDisplay(view);
  return node;
}

// --- Palette tab -----------------------------------------------------------

/** Palette sampling downscales the source to this long edge before median cut. */
const PALETTE_SAMPLE_EDGE = 96;

function temperatureKey(temperature) {
  if (temperature === 'warm') return 'warm';
  if (temperature === 'cool') return 'cool';
  return 'neutral';
}

function ensurePalette() {
  if (!photo) return null;
  if (paletteCache && paletteCache.photo === photo) return paletteCache;
  const size = fitWithin(photo.width, photo.height, PALETTE_SAMPLE_EDGE);
  if (!size) return null;
  const canvas = document.createElement('canvas');
  canvas.width = size.width;
  canvas.height = size.height;
  const context = canvas.getContext('2d');
  context.imageSmoothingEnabled = true;
  context.imageSmoothingQuality = 'high';
  context.drawImage(photo.canvas, 0, 0, size.width, size.height);
  const sampling = context.getImageData(0, 0, size.width, size.height);
  const colors = extractPalette(sampling.data, 6);
  paletteCache = { photo, colors, percents: percentShares(colors.map((color) => color.share)) };
  return paletteCache;
}

async function copyWithToast(text) {
  const ok = await copyText(text);
  toast(t(ok ? 'copied' : 'copyFailed'));
}

function paletteViewNode() {
  if (!photo) return null;
  const palette = ensurePalette();
  if (!palette) return null;
  const { colors, percents } = palette;

  const canvas = h('canvas', {
    class: 'palette-photo',
    role: 'img',
    'aria-label': t('canvasLabel'),
    width: photo.width,
    height: photo.height,
  });
  const context = canvas.getContext('2d');
  context.imageSmoothingEnabled = true;
  context.imageSmoothingQuality = 'high';
  context.drawImage(photo.canvas, 0, 0, photo.width, photo.height);

  const strip = h('div', { class: 'palette-strip', 'aria-hidden': 'true' });
  const rows = h('div', { class: 'palette-rows' });
  colors.forEach((color, index) => {
    strip.append(
      h('span', {
        class: 'palette-segment',
        style: `flex: ${color.share} 1 0; background: ${color.hex}`,
      }),
    );
    const row = h(
      'button',
      {
        type: 'button',
        class: 'palette-row',
        'data-hex': color.hex,
        'aria-label': t('copyHex', { hex: color.hex }),
      },
      h('span', { class: 'swatch palette-swatch', 'aria-hidden': 'true', style: `background: ${color.hex}` }),
      h('span', { class: 'palette-hex', dir: 'ltr' }, color.hex),
      h('span', { class: 'palette-share' }, t('shareValue', { percent: percents[index] ?? 0 })),
      h(
        'span',
        { class: 'palette-meta', dir: 'ltr' },
        t('paletteMeta', {
          lstar: Math.round(color.lstar),
          temperature: t(temperatureKey(color.temperature)),
        }),
      ),
    );
    row.addEventListener('click', () => {
      copyWithToast(color.hex);
    });
    rows.append(row);
  });

  const copyAll = h(
    'button',
    { type: 'button', class: 'mk-button secondary block', 'data-action': 'copy-all' },
    t('copyAll'),
  );
  copyAll.addEventListener('click', () => {
    copyWithToast(colors.map((color) => color.hex).join(', '));
  });

  return h(
    'div',
    { class: 'palette-view' },
    h(
      'section',
      { class: 'mk-card palette-card' },
      h('div', { class: 'palette-stage' }, canvas),
      strip,
      rows,
      h('p', { class: 'mk-note palette-note' }, t('paletteHint')),
    ),
    h('div', { class: 'palette-actions' }, copyAll),
  );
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

async function saveGridStudy() {
  if (exporting || !photo || !gridView) return;
  exporting = true;
  try {
    paintGridCanvas(gridView.canvas);
    await savePng(gridView.canvas, GRID_FILENAME);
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
  if (settings.tab === 'grid') {
    return h('section', { class: 'tab-panel', 'data-tab': 'grid', role: 'tabpanel' }, gridViewNode());
  }
  return h('section', { class: 'tab-panel', 'data-tab': 'palette', role: 'tabpanel' }, paletteViewNode());
}

function draw() {
  if (valuesFrame) {
    cancelAnimationFrame(valuesFrame);
    valuesFrame = 0;
  }
  valuesView = null;
  gridView = null;
  if (!photo) {
    render(root, header(t('title'), t('subtitle')), emptyState());
    return;
  }
  render(root, header(t('title'), t('subtitle')), photoBar(), tabsRow(), tabPanel());
}

draw();
host.ready();
