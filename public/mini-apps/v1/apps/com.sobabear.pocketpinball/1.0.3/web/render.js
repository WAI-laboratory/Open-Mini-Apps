/**
 * Canvas 2D renderer for Pocket Pinball.
 *
 * The playfield is drawn in table units (400 x 720). A high-resolution static
 * layer (bed, art, walls, target bases) is rendered once per table into an
 * offscreen canvas; every frame only draws the moving and lit parts on top.
 * Particles, score labels and shake come from fixed pools, so normal play does
 * not allocate per frame.
 *
 * All visual identity is procedural: gradients, vector shapes and glow. There
 * are no image assets, remote fonts or third-party art.
 */

import { buildArt, drawArtHardware, drawArtHardwareLights, drawArtLights, drawArtUnder, drawPrintBackground, drawShotMarkers } from './art.js';

const WIDTH = 400;
const HEIGHT = 720;
const CACHE_SCALE = 2.4;
const TAU = Math.PI * 2;

const FONT = '"Avenir Next", "Helvetica Neue", "Segoe UI", system-ui, sans-serif';
const MONO = 'ui-monospace, "SF Mono", "Menlo", monospace';

const alphaCache = new Map();

export function rgba(hex, a) {
  if (!hex) return `rgba(255,255,255,${a})`;
  if (hex.startsWith('rgb')) return hex;
  const key = `${hex}:${a}`;
  const cached = alphaCache.get(key);
  if (cached) return cached;
  const value = hex.replace('#', '');
  const full = value.length === 3 ? value.split('').map((c) => c + c).join('') : value;
  const number = parseInt(full, 16);
  if (!Number.isFinite(number)) return hex;
  const r = (number >> 16) & 255;
  const g = (number >> 8) & 255;
  const b = number & 255;
  const result = `rgba(${r},${g},${b},${a})`;
  if (alphaCache.size < 600) alphaCache.set(key, result);
  return result;
}

export function formatNumber(value, locale = 'en') {
  const tag = String(locale || 'en').startsWith('ko') ? 'ko-KR' : 'en-US';
  return Math.round(value).toLocaleString(tag);
}

function roundedRect(ctx, x, y, w, h, r) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.arcTo(x + w, y, x + w, y + radius, radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.arcTo(x + w, y + h, x + w - radius, y + h, radius);
  ctx.lineTo(x + radius, y + h);
  ctx.arcTo(x, y + h, x, y + h - radius, radius);
  ctx.lineTo(x, y + radius);
  ctx.arcTo(x, y, x + radius, y, radius);
  ctx.closePath();
}

function paintGradient(ctx, x0, y0, x1, y1, stops) {
  const gradient = ctx.createLinearGradient(x0, y0, x1, y1);
  for (const [at, color] of stops) gradient.addColorStop(at, color);
  return gradient;
}

function seeded(seed) {
  let s = seed >>> 0;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return (s >>> 0) / 4294967296;
  };
}

function drawStarField(ctx, seed, count, x0, y0, x1, y1, colors) {
  const rng = seeded(seed);
  for (let i = 0; i < count; i += 1) {
    const x = x0 + rng() * (x1 - x0);
    const y = y0 + rng() * (y1 - y0);
    const r = 0.35 + rng() * 1.05;
    const color = colors[Math.floor(rng() * colors.length)];
    ctx.globalAlpha = 0.16 + rng() * 0.62;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, TAU);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

function drawPath(ctx, points) {
  if (!points || points.length < 2) return;
  ctx.beginPath();
  ctx.moveTo(points[0].x, points[0].y);
  for (let i = 1; i < points.length; i += 1) ctx.lineTo(points[i].x, points[i].y);
}

// MARK: - Backgrounds

function drawSynthwave(ctx, table) {
  const theme = table.theme;
  ctx.fillStyle = paintGradient(ctx, 0, 0, 0, HEIGHT, [
    [0, '#05030d'],
    [0.38, theme.bg2],
    [0.72, '#0b0823'],
    [1, '#05040d'],
  ]);
  ctx.fillRect(0, 0, WIDTH, HEIGHT);

  let glow = ctx.createRadialGradient(200, 236, 8, 200, 236, 230);
  glow.addColorStop(0, rgba(theme.secondary, 0.34));
  glow.addColorStop(0.5, rgba(theme.secondary, 0.1));
  glow.addColorStop(1, rgba(theme.secondary, 0));
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, WIDTH, 520);

  drawStarField(ctx, 177, 92, 10, 30, 390, 420, ['#ffffff', theme.primary, '#c4b5fd']);

  // Synthwave sun.
  const sun = ctx.createRadialGradient(200, 270, 6, 200, 270, 145);
  sun.addColorStop(0, rgba('#ffe36d', 0.32));
  sun.addColorStop(0.55, rgba(theme.sun, 0.16));
  sun.addColorStop(1, rgba(theme.sun, 0));
  ctx.fillStyle = sun;
  ctx.fillRect(40, 90, 320, 380);
  ctx.save();
  ctx.beginPath();
  ctx.arc(200, 254, 92, 0, TAU);
  ctx.clip();
  ctx.fillStyle = paintGradient(ctx, 0, 162, 0, 346, [
    [0, '#fff7b0'],
    [0.44, '#ffcf62'],
    [0.72, '#ff6f9d'],
    [1, '#c62bd6'],
  ]);
  ctx.globalAlpha = 0.82;
  ctx.fillRect(100, 150, 200, 210);
  ctx.globalAlpha = 0.9;
  ctx.fillStyle = '#0a0619';
  for (let i = 0; i < 7; i += 1) {
    const y = 286 + i * 10;
    const h = 2 + i * 0.8;
    ctx.fillRect(100, y, 200, h);
  }
  ctx.globalAlpha = 1;
  ctx.restore();
  ctx.strokeStyle = rgba(theme.secondary, 0.6);
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.arc(200, 254, 92, 0, TAU);
  ctx.stroke();

  // Distant horizon.
  ctx.strokeStyle = rgba(theme.primary, 0.24);
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(0, 500);
  ctx.lineTo(WIDTH, 500);
  ctx.stroke();
  ctx.fillStyle = rgba(theme.primary, 0.06);
  ctx.fillRect(0, 500, WIDTH, 220);

  // Perspective floor grid, deliberately faint so the ball stays dominant.
  ctx.save();
  ctx.strokeStyle = rgba(theme.primary, 0.1);
  ctx.lineWidth = 0.7;
  const horizon = 496;
  for (let i = -10; i <= 10; i += 1) {
    ctx.beginPath();
    ctx.moveTo(200 + i * 9, horizon);
    ctx.lineTo(200 + i * 78, HEIGHT);
    ctx.stroke();
  }
  for (let i = 1; i < 15; i += 1) {
    const t = i / 15;
    const y = horizon + Math.pow(t, 1.9) * 230;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(WIDTH, y);
    ctx.stroke();
  }
  ctx.restore();

  // Skyline silhouettes at the edges, under the machine's lower hardware.
  const rng = seeded(29);
  ctx.fillStyle = '#060411';
  for (let side = 0; side < 2; side += 1) {
    let x = side === 0 ? 0 : 330;
    while (x < (side === 0 ? 90 : 400)) {
      const w = 8 + rng() * 16;
      const h = 22 + rng() * 60;
      ctx.fillRect(x, 604 - h, w, h + 120);
      for (let wy = 604 - h + 8; wy < 600; wy += 12) {
        for (let wx = x + 4; wx < x + w - 3; wx += 8) {
          if (rng() > 0.55) {
            ctx.fillStyle = rgba(rng() > 0.5 ? theme.primary : theme.secondary, 0.26);
            ctx.fillRect(wx, wy, 2, 3);
            ctx.fillStyle = '#060411';
          }
        }
      }
      x += w + 2 + rng() * 5;
    }
  }

  // A pair of neon rings behind the upper playfield.
  ctx.save();
  ctx.strokeStyle = rgba(theme.primary, 0.11);
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.arc(200, 310, 142, 0, TAU);
  ctx.stroke();
  ctx.strokeStyle = rgba(theme.secondary, 0.08);
  ctx.beginPath();
  ctx.arc(200, 310, 172, 0, TAU);
  ctx.stroke();
  ctx.restore();
}

function drawSpace(ctx, table) {
  const theme = table.theme;
  ctx.fillStyle = paintGradient(ctx, 0, 0, 0, HEIGHT, [
    [0, '#01030a'],
    [0.4, '#061528'],
    [0.72, '#07182c'],
    [1, '#01040c'],
  ]);
  ctx.fillRect(0, 0, WIDTH, HEIGHT);

  let nebula = ctx.createRadialGradient(92, 238, 8, 92, 238, 250);
  nebula.addColorStop(0, rgba(theme.secondary, 0.18));
  nebula.addColorStop(0.55, rgba(theme.secondary, 0.06));
  nebula.addColorStop(1, rgba(theme.secondary, 0));
  ctx.fillStyle = nebula;
  ctx.fillRect(0, 0, WIDTH, 540);

  nebula = ctx.createRadialGradient(322, 440, 8, 322, 440, 200);
  nebula.addColorStop(0, rgba(theme.primary, 0.14));
  nebula.addColorStop(1, rgba(theme.primary, 0));
  ctx.fillStyle = nebula;
  ctx.fillRect(130, 250, 270, 380);

  drawStarField(ctx, 51, 150, 6, 24, 394, 560, ['#ffffff', '#bfe9ff', '#cfc2ff']);

  // Planet with a ring.
  const px = 300;
  const py = 216;
  const pr = 68;
  ctx.save();
  ctx.translate(px, py);
  ctx.rotate(-0.28);
  ctx.strokeStyle = rgba(theme.primary, 0.35);
  ctx.lineWidth = 7;
  ctx.beginPath();
  ctx.ellipse(0, 0, pr + 37, 16, 0, 0, TAU);
  ctx.stroke();
  ctx.strokeStyle = rgba(theme.accent, 0.2);
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.ellipse(0, 0, pr + 47, 21, 0, 0, TAU);
  ctx.stroke();
  ctx.restore();

  const planet = ctx.createRadialGradient(px - 26, py - 30, 4, px, py, pr + 8);
  planet.addColorStop(0, '#8ec9e8');
  planet.addColorStop(0.42, '#3c6c9f');
  planet.addColorStop(0.76, '#182b54');
  planet.addColorStop(1, '#070c20');
  ctx.fillStyle = planet;
  ctx.beginPath();
  ctx.arc(px, py, pr, 0, TAU);
  ctx.fill();
  ctx.strokeStyle = rgba(theme.primary, 0.25);
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.arc(px, py, pr, 0, TAU);
  ctx.stroke();

  ctx.save();
  ctx.translate(px, py);
  ctx.rotate(-0.28);
  ctx.strokeStyle = rgba(theme.primary, 0.42);
  ctx.lineWidth = 4.5;
  ctx.beginPath();
  ctx.ellipse(0, 0, pr + 37, 16, 0, Math.PI, TAU);
  ctx.stroke();
  ctx.strokeStyle = rgba(theme.accent, 0.28);
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.ellipse(0, 0, pr + 47, 21, 0, Math.PI, TAU);
  ctx.stroke();
  ctx.restore();

  // Moon.
  ctx.fillStyle = '#b9c9d8';
  ctx.globalAlpha = 0.5;
  ctx.beginPath();
  ctx.arc(74, 154, 17, 0, TAU);
  ctx.fill();
  ctx.globalAlpha = 0.2;
  ctx.fillStyle = '#6d7f93';
  ctx.beginPath();
  ctx.arc(68, 160, 5, 0, TAU);
  ctx.arc(80, 148, 3, 0, TAU);
  ctx.fill();
  ctx.globalAlpha = 1;

  // Orbital guide arcs behind the playfield.
  ctx.save();
  ctx.strokeStyle = rgba(theme.primary, 0.1);
  ctx.lineWidth = 1;
  for (let i = 0; i < 3; i += 1) {
    ctx.beginPath();
    ctx.ellipse(214, 350, 150 - i * 22, 92 - i * 12, -0.35, 0, TAU);
    ctx.stroke();
  }
  ctx.restore();

  // Constellation traces.
  ctx.strokeStyle = rgba(theme.accent, 0.18);
  ctx.lineWidth = 0.8;
  const links = [
    [24, 300, 58, 278],
    [58, 278, 84, 306],
    [84, 306, 64, 340],
    [330, 500, 360, 476],
    [360, 476, 386, 510],
  ];
  for (const [x1, y1, x2, y2] of links) {
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
  }
}

