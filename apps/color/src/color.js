/**
 * Color conversion, contrast and palette math. Pure functions; no DOM.
 * Colors are { r, g, b } in 0..255 and optional a in 0..1.
 */

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const round = (value) => Math.round(value);

export function parseHex(input) {
  const text = String(input ?? '').trim().replace(/^#/, '');
  if (!/^[0-9a-f]{3,8}$/i.test(text)) return null;
  if (![3, 4, 6, 8].includes(text.length)) return null;
  const expand = text.length <= 4 ? text.split('').map((c) => c + c).join('') : text;
  const r = Number.parseInt(expand.slice(0, 2), 16);
  const g = Number.parseInt(expand.slice(2, 4), 16);
  const b = Number.parseInt(expand.slice(4, 6), 16);
  const a = expand.length === 8 ? Number.parseInt(expand.slice(6, 8), 16) / 255 : 1;
  return { r, g, b, a };
}

export function toHex(color, { alpha = false } = {}) {
  const hex = (value) => round(clamp(value, 0, 255)).toString(16).padStart(2, '0');
  const base = `#${hex(color.r)}${hex(color.g)}${hex(color.b)}`;
  return alpha || color.a < 1 ? `${base}${hex((color.a ?? 1) * 255)}` : base;
}

export function formatRgb(color) {
  const a = color.a ?? 1;
  return a < 1 ? `rgba(${round(color.r)}, ${round(color.g)}, ${round(color.b)}, ${Number(a.toFixed(3))})` : `rgb(${round(color.r)}, ${round(color.g)}, ${round(color.b)})`;
}

export function rgbToHsl({ r, g, b }) {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const delta = max - min;
  let h = 0;
  if (delta !== 0) {
    if (max === rn) h = ((gn - bn) / delta) % 6;
    else if (max === gn) h = (bn - rn) / delta + 2;
    else h = (rn - gn) / delta + 4;
    h *= 60;
    if (h < 0) h += 360;
  }
  const l = (max + min) / 2;
  const s = delta === 0 ? 0 : delta / (1 - Math.abs(2 * l - 1));
  return { h, s: s * 100, l: l * 100 };
}

export function hslToRgb({ h, s, l }) {
  const hn = ((h % 360) + 360) % 360;
  const sn = clamp(s, 0, 100) / 100;
  const ln = clamp(l, 0, 100) / 100;
  const c = (1 - Math.abs(2 * ln - 1)) * sn;
  const x = c * (1 - Math.abs(((hn / 60) % 2) - 1));
  const m = ln - c / 2;
  let rgb;
  if (hn < 60) rgb = [c, x, 0];
  else if (hn < 120) rgb = [x, c, 0];
  else if (hn < 180) rgb = [0, c, x];
  else if (hn < 240) rgb = [0, x, c];
  else if (hn < 300) rgb = [x, 0, c];
  else rgb = [c, 0, x];
  return { r: (rgb[0] + m) * 255, g: (rgb[1] + m) * 255, b: (rgb[2] + m) * 255, a: 1 };
}

export function formatHsl(color) {
  const { h, s, l } = rgbToHsl(color);
  return `hsl(${Math.round(h)} ${Math.round(s)}% ${Math.round(l)}%)`;
}

function toLinear(value) {
  const c = value / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

function fromLinear(value) {
  const c = value <= 0.0031308 ? value * 12.92 : 1.055 * value ** (1 / 2.4) - 0.055;
  return c * 255;
}

export function rgbToOklch(color) {
  const r = toLinear(color.r);
  const g = toLinear(color.g);
  const b = toLinear(color.b);
  const l = 0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b;
  const m = 0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b;
  const s = 0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b;
  const l_ = Math.cbrt(l);
  const m_ = Math.cbrt(m);
  const s_ = Math.cbrt(s);
  const L = 0.2104542553 * l_ + 0.793617785 * m_ - 0.0040720468 * s_;
  const A = 1.9779984951 * l_ - 2.428592205 * m_ + 0.4505937099 * s_;
  const B = 0.0259040371 * l_ + 0.7827717662 * m_ - 0.808675766 * s_;
  const C = Math.hypot(A, B);
  let H = (Math.atan2(B, A) * 180) / Math.PI;
  if (H < 0) H += 360;
  return { l: L, c: C, h: H, a: color.a ?? 1 };
}

export function oklchToRgb({ l, c, h, a = 1 }) {
  const L = clamp(l, 0, 1);
  const C = Math.max(0, c);
  const H = ((h % 360) + 360) % 360;
  const A = C * Math.cos((H * Math.PI) / 180);
  const B = C * Math.sin((H * Math.PI) / 180);
  const l_ = L + 0.3963377774 * A + 0.2158037573 * B;
  const m_ = L - 0.1055613458 * A - 0.0638541728 * B;
  const s_ = L - 0.0894841775 * A - 1.291485548 * B;
  const ll = l_ ** 3;
  const mm = m_ ** 3;
  const ss = s_ ** 3;
  const r = 4.0767416621 * ll - 3.3077115913 * mm + 0.2309699292 * ss;
  const g = -1.2684380046 * ll + 2.6097574011 * mm - 0.3413193965 * ss;
  const b = -0.0041960863 * ll - 0.7034186147 * mm + 1.707614701 * ss;
  const clipped = r < -1e-6 || r > 1 + 1e-6 || g < -1e-6 || g > 1 + 1e-6 || b < -1e-6 || b > 1 + 1e-6;
  return { r: fromLinear(clamp(r, 0, 1)), g: fromLinear(clamp(g, 0, 1)), b: fromLinear(clamp(b, 0, 1)), a, clipped };
}

export function formatOklch(color) {
  const { l, c, h } = rgbToOklch(color);
  return `oklch(${(l * 100).toFixed(1)}% ${c.toFixed(3)} ${h.toFixed(1)})`;
}

export function relativeLuminance(color) {
  const r = toLinear(color.r);
  const g = toLinear(color.g);
  const b = toLinear(color.b);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function composite(foreground, background) {
  const a = foreground.a ?? 1;
  if (a >= 1) return foreground;
  return {
    r: foreground.r * a + background.r * (1 - a),
    g: foreground.g * a + background.g * (1 - a),
    b: foreground.b * a + background.b * (1 - a),
    a: 1,
  };
}

// Match the opaque 8-bit color used to paint the preview and measure its contrast.
export function backgroundOnWhite(background) {
  const { r, g, b } = composite(background, WHITE);
  return { r: round(r), g: round(g), b: round(b), a: 1 };
}

export function contrastRatio(foreground, background) {
  const fg = composite(foreground, background);
  const l1 = relativeLuminance(fg);
  const l2 = relativeLuminance(background);
  const light = Math.max(l1, l2);
  const dark = Math.min(l1, l2);
  return (light + 0.05) / (dark + 0.05);
}

export function wcag(ratio) {
  return {
    aaNormal: ratio >= 4.5,
    aaLarge: ratio >= 3,
    aaaNormal: ratio >= 7,
    aaaLarge: ratio >= 4.5,
    ui: ratio >= 3,
  };
}

export function mix(color, target, amount) {
  const t = clamp(amount, 0, 1);
  return {
    r: color.r + (target.r - color.r) * t,
    g: color.g + (target.g - color.g) * t,
    b: color.b + (target.b - color.b) * t,
    a: (color.a ?? 1) + ((target.a ?? 1) - (color.a ?? 1)) * t,
  };
}

export const WHITE = { r: 255, g: 255, b: 255, a: 1 };
export const BLACK = { r: 0, g: 0, b: 0, a: 1 };

export function tintsShades(base, count = 10) {
  const out = [];
  for (let i = count; i >= 1; i -= 1) out.push(mix(base, WHITE, i / (count + 1)));
  out.push({ ...base, a: base.a ?? 1 });
  for (let i = 1; i <= count; i += 1) out.push(mix(base, BLACK, i / (count + 1)));
  return out;
}

export function harmonies(base) {
  const { h, s, l } = rgbToHsl(base);
  return [
    { name: 'base', color: base },
    { name: 'complementary', color: hslToRgb({ h: h + 180, s, l }) },
    { name: 'analogous -30', color: hslToRgb({ h: h - 30, s, l }) },
    { name: 'analogous +30', color: hslToRgb({ h: h + 30, s, l }) },
    { name: 'triadic +120', color: hslToRgb({ h: h + 120, s, l }) },
    { name: 'triadic -120', color: hslToRgb({ h: h - 120, s, l }) },
    { name: 'tetradic +90', color: hslToRgb({ h: h + 90, s, l }) },
  ];
}

const VISION_MATRICES = {
  deuteranopia: [
    [0.625, 0.375, 0],
    [0.7, 0.3, 0],
    [0, 0.3, 0.7],
  ],
  protanopia: [
    [0.567, 0.433, 0],
    [0.558, 0.442, 0],
    [0, 0.242, 0.758],
  ],
  tritanopia: [
    [0.95, 0.05, 0],
    [0, 0.433, 0.567],
    [0, 0.475, 0.525],
  ],
};

export function simulate(color, type) {
  if (type === 'achromatopsia') {
    const y = relativeLuminance(color) * 255;
    return { r: y, g: y, b: y, a: color.a ?? 1 };
  }
  const matrix = VISION_MATRICES[type];
  if (!matrix) return { ...color };
  return {
    r: clamp(matrix[0][0] * color.r + matrix[0][1] * color.g + matrix[0][2] * color.b, 0, 255),
    g: clamp(matrix[1][0] * color.r + matrix[1][1] * color.g + matrix[1][2] * color.b, 0, 255),
    b: clamp(matrix[2][0] * color.r + matrix[2][1] * color.g + matrix[2][2] * color.b, 0, 255),
    a: color.a ?? 1,
  };
}

export function cssVariables(base, { prefix = 'color' } = {}) {
  const swatches = tintsShades(base, 9);
  return swatches.map((color, index) => `--${prefix}-${(index + 1) * 50}: ${toHex(color)};`).join('\n');
}
