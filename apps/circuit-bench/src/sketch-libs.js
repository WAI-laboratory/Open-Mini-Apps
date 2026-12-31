/**
 * Serial and the Arduino libraries the board can simulate. These are original models of each
 * library's public methods; hardware effects go through the io callbacks from board.js.
 */
import { CharValue, FloatValue, SketchRuntimeError, coerce, formatWith, isText, toInt, toNumber, toText, truthy } from './sketch-values.js';

export const LIBRARY_TYPES = ['Servo', 'DHT', 'Adafruit_NeoPixel', 'LiquidCrystal_I2C', 'Stepper'];

export const LIBRARY_CONSTANTS = {
  DHT11: 11, DHT22: 22, AM2302: 22,
  NEO_GRB: 82, NEO_RGB: 6, NEO_GRBW: 210, NEO_KHZ800: 0, NEO_KHZ400: 256,
  MSBFIRST: 1, LSBFIRST: 0,
};

const byte = (value) => coerce('byte', value);
const float = (n) => new FloatValue(n);
const printed = (args) => (args.length > 1 ? formatWith(args[0], toInt(args[1])) : toText(args[0] ?? ''));
const written = (value) => (isText(value) ? toText(value) : toText(new CharValue(byte(value))));

/** Methods are [minimum argument count, function]. */
export function createSerial(io) {
  const peek = () => (io.serialInput() ? io.serialInput().charCodeAt(0) : -1);
  const take = (count) => {
    const text = io.serialInput().slice(0, count);
    io.serialTake(count);
    return text;
  };
  const parse = (pattern) => {
    const match = pattern.exec(io.serialInput());
    if (!match) {
      take(Infinity);
      return 0;
    }
    take(match.index + match[0].length);
    return Number(match[0]);
  };
  return {
    name: 'Serial',
    methods: {
      begin: [0, () => 0],
      end: [0, () => 0],
      flush: [0, () => 0],
      setTimeout: [1, () => 0],
      print: [0, (args) => { io.serialWrite(printed(args)); return 0; }],
      println: [0, (args) => { io.serialWrite(`${printed(args)}\n`); return 0; }],
      write: [1, (args) => { io.serialWrite(written(args[0])); return 1; }],
      available: [0, () => io.serialInput().length],
      peek: [0, peek],
      read: [0, () => {
        const code = peek();
        take(1);
        return code;
      }],
      readString: [0, () => take(Infinity)],
      readStringUntil: [1, (args) => {
        const end = io.serialInput().indexOf(written(args[0]));
        if (end < 0) return take(Infinity);
        const text = take(end);
        take(1);
        return text;
      }],
      parseInt: [0, () => parse(/-?\d+/)],
      parseFloat: [0, () => float(parse(/-?\d*\.?\d+/))],
    },
  };
}

function servo(args, io) {
  let pin = null;
  let angle = 0;
  const write = (degrees) => {
    if (pin === null) {
      io.warn({ code: 'servo-no-attach' });
      return 0;
    }
    angle = Math.min(180, Math.max(0, degrees));
    io.servoWrite(pin, angle);
    return 0;
  };
  // The library reads values of 544 and up as microseconds.
  const fromMicros = (us) => Math.round(((us - 544) * 180) / (2400 - 544));
  return {
    attach: [1, (values) => {
      pin = toInt(values[0]);
      io.servoAttach(pin);
      return 0;
    }],
    detach: [0, () => { pin = null; return 0; }],
    attached: [0, () => (pin === null ? 0 : 1)],
    write: [1, (values) => {
      const value = toInt(values[0]);
      return write(value >= 544 ? fromMicros(value) : value);
    }],
    writeMicroseconds: [1, (values) => write(fromMicros(toInt(values[0])))],
    read: [0, () => angle],
  };
}

function dht(args, io) {
  const pin = toInt(args[0]);
  return {
    begin: [0, () => 0],
    readTemperature: [0, (values) => {
      const reading = io.dhtRead(pin);
      if (!reading) return float(NaN);
      return float(values.length && truthy(values[0]) ? reading.celsius * 1.8 + 32 : reading.celsius);
    }],
    readHumidity: [0, () => {
      const reading = io.dhtRead(pin);
      return float(reading ? reading.humidity : NaN);
    }],
  };
}

function neoPixel(args, io) {
  const count = Math.min(256, Math.max(0, toInt(args[0])));
  const pin = toInt(args[1]);
  let colors = Array(count).fill(0);
  let brightness = 255;
  const pack = (r, g, b) => byte(r) * 65536 + byte(g) * 256 + byte(b);
  const put = (index, color) => {
    if (index >= 0 && index < count) colors[index] = color;
  };
  return {
    begin: [0, () => 0],
    show: [0, () => {
      const dim = (channel) => Math.floor((channel * brightness) / 255);
      io.pixelsShow(pin, colors.map((c) => pack(dim((c >> 16) & 255), dim((c >> 8) & 255), dim(c & 255))));
      return 0;
    }],
    setPixelColor: [2, (values) => {
      put(toInt(values[0]), values.length >= 4 ? pack(values[1], values[2], values[3]) : toInt(values[1]) % 16777216);
      return 0;
    }],
    getPixelColor: [1, (values) => colors[toInt(values[0])] ?? 0],
    Color: [3, (values) => pack(values[0], values[1], values[2])],
    setBrightness: [1, (values) => { brightness = byte(values[0]); return 0; }],
    clear: [0, () => { colors = Array(count).fill(0); return 0; }],
    fill: [0, (values) => {
      const first = toInt(values[1] ?? 0);
      const length = toInt(values[2] ?? 0) || count;
      for (let i = first; i < Math.min(count, first + length); i += 1) put(i, toInt(values[0] ?? 0));
      return 0;
    }],
    numPixels: [0, () => count],
  };
}

