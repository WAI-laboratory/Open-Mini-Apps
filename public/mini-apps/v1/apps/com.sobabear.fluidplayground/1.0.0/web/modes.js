/**
 * Fluid Playground — the distinct play modes, as pure geometry.
 *
 * `ambientEmitters` and `flowEmitters` return positions in texcoord space
 * (y up) and velocities in screen units per second. `burstSplats` returns
 * velocities as a fraction of the fluid force, so the same impulse feels the
 * same in every world.
 */

export const TAU = Math.PI * 2;

export const AMBIENT_INTERVAL = 0.16;
export const FLOW_INTERVAL = 0.07;

/** Three slow, non-repeating orbits for Ambient mode. */
export function ambientEmitters(time) {
  const t = Number(time) || 0;
  const defs = [
    { ax: 0.34, ay: 0.23, sx: 0.12, sy: 0.16, px: 0.4, py: 1.8, cx: 0.5, cy: 0.54, seed: 0 },
    { ax: 0.27, ay: 0.29, sx: 0.16, sy: 0.105, px: 2.5, py: 0.6, cx: 0.4, cy: 0.46, seed: 1.7 },
    { ax: 0.23, ay: 0.21, sx: 0.1, sy: 0.19, px: 1.2, py: 3.1, cx: 0.62, cy: 0.6, seed: 3.4 },
  ];
  return defs.map((def) => ({
    x: def.cx + Math.sin(t * def.sx + def.px) * def.ax,
    y: def.cy + Math.cos(t * def.sy + def.py) * def.ay,
    vx: Math.cos(t * def.sx + def.px) * def.ax * def.sx,
    vy: -Math.sin(t * def.sy + def.py) * def.ay * def.sy,
    color: def.seed,
  }));
}

function wrap01(value) {
  return ((value % 1) + 1) % 1;
}

/** Three streams that cross the canvas, wrapping at the edges. */
export function flowEmitters(time) {
  const t = Number(time) || 0;
  const streams = [
    { y: 0.32, speed: 0.16, phase: 0.02, wobble: 0.055, width: 1.16 },
    { y: 0.68, speed: 0.125, phase: 0.56, wobble: 0.045, width: 1.16, reverse: true },
  ];
  const out = streams.map((stream, index) => {
    const travel = wrap01(stream.phase + t * stream.speed);
    const x = stream.reverse ? 1.08 - travel * 1.16 : -0.08 + travel * 1.16;
    const y = stream.y + Math.sin(t * 0.42 + index * 2.1) * stream.wobble;
    return {
      x,
      y,
      vx: (stream.reverse ? -1 : 1) * stream.speed * stream.width,
      vy: Math.cos(t * 0.42 + index * 2.1) * stream.wobble * 0.42,
      color: index * 2.3,
    };
  });
  const phase = wrap01(t * 0.07 + 0.31);
  out.push({
    x: 0.52 + Math.sin(t * 0.19) * 0.26,
    y: 1.08 - phase * 1.16,
    vx: Math.cos(t * 0.19) * 0.26 * 0.19,
    vy: -0.07 * 1.16,
    color: 1.2,
  });
  return out;
}

/** A radial impulse of color, centered on a tap. */
export function burstSplats(x, y, count = 16, seed = 0) {
  const total = Math.max(4, Math.min(48, Math.round(count)));
  const offset = (Number(seed) || 0) * 0.618 * TAU;
  const out = [];
  for (let i = 0; i < total; i += 1) {
    const angle = offset + (i / total) * TAU;
    const speed = 0.075 + (i % 4) * 0.017;
    out.push({
      x: Math.max(0.01, Math.min(0.99, x)),
      y: Math.max(0.01, Math.min(0.99, y)),
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      colorIndex: i,
      radius: 0.75 + (i % 3) * 0.16,
      strength: 1,
    });
  }
  return out;
}

/**
 * Mirrors a paint point across the center axes.
 * 'x' = left/right, 'y' = top/bottom, 'both' = four-way.
 */
export function mirrorSplats(x, y, dx, dy, mode) {
  const points = [{ x, y, dx, dy, colorShift: 0 }];
  if (mode === 'x' || mode === 'both') points.push({ x: 1 - x, y, dx: -dx, dy, colorShift: 1.1 });
  if (mode === 'y' || mode === 'both') points.push({ x, y: 1 - y, dx, dy: -dy, colorShift: 2.2 });
  if (mode === 'both') points.push({ x: 1 - x, y: 1 - y, dx: -dx, dy: -dy, colorShift: 3.3 });
  // A stroke exactly on a mirror line would paint the same spot twice.
  const seen = new Set();
  return points.filter((point) => {
    const key = `${point.x.toFixed(4)}:${point.y.toFixed(4)}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** Seconds between automatic injections for a mode, or 0 when it has none. */
export function autoInterval(mode) {
  if (mode === 'ambient') return AMBIENT_INTERVAL;
  if (mode === 'flow') return FLOW_INTERVAL;
  return 0;
}
