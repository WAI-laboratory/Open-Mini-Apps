/**
 * Pocket Evolution — terrain painting palette and colour model.
 *
 * Pure functions only: no DOM, no canvas. The renderer paints a world at
 * k×k sub-cells per tile, sampling the five climate fields bilinearly at
 * each sub-cell centre. Colour is chosen from those samples, the seed and
 * the sub-cell coordinate, so repainting the same world produces the same
 * pixels every time.
 */

export const PALETTES = {
  dark: {
    backdrop: '#04070b',
    backdropTop: '#06131a',
    deep: [4, 23, 37],
    water: [12, 63, 82],
    algae: [28, 103, 87],
    shore: [123, 111, 72],
    meadow: [24, 58, 44],
    forest: [13, 57, 41],
    scrub: [78, 75, 47],
    desert: [88, 70, 43],
    rock: [51, 61, 66],
    tundra: [48, 73, 78],
    plant: [88, 232, 160],
    plantBright: [201, 255, 134],
    heat: [255, 118, 82],
    cold: [116, 200, 255],
    foam: [167, 248, 229],
    ink: 'rgba(2, 8, 10, 0.55)',
    label: 'rgba(6, 16, 18, 0.82)',
    labelInk: '#eafff7',
    vignette: 'rgba(1, 4, 6, 0.62)',
    mote: 'rgba(147, 240, 214, 0.5)',
    organismOutline: 'rgba(1, 8, 10, 0.9)',
    organismShadow: [0, 0, 0],
    organismShadowAlpha: 0.42,
  },
  light: {
    backdrop: '#e7f0eb',
    backdropTop: '#f4faf6',
    deep: [42, 104, 132],
    water: [102, 172, 194],
    algae: [84, 160, 128],
    shore: [222, 204, 154],
    meadow: [176, 211, 157],
    forest: [108, 168, 133],
    scrub: [204, 211, 164],
    desert: [235, 211, 151],
    rock: [147, 167, 161],
    tundra: [173, 206, 205],
    plant: [34, 134, 80],
    plantBright: [153, 188, 60],
    heat: [234, 119, 78],
    cold: [107, 173, 225],
    foam: [250, 255, 252],
    ink: 'rgba(10, 38, 31, 0.5)',
    label: 'rgba(249, 253, 250, 0.9)',
    labelInk: '#102820',
    vignette: 'rgba(78, 104, 95, 0.18)',
    mote: 'rgba(57, 128, 107, 0.32)',
    organismOutline: 'rgba(9, 42, 33, 0.92)',
    organismShadow: [18, 52, 42],
    organismShadowAlpha: 0.28,
  },
};

const MOUNTAIN_LEVEL = 0.79;
const LITTLE_ENDIAN = (() => {
  const probe = new Uint8Array(4);
  new Uint32Array(probe.buffer)[0] = 1;
  return probe[0] === 1;
})();

function clamp(value, min, max) {
  return value < min ? min : value > max ? max : value;
}

function mixChannel(a, b, t) {
  return a + (b - a) * t;
}

