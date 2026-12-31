import { copyText, createI18n, h, header, host, render, toast } from './kit/kit.js';
import { openStore } from './kit/store.js';
import {
  BPM_MAX, BPM_MIN, STEPS, SWING_MAX, TRACKS, clampBpm, clampSwing, cleanPattern, cleanSettings,
  clearPattern, patternToText, randomPattern, starterPattern, stepCount, toggleStep,
} from './beat.js';
import { createDrummer } from './audio.js';
import { createEngine } from './engine.js';
import { STRINGS } from './strings.js';

const t = createI18n(STRINGS);
document.documentElement.lang = t.locale;
document.title = t('title');

const store = await openStore({ schema: 1, keys: ['pattern', 'settings'] });
const storedPattern = await store.get('pattern');
let pattern = storedPattern == null ? starterPattern() : cleanPattern(storedPattern);
let settings = cleanSettings(await store.get('settings'));

let starting = false;
let awake = false;
let wakeLock = null;
let activeStep = -1;

const drummer = createDrummer();
const root = document.getElementById('app');
const cells = TRACKS.map(() => []);
const patternUndo = [];
const UNDO_LIMIT = 16;
let undoBtn = null;
let bpmValueNode = null;
let bpmSlider = null;
let minusBtn = null;
let plusBtn = null;
let swingSlider = null;
let swingValueNode = null;
let playButton = null;

function savePattern() {
  store.set('pattern', pattern).catch(() => {});
}

function saveSettings() {
  store.set('settings', { ...settings }).catch(() => {});
}

function announceBpm() {
  const live = document.getElementById('pb-live');
  if (live) live.textContent = `${settings.bpm} BPM`;
}

function setAwake(on) {
  const want = Boolean(on);
  awake = want;
  try {
    const native = window.SnapnoteMiniApp;
    if (native?.capabilities?.includes('screen.keepAwake')) {
      const result = native.screen.keepAwake({ enabled: want });
      if (result && typeof result.catch === 'function') result.catch(() => {});
      return;
    }
  } catch {
    // The host may not offer keep-awake; fall through to the web fallback.
  }
  try {
    if (want) {
      const request = navigator.wakeLock?.request('screen');
      if (request && typeof request.then === 'function') {
        request
          .then((sentinel) => {
            if (awake) {
              wakeLock = sentinel;
            } else if (sentinel && typeof sentinel.release === 'function') {
              const result = sentinel.release();
              if (result && typeof result.catch === 'function') result.catch(() => {});
            }
          })
          .catch(() => {});
      }
    } else if (wakeLock) {
      const sentinel = wakeLock;
      wakeLock = null;
      const result = sentinel.release();
      if (result && typeof result.catch === 'function') result.catch(() => {});
    }
  } catch {
    // Wake lock is best effort.
  }
}

// ---------------------------------------------------------------- playback

function updatePlayButton() {
  if (!playButton) return;
  playButton.textContent = engine.playing ? t('stop') : t('play');
  playButton.classList.toggle('playing', engine.playing);
  playButton.setAttribute('aria-pressed', engine.playing ? 'true' : 'false');
}

function highlight(step) {
  const previous = activeStep;
  if (previous >= 0 && previous < STEPS) {
    for (let ti = 0; ti < cells.length; ti += 1) {
      if (cells[ti][previous]) cells[ti][previous].classList.remove('playing');
    }
  }
  activeStep = step;
  if (step >= 0 && step < STEPS) {
    for (let ti = 0; ti < cells.length; ti += 1) {
      if (cells[ti][step]) cells[ti][step].classList.add('playing');
    }
  }
  if (step < 0) {
    setAwake(false);
    updatePlayButton();
  }
}

const engine = createEngine({
  drummer,
  getState: () => ({ pattern, bpm: settings.bpm, swing: settings.swing }),
  onStep: highlight,
});

async function togglePlay() {
  if (starting) return;
  if (engine.playing) {
    engine.stop();
    return;
  }
  if (stepCount(pattern) === 0) {
    toast(t('emptyPlay'));
    return;
  }
  starting = true;
  try {
    const ok = await engine.start();
    if (!ok) {
      toast(t('noAudio'));
      return;
    }
    setAwake(true);
    updatePlayButton();
  } finally {
    starting = false;
  }
}

// ---------------------------------------------------------------- controls

