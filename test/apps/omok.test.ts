import {
  SIZE,
  RULES,
  boardFrom,
  emptyBoard,
  forbiddenReason,
  idx,
  legalMove,
  makesFive,
  runAt,
  winnerAfter,
  winningLine,
} from '../../apps/omok/src/omok.js';
import { LEVELS, chooseMove } from '../../apps/omok/src/ai.js';
import {
  DEFAULT_SETTINGS,
  cleanGame,
  cleanSettings,
  cleanStats,
  defaultRule,
  emptyStats,
  newGame,
  outcomeFor,
  recordGame,
  takeBack,
} from '../../apps/omok/src/game.js';

function seededRandom(seed: number) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 2 ** 32;
  };
}

const at = (row: number, col: number) => idx(row, col);

/** Alternates the given black and white points, starting with Black. */
function interleave(black: number[], white: number[]) {
  const moves: number[] = [];
  for (let i = 0; i < Math.max(black.length, white.length); i += 1) {
    if (i < black.length) moves.push(black[i]);
    if (i < white.length) moves.push(white[i]);
  }
  return moves;
}

function boardWith(black: number[], white: number[] = []) {
  const board = emptyBoard();
  for (const p of black) board[p] = 1;
  for (const p of white) board[p] = 2;
  return board;
}

