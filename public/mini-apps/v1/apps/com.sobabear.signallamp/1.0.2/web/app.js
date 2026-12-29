import { copyText, createI18n, h, header, host, render, toast } from './kit/kit.js';
import { openStore } from './kit/store.js';
import {
  MAX_CHARS,
  MORSE,
  SPEEDS,
  buildSchedule,
  cleanWpm,
  normalizeText,
  secondsLabel,
  textToMorse,
} from './morse.js';
import { STRINGS } from './strings.js';

const t = createI18n(STRINGS);
document.documentElement.lang = t.locale;
document.title = t('title');

const store = await openStore({ schema: 1, keys: ['draft', 'settings'] });
const savedDraft = await store.get('draft');
const savedSettings = await store.get('settings');
const state = {
  text: typeof savedDraft === 'string' ? normalizeText(savedDraft) : 'SOS',
  wpm: cleanWpm(savedSettings ? savedSettings.wpm : undefined),
};

const native = typeof window !== 'undefined' ? window.SnapnoteMiniApp : undefined;
const can = (operation) => Boolean(native?.capabilities?.includes(operation));
const root = document.getElementById('app');

let playing = false;
let runToken = 0;
let audioCtx = null;
let activeOsc = null;
let torchNoteMode = can('torch.set') ? 'ready' : 'browser';
let saveTimer = 0;

// ------------------------------------------------------------ native helpers

function setTorch(on, { silent = false } = {}) {
  if (!can('torch.set') || !native?.torch?.set) return;
  try {
    const request = native.torch.set(on ? { on: true } : { on: false });
    if (request && typeof request.then === 'function') {
      request
        .then((response) => {
          if (response && response.status === 'ok') return;
          if (response && response.status === 'cancelled') return;
          if (!silent) {
            torchNoteMode = 'failed';
            paintTorchNote();
          }
        })
        .catch(() => {
          if (!silent) {
            torchNoteMode = 'failed';
            paintTorchNote();
          }
        });
    }
  } catch {
    if (!silent) {
      torchNoteMode = 'failed';
      paintTorchNote();
    }
  }
}

function setAwake(on) {
  try {
    if (native?.capabilities?.includes('screen.keepAwake')) {
      const request = native.screen.keepAwake({ enabled: Boolean(on) });
      if (request && typeof request.catch === 'function') request.catch(() => {});
    }
  } catch {
    // Keeping the screen on is optional.
  }
}

function pulse(style) {
  try {
    if (native?.capabilities?.includes('haptics.play')) {
      const request = native.haptics.play({ style });
      if (request && typeof request.catch === 'function') request.catch(() => {});
    } else if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(style === 'medium' ? 18 : 8);
    }
  } catch {
    // Haptics are a nice extra.
  }
}

// ------------------------------------------------------------ sound

function ensureAudio() {
  if (!audioCtx) {
    const Ctor = window.AudioContext || window.webkitAudioContext;
    if (!Ctor) return null;
    try {
      audioCtx = new Ctor();
    } catch {
      audioCtx = null;
    }
  }
  return audioCtx;
}

function beep(ms) {
  const ctx = ensureAudio();
  if (!ctx) return;
  try {
    if (ctx.state === 'suspended') {
      const resumed = ctx.resume();
      if (resumed && typeof resumed.catch === 'function') resumed.catch(() => {});
    }
    if (activeOsc) {
      try {
        activeOsc.stop();
      } catch {
        // already stopped
      }
      activeOsc = null;
    }
    const now = ctx.currentTime;
    const length = Math.max(0.05, ms / 1000);
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.value = 660;
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(0.22, now + 0.008);
    gain.gain.setValueAtTime(0.22, now + Math.max(0.008, length - 0.012));
    gain.gain.exponentialRampToValueAtTime(0.0001, now + length + 0.004);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + length + 0.02);
    activeOsc = osc;
    osc.onended = () => {
      if (activeOsc === osc) activeOsc = null;
    };
  } catch {
    // Audio is optional.
  }
}

function stopBeep() {
  if (activeOsc) {
    try {
      activeOsc.stop();
    } catch {
      // already stopped
    }
    activeOsc = null;
  }
}

// ------------------------------------------------------------ view

const lampEl = h('div', { class: 'sl-lamp', role: 'img', 'aria-label': t('lampLabel') });
const charEl = h('span', { class: 'sl-lamp-char' }, '·');
const codeEl = h('span', { class: 'sl-lamp-code', 'aria-hidden': 'true' });
lampEl.append(charEl, codeEl);

