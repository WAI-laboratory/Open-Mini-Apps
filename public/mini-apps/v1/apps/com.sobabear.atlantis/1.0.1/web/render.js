/**
 * Atlantis — Canvas 2D painter renderer. No WebGL, no libraries, no assets:
 * flat-shaded polygons, billboard blossoms, fog mixing and a parallax sky.
 */
import { BRIDGE_ANGLES, clamp, mixHex, shadeHex } from './city.js';

const NEAR = 0.5;
const FOG_START = 55;
const FOG_RANGE = 250;
const RING_SEGMENTS = 40;
const SUN = (() => {
  const v = [-0.42, 0.78, 0.46];
  const len = Math.hypot(v[0], v[1], v[2]);
  return v.map((n) => n / len);
})();
const SUN_DIR = (() => {
  const az = 2.35;
  const el = 0.42;
  return [Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el)];
})();
const PETAL_LAYERS = [
  {
    color: '#d6fbf6',
    outline: [
      [4.8, 0.2],
      [7.6, 0.0],
      [12.8, 1.2],
      [16.4, 4.9],
      [12.4, 4.0],
      [7.2, 1.6],
    ],
  },
  {
    color: '#f2feff',
    rotate: Math.PI / 8,
    outline: [
      [4.6, 0.9],
      [6.4, 0.7],
      [9.6, 2.0],
      [11.6, 5.2],
      [9.4, 4.6],
      [6.2, 2.6],
    ],
  },
];

// ------------------------------------------------------------ camera and polygons

function toCam(cam, x, y, z) {
  const dx = x - cam.x;
  const dy = y - cam.y;
  const dz = z - cam.z;
  const xc = dx * cam.cx + dz * cam.sx;
  const z0 = dx * cam.sx - dz * cam.cx;
  return [xc, dy * cam.cp - z0 * cam.sp, z0 * cam.cp + dy * cam.sp];
}

function dirToCam(cam, dx, dy, dz) {
  const xc = dx * cam.cx + dz * cam.sx;
  const z0 = dx * cam.sx - dz * cam.cx;
  return [xc, dy * cam.cp - z0 * cam.sp, z0 * cam.cp + dy * cam.sp];
}

function camToScreen(cam, p) {
  return [cam.w / 2 + (p[0] * cam.f) / p[2], cam.h / 2 - (p[1] * cam.f) / p[2]];
}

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

function fillCam(ctx, cam, pts, style) {
  const clipped = clipNear(pts);
  if (clipped.length < 3) return;
  ctx.beginPath();
  for (let i = 0; i < clipped.length; i += 1) {
    const p = clipped[i];
    const sx = cam.w / 2 + (p[0] * cam.f) / p[2];
    const sy = cam.h / 2 - (p[1] * cam.f) / p[2];
    if (i === 0) ctx.moveTo(sx, sy);
    else ctx.lineTo(sx, sy);
  }
  ctx.closePath();
  ctx.fillStyle = style;
  ctx.fill();
}

function fillWorld(ctx, cam, pts, style) {
  const camPts = pts.map((p) => toCam(cam, p[0], p[1], p[2]));
  fillCam(ctx, cam, camPts, style);
}

// ------------------------------------------------------------ faces

function makeFace(pts, center) {
  const a = pts[0];
  const b = pts[1];
  const c = pts[2];
  const ux = b[0] - a[0];
  const uy = b[1] - a[1];
  const uz = b[2] - a[2];
  const vx = c[0] - a[0];
  const vy = c[1] - a[1];
  const vz = c[2] - a[2];
  let nx = uy * vz - uz * vy;
  let ny = uz * vx - ux * vz;
  let nz = ux * vy - uy * vx;
  const len = Math.hypot(nx, ny, nz) || 1;
  nx /= len;
  ny /= len;
  nz /= len;
  if (center) {
    let fx = 0;
    let fy = 0;
    let fz = 0;
    for (const p of pts) {
      fx += p[0];
      fy += p[1];
      fz += p[2];
    }
    fx = fx / pts.length - center[0];
    fy = fy / pts.length - center[1];
    fz = fz / pts.length - center[2];
    if (nx * fx + ny * fy + nz * fz < 0) {
      nx = -nx;
      ny = -ny;
      nz = -nz;
    }
  }
  return { pts, n: [nx, ny, nz] };
}

