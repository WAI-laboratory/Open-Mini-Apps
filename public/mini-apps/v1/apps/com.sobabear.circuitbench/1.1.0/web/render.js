/**
 * Canvas renderer for Circuit Bench. Draws the dark workbench board, schematic
 * symbols, current dots, voltage labels, selection and placement previews.
 * Pure drawing: it reads the model and never changes app state.
 */
import { CELL, LED_COLORS, NODE_COUNT, VIEW, adjacent, edgeKey, formatSI, nodePoint } from './circuit.js';

const TAU = Math.PI * 2;
const HALF = CELL / 2;

const COLORS = {
  wire: '#DCE7EA',
  grid: 'rgba(173, 207, 214, 0.22)',
  labelBg: 'rgba(7, 17, 23, 0.84)',
  labelInk: '#E9F2F4',
  accent: '#FFB020',
  accentInk: '#241600',
  accentSoft: 'rgba(255, 176, 32, 0.16)',
  flowDot: '#FFC857',
  voltBg: '#7DE2D1',
  voltInk: '#06251F',
  voltGroundBg: 'rgba(125, 226, 209, 0.26)',
  voltGroundInk: '#A9EEE3',
  danger: '#FF7A6E',
  dangerSoft: 'rgba(255, 122, 110, 0.16)',
};

const SANS = '-apple-system, BlinkMacSystemFont, system-ui, "Segoe UI", sans-serif';
const MONO = 'ui-monospace, SFMono-Regular, Menlo, monospace';
const LABEL_FONT = `600 10.5px ${SANS}`;
const NODE_FONT = `700 9.5px ${MONO}`;
const LABEL_H = 16;
const NODE_H = 15;

function rgba(hex, alpha) {
  const value = parseInt(hex.slice(1), 16);
  return `rgba(${(value >> 16) & 255}, ${(value >> 8) & 255}, ${value & 255}, ${alpha})`;
}

function roundRectPath(ctx, x, y, w, h, r) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function line(ctx, x1, y1, x2, y2) {
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();
}

function arrow(ctx, x1, y1, x2, y2) {
  const angle = Math.atan2(y2 - y1, x2 - x1);
  const head = 3.3;
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(x2 - head * Math.cos(angle - 0.55), y2 - head * Math.sin(angle - 0.55));
  ctx.lineTo(x2, y2);
  ctx.lineTo(x2 - head * Math.cos(angle + 0.55), y2 - head * Math.sin(angle + 0.55));
  ctx.stroke();
}

function withEdge(ctx, component, draw) {
  const p = nodePoint(component.a);
  const q = nodePoint(component.b);
  ctx.save();
  ctx.translate((p.x + q.x) / 2, (p.y + q.y) / 2);
  ctx.rotate(Math.atan2(q.y - p.y, q.x - p.x));
  draw();
  ctx.restore();
}

function drawWire(ctx, component, color, width) {
  const p = nodePoint(component.a);
  const q = nodePoint(component.b);
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(p.x, p.y);
  ctx.lineTo(q.x, q.y);
  ctx.stroke();
}

function drawHalo(ctx, component, isWire) {
  withEdge(ctx, component, () => {
    const w = CELL - 2;
    const h = isWire ? 14 : 28;
    roundRectPath(ctx, -w / 2, -h / 2, w, h, 10);
    ctx.fillStyle = COLORS.accentSoft;
    ctx.fill();
    ctx.strokeStyle = COLORS.accent;
    ctx.lineWidth = 1.4;
    ctx.stroke();
  });
}

function drawGlow(ctx, component, reading) {
  if (!reading || !reading.lit) return;
  const info = LED_COLORS[reading.color] || LED_COLORS.red;
  const p = nodePoint(component.a);
  const q = nodePoint(component.b);
  const mx = (p.x + q.x) / 2;
  const my = (p.y + q.y) / 2;
  const strength = 0.2 + reading.brightness * 0.55;
  const radius = 23 + reading.brightness * 8;
  const gradient = ctx.createRadialGradient(mx, my, 2, mx, my, radius);
  gradient.addColorStop(0, rgba(info.hex, strength));
  gradient.addColorStop(0.55, rgba(info.hex, strength * 0.42));
  gradient.addColorStop(1, rgba(info.hex, 0));
  ctx.fillStyle = gradient;
  ctx.beginPath();
  ctx.arc(mx, my, radius, 0, TAU);
  ctx.fill();
}