function drawCity(ctx, table) {
  const theme = table.theme;
  ctx.fillStyle = paintGradient(ctx, 0, 0, 0, HEIGHT, [
    [0, '#020a0b'],
    [0.36, '#061e25'],
    [0.7, '#08212a'],
    [1, '#02090c'],
  ]);
  ctx.fillRect(0, 0, WIDTH, HEIGHT);

  let haze = ctx.createRadialGradient(200, 188, 12, 200, 188, 240);
  haze.addColorStop(0, rgba(theme.primary, 0.18));
  haze.addColorStop(1, rgba(theme.primary, 0));
  ctx.fillStyle = haze;
  ctx.fillRect(0, 0, WIDTH, 460);

  drawStarField(ctx, 88, 54, 12, 26, 388, 300, ['#d8fffa', theme.primary, '#ffd08a']);

  // Skyline blocks around the sides, kept dark so the ball reads.
  const rng = seeded(402);
  ctx.save();
  for (let side = 0; side < 2; side += 1) {
    let x = side === 0 ? 0 : 312;
    const limit = side === 0 ? 106 : 400;
    while (x < limit) {
      const w = 12 + rng() * 24;
      const h = 42 + rng() * 120;
      const top = 590 - h;
      ctx.fillStyle = '#03090d';
      ctx.fillRect(x, top, w, h + 160);
      ctx.strokeStyle = rgba(theme.primary, 0.12);
      ctx.lineWidth = 0.8;
      ctx.beginPath();
      ctx.moveTo(x + 1, top);
      ctx.lineTo(x + 1, 600);
      ctx.stroke();
      for (let wy = top + 10; wy < 588; wy += 11) {
        for (let wx = x + 4; wx < x + w - 4; wx += 7) {
          if (rng() > 0.48) {
            ctx.fillStyle = rgba(rng() > 0.65 ? theme.secondary : theme.primary, 0.18 + rng() * 0.3);
            ctx.fillRect(wx, wy, 2, 2);
          }
        }
      }
      x += w + 3 + rng() * 8;
    }
  }
  ctx.restore();

  // Highway ribbons.
  ctx.save();
  const highways = [
    [
      [8, 690],
      [42, 600],
      [58, 510],
      [86, 420],
    ],
    [
      [392, 690],
      [358, 600],
      [346, 510],
      [326, 430],
    ],
  ];
  for (const [index, points] of highways.entries()) {
    ctx.beginPath();
    ctx.moveTo(points[0][0], points[0][1]);
    for (let i = 1; i < points.length; i += 1) {
      const prev = points[i - 1];
      const curr = points[i];
      ctx.quadraticCurveTo(prev[0], prev[1] - 30, curr[0], curr[1]);
    }
    ctx.strokeStyle = rgba(index === 0 ? theme.primary : theme.secondary, 0.16);
    ctx.lineWidth = 10;
    ctx.stroke();
    ctx.strokeStyle = rgba(index === 0 ? theme.primary : theme.secondary, 0.5);
    ctx.lineWidth = 0.8;
    ctx.setLineDash([4, 7]);
    ctx.stroke();
    ctx.setLineDash([]);
  }
  ctx.restore();

  // Circuit traces in the upper corners.
  ctx.save();
  ctx.strokeStyle = rgba(theme.primary, 0.22);
  ctx.lineWidth = 1;
  const traces = [
    [22, 200, 62, 200, 62, 244, 104, 244],
    [378, 214, 338, 214, 338, 258, 318, 258],
    [20, 120, 54, 120, 54, 92],
    [380, 130, 350, 130, 350, 100],
  ];
  for (const trace of traces) {
    ctx.beginPath();
    ctx.moveTo(trace[0], trace[1]);
    for (let i = 2; i < trace.length; i += 2) ctx.lineTo(trace[i], trace[i + 1]);
    ctx.stroke();
    ctx.fillStyle = theme.primary;
    ctx.globalAlpha = 0.45;
    ctx.beginPath();
    ctx.arc(trace[trace.length - 2], trace[trace.length - 1], 1.8, 0, TAU);
    ctx.fill();
    ctx.globalAlpha = 1;
  }
  ctx.restore();

  ctx.strokeStyle = rgba(theme.secondary, 0.1);
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.arc(200, 390, 160, 0, TAU);
  ctx.stroke();
}

function drawTemple(ctx, table) {
  const theme = table.theme;
  ctx.fillStyle = paintGradient(ctx, 0, 0, 0, HEIGHT, [
    [0, '#0b0602'],
    [0.36, '#1e1205'],
    [0.7, '#231605'],
    [1, '#0a0602'],
  ]);
  ctx.fillRect(0, 0, WIDTH, HEIGHT);

  let glow = ctx.createRadialGradient(200, 208, 10, 200, 208, 230);
  glow.addColorStop(0, rgba(theme.primary, 0.26));
  glow.addColorStop(0.55, rgba(theme.secondary, 0.09));
  glow.addColorStop(1, rgba(theme.secondary, 0));
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, WIDTH, 480);

  drawStarField(ctx, 303, 42, 20, 26, 380, 320, ['#ffe9b0', '#ffd36b', '#ffb469']);

  // Sun disc.
  ctx.save();
  ctx.beginPath();
  ctx.arc(200, 212, 72, 0, TAU);
  ctx.clip();
  ctx.fillStyle = paintGradient(ctx, 0, 140, 0, 284, [
    [0, '#fff3c2'],
    [0.55, '#ffd36b'],
    [1, '#d88423'],
  ]);
  ctx.globalAlpha = 0.72;
  ctx.fillRect(124, 136, 152, 152);
  ctx.globalAlpha = 0.6;
  ctx.strokeStyle = '#3a2506';
  ctx.lineWidth = 1.6;
  for (let i = 0; i < 9; i += 1) {
    ctx.beginPath();
    ctx.moveTo(130, 176 + i * 12);
    ctx.lineTo(272, 176 + i * 12);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
  ctx.restore();
  ctx.strokeStyle = rgba(theme.primary, 0.5);
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.arc(200, 212, 72, 0, TAU);
  ctx.stroke();
  ctx.strokeStyle = rgba(theme.primary, 0.16);
  for (let i = 0; i < 3; i += 1) {
    ctx.beginPath();
    ctx.arc(200, 212, 84 + i * 14, 0, TAU);
    ctx.stroke();
  }

  // Temple pillars.
  for (const x of [32, 344]) {
    ctx.fillStyle = paintGradient(ctx, x, 0, x + 24, 0, [
      [0, '#2d1e0c'],
      [0.4, '#4a3215'],
      [0.7, '#2b1c0a'],
      [1, '#170e04'],
    ]);
    ctx.fillRect(x, 234, 24, 410);
    ctx.strokeStyle = rgba(theme.primary, 0.22);
    ctx.lineWidth = 0.8;
    for (let y = 254; y < 640; y += 34) {
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + 24, y);
      ctx.stroke();
    }
    ctx.strokeStyle = rgba(theme.primary, 0.3);
    ctx.strokeRect(x + 0.5, 234.5, 23, 409);
    // Capital and base.
    ctx.fillStyle = '#3b2811';
    ctx.fillRect(x - 4, 224, 32, 12);
    ctx.fillRect(x - 5, 640, 34, 10);
  }

  // Arch over the playfield.
  ctx.save();
  ctx.strokeStyle = rgba(theme.primary, 0.2);
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(56, 330);
  ctx.quadraticCurveTo(200, 150, 344, 330);
  ctx.stroke();
  ctx.strokeStyle = rgba(theme.primary, 0.08);
  ctx.lineWidth = 14;
  ctx.stroke();
  ctx.restore();

  // Glyph mandala behind the trap.
  ctx.save();
  ctx.translate(200, 416);
  ctx.strokeStyle = rgba(theme.primary, 0.13);
  ctx.lineWidth = 0.8;
  for (let ring = 0; ring < 3; ring += 1) {
    const radius = 106 + ring * 22;
    ctx.beginPath();
    ctx.arc(0, 0, radius, 0, TAU);
    ctx.stroke();
    const ticks = 24 + ring * 12;
    for (let i = 0; i < ticks; i += 1) {
      const angle = (i / ticks) * TAU;
      const inner = radius - (i % 4 === 0 ? 7 : 3);
      ctx.beginPath();
      ctx.moveTo(Math.cos(angle) * inner, Math.sin(angle) * inner);
      ctx.lineTo(Math.cos(angle) * radius, Math.sin(angle) * radius);
      ctx.stroke();
    }
  }
  ctx.restore();

  // Sand floor.
  ctx.fillStyle = rgba(theme.primary, 0.045);
  ctx.beginPath();
  ctx.moveTo(0, 610);
  ctx.lineTo(WIDTH, 610);
  ctx.lineTo(WIDTH, HEIGHT);
  ctx.lineTo(0, HEIGHT);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = rgba(theme.primary, 0.12);
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(0, 610);
  ctx.lineTo(WIDTH, 610);
  ctx.stroke();
}

