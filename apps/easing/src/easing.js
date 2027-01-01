/**
 * Pure easing math, presets, formatting and settings cleanup.
 * No DOM here: everything is covered by test/apps/easing.test.ts.
 */

export const Y_MIN = -0.6;
export const Y_MAX = 1.6;
export const BOUNCE_MAX = 0.7;
export const DURATION_MIN = 100;
export const DURATION_MAX = 2000;
export const DURATION_STEP = 10;
export const SPRING_SAMPLES = 40;

/** Normalized spring decay at progress 1: settles to within ~0.2%. */
const SPRING_SETTLE = 8.5;

export const DEFAULT_SETTINGS = Object.freeze({
  mode: 'bezier',
  bezier: Object.freeze([0.4, 0, 0.2, 1]),
  bezierDuration: 300,
  springBounce: 0.35,
  springDuration: 500,
});

export const BEZIER_PRESETS = Object.freeze([
  { id: 'linear', values: [0, 0, 1, 1] },
  { id: 'ease', values: [0.25, 0.1, 0.25, 1] },
  { id: 'easeIn', values: [0.42, 0, 1, 1] },
  { id: 'easeOut', values: [0, 0, 0.58, 1] },
  { id: 'easeInOut', values: [0.42, 0, 0.58, 1] },
  { id: 'material', values: [0.4, 0, 0.2, 1] },
  { id: 'emphasized', values: [0.2, 0, 0, 1] },
  { id: 'decelerate', values: [0, 0, 0.2, 1] },
  { id: 'accelerate', values: [0.4, 0, 1, 1] },
  { id: 'expoOut', values: [0.16, 1, 0.3, 1] },
  { id: 'backOut', values: [0.34, 1.56, 0.64, 1] },
  { id: 'anticipate', values: [0.36, 0, 0.66, -0.56] },
]);

export const SPRING_PRESETS = Object.freeze([
  { id: 'smooth', bounce: 0 },
  { id: 'soft', bounce: 0.2 },
  { id: 'bouncy', bounce: 0.4 },
  { id: 'playful', bounce: 0.65 },
]);

export function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

export function roundTo(value, digits = 2) {
  const factor = 10 ** digits;
  const rounded = Math.round((value + Number.EPSILON) * factor) / factor;
  return rounded === 0 ? 0 : rounded;
}

/** Compact number text without trailing zeros; at most `digits` decimals. */
export function formatNumber(value, digits = 3) {
  const rounded = roundTo(value, digits);
  return Object.is(rounded, -0) ? '0' : String(rounded);
}

function isFiniteNumber(value) {
  return typeof value === 'number' && Number.isFinite(value);
}

/** x1 and x2 must stay in [0, 1]; y may overshoot a little. */
export function isValidBezier(values) {
  if (!Array.isArray(values) || values.length !== 4) return false;
  if (!values.every(isFiniteNumber)) return false;
  const [x1, y1, x2, y2] = values;
  return x1 >= 0 && x1 <= 1 && x2 >= 0 && x2 <= 1 && y1 >= Y_MIN && y1 <= Y_MAX && y2 >= Y_MIN && y2 <= Y_MAX;
}

/** Clamp a dragged handle to the editable area and round it to 2 decimals. */
export function clampHandle(x, y) {
  const safeX = Number.isFinite(x) ? x : 0;
  const safeY = Number.isFinite(y) ? y : 0;
  return {
    x: roundTo(clamp(safeX, 0, 1), 2),
    y: roundTo(clamp(safeY, Y_MIN, Y_MAX), 2),
  };
}

export function formatBezier(values) {
  return `cubic-bezier(${values.map((value) => formatNumber(value)).join(', ')})`;
}

export function bezierPresetId(values) {
  for (const preset of BEZIER_PRESETS) {
    if (preset.values.every((value, index) => Math.abs(value - values[index]) < 0.0005)) return preset.id;
  }
  return null;
}

export function springPresetId(bounce) {
  for (const preset of SPRING_PRESETS) {
    if (Math.abs(preset.bounce - bounce) < 0.001) return preset.id;
  }
  return null;
}