function drawSymbol(ctx, component, reading) {
  const color = COLORS.wire;
  withEdge(ctx, component, () => {
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    if (component.type === 'resistor') {
      ctx.strokeStyle = color;
      ctx.lineWidth = 2;
      line(ctx, -HALF, 0, -11, 0);
      line(ctx, 11, 0, HALF, 0);
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.moveTo(-11, 0);
      ctx.lineTo(-8.6, -5.2);
      ctx.lineTo(-4.3, 5.2);
      ctx.lineTo(0, -5.2);
      ctx.lineTo(4.3, 5.2);
      ctx.lineTo(8.6, -5.2);
      ctx.lineTo(11, 0);
      ctx.stroke();
    } else if (component.type === 'battery') {
      ctx.strokeStyle = color;
      ctx.lineWidth = 2;
      line(ctx, -HALF, 0, -7, 0);
      line(ctx, 1, 0, HALF, 0);
      ctx.lineWidth = 2.8;
      line(ctx, -7, -10, -7, 10);
      ctx.lineWidth = 4.6;
      line(ctx, 1, -5.5, 1, 5.5);
      ctx.fillStyle = color;
      ctx.font = `700 9px ${SANS}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('+', -13.5, -8.5);
    } else if (component.type === 'led') {
      const lit = Boolean(reading && reading.lit);
      const info = LED_COLORS[(reading && reading.color) || component.color] || LED_COLORS.red;
      const ink = lit ? info.hex : color;
      ctx.strokeStyle = ink;
      ctx.fillStyle = ink;
      ctx.lineWidth = 2;
      line(ctx, -HALF, 0, -8, 0);
      line(ctx, 5, 0, HALF, 0);
      ctx.beginPath();
      ctx.moveTo(-8, -6.5);
      ctx.lineTo(-8, 6.5);
      ctx.lineTo(5, 0);
      ctx.closePath();
      ctx.fill();
      ctx.lineWidth = 2.6;
      line(ctx, 5, -7, 5, 7);
      ctx.lineWidth = 1.6;
      arrow(ctx, -1.5, -7.2, 3.8, -12.4);
      arrow(ctx, 3.5, -6.2, 8.8, -11.4);
    } else if (component.type === 'switch') {
      ctx.strokeStyle = color;
      ctx.fillStyle = color;
      ctx.lineWidth = 2;
      line(ctx, -HALF, 0, -8, 0);
      line(ctx, 8, 0, HALF, 0);
      ctx.beginPath();
      ctx.arc(-8, 0, 2.4, 0, TAU);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(8, 0, 2.4, 0, TAU);
      ctx.fill();
      ctx.lineWidth = 2.8;
      if (component.closed) line(ctx, -8, 0, 8, 0);
      else line(ctx, -8, 0, 4.5, -9.5);
    }
  });
}

function drawPill(ctx, text, x, y, w, h, { bg, fg, font, align = 'left' }) {
  roundRectPath(ctx, x, y, w, h, 5);
  ctx.fillStyle = bg;
  ctx.fill();
  ctx.font = font;
  ctx.fillStyle = fg;
  ctx.textBaseline = 'middle';
  ctx.textAlign = align;
  const textX = align === 'center' ? x + w / 2 : x + 5;
  ctx.fillText(text, textX, y + h / 2 + 0.5);
}

function overlaps(a, b, margin = 2) {
  return !(a.x + a.w + margin <= b.x || b.x + b.w + margin <= a.x || a.y + a.h + margin <= b.y || b.y + b.h + margin <= a.y);
}

function rectScore(rect, blockers, margin = 2) {
  let score = 0;
  if (rect.x < 3) score += (3 - rect.x) * 10;
  if (rect.y < 3) score += (3 - rect.y) * 10;
  if (rect.x + rect.w > VIEW - 3) score += (rect.x + rect.w - (VIEW - 3)) * 10;
  if (rect.y + rect.h > VIEW - 3) score += (rect.y + rect.h - (VIEW - 3)) * 10;
  for (const blocker of blockers) if (overlaps(rect, blocker, margin)) score += 100;
  return score;
}

function pickRect(candidates, blockers, margin = 2) {
  let best = candidates[0];
  let bestScore = rectScore(best, blockers, margin);
  for (let i = 1; i < candidates.length; i += 1) {
    const score = rectScore(candidates[i], blockers, margin);
    if (score < bestScore) {
      best = candidates[i];
      bestScore = score;
    }
    if (bestScore === 0) break;
  }
  return { rect: best, score: bestScore };
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function componentLabelCandidates(component, w, h) {
  const p = nodePoint(component.a);
  const q = nodePoint(component.b);
  const mx = (p.x + q.x) / 2;
  const my = (p.y + q.y) / 2;
  if (p.y === q.y) {
    const x = clamp(mx - w / 2, 4, VIEW - 4 - w);
    return [
      { x, y: p.y - 15 - h, w, h },
      { x, y: p.y + 15, w, h },
    ];
  }
  const y = clamp(my - h / 2, 4, VIEW - 4 - h);
  const right = { x: p.x + 15, y, w, h };
  const left = { x: p.x - 15 - w, y, w, h };
  const above = { x: clamp(p.x - w / 2, 4, VIEW - 4 - w), y: Math.min(p.y, q.y) - 15 - h, w, h };
  const below = { x: clamp(p.x - w / 2, 4, VIEW - 4 - w), y: Math.max(p.y, q.y) + 15, w, h };
  return p.x > VIEW * 0.62 ? [left, right, above, below] : [right, left, above, below];
}

function drawFlow(ctx, components, readings, { showFlow, animateFlow, time }) {
  if (!showFlow) return;
  for (const component of components) {
    const reading = readings[component.id];
    const current = reading ? reading.current : 0;
    const magnitude = Math.abs(current);
    if (!(magnitude > 1e-5)) continue;
    const p = nodePoint(component.a);
    const q = nodePoint(component.b);
    const dx = q.x - p.x;
    const dy = q.y - p.y;
    const direction = current > 0 ? 1 : -1;
    if (animateFlow) {
      const speed = Math.max(0.22, Math.min(1.15, 0.22 + 0.42 * Math.log10(1 + magnitude / 0.002)));
      const offset = ((component.a * 37 + component.b * 19) % 100) / 100;
      const phase = (time * speed + offset) % 1;
      ctx.save();
      ctx.fillStyle = COLORS.flowDot;
      ctx.shadowColor = 'rgba(255, 200, 87, 0.9)';
      ctx.shadowBlur = 6;
      for (let k = 0; k < 2; k += 1) {
        let t = (phase + k / 2) % 1;
        if (direction < 0) t = 1 - t;
        ctx.beginPath();
        ctx.arc(p.x + dx * t, p.y + dy * t, 2.2, 0, TAU);
        ctx.fill();
      }
      ctx.restore();
    } else {
      const mx = (p.x + q.x) / 2;
      const my = (p.y + q.y) / 2;
      const angle = Math.atan2(dy * direction, dx * direction);
      ctx.save();
      ctx.translate(mx, my);
      ctx.rotate(angle);
      ctx.fillStyle = COLORS.flowDot;
      ctx.beginPath();
      ctx.moveTo(4.4, 0);
      ctx.lineTo(-3.3, 3.3);
      ctx.lineTo(-3.3, -3.3);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
  }
}

/**
 * Draws one frame. `model` contains:
 *   circuit, sim, labels, selectedId, selectedNode, pendingNode, drag,
 *   occupied (Set of edge keys), showVoltages, showFlow, animateFlow,
 *   reduceMotion, time.
 */
export function renderBoard(canvas, model) {
  if (!canvas) return;
  const dpr = Math.min(3, window.devicePixelRatio || 1);
  const cssWidth = canvas.clientWidth || VIEW;
  const cssHeight = canvas.clientHeight || cssWidth;
  const pixelWidth = Math.round(cssWidth * dpr);
  const pixelHeight = Math.round(cssHeight * dpr);
  if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
    canvas.width = pixelWidth;
    canvas.height = pixelHeight;
  }
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.setTransform(pixelWidth / VIEW, 0, 0, pixelHeight / VIEW, 0, 0);
  ctx.clearRect(0, 0, VIEW, VIEW);

  const { circuit, sim, labels = {}, selectedId, selectedNode, pendingNode, drag, occupied, showVoltages, showFlow, animateFlow, time } = model;
  const components = circuit.components;
  const readings = sim && sim.ok ? sim.components : {};

  // Grid dots.
  ctx.fillStyle = COLORS.grid;
  for (let i = 0; i < NODE_COUNT; i += 1) {
    const p = nodePoint(i);
    ctx.beginPath();
    ctx.arc(p.x, p.y, 1.15, 0, TAU);
    ctx.fill();
  }

  // Wire lines first.
  for (const component of components) {
    if (component.type === 'wire' && component.id !== selectedId) drawWire(ctx, component, COLORS.wire, 3.2);
  }

  // Unselected parts, then the selected one on top.
  for (const pass of ['normal', 'selected']) {
    for (const component of components) {
      const isSelected = component.id === selectedId;
      if ((pass === 'selected') !== isSelected) continue;
      if (component.type === 'wire') {
        if (isSelected) {
          drawHalo(ctx, component, true);
          drawWire(ctx, component, COLORS.accent, 3.6);
        }
        continue;
      }
      if (isSelected) drawHalo(ctx, component, false);
      if (component.type === 'led') drawGlow(ctx, component, readings[component.id]);
      drawSymbol(ctx, component, readings[component.id]);
    }
  }

  // Junction dots where three or more edges meet.
  const degree = new Uint8Array(NODE_COUNT);
  for (const component of components) {
    degree[component.a] += 1;
    degree[component.b] += 1;
  }
  ctx.fillStyle = COLORS.wire;
  for (let i = 0; i < NODE_COUNT; i += 1) {
    if (degree[i] < 3) continue;
    const p = nodePoint(i);
    ctx.beginPath();
    ctx.arc(p.x, p.y, 3.3, 0, TAU);
    ctx.fill();
  }

  // Animated current dots (or static arrows when motion is reduced).
  drawFlow(ctx, components, readings, { showFlow, animateFlow, time });

  // Labels and voltage pills, with simple collision avoidance.
  const blockers = [];
  for (const component of components) {
    if (component.type === 'wire') continue;
    const p = nodePoint(component.a);
    const q = nodePoint(component.b);
    const mx = (p.x + q.x) / 2;
    const my = (p.y + q.y) / 2;
    if (p.y === q.y) blockers.push({ x: mx - 17, y: my - 13, w: 34, h: 26 });
    else blockers.push({ x: mx - 13, y: my - 17, w: 26, h: 34 });
  }

  ctx.font = LABEL_FONT;
  for (const pass of ['normal', 'selected']) {
    for (const component of components) {
      if (component.type === 'wire') continue;
      const isSelected = component.id === selectedId;
      if ((pass === 'selected') !== isSelected) continue;
      const text = labels[component.id];
      if (!text) continue;
      const width = Math.ceil(ctx.measureText(text).width) + 10;
      const { rect } = pickRect(componentLabelCandidates(component, width, LABEL_H), blockers, 2);
      drawPill(ctx, text, rect.x, rect.y, rect.w, rect.h, {
        bg: isSelected ? COLORS.accent : COLORS.labelBg,
        fg: isSelected ? COLORS.accentInk : COLORS.labelInk,
        font: LABEL_FONT,
      });
      blockers.push(rect);
    }
  }

  // Node voltage labels, one per supernode that contains a real part.
  if (sim && sim.ok) {
    const groups = new Map();
    for (let i = 0; i < NODE_COUNT; i += 1) {
      if (degree[i] === 0) continue;
      const s = sim.supernodeOf[i];
      if (!groups.has(s)) groups.set(s, []);
      groups.get(s).push(i);
    }
    const groundSuper = sim.supernodeOf[sim.groundNode];
    const probedSuper = selectedNode !== null && selectedNode >= 0 ? sim.supernodeOf[selectedNode] : -1;

    if (probedSuper >= 0) {
      const nodes = groups.get(probedSuper) || [];
      ctx.strokeStyle = COLORS.accent;
      ctx.lineWidth = 1.5;
      for (const node of nodes) {
        const p = nodePoint(node);
        ctx.beginPath();
        ctx.arc(p.x, p.y, 5.6, 0, TAU);
        ctx.stroke();
      }
    }

    if (showVoltages && sim.totals.batteryCount > 0) {
      const supernodes = [...groups.keys()].sort((a, b) => {
        if (a === groundSuper) return 1;
        if (b === groundSuper) return -1;
        return a - b;
      });
      ctx.font = NODE_FONT;
      for (const s of supernodes) {
        const hasPart = components.some((c) => c.type !== 'wire' && (sim.supernodeOf[c.a] === s || sim.supernodeOf[c.b] === s));
        if (!hasPart) continue;
        const nodes = groups.get(s);
        const voltage = sim.nodes[nodes[0]];
        const text = Math.abs(voltage) < 0.0005 ? '0 V' : formatSI(voltage, 'V', 3);
        const width = Math.ceil(ctx.measureText(text).width) + 10;
        const candidates = nodes
          .slice()
          .sort((a, b) => {
            const priority = (n) => {
              const nonWire = components.some((c) => c.type !== 'wire' && (c.a === n || c.b === n));
              const batteryTerminal = components.some((c) => c.type === 'battery' && ((s === groundSuper && c.b === n) || (s !== groundSuper && c.a === n)));
              return (batteryTerminal ? 0 : nonWire ? 1 : 2) * 100 + degree[n] * 10 + Math.floor(n / 9) + (n % 9) * 0.1;
            };
            return priority(a) - priority(b);
          });
        let placed = null;
        for (const node of candidates.slice(0, 12)) {
          const p = nodePoint(node);
          const opts = [
            { x: p.x + 8, y: p.y - 8 - NODE_H, w: width, h: NODE_H },
            { x: p.x + 8, y: p.y + 8, w: width, h: NODE_H },
            { x: p.x - 8 - width, y: p.y - 8 - NODE_H, w: width, h: NODE_H },
            { x: p.x - 8 - width, y: p.y + 8, w: width, h: NODE_H },
            { x: p.x - width / 2, y: p.y - 12 - NODE_H - 4, w: width, h: NODE_H },
            { x: p.x - width / 2, y: p.y + 12 + 4, w: width, h: NODE_H },
            { x: p.x + 12, y: p.y - NODE_H / 2, w: width, h: NODE_H },
            { x: p.x - 12 - width, y: p.y - NODE_H / 2, w: width, h: NODE_H },
          ];
          const picked = pickRect(opts, blockers, 2);
          if (picked.score === 0) {
            placed = picked.rect;
            break;
          }
        }
        if (!placed) continue;
        const isProbed = s === probedSuper;
        const isGround = s === groundSuper;
        drawPill(ctx, text, placed.x, placed.y, placed.w, placed.h, {
          bg: isProbed ? COLORS.accent : isGround ? COLORS.voltGroundBg : COLORS.voltBg,
          fg: isProbed ? COLORS.accentInk : isGround ? COLORS.voltGroundInk : COLORS.voltInk,
          font: NODE_FONT,
        });
        blockers.push(placed);
      }
    }
  }

  // Placement previews and pending start dot.
  const activeStart = drag ? drag.start : pendingNode;
  if (activeStart !== null && activeStart !== undefined) {
    const p = nodePoint(activeStart);
    ctx.beginPath();
    ctx.arc(p.x, p.y, 9.5, 0, TAU);
    ctx.fillStyle = COLORS.accentSoft;
    ctx.fill();
    ctx.strokeStyle = COLORS.accent;
    ctx.lineWidth = 2.2;
    ctx.stroke();
  }
  if (drag && drag.moved && drag.target >= 0 && drag.target !== drag.start) {
    const p = nodePoint(drag.start);
    const q = nodePoint(drag.target);
    const valid = adjacent(drag.start, drag.target) && !(occupied && occupied.has(edgeKey(drag.start, drag.target)));
    const color = valid ? COLORS.accent : COLORS.danger;
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = 2.6;
    ctx.setLineDash([4, 4]);
    line(ctx, p.x, p.y, q.x, q.y);
    ctx.restore();
    ctx.beginPath();
    ctx.arc(q.x, q.y, 8, 0, TAU);
    ctx.fillStyle = valid ? COLORS.accentSoft : COLORS.dangerSoft;
    ctx.fill();
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    ctx.stroke();
  }
}
