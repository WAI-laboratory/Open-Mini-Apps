/**
 * Pure value / posterize math for Value & Grid Studio.
 * No DOM here: everything is covered by test/apps/value-grid.test.ts.
 */

const LINEAR_THRESHOLD = 0.04045;
const INVERSE_THRESHOLD = 0.0031308;
const LAB_EPSILON = 216 / 24389;
const LAB_KAPPA = 24389 / 27;

export function srgbToLinear(byte) {
  const c = Math.min(1, Math.max(0, byte / 255));
  return c <= LINEAR_THRESHOLD ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

export function lstarFromRgb(r, g, b) {
  const y = 0.2126 * srgbToLinear(r) + 0.7152 * srgbToLinear(g) + 0.0722 * srgbToLinear(b);
  return y > LAB_EPSILON ? 116 * Math.cbrt(y) - 16 : LAB_KAPPA * y;
}

export function rgbFromLstar(lstar) {
  const l = Math.min(100, Math.max(0, lstar));
  const y = l > 8 ? ((l + 16) / 116) ** 3 : l / LAB_KAPPA;
  const c = y <= INVERSE_THRESHOLD ? 12.92 * y : 1.055 * y ** (1 / 2.4) - 0.055;
  return Math.round(Math.min(1, Math.max(0, c)) * 255);
}

function normalizeSteps(steps) {
  const value = Number.isFinite(steps) ? Math.floor(steps) : 1;
  return Math.max(1, value);
}

export function bandForLstar(lstar, steps) {
  const n = normalizeSteps(steps);
  const width = 100 / n;
  const band = Math.floor(lstar / width);
  return Math.min(n - 1, Math.max(0, Number.isFinite(band) ? band : 0));
}

export function valueGray(band, steps) {
  const n = normalizeSteps(steps);
  const midpoint = ((band + 0.5) * 100) / n;
  return rgbFromLstar(midpoint);
}

export function bandShares(bands, steps) {
  const n = normalizeSteps(steps);
  const counts = new Array(n).fill(0);
  const total = bands.length;
  if (total === 0) return counts;
  for (let i = 0; i < total; i += 1) {
    const index = Math.min(n - 1, Math.max(0, Math.floor(bands[i]) || 0));
    counts[index] += 1;
  }
  return counts.map((count) => count / total);
}

export function percentShares(shares) {
  const count = shares.length;
  if (count === 0) return [];
  let total = 0;
  for (let i = 0; i < count; i += 1) total += shares[i];
  if (!(total > 0)) return new Array(count).fill(0);

  const raw = new Array(count);
  const floors = new Array(count);
  const remainders = new Array(count);
  let sum = 0;
  for (let i = 0; i < count; i += 1) {
    raw[i] = (shares[i] / total) * 100;
    floors[i] = Math.floor(raw[i]);
    remainders[i] = raw[i] - floors[i];
    sum += floors[i];
  }
  const order = Array.from({ length: count }, (_, index) => index);
  order.sort((a, b) => remainders[b] - remainders[a] || a - b);
  let leftover = 100 - sum;
  for (let i = 0; i < count && leftover > 0; i += 1) {
    floors[order[i]] += 1;
    leftover -= 1;
  }
  return floors;
}

export function fitWithin(width, height, maxEdge) {
  if (![width, height, maxEdge].every((value) => Number.isFinite(value) && value > 0)) return null;
  const longest = Math.max(width, height);
  const scale = Math.min(1, maxEdge / longest);
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

function blurPass(source, target, temp, width, height, radius) {
  const span = radius * 2 + 1;
  for (let y = 0; y < height; y += 1) {
    const row = y * width;
    let sum = 0;
    for (let k = -radius; k <= radius; k += 1) {
      const x = Math.min(width - 1, Math.max(0, k));
      sum += source[row + x];
    }
    for (let x = 0; x < width; x += 1) {
      temp[row + x] = sum / span;
      const remove = Math.min(width - 1, Math.max(0, x - radius));
      const add = Math.min(width - 1, Math.max(0, x + radius + 1));
      sum += source[row + add] - source[row + remove];
    }
  }
  for (let x = 0; x < width; x += 1) {
    let sum = 0;
    for (let k = -radius; k <= radius; k += 1) {
      const y = Math.min(height - 1, Math.max(0, k));
      sum += temp[y * width + x];
    }
    for (let y = 0; y < height; y += 1) {
      target[y * width + x] = sum / span;
      const remove = Math.min(height - 1, Math.max(0, y - radius));
      const add = Math.min(height - 1, Math.max(0, y + radius + 1));
      sum += temp[add * width + x] - temp[remove * width + x];
    }
  }
}

export function posterizeRgba(rgba, width, height, steps, squint = 0) {
  const n = Math.min(8, Math.max(2, Math.round(Number.isFinite(steps) ? steps : 2)));
  const softness = Math.min(10, Math.max(0, Number.isFinite(squint) ? squint : 0));
  const pixelCount = Math.max(0, width * height);

  const linear = new Float64Array(256);
  for (let value = 0; value < 256; value += 1) linear[value] = srgbToLinear(value);

  const lstar = new Float64Array(pixelCount);
  for (let i = 0; i < pixelCount; i += 1) {
    const p = i * 4;
    const y = 0.2126 * linear[rgba[p]] + 0.7152 * linear[rgba[p + 1]] + 0.0722 * linear[rgba[p + 2]];
    lstar[i] = y > LAB_EPSILON ? 116 * Math.cbrt(y) - 16 : LAB_KAPPA * y;
  }

  const radius = softness > 0 ? Math.round(softness * Math.max(width, height) * 0.0015) : 0;
  if (radius > 0) {
    // Blur the L* buffer in a square-root lightness space so dark masses spread
    // slightly under squint instead of being averaged away against light ones.
    for (let i = 0; i < pixelCount; i += 1) lstar[i] = Math.sqrt(Math.max(0, lstar[i]));
    const temp = new Float64Array(pixelCount);
    const blurred = new Float64Array(pixelCount);
    blurPass(lstar, blurred, temp, width, height, radius);
    blurPass(blurred, lstar, temp, width, height, radius);
    for (let i = 0; i < pixelCount; i += 1) lstar[i] = lstar[i] * lstar[i];
  }

  const grays = new Array(n);
  for (let band = 0; band < n; band += 1) grays[band] = valueGray(band, n);

  const data = new Uint8ClampedArray(pixelCount * 4);
  const bands = new Uint8Array(pixelCount);
  for (let i = 0; i < pixelCount; i += 1) {
    const band = bandForLstar(lstar[i], n);
    bands[i] = band;
    const gray = grays[band];
    const p = i * 4;
    data[p] = gray;
    data[p + 1] = gray;
    data[p + 2] = gray;
    data[p + 3] = rgba[p + 3];
  }

  return { data, shares: bandShares(bands, n) };
}
