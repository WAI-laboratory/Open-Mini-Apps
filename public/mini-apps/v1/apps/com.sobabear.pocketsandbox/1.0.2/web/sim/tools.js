/**
 * Pocket Sandbox — drawing tools.
 *
 * Pure geometry plus a small bounded undo stack. The app translates pointer
 * positions to cells, then calls these helpers. Keeping this out of app.js
 * makes the brush shape, fill, and history testable in Node.
 */

import { ELECTRICITY, EMPTY, MATERIALS } from './materials.js';

export const TOOLS = Object.freeze(['brush', 'eraser', 'line', 'rect', 'circle', 'fill', 'dropper']);
export const HISTORY_LIMIT = 12;

export function clampCellX(x, width) {
  return Math.max(0, Math.min(Math.max(0, width - 1), Math.round(Number(x) || 0)));
}

export function clampCellY(y, height) {
  return Math.max(0, Math.min(Math.max(0, height - 1), Math.round(Number(y) || 0)));
}

/** Brush size is a diameter in cells. Size 1 is a single cell. */
export function forEachBrushCell(cx, cy, size, fn) {
  const diameter = Math.max(1, Math.round(size || 1));
  const radius = (diameter - 1) / 2;
  const minX = Math.floor(cx - radius);
  const maxX = Math.ceil(cx + radius);
  const minY = Math.floor(cy - radius);
  const maxY = Math.ceil(cy + radius);
  const threshold = (radius + 0.35) * (radius + 0.35);
  for (let y = minY; y <= maxY; y += 1) {
    for (let x = minX; x <= maxX; x += 1) {
      const dx = x - cx;
      const dy = y - cy;
      if (diameter > 2 && dx * dx + dy * dy > threshold) continue;
      fn(x, y);
    }
  }
}

/** Bresenham line between two cells. */
export function forEachLineCell(x0, y0, x1, y1, fn) {
  let x = Math.round(x0);
  let y = Math.round(y0);
  const tx = Math.round(x1);
  const ty = Math.round(y1);
  const dx = Math.abs(tx - x);
  const sx = x < tx ? 1 : -1;
  const dy = -Math.abs(ty - y);
  const sy = y < ty ? 1 : -1;
  let error = dx + dy;
  for (;;) {
    fn(x, y);
    if (x === tx && y === ty) break;
    const e2 = 2 * error;
    if (e2 >= dy) {
      error += dy;
      x += sx;
    }
    if (e2 <= dx) {
      error += dx;
      y += sy;
    }
  }
}

export function normalizeRect(start, end) {
  const x0 = Math.min(start.x, end.x);
  const y0 = Math.min(start.y, end.y);
  const x1 = Math.max(start.x, end.x);
  const y1 = Math.max(start.y, end.y);
  return { x0, y0, x1, y1, width: x1 - x0 + 1, height: y1 - y0 + 1 };
}

/** Ellipse outline inscribed in the drag rectangle. */
export function forEachEllipseCell(start, end, fn) {
  const rect = normalizeRect(start, end);
  const cx = (rect.x0 + rect.x1) / 2;
  const cy = (rect.y0 + rect.y1) / 2;
  const rx = Math.max(0.5, (rect.x1 - rect.x0) / 2);
  const ry = Math.max(0.5, (rect.y1 - rect.y0) / 2);
  const steps = Math.max(48, Math.min(720, Math.ceil((rx + ry) * 18)));
  const seen = new Set();
  for (let step = 0; step < steps; step += 1) {
    const angle = (step / steps) * Math.PI * 2;
    const x = Math.round(cx + Math.cos(angle) * rx);
    const y = Math.round(cy + Math.sin(angle) * ry);
    const key = y * 100000 + x;
    if (seen.has(key)) continue;
    seen.add(key);
    fn(x, y);
  }
}

/** A shape's cells including brush thickness. Used for preview and commit. */
export function forEachShapeCell(tool, start, end, size, fn) {
  const stamp = (x, y) => forEachBrushCell(x, y, size, fn);
  if (tool === 'line') {
    forEachLineCell(start.x, start.y, end.x, end.y, stamp);
    return;
  }
  if (tool === 'rect') {
    const rect = normalizeRect(start, end);
    for (let x = rect.x0; x <= rect.x1; x += 1) {
      stamp(x, rect.y0);
      if (rect.y1 !== rect.y0) stamp(x, rect.y1);
    }
    for (let y = rect.y0 + 1; y < rect.y1; y += 1) {
      stamp(rect.x0, y);
      if (rect.x1 !== rect.x0) stamp(rect.x1, y);
    }
    return;
  }
  if (tool === 'circle') {
    forEachEllipseCell(start, end, stamp);
  }
}

