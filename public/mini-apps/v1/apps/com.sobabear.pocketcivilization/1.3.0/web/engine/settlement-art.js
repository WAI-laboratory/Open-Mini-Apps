/**
 * Settlement growth art: stage paving, walls, gates, towers, banners and
 * capital crests. Everything derives from the live settlement's `stage` and
 * real `capital` flag; no facility is drawn unless the world has that building.
 */

import { TERRAIN, isLandCode, isWaterCode } from './terrain.js';
import { hash2 } from './terrain-art.js';

export const STAGE_LABELS = Object.freeze(['camp', 'hamlet', 'village', 'town', 'city', 'capital']);

const STAGE_VISUALS = Object.freeze([
  { key: 'camp', plaza: 0.82, wall: 0, wallR: 0, paving: 'earth', banners: 0, roads: 2, towers: 0 },
  { key: 'hamlet', plaza: 1.08, wall: 1, wallR: 2.05, paving: 'earth', banners: 1, roads: 2, towers: 0 },
  { key: 'village', plaza: 1.22, wall: 2, wallR: 2.5, paving: 'cobbleLite', banners: 1, roads: 2, towers: 2 },
  { key: 'town', plaza: 1.42, wall: 3, wallR: 3.0, paving: 'cobble', banners: 2, roads: 3, towers: 2 },
  { key: 'city', plaza: 1.68, wall: 4, wallR: 3.6, paving: 'cobble', banners: 3, roads: 4, towers: 4 },
  { key: 'capital', plaza: 1.95, wall: 5, wallR: 4.2, paving: 'grand', banners: 4, roads: 4, towers: 6 },
]);

/** Style parameters for a settlement; `capital` is independent of `stage`. */
export function settlementStyle(settlement) {
  const stage = Math.max(0, Math.min(STAGE_VISUALS.length - 1, Math.floor(settlement.stage || 0)));
  const base = STAGE_VISUALS[stage];
  const capital = Boolean(settlement.capital);
  const wallR = base.wallR ? base.wallR + (capital ? 0.28 : 0) : 0;
  return {
    stage,
    capital,
    key: base.key,
    plaza: base.plaza + (capital ? 0.14 : 0),
    wall: base.wall,
    wallR,
    paving: capital && stage >= 3 ? 'grand' : base.paving,
    banners: Math.min(5, base.banners + (capital ? 1 : 0)),
    roads: base.roads,
    towers: Math.min(8, base.towers + (capital ? 2 : 0)),
    crest: capital || stage >= 4,
    gold: capital,
    seed: settlement.id | 0,
  };
}

/**
 * Organic town-plan radius: low deterministic lobes turn the wall ring into a
 * grown settlement outline (capitals add a wider noble quarter lobe). Shared by
 * wall arcs, towers, gate approaches and tests.
 */
export function wallRadiusAt(settlement, style, angle) {
  const R = style.wallR;
  if (!R) return 0;
  const seed = (settlement.id | 0) + (style.seed | 0);
  const a = angle + (Math.abs(seed) % 7) * 0.37;
  const wobble = Math.sin(a * 2 + (Math.abs(seed) % 5) * 0.9) * 0.055
    + Math.sin(a * 3 - (Math.abs(seed) % 4) * 0.7) * 0.038
    + (style.capital ? 0.05 : 0.02) * Math.cos(a * 4 + 0.6);
  return R * (1 + wobble);
}

export function wallPointAt(settlement, style, angle, extra = 0) {
  const r = wallRadiusAt(settlement, style, angle) + extra;
  return {
    x: settlement.x + Math.cos(angle) * r,
    y: settlement.y + Math.sin(angle) * r,
  };
}

/** Approach endpoint where each avenue meets its gate opening. */
export function gateEndpoint(settlement, style, angle) {
  return wallPointAt(settlement, style, angle, 0.32);
}

function pointOnLand(world, x, y) {
  if (x < 0 || y < 0 || x >= world.size || y >= world.size) return false;
  return isLandCode(world.terrain[Math.floor(y) * world.size + Math.floor(x)]);
}