describe('Omok rules', () => {
  test('board coordinates and alternating stones', () => {
    expect(SIZE).toBe(15);
    expect(RULES).toEqual(['freestyle', 'renju']);
    expect(idx(7, 7)).toBe(112);
    const board = boardFrom([112, 113]);
    expect(board[112]).toBe(1);
    expect(board[113]).toBe(2);
    expect(board.filter(Boolean)).toHaveLength(2);
  });

  test('runAt counts stones on both sides of a point', () => {
    const board = boardWith([at(7, 4), at(7, 5), at(7, 6), at(7, 7)]);
    expect(runAt(board, at(7, 5), 'b', [0, 1])).toBe(4);
    expect(runAt(board, at(7, 5), 'w', [0, 1])).toBe(0);
    expect(runAt(board, at(7, 5), 1, [0, 1])).toBe(4);
  });

  test.each([
    ['horizontal', [at(7, 3), at(7, 4), at(7, 5), at(7, 6), at(7, 7)]],
    ['vertical', [at(3, 7), at(4, 7), at(5, 7), at(6, 7), at(7, 7)]],
    ['diagonal down-right', [at(3, 3), at(4, 4), at(5, 5), at(6, 6), at(7, 7)]],
    ['diagonal down-left', [at(3, 7), at(4, 6), at(5, 5), at(6, 4), at(7, 3)]],
  ])('five in a row wins: %s', (_name, stones) => {
    const white = [0, 1, 2, 3].map((col) => at(14, col));
    const moves = interleave(stones, white);
    expect(winnerAfter(moves, 'freestyle')).toBe('b');
    expect(winnerAfter(moves, 'renju')).toBe('b');
  });

  test('white also wins with five in a row', () => {
    const black = [at(14, 0), at(14, 2), at(14, 4), at(14, 6), at(14, 8)];
    const white = [at(0, 3), at(0, 4), at(0, 5), at(0, 6), at(0, 7)];
    const moves = interleave(black, white);
    expect(winnerAfter(moves, 'freestyle')).toBe('w');
    expect(winnerAfter(moves, 'renju')).toBe('w');
  });

  test('winningLine returns exactly the five cells of a horizontal or diagonal win', () => {
    const horizontal = [at(7, 3), at(7, 4), at(7, 5), at(7, 6), at(7, 7)];
    const diagonal = [at(3, 3), at(4, 4), at(5, 5), at(6, 6), at(7, 7)];
    const white = [at(0, 0), at(0, 2), at(0, 4), at(0, 6)];
    for (const stones of [horizontal, diagonal]) {
      const moves = interleave(stones, white);
      const board = boardFrom(moves);
      expect(winningLine(board, moves, 'b').slice().sort((a, b) => a - b)).toEqual([...stones].sort((a, b) => a - b));
    }
    const moves = interleave(horizontal, white);
    const board = boardFrom(moves);
    expect(winningLine(board, moves, null)).toEqual([]);
    expect(winningLine(board, moves, 'draw')).toEqual([]);
  });

  test('freestyle six in a row wins, renju Black overline is forbidden, White six wins', () => {
    const blackSix = [at(7, 3), at(7, 4), at(7, 5), at(7, 6), at(7, 7), at(7, 8)];
    const whiteFive = [at(0, 0), at(0, 1), at(0, 2), at(0, 3), at(0, 4)];
    const sixMoves = interleave(blackSix, whiteFive);
    expect(winnerAfter(sixMoves, 'freestyle')).toBe('b');
    expect(winnerAfter(sixMoves, 'renju')).toBeNull();

    const beforeSix = boardWith(blackSix.slice(0, 5));
    expect(forbiddenReason(beforeSix, at(7, 8), 'renju')).toBe('overline');
    expect(makesFive(beforeSix, at(7, 8), 'b', 'renju')).toBe(false);
    expect(makesFive(beforeSix, at(7, 8), 'b', 'freestyle')).toBe(true);

    const blackFillers = [at(14, 0), at(14, 2), at(14, 4), at(14, 6), at(14, 8), at(14, 10)];
    const whiteSix = [at(0, 3), at(0, 4), at(0, 5), at(0, 6), at(0, 7), at(0, 8)];
    const whiteSixMoves = interleave(blackFillers, whiteSix);
    expect(winnerAfter(whiteSixMoves, 'renju')).toBe('w');
  });

  test('3-3 is forbidden for Black in renju only', () => {
    const board = boardWith([at(7, 5), at(7, 6), at(5, 7), at(6, 7)]);
    expect(forbiddenReason(board, at(7, 7), 'renju')).toBe('double-three');
    expect(legalMove(board, at(7, 7), 'b', 'renju')).toBe(false);
    expect(legalMove(board, at(7, 7), 'b', 'freestyle')).toBe(true);
    expect(forbiddenReason(board, at(7, 7), 'freestyle')).toBeNull();
    expect(legalMove(board, at(7, 7), 'w', 'renju')).toBe(true);
    expect(forbiddenReason(board, at(7, 7), 'renju')).toBe('double-three');
  });

  test('4-4 is forbidden for Black in renju', () => {
    const board = boardWith([at(7, 4), at(7, 5), at(7, 6), at(4, 7), at(5, 7), at(6, 7)]);
    expect(forbiddenReason(board, at(7, 7), 'renju')).toBe('double-four');
    expect(legalMove(board, at(7, 7), 'b', 'renju')).toBe(false);
  });

  test('4-3 is allowed in renju', () => {
    const board = boardWith([at(7, 4), at(7, 5), at(7, 6), at(5, 7), at(6, 7)]);
    expect(forbiddenReason(board, at(7, 7), 'renju')).toBeNull();
    expect(legalMove(board, at(7, 7), 'b', 'renju')).toBe(true);
  });

  test('a five wins over a forbidden three', () => {
    const black = [
      at(7, 4), at(7, 5), at(7, 6), at(7, 8),
      at(5, 7), at(6, 7),
      at(5, 5), at(6, 6),
      at(7, 7),
    ];
    const white = [0, 1, 2, 3, 4, 5, 6, 7].map((col) => at(0, col));
    const board = boardFrom(interleave(black.slice(0, -1), white));
    expect(forbiddenReason(board, at(7, 7), 'renju')).toBeNull();
    expect(legalMove(board, at(7, 7), 'b', 'renju')).toBe(true);
    expect(makesFive(board, at(7, 7), 'b', 'renju')).toBe(true);
    expect(winnerAfter(interleave(black, white), 'renju')).toBe('b');
  });

  test('a blocked three is not counted as an open three', () => {
    const board = boardWith(
      [at(7, 5), at(7, 6), at(5, 7), at(6, 7)],
      [at(7, 4), at(4, 7)],
    );
    expect(forbiddenReason(board, at(7, 7), 'renju')).toBeNull();
    expect(legalMove(board, at(7, 7), 'b', 'renju')).toBe(true);
  });

  test('winnerAfter returns a draw when the board fills', () => {
    // A pattern of 2×2-safe bands fills all 225 points with no line of five.
    const black: number[] = [];
    const white: number[] = [];
    for (let row = 0; row < SIZE; row += 1) {
      for (let col = 0; col < SIZE; col += 1) {
        const p = idx(row, col);
        if ((row + 2 * col) % 4 < 2) black.push(p);
        else white.push(p);
      }
    }
    expect(black).toHaveLength(113);
    expect(white).toHaveLength(112);
    const moves: number[] = [];
    for (let i = 0; i < black.length; i += 1) {
      moves.push(black[i]);
      if (i < white.length) moves.push(white[i]);
    }
    expect(moves).toHaveLength(225);
    expect(winnerAfter(moves, 'freestyle')).toBe('draw');
  });
});