export function paintCell(world, x, y, material, options = {}) {
  if (!world.inside(x, y)) return false;
  const i = y * world.width + x;
  if (material === EMPTY) {
    if (world.mat[i] === EMPTY) return false;
    world.remove(i);
    return true;
  }
  if (material === ELECTRICITY) {
    const target = MATERIALS[world.mat[i]];
    if (target && target.electric > 0) {
      if (typeof world.energize === 'function') world.energize(i, 255);
      else world.addCharge(i, 255);
      world.record('sparks');
      return true;
    }
  }
  world.set(i, material, options.temp, options.life, options.charge);
  return true;
}

export function paintBrush(world, x, y, material, size) {
  let changed = 0;
  forEachBrushCell(x, y, size, (cx, cy) => {
    if (cx < 0 || cy < 0 || cx >= world.width || cy >= world.height) return;
    if (paintCell(world, cx, cy, material)) changed += 1;
  });
  return changed;
}

export function paintStroke(world, from, to, material, size) {
  let changed = 0;
  forEachLineCell(from.x, from.y, to.x, to.y, (x, y) => {
    changed += paintBrush(world, x, y, material, size);
  });
  return changed;
}

export function paintShape(world, tool, start, end, material, size) {
  let changed = 0;
  forEachShapeCell(tool, start, end, size, (x, y) => {
    if (x < 0 || y < 0 || x >= world.width || y >= world.height) return;
    if (paintCell(world, x, y, material)) changed += 1;
  });
  return changed;
}

/**
 * Bounded 4-neighbour flood fill. Painting as we go doubles as the visited
 * marker. Returns the number of changed cells.
 */
export function floodFill(world, x, y, material, limit = 80_000) {
  if (!world.inside(x, y)) return 0;
  const start = y * world.width + x;
  const target = world.mat[start];
  if (target === material) return 0;
  const capacity = Math.min(world.mat.length, Math.max(1, Math.floor(limit)));
  const stack = new Int32Array(capacity);
  let head = 0;
  let changed = 0;
  stack[head] = start;
  head += 1;
  while (head > 0) {
    head -= 1;
    const i = stack[head];
    if (world.mat[i] !== target) continue;
    paintCell(world, i % world.width, (i / world.width) | 0, material);
    changed += 1;
    if (changed >= limit) break;
    const cx = i % world.width;
    if (cx > 0) {
      const j = i - 1;
      if (world.mat[j] === target && head < capacity) {
        stack[head] = j;
        head += 1;
      }
    }
    if (cx + 1 < world.width) {
      const j = i + 1;
      if (world.mat[j] === target && head < capacity) {
        stack[head] = j;
        head += 1;
      }
    }
    if (i - world.width >= 0) {
      const j = i - world.width;
      if (world.mat[j] === target && head < capacity) {
        stack[head] = j;
        head += 1;
      }
    }
    if (i + world.width < world.mat.length) {
      const j = i + world.width;
      if (world.mat[j] === target && head < capacity) {
        stack[head] = j;
        head += 1;
      }
    }
  }
  return changed;
}

/** Returns the material under the brush, preferring the exact center cell. */
export function pickMaterial(world, x, y, size = 1) {
  if (!world.inside(x, y)) return EMPTY;
  const center = world.mat[y * world.width + x];
  if (center !== EMPTY) return center;
  let found = EMPTY;
  forEachBrushCell(x, y, Math.max(3, size), (cx, cy) => {
    if (found !== EMPTY) return;
    if (!world.inside(cx, cy)) return;
    const id = world.mat[cy * world.width + cx];
    if (id !== EMPTY) found = id;
  });
  return found;
}

// ---------------------------------------------------------------------------
// Undo / redo
// ---------------------------------------------------------------------------

export function createHistory(limit = HISTORY_LIMIT) {
  const undoStack = [];
  const redoStack = [];
  return {
    get canUndo() {
      return undoStack.length > 0;
    },
    get canRedo() {
      return redoStack.length > 0;
    },
    get undoCount() {
      return undoStack.length;
    },
    get redoCount() {
      return redoStack.length;
    },
    push(world) {
      undoStack.push(world.snapshot());
      while (undoStack.length > limit) undoStack.shift();
      redoStack.length = 0;
    },
    undo(world) {
      if (!undoStack.length) return false;
      redoStack.push(world.snapshot());
      while (redoStack.length > limit) redoStack.shift();
      world.restore(undoStack.pop());
      return true;
    },
    redo(world) {
      if (!redoStack.length) return false;
      undoStack.push(world.snapshot());
      while (undoStack.length > limit) undoStack.shift();
      world.restore(redoStack.pop());
      return true;
    },
    clear() {
      undoStack.length = 0;
      redoStack.length = 0;
    },
  };
}
