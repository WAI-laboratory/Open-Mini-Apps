/**
 * Fair random choices. Pure functions: every one takes `rng`, a function that
 * returns a uniformly random 32-bit unsigned integer, so tests can pass a fixed
 * sequence. The app passes `cryptoSource()`.
 */

const TWO_32 = 2 ** 32;

/** Random 32-bit integers from Web Crypto (secure context: Snapnote and https). */
export function cryptoSource() {
  const buffer = new Uint32Array(64);
  let index = buffer.length;
  return () => {
    if (index === buffer.length) {
      crypto.getRandomValues(buffer);
      index = 0;
    }
    return buffer[index++];
  };
}

/**
 * A uniform integer in [min, max]. Uses rejection sampling, so no value is
 * more likely than another (plain `x % range` favours small values).
 */
export function randomInt(min, max, rng) {
  if (!Number.isSafeInteger(min) || !Number.isSafeInteger(max) || max < min) throw new RangeError('bad range');
  const range = max - min + 1;
  if (range > TWO_32) throw new RangeError('range too large');
  if (range === 1) return min;
  const limit = TWO_32 - (TWO_32 % range);
  let x = rng();
  while (x >= limit) x = rng();
  return min + (x % range);
}

/** Fisher–Yates on a copy. */
export function shuffle(items, rng) {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = randomInt(0, i, rng);
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

export function pickOne(items, rng) {
  if (!items.length) return undefined;
  return items[randomInt(0, items.length - 1, rng)];
}

export function flipCoin(rng) {
  return randomInt(0, 1, rng) === 0 ? 'heads' : 'tails';
}

export const DICE_SIDES = [4, 6, 8, 10, 12, 20];
export const MAX_DICE = 6;

export function rollDice(count, sides, rng) {
  if (!Number.isInteger(count) || count < 1 || count > MAX_DICE) throw new RangeError('dice count');
  if (!DICE_SIDES.includes(sides)) throw new RangeError('dice sides');
  return Array.from({ length: count }, () => randomInt(1, sides, rng));
}

export const MAX_NUMBERS = 100;

/**
 * Checks a number draw before running it. Returns an error key for the UI, or
 * null when the draw can run.
 */
export function checkDraw({ min, max, count, unique }) {
  if (![min, max, count].every(Number.isSafeInteger)) return 'whole';
  if (max < min) return 'order';
  if (max - min + 1 > TWO_32) return 'tooWide';
  if (count < 1 || count > MAX_NUMBERS) return 'count';
  if (unique && count > max - min + 1) return 'notEnough';
  return null;
}

/** `count` numbers in [min, max], in the order drawn. `unique` means no repeats. */
export function drawNumbers({ min, max, count, unique }, rng) {
  const problem = checkDraw({ min, max, count, unique });
  if (problem) throw new RangeError(problem);
  if (!unique) return Array.from({ length: count }, () => randomInt(min, max, rng));
  const seen = new Set();
  const out = [];
  while (out.length < count) {
    const n = randomInt(min, max, rng);
    if (!seen.has(n)) {
      seen.add(n);
      out.push(n);
    }
  }
  return out;
}

export const MAX_OPTIONS = 200;
export const MAX_OPTION_LENGTH = 80;

/** One option per line; blank lines dropped; long lines cut. */
export function parseOptions(text) {
  return String(text || '')
    .split(/\r?\n/)
    .map((line) => line.trim().slice(0, MAX_OPTION_LENGTH))
    .filter(Boolean)
    .slice(0, MAX_OPTIONS);
}

/**
 * The options not picked yet. Each picked value removes one copy, so a list
 * with "Pizza" twice still has one "Pizza" after it is picked once.
 */
export function remainingOptions(options, picked) {
  const used = new Map();
  for (const value of picked) used.set(value, (used.get(value) || 0) + 1);
  return options.filter((value) => {
    const n = used.get(value) || 0;
    if (n === 0) return true;
    used.set(value, n - 1);
    return false;
  });
}

/**
 * Splits people into `teamCount` teams after shuffling. Team sizes differ by at
 * most one, and the larger teams come first.
 */
export function makeTeams(names, teamCount, rng) {
  if (!Number.isInteger(teamCount) || teamCount < 2) throw new RangeError('team count');
  const teams = Array.from({ length: teamCount }, () => []);
  shuffle(names, rng).forEach((name, i) => teams[i % teamCount].push(name));
  return teams;
}

/** Plain text for sharing teams in a chat. */
export function teamsText(teams, label) {
  return teams.map((team, i) => `${label(i + 1)}: ${team.join(', ')}`).join('\n');
}
