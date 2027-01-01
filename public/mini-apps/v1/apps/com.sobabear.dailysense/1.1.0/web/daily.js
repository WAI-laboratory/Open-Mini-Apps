/**
 * Daily Sense — pure rules that do not touch the DOM.
 *
 * Every UTC day has three seeded challenges (pick 3 of 4 in rotation).
 * All randomness comes from `mulberry32(hash(dateKey))`, so every device
 * builds the same day without a server.
 */

export const CHALLENGE_IDS = ['time', 'half', 'color', 'count', 'angle', 'length', 'pattern', 'reaction'];
export const CHALLENGES_PER_DAY = 3;
export const CHALLENGE_EMOJI = {
  time: '⏱️',
  half: '📏',
  color: '🎨',
  count: '🔵',
  angle: '📐',
  length: '🧵',
  pattern: '🧩',
  reaction: '⚡',
};
export const PATTERN_PADS = 4;
export const MAX_TOTAL = 100 * CHALLENGES_PER_DAY;

const DATE_KEY = /^(\d{4})-(\d{2})-(\d{2})$/;

export function utcDateKey(date = new Date()) {
  const d = date instanceof Date ? date : new Date(date);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function isDateKey(value) {
  if (typeof value !== 'string') return false;
  const match = DATE_KEY.exec(value);
  if (!match) return false;
  const y = Number(match[1]);
  const m = Number(match[2]);
  const d = Number(match[3]);
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
}

/** Days since 1970-01-01 (UTC). */
export function dayNumber(dateKey) {
  if (!isDateKey(dateKey)) return NaN;
  const [y, m, d] = dateKey.split('-').map(Number);
  return Math.floor(Date.UTC(y, m - 1, d) / 86_400_000);
}

export function dateKeyFromDayNumber(number) {
  if (!Number.isFinite(number)) throw new Error('Invalid day number');
  return utcDateKey(new Date(Math.floor(number) * 86_400_000));
}

export function shiftDateKey(dateKey, days) {
  return dateKeyFromDayNumber(dayNumber(dateKey) + days);
}

/** FNV-1a plus a final avalanche, 32-bit unsigned. */
export function hashString(text) {
  const value = String(text ?? '');
  let h = 2166136261 >>> 0;
  for (let i = 0; i < value.length; i += 1) {
    h ^= value.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  h ^= h >>> 16;
  h = Math.imul(h, 2246822507) >>> 0;
  h ^= h >>> 13;
  h = Math.imul(h, 3266489909) >>> 0;
  h ^= h >>> 16;
  return h >>> 0;
}

export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function paramsFor(id, rng) {
  switch (id) {
    case 'time': {
      const targetMs = 2000 + Math.floor(rng() * 5) * 500;
      return { targetMs };
    }
    case 'half': {
      const startPos = 0.18 + rng() * 0.18;
      return { startPos: Number(startPos.toFixed(4)) };
    }
    case 'color': {
      const h = Math.floor(rng() * 360);
      const s = 48 + Math.floor(rng() * 38);
      const l = 34 + Math.floor(rng() * 30);
      return {
        target: { h, s, l },
        start: { h: (h + 140) % 360, s: 40, l: 50 },
      };
    }
    case 'count': {
      const actual = 24 + Math.floor(rng() * 60);
      const cols = 12;
      const rows = 8;
      const cells = Array.from({ length: cols * rows }, (_, index) => index);
      for (let i = cells.length - 1; i > 0; i -= 1) {
        const j = Math.floor(rng() * (i + 1));
        [cells[i], cells[j]] = [cells[j], cells[i]];
      }
      const dots = cells.slice(0, actual).map((cell) => {
        const col = cell % cols;
        const row = Math.floor(cell / cols);
        return {
          x: Number(((col + 0.18 + rng() * 0.64) / cols).toFixed(4)),
          y: Number(((row + 0.18 + rng() * 0.64) / rows).toFixed(4)),
        };
      });
      return { actual, dots, cols, rows };
    }
    case 'angle': {
      const targetDeg = 20 + Math.floor(rng() * 141);
      let startDeg = 15 + Math.floor(rng() * 151);
      if (startDeg === targetDeg) startDeg = targetDeg + 30 <= 165 ? targetDeg + 30 : targetDeg - 30;
      return { targetDeg, startDeg };
    }
    case 'length': {
      const target = Number((0.25 + rng() * 0.5).toFixed(4));
      const start = Number((0.2 + rng() * 0.6).toFixed(4));
      return { target, start };
    }
    case 'pattern': {
      const size = 4 + Math.floor(rng() * 3);
      const sequence = [];
      for (let i = 0; i < size; i += 1) {
        let pad = Math.floor(rng() * PATTERN_PADS);
        if (i > 0 && pad === sequence[i - 1]) {
          pad = (pad + 1 + Math.floor(rng() * (PATTERN_PADS - 1))) % PATTERN_PADS;
        }
        sequence.push(pad);
      }
      return { sequence, pads: PATTERN_PADS };
    }
    case 'reaction': {
      const delayMs = 1000 + Math.floor(rng() * 5) * 400;
      return { delayMs };
    }
    default:
      throw new Error(`Unknown challenge: ${id}`);
  }
}

/** Three challenge descriptors for a UTC date, in play order. */
export function dailyPlan(dateKey) {
  if (!isDateKey(dateKey)) throw new Error('Invalid date key');
  const rng = mulberry32(hashString(`daily-sense:${dateKey}`));
  const count = CHALLENGE_IDS.length;
  const start = ((dayNumber(dateKey) % count) + count) % count;
  const plan = [];
  for (let i = 0; i < CHALLENGES_PER_DAY; i += 1) {
    const id = CHALLENGE_IDS[(start + i) % count];
    plan.push({ id, ...paramsFor(id, rng) });
  }
  return plan;
}

export function clampScore(value) {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(100, Math.round(value)));
}

/** Stop the clock: being off by 35% of the target scores zero. */
export function timeScore(elapsedMs, targetMs) {
  if (!(targetMs > 0) || !Number.isFinite(elapsedMs) || elapsedMs < 0) return 0;
  return clampScore(100 * (1 - Math.abs(elapsedMs - targetMs) / (targetMs * 0.35)));
}

/** Split the bar: being off the midpoint by 20% of the bar scores zero. */
export function halfScore(position) {
  if (!Number.isFinite(position)) return 0;
  return clampScore(100 * (1 - Math.abs(position - 0.5) / 0.2));
}

/** HSL (h 0–360, s/l 0–100) to sRGB 0–255. */
export function hslToRgb({ h, s, l }) {
  const hue = ((h % 360) + 360) % 360;
  const sat = Math.max(0, Math.min(100, s)) / 100;
  const light = Math.max(0, Math.min(100, l)) / 100;
  const c = (1 - Math.abs(2 * light - 1)) * sat;
  const x = c * (1 - Math.abs(((hue / 60) % 2) - 1));
  const m = light - c / 2;
  let r = 0;
  let g = 0;
  let b = 0;
  if (hue < 60) [r, g, b] = [c, x, 0];
  else if (hue < 120) [r, g, b] = [x, c, 0];
  else if (hue < 180) [r, g, b] = [0, c, x];
  else if (hue < 240) [r, g, b] = [0, x, c];
  else if (hue < 300) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];
  return {
    r: Math.round((r + m) * 255),
    g: Math.round((g + m) * 255),
    b: Math.round((b + m) * 255),
  };
}

