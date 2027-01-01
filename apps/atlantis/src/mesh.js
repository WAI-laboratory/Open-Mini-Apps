/**
 * Atlantis — procedural geometry for the Mediterranean diorama.
 *
 * Everything here is pure data: interleaved vertices for the static town,
 * small local-space meshes for boats, instanced effect descriptions, and the
 * procedural distance/cloud fields sampled by the shaders. No DOM, no WebGL.
 */
import {
  BANDS, CANALS, CRYSTAL, FOUNTAIN, HARBOR, PODIUM, SEA_RADIUS, BASE_RADIUS, OUTER_BASE_RADIUS,
  THEME, WATER_Y, boatStateAt, clamp, hashString, hexToRgb, landAt, mixHex, mulberry32,
  outerRadiusAt, polar, shadeHex, wrapAngle,
} from './city.js';
import { srgbToLinear } from './math.js';

export const FLOATS_PER_VERTEX = 14;
export const MAT = {
  STONE: 0,
  ROOF: 1,
  WOOD: 2,
  FOLIAGE: 3,
  CLOTH: 4,
  TERRAIN: 5,
  METAL: 6,
  WINDOW: 7,
  CRYSTAL: 8,
  SEABED: 9,
  FLOWER: 10,
  LANTERN: 11,
  ROCK: 12,
  WATER: 13,
};

const linCache = new Map();
function lin(color) {
  if (Array.isArray(color)) return color;
  let value = linCache.get(color);
  if (!value) {
    value = srgbToLinear(color);
    linCache.set(color, value);
  }
  return value;
}

function mul(color, factor) {
  const c = lin(color);
  return [c[0] * factor, c[1] * factor, c[2] * factor];
}

function mixLin(a, b, t) {
  const ca = lin(a);
  const cb = lin(b);
  return [ca[0] + (cb[0] - ca[0]) * t, ca[1] + (cb[1] - ca[1]) * t, ca[2] + (cb[2] - ca[2]) * t];
}

function sub(a, b) { return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]; }
function add(a, b) { return [a[0] + b[0], a[1] + b[1], a[2] + b[2]]; }
function scale(a, k) { return [a[0] * k, a[1] * k, a[2] * k]; }
function cross(a, b) {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}
function norm(a) {
  const len = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / len, a[1] / len, a[2] / len];
}

class Builder {
  constructor() {
    this.v = [];
    this.count = 0;
  }

  vertex(p, n, color, ao, mat, sway, phase, glow) {
    const nl = Math.hypot(n[0], n[1], n[2]) || 1;
    this.v.push(p[0], p[1], p[2], n[0] / nl, n[1] / nl, n[2] / nl, color[0], color[1], color[2], ao, mat, sway, phase, glow);
    this.count += 1;
  }

  tri(p0, p1, p2, color, o = {}) {
    let n = o.normal;
    if (!n) {
      n = cross(sub(p1, p0), sub(p2, p0));
      if (Math.hypot(n[0], n[1], n[2]) < 1e-7) return;
      n = norm(n);
      if (o.flip) n = scale(n, -1);
      if (o.up && n[1] < 0) n = scale(n, -1);
      if (o.down && n[1] > 0) n = scale(n, -1);
    }
    const cols = o.colors ? o.colors.map((c) => (Array.isArray(c) ? c : lin(c))) : [lin(color), lin(color), lin(color)];
    const ao = Array.isArray(o.ao) ? o.ao : [o.ao ?? 1, o.ao ?? 1, o.ao ?? 1];
    const mat = o.mat ?? MAT.STONE;
    const sway = o.sway ?? 0;
    const phase = o.phase ?? 0;
    const glow = o.glow ?? 0;
    this.vertex(p0, n, cols[0], ao[0], mat, sway, phase, glow);
    this.vertex(p1, n, cols[1], ao[1], mat, sway, phase, glow);
    this.vertex(p2, n, cols[2], ao[2], mat, sway, phase, glow);
  }

  quadN(p, n, color, o = {}) {
    const cols = o.colors ? o.colors.map((c) => (Array.isArray(c) ? c : lin(c))) : [lin(color), lin(color), lin(color), lin(color)];
    const ao = Array.isArray(o.ao) ? o.ao : [o.ao ?? 1, o.ao ?? 1, o.ao ?? 1, o.ao ?? 1];
    const mat = o.mat ?? MAT.STONE;
    const sway = o.sway ?? 0;
    const phase = o.phase ?? 0;
    const glow = o.glow ?? 0;
    const idx = [0, 1, 2, 0, 2, 3];
    for (const i of idx) this.vertex(p[i], n[i], cols[i], ao[i], mat, sway, phase, glow);
  }

  quad(p0, p1, p2, p3, color, o = {}) {
    let n = o.normal;
    if (!n) {
      n = cross(sub(p1, p0), sub(p2, p0));
      if (Math.hypot(n[0], n[1], n[2]) < 1e-7) n = cross(sub(p2, p0), sub(p3, p0));
      if (Math.hypot(n[0], n[1], n[2]) < 1e-7) return;
      n = norm(n);
      if (o.flip) n = scale(n, -1);
      if (o.up && n[1] < 0) n = scale(n, -1);
      if (o.down && n[1] > 0) n = scale(n, -1);
    }
    this.quadN([p0, p1, p2, p3], [n, n, n, n], color, o);
  }

  box(cx, y, cz, w, h, d, rot, color, o = {}) {
    const c = Math.cos(rot);
    const s = Math.sin(rot);
    const hw = w / 2;
    const hd = d / 2;
    const W = (lx, yy, lz) => [cx + lx * c + lz * s, yy, cz - lx * s + lz * c];
    const N = (nx, nz) => [nx * c + nz * s, 0, -nx * s + nz * c];
    const y0 = y;
    const y1 = y + h;
    const mb = o.aoBottom ?? 0.82;
    const mt = o.aoTop ?? 1;
    const mat = o.mat ?? MAT.STONE;
    const phase = o.phase ?? 0;
    const glow = o.glow ?? 0;
    const shades = o.sideShade || [0.95, 0.9, 1.0, 0.93];
    const a0 = W(-hw, y0, -hd), b0 = W(hw, y0, -hd), c0 = W(hw, y0, hd), d0 = W(-hw, y0, hd);
    const a1 = W(-hw, y1, -hd), b1 = W(hw, y1, -hd), c1 = W(hw, y1, hd), d1 = W(-hw, y1, hd);
    const side = (pa, pb, normal, factor, ao) => {
      this.quad(pa, pb, [pb[0], pb[1] + h, pb[2]], [pa[0], pa[1] + h, pa[2]], mul(color, factor), {
        normal, ao, mat, phase, glow, sway: o.sway ?? 0,
      });
    };
    side(a0, b0, N(0, -1), shades[0], [mb, mb, mt, mt]);
    side(b0, c0, N(1, 0), shades[1], [mb, mb, mt, mt]);
    side(c0, d0, N(0, 1), shades[2], [mb, mb, mt, mt]);
    side(d0, a0, N(-1, 0), shades[3], [mb, mb, mt, mt]);
    if (o.top !== false) {
      this.quad(a1, b1, c1, d1, o.topColor || color, {
        normal: [0, 1, 0], ao: [mt, mt, mt, mt], mat: o.topMat ?? mat, phase, glow: o.topGlow ?? glow,
      });
    }
  }

  /** Smooth-shaded lathe. `profile` is [{ r, y }] from bottom to top (absolute y). */
  lathe(cx, cz, profile, sides, color, o = {}) {
    const start = o.rot ?? 0;
    const rings = profile.length;
    const aoBottom = o.aoBottom ?? 0.84;
    const aoTop = o.aoTop ?? 1;
    const mat = o.mat ?? MAT.STONE;
    const phase = o.phase ?? 0;
    const glow = o.glow ?? 0;
    const sway = o.sway ?? 0;
    const swayBase = o.swayBase ?? 0.35;
    const colorAt = typeof color === 'function' ? color : null;
    const baseColor = colorAt ? null : color;
    const ringNormals = profile.map((_, i) => {
      const prev = profile[Math.max(0, i - 1)];
      const next = profile[Math.min(rings - 1, i + 1)];
      const dr = next.r - prev.r;
      const dy = next.y - prev.y;
      return { nr: dy, ny: -dr };
    });
    const point = (ring, k) => {
      const a = start + (k / sides) * Math.PI * 2;
      return [cx + Math.sin(a) * ring.r, ring.y, cz + Math.cos(a) * ring.r];
    };
    const normalAt = (ringIndex, k) => {
      const a = start + (k / sides) * Math.PI * 2;
      const nn = ringNormals[ringIndex];
      const len = Math.hypot(nn.nr, nn.ny) || 1;
      const nr = nn.nr / len;
      const ny = nn.ny / len;
      return [Math.sin(a) * nr, ny, Math.cos(a) * nr];
    };
    for (let i = 0; i < rings - 1; i += 1) {
      const r0 = profile[i];
      const r1 = profile[i + 1];
      const ao0 = aoBottom + (aoTop - aoBottom) * (i / (rings - 1));
      const ao1 = aoBottom + (aoTop - aoBottom) * ((i + 1) / (rings - 1));
      for (let k = 0; k < sides; k += 1) {
        const k1 = k + 1;
        const pts = [point(r0, k), point(r0, k1), point(r1, k1), point(r1, k)];
        const ns = [normalAt(i, k), normalAt(i, k1), normalAt(i + 1, k1), normalAt(i + 1, k)];
        let cols;
        if (colorAt) cols = [colorAt(i, k, 0), colorAt(i, k + 1, 0), colorAt(i + 1, k + 1, 0), colorAt(i + 1, k, 0)];
        const sw0 = o.swayProfile ? sway * (swayBase + (1 - swayBase) * (i / (rings - 1))) : sway;
        const sw1 = o.swayProfile ? sway * (swayBase + (1 - swayBase) * ((i + 1) / (rings - 1))) : sway;
        // Vertex sway cannot vary within quadN, so emit two quads' worth via triangles for profiled sway.
        if (o.swayProfile) {
          this.tri(pts[0], pts[1], pts[2], cols ? null : baseColor, {
            normal: ns[0], colors: cols ? [cols[0], cols[1], cols[2]] : null, ao: [ao0, ao0, ao1], mat, sway: sw0, phase, glow,
          });
          this.tri(pts[0], pts[2], pts[3], cols ? null : baseColor, {
            normal: ns[0], colors: cols ? [cols[0], cols[2], cols[3]] : null, ao: [ao0, ao1, ao1], mat, sway: sw1, phase, glow,
          });
        } else {
          this.quadN(pts, ns, cols ? cols[0] : baseColor, {
            colors: cols, ao: [ao0, ao0, ao1, ao1], mat, sway, phase, glow,
          });
        }
      }
    }
    if (o.capTop) {
      const last = profile[rings - 1];
      const c = [cx, last.y, cz];
      const cc = o.capTopColor || (colorAt ? colorAt(rings - 1, 0, 1) : baseColor);
      for (let k = 0; k < sides; k += 1) {
        const p0 = point(last, k);
        const p1 = point(last, k + 1);
        this.tri(c, p0, p1, cc, { normal: [0, 1, 0], ao: [aoTop, aoTop, aoTop], mat: o.capMat ?? mat, phase, glow });
      }
    }
    if (o.capBottom) {
      const first = profile[0];
      const c = [cx, first.y, cz];
      const cc = o.capBottomColor || (colorAt ? colorAt(0, 0, 0) : baseColor);
      for (let k = 0; k < sides; k += 1) {
        const p0 = point(first, k);
        const p1 = point(first, k + 1);
        this.tri(c, p0, p1, cc, { normal: [0, -1, 0], ao: [aoBottom, aoBottom, aoBottom], mat, phase, glow });
      }
    }
  }

  beam(p0, p1, thick, color, o = {}) {
    const d = sub(p1, p0);
    const len = Math.hypot(d[0], d[1], d[2]);
    if (len < 1e-5) return;
    const dir = scale(d, 1 / len);
    const up = Math.abs(dir[1]) > 0.94 ? [0, 0, 1] : [0, 1, 0];
    const side = norm(cross(dir, up));
    const up2 = norm(cross(side, dir));
    const t = thick / 2;
    const offs = [scale(side, t), scale(up2, t), scale(side, -t), scale(up2, -t)];
    const ao = o.ao ?? [0.93, 0.93, 0.97, 0.97];
    for (let i = 0; i < 4; i += 1) {
      const a = offs[i];
      const b = offs[(i + 1) % 4];
      const n = norm(add(a, b));
      const a0 = add(p0, a), a1 = add(p1, a), b0 = add(p0, b), b1 = add(p1, b);
      this.quad(a0, b0, b1, a1, color, {
        normal: n, ao, mat: o.mat ?? MAT.WOOD, sway: o.sway ?? 0, phase: o.phase ?? 0, glow: o.glow ?? 0,
      });
    }
  }

  blob(cx, cy, cz, rx, ry, rz, color, o = {}) {
    const rings = o.rings ?? 5;
    const sides = o.sides ?? 8;
    const profile = [];
    for (let i = 0; i <= rings; i += 1) {
      const lat = -Math.PI / 2 + (i / rings) * Math.PI;
      profile.push({ r: Math.max(0.001, Math.cos(lat)), y: cy + Math.sin(lat) * ry });
    }
    // Stretch the lathe horizontally by building custom points? Easier: scale via nested builder pass is overkill;
    // use the average radius and vary y so blobs stay round and cheap.
    const rr = (rx + rz) / 2;
    this.lathe(cx, cz, profile.map((p) => ({ r: p.r * rr, y: p.y })), sides, color, {
      aoBottom: o.aoBottom ?? 0.76, aoTop: o.aoTop ?? 1, mat: o.mat ?? MAT.FOLIAGE,
      sway: o.sway ?? 0.1, phase: o.phase ?? 0, glow: o.glow ?? 0, swayProfile: true, swayBase: 0.45,
    });
  }
}

function addFlatRing(b, rIn, rOut, y, color, mat = MAT.STONE, sides = 40, opts = {}) {
  for (let i = 0; i < sides; i += 1) {
    const a0 = (i / sides) * Math.PI * 2;
    const a1 = ((i + 1) / sides) * Math.PI * 2;
    const p00 = [Math.sin(a0) * rIn, y, Math.cos(a0) * rIn];
    const p01 = [Math.sin(a1) * rIn, y, Math.cos(a1) * rIn];
    const p11 = [Math.sin(a1) * rOut, y, Math.cos(a1) * rOut];
    const p10 = [Math.sin(a0) * rOut, y, Math.cos(a0) * rOut];
    b.quad(p00, p01, p11, p10, color, { normal: [0, 1, 0], mat, ao: [1, 1, 1, 1], ...opts });
  }
}

function W2(cx, cz, rot, lx, lz) {
  const c = Math.cos(rot);
  const s = Math.sin(rot);
  return [cx + lx * c + lz * s, cz - lx * s + lz * c];
}

function localBox(b, o, lx, lz, y, w, h, d, color, opts = {}) {
  const p = W2(o.x, o.z, o.rot, lx, lz);
  b.box(p[0], y, p[1], w, h, d, o.rot, color, opts);
}

function sideBox(b, o, lx, lz, y, w, h, d, color, opts = {}) {
  const p = W2(o.x, o.z, o.rot, lx, lz);
  b.box(p[0], y, p[1], w, h, d, o.rot + Math.PI / 2, color, opts);
}

// ------------------------------------------------------------ roofs

