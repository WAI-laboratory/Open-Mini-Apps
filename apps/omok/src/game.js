/** Game records, take-backs and results. No DOM. */
import { RULES, emptyBoard, legalMove } from './omok.js';

export const MODES = ['computer', 'friend'];
export const SIDES = ['b', 'w', 'random'];
export const LEVEL_IDS = ['easy', 'medium', 'hard'];

export const DEFAULT_SETTINGS = { mode: 'computer', side: 'b', level: 'medium', rule: 'freestyle' };

/** Korean devices start with renju; everywhere else plays freestyle. */
export function defaultRule(region) {
  return region === 'KR' ? 'renju' : 'freestyle';
}

export function cleanSettings(raw, region = '') {
  const s = raw && typeof raw === 'object' ? raw : {};
  return {
    mode: MODES.includes(s.mode) ? s.mode : DEFAULT_SETTINGS.mode,
    side: SIDES.includes(s.side) ? s.side : DEFAULT_SETTINGS.side,
    level: LEVEL_IDS.includes(s.level) ? s.level : DEFAULT_SETTINGS.level,
    rule: RULES.includes(s.rule) ? s.rule : defaultRule(region),
  };
}

/** A fresh game from settings. `random()` picks the side when the side is "random". */
export function newGame(settings, random = Math.random) {
  const s = cleanSettings(settings);
  const human = s.side === 'random' ? (random() < 0.5 ? 'b' : 'w') : s.side;
  return { moves: [], mode: s.mode, level: s.level, rule: s.rule, human, result: null, counted: false };
}

/** A saved game, or null if any move is out of range, repeated or forbidden. */
export function cleanGame(raw) {
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.moves)) return null;
  const rule = RULES.includes(raw.rule) ? raw.rule : DEFAULT_SETTINGS.rule;
  const board = emptyBoard();
  let stone = 'b';
  for (const p of raw.moves) {
    if (!Number.isInteger(p) || p < 0 || p >= board.length) return null;
    if (!legalMove(board, p, stone, rule)) return null;
    board[p] = stone === 'b' ? 1 : 2;
    stone = stone === 'b' ? 'w' : 'b';
  }
  return {
    moves: raw.moves.slice(),
    mode: MODES.includes(raw.mode) ? raw.mode : 'computer',
    level: LEVEL_IDS.includes(raw.level) ? raw.level : 'medium',
    rule,
    human: raw.human === 'w' ? 'w' : 'b',
    result: ['b', 'w', 'draw'].includes(raw.result) ? raw.result : null,
    counted: Boolean(raw.counted),
  };
}

/** Whose turn it is after `count` moves from the start position. */
export const turnAfter = (count) => (count % 2 === 0 ? 'b' : 'w');

/**
 * The moves left after taking back. Against the computer, it goes back to the last time it
 * was your turn (usually two moves). With a friend, one move.
 */
export function takeBack(game) {
  if (!game.moves.length || game.result) return game;
  let moves = game.moves.slice(0, -1);
  if (game.mode === 'computer') {
    while (moves.length && turnAfter(moves.length) !== game.human) moves = moves.slice(0, -1);
    // Playing White, the computer's first move stays.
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
  if (result === 'draw') return 'drawn';
  return result === human ? 'won' : 'lost';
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
