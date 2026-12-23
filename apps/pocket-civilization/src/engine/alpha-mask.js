/**
 * Pure alpha-mask helpers for building-art visual picking.
 * Kept free of DOM/canvas access so bit packing, bounds and coordinate lookup
 * can be unit-tested without a browser; the renderer owns Canvas reads and
 * per-frame WeakMap caching.
 */

/** Alpha values at or below this threshold are treated as transparent. */
export const ALPHA_MASK_THRESHOLD = 8;

/**
 * Builds a packed 1-bit occupancy mask from RGBA bytes.
 * Pixels with alpha > threshold are set; bounds are inclusive pixel indices,
 * or minX=width / minY=height / maxX=-1 / maxY=-1 when every pixel is clear.
 */
export function buildAlphaMask(data, width, height, threshold = ALPHA_MASK_THRESHOLD) {
  const bits = new Uint8Array(Math.ceil((width * height) / 8));
  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (data[(y * width + x) * 4 + 3] <= threshold) continue;
      const index = y * width + x;
      bits[index >> 3] |= 1 << (index & 7);
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }
  return { width, height, bits, minX, minY, maxX, maxY };
}

/** True when the mask contains at least one opaque pixel. */
export function alphaMaskActive(mask) {
  return Boolean(mask && mask.maxX >= mask.minX && mask.maxY >= mask.minY);
}

/** Reads one mask bit in pixel space; coordinates outside the frame are false. */
export function alphaMaskHasPixel(mask, px, py) {
  if (!mask || px < 0 || py < 0 || px >= mask.width || py >= mask.height) return false;
  const index = py * mask.width + px;
  return (mask.bits[index >> 3] & (1 << (index & 7))) !== 0;
}

/**
 * World-point lookup in a cached frame's mask.
 * The frame rectangle is half-open: top-left edge is inside, right/bottom edge
 * is outside (u,v in [0,1)). An inactive/transparent mask returns false.
 */
export function alphaMaskHit(mask, rect, wx, wy) {
  if (!mask || !alphaMaskActive(mask)) return false;
  if (!rect || rect.width <= 0 || rect.height <= 0) return false;
  const u = (wx - rect.left) / rect.width;
  const v = (wy - rect.top) / rect.height;
  if (u < 0 || u >= 1 || v < 0 || v >= 1) return false;
  const px = Math.min(mask.width - 1, Math.floor(u * mask.width));
  const py = Math.min(mask.height - 1, Math.floor(v * mask.height));
  return alphaMaskHasPixel(mask, px, py);
}
