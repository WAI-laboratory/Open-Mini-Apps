/**
 * Night Street — Canvas 2D pseudo-3D renderer. No WebGL, no assets.
 *
 * The camera walks down an endless neon street. Ground slices, building
 * walls, windows, signs, lanterns, lamps and cars are all projected from
 * world coordinates every frame, then mixed toward a purple night haze.
 */
import {
  CHUNK,
  FOG_COLOR,
  FOG_RANGE,
  FOG_START,
  ROAD_HALF,
  STREET_HALF,
  advanceDrop,
  cameraSpace,
  chunkRange,
  clamp,
  createDrops,
  generateChunk,
  mixHex,
  mod,
  mulberry32,
  projectCam,
  projectWorld,
  rgba,
  shadeHex,
  viewMetrics,
  windowRect,
  hashString,
} from './street.js';

const NEAR = 0.14;
const FONT_STACK = '"Avenir Next", "Apple SD Gothic Neo", "Noto Sans KR", ui-rounded, system-ui, sans-serif';

// ------------------------------------------------------------ small helpers

function clipNear(pts) {
  const out = [];
  for (let i = 0; i < pts.length; i += 1) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    const aIn = a[2] >= NEAR;
    const bIn = b[2] >= NEAR;
    if (aIn) out.push(a);
    if (aIn !== bIn) {
      const t = (NEAR - a[2]) / (b[2] - a[2]);
      out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, NEAR]);
    }
  }
  return out;
}

