import {
  LEVELS, RATIOS, SIZES, cleanBestTimes, cleanGame, countSolutions, hintCell, isSolved, newGame, play, solve, undo, violations,
} from '../../apps/binary-puzzle/src/binary.js';

function seededRandom(seed: number) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 2 ** 32;
  };
}

function sorted(set: Set<number>) {
  return [...set].sort((a, b) => a - b);
}

function referenceCount(puzzle: number[], n: number, limit = 2) {
  const values = [...puzzle];
  let count = 0;
  const go = (start: number) => {
    if (count >= limit) return;
    let cell = start;
    while (cell < values.length && values[cell]) cell += 1;
    if (cell === values.length) { count += 1; return; }
    for (const v of [1, 2]) {
      values[cell] = v;
      if (violations(values, n).size === 0) go(cell + 1);
      values[cell] = 0;
    }
  };
  if (violations(values, n).size === 0) go(0);
  return count;
}

describe('Binary Puzzle generation', () => {
  test.each(LEVELS)('%s puzzles target the clue ratio and have one solution', (level) => {
    for (const seed of [17, 42, 91]) {
      const game = newGame(level, seededRandom(seed));
      const n = SIZES[level as keyof typeof SIZES];
      expect(game.level).toBe(level);
      expect(game.n).toBe(n);
      expect(game.givens.filter(Boolean)).toHaveLength(Math.round(n * n * RATIOS[level as keyof typeof RATIOS]));
      expect(countSolutions(game.givens, n)).toBe(1);
      expect(game.givens.every((value: number, cell: number) => !value || value === game.solution[cell])).toBe(true);
      expect(violations(game.solution, n).size).toBe(0);
      expect(game.values).toEqual(game.givens);
      expect(game.history).toEqual([]);
      expect(game.hints).toBe(0);
      expect(game.elapsedMs).toBe(0);
    }
  });

  test.each(LEVELS)('%s solutions balance colors, avoid triples and repeat no row or column', (level) => {
    const game = newGame(level, seededRandom(42));
    const { n, solution } = game;
    const rows = Array.from({ length: n }, (_, row) => solution.slice(row * n, (row + 1) * n));
    const columns = Array.from({ length: n }, (_, column) => Array.from({ length: n }, (_, row) => solution[row * n + column]));
    for (const line of [...rows, ...columns]) {
      expect(line.filter((value: number) => value === 1)).toHaveLength(n / 2);
      expect(line.filter((value: number) => value === 2)).toHaveLength(n / 2);
      for (let index = 2; index < n; index += 1) {
        expect(line[index] === line[index - 1] && line[index] === line[index - 2]).toBe(false);
      }
    }
    expect(new Set(rows.map((row) => row.join(''))).size).toBe(n);
    expect(new Set(columns.map((column) => column.join(''))).size).toBe(n);
  });

  // Generous bound: a loaded CI machine runs several times slower than a laptop.
  test('hard 10x10 generation finishes in a few seconds per seed', () => {
    for (const seed of [17, 42, 91]) {
      const start = performance.now();
      const game = newGame('hard', seededRandom(seed));
      expect(performance.now() - start).toBeLessThan(5000);
      expect(game.n).toBe(10);
      expect(countSolutions(game.givens, game.n)).toBe(1);
    }
  });

  test('fast solver matches the reference solver on partial boards', () => {
    for (let seed = 1; seed <= 20; seed += 1) {
      const game = newGame(seed % 2 ? 'easy' : 'medium', seededRandom(seed));
      const partial = [...game.solution];
      const blank = seededRandom(seed * 7);
      for (let cell = 0; cell < partial.length; cell += 1) {
        if (blank() < 0.55) partial[cell] = 0;
      }
      expect(countSolutions(partial, game.n)).toBe(referenceCount(partial, game.n));
    }
  });
});

