/**
 * Pocket Sandbox — pixel renderer.
 *
 * The simulation is drawn into a small ImageData buffer with a Uint32 view and
 * then scaled to the screen with image smoothing off. That keeps the pixel-art
 * look and makes 30–50k cells cheap to paint. No DOM is touched by the color
 * helpers, so the visualization modes are testable.
 */

import {
  COLD,
  ELECTRICITY,
  EMPTY,
  FIRE,
  HEAT,
  LAVA,
  MATERIALS,
  VOID,
  WATER,
} from './materials.js';

export const MODES = Object.freeze(['normal', 'temperature', 'density', 'electric']);
export const MODE_IDS = MODES;

const pack = (r, g, b) =>
  (255 << 24) | ((Math.max(0, Math.min(255, Math.round(b))) & 255) << 16) | ((Math.max(0, Math.min(255, Math.round(g))) & 255) << 8) | (Math.max(0, Math.min(255, Math.round(r))) & 255);

export function unpack(color) {
  return {
    r: color & 255,
    g: (color >>> 8) & 255,
    b: (color >>> 16) & 255,
    a: (color >>> 24) & 255,
  };
}

function mix(a, b, t) {
  const ar = a[0];
  const ag = a[1];
  const ab = a[2];
  return pack(ar + (b[0] - ar) * t, ag + (b[1] - ag) * t, ab + (b[2] - ab) * t);
}

function mixColor(a, b, t) {
  const ar = a & 255;
  const ag = (a >>> 8) & 255;
  const ab = (a >>> 16) & 255;
  const br = b & 255;
  const bg = (b >>> 8) & 255;
  const bb = (b >>> 16) & 255;
  return pack(ar + (br - ar) * t, ag + (bg - ag) * t, ab + (bb - ab) * t);
}

/** 16 subtle variants per material, precomputed once. */
export const PALETTE = (() => {
  return MATERIALS.map((entry) => {
    const colors = new Uint32Array(16);
    for (let v = 0; v < 16; v += 1) {
      const t = 0.04 + (v / 15) * 0.27;
      colors[v] = mix(entry.base, entry.shine, t);
    }
    return colors;
  });
})();

export const DIM_PALETTE = (() => {
  return MATERIALS.map((entry) => {
    const colors = new Uint32Array(16);
    for (let v = 0; v < 16; v += 1) {
      const base = PALETTE[entry.id][v];
      const r = (base & 255) * 0.2;
      const g = ((base >>> 8) & 255) * 0.2;
      const b = ((base >>> 16) & 255) * 0.3;
      colors[v] = pack(r, g, b);
    }
    return colors;
  });
})();

const FIRE_RAMP = [
  pack(255, 245, 185),
  pack(255, 222, 118),
  pack(255, 185, 64),
  pack(252, 143, 39),
  pack(238, 99, 27),
  pack(204, 63, 25),
  pack(153, 42, 32),
  pack(98, 28, 30),
].map((value) => value);

const LAVA_RAMP = [
  pack(255, 235, 147),
  pack(255, 202, 91),
  pack(255, 160, 52),
  pack(240, 112, 29),
  pack(207, 72, 20),
  pack(163, 45, 18),
  pack(117, 31, 17),
].map((value) => value);

const ELECTRIC_RAMP = [
  pack(245, 255, 255),
  pack(196, 249, 255),
  pack(132, 230, 255),
  pack(85, 195, 255),
  pack(54, 153, 227),
];

const COLD_RAMP = [
  pack(232, 251, 255),
  pack(191, 236, 255),
  pack(146, 213, 255),
  pack(102, 186, 250),
  pack(72, 146, 228),
];

const HEAT_RAMP = [
  pack(255, 241, 179),
  pack(255, 204, 111),
  pack(255, 153, 74),
  pack(235, 97, 55),
  pack(188, 58, 42),
];

export function temperatureColor(temp) {
  const t = Math.max(0, Math.min(1, (temp + 80) / 1100));
  if (t < 0.18) return mixColor(pack(31, 48, 112), pack(71, 152, 224), t / 0.18);
  if (t < 0.32) return mixColor(pack(71, 152, 224), pack(79, 220, 213), (t - 0.18) / 0.14);
  if (t < 0.5) return mixColor(pack(79, 220, 213), pack(255, 226, 130), (t - 0.32) / 0.18);
  if (t < 0.72) return mixColor(pack(255, 226, 130), pack(255, 120, 50), (t - 0.5) / 0.22);
  return mixColor(pack(255, 120, 50), pack(255, 250, 236), (t - 0.72) / 0.28);
}