export function cssHsl({ h, s, l }) {
  return `hsl(${Math.round(((h % 360) + 360) % 360)} ${Math.round(s)}% ${Math.round(l)}%)`;
}

/** Remember the color: RGB distance of 180 scores zero. */
export function colorScore(a, b) {
  if (!a || !b) return 0;
  const one = hslToRgb(a);
  const two = hslToRgb(b);
  const distance = Math.sqrt((one.r - two.r) ** 2 + (one.g - two.g) ** 2 + (one.b - two.b) ** 2);
  return clampScore(100 * (1 - distance / 180));
}

/** Count the dots: guessing off by 35% of the true count scores zero. */
export function countScore(guess, actual) {
  if (!(actual > 0) || !Number.isFinite(guess)) return 0;
  return clampScore(100 * (1 - Math.abs(guess - actual) / (actual * 0.35)));
}

/** Remember the angle: being off by 45° scores zero. */
export function angleScore(guessDeg, targetDeg) {
  if (!Number.isFinite(guessDeg) || !Number.isFinite(targetDeg)) return 0;
  return clampScore(100 * (1 - Math.abs(guessDeg - targetDeg) / 45));
}

/** Remember the length: being off by 15% of the bar scores zero. */
export function lengthScore(guess, target) {
  if (!Number.isFinite(guess) || !Number.isFinite(target)) return 0;
  return clampScore(100 * (1 - Math.abs(guess - target) / 0.15));
}

/** Repeat the pattern: how many pads matched in their position. */
export function patternMatches(input, sequence) {
  if (!Array.isArray(input) || !Array.isArray(sequence) || sequence.length === 0) return 0;
  let matches = 0;
  for (let i = 0; i < sequence.length; i += 1) {
    if (input[i] === sequence[i]) matches += 1;
  }
  return matches;
}

export function patternScore(input, sequence) {
  if (!Array.isArray(input) || !Array.isArray(sequence) || sequence.length === 0) return 0;
  return clampScore((100 * patternMatches(input, sequence)) / sequence.length);
}

