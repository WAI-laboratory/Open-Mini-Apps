/**
 * Flipbook model and export layout. Pure functions, no DOM.
 *
 * A flipbook is a list of square pages drawn at 480 × 480, played as a loop at
 * one of four frame rates, and shared as a sprite sheet on a near-square grid.
 */

export const PAGE_SIZE = 480;
export const MAX_FRAMES = 12;
export const FPS_OPTIONS = [6, 8, 12, 15];
export const DEFAULT_FPS = 8;
export const DEFAULT_BRUSH = 12;
export const BRUSH_MIN = 3;
export const BRUSH_MAX = 40;
export const UNDO_LIMIT = 8;
export const ONION_ALPHA = 0.26;
export const SHEET_CELL = 240;
export const SHEET_GAP = 12;
export const INK = '#20242c';
export const PAPER = '#fffdf8';

/** One of the four frame rates, or the default. */
export function cleanFps(value) {
  const n = Number(value);
  return FPS_OPTIONS.includes(n) ? n : DEFAULT_FPS;
}

export function clampIndex(index, count) {
  const total = Number.isFinite(count) ? Math.trunc(count) : 0;
  if (total < 1) return 0;
  const n = Number.isFinite(index) ? Math.trunc(index) : 0;
  return Math.min(total - 1, Math.max(0, n));
}

/** Index of the frame shown `elapsedMs` after playback started. */
export function frameAt(elapsedMs, fps, count) {
  const total = Number.isFinite(count) ? Math.trunc(count) : 0;
  if (total < 1) return 0;
  const rate = cleanFps(fps);
  const elapsed = Number.isFinite(elapsedMs) && elapsedMs > 0 ? elapsedMs : 0;
  return Math.floor((elapsed / 1000) * rate) % total;
}

/**
 * Adds a copy of the current frame right after it. Returns the new count and
 * the index to show, or null when the flipbook is full.
 */
export function addFrameState(index, count) {
  const total = Math.max(1, Math.trunc(count) || 1);
  if (total >= MAX_FRAMES) return null;
  const at = clampIndex(index, total);
  return { count: total + 1, index: at + 1 };
}

/** Removes the current frame (never the last one). Returns the next state. */
export function removeFrameState(index, count) {
  const total = Math.max(1, Math.trunc(count) || 1);
  const at = clampIndex(index, total);
  if (total <= 1) return { count: 1, index: 0 };
  const nextCount = total - 1;
  return { count: nextCount, index: Math.min(at, nextCount - 1) };
}

/**
 * Validates a project read from the store. Returns null when it has no usable
 * frames, so the caller can start a fresh flipbook.
 */
export function cleanProject(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const frames = Array.isArray(raw.frames)
    ? raw.frames
        .filter((frame) => typeof frame === 'string' && frame.startsWith('data:image/png'))
        .slice(0, MAX_FRAMES)
    : [];
  if (!frames.length) return null;
  return {
    fps: cleanFps(raw.fps),
    onion: raw.onion !== false,
    active: clampIndex(raw.active, frames.length),
    frames,
  };
}

/**
 * Sprite-sheet layout for `count` frames: a near-square grid, `cell` pixels per
 * frame, `gap` pixels between cells and around the edge.
 */
export function sheetLayout(count, cell = SHEET_CELL, gap = SHEET_GAP) {
  const n = Math.max(1, Math.trunc(count) || 1);
  const cols = Math.ceil(Math.sqrt(n));
  const rows = Math.ceil(n / cols);
  const positions = [];
  for (let i = 0; i < n; i += 1) {
    const col = i % cols;
    const row = Math.floor(i / cols);
    positions.push({
      index: i,
      col,
      row,
      x: gap + col * (cell + gap),
      y: gap + row * (cell + gap),
    });
  }
  return {
    cols,
    rows,
    cell,
    gap,
    width: cols * cell + (cols + 1) * gap,
    height: rows * cell + (rows + 1) * gap,
    positions,
  };
}

/** flipbook-2026-12-29-1730.png */
export function sheetFilename(date = new Date()) {
  const pad = (value) => String(value).padStart(2, '0');
  return `flipbook-${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}.png`;
}