const statusEl = h('p', { class: 'sl-status', role: 'status', 'aria-live': 'polite' }, t('statusReady'));
const progressFill = h('span', { class: 'sl-progress-fill' });
const progressEl = h('div', { class: 'sl-progress', 'aria-hidden': 'true' }, progressFill);

const textInput = h('input', {
  type: 'text',
  class: 'mk-input sl-input',
  value: state.text,
  maxlength: MAX_CHARS,
  placeholder: t('placeholder'),
  autocomplete: 'off',
  autocapitalize: 'characters',
  autocorrect: 'off',
  spellcheck: 'false',
  enterkeyhint: 'done',
  'aria-label': t('messageLabel'),
  oninput: () => {
    if (playing) stopPlayback(t('stopped'));
    state.text = normalizeText(textInput.value);
    queueSave();
    updatePreview();
  },
  onblur: () => {
    const clean = normalizeText(textInput.value);
    if (textInput.value !== clean) textInput.value = clean;
  },
});

const morseOut = h('p', { class: 'sl-morse' });
const durationEl = h('span', { class: 'sl-duration' });
const copyBtn = h('button', { type: 'button', class: 'sl-chip-btn', onclick: copyMorse }, t('copyMorse'));
const playBtn = h(
  'button',
  {
    type: 'button',
    class: 'mk-button block sl-primary',
    'aria-pressed': 'false',
    onclick: () => {
      if (playing) stopPlayback();
      else startPlayback();
    },
  },
  t('play'),
);
const torchNote = h('p', { class: 'mk-note sl-torch-note' });

const speedButtons = SPEEDS.map((value) => {
  const button = h(
    'button',
    {
      type: 'button',
      class: 'sl-speed',
      'aria-pressed': value === state.wpm ? 'true' : 'false',
      onclick: () => setSpeed(value),
    },
    t('speedWpm', { wpm: value }),
  );
  return { button, value };
});

const referenceDetails = h(
  'details',
  { class: 'mk-card sl-ref' },
  h('summary', null, t('reference')),
  h(
    'div',
    { class: 'sl-ref-grid' },
    Object.entries(MORSE).map(([char, code]) => h('span', { class: 'sl-ref-item' }, h('b', null, char), h('code', null, code))),
  ),
);

function paintTorchNote() {
  if (torchNoteMode === 'failed') torchNote.textContent = t('torchFailedNote');
  else if (torchNoteMode === 'browser') torchNote.textContent = t('torchBrowserNote');
  else torchNote.textContent = t('torchReadyNote');
}

function queueSave() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    store.set('draft', state.text).catch(() => {});
  }, 400);
}

function setSpeed(wpm) {
  if (playing) stopPlayback(t('stopped'));
  state.wpm = cleanWpm(wpm);
  for (const { button, value } of speedButtons) {
    button.setAttribute('aria-pressed', value === state.wpm ? 'true' : 'false');
  }
  store.set('settings', { wpm: state.wpm }).catch(() => {});
  updatePreview();
}

function updateControls() {
  playBtn.textContent = playing ? t('stop') : t('play');
  playBtn.classList.toggle('sl-stop', playing);
  playBtn.setAttribute('aria-pressed', playing ? 'true' : 'false');
  playBtn.disabled = !playing && !normalizeText(state.text);
}

function updatePreview() {
  const schedule = buildSchedule(state.text, state.wpm);
  const morse = textToMorse(state.text);
  morseOut.textContent = morse || t('emptyMorse');
  morseOut.classList.toggle('empty', !morse);
  durationEl.textContent = schedule.durationMs ? t('durationHint', { seconds: secondsLabel(schedule.durationMs), wpm: schedule.wpm }) : '';
  copyBtn.disabled = !morse;
  updateControls();
}

function paintIdle(statusText) {
  lampEl.classList.remove('on');
  charEl.textContent = '·';
  codeEl.replaceChildren();
  progressFill.style.width = '0%';
  statusEl.textContent = statusText;
}

function paintStep(step, schedule, index) {
  lampEl.classList.toggle('on', step.on);
  const letter = schedule.letters[step.letter];
  if (step.on && letter) {
    charEl.textContent = letter.char;
    codeEl.replaceChildren(
      ...[...letter.code].map((symbol, symbolIndex) =>
        h('span', { class: symbolIndex === step.symbol ? 'sl-sym active' : 'sl-sym' }, symbol),
      ),
    );
    const label = t('statusSending', { n: step.letter + 1, total: schedule.letters.length });
    if (statusEl.textContent !== label) statusEl.textContent = label;
  }
  progressFill.style.width = `${Math.round(((index + 1) / schedule.steps.length) * 100)}%`;
}

