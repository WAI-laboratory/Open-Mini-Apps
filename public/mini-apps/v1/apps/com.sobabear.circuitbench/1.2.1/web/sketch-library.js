/** Saved sketches. DOM-free; the list is stored under the `boardSketches` key. */
import { cloneParts, sanitizeBoard } from './board.js';

export const LIBRARY_MAX = 20;
export const NAME_MAX = 40;

const hasContent = (board) => Boolean(board.code.trim() || board.parts.length);

export function cleanName(raw, fallback) {
  return (typeof raw === 'string' ? raw.replace(/\s+/g, ' ').trim().slice(0, NAME_MAX) : '') || fallback;
}

function uniqueName(sketches, name) {
  const names = new Set(sketches.map((sketch) => sketch.name));
  let result = name;
  for (let n = 2; names.has(result); n += 1) result = `${name} ${n}`;
  return result;
}

/** Returns a new list with the sketch added, plus the new sketch. */
export function addSketch(sketches, { name, code, parts }) {
  const next = Math.max(0, ...sketches.map((sketch) => Number(sketch.id.slice(3)))) + 1;
  const sketch = { id: `my-${next}`, name: uniqueName(sketches, name), code, parts: cloneParts(parts) };
  return { sketches: [...sketches, sketch], sketch };
}

/**
 * Loads the stored list. The first run has no list yet and brings over the single sketch that
 * version 1.0.0 kept in `boardCustom`; after that the stored list, even an empty one, wins.
 */
export function loadLibrary(stored, legacyCustom, fallbackName) {
  if (!Array.isArray(stored)) {
    const legacy = sanitizeBoard(legacyCustom);
    return legacy && hasContent(legacy) ? addSketch([], { ...legacy, name: fallbackName }).sketches : [];
  }
  const ids = new Set();
  const sketches = [];
  for (const item of stored) {
    const board = sanitizeBoard(item);
    if (!board || !/^my-[1-9]\d{0,8}$/.test(item.id) || ids.has(item.id)) continue;
    ids.add(item.id);
    sketches.push({ id: item.id, name: cleanName(item.name, fallbackName), code: board.code, parts: board.parts });
  }
  return sketches;
}