function addGableRoof(b, o, baseY, w, d, rise, color, gableColor) {
  const hw = w / 2;
  const hd = d / 2;
  const rows = 4;
  const cols = 2;
  for (const side of [-1, 1]) {
    for (let r = 0; r < rows; r += 1) {
      const s0 = r / rows;
      const s1 = (r + 1) / rows;
      const x0 = side * hw * (1 - s0);
      const x1 = side * hw * (1 - s1);
      const y0 = baseY + rise * s0;
      const y1 = baseY + rise * s1;
      const shadeF = r % 2 === 0 ? 1 : 0.9;
      const cc = mul(color, shadeF);
      for (let cI = 0; cI < cols; cI += 1) {
        const z0 = -hd + (cI / cols) * d;
        const z1 = -hd + ((cI + 1) / cols) * d;
        const p00 = [o.x + x0 * Math.cos(o.rot) + z0 * Math.sin(o.rot), y0, o.z - x0 * Math.sin(o.rot) + z0 * Math.cos(o.rot)];
        const p01 = [o.x + x0 * Math.cos(o.rot) + z1 * Math.sin(o.rot), y0, o.z - x0 * Math.sin(o.rot) + z1 * Math.cos(o.rot)];
        const p11 = [o.x + x1 * Math.cos(o.rot) + z1 * Math.sin(o.rot), y1, o.z - x1 * Math.sin(o.rot) + z1 * Math.cos(o.rot)];
        const p10 = [o.x + x1 * Math.cos(o.rot) + z0 * Math.sin(o.rot), y1, o.z - x1 * Math.sin(o.rot) + z0 * Math.cos(o.rot)];
        b.quad(p00, p01, p11, p10, cc, { up: true, mat: MAT.ROOF, ao: [0.88, 0.88, 1, 1] });
      }
    }
  }
  // Gable ends
  const gc = gableColor || color;
  for (const zs of [-1, 1]) {
    const zz = zs * (d / 2 - 0.32);
    const pL = [o.x - hw * 0.94 * Math.cos(o.rot) + zz * Math.sin(o.rot), baseY, o.z + hw * 0.94 * Math.sin(o.rot) + zz * Math.cos(o.rot)];
    const pR = [o.x + hw * 0.94 * Math.cos(o.rot) + zz * Math.sin(o.rot), baseY, o.z - hw * 0.94 * Math.sin(o.rot) + zz * Math.cos(o.rot)];
    const pT = [o.x + zz * Math.sin(o.rot), baseY + rise, o.z + zz * Math.cos(o.rot)];
    b.tri(pL, pR, pT, gc, { normal: [zs * Math.sin(o.rot), 0, zs * Math.cos(o.rot)], ao: [0.9, 0.9, 0.98] });
  }
}

function addHipRoof(b, o, baseY, w, d, rise, color) {
  const hw = w / 2;
  const hd = d / 2;
  const ridge = Math.max(0.15, (d - w) * 0.62);
  const yTip = baseY + rise;
  const P = (lx, yy, lz) => {
    const zz = [lx, yy, lz];
    return [o.x + zz[0] * Math.cos(o.rot) + zz[2] * Math.sin(o.rot), yy, o.z - zz[0] * Math.sin(o.rot) + zz[2] * Math.cos(o.rot)];
  };
  const a = P(-hw, baseY, -hd), bq = P(hw, baseY, -hd), c = P(hw, baseY, hd), dq = P(-hw, baseY, hd);
  const r0 = P(0, yTip, -ridge / 2), r1 = P(0, yTip, ridge / 2);
  const shadeSide = [1, 0.92, 1.04, 0.9];
  b.quad(dq, a, r0, r1, mul(color, shadeSide[0]), { up: true, mat: MAT.ROOF, ao: [0.86, 0.86, 1, 1] });
  b.quad(bq, c, r1, r0, mul(color, shadeSide[1]), { up: true, mat: MAT.ROOF, ao: [0.86, 0.86, 1, 1] });
  b.tri(a, bq, r0, mul(color, shadeSide[2]), { up: true, mat: MAT.ROOF, ao: [0.86, 0.86, 1] });
  b.tri(c, dq, r1, mul(color, shadeSide[3]), { up: true, mat: MAT.ROOF, ao: [0.86, 0.86, 1] });
}

function addParapet(b, o, baseY, w, d, h, color) {
  const t = 0.2;
  b.box(o.x, baseY, o.z, w, h, t, o.rot, color, { mat: MAT.STONE, aoBottom: 0.9, aoTop: 1 });
  const back = W2(o.x, o.z, o.rot, 0, -d / 2 + t / 2);
  b.box(back[0], baseY, back[1], w, h, t, o.rot, color, { mat: MAT.STONE, aoBottom: 0.9, aoTop: 1 });
  const left = W2(o.x, o.z, o.rot, -w / 2 + t / 2, 0);
  const right = W2(o.x, o.z, o.rot, w / 2 - t / 2, 0);
  b.box(left[0], baseY, left[1], t, h, d - t * 2, o.rot, color, { mat: MAT.STONE, aoBottom: 0.9, aoTop: 1 });
  b.box(right[0], baseY, right[1], t, h, d - t * 2, o.rot, color, { mat: MAT.STONE, aoBottom: 0.9, aoTop: 1 });
}

// ------------------------------------------------------------ facades

function addWindowFront(b, o, lx, baseY, wh, index, withShutters = true) {
  const z = o.d / 2 + 0.045;
  localBox(b, o, lx, z, baseY, 0.62, wh, 0.08, THEME.glass, {
    mat: MAT.WINDOW, top: false, aoBottom: 1, aoTop: 1, glow: 0.1,
  });
  localBox(b, o, lx, z + 0.01, baseY - 0.08, 0.86, 0.08, 0.18, THEME.stoneLight, {
    mat: MAT.STONE, aoBottom: 1, aoTop: 1,
  });
  if (withShutters) {
    localBox(b, o, lx - 0.5, z + 0.01, baseY, 0.24, wh, 0.07, o.shutter, { mat: MAT.WOOD, top: false, aoBottom: 0.92, aoTop: 1 });
    localBox(b, o, lx + 0.5, z + 0.01, baseY, 0.24, wh, 0.07, o.shutter, { mat: MAT.WOOD, top: false, aoBottom: 0.92, aoTop: 1 });
  }
  if (o.flowers && index % 3 !== 0) {
    localBox(b, o, lx, z + 0.17, baseY - 0.22, 0.7, 0.18, 0.26, THEME.woodDark, { mat: MAT.WOOD, aoBottom: 0.95, aoTop: 1 });
    const fp = W2(o.x, o.z, o.rot, lx, z + 0.2);
    const fc = THEME.flowers[index % THEME.flowers.length];
    b.blob(fp[0], baseY - 0.02, fp[1], 0.3, 0.2, 0.25, fc, {
      mat: MAT.FLOWER, rings: 3, sides: 6, sway: 0.18, phase: o.angle + index, aoBottom: 0.85, aoTop: 1.05,
    });
    b.blob(fp[0] + 0.18, baseY - 0.06, fp[1] + 0.06, 0.18, 0.15, 0.16, THEME.olive[1], {
      mat: MAT.FOLIAGE, rings: 3, sides: 5, sway: 0.14, phase: o.angle + 1, aoBottom: 0.8, aoTop: 0.98,
    });
  }
}

function addWindowBack(b, o, lx, baseY, wh) {
  const z = -(o.d / 2 + 0.045);
  localBox(b, o, lx, z, baseY, 0.56, wh, 0.07, THEME.glass, {
    mat: MAT.WINDOW, top: false, aoBottom: 1, aoTop: 1, glow: 0.05,
  });
  localBox(b, o, lx, z - 0.01, baseY - 0.08, 0.78, 0.08, 0.16, THEME.stoneLight, { mat: MAT.STONE, aoBottom: 1, aoTop: 1 });
}

function addWindowSide(b, o, side, lz, baseY, wh) {
  const lx = side * (o.w / 2 + 0.045);
  sideBox(b, o, lx, lz, baseY, 0.56, wh, 0.07, THEME.glass, {
    mat: MAT.WINDOW, top: false, aoBottom: 1, aoTop: 1, glow: 0.06,
  });
  sideBox(b, o, lx + side * 0.01, lz, baseY - 0.08, 0.78, 0.08, 0.16, THEME.stoneLight, { mat: MAT.STONE, aoBottom: 1, aoTop: 1 });
  if (o.flowers && side % 2 === 0) {
    const fp = W2(o.x, o.z, o.rot, lx + side * 0.16, lz);
    b.blob(fp[0], baseY - 0.04, fp[1], 0.22, 0.16, 0.22, THEME.flowers[(Math.abs(Math.round(lz * 10)) + 1) % THEME.flowers.length], {
      mat: MAT.FLOWER, rings: 3, sides: 5, sway: 0.15, phase: lz, aoBottom: 0.85, aoTop: 1.05,
    });
  }
}

function addAwning(b, o, lx, zWall, baseY) {
  const awn = o.awning;
  if (!awn) return;
  const halfW = 0.86;
  const stripes = 4;
  const depth = 0.92;
  const wallY = baseY + 1.82;
  const outY = baseY + 1.52;
  for (let s = 0; s < stripes; s += 1) {
    const x0 = lx - halfW + (s / stripes) * halfW * 2;
    const x1 = lx - halfW + ((s + 1) / stripes) * halfW * 2;
    const c = s % 2 === 0 ? awn.color : '#fff6e2';
    const p0 = W2(o.x, o.z, o.rot, x0, zWall);
    const p1 = W2(o.x, o.z, o.rot, x1, zWall);
    const p2 = W2(o.x, o.z, o.rot, x1, zWall + depth);
    const p3 = W2(o.x, o.z, o.rot, x0, zWall + depth);
    b.quad([p0[0], wallY, p0[1]], [p1[0], wallY, p1[1]], [p2[0], outY, p2[1]], [p3[0], outY, p3[1]], c, {
      up: true, mat: MAT.CLOTH, ao: [1, 1, 0.86, 0.86], sway: 0.05, phase: s + lx, colors: [c, c, mixHex(c, '#ffd9a0', 0.2), mixHex(c, '#ffd9a0', 0.2)],
    });
  }
}

function addVilla(b, city, o) {
  const { x, y, z, rot, w, d, h, floors, floorH } = o;
  const bodyTop = y + h;
  b.box(x, y - 0.03, z, w + 0.34, 0.2, d + 0.34, rot, THEME.stoneWarm, {
    mat: MAT.STONE, aoBottom: 0.7, aoTop: 0.88, top: false,
  });
  const terraceColor = mixHex(o.wall, '#d8a575', 0.45);
  b.box(x, y, z, w, h, d, rot, o.wall, {
    mat: MAT.STONE, topColor: o.flat ? terraceColor : o.wall, top: o.flat, aoBottom: 0.8, aoTop: 1,
  });
  b.box(x, bodyTop - 0.17, z, w + 0.14, 0.15, d + 0.14, rot, THEME.stoneLight, {
    mat: MAT.STONE, top: o.flat, topColor: THEME.stoneLight, aoBottom: 0.92, aoTop: 1,
  });

  // Roof.
  if (o.roofType === 'gable') {
    addGableRoof(b, o, bodyTop, w + 0.72, d + 0.66, o.roofH, o.roof, o.wall);
  } else if (o.roofType === 'hip') {
    addHipRoof(b, o, bodyTop, w + 0.72, d + 0.66, o.roofH, o.roof);
  } else {
    addParapet(b, o, bodyTop, w + 0.2, d + 0.2, 0.36, o.wall);
    if (o.roofType === 'terrace') {
      for (const [px, pz] of [[-w * 0.28, -d * 0.22], [w * 0.28, -d * 0.22], [-w * 0.28, d * 0.22], [w * 0.28, d * 0.22]]) {
        const p = W2(x, z, rot, px, pz);
        b.box(p[0], bodyTop, p[1], 0.16, 1.75, 0.16, rot, THEME.woodDark, { mat: MAT.WOOD, aoBottom: 0.86, aoTop: 1 });
      }
      for (let i = 0; i < 5; i += 1) {
        const p = W2(x, z, rot, 0, -d * 0.28 + (i / 4) * d * 0.56);
        b.box(p[0], bodyTop + 1.72, p[1], w * 0.68, 0.09, 0.12, rot, THEME.wood, { mat: MAT.WOOD, aoBottom: 0.95, aoTop: 1 });
      }
    }
  }

  // Chimney.
  if (o.chimney) {
    const rise = o.flat ? 0 : o.roofH;
    const baseY = o.flat ? bodyTop + 0.05 : bodyTop + rise * 0.5;
    const cp = W2(x, z, rot, -w * 0.24, -d * 0.18);
    b.box(cp[0], baseY, cp[1], 0.52, rise * 0.62 + 0.9, 0.52, rot, o.wallShade, { mat: MAT.STONE, aoBottom: 0.82, aoTop: 0.98 });
    b.box(cp[0], baseY + rise * 0.62 + 0.88, cp[1], 0.66, 0.16, 0.66, rot, THEME.stoneWarm, { mat: MAT.STONE, aoBottom: 0.92, aoTop: 1 });
  }

  // Facade windows and doors.
  const cols2 = w >= 4.3;
  const wh = clamp(floorH - 0.62, 0.76, 1.02);
  const groundWinY = y + 0.62;
  const doorX = cols2 ? -w * 0.25 : -w * 0.2;
  const doorZ = d / 2 + 0.055;
  localBox(b, o, doorX, doorZ - 0.02, y, 0.96, 1.64, 0.06, THEME.stoneLight, { mat: MAT.STONE, top: false, aoBottom: 0.9, aoTop: 1 });
  localBox(b, o, doorX, doorZ + 0.03, y, 0.74, 1.48, 0.08, o.trim, { mat: MAT.WOOD, top: false, aoBottom: 0.82, aoTop: 1 });
  if (cols2) {
    addWindowFront(b, o, w * 0.27, groundWinY, 0.94, 1);
  } else {
    addWindowFront(b, o, w * 0.23, groundWinY, 0.9, 1);
  }
  addAwning(b, o, doorX + 0.1, doorZ, y);

  const backW = cols2 ? [-w * 0.24, w * 0.24] : [w * 0.18];
  for (let f = 1; f < floors; f += 1) {
    const wy = y + f * floorH + 0.3;
    const xs = cols2 ? [-w * 0.27, w * 0.27] : [w * 0.2];
    xs.forEach((lx, idx) => addWindowFront(b, o, lx, wy, wh, f * 2 + idx));
    backW.forEach((lx) => addWindowBack(b, o, lx, wy, wh));
  }
  addWindowBack(b, o, 0, groundWinY, 0.88);
  for (const side of [-1, 1]) {
    const zs = floors > 1 ? [-d * 0.22, d * 0.2] : [d * 0.12];
    zs.forEach((lz, idx) => addWindowSide(b, o, side, lz, groundWinY + (idx % 2) * floorH, wh));
  }
}

// ------------------------------------------------------------ landmarks

function addRadialPanel(b, cx, y, cz, angle, radius, width, height, color, opts = {}) {
  const p = polar(angle, radius);
  b.box(cx + p[0], y, cz + p[2], width, height, 0.1, angle, color, {
    mat: opts.mat ?? MAT.WINDOW, top: false, aoBottom: 1, aoTop: 1, glow: opts.glow ?? 0.05,
  });
}

function addDisc(b, cx, y, cz, faceRot, radius, color, opts = {}) {
  const tx = Math.cos(faceRot);
  const tz = -Math.sin(faceRot);
  const nx = Math.sin(faceRot);
  const nz = Math.cos(faceRot);
  const sides = opts.sides ?? 12;
  const emit = (r, cy, cc, offset, mat, glow) => {
    const c = [cx + nx * offset, cy, cz + nz * offset];
    for (let i = 0; i < sides; i += 1) {
      const a0 = (i / sides) * Math.PI * 2;
      const a1 = ((i + 1) / sides) * Math.PI * 2;
      const p0 = [c[0] + tx * Math.cos(a0) * r, cy + Math.sin(a0) * r, c[2] + tz * Math.cos(a0) * r];
      const p1 = [c[0] + tx * Math.cos(a1) * r, cy + Math.sin(a1) * r, c[2] + tz * Math.cos(a1) * r];
      b.tri(c, p0, p1, cc, { normal: [nx, 0, nz], ao: [1, 1, 1], mat, glow });
    }
  };
  if (opts.ringColor) emit(radius + (opts.ringWidth ?? 0.18), y, opts.ringColor, 0.025, opts.ringMat ?? MAT.METAL, 0);
  emit(radius, y, color, 0.055, opts.mat ?? MAT.STONE, opts.glow ?? 0);
}

