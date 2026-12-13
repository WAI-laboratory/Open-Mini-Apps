/**
 * Fluid Playground — worlds, palettes, quality profiles and color helpers.
 *
 * The fluid engine is adapted from Pavel Dobryakov's MIT-licensed
 * WebGL-Fluid-Simulation (see THIRD_PARTY_NOTICES.txt). Everything in this
 * module is plain data and pure math so it can be tested without a DOM.
 */

export const MODE_IDS = ['touch', 'ambient', 'burst', 'flow', 'symmetry'];
export const QUALITY_IDS = ['low', 'balanced', 'high'];
export const SYMMETRY_IDS = ['x', 'y', 'both'];

/** Numeric limits for every saved or user-edited setting. */
export const LIMITS = Object.freeze({
  brush: [0.06, 0.6],
  force: [1200, 12000],
  swirl: [0, 80],
  velocityFade: [0, 3],
  colorFade: [0, 2.5],
  pressure: [0, 1],
  bloom: [0, 1.8],
  bloomThreshold: [0.15, 0.9],
  speed: [0.4, 1.8],
  stars: [0, 1],
  vignette: [0, 1],
});

export const MAX_PALETTE = 7;
export const MIN_PALETTE = 2;

/** Background choices offered in Settings. `name` keys live in strings.js. */
export const BACKGROUNDS = Object.freeze([
  { id: 'midnight', color: '#03060f', companion: '#071226' },
  { id: 'abyss', color: '#010914', companion: '#021b2e' },
  { id: 'plum', color: '#08030f', companion: '#150a24' },
  { id: 'ember', color: '#0c0200', companion: '#260800' },
  { id: 'espresso', color: '#0b0704', companion: '#1a1007' },
  { id: 'slate', color: '#0a0d14', companion: '#161c28' },
  { id: 'cream', color: '#f1eadf', companion: '#e7ddcd' },
  { id: 'paper', color: '#f7f4ee', companion: '#ebe5d9' },
]);

const AURORA = {
  palette: ['#34f5c5', '#38bdf8', '#8b5cf6', '#22d3ee', '#e879f9'],
  background: '#03060f',
  background2: '#071226',
  brush: 0.23,
  force: 5600,
  swirl: 32,
  velocityFade: 0.12,
  colorFade: 0.18,
  pressure: 0.8,
  bloom: 0.78,
  bloomThreshold: 0.52,
  speed: 1,
  rainbow: false,
  stars: 0.25,
  vignette: 0.4,
};

const NEBULA = {
  palette: ['#c084fc', '#f472b6', '#818cf8', '#fb7185', '#a78bfa'],
  background: '#08030f',
  background2: '#150a24',
  brush: 0.38,
  force: 4200,
  swirl: 16,
  velocityFade: 0.35,
  colorFade: 0.38,
  pressure: 0.72,
  bloom: 0.78,
  bloomThreshold: 0.45,
  speed: 0.85,
  rainbow: false,
  stars: 0.5,
  vignette: 0.55,
};

const LAVA = {
  palette: ['#ff4d1a', '#ff8a00', '#ffc300', '#ff2d55', '#ffe066'],
  background: '#0c0200',
  background2: '#260800',
  brush: 0.27,
  force: 6200,
  swirl: 20,
  velocityFade: 0.45,
  colorFade: 0.55,
  pressure: 0.78,
  bloom: 0.95,
  bloomThreshold: 0.45,
  speed: 0.95,
  rainbow: false,
  stars: 0,
  vignette: 0.5,
};

const OCEAN = {
  palette: ['#0ea5e9', '#06b6d4', '#2dd4bf', '#3b82f6', '#a5f3fc'],
  background: '#010914',
  background2: '#021b2e',
  brush: 0.28,
  force: 4800,
  swirl: 10,
  velocityFade: 0.25,
  colorFade: 0.55,
  pressure: 0.85,
  bloom: 0.6,
  bloomThreshold: 0.55,
  speed: 0.8,
  rainbow: false,
  stars: 0.12,
  vignette: 0.35,
};

const RAINBOW = {
  palette: ['#ff3b5c', '#ff9f1c', '#ffe14d', '#4ade80', '#22d3ee', '#6366f1', '#e879f9'],
  background: '#05040a',
  background2: '#0b0716',
  brush: 0.18,
  force: 6400,
  swirl: 42,
  velocityFade: 0.16,
  colorFade: 0.32,
  pressure: 0.8,
  bloom: 1.05,
  bloomThreshold: 0.44,
  speed: 1.1,
  rainbow: true,
  stars: 0.15,
  vignette: 0.35,
};