function drawBackground(ctx, table, art) {
  if (table.decor === 'print') {
    drawPrintBackground(ctx, table, art);
    return;
  }
  if (table.decor === 'space') drawSpace(ctx, table);
  else if (table.decor === 'city') drawCity(ctx, table);
  else if (table.decor === 'temple') drawTemple(ctx, table);
  else drawSynthwave(ctx, table);

  // Fine scanlines and a subtle inner vignette keep the playfield tactile.
  ctx.save();
  ctx.globalAlpha = 0.035;
  ctx.fillStyle = '#000000';
  for (let y = 0; y < HEIGHT; y += 4) ctx.fillRect(0, y, WIDTH, 1);
  ctx.restore();

  const vignette = ctx.createRadialGradient(200, 340, 120, 200, 360, 430);
  vignette.addColorStop(0, 'rgba(0,0,0,0)');
  vignette.addColorStop(0.75, 'rgba(0,0,0,0.24)');
  vignette.addColorStop(1, 'rgba(0,0,0,0.62)');
  ctx.fillStyle = vignette;
  ctx.fillRect(0, 0, WIDTH, HEIGHT);
}

// MARK: - Static machine

function drawNeonLine(ctx, points, color, core, width = 2.2) {
  drawPath(ctx, points);
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = rgba(color, 0.12);
  ctx.lineWidth = width + 7;
  ctx.stroke();
  ctx.strokeStyle = rgba(color, 0.36);
  ctx.lineWidth = width + 2.4;
  ctx.stroke();
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.stroke();
  ctx.strokeStyle = core || 'rgba(255,255,255,0.82)';
  ctx.lineWidth = Math.max(0.7, width * 0.32);
  ctx.stroke();
  ctx.restore();
}

function drawSlingshot(ctx, table, sling) {
  const theme = table.theme;
  const [a, b, c] = sling.points;
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(a.x, a.y);
  ctx.lineTo(b.x, b.y);
  ctx.lineTo(c.x, c.y);
  ctx.closePath();
  ctx.fillStyle = paintGradient(ctx, a.x, a.y, b.x, b.y, [
    [0, '#111528'],
    [0.55, '#1c2236'],
    [1, '#0a0c18'],
  ]);
  ctx.fill();
  ctx.strokeStyle = rgba(theme.sling, 0.42);
  ctx.lineWidth = 1.2;
  ctx.stroke();
  // Live rubber face.
  ctx.beginPath();
  ctx.moveTo(a.x, a.y);
  ctx.lineTo(b.x, b.y);
  ctx.strokeStyle = rgba(theme.sling, 0.2);
  ctx.lineWidth = 9;
  ctx.stroke();
  ctx.strokeStyle = theme.sling;
  ctx.lineWidth = 2.4;
  ctx.stroke();
  ctx.strokeStyle = 'rgba(255,255,255,0.85)';
  ctx.lineWidth = 0.8;
  ctx.stroke();
  // Small anchor studs.
  for (const point of [a, b, c]) {
    ctx.fillStyle = '#28303f';
    ctx.beginPath();
    ctx.arc(point.x, point.y, 2.7, 0, TAU);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.35)';
    ctx.lineWidth = 0.6;
    ctx.stroke();
  }
  // Inner chevrons, pointing toward the live face.
  const mid = { x: (a.x + c.x) / 2, y: (a.y + c.y) / 2 };
  const angle = Math.atan2(b.y - mid.y, b.x - mid.x);
  for (let i = 0; i < 2; i += 1) {
    const x = mid.x + Math.cos(angle) * (8 + i * 7);
    const y = mid.y + Math.sin(angle) * (8 + i * 7);
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    ctx.strokeStyle = rgba(theme.sling, 0.35);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(-2, -3);
    ctx.lineTo(2, 0);
    ctx.lineTo(-2, 3);
    ctx.stroke();
    ctx.restore();
  }
  ctx.restore();
}

function drawBumperBase(ctx, table, bumper) {
  const color = [table.theme.bumperA, table.theme.bumperB, table.theme.bumperC][bumper.index % 3];
  ctx.save();
  ctx.translate(bumper.x, bumper.y);
  // Outer bezel.
  const bezel = ctx.createRadialGradient(-5, -6, 2, 0, 0, bumper.r + 5);
  bezel.addColorStop(0, '#4b566b');
  bezel.addColorStop(0.55, '#1e2637');
  bezel.addColorStop(1, '#080c15');
  ctx.fillStyle = bezel;
  ctx.beginPath();
  ctx.arc(0, 0, bumper.r + 4.5, 0, TAU);
  ctx.fill();
  ctx.strokeStyle = rgba(color, 0.55);
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.fillStyle = '#070a12';
  ctx.beginPath();
  ctx.arc(0, 0, bumper.r - 1.5, 0, TAU);
  ctx.fill();
  ctx.fillStyle = paintGradient(ctx, -bumper.r, -bumper.r, bumper.r, bumper.r, [
    [0, rgba(color, 0.68)],
    [0.5, rgba(color, 0.22)],
    [1, 'rgba(5,7,14,0.85)'],
  ]);
  ctx.beginPath();
  ctx.arc(0, 0, bumper.r - 4, 0, TAU);
  ctx.fill();
  ctx.strokeStyle = rgba(color, 0.9);
  ctx.lineWidth = 1.2;
  ctx.stroke();

  ctx.strokeStyle = rgba('#ffffff', 0.5);
  ctx.lineWidth = 0.7;
  ctx.beginPath();
  ctx.arc(0, 0, bumper.r - 8, Math.PI * 1.05, Math.PI * 1.7);
  ctx.stroke();

  const cap = ctx.createRadialGradient(-2.5, -3, 0.5, 0, 0, 7);
  cap.addColorStop(0, '#ffffff');
  cap.addColorStop(0.35, color);
  cap.addColorStop(1, rgba(color, 0.35));
  ctx.fillStyle = cap;
  ctx.beginPath();
  ctx.arc(0, 0, 7, 0, TAU);
  ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.7)';
  ctx.beginPath();
  ctx.arc(-2, -2, 2.2, 0, TAU);
  ctx.fill();
  ctx.font = `700 7px ${FONT}`;
  ctx.fillStyle = 'rgba(255,255,255,0.72)';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(bumper.label || '', 0, bumper.r - 9);
  ctx.restore();
}

