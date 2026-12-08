import { LEVELS } from '../../apps/photon-lab/src/levels.js';
import { TILES, TRANSITIONS, beamSegments, evaluate, planeReflection, sampleClick, simulate } from '../../apps/photon-lab/src/optics.js';
import {
  boardTiles,
  cropFor,
  move,
  nextLevel,
  place,
  remaining,
  removeAt,
  restoreProgress,
  rotate,
  shouldTurn,
  trayFor,
  viewFor,
} from '../../apps/photon-lab/src/puzzle.js';
import { STRINGS } from '../../apps/photon-lab/src/strings.js';

const solution = (level: any) => level.tiles.filter((t: any) => !t.frozen).map(({ i, j, name, rotation }: any) => ({ i, j, name, rotation }));
const norm = (matrix: Map<string, Map<string, { re: number; im: number }>>, from: string) =>
  [...(matrix.get(from) || new Map()).values()].reduce((sum, z) => sum + z.re * z.re + z.im * z.im, 0);

describe('Photon Lab optics', () => {
  test('mirrors reflect at the right angles', () => {
    expect(planeReflection('>', 1)).toBe('^');
    expect(planeReflection('>', 3)).toBe('v');
    expect(planeReflection('^', 1)).toBe('>');
  });

  test('a beam splitter keeps all the light, split half and half', () => {
    const splitter = TRANSITIONS.thinSplitter[1];
    const row = splitter.get('>|')!;
    expect(norm(splitter, '>|')).toBeCloseTo(1);
    expect([...row.keys()].sort()).toEqual(['>|', '^|']);
    for (const z of row.values()) expect(z.re * z.re + z.im * z.im).toBeCloseTo(0.5);
  });

  test('a filter absorbs half and sugar keeps everything', () => {
    expect(norm(TRANSITIONS.absorber, '>-')).toBeCloseTo(0.5);
    expect(norm(TRANSITIONS.sugarSolution, '>-')).toBeCloseTo(1);
  });

  test('a photon travels straight into a detector', () => {
    const tiles = [
      { i: 0, j: 0, name: 'Source', rotation: 0, frozen: true },
      { i: 3, j: 0, name: 'Detector', rotation: 0, frozen: true },
    ];
    const { history, absorbed } = simulate(tiles, 5, 1);
    expect(history).toHaveLength(4);
    expect(absorbed[3]).toEqual([{ i: 3, j: 0, probability: 1 }]);
    const result = evaluate(tiles, { width: 5, height: 1 });
    expect(result).toMatchObject({ won: true, fed: 1, toFeed: 1 });
    expect(result.detected).toBeCloseTo(1);
  });

  test('a Mach–Zehnder interferometer sends every photon the same way', () => {
    // Source → splitter → two mirrors → splitter. Both paths have the same
    // length, so they interfere: all light leaves the second splitter one way.
    const tiles = [
      { i: 0, j: 2, name: 'Source', rotation: 0, frozen: true },
      { i: 1, j: 2, name: 'ThinSplitter', rotation: 1, frozen: true },
      { i: 1, j: 0, name: 'ThinMirror', rotation: 1, frozen: true },
      { i: 3, j: 2, name: 'ThinMirror', rotation: 1, frozen: true },
      { i: 3, j: 0, name: 'ThinSplitter', rotation: 1, frozen: true },
    ];
    const result = evaluate(tiles, { width: 6, height: 5, feed: 0 });
    const exits = result.absorption.map((a: any) => a.probability);
    expect(exits.reduce((a: number, b: number) => a + b, 0)).toBeCloseTo(1);
    expect(Math.max(...exits)).toBeCloseTo(1);
    // A glass slab in one arm flips which way the light leaves.
    const withGlass = evaluate([...tiles, { i: 1, j: 1, name: 'Glass', rotation: 0, frozen: true }], { width: 6, height: 5, feed: 0 });
    const before = result.absorption.find((a: any) => a.probability > 0.5);
    const after = withGlass.absorption.find((a: any) => a.probability > 0.5);
    expect(after).toBeDefined();
    expect([after!.i, after!.j]).not.toEqual([before!.i, before!.j]);
  });

  test('every level is solved by its own solution and not by an empty board', () => {
    expect(LEVELS).toHaveLength(34);
    for (const level of LEVELS) {
      expect(evaluate(boardTiles(level, solution(level)), level).won).toBe(true);
      expect(evaluate(boardTiles(level, []), level).won).toBe(false);
    }
  });

  test('a chance of setting off the alarm fails the level first', () => {
    const level = LEVELS.find((l: any) => l.id === 5)!;
    // Without the glass, the interference that kept the alarm dark is gone.
    const result = evaluate(boardTiles(level, solution(level).filter((p: any) => p.name !== 'Glass')), level);
    expect(result.won).toBe(false);
    expect(result.reason).toBe('alarm');
    expect(result.alarm).toBeCloseTo(0.5);
  });

  test('one run catches the photon in one place, following the odds', () => {
    const absorption = [
      { i: 1, j: 1, probability: 0.25 },
      { i: 2, j: 2, probability: 0.5 },
    ];
    expect(sampleClick(absorption, () => 0.1)).toBe(absorption[0]);
    expect(sampleClick(absorption, () => 0.6)).toBe(absorption[1]);
    expect(sampleClick(absorption, () => 0.9)).toBeNull();
  });

  test('beam segments merge polarizations', () => {
    const steps = beamSegments([[{ i: 0, j: 0, to: '>-', re: 0.6, im: 0 }, { i: 0, j: 0, to: '>|', re: 0, im: 0.8 }]]);
    expect(steps[0]).toHaveLength(1);
    expect(steps[0][0].intensity).toBeCloseTo(1);
    expect(steps[0][0].horizontal).toBeCloseTo(0.36);
  });
});

