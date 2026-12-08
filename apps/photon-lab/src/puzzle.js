/**
 * Board rules for Photon Lab: the tray, placing and turning pieces, the part
 * of the board a phone shows, and saved progress. No DOM.
 */
import { LEVELS } from './levels.js';
import { TILES } from './optics.js';

const key = (i, j) => `${i},${j}`;

/** Pieces the player starts with: every piece in the level that is not fixed. */
export function trayFor(level) {
  const tray = {};
  for (const t of level.tiles) if (!t.frozen) tray[t.name] = (tray[t.name] || 0) + 1;
  return tray;
}

export const fixedTiles = (level) => level.tiles.filter((t) => t.frozen);

/** Fixed pieces plus the player's pieces, ready for `evaluate`. */
export const boardTiles = (level, placed) => [...fixedTiles(level), ...placed.map((p) => ({ ...p, frozen: false }))];

/** Pieces still in the tray. */
export function remaining(level, placed) {
  const tray = trayFor(level);
  for (const p of placed) tray[p.name] = (tray[p.name] || 0) - 1;
  return Object.fromEntries(Object.entries(tray).filter(([, n]) => n > 0));
}

/**
 * The part of the board worth showing: every square any piece of the level
 * (including the solution) uses, plus one square of margin.
 */
export function cropFor(level) {
  const is = level.tiles.map((t) => t.i);
  const js = level.tiles.map((t) => t.j);
  return {
    i0: Math.max(0, Math.min(...is) - 1),
    i1: Math.min(level.width - 1, Math.max(...is) + 1),
    j0: Math.max(0, Math.min(...js) - 1),
    j1: Math.min(level.height - 1, Math.max(...js) + 1),
  };
}

export const inCrop = (crop, i, j) => i >= crop.i0 && i <= crop.i1 && j >= crop.j0 && j <= crop.j1;

export function tileAt(level, placed, i, j) {
  return fixedTiles(level).find((t) => t.i === i && t.j === j) || placed.find((p) => p.i === i && p.j === j) || null;
}

/** Puts a piece from the tray on an empty square. */
export function place(level, placed, name, i, j) {
  if (!remaining(level, placed)[name]) return placed;
  if (!inCrop(cropFor(level), i, j) || tileAt(level, placed, i, j)) return placed;
  return [...placed, { i, j, name, rotation: 0 }];
}

/** Turns the player's piece on a square to its next orientation. */
export function rotate(placed, i, j) {
  return placed.map((p) => (p.i === i && p.j === j ? { ...p, rotation: (p.rotation + 1) % TILES[p.name].maxRotation } : p));
}

/** Moves the player's piece to an empty square, keeping its orientation. */
export function move(level, placed, from, to) {
  const piece = placed.find((p) => p.i === from.i && p.j === from.j);
  if (!piece || (from.i === to.i && from.j === to.j)) return placed;
  if (!inCrop(cropFor(level), to.i, to.j) || tileAt(level, placed, to.i, to.j)) return placed;
  return placed.map((p) => (p === piece ? { ...p, i: to.i, j: to.j } : p));
}

/** Puts the player's piece back in the tray. */
export const removeAt = (placed, i, j) => placed.filter((p) => !(p.i === i && p.j === j));

/**
 * Maps between board squares and what the screen shows. When `turned`, the
 * board is turned a quarter clockwise so a wide board fits a tall phone.
 */
export function viewFor(crop, turned) {
  const width = crop.i1 - crop.i0 + 1;
  const height = crop.j1 - crop.j0 + 1;
  return {
    turned,
    columns: turned ? height : width,
    rows: turned ? width : height,
    toScreen(i, j) {
      const x = i - crop.i0;
      const y = j - crop.j0;
      return turned ? { col: height - 1 - y, row: x } : { col: x, row: y };
    },
    toBoard(col, row) {
      return turned ? { i: crop.i0 + row, j: crop.j0 + (height - 1 - col) } : { i: crop.i0 + col, j: crop.j0 + row };
    },
  };
}

/** Turns the board when that makes squares bigger on a screen of this shape. */
export function shouldTurn(crop, availableWidth, availableHeight) {
  const width = crop.i1 - crop.i0 + 1;
  const height = crop.j1 - crop.j0 + 1;
  const flat = Math.min(availableWidth / width, availableHeight / height);
  const turned = Math.min(availableWidth / height, availableHeight / width);
  return turned > flat * 1.08;
}

// MARK: - Progress

export function newProgress() {
  return { level: 1, solved: {}, boards: {} };
}

/** Cleans saved progress; drops anything that doesn't fit the levels. */
export function restoreProgress(saved) {
  const progress = newProgress();
  if (!saved || typeof saved !== 'object') return progress;
  const byId = new Map(LEVELS.map((l) => [l.id, l]));
  if (byId.has(saved.level)) progress.level = saved.level;
  for (const [id, value] of Object.entries(saved.solved || {})) {
    if (byId.has(Number(id)) && value) progress.solved[id] = true;
  }
  for (const [id, pieces] of Object.entries(saved.boards || {})) {
    const level = byId.get(Number(id));
    if (!level || !Array.isArray(pieces)) continue;
    let placed = [];
    for (const p of pieces) {
      if (!p || !TILES[p.name]) continue;
      const next = place(level, placed, p.name, p.i, p.j);
      if (next === placed) continue;
      placed = rotate(next, p.i, p.j).map((q) => (q.i === p.i && q.j === p.j ? { ...q, rotation: Math.abs(Math.trunc(p.rotation || 0)) % TILES[p.name].maxRotation } : q));
    }
    if (placed.length) progress.boards[id] = placed;
  }
  return progress;
}

export const solvedCount = (progress) => Object.keys(progress.solved).length;

/** The first level after `id` that is not solved yet, or the next one in order. */
export function nextLevel(progress, id) {
  const later = LEVELS.filter((l) => l.id > id);
  return (later.find((l) => !progress.solved[l.id]) || later[0] || null)?.id ?? null;
}

export function isPlayerPiece(level, placed, i, j) {
  return placed.some((p) => p.i === i && p.j === j);
}

export { key as cellKey };
