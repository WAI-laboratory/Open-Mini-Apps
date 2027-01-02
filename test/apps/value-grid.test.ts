import fs from 'fs';
import path from 'path';
import {
  bandForLstar, bandShares, fitWithin, lstarFromRgb, percentShares,
  posterizeRgba, rgbFromLstar, srgbToLinear, valueGray,
} from '../../apps/value-grid/src/values.js';
import { DIMENSION_LIMITS, cellLabel, convertDimension, formatCompact, gridPlan, parseDimension } from '../../apps/value-grid/src/grid.js';
import { cleanSettings, defaultSettings } from '../../apps/value-grid/src/settings.js';
import { extractPalette, hexFromRgb, temperatureOf } from '../../apps/value-grid/src/palette.js';
import { STRINGS } from '../../apps/value-grid/src/strings.js';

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
test('gridPlan derives rows and cell sizes', () => {
  expect(gridPlan(30, 40, 6)).toEqual({ columns: 6, rows: 8, cellWidth: 5, cellHeight: 5 });
  expect(gridPlan(8, 10, 4)).toEqual({ columns: 4, rows: 5, cellWidth: 2, cellHeight: 2 });
  expect(gridPlan(30, 40, 99)).toMatchObject({ columns: 12 });
  expect(gridPlan(30, 40, 1)).toMatchObject({ columns: 2 });
  expect(gridPlan(30, 400, 6)?.rows).toBe(40);
  expect(gridPlan(0, 10, 4)).toBeNull();
  expect(gridPlan(10, NaN, 4)).toBeNull();
});
test('labels and dimensions', () => {
  expect(cellLabel(0, 0)).toBe('A1');
  expect(cellLabel(1, 0)).toBe('B1');
  expect(cellLabel(2, 1)).toBe('C2');
  expect(cellLabel(26, 0)).toBe('AA1');
  expect(parseDimension(' 20,5 ', 'cm')).toBe(20.5);
  expect(parseDimension('1', 'in')).toBeNull();
  expect(parseDimension('501', 'cm')).toBeNull();
  expect(parseDimension('abc', 'cm')).toBeNull();
  expect(parseDimension('20', 'toString')).toBeNull();
  expect(parseDimension('20', 'constructor')).toBeNull();
  expect(DIMENSION_LIMITS.cm.max).toBe(500);
  expect(convertDimension(8, 'in', 'cm')).toBe(20.32);
  expect(convertDimension(20.32, 'cm', 'in')).toBe(8);
  expect(convertDimension(200, 'in', 'cm')).toBe(500);
  expect(convertDimension(500, 'cm', 'in')).toBe(196.85);
  expect(convertDimension(10, 'cm', 'toString')).toBe(10);
  expect(formatCompact(2.0)).toBe('2');
  expect(formatCompact(2.5)).toBe('2.5');
  expect(formatCompact(1.3333)).toBe('1.33');
  expect(formatCompact(-0)).toBe('0');
});
test('settings defaults and repair', () => {
  expect(defaultSettings('us')).toEqual({ tab: 'values', valueSteps: 4, squint: 0, unit: 'in', canvasWidth: 8, canvasHeight: 10, gridColumns: 4 });
  expect(defaultSettings('metric')).toMatchObject({ unit: 'cm', canvasWidth: 30, canvasHeight: 40, gridColumns: 6 });
  for (const raw of [undefined, null, 'x', {}]) {
    expect(cleanSettings(raw, 'us')).toEqual(defaultSettings('us'));
  }
  expect(cleanSettings({ valueSteps: 99, squint: -4, unit: 'ft', canvasWidth: -1, gridColumns: 1 }, 'us')).toEqual({
    tab: 'values', valueSteps: 8, squint: 0, unit: 'in', canvasWidth: 8, canvasHeight: 10, gridColumns: 2,
  });
  expect(cleanSettings({ valueSteps: 99 }, 'us').valueSteps).toBe(8);
  expect(cleanSettings({ gridColumns: 1 }, 'us').gridColumns).toBe(2);
  const saved = { tab: 'grid', valueSteps: 6, squint: 3, unit: 'cm', canvasWidth: 40, canvasHeight: 50, gridColumns: 8 };
  expect(cleanSettings(saved, 'us')).toEqual(saved);
  expect(cleanSettings({ unit: 'cm' }, 'us')).toMatchObject({ unit: 'cm', canvasWidth: 30, canvasHeight: 40, gridColumns: 6 });
  expect(cleanSettings({ valueSteps: 1, squint: 12, gridColumns: 99 }, 'us')).toMatchObject({ valueSteps: 2, squint: 10, gridColumns: 12 });
  expect(cleanSettings({ unit: 'in', canvasWidth: 500 }, 'us')).toMatchObject({ canvasWidth: 8, canvasHeight: 10 });
});
const rgbaPixels = (list: Array<[number, number, number, number?]>) => {
  const out = new Uint8ClampedArray(list.length * 4);
  list.forEach(([r, g, b, a = 255], i) => out.set([r, g, b, a], i * 4));
  return out;
};
test('hex and temperature classification', () => {
  expect(hexFromRgb(217, 74, 43)).toBe('#d94a2b');
  expect(hexFromRgb(0, 0, 0)).toBe('#000000');
  expect(temperatureOf(217, 74, 43)).toBe('warm');
  expect(temperatureOf(230, 162, 60)).toBe('warm');
  expect(temperatureOf(43, 95, 217)).toBe('cool');
  expect(temperatureOf(47, 163, 107)).toBe('cool');
  expect(temperatureOf(128, 128, 128)).toBe('neutral');
  expect(temperatureOf(138, 133, 127)).toBe('neutral');
});
test('extractPalette handles solid, weighted, quadrants, limits and empties', () => {
  const solid = extractPalette(new Uint8ClampedArray(64).fill(255), 6);
  expect(solid).toHaveLength(1);
  expect(solid[0]).toMatchObject({ hex: '#ffffff', share: 1 });
  expect(solid[0].lstar).toBeCloseTo(100, 3);

  const weighted = extractPalette(rgbaPixels([
    ...Array.from({ length: 3 }, () => [255, 0, 0] as [number, number, number]),
    [0, 0, 255],
  ]));
  expect(weighted).toHaveLength(2);
  expect(weighted.map((c) => c.hex)).toEqual(['#ff0000', '#0000ff']);
  expect(weighted.map((c) => c.share)).toEqual([0.75, 0.25]);

  const quad = rgbaPixels([
    ...Array.from({ length: 25 }, () => [255, 0, 0] as [number, number, number]),
    ...Array.from({ length: 25 }, () => [0, 255, 0] as [number, number, number]),
    ...Array.from({ length: 25 }, () => [0, 0, 255] as [number, number, number]),
    ...Array.from({ length: 25 }, () => [255, 255, 255] as [number, number, number]),
  ]);
  const four = extractPalette(quad);
  expect(four).toHaveLength(4);
  expect(four.every((c) => Math.abs(c.share - 0.25) < 1e-9)).toBe(true);
  expect(extractPalette(quad, 2)).toHaveLength(2);
  expect(extractPalette(quad, 2).reduce((sum, c) => sum + c.share, 0)).toBeCloseTo(1, 9);
  expect(JSON.stringify(extractPalette(quad))).toBe(JSON.stringify(extractPalette(quad)));

  expect(extractPalette(rgbaPixels([[255, 0, 0, 0], [0, 0, 0, 20]]))).toEqual([]);
  const one = extractPalette(rgbaPixels([[12, 34, 56]]));
  expect(one).toHaveLength(1);
  expect(one[0].share).toBe(1);
  expect(Number.isFinite(one[0].lstar)).toBe(true);
});
test('all 11 locales have the same keys and placeholders', () => {
  const locales = ['en', 'ko', 'ja', 'zh-Hans', 'zh-Hant', 'fr', 'es', 'pt-BR', 'ru', 'nl', 'ar'];
  expect(Object.keys(STRINGS).sort()).toEqual([...locales].sort());
  const keys = Object.keys(STRINGS.en).sort();
  const ph = (s: string) => (s.match(/\{\w+\}/g) || []).sort();
  for (const locale of locales) {
    const table = (STRINGS as Record<string, Record<string, string>>)[locale];
    expect(Object.keys(table).sort()).toEqual(keys);
    for (const key of keys) {
      expect(table[key].trim().length).toBeGreaterThan(0);
      expect(ph(table[key])).toEqual(ph(STRINGS.en[key]));
    }
  }
});
test('manifest localizes every store field in all 11 locales', () => {
  const locales = ['en', 'ko', 'ja', 'zh-Hans', 'zh-Hant', 'fr', 'es', 'pt-BR', 'ru', 'nl', 'ar'];
  const manifest = JSON.parse(
    fs.readFileSync(path.join(__dirname, '../../apps/value-grid/miniapp.json'), 'utf8'),
  );
  const expected = [...locales].sort();
  for (const field of ['name', 'subtitle', 'description', 'releaseNotes']) {
    expect(Object.keys(manifest[field]).sort()).toEqual(expected);
    for (const locale of locales) {
      expect(typeof manifest[field][locale]).toBe('string');
      expect(manifest[field][locale].trim().length).toBeGreaterThan(0);
    }
  }
  expect(Object.keys(manifest.privacy.summary).sort()).toEqual(expected);
  for (const locale of locales) {
    expect(typeof manifest.privacy.summary[locale]).toBe('string');
    expect(manifest.privacy.summary[locale].trim().length).toBeGreaterThan(0);
    expect(manifest.name[locale].length).toBeLessThanOrEqual(30);
  }
  expect(manifest.id).toBe('com.sobabear.value-grid');
  expect(manifest.slug).toBe('value-grid');
  expect(manifest.category).toBe('utilities');
  expect(manifest.runtime).toBe(4);
  expect(manifest.hosts).toEqual(['snapnote-ios', 'openminiapp-android']);
  expect(manifest.minimumHostVersion).toBe('8.14.2');
  expect(manifest.hostVersions).toEqual({ 'snapnote-ios': '8.14.2', 'openminiapp-android': '1.3.0' });
  expect(manifest.permissions).toEqual(['media.pick', 'media.read', 'files.export']);
  expect(manifest.network).toEqual([]);
  expect(manifest.offline).toBe('full');
  expect(manifest.ageRating).toBe('4+');
  expect(manifest.icon).toEqual({ symbol: 'square.grid.2x2', tint: '#9A4A1E' });
  expect(manifest.privacy.collectsData).toBe(false);
  expect(manifest.status).toBe('published');
});
