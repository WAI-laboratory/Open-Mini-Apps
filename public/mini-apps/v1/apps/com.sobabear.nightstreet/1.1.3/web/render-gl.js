/**
 * Night Street — WebGL2 cinematic renderer.
 * Raw WebGL2 only: HDR scene, planar wet-road reflections with puddle mask +
 * roughness, volumetric lamp cones, bloom, filmic tone mapping, rain.
 */
import {
  CHUNK,
  ROAD_HALF,
  STREET_HALF,
  WINDOW_H,
  WINDOW_ROW_START,
  WINDOW_ROW_STEP,
  chunkRange,
  generateChunk,
  hashString,
  mod,
  windowRect,
} from './street.js';
import { createPuddleField, flickerLevel, moodForSeed, nextRenderScale, recoverRenderScale } from './lighting.js';
import { createSignAtlas } from './sign-atlas.js';
import * as M from './gl-util.js';
import * as S from './gl-shaders.js';

const MAX_LIGHTS = 10;
const FOV_Y = (62 * Math.PI) / 180;
const NEAR = 0.12;
const FAR = 165;
const ZERO3 = [0, 0, 0];

const linCache = new Map();
function lin(hex) {
  let value = linCache.get(hex);
  if (!value) {
    value = M.hexToLinear(hex);
    linCache.set(hex, value);
  }
  return value;
}

const WARM = lin('#ffb45c');
const WARM_HOT = lin('#ffe2a8');
const METAL = lin('#202536');
const DARK_FRAME = lin('#080a13');
const DARK_WIRE = lin('#0d0f19');
const MOON_DIR = M.vecNormalize([Math.sin(0.13) * Math.cos(0.27), Math.sin(0.27), Math.cos(0.13) * Math.cos(0.27)]);
const AMBIENT_SKY = [0.11, 0.12, 0.2];
const AMBIENT_GROUND = [0.036, 0.032, 0.06];

// ------------------------------------------------------------ mesh builders

