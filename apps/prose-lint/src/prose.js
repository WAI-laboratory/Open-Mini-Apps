/**
 * Pure English prose checks, readability estimates and text masking.
 * No DOM or browser APIs are used here so Jest can test every rule directly.
 */

export const CATEGORY_BY_RULE = {
  passive: 'clarity',
  adverb: 'clarity',
  weasel: 'clarity',
  wordy: 'clarity',
  cliche: 'style',
  ai: 'style',
  repetition: 'style',
  longSentence: 'length',
};

export const RULE_ORDER = ['passive', 'adverb', 'weasel', 'wordy', 'cliche', 'ai', 'repetition', 'longSentence'];

export const WEASEL_PHRASES = [
  'many',
  'various',
  'very',
  'fairly',
  'several',
  'extremely',
  'exceedingly',
  'quite',
  'remarkably',
  'few',
  'surprisingly',
  'mostly',
  'largely',
  'huge',
  'tiny',
  'relatively',
  'significantly',
  'some',
  'kind of',
  'sort of',
  'a bit',
  'perhaps',
  'maybe',
  'clearly',
  'obviously',
];

export const WORDY_PHRASES = [
  ['due to the fact that', 'because'],
  ['in spite of the fact that', 'although'],
  ['at the present time', 'now'],
  ['at this point in time', 'now'],
  ['in the event that', 'if'],
  ['for the purpose of', 'to'],
  ['with regard to', 'about'],
  ['a large number of', 'many'],
  ['a small number of', 'a few'],
  ['has the ability to', 'can'],
  ['is able to', 'can'],
  ['make a decision', 'decide'],
  ['take into consideration', 'consider'],
  ['on a daily basis', 'daily'],
  ['in the near future', 'soon'],
  ['prior to', 'before'],
  ['subsequent to', 'after'],
  ['each and every', 'every'],
  ['first and foremost', 'first'],
  ['in order to', 'to'],
  ['personal opinion', 'opinion'],
  ['advance planning', 'planning'],
  ['close proximity', 'proximity'],
  ['end result', 'result'],
  ['final outcome', 'outcome'],
  ['basic fundamentals', 'fundamentals'],
  ['completely eliminate', 'eliminate'],
  ['unexpected surprise', 'surprise'],
  ['absolutely essential', 'essential'],
  ['new innovation', 'innovation'],
  ['very unique', 'unique'],
  ['join together', 'join'],
  ['repeat again', 'repeat'],
  ['return back', 'return'],
  ['free gift', 'gift'],
  ['past history', 'history'],
];

export const CLICHE_PHRASES = [
  'at the end of the day',
  'think outside the box',
  'low-hanging fruit',
  'avoid like the plague',
  'beat around the bush',
  'bite the bullet',
  'easier said than done',
  'few and far between',
  'last but not least',
  'needle in a haystack',
  'on the same page',
  'piece of cake',
  'play it by ear',
  'the tip of the iceberg',
  'when it rains it pours',
  'in this day and age',
  'it goes without saying',
  'the fact of the matter is',
  'in the nick of time',
  'at the drop of a hat',
];

export const AI_PHRASES = [
  'in today’s fast-paced world',
  "in today's fast-paced world",
  'in the ever-evolving landscape',
  'in an ever-evolving landscape',
  'delve into',
  'delves into',
  'delving into',
  'tapestry of',
  'a testament to',
  'stands as a testament',
  'unlock the full potential',
  'unlock the potential',
  'unleash the power',
  'game-changer',
  'game changer',
  'paradigm shift',
  "it's worth noting that",
  'it is worth noting that',
  "it is important to note that",
  "it's important to note that",
  'navigate the complexities of',
  'navigating the complexities of',
  'a myriad of',
  'serve as a reminder',
  'serves as a reminder',
  'underscores the importance of',
  'pave the way for',
  'paving the way for',
  'dive deep into',
  "let's dive in",
  "let's explore",
];

export const ADVERB_ALLOWLIST = new Set([
  'only',
  'early',
  'family',
  'friendly',
  'likely',
  'lovely',
  'lonely',
  'silly',
  'ugly',
  'holy',
  'daily',
  'weekly',
  'monthly',
  'yearly',
  'hourly',
  'timely',
  'costly',
  'lively',
  'deadly',
  'elderly',
  'curly',
  'chilly',
  'supply',
  'apply',
  'reply',
  'multiply',
  'rely',
  'assembly',
  'anomaly',
  'july',
  'italy',
  'ally',
  'bully',
  'dolly',
  'jelly',
  'belly',
  'rally',
  'tally',
  'firefly',
  'butterfly',
  'monopoly',
]);

