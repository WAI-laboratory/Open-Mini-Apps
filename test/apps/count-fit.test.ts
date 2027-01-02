import {
  TARGETS,
  countCharacters,
  countCjkChars,
  countLatinWords,
  countNoSpaces,
  manuscriptPages,
  manuscriptSheets,
  measure,
  neisBytes,
  targetProgress,
  timeEstimates,
  weightedLength,
} from '../../apps/count-fit/src/count.js';

describe('Count & Fit characters and words', () => {
  test('counts grapheme clusters including emoji and combining marks', () => {
    expect(countCharacters('hello')).toBe(5);
    expect(countCharacters('e\u0301')).toBe(1);
    expect(countCharacters('👨‍👩‍👧‍👦')).toBe(1);
    expect(countCharacters('👍🏽')).toBe(1);
    expect(countCharacters('')).toBe(0);
  });

  test('counts characters without whitespace', () => {
    expect(countNoSpaces('a b\nc\t d')).toBe(4);
    expect(countNoSpaces('  ')).toBe(0);
  });

  test('counts Latin words with apostrophes and hyphens', () => {
    expect(countLatinWords("It's a well-known test.")).toBe(4);
    expect(countLatinWords("don't stop")).toBe(2);
    expect(countLatinWords('12345')).toBe(0);
  });

  test('counts CJK letters but not CJK punctuation', () => {
    expect(countCjkChars('안녕, 世界!。')).toBe(4);
    expect(countCjkChars('こんにちは、世界。')).toBe(7);
    expect(countCjkChars('Hello')).toBe(0);
  });
});

describe('Count & Fit X weighted length', () => {
  test('counts Latin as 1, CJK as 2 and emoji graphemes as 2', () => {
    expect(weightedLength('hello')).toBe(5);
    expect(weightedLength('안녕')).toBe(4);
    expect(weightedLength('hello 世界')).toBe(10);
    expect(weightedLength('🚀')).toBe(2);
    expect(weightedLength('👨‍👩‍👧‍👦')).toBe(2);
  });

  test('counts each URL as 23 and keeps trailing punctuation', () => {
    expect(weightedLength('https://example.com/a/very/long/url')).toBe(23);
    expect(weightedLength('See https://example.com/x now')).toBe(31);
    expect(weightedLength('Read https://example.com/x.')).toBe(29);
  });

  test('handles multiple URLs and newlines', () => {
    const text = 'https://a.example https://b.example\nok';
    expect(weightedLength(text)).toBe(23 + 1 + 23 + 1 + 2);
  });
});

describe('Count & Fit Korean and manuscript counts', () => {
  test('counts NEIS-style bytes', () => {
    expect(neisBytes('가나다')).toBe(9);
    expect(neisBytes('abc 123')).toBe(7);
    expect(neisBytes('가\n나')).toBe(8);
    expect(neisBytes('A\r\nB')).toBe(4);
    expect(neisBytes('')).toBe(0);
  });

  test('counts manuscript sheets ignoring line breaks', () => {
    expect(manuscriptSheets('가나다', 2)).toBe(2);
    expect(manuscriptSheets('가\n나', 2)).toBe(1);
    expect(manuscriptSheets('', 200)).toBe(0);
    expect(manuscriptSheets('가'.repeat(201), 200)).toBe(2);
    expect(manuscriptSheets('가'.repeat(400), 400)).toBe(1);
  });

  test('counts English manuscript pages at 250 words per page', () => {
    const words = (n: number) => Array.from({ length: n }, () => 'word').join(' ');
    expect(manuscriptPages('')).toBe(0);
    expect(manuscriptPages(words(250))).toBe(1);
    expect(manuscriptPages(words(251))).toBe(2);
  });
});

describe('Count & Fit time estimates', () => {
  test('uses 200 wpm reading and 130 wpm speaking for Latin words', () => {
    const words = Array.from({ length: 200 }, () => 'word').join(' ');
    const times = timeEstimates(words);
    expect(times.readingMinutes).toBeCloseTo(1, 6);
    expect(times.speakingMinutes).toBeCloseTo(200 / 130, 6);
  });

  test('uses 400 chars/min reading and 250 chars/min speaking for CJK', () => {
    const cjk = '가'.repeat(400);
    const times = timeEstimates(cjk);
    expect(times.readingMinutes).toBeCloseTo(1, 6);
    expect(times.speakingMinutes).toBeCloseTo(400 / 250, 6);
  });

  test('mixes Latin words and CJK characters', () => {
    const text = `${Array.from({ length: 100 }, () => 'word').join(' ')} ${'가'.repeat(200)}`;
    const times = timeEstimates(text);
    expect(times.readingMinutes).toBeCloseTo(1, 6);
    expect(times.speakingMinutes).toBeCloseTo(100 / 130 + 200 / 250, 6);
  });
});

describe('Count & Fit targets and measurements', () => {
  test('measure returns all metrics and handles empty input', () => {
    const empty = measure('');
    expect(empty).toMatchObject({
      characters: 0,
      charactersNoSpaces: 0,
      latinWords: 0,
      cjkChars: 0,
      xWeighted: 0,
      neisBytes: 0,
      manuscriptSheets200: 0,
      manuscriptSheets400: 0,
      manuscriptPages: 0,
      readingMinutes: 0,
      speakingMinutes: 0,
    });
    const sample = measure('Hello 세계 🚀');
    expect(sample.characters).toBe(10);
    expect(sample.latinWords).toBe(1);
    expect(sample.cjkChars).toBe(2);
    expect(sample.xWeighted).toBe(5 + 1 + 4 + 1 + 2);
    expect(sample.neisBytes).toBe(5 + 1 + 6 + 1 + 3);
  });

  test('targetProgress reports remaining, overage and capped percent', () => {
    const target = TARGETS.find((item) => item.id === 'x');
    expect(targetProgress({ xWeighted: 200, characters: 999 }, target)).toEqual({ used: 200, limit: 280, remaining: 80, over: 0, percent: 71 });
    expect(targetProgress({ xWeighted: 300 }, target)).toEqual({ used: 300, limit: 280, remaining: 0, over: 20, percent: 100 });
    expect(targetProgress({ characters: 100 }, { kind: 'chars', limit: 100 })).toEqual({ used: 100, limit: 100, remaining: 0, over: 0, percent: 100 });
  });

  test('targetProgress clamps invalid or huge limits', () => {
    expect(targetProgress({ characters: 0 }, { kind: 'chars', limit: 0 })).toMatchObject({ limit: 1 });
    expect(targetProgress({ characters: 5 }, { kind: 'chars', limit: -10 })).toMatchObject({ limit: 1, over: 4 });
    expect(targetProgress({ characters: 5 }, { kind: 'chars', limit: 999999999 })).toMatchObject({ limit: 1000000 });
    expect(targetProgress({ characters: 5 }, { kind: 'chars', limit: NaN })).toMatchObject({ limit: 1 });
  });

  test('all built-in targets have unique ids and usable limits', () => {
    const ids = TARGETS.map((target) => target.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toContain('x');
    expect(ids).toContain('custom');
    for (const target of TARGETS) {
      expect(target.limit).toBeGreaterThan(0);
      expect(['weighted', 'chars']).toContain(target.kind);
    }
  });
});
