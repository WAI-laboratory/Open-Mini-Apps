/**
 * Smooth outlines of tile regions (borders, movement range).
 * Pure logic: points are in tile units, so a caller scales them once.
 */

/** Closed loops around every tile where has(x, y) is true, region on the right-hand side. */
export function regionLoops(size, has) {
  const row = size + 1;
  const inside = (x, y) => x >= 0 && y >= 0 && x < size && y < size && has(x, y);
  const next = new Map();
  const add = (x1, y1, x2, y2) => {
    const from = y1 * row + x1;
    const list = next.get(from);
    if (list) list.push(y2 * row + x2);
    else next.set(from, [y2 * row + x2]);
  };
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      if (!inside(x, y)) continue;
      if (!inside(x, y - 1)) add(x, y, x + 1, y);
      if (!inside(x + 1, y)) add(x + 1, y, x + 1, y + 1);
      if (!inside(x, y + 1)) add(x + 1, y + 1, x, y + 1);
      if (!inside(x - 1, y)) add(x, y + 1, x, y);
    }
  }
  const loops = [];
  for (const [start, ends] of next) {
    while (ends.length) {
      const loop = [];
      let from = start;
      let to = ends.pop();
      for (;;) {
        loop.push([from % row, Math.floor(from / row)]);
        if (to === start) break;
        const exits = next.get(to);
        // Two tiles that only touch at a corner stay separate: take the right turn.
        const [dx, dy] = [(to % row) - (from % row), Math.floor(to / row) - Math.floor(from / row)];
        const right = to + dx * row - dy;
        const pick = exits.length > 1 ? Math.max(0, exits.indexOf(right)) : 0;
        from = to;
        [to] = exits.splice(pick, 1);
      }
      loops.push(loop);
    }
  }
  return loops;
}

/** Averages neighbors so diagonal stair steps become one sloped line. */
export function smoothLoop(loop, passes = 2) {
  let points = loop;
  for (let pass = 0; pass < passes; pass += 1) {
    const n = points.length;
    points = points.map(([x, y], i) => {
      const [ax, ay] = points[(i + n - 1) % n];
      const [bx, by] = points[(i + 1) % n];
      return [(ax + x * 2 + bx) / 4, (ay + y * 2 + by) / 4];
    });
  }
  return points;
}

/** Adds the smoothed loops to a Path2D or a canvas context as curves. */
export function traceLoops(target, loops) {
  for (const loop of loops) {
    const points = smoothLoop(loop);
    const n = points.length;
    const mid = (i) => [(points[i][0] + points[(i + 1) % n][0]) / 2, (points[i][1] + points[(i + 1) % n][1]) / 2];
    const [sx, sy] = mid(n - 1);
    target.moveTo(sx, sy);
    for (let i = 0; i < n; i += 1) target.quadraticCurveTo(points[i][0], points[i][1], ...mid(i));
    target.closePath();
  }
}
