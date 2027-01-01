import { createI18n, h, header, host, render, segments } from './kit/kit.js';
import { openStore } from './kit/store.js';
import { createChime } from './chime.js';
import {
  HOUR,
  MINUTE,
  PRESET_MINUTES,
  SECOND,
  addLap,
  cleanPomodoro,
  countdownRemaining,
  elapsedFraction,
  elapsedFrom,
  focusPosition,
  formatClock,
  formatStopwatch,
  nextPhase,
  parseDuration,
  phaseDurationMs,
  skipPhase,
} from './timer.js';
import { strings } from './strings.js';

const t = createI18n(strings);
document.documentElement.lang = t.locale;
document.title = t('title');

const store = await openStore({ schema: 1, keys: ['state'] });
const chime = createChime();
const root = document.getElementById('app');
const native = window.SnapnoteMiniApp;
const PHASES = ['focus', 'short', 'long'];
const TABS = ['timer', 'stopwatch', 'pomodoro'];
const DEFAULT_COUNTDOWN = 5 * MINUTE;
const MAX_COUNTDOWN = 23 * HOUR + 59 * MINUTE + 59 * SECOND;

/** Restores saved timers and catches up with anything that finished while away. */
function restore(raw, now) {
  const saved = raw && typeof raw === 'object' ? raw : {};
  const tab = TABS.includes(saved.tab) ? saved.tab : 'timer';

  const c = saved.countdown && typeof saved.countdown === 'object' ? saved.countdown : {};
  let durationMs = Number.isFinite(c.durationMs) && c.durationMs > 0 ? Math.round(c.durationMs) : DEFAULT_COUNTDOWN;
  durationMs = Math.min(MAX_COUNTDOWN, Math.max(SECOND, durationMs));
  let remainingMs = Number.isFinite(c.remainingMs) ? Math.max(0, Math.min(durationMs, Math.round(c.remainingMs))) : durationMs;
  let endAt = Number.isFinite(c.endAt) ? c.endAt : 0;
  let running = Boolean(c.running) && endAt > 0;
  let done = Boolean(c.done) && !running;
  if (running) {
    remainingMs = countdownRemaining(endAt, now);
    if (remainingMs <= 0) {
      running = false;
      endAt = 0;
      remainingMs = 0;
      done = true;
    }
  } else if (done) {
    remainingMs = 0;
  } else if (remainingMs <= 0) {
    remainingMs = durationMs;
  }
  const countdown = { durationMs, remainingMs, endAt, running, done };

  const sw = saved.stopwatch && typeof saved.stopwatch === 'object' ? saved.stopwatch : {};
  const laps = Array.isArray(sw.laps)
    ? sw.laps
        .filter((lap) => lap && Number.isFinite(lap.totalMs) && Number.isFinite(lap.splitMs))
        .slice(0, 200)
        .map((lap, index) => ({
          index: index + 1,
          totalMs: Math.max(0, Math.round(lap.totalMs)),
          splitMs: Math.max(0, Math.round(lap.splitMs)),
        }))
    : [];
  const stopwatch = {
    running: Boolean(sw.running) && Number.isFinite(sw.startedAt) && sw.startedAt > 0,
    startedAt: Number.isFinite(sw.startedAt) && sw.startedAt > 0 ? sw.startedAt : 0,
    accumulatedMs: Number.isFinite(sw.accumulatedMs) && sw.accumulatedMs > 0 ? Math.round(sw.accumulatedMs) : 0,
    laps,
  };

  const p = saved.pomodoro && typeof saved.pomodoro === 'object' ? saved.pomodoro : {};
  const settings = cleanPomodoro(p.settings);
  let phase = PHASES.includes(p.phase) ? p.phase : 'focus';
  let completedFocus = Number.isFinite(p.completedFocus) ? Math.max(0, Math.round(p.completedFocus)) : 0;
  let phaseMs = phaseDurationMs(settings, phase);
  let pomodoroRemaining = phaseMs;
  if (Number.isFinite(p.remainingMs) && p.remainingMs > 0) {
    pomodoroRemaining = Math.min(phaseMs, Math.round(p.remainingMs));
  }
  let pomodoroEndAt = Number.isFinite(p.endAt) ? p.endAt : 0;
  let pomodoroRunning = Boolean(p.running) && pomodoroEndAt > 0;
  if (pomodoroRunning) {
    pomodoroRemaining = countdownRemaining(pomodoroEndAt, now);
    if (pomodoroRemaining <= 0) {
      const next = nextPhase(phase, completedFocus, settings);
      phase = next.phase;
      completedFocus = next.completedFocus;
      pomodoroRemaining = phaseDurationMs(settings, phase);
      pomodoroRunning = false;
      pomodoroEndAt = 0;
    }
  } else {
    pomodoroEndAt = 0;
  }
  if (!(pomodoroRemaining > 0)) pomodoroRemaining = phaseDurationMs(settings, phase);
  const pomodoro = {
    settings,
    phase,
    completedFocus,
    remainingMs: pomodoroRemaining,
    endAt: pomodoroEndAt,
    running: pomodoroRunning,
  };

  return { tab, countdown, stopwatch, pomodoro };
}

