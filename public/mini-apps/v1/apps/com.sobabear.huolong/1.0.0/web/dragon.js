/**
 * Huolong — pure helpers for the ink-to-watercolour fire dragon. No DOM.
 *
 * The page keeps layers of canvas; this module owns the deterministic parts:
 * colour palettes, the ink grid the dragon hunts in, steering and body-chain
 * motion, the tapering body profile and watercolour bloom growth.
 */

export const PALETTE_ORDER = ['ember', 'blossom', 'tide', 'autumn'];
export const PALETTES = {
  ember: ['#d2452f', '#e86a2c', '#f2a13a', '#c73e5b', '#8e3b7a', '#f0c04a'],
  blossom: ['#e86a92', '#f4a6c1', '#f7c9a8', '#b98bd6', '#7fc8a9', '#f2d16b'],
  tide: ['#2f7fb8', '#3fa7c4', '#6fc7c9', '#5a6fc0', '#8e6bc9', '#3f9e8f'],
  autumn: ['#b5522f', '#d9842f', '#e5b23c', '#9a8b3a', '#8a4b6a', '#6f7f4a'],
};

export const BODY_STOPS = [
  [0, '#ffe08a'],
  [0.3, '#ffab3d'],
  [0.6, '#ee5a24'],
  [0.85, '#b03024'],
  [1, '#701c20'],
];

export function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

export function wrapAngle(angle) {
  let value = angle;
  while (value > Math.PI) value -= Math.PI * 2;
  while (value < -Math.PI) value += Math.PI * 2;
  return value;
}

export function hexToRgb(hex) {
  const value = parseInt(String(hex).slice(1), 16);
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
}

export function rgbToHex(r, g, b) {
  const to = (n) => clamp(Math.round(n), 0, 255);
  return `#${((1 << 24) | (to(r) << 16) | (to(g) << 8) | to(b)).toString(16).slice(1)}`;
}

export function mixHex(a, b, t) {
  const k = clamp(t, 0, 1);
  const left = hexToRgb(a);
  const right = hexToRgb(b);
  return rgbToHex(left[0] + (right[0] - left[0]) * k, left[1] + (right[1] - left[1]) * k, left[2] + (right[2] - left[2]) * k);
}

export function shadeHex(hex, factor) {
  const [r, g, b] = hexToRgb(hex);
  return rgbToHex(r * factor, g * factor, b * factor);
}

export function rgba(hex, alpha) {
  const [r, g, b] = hexToRgb(hex);
  return `rgba(${r},${g},${b},${clamp(alpha, 0, 1).toFixed(3)})`;
}

export function colorFor(paletteId, index) {
  const palette = PALETTES[paletteId] || PALETTES.ember;
  const size = palette.length;
  return palette[((index % size) + size) % size];
}

// ------------------------------------------------------------ ink grid

/**
 * A coarse grid of ink presence. Drawing marks cells along each stroke; the
 * dragon asks for the nearest marked cell and takes marks one at a time as
 * watercolour blooms are born.
 */
export function createInkGrid(width, height, cell = 40) {
  const cols = Math.max(1, Math.ceil(width / cell));
  const rows = Math.max(1, Math.ceil(height / cell));
  const marks = new Uint32Array(cols * rows);
  let total = 0;

  const inRange = (col, row) => col >= 0 && row >= 0 && col < cols && row < rows;
  const cellOf = (x, y) => [clamp(Math.floor(x / cell), 0, cols - 1), clamp(Math.floor(y / cell), 0, rows - 1)];

  function markCell(col, row, amount = 1) {
    if (!inRange(col, row)) return;
    marks[row * cols + col] = Math.min(65535, marks[row * cols + col] + amount);
    total += amount;
  }

  function mark(x, y, amount = 1) {
    const [col, row] = cellOf(x, y);
    markCell(col, row, amount);
  }

  function markSegment(x0, y0, x1, y1) {
    const dist = Math.hypot(x1 - x0, y1 - y0);
    const steps = Math.max(1, Math.ceil(dist / (cell * 0.45)));
    for (let i = 0; i <= steps; i += 1) {
      const t = i / steps;
      mark(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, 1);
    }
  }

  function has(col, row) {
    return inRange(col, row) && marks[row * cols + col] > 0;
  }

  function takeCell(col, row) {
    if (!inRange(col, row)) return false;
    const index = row * cols + col;
    if (marks[index] <= 0) return false;
    marks[index] -= 1;
    total -= 1;
    return true;
  }

  function takeAt(x, y) {
    const [col, row] = cellOf(x, y);
    return takeCell(col, row);
  }

  function nearest(x, y, maxDistance = Infinity) {
    let best = null;
    let bestD2 = maxDistance === Infinity ? Infinity : maxDistance * maxDistance;
    for (let row = 0; row < rows; row += 1) {
      for (let col = 0; col < cols; col += 1) {
        if (marks[row * cols + col] <= 0) continue;
        const cx = (col + 0.5) * cell;
        const cy = (row + 0.5) * cell;
        const d2 = (cx - x) * (cx - x) + (cy - y) * (cy - y);
        if (d2 < bestD2) {
          bestD2 = d2;
          best = { x: cx, y: cy, col, row, distance: Math.sqrt(d2) };
        }
      }
    }
    return best;
  }

  function clear() {
    marks.fill(0);
    total = 0;
  }

  /** Copy of the ink map so a destructive Clear can be undone. */
  function snapshot() {
    return { marks: marks.slice(), total };
  }

  function restore(snap) {
    if (!snap || !snap.marks || snap.marks.length !== marks.length) return false;
    marks.set(snap.marks);
    total = clamp(Math.round(Number(snap.total) || 0), 0, marks.length * 65535);
    return true;
  }

  return { cols, rows, cell, mark, markSegment, markCell, has, takeCell, takeAt, nearest, clear, snapshot, restore, count: () => total, cellOf };
}

