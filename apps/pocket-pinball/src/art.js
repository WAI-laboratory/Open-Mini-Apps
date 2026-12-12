/**
 * Playfield dressing for Pocket Pinball: the colour that makes a table feel
 * like a real machine instead of a single backdrop.
 *
 *   buildArt(table)        pure layout (no canvas): inserts, marquee bulbs, a
 *                          dotted ring, ribbon lanes, painted swooshes and
 *                          veins. Deterministic and unit-tested.
 *   drawArtUnder / Hardware   the unlit, printed part, baked into the cached
 *                          static layer once per table.
 *   drawArtLights / Hardware  the lit part, drawn every frame as cheap sprite
 *                          blits (no per-frame gradients).
 *
 * Everything is procedural vector art tinted by the table theme.
 */

const TAU = Math.PI * 2;

const BULB_SPACING = 15;
const ORBIT_X = { left: 30, right: 326 };
// Starts above the skill-shot marker so the two never sit on top of each other.
const ORBIT_START_Y = 476;

// MARK: - Small helpers

const alphaCache = new Map();

function rgba(hex, a) {
  if (!hex) return `rgba(255,255,255,${a})`;
  if (hex.startsWith('rgb')) return hex;
  const key = `${hex}:${a}`;
  const cached = alphaCache.get(key);
  if (cached) return cached;
  const value = hex.replace('#', '');
  const full = value.length === 3 ? value.split('').map((c) => c + c).join('') : value;
  const number = parseInt(full, 16);
  if (!Number.isFinite(number)) return hex;
  const result = `rgba(${(number >> 16) & 255},${(number >> 8) & 255},${number & 255},${a})`;
  if (alphaCache.size < 800) alphaCache.set(key, result);
  return result;
}

function seeded(seed) {
  let s = (seed >>> 0) || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return (s >>> 0) / 4294967296;
  };
}

function hashString(text) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function themeColor(theme, key) {
  if (!key) return theme.primary;
  if (key[0] === '#') return key;
  return theme[key] || theme.primary;
}

function mod1(value) {
  return ((value % 1) + 1) % 1;
}

function clamp(value, lo, hi) {
  return Math.max(lo, Math.min(hi, value));
}

