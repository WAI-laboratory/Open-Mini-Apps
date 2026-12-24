/**
 * Static terrain painting for Borderfall.
 *
 * Pure pixel math, no DOM. The renderer paints this once per world and theme
 * into an offscreen canvas at k x k subpixels per tile, then keeps ownership
 * on its own crisp 1 px per tile layer so territory changes never repaint the
 * relief. All texture noise is a hash of the subpixel coordinates and the
 * world seed, so repainting the same world gives the same pixels.
 */

export const MAX_TERRAIN_PIXELS = 1_300_000;
export const TERRAIN_SUBPIXEL_LIMIT = 64_000;

/** Subpixels per tile: 4 up to 64,000 tiles, otherwise 3, capped at 1.3 MP. */
export function terrainScaleFor(world) {
  const tiles = world.width * world.height;
  let scale = tiles <= TERRAIN_SUBPIXEL_LIMIT ? 4 : 3;
  while (scale > 1 && tiles * scale * scale > MAX_TERRAIN_PIXELS) scale -= 1;
  return scale;
}

function normalizeSeed(value) {
  let h = 2166136261 >>> 0;
  const text = String(value ?? 1);
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function hash2(x, y, seed) {
  let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + seed) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function clampIndex(value, size) {
  return value < 0 ? 0 : value >= size ? size - 1 : value;
}

/** Precomputes the sampled fields on tile centres. */
export function createTerrainFields(world) {
  const width = world.width;
  const height = world.height;
  const count = width * height;
  const land = new Float32Array(count);
  const rock = new Float32Array(count);
  const elevation = new Float32Array(count);
  const shade = new Float32Array(count);
  const shadeX = new Float32Array(count);
  const shadeY = new Float32Array(count);
  const surf = new Float32Array(count);
  const scratch = new Float32Array(count);
  const { terrain, elevation: heights } = world;
  for (let i = 0; i < count; i += 1) {
    const kind = terrain[i];
    land[i] = kind === 0 ? 0 : 1;
    // 0 plains, 0.5 highland, 1 mountain; bilinear blends the biome edges.
    rock[i] = kind === 3 ? 1 : kind === 2 ? 0.5 : 0;
    elevation[i] = heights[i] / 255;
  }
  // Two small separable blurs keep the hillshade broad instead of per-tile noise.
  for (let y = 0; y < height; y += 1) {
    const row = y * width;
    for (let x = 0; x < width; x += 1) {
      const left = elevation[row + Math.max(0, x - 1)];
      const right = elevation[row + Math.min(width - 1, x + 1)];
      scratch[row + x] = (left + elevation[row + x] * 2 + right) * 0.25;
    }
  }
  for (let y = 0; y < height; y += 1) {
    const up = Math.max(0, y - 1) * width;
    const down = Math.min(height - 1, y + 1) * width;
    const row = y * width;
    for (let x = 0; x < width; x += 1) {
      shade[row + x] = (scratch[up + x] + scratch[row + x] * 2 + scratch[down + x]) * 0.25;
    }
  }
  // Tile-space slope (toward +x / +y) of the smoothed elevation.
  for (let y = 0; y < height; y += 1) {
    const row = y * width;
    const up = Math.max(0, y - 1) * width;
    const down = Math.min(height - 1, y + 1) * width;
    for (let x = 0; x < width; x += 1) {
      shadeX[row + x] = (shade[row + Math.min(width - 1, x + 1)] - shade[row + Math.max(0, x - 1)]) * 0.5;
      shadeY[row + x] = (shade[down + x] - shade[up + x]) * 0.5;
    }
  }
  // Coast proximity: a 5-tap box blur of the land mask reaches ~2 tiles out to sea.
  for (let y = 0; y < height; y += 1) {
    const row = y * width;
    for (let x = 0; x < width; x += 1) {
      let sum = 0;
      for (let dx = -2; dx <= 2; dx += 1) sum += land[row + clampIndex(x + dx, width)];
      scratch[row + x] = sum * 0.2;
    }
  }
  for (let y = 0; y < height; y += 1) {
    const row = y * width;
    for (let x = 0; x < width; x += 1) {
      let sum = 0;
      for (let dy = -2; dy <= 2; dy += 1) sum += scratch[clampIndex(y + dy, height) * width + x];
      surf[row + x] = sum * 0.2;
    }
  }
  return { width, height, land, rock, elevation, shadeX, shadeY, surf, seed: normalizeSeed(world.seed) };
}

/** Bilinear sample on the grid of tile centres. At (x+0.5, y+0.5) it is exact. */
export function sampleTerrainField(field, width, height, fx, fy) {
  const u = fx - 0.5;
  const v = fy - 0.5;
  const ix = Math.floor(u);
  const iy = Math.floor(v);
  const tx = u - ix;
  const ty = v - iy;
  const x0 = clampIndex(ix, width);
  const x1 = clampIndex(ix + 1, width);
  const y0 = clampIndex(iy, height) * width;
  const y1 = clampIndex(iy + 1, height) * width;
  const a = field[y0 + x0] + (field[y0 + x1] - field[y0 + x0]) * tx;
  const b = field[y1 + x0] + (field[y1 + x1] - field[y1 + x0]) * tx;
  return a + (b - a) * ty;
}

/** Smooth-eased bilinear sample: exact at tile centres, rounder contours between them. */
function sampleTerrainFieldSmooth(field, width, height, fx, fy) {
  const u = fx - 0.5;
  const v = fy - 0.5;
  const ix = Math.floor(u);
  const iy = Math.floor(v);
  const rx = u - ix;
  const ry = v - iy;
  const tx = rx * rx * (3 - 2 * rx);
  const ty = ry * ry * (3 - 2 * ry);
  const x0 = clampIndex(ix, width);
  const x1 = clampIndex(ix + 1, width);
  const y0 = clampIndex(iy, height) * width;
  const y1 = clampIndex(iy + 1, height) * width;
  const a = field[y0 + x0] + (field[y0 + x1] - field[y0 + x0]) * tx;
  const b = field[y1 + x0] + (field[y1 + x1] - field[y1 + x0]) * tx;
  return a + (b - a) * ty;
}

/** Catmull-Rom sample: exact at tile centres, smooth curved coastlines between them. */
function sampleTerrainFieldCubic(field, width, height, fx, fy) {
  const u = fx - 0.5;
  const v = fy - 0.5;
  const ix = Math.floor(u);
  const iy = Math.floor(v);
  const tx = u - ix;
  const ty = v - iy;
  const x0 = clampIndex(ix - 1, width);
  const x1 = clampIndex(ix, width);
  const x2 = clampIndex(ix + 1, width);
  const x3 = clampIndex(ix + 2, width);
  const y0 = clampIndex(iy - 1, height) * width;
  const y1 = clampIndex(iy, height) * width;
  const y2 = clampIndex(iy + 1, height) * width;
  const y3 = clampIndex(iy + 2, height) * width;
  const tx2 = tx * tx;
  const tx3 = tx2 * tx;
  const ax = -0.5 * tx3 + tx2 - 0.5 * tx;
  const bx = 1.5 * tx3 - 2.5 * tx2 + 1;
  const cx = -1.5 * tx3 + 2 * tx2 + 0.5 * tx;
  const dx = 0.5 * tx3 - 0.5 * tx2;
  const r0 = field[y0 + x0] * ax + field[y0 + x1] * bx + field[y0 + x2] * cx + field[y0 + x3] * dx;
  const r1 = field[y1 + x0] * ax + field[y1 + x1] * bx + field[y1 + x2] * cx + field[y1 + x3] * dx;
  const r2 = field[y2 + x0] * ax + field[y2 + x1] * bx + field[y2 + x2] * cx + field[y2 + x3] * dx;
  const r3 = field[y3 + x0] * ax + field[y3 + x1] * bx + field[y3 + x2] * cx + field[y3 + x3] * dx;
  const ty2 = ty * ty;
  const ty3 = ty2 * ty;
  return (
    r0 * (-0.5 * ty3 + ty2 - 0.5 * ty)
    + r1 * (1.5 * ty3 - 2.5 * ty2 + 1)
    + r2 * (-1.5 * ty3 + 2 * ty2 + 0.5 * ty)
    + r3 * (0.5 * ty3 - 0.5 * ty2)
  );
}

/** Water or land at a world-space sample. Tile centres match the terrain byte 100%. */
export function isLandAt(world, fx, fy, fields = createTerrainFields(world)) {
  return sampleTerrainField(fields.land, fields.width, fields.height, fx, fy) >= 0.5;
}

function smoothstep(edge0, edge1, value) {
  const t = Math.max(0, Math.min(1, (value - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function colorSample(fields, fx, fy, palette, px, py) {
  const { width, height, land: landField, rock: rockField, elevation: elevField, surf: surfField, shadeX, shadeY, seed } = fields;
  const land = sampleTerrainFieldCubic(landField, width, height, fx, fy);
  const rock = sampleTerrainFieldSmooth(rockField, width, height, fx, fy);
  const elev = sampleTerrainFieldSmooth(elevField, width, height, fx, fy);
  const surf = sampleTerrainFieldSmooth(surfField, width, height, fx, fy);
  const gx = sampleTerrainFieldSmooth(shadeX, width, height, fx, fy);
  const gy = sampleTerrainFieldSmooth(shadeY, width, height, fx, fy);
  const out = [0, 0, 0];
  shadePixel(land, rock, elev, surf, gx, gy, palette, px, py, seed, out);
  return out;
}

function shadePixel(land, rock, elev, surf, gx, gy, palette, px, py, seed, out) {
  // Coastline: cubic land field crossed at the tile edge, with a ~1 subpixel soft edge.
  const cover = smoothstep(0.44, 0.56, land);
  let r = 0;
  let g = 0;
  let b = 0;

  if (cover < 1) {
    // Water: deep -> ocean -> shallow, a shallow shelf and a foam line near shore.
    const rise = smoothstep(0.33, 0.41, elev);
    const shelf = Math.max(smoothstep(0.43, 0.53, elev), smoothstep(0.01, 0.32, surf));
    const deep = palette.deep;
    const ocean = palette.ocean;
    const shallow = palette.shallow;
    let wr = deep[0] + (ocean[0] - deep[0]) * rise;
    let wg = deep[1] + (ocean[1] - deep[1]) * rise;
    let wb = deep[2] + (ocean[2] - deep[2]) * rise;
    wr += (shallow[0] - wr) * shelf;
    wg += (shallow[1] - wg) * shelf;
    wb += (shallow[2] - wb) * shelf;
    const ripple = hash2(px, py, seed) - 0.5;
    const foam = smoothstep(0.16, 0.27, surf) * (1 - smoothstep(0.34, 0.45, surf));
    if (foam > 0) {
      const amount = foam * (0.72 + ripple * 0.2);
      wr += (palette.foam[0] - wr) * amount;
      wg += (palette.foam[1] - wg) * amount;
      wb += (palette.foam[2] - wb) * amount;
    } else {
      wr += ripple * 4;
      wg += ripple * 4;
      wb += ripple * 5;
    }
    r = wr;
    g = wg;
    b = wb;
  }

  if (cover > 0) {
    // Land: plains -> highland -> mountain, then elevation tint, NW hillshade and highland grain.
    const highMask = Math.max(0, Math.min(1, rock * 2));
    const mountMask = Math.max(0, Math.min(1, rock * 2 - 1));
    const neutral = palette.neutral;
    const neutralHigh = palette.neutralHigh;
    let lr = neutral[0] + (neutralHigh[0] - neutral[0]) * highMask;
    let lg = neutral[1] + (neutralHigh[1] - neutral[1]) * highMask;
    let lb = neutral[2] + (neutralHigh[2] - neutral[2]) * highMask;
    if (mountMask > 0) {
      const highTone = smoothstep(0.52, 0.74, elev);
      const mr = palette.mountain[0] + (palette.mountainHigh[0] - palette.mountain[0]) * highTone;
      const mg = palette.mountain[1] + (palette.mountainHigh[1] - palette.mountain[1]) * highTone;
      const mb = palette.mountain[2] + (palette.mountainHigh[2] - palette.mountain[2]) * highTone;
      lr += (mr - lr) * mountMask;
      lg += (mg - lg) * mountMask;
      lb += (mb - lb) * mountMask;
    }
    const elevTone = smoothstep(0.42, 0.78, elev);
    const relief = Math.max(-0.18, Math.min(0.18, (gx + gy) * (11 + mountMask * 6)));
    const factor = (0.94 + elevTone * 0.06) * (1 + relief);
    lr *= factor;
    lg *= factor;
    lb *= factor;
    if (rock > 0.15 && px > -1) {
      const grain = hash2(px, py, seed ^ 0x51ed270b);
      const texture = highMask * 0.045 + mountMask * 0.055;
      const delta = (grain - 0.5) * texture + (grain > 0.95 ? -0.07 * mountMask : grain < 0.04 ? 0.07 * mountMask : 0);
      lr *= 1 + delta;
      lg *= 1 + delta;
      lb *= 1 + delta;
    }
    r += (lr - r) * cover;
    g += (lg - g) * cover;
    b += (lb - b) * cover;
  }
  out[0] = Math.max(0, Math.min(255, Math.round(r)));
  out[1] = Math.max(0, Math.min(255, Math.round(g)));
  out[2] = Math.max(0, Math.min(255, Math.round(b)));
}

/**
 * Terrain colour at a world-space sample in tile units. Tile (x, y) spans
 * [x, x+1) x [y, y+1) and its centre is (x+0.5, y+0.5).
 */
export function terrainColorAt(world, fx, fy, palette, fields = createTerrainFields(world)) {
  return colorSample(fields, fx, fy, palette, -1, -1);
}

/**
 * Paints RGBA terrain pixels at `scale` pixels per tile. Deterministic from
 * world + palette. Horizontal filters are cached per source row so the same
 * pass serves the full map layer and the smaller preview thumbnails.
 */
export function paintTerrainPixels(world, palette, scale, fields = createTerrainFields(world)) {
  const width = Math.max(1, Math.round(world.width * scale));
  const height = Math.max(1, Math.round(world.height * scale));
  const data = new Uint8ClampedArray(width * height * 4);
  const pixels = new Uint32Array(data.buffer);
  const { width: sw, height: sh, land, rock, elevation, surf, shadeX, shadeY, seed } = fields;
  const inv = 1 / scale;

  // Per-output-column interpolation taps.
  const ci0 = new Int32Array(width);
  const ci1 = new Int32Array(width);
  const ci2 = new Int32Array(width);
  const ci3 = new Int32Array(width);
  const cw0 = new Float32Array(width);
  const cw1 = new Float32Array(width);
  const cw2 = new Float32Array(width);
  const cw3 = new Float32Array(width);
  const si0 = new Int32Array(width);
  const si1 = new Int32Array(width);
  const sw0 = new Float32Array(width);
  const sw1 = new Float32Array(width);
  for (let px = 0; px < width; px += 1) {
    const fx = (px + 0.5) * inv;
    const u = fx - 0.5;
    const ix = Math.floor(u);
    const tx = u - ix;
    ci0[px] = clampIndex(ix - 1, sw);
    ci1[px] = clampIndex(ix, sw);
    ci2[px] = clampIndex(ix + 1, sw);
    ci3[px] = clampIndex(ix + 2, sw);
    const tx2 = tx * tx;
    const tx3 = tx2 * tx;
    cw0[px] = -0.5 * tx3 + tx2 - 0.5 * tx;
    cw1[px] = 1.5 * tx3 - 2.5 * tx2 + 1;
    cw2[px] = -1.5 * tx3 + 2 * tx2 + 0.5 * tx;
    cw3[px] = 0.5 * tx3 - 0.5 * tx2;
    si0[px] = clampIndex(ix, sw);
    si1[px] = clampIndex(ix + 1, sw);
    const stx = tx * tx * (3 - 2 * tx);
    sw0[px] = 1 - stx;
    sw1[px] = stx;
  }

  // Lazily filled horizontal interpolation rows for each sampled field.
  const rows = new Map();
  function rowSet(sy) {
    let cached = rows.get(sy);
    if (cached) return cached;
    const base = clampIndex(sy, sh) * sw;
    const landRow = new Float32Array(width);
    const rockRow = new Float32Array(width);
    const elevRow = new Float32Array(width);
    const surfRow = new Float32Array(width);
    const gxRow = new Float32Array(width);
    const gyRow = new Float32Array(width);
    for (let px = 0; px < width; px += 1) {
      const a = base + ci0[px];
      const b = base + ci1[px];
      const c = base + ci2[px];
      const d = base + ci3[px];
      landRow[px] = land[a] * cw0[px] + land[b] * cw1[px] + land[c] * cw2[px] + land[d] * cw3[px];
      const x0 = base + si0[px];
      const x1 = base + si1[px];
      const w0 = sw0[px];
      const w1 = sw1[px];
      rockRow[px] = rock[x0] * w0 + rock[x1] * w1;
      elevRow[px] = elevation[x0] * w0 + elevation[x1] * w1;
      surfRow[px] = surf[x0] * w0 + surf[x1] * w1;
      gxRow[px] = shadeX[x0] * w0 + shadeX[x1] * w1;
      gyRow[px] = shadeY[x0] * w0 + shadeY[x1] * w1;
    }
    cached = { landRow, rockRow, elevRow, surfRow, gxRow, gyRow };
    rows.set(sy, cached);
    return cached;
  }

  const out = [0, 0, 0];
  for (let py = 0; py < height; py += 1) {
    const fy = (py + 0.5) * inv;
    const v = fy - 0.5;
    const iy = Math.floor(v);
    const tyRaw = v - iy;
    const ty2 = tyRaw * tyRaw;
    const ty3 = ty2 * tyRaw;
    const yw0 = -0.5 * ty3 + ty2 - 0.5 * tyRaw;
    const yw1 = 1.5 * ty3 - 2.5 * ty2 + 1;
    const yw2 = -1.5 * ty3 + 2 * ty2 + 0.5 * tyRaw;
    const yw3 = 0.5 * ty3 - 0.5 * ty2;
    const r0 = rowSet(iy - 1);
    const r1 = rowSet(iy);
    const r2 = rowSet(iy + 1);
    const r3 = rowSet(iy + 2);
    const ty = tyRaw * tyRaw * (3 - 2 * tyRaw);
    const wy1 = ty;
    const wy0 = 1 - ty;
    const outRow = py * width;
    for (let px = 0; px < width; px += 1) {
      const land = r0.landRow[px] * yw0 + r1.landRow[px] * yw1 + r2.landRow[px] * yw2 + r3.landRow[px] * yw3;
      const rock = r1.rockRow[px] * wy0 + r2.rockRow[px] * wy1;
      const elev = r1.elevRow[px] * wy0 + r2.elevRow[px] * wy1;
      const surf = r1.surfRow[px] * wy0 + r2.surfRow[px] * wy1;
      const gx = r1.gxRow[px] * wy0 + r2.gxRow[px] * wy1;
      const gy = r1.gyRow[px] * wy0 + r2.gyRow[px] * wy1;
      shadePixel(land, rock, elev, surf, gx, gy, palette, px, py, seed, out);
      pixels[outRow + px] = (255 << 24) | (out[2] << 16) | (out[1] << 8) | out[0];
    }
  }
  return { width, height, pixels, data };
}