const INK = {
  palette: ['#0a0b0f', '#151823', '#20222b', '#2b2530', '#101820'],
  background: '#f4f0e7',
  background2: '#ece5d8',
  brush: 0.2,
  force: 3400,
  swirl: 10,
  velocityFade: 0.45,
  colorFade: 0.18,
  pressure: 0.9,
  bloom: 0.08,
  bloomThreshold: 0.85,
  speed: 0.68,
  rainbow: false,
  stars: 0,
  vignette: 0.08,
};

const CYBERPUNK = {
  palette: ['#ff2bd6', '#00eaff', '#8b3dff', '#ffe600', '#ff5c00'],
  background: '#05010c',
  background2: '#0c0320',
  brush: 0.18,
  force: 6800,
  swirl: 48,
  velocityFade: 0.2,
  colorFade: 0.35,
  pressure: 0.8,
  bloom: 1.1,
  bloomThreshold: 0.45,
  speed: 1.15,
  rainbow: false,
  stars: 0.1,
  vignette: 0.3,
};

const GALAXY = {
  palette: ['#93c5fd', '#818cf8', '#7c3aed', '#e879f9', '#22d3ee'],
  background: '#01010a',
  background2: '#050218',
  brush: 0.19,
  force: 3800,
  swirl: 55,
  velocityFade: 0.06,
  colorFade: 0.3,
  pressure: 0.8,
  bloom: 0.82,
  bloomThreshold: 0.42,
  speed: 0.85,
  rainbow: false,
  stars: 1,
  vignette: 0.5,
};

const PASTEL = {
  palette: ['#f472b6', '#c084fc', '#6ee7b7', '#fcd34d', '#60a5fa'],
  background: '#171122',
  background2: '#241a34',
  brush: 0.32,
  force: 3600,
  swirl: 14,
  velocityFade: 0.3,
  colorFade: 0.45,
  pressure: 0.7,
  bloom: 0.8,
  bloomThreshold: 0.45,
  speed: 0.65,
  rainbow: false,
  stars: 0.2,
  vignette: 0.25,
};

const GOLD = {
  palette: ['#ffd166', '#e8a91c', '#ffe08a', '#b7791f', '#ffbe0b'],
  background: '#060402',
  background2: '#140d03',
  brush: 0.21,
  force: 5200,
  swirl: 26,
  velocityFade: 0.28,
  colorFade: 0.42,
  pressure: 0.8,
  bloom: 0.8,
  bloomThreshold: 0.48,
  speed: 0.9,
  rainbow: false,
  stars: 0.2,
  vignette: 0.55,
};

/** The ten hand-tuned worlds. `seed` picks a composition in seedSplats(). */
export const BUILTIN_PRESETS = Object.freeze([
  { id: 'aurora', seed: 'aurora', look: AURORA },
  { id: 'nebula', seed: 'nebula', look: NEBULA },
  { id: 'lava', seed: 'lava', look: LAVA },
  { id: 'ocean', seed: 'ocean', look: OCEAN },
  { id: 'rainbow', seed: 'rainbow', look: RAINBOW },
  { id: 'ink', seed: 'ink', look: INK },
  { id: 'cyberpunk', seed: 'cyberpunk', look: CYBERPUNK },
  { id: 'galaxy', seed: 'galaxy', look: GALAXY },
  { id: 'pastel', seed: 'pastel', look: PASTEL },
  { id: 'gold', seed: 'gold', look: GOLD },
]);

export const DEFAULT_PRESET_ID = 'aurora';
export const DEFAULT_LOOK = AURORA;
export const MAX_CUSTOM_PRESETS = 24;

/** Settings shown for every control, in the order Settings lists them. */
export const LOOK_FIELDS = Object.freeze([
  'palette',
  'background',
  'background2',
  'brush',
  'force',
  'swirl',
  'velocityFade',
  'colorFade',
  'pressure',
  'bloom',
  'bloomThreshold',
  'speed',
  'rainbow',
  'stars',
  'vignette',
]);

export const DEFAULT_SETTINGS = Object.freeze({
  ...DEFAULT_LOOK,
  palette: [...DEFAULT_LOOK.palette],
  presetId: DEFAULT_PRESET_ID,
  mode: 'ambient',
  symmetry: 'x',
  quality: 'balanced',
});