/** Catmull-Rom through [x, y] pairs -> dense points. */
function smooth(points, perSegment = 10) {
  if (points.length < 3) return points.map(([x, y]) => ({ x, y }));
  const out = [];
  const at = (i) => points[clamp(i, 0, points.length - 1)];
  for (let i = 0; i < points.length - 1; i += 1) {
    const p0 = at(i - 1);
    const p1 = at(i);
    const p2 = at(i + 1);
    const p3 = at(i + 2);
    for (let k = 0; k < perSegment; k += 1) {
      const t = k / perSegment;
      const t2 = t * t;
      const t3 = t2 * t;
      out.push({
        x: 0.5 * (2 * p1[0] + (-p0[0] + p2[0]) * t + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3),
        y: 0.5 * (2 * p1[1] + (-p0[1] + p2[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3),
      });
    }
  }
  const last = points[points.length - 1];
  out.push({ x: last[0], y: last[1] });
  return out;
}

/** Evenly spaced samples along a polyline, with the heading at each one. */
function resample(points, spacing) {
  const out = [];
  let carried = 0;
  for (let i = 0; i < points.length - 1; i += 1) {
    const a = points[i];
    const b = points[i + 1];
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    if (length === 0) continue;
    const angle = Math.atan2(b.y - a.y, b.x - a.x);
    let d = carried === 0 ? 0 : spacing - carried;
    while (d <= length) {
      out.push({ x: a.x + ((b.x - a.x) * d) / length, y: a.y + ((b.y - a.y) * d) / length, angle });
      d += spacing;
    }
    carried = length - (d - spacing);
  }
  return out;
}

function orbitPath(side) {
  const x = ORBIT_X[side];
  const endX = side === 'left' ? 108 : 268;
  const points = [];
  for (let y = ORBIT_START_Y; y >= 330; y -= 6) points.push({ x, y });
  // Same quadratic the orbit sensors imply: (x,330) -> control (x,200) -> (endX,108).
  for (let i = 1; i <= 16; i += 1) {
    const t = i / 16;
    const u = 1 - t;
    points.push({ x: u * u * x + 2 * u * t * x + t * t * endX, y: u * u * 330 + 2 * u * t * 200 + t * t * 108 });
  }
  return points;
}

// MARK: - Layout (pure)

function buildVeins(config, theme, rng) {
  const veins = [];
  const count = config.count || 5;
  const style = config.style || 'lightning';
  for (let n = 0; n < count; n += 1) {
    const color = themeColor(theme, (config.colors || ['primary'])[n % (config.colors || ['primary']).length]);
    const fromLeft = rng() < 0.5;
    let x = fromLeft ? 16 + rng() * 40 : 340 - rng() * 40;
    let y = 120 + rng() * 380;
    const target = { x: fromLeft ? 250 + rng() * 80 : 70 + rng() * 80, y: 150 + rng() * 360 };
    const points = [{ x, y }];
    const steps = 9 + Math.floor(rng() * 6);
    for (let i = 0; i < steps; i += 1) {
      const dx = (target.x - x) / (steps - i);
      const dy = (target.y - y) / (steps - i);
      if (style === 'circuit') {
        // Manhattan runs with the odd 45-degree jog, like a PCB trace.
        if (i % 2 === 0) x += dx * 1.4;
        else y += dy * 1.4;
        if (rng() < 0.25) {
          x += (rng() < 0.5 ? -1 : 1) * 8;
          y += 8;
        }
      } else {
        const jitter = style === 'crack' ? 12 : 9;
        x += dx + (rng() - 0.5) * jitter * 2;
        y += dy + (rng() - 0.5) * jitter * 2;
      }
      x = clamp(x, 14, 340);
      y = clamp(y, 40, 600);
      points.push({ x, y });
    }
    const branches = [];
    if (style !== 'circuit' && rng() < 0.8) {
      const from = points[Math.floor(points.length * (0.3 + rng() * 0.4))];
      const branch = [{ x: from.x, y: from.y }];
      let bx = from.x;
      let by = from.y;
      for (let i = 0; i < 4; i += 1) {
        bx = clamp(bx + (rng() - 0.5) * 34, 14, 340);
        by = clamp(by + 10 + rng() * 14, 40, 600);
        branch.push({ x: bx, y: by });
      }
      branches.push(branch);
    }
    veins.push({ color, points, branches });
  }
  return veins;
}

function buildBulbs(table, theme) {
  const outer = table.visual.outer;
  const dense = [];
  for (let i = 0; i < outer.length - 1; i += 1) dense.push(outer[i]);
  dense.push(outer[outer.length - 1]);
  const samples = resample(dense, BULB_SPACING);
  const colors = [theme.primary, theme.secondary, theme.accent];
  const bulbs = [];
  samples.forEach((sample, index) => {
    // The cabinet margin is outside the wall: push the bulb away from the
    // middle of the table.
    const nx = Math.cos(sample.angle + Math.PI / 2);
    const ny = Math.sin(sample.angle + Math.PI / 2);
    const away = (sample.x - 200) * nx + (sample.y - 420) * ny >= 0 ? 1 : -1;
    const x = sample.x + nx * away * 8;
    const y = sample.y + ny * away * 8;
    if (x < 1.5 || x > 398.5 || y < 1.5) return;
    bulbs.push({ x, y, color: colors[index % colors.length], order: index });
  });
  return bulbs;
}

function buildInserts(table, theme) {
  const inserts = [];
  const palette = [theme.primary, theme.secondary, theme.accent];
  let cluster = 0;
  const add = (insert) => inserts.push({ angle: 0, size: 5, shape: 'diamond', cluster, order: 0, ...insert });

  // Arrows under every top lane, pointing at the letter.
  table.elements.topLanes.forEach((lane, index) => {
    add({ x: lane.x, y: lane.y + 40, shape: 'arrow', size: 6, color: palette[index % 3], order: index });
  });
  cluster += 1;

  // A flower of petals around each big bumper.
  table.elements.bumpers.forEach((bumper, bi) => {
    const color = [theme.bumperA, theme.bumperB, theme.bumperC][bi % 3];
    for (let k = 0; k < 6; k += 1) {
      const angle = (k / 6) * TAU + bi * 0.5;
      add({
        x: bumper.x + Math.cos(angle) * (bumper.r + 13),
        y: bumper.y + Math.sin(angle) * (bumper.r + 13),
        shape: 'dot',
        size: 2.6,
        color,
        cluster: cluster + (bi % 2),
        order: k + bi * 2,
      });
    }
  });
  cluster += 2;

  // Arrows leading the eye to stand-ups, and across to the drop banks.
  table.elements.standups.forEach((target, index) => {
    add({ x: target.x, y: target.y + (target.r || 10) + 13, shape: 'arrow', size: 4.6, color: palette[(index + 1) % 3], cluster, order: index });
  });
  table.elements.dropBanks.forEach((bank) => {
    bank.targets.forEach((target, index) => {
      const fromLeft = target.x < 200;
      add({
        x: target.x + (fromLeft ? 20 : -20),
        y: target.y,
        shape: 'tri',
        size: 3.8,
        color: theme.drop,
        angle: fromLeft ? -Math.PI / 2 : Math.PI / 2,
        cluster: cluster + 1,
        order: index,
      });
    });
  });
  cluster += 2;

  // Hand-placed fillers from the table data.
  const extras = (table.art && table.art.inserts) || [];
  extras.forEach((extra, index) => {
    add({ ...extra, color: themeColor(theme, extra.color), cluster: cluster + (index % 3), order: index });
  });
  return inserts;
}

export function buildArt(table) {
  const theme = table.theme;
  const config = table.art || {};
  const rng = seeded(hashString(table.id || 'table') ^ ((config.veins && config.veins.seed) || 1));

  const inserts = buildInserts(table, theme);

  let ring = null;
  if (config.ring) {
    const dots = [];
    const colors = (config.ring.colors || ['primary', 'secondary']).map((key) => themeColor(theme, key));
    for (let i = 0; i < config.ring.count; i += 1) {
      const angle = (i / config.ring.count) * TAU - Math.PI / 2;
      dots.push({
        x: config.ring.x + Math.cos(angle) * config.ring.r,
        y: config.ring.y + Math.sin(angle) * config.ring.r,
        color: colors[i % colors.length],
        order: i,
      });
    }
    ring = { ...config.ring, dots };
  }

  const ribbons = [];
  for (const side of ['left', 'right']) {
    const points = orbitPath(side);
    ribbons.push({
      kind: 'orbit',
      side,
      points,
      width: 15,
      colors: side === 'left' ? [theme.primary, theme.secondary] : [theme.secondary, theme.primary],
      chevrons: resample(points, 34).map((sample) => ({ x: sample.x, y: sample.y, angle: sample.angle })),
    });
  }

  const swooshes = (config.swooshes || []).map((swoosh) => ({
    points: smooth(swoosh.points, 10),
    width: swoosh.width || 14,
    colors: (swoosh.colors || ['primary', 'secondary']).map((key) => themeColor(theme, key)),
  }));

  return {
    inserts,
    bulbs: buildBulbs(table, theme),
    ring,
    ribbons,
    swooshes,
    veins: config.veins ? buildVeins(config.veins, theme, rng) : [],
  };
}

// MARK: - Shapes

function shapePath(ctx, shape, s) {
  ctx.beginPath();
  switch (shape) {
    case 'arrow':
      ctx.moveTo(0, -s);
      ctx.lineTo(s * 0.9, s * 0.1);
      ctx.lineTo(s * 0.38, s * 0.1);
      ctx.lineTo(s * 0.38, s);
      ctx.lineTo(-s * 0.38, s);
      ctx.lineTo(-s * 0.38, s * 0.1);
      ctx.lineTo(-s * 0.9, s * 0.1);
      break;
    case 'chevron':
      ctx.moveTo(-s, s * 0.2);
      ctx.lineTo(0, -s * 0.8);
      ctx.lineTo(s, s * 0.2);
      ctx.lineTo(s, s * 0.8);
      ctx.lineTo(0, -s * 0.2);
      ctx.lineTo(-s, s * 0.8);
      break;
    case 'star':
      for (let i = 0; i < 10; i += 1) {
        const radius = i % 2 === 0 ? s : s * 0.46;
        const angle = (i / 10) * TAU - Math.PI / 2;
        if (i === 0) ctx.moveTo(Math.cos(angle) * radius, Math.sin(angle) * radius);
        else ctx.lineTo(Math.cos(angle) * radius, Math.sin(angle) * radius);
      }
      break;
    case 'tri':
      ctx.moveTo(0, -s);
      ctx.lineTo(s * 0.9, s * 0.8);
      ctx.lineTo(-s * 0.9, s * 0.8);
      break;
    case 'dot':
      ctx.arc(0, 0, s, 0, TAU);
      return;
    case 'diamond':
    default:
      ctx.moveTo(0, -s);
      ctx.lineTo(s * 0.7, 0);
      ctx.lineTo(0, s);
      ctx.lineTo(-s * 0.7, 0);
      break;
  }
  ctx.closePath();
}

const sprites = new Map();

/** A pre-lit, pre-glowed copy of a shape, so a frame only blits images. */
function sprite(shape, color, size) {
  const key = `${shape}|${color}|${size}`;
  const cached = sprites.get(key);
  if (cached) return cached;
  if (typeof document === 'undefined') return null;
  const scale = 3;
  const reach = size * 2.6;
  const span = Math.ceil(reach * 2);
  const canvas = document.createElement('canvas');
  canvas.width = span * scale;
  canvas.height = span * scale;
  const c = canvas.getContext('2d');
  c.scale(scale, scale);
  c.translate(span / 2, span / 2);
  const glow = c.createRadialGradient(0, 0, size * 0.2, 0, 0, reach);
  glow.addColorStop(0, rgba(color, 0.55));
  glow.addColorStop(0.45, rgba(color, 0.18));
  glow.addColorStop(1, rgba(color, 0));
  c.fillStyle = glow;
  c.fillRect(-span / 2, -span / 2, span, span);
  shapePath(c, shape, size);
  c.fillStyle = rgba(color, 0.95);
  c.fill();
  c.strokeStyle = 'rgba(255,255,255,0.8)';
  c.lineWidth = 0.7;
  c.stroke();
  const item = { canvas, span };
  sprites.set(key, item);
  return item;
}

function blit(ctx, shape, color, size, x, y, angle, alpha) {
  const item = sprite(shape, color, size);
  if (!item || alpha <= 0.02) return;
  ctx.globalAlpha = Math.min(1, alpha);
  if (angle) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    ctx.drawImage(item.canvas, -item.span / 2, -item.span / 2, item.span, item.span);
    ctx.restore();
  } else {
    ctx.drawImage(item.canvas, x - item.span / 2, y - item.span / 2, item.span, item.span);
  }
}

// MARK: - Static (printed) art

function drawVeins(ctx, art) {
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.globalCompositeOperation = 'lighter';
  for (const vein of art.veins) {
    const strokes = [vein.points, ...vein.branches];
    for (const points of strokes) {
      ctx.beginPath();
      ctx.moveTo(points[0].x, points[0].y);
      for (let i = 1; i < points.length; i += 1) ctx.lineTo(points[i].x, points[i].y);
      ctx.strokeStyle = rgba(vein.color, 0.1);
      ctx.lineWidth = 4.2;
      ctx.stroke();
      ctx.strokeStyle = rgba(vein.color, 0.34);
      ctx.lineWidth = 1.1;
      ctx.stroke();
    }
  }
  ctx.restore();
}

function drawSwooshes(ctx, art) {
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const swoosh of art.swooshes) {
    const first = swoosh.points[0];
    const last = swoosh.points[swoosh.points.length - 1];
    const gradient = ctx.createLinearGradient(first.x, first.y, last.x, last.y);
    gradient.addColorStop(0, rgba(swoosh.colors[0], 0.5));
    gradient.addColorStop(1, rgba(swoosh.colors[1], 0.5));
    const trace = () => {
      ctx.beginPath();
      ctx.moveTo(first.x, first.y);
      for (let i = 1; i < swoosh.points.length; i += 1) ctx.lineTo(swoosh.points[i].x, swoosh.points[i].y);
    };
    trace();
    ctx.strokeStyle = 'rgba(2,3,10,0.5)';
    ctx.lineWidth = swoosh.width + 5;
    ctx.stroke();
    trace();
    ctx.strokeStyle = gradient;
    ctx.lineWidth = swoosh.width;
    ctx.stroke();
    trace();
    ctx.strokeStyle = 'rgba(255,255,255,0.28)';
    ctx.lineWidth = Math.max(1, swoosh.width * 0.18);
    ctx.stroke();
    // A thin racing stripe either side of the band.
    ctx.setLineDash([2, 7]);
    trace();
    ctx.strokeStyle = rgba(swoosh.colors[1], 0.55);
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.setLineDash([]);
  }
  ctx.restore();
}

