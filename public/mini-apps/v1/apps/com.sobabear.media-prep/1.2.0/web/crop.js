/**
 * Crop geometry and output naming for Media Prep. Pure functions with no DOM,
 * so the drag maths is unit-tested (test/apps/media-prep.test.ts). A rect is
 * `{ x, y, w, h }` in image pixels; bounds are `{ width, height }` in the same unit.
 */

/** The smallest crop side, in image pixels. */
export const MIN_SIZE = 16;

const clamp = (value, low, high) => Math.min(Math.max(value, low), high);
const positive = (value) => Number.isFinite(value) && value > 0;

/** Fits `size` inside `box` and reports the scale it used. */
export function fitWithin(size, box) {
  if (!positive(size.width) || !positive(size.height) || !positive(box.width) || !positive(box.height)) {
    return { width: 0, height: 0, scale: 0 };
  }
  const scale = Math.min(box.width / size.width, box.height / size.height);
  return { width: size.width * scale, height: size.height * scale, scale };
}

/** The whole image, or the largest centered rect of `aspect` (width / height). */
export function initialRect(bounds, aspect = 0) {
  if (!positive(bounds.width) || !positive(bounds.height)) return { x: 0, y: 0, w: 0, h: 0 };
  if (!positive(aspect)) return { x: 0, y: 0, w: bounds.width, h: bounds.height };
  let w = bounds.width;
  let h = w / aspect;
  if (h > bounds.height) {
    h = bounds.height;
    w = h * aspect;
  }
  return { x: (bounds.width - w) / 2, y: (bounds.height - h) / 2, w, h };
}

/** Keeps a rect inside the bounds, shrinking it only when it does not fit. */
export function clampRect(rect, bounds) {
  const w = Math.min(rect.w, bounds.width);
  const h = Math.min(rect.h, bounds.height);
  return { x: clamp(rect.x, 0, bounds.width - w), y: clamp(rect.y, 0, bounds.height - h), w, h };
}

/** Moves a rect by (dx, dy), stopping at the edges. */
export function moveRect(rect, dx, dy, bounds) {
  return {
    x: clamp(rect.x + dx, 0, bounds.width - rect.w),
    y: clamp(rect.y + dy, 0, bounds.height - rect.h),
    w: rect.w,
    h: rect.h,
  };
}

/**
 * Resizes the corner named by `handle` ("nw", "ne", "sw" or "se") so it follows
 * the point (x, y). With an `aspect`, the rect grows or shrinks to keep it.
 */
export function resizeRect(rect, handle, x, y, bounds, aspect = 0, min = MIN_SIZE) {
  const west = handle.includes('w');
  const north = handle.includes('n');
  const fixedX = west ? rect.x + rect.w : rect.x;
  const fixedY = north ? rect.y + rect.h : rect.y;
  const maxWidth = west ? fixedX : bounds.width - fixedX;
  const maxHeight = north ? fixedY : bounds.height - fixedY;
  let w = Math.max(0, west ? fixedX - x : x - fixedX);
  let h = Math.max(0, north ? fixedY - y : y - fixedY);
  if (positive(aspect)) {
    w = Math.max(w, h * aspect);
    h = w / aspect;
    if (w > maxWidth) {
      w = maxWidth;
      h = w / aspect;
    }
    if (h > maxHeight) {
      h = maxHeight;
      w = h * aspect;
    }
    if (w < min) {
      w = Math.min(min, maxWidth);
      h = w / aspect;
    }
    if (h < min) {
      h = Math.min(min, maxHeight);
      w = h * aspect;
    }
    if (w > maxWidth) {
      w = maxWidth;
      h = w / aspect;
    }
    if (h > maxHeight) {
      h = maxHeight;
      w = h * aspect;
    }
  } else {
    w = clamp(w, Math.min(min, maxWidth), maxWidth);
    h = clamp(h, Math.min(min, maxHeight), maxHeight);
  }
  return { x: west ? fixedX - w : fixedX, y: north ? fixedY - h : fixedY, w, h };
}

/** A rect dragged out from `anchor` to `point`; `aspect` keeps it in proportion. */
export function rectFromPoints(anchor, point, bounds, aspect = 0, min = MIN_SIZE) {
  const handle = `${point.x < anchor.x ? 'w' : 'e'}${point.y < anchor.y ? 'n' : 's'}`;
  return resizeRect({ x: anchor.x, y: anchor.y, w: 0, h: 0 }, handle, point.x, point.y, bounds, aspect, min);
}

/** The output pixel size: rounded, with no side above `maxEdge`. */
export function outputSize(rect, maxEdge = 4096) {
  const width = Math.max(1, Math.round(rect.w));
  const height = Math.max(1, Math.round(rect.h));
  const scale = Math.min(1, maxEdge / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

/** "media-prep-20261214-1530.jpg" for the file the person saves or shares. */
export function fileName(format, date = new Date()) {
  const pad = (value) => String(value).padStart(2, '0');
  const stamp = `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}`;
  const extensions = { png: 'png', webp: 'webp', avif: 'avif' };
  return `media-prep-${stamp}.${extensions[format] || 'jpg'}`;
}