function boxFaces(cx, cz, w, d, h, rot, baseY) {
  const c = Math.cos(rot);
  const s = Math.sin(rot);
  const hw = w / 2;
  const hd = d / 2;
  const corner = (lx, lz) => [cx + lx * c - lz * s, cz + lx * s + lz * c];
  const [ax, az] = corner(-hw, -hd);
  const [bx, bz] = corner(hw, -hd);
  const [dx, dz] = corner(hw, hd);
  const [ex, ez] = corner(-hw, hd);
  const y0 = baseY;
  const y1 = baseY + h;
  const center = [cx, baseY + h / 2, cz];
  return [
    makeFace([[ax, y0, az], [bx, y0, bz], [bx, y1, bz], [ax, y1, az]], center),
    makeFace([[bx, y0, bz], [dx, y0, dz], [dx, y1, dz], [bx, y1, bz]], center),
    makeFace([[dx, y0, dz], [ex, y0, ez], [ex, y1, ez], [dx, y1, dz]], center),
    makeFace([[ex, y0, ez], [ax, y0, az], [ax, y1, az], [ex, y1, ez]], center),
    makeFace([[ax, y1, az], [bx, y1, bz], [dx, y1, dz], [ex, y1, ez]], center),
  ];
}

function pyramidFaces(cx, cz, w, d, baseY, h, rot) {
  const c = Math.cos(rot);
  const s = Math.sin(rot);
  const hw = w / 2;
  const hd = d / 2;
  const corner = (lx, lz) => [cx + lx * c - lz * s, baseY, cz + lx * s + lz * c];
  const a = corner(-hw, -hd);
  const b = corner(hw, -hd);
  const cc = corner(hw, hd);
  const dd = corner(-hw, hd);
  const apex = [cx, baseY + h, cz];
  const center = [cx, baseY, cz];
  return [
    makeFace([a, b, apex], center),
    makeFace([b, cc, apex], center),
    makeFace([cc, dd, apex], center),
    makeFace([dd, a, apex], center),
  ];
}

function ringPoints(cx, cz, r, sides, rot) {
  const pts = [];
  for (let k = 0; k < sides; k += 1) {
    const angle = rot + (k / sides) * Math.PI * 2;
    pts.push([cx + Math.cos(angle) * r, cz + Math.sin(angle) * r]);
  }
  return pts;
}

function prismSideFaces(cx, cz, r, sides, h, rot, baseY) {
  const ring = ringPoints(cx, cz, r, sides, rot);
  const faces = [];
  const center = [cx, baseY + h / 2, cz];
  for (let k = 0; k < sides; k += 1) {
    const [x0, z0] = ring[k];
    const [x1, z1] = ring[(k + 1) % sides];
    faces.push(makeFace([[x0, baseY, z0], [x1, baseY, z1], [x1, baseY + h, z1], [x0, baseY + h, z0]], center));
  }
  return faces;
}

function prismTopFace(cx, cz, r, sides, rot, y) {
  const ring = ringPoints(cx, cz, r, sides, rot);
  return makeFace(ring.map(([x, z]) => [x, y, z]), [cx, y - 1, cz]);
}

function coneFaces(cx, cz, r, sides, baseY, h, rot) {
  const ring = ringPoints(cx, cz, r, sides, rot);
  const apex = [cx, baseY + h, cz];
  const center = [cx, baseY, cz];
  const faces = [];
  for (let k = 0; k < sides; k += 1) {
    const [x0, z0] = ring[k];
    const [x1, z1] = ring[(k + 1) % sides];
    faces.push(makeFace([[x0, baseY, z0], [x1, baseY, z1], apex], center));
  }
  return faces;
}

