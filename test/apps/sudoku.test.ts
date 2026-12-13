import {
  CELLS, CLUES, LEVELS, canEdit, cleanBestTimes, cleanGame, conflicts, countSolutions,
  hintCell, isSolved, newGame, noteDigits, play, sameGroup, undo,
} from '../../apps/sudoku/src/sudoku.js';

function seededRandom(seed: number) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 2 ** 32;
  };
}

describe('Sudoku puzzles', () => {
  test.each(LEVELS)('%s puzzles target the difficulty clue count and have one solution', (level) => {
    for (const seed of [17, 42, 91]) {
      const game = newGame(level, seededRandom(seed));
      expect(game.givens.filter(Boolean)).toHaveLength(CLUES[level]);
      expect(countSolutions(game.givens)).toBe(1);
      expect(countSolutions(game.solution)).toBe(1);
      expect(game.givens.every((value, cell) => !value || value === game.solution[cell])).toBe(true);
    }
  });

  test('distinguishes no solution from multiple solutions', () => {
    const blank = CELLS.map(() => 0);
    expect(countSolutions(blank)).toBe(2);
    blank[0] = blank[1] = 1;
    expect(countSolutions(blank)).toBe(0);
  });
});

describe('Sudoku progress', () => {
  const fresh = () => newGame('easy', seededRandom(42));

  test('protects given cells and restores notes cleared by a peer move', () => {
    const game = fresh();
    const given = game.givens.findIndex(Boolean);
    const cell = game.givens.indexOf(0);
    const peer = CELLS.find((index) => index !== cell && !game.givens[index] && sameGroup(cell, index));
    expect(play(game, given, 7)).toBe(game);

    const digit = game.solution[cell];
    const withNotes = play(game, peer, digit, { note: true });
    expect(noteDigits(withNotes.notes[peer])).toEqual([digit]);
    expect(play(withNotes, peer, digit, { note: true }).notes[peer]).toBe(0);

    const filled = play(withNotes, cell, digit);
    expect(filled.notes[peer]).toBe(0);
    expect(undo(filled)).toEqual(withNotes);
    expect(undo(play(withNotes, peer, 0))).toEqual(withNotes);
  });

  test('flags both conflicting entries and clears the warning on undo', () => {
    const game = fresh();
    const cell = game.givens.indexOf(0);
    const peer = CELLS.find((index) => game.givens[index] && sameGroup(cell, index));
    const filled = play(game, cell, game.givens[peer]);
    expect(conflicts(filled.values).has(cell)).toBe(true);
    expect(conflicts(filled.values).has(peer)).toBe(true);
    expect(conflicts(undo(filled).values).size).toBe(0);
  });

  test('reveals a selected mistake even when the board is full and stops edits once solved', () => {
    const game = fresh();
    const cell = game.givens.indexOf(0);
    const values = [...game.solution];
    values[cell] = (values[cell] % 9) + 1;
    const almost = { ...game, values };

    expect(hintCell(almost, cell)).toBe(cell);
    expect(hintCell(almost, -1)).toBe(cell);
    const solved = play(almost, cell, game.solution[cell], { hint: true });
    expect(solved.hints).toBe(1);
    expect(isSolved(solved)).toBe(true);
    expect(hintCell(solved, cell)).toBeUndefined();
    expect(canEdit(solved, cell)).toBe(false);
    expect(undo(solved)).toBe(solved);
  });

  test('keeps valid saved progress and rejects broken save data', () => {
    const game = fresh();
    const cell = game.givens.indexOf(0);
    const played = { ...play(game, cell, 7, { note: true }), elapsedMs: 1200 };
    const restored = cleanGame(JSON.parse(JSON.stringify(played)));
    expect(restored).toEqual(played);
    expect(undo(restored).notes[cell]).toBe(0);
    expect(cleanGame({ ...played, solution: [7] })).toBeNull();
    expect(cleanGame({ ...played, values: CELLS.map(() => 0) })).toBeNull();
    expect(cleanBestTimes({ easy: 1200, hard: -1 })).toEqual({ easy: 1200, medium: null, hard: null });
  });
});
