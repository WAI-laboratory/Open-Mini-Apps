/**
 * Pure palette extraction and color temperature math for Value & Grid Studio.
 * No DOM here: everything is covered by test/apps/value-grid.test.ts.
 */

import { lstarFromRgb } from './values.js';

const NEUTRAL_CHROMA = 0.04;

function clampByte(value) {
  if (!Number.isFinite(value)) return 0;
  return Math.min(255, Math.max(0, Math.round(value)));
}

export function hexFromRgb(r, g, b) {
  const toHex = (value) => clampByte(value).toString(16).padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

function srgbToLinear(byte) {
  const c = clampByte(byte) / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

function oklchFromRgb(r, g, b) {
  const lr = srgbToLinear(r);
  const lg = srgbToLinear(g);
  const lb = srgbToLinear(b);

  const l = 0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb;
  const m = 0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb;
  const s = 0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb;

  const lRoot = Math.cbrt(l);
  const mRoot = Math.cbrt(m);
  const sRoot = Math.cbrt(s);

  const a = 1.9779984951 * lRoot - 2.428592205 * mRoot + 0.4505937099 * sRoot;
  const bLab = 0.0259040371 * lRoot + 0.7827717662 * mRoot - 0.808675766 * sRoot;

  const chroma = Math.hypot(a, bLab);
  const rawHue = (Math.atan2(bLab, a) * 180) / Math.PI;
  const hue = ((rawHue % 360) + 360) % 360;
  return { chroma, hue };
}

export function temperatureOf(r, g, b) {
  const { chroma, hue } = oklchFromRgb(r, g, b);
  if (chroma < NEUTRAL_CHROMA) return 'neutral';
  if ((hue >= 0 && hue < 115) || (hue >= 330 && hue < 360)) return 'warm';
  return 'cool';
}

function makeBox(indices, reds, greens, blues) {
  let minR = 255;
  let maxR = 0;
  let minG = 255;
  let maxG = 0;
  let minB = 255;
  let maxB = 0;
  for (let i = 0; i < indices.length; i += 1) {
    const index = indices[i];
    const r = reds[index];
    const g = greens[index];
    const b = blues[index];
    if (r < minR) minR = r;
    if (r > maxR) maxR = r;
    if (g < minG) minG = g;
    if (g > maxG) maxG = g;
    if (b < minB) minB = b;
    if (b > maxB) maxB = b;
  }
  return { indices, minR, maxR, minG, maxG, minB, maxB };
}

function widestChannel(box) {
  let range = box.maxR - box.minR;
  let channel = 0;
  const greenRange = box.maxG - box.minG;
  if (greenRange > range) {
    range = greenRange;
    channel = 1;
  }
  const blueRange = box.maxB - box.minB;
  if (blueRange > range) {
    range = blueRange;
    channel = 2;
  }
  return { range, channel };
}

export function extractPalette(rgba, maxColors = 6) {
  const limit = Number.isFinite(maxColors) ? Math.max(0, Math.floor(maxColors)) : 6;
  const pixelCount = rgba && Number.isFinite(rgba.length) ? Math.floor(rgba.length / 4) : 0;
  if (pixelCount <= 0 || limit <= 0) return [];

  const reds = new Uint8Array(pixelCount);
  const greens = new Uint8Array(pixelCount);
  const blues = new Uint8Array(pixelCount);
  let opaqueCount = 0;

  for (let p = 0; p < pixelCount; p += 1) {
    const offset = p * 4;
    const alpha = rgba[offset + 3];
    if (!(Number.isFinite(alpha) && alpha >= 128)) continue;
    reds[opaqueCount] = clampByte(rgba[offset]);
    greens[opaqueCount] = clampByte(rgba[offset + 1]);
    blues[opaqueCount] = clampByte(rgba[offset + 2]);
    opaqueCount += 1;
  }

  if (opaqueCount === 0) return [];

  const allIndices = new Array(opaqueCount);
  for (let i = 0; i < opaqueCount; i += 1) allIndices[i] = i;

  const boxes = [makeBox(allIndices, reds, greens, blues)];

  while (boxes.length < limit) {
    let target = -1;
    let targetRange = 0;
    let targetChannel = 0;
    for (let i = 0; i < boxes.length; i += 1) {
      const { range, channel } = widestChannel(boxes[i]);
      if (range > targetRange) {
        target = i;
        targetRange = range;
        targetChannel = channel;
      }
    }
    if (target < 0) break;

    const box = boxes[target];
    const channelValues = targetChannel === 0 ? reds : targetChannel === 1 ? greens : blues;
    const sorted = box.indices.slice().sort((a, b) => channelValues[a] - channelValues[b] || a - b);
    const pivot = channelValues[sorted[sorted.length >> 1]];

    let left = [];
    let right = [];
    for (let i = 0; i < sorted.length; i += 1) {
      const index = sorted[i];
      if (channelValues[index] < pivot) left.push(index);
      else right.push(index);
    }
    if (left.length === 0 || right.length === 0) {
      left = [];
      right = [];
      for (let i = 0; i < sorted.length; i += 1) {
        const index = sorted[i];
        if (channelValues[index] <= pivot) left.push(index);
        else right.push(index);
      }
    }
    if (left.length === 0 || right.length === 0) break;

    boxes.splice(
      target,
      1,
      makeBox(left, reds, greens, blues),
      makeBox(right, reds, greens, blues),
    );
  }

  const colors = boxes.map((box) => {
    let sumR = 0;
    let sumG = 0;
    let sumB = 0;
    for (let i = 0; i < box.indices.length; i += 1) {
      const index = box.indices[i];
      sumR += reds[index];
      sumG += greens[index];
      sumB += blues[index];
    }
    const count = box.indices.length;
    const r = Math.round(sumR / count);
    const g = Math.round(sumG / count);
    const b = Math.round(sumB / count);
    return {
      hex: hexFromRgb(r, g, b),
      r,
      g,
      b,
      share: count / opaqueCount,
      lstar: lstarFromRgb(r, g, b),
      temperature: temperatureOf(r, g, b),
    };
  });

  colors.sort((a, b) => {
    if (b.share !== a.share) return b.share - a.share;
    if (a.hex < b.hex) return -1;
    if (a.hex > b.hex) return 1;
    return 0;
  });

  return colors;
}
