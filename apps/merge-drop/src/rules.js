/**
 * Merge Drop rules and ball data. No DOM, no timing, no storage.
 *
 * The game lives in one logical coordinate space: the inside of the container
 * is 340 × 460 units, x grows right and y grows down. Radii never depend on
 * the screen, so resizing a phone changes the picture, never the balance.
 */

/** The inside of the container, in logical units. */
export const CONTAINER = Object.freeze({ width: 340, height: 460, overflowY: 78 });

/** Sizes, colors and mass for every ball the game can hold. */
export const BALLS = Object.freeze([
  { value: 2, radius: 10, light: '#fffdf6', base: '#f1e7d3', deep: '#cdbb98', ink: '#3b3222', name: 'Ivory' },
  { value: 4, radius: 13, light: '#ffd2ca', base: '#ff8e7e', deep: '#d95c4d', ink: '#48140f', name: 'Coral' },
  { value: 8, radius: 17, light: '#c9eaff', base: '#79c3f2', deep: '#3d8ec9', ink: '#062b45', name: 'Sky' },
  { value: 16, radius: 22, light: '#cafff1', base: '#67e0b4', deep: '#2ea781', ink: '#04382a', name: 'Mint' },
  { value: 32, radius: 28, light: '#c5fff9', base: '#43d9c6', deep: '#18a495', ink: '#053a34', name: 'Turquoise' },
  { value: 64, radius: 35, light: '#fff0bd', base: '#ffd166', deep: '#d6a22c', ink: '#3d2900', name: 'Gold' },
  { value: 128, radius: 43, light: '#e4d4ff', base: '#b98cff', deep: '#8051d5', ink: '#25104a', name: 'Violet' },
  { value: 256, radius: 52, light: '#ffe1c2', base: '#ffa94d', deep: '#d7781e', ink: '#432000', name: 'Orange' },
  { value: 512, radius: 62, light: '#cad9ff', base: '#6c8cff', deep: '#3a56cc', ink: '#081c4d', name: 'Royal' },
  { value: 1024, radius: 73, light: '#ffd5f1', base: '#ff6fc9', deep: '#cb2e93', ink: '#41002b', name: 'Magenta' },
  { value: 2048, radius: 86, light: '#fff8cd', base: '#ffd45e', deep: '#dda300', ink: '#3a2600', name: 'Aurora' },
].map((ball) => Object.freeze({ ...ball, mass: (ball.radius * ball.radius) / 100 })));

export const MAX_VALUE = 2048;
export const MAX_RADIUS = 86;
export const VALUES = BALLS.map((ball) => ball.value);
const BY_VALUE = new Map(BALLS.map((ball) => [ball.value, ball]));

export function ballFor(value) {
  return BY_VALUE.get(value) || null;
}

export function radiusFor(value) {
  const ball = BY_VALUE.get(value);
  return ball ? ball.radius : 0;
}

export function isBallValue(value) {
  return BY_VALUE.has(value);
}

/** The only values that fall from above; bigger balls must be earned. */
export const SPAWN_TABLE = Object.freeze([
  { value: 2, weight: 35 },
  { value: 4, weight: 30 },
  { value: 8, weight: 20 },
  { value: 16, weight: 10 },
  { value: 32, weight: 5 },
]);
export const SPAWN_VALUES = SPAWN_TABLE.map((entry) => entry.value);

/** Chain reactions count up to five steps; the cap keeps scoring legible. */
export const MAX_COMBO = 5;
export const CHAIN_WINDOW = 1.15;
export const OVERFLOW_SECONDS = 2.4;
export const OVERFLOW_GRACE = 0.7;
export const MERGE_GRACE = 0.3;
export const DROP_COOLDOWN = 0.2;

/** Physics tuning, in logical units and seconds. */
export const PHYSICS = Object.freeze({
  fixedStep: 1 / 120,
  gravity: 1550,
  maxSpeed: 1700,
  ballRestitution: 0.06,
  wallRestitution: 0.14,
  friction: 0.38,
  sleepSpeed: 12,
  sleepTime: 0.6,
  solverIterations: 8,
  relaxIterations: 3,
  maxStepCount: 6,
});

/**
 * Mulberry32. One step returns a number in [0, 1) and the next seed, so the
 * whole sequence can be saved as a single 32-bit integer.
 */
export function nextRandom(seed) {
  let t = (seed + 0x6d2b79f5) >>> 0;
  const next = t;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return [((t ^ (t >>> 14)) >>> 0) / 4294967296, next >>> 0];
}

/** Draws the next falling ball from the weighted table. */
export function drawSpawn(seed) {
  const [roll, next] = nextRandom(seed >>> 0);
  let cursor = roll * 100;
  for (const entry of SPAWN_TABLE) {
    cursor -= entry.weight;
    if (cursor < 0) return { value: entry.value, seed: next };
  }
  return { value: SPAWN_TABLE[SPAWN_TABLE.length - 1].value, seed: next };
}

export function randomSeed() {
  const words = new Uint32Array(1);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') crypto.getRandomValues(words);
  else words[0] = Math.floor(Math.random() * 0xffffffff);
  return words[0] >>> 0;
}

/** A YYYY-MM-DD key that is a real UTC calendar date. */
export function isDateKey(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function utcDateKey(date = new Date()) {
  return date.toISOString().slice(0, 10);
}

export function previousUtcDate(dateKey) {
  if (!isDateKey(dateKey)) return '';
  const date = new Date(`${dateKey}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() - 1);
  return date.toISOString().slice(0, 10);
}

function hashText(text) {
  let hash = 2166136261 >>> 0;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

/** The same calendar date always produces the same challenge sequence. */
export function dailySeed(dateKey) {
  return hashText(`merge-drop:${isDateKey(dateKey) ? dateKey : '1970-01-01'}:v1`);
}

/** Points for a merge. The multiplier is the chain step, capped at five. */
export function mergeScore(value, step = 1) {
  return value * Math.min(MAX_COMBO, Math.max(1, Math.floor(step)));
}

/** How long a newly made ball keeps a chain alive. */
export function activeChainStep(body, now) {
  if (!body || !body.chainStep) return 0;
  return now - body.chainAt <= CHAIN_WINDOW ? body.chainStep : 0;
}

/**
 * The chain step a merge belongs to. Two balls that both belong to live
 * chains continue the deeper one; otherwise a fresh merge starts at step 1.
 */
export function nextChainStep(a, b, now) {
  return Math.max(activeChainStep(a, now), activeChainStep(b, now)) + 1;
}

export function clampAim(x, value) {
  const radius = radiusFor(value);
  const low = radius + 2;
  const high = CONTAINER.width - radius - 2;
  return Math.max(low, Math.min(high, Number.isFinite(x) ? x : CONTAINER.width / 2));
}

/** Compact list of values, used by the evolution guide and tests. */
export const PROGRESSION = BALLS.map((ball) => ball.value);
