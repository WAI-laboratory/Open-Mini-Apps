import {
  DEFAULT_FPS,
  FPS_OPTIONS,
  MAX_FRAMES,
  PAGE_SIZE,
  SHEET_CELL,
  SHEET_GAP,
  addFrameState,
  clampIndex,
  cleanFps,
  cleanProject,
  frameAt,
  removeFrameState,
  sheetFilename,
  sheetLayout,
} from '../../apps/flipbook/src/flipbook.js';
import { STRINGS } from '../../apps/flipbook/src/strings.js';

describe('Flipbook settings', () => {
  test('cleanFps accepts only the four offered frame rates', () => {
    expect(FPS_OPTIONS).toEqual([6, 8, 12, 15]);
    expect(cleanFps(12)).toBe(12);
    expect(cleanFps('15')).toBe(15);
    expect(cleanFps(60)).toBe(DEFAULT_FPS);
    expect(cleanFps(null)).toBe(DEFAULT_FPS);
  });

  test('clampIndex keeps indexes inside the flipbook', () => {
    expect(clampIndex(-3, 4)).toBe(0);
    expect(clampIndex(2, 4)).toBe(2);
    expect(clampIndex(9, 4)).toBe(3);
    expect(clampIndex(NaN, 4)).toBe(0);
    expect(clampIndex(2, 0)).toBe(0);
    expect(clampIndex(1.9, 4)).toBe(1);
  });
});

describe('Flipbook playback timing', () => {
  test('frameAt loops through the frames at the chosen rate', () => {
    expect(frameAt(0, 8, 4)).toBe(0);
    expect(frameAt(124, 8, 4)).toBe(0);
    expect(frameAt(125, 8, 4)).toBe(1);
    expect(frameAt(250, 8, 4)).toBe(2);
    expect(frameAt(499, 8, 4)).toBe(3);
    expect(frameAt(500, 8, 4)).toBe(0);
    expect(frameAt(1000, 8, 4)).toBe(0);
  });

  test('faster rates advance sooner and bad input stays on the first frame', () => {
    expect(frameAt(200, 15, 4)).toBe(3);
    expect(frameAt(200, 6, 4)).toBe(1);
    expect(frameAt(-50, 8, 4)).toBe(0);
    expect(frameAt(NaN, 8, 4)).toBe(0);
    expect(frameAt(500, 8, 0)).toBe(0);
  });
});

describe('Flipbook frames', () => {
  test('adding a frame inserts a copy after the current one', () => {
    expect(addFrameState(0, 1)).toEqual({ count: 2, index: 1 });
    expect(addFrameState(2, 5)).toEqual({ count: 6, index: 3 });
    expect(addFrameState(99, 5)).toEqual({ count: 6, index: 5 });
  });

  test('adding stops at the frame limit', () => {
    expect(addFrameState(MAX_FRAMES - 1, MAX_FRAMES)).toBeNull();
    expect(addFrameState(0, MAX_FRAMES + 3)).toBeNull();
  });

  test('removing a frame keeps a sensible current frame', () => {
    expect(removeFrameState(1, 4)).toEqual({ count: 3, index: 1 });
    expect(removeFrameState(3, 4)).toEqual({ count: 3, index: 2 });
    expect(removeFrameState(0, 2)).toEqual({ count: 1, index: 0 });
    expect(removeFrameState(0, 1)).toEqual({ count: 1, index: 0 });
    expect(removeFrameState(99, 4)).toEqual({ count: 3, index: 2 });
  });

  test('cleanProject keeps valid PNG frames and repairs the rest', () => {
    const png = 'data:image/png;base64,AAAA';
    const cleaned = cleanProject({
      fps: 15,
      onion: false,
      active: 9,
      frames: [png, 'https://example.com/x.png', 7, png],
    });
    expect(cleaned).toEqual({ fps: 15, onion: false, active: 1, frames: [png, png] });
  });

  test('cleanProject rejects empty or broken projects', () => {
    expect(cleanProject(null)).toBeNull();
    expect(cleanProject({ frames: [] })).toBeNull();
    expect(cleanProject({ frames: ['not-an-image'] })).toBeNull();
    expect(cleanProject('nope')).toBeNull();
  });

  test('cleanProject truncates to the frame limit and defaults flags', () => {
    const png = 'data:image/png;base64,AAAA';
    const many = Array.from({ length: MAX_FRAMES + 4 }, () => png);
    const cleaned = cleanProject({ frames: many, active: 11 });
    expect(cleaned.frames).toHaveLength(MAX_FRAMES);
    expect(cleaned.fps).toBe(DEFAULT_FPS);
    expect(cleaned.onion).toBe(true);
    expect(cleaned.active).toBe(MAX_FRAMES - 1);
  });
});