const IRREGULAR_PARTICIPLES = new Set([
  'born',
  'begun',
  'broken',
  'built',
  'bought',
  'caught',
  'chosen',
  'done',
  'drawn',
  'driven',
  'drunk',
  'eaten',
  'fallen',
  'felt',
  'flown',
  'found',
  'forgotten',
  'frozen',
  'given',
  'gone',
  'gotten',
  'grown',
  'heard',
  'held',
  'hidden',
  'kept',
  'known',
  'laid',
  'led',
  'left',
  'lent',
  'lost',
  'made',
  'meant',
  'met',
  'paid',
  'put',
  'read',
  'ridden',
  'risen',
  'rung',
  'said',
  'seen',
  'sent',
  'set',
  'shaken',
  'shown',
  'shut',
  'sung',
  'sunk',
  'sat',
  'slept',
  'sold',
  'spent',
  'spoken',
  'stolen',
  'stood',
  'sworn',
  'taken',
  'taught',
  'thought',
  'thrown',
  'told',
  'torn',
  'understood',
  'woken',
  'won',
  'worn',
  'written',
]);

const PASSIVE_ADJECTIVES = new Set([
  'bored',
  'confused',
  'crowded',
  'excited',
  'interested',
  'married',
  'pleased',
  'satisfied',
  'scared',
  'surprised',
  'talented',
  'tired',
  'worried',
]);

const ABBREVIATIONS = new Set([
  'mr',
  'mrs',
  'ms',
  'dr',
  'prof',
  'sr',
  'jr',
  'st',
  'vs',
  'etc',
  'e.g',
  'i.e',
  'fig',
  'no',
  'u.s',
  'u.k',
]);