function drawRibbonBase(ctx, ribbon, theme) {
  const first = ribbon.points[0];
  const last = ribbon.points[ribbon.points.length - 1];
  const gradient = ctx.createLinearGradient(first.x, first.y, last.x, last.y);
  gradient.addColorStop(0, rgba(ribbon.colors[0], 0.62));
  gradient.addColorStop(1, rgba(ribbon.colors[1], 0.62));
  const trace = () => {
    ctx.beginPath();
    ctx.moveTo(first.x, first.y);
    for (let i = 1; i < ribbon.points.length; i += 1) ctx.lineTo(ribbon.points[i].x, ribbon.points[i].y);
  };
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  trace();
  ctx.strokeStyle = rgba(ribbon.colors[0], 0.55);
  ctx.lineWidth = ribbon.width + 3;
  ctx.stroke();
  trace();
  ctx.strokeStyle = '#04050d';
  ctx.lineWidth = ribbon.width + 0.6;
  ctx.stroke();
  trace();
  ctx.strokeStyle = gradient;
  ctx.lineWidth = ribbon.width - 4;
  ctx.stroke();
  trace();
  ctx.strokeStyle = rgba(theme.ink, 0.3);
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.restore();
  // Painted chevrons, all pointing the way the ball travels.
  ctx.save();
  ctx.strokeStyle = rgba(theme.ink, 0.55);
  ctx.lineWidth = 1.5;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const chevron of ribbon.chevrons) {
    ctx.save();
    ctx.translate(chevron.x, chevron.y);
    ctx.rotate(chevron.angle);
    ctx.beginPath();
    ctx.moveTo(-3, -4.5);
    ctx.lineTo(2, 0);
    ctx.lineTo(-3, 4.5);
    ctx.stroke();
    ctx.restore();
  }
  ctx.restore();
}

