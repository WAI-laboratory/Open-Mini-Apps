/**
 * Board Lab model: pins, parts, runtime state and board I/O.
 *
 * This module is DOM-free. It models a small board with the Arduino Uno pin layout: digital pins
 * D2–D13 (PWM on D3, D5, D6, D9, D10, D11), analog inputs A0–A5, a built-in LED on D13, and eight
 * workbench slots for interactive parts. D0 and D1 stay reserved for Serial.
 */
import { LED_COLORS } from './circuit.js';
import { CUSTOM_BEHAVIORS, cleanCustomName, customBehavior, customColor, validCustomId } from './custom-parts.js';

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
  relay: { pin: digital(7, 8, 4, 2, 3, 5, 6, 10, 11, 12, 13, 9) },
  switch: { pin: digital(2, 3, 4, 7, 8, 12, 13, 5, 6, 9, 10, 11) },
  pir: { pin: digital(2, 3, 4, 7, 8, 12, 13, 5, 6, 9, 10, 11) },
  soil: { pin: analog(14, 15, 16, 17, 18, 19) },
  gas: { pin: analog(15, 14, 16, 17, 18, 19) },
  flame: { pin: analog(16, 14, 15, 17, 18, 19) },
  force: { pin: analog(17, 14, 15, 16, 18, 19) },
  seg7: {
    data: digital(4, 5, 6, 7, 8, 2, 3, 9, 10, 11, 12, 13),
    clock: digital(4, 5, 6, 7, 8, 2, 3, 9, 10, 11, 12, 13),
    latch: digital(4, 5, 6, 7, 8, 2, 3, 9, 10, 11, 12, 13),
  },
  stepper: {
    in1: digital(8, 7, 4, 5, 6, 9, 10, 11, 3, 2, 12, 13),
    in2: digital(8, 7, 4, 5, 6, 9, 10, 11, 3, 2, 12, 13),
    in3: digital(8, 7, 4, 5, 6, 9, 10, 11, 3, 2, 12, 13),
    in4: digital(8, 7, 4, 5, 6, 9, 10, 11, 3, 2, 12, 13),
  },
};
export const BOARD_PART_TYPES = Object.keys(PART_TERMINALS);

/** Pin pools for one-pin custom parts, chosen by behavior. */
const CUSTOM_TERMINALS = {
  button: { pin: digital(2, 3, 4, 7, 8, 12, 13, 5, 6, 9, 10, 11) },
  switch: { pin: digital(2, 3, 4, 7, 8, 12, 13, 5, 6, 9, 10, 11) },
  analog: { pin: analog(14, 15, 16, 17, 18, 19) },
  lamp: { pin: digital(9, 8, 7, 6, 5, 3, 4, 2, 10, 11, 12, 13) },
  relay: { pin: digital(7, 8, 4, 2, 3, 5, 6, 10, 11, 12, 13, 9) },
  motor: { pin: pwm(6, 5, 3, 9, 10, 11) },
  buzzer: { pin: digital(8, 7, 4, 2, 3, 5, 6, 9, 10, 11, 12, 13) },
  servo: { pin: digital(9, 6, 5, 3, 10, 11, 4, 7, 8, 2, 12, 13) },
};
const CUSTOM_ANALOG_INPUT = { key: 'value', min: 0, max: 1, step: 0.001, initial: 0.5 };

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
  soil: [{ key: 'moisture', min: 0, max: 1, step: 0.001, initial: 0.4 }],
  gas: [{ key: 'gas', min: 0, max: 1, step: 0.001, initial: 0.1 }],
  flame: [{ key: 'flame', min: 0, max: 1, step: 0.001, initial: 0.1 }],
  force: [{ key: 'force', min: 0, max: 1, step: 0.001, initial: 0.2 }],
};

const ID_PREFIX = {
  led: 'led', rgb: 'rgb', button: 'btn', pot: 'pot', ldr: 'ldr', temp: 'tmp', sonar: 'son', dht: 'dht',
  buzzer: 'buz', servo: 'srv', motor: 'mot', pixels: 'pix', lcd: 'lcd', relay: 'rly', switch: 'sw',
  pir: 'pir', soil: 'soil', gas: 'gas', flame: 'flm', force: 'frc', seg7: 'seg', stepper: 'stp', custom: 'my',
};
const ANALOG_TYPES = ['pot', 'ldr', 'temp', 'soil', 'gas', 'flame', 'force'];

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