function addTower(b, o) {
  const { x, y, z } = o;
  const r = o.radius;
  const bodyTop = y + o.h;
  b.lathe(x, z, [
    { r: r + 0.28, y: y - 0.05 }, { r: r + 0.24, y: y + 0.24 },
    { r: r, y: y + 0.3 }, { r: r * 0.97, y: bodyTop - 1.1 }, { r: r * 0.93, y: bodyTop - 0.35 },
  ], 10, o.wall, { mat: MAT.STONE, sides: 10, aoBottom: 0.78, aoTop: 1 });
  b.lathe(x, z, [
    { r: r * 0.95, y: bodyTop - 0.42 }, { r: r * 1.13, y: bodyTop - 0.26 }, { r: r * 1.13, y: bodyTop }, { r: r * 0.86, y: bodyTop + 0.18 },
  ], 10, THEME.stoneLight, { mat: MAT.STONE, aoBottom: 0.92, aoTop: 1, capTop: true });
  addRadialPanel(b, x, y + o.h * 0.58, z, o.rot, r * 0.99, 0.44, 0.95, THEME.glass);
  addRadialPanel(b, x, y + o.h * 0.58, z, o.rot + Math.PI * 0.67, r * 0.99, 0.44, 0.95, THEME.glass);
  addRadialPanel(b, x, y + o.h * 0.58, z, o.rot - Math.PI * 0.67, r * 0.99, 0.44, 0.95, THEME.glass);
  b.lathe(x, z, [
    { r: r * 1.3, y: bodyTop + 0.12 }, { r: r * 0.62, y: bodyTop + 0.42 + o.roofH * 0.52 }, { r: 0.02, y: bodyTop + 0.42 + o.roofH },
  ], 10, o.roof, { mat: MAT.ROOF, aoBottom: 0.84, aoTop: 1, rot: o.rot });
  b.lathe(x, z, [{ r: 0.5, y: bodyTop + o.roofH + 0.32 }, { r: 0.02, y: bodyTop + o.roofH + 1.0 }], 6, THEME.gold, {
    mat: MAT.METAL, aoBottom: 0.95, aoTop: 1, glow: 0.12,
  });
}

function addDome(b, o) {
  const { x, y, z, radius: r } = o;
  const top = y + o.drumH;
  b.lathe(x, z, [
    { r: r + 0.22, y: y - 0.04 }, { r: r + 0.18, y: y + 0.22 }, { r: r, y: y + 0.28 }, { r: r * 0.96, y: top - 0.35 },
  ], 12, o.wall, { mat: MAT.STONE, aoBottom: 0.8, aoTop: 1 });
  b.lathe(x, z, [
    { r: r * 0.96, y: top - 0.38 }, { r: r * 1.12, y: top - 0.22 }, { r: r * 1.12, y: top }, { r: r * 0.95, y: top + 0.12 },
  ], 12, THEME.stoneLight, { mat: MAT.STONE, aoBottom: 0.92, aoTop: 1, capTop: true });
  const prof = [];
  const rows = 6;
  for (let i = 0; i <= rows; i += 1) {
    const t = i / rows;
    const lat = t * Math.PI / 2;
    prof.push({ r: Math.max(0.025, Math.sin(lat) * r * 0.04 + Math.cos(lat) * r * 0.97), y: top + 0.1 + Math.sin(lat) * r * 1.12 });
  }
  prof[0].r = r * 0.97;
  b.lathe(x, z, prof, 16, (ri, k) => mul(o.dome, k % 2 === 0 ? 1.0 : 0.93), {
    mat: MAT.STONE, aoBottom: 0.9, aoTop: 1, rot: o.rot,
  });
  b.lathe(x, z, [
    { r: 0.42, y: top + 0.16 + r * 1.12 }, { r: 0.34, y: top + 0.52 + r * 1.12 }, { r: 0.02, y: top + 0.98 + r * 1.12 },
  ], 6, THEME.gold, { mat: MAT.METAL, aoBottom: 0.95, aoTop: 1, glow: 0.16 });
  for (let i = 0; i < 4; i += 1) {
    const a = o.rot + i * Math.PI / 2;
    addRadialPanel(b, x, y + o.drumH * 0.45, z, a, r * 0.985, 0.46, 0.9, THEME.glass);
  }
}

function addCampanile(b, o) {
  const { x, y, z, rot, w, h } = o;
  const shaftTop = y + 12.4;
  b.box(x, y - 0.04, z, w + 0.42, 0.26, w + 0.42, rot, THEME.stoneWarm, { mat: MAT.STONE, aoBottom: 0.74, aoTop: 0.9, top: false });
  b.box(x, y + 0.2, z, w, shaftTop - y - 0.2, w, rot, o.wall, { mat: MAT.STONE, aoBottom: 0.8, aoTop: 1, top: false });
  // Pilasters in pale stone on all four corners.
  for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
    const p = W2(x, z, rot, sx * (w / 2 - 0.16), sz * (w / 2 - 0.16));
    b.box(p[0], y + 0.2, p[1], 0.5, shaftTop - y - 0.36, 0.5, rot, o.trim, { mat: MAT.STONE, aoBottom: 0.82, aoTop: 1, top: false });
  }
  // String courses.
  for (const sy of [y + 4.6, y + 8.7, shaftTop - 0.25]) {
    b.box(x, sy, z, w + 0.26, 0.24, w + 0.26, rot, o.trim, { mat: MAT.STONE, aoBottom: 0.9, aoTop: 1 });
  }
  // Clock faces on all four sides.
  for (let side = 0; side < 4; side += 1) {
    const a = rot + side * Math.PI / 2;
    const p = polar(a, w / 2 + 0.06);
    addDisc(b, x + p[0], y + 8.95, z + p[2], a, 0.9, '#fff7e2', { ringColor: THEME.gold, sides: 16, mat: MAT.STONE });
    addDisc(b, x + p[0], y + 8.95, z + p[2], a, 0.12, '#6b5137', { sides: 8, mat: MAT.WOOD });
  }
  // Belfry: four corner piers, an open bell chamber, and a hipped cap.
  const belH = 3.5;
  for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
    const p = W2(x, z, rot, sx * (w / 2 - 0.34), sz * (w / 2 - 0.34));
    b.box(p[0], shaftTop, p[1], 0.68, belH, 0.68, rot, o.wall, { mat: MAT.STONE, aoBottom: 0.88, aoTop: 1, top: false });
  }
  // Arched lintels (simple beams across the opening tops).
  b.box(x, shaftTop + belH - 0.82, z, w + 0.15, 0.62, w + 0.15, rot, o.wall, { mat: MAT.STONE, aoBottom: 0.9, aoTop: 1 });
  b.box(x, shaftTop + belH - 0.2, z, w + 0.5, 0.34, w + 0.5, rot, o.trim, { mat: MAT.STONE, aoBottom: 0.92, aoTop: 1 });
  // Bell.
  b.lathe(x, z, [
    { r: 0.42, y: shaftTop + 0.5 }, { r: 0.62, y: shaftTop + 0.85 }, { r: 0.82, y: shaftTop + 1.45 }, { r: 0.86, y: shaftTop + 2.25 },
  ], 10, THEME.gold, { mat: MAT.METAL, aoBottom: 0.8, aoTop: 1, glow: 0.15, capTop: true });
  // Roof.
  const roofBase = shaftTop + belH + 0.1;
  b.lathe(x, z, [
    { r: w * 0.82, y: roofBase }, { r: w * 0.48, y: roofBase + 1.25 }, { r: 0.03, y: roofBase + 2.9 },
  ], 4, o.roof, { mat: MAT.ROOF, rot: rot + Math.PI / 4, aoBottom: 0.84, aoTop: 1 });
  b.lathe(x, z, [{ r: 0.28, y: roofBase + 2.9 }, { r: 0.02, y: roofBase + 3.6 }], 6, THEME.gold, { mat: MAT.METAL, glow: 0.16 });
}

function addChurch(b, o) {
  const { x, y, z, rot, length: L, width: Wd, h } = o;
  const topY = y + h;
  b.box(x, y - 0.03, z, Wd + 0.36, 0.22, L + 0.36, rot, THEME.stoneWarm, { mat: MAT.STONE, top: false, aoBottom: 0.75, aoTop: 0.9 });
  b.box(x, y, z, Wd, h, L, rot, o.wall, { mat: MAT.STONE, aoBottom: 0.82, aoTop: 1, top: false });
  addGableRoof(b, { x, z, rot }, topY, Wd + 0.7, L + 0.6, 2.1, o.roof, o.wall);
  // Side windows and pilasters.
  for (const side of [-1, 1]) {
    for (let i = -1; i <= 1; i += 1) {
      const lz = i * L * 0.23;
      const lx = side * (Wd / 2 + 0.055);
      sideBox(b, o, lx, lz, y + 1.9, 0.5, 1.85, 0.08, THEME.glass, { mat: MAT.WINDOW, top: false, aoBottom: 1, aoTop: 1, glow: 0.16 });
      const p = W2(x, z, rot, side * (Wd / 2 + 0.1), lz - 1.35);
      b.lathe(p[0], p[1], [{ r: 0.16, y: y + 0.15 }, { r: 0.14, y: topY - 0.25 }], 6, o.trim, { mat: MAT.STONE, aoBottom: 0.84, aoTop: 1 });
    }
  }
  // Front portal and rose window (front is local +z).
  const fz = L / 2 + 0.055;
  localBox(b, o, 0, fz - 0.02, y, 1.55, 2.7, 0.06, THEME.stoneLight, { mat: MAT.STONE, top: false, aoBottom: 0.86, aoTop: 1 });
  localBox(b, o, 0, fz + 0.03, y, 1.18, 2.42, 0.09, THEME.woodDark, { mat: MAT.WOOD, top: false, aoBottom: 0.8, aoTop: 1 });
  const front = polar(rot, L / 2 + 0.065);
  addDisc(b, x + front[0], y + h - 0.1, z + front[2], rot, 1.25, '#3a86c8', { ringColor: THEME.gold, sides: 18, mat: MAT.WINDOW, glow: 0.28 });
  addDisc(b, x + front[0], y + h - 0.1, z + front[2], rot, 0.32, THEME.gold, { sides: 10, mat: MAT.METAL, glow: 0.22 });
  // Crossing dome.
  const crossZ = -L * 0.08;
  const cp = W2(x, z, rot, 0, crossZ);
  const drumBase = topY + 1.2;
  b.lathe(cp[0], cp[1], [
    { r: o.domeRadius + 0.2, y: topY - 0.1 }, { r: o.domeRadius, y: topY + 0.15 }, { r: o.domeRadius, y: drumBase + o.domeDrum - 0.25 },
  ], 14, o.wall, { mat: MAT.STONE, aoBottom: 0.82, aoTop: 1 });
  b.lathe(cp[0], cp[1], [
    { r: o.domeRadius, y: drumBase + o.domeDrum - 0.32 }, { r: o.domeRadius + 0.22, y: drumBase + o.domeDrum - 0.12 }, { r: o.domeRadius + 0.2, y: drumBase + o.domeDrum + 0.05 },
  ], 14, o.trim, { mat: MAT.STONE, aoBottom: 0.92, aoTop: 1, capTop: true });
  const prof = [];
  for (let i = 0; i <= 6; i += 1) {
    const lat = (i / 6) * Math.PI / 2;
    prof.push({ r: Math.max(0.03, Math.cos(lat) * o.domeRadius + Math.sin(lat) * 0.04), y: drumBase + o.domeDrum + 0.08 + Math.sin(lat) * o.domeRadius * 1.12 });
  }
  b.lathe(cp[0], cp[1], prof, 18, (ri, k) => mul(o.dome, k % 2 === 0 ? 1 : 0.92), { mat: MAT.STONE, aoBottom: 0.9, aoTop: 1 });
  const domeTop = drumBase + o.domeDrum + 0.08 + o.domeRadius * 1.12;
  b.lathe(cp[0], cp[1], [{ r: 0.45, y: domeTop - 0.05 }, { r: 0.3, y: domeTop + 0.52 }, { r: 0.03, y: domeTop + 1.3 }], 8, THEME.gold, {
    mat: MAT.METAL, aoBottom: 0.95, aoTop: 1, glow: 0.15,
  });
  for (let i = 0; i < 6; i += 1) {
    const a = rot + i * Math.PI / 3;
    addRadialPanel(b, cp[0], topY + 1.6, cp[1], a, o.domeRadius + 0.02, 0.58, 1.7, THEME.glass, { glow: 0.18 });
  }
}

function addLighthouse(b, o) {
  const { x, y, z, baseR, topR, h } = o;
  b.lathe(x, z, [{ r: baseR + 0.7, y: y - 0.08 }, { r: baseR + 0.55, y: y + 0.35 }, { r: baseR + 0.1, y: y + 0.5 }], 14, THEME.stoneWarm, {
    mat: MAT.STONE, aoBottom: 0.76, aoTop: 0.96, capTop: true,
  });
  const bands = [
    [0.5, 3.5, o.wall],
    [3.5, 5.0, o.stripe],
    [5.0, 8.2, o.wall],
    [8.2, 9.6, o.stripe],
  ];
  for (const [a, bY, color] of bands) {
    const ra = baseR + (topR - baseR) * (a / h);
    const rb = baseR + (topR - baseR) * (bY / h);
    b.lathe(x, z, [{ r: ra, y: y + a }, { r: rb, y: y + bY }], 14, color, { mat: MAT.STONE, aoBottom: 0.84, aoTop: 1 });
  }
  // Gallery and lantern room.
  const galY = y + 9.65;
  b.lathe(x, z, [{ r: topR + 0.15, y: galY - 0.25 }, { r: topR + 0.8, y: galY - 0.12 }, { r: topR + 0.8, y: galY + 0.05 }, { r: topR + 0.7, y: galY + 0.1 }], 14, o.cap, {
    mat: MAT.STONE, aoBottom: 0.86, aoTop: 1, capTop: true,
  });
  for (let i = 0; i < 12; i += 1) {
    const a = (i / 12) * Math.PI * 2;
    const p = polar(a, topR + 0.72);
    b.beam([x + p[0], galY + 0.1, z + p[2]], [x + p[0], galY + 0.86, z + p[2]], 0.07, THEME.woodDark, { mat: MAT.METAL, ao: [0.9, 0.9, 1, 1] });
  }
  b.lathe(x, z, [{ r: topR + 0.74, y: galY + 0.84 }, { r: topR + 0.76, y: galY + 0.92 }, { r: topR + 0.68, y: galY + 0.96 }], 12, THEME.woodDark, {
    mat: MAT.METAL, aoBottom: 0.95, aoTop: 1,
  });
  b.lathe(x, z, [{ r: 1.14, y: galY + 0.1 }, { r: 1.14, y: galY + 1.85 }, { r: 0.96, y: galY + 1.98 }], 12, '#fff1c0', {
    mat: MAT.LANTERN, glow: 0.95, aoBottom: 1, aoTop: 1, capTop: true,
  });
  b.lathe(x, z, [{ r: 1.38, y: galY + 1.98 }, { r: 0.55, y: galY + 2.7 }, { r: 0.03, y: galY + 3.35 }], 12, o.cap, {
    mat: MAT.ROOF, aoBottom: 0.86, aoTop: 1,
  });
  b.lathe(x, z, [{ r: 0.26, y: galY + 3.25 }, { r: 0.03, y: galY + 4.1 }], 6, o.gold, { mat: MAT.METAL, glow: 0.2 });
  for (let i = 0; i < 4; i += 1) {
    const a = o.rot + i * Math.PI / 2 + 0.4;
    addRadialPanel(b, x, y + 4.2, z, a, 1.72, 0.38, 0.86, THEME.glass);
  }
  // Keeper's cottage beside the tower.
  const cp = polar(o.rot + Math.PI / 2, 3.7);
  const cottage = {
    x: x + cp[0], z: z + cp[2], y: y + 0.02, rot: o.rot, w: 4.3, d: 3.2, h: 2.5, roofH: 1.2,
    floorH: 1.5, floors: 1, wall: o.wall, wallShade: mixHex(o.wall, '#d2aa80', 0.2), roof: THEME.roofs[2],
    shutter: THEME.shutters[1], trim: THEME.doors[1], flowers: true, awning: null, chimney: true,
    roofType: 'gable', flat: false, angle: o.angle + 1, roofTypeOverride: false,
  };
  if (landAt(cottage.x, cottage.z)) addVilla(b, null, cottage);
}

