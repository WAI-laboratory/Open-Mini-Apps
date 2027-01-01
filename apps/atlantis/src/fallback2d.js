/**
 * Atlantis — Canvas 2D fallback renderer.
 *
 * Draws the same generated diorama with projected polygons, lathe silhouettes
 * and stylised life when WebGL2 is unavailable or its context is lost. It uses
 * no images and no libraries: just the city data, the shared boat motion and
 * the same palette as the WebGL2 path.
 */
import {
  BANDS, CANALS, CRYSTAL, FOUNTAIN, HARBOR, PODIUM, SEA_RADIUS, BASE_RADIUS, OUTER_BASE_RADIUS,
  THEME, boatStateAt, cameraBasis, clamp, hashString, isHarborAngle, mixHex, mulberry32, outerRadiusAt,
  polar, shadeHex,
} from './city.js';

const NEAR = 0.28;
const WATER_COLORS = {
  top: '#127a9a',
  mid: '#1ba7b8',
  shelf: '#24b7ba',
  foam: '#eefdf8',
};

function shade(color, factor) {
  return shadeHex(color, clamp(factor, 0.35, 1.35));
}

function alphaColor(hex, alpha) {
  const value = parseInt(hex.slice(1), 16);
  return `rgba(${(value >> 16) & 255},${(value >> 8) & 255},${value & 255},${clamp(alpha, 0, 1).toFixed(3)})`;
}

