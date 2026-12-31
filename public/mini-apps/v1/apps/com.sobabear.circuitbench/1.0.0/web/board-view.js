/**
 * Board Lab view: DOM, editor, serial monitor, inspector, workbench gestures
 * and the requestAnimationFrame clock. The pure sketch/board engines live in
 * sketch.js and board.js; this module connects them to a mounted container.
 */
import { h, render, toast } from './kit/kit.js';
import { LED_COLORS, formatSI } from './circuit.js';
import {
  ANALOG_PINS,
  DIGITAL_PINS,
  LED_RESISTORS,
  PIN_INPUT,
  PIN_INPUT_PULLUP,
  PIN_OUTPUT,
  PWM_PINS,
  TEMP_MAX,
  TEMP_MIN,
  cloneParts,
  computeBoardReadings,
  createBoardIO,
  createPart,
  createRuntime,
  pinLabel,
  pinIsPwm,
  resetRuntime,
  sanitizeBoard,
  silenceRuntime,
  usedPins,
  warningParams,
} from './board.js';
import {
  BOARD_PRESETS,
  BOARD_PRESET_IDS,
  DEFAULT_BOARD_PRESET,
  boardPresetCopy,
  getBoardPreset,
} from './board-presets.js';
import { compileSketch, createSketchMachine } from './sketch.js';
import {
  BOARD_VIEW_H,
  BOARD_VIEW_W,
  renderBoardWorkbench,
  sensorFractionAt,
  slotIndexAt,
  slotRect,
} from './board-render.js';
import { icon } from './icons.js';

const TRAY_TYPES = ['led', 'rgb', 'button', 'pot', 'ldr', 'temp', 'buzzer', 'servo', 'motor'];
const TRAY_ICONS = { led: 'led', rgb: 'rgb', button: 'button', pot: 'pot', ldr: 'ldr', temp: 'temp', buzzer: 'buzzer', servo: 'servo', motor: 'motor' };

function mergeWarnings(runtimeWarnings, readingWarnings) {
  const list = [];
  const seen = new Set();
  for (const warning of [...runtimeWarnings, ...readingWarnings]) {
    const key = `${warning.code}:${warning.pin ?? ''}:${warning.partId ?? ''}`;
    if (seen.has(key)) continue;
    seen.add(key);
    list.push(warning);
  }
  return list;
}

