import {
  canMove,
  cleanGame,
  cleanRecords,
  countGame,
  emptyCells,
  highestTile,
  newGame,
  nextRandom,
  slide,
  swipeDirection,
  undo,
  updateRecords,
} from '../../apps/number-merge/src/merge.js';

type Tile = { id: number; value: number; r: number; c: number };

/** A game from a grid of values (0 = empty). */
function fromRows(rows: number[][], extra: object = {}) {
  const tiles: Tile[] = [];
  let id = 1;
  rows.forEach((row, r) =>
    row.forEach((value, c) => {
      if (value) tiles.push({ id: id++, value, r, c });
    }),
  );
  return { size: rows.length, tiles, score: 0, moves: 0, nextId: id, seed: 7, over: false, spawned: 0, prev: null, ...extra };
}

/** The grid of values, ignoring the tile that spawned after the move. */
function rowsOf(game: { size: number; tiles: Tile[]; spawned?: number }, skipSpawn = true) {
  const rows = Array.from({ length: game.size }, () => Array(game.size).fill(0));
  for (const t of game.tiles) if (!skipSpawn || t.id !== game.spawned) rows[t.r][t.c] = t.value;
  return rows;
}

describe('Number Merge', () => {
  test('the random generator is repeatable and in range', () => {
    const [a, s] = nextRandom(42);
    expect(nextRandom(42)).toEqual([a, s]);
    let seed = 1;
    for (let i = 0; i < 500; i += 1) {
      const [v, next] = nextRandom(seed);
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
      seed = next;
    }
  });

  test('a new game has two tiles of 2 or 4', () => {
    const game = newGame(4, 99);
    expect(game.tiles).toHaveLength(2);
    expect(game.tiles.every((t: Tile) => t.value === 2 || t.value === 4)).toBe(true);
    expect(new Set(game.tiles.map((t: Tile) => t.r * 4 + t.c)).size).toBe(2);
    expect(newGame(4, 99)).toEqual(game);
    expect(newGame(9 as number, 1).size).toBe(4);
  });

  test('slides and merges each pair once', () => {
    const game = fromRows([
      [2, 2, 2, 2],
      [2, 2, 4, 0],
      [4, 0, 4, 8],
      [0, 0, 0, 2],
    ]);
    const left = slide(game, 'left');
    expect(left.moved).toBe(true);
    expect(rowsOf(left.game)).toEqual([
      [4, 4, 0, 0],
      [4, 4, 0, 0],
      [8, 8, 0, 0],
      [2, 0, 0, 0],
    ]);
    expect(left.gained).toBe(4 + 4 + 4 + 8);
    expect(left.game.score).toBe(20);
    expect(left.merges).toHaveLength(4);
    expect(left.gone).toHaveLength(8);
    // One new tile appears on an empty cell.
    expect(left.game.tiles).toHaveLength(game.tiles.length - 4 + 1);

    const right = slide(fromRows([[2, 2, 2, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]]), 'right');
    expect(rowsOf(right.game)[0]).toEqual([0, 0, 2, 4]);
    const down = slide(fromRows([[4, 0, 0, 0], [4, 0, 0, 0], [8, 0, 0, 0], [0, 0, 0, 0]]), 'down');
    expect(rowsOf(down.game).map((r) => r[0])).toEqual([0, 0, 8, 8]);
    const up = slide(fromRows([[0, 0, 0, 0], [2, 0, 0, 0], [0, 0, 0, 0], [2, 0, 0, 0]]), 'up');
    expect(rowsOf(up.game).map((r) => r[0])).toEqual([4, 0, 0, 0]);
  });

  test('a move that changes nothing does not count', () => {
    const game = fromRows([
      [2, 4, 0, 0],
      [8, 0, 0, 0],
      [0, 0, 0, 0],
      [0, 0, 0, 0],
    ]);
    const result = slide(game, 'left');
    expect(result.moved).toBe(false);
    expect(result.game).toBe(game);
    expect(slide(game, 'up').moved).toBe(false);
    expect(slide(game, 'sideways').moved).toBe(false);
  });

  test('game over when full with no equal neighbors', () => {
    const stuck = fromRows([
      [2, 4, 2, 4],
      [4, 2, 4, 2],
      [2, 4, 2, 4],
      [4, 2, 4, 2],
    ]);
    expect(emptyCells(stuck)).toHaveLength(0);
    expect(canMove(stuck)).toBe(false);
    const merge = fromRows([
      [2, 4, 2, 4],
      [4, 2, 4, 2],
      [2, 4, 2, 4],
      [4, 2, 4, 4],
    ]);
    expect(canMove(merge)).toBe(true);
    // The last move fills the board: it is over.
    const almost = fromRows([
      [2, 4, 2, 4],
      [4, 2, 4, 2],
      [2, 4, 2, 4],
      [8, 4, 2, 0],
    ], { seed: 3 });
    const result = slide(almost, 'right');
    expect(result.moved).toBe(true);
    const spawned = result.game.tiles.find((t: Tile) => t.id === result.game.spawned);
    expect([spawned.r, spawned.c]).toEqual([3, 0]);
    // A 2 there could merge with the 2 above it; a 4 leaves no moves.
    expect(result.game.over).toBe(spawned.value === 4);
    expect(slide({ ...result.game, over: true }, 'left').moved).toBe(false);
  });

  test('undo goes back one move', () => {
    const game = fromRows([
      [2, 2, 0, 0],
      [0, 0, 0, 0],
      [0, 0, 0, 0],
      [0, 0, 0, 0],
    ]);
    const one = slide(game, 'left').game;
    const two = slide(one, 'right').game;
    const back = undo(two);
    expect(rowsOf(back, false)).toEqual(rowsOf(one, false));
    expect(back.score).toBe(one.score);
    expect(back.prev).toBeNull();
    expect(undo(back)).toBe(back);
  });

  test('ids stay unique so tiles can animate', () => {
    let game = newGame(4, 5);
    const dirs = ['left', 'up', 'right', 'down'];
    for (let i = 0; i < 200 && !game.over; i += 1) {
      game = slide(game, dirs[i % 4]).game;
      const ids = game.tiles.map((t: Tile) => t.id);
      expect(new Set(ids).size).toBe(ids.length);
      expect(Math.max(...ids)).toBeLessThan(game.nextId);
    }
    expect(highestTile(game)).toBeGreaterThanOrEqual(8);
  });

  test('saved games are checked', () => {
    expect(cleanGame(null)).toBeNull();
    expect(cleanGame({ size: 7, tiles: [] })).toBeNull();
    expect(cleanGame({ size: 4, tiles: [{ id: 1, value: 3, r: 0, c: 0 }] })).toBeNull();
    expect(cleanGame({ size: 4, tiles: [{ id: 1, value: 2, r: 4, c: 0 }] })).toBeNull();
    expect(cleanGame({ size: 4, tiles: [{ id: 1, value: 2, r: 0, c: 0 }, { id: 2, value: 4, r: 0, c: 0 }] })).toBeNull();
    const fixed = cleanGame({ size: 4, score: -5, tiles: [{ id: 3, value: 2, r: 0, c: 0 }, { id: 3, value: 4, r: 1, c: 0 }] })!;
    expect(fixed.score).toBe(0);
    expect(new Set(fixed.tiles.map((t: Tile) => t.id)).size).toBe(2);
    const start = newGame(5, 11);
    const game = ['left', 'right', 'up', 'down'].map((d) => slide(start, d)).find((r) => r.moved)!.game;
    const restored = cleanGame(JSON.parse(JSON.stringify(game)))!;
    expect(rowsOf(restored, false)).toEqual(rowsOf(game, false));
    expect(restored.prev).not.toBeNull();
  });

  test('records keep the best per size', () => {
    let records = cleanRecords({ 4: { score: 100, tile: 64, games: 2 }, 5: 'x' });
    expect(records[5]).toEqual({ score: 0, tile: 0, games: 0 });
    const game = fromRows([[128, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]], { score: 90 });
    records = updateRecords(records, game);
    expect(records[4]).toEqual({ score: 100, tile: 128, games: 2 });
    expect(updateRecords(records, game)).toBe(records);
    expect(countGame(records, 4)[4].games).toBe(3);
  });

  test('swipes', () => {
    expect(swipeDirection(60, 5)).toBe('right');
    expect(swipeDirection(-60, 10)).toBe('left');
    expect(swipeDirection(4, -80)).toBe('up');
    expect(swipeDirection(0, 30)).toBe('down');
    expect(swipeDirection(10, 5)).toBeNull();
    expect(swipeDirection(50, 48)).toBeNull();
  });
});
