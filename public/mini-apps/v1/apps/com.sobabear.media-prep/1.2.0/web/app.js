import { createI18n, h, header, host, render } from './kit/kit.js';
import {
  clampRect,
  fileName,
  fitWithin,
  initialRect,
  MIN_SIZE,
  moveRect,
  outputSize,
  rectFromPoints,
  resizeRect,
} from './crop.js';
import {
  FORMATS,
  compressName,
  compressionStats,
  formatBytes,
  formatInfo,
  normalizeQuality,
  qualityFraction,
  scaledSize,
} from './compress.js';
import { strings } from './strings.js';

const t = createI18n(strings);
const bridge = window.SnapnoteMiniApp;
const app = document.querySelector('#app');
const has = (operation) => bridge?.capabilities?.includes(operation) ?? false;
document.documentElement.lang = t.locale;
document.title = t('title');

/** Long edges offered for the cropped file; a host reads photos up to 4,096 px. */
const LONG_EDGES = [4096, 2048, 1280, 800];
/** Long edges offered for compressed copies; 0 keeps the original size. */
const COMPRESS_EDGES = [0, 2048, 1600, 1280, 800];
/** `share.compose` takes 5 MiB per file, so a crop is encoded under that. */
const MAX_FILE_BYTES = 5 * 1024 * 1024;
const ASPECTS = [
  { value: 0, label: 'aspectFree' },
  { value: 1, label: 'aspectSquare' },
  { value: 0.8, label: 'aspectPortrait' },
  { value: 16 / 9, label: 'aspectWide' },
];

// MARK: - State

/** The chosen photo or video: a native handle, or a file decoded in the browser. */
let item;
/** The part of the preview to keep: { x, y, w, h } in preview pixels. */
let crop;
/** Output aspect as width / height; 0 keeps it free. */
let aspect = 0;
/** The trimmed video waiting to be saved or shared. */
let result;
/** The compressed copy of the current photo: blob in the browser, handle in a host. */
let compressResult;
/** Compressed copies from a batch pick. */
let batchResults = [];
let busy = false;
let status = '';
let controller;
let drag;
let stage;
let canvasNode;
let observer;

// MARK: - Controls

const toBlob = (canvas, type, quality) => new Promise((resolve) => canvas.toBlob(resolve, type, quality));

/** Which encoders this browser can actually produce; JPEG and PNG always work. */
async function supportedFormatIds() {
  const ids = [];
  for (const info of FORMATS) {
    if (info.id === 'jpeg' || info.id === 'png') {
      ids.push(info.id);
      continue;
    }
    const blob = await toBlob(document.createElement('canvas'), info.mime, 0.8);
    if (blob && blob.type === info.mime) ids.push(info.id);
  }
  return ids;
}

const supportedFormats = await supportedFormatIds();
const FORMAT_NAMES = { jpeg: 'JPEG', png: 'PNG', webp: 'WebP', avif: 'AVIF' };

function formatSelect() {
  return h('select', { class: 'mk-select' }, ...supportedFormats.map((id) => h('option', { value: id }, FORMAT_NAMES[id])));
}

const format = formatSelect();
const compressFormat = formatSelect();
const longEdge = h('select', { class: 'mk-select' },
  ...LONG_EDGES.map((edge) => h('option', { value: String(edge) }, edge === 4096 ? t('sizeFull') : `${edge} px`)));
const compressEdge = h('select', { class: 'mk-select' },
  ...COMPRESS_EDGES.map((edge) => h('option', { value: String(edge) }, edge === 0 ? t('sizeFull') : `${edge} px`)));
const quality = h('input', {
  class: 'range',
  type: 'range',
  min: '10',
  max: '100',
  step: '5',
  value: '80',
  'aria-label': t('quality'),
});
const qualityValue = h('span', { class: 'range-value' }, '80%');
quality.addEventListener('input', () => {
  qualityValue.textContent = `${normalizeQuality(quality.value)}%`;
});

/** PNG ignores quality; reflect the chosen format in the slider and its note. */
function syncCompressControls() {
  const lossy = formatInfo(compressFormat.value).lossy;
  quality.disabled = !lossy;
  const row = app.querySelector('[data-quality-row]');
  if (row) row.classList.toggle('disabled', !lossy);
}
compressFormat.addEventListener('change', syncCompressControls);

const maxWidth = h('input', { class: 'mk-input', type: 'number', min: 1, max: 4096, value: 1280, required: true });
const maxHeight = h('input', { class: 'mk-input', type: 'number', min: 1, max: 4096, value: 1280, required: true });
const start = h('input', { class: 'mk-input', type: 'number', min: 0, step: 0.01, value: 0, required: true });
const end = h('input', { class: 'mk-input', type: 'number', min: 0.01, step: 0.01, value: 3, required: true });
const input = h('input', { class: 'mk-visually-hidden', type: 'file', accept: 'image/*,video/*', 'aria-label': t('choose') });
const batchInput = h('input', {
  class: 'mk-visually-hidden',
  type: 'file',
  accept: 'image/*',
  multiple: true,
  'aria-label': t('chooseBatch'),
});

