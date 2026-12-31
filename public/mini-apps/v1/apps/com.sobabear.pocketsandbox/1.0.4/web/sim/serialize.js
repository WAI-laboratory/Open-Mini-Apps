/**
 * Pocket Sandbox — world serialization.
 *
 * A world travels as ordinary JSON with compact typed-array payloads. Small or
 * repetitive arrays use run-length pairs; busy arrays use base64 bytes.
 * Temperature is always 16-bit little-endian and materials are validated on
 * the way in, so a hand-edited file cannot make the simulation read past the
 * end of a typed array.
 */

import { MATERIAL_COUNT, MATERIALS } from './materials.js';
import { clampTemperature, createWorld, freshEvents } from './world.js';

export const WORLD_FORMAT = 'pocket-sandbox-world';
export const WORLD_VERSION = 1;
export const MAX_IMPORT_BYTES = 6 * 1024 * 1024;
const MIN_SIDE = 8;
const MAX_SIDE = 512;
const MAX_CELLS = 120_000;

const BASE64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const BASE64_VALUE = (() => {
  const values = new Int16Array(128).fill(-1);
  for (let i = 0; i < BASE64.length; i += 1) values[BASE64.charCodeAt(i)] = i;
  return values;
})();

export function bytesToBase64(bytes) {
  let out = '';
  const length = bytes.length;
  let i = 0;
  for (; i + 2 < length; i += 3) {
    const n = (bytes[i] << 16) | (bytes[i + 1] << 8) | bytes[i + 2];
    out += BASE64[(n >> 18) & 63] + BASE64[(n >> 12) & 63] + BASE64[(n >> 6) & 63] + BASE64[n & 63];
  }
  if (i < length) {
    const b1 = bytes[i];
    const b2 = i + 1 < length ? bytes[i + 1] : 0;
    const n = (b1 << 16) | (b2 << 8);
    out += BASE64[(n >> 18) & 63] + BASE64[(n >> 12) & 63] + (i + 1 < length ? BASE64[(n >> 6) & 63] : '=') + '=';
  }
  return out;
}

export function base64ToBytes(text) {
  const value = String(text || '');
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(value)) throw new Error('Invalid base64 data.');
  const clean = value.replace(/=+$/, '');
  if (clean.length % 4 === 1) throw new Error('Invalid base64 length.');
  const out = new Uint8Array(Math.floor((clean.length * 3) / 4));
  let p = 0;
  for (let i = 0; i < clean.length; i += 4) {
    const a = BASE64_VALUE[clean.charCodeAt(i)];
    const b = BASE64_VALUE[clean.charCodeAt(i + 1)];
    const c = i + 2 < clean.length ? BASE64_VALUE[clean.charCodeAt(i + 2)] : 0;
    const d = i + 3 < clean.length ? BASE64_VALUE[clean.charCodeAt(i + 3)] : 0;
    if (a < 0 || b < 0 || c < 0 || d < 0) throw new Error('Invalid base64 data.');
    out[p] = (a << 2) | (b >> 4);
    p += 1;
    if (i + 2 < clean.length) {
      out[p] = ((b & 15) << 4) | (c >> 2);
      p += 1;
    }
    if (i + 3 < clean.length) {
      out[p] = ((c & 3) << 6) | d;
      p += 1;
    }
  }
  return out.subarray(0, p);
}

/** Flat [value, count, value, count…] pairs; cheap to JSON-encode. */
export function encodeRle(array) {
  if (!array || array.length === 0) return [];
  const runs = [];
  let value = array[0];
  let count = 1;
  for (let i = 1; i < array.length; i += 1) {
    if (array[i] === value && count < 0x7fffffff) {
      count += 1;
    } else {
      runs.push(value, count);
      value = array[i];
      count = 1;
    }
  }
  runs.push(value, count);
  return runs;
}

export function decodeRle(runs, length, ArrayType = Uint8Array) {
  if (!Array.isArray(runs) || runs.length % 2 !== 0) throw new Error('Invalid run-length data.');
  const out = new ArrayType(length);
  let at = 0;
  for (let i = 0; i < runs.length; i += 2) {
    const value = runs[i];
    const count = runs[i + 1];
    if (!Number.isInteger(value) || !Number.isInteger(count) || count < 1) {
      throw new Error('Invalid run-length entry.');
    }
    if (at + count > length) throw new Error('Run-length data is longer than the world.');
    out.fill(value, at, at + count);
    at += count;
  }
  if (at !== length) throw new Error('Run-length data does not fill the world.');
  return out;
}

function bytesOf16(array) {
  const bytes = new Uint8Array(array.length * 2);
  for (let i = 0; i < array.length; i += 1) {
    const value = array[i] & 0xffff;
    bytes[i * 2] = value & 255;
    bytes[i * 2 + 1] = value >>> 8;
  }
  return bytes;
}

function arrayOf16(bytes, length) {
  if (bytes.length !== length * 2) throw new Error('Temperature data has the wrong size.');
  const out = new Int16Array(length);
  for (let i = 0; i < length; i += 1) {
    let value = bytes[i * 2] | (bytes[i * 2 + 1] << 8);
    if (value & 0x8000) value -= 0x10000;
    out[i] = value;
  }
  return out;
}

