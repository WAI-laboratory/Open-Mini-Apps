/**
 * Collision-aware map labels. Pure layout: candidates are placed by priority
 * (selected target → capitals → largest population) and moved above/below/side
 * or omitted when they would collide with another label or a HUD panel.
 */

export function rectsOverlap(a, b, pad = 0) {
  return a.x < b.x + b.w + pad && a.x + a.w + pad > b.x
    && a.y < b.y + b.h + pad && a.y + a.h + pad > b.y;
}

export function labelPriorityOrder(candidates) {
  return candidates.slice().sort((a, b) => {
    if (a.rank !== b.rank) return a.rank - b.rank;
    if (a.population !== b.population) return b.population - a.population;
    if (a.capital !== b.capital) return a.capital ? -1 : 1;
    return a.id - b.id;
  });
}

/** Candidate placement rectangles ordered by preference for one label. */
export function labelPlacements(candidate) {
  const { x, y, w, h, gapUp, gapDown, gapSide } = candidate;
  const sub = candidate.subH || 0;
  const totalH = h + (sub > 0 ? sub + 3 : 0);
  const totalW = Math.max(w, candidate.subW || 0);
  const dx = (totalW - w) / 2;
  return [
    { placement: 'above', x: x - totalW / 2, y: y - gapUp - totalH, w: totalW, h: totalH, subX: dx },
    { placement: 'above-left', x: x - totalW + Math.min(totalW, 18), y: y - gapUp - totalH, w: totalW, h: totalH, subX: dx },
    { placement: 'above-right', x: x - Math.min(totalW, 18), y: y - gapUp - totalH, w: totalW, h: totalH, subX: dx },
    { placement: 'below', x: x - totalW / 2, y: y + gapDown, w: totalW, h: totalH, subX: dx },
    { placement: 'right', x: x + gapSide, y: y - totalH / 2, w: totalW, h: totalH, subX: dx },
    { placement: 'left', x: x - gapSide - totalW, y: y - totalH / 2, w: totalW, h: totalH, subX: dx },
    { placement: 'above-far', x: x - totalW / 2, y: y - gapUp - totalH - Math.max(14, h * 0.7), w: totalW, h: totalH, subX: dx },
  ];
}

/**
 * Places labels into the safe map area.
 * viewport: { width, height, top, bottom, margin, pad }
 * Returns placed labels with their chosen rectangles.
 */
export function layoutMapLabels(candidates, viewport) {
  const margin = viewport.margin == null ? 5 : viewport.margin;
  const pad = viewport.pad == null ? 3 : viewport.pad;
  const safe = {
    x: margin,
    y: (viewport.top || 0) + margin,
    w: Math.max(0, viewport.width - margin * 2),
    h: Math.max(0, viewport.height - (viewport.top || 0) - (viewport.bottom || 0) - margin * 2),
  };
  const placed = [];
  const ordered = labelPriorityOrder(candidates);
  for (const candidate of ordered) {
    const attempts = labelPlacements(candidate);
    let chosen = null;
    for (const attempt of attempts) {
      const box = { x: attempt.x, y: attempt.y, w: attempt.w, h: attempt.h };
      if (box.x < safe.x || box.y < safe.y || box.x + box.w > safe.x + safe.w || box.y + box.h > safe.y + safe.h) continue;
      if (placed.some((other) => rectsOverlap(box, other, pad))) continue;
      chosen = { ...attempt, ...box };
      break;
    }
    if (!chosen) continue;
    placed.push({
      id: candidate.id,
      x: chosen.x,
      y: chosen.y,
      w: chosen.w,
      h: chosen.h,
      placement: chosen.placement,
      subX: chosen.subX,
      subW: candidate.subW || 0,
      subH: candidate.subH || 0,
      titleW: candidate.w,
      titleH: candidate.h,
      rank: candidate.rank,
      capital: candidate.capital,
      anchorX: candidate.x,
      anchorY: candidate.y,
    });
  }
  return placed;
}