function wait(ms, token) {
  return new Promise((resolve) => {
    setTimeout(() => resolve(token === runToken), Math.max(0, Math.round(ms)));
  });
}

async function runSchedule(schedule, token) {
  for (let index = 0; index < schedule.steps.length; index += 1) {
    if (token !== runToken) return;
    const step = schedule.steps[index];
    paintStep(step, schedule, index);
    if (step.on) {
      beep(step.ms);
      const letter = schedule.letters[step.letter];
      const isDash = Boolean(letter && letter.code[step.symbol] === '-');
      pulse(isDash ? 'medium' : 'light');
      setTorch(true);
    } else {
      setTorch(false);
    }
    const alive = await wait(step.ms, token);
    if (!alive) return;
  }
  if (token !== runToken) return;
  finishPlayback();
}

function startPlayback() {
  if (playing) return;
  const schedule = buildSchedule(state.text, state.wpm);
  if (!schedule.steps.length) return;
  textInput.value = state.text;
  if (torchNoteMode === 'failed') {
    torchNoteMode = can('torch.set') ? 'ready' : 'browser';
    paintTorchNote();
  }
  playing = true;
  const token = (runToken += 1);
  updateControls();
  setAwake(true);
  const ctx = ensureAudio();
  if (ctx && ctx.state === 'suspended') {
    try {
      const resumed = ctx.resume();
      if (resumed && typeof resumed.catch === 'function') resumed.catch(() => {});
    } catch {
      // ignore
    }
  }
  paintIdle(t('statusSending', { n: 1, total: schedule.letters.length }));
  runSchedule(schedule, token);
}

function stopPlayback(statusText = t('stopped')) {
  runToken += 1;
  playing = false;
  stopBeep();
  setTorch(false, { silent: true });
  setAwake(false);
  paintIdle(statusText);
  updateControls();
}

function finishPlayback() {
  playing = false;
  stopBeep();
  setTorch(false);
  setAwake(false);
  paintIdle(t('sent'));
  pulse('success');
  updateControls();
}

function sendSos() {
  if (playing) stopPlayback(t('stopped'));
  textInput.value = 'SOS';
  state.text = 'SOS';
  queueSave();
  updatePreview();
  startPlayback();
}

async function copyMorse() {
  const morse = textToMorse(state.text);
  if (!morse) return;
  const ok = await copyText(morse);
  toast(ok ? t('copied') : t('copyFailed'));
}

function draw() {
  render(
    root,
    header(t('title'), t('subtitle')),
    h(
      'section',
      { class: 'sl-stage-card' },
      lampEl,
      statusEl,
      progressEl,
    ),
    h(
      'section',
      { class: 'mk-card sl-compose' },
      h('label', { class: 'mk-field sl-field' }, h('span', null, t('messageLabel')), textInput),
      h(
        'div',
        { class: 'sl-quick' },
        h('button', { type: 'button', class: 'sl-chip-btn sl-sos', onclick: sendSos }, t('sos')),
        copyBtn,
      ),
      h(
        'div',
        { class: 'sl-preview' },
        h('span', { class: 'sl-preview-label' }, t('morseLabel')),
        morseOut,
        durationEl,
      ),
      h(
        'div',
        { class: 'sl-speed-row' },
        h('span', { class: 'sl-speed-label' }, t('speedLabel')),
        h('div', { class: 'sl-speed-group', role: 'group', 'aria-label': t('speedLabel') }, speedButtons.map((item) => item.button)),
      ),
      playBtn,
    ),
    torchNote,
    h('p', { class: 'mk-note sl-warning' }, t('photosensitive')),
    referenceDetails,
    h('p', { class: 'mk-note sl-foot' }, t('footNote')),
  );
}

paintTorchNote();
updatePreview();
draw();
host.ready();

if (typeof native?.on === 'function') {
  native.on('pause', () => {
    if (playing) stopPlayback(t('stopped'));
  });
}
document.addEventListener('visibilitychange', () => {
  if (document.hidden && playing) stopPlayback(t('stopped'));
});
window.addEventListener('pagehide', () => {
  if (playing) stopPlayback(t('stopped'));
});
