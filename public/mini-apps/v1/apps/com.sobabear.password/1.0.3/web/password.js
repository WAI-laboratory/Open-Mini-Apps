/**
 * Password and passphrase generation. Pure functions take an `rng` returning
 * uniform 32-bit integers so tests can be deterministic; the app passes
 * crypto.getRandomValues. No secret is ever stored here.
 */
import { WORDS } from './words.js';

export const LOWER = 'abcdefghijklmnopqrstuvwxyz';
export const UPPER = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
export const DIGITS = '0123456789';
export const SYMBOLS = '!@#$%^&*()-_=+[]{};:,.?';
export const AMBIGUOUS = /[Il1O0o]/g;
export const MIN_LENGTH = 8;
export const MAX_LENGTH = 128;
export const MIN_WORDS = 3;
export const MAX_WORDS = 10;
export const WORD_LIST_SIZE = WORDS.length;

const TWO_32 = 2 ** 32;

export function randomInt(max, rng) {
  if (!Number.isInteger(max) || max < 1 || max > TWO_32) throw new RangeError('bad range');
  const limit = TWO_32 - (TWO_32 % max);
  let value = rng();
  while (value >= limit) value = rng();
  return value % max;
}

export function shuffle(items, rng) {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = randomInt(i + 1, rng);
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

export function selectedSets(options) {
  const sets = [];
  if (options.lower) sets.push(LOWER);
  if (options.upper) sets.push(UPPER);
  if (options.digits) sets.push(DIGITS);
  if (options.symbols) sets.push(SYMBOLS);
  return sets.map((set) => (options.excludeAmbiguous ? set.replace(AMBIGUOUS, '') : set));
}

export function alphabetFor(options) {
  return selectedSets(options).join('');
}

export function checkOptions(options) {
  if (!Number.isInteger(options.length) || options.length < MIN_LENGTH || options.length > MAX_LENGTH) return 'length';
  const sets = selectedSets(options);
  if (!sets.length) return 'classes';
  if (options.requireEach && options.length < sets.length) return 'each';
  return null;
}

export function generatePassword(options, rng) {
  const problem = checkOptions(options);
  if (problem) throw new RangeError(problem);
  const sets = selectedSets(options);
  const alphabet = sets.join('');
  const chars = [];
  if (options.requireEach) {
    for (const set of sets) chars.push(set[randomInt(set.length, rng)]);
  }
  while (chars.length < options.length) chars.push(alphabet[randomInt(alphabet.length, rng)]);
  return shuffle(chars, rng).join('');
}

export function generatePassphrase({ words = 5, separator = '-', capitalize = false, addNumber = false } = {}, rng, list = WORDS) {
  const count = Number.isInteger(words) ? words : 5;
  if (count < MIN_WORDS || count > MAX_WORDS) throw new RangeError('words');
  if (count > list.length) throw new RangeError('words');
  const picked = shuffle(list, rng).slice(0, count).map((word) => (capitalize ? word.charAt(0).toUpperCase() + word.slice(1) : word));
  if (addNumber) picked.push(String(randomInt(100, rng)).padStart(2, '0'));
  return picked.join(separator);
}

export function entropyBits(options, { words = 0, listSize = WORD_LIST_SIZE } = {}) {
  if (words) {
    const numberBits = options.addNumber ? Math.log2(100) : 0;
    return words * Math.log2(listSize) + numberBits;
  }
  const size = alphabetFor(options).length;
  return size > 0 ? options.length * Math.log2(size) : 0;
}

export function strengthBand(bits) {
  if (bits < 40) return 'weak';
  if (bits < 60) return 'fair';
  if (bits < 80) return 'strong';
  return 'veryStrong';
}

/** Seconds to exhaust 2^bits at `rate` guesses per second (a lower bound). */
export function secondsToCrack(bits, rate) {
  if (!Number.isFinite(bits) || bits <= 0 || !Number.isFinite(rate) || rate <= 0) return 0;
  return 2 ** bits / rate;
}
