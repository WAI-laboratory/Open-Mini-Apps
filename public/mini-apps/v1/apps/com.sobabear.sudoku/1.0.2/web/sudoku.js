export const SIZE = 9;
export const DIGITS = Array.from({ length: SIZE }, (_, index) => index + 1);
export const CELLS = Array.from({ length: SIZE * SIZE }, (_, index) => index);
export const CLUES = { easy: 43, medium: 35, hard: 27 };
export const LEVELS = Object.keys(CLUES);

const ALL_DIGITS = (1 << SIZE) - 1;
const HISTORY_LIMIT = 100;
const bit = (digit) => 1 << (digit - 1);
export const rowOf = (cell) => Math.floor(cell / SIZE);
export const columnOf = (cell) => cell % SIZE;
const boxOf = (cell) => Math.floor(rowOf(cell) / 3) * 3 + Math.floor(columnOf(cell) / 3);
export const sameGroup = (a, b) =>
  rowOf(a) === rowOf(b) || columnOf(a) === columnOf(b) || boxOf(a) === boxOf(b);
const PEERS = CELLS.map((cell) => CELLS.filter((other) => cell !== other && sameGroup(cell, other)));
export const noteDigits = (mask) => DIGITS.filter((digit) => mask & bit(digit));

function shuffled(items, random) {
  const result = [...items];
  for (let index = result.length - 1; index > 0; index -= 1) {
    const other = Math.floor(random() * (index + 1));
    [result[index], result[other]] = [result[other], result[index]];
  }
  return result;
}

function solve(puzzle, limit, random) {
  const values = [...puzzle];
  const rows = Array(SIZE).fill(0);
  const columns = Array(SIZE).fill(0);
  const boxes = Array(SIZE).fill(0);
  const empty = [];

  function candidates(cell) {
    return ALL_DIGITS & ~(rows[rowOf(cell)] | columns[columnOf(cell)] | boxes[boxOf(cell)]);
  }

  function toggle(cell, mask) {
    rows[rowOf(cell)] ^= mask;
    columns[columnOf(cell)] ^= mask;
    boxes[boxOf(cell)] ^= mask;
  }

  for (const cell of CELLS) {
    if (!values[cell]) {
      empty.push(cell);
    } else {
      const mask = bit(values[cell]);
      if (!(candidates(cell) & mask)) return { count: 0, solution: null };
      toggle(cell, mask);
    }
  }

  let count = 0;
  let solution = null;
  function search(depth) {
    if (depth === empty.length) {
      count += 1;
      if (!solution) solution = [...values];
      return;
    }

    // Start with the cell with the fewest options to bound the uniqueness search.
    let best = depth;
    let mask = candidates(empty[depth]);
    for (let index = depth + 1; index < empty.length; index += 1) {
      const next = candidates(empty[index]);
      if (MASK_COUNTS[next] < MASK_COUNTS[mask]) {
        best = index;
        mask = next;
      }
      if (mask === 0) return;
    }

    [empty[depth], empty[best]] = [empty[best], empty[depth]];
    const cell = empty[depth];
    const digits = noteDigits(mask);
    for (const digit of random ? shuffled(digits, random) : digits) {
      values[cell] = digit;
      toggle(cell, bit(digit));
      search(depth + 1);
      toggle(cell, bit(digit));
      if (count >= limit) break;
    }
    values[cell] = 0;
    [empty[depth], empty[best]] = [empty[best], empty[depth]];
  }

  search(0);
  return { count, solution };
}

const MASK_COUNTS = Array.from({ length: ALL_DIGITS + 1 }, (_, mask) => noteDigits(mask).length);
export const countSolutions = (puzzle) => solve(puzzle, 2).count;

export function newGame(difficulty = 'easy', random = Math.random) {
  const target = CLUES[difficulty];
  let best;
  // Retry from a different layout if the uniqueness check prevents reaching the target.
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const { solution } = solve(CELLS.map(() => 0), 1, random);
    const givens = [...solution];
    let clues = givens.length;
    for (const cell of shuffled(CELLS, random)) {
      givens[cell] = 0;
      if (countSolutions(givens) === 1) clues -= 1;
      else givens[cell] = solution[cell];
      if (clues === target) break;
    }
    if (!best || clues < best.clues) best = { givens, solution, clues };
    if (clues === target) break;
  }
  const { givens, solution } = best;
  return { difficulty, givens, solution, values: [...givens], notes: CELLS.map(() => 0), history: [], hints: 0, elapsedMs: 0 };
}

