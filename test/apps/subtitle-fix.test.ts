import {
  PRESETS,
  analyze,
  extendShortCues,
  fixAll,
  fixTimings,
  formatTime,
  hasMarkup,
  parseSubtitles,
  parseTime,
  shiftTimings,
  stringifySubtitles,
  stripAllMarkup,
  stripMarkup,
  textWidth,
  visibleChars,
  wrapLine,
  wrapLongLines,
} from '../../apps/subtitle-fix/src/subtitle.js';

describe('Subtitle Fix parsing', () => {
  test('parses SRT and WebVTT timestamps', () => {
    expect(parseTime('00:00:01,500')).toBe(1500);
    expect(parseTime('00:01:02.050')).toBe(62050);
    expect(parseTime('1:02,500')).toBe(62500);
    expect(parseTime('not a time')).toBeNull();
    expect(formatTime(62500)).toBe('00:01:02,500');
    expect(formatTime(62500, '.')).toBe('00:01:02.500');
    expect(formatTime(-50)).toBe('00:00:00,000');
  });

  test('parses SRT with BOM, CRLF and missing index', () => {
    const input = '\uFEFF1\r\n00:00:01,000 --> 00:00:03,000\r\nHello\r\nworld\r\n\r\n00:00:04,000 --> 00:00:05,500\r\nSecond cue\r\n';
    const result = parseSubtitles(input);
    expect(result.format).toBe('srt');
    expect(result.skipped).toBe(0);
    expect(result.cues).toEqual([
      { start: 1000, end: 3000, text: 'Hello\nworld' },
      { start: 4000, end: 5500, text: 'Second cue' },
    ]);
  });

  test('parses WebVTT header, notes, identifiers and cue settings', () => {
    const input = 'WEBVTT\nKind: captions\n\nNOTE ignore this block\nstill a note\n\nSTYLE\n::cue { color: white }\n\ncue-1\n00:00:01.000 --> 00:00:02.500 line:90% align:middle\nHello VTT\n\n00:00:03.000 --> 00:00:04.000\nSecond\n';
    const result = parseSubtitles(input);
    expect(result.format).toBe('vtt');
    expect(result.skipped).toBe(0);
    expect(result.cues).toEqual([
      { start: 1000, end: 2500, text: 'Hello VTT' },
      { start: 3000, end: 4000, text: 'Second' },
    ]);
  });

  test('skips malformed blocks and counts them', () => {
    const input = '00:00:01,000 --> 00:00:02,000\nGood\n\nnot a cue\n\n00:00:03,000 --> bad\nBroken\n\n00:00:04,000 --> 00:00:05,000\nAlso good';
    const result = parseSubtitles(input);
    expect(result.cues.map((cue) => cue.text)).toEqual(['Good', 'Also good']);
    expect(result.skipped).toBe(2);
  });

  test('handles two SRT cues in one block without a blank line', () => {
    const input = '1\n00:00:01,000 --> 00:00:02,000\nFirst\n2\n00:00:03,000 --> 00:00:04,000\nSecond';
    const result = parseSubtitles(input);
    expect(result.cues).toEqual([
      { start: 1000, end: 2000, text: 'First' },
      { start: 3000, end: 4000, text: 'Second' },
    ]);
  });

  test('empty input is empty', () => {
    expect(parseSubtitles('   ')).toEqual({ format: 'srt', cues: [], skipped: 0 });
  });
});

