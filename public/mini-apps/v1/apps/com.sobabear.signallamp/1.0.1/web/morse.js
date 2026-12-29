/**
 * Signal Lamp — pure Morse encoding and timing. No DOM.
 *
 * Timing follows the International Morse standard (PARIS): one unit is
 * 1200 / WPM milliseconds; a dash is three units, gaps inside a letter are
 * one unit, gaps between letters are three and between words are seven.
 */

export const MORSE = {
  A: '.-',
  B: '-...',
  C: '-.-.',
  D: '-..',
  E: '.',
  F: '..-.',
  G: '--.',
  H: '....',
  I: '..',
  J: '.---',
  K: '-.-',
  L: '.-..',
  M: '--',
  N: '-.',
  O: '---',
  P: '.--.',
  Q: '--.-',
  R: '.-.',
  S: '...',
  T: '-',
  U: '..-',
  V: '...-',
  W: '.--',
  X: '-..-',
  Y: '-.--',
  Z: '--..',
  0: '-----',
  1: '.----',
  2: '..---',
  3: '...--',
  4: '....-',
  5: '.....',
  6: '-....',
  7: '--...',
  8: '---..',
  9: '----.',
  '.': '.-.-.-',
  ',': '--..--',
  '?': '..--..',
  "'": '.----.',
  '!': '-.-.--',
  '/': '-..-.',
  '(': '-.--.',
  ')': '-.--.-',
  '&': '.-...',
  ':': '---...',
  ';': '-.-.-.',
  '=': '-...-',
  '+': '.-.-.',
  '-': '-....-',
  _: '..--.-',
  '"': '.-..-.',
  $: '...-..-',
  '@': '.--.-.',
};

export const CHARSET = Object.keys(MORSE);
export const MAX_CHARS = 80;
export const SPEEDS = [5, 10, 15, 20];
export const WPM_MIN = 5;
export const WPM_MAX = 20;
export const WPM_DEFAULT = 12;

export function cleanWpm(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return WPM_DEFAULT;
  return Math.max(WPM_MIN, Math.min(WPM_MAX, Math.round(number)));
}

/** Uppercase, keep supported characters and single spaces, cap at MAX_CHARS. */
export function normalizeText(input) {
  const source = String(input ?? '').normalize('NFC').toUpperCase();
  let out = '';
  for (const char of source) {
    if (char === ' ' || char === '\n' || char === '\t' || char === '\r') {
      if (out && !out.endsWith(' ')) out += ' ';
    } else if (MORSE[char]) {
      out += char;
    }
  }
  return out.trim().slice(0, MAX_CHARS).trim();
}

/** One entry per playable letter: { char, code, word }. */
export function lettersFor(input) {
  const clean = normalizeText(input);
  if (!clean) return [];
  const letters = [];
  clean.split(' ').forEach((word, wordIndex) => {
    for (const char of word) letters.push({ char, code: MORSE[char], word: wordIndex });
  });
  return letters;
}

/** "SOS" → "... --- ...", words joined with " / ". */
export function textToMorse(input) {
  const clean = normalizeText(input);
  if (!clean) return '';
  return clean
    .split(' ')
    .map((word) => [...word].map((char) => MORSE[char]).join(' '))
    .join(' / ');
}

export function unitMs(wpm) {
  return 1200 / cleanWpm(wpm);
}

/**
 * The full on/off timeline. Each step is { on, startMs, ms, letter, symbol }:
 * letter indexes `letters`, symbol indexes the letter's code (or -1 for a gap).
 */
export function buildSchedule(input, wpm) {
  const clean = normalizeText(input);
  const letters = lettersFor(clean);
  const pace = cleanWpm(wpm);
  const unit = unitMs(pace);
  if (!letters.length) return { text: '', letters: [], steps: [], durationMs: 0, wpm: pace };
  const steps = [];
  let time = 0;
  const push = (on, units, letter, symbol) => {
    const ms = units * unit;
    steps.push({ on, startMs: time, ms, letter, symbol });
    time += ms;
  };
  for (let index = 0; index < letters.length; index += 1) {
    const letter = letters[index];
    const symbols = letter.code;
    for (let symbol = 0; symbol < symbols.length; symbol += 1) {
      push(true, symbols[symbol] === '.' ? 1 : 3, index, symbol);
      if (symbol < symbols.length - 1) push(false, 1, index, -1);
    }
    const next = letters[index + 1];
    if (next) push(false, next.word === letter.word ? 3 : 7, index, -1);
  }
  return { text: clean, letters, steps, durationMs: time, wpm: pace };
}

/** "2.7" (seconds, one decimal unless exact) for duration hints. */
export function secondsLabel(ms) {
  const seconds = Math.max(0, ms) / 1000;
  const rounded = Math.round(seconds * 10) / 10;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
}

/** Collapse runs of off steps? Not needed; kept for tooling and tests. */
export function countPulses(schedule) {
  return schedule.steps.filter((step) => step.on).length;
}
