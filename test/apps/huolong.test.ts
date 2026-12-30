import {
  BODY_STOPS,
  PALETTES,
  PALETTE_ORDER,
  bloomProgress,
  bodyColor,
  bodyRadius,
  clamp,
  colorFor,
  createDragon,
  createInkGrid,
  followChain,
  mixHex,
  rescaleDragon,
  rgba,
  seededRandom,
  shadeHex,
  stepDragon,
  wrapAngle,
} from '../../apps/huolong/src/dragon.js';

describe('Huolong ink grid', () => {
  test('a grid covers the viewport and maps points to cells', () => {
    const grid = createInkGrid(390, 844, 40);
    expect(grid.cols).toBe(10);
    expect(grid.rows).toBe(22);
    expect(grid.count()).toBe(0);
    expect(grid.nearest(10, 10)).toBeNull();
    expect(grid.cellOf(85, 125)).toEqual([2, 3]);
    expect(grid.cellOf(-5, 9999)).toEqual([0, 21]);
  });

  test('marking strokes fills cells, nearest finds the closest and take drains it', () => {
    const grid = createInkGrid(400, 400, 40);
    grid.markSegment(20, 20, 360, 20);
    const total = grid.count();
    expect(total).toBeGreaterThan(5);
    expect(grid.has(0, 0)).toBe(true);
    const nearest = grid.nearest(30, 30);
    expect(nearest).not.toBeNull();
    expect(nearest!.distance).toBeLessThan(40);
    expect(nearest!.row).toBe(0);
    expect(grid.takeCell(nearest!.col, nearest!.row)).toBe(true);
    expect(grid.count()).toBe(total - 1);
    expect(grid.takeAt(20, 20)).toBe(true);
    while (grid.count() > 0) {
      const spot = grid.nearest(200, 200)!;
      expect(grid.takeCell(spot.col, spot.row)).toBe(true);
    }
    expect(grid.nearest(200, 200)).toBeNull();
    expect(grid.takeAt(20, 20)).toBe(false);
    grid.mark(100, 100);
    expect(grid.count()).toBe(1);
    grid.clear();
    expect(grid.count()).toBe(0);
    expect(grid.nearest(100, 100)).toBeNull();
  });

  test('snapshot and restore bring a cleared ink map back', () => {
    const grid = createInkGrid(400, 400, 40);
    grid.markSegment(20, 20, 300, 20);
    const total = grid.count();
    const snap = grid.snapshot();
    expect(snap.total).toBe(total);
    grid.clear();
    expect(grid.count()).toBe(0);
    // A snapshot cannot be corrupted by later edits to the grid.
    grid.mark(200, 200);
    expect(grid.restore(snap)).toBe(true);
    expect(grid.count()).toBe(total);
    expect(grid.has(0, 0)).toBe(true);
    expect(grid.has(5, 5)).toBe(false);
    expect(grid.restore(null)).toBe(false);
    expect(grid.restore({ marks: new Uint32Array(2), total: 3 })).toBe(false);
    expect(grid.count()).toBe(total);
  });

  test('nearest respects a maximum distance', () => {
    const grid = createInkGrid(400, 400, 40);
    grid.mark(200, 200);
    expect(grid.nearest(0, 0)).not.toBeNull();
    expect(grid.nearest(0, 0, 100)).toBeNull();
    expect(grid.nearest(0, 0, 400)).not.toBeNull();
  });
});