input.addEventListener('change', () => {
  const file = input.files?.[0];
  input.value = '';
  if (!file) return;
  run(async () => openFile(file));
});
batchInput.addEventListener('change', () => {
  const files = [...(batchInput.files || [])];
  batchInput.value = '';
  if (!files.length) return;
  run(async () => compressBatchFiles(files));
});
document.body.append(input, batchInput);

// MARK: - Helpers

const isImage = (entry) => Boolean(entry) && String(entry.mimeType || '').startsWith('image/');
const isVideo = (entry) => Boolean(entry) && String(entry.mimeType || '').startsWith('video/');
const clamp = (value, low, high) => Math.min(Math.max(value, low), high);
/** How the preview is drawn: its size in CSS pixels and the scale it used. */
const display = { width: 0, height: 0, scale: 0 };

function describe(entry) {
  const parts = [];
  if (entry.width && entry.height) parts.push(t('media', entry));
  if (entry.durationMs) parts.push(t('duration', { seconds: (entry.durationMs / 1000).toFixed(1) }));
  if (entry.sizeBytes) parts.push(formatBytes(entry.sizeBytes));
  return parts.join(' · ');
}

/** The status message a failed or cancelled response deserves. */
function message(response) {
  if (!response) return t('processingError');
  if (response.status === 'error') return response.code ? t('error', { code: response.code }) : t('processingError');
  return t(response.status);
}

/** Base64 for the bridge, in chunks that `String.fromCharCode` can take. */
function base64(buffer) {
  const bytes = new Uint8Array(buffer);
  let text = '';
  for (let index = 0; index < bytes.length; index += 0x8000) {
    text += String.fromCharCode(...bytes.subarray(index, index + 0x8000));
  }
  return btoa(text);
}

function decodeImage(url) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('decode'));
    image.src = url;
  });
}

function decodeVideo(url) {
  return new Promise((resolve, reject) => {
    const video = h('video', { class: 'player', src: url, controls: true, playsinline: true, preload: 'metadata' });
    video.addEventListener('loadedmetadata', () => resolve(video), { once: true });
    video.addEventListener('error', () => reject(new Error('decode')), { once: true });
  });
}

async function release(fileHandle) {
  if (!fileHandle || !bridge?.media?.release) return;
  await bridge.media.release({ file: fileHandle });
}

function showStatus(text) {
  status = text;
  const node = app.querySelector('[data-status]');
  if (node) node.textContent = text;
}

/**
 * Runs one edit behind the "Working…" status. The task returns the message to
 * leave on screen; native failures are turned into a sentence by `message`.
 */
async function run(task, cancellable = false) {
  if (busy) return;
  busy = true;
  status = t('working');
  controller = cancellable ? new AbortController() : undefined;
  draw();
  try {
    status = (await task(controller ? { signal: controller.signal } : {})) || '';
  } catch {
    status = t('processingError');
  } finally {
    controller = undefined;
    busy = false;
    draw();
  }
}

function button(label, action, primary = false, dataAction) {
  return h('button', {
    type: 'button',
    class: primary ? 'mk-button' : 'mk-button secondary',
    onclick: action,
    disabled: busy,
    'data-action': dataAction,
  }, t(label));
}

function field(label, control) {
  return h('label', { class: 'mk-field' }, h('span', {}, t(label)), control);
}

function bounds() {
  const image = item?.image;
  return {
    width: image?.naturalWidth || item?.width || 1,
    height: image?.naturalHeight || item?.height || 1,
  };
}

// MARK: - Opening media

/** Reads the pixels of a picked image so the page can show and crop them. */
async function readPreview(descriptor) {
  if (!has('media.read')) return null;
  for (const maxEdge of [4096, 3072, 2048, 1536, 1024]) {
    const response = await bridge.media.read({ file: descriptor.fileHandle, maxEdge, format: 'jpeg', quality: 90 });
    if (response.status === 'ok') {
      try {
        return await decodeImage(`data:${response.value.mimeType};base64,${response.value.data}`);
      } catch {
        return null;
      }
    }
    if (!(response.status === 'error' && response.code === 'file_too_large')) return null;
  }
  return null;
}

function startRange() {
  if (!item?.durationMs) return;
  const seconds = item.durationMs / 1000;
  start.value = 0;
  end.max = seconds;
  end.value = Math.min(3, seconds);
}

async function clear() {
  const previous = item;
  const trimmed = result;
  item = undefined;
  crop = undefined;
  result = undefined;
  await clearCompressResult();
  if (previous?.handle) await release(previous.handle);
  if (trimmed?.fileHandle) await release(trimmed.fileHandle);
  if (previous?.objectUrl) URL.revokeObjectURL(previous.objectUrl);
}

async function open(descriptor) {
  await clear();
  item = {
    name: descriptor.name || '',
    handle: descriptor.fileHandle,
    mimeType: descriptor.mimeType,
    sizeBytes: descriptor.sizeBytes,
    width: descriptor.width,
    height: descriptor.height,
    durationMs: descriptor.durationMs,
  };
  if (isImage(item)) {
    item.image = await readPreview(descriptor);
    if (item.image) {
      item.width = item.image.naturalWidth;
      item.height = item.image.naturalHeight;
    }
    crop = initialRect(bounds(), aspect);
  }
  startRange();
}

