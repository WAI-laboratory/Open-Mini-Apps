/** Game records, take-backs and results. No DOM. */
import { START_FEN } from './chess.js';

export const MODES = ['computer', 'friend'];
export const SIDES = ['w', 'b', 'random'];
export const LEVEL_IDS = ['easy', 'medium', 'hard'];

export const DEFAULT_SETTINGS = { mode: 'computer', side: 'w', level: 'medium' };

export function cleanSettings(raw) {
  const s = raw && typeof raw === 'object' ? raw : {};
  return {
    mode: MODES.includes(s.mode) ? s.mode : DEFAULT_SETTINGS.mode,
    side: SIDES.includes(s.side) ? s.side : DEFAULT_SETTINGS.side,
    level: LEVEL_IDS.includes(s.level) ? s.level : DEFAULT_SETTINGS.level,
  };
}

/** A fresh game from settings. `random()` picks the side when the side is "random". */
export function newGame(settings, random = Math.random) {
  const s = cleanSettings(settings);
  const human = s.side === 'random' ? (random() < 0.5 ? 'w' : 'b') : s.side;
  return { fen: START_FEN, moves: [], mode: s.mode, level: s.level, human, result: null, reason: '', counted: false };
}

export function cleanGame(raw) {
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.moves)) return null;
  return {
    fen: typeof raw.fen === 'string' ? raw.fen : START_FEN,
    moves: raw.moves.filter((m) => typeof m === 'string' && /^[a-h][1-8][a-h][1-8][qrbn]?$/.test(m)),
    mode: MODES.includes(raw.mode) ? raw.mode : 'computer',
    level: LEVEL_IDS.includes(raw.level) ? raw.level : 'medium',
    human: raw.human === 'b' ? 'b' : 'w',
    result: ['1-0', '0-1', '1/2-1/2'].includes(raw.result) ? raw.result : null,
    reason: typeof raw.reason === 'string' ? raw.reason : '',
    counted: Boolean(raw.counted),
  };
}

/** Whose turn it is after `count` moves from the start position. */
export const turnAfter = (count) => (count % 2 === 0 ? 'w' : 'b');

/**
 * The moves left after taking back. Against the computer, it goes back to the last time it
 * was your turn (usually two moves). With a friend, one move.
 */
export function takeBack(game) {
  if (!game.moves.length || game.result) return game;
  let moves = game.moves.slice(0, -1);
  if (game.mode === 'computer') {
    while (moves.length && turnAfter(moves.length) !== game.human) moves = moves.slice(0, -1);
    // Playing Black, the computer's first move stays.
    if (turnAfter(moves.length) !== game.human) return game;
  }
  if (moves.length === game.moves.length) return game;
  return { ...game, moves };
}

export function canTakeBack(game) {
  return takeBack(game) !== game;
}

/** 'won', 'lost' or 'drawn' for the human against the computer. */
export function outcomeFor(result, human) {
  if (result === '1/2-1/2') return 'drawn';
  const whiteWon = result === '1-0';
  return (whiteWon && human === 'w') || (!whiteWon && human === 'b') ? 'won' : 'lost';
}

export function emptyStats() {
  const blank = () => ({ won: 0, drawn: 0, lost: 0 });
  return { easy: blank(), medium: blank(), hard: blank() };
}

export function cleanStats(raw) {
  const stats = emptyStats();
  if (!raw || typeof raw !== 'object') return stats;
  for (const level of LEVEL_IDS) {
    for (const key of ['won', 'drawn', 'lost']) {
      const n = raw[level] && Number(raw[level][key]);
      stats[level][key] = Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
    }
  }
  return stats;
}

/** Adds a finished computer game to the record once. */
export function recordGame(stats, game) {
  if (game.mode !== 'computer' || !game.result || game.counted) return { stats, game };
  const next = cleanStats(stats);
  next[game.level][outcomeFor(game.result, game.human)] += 1;
  return { stats: next, game: { ...game, counted: true } };
}

/** Move pairs for the move list: [{n: 1, white: 'e4', black: 'e5'}, ...]. */
export function movePairs(sans) {
  const pairs = [];
  for (let i = 0; i < sans.length; i += 2) pairs.push({ n: i / 2 + 1, white: sans[i], black: sans[i + 1] || '' });
  return pairs;
}

/** A PGN tag value with quotes and backslashes escaped. */
function pgnTag(value) {
  return String(value ?? '').replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

/** PGN dates are local calendar dates in YYYY.MM.DD form. */
function pgnDate(date) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}.${pad(date.getMonth() + 1)}.${pad(date.getDate())}`;
}

/**
 * A portable PGN for the current game, so it can be pasted into an analysis
 * board or sent to a coach. `sans` is the move list from `replay`.
 */
export function toPgn(game, sans, { white = 'White', black = 'Black', date = new Date(), event = 'Casual game', site = 'sobabear.com' } = {}) {
  const result = game.result || '*';
  const tags = [
    ['Event', event],
    ['Site', site],
    ['Date', pgnDate(date)],
    ['Round', '-'],
    ['White', white],
    ['Black', black],
    ['Result', result],
  ];
  const moves = [];
  for (let i = 0; i < sans.length; i += 2) {
    moves.push(`${i / 2 + 1}.`, sans[i]);
    if (sans[i + 1]) moves.push(sans[i + 1]);
  }
  moves.push(result);
  return `${tags.map(([name, value]) => `[${name} "${pgnTag(value)}"]`).join('\n')}\n\n${moves.join(' ')}\n`;
}
