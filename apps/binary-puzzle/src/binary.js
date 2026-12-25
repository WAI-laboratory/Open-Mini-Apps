export const SIZES = { easy: 6, medium: 8, hard: 10 };
export const LEVELS = Object.keys(SIZES);

export const RATIOS = { easy: 0.5, medium: 0.4, hard: 0.35 };
const COLORS = [1, 2];
const HISTORY_LIMIT = 100;

function shuffled(items, random) {
  const result = [...items];
  for (let index = result.length - 1; index > 0; index -= 1) {
    const other = Math.floor(random() * (index + 1));
    [result[index], result[other]] = [result[other], result[index]];
  }
  return result;
}

/**
 * Cells that break a rule: three of a color in a row, a color past n/2 in a
 * row or column, or two full rows or columns that are the same.
 */
export function violations(values, n) {
  const bad = new Set();
  const half = n / 2;
  const rowCode = new Array(n);
  const rowCount = new Array(n);
  const rowOnes = new Array(n);
  const rowTwos = new Array(n);
  const colCode = new Array(n).fill(0);
  const colCount = new Array(n).fill(0);
  const colOnes = new Array(n).fill(0);
  const colTwos = new Array(n).fill(0);

  for (let row = 0; row < n; row += 1) {
    const base = row * n;
    let code = 0;
    let filled = 0;
    let ones = 0;
    let twos = 0;
    for (let column = 0; column < n; column += 1) {
      const cell = base + column;
      const value = values[cell];
      code = (code << 2) | value;
      colCode[column] = (colCode[column] << 2) | value;
      if (value !== 0) {
        filled += 1;
        colCount[column] += 1;
        if (value === 1) {
          ones += 1;
          colOnes[column] += 1;
        } else if (value === 2) {
          twos += 1;
          colTwos[column] += 1;
        }
      }
      if (column >= 2 && value !== 0 && value === values[cell - 1] && value === values[cell - 2]) {
        bad.add(cell - 2).add(cell - 1).add(cell);
      }
      if (row >= 2 && value !== 0 && value === values[cell - n] && value === values[cell - 2 * n]) {
        bad.add(cell - 2 * n).add(cell - n).add(cell);
      }
    }
    rowCode[row] = code;
    rowCount[row] = filled;
    rowOnes[row] = ones;
    rowTwos[row] = twos;
  }

  for (let row = 0; row < n; row += 1) {
    const excess = rowOnes[row] > half ? 1 : rowTwos[row] > half ? 2 : 0;
    if (!excess) continue;
    for (let column = 0; column < n; column += 1) {
      const cell = row * n + column;
      if (values[cell] === excess) bad.add(cell);
    }
  }
  for (let column = 0; column < n; column += 1) {
    const excess = colOnes[column] > half ? 1 : colTwos[column] > half ? 2 : 0;
    if (!excess) continue;
    for (let row = 0; row < n; row += 1) {
      const cell = row * n + column;
      if (values[cell] === excess) bad.add(cell);
    }
  }

  for (let first = 0; first < n; first += 1) {
    if (rowCount[first] !== n) continue;
    for (let second = first + 1; second < n; second += 1) {
      if (rowCount[second] !== n || rowCode[first] !== rowCode[second]) continue;
      for (let column = 0; column < n; column += 1) {
        bad.add(first * n + column);
        bad.add(second * n + column);
      }
    }
  }
  for (let first = 0; first < n; first += 1) {
    if (colCount[first] !== n) continue;
    for (let second = first + 1; second < n; second += 1) {
      if (colCount[second] !== n || colCode[first] !== colCode[second]) continue;
      for (let row = 0; row < n; row += 1) {
        bad.add(row * n + first);
        bad.add(row * n + second);
      }
    }
  }

  return bad;
}

/** Quick check of the row and column counts and triples around one cell. */
function fits(values, n, cell, value) {
  const row = Math.floor(cell / n);
  const column = cell % n;
  const half = n / 2;
  let rowSame = 0;
  let columnSame = 0;
  for (let index = 0; index < n; index += 1) {
    if (values[row * n + index] === value) rowSame += 1;
    if (values[index * n + column] === value) columnSame += 1;
  }
  if (rowSame >= half || columnSame >= half) return false;
  if (column >= 2 && values[cell - 1] === value && values[cell - 2] === value) return false;
  if (column >= 1 && column < n - 1 && values[cell - 1] === value && values[cell + 1] === value) return false;
  if (column < n - 2 && values[cell + 1] === value && values[cell + 2] === value) return false;
  if (row >= 2 && values[cell - n] === value && values[cell - 2 * n] === value) return false;
  if (row >= 1 && row < n - 1 && values[cell - n] === value && values[cell + n] === value) return false;
  if (row < n - 2 && values[cell + n] === value && values[cell + 2 * n] === value) return false;
  return true;
}

/** After a placement: if the cell's row or column just became full, it must differ from every other full row or column. */
function lineUnique(values, n, cell) {
  const row = Math.floor(cell / n);
  const column = cell % n;
  const rowAt = (r, i) => values[r * n + i];
  const colAt = (c, i) => values[i * n + c];
  const full = (at, k) => { for (let i = 0; i < n; i += 1) if (!at(k, i)) return false; return true; };
  const same = (at, a, b) => { for (let i = 0; i < n; i += 1) if (at(a, i) !== at(b, i)) return false; return true; };
  if (full(rowAt, row)) for (let r = 0; r < n; r += 1) if (r !== row && full(rowAt, r) && same(rowAt, r, row)) return false;
  if (full(colAt, column)) for (let c = 0; c < n; c += 1) if (c !== column && full(colAt, c) && same(colAt, c, column)) return false;
  return true;
}