async function openFile(file) {
  await clear();
  const url = URL.createObjectURL(file);
  item = { name: file.name || '', objectUrl: url, mimeType: file.type, sizeBytes: file.size };
  const image = isVideo(item) ? null : await decodeImage(url).catch(() => null);
  if (image) {
    item.image = image;
    item.width = image.naturalWidth;
    item.height = image.naturalHeight;
    crop = initialRect(bounds(), aspect);
    return '';
  }
  const video = await decodeVideo(url).catch(() => null);
  if (!video) {
    URL.revokeObjectURL(url);
    item = undefined;
    return t('unsupported');
  }
  item.video = video;
  item.mimeType = item.mimeType || 'video/mp4';
  item.width = video.videoWidth;
  item.height = video.videoHeight;
  item.durationMs = Math.round(video.duration * 1000) || undefined;
  startRange();
  return '';
}

function choose() {
  if (!has('media.pick')) {
    input.click();
    return;
  }
  run(async () => {
    const picked = await bridge.media.pick({ types: ['image', 'video'], limit: 1 });
    if (picked.status !== 'ok') return message(picked);
    await open(picked.value[0]);
    return '';
  });
}

// MARK: - Compression and conversion

/** "1.8 MB → 234 KB · 87% smaller" for one result. */
function percentText(originalBytes, newBytes) {
  const stats = compressionStats(originalBytes, newBytes);
  if (stats.savedBytes === 0) return t('sameSize');
  return stats.savedBytes > 0
    ? t('smallerPercent', { percent: stats.percent })
    : t('largerPercent', { percent: -stats.percent });
}

function savingsText(originalBytes, newBytes) {
  if (!originalBytes) return formatBytes(newBytes);
  return `${formatBytes(originalBytes)} → ${formatBytes(newBytes)} · ${percentText(originalBytes, newBytes)}`;
}

/**
 * Draws `image` into a canvas at `size` and encodes it to `info`. Returns a
 * blob-backed result, or null when this browser cannot encode that format.
 */
async function encodeImage(image, size, info, qualityValue) {
  if (!size.width || !size.height) return null;
  const canvas = document.createElement('canvas');
  canvas.width = size.width;
  canvas.height = size.height;
  const context = canvas.getContext('2d');
  context.imageSmoothingEnabled = true;
  context.imageSmoothingQuality = 'high';
  if (info.id !== 'png') {
    // JPEG has no alpha; fill white so transparent pixels do not turn black.
    context.fillStyle = '#ffffff';
    context.fillRect(0, 0, size.width, size.height);
  }
  context.drawImage(image, 0, 0, size.width, size.height);
  const blob = await toBlob(canvas, info.mime, info.lossy ? qualityFraction(qualityValue) : undefined);
  if (!blob || blob.type !== info.mime) return null;
  return {
    kind: 'blob',
    blob,
    mimeType: info.mime,
    sizeBytes: blob.size,
    width: size.width,
    height: size.height,
  };
}

async function replaceCompressResult(next) {
  const previous = compressResult;
  compressResult = next;
  if (previous?.kind === 'handle') await release(previous.handle);
}

async function clearCompressResult() {
  const previous = compressResult;
  compressResult = undefined;
  if (previous?.kind === 'handle') await release(previous.handle);
}

async function clearBatch() {
  const previous = batchResults;
  batchResults = [];
  for (const entry of previous) {
    if (entry.kind === 'handle') await release(entry.handle);
  }
}

function batchTotals() {
  let before = 0;
  let after = 0;
  for (const entry of batchResults) {
    before += entry.originalBytes || 0;
    after += entry.sizeBytes || 0;
  }
  return { before, after };
}

function batchSummaryMessage() {
  if (!batchResults.length) return t('batchEmpty');
  const { before, after } = batchTotals();
  return t('batchSummary', {
    n: batchResults.length,
    before: formatBytes(before),
    after: formatBytes(after),
    percent: percentText(before, after),
  });
}

function compressCurrent() {
  run(async () => {
    if (!item) return '';
    const info = formatInfo(compressFormat.value);
    const edge = Number(compressEdge.value);
    const sourceWidth = item.image?.naturalWidth || item.width || 0;
    const sourceHeight = item.image?.naturalHeight || item.height || 0;
    const target = scaledSize(sourceWidth, sourceHeight, edge);
    let next = null;

    if (item.handle && has('image.resize') && (info.id === 'jpeg' || info.id === 'png')) {
      const capped = scaledSize(target.width, target.height, 4096);
      const args = { file: item.handle, maxWidth: capped.width, maxHeight: capped.height, format: info.id };
      if (info.id === 'jpeg') args.quality = normalizeQuality(quality.value);
      const response = await bridge.image.resize(args);
      if (response.status !== 'ok') return message(response);
      next = {
        kind: 'handle',
        handle: response.value.fileHandle,
        mimeType: response.value.mimeType || info.mime,
        sizeBytes: response.value.sizeBytes || 0,
        width: response.value.width || capped.width,
        height: response.value.height || capped.height,
        name: compressName(item.name, info.id),
        label: item.name || compressName(item.name, info.id),
        originalBytes: item.sizeBytes || 0,
      };
    } else if (item.image) {
      const encoded = await encodeImage(item.image, target, info, quality.value);
      if (!encoded) return t('unsupported');
      next = {
        ...encoded,
        name: compressName(item.name, info.id),
        label: item.name || compressName(item.name, info.id),
        originalBytes: item.sizeBytes || 0,
      };
    } else {
      return t('compressUnavailable');
    }

    await replaceCompressResult(next);
    return savingsText(next.originalBytes, next.sizeBytes);
  });
}