function addPavilion(b, o) {
  const { x, y, z, rot, size, h } = o;
  b.box(x, y - 0.02, z, size + 0.7, 0.22, size + 0.7, rot, THEME.stoneWarm, { mat: MAT.STONE, aoBottom: 0.76, aoTop: 0.9 });
  for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
    const p = W2(x, z, rot, sx * size * 0.42, sz * size * 0.42);
    b.lathe(p[0], p[1], [{ r: 0.26, y: y + 0.18 }, { r: 0.22, y: y + h - 0.15 }], 8, o.wall, { mat: MAT.STONE, aoBottom: 0.84, aoTop: 1 });
    b.box(p[0], y + h - 0.32, p[1], 0.58, 0.22, 0.58, rot, THEME.stoneLight, { mat: MAT.STONE });
  }
  b.box(x, y + h - 0.12, z, size + 0.35, 0.28, size + 0.35, rot, o.wall, { mat: MAT.STONE, aoBottom: 0.9, aoTop: 1 });
  b.lathe(x, z, [
    { r: (size + 0.9) * 0.68, y: y + h + 0.14 }, { r: (size + 0.9) * 0.34, y: y + h + 0.95 }, { r: 0.04, y: y + h + 1.65 },
  ], 4, o.roof, { mat: MAT.CLOTH, rot: rot + Math.PI / 4, aoBottom: 0.86, aoTop: 1, sway: 0.04 });
  // Market table and baskets under the loggia.
  b.box(x, y + 0.22, z, size * 0.66, 0.62, 0.95, rot, THEME.wood, { mat: MAT.WOOD, aoBottom: 0.8, aoTop: 1 });
  const topY = y + 0.86;
  for (let i = 0; i < 4; i += 1) {
    const p = W2(x, z, rot, -size * 0.26 + i * size * 0.17, 0);
    b.blob(p[0], topY + 0.16, p[1], 0.24, 0.2, 0.24, [THEME.lemon, '#ff8b5a', '#ff5fa2', '#8fcb58'][i], {
      mat: MAT.FOLIAGE, rings: 3, sides: 6, sway: 0.04, aoBottom: 0.86, aoTop: 1.05,
    });
  }
}

// ------------------------------------------------------------ trees

function addCypress(b, o) {
  const { x, y, z, height, size, color, phase } = o;
  b.lathe(x, z, [{ r: 0.22, y: y - 0.05 }, { r: 0.17, y: y + height * 0.22 }], 6, THEME.palmTrunk, { mat: MAT.WOOD, aoBottom: 0.75, aoTop: 0.9 });
  const layers = [
    { r: size * 1.05, y0: y + height * 0.14, ym: y + height * 0.46, rMid: size * 0.82, top: y + height * 0.64 },
    { r: size * 0.84, y0: y + height * 0.36, ym: y + height * 0.7, rMid: size * 0.56, top: y + height * 0.86 },
    { r: size * 0.54, y0: y + height * 0.62, ym: y + height * 0.86, rMid: size * 0.34, top: y + height },
  ];
  layers.forEach((layer, idx) => {
    const cc = mul(color, idx === 0 ? 0.9 : idx === 1 ? 1.0 : 1.12);
    b.lathe(x, z, [
      { r: layer.r, y: layer.y0 },
      { r: layer.rMid, y: layer.ym },
      { r: 0.03, y: layer.top },
    ], 8, cc, {
      mat: MAT.FOLIAGE, aoBottom: 0.74, aoTop: 1.05, sway: 0.35, swayProfile: true, swayBase: 0.4, phase,
    });
  });
}

function addPalm(b, o) {
  const { x, y, z, height, size, lean, leanDir, color, trunk, phase, fronds } = o;
  const ldx = Math.sin(leanDir);
  const ldz = Math.cos(leanDir);
  const segments = 6;
  let topX = x;
  let topY = y + height;
  let topZ = z;
  let prev = [x, y, z];
  for (let i = 1; i <= segments; i += 1) {
    const t = i / segments;
    const off = lean * Math.pow(t, 1.75);
    const p = [x + ldx * off, y + height * t, z + ldz * off];
    const r0 = 0.3 - 0.13 * ((i - 1) / segments);
    const r1 = 0.3 - 0.13 * t;
    // A leaning trunk: short cylinder approximations between segment rings.
    const mid = [(prev[0] + p[0]) / 2, (prev[1] + p[1]) / 2, (prev[2] + p[2]) / 2];
    b.lathe(mid[0], mid[2], [
      { r: r0, y: prev[1] - 0.04 }, { r: r1, y: p[1] + 0.06 },
    ], 6, i % 2 === 0 ? trunk : shadeHex(trunk, 0.9), {
      mat: MAT.WOOD, aoBottom: 0.8, aoTop: 0.98, phase,
    });
    prev = p;
    topX = p[0]; topY = p[1]; topZ = p[2];
  }
  // Crown knot.
  b.blob(topX, topY, topZ, 0.42, 0.34, 0.42, color, { mat: MAT.FOLIAGE, rings: 4, sides: 7, sway: 0.25, phase });
  for (let f = 0; f < fronds; f += 1) {
    const a = (f / fronds) * Math.PI * 2 + 0.35 + phase * 0.2;
    const dx = Math.sin(a);
    const dz = Math.cos(a);
    const sx = Math.cos(a);
    const sz = -Math.sin(a);
    const len = size * (1.5 + ((f * 37) % 10) / 22);
    const segmentsF = 4;
    let prevEdge = null;
    for (let s = 0; s <= segmentsF; s += 1) {
      const t = s / segmentsF;
      const dist = len * t;
      const lift = 0.55 * Math.sin(t * Math.PI * 0.72) - 0.95 * t * t;
      const cx0 = topX + dx * dist;
      const cy0 = topY + 0.15 + lift * size * 0.55;
      const cz0 = topZ + dz * dist;
      const halfW = size * 0.3 * Math.sin(Math.PI * (0.14 + 0.8 * t)) * (1 - 0.45 * t);
      const pl = [cx0 - sx * halfW, cy0 - 0.05 * t, cz0 - sz * halfW];
      const pr = [cx0 + sx * halfW, cy0 - 0.05 * t, cz0 + sz * halfW];
      if (prevEdge) {
        const cols = [mul(color, 0.82), mul(color, 0.98), mul(color, 1.08), mul(color, 0.9)];
        b.quad(prevEdge[0], prevEdge[1], pr, pl, color, {
          up: true, colors: cols, mat: MAT.FOLIAGE, ao: [0.78, 0.78, 1, 1], sway: 0.28 + 0.3 * t, phase: phase + f,
        });
        // A folded lower face gives the frond some body from below.
        b.quad(prevEdge[0], prevEdge[1], pr, pl, mul(color, 0.72), {
          down: true, mat: MAT.FOLIAGE, ao: [0.66, 0.66, 0.86, 0.86], sway: 0.28 + 0.3 * t, phase: phase + f,
        });
      }
      prevEdge = [pl, pr];
    }
  }
}

function addCanopyTree(b, o) {
  const { x, y, z, height, size, color, trunk, phase } = o;
  b.lathe(x, z, [{ r: 0.52, y: y - 0.05 }, { r: 0.4, y: y + 0.3 }, { r: 0.24, y: y + height }], 7, trunk, {
    mat: MAT.WOOD, aoBottom: 0.78, aoTop: 0.95,
  });
  const mat = o.species === 'blossom' ? MAT.FLOWER : MAT.FOLIAGE;
  const cy = y + height + size * 0.34;
  const blobs = o.blobs ?? 3;
  for (let i = 0; i < blobs; i += 1) {
    const a = (i / Math.max(1, blobs)) * Math.PI * 2 + phase;
    const rad = i === 0 ? 0 : size * 0.42;
    const bx = x + Math.sin(a) * rad;
    const bz = z + Math.cos(a) * rad;
    const by = cy + (i === 0 ? size * 0.14 : -size * 0.08 + (i % 2) * size * 2.15 * 0.08);
    const rr = i === 0 ? size * 0.92 : size * 0.68;
    b.blob(bx, by, bz, rr, rr * 0.86, rr, mul(color, i === 0 ? 1.0 : i % 2 === 0 ? 0.9 : 1.08), {
      mat, rings: 5, sides: 8, sway: 0.22, phase: phase + i * 0.7, aoBottom: 0.74, aoTop: 1.06,
    });
  }
}

// ------------------------------------------------------------ bridges, stairs, docks, fountain, crystal

function addBridge(b, bridge) {
  const a = bridge.angle;
  const mid = bridge.midRadius;
  const sinA = Math.sin(a);
  const cosA = Math.cos(a);
  const BP = (u, y, v) => [sinA * (mid + u) + cosA * v, y, cosA * (mid + u) - sinA * v];
  const half = bridge.span / 2;
  const archHalf = (CANALS[bridge.canal].r1 - CANALS[bridge.canal].r0) / 2 + 0.55;
  const archRise = bridge.rise + 0.34;
  const baseArch = WATER_Y + 0.2;
  const deckY = (u) => {
    const t = (u + half) / bridge.span;
    const base = bridge.yIn + (bridge.yOut - bridge.yIn) * t;
    const hump = Math.cos(clamp(u / half, -1, 1) * Math.PI / 2);
    return base + bridge.rise * Math.pow(hump, 1.15);
  };
  const archY = (u) => {
    if (Math.abs(u) >= archHalf) return -0.95;
    const k = Math.sqrt(Math.max(0, 1 - (u * u) / (archHalf * archHalf)));
    return baseArch + archRise * k;
  };
  const steps = 14;
  const us = [];
  for (let i = 0; i <= steps; i += 1) us.push(-half + (i / steps) * bridge.span);
  const archUs = [];
  for (let i = 0; i <= 10; i += 1) archUs.push(-archHalf + (i / 10) * archHalf * 2);
  const halfW = bridge.width / 2;
  const cutR = bridge.width / 2 + 0.02;
  const tangentPos = [cosA, 0, -sinA];
  const tangentNeg = [-cosA, 0, sinA];
  // Spandrel walls.
  for (const side of [-1, 1]) {
    const v = side * halfW;
    const n = side > 0 ? tangentPos : tangentNeg;
    for (let i = 0; i < us.length - 1; i += 1) {
      const u0 = us[i];
      const u1 = us[i + 1];
      const d0 = deckY(u0);
      const d1 = deckY(u1);
      const a0 = Math.max(archY(u0), -0.95);
      const a1 = Math.max(archY(u1), -0.95);
      // lower spandrel (from springing up to the voussoir band)
      b.quad(BP(u0, Math.min(a0 + 0.22, d0 - 0.02), v), BP(u1, Math.min(a1 + 0.22, d1 - 0.02), v), BP(u1, d1, v), BP(u0, d0, v),
        bridge.stone, { normal: n, mat: MAT.STONE, ao: [0.8, 0.8, 0.98, 0.98] });
      // voussoir trim strip
      b.quad(BP(u0, a0, v), BP(u1, a1, v), BP(u1, Math.min(a1 + 0.22, d1 - 0.02), v), BP(u0, Math.min(a0 + 0.22, d0 - 0.02), v),
        bridge.trim, { normal: n, mat: MAT.STONE, ao: [0.78, 0.78, 0.92, 0.92] });
    }
    // Parapet above the deck.
    for (let i = 0; i < us.length - 1; i += 1) {
      const u0 = us[i];
      const u1 = us[i + 1];
      const d0 = deckY(u0);
      const d1 = deckY(u1);
      const pv0 = side * (halfW - 0.14);
      const pv1 = side * (halfW - 0.03);
      b.quad(BP(u0, d0, side * halfW), BP(u1, d1, side * halfW), BP(u1, d1 + 0.42, side * halfW), BP(u0, d0 + 0.42, side * halfW),
        bridge.stone, { normal: n, mat: MAT.STONE, ao: [0.9, 0.9, 1, 1] });
      b.quad(BP(u0, d0, pv0), BP(u1, d1, pv0), BP(u1, d1 + 0.42, pv0), BP(u0, d0 + 0.42, pv0),
        THEME.stoneLight, { normal: side > 0 ? tangentNeg : tangentPos, mat: MAT.STONE, ao: [0.9, 0.9, 1, 1] });
      b.quad(BP(u0, d0 + 0.42, pv0), BP(u1, d1 + 0.42, pv0), BP(u1, d1 + 0.42, side * halfW), BP(u0, d0 + 0.42, side * halfW),
        THEME.stoneLight, { normal: [0, 1, 0], mat: MAT.STONE, ao: [1, 1, 1, 1] });
    }
    // Parapet end posts.
    for (const u of [-half, half]) {
      const py = deckY(u);
      const p = BP(u, py + 0.35, side * (halfW - 0.03));
      b.box(p[0], py - 0.05, p[2], 0.62, 0.72, 0.62, a + Math.PI / 2, THEME.stoneLight, { mat: MAT.STONE, aoBottom: 0.86, aoTop: 1 });
    }
  }
  // Deck surface.
  for (let i = 0; i < us.length - 1; i += 1) {
    const u0 = us[i];
    const u1 = us[i + 1];
    const d0 = deckY(u0);
    const d1 = deckY(u1);
    const c0 = i % 2 === 0 ? bridge.stone : mixHex(bridge.stone, THEME.stoneLight, 0.55);
    b.quad(BP(u0, d0, -halfW), BP(u1, d1, -halfW), BP(u1, d1, halfW), BP(u0, d0, halfW), c0, {
      normal: [0, 1, 0], mat: MAT.STONE, ao: [0.92, 0.92, 0.98, 0.98],
    });
  }
  // Arched soffit under the opening.
  for (let i = 0; i < archUs.length - 1; i += 1) {
    const u0 = archUs[i];
    const u1 = archUs[i + 1];
    const a0 = archY(u0);
    const a1 = archY(u1);
    b.quad(BP(u0, a0, -cutR), BP(u1, a1, -cutR), BP(u1, a1, cutR), BP(u0, a0, cutR), THEME.stoneShadow, {
      normal: [0, -1, 0], mat: MAT.STONE, ao: [0.62, 0.62, 0.72, 0.72],
    });
  }
  // Solid abutment fills on land (under the approaches, from ground to deck).
  for (const [ua, ub] of [[-half, -archHalf], [archHalf, half]]) {
    if (ub <= ua) continue;
    const dA = deckY(ua);
    const dB = deckY(ub);
    const ground = Math.min(bridge.yIn, bridge.yOut) - 0.25;
    for (const side of [-1, 1]) {
      const v = side * halfW;
      b.quad(BP(ua, ground, v), BP(ub, ground, v), BP(ub, dB, v), BP(ua, dA, v), bridge.stone, {
        normal: side > 0 ? tangentPos : tangentNeg, mat: MAT.STONE, ao: [0.72, 0.72, 0.96, 0.96],
      });
    }
    b.quad(BP(ua, ground, -halfW), BP(ub, ground, -halfW), BP(ub, dB, halfW), BP(ua, dA, halfW), THEME.stoneShadow, {
      normal: [0, -1, 0], mat: MAT.STONE, ao: [0.56, 0.56, 0.7, 0.7],
    });
    // End face toward the water.
    const ue = ua < 0 ? ub : ua;
    const nf = ua < 0 ? BP(ue, 0, 0) : BP(ue - 1, 0, 0);
    void nf;
    const faceU = ua < 0 ? ub : ua;
    const yG = ground;
    const yD = deckY(faceU);
    b.quad(BP(faceU, yG, -halfW), BP(faceU, yD, -halfW), BP(faceU, yD, halfW), BP(faceU, yG, halfW), bridge.stone, {
      normal: ua < 0 ? [-sinA, 0, -cosA] : [sinA, 0, cosA], mat: MAT.STONE, ao: [0.74, 0.96, 0.96, 0.74],
    });
  }
}

