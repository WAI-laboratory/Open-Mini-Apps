/**
 * Board Lab model: pins, parts, runtime state and board I/O.
 *
 * This module is DOM-free. It models a small Arduino-style board with digital
 * pins D2–D9 (PWM on D3, D5, D6, D9), analog inputs A0–A3, a built-in LED on
 * D13, and six workbench slots for interactive parts.
 */
import { LED_COLORS } from './circuit.js';

export const BOARD_MAX_PARTS = 6;
export const BUILTIN_LED_PIN = 13;

export const DIGITAL_PINS = [2, 3, 4, 5, 6, 7, 8, 9];
export const PWM_PINS = [3, 5, 6, 9];
export const ANALOG_PINS = [14, 15, 16, 17];
export const PIN_INPUT = 0;
export const PIN_OUTPUT = 1;
export const PIN_INPUT_PULLUP = 2;
export const PIN_VALID = [...DIGITAL_PINS, BUILTIN_LED_PIN, ...ANALOG_PINS];

export const BOARD_PART_TYPES = ['led', 'rgb', 'button', 'pot', 'ldr', 'temp', 'buzzer', 'servo', 'motor'];
export const LED_RESISTORS = [220, 330, 1000, 0];
export const TEMP_MIN = -10;
export const TEMP_MAX = 50;

const PIN_NAMES = {
  2: 'D2', 3: 'D3', 4: 'D4', 5: 'D5', 6: 'D6', 7: 'D7', 8: 'D8', 9: 'D9',
  13: 'D13', 14: 'A0', 15: 'A1', 16: 'A2', 17: 'A3',
};

const PART_PIN_PREFS = {
  led: [9, 8, 7, 6, 5, 4, 3, 2],
  rgb: [9, 6, 5, 3],
  button: [2, 3, 4, 5, 6, 7, 8, 9],
  pot: [14, 15, 16, 17],
  ldr: [15, 14, 16, 17],
  temp: [16, 14, 15, 17],
  buzzer: [8, 7, 4, 6, 5, 3, 9, 2],
  servo: [9, 6, 5, 3, 8, 7, 4, 2],
  motor: [6, 5, 3, 9, 8, 7, 4, 2],
};

const ALLOWED_PINS = {
  led: DIGITAL_PINS,
  rgb: PWM_PINS,
  button: DIGITAL_PINS,
  pot: ANALOG_PINS,
  ldr: ANALOG_PINS,
  temp: ANALOG_PINS,
  buzzer: DIGITAL_PINS,
  servo: DIGITAL_PINS,
  motor: DIGITAL_PINS,
};

const ID_PREFIX = { led: 'led', rgb: 'rgb', button: 'btn', pot: 'pot', ldr: 'ldr', temp: 'tmp', buzzer: 'buz', servo: 'srv', motor: 'mot' };
const SENSOR_TYPES = ['pot', 'ldr', 'temp'];

export function pinLabel(pin) {
  return PIN_NAMES[pin] || String(pin);
}

export function pinIsPwm(pin) {
  return PWM_PINS.includes(pin);
}

export function validBoardPin(pin) {
  return PIN_VALID.includes(pin);
}

export function isSensorType(type) {
  return SENSOR_TYPES.includes(type);
}

export function clonePart(part) {
  if (!part) return part;
  return part.pins ? { ...part, pins: { ...part.pins } } : { ...part };
}

export function cloneParts(parts) {
  return parts.map(clonePart);
}

/** Pins used by a part, with RGB LEDs reporting three terminals. */
export function partPins(part) {
  if (part.type === 'rgb') {
    return [
      { terminal: 'r', pin: part.pins.r },
      { terminal: 'g', pin: part.pins.g },
      { terminal: 'b', pin: part.pins.b },
    ];
  }
  return [{ terminal: 'pin', pin: part.pin }];
}

export function usedPins(parts, excludePartId = null) {
  const used = new Set();
  for (const part of parts) {
    if (part.id === excludePartId) continue;
    for (const entry of partPins(part)) used.add(entry.pin);
  }
  return used;
}

/** Allowed pins for a terminal, minus pins already taken by other parts. */
export function freePins(parts, type, terminal = 'pin', excludePartId = null) {
  const allowed = ALLOWED_PINS[type] || [];
  const used = usedPins(parts, excludePartId);
  return allowed.filter((pin) => !used.has(pin));
}

function nextPartId(type, parts) {
  const prefix = ID_PREFIX[type] || 'part';
  const ids = new Set(parts.map((part) => part.id));
  let n = 1;
  while (ids.has(`${prefix}${n}`)) n += 1;
  return `${prefix}${n}`;
}