describe('Omok computer opponent', () => {
  test('all levels open at the center on an empty board', () => {
    for (const level of ['easy', 'medium', 'hard']) {
      expect(chooseMove([], { level, rule: 'freestyle', color: 'b', random: seededRandom(7) })).toBe(112);
      expect(chooseMove([], { level, rule: 'renju', color: 'w', random: seededRandom(7) })).toBe(112);
    }
    expect(Object.keys(LEVELS)).toEqual(['easy', 'medium', 'hard']);
  });

  test.each(['easy', 'medium', 'hard'])('%s takes its own immediate win', (level) => {
    const black = [at(7, 4), at(7, 5), at(7, 6), at(7, 7), at(14, 0), at(14, 2), at(14, 4), at(14, 6)];
    const white = [at(0, 0), at(0, 1), at(0, 4), at(0, 5), at(0, 8), at(0, 9), at(0, 12), at(0, 13)];
    const moves = interleave(black, white);
    const board = boardFrom(moves);
    const pick = chooseMove(moves, { level, rule: 'freestyle', color: 'b', random: seededRandom(42) });
    expect([at(7, 3), at(7, 8)]).toContain(pick);
    expect(makesFive(board, pick, 'b', 'freestyle')).toBe(true);
  });

  test.each(['medium', 'hard'])('%s blocks the opponent open four', (level) => {
    const black = [at(0, 0), at(0, 2), at(0, 4), at(0, 6)];
    const white = [at(7, 4), at(7, 5), at(7, 6), at(7, 7)];
    const moves = interleave(black, white);
    const pick = chooseMove(moves, { level, rule: 'freestyle', color: 'b', random: seededRandom(11) });
    expect([at(7, 3), at(7, 8)]).toContain(pick);
  });

  test('easy picks legal points with variety from a quiet position', () => {
    const black = [at(7, 7), at(7, 9)];
    const white = [at(7, 1), at(7, 3)];
    const moves = interleave(black, white);
    const board = boardFrom(moves);
    for (const color of ['b', 'w']) {
      const winning = Array.from({ length: SIZE * SIZE }, (_, p) => p)
        .filter((p) => legalMove(board, p, color, 'freestyle') && makesFive(board, p, color, 'freestyle'));
      expect(winning).toEqual([]);
    }
    const picks = new Set<number>();
    for (let seed = 1; seed <= 20; seed += 1) {
      const random = seededRandom(seed);
      for (let move = 0; move < 3; move += 1) {
        const pick = chooseMove(moves, { level: 'easy', rule: 'freestyle', color: 'b', random });
        expect(legalMove(board, pick, 'b', 'freestyle')).toBe(true);
        picks.add(pick);
      }
    }
    expect(picks.size).toBeGreaterThanOrEqual(2);
  });

  test('hard builds an open four from an open three instead of defending a phantom', () => {
    const moves = [
      at(7, 5), at(0, 0),
      at(7, 6), at(0, 14),
      at(7, 7), at(14, 0),
    ];
    const pick = chooseMove(moves, { level: 'hard', rule: 'freestyle', color: 'b', random: seededRandom(13) });
    expect([at(7, 4), at(7, 8)]).toContain(pick);
  });

  test.each(['freestyle', 'renju'])('hard %s blocks an open three as White', (rule) => {
    const moves = [
      at(7, 5), at(0, 0),
      at(7, 6), at(0, 14),
      at(7, 7),
    ];
    const pick = chooseMove(moves, { level: 'hard', rule, color: 'w' });
    expect([at(7, 4), at(7, 8)]).toContain(pick);
  });

  test('never chooses a forbidden point for Black from a fixed 3-3 position', () => {
    const black = [at(7, 5), at(7, 6), at(5, 7), at(6, 7)];
    const white = [at(0, 0), at(0, 2), at(14, 0), at(14, 2)];
    const moves = interleave(black, white);
    const board = boardFrom(moves);
    expect(forbiddenReason(board, at(7, 7), 'renju')).toBe('double-three');
    for (const level of ['easy', 'medium', 'hard']) {
      for (let seed = 1; seed <= 5; seed += 1) {
        const pick = chooseMove(moves, { level, rule: 'renju', color: 'b', random: seededRandom(seed) });
        expect(pick).not.toBeNull();
        expect(pick).not.toBe(at(7, 7));
        expect(forbiddenReason(board, pick, 'renju')).toBeNull();
        expect(legalMove(board, pick, 'b', 'renju')).toBe(true);
      }
    }
  });

  test('hard completes a 40-stone midgame within 2000ms', () => {
    const black: number[] = [];
    const white: number[] = [];
    const blackRows: Record<number, number[]> = {
      4: [3, 6, 9], 5: [4, 7, 10], 6: [3, 6, 9], 7: [4, 7, 10],
      8: [3, 6, 9], 9: [4, 7], 10: [3, 6], 11: [5],
    };
    const whiteRows: Record<number, number[]> = {
      4: [5, 8], 5: [3, 6, 9], 6: [4, 7, 10], 7: [3, 6, 9],
      8: [4, 7, 10], 9: [3, 6, 9], 10: [4, 7], 11: [3],
    };
    for (const [row, cols] of Object.entries(blackRows)) for (const col of cols) black.push(at(Number(row), col));
    for (const [row, cols] of Object.entries(whiteRows)) for (const col of cols) white.push(at(Number(row), col));
    expect(black).toHaveLength(20);
    expect(white).toHaveLength(20);
    const moves = interleave(black, white);
    expect(winnerAfter(moves, 'freestyle')).toBeNull();

    const started = Date.now();
    const pick = chooseMove(moves, { level: 'hard', rule: 'freestyle', color: 'b', random: seededRandom(5) });
    const elapsed = Date.now() - started;
    expect(legalMove(boardFrom(moves), pick, 'b', 'freestyle')).toBe(true);
    expect(elapsed).toBeLessThan(2000);
  });
});