function createMeshBuilder() {
  const v = [];
  const idx = [];

  function pushVertex(p, n, c, e, rough) {
    const index = v.length / 13;
    v.push(p[0], p[1], p[2], n[0], n[1], n[2], c[0], c[1], c[2], e[0], e[1], e[2], rough);
    return index;
  }

  function quad(p0, p1, p2, p3, n, color, emissive = ZERO3, rough = 0.8) {
    const a = pushVertex(p0, n, color, emissive, rough);
    const b = pushVertex(p1, n, color, emissive, rough);
    const c = pushVertex(p2, n, color, emissive, rough);
    const d = pushVertex(p3, n, color, emissive, rough);
    idx.push(a, b, c, a, c, d);
  }

  function box(x0, x1, y0, y1, z0, z1, color, opts = {}) {
    if (x0 > x1) [x0, x1] = [x1, x0];
    if (y0 > y1) [y0, y1] = [y1, y0];
    if (z0 > z1) [z0, z1] = [z1, z0];
    const e = opts.emissive || ZERO3;
    const r = opts.rough ?? 0.78;
    const top = opts.topColor || color;
    quad([x1, y0, z0], [x1, y0, z1], [x1, y1, z1], [x1, y1, z0], [1, 0, 0], color, e, r);
    quad([x0, y0, z0], [x0, y1, z0], [x0, y1, z1], [x0, y0, z1], [-1, 0, 0], color, e, r);
    quad([x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1], [0, 1, 0], top, e, r);
    if (opts.bottom) quad([x0, y0, z0], [x0, y0, z1], [x1, y0, z1], [x1, y0, z0], [0, -1, 0], color, e, r);
    quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], [0, 0, 1], color, e, r);
    quad([x0, y0, z0], [x0, y1, z0], [x1, y1, z0], [x1, y0, z0], [0, 0, -1], color, e, r);
  }

  function beam(a, b, thick, color, opts = {}) {
    const d = M.vecNormalize(M.vecSub(b, a));
    const ref = Math.abs(d[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0];
    const u = M.vecNormalize(M.vecCross(d, ref));
    const w = M.vecNormalize(M.vecCross(d, u));
    const h = thick * 0.5;
    const c0 = M.vecAdd(M.vecScale(u, h), M.vecScale(w, h));
    const c1 = M.vecSub(M.vecScale(u, h), M.vecScale(w, h));
    const c2 = M.vecAdd(M.vecScale(u, -h), M.vecScale(w, -h));
    const c3 = M.vecAdd(M.vecScale(u, -h), M.vecScale(w, h));
    const e = opts.emissive || ZERO3;
    const r = opts.rough ?? 0.6;
    const P = (base, off) => [base[0] + off[0], base[1] + off[1], base[2] + off[2]];
    quad(P(a, c0), P(a, c1), P(b, c1), P(b, c0), u, color, e, r);
    quad(P(a, c2), P(a, c3), P(b, c3), P(b, c2), M.vecScale(u, -1), color, e, r);
    quad(P(a, c3), P(a, c0), P(b, c0), P(b, c3), w, color, e, r);
    quad(P(a, c1), P(a, c2), P(b, c2), P(b, c1), M.vecScale(w, -1), color, e, r);
  }

  function disc(center, normal, radius, segments, color, opts = {}) {
    const n = M.vecNormalize(normal);
    const ref = Math.abs(n[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0];
    const u = M.vecNormalize(M.vecCross(n, ref));
    const w = M.vecNormalize(M.vecCross(n, u));
    const e = opts.emissive || ZERO3;
    const r = opts.rough ?? 0.55;
    const ci = pushVertex(center, n, color, e, r);
    const ring = [];
    for (let i = 0; i < segments; i += 1) {
      const a = (i / segments) * Math.PI * 2;
      const p = M.vecAdd(center, M.vecAdd(M.vecScale(u, Math.cos(a) * radius), M.vecScale(w, Math.sin(a) * radius)));
      ring.push(pushVertex(p, n, color, e, r));
    }
    for (let i = 0; i < segments; i += 1) {
      idx.push(ci, ring[i], ring[(i + 1) % segments]);
    }
  }

  return { v, idx, pushVertex, quad, box, beam, disc };
}

function createConeBuilder() {
  const v = [];
  const idx = [];

  function addCone(apex, base, radius, segments = 14, rings = 3) {
    const height = Math.max(0.1, apex[1] - base[1]);
    const start = v.length / 7;
    for (let j = 0; j <= rings; j += 1) {
      const t = j / rings;
      for (let k = 0; k < segments; k += 1) {
        const a = (k / segments) * Math.PI * 2 + Math.PI / segments;
        const ca = Math.cos(a);
        const sa = Math.sin(a);
        const px = apex[0] + (base[0] - apex[0]) * t + ca * radius * t;
        const py = apex[1] + (base[1] - apex[1]) * t;
        const pz = apex[2] + (base[2] - apex[2]) * t + sa * radius * t;
        const n = M.vecNormalize([ca, radius / height, sa]);
        v.push(px, py, pz, n[0], n[1], n[2], t);
      }
    }
    for (let j = 0; j < rings; j += 1) {
      for (let k = 0; k < segments; k += 1) {
        const a = start + j * segments + k;
        const b = start + (j + 1) * segments + k;
        const c = start + (j + 1) * segments + ((k + 1) % segments);
        const d = start + j * segments + ((k + 1) % segments);
        idx.push(a, b, c, a, c, d);
      }
    }
  }

  return { v, idx, addCone };
}

function createRoadMesh() {
  const v = [];
  const idx = [];
  const rows = 28;

  function pushStrip(xa, xb, y, surf) {
    const start = v.length / 7;
    for (let r = 0; r <= rows; r += 1) {
      const z = r / rows;
      v.push(xa, y, z, 0, 1, 0, surf);
      v.push(xb, y, z, 0, 1, 0, surf);
    }
    for (let r = 0; r < rows; r += 1) {
      const a = start + r * 2;
      const b = a + 1;
      const c = a + 3;
      const d = a + 2;
      idx.push(a, b, c, a, c, d);
    }
  }

  // Left sidewalk, road, right sidewalk. y is 0 on the road and +0.1 on the curb.
  pushStrip(-STREET_HALF - 4, -ROAD_HALF, 0.1, 1);
  pushStrip(-ROAD_HALF, ROAD_HALF, 0, 0);
  pushStrip(ROAD_HALF, STREET_HALF + 4, 0.1, 1);

  for (const side of [-1, 1]) {
    const x = side * ROAD_HALF;
    const nx = side === -1 ? 1 : -1;
    const start = v.length / 7;
    for (let r = 0; r <= rows; r += 1) {
      const z = r / rows;
      v.push(x, 0, z, nx, 0, 0, 2);
      v.push(x, 0.1, z, nx, 0, 0, 2);
    }
    for (let r = 0; r < rows; r += 1) {
      const a = start + r * 2;
      idx.push(a, a + 1, a + 3, a, a + 3, a + 2);
    }
  }

  return { v, idx };
}

// ------------------------------------------------------------ scene content

function addWall(mb, side, x, y0, y1, z0, z1, color, emission = ZERO3, rough = 0.82) {
  mb.quad([x, y0, z0], [x, y0, z1], [x, y1, z1], [x, y1, z0], [-side, 0, 0], color, emission, rough);
}

function addFront(mb, x0, x1, y0, y1, z, color, emission = ZERO3, rough = 0.8) {
  mb.quad([x0, y0, z], [x1, y0, z], [x1, y1, z], [x0, y1, z], [0, 0, -1], color, emission, rough);
}

function buildACUnits(mb, spec) {
  const side = spec.side;
  const inward = -side;
  const wallX = side * STREET_HALF;
  const body = lin('#4c5366');
  const grille = lin('#131722');
  for (const unit of spec.acUnits) {
    const xFront = wallX + inward * 0.44;
    const z0 = unit.z - 0.42;
    const z1 = unit.z + 0.42;
    const y0 = unit.y - 0.29;
    const y1 = unit.y + 0.29;
    mb.box(wallX, xFront, y0, y1, z0, z1, body, { rough: 0.5, topColor: M.scaleRgb(body, 1.25) });
    const gx = xFront + inward * 0.012;
    addWall(mb, side, gx, y0 + 0.06, y1 - 0.06, z0 + 0.06, z1 - 0.06, grille, ZERO3, 0.45);
    mb.disc([gx + inward * 0.012, unit.y, unit.z], [inward, 0, 0], 0.25, 8, lin('#1c2230'), { rough: 0.35 });
    mb.disc([gx + inward * 0.02, unit.y, unit.z], [inward, 0, 0], 0.075, 6, lin('#3a4358'), { rough: 0.35 });
    // Dark support brackets under the box.
    mb.beam([wallX, y0 - 0.04, z0 + 0.08], [xFront, y0 - 0.04, z0 + 0.08], 0.035, METAL, { rough: 0.5 });
    mb.beam([wallX, y0 - 0.04, z1 - 0.08], [xFront, y0 - 0.04, z1 - 0.08], 0.035, METAL, { rough: 0.5 });
  }
}

function buildStairs(mb, spec) {
  const stairs = spec.stairs;
  if (!stairs) return;
  const side = spec.side;
  const inward = -side;
  const wallX = side * STREET_HALF;
  const xOuter = wallX + inward * 0.74;
  const z0 = stairs.z0;
  const z1 = stairs.z1;
  const metal = lin('#252b3d');

  for (let row = 0; row < stairs.rows; row += 1) {
    const y = stairs.y + row * WINDOW_ROW_STEP;
    mb.box(wallX, xOuter, y, y + 0.075, z0, z1, metal, { rough: 0.42, topColor: M.scaleRgb(metal, 1.25) });
    // Landing rails: top, mid, vertical posts.
    mb.beam([xOuter, y + 0.98, z0], [xOuter, y + 0.98, z1], 0.036, metal, { rough: 0.4 });
    mb.beam([xOuter, y + 0.5, z0], [xOuter, y + 0.5, z1], 0.028, metal, { rough: 0.4 });
    const postCount = 4;
    for (let i = 0; i <= postCount; i += 1) {
      const pz = z0 + ((z1 - z0) * i) / postCount;
      mb.beam([xOuter, y, pz], [xOuter, y + 0.98, pz], 0.032, metal, { rough: 0.4 });
    }
  }

  if (stairs.rows > 1) {
    // Zig-zag stair flight from the lower landing up to the upper landing.
    const yLow = stairs.y + 0.08;
    const yHigh = stairs.y + WINDOW_ROW_STEP + 0.04;
    const flightZ0 = z0 + 0.35;
    const flightZ1 = z1 - 0.35;
    const xOuterA = xOuter;
    const xInnerA = wallX + inward * 0.2;
    mb.beam([xOuterA, yLow, flightZ0], [xOuterA, yHigh, flightZ1], 0.055, metal, { rough: 0.4 });
    mb.beam([xInnerA, yLow, flightZ0], [xInnerA, yHigh, flightZ1], 0.055, metal, { rough: 0.4 });
    const steps = 8;
    for (let i = 1; i < steps; i += 1) {
      const t = i / steps;
      const sy = yLow + (yHigh - yLow) * t;
      const sz = flightZ0 + (flightZ1 - flightZ0) * t;
      mb.beam([xInnerA, sy, sz], [xOuterA, sy, sz], 0.045, M.scaleRgb(metal, 1.15), { rough: 0.45 });
    }
    mb.beam([xOuterA, yLow + 0.95, flightZ0], [xOuterA, yHigh + 0.95, flightZ1], 0.035, metal, { rough: 0.4 });
    mb.beam([xOuterA, yLow + 0.95, flightZ0], [xOuterA, yLow, flightZ0], 0.035, metal, { rough: 0.4 });
    mb.beam([xOuterA, yHigh + 0.95, flightZ1], [xOuterA, yHigh, flightZ1], 0.035, metal, { rough: 0.4 });
  }
}

function buildBuilding(mb, spec, seed) {
  const side = spec.side;
  const inward = -side;
  const wallX = side * STREET_HALF;
  const outerX = side * (STREET_HALF + 7.5);
  const base = lin(spec.facade);
  const frame = DARK_FRAME;

  addWall(mb, side, wallX, 0, spec.height, spec.z0, spec.z1, base, ZERO3, 0.84);
  mb.quad([wallX, 0, spec.z0], [outerX, 0, spec.z0], [outerX, spec.height, spec.z0], [wallX, spec.height, spec.z0], [0, 0, -1], M.scaleRgb(base, 0.52), ZERO3, 0.88);
  const rx0 = Math.min(wallX, outerX);
  const rx1 = Math.max(wallX, outerX);
  mb.quad([rx0, spec.height, spec.z0], [rx0, spec.height, spec.z1], [rx1, spec.height, spec.z1], [rx1, spec.height, spec.z0], [0, 1, 0], M.scaleRgb(base, 0.42), ZERO3, 0.9);

  // Roofline trim and floor ledges.
  mb.box(wallX, wallX + inward * 0.14, spec.height - 0.22, spec.height + 0.04, spec.z0, spec.z1, M.scaleRgb(base, 1.34), { rough: 0.62 });
  for (let r = 0; r < spec.rows; r += 1) {
    const y = WINDOW_ROW_START + r * WINDOW_ROW_STEP - WINDOW_H / 2 - 0.18;
    if (y < 3.25) continue;
    mb.box(wallX, wallX + inward * 0.1, y, y + 0.09, spec.z0 + 0.14, spec.z1 - 0.14, M.scaleRgb(base, 1.22), { rough: 0.7 });
  }

  // Ground-floor shopfront.
  const shopZ0 = spec.z0 + 0.75;
  const shopZ1 = spec.z1 - 0.75;
  const xShop = wallX + inward * 0.03;
  const shopLen = shopZ1 - shopZ0;
  if (shopLen > 1.4) {
    if (spec.shopColor) {
      const sc = lin(spec.shopColor);
      addWall(mb, side, xShop, 2.5, 2.95, shopZ0, shopZ1, M.scaleRgb(base, 0.72), ZERO3, 0.68);
      addWall(mb, side, xShop, 0.06, 0.72, shopZ0, shopZ1, M.scaleRgb(base, 0.6), ZERO3, 0.66);
      const mullions = Math.max(2, Math.round(shopLen / 1.8));
      const doorIdx = Math.floor(mullions / 2) % mullions;
      for (let i = 0; i < mullions; i += 1) {
        const zA = shopZ0 + (shopLen * i) / mullions;
        const zB = shopZ0 + (shopLen * (i + 1)) / mullions;
        const tone = (hashString(`${seed}:${spec.index}:${side}:shop:${i}`) % 1000) / 1000;
        const warm = [sc[0], sc[1] * (0.86 + 0.14 * tone), sc[2] * (0.78 + 0.24 * tone)];
        if (i === doorIdx) {
          addWall(mb, side, xShop, 0.16, 2.42, zA + 0.09, zB - 0.09, [0.012, 0.016, 0.027], M.scaleRgb(sc, 0.24), 0.16);
          addWall(mb, side, xShop + inward * 0.006, 0.16, 2.42, zA + 0.09, zA + 0.16, frame, ZERO3, 0.5);
          addWall(mb, side, xShop + inward * 0.006, 0.16, 2.42, zB - 0.16, zB - 0.09, frame, ZERO3, 0.5);
          addWall(mb, side, xShop + inward * 0.006, 1.15, 1.22, zA + 0.16, zB - 0.16, frame, ZERO3, 0.5);
          addWall(mb, side, xShop + inward * 0.008, 1.05, 1.45, zA + 0.24, zA + 0.3, [0.32, 0.28, 0.2], [0.6, 0.48, 0.26], 0.3);
        } else {
          addWall(mb, side, xShop, 0.76, 2.42, zA + 0.09, zB - 0.09, M.scaleRgb(sc, 0.22), M.scaleRgb(warm, 0.42 + 0.16 * tone), 0.18);
          // A dim shelf / display silhouette breaks up the flat shop glass.
          addWall(mb, side, xShop + inward * 0.006, 0.78, 1.05, zA + 0.14, zB - 0.14, M.scaleRgb(base, 0.22), ZERO3, 0.8);
          const shelfTone = (hashString(`${seed}:${spec.index}:${side}:shelf:${i}`) % 1000) / 1000;
          if (shelfTone > 0.35) {
            const mid = zA + (zB - zA) * (0.35 + shelfTone * 0.3);
            addWall(mb, side, xShop + inward * 0.012, 1.05, 1.42 + shelfTone * 0.45, mid - 0.11, mid + 0.11, M.scaleRgb(sc, 0.11), M.scaleRgb(warm, 0.16), 0.55);
          }
        }
        addWall(mb, side, xShop + inward * 0.006, 0.08, 2.5, zA - 0.055, zA + 0.055, frame, ZERO3, 0.52);
      }
      addWall(mb, side, xShop + inward * 0.006, 0.08, 2.5, shopZ1 - 0.055, shopZ1 + 0.055, frame, ZERO3, 0.52);
    } else {
      addWall(mb, side, xShop, 0.1, 2.55, shopZ0 + 0.06, shopZ1 - 0.06, M.scaleRgb(base, 0.42), ZERO3, 0.62);
      for (let y = 0.3; y < 2.46; y += 0.27) {
        addWall(mb, side, xShop + inward * 0.006, y, y + 0.042, shopZ0 + 0.1, shopZ1 - 0.1, M.scaleRgb(base, 0.56), ZERO3, 0.52);
      }
      const doorMid = (shopZ0 + shopZ1) / 2;
      addWall(mb, side, xShop + inward * 0.008, 0.16, 2.3, doorMid - 0.55, doorMid + 0.55, frame, ZERO3, 0.55);
    }
  }

  // Striped awning.
  if (spec.awning && shopLen > 1.4) {
    const aw = lin(spec.awning);
    const cream = M.mixRgb(aw, [0.72, 0.68, 0.58], 0.42);
    const edgeX = side * (STREET_HALF - 1.08);
    const stripes = Math.max(3, Math.round(shopLen / 0.82));
    const nTop = M.vecNormalize([inward * 0.33, 1, 0]);
    for (let i = 0; i < stripes; i += 1) {
      const za = shopZ0 + (shopLen * i) / stripes;
      const zb = shopZ0 + (shopLen * (i + 1)) / stripes;
      const col = i % 2 === 0 ? M.scaleRgb(aw, 0.86) : M.scaleRgb(cream, 0.8);
      mb.quad([wallX, 2.96, za], [edgeX, 2.58, za], [edgeX, 2.58, zb], [wallX, 2.96, zb], nTop, col, M.scaleRgb(col, 0.05), 0.72);
      addWall(mb, side, edgeX, 2.37, 2.58, za, zb, M.scaleRgb(col, 0.72), M.scaleRgb(col, 0.035), 0.72);
    }
  }

  // Upper-floor windows: frames, glass and a slim muntin.
  for (const win of spec.windows) {
    const rect = windowRect(spec, win.c, win.r);
    const halfW = rect.w / 2;
    const halfH = rect.h / 2;
    const xFrame = wallX + inward * 0.012;
    addWall(mb, side, xFrame, rect.y - halfH - 0.075, rect.y + halfH + 0.075, rect.z - halfW - 0.075, rect.z + halfW + 0.075, M.scaleRgb(base, 0.28), ZERO3, 0.6);
    const xGlass = wallX + inward * 0.024;
    if (win.color) {
      const wc = lin(win.color);
      const tone = (hashString(`${seed}:${spec.index}:${side}:w:${win.c}:${win.r}`) % 1000) / 1000;
      addWall(mb, side, xGlass, rect.y - halfH + 0.06, rect.y + halfH - 0.06, rect.z - halfW + 0.06, rect.z + halfW - 0.06, M.scaleRgb(wc, 0.2), M.scaleRgb(wc, 0.5 + 0.5 * tone), 0.16);
      if (tone > 0.42) {
        const blindH = 0.16 + tone * 0.34;
        addWall(mb, side, xGlass + inward * 0.005, rect.y + halfH - 0.06 - blindH, rect.y + halfH - 0.06, rect.z - halfW + 0.06, rect.z + halfW - 0.06, M.scaleRgb(base, 0.2), ZERO3, 0.68);
      }
      if (tone > 0.7) {
        addWall(mb, side, xGlass + inward * 0.005, rect.y - halfH + 0.06, rect.y - halfH + 0.2, rect.z - halfW + 0.06, rect.z + halfW - 0.06, M.scaleRgb(wc, 0.2), M.scaleRgb(wc, 0.3), 0.5);
      }
    } else {
      addWall(mb, side, xGlass, rect.y - halfH + 0.06, rect.y + halfH - 0.06, rect.z - halfW + 0.06, rect.z + halfW - 0.06, [0.012, 0.016, 0.029], ZERO3, 0.14);
    }
    addWall(mb, side, xGlass + inward * 0.006, rect.y - halfH + 0.06, rect.y + halfH - 0.06, rect.z - 0.022, rect.z + 0.022, frame, ZERO3, 0.55);
  }

  // Rooftop tank / utility box.
  if (spec.roofBox) {
    const box = spec.roofBox;
    const bx0 = wallX + side * 0.9;
    const bx1 = wallX + side * (0.9 + box.w);
    const bz0 = box.z - box.w / 2;
    const bz1 = box.z + box.w / 2;
    mb.box(bx0, bx1, spec.height, spec.height + box.h, bz0, bz1, M.scaleRgb(base, 0.72), { rough: 0.78, topColor: M.scaleRgb(base, 0.94) });
    // A small vertical vent pipe beside the tank.
    const px = wallX + side * 0.5;
    mb.beam([px, spec.height, box.z + box.w * 0.65], [px, spec.height + box.h * 0.65, box.z + box.w * 0.65], 0.06, METAL, { rough: 0.5 });
  }

  buildACUnits(mb, spec);
  buildStairs(mb, spec);

  if (spec.pipe) {
    const px = wallX + inward * 0.07;
    const pz = spec.pipe.z;
    mb.beam([px, spec.pipe.y0, pz], [px, spec.pipe.y1, pz], 0.085, lin('#2b3143'), { rough: 0.46 });
    mb.beam([wallX, spec.pipe.y0 + 0.55, pz], [px, spec.pipe.y0 + 0.55, pz], 0.045, METAL, { rough: 0.5 });
    mb.beam([wallX, spec.pipe.y1 - 1.1, pz], [px, spec.pipe.y1 - 1.1, pz], 0.045, METAL, { rough: 0.5 });
  }
}

function addSign(spec, sign, ctx) {
  const { mb, atlas, signs, signData, lights, glows } = ctx;
  const tile = atlas.tiles.get(`${sign.vertical ? 'v' : 'h'}:${sign.text}`);
  if (!tile) return;
  const side = spec.side;
  const inward = -side;
  const wallX = side * STREET_HALF;
  const chars = [...sign.text];
  const isBlade = Boolean(sign.blade);
  const maxW = isBlade ? (sign.vertical ? 0.82 : 2.05) : 3.8;
  const maxH = isBlade ? (sign.vertical ? 3.05 : 0.9) : 0.88;
  let panelH = sign.vertical
    ? (isBlade ? Math.min(maxH, Math.max(1.12, 0.42 * chars.length + 0.28)) : 0.74)
    : (isBlade ? 0.64 : 0.74);
  let panelW = panelH * tile.aspect;
  if (panelW > maxW) {
    panelW = maxW;
    panelH = panelW / tile.aspect;
  }
  if (panelH > maxH) {
    panelH = maxH;
    panelW = panelH * tile.aspect;
  }
  const colorLin = lin(sign.color);
  const frameColor = M.scaleRgb(colorLin, 0.2);
  const frameGlow = M.scaleRgb(colorLin, 1.1);
  const dark = lin('#070912');

  let origin;
  let right;
  let up;
  let textCenter;
  let lightPos;
  let glowCenter;
  let glowSize;

  if (isBlade) {
    const centerZ = M.clamp(sign.z, spec.z0 + 0.55, spec.z1 - 0.55);
    const minCenterY = 3.3 + panelH / 2;
    const maxCenterY = Math.max(minCenterY, Math.min(spec.height + 1.1, 11.2) - panelH / 2);
    const centerY = M.clamp(sign.y, minCenterY, Math.max(minCenterY, maxCenterY));
    const centerX = side * (STREET_HALF - 0.28 - panelW / 2);
    const x0 = centerX - panelW / 2;
    const x1 = centerX + panelW / 2;
    const y0 = centerY - panelH / 2;
    const y1 = centerY + panelH / 2;
    // Backing board, neon frame bars, brackets to the facade.
    mb.box(x0 - 0.03, x1 + 0.03, y0 - 0.03, y1 + 0.03, centerZ - 0.03, centerZ + 0.03, dark, { rough: 0.36 });
    const zFrame = centerZ - 0.04;
    const zText = centerZ - 0.058;
    const bar = 0.034;
    addFront(mb, x0, x1, y1, y1 + bar, zFrame, frameColor, frameGlow, 0.3);
    addFront(mb, x0, x1, y0 - bar, y0, zFrame, frameColor, frameGlow, 0.3);
    addFront(mb, x0 - bar, x0, y0, y1, zFrame, frameColor, frameGlow, 0.3);
    addFront(mb, x1, x1 + bar, y0, y1, zFrame, frameColor, frameGlow, 0.3);
    const xNear = side * (STREET_HALF - 0.28);
    const bracket = lin('#191d2b');
    for (const yy of [centerY + panelH * 0.33, centerY - panelH * 0.33]) {
      mb.beam([wallX, yy, centerZ], [xNear, yy, centerZ], 0.06, bracket, { rough: 0.46 });
    }
    origin = [x0, y0, zText];
    right = [panelW, 0, 0];
    up = [0, panelH, 0];
    textCenter = [centerX, centerY, zText];
    lightPos = [centerX, centerY, centerZ - 0.7];
    glowCenter = [centerX, centerY, centerZ - 0.22];
    glowSize = Math.max(0.5, panelH * 0.58);
  } else {
    panelW = Math.min(panelW, Math.max(1.2, spec.length - 1.4));
    panelH = panelW / tile.aspect;
    const centerZ = M.clamp(sign.z, spec.z0 + 0.7 + panelW / 2, spec.z1 - 0.7 - panelW / 2);
    const z0 = centerZ - panelW / 2;
    const z1 = centerZ + panelW / 2;
    const minY = 3.15 + panelH / 2;
    const maxY = Math.max(minY, Math.min(spec.height - 0.6, 9.2) - panelH / 2);
    const centerY = M.clamp(sign.y, minY, Math.max(minY, maxY));
    const y0 = centerY - panelH / 2;
    const y1 = centerY + panelH / 2;
    const xFace = wallX - side * 0.13;
    mb.box(wallX, xFace, y0 - 0.04, y1 + 0.04, z0 - 0.04, z1 + 0.04, dark, { rough: 0.36 });
    const xFrame = xFace + inward * 0.012;
    const bar = 0.034;
    addWall(mb, side, xFrame, y1, y1 + bar, z0, z1, frameColor, frameGlow, 0.3);
    addWall(mb, side, xFrame, y0 - bar, y0, z0, z1, frameColor, frameGlow, 0.3);
    addWall(mb, side, xFrame, y0, y1, z0 - bar, z0, frameColor, frameGlow, 0.3);
    addWall(mb, side, xFrame, y0, y1, z1, z1 + bar, frameColor, frameGlow, 0.3);
    const xText = xFace + inward * 0.035;
    if (side < 0) {
      origin = [xText, y0, z0];
      right = [0, 0, panelW];
    } else {
      origin = [xText, y0, z1];
      right = [0, 0, -panelW];
    }
    up = [0, panelH, 0];
    textCenter = [xText, centerY, centerZ];
    lightPos = [xFace + inward * 0.4, centerY, centerZ];
    glowCenter = [xFace + inward * 0.2, centerY, centerZ];
    glowSize = Math.max(0.5, panelH * 1.15);
  }

  const index = signs.length;
  signs.push({ origin, right, up, uv: [tile.u0, tile.v0, tile.u1, tile.v1], color: [colorLin[0], colorLin[1], colorLin[2], 3.35] });
  signData.push({ profile: sign.flicker, flicker: 1 });
  lights.push({ pos: lightPos, color: colorLin, radius: 7.6, intensity: 1.32, signIndex: index });
  glows.push({ center: glowCenter, size: glowSize, color: colorLin, intensity: 0.1, signIndex: index });
}

function addLamp(chunk, ctx) {
  const lamp = chunk.lamp;
  if (!lamp) return;
  const { mb, cones, lights, glows } = ctx;
  const side = lamp.side;
  const inward = -side;
  const poleX = side * (STREET_HALF - 0.38);
  const headX = side * (STREET_HALF - 1.28);
  const z = lamp.z;
  const poleColor = lin('#202535');
  mb.beam([poleX, 0.1, z], [poleX, 5.08, z], 0.11, poleColor, { rough: 0.42 });
  mb.beam([poleX, 4.98, z], [poleX + inward * 0.14, 5.24, z], 0.07, poleColor, { rough: 0.42 });
  mb.beam([poleX + inward * 0.14, 5.24, z], [headX + inward * 0.22, 5.16, z], 0.065, poleColor, { rough: 0.42 });
  mb.box(headX - 0.34, headX + 0.34, 5.03, 5.14, z - 0.15, z + 0.15, poleColor, { rough: 0.4, topColor: lin('#2c3246') });
  // Glowing underside of the lamp head.
  mb.quad([headX - 0.26, 5.025, z - 0.11], [headX + 0.26, 5.025, z - 0.11], [headX + 0.26, 5.025, z + 0.11], [headX - 0.26, 5.025, z + 0.11], [0, -1, 0], M.scaleRgb(WARM_HOT, 0.5), M.scaleRgb(WARM_HOT, 6.2), 0.3);

  lights.push({ pos: [headX, 4.92, z], color: WARM, radius: 12.8, intensity: 2.35 });
  glows.push({ center: [headX, 5.0, z], size: 0.95, color: WARM, intensity: 0.34 });
  cones.addCone([headX, 5.01, z], [headX, 0.03, z], 2.2, 14, 3);
}

function addVending(chunk, ctx) {
  const v = chunk.vending;
  if (!v) return;
  const { mb, lights, glows } = ctx;
  const side = v.side;
  const inward = -side;
  const wallX = side * STREET_HALF;
  const frontX = wallX + inward * 0.88;
  const z0 = v.z - 0.48;
  const z1 = v.z + 0.48;
  const colorLin = lin(v.color);
  const body = lin('#101421');
  mb.box(wallX, frontX, 0.1, 2.04, z0, z1, body, { rough: 0.36, topColor: lin('#1b2134') });
  const fx = frontX + inward * 0.012;
  addWall(mb, side, fx, 0.62, 1.9, z0 + 0.1, z1 - 0.1, M.scaleRgb(colorLin, 0.16), M.scaleRgb(colorLin, 1.55), 0.22);
  addWall(mb, side, fx, 1.94, 2.0, z0 + 0.08, z1 - 0.08, M.scaleRgb(colorLin, 0.2), M.scaleRgb(colorLin, 2.0), 0.24);
  // Product rows and the dispensing slot.
  for (let y = 1.02; y < 1.82; y += 0.24) {
    addWall(mb, side, fx + inward * 0.006, y, y + 0.035, z0 + 0.14, z1 - 0.14, M.scaleRgb(body, 0.5), ZERO3, 0.6);
  }
  addWall(mb, side, fx + inward * 0.006, 0.2, 0.44, z0 + 0.18, z1 - 0.18, [0.008, 0.01, 0.016], ZERO3, 0.6);
  lights.push({ pos: [frontX + inward * 0.35, 1.25, v.z], color: colorLin, radius: 6.4, intensity: 1.1 });
  glows.push({ center: [frontX + inward * 0.08, 1.28, v.z], size: 0.86, color: colorLin, intensity: 0.15 });
}

function addLanterns(chunk, ctx) {
  if (!chunk.lanterns) return;
  const { mb, lights, glows } = ctx;
  const z = chunk.index * CHUNK + CHUNK * 0.5;
  const phase = mod(chunk.index, 5);
  const yL = 6.2 + phase * 0.35;
  const yR = 6.5 + mod(chunk.index * 3, 4) * 0.3;
  const sag = 1.15;
  const samples = 12;
  const points = [];
  for (let i = 0; i <= samples; i += 1) {
    const t = i / samples;
    const x = -STREET_HALF + 0.08 + (STREET_HALF * 2 - 0.16) * t;
    const y = yL + (yR - yL) * t - sag * 4 * t * (1 - t);
    points.push([x, y, z]);
  }
  for (let i = 0; i < samples; i += 1) mb.beam(points[i], points[i + 1], 0.04, lin('#37304f'), { rough: 0.6 });

  const colors = ['#ffd27a', '#ff8f6b', '#9fe8ff'];
  const mix = [0, 0, 0];
  for (let i = 1; i <= 5; i += 1) {
    const t = i / 6;
    const x = -STREET_HALF + 0.08 + (STREET_HALF * 2 - 0.16) * t;
    const y = yL + (yR - yL) * t - sag * 4 * t * (1 - t) - 0.22;
    const hex = colors[(i + chunk.index + 30) % colors.length];
    const c = lin(hex);
    mb.box(x - 0.1, x + 0.1, y - 0.16, y + 0.16, z - 0.1, z + 0.1, M.scaleRgb(c, 0.4), { emissive: M.scaleRgb(c, 3.0), rough: 0.4 });
    glows.push({ center: [x, y, z - 0.04], size: 0.34, color: c, intensity: 0.34 });
    mix[0] += c[0] * 0.2;
    mix[1] += c[1] * 0.2;
    mix[2] += c[2] * 0.2;
  }
  lights.push({ pos: [0, 5.45, z], color: mix, radius: 8.8, intensity: 0.95 });
}

function addWires(chunk, ctx) {
  const { mb } = ctx;
  for (const wire of chunk.wires) {
    const samples = 10;
    let prev = null;
    for (let i = 0; i <= samples; i += 1) {
      const t = i / samples;
      const x = -STREET_HALF + 0.04 + (STREET_HALF * 2 - 0.08) * t;
      const y = wire.yLeft + (wire.yRight - wire.yLeft) * t - wire.sag * 4 * t * (1 - t);
      const p = [x, y, wire.z];
      if (prev) mb.beam(prev, p, wire.thick * 1.7, DARK_WIRE, { rough: 0.55 });
      prev = p;
    }
  }
  if (chunk.utilityPole) {
    const pole = chunk.utilityPole;
    const side = pole.side;
    const inward = -side;
    const x = side * (STREET_HALF - 0.32);
    const wood = lin('#231f2c');
    mb.beam([x, 0.1, pole.z], [x, pole.height, pole.z], 0.17, wood, { rough: 0.7 });
    mb.beam([x, pole.height - 0.55, pole.z - 0.75], [x, pole.height - 0.55, pole.z + 0.75], 0.075, wood, { rough: 0.62 });
    mb.beam([x + inward * 0.55, pole.height - 1.15, pole.z], [x, pole.height - 0.75, pole.z], 0.045, wood, { rough: 0.62 });
    mb.box(x - 0.09, x + 0.09, pole.height - 0.42, pole.height - 0.27, pole.z - 0.22, pole.z + 0.22, lin('#2e3448'), { rough: 0.45 });
  }
}

function buildStaticScene(seed, range, getChunk, atlas) {
  const mb = createMeshBuilder();
  const cones = createConeBuilder();
  const signs = [];
  const signData = [];
  const lights = [];
  const glows = [];
  const ctx = { mb, cones, atlas, signs, signData, lights, glows };

  for (const index of range) {
    const chunk = getChunk(seed, index);
    buildBuilding(mb, chunk.left, seed);
    buildBuilding(mb, chunk.right, seed);
    for (const spec of [chunk.left, chunk.right]) {
      for (const sign of spec.signs) addSign(spec, sign, ctx);
    }
    addLamp(chunk, ctx);
    addVending(chunk, ctx);
    addLanterns(chunk, ctx);
    addWires(chunk, ctx);
  }

  return {
    litVerts: new Float32Array(mb.v),
    litIndices: new Uint32Array(mb.idx),
    coneVerts: new Float32Array(cones.v),
    coneIndices: new Uint32Array(cones.idx),
    signs,
    signData,
    lights,
    glows,
  };
}

// ------------------------------------------------------------ cars

const CARS = [
  { x: -1.55, dir: -1, speed: 7.6, offset: 24, period: 118, body: '#1c2034' },
  { x: 1.6, dir: 1, speed: 6.4, offset: 82, period: 126, body: '#2b1c2b' },
  { x: 1.7, dir: 1, speed: 5.4, offset: 14, period: 134, body: '#16283a' },
];

function buildCars(camZ, time, mb, carLights, carGlows) {
  const glass = lin('#0d1524');
  const bumper = lin('#10121b');
  const rubber = lin('#07080c');
  for (const car of CARS) {
    const rel = mod(car.offset + car.dir * car.speed * time + 10, car.period) - 10;
    const minRel = car.dir < 0 ? 8.6 : 2.8;
    if (rel < minRel || rel > 76) continue;
    const z = camZ + rel;
    const x = car.x;
    const dir = car.dir;
    const body = lin(car.body);
    const bodyTop = M.scaleRgb(body, 1.24);
    const bodyHi = M.scaleRgb(body, 1.34);

    // Lower body, hood, trunk and dark bumpers.
    mb.box(x - 0.86, x + 0.86, 0.3, 0.78, z - 2.12, z + 2.12, body, { rough: 0.22, topColor: bodyTop });
    mb.box(x - 0.8, x + 0.8, 0.78, 0.9, z - 2.02, z - 1.04, bodyTop, { rough: 0.22, topColor: bodyHi });
    mb.box(x - 0.8, x + 0.8, 0.78, 0.9, z + 1.02, z + 2.02, bodyTop, { rough: 0.22, topColor: bodyHi });
    mb.box(x - 0.88, x + 0.88, 0.26, 0.43, z - 2.2, z - 2.06, bumper, { rough: 0.46 });
    mb.box(x - 0.88, x + 0.88, 0.26, 0.43, z + 2.06, z + 2.2, bumper, { rough: 0.46 });
    mb.box(x - 0.77, x + 0.77, 0.87, 0.95, z - 1.03, z + 1.01, bodyTop, { rough: 0.22 });

    // Trapezoid cabin: sloped windshield, rear glass, side glass, roof and a B-pillar.
    mb.quad(
      [x - 0.74, 0.93, z - 1.005],
      [x + 0.74, 0.93, z - 1.005],
      [x + 0.58, 1.35, z - 0.65],
      [x - 0.58, 1.35, z - 0.65],
      [0, 0.7, -0.71],
      glass,
      [0.007, 0.011, 0.02],
      0.1
    );
    mb.quad(
      [x - 0.74, 0.93, z + 1.005],
      [x - 0.58, 1.35, z + 0.65],
      [x + 0.58, 1.35, z + 0.65],
      [x + 0.74, 0.93, z + 1.005],
      [0, 0.7, 0.71],
      glass,
      [0.007, 0.011, 0.02],
      0.1
    );
    for (const sx of [-1, 1]) {
      const xb = x + sx * 0.765;
      const xt = x + sx * 0.615;
      mb.quad(
        [xb, 0.95, z - 0.9],
        [xb, 0.95, z + 0.9],
        [xt, 1.34, z + 0.56],
        [xt, 1.34, z - 0.56],
        [sx * 0.97, 0.24, 0],
        glass,
        [0.007, 0.011, 0.02],
        0.1
      );
      mb.beam([x + sx * 0.775, 0.94, z - 0.02], [x + sx * 0.625, 1.36, z - 0.02], 0.075, bodyTop, { rough: 0.24 });
    }
    mb.box(x - 0.63, x + 0.63, 1.34, 1.41, z - 0.66, z + 0.66, bodyTop, { rough: 0.22, topColor: bodyHi });

    // Wheels.
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const wz = z + sz * 1.36;
        mb.box(x + sx * 0.87 - 0.09, x + sx * 0.87 + 0.09, 0.04, 0.56, wz - 0.36, wz + 0.36, rubber, { rough: 0.92 });
      }
    }

    const frontZ = dir < 0 ? z - 2.135 : z + 2.135;
    const rearZ = dir < 0 ? z + 2.135 : z - 2.135;
    const frontNormal = dir < 0 ? -1 : 1;
    const rearNormal = dir < 0 ? 1 : -1;
    for (const sx of [-1, 1]) {
      const hx = x + sx * 0.53;
      const fz = frontZ + frontNormal * 0.015;
      mb.quad([hx - 0.17, 0.66, fz], [hx + 0.17, 0.66, fz], [hx + 0.17, 0.82, fz], [hx - 0.17, 0.82, fz], [0, 0, frontNormal], M.scaleRgb(WARM_HOT, 0.35), [3.3, 2.75, 1.8], 0.2);
      const rz = rearZ + rearNormal * 0.015;
      mb.quad([hx - 0.2, 0.7, rz], [hx + 0.2, 0.7, rz], [hx + 0.2, 0.84, rz], [hx - 0.2, 0.84, rz], [0, 0, rearNormal], [0.12, 0.012, 0.01], [3.6, 0.2, 0.15], 0.2);
    }

    const visibleFace = dir < 0 ? frontZ - 0.22 : rearZ - 0.22;
    const lampA = [x - 0.53, 0.74, visibleFace];
    const lampB = [x + 0.53, 0.74, visibleFace];
    if (dir < 0) {
      carGlows.push({ center: lampA, size: 0.68, color: WARM_HOT, intensity: 0.36 });
      carGlows.push({ center: lampB, size: 0.68, color: WARM_HOT, intensity: 0.36 });
      carLights.push({ pos: [x, 0.82, z - 2.9], color: WARM_HOT, radius: 11.5, intensity: 1.7 });
    } else {
      const red = [1.0, 0.1, 0.07];
      carGlows.push({ center: lampA, size: 0.46, color: red, intensity: 0.34 });
      carGlows.push({ center: lampB, size: 0.46, color: red, intensity: 0.34 });
      carLights.push({ pos: [x, 0.8, z - 2.7], color: red, radius: 5.6, intensity: 1.2 });
    }
  }
}

