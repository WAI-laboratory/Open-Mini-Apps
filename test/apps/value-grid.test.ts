import {
  bandForLstar, bandShares, fitWithin, lstarFromRgb, percentShares,
  posterizeRgba, rgbFromLstar, srgbToLinear, valueGray,
} from '../../apps/value-grid/src/values.js';

test('L* endpoints and gray round trip', () => {
  expect(srgbToLinear(0)).toBe(0);
  expect(srgbToLinear(255)).toBeCloseTo(1, 6);
  expect(lstarFromRgb(0, 0, 0)).toBe(0);
  expect(lstarFromRgb(255, 255, 255)).toBeCloseTo(100, 4);
  expect(lstarFromRgb(128, 128, 128)).toBeCloseTo(53.585, 2);
  expect(rgbFromLstar(0)).toBe(0);
  expect(rgbFromLstar(100)).toBe(255);
  expect(Math.abs(rgbFromLstar(50) - 119)).toBeLessThanOrEqual(1);
  expect(lstarFromRgb(valueGray(0, 2), valueGray(0, 2), valueGray(0, 2))).toBeCloseTo(25, 0);
  expect(lstarFromRgb(valueGray(1, 2), valueGray(1, 2), valueGray(1, 2))).toBeCloseTo(75, 0);
});
test('bands clamp and shares are exact', () => {
  expect(bandForLstar(0, 4)).toBe(0);
  expect(bandForLstar(24.9, 4)).toBe(0);
  expect(bandForLstar(25, 4)).toBe(1);
  expect(bandForLstar(100, 4)).toBe(3);
  expect(bandShares([0, 0, 1, 1], 2)).toEqual([0.5, 0.5]);
  expect(bandShares([], 3)).toEqual([0, 0, 0]);
  expect(percentShares([1 / 3, 1 / 3, 1 / 3])).toEqual([34, 33, 33]);
  expect(percentShares([1 / 3, 1 / 3, 1 / 3]).reduce((a, b) => a + b, 0)).toBe(100);
});
test('posterizeRgba produces neutral grays and shares', () => {
  const rgba = new Uint8ClampedArray(4 * 4 * 4); // 4 pixels
  [0, 128, 255, 255].forEach((v, i) => rgba.set([v, v, v, 255], i * 4));
  const out = posterizeRgba(rgba, 4, 1, 2);
  expect(out.data).toHaveLength(16);
  for (let i = 0; i < 4; i += 1) {
    expect(out.data[i * 4]).toBe(out.data[i * 4 + 1]);
    expect(out.data[i * 4 + 1]).toBe(out.data[i * 4 + 2]);
  }
  expect(out.shares[0] + out.shares[1]).toBeCloseTo(1, 9);
});
test('squint blur spreads an isolated dark stripe into more dark share', () => {
  const w = 200, h = 10;
  const data = new Uint8ClampedArray(w * h * 4).fill(255);
  for (let y = 0; y < h; y += 1) for (let x = 90; x < 96; x += 1) data.set([0, 0, 0, 255], (y * w + x) * 4);
  const sharp = posterizeRgba(data, w, h, 2, 0);
  const blurred = posterizeRgba(data, w, h, 2, 10);
  expect(blurred.shares[0]).toBeGreaterThan(sharp.shares[0]);
  expect(blurred.shares[0] + blurred.shares[1]).toBeCloseTo(1, 9);
});
test('fitWithin caps large images without upscaling', () => {
  expect(fitWithin(3200, 1600, 1600)).toEqual({ width: 1600, height: 800 });
  expect(fitWithin(800, 4000, 1600)).toEqual({ width: 320, height: 1600 });
  expect(fitWithin(800, 600, 1600)).toEqual({ width: 800, height: 600 });
  expect(fitWithin(0, 100, 1600)).toBeNull();
  expect(fitWithin(100, 100, 0)).toBeNull();
});
