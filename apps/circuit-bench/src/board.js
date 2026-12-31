/**
 * Board Lab model: pins, parts, runtime state and board I/O.
 *
 * This module is DOM-free. It models a small board with the Arduino Uno pin layout: digital pins
 * D2–D13 (PWM on D3, D5, D6, D9, D10, D11), analog inputs A0–A5, a built-in LED on D13, and eight
 * workbench slots for interactive parts. D0 and D1 stay reserved for Serial.
 */
import { LED_COLORS } from './circuit.js';

export const BOARD_MAX_PARTS = 8;
export const BUILTIN_LED_PIN = 13;

export const DIGITAL_PINS = [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13];
export const PWM_PINS = [3, 5, 6, 9, 10, 11];
export const ANALOG_PINS = [14, 15, 16, 17, 18, 19];
export const PIN_INPUT = 0;
export const PIN_OUTPUT = 1;
export const PIN_INPUT_PULLUP = 2;
export const PIN_VALID = [...DIGITAL_PINS, ...ANALOG_PINS];

export const LED_RESISTORS = [220, 330, 1000, 0];
export const BUTTON_WIRINGS = ['gnd', '5v'];
export const PIXEL_COUNT = 8;
export const LCD_ADDRESS = 0x27;
const SERIAL_INPUT_LIMIT = 1000;

const digital = (...prefer) => ({ allowed: DIGITAL_PINS, prefer });
const pwm = (...prefer) => ({ allowed: PWM_PINS, prefer });
const analog = (...prefer) => ({ allowed: ANALOG_PINS, prefer });
const fixed = (pin) => ({ allowed: [pin], prefer: [pin] });

/** Every part's terminals. A single terminal is stored in part.pin, several in part.pins. */
const PART_TERMINALS = {
  led: { pin: digital(9, 8, 7, 6, 5, 4, 3, 2) },
  rgb: { r: pwm(9, 6, 5, 3), g: pwm(9, 6, 5, 3), b: pwm(9, 6, 5, 3) },
  button: { pin: digital(2, 3, 4) },
  pot: { pin: analog(14) },
  ldr: { pin: analog(15) },
  temp: { pin: analog(16) },
  sonar: { trig: digital(7, 12, 4), echo: digital(8, 11, 5) },
  dht: { pin: digital(4, 2, 7) },
  buzzer: { pin: digital(8, 7, 4) },
  servo: { pin: digital(9, 6, 5, 3) },
  motor: { pin: digital(6, 5, 3, 9) },
  pixels: { pin: digital(6, 5, 10) },
  lcd: { sda: fixed(18), scl: fixed(19) },
};
export const BOARD_PART_TYPES = Object.keys(PART_TERMINALS);

/** Adjustable inputs. The first one also follows a drag on the part's card. */
export const PART_INPUTS = {
  pot: [{ key: 'position', min: 0, max: 1, step: 0.001, initial: 0.5 }],
  ldr: [{ key: 'light', min: 0, max: 1, step: 0.001, initial: 0.5 }],
  temp: [{ key: 'celsius', min: -10, max: 50, step: 0.5, initial: 25 }],
  sonar: [{ key: 'distance', min: 2, max: 400, step: 1, initial: 50 }],
  dht: [
    { key: 'celsius', min: -40, max: 80, step: 0.5, initial: 24 },
    { key: 'humidity', min: 0, max: 100, step: 1, initial: 50 },
  ],
};

const ID_PREFIX = {
  led: 'led', rgb: 'rgb', button: 'btn', pot: 'pot', ldr: 'ldr', temp: 'tmp', sonar: 'son', dht: 'dht',
  buzzer: 'buz', servo: 'srv', motor: 'mot', pixels: 'pix', lcd: 'lcd',
};
const ANALOG_TYPES = ['pot', 'ldr', 'temp'];

export function pinLabel(pin) {
  if (DIGITAL_PINS.includes(pin)) return `D${pin}`;
  return ANALOG_PINS.includes(pin) ? `A${pin - 14}` : String(pin);
}

export function pinIsPwm(pin) {
  return PWM_PINS.includes(pin);
}

export function validBoardPin(pin) {
  return PIN_VALID.includes(pin);
}

export function isAnalogPart(type) {
  return ANALOG_TYPES.includes(type);
}

/** Limits an input to its range and step. Anything that is not a number becomes the initial value. */
export function inputValue(input, raw) {
  const value = raw === null || raw === undefined ? NaN : Number(raw);
  if (!Number.isFinite(value)) return input.initial;
  const stepped = Math.round((value - input.min) / input.step) * input.step + input.min;
  return Math.min(input.max, Math.max(input.min, Number(stepped.toFixed(3))));
}