/**
 * Backtracking solver. Fills empty cells in row-major order with only values
 * that keep the board valid, and stops once `limit` solutions are found.
 */
export function solve(puzzle, n, limit = 1, random) {
  const values = [...puzzle];
  if (values.length !== n * n || violations(values, n).size > 0) {
    return { count: 0, solution: null };
  }
  let count = 0;
  let solution = null;

  function search(start) {
    let cell = start;
    while (cell < values.length && values[cell] !== 0) cell += 1;
    if (cell === values.length) {
      count += 1;
      if (!solution) solution = [...values];
      return;
    }
    const options = random ? shuffled(COLORS, random) : COLORS;
    for (const value of options) {
      if (fits(values, n, cell, value)) {
        values[cell] = value;
        if (lineUnique(values, n, cell)) {
          search(cell + 1);
          if (count >= limit) {
            values[cell] = 0;
            return;
          }
        }
        values[cell] = 0;
      }
    }
  }

  search(0);
  return { count, solution };
}

export const countSolutions = (puzzle, n) => solve(puzzle, n, 2).count;

export function newGame(level = 'easy', random = Math.random) {
  const n = SIZES[level];
  const total = n * n;
  const target = Math.round(total * RATIOS[level]);
  const cells = Array.from({ length: total }, (_, cell) => cell);
  let best;
  // Retry from a different layout if the uniqueness check prevents reaching the target.
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const { solution } = solve(cells.map(() => 0), n, 1, random);
    const givens = [...solution];
    let clues = givens.length;
    for (const cell of shuffled(cells, random)) {
      givens[cell] = 0;
      if (countSolutions(givens, n) === 1) clues -= 1;
      else givens[cell] = solution[cell];
      if (clues === target) break;
    }
    if (!best || clues < best.clues) best = { givens, solution, clues };
    if (clues === target) break;
  }
  const { givens, solution } = best;
  return { level, n, givens, solution, values: [...givens], history: [], hints: 0, elapsedMs: 0 };
}

const isDur = (time) => Number.isFinite(time) && time >= 0;
const isColor = (value) => Number.isInteger(value) && value >= 0 && value <= 2;
const isFilled = (value) => value === 1 || value === 2;
const isCell = (cell, n) => Number.isInteger(cell) && cell >= 0 && cell < n * n;
const isCount = (count) => Number.isSafeInteger(count) && count >= 0;

export const isSolved = (game) => game.solution.length === game.values.length
  && game.values.every((value, cell) => value === game.solution[cell]);

export const canEdit = (game, cell) => isCell(cell, game.n) && !game.givens[cell] && !isSolved(game);

export function play(game, cell) {
  if (!canEdit(game, cell)) return game;
  const before = game.values[cell];
  const values = [...game.values];
  values[cell] = (before + 1) % 3;
  const history = [...game.history.slice(1 - HISTORY_LIMIT), { cell, before }];
  return { ...game, values, history };
}

export function undo(game) {
  if (!game.history.length || isSolved(game)) return game;
  const { cell, before } = game.history[game.history.length - 1];
  const values = [...game.values];
  values[cell] = before;
  return { ...game, values, history: game.history.slice(0, -1) };
}

export function hintCell(game, selected) {
  if (isSolved(game)) return game;
  const wrong = (cell) => !game.givens[cell] && game.values[cell] !== game.solution[cell];
  let cell;
  if (isCell(selected, game.n) && wrong(selected)) cell = selected;
  else {
    for (let index = 0; index < game.values.length; index += 1) {
      if (wrong(index) && game.values[index] === 0) {
        cell = index;
        break;
      }
    }
    if (cell === undefined) {
      for (let index = 0; index < game.values.length; index += 1) {
        if (wrong(index)) {
          cell = index;
          break;
        }
      }
    }
  }
  if (cell === undefined) return game;
  const values = [...game.values];
  const before = values[cell];
  values[cell] = game.solution[cell];
  return {
    ...game,
    values,
    history: [...game.history.slice(1 - HISTORY_LIMIT), { cell, before }],
    hints: game.hints + 1,
  };
}

export function cleanGame(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  if (!LEVELS.includes(raw.level)) return null;
  const n = SIZES[raw.level];
  if (raw.n !== n) return null;
  const total = n * n;
  const isBoard = (list, valid) => {
    if (!Array.isArray(list) || list.length !== total) return false;
    for (let i = 0; i < total; i += 1) {
      if (!valid(list[i])) return false;
    }
    return true;
  };
  if (!isBoard(raw.solution, isFilled) || countSolutions(raw.solution, n) !== 1) return null;
  if (!isBoard(raw.givens, isColor) || !isBoard(raw.values, isColor)) return null;
  for (let cell = 0; cell < total; cell += 1) {
    const given = raw.givens[cell];
    if (given && (given !== raw.solution[cell] || raw.values[cell] !== given)) return null;
  }
  const history = Array.isArray(raw.history)
    ? raw.history
      .slice(-HISTORY_LIMIT)
      .filter((move) => move && typeof move === 'object' && isCell(move.cell, n) && !raw.givens[move.cell] && isColor(move.before))
      .map(({ cell, before }) => ({ cell, before }))
    : [];
  return {
    level: raw.level,
    n,
    givens: [...raw.givens],
    solution: [...raw.solution],
    values: [...raw.values],
    history,
    hints: isCount(raw.hints) ? raw.hints : 0,
    elapsedMs: isDur(raw.elapsedMs) ? raw.elapsedMs : 0,
  };
}

export function cleanBestTimes(raw) {
  return Object.fromEntries(LEVELS.map((level) => [level, isDur(raw?.[level]) ? raw[level] : null]));
}