export function createBoardLab({ container, t, store, settings, persistSettings, boardMemory, isReducedMotion }) {
  const reduceMotion = () => Boolean(isReducedMotion && isReducedMotion());

  function normalizeBoard(raw) {
    const clean = sanitizeBoard(raw);
    if (!clean) return null;
    if (clean.presetId !== 'custom' && !BOARD_PRESET_IDS.includes(clean.presetId)) clean.presetId = 'custom';
    return clean;
  }

  const storedCurrent = normalizeBoard(boardMemory.current);
  const storedCustom = normalizeBoard(boardMemory.custom);
  const initialCustom = storedCustom && (storedCustom.code.trim() || storedCustom.parts.length)
    ? { presetId: 'custom', modified: false, code: storedCustom.code, parts: cloneParts(storedCustom.parts) }
    : null;
  const freshState = () => {
    const copy = boardPresetCopy(DEFAULT_BOARD_PRESET);
    return {
      presetId: copy.presetId,
      modified: false,
      code: copy.code,
      parts: copy.parts,
      custom: initialCustom,
      selectedPartId: null,
      status: 'stopped',
      error: null,
      simTime: 0,
      readings: {},
      builtin: { level: 0, lit: false },
      warnings: [],
    };
  };

  let state = freshState();
  if (storedCurrent) {
    const hasContent = storedCurrent.code.trim() || storedCurrent.parts.length;
    if (storedCurrent.presetId !== 'custom' || hasContent) {
      state = {
        ...freshState(),
        presetId: storedCurrent.presetId,
        modified: storedCurrent.modified,
        code: storedCurrent.code,
        parts: cloneParts(storedCurrent.parts),
      };
      if (state.presetId === 'custom') {
        state.custom = { presetId: 'custom', modified: false, code: state.code, parts: cloneParts(state.parts) };
      }
    }
  }

  const runtime = createRuntime();
  let machine = null;
  let raf = 0;
  let lastTs = 0;
  let destroyed = false;
  let saveTimer = 0;
  let lastSerialVersion = -1;
  let liveSlots = [];
  let pressToggleEl = null;
  let sensorInputEl = null;
  let sensorInputPartId = null;
  let drag = null;

  let examplesHost;
  let headerHost;
  let canvasEl;
  let hintEl;
  let runBtn;
  let resetBtn;
  let soundBtn;
  let statusEl;
  let statusTextEl;
  let timeEl;
  let editorEl;
  let errorHost;
  let serialEl;
  let inspectorHost;
  let canvasObserver = null;

  // Audio for buzzers.
  let audioCtx = null;
  let audioOsc = null;
  let audioGain = null;
  let audioFreq = 0;

  // ------------------------------------------------------------------ state helpers

  function findPart(id) {
    return state.parts.find((part) => part.id === id) || null;
  }

  function currentMeta() {
    if (state.presetId !== 'custom') {
      const preset = getBoardPreset(state.presetId);
      if (preset) return { name: t(preset.nameKey), desc: t(preset.descKey) };
    }
    return { name: t('board.mySketch'), desc: t('board.mySketchDesc') };
  }

  function statusKey(status = state.status) {
    return `board.status.${status === 'stopped' ? 'ready' : status === 'running' ? 'running' : status === 'paused' ? 'paused' : 'error'}`;
  }

  function markModified() {
    if (state.presetId !== 'custom' && !state.modified) {
      state.modified = true;
      renderHeader();
      return true;
    }
    return false;
  }

  function refreshReadings() {
    const result = computeBoardReadings(state.parts, runtime, state.simTime);
    state.readings = result.readings;
    state.builtin = result.builtin;
    state.warnings = mergeWarnings(runtime.warnings, result.warnings);
  }

  // ------------------------------------------------------------------ persistence

  function saveCustomSnapshot() {
    if (!state.modified || !(state.code.trim() || state.parts.length)) return;
    state.custom = { presetId: 'custom', modified: false, code: state.code, parts: cloneParts(state.parts) };
    boardMemory.custom = state.custom;
    store.set('boardCustom', state.custom).catch(() => {});
  }

  function persistNow() {
    if (saveTimer) {
      clearTimeout(saveTimer);
      saveTimer = 0;
    }
    const hadCustom = Boolean(state.custom);
    const board = { presetId: state.presetId, modified: state.modified, code: state.code, parts: cloneParts(state.parts) };
    boardMemory.current = board;
    store.set('board', board).catch(() => {});
    if (state.presetId === 'custom' && (state.code.trim() || state.parts.length)) {
      state.custom = { presetId: 'custom', modified: false, code: state.code, parts: cloneParts(state.parts) };
      boardMemory.custom = state.custom;
      store.set('boardCustom', state.custom).catch(() => {});
    } else if (state.presetId === 'custom') {
      state.custom = null;
      boardMemory.custom = null;
      store.delete('boardCustom').catch(() => {});
    }
    if (!destroyed && hadCustom !== Boolean(state.custom)) renderExamples();
  }

  function queuePersist() {
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      saveTimer = 0;
      persistNow();
    }, 220);
  }

  // ------------------------------------------------------------------ audio

  function ensureAudio() {
    if (!settings.boardSound) return;
    try {
      if (!audioCtx) {
        const Ctor = window.AudioContext || window.webkitAudioContext;
        if (!Ctor) return;
        audioCtx = new Ctor();
        audioGain = audioCtx.createGain();
        audioGain.gain.value = 0.0001;
        audioGain.connect(audioCtx.destination);
      }
      if (audioCtx.state === 'suspended') audioCtx.resume().catch(() => {});
    } catch {
      audioCtx = null;
      audioGain = null;
    }
  }

  function activeBuzzerFrequency() {
    if (!settings.boardSound || state.status !== 'running') return 0;
    for (const part of state.parts) {
      if (part.type !== 'buzzer') continue;
      const reading = state.readings[part.id];
      if (reading && reading.active) return reading.freq;
    }
    return 0;
  }

  function stopAudio() {
    if (!audioOsc) {
      audioFreq = 0;
      return;
    }
    const osc = audioOsc;
    audioOsc = null;
    audioFreq = 0;
    try {
      if (audioCtx && audioGain) {
        audioGain.gain.cancelScheduledValues(audioCtx.currentTime);
        audioGain.gain.setTargetAtTime(0.0001, audioCtx.currentTime, 0.01);
      }
    } catch {
      // Ignore audio shutdown errors.
    }
    setTimeout(() => {
      try {
        osc.stop();
      } catch {
        // Already stopped.
      }
    }, 70);
  }

  function syncAudio() {
    const freq = activeBuzzerFrequency();
    if (!freq) {
      if (audioOsc) stopAudio();
      return;
    }
    ensureAudio();
    if (!audioCtx || !audioGain) return;
    try {
      if (!audioOsc) {
        const osc = audioCtx.createOscillator();
        osc.type = 'triangle';
        osc.frequency.value = freq;
        osc.connect(audioGain);
        audioGain.gain.cancelScheduledValues(audioCtx.currentTime);
        audioGain.gain.setTargetAtTime(0.05, audioCtx.currentTime, 0.012);
        osc.start();
        audioOsc = osc;
        audioFreq = freq;
      } else if (Math.abs(audioFreq - freq) > 0.5) {
        audioOsc.frequency.setTargetAtTime(freq, audioCtx.currentTime, 0.012);
        audioFreq = freq;
      }
    } catch {
      stopAudio();
    }
  }

  // ------------------------------------------------------------------ sketch lifecycle

  function stopRaf() {
    if (raf) {
      cancelAnimationFrame(raf);
      raf = 0;
    }
  }

  function hardResetRuntime() {
    stopRaf();
    stopAudio();
    machine = null;
    resetRuntime(runtime);
    state.simTime = 0;
    state.status = 'stopped';
    state.error = null;
    lastTs = 0;
    lastSerialVersion = -1;
    refreshReadings();
  }

  function failSketch(error) {
    stopRaf();
    stopAudio();
    machine = null;
    silenceRuntime(runtime);
    state.status = 'error';
    state.error = {
      line: Number.isInteger(error && error.line) ? error.line : null,
      message: (error && error.message) || String(error),
    };
    refreshReadings();
    updateRunbar();
    updateHint();
    renderError();
    renderInspector();
    updateSerial(true);
    paintBoard();
    updateLiveDom();
  }

  function runSketch() {
    stopRaf();
    stopAudio();
    resetRuntime(runtime);
    state.simTime = 0;
    state.error = null;
    lastTs = 0;
    lastSerialVersion = -1;
    refreshReadings();
    try {
      const program = compileSketch(state.code);
      machine = createSketchMachine(program, createBoardIO(state.parts, runtime));
      machine.start(0);
    } catch (error) {
      failSketch(error);
      return;
    }
    state.status = 'running';
    refreshReadings();
    ensureAudio();
    updateRunbar();
    updateHint();
    renderError();
    renderInspector();
    updateSerial(true);
    paintBoard();
    updateLiveDom();
    startRaf();
  }

  function startRaf() {
    if (destroyed || raf) return;
    lastTs = 0;
    raf = requestAnimationFrame(tick);
  }

  function tick(ts) {
    raf = 0;
    if (destroyed || state.status !== 'running') return;
    if (!lastTs) lastTs = ts;
    const dt = Math.min(60, Math.max(0, ts - lastTs));
    lastTs = ts;
    state.simTime += dt;
    try {
      if (machine && machine.ready(state.simTime)) machine.advance(state.simTime);
    } catch (error) {
      failSketch(error);
      return;
    }
    refreshReadings();
    paintBoard(ts / 1000);
    updateSerial();
    updateLiveDom();
    syncAudio();
    raf = requestAnimationFrame(tick);
  }

  function pauseSketch() {
    if (state.status !== 'running') return;
    state.status = 'paused';
    stopRaf();
    stopAudio();
    refreshReadings();
    updateRunbar();
    updateHint();
    paintBoard();
  }

  function resumeSketch() {
    if (state.status !== 'paused') return;
    state.status = 'running';
    refreshReadings();
    ensureAudio();
    updateRunbar();
    updateHint();
    paintBoard();
    startRaf();
  }

  function stopAndReset() {
    hardResetRuntime();
    refreshAllUi();
  }

  function handleRunClick() {
    if (state.status === 'running') pauseSketch();
    else if (state.status === 'paused') resumeSketch();
    else runSketch();
  }

  // ------------------------------------------------------------------ part edits

  function commitParts({ select } = {}) {
    hardResetRuntime();
    if (select !== undefined) state.selectedPartId = select;
    if (state.selectedPartId && !findPart(state.selectedPartId)) state.selectedPartId = null;
    markModified();
    persistNow();
    refreshAllUi();
  }

  function addPart(type) {
    const created = createPart(type, state.parts);
    if (!created.ok) {
      toast(t(created.error === 'full' ? 'board.trayFull' : 'board.noPins'));
      return;
    }
    state.parts.push(created.part);
    commitParts({ select: created.part.id });
  }

  function deletePart(id) {
    const index = state.parts.findIndex((part) => part.id === id);
    if (index < 0) return;
    state.parts.splice(index, 1);
    const next = state.parts[index] || state.parts[index - 1] || null;
    commitParts({ select: next ? next.id : null });
  }

  function clearSelection() {
    state.selectedPartId = null;
    renderInspector();
    paintBoard();
  }

  function pinOptionsFor(part, type, terminal) {
    const allowed = type === 'rgb' ? PWM_PINS : type === 'pot' || type === 'ldr' || type === 'temp' ? ANALOG_PINS : DIGITAL_PINS;
    const used = usedPins(state.parts, part.id);
    if (type === 'rgb') {
      for (const [key, pin] of Object.entries(part.pins)) if (key !== terminal) used.add(pin);
    }
    const free = allowed.filter((pin) => !used.has(pin));
    const current = type === 'rgb' ? part.pins[terminal] : part.pin;
    if (!free.includes(current)) free.push(current);
    free.sort((a, b) => allowed.indexOf(a) - allowed.indexOf(b));
    return free;
  }

  function changePin(partId, terminal, pin) {
    const part = findPart(partId);
    if (!part) return;
    if (part.type === 'rgb') {
      if (part.pins[terminal] === pin) return;
      part.pins[terminal] = pin;
    } else {
      if (part.pin === pin) return;
      part.pin = pin;
    }
    commitParts({ select: partId });
  }

  function changeLedColor(partId, color) {
    const part = findPart(partId);
    if (!part || part.type !== 'led' || part.color === color) return;
    part.color = color;
    commitParts({ select: partId });
  }

  function changeResistor(partId, resistor) {
    const part = findPart(partId);
    if (!part || part.type !== 'led' || part.resistor === resistor) return;
    part.resistor = resistor;
    commitParts({ select: partId });
  }

  function setButtonPressed(partId, pressed) {
    const part = findPart(partId);
    if (!part || part.type !== 'button') return;
    runtime.pressed[partId] = Boolean(pressed);
    refreshReadings();
    updateLiveDom();
    paintBoard();
  }

  function sensorValueToSlider(part) {
    if (part.type === 'temp') return part.celsius;
    return Math.round((part.type === 'pot' ? part.position : part.light) * 1000);
  }

  function applySensorFraction(part, fraction, { persist = false } = {}) {
    if (part.type === 'pot') part.position = fraction;
    else if (part.type === 'ldr') part.light = fraction;
    else if (part.type === 'temp') part.celsius = Math.round((TEMP_MIN + fraction * (TEMP_MAX - TEMP_MIN)) * 2) / 2;
    refreshReadings();
    paintBoard();
    updateLiveDom();
    if (sensorInputEl && sensorInputPartId === part.id) sensorInputEl.value = String(sensorValueToSlider(part));
    if (persist) persistNow();
    else queuePersist();
  }

  function onSensorSliderInput(part, rawValue) {
    const value = Number(rawValue);
    if (part.type === 'temp') part.celsius = Math.min(TEMP_MAX, Math.max(TEMP_MIN, value));
    else if (part.type === 'pot') part.position = Math.min(1, Math.max(0, value / 1000));
    else if (part.type === 'ldr') part.light = Math.min(1, Math.max(0, value / 1000));
    refreshReadings();
    paintBoard();
    updateLiveDom();
    queuePersist();
  }

  // ------------------------------------------------------------------ canvas gestures

  function canvasPoint(event) {
    const rect = canvasEl.getBoundingClientRect();
    return {
      x: ((event.clientX - rect.left) / (rect.width || 1)) * BOARD_VIEW_W,
      y: ((event.clientY - rect.top) / (rect.height || 1)) * BOARD_VIEW_H,
    };
  }

  function onCanvasPointerDown(event) {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    const point = canvasPoint(event);
    const index = slotIndexAt(point);
    if (index < 0 || index >= state.parts.length) return;
    const part = state.parts[index];
    event.preventDefault();
    if (state.selectedPartId !== part.id) {
      state.selectedPartId = part.id;
      renderInspector();
    }
    paintBoard();
    try {
      canvasEl.setPointerCapture(event.pointerId);
    } catch {
      // Pointer capture is optional.
    }
    if (part.type === 'button') {
      drag = { kind: 'button', pointerId: event.pointerId, partId: part.id };
      setButtonPressed(part.id, true);
      return;
    }
    if (part.type === 'pot' || part.type === 'ldr' || part.type === 'temp') {
      drag = {
        kind: 'sensor',
        pointerId: event.pointerId,
        partId: part.id,
        rect: slotRect(index),
        startX: event.clientX,
        moved: false,
        changed: false,
      };
    }
  }

  function onCanvasPointerMove(event) {
    if (!drag || drag.pointerId !== event.pointerId) return;
    if (drag.kind !== 'sensor') return;
    const part = findPart(drag.partId);
    if (!part) return;
    const dx = event.clientX - drag.startX;
    if (!drag.moved && Math.abs(dx) < 4) return;
    drag.moved = true;
    event.preventDefault();
    const fraction = sensorFractionAt(drag.rect, canvasPoint(event));
    drag.changed = true;
    applySensorFraction(part, fraction);
  }

  function onCanvasPointerUp(event) {
    if (!drag || drag.pointerId !== event.pointerId) return;
    const currentDrag = drag;
    drag = null;
    try {
      canvasEl.releasePointerCapture(event.pointerId);
    } catch {
      // Already released.
    }
    if (currentDrag.kind === 'button') setButtonPressed(currentDrag.partId, false);
    else if (currentDrag.kind === 'sensor' && currentDrag.changed) persistNow();
  }

  function onCanvasPointerCancel(event) {
    if (!drag || drag.pointerId !== event.pointerId) return;
    const currentDrag = drag;
    drag = null;
    if (currentDrag.kind === 'button') setButtonPressed(currentDrag.partId, false);
    else if (currentDrag.kind === 'sensor' && currentDrag.changed) persistNow();
  }

  // ------------------------------------------------------------------ live DOM

  function liveSpan(compute, className = 'cb-live-val') {
    const node = h('span', { class: className }, compute());
    liveSlots.push({ node, compute });
    return node;
  }

  function partSummary(part) {
    const reading = state.readings[part.id];
    if (!reading) return null;
    if (part.type === 'led') {
      return `${t('board.part.led')} ${pinLabel(part.pin)} ${reading.lit ? `${t('on')} ${formatSI(reading.current, 'A')} ${Math.round(reading.brightness * 100)}%` : t('off')}`;
    }
    if (part.type === 'rgb') return `${t('board.part.rgb')} ${reading.lit ? reading.hex.toUpperCase() : t('off')}`;
    if (part.type === 'button') return `${t('board.part.button')} ${pinLabel(part.pin)} ${reading.pressed ? t('board.row.pressed') : t('board.row.released')}`;
    if (part.type === 'pot') return `${t('board.part.pot')} ${pinLabel(part.pin)} ${Math.round(part.position * 100)}% ${reading.value}`;
    if (part.type === 'ldr') return `${t('board.part.ldr')} ${pinLabel(part.pin)} ${Math.round(part.light * 100)}% ${reading.value}`;
    if (part.type === 'temp') return `${t('board.part.temp')} ${pinLabel(part.pin)} ${part.celsius.toFixed(1)} °C ${reading.raw}`;
    if (part.type === 'buzzer') return `${t('board.part.buzzer')} ${pinLabel(part.pin)} ${reading.active ? `${Math.round(reading.freq)} Hz` : t('board.row.silent')}`;
    if (part.type === 'servo') return `${t('board.part.servo')} ${pinLabel(part.pin)} ${reading.attached ? `${Math.round(reading.angle)}°` : t('board.row.notAttached')}`;
    if (part.type === 'motor') return `${t('board.part.motor')} ${pinLabel(part.pin)} ${Math.round(reading.speed * 100)}%`;
    return null;
  }

  function updateCanvasLabel() {
    if (!canvasEl) return;
    const items = [];
    for (const part of state.parts) {
      const summary = partSummary(part);
      if (summary) items.push(summary);
    }
    const meta = currentMeta();
    const details = items.length ? ` · ${items.join('; ')}` : '';
    canvasEl.setAttribute('aria-label', `${t('board.workbench')}: ${meta.name} · ${t(statusKey())}${details}`);
  }

  function updateLiveDom() {
    for (const slot of liveSlots) {
      const value = slot.compute();
      if (slot.node.textContent !== value) slot.node.textContent = value;
    }
    if (timeEl) timeEl.textContent = `${(state.simTime / 1000).toFixed(1)} s`;
    if (pressToggleEl) {
      const part = findPart(state.selectedPartId);
      if (part && part.type === 'button') pressToggleEl.setAttribute('aria-pressed', runtime.pressed[part.id] ? 'true' : 'false');
    }
    updateCanvasLabel();
  }

  function modeText(pin) {
    const mode = runtime.modes[pin];
    if (mode === PIN_OUTPUT) return t('board.pinModeOut');
    if (mode === PIN_INPUT_PULLUP) return t('board.pinModePullup');
    if (mode === PIN_INPUT) return t('board.pinModeIn');
    return t('board.pinModeNone');
  }

  function digitalValueText(pin) {
    const mode = runtime.modes[pin];
    if (mode === undefined) return t('board.pinModeNone');
    if (mode === PIN_OUTPUT) {
      const value = runtime.outputs[pin] || 0;
      if (value <= 0) return t('board.pinLow');
      if (value >= 255) return t('board.pinHigh');
      return `${Math.round((value / 255) * 100)}%`;
    }
    const button = state.parts.find((part) => part.type === 'button' && part.pin === pin);
    const pressed = button ? Boolean(runtime.pressed[button.id]) : false;
    if (mode === PIN_INPUT_PULLUP) return button ? (pressed ? t('board.pinLow') : t('board.pinHigh')) : t('board.pinHigh');
    if (button && pressed) return t('board.pinLow');
    return t('board.pinFloat');
  }

  function analogValueText(pin) {
    const sensor = state.parts.find((part) => ['pot', 'ldr', 'temp'].includes(part.type) && part.pin === pin);
    if (!sensor) return t('board.pinModeNone');
    const reading = state.readings[sensor.id];
    return reading ? String(reading.value ?? reading.raw ?? 0) : '0';
  }

  // ------------------------------------------------------------------ rendering: static shell

  function trayButton(type) {
    const label = t(`board.part.${type}`);
    return h('button', {
      type: 'button',
      class: 'cb-tray-btn',
      'data-add-part': type,
      'aria-label': t('board.addPart', { part: label }),
      onclick: () => addPart(type),
    }, icon(TRAY_ICONS[type], 16), h('span', null, label));
  }

  function buildShell() {
    examplesHost = h('nav', { class: 'cb-presets', 'aria-label': t('board.examplesLabel') });
    headerHost = h('div', { class: 'cb-board-head' });

    canvasEl = h('canvas', {
      class: 'cb-board-canvas',
      role: 'img',
      'aria-label': t('board.workbench'),
    }, t('board.workbench'));

    runBtn = h('button', { type: 'button', class: 'mk-button cb-run-btn', onclick: handleRunClick });
    resetBtn = h('button', { type: 'button', class: 'cb-secondary-btn', onclick: stopAndReset }, icon('reset', 16), h('span', null, t('board.resetRun')));
    soundBtn = h('button', { type: 'button', class: 'cb-toggle cb-sound-btn', onclick: toggleSound });
    statusTextEl = h('span', null, '');
    statusEl = h('span', { class: 'cb-status cb-status-idle' }, h('span', { class: 'cb-status-dot', 'aria-hidden': 'true' }), statusTextEl);
    timeEl = h('span', { class: 'cb-run-time' }, '0.0 s');

    const runbar = h('div', { class: 'cb-runbar' },
      runBtn,
      resetBtn,
      soundBtn,
      h('span', { class: 'cb-run-meta' }, statusEl, timeEl),
    );

    editorEl = h('textarea', {
      class: 'cb-code',
      spellcheck: 'false',
      autocomplete: 'off',
      autocapitalize: 'off',
      autocorrect: 'off',
      wrap: 'soft',
      'aria-label': t('board.editorAria'),
    });
    editorEl.addEventListener('input', onCodeInput);
    editorEl.addEventListener('keydown', onCodeKeydown);
    errorHost = h('div', { class: 'cb-error-host' });

    serialEl = h('pre', { class: 'cb-serial-log is-empty', tabindex: '0', 'aria-label': t('board.serialAria') });
    const clearSerialBtn = h('button', { type: 'button', class: 'cb-text-btn cb-serial-clear', onclick: clearSerial }, h('span', null, t('board.serialClear')));

    inspectorHost = h('div', { class: 'cb-inspector-host' });

    const trayHost = h('div', { class: 'cb-tray', role: 'group', 'aria-label': t('board.trayLabel') }, TRAY_TYPES.map(trayButton));
    hintEl = h('p', { class: 'cb-hint cb-board-hint', role: 'status', 'aria-live': 'polite' }, '');

    const about = h('details', { class: 'mk-card cb-about cb-board-about' },
      h('summary', null, t('board.aboutTitle')),
      h('div', { class: 'cb-about-body' },
        h('p', null, t('board.about1')),
        h('p', null, t('board.about2')),
        h('p', null, t('board.about3')),
      ),
    );

    const boardCard = h('section', { class: 'cb-board-card cb-workbench-card', 'aria-label': t('board.workbench') },
      headerHost,
      h('div', { class: 'cb-board-wrap cb-workbench-wrap' }, canvasEl),
      trayHost,
      hintEl,
    );

    const side = h('aside', { class: 'cb-side' },
      h('section', { class: 'mk-card cb-panel cb-sketch-card' },
        h('div', { class: 'cb-panel-head' },
          h('div', { class: 'cb-panel-title' }, icon('code', 18), h('h2', null, t('board.sketchLabel'))),
        ),
        editorEl,
        h('p', { class: 'cb-code-hint' }, t('board.codeHint')),
        errorHost,
      ),
      h('section', { class: 'mk-card cb-panel cb-serial-card' },
        h('div', { class: 'cb-panel-head' },
          h('div', { class: 'cb-panel-title' }, icon('terminal', 18), h('h2', null, t('board.serialTitle'))),
          clearSerialBtn,
        ),
        serialEl,
      ),
      inspectorHost,
      about,
    );

    render(container, examplesHost, runbar, h('div', { class: 'cb-grid cb-board-grid' }, boardCard, side));

    canvasEl.addEventListener('pointerdown', onCanvasPointerDown);
    canvasEl.addEventListener('pointermove', onCanvasPointerMove);
    canvasEl.addEventListener('pointerup', onCanvasPointerUp);
    canvasEl.addEventListener('pointercancel', onCanvasPointerCancel);
    canvasEl.addEventListener('contextmenu', (event) => event.preventDefault());
    if (typeof ResizeObserver === 'function') {
      canvasObserver = new ResizeObserver(() => paintBoard());
      canvasObserver.observe(canvasEl);
    }
  }

  function clearSerial() {
    runtime.serial = '';
    runtime.serialVersion += 1;
    updateSerial(true);
  }

  function toggleSound() {
    settings.boardSound = !settings.boardSound;
    persistSettings();
    if (settings.boardSound) {
      ensureAudio();
      refreshReadings();
      syncAudio();
    } else {
      stopAudio();
    }
    updateRunbar();
  }

  function onCodeInput() {
    if (destroyed) return;
    state.code = editorEl.value;
    hardResetRuntime();
    markModified();
    queuePersist();
    refreshAllUi({ keepEditor: true });
  }

  function onCodeKeydown(event) {
    if (event.key === 'Tab') {
      event.preventDefault();
      const start = editorEl.selectionStart;
      const end = editorEl.selectionEnd;
      if (typeof editorEl.setRangeText === 'function') editorEl.setRangeText('  ', start, end, 'end');
      else editorEl.value = `${editorEl.value.slice(0, start)}  ${editorEl.value.slice(end)}`;
      editorEl.dispatchEvent(new Event('input', { bubbles: true }));
    } else if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
      event.preventDefault();
      handleRunClick();
    }
  }

  // ------------------------------------------------------------------ rendering: examples, header, runbar, hint, error, serial

  function presetButton(id, label, iconName, active, description) {
    return h('button', {
      type: 'button',
      class: 'cb-preset',
      'data-preset': id,
      'aria-pressed': active ? 'true' : 'false',
      title: description,
      onclick: () => selectPreset(id),
    }, icon(iconName, 15), h('span', null, label));
  }

  function renderExamples() {
    const items = [];
    if (state.custom) items.push(presetButton('custom', t('board.mySketch'), 'bookmark', state.presetId === 'custom', t('board.mySketchDesc')));
    for (const preset of BOARD_PRESETS) {
      items.push(presetButton(preset.id, t(preset.chipKey), preset.icon, state.presetId === preset.id, t(preset.descKey)));
    }
    render(examplesHost, items);
  }

  function revealActivePreset() {
    const active = examplesHost.querySelector('.cb-preset[aria-pressed="true"]');
    if (!active || !examplesHost.clientWidth) return;
    const activeRect = active.getBoundingClientRect();
    const rowRect = examplesHost.getBoundingClientRect();
    const centered = examplesHost.scrollLeft + (activeRect.left - rowRect.left) + activeRect.width / 2 - examplesHost.clientWidth / 2;
    const left = Math.max(0, centered);
    if (typeof examplesHost.scrollTo === 'function') examplesHost.scrollTo({ left, behavior: 'auto' });
    else examplesHost.scrollLeft = left;
  }

  function renderHeader() {
    const meta = currentMeta();
    const modified = state.modified && state.presetId !== 'custom';
    render(headerHost,
      h('div', { class: 'cb-board-title' },
        h('h2', null, meta.name),
        modified ? h('span', { class: 'cb-badge' }, t('board.edited')) : null,
        modified ? h('button', { type: 'button', class: 'cb-text-btn', onclick: resetExample }, icon('reset', 15), h('span', null, t('reset'))) : null,
      ),
      h('p', { class: 'cb-board-sub' }, meta.desc),
    );
  }

  function updateRunbar() {
    const action = state.status === 'running' ? 'pause' : state.status === 'paused' ? 'resume' : 'run';
    render(runBtn,
      icon(action === 'pause' ? 'pause' : 'play', 16),
      h('span', null, t(action === 'run' ? 'board.run' : action === 'pause' ? 'board.pause' : 'board.resume')),
    );
    runBtn.setAttribute('data-action', action);
    const statusClass = state.status === 'stopped' ? 'idle' : state.status === 'running' ? 'flowing' : state.status === 'paused' ? 'paused' : 'error';
    statusEl.className = `cb-status cb-status-${statusClass}`;
    statusTextEl.textContent = t(statusKey());
    render(soundBtn, icon(settings.boardSound ? 'sound' : 'mute', 16), h('span', null, t('board.sound')));
    soundBtn.setAttribute('aria-pressed', settings.boardSound ? 'true' : 'false');
    if (timeEl) timeEl.textContent = `${(state.simTime / 1000).toFixed(1)} s`;
  }

  function updateHint() {
    let key = 'board.hint.stopped';
    if (state.status === 'error') key = 'board.hint.error';
    else if (state.status === 'running') key = 'board.hint.running';
    else if (state.status === 'paused') key = 'board.hint.paused';
    else if (!state.parts.length) key = 'board.hint.blank';
    hintEl.textContent = t(key);
  }

  function renderError() {
    if (!state.error) {
      render(errorHost);
      return;
    }
    const message = state.error.line
      ? t('board.lineError', { line: state.error.line, message: state.error.message })
      : state.error.message;
    render(errorHost, h('p', { class: 'cb-error-box', role: 'alert' }, icon('alert', 16), h('span', null, message)));
  }

  function updateSerial(force = false) {
    if (!serialEl) return;
    if (!force && runtime.serialVersion === lastSerialVersion) return;
    lastSerialVersion = runtime.serialVersion;
    if (runtime.serial) {
      serialEl.textContent = runtime.serial;
      serialEl.classList.remove('is-empty');
    } else {
      serialEl.textContent = t('board.serialEmpty');
      serialEl.classList.add('is-empty');
    }
    serialEl.scrollTop = serialEl.scrollHeight;
  }

  // ------------------------------------------------------------------ inspector builders

  function readoutRow(label, value) {
    return h('div', { class: 'cb-row' }, h('span', { class: 'cb-row-label' }, label), h('strong', { class: 'cb-row-value' }, value));
  }

  function boardWarningText(warning) {
    return t(`board.warn.${warning.code}`, warningParams(warning));
  }

  function renderBoardWarnings(warnings) {
    if (!warnings || !warnings.length) return null;
    return h('ul', { class: 'cb-warnings' },
      warnings.map((warning) => h('li', { class: 'cb-warning cb-warning-info' }, icon('info', 16), h('span', null, boardWarningText(warning)))),
    );
  }

  function pinSelect(part, terminal, visibleLabel) {
    const options = pinOptionsFor(part, part.type, terminal);
    const current = part.type === 'rgb' ? part.pins[terminal] : part.pin;
    const aria = part.type === 'rgb'
      ? t('board.channelAria', { part: t(`board.part.${part.type}`), channel: visibleLabel })
      : t('board.pinSelectAria', { part: t(`board.part.${part.type}`) });
    return h('label', { class: 'mk-field cb-pin-field' },
      h('span', null, visibleLabel),
      h('select', {
        class: 'mk-select cb-pin-select',
        'aria-label': aria,
        onchange: (event) => changePin(part.id, terminal, Number(event.target.value)),
      }, options.map((pin) => h('option', { value: String(pin), selected: pin === current }, `${pinLabel(pin)}${pinIsPwm(pin) ? ' · PWM' : ''}`))),
    );
  }

  function ledSwatches(part) {
    return h('div', { class: 'cb-swatches', role: 'group', 'aria-label': t('ledColorLabel') }, Object.keys(LED_COLORS).map((key) => h('button', {
      type: 'button',
      class: 'cb-swatch',
      'aria-pressed': part.color === key ? 'true' : 'false',
      onclick: () => changeLedColor(part.id, key),
    }, h('span', { class: `cb-swatch-dot cb-led-${key}`, 'aria-hidden': 'true' }), h('span', null, t(`ledColor.${key}`)))));
  }

  function resistorChips(part) {
    return h('div', { class: 'cb-chips', role: 'group', 'aria-label': t('board.resistorLabel') }, LED_RESISTORS.map((value) => h('button', {
      type: 'button',
      class: 'cb-chip',
      'aria-pressed': part.resistor === value ? 'true' : 'false',
      onclick: () => changeResistor(part.id, value),
    }, value === 0 ? t('board.noResistor') : formatSI(value, 'Ω'))));
  }

  function sensorSlider(part, label) {
    const isTemp = part.type === 'temp';
    const min = isTemp ? TEMP_MIN : 0;
    const max = isTemp ? TEMP_MAX : 1000;
    const step = isTemp ? 0.5 : 1;
    const value = sensorValueToSlider(part);
    sensorInputPartId = part.id;
    sensorInputEl = h('input', {
      type: 'range',
      class: 'cb-slider',
      min: String(min),
      max: String(max),
      step: String(step),
      value: String(value),
      'aria-label': label,
      oninput: (event) => onSensorSliderInput(part, event.target.value),
      onchange: () => persistNow(),
    });
    return h('label', { class: 'cb-field cb-slider-field' }, h('span', { class: 'cb-mini-label' }, label), sensorInputEl);
  }

  function pinMonitor() {
    const cells = [];
    for (const pin of [2, 3, 4, 5, 6, 7, 8, 9]) {
      cells.push(h('div', { class: 'cb-pin-cell' },
        h('span', { class: 'cb-pin-name' }, pinLabel(pin)),
        liveSpan(() => modeText(pin), 'cb-pin-mode'),
        h('strong', { class: 'cb-pin-value' }, liveSpan(() => digitalValueText(pin))),
      ));
    }
    for (const pin of ANALOG_PINS) {
      cells.push(h('div', { class: 'cb-pin-cell' },
        h('span', { class: 'cb-pin-name' }, pinLabel(pin)),
        h('span', { class: 'cb-pin-mode' }, 'ADC'),
        h('strong', { class: 'cb-pin-value' }, liveSpan(() => analogValueText(pin))),
      ));
    }
    cells.push(h('div', { class: 'cb-pin-cell' },
      h('span', { class: 'cb-pin-name', title: t('board.builtinLed') }, 'L · D13'),
      liveSpan(() => modeText(13), 'cb-pin-mode'),
      h('strong', { class: 'cb-pin-value' }, liveSpan(() => digitalValueText(13))),
    ));
    cells.push(h('div', { class: 'cb-pin-cell' }, h('span', { class: 'cb-pin-name' }, '5V'), h('span', { class: 'cb-pin-mode' }, 'PWR'), h('strong', { class: 'cb-pin-value' }, '5 V')));
    cells.push(h('div', { class: 'cb-pin-cell' }, h('span', { class: 'cb-pin-name' }, 'GND'), h('span', { class: 'cb-pin-mode' }, 'GND'), h('strong', { class: 'cb-pin-value' }, '0 V')));
    return h('section', { class: 'mk-card cb-panel', 'aria-label': t('board.pinMonitor') },
      h('div', { class: 'cb-panel-head' },
        h('div', { class: 'cb-panel-title' }, icon('chip', 18), h('h2', null, t('board.pinMonitor'))),
      ),
      h('p', { class: 'cb-note cb-monitor-note' }, t('board.pinMonitorHint')),
      h('div', { class: 'cb-pin-grid' }, cells),
      renderBoardWarnings(state.warnings),
    );
  }

  function partInspector(part) {
    const title = t(`board.part.${part.type}`);
    const controls = [];
    const rows = [];
    const readingOf = () => state.readings[part.id];

    if (part.type === 'led') {
      controls.push(h('div', { class: 'cb-editor' }, h('span', { class: 'cb-mini-label' }, t('ledColorLabel')), ledSwatches(part)));
      controls.push(pinSelect(part, 'pin', t('board.pinLabel')));
      controls.push(h('div', { class: 'cb-editor' }, h('span', { class: 'cb-mini-label' }, t('board.resistorLabel')), resistorChips(part)));
      rows.push(readoutRow(t('state'), liveSpan(() => { const r = readingOf(); return r && r.lit ? t('on') : t('off'); })));
      rows.push(readoutRow(t('current'), liveSpan(() => formatSI((readingOf() && readingOf().current) || 0, 'A'))));
      rows.push(readoutRow(t('brightness'), liveSpan(() => `${Math.round(((readingOf() && readingOf().brightness) || 0) * 100)}%`)));
      rows.push(readoutRow(t('board.row.mode'), liveSpan(() => modeText(part.pin))));
      controls.push(h('p', { class: 'cb-note' }, t('board.ledHint')));
    } else if (part.type === 'rgb') {
      controls.push(pinSelect(part, 'r', t('ledColor.red')));
      controls.push(pinSelect(part, 'g', t('ledColor.green')));
      controls.push(pinSelect(part, 'b', t('ledColor.blue')));
      rows.push(readoutRow(t('board.row.color'), liveSpan(() => { const r = readingOf(); return r && r.lit ? r.hex.toUpperCase() : t('off'); })));
      rows.push(readoutRow(t('ledColor.red'), liveSpan(() => `${Math.round(((readingOf() && readingOf().red) || 0) * 100)}%`)));
      rows.push(readoutRow(t('ledColor.green'), liveSpan(() => `${Math.round(((readingOf() && readingOf().green) || 0) * 100)}%`)));
      rows.push(readoutRow(t('ledColor.blue'), liveSpan(() => `${Math.round(((readingOf() && readingOf().blue) || 0) * 100)}%`)));
      controls.push(h('p', { class: 'cb-note' }, t('board.rgbHint')));
    } else if (part.type === 'button') {
      controls.push(pinSelect(part, 'pin', t('board.pinLabel')));
      pressToggleEl = h('button', {
        type: 'button',
        class: 'cb-hold-btn',
        'aria-pressed': runtime.pressed[part.id] ? 'true' : 'false',
        onclick: () => setButtonPressed(part.id, !runtime.pressed[part.id]),
      }, icon('button', 16), h('span', null, t('board.buttonHold')));
      controls.push(h('div', { class: 'cb-editor' }, pressToggleEl));
      rows.push(readoutRow(t('state'), liveSpan(() => (runtime.pressed[part.id] ? t('board.row.pressed') : t('board.row.released')))));
      rows.push(readoutRow(t('board.row.mode'), liveSpan(() => modeText(part.pin))));
      controls.push(h('p', { class: 'cb-note' }, t('board.buttonHint')));
    } else if (part.type === 'pot' || part.type === 'ldr' || part.type === 'temp') {
      controls.push(pinSelect(part, 'pin', t('board.pinLabel')));
      if (part.type === 'pot') {
        controls.push(sensorSlider(part, t('board.row.knob')));
        rows.push(readoutRow(t('board.row.knob'), liveSpan(() => `${Math.round(part.position * 100)}%`)));
        rows.push(readoutRow(t('board.row.analogValue'), liveSpan(() => String((readingOf() && readingOf().value) || 0))));
        controls.push(h('p', { class: 'cb-note' }, t('board.sensorPotHint')));
      } else if (part.type === 'ldr') {
        controls.push(sensorSlider(part, t('board.row.light')));
        rows.push(readoutRow(t('board.row.light'), liveSpan(() => `${Math.round(part.light * 100)}%`)));
        rows.push(readoutRow(t('board.row.analogValue'), liveSpan(() => String((readingOf() && readingOf().value) || 0))));
        controls.push(h('p', { class: 'cb-note' }, t('board.sensorLdrHint')));
      } else {
        controls.push(sensorSlider(part, t('board.row.temperature')));
        rows.push(readoutRow(t('board.row.temperature'), liveSpan(() => `${part.celsius.toFixed(1)} °C`)));
        rows.push(readoutRow(t('board.row.sensorVoltage'), liveSpan(() => `${((readingOf() && readingOf().voltage) || 0.5).toFixed(2)} V`)));
        rows.push(readoutRow(t('board.row.rawAdc'), liveSpan(() => String((readingOf() && readingOf().raw) || 0))));
        controls.push(h('p', { class: 'cb-note' }, t('board.sensorTempHint')));
      }
    } else if (part.type === 'buzzer') {
      controls.push(pinSelect(part, 'pin', t('board.pinLabel')));
      rows.push(readoutRow(t('state'), liveSpan(() => { const r = readingOf(); return r && r.active ? `${Math.round(r.freq)} Hz` : t('board.row.silent'); })));
      rows.push(readoutRow(t('board.row.mode'), liveSpan(() => modeText(part.pin))));
      controls.push(h('p', { class: 'cb-note' }, t('board.buzzerHint')));
    } else if (part.type === 'servo') {
      controls.push(pinSelect(part, 'pin', t('board.pinLabel')));
      rows.push(readoutRow(t('board.row.angle'), liveSpan(() => { const r = readingOf(); return r && r.attached ? `${Math.round(r.angle)}°` : t('board.row.notAttached'); })));
      rows.push(readoutRow(t('board.pinLabel'), pinLabel(part.pin)));
      controls.push(h('p', { class: 'cb-note' }, t('board.servoHint')));
    } else if (part.type === 'motor') {
      controls.push(pinSelect(part, 'pin', t('board.pinLabel')));
      rows.push(readoutRow(t('board.row.speed'), liveSpan(() => `${Math.round(((readingOf() && readingOf().speed) || 0) * 100)}%`)));
      rows.push(readoutRow(t('board.row.pwm'), liveSpan(() => `${Math.round((readingOf() && readingOf().duty) || 0)} / 255`)));
      rows.push(readoutRow(t('board.row.mode'), liveSpan(() => modeText(part.pin))));
      controls.push(h('p', { class: 'cb-note' }, t('board.motorHint')));
    }

    return h('section', { class: 'mk-card cb-panel cb-part-panel', 'aria-label': title },
      h('div', { class: 'cb-panel-head' },
        h('div', { class: 'cb-panel-title' }, icon(part.type, 18), h('h2', null, title)),
        h('button', { type: 'button', class: 'cb-icon-btn', 'aria-label': t('clearSelection'), title: t('clearSelection'), onclick: clearSelection }, icon('close', 18)),
      ),
      ...controls,
      rows.length ? h('div', { class: 'cb-rows' }, rows) : null,
      renderBoardWarnings(state.warnings),
      h('button', { type: 'button', class: 'mk-button secondary cb-delete', onclick: () => deletePart(part.id) }, icon('trash', 16), h('span', null, t('deletePart'))),
    );
  }

  function renderInspector() {
    liveSlots = [];
    pressToggleEl = null;
    sensorInputEl = null;
    sensorInputPartId = null;
    const part = state.selectedPartId ? findPart(state.selectedPartId) : null;
    if (!part && state.selectedPartId) state.selectedPartId = null;
    render(inspectorHost, part ? partInspector(part) : pinMonitor());
    updateLiveDom();
  }

  // ------------------------------------------------------------------ rendering: canvas & full refresh

  function paintBoard(time = performance.now() / 1000) {
    if (!canvasEl) return;
    renderBoardWorkbench(canvasEl, {
      parts: state.parts,
      readings: state.readings,
      runtime,
      selectedPartId: state.selectedPartId,
      time,
      reduceMotion: reduceMotion(),
      t,
    });
  }

  function refreshAllUi({ keepEditor = false } = {}) {
    if (!keepEditor && editorEl.value !== state.code) editorEl.value = state.code;
    renderExamples();
    renderHeader();
    updateRunbar();
    updateHint();
    renderError();
    renderInspector();
    updateSerial(true);
    paintBoard();
    updateLiveDom();
  }

  // ------------------------------------------------------------------ example switching

  function selectPreset(id) {
    if (id === state.presetId) return;
    if (state.presetId !== 'custom' && state.modified) saveCustomSnapshot();
    let next = null;
    if (id === 'custom') {
      if (!state.custom) return;
      next = { presetId: 'custom', code: state.custom.code, parts: cloneParts(state.custom.parts) };
    } else {
      const copy = boardPresetCopy(id);
      if (!copy) return;
      next = { presetId: copy.presetId, code: copy.code, parts: copy.parts };
    }
    hardResetRuntime();
    state.presetId = next.presetId;
    state.modified = false;
    state.code = next.code;
    state.parts = next.parts;
    state.selectedPartId = null;
    editorEl.value = state.code;
    persistNow();
    refreshAllUi();
    revealActivePreset();
    runSketch();
  }

  function resetExample() {
    if (state.presetId === 'custom' || !state.modified) return;
    const copy = boardPresetCopy(state.presetId);
    if (!copy) return;
    hardResetRuntime();
    state.modified = false;
    state.code = copy.code;
    state.parts = copy.parts;
    state.selectedPartId = null;
    editorEl.value = state.code;
    persistNow();
    refreshAllUi();
    runSketch();
  }

  // ------------------------------------------------------------------ lifecycle

  function onVisibilityChange() {
    if (destroyed) return;
    if (document.hidden) {
      stopRaf();
      stopAudio();
    } else if (state.status === 'running' && !raf) {
      lastTs = 0;
      startRaf();
    }
  }

  document.addEventListener('visibilitychange', onVisibilityChange);

  buildShell();
  editorEl.value = state.code;
  hardResetRuntime();
  persistNow();
  refreshAllUi();
  revealActivePreset();

  return {
    destroy() {
      if (destroyed) return;
      destroyed = true;
      stopRaf();
      stopAudio();
      if (saveTimer) clearTimeout(saveTimer);
      saveTimer = 0;
      persistNow();
      document.removeEventListener('visibilitychange', onVisibilityChange);
      if (canvasObserver) {
        canvasObserver.disconnect();
        canvasObserver = null;
      }
      if (audioCtx) {
        const ctx = audioCtx;
        audioCtx = null;
        try {
          ctx.close().catch(() => {});
        } catch {
          // Ignore.
        }
      }
    },
    motionChanged() {
      if (!destroyed) paintBoard();
    },
  };
}
