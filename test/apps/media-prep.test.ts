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
  });
});