async function compressBrowserFile(file, index) {
  const info = formatInfo(compressFormat.value);
  const url = URL.createObjectURL(file);
  try {
    const image = await decodeImage(url);
    const target = scaledSize(image.naturalWidth, image.naturalHeight, Number(compressEdge.value));
    const encoded = await encodeImage(image, target, info, quality.value);
    if (!encoded) return null;
    return {
      ...encoded,
      name: compressName(file.name, info.id, new Date(), index),
      label: file.name,
      originalBytes: file.size || 0,
    };
  } catch {
    return null;
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function compressBatchFiles(files) {
  await clearBatch();
  for (let index = 0; index < files.length; index += 1) {
    showStatus(t('batchWorking', { current: index + 1, total: files.length }));
    const compressed = await compressBrowserFile(files[index], index + 1);
    if (compressed) batchResults.push(compressed);
  }
  return batchSummaryMessage();
}

/** Compresses one native picker descriptor. The source handle is always released. */
async function compressDescriptor(descriptor, index) {
  const info = formatInfo(compressFormat.value);
  const target = scaledSize(descriptor.width || 0, descriptor.height || 0, Number(compressEdge.value));
  try {
    if (has('image.resize') && (info.id === 'jpeg' || info.id === 'png')) {
      const capped = scaledSize(target.width || descriptor.width || 1, target.height || descriptor.height || 1, 4096);
      const args = { file: descriptor.fileHandle, maxWidth: capped.width, maxHeight: capped.height, format: info.id };
      if (info.id === 'jpeg') args.quality = normalizeQuality(quality.value);
      const response = await bridge.image.resize(args);
      if (response.status !== 'ok') return null;
      return {
        kind: 'handle',
        handle: response.value.fileHandle,
        mimeType: response.value.mimeType || info.mime,
        sizeBytes: response.value.sizeBytes || 0,
        width: response.value.width || capped.width,
        height: response.value.height || capped.height,
        name: compressName('', info.id, new Date(), index),
        label: compressName('', info.id, new Date(), index),
        originalBytes: descriptor.sizeBytes || 0,
      };
    }
    const image = await readPreview(descriptor);
    if (!image) return null;
    const size = scaledSize(image.naturalWidth, image.naturalHeight, Number(compressEdge.value));
    const encoded = await encodeImage(image, size, info, quality.value);
    if (!encoded) return null;
    const name = compressName('', info.id, new Date(), index);
    return { ...encoded, name, label: name, originalBytes: descriptor.sizeBytes || 0 };
  } finally {
    await release(descriptor.fileHandle);
  }
}

function chooseBatch() {
  if (!has('media.pick')) {
    batchInput.click();
    return;
  }
  run(async () => {
    const picked = await bridge.media.pick({ types: ['image'], limit: 5 });
    if (picked.status !== 'ok') return picked.status === 'cancelled' ? '' : message(picked);
    await clearBatch();
    const descriptors = Array.isArray(picked.value) ? picked.value : [];
    for (let index = 0; index < descriptors.length; index += 1) {
      showStatus(t('batchWorking', { current: index + 1, total: descriptors.length }));
      const compressed = await compressDescriptor(descriptors[index], index + 1);
      if (compressed) batchResults.push(compressed);
    }
    return batchSummaryMessage();
  });
}

function clearBatchAction() {
  run(async () => {
    await clearBatch();
    return '';
  });
}

/** Saves one compressed result through the host save dialog or a download. */
async function saveObject(entry) {
  if (entry.kind === 'handle') {
    if (!has('media.saveToLibrary')) return t('unsupported');
    const response = await bridge.media.saveToLibrary({ file: entry.handle });
    return response.status === 'ok' ? t('saved') : message(response);
  }
  const done = { width: entry.width, height: entry.height, size: formatBytes(entry.sizeBytes) };
  if (has('files.export')) {
    const response = await bridge.files.export({
      name: entry.name,
      mimeType: entry.mimeType,
      data: base64(await entry.blob.arrayBuffer()),
    });
    return response.status === 'ok' ? t('savedFile', done) : message(response);
  }
  download(entry.blob, entry.name);
  return t('downloaded', done);
}

/** Shares one compressed result through the host share sheet or the web share API. */
async function shareObject(entry) {
  if (entry.kind === 'handle') {
    if (!has('share.open')) return t('unsupported');
    const response = await bridge.share.open({ files: [entry.handle] });
    return response.status === 'ok' ? '' : message(response);
  }
  if (has('share.compose')) {
    const response = await bridge.share.compose({
      files: [{ name: entry.name, mimeType: entry.mimeType, data: base64(await entry.blob.arrayBuffer()) }],
    });
    return response.status === 'ok' || response.status === 'cancelled' ? '' : message(response);
  }
  const file = new File([entry.blob], entry.name, { type: entry.mimeType });
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file] });
      return '';
    } catch (error) {
      if (error?.name === 'AbortError') return t('cancelled');
      throw error;
    }
  }
  download(entry.blob, entry.name);
  return t('downloaded', { width: entry.width, height: entry.height, size: formatBytes(entry.sizeBytes) });
}

