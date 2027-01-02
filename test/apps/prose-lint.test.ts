import {
  CATEGORY_BY_RULE,
  countSyllables,
  excerptAround,
  lineNumberAt,
  lint,
  maskIgnored,
  splitSentences,
  textMetrics,
} from '../../apps/prose-lint/src/prose.js';

describe('Prose Lint masking and sentences', () => {
  test('maskIgnored keeps length and newlines while hiding code, URLs, links, tags and front matter', () => {
    const input = '---\ntitle: Draft\n---\nShe said <b>hello</b> at https://example.com today.\n\n```js\nconst x = is very broken;\n```\nSee [the guide](https://example.com/guide) and `inline code`.';
    const masked = maskIgnored(input);
    expect(masked.length).toBe(input.length);
    expect(masked.split('\n').length).toBe(input.split('\n').length);
    expect(masked).not.toContain('is very broken');
    expect(masked).not.toContain('https://');
    expect(masked).not.toContain('<b>');
    expect(masked).not.toContain('inline code');
    expect(masked).not.toContain('title: Draft');
    expect(masked).toContain('She said');
    expect(masked).toContain('the guide');
  });

  test('splitSentences avoids abbreviations and decimals', () => {
    const text = 'Dr. Smith paid 3.50 dollars. She left! Did she? Yes.';
    const sentences = splitSentences(text);
    expect(sentences.map((sentence) => sentence.text)).toEqual([
      'Dr. Smith paid 3.50 dollars.',
      'She left!',
      'Did she?',
      'Yes.',
    ]);
    expect(sentences[0].start).toBe(0);
    expect(sentences[1].text).toBe('She left!');
  });

  test('empty text has no sentences', () => {
    expect(splitSentences('   ')).toEqual([]);
  });
});

describe('Prose Lint readability', () => {
  test('counts syllables for common words', () => {
    expect(countSyllables('cat')).toBe(1);
    expect(countSyllables('the')).toBe(1);
    expect(countSyllables('table')).toBe(2);
    expect(countSyllables('simple')).toBe(2);
    expect(countSyllables('banana')).toBe(3);
    expect(countSyllables('make')).toBe(1);
    expect(countSyllables('')).toBe(0);
  });

  test('textMetrics ignores code and URLs and returns a readability band', () => {
    const text = 'The cat sat on the mat. It was a good day for a nap.\n\n```js\nconst veryLongCodeLineThatIsIgnoredByTheReadabilityCounter = true;\n```\nhttps://example.com/a/very/long/url/that/should/not/count';
    const metrics = textMetrics(text);
    expect(metrics.words).toBeGreaterThan(10);
    expect(metrics.words).toBeLessThan(25);
    expect(metrics.sentences).toBe(2);
    expect(metrics.flesch).not.toBeNull();
    expect(metrics.grade).not.toBeNull();
    expect(metrics.easeBand).toBe('veryEasy');
    expect(metrics.readingMinutes).toBe(1);
  });

  test('empty textMetrics has null scores', () => {
    const metrics = textMetrics('');
    expect(metrics).toMatchObject({ words: 0, sentences: 0, flesch: null, grade: null, easeBand: null, readingMinutes: 0 });
  });
});

