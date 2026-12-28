/**
 * Campaign unit art, movement/attack overlays and fog-of-war painting.
 * Pure Canvas 2D helpers: no DOM creation here, so renderer calls stay cacheable.
 */

import { UNIT_INFO } from './units.js';
import { regionLoops, traceLoops } from './region-path.js';

/** Map marker colors; they stay the same in light and dark because the map does. */
export const MAP_COLORS = { casing: '#0b1f22', move: '#d8fff3', route: '#ffe38a', attack: '#ff8a70' };

/* ------------------------------------------------------------------ fog */

export function fogActive(world) {
  return Boolean(world && world.mode === 'lead' && world.explored
    && world.explored.length === world.size * world.size);
}

/** 0 = unexplored, 1 = explored but out of sight, 2 = currently visible. */
export function fogStateAt(world, x, y) {
  if (!fogActive(world)) return 2;
  const tx = Math.floor(x);
  const ty = Math.floor(y);
  if (!Number.isFinite(tx) || !Number.isFinite(ty) || tx < 0 || ty < 0 || tx >= world.size || ty >= world.size) return 0;
  const index = ty * world.size + tx;
  if (!world.explored[index]) return 0;
  if (!world.visible || !world.visible[index]) return 1;
  return 2;
}

function paperNoise(x, y) {
  let h = Math.imul(x + 17, 374761393) ^ Math.imul(y + 31, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}

/** Fills a world.size x world.size ImageData with the fog paper and dim mask. */
export function paintFogImage(image, world) {
  const size = world.size;
  const data = image.data;
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const index = y * size + x;
      const offset = index * 4;
      const state = fogStateAt(world, x + 0.5, y + 0.5);
      if (state === 0) {
        const n = (paperNoise(x, y) - 0.5) * 10;
        data[offset] = 38 + n;
        data[offset + 1] = 31 + n * 0.85;
        data[offset + 2] = 23 + n * 0.7;
        data[offset + 3] = 255;
      } else if (state === 1) {
        data[offset] = 19;
        data[offset + 1] = 25;
        data[offset + 2] = 29;
        data[offset + 3] = 142;
      } else {
        data[offset] = 0;
        data[offset + 1] = 0;
        data[offset + 2] = 0;
        data[offset + 3] = 0;
      }
    }
  }
}

/** Draws the cached fog tile canvas over the map with soft scaled edges. */
export function drawFogLayer(ctx, fogCanvas, world, { ox, oy, zoom }) {
  if (!fogCanvas) return;
  ctx.save();
  ctx.imageSmoothingEnabled = true;
  if ('imageSmoothingQuality' in ctx) ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(fogCanvas, ox, oy, world.size * zoom, world.size * zoom);
  ctx.restore();
}

/* --------------------------------------------------------------- helpers */

function clamp(value, min, max) {
  return value < min ? min : value > max ? max : value;
}

function parseHex(hex) {
  const value = parseInt(String(hex || '#c9a55a').replace('#', ''), 16);
  if (!Number.isFinite(value)) return [201, 165, 90];
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
}

function shade(color, amount) {
  const [r, g, b] = parseHex(color);
  const mix = (channel) => Math.round(amount >= 0 ? channel + (255 - channel) * amount : channel * (1 + amount));
  return `rgb(${mix(r)},${mix(g)},${mix(b)})`;
}

function rgba(color, alpha) {
  const [r, g, b] = parseHex(color);
  return `rgba(${r},${g},${b},${alpha})`;
}