/** Quality is about resolution, not color: each step lowers the cost. */
export const QUALITY_PROFILES = Object.freeze({
  low: { sim: 64, dye: 288, pressureIterations: 10, bloomIterations: 3, bloomResolution: 128, dprCap: 1.25 },
  balanced: { sim: 96, dye: 512, pressureIterations: 16, bloomIterations: 4, bloomResolution: 192, dprCap: 1.5 },
  high: { sim: 144, dye: 768, pressureIterations: 20, bloomIterations: 6, bloomResolution: 256, dprCap: 2 },
});

export const MAX_CANVAS_PIXELS = 2_800_000;

export function clamp(value, min, max) {
  const number = Number(value);
  if (!Number.isFinite(number)) return min;
  return Math.min(max, Math.max(min, number));
}

export function isHexColor(value) {
  return typeof value === 'string' && /^#[0-9a-fA-F]{6}$/.test(value);
}

export function hexToRgb(hex) {
  if (!isHexColor(hex)) return null;
  return [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)];
}

/** [0..1, 0..1, 0..1] or null. */
export function hexToUnit(hex) {
  const rgb = hexToRgb(hex);
  return rgb ? rgb.map((channel) => channel / 255) : null;
}

export function rgbToHex(rgb) {
  if (!Array.isArray(rgb) || rgb.length < 3) return null;
  return `#${rgb
    .slice(0, 3)
    .map((channel) => Math.round(clamp(channel, 0, 255)).toString(16).padStart(2, '0'))
    .join('')}`;
}