function drawDimShape(ctx, insert) {
  ctx.save();
  ctx.translate(insert.x, insert.y);
  if (insert.angle) ctx.rotate(insert.angle);
  shapePath(ctx, insert.shape, insert.size);
  ctx.fillStyle = rgba(insert.color, 0.14);
  ctx.fill();
  ctx.strokeStyle = rgba(insert.color, 0.62);
  ctx.lineWidth = 0.9;
  ctx.stroke();
  ctx.restore();
}

/** Veins, swooshes, ribbon lanes, ring dots, insert outlines and bulbs: unlit. */
export function drawArtUnder(ctx, table, art) {
  drawVeins(ctx, art);
  drawSwooshes(ctx, art);
  for (const ribbon of art.ribbons) drawRibbonBase(ctx, ribbon, table.theme);

  if (art.ring) {
    ctx.save();
    ctx.strokeStyle = rgba(table.theme.ink, 0.06);
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    ctx.arc(art.ring.x, art.ring.y, art.ring.r, 0, TAU);
    ctx.stroke();
    for (const dot of art.ring.dots) {
      ctx.fillStyle = rgba(dot.color, 0.3);
      ctx.beginPath();
      ctx.arc(dot.x, dot.y, 2.1, 0, TAU);
      ctx.fill();
      ctx.strokeStyle = rgba(dot.color, 0.7);
      ctx.lineWidth = 0.6;
      ctx.stroke();
    }
    ctx.restore();
  }

  for (const insert of art.inserts) drawDimShape(ctx, insert);

  ctx.save();
  for (const bulb of art.bulbs) {
    ctx.fillStyle = rgba(bulb.color, 0.3);
    ctx.beginPath();
    ctx.arc(bulb.x, bulb.y, 2.1, 0, TAU);
    ctx.fill();
    ctx.strokeStyle = rgba(bulb.color, 0.75);
    ctx.lineWidth = 0.6;
    ctx.stroke();
  }
  ctx.restore();
}