const WORD_PATTERN = /[A-Za-z]+(?:['’\-][A-Za-z]+)*/g;

function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function blankPreservingNewlines(match) {
  return match.replace(/[^\n]/g, ' ');
}

/** Replace code, URLs, HTML tags, link destinations and front matter with spaces, keeping offsets and newlines. */
export function maskIgnored(text) {
  let masked = String(text ?? '');
  const rules = [
    /^---\n[\s\S]*?\n---(?=\n|$)/,
    /```[\s\S]*?(?:```|$)/g,
    /~~~[\s\S]*?(?:~~~|$)/g,
    /`[^`\n]*`/g,
    /\]\([^)\n]+\)/g,
    /<?https?:\/\/[^\s<>]*[^\s<>.,;:!?)"']>?/gi,
    /<\/?[a-zA-Z][^>]*>/g,
    /<!--[\s\S]*?-->/g,
  ];
  masked = masked.replace(rules[0], blankPreservingNewlines);
  for (const pattern of rules.slice(1)) masked = masked.replace(pattern, blankPreservingNewlines);
  return masked;
}

/** Split masked text into sentence ranges without breaking on common abbreviations or decimals. */
export function splitSentences(text) {
  const source = String(text ?? '');
  const sentences = [];
  let start = 0;
  const pushRange = (from, to) => {
    let a = from;
    let b = to;
    while (a < b && /\s/.test(source[a])) a += 1;
    while (b > a && /\s/.test(source[b - 1])) b -= 1;
    if (b > a) sentences.push({ start: a, end: b, text: source.slice(a, b) });
  };
  const boundary = /[.!?]+(?=\s+|$)/g;
  let match;
  while ((match = boundary.exec(source))) {
    const endIndex = match.index + match[0].length;
    const before = source.slice(Math.max(0, match.index - 12), match.index);
    const tokenMatch = /([A-Za-z.]+)$/.exec(before);
    const token = tokenMatch ? tokenMatch[1].replace(/\.+$/g, '').toLowerCase() : '';
    const prevChar = match.index > 0 ? source[match.index - 1] : '';
    const nextChar = source[endIndex] ?? '';
    if (match[0] === '.' && /\d/.test(prevChar) && /\d/.test(nextChar)) continue;
    if (match[0] === '.' && ABBREVIATIONS.has(token)) continue;
    if (match[0] === '.' && /^[A-Za-z]$/.test(token)) continue;
    pushRange(start, endIndex);
    start = endIndex;
  }
  pushRange(start, source.length);
  return sentences;
}

/** Approximate English syllable count for readability formulas. */
export function countSyllables(word) {
  const raw = String(word ?? '').toLowerCase();
  let w = raw.replace(/[^a-z]/g, '');
  if (!w) return 0;
  if (w.length <= 3) return 1;
  const endsLe = /[^aeiouy]le$/.test(w);
  if (endsLe) w = w.slice(0, -2);
  else if (w.endsWith('e')) w = w.slice(0, -1);
  w = w.replace(/^y/, '');
  const groups = w.match(/[aeiouy]{1,2}/g);
  let count = groups ? groups.length : 0;
  if (endsLe) count += 1;
  return Math.max(1, count);
}

function wordsOf(text) {
  return String(text ?? '').match(WORD_PATTERN) || [];
}

function easeBand(score) {
  if (score === null) return null;
  if (score >= 80) return 'veryEasy';
  if (score >= 65) return 'easy';
  if (score >= 50) return 'standard';
  if (score >= 30) return 'difficult';
  return 'veryDifficult';
}

/** Word/sentence/syllable counts, Flesch Reading Ease, Flesch-Kincaid Grade and reading time. */
export function textMetrics(text) {
  const masked = maskIgnored(text);
  const words = wordsOf(masked);
  const sentences = splitSentences(masked);
  const wordCount = words.length;
  const sentenceCount = sentences.length;
  const syllableCount = words.reduce((total, word) => total + countSyllables(word), 0);
  const wordsPerSentence = sentenceCount ? wordCount / sentenceCount : 0;
  const syllablesPerWord = wordCount ? syllableCount / wordCount : 0;
  const flesch = wordCount && sentenceCount ? Math.round((206.835 - 1.015 * wordsPerSentence - 84.6 * syllablesPerWord) * 10) / 10 : null;
  const grade = wordCount && sentenceCount ? Math.max(0, Math.round((0.39 * wordsPerSentence + 11.8 * syllablesPerWord - 15.59) * 10) / 10) : null;
  return {
    words: wordCount,
    sentences: sentenceCount,
    syllables: syllableCount,
    avgSentenceWords: sentenceCount ? Math.round(wordsPerSentence * 10) / 10 : 0,
    flesch,
    grade,
    easeBand: easeBand(flesch),
    readingMinutes: wordCount ? Math.max(1, Math.ceil(wordCount / 200)) : 0,
  };
}

function collectPhraseMatches(masked, phrases, rule, category, makeIssue) {
  const sorted = [...phrases].sort((a, b) => String(b).length - String(a).length);
  const pattern = new RegExp(`\\b(?:${sorted.map(escapeRegExp).join('|')})\\b`, 'gi');
  const issues = [];
  let match;
  while ((match = pattern.exec(masked))) {
    issues.push(makeIssue(match[0], match.index, match.index + match[0].length));
  }
  return issues;
}

function collectRule(rule, masked, original, limit) {
  const issues = [];
  const add = (start, end, match, extra = {}) => {
    issues.push({ rule, category: CATEGORY_BY_RULE[rule], start, end, match, ...extra });
  };
  if (rule === 'passive') {
    const pattern = /\b(?:am|is|are|was|were|be|been|being)\b/gi;
    let match;
    while ((match = pattern.exec(masked))) {
      const follow = /^(?:am|is|are|was|were|be|been|being)\s+(?:[A-Za-z]+ly\s+)?([A-Za-z]+)\b/i.exec(masked.slice(match.index));
      if (!follow) continue;
      const participle = follow[1].toLowerCase();
      if (PASSIVE_ADJECTIVES.has(participle)) continue;
      const looksRegular = participle.length > 3 && participle.endsWith('ed');
      if (!IRREGULAR_PARTICIPLES.has(participle) && !looksRegular) continue;
      add(match.index, match.index + follow[0].length, follow[0]);
    }
  } else if (rule === 'adverb') {
    const pattern = /\b([A-Za-z]{3,}ly)\b/gi;
    let match;
    while ((match = pattern.exec(masked))) {
      const word = match[1].toLowerCase();
      if (ADVERB_ALLOWLIST.has(word)) continue;
      if (WEASEL_PHRASES.includes(word)) continue;
      add(match.index, match.index + match[0].length, match[0]);
    }
  } else if (rule === 'weasel') {
    issues.push(...collectPhraseMatches(masked, WEASEL_PHRASES, rule, CATEGORY_BY_RULE[rule], (text, start, end) => ({ rule, category: CATEGORY_BY_RULE[rule], start, end, match: text })));
  } else if (rule === 'wordy') {
    const lookup = new Map(WORDY_PHRASES.map(([phrase, replacement]) => [phrase.toLowerCase(), replacement]));
    issues.push(
      ...collectPhraseMatches(masked, WORDY_PHRASES.map(([phrase]) => phrase), rule, CATEGORY_BY_RULE[rule], (text, start, end) => ({
        rule,
        category: CATEGORY_BY_RULE[rule],
        start,
        end,
        match: text,
        suggestion: lookup.get(text.toLowerCase()) || '',
      })),
    );
  } else if (rule === 'cliche') {
    issues.push(...collectPhraseMatches(masked, CLICHE_PHRASES, rule, CATEGORY_BY_RULE[rule], (text, start, end) => ({ rule, category: CATEGORY_BY_RULE[rule], start, end, match: text })));
  } else if (rule === 'ai') {
    issues.push(...collectPhraseMatches(masked, AI_PHRASES, rule, CATEGORY_BY_RULE[rule], (text, start, end) => ({ rule, category: CATEGORY_BY_RULE[rule], start, end, match: text })));
    const pattern = /\bit'?s not (?:just|only) [^.,;!?\n]{2,50},?\s+it'?s\b/gi;
    let match;
    while ((match = pattern.exec(masked))) {
      add(match.index, match.index + match[0].length, match[0]);
    }
  } else if (rule === 'repetition') {
    const pattern = /\b([A-Za-z]+)\s+\1\b/gi;
    let match;
    while ((match = pattern.exec(masked))) {
      if (match[1].toLowerCase() === 'had') continue;
      add(match.index, match.index + match[0].length, match[0]);
    }
  } else if (rule === 'longSentence') {
    for (const sentence of splitSentences(masked)) {
      const words = wordsOf(sentence.text);
      if (words.length > limit) {
        add(sentence.start, sentence.end, original.slice(sentence.start, sentence.end), { words: words.length, limit });
      }
    }
  }
  return issues;
}

function dedupeOverlaps(issues) {
  const sorted = [...issues].sort((a, b) => a.start - b.start || b.end - b.start - (a.end - a.start) || RULE_ORDER.indexOf(a.rule) - RULE_ORDER.indexOf(b.rule));
  const kept = [];
  for (const issue of sorted) {
    if (kept.some((other) => issue.start < other.end && issue.end > other.start)) continue;
    kept.push(issue);
  }
  return kept;
}

/** Lint English prose and return structured issues plus readability metrics. */
export function lint(text, options = {}) {
  const original = String(text ?? '');
  const limit = Number.isFinite(options.longSentenceWords) ? options.longSentenceWords : 30;
  const masked = maskIgnored(original).replace(/[’‘]/g, "'");
  const tokenIssues = [];
  for (const rule of RULE_ORDER) {
    if (rule === 'longSentence') continue;
    tokenIssues.push(...collectRule(rule, masked, original, limit));
  }
  const deduped = dedupeOverlaps(tokenIssues);
  const longIssues = collectRule('longSentence', masked, original, limit);
  const issues = [...deduped, ...longIssues].sort((a, b) => a.start - b.start || RULE_ORDER.indexOf(a.rule) - RULE_ORDER.indexOf(b.rule));
  return { issues, metrics: textMetrics(original) };
}

/** 1-based line number for an offset in the original text. */
export function lineNumberAt(text, offset) {
  const source = String(text ?? '');
  let line = 1;
  const end = Math.max(0, Math.min(source.length, Number(offset) || 0));
  for (let index = 0; index < end; index += 1) {
    if (source[index] === '\n') line += 1;
  }
  return line;
}

/** Build a compact excerpt around [start, end) with a small context window. */
export function excerptAround(text, start, end, radius = 34) {
  const source = String(text ?? '');
  const from = Math.max(0, start - radius);
  const to = Math.min(source.length, end + radius);
  const prefix = from > 0 ? '…' : '';
  const suffix = to < source.length ? '…' : '';
  return {
    before: prefix + source.slice(from, start).replace(/\s+/g, ' '),
    match: source.slice(start, end).replace(/\s+/g, ' '),
    after: source.slice(end, to).replace(/\s+/g, ' ') + suffix,
  };
}