describe('Subtitle Fix helpers', () => {
  test('strips HTML, WebVTT timestamp and ASS tags but keeps plain text', () => {
    expect(stripMarkup('<i>Hello</i> <font color="#fff">world</font>')).toBe('Hello world');
    expect(stripMarkup('<00:00:01.000>Karaoke <c.hi>line</c>')).toBe('Karaoke line');
    expect(stripMarkup('{\\an8}Top line\\NSecond\\hthird')).toBe('Top line\nSecond third');
    expect(stripMarkup('1 < 2 and <3')).toBe('1 < 2 and <3');
    expect(hasMarkup('<i>Hi</i>')).toBe(true);
    expect(hasMarkup('plain text')).toBe(false);
  });

  test('visible characters ignore markup and line breaks', () => {
    expect(visibleChars('Hello\nworld')).toBe(11);
    expect(visibleChars('<i>Hi</i>')).toBe(2);
    expect(visibleChars('{\\an8}  ')).toBe(0);
  });

  test('width counts full-width characters as two columns', () => {
    expect(textWidth('hello')).toBe(5);
    expect(textWidth('안녕하세요')).toBe(10);
    expect(textWidth('日本語')).toBe(6);
    expect(textWidth('e\u0301')).toBe(1);
  });

  test('wraps Latin text at spaces and CJK text between characters', () => {
    expect(wrapLine('one two three four', 9)).toEqual(['one two', 'three', 'four']);
    expect(wrapLine('안녕하세요세계', 6)).toEqual(['안녕하', '세요세', '계']);
    expect(wrapLine('short', 42)).toEqual(['short']);
    expect(wrapLongLines([{ start: 0, end: 2000, text: '<i>one two three four</i>' }], { ...PRESETS.standard, maxLineWidth: 9 })[0].text).toBe('<i>one two three four</i>');
  });

  test('reflows a three-line cue into two lines when it fits', () => {
    const cues = wrapLongLines([{ start: 0, end: 3000, text: 'one\ntwo\nthree' }], { ...PRESETS.standard, maxLineWidth: 9 });
    expect(cues[0].text).toBe('one two\nthree');
  });
});

describe('Subtitle Fix analysis', () => {
  const rules = PRESETS.standard;

  test('clean cues produce no issues', () => {
    const result = analyze([
      { start: 0, end: 2000, text: 'Hello world' },
      { start: 2500, end: 4500, text: 'Next line' },
    ], rules);
    expect(result.issues).toEqual([]);
    expect(result.counts).toEqual({ cues: 2, errors: 0, warnings: 0 });
  });

  test('flags reading speed, line width, line count and duration', () => {
    const result = analyze([
      { start: 0, end: 500, text: 'This is a very fast and long subtitle line that cannot be read in half a second' },
      { start: 1000, end: 10000, text: 'a\nb\nc' },
    ], { ...rules, maxDurationMs: 7000 });
    const rulesHit = result.issues.map((issue) => issue.rule);
    expect(rulesHit).toContain('cps');
    expect(rulesHit).toContain('lineWidth');
    expect(rulesHit).toContain('short');
    expect(rulesHit).toContain('lineCount');
    expect(rulesHit).toContain('long');
    expect(result.counts.errors).toBe(0);
    expect(result.counts.warnings).toBeGreaterThan(0);
  });

  test('flags overlap, order, short gap, duplicates, empty, markup and invalid timing', () => {
    const result = analyze([
      { start: 1000, end: 3000, text: 'Same <i>text</i>' },
      { start: 2900, end: 4000, text: 'Same text' },
      { start: 4050, end: 5000, text: 'After gap' },
      { start: 2000, end: 2500, text: 'Out of order' },
      { start: 6000, end: 6000, text: '' },
      { start: 6000, end: 7000, text: '' },
    ], rules);
    const rows = result.issues.map((issue) => [issue.cueIndex, issue.rule, issue.severity]);
    expect(rows).toContainEqual([0, 'markup', 'warning']);
    expect(rows).toContainEqual([1, 'overlap', 'error']);
    expect(rows).toContainEqual([1, 'duplicate', 'warning']);
    expect(rows).toContainEqual([2, 'gap', 'warning']);
    expect(rows).toContainEqual([3, 'order', 'error']);
    expect(rows).toContainEqual([3, 'overlap', 'error']);
    expect(rows).toContainEqual([4, 'timing', 'error']);
    expect(rows).toContainEqual([4, 'empty', 'error']);
    expect(rows).toContainEqual([5, 'empty', 'error']);
    expect(result.counts.errors).toBe(6);
  });
});