function updateBpmUi() {
  if (bpmValueNode) bpmValueNode.textContent = String(settings.bpm);
  if (bpmSlider && Number(bpmSlider.value) !== settings.bpm) bpmSlider.value = String(settings.bpm);
  if (minusBtn) minusBtn.disabled = settings.bpm <= BPM_MIN;
  if (plusBtn) plusBtn.disabled = settings.bpm >= BPM_MAX;
  const live = document.getElementById('pb-live');
  if (live) live.textContent = `${settings.bpm} BPM`;
}

function applyBpm(value) {
  settings = cleanSettings({ ...settings, bpm: clampBpm(value) });
  updateBpmUi();
  saveSettings();
}

function adjustBpm(delta, partner) {
  const next = clampBpm(settings.bpm + delta);
  if (next === settings.bpm) {
    if (partner && !partner.disabled) partner.focus({ preventScroll: true });
    return;
  }
  applyBpm(next);
}

function updateSwingUi() {
  const percent = Math.round(settings.swing * 100);
  if (swingValueNode) swingValueNode.textContent = `${percent}%`;
  if (swingSlider && Number(swingSlider.value) !== percent) swingSlider.value = String(percent);
}

function updateCell(trackIndex, step) {
  const track = TRACKS[trackIndex];
  const node = cells[trackIndex][step];
  if (!node) return;
  const on = Boolean(pattern[track.id][step]);
  const name = t(track.nameKey);
  node.setAttribute('aria-pressed', on ? 'true' : 'false');
  node.setAttribute('aria-label', t('stepLabel', { track: name, n: step + 1, state: on ? t('on') : t('off') }));
}

function refreshGrid() {
  for (let ti = 0; ti < TRACKS.length; ti += 1) {
    for (let step = 0; step < STEPS; step += 1) updateCell(ti, step);
  }
}

function updateUndoButton() {
  if (undoBtn) undoBtn.disabled = patternUndo.length === 0;
}

function pushPatternUndo() {
  patternUndo.push(cleanPattern(pattern));
  if (patternUndo.length > UNDO_LIMIT) patternUndo.shift();
  updateUndoButton();
}

function undoPattern() {
  const previous = patternUndo.pop();
  if (!previous) return;
  pattern = previous;
  refreshGrid();
  updateUndoButton();
  savePattern();
}

async function onCell(trackIndex, step) {
  const track = TRACKS[trackIndex];
  pushPatternUndo();
  pattern = toggleStep(pattern, trackIndex, step);
  updateCell(trackIndex, step);
  savePattern();
  if (pattern[track.id][step] && !engine.playing) {
    drummer.preview(track.id).catch(() => {});
  }
}

function rollPattern() {
  pushPatternUndo();
  pattern = randomPattern(Math.random);
  refreshGrid();
  savePattern();
}

function clearAll() {
  pushPatternUndo();
  pattern = clearPattern();
  refreshGrid();
  savePattern();
  toast(t('cleared'));
}

async function copyPattern() {
  const ok = await copyText(patternToText(pattern, settings));
  toast(ok ? t('copied') : t('copyFailed'));
}

// ---------------------------------------------------------------- build

function trackBlock(trackIndex) {
  const track = TRACKS[trackIndex];
  const name = t(track.nameKey);
  const label = h(
    'div',
    { class: 'track-name', 'data-track': track.id },
    h('span', { class: 'track-dot', 'aria-hidden': 'true' }),
    name,
  );
  const grid = h('div', { class: 'track-grid', role: 'group', 'aria-label': name });
  // Four beats per row in two rows: an 8px wider gap between beats groups the bar.
  for (let row = 0; row < 2; row += 1) {
    const line = h('div', { class: 'step-row' });
    for (let beat = 0; beat < 2; beat += 1) {
      const group = h('div', { class: 'step-group' });
      for (let inBeat = 0; inBeat < 4; inBeat += 1) {
        const step = row * 8 + beat * 4 + inBeat;
        const on = Boolean(pattern[track.id][step]);
        const cell = h('button', {
          type: 'button',
          class: 'step-cell',
          'data-track': track.id,
          'data-step': String(step),
          'aria-pressed': on ? 'true' : 'false',
          'aria-label': t('stepLabel', { track: name, n: step + 1, state: on ? t('on') : t('off') }),
          onclick: () => onCell(trackIndex, step),
        });
        cells[trackIndex][step] = cell;
        group.append(cell);
      }
      line.append(group);
    }
    grid.append(line);
  }
  const block = h(
    'div',
    { class: `track track-${track.id}`, style: `--track-color:${track.swatch}` },
    h('div', { class: 'track-head' }, label),
    grid,
  );
  return block;
}

