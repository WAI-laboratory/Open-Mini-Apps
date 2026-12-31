/**
 * Pure trade-relation layout and styles (no DOM). Shared by the renderer and
 * unit tests: selection resolution, route omission/ordering, curvature,
 * endpoint nodes, the close/mid transition alpha and the fixed palette.
 */

export const TRADE_FADE_START_ZOOM = 7;
export const TRADE_FADE_END_ZOOM = 9;

/** Screen-pixel culling margin for the widest route bow and emphasis glow entering from offscreen. */
const VIEW_CULL_MARGIN = 48;
const CURVE_EPSILON = 1e-9;

export const TRADE_PALETTE = Object.freeze({
  trade: Object.freeze({
    base: Object.freeze({
      halo: 'rgba(7, 18, 20, 0.74)',
      core: 'rgba(255, 229, 152, 0.96)',
    }),
    dim: Object.freeze({
      halo: 'rgba(7, 18, 20, 0.4)',
      core: 'rgba(255, 229, 152, 0.36)',
    }),
    strong: Object.freeze({
      halo: 'rgba(6, 16, 18, 0.84)',
      glow: 'rgba(255, 214, 112, 0.2)',
      core: 'rgba(255, 245, 200, 1)',
    }),
  }),
  weak: Object.freeze({
    core: 'rgba(246, 226, 170, 0.32)',
  }),
  node: Object.freeze({
    emphasisGlow: 'rgba(255, 217, 122, 0.2)',
    emphasisHalo: 'rgba(7, 18, 20, 0.62)',
    emphasisRing: 'rgba(255, 231, 160, 0.9)',
    seatEmphasis: 'rgba(5, 16, 18, 0.9)',
    seat: 'rgba(5, 16, 18, 0.8)',
    sunCatch: 'rgba(255, 245, 214, 0.26)',
    rimEmphasis: '#ffe9a8',
    rim: 'rgba(250, 226, 160, 0.9)',
    centerEmphasis: '#fff4cf',
    center: 'rgba(255, 241, 196, 0.88)',
  }),
});

function clamp(value, min, max) {
  return value < min ? min : value > max ? max : value;
}

/**
 * Resolves a selection (settlement, building or resident) to one settlement id.
 * Shared by settlement labels and the trade relation overlay.
 */
export function selectedSettlementId(world, selection) {
  if (!selection) return 0;
  if (selection.type === 'settlement') return selection.id || 0;
  if (selection.type === 'building') {
    return world.maps.buildings?.get(selection.id)?.settlementId || 0;
  }
  if (selection.type === 'human') {
    return world.maps.humans?.get(selection.id)?.homeId || 0;
  }
  return 0;
}

/** True when two settlements' kingdoms are at war (either direction). */
export function settlementsAtWar(world, a, b) {
  if (!a || !b || !a.kingdomId || !b.kingdomId) return false;
  const ka = world.maps.kingdoms?.get(a.kingdomId);
  const kb = world.maps.kingdoms?.get(b.kingdomId);
  if (!ka || !kb) return false;
  return ka.relations?.[kb.id]?.state === 'war'
    || kb.relations?.[ka.id]?.state === 'war';
}

/**
 * Alpha of the above-object and below-object trade passes. Outside trade mode
 * the relation hint is one below-object pass. In trade mode the close/mid
 * transition cross-fades linearly between TRADE_FADE_START_ZOOM (only above)
 * and TRADE_FADE_END_ZOOM (only below).
 */
export function tradePassAlpha(overlay, zoom) {
  if (overlay !== 'trade') return { above: 0, below: 1 };
  if (zoom <= TRADE_FADE_START_ZOOM) return { above: 1, below: 0 };
  if (zoom >= TRADE_FADE_END_ZOOM) return { above: 0, below: 1 };
  const above = (TRADE_FADE_END_ZOOM - zoom) / (TRADE_FADE_END_ZOOM - TRADE_FADE_START_ZOOM);
  return { above, below: 1 - above };
}

/**
 * Canonical quadratic curve for one route. Endpoints are ordered by screen
 * position so a/b swaps and route array order keep the same geometry and dash
 * phase; the gentle bow sign depends only on unordered endpoint ids and id.
 */
export function tradeRouteCurve(entry, zoom) {
  const { route, ax, ay, bx, by } = entry;
  let x1 = ax;
  let y1 = ay;
  let x2 = bx;
  let y2 = by;
  if (x1 > x2 + CURVE_EPSILON || (Math.abs(x1 - x2) <= CURVE_EPSILON && y1 > y2)) {
    x1 = bx;
    y1 = by;
    x2 = ax;
    y2 = ay;
  }
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.hypot(dx, dy) || 1;
  const lo = Math.min(route.a, route.b);
  const hi = Math.max(route.a, route.b);
  const sign = ((lo + hi + route.id) % 2 === 0) ? 1 : -1;
  const bow = Math.min(zoom * 1.1, len * 0.042) * sign;
  return {
    x1, y1, x2, y2,
    cx: (x1 + x2) / 2 - (dy / len) * bow * 2,
    cy: (y1 + y2) / 2 + (dx / len) * bow * 2,
  };
}