/** Shared tower base-footing dimensions and safety margin (in tiles). */
export const TOWER_FOOTING = Object.freeze({
  halfWidth: 1.53,
  back: 0.44,
  frontBase: 0.30,
  frontSlope: 0.52,
  margin: 0.06,
});

/** Bounding footprint of a tower's opaque plinth/steps (shadow excluded). */
export function towerFooting(radius) {
  return {
    halfWidth: radius * TOWER_FOOTING.halfWidth + TOWER_FOOTING.margin,
    back: radius * TOWER_FOOTING.back + TOWER_FOOTING.margin,
    front: radius * TOWER_FOOTING.frontSlope + TOWER_FOOTING.frontBase + TOWER_FOOTING.margin,
  };
}

/**
 * True when every tile intersecting the tower's plinth and front steps is
 * land inside the map. The south-facing step makes the footprint asymmetric.
 */
export function towerFootprintOnLand(world, x, y, radius) {
  const fp = towerFooting(radius);
  const tx0 = Math.floor(x - fp.halfWidth);
  const tx1 = Math.floor(x + fp.halfWidth);
  const ty0 = Math.floor(y - fp.back);
  const ty1 = Math.floor(y + fp.front);
  const size = world.size;
  if (tx0 < 0 || ty0 < 0 || tx1 >= size || ty1 >= size) return false;
  for (let ty = ty0; ty <= ty1; ty += 1) {
    for (let tx = tx0; tx <= tx1; tx += 1) {
      if (!isLandCode(world.terrain[ty * size + tx])) return false;
    }
  }
  return true;
}

/**
 * Shared tower dimensions in tile units (multiply by zoom for pixels).
 * The renderer draws towers from these values and the ground-cache extent
 * uses the same numbers so roofs, finials, shadows and plinths are never cut.
 */
export function towerMetrics(style, tower) {
  const stone = tower.kind === 'stone';
  const gold = Boolean(style.gold);
  if (!stone) {
    const scale = gold ? 1.08 : 1;
    const radius = 0.2 * scale;
    const shaftH = 0.5 * scale;
    const roofH = 0.3 * scale;
    const parapetH = 0.04;
    const finial = 0.04;
    const sideX = radius * 0.4;
    const sideY = -radius * 0.22;
    const roofOver = radius * 0.72;
    return {
      stone: false, gold, radius, shaftH, parapetH, roofH, finial, sideX, sideY, roofOver,
      hasRoof: true, footprint: towerFooting(radius),
      topAbove: shaftH + parapetH + roofH + finial,
      halfLeft: radius * 0.9 + roofOver,
      halfRight: radius * 0.9 + sideX + roofOver * 0.77,
    };
  }
  const turret = Boolean(tower.turret);
  const scale = gold ? 1.08 : 1;
  const radius = (turret ? 0.29 : 0.36) * scale;
  const shaftH = turret
    ? (style.wall >= 5 ? 1.02 : style.wall >= 4 ? 0.88 : 0.76)
    : (style.wall >= 5 ? 1.18 : style.wall >= 4 ? 1.02 : 0.86);
  const hasRoof = style.wall >= 4 || gold;
  const parapetH = hasRoof ? 0.1 : 0.18;
  const roofH = hasRoof ? (gold ? 0.64 : 0.54) : 0;
  const finial = hasRoof ? (gold ? 0.1 : 0.04) : 0.03;
  const sideX = radius * 0.58;
  const sideY = -radius * 0.34;
  const roofOver = radius * 0.45;
  return {
    stone: true, turret, gold, radius, shaftH, parapetH, roofH, finial, sideX, sideY, roofOver,
    hasRoof, footprint: towerFooting(radius),
    topAbove: shaftH + parapetH + roofH + finial,
    halfLeft: radius * 0.9 + roofOver,
    halfRight: radius * 0.9 + sideX + roofOver * 0.77,
  };
}

function towerBlocksGate(settlement, style, gates, x, y) {
  for (const g of gates) {
    const Rg = wallRadiusAt(settlement, style, g);
    const dx = x - settlement.x;
    const dy = y - settlement.y;
    const along = dx * Math.cos(g) + dy * Math.sin(g);
    const across = -dx * Math.sin(g) + dy * Math.cos(g);
    if (Math.abs(along - Rg) < 0.56 && Math.abs(across) < 0.46) return true;
  }
  return false;
}