describe('Subtitle Fix repairs', () => {
  const rules = PRESETS.standard;

  test('fixTimings sorts and trims the previous cue when it stays long enough', () => {
    const fixed = fixTimings([
      { start: 4000, end: 6000, text: 'B' },
      { start: 1000, end: 3500, text: 'A' },
      { start: 3400, end: 4200, text: 'C' },
    ], rules);
    expect(fixed.map((cue) => cue.text)).toEqual(['A', 'C', 'B']);
    expect(fixed[0].start).toBe(1000);
    expect(fixed[0].end).toBe(3400 - rules.minGapMs);
    expect(fixed[1].start).toBe(3400);
    expect(fixed[2].start).toBeGreaterThanOrEqual(fixed[1].end + rules.minGapMs);
    for (let i = 1; i < fixed.length; i += 1) expect(fixed[i].start).toBeGreaterThanOrEqual(fixed[i - 1].end + rules.minGapMs);
  });

  test('fixTimings shifts the current cue when the previous one is too short to trim', () => {
    const fixed = fixTimings([
      { start: 1000, end: 1500, text: 'A' },
      { start: 1400, end: 2400, text: 'B' },
    ], rules);
    expect(fixed[0]).toEqual({ start: 1000, end: 1500, text: 'A' });
    expect(fixed[1].start).toBe(1500 + rules.minGapMs);
    expect(fixed[1].end - fixed[1].start).toBe(1000);
  });

  test('fixTimings repairs invalid durations and tiny positive gaps', () => {
    const fixed = fixTimings([
      { start: 0, end: 0, text: 'zero' },
      { start: 1000, end: 3000, text: 'first' },
      { start: 3040, end: 4500, text: 'second' },
    ], rules);
    expect(fixed[0].end).toBe(rules.minDurationMs);
    expect(fixed[1].end).toBe(3040 - rules.minGapMs);
  });

  test('extendShortCues extends into available space but never past the next cue', () => {
    const fixed = extendShortCues([
      { start: 0, end: 400, text: 'A' },
      { start: 2000, end: 2500, text: 'B' },
      { start: 3000, end: 3400, text: 'C' },
    ], rules);
    expect(fixed[0].end).toBe(800);
    expect(fixed[1].end).toBe(2000 + rules.minDurationMs);
    expect(fixed[2].end).toBe(3800);
  });

  test('shiftTimings moves every cue and clamps at zero while keeping duration', () => {
    const shifted = shiftTimings([
      { start: 100, end: 900, text: 'A' },
      { start: 2000, end: 3000, text: 'B' },
    ], -500);
    expect(shifted).toEqual([
      { start: 0, end: 800, text: 'A' },
      { start: 1500, end: 2500, text: 'B' },
    ]);
    expect(shiftTimings([{ start: 100, end: 900, text: 'A' }], 250)[0]).toEqual({ start: 350, end: 1150, text: 'A' });
  });

  test('fixAll cleans markup, wraps lines, fixes timing and extends short cues', () => {
    const fixed = fixAll([
      { start: 0, end: 500, text: '<i>This is a long subtitle line that should wrap neatly across two lines</i>' },
      { start: 400, end: 1500, text: 'Next' },
    ], PRESETS.standard);
    expect(fixed).toHaveLength(2);
    expect(fixed[0].text).not.toContain('<i>');
    expect(fixed[0].text.split('\n').length).toBeLessThanOrEqual(2);
    expect(fixed[1].start).toBeGreaterThanOrEqual(fixed[0].end + rules.minGapMs);
    expect(analyze(fixed, PRESETS.standard).counts.errors).toBe(0);
  });

  test('stripAllMarkup removes tags from each cue', () => {
    expect(stripAllMarkup([{ start: 0, end: 1000, text: '<b>Hi</b> {\\an8}there' }])[0].text).toBe('Hi there');
  });

  test('fixAll drops cues that are empty after stripping markup', () => {
    const fixed = fixAll([
      { start: 0, end: 1000, text: '<i>Keep</i>' },
      { start: 2000, end: 3000, text: '<i> </i>' },
    ]);
    expect(fixed).toHaveLength(1);
    expect(fixed[0].text).toBe('Keep');
  });
});

describe('Subtitle Fix output', () => {
  test('stringifies SRT with regenerated numbers', () => {
    const text = stringifySubtitles([
      { start: 1000, end: 2500, text: 'Hello' },
      { start: 3000, end: 4000, text: 'Line one\nLine two' },
    ], 'srt');
    expect(text).toBe('1\n00:00:01,000 --> 00:00:02,500\nHello\n\n2\n00:00:03,000 --> 00:00:04,000\nLine one\nLine two\n');
  });

  test('stringifies WebVTT with a header and dot timestamps', () => {
    const text = stringifySubtitles([{ start: 1000, end: 2500, text: 'Hello' }], 'vtt');
    expect(text).toBe('WEBVTT\n\n00:00:01.000 --> 00:00:02.500\nHello\n');
    expect(stringifySubtitles([], 'vtt')).toBe('WEBVTT\n\n');
    expect(stringifySubtitles([], 'srt')).toBe('');
  });
});