describe('Huolong dragon motion', () => {
  test('createDragon lays out an evenly spaced chain behind the head', () => {
    const dragon = createDragon(200, 100, 12, 8);
    expect(dragon.points).toHaveLength(12);
    expect(dragon.points[0]).toEqual({ x: 200, y: 100 });
    for (let i = 1; i < dragon.points.length; i += 1) {
      const a = dragon.points[i - 1];
      const b = dragon.points[i];
      expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeCloseTo(8, 5);
    }
  });

  test('followChain keeps spacing after the head wanders', () => {
    const dragon = createDragon(200, 100, 15, 9);
    dragon.x = 260;
    dragon.y = 40;
    followChain(dragon);
    expect(dragon.points[0]).toEqual({ x: 260, y: 40 });
    for (let i = 1; i < dragon.points.length; i += 1) {
      const a = dragon.points[i - 1];
      const b = dragon.points[i];
      expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeCloseTo(9, 5);
    }
  });

  test('stepDragon turns toward its target, moves, and stays inside the page', () => {
    const dragon = createDragon(100, 100, 10, 8);
    dragon.angle = 0;
    expect(dragon.x).toBe(100);
    stepDragon(dragon, { x: 100, y: 300 }, 0.016, { width: 390, height: 844, speed: 200, turn: 3 });
    expect(dragon.angle).toBeGreaterThan(0);
    expect(dragon.angle).toBeLessThanOrEqual(0.05);
    for (let i = 0; i < 200; i += 1) stepDragon(dragon, { x: 100, y: 300 }, 0.05, { width: 390, height: 844, speed: 200, turn: 3 });
    expect(dragon.y).toBeGreaterThan(120);
    expect(dragon.x).toBeGreaterThanOrEqual(16);
    expect(dragon.x).toBeLessThanOrEqual(390 - 16);
    expect(Number.isFinite(dragon.angle)).toBe(true);

    const corner = createDragon(380, 10, 6, 8);
    stepDragon(corner, { x: 380, y: -400 }, 0.5, { width: 390, height: 844, speed: 400, turn: 3 });
    expect(corner.y).toBeGreaterThanOrEqual(16);
    expect(corner.x).toBeLessThanOrEqual(390 - 16);
  });

  test('boost makes the dragon faster and then wears off', () => {
    const calm = createDragon(200, 400, 8, 8);
    const eager = createDragon(200, 400, 8, 8);
    eager.boost = 1;
    for (let i = 0; i < 30; i += 1) {
      stepDragon(calm, { x: 380, y: 400 }, 0.03, { width: 800, height: 800, speed: 180, turn: 3 });
      stepDragon(eager, { x: 380, y: 400 }, 0.03, { width: 800, height: 800, speed: 180, turn: 3 });
    }
    expect(eager.speed).toBeGreaterThan(calm.speed);
    for (let i = 0; i < 80; i += 1) stepDragon(eager, { x: 380, y: 400 }, 0.05, { width: 800, height: 800, speed: 180, turn: 3 });
    expect(eager.boost).toBe(0);
  });

  test('rescaleDragon keeps the head still and stretches the body', () => {
    const dragon = createDragon(150, 200, 8, 8);
    rescaleDragon(dragon, 12);
    expect(dragon.spacing).toBe(12);
    expect(dragon.points[0]).toEqual({ x: 150, y: 200 });
    const second = dragon.points[1];
    expect(Math.hypot(second.x - 150, second.y - 200)).toBeCloseTo(12, 5);
  });

  test('body tapers from head to tail and the colour runs hot to dark', () => {
    const radii = [];
    for (let i = 0; i < 30; i += 1) radii.push(bodyRadius(i, 30, 12));
    expect(radii[0]).toBe(12);
    for (let i = 1; i < radii.length; i += 1) expect(radii[i]).toBeLessThanOrEqual(radii[i - 1]);
    expect(radii[29]).toBeLessThan(0.6);
    expect(bodyRadius(0, 1, 12)).toBe(12);

    expect(bodyColor(0)).toBe(BODY_STOPS[0][1]);
    expect(bodyColor(1)).toBe(BODY_STOPS[BODY_STOPS.length - 1][1]);
    expect(bodyColor(0.45)).toBe(mixHex(BODY_STOPS[1][1], BODY_STOPS[2][1], 0.5));
    expect(bodyColor(-1)).toBe(BODY_STOPS[0][1]);
    expect(bodyColor(9)).toBe(BODY_STOPS[BODY_STOPS.length - 1][1]);
  });
});

describe('Huolong colour and bloom helpers', () => {
  test('palettes are complete and colourFor walks each palette cyclically', () => {
    expect(PALETTE_ORDER).toEqual(['ember', 'blossom', 'tide', 'autumn']);
    for (const id of PALETTE_ORDER) {
      expect(PALETTES[id].length).toBeGreaterThanOrEqual(5);
      for (const hex of PALETTES[id]) expect(hex).toMatch(/^#[0-9a-f]{6}$/i);
    }
    expect(colorFor('tide', 0)).toBe(PALETTES.tide[0]);
    expect(colorFor('tide', PALETTES.tide.length)).toBe(PALETTES.tide[0]);
    expect(colorFor('tide', -1)).toBe(PALETTES.tide[PALETTES.tide.length - 1]);
    expect(colorFor('unknown', 0)).toBe(PALETTES.ember[0]);
  });

  test('hex helpers mix, shade and print rgba', () => {
    expect(mixHex('#000000', '#ffffff', 0.5)).toBe('#808080');
    expect(mixHex('#ff0000', '#0000ff', 1)).toBe('#0000ff');
    expect(shadeHex('#808080', 2)).toBe('#ffffff');
    expect(shadeHex('#808080', 0)).toBe('#000000');
    expect(rgba('#336699', 0.5)).toBe('rgba(51,102,153,0.500)');
    expect(rgba('#336699', 4)).toBe('rgba(51,102,153,1.000)');
    expect(clamp(-2, 0, 5)).toBe(0);
    expect(wrapAngle(Math.PI * 3)).toBeCloseTo(Math.PI, 5);
  });

  test('bloomProgress eases out and clamps', () => {
    expect(bloomProgress(0, 2)).toBe(0);
    expect(bloomProgress(1, 2)).toBeCloseTo(0.875, 6);
    expect(bloomProgress(2, 2)).toBe(1);
    expect(bloomProgress(5, 2)).toBe(1);
    expect(bloomProgress(0.5, 2)).toBeGreaterThan(0.5);
  });

  test('seededRandom is repeatable', () => {
    const a = seededRandom(123);
    const b = seededRandom(123);
    for (let i = 0; i < 5; i += 1) {
      const value = a();
      expect(value).toBe(b());
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThan(1);
    }
    expect(seededRandom(1)()).not.toBe(seededRandom(2)());
  });
});
