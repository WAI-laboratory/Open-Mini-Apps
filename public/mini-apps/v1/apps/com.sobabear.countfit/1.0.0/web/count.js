/**
 * Pure text measurement helpers for platform limits, Korean record bytes,
 * manuscript paper and CJK-aware reading/speaking estimates.
 * No DOM or browser APIs are used here so Jest can test everything directly.
 */

export const TARGETS = [
  { id: 'x', kind: 'weighted', limit: 280 },
  { id: 'threads', kind: 'chars', limit: 500 },
  { id: 'instagram', kind: 'chars', limit: 2200 },
  { id: 'youtubeTitle', kind: 'chars', limit: 100 },
  { id: 'youtubeDescription', kind: 'chars', limit: 5000 },
  { id: 'seoTitle', kind: 'chars', limit: 60 },
  { id: 'seoDescription', kind: 'chars', limit: 160 },
  { id: 'custom', kind: 'chars', limit: 1000, custom: true },
];

const CJK_RANGES = [
  [0x1100, 0x11ff],
  [0x2e80, 0x2eff],
  [0x3000, 0x303f],
  [0x3040, 0x30ff],
  [0x3100, 0x312f],
  [0x31f0, 0x31ff],
  [0x3400, 0x4dbf],
  [0x4e00, 0x9fff],
  [0xa960, 0xa97f],
  [0xac00, 0xd7a3],
  [0xd7b0, 0xd7ff],
  [0xf900, 0xfaff],
  [0xff00, 0xffef],
  [0x20000, 0x2a6df],
  [0x2a700, 0x2ebef],
  [0x2f800, 0x2fa1f],
  [0x30000, 0x323af],
];

function isCjkCodePoint(cp) {
  return CJK_RANGES.some(([lo, hi]) => cp >= lo && cp <= hi);
}

function isCjkChar(char) {
  const cp = char.codePointAt(0);
  return cp !== undefined && isCjkCodePoint(cp);
}

function graphemes(text) {
  const value = String(text ?? '');
  if (typeof Intl !== 'undefined' && Intl.Segmenter) {
    return [...new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(value)].map((item) => item.segment);
  }
  return Array.from(value);
}

function stripUrls(text) {
  return String(text ?? '').replace(/<?https?:\/\/[^\s<>]*[^\s<>.,;:!?)"']>?/gi, ' ');
}

/** Count grapheme clusters, so emoji and combining sequences count as one character. */
export function countCharacters(text) {
  return graphemes(text).length;
}

/** Count characters after removing all whitespace. */
export function countNoSpaces(text) {
  return graphemes(String(text ?? '').replace(/\s+/gu, '')).length;
}

/** Count Latin-alphabet words, treating hyphens and apostrophes as internal. */
export function countLatinWords(text) {
  return (String(text ?? '').match(/[A-Za-z]+(?:['’-][A-Za-z]+)*/g) || []).length;
}

const CJK_CHAR_PATTERN = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u;

/** Count CJK letters (Hangul, Han, Hiragana, Katakana), excluding punctuation. */
export function countCjkChars(text) {
  let count = 0;
  for (const char of String(text ?? '')) {
    if (CJK_CHAR_PATTERN.test(char)) count += 1;
  }
  return count;
}

/**
 * X/Twitter weighted length: URLs count as 23, CJK and emoji graphemes count as 2,
 * and other graphemes count as 1.
 */
export function weightedLength(text) {
  const source = String(text ?? '');
  let total = 0;
  const urlPattern = /<?https?:\/\/[^\s<>]*[^\s<>.,;:!?)"']>?/gi;
  let last = 0;
  let match;
  const countSegment = (segment) => {
    let weight = 0;
    for (const grapheme of graphemes(segment)) {
      if (/^\p{Extended_Pictographic}/u.test(grapheme)) weight += 2;
      else if ([...grapheme].some(isCjkChar)) weight += 2;
      else weight += 1;
    }
    return weight;
  };
  while ((match = urlPattern.exec(source))) {
    total += countSegment(source.slice(last, match.index));
    total += 23;
    last = match.index + match[0].length;
  }
  total += countSegment(source.slice(last));
  return total;
}

/**
 * Korean NEIS-style byte count used for school records and cover letters:
 * ASCII, digits, punctuation and spaces count 1, line breaks count 2,
 * and non-ASCII characters (including Hangul) count 3.
 */
export function neisBytes(text) {
  let bytes = 0;
  for (const char of String(text ?? '')) {
    const cp = char.codePointAt(0) ?? 0;
    if (char === '\r') continue;
    if (char === '\n') bytes += 2;
    else if (cp <= 0x7f) bytes += 1;
    else bytes += 3;
  }
  return bytes;
}

/** Number of manuscript sheets for a given characters-per-sheet size, ignoring line breaks. */
export function manuscriptSheets(text, charsPerSheet = 200) {
  const size = Math.max(1, Math.floor(Number(charsPerSheet) || 200));
  const flat = String(text ?? '').replace(/\r?\n/g, '');
  const count = countCharacters(flat);
  return count ? Math.ceil(count / size) : 0;
}

/** Number of English manuscript pages at 250 words per double-spaced page. */
export function manuscriptPages(text) {
  return Math.ceil(countLatinWords(text) / 250);
}

/** Reading and speaking time in minutes; Latin words use wpm, CJK characters use characters/min. */
export function timeEstimates(text) {
  const latinWords = countLatinWords(text);
  const cjkChars = countCjkChars(text);
  return {
    readingMinutes: latinWords / 200 + cjkChars / 400,
    speakingMinutes: latinWords / 130 + cjkChars / 250,
  };
}

/** All measurements for the entered text. */
export function measure(text) {
  const source = String(text ?? '');
  const times = timeEstimates(source);
  return {
    characters: countCharacters(source),
    charactersNoSpaces: countNoSpaces(source),
    latinWords: countLatinWords(source),
    cjkChars: countCjkChars(source),
    xWeighted: weightedLength(source),
    neisBytes: neisBytes(source),
    manuscriptSheets200: manuscriptSheets(source, 200),
    manuscriptSheets400: manuscriptSheets(source, 400),
    manuscriptPages: manuscriptPages(source),
    readingMinutes: times.readingMinutes,
    speakingMinutes: times.speakingMinutes,
  };
}

/** Used/limit/overage for a target preset. */
export function targetProgress(counts, target) {
  const rawLimit = Number(target && target.limit);
  const limit = Number.isFinite(rawLimit) ? Math.max(1, Math.min(1000000, Math.round(rawLimit))) : 1;
  const used = target && target.kind === 'weighted' ? Number(counts && counts.xWeighted) || 0 : Number(counts && counts.characters) || 0;
  const over = Math.max(0, used - limit);
  return {
    used,
    limit,
    remaining: Math.max(0, limit - used),
    over,
    percent: Math.min(100, Math.round((used / limit) * 100)),
  };
}