const state = restore(await store.get('state'), Date.now());
let announcement = '';
let awake = false;
let wakeLock = null;
let clockNode = null;
let progressNode = null;
let dialNode = null;

const RING_RADIUS = 46;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

function saveState() {
  store
    .set('state', {
      tab: state.tab,
      countdown: state.countdown,
      stopwatch: state.stopwatch,
      pomodoro: state.pomodoro,
    })
    .catch(() => {});
}

// MARK: - Screen wake

function anyRunning() {
  return state.countdown.running || state.stopwatch.running || state.pomodoro.running;
}

/** Keeps the screen on while any timer runs; falls back to the screen wake lock API. */
function syncWake(force = false) {
  const want = anyRunning();
  if (!force && want === awake) return;
  const previousLock = wakeLock;
  wakeLock = null;
  awake = want;
  try {
    if (previousLock && typeof previousLock.release === 'function') {
      const result = previousLock.release();
      if (result && typeof result.catch === 'function') result.catch(() => {});
    }
  } catch {
    // Release is best effort.
  }
  try {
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
            if (awake) wakeLock = sentinel;
            else if (sentinel && typeof sentinel.release === 'function') sentinel.release();
          })
          .catch(() => {});
      }
    }
  } catch {
    // Wake lock is best effort.
  }
}

// MARK: - Sound and vibration

function unlockAudio() {
  chime.unlock().catch(() => {});
}

function alertDone() {
  chime.ring();
  try {
    navigator.vibrate?.([180, 90, 180]);
  } catch {
    // Vibration is optional.
  }
}

// MARK: - Controls kept across redraws

const hoursInput = h('input', { class: 'mk-input', type: 'number', min: 0, max: 23, value: 0, inputmode: 'numeric', required: true });
const minutesInput = h('input', { class: 'mk-input', type: 'number', min: 0, max: 59, value: 5, inputmode: 'numeric', required: true });
const secondsInput = h('input', { class: 'mk-input', type: 'number', min: 0, max: 59, value: 0, inputmode: 'numeric', required: true });

const pomodoroSettings = state.pomodoro.settings;
const focusInput = h('input', { class: 'mk-input', type: 'number', min: 1, max: 180, value: pomodoroSettings.focus, inputmode: 'numeric', required: true });
const shortInput = h('input', { class: 'mk-input', type: 'number', min: 1, max: 60, value: pomodoroSettings.short, inputmode: 'numeric', required: true });
const longInput = h('input', { class: 'mk-input', type: 'number', min: 1, max: 120, value: pomodoroSettings.long, inputmode: 'numeric', required: true });
const longEveryInput = h('input', { class: 'mk-input', type: 'number', min: 2, max: 8, value: pomodoroSettings.longEvery, inputmode: 'numeric', required: true });
const autoStartInput = h('input', { type: 'checkbox', checked: pomodoroSettings.autoStart });
for (const input of [focusInput, shortInput, longInput, longEveryInput, autoStartInput]) {
  input.addEventListener('change', updatePomodoroSettings);
}

// MARK: - Countdown actions

function startCountdown(durationMs) {
  const duration = Math.min(MAX_COUNTDOWN, Math.max(SECOND, Math.round(durationMs)));
  state.countdown = {
    durationMs: duration,
    remainingMs: duration,
    endAt: Date.now() + duration,
    running: true,
    done: false,
  };
  announcement = '';
  unlockAudio();
  saveState();
  draw();
}