/**
 * Finds a nearby land footing for a tower whose wall sample is too narrow.
 * Prefers small inward/tangential moves that keep the plinth and front steps
 * on land, leave gate passages open and avoid neighbouring towers. Returns
 * null when no valid footing exists (only that tower is omitted).
 */
function settleTowerFooting(world, settlement, style, tower, index, allTowers, gates, placed) {
  const m = towerMetrics(style, tower);
  if (!m.radius) return null;
  const dx = settlement.x - tower.x;
  const dy = settlement.y - tower.y;
  const len = Math.hypot(dx, dy) || 1;
  const ix = dx / len;
  const iy = dy / len;
  const tx = -iy;
  const ty = ix;
  const offsets = [[0, 0]];
  for (const radial of [0.12, 0.2, 0.28, 0.36, 0.44, 0.52, 0.6, 0.68, 0.76, 0.86]) {
    for (const tangential of [0, 0.12, -0.12, 0.22, -0.22, 0.32, -0.32, 0.42, -0.42]) {
      offsets.push([radial, tangential]);
    }
  }
  let best = null;
  for (const [rOff, tOff] of offsets) {
    const nx = tower.x + ix * rOff + tx * tOff;
    const ny = tower.y + iy * rOff + ty * tOff;
    if (!towerFootprintOnLand(world, nx, ny, m.radius)) continue;
    if (towerBlocksGate(settlement, style, gates, nx, ny)) continue;
    let score = rOff * rOff + tOff * tOff;
    for (let j = 0; j < allTowers.length; j += 1) {
      if (j === index) continue;
      const other = placed.has(j) ? placed.get(j) : allTowers[j];
      if (!other) continue;
      const d = Math.hypot(other.x - nx, other.y - ny);
      if (d < 0.46) score += 60 * (0.46 - d + 0.08);
    }
    if (!best || score < best.score) {
      best = { score, x: nx, y: ny };
    }
  }
  if (!best) return null;
  const moved = Math.hypot(best.x - tower.x, best.y - tower.y) > 1e-6;
  return moved ? { ...tower, x: best.x, y: best.y, adjusted: true } : tower;
}

/** True when the whole plaza-edge → gate line stays on the map and on land. */
export function gateApproachIsLand(world, settlement, style, angle) {
  const end = gateEndpoint(settlement, style, angle);
  const startX = settlement.x + Math.cos(angle) * style.plaza * 0.7;
  const startY = settlement.y + Math.sin(angle) * style.plaza * 0.7;
  const steps = Math.max(8, Math.ceil(Math.hypot(end.x - startX, end.y - startY) / 0.09));
  for (let i = 0; i <= steps; i += 1) {
    const t = i / steps;
    if (!pointOnLand(world, startX + (end.x - startX) * t, startY + (end.y - startY) * t)) return false;
  }
  return true;
}

/**
 * Land-only pieces of a straight avenue. Consecutive land samples form a
 * drawable segment; water, river and off-map spans are dropped end to end.
 */
export function avenueLandSegments(world, startX, startY, endX, endY, step = 0.1) {
  const dist = Math.hypot(endX - startX, endY - startY);
  const steps = Math.max(1, Math.ceil(dist / Math.max(0.04, step)));
  const segments = [];
  let current = [];
  for (let i = 0; i <= steps; i += 1) {
    const t = i / steps;
    const x = startX + (endX - startX) * t;
    const y = startY + (endY - startY) * t;
    if (pointOnLand(world, x, y)) {
      current.push({ x, y });
    } else if (current.length) {
      if (current.length >= 2) segments.push(current);
      current = [];
    }
  }
  if (current.length >= 2) segments.push(current);
  return segments;
}

const DEFAULT_GATES = [Math.PI / 2, -Math.PI / 2, 0, Math.PI];