export function clonePart(part) {
  if (!part) return part;
  return part.pins ? { ...part, pins: { ...part.pins } } : { ...part };
}

export function cloneParts(parts) {
  return parts.map(clonePart);
}

/** Pins used by a part, one entry per terminal. */
export function partPins(part) {
  return Object.keys(PART_TERMINALS[part.type]).map((terminal) => ({
    terminal,
    pin: part.pins ? part.pins[terminal] : part.pin,
  }));
}

export function usedPins(parts, excludePartId = null) {
  return new Set(parts.filter((part) => part.id !== excludePartId).flatMap((part) => partPins(part).map((entry) => entry.pin)));
}

/** Allowed pins for a terminal, minus pins already taken by other parts. */
export function freePins(parts, type, terminal = 'pin', excludePartId = null) {
  const used = usedPins(parts, excludePartId);
  return (PART_TERMINALS[type]?.[terminal]?.allowed || []).filter((pin) => !used.has(pin));
}

function nextPartId(type, parts) {
  const ids = new Set(parts.map((part) => part.id));
  let n = 1;
  while (ids.has(`${ID_PREFIX[type]}${n}`)) n += 1;
  return `${ID_PREFIX[type]}${n}`;
}

function setPins(part, pins) {
  if (PART_TERMINALS[part.type].pin) part.pin = pins.pin;
  else part.pins = pins;
}

/**
 * Creates a new part on free pins.
 * @returns {{ok: true, part: any} | {ok: false, error: 'unknown'|'full'|'no-pins'}}
 */
export function createPart(type, parts) {
  if (!BOARD_PART_TYPES.includes(type)) return { ok: false, error: 'unknown' };
  if (parts.length >= BOARD_MAX_PARTS) return { ok: false, error: 'full' };
  const used = usedPins(parts);
  const pins = {};
  for (const [terminal, { allowed, prefer }] of Object.entries(PART_TERMINALS[type])) {
    const pin = [...prefer, ...allowed].find((candidate) => !used.has(candidate));
    if (pin === undefined) return { ok: false, error: 'no-pins' };
    pins[terminal] = pin;
    used.add(pin);
  }
  const part = { id: nextPartId(type, parts), type };
  setPins(part, pins);
  if (type === 'led') Object.assign(part, { color: 'red', resistor: 220 });
  if (type === 'button') part.wiring = 'gnd';
  for (const input of PART_INPUTS[type] || []) part[input.key] = input.initial;
  return { ok: true, part };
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
    const { type } = item;
    const pins = {};
    for (const [terminal, { allowed }] of Object.entries(PART_TERMINALS[type])) {
      const pin = terminal === 'pin' ? item.pin : item.pins?.[terminal];
      if (allowed.includes(pin) && !used.has(pin) && !Object.values(pins).includes(pin)) pins[terminal] = pin;
    }
    if (Object.keys(pins).length !== Object.keys(PART_TERMINALS[type]).length) continue;
    let id = typeof item.id === 'string' && /^[A-Za-z][A-Za-z0-9_-]{0,15}$/.test(item.id) ? item.id : null;
    if (!id || seenIds.has(id)) id = nextPartId(type, parts);
    const clean = { id, type };
    setPins(clean, pins);
    if (type === 'led') {
      clean.color = Object.hasOwn(LED_COLORS, item.color) ? item.color : 'red';
      const resistor = Number(item.resistor);
      clean.resistor = Number.isFinite(resistor) && resistor >= 0 && resistor <= 1e6 ? resistor : 220;
    }
    if (type === 'button') clean.wiring = BUTTON_WIRINGS.includes(item.wiring) ? item.wiring : 'gnd';
    for (const input of PART_INPUTS[type] || []) clean[input.key] = inputValue(input, item[input.key]);
    Object.values(pins).forEach((pin) => used.add(pin));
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
    sonarTriggered: {},
    pixels: {},
    lcd: null,
    serial: '',
    serialInput: '',
    serialVersion: 0,
    warnings: [],
    warningKeys: new Set(),
    pressed: {},
  };
}

export function resetRuntime(runtime) {
  Object.assign(runtime, createRuntime(), { serialVersion: runtime.serialVersion + 1 });
}

/** Turns outputs and sounds off while keeping serial output and modes. */
export function silenceRuntime(runtime) {
  runtime.outputs = {};
  runtime.tones = {};
  runtime.pixels = {};
}