function clipNear(points) {
  const out = [];
  for (let i = 0; i < points.length; i += 1) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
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

function sideShade(color, normal, sun) {
  const len = Math.hypot(normal[0], normal[1], normal[2]) || 1;
  const ndl = Math.max(0, (normal[0] * sun[0] + normal[1] * sun[1] + normal[2] * sun[2]) / len);
  return shade(color, 0.66 + 0.44 * ndl + 0.08 * (normal[1] / len));
}

export function createFallback2dRenderer(canvas, city) {
  const ctx = canvas.getContext('2d', { alpha: false });
  if (!ctx) throw new Error('2D canvas is unavailable');
  let width = 0;
  let height = 0;
  let dpr = 0;

  const rng = mulberry32(hashString(`fallback:${city.seed}`));
  const ambient = [];
  for (let i = 0; i < 46; i += 1) {
    ambient.push({
      x: (rng() - 0.5) * 130, z: (rng() - 0.5) * 130, y: 4 + rng() * 15,
      drift: 3 + rng() * 5, fall: 2.5 + rng() * 3.5, speed: 0.12 + rng() * 0.14,
      phase: rng() * 6.28, size: 0.16 + rng() * 0.12,
      color: city.theme.flowers[i % city.theme.flowers.length], leaf: i % 4 === 0,
    });
  }
  const glints = [];
  for (let i = 0; i < 90; i += 1) {
    const angle = rng() * Math.PI * 2;
    const radius = 28 + rng() * 84;
    const p = polar(angle, radius);
    const isLand = Math.hypot(p[0], p[2]) < outerRadiusAt(angle) && !isHarborAngle(angle) && !(radius > 42.5 && radius < 79);
    if (!isLand) glints.push({ x: p[0], z: p[2], phase: rng() * 6.28, len: 1.2 + rng() * 2.6 });
  }

  function resize() {
    const rect = canvas.getBoundingClientRect();
    const nextW = Math.max(1, Math.round(rect.width || canvas.clientWidth || 390));
    const nextH = Math.max(1, Math.round(rect.height || canvas.clientHeight || 844));
    const nextDpr = Math.min(2, (window.devicePixelRatio || 1));
    if (nextW === width && nextH === height && nextDpr === dpr) return;
    width = nextW;
    height = nextH;
    dpr = nextDpr;
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function makeCam(camera) {
    const basis = cameraBasis(camera);
    const eye = [camera.x, camera.y, camera.z];
    const aspect = width / Math.max(1, height);
    const fov = aspect < 0.72 ? 74 : aspect < 1.05 ? 64 : 52;
    const f = (height * 0.5) / Math.tan((fov * Math.PI) / 360);
    return {
      eye, right: basis.right, up: basis.up, forward: basis.forward,
      w: width, h: height, f, cx: width / 2, cy: height / 2,
    };
  }

  function camPoint(cam, p) {
    const dx = p[0] - cam.eye[0];
    const dy = p[1] - cam.eye[1];
    const dz = p[2] - cam.eye[2];
    return [
      dx * cam.right[0] + dy * cam.right[1] + dz * cam.right[2],
      dx * cam.up[0] + dy * cam.up[1] + dz * cam.up[2],
      dx * cam.forward[0] + dy * cam.forward[1] + dz * cam.forward[2],
    ];
  }

  function depthOf(cam, p) {
    return (p[0] - cam.eye[0]) * cam.forward[0] + (p[1] - cam.eye[1]) * cam.forward[1] + (p[2] - cam.eye[2]) * cam.forward[2];
  }

  function screenOf(cam, c) {
    return [cam.cx + (c[0] * cam.f) / c[2], cam.cy - (c[1] * cam.f) / c[2]];
  }

  function tracePoly(cam, pts, fill, stroke, lw, alpha) {
    const clipped = clipNear(pts.map((p) => camPoint(cam, p)));
    if (clipped.length < 3) return false;
    ctx.beginPath();
    for (let i = 0; i < clipped.length; i += 1) {
      const s = screenOf(cam, clipped[i]);
      if (i === 0) ctx.moveTo(s[0], s[1]);
      else ctx.lineTo(s[0], s[1]);
    }
    ctx.closePath();
    const prevAlpha = ctx.globalAlpha;
    if (alpha != null) ctx.globalAlpha = alpha;
    if (fill) {
      ctx.fillStyle = fill;
      ctx.fill();
    }
    if (stroke) {
      ctx.strokeStyle = stroke;
      ctx.lineWidth = lw || 1;
      ctx.lineJoin = 'round';
      ctx.stroke();
    }
    ctx.globalAlpha = prevAlpha;
    return true;
  }

  function poly3(cam, pts, fill, stroke, lw, alpha) {
    if (typeof fill === 'string' && ctx.globalAlpha != null) return tracePoly(cam, pts, fill, stroke, lw, alpha);
    return tracePoly(cam, pts, fill, stroke, lw, alpha);
  }

  function line3(cam, a, b, color, lw, alpha) {
    const pa = camPoint(cam, a);
    const pb = camPoint(cam, b);
    let ca = pa;
    let cb = pb;
    if (pa[2] < NEAR && pb[2] < NEAR) return;
    if (pa[2] < NEAR || pb[2] < NEAR) {
      const t = (NEAR - pa[2]) / (pb[2] - pa[2]);
      const c = [pa[0] + (pb[0] - pa[0]) * t, pa[1] + (pb[1] - pa[1]) * t, NEAR];
      if (pa[2] < NEAR) ca = c;
      else cb = c;
    }
    const a2 = screenOf(cam, ca);
    const b2 = screenOf(cam, cb);
    const prev = ctx.globalAlpha;
    if (alpha != null) ctx.globalAlpha = alpha;
    ctx.strokeStyle = color;
    ctx.lineWidth = lw;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(a2[0], a2[1]);
    ctx.lineTo(b2[0], b2[1]);
    ctx.stroke();
    ctx.globalAlpha = prev;
  }

  function circlePoints(cx, y, cz, r, segments = 24) {
    const pts = [];
    for (let i = 0; i < segments; i += 1) {
      const a = (i / segments) * Math.PI * 2;
      pts.push([cx + Math.sin(a) * r, y, cz + Math.cos(a) * r]);
    }
    return pts;
  }

  function boxPoint(cx, cz, rot, lx, ly, lz) {
    const c = Math.cos(rot), s = Math.sin(rot);
    return [cx + lx * c + lz * s, ly, cz - lx * s + lz * c];
  }

  function fillCircle3(cam, x, y, z, r, fill, alpha = 1) {
    const c = camPoint(cam, [x, y, z]);
    if (c[2] < NEAR) return;
    const s = screenOf(cam, c);
    const sr = (r * cam.f) / c[2];
    if (sr < 0.3) return;
    const prev = ctx.globalAlpha;
    ctx.globalAlpha = alpha;
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.arc(s[0], s[1], sr, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = prev;
  }

  /** Draw a smooth-shaded lathe from any camera. */
  function drawLathe(cam, cx, cz, profile, sides, palette, opts = {}) {
    const start = opts.rot || 0;
    const quads = [];
    const sun = city.sunDir;
    const colorAt = (i, k) => {
      if (typeof palette === 'function') return palette(i, k);
      if (Array.isArray(palette)) return palette[Math.min(i, palette.length - 1)];
      return palette;
    };
    for (let i = 0; i < profile.length - 1; i += 1) {
      const r0 = profile[i];
      const r1 = profile[i + 1];
      for (let k = 0; k < sides; k += 1) {
        const a0 = start + (k / sides) * Math.PI * 2;
        const a1 = start + ((k + 1) / sides) * Math.PI * 2;
        const p00 = [cx + Math.sin(a0) * r0.r, r0.y, cz + Math.cos(a0) * r0.r];
        const p01 = [cx + Math.sin(a1) * r0.r, r0.y, cz + Math.cos(a1) * r0.r];
        const p11 = [cx + Math.sin(a1) * r1.r, r1.y, cz + Math.cos(a1) * r1.r];
        const p10 = [cx + Math.sin(a0) * r1.r, r1.y, cz + Math.cos(a0) * r1.r];
        const am = (a0 + a1) / 2;
        const dr = r1.r - r0.r;
        const dy = r1.y - r0.y;
        const normal = [Math.sin(am) * dy, -dr, Math.cos(am) * dy];
        const mid = [(p00[0] + p11[0]) / 2, (p00[1] + p11[1]) / 2, (p00[2] + p11[2]) / 2];
        const toEye = [cam.eye[0] - mid[0], cam.eye[1] - mid[1], cam.eye[2] - mid[2]];
        const facing = normal[0] * toEye[0] + normal[1] * toEye[1] + normal[2] * toEye[2];
        if (facing < -0.2 && !opts.forceAll) continue;
        quads.push({
          z: depthOf(cam, mid), pts: [p00, p01, p11, p10],
          color: sideShade(colorAt(i, k), normal, sun),
        });
      }
    }
    quads.sort((a, b) => b.z - a.z);
    for (const q of quads) tracePoly(cam, q.pts, q.color, opts.stroke || null, 0.5);
    if (opts.capTop) {
      const last = profile[profile.length - 1];
      const tower = camPoint(cam, [cx, last.y, cz]);
      if (tower[2] > NEAR || opts.forceAll) {
        // Draw the cap as individual fan triangles so near-plane clipping never
        // folds a partially-behind-camera disc across the frame.
        const cc = opts.capTopColor || colorAt(profile.length - 2, 0);
        const centre = [cx, last.y, cz];
        for (let k = 0; k < sides; k += 1) {
          const a0 = start + (k / sides) * Math.PI * 2;
          const a1 = start + ((k + 1) / sides) * Math.PI * 2;
          poly3(cam, [centre, [cx + Math.sin(a0) * last.r, last.y, cz + Math.cos(a0) * last.r], [cx + Math.sin(a1) * last.r, last.y, cz + Math.cos(a1) * last.r]], cc);
        }
      }
    }
    if (opts.capBottom) {
      const first = profile[0];
      const cc = opts.capBottomColor || colorAt(0, 0);
      const centre = [cx, first.y, cz];
      for (let k = 0; k < sides; k += 1) {
        const a0 = start + (k / sides) * Math.PI * 2;
        const a1 = start + ((k + 1) / sides) * Math.PI * 2;
        poly3(cam, [centre, [cx + Math.sin(a0) * first.r, first.y, cz + Math.cos(a0) * first.r], [cx + Math.sin(a1) * first.r, first.y, cz + Math.cos(a1) * first.r]], cc);
      }
    }
  }

  function drawDisc(cam, cx, y, cz, r, fill, segments = 36) {
    const centre = [cx, y, cz];
    for (let k = 0; k < segments; k += 1) {
      const a0 = (k / segments) * Math.PI * 2;
      const a1 = ((k + 1) / segments) * Math.PI * 2;
      poly3(cam, [centre, [cx + Math.sin(a0) * r, y, cz + Math.cos(a0) * r], [cx + Math.sin(a1) * r, y, cz + Math.cos(a1) * r]], fill);
    }
  }

  // ------------------------------------------------------------ static 2D helpers

  function drawShadowQuad(cam, centerX, centerY, centerZ, halfW, halfD, rot, height) {
    const sun = city.sunDir;
    const ox = (-sun[0] / sun[1]) * height;
    const oz = (-sun[2] / sun[1]) * height;
    const pts = [
      [-halfW, -halfD], [halfW, -halfD], [halfW, halfD], [-halfW, halfD],
    ].map(([lx, lz]) => {
      const p = boxPoint(centerX, centerZ, rot, lx, 0, lz);
      const k = 0.62;
      return [centerX + (p[0] - centerX) * (1 + k) + ox * 0.72, centerY + 0.02, centerZ + (p[2] - centerZ) * (1 + k) + oz * 0.72];
    });
    poly3(cam, pts, 'rgba(20,45,62,0.2)');
  }

  function drawVilla(cam, o, time) {
    const c = Math.cos(o.rot), s = Math.sin(o.rot);
    const P = (lx, ly, lz) => [o.x + lx * c + lz * s, o.y + ly, o.z - lx * s + lz * c];
    const hw = o.w / 2, hd = o.d / 2, h = o.h;
    const y0 = o.y;
    drawShadowQuad(cam, o.x, y0, o.z, hw, hd, o.rot, o.h + (o.flat ? 0 : o.roofH * 0.6));
    // Ground foundation.
    poly3(cam, [P(-hw - 0.16, 0.02, -hd - 0.16), P(hw + 0.16, 0.02, -hd - 0.16), P(hw + 0.16, 0.02, hd + 0.16), P(-hw - 0.16, 0.02, hd + 0.16)], THEME.stoneWarm);
    const A = P(-hw, 0, -hd), B = P(hw, 0, -hd), C = P(hw, 0, hd), D = P(-hw, 0, hd);
    const A1 = P(-hw, h, -hd), B1 = P(hw, h, -hd), C1 = P(hw, h, hd), D1 = P(-hw, h, hd);
    const faces = [
      { p: [D, C, C1, D1], n: [s, 0, c], front: true, base: C, right: [D[0] - C[0], D[1] - C[1], D[2] - C[2]], up: [0, 1, 0] },
      { p: [B, A, A1, B1], n: [-s, 0, -c] },
      { p: [C, B, B1, C1], n: [c, 0, -s] },
      { p: [A, D, D1, A1], n: [-c, 0, s] },
    ];
    // Painter order for the four sides.
    faces.sort((f1, f2) => depthOf(cam, f2.p[0]) - depthOf(cam, f1.p[0]));
    let frontFace = null;
    for (const f of faces) {
      const mid = [(f.p[0][0] + f.p[2][0]) / 2, (f.p[0][1] + f.p[2][1]) / 2, (f.p[0][2] + f.p[2][2]) / 2];
      const toEye = [cam.eye[0] - mid[0], cam.eye[1] - mid[1], cam.eye[2] - mid[2]];
      if (f.n[0] * toEye[0] + f.n[1] * toEye[1] + f.n[2] * toEye[2] <= 0) continue;
      poly3(cam, f.p, sideShade(o.wall, f.n, city.sunDir), 'rgba(78,52,34,0.16)', 0.7);
      if (f.front) frontFace = f;
    }
    // Windows and door mapped onto the front wall.
    if (frontFace) {
      const facePt = (u, v, push = 0.025) => [
        frontFace.base[0] + frontFace.right[0] * u + frontFace.up[0] * v + frontFace.n[0] * push,
        frontFace.base[1] + frontFace.right[1] * u + frontFace.up[1] * v,
        frontFace.base[2] + frontFace.right[2] * u + frontFace.up[2] * v + frontFace.n[2] * push,
      ];
      const rectU = (u0, u1, v0, v1, color, a = 1) => {
        poly3(cam, [facePt(u0, v0), facePt(u1, v0), facePt(u1, v1), facePt(u0, v1)], color, null, 0, a);
      };
      // Door (u centred around 0.36 of the width, height 1.55m).
      const du = o.w >= 4.3 ? 0.36 : 0.3;
      const dW = 0.74 / o.w;
      rectU(du - dW / 2, du + dW / 2, 0.02, Math.min(1.55, h - 0.4), THEME.stoneLight, 1);
      rectU(du - dW * 0.38, du + dW * 0.38, 0.02, Math.min(1.46, h - 0.45), o.trim, 1);
      for (let f = 1; f < o.floors; f += 1) {
        const wy = f * o.floorH + 0.36;
        const wy1 = Math.min(wy + Math.max(0.7, o.floorH - 0.65), h - 0.18);
        const centres = o.w >= 4.3 ? [0.24, 0.76] : [0.72];
        for (const uc of centres) {
          const wW = 0.58 / o.w;
          rectU(uc - wW / 2, uc + wW / 2, wy, wy1, THEME.glass);
          rectU(uc - wW / 2 - 0.2 / o.w, uc - wW / 2 - 0.02, wy, wy1, o.shutter);
          rectU(uc + wW / 2 + 0.02, uc + wW / 2 + 0.2 / o.w, wy, wy1, o.shutter);
          rectU(uc - wW * 0.7, uc + wW * 0.7, wy - 0.1, wy - 0.02, THEME.stoneLight);
        }
      }
      rectU(0.22, 0.5, 0.7, Math.min(1.55, h - 0.45), THEME.glass);
      rectU(0.67, 0.8, 0.68, Math.min(1.5, h - 0.5), o.shutter);
      if (o.awning) {
        const awnPts = [facePt(du - 0.24, 1.64, 0.03), facePt(du + 0.24, 1.64, 0.03), facePt(du + 0.3, 1.34, 0.38), facePt(du - 0.3, 1.34, 0.38)];
        poly3(cam, awnPts, o.awning.color, 'rgba(50,30,20,0.18)', 0.7);
      }
    }
    // Roof.
    if (o.roofType === 'gable') {
      const ext = 0.32;
      const ridge0 = P(0, h + o.roofH, -hd - ext * 0.5);
      const ridge1 = P(0, h + o.roofH, hd + ext * 0.5);
      const eL0 = P(-hw - ext, h, -hd - ext), eL1 = P(-hw - ext, h, hd + ext);
      const eR0 = P(hw + ext, h, -hd - ext), eR1 = P(hw + ext, h, hd + ext);
      const slopes = [
        { p: [eL0, eL1, ridge1, ridge0], n: [-c, 0.8, s] },
        { p: [eR0, eR1, ridge1, ridge0], n: [c, 0.8, -s] },
      ];
      slopes.sort((a, b) => depthOf(cam, b.p[0]) - depthOf(cam, a.p[0]));
      for (const sl of slopes) {
        const nrm = [sl.n[0] * 0.6 + sl.n[0] * 0, 0.8, sl.n[2]];
        poly3(cam, sl.p, sideShade(o.roof, nrm, city.sunDir), 'rgba(70,32,18,0.25)', 0.8);
        // Tile bands.
        for (let t = 1; t <= 3; t += 1) {
          const k = t / 4;
          const q0 = [sl.p[0][0] + (sl.p[3][0] - sl.p[0][0]) * k, sl.p[0][1] + (sl.p[3][1] - sl.p[0][1]) * k, sl.p[0][2] + (sl.p[3][2] - sl.p[0][2]) * k];
          const q1 = [sl.p[1][0] + (sl.p[2][0] - sl.p[1][0]) * k, sl.p[1][1] + (sl.p[2][1] - sl.p[1][1]) * k, sl.p[1][2] + (sl.p[2][2] - sl.p[1][2]) * k];
          line3(cam, q0, q1, 'rgba(78,30,16,0.28)', 1);
        }
      }
      poly3(cam, [P(-hw, h, hd), P(hw, h, hd), ridge1], shade(o.wall, 0.82));
    } else if (o.roofType === 'hip') {
      const ext = 0.32;
      const apex = P(0, h + o.roofH, 0);
      const eL0 = P(-hw - ext, h, -hd - ext), eL1 = P(-hw - ext, h, hd + ext);
      const eR0 = P(hw + ext, h, -hd - ext), eR1 = P(hw + ext, h, hd + ext);
      const tris = [
        { p: [eL0, eL1, apex], n: [-c, 0.7, s] },
        { p: [eR0, eR1, apex], n: [c, 0.7, -s] },
        { p: [P(-hw - ext, h, -hd - ext), P(hw + ext, h, -hd - ext), apex], n: [-s, 0.7, -c] },
        { p: [P(-hw - ext, h, hd + ext), P(hw + ext, h, hd + ext), apex], n: [s, 0.7, c] },
      ];
      tris.sort((a, b) => depthOf(cam, b.p[0]) - depthOf(cam, a.p[0]));
      for (const t of tris) poly3(cam, t.p, sideShade(o.roof, t.n, city.sunDir), 'rgba(70,32,18,0.22)', 0.7);
    } else {
      poly3(cam, [A1, B1, C1, D1], mixHex(o.wall, '#d8a575', 0.5));
      // Parapet strip.
      poly3(cam, [D1, C1, P(hw, h + 0.34, hd), P(-hw, h + 0.34, hd)], shade(o.wall, 1.02));
      poly3(cam, [C1, B1, P(hw, h + 0.34, -hd), P(hw, h + 0.34, hd)], shade(o.wall, 0.88));
      if (o.roofType === 'terrace') {
        const pc = P(0, h + 1.72, 0);
        for (const [lx, lz] of [[-hw * 0.55, -hd * 0.45], [hw * 0.55, -hd * 0.45], [-hw * 0.55, hd * 0.45], [hw * 0.55, hd * 0.45]]) {
          const top = P(lx, h + 1.72, lz);
          line3(cam, P(lx, h, lz), top, THEME.woodDark, 2.5);
        }
        poly3(cam, [P(-hw * 0.62, h + 1.74, -hd * 0.52), P(hw * 0.62, h + 1.74, -hd * 0.52), P(hw * 0.62, h + 1.74, hd * 0.52), P(-hw * 0.62, h + 1.74, hd * 0.52)], THEME.wood, 'rgba(60,35,20,0.3)', 0.8);
      }
    }
    if (o.chimney) {
      const c0 = P(-hw * 0.48, h + (o.flat ? 0.2 : o.roofH * 0.5), -hd * 0.36);
      line3(cam, [c0[0], c0[1], c0[2]], [c0[0], c0[1] + (o.flat ? 0.8 : o.roofH * 0.8), c0[2]], o.wallShade, Math.max(2, cam.f / depthOf(cam, c0) * 0.45));
    }
  }

  function drawTower2d(cam, o) {
    const r = o.radius;
    const top = o.y + o.h;
    drawShadowQuad(cam, o.x, o.y, o.z, r * 1.2, r * 1.2, o.rot, o.h);
    drawLathe(cam, o.x, o.z, [
      { r: r + 0.28, y: o.y }, { r: r, y: o.y + 0.3 }, { r: r * 0.95, y: top - 0.3 },
    ], 10, [THEME.stoneWarm, o.wall], { forceAll: false });
    drawLathe(cam, o.x, o.z, [
      { r: r * 1.14, y: top - 0.25 }, { r: r * 1.14, y: top }, { r: r * 0.82, y: top + 0.16 },
    ], 10, [THEME.stoneLight, THEME.stoneLight], { capTop: true, capTopColor: THEME.stoneLight });
    // Windows.
    for (const da of [-0.5, 0.35, 1.9]) {
      const a = o.rot + da;
      fillCircle3(cam, o.x + Math.sin(a) * (r + 0.05), o.y + o.h * 0.6, o.z + Math.cos(a) * (r + 0.05), 0.28, THEME.glass);
    }
    drawLathe(cam, o.x, o.z, [
      { r: r * 1.3, y: top + 0.12 }, { r: r * 0.62, y: top + 0.42 + o.roofH * 0.55 }, { r: 0.04, y: top + 0.42 + o.roofH },
    ], 10, [o.roof, shade(o.roof, 1.08)], { rot: o.rot });
    fillCircle3(cam, o.x, top + o.roofH + 0.9, o.z, 0.28, THEME.gold);
  }

  function drawDome2d(cam, o) {
    const r = o.radius;
    const top = o.y + o.drumH;
    drawShadowQuad(cam, o.x, o.y, o.z, r * 1.3, r * 1.3, o.rot, o.drumH + r);
    drawLathe(cam, o.x, o.z, [
      { r: r + 0.2, y: o.y }, { r: r, y: o.y + 0.25 }, { r: r * 0.96, y: top - 0.3 },
    ], 12, [THEME.stoneWarm, o.wall]);
    drawLathe(cam, o.x, o.z, [
      { r: r * 1.12, y: top - 0.2 }, { r: r * 1.12, y: top }, { r: r * 0.95, y: top + 0.1 },
    ], 12, [THEME.stoneLight, THEME.stoneLight], { capTop: true, capTopColor: THEME.stoneLight });
    const domeProfile = [];
    for (let i = 0; i <= 6; i += 1) {
      const lat = (i / 6) * Math.PI / 2;
      domeProfile.push({ r: Math.max(0.04, Math.cos(lat) * r * 0.97), y: top + 0.1 + Math.sin(lat) * r * 1.15 });
    }
    drawLathe(cam, o.x, o.z, domeProfile, 14, (ring, k) => (k % 2 === 0 ? o.dome : shade(o.dome, 0.92)), { rot: o.rot });
    fillCircle3(cam, o.x, top + r * 1.25 + 0.55, o.z, 0.32, THEME.gold);
  }

  function drawCampanile2d(cam, o) {
    const shaftTop = o.y + 12.4;
    drawShadowQuad(cam, o.x, o.y, o.z, o.w * 0.65, o.w * 0.65, o.rot, o.h);
    // Tapered square shaft as lathe with 4 sides.
    drawLathe(cam, o.x, o.z, [
      { r: o.w * 0.7, y: o.y }, { r: o.w * 0.7, y: shaftTop },
    ], 4, [o.wall], { rot: o.rot + Math.PI / 4 });
    // Stone corner pilasters.
    for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      const p = boxPoint(o.x, o.z, o.rot, sx * (o.w / 2 - 0.12), 0, sz * (o.w / 2 - 0.12));
      poly3(cam, [
        [p[0] - 0.25, o.y, p[2] - 0.25], [p[0] + 0.25, o.y, p[2] - 0.25],
        [p[0] + 0.25, shaftTop, p[2] - 0.25], [p[0] - 0.25, shaftTop, p[2] - 0.25],
      ], o.trim, null, 0, 0.8);
    }
    // String courses.
    for (const sy of [o.y + 4.6, o.y + 8.7, shaftTop - 0.25]) {
      drawLathe(cam, o.x, o.z, [{ r: o.w * 0.84, y: sy }, { r: o.w * 0.84, y: sy + 0.24 }], 4, [o.trim], { rot: o.rot + Math.PI / 4 });
    }
    // Solid belfry core behind the arched openings.
    drawLathe(cam, o.x, o.z, [{ r: o.w * 0.6, y: shaftTop - 0.05 }, { r: o.w * 0.6, y: shaftTop + 3.5 }], 4, [shade(o.wall, 0.82)], { rot: o.rot + Math.PI / 4 });
    // Clock faces and belfry openings on the four sides.
    for (let side = 0; side < 4; side += 1) {
      const a = o.rot + side * Math.PI / 2;
      const nx = Math.sin(a), nz = Math.cos(a);
      const fx = o.x + nx * (o.w * 0.495), fz = o.z + nz * (o.w * 0.495);
      const tx = Math.cos(a), tz = -Math.sin(a);
      const toEye = cam.eye[0] - fx + cam.eye[1] - (o.y + 9) + cam.eye[2] - fz;
      void toEye;
      const faceDot = nx * (cam.eye[0] - fx) + nz * (cam.eye[2] - fz);
      const c0 = camPoint(cam, [fx, o.y + 8.95, fz]);
      if (c0[2] < NEAR) continue;
      const s0 = screenOf(cam, c0);
      const rr = (0.94 * cam.f) / c0[2];
      if (faceDot > -0.15) {
        ctx.fillStyle = THEME.gold;
        ctx.beginPath(); ctx.arc(s0[0], s0[1], rr, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#fff7e2';
        ctx.beginPath(); ctx.arc(s0[0], s0[1], rr * 0.8, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = '#5d452f';
        ctx.lineWidth = Math.max(0.7, rr * 0.1);
        ctx.beginPath(); ctx.moveTo(s0[0], s0[1]); ctx.lineTo(s0[0] + rr * 0.3 * tx, s0[1] - rr * 0.28); ctx.stroke();
      }
      // Belfry opening.
      const bp0 = camPoint(cam, [o.x + nx * (o.w * 0.46) - tx * 0.85, shaftTop + 0.4, o.z + nz * (o.w * 0.46) - tz * 0.85]);
      const bp1 = camPoint(cam, [o.x + nx * (o.w * 0.46) + tx * 0.85, shaftTop + 0.4, o.z + nz * (o.w * 0.46) + tz * 0.85]);
      const bp2 = camPoint(cam, [o.x + nx * (o.w * 0.46) + tx * 0.85, shaftTop + 2.55, o.z + nz * (o.w * 0.46) + tz * 0.85]);
      const bp3 = camPoint(cam, [o.x + nx * (o.w * 0.46) - tx * 0.85, shaftTop + 2.55, o.z + nz * (o.w * 0.46) - tz * 0.85]);
      if (bp0[2] > NEAR && bp2[2] > NEAR && faceDot > 0) {
        const p = [bp0, bp1, bp2, bp3].map((c) => screenOf(cam, c));
        ctx.fillStyle = 'rgba(46,58,70,0.9)';
        ctx.beginPath(); ctx.moveTo(p[0][0], p[0][1]); for (let i = 1; i < 4; i += 1) ctx.lineTo(p[i][0], p[i][1]); ctx.closePath(); ctx.fill();
        fillCircle3(cam, o.x, shaftTop + 1.4, o.z, 0.62, THEME.gold);
      }
    }
    // Cornice, roof, finial.
    drawLathe(cam, o.x, o.z, [{ r: o.w * 0.86, y: shaftTop + 3.5 }, { r: o.w * 0.86, y: shaftTop + 3.86 }], 4, [o.trim], { rot: o.rot + Math.PI / 4, capTop: true, capTopColor: o.trim });
    drawLathe(cam, o.x, o.z, [
      { r: o.w * 0.95, y: shaftTop + 3.86 }, { r: o.w * 0.5, y: shaftTop + 5.4 }, { r: 0.05, y: shaftTop + 7.2 },
    ], 4, [o.roof, shade(o.roof, 1.05)], { rot: o.rot + Math.PI / 4 });
    fillCircle3(cam, o.x, shaftTop + 7.5, o.z, 0.26, THEME.gold);
  }

  function drawChurch2d(cam, o) {
    const c = Math.cos(o.rot), s = Math.sin(o.rot);
    const P = (lx, ly, lz) => [o.x + lx * c + lz * s, o.y + ly, o.z - lx * s + lz * c];
    const hw = o.width / 2, hd = o.length / 2, h = o.h;
    drawShadowQuad(cam, o.x, o.y, o.z, o.width * 0.62, o.length * 0.55, o.rot, h + 6);
    // Nave box.
    drawLathe(cam, o.x, o.z, [{ r: o.width * 0.62, y: o.y }, { r: o.width * 0.62, y: o.y + h }], 4, [o.wall], { rot: o.rot + Math.PI / 4 });
    // Nave roof: gable ridge along local z.
    const eA = P(-hw - 0.35, h, -hd - 0.25), eB = P(hw + 0.35, h, -hd - 0.25);
    const eC = P(hw + 0.35, h, hd + 0.25), eD = P(-hw - 0.35, h, hd + 0.25);
    const r0 = P(0, h + 2.1, -hd - 0.25), r1 = P(0, h + 2.1, hd + 0.25);
    poly3(cam, [eD, eC, r1], o.roof, 'rgba(70,32,18,0.2)', 0.7);
    poly3(cam, [eA, eB, r0], shade(o.roof, 0.86));
    poly3(cam, [eA, eD, r1, r0], sideShade(o.roof, [-c, 0.8, s], city.sunDir), 'rgba(70,32,18,0.22)', 0.7);
    poly3(cam, [eB, eC, r1, r0], sideShade(o.roof, [c, 0.8, -s], city.sunDir), 'rgba(70,32,18,0.22)', 0.7);
    // Side windows.
    for (const side of [-1, 1]) {
      for (let i = -1; i <= 1; i += 1) {
        const lz = i * o.length * 0.23;
        const q = P(side * (hw + 0.07), 1.9, lz - 0.3), q1 = P(side * (hw + 0.07), 3.7, lz + 0.3);
        const q2 = P(side * (hw + 0.07), 3.7, lz - 0.3), q3 = P(side * (hw + 0.07), 1.9, lz + 0.3);
        if ((cam.eye[0] - (o.x + side * hw * c)) * (side * c) + (cam.eye[2] - (o.z - side * hw * s)) * (-side * s) > 0) {
          poly3(cam, [q, q3, q1, q2], '#3f7fb6', 'rgba(30,45,60,0.4)', 0.6);
        }
      }
    }
    // Front portal and rose window.
    const frontN = [s, 0, c];
    const frontMid = P(0, 0, hd + 0.08);
    if (frontN[0] * (cam.eye[0] - frontMid[0]) + frontN[2] * (cam.eye[2] - frontMid[2]) > -0.3) {
      const d0 = P(-0.7, 0.2, hd + 0.08), d1 = P(0.7, 0.2, hd + 0.08), d2 = P(0.6, 2.5, hd + 0.08), d3 = P(-0.6, 2.5, hd + 0.08);
      poly3(cam, [d0, d1, d2, d3], THEME.woodDark, THEME.stoneLight, 1.2);
      fillCircle3(cam, P(0, h - 0.1, hd + 0.1)[0], P(0, h - 0.1, hd + 0.1)[1], P(0, h - 0.1, hd + 0.1)[2], 1.2, THEME.gold);
      fillCircle3(cam, P(0, h - 0.1, hd + 0.12)[0], P(0, h - 0.1, hd + 0.12)[1], P(0, h - 0.1, hd + 0.12)[2], 0.95, '#3a86c8');
    }
    // Crossing dome.
    const cp = boxPoint(o.x, o.z, o.rot, 0, 0, -o.length * 0.08);
    const base = o.y + h + 1.15;
    const dr = o.domeRadius;
    drawLathe(cam, cp[0], cp[2], [
      { r: dr + 0.18, y: o.y + h - 0.1 }, { r: dr, y: o.y + h + 0.2 }, { r: dr, y: base + o.domeDrum - 0.25 },
    ], 14, [o.wall]);
    drawLathe(cam, cp[0], cp[2], [
      { r: dr * 1.08, y: base + o.domeDrum - 0.2 }, { r: dr * 1.08, y: base + o.domeDrum + 0.05 },
    ], 14, [o.trim], { capTop: true, capTopColor: o.trim });
    const prof = [];
    for (let i = 0; i <= 6; i += 1) {
      const lat = (i / 6) * Math.PI / 2;
      prof.push({ r: Math.max(0.04, Math.cos(lat) * dr), y: base + o.domeDrum + 0.08 + Math.sin(lat) * dr * 1.12 });
    }
    drawLathe(cam, cp[0], cp[2], prof, 16, (ring, k) => (k % 2 === 0 ? o.dome : shade(o.dome, 0.91)));
    fillCircle3(cam, cp[0], base + o.domeDrum + dr * 1.26 + 0.5, cp[2], 0.34, THEME.gold);
  }

  function drawLighthouse2d(cam, o) {
    const { x, y, z, baseR, topR, h } = o;
    drawShadowQuad(cam, x, y, z, baseR * 1.4, baseR * 1.4, o.rot, h + 4);
    drawLathe(cam, x, z, [{ r: baseR + 0.7, y: y - 0.05 }, { r: baseR + 0.5, y: y + 0.45 }], 14, [THEME.stoneWarm], { capTop: true, capTopColor: THEME.stone });
    const bands = [
      { a: 0.45, b: 3.5, c: o.wall }, { a: 3.5, b: 5.0, c: o.stripe },
      { a: 5.0, b: 8.2, c: o.wall }, { a: 8.2, b: 9.6, c: o.stripe },
    ];
    for (const band of bands) {
      const ra = baseR + (topR - baseR) * (band.a / h);
      const rb = baseR + (topR - baseR) * (band.b / h);
      drawLathe(cam, x, z, [{ r: ra, y: y + band.a }, { r: rb, y: y + band.b }], 14, [band.c]);
    }
    const galY = y + 9.65;
    drawLathe(cam, x, z, [{ r: topR + 0.2, y: galY - 0.22 }, { r: topR + 0.8, y: galY - 0.1 }, { r: topR + 0.8, y: galY + 0.08 }], 14, [o.cap], { capTop: true, capTopColor: o.cap });
    // Gallery rail.
    for (let i = 0; i < 12; i += 1) {
      const a = (i / 12) * Math.PI * 2;
      const px = x + Math.sin(a) * (topR + 0.72), pz = z + Math.cos(a) * (topR + 0.72);
      line3(cam, [px, galY + 0.08, pz], [px, galY + 0.82, pz], THEME.woodDark, 1.2);
    }
    drawLathe(cam, x, z, [{ r: topR + 0.76, y: galY + 0.82 }, { r: topR + 0.76, y: galY + 0.95 }], 14, [THEME.woodDark]);
    // Lantern room with warm glow.
    const glow = camPoint(cam, [x, galY + 1.0, z]);
    if (glow[2] > NEAR) {
      const s = screenOf(cam, glow);
      const gr = Math.max(6, (5.2 * cam.f) / glow[2]);
      const g = ctx.createRadialGradient(s[0], s[1], 0, s[0], s[1], gr);
      g.addColorStop(0, 'rgba(255,226,150,0.75)');
      g.addColorStop(0.35, 'rgba(255,205,110,0.28)');
      g.addColorStop(1, 'rgba(255,205,110,0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(s[0], s[1], gr, 0, Math.PI * 2); ctx.fill();
    }
    drawLathe(cam, x, z, [{ r: 1.14, y: galY + 0.1 }, { r: 1.14, y: galY + 1.85 }, { r: 0.96, y: galY + 1.98 }], 12, ['#ffe9a8'], { capTop: true, capTopColor: '#fff6d6' });
    drawLathe(cam, x, z, [{ r: 1.38, y: galY + 1.98 }, { r: 0.55, y: galY + 2.7 }, { r: 0.04, y: galY + 3.35 }], 12, [o.cap, shade(o.cap, 1.06)]);
    fillCircle3(cam, x, galY + 3.75, z, 0.22, THEME.gold);
    // Keeper's cottage beside the tower.
    const cp = polar(o.rot + Math.PI / 2, 3.6);
    const cottage = {
      kind: 'villa', style: 'house', x: x + cp[0], z: z + cp[2], y: y + 0.02, rot: o.rot, angle: o.angle + 1,
      w: 4.3, d: 3.2, h: 2.5, floors: 1, floorH: 1.5, roofType: 'gable', roofH: 1.2, flat: false,
      wall: o.wall, wallShade: mixHex(o.wall, '#d2aa80', 0.2), roof: THEME.roofs[2], shutter: THEME.shutters[1],
      trim: THEME.doors[1], awning: null, chimney: true, flowers: true,
    };
    drawVilla(cam, cottage, 0);
  }

  function drawPavilion2d(cam, o) {
    const c = Math.cos(o.rot), s = Math.sin(o.rot);
    const P = (lx, ly, lz) => [o.x + lx * c + lz * s, o.y + ly, o.z - lx * s + lz * c];
    const sz = o.size;
    drawShadowQuad(cam, o.x, o.y, o.z, sz * 0.7, sz * 0.7, o.rot, o.h + 1.5);
    poly3(cam, [P(-sz * 0.68, 0.02, -sz * 0.68), P(sz * 0.68, 0.02, -sz * 0.68), P(sz * 0.68, 0.02, sz * 0.68), P(-sz * 0.68, 0.02, sz * 0.68)], THEME.stoneWarm);
    for (const [sx, szz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      const a = P(sx * sz * 0.42, 0, szz * sz * 0.42);
      const b = P(sx * sz * 0.42, o.h, szz * sz * 0.42);
      line3(cam, a, b, THEME.stoneLight, Math.max(2, (cam.f / Math.max(1, depthOf(cam, a))) * 0.38));
      line3(cam, a, b, THEME.stoneWarm, Math.max(1, (cam.f / Math.max(1, depthOf(cam, a))) * 0.16));
    }
    // Table and baskets.
    poly3(cam, [P(-sz * 0.3, 0.84, -0.45), P(sz * 0.3, 0.84, -0.45), P(sz * 0.3, 0.84, 0.45), P(-sz * 0.3, 0.84, 0.45)], THEME.wood, 'rgba(60,35,20,0.25)', 0.8);
    for (let i = 0; i < 4; i += 1) {
      const p = P(-sz * 0.25 + i * sz * 0.17, 1.06, 0);
      fillCircle3(cam, p[0], p[1], p[2], 0.2, [THEME.lemon, '#ff8b5a', '#ff5fa2', '#8fcb58'][i]);
    }
    // Entablature and pavilion roof.
    drawLathe(cam, o.x, o.z, [{ r: sz * 0.72, y: o.y + o.h - 0.1 }, { r: sz * 0.72, y: o.y + o.h + 0.2 }], 4, [o.wall], { rot: o.rot + Math.PI / 4 });
    drawLathe(cam, o.x, o.z, [
      { r: sz * 0.95, y: o.y + o.h + 0.2 }, { r: sz * 0.42, y: o.y + o.h + 1.05 }, { r: 0.05, y: o.y + o.h + 1.7 },
    ], 4, [o.roof, shade(o.roof, 1.08)], { rot: o.rot + Math.PI / 4 });
  }

  function drawCypress2d(cam, o) {
    const prof = [
      { r: 0.24, y: o.y, c: THEME.palmTrunk }, { r: 0.24, y: o.y + o.height * 0.2, c: THEME.palmTrunk },
      { r: o.size * 1.05, y: o.y + o.height * 0.18, c: o.color },
      { r: o.size * 0.86, y: o.y + o.height * 0.46, c: o.color },
      { r: o.size * 0.64, y: o.y + o.height * 0.68, c: shade(o.color, 1.08) },
      { r: o.size * 0.36, y: o.y + o.height * 0.86, c: shade(o.color, 1.15) },
      { r: 0.04, y: o.y + o.height, c: shade(o.color, 1.15) },
    ];
    drawLathe(cam, o.x, o.z, prof.map((p) => ({ r: p.r, y: p.y })), 8, (i) => prof[i + 1].c);
  }

  function drawPalm2d(cam, o, time) {
    const ldx = Math.sin(o.leanDir), ldz = Math.cos(o.leanDir);
    const top = [o.x + ldx * o.lean, o.y + o.height, o.z + ldz * o.lean];
    let prev = [o.x, o.y, o.z];
    for (let i = 1; i <= 5; i += 1) {
      const t = i / 5;
      const p = [o.x + ldx * o.lean * Math.pow(t, 1.75), o.y + o.height * t, o.z + ldz * o.lean * Math.pow(t, 1.75)];
      const d = depthOf(cam, p);
      if (d > NEAR) {
        line3(cam, prev, p, THEME.palmTrunk, (cam.f / d) * 0.34);
        line3(cam, prev, p, shade(THEME.palmTrunk, 0.82), (cam.f / d) * 0.13);
      }
      prev = p;
    }
    // Fronds as curved ribbons around the crown.
    for (let f = 0; f < o.fronds; f += 1) {
      const a = (f / o.fronds) * Math.PI * 2 + 0.35 + o.phase * 0.2;
      const dx = Math.sin(a), dz = Math.cos(a);
      const sx = Math.cos(a), sz = -Math.sin(a);
      const len = o.size * 1.75;
      const ptsA = [];
      const ptsB = [];
      for (let s = 0; s <= 3; s += 1) {
        const t = s / 3;
        const dist = len * t;
        const lift = 0.55 * Math.sin(t * Math.PI * 0.72) - 0.95 * t * t;
        const cx = top[0] + dx * dist;
        const cy = top[1] + 0.15 + lift * o.size * 0.6;
        const cz = top[2] + dz * dist;
        const hw = o.size * 0.28 * Math.sin(Math.PI * (0.14 + 0.8 * t)) * (1 - 0.45 * t);
        ptsA.push([cx - sx * hw, cy - 0.04 * t, cz - sz * hw]);
        ptsB.push([cx + sx * hw, cy - 0.04 * t, cz + sz * hw]);
      }
      const wind = Math.sin(time * 1.8 + o.phase + f) * 0.06;
      for (const p of ptsA) { p[0] += wind; p[2] += wind * 0.6; }
      for (const p of ptsB) { p[0] += wind; p[2] += wind * 0.6; }
      const polyPts = [...ptsA, ...ptsB.reverse()];
      poly3(cam, polyPts, sideShade(f % 2 === 0 ? o.color : shade(o.color, 0.86), [0.1, 1, 0.2], city.sunDir), 'rgba(18,56,34,0.3)', 0.6);
    }
  }

  function drawCanopyTree2d(cam, o) {
    const top = [o.x, o.y + o.height, o.z];
    line3(cam, [o.x, o.y, o.z], top, o.trunk, Math.max(2, (cam.f / Math.max(1, depthOf(cam, top))) * 0.32));
    const count = o.blobs || 3;
    for (let i = 0; i < count; i += 1) {
      const a = (i / count) * Math.PI * 2 + o.phase;
      const off = i === 0 ? 0 : o.size * 0.4;
      const bx = o.x + Math.sin(a) * off, bz = o.z + Math.cos(a) * off;
      const by = o.y + o.height + o.size * (i === 0 ? 0.46 : 0.28);
      const rr = o.size * (i === 0 ? 0.86 : 0.62);
      const prof = [];
      for (let j = 0; j <= 4; j += 1) {
        const lat = -Math.PI / 2 + (j / 4) * Math.PI;
        prof.push({ r: Math.max(0.03, Math.cos(lat) * rr), y: by + Math.sin(lat) * rr * 0.86 });
      }
      drawLathe(cam, bx, bz, prof, 7, i % 2 === 0 ? o.color : shade(o.color, 0.92), { forceAll: true });
    }
  }

  function drawBridge2d(cam, bridge) {
    const a = bridge.angle;
    const sinA = Math.sin(a), cosA = Math.cos(a);
    const mid = bridge.midRadius;
    const P = (u, y, v) => [sinA * (mid + u) + cosA * v, y, cosA * (mid + u) - sinA * v];
    const half = bridge.span / 2;
    const canal = CANALS[bridge.canal];
    const archHalf = (canal.r1 - canal.r0) / 2 + 0.55;
    const archRise = bridge.rise + 0.34;
    const baseArch = 0.2;
    const deckY = (u) => {
      const t = (u + half) / bridge.span;
      const base = bridge.yIn + (bridge.yOut - bridge.yIn) * t;
      const hump = Math.cos(clamp(u / half, -1, 1) * Math.PI / 2);
      return base + bridge.rise * Math.pow(hump, 1.15);
    };
    const archY = (u) => {
      if (Math.abs(u) >= archHalf) return -0.3;
      return baseArch + archRise * Math.sqrt(Math.max(0, 1 - (u * u) / (archHalf * archHalf)));
    };
    // Draw both spandrel walls, far side first.
    const sides = [1, -1].sort((s1, s2) => {
      const p1 = P(0, 1, s1 * bridge.width * 0.5);
      const p2 = P(0, 1, s2 * bridge.width * 0.5);
      return depthOf(cam, p2) - depthOf(cam, p1);
    });
    for (const side of sides) {
      const v = side * bridge.width * 0.5;
      const topPts = [];
      const botPts = [];
      const steps = 10;
      for (let i = 0; i <= steps; i += 1) {
        const u = -half + (i / steps) * bridge.span;
        topPts.push(P(u, deckY(u), v));
        botPts.push(P(u, Math.max(archY(u), -0.35), v));
      }
      // Deck + spandrel silhouette.
      const silhouette = [...topPts, ...botPts.reverse()];
      const color = side === 1 ? bridge.stone : shade(bridge.stone, 0.86);
      poly3(cam, silhouette, color, 'rgba(70,45,25,0.25)', 0.8);
      // Arch opening (semi-ellipse) painted in canal water tones.
      const opening = [];
      for (let i = 0; i <= 8; i += 1) {
        const u = -archHalf + (i / 8) * archHalf * 2;
        opening.push(P(u, baseArch + archRise * Math.sqrt(Math.max(0, 1 - (u * u) / (archHalf * archHalf))), v));
      }
      opening.push(P(archHalf, 0.02, v), P(-archHalf, 0.02, v));
      poly3(cam, opening, WATERSHADE, null, 0, 0.96);
      // Voussoir trim line around the arch.
      const trim = [];
      for (let i = 0; i <= 8; i += 1) {
        const u = -archHalf + (i / 8) * archHalf * 2;
        trim.push(P(u, Math.min(baseArch + archRise * Math.sqrt(Math.max(0, 1 - (u * u) / (archHalf * archHalf))) + 0.24, deckY(u) - 0.03), v));
      }
      for (let i = 0; i < trim.length - 1; i += 1) line3(cam, trim[i], trim[i + 1], bridge.trim, 1.6);
      // Parapet top.
      for (let i = 0; i < topPts.length - 1; i += 1) line3(cam, topPts[i], topPts[i + 1], bridge.stone, Math.max(1.5, (cam.f / Math.max(1, depthOf(cam, topPts[i]))) * 0.36));
      // End posts (a small cap, not a bulbous sphere).
      for (const u of [-half, half]) {
        const p = P(u, deckY(u) + 0.34, v);
        fillCircle3(cam, p[0], p[1], p[2], 0.3, THEME.stoneLight);
      }
    }
  }

  function drawStairs2d(cam, stair) {
    const { x, z, yTop, dir, width, steps, run, rise, color } = stair;
    const perp = [dir[1], -dir[0]];
    for (let i = 0; i < steps; i += 1) {
      const along = (i + 0.5) * run;
      const top = yTop - (i + 1) * rise;
      const cx = x + dir[0] * along;
      const cz = z + dir[1] * along;
      const c = i % 2 === 0 ? color : mixHex(color, THEME.stoneLight, 0.45);
      const hw = width / 2;
      const p0 = [cx - perp[0] * hw - dir[0] * run * 0.5, top, cz - perp[1] * hw - dir[1] * run * 0.5];
      const p1 = [cx + perp[0] * hw - dir[0] * run * 0.5, top, cz + perp[1] * hw - dir[1] * run * 0.5];
      const p2 = [cx + perp[0] * hw + dir[0] * run * 0.5, top, cz + perp[1] * hw + dir[1] * run * 0.5];
      const p3 = [cx - perp[0] * hw + dir[0] * run * 0.5, top, cz - perp[1] * hw + dir[1] * run * 0.5];
      poly3(cam, [p0, p1, p2, p3], shade(c, 1.02), 'rgba(60,40,25,0.2)', 0.6);
      const b = (p, h) => [p[0], p[1] - h, p[2]];
      poly3(cam, [p3, p2, b(p2, rise + 0.25), b(p3, rise + 0.25)], shade(c, 0.76));
      poly3(cam, [p0, p1, b(p1, rise + 0.25), b(p0, rise + 0.25)], shade(c, 0.82));
    }
  }

  function drawDock2d(cam, dock) {
    const rot = Math.atan2(dock.dir[0], dock.dir[1]);
    const perp = [dock.dir[1], -dock.dir[0]];
    const hw = dock.width / 2;
    const P = (along, side, y) => [
      dock.x + dock.dir[0] * along + perp[0] * side,
      y,
      dock.z + dock.dir[1] * along + perp[1] * side,
    ];
    if (dock.kind === 'stone') {
      const top = [P(-0.4, -hw, dock.y), P(dock.length, -hw, dock.y - 0.08), P(dock.length, hw, dock.y - 0.08), P(-0.4, hw, dock.y)];
      poly3(cam, top, THEME.stoneLight, THEME.stoneWarm, 1.2);
      const side = depthOf(cam, P(dock.length * 0.5, hw, dock.y)) < depthOf(cam, P(dock.length * 0.5, -hw, dock.y)) ? hw : -hw;
      poly3(cam, [P(-0.4, side, dock.y), P(dock.length, side, dock.y - 0.08), P(dock.length, side, 0.1), P(-0.4, side, 0.1)], THEME.stoneWarm, 'rgba(70,45,25,0.2)', 0.7);
      for (const a of [1.2, dock.length - 1.2]) {
        for (const s of [-1, 1]) {
          const p = P(a, s * (hw - 0.34), dock.y);
          line3(cam, p, [p[0], p[1] + 0.62, p[2]], THEME.bronze, 2.4);
        }
      }
      return;
    }
    const depthOrder = [P(dock.length * 0.5, hw, dock.y), P(dock.length * 0.5, -hw, dock.y)];
    const nearSide = depthOf(cam, depthOrder[0]) < depthOf(cam, depthOrder[1]) ? hw : -hw;
    // Support posts below.
    for (const along of [0.5, dock.length * 0.35, dock.length * 0.65, dock.length - 0.25]) {
      for (const s of [-1, 1]) {
        const p = P(along, s * (hw - 0.08), dock.y);
        line3(cam, [p[0], -0.7, p[2]], [p[0], p[1] + 0.42, p[2]], THEME.woodDark, 2.2);
      }
    }
    // Side face and plank deck.
    poly3(cam, [P(0, nearSide, dock.y), P(dock.length, nearSide, dock.y), P(dock.length, nearSide, dock.y - 0.16), P(0, nearSide, dock.y - 0.16)], THEME.woodDark);
    const planks = Math.max(7, Math.round(dock.length / 0.58));
    for (let i = 0; i < planks; i += 1) {
      const a0 = (i / planks) * dock.length;
      const a1 = ((i + 0.92) / planks) * dock.length;
      const col = THEME.planks[i % THEME.planks.length];
      poly3(cam, [P(a0, -hw, dock.y), P(a1, -hw, dock.y), P(a1, hw, dock.y), P(a0, hw, dock.y)], col, 'rgba(55,32,16,0.22)', 0.5);
    }
  }

  function drawBoat2d(cam, boat, time) {
    const s = boatStateAt(boat, time);
    const cyaw = Math.cos(s.yaw), syaw = Math.sin(s.yaw);
    const P = (lx, ly, lz) => [s.x + lx * cyaw + lz * syaw, s.y + ly, s.z - lx * syaw + lz * cyaw];
    const L = boat.length;
    const B = (0.9 + L * 0.12) * 1.3;
    // Wake rings for moving boats.
    if (!boat.moored) {
      for (let i = 1; i <= 2; i += 1) {
        const off = -L * (0.55 + i * 0.3);
        const w1 = P(-B * 0.6 * i, 0.05, off);
        const w2 = P(B * 0.6 * i, 0.05, off + 0.5 * i);
        const c1 = camPoint(cam, P(0, 0.04, off));
        const c2 = camPoint(cam, P(0, 0.04, off - 1.8));
        if (c1[2] > NEAR && c2[2] > NEAR) {
          const a = screenOf(cam, c1);
          const b = screenOf(cam, c2);
          const lw = Math.max(1, ((cam.f / c1[2]) * 0.5 * i));
          ctx.strokeStyle = `rgba(235,255,248,${0.42 / i})`;
          ctx.lineWidth = lw;
          ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke();
        }
        void w1; void w2;
      }
    }
    // Hull sides (two bands on each side) and deck.
    const stations = [
      { z: -0.5 * L, w: 0.56 * B, y: 0.24 }, { z: -0.3 * L, w: 0.92 * B, y: 0.28 },
      { z: 0.08 * L, w: 1.0 * B, y: 0.3 }, { z: 0.38 * L, w: 0.68 * B, y: 0.3 }, { z: 0.56 * L, w: 0.05 * B, y: 0.36 },
    ];
    for (let i = 0; i < stations.length - 1; i += 1) {
      const a = stations[i], b = stations[i + 1];
      for (const side of [-1, 1]) {
        const yb = -0.28;
        const p0 = P(side * a.w * 0.9, yb, a.z), p1 = P(side * b.w * 0.9, yb, b.z);
        const p2 = P(side * b.w, a.y, b.z), p3 = P(side * a.w, a.y, a.z);
        const p4 = P(side * b.w, 0.12, b.z), p5 = P(side * a.w, 0.12, a.z);
        poly3(cam, [p0, p1, p4, p5], shade(boat.hull, 0.8), 'rgba(20,25,35,0.2)', 0.6);
        poly3(cam, [p5, p4, p2, p3], boat.stripe);
      }
    }
    const deck = stations.flatMap((st) => [P(-st.w * 0.9, st.y, st.z), P(st.w * 0.9, st.y, st.z)]);
    poly3(cam, [...stations.map((st) => P(-st.w * 0.9, st.y, st.z)), ...stations.slice().reverse().map((st) => P(st.w * 0.9, st.y, st.z))], THEME.wood, 'rgba(60,35,20,0.25)', 0.7);
    void deck;
    // Benches.
    for (const z of [-L * 0.18, L * 0.14]) {
      line3(cam, P(-B * 0.72, 0.32, z), P(B * 0.72, 0.32, z), boat.accent, 2.4);
    }
    if (boat.kind === 'sail') {
      const mastH = 5.2 + L * 0.14;
      line3(cam, P(0, 0.25, L * 0.06), P(0, mastH, L * 0.04), THEME.wood, 2.8);
      const sailPts = [P(0.05, mastH - 0.7, L * 0.1), P(0.3, 2.25, L * 0.24), P(-0.25, 2.2, -L * 0.3), P(0.05, mastH - 1.1, -L * 0.34)];
      poly3(cam, sailPts, boat.sail || '#fff5df', 'rgba(120,85,50,0.35)', 0.8);
      poly3(cam, [P(0.1, mastH - 0.85, -L * 0.2), P(0.26, 2.5, L * 0.05), P(-0.12, 2.45, -L * 0.26), P(0.1, mastH - 1.0, -L * 0.28)], boat.accent);
      poly3(cam, [P(0, mastH, L * 0.04), P(0.95, mastH - 0.18, -L * 0.02), P(0, mastH - 0.3, L * 0.04)], boat.accent);
    } else if (boat.kind === 'gozzo') {
      for (const [px, pz] of [[-B * 0.72, -L * 0.26], [B * 0.72, -L * 0.26], [-B * 0.72, L * 0.12], [B * 0.72, L * 0.12]]) {
        line3(cam, P(px, 0.28, pz), P(px, 1.5, pz), THEME.woodDark, 1.8);
      }
      for (let sIdx = 0; sIdx < 4; sIdx += 1) {
        const x0 = -B * 0.95 + (sIdx / 4) * B * 1.9;
        const x1 = -B * 0.95 + ((sIdx + 1) / 4) * B * 1.9;
        poly3(cam, [P(x0, 1.55, L * 0.18), P(x0, 1.55, -L * 0.32), P(x1, 1.55, -L * 0.32), P(x1, 1.55, L * 0.18)], sIdx % 2 === 0 ? (boat.canopy || '#fff1d8') : boat.accent);
      }
    } else {
      line3(cam, P(-B * 0.9, 0.43, -L * 0.05), P(-B * 1.75, 0.3, L * 0.42), THEME.wood, 1.8);
      line3(cam, P(B * 0.9, 0.43, -L * 0.05), P(B * 1.75, 0.3, L * 0.42), THEME.wood, 1.8);
    }
  }

  function drawCrystalLotus2d(cam, time) {
    const C = CRYSTAL;
    const F = FOUNTAIN;
    // Podium tiers.
    let tierY = BANDS[0].y;
    PODIUM.forEach((tier, i) => {
      tierY += tier.h;
      drawLathe(cam, 0, 0, [{ r: tier.r, y: tierY - tier.h }, { r: tier.r, y: tierY }], 36, [i === 1 ? THEME.stoneLight : THEME.stoneLight], {
        capTop: true, capTopColor: i % 2 === 0 ? THEME.stone : THEME.stoneLight,
      });
      // Mosaic inlay ring.
      const ringPts = circlePoints(0, tierY + 0.02, 0, tier.r - 0.5, 36);
      const ringPts2 = circlePoints(0, tierY + 0.02, 0, tier.r - 0.66, 36);
      for (let k = 0; k < 36; k += 1) {
        const k1 = (k + 1) % 36;
        poly3(cam, [ringPts[k], ringPts[k1], ringPts2[k1], ringPts2[k]], i === 1 ? THEME.gold : '#1c6fb8', null, 0, 0.92);
      }
    });
    // Basin outer wall.
    drawLathe(cam, 0, 0, [
      { r: F.basinOuter, y: F.basinY }, { r: F.basinOuter, y: F.rimTop }, { r: F.basinInner, y: F.rimTop },
    ], 36, [THEME.stone, THEME.stoneLight], { capTop: true, capTopColor: THEME.stoneLight });
    // Basin water disk.
    const waterPts = circlePoints(0, F.waterY, 0, F.waterR - 0.05, 30);
    const wCenter = camPoint(cam, [0, F.waterY, 0]);
    if (wCenter[2] > NEAR) {
      const s = screenOf(cam, wCenter);
      const grad = ctx.createRadialGradient(s[0], s[1], 0, s[0], s[1], (6.4 * cam.f) / wCenter[2]);
      grad.addColorStop(0, '#7cebe0');
      grad.addColorStop(0.55, '#2dc9c8');
      grad.addColorStop(1, '#1a9fb9');
      const wc = [0, F.waterY, 0];
      for (let k = 0; k < waterPts.length; k += 1) {
        poly3(cam, [wc, waterPts[k], waterPts[(k + 1) % waterPts.length]], grad);
      }
      // Ripples and fountain arcs.
      for (let r = 1; r <= 3; r += 1) {
        const ring = circlePoints(0, F.waterY + 0.02, 0, 1.3 + r * 1.35 + Math.sin(time * 1.3 + r) * 0.12, 22);
        const clipped = clipNear(ring.map((p) => camPoint(cam, p)));
        if (clipped.length > 2) {
          ctx.strokeStyle = `rgba(235,255,252,${0.4 - r * 0.08})`;
          ctx.lineWidth = 1;
          ctx.beginPath();
          clipped.forEach((c, i) => { const sc = screenOf(cam, c); if (i === 0) ctx.moveTo(sc[0], sc[1]); else ctx.lineTo(sc[0], sc[1]); });
          ctx.closePath(); ctx.stroke();
        }
      }
    }
    // Pedestal.
    drawLathe(cam, 0, 0, [
      { r: F.pedestalR + 0.3, y: F.waterY - 0.08 }, { r: F.pedestalR, y: F.waterY + 0.14 }, { r: F.pedestalR * 0.82, y: F.pedestalTop - 0.3 },
      { r: F.pedestalR + 0.55, y: F.pedestalTop - 0.2 }, { r: F.pedestalR + 0.55, y: F.pedestalTop },
    ], 18, [THEME.stoneLight], { capTop: true, capTopColor: THEME.stoneLight });
    // Fountain droplets.
    for (let i = 0; i < 8; i += 1) {
      const a = (i / 8) * Math.PI * 2 + 0.2;
      for (let j = 0; j < 3; j += 1) {
        const cyc = (time * 0.85 + j * 0.33 + i * 0.13) % 1;
        const rr = (0.5 + (i % 3) * 1.2) * cyc + 0.6;
        const hgt = 4 * (1.2 + (i % 2) * 0.5) * cyc * (1 - cyc);
        fillCircle3(cam, Math.cos(a) * rr, F.waterY + hgt, Math.sin(a) * rr, 0.045 + (1 - cyc) * 0.035, '#f0fffc', 0.8);
      }
    }
    // Crystal glow.
    const gCenter = camPoint(cam, [0, 9.4, 0]);
    if (gCenter[2] > NEAR) {
      const s = screenOf(cam, gCenter);
      const gr = Math.max(18, (15 * cam.f) / gCenter[2]);
      const g = ctx.createRadialGradient(s[0], s[1], 0, s[0], s[1], gr);
      g.addColorStop(0, 'rgba(185,246,255,0.5)');
      g.addColorStop(0.45, 'rgba(120,226,250,0.2)');
      g.addColorStop(1, 'rgba(120,226,250,0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(s[0], s[1], gr, 0, Math.PI * 2); ctx.fill();
    }
    // Lotus petals, back layer first.
    const petals = [];
    for (let layer = 0; layer < 2; layer += 1) {
      const count = C.petals;
      const off = C.petalOffset + (layer === 1 ? Math.PI / C.petals : 0);
      const tipR = layer === 0 ? 7.9 : 6.2;
      const tipY = layer === 0 ? C.baseY + 5.0 : C.baseY + 3.55;
      const baseR = layer === 0 ? 2.0 : 1.9;
      const width = layer === 0 ? 1.5 : 1.15;
      const colorA = layer === 0 ? '#c7f7ff' : '#f0feff';
      for (let p = 0; p < count; p += 1) {
        const a = (p / count) * Math.PI * 2 + off + time * 0.05;
        const dx = Math.sin(a), dz = Math.cos(a);
        const px = Math.cos(a), pz = -Math.sin(a);
        const rows = [0, 0.35, 0.7, 1];
        const left = [], right = [];
        rows.forEach((t, i) => {
          const rr = baseR + (tipR - baseR) * t;
          const yy = C.baseY + 0.12 + (tipY - C.baseY - 0.12) * Math.pow(t, 1.7) + 0.35 * Math.sin(t * Math.PI * 0.7);
          const w = width * [0.22, 0.76, 0.55, 0.02][i];
          left.push([dx * rr - px * w, yy, dz * rr - pz * w]);
          right.push([dx * rr + px * w, yy, dz * rr + pz * w]);
        });
        const pts = [...left, ...right.reverse()];
        petals.push({ z: depthOf(cam, [dx * 5, C.baseY + 2, dz * 5]), pts, color: colorA, inner: layer === 1 });
      }
    }
    petals.sort((a, b) => b.z - a.z);
    for (const petal of petals) {
      poly3(cam, petal.pts, petal.color, 'rgba(70,160,200,0.25)', 0.7);
      poly3(cam, [petal.pts[0], petal.pts[6], petal.pts[2], petal.pts[1]], petal.inner ? '#ffffff' : '#e6fcff', null, 0, 0.55);
    }
    // Crystal spire as a six-sided double-tipped lathe.
    const rot = time * 0.24;
    drawLathe(cam, 0, 0, [
      { r: 0.55, y: C.baseY - 0.25 }, { r: 0.95, y: C.baseY + 0.15 }, { r: C.lowerRadius, y: C.lowerY },
      { r: C.radius, y: C.waistY }, { r: 0.05, y: C.topY },
    ], 6, (ring, k) => {
      const base = ['#57c8ef', '#7ddcf8', '#b5f1ff', '#8fe6fb', '#d4fbff'][Math.min(ring, 4)];
      return k % 2 === 0 ? base : shade(base, 0.86);
    }, { rot, forceAll: false });
    // Tiny sparkles around the spire.
    for (let i = 0; i < 10; i += 1) {
      const a = time * (0.3 + i * 0.03) + i * 1.9;
      const rad = 4.7 + 1.6 * Math.sin(time * 0.5 + i);
      const py = C.baseY + 4 + (i / 10) * 16 + Math.sin(time * 0.9 + i * 2) * 1.1;
      fillCircle3(cam, Math.cos(a) * rad, py, Math.sin(a) * rad, 0.16 + 0.07 * Math.sin(time * 3 + i), '#f2feff', 0.85);
    }
  }

  function drawFlag2d(cam, flag, index, time) {
    const { x, y, z, height, color, accent, dir } = flag;
    line3(cam, [x, y, z], [x, y + height, z], THEME.stoneLight, 2.6);
    fillCircle3(cam, x, y + height + 0.1, z, 0.18, THEME.gold);
    const fx = Math.sin(dir), fz = Math.cos(dir);
    const top = y + height - 0.14, bottom = top - 0.86, len = 1.9;
    for (let s = 0; s < 4; s += 1) {
      const t0 = s / 4, t1 = (s + 1) / 4;
      const w0 = Math.sin(time * 2.4 + index + t0 * 4.0) * 0.25 * t0;
      const w1 = Math.sin(time * 2.4 + index + t1 * 4.0) * 0.25 * t1;
      const nx = -fz, nz = fx;
      const P0 = [x + fx * len * t0 + nx * w0, top, z + fz * len * t0 + nz * w0];
      const P1 = [x + fx * len * t0 + nx * w0, bottom, z + fz * len * t0 + nz * w0];
      const P2 = [x + fx * len * t1 + nx * w1, bottom, z + fz * len * t1 + nz * w1];
      const P3 = [x + fx * len * t1 + nx * w1, top, z + fz * len * t1 + nz * w1];
      poly3(cam, [P0, P1, P2, P3], s === 1 ? accent : color, null, 0, 0.97);
    }
  }

  function drawBunting2d(cam, line, lineIndex, time) {
    const segs = 10;
    const rope = (u) => [
      line.a[0] + (line.b[0] - line.a[0]) * u,
      line.a[1] + (line.b[1] - line.a[1]) * u - line.sag * 4 * u * (1 - u),
      line.a[2] + (line.b[2] - line.a[2]) * u,
    ];
    for (let i = 0; i < segs; i += 1) line3(cam, rope(i / segs), rope((i + 1) / segs), THEME.rope, 1.1);
    const dx = line.b[0] - line.a[0], dz = line.b[2] - line.a[2];
    const len = Math.hypot(dx, dz) || 1;
    const tx = dx / len, tz = dz / len;
    for (let i = 0; i < line.flags; i += 1) {
      const u = (i + 0.5) / line.flags;
      const c = rope(u);
      const hw = Math.min(0.23, (len / line.flags) * 0.38);
      const drop = 0.48 + (i % 3) * 0.06;
      const sway = Math.sin(time * 3.0 + i * 0.8 + lineIndex) * 0.16;
      const col = line.colors[(i + lineIndex) % line.colors.length];
      poly3(cam, [
        [c[0] - tx * hw, c[1] - 0.01, c[2] - tz * hw], [c[0] + tx * hw, c[1] - 0.01, c[2] + tz * hw],
        [c[0] + sway, c[1] - drop, c[2] + sway * 0.6],
      ], col);
    }
  }

  function drawLaundry2d(cam, line, lineIndex, time) {
    const rope = (u) => [
      line.a[0] + (line.b[0] - line.a[0]) * u,
      line.a[1] + (line.b[1] - line.a[1]) * u - line.sag * 4 * u * (1 - u),
      line.a[2] + (line.b[2] - line.a[2]) * u,
    ];
    for (let i = 0; i < 10; i += 1) line3(cam, rope(i / 10), rope((i + 1) / 10), THEME.rope, 1.1);
    const dx = line.b[0] - line.a[0], dz = line.b[2] - line.a[2];
    const len = Math.hypot(dx, dz) || 1;
    const tx = dx / len, tz = dz / len;
    line.cloths.forEach((cloth, i) => {
      const c = rope(cloth.u);
      const hw = cloth.width / 2;
      const wind = Math.sin(time * 2.6 + cloth.phase + i) * 0.11;
      const p0 = [c[0] - tx * hw, c[1] - 0.02, c[2] - tz * hw];
      const p1 = [c[0] + tx * hw, c[1] - 0.02, c[2] + tz * hw];
      const p2 = [p1[0] + wind, p1[1] - cloth.length * 0.94, p1[2] + wind * 0.5];
      const p3 = [p0[0] + wind * 0.8, p0[1] - cloth.length, p0[2] + wind * 0.4];
      poly3(cam, [p0, p1, p2, p3], cloth.color, 'rgba(80,60,40,0.18)', 0.5);
      if (i % 2 === 0) {
        const sw = hw * 0.3;
        poly3(cam, [
          [c[0] - tx * sw, c[1] - 0.04, c[2] - tz * sw], [c[0] + tx * sw, c[1] - 0.04, c[2] + tz * sw],
          [c[0] + tx * sw + wind, c[1] - cloth.length * 0.9, c[2] + tz * sw + wind * 0.5],
          [c[0] - tx * sw + wind * 0.8, c[1] - cloth.length * 0.92, c[2] - tz * sw + wind * 0.4],
        ], mixHex(cloth.color, '#ffffff', 0.4));
      }
    });
    void lineIndex;
  }

  function drawLantern2d(cam, lantern, index, time) {
    const { x, y, z, height } = lantern;
    line3(cam, [x, y, z], [x, y + height, z], '#3d3a3a', 2.2);
    const sway = Math.sin(time * 2.4 + lantern.phase) * 0.08;
    const ly = y + height + 0.4;
    const c = camPoint(cam, [x + sway, ly, z]);
    if (c[2] > NEAR) {
      const s = screenOf(cam, c);
      const rr = Math.max(1.4, (0.45 * cam.f) / c[2]);
      const g = ctx.createRadialGradient(s[0], s[1], 0, s[0], s[1], rr * 3.2);
      g.addColorStop(0, 'rgba(255,224,150,0.55)');
      g.addColorStop(1, 'rgba(255,224,150,0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(s[0], s[1], rr * 3.2, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#ffeaa5';
      ctx.fillRect(s[0] - rr * 0.55, s[1] - rr * 0.75, rr * 1.1, rr * 1.5);
      ctx.fillStyle = '#3d3a3a';
      ctx.beginPath(); ctx.moveTo(s[0] - rr * 0.75, s[1] - rr * 0.75); ctx.lineTo(s[0], s[1] - rr * 1.45); ctx.lineTo(s[0] + rr * 0.75, s[1] - rr * 0.75); ctx.fill();
    }
    void index;
  }

  // ------------------------------------------------------------ frame

  function drawSky(cam, time) {
    const theme = city.theme;
    const horizon = cam.h / 2 + cam.f * Math.tan(Math.asin(clamp(cam.forward[1], -0.9, 0.9)));
    const hz = clamp(horizon, 0, cam.h);
    const g = ctx.createLinearGradient(0, 0, 0, Math.max(cam.h * 0.8, hz));
    g.addColorStop(0, theme.skyTop);
    g.addColorStop(0.5, theme.skyMid);
    g.addColorStop(1, theme.skyHorizon);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, cam.w, cam.h);

    // Sun.
    const sun = city.sunDir;
    const sc = [sun[0] * 500, sun[1] * 500, sun[2] * 500];
    const sunCam = [sc[0] * cam.right[0] + sc[1] * cam.right[1] + sc[2] * cam.right[2], sc[0] * cam.up[0] + sc[1] * cam.up[1] + sc[2] * cam.up[2], sc[0] * cam.forward[0] + sc[1] * cam.forward[1] + sc[2] * cam.forward[2]];
    if (sunCam[2] > 10) {
      const s = screenOf(cam, sunCam);
      const sr = cam.w * 0.55;
      const sg = ctx.createRadialGradient(s[0], s[1], 0, s[0], s[1], sr);
      sg.addColorStop(0, 'rgba(255,250,228,0.96)');
      sg.addColorStop(0.08, 'rgba(255,242,204,0.62)');
      sg.addColorStop(0.32, 'rgba(255,236,196,0.18)');
      sg.addColorStop(1, 'rgba(255,236,196,0)');
      ctx.fillStyle = sg;
      ctx.beginPath(); ctx.arc(s[0], s[1], sr, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#fffbe8';
      ctx.beginPath(); ctx.arc(s[0], s[1], cam.w * 0.032, 0, Math.PI * 2); ctx.fill();
    }
    // Soft clouds.
    for (let i = 0; i < 7; i += 1) {
      const az = 0.45 + i * 1.03 + time * 0.004 + Math.sin(time * 0.013 + i) * 0.03;
      const el = 0.2 + (i % 3) * 0.1;
      const d = [Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el)];
      const dc = [d[0] * cam.right[0] + d[1] * cam.right[1] + d[2] * cam.right[2], d[0] * cam.up[0] + d[1] * cam.up[1] + d[2] * cam.up[2], d[0] * cam.forward[0] + d[1] * cam.forward[1] + d[2] * cam.forward[2]];
      if (dc[2] < 0.12) continue;
      const s = screenOf(cam, [dc[0] * 100, dc[1] * 100, dc[2] * 100]);
      const scale = cam.f * 0.16;
      ctx.fillStyle = 'rgba(255,252,244,0.62)';
      for (const [ox, oy, ss] of [[-0.95, 0.08, 0.66], [-0.25, -0.08, 0.9], [0.45, 0.02, 0.82], [1.0, 0.12, 0.55], [0.15, 0.16, 0.72]]) {
        ctx.beginPath();
        ctx.ellipse(s[0] + ox * scale, s[1] + oy * scale * 0.48, scale * ss, scale * ss * 0.34, 0, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  function drawOceanAndBase(cam, time) {
    // Diorama base side: layered resin, sand and stone.
    const segments = 44;
    const P = (a, r, y) => [Math.sin(a) * r, y, Math.cos(a) * r];
    const layers = [
      { y0: 0, y1: -3.2, r0: SEA_RADIUS, r1: BASE_RADIUS - 0.2, colors: ['#29b9b7', '#1fa4b6', '#1388a6'] },
      { y0: -3.2, y1: -5.5, r0: BASE_RADIUS - 0.2, r1: BASE_RADIUS, colors: ['#e2c496', '#d4b07d', '#c2996c'] },
      { y0: -5.5, y1: -10, r0: BASE_RADIUS, r1: OUTER_BASE_RADIUS - 2, colors: ['#b1825c', '#997053', '#805b45'] },
    ];
    for (const layer of layers) {
      for (let i = 0; i < segments; i += 1) {
        const a0 = (i / segments) * Math.PI * 2;
        const a1 = ((i + 1) / segments) * Math.PI * 2;
        const am = (a0 + a1) / 2;
        const nx = Math.sin(am), nz = Math.cos(am);
        const mid = [nx * ((layer.r0 + layer.r1) / 2), (layer.y0 + layer.y1) / 2, nz * ((layer.r0 + layer.r1) / 2)];
        if (nx * (cam.eye[0] - mid[0]) + nz * (cam.eye[2] - mid[2]) <= 0) continue;
        const c = layer.colors[i % 3];
        poly3(cam, [P(a0, layer.r0, layer.y0), P(a1, layer.r0, layer.y0), P(a1, layer.r1, layer.y1), P(a0, layer.r1, layer.y1)], sideShade(c, [nx, 0.3, nz], city.sunDir), 'rgba(30,28,24,0.12)', 0.5);
      }
    }
    // Gold lip around the tray.
    for (let i = 0; i < segments; i += 1) {
      const a0 = (i / segments) * Math.PI * 2;
      const a1 = ((i + 1) / segments) * Math.PI * 2;
      const am = (a0 + a1) / 2;
      if (Math.sin(am) * cam.eye[0] + Math.cos(am) * cam.eye[2] <= 0) continue;
      poly3(cam, [P(a0, OUTER_BASE_RADIUS, -9.1), P(a1, OUTER_BASE_RADIUS, -9.1), P(a1, OUTER_BASE_RADIUS, -9.35), P(a0, OUTER_BASE_RADIUS, -9.35)], THEME.gold);
    }
    // Water top disk and shallow lagoon shelf (triangle fans clip safely).
    drawDisc(cam, 0, 0, 0, SEA_RADIUS, WATER_COLORS.top, 54);
    drawDisc(cam, 0, 0.008, 0, 98, WATER_COLORS.mid, 44);
    // Lighter turquoise around the town's shallows.
    drawDisc(cam, 0, 0.012, 0, 89, alphaColor(WATER_COLORS.shelf, 0.5), 40);
    // Water glints and foam arcs.
    for (const gl of glints) {
      const pulse = 0.5 + 0.5 * Math.sin(time * 1.7 + gl.phase);
      if (pulse < 0.24) continue;
      const p = [gl.x, 0.03, gl.z];
      const a = [gl.x - Math.sin(0.4) * gl.len, 0.03, gl.z - Math.cos(0.4) * gl.len];
      const b = [gl.x + Math.sin(0.4) * gl.len, 0.03, gl.z + Math.cos(0.4) * gl.len];
      line3(cam, a, b, '#e9fffb', Math.max(1, (cam.f / Math.max(1, depthOf(cam, p))) * 0.13), 0.2 + 0.56 * pulse);
    }
    // White foam hugging the harbour quay edges and coast.
    const foamRings = [
      { r: 88.5, y: 0.04, segs: 48, color: 'rgba(238,253,248,0.35)' },
      { r: 46, y: 0.04, segs: 40, color: 'rgba(238,253,248,0.2)' },
    ];
    for (const ring of foamRings) {
      const pts = clipNear(circlePoints(0, ring.y, 0, ring.r + Math.sin(time * 1.1) * 0.35, ring.segs).map((p) => camPoint(cam, p)));
      if (pts.length > 2) {
        ctx.strokeStyle = ring.color;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        pts.forEach((c, i) => { const sc = screenOf(cam, c); if (i === 0) ctx.moveTo(sc[0], sc[1]); else ctx.lineTo(sc[0], sc[1]); });
        ctx.closePath(); ctx.stroke();
      }
    }
  }

  function drawTerrainSlice(cam, band, bandIndex, a0, a1) {
    const y = band.y;
    const r0a = band.r0;
    const r0b = band.r0;
    const r1a = band.r1 == null ? outerRadiusAt(a0) : band.r1;
    const r1b = band.r1 == null ? outerRadiusAt(a1) : band.r1;
    const p00 = [Math.sin(a0) * r0a, y, Math.cos(a0) * r0a];
    const p01 = [Math.sin(a1) * r0b, y, Math.cos(a1) * r0b];
    const p11 = [Math.sin(a1) * r1b, y, Math.cos(a1) * r1b];
    const p10 = [Math.sin(a0) * r1a, y, Math.cos(a0) * r1a];
    const tone = 1 + 0.04 * Math.sin(a0 * 5 + bandIndex * 2.1) + 0.025 * Math.sin(a1 * 9 + 1.3);
    if (band.key === 'piazza') {
      const c = [0, y + 0.01, 0];
      poly3(cam, [c, [Math.sin(a1) * 12.4, y + 0.01, Math.cos(a1) * 12.4], [Math.sin(a0) * 12.4, y + 0.01, Math.cos(a0) * 12.4]], shade('#efdcb6', tone));
      poly3(cam, [
        [Math.sin(a0) * 12.4, y + 0.02, Math.cos(a0) * 12.4], [Math.sin(a1) * 12.4, y + 0.02, Math.cos(a1) * 12.4],
        [Math.sin(a1) * 14.1, y + 0.02, Math.cos(a1) * 14.1], [Math.sin(a0) * 14.1, y + 0.02, Math.cos(a0) * 14.1],
      ], '#1f76c9');
      poly3(cam, [
        [Math.sin(a0) * 14.1, y + 0.01, Math.cos(a0) * 14.1], [Math.sin(a1) * 14.1, y + 0.01, Math.cos(a1) * 14.1], p11, p10,
      ], shade(band.top, tone));
      return;
    }
    // Outer wall first (visible below outer bands).
    const outerA = [p10[0], y, p10[2]], outerB = [p11[0], y, p11[2]];
    const bottomA = [p10[0], -0.95, p10[2]], bottomB = [p11[0], -0.95, p11[2]];
    const outerN = [Math.sin((a0 + a1) / 2), 0.08, Math.cos((a0 + a1) / 2)];
    const wallColor = bandIndex === 4 ? THEME.rock[(Math.floor(a0 * 9) + 40) % THEME.rock.length] : band.wall;
    poly3(cam, [outerA, outerB, bottomB, bottomA], sideShade(wallColor, outerN, city.sunDir), 'rgba(60,40,25,0.2)', 0.6);
    if (bandIndex === 4) {
      const rStepA = r1a + 1.1, rStepB = r1b + 1.1;
      poly3(cam, [
        [Math.sin(a0) * r1a, y - 0.05, Math.cos(a0) * r1a], [Math.sin(a1) * r1b, y - 0.05, Math.cos(a1) * r1b],
        [Math.sin(a1) * rStepB, y - 0.58, Math.cos(a1) * rStepB], [Math.sin(a0) * rStepA, y - 0.58, Math.cos(a0) * rStepA],
      ], mixHex(THEME.cliff, THEME.rock[bandIndex % 4], 0.4), 'rgba(60,40,25,0.18)', 0.5);
    }
    // Top surface.
    poly3(cam, [p00, p01, p11, p10], shade(band.top, tone), 'rgba(90,65,40,0.16)', 0.6);
    // Cobble lane ring.
    if (band.r1 != null) {
      const mid = (band.r0 + band.r1) / 2;
      const laneA = mid - 1.25, laneB = mid + 1.25;
      poly3(cam, [
        [Math.sin(a0) * laneA, y + 0.012, Math.cos(a0) * laneA], [Math.sin(a1) * laneA, y + 0.012, Math.cos(a1) * laneA],
        [Math.sin(a1) * laneB, y + 0.012, Math.cos(a1) * laneB], [Math.sin(a0) * laneB, y + 0.012, Math.cos(a0) * laneB],
      ], shade(THEME.cobble, tone * 0.96));
    }
    // Inner quay wall (for outer bands it hangs down to the water).
    if (band.r0 > 0.5) {
      const topA = [Math.sin(a0) * band.r0, y, Math.cos(a0) * band.r0];
      const topB = [Math.sin(a1) * band.r0, y, Math.cos(a1) * band.r0];
      const botA = [topA[0], -0.3, topA[2]];
      const botB = [topB[0], -0.3, topB[2]];
      if (bandIndex >= 2) {
        poly3(cam, [topA, topB, botB, botA], sideShade(band.wall, [-Math.sin((a0 + a1) / 2), 0, -Math.cos((a0 + a1) / 2)], city.sunDir), 'rgba(60,40,25,0.16)', 0.5);
      }
    }
  }

  function drawAmbient(cam, time) {
    for (const p of ambient) {
      const cyc = (p.phase / 6.28 + time * p.speed) % 1;
      const x = p.x + Math.sin(time * 0.5 + p.phase * 9) * p.drift + cyc * 3.5;
      const z = p.z + Math.cos(time * 0.4 + p.phase * 7) * p.drift * 0.7;
      const y = p.y - cyc * p.fall + 1.2;
      const c = camPoint(cam, [x, y, z]);
      if (c[2] < 2) continue;
      const s = screenOf(cam, c);
      const r = Math.max(0.8, (p.size * cam.f) / c[2]);
      const prev = ctx.globalAlpha;
      ctx.globalAlpha = Math.sin(cyc * Math.PI) * 0.92;
      ctx.fillStyle = p.leaf ? THEME.olive[1] : p.color;
      ctx.save();
      ctx.translate(s[0], s[1]);
      ctx.rotate(p.phase + time * 1.2);
      ctx.beginPath();
      ctx.ellipse(0, 0, r * (p.leaf ? 1.8 : 1.1), r * (p.leaf ? 0.55 : 0.7), 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      ctx.globalAlpha = prev;
    }
  }

  function drawBirds2d(cam, time) {
    for (const flock of city.flocks) {
      for (let i = 0; i < flock.count; i += 1) {
        const fi = i / flock.count;
        const ang = flock.phase + time * flock.speed * (0.9 + (i % 3) * 0.08) + fi * Math.PI * 2;
        const rad = flock.radius * (0.84 + (i % 4) * 0.07);
        const x = flock.cx + Math.cos(ang) * rad;
        const z = flock.cz + Math.sin(ang) * rad * 0.78;
        const y = flock.height + Math.sin(ang * 2 + i) * 1.7 + (i % 3 - 1) * 1.4;
        const c = camPoint(cam, [x, y, z]);
        if (c[2] < 4) continue;
        const s = screenOf(cam, c);
        const size = (flock.size * 0.8 * cam.f) / c[2];
        if (size < 1.1) continue;
        const flap = Math.sin(time * 6.5 + i * 1.7 + flock.phase);
        ctx.strokeStyle = 'rgba(40,55,70,0.78)';
        ctx.lineWidth = Math.max(1, size * 0.19);
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(s[0] - size, s[1] - size * 0.3 * flap);
        ctx.quadraticCurveTo(s[0] - size * 0.4, s[1] - size * (0.45 + 0.35 * flap), s[0], s[1]);
        ctx.quadraticCurveTo(s[0] + size * 0.4, s[1] - size * (0.45 + 0.35 * flap), s[0] + size, s[1] - size * 0.3 * flap);
        ctx.stroke();
      }
    }
  }

  function render(camera, time) {
    resize();
    if (!width || !height) return;
    const cam = makeCam(camera);
    drawSky(cam, time);
    drawOceanAndBase(cam, time);

    const items = [];
    const add = (z, draw) => items.push({ z, draw });

    // Terrain slices.
    BANDS.forEach((band, bandIndex) => {
      const harborCut = band.r0 >= HARBOR.inner - 0.01;
      const start = harborCut ? HARBOR.angle + HARBOR.half : 0;
      const end = harborCut ? HARBOR.angle - HARBOR.half + Math.PI * 2 : Math.PI * 2;
      const count = bandIndex === 0 ? 18 : 22;
      for (let i = 0; i < count; i += 1) {
        const a0 = start + ((end - start) * i) / count;
        const a1 = start + ((end - start) * (i + 1)) / count + (bandIndex === 0 && i === count - 1 ? 0 : 0.004);
        const am = (a0 + a1) / 2;
        const rm = bandIndex === 0 ? band.r1 * 0.6 : (band.r0 + (band.r1 == null ? outerRadiusAt(am) : band.r1)) / 2;
        const anchor = [Math.sin(am) * rm, band.y, Math.cos(am) * rm];
        add(depthOf(cam, anchor), () => drawTerrainSlice(cam, band, bandIndex, a0, a1));
      }
    });

    for (const bridge of city.bridges) {
      const p = [bridge.x, bridge.yIn, bridge.z];
      add(depthOf(cam, p), () => drawBridge2d(cam, bridge));
    }
    for (const stair of city.stairs) {
      const p = [stair.x + stair.dir[0] * stair.run * 2, stair.yTop * 0.6, stair.z + stair.dir[1] * stair.run * 2];
      add(depthOf(cam, p), () => drawStairs2d(cam, stair));
    }
    for (const dock of city.docks) {
      const p = [dock.x + dock.dir[0] * dock.length * 0.5, dock.y, dock.z + dock.dir[1] * dock.length * 0.5];
      add(depthOf(cam, p), () => drawDock2d(cam, dock));
    }
    for (const boat of city.boats) {
      const s = boatStateAt(boat, time);
      add(depthOf(cam, [s.x, 0.8, s.z]), () => drawBoat2d(cam, boat, time));
    }
    for (const o of city.objects) {
      let anchorY = o.y + 2;
      let draw;
      if (o.kind === 'villa') {
        anchorY = o.y + o.h * 0.5;
        draw = () => drawVilla(cam, o, time);
        // ground shadow is drawn inside drawVilla, so anchor a little toward the base.
      } else if (o.kind === 'tower') {
        anchorY = o.y + o.h * 0.4;
        draw = () => drawTower2d(cam, o);
      } else if (o.kind === 'dome') {
        anchorY = o.y + o.drumH * 0.5;
        draw = () => drawDome2d(cam, o);
      } else if (o.kind === 'campanile') draw = () => drawCampanile2d(cam, o);
      else if (o.kind === 'church') draw = () => drawChurch2d(cam, o);
      else if (o.kind === 'lighthouse') draw = () => drawLighthouse2d(cam, o);
      else if (o.kind === 'pavilion') draw = () => drawPavilion2d(cam, o);
      else if (o.species === 'cypress') {
        anchorY = o.y + o.height * 0.5;
        draw = () => drawCypress2d(cam, o);
      } else if (o.species === 'palm') {
        anchorY = o.y + o.height;
        draw = () => drawPalm2d(cam, o, time);
      } else {
        anchorY = o.y + o.height + o.size * 0.3;
        draw = () => drawCanopyTree2d(cam, o);
      }
      add(depthOf(cam, [o.x, anchorY, o.z]), draw);
    }
    // Crystal lotus in the middle.
    add(depthOf(cam, [0, 3, 0]), () => drawCrystalLotus2d(cam, time));
    // Bunting, laundry, flags and lanterns.
    city.bunting.forEach((line, i) => {
      const mid = [(line.a[0] + line.b[0]) / 2, (line.a[1] + line.b[1]) / 2 - line.sag, (line.a[2] + line.b[2]) / 2];
      add(depthOf(cam, mid) - 0.2, () => drawBunting2d(cam, line, i, time));
    });
    city.laundry.forEach((line, i) => {
      const mid = [(line.a[0] + line.b[0]) / 2, (line.a[1] + line.b[1]) / 2 - line.sag, (line.a[2] + line.b[2]) / 2];
      add(depthOf(cam, mid) - 0.3, () => drawLaundry2d(cam, line, i, time));
    });
    city.flags.forEach((flag, i) => {
      add(depthOf(cam, [flag.x, flag.y + flag.height * 0.5, flag.z]) - 0.3, () => drawFlag2d(cam, flag, i, time));
    });
    city.lanterns.forEach((lantern, i) => {
      add(depthOf(cam, [lantern.x, lantern.y + lantern.height * 0.7, lantern.z]) - 0.25, () => drawLantern2d(cam, lantern, i, time));
    });

    items.sort((a, b) => b.z - a.z);
    for (const item of items) {
      // Skip anything touching the near plane; painter-drawn window quads on a
      // wall right beside the lens would otherwise stretch into tall bars.
      if (item.z < 2.8) continue;
      item.draw();
    }
    drawAmbient(cam, time);
    drawBirds2d(cam, time);

    // Soft warm light wash / vignette to echo the WebGL grade.
    const vg = ctx.createRadialGradient(cam.w * 0.5, cam.h * 0.48, Math.min(cam.w, cam.h) * 0.32, cam.w * 0.5, cam.h * 0.5, Math.max(cam.w, cam.h) * 0.78);
    vg.addColorStop(0, 'rgba(12,32,50,0)');
    vg.addColorStop(1, 'rgba(12,32,50,0.26)');
    ctx.fillStyle = vg;
    ctx.fillRect(0, 0, cam.w, cam.h);
  }

  function getInfo() {
    return { mode: '2d', width, height, objects: city.objects.length, features: ['projected-polygons', 'water-glints', 'sprites'] };
  }

  function dispose() {}
  return { render, resize, dispose, getInfo, mode: '2d' };
}

const WATERSHADE = '#167f9f';