/** Finds gate angles from real roads around the wall, filling from compass defaults. */
export function gateAngles(world, settlement, style) {
  const wanted = style.roads;
  if (style.wall <= 0) return [];
  const R = style.wallR;
  const bins = 24;
  const scores = new Float32Array(bins);
  const cx = settlement.x;
  const cy = settlement.y;
  for (let ty = Math.max(0, Math.floor(cy - R - 2)); ty <= Math.min(world.size - 1, Math.ceil(cy + R + 2)); ty += 1) {
    for (let tx = Math.max(0, Math.floor(cx - R - 2)); tx <= Math.min(world.size - 1, Math.ceil(cx + R + 2)); tx += 1) {
      const i = ty * world.size + tx;
      if (!world.roads[i]) continue;
      const dx = tx + 0.5 - cx;
      const dy = ty + 0.5 - cy;
      const d = Math.hypot(dx, dy);
      if (d < R * 0.55 || d > R + 1.6) continue;
      const angle = Math.atan2(dy, dx);
      // Bins span [-PI, PI) to match the restored bin-centre angle below.
      const shifted = ((angle + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2);
      const bin = Math.floor((shifted / (Math.PI * 2)) * bins) % bins;
      scores[bin] += 1 + (1 - Math.abs(d - R) / (R + 1.6));
    }
  }
  const chosen = [];
  const tryAdd = (angle) => {
    const norm = Math.atan2(Math.sin(angle), Math.cos(angle));
    for (const existing of chosen) {
      const diff = Math.abs(Math.atan2(Math.sin(existing - norm), Math.cos(existing - norm)));
      if (diff < 0.62) return false;
    }
    chosen.push(norm);
    return true;
  };
  // Road votes first, strongest bin outward; candidates whose full approach
  // leaves land (harbor water, off-map) are skipped before defaults.
  const order = [...Array(bins).keys()].sort((a, b) => scores[b] - scores[a]);
  for (const bin of order) {
    if (chosen.length >= wanted || scores[bin] <= 0) break;
    const angle = (bin + 0.5) / bins * Math.PI * 2 - Math.PI;
    if (!gateApproachIsLand(world, settlement, style, angle)) continue;
    tryAdd(angle);
  }
  // Rotate defaults by settlement seed so towns do not all face identical gaps.
  const rot = ((style.seed % 4) - 1.5) * 0.18;
  for (const angle of [DEFAULT_GATES[0] + rot, DEFAULT_GATES[1] - rot * 0.5, DEFAULT_GATES[2], DEFAULT_GATES[3]]) {
    if (chosen.length >= wanted) break;
    const norm = Math.atan2(Math.sin(angle), Math.cos(angle));
    if (!gateApproachIsLand(world, settlement, style, norm)) continue;
    tryAdd(angle);
  }
  chosen.sort((a, b) => a - b);
  return chosen;
}

/**
 * Land-only wall polylines broken at gates and water. Returns arcs plus
 * gate/tower positions; wall drawing never bridges the sea or off-map.
 */
export function wallLayout(world, settlement, style, gates = null) {
  const angles = gates || gateAngles(world, settlement, style);
  const arcs = [];
  const towers = [];
  const banners = [];
  if (style.wall <= 0) return { gates: angles, arcs, towers, banners };
  const R = style.wallR;
  const samples = Math.max(36, Math.round(R * 18));
  const gateHalf = Math.min(0.42, 0.34 / Math.max(1, R));
  const isLandPoint = (wx, wy) => {
    if (wx < 0 || wy < 0 || wx >= world.size || wy >= world.size) return false;
    return isLandCode(world.terrain[Math.floor(wy) * world.size + Math.floor(wx)]);
  };
  let current = [];
  const flush = () => {
    if (current.length >= 3) arcs.push({ points: current.slice(), level: style.wall });
    current = [];
  };
  for (let i = 0; i <= samples; i += 1) {
    const angle = (i / samples) * Math.PI * 2 - Math.PI;
    let nearGate = false;
    for (const g of angles) {
      const diff = Math.abs(Math.atan2(Math.sin(g - angle), Math.cos(g - angle)));
      if (diff < gateHalf) { nearGate = true; break; }
    }
    const rr = wallRadiusAt(settlement, style, angle);
    const wx = settlement.x + Math.cos(angle) * rr;
    const wy = settlement.y + Math.sin(angle) * rr;
    if (nearGate || !isLandPoint(wx, wy)) {
      flush();
      continue;
    }
    current.push({ x: wx, y: wy, angle });
  }
  flush();
  if (current.length >= 3) arcs.push({ points: current.slice(), level: style.wall });

  // Gate posts / towers beside each gate (if the ground there is land). The
  // angular offset keeps a full roof-width gap so neighbouring gate towers do
  // not stack over each other on smaller city walls.
  const gateStone = style.wall >= 3;
  const gateMetrics = towerMetrics(style, { kind: gateStone ? 'stone' : 'timber', turret: false });
  const gateHalfSpan = gateMetrics.radius * 0.9 + gateMetrics.roofOver + gateMetrics.sideX * 0.2;
  const gateTowerOffset = Math.max(
    gateHalf * (gateStone ? 1.75 : 1.25),
    (0.34 + gateHalfSpan + 0.2) / Math.max(1, R),
  );
  for (const g of angles) {
    const offsets = gateStone ? [-gateTowerOffset, gateTowerOffset] : [-gateTowerOffset, gateTowerOffset];
    offsets.forEach((offset, index) => {
      const a = g + offset;
      const tr = wallRadiusAt(settlement, style, a);
      const wx = settlement.x + Math.cos(a) * tr;
      const wy = settlement.y + Math.sin(a) * tr;
      if (!isLandPoint(wx, wy)) return;
      towers.push({
        x: wx, y: wy, angle: a, gate: g, side: index === 0 ? -1 : 1,
        kind: gateStone ? 'stone' : 'timber',
      });
    });
  }
  // Wall towers punctuating long curtain arcs on cities/capitals.
  if (style.wall >= 4 && arcs.length) {
    for (const arc of arcs) {
      const stride = style.capital ? 6 : 8;
      for (let i = Math.floor(stride / 2); i < arc.points.length; i += stride) {
        const p = arc.points[i];
        // Skip tower samples that sit too close to a gate tower.
        if (towers.some((tower) => Math.hypot(tower.x - p.x, tower.y - p.y) < 0.46)) continue;
        towers.push({ x: p.x, y: p.y, angle: p.angle, gate: null, side: 0, kind: 'stone', turret: true });
      }
    }
  }
  // Banner standards inside the wall near gates / plaza; first is the main standard.
  const placeBanner = (angle, dist, main) => {
    const wx = settlement.x + Math.cos(angle) * dist;
    const wy = settlement.y + Math.sin(angle) * dist;
    if (!isLandPoint(wx, wy)) return;
    banners.push({ x: wx, y: wy, angle, main: Boolean(main) });
  };
  const mainAngle = angles.length ? angles[0] : Math.PI / 2;
  placeBanner(mainAngle + 0.7, Math.min(style.plaza * 0.55, R * 0.44), true);
  for (let k = 1; k < style.banners; k += 1) {
    const angle = mainAngle + 0.7 + k * (Math.PI * 2 / Math.max(2, style.banners));
    placeBanner(angle, Math.min(style.plaza * 0.72, R * 0.7), false);
  }
  const grounded = [];
  const placed = new Map();
  for (let i = 0; i < towers.length; i += 1) {
    const settled = settleTowerFooting(world, settlement, style, towers[i], i, towers, angles, placed);
    if (!settled) continue;
    placed.set(i, settled);
    grounded.push(settled);
  }
  // Painter order: southern (closer) towers draw over northern ones.
  grounded.sort((a, b) => (a.y - b.y) || (a.x - b.x));
  return { gates: angles, arcs, towers: grounded, banners };
}

/**
 * Distance along a unit-direction ray from (startX, startY) to the first tile
 * whose interior the ray actually enters and that is not land (or lies off
 * the map). Grid-corner contacts only touch a tile at one point and are
 * ignored, so shallow diagonal crossings cannot slip between 0.08 samples.
 * Returns Infinity when the whole span stays on land.
 */
function firstOffLandDistance(world, startX, startY, dx, dy, distance) {
  const size = world.size;
  const endX = startX + dx * distance;
  const endY = startY + dy * distance;
  const tx0 = Math.floor(Math.min(startX, endX)) - 1;
  const tx1 = Math.floor(Math.max(startX, endX)) + 1;
  const ty0 = Math.floor(Math.min(startY, endY)) - 1;
  const ty1 = Math.floor(Math.max(startY, endY)) + 1;
  const EPS = 1e-7;
  let first = Infinity;
  for (let ty = ty0; ty <= ty1; ty += 1) {
    for (let tx = tx0; tx <= tx1; tx += 1) {
      const land = tx >= 0 && ty >= 0 && tx < size && ty < size
        && isLandCode(world.terrain[ty * size + tx]);
      if (land) continue;
      // Open-interior parameter interval for this tile along the ray.
      let lo = 0;
      let hi = distance;
      for (const [origin, dir, min] of [[startX, dx, tx], [startY, dy, ty]]) {
        if (Math.abs(dir) < 1e-12) {
          // A ray parallel to a grid axis belongs to the half-open tile under
          // its constant coordinate (matching Math.floor used by pointOnLand).
          if (!(origin >= min && origin < min + 1)) { lo = hi = 0; break; }
          continue;
        }
        let a = (min - origin) / dir;
        let b = (min + 1 - origin) / dir;
        if (a > b) { const tmp = a; a = b; b = tmp; }
        if (a > lo) lo = a;
        if (b < hi) hi = b;
      }
      // A zero-length overlap is a corner/edge touch, not an interior entry.
      if (hi - lo > EPS && lo < first) first = lo;
    }
  }
  return first;
}

/**
 * Land-clipped outside approach for one gate. Early hamlets (earth, stage <= 1)
 * only grow an outside approach when it actually reaches a real road tile past
 * the gate, so no decorative road is added in the starting fields.
 */
export function gateApproachSegments(world, settlement, style, angle, reach = 1.28) {
  const end = gateEndpoint(settlement, style, angle);
  const dx = Math.cos(angle);
  const dy = Math.sin(angle);
  const startX = end.x - dx * 0.04;
  const startY = end.y - dy * 0.04;
  const targetX = end.x + dx * reach;
  const targetY = end.y + dy * reach;
  // Only the land run connected to the gate is an approach: stop at the
  // first water/off-map break (exact tile traversal, not sparse sampling) and
  // never resume on a far bank. Corner-only contacts do not break the run.
  const dist = Math.hypot(targetX - startX, targetY - startY);
  const firstBreak = firstOffLandDistance(world, startX, startY, dx, dy, dist);
  const steps = Math.max(1, Math.ceil(dist / 0.08));
  const connected = [];
  for (let i = 0; i <= steps; i += 1) {
    const span = (i / steps) * dist;
    if (span >= firstBreak - 1e-9) break;
    const t = i / steps;
    const x = startX + (targetX - startX) * t;
    const y = startY + (targetY - startY) * t;
    // A sample on a contact-only corner, or within the traversal/rounding
    // tolerance (including fragments <= 1e-7 tile), is skipped rather than
    // treated as a break; the run continues past it.
    if (!pointOnLand(world, x, y)) continue;
    connected.push({ x, y });
  }
  if (connected.length < 2) return [];
  if (style.paving === 'earth' && style.stage <= 1) {
    let reachesRoad = false;
    for (const point of connected) {
      if (Math.hypot(point.x - end.x, point.y - end.y) < 0.5) continue;
      const tx = Math.floor(point.x);
      const ty = Math.floor(point.y);
      if (tx < 0 || ty < 0 || tx >= world.size || ty >= world.size) continue;
      if (world.roads[ty * world.size + tx]) {
        reachesRoad = true;
        break;
      }
    }
    if (!reachesRoad) return [];
  }
  return [connected];
}

/**
 * Half-extent (tiles) of the square ground cache: plaza, walls, gate
 * approaches (including their ends), tower roofs/finials and SE shadows.
 * Shared by the renderer cache and regression tests.
 */
export function settlementGroundExtent(settlement, style, layout, world = null) {
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  const include = (x, y, pad = 0) => {
    if (x - pad < minX) minX = x - pad;
    if (x + pad > maxX) maxX = x + pad;
    if (y - pad < minY) minY = y - pad;
    if (y + pad > maxY) maxY = y + pad;
  };
  const plazaPad = style.plaza * 1.2;
  include(settlement.x, settlement.y, plazaPad);
  const wallHalf = style.wall > 0 ? 0.3 * (style.capital ? 1.18 : 1) + 0.08 : 0;
  for (const arc of layout.arcs) {
    for (const p of arc.points) include(p.x, p.y, wallHalf);
  }
  for (const tower of layout.towers) {
    const m = towerMetrics(style, tower);
    include(tower.x - (m.radius + m.roofOver + 0.08), tower.y - (m.topAbove + 0.06));
    include(
      tower.x + Math.max(m.radius + m.sideX + m.roofOver * 0.7 + 0.08, m.radius * 2.55),
      tower.y + Math.max(m.radius * 0.95, 0.3),
    );
  }
  const pathPad = 0.42;
  for (const g of layout.gates) {
    const end = gateEndpoint(settlement, style, g);
    include(end.x, end.y, pathPad);
    if (world) {
      for (const segment of gateApproachSegments(world, settlement, style, g)) {
        for (const point of segment) include(point.x, point.y, pathPad);
      }
    } else if (!(style.paving === 'earth' && style.stage <= 1)) {
      include(end.x + Math.cos(g) * 1.28, end.y + Math.sin(g) * 1.28, pathPad);
    }
  }
  if (style.crest) {
    const mainGate = layout.gates.length ? layout.gates[0] : Math.PI / 2;
    const mx = settlement.x + Math.cos(mainGate) * style.plaza * 0.5;
    const my = settlement.y + Math.sin(mainGate) * style.plaza * 0.42;
    include(mx, my, style.plaza * 0.72);
  }
  if (!Number.isFinite(minX)) return plazaPad + 0.2;
  const extent = Math.max(
    Math.abs(minX - settlement.x), Math.abs(maxX - settlement.x),
    Math.abs(minY - settlement.y), Math.abs(maxY - settlement.y),
  ) + 0.12;
  return extent;
}

/** Emblem details for a kingdom (or neutral settlers) from its saved banner. */
export function kingdomEmblem(kingdom) {
  if (!kingdom) return { color: '#b65a45', colorDark: '#7e3a2f', pattern: 0, symbol: 0, active: false };
  return {
    color: kingdom.color || '#b65a45',
    colorDark: shadeHexCanvas(kingdom.color || '#b65a45', -46),
    pattern: Number.isInteger(kingdom.banner?.pattern) ? kingdom.banner.pattern : 0,
    symbol: Number.isInteger(kingdom.banner?.symbol) ? kingdom.banner.symbol : 0,
    active: Boolean(kingdom.active),
  };
}

export function shadeHexCanvas(hex, amount) {
  const n = parseInt(String(hex || '#b65a45').slice(1), 16);
  const r = Math.max(0, Math.min(255, ((n >> 16) & 255) + amount));
  const g = Math.max(0, Math.min(255, ((n >> 8) & 255) + amount));
  const b = Math.max(0, Math.min(255, (n & 255) + amount));
  return `rgb(${r},${g},${b})`;
}

/** Twelve-ish point paving polygon with deterministic organic edge. */
export function plazaPolygon(settlement, style) {
  const points = [];
  const n = 16;
  for (let i = 0; i < n; i += 1) {
    const angle = (i / n) * Math.PI * 2;
    const jitter = 0.84 + hash2(style.seed + i * 17, i * 31, 71) * 0.24;
    const r = style.plaza * jitter;
    points.push({
      x: settlement.x + Math.cos(angle) * r,
      y: settlement.y + Math.sin(angle) * r * 0.94,
    });
  }
  return points;
}

/** Which wall tiers are stone (vs timber fence / palisade). */
export function wallMaterial(style) {
  if (style.wall >= 3) return style.capital || style.wall >= 5 ? 'grandStone' : 'stone';
  if (style.wall === 2) return 'palisade';
  if (style.wall === 1) return 'fence';
  return 'none';
}

export function isWaterTileSafe(world, x, y) {
  if (x < 0 || y < 0 || x >= world.size || y >= world.size) return true;
  const code = world.terrain[Math.floor(y) * world.size + Math.floor(x)];
  return isWaterCode(code) || code === TERRAIN.RIVER;
}
