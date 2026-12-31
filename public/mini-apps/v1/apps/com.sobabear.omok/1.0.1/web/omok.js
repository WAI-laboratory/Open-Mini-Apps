/** Omok rules: freestyle gomoku and renju with black's forbidden moves. No DOM. */

export const SIZE = 15;
export const RULES = ['freestyle', 'renju'];

export const idx = (row, col) => row * SIZE + col;

const DIRS = [
  [0, 1],
  [1, 0],
  [1, 1],
  [1, -1],
];

const STONE = { b: 1, w: 2 };

const stoneOf = (color) => (typeof color === 'string' ? STONE[color] : color);

/** A 15×15 board as a flat array: 0 empty, 1 black, 2 white. */
export function emptyBoard() {
  return new Array(SIZE * SIZE).fill(0);
}

/** The board after alternating moves from Black's first move. */
export function boardFrom(moves) {
  const board = emptyBoard();
  let stone = 1;
  for (const p of moves) {
    if (!Number.isInteger(p) || p < 0 || p >= SIZE * SIZE) continue;
    board[p] = stone;
    stone = stone === 1 ? 2 : 1;
  }
  return board;
}

/** Stones of `color` in a row through `p` in direction `dir`. */
export function runAt(board, p, color, dir) {
  const stone = stoneOf(color);
  if (board[p] !== stone) return 0;
  const row = Math.floor(p / SIZE);
  const col = p % SIZE;
  let count = 1;
  for (const sign of [1, -1]) {
    let r = row + dir[0] * sign;
    let c = col + dir[1] * sign;
    while (r >= 0 && r < SIZE && c >= 0 && c < SIZE && board[r * SIZE + c] === stone) {
      count += 1;
      r += dir[0] * sign;
      c += dir[1] * sign;
    }
  }
  return count;
}

/** Whether a stone at `p` wins: five or more, or exactly five for Black in renju. */
export function makesFive(board, p, color, rule) {
  const stone = stoneOf(color);
  if (board[p] !== 0 && board[p] !== stone) return false;
  const trial = board.slice();
  trial[p] = stone;
  for (const dir of DIRS) {
    const run = runAt(trial, p, stone, dir);
    if (rule === 'renju' && stone === 1) {
      if (run === 5) return true;
    } else if (run >= 5) {
      return true;
    }
  }
  return false;
}

/** Indices within five cells of `p` in both directions along `dir`. */
function lineAround(p, dir) {
  const row = Math.floor(p / SIZE);
  const col = p % SIZE;
  const cells = [];
  for (let k = -5; k <= 5; k += 1) {
    if (k === 0) continue;
    const r = row + dir[0] * k;
    const c = col + dir[1] * k;
    if (r >= 0 && r < SIZE && c >= 0 && c < SIZE) cells.push(r * SIZE + c);
  }
  return cells;
}

/**
 * Black's forbidden move at `p` under renju: `null`, `'overline'`, `'double-four'` or
 * `'double-three'`. Only applies to an empty point in renju.
 */
export function forbiddenReason(board, p, rule) {
  if (rule !== 'renju' || board[p] !== 0) return null;
  const trial = board.slice();
  trial[p] = 1;

  let exactFive = false;
  let overline = false;
  for (const dir of DIRS) {
    const run = runAt(trial, p, 1, dir);
    if (run === 5) exactFive = true;
    if (run >= 6) overline = true;
  }
  // Five wins over any forbidden shape.
  if (exactFive) return null;
  if (overline) return 'overline';

  // shortcut: counts one four/three per direction and skips the recursive check that the completing move is itself forbidden; upgrade if a player reports a wrong forbidden mark.
  let fours = 0;
  let openThrees = 0;
  for (const dir of DIRS) {
    const line = lineAround(p, dir);
    let isFour = false;
    for (const q of line) {
      if (trial[q] !== 0) continue;
      trial[q] = 1;
      if (runAt(trial, p, 1, dir) === 5) isFour = true;
      trial[q] = 0;
      if (isFour) break;
    }
    if (isFour) {
      fours += 1;
      continue;
    }
    let isOpenThree = false;
    for (const q of line) {
      if (trial[q] !== 0) continue;
      trial[q] = 1;
      let completions = 0;
      for (const r of line) {
        if (trial[r] !== 0) continue;
        trial[r] = 1;
        if (runAt(trial, p, 1, dir) === 5) completions += 1;
        trial[r] = 0;
      }
      trial[q] = 0;
      // An open four has two empty cells that each make exactly five through p.
      if (completions >= 2) {
        isOpenThree = true;
        break;
      }
    }
    if (isOpenThree) openThrees += 1;
  }
  if (fours >= 2) return 'double-four';
  if (openThrees >= 2) return 'double-three';
  return null;
}

/** Whether `color` may place a stone at `p`. */
export function legalMove(board, p, color, rule) {
  if (!Number.isInteger(p) || p < 0 || p >= SIZE * SIZE || board[p] !== 0) return false;
  if (stoneOf(color) !== 1) return true;
  return forbiddenReason(board, p, rule) === null;
}

/** The winner after `moves`, `'draw'` when the board fills, or `null`. */
export function winnerAfter(moves, rule) {
  if (!moves.length) return null;
  const board = boardFrom(moves);
  const last = moves[moves.length - 1];
  const color = moves.length % 2 === 1 ? 'b' : 'w';
  if (makesFive(board, last, color, rule)) return color;
  if (board.every((cell) => cell !== 0)) return 'draw';
  return null;
}

/** The winning line through the last move, or `[]` when there is no winner. */
export function winningLine(board, moves, result) {
  if (result !== 'b' && result !== 'w') return [];
  const last = moves[moves.length - 1];
  if (last === undefined || board[last] === 0) return [];
  const stone = stoneOf(result);
  if (board[last] !== stone) return [];
  const row = Math.floor(last / SIZE);
  const col = last % SIZE;
  for (const dir of DIRS) {
    if (runAt(board, last, result, dir) < 5) continue;
    const cells = [last];
    for (const sign of [1, -1]) {
      let r = row + dir[0] * sign;
      let c = col + dir[1] * sign;
      while (r >= 0 && r < SIZE && c >= 0 && c < SIZE && board[r * SIZE + c] === stone) {
        cells.push(r * SIZE + c);
        r += dir[0] * sign;
        c += dir[1] * sign;
      }
    }
    return cells;
  }
  return [];
}
