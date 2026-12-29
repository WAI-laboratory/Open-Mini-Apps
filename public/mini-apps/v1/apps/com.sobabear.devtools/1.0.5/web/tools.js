/* global BigInt */
/**
 * The transformations behind Dev Tools. Pure functions (hashing aside, which
 * needs Web Crypto); covered by test/mini-apps/devtools.test.ts.
 */

// MARK: JSON

function sortKeysDeep(value) {
  if (Array.isArray(value)) return value.map(sortKeysDeep);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.keys(value).sort().map((key) => [key, sortKeysDeep(value[key])]));
  }
  return value;
}

/** @returns {{ok: true, output: string} | {ok: false, error: string}} */
export function formatJSON(text, { indent = 2, sortKeys = false, minify = false } = {}) {
  if (!text.trim()) return { ok: false, error: '' };
  try {
    let value = JSON.parse(text);
    if (sortKeys) value = sortKeysDeep(value);
    return { ok: true, output: JSON.stringify(value, null, minify ? 0 : indent) };
  } catch (error) {
    return { ok: false, error: String(error.message || error) };
  }
}

// MARK: Base64

function bytesToBinary(bytes) {
  let out = '';
  for (let i = 0; i < bytes.length; i += 0x8000) out += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return out;
}

export function base64Encode(text, { urlSafe = false } = {}) {
  const encoded = btoa(bytesToBinary(new TextEncoder().encode(text)));
  return urlSafe ? encoded.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '') : encoded;
}

/** @returns {{ok: true, text: string} | {ok: true, hex: string, binary: true} | {ok: false}} */
export function base64Decode(input) {
  let clean = input.replace(/\s+/g, '').replace(/-/g, '+').replace(/_/g, '/');
  if (!clean) return { ok: false };
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(clean)) return { ok: false };
  while (clean.length % 4) clean += '=';
  let binary;
  try {
    binary = atob(clean);
  } catch {
    return { ok: false };
  }
  const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
  try {
    return { ok: true, text: new TextDecoder('utf-8', { fatal: true }).decode(bytes) };
  } catch {
    return { ok: true, binary: true, hex: toHex(bytes) };
  }
}

export function toHex(bytes) {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

// MARK: Hex and escapes

export const ENCODING_INPUT_LIMIT = 100000;

export function hasLoneSurrogate(text) {
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = text.charCodeAt(i + 1);
      if (!(next >= 0xdc00 && next <= 0xdfff)) return true;
      i += 1;
    } else if (code >= 0xdc00 && code <= 0xdfff) {
      return true;
    }
  }
  return false;
}

export function hexEncode(text) {
  if (typeof text !== 'string') return { ok: false, error: 'not-text' };
  if (hasLoneSurrogate(text)) return { ok: false, error: 'lone-surrogate' };
  return { ok: true, text: toHex(new TextEncoder().encode(text)) };
}

export function hexDecode(input) {
  if (typeof input !== 'string') return { ok: false, error: 'not-text' };
  const clean = input.replace(/\s+/g, '');
  if (!clean) return { ok: true, text: '' };
  if (clean.length % 2 !== 0) return { ok: false, error: 'odd-hex' };
  if (!/^[0-9a-fA-F]+$/.test(clean)) return { ok: false, error: 'invalid-hex' };
  const bytes = new Uint8Array(clean.length / 2);
  for (let i = 0; i < bytes.length; i += 1) bytes[i] = Number.parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  try {
    return { ok: true, text: new TextDecoder('utf-8', { fatal: true }).decode(bytes) };
  } catch {
    return { ok: false, error: 'invalid-utf8' };
  }
}

export function encodingByteCounts(text) {
  if (hasLoneSurrogate(text)) return { ok: false, error: 'lone-surrogate' };
  return { ok: true, utf8: new TextEncoder().encode(text).length, utf16le: text.length * 2 };
}

const HTML_ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const HTML_ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0' };