function bezierCoordinate(s, p1, p2) {
  const inv = 1 - s;
  return 3 * inv * inv * s * p1 + 3 * inv * s * s * p2 + s * s * s;
}

/**
 * Eased value for a time fraction in [0, 1], solving x(s) = progress with
 * bisection so y can overshoot 0..1 for anticipation and back curves.
 */
export function sampleBezier(values, progress) {
  const [x1, y1, x2, y2] = values;
  const x = typeof progress === 'number' && Number.isFinite(progress) ? clamp(progress, 0, 1) : 0;
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  let low = 0;
  let high = 1;
  for (let i = 0; i < 36; i += 1) {
    const mid = (low + high) / 2;
    if (bezierCoordinate(mid, x1, x2) < x) low = mid;
    else high = mid;
  }
  return bezierCoordinate((low + high) / 2, y1, y2);
}

/** Min and max of an easing function over [0, 1], including the endpoints. */
export function easingRange(ease, steps = 120) {
  let min = 0;
  let max = 1;
  for (let i = 0; i <= steps; i += 1) {
    const value = ease(i / steps);
    if (value < min) min = value;
    if (value > max) max = value;
  }
  return { min, max };
}

/**
 * Damped spring sampled by progress in [0, 1] (time = progress * duration).
 * Bounce 0 is critically damped; bounce up to 0.7 overshoots and wobbles.
 * The spring is scaled so it settles within the duration.
 */
export function sampleSpring(progress, bounce) {
  if (!(progress > 0)) return 0;
  if (progress >= 1) return 1;
  const b = typeof bounce === 'number' && Number.isFinite(bounce) ? clamp(bounce, 0, BOUNCE_MAX) : 0;
  const u = progress;
  if (b === 0) {
    const k = SPRING_SETTLE * u;
    return 1 - (1 + k) * Math.exp(-k);
  }
  const zeta = 1 - b;
  const root = Math.sqrt(1 - zeta * zeta);
  const omega0 = SPRING_SETTLE / zeta; // omega_0 * duration
  const omegaD = omega0 * root; // damped frequency * duration
  const decay = Math.exp(-SPRING_SETTLE * u);
  return 1 - decay * (Math.cos(omegaD * u) + (zeta / root) * Math.sin(omegaD * u));
}

export function sampleSpringCurve(bounce, steps = SPRING_SAMPLES) {
  const count = Math.max(1, Math.round(steps));
  return Array.from({ length: count + 1 }, (_, index) => sampleSpring(index / count, bounce));
}

/** CSS linear() approximation of the spring, evenly sampled. */
export function springTiming(bounce, samples = SPRING_SAMPLES) {
  const values = sampleSpringCurve(bounce, samples).map((value) => formatNumber(value));
  return `linear(${values.join(', ')})`;
}

export function cssTransition(durationMs, timing) {
  return `transition: transform ${Math.round(durationMs)}ms ${timing};`;
}

function cleanDuration(value, fallback) {
  if (value === undefined || value === null || value === '') return fallback;
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return clamp(Math.round(n / DURATION_STEP) * DURATION_STEP, DURATION_MIN, DURATION_MAX);
}

function cleanBounce(value, fallback) {
  if (value === undefined || value === null || value === '') return fallback;
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return roundTo(clamp(n, 0, BOUNCE_MAX), 2);
}

/** Repair stored settings (or missing data) into a complete valid object. */
export function cleanSettings(raw) {
  const source = raw && typeof raw === 'object' ? raw : {};
  const bezier = isValidBezier(source.bezier) ? [...source.bezier] : [...DEFAULT_SETTINGS.bezier];
  return {
    mode: source.mode === 'spring' ? 'spring' : 'bezier',
    bezier,
    bezierDuration: cleanDuration(source.bezierDuration, DEFAULT_SETTINGS.bezierDuration),
    springBounce: cleanBounce(source.springBounce, DEFAULT_SETTINGS.springBounce),
    springDuration: cleanDuration(source.springDuration, DEFAULT_SETTINGS.springDuration),
  };
}