function miniColor(theme, index) {
  return [theme.accent, theme.secondary, theme.primary][index % 3];
}

function drawMiniBase(ctx, table, mini) {
  const color = miniColor(table.theme, mini.index);
  ctx.save();
  ctx.translate(mini.x, mini.y);
  const bezel = ctx.createRadialGradient(-3, -4, 1, 0, 0, mini.r + 4);
  bezel.addColorStop(0, '#59647a');
  bezel.addColorStop(0.55, '#222a3c');
  bezel.addColorStop(1, '#080c15');
  ctx.fillStyle = bezel;
  ctx.beginPath();
  ctx.arc(0, 0, mini.r + 3.5, 0, TAU);
  ctx.fill();
  ctx.strokeStyle = rgba(color, 0.8);
  ctx.lineWidth = 1;
  ctx.stroke();
  const skirt = ctx.createRadialGradient(-2.5, -3, 0.5, 0, 0, mini.r - 1);
  skirt.addColorStop(0, rgba('#ffffff', 0.9));
  skirt.addColorStop(0.3, color);
  skirt.addColorStop(1, rgba(color, 0.35));
  ctx.fillStyle = skirt;
  ctx.beginPath();
  ctx.arc(0, 0, mini.r - 2.5, 0, TAU);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.55)';
  ctx.lineWidth = 0.7;
  ctx.stroke();
  // Radial petals on the cap.
  ctx.strokeStyle = 'rgba(5,7,14,0.5)';
  ctx.lineWidth = 0.9;
  for (let k = 0; k < 6; k += 1) {
    const angle = (k / 6) * TAU + mini.index;
    ctx.beginPath();
    ctx.moveTo(Math.cos(angle) * 2.5, Math.sin(angle) * 2.5);
    ctx.lineTo(Math.cos(angle) * (mini.r - 3.5), Math.sin(angle) * (mini.r - 3.5));
    ctx.stroke();
  }
  ctx.fillStyle = 'rgba(255,255,255,0.8)';
  ctx.beginPath();
  ctx.arc(-1.8, -2, 1.7, 0, TAU);
  ctx.fill();
  ctx.restore();
}