function packed8(array) {
  const base64 = bytesToBase64(array);
  const runs = encodeRle(array);
  if (JSON.stringify(runs).length < base64.length) return { encoding: 'rle', data: runs };
  return { encoding: 'base64', data: base64 };
}

function unpack8(packed, length, name) {
  if (!packed || typeof packed !== 'object') throw new Error(`${name} data is missing.`);
  if (packed.encoding === 'rle') return decodeRle(packed.data, length, Uint8Array);
  if (packed.encoding === 'base64') {
    const bytes = base64ToBytes(packed.data);
    if (bytes.length !== length) throw new Error(`${name} data has the wrong size.`);
    return bytes;
  }
  throw new Error(`${name} uses an unknown encoding.`);
}

function packed16(array) {
  const base64 = bytesToBase64(bytesOf16(array));
  const runs = encodeRle(array);
  if (JSON.stringify(runs).length < base64.length) return { encoding: 'rle', data: runs };
  return { encoding: 'base64', data: base64 };
}

function unpack16(packed, length, name) {
  if (!packed || typeof packed !== 'object') throw new Error(`${name} data is missing.`);
  if (packed.encoding === 'rle') return decodeRle(packed.data, length, Int16Array);
  if (packed.encoding === 'base64') return arrayOf16(base64ToBytes(packed.data), length);
  throw new Error(`${name} uses an unknown encoding.`);
}

export function serializeWorld(world, meta = {}) {
  const cells = {
    materials: packed8(world.mat),
    temperature: packed16(world.temp),
    life: packed8(world.life),
    charge: packed8(world.charge),
  };
  return {
    format: WORLD_FORMAT,
    version: WORLD_VERSION,
    app: 'Pocket Sandbox',
    width: world.width,
    height: world.height,
    tick: world.tick,
    seed: world.seed,
    rngState: world.rng.state(),
    cells,
    events: { ...freshEvents(), ...world.events },
    materials: Object.fromEntries(MATERIALS.map((entry) => [entry.id, entry.key])),
    meta: {
      name: 'Sandbox',
      savedAt: new Date().toISOString(),
      ...meta,
    },
  };
}

export function validateWorldData(data) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('This is not a Pocket Sandbox world file.');
  if (data.format !== WORLD_FORMAT) throw new Error('The file is not a Pocket Sandbox world.');
  if (data.version !== WORLD_VERSION) throw new Error('This world was saved by an unsupported version.');
  const width = Number(data.width);
  const height = Number(data.height);
  if (!Number.isInteger(width) || !Number.isInteger(height)) throw new Error('The world size is missing.');
  if (width < MIN_SIDE || height < MIN_SIDE || width > MAX_SIDE || height > MAX_SIDE) throw new Error('The world size is out of range.');
  if (width * height > MAX_CELLS) throw new Error('The world is too large to import.');
  if (!data.cells || typeof data.cells !== 'object') throw new Error('The world has no cell data.');
  return { width, height, size: width * height };
}

export function deserializeWorld(data) {
  const { width, height, size } = validateWorldData(data);
  const world = createWorld({ width, height, seed: Number(data.seed) >>> 0 || 1 });
  const mat = unpack8(data.cells.materials, size, 'Material');
  const temp = unpack16(data.cells.temperature, size, 'Temperature');
  const life = unpack8(data.cells.life, size, 'Life');
  const charge = unpack8(data.cells.charge, size, 'Charge');
  for (let i = 0; i < size; i += 1) {
    const id = mat[i];
    if (id >= MATERIAL_COUNT) throw new Error(`The world contains an unknown material (${id}).`);
    world.mat[i] = id;
    world.temp[i] = clampTemperature(temp[i]);
    world.life[i] = life[i];
    world.charge[i] = charge[i];
  }
  world.tick = Math.max(0, Math.min(0x7fffffff, Math.floor(Number(data.tick) || 0)));
  world.rng.restore(data.rngState);
  if (data.events && typeof data.events === 'object') {
    world.events = { ...freshEvents() };
    for (const key of Object.keys(world.events)) {
      const value = Number(data.events[key]);
      if (Number.isFinite(value) && value >= 0) world.events[key] = Math.floor(value);
    }
  }
  // The tint array is visual only, but keep it deterministic after a load.
  for (let i = 0; i < size; i += 1) {
    world.tint[i] = (Math.imul(i ^ 0x45d9f3b, 0x27d4eb2f) >>> 24) & 15;
  }
  return world;
}

export function worldToJson(world, meta = {}) {
  return JSON.stringify(serializeWorld(world, meta));
}

export function parseWorldJson(text, maxBytes = MAX_IMPORT_BYTES) {
  const value = String(text || '');
  if (new TextEncoder().encode(value).length > maxBytes) throw new Error('World file is too large.');
  const data = JSON.parse(value);
  return deserializeWorld(data);
}

/** A tiny, readable hint used by the import error dialog. */
export function importErrorText(error) {
  const message = error instanceof Error ? error.message : String(error || '');
  return message || 'The world could not be imported.';
}
