import {
  CHARSET,
  MAX_CHARS,
  MORSE,
  SPEEDS,
  WPM_DEFAULT,
  WPM_MAX,
  WPM_MIN,
  buildSchedule,
  cleanWpm,
  countPulses,
  lettersFor,
  normalizeText,
  secondsLabel,
  textToMorse,
  unitMs,
} from '../../apps/signal-lamp/src/morse.js';

describe('Signal Lamp Morse table and text', () => {
  test('the table covers A–Z, 0–9 and the common punctuation', () => {
    expect(Object.keys(MORSE)).toHaveLength(CHARSET.length);
    for (const char of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789.,?!') expect(MORSE[char]).toBeTruthy();
    expect(MORSE.A).toBe('.-');
    expect(MORSE.Z).toBe('--..');
    expect(MORSE[0]).toBe('-----');
    expect(MORSE[9]).toBe('----.');
    for (const code of Object.values(MORSE)) expect(code).toMatch(/^[.-]+$/);
  });

  test('normalizeText uppercases, keeps supported characters and single spaces', () => {
    expect(normalizeText('  hello   world  ')).toBe('HELLO WORLD');
    expect(normalizeText('sos!')).toBe('SOS!');
    expect(normalizeText('안녕 hello')).toBe('HELLO');
    expect(normalizeText('a\n\tb')).toBe('A B');
    expect(normalizeText('')).toBe('');
    expect(normalizeText(null)).toBe('');
    expect(normalizeText('é')).toBe('');
  });

  test('normalizeText caps the message length', () => {
    const long = 'A'.repeat(MAX_CHARS + 20);
    expect(normalizeText(long)).toHaveLength(MAX_CHARS);
    const withSpace = normalizeText(`${'A'.repeat(MAX_CHARS - 1)} B`);
    expect(withSpace).toHaveLength(MAX_CHARS - 1);
  });

  test('lettersFor tracks characters, codes and word boundaries', () => {
    const letters = lettersFor('hi 2');
    expect(letters).toEqual([
      { char: 'H', code: '....', word: 0 },
      { char: 'I', code: '..', word: 0 },
      { char: '2', code: '..---', word: 1 },
    ]);
    expect(lettersFor('   ')).toEqual([]);
  });

  test('textToMorse joins letters with spaces and words with a slash', () => {
    expect(textToMorse('SOS')).toBe('... --- ...');
    expect(textToMorse('hi 2')).toBe('.... .. / ..---');
    expect(textToMorse('hello world')).toBe('.... . .-.. .-.. --- / .-- --- .-. .-.. -..');
    expect(textToMorse('')).toBe('');
    expect(textToMorse('안녕')).toBe('');
  });
});

describe('Signal Lamp timing', () => {
  test('speeds are clamped and rounded', () => {
    expect(SPEEDS).toEqual([5, 10, 15, 20]);
    expect(cleanWpm(undefined)).toBe(WPM_DEFAULT);
    expect(cleanWpm('12')).toBe(12);
    expect(cleanWpm(1)).toBe(WPM_MIN);
    expect(cleanWpm(999)).toBe(WPM_MAX);
    expect(cleanWpm(12.6)).toBe(13);
    expect(cleanWpm(Number.NaN)).toBe(WPM_DEFAULT);
    expect(unitMs(12)).toBeCloseTo(100);
    expect(unitMs(5)).toBeCloseTo(240);
  });

  test('SOS at 12 WPM follows the standard dot, dash and gap lengths', () => {
    const schedule = buildSchedule('sos', 12);
    expect(schedule.text).toBe('SOS');
    expect(schedule.wpm).toBe(12);
    expect(schedule.letters).toHaveLength(3);
    expect(schedule.steps).toHaveLength(17);
    expect(schedule.durationMs).toBeCloseTo(2700);

    const onDurations = schedule.steps.filter((step: any) => step.on).map((step: any) => step.ms);
    expect(onDurations).toEqual([100, 100, 100, 300, 300, 300, 100, 100, 100]);
    expect(countPulses(schedule)).toBe(9);

    const offDurations = schedule.steps.filter((step: any) => !step.on).map((step: any) => step.ms);
    expect(offDurations).toEqual([100, 100, 300, 100, 100, 300, 100, 100]);

    const first = schedule.steps[0];
    expect(first).toMatchObject({ on: true, startMs: 0, letter: 0, symbol: 0 });
    const last = schedule.steps[schedule.steps.length - 1];
    expect(last).toMatchObject({ on: true, letter: 2, symbol: 2 });
    expect(last.startMs + last.ms).toBeCloseTo(schedule.durationMs);
    for (let i = 1; i < schedule.steps.length; i += 1) {
      expect(schedule.steps[i].startMs).toBeCloseTo(schedule.steps[i - 1].startMs + schedule.steps[i - 1].ms);
    }
    expect(schedule.steps.filter((step: any) => step.on).map((step: any) => step.letter)).toEqual([0, 0, 0, 1, 1, 1, 2, 2, 2]);
    expect(schedule.steps.filter((step: any) => step.on).map((step: any) => step.symbol)).toEqual([0, 1, 2, 0, 1, 2, 0, 1, 2]);
  });

  test('gaps are one unit inside a letter, three between letters and seven between words', () => {
    const gapsFor = (text: string) =>
      buildSchedule(text, 10).steps.filter((step: any) => !step.on).map((step: any) => step.ms);
    // unit = 120ms at 10 WPM
    expect(gapsFor('EE')).toEqual([360]);
    expect(gapsFor('E E')).toEqual([840]);
    expect(gapsFor('IE')).toEqual([120, 360]);
    expect(gapsFor('S A')).toEqual([120, 120, 840, 120]);
  });

  test('faster speeds shorten every step proportionally', () => {
    const slow = buildSchedule('hello', 5);
    const fast = buildSchedule('hello', 20);
    expect(slow.durationMs / fast.durationMs).toBeCloseTo(4);
    expect(slow.letters.map((entry: any) => entry.char).join('')).toBe('HELLO');
    expect(fast.durationMs).toBeGreaterThan(0);
  });

  test('empty or unsupported input produces an empty schedule', () => {
    for (const value of ['', '   ', '안녕', null, undefined]) {
      const schedule = buildSchedule(value as any, 12);
      expect(schedule.steps).toEqual([]);
      expect(schedule.durationMs).toBe(0);
      expect(schedule.letters).toEqual([]);
    }
  });

  test('secondsLabel trims trailing zeros', () => {
    expect(secondsLabel(2700)).toBe('2.7');
    expect(secondsLabel(2000)).toBe('2');
    expect(secondsLabel(0)).toBe('0');
    expect(secondsLabel(1005)).toBe('1');
    expect(secondsLabel(3040)).toBe('3');
    expect(secondsLabel(3050)).toBe('3.1');
  });
});
