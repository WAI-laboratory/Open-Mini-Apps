/**
 * Counter and scoreboard rules. Pure functions on plain objects so they can be
 * tested without a DOM; the app stores the results in IndexedDB.
 */

export const MAX_VALUE = 999999;
export const MAX_STEP = 1000;
export const MAX_COUNTERS = 30;
export const MAX_NAME = 40;
export const UNDO_LIMIT = 50;

const clamp = (n) => Math.min(MAX_VALUE, Math.max(0, n));

/** A whole number from what someone typed, or NaN. Accepts "1,000" and spaces. */
export function parseWhole(text) {
  const clean = String(text ?? '').replace(/[\s,_']/g, '');
  return /^\d+$/.test(clean) ? Number(clean) : NaN;
}

export function newCounter(id, name) {
  return { id, name: String(name).slice(0, MAX_NAME), value: 0, step: 1, target: null };
}

/** Adds (direction 1) or removes (direction -1) one step. Never below 0. */
export function bump(counter, direction) {
  return { ...counter, value: clamp(counter.value + direction * counter.step) };
}

export function reset(counter) {
  return { ...counter, value: 0 };
}

/** 0…1 toward the target, or null when there is none. */
export function progress(counter) {
  if (!counter.target) return null;
  return Math.min(1, counter.value / counter.target);
}

/**
 * Checks the edit form. Returns { error } with a string key, or { value } with
 * the cleaned fields.
 */
export function readCounterForm({ name, step, target }) {
  const cleanName = String(name || '').trim().slice(0, MAX_NAME);
  if (!cleanName) return { error: 'nameRequired' };
  const stepValue = parseWhole(step);
  if (!Number.isInteger(stepValue) || stepValue < 1 || stepValue > MAX_STEP) return { error: 'stepRange' };
  let targetValue = null;
  if (String(target ?? '').trim() !== '') {
    targetValue = parseWhole(target);
    if (!Number.isInteger(targetValue) || targetValue < 1 || targetValue > MAX_VALUE) return { error: 'targetRange' };
  }
  return { value: { name: cleanName, step: stepValue, target: targetValue } };
}

/** Sum of all counters, for the summary line. */
export function total(counters) {
  return counters.reduce((sum, c) => sum + c.value, 0);
}

// MARK: - Scoreboard

export function newGame(nameA, nameB) {
  return { a: { name: nameA, score: 0 }, b: { name: nameB, score: 0 }, history: [] };
}

/** Adds `delta` points to side "a" or "b" and remembers it for undo. */
export function score(game, side, delta) {
  const before = game[side].score;
  const after = clamp(before + delta);
  if (after === before) return game;
  return {
    ...game,
    [side]: { ...game[side], score: after },
    history: [...game.history, { side, delta: after - before }].slice(-UNDO_LIMIT),
  };
}

export function undo(game) {
  if (!game.history.length) return game;
  const last = game.history[game.history.length - 1];
  return {
    ...game,
    [last.side]: { ...game[last.side], score: clamp(game[last.side].score - last.delta) },
    history: game.history.slice(0, -1),
  };
}

/** Zero scores, keep names. */
export function resetGame(game) {
  return { ...game, a: { ...game.a, score: 0 }, b: { ...game.b, score: 0 }, history: [] };
}

/** Teams change ends: the sides trade places, scores and undo included. */
export function swapSides(game) {
  const flip = { a: 'b', b: 'a' };
  return { a: game.b, b: game.a, history: game.history.map((entry) => ({ ...entry, side: flip[entry.side] })) };
}

export function leader(game) {
  if (game.a.score === game.b.score) return null;
  return game.a.score > game.b.score ? 'a' : 'b';
}

// MARK: - CSV export

/** Quotes a CSV cell only when it contains a comma, quote or newline. */
function csvCell(value) {
  const text = String(value ?? '');
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function csvRows(header, rows) {
  return [header, ...rows].map((row) => row.map(csvCell).join(',')).join('\n') + '\n';
}

/** Counters as CSV: Counter,Value,Step,Goal. */
export function countersCsv(counters, header = { name: 'Counter', value: 'Value', step: 'Step', target: 'Goal' }) {
  return csvRows(
    [header.name, header.value, header.step, header.target],
    counters.map((counter) => [counter.name, counter.value, counter.step, counter.target ?? '']),
  );
}

/** The two-team scoreboard as CSV: Team,Score. */
export function scoreCsv(game, header = { team: 'Team', score: 'Score' }) {
  return csvRows(
    [header.team, header.score],
    [
      [game.a.name, game.a.score],
      [game.b.name, game.b.score],
    ],
  );
}
