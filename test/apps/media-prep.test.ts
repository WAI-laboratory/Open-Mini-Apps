import {
  clampRect,
  fileName,
  fitWithin,
  initialRect,
  MIN_SIZE,
  moveRect,
  outputSize,
  rectFromPoints,
  resizeRect,
} from '../../apps/media-prep/src/crop.js';
import {
  compressName,
  compressionStats,
  FORMATS,
  formatBytes,
  formatInfo,
  normalizeQuality,
  QUALITY_DEFAULT,
  QUALITY_MAX,
  QUALITY_MIN,
  qualityFraction,
  scaledSize,
} from '../../apps/media-prep/src/compress.js';

const bounds = { width: 4000, height: 3000 };
const round = (value: number) => Math.round(value * 1000) / 1000;
const tidy = (rect: { x: number; y: number; w: number; h: number }) => ({
  x: round(rect.x),
  y: round(rect.y),
  w: round(rect.w),
  h: round(rect.h),
});

describe('Media Prep crop', () => {
  test('fits a preview inside the stage and reports the scale', () => {
    const fit = (size: any, box: any) => {
      const result = fitWithin(size, box);
      return { width: round(result.width), height: round(result.height), scale: round(result.scale) };
    };
    expect(fit({ width: 4000, height: 3000 }, { width: 400, height: 400 })).toEqual({ width: 400, height: 300, scale: 0.1 });
    expect(fit({ width: 1000, height: 2000 }, { width: 300, height: 600 })).toEqual({ width: 300, height: 600, scale: 0.3 });
    expect(fit({ width: 900, height: 600 }, { width: 300, height: 300 })).toEqual({ width: 300, height: 200, scale: 0.333 });
    expect(fitWithin({ width: 0, height: 10 }, { width: 100, height: 100 })).toEqual({ width: 0, height: 0, scale: 0 });
  });

  test('starts from the whole image or a centered ratio', () => {
    expect(tidy(initialRect(bounds))).toEqual({ x: 0, y: 0, w: 4000, h: 3000 });
    expect(tidy(initialRect(bounds, 1))).toEqual({ x: 500, y: 0, w: 3000, h: 3000 });
    expect(tidy(initialRect(bounds, 16 / 9))).toEqual({ x: 0, y: 375, w: 4000, h: 2250 });
    expect(tidy(initialRect({ width: 600, height: 900 }, 1))).toEqual({ x: 0, y: 150, w: 600, h: 600 });
    expect(tidy(initialRect({ width: 0, height: 0 }))).toEqual({ x: 0, y: 0, w: 0, h: 0 });
  });

  test('keeps a crop inside the image', () => {
    expect(tidy(clampRect({ x: -50, y: 2900, w: 1000, h: 300 }, bounds))).toEqual({ x: 0, y: 2700, w: 1000, h: 300 });
    expect(tidy(clampRect({ x: 100, y: 100, w: 5000, h: 4000 }, bounds))).toEqual({ x: 0, y: 0, w: 4000, h: 3000 });
    expect(tidy(clampRect({ x: 10, y: 20, w: 800, h: 600 }, bounds))).toEqual({ x: 10, y: 20, w: 800, h: 600 });
  });

  test('moves a crop and stops at the edges', () => {
    const rect = { x: 1000, y: 1000, w: 1000, h: 500 };
    expect(tidy(moveRect(rect, -2000, 0, bounds))).toEqual({ x: 0, y: 1000, w: 1000, h: 500 });
    expect(tidy(moveRect(rect, 5000, 5000, bounds))).toEqual({ x: 3000, y: 2500, w: 1000, h: 500 });
    expect(tidy(moveRect(rect, 100, -100, bounds))).toEqual({ x: 1100, y: 900, w: 1000, h: 500 });
  });

  test('resizes by the dragged corner', () => {
    const rect = { x: 1000, y: 1000, w: 2000, h: 1000 };
    expect(tidy(resizeRect(rect, 'se', 3500, 2500, bounds))).toEqual({ x: 1000, y: 1000, w: 2500, h: 1500 });
    expect(tidy(resizeRect(rect, 'nw', 500, 700, bounds))).toEqual({ x: 500, y: 700, w: 2500, h: 1300 });
    expect(tidy(resizeRect(rect, 'ne', 3200, 400, bounds))).toEqual({ x: 1000, y: 400, w: 2200, h: 1600 });
    expect(tidy(resizeRect(rect, 'sw', 400, 2600, bounds))).toEqual({ x: 400, y: 1000, w: 2600, h: 1600 });
  });

  test('keeps the ratio while resizing', () => {
    const rect = { x: 1000, y: 1000, w: 1000, h: 1000 };
    expect(tidy(resizeRect(rect, 'se', 2000, 4000, bounds, 1))).toEqual({ x: 1000, y: 1000, w: 2000, h: 2000 });
    expect(tidy(resizeRect(rect, 'se', 2000, 1500, bounds, 16 / 9))).toEqual({ x: 1000, y: 1000, w: 1000, h: 562.5 });
    expect(tidy(resizeRect(rect, 'nw', 900, 900, bounds, 4 / 3))).toEqual({ x: 533.333, y: 900, w: 1466.667, h: 1100 });
  });

  test('does not flip past the fixed corner', () => {
    const rect = { x: 1000, y: 1000, w: 2000, h: 2000 };
    expect(tidy(resizeRect(rect, 'se', 0, 0, bounds))).toEqual({ x: 1000, y: 1000, w: MIN_SIZE, h: MIN_SIZE });
    expect(tidy(resizeRect(rect, 'nw', 4000, 3000, bounds))).toEqual({ x: 2984, y: 2984, w: MIN_SIZE, h: MIN_SIZE });
  });

  test('draws a new crop from the anchor to the pointer', () => {
    expect(tidy(rectFromPoints({ x: 3000, y: 2000 }, { x: 1000, y: 1500 }, bounds))).toEqual({ x: 1000, y: 1500, w: 2000, h: 500 });
    expect(tidy(rectFromPoints({ x: 1000, y: 1000 }, { x: 2000, y: 1600 }, bounds))).toEqual({ x: 1000, y: 1000, w: 1000, h: 600 });
    expect(tidy(rectFromPoints({ x: 1000, y: 1000 }, { x: 2000, y: 1000 }, bounds, 1))).toEqual({ x: 1000, y: 1000, w: 1000, h: 1000 });
    expect(tidy(rectFromPoints({ x: 3900, y: 2900 }, { x: 8000, y: 8000 }, bounds))).toEqual({ x: 3900, y: 2900, w: 100, h: 100 });
  });

  test('rounds the output and caps its long edge', () => {
    expect(outputSize({ x: 0, y: 0, w: 4000, h: 3000 }, 2048)).toEqual({ width: 2048, height: 1536 });
    expect(outputSize({ x: 0, y: 0, w: 800, h: 600 }, 4096)).toEqual({ width: 800, height: 600 });
    expect(outputSize({ x: 0, y: 0, w: 100.4, h: 50.6 }, 4096)).toEqual({ width: 100, height: 51 });
    expect(outputSize({ x: 0, y: 0, w: 0, h: 0 }, 4096)).toEqual({ width: 1, height: 1 });
  });

  test('names the saved file after the format', () => {
    expect(fileName('jpeg', new Date(2026, 11, 14, 15, 30))).toBe('media-prep-20261214-1530.jpg');
    expect(fileName('png', new Date(2026, 0, 2, 9, 5))).toBe('media-prep-20260102-0905.png');
    expect(fileName('webp', new Date(2026, 5, 1, 8, 7))).toBe('media-prep-20260601-0807.webp');
    expect(fileName('avif', new Date(2026, 5, 1, 8, 7))).toBe('media-prep-20260601-0807.avif');
  });
});

