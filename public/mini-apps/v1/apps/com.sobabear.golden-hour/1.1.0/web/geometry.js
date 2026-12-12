/**
 * Drawing math for the solar arc, the timeline, the direction overlay and the moon.
 * Pure: returns numbers and SVG path strings, never touches the DOM.
 */

const round = (value) => Math.round(value * 10) / 10 || 0; // never -0

/**
 * Scales for the altitude chart: time across, altitude up. The vertical range always shows
 * the horizon and the golden/blue bands, and stretches to the day's highest sun.
 */
export function arcScales({ start, end, width, height, maxAltitude, minAltitude = -20, pad = 8 }) {
  const top = Math.max(20, Math.ceil((maxAltitude + 6) / 10) * 10);
  const bottom = minAltitude;
  const x = (t) => round(((t - start) / (end - start)) * width);
  const y = (altitude) => round(pad + ((top - Math.max(bottom, Math.min(top, altitude))) / (top - bottom)) * (height - 2 * pad));
  return { x, y, top, bottom };
}

/** A smooth-enough polyline path through samples [{t, altitude}]. */
export function arcPath(points, scales) {
  return points.map((p, i) => `${i ? 'L' : 'M'}${scales.x(p.t)},${scales.y(p.altitude)}`).join('');
}

/** The part of the curve above the horizon, closed along it, for the daylight fill. */
export function arcFill(points, scales, horizon = 0) {
  const parts = [];
  let current = [];
  for (const p of points) {
    if (p.altitude >= horizon) current.push(p);
    else if (current.length) {
      parts.push(current);
      current = [];
    }
  }
  if (current.length) parts.push(current);
  const base = scales.y(horizon);
  return parts
    .filter((part) => part.length > 1)
    .map((part) => `M${scales.x(part[0].t)},${base}${part.map((p) => `L${scales.x(p.t)},${scales.y(p.altitude)}`).join('')}L${scales.x(part.at(-1).t)},${base}Z`)
    .join('');
}

/** Timeline segments as percentages of the day: [{band, left, width}]. */
export function timelineBars(segments, start, end) {
  const span = end - start;
  return segments.map((s) => ({
    band: s.band,
    start: s.start,
    end: s.end,
    left: ((s.start - start) / span) * 100,
    width: ((s.end - s.start) / span) * 100,
  }));
}

/**
 * A point on a sky-dome projection around a center: azimuth sets the bearing (north up),
 * altitude pulls the point in from the rim (horizon) toward the center (zenith).
 */
export function domePoint(azimuth, altitude, radius, cx = 0, cy = 0) {
  const r = radius * (1 - Math.max(0, Math.min(90, altitude)) / 90);
  const a = (azimuth * Math.PI) / 180;
  return { x: round(cx + r * Math.sin(a)), y: round(cy - r * Math.cos(a)) };
}

/** The end of a ray from the center along an azimuth, at a given length. */
export function rayEnd(azimuth, length, cx = 0, cy = 0) {
  const a = (azimuth * Math.PI) / 180;
  return { x: round(cx + length * Math.sin(a)), y: round(cy - length * Math.cos(a)) };
}

/** The sun's path on the dome: polylines for the parts of the day above the horizon. */
export function domePath(points, radius, cx = 0, cy = 0) {
  let d = '';
  let drawing = false;
  for (const p of points) {
    if (p.altitude < 0) {
      drawing = false;
      continue;
    }
    const q = domePoint(p.azimuth, p.altitude, radius, cx, cy);
    d += `${drawing ? 'L' : 'M'}${q.x},${q.y}`;
    drawing = true;
  }
  return d;
}

/**
 * The lit part of the moon as an SVG path in a circle of radius r at (cx, cy).
 * phase: 0 new → 0.25 first quarter → 0.5 full → 0.75 last quarter → 1 new.
 * The lit side is on the right while waxing as seen from the northern hemisphere; pass
 * southern = true to mirror it as seen from the southern hemisphere.
 */
export function moonLitPath(phase, r, cx, cy, southern = false) {
  const p = ((phase % 1) + 1) % 1;
  const waxing = p <= 0.5;
  const rightLit = waxing !== southern;
  // Terminator: an ellipse half whose horizontal radius shrinks to 0 at the quarters.
  const k = Math.cos(2 * Math.PI * p); // 1 at new, 0 at quarters, -1 at full
  const rx = round(Math.abs(k) * r);
  const top = `${cx},${round(cy - r)}`;
  const bottom = `${cx},${round(cy + r)}`;
  if (p < 0.002 || p > 0.998) return '';
  // Outer limb on the lit side.
  const outer = `M${top}A${r},${r} 0 0 ${rightLit ? 1 : 0} ${bottom}`;
  // Crescent (k > 0): the terminator bulges toward the lit side; gibbous: away from it.
  const bulgeTowardLit = k > 0;
  const terminatorSweepRight = rightLit === bulgeTowardLit; // passes through the right half going up
  const inner = `A${rx},${r} 0 0 ${terminatorSweepRight ? 0 : 1} ${top}Z`;
  return outer + inner;
}