function toggleCountdown() {
  const c = state.countdown;
  if (c.running) {
    state.countdown = { ...c, running: false, endAt: 0, remainingMs: countdownRemaining(c.endAt, Date.now()) };
  } else if (c.done || c.remainingMs <= 0) {
    startCountdown(c.durationMs);
    return;
  } else {
    state.countdown = { ...c, running: true, endAt: Date.now() + c.remainingMs };
    unlockAudio();
  }
  saveState();
  draw();
}

function addCountdownMinute() {
  const c = state.countdown;
  if (c.done) return;
  if (c.running) {
    state.countdown = {
      ...c,
      endAt: c.endAt + MINUTE,
      durationMs: c.durationMs + MINUTE,
      remainingMs: countdownRemaining(c.endAt, Date.now()) + MINUTE,
    };
  } else {
    const remainingMs = c.remainingMs + MINUTE;
    state.countdown = { ...c, remainingMs, durationMs: Math.max(c.durationMs, remainingMs) };
  }
  saveState();
  draw();
}

function resetCountdown() {
  state.countdown = {
    ...state.countdown,
    running: false,
    endAt: 0,
    remainingMs: state.countdown.durationMs,
    done: false,
  };
  announcement = '';
  saveState();
  draw();
}

function startCustomCountdown() {
  if (!hoursInput.reportValidity() || !minutesInput.reportValidity() || !secondsInput.reportValidity()) return;
  const duration = parseDuration(hoursInput.value, minutesInput.value, secondsInput.value);
  if (duration <= 0) return;
  startCountdown(duration);
}

function finishCountdown() {
  state.countdown = { ...state.countdown, running: false, endAt: 0, remainingMs: 0, done: true };
  announcement = t('timeUpMessage');
  alertDone();
  saveState();
  draw();
}

// MARK: - Stopwatch actions

function toggleStopwatch() {
  const sw = state.stopwatch;
  const now = Date.now();
  if (sw.running) {
    state.stopwatch = {
      running: false,
      startedAt: 0,
      accumulatedMs: elapsedFrom(sw, now),
      laps: sw.laps,
    };
  } else {
    state.stopwatch = {
      running: true,
      startedAt: now,
      accumulatedMs: sw.accumulatedMs,
      laps: sw.laps,
    };
  }
  saveState();
  draw();
}

function resetStopwatch() {
  state.stopwatch = { running: false, startedAt: 0, accumulatedMs: 0, laps: [] };
  announcement = '';
  saveState();
  draw();
}

function lapStopwatch() {
  if (!state.stopwatch.running) return;
  const elapsed = elapsedFrom(state.stopwatch, Date.now());
  state.stopwatch = { ...state.stopwatch, laps: addLap(state.stopwatch.laps, elapsed) };
  saveState();
  draw();
}

// MARK: - Pomodoro actions

function togglePomodoro() {
  const p = state.pomodoro;
  const now = Date.now();
  if (p.running) {
    state.pomodoro = { ...p, running: false, endAt: 0, remainingMs: countdownRemaining(p.endAt, now) };
  } else {
    const remainingMs = p.remainingMs > 0 ? p.remainingMs : phaseDurationMs(p.settings, p.phase);
    state.pomodoro = { ...p, running: true, endAt: now + remainingMs, remainingMs };
    unlockAudio();
  }
  saveState();
  draw();
}

function resetPomodoro() {
  const p = state.pomodoro;
  state.pomodoro = {
    ...p,
    running: false,
    endAt: 0,
    remainingMs: phaseDurationMs(p.settings, p.phase),
  };
  announcement = '';
  saveState();
  draw();
}

function skipPomodoro() {
  const p = state.pomodoro;
  const next = skipPhase(p.phase, p.completedFocus);
  const remainingMs = phaseDurationMs(p.settings, next.phase);
  const now = Date.now();
  const keepRunning = p.running && p.settings.autoStart;
  state.pomodoro = {
    ...p,
    phase: next.phase,
    completedFocus: next.completedFocus,
    remainingMs,
    endAt: keepRunning ? now + remainingMs : 0,
    running: keepRunning,
  };
  announcement = '';
  saveState();
  draw();
}