describe('Omok game records', () => {
  test('defaultRule follows the device region', () => {
    expect(defaultRule('KR')).toBe('renju');
    expect(defaultRule('US')).toBe('freestyle');
    expect(defaultRule('')).toBe('freestyle');
    expect(DEFAULT_SETTINGS.rule).toBe('freestyle');
  });

  test('cleanSettings fills missing or bad values and uses the region rule', () => {
    expect(cleanSettings(null, 'KR')).toEqual({ mode: 'computer', side: 'b', level: 'medium', rule: 'renju' });
    expect(cleanSettings({ mode: 'friend', side: 'random', level: 'hard', rule: 'renju' }, 'US')).toEqual({
      mode: 'friend', side: 'random', level: 'hard', rule: 'renju',
    });
    expect(cleanSettings({ mode: 'nope', side: 'x', level: 'y', rule: 'z' }, 'US')).toEqual(DEFAULT_SETTINGS);
  });

  test('newGame starts empty with the chosen settings and side', () => {
    const game = newGame({ mode: 'computer', side: 'b', level: 'hard', rule: 'renju' });
    expect(game).toEqual({
      moves: [], mode: 'computer', level: 'hard', rule: 'renju', human: 'b', result: null, counted: false,
    });
    expect(newGame({ ...DEFAULT_SETTINGS, side: 'random' }, () => 0.2).human).toBe('b');
    expect(newGame({ ...DEFAULT_SETTINGS, side: 'random' }, () => 0.8).human).toBe('w');
  });

  test('cleanGame rejects out-of-range, duplicate, malformed and forbidden moves', () => {
    expect(cleanGame(null)).toBeNull();
    expect(cleanGame({})).toBeNull();
    expect(cleanGame({ moves: 'x' })).toBeNull();
    expect(cleanGame({ moves: ['112'] })).toBeNull();
    expect(cleanGame({ moves: [112.5] })).toBeNull();
    expect(cleanGame({ moves: [225] })).toBeNull();
    expect(cleanGame({ moves: [-1] })).toBeNull();
    expect(cleanGame({ moves: [112, 112] })).toBeNull();

    const forbidden = [
      at(7, 5), at(0, 0),
      at(7, 6), at(0, 1),
      at(5, 7), at(0, 2),
      at(6, 7), at(0, 3),
      at(7, 7),
    ];
    expect(cleanGame({ moves: forbidden, mode: 'friend', level: 'medium', rule: 'renju', human: 'b', result: null, counted: false })).toBeNull();
    // The same sequence is fine in freestyle.
    const freestyle = cleanGame({ moves: forbidden, mode: 'folder', level: 'nope', rule: 'freestyle', human: 'x', result: 'bad', counted: 1 });
    expect(freestyle).toEqual({
      moves: forbidden, mode: 'computer', level: 'medium', rule: 'freestyle', human: 'b', result: null, counted: true,
    });
    const saved = cleanGame({ moves: [112, 113], mode: 'computer', level: 'easy', rule: 'renju', human: 'w', result: 'b', counted: false });
    expect(saved).toEqual({
      moves: [112, 113], mode: 'computer', level: 'easy', rule: 'renju', human: 'w', result: 'b', counted: false,
    });
  });

  test('takeBack removes moves back to the human turn against the computer', () => {
    const base = { mode: 'computer', level: 'medium', rule: 'freestyle', result: null, counted: false };
    const black = { ...base, human: 'b', moves: [112, 113] };
    expect(takeBack(black).moves).toEqual([]);
    const blackLonger = { ...base, human: 'b', moves: [112, 113, 114, 115] };
    expect(takeBack(blackLonger).moves).toEqual([112, 113]);

    const whiteOnlyFirst = { ...base, human: 'w', moves: [112] };
    expect(takeBack(whiteOnlyFirst)).toBe(whiteOnlyFirst);
    expect(takeBack(whiteOnlyFirst).moves).toEqual([112]);

    const friend = { ...base, mode: 'friend', human: 'b', moves: [112, 113] };
    expect(takeBack(friend).moves).toEqual([112]);

    const finished = { ...base, human: 'b', moves: [112, 113], result: 'b' };
    expect(takeBack(finished)).toBe(finished);
  });

  test('recordGame counts a finished computer game once', () => {
    const game = { moves: [112], mode: 'computer', level: 'medium', rule: 'freestyle', human: 'b', result: 'b', counted: false };
    const first = recordGame(emptyStats(), game);
    expect(first.stats.medium).toEqual({ won: 1, drawn: 0, lost: 0 });
    expect(first.game.counted).toBe(true);
    const second = recordGame(first.stats, first.game);
    expect(second.stats).toEqual(first.stats);
    expect(second.game).toBe(first.game);

    const friend = { ...game, mode: 'friend', counted: false };
    expect(recordGame(emptyStats(), friend).stats).toEqual(emptyStats());
    expect(outcomeFor('draw', 'b')).toBe('drawn');
    expect(outcomeFor('w', 'b')).toBe('lost');
    expect(outcomeFor('w', 'w')).toBe('won');
    expect(cleanStats({ easy: { won: 2.9, drawn: -1, lost: 1 }, hard: null })).toEqual({
      easy: { won: 2, drawn: 0, lost: 1 },
      medium: { won: 0, drawn: 0, lost: 0 },
      hard: { won: 0, drawn: 0, lost: 0 },
    });
  });
});