function roundRectPath(ctx, x, y, w, h, r) {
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

export function create2dRenderer(canvas) {
  const ctx = canvas.getContext('2d');
  let width = 0;
  let height = 0;
  let dpr = 0;
  let cache = new Map();
  let cacheSeed = '';
  let stars = [];
  let drops = [];

  function resize() {
    const rect = canvas.getBoundingClientRect();
    const nextW = Math.max(1, Math.round(rect.width || 390));
    const nextH = Math.max(1, Math.round(rect.height || 844));
    const nextDpr = Math.min(2, (typeof window !== 'undefined' && window.devicePixelRatio) || 1);
    if (nextW === width && nextH === height && nextDpr === dpr) return;
    const hadSize = width > 0;
    width = nextW;
    height = nextH;
    dpr = nextDpr;
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (!hadSize || drops.length === 0) drops = createDrops(110, width, height, 7);
  }

  function starsFor(seed) {
    const rng = mulberry32(hashString(`${seed}:stars`) ^ 0x9e3779b9);
    const list = [];
    for (let i = 0; i < 130; i += 1) {
      list.push({
        az: -1.3 + rng() * 2.6,
        el: 0.06 + rng() * 0.78,
        alpha: 0.25 + rng() * 0.65,
        size: 0.8 + rng() * 1.5,
        phase: rng() * 6.283,
        tw: 0.6 + rng() * 1.8,
      });
    }
    return list;
  }

  function chunkAt(seed, index) {
    const key = `${seed}:${index}`;
    let chunk = cache.get(key);
    if (!chunk) {
      chunk = generateChunk(seed, index);
      cache.set(key, chunk);
    }
    return chunk;
  }

  // ------------------------------------------------------------ primitives

  function fillWorldQuad(metrics, cam, pts, style) {
    const camPts = pts.map((p) => cameraSpace(cam, p[0], p[1], p[2]));
    const clipped = clipNear(camPts);
    if (clipped.length < 3) return;
    ctx.beginPath();
    for (let i = 0; i < clipped.length; i += 1) {
      const [sx, sy] = projectCam(metrics, clipped[i]);
      if (i === 0) ctx.moveTo(sx, sy);
      else ctx.lineTo(sx, sy);
    }
    ctx.closePath();
    ctx.fillStyle = style;
    ctx.fill();
  }

  function fillWorldQuads(metrics, cam, quads, style) {
    ctx.beginPath();
    let any = false;
    for (const pts of quads) {
      const clipped = clipNear(pts.map((p) => cameraSpace(cam, p[0], p[1], p[2])));
      if (clipped.length < 3) continue;
      any = true;
      for (let i = 0; i < clipped.length; i += 1) {
        const [sx, sy] = projectCam(metrics, clipped[i]);
        if (i === 0) ctx.moveTo(sx, sy);
        else ctx.lineTo(sx, sy);
      }
      ctx.closePath();
    }
    if (!any) return;
    ctx.fillStyle = style;
    ctx.fill();
  }

  function wallQuad(side, y0, y1, z0, z1, x = STREET_HALF) {
    const wx = side * x;
    return [
      [wx, y0, z0],
      [wx, y1, z0],
      [wx, y1, z1],
      [wx, y0, z1],
    ];
  }

  function reflection(metrics, cam, x, z, color, strength) {
    const p = projectWorld(cam, width, height, x, 0.02, z);
    if (!p || p.depth < 0.8 || p.depth > 80) return;
    const fogT = clamp((p.depth - FOG_START) / FOG_RANGE, 0, 0.9);
    const baseW = 0.62 * p.scale;
    const totalH = 3.6 * p.scale;
    const bars = 9;
    const fade = strength * (1 - fogT);
    for (let i = 0; i < bars; i += 1) {
      const t = i / (bars - 1);
      const wobble = 0.7 + 0.3 * Math.sin(i * 2.3 + p.depth * 1.7 + x * 3.1);
      const w = baseW * (1 - t * 0.3) * wobble;
      const alpha = 0.3 * fade * Math.pow(1 - t, 1.7);
      if (alpha < 0.008) continue;
      ctx.fillStyle = rgba(color, alpha);
      ctx.fillRect(p.x - w / 2, p.y + t * totalH, w, (totalH / bars) * 0.8);
    }
  }

  // ------------------------------------------------------------ sky

  function drawSky(metrics, cam, time) {
    const horizon = metrics.horizon;
    const sky = ctx.createLinearGradient(0, 0, 0, horizon);
    sky.addColorStop(0, '#04050e');
    sky.addColorStop(0.5, '#0d0b26');
    sky.addColorStop(1, '#281643');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, width, horizon + 1);
    ctx.fillStyle = '#0b0a17';
    ctx.fillRect(0, horizon, width, height - horizon);

    const glow = ctx.createRadialGradient(metrics.cx, horizon, 0, metrics.cx, horizon, width * 0.95);
    glow.addColorStop(0, 'rgba(255,92,170,0.3)');
    glow.addColorStop(0.38, 'rgba(130,70,210,0.17)');
    glow.addColorStop(1, 'rgba(60,30,120,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, width, horizon + 1);

    for (const star of stars) {
      let d = star.az - cam.yaw * 0.9;
      while (d > Math.PI) d -= Math.PI * 2;
      while (d < -Math.PI) d += Math.PI * 2;
      if (Math.abs(d) > 1.15) continue;
      const sx = metrics.cx + Math.tan(d) * metrics.f * 0.8;
      const sy = horizon - star.el * metrics.f;
      if (sy < -4 || sy > horizon) continue;
      const twinkle = 0.55 + 0.45 * Math.sin(time * star.tw + star.phase);
      ctx.fillStyle = `rgba(214,224,255,${(star.alpha * twinkle).toFixed(3)})`;
      ctx.fillRect(sx, sy, star.size, star.size);
    }

    let moonD = 0.24 - cam.yaw;
    while (moonD > Math.PI) moonD -= Math.PI * 2;
    while (moonD < -Math.PI) moonD += Math.PI * 2;
    if (Math.abs(moonD) < 1.15) {
      const mx = metrics.cx + Math.tan(moonD) * metrics.f * 0.8;
      const my = horizon - 0.27 * metrics.f;
      const r = Math.max(14, metrics.f * 0.052);
      const halo = ctx.createRadialGradient(mx, my, r * 0.4, mx, my, r * 6);
      halo.addColorStop(0, 'rgba(240,236,214,0.3)');
      halo.addColorStop(1, 'rgba(240,236,214,0)');
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.arc(mx, my, r * 6, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#f1ecd8';
      ctx.beginPath();
      ctx.arc(mx, my, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(190,184,160,0.35)';
      ctx.beginPath();
      ctx.arc(mx - r * 0.3, my - r * 0.22, r * 0.24, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(mx + r * 0.32, my + r * 0.28, r * 0.16, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // ------------------------------------------------------------ ground

  function drawGround(metrics, cam, seed) {
    let z = cam.z + 0.6;
    const zEnd = cam.z + 118;
    while (z < zEnd) {
      const step = 1.1 + (z - cam.z) * 0.075;
      const z1 = Math.min(z + step, zEnd);
      const d = (z + z1) / 2 - cam.z;
      const fogT = clamp((d - FOG_START) / FOG_RANGE, 0, 0.94);

      fillWorldQuad(metrics, cam, [[-ROAD_HALF, 0, z], [ROAD_HALF, 0, z], [ROAD_HALF, 0, z1], [-ROAD_HALF, 0, z1]], mixHex('#151622', FOG_COLOR, fogT));
      for (const side of [-1, 1]) {
        fillWorldQuad(
          metrics,
          cam,
          [
            [side * ROAD_HALF, 0, z],
            [side * (STREET_HALF + 4), 0, z],
            [side * (STREET_HALF + 4), 0, z1],
            [side * ROAD_HALF, 0, z1],
          ],
          mixHex('#242539', FOG_COLOR, fogT),
        );
        fillWorldQuad(
          metrics,
          cam,
          [
            [side * ROAD_HALF, 0.01, z],
            [side * (ROAD_HALF + 0.16), 0.01, z],
            [side * (ROAD_HALF + 0.16), 0.01, z1],
            [side * ROAD_HALF, 0.01, z1],
          ],
          mixHex('#3d3f5c', FOG_COLOR, fogT),
        );
        const edge = side * (ROAD_HALF - 0.24);
        fillWorldQuads(
          metrics,
          cam,
          [[[edge - 0.05, 0.02, z], [edge + 0.05, 0.02, z], [edge + 0.05, 0.02, z1], [edge - 0.05, 0.02, z1]]],
          mixHex('#a9b1cd', FOG_COLOR, fogT),
        );
      }
      z = z1;
    }

    // dashed centre line
    const period = 6;
    let dash = Math.floor(cam.z / period) * period;
    for (; dash < cam.z + 100; dash += period) {
      const a = Math.max(dash + 1, cam.z + 0.6);
      const b = dash + 3.5;
      if (b <= a) continue;
      const d = (a + b) / 2 - cam.z;
      const fogT = clamp((d - FOG_START) / FOG_RANGE, 0, 0.94);
      fillWorldQuad(
        metrics,
        cam,
        [[-0.085, 0.02, a], [0.085, 0.02, a], [0.085, 0.02, b], [-0.085, 0.02, b]],
        mixHex('#d9b34c', FOG_COLOR, fogT),
      );
    }

    // zebra crossings where the chunk grid says so
    for (const index of chunkRange(cam.z)) {
      const chunk = chunkAt(seed, index);
      if (!chunk.crosswalk) continue;
      const zBase = index * CHUNK + 0.6;
      const d = zBase - cam.z;
      if (d < 0.4 || d > 96) continue;
      const fogT = clamp((d - FOG_START) / FOG_RANGE, 0, 0.94);
      const color = mixHex('#c7cbe3', FOG_COLOR, fogT);
      const quads = [];
      for (let x = -2.6; x <= 2.1; x += 1.04) {
        quads.push([
          [x, 0.025, zBase],
          [x + 0.56, 0.025, zBase],
          [x + 0.56, 0.025, zBase + 3.0],
          [x, 0.025, zBase + 3.0],
        ]);
      }
      fillWorldQuads(metrics, cam, quads, color);
    }
  }

  // ------------------------------------------------------------ buildings and signs

  function drawBuilding(metrics, cam, spec, fogT) {
    const side = spec.side;
    const wallX = side * STREET_HALF;
    const base = mixHex(spec.facade, FOG_COLOR, fogT);

    // Street-facing wall and the near end face.
    fillWorldQuad(metrics, cam, wallQuad(side, 0, spec.height, spec.z0, spec.z1), shadeHex(base, side === -1 ? 1.08 : 0.88));
    const outerX = side * (STREET_HALF + 8);
    fillWorldQuad(
      metrics,
      cam,
      [[wallX, 0, spec.z0], [outerX, 0, spec.z0], [outerX, spec.height, spec.z0], [wallX, spec.height, spec.z0]],
      shadeHex(base, 0.62),
    );
    // Roofline trim
    fillWorldQuad(metrics, cam, wallQuad(side, spec.height - 0.18, spec.height, spec.z0, spec.z1, STREET_HALF - 0.01), shadeHex(base, 1.35));

    // Ground-floor shopfront.
    const shopZ0 = spec.z0 + 0.8;
    const shopZ1 = spec.z1 - 0.8;
    if (shopZ1 - shopZ0 > 1.5) {
      if (spec.shopColor) {
        fillWorldQuad(metrics, cam, wallQuad(side, 0.45, 2.55, shopZ0, shopZ1), mixHex(shadeHex(spec.shopColor, 0.9), FOG_COLOR, fogT * 0.7));
        fillWorldQuad(metrics, cam, wallQuad(side, 2.2, 2.55, shopZ0, shopZ1), mixHex(shadeHex(spec.shopColor, 1.12), FOG_COLOR, fogT * 0.55));
        fillWorldQuad(metrics, cam, wallQuad(side, 0.45, 0.8, shopZ0, shopZ1), mixHex(shadeHex(spec.shopColor, 0.55), FOG_COLOR, fogT * 0.8));
        const mullions = Math.max(1, Math.round((shopZ1 - shopZ0) / 1.9));
        for (let i = 1; i < mullions; i += 1) {
          const z = shopZ0 + ((shopZ1 - shopZ0) * i) / mullions;
          fillWorldQuad(metrics, cam, wallQuad(side, 0.45, 2.55, z - 0.07, z + 0.07), mixHex('#0b0d17', FOG_COLOR, fogT));
        }
      } else {
        fillWorldQuad(metrics, cam, wallQuad(side, 0.45, 2.55, shopZ0, shopZ1), mixHex('#141726', FOG_COLOR, fogT));
        for (let y = 0.75; y < 2.5; y += 0.34) {
          fillWorldQuad(metrics, cam, wallQuad(side, y, y + 0.06, shopZ0, shopZ1), mixHex('#1f2337', FOG_COLOR, fogT));
        }
      }
    }

    // Striped awning jutting into the street.
    if (spec.awning && shopZ1 - shopZ0 > 1.5) {
      const edgeX = side * (STREET_HALF - 1.15);
      const awningColor = mixHex(shadeHex(spec.awning, 0.88), FOG_COLOR, fogT * 0.85);
      fillWorldQuad(
        metrics,
        cam,
        [
          [wallX, 2.95, shopZ0],
          [edgeX, 2.5, shopZ0],
          [edgeX, 2.5, shopZ1],
          [wallX, 2.95, shopZ1],
        ],
        awningColor,
      );
      fillWorldQuad(
        metrics,
        cam,
        [
          [edgeX, 2.34, shopZ0],
          [edgeX, 2.5, shopZ0],
          [edgeX, 2.5, shopZ1],
          [edgeX, 2.34, shopZ1],
        ],
        shadeHex(awningColor, 0.7),
      );
    }

    // Windows, batched by colour so each building is only a few fills.
    const groups = new Map();
    for (const win of spec.windows) {
      const color = win.color ? mixHex(win.color, FOG_COLOR, fogT * 0.45) : mixHex('#090b16', FOG_COLOR, fogT);
      let group = groups.get(color);
      if (!group) {
        group = [];
        groups.set(color, group);
      }
      const rect = windowRect(spec, win.c, win.r);
      group.push(wallQuad(side, rect.y - rect.h / 2, rect.y + rect.h / 2, rect.z - rect.w / 2, rect.z + rect.w / 2));
    }
    for (const [color, quads] of groups) fillWorldQuads(metrics, cam, quads, color);

    // Rooftop tank box.
    if (spec.roofBox) {
      const box = spec.roofBox;
      const bz0 = box.z - box.w / 2;
      const bz1 = box.z + box.w / 2;
      const topY = spec.height + box.h;
      fillWorldQuad(
        metrics,
        cam,
        [[wallX, spec.height, bz0], [wallX, topY, bz0], [wallX, topY, bz1], [wallX, spec.height, bz1]],
        shadeHex(base, 0.8),
      );
      fillWorldQuad(
        metrics,
        cam,
        [[wallX, spec.height, bz0], [wallX + side * box.w, spec.height, bz0], [wallX + side * box.w, topY, bz0], [wallX, topY, bz0]],
        shadeHex(base, 0.55),
      );
    }
  }

  function drawSign(metrics, cam, spec, sign, fogT, time) {
    if (fogT > 0.88) return;
    const side = spec.side;
    const p = projectWorld(cam, width, height, side * (STREET_HALF - 0.55), sign.y, sign.z);
    if (!p || p.depth < 1.1 || p.depth > 78) return;
    const fade = clamp(1 - fogT * 1.05, 0, 1);
    if (fade < 0.06) return;
    const fontPx = Math.max(7, 0.72 * p.scale);
    const flicker = 0.82 + 0.18 * Math.sin(time * 2.6 + sign.z * 0.71);

    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.globalAlpha = fade;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `800 ${fontPx}px ${FONT_STACK}`;

    if (sign.vertical) {
      const chars = [...sign.text];
      const lineH = fontPx * 1.04;
      const boxW = fontPx * 1.24;
      const boxH = chars.length * lineH + fontPx * 0.34;
      roundRectPath(ctx, -boxW / 2, -boxH / 2, boxW, boxH, fontPx * 0.24);
      ctx.fillStyle = 'rgba(7,8,17,0.82)';
      ctx.fill();
      ctx.strokeStyle = rgba(sign.color, 0.65 * flicker);
      ctx.lineWidth = Math.max(1, fontPx * 0.055);
      ctx.stroke();
      ctx.shadowColor = sign.color;
      ctx.shadowBlur = fontPx * 0.85 * flicker;
      ctx.fillStyle = sign.color;
      const top = -boxH / 2 + fontPx * 0.17;
      chars.forEach((ch, i) => ctx.fillText(ch, 0, top + lineH * (i + 0.5)));
    } else {
      const textW = ctx.measureText(sign.text).width;
      const boxW = textW + fontPx * 0.9;
      const boxH = fontPx * 1.44;
      roundRectPath(ctx, -boxW / 2, -boxH / 2, boxW, boxH, fontPx * 0.3);
      ctx.fillStyle = 'rgba(7,8,17,0.82)';
      ctx.fill();
      ctx.strokeStyle = rgba(sign.color, 0.65 * flicker);
      ctx.lineWidth = Math.max(1, fontPx * 0.055);
      ctx.stroke();
      ctx.shadowColor = sign.color;
      ctx.shadowBlur = fontPx * 0.85 * flicker;
      ctx.fillStyle = sign.color;
      ctx.fillText(sign.text, 0, fontPx * 0.05);
    }
    ctx.restore();
  }

  function drawLamp(metrics, cam, lamp, fogT) {
    if (fogT > 0.9) return;
    const side = lamp.side;
    const x = side * (STREET_HALF - 0.42);
    const base = projectWorld(cam, width, height, x, 0, lamp.z);
    const top = projectWorld(cam, width, height, x, 4.7, lamp.z);
    const head = projectWorld(cam, width, height, x - side * 1.0, 5.05, lamp.z);
    if (!base || !top || !head || base.depth > 88) return;
    const fade = clamp(1 - fogT, 0, 1);
    ctx.strokeStyle = mixHex('#181b2c', FOG_COLOR, fogT);
    ctx.lineCap = 'round';
    ctx.lineWidth = Math.max(1.4, 0.12 * base.scale);
    ctx.beginPath();
    ctx.moveTo(base.x, base.y);
    ctx.lineTo(top.x, top.y);
    ctx.lineTo(head.x, head.y);
    ctx.stroke();

    const r = Math.max(10, 2.9 * head.scale);
    const glow = ctx.createRadialGradient(head.x, head.y, 0, head.x, head.y, r);
    glow.addColorStop(0, rgba('#ffe2a8', 0.9 * fade));
    glow.addColorStop(0.2, rgba('#ffb85c', 0.42 * fade));
    glow.addColorStop(1, rgba('#ffb85c', 0));
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(head.x, head.y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = rgba('#fff6dc', 0.95 * fade);
    ctx.beginPath();
    ctx.arc(head.x, head.y, Math.max(1.4, 0.2 * head.scale), 0, Math.PI * 2);
    ctx.fill();
  }

  function drawLanterns(metrics, cam, chunk, fogT, time) {
    if (fogT > 0.85) return;
    const z = chunk.index * CHUNK + CHUNK * 0.5;
    const phase = mod(chunk.index, 5);
    const yL = 6.2 + phase * 0.35;
    const yR = 6.5 + mod(chunk.index * 3, 4) * 0.3;
    const samples = 12;
    const points = [];
    for (let i = 0; i <= samples; i += 1) {
      const t = i / samples;
      const x = -STREET_HALF + 0.1 + (STREET_HALF * 2 - 0.2) * t;
      const y = yL + (yR - yL) * t - 1.15 * 4 * t * (1 - t);
      const p = projectWorld(cam, width, height, x, y, z);
      if (p) points.push(p);
    }
    if (points.length < 4) return;
    const fade = clamp(1 - fogT, 0, 1);
    ctx.strokeStyle = rgba('#3a3352', 0.85 * fade);
    ctx.lineWidth = Math.max(1, 0.04 * points[0].scale);
    ctx.beginPath();
    points.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
    ctx.stroke();

    const colors = ['#ffd27a', '#ff8f6b', '#9fe8ff'];
    for (let i = 1; i <= 5; i += 1) {
      const t = i / 6;
      const x = -STREET_HALF + 0.1 + (STREET_HALF * 2 - 0.2) * t;
      const y = yL + (yR - yL) * t - 1.15 * 4 * t * (1 - t) - 0.18;
      const p = projectWorld(cam, width, height, x, y, z);
      if (!p) continue;
      const color = colors[(i + chunk.index + 30) % colors.length];
      const blink = 0.75 + 0.25 * Math.sin(time * 2.2 + i * 1.7 + chunk.index);
      const r = Math.max(5, 0.62 * p.scale);
      const glow = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, r);
      glow.addColorStop(0, rgba(color, 0.85 * fade * blink));
      glow.addColorStop(0.35, rgba(color, 0.35 * fade * blink));
      glow.addColorStop(1, rgba(color, 0));
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = rgba('#fff6e0', 0.85 * fade);
      ctx.beginPath();
      ctx.arc(p.x, p.y, Math.max(1.2, 0.15 * p.scale), 0, Math.PI * 2);
      ctx.fill();
    }
  }

  function drawVending(metrics, cam, vending, fogT) {
    if (fogT > 0.88) return;
    const side = vending.side;
    const wallX = side * STREET_HALF;
    const frontX = side * (STREET_HALF - 0.78);
    const z0 = vending.z - 0.46;
    const z1 = vending.z + 0.46;
    fillWorldQuad(metrics, cam, [[frontX, 0.04, z0], [wallX, 0.04, z0], [wallX, 1.98, z0], [frontX, 1.98, z0]], mixHex('#0b0e19', FOG_COLOR, fogT));
    fillWorldQuad(metrics, cam, [[frontX, 1.98, z0], [frontX, 1.98, z1], [wallX, 1.98, z1], [wallX, 1.98, z0]], mixHex('#151a2c', FOG_COLOR, fogT));
    fillWorldQuad(
      metrics,
      cam,
      [
        [frontX - side * 0.02, 0.08, z0 + 0.05],
        [frontX - side * 0.02, 1.92, z0 + 0.05],
        [frontX - side * 0.02, 1.92, z1 - 0.05],
        [frontX - side * 0.02, 0.08, z1 - 0.05],
      ],
      mixHex('#111524', FOG_COLOR, fogT),
    );
    fillWorldQuad(
      metrics,
      cam,
      [
        [frontX - side * 0.03, 0.5, z0 + 0.13],
        [frontX - side * 0.03, 1.82, z0 + 0.13],
        [frontX - side * 0.03, 1.82, z1 - 0.13],
        [frontX - side * 0.03, 0.5, z1 - 0.13],
      ],
      mixHex(vending.color, FOG_COLOR, fogT * 0.4),
    );
    const p = projectWorld(cam, width, height, frontX, 1.2, vending.z);
    if (p) {
      const r = Math.max(8, 2.0 * p.scale);
      const glow = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, r);
      const fade = clamp(1 - fogT, 0, 1);
      glow.addColorStop(0, rgba(vending.color, 0.38 * fade));
      glow.addColorStop(1, rgba(vending.color, 0));
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  function drawChunk(metrics, cam, chunk, time) {
    const centerZ = chunk.index * CHUNK + CHUNK / 2;
    const dist = centerZ - cam.z;
    if (dist < -CHUNK * 1.2) return;
    const fogT = clamp((dist - FOG_START) / FOG_RANGE, 0, 0.94);

    // Light smears on the wet road first.
    if (chunk.lamp) reflection(metrics, cam, chunk.lamp.side * (ROAD_HALF - 0.55), chunk.lamp.z, '#ffb85c', 1);
    for (const side of [-1, 1]) {
      const spec = side < 0 ? chunk.left : chunk.right;
      for (const sign of spec.signs) reflection(metrics, cam, side * (ROAD_HALF - 0.35), sign.z, sign.color, 0.9);
      if (spec.shopColor) reflection(metrics, cam, side * (ROAD_HALF - 0.15), (spec.z0 + spec.z1) / 2, spec.shopColor, 0.5);
    }
    if (chunk.vending) reflection(metrics, cam, chunk.vending.side * (ROAD_HALF - 0.4), chunk.vending.z, chunk.vending.color, 0.8);

    drawBuilding(metrics, cam, chunk.left, fogT);
    drawBuilding(metrics, cam, chunk.right, fogT);
    if (chunk.vending) drawVending(metrics, cam, chunk.vending, fogT);
    if (chunk.lamp) drawLamp(metrics, cam, chunk.lamp, fogT);
    for (const spec of [chunk.left, chunk.right]) {
      for (const sign of spec.signs) drawSign(metrics, cam, spec, sign, fogT, time);
    }
    if (chunk.lanterns) drawLanterns(metrics, cam, chunk, fogT, time);
  }

  // ------------------------------------------------------------ traffic

  function drawCars(metrics, cam, time) {
    const cars = [
      { x: -1.55, dir: -1, speed: 7.6, offset: 24, period: 118, body: '#1c2034', light: '#fff0b8' },
      { x: 1.6, dir: 1, speed: 6.4, offset: 82, period: 126, body: '#2b1c2b', light: '#ff4448' },
      { x: 1.7, dir: 1, speed: 5.4, offset: 14, period: 134, body: '#16283a', light: '#ff4448' },
    ];
    for (const car of cars) {
      const rel = mod(car.offset + car.dir * car.speed * time + 10, car.period) - 10;
      if (rel < 1.2 || rel > 72) continue;
      const p = projectWorld(cam, width, height, car.x, 0.02, cam.z + rel);
      if (!p) continue;
      const s = p.scale;
      const w = 1.8 * s;
      const h = 1.45 * s;
      const fade = clamp(1 - rel / 74, 0.12, 1);
      const bottom = p.y;
      ctx.save();
      ctx.globalAlpha = fade;

      const bodyY = bottom - h * 0.7;
      roundRectPath(ctx, p.x - w / 2, bodyY, w, h * 0.56, w * 0.1);
      ctx.fillStyle = car.body;
      ctx.fill();
      roundRectPath(ctx, p.x - w * 0.34, bottom - h, w * 0.68, h * 0.4, w * 0.1);
      ctx.fillStyle = shadeHex(car.body, 1.35);
      ctx.fill();
      roundRectPath(ctx, p.x - w * 0.28, bottom - h * 0.94, w * 0.56, h * 0.24, w * 0.07);
      ctx.fillStyle = car.dir < 0 ? 'rgba(160,210,255,0.32)' : 'rgba(255,120,160,0.16)';
      ctx.fill();

      const lightY = bottom - h * 0.42;
      const lightR = Math.max(2, h * 0.1);
      for (const sgn of [-1, 1]) {
        const lx = p.x + sgn * w * 0.33;
        const r = lightR * 4.2;
        const glow = ctx.createRadialGradient(lx, lightY, 0, lx, lightY, r);
        glow.addColorStop(0, rgba(car.light, 0.85));
        glow.addColorStop(1, rgba(car.light, 0));
        ctx.fillStyle = glow;
        ctx.beginPath();
        ctx.arc(lx, lightY, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = car.light;
        ctx.beginPath();
        ctx.arc(lx, lightY, lightR, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
      reflection(metrics, cam, car.x + 0.8, cam.z + rel + 0.5, car.light, 0.75 * fade);
    }
  }

  function drawRain(dt) {
    ctx.save();
    ctx.strokeStyle = 'rgba(172,196,255,0.16)';
    ctx.lineWidth = 1.2;
    ctx.lineCap = 'round';
    ctx.beginPath();
    for (const drop of drops) {
      advanceDrop(drop, dt, width, height);
      ctx.moveTo(drop.x + drop.len * 0.28, drop.y);
      ctx.lineTo(drop.x, drop.y + drop.len);
    }
    ctx.stroke();
    ctx.restore();
  }

  // ------------------------------------------------------------ frame

  function render(seed, cam, time, dt = 0.016) {
    resize();
    if (!width || !height) return;
    const key = String(seed);
    if (key !== cacheSeed) {
      cacheSeed = key;
      cache.clear();
      stars = starsFor(key);
    }
    // Drop chunks well behind the walker.
    const firstIndex = Math.floor(cam.z / CHUNK) - 1;
    if (cache.size > 70) {
      for (const entry of cache.keys()) {
        const index = Number(entry.slice(entry.lastIndexOf(':') + 1));
        if (index < firstIndex - 2) cache.delete(entry);
      }
    }

    const metrics = viewMetrics(width, height);
    const live = clamp(dt, 0.004, 0.05);
    drawSky(metrics, cam, time);
    drawGround(metrics, cam, key);
    const indices = chunkRange(cam.z);
    for (let i = indices.length - 1; i >= 0; i -= 1) {
      drawChunk(metrics, cam, chunkAt(key, indices[i]), time);
    }
    drawCars(metrics, cam, time);
    drawRain(live);
  }

  return { kind: 'canvas2d', render };
}

/** Backwards-compatible alias for the legacy 2D renderer. */
export const createNightRenderer = create2dRenderer;