// ------------------------------------------------------------ dragon motion

export function createDragon(x, y, count = 30, spacing = 8.5) {
  const points = [];
  for (let i = 0; i < count; i += 1) points.push({ x: x - i * spacing, y });
  return { x, y, angle: 0, speed: 150, boost: 0, points, spacing };
}

/** Keeps the body chain evenly spaced behind the head, follow-the-leader style. */
export function followChain(dragon) {
  const points = dragon.points;
  points[0].x = dragon.x;
  points[0].y = dragon.y;
  for (let i = 1; i < points.length; i += 1) {
    const prev = points[i - 1];
    const cur = points[i];
    const dx = cur.x - prev.x;
    const dy = cur.y - prev.y;
    const dist = Math.hypot(dx, dy);
    if (dist < 1e-4) {
      cur.x = prev.x - dragon.spacing;
      cur.y = prev.y;
      continue;
    }
    const k = dragon.spacing / dist;
    cur.x = prev.x + dx * k;
    cur.y = prev.y + dy * k;
  }
  return dragon;
}

/** Steers the head toward a target point with a bounded turn rate and speed. */
export function stepDragon(dragon, target, dt, opts = {}) {
  const width = opts.width ?? 390;
  const height = opts.height ?? 844;
  const baseSpeed = opts.speed ?? 190;
  const turnRate = opts.turn ?? 3.4;
  dragon.boost = Math.max(0, (dragon.boost || 0) - dt);
  const maxSpeed = baseSpeed * (dragon.boost > 0 ? 1.55 : 1);
  const desired = Math.atan2(target.y - dragon.y, target.x - dragon.x);
  const diff = wrapAngle(desired - dragon.angle);
  const maxTurn = turnRate * dt;
  dragon.angle = wrapAngle(dragon.angle + clamp(diff, -maxTurn, maxTurn));
  const dist = Math.hypot(target.x - dragon.x, target.y - dragon.y);
  const wantSpeed = maxSpeed * (dist < 60 ? 0.55 + 0.45 * (dist / 60) : 1);
  dragon.speed += (wantSpeed - dragon.speed) * Math.min(1, dt * 5);
  const margin = opts.margin ?? 16;
  dragon.x = clamp(dragon.x + Math.cos(dragon.angle) * dragon.speed * dt, margin, width - margin);
  dragon.y = clamp(dragon.y + Math.sin(dragon.angle) * dragon.speed * dt, margin, height - margin);
  return followChain(dragon);
}

/** Rescales the body when the viewport changes, keeping the head in place. */
export function rescaleDragon(dragon, spacing) {
  const ratio = spacing / (dragon.spacing || spacing);
  for (let i = 1; i < dragon.points.length; i += 1) {
    const point = dragon.points[i];
    point.x = dragon.x + (point.x - dragon.x) * ratio;
    point.y = dragon.y + (point.y - dragon.y) * ratio;
  }
  dragon.spacing = spacing;
  followChain(dragon);
  return dragon;
}

/** Body thickness along the chain: full at the head, tapering to a whisker tail. */
export function bodyRadius(index, count, headRadius) {
  if (count <= 1) return headRadius;
  const t = index / (count - 1);
  return headRadius * Math.pow(Math.max(0, 1 - t), 0.72);
}

export function bodyColor(t) {
  const value = clamp(t, 0, 1);
  for (let i = 1; i < BODY_STOPS.length; i += 1) {
    const [to, toColor] = BODY_STOPS[i];
    if (value <= to) {
      const [from, fromColor] = BODY_STOPS[i - 1];
      const span = to - from || 1;
      return mixHex(fromColor, toColor, (value - from) / span);
    }
  }
  return BODY_STOPS[BODY_STOPS.length - 1][1];
}

/** Watercolour bloom growth: fast spread that eases to a stop. */
export function bloomProgress(age, life) {
  const t = clamp(age / life, 0, 1);
  return 1 - Math.pow(1 - t, 3);
}

/** A tiny deterministic random source for bloom shapes (not for security). */
export function seededRandom(seed) {
  let state = (seed >>> 0) || 1;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}
