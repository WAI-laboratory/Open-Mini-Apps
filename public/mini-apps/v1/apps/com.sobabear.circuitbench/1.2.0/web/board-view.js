/**
 * Board Lab view: DOM, editor, serial monitor, inspector, workbench gestures
 * and the requestAnimationFrame clock. The pure sketch/board engines live in
 * sketch.js and board.js; this module connects them to a mounted container.
 */
import { copyText, h, openSheet, render, segments, toast } from './kit/kit.js';
import { LED_COLORS, formatSI } from './circuit.js';
import {
  ANALOG_PINS,
  BOARD_PART_TYPES,
  BUTTON_WIRINGS,
  DIGITAL_PINS,
  LED_RESISTORS,
  PIN_INPUT,
  PIN_INPUT_PULLUP,
  PIN_OUTPUT,
  cloneParts,
  computeBoardReadings,
  createBoardIO,
  createPart,
  createRuntime,
  digitalLevel,
  freePins,
  inputValue,
  isAnalogSensorPart,
  partInputs,
  partPins,
  pinLabel,
  pinIsPwm,
  pushSerialInput,
  resetRuntime,
  sanitizeBoard,
  silenceRuntime,
  warningParams,
} from './board.js';
import {
  CUSTOM_BEHAVIORS,
  CUSTOM_BEHAVIOR_ORDER,
  CUSTOM_COLORS,
  CUSTOM_MAX,
  CUSTOM_NAME_MAX,
  cleanCustomName,
  createCustomDef,
  customHintKey,
  customIconName,
  sanitizeCustomDefs,
  updateCustomDef,
} from './custom-parts.js';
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
import { parsePlot } from './serial-plot.js';
import { LIBRARY_MAX, NAME_MAX, addSketch, cleanName, loadLibrary } from './sketch-library.js';