function build() {
  bpmValueNode = h('span', { class: 'bpm-value' }, String(settings.bpm));
  minusBtn = h(
    'button',
    { type: 'button', class: 'round-button', 'data-key': 'slower', 'aria-label': t('slower'), onclick: () => adjustBpm(-1, plusBtn) },
    '−',
  );
  plusBtn = h(
    'button',
    { type: 'button', class: 'round-button', 'data-key': 'faster', 'aria-label': t('faster'), onclick: () => adjustBpm(1, minusBtn) },
    '+',
  );
  bpmSlider = h('input', {
    class: 'slider',
    type: 'range',
    min: BPM_MIN,
    max: BPM_MAX,
    step: 1,
    value: settings.bpm,
    'aria-label': t('tempo'),
    oninput: (event) => {
      const value = Number(event.target.value);
      if (Number.isFinite(value)) {
        settings = cleanSettings({ ...settings, bpm: value });
        if (bpmValueNode) bpmValueNode.textContent = String(settings.bpm);
        const live = document.getElementById('pb-live');
        if (live) live.textContent = `${settings.bpm} BPM`;
      }
    },
    onchange: () => applyBpm(settings.bpm),
  });
  const swingPercent = Math.round(settings.swing * 100);
  swingSlider = h('input', {
    id: 'pb-swing',
    class: 'slider',
    type: 'range',
    min: 0,
    max: Math.round(SWING_MAX * 100),
    step: 5,
    value: swingPercent,
    oninput: (event) => {
      const value = Number(event.target.value);
      if (Number.isFinite(value)) {
        settings = cleanSettings({ ...settings, swing: clampSwing(value / 100) });
        if (swingValueNode) swingValueNode.textContent = `${Math.round(settings.swing * 100)}%`;
      }
    },
    onchange: () => {
      updateSwingUi();
      saveSettings();
    },
  });
  swingValueNode = h('span', { class: 'swing-value' }, `${swingPercent}%`);

  playButton = h(
    'button',
    { type: 'button', class: 'mk-button block play-button', 'data-action': 'play', 'data-key': 'play', onclick: togglePlay },
    t('play'),
  );

  const blocks = TRACKS.map((_, index) => trackBlock(index));
  undoBtn = h(
    'button',
    { type: 'button', class: 'mk-button secondary action-button', 'data-action': 'undo', onclick: undoPattern },
    t('undo'),
  );

  render(
    root,
    header(t('title'), t('subtitle')),
    h(
      'section',
      { class: 'mk-card transport-card' },
      h(
        'div',
        { class: 'bpm-row' },
        minusBtn,
        h('div', { class: 'bpm-display' }, bpmValueNode, h('span', { class: 'bpm-unit' }, 'BPM')),
        plusBtn,
      ),
      h(
        'div',
        { class: 'knob-row' },
        h('label', { class: 'knob' }, h('span', { class: 'knob-label' }, t('tempo')), bpmSlider),
        h(
          'label',
          { class: 'knob' },
          h('span', { class: 'knob-label' }, t('swing')),
          h('span', { class: 'swing-line' }, swingSlider, swingValueNode),
        ),
      ),
      playButton,
    ),
    h('section', { class: 'mk-card grid-card' }, blocks),
    h(
      'div',
      { class: 'action-row' },
      h(
        'button',
        { type: 'button', class: 'mk-button secondary action-button', 'data-action': 'roll', onclick: rollPattern },
        t('roll'),
      ),
      h(
        'button',
        { type: 'button', class: 'mk-button secondary action-button', 'data-action': 'clear', onclick: clearAll },
        t('clear'),
      ),
      undoBtn,
      h(
        'button',
        { type: 'button', class: 'mk-button secondary action-button', 'data-action': 'copy', onclick: copyPattern },
        t('copy'),
      ),
    ),
  );
  updateBpmUi();
  updateSwingUi();
  updatePlayButton();
  updateUndoButton();
}

document.addEventListener('visibilitychange', () => {
  if (document.hidden) engine.stop();
});
const nativeBridge = window.SnapnoteMiniApp;
if (nativeBridge?.on) nativeBridge.on('pause', () => engine.stop());

build();
host.ready();