function finishPomodoroPhase() {
  const p = state.pomodoro;
  const next = nextPhase(p.phase, p.completedFocus, p.settings);
  const remainingMs = phaseDurationMs(p.settings, next.phase);
  const now = Date.now();
  const autoStart = p.settings.autoStart;
  state.pomodoro = {
    ...p,
    phase: next.phase,
    completedFocus: next.completedFocus,
    remainingMs,
    endAt: autoStart ? now + remainingMs : 0,
    running: autoStart,
  };
  announcement = next.phase === 'focus' ? t('breakOverMessage') : t('focusDoneMessage');
  alertDone();
  saveState();
  draw();
}

function updatePomodoroSettings() {
  const previous = state.pomodoro.settings;
  const settings = cleanPomodoro({
    focus: focusInput.value,
    short: shortInput.value,
    long: longInput.value,
    longEvery: longEveryInput.value,
    autoStart: autoStartInput.checked,
  });
  const p = state.pomodoro;
  const previousLength = phaseDurationMs(previous, p.phase);
  const phaseLength = phaseDurationMs(settings, p.phase);
  let remainingMs = p.remainingMs;
  if (!p.running && p.remainingMs === previousLength) remainingMs = phaseLength;
  remainingMs = Math.max(SECOND, Math.min(phaseLength, remainingMs));
  focusInput.value = String(settings.focus);
  shortInput.value = String(settings.short);
  longInput.value = String(settings.long);
  longEveryInput.value = String(settings.longEvery);
  autoStartInput.checked = settings.autoStart;
  state.pomodoro = { ...p, settings, remainingMs };
  saveState();
  draw();
}

// MARK: - Rendering

function svgEl(tag, attrs) {
  const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [name, value] of Object.entries(attrs || {})) node.setAttribute(name, String(value));
  return node;
}

function field(label, control) {
  return h('label', { class: 'mk-field' }, h('span', {}, t(label)), control);
}