function drawStandupBase(ctx, table, target) {
  const theme = table.theme;
  ctx.save();
  ctx.translate(target.x, target.y);
  const r = target.r || 10;
  ctx.fillStyle = '#0a0d16';
  ctx.beginPath();
  ctx.arc(0, 0, r + 2, 0, TAU);
  ctx.fill();
  ctx.strokeStyle = rgba(theme.target, 0.4);
  ctx.lineWidth = 1;
  ctx.stroke();
  const face = ctx.createRadialGradient(-2.5, -3, 0.5, 0, 0, r);
  face.addColorStop(0, '#3b4557');
  face.addColorStop(0.6, '#1b2231');
  face.addColorStop(1, '#080c13');
  ctx.fillStyle = face;
  ctx.beginPath();
  ctx.arc(0, 0, r - 1, 0, TAU);
  ctx.fill();
  ctx.font = `700 ${Math.round(r * 0.9)}px ${FONT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = rgba(theme.target, 0.8);
  ctx.fillText(target.label || '', 0, 0.5);
  ctx.restore();
}

function drawDropRecess(ctx, table, target) {
  ctx.save();
  ctx.translate(target.x, target.y);
  ctx.fillStyle = 'rgba(0,0,0,0.5)';
  roundedRect(ctx, -11, -4.5, 22, 9, 3);
  ctx.fill();
  ctx.strokeStyle = rgba(table.theme.drop, 0.18);
  ctx.lineWidth = 0.6;
  ctx.stroke();
  ctx.restore();
}

function drawSaucerBase(ctx, table, saucer) {
  const theme = table.theme;
  ctx.save();
  ctx.translate(saucer.x, saucer.y);
  const glow = ctx.createRadialGradient(0, 0, 2, 0, 0, saucer.r * 2.6);
  glow.addColorStop(0, rgba(saucer.kind === 'trap' ? theme.primary : theme.secondary, 0.22));
  glow.addColorStop(0.5, rgba(theme.secondary, 0.08));
  glow.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(-saucer.r * 3, -saucer.r * 3, saucer.r * 6, saucer.r * 6);
  ctx.fillStyle = '#020309';
  ctx.beginPath();
  ctx.arc(0, 0, saucer.r + 2, 0, TAU);
  ctx.fill();
  ctx.strokeStyle = rgba(saucer.kind === 'trap' ? theme.primary : theme.secondary, 0.7);
  ctx.lineWidth = 1.4;
  ctx.stroke();
  ctx.strokeStyle = rgba(theme.ink, 0.2);
  ctx.lineWidth = 0.7;
  ctx.beginPath();
  ctx.arc(0, 0, saucer.r + 7, 0, TAU);
  ctx.stroke();
  ctx.restore();
}

function drawSpinnerBase(ctx, table, spinner) {
  const theme = table.theme;
  ctx.save();
  ctx.translate(spinner.x, spinner.y);
  ctx.strokeStyle = 'rgba(255,255,255,0.18)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(0, -spinner.h / 2 - 4);
  ctx.lineTo(0, spinner.h / 2 + 4);
  ctx.stroke();
  ctx.fillStyle = theme.accent;
  ctx.globalAlpha = 0.7;
  ctx.beginPath();
  ctx.arc(0, -spinner.h / 2 - 5, 1.8, 0, TAU);
  ctx.arc(0, spinner.h / 2 + 5, 1.8, 0, TAU);
  ctx.fill();
  ctx.globalAlpha = 1;
  ctx.font = `600 5.5px ${FONT}`;
  ctx.fillStyle = rgba(theme.accent, 0.65);
  ctx.textAlign = 'center';
  ctx.fillText(spinner.label || 'SPIN', 0, -spinner.h / 2 - 8);
  ctx.restore();
}

function drawTopLaneBase(ctx, table, lane) {
  const theme = table.theme;
  ctx.save();
  ctx.translate(lane.x, lane.y);
  ctx.fillStyle = 'rgba(3,5,11,0.72)';
  ctx.beginPath();
  ctx.arc(0, 0, 15, 0, TAU);
  ctx.fill();
  ctx.strokeStyle = rgba(theme.primary, 0.32);
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.strokeStyle = rgba(theme.primary, 0.12);
  ctx.beginPath();
  ctx.arc(0, 0, 11, 0, TAU);
  ctx.stroke();
  ctx.font = `700 10px ${FONT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = rgba(theme.ink, 0.62);
  ctx.fillText(lane.letter, 0, 0.5);
  ctx.restore();
}

function drawInlaneMarker(ctx, table, x, side) {
  const theme = table.theme;
  ctx.save();
  ctx.translate(x, 606);
  ctx.globalAlpha = 0.5;
  ctx.strokeStyle = theme.primary;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.arc(0, 0, 12, 0, TAU);
  ctx.stroke();
  ctx.beginPath();
  const direction = side === 'left' ? 1 : -1;
  ctx.moveTo(-4 * direction, -4);
  ctx.lineTo(0, 0);
  ctx.lineTo(-4 * direction, 4);
  ctx.stroke();
  ctx.font = `600 5px ${FONT}`;
  ctx.fillStyle = theme.primary;
  ctx.textAlign = 'center';
  ctx.fillText('MULT', 0, 20);
  ctx.restore();
}

function drawStaticTable(ctx, table, art) {
  drawBackground(ctx, table, art);

  // Playfield inner border.
  ctx.save();
  ctx.strokeStyle = rgba(table.theme.primary, 0.08);
  ctx.lineWidth = 1;
  ctx.strokeRect(15, 15, WIDTH - 30, HEIGHT - 30);
  ctx.restore();

  drawArtUnder(ctx, table, art);

  // Cabinet rails.
  drawNeonLine(ctx, table.visual.outer, table.theme.primary, 'rgba(255,255,255,0.86)', 2.3);
  drawNeonLine(ctx, table.visual.divider, table.theme.secondary, 'rgba(255,255,255,0.7)', 1.8);
  drawNeonLine(ctx, table.visual.leftFunnel, rgba(table.theme.primary, 0.75), 'rgba(255,255,255,0.55)', 1.5);
  drawNeonLine(ctx, table.visual.rightFunnel, rgba(table.theme.secondary, 0.75), 'rgba(255,255,255,0.55)', 1.5);

  // Shooter-lane gate.
  ctx.save();
  ctx.strokeStyle = 'rgba(200,215,235,0.32)';
  ctx.lineWidth = 2;
  ctx.setLineDash([5, 4]);
  ctx.beginPath();
  ctx.moveTo(table.visual.gate[0].x, table.visual.gate[0].y);
  ctx.lineTo(table.visual.gate[1].x, table.visual.gate[1].y);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.restore();

  // Top lane dividers.
  for (const divider of table.visual.topDividers) {
    ctx.save();
    ctx.strokeStyle = 'rgba(255,255,255,0.22)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(divider.x, divider.y1);
    ctx.lineTo(divider.x, divider.y2);
    ctx.stroke();
    ctx.restore();
  }

  for (const sling of table.visual.slings) drawSlingshot(ctx, table, sling);
  for (const bumper of table.visual.bumpers) drawBumperBase(ctx, table, bumper);
  for (const target of table.visual.standups) drawStandupBase(ctx, table, target);
  for (const bank of table.visual.dropBanks) for (const target of bank.targets) drawDropRecess(ctx, table, target);
  drawArtHardware(ctx, table);
  if (table.visual.core) drawCoreBase(ctx, table, table.visual.core);
  for (const saucer of table.visual.saucers) drawSaucerBase(ctx, table, saucer);
  if (table.visual.spinner) drawSpinnerBase(ctx, table, table.visual.spinner);
  for (const lane of table.visual.topLanes) drawTopLaneBase(ctx, table, lane);
  drawInlaneMarker(ctx, table, 100, 'left');
  drawInlaneMarker(ctx, table, 300, 'right');

  // Plunger lane artwork.
  ctx.save();
  ctx.strokeStyle = rgba(table.theme.primary, 0.2);
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(346, 655);
  ctx.lineTo(346, 694);
  ctx.moveTo(386, 655);
  ctx.lineTo(386, 694);
  ctx.stroke();
  ctx.font = `600 5px ${FONT}`;
  ctx.fillStyle = rgba(table.theme.primary, 0.4);
  ctx.textAlign = 'center';
  ctx.fillText('LAUNCH', 366, 648);
  ctx.restore();

  // Bottom apron decal.
  ctx.save();
  ctx.font = `600 6.5px ${FONT}`;
  ctx.fillStyle = 'rgba(255,255,255,0.18)';
  ctx.textAlign = 'center';
  ctx.fillText('P O C K E T   P I N B A L L', 200, 712);
  ctx.restore();
}

function drawCoreBase(ctx, table, core) {
  const theme = table.theme;
  ctx.save();
  ctx.translate(core.x, core.y);
  const halo = ctx.createRadialGradient(0, 0, 2, 0, 0, core.r + 28);
  halo.addColorStop(0, rgba(theme.accent, 0.16));
  halo.addColorStop(0.55, rgba(theme.accent, 0.045));
  halo.addColorStop(1, rgba(theme.accent, 0));
  ctx.fillStyle = halo;
  ctx.fillRect(-core.r - 30, -core.r - 30, core.r * 2 + 60, core.r * 2 + 60);
  ctx.strokeStyle = rgba(theme.accent, 0.65);
  ctx.lineWidth = 1;
  const r = core.r + 5;
  ctx.beginPath();
  for (let i = 0; i < 6; i += 1) {
    const angle = (i / 6) * TAU - Math.PI / 6;
    const x = Math.cos(angle) * r;
    const y = Math.sin(angle) * r;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
  ctx.stroke();
  ctx.strokeStyle = rgba(theme.accent, 0.18);
  ctx.beginPath();
  ctx.arc(0, 0, core.r + 1, 0, TAU);
  ctx.stroke();
  const face = ctx.createRadialGradient(-4, -5, 1, 0, 0, core.r);
  face.addColorStop(0, '#3b4b45');
  face.addColorStop(0.55, '#12211f');
  face.addColorStop(1, '#050b0b');
  ctx.fillStyle = face;
  ctx.beginPath();
  ctx.arc(0, 0, core.r - 1, 0, TAU);
  ctx.fill();
  ctx.strokeStyle = rgba(theme.accent, 0.32);
  ctx.stroke();
  ctx.font = `700 7px ${FONT}`;
  ctx.fillStyle = rgba(theme.accent, 0.8);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(core.label || 'CORE', 0, 0.5);
  ctx.restore();
}

// MARK: - Dynamic scene

function drawLaneLights(ctx, table, scene, time) {
  const theme = table.theme;
  for (const lane of table.elements.topLanes) {
    if (!scene.lanesLit || !scene.lanesLit.has(lane.id)) continue;
    ctx.save();
    ctx.translate(lane.x, lane.y);
    const pulse = 0.7 + Math.sin(time * 5 + lane.index) * 0.12;
    const glow = ctx.createRadialGradient(0, 0, 2, 0, 0, 24);
    glow.addColorStop(0, rgba(theme.primary, 0.55 * pulse));
    glow.addColorStop(0.55, rgba(theme.primary, 0.18));
    glow.addColorStop(1, rgba(theme.primary, 0));
    ctx.fillStyle = glow;
    ctx.fillRect(-26, -26, 52, 52);
    ctx.strokeStyle = rgba(theme.primary, 0.9);
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.arc(0, 0, 14.5, 0, TAU);
    ctx.stroke();
    ctx.fillStyle = rgba(theme.primary, 0.22);
    ctx.beginPath();
    ctx.arc(0, 0, 11, 0, TAU);
    ctx.fill();
    ctx.font = `700 10px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#ffffff';
    ctx.fillText(lane.letter, 0, 0.5);
    ctx.restore();
  }
}

function drawStandupLights(ctx, table, scene, time) {
  const theme = table.theme;
  for (const target of table.elements.standups) {
    const lit =
      (scene.standupsLit && scene.standupsLit.has(target.id)) ||
      (scene.dataLit && scene.dataLit.has(target.id));
    if (!lit) continue;
    ctx.save();
    ctx.translate(target.x, target.y);
    const pulse = 0.62 + Math.sin(time * 4 + target.x * 0.1) * 0.12;
    const glow = ctx.createRadialGradient(0, 0, 1, 0, 0, 20);
    glow.addColorStop(0, rgba(target.group === 'data' ? theme.accent : theme.target, 0.6 * pulse));
    glow.addColorStop(1, rgba(theme.target, 0));
    ctx.fillStyle = glow;
    ctx.fillRect(-22, -22, 44, 44);
    const r = target.r || 10;
    ctx.fillStyle = rgba(target.group === 'data' ? theme.accent : theme.target, 0.28);
    ctx.beginPath();
    ctx.arc(0, 0, r - 0.5, 0, TAU);
    ctx.fill();
    ctx.strokeStyle = target.group === 'data' ? theme.accent : theme.target;
    ctx.lineWidth = 1.3;
    ctx.stroke();
    ctx.font = `700 ${Math.round(r * 0.9)}px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#ffffff';
    ctx.fillText(target.label || '', 0, 0.5);
    ctx.restore();
  }
}

function drawDropTargets(ctx, table, scene, time) {
  const theme = table.theme;
  for (const bank of table.elements.dropBanks) {
    const state = scene.dropState ? scene.dropState.get(bank.id) : null;
    for (const target of bank.targets) {
      const down = state && state.down && state.down.has(target.id);
      ctx.save();
      ctx.translate(target.x, target.y);
      if (down) {
        ctx.fillStyle = 'rgba(0,0,0,0.6)';
        roundedRect(ctx, -10, -3.5, 20, 7, 2.5);
        ctx.fill();
        ctx.fillStyle = rgba(theme.drop, 0.28);
        ctx.beginPath();
        ctx.arc(0, 0, 1.4, 0, TAU);
        ctx.fill();
        ctx.restore();
        continue;
      }
      const glow = ctx.createRadialGradient(0, 0, 1, 0, 0, 18);
      glow.addColorStop(0, rgba(theme.drop, 0.24));
      glow.addColorStop(1, rgba(theme.drop, 0));
      ctx.fillStyle = glow;
      ctx.fillRect(-20, -18, 40, 36);
      ctx.fillStyle = paintGradient(ctx, 0, -6, 0, 6, [
        [0, '#ffb27a'],
        [0.4, theme.drop],
        [1, '#5d1b43'],
      ]);
      roundedRect(ctx, -10, -4.5, 20, 9, 3);
      ctx.fill();
      ctx.strokeStyle = rgba('#ffffff', 0.6);
      ctx.lineWidth = 0.7;
      ctx.stroke();
      ctx.font = `700 5.5px ${FONT}`;
      ctx.fillStyle = 'rgba(255,255,255,0.85)';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(target.label || '', 0, 0.5);
      ctx.restore();
    }
  }
}

function drawBumperLights(ctx, table, scene, time, effects) {
  const theme = table.theme;
  for (const bumper of table.elements.bumpers) {
    const color = [theme.bumperA, theme.bumperB, theme.bumperC][bumper.index % 3];
    const pulse = effects.bumperPulse.get(bumper.id) || 0;
    const idle = 0.14 + Math.sin(time * 2.1 + bumper.index * 1.7) * 0.04;
    const strength = idle + pulse * 1.6;
    ctx.save();
    ctx.translate(bumper.x, bumper.y);
    if (strength > 0.05) {
      const glow = ctx.createRadialGradient(0, 0, bumper.r - 6, 0, 0, bumper.r + 18 + pulse * 18);
      glow.addColorStop(0, rgba(color, 0.35 * strength));
      glow.addColorStop(0.55, rgba(color, 0.14 * strength));
      glow.addColorStop(1, rgba(color, 0));
      ctx.fillStyle = glow;
      ctx.fillRect(-bumper.r - 40, -bumper.r - 40, bumper.r * 2 + 80, bumper.r * 2 + 80);
      ctx.strokeStyle = rgba(color, Math.min(1, 0.35 + pulse * 1.1));
      ctx.lineWidth = 1.4 + pulse * 1.6;
      ctx.beginPath();
      ctx.arc(0, 0, bumper.r + 2.5 + pulse * 8, 0, TAU);
      ctx.stroke();
    }
    if (pulse > 0) {
      ctx.strokeStyle = rgba('#ffffff', pulse * 0.65);
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(0, 0, bumper.r * (0.5 + (1 - pulse) * 0.8), 0, TAU);
      ctx.stroke();
    }
    ctx.restore();
  }
}

function drawSaucerDynamic(ctx, table, scene, time) {
  const theme = table.theme;
  for (const saucer of table.elements.saucers) {
    const held = scene.balls.find((ball) => ball.held && ball.held.sensorId === saucer.id);
    const color = saucer.kind === 'trap' ? theme.primary : theme.secondary;
    ctx.save();
    ctx.translate(saucer.x, saucer.y);
    // Accretion rings / trap iris.
    ctx.save();
    ctx.rotate(time * (saucer.kind === 'trap' ? 0.7 : 1.1));
    for (let i = 0; i < 3; i += 1) {
      ctx.strokeStyle = rgba(color, 0.4 - i * 0.1);
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.ellipse(0, 0, saucer.r + 4 + i * 6, saucer.r * 0.42 + i * 3, i * 0.5, 0, TAU);
      ctx.stroke();
    }
    ctx.restore();
    const core = ctx.createRadialGradient(-2, -2, 0, 0, 0, saucer.r);
    core.addColorStop(0, rgba('#ffffff', 0.7));
    core.addColorStop(0.2, rgba(color, 0.7));
    core.addColorStop(0.6, 'rgba(2,3,8,0.95)');
    core.addColorStop(1, '#000000');
    ctx.fillStyle = core;
    ctx.beginPath();
    ctx.arc(0, 0, saucer.r - 2, 0, TAU);
    ctx.fill();
    if (held) {
      const progress = held.held.total ? Math.min(1, 1 - held.held.timer / held.held.total) : 0.2;
      const radius = 6 * (1 - progress * 0.7);
      const angle = time * 8;
      const orbit = saucer.r * 0.55 * (1 - progress);
      drawBall(ctx, Math.cos(angle) * orbit, Math.sin(angle) * orbit, radius, table, { glow: true, glint: 0 });
    }
    // Chips around the rim for the trap.
    if (saucer.kind === 'trap') {
      for (let i = 0; i < 8; i += 1) {
        const angle = (i / 8) * TAU + time * 0.2;
        ctx.strokeStyle = rgba(theme.primary, 0.4);
        ctx.lineWidth = 0.9;
        ctx.beginPath();
        ctx.moveTo(Math.cos(angle) * (saucer.r + 2), Math.sin(angle) * (saucer.r + 2));
        ctx.lineTo(Math.cos(angle) * (saucer.r + 7), Math.sin(angle) * (saucer.r + 7));
        ctx.stroke();
      }
    }
    ctx.restore();
  }
}

function drawSpinnerDynamic(ctx, table, scene, time, effects) {
  const spinner = table.elements.spinner;
  if (!spinner) return;
  const theme = table.theme;
  const angle = effects.spinnerAngle;
  ctx.save();
  ctx.translate(spinner.x, spinner.y);
  const glow = 0.1 + Math.min(0.5, Math.abs(effects.spinnerSpeed) * 0.05);
  const gradient = ctx.createLinearGradient(-spinner.w / 2, 0, spinner.w / 2, 0);
  gradient.addColorStop(0, rgba(theme.accent, 0.15));
  gradient.addColorStop(0.5, rgba(theme.accent, 0.8));
  gradient.addColorStop(1, rgba(theme.accent, 0.15));
  ctx.strokeStyle = gradient;
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  ctx.ellipse(0, 0, spinner.w / 2, spinner.h / 3, 0, 0, TAU);
  ctx.stroke();
  ctx.strokeStyle = rgba(theme.accent, glow);
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.ellipse(0, 0, spinner.w / 2 + 3, spinner.h / 3 + 2, 0, 0, TAU);
  ctx.stroke();

  // Three rotating blades, squashed vertically to suggest a 3D wheel.
  for (let i = 0; i < 3; i += 1) {
    const phase = angle + (i * TAU) / 3;
    const width = Math.cos(phase) * spinner.w * 0.48;
    const alpha = 0.25 + Math.abs(Math.sin(phase)) * 0.65;
    ctx.strokeStyle = rgba(theme.accent, alpha);
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, -spinner.h / 2.5);
    ctx.lineTo(width, spinner.h / 2.5);
    ctx.stroke();
  }
  ctx.fillStyle = theme.accent;
  ctx.beginPath();
  ctx.arc(0, 0, 2, 0, TAU);
  ctx.fill();
  ctx.restore();
}

function drawCoreDynamic(ctx, table, scene, time) {
  const core = table.elements.core;
  if (!core) return;
  const theme = table.theme;
  const charged = Boolean(scene.coreCharged);
  const active = scene.coreCharged;
  ctx.save();
  ctx.translate(core.x, core.y);
  if (active) {
    const pulse = 0.6 + Math.sin(time * 6) * 0.2;
    const glow = ctx.createRadialGradient(0, 0, 2, 0, 0, core.r + 30);
    glow.addColorStop(0, rgba(theme.accent, 0.75 * pulse));
    glow.addColorStop(0.5, rgba(theme.accent, 0.2));
    glow.addColorStop(1, rgba(theme.accent, 0));
    ctx.fillStyle = glow;
    ctx.fillRect(-core.r - 40, -core.r - 40, core.r * 2 + 80, core.r * 2 + 80);
    ctx.strokeStyle = rgba(theme.accent, 0.9);
    ctx.lineWidth = 1.6;
    ctx.save();
    ctx.rotate(time * 1.8);
    for (let i = 0; i < 3; i += 1) {
      ctx.beginPath();
      ctx.arc(0, 0, core.r + 5 + i * 5, i * 0.7, i * 0.7 + 1.4);
      ctx.stroke();
    }
    ctx.restore();
  }
  // Small data LEDs.
  ctx.save();
  ctx.rotate(-Math.PI / 6);
  for (let i = 0; i < 6; i += 1) {
    const angle = (i / 6) * TAU;
    ctx.fillStyle = rgba(theme.accent, charged ? 0.95 : 0.25);
    ctx.beginPath();
    ctx.arc(Math.cos(angle) * (core.r + 3), Math.sin(angle) * (core.r + 3), 1.4, 0, TAU);
    ctx.fill();
  }
  ctx.restore();
  ctx.restore();
}

function drawFlipper(ctx, table, flipper, time) {
  const theme = table.theme;
  const angle = flipper.angle;
  const tipX = flipper.pivotX + Math.cos(angle) * flipper.length;
  const tipY = flipper.pivotY + Math.sin(angle) * flipper.length;
  const raised = flipper.raised;
  const color = flipper.side === 'left' ? theme.primary : theme.secondary;
  ctx.save();
  ctx.lineCap = 'round';
  // Shadow.
  ctx.strokeStyle = 'rgba(0,0,0,0.6)';
  ctx.lineWidth = 15;
  ctx.beginPath();
  ctx.moveTo(flipper.pivotX + 1.5, flipper.pivotY + 3);
  ctx.lineTo(tipX + 1.5, tipY + 3);
  ctx.stroke();
  // Rubber underside.
  ctx.strokeStyle = '#060810';
  ctx.lineWidth = 13;
  ctx.beginPath();
  ctx.moveTo(flipper.pivotX, flipper.pivotY);
  ctx.lineTo(tipX, tipY);
  ctx.stroke();
  // Chrome body, shaded across its width so it reads as a rounded bat.
  const nx = Math.cos(angle + Math.PI / 2);
  const ny = Math.sin(angle + Math.PI / 2);
  const chrome = ctx.createLinearGradient(flipper.pivotX + nx * 5, flipper.pivotY + ny * 5, flipper.pivotX - nx * 5, flipper.pivotY - ny * 5);
  chrome.addColorStop(0, '#ffffff');
  chrome.addColorStop(0.26, '#d9e6f2');
  chrome.addColorStop(0.52, '#8b9bae');
  chrome.addColorStop(0.72, '#485769');
  chrome.addColorStop(0.9, '#e8f4ff');
  chrome.addColorStop(1, '#b4c5d6');
  ctx.strokeStyle = chrome;
  ctx.lineWidth = 11;
  ctx.beginPath();
  ctx.moveTo(flipper.pivotX, flipper.pivotY);
  ctx.lineTo(tipX, tipY);
  ctx.stroke();
  // Neon edge.
  ctx.strokeStyle = rgba(color, raised ? 0.95 : 0.42);
  ctx.lineWidth = raised ? 1.8 : 0.9;
  ctx.stroke();
  // Chrome tip cap and a specular line along the top edge.
  const cap = ctx.createRadialGradient(tipX - 2, tipY - 2, 0.5, tipX, tipY, 6);
  cap.addColorStop(0, '#ffffff');
  cap.addColorStop(0.45, '#dfeaf5');
  cap.addColorStop(0.8, '#738397');
  cap.addColorStop(1, '#2b3545');
  ctx.fillStyle = cap;
  ctx.beginPath();
  ctx.arc(tipX, tipY, 5.6, 0, TAU);
  ctx.fill();
  ctx.strokeStyle = rgba(color, raised ? 0.85 : 0.4);
  ctx.lineWidth = 0.9;
  ctx.stroke();
  ctx.strokeStyle = 'rgba(255,255,255,0.74)';
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.moveTo(flipper.pivotX + nx * 2.8, flipper.pivotY + ny * 2.8);
  ctx.lineTo(tipX + nx * 2.8, tipY + ny * 2.8);
  ctx.stroke();
  // Pivot hub.
  ctx.fillStyle = '#0a0e17';
  ctx.beginPath();
  ctx.arc(flipper.pivotX, flipper.pivotY, 7.5, 0, TAU);
  ctx.fill();
  const hub = ctx.createRadialGradient(flipper.pivotX - 2, flipper.pivotY - 2, 0.5, flipper.pivotX, flipper.pivotY, 7.5);
  hub.addColorStop(0, '#ffffff');
  hub.addColorStop(0.5, '#a9b6c8');
  hub.addColorStop(1, '#2a3242');
  ctx.fillStyle = hub;
  ctx.beginPath();
  ctx.arc(flipper.pivotX, flipper.pivotY, 6, 0, TAU);
  ctx.fill();
  ctx.strokeStyle = rgba(color, 0.8);
  ctx.lineWidth = 1;
  ctx.stroke();
  if (raised) {
    ctx.strokeStyle = rgba(color, 0.3 + Math.sin(time * 18) * 0.05);
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(flipper.pivotX, flipper.pivotY);
    ctx.lineTo(tipX, tipY);
    ctx.stroke();
  }
  ctx.restore();
}

function drawPlunger(ctx, table, scene, time) {
  const plunger = table.plunger;
  const charge = Math.max(0, Math.min(1, scene.charge || 0));
  const ball = scene.balls.find((item) => item.inLauncher);
  const knobY = 692 + charge * 10;
  ctx.save();
  // Lane glow.
  ctx.strokeStyle = rgba(table.theme.primary, 0.25 + charge * 0.4);
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(366, 700);
  ctx.lineTo(366, 660 - charge * 4);
  ctx.stroke();
  // Coil.
  ctx.strokeStyle = 'rgba(190,206,228,0.55)';
  ctx.lineWidth = 1.2;
  const coils = 7;
  const top = 670;
  const bottom = 698;
  for (let i = 0; i < coils; i += 1) {
    const t = i / (coils - 1);
    const y = top + t * (bottom - top);
    const stretch = 7 + charge * 5;
    ctx.beginPath();
    ctx.ellipse(366, y, stretch, 2, 0, 0, TAU);
    ctx.stroke();
  }
  // Rod and knob.
  ctx.strokeStyle = 'rgba(230,240,255,0.75)';
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.moveTo(366, 700);
  ctx.lineTo(366, knobY);
  ctx.stroke();
  const knob = ctx.createRadialGradient(362, knobY - 2, 0.5, 366, knobY, 5);
  knob.addColorStop(0, '#ffffff');
  knob.addColorStop(0.5, '#c3d1e2');
  knob.addColorStop(1, '#3b4658');
  ctx.fillStyle = knob;
  ctx.beginPath();
  ctx.arc(366, knobY, 4.5, 0, TAU);
  ctx.fill();
  // Charge ticks.
  for (let i = 0; i < 5; i += 1) {
    const lit = charge > i / 5;
    ctx.fillStyle = lit ? rgba(table.theme.accent, 0.8) : 'rgba(255,255,255,0.12)';
    ctx.fillRect(354, 660 - i * 7, 2, 3.5);
  }
  if (ball) {
    const y = plunger.y - charge * 3;
    drawBall(ctx, ball.x, y, ball.r || 9, table, { glow: true, glint: ball.roll || 0 });
  }
  if (charge > 0.02) {
    ctx.strokeStyle = rgba(table.theme.accent, 0.3 + Math.sin(time * 14) * 0.1);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(366, 712, 4 + charge * 10, 0, TAU);
    ctx.stroke();
  }
  ctx.restore();
}

function drawBall(ctx, x, y, r, table, { glow = true, glint = 0, trail = false } = {}) {
  ctx.save();
  if (trail) ctx.globalAlpha = 0.35;
  if (glow) {
    const halo = ctx.createRadialGradient(x, y, r * 0.4, x, y, r * 2.4);
    halo.addColorStop(0, rgba(table.theme.ball, 0.42));
    halo.addColorStop(0.55, rgba(table.theme.primary, 0.1));
    halo.addColorStop(1, rgba(table.theme.primary, 0));
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(x, y, r * 2.4, 0, TAU);
    ctx.fill();
  }
  const body = ctx.createRadialGradient(x - r * 0.38, y - r * 0.48, r * 0.08, x, y, r * 1.12);
  body.addColorStop(0, '#ffffff');
  body.addColorStop(0.18, '#e9f3fb');
  body.addColorStop(0.48, '#9fb0c2');
  body.addColorStop(0.76, '#4f6278');
  body.addColorStop(0.94, '#d7e9f7');
  body.addColorStop(1, '#ffffff');
  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, TAU);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.75)';
  ctx.lineWidth = 0.7;
  ctx.stroke();
  // Moving glint derived from roll.
  const angle = glint;
  ctx.fillStyle = 'rgba(255,255,255,0.9)';
  ctx.beginPath();
  ctx.arc(x + Math.cos(angle) * r * 0.35, y - r * 0.38 + Math.sin(angle) * r * 0.22, Math.max(1.1, r * 0.16), 0, TAU);
  ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.55)';
  ctx.beginPath();
  ctx.arc(x - r * 0.4, y - r * 0.5, Math.max(1.2, r * 0.19), 0, TAU);
  ctx.fill();
  // A thin cyan rim reflection keeps the chrome ball visible on every table.
  ctx.strokeStyle = rgba(table.theme.primary, 0.5);
  ctx.lineWidth = 0.7;
  ctx.beginPath();
  ctx.arc(x, y, r * 0.82, Math.PI * 0.1, Math.PI * 0.62);
  ctx.stroke();
  ctx.restore();
}