describe('Binary Puzzle rules', () => {
  test('flags three of the same color in a row or column', () => {
    const row = Array(36).fill(0);
    row[0] = row[1] = row[2] = 1;
    expect(sorted(violations(row, 6))).toEqual([0, 1, 2]);
    const column = Array(36).fill(0);
    column[0] = column[6] = column[12] = 2;
    expect(sorted(violations(column, 6))).toEqual([0, 6, 12]);
  });

  test('flags a color above n/2 in a row or column', () => {
    const row = Array(36).fill(0);
    for (const cell of [0, 1, 3, 4]) row[cell] = 1;
    expect(sorted(violations(row, 6))).toEqual([0, 1, 3, 4]);
    const column = Array(36).fill(0);
    for (const cell of [0, 6, 18, 24]) column[cell] = 2;
    expect(sorted(violations(column, 6))).toEqual([0, 6, 18, 24]);
  });

  test('flags every cell of two identical full rows or columns', () => {
    const rows = Array(36).fill(0);
    const line = [1, 1, 2, 2, 1, 2];
    for (let column = 0; column < 6; column += 1) {
      rows[column] = line[column];
      rows[6 + column] = line[column];
    }
    expect(sorted(violations(rows, 6))).toEqual(Array.from({ length: 12 }, (_, cell) => cell));

    const columns = Array(36).fill(0);
    for (let row = 0; row < 6; row += 1) {
      columns[row * 6] = line[row];
      columns[row * 6 + 1] = line[row];
    }
    expect(sorted(violations(columns, 6))).toEqual([0, 1, 6, 7, 12, 13, 18, 19, 24, 25, 30, 31]);
  });

  test('an empty board has many solutions and a contradictory board has none', () => {
    expect(countSolutions(Array(36).fill(0), 6)).toBeGreaterThanOrEqual(2);
    const contradictory = Array(36).fill(0);
    contradictory[0] = contradictory[1] = contradictory[2] = 1;
    expect(countSolutions(contradictory, 6)).toBe(0);
    expect(solve(Array(36).fill(0), 6, 2).count).toBe(2);
    expect(solve(Array(36).fill(0), 6, 2).solution).not.toBeNull();
  });
});

describe('Binary Puzzle progress', () => {
  const fresh = () => newGame('easy', seededRandom(42));

  test('cycles empty to color A to color B to empty and protects givens', () => {
    const game = fresh();
    const given = game.givens.findIndex(Boolean);
    expect(play(game, given)).toBe(game);
    expect(play(game, -1)).toBe(game);
    const cell = game.givens.indexOf(0);
    const first = play(game, cell);
    expect(first.values[cell]).toBe(1);
    const second = play(first, cell);
    expect(second.values[cell]).toBe(2);
    const third = play(second, cell);
    expect(third.values[cell]).toBe(0);
    expect(game.values[cell]).toBe(0);
    expect(first.hints).toBe(0);
  });

  test('undo restores the previous value and history stays at 100 moves', () => {
    const game = fresh();
    const cell = game.givens.indexOf(0);
    const played = play(game, cell);
    expect(play(played, cell).history).toHaveLength(2);
    const restored = undo(played);
    expect(restored.values[cell]).toBe(0);
    expect(restored.history).toEqual([]);
    expect(undo(game)).toBe(game);

    let long = game;
    for (let move = 0; move < 150; move += 1) long = play(long, cell);
    expect(long.history).toHaveLength(100);
    expect(undo(long).history).toHaveLength(99);
  });

  test('hintCell fills the right value in an empty or wrong cell and counts hints', () => {
    const game = fresh();
    const empty = game.givens.indexOf(0);
    const hinted = hintCell(game, -1);
    expect(hinted.values[empty]).toBe(game.solution[empty]);
    expect(hinted.hints).toBe(1);
    expect(undo(hinted).values[empty]).toBe(0);

    const wrongValue = game.solution[empty] === 1 ? 2 : 1;
    let wrong = game;
    while (wrong.values[empty] !== wrongValue) wrong = play(wrong, empty);
    const fixed = hintCell(wrong, empty);
    expect(fixed.values[empty]).toBe(game.solution[empty]);
    expect(fixed.hints).toBe(wrong.hints + 1);

    const solved = { ...game, values: [...game.solution] };
    expect(isSolved(solved)).toBe(true);
    expect(hintCell(solved, -1)).toBe(solved);
    expect(play(solved, empty)).toBe(solved);
    expect(undo(solved)).toBe(solved);
  });

  test('keeps valid saved progress and rejects broken save data', () => {
    const game = fresh();
    const cell = game.givens.indexOf(0);
    const played = { ...play(play(game, cell), cell), elapsedMs: 1200, hints: 2 };
    const restored = cleanGame(JSON.parse(JSON.stringify(played)));
    expect(restored).toEqual(played);
    expect(undo(restored).values[cell]).toBe(1);
    expect(cleanGame(null)).toBeNull();
    expect(cleanGame({ ...played, level: 'unknown' })).toBeNull();
    expect(cleanGame({ ...played, n: 8 })).toBeNull();
    expect(cleanGame({ ...played, givens: played.givens.slice(1) })).toBeNull();
    expect(cleanGame({ ...played, values: played.values.map((value: number, index: number) => (index === cell ? 3 : value)) })).toBeNull();
    const withHole = [...played.values];
    Reflect.deleteProperty(withHole, cell);
    expect(cleanGame({ ...played, values: withHole })).toBeNull();
    expect(cleanGame({ ...played, givens: [...game.solution] })).toBeNull();
    expect(cleanBestTimes({ easy: 1200, hard: -1 })).toEqual({ easy: 1200, medium: null, hard: null });
    expect(cleanBestTimes(undefined)).toEqual({ easy: null, medium: null, hard: null });
  });
});