/** Catch the flash: 250 ms or faster is 100, 800 ms or slower is zero. */
export function reactionScore(elapsedMs) {
  if (!Number.isFinite(elapsedMs) || elapsedMs < 0) return 0;
  if (elapsedMs <= 250) return 100;
  return clampScore(100 * (1 - (elapsedMs - 250) / 550));
}

export const TIERS = [
  { min: 90, emoji: '🟩', key: 'fbGreat' },
  { min: 70, emoji: '🟨', key: 'fbGood' },
  { min: 50, emoji: '🟧', key: 'fbOk' },
  { min: 0, emoji: '🟥', key: 'fbMeh' },
];

export function tierFor(score) {
  const value = clampScore(score);
  return TIERS.find((tier) => value >= tier.min) || TIERS[TIERS.length - 1];
}

/** Wordle-style text card. `entry.scores` is keyed by challenge id. */
export function formatShareCard({ dateKey, entry, streak = 0 }) {
  if (!entry || !isDateKey(dateKey)) return '';
  const plan = dailyPlan(dateKey);
  const emojis = plan.map((challenge) => `${CHALLENGE_EMOJI[challenge.id]}${tierFor(entry.scores?.[challenge.id] ?? 0).emoji}`).join(' ');
  const total = Number.isFinite(entry.total) ? entry.total : plan.reduce((sum, c) => sum + (entry.scores?.[c.id] ?? 0), 0);
  const tail = streak > 0 ? ` · 🔥 ${streak}` : '';
  return `Daily Sense · ${dateKey}\n${emojis}\n${total}/${MAX_TOTAL}${tail}`;
}

/** Keeps only well-formed day entries, recomputing totals from the plan. */
export function cleanHistory(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out = {};
  for (const [dateKey, entry] of Object.entries(raw)) {
    if (!isDateKey(dateKey) || !entry || typeof entry !== 'object') continue;
    const plan = dailyPlan(dateKey);
    const scores = {};
    let total = 0;
    let valid = true;
    for (const challenge of plan) {
      const value = entry.scores ? entry.scores[challenge.id] : undefined;
      if (typeof value !== 'number' || !Number.isFinite(value)) {
        valid = false;
        break;
      }
      const score = clampScore(value);
      scores[challenge.id] = score;
      total += score;
    }
    if (!valid) continue;
    out[dateKey] = {
      scores,
      total,
      playedAt: Number.isFinite(entry.playedAt) ? entry.playedAt : 0,
    };
  }
  return out;
}

/** Keeps the day's best total; a lower repeat attempt does not overwrite it. */
export function recordResult(history, dateKey, scores, playedAt = 0) {
  if (!isDateKey(dateKey)) throw new Error('Invalid date key');
  const plan = dailyPlan(dateKey);
  const cleanScores = {};
  let total = 0;
  for (const challenge of plan) {
    const score = clampScore(scores ? scores[challenge.id] : 0);
    cleanScores[challenge.id] = score;
    total += score;
  }
  const candidate = { scores: cleanScores, total, playedAt };
  const base = history && typeof history === 'object' ? history : {};
  const existing = base[dateKey];
  const improved = !existing || total > existing.total;
  const next = improved ? { ...base, [dateKey]: candidate } : { ...base };
  return { history: next, entry: improved ? candidate : existing, improved };
}

/** Current streak (today or yesterday chain) and the best streak ever. */
export function streakInfo(history, todayKey) {
  const entries = history && typeof history === 'object' ? history : {};
  if (!isDateKey(todayKey)) return { current: 0, best: 0, playedToday: false };
  const playedToday = Boolean(entries[todayKey]);
  let current = 0;
  let cursor = playedToday ? todayKey : shiftDateKey(todayKey, -1);
  while (entries[cursor]) {
    current += 1;
    cursor = shiftDateKey(cursor, -1);
  }
  const keys = Object.keys(entries).filter(isDateKey).sort();
  let best = 0;
  let run = 0;
  let previous = null;
  for (const key of keys) {
    run = previous !== null && dayNumber(key) === dayNumber(previous) + 1 ? run + 1 : 1;
    if (run > best) best = run;
    previous = key;
  }
  return { current, best: Math.max(best, current), playedToday };
}

export function cleanSettings(raw) {
  const value = raw && typeof raw === 'object' ? raw : {};
  const reminderTime = typeof value.reminderTime === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(value.reminderTime) ? value.reminderTime : '09:00';
  return { reminderEnabled: Boolean(value.reminderEnabled), reminderTime };
}

/** Next local occurrence of hour:minute that is at least a minute away. */
export function nextReminderAt(now, hour, minute) {
  const base = new Date(now);
  const next = new Date(base.getFullYear(), base.getMonth(), base.getDate(), hour, minute, 0, 0);
  if (next.getTime() <= base.getTime() + 60_000) next.setDate(next.getDate() + 1);
  return next.getTime();
}