function drawTrail(ctx, table, ball, trail) {
  if (!trail || trail.length < 2) return;
  ctx.save();
  for (let i = 0; i < trail.length; i += 1) {
    const point = trail[i];
    const t = i / trail.length;
    ctx.globalAlpha = 0.05 + t * 0.12;
    ctx.fillStyle = table.theme.primary;
    ctx.beginPath();
    ctx.arc(point.x, point.y, (ball.r || 9) * (0.25 + t * 0.5), 0, TAU);
    ctx.fill();
  }
  ctx.restore();
}

function drawSkillShot(ctx, table, scene, time) {
  if (!scene.skillShot) return;
  const theme = table.theme;
  const side = scene.skillShot.side;
  const x = side === 'left' ? 50 : 328;
  const y = 500;
  const pulse = 0.55 + Math.sin(time * 7) * 0.25;
  ctx.save();
  ctx.translate(x, y);
  ctx.fillStyle = rgba(theme.accent, 0.14 * pulse);
  ctx.beginPath();
  ctx.arc(0, 0, 26, 0, TAU);
  ctx.fill();
  ctx.strokeStyle = rgba(theme.accent, 0.4 + pulse * 0.5);
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.arc(0, 0, 17, 0, TAU);
  ctx.stroke();
  for (let i = 0; i < 2; i += 1) {
    ctx.strokeStyle = rgba(theme.accent, 0.5 + pulse * 0.4);
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(side === 'left' ? -4 : 4, 6 + i * 5);
    ctx.lineTo(side === 'left' ? 2 : -2, 1 + i * 5);
    ctx.lineTo(side === 'left' ? -4 : 4, -4 + i * 5);
    ctx.stroke();
  }
  ctx.font = `700 6px ${FONT}`;
  ctx.fillStyle = rgba(theme.accent, 0.85);
  ctx.textAlign = 'center';
  ctx.fillText('SKILL', 0, 30);
  ctx.restore();
}