function clockCard({ status, progress, actions, extra }) {
  const ring = svgEl('svg', { class: 'dial-ring', viewBox: '0 0 120 120', 'aria-hidden': 'true' });
  const fraction = progress === null || progress === undefined ? 0 : Math.max(0, Math.min(100, progress)) / 100;
  ring.append(
    svgEl('circle', { class: 'dial-track', cx: 60, cy: 60, r: RING_RADIUS }),
    svgEl('circle', {
      class: 'dial-progress',
      cx: 60,
      cy: 60,
      r: RING_RADIUS,
      'data-progress': '',
      'stroke-dasharray': RING_CIRCUMFERENCE.toFixed(2),
      'stroke-dashoffset': (RING_CIRCUMFERENCE * (1 - fraction)).toFixed(2),
    }),
  );
  const dialAttrs =
    progress === null || progress === undefined
      ? {}
      : { role: 'progressbar', 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-valuenow': progress };
  return h('section', { class: 'mk-card clock-card' },
    extra || null,
    h('div', { class: 'dial', 'data-dial': '', ...dialAttrs }, ring, h('div', { class: 'clock', 'data-clock': '' }, '')),
    h('p', { class: 'state-line' }, status),
    h('div', { class: 'mk-actions center' }, actions));
}

function countdownView() {
  const c = state.countdown;
  const remaining = c.running ? countdownRemaining(c.endAt, Date.now()) : c.remainingMs;
  const statusKey = c.done ? 'statusDone' : c.running ? 'statusRunning' : remaining < c.durationMs ? 'statusPaused' : 'statusReady';
  const progress = Math.round(elapsedFraction(remaining, c.durationMs) * 100);
  const primaryLabel = c.running ? 'pause' : c.done ? 'startAgain' : c.remainingMs < c.durationMs ? 'resume' : 'start';
  const active = c.running || c.done || c.remainingMs !== c.durationMs;
  const canAdd = !c.done && (c.running || c.remainingMs < c.durationMs);
  const actions = [
    h('button', { type: 'button', class: 'mk-button wide', 'data-action': 'countdown-toggle', onclick: toggleCountdown }, t(primaryLabel)),
    canAdd
      ? h('button', { type: 'button', class: 'mk-button secondary', 'data-action': 'countdown-add', onclick: addCountdownMinute }, t('addMinute'))
      : null,
    active
      ? h('button', { type: 'button', class: 'mk-button secondary', 'data-action': 'countdown-reset', onclick: resetCountdown }, t('reset'))
      : null,
  ];
  return [
    clockCard({ status: t(statusKey), progress, actions }),
    h('section', { class: 'mk-section' },
      h('h2', {}, t('presets')),
      h('div', { class: 'mk-card' },
        h('div', { class: 'preset-grid' },
          ...PRESET_MINUTES.map((minutes) =>
            h('button', {
              type: 'button',
              class: 'preset',
              'data-action': 'preset',
              onclick: () => startCountdown(minutes * MINUTE),
            }, t('minutePreset', { n: minutes })))))),
    h('section', { class: 'mk-section' },
      h('h2', {}, t('custom')),
      h('div', { class: 'mk-card' },
        h('div', { class: 'fields three' },
          field('hours', hoursInput),
          field('minutes', minutesInput),
          field('seconds', secondsInput)),
        h('div', { class: 'mk-actions' },
          h('button', { type: 'button', class: 'mk-button', 'data-action': 'custom-start', onclick: startCustomCountdown }, t('startCustom'))))),
  ];
}

function stopwatchView() {
  const sw = state.stopwatch;
  const elapsed = elapsedFrom(sw, Date.now());
  const statusKey = sw.running ? 'statusRunning' : elapsed > 0 ? 'statusPaused' : 'statusReady';
  const primaryLabel = sw.running ? 'pause' : elapsed > 0 ? 'resume' : 'start';
  const idle = !sw.running && elapsed === 0 && sw.laps.length === 0;
  const actions = [
    h('button', { type: 'button', class: 'mk-button wide', 'data-action': 'stopwatch-toggle', onclick: toggleStopwatch }, t(primaryLabel)),
    h('button', {
      type: 'button',
      class: 'mk-button secondary',
      'data-action': 'stopwatch-lap',
      onclick: lapStopwatch,
      disabled: !sw.running,
    }, t('lap')),
    h('button', {
      type: 'button',
      class: 'mk-button secondary',
      'data-action': 'stopwatch-reset',
      onclick: resetStopwatch,
      disabled: idle,
    }, t('reset')),
  ];
  const lapList = sw.laps.length
    ? h('ul', { class: 'mk-list lap-list' },
        ...[...sw.laps].reverse().map((lap) =>
          h('li', { class: 'mk-row lap-row' },
            h('span', { class: 'lap-index' }, t('lapLabel', { n: lap.index })),
            h('span', { class: 'mk-row-main lap-split' }, formatStopwatch(lap.splitMs)),
            h('span', { class: 'mk-row-value lap-total' }, formatStopwatch(lap.totalMs)))))
    : h('p', { class: 'mk-note' }, t('noLaps'));
  return [
    clockCard({ status: t(statusKey), progress: null, actions }),
    h('section', { class: 'mk-section' },
      h('h2', {}, t('laps')),
      h('div', { class: 'mk-card' }, lapList)),
  ];
}

function pomodoroView() {
  const p = state.pomodoro;
  const remaining = p.running ? countdownRemaining(p.endAt, Date.now()) : p.remainingMs;
  const duration = phaseDurationMs(p.settings, p.phase);
  const progress = Math.round(elapsedFraction(remaining, duration) * 100);
  const phaseKey = p.phase === 'focus' ? 'phaseFocus' : p.phase === 'short' ? 'phaseShort' : 'phaseLong';
  const primaryLabel = p.running ? 'pause' : p.remainingMs < duration ? 'resume' : 'start';
  const actions = [
    h('button', { type: 'button', class: 'mk-button wide', 'data-action': 'pomodoro-toggle', onclick: togglePomodoro }, t(primaryLabel)),
    h('button', { type: 'button', class: 'mk-button secondary', 'data-action': 'pomodoro-skip', onclick: skipPomodoro }, t('skip')),
    h('button', { type: 'button', class: 'mk-button secondary', 'data-action': 'pomodoro-reset', onclick: resetPomodoro }, t('reset')),
  ];
  const extra = h('div', { class: `phase-badge phase-${p.phase}` }, t(phaseKey));
  const status = `${t('roundInfo', {
    current: focusPosition(p.completedFocus, p.settings.longEvery),
    total: p.settings.longEvery,
  })} · ${t('completedCount', { n: p.completedFocus })}`;
  return [
    clockCard({ status, progress, actions, extra }),
    h('section', { class: 'mk-section' },
      h('h2', {}, t('sessionLengths')),
      h('div', { class: 'mk-card' },
        h('div', { class: 'fields two' },
          field('focusMinutes', focusInput),
          field('shortMinutes', shortInput),
          field('longMinutes', longInput),
          field('longEvery', longEveryInput)),
        h('label', { class: 'mk-toggle' }, h('span', {}, t('autoStart')), autoStartInput))),
  ];
}

function setClockText(text) {
  if (!clockNode) return;
  if (clockNode.textContent !== text) clockNode.textContent = text;
  const small = text.length > 5;
  if (clockNode.classList.contains('clock-small') !== small) clockNode.classList.toggle('clock-small', small);
}

function setDialProgress(fraction) {
  if (!progressNode) return;
  const clamped = Math.max(0, Math.min(1, Number.isFinite(fraction) ? fraction : 0));
  progressNode.style.strokeDashoffset = String(RING_CIRCUMFERENCE * (1 - clamped));
  if (dialNode && dialNode.getAttribute('role') === 'progressbar') {
    dialNode.setAttribute('aria-valuenow', String(Math.round(clamped * 100)));
  }
}

function paintCountdownNode(now) {
  const c = state.countdown;
  const remaining = c.running ? countdownRemaining(c.endAt, now) : c.remainingMs;
  setClockText(formatClock(remaining));
  setDialProgress(elapsedFraction(remaining, c.durationMs));
}

function paintStopwatchNode(now) {
  const elapsed = elapsedFrom(state.stopwatch, now);
  setClockText(formatStopwatch(elapsed));
  setDialProgress((elapsed % MINUTE) / MINUTE);
}

function paintPomodoroNode(now) {
  const p = state.pomodoro;
  const remaining = p.running ? countdownRemaining(p.endAt, now) : p.remainingMs;
  setClockText(formatClock(remaining));
  setDialProgress(elapsedFraction(remaining, phaseDurationMs(p.settings, p.phase)));
}

function paintNow(now = Date.now()) {
  if (state.tab === 'timer') paintCountdownNode(now);
  else if (state.tab === 'stopwatch') paintStopwatchNode(now);
  else paintPomodoroNode(now);
}

function updateTitle(now = Date.now()) {
  let clock = '';
  if (state.countdown.running) clock = formatClock(countdownRemaining(state.countdown.endAt, now));
  else if (state.pomodoro.running) clock = formatClock(countdownRemaining(state.pomodoro.endAt, now));
  else if (state.tab === 'stopwatch' && state.stopwatch.running) clock = formatStopwatch(elapsedFrom(state.stopwatch, now));
  let title = clock ? `${clock} · ${t('title')}` : t('title');
  if (!clock && state.tab === 'timer' && state.countdown.done) title = `${t('timeUp')} · ${t('title')}`;
  if (document.title !== title) document.title = title;
}

function draw() {
  clockNode = null;
  progressNode = null;
  dialNode = null;
  const tabs = segments(
    [
      { id: 'timer', label: t('tabTimer') },
      { id: 'stopwatch', label: t('tabStopwatch') },
      { id: 'pomodoro', label: t('tabPomodoro') },
    ],
    state.tab,
    (id) => {
      if (state.tab === id) return;
      state.tab = id;
      announcement = '';
      saveState();
      draw();
    },
    t('tabsLabel'),
  );
  const content = state.tab === 'timer' ? countdownView() : state.tab === 'stopwatch' ? stopwatchView() : pomodoroView();
  render(
    root,
    header(t('title'), t('subtitle')),
    tabs,
    content,
    h('p', { class: announcement ? 'notice' : 'mk-visually-hidden', role: 'status', 'aria-live': 'polite' }, announcement),
  );
  clockNode = root.querySelector('[data-clock]');
  progressNode = root.querySelector('[data-progress]');
  dialNode = root.querySelector('[data-dial]');
  syncWake();
  paintNow();
  updateTitle();
}

function tick() {
  const now = Date.now();
  if (state.countdown.running && countdownRemaining(state.countdown.endAt, now) <= 0) {
    finishCountdown();
    return;
  }
  if (state.pomodoro.running && countdownRemaining(state.pomodoro.endAt, now) <= 0) {
    finishPomodoroPhase();
    return;
  }
  paintNow(now);
  updateTitle(now);
}

document.addEventListener('visibilitychange', () => {
  if (document.hidden) return;
  tick();
  syncWake(true);
});
native?.on?.('resume', () => {
  tick();
  syncWake(true);
});

setInterval(tick, 50);
draw();
host.ready();