function drawPostBase(ctx, table, item) {
  const color = table.theme.bumperC;
  const r = item.r || 6;
  ctx.save();
  ctx.translate(item.x, item.y);
  ctx.fillStyle = 'rgba(0,0,0,0.45)';
  ctx.beginPath();
  ctx.arc(1.2, 1.8, r + 1.5, 0, TAU);
  ctx.fill();
  const rubber = ctx.createRadialGradient(-2, -2.5, 0.5, 0, 0, r + 1.5);
  rubber.addColorStop(0, rgba('#ffffff', 0.85));
  rubber.addColorStop(0.25, color);
  rubber.addColorStop(1, rgba(color, 0.4));
  ctx.fillStyle = rubber;
  ctx.beginPath();
  ctx.arc(0, 0, r + 0.5, 0, TAU);
  ctx.fill();
  ctx.strokeStyle = 'rgba(8,10,18,0.7)';
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.fillStyle = '#10131f';
  ctx.beginPath();
  ctx.arc(0, 0, r * 0.38, 0, TAU);
  ctx.fill();
  ctx.restore();
}

function drawStarBase(ctx, table, star) {
  const color = table.theme.accent;
  ctx.save();
  ctx.translate(star.x, star.y);
  ctx.fillStyle = 'rgba(4,6,14,0.7)';
  ctx.beginPath();
  ctx.arc(0, 0, star.r - 1, 0, TAU);
  ctx.fill();
  ctx.strokeStyle = rgba(color, 0.55);
  ctx.lineWidth = 0.9;
  ctx.stroke();
  shapePath(ctx, 'star', star.r - 3);
  ctx.fillStyle = rgba(color, 0.16);
  ctx.fill();
  ctx.strokeStyle = rgba(color, 0.7);
  ctx.lineWidth = 0.8;
  ctx.stroke();
  ctx.restore();
}