// ------------------------------------------------------------ renderer

export function createWebGLRenderer(canvas, options = {}) {
  const onFallback = typeof options.onFallback === 'function' ? options.onFallback : null;
  const onError = typeof options.onError === 'function' ? options.onError : null;
  let gl = null;
  try {
    gl = canvas.getContext('webgl2', {
      alpha: false,
      antialias: false,
      depth: true,
      stencil: false,
      preserveDrawingBuffer: false,
      powerPreference: 'high-performance',
    });
  } catch (error) {
    onError?.(error);
    return null;
  }
  if (!gl) return null;

  let disposed = false;
  let contextLost = false;
  const handleLoss = (event) => {
    event.preventDefault();
    if (contextLost || disposed) return;
    contextLost = true;
    if (onFallback) onFallback();
  };
  canvas.addEventListener('webglcontextlost', handleLoss, false);

  try {
    const floatExt = gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float');
    if (!floatExt) throw new Error('HDR render targets are not supported');

    // ---------------------------------------------------------- programs
    const programs = {
      sky: M.createProgram(gl, S.SKY_VS, S.SKY_FS, 'sky'),
      lit: M.createProgram(gl, S.LIT_VS, S.LIT_FS, 'lit'),
      sign: M.createProgram(gl, S.SIGN_VS, S.SIGN_FS, 'sign'),
      road: M.createProgram(gl, S.ROAD_VS, S.ROAD_FS, 'road'),
      cone: M.createProgram(gl, S.CONE_VS, S.CONE_FS, 'cone'),
      glow: M.createProgram(gl, S.GLOW_VS, S.GLOW_FS, 'glow'),
      rain: M.createProgram(gl, S.RAIN_VS, S.RAIN_FS, 'rain'),
      bloomDown: M.createProgram(gl, S.FULLSCREEN_VS, S.BLOOM_DOWN_FS, 'bloomDown'),
      bloomUp: M.createProgram(gl, S.FULLSCREEN_VS, S.BLOOM_UP_FS, 'bloomUp'),
      composite: M.createProgram(gl, S.FULLSCREEN_VS, S.COMPOSITE_FS, 'composite'),
      final: M.createProgram(gl, S.FULLSCREEN_VS, S.FINAL_FS, 'final'),
    };
    const U = {
      sky: M.getUniforms(gl, programs.sky, ['uForward', 'uRight', 'uUp', 'uTanHalfFov', 'uAspect', 'uTime', 'uSkyTop', 'uSkyMid', 'uHorizon', 'uGlow', 'uMoonDir', 'uMoonVis']),
      lit: M.getUniforms(gl, programs.lit, ['uViewProj', 'uCamPos', 'uAmbientSky', 'uAmbientGround', 'uFogColor', 'uFogDensity', 'uLightCount', 'uLightPos', 'uLightColor']),
      sign: M.getUniforms(gl, programs.sign, ['uViewProj', 'uAtlas', 'uCamPos', 'uFogDensity']),
      road: M.getUniforms(gl, programs.road, ['uViewProj', 'uZ0', 'uZSpan', 'uCamPos', 'uTime', 'uResolution', 'uAmbientSky', 'uAmbientGround', 'uFogColor', 'uFogDensity', 'uLightCount', 'uLightPos', 'uLightColor', 'uPuddleTex', 'uReflection']),
      cone: M.getUniforms(gl, programs.cone, ['uViewProj', 'uCamPos', 'uColor', 'uIntensity', 'uFogDensity', 'uTime']),
      glow: M.getUniforms(gl, programs.glow, ['uViewProj', 'uCamRight', 'uCamUp']),
      rain: M.getUniforms(gl, programs.rain, ['uViewProj', 'uCamPos', 'uTime', 'uDropCount', 'uRainColor']),
      bloomDown: M.getUniforms(gl, programs.bloomDown, ['uSource', 'uTexel', 'uThreshold', 'uKnee', 'uFirst']),
      bloomUp: M.getUniforms(gl, programs.bloomUp, ['uSource', 'uBase', 'uTexel']),
      composite: M.getUniforms(gl, programs.composite, ['uScene', 'uBloom', 'uBloomStrength', 'uExposure', 'uAspect']),
      final: M.getUniforms(gl, programs.final, ['uLdr', 'uResolution', 'uTime', 'uFxaa']),
    };
    gl.useProgram(programs.sign);
    gl.uniform1i(U.sign.uAtlas, 0);
    gl.useProgram(programs.road);
    gl.uniform1i(U.road.uPuddleTex, 1);
    gl.uniform1i(U.road.uReflection, 2);
    gl.useProgram(programs.bloomDown);
    gl.uniform1i(U.bloomDown.uSource, 0);
    gl.useProgram(programs.bloomUp);
    gl.uniform1i(U.bloomUp.uSource, 0);
    gl.uniform1i(U.bloomUp.uBase, 1);
    gl.useProgram(programs.composite);
    gl.uniform1i(U.composite.uScene, 0);
    gl.uniform1i(U.composite.uBloom, 1);
    gl.useProgram(programs.final);
    gl.uniform1i(U.final.uLdr, 0);
    gl.useProgram(null);

    // ---------------------------------------------------------- shared VAOs / buffers
    const emptyVao = gl.createVertexArray();

    // Sign atlas (runtime-baked).
    const atlas = createSignAtlas();
    const atlasTex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, atlasTex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 0);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, 0);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, atlas.canvas);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.generateMipmap(gl.TEXTURE_2D);

    // Puddle mask / roughness field.
    const puddleTex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, puddleTex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
    function updatePuddleTexture(seed) {
      const field = createPuddleField(seed, 256);
      gl.bindTexture(gl.TEXTURE_2D, puddleTex);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, field.size, field.size, 0, gl.RGBA, gl.UNSIGNED_BYTE, field.data);
    }

    function bindLitAttributes(strideFloats) {
      const stride = strideFloats * 4;
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 3, gl.FLOAT, false, stride, 0);
      gl.enableVertexAttribArray(1);
      gl.vertexAttribPointer(1, 3, gl.FLOAT, false, stride, 12);
      gl.enableVertexAttribArray(2);
      gl.vertexAttribPointer(2, 3, gl.FLOAT, false, stride, 24);
      gl.enableVertexAttribArray(3);
      gl.vertexAttribPointer(3, 3, gl.FLOAT, false, stride, 36);
      gl.enableVertexAttribArray(4);
      gl.vertexAttribPointer(4, 1, gl.FLOAT, false, stride, 48);
    }

    // Static lit geometry (rebuilt when the active chunk window changes).
    const staticVao = gl.createVertexArray();
    const staticVbo = gl.createBuffer();
    const staticIbo = gl.createBuffer();
    gl.bindVertexArray(staticVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, staticVbo);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, staticIbo);
    bindLitAttributes(13);
    gl.bindVertexArray(null);
    let staticIndexCount = 0;

    // Dynamic car geometry.
    const carVao = gl.createVertexArray();
    const carVbo = gl.createBuffer();
    const carIbo = gl.createBuffer();
    gl.bindVertexArray(carVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, carVbo);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, carIbo);
    bindLitAttributes(13);
    gl.bindVertexArray(null);
    let carIndexCount = 0;

    // Cones.
    const coneVao = gl.createVertexArray();
    const coneVbo = gl.createBuffer();
    const coneIbo = gl.createBuffer();
    gl.bindVertexArray(coneVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, coneVbo);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, coneIbo);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 28, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 28, 12);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 1, gl.FLOAT, false, 28, 24);
    gl.bindVertexArray(null);
    let coneIndexCount = 0;

    // Road / sidewalk mesh.
    const roadData = createRoadMesh();
    const roadVao = gl.createVertexArray();
    const roadVbo = gl.createBuffer();
    const roadIbo = gl.createBuffer();
    gl.bindVertexArray(roadVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, roadVbo);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(roadData.v), gl.STATIC_DRAW);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, roadIbo);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint32Array(roadData.idx), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 28, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 28, 12);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 1, gl.FLOAT, false, 28, 24);
    gl.bindVertexArray(null);
    const roadIndexCount = roadData.idx.length;

    // Sign instancing.
    const signVao = gl.createVertexArray();
    const signCornerVbo = gl.createBuffer();
    gl.bindVertexArray(signVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, signCornerVbo);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    const signInstanceVbo = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, signInstanceVbo);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(17 * 32), gl.DYNAMIC_DRAW);
    const signStride = 17 * 4;
    for (let i = 0; i < 5; i += 1) gl.enableVertexAttribArray(1 + i);
    gl.vertexAttribPointer(1, 3, gl.FLOAT, false, signStride, 0);
    gl.vertexAttribPointer(2, 3, gl.FLOAT, false, signStride, 12);
    gl.vertexAttribPointer(3, 3, gl.FLOAT, false, signStride, 24);
    gl.vertexAttribPointer(4, 4, gl.FLOAT, false, signStride, 36);
    gl.vertexAttribPointer(5, 4, gl.FLOAT, false, signStride, 52);
    for (let i = 1; i <= 5; i += 1) gl.vertexAttribDivisor(i, 1);
    const signFlickerVbo = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, signFlickerVbo);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(32), gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(6);
    gl.vertexAttribPointer(6, 1, gl.FLOAT, false, 0, 0);
    gl.vertexAttribDivisor(6, 1);
    gl.bindVertexArray(null);
    let signCount = 0;

    // Glow billboards (instanced).
    const glowVao = gl.createVertexArray();
    const glowCornerVbo = gl.createBuffer();
    gl.bindVertexArray(glowVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, glowCornerVbo);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    const glowInstanceVbo = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, glowInstanceVbo);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(8 * 64), gl.DYNAMIC_DRAW);
    const glowStride = 8 * 4;
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 3, gl.FLOAT, false, glowStride, 0);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 1, gl.FLOAT, false, glowStride, 12);
    gl.enableVertexAttribArray(3);
    gl.vertexAttribPointer(3, 3, gl.FLOAT, false, glowStride, 16);
    gl.enableVertexAttribArray(4);
    gl.vertexAttribPointer(4, 1, gl.FLOAT, false, glowStride, 28);
    gl.vertexAttribDivisor(1, 1);
    gl.vertexAttribDivisor(2, 1);
    gl.vertexAttribDivisor(3, 1);
    gl.vertexAttribDivisor(4, 1);
    gl.bindVertexArray(null);
    let glowCapacity = 64;

    // ---------------------------------------------------------- render targets
    let cssW = 390;
    let cssH = 844;
    let targetW = 0;
    let targetH = 0;
    let renderScale = 1;
    let mainTarget = null;
    let reflectTarget = null;
    let ldrTarget = null;
    let bloomDown = [];
    let bloomUp = [];
    let bloomLevels = 0;

    function disposeTargets() {
      M.deleteTarget(gl, mainTarget);
      M.deleteTarget(gl, reflectTarget);
      M.deleteTarget(gl, ldrTarget);
      for (const t of bloomDown) M.deleteTarget(gl, t);
      for (const t of bloomUp) M.deleteTarget(gl, t);
      mainTarget = null;
      reflectTarget = null;
      ldrTarget = null;
      bloomDown = [];
      bloomUp = [];
    }

    function resize(force = false) {
      const rect = canvas.getBoundingClientRect();
      const nextCssW = Math.max(1, Math.round(rect.width || canvas.clientWidth || 390));
      const nextCssH = Math.max(1, Math.round(rect.height || canvas.clientHeight || 844));
      const dpr = Math.min(2, (typeof window !== 'undefined' && window.devicePixelRatio) || 1);
      const w = Math.max(1, Math.round(nextCssW * dpr * renderScale));
      const h = Math.max(1, Math.round(nextCssH * dpr * renderScale));
      if (!force && w === targetW && h === targetH && mainTarget) return false;

      // Build the complete new target set before swapping, so a failed resize
      // never leaves partial allocations behind or corrupts the live chain.
      let nextMain = null;
      let nextReflect = null;
      let nextLdr = null;
      const nextDown = [];
      const nextUp = [];
      let nextLevels = 0;
      try {
        nextMain = M.createTarget(gl, w, h, { hdr: true, depth: true });
        nextReflect = M.createTarget(gl, Math.max(2, Math.floor(w * 0.5)), Math.max(2, Math.floor(h * 0.5)), { hdr: true, depth: true, mipmap: true });
        nextLdr = M.createTarget(gl, w, h, { hdr: false, depth: false });
        let bw = Math.max(2, Math.floor(w / 2));
        let bh = Math.max(2, Math.floor(h / 2));
        while (nextLevels < 5) {
          nextDown.push(M.createTarget(gl, bw, bh, { hdr: true, depth: false }));
          nextLevels += 1;
          if (bw <= 8 || bh <= 8) break;
          bw = Math.max(2, Math.floor(bw / 2));
          bh = Math.max(2, Math.floor(bh / 2));
        }
        for (let i = 0; i < Math.max(0, nextLevels - 1); i += 1) {
          const ref = nextDown[i];
          nextUp.push(M.createTarget(gl, ref.width, ref.height, { hdr: true, depth: false }));
        }
      } catch (error) {
        M.deleteTarget(gl, nextMain);
        M.deleteTarget(gl, nextReflect);
        M.deleteTarget(gl, nextLdr);
        for (const t of nextDown) M.deleteTarget(gl, t);
        for (const t of nextUp) M.deleteTarget(gl, t);
        throw error;
      }

      disposeTargets();
      mainTarget = nextMain;
      reflectTarget = nextReflect;
      ldrTarget = nextLdr;
      bloomDown = nextDown;
      bloomUp = nextUp;
      bloomLevels = nextLevels;
      cssW = nextCssW;
      cssH = nextCssH;
      targetW = w;
      targetH = h;
      canvas.width = w;
      canvas.height = h;
      return true;
    }

    // ---------------------------------------------------------- seeded scene state
    const chunkCache = new Map();
    function getChunk(seed, index) {
      const key = `${seed}:${index}`;
      let chunk = chunkCache.get(key);
      if (!chunk) {
        chunk = generateChunk(seed, index);
        chunkCache.set(key, chunk);
      }
      return chunk;
    }

    let builtSeed = '';
    let builtFirst = null;
    let scene = null;
    let mood = null;
    let signInstanceData = null;

    function applyMood(seed) {
      const raw = moodForSeed(seed);
      mood = {
        skyTop: lin(raw.skyTop),
        skyMid: lin(raw.skyMid),
        horizon: lin(raw.horizon),
        glow: lin(raw.glow),
        fog: M.vecAdd(M.vecScale(lin(raw.fog), 0.85), M.vecScale(lin(raw.horizon), 0.26)),
        fogDensity: raw.fogDensity,
        primary: lin(raw.primary),
        secondary: lin(raw.secondary),
      };
    }

    function rebuildScene(seed, range) {
      // Drop cached chunks far behind the walker.
      if (chunkCache.size > 80) {
        for (const key of chunkCache.keys()) {
          const index = Number(key.slice(key.lastIndexOf(':') + 1));
          if (index < range[0] - 3) chunkCache.delete(key);
        }
      }
      scene = buildStaticScene(seed, range, getChunk, atlas);

      gl.bindBuffer(gl.ARRAY_BUFFER, staticVbo);
      gl.bufferData(gl.ARRAY_BUFFER, scene.litVerts, gl.STATIC_DRAW);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, staticIbo);
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, scene.litIndices, gl.STATIC_DRAW);
      staticIndexCount = scene.litIndices.length;

      gl.bindBuffer(gl.ARRAY_BUFFER, coneVbo);
      gl.bufferData(gl.ARRAY_BUFFER, scene.coneVerts, gl.STATIC_DRAW);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, coneIbo);
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, scene.coneIndices, gl.STATIC_DRAW);
      coneIndexCount = scene.coneIndices.length;

      signCount = scene.signs.length;
      signInstanceData = new Float32Array(signCount * 17);
      for (let i = 0; i < signCount; i += 1) {
        const s = scene.signs[i];
        const o = i * 17;
        signInstanceData[o] = s.origin[0];
        signInstanceData[o + 1] = s.origin[1];
        signInstanceData[o + 2] = s.origin[2];
        signInstanceData[o + 3] = s.right[0];
        signInstanceData[o + 4] = s.right[1];
        signInstanceData[o + 5] = s.right[2];
        signInstanceData[o + 6] = s.up[0];
        signInstanceData[o + 7] = s.up[1];
        signInstanceData[o + 8] = s.up[2];
        signInstanceData[o + 9] = s.uv[0];
        signInstanceData[o + 10] = s.uv[1];
        signInstanceData[o + 11] = s.uv[2];
        signInstanceData[o + 12] = s.uv[3];
        signInstanceData[o + 13] = s.color[0];
        signInstanceData[o + 14] = s.color[1];
        signInstanceData[o + 15] = s.color[2];
        signInstanceData[o + 16] = s.color[3];
      }
      gl.bindBuffer(gl.ARRAY_BUFFER, signInstanceVbo);
      gl.bufferData(gl.ARRAY_BUFFER, signInstanceData, gl.DYNAMIC_DRAW);
      gl.bindBuffer(gl.ARRAY_BUFFER, signFlickerVbo);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(Math.max(1, signCount)), gl.DYNAMIC_DRAW);
    }

    function ensureScene(seed, range) {
      if (seed !== builtSeed) {
        builtSeed = seed;
        builtFirst = null;
        chunkCache.clear();
        applyMood(seed);
        updatePuddleTexture(seed);
      }
      if (builtFirst !== range[0] || !scene) {
        builtFirst = range[0];
        rebuildScene(seed, range);
      }
    }

    // ---------------------------------------------------------- per-frame helpers
    let signFlicker = new Float32Array(32);
    const lightPosBuf = new Float32Array(MAX_LIGHTS * 4);
    const lightColorBuf = new Float32Array(MAX_LIGHTS * 4);
    const selectedPosBuf = new Float32Array(MAX_LIGHTS * 4);
    const selectedColorBuf = new Float32Array(MAX_LIGHTS * 4);
    let selectedLightCount = 0;

    function selectLights(allLights, cam) {
      const scored = [];
      for (const light of allLights) {
        const dx = light.pos[0] - cam.x;
        const dz = light.pos[2] - cam.z;
        const d = Math.hypot(dx, dz, light.pos[1] - cam.eye);
        scored.push({ light, score: d - light.radius * 0.55 });
      }
      scored.sort((a, b) => a.score - b.score);
      selectedLightCount = Math.min(MAX_LIGHTS, scored.length);
      for (let i = 0; i < MAX_LIGHTS; i += 1) {
        const entry = scored[i];
        if (entry) {
          const l = entry.light;
          selectedPosBuf[i * 4] = l.pos[0];
          selectedPosBuf[i * 4 + 1] = l.pos[1];
          selectedPosBuf[i * 4 + 2] = l.pos[2];
          selectedPosBuf[i * 4 + 3] = l.radius;
          selectedColorBuf[i * 4] = l.color[0] * l.intensity;
          selectedColorBuf[i * 4 + 1] = l.color[1] * l.intensity;
          selectedColorBuf[i * 4 + 2] = l.color[2] * l.intensity;
          selectedColorBuf[i * 4 + 3] = 0;
        } else {
          selectedPosBuf.fill(0, i * 4, i * 4 + 4);
          selectedColorBuf.fill(0, i * 4, i * 4 + 4);
        }
      }
    }

    function uploadLights(u, count) {
      gl.uniform4fv(u.uLightPos, selectedPosBuf);
      gl.uniform4fv(u.uLightColor, selectedColorBuf);
      gl.uniform1i(u.uLightCount, count);
    }

    function drawSky(basis, aspect, time, moonVis) {
      gl.useProgram(programs.sky);
      gl.uniform3fv(U.sky.uForward, basis.forward);
      gl.uniform3fv(U.sky.uRight, basis.right);
      gl.uniform3fv(U.sky.uUp, basis.up);
      gl.uniform1f(U.sky.uTanHalfFov, Math.tan(FOV_Y / 2));
      gl.uniform1f(U.sky.uAspect, aspect);
      gl.uniform1f(U.sky.uTime, time);
      gl.uniform3fv(U.sky.uSkyTop, mood.skyTop);
      gl.uniform3fv(U.sky.uSkyMid, mood.skyMid);
      gl.uniform3fv(U.sky.uHorizon, mood.horizon);
      gl.uniform3fv(U.sky.uGlow, M.vecScale(mood.glow, 0.6));
      gl.uniform3fv(U.sky.uMoonDir, MOON_DIR);
      gl.uniform1f(U.sky.uMoonVis, moonVis);
      gl.bindVertexArray(emptyVao);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }

    function drawLit(viewProj, camPos, time, fogDensity) {
      gl.useProgram(programs.lit);
      gl.uniformMatrix4fv(U.lit.uViewProj, false, viewProj);
      gl.uniform3fv(U.lit.uCamPos, camPos);
      gl.uniform3fv(U.lit.uAmbientSky, AMBIENT_SKY);
      gl.uniform3fv(U.lit.uAmbientGround, AMBIENT_GROUND);
      gl.uniform3fv(U.lit.uFogColor, mood.fog);
      gl.uniform1f(U.lit.uFogDensity, fogDensity);
      uploadLights(U.lit, selectedLightCount);

      if (staticIndexCount > 0) {
        gl.bindVertexArray(staticVao);
        gl.drawElements(gl.TRIANGLES, staticIndexCount, gl.UNSIGNED_INT, 0);
      }
      if (carIndexCount > 0) {
        gl.bindVertexArray(carVao);
        gl.drawElements(gl.TRIANGLES, carIndexCount, gl.UNSIGNED_INT, 0);
      }
    }

    function drawSigns(viewProj, camPos, fogDensity) {
      if (signCount <= 0) return;
      gl.useProgram(programs.sign);
      gl.uniformMatrix4fv(U.sign.uViewProj, false, viewProj);
      gl.uniform3fv(U.sign.uCamPos, camPos);
      gl.uniform1f(U.sign.uFogDensity, fogDensity);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, atlasTex);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE);
      gl.depthMask(false);
      gl.bindVertexArray(signVao);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, signCount);
      gl.depthMask(true);
      gl.disable(gl.BLEND);
    }

    let fxaaEnabled = true;
    let exposure = 1.04;
    let bloomStrength = 0.72;
    let rainDrops = 1100;

    // ---------------------------------------------------------- main frame
    function render(seed, cam, time, dt = 0.016, env = {}) {
      if (disposed || contextLost) return;
      const now = typeof performance !== 'undefined' ? performance.now() : 0;
      try {
        resize(false);
      } catch (error) {
        onError?.(error);
        if (onFallback) onFallback();
        else contextLost = true;
        return;
      }
      const range = chunkRange(cam.z);
      ensureScene(String(seed), range);

      // Sign flicker values for this frame.
      if (signFlicker.length < Math.max(1, signCount)) {
        // Grow only if a rebuild needs it (kept simple with a fresh array).
        signFlicker = new Float32Array(Math.max(1, signCount));
      }
      for (let i = 0; i < signCount; i += 1) {
        const value = flickerLevel(scene.signData[i].profile, time, Boolean(env.reduceMotion));
        scene.signData[i].flicker = value;
        signFlicker[i] = value;
      }
      gl.bindBuffer(gl.ARRAY_BUFFER, signFlickerVbo);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, signFlicker.subarray(0, signCount));

      // Cars, dynamic lights and glow sprites.
      const carBuilder = createMeshBuilder();
      const carLights = [];
      const carGlows = [];
      buildCars(cam.z, time, carBuilder, carLights, carGlows);
      const carVerts = new Float32Array(carBuilder.v);
      const carIndices = new Uint32Array(carBuilder.idx);
      carIndexCount = carIndices.length;
      gl.bindBuffer(gl.ARRAY_BUFFER, carVbo);
      gl.bufferData(gl.ARRAY_BUFFER, carVerts, gl.DYNAMIC_DRAW);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, carIbo);
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, carIndices, gl.DYNAMIC_DRAW);

      const frameLights = [];
      for (const light of scene.lights) {
        if (light.signIndex !== undefined) {
          const f = scene.signData[light.signIndex].flicker;
          frameLights.push({ pos: light.pos, color: light.color, radius: light.radius, intensity: light.intensity * (0.07 + 0.93 * f) });
        } else {
          frameLights.push(light);
        }
      }
      for (const light of carLights) frameLights.push(light);
      selectLights(frameLights, cam);

      const frameGlows = [];
      for (const glow of scene.glows) {
        if (glow.signIndex !== undefined) {
          const f = scene.signData[glow.signIndex].flicker;
          frameGlows.push({ center: glow.center, size: glow.size, color: glow.color, intensity: glow.intensity * (0.05 + 0.95 * f) });
        } else {
          frameGlows.push(glow);
        }
      }
      for (const glow of carGlows) frameGlows.push(glow);
      if (frameGlows.length > glowCapacity) {
        glowCapacity = Math.ceil(frameGlows.length / 32) * 32;
        gl.bindBuffer(gl.ARRAY_BUFFER, glowInstanceVbo);
        gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(8 * glowCapacity), gl.DYNAMIC_DRAW);
      }
      const glowData = new Float32Array(frameGlows.length * 8);
      for (let i = 0; i < frameGlows.length; i += 1) {
        const g = frameGlows[i];
        const o = i * 8;
        glowData[o] = g.center[0];
        glowData[o + 1] = g.center[1];
        glowData[o + 2] = g.center[2];
        glowData[o + 3] = g.size;
        glowData[o + 4] = g.color[0];
        glowData[o + 5] = g.color[1];
        glowData[o + 6] = g.color[2];
        glowData[o + 7] = g.intensity;
      }
      gl.bindBuffer(gl.ARRAY_BUFFER, glowInstanceVbo);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, glowData);

      // Camera and matrices.
      const aspect = targetW / targetH;
      const basis = M.cameraBasis(cam);
      const proj = M.perspectiveMatrix(FOV_Y, aspect, NEAR, FAR);
      const view = M.viewMatrixFromBasis(basis);
      const viewProj = M.mat4Multiply(proj, view);
      const mirror = M.mirrorBasisY(basis);
      const refView = M.viewMatrixFromBasis(mirror);
      const refViewProj = M.mat4Multiply(proj, refView);
      const fogDensity = mood.fogDensity;

      // 1) Planar reflection pass (half resolution, HDR, no road).
      gl.bindFramebuffer(gl.FRAMEBUFFER, reflectTarget.framebuffer);
      gl.viewport(0, 0, reflectTarget.width, reflectTarget.height);
      gl.disable(gl.BLEND);
      gl.enable(gl.DEPTH_TEST);
      gl.depthFunc(gl.LEQUAL);
      gl.depthMask(true);
      gl.clearColor(0, 0, 0, 1);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.depthMask(false);
      drawSky(mirror, aspect, time, 1.0);
      gl.depthMask(true);
      drawLit(refViewProj, mirror.eye, time, fogDensity);
      drawSigns(refViewProj, mirror.eye, fogDensity);
      gl.bindTexture(gl.TEXTURE_2D, reflectTarget.texture);
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.bindTexture(gl.TEXTURE_2D, null);

      // 2) Main HDR scene pass.
      gl.bindFramebuffer(gl.FRAMEBUFFER, mainTarget.framebuffer);
      gl.viewport(0, 0, targetW, targetH);
      gl.disable(gl.BLEND);
      gl.enable(gl.DEPTH_TEST);
      gl.depthFunc(gl.LEQUAL);
      gl.depthMask(true);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.depthMask(false);
      drawSky(basis, aspect, time, 1.0);
      gl.depthMask(true);
      drawLit(viewProj, basis.eye, time, fogDensity);

      // Wet road + sidewalk, sampling the reflection target through mips.
      gl.useProgram(programs.road);
      gl.uniformMatrix4fv(U.road.uViewProj, false, viewProj);
      gl.uniform1f(U.road.uZ0, cam.z - 8);
      gl.uniform1f(U.road.uZSpan, 190);
      gl.uniform3fv(U.road.uCamPos, basis.eye);
      gl.uniform1f(U.road.uTime, time);
      gl.uniform2f(U.road.uResolution, targetW, targetH);
      gl.uniform3fv(U.road.uAmbientSky, AMBIENT_SKY);
      gl.uniform3fv(U.road.uAmbientGround, AMBIENT_GROUND);
      gl.uniform3fv(U.road.uFogColor, mood.fog);
      gl.uniform1f(U.road.uFogDensity, fogDensity);
      uploadLights(U.road, selectedLightCount);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, puddleTex);
      gl.activeTexture(gl.TEXTURE2);
      gl.bindTexture(gl.TEXTURE_2D, reflectTarget.texture);
      gl.bindVertexArray(roadVao);
      gl.drawElements(gl.TRIANGLES, roadIndexCount, gl.UNSIGNED_INT, 0);

      drawSigns(viewProj, basis.eye, fogDensity);

      // Volumetric lamp cones.
      if (coneIndexCount > 0) {
        gl.useProgram(programs.cone);
        gl.uniformMatrix4fv(U.cone.uViewProj, false, viewProj);
        gl.uniform3fv(U.cone.uCamPos, basis.eye);
        gl.uniform3fv(U.cone.uColor, WARM);
        gl.uniform1f(U.cone.uIntensity, 0.23);
        gl.uniform1f(U.cone.uFogDensity, fogDensity);
        gl.uniform1f(U.cone.uTime, time);
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.ONE, gl.ONE);
        gl.depthMask(false);
        gl.bindVertexArray(coneVao);
        gl.drawElements(gl.TRIANGLES, coneIndexCount, gl.UNSIGNED_INT, 0);
        gl.depthMask(true);
        gl.disable(gl.BLEND);
      }

      // Soft fog halos around practical lights.
      if (frameGlows.length > 0) {
        gl.useProgram(programs.glow);
        gl.uniformMatrix4fv(U.glow.uViewProj, false, viewProj);
        gl.uniform3fv(U.glow.uCamRight, basis.right);
        gl.uniform3fv(U.glow.uCamUp, basis.up);
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.ONE, gl.ONE);
        gl.depthMask(false);
        gl.bindVertexArray(glowVao);
        gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, frameGlows.length);
        gl.depthMask(true);
        gl.disable(gl.BLEND);
      }

      // Rain streaks (GPU-instanced, zero per-frame CPU particle updates).
      gl.useProgram(programs.rain);
      gl.uniformMatrix4fv(U.rain.uViewProj, false, viewProj);
      gl.uniform3fv(U.rain.uCamPos, basis.eye);
      gl.uniform1f(U.rain.uTime, time);
      gl.uniform1f(U.rain.uDropCount, rainDrops);
      gl.uniform3f(U.rain.uRainColor, 0.24, 0.31, 0.46);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE);
      gl.depthMask(false);
      gl.bindVertexArray(emptyVao);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, rainDrops);
      gl.depthMask(true);
      gl.disable(gl.BLEND);
      gl.disable(gl.DEPTH_TEST);

      // 3) Bloom downsample chain.
      gl.bindVertexArray(emptyVao);
      gl.useProgram(programs.bloomDown);
      for (let i = 0; i < bloomLevels; i += 1) {
        const target = bloomDown[i];
        const source = i === 0 ? mainTarget : bloomDown[i - 1];
        gl.bindFramebuffer(gl.FRAMEBUFFER, target.framebuffer);
        gl.viewport(0, 0, target.width, target.height);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, source.texture);
        gl.uniform2f(U.bloomDown.uTexel, 1 / source.width, 1 / source.height);
        gl.uniform1f(U.bloomDown.uThreshold, 1.02);
        gl.uniform1f(U.bloomDown.uKnee, 0.55);
        gl.uniform1f(U.bloomDown.uFirst, i === 0 ? 1 : 0);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      }

      // 4) Bloom upsample chain.
      gl.useProgram(programs.bloomUp);
      for (let i = bloomLevels - 2; i >= 0; i -= 1) {
        const target = bloomUp[i];
        const source = i === bloomLevels - 2 ? bloomDown[bloomLevels - 1] : bloomUp[i + 1];
        gl.bindFramebuffer(gl.FRAMEBUFFER, target.framebuffer);
        gl.viewport(0, 0, target.width, target.height);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, source.texture);
        gl.activeTexture(gl.TEXTURE1);
        gl.bindTexture(gl.TEXTURE_2D, bloomDown[i].texture);
        gl.uniform2f(U.bloomUp.uTexel, 1 / source.width, 1 / source.height);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      }
      const bloomTexture = bloomLevels > 1 ? bloomUp[0].texture : bloomDown[0].texture;

      // 5) HDR composite: bloom + ACES + colour grade + vignette → LDR.
      gl.bindFramebuffer(gl.FRAMEBUFFER, ldrTarget.framebuffer);
      gl.viewport(0, 0, targetW, targetH);
      gl.useProgram(programs.composite);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, mainTarget.texture);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, bloomTexture);
      gl.uniform1f(U.composite.uBloomStrength, bloomStrength);
      gl.uniform1f(U.composite.uExposure, exposure);
      gl.uniform1f(U.composite.uAspect, aspect);
      gl.drawArrays(gl.TRIANGLES, 0, 3);

      // 6) Final pass: FXAA + grain + dither to the canvas.
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, targetW, targetH);
      gl.useProgram(programs.final);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, ldrTarget.texture);
      gl.uniform2f(U.final.uResolution, targetW, targetH);
      gl.uniform1f(U.final.uTime, time);
      gl.uniform1f(U.final.uFxaa, fxaaEnabled ? 1 : 0);
      gl.drawArrays(gl.TRIANGLES, 0, 3);

      // Quality governor (keeps mobile near 60fps by scaling internal resolution).
      // Time-based windows mean even an 8 fps device adapts within a few seconds.
      if (now && env.active !== false) {
        if (lastPerfStamp && !env.paused && now > lastPerfStamp) {
          const delta = Math.max(0, Math.min(now - lastPerfStamp, 250));
          if (perfWarmup > 0) {
            // Ignore shader compilation / first-paint hitches at startup.
            perfWarmup = Math.max(0, perfWarmup - delta / 1000);
            perfAccum = 0;
            perfSamples = 0;
            perfElapsed = 0;
          } else {
            perfAccum += delta;
            perfSamples += 1;
            perfElapsed += delta;
          }
          if (perfSamples >= 18 && perfElapsed >= 900) {
            const avg = perfAccum / perfSamples;
            perfAccum = 0;
            perfSamples = 0;
            perfElapsed = 0;
            if (perfCooldown > 0) {
              perfCooldown -= 1;
            } else {
              const nextDown = nextRenderScale(renderScale, avg);
              if (nextDown < renderScale) {
                renderScale = nextDown;
                perfCooldown = avg > 24 ? 0 : 1;
              } else {
                const nextUp = recoverRenderScale(renderScale, avg);
                if (nextUp > renderScale) {
                  renderScale = nextUp;
                  perfCooldown = 2;
                }
              }
            }
          }
        }
        lastPerfStamp = now;
      } else {
        lastPerfStamp = 0;
        perfAccum = 0;
        perfSamples = 0;
        perfElapsed = 0;
      }
    }

    let lastPerfStamp = 0;
    let perfAccum = 0;
    let perfSamples = 0;
    let perfElapsed = 0;
    let perfCooldown = 0;
    let perfWarmup = 1.2;

    function getQuality() {
      return {
        renderer: 'webgl2',
        renderScale: Number(renderScale.toFixed(2)),
        width: targetW,
        height: targetH,
        bloomLevels,
        hasFloatTargets: true,
      };
    }

    function dispose() {
      disposed = true;
      canvas.removeEventListener('webglcontextlost', handleLoss, false);
      disposeTargets();
      for (const program of Object.values(programs)) gl.deleteProgram(program);
      gl.deleteTexture(atlasTex);
      gl.deleteTexture(puddleTex);
      for (const vao of [emptyVao, staticVao, carVao, coneVao, roadVao, signVao, glowVao]) gl.deleteVertexArray(vao);
      for (const buffer of [
        staticVbo, staticIbo, carVbo, carIbo, coneVbo, coneIbo, roadVbo, roadIbo,
        signCornerVbo, signInstanceVbo, signFlickerVbo, glowCornerVbo, glowInstanceVbo,
      ]) {
        gl.deleteBuffer(buffer);
      }
    }

    // Initial puddles/mood; first render fills geometry and targets.
    updatePuddleTexture('rain');
    applyMood('rain');
    resize(true);

    return {
      kind: 'webgl2',
      render,
      getQuality,
      dispose,
      get signAtlasSize() {
        return `${atlas.width}x${atlas.height}`;
      },
    };
  } catch (error) {
    canvas.removeEventListener('webglcontextlost', handleLoss, false);
    onError?.(error);
    return null;
  }
}