/** Relative luminance (WCAG), 0..1. */
export function relativeLuminance(hex) {
  const rgb = hexToRgb(hex);
  if (!rgb) return 0;
  const [r, g, b] = rgb.map((channel) => {
    const value = channel / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function isLightColor(hex) {
  return relativeLuminance(hex) > 0.42;
}

/** A companion color for a gradient background, lightening or deepening it. */
export function companionColor(hex) {
  const rgb = hexToRgb(hex);
  if (!rgb) return '#071226';
  const light = isLightColor(hex);
  const amount = light ? -10 : 16;
  return rgbToHex(rgb.map((channel) => clamp(channel + amount, 0, 255)));
}

export function paletteGradient(colors, angle = 135) {
  const safe = (Array.isArray(colors) && colors.length ? colors : DEFAULT_LOOK.palette).filter(isHexColor);
  const stops = safe.length ? safe : DEFAULT_LOOK.palette;
  return `linear-gradient(${angle}deg, ${stops.join(', ')})`;
}

/** A layered CSS preview that suggests the fluid composition. */
export function presetPreview(preset) {
  const look = preset.look || preset;
  const colors = look.palette;
  const c1 = colors[0] || '#67e8f9';
  const c2 = colors[Math.min(1, colors.length - 1)] || c1;
  const c3 = colors[Math.min(2, colors.length - 1)] || c2;
  return [
    `radial-gradient(120% 90% at 18% 78%, ${c1}cc 0%, ${c1}00 58%)`,
    `radial-gradient(90% 110% at 78% 26%, ${c2}cc 0%, ${c2}00 62%)`,
    `radial-gradient(70% 70% at 62% 88%, ${c3}99 0%, ${c3}00 60%)`,
    `linear-gradient(150deg, ${look.background}, ${look.background2})`,
  ].join(', ');
}

/** CSS gradient for a small palette dot. */
export function swatchGradient(colors) {
  return paletteGradient(colors, 120);
}

function fract(value) {
  return value - Math.floor(value);
}

function smoothstep(value) {
  const t = clamp(value, 0, 1);
  return t * t * (3 - 2 * t);
}

export function hsvToRgb(h, s, v) {
  const hue = fract(h) * 6;
  const index = Math.floor(hue);
  const f = hue - index;
  const p = v * (1 - s);
  const q = v * (1 - f * s);
  const t = v * (1 - (1 - f) * s);
  switch (index % 6) {
    case 0:
      return [v, t, p];
    case 1:
      return [q, v, p];
    case 2:
      return [p, v, t];
    case 3:
      return [p, q, v];
    case 4:
      return [t, p, v];
    default:
      return [v, p, q];
  }
}

/**
 * A slowly drifting paint color from the active palette. Returns `[r, g, b]`
 * in 0..1 (unscaled). `seed` keeps each finger on its own path.
 */
export function colorAt(palette, time, seed = 0, rainbow = false) {
  const safe = Array.isArray(palette) ? palette.filter(isHexColor) : [];
  if (!safe.length) return [0.5, 0.8, 1];
  if (rainbow) return hsvToRgb(time * 0.055 + seed * 0.137, 0.82, 1);
  const phase = time * 0.085 + seed * 0.37;
  const n = safe.length;
  const index = Math.floor(phase * n) % n;
  const next = (index + 1) % n;
  const mix = smoothstep(fract(phase * n) * 1.35);
  const a = hexToUnit(safe[index]) || [0.5, 0.8, 1];
  const b = hexToUnit(safe[next]) || a;
  return a.map((channel, i) => channel + (b[i] - channel) * mix);
}

/** A stable pseudo-random generator, so seeded looks and tests repeat. */
export function createRng(seed = 1) {
  let state = (Number(seed) || 1) >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Rotates every palette color by a hue shift, keeping saturation/lightness. */
export function shiftPalette(palette, degrees) {
  return palette.map((hex) => {
    const rgb = hexToRgb(hex);
    if (!rgb) return hex;
    const [r, g, b] = rgb.map((c) => c / 255);
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    const lightness = (max + min) / 2;
    const delta = max - min;
    if (delta === 0) return hex;
    const s = lightness > 0.5 ? delta / (2 - max - min) : delta / (max + min);
    let h;
    if (max === r) h = (g - b) / delta + (g < b ? 6 : 0);
    else if (max === g) h = (b - r) / delta + 2;
    else h = (r - g) / delta + 4;
    h = fract(h / 6 + degrees / 360);
    const [nr, ng, nb] = hsvToRgb(h, s, lightness);
    return rgbToHex([nr * 255, ng * 255, nb * 255]);
  });
}

/** Pick a random background that suits a generated world. */
function randomBackground(rng, baseLook) {
  if (isLightColor(baseLook.background)) {
    const light = BACKGROUNDS.filter((background) => isLightColor(background.color));
    return light[Math.floor(rng() * light.length)] || BACKGROUNDS[0];
  }
  const dark = BACKGROUNDS.filter((background) => !isLightColor(background.color));
  return dark[Math.floor(rng() * dark.length)] || BACKGROUNDS[0];
}

/**
 * A generated world: a familiar preset's physics, a fresh palette and a new
 * background. It stays inside every limit, so it can be applied and saved.
 */
export function randomLook(rng = Math.random) {
  const base = BUILTIN_PRESETS[Math.floor(rng() * BUILTIN_PRESETS.length)] || BUILTIN_PRESETS[0];
  const baseLook = base.look;
  const light = isLightColor(baseLook.background);
  const palettePool = BUILTIN_PRESETS.filter((preset) => isLightColor(preset.look.background) === light);
  const source = (palettePool[Math.floor(rng() * palettePool.length)] || base).look;
  const hueShift = Math.round((rng() * 2 - 1) * 46);
  const palette = shiftPalette(source.palette, hueShift).slice(0, 3 + Math.floor(rng() * 4));
  const background = randomBackground(rng, baseLook);
  const jitter = (value, min, max, spread) => clamp(value * (1 + (rng() * 2 - 1) * spread), min, max);
  return {
    ...baseLook,
    palette,
    background: background.color,
    background2: background.companion,
    brush: jitter(baseLook.brush, ...LIMITS.brush, 0.22),
    force: Math.round(jitter(baseLook.force, ...LIMITS.force, 0.18)),
    swirl: Math.round(jitter(baseLook.swirl, ...LIMITS.swirl, 0.3)),
    velocityFade: jitter(baseLook.velocityFade, ...LIMITS.velocityFade, 0.25),
    colorFade: jitter(baseLook.colorFade, ...LIMITS.colorFade, 0.25),
    pressure: jitter(baseLook.pressure, ...LIMITS.pressure, 0.08),
    bloom: jitter(baseLook.bloom, ...LIMITS.bloom, 0.18),
    bloomThreshold: jitter(baseLook.bloomThreshold, ...LIMITS.bloomThreshold, 0.12),
    speed: jitter(baseLook.speed, ...LIMITS.speed, 0.12),
    rainbow: baseLook.rainbow,
    stars: rng() * 0.5,
    vignette: 0.25 + rng() * 0.3,
  };
}

function makeSplat(x, y, vx, vy, colorIndex, radius = 1, strength = 1) {
  return {
    x: clamp(x, 0.02, 0.98),
    y: clamp(y, 0.02, 0.98),
    vx,
    vy,
    colorIndex: Math.max(0, Math.round(colorIndex)),
    radius: clamp(radius, 0.3, 2.4),
    strength: clamp(strength, 0.2, 2),
  };
}

/**
 * The opening composition for a world. Positions are in texcoord space (y up);
 * velocities are fractions of the fluid force. Deterministic for a seeded rng.
 */
export function seedSplats(style, paletteLength = 5, rng = Math.random) {
  const colorCount = Math.max(1, paletteLength);
  const pick = (i) => i % colorCount;
  const out = [];
  const add = (...args) => out.push(makeSplat(...args));

  if (style === 'aurora') {
    const bands = [
      [0, 3],
      [1, 3],
      [2, 4],
    ];
    for (let band = 0; band < 3; band += 1) {
      for (let i = 0; i < 9; i += 1) {
        const x = 0.06 + (i / 8) * 0.88;
        const y = 0.56 + band * 0.12 + Math.sin(i * 0.7 + band) * 0.042;
        add(x, y, 0.008 + band * 0.0015, 0.005 + Math.cos(i * 0.85) * 0.004, pick(bands[band][i % 2]), 1.2, 1.28);
      }
    }
    for (let i = 0; i < 6; i += 1) {
      const x = 0.04 + (i / 5) * 0.48;
      const y = 0.3 + Math.sin(i * 0.9) * 0.035;
      add(x, y, 0.01, 0.004, pick(i % 2 === 0 ? 1 : 3), 1.05, 0.95);
    }
  } else if (style === 'nebula') {
    for (let i = 0; i < 14; i += 1) {
      const angle = rng() * Math.PI * 2;
      const radius = Math.sqrt(rng()) * 0.3;
      add(0.5 + Math.cos(angle) * radius, 0.52 + Math.sin(angle) * radius * 0.9, (rng() - 0.5) * 0.012, (rng() - 0.5) * 0.012, pick(Math.floor(i / 4) * 2 + (i % 2)), 1.4 + rng() * 0.8, 1.05 + rng() * 0.25);
    }
  } else if (style === 'lava') {
    for (let i = 0; i < 18; i += 1) {
      const hot = i % 5 === 0 ? 2 : i % 2 === 0 ? 0 : 1;
      add(0.08 + (i / 17) * 0.84, 0.04 + rng() * 0.23, (rng() - 0.5) * 0.012, 0.014 + rng() * 0.018, pick(hot), 0.75 + rng() * 0.5, 1.2);
    }
  } else if (style === 'ocean') {
    for (let band = 0; band < 3; band += 1) {
      for (let i = 0; i < 5; i += 1) {
        const x = 0.12 + (i / 4) * 0.76;
        const y = 0.3 + band * 0.2 + Math.sin(i + band * 2) * 0.035;
        add(x, y, band % 2 === 0 ? 0.018 : -0.014, Math.cos(i * 1.2) * 0.006, pick(i + band), 1.1, 1);
      }
    }
  } else if (style === 'rainbow') {
    for (let color = 0; color < 7; color += 1) {
      const angle = (color / 7) * Math.PI * 2 + 0.25;
      for (let ring = 0; ring < 3; ring += 1) {
        const radius = 0.13 + ring * 0.05;
        add(0.5 + Math.cos(angle) * radius, 0.5 + Math.sin(angle) * radius, Math.cos(angle) * 0.012, Math.sin(angle) * 0.012, pick(color), 0.9 + ring * 0.1, 1.8);
      }
    }
  } else if (style === 'ink') {
    for (let i = 0; i < 8; i += 1) {
      const x = 0.18 + (i % 4) * 0.21 + (rng() - 0.5) * 0.1;
      add(x, 0.06 + rng() * 0.16, (rng() - 0.5) * 0.01, 0.01 + rng() * 0.008, pick(i % 2), 1.15 + rng() * 0.35, 1);
    }
  } else if (style === 'cyberpunk') {
    const colors = [0, 1, 3];
    for (let i = 0; i < 24; i += 1) {
      const t = i / 23;
      const row = i % 3;
      add(
        0.04 + t * 0.92,
        0.14 + row * 0.29 + Math.sin(i * 1.2) * 0.055,
        row === 1 ? -0.012 : 0.012,
        row === 1 ? 0.008 : -0.006,
        pick(colors[row]),
        0.72 + rng() * 0.35,
        2.6,
      );
    }
  } else if (style === 'galaxy') {
    for (let i = 0; i < 26; i += 1) {
      const angle = i * 0.55;
      const radius = 0.03 + (i / 26) * 0.34;
      add(0.5 + Math.cos(angle) * radius, 0.5 + Math.sin(angle) * radius * 0.72, -Math.sin(angle) * 0.014, Math.cos(angle) * 0.014, pick(Math.floor(i / 5)), 0.72 + (i % 3) * 0.28, 1.42 + (i % 4) * 0.07);
    }
  } else if (style === 'pastel') {
    const anchors = [
      { x: 0.24, y: 0.34, colors: [0, 1] },
      { x: 0.76, y: 0.6, colors: [2, 3] },
      { x: 0.5, y: 0.83, colors: [4, 0] },
    ];
    for (const anchor of anchors) {
      for (let i = 0; i < 4; i += 1) {
        add(anchor.x + (rng() - 0.5) * 0.12, anchor.y + (rng() - 0.5) * 0.1, (rng() - 0.5) * 0.01, (rng() - 0.5) * 0.01, pick(anchor.colors[i % 2]), 1.65 + rng() * 0.35, 1.45);
      }
    }
  } else if (style === 'gold') {
    for (let i = 0; i < 20; i += 1) {
      const t = i / 19;
      add(0.06 + t * 0.88, 0.12 + t * 0.68 + Math.sin(i * 1.4) * 0.035, 0.012, 0.008, pick(i % 5 === 0 ? 2 : i % 2 === 0 ? 0 : 4), 0.75 + rng() * 0.5, 1.2);
    }
  } else {
    for (let i = 0; i < 12; i += 1) {
      add(rng(), rng(), (rng() - 0.5) * 0.06, (rng() - 0.5) * 0.06, pick(i), 0.8 + rng(), 1);
    }
  }
  return out;
}

/**
 * The actual GL render sizes for a quality level. `degradeSteps` is used by the
 * adaptive controller; `viewportPixels` lets very large screens step down.
 */
export function qualityProfile(quality, degradeSteps = 0, viewportPixels = 0) {
  const profile = QUALITY_PROFILES[quality] || QUALITY_PROFILES.balanced;
  const steps = Math.min(2, Math.max(0, Math.floor(degradeSteps) || 0));
  const scale = 0.75 ** steps;
  const pixelScale = viewportPixels > MAX_CANVAS_PIXELS ? Math.sqrt(MAX_CANVAS_PIXELS / viewportPixels) : 1;
  return {
    ...profile,
    sim: Math.max(32, Math.round(profile.sim * scale)),
    dye: Math.max(192, Math.round(profile.dye * scale * pixelScale)),
    pressureIterations: Math.max(8, Math.round(profile.pressureIterations * (steps ? 0.8 : 1))),
    bloomIterations: Math.max(2, profile.bloomIterations - steps),
    dprCap: Math.max(1, profile.dprCap * (steps ? 0.82 ** steps : 1)),
    degradeSteps: steps,
  };
}

/** Backing-store size in physical pixels, capped for battery and memory. */
export function canvasPixelSize(cssWidth, cssHeight, dpr = 1, dprCap = 1.5, maxPixels = MAX_CANVAS_PIXELS) {
  const width = Math.max(1, Number(cssWidth) || 1);
  const height = Math.max(1, Number(cssHeight) || 1);
  const ratio = Math.min(Math.max(1, Number(dpr) || 1), Math.max(1, dprCap));
  let scale = ratio;
  if (width * height * scale * scale > maxPixels) scale = Math.sqrt(maxPixels / (width * height));
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
    scale,
  };
}

/** Base resolution on the short edge, long edge follows the canvas aspect. */
export function resolutionFor(base, width, height) {
  const w = Math.max(1, Number(width) || 1);
  const h = Math.max(1, Number(height) || 1);
  const aspect = w / h;
  const min = Math.max(16, Math.round(base));
  const max = Math.max(16, Math.round(base * (aspect >= 1 ? aspect : 1 / aspect)));
  return aspect >= 1 ? { width: max, height: min } : { width: min, height: max };
}

/** The look fields only, ready to be saved with a custom world. */
export function lookSnapshot(source) {
  const look = {};
  for (const key of LOOK_FIELDS) look[key] = Array.isArray(source[key]) ? [...source[key]] : source[key];
  return look;
}
