/**
 * Regex helpers. Pure functions; the UI caps input and match counts so a
 * pathological pattern cannot freeze the page indefinitely.
 */

export const FLAGS = ['g', 'i', 'm', 's', 'u', 'y'];
export const MAX_PATTERN = 1000;
export const MAX_TEXT = 100000;
export const MAX_MATCHES = 1000;

export function stripDelimiters(input) {
  const text = String(input ?? '').trim();
  if (!text.startsWith('/')) return { pattern: text, flags: '' };
  for (let i = text.length - 1; i > 0; i -= 1) {
    if (text[i] !== '/') continue;
    let backslashes = 0;
    for (let j = i - 1; j >= 0 && text[j] === '\\'; j -= 1) backslashes += 1;
    if (backslashes % 2 === 0) return { pattern: text.slice(1, i), flags: text.slice(i + 1) };
  }
  return { pattern: text, flags: '' };
}

export function normalizeFlags(flags) {
  return [...new Set(String(flags ?? '').split(''))].filter((flag) => FLAGS.includes(flag)).join('');
}

export function compile(pattern, flags = '') {
  if (typeof pattern !== 'string' || pattern.length > MAX_PATTERN) return { ok: false, error: 'pattern' };
  const clean = normalizeFlags(flags);
  try {
    return { ok: true, regex: new RegExp(pattern, clean), flags: clean };
  } catch (error) {
    return { ok: false, error: String(error && error.message ? error.message : error) };
  }
}

export function findMatches(pattern, flags, text, limit = MAX_MATCHES) {
  const compiled = compile(pattern, flags);
  if (!compiled.ok) return { ok: false, error: compiled.error, matches: [] };
  if (String(text ?? '').length > MAX_TEXT) return { ok: false, error: 'text', matches: [] };
  const global = compiled.flags.includes('g') || compiled.flags.includes('y');
  const regex = new RegExp(pattern, global ? compiled.flags : `${compiled.flags}g`);
  const source = String(text ?? '');
  const matches = [];
  let truncated = false;
  let match;
  while ((match = regex.exec(source)) !== null) {
    matches.push({
      index: match.index,
      text: match[0],
      groups: match.slice(1),
      named: match.groups ? { ...match.groups } : null,
    });
    if (matches.length >= limit) {
      truncated = true;
      break;
    }
    if (match[0] === '') {
      regex.lastIndex += 1;
      if (regex.lastIndex > source.length) break;
    }
    if (!global) break;
  }
  return { ok: true, matches, truncated, flags: compiled.flags };
}

export function replaceText(pattern, flags, text, replacement) {
  const compiled = compile(pattern, flags);
  if (!compiled.ok) return { ok: false, error: compiled.error };
  try {
    return { ok: true, result: String(text ?? '').replace(compiled.regex, String(replacement ?? '')) };
  } catch (error) {
    return { ok: false, error: String(error && error.message ? error.message : error) };
  }
}

const SIMPLE = {
  '\\d': 'digit (0–9)',
  '\\D': 'not a digit',
  '\\w': 'word character (letter, digit, _)',
  '\\W': 'not a word character',
  '\\s': 'whitespace',
  '\\S': 'not whitespace',
  '\\b': 'word boundary',
  '\\B': 'not a word boundary',
  '.': 'any character except a newline (unless s)',
  '^': 'start of text or line (with m)',
  $: 'end of text or line (with m)',
  '*': 'zero or more',
  '+': 'one or more',
  '?': 'zero or one (or lazy when after a quantifier)',
  '|': 'alternation',
  '()': 'capture group',
  '(?:)': 'non-capturing group',
  '(?=)': 'positive lookahead',
  '(?!)': 'negative lookahead',
  '(?<=)': 'positive lookbehind (if supported)',
  '(?<!)': 'negative lookbehind (if supported)',
};

/** A deliberately small, readable explanation of the pattern's top-level tokens. */
export function explain(pattern) {
  const source = String(pattern ?? '');
  const out = [];
  for (let i = 0; i < source.length; ) {
    if (source[i] === '\\' && i + 1 < source.length) {
      const token = source.slice(i, i + 2);
      out.push({ token, description: SIMPLE[token] || `escaped ${source[i + 1]}` });
      i += 2;
      continue;
    }
    if (source[i] === '[') {
      let j = i + 1;
      if (source[j] === '^') j += 1;
      if (source[j] === ']') j += 1;
      while (j < source.length && source[j] !== ']') {
        if (source[j] === '\\') j += 1;
        j += 1;
      }
      const token = source.slice(i, Math.min(j + 1, source.length));
      out.push({ token, description: 'character set' });
      i = Math.min(j + 1, source.length);
      continue;
    }
    if (source.startsWith('(?<', i) && source[i + 3] !== '=' && source[i + 3] !== '!') {
      const end = source.indexOf('>', i);
      if (end !== -1) {
        const token = source.slice(i, end + 1);
        out.push({ token, description: 'named capture group' });
        i = end + 1;
        continue;
      }
    }
    if (source.startsWith('(?:', i)) {
      out.push({ token: '(?:', description: SIMPLE['(?:)'] });
      i += 3;
      continue;
    }
    if (source.startsWith('(?=', i) || source.startsWith('(?!', i) || source.startsWith('(?<=', i) || source.startsWith('(?<!', i)) {
      const len = source[i + 2] === '<' ? 4 : 3;
      out.push({ token: source.slice(i, i + len), description: SIMPLE[source.slice(i, i + len)] || 'lookaround' });
      i += len;
      continue;
    }
    if (source[i] === '(') {
      out.push({ token: '()', description: SIMPLE['()'] });
      i += 1;
      continue;
    }
    if (source[i] === '{') {
      const end = source.indexOf('}', i);
      if (end !== -1) {
        const token = source.slice(i, end + 1);
        out.push({ token, description: 'repetition range' });
        i = end + 1;
        continue;
      }
    }
    const token = source[i];
    out.push({ token, description: SIMPLE[token] || (/\s/.test(token) ? 'literal whitespace' : `literal “${token}”`) });
    i += 1;
  }
  return out;
}

export function catastrophic(pattern) {
  const source = String(pattern ?? '');
  return /(\([^)]*[+*][^)]*\)[+*])/.test(source) || /(\\[1-9])/.test(source) || /(\.\*){2,}/.test(source);
}

export function highlightSegments(text, matches) {
  const source = String(text ?? '');
  const out = [];
  let cursor = 0;
  for (const match of matches) {
    if (match.index < cursor) continue;
    if (match.index > cursor) out.push({ text: source.slice(cursor, match.index), match: false });
    out.push({ text: match.text || '', match: true });
    cursor = match.index + match.text.length;
  }
  if (cursor < source.length) out.push({ text: source.slice(cursor), match: false });
  return out;
}