function pickPins(parts, type) {
  const used = usedPins(parts);
  const allowed = ALLOWED_PINS[type] || [];
  return PART_PIN_PREFS[type].filter((pin) => allowed.includes(pin) && !used.has(pin));
}

/**
 * Creates a new part with a free pin (or three PWM pins for an RGB LED).
 * @returns {{ok: true, part: any} | {ok: false, error: 'unknown'|'full'|'no-pins'}}
 */
export function createPart(type, parts) {
  if (!BOARD_PART_TYPES.includes(type)) return { ok: false, error: 'unknown' };
  if (parts.length >= BOARD_MAX_PARTS) return { ok: false, error: 'full' };
  const id = nextPartId(type, parts);
  const available = pickPins(parts, type);
  if (type === 'rgb') {
    if (available.length < 3) return { ok: false, error: 'no-pins' };
    return { ok: true, part: { id, type, pins: { r: available[0], g: available[1], b: available[2] } } };
  }
  if (!available.length) return { ok: false, error: 'no-pins' };
  const pin = available[0];
  if (type === 'led') return { ok: true, part: { id, type, pin, color: 'red', resistor: 220 } };
  if (type === 'pot') return { ok: true, part: { id, type, pin, position: 0.5 } };
  if (type === 'ldr') return { ok: true, part: { id, type, pin, light: 0.5 } };
  if (type === 'temp') return { ok: true, part: { id, type, pin, celsius: 25 } };
  return { ok: true, part: { id, type, pin } };
}

/** Validates untrusted stored board data and returns a clean copy, or null. */
export function sanitizeBoard(raw) {
  if (!raw || typeof raw !== 'object' || typeof raw.code !== 'string' || !Array.isArray(raw.parts)) return null;
  const parts = [];
  const seenIds = new Set();
  const used = new Set();
  for (const item of raw.parts.slice(0, 30)) {
    if (!item || typeof item !== 'object' || !BOARD_PART_TYPES.includes(item.type)) continue;
    if (parts.length >= BOARD_MAX_PARTS) break;
    const type = item.type;
    let id = typeof item.id === 'string' && /^[A-Za-z][A-Za-z0-9_-]{0,15}$/.test(item.id) ? item.id : null;
    if (!id || seenIds.has(id)) id = nextPartId(type, parts);
    const clean = { id, type };
    if (type === 'rgb') {
      const pins = item.pins && typeof item.pins === 'object' ? item.pins : {};
      const keys = ['r', 'g', 'b'];
      if (!keys.every((key) => PWM_PINS.includes(pins[key]) && !used.has(pins[key]))) continue;
      if (new Set(keys.map((key) => pins[key])).size !== 3) continue;
      clean.pins = { r: pins.r, g: pins.g, b: pins.b };
      keys.forEach((key) => used.add(pins[key]));
    } else {
      const allowed = ALLOWED_PINS[type];
      if (!allowed.includes(item.pin) || used.has(item.pin)) continue;
      clean.pin = item.pin;
      used.add(item.pin);
      if (type === 'led') {
        clean.color = item.color in LED_COLORS && Object.prototype.hasOwnProperty.call(LED_COLORS, item.color) ? item.color : 'red';
        const resistor = Number(item.resistor);
        clean.resistor = Number.isFinite(resistor) && resistor >= 0 && resistor <= 1e6 ? resistor : 220;
      } else if (type === 'pot') {
        const value = Number(item.position);
        clean.position = Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0.5;
      } else if (type === 'ldr') {
        const value = Number(item.light);
        clean.light = Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0.5;
      } else if (type === 'temp') {
        const value = Number(item.celsius);
        clean.celsius = Number.isFinite(value) ? Math.min(TEMP_MAX, Math.max(TEMP_MIN, value)) : 25;
      }
    }
    seenIds.add(id);
    parts.push(clean);
  }
  const presetId = typeof raw.presetId === 'string' && /^[a-z][a-z0-9-]{0,30}$/.test(raw.presetId) ? raw.presetId : 'custom';
  return { presetId, modified: Boolean(raw.modified), code: raw.code.slice(0, 20000), parts };
}

// ------------------------------------------------------------------ runtime

export function createRuntime() {
  return {
    modes: {},
    outputs: {},
    tones: {},
    servoAngles: {},
    servoAttached: {},
    serial: '',
    serialVersion: 0,
    warnings: [],
    warningKeys: new Set(),
    pressed: {},
  };
}

export function resetRuntime(runtime) {
  runtime.modes = {};
  runtime.outputs = {};
  runtime.tones = {};
  runtime.servoAngles = {};
  runtime.servoAttached = {};
  runtime.serial = '';
  runtime.serialVersion += 1;
  runtime.warnings = [];
  runtime.warningKeys = new Set();
  runtime.pressed = {};
}