function drawJackpotLight(ctx, table, scene, time) {
  if (!scene.multiball) return;
  const pulse = 0.5 + Math.sin(time * 5) * 0.25;
  ctx.save();
  ctx.font = `700 6px ${FONT}`;
  ctx.textAlign = 'center';
  for (const side of ['left', 'right']) {
    const x = side === 'left' ? 52 : 326;
    ctx.fillStyle = rgba(table.theme.accent, 0.55 * pulse + 0.25);
    ctx.fillText('JACKPOT', x, 505);
    ctx.strokeStyle = rgba(table.theme.accent, 0.3 + pulse * 0.4);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(x, 514, 4 + pulse * 2, 0, TAU);
    ctx.stroke();
  }
  ctx.restore();
}

function drawInlaneLights(ctx, table, scene) {
  if (!scene.inlanes) return;
  for (const side of ['left', 'right']) {
    if (!scene.inlanes[side]) continue;
    const x = side === 'left' ? 100 : 300;
    ctx.save();
    ctx.translate(x, 606);
    ctx.strokeStyle = rgba(table.theme.primary, 0.8);
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.arc(0, 0, 12, 0, TAU);
    ctx.stroke();
    ctx.fillStyle = rgba(table.theme.primary, 0.22);
    ctx.beginPath();
    ctx.arc(0, 0, 11, 0, TAU);
    ctx.fill();
    ctx.restore();
  }
}

function drawScene(ctx, table, scene, time, effects) {
  const balls = scene.balls || [];
  drawArtLights(ctx, table, effects.art, scene, time, effects);
  drawSaucerDynamic(ctx, table, scene, time);
  drawDropTargets(ctx, table, scene, time);
  drawStandupLights(ctx, table, scene, time);
  drawLaneLights(ctx, table, scene, time);
  drawCoreDynamic(ctx, table, scene, time);
  drawBumperLights(ctx, table, scene, time, effects);
  drawArtHardwareLights(ctx, table, scene, time, effects);
  drawShotMarkers(ctx, table, scene, time);
  drawSpinnerDynamic(ctx, table, scene, time, effects);
  drawSkillShot(ctx, table, scene, time);
  drawJackpotLight(ctx, table, scene, time);
  drawInlaneLights(ctx, table, scene);

  // Trails behind balls.
  for (const ball of balls) {
    if (ball.inLauncher || ball.held || ball.hidden) continue;
    const trail = effects.trails.get(ball.id);
    drawTrail(ctx, table, ball, trail);
  }

  drawPlunger(ctx, table, scene, time);
  for (const flipper of scene.flippers) drawFlipper(ctx, table, flipper, time);
  for (const ball of balls) {
    if (ball.inLauncher || ball.held || ball.hidden) continue;
    const x = ball.renderX !== undefined ? ball.renderX : ball.x;
    const y = ball.renderY !== undefined ? ball.renderY : ball.y;
    drawBall(ctx, x, y, ball.r || 9, table, { glow: true, glint: ball.roll || 0 });
  }
  drawParticles(ctx, table, effects, time);
  drawScoreLabels(ctx, table, effects);
}

function drawParticles(ctx, table, effects, time) {
  if (!effects.particles.length) return;
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  for (const particle of effects.particles) {
    if (particle.life <= 0) continue;
    const t = particle.life / particle.maxLife;
    ctx.globalAlpha = Math.max(0, t) * (particle.alpha || 0.9);
    ctx.fillStyle = particle.color;
    if (particle.spark) {
      ctx.strokeStyle = particle.color;
      ctx.lineWidth = particle.size * t + 0.4;
      ctx.beginPath();
      ctx.moveTo(particle.x - particle.vx * 0.015, particle.y - particle.vy * 0.015);
      ctx.lineTo(particle.x, particle.y);
      ctx.stroke();
    } else {
      ctx.beginPath();
      ctx.arc(particle.x, particle.y, particle.size * (0.4 + t * 0.8), 0, TAU);
      ctx.fill();
    }
  }
  ctx.restore();
}

function drawScoreLabels(ctx, table, effects) {
  if (!effects.labels.length) return;
  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (const label of effects.labels) {
    if (label.life <= 0) continue;
    const t = label.life / label.maxLife;
    ctx.globalAlpha = Math.min(1, t * 1.7);
    ctx.font = `700 ${label.size}px ${MONO}`;
    ctx.fillStyle = 'rgba(0,0,0,0.5)';
    ctx.fillText(label.text, label.x + 0.8, label.y + 0.8);
    ctx.fillStyle = label.color;
    ctx.fillText(label.text, label.x, label.y);
  }
  ctx.restore();
}