function saveCompressResult() {
  run(async () => (compressResult ? saveObject(compressResult) : ''));
}

function shareCompressResult() {
  run(async () => (compressResult ? shareObject(compressResult) : ''));
}

function saveBatchRow(index) {
  const entry = batchResults[index];
  if (!entry) return;
  run(async () => saveObject(entry));
}

function saveAllBatch() {
  run(async () => {
    for (const entry of batchResults) await saveObject(entry);
    return t('savedBatch', { n: batchResults.length });
  });
}

// MARK: - Crop stage

function toImagePoint(event) {
  const box = canvasNode.getBoundingClientRect();
  const image = item.image;
  return {
    x: clamp(((event.clientX - box.left) / (box.width || 1)) * image.naturalWidth, 0, image.naturalWidth),
    y: clamp(((event.clientY - box.top) / (box.height || 1)) * image.naturalHeight, 0, image.naturalHeight),
  };
}

/** Which corner (or the inside) the point grabs; the touch target is in screen pixels. */
function handleAt(point) {
  const reach = display.scale > 0 ? Math.max(MIN_SIZE, Math.min(28 / display.scale, crop.w * 0.3, crop.h * 0.3)) : MIN_SIZE;
  const west = Math.abs(point.x - crop.x) <= reach;
  const east = Math.abs(point.x - crop.x - crop.w) <= reach;
  const north = Math.abs(point.y - crop.y) <= reach;
  const south = Math.abs(point.y - crop.y - crop.h) <= reach;
  if (west && north) return 'nw';
  if (east && north) return 'ne';
  if (west && south) return 'sw';
  if (east && south) return 'se';
  const inside = point.x > crop.x && point.x < crop.x + crop.w && point.y > crop.y && point.y < crop.y + crop.h;
  return inside ? 'move' : 'new';
}

function beginDrag(event) {
  if (drag || !crop || !item?.image || event.button > 0) return;
  const point = toImagePoint(event);
  const handle = handleAt(point);
  drag = {
    mode: handle === 'new' ? 'new' : handle === 'move' ? 'move' : 'resize',
    handle,
    origin: point,
    rect: { ...crop },
    moved: false,
  };
  canvasNode.setPointerCapture(event.pointerId);
  event.preventDefault();
}

function dragMove(event) {
  if (!drag) return;
  const point = toImagePoint(event);
  const dx = point.x - drag.origin.x;
  const dy = point.y - drag.origin.y;
  if (Math.abs(dx) > 2 || Math.abs(dy) > 2) drag.moved = true;
  if (drag.mode === 'move') crop = moveRect(drag.rect, dx, dy, bounds());
  else if (drag.mode === 'resize') crop = resizeRect(drag.rect, drag.handle, point.x, point.y, bounds(), aspect);
  else if (drag.moved) crop = rectFromPoints(drag.origin, point, bounds(), aspect);
  paint();
  sizeLabel();
  event.preventDefault();
}

function endDrag() {
  if (!drag) return;
  if (drag.mode === 'new' && !drag.moved) crop = drag.rect;
  drag = undefined;
  draw();
}

function nudge(event) {
  if (!crop) return;
  const step = (event.shiftKey ? 0.1 : 0.02) * Math.min(bounds().width, bounds().height);
  const moves = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
  const move = moves[event.key];
  if (!move) return;
  event.preventDefault();
  crop = event.altKey || event.metaKey
    ? resizeRect(crop, 'se', crop.x + crop.w + move[0], crop.y + crop.h + move[1], bounds(), aspect)
    : moveRect(crop, move[0], move[1], bounds());
  paint();
  sizeLabel();
}

function paint() {
  if (!canvasNode || !stage || !item?.image || !crop) return;
  const available = stage.clientWidth || 320;
  const limit = Math.min(window.innerHeight * 0.46, 384);
  const fit = fitWithin({ width: item.image.naturalWidth, height: item.image.naturalHeight }, { width: available, height: limit });
  if (!fit.scale) return;
  const ratio = Math.min(3, window.devicePixelRatio || 1);
  const width = Math.round(fit.width);
  const height = Math.round(fit.height);
  const backing = [Math.round(width * ratio), Math.round(height * ratio)];
  if (canvasNode.width !== backing[0] || canvasNode.height !== backing[1]) {
    canvasNode.width = backing[0];
    canvasNode.height = backing[1];
  }
  canvasNode.style.width = `${width}px`;
  canvasNode.style.height = `${height}px`;
  display.width = width;
  display.height = height;
  display.scale = fit.scale;

  const context = canvasNode.getContext('2d');
  context.setTransform(ratio, 0, 0, ratio, 0, 0);
  context.clearRect(0, 0, width, height);
  context.drawImage(item.image, 0, 0, width, height);

  const keep = { x: crop.x * fit.scale, y: crop.y * fit.scale, w: crop.w * fit.scale, h: crop.h * fit.scale };
  context.fillStyle = 'rgba(0, 0, 0, 0.55)';
  context.fillRect(0, 0, width, keep.y);
  context.fillRect(0, keep.y, keep.x, keep.h);
  context.fillRect(keep.x + keep.w, keep.y, width - keep.x - keep.w, keep.h);
  context.fillRect(0, keep.y + keep.h, width, height - keep.y - keep.h);

  context.strokeStyle = 'rgba(255, 255, 255, 0.4)';
  context.lineWidth = 1;
  for (let step = 1; step < 3; step += 1) {
    const x = keep.x + (keep.w * step) / 3;
    const y = keep.y + (keep.h * step) / 3;
    context.beginPath();
    context.moveTo(x, keep.y);
    context.lineTo(x, keep.y + keep.h);
    context.stroke();
    context.beginPath();
    context.moveTo(keep.x, y);
    context.lineTo(keep.x + keep.w, y);
    context.stroke();
  }

  context.strokeStyle = '#fff';
  context.lineWidth = 2;
  context.strokeRect(keep.x + 1, keep.y + 1, Math.max(0, keep.w - 2), Math.max(0, keep.h - 2));
  context.lineWidth = 5;
  context.lineCap = 'round';
  const arm = Math.max(6, Math.min(18, keep.w / 3, keep.h / 3));
  for (const [x, y, sx, sy] of [
    [keep.x, keep.y, 1, 1],
    [keep.x + keep.w, keep.y, -1, 1],
    [keep.x, keep.y + keep.h, 1, -1],
    [keep.x + keep.w, keep.y + keep.h, -1, -1],
  ]) {
    context.beginPath();
    context.moveTo(x + sx * arm, y);
    context.lineTo(x, y);
    context.lineTo(x, y + sy * arm);
    context.stroke();
  }
}

