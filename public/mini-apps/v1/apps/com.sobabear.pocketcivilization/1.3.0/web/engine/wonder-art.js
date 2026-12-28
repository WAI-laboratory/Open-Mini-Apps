/**
 * World wonder pictures, drawn into the same 256-unit cell as building-art.js:
 * origin at the foot anchor, -y up, light from the left. No DOM access.
 */

const SAND = { hi: '#f3d79a', lit: '#e2bd74', mid: '#cfa45c', shade: '#a07a45', line: 'rgba(110,78,40,0.45)' };
const MARBLE = { hi: '#fbf6e8', lit: '#ece3cf', mid: '#d6cab2', shade: '#a79c8c', line: 'rgba(96,86,76,0.45)' };
const BRICK = { hi: '#efc290', lit: '#dba170', mid: '#c58658', shade: '#925c41', line: 'rgba(92,54,38,0.45)' };
const STONE = { hi: '#dcd6c6', lit: '#c3bba8', mid: '#a69d8b', shade: '#777166', line: 'rgba(60,56,50,0.5)' };
const INK = 'rgba(46,34,28,0.72)';

function poly(ctx, points, fill, stroke, width = 1.4) {
  ctx.beginPath();
  points.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  ctx.closePath();
  if (fill) { ctx.fillStyle = fill; ctx.fill(); }
  if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = width; ctx.stroke(); }
}

function seg(ctx, x1, y1, x2, y2, stroke, width = 1.4) {
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.strokeStyle = stroke;
  ctx.lineWidth = width;
  ctx.stroke();
}

function oval(ctx, x, y, rx, ry, fill) {
  ctx.beginPath();
  ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
  ctx.fillStyle = fill;
  ctx.fill();
}

/** Block with a lit front, a shaded right side and a bright top. */
function block(ctx, x, y, w, h, d, pal) {
  const dx = d * 0.6;
  const dy = d * 0.4;
  poly(ctx, [[x + w, y], [x + w + dx, y - dy], [x + w + dx, y - h - dy], [x + w, y - h]], pal.shade);
  poly(ctx, [[x, y], [x + w, y], [x + w, y - h], [x, y - h]], pal.lit, pal.line);
  poly(ctx, [[x, y - h], [x + w, y - h], [x + w + dx, y - h - dy], [x + dx, y - h - dy]], pal.hi, pal.line);
}

/** Dark arched opening standing on y. */
function arch(ctx, x, y, w, h, fill = INK) {
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(x, y - h + w / 2);
  ctx.arc(x + w / 2, y - h + w / 2, w / 2, Math.PI, 0);
  ctx.lineTo(x + w, y);
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
}

function leaves(ctx, x, y, size) {
  oval(ctx, x, y, size, size * 0.72, '#3f7a3c');
  oval(ctx, x - size * 0.3, y - size * 0.3, size * 0.62, size * 0.46, '#6fae50');
}

function pyramid(ctx, x, y, size) {
  const top = [x + size * 0.06, y - size * 1.12];
  const left = [x - size * 0.86, y - size * 0.06];
  const front = [x + size * 0.3, y + size * 0.06];
  const right = [x + size * 0.92, y - size * 0.18];
  const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
  poly(ctx, [left, front, top], SAND.lit, SAND.line);
  poly(ctx, [front, right, top], SAND.shade, SAND.line);
  for (let t = 0.12; t < 0.95; t += 0.12) {
    seg(ctx, ...mix(left, top, t), ...mix(front, top, t), SAND.line, 1.1);
    seg(ctx, ...mix(front, top, t), ...mix(right, top, t), 'rgba(70,48,26,0.35)', 1.1);
  }
  poly(ctx, [mix(left, top, 0.86), mix(front, top, 0.86), top], '#ffe9a8');
  poly(ctx, [mix(front, top, 0.86), mix(right, top, 0.86), top], '#d8a93e');
}

