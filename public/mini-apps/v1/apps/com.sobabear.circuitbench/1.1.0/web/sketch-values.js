/**
 * Sketch values. Integers are plain numbers and String/const char* are JavaScript strings; floats,
 * chars and arrays are wrapped so that 7 / 2, 7 / 2.0 and 'a' + 1 behave as they do on an Uno.
 */
export class SketchError extends Error {
  constructor(message, line = 1) {
    super(message);
    this.name = 'SketchError';
    this.line = line;
  }
}

export class SketchRuntimeError extends Error {
  constructor(message, line = 1) {
    super(message);
    this.name = 'SketchRuntimeError';
    this.line = line;
  }
}

export class FloatValue {
  constructor(n) {
    this.n = n;
  }
}

export class CharValue {
  constructor(n) {
    this.n = n;
  }
}

export class ArrayValue {
  constructor(type, items) {
    this.type = type;
    this.items = items;
  }
}

export const TYPE_SIZES = {
  bool: 1, char: 1, byte: 1, int8: 1, int: 2, uint: 2, long: 4, ulong: 4, float: 4, cstr: 2, String: 6,
};

export function toNumber(value) {
  if (typeof value === 'number') return value;
  if (value instanceof FloatValue || value instanceof CharValue) return value.n;
  if (typeof value === 'string') return Number(value) || 0;
  return value ? 1 : 0;
}

export const toInt = (value) => {
  const n = Math.trunc(toNumber(value));
  return Number.isFinite(n) ? n : 0;
};

export function truthy(value) {
  if (typeof value === 'number') return value !== 0;
  if (value instanceof FloatValue || value instanceof CharValue) return value.n !== 0;
  if (typeof value === 'string') return value.length > 0;
  return Boolean(value);
}

export const isText = (value) => typeof value === 'string' || (value instanceof ArrayValue && value.type === 'char');

export function toText(value) {
  if (typeof value === 'string') return value;
  if (typeof value === 'number') return String(value);
  if (value instanceof FloatValue) return formatFloat(value.n, 2);
  if (value instanceof CharValue) return String.fromCharCode(value.n & 255);
  if (value instanceof ArrayValue && value.type === 'char') {
    const end = value.items.findIndex((item) => item.n === 0);
    return value.items.slice(0, end < 0 ? undefined : end).map(toText).join('');
  }
  return '';
}

function formatFloat(n, digits) {
  if (Number.isNaN(n)) return 'nan';
  if (!Number.isFinite(n)) return n < 0 ? '-inf' : 'inf';
  return n.toFixed(Math.min(20, Math.max(0, digits)));
}

/** print(value, format): decimal places for floats, base for integers. */
export function formatWith(value, format) {
  if (value instanceof FloatValue) return formatFloat(value.n, format);
  if (typeof value !== 'number') return toText(value);
  if (format === 10 || format < 2 || format > 36) return String(value);
  return (value >>> 0).toString(format).toUpperCase();
}

const wrap = (n, size) => ((n % size) + size) % size;
const signed = (n, size) => wrap(n + size / 2, size) - size / 2;

/** Converts a value the way storing it in a variable of this type does. */
export function coerce(type, value) {
  switch (type) {
    case 'int': return signed(toInt(value), 65536);
    case 'uint': return wrap(toInt(value), 65536);
    case 'long': return signed(toInt(value), 4294967296);
    case 'ulong': return wrap(toInt(value), 4294967296);
    case 'byte': return wrap(toInt(value), 256);
    case 'int8': return signed(toInt(value), 256);
    case 'char': return new CharValue(signed(toInt(value), 256));
    case 'bool': return truthy(value) ? 1 : 0;
    case 'float': return value instanceof FloatValue ? value : new FloatValue(toNumber(value));
    case 'String': return toText(value);
    case 'cstr': return isText(value) ? value : '';
    default: return value;
  }
}

export function defaultValue(type) {
  return type === 'String' || type === 'cstr' ? '' : coerce(type, 0);
}