function sizeLabel() {
  const node = app.querySelector('[data-crop-size]');
  if (node && crop) node.textContent = t('cropSize', { width: Math.round(crop.w), height: Math.round(crop.h) });
  if (canvasNode && crop) canvasNode.setAttribute('aria-label', cropLabel());
}

function cropLabel() {
  return `${t('cropHint')} ${t('cropSize', { width: Math.round(crop.w), height: Math.round(crop.h) })}`;
}

function observe() {
  observer?.disconnect();
  observer = undefined;
  if (!stage || typeof ResizeObserver !== 'function') return;
  observer = new ResizeObserver(() => paint());
  observer.observe(stage);
}

function setAspect(value) {
  aspect = value;
  if (aspect && crop) {
    const width = Math.min(crop.w, crop.h * aspect);
    const height = width / aspect;
    const centre = { x: crop.x + crop.w / 2, y: crop.y + crop.h / 2 };
    crop = clampRect({ x: centre.x - width / 2, y: centre.y - height / 2, w: width, h: height }, bounds());
  }
  draw();
}

function resetCrop() {
  if (!item?.image) return;
  crop = initialRect(bounds(), aspect);
  draw();
}

// MARK: - Saving the crop

function cropCanvas() {
  const size = outputSize(crop, Number(longEdge.value));
  const canvas = document.createElement('canvas');
  canvas.width = size.width;
  canvas.height = size.height;
  const context = canvas.getContext('2d');
  context.imageSmoothingEnabled = true;
  context.imageSmoothingQuality = 'high';
  context.drawImage(item.image, crop.x, crop.y, crop.w, crop.h, 0, 0, size.width, size.height);
  return canvas;
}

function shrink(canvas, factor) {
  const next = document.createElement('canvas');
  next.width = Math.max(1, Math.round(canvas.width * factor));
  next.height = Math.max(1, Math.round(canvas.height * factor));
  const context = next.getContext('2d');
  context.imageSmoothingQuality = 'high';
  context.drawImage(canvas, 0, 0, next.width, next.height);
  return next;
}

/** Encodes the crop under the share sheet's limit, trading quality and then size. */
async function encodeCrop() {
  const info = formatInfo(format.value);
  const qualities = info.lossy ? [0.92, 0.82, 0.72, 0.62, 0.5, 0.4] : [undefined];
  let canvas = cropCanvas();
  for (let pass = 0; pass < 3; pass += 1) {
    for (const qualityValue of qualities) {
      const blob = await toBlob(canvas, info.mime, qualityValue);
      if (blob && blob.type === info.mime && blob.size <= MAX_FILE_BYTES) return { blob, width: canvas.width, height: canvas.height };
    }
    if (canvas.width <= 480) break;
    canvas = shrink(canvas, 0.7);
  }
  return null;
}