export function densityColor(density) {
  const t = Math.max(0, Math.min(1, density / 100));
  if (t < 0.35) return mixColor(pack(34, 27, 86), pack(54, 137, 176), t / 0.35);
  if (t < 0.7) return mixColor(pack(54, 137, 176), pack(100, 210, 155), (t - 0.35) / 0.35);
  return mixColor(pack(100, 210, 155), pack(255, 226, 128), (t - 0.7) / 0.3);
}

const TEMP_LUT = (() => {
  const lut = new Uint32Array(256);
  for (let i = 0; i < 256; i += 1) lut[i] = temperatureColor(-80 + (i / 255) * 1100);
  return lut;
})();

const DENSITY_LUT = (() => {
  const lut = new Uint32Array(101);
  for (let i = 0; i <= 100; i += 1) lut[i] = densityColor(i);
  return lut;
})();

export function buildBackground(width, height) {
  const pixels = new Uint32Array(width * height);
  const cx = (width - 1) / 2;
  const cy = (height - 1) / 2;
  const radius = Math.sqrt(cx * cx + cy * cy) || 1;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const i = y * width + x;
      const dx = (x - cx) / radius;
      const dy = (y - cy) / radius;
      const vignette = Math.min(1, Math.sqrt(dx * dx + dy * dy));
      const noise = ((Math.imul(i ^ 0x9e3779b9, 0x85ebca6b) >>> 24) & 3) - 1.5;
      const r = 6 + noise * 0.5 - vignette * 2.5;
      const g = 7 + noise * 0.6 - vignette * 2.2;
      const b = 11 + noise * 0.9 - vignette * 3;
      pixels[i] = pack(r, g, b);
    }
  }
  return pixels;
}

function burningColor(id, life, tint, time, base) {
  const material = MATERIALS[id];
  if (!material.burnLife || life === 0) return base;
  const pulse = Math.sin((time * 0.018 + tint * 1.9 + id) * 0.8) * 0.12 + 0.88;
  const heat = Math.min(1, 0.35 + (1 - life / material.burnLife[1]) * 0.65);
  return mixColor(base, FIRE_RAMP[(tint + ((time * 0.02) | 0)) % FIRE_RAMP.length], heat * pulse * 0.9);
}

function normalColor(world, i, tint, time, palette) {
  const id = world.mat[i];
  const base = palette[id][tint];
  if (id === FIRE) {
    return FIRE_RAMP[(tint + ((time * 0.04) | 0) + (i & 3)) % FIRE_RAMP.length];
  }
  if (id === LAVA) {
    return LAVA_RAMP[(tint + ((time * 0.008 + (i % world.width) * 0.15) | 0)) % LAVA_RAMP.length];
  }
  if (id === ELECTRICITY) {
    return ELECTRIC_RAMP[(tint + ((time * 0.05) | 0)) % ELECTRIC_RAMP.length];
  }
  if (id === HEAT) {
    return HEAT_RAMP[(tint + ((time * 0.02) | 0)) % HEAT_RAMP.length];
  }
  if (id === COLD) {
    return COLD_RAMP[(tint + ((time * 0.02) | 0)) % COLD_RAMP.length];
  }
  if (id === WATER && ((i * 13 + ((time * 0.01) | 0)) & 31) === 0) {
    return palette[WATER][Math.min(15, tint + 6)];
  }
  let color = burningColor(id, world.life[i], tint, time, base);
  if (world.charge[i] > 20) {
    const glow = Math.min(1, world.charge[i] / 255) * 0.72;
    color = mixColor(color, ELECTRIC_RAMP[0], glow);
  }
  return color;
}

function electricColor(world, i, tint, time) {
  const id = world.mat[i];
  const charge = world.charge[i];
  if (charge > 0) {
    const intensity = Math.min(1, 0.25 + charge / 230);
    const pulse = 0.92 + Math.sin((time * 0.05 + i * 0.17) * 0.7) * 0.08;
    return mixColor(ELECTRIC_RAMP[3], ELECTRIC_RAMP[0], intensity * pulse);
  }
  const material = MATERIALS[id];
  if (material.electric > 0) {
    return mixColor(DIM_PALETTE[id][tint], ELECTRIC_RAMP[4], 0.28);
  }
  if (id === FIRE || id === HEAT) return mixColor(DIM_PALETTE[id][tint], HEAT_RAMP[3], 0.5);
  return DIM_PALETTE[id][tint];
}