/**
 * Connector line from a displaced label's nearest box edge to its settlement
 * anchor. The renderer uses this exact function for the drawn connector.
 */
export function labelConnector(placed) {
  const titleW = placed.titleW != null ? placed.titleW : placed.w;
  const titleH = placed.titleH != null ? placed.titleH : placed.h;
  const anchorX = placed.anchorX;
  const anchorY = placed.anchorY;
  const margin = Math.min(10, Math.max(0, titleW / 3));
  const clampedX = Math.max(placed.x + margin, Math.min(placed.x + titleW - margin, anchorX));
  let sx;
  let sy;
  if (placed.placement === 'below') {
    sx = clampedX;
    sy = placed.y;
  } else if (placed.placement === 'right') {
    sx = placed.x;
    sy = placed.y + titleH * 0.5;
  } else if (placed.placement === 'left') {
    sx = placed.x + titleW;
    sy = placed.y + titleH * 0.5;
  } else {
    // above / above-left / above-right / above-far hang below the box bottom.
    sx = clampedX;
    sy = placed.y + placed.h;
  }
  const dist = Math.hypot(anchorX - sx, anchorY - sy);
  if (dist < 8) return null;
  return { x1: sx, y1: sy, x2: anchorX, y2: anchorY };
}

/**
 * Compact capital name pills for far-zoom city markers. Each marker provides
 * its screen centre, medallion radius and measured `textWidth`; placements
 * try below, above, right then left and are omitted if they would enter the
 * HUD panels, overlap another capital name or cover any city medallion.
 */
export function placeFarCapitalNames(markers, viewport) {
  const margin = viewport.margin == null ? 3 : viewport.margin;
  const pad = viewport.pad == null ? 2 : viewport.pad;
  const h = 12;
  const safe = {
    x: margin,
    y: (viewport.top || 0) + margin,
    w: Math.max(0, viewport.width - margin * 2),
    h: Math.max(0, viewport.height - (viewport.top || 0) - (viewport.bottom || 0) - margin * 2),
  };
  const medallions = markers.map((marker) => ({
    x: marker.sx - marker.radiusPx - 2,
    y: marker.sy - marker.radiusPx - 2,
    w: (marker.radiusPx + 2) * 2,
    h: (marker.radiusPx + 2) * 2,
  }));
  const ordered = markers
    .filter((marker) => marker.capital && (marker.textWidth || 0) > 0)
    .slice()
    .sort((a, b) => {
      if (Boolean(a.selected) !== Boolean(b.selected)) return a.selected ? -1 : 1;
      const pop = (b.population || 0) - (a.population || 0);
      if (pop) return pop;
      return String(a.id).localeCompare(String(b.id));
    });
  const placed = [];
  const out = [];
  for (const marker of ordered) {
    const w = Math.ceil(marker.textWidth) + 8;
    const r = marker.radiusPx || 6;
    const attempts = [
      { placement: 'below', x: marker.sx - w / 2, y: marker.sy + r + 4 },
      { placement: 'above', x: marker.sx - w / 2, y: marker.sy - r - 4 - h },
      { placement: 'right', x: marker.sx + r + 5, y: marker.sy - h / 2 },
      { placement: 'left', x: marker.sx - r - 5 - w, y: marker.sy - h / 2 },
    ];
    let chosen = null;
    for (const attempt of attempts) {
      const box = { x: attempt.x, y: attempt.y, w, h };
      if (box.x < safe.x || box.y < safe.y || box.x + box.w > safe.x + safe.w || box.y + box.h > safe.y + safe.h) continue;
      if (placed.some((other) => rectsOverlap(box, other, pad))) continue;
      if (medallions.some((other) => rectsOverlap(box, other, 0))) continue;
      chosen = { id: marker.id, x: Math.round(box.x), y: Math.round(box.y), w, h, placement: attempt.placement };
      break;
    }
    if (chosen) {
      placed.push({ x: chosen.x, y: chosen.y, w: chosen.w, h: chosen.h });
      out.push(chosen);
    }
  }
  return out;
}
