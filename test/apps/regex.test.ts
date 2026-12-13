import {
  catastrophic,
  compile,
  explain,
  findMatches,
  highlightSegments,
  normalizeFlags,
  replaceText,
  stripDelimiters,
} from '../../apps/regex/src/regex.js';
import { STRINGS } from '../../apps/regex/src/strings.js';

describe('Regex', () => {
  test('built-in example patterns compile', () => {
    const keys = Object.keys(STRINGS.en).filter((key) => key.startsWith('example') && key.endsWith('Pattern'));
    expect(keys.length).toBeGreaterThanOrEqual(10);
    for (const key of keys) expect(() => new RegExp((STRINGS.en as Record<string, string>)[key])).not.toThrow();
  });

  test('strips delimiters', () => {
    expect(stripDelimiters('/ab+c/gi')).toEqual({ pattern: 'ab+c', flags: 'gi' });
    expect(stripDelimiters('/a\\/b/g')).toEqual({ pattern: 'a\\/b', flags: 'g' });
    expect(stripDelimiters('plain')).toEqual({ pattern: 'plain', flags: '' });
  });

  test('normalizes flags', () => {
    expect(normalizeFlags('ggixz')).toBe('gi');
    expect(normalizeFlags('')).toBe('');
  });

  test('compiles valid and invalid patterns', () => {
    expect(compile('a+').ok).toBe(true);
    expect(compile('(').ok).toBe(false);
    expect(compile('a', 'z')).toEqual(expect.objectContaining({ ok: true, flags: '' }));
  });

  test('finds global matches and groups', () => {
    const result = findMatches('(\\w+)-(\\d+)', 'g', 'a-1 b-22 c-333');
    expect(result.ok).toBe(true);
    expect(result.matches).toHaveLength(3);
    expect(result.matches[1]).toMatchObject({ index: 4, text: 'b-22', groups: ['b', '22'] });
    expect(result.truncated).toBe(false);
  });

  test('named groups', () => {
    const result = findMatches('(?<word>\\w+)', 'g', 'one two');
    expect(result.matches[0].named).toEqual({ word: 'one' });
  });

  test('non-global returns only the first match', () => {
    const result = findMatches('\\d', '', '1 2 3');
    expect(result.matches).toHaveLength(1);
    expect(result.matches[0].text).toBe('1');
  });

  test('zero-length matches advance safely', () => {
    const result = findMatches('^', 'gm', 'a\nb\nc');
    expect(result.matches).toHaveLength(3);
  });

  test('replace preview', () => {
    expect(replaceText('(\\w+)@(\\w+)', 'g', 'a@b c@d', '$2:$1')).toEqual({ ok: true, result: 'b:a d:c' });
    expect(replaceText('(', '', 'a', 'x').ok).toBe(false);
  });

  test('explains common tokens', () => {
    const tokens = explain('^(\\d{3})-[a-z]+$');
    expect(tokens.map((t) => t.token)).toContain('^');
    expect(tokens.map((t) => t.token)).toContain('\\d');
    expect(tokens.map((t) => t.token)).toContain('{3}');
    expect(tokens.map((t) => t.token)).toContain('$');
  });

  test('catastrophic heuristic and highlight segments', () => {
    expect(catastrophic('(a+)+$')).toBe(true);
    expect(catastrophic('abc')).toBe(false);
    const segments = highlightSegments('a1 b2', findMatches('\\d', 'g', 'a1 b2').matches);
    expect(segments.map((s) => [s.text, s.match])).toEqual([
      ['a', false],
      ['1', true],
      [' b', false],
      ['2', true],
    ]);
  });
});