function hashNoise(x, y, seed) {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(seed | 0, 2246822519);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Sub-cell resolution per terrain tile: 4×4 by default, 3×3 for the largest worlds. */
export function terrainGridScale(width, height) {
  const cells = Math.max(1, width * height);
  let k = cells * 16 <= 600000 ? 4 : 3;
  while (k > 1 && cells * k * k > 1000000) k -= 1;
  return k;
}

/**
 * Bilinear sample of one cell field at continuous tile coordinates (fx, fy).
 * Tile (x, y) has its centre at (x + 0.5, y + 0.5).
 */
export function sampleField(field, width, height, fx, fy) {
  const ux = fx - 0.5;
  const uy = fy - 0.5;
  const x0 = Math.floor(ux);
  const y0 = Math.floor(uy);
  const tx = ux - x0;
  const ty = uy - y0;
  const cx0 = clamp(x0, 0, width - 1);
  const cx1 = clamp(x0 + 1, 0, width - 1);
  const cy0 = clamp(y0, 0, height - 1);
  const cy1 = clamp(y0 + 1, 0, height - 1);
  const i00 = cy0 * width + cx0;
  const i10 = cy0 * width + cx1;
  const i01 = cy1 * width + cx0;
  const i11 = cy1 * width + cx1;
  const top = field[i00] + (field[i10] - field[i00]) * tx;
  const bottom = field[i01] + (field[i11] - field[i01]) * tx;
  return top + (bottom - top) * ty;
}

function capacityFrom(elevation, moisture, fertility, waterLevel) {
  if (elevation > MOUNTAIN_LEVEL) return 0;
  if (elevation < waterLevel) {
    if (elevation < waterLevel - 0.085) return 0;
    return 18 + moisture * 32 + fertility * 68;
  }
  return 18 + fertility * 118 + moisture * 34;
}

/**
 * Colour of one sub-cell sample. `palette` is one of PALETTES.dark/light.
 * Returns `{ r, g, b, water }` (0..255 channels); pass `out` to reuse an object.
 */
export function terrainColorAt(world, fx, fy, palette, out) {
  const width = world.width;
  const height = world.height;
  const elevationField = world.elevation;
  const moistureField = world.moisture;
  const fertilityField = world.fertility;
  const biomassField = world.biomass;
  const heatField = world.heat || null;
  const ux = fx - 0.5;
  const uy = fy - 0.5;
  const x0 = Math.floor(ux);
  const y0 = Math.floor(uy);
  const tx = ux - x0;
  const ty = uy - y0;
  const cx0 = clamp(x0, 0, width - 1);
  const cx1 = clamp(x0 + 1, 0, width - 1);
  const cy0 = clamp(y0, 0, height - 1);
  const cy1 = clamp(y0 + 1, 0, height - 1);
  const row0 = cy0 * width;
  const row1 = cy1 * width;
  const i00 = row0 + cx0;
  const i10 = row0 + cx1;
  const i01 = row1 + cx0;
  const i11 = row1 + cx1;

  // Elevation corners are kept for the north-west hillshade gradient.
  const e00 = elevationField[i00] / 255;
  const e10 = elevationField[i10] / 255;
  const e01 = elevationField[i01] / 255;
  const e11 = elevationField[i11] / 255;
  const et = e00 + (e10 - e00) * tx;
  const eb = e01 + (e11 - e01) * tx;
  const elevation = et + (eb - et) * ty;

  const m00 = moistureField[i00];
  const mt = m00 + (moistureField[i10] - m00) * tx;
  const mb = moistureField[i01] + (moistureField[i11] - moistureField[i01]) * tx;
  const moisture = (mt + (mb - mt) * ty) / 255;

  const f00 = fertilityField[i00];
  const ft = f00 + (fertilityField[i10] - f00) * tx;
  const fb = fertilityField[i01] + (fertilityField[i11] - fertilityField[i01]) * tx;
  const fertility = (ft + (fb - ft) * ty) / 255;

  const b00 = biomassField[i00];
  const bt = b00 + (biomassField[i10] - b00) * tx;
  const bb = biomassField[i01] + (biomassField[i11] - biomassField[i01]) * tx;
  const biomass = bt + (bb - bt) * ty;

  let heat = 0;
  if (heatField) {
    const h00 = heatField[i00];
    const ht = h00 + (heatField[i10] - h00) * tx;
    const hb = heatField[i01] + (heatField[i11] - heatField[i01]) * tx;
    heat = ht + (hb - ht) * ty;
  }

  const waterLevel = world.waterLevel;
  const water = elevation < waterLevel;
  const seed = world.seed >>> 0;
  const k = terrainGridScale(width, height);
  const px = Math.max(0, Math.min(width * k - 1, Math.floor(fx * k)));
  const py = Math.max(0, Math.min(height * k - 1, Math.floor(fy * k)));
  const capacity = capacityFrom(elevation, moisture, fertility, waterLevel);
  const cover = capacity > 0 ? clamp(biomass / capacity, 0, 1.2) : 0;

  let r;
  let g;
  let b;
  if (water) {
    const depth = clamp((waterLevel - elevation) / 0.28, 0, 1);
    const deep = palette.deep;
    const waterColor = palette.water;
    r = mixChannel(waterColor[0], deep[0], depth);
    g = mixChannel(waterColor[1], deep[1], depth);
    b = mixChannel(waterColor[2], deep[2], depth);

    // A thin, slightly broken foam band just inside the shoreline.
    const distance = waterLevel - elevation;
    if (distance < 0.034) {
      const band = (1 - distance / 0.034);
      const ripple = hashNoise(px >> 1, py, seed + 733);
      const foam = clamp(band * (0.55 + ripple * 0.65) - 0.12, 0, 0.78);
      if (foam > 0) {
        const fc = palette.foam;
        r = mixChannel(r, fc[0], foam);
        g = mixChannel(g, fc[1], foam);
        b = mixChannel(b, fc[2], foam);
      }
    }

    if (capacity > 0 && biomass > 0) {
      const algae = clamp(biomass / capacity, 0, 1) * 0.6;
      const a = palette.algae;
      r = mixChannel(r, a[0], algae);
      g = mixChannel(g, a[1], algae);
      b = mixChannel(b, a[2], algae);
    }

    const glint = (hashNoise(px, py, seed + 991) - 0.5) * 6;
    const waterShade = 0.95 + elevation * 0.12;
    r = r * waterShade + glint;
    g = g * waterShade + glint;
    b = b * waterShade + glint;
  } else {
    const temperature = (world.climate == null ? 18 : world.climate) + heat + (0.5 - elevation) * 8;
    let biome;
    if (elevation > MOUNTAIN_LEVEL) biome = 'rock';
    else if (temperature < 3.5) biome = 'tundra';
    else if (moisture < 54 / 255 && fertility < 74 / 255) biome = 'desert';
    else if (moisture > 156 / 255 && fertility > 152 / 255) biome = 'forest';
    else if (elevation < waterLevel + 0.045) biome = 'shore';
    else if (fertility < 70 / 255) biome = 'scrub';
    else biome = 'meadow';

    let base = palette[biome] || palette.meadow;
    r = base[0];
    g = base[1];
    b = base[2];
    let t;

    t = clamp(1 - moisture / (152 / 255), 0, 1) * 0.32;
    if (t > 0) {
      const s = palette.scrub;
      r = mixChannel(r, s[0], t);
      g = mixChannel(g, s[1], t);
      b = mixChannel(b, s[2], t);
    }
    if (fertility > 142 / 255 && moisture > 126 / 255) {
      const f = palette.forest;
      r = mixChannel(r, f[0], 0.34);
      g = mixChannel(g, f[1], 0.34);
      b = mixChannel(b, f[2], 0.34);
    }
    const shore = clamp(1 - Math.abs(elevation - waterLevel) / 0.06, 0, 1);
    if (shore > 0) {
      const s = palette.shore;
      t = shore * 0.56;
      r = mixChannel(r, s[0], t);
      g = mixChannel(g, s[1], t);
      b = mixChannel(b, s[2], t);
    }
    if (elevation > 0.69) {
      const s = palette.rock;
      t = clamp((elevation - 0.69) * 2.4, 0, 0.46);
      r = mixChannel(r, s[0], t);
      g = mixChannel(g, s[1], t);
      b = mixChannel(b, s[2], t);
    }

    // Vegetation is shown as deterministic sub-cell dots and grass tufts
    // whose density follows the bilinearly interpolated biomass.
    let h = Math.imul(px, 374761393) ^ Math.imul(py, 668265263) ^ Math.imul(seed, 2246822519);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    h ^= h >>> 16;
    const grainUnit = ((h >>> 16) & 0xffff) / 65536;
    if (cover > 0.02) {
      const tuft = hashNoise((px + 1) >> 1, (py + 1) >> 1, seed + 53);
      const speck = (h & 0xffff) / 65536;
      const blade = ((h >>> 8) & 0xffff) / 65536;
      const density = cover > 1 ? 1 : cover;
      const darkTuft = density * 0.46;
      if (tuft < darkTuft) {
        const s = palette.forest;
        t = 0.34 * (0.45 + density * 0.55);
        r = mixChannel(r, s[0], t);
        g = mixChannel(g, s[1], t);
        b = mixChannel(b, s[2], t);
      }
      if (speck > 1 - density * 0.34) {
        const s = palette.plant;
        t = 0.16 + density * 0.2;
        r = mixChannel(r, s[0], t);
        g = mixChannel(g, s[1], t);
        b = mixChannel(b, s[2], t);
      }
      if (blade > 1 - density * density * 0.24) {
        const s = palette.plantBright;
        t = 0.18 + density * 0.16;
        r = mixChannel(r, s[0], t);
        g = mixChannel(g, s[1], t);
        b = mixChannel(b, s[2], t);
      }
    }

    // North-west light: slopes rising toward the south-east face the light.
    const gx = (e10 - e00) * (1 - ty) + (e11 - e01) * ty;
    const gy = (e01 - e00) * (1 - tx) + (e11 - e10) * tx;
    const hill = clamp((gx + gy) * 2.4, -0.34, 0.34);
    let shade = 0.84 + elevation * 0.22 + hill;
    // Subtle ridged highlands keep mountain peaks readable.
    if (elevation > 0.69) {
      const ridge = (hashNoise((px + 1) >> 1, (py + 1) >> 1, seed + 211) - 0.5) * 0.14;
      shade += ridge * clamp((elevation - 0.69) * 5, 0, 1);
    }
    shade = clamp(shade, 0.64, 1.24);
    const grain = (grainUnit - 0.5) * 5;
    r = r * shade + grain;
    g = g * shade + grain;
    b = b * shade + grain;
  }

  if (heat > 0) {
    const t = (heat / 24) * 0.1;
    r = mixChannel(r, palette.heat[0], t);
    g = mixChannel(g, palette.heat[1], t);
    b = mixChannel(b, palette.heat[2], t);
  } else if (heat < 0) {
    const t = (-heat / 24) * 0.1;
    r = mixChannel(r, palette.cold[0], t);
    g = mixChannel(g, palette.cold[1], t);
    b = mixChannel(b, palette.cold[2], t);
  }

  const target = out || {};
  target.r = clamp(Math.round(r), 0, 255);
  target.g = clamp(Math.round(g), 0, 255);
  target.b = clamp(Math.round(b), 0, 255);
  target.water = water;
  return target;
}


// ---------------------------------------------------------------------------
// Fast full-image terrain paint
// ---------------------------------------------------------------------------

let paintCache = null;

function ensurePaintCache(width, height, k) {
  const outWidth = width * k;
  const outHeight = height * k;
  const rowCount = height * outWidth;
  if (!paintCache || paintCache.outWidth !== outWidth || paintCache.outHeight !== outHeight || paintCache.height !== height || paintCache.width !== width) {
    paintCache = {
      width,
      height,
      k,
      outWidth,
      outHeight,
      cx0: new Int32Array(outWidth),
      cx1: new Int32Array(outWidth),
      tx: new Float32Array(outWidth),
      rowE: new Float32Array(rowCount),
      rowM: new Float32Array(rowCount),
      rowF: new Float32Array(rowCount),
      rowB: new Float32Array(rowCount),
      rowH: new Float32Array(rowCount),
      rowGX: new Float32Array(rowCount),
    };
  }
  return paintCache;
}

/**
 * Converts a cell-space dirty rectangle (inclusive cells) to the output pixel
 * rectangle that needs repainting, including `margin` cells of dependency
 * bleed for bilinear fields, foam and hillshade.
 */
export function dirtyPixelRect(world, cellRect, margin = 1) {
  if (!cellRect) return null;
  const width = world.width;
  const height = world.height;
  const k = terrainGridScale(width, height);
  const minX = Math.max(0, Math.min(width - 1, Math.floor(Math.min(cellRect.minX, cellRect.maxX)) - margin));
  const maxX = Math.max(0, Math.min(width - 1, Math.ceil(Math.max(cellRect.minX, cellRect.maxX)) + margin));
  const minY = Math.max(0, Math.min(height - 1, Math.floor(Math.min(cellRect.minY, cellRect.maxY)) - margin));
  const maxY = Math.max(0, Math.min(height - 1, Math.ceil(Math.max(cellRect.minY, cellRect.maxY)) + margin));
  return {
    x: minX * k,
    y: minY * k,
    width: (maxX - minX + 1) * k,
    height: (maxY - minY + 1) * k,
  };
}

/**
 * Paints the terrain into an RGBA byte array of size (width*k) × (height*k),
 * using the same colour model as terrainColorAt. Pass an output-pixel `rect`
 * ({ x, y, width, height }) to paint only that region; omitted means full.
 */
export function paintTerrainImage(world, palette, data, rect = null) {
  const width = world.width;
  const height = world.height;
  const k = terrainGridScale(width, height);
  const cache = ensurePaintCache(width, height, k);
  const outWidth = cache.outWidth;
  const outHeight = cache.outHeight;
  const { cx0, cx1, tx, rowE, rowM, rowF, rowB, rowH, rowGX } = cache;

  const xStart = rect ? clamp(Math.floor(rect.x), 0, outWidth) : 0;
  const yStart = rect ? clamp(Math.floor(rect.y), 0, outHeight) : 0;
  const xEnd = rect ? clamp(Math.floor(rect.x + rect.width), 0, outWidth) : outWidth;
  const yEnd = rect ? clamp(Math.floor(rect.y + rect.height), 0, outHeight) : outHeight;
  if (xEnd <= xStart || yEnd <= yStart) {
    return { width: outWidth, height: outHeight, k, x: xStart, y: yStart, paintWidth: 0, paintHeight: 0 };
  }

  for (let sx = xStart; sx < xEnd; sx += 1) {
    const fx = (sx + 0.5) / k;
    const ux = fx - 0.5;
    const x0 = Math.floor(ux);
    cx0[sx] = clamp(x0, 0, width - 1);
    cx1[sx] = clamp(x0 + 1, 0, width - 1);
    tx[sx] = ux - x0;
  }

  const elevationField = world.elevation;
  const moistureField = world.moisture;
  const fertilityField = world.fertility;
  const biomassField = world.biomass;
  const heatField = world.heat || null;
  const inv255 = 1 / 255;

  const firstUy = (yStart + 0.5) / k - 0.5;
  const lastUy = (yEnd - 1 + 0.5) / k - 0.5;
  const rowStart = clamp(Math.floor(firstUy), 0, height - 1);
  const rowEnd = clamp(Math.floor(lastUy) + 1, 0, height - 1);
  for (let ry = rowStart; ry <= rowEnd; ry += 1) {
    const base = ry * width;
    const outBase = ry * outWidth;
    for (let sx = xStart; sx < xEnd; sx += 1) {
      const x0 = cx0[sx];
      const x1 = cx1[sx];
      const t = tx[sx];
      const i0 = base + x0;
      const i1 = base + x1;
      const e0 = elevationField[i0];
      const e1 = elevationField[i1];
      rowE[outBase + sx] = (e0 + (e1 - e0) * t) * inv255;
      rowGX[outBase + sx] = (e1 - e0) * inv255;
      const m0 = moistureField[i0];
      rowM[outBase + sx] = (m0 + (moistureField[i1] - m0) * t) * inv255;
      const f0 = fertilityField[i0];
      rowF[outBase + sx] = (f0 + (fertilityField[i1] - f0) * t) * inv255;
      const b0 = biomassField[i0];
      rowB[outBase + sx] = b0 + (biomassField[i1] - b0) * t;
      if (heatField) {
        const h0 = heatField[i0];
        rowH[outBase + sx] = h0 + (heatField[i1] - h0) * t;
      } else {
        rowH[outBase + sx] = 0;
      }
    }
  }

  const waterLevel = world.waterLevel;
  const climate = world.climate == null ? 18 : world.climate;
  const seed = world.seed >>> 0;
  const deep = palette.deep;
  const waterColor = palette.water;
  const algaeColor = palette.algae;
  const foamColor = palette.foam;
  const forestColor = palette.forest;
  const scrubColor = palette.scrub;
  const shoreColor = palette.shore;
  const rockColor = palette.rock;
  const plantColor = palette.plant;
  const plantBright = palette.plantBright;
  const heatColor = palette.heat;
  const coldColor = palette.cold;
  const desertColor = palette.desert;
  const tundraColor = palette.tundra;
  const meadowColor = palette.meadow;

  const packed = LITTLE_ENDIAN && (data.byteLength % 4 === 0) && data.byteOffset % 4 === 0;
  const packed32 = packed ? new Uint32Array(data.buffer, data.byteOffset, data.byteLength >> 2) : null;
  for (let sy = yStart; sy < yEnd; sy += 1) {
    const fy = (sy + 0.5) / k;
    const uy = fy - 0.5;
    const y0 = Math.floor(uy);
    const ty = uy - y0;
    const cy0 = clamp(y0, 0, height - 1);
    const cy1 = clamp(y0 + 1, 0, height - 1);
    const baseA = cy0 * outWidth;
    const baseB = cy1 * outWidth;
    const hasNextRow = cy1 !== cy0;
    let offset = (sy * outWidth + xStart) * 4;
    for (let sx = xStart; sx < xEnd; sx += 1) {
      const ia = baseA + sx;
      const ib = baseB + sx;
      const eA = rowE[ia];
      const eB = rowE[ib];
      const elevation = eA + (eB - eA) * ty;
      const mA = rowM[ia];
      const moisture = mA + (rowM[ib] - mA) * ty;
      const fA = rowF[ia];
      const fertility = fA + (rowF[ib] - fA) * ty;
      const bA = rowB[ia];
      const biomass = bA + (rowB[ib] - bA) * ty;
      const hA = rowH[ia];
      const heat = hA + (rowH[ib] - hA) * ty;

      const px = sx;
      const py = sy;
      const capacity = capacityFrom(elevation, moisture, fertility, waterLevel);
      const water = elevation < waterLevel;

      let r;
      let g;
      let b;
      if (water) {
        const depth = clamp((waterLevel - elevation) / 0.28, 0, 1);
        r = waterColor[0] + (deep[0] - waterColor[0]) * depth;
        g = waterColor[1] + (deep[1] - waterColor[1]) * depth;
        b = waterColor[2] + (deep[2] - waterColor[2]) * depth;
        const distance = waterLevel - elevation;
        let h = Math.imul(px >> 1, 374761393) ^ Math.imul(py, 668265263) ^ Math.imul(seed + 733, 2246822519);
        h = Math.imul(h ^ (h >>> 13), 1274126177);
        const ripple = ((h ^ (h >>> 16)) >>> 0) / 4294967296;
        if (distance < 0.034) {
          const band = 1 - distance / 0.034;
          const foam = clamp(band * (0.55 + ripple * 0.65) - 0.12, 0, 0.78);
          if (foam > 0) {
            r += (foamColor[0] - r) * foam;
            g += (foamColor[1] - g) * foam;
            b += (foamColor[2] - b) * foam;
          }
        }
        if (capacity > 0 && biomass > 0) {
          const algae = clamp(biomass / capacity, 0, 1) * 0.6;
          r += (algaeColor[0] - r) * algae;
          g += (algaeColor[1] - g) * algae;
          b += (algaeColor[2] - b) * algae;
        }
        let hg = Math.imul(px, 374761393) ^ Math.imul(py, 668265263) ^ Math.imul(seed + 991, 2246822519);
        hg = Math.imul(hg ^ (hg >>> 13), 1274126177);
        const glint = (((hg ^ (hg >>> 16)) >>> 0) / 4294967296 - 0.5) * 6;
        const waterShade = 0.95 + elevation * 0.12;
        r = r * waterShade + glint;
        g = g * waterShade + glint;
        b = b * waterShade + glint;
      } else {
        const temperature = climate + heat + (0.5 - elevation) * 8;
        let base;
        if (elevation > MOUNTAIN_LEVEL) base = rockColor;
        else if (temperature < 3.5) base = tundraColor;
        else if (moisture < 54 * inv255 && fertility < 74 * inv255) base = desertColor;
        else if (moisture > 156 * inv255 && fertility > 152 * inv255) base = forestColor;
        else if (elevation < waterLevel + 0.045) base = shoreColor;
        else if (fertility < 70 * inv255) base = scrubColor;
        else base = meadowColor;
        r = base[0];
        g = base[1];
        b = base[2];
        let t = clamp(1 - moisture * (255 / 152), 0, 1) * 0.32;
        if (t > 0) {
          r += (scrubColor[0] - r) * t;
          g += (scrubColor[1] - g) * t;
          b += (scrubColor[2] - b) * t;
        }
        if (fertility > 142 * inv255 && moisture > 126 * inv255) {
          r += (forestColor[0] - r) * 0.34;
          g += (forestColor[1] - g) * 0.34;
          b += (forestColor[2] - b) * 0.34;
        }
        const shore = clamp(1 - Math.abs(elevation - waterLevel) / 0.06, 0, 1);
        if (shore > 0) {
          t = shore * 0.56;
          r += (shoreColor[0] - r) * t;
          g += (shoreColor[1] - g) * t;
          b += (shoreColor[2] - b) * t;
        }
        if (elevation > 0.69) {
          t = clamp((elevation - 0.69) * 2.4, 0, 0.46);
          r += (rockColor[0] - r) * t;
          g += (rockColor[1] - g) * t;
          b += (rockColor[2] - b) * t;
        }
        const cover = capacity > 0 ? clamp(biomass / capacity, 0, 1.2) : 0;
        let h = Math.imul(px, 374761393) ^ Math.imul(py, 668265263) ^ Math.imul(seed, 2246822519);
        h = Math.imul(h ^ (h >>> 13), 1274126177);
        h ^= h >>> 16;
        const grain = ((h >>> 16) & 0xffff) / 65536 - 0.5;
        if (cover > 0.02) {
          let ht = Math.imul((px + 1) >> 1, 374761393) ^ Math.imul((py + 1) >> 1, 668265263) ^ Math.imul(seed + 53, 2246822519);
          ht = Math.imul(ht ^ (ht >>> 13), 1274126177);
          const tuft = ((ht ^ (ht >>> 16)) >>> 0) / 4294967296;
          const speck = (h & 0xffff) / 65536;
          const blade = ((h >>> 8) & 0xffff) / 65536;
          const density = cover > 1 ? 1 : cover;
          const darkTuft = density * 0.46;
          if (tuft < darkTuft) {
            t = 0.34 * (0.45 + density * 0.55);
            r += (forestColor[0] - r) * t;
            g += (forestColor[1] - g) * t;
            b += (forestColor[2] - b) * t;
          }
          if (speck > 1 - density * 0.34) {
            t = 0.16 + density * 0.2;
            r += (plantColor[0] - r) * t;
            g += (plantColor[1] - g) * t;
            b += (plantColor[2] - b) * t;
          }
          if (blade > 1 - density * density * 0.24) {
            t = 0.18 + density * 0.16;
            r += (plantBright[0] - r) * t;
            g += (plantBright[1] - g) * t;
            b += (plantBright[2] - b) * t;
          }
        }
        const gx = rowGX[ia] + (rowGX[ib] - rowGX[ia]) * ty;
        const gy = hasNextRow ? eB - eA : 0;
        const hill = clamp((gx + gy) * 2.4, -0.34, 0.34);
        let shade = 0.84 + elevation * 0.22 + hill;
        if (elevation > 0.69) {
          let hr = Math.imul((px + 1) >> 1, 374761393) ^ Math.imul((py + 1) >> 1, 668265263) ^ Math.imul(seed + 211, 2246822519);
          hr = Math.imul(hr ^ (hr >>> 13), 1274126177);
          const ridge = ((((hr ^ (hr >>> 16)) >>> 0) / 4294967296) - 0.5) * 0.14;
          shade += ridge * clamp((elevation - 0.69) * 5, 0, 1);
        }
        shade = clamp(shade, 0.64, 1.24);
        const g5 = grain * 5;
        r = r * shade + g5;
        g = g * shade + g5;
        b = b * shade + g5;
      }

      if (heat > 0) {
        const t = (heat / 24) * 0.1;
        r += (heatColor[0] - r) * t;
        g += (heatColor[1] - g) * t;
        b += (heatColor[2] - b) * t;
      } else if (heat < 0) {
        const t = (-heat / 24) * 0.1;
        r += (coldColor[0] - r) * t;
        g += (coldColor[1] - g) * t;
        b += (coldColor[2] - b) * t;
      }

      if (packed) {
        const rr = r < 0 ? 0 : r > 255 ? 255 : (r + 0.5) | 0;
        const gg = g < 0 ? 0 : g > 255 ? 255 : (g + 0.5) | 0;
        const bb = b < 0 ? 0 : b > 255 ? 255 : (b + 0.5) | 0;
        packed32[offset >> 2] = 0xff000000 | (bb << 16) | (gg << 8) | rr;
      } else {
        data[offset] = r;
        data[offset + 1] = g;
        data[offset + 2] = b;
        data[offset + 3] = 255;
      }
      offset += 4;
    }
  }
  return { width: outWidth, height: outHeight, k, x: xStart, y: yStart, paintWidth: xEnd - xStart, paintHeight: yEnd - yStart };
}