function addStairs(b, stair) {
  const { x, z, yTop, dir, width, steps, run, rise, color } = stair;
  const rot = Math.atan2(dir[0], dir[1]);
  const perp = [dir[1], -dir[0]];
  for (let i = 0; i < steps; i += 1) {
    const along = (i + 0.5) * run;
    const top = yTop - (i + 1) * rise;
    const cx = x + dir[0] * along;
    const cz = z + dir[1] * along;
    const cc = i % 2 === 0 ? color : mixHex(color, THEME.stoneLight, 0.45);
    b.box(cx, 0.06, cz, width, top - 0.06, run + 0.02, rot, cc, {
      mat: MAT.STONE, aoBottom: 0.58, aoTop: 0.98, topColor: mixHex(cc, '#fff4da', 0.25),
    });
    // Low cheek walls on both sides, stepping down with the stairs.
    for (const s of [-1, 1]) {
      const px = cx + perp[0] * s * (width / 2 - 0.09);
      const pz = cz + perp[1] * s * (width / 2 - 0.09);
      b.box(px, 0.06, pz, 0.2, top + 0.16 - 0.06, run + 0.02, rot, THEME.stoneWarm, {
        mat: MAT.STONE, aoBottom: 0.64, aoTop: 0.98,
      });
    }
  }
}

function addDock(b, dock) {
  const rot = Math.atan2(dock.dir[0], dock.dir[1]);
  const perp = [dock.dir[1], -dock.dir[0]];
  if (dock.kind === 'stone') {
    const len = dock.length;
    const w = dock.width;
    for (let i = 0; i < 5; i += 1) {
      const along = (i + 0.5) * (len / 5);
      const cx = dock.x + dock.dir[0] * along;
      const cz = dock.z + dock.dir[1] * along;
      const top = dock.y - i * 0.015;
      b.box(cx, 0.1, cz, w - i * 0.05, top - 0.1, len / 5 + 0.02, rot, i % 2 === 0 ? THEME.stone : THEME.stoneLight, {
        mat: MAT.STONE, aoBottom: 0.56, aoTop: 0.98, topColor: mixHex(THEME.stoneLight, '#ffffff', 0.12),
      });
    }
    // End steps and bollards.
    for (let s = 0; s < 2; s += 1) {
      const along = len + (s + 0.5) * 0.44;
      const cx = dock.x + dock.dir[0] * along;
      const cz = dock.z + dock.dir[1] * along;
      b.box(cx, 0.08, cz, w - 1.2, 0.26 - s * 0.11, 0.44, rot, THEME.stoneWarm, { mat: MAT.STONE, aoBottom: 0.58, aoTop: 0.96 });
    }
    for (const s of [-1, 1]) {
      for (const along of [1.2, len - 1.2]) {
        const px = dock.x + dock.dir[0] * along + perp[0] * s * (w / 2 - 0.34);
        const pz = dock.z + dock.dir[1] * along + perp[1] * s * (w / 2 - 0.34);
        b.lathe(px, pz, [{ r: 0.25, y: dock.y }, { r: 0.2, y: dock.y + 0.12 }, { r: 0.22, y: dock.y + 0.52 }, { r: 0.13, y: dock.y + 0.66 }], 8, THEME.bronze, {
          mat: MAT.METAL, aoBottom: 0.84, aoTop: 1, glow: 0.08,
        });
      }
    }
    return;
  }
  const planks = Math.max(7, Math.round(dock.length / 0.58));
  const plankLen = dock.length / planks;
  for (let i = 0; i < planks; i += 1) {
    const along = (i + 0.5) * plankLen;
    const cx = dock.x + dock.dir[0] * along;
    const cz = dock.z + dock.dir[1] * along;
    const color = THEME.planks[i % THEME.planks.length];
    const wobble = (i % 3 - 1) * 0.018;
    b.box(cx, dock.y - 0.14, cz, dock.width + wobble, 0.15, plankLen - 0.045, rot, color, {
      mat: MAT.WOOD, aoBottom: 0.65, aoTop: 0.96,
    });
  }
  // Cross beams and posts.
  for (let i = 0; i <= 4; i += 1) {
    const along = (i / 4) * (dock.length - 0.3) + 0.15;
    const cx = dock.x + dock.dir[0] * along;
    const cz = dock.z + dock.dir[1] * along;
    b.box(cx, dock.y - 0.33, cz, dock.width + 0.32, 0.16, 0.2, rot, THEME.woodDark, { mat: MAT.WOOD, aoBottom: 0.68, aoTop: 0.9 });
    for (const s of [-1, 1]) {
      const px = cx + perp[0] * s * (dock.width / 2 - 0.06);
      const pz = cz + perp[1] * s * (dock.width / 2 - 0.06);
      b.lathe(px, pz, [
        { r: 0.17, y: -0.95 }, { r: 0.16, y: 0.16 }, { r: 0.14, y: dock.y + 0.32 }, { r: 0.2, y: dock.y + 0.42 }, { r: 0.08, y: dock.y + 0.55 },
      ], 7, i === 0 || i === 4 ? THEME.wood : THEME.woodDark, { mat: MAT.WOOD, aoBottom: 0.55, aoTop: 0.96 });
    }
  }
}

function addSkyBase(b, city) {
  // Layered ocean diorama plinth: turquoise resin, sand, rock, dark base tray.
  const strata = [
    [-2.8, -0.02, ['#2bb9b8', '#1ea2b5', '#1286a5']],
    [-4.8, -2.8, ['#e7cb9d', '#d8b582', '#c39a6d']],
    [-7.6, -4.8, ['#b48660', '#9c7356', '#856049']],
  ];
  for (const [y0, y1, cols] of strata) {
    const steps = 3;
    for (let s = 0; s < steps; s += 1) {
      const a = y0 + ((y1 - y0) * s) / steps;
      const c = y0 + ((y1 - y0) * (s + 1)) / steps;
      b.lathe(0, 0, [{ r: SEA_RADIUS, y: a }, { r: SEA_RADIUS, y: c }], 64, cols[s % cols.length], {
        mat: MAT.ROCK, aoBottom: 0.74 + s * 0.07, aoTop: 0.8 + s * 0.07,
      });
    }
  }
  b.lathe(0, 0, [
    { r: OUTER_BASE_RADIUS, y: -10.6 },
    { r: OUTER_BASE_RADIUS, y: -8.0 },
    { r: BASE_RADIUS - 0.4, y: -8.0 },
    { r: BASE_RADIUS - 0.4, y: -7.6 },
    { r: OUTER_BASE_RADIUS - 2.4, y: -7.6 },
  ], 64, '#6a4e3e', { mat: MAT.ROCK, aoBottom: 0.7, aoTop: 0.95 });
  // Gold lip around the base tray.
  b.lathe(0, 0, [
    { r: OUTER_BASE_RADIUS + 0.12, y: -9.65 }, { r: OUTER_BASE_RADIUS + 0.12, y: -9.35 },
  ], 64, THEME.gold, { mat: MAT.METAL, aoBottom: 0.86, aoTop: 1, glow: 0.1 });
  // Shallow lagoon shelf (caustics live here) and dark deep seabed.
  b.lathe(0, 0, [{ r: SEA_RADIUS - 1.5, y: -0.92 }, { r: 99, y: -0.78 }], 64, THEME.seabed, {
    mat: MAT.SEABED, aoBottom: 0.7, aoTop: 0.9, capTop: true,
  });
  b.lathe(0, 0, [{ r: SEA_RADIUS - 0.5, y: -3.4 }, { r: SEA_RADIUS - 0.5, y: -3.42 }], 64, THEME.seabedDeep, {
    mat: MAT.SEABED, aoBottom: 0.55, aoTop: 0.55, capTop: true,
  });
}

function addTerrainBand(b, band, bandIndex) {
  const H = HARBOR.angle;
  const harborCut = band.r0 >= HARBOR.inner - 0.01;
  const start = harborCut ? H + HARBOR.half : 0;
  const end = harborCut ? H - HARBOR.half + Math.PI * 2 : Math.PI * 2;
  const segs = bandIndex === 4 ? 132 : bandIndex === 0 ? 72 : 96;
  const isFull = !harborCut;
  const count = segs;
  const angleAt = (i) => start + (end - start) * (i / count);
  const bottomY = -0.98;
  const topColor = band.top;
  const wallColor = band.wall;

  const radialBounds = (angle, i) => {
    if (band.key === 'piazza') return [0, band.r1];
    if (band.key === 'coast') return [band.r0, outerRadiusAt(angle)];
    return [band.r0, band.r1];
  };

  for (let i = 0; i < count; i += 1) {
    const a0 = angleAt(i);
    const a1 = isFull && i === count - 1 ? start + Math.PI * 2 : angleAt(i + 1);
    const rA = radialBounds(a0);
    const rB = radialBounds(a1);
    const r0a = rA[0], r1a = rA[1];
    const r0b = rB[0], r1b = rB[1];
    const y = band.y;
    const p00 = [Math.sin(a0) * r0a, y, Math.cos(a0) * r0a];
    const p01 = [Math.sin(a1) * r0b, y, Math.cos(a1) * r0b];
    const p11 = [Math.sin(a1) * r1b, y, Math.cos(a1) * r1b];
    const p10 = [Math.sin(a0) * r1a, y, Math.cos(a0) * r1a];
    const tone = 1 + 0.007 * Math.sin(a0 * 5 + bandIndex * 2.1) + 0.004 * Math.sin(a0 * 11 + 1.7);
    const toneB = 1 + 0.007 * Math.sin(a1 * 5 + bandIndex * 2.1) + 0.004 * Math.sin(a1 * 11 + 1.7);
    const edge = bandIndex === 4 ? 0.87 : 0.9;
    const innerShade = band.key === 'piazza' ? 0.96 : 0.93;
    // Top surface. Coast gets a mottled lawn/sand mix; other bands have a cobbled lane ring.
    if (band.key === 'coast') {
      const colors = [mul(topColor, tone * 0.95), mul(topColor, toneB * 0.95), mul(mixHex(topColor, '#d9cc7a', 0.35), toneB), mul(mixHex(topColor, '#d9cc7a', 0.35), tone)];
      b.quad(p00, p01, p11, p10, topColor, { normal: [0, 1, 0], colors, ao: [edge, edge, edge, edge], mat: MAT.TERRAIN });
    } else if (band.key === 'piazza') {
      // Center fan, a cream paving ring, a cobalt mosaic inlay and an outer rim.
      const c = [0, y + 0.008, 0];
      const ringPts = (r, a) => [Math.sin(a) * r, y + 0.018, Math.cos(a) * r];
      const eA = ringPts(band.r1, a0);
      const eB = ringPts(band.r1, a1);
      const qA0 = ringPts(12.4, a0), qA1 = ringPts(12.4, a1);
      const sA0 = ringPts(14.2, a0), sA1 = ringPts(14.2, a1);
      const innerC = mul(mixHex(topColor, THEME.stoneLight, 0.24), tone);
      b.tri(c, qA1, qA0, topColor, { normal: [0, 1, 0], ao: [0.96, 0.95, 0.95], mat: MAT.TERRAIN, colors: [innerC, innerC, innerC] });
      b.quad(qA0, qA1, sA1, sA0, '#1f76c9', { normal: [0, 1, 0], mat: MAT.STONE, ao: [0.95, 0.95, 0.97, 0.97] });
      b.quad(sA0, sA1, eB, eA, topColor, { normal: [0, 1, 0], mat: MAT.TERRAIN, ao: [0.95, 0.95, 0.91, 0.91], colors: ['#ecd7ac', '#ecd7ac', '#e6cfa0', '#e6cfa0'] });
    } else {
      const mid = (r0a + r1a) / 2;
      const laneHalf = band.key === 'coast' ? 0 : 1.25;
      const laneColor = THEME.cobble;
      const parts = [
        [r0a, Math.max(r0a + 0.1, mid - laneHalf), band.r1 == null ? 0 : 1, innerShade, edge],
        [Math.max(r0a + 0.2, mid - laneHalf), Math.min(r1a - 0.2, mid + laneHalf), 0.5, 0.95, 0.95],
        [Math.min(r1a - 0.2, mid + laneHalf), r1a, 0, edge, 0.88],
      ];
      for (const [ra, rb, kind, aoIn, aoOut] of parts) {
        if (rb <= ra + 0.05) continue;
        const r0aa = ra, r1aa = rb;
        const r0bb = Math.min(r1b, ra);
        const r1bb = rb;
        // Interpolate outer boundary for coast-like bands (all constant here except outer).
        const tA = (r0aa - r0a) / Math.max(0.001, r1a - r0a);
        const tA2 = (r1aa - r0a) / Math.max(0.001, r1a - r0a);
        const tB = (r0bb - r0b) / Math.max(0.001, r1b - r0b);
        const tB2 = (r1bb - r0b) / Math.max(0.001, r1b - r0b);
        const rInA = r0a + (r1a - r0a) * tA;
        const rOutA = r0a + (r1a - r0a) * tA2;
        const rInB = r0b + (r1b - r0b) * tB;
        const rOutB = r0b + (r1b - r0b) * tB2;
        const a00 = [Math.sin(a0) * rInA, y + (kind === 0.5 ? 0.01 : 0), Math.cos(a0) * rInA];
        const a01 = [Math.sin(a1) * rInB, y + (kind === 0.5 ? 0.01 : 0), Math.cos(a1) * rInB];
        const a11 = [Math.sin(a1) * rOutB, y + (kind === 0.5 ? 0.01 : 0), Math.cos(a1) * rOutB];
        const a10 = [Math.sin(a0) * rOutA, y + (kind === 0.5 ? 0.01 : 0), Math.cos(a0) * rOutA];
        const col = kind === 0.5 ? laneColor : topColor;
        const cA = mul(col, tone * (kind === 0.5 ? 1 : 1));
        const cB = mul(col, toneB);
        b.quad(a00, a01, a11, a10, col, {
          normal: [0, 1, 0], colors: [cA, cB, cB, cA], ao: [aoIn, aoIn, aoOut, aoOut], mat: MAT.TERRAIN,
        });
      }
    }

    // Inner quay wall (facing the canal / centre).
    if (r0a > 0.1) {
      const wTop = mul(wallColor, 0.97);
      const wBot = mul(wallColor, 0.58);
      const aTop = [Math.sin(a0) * r0a, y, Math.cos(a0) * r0a];
      const bTop = [Math.sin(a1) * r0b, y, Math.cos(a1) * r0b];
      const aBot = [aTop[0], bottomY, aTop[2]];
      const bBot = [bTop[0], bottomY, bTop[2]];
      b.quad(aTop, bTop, bBot, aBot, wallColor, {
        colors: [wTop, wTop, wBot, wBot], mat: MAT.STONE, ao: [0.9, 0.9, 0.6, 0.6],
        normal: [-Math.sin((a0 + a1) / 2), 0, -Math.cos((a0 + a1) / 2)],
      });
      // Pale coping stone along the quay edge.
      const capOut = 0.34;
      const aCap = [Math.sin(a0) * (r0a + capOut), y + 0.035, Math.cos(a0) * (r0a + capOut)];
      const bCap = [Math.sin(a1) * (r0b + capOut), y + 0.035, Math.cos(a1) * (r0b + capOut)];
      b.quad(aTop, bTop, bCap, aCap, THEME.stoneLight, {
        normal: [0, 1, 0], mat: MAT.STONE, ao: [1, 1, 1, 1],
      });
    }
    // Outer coast / quay wall.
    const rOuterWallA = r1a;
    const rOuterWallB = r1b;
    const oTopA = [Math.sin(a0) * rOuterWallA, y, Math.cos(a0) * rOuterWallA];
    const oTopB = [Math.sin(a1) * rOuterWallB, y, Math.cos(a1) * rOuterWallB];
    const rockTop = band.key === 'coast' ? THEME.cliff : wallColor;
    const rockBot = band.key === 'coast' ? '#7f624d' : wallColor;
    const oBotA = [oTopA[0] * 1.008, bottomY, oTopA[2] * 1.008];
    const oBotB = [oTopB[0] * 1.008, bottomY, oTopB[2] * 1.008];
    const wc0 = mul(rockTop, 0.95 + 0.06 * Math.sin(a0 * 9 + 1));
    const wc1 = mul(rockTop, 0.95 + 0.06 * Math.sin(a1 * 9 + 1));
    b.quad(oTopA, oTopB, oBotB, oBotA, rockTop, {
      colors: [wc0, wc1, mul(rockBot, 0.56), mul(rockBot, 0.56)], mat: band.key === 'coast' ? MAT.ROCK : MAT.STONE,
      ao: [0.9, 0.9, 0.56, 0.56], normal: [Math.sin((a0 + a1) / 2), 0, Math.cos((a0 + a1) / 2)],
    });
    if (bandIndex === 4) {
      // Layered cliff ledges for a chunkier rock silhouette.
      const rStepA = rOuterWallA + 1.15;
      const rStepB = rOuterWallB + 1.15;
      const sTopA = [Math.sin(a0) * rOuterWallA, y - 0.08, Math.cos(a0) * rOuterWallA];
      const sTopB = [Math.sin(a1) * rOuterWallB, y - 0.08, Math.cos(a1) * rOuterWallB];
      const sOutA = [Math.sin(a0) * rStepA, y - 0.62, Math.cos(a0) * rStepA];
      const sOutB = [Math.sin(a1) * rStepB, y - 0.62, Math.cos(a1) * rStepB];
      const sBotA = [sOutA[0], -0.95, sOutA[2]];
      const sBotB = [sOutB[0], -0.95, sOutB[2]];
      const cc = THEME.rock[(i + bandIndex) % THEME.rock.length];
      b.quad(sTopA, sTopB, sOutB, sOutA, cc, {
        up: true, mat: MAT.ROCK, ao: [0.9, 0.9, 0.8, 0.8],
        colors: [mul(THEME.rock[i % 4], 0.95), mul(THEME.rock[(i + 1) % 4], 0.95), mul(THEME.rock[(i + 2) % 4], 0.86), mul(THEME.rock[(i + 2) % 4], 0.86)],
      });
      b.quad(sOutA, sOutB, sBotB, sBotA, cc, {
        normal: [Math.sin((a0 + a1) / 2), 0.15, Math.cos((a0 + a1) / 2)], mat: MAT.ROCK, ao: [0.82, 0.82, 0.55, 0.55],
        colors: [mul(cc, 0.92), mul(cc, 0.92), mul(cc, 0.52), mul(cc, 0.52)],
      });
    }
  }
  // End caps where the harbour cuts the ring bands.
  if (harborCut) {
    for (const [a, sign] of [[start, 1], [end, -1]]) {
      const rIn = band.r0;
      const rOut = band.r1 == null ? outerRadiusAt(a) : band.r1;
      const pInTop = [Math.sin(a) * rIn, band.y, Math.cos(a) * rIn];
      const pOutTop = [Math.sin(a) * rOut, band.y, Math.cos(a) * rOut];
      const pOutBot = [pOutTop[0], bottomY, pOutTop[2]];
      const pInBot = [pInTop[0], bottomY, pInTop[2]];
      const tangent = [Math.cos(a), 0, -Math.sin(a)];
      const nx = -Math.cos(a) * sign;
      const nz = Math.sin(a) * sign;
      void tangent; void nx; void nz;
      b.quad(pInTop, pOutTop, pOutBot, pInBot, wallColor, {
        normal: [-sign * Math.cos(a), 0, sign * Math.sin(a)], mat: MAT.STONE, ao: [0.9, 0.9, 0.58, 0.58],
        colors: [mul(wallColor, 0.95), mul(wallColor, 0.95), mul(wallColor, 0.55), mul(wallColor, 0.55)],
      });
    }
  }
}