export function htmlEncode(text) {
  if (typeof text !== 'string') return { ok: false, error: 'not-text' };
  if (hasLoneSurrogate(text)) return { ok: false, error: 'lone-surrogate' };
  return { ok: true, text: text.replace(/[&<>"']/g, (ch) => HTML_ESCAPES[ch]) };
}

function codePointText(codePoint) {
  if (!Number.isInteger(codePoint) || codePoint < 0 || codePoint > 0x10ffff) return null;
  if (codePoint >= 0xd800 && codePoint <= 0xdfff) return null;
  return String.fromCodePoint(codePoint);
}

export function htmlDecode(input) {
  if (typeof input !== 'string') return { ok: false, error: 'not-text' };
  let out = '';
  for (let i = 0; i < input.length; i += 1) {
    if (input[i] !== '&') {
      out += input[i];
      continue;
    }
    const semi = input.indexOf(';', i + 1);
    if (semi < 0 || semi === i + 1) return { ok: false, error: 'invalid-entity' };
    const body = input.slice(i + 1, semi);
    if (body[0] === '#') {
      const hex = body[1] === 'x' || body[1] === 'X';
      const digits = hex ? body.slice(2) : body.slice(1);
      if (!digits || !(hex ? /^[0-9a-fA-F]+$/ : /^[0-9]+$/).test(digits)) return { ok: false, error: 'invalid-entity' };
      const decoded = codePointText(Number.parseInt(digits, hex ? 16 : 10));
      if (decoded === null) return { ok: false, error: 'invalid-codepoint' };
      out += decoded;
    } else {
      if (!Object.prototype.hasOwnProperty.call(HTML_ENTITIES, body)) return { ok: false, error: 'unknown-entity' };
      out += HTML_ENTITIES[body];
    }
    i = semi;
  }
  return hasLoneSurrogate(out) ? { ok: false, error: 'lone-surrogate' } : { ok: true, text: out };
}

export function unicodeEscape(text) {
  if (typeof text !== 'string') return { ok: false, error: 'not-text' };
  if (hasLoneSurrogate(text)) return { ok: false, error: 'lone-surrogate' };
  let out = '';
  for (let i = 0; i < text.length; i += 1) out += `\\u${text.charCodeAt(i).toString(16).padStart(4, '0')}`;
  return { ok: true, text: out };
}

export function unicodeUnescape(input) {
  if (typeof input !== 'string') return { ok: false, error: 'not-text' };
  let out = '';
  for (let i = 0; i < input.length; i += 1) {
    if (input[i] !== '\\' || input[i + 1] !== 'u') {
      out += input[i];
      continue;
    }
    if (input[i + 2] === '{') {
      const close = input.indexOf('}', i + 3);
      if (close < 0) return { ok: false, error: 'invalid-escape' };
      const digits = input.slice(i + 3, close);
      if (!/^[0-9a-fA-F]{1,6}$/.test(digits)) return { ok: false, error: 'invalid-escape' };
      const decoded = codePointText(Number.parseInt(digits, 16));
      if (decoded === null) return { ok: false, error: 'invalid-escape' };
      out += decoded;
      i = close;
    } else {
      const digits = input.slice(i + 2, i + 6);
      if (!/^[0-9a-fA-F]{4}$/.test(digits)) return { ok: false, error: 'invalid-escape' };
      out += String.fromCharCode(Number.parseInt(digits, 16));
      i += 5;
    }
  }
  return hasLoneSurrogate(out) ? { ok: false, error: 'lone-surrogate' } : { ok: true, text: out };
}

// MARK: URL

export function urlEncode(text) {
  return encodeURIComponent(text);
}

export function urlDecode(text) {
  try {
    return { ok: true, text: decodeURIComponent(text.replace(/\+/g, ' ')) };
  } catch {
    return { ok: false };
  }
}

export function parseURL(text) {
  try {
    const url = new URL(text.trim());
    return {
      ok: true,
      parts: [
        ['protocol', url.protocol],
        ['host', url.host],
        ['path', decodeURIComponent(url.pathname)],
        ['hash', url.hash],
      ].filter(([, value]) => value),
      params: [...url.searchParams.entries()],
    };
  } catch {
    return { ok: false };
  }
}

// MARK: Hash

export const HASHES = ['SHA-1', 'SHA-256', 'SHA-384', 'SHA-512'];

export async function hashText(algorithm, text) {
  const digest = await crypto.subtle.digest(algorithm, new TextEncoder().encode(text));
  return toHex(new Uint8Array(digest));
}

// MARK: UUID

export function uuidV4() {
  if (crypto.randomUUID) return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = toHex(bytes);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

// MARK: JWT

function base64UrlJSON(segment) {
  const decoded = base64Decode(segment);
  if (!decoded.ok || decoded.binary) throw new Error('not base64url JSON');
  return JSON.parse(decoded.text);
}

/**
 * Decodes a JWT without verifying it. Returns the header, payload and the
 * registered time claims as Dates.
 */
export function decodeJWT(token, now = Date.now()) {
  const parts = token.trim().split('.');
  if (parts.length !== 3 || !parts[0] || !parts[1]) return { ok: false };
  try {
    const header = base64UrlJSON(parts[0]);
    const payload = base64UrlJSON(parts[1]);
    const time = (claim) => (typeof payload[claim] === 'number' ? new Date(payload[claim] * 1000) : null);
    const exp = time('exp');
    return {
      ok: true,
      header,
      payload,
      times: { iat: time('iat'), nbf: time('nbf'), exp },
      expired: exp ? exp.getTime() <= now : null,
    };
  } catch {
    return { ok: false };
  }
}

// MARK: Time

/**
 * Reads a Unix timestamp (seconds or milliseconds, chosen by magnitude) or a
 * date string. Returns a Date or null.
 */
export function parseTime(input) {
  const text = input.trim();
  if (!text) return null;
  if (/^-?\d+(\.\d+)?$/.test(text)) {
    const n = Number(text);
    const ms = Math.abs(n) < 1e11 ? n * 1000 : n;
    const date = new Date(ms);
    return Number.isNaN(date.getTime()) ? null : date;
  }
  const date = new Date(text);
  return Number.isNaN(date.getTime()) ? null : date;
}

// MARK: Text

export function words(text) {
  return text
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
}

export function caseVariants(text) {
  const w = words(text);
  const lower = w.map((x) => x.toLowerCase());
  const cap = (x) => x.charAt(0).toUpperCase() + x.slice(1).toLowerCase();
  return [
    ['camelCase', lower.map((x, i) => (i ? cap(x) : x)).join('')],
    ['PascalCase', lower.map(cap).join('')],
    ['snake_case', lower.join('_')],
    ['kebab-case', lower.join('-')],
    ['CONSTANT_CASE', lower.join('_').toUpperCase()],
    ['Title Case', lower.map(cap).join(' ')],
    ['lower case', text.toLowerCase()],
    ['UPPER CASE', text.toUpperCase()],
  ];
}

export function textStats(text) {
  let characters = [...text].length;
  if (typeof Intl !== 'undefined' && Intl.Segmenter) {
    characters = [...new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(text)].length;
  }
  return {
    characters,
    words: text.trim() ? text.trim().split(/\s+/).length : 0,
    lines: text ? text.split(/\r\n|\r|\n/).length : 0,
    bytes: new TextEncoder().encode(text).length,
  };
}

// MARK: Number bases

const BASES = { 2: /^[01]+$/, 8: /^[0-7]+$/, 10: /^\d+$/, 16: /^[0-9a-f]+$/i };
const PREFIX = { 2: '0b', 8: '0o', 16: '0x' };

/** Converts a non-negative integer of any size between bases 2, 8, 10 and 16. */
export function convertBase(input, from) {
  let text = input.trim().replace(/[_\s]/g, '');
  const prefix = PREFIX[from];
  if (prefix && text.toLowerCase().startsWith(prefix)) text = text.slice(2);
  if (!text || !BASES[from].test(text)) return { ok: false };
  const value = from === 10 ? BigInt(text) : BigInt(`${PREFIX[from]}${text}`);
  return {
    ok: true,
    values: { 2: value.toString(2), 8: value.toString(8), 10: value.toString(10), 16: value.toString(16).toUpperCase() },
  };
}
