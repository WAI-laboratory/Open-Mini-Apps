/**
 * Image compression and conversion helpers for Media Prep. Pure functions with
 * no DOM, so sizing, naming and savings math is unit-tested
 * (test/apps/media-prep.test.ts).
 */

/** Output formats the app can encode, in menu order. */
export const FORMATS = [
  { id: 'jpeg', mime: 'image/jpeg', ext: 'jpg', lossy: true },
  { id: 'png', mime: 'image/png', ext: 'png', lossy: false },
  { id: 'webp', mime: 'image/webp', ext: 'webp', lossy: true },
  { id: 'avif', mime: 'image/avif', ext: 'avif', lossy: true },
];

export const QUALITY_MIN = 10;
export const QUALITY_MAX = 100;
export const QUALITY_DEFAULT = 80;

/** The format record for an id; unknown ids fall back to JPEG. */
export function formatInfo(id) {
  return FORMATS.find((format) => format.id === id) || FORMATS[0];
}

/** Clamps a quality value to an integer 10–100. */
export function normalizeQuality(value) {
  if (value === null || value === undefined || typeof value === 'boolean') return QUALITY_DEFAULT;
  if (typeof value === 'string' && value.trim() === '') return QUALITY_DEFAULT;
  const number = Number(value);
  if (!Number.isFinite(number)) return QUALITY_DEFAULT;
  return Math.min(QUALITY_MAX, Math.max(QUALITY_MIN, Math.round(number)));
}

/** Canvas encoders take a 0–1 quality. */
export function qualityFraction(value) {
  return normalizeQuality(value) / 100;
}

/**
 * Fits an image inside `maxEdge` on its long edge without upscaling.
 * `maxEdge` of 0 (or anything below 1) keeps the original size.
 */
export function scaledSize(width, height, maxEdge = 0) {
  const w = Number.isFinite(width) && width > 0 ? width : 0;
  const h = Number.isFinite(height) && height > 0 ? height : 0;
  if (!w || !h) return { width: 0, height: 0 };
  const edge = Number(maxEdge) > 0 ? Math.round(Number(maxEdge)) : 0;
  const longest = Math.max(w, h);
  const scale = edge && longest > edge ? edge / longest : 1;
  return {
    width: Math.max(1, Math.round(w * scale)),
    height: Math.max(1, Math.round(h * scale)),
  };
}

/** "820 B", "234 KB", "1.8 MB" — the same shape the crop summary uses. */
export function formatBytes(bytes) {
  const value = Number.isFinite(bytes) && bytes > 0 ? bytes : 0;
  if (!value) return '0 B';
  if (value < 1024) return `${Math.round(value)} B`;
  const kb = value / 1024;
  return kb < 1000 ? `${Math.round(kb)} KB` : `${(kb / 1024).toFixed(1)} MB`;
}

/**
 * How much space a compressed copy saves. A negative `percent` means the new
 * file came out larger than the original.
 */
export function compressionStats(originalBytes, newBytes) {
  const before = Number.isFinite(originalBytes) && originalBytes > 0 ? originalBytes : 0;
  const after = Number.isFinite(newBytes) && newBytes >= 0 ? newBytes : 0;
  const savedBytes = before - after;
  const percent = before > 0 ? Math.round((savedBytes / before) * 100) : 0;
  return { savedBytes, percent };
}

/**
 * "photo-compressed.webp" for a compressed copy. Names keep the source stem,
 * gain `-compressed`, and use the chosen format's extension. `index` above 1
 * adds a counter so batch files never collide.
 */
export function compressName(sourceName, formatId, date = new Date(), index = 0) {
  const info = formatInfo(formatId);
  const raw = String(sourceName || '').split(/[\\/]/).pop() || '';
  const stem = raw
    .replace(/\.[^.]+$/, '')
    .replace(/[\\/:*?"<>|]+/g, '-')
    .trim()
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
  const pad = (value) => String(value).padStart(2, '0');
  const fallback = `media-prep-${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}`;
  const base = stem || fallback;
  const numbered = index > 1 ? `${base}-${index}` : base;
  return `${numbered}-compressed.${info.ext}`;
}