/** Unique visible endpoints with emphasis when any incident route is highlighted. */
export function collectTradeNodes(entries) {
  const nodes = new Map();
  for (const entry of entries) {
    for (const settlement of [entry.a, entry.b]) {
      const existing = nodes.get(settlement.id);
      if (existing) existing.emphasis = existing.emphasis || entry.incident;
      else nodes.set(settlement.id, { settlement, emphasis: entry.incident });
    }
  }
  return [...nodes.values()].sort((p, q) => p.settlement.id - q.settlement.id);
}

/**
 * Visible, living, non-war routes in deterministic route-id order with their
 * canonical curve and endpoint nodes. World arrays are never mutated.
 * view: { width, height, ox, oy, zoom }
 */
export function layoutTradeRoutes(world, selection, view) {
  const routes = world.tradeRoutes || [];
  const settlements = world.maps.settlements;
  const selectedId = selectedSettlementId(world, selection);
  if (!routes.length || !settlements) {
    return { routes: [], nodes: [], hasIncident: false };
  }
  const { width, height, ox, oy, zoom } = view;
  const margin = VIEW_CULL_MARGIN;
  const visible = [];
  for (const route of routes) {
    if (!route || route.active === false) continue;
    const a = settlements.get(route.a);
    const b = settlements.get(route.b);
    if (!a?.alive || !b?.alive) continue;
    if (settlementsAtWar(world, a, b)) continue;
    const ax = ox + a.x * zoom;
    const ay = oy + a.y * zoom;
    const bx = ox + b.x * zoom;
    const by = oy + b.y * zoom;
    if ((ax < -margin && bx < -margin) || (ax > width + margin && bx > width + margin)
      || (ay < -margin && by < -margin) || (ay > height + margin && by > height + margin)) continue;
    visible.push({
      route,
      a,
      b,
      ax,
      ay,
      bx,
      by,
      incident: Boolean(selectedId && (route.a === selectedId || route.b === selectedId)),
    });
  }
  visible.sort((p, q) => p.route.id - q.route.id);
  const hasIncident = visible.some((entry) => entry.incident);
  const laidOut = visible.map((entry) => ({ ...entry, ...tradeRouteCurve(entry, zoom) }));
  return {
    routes: laidOut,
    nodes: collectTradeNodes(laidOut),
    hasIncident,
  };
}

/** One halo-free weak dashed stroke for natural/kingdoms overlays. */
export function weakRouteStyle(zoom) {
  return {
    dash: [3, 5],
    core: TRADE_PALETTE.weak.core,
    coreWidth: Math.max(0.8, zoom * 0.05),
  };
}

/** Fixed palette styles for one trade-overlay zoom step. */
export function tradeRouteStyles(zoom) {
  const coreBase = clamp(zoom * 0.24, 1.6, 2.6);
  const haloExtra = clamp(zoom * 0.16, 1.7, 2.8);
  const dash = [
    clamp(zoom * 1.05, 6, 10),
    clamp(zoom * 0.68, 4, 6.5),
  ];
  const base = {
    dash,
    halo: TRADE_PALETTE.trade.base.halo,
    haloWidth: coreBase + haloExtra,
    core: TRADE_PALETTE.trade.base.core,
    coreWidth: coreBase,
  };
  const dim = {
    dash,
    halo: TRADE_PALETTE.trade.dim.halo,
    haloWidth: Math.max(1.9, coreBase + haloExtra * 0.72),
    core: TRADE_PALETTE.trade.dim.core,
    coreWidth: Math.max(1.3, coreBase * 0.86),
  };
  const strongCore = clamp(coreBase + 0.75, 2.2, 3.4);
  const strongHaloWidth = strongCore + clamp(zoom * 0.2, 2, 3.2);
  const strong = {
    dash,
    halo: TRADE_PALETTE.trade.strong.halo,
    haloWidth: strongHaloWidth,
    glow: TRADE_PALETTE.trade.strong.glow,
    glowWidth: strongHaloWidth + Math.max(3, zoom * 0.5),
    core: TRADE_PALETTE.trade.strong.core,
    coreWidth: strongCore,
  };
  return { base, dim, strong };
}

/** Node radii, ring offsets, stroke widths and alpha geometry for one zoom step. */
export function tradeNodeMetrics(zoom) {
  return {
    baseR: clamp(zoom * 0.62, 3.7, 6.4),
    strongR: clamp(zoom * 0.74, 4.5, 7.6),
    dimAlpha: 0.58,
    emphasisGlowOffset: 4.6,
    emphasisRingOffset: 2.7,
    emphasisHaloWidth: 3,
    emphasisRingWidth: 1.15,
    seatOffset: 1.7,
    sunOffsetX: 0.28,
    sunOffsetY: 0.3,
    sunScale: 0.55,
    rimEmphasisWidth: 1.8,
    rimWidth: 1.3,
    centerMin: 1.15,
    centerScale: 0.32,
  };
}
