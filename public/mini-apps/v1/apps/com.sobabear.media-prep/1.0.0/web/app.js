import { createI18n, h, header, host, render } from './kit/kit.js';
import { strings } from './strings.js';

const t = createI18n(strings);
const bridge = window.SnapnoteMiniApp;
const app = document.querySelector('#app');
const has = (operation) => bridge?.capabilities?.includes(operation);
document.documentElement.lang = t.locale;
document.title = t('title');

let source;
let result;
let busy = false;
let status = '';
let controller;
const width = h('input', { type: 'number', min: 1, max: 4096, value: 1280, required: true });
const height = h('input', { type: 'number', min: 1, max: 4096, value: 1280, required: true });
const start = h('input', { type: 'number', min: 0, step: 0.001, value: 0, required: true });
const end = h('input', { type: 'number', min: 0.001, step: 0.001, value: 3, required: true });
const format = h('select', {}, h('option', { value: 'jpeg' }, 'JPEG'), h('option', { value: 'png' }, 'PNG'));

async function run(call, onDone, cancellable = false) {
  if (busy) return;
  busy = true;
  status = t('working');
  controller = cancellable ? new AbortController() : undefined;
  draw();
  try {
    const response = await call({
      signal: controller?.signal,
      onProgress(percent) {
        status = t('progress', { percent });
        app.querySelector('[role="status"]').textContent = status;
      },
    });
    if (response.status === 'ok') {
      status = '';
      await onDone?.(response.value);
    } else if (response.status === 'error') {
      status = response.code ? t('error', { code: response.code }) : t('processingError');
    } else {
      status = t(response.status);
    }
  } catch {
    status = t('processingError');
  } finally {
    controller = undefined;
    busy = false;
    draw();
  }
}

function button(label, action, primary = false) {
  return h('button', { class: primary ? 'primary' : '', type: 'button', onclick: action, disabled: busy }, t(label));
}

function field(label, input) {
  return h('label', {}, t(label), input);
}

function describe(item) {
  return t('media', item) + (item.durationMs ? ' · ' + t('duration', { seconds: item.durationMs / 1000 }) : '');
}

async function release(item) {
  if (item) await bridge.media.release({ file: item.fileHandle });
}

async function select(items) {
  await release(result);
  await release(source);
  source = items[0];
  result = undefined;
  if (source?.durationMs) {
    start.value = 0;
    end.max = source.durationMs / 1000;
    end.value = Math.min(3, source.durationMs / 1000);
  }
}

async function edit(item) {
  await release(result);
  result = item;
  status = t('ready');
}

function imageControls() {
  return h('section', { class: 'fields' },
    field('format', format),
    has('image.resize') ? field('width', width) : null,
    has('image.resize') ? field('height', height) : null,
    has('image.resize') ? button('resize', () => {
      if (!width.reportValidity() || !height.reportValidity()) return;
      run((options) => bridge.image.resize({
        file: source.fileHandle, maxWidth: width.valueAsNumber, maxHeight: height.valueAsNumber, format: format.value,
      }, options), edit, true);
    }, true) : null,
    has('image.convert') ? button('convert', () => run(
      (options) => bridge.image.convert({ file: source.fileHandle, format: format.value }, options), edit, true,
    )) : null);
}

function videoControls() {
  return h('section', { class: 'fields' },
    field('start', start), field('end', end),
    button('trim', () => {
      if (!start.reportValidity() || !end.reportValidity()) return;
      run((options) => bridge.video.trim({
        file: source.fileHandle, startMs: Math.round(start.valueAsNumber * 1000), endMs: Math.round(end.valueAsNumber * 1000),
      }, options), edit, true);
    }, true));
}

function draw() {
  render(app, header(t('title'), t('subtitle')),
    has('media.pick') ? button('choose', () => run(() => bridge.media.pick({ types: ['image', 'video'] }), select), !source)
      : h('p', {}, t('requiresHost')),
    source ? h('section', { class: 'media' },
      h('strong', {}, t('original')), h('p', {}, describe(source)),
      has('media.preview') ? button('previewSource', () => run(() => bridge.media.preview({ file: source.fileHandle }))) : null,
      source.durationMs ? has('video.trim') ? videoControls() : null : imageControls(),
    ) : null,
    result ? h('section', { class: 'media' },
      h('strong', {}, t('result')), h('p', {}, describe(result)),
      has('media.preview') ? button('previewResult', () => run(() => bridge.media.preview({ file: result.fileHandle }))) : null,
      has('media.saveToLibrary') ? button('save', () => run(() => bridge.media.saveToLibrary({ file: result.fileHandle }),
        () => { status = t('saved'); }), true) : null,
      has('share.open') ? button('share', () => run(() => bridge.share.open({ files: [result.fileHandle] }))) : null,
    ) : null,
    controller ? h('button', { type: 'button', onclick: () => controller.abort() }, t('cancel')) : null,
    h('p', { role: 'status' }, status));
}

draw();
host.ready();