describe('Media Prep compression', () => {
  test('maps format ids to mime types, extensions and lossy flags', () => {
    expect(FORMATS.map((format: any) => format.id)).toEqual(['jpeg', 'png', 'webp', 'avif']);
    expect(formatInfo('webp')).toMatchObject({ mime: 'image/webp', ext: 'webp', lossy: true });
    expect(formatInfo('png')).toMatchObject({ mime: 'image/png', ext: 'png', lossy: false });
    expect(formatInfo('avif')).toMatchObject({ mime: 'image/avif', ext: 'avif', lossy: true });
    expect(formatInfo('unknown')).toMatchObject({ id: 'jpeg', mime: 'image/jpeg' });
  });

  test('clamps quality to an integer 10–100', () => {
    expect(normalizeQuality(80)).toBe(80);
    expect(normalizeQuality('65')).toBe(65);
    expect(normalizeQuality(2)).toBe(QUALITY_MIN);
    expect(normalizeQuality(400)).toBe(QUALITY_MAX);
    expect(normalizeQuality(79.6)).toBe(80);
    expect(normalizeQuality('')).toBe(QUALITY_DEFAULT);
    expect(normalizeQuality(undefined)).toBe(QUALITY_DEFAULT);
    expect(qualityFraction(80)).toBe(0.8);
    expect(qualityFraction(250)).toBe(1);
  });

  test('fits an image under a long edge without upscaling', () => {
    expect(scaledSize(4000, 3000, 2048)).toEqual({ width: 2048, height: 1536 });
    expect(scaledSize(3000, 4000, 2048)).toEqual({ width: 1536, height: 2048 });
    expect(scaledSize(800, 600, 0)).toEqual({ width: 800, height: 600 });
    expect(scaledSize(800, 600, 2048)).toEqual({ width: 800, height: 600 });
    expect(scaledSize(1001, 667, 800)).toEqual({ width: 800, height: 533 });
    expect(scaledSize(0, 100, 800)).toEqual({ width: 0, height: 0 });
    expect(scaledSize(NaN, 100)).toEqual({ width: 0, height: 0 });
  });

  test('formats byte sizes the way the summary reads', () => {
    expect(formatBytes(0)).toBe('0 B');
    expect(formatBytes(820)).toBe('820 B');
    expect(formatBytes(240_000)).toBe('234 KB');
    expect(formatBytes(1_842_000)).toBe('1.8 MB');
    expect(formatBytes(-5)).toBe('0 B');
  });

  test('reports saved bytes and percent, including growth', () => {
    expect(compressionStats(1_000_000, 250_000)).toEqual({ savedBytes: 750_000, percent: 75 });
    expect(compressionStats(1_000_000, 1_500_000)).toEqual({ savedBytes: -500_000, percent: -50 });
    expect(compressionStats(1_000_000, 1_000_000)).toEqual({ savedBytes: 0, percent: 0 });
    expect(compressionStats(0, 500)).toEqual({ savedBytes: -500, percent: 0 });
    expect(compressionStats(undefined, 500)).toEqual({ savedBytes: -500, percent: 0 });
  });

  test('names compressed copies from the source stem and format', () => {
    const date = new Date(2026, 11, 14, 15, 30);
    expect(compressName('IMG_2041.JPG', 'jpeg', date)).toBe('IMG_2041-compressed.jpg');
    expect(compressName('holiday.heic', 'webp', date)).toBe('holiday-compressed.webp');
    expect(compressName('photo.png', 'avif', date, 2)).toBe('photo-2-compressed.avif');
    expect(compressName('', 'webp', date)).toBe('media-prep-20261214-1530-compressed.webp');
    expect(compressName('', 'webp', date, 3)).toBe('media-prep-20261214-1530-3-compressed.webp');
    expect(compressName('C:\\fakepath\\a:b?.jpg', 'png', date)).toBe('a-b-compressed.png');
  });
});