/** Label key and display text for each adjustable input. */
const percentText = (value) => `${Math.round(value * 100)}%`;
const INPUT_VIEWS = {
  position: { label: 'board.row.knob', format: percentText },
  light: { label: 'board.row.light', format: percentText },
  celsius: { label: 'board.row.temperature', format: (value) => `${value.toFixed(1)} °C` },
  distance: { label: 'board.row.distance', format: (value) => `${value} cm` },
  humidity: { label: 'board.row.humidity', format: (value) => `${value}%` },
  moisture: { label: 'board.row.moisture', format: percentText },
  gas: { label: 'board.row.gas', format: percentText },
  flame: { label: 'board.row.flame', format: percentText },
  force: { label: 'board.row.force', format: percentText },
  value: { label: 'board.row.level', format: percentText },
};
const SEG7_DIGITS = {
  0x3f: '0', 0x06: '1', 0x5b: '2', 0x4f: '3', 0x66: '4',
  0x6d: '5', 0x7d: '6', 0x07: '7', 0x7f: '8', 0x6f: '9',
};
const PLOT_COLORS = ['#5EEAD4', '#FFC857', '#FF8A7A', '#A9B8FF'];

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

  let sketches = loadLibrary(boardMemory.sketches, boardMemory.custom, t('board.mySketch'));
  const findSketch = (id) => sketches.find((sketch) => sketch.id === id) || null;

  function saveSketches() {
    boardMemory.sketches = sketches;
    store.set('boardSketches', sketches).catch(() => toast(t('board.saveFailed')));
  }

  function keepSketch(name, board) {
    const added = addSketch(sketches, { ...board, name });
    sketches = added.sketches;
    saveSketches();
    return added.sketch;
  }

  let customPartDefs = sanitizeCustomDefs(boardMemory.partDefs);

  function saveCustomPartDefs() {
    boardMemory.partDefs = customPartDefs;
    store.set('boardCustomParts', customPartDefs).catch(() => toast(t('board.saveFailed')));
  }

  const emptyRun = () => ({
    selectedPartId: null,
    status: 'stopped',
    error: null,
    simTime: 0,
    readings: {},
    builtin: { level: 0, lit: false },
    warnings: [],
  });

  const stored = sanitizeBoard(boardMemory.current);
  let state = { ...boardPresetCopy(DEFAULT_BOARD_PRESET), modified: false, ...emptyRun() };
  if (stored && (BOARD_PRESET_IDS.includes(stored.presetId) || stored.code.trim() || stored.parts.length)) {
    let { presetId } = stored;
    if (!BOARD_PRESET_IDS.includes(presetId) && !findSketch(presetId)) {
      // Version 1.0.0 called its only saved sketch "custom".
      const same = sketches.find((sketch) => sketch.code === stored.code);
      presetId = (same || keepSketch(t('board.mySketch'), stored)).id;
    }
    state = { ...stored, presetId, parts: cloneParts(stored.parts), ...emptyRun() };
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
  let sliders = {};
  let drag = null;
  let plotting = false;
  let removed = null;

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
  let plotEl;
  let plotCanvas;
  let plotLegend;
  let serialInputEl;
  let serialSendBtn;
  let inspectorHost;
  let trayHost;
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

  function partTitle(part) {
    return part.type === 'custom' ? part.name : t(`board.part.${part.type}`);
  }

  function isMomentaryInput(part) {
    return part.type === 'button' || (part.type === 'custom' && part.behavior === 'button');
  }

  function isToggleInput(part) {
    return part.type === 'switch' || (part.type === 'custom' && part.behavior === 'switch');
  }

  function seg7Text(value) {
    if (value === null || value === undefined || value === 0) return t('off');
    if (Object.hasOwn(SEG7_DIGITS, value)) return SEG7_DIGITS[value];
    return `0x${value.toString(16).toUpperCase().padStart(2, '0')}`;
  }

  function currentMeta() {
    const preset = getBoardPreset(state.presetId);
    if (preset) return { name: t(preset.nameKey), desc: t(preset.descKey) };
    return { name: findSketch(state.presetId)?.name || t('board.mySketch'), desc: t('board.mySketchDesc') };
  }

  function statusKey(status = state.status) {
    return `board.status.${status === 'stopped' ? 'ready' : status === 'running' ? 'running' : status === 'paused' ? 'paused' : 'error'}`;
  }

  function markModified() {
    if (getBoardPreset(state.presetId) && !state.modified) {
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

  function persistNow() {
    if (saveTimer) {
      clearTimeout(saveTimer);
      saveTimer = 0;
    }
    const board = { presetId: state.presetId, modified: state.modified, code: state.code, parts: cloneParts(state.parts) };
    boardMemory.current = board;
    store.set('board', board).catch(() => {});
    if (findSketch(state.presetId)) {
      sketches = sketches.map((sketch) => (sketch.id === state.presetId ? { ...sketch, code: board.code, parts: cloneParts(board.parts) } : sketch));
      saveSketches();
    }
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
      if (part.type !== 'buzzer' && !(part.type === 'custom' && part.behavior === 'buzzer')) continue;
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
      if (machine) machine.poll(state.simTime);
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

  function addPart(type, customDef = null) {
    const created = createPart(type, state.parts, customDef);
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

  /** Pins this terminal can move to, including the one it uses now. */
  function pinOptionsFor(part, terminal) {
    const others = partPins(part).filter((entry) => entry.terminal !== terminal).map((entry) => entry.pin);
    return freePins(state.parts, part.type, terminal, part.id, part.type === 'custom' ? part.behavior : null)
      .filter((pin) => !others.includes(pin));
  }

  function changePin(partId, terminal, pin) {
    const part = findPart(partId);
    if (!part) return;
    if (part.pins) {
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

  function changeWiring(partId, wiring) {
    const part = findPart(partId);
    if (!part || part.wiring === wiring) return;
    part.wiring = wiring;
    commitParts({ select: partId });
  }

  function setButtonPressed(partId, pressed) {
    const part = findPart(partId);
    if (!part || !(isMomentaryInput(part) || isToggleInput(part) || part.type === 'pir')) return;
    runtime.pressed[partId] = Boolean(pressed);
    refreshReadings();
    updateLiveDom();
    paintBoard();
  }

  function setInput(part, input, value) {
    part[input.key] = inputValue(input, value);
    refreshReadings();
    paintBoard();
    updateLiveDom();
    const slider = sliders[`${part.id}:${input.key}`];
    if (slider) slider.value = String(part[input.key]);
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
    if (isMomentaryInput(part)) {
      drag = { kind: 'button', pointerId: event.pointerId, partId: part.id };
      setButtonPressed(part.id, true);
      return;
    }
    if (isToggleInput(part) || part.type === 'pir') {
      setButtonPressed(part.id, !runtime.pressed[part.id]);
      return;
    }
    if (partInputs(part).length) {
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
    const [input] = partInputs(part);
    if (!input) return;
    setInput(part, input, input.min + fraction * (input.max - input.min));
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
    if (part.type === 'switch') return `${t('board.part.switch')} ${pinLabel(part.pin)} ${reading.on ? t('on') : t('off')}`;
    if (part.type === 'pir') return `${t('board.part.pir')} ${pinLabel(part.pin)} ${reading.motion ? t('board.row.motionDetected') : t('board.row.clear')}`;
    if (part.type === 'relay') return `${t('board.part.relay')} ${pinLabel(part.pin)} ${reading.on ? t('on') : t('off')}`;
    if (part.type === 'pot') return `${t('board.part.pot')} ${pinLabel(part.pin)} ${Math.round(part.position * 100)}% ${reading.value}`;
    if (part.type === 'ldr') return `${t('board.part.ldr')} ${pinLabel(part.pin)} ${Math.round(part.light * 100)}% ${reading.value}`;
    if (['soil', 'gas', 'flame', 'force'].includes(part.type)) {
      const [input] = partInputs(part);
      return `${t(`board.part.${part.type}`)} ${pinLabel(part.pin)} ${Math.round(part[input.key] * 100)}% ${reading.value}`;
    }
    if (part.type === 'seg7') return `${t('board.part.seg7')} ${reading.value === null ? t('off') : seg7Text(reading.value)}`;
    if (part.type === 'stepper') {
      return `${t('board.part.stepper')} ${partPins(part).map((entry) => pinLabel(entry.pin)).join(' ')} ${reading.attached ? `${Math.round(reading.angle)}°` : t('off')}`;
    }
    if (part.type === 'sonar') return `${t('board.part.sonar')} ${part.distance} cm`;
    if (part.type === 'dht') return `${t('board.part.dht')} ${pinLabel(part.pin)} ${part.celsius.toFixed(1)} °C ${part.humidity}%`;
    if (part.type === 'pixels') return `${t('board.part.pixels')} ${pinLabel(part.pin)} ${t('board.row.lit', { count: reading.count })}`;
    if (part.type === 'lcd') return `${t('board.part.lcd')} ${reading.lines.map((line) => line.trim()).filter(Boolean).join(' / ') || t('off')}`;
    if (part.type === 'temp') return `${t('board.part.temp')} ${pinLabel(part.pin)} ${part.celsius.toFixed(1)} °C ${reading.raw}`;
    if (part.type === 'buzzer') return `${t('board.part.buzzer')} ${pinLabel(part.pin)} ${reading.active ? `${Math.round(reading.freq)} Hz` : t('board.row.silent')}`;
    if (part.type === 'servo') return `${t('board.part.servo')} ${pinLabel(part.pin)} ${reading.attached ? `${Math.round(reading.angle)}°` : t('board.row.notAttached')}`;
    if (part.type === 'motor') return `${t('board.part.motor')} ${pinLabel(part.pin)} ${Math.round(reading.speed * 100)}%`;
    if (part.type === 'custom') {
      const name = part.name;
      const pin = pinLabel(part.pin);
      if (part.behavior === 'button') return `${name} ${pin} ${reading.pressed ? t('board.row.pressed') : t('board.row.released')}`;
      if (part.behavior === 'switch') return `${name} ${pin} ${reading.on ? t('on') : t('off')}`;
      if (part.behavior === 'analog') return `${name} ${pin} ${Math.round(part.value * 100)}% ${reading.value}`;
      if (part.behavior === 'lamp') return `${name} ${pin} ${reading.lit ? `${t('on')} ${Math.round(reading.brightness * 100)}%` : t('off')}`;
      if (part.behavior === 'relay') return `${name} ${pin} ${reading.on ? t('on') : t('off')}`;
      if (part.behavior === 'motor') return `${name} ${pin} ${Math.round(reading.speed * 100)}%`;
      if (part.behavior === 'buzzer') return `${name} ${pin} ${reading.active ? `${Math.round(reading.freq)} Hz` : t('board.row.silent')}`;
      if (part.behavior === 'servo') return `${name} ${pin} ${reading.attached ? `${Math.round(reading.angle)}°` : t('board.row.notAttached')}`;
    }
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
      if (part) pressToggleEl.setAttribute('aria-pressed', runtime.pressed[part.id] ? 'true' : 'false');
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
    const { level, floating } = digitalLevel(state.parts, runtime, pin);
    if (floating) return t('board.pinFloat');
    return level ? t('board.pinHigh') : t('board.pinLow');
  }

  function analogValueText(pin) {
    const sensor = state.parts.find((part) => isAnalogSensorPart(part) && part.pin === pin);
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
    }, icon(type, 16), h('span', null, label));
  }

  function customTrayButton(def) {
    return h('button', {
      type: 'button',
      class: 'cb-tray-btn cb-tray-custom',
      'data-add-custom': def.id,
      'aria-label': t('board.addPart', { part: def.name }),
      onclick: () => addPart('custom', def),
    }, icon(customIconName(def), 16), h('span', null, def.name));
  }

  function renderTray() {
    if (!trayHost) return;
    render(trayHost,
      BOARD_PART_TYPES.map(trayButton),
      customPartDefs.length ? h('span', { class: 'cb-tray-sep', 'aria-hidden': 'true' }) : null,
      customPartDefs.map(customTrayButton),
      h('span', { class: 'cb-tray-sep', 'aria-hidden': 'true' }),
      h('button', {
        type: 'button',
        class: 'cb-tray-btn cb-tray-new',
        'data-new-part': '',
        'aria-label': t('board.custom.new'),
        onclick: () => openPartBuilder(),
      }, icon('plus', 16), h('span', null, t('board.custom.new'))),
    );
  }

  function openPartBuilder(initialDef = null) {
    let editing = initialDef || null;
    let selectedBehavior = editing ? editing.behavior : 'button';
    let selectedColor = editing ? editing.color : 'red';

    const nameInput = h('input', {
      class: 'mk-input',
      type: 'text',
      maxlength: String(CUSTOM_NAME_MAX),
      value: editing ? editing.name : '',
      placeholder: t('board.custom.namePlaceholder'),
      'aria-label': t('board.custom.name'),
      autocomplete: 'off',
      autocapitalize: 'off',
      spellcheck: 'false',
    });
    const behaviorSelect = h('select', {
      class: 'mk-select',
      'aria-label': t('board.custom.behavior'),
      onchange: (event) => {
        selectedBehavior = event.target.value;
        syncBuilder();
      },
    }, CUSTOM_BEHAVIOR_ORDER.map((id) => h('option', { value: id }, t(`board.custom.behavior.${id}`))));
    behaviorSelect.value = selectedBehavior;
    const behaviorHint = h('p', { class: 'mk-note cb-builder-hint' });
    const errorEl = h('p', { class: 'mk-error cb-builder-error', role: 'alert' });
    const modeEl = h('div', { class: 'cb-builder-mode' });
    const colorsHost = h('div', { class: 'cb-editor cb-builder-colors' });
    const listHost = h('div', { class: 'cb-builder-list' });
    const swatches = new Map();
    for (const color of CUSTOM_COLORS) {
      const swatch = h('button', {
        type: 'button',
        class: 'cb-swatch',
        'aria-pressed': color === selectedColor ? 'true' : 'false',
        onclick: () => {
          selectedColor = color;
          syncBuilder();
        },
      }, h('span', { class: `cb-swatch-dot cb-led-${color}`, 'aria-hidden': 'true' }), h('span', null, t(`ledColor.${color}`)));
      swatches.set(color, swatch);
      colorsHost.append(swatch);
    }

    function syncBuilder() {
      const info = CUSTOM_BEHAVIORS[selectedBehavior];
      behaviorHint.textContent = `${info.pinKind === 'analog' ? t('board.custom.pinAnalog') : t('board.custom.pinDigital')} ${t('board.custom.templateNote')}`;
      colorsHost.hidden = selectedBehavior !== 'lamp';
      for (const [color, node] of swatches) node.setAttribute('aria-pressed', color === selectedColor ? 'true' : 'false');
      if (editing) {
        render(modeEl,
          h('span', { class: 'cb-builder-editing' }, t('board.custom.editing', { name: editing.name })),
          h('button', { type: 'button', class: 'cb-text-btn', onclick: resetToNew }, t('board.custom.newInstead')),
        );
      } else {
        render(modeEl, h('span', { class: 'cb-builder-new' }, t('board.custom.new')));
      }
    }

    function renderBuilderList() {
      render(listHost,
        customPartDefs.length
          ? customPartDefs.map((def) => h('div', { class: 'cb-builder-row' },
            icon(customIconName(def), 16),
            h('span', { class: 'cb-builder-row-name' }, def.name),
            h('button', { type: 'button', class: 'cb-text-btn', onclick: () => editExisting(def) }, t('board.custom.edit')),
            h('button', { type: 'button', class: 'cb-text-btn cb-builder-delete', onclick: () => removeExisting(def) }, t('board.custom.delete')),
          ))
          : h('p', { class: 'mk-note cb-builder-empty' }, t('board.custom.empty')),
      );
    }

    function resetToNew() {
      editing = null;
      nameInput.value = '';
      selectedBehavior = 'button';
      behaviorSelect.value = selectedBehavior;
      selectedColor = 'red';
      errorEl.textContent = '';
      syncBuilder();
      nameInput.focus();
    }

    function editExisting(def) {
      editing = def;
      nameInput.value = def.name;
      selectedBehavior = def.behavior;
      behaviorSelect.value = def.behavior;
      selectedColor = def.color;
      errorEl.textContent = '';
      syncBuilder();
      nameInput.focus();
      const scroller = nameInput.closest('.cb-builder');
      if (scroller) scroller.scrollTop = 0;
    }

    function removeExisting(def) {
      customPartDefs = customPartDefs.filter((item) => item.id !== def.id);
      saveCustomPartDefs();
      renderTray();
      if (editing && editing.id === def.id) resetToNew();
      renderBuilderList();
      toast(t('board.custom.deleted', { name: def.name }));
    }

    const body = h('div', { class: 'cb-builder' },
      modeEl,
      h('label', { class: 'mk-field cb-builder-field' }, h('span', null, t('board.custom.name')), nameInput),
      h('label', { class: 'mk-field cb-builder-field' }, h('span', null, t('board.custom.behavior')), behaviorSelect),
      behaviorHint,
      colorsHost,
      errorEl,
      h('p', { class: 'mk-note cb-builder-note' }, t('board.custom.note')),
      h('section', { class: 'cb-builder-existing' },
        h('h3', null, t('board.custom.manage')),
        listHost,
      ),
    );
    renderBuilderList();
    syncBuilder();
    openSheet({
      title: t('board.custom.title'),
      cancel: t('board.cancel'),
      confirm: t('board.save'),
      body,
      onConfirm: () => {
        errorEl.textContent = '';
        const name = cleanCustomName(nameInput.value);
        if (!name) {
          errorEl.textContent = t('board.custom.nameRequired');
          nameInput.focus();
          return false;
        }
        const fields = { name, behavior: selectedBehavior, color: selectedColor };
        if (editing) {
          const updated = updateCustomDef(editing, fields);
          if (!updated) {
            errorEl.textContent = t('board.custom.invalid');
            return false;
          }
          customPartDefs = customPartDefs.map((def) => (def.id === updated.id ? updated : def));
          saveCustomPartDefs();
          renderTray();
          toast(t('board.custom.updated', { name }));
          return true;
        }
        if (customPartDefs.length >= CUSTOM_MAX) {
          errorEl.textContent = t('board.custom.full', { count: CUSTOM_MAX });
          return false;
        }
        const created = createCustomDef(fields, customPartDefs);
        if (!created) {
          errorEl.textContent = t('board.custom.invalid');
          return false;
        }
        customPartDefs = [...customPartDefs, created];
        saveCustomPartDefs();
        renderTray();
        toast(t('board.custom.saved', { name }));
        return true;
      },
    });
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

    plotCanvas = h('canvas', { class: 'cb-plot-canvas', role: 'img', 'aria-label': t('board.plotAria') });
    plotLegend = h('div', { class: 'cb-plot-legend' });
    plotEl = h('div', { class: 'cb-plot', hidden: true }, plotCanvas, plotLegend);
    const serialViewHost = h('div', { class: 'cb-serial-view' });
    const drawSerialTabs = () => render(serialViewHost, segments(
      [{ id: 'text', label: t('board.serialText') }, { id: 'plot', label: t('board.serialPlot') }],
      plotting ? 'plot' : 'text',
      (id) => {
        plotting = id === 'plot';
        serialEl.hidden = plotting;
        plotEl.hidden = !plotting;
        drawSerialTabs();
        updateSerial(true);
      },
      t('board.serialView'),
    ));
    drawSerialTabs();
    serialInputEl = h('input', {
      class: 'cb-serial-input',
      type: 'text',
      maxlength: '200',
      placeholder: t('board.serialInput'),
      'aria-label': t('board.serialInput'),
      autocomplete: 'off',
      autocapitalize: 'off',
      autocorrect: 'off',
      spellcheck: 'false',
      enterkeyhint: 'send',
    });
    serialSendBtn = h('button', { type: 'submit', class: 'cb-secondary-btn' }, t('board.serialSend'));
    const serialForm = h('form', { class: 'cb-serial-form', onsubmit: sendSerial }, serialInputEl, serialSendBtn);

    inspectorHost = h('div', { class: 'cb-inspector-host' });

    trayHost = h('div', { class: 'cb-tray', role: 'group', 'aria-label': t('board.trayLabel') });
    renderTray();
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
          h('button', { type: 'button', class: 'cb-text-btn cb-serial-clear', onclick: copySketch }, h('span', null, t('board.copyCode'))),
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
        serialViewHost,
        serialEl,
        plotEl,
        serialForm,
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

  function sendSerial(event) {
    event.preventDefault();
    pushSerialInput(runtime, `${serialInputEl.value}\n`);
    serialInputEl.value = '';
  }

  async function copySketch() {
    toast(t((await copyText(state.code)) ? 'board.copied' : 'board.copyFailed'));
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
    render(examplesHost,
      [...sketches].reverse().map((sketch) => presetButton(sketch.id, sketch.name, 'bookmark', state.presetId === sketch.id, t('board.mySketchDesc'))),
      BOARD_PRESETS.map((preset) => presetButton(preset.id, t(preset.chipKey), preset.icon, state.presetId === preset.id, t(preset.descKey))),
    );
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

  function headerButton(iconName, label, onclick) {
    return h('button', { type: 'button', class: 'cb-text-btn', onclick }, icon(iconName, 15), h('span', null, label));
  }

  function renderHeader() {
    const meta = currentMeta();
    const mine = Boolean(findSketch(state.presetId));
    render(headerHost,
      h('div', { class: 'cb-board-title' },
        h('h2', null, meta.name),
        state.modified ? h('span', { class: 'cb-badge' }, t('board.edited')) : null,
        state.modified ? headerButton('bookmark', t('board.saveCopy'), saveEdited) : null,
        state.modified ? headerButton('reset', t('reset'), resetExample) : null,
        mine ? headerButton('code', t('board.rename'), renameSketch) : null,
        mine ? headerButton('plus', t('board.duplicate'), duplicateSketch) : null,
        mine ? headerButton('trash', t('board.deleteSketch'), deleteSketch) : null,
      ),
      h('p', { class: 'cb-board-sub' }, meta.desc),
      removed ? h('p', { class: 'cb-undo', role: 'status' }, h('span', null, t('board.deleted', { name: removed.name })), headerButton('reset', t('board.undo'), undoDelete)) : null,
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
    const canSend = state.status === 'running' || state.status === 'paused';
    serialInputEl.disabled = !canSend;
    serialSendBtn.disabled = !canSend;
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
    render(errorHost, h('p', { class: 'cb-error-box', role: 'alert' }, icon('alert', 16), h('span', null, message),
      state.error.line ? h('button', { type: 'button', class: 'cb-text-btn cb-error-go', onclick: () => goToLine(state.error.line) }, t('board.goToLine')) : null));
  }

  function goToLine(line) {
    const lines = editorEl.value.split('\n');
    const start = lines.slice(0, line - 1).join('\n').length + (line > 1 ? 1 : 0);
    editorEl.focus();
    editorEl.setSelectionRange(start, start + (lines[line - 1] || '').length);
    // shortcut: assumes evenly wrapped lines, measure the text if long comments throw this off.
    editorEl.scrollTop = ((line - 1) / lines.length) * editorEl.scrollHeight - editorEl.clientHeight / 3;
  }

  function drawPlot() {
    const series = parsePlot(runtime.serial);
    render(plotLegend, series.length
      ? series.map((line, index) => h('span', { class: `cb-plot-key cb-plot-key-${index}` }, `${line.name}: ${line.values.findLast((value) => value !== null)}`))
      : t('board.plotEmpty'));
    const dpr = Math.min(3, window.devicePixelRatio || 1);
    const width = plotCanvas.clientWidth;
    const height = plotCanvas.clientHeight;
    plotCanvas.width = Math.round(width * dpr);
    plotCanvas.height = Math.round(height * dpr);
    const ctx = plotCanvas.getContext('2d');
    if (!ctx || !series.length) return;
    ctx.scale(dpr, dpr);
    const values = series.flatMap((line) => line.values).filter((value) => value !== null);
    const low = Math.min(...values);
    const high = Math.max(...values);
    const y = (value) => (high === low ? height / 2 : height - 14 - ((value - low) / (high - low)) * (height - 28));
    ctx.font = '600 11px ui-monospace, Menlo, monospace';
    ctx.fillStyle = 'rgba(220, 231, 234, 0.75)';
    ctx.fillText(String(high), 6, 11);
    if (high !== low) ctx.fillText(String(low), 6, height - 3);
    series.forEach((line, index) => {
      ctx.strokeStyle = PLOT_COLORS[index];
      ctx.lineWidth = 2;
      ctx.lineJoin = 'round';
      ctx.beginPath();
      let drawing = false;
      line.values.forEach((value, i) => {
        if (value === null) return;
        const x = 4 + (i / Math.max(1, line.values.length - 1)) * (width - 8);
        if (drawing) ctx.lineTo(x, y(value));
        else ctx.moveTo(x, y(value));
        drawing = true;
      });
      ctx.stroke();
    });
  }

  function updateSerial(force = false) {
    if (!serialEl) return;
    if (!force && runtime.serialVersion === lastSerialVersion) return;
    lastSerialVersion = runtime.serialVersion;
    if (plotting) {
      drawPlot();
      return;
    }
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
    const options = pinOptionsFor(part, terminal);
    const current = part.pins ? part.pins[terminal] : part.pin;
    const partLabel = partTitle(part);
    const aria = part.pins
      ? t('board.channelAria', { part: partLabel, channel: visibleLabel })
      : t('board.pinSelectAria', { part: partLabel });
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

  function wiringChips(part) {
    return h('div', { class: 'cb-chips', role: 'group', 'aria-label': t('board.wiringLabel') }, BUTTON_WIRINGS.map((wiring) => h('button', {
      type: 'button',
      class: 'cb-chip',
      'aria-pressed': part.wiring === wiring ? 'true' : 'false',
      onclick: () => changeWiring(part.id, wiring),
    }, t(`board.wiring.${wiring}`))));
  }

  function inputSlider(part, input) {
    const label = t(INPUT_VIEWS[input.key].label);
    const slider = h('input', {
      type: 'range',
      class: 'cb-slider',
      min: String(input.min),
      max: String(input.max),
      step: String(input.step),
      value: String(part[input.key]),
      'aria-label': label,
      'aria-valuetext': INPUT_VIEWS[input.key].format(part[input.key]),
      oninput: (event) => {
        setInput(part, input, event.target.value);
        event.target.setAttribute('aria-valuetext', INPUT_VIEWS[input.key].format(part[input.key]));
      },
      onchange: () => persistNow(),
    });
    sliders[`${part.id}:${input.key}`] = slider;
    return h('label', { class: 'cb-field cb-slider-field' }, h('span', { class: 'cb-mini-label' }, label), slider);
  }

  function pinMonitor() {
    const cells = [];
    for (const pin of DIGITAL_PINS) {
      cells.push(h('div', { class: 'cb-pin-cell' },
        h('span', { class: 'cb-pin-name', title: pin === 13 ? t('board.builtinLed') : undefined }, pin === 13 ? 'L · D13' : pinLabel(pin)),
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
    const title = partTitle(part);
    const panelIcon = part.type === 'custom' ? customIconName(part) : part.type;
    const controls = [];
    const rows = [];
    const readingOf = () => state.readings[part.id];
    const addToggle = (iconName, label) => {
      pressToggleEl = h('button', {
        type: 'button',
        class: 'cb-hold-btn',
        'aria-pressed': runtime.pressed[part.id] ? 'true' : 'false',
        onclick: () => setButtonPressed(part.id, !runtime.pressed[part.id]),
      }, icon(iconName, 16), h('span', null, label));
      controls.push(h('div', { class: 'cb-editor' }, pressToggleEl));
    };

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
      controls.push(h('div', { class: 'cb-editor' }, h('span', { class: 'cb-mini-label' }, t('board.wiringLabel')), wiringChips(part)));
      addToggle('button', t('board.buttonHold'));
      rows.push(readoutRow(t('state'), liveSpan(() => (runtime.pressed[part.id] ? t('board.row.pressed') : t('board.row.released')))));
      rows.push(readoutRow(t('board.row.mode'), liveSpan(() => modeText(part.pin))));
      controls.push(h('p', { class: 'cb-note' }, t(part.wiring === '5v' ? 'board.buttonHint5v' : 'board.buttonHint')));
    } else if (part.type === 'switch') {
      controls.push(pinSelect(part, 'pin', t('board.pinLabel')));
      controls.push(h('div', { class: 'cb-editor' }, h('span', { class: 'cb-mini-label' }, t('board.wiringLabel')), wiringChips(part)));
      addToggle('switch', t('board.switchToggle'));
      rows.push(readoutRow(t('state'), liveSpan(() => (runtime.pressed[part.id] ? t('on') : t('off')))));
      rows.push(readoutRow(t('board.row.mode'), liveSpan(() => modeText(part.pin))));
      controls.push(h('p', { class: 'cb-note' }, t(part.wiring === '5v' ? 'board.switchHint5v' : 'board.switchHint')));
    } else if (part.type === 'pir') {
      controls.push(pinSelect(part, 'pin', t('board.pinLabel')));
      addToggle('pir', t('board.pirToggle'));
      rows.push(readoutRow(t('state'), liveSpan(() => (runtime.pressed[part.id] ? t('board.row.motionDetected') : t('board.row.clear')))));
      rows.push(readoutRow(t('board.row.mode'), liveSpan(() => modeText(part.pin))));
      controls.push(h('p', { class: 'cb-note' }, t('board.hintPart.pir')));
    } else if (part.type === 'relay') {
      controls.push(pinSelect(part, 'pin', t('board.pinLabel')));
      rows.push(readoutRow(t('state'), liveSpan(() => { const r = readingOf(); return r && r.on ? t('on') : t('off'); })));
      rows.push(readoutRow(t('board.row.mode'), liveSpan(() => modeText(part.pin))));
      controls.push(h('p', { class: 'cb-note' }, t('board.hintPart.relay')));
    } else if (part.type === 'seg7') {
      controls.push(pinSelect(part, 'data', t('board.seg7Data')));
      controls.push(pinSelect(part, 'clock', t('board.seg7Clock')));
      controls.push(pinSelect(part, 'latch', t('board.seg7Latch')));
      rows.push(readoutRow(t('state'), liveSpan(() => seg7Text(readingOf() ? readingOf().value : null))));
      rows.push(readoutRow(t('board.row.mode'), liveSpan(() => {
        const p = findPart(part.id);
        return p && p.pins ? [p.pins.data, p.pins.clock, p.pins.latch].map((pin) => modeText(pin)).join(' · ') : '—';
      })));
      controls.push(h('p', { class: 'cb-note' }, t('board.hintPart.seg7')));
    } else if (part.type === 'stepper') {
      controls.push(pinSelect(part, 'in1', 'IN1'));
      controls.push(pinSelect(part, 'in2', 'IN2'));
      controls.push(pinSelect(part, 'in3', 'IN3'));
      controls.push(pinSelect(part, 'in4', 'IN4'));
      rows.push(readoutRow(t('board.row.angle'), liveSpan(() => { const r = readingOf(); return r && r.attached ? `${Math.round(r.angle)}°` : t('board.row.notAttached'); })));
      rows.push(readoutRow(t('board.row.mode'), liveSpan(() => {
        const p = findPart(part.id);
        return p && p.pins ? [p.pins.in1, p.pins.in2, p.pins.in3, p.pins.in4].map((pin) => modeText(pin)).join(' · ') : '—';
      })));
      controls.push(h('p', { class: 'cb-note' }, t('board.hintPart.stepper')));
    } else if (part.type === 'custom') {
      const behavior = part.behavior;
      if (behavior === 'analog') {
        controls.push(pinSelect(part, 'pin', t('board.pinLabel')));
        for (const input of partInputs(part)) {
          controls.push(inputSlider(part, input));
          rows.push(readoutRow(t(INPUT_VIEWS[input.key].label), liveSpan(() => INPUT_VIEWS[input.key].format(part[input.key]))));
        }
        rows.push(readoutRow(t('board.row.analogValue'), liveSpan(() => analogValueText(part.pin))));
      } else if (behavior === 'button' || behavior === 'switch') {
        controls.push(pinSelect(part, 'pin', t('board.pinLabel')));
        controls.push(h('div', { class: 'cb-editor' }, h('span', { class: 'cb-mini-label' }, t('board.wiringLabel')), wiringChips(part)));
        addToggle(behavior === 'button' ? 'button' : 'switch', t(behavior === 'button' ? 'board.buttonHold' : 'board.switchToggle'));
        rows.push(readoutRow(t('state'), liveSpan(() => (
          behavior === 'button'
            ? (runtime.pressed[part.id] ? t('board.row.pressed') : t('board.row.released'))
            : (runtime.pressed[part.id] ? t('on') : t('off'))
        ))));
        rows.push(readoutRow(t('board.row.mode'), liveSpan(() => modeText(part.pin))));
      } else {
        controls.push(pinSelect(part, 'pin', t('board.pinLabel')));
        if (behavior === 'lamp') {
          rows.push(readoutRow(t('state'), liveSpan(() => { const r = readingOf(); return r && r.lit ? t('on') : t('off'); })));
          rows.push(readoutRow(t('brightness'), liveSpan(() => `${Math.round(((readingOf() && readingOf().brightness) || 0) * 100)}%`)));
          rows.push(readoutRow(t('board.row.mode'), liveSpan(() => modeText(part.pin))));
        } else if (behavior === 'relay') {
          rows.push(readoutRow(t('state'), liveSpan(() => { const r = readingOf(); return r && r.on ? t('on') : t('off'); })));
          rows.push(readoutRow(t('board.row.mode'), liveSpan(() => modeText(part.pin))));
        } else if (behavior === 'motor') {
          rows.push(readoutRow(t('board.row.speed'), liveSpan(() => `${Math.round(((readingOf() && readingOf().speed) || 0) * 100)}%`)));
          rows.push(readoutRow(t('board.row.pwm'), liveSpan(() => `${Math.round((readingOf() && readingOf().duty) || 0)} / 255`)));
          rows.push(readoutRow(t('board.row.mode'), liveSpan(() => modeText(part.pin))));
        } else if (behavior === 'buzzer') {
          rows.push(readoutRow(t('state'), liveSpan(() => { const r = readingOf(); return r && r.active ? `${Math.round(r.freq)} Hz` : t('board.row.silent'); })));
          rows.push(readoutRow(t('board.row.mode'), liveSpan(() => modeText(part.pin))));
        } else if (behavior === 'servo') {
          rows.push(readoutRow(t('board.row.angle'), liveSpan(() => { const r = readingOf(); return r && r.attached ? `${Math.round(r.angle)}°` : t('board.row.notAttached'); })));
          rows.push(readoutRow(t('board.pinLabel'), pinLabel(part.pin)));
        }
      }
      controls.push(h('p', { class: 'cb-note' }, t(customHintKey(behavior))));
    } else if (partInputs(part).length) {
      if (part.type === 'sonar') {
        controls.push(pinSelect(part, 'trig', 'TRIG'));
        controls.push(pinSelect(part, 'echo', 'ECHO'));
      } else controls.push(pinSelect(part, 'pin', t('board.pinLabel')));
      for (const input of partInputs(part)) {
        controls.push(inputSlider(part, input));
        rows.push(readoutRow(t(INPUT_VIEWS[input.key].label), liveSpan(() => INPUT_VIEWS[input.key].format(part[input.key]))));
      }
      if (part.type === 'temp') rows.push(readoutRow(t('board.row.sensorVoltage'), liveSpan(() => `${((readingOf() && readingOf().voltage) || 0.5).toFixed(2)} V`)));
      if (isAnalogSensorPart(part)) rows.push(readoutRow(t('board.row.analogValue'), liveSpan(() => analogValueText(part.pin))));
      controls.push(h('p', { class: 'cb-note' }, t(`board.hintPart.${part.type}`)));
    } else if (part.type === 'pixels') {
      controls.push(pinSelect(part, 'pin', t('board.pinLabel')));
      rows.push(readoutRow(t('state'), liveSpan(() => t('board.row.lit', { count: readingOf() ? readingOf().count : 0 }))));
      controls.push(h('p', { class: 'cb-note' }, t('board.hintPart.pixels')));
    } else if (part.type === 'lcd') {
      rows.push(readoutRow(t('board.row.lcdPins'), 'A4 · A5'));
      rows.push(readoutRow(t('board.row.lcdAddress'), '0x27'));
      rows.push(readoutRow(t('board.row.backlight'), liveSpan(() => (readingOf() && readingOf().backlight ? t('on') : t('off')))));
      controls.push(h('p', { class: 'cb-note' }, t('board.hintPart.lcd')));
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
        h('div', { class: 'cb-panel-title' }, icon(panelIcon, 18), h('h2', null, title)),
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
    sliders = {};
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

  function openBoard(board, { run = false } = {}) {
    hardResetRuntime();
    Object.assign(state, { modified: false, selectedPartId: null }, board, { parts: cloneParts(board.parts) });
    editorEl.value = state.code;
    persistNow();
    refreshAllUi();
    revealActivePreset();
    if (run) runSketch();
  }

  /** Keeps an edited example as its own sketch. Returns null, and says why, when the list is full. */
  function keepEdited() {
    if (sketches.length >= LIBRARY_MAX) {
      toast(t('board.libraryFull', { count: LIBRARY_MAX }));
      return null;
    }
    return keepSketch(currentMeta().name, state);
  }

  function selectPreset(id) {
    if (id === state.presetId) return;
    if (state.modified && !keepEdited()) return;
    persistNow();
    const board = boardPresetCopy(id) || findSketch(id);
    if (!board) return;
    removed = null;
    openBoard({ presetId: id, code: board.code, parts: board.parts }, { run: true });
  }

  function saveEdited() {
    const sketch = keepEdited();
    if (sketch) openBoard({ presetId: sketch.id, code: sketch.code, parts: sketch.parts });
  }

  function duplicateSketch() {
    persistNow();
    saveEdited();
  }

  async function renameSketch() {
    const { id, name } = findSketch(state.presetId);
    const input = h('input', { class: 'mk-input', type: 'text', maxlength: String(NAME_MAX), value: name, 'aria-label': t('board.sketchName') });
    const next = await openSheet({
      title: t('board.rename'),
      cancel: t('board.cancel'),
      confirm: t('board.save'),
      body: h('div', null, input),
      onConfirm: () => cleanName(input.value, name),
    });
    if (!next) return;
    sketches = sketches.map((sketch) => (sketch.id === id ? { ...sketch, name: next } : sketch));
    saveSketches();
    if (destroyed) return;
    renderExamples();
    renderHeader();
    updateLiveDom();
  }

  function deleteSketch() {
    persistNow();
    removed = findSketch(state.presetId);
    sketches = sketches.filter((sketch) => sketch !== removed);
    saveSketches();
    openBoard(boardPresetCopy(DEFAULT_BOARD_PRESET));
  }

  function undoDelete() {
    if (state.modified && !keepEdited()) return;
    const sketch = removed;
    removed = null;
    sketches = [...sketches, sketch];
    saveSketches();
    openBoard({ presetId: sketch.id, code: sketch.code, parts: sketch.parts });
  }

  function resetExample() {
    if (state.modified) openBoard(boardPresetCopy(state.presetId), { run: true });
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
  saveSketches();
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