/** True for built-in analog sensors and custom analog-sensor parts. */
export function isAnalogSensorPart(part) {
  if (!part) return false;
  return part.type === 'custom' ? part.behavior === 'analog' : ANALOG_TYPES.includes(part.type);
}

/** Adjustable inputs for a part instance, including the custom analog slider. */
export function partInputs(part) {
  if (!part) return [];
  if (part.type === 'custom') return part.behavior === 'analog' ? [CUSTOM_ANALOG_INPUT] : [];
  return PART_INPUTS[part.type] || [];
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
  if (!part) return [];
  if (part.type === 'custom') return [{ terminal: 'pin', pin: part.pin }];
  const terminals = PART_TERMINALS[part.type];
  if (!terminals) return [];
  return Object.keys(terminals).map((terminal) => ({
    terminal,
    pin: part.pins ? part.pins[terminal] : part.pin,
  }));
}

export function usedPins(parts, excludePartId = null) {
  return new Set(parts.filter((part) => part.id !== excludePartId).flatMap((part) => partPins(part).map((entry) => entry.pin)));
}

/** Allowed pins for a terminal, minus pins already taken by other parts. */
export function freePins(parts, type, terminal = 'pin', excludePartId = null, behavior = null) {
  const used = usedPins(parts, excludePartId);
  const spec = type === 'custom'
    ? CUSTOM_TERMINALS[customBehavior(behavior)]?.[terminal]
    : PART_TERMINALS[type]?.[terminal];
  return (spec?.allowed || []).filter((pin) => !used.has(pin));
}

function nextPartId(type, parts) {
  const prefix = ID_PREFIX[type] || 'part';
  const ids = new Set(parts.map((part) => part.id));
  let n = 1;
  while (ids.has(`${prefix}${n}`)) n += 1;
  return `${prefix}${n}`;
}

function setPins(part, pins) {
  const terminals = part.type === 'custom' ? { pin: true } : PART_TERMINALS[part.type];
  if (!terminals || terminals.pin) part.pin = pins.pin;
  else part.pins = pins;
}

function createCustomPart(customDef, parts) {
  const behavior = customBehavior(customDef && customDef.behavior);
  if (!behavior) return { ok: false, error: 'unknown' };
  const used = usedPins(parts);
  const spec = CUSTOM_TERMINALS[behavior].pin;
  const pin = [...spec.prefer, ...spec.allowed].find((candidate) => !used.has(candidate));
  if (pin === undefined) return { ok: false, error: 'no-pins' };
  const part = {
    id: nextPartId('custom', parts),
    type: 'custom',
    pin,
    name: cleanCustomName(customDef.name) || 'Custom part',
    behavior,
    color: customColor(customDef.color, behavior),
  };
  if (validCustomId(customDef.id)) part.customId = customDef.id;
  if (behavior === 'button' || behavior === 'switch') part.wiring = 'gnd';
  if (behavior === 'analog') part.value = CUSTOM_ANALOG_INPUT.initial;
  return { ok: true, part };
}

/**
 * Creates a new part on free pins.
 * @param {string} type Built-in type, or 'custom' with a definition as the third argument.
 * @returns {{ok: true, part: any} | {ok: false, error: 'unknown'|'full'|'no-pins'}}
 */