describe('Prose Lint rules', () => {
  const rulesFrom = (text: string) => lint(text).issues.map((issue) => [issue.rule, issue.match.toLowerCase()]);

  test('detects passive voice and skips common adjective participles', () => {
    expect(rulesFrom('The report was written by the team.')).toEqual([['passive', 'was written']]);
    expect(rulesFrom('The task is being completed by Sam.')).toEqual([['passive', 'being completed']]);
    expect(lint('The report is interesting. She was tired.').issues).toEqual([]);
  });

  test('detects adverbs but not allowlisted -ly words or weasel overlaps', () => {
    expect(rulesFrom('She quickly opened the door.')).toEqual([['adverb', 'quickly']]);
    expect(lint('The family only arrived early and likely stayed.').issues).toEqual([]);
    const weasel = lint('That is extremely clear.').issues;
    expect(weasel).toHaveLength(1);
    expect(weasel[0].rule).toBe('weasel');
  });

  test('detects weasel words and phrases', () => {
    const issues = lint('There are many very small details and several kind of rough edges.').issues;
    const matches = issues.map((issue) => [issue.rule, issue.match.toLowerCase()]);
    expect(matches).toContainEqual(['weasel', 'many']);
    expect(matches).toContainEqual(['weasel', 'very']);
    expect(matches).toContainEqual(['weasel', 'several']);
    expect(matches).toContainEqual(['weasel', 'kind of']);
  });

  test('detects wordy phrases with a shorter suggestion', () => {
    const issues = lint('In order to finish due to the fact that it rained, we stayed prior to noon.').issues;
    const wordy = issues.filter((issue) => issue.rule === 'wordy');
    expect(wordy.map((issue) => [issue.match.toLowerCase(), issue.suggestion])).toEqual([
      ['in order to', 'to'],
      ['due to the fact that', 'because'],
      ['prior to', 'before'],
    ]);
    expect(wordy.every((issue) => issue.category === 'clarity')).toBe(true);
  });

  test('detects clichés', () => {
    const issues = lint('At the end of the day, we avoided it like the plague and bite the bullet.').issues;
    const cliches = issues.filter((issue) => issue.rule === 'cliche').map((issue) => issue.match.toLowerCase());
    expect(cliches).toContain('at the end of the day');
    expect(cliches).toContain('bite the bullet');
  });

  test('detects AI-sounding phrases and the not-just pattern', () => {
    const issues = lint("Let's delve into the tapestry of ideas. It’s not just a tool, it’s a partner.").issues;
    const ai = issues.filter((issue) => issue.rule === 'ai').map((issue) => issue.match.toLowerCase());
    expect(ai).toContain('delve into');
    expect(ai).toContain('tapestry of');
    expect(ai.some((match) => match.startsWith("it's not just a tool"))).toBe(true);
    expect(issues.every((issue) => issue.category === 'style'));
  });

  test('detects repeated words but ignores had had', () => {
    expect(rulesFrom('The the report is is ready.')).toEqual([
      ['repetition', 'the the'],
      ['repetition', 'is is'],
    ]);
    expect(lint('She had had enough.').issues).toEqual([]);
  });

  test('detects long sentences with a configurable limit', () => {
    const sentence = 'This sentence has exactly enough words to cross the line for a warning when the limit is small.';
    const result = lint(sentence, { longSentenceWords: 8 });
    const long = result.issues.filter((issue) => issue.rule === 'longSentence');
    expect(long).toHaveLength(1);
    expect(long[0].words).toBeGreaterThan(8);
    expect(long[0].category).toBe('length');
    expect(lint(sentence).issues.filter((issue) => issue.rule === 'longSentence')).toEqual([]);
  });

  test('ignores prose inside code, URLs, HTML tags and markdown links', () => {
    const text = 'The guide is clear.\n\n```js\nconst x = is being very really quickly done;\n```\nCheck https://example.com/very/really and <span class="very quickly">plain</span> [the page](https://example.com/many) or `quite slowly`.';
    const result = lint(text);
    expect(result.issues).toEqual([]);
  });

  test('deduplicates overlapping matches in favor of the longer phrase', () => {
    const issues = lint('This is very unique.').issues;
    const overlapping = issues.filter((issue) => issue.match.toLowerCase() === 'very' || issue.match.toLowerCase() === 'very unique');
    expect(overlapping).toHaveLength(1);
    expect(overlapping[0].rule).toBe('wordy');
  });

  test('issues include category, spans and offsets that match original text', () => {
    const text = 'First line.\nThe report was quickly written by the team.';
    const result = lint(text);
    const passive = result.issues.find((issue) => issue.rule === 'passive');
    expect(passive).toBeTruthy();
    expect(text.slice(passive.start, passive.end)).toBe('was quickly written');
    expect(passive.category).toBe(CATEGORY_BY_RULE.passive);
    expect(lineNumberAt(text, passive.start)).toBe(2);
  });
});

describe('Prose Lint excerpts', () => {
  test('excerptAround keeps the match and adds ellipses outside the text', () => {
    const text = 'Before text here and the very long phrase after.';
    const start = text.indexOf('very long');
    const end = start + 'very long'.length;
    const excerpt = excerptAround(text, start, end, 10);
    expect(excerpt.match).toBe('very long');
    expect(excerpt.before).toContain('…');
    expect(excerpt.after).toContain('…');
    expect(excerpt.before.endsWith('the ')).toBe(true);
    expect(excerpt.after.startsWith(' phrase')).toBe(true);
  });

  test('lineNumberAt counts new lines before the offset', () => {
    expect(lineNumberAt('a\nb\nc', 0)).toBe(1);
    expect(lineNumberAt('a\nb\nc', 2)).toBe(2);
    expect(lineNumberAt('a\nb\nc', 4)).toBe(3);
  });
});