/** Minis, rubber posts and star rollovers: the unlit hardware. */
export function drawArtHardware(ctx, table) {
  for (const star of table.elements.stars || []) drawStarBase(ctx, table, star);
  for (const item of table.elements.posts || []) drawPostBase(ctx, table, item);
  for (const mini of table.elements.minis || []) drawMiniBase(ctx, table, mini);
}

// MARK: - Dynamic (lit) art

/** 0..1 for one insert at one moment. `show` (0..1) is the light show. */
export function insertLevel(insert, count, time, show) {
  const mode = insert.cluster % 3;
  const speed = 0.55 + show * 1.9;
  let level;
  if (mode === 0) {
    const p = mod1(time * speed - insert.order / Math.max(4, count));
    level = p < 0.34 ? 1 - p / 0.34 : 0;
  } else if (mode === 1) {
    level = (Math.floor(time * (1.5 + show * 3)) + insert.order) % 2 === 0 ? 0.85 : 0;
  } else {
    const p = mod1(-time * speed - insert.order / Math.max(4, count));
    level = p < 0.34 ? 1 - p / 0.34 : 0;
  }
  if (show > 0) level = Math.max(level, show * (0.45 + 0.55 * Math.sin(time * 13 + insert.order * 1.7) ** 2));
  return level;
}

function cycleColor(theme, base, time, show, order) {
  if (show < 0.35) return base;
  const palette = [theme.primary, theme.secondary, theme.accent];
  return palette[Math.floor(time * 5 + order) % 3];
}

function drawRibbonLights(ctx, art, time, show) {
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const ribbon of art.ribbons) {
    const count = ribbon.points.length;
    const comets = 3;
    for (let k = 0; k < comets; k += 1) {
      const head = mod1(time * (0.28 + show * 0.5) + k / comets + (ribbon.side === 'left' ? 0 : 0.17));
      const at = Math.floor(head * (count - 1));
      const tail = 7;
      for (let i = 0; i < tail; i += 1) {
        const a = ribbon.points[Math.max(0, at - i - 1)];
        const b = ribbon.points[Math.max(0, at - i)];
        const fade = 1 - i / tail;
        ctx.strokeStyle = rgba(ribbon.colors[k % 2], 0.85 * fade);
        ctx.lineWidth = 8 * fade + 1;
        ctx.globalAlpha = 0.55;
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
      }
    }
  }
  ctx.restore();
}