/** Text typed into the serial monitor. */
export function pushSerialInput(runtime, text) {
  runtime.serialInput = (runtime.serialInput + text).slice(0, SERIAL_INPUT_LIMIT);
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

/** What digitalRead() sees on a pin, and whether nothing drives it. */
export function digitalLevel(parts, runtime, pin) {
  const mode = runtime.modes[pin] ?? PIN_INPUT;
  if (mode === PIN_OUTPUT) return { level: (runtime.outputs[pin] || 0) >= 128 ? 1 : 0, floating: false };
  const button = parts.find((part) => part.type === 'button' && part.pin === pin);
  const pressed = Boolean(button && runtime.pressed[button.id]);
  if (button && button.wiring === '5v') return { level: pressed ? 1 : 0, floating: false };
  if (mode === PIN_INPUT_PULLUP) return { level: pressed ? 0 : 1, floating: false };
  if (pressed) return { level: 0, floating: false };
  const sensor = parts.find((part) => (isAnalogPart(part.type) || part.type === 'dht') && part.pin === pin);
  if (sensor) return { level: isAnalogPart(sensor.type) && analogValueForPart(sensor) < 512 ? 0 : 1, floating: false };
  const echo = parts.some((part) => part.type === 'sonar' && part.pins.echo === pin);
  return { level: 0, floating: !echo };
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
      // An HC-SR04 measures once after its trigger pin goes HIGH, then LOW.
      if (runtime.outputs[pin] && !level) runtime.sonarTriggered[pin] = true;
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
      const { level, floating } = digitalLevel(parts, runtime, pin);
      if (floating) warn({ code: 'floating-input', pin });
      return level;
    },
    readLevel: (pin) => digitalLevel(parts, runtime, pin).level,
    pulseIn(pin, level) {
      const sonar = parts.find((part) => part.type === 'sonar' && part.pins.echo === pin);
      if (!sonar) {
        warn({ code: 'no-echo', pin });
        return 0;
      }
      if (!level || !runtime.sonarTriggered[sonar.pins.trig]) return 0;
      runtime.sonarTriggered[sonar.pins.trig] = false;
      return Math.round((sonar.distance * 2) / 0.0343);
    },
    analogRead(channel) {
      const pin = channel >= 0 && channel < ANALOG_PINS.length ? ANALOG_PINS[channel] : channel;
      if (!ANALOG_PINS.includes(pin)) {
        warn({ code: 'not-analog', pin });
        return 0;
      }
      const sensor = parts.find((part) => isAnalogPart(part.type) && part.pin === pin);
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
      if (runtime.serial.length > 5000) {
        // Start at a whole line so the plotter never reads half a number.
        const recent = runtime.serial.slice(-4400);
        runtime.serial = recent.slice(recent.indexOf('\n') + 1);
      }
      runtime.serialVersion += 1;
    },
    serialInput: () => runtime.serialInput,
    serialTake(count) {
      runtime.serialInput = runtime.serialInput.slice(count);
    },
    dhtRead(pin) {
      const sensor = parts.find((part) => part.type === 'dht' && part.pin === pin);
      if (!sensor) warn({ code: 'no-dht', pin });
      return sensor || null;
    },
    pixelsShow(pin, colors) {
      if (!parts.some((part) => part.type === 'pixels' && part.pin === pin)) warn({ code: 'no-pixels', pin });
      runtime.pixels[pin] = colors;
    },
    lcdUpdate(address, screen) {
      if (!parts.some((part) => part.type === 'lcd')) warn({ code: 'no-lcd' });
      else if (address !== LCD_ADDRESS) warn({ code: 'lcd-address' });
      else runtime.lcd = screen;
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
    if (part.type === 'sonar') {
      readings[part.id] = { distance: part.distance };
      continue;
    }
    if (part.type === 'dht') {
      readings[part.id] = { celsius: part.celsius, humidity: part.humidity };
      continue;
    }
    if (part.type === 'pixels') {
      const shown = runtime.pixels[part.pin] || [];
      const colors = Array.from({ length: PIXEL_COUNT }, (_, i) => `#${(shown[i] || 0).toString(16).padStart(6, '0')}`);
      readings[part.id] = { colors, count: colors.filter((color) => color !== '#000000').length };
      continue;
    }
    if (part.type === 'lcd') {
      readings[part.id] = runtime.lcd || { lines: [' '.repeat(16), ' '.repeat(16)], backlight: false };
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