function lcd(args, io) {
  const address = toInt(args[0]);
  const columns = 16;
  let rows = [' '.repeat(columns), ' '.repeat(columns)];
  let backlight = false;
  let column = 0;
  let row = 0;
  const update = () => {
    io.lcdUpdate(address, { lines: [...rows], backlight });
    return 0;
  };
  const home = () => {
    column = 0;
    row = 0;
  };
  const clear = () => {
    rows = rows.map(() => ' '.repeat(columns));
    home();
    return update();
  };
  const put = (text) => {
    for (const character of text) {
      if (column >= 0 && column < columns) rows[row] = rows[row].slice(0, column) + character + rows[row].slice(column + 1);
      column += 1;
    }
    return update();
  };
  const light = (on) => () => {
    backlight = on;
    return update();
  };
  return {
    init: [0, clear],
    begin: [0, clear],
    clear: [0, clear],
    home: [0, () => { home(); return 0; }],
    backlight: [0, light(true)],
    noBacklight: [0, light(false)],
    setCursor: [2, (values) => {
      column = toInt(values[0]);
      row = Math.min(1, Math.max(0, toInt(values[1])));
      return 0;
    }],
    print: [1, (values) => put(printed(values))],
    write: [1, (values) => put(written(values[0]))],
  };
}

function stepper(args, io, line) {
  const stepsPerRev = Math.max(1, toInt(args[0]));
  const pins = args.slice(1).map((value) => toInt(value));
  if (pins.length < 4) {
    throw new SketchRuntimeError('Stepper needs 4 control pins: Stepper(steps, in1, in2, in3, in4).', line);
  }
  const [in1, in2, in3, in4] = pins;
  let speed = 60;
  io.stepperSetup({ in1, in2, in3, in4 }, stepsPerRev);
  return {
    setSpeed: [1, (values) => { speed = toNumber(values[0]); return 0; }],
    step: [1, (values) => {
      io.stepperStep(in1, toInt(values[0]));
      return 0;
    }],
    speed: [0, () => speed],
  };
}

const FACTORIES = {
  Servo: [0, servo],
  DHT: [2, dht],
  Adafruit_NeoPixel: [2, neoPixel],
  LiquidCrystal_I2C: [3, lcd],
  Stepper: [1, stepper],
};

export function createLibraryObject(type, args, io, line) {
  const [count, factory] = FACTORIES[type];
  if (args.length < count) throw new SketchRuntimeError(`${type} needs ${count} values when you create it.`, line);
  return { name: type, methods: factory(args, io, line) };
}

export const WIRE = { name: 'Wire', methods: { begin: [0, () => 0], setClock: [1, () => 0] } };

export function callMethod(object, method, args, line) {
  const entry = Object.hasOwn(object.methods, method) ? object.methods[method] : null;
  if (!entry) throw new SketchRuntimeError(`${object.name}.${method}() is not supported in this simulator.`, line);
  if (args.length < entry[0]) throw new SketchRuntimeError(`${method}() needs ${entry[0]} argument${entry[0] === 1 ? '' : 's'}.`, line);
  return entry[1](args);
}

/** String methods. Returns { result } or { result, next } when the method changes the variable. */
export function callStringMethod(text, method, args, line) {
  const need = (count) => {
    if (args.length < count) throw new SketchRuntimeError(`${method}() needs ${count} argument${count === 1 ? '' : 's'}.`, line);
  };
  switch (method) {
    case 'length': return { result: text.length };
    case 'charAt': need(1); return { result: new CharValue(text.charCodeAt(toInt(args[0])) || 0) };
    case 'indexOf': need(1); return { result: text.indexOf(toText(args[0]), toInt(args[1] ?? 0)) };
    case 'lastIndexOf': need(1); return { result: text.lastIndexOf(toText(args[0])) };
    case 'substring': need(1); return { result: text.substring(toInt(args[0]), args.length > 1 ? toInt(args[1]) : undefined) };
    case 'toInt': return { result: coerce('long', parseInt(text, 10) || 0) };
    case 'toFloat': return { result: float(parseFloat(text) || 0) };
    case 'equals': need(1); return { result: text === toText(args[0]) ? 1 : 0 };
    case 'equalsIgnoreCase': need(1); return { result: text.toLowerCase() === toText(args[0]).toLowerCase() ? 1 : 0 };
    case 'startsWith': need(1); return { result: text.startsWith(toText(args[0])) ? 1 : 0 };
    case 'endsWith': need(1); return { result: text.endsWith(toText(args[0])) ? 1 : 0 };
    case 'c_str': return { result: text };
    case 'trim': return { result: 0, next: text.trim() };
    case 'toLowerCase': return { result: 0, next: text.toLowerCase() };
    case 'toUpperCase': return { result: 0, next: text.toUpperCase() };
    case 'replace': need(2); return { result: 0, next: toText(args[0]) ? text.replaceAll(toText(args[0]), () => toText(args[1])) : text };
    case 'concat': need(1); return { result: 1, next: text + toText(args[0]) };
    default: throw new SketchRuntimeError(`String.${method}() is not supported in this simulator.`, line);
  }
}