/** Turns outputs and sounds off while keeping serial output and modes. */
export function silenceRuntime(runtime) {
  runtime.outputs = {};
  runtime.tones = {};
}

function addRuntimeWarning(runtime, warning) {
  if (!(runtime.warningKeys instanceof Set)) runtime.warningKeys = new Set();
  const key = `${warning.code}:${warning.pin ?? ''}:${warning.partId ?? ''}`;
  if (runtime.warningKeys.has(key) || runtime.warnings.length >= 8) return;
  runtime.warningKeys.add(key);
  runtime.warnings.push(warning);
}

function addReadingWarning(list, keySet, warning) {
  const key = `${warning.code}:${warning.pin ?? ''}:${warning.partId ?? ''}`;
  if (keySet.has(key)) return;
  keySet.add(key);
  list.push(warning);
}

/** Raw 10-bit analog reading for a sensor part. */
export function analogValueForPart(part) {
  if (part.type === 'pot') return Math.round(Math.min(1, Math.max(0, part.position)) * 1023);
  if (part.type === 'ldr') return Math.round(Math.min(1, Math.max(0, part.light)) * 1023);
  if (part.type === 'temp') {
    // TMP36-style: 0.5 V at 0 °C, 10 mV/°C, 5 V reference, 10-bit ADC.
    const volts = 0.5 + 0.01 * part.celsius;
    return Math.min(1023, Math.max(0, Math.round((volts / 5) * 1023)));
  }
  return 0;
}

/**
 * Hardware callbacks used by the sketch interpreter. All warnings are
 * structured objects ({ code, pin?, partId? }) so the UI can localize them.
 */
export function createBoardIO(parts, runtime) {
  const warn = (warning) => addRuntimeWarning(runtime, warning);
  const outputAllowed = (pin) => {
    if (!validBoardPin(pin)) {
      warn({ code: 'bad-pin', pin });
      return false;
    }
    if (runtime.modes[pin] !== PIN_OUTPUT) warn({ code: 'not-output', pin });
    return true;
  };
  return {
    pinMode(pin, mode) {
      if (!validBoardPin(pin)) {
        warn({ code: 'bad-pin', pin });
        return;
      }
      if (mode !== PIN_INPUT && mode !== PIN_OUTPUT && mode !== PIN_INPUT_PULLUP) {
        warn({ code: 'bad-mode', pin });
        return;
      }
      runtime.modes[pin] = mode;
      if (mode !== PIN_OUTPUT) runtime.outputs[pin] = 0;
    },
    digitalWrite(pin, level) {
      if (!outputAllowed(pin)) return;
      runtime.outputs[pin] = level ? 255 : 0;
    },
    analogWrite(pin, value) {
      if (!outputAllowed(pin)) return;
      const clamped = Math.min(255, Math.max(0, Math.round(Number(value) || 0)));
      if (PWM_PINS.includes(pin)) {
        runtime.outputs[pin] = clamped;
      } else {
        warn({ code: 'no-pwm', pin });
        runtime.outputs[pin] = clamped >= 128 ? 255 : 0;
      }
    },
    digitalRead(pin) {
      if (!validBoardPin(pin)) {
        warn({ code: 'bad-pin', pin });
        return 0;
      }
      const mode = runtime.modes[pin] ?? PIN_INPUT;
      if (mode === PIN_OUTPUT) return (runtime.outputs[pin] || 0) >= 128 ? 1 : 0;
      const button = parts.find((part) => part.type === 'button' && part.pin === pin);
      const pressed = button ? Boolean(runtime.pressed[button.id]) : false;
      if (mode === PIN_INPUT_PULLUP) return button ? (pressed ? 0 : 1) : 1;
      if (button && pressed) return 0;
      warn({ code: 'floating-input', pin });
      return 0;
    },
    analogRead(pin) {
      if (!ANALOG_PINS.includes(pin)) {
        warn({ code: 'not-analog', pin });
        return 0;
      }
      const sensor = parts.find((part) => isSensorType(part.type) && part.pin === pin);
      if (!sensor) {
        warn({ code: 'no-sensor', pin });
        return 0;
      }
      return analogValueForPart(sensor);
    },
    tone(pin, freq, duration, now) {
      if (!validBoardPin(pin)) {
        warn({ code: 'bad-pin', pin });
        return;
      }
      const value = Number(freq) || 0;
      if (value <= 0) {
        delete runtime.tones[pin];
        return;
      }
      runtime.tones[pin] = {
        freq: Math.min(8000, Math.max(20, value)),
        until: duration > 0 ? now + duration : 0,
      };
    },
    noTone(pin) {
      delete runtime.tones[pin];
    },
    servoAttach(pin) {
      if (!DIGITAL_PINS.includes(pin)) {
        warn({ code: 'bad-pin', pin });
        return;
      }
      runtime.servoAttached[pin] = true;
      if (runtime.servoAngles[pin] === undefined) runtime.servoAngles[pin] = 0;
    },
    servoWrite(pin, angle) {
      if (!runtime.servoAttached[pin]) {
        warn({ code: 'servo-no-attach' });
        return;
      }
      runtime.servoAngles[pin] = Math.min(180, Math.max(0, Number(angle) || 0));
    },
    serialWrite(text) {
      runtime.serial += String(text);
      if (runtime.serial.length > 5000) runtime.serial = runtime.serial.slice(-4400);
      runtime.serialVersion += 1;
    },
    warn,
  };
}