function drawCabinet(ctx, table, x, y, w, h) {
  ctx.save();
  const pad = Math.max(5, Math.min(10, w * 0.025));
  roundedRect(ctx, x - pad, y - pad, w + pad * 2, h + pad * 2, Math.max(7, w * 0.04));
  const body = ctx.createLinearGradient(x, y, x + w, y + h);
  body.addColorStop(0, '#141a26');
  body.addColorStop(0.5, '#06080f');
  body.addColorStop(1, '#10131d');
  ctx.fillStyle = body;
  ctx.fill();
  ctx.strokeStyle = rgba(table.theme.primary, 0.32);
  ctx.lineWidth = 1.1;
  ctx.stroke();
  ctx.strokeStyle = rgba('#ffffff', 0.06);
  ctx.lineWidth = 0.6;
  roundedRect(ctx, x - pad + 2, y - pad + 2, w + pad * 2 - 4, h + pad * 2 - 4, Math.max(6, w * 0.036));
  ctx.stroke();
  // Screws.
  const screw = Math.max(1.4, w * 0.006);
  ctx.fillStyle = 'rgba(220,235,255,0.3)';
  for (const [sx, sy] of [
    [x - pad * 0.5, y - pad * 0.5],
    [x + w + pad * 0.5, y - pad * 0.5],
    [x - pad * 0.5, y + h + pad * 0.5],
    [x + w + pad * 0.5, y + h + pad * 0.5],
  ]) {
    ctx.beginPath();
    ctx.arc(sx, sy, screw, 0, TAU);
    ctx.fill();
  }
  ctx.restore();
}

function drawBackdrop(ctx, table, width, height, view) {
  const gradient = ctx.createRadialGradient(width / 2, height * 0.4, width * 0.08, width / 2, height * 0.5, Math.max(width, height) * 0.7);
  gradient.addColorStop(0, '#0b0d1c');
  gradient.addColorStop(0.45, '#05060c');
  gradient.addColorStop(1, '#010104');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, width, height);
  // Soft theme light behind the table.
  const glow = ctx.createRadialGradient(view.x + view.w * 0.15, view.y + view.h * 0.3, 4, view.x + view.w * 0.15, view.y + view.h * 0.3, view.h * 0.8);
  glow.addColorStop(0, rgba(table.theme.primary, 0.11));
  glow.addColorStop(0.55, rgba(table.theme.primary, 0.03));
  glow.addColorStop(1, rgba(table.theme.primary, 0));
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, width, height);
  const glow2 = ctx.createRadialGradient(view.x + view.w * 0.9, view.y + view.h * 0.68, 4, view.x + view.w * 0.9, view.y + view.h * 0.68, view.h * 0.7);
  glow2.addColorStop(0, rgba(table.theme.secondary, 0.09));
  glow2.addColorStop(1, rgba(table.theme.secondary, 0));
  ctx.fillStyle = glow2;
  ctx.fillRect(0, 0, width, height);
}

// MARK: - Effect pools

function createEffects() {
  return {
    particles: Array.from({ length: 240 }, () => ({ life: 0, maxLife: 1, x: 0, y: 0, vx: 0, vy: 0, size: 1, color: '#fff', spark: false, alpha: 0.9 })),
    labels: Array.from({ length: 28 }, () => ({ life: 0, maxLife: 1, x: 0, y: 0, text: '', color: '#fff', size: 10 })),
    labelsNext: 0,
    particlesNext: 0,
    trails: new Map(),
    bumperPulse: new Map(),
    spinnerAngle: 0,
    spinnerSpeed: 0,
    shake: 0,
    flash: 0,
    flashColor: '#ffffff',
    show: 0,
    art: null,
    time: 0,
  };
}

function spawnParticle(effects, particle) {
  const item = effects.particles[effects.particlesNext % effects.particles.length];
  effects.particlesNext += 1;
  Object.assign(item, particle, {
    maxLife: particle.life,
  });
}

function spawnLabel(effects, label) {
  const item = effects.labels[effects.labelsNext % effects.labels.length];
  effects.labelsNext += 1;
  Object.assign(item, label, { maxLife: label.life });
}

function buildStaticCanvas(table, art) {
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(WIDTH * CACHE_SCALE);
  canvas.height = Math.round(HEIGHT * CACHE_SCALE);
  const ctx = canvas.getContext('2d');
  ctx.scale(CACHE_SCALE, CACHE_SCALE);
  drawStaticTable(ctx, table, art);
  return canvas;
}

export class PinballRenderer {
  constructor(canvas, { locale = 'en' } = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.locale = locale;
    this.table = null;
    this.staticCanvas = null;
    this.view = { x: 0, y: 0, w: 400, h: 720, scale: 1 };
    this.dpr = 1;
    this.effects = createEffects();
    this.preview = false;
    this.rng = seeded(911);
    this.scene = null;
  }

  setLocale(locale) {
    this.locale = locale;
  }

  setTable(table) {
    this.table = table;
    this.art = buildArt(table);
    this.staticCanvas = buildStaticCanvas(table, this.art);
    this.effects = createEffects();
    this.scene = null;
    this.effects.table = table;
    this.effects.art = this.art;
  }

  resize(cssWidth, cssHeight, dpr = 1, { top = 0, bottom = 0, left = 0, right = 0, padding = 10 } = {}) {
    this.dpr = Math.min(2, Math.max(1, dpr || 1));
    this.cssWidth = cssWidth;
    this.cssHeight = cssHeight;
    this.canvas.width = Math.max(1, Math.round(cssWidth * this.dpr));
    this.canvas.height = Math.max(1, Math.round(cssHeight * this.dpr));
    this.canvas.style.width = `${cssWidth}px`;
    this.canvas.style.height = `${cssHeight}px`;
    const availW = Math.max(80, cssWidth - left - right - padding * 2);
    const availH = Math.max(120, cssHeight - top - bottom - padding * 2);
    const scale = Math.min(availW / WIDTH, availH / HEIGHT);
    const w = WIDTH * scale;
    const h = HEIGHT * scale;
    const x = left + (cssWidth - left - right - w) / 2;
    const y = top + (cssHeight - top - bottom - h) / 2;
    this.view = { x, y, w, h, scale, top, bottom, left, right };
  }

  burst(x, y, color, count = 6, { speed = 120, size = 1.8, spread = TAU, spark = true } = {}) {
    for (let i = 0; i < count; i += 1) {
      const angle = this.rng() * spread;
      const magnitude = speed * (0.35 + this.rng() * 0.9);
      spawnParticle(this.effects, {
        x,
        y,
        vx: Math.cos(angle) * magnitude,
        vy: Math.sin(angle) * magnitude,
        life: 0.32 + this.rng() * 0.5,
        size: size * (0.5 + this.rng()),
        color,
        spark: spark && this.rng() > 0.35,
        alpha: 0.8,
      });
    }
  }

  ring(x, y, color) {
    this.burst(x, y, color, 10, { speed: 170, size: 1.2, spark: false });
  }

  scoreText(amount, x, y, { color = '#ffffff', size = 10 } = {}) {
    spawnLabel(this.effects, {
      x: x + (this.rng() - 0.5) * 8,
      y: y - 6,
      text: `+${formatNumber(amount, this.locale)}`,
      color,
      size: amount >= 10000 ? 14 : amount >= 1000 ? 11 : size,
      life: 0.9 + Math.min(0.5, amount / 40000),
    });
  }

  calloutText(text, x, y, { color = '#ffffff', size = 12, life = 1.2 } = {}) {
    spawnLabel(this.effects, { x, y, text, color, size, life });
  }

  shake(amount = 2) {
    this.effects.shake = Math.min(12, Math.max(this.effects.shake, amount));
  }

  flash(color = '#ffffff', amount = 0.15) {
    this.effects.flash = Math.max(this.effects.flash, amount);
    this.effects.flashColor = color;
  }