/**
 * Paints a world into a Uint32 pixel buffer. `pixels` and `background` must be
 * world.width * world.height. The buffer is reused between frames to avoid
 * allocation in the render loop.
 */
/**
 * A second, mostly transparent buffer for the CSS bloom layer. Only things
 * that actually emit light or carry a charge contribute, so trees and sand do
 * not get a neon halo just for being bright.
 */
export function paintGlow(world, time, pixels) {
  const size = world.width * world.height;
  if (pixels.length !== size) throw new Error('Glow buffer does not match the world.');
  pixels.fill(0);
  for (let i = 0; i < size; i += 1) {
    const id = world.mat[i];
    if (id === EMPTY) continue;
    if (id === FIRE) {
      pixels[i] = FIRE_RAMP[(world.tint[i] + ((time * 0.04) | 0) + (i & 3)) % FIRE_RAMP.length];
    } else if (id === LAVA) {
      pixels[i] = LAVA_RAMP[(world.tint[i] + ((time * 0.008 + (i % world.width) * 0.15) | 0)) % LAVA_RAMP.length];
    } else if (id === ELECTRICITY) {
      pixels[i] = ELECTRIC_RAMP[0];
    } else if (id === HEAT) {
      pixels[i] = HEAT_RAMP[1];
    } else if (id === COLD) {
      pixels[i] = mixColor(COLD_RAMP[3], COLD_RAMP[0], 0.3);
    } else if (world.charge[i] > 20) {
      pixels[i] = ELECTRIC_RAMP[2];
    } else {
      const material = MATERIALS[id];
      if (material.burnLife && world.life[i] > 0) pixels[i] = FIRE_RAMP[3];
    }
  }
  return pixels;
}

export function paintWorld(world, mode, time, pixels, background = null) {
  const size = world.width * world.height;
  if (pixels.length !== size) throw new Error('Pixel buffer does not match the world.');
  if (background && background.length === size) pixels.set(background);
  else pixels.fill(pack(7, 8, 12));
  if (mode === 'temperature') {
    for (let i = 0; i < size; i += 1) {
      if (world.mat[i] === EMPTY) continue;
      const index = Math.max(0, Math.min(255, Math.round(((world.temp[i] + 80) / 1100) * 255)));
      pixels[i] = TEMP_LUT[index];
    }
    return pixels;
  }
  if (mode === 'density') {
    for (let i = 0; i < size; i += 1) {
      const id = world.mat[i];
      if (id === EMPTY) continue;
      pixels[i] = DENSITY_LUT[MATERIALS[id].density];
    }
    return pixels;
  }
  if (mode === 'electric') {
    for (let i = 0; i < size; i += 1) {
      if (world.mat[i] === EMPTY) continue;
      pixels[i] = electricColor(world, i, world.tint[i], time);
    }
    return pixels;
  }
  for (let i = 0; i < size; i += 1) {
    const id = world.mat[i];
    if (id === EMPTY) continue;
    if (id === VOID) {
      // A rim of violet so a black hole still reads on a black canvas.
      const tint = world.tint[i];
      const pulse = 0.8 + Math.sin((time * 0.006 + i) * 0.4) * 0.2;
      pixels[i] = mixColor(PALETTE[VOID][tint], pack(86, 39, 127), pulse);
      continue;
    }
    pixels[i] = normalColor(world, i, world.tint[i], time, PALETTE);
  }
  return pixels;
}

/**
 * DOM renderer. One low-resolution offscreen canvas is scaled into the visible
 * canvas and the glow canvas; CSS blurs the glow. Pointer drawing is handled by
 * app.js on a separate layers so this class stays rendering-only.
 */