describe('Flipbook sprite sheet', () => {
  test('a single frame is one cell with a gap all around', () => {
    const layout = sheetLayout(1);
    expect(layout.cols).toBe(1);
    expect(layout.rows).toBe(1);
    expect(layout.width).toBe(SHEET_CELL + SHEET_GAP * 2);
    expect(layout.height).toBe(SHEET_CELL + SHEET_GAP * 2);
    expect(layout.positions[0]).toEqual({ index: 0, col: 0, row: 0, x: SHEET_GAP, y: SHEET_GAP });
  });

  test('four frames make a 2 by 2 grid and five frames make 3 by 2', () => {
    const four = sheetLayout(4);
    expect(four.cols).toBe(2);
    expect(four.rows).toBe(2);
    expect(four.positions[3]).toEqual({
      index: 3,
      col: 1,
      row: 1,
      x: SHEET_GAP + (SHEET_CELL + SHEET_GAP),
      y: SHEET_GAP + (SHEET_CELL + SHEET_GAP),
    });
    const five = sheetLayout(5);
    expect(five.cols).toBe(3);
    expect(five.rows).toBe(2);
    expect(five.width).toBe(3 * SHEET_CELL + 4 * SHEET_GAP);
    expect(five.height).toBe(2 * SHEET_CELL + 3 * SHEET_GAP);
    expect(five.positions[4]).toEqual({
      index: 4,
      col: 1,
      row: 1,
      x: SHEET_GAP + (SHEET_CELL + SHEET_GAP),
      y: SHEET_GAP + (SHEET_CELL + SHEET_GAP),
    });
  });

  test('twelve frames tile without overlapping', () => {
    const layout = sheetLayout(MAX_FRAMES);
    expect(layout.cols).toBe(4);
    expect(layout.rows).toBe(3);
    expect(layout.positions).toHaveLength(MAX_FRAMES);
    const cells = new Set(layout.positions.map((slot: any) => `${slot.col}:${slot.row}`));
    expect(cells.size).toBe(MAX_FRAMES);
    for (const slot of layout.positions) {
      expect(slot.x).toBeGreaterThanOrEqual(0);
      expect(slot.y).toBeGreaterThanOrEqual(0);
      expect(slot.x + layout.cell).toBeLessThanOrEqual(layout.width);
      expect(slot.y + layout.cell).toBeLessThanOrEqual(layout.height);
    }
  });

  test('sheetLayout always returns at least one cell', () => {
    expect(sheetLayout(0).positions).toHaveLength(1);
    expect(sheetLayout(-2).cols).toBe(1);
  });

  test('sheetFilename stamps the date and minute', () => {
    expect(sheetFilename(new Date(2026, 11, 29, 17, 30))).toBe('flipbook-2026-12-29-1730.png');
    expect(sheetFilename(new Date(2027, 0, 3, 9, 5))).toBe('flipbook-2027-01-03-0905.png');
  });

  test('pages are square and strings are complete in both languages', () => {
    expect(PAGE_SIZE).toBe(480);
    const en = Object.keys(STRINGS.en).sort();
    const ko = Object.keys(STRINGS.ko).sort();
    expect(ko).toEqual(en);
    for (const key of en) {
      expect(STRINGS.en[key]).toBeTruthy();
      expect(STRINGS.ko[key]).toBeTruthy();
    }
  });
});
