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