function addFountainAndCrystal(b, city) {
  const F = FOUNTAIN;
  const C = CRYSTAL;
  let tierY = BANDS[0].y;
  const tierCols = [THEME.stone, THEME.stoneLight, '#f5e7ca'];
  PODIUM.forEach((tier, idx) => {
    tierY += tier.h;
    b.lathe(0, 0, [
      { r: tier.r, y: tierY - 0.02 }, { r: tier.r, y: tierY + 0.02 },
    ], 40, tierCols[idx], { mat: MAT.STONE, aoBottom: 0.88, aoTop: 1, capTop: true, capTopColor: tierCols[idx] });
    b.lathe(0, 0, [
      { r: tier.r, y: tierY - tier.h - 0.03 }, { r: tier.r, y: tierY - 0.03 },
    ], 40, THEME.stoneWarm, { mat: MAT.STONE, aoBottom: 0.78, aoTop: 0.95 });
    // Cobalt / gold inlay ring.
    addFlatRing(b, tier.r - 0.62, tier.r - 0.42, tierY + 0.035, idx === 1 ? THEME.gold : '#1c6fb8', MAT.STONE, 40, { glow: idx === 1 ? 0.1 : 0 });
  });
  // Basin ring wall.
  const rimTop = F.rimTop;
  const baseY = F.basinY;
  const loops = 40;
  for (let i = 0; i < loops; i += 1) {
    const a0 = (i / loops) * Math.PI * 2;
    const a1 = ((i + 1) / loops) * Math.PI * 2;
    const pt = (a, r, y) => [Math.sin(a) * r, y, Math.cos(a) * r];
    const am = (a0 + a1) / 2;
    const nOut = [Math.sin(am), 0, Math.cos(am)];
    const nIn = [-Math.sin(am), 0, -Math.cos(am)];
    // Outer wall.
    b.quad(pt(a0, F.basinOuter, baseY), pt(a1, F.basinOuter, baseY), pt(a1, F.basinOuter, rimTop), pt(a0, F.basinOuter, rimTop), THEME.stone, {
      normal: nOut, mat: MAT.STONE, ao: [0.84, 0.84, 0.98, 0.98],
    });
    // Top rim.
    b.quad(pt(a0, F.basinOuter, rimTop), pt(a1, F.basinOuter, rimTop), pt(a1, F.basinInner, rimTop), pt(a0, F.basinInner, rimTop), THEME.stoneLight, {
      normal: [0, 1, 0], mat: MAT.STONE, ao: [1, 1, 1, 1],
    });
    // Inner wall down to the water.
    b.quad(pt(a0, F.basinInner, rimTop), pt(a1, F.basinInner, rimTop), pt(a1, F.basinInner, baseY), pt(a0, F.basinInner, baseY), THEME.stoneWarm, {
      normal: nIn, mat: MAT.STONE, ao: [0.84, 0.84, 0.9, 0.9],
    });
  }
  // Fountain water disc (animated in the shader).
  const waterProfile = [{ r: F.waterR - 0.02, y: F.waterY }];
  b.lathe(0, 0, waterProfile, loops, '#34d8c8', { mat: MAT.WATER, aoBottom: 1, aoTop: 1, capTop: true, capTopColor: '#2fd0c4' });
  // Central pedestal.
  b.lathe(0, 0, [
    { r: F.pedestalR + 0.3, y: F.waterY - 0.1 }, { r: F.pedestalR, y: F.waterY + 0.1 }, { r: F.pedestalR * 0.8, y: F.pedestalTop - 0.35 },
    { r: F.pedestalR + 0.55, y: F.pedestalTop - 0.25 }, { r: F.pedestalR + 0.55, y: F.pedestalTop },
  ], 18, THEME.stoneLight, { mat: MAT.STONE, aoBottom: 0.8, aoTop: 1, capTop: true, capTopColor: THEME.stoneLight });
  b.lathe(0, 0, [
    { r: F.pedestalR + 0.56, y: F.pedestalTop - 0.38 }, { r: F.pedestalR + 0.57, y: F.pedestalTop - 0.28 },
  ], 18, THEME.gold, { mat: MAT.METAL, aoBottom: 0.9, aoTop: 1, glow: 0.1 });
  // Base collar for the crystal.
  b.lathe(0, 0, [
    { r: 2.2, y: F.pedestalTop }, { r: 1.9, y: F.pedestalTop + 0.13 }, { r: 1.4, y: F.pedestalTop + 0.13 },
  ], 12, THEME.stoneWarm, { mat: MAT.STONE, aoBottom: 0.86, aoTop: 1 });

  // Central faceted crystal spire.
  const sides = 6;
  const ring = (y, r, twist = 0) => {
    const pts = [];
    for (let k = 0; k < sides; k += 1) {
      const a = twist + (k / sides) * Math.PI * 2;
      pts.push([Math.sin(a) * r, y, Math.cos(a) * r]);
    }
    return pts;
  };
  const rBot = ring(C.baseY, 0.9, 0.2);
  const rLow = ring(C.lowerY, C.lowerRadius, 0.2);
  const rWaist = ring(C.waistY, C.radius, 0.2);
  const apexTop = [0, C.topY, 0];
  const apexBottom = [0, C.baseY - 0.6, 0];
  const facetColor = (hex, k) => (k % 2 === 0 ? shadeHex(hex, 0.88) : hex);
  for (let k = 0; k < sides; k += 1) {
    const k1 = (k + 1) % sides;
    const cA = k % 2 === 0 ? '#7fe7ff' : '#49c8f2';
    const cB = k % 2 === 0 ? '#3ebfe8' : '#1b9cd9';
    // upper crown
    b.tri(rWaist[k], rWaist[k1], apexTop, cA, {
      normal: [rWaist[k][0] + rWaist[k1][0], 1.5, rWaist[k][2] + rWaist[k1][2]], mat: MAT.CRYSTAL,
      colors: [cB, facetColor('#76e1fb', k), '#bff5ff'], ao: [1, 1, 1], glow: 0.45,
    });
    // waist band
    b.quad(rLow[k], rLow[k1], rWaist[k1], rWaist[k], cB, {
      normal: [rLow[k][0] + rWaist[k][0], 0.2, rLow[k][2] + rWaist[k][2]], mat: MAT.CRYSTAL, ao: [0.95, 0.95, 1, 1], glow: 0.3,
      colors: [cB, cA, facetColor('#3bbce8', k), cB],
    });
    // lower point
    b.tri(rLow[k], rLow[k1], apexBottom, '#2aa9de', {
      normal: [rLow[k][0] + rLow[k1][0], -0.8, rLow[k][2] + rLow[k1][2]], mat: MAT.CRYSTAL, ao: [0.9, 0.9, 1], glow: 0.25,
      colors: [facetColor('#1c98d4', k), '#45bde9', '#88e5fc'],
    });
    // lower small body between base collar and lower ring
    b.tri(rBot[k], rBot[k1], rLow[k1], '#259fd9', {
      normal: [rBot[k][0], -0.3, rBot[k][2]], mat: MAT.CRYSTAL, ao: [0.86, 0.86, 1], glow: 0.25,
    });
    b.tri(rBot[k], rLow[k1], rLow[k], '#4dc3eb', {
      normal: [rBot[k][0], 0.3, rBot[k][2]], mat: MAT.CRYSTAL, ao: [0.86, 1, 1], glow: 0.25,
    });
  }
  // Floating side shards around the pedestal (also rotate with the crystal).
  for (let s = 0; s < 5; s += 1) {
    const a = (s / 5) * Math.PI * 2 + 0.45;
    const rad = 3.1 + (s % 2) * 0.55;
    const cx = Math.sin(a) * rad;
    const cz = Math.cos(a) * rad;
    const cy = 3.85 + (s % 3) * 0.45;
    const hgt = 2.1 + (s % 2) * 1.25;
    const rr = 0.62 + (s % 3) * 0.1;
    const base = ring(cy, rr * 0.55, a);
    const waist = ring(cy + hgt * 0.45, rr, a);
    const tip = [cx + Math.sin(a) * 0.3, cy + hgt, cz + Math.cos(a) * 0.3];
    const bot = [cx, cy - 0.55, cz];
    for (let k = 0; k < sides; k += 1) {
      const k1 = (k + 1) % sides;
      b.tri([cx + waist[k][0], waist[k][1], cz + waist[k][2]], [cx + waist[k1][0], waist[k1][1], cz + waist[k1][2]], tip, '#7fe6ff', {
        normal: [waist[k][0], 0.8, waist[k][2]], mat: MAT.CRYSTAL, ao: [1, 1, 1], glow: 0.4, colors: ['#3cbbe9', '#7ee2fc', '#d3f9ff'],
      });
      b.tri([cx + base[k][0], base[k][1], cz + base[k][2]], [cx + base[k1][0], base[k1][1], cz + base[k1][2]], [cx + waist[k1][0], waist[k1][1], cz + waist[k1][2]], '#2bb0e2', {
        normal: [base[k][0], 0.2, base[k][2]], mat: MAT.CRYSTAL, ao: [0.9, 0.9, 0.98], glow: 0.28,
      });
      b.tri([cx + base[k][0], base[k][1], cz + base[k][2]], [cx + waist[k1][0], waist[k1][1], cz + waist[k1][2]], [cx + waist[k][0], waist[k][1], cz + waist[k][2]], '#54c8ee', {
        normal: [base[k][0], 0.2, base[k][2]], mat: MAT.CRYSTAL, ao: [0.9, 0.98, 0.98], glow: 0.28,
      });
      b.tri([cx + base[k][0], base[k][1], cz + base[k][2]], [cx + base[k1][0], base[k1][1], cz + base[k1][2]], bot, '#2094d0', {
        normal: [base[k][0], -0.8, base[k][2]], mat: MAT.CRYSTAL, ao: [0.78, 0.78, 0.9], glow: 0.18,
      });
    }
  }
  // Crystal lotus petals, two staggered layers of eight.
  const layers = [
    { count: C.petals, offset: C.petalOffset, baseR: 2.0, tipR: 7.9, tipY: 8.9, width: 1.6, colorA: '#b4f4ff', colorB: '#5fd0f2' },
    { count: C.petals, offset: C.petalOffset + Math.PI / C.petals, baseR: 1.9, tipR: 6.2, tipY: 7.4, width: 1.25, colorA: '#dffbff', colorB: '#92e7ff' },
  ];
  for (const layer of layers) {
    for (let p = 0; p < layer.count; p += 1) {
      const a = (p / layer.count) * Math.PI * 2 + layer.offset;
      const dir = [Math.sin(a), Math.cos(a)];
      const perp = [Math.cos(a), -Math.sin(a)];
      const baseYp = C.baseY + 0.12;
      const pts = [
        { r: layer.baseR, y: baseYp, w: 0.22 },
        { r: layer.baseR + (layer.tipR - layer.baseR) * 0.34, y: baseYp + 0.55, w: layer.width * 0.74 },
        { r: layer.baseR + (layer.tipR - layer.baseR) * 0.66, y: baseYp + 1.55, w: layer.width * 0.88 },
        { r: layer.baseR + (layer.tipR - layer.baseR) * 0.88, y: baseYp + 3.0, w: layer.width * 0.46 },
        { r: layer.tipR, y: layer.tipY, w: 0.02 },
      ];
      for (let s = 0; s < pts.length - 1; s += 1) {
        const A = pts[s];
        const B = pts[s + 1];
        const make = (pt, sideSign) => [
          dir[0] * pt.r + perp[0] * pt.w * sideSign,
          pt.y,
          dir[1] * pt.r + perp[1] * pt.w * sideSign,
        ];
        const al = make(A, -1), ar = make(A, 1);
        const bl = make(B, -1), br = make(B, 1);
        const tintA = mul(s % 2 === 0 ? layer.colorA : layer.colorB, 1);
        const tintB = mul(s % 2 === 0 ? layer.colorB : layer.colorA, 0.95);
        const normal = norm([dir[0] * 0.1, 1, dir[1] * 0.1]);
        b.quad(al, ar, br, bl, layer.colorA, {
          normal, mat: MAT.CRYSTAL, ao: [0.9, 0.9, 1, 1], glow: 0.3,
          colors: [mul(layer.colorA, 0.92), mul(layer.colorA, 0.92), layer.colorB, layer.colorB],
        });
        // underside for body from below
        b.quad(al, ar, br, bl, tintA, {
          normal: [-dir[0] * 0.2, -1, -dir[1] * 0.2], mat: MAT.CRYSTAL, ao: [0.74, 0.74, 0.86, 0.86], glow: 0.22,
          colors: [tintA, tintA, tintB, tintB],
        });
      }
      // Raised central vein ridge.
      const vein = pts.map((pt) => [dir[0] * pt.r, pt.y + 0.09, dir[1] * pt.r]);
      for (let s = 0; s < vein.length - 1; s += 1) {
        const sideOff = [perp[0] * 0.08, 0, perp[1] * 0.08];
        b.quad(
          [vein[s][0] - sideOff[0], vein[s][1], vein[s][2] - sideOff[2]],
          [vein[s][0] + sideOff[0], vein[s][1], vein[s][2] + sideOff[2]],
          [vein[s + 1][0] + sideOff[0], vein[s + 1][1], vein[s + 1][2] + sideOff[2]],
          [vein[s + 1][0] - sideOff[0], vein[s + 1][1], vein[s + 1][2] - sideOff[2]],
          '#f4feff', { normal: [0, 1, 0], mat: MAT.CRYSTAL, ao: [1, 1, 1, 1], glow: 0.55 },
        );
      }
    }
  }

  // Terracotta pots with flowering shrubs around the piazza.
  for (let i = 0; i < 10; i += 1) {
    const a = (i / 10) * Math.PI * 2 + 0.28;
    if (Math.abs(wrapAngle(a - Math.PI * 0.48)) < 0.25) continue;
    const [px, , pz] = polar(a, 16.8);
    b.lathe(px, pz, [{ r: 0.42, y: BANDS[0].y }, { r: 0.52, y: BANDS[0].y + 0.68 }, { r: 0.46, y: BANDS[0].y + 0.74 }], 10, '#d77a4c', {
      mat: MAT.STONE, aoBottom: 0.76, aoTop: 1,
    });
    b.blob(px, BANDS[0].y + 1.15, pz, 0.62, 0.55, 0.62, THEME.flowers[i % THEME.flowers.length], {
      mat: MAT.FLOWER, rings: 4, sides: 7, sway: 0.2, phase: i, aoBottom: 0.8, aoTop: 1.06,
    });
    b.blob(px + 0.2, BANDS[0].y + 0.92, pz + 0.12, 0.36, 0.3, 0.36, THEME.olive[1], {
      mat: MAT.FOLIAGE, rings: 3, sides: 6, sway: 0.16, phase: i + 1,
    });
  }
}