export function createRenderer({ canvas, glow, preview }) {
  const off = document.createElement('canvas');
  const offCtx = off.getContext('2d', { alpha: false, willReadFrequently: false });
  const glowOff = document.createElement('canvas');
  const glowOffCtx = glowOff.getContext('2d', { alpha: true });
  const ctx = canvas.getContext('2d', { alpha: false });
  const glowCtx = glow.getContext('2d', { alpha: true });
  const previewCtx = preview.getContext('2d');
  let world = null;
  let image = null;
  let pixels = null;
  let glowImage = null;
  let glowPixels = null;
  let background = null;
  let cssWidth = 0;
  let cssHeight = 0;
  let dpr = 1;
  let lastMode = null;

  function setWorld(nextWorld) {
    world = nextWorld;
    off.width = world.width;
    off.height = world.height;
    glowOff.width = world.width;
    glowOff.height = world.height;
    image = offCtx.createImageData(world.width, world.height);
    pixels = new Uint32Array(image.data.buffer);
    glowImage = glowOffCtx.createImageData(world.width, world.height);
    glowPixels = new Uint32Array(glowImage.data.buffer);
    background = buildBackground(world.width, world.height);
    lastMode = null;
  }

  function resize(width, height, ratio = 1) {
    cssWidth = Math.max(1, width);
    cssHeight = Math.max(1, height);
    dpr = Math.max(1, Math.min(3, ratio || 1));
    const w = Math.max(1, Math.round(cssWidth * dpr));
    const h = Math.max(1, Math.round(cssHeight * dpr));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
      glow.width = w;
      glow.height = h;
      preview.width = w;
      preview.height = h;
    }
    ctx.imageSmoothingEnabled = false;
    glowCtx.imageSmoothingEnabled = false;
    previewCtx.imageSmoothingEnabled = false;
  }

  function draw(mode = 'normal', time = 0) {
    if (!world) return;
    paintWorld(world, mode, time, pixels, background);
    offCtx.putImageData(image, 0, 0);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(off, 0, 0, canvas.width, canvas.height);
    paintGlow(world, time, glowPixels);
    glowOffCtx.putImageData(glowImage, 0, 0);
    glowCtx.clearRect(0, 0, glow.width, glow.height);
    glowCtx.imageSmoothingEnabled = false;
    glowCtx.drawImage(glowOff, 0, 0, glow.width, glow.height);
    lastMode = mode;
  }

  function drawPreview(target, previewWorld, mode = 'normal', time = 0, fit = 'contain') {
    const width = target.width;
    const height = target.height;
    if (width < 1 || height < 1) return;
    const temp = document.createElement('canvas');
    temp.width = previewWorld.width;
    temp.height = previewWorld.height;
    const tempCtx = temp.getContext('2d');
    const imageData = tempCtx.createImageData(previewWorld.width, previewWorld.height);
    const buffer = new Uint32Array(imageData.data.buffer);
    paintWorld(previewWorld, mode, time, buffer, buildBackground(previewWorld.width, previewWorld.height));
    tempCtx.putImageData(imageData, 0, 0);
    const context = target.getContext('2d');
    context.imageSmoothingEnabled = false;
    context.clearRect(0, 0, width, height);
    const fitMode = typeof fit === 'object' && fit ? fit.mode || 'contain' : fit;
    const focusY = typeof fit === 'object' && fit && Number.isFinite(fit.focusY) ? fit.focusY : 0.5;
    const scale = fitMode === 'cover' ? Math.max(width / temp.width, height / temp.height) : Math.min(width / temp.width, height / temp.height);
    const drawWidth = temp.width * scale;
    const drawHeight = temp.height * scale;
    const x = (width - drawWidth) / 2;
    const y = fitMode === 'cover' ? (height - drawHeight) * focusY : (height - drawHeight) / 2;
    context.drawImage(temp, x, y, drawWidth, drawHeight);
  }

  function clear() {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    glowCtx.clearRect(0, 0, glow.width, glow.height);
    previewCtx.clearRect(0, 0, preview.width, preview.height);
  }

  function snapshot() {
    return canvas;
  }

  return {
    setWorld,
    resize,
    draw,
    drawPreview,
    clear,
    snapshot,
    get mode() {
      return lastMode;
    },
    get cssWidth() {
      return cssWidth;
    },
    get cssHeight() {
      return cssHeight;
    },
    destroy() {
      world = null;
      image = null;
      pixels = null;
      glowImage = null;
      glowPixels = null;
      background = null;
      off.width = 0;
      off.height = 0;
      glowOff.width = 0;
      glowOff.height = 0;
    },
  };
}