const isDigit = (digit) => Number.isInteger(digit) && digit >= 0 && digit <= SIZE;
const isMask = (mask) => Number.isInteger(mask) && mask >= 0 && mask <= ALL_DIGITS;
const isCell = (cell) => Number.isInteger(cell) && cell >= 0 && cell < CELLS.length;
const isDuration = (time) => Number.isFinite(time) && time >= 0;
const isCount = (count) => Number.isSafeInteger(count) && count >= 0;
const isBoard = (list, valid) => Array.isArray(list) && list.length === CELLS.length && CELLS.every((cell) => valid(list[cell]));

export function cleanGame(raw) {
  if (!raw || !LEVELS.includes(raw.difficulty)) return null;
  if (!isBoard(raw.solution, (digit) => isDigit(digit) && digit !== 0) || countSolutions(raw.solution) !== 1) return null;
  if (!isBoard(raw.givens, isDigit) || !isBoard(raw.values, isDigit) || !isBoard(raw.notes, isMask)) return null;
  if (CELLS.some((cell) =>
    (raw.givens[cell] && (raw.givens[cell] !== raw.solution[cell] || raw.values[cell] !== raw.givens[cell]))
    || (raw.values[cell] && raw.notes[cell]))) return null;
  const history = Array.isArray(raw.history) ? raw.history.slice(-HISTORY_LIMIT).filter((move) =>
    move && isCell(move.cell) && !raw.givens[move.cell] && Array.isArray(move.before)
    && move.before.length > 0 && move.before.every((entry) =>
      entry && isCell(entry.cell) && !raw.givens[entry.cell] && isDigit(entry.value)
      && isMask(entry.notes) && (!entry.value || !entry.notes))) : [];
  return {
    difficulty: raw.difficulty, givens: raw.givens, solution: raw.solution, values: raw.values, notes: raw.notes, history,
    hints: isCount(raw.hints) ? raw.hints : 0,
    elapsedMs: isDuration(raw.elapsedMs) ? raw.elapsedMs : 0,
  };
}

export const isSolved = (game) => CELLS.every((cell) => game.values[cell] === game.solution[cell]);
export const canEdit = (game, cell) => isCell(cell) && !game.givens[cell] && !isSolved(game);

export function conflicts(values) {
  return new Set(CELLS.filter((cell) => values[cell] && PEERS[cell].some((peer) => values[peer] === values[cell])));
}

export function play(game, cell, digit, { note = false, hint = false } = {}) {
  if (!canEdit(game, cell) || !isDigit(digit)) return game;
  const values = [...game.values];
  const notes = [...game.notes];
  if (note && digit) {
    values[cell] = 0;
    notes[cell] ^= bit(digit);
  } else {
    values[cell] = digit;
    notes[cell] = 0;
    if (digit && (digit !== game.values[cell] || hint)) {
      for (const peer of PEERS[cell]) notes[peer] &= ~bit(digit);
    }
  }
  const before = CELLS.filter((index) => values[index] !== game.values[index] || notes[index] !== game.notes[index])
    .map((index) => ({ cell: index, value: game.values[index], notes: game.notes[index] }));
  if (!before.length) return game;
  return {
    ...game, values, notes, history: [...game.history.slice(1 - HISTORY_LIMIT), { cell, before }],
    hints: game.hints + Number(hint),
  };
}

export function undo(game) {
  if (!game.history.length || isSolved(game)) return game;
  const values = [...game.values];
  const notes = [...game.notes];
  for (const { cell, value, notes: previousNotes } of game.history.at(-1).before) {
    values[cell] = value;
    notes[cell] = previousNotes;
  }
  return { ...game, values, notes, history: game.history.slice(0, -1) };
}

export function hintCell(game, selected) {
  const incorrect = (cell) => game.values[cell] !== game.solution[cell];
  if (isCell(selected) && incorrect(selected)) return selected;
  return CELLS.find((cell) => game.values[cell] === 0) ?? CELLS.find(incorrect);
}

export function cleanBestTimes(raw) {
  return Object.fromEntries(LEVELS.map((level) => [level, isDuration(raw?.[level]) ? raw[level] : null]));
}