// ------------------------------------------------------------ flags, bunting, laundry, lanterns

function ropePoint(a, b, sag, u) {
  const x = a[0] + (b[0] - a[0]) * u;
  const z = a[2] + (b[2] - a[2]) * u;
  const y = a[1] + (b[1] - a[1]) * u - sag * 4 * u * (1 - u);
  return [x, y, z];
}

function addBunting(b, line, lineIndex) {
  const segs = 10;
  for (let i = 0; i < segs; i += 1) {
    const p0 = ropePoint(line.a, line.b, line.sag, i / segs);
    const p1 = ropePoint(line.a, line.b, line.sag, (i + 1) / segs);
    b.beam(p0, p1, 0.055, THEME.rope, { mat: MAT.WOOD, ao: [0.86, 0.86, 0.92, 0.92] });
  }
  const dx = line.b[0] - line.a[0];
  const dz = line.b[2] - line.a[2];
  const len = Math.hypot(dx, dz) || 1;
  const tx = dx / len;
  const tz = dz / len;
  const phase = 0.7 + lineIndex * 0.61;
  for (let i = 0; i < line.flags; i += 1) {
    const u = (i + 0.5) / line.flags;
    const c = ropePoint(line.a, line.b, line.sag, u);
    const halfW = Math.min(0.23, len / line.flags * 0.38);
    const drop = 0.48 + (i % 3) * 0.06;
    const color = line.colors[(i + lineIndex) % line.colors.length];
    const pL = [c[0] - tx * halfW, c[1] - 0.01, c[2] - tz * halfW];
    const pR = [c[0] + tx * halfW, c[1] - 0.01, c[2] + tz * halfW];
    const pT = [c[0] + 0.09 * Math.sin(phase + i), c[1] - drop, c[2] + 0.06 * Math.cos(phase + i)];
    // Top vertices anchored to the rope; tip sways strongly in the wind.
    b.vertex(pL, [tz, 0.25, -tx], lin(color), 1, MAT.CLOTH, 0.06, phase + i, 0);
    b.vertex(pR, [tz, 0.25, -tx], lin(color), 1, MAT.CLOTH, 0.06, phase + i, 0);
    b.vertex(pT, [tz, 0.25, -tx], lin(color), 0.88, MAT.CLOTH, 0.95, phase + i, 0);
    b.vertex(pL, [-tz, -0.25, tx], mul(color, 0.88), 0.92, MAT.CLOTH, 0.06, phase + i, 0);
    b.vertex(pT, [-tz, -0.25, tx], mul(color, 0.88), 0.84, MAT.CLOTH, 0.95, phase + i, 0);
    b.vertex(pR, [-tz, -0.25, tx], mul(color, 0.88), 0.92, MAT.CLOTH, 0.06, phase + i, 0);
  }
}

function addLaundry(b, line, lineIndex) {
  const segs = 10;
  for (let i = 0; i < segs; i += 1) {
    const p0 = ropePoint(line.a, line.b, line.sag, i / segs);
    const p1 = ropePoint(line.a, line.b, line.sag, (i + 1) / segs);
    b.beam(p0, p1, 0.045, THEME.rope, { mat: MAT.WOOD, ao: [0.86, 0.86, 0.92, 0.92] });
  }
  // Endpoint posts.
  for (const end of [line.a, line.b]) {
    b.beam([end[0], end[1] - 2.9, end[2]], [end[0], end[1] + 0.25, end[2]], 0.11, THEME.woodDark, {
      mat: MAT.WOOD, ao: [0.8, 0.8, 0.92, 0.92],
    });
  }
  const dx = line.b[0] - line.a[0];
  const dz = line.b[2] - line.a[2];
  const len = Math.hypot(dx, dz) || 1;
  const tx = dx / len;
  const tz = dz / len;
  line.cloths.forEach((cloth, i) => {
    const top = ropePoint(line.a, line.b, line.sag, cloth.u);
    const hw = cloth.width / 2;
    const pL = [top[0] - tx * hw, top[1] - 0.015, top[2] - tz * hw];
    const pR = [top[0] + tx * hw, top[1] - 0.015, top[2] + tz * hw];
    const bL = [pL[0] + 0.03, pL[1] - cloth.length, pL[2]];
    const bR = [pR[0] + 0.03, pR[1] - cloth.length * 0.94, pR[2]];
    const n = [tz, 0.12, -tx];
    const ph = cloth.phase + lineIndex;
    b.quadN([pL, pR, bR, bL], [n, n, n, n], cloth.color, {
      mat: MAT.CLOTH, ao: [0.98, 0.98, 0.86, 0.86], sway: 0.05, phase: ph,
    });
    // Slight vertical stripes via a narrower stripe panel for a few cloths.
    if (i % 2 === 0) {
      const sw = hw * 0.32;
      const sL = [top[0] - tx * sw, top[1] - 0.04, top[2] - tz * sw];
      const sR = [top[0] + tx * sw, top[1] - 0.04, top[2] + tz * sw];
      const sbL = [sL[0] + 0.035, sL[1] - cloth.length * 0.92, sL[2]];
      const sbR = [sR[0] + 0.035, sR[1] - cloth.length * 0.9, sR[2]];
      const stripe = mixHex(cloth.color, '#ffffff', 0.35);
      b.quadN([sL, sR, sbR, sbL], [n, n, n, n], stripe, {
        mat: MAT.CLOTH, ao: [0.98, 0.98, 0.88, 0.88], sway: 0.06, phase: ph, colors: [stripe, stripe, stripe, stripe],
      });
    }
  });
}

function addFlag(b, flag, index) {
  const { x, y, z, height, color, accent, dir } = flag;
  b.lathe(x, z, [{ r: 0.13, y: y - 0.04 }, { r: 0.095, y: y + height }], 7, THEME.stoneLight, { mat: MAT.METAL, aoBottom: 0.8, aoTop: 1 });
  b.blob(x, y + height + 0.1, z, 0.18, 0.18, 0.18, THEME.gold, { mat: MAT.METAL, rings: 4, sides: 7, glow: 0.15 });
  const fx = Math.sin(dir);
  const fz = Math.cos(dir);
  const top = y + height - 0.14;
  const bottom = top - 0.86;
  const len = 1.9;
  const cols = 4;
  for (let s = 0; s < cols; s += 1) {
    const t0 = s / cols;
    const t1 = (s + 1) / cols;
    const p0 = [x + fx * len * t0, top, z + fz * len * t0];
    const p1 = [x + fx * len * t0, bottom, z + fz * len * t0];
    const p2 = [x + fx * len * t1, bottom + 0.06 * Math.sin(t1 * Math.PI), z + fz * len * t1];
    const p3 = [x + fx * len * t1, top - 0.05 * Math.sin(t1 * Math.PI), z + fz * len * t1];
    const c = s === cols - 1 || s === cols - 2 ? (s === cols - 2 ? accent : color) : color;
    b.quad(p0, p1, p2, p3, c, {
      up: true, mat: MAT.CLOTH, ao: [1, 0.9, 0.9, 1], sway: 0.18 + 0.2 * (s + 1), phase: index * 0.9,
      normal: [-fz, 0.2, fx], colors: [s === 1 ? accent : c, s === 1 ? accent : c, c, c],
    });
  }
}

function addLantern(b, lantern, index) {
  const { x, y, z, height, phase } = lantern;
  const iron = '#3d3a3a';
  b.lathe(x, z, [{ r: 0.16, y: y - 0.04 }, { r: 0.13, y: y + 0.22 }, { r: 0.075, y: y + height }], 7, iron, {
    mat: MAT.METAL, aoBottom: 0.76, aoTop: 0.96,
  });
  b.lathe(x, z, [{ r: 0.2, y: y + height - 0.12 }, { r: 0.06, y: y + height + 0.08 }], 6, THEME.bronze, { mat: MAT.METAL, aoBottom: 0.9, aoTop: 1 });
  // Hanging lantern glass box, slightly above the post top.
  const ly = y + height + 0.16;
  b.box(x, ly, z, 0.34, 0.42, 0.34, index * 0.7, '#ffe39a', {
    mat: MAT.LANTERN, glow: 1.0, aoBottom: 0.95, aoTop: 1, sway: 0.42, phase,
  });
  b.lathe(x, z, [{ r: 0.34, y: ly + 0.42 }, { r: 0.04, y: ly + 0.55 }], 4, iron, { mat: MAT.METAL, rot: index * 0.7 + Math.PI / 4, sway: 0.42, phase });
  // A bright core box makes the glass read as lit even without bloom.
  b.box(x, ly + 0.09, z, 0.17, 0.24, 0.17, index * 0.7, '#fff7d6', {
    mat: MAT.LANTERN, glow: 1.6, aoBottom: 1, aoTop: 1, top: false, sway: 0.42, phase,
  });
}

function addBoatMeshInternal(b, kind, length, hull, stripe, sail, accent, canopy) {
  // Local boat space: +Z is the bow, +X is starboard, y=0 is the water line.
  const L = length;
  const B = 0.9 + L * 0.12;
  const stations = [
    { z: -0.5 * L, w: 0.56 * B, y: 0.24 },
    { z: -0.3 * L, w: 0.92 * B, y: 0.28 },
    { z: 0.08 * L, w: 1.0 * B, y: 0.3 },
    { z: 0.38 * L, w: 0.68 * B, y: 0.3 },
    { z: 0.56 * L, w: 0.05 * B, y: 0.36 },
  ];
  const bottomY = -0.34;
  const left = (st, band) => {
    const y = band === 0 ? bottomY : band === 1 ? 0.08 : band === 2 ? 0.19 : st.y;
    const width = band === 0 ? st.w * 0.55 : band === 1 ? st.w * 0.95 : band === 2 ? st.w : st.w * 0.94;
    return [-width, y, st.z];
  };
  const right = (st, band) => {
    const p = left(st, band);
    return [-p[0], p[1], p[2]];
  };
  const bands = [
    [0, 1, mul(hull, 0.72), mul(hull, 0.8)],
    [1, 2, hull, hull],
    [2, 3, stripe, stripe],
    [3, 3, THEME.wood, THEME.wood],
  ];
  void bands;
  // Hull sides, four bands from keel to gunwale.
  for (let sIdx = 0; sIdx < stations.length - 1; sIdx += 1) {
    const s0 = stations[sIdx];
    const s1 = stations[sIdx + 1];
    const sides = [
      { a: (s) => left(s, 0), b: (s) => left(s, 1), color: mul(hull, 0.72), nx: -0.55, nz: -0.1 },
      { a: (s) => left(s, 1), b: (s) => left(s, 2), color: hull, nx: -0.9, nz: -0.1 },
      { a: (s) => left(s, 2), b: (s) => left(s, 3), color: stripe, nx: -0.95, nz: -0.1 },
      { a: (s) => right(s, 0), b: (s) => right(s, 1), color: mul(hull, 0.72), nx: 0.55, nz: -0.1 },
      { a: (s) => right(s, 1), b: (s) => right(s, 2), color: hull, nx: 0.9, nz: -0.1 },
      { a: (s) => right(s, 2), b: (s) => right(s, 3), color: stripe, nx: 0.95, nz: -0.1 },
    ];
    for (const side of sides) {
      const p0 = side.a(s0), p1 = side.a(s1), p2 = side.b(s1), p3 = side.b(s0);
      b.quad(p0, p1, p2, p3, side.color, {
        normal: norm([side.nx, 0.18, side.nz]), mat: MAT.WOOD, ao: [0.76, 0.76, 0.96, 0.96],
      });
    }
    // Deck planks.
    const d0 = [[-s0.w * 0.88, s0.y, s0.z], [s0.w * 0.88, s0.y, s0.z]];
    const d1 = [[-s1.w * 0.88, s1.y, s1.z], [s1.w * 0.88, s1.y, s1.z]];
    b.quad(d0[0], d0[1], d1[1], d1[0], THEME.wood, { normal: [0, 1, 0], mat: MAT.WOOD, ao: [0.84, 0.84, 0.95, 0.95] });
    // Gunwale rails.
    b.beam([-s0.w * 0.94, s0.y + 0.045, s0.z], [-s1.w * 0.94, s1.y + 0.045, s1.z], 0.09, THEME.woodDark, { mat: MAT.WOOD });
    b.beam([s0.w * 0.94, s0.y + 0.045, s0.z], [s1.w * 0.94, s1.y + 0.045, s1.z], 0.09, THEME.woodDark, { mat: MAT.WOOD });
  }
  // Stern transom.
  const stern = stations[0];
  b.quad([-stern.w * 0.94, stern.y, stern.z], [stern.w * 0.94, stern.y, stern.z], [stern.w * 0.55, bottomY, stern.z], [-stern.w * 0.55, bottomY, stern.z], stripe, {
    normal: [0, 0, -1], mat: MAT.WOOD, ao: [0.9, 0.9, 0.74, 0.74],
  });
  // Bow stem.
  const bow = stations[stations.length - 1];
  b.beam([0, bottomY, bow.z - 0.1], [0, bow.y + 0.34, bow.z + 0.1], 0.09, stripe, { mat: MAT.WOOD });
  // Thwarts/benches.
  for (const z of [-L * 0.18, L * 0.14]) {
    b.box(0, 0.24, z, B * 1.35, 0.09, 0.34, 0, accent, { mat: MAT.WOOD, aoBottom: 0.88, aoTop: 1 });
  }
  if (kind === 'sail') {
    // Mast, lateen yard and a cream sail.
    const mastH = 5.2 + L * 0.14;
    b.beam([0, 0.25, L * 0.06], [0, mastH, L * 0.04], 0.15, THEME.wood, { mat: MAT.WOOD });
    b.beam([0, mastH - 0.35, L * 0.04], [-0.1, mastH - 1.15, -L * 0.36], 0.085, THEME.woodDark, { mat: MAT.WOOD });
    b.beam([0, mastH - 1.0, L * 0.08], [0.08, 1.95, L * 0.3], 0.085, THEME.woodDark, { mat: MAT.WOOD });
    // Sail as three cloth panels.
    const yardA = [0.08, mastH - 1.1, -L * 0.34];
    const yardB = [0.08, mastH - 0.72, L * 0.12];
    const footA = [-0.25, 2.15, -L * 0.3];
    const footB = [0.28, 2.3, L * 0.22];
    const panels = 3;
    for (let p = 0; p < panels; p += 1) {
      const t0 = p / panels, t1 = (p + 1) / panels;
      const mix3 = (u, a, c) => [a[0] + (c[0] - a[0]) * u, a[1] + (c[1] - a[1]) * u, a[2] + (c[2] - a[2]) * u];
      const q0 = mix3(t0, yardA, yardB);
      const q1 = mix3(t1, yardA, yardB);
      const q2 = mix3(t1, footA, footB);
      const q3 = mix3(t0, footA, footB);
      const bulge = 0.3 * Math.sin(((t0 + t1) / 2) * Math.PI);
      q0[0] += bulge; q1[0] += bulge; q2[0] += bulge; q3[0] += bulge;
      const c = p === 1 ? accent : (sail || '#fff5df');
      b.quad(q0, q3, q2, q1, c, {
        normal: [1, 0.1, 0.2], mat: MAT.CLOTH, ao: [1, 0.9, 0.9, 1], colors: [c, p === 1 ? c : sail || c, p === 1 ? c : sail || c, c],
      });
    }
    // Pennant at the masthead.
    b.tri([0, mastH, L * 0.04 - 0.05], [0, mastH - 0.3, L * 0.04 - 0.05], [0.9, mastH - 0.16, L * 0.04 - 0.4], accent, {
      normal: [0.2, 0, 1], mat: MAT.CLOTH, ao: [1, 1, 1],
    });
    b.tri([0, mastH, L * 0.04 - 0.05], [0.9, mastH - 0.16, L * 0.04 - 0.4], [0, mastH - 0.3, L * 0.04 - 0.05], accent, {
      normal: [0.2, 0, -1], mat: MAT.CLOTH, ao: [1, 1, 1],
    });
  } else if (kind === 'gozzo') {
    // Striped sun canopy on four slim posts.
    for (const [px, pz] of [[-B * 0.72, -L * 0.26], [B * 0.72, -L * 0.26], [-B * 0.72, L * 0.12], [B * 0.72, L * 0.12]]) {
      b.beam([px, 0.28, pz], [px, 1.42 + (pz > 0 ? 0.08 : 0), pz], 0.07, THEME.woodDark, { mat: MAT.WOOD });
    }
    const stripes = 4;
    for (let s = 0; s < stripes; s += 1) {
      const x0 = -B * 0.95 + (s / stripes) * B * 1.9;
      const x1 = -B * 0.95 + ((s + 1) / stripes) * B * 1.9;
      const c = s % 2 === 0 ? canopy || '#fff1d8' : accent;
      b.quad([x0, 1.48, L * 0.18], [x0, 1.56, -L * 0.32], [x1, 1.56, -L * 0.32], [x1, 1.48, L * 0.18], c, {
        up: true, mat: MAT.CLOTH, ao: [1, 1, 0.9, 0.9], colors: [c, c, c, c],
      });
    }
  } else {
    // Rowboat: oars resting across the gunwales.
    b.beam([-B * 0.9, 0.43, -L * 0.05], [-B * 1.75, 0.3, L * 0.42], 0.06, THEME.wood, { mat: MAT.WOOD });
    b.beam([B * 0.9, 0.43, -L * 0.05], [B * 1.75, 0.3, L * 0.42], 0.06, THEME.wood, { mat: MAT.WOOD });
  }
}