const DRAW = {
  pyramids(ctx) {
    oval(ctx, 4, 0, 112, 24, 'rgba(214,182,120,0.75)');
    pyramid(ctx, 46, -22, 78);
    pyramid(ctx, -14, 2, 112);
    pyramid(ctx, 78, 8, 34);
  },
  gardens(ctx) {
    oval(ctx, 4, 2, 104, 20, 'rgba(96,132,70,0.55)');
    const tiers = [[-88, 0, 150, 44, 46], [-62, -44, 104, 42, 36], [-36, -86, 60, 40, 26]];
    for (const [x, y, w, h, d] of tiers) {
      block(ctx, x, y, w, h, d, BRICK);
      const count = Math.floor(w / 26);
      const gap = w / count;
      for (let i = 0; i < count; i += 1) arch(ctx, x + gap * i + gap * 0.24, y - 2, gap * 0.52, h * 0.66);
      for (let i = 0; i <= count; i += 1) {
        const lx = x + gap * i;
        leaves(ctx, lx + 5, y - h - 5, 11);
        // Vines hang over the terrace edge.
        seg(ctx, lx + 4, y - h, lx + 2, y - h + 12 + (i % 3) * 6, '#4f8c41', 3.4);
      }
    }
    for (const [x, y] of [[-16, -140], [8, -146], [30, -138]]) {
      seg(ctx, x, y + 12, x, y - 6, '#7a5a38', 4);
      leaves(ctx, x, y - 14, 15);
    }
    poly(ctx, [[-6, -84], [4, -84], [6, -44], [-8, -44]], 'rgba(150,212,226,0.9)');
    poly(ctx, [[-8, -44], [6, -44], [9, 0], [-11, 0]], 'rgba(126,196,216,0.9)');
  },
  lighthouse(ctx) {
    oval(ctx, 2, 4, 84, 20, 'rgba(88,150,170,0.7)');
    for (const [x, y, r] of [[-52, 2, 18], [54, 0, 20], [-20, 9, 15], [26, 10, 16]]) oval(ctx, x, y, r, r * 0.6, '#837b70');
    block(ctx, -40, 0, 72, 74, 34, MARBLE);
    for (const y of [-18, -44]) for (const x of [-30, -8, 14]) arch(ctx, x, y, 10, 17);
    block(ctx, -26, -84, 48, 56, 22, MARBLE);
    for (const x of [-18, 2]) arch(ctx, x, -100, 10, 20);
    block(ctx, -14, -146, 28, 26, 12, MARBLE);
    const glow = ctx.createRadialGradient(4, -190, 4, 4, -190, 46);
    glow.addColorStop(0, 'rgba(255,224,130,0.95)');
    glow.addColorStop(1, 'rgba(255,190,80,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(-46, -238, 100, 96);
    for (const x of [-10, 4, 17]) seg(ctx, x, -174, x, -196, MARBLE.mid, 4);
    oval(ctx, 4, -184, 7, 10, '#ff9d3c');
    oval(ctx, 4, -182, 4, 6, '#fff0b0');
    poly(ctx, [[-18, -196], [26, -196], [4, -216]], '#c0603c', INK);
  },
  library(ctx) {
    oval(ctx, 6, 2, 112, 20, 'rgba(150,140,116,0.5)');
    block(ctx, -98, 0, 172, 9, 52, MARBLE);
    block(ctx, -90, -9, 158, 9, 46, MARBLE);
    block(ctx, -80, -18, 138, 74, 40, { ...MARBLE, lit: '#8d7f70' });
    for (let i = 0; i < 6; i += 1) {
      const x = -80 + i * 25.4;
      poly(ctx, [[x, -18], [x + 11, -18], [x + 10, -90], [x + 1, -90]], MARBLE.hi, MARBLE.line);
      seg(ctx, x + 7.5, -20, x + 7, -88, MARBLE.shade, 1.6);
    }
    arch(ctx, -17, -18, 13, 46, '#4a2f22');
    block(ctx, -88, -90, 154, 12, 44, MARBLE);
    poly(ctx, [[66, -102], [92, -120], [15, -158], [-11, -142]], '#a4523a');
    poly(ctx, [[-88, -102], [66, -102], [-11, -142]], MARBLE.lit, MARBLE.line);
    // An open scroll on the pediment.
    poly(ctx, [[-28, -108], [6, -108], [6, -120], [-28, -120]], '#fff3cf', INK);
    seg(ctx, -11, -108, -11, -120, INK, 1.4);
  },
  colosseum(ctx) {
    oval(ctx, 0, 0, 112, 26, 'rgba(176,150,108,0.6)');
    const tier = (y, rx, h, fill, openings) => {
      const ry = rx * 0.3;
      ctx.beginPath();
      ctx.ellipse(0, y, rx, ry, 0, 0, Math.PI);
      ctx.lineTo(-rx, y - h);
      ctx.ellipse(0, y - h, rx, ry, 0, Math.PI, 0, true);
      ctx.closePath();
      const g = ctx.createLinearGradient(-rx, 0, rx, 0);
      g.addColorStop(0, SAND.hi);
      g.addColorStop(0.45, fill);
      g.addColorStop(1, SAND.shade);
      ctx.fillStyle = g;
      ctx.fill();
      ctx.strokeStyle = SAND.line;
      ctx.lineWidth = 1.4;
      ctx.stroke();
      for (let i = 0; i < openings; i += 1) {
        const a = Math.PI * (1 - (i + 0.5) / openings);
        const w = 13 * Math.max(0.35, Math.sin(a));
        arch(ctx, Math.cos(a) * rx * 0.97 - w / 2, y + Math.sin(a) * ry - 4, w, h * 0.68);
      }
    };
    tier(-24, 104, 36, SAND.lit, 11);
    tier(-60, 102, 34, SAND.lit, 11);
    tier(-94, 100, 26, SAND.mid, 11);
    oval(ctx, 0, -120, 100, 30, SAND.hi);
    oval(ctx, 0, -118, 88, 24, '#8a6842');
    oval(ctx, 0, -113, 66, 16, '#b98f5c');
    oval(ctx, 0, -110, 46, 10, '#e9cf98');
  },
  greatWall(ctx) {
    poly(ctx, [[-118, 6], [-80, -34], [-30, -16], [24, -58], [78, -40], [126, -72], [132, 8]], '#6f9150');
    poly(ctx, [[-118, 10], [-60, -4], [0, 4], [60, -14], [132, 6], [120, 16], [-110, 16]], '#88a861');
    const path = [[-112, -8], [-62, -40], [-8, -26], [46, -74], [98, -58]];
    for (let i = 0; i < path.length - 1; i += 1) {
      const [x1, y1] = path[i];
      const [x2, y2] = path[i + 1];
      poly(ctx, [[x1, y1 + 14], [x2, y2 + 14], [x2, y2 - 24], [x1, y1 - 24]], i % 2 ? STONE.mid : STONE.lit, STONE.line);
      poly(ctx, [[x1, y1 - 24], [x2, y2 - 24], [x2 + 9, y2 - 31], [x1 + 9, y1 - 31]], STONE.hi, STONE.line);
      const steps = Math.round(Math.hypot(x2 - x1, y2 - y1) / 11);
      for (let k = 0; k < steps; k += 1) {
        const t = (k + 0.2) / steps;
        const mx = x1 + (x2 - x1) * t;
        const my = y1 + (y2 - y1) * t - 24;
        poly(ctx, [[mx, my], [mx + 6, my], [mx + 6, my - 8], [mx, my - 8]], STONE.lit, STONE.line, 1);
      }
    }
    for (const [x, y] of [[-78, -22], [30, -52]]) {
      block(ctx, x, y + 8, 38, 72, 22, STONE);
      arch(ctx, x + 13, y + 8, 12, 24);
      for (const wx of [6, 23]) arch(ctx, x + wx, y - 38, 8, 13);
      poly(ctx, [[x - 8, y - 64], [x + 46, y - 64], [x + 58, y - 74], [x + 42, y - 90], [x + 6, y - 90]], '#9c4a36', INK);
      seg(ctx, x + 6, y - 90, x + 42, y - 90, '#e0b45c', 3);
    }
  },
};

/**
 * Draws a wonder, or its lower part while it is being built.
 * Returns false for anything that is not a wonder.
 */
export function drawWonderArt(ctx, type, progress = 1) {
  if (!Object.hasOwn(DRAW, type)) return false;
  if (progress >= 1) {
    DRAW[type](ctx);
    return true;
  }
  const height = 24 + 200 * progress;
  ctx.save();
  ctx.beginPath();
  ctx.rect(-128, -height + 24, 256, height);
  ctx.clip();
  DRAW[type](ctx);
  ctx.restore();
  for (const x of [-92, -46, 0, 46, 92]) seg(ctx, x, 4, x, -height + 6, '#7a5532', 3);
  for (let y = -14; y > -height + 10; y -= 34) seg(ctx, -98, y, 98, y, '#94693f', 3);
  return true;
}