function drawSolid(ctx, cam, faces, color, fogT) {
  const base = mixHex(color, cam.fog, fogT);
  const list = [];
  for (const f of faces) {
    const camPts = f.pts.map((p) => toCam(cam, p[0], p[1], p[2]));
    let z = 0;
    let visible = false;
    for (const p of camPts) {
      z += p[2];
      if (p[2] >= NEAR) visible = true;
    }
    if (!visible) continue;
    list.push({ camPts, z: z / camPts.length, n: f.n });
  }
  list.sort((a, b) => b.z - a.z);
  for (const item of list) {
    const d = Math.max(0, item.n[0] * SUN[0] + item.n[1] * SUN[1] + item.n[2] * SUN[2]);
    fillCam(ctx, cam, item.camPts, shadeHex(base, 0.66 + 0.34 * d));
  }
}

// ------------------------------------------------------------ sky, sea and mountains

function drawSky(ctx, cam, time) {
  const theme = cam.theme;
  const horizonY = cam.h / 2 + cam.f * Math.tan(cam.pitch);
  const sky = ctx.createLinearGradient(0, 0, 0, Math.max(cam.h * 0.75, 1));
  sky.addColorStop(0, theme.skyTop);
  sky.addColorStop(0.55, theme.skyMid);
  sky.addColorStop(1, theme.skyBottom);
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, cam.w, cam.h);

  const seaTop = clamp(horizonY, 0, cam.h);
  if (seaTop < cam.h) {
    const sea = ctx.createLinearGradient(0, seaTop, 0, cam.h);
    sea.addColorStop(0, theme.horizon);
    sea.addColorStop(0.16, theme.oceanFar);
    sea.addColorStop(1, theme.oceanNear);
    ctx.fillStyle = sea;
    ctx.fillRect(0, seaTop, cam.w, cam.h - seaTop);
  }

  const sd = dirToCam(cam, SUN_DIR[0], SUN_DIR[1], SUN_DIR[2]);
  if (sd[2] > 0.15) {
    const [sx, sy] = camToScreen(cam, sd);
    const r = cam.w * 0.52;
    const glow = ctx.createRadialGradient(sx, sy, 0, sx, sy, r);
    glow.addColorStop(0, 'rgba(255,250,224,0.95)');
    glow.addColorStop(0.07, 'rgba(255,246,210,0.66)');
    glow.addColorStop(0.3, 'rgba(255,240,205,0.2)');
    glow.addColorStop(1, 'rgba(255,240,205,0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(sx, sy, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#fffbe8';
    ctx.beginPath();
    ctx.arc(sx, sy, cam.w * 0.034, 0, Math.PI * 2);
    ctx.fill();
  }

  for (let i = 0; i < 6; i += 1) {
    const az = 0.7 + i * 1.07 + Math.sin(time * 0.012 + i) * 0.04;
    const el = 0.2 + (i % 3) * 0.11;
    const d = dirToCam(cam, Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el));
    if (d[2] < 0.25) continue;
    const [sx, sy] = camToScreen(cam, d);
    const scale = cam.f * 0.15;
    ctx.fillStyle = 'rgba(255,255,255,0.34)';
    for (const [ox, oy, s] of [[-0.8, 0.1, 0.7], [0, 0, 1], [0.85, 0.12, 0.66], [0.2, -0.16, 0.6]]) {
      ctx.beginPath();
      ctx.ellipse(sx + ox * scale, sy + oy * scale * 0.5, scale * s, scale * s * 0.34, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

function drawMountains(ctx, cam, city) {
  const list = [];
  for (const m of city.mountains) {
    const c = toCam(cam, m.x, 0, m.z);
    if (c[2] < 14) continue;
    list.push({ m, c });
  }
  list.sort((a, b) => b.c[2] - a.c[2]);
  for (const { m, c } of list) {
    const base = camToScreen(cam, c);
    const apex = camToScreen(cam, toCam(cam, m.x, m.height, m.z));
    const wpx = (m.width * cam.f) / c[2];
    const fogT = clamp((c[2] - 130) / 280, 0, 0.72);
    const color = mixHex(m.color, cam.fog, fogT);
    const rise = base[1] - apex[1];
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(base[0] - wpx, base[1]);
    ctx.lineTo(apex[0] - wpx * 0.08, apex[1]);
    ctx.lineTo(apex[0] + wpx * 0.25, apex[1] + rise * 0.3);
    ctx.lineTo(base[0] + wpx, base[1]);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = mixHex(shadeHex(m.color, 1.1), cam.fog, fogT + 0.08);
    ctx.beginPath();
    ctx.moveTo(apex[0] - wpx * 0.08, apex[1]);
    ctx.lineTo(base[0] + wpx * 0.1, base[1]);
    ctx.lineTo(apex[0] + wpx * 0.25, apex[1] + rise * 0.34);
    ctx.closePath();
    ctx.fill();
  }
}

// ------------------------------------------------------------ the island floor

function ringQuad(r0, r1, a0, a1, y) {
  return [
    [Math.sin(a0) * r0, y, Math.cos(a0) * r0],
    [Math.sin(a0) * r1, y, Math.cos(a0) * r1],
    [Math.sin(a1) * r1, y, Math.cos(a1) * r1],
    [Math.sin(a1) * r0, y, Math.cos(a1) * r0],
  ];
}

function fogAt(cam, x, z, max = 0.72) {
  const d = Math.hypot(x - cam.x, z - cam.z);
  return clamp((d - FOG_START) / FOG_RANGE, 0, max);
}

function drawGround(ctx, cam, city, time) {
  const theme = cam.theme;

  for (const wedge of city.farm) {
    const a = (wedge.a0 + wedge.a1) / 2;
    const d = Math.hypot(Math.sin(a) * 112 - cam.x, Math.cos(a) * 112 - cam.z);
    fillWorld(ctx, cam, ringQuad(wedge.inner, wedge.outer, wedge.a0, wedge.a1, 0), mixHex(wedge.color, cam.fog, clamp((d - FOG_START) / FOG_RANGE, 0, 0.72)));
  }

  const bands = [
    { r0: 86, r1: 94, color: mixHex(theme.water, theme.waterDeep, 0.55) },
    { r0: 68, r1: 86, color: theme.lawnAlt },
    { r0: 62, r1: 68, color: mixHex(theme.water, theme.waterDeep, 0.36) },
    { r0: 46, r1: 62, color: theme.lawn },
    { r0: 40, r1: 46, color: mixHex(theme.water, theme.waterDeep, 0.18) },
    { r0: 26, r1: 40, color: theme.lawnAlt },
    { r0: 20, r1: 26, color: theme.water },
  ];
  for (const band of bands) {
    const n = RING_SEGMENTS;
    for (let i = 0; i < n; i += 1) {
      const a0 = (i / n) * Math.PI * 2;
      const a1 = ((i + 1) / n) * Math.PI * 2 + 0.007;
      const mid = (band.r0 + band.r1) / 2;
      const d = Math.hypot(Math.sin((a0 + a1) / 2) * mid - cam.x, Math.cos((a0 + a1) / 2) * mid - cam.z);
      fillWorld(ctx, cam, ringQuad(band.r0, band.r1, a0, a1, 0), mixHex(band.color, cam.fog, clamp((d - FOG_START) / FOG_RANGE, 0, 0.7)));
    }
  }

  // plaza disc on the center island
  const plaza = [];
  for (let i = 0; i < 28; i += 1) {
    const a = (i / 28) * Math.PI * 2;
    plaza.push([Math.sin(a) * 20, 0.04, Math.cos(a) * 20]);
  }
  const plazaD = Math.hypot(cam.x, cam.z);
  fillWorld(ctx, cam, plaza, mixHex(theme.plaza, cam.fog, clamp((plazaD - FOG_START) / FOG_RANGE, 0, 0.6)));

  // water glints
  for (const g of city.glints) {
    const x = Math.sin(g.angle) * g.radius;
    const z = Math.cos(g.angle) * g.radius;
    const c = toCam(cam, x, 0.05, z);
    if (c[2] < 1.5) continue;
    const pulse = 0.5 + 0.5 * Math.sin(time * 1.6 + g.phase);
    if (pulse < 0.22) continue;
    const [sx, sy] = camToScreen(cam, c);
    const len = (g.length * cam.f) / c[2];
    ctx.strokeStyle = `rgba(240,255,255,${(0.16 + 0.42 * pulse).toFixed(3)})`;
    ctx.lineWidth = Math.max(1, (0.11 * cam.f) / c[2]);
    ctx.beginPath();
    ctx.moveTo(sx - len / 2, sy);
    ctx.lineTo(sx + len / 2, sy);
    ctx.stroke();
  }

  // radial bridges across every canal
  for (const angle of BRIDGE_ANGLES) {
    const dx = Math.sin(angle);
    const dz = Math.cos(angle);
    const half = 1.45;
    const px = -dz * half;
    const pz = dx * half;
    const r0 = 18.5;
    const r1 = 96;
    const y = 0.12;
    const pts = [
      [dx * r0 - px, y, dz * r0 - pz],
      [dx * r0 + px, y, dz * r0 + pz],
      [dx * r1 + px, y, dz * r1 + pz],
      [dx * r1 - px, y, dz * r1 - pz],
    ];
    const mid = (r0 + r1) / 2;
    fillWorld(ctx, cam, pts, mixHex(theme.path, cam.fog, fogAt(cam, dx * mid, dz * mid, 0.6)));
  }
}

// ------------------------------------------------------------ objects

function drawVilla(ctx, cam, o, fogT) {
  drawSolid(ctx, cam, boxFaces(o.x, o.z, o.w, o.d, o.h, o.rot, 0), o.wall, fogT);
  if (!o.flat) {
    drawSolid(ctx, cam, pyramidFaces(o.x, o.z, o.w + 0.6, o.d + 0.6, o.h, o.roofH, o.rot), o.roof, fogT);
  }
}

function drawTower(ctx, cam, o, fogT) {
  const sides = 6;
  const wallFaces = [];
  let radius = o.radius;
  let rot = o.rot;
  let lastRadius = radius;
  let lastRot = rot;
  for (let k = 0; k < o.tiers; k += 1) {
    lastRadius = radius;
    lastRot = rot;
    for (const face of prismSideFaces(o.x, o.z, radius, sides, o.tierH * 1.02, rot, k * o.tierH)) wallFaces.push(face);
    radius *= 0.92;
    rot += o.twist;
  }
  const topY = o.tiers * o.tierH;
  wallFaces.push(prismTopFace(o.x, o.z, lastRadius, sides, lastRot, topY));
  drawSolid(ctx, cam, wallFaces, o.wall, fogT);
  drawSolid(ctx, cam, coneFaces(o.x, o.z, lastRadius * 1.12, sides, topY, o.roofH, lastRot), o.roof, fogT);
}

function drawDome(ctx, cam, o, fogT) {
  const drum = prismSideFaces(o.x, o.z, o.radius, 8, o.drumH, 0, 0);
  drum.push(prismTopFace(o.x, o.z, o.radius, 8, 0, o.drumH));
  drawSolid(ctx, cam, drum, o.wall, fogT);

  const center = toCam(cam, o.x, o.drumH, o.z);
  if (center[2] > NEAR) {
    const [sx, sy] = camToScreen(cam, center);
    const sr = (o.radius * cam.f) / center[2];
    if (sr > 0.4) {
      const dome = mixHex(o.dome, cam.fog, fogT);
      const grad = ctx.createLinearGradient(sx - sr * 0.4, sy - sr, sx + sr * 0.4, sy);
      grad.addColorStop(0, shadeHex(dome, 1.24));
      grad.addColorStop(0.55, dome);
      grad.addColorStop(1, shadeHex(dome, 0.7));
      ctx.beginPath();
      ctx.arc(sx, sy, sr, Math.PI, Math.PI * 2);
      ctx.closePath();
      ctx.fillStyle = grad;
      ctx.fill();
      const finial = Math.max(1.1, sr * 0.13);
      ctx.beginPath();
      ctx.arc(sx, sy - sr - finial * 0.4, finial, 0, Math.PI * 2);
      ctx.fillStyle = mixHex('#f4c44e', cam.fog, fogT);
      ctx.fill();
    }
  }
}

function drawPavilion(ctx, cam, o, fogT) {
  const faces = [];
  const c = Math.cos(o.rot);
  const s = Math.sin(o.rot);
  const off = o.size / 2;
  for (const [lx, lz] of [[-off, -off], [off, -off], [off, off], [-off, off]]) {
    const px = o.x + lx * c - lz * s;
    const pz = o.z + lx * s + lz * c;
    for (const face of boxFaces(px, pz, 0.24, 0.24, o.h, o.rot, 0)) faces.push(face);
  }
  drawSolid(ctx, cam, faces, o.wall, fogT);
  drawSolid(ctx, cam, pyramidFaces(o.x, o.z, o.size + 0.5, o.size + 0.5, o.h, 1.4, o.rot), o.roof, fogT);
}

function drawTree(ctx, cam, o, fogT) {
  const base = toCam(cam, o.x, 0, o.z);
  if (base[2] < NEAR) return;
  const top = toCam(cam, o.x, o.height, o.z);
  const b = camToScreen(cam, base);
  const t = camToScreen(cam, top);
  ctx.strokeStyle = mixHex('#7b5c3e', cam.fog, fogT);
  ctx.lineWidth = Math.max(1, (0.26 * cam.f) / base[2]);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(b[0], b[1]);
  ctx.lineTo(t[0], t[1]);
  ctx.stroke();

  const canopy = toCam(cam, o.x, o.height + o.size * 0.62, o.z);
  if (canopy[2] < NEAR) return;
  const [sx, sy] = camToScreen(cam, canopy);
  const r = (o.size * cam.f) / canopy[2];
  if (r < 0.5) return;
  const color = mixHex(o.color, cam.fog, fogT);
  const light = shadeHex(color, 1.2);
  const dark = shadeHex(color, 0.78);
  for (const blob of o.blobs) {
    const bx = sx + blob.ox * r;
    const by = sy + blob.oy * r;
    const br = r * blob.s;
    const g = ctx.createRadialGradient(bx - br * 0.32, by - br * 0.36, br * 0.08, bx, by, br);
    g.addColorStop(0, light);
    g.addColorStop(0.62, color);
    g.addColorStop(1, dark);
    ctx.beginPath();
    ctx.arc(bx, by, br, 0, Math.PI * 2);
    ctx.fillStyle = g;
    ctx.fill();
  }
}

// ------------------------------------------------------------ the crystal lotus

function buildPetals(crystal) {
  const petals = [];
  for (const layer of PETAL_LAYERS) {
    for (let k = 0; k < crystal.petals; k += 1) {
      const angle = (k / crystal.petals) * Math.PI * 2 + crystal.petalOffset + (layer.rotate || 0);
      const ca = Math.cos(angle);
      const sa = Math.sin(angle);
      const pts = layer.outline.map(([r, y]) => [ca * r, crystal.baseY + y, sa * r]);
      petals.push({ ...makeFace(pts, [0, crystal.baseY - 0.5, 0]), color: layer.color });
    }
  }
  return petals;
}

function buildCrystalFaces(crystal, time) {
  const rot = time * 0.28;
  const sides = 6;
  const ring = (y, r) => {
    const pts = [];
    for (let k = 0; k < sides; k += 1) {
      const a = rot + (k / sides) * Math.PI * 2;
      pts.push([Math.cos(a) * r, y, Math.sin(a) * r]);
    }
    return pts;
  };
  const upper = ring(crystal.waistY, crystal.radius);
  const lower = ring(crystal.lowerY, crystal.lowerRadius);
  const topApex = [0, crystal.topY, 0];
  const bottomApex = [0, crystal.baseY + 0.1, 0];
  const center = [0, (crystal.baseY + crystal.topY) / 2, 0];
  const faces = [];
  for (let k = 0; k < sides; k += 1) {
    const k2 = (k + 1) % sides;
    faces.push(makeFace([upper[k], upper[k2], topApex], center));
    faces.push(makeFace([lower[k], lower[k2], upper[k2], upper[k]], center));
    faces.push(makeFace([lower[k], lower[k2], bottomApex], center));
  }
  return faces;
}

function drawCenter(ctx, cam, city, time, fogT) {
  const crystal = city.crystal;
  const midY = (crystal.baseY + crystal.topY) / 2;

  const glowCenter = toCam(cam, 0, midY, 0);
  if (glowCenter[2] > NEAR) {
    const [gx, gy] = camToScreen(cam, glowCenter);
    const gr = Math.max(30, (17 * cam.f) / glowCenter[2]);
    const glow = ctx.createRadialGradient(gx, gy, 0, gx, gy, gr);
    glow.addColorStop(0, 'rgba(228,253,255,0.55)');
    glow.addColorStop(0.45, 'rgba(180,240,250,0.22)');
    glow.addColorStop(1, 'rgba(180,240,250,0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(gx, gy, gr, 0, Math.PI * 2);
    ctx.fill();
  }

  const petals = buildPetals(crystal).map((petal) => {
    let z = 0;
    for (const p of petal.pts) z += toCam(cam, p[0], p[1], p[2])[2];
    return { ...petal, z: z / petal.pts.length };
  });
  const far = petals.filter((p) => p.z > glowCenter[2]).sort((a, b) => b.z - a.z);
  const near = petals.filter((p) => p.z <= glowCenter[2]).sort((a, b) => b.z - a.z);
  const drawPetal = (petal) => {
    const camPts = petal.pts.map((p) => toCam(cam, p[0], p[1], p[2]));
    const d = Math.max(0, petal.n[0] * SUN[0] + petal.n[1] * SUN[1] + petal.n[2] * SUN[2]);
    fillCam(ctx, cam, camPts, mixHex(shadeHex(petal.color, 0.8 + 0.3 * d), cam.fog, fogT));
  };
  far.forEach(drawPetal);

  let y = 0;
  for (const tier of city.podium) {
    const faces = prismSideFaces(0, 0, tier.r, 16, tier.h, 0, y);
    faces.push(prismTopFace(0, 0, tier.r, 16, 0, y + tier.h));
    drawSolid(ctx, cam, faces, '#f2ead6', fogT);
    y += tier.h;
  }

  drawSolid(ctx, cam, buildCrystalFaces(crystal, time), city.theme.crystal, fogT);
  near.forEach(drawPetal);

  for (let i = 0; i < 9; i += 1) {
    const a = time * (0.35 + i * 0.035) + i * 1.93;
    const rad = 6.2 + 1.8 * Math.sin(time * 0.5 + i);
    const py = crystal.baseY + 6 + (i / 9) * (crystal.topY - crystal.baseY - 8) + Math.sin(time * 0.9 + i * 2) * 1.2;
    const c = toCam(cam, Math.cos(a) * rad, py, Math.sin(a) * rad);
    if (c[2] < NEAR) continue;
    const [sx, sy] = camToScreen(cam, c);
    const size = Math.max(0.7, ((0.3 + 0.12 * Math.sin(time * 3 + i)) * cam.f) / c[2]);
    const alpha = 0.3 + 0.5 * (0.5 + 0.5 * Math.sin(time * 2.7 + i * 1.7));
    ctx.globalAlpha = alpha;
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(sx, sy, size, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;
  }
}

function drawBirds(ctx, cam, time) {
  for (let i = 0; i < 6; i += 1) {
    const a = time * (0.22 + i * 0.03) + i * 1.7;
    const radius = 58 + i * 9;
    const x = Math.sin(a) * radius;
    const z = Math.cos(a) * radius;
    const y = 33 + i * 3 + Math.sin(time * 0.6 + i) * 1.8;
    const c = toCam(cam, x, y, z);
    if (c[2] < 8) continue;
    const [sx, sy] = camToScreen(cam, c);
    const s = Math.max(1.5, (0.95 * cam.f) / c[2]);
    const flap = 0.5 + 0.5 * Math.sin(time * 5 + i * 1.3);
    ctx.strokeStyle = 'rgba(38,72,96,0.55)';
    ctx.lineWidth = Math.max(1, s * 0.24);
    ctx.beginPath();
    ctx.moveTo(sx - s, sy - s * flap * 0.6);
    ctx.quadraticCurveTo(sx - s * 0.4, sy - s * (0.1 + flap), sx, sy);
    ctx.quadraticCurveTo(sx + s * 0.4, sy - s * (0.1 + flap), sx + s, sy - s * flap * 0.6);
    ctx.stroke();
  }
}

// ------------------------------------------------------------ renderer

export function createAtlantisRenderer(canvas) {
  const ctx = canvas.getContext('2d');
  let width = 0;
  let height = 0;
  let dpr = 0;

  function resize() {
    const rect = canvas.getBoundingClientRect();
    const nextW = Math.max(1, Math.round(rect.width || 390));
    const nextH = Math.max(1, Math.round(rect.height || 844));
    const nextDpr = Math.min(2, (typeof window !== 'undefined' && window.devicePixelRatio) || 1);
    if (nextW === width && nextH === height && nextDpr === dpr) return;
    width = nextW;
    height = nextH;
    dpr = nextDpr;
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function render(city, camera, time) {
    resize();
    if (!width || !height) return;
    const cam = {
      x: camera.x,
      y: camera.y,
      z: camera.z,
      w: width,
      h: height,
      f: Math.min(width, height) * 0.84,
      sx: Math.sin(camera.yaw),
      cx: Math.cos(camera.yaw),
      sp: Math.sin(camera.pitch),
      cp: Math.cos(camera.pitch),
      theme: city.theme,
      fog: city.theme.fog,
    };
    drawSky(ctx, cam, time);
    drawMountains(ctx, cam, city);
    drawGround(ctx, cam, city, time);

    const list = [];
    for (const object of city.objects) {
      const dx = object.x - cam.x;
      const dz = object.z - cam.z;
      const d2 = dx * dx + dz * dz;
      if (d2 > 320 * 320) continue;
      if (toCam(cam, object.x, 3, object.z)[2] < -16) continue;
      list.push({ object, d2 });
    }
    list.push({ object: null, d2: cam.x * cam.x + cam.z * cam.z });
    list.sort((a, b) => b.d2 - a.d2);

    for (const item of list) {
      const dist = Math.sqrt(item.d2);
      const fogT = clamp((dist - FOG_START) / FOG_RANGE, 0, 0.8);
      const object = item.object;
      if (!object) {
        drawCenter(ctx, cam, city, time, fogT);
      } else if (object.kind === 'villa') {
        drawVilla(ctx, cam, object, fogT);
      } else if (object.kind === 'tower') {
        drawTower(ctx, cam, object, fogT);
      } else if (object.kind === 'dome') {
        drawDome(ctx, cam, object, fogT);
      } else if (object.kind === 'pavilion') {
        drawPavilion(ctx, cam, object, fogT);
      } else {
        drawTree(ctx, cam, object, fogT);
      }
    }
    drawBirds(ctx, cam, time);
  }

  return { render };
}