export function unitTypeGlyph(ctx, type, cx, cy, size, color = '#fff4d2') {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.lineWidth = Math.max(1.4, size * 0.2);
  if (type === 'scout') {
    // Walking staff with a small pennant.
    ctx.beginPath();
    ctx.moveTo(cx - size * 0.34, cy + size * 0.55);
    ctx.lineTo(cx + size * 0.2, cy - size * 0.55);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(cx + size * 0.18, cy - size * 0.55);
    ctx.lineTo(cx + size * 0.72, cy - size * 0.32);
    ctx.lineTo(cx + size * 0.15, cy - size * 0.12);
    ctx.closePath();
    ctx.fill();
  } else if (type === 'warriors') {
    // Upright spear with a crossguard blade silhouette.
    ctx.beginPath();
    ctx.moveTo(cx, cy - size * 0.62);
    ctx.lineTo(cx, cy + size * 0.62);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(cx, cy - size * 0.82);
    ctx.lineTo(cx - size * 0.26, cy - size * 0.34);
    ctx.lineTo(cx + size * 0.26, cy - size * 0.34);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(cx - size * 0.42, cy + size * 0.16);
    ctx.lineTo(cx + size * 0.42, cy + size * 0.16);
    ctx.stroke();
  } else {
    // Settler wagon: wheel plus covered-cover arch.
    ctx.beginPath();
    ctx.arc(cx - size * 0.14, cy + size * 0.32, size * 0.3, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(cx - size * 0.44, cy + size * 0.02);
    ctx.lineTo(cx + size * 0.44, cy + size * 0.02);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx, cy + size * 0.02, size * 0.4, Math.PI, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx + size * 0.4, cy + size * 0.32, size * 0.2, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.restore();
}

/** Dark symbols on light nation colors, cream symbols on dark ones. */
export function symbolColor(color) {
  const [r, g, b] = parseHex(color);
  return r * 0.299 + g * 0.587 + b * 0.114 > 150 ? '#172c34' : '#fffaee';
}

/** Unit marker: a shield for the player's units, a diamond for everyone else's. */
export function drawUnitBadge(ctx, cx, cy, radius, color, type, { own = true, selected = false } = {}) {
  const shape = (r) => {
    ctx.beginPath();
    if (own) {
      ctx.moveTo(cx - r, cy - r);
      ctx.lineTo(cx + r, cy - r);
      ctx.lineTo(cx + r, cy + r * 0.1);
      ctx.quadraticCurveTo(cx + r * 0.84, cy + r * 0.76, cx, cy + r * 1.16);
      ctx.quadraticCurveTo(cx - r * 0.84, cy + r * 0.76, cx - r, cy + r * 0.1);
    } else {
      const d = r * 1.3;
      ctx.moveTo(cx, cy - d);
      ctx.lineTo(cx + d, cy);
      ctx.lineTo(cx, cy + d);
      ctx.lineTo(cx - d, cy);
    }
    ctx.closePath();
  };
  ctx.save();
  ctx.lineJoin = 'round';
  shape(radius + 2);
  ctx.fillStyle = MAP_COLORS.casing;
  ctx.fill();
  shape(radius);
  ctx.fillStyle = color;
  ctx.fill();
  ctx.strokeStyle = selected ? MAP_COLORS.route : 'rgba(255, 250, 238, 0.9)';
  ctx.lineWidth = selected ? 2.5 : 1.25;
  ctx.stroke();
  unitTypeGlyph(ctx, type, cx, cy, radius * 0.72, symbolColor(color));
  ctx.restore();
}

/** Short instruction plate on the map, such as "Move here". */
export function drawMapTag(ctx, x, y, text) {
  ctx.save();
  ctx.font = "700 13px -apple-system, BlinkMacSystemFont, system-ui, 'Apple SD Gothic Neo', 'Noto Sans KR', sans-serif";
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const w = Math.ceil(ctx.measureText(text).width) + 16;
  ctx.fillStyle = MAP_COLORS.casing;
  ctx.beginPath();
  if (ctx.roundRect) ctx.roundRect(x - w / 2, y - 12, w, 24, 4);
  else ctx.rect(x - w / 2, y - 12, w, 24);
  ctx.fill();
  ctx.fillStyle = MAP_COLORS.route;
  ctx.fillText(text, x, y + 0.5);
  ctx.restore();
}

/* ------------------------------------------------------------- unit art */

function drawFigure(ctx, x, y, h, color, variant = {}) {
  const { cloak = false, hat = 'none', staff = false, spear = false, shield = false, pack = false, facing = 1 } = variant;
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(facing, 1);
  const skin = '#e6b78e';
  const tunic = shade(color, 0.06);
  const tunicDark = shade(color, -0.34);
  const legH = h * 0.3;
  // Legs.
  ctx.strokeStyle = '#3a2a20';
  ctx.lineWidth = Math.max(1.4, h * 0.085);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(-h * 0.1, -legH);
  ctx.lineTo(-h * 0.14, 0);
  ctx.moveTo(h * 0.1, -legH);
  ctx.lineTo(h * 0.14, 0);
  ctx.stroke();
  // Cloak behind the body.
  if (cloak) {
    ctx.fillStyle = tunicDark;
    ctx.beginPath();
    ctx.moveTo(-h * 0.24, -h * 0.64);
    ctx.lineTo(-h * 0.5, -h * 0.08);
    ctx.lineTo(h * 0.02, -h * 0.12);
    ctx.closePath();
    ctx.fill();
  }
  // Torso / tunic.
  ctx.fillStyle = tunic;
  ctx.beginPath();
  ctx.moveTo(-h * 0.22, -h * 0.66);
  ctx.lineTo(h * 0.22, -h * 0.66);
  ctx.lineTo(h * 0.18, -legH + h * 0.02);
  ctx.lineTo(-h * 0.18, -legH + h * 0.02);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = tunicDark;
  ctx.fillRect(-h * 0.2, -h * 0.46, h * 0.4, Math.max(1, h * 0.06));
  // Pack / satchel.
  if (pack) {
    ctx.fillStyle = '#8a6a42';
    ctx.beginPath();
    ctx.ellipse(-h * 0.23, -h * 0.48, h * 0.14, h * 0.19, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  // Head.
  ctx.fillStyle = skin;
  ctx.beginPath();
  ctx.arc(0, -h * 0.78, h * 0.155, 0, Math.PI * 2);
  ctx.fill();
  // Hair / helmet / hood.
  ctx.fillStyle = hat === 'helmet' ? '#9aa0a0' : (hat === 'hood' ? tunicDark : '#4a3424');
  if (hat === 'helmet') {
    ctx.beginPath();
    ctx.arc(0, -h * 0.8, h * 0.18, Math.PI, Math.PI * 2);
    ctx.fill();
  } else if (hat === 'hood') {
    ctx.beginPath();
    ctx.moveTo(-h * 0.2, -h * 0.74);
    ctx.quadraticCurveTo(0, -h * 1.03, h * 0.2, -h * 0.74);
    ctx.lineTo(h * 0.12, -h * 0.66);
    ctx.lineTo(-h * 0.12, -h * 0.66);
    ctx.closePath();
    ctx.fill();
  } else {
    ctx.beginPath();
    ctx.arc(0, -h * 0.82, h * 0.16, Math.PI * 0.95, Math.PI * 2.05);
    ctx.fill();
  }
  // Staff or spear.
  if (staff) {
    ctx.strokeStyle = '#6a4a2b';
    ctx.lineWidth = Math.max(1.3, h * 0.065);
    ctx.beginPath();
    ctx.moveTo(h * 0.3, 0);
    ctx.lineTo(h * 0.36, -h * 1.05);
    ctx.stroke();
    ctx.fillStyle = '#ffd97a';
    ctx.beginPath();
    ctx.moveTo(h * 0.35, -h * 1.03);
    ctx.lineTo(h * 0.62, -h * 0.94);
    ctx.lineTo(h * 0.34, -h * 0.84);
    ctx.closePath();
    ctx.fill();
  }
  if (spear) {
    ctx.strokeStyle = '#5f4329';
    ctx.lineWidth = Math.max(1.3, h * 0.065);
    ctx.beginPath();
    ctx.moveTo(h * 0.3, h * 0.08);
    ctx.lineTo(h * 0.38, -h * 1.12);
    ctx.stroke();
    ctx.fillStyle = '#d9dde0';
    ctx.beginPath();
    ctx.moveTo(h * 0.38, -h * 1.36);
    ctx.lineTo(h * 0.47, -h * 1.06);
    ctx.lineTo(h * 0.3, -h * 1.06);
    ctx.closePath();
    ctx.fill();
  }
  if (shield) {
    ctx.fillStyle = tunicDark;
    ctx.beginPath();
    ctx.ellipse(-h * 0.27, -h * 0.42, h * 0.17, h * 0.24, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#f2d27c';
    ctx.lineWidth = Math.max(1, h * 0.045);
    ctx.stroke();
    ctx.fillStyle = '#f2d27c';
    ctx.beginPath();
    ctx.arc(-h * 0.27, -h * 0.42, h * 0.045, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

/** The people of a unit, without marker or health. Shared by the map and the sheets. */
export function drawUnitFigures(ctx, type, sx, groupY, figureH, color) {
  if (type === 'settlers') {
    // Wagon with canvas cover and bundles, flanked by two walking settlers.
    const w = figureH * 1.25;
    const wagonX = sx + figureH * 0.08;
    const wheelY = groupY - figureH * 0.1;
    ctx.fillStyle = '#6f4e30';
    ctx.beginPath();
    ctx.roundRect ? ctx.roundRect(wagonX - w * 0.43, wheelY - figureH * 0.3, w * 0.86, figureH * 0.34, figureH * 0.08) : ctx.rect(wagonX - w * 0.43, wheelY - figureH * 0.3, w * 0.86, figureH * 0.34);
    ctx.fill();
    ctx.fillStyle = '#e8d7ad';
    ctx.beginPath();
    ctx.ellipse(wagonX, wheelY - figureH * 0.3, w * 0.47, figureH * 0.4, 0, Math.PI, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(110, 82, 48, 0.65)';
    ctx.lineWidth = Math.max(1, figureH * 0.045);
    ctx.beginPath();
    ctx.moveTo(wagonX - w * 0.16, wheelY - figureH * 0.7);
    ctx.quadraticCurveTo(wagonX, wheelY - figureH * 0.52, wagonX + w * 0.16, wheelY - figureH * 0.7);
    ctx.stroke();
    ctx.fillStyle = '#5c4028';
    for (const dx of [-w * 0.3, w * 0.3]) {
      ctx.beginPath();
      ctx.arc(wagonX + dx, wheelY + figureH * 0.02, figureH * 0.17, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#cbae7a';
      ctx.beginPath();
      ctx.arc(wagonX + dx, wheelY + figureH * 0.02, figureH * 0.075, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#5c4028';
    }
    ctx.fillStyle = '#b78948';
    ctx.beginPath();
    ctx.ellipse(wagonX + w * 0.12, wheelY - figureH * 0.58, figureH * 0.18, figureH * 0.12, 0.2, 0, Math.PI * 2);
    ctx.fill();
    drawFigure(ctx, sx - figureH * 0.45, groupY, figureH * 0.8, color, { pack: true, hat: 'none', facing: 1 });
    drawFigure(ctx, sx + figureH * 0.68, groupY, figureH * 0.78, color, { hat: 'hood', facing: -1 });
  } else if (type === 'scout') {
    // Cloaked scout with staff and a companion.
    drawFigure(ctx, sx - figureH * 0.62, groupY, figureH * 0.9, color, { cloak: true, hat: 'hood', pack: true, facing: 1 });
    drawFigure(ctx, sx + figureH * 0.04, groupY, figureH, color, { cloak: true, hat: 'hood', staff: true, facing: 1 });
  } else {
    // Warrior trio: front spear and shield, two flanking guards.
    drawFigure(ctx, sx - figureH * 0.56, groupY, figureH * 0.86, color, { hat: 'helmet', spear: true, shield: true, facing: 1 });
    drawFigure(ctx, sx + figureH * 0.56, groupY, figureH * 0.86, color, { hat: 'helmet', spear: true, shield: true, facing: -1 });
    drawFigure(ctx, sx, groupY, figureH * 1.02, color, { hat: 'helmet', spear: true, shield: true, facing: 1 });
  }
}

/**
 * Draws one campaign unit on screen. opts: sx, sy (foot tile centre), zoom,
 * color, own, selected, now, reducedMotion, hp, maxHp. Returns the badge place and
 * its draw(y), which the renderer calls after the city name plates.
 */
export function drawUnit(ctx, unit, opts) {
  if (!unit) return;
  const { sx, sy, zoom } = opts;
  const color = opts.color || '#c9a55a';
  const selected = Boolean(opts.selected);
  const figureH = Math.max(18, zoom * 0.8);
  const groupY = sy + Math.max(0, zoom * 0.06);
  ctx.save();
  // Soft ground shadow.
  ctx.fillStyle = 'rgba(8, 16, 18, 0.34)';
  ctx.beginPath();
  ctx.ellipse(sx, groupY + figureH * 0.06, figureH * 0.62, figureH * 0.2, 0, 0, Math.PI * 2);
  ctx.fill();
  if (selected) {
    ctx.strokeStyle = MAP_COLORS.casing;
    ctx.lineWidth = 4.2;
    ctx.beginPath();
    ctx.ellipse(sx, groupY + figureH * 0.05, figureH * 0.72, figureH * 0.26, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = MAP_COLORS.route;
    ctx.lineWidth = 2.1;
    ctx.stroke();
  }
  const bob = opts.reducedMotion ? 0 : Math.sin((opts.now || 0) / 420 + unit.id) * figureH * 0.025;
  ctx.translate(0, bob);
  drawUnitFigures(ctx, unit.type, sx, groupY, figureH, color);
  ctx.restore();

  const badgeR = Math.max(11, zoom * 0.36);
  const badgeY = sy - figureH - badgeR - 2 - bob;
  const draw = (y) => {
    drawUnitBadge(ctx, sx, y, badgeR, color, unit.type, { own: opts.own !== false, selected });
    drawUnitHealth(ctx, unit, sx, y - badgeR * 1.18 - 7, Math.max(28, badgeR * 2.7), opts);
  };
  return { x: sx, y: badgeY, r: badgeR * 1.2, draw };
}

/** Health bar, only once damaged. */
export function drawUnitHealth(ctx, unit, cx, y, width, opts = {}) {
  const maxHp = opts.maxHp || (UNIT_INFO[unit.type] || UNIT_INFO.warriors).hp;
  const hp = opts.hp == null ? unit.hp : opts.hp;
  if (hp >= maxHp) return;
  const ratio = clamp(hp / maxHp, 0, 1);
  const x = cx - width / 2;
  ctx.save();
  ctx.fillStyle = 'rgba(10, 18, 20, 0.78)';
  ctx.fillRect(x - 1, y - 1, width + 2, 6);
  ctx.fillStyle = ratio > 0.55 ? '#79d487' : ratio > 0.28 ? '#e3bd5d' : '#e87562';
  ctx.fillRect(x, y, width * ratio, 4);
  ctx.restore();
}

/* ---------------------------------------------------------- map overlays */

function tileIndexCenter(world, index) {
  const size = world.size;
  const x = index % size;
  const y = Math.floor(index / size);
  return { x: x + 0.5, y: y + 0.5 };
}

/**
 * Draws selected-unit reachable tiles, path preview, attack targets and
 * suggested city sites over the map (after fog, before labels).
 */
export function drawUnitOverlay(ctx, world, overlay, opts) {
  if (!world || !overlay) return;
  const { ox, oy, zoom } = opts;
  const size = world.size;
  const toScreen = (x, y) => ({ x: ox + x * zoom, y: oy + y * zoom });
  const selected = overlay.selectedUnitId
    ? (world.units || []).find((unit) => unit && unit.id === overlay.selectedUnitId)
    : null;
  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  if (selected && overlay.reachable) {
    // Only land the player has seen: a line inside the fog reads as something else.
    const tiles = new Set([...overlay.reachable.keys()].filter((index) => !world.explored || world.explored[index]));
    tiles.add(selected.y * size + selected.x);
    // A unit out of moves has nowhere to go, so there is no range to outline.
    if (tiles.size > 1) {
      ctx.save();
      ctx.translate(ox, oy);
      ctx.scale(zoom, zoom);
      ctx.beginPath();
      traceLoops(ctx, regionLoops(size, (tx, ty) => tiles.has(ty * size + tx)));
      ctx.restore();
      ctx.fillStyle = 'rgba(112, 214, 196, 0.2)';
      ctx.fill();
      ctx.strokeStyle = MAP_COLORS.casing;
      ctx.lineWidth = 3.5;
      ctx.stroke();
      ctx.strokeStyle = MAP_COLORS.move;
      ctx.lineWidth = 1.75;
      ctx.stroke();
    }
  }

  if (selected && overlay.path && overlay.path.length) {
    const start = { x: ox + (selected.x + 0.5) * zoom, y: oy + (selected.y + 0.5) * zoom };
    const points = [start, ...overlay.path.map((index) => {
      const p = tileIndexCenter(world, index);
      return toScreen(p.x, p.y);
    })];
    // The route draws itself once from the unit to its goal.
    const progress = opts.reducedMotion || !overlay.pathSince ? 1 : clamp(((opts.now || 0) - overlay.pathSince) / 225, 0, 1);
    const shown = Math.max(1, Math.round((points.length - 1) * progress));
    ctx.beginPath();
    ctx.moveTo(points[0].x, points[0].y);
    for (let i = 1; i <= shown; i += 1) ctx.lineTo(points[i].x, points[i].y);
    ctx.strokeStyle = MAP_COLORS.casing;
    ctx.lineWidth = Math.max(5, zoom * 0.24);
    ctx.stroke();
    ctx.strokeStyle = MAP_COLORS.route;
    ctx.lineWidth = Math.max(2.5, zoom * 0.12);
    ctx.setLineDash([Math.max(5, zoom * 0.26), Math.max(5, zoom * 0.26)]);
    ctx.stroke();
    ctx.setLineDash([]);
    if (progress === 1) {
      const last = points[points.length - 1];
      const r = Math.max(8, zoom * 0.36);
      ctx.fillStyle = MAP_COLORS.casing;
      ctx.beginPath();
      ctx.arc(last.x, last.y, r, 0, Math.PI * 2);
      ctx.fill();
      for (const [width, color] of [[5.5, MAP_COLORS.casing], [2.5, MAP_COLORS.route]]) {
        ctx.strokeStyle = color;
        ctx.lineWidth = width;
        ctx.beginPath();
        ctx.arc(last.x, last.y, r, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.fillStyle = MAP_COLORS.route;
      ctx.beginPath();
      ctx.arc(last.x, last.y, 3, 0, Math.PI * 2);
      ctx.fill();
      if (overlay.pathLabel) drawMapTag(ctx, last.x, last.y - r - 20, overlay.pathLabel);
    }
  }

  if (overlay.attackTargets && overlay.attackTargets.length) {
    for (const target of overlay.attackTargets) {
      const preview = overlay.previewTarget
        && overlay.previewTarget.type === target.type && overlay.previewTarget.id === target.id;
      let cx = 0;
      let cy = 0;
      let rx = Math.max(10, zoom * 0.5);
      let ry = rx;
      if (target.type === 'unit') {
        const other = (world.units || []).find((unit) => unit && unit.id === target.id);
        if (!other) continue;
        const p = toScreen(other.x + 0.5, other.y + 0.5);
        cx = p.x;
        cy = p.y - Math.max(10, zoom * 0.38) - 4;
        rx = Math.max(15, zoom * 0.62);
        ry = Math.max(18, zoom * 0.78);
      } else {
        const settlement = world.maps?.settlements?.get(target.id)
          || (world.settlements || []).find((entry) => entry && entry.id === target.id);
        if (!settlement) continue;
        const p = toScreen(settlement.x, settlement.y);
        cx = p.x;
        cy = p.y;
        rx = Math.max(20, zoom * 1.55);
        ry = Math.max(15, zoom * 1.05);
      }
      ctx.save();
      ctx.beginPath();
      ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
      ctx.fillStyle = preview ? 'rgba(255, 96, 76, 0.2)' : 'rgba(255, 96, 76, 0.08)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(14, 18, 20, 0.72)';
      ctx.lineWidth = preview ? 4.6 : 3.6;
      ctx.stroke();
      ctx.strokeStyle = MAP_COLORS.attack;
      ctx.lineWidth = preview ? 2.4 : 1.6;
      ctx.setLineDash(preview ? [] : [5, 3]);
      ctx.stroke();
      ctx.restore();
    }
  }

  if (overlay.suggestedSites && overlay.suggestedSites.length) {
    const now = opts.now || 0;
    for (let i = 0; i < overlay.suggestedSites.length; i += 1) {
      const site = overlay.suggestedSites[i];
      const p = toScreen(site.x + 0.5, site.y + 0.5);
      const r = Math.max(10, zoom * 0.44);
      const pulse = opts.reducedMotion ? 0 : Math.sin(now / 320 + i) * 1.2;
      ctx.save();
      ctx.beginPath();
      ctx.arc(p.x, p.y, r + 2 + pulse, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(255, 214, 110, 0.14)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(12, 22, 24, 0.7)';
      ctx.lineWidth = 3.6;
      ctx.stroke();
      ctx.strokeStyle = '#ffd66e';
      ctx.lineWidth = 1.8;
      ctx.setLineDash([4, 2]);
      ctx.stroke();
      ctx.setLineDash([]);
      // Small flag/house marker.
      ctx.fillStyle = 'rgba(12, 22, 24, 0.86)';
      ctx.beginPath();
      ctx.arc(p.x, p.y, r * 0.62, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#ffd66e';
      ctx.lineWidth = 1.4;
      ctx.stroke();
      ctx.strokeStyle = '#ffe9ae';
      ctx.lineWidth = Math.max(1.3, r * 0.13);
      ctx.beginPath();
      ctx.moveTo(p.x, p.y + r * 0.3);
      ctx.lineTo(p.x, p.y - r * 0.34);
      ctx.stroke();
      ctx.fillStyle = '#ffd66e';
      ctx.beginPath();
      ctx.moveTo(p.x, p.y - r * 0.34);
      ctx.lineTo(p.x + r * 0.34, p.y - r * 0.16);
      ctx.lineTo(p.x, p.y + r * 0.02);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
  }
  ctx.restore();
}