function channelDuty(runtime, pin) {
  if (runtime.modes[pin] !== PIN_OUTPUT) return 0;
  return runtime.outputs[pin] || 0;
}

function rgbHex(red, green, blue) {
  const byte = (value) => Math.min(255, Math.max(0, Math.round(value))).toString(16).padStart(2, '0');
  return `#${byte(red * 255)}${byte(green * 255)}${byte(blue * 255)}`;
}

/**
 * Turns raw pin/input state into per-part visual readings and warnings.
 * Slideshow/animations read these; they never mutate state.
 */
export function computeBoardReadings(parts, runtime, simTime) {
  const readings = {};
  const warnings = [];
  const warningKeys = new Set();
  for (const warning of runtime.warnings) warnings.push(warning);
  for (const warning of runtime.warnings) warningKeys.add(`${warning.code}:${warning.pin ?? ''}:${warning.partId ?? ''}`);

  const builtinDuty = channelDuty(runtime, BUILTIN_LED_PIN);
  const builtin = {
    level: builtinDuty / 255,
    lit: builtinDuty / 255 > 0.02,
  };

  for (const part of parts) {
    if (part.type === 'rgb') {
      const red = channelDuty(runtime, part.pins.r) / 255;
      const green = channelDuty(runtime, part.pins.g) / 255;
      const blue = channelDuty(runtime, part.pins.b) / 255;
      readings[part.id] = {
        red, green, blue,
        hex: rgbHex(red, green, blue),
        lit: Math.max(red, green, blue) > 0.01,
      };
      continue;
    }
    if (part.type === 'pot') {
      readings[part.id] = { value: analogValueForPart(part), position: part.position };
      continue;
    }
    if (part.type === 'ldr') {
      readings[part.id] = { value: analogValueForPart(part), light: part.light };
      continue;
    }
    if (part.type === 'temp') {
      const raw = analogValueForPart(part);
      readings[part.id] = { raw, voltage: 0.5 + 0.01 * part.celsius, celsius: part.celsius };
      continue;
    }
    if (part.type === 'button') {
      const pressed = Boolean(runtime.pressed[part.id]);
      readings[part.id] = { pressed };
      continue;
    }
    if (part.type === 'buzzer') {
      const tone = runtime.tones[part.pin];
      let active = false;
      let freq = 0;
      if (tone && (tone.until === 0 || tone.until > simTime)) {
        active = true;
        freq = tone.freq;
      } else if (channelDuty(runtime, part.pin) >= 128) {
        active = true;
        freq = 440;
      }
      readings[part.id] = { active, freq };
      continue;
    }
    if (part.type === 'servo') {
      const attached = Boolean(runtime.servoAttached[part.pin]);
      readings[part.id] = { attached, angle: attached ? runtime.servoAngles[part.pin] ?? 0 : null };
      continue;
    }
    if (part.type === 'motor') {
      const duty = channelDuty(runtime, part.pin);
      readings[part.id] = { duty, speed: duty / 255 };
      continue;
    }
    if (part.type === 'led') {
      const duty = channelDuty(runtime, part.pin);
      const volts = (duty / 255) * 5;
      const info = LED_COLORS[part.color] || LED_COLORS.red;
      const series = Number(part.resistor) > 0 ? Number(part.resistor) : 0;
      const current = volts > info.vf ? (volts - info.vf) / (series + 20) : 0;
      const brightness = Math.min(1, current / 0.02);
      const lit = current > 0.0005;
      readings[part.id] = { volts, current, brightness, lit, color: part.color, hex: info.hex };
      if (current > 0.025) addReadingWarning(warnings, warningKeys, { code: 'led-overcurrent', partId: part.id });
    }
  }
  return { readings, warnings, builtin };
}

/** Formats a runtime warning for display; BoardLab supplies t. */
export function warningParams(warning) {
  return { pin: pinLabel(warning.pin), id: warning.partId || '' };
}