// ------------------------------------------------------------ public builders

export function buildStaticMesh(city) {
  const b = new Builder();
  addSkyBase(b, city);
  BANDS.forEach((band, i) => addTerrainBand(b, band, i));
  for (const bridge of city.bridges) addBridge(b, bridge);
  for (const stair of city.stairs) addStairs(b, stair);
  for (const dock of city.docks) addDock(b, dock);
  addFountainAndCrystal(b, city);
  for (const object of city.objects) {
    if (object.kind === 'villa') addVilla(b, city, object);
    else if (object.kind === 'tower') addTower(b, object);
    else if (object.kind === 'dome') addDome(b, object);
    else if (object.kind === 'campanile') addCampanile(b, object);
    else if (object.kind === 'church') addChurch(b, object);
    else if (object.kind === 'lighthouse') addLighthouse(b, object);
    else if (object.kind === 'pavilion') addPavilion(b, object);
    else if (object.kind === 'tree') {
      if (object.species === 'cypress') addCypress(b, object);
      else if (object.species === 'palm') addPalm(b, object);
      else addCanopyTree(b, object);
    }
  }
  city.bunting.forEach((line, i) => addBunting(b, line, i));
  city.laundry.forEach((line, i) => addLaundry(b, line, i));
  city.flags.forEach((flag, i) => addFlag(b, flag, i));
  city.lanterns.forEach((lantern, i) => addLantern(b, lantern, i));

  const data = new Float32Array(b.v);
  return {
    data,
    vertexCount: b.count,
    triangles: Math.floor(b.count / 3),
    floatsPerVertex: FLOATS_PER_VERTEX,
  };
}

export function buildBoatMesh(city, boat) {
  const b = new Builder();
  addBoatMeshInternal(b, boat.kind, boat.length, boat.hull, boat.stripe, boat.sail, boat.accent, boat.canopy);
  return { data: new Float32Array(b.v), vertexCount: b.count, floatsPerVertex: FLOATS_PER_VERTEX };
}

/** Instanced ambient particles: petals, leaves, fountain arcs and crystal motes. */
export function buildParticles(city) {
  const rng = mulberry32(hashString(`particles:${city.seed}`));
  const items = [];
  const add = (origin, orbit, color, alpha, type, size, seed, angle) => {
    const c = lin(color);
    items.push({
      o: origin, b: orbit, c: [c[0], c[1], c[2]], a: alpha, type, size, seed, angle,
    });
  };
  const trees = city.objects.filter((o) => o.kind === 'tree');
  const blossoms = trees.filter((o) => o.species === 'blossom');
  const olives = trees.filter((o) => o.species === 'olive' || o.species === 'cypress');
  const palms = trees.filter((o) => o.species === 'palm');

  // Petals: 2–3 around each flowering tree, plus a generous drift near the lotus.
  const petalColors = ['#ff7ab5', '#ffb3d4', '#ffe1ee', '#f04e8a', '#ffd166'];
  for (let i = 0; i < 64; i += 1) {
    const tree = blossoms.length ? blossoms[i % blossoms.length] : trees[i % trees.length];
    const top = tree.y + tree.height + tree.size * 0.55;
    add(
      [tree.x, top, tree.z],
      [1.1 + rng() * 1.6, 0.7 + rng() * 1.1, 4.4 + rng() * 3.0, 0.07 + rng() * 0.07],
      i % 5 === 0 ? '#fff2f7' : petalColors[i % petalColors.length], 0.94, 0, 0.135 + rng() * 0.075, rng(), rng() * Math.PI * 2,
    );
  }
  // Extra petals swirling around the central lotus.
  for (let i = 0; i < 18; i += 1) {
    add(
      [Math.sin(i * 1.7) * 7.7, CRYSTAL.baseY + 3.6 + (i % 4) * 1.1, Math.cos(i * 1.7) * 7.7],
      [1.2 + rng() * 1.3, 1.0 + rng() * 0.9, 3.5 + rng() * 2.2, 0.08 + rng() * 0.05],
      petalColors[(i + 1) % petalColors.length], 0.9, 0, 0.125 + rng() * 0.06, rng(), rng() * Math.PI * 2,
    );
  }
  // Leaves from olives, cypresses and palms.
  const leafColors = ['#6d9960', '#a7bf7c', '#4f8f56', '#d7b64d', '#3f7f56'];
  for (let i = 0; i < 34; i += 1) {
    const pool = i % 3 === 0 && palms.length ? palms : olives;
    const tree = pool.length ? pool[i % pool.length] : trees[i % trees.length];
    const top = tree.y + tree.height + (tree.species === 'palm' ? 0.5 : tree.size * 0.45);
    add(
      [tree.x, top, tree.z],
      [1.0 + rng() * 1.6, 0.6 + rng() * 1.0, 4.2 + rng() * 2.8, 0.06 + rng() * 0.06],
      leafColors[i % leafColors.length], 0.88, 1, 0.19 + rng() * 0.1, rng(), rng() * Math.PI * 2,
    );
  }
  // Fountain arcs: several families of droplets around the basin.
  const F = city.fountain;
  for (let i = 0; i < 96; i += 1) {
    const family = i % 4;
    const launch = family === 0 ? 0.35 + rng() * 0.5 : 1.6 + (family - 1) * 1.25 + rng() * 1.1;
    const peak = family === 0 ? 1.1 + rng() * 0.6 : 1.35 + rng() * 1.15;
    const angle = (i / 96) * Math.PI * 2 + (family - 1.5) * 0.42 + rng() * 0.2;
    add([0, F.waterY + 0.04, 0], [Math.min(launch, 5.3), peak, 0, 0.82 + rng() * 0.34], i % 5 === 0 ? '#ffffff' : '#c6fbff', 0.82, 2, 0.045 + rng() * 0.045, rng(), angle);
  }
  // Crystal motes drifting upward.
  for (let i = 0; i < 18; i += 1) {
    add(
      [0, CRYSTAL.baseY + 4.0, 0],
      [4.8 + rng() * 4.0, 0, 16 + rng() * 7, 0.16 + rng() * 0.12],
      i % 3 === 0 ? '#f4feff' : '#73e6ff', 0.85, 3, 0.1 + rng() * 0.08, rng(), rng() * Math.PI * 2,
    );
  }
  const data = new Float32Array(items.length * 15);
  items.forEach((it, i) => {
    const o = i * 15;
    data[o] = it.o[0]; data[o + 1] = it.o[1]; data[o + 2] = it.o[2];
    data[o + 3] = it.b[0]; data[o + 4] = it.b[1]; data[o + 5] = it.b[2]; data[o + 6] = it.b[3];
    data[o + 7] = it.c[0]; data[o + 8] = it.c[1]; data[o + 9] = it.c[2]; data[o + 10] = it.a;
    data[o + 11] = it.type; data[o + 12] = it.size; data[o + 13] = it.seed; data[o + 14] = it.angle;
  });
  return { data, count: items.length, floatsPerInstance: 15 };
}

/** Instanced birds: two loose flocks with individual phases. */
export function buildBirds(city) {
  const rng = mulberry32(hashString(`birds:${city.seed}`));
  const list = [];
  city.flocks.forEach((flock, fi) => {
    for (let i = 0; i < flock.count; i += 1) {
      list.push({
        cx: flock.cx, cz: flock.cz, radius: flock.radius * (0.72 + rng() * 0.55),
        height: flock.height + (rng() - 0.5) * 5.5,
        speed: flock.speed * (0.85 + rng() * 0.32),
        phase: flock.phase + (i / flock.count) * Math.PI * 2 + (rng() - 0.5) * 0.45,
        scale: flock.size * (0.72 + rng() * 0.5),
        shade: 0.55 + rng() * 0.35 + fi * 0.02,
        tilt: (rng() - 0.5) * 0.6,
      });
    }
  });
  // Per-instance: cx, cz, radius, height, speed, phase, scale, shade, tilt (9 floats)
  const data = new Float32Array(list.length * 9);
  list.forEach((b, i) => {
    const o = i * 9;
    data[o] = b.cx; data[o + 1] = b.cz; data[o + 2] = b.radius; data[o + 3] = b.height;
    data[o + 4] = b.speed; data[o + 5] = b.phase; data[o + 6] = b.scale; data[o + 7] = b.shade; data[o + 8] = b.tilt;
  });
  return { data, count: list.length, floatsPerInstance: 9 };
}

/** Watertight 256² land-distance field: 0 on land, rising to 1 at 24+ units offshore. */
export function buildLandField(size = 192, extent = 124) {
  const n = size;
  const cell = (extent * 2) / n;
  const dist = new Float32Array(n * n);
  const INF = 1e9;
  for (let gz = 0; gz < n; gz += 1) {
    for (let gx = 0; gx < n; gx += 1) {
      const x = -extent + (gx + 0.5) * cell;
      const z = -extent + (gz + 0.5) * cell;
      dist[gz * n + gx] = landAt(x, z) ? 0 : INF;
    }
  }
  const d1 = 1.0, d2 = Math.SQRT2;
  for (let gz = 0; gz < n; gz += 1) {
    for (let gx = 0; gx < n; gx += 1) {
      const i = gz * n + gx;
      let d = dist[i];
      if (gx > 0) d = Math.min(d, dist[i - 1] + d1);
      if (gz > 0) d = Math.min(d, dist[i - n] + d1);
      if (gx > 0 && gz > 0) d = Math.min(d, dist[i - n - 1] + d2);
      if (gx < n - 1 && gz > 0) d = Math.min(d, dist[i - n + 1] + d2);
      dist[i] = d;
    }
  }
  for (let gz = n - 1; gz >= 0; gz -= 1) {
    for (let gx = n - 1; gx >= 0; gx -= 1) {
      const i = gz * n + gx;
      let d = dist[i];
      if (gx < n - 1) d = Math.min(d, dist[i + 1] + d1);
      if (gz < n - 1) d = Math.min(d, dist[i + n] + d1);
      if (gx < n - 1 && gz < n - 1) d = Math.min(d, dist[i + n + 1] + d2);
      if (gx > 0 && gz < n - 1) d = Math.min(d, dist[i + n - 1] + d2);
      dist[i] = d;
    }
  }
  const maxWorld = 24;
  const data = new Uint8Array(n * n);
  for (let i = 0; i < n * n; i += 1) {
    const worldDist = dist[i] * cell;
    data[i] = Math.round(clamp(worldDist / maxWorld, 0, 1) * 255);
  }
  return { size: n, extent, data, maxDistance: maxWorld };
}

/** Tileable 128² cloud density field for the moving cloud shadows. */
export function buildCloudField(size = 128) {
  const data = new Uint8Array(size * size);
  const hash = (ix, iy, seed) => {
    let h = (ix * 374761393 + iy * 668265263 + seed * 1274126177) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    h ^= h >>> 16;
    return (h >>> 0) / 4294967295;
  };
  const smooth = (t) => t * t * (3 - 2 * t);
  const noise = (x, y, period, seed) => {
    const xi = Math.floor(x), yi = Math.floor(y);
    const xf = smooth(x - xi), yf = smooth(y - yi);
    const wrap = (v) => ((v % period) + period) % period;
    const a = hash(wrap(xi), wrap(yi), seed);
    const b = hash(wrap(xi + 1), wrap(yi), seed);
    const c = hash(wrap(xi), wrap(yi + 1), seed);
    const d = hash(wrap(xi + 1), wrap(yi + 1), seed);
    return a + (b - a) * xf + (c - a) * yf + (a - b - c + d) * xf * yf;
  };
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const u = x / size;
      const v = y / size;
      let value = 0;
      let amp = 0.55;
      let freq = 4;
      for (let o = 0; o < 4; o += 1) {
        value += noise(u * freq, v * freq, freq, 17 + o * 11) * amp;
        amp *= 0.5;
        freq *= 2;
      }
      // Contrast so drifting shadows have distinct puffs and open sun.
      const shaped = clamp((value - 0.44) * 2.1, 0, 1);
      data[y * size + x] = Math.round(shaped * 255);
    }
  }
  return { size, data };
}

export function meshStats(mesh) {
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity, minZ = Infinity, maxZ = -Infinity;
  const d = mesh.data;
  for (let i = 0; i < d.length; i += FLOATS_PER_VERTEX) {
    minX = Math.min(minX, d[i]); maxX = Math.max(maxX, d[i]);
    minY = Math.min(minY, d[i + 1]); maxY = Math.max(maxY, d[i + 1]);
    minZ = Math.min(minZ, d[i + 2]); maxZ = Math.max(maxZ, d[i + 2]);
  }
  return { minX, maxX, minY, maxY, minZ, maxZ };
}

export { boatStateAt };