export function createPart(type, parts, customDef = null) {
  if (type !== 'custom' && !BOARD_PART_TYPES.includes(type)) return { ok: false, error: 'unknown' };
  if (parts.length >= BOARD_MAX_PARTS) return { ok: false, error: 'full' };
  if (type === 'custom') return createCustomPart(customDef, parts);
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
  if (type === 'button' || type === 'switch') part.wiring = 'gnd';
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
    if (!item || typeof item !== 'object') continue;
    if (parts.length >= BOARD_MAX_PARTS) break;
    if (item.type === 'custom') {
      const behavior = customBehavior(item.behavior);
      if (!behavior) continue;
      const allowed = CUSTOM_TERMINALS[behavior].pin.allowed;
      if (!allowed.includes(item.pin) || used.has(item.pin)) continue;
      let id = typeof item.id === 'string' && /^[A-Za-z][A-Za-z0-9_-]{0,15}$/.test(item.id) ? item.id : null;
      if (!id || seenIds.has(id)) id = nextPartId('custom', parts);
      const clean = {
        id,
        type: 'custom',
        pin: item.pin,
        name: cleanCustomName(item.name) || 'Custom part',
        behavior,
        color: customColor(item.color, behavior),
      };
      if (validCustomId(item.customId)) clean.customId = item.customId;
      if (behavior === 'button' || behavior === 'switch') clean.wiring = BUTTON_WIRINGS.includes(item.wiring) ? item.wiring : 'gnd';
      if (behavior === 'analog') clean.value = inputValue(CUSTOM_ANALOG_INPUT, item.value);
      used.add(item.pin);
      seenIds.add(id);
      parts.push(clean);
      continue;
    }
    if (!BOARD_PART_TYPES.includes(item.type)) continue;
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
    if (type === 'button' || type === 'switch') clean.wiring = BUTTON_WIRINGS.includes(item.wiring) ? item.wiring : 'gnd';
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
    seg7: {},
    shiftOut: {},
    steppers: {},
    stepperAngles: {},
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
  runtime.seg7 = {};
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
  const button = parts.find((part) => (
    part.type === 'button'
    || part.type === 'switch'
    || (part.type === 'custom' && (part.behavior === 'button' || part.behavior === 'switch'))
  ) && part.pin === pin);
  const pressed = Boolean(button && runtime.pressed[button.id]);
  if (button && button.wiring === '5v') return { level: pressed ? 1 : 0, floating: false };
  if (mode === PIN_INPUT_PULLUP) return { level: pressed ? 0 : 1, floating: false };
  if (pressed) return { level: 0, floating: false };
  const pir = parts.find((part) => part.type === 'pir' && part.pin === pin);
  if (pir) return { level: runtime.pressed[pir.id] ? 1 : 0, floating: false };
  const sensor = parts.find((part) => (isAnalogSensorPart(part) || part.type === 'dht') && part.pin === pin);
  if (sensor) return { level: isAnalogSensorPart(sensor) && analogValueForPart(sensor) < 512 ? 0 : 1, floating: false };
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
  if (part.type === 'soil') return Math.round(Math.min(1, Math.max(0, part.moisture)) * 1023);
  if (part.type === 'gas') return Math.round(Math.min(1, Math.max(0, part.gas)) * 1023);
  if (part.type === 'flame') return Math.round(Math.min(1, Math.max(0, part.flame)) * 1023);
  if (part.type === 'force') return Math.round(Math.min(1, Math.max(0, part.force)) * 1023);
  if (part.type === 'custom' && part.behavior === 'analog') return Math.round(Math.min(1, Math.max(0, part.value)) * 1023);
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
  const writePin = (pin, level) => {
    if (!outputAllowed(pin)) return;
    const high = Boolean(level);
    const previous = runtime.outputs[pin] || 0;
    // An HC-SR04 measures once after its trigger pin goes HIGH, then LOW.
    if (previous && !high) runtime.sonarTriggered[pin] = true;
    // The 74HC595 copies its shift register to the outputs on a rising latch pin.
    if (!previous && high) {
      const display = parts.find((part) => part.type === 'seg7' && part.pins.latch === pin);
      if (display) runtime.seg7[display.id] = runtime.shiftOut[`${display.pins.data}:${display.pins.clock}`] ?? 0;
    }
    runtime.outputs[pin] = high ? 255 : 0;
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
      writePin(pin, level);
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
      const sensor = parts.find((part) => isAnalogSensorPart(part) && part.pin === pin);
      if (!sensor) {
        warn({ code: 'no-sensor', pin });
        return 0;
      }
      return analogValueForPart(sensor);
    },
    shiftOut(dataPin, clockPin, bitOrder, value) {
      const bits = Math.min(255, Math.max(0, Math.round(Number(value) || 0)));
      for (let i = 0; i < 8; i += 1) {
        const bit = bitOrder === 0 ? (bits >> i) & 1 : (bits >> (7 - i)) & 1;
        writePin(dataPin, bit);
        writePin(clockPin, 1);
        writePin(clockPin, 0);
      }
      let latched = bits;
      if (bitOrder === 0) {
        // LSBFIRST puts the first bit in Q7, so Q0..Q7 see the reversed byte.
        latched = 0;
        for (let i = 0; i < 8; i += 1) latched = (latched << 1) | ((bits >> i) & 1);
      }
      runtime.shiftOut[`${dataPin}:${clockPin}`] = latched;
    },
    stepperSetup(pins, stepsPerRev) {
      if (!pins || !DIGITAL_PINS.includes(pins.in1)) return;
      for (const pin of [pins.in1, pins.in2, pins.in3, pins.in4]) {
        if (DIGITAL_PINS.includes(pin) && runtime.modes[pin] === undefined) runtime.modes[pin] = PIN_OUTPUT;
      }
      runtime.steppers[pins.in1] = { stepsPerRev: stepsPerRev > 0 ? stepsPerRev : 2048 };
      if (runtime.stepperAngles[pins.in1] === undefined) runtime.stepperAngles[pins.in1] = 0;
    },
    stepperStep(firstPin, steps) {
      const info = runtime.steppers[firstPin];
      if (!info) return;
      runtime.stepperAngles[firstPin] = (runtime.stepperAngles[firstPin] ?? 0) + (Number(steps) || 0) * (360 / info.stepsPerRev);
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

function toneReading(runtime, pin, simTime) {
  const tone = runtime.tones[pin];
  if (tone && (tone.until === 0 || tone.until > simTime)) return { active: true, freq: tone.freq };
  if (channelDuty(runtime, pin) >= 128) return { active: true, freq: 440 };
  return { active: false, freq: 0 };
}

function customReading(part, runtime, simTime) {
  const duty = channelDuty(runtime, part.pin);
  if (part.behavior === 'button') return { pressed: Boolean(runtime.pressed[part.id]) };
  if (part.behavior === 'switch') return { on: Boolean(runtime.pressed[part.id]) };
  if (part.behavior === 'analog') return { value: analogValueForPart(part), fraction: part.value };
  if (part.behavior === 'lamp') {
    const brightness = duty / 255;
    const info = LED_COLORS[part.color] || LED_COLORS.red;
    return { duty, brightness, lit: brightness > 0.02, color: part.color, hex: info.hex };
  }
  if (part.behavior === 'relay') return { on: duty >= 128, duty };
  if (part.behavior === 'motor') return { duty, speed: duty / 255 };
  if (part.behavior === 'buzzer') return toneReading(runtime, part.pin, simTime);
  if (part.behavior === 'servo') {
    const attached = Boolean(runtime.servoAttached[part.pin]);
    return { attached, angle: attached ? runtime.servoAngles[part.pin] ?? 0 : null };
  }
  return null;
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
    if (part.type === 'custom') {
      const reading = customReading(part, runtime, simTime);
      if (reading) readings[part.id] = reading;
      continue;
    }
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
    if (['soil', 'gas', 'flame', 'force'].includes(part.type)) {
      const [input] = PART_INPUTS[part.type];
      readings[part.id] = { value: analogValueForPart(part), fraction: part[input.key] };
      continue;
    }
    if (part.type === 'seg7') {
      const value = runtime.seg7[part.id];
      readings[part.id] = { value: value === undefined ? null : value, lit: value !== undefined && value !== 0 };
      continue;
    }
    if (part.type === 'stepper') {
      const key = part.pins.in1;
      const attached = Boolean(runtime.steppers[key]);
      const angle = runtime.stepperAngles[key] ?? 0;
      readings[part.id] = { attached, angle: ((angle % 360) + 360) % 360 };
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
    if (part.type === 'switch') {
      readings[part.id] = { on: Boolean(runtime.pressed[part.id]) };
      continue;
    }
    if (part.type === 'pir') {
      readings[part.id] = { motion: Boolean(runtime.pressed[part.id]) };
      continue;
    }
    if (part.type === 'relay') {
      const duty = channelDuty(runtime, part.pin);
      readings[part.id] = { on: duty >= 128, duty };
      continue;
    }
    if (part.type === 'buzzer') {
      readings[part.id] = toneReading(runtime, part.pin, simTime);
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
