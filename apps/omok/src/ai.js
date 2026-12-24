/** Computer opponent for Omok. No DOM. */
import { SIZE, boardFrom, idx, legalMove, makesFive } from './omok.js';

export const LEVELS = {
  easy: { defense: 0.3, top: 5, random: true },
  medium: { defense: 0.9, top: 1, random: false },
  hard: { defense: 0.9, top: 8, depth: 2 },
};

const DIRS = [
  [0, 1],
  [1, 0],
  [1, 1],
  [1, -1],
];

const STONE = { b: 1, w: 2 };
const stoneOf = (color) => (typeof color === 'string' ? STONE[color] : color);
const other = (color) => (color === 'b' ? 'w' : 'b');

/** Empty points within two cells of a stone, or the center when the board is empty. */
function candidateCells(board) {
  const found = new Set();
  for (let p = 0; p < SIZE * SIZE; p += 1) {
    if (board[p] === 0) continue;
    const row = Math.floor(p / SIZE);
    const col = p % SIZE;
    for (let dr = -2; dr <= 2; dr += 1) {
      const r = row + dr;
      if (r < 0 || r >= SIZE) continue;
      for (let dc = -2; dc <= 2; dc += 1) {
        const c = col + dc;
        if (c < 0 || c >= SIZE) continue;
        const q = r * SIZE + c;
        if (board[q] === 0) found.add(q);
      }
    }
  }
  if (!found.size) return [];
  return [...found].sort((a, b) => a - b);
}

/** Run and open ends if `stone` were placed at the empty point `p`. */
function runWith(board, p, stone, dir) {
  const row = Math.floor(p / SIZE);
  const col = p % SIZE;
  let count = 1;
  let ends = 0;
  for (const sign of [1, -1]) {
    let r = row + dir[0] * sign;
    let c = col + dir[1] * sign;
    while (r >= 0 && r < SIZE && c >= 0 && c < SIZE && board[r * SIZE + c] === stone) {
      count += 1;
      r += dir[0] * sign;
      c += dir[1] * sign;
    }
    if (r >= 0 && r < SIZE && c >= 0 && c < SIZE && board[r * SIZE + c] === 0) ends += 1;
  }
  return { count, ends };
}

/** Value of `color` playing at `p`: 5, open/closed 4, 3 and 2 in every direction. */
function shapeValue(board, p, color, rule) {
  const stone = stoneOf(color);
  let total = 0;
  for (const dir of DIRS) {
    const { count, ends } = runWith(board, p, stone, dir);
    if (count >= 5) {
      // An overline is not a win for Black in renju.
      if (!(rule === 'renju' && color === 'b' && count > 5)) total += 100000;
    } else if (count === 4) {
      total += ends === 2 ? 10000 : ends === 1 ? 1000 : 0;
    } else if (count === 3) {
      total += ends === 2 ? 1000 : ends === 1 ? 100 : 0;
    } else if (count === 2) {
      total += ends === 2 ? 100 : ends === 1 ? 10 : 0;
    }
  }
  return total;
}

/** My attack plus the opponent's value at the same point scaled by the defense weight. */
function candidateScore(board, p, color, rule, defense) {
  return shapeValue(board, p, color, rule) + defense * shapeValue(board, p, other(color), rule);
}

function scoredMoves(board, color, rule, defense) {
  const moves = [];
  for (const p of candidateCells(board)) {
    if (!legalMove(board, p, color, rule)) continue;
    moves.push({ p, score: candidateScore(board, p, color, rule, defense) });
  }
  moves.sort((a, b) => b.score - a.score || a.p - b.p);
  return moves;
}

/** The best score the opponent can get on `board`, for the two-ply search. */
function bestReplyScore(board, color, rule, defense) {
  let best = 0;
  for (const { score } of scoredMoves(board, color, rule, defense)) {
    if (score > best) best = score;
  }
  return best;
}

/**
 * Picks a move for `color` from `moves`: wins first, then blocks a win, then scores.
 * `random` lets tests fix the easy level's choice.
 */
export function chooseMove(moves, { level = 'medium', rule = 'freestyle', color = 'b', random = Math.random } = {}) {
  if (moves.length >= SIZE * SIZE) return null;
  if (!moves.length) return idx(7, 7);
  const board = boardFrom(moves);
  const config = LEVELS[level] || LEVELS.medium;
  const legal = candidateCells(board).filter((p) => legalMove(board, p, color, rule));
  if (!legal.length) return null;

  const wins = legal.filter((p) => makesFive(board, p, color, rule));
  if (wins.length) return wins[0];

  const opponent = other(color);
  const blocks = legal.filter((p) => legalMove(board, p, opponent, rule) && makesFive(board, p, opponent, rule));
  if (blocks.length) return blocks[0];

  const scored = legal
    .map((p) => ({ p, score: candidateScore(board, p, color, rule, config.defense) }))
    .sort((a, b) => b.score - a.score || a.p - b.p);
  const top = scored.slice(0, config.top);

  if (config.depth === 2) {
    let bestMove = top[0].p;
    let bestValue = -Infinity;
    const stone = stoneOf(color);
    for (const candidate of top) {
      const next = board.slice();
      next[candidate.p] = stone;
      const value = candidate.score - bestReplyScore(next, opponent, rule, config.defense);
      if (value > bestValue) {
        bestValue = value;
        bestMove = candidate.p;
      }
    }
    return bestMove;
  }

  if (config.random) {
    const pick = Math.min(top.length - 1, Math.floor(random() * top.length));
    return top[Math.max(0, pick)].p;
  }
  return top[0].p;
}