  handleEvents(events) {
    if (!this.table || !events) return;
    const theme = this.table.theme;
    for (const event of events) {
      switch (event.type) {
        case 'score':
          if (event.amount >= 100) {
            const color =
              event.source === 'jackpot'
                ? theme.accent
                : event.source === 'mission' || event.source === 'missionsCleared'
                  ? theme.accent
                  : event.source === 'bumper'
                    ? theme.bumperA
                    : event.source === 'drop'
                      ? theme.drop
                      : event.source === 'mini' || event.source === 'star' || event.source === 'stars' || event.source === 'chain'
                        ? theme.accent
                        : theme.ink;
            this.scoreText(event.amount, event.x, event.y, { color });
          }
          break;
        case 'bumperHit':
          this.effects.bumperPulse.set(event.id, 1);
          this.burst(event.x, event.y, theme.bumperA, 7, { speed: 150, size: 1.5 });
          this.shake(0.9);
          break;
        case 'miniHit':
          this.effects.bumperPulse.set(event.id, 1);
          this.burst(event.x, event.y, theme.accent, 5, { speed: 120, size: 1.2 });
          this.shake(0.5);
          break;
        case 'postHit':
          this.burst(event.x, event.y, theme.bumperC, 2, { speed: 70, size: 0.9 });
          break;
        case 'chainShot':
          this.flash(theme.accent, 0.12 + Math.min(0.12, event.count * 0.02));
          this.effects.show = Math.max(this.effects.show, 0.55);
          this.burst(event.x, event.y, theme.accent, 14 + Math.min(14, event.count * 2), { speed: 200, size: 1.6 });
          this.ring(event.x, event.y, theme.accent);
          this.shake(1.4);
          break;
        case 'kickerProgress':
          this.burst(event.x, event.y, theme.accent, 10, { speed: 140, size: 1.4 });
          break;
        case 'starHit':
          this.burst(event.x, event.y, theme.accent, 8, { speed: 100, size: 1.3 });
          break;
        case 'starsComplete':
          this.flash(theme.accent, 0.18);
          this.shake(2);
          this.effects.show = 1;
          this.burst(200, 300, theme.accent, 26, { speed: 220, size: 1.8 });
          break;
        case 'slingHit':
          this.burst(event.x, event.y, theme.sling, 4, { speed: 90, size: 1.1 });
          break;
        case 'targetHit':
          this.burst(event.x, event.y, theme.target, 6, { speed: 110, size: 1.2 });
          break;
        case 'dropHit':
          this.burst(event.x, event.y, theme.drop, 7, { speed: 125, size: 1.3 });
          break;
        case 'bankClear':
          this.effects.show = Math.max(this.effects.show, 0.6);
          this.burst(200, 420, theme.accent, 18, { speed: 190, size: 1.7 });
          this.shake(2);
          break;
        case 'laneHit':
          this.burst(event.x, event.y, theme.primary, 4, { speed: 80, size: 1 });
          break;
        case 'lanesComplete':
          this.effects.show = Math.max(this.effects.show, 0.75);
          this.flash(theme.primary, 0.14);
          this.shake(2.5);
          break;
        case 'spinner':
          this.effects.spinnerSpeed = Math.min(28, Math.max(this.effects.spinnerSpeed, 6 + event.revs * 2.2));
          this.burst(event.x, event.y, theme.accent, 3, { speed: 60, size: 0.9 });
          break;
        case 'inlane':
          this.burst(event.x, event.y, theme.primary, 3, { speed: 55, size: 0.9 });
          break;
        case 'inlanesComplete':
          this.effects.show = Math.max(this.effects.show, 0.5);
          this.flash(theme.primary, 0.13);
          this.shake(1.8);
          break;
        case 'orbitComplete':
          this.burst(event.x, event.y, theme.primary, 12, { speed: 160, size: 1.2 });
          this.shake(1.4);
          break;
        case 'skillShot':
          this.effects.show = Math.max(this.effects.show, 0.85);
          this.flash(theme.accent, 0.2);
          this.shake(3.2);
          this.burst(event.x, event.y, theme.accent, 24, { speed: 210, size: 1.8 });
          break;
        case 'jackpot':
          this.effects.show = Math.max(this.effects.show, 1);
          this.flash(theme.accent, 0.3);
          this.shake(7);
          this.burst(200, 300, theme.accent, 42, { speed: 280, size: 2.2 });
          break;
        case 'saucerCapture':
          this.burst(event.x, event.y, theme.secondary, 14, { speed: 120, size: 1.6 });
          this.shake(1.4);
          break;
        case 'saucerEject':
          this.burst(event.x, event.y, theme.secondary, 9, { speed: 160, size: 1.2 });
          break;
        case 'multiball':
          this.effects.show = Math.max(this.effects.show, 1);
          this.flash(theme.secondary, 0.2);
          this.shake(4.5);
          break;
        case 'multiballExtend':
          this.flash(theme.primary, 0.12);
          break;
        case 'missionComplete':
          this.effects.show = Math.max(this.effects.show, 0.9);
          this.flash(theme.primary, 0.16);
          this.shake(2.4);
          this.burst(200, 310, theme.primary, 20, { speed: 180, size: 1.6 });
          break;
        case 'missionsCleared':
          this.effects.show = Math.max(this.effects.show, 1);
          this.flash(theme.accent, 0.24);
          this.shake(5);
          break;
        case 'extraBall':
          this.effects.show = Math.max(this.effects.show, 0.7);
          this.flash(theme.accent, 0.16);
          this.shake(2);
          break;
        case 'ballSaved':
          this.flash(theme.primary, 0.1);
          break;
        case 'ballLost':
          this.shake(1.3);
          break;
        case 'drain':
          this.shake(1.4);
          break;
        case 'maxMultiplier':
          this.flash(theme.accent, 0.18);
          break;
        case 'coreCharged':
          this.effects.show = Math.max(this.effects.show, 0.7);
          this.flash(theme.accent, 0.14);
          this.shake(2.6);
          break;
        case 'coreDischarged':
          this.burst(200, 395, theme.accent, 26, { speed: 240, size: 1.8 });
          break;
        case 'ballSearch':
          this.shake(1.1);
          break;
        case 'ballRescued':
          this.flash(theme.primary, 0.08);
          break;
        case 'wallHit':
          if (event.speed > 420) this.burst(event.x, event.y, 'rgba(255,255,255,0.8)', 2, { speed: 60, size: 0.7 });
          break;
        default:
          break;
      }
    }
  }

  updateEffects(dt) {
    const effects = this.effects;
    effects.time += dt;
    effects.shake *= Math.exp(-7 * dt);
    if (effects.shake < 0.02) effects.shake = 0;
    effects.show = Math.max(0, effects.show - dt * 0.4);
    effects.flash *= Math.exp(-5 * dt);
    if (effects.flash < 0.002) effects.flash = 0;
    effects.spinnerAngle += effects.spinnerSpeed * dt;
    effects.spinnerSpeed *= Math.exp(-2.2 * dt);
    if (Math.abs(effects.spinnerSpeed) < 0.02) effects.spinnerSpeed = 0;
    for (const [id, value] of effects.bumperPulse) {
      const next = value - dt * 3.1;
      if (next <= 0) effects.bumperPulse.delete(id);
      else effects.bumperPulse.set(id, next);
    }
    for (const particle of effects.particles) {
      if (particle.life <= 0) continue;
      particle.life -= dt;
      particle.vy += 180 * dt;
      particle.x += particle.vx * dt;
      particle.y += particle.vy * dt;
      particle.vx *= 1 - 1.8 * dt;
      particle.vy *= 1 - 0.9 * dt;
    }
    for (const label of effects.labels) {
      if (label.life <= 0) continue;
      label.life -= dt;
      label.y -= 26 * dt;
    }
  }

  updateTrails(balls, dt, alpha) {
    const trails = this.effects.trails;
    const alive = new Set();
    for (const ball of balls) {
      if (ball.inLauncher || ball.held || ball.hidden) continue;
      alive.add(ball.id);
      let trail = trails.get(ball.id);
      if (!trail) {
        trail = [];
        trails.set(ball.id, trail);
      }
      const renderX = ball.px + (ball.x - ball.px) * alpha;
      const renderY = ball.py + (ball.y - ball.py) * alpha;
      const speed = Math.hypot(ball.vx || 0, ball.vy || 0);
      if (speed > 240) {
        const last = trail[trail.length - 1];
        if (!last || Math.hypot(last.x - renderX, last.y - renderY) > 2.5) {
          trail.push({ x: renderX, y: renderY });
          if (trail.length > 8) trail.shift();
        }
      } else if (trail.length) {
        trail.shift();
      }
    }
    for (const id of [...trails.keys()]) if (!alive.has(id)) trails.delete(id);
  }

  render(game, dt, { charge = 0, alpha = 1 } = {}) {
    if (!this.table || !this.staticCanvas) return;
    const ctx = this.ctx;
    const { view, dpr } = this;
    this.updateEffects(dt);
    this.updateTrails(game.world.balls, dt, alpha);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    drawBackdrop(ctx, this.table, this.cssWidth, this.cssHeight, view);

    const shakeX = this.effects.shake ? (this.rng() - 0.5) * this.effects.shake : 0;
    const shakeY = this.effects.shake ? (this.rng() - 0.5) * this.effects.shake : 0;
    const x = view.x + shakeX;
    const y = view.y + shakeY;
    drawCabinet(ctx, this.table, x, y, view.w, view.h);

    ctx.save();
    ctx.beginPath();
    roundedRect(ctx, x, y, view.w, view.h, Math.max(3, view.w * 0.018));
    ctx.clip();
    ctx.drawImage(this.staticCanvas, x, y, view.w, view.h);
    ctx.translate(x, y);
    ctx.scale(view.scale, view.scale);
    for (const ball of game.world.balls) {
      ball.renderX = ball.px + (ball.x - ball.px) * alpha;
      ball.renderY = ball.py + (ball.y - ball.py) * alpha;
    }
    const scene = this.scene || (this.scene = {});
    scene.balls = game.world.balls;
    scene.flippers = game.world.flippers;
    scene.lanesLit = game.lanesLit;
    scene.standupsLit = game.standupsLit;
    scene.starsLit = game.starsLit;
    scene.mission = game.mission;
    scene.missionProgress = game.missionProgress;
    scene.chain = game.chain;
    scene.kickerCaptures = game.kickerCaptures;
    scene.dataLit = game.dataLit;
    scene.dropState = game.dropState;
    scene.coreCharged = game.coreCharged;
    scene.inlanes = game.inlanes;
    scene.multiball = game.multiball;
    scene.skillShot = game.skillShot;
    scene.charge = charge;
    drawScene(ctx, this.table, scene, this.effects.time, this.effects);
    ctx.restore();

    if (this.effects.flash > 0.001) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = this.effects.flash;
      ctx.fillStyle = this.effects.flashColor;
      ctx.fillRect(0, 0, this.cssWidth, this.cssHeight);
      ctx.restore();
    }
  }

  renderPreview(time = 0, { charge = 0.58 } = {}) {
    if (!this.table || !this.staticCanvas) return;
    const ctx = this.ctx;
    const { view, dpr } = this;
    this.updateEffects(1 / 60);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, this.cssWidth, this.cssHeight);
    drawCabinet(ctx, this.table, view.x, view.y, view.w, view.h);
    ctx.save();
    ctx.beginPath();
    roundedRect(ctx, view.x, view.y, view.w, view.h, Math.max(3, view.w * 0.018));
    ctx.clip();
    ctx.drawImage(this.staticCanvas, view.x, view.y, view.w, view.h);
    ctx.translate(view.x, view.y);
    ctx.scale(view.scale, view.scale);
    const lanes = this.table.elements.topLanes;
    const lit = new Set([lanes[0]?.id, lanes[2]?.id].filter(Boolean));
    const litStandups = new Set(this.table.elements.standups.slice(0, 2).map((item) => item.id));
    const fakeBalls = [
      {
        id: 'preview-ball',
        x: 366,
        y: 684,
        px: 366,
        py: 684,
        vx: 0,
        vy: 0,
        r: 9,
        roll: time * 0.4,
        inLauncher: true,
        launcherBall: true,
        held: null,
        hidden: false,
      },
    ];
    const scene = {
      balls: fakeBalls,
      flippers: this.table.flippers.map((flipper) => ({ ...flipper, angle: flipper.restAngle, raised: false })),
      lanesLit: lit,
      standupsLit: litStandups,
      starsLit: new Set((this.table.elements.stars || []).slice(0, 2).map((item) => item.id)),
      dataLit: new Set(),
      dropState: new Map(),
      coreCharged: false,
      inlanes: { left: true, right: false },
      multiball: false,
      skillShot: this.table.id === 'neon-arcade' ? { side: 'left' } : null,
      charge,
    };
    // Gentle animated lamp pulses.
    for (const bumper of this.table.elements.bumpers) {
      this.effects.bumperPulse.set(bumper.id, 0.18 + Math.sin(time * 1.5 + bumper.index) * 0.12);
    }
    for (const mini of this.table.elements.minis || []) {
      this.effects.bumperPulse.set(mini.id, 0.14 + Math.sin(time * 1.9 + mini.index * 2) * 0.1);
    }
    drawScene(ctx, this.table, scene, time, this.effects);
    // A soft light sweep across the glass.
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const sweepX = ((time * 0.08) % 1.6 - 0.3) * WIDTH;
    const sweep = ctx.createLinearGradient(sweepX - 90, 0, sweepX + 70, 720);
    sweep.addColorStop(0, 'rgba(255,255,255,0)');
    sweep.addColorStop(0.5, 'rgba(255,255,255,0.045)');
    sweep.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = sweep;
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
    ctx.restore();
    ctx.restore();
  }
}

export { WIDTH as TABLE_ART_WIDTH, HEIGHT as TABLE_ART_HEIGHT };