describe('Photon Lab board', () => {
  const level = LEVELS[0];

  test('the tray holds the pieces that are not fixed', () => {
    expect(trayFor(level)).toEqual({ ThinMirror: 2 });
  });

  test('pieces go on empty squares inside the table, turn and come back', () => {
    let placed: any[] = [];
    placed = place(level, placed, 'ThinMirror', 4, 3);
    expect(placed).toEqual([{ i: 4, j: 3, name: 'ThinMirror', rotation: 0 }]);
    expect(place(level, placed, 'ThinMirror', 4, 3)).toBe(placed);
    expect(place(level, placed, 'ThinMirror', 2, 3)).toBe(placed); // the source is there
    expect(place(level, placed, 'ThinMirror', 0, 0)).toBe(placed); // outside the shown table
    expect(place(level, placed, 'Glass', 6, 4)).toBe(placed); // not in the tray
    placed = rotate(rotate(rotate(rotate(placed, 4, 3), 4, 3), 4, 3), 4, 3);
    expect(placed[0].rotation).toBe(0);
    placed = rotate(placed, 4, 3);
    placed = move(level, placed, { i: 4, j: 3 }, { i: 6, j: 4 });
    expect(placed).toEqual([{ i: 6, j: 4, name: 'ThinMirror', rotation: 1 }]);
    placed = place(level, placed, 'ThinMirror', 7, 4);
    expect(remaining(level, placed)).toEqual({});
    expect(place(level, placed, 'ThinMirror', 7, 5)).toBe(placed);
    expect(removeAt(placed, 6, 4)).toHaveLength(1);
  });

  test('the shown table covers every piece with a margin', () => {
    expect(cropFor(level)).toEqual({ i0: 1, i1: 9, j0: 2, j1: 7 });
  });

  test('turning the board maps squares both ways', () => {
    const crop = { i0: 1, i1: 9, j0: 2, j1: 7 };
    for (const turned of [false, true]) {
      const view = viewFor(crop, turned);
      for (let i = 1; i <= 9; i += 1) {
        for (let j = 2; j <= 7; j += 1) {
          const { col, row } = view.toScreen(i, j);
          expect(view.toBoard(col, row)).toEqual({ i, j });
          expect(col).toBeLessThan(view.columns);
          expect(row).toBeLessThan(view.rows);
        }
      }
    }
    const turned = viewFor(crop, true);
    // Turned a quarter clockwise: the top-left square ends up top-right.
    expect(turned.toScreen(1, 2)).toEqual({ col: 5, row: 0 });
    expect(shouldTurn({ i0: 0, i1: 12, j0: 0, j1: 9 }, 358, 470)).toBe(true);
    expect(shouldTurn({ i0: 0, i1: 5, j0: 0, j1: 9 }, 358, 470)).toBe(false);
  });

  test('saved progress is cleaned on load', () => {
    expect(restoreProgress(null)).toEqual({ level: 1, solved: {}, boards: {} });
    const progress = restoreProgress({
      level: 3,
      solved: { 1: true, 99: true },
      boards: { 1: [{ i: 4, j: 3, name: 'ThinMirror', rotation: 7 }, { i: 4, j: 3, name: 'ThinMirror' }, { i: 6, j: 6, name: 'Bomb' }], 77: [] },
    });
    expect(progress.level).toBe(3);
    expect(progress.solved).toEqual({ 1: true });
    expect(progress.boards).toEqual({ 1: [{ i: 4, j: 3, name: 'ThinMirror', rotation: 3 }] });
    expect(nextLevel({ solved: { 2: true } } as any, 1)).toBe(3);
    expect(nextLevel({ solved: {} } as any, 34)).toBeNull();
  });
});

describe('Photon Lab text', () => {
  test('English and Korean have the same keys and every level and piece has text', () => {
    expect(Object.keys(STRINGS.ko).sort()).toEqual(Object.keys(STRINGS.en).sort());
    for (const table of [STRINGS.en, STRINGS.ko] as any[]) {
      for (const level of LEVELS) expect(table[`level.${level.id}`]).toBeTruthy();
      for (const name of Object.keys(TILES)) {
        expect(table[`tile.${name}`]).toBeTruthy();
        expect(table[`tileInfo.${name}`]).toBeTruthy();
      }
    }
  });
});