function download(blob, name) {
  const url = URL.createObjectURL(blob);
  const link = h('a', { href: url, download: name });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

function saveCrop() {
  run(async () => {
    const encoded = await encodeCrop();
    if (!encoded) return t('processingError');
    const name = fileName(format.value);
    const done = { width: encoded.width, height: encoded.height, size: formatBytes(encoded.blob.size) };
    if (has('files.export')) {
      const response = await bridge.files.export({ name, mimeType: encoded.blob.type, data: base64(await encoded.blob.arrayBuffer()) });
      return response.status === 'ok' ? t('savedFile', done) : message(response);
    }
    download(encoded.blob, name);
    return t('downloaded', done);
  });
}

function shareCrop() {
  run(async () => {
    const encoded = await encodeCrop();
    if (!encoded) return t('processingError');
    const name = fileName(format.value);
    if (has('share.compose')) {
      const response = await bridge.share.compose({
        files: [{ name, mimeType: encoded.blob.type, data: base64(await encoded.blob.arrayBuffer()) }],
      });
      return response.status === 'ok' || response.status === 'cancelled' ? '' : message(response);
    }
    const file = new File([encoded.blob], name, { type: encoded.blob.type });
    if (navigator.canShare?.({ files: [file] })) {
      try {
        await navigator.share({ files: [file] });
        return '';
      } catch (error) {
        if (error?.name === 'AbortError') return t('cancelled');
        throw error;
      }
    }
    download(encoded.blob, name);
    return t('downloaded', { width: encoded.width, height: encoded.height, size: formatBytes(encoded.blob.size) });
  });
}

// MARK: - Host edits that write to the photo library

function resizeAndSave() {
  if (!maxWidth.reportValidity() || !maxHeight.reportValidity()) return;
  run(async () => {
    // The native resize operation takes JPEG or PNG only.
    const nativeFormat = formatInfo(format.value).id === 'png' ? 'png' : 'jpeg';
    const resized = await bridge.image.resize({
      file: item.handle,
      maxWidth: maxWidth.valueAsNumber,
      maxHeight: maxHeight.valueAsNumber,
      format: nativeFormat,
    });
    if (resized.status !== 'ok') return message(resized);
    try {
      const saved = await bridge.media.saveToLibrary({ file: resized.value.fileHandle });
      return saved.status === 'ok' ? t('saved') : message(saved);
    } finally {
      await release(resized.value.fileHandle);
    }
  });
}

function trim() {
  if (!start.reportValidity() || !end.reportValidity()) return;
  const from = Math.round(start.valueAsNumber * 1000);
  const to = Math.round(end.valueAsNumber * 1000);
  if (!(from < to)) {
    status = t('range');
    draw();
    return;
  }
  run(async (options) => {
    const response = await bridge.video.trim({ file: item.handle, startMs: from, endMs: to }, {
      ...options,
      onProgress: (percent) => showStatus(t('progress', { percent })),
    });
    if (response.status !== 'ok') return message(response);
    if (result) await release(result.fileHandle);
    result = response.value;
    return t('ready');
  }, true);
}

function saveResult() {
  run(async () => {
    const response = await bridge.media.saveToLibrary({ file: result.fileHandle });
    return response.status === 'ok' ? t('saved') : message(response);
  });
}

function shareResult() {
  run(async () => {
    const response = await bridge.share.open({ files: [result.fileHandle] });
    return response.status === 'ok' ? '' : message(response);
  });
}

function previewSource() {
  run(async () => {
    const response = await bridge.media.preview({ file: item.handle });
    return response.status === 'ok' ? '' : message(response);
  });
}

function previewResult() {
  run(async () => {
    const response = await bridge.media.preview({ file: result.fileHandle });
    return response.status === 'ok' ? '' : message(response);
  });
}

// MARK: - Views

function intro() {
  return h('section', { class: 'mk-card' },
    h('p', { class: 'mk-note' }, t('empty')),
    h('div', { class: 'mk-actions' }, button('choose', choose, true, 'choose')));
}

function summary() {
  return h('div', { class: 'summary' },
    h('div', { class: 'summary-text' },
      h('strong', {}, t(isVideo(item) ? 'video' : 'photo')),
      h('span', { class: 'mk-row-detail' }, describe(item))),
    h('div', { class: 'mk-actions' },
      has('media.preview') && item.handle ? button('preview', previewSource) : null,
      button('change', choose, false, 'choose')));
}

function cropCard() {
  canvasNode = h('canvas', {
    class: 'stage-canvas',
    tabindex: '0',
    role: 'img',
    'aria-label': cropLabel(),
    onpointerdown: beginDrag,
    onpointermove: dragMove,
    onpointerup: endDrag,
    onpointercancel: endDrag,
    onkeydown: nudge,
  });
  stage = h('div', { class: 'stage' }, canvasNode);
  return h('section', { class: 'mk-section' },
    h('h2', {}, t('crop')),
    h('div', { class: 'mk-card' },
      stage,
      h('div', { class: 'crop-meta' },
        h('span', { 'data-crop-size': '' }, t('cropSize', { width: Math.round(crop.w), height: Math.round(crop.h) })),
        h('button', { class: 'mk-button secondary', type: 'button', onclick: resetCrop, disabled: busy }, t('reset'))),
      h('p', { class: 'mk-note' }, t('cropHint')),
      h('div', { class: 'mk-chips', role: 'group', 'aria-label': t('aspect') },
        ASPECTS.map((option) => h('button', {
          class: 'mk-chip',
          type: 'button',
          'aria-pressed': aspect === option.value ? 'true' : 'false',
          disabled: busy,
          onclick: () => setAspect(option.value),
        }, t(option.label)))),
      h('div', { class: 'fields' }, field('outputFormat', format), field('outputSize', longEdge)),
      h('div', { class: 'mk-actions' }, button('share', shareCrop, true, 'share-crop'), button('save', saveCrop, false, 'save-crop')),
      h('p', { class: 'mk-note' }, t('shareHint'))));
}

function compressResultBlock() {
  if (!compressResult) return null;
  const detail = savingsText(compressResult.originalBytes, compressResult.sizeBytes);
  return h('div', { class: 'result-block' },
    h('p', { class: 'mk-row-detail', 'data-compress-result': '' }, `${compressResult.width} × ${compressResult.height} · ${detail}`),
    h('div', { class: 'mk-actions' },
      button('save', saveCompressResult, true, 'save-compressed'),
      button('share', shareCompressResult, false, 'share-compressed')));
}

function batchRow(entry, index) {
  const detail = savingsText(entry.originalBytes, entry.sizeBytes);
  return h('li', { class: 'batch-row' },
    h('div', { class: 'batch-main' },
      h('span', { class: 'batch-name' }, entry.label || entry.name),
      h('span', { class: 'mk-row-detail' }, `${entry.width} × ${entry.height} · ${detail}`)),
    h('button', {
      type: 'button',
      class: 'mk-button secondary small',
      disabled: busy,
      'data-action': 'save-batch-row',
      onclick: () => saveBatchRow(index),
    }, t('saveOne')));
}

function compressCard() {
  const lossy = formatInfo(compressFormat.value).lossy;
  const canCompress = Boolean(item && isImage(item) && (item.image || (item.handle && has('image.resize'))));
  const parts = [
    h('div', { class: 'fields' },
      field('outputFormat', compressFormat),
      field('maxEdge', compressEdge),
      h('label', { class: `mk-field quality-field${lossy ? '' : ' disabled'}`, 'data-quality-row': '' },
        h('span', {}, t('quality')),
        h('div', { class: 'range-row' }, quality, qualityValue)),
      h('p', { class: 'mk-note quality-note' }, t('qualityNote'))),
    h('p', { class: 'mk-note' }, t('compressHint')),
  ];
  if (item && isImage(item)) {
    if (canCompress) {
      parts.push(h('div', { class: 'mk-actions' }, button('compressOne', compressCurrent, true, 'compress-one')));
      const block = compressResultBlock();
      if (block) parts.push(block);
    } else {
      parts.push(h('p', { class: 'mk-note' }, t('compressUnavailable')));
    }
  }
  parts.push(h('div', { class: 'mk-actions' }, button('chooseBatch', chooseBatch, false, 'choose-batch')));
  if (batchResults.length) {
    const { before, after } = batchTotals();
    parts.push(
      h('div', { class: 'batch' },
        h('p', { class: 'batch-summary' }, t('batchSummary', {
          n: batchResults.length,
          before: formatBytes(before),
          after: formatBytes(after),
          percent: percentText(before, after),
        })),
        h('ul', { class: 'mk-list batch-list' }, ...batchResults.map((entry, index) => batchRow(entry, index))),
        h('div', { class: 'mk-actions' },
          button('saveAll', saveAllBatch, true, 'save-batch'),
          button('clearBatch', clearBatchAction, false, 'clear-batch'))),
    );
  }
  return h('section', { class: 'mk-section', 'data-section': 'compress' },
    h('h2', {}, t('compress')),
    h('div', { class: 'mk-card' }, parts));
}

/** The whole-frame path for hosts that cannot share pixels, or for a quick resize. */
function libraryCard() {
  if (!item?.handle || !has('image.resize') || !has('media.saveToLibrary')) return null;
  return h('details', { class: 'library', open: !item.image },
    h('summary', {}, t('library')),
    h('div', { class: 'mk-card' },
      h('p', { class: 'mk-note' }, t('libraryHint')),
      h('div', { class: 'fields' }, field('width', maxWidth), field('height', maxHeight)),
      h('div', { class: 'mk-actions' }, button('resize', resizeAndSave))));
}

function videoCard() {
  return h('section', { class: 'mk-section' },
    h('h2', {}, t('trim')),
    h('div', { class: 'mk-card' },
      item.video || null,
      has('video.trim') && item.handle
        ? [h('div', { class: 'fields' }, field('start', start), field('end', end)),
          h('div', { class: 'mk-actions' }, button('trim', trim, true))]
        : h('p', { class: 'mk-note' }, t('requiresHost'))));
}

function resultCard() {
  return h('section', { class: 'mk-section' },
    h('h2', {}, t('trimmed')),
    h('div', { class: 'mk-card' },
      h('p', { class: 'mk-row-detail' }, describe(result)),
      h('div', { class: 'mk-actions' },
        has('media.saveToLibrary') ? button('saveToPhotos', saveResult, true) : null,
        has('share.open') ? button('share', shareResult) : null,
        has('media.preview') ? button('preview', previewResult) : null)));
}

function draw() {
  stage = undefined;
  canvasNode = undefined;
  const previewable = Boolean(item?.image && crop);
  render(app,
    header(t('title'), t('subtitle')),
    item ? summary() : intro(),
    previewable ? cropCard() : null,
    item && isImage(item) && !previewable ? h('p', { class: 'mk-note' }, t('cropUnavailable')) : null,
    item && isImage(item) ? libraryCard() : null,
    compressCard(),
    item && isVideo(item) ? videoCard() : null,
    result ? resultCard() : null,
    controller ? h('div', { class: 'mk-actions' },
      h('button', { class: 'mk-button danger', type: 'button', onclick: () => controller.abort() }, t('cancel'))) : null,
    h('p', { class: 'mk-note', role: 'status', 'data-status': '' }, status));
  paint();
  observe();
  syncCompressControls();
}

draw();
host.ready();