/** Marquee bulbs, ring chase, inserts and ribbon comets for one frame. */
export function drawArtLights(ctx, table, art, scene, time, effects) {
  const theme = table.theme;
  const show = clamp((effects.show || 0) + (scene.multiball ? 0.55 : 0) + (scene.coreCharged ? 0.3 : 0), 0, 1);
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';

  drawRibbonLights(ctx, art, time, show);

  const bulbSpeed = 7 + show * 14;
  for (const bulb of art.bulbs) {
    const phase = mod1(time * bulbSpeed / 24 - bulb.order / 6);
    const level = phase < 0.5 ? 1 : show > 0 ? 0.35 + show * 0.4 : 0;
    blit(ctx, 'dot', cycleColor(theme, bulb.color, time, show, bulb.order), 2.2, bulb.x, bulb.y, 0, level * 0.9);
  }

  if (art.ring) {
    const total = art.ring.dots.length;
    for (const dot of art.ring.dots) {
      const p = mod1(time * (0.42 + show * 1.2) - dot.order / total);
      const level = p < 0.28 ? 1 - p / 0.28 : 0;
      const floor = show > 0 ? show * 0.6 : 0;
      blit(ctx, 'dot', cycleColor(theme, dot.color, time, show, dot.order), 2.4, dot.x, dot.y, 0, Math.max(level, floor) * 0.95);
    }
  }

  const count = art.inserts.length;
  for (const insert of art.inserts) {
    const level = insertLevel(insert, count, time, show);
    if (level <= 0.03) continue;
    blit(ctx, insert.shape, cycleColor(theme, insert.color, time, show, insert.order), insert.size, insert.x, insert.y, insert.angle, level * 0.92);
  }

  ctx.globalAlpha = 1;
  ctx.restore();
}

/** Mini bumper flashes and lit rollover stars. */
export function drawArtHardwareLights(ctx, table, scene, time, effects) {
  const theme = table.theme;
  for (const mini of table.elements.minis || []) {
    const color = miniColor(theme, mini.index);
    const pulse = effects.bumperPulse.get(mini.id) || 0;
    const idle = 0.16 + Math.sin(time * 2.6 + mini.index * 2.1) * 0.06;
    const strength = idle + pulse * 1.5;
    ctx.save();
    ctx.translate(mini.x, mini.y);
    ctx.globalCompositeOperation = 'lighter';
    const reach = mini.r + 12 + pulse * 12;
    const glow = ctx.createRadialGradient(0, 0, mini.r - 4, 0, 0, reach);
    glow.addColorStop(0, rgba(color, 0.4 * strength));
    glow.addColorStop(1, rgba(color, 0));
    ctx.fillStyle = glow;
    ctx.fillRect(-reach, -reach, reach * 2, reach * 2);
    ctx.strokeStyle = rgba(color, Math.min(1, 0.3 + pulse * 1.1));
    ctx.lineWidth = 1.1 + pulse * 1.6;
    ctx.beginPath();
    ctx.arc(0, 0, mini.r + 3 + pulse * 7, 0, TAU);
    ctx.stroke();
    ctx.restore();
  }

  const stars = table.elements.stars || [];
  if (!stars.length) return;
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  stars.forEach((star, index) => {
    const lit = scene.starsLit && scene.starsLit.has(star.id);
    // Unlit stars twinkle in turn so the player can see where to roll.
    const twinkle = mod1(time * 0.6 - index / stars.length) < 0.2 ? 0.55 : 0;
    const level = lit ? 0.82 + Math.sin(time * 6 + index) * 0.15 : twinkle;
    blit(ctx, 'star', theme.accent, star.r - 3, star.x, star.y, 0, level);
  });
  ctx.globalAlpha = 1;
  ctx.restore();
}
