/* Logic of the published mini-apps. The UI is covered by browser.test.ts. */
import { CATEGORIES, category, convert, convertCurrency, defaultPair, formatNumber, parseNumber, plainNumber, unitIn, visibleUnits } from '../apps/units/src/units.js';
import { preferencesFor, regionOf, safeLocale } from '../kit/kit.js';
import {
  addDays,
  addMonths,
  dLabel,
  dayCount,
  daysBetween,
  daysUntil,
  isValidISODate,
  monthsAndDays,
  nextMilestone,
  nextYearly,
  sortEvents,
  todayISO,
  weeksAndDays,
} from '../apps/countdowns/src/dates.js';
import {
  ENCODING_INPUT_LIMIT,
  base64Decode,
  base64Encode,
  caseVariants,
  convertBase,
  decodeJWT,
  encodingByteCounts,
  formatJSON,
  hexDecode,
  hexEncode,
  htmlDecode,
  htmlEncode,
  parseTime,
  parseURL,
  textStats,
  unicodeEscape,
  unicodeUnescape,
  urlDecode,
} from '../apps/devtools/src/tools.js';
import {
  checkDraw,
  cryptoSource,
  drawNumbers,
  flipCoin,
  makeTeams,
  parseOptions,
  pickOne,
  randomInt,
  remainingOptions,
  rollDice,
  shuffle,
  teamsText,
} from '../apps/pick/src/random.js';
import {
  UNDO_LIMIT,
  bump,
  countersCsv,
  leader,
  newCounter,
  newGame,
  parseWhole,
  progress,
  readCounterForm,
  resetGame,
  score,
  scoreCsv,
  swapSides,
  total as tallyTotal,
  undo,
} from '../apps/tally/src/tally.js';
import {
  allocate,
  currencyDigits,
  defaultCurrency,
  defaultTip,
  evenSplit,
  formatMoney,
  itemizedSplit,
  parseAmount,
  percentOf,
  roundingSteps,
  shareGroups,
  tipGuide,
  tipPresets,
} from '../apps/split/src/split.js';

const u = (c: string, id: string) => unitIn(c, id);
const close = (a: number, b: number, digits = 9) => expect(a).toBeCloseTo(b, digits);

describe('Units', () => {
  test('exact definitions', () => {
    close(convert(1, u('length', 'in'), u('length', 'cm')), 2.54);
    close(convert(1, u('length', 'mi'), u('length', 'km')), 1.609344);
    close(convert(1, u('mass', 'lb'), u('mass', 'kg')), 0.45359237);
    close(convert(1, u('volume', 'gal'), u('volume', 'in3')), 231, 6);
    close(convert(1, u('area', 'pyeong'), u('area', 'm2')), 400 / 121);
    close(convert(1, u('mass', 'don'), u('mass', 'g')), 3.75);
    close(convert(1, u('data', 'gib'), u('data', 'mb')), 1073.741824);
  });

  test('temperature is affine, not proportional', () => {
    close(convert(100, u('temperature', 'c'), u('temperature', 'f')), 212);
    close(convert(-40, u('temperature', 'f'), u('temperature', 'c')), -40);
    close(convert(0, u('temperature', 'k'), u('temperature', 'c')), -273.15);
  });

  test('fuel consumption is inverse', () => {
    close(convert(5, u('fuel', 'l100'), u('fuel', 'kml')), 20);
    close(convert(10, u('fuel', 'kml'), u('fuel', 'mpg')), 23.5214583, 6);
    expect(convert(0, u('fuel', 'l100'), u('fuel', 'kml'))).toBeNaN();
  });

  test('every unit round-trips through its base', () => {
    for (const c of CATEGORIES) {
      for (const from of c.units) {
        for (const to of c.units) {
          const value = 7.25;
          close(convert(convert(value, from, to), to, from), value, 6);
        }
      }
      expect(c.defaults.every((id: string) => unitIn(c, id))).toBe(true);
      expect(new Set(c.units.map((x: any) => x.id)).size).toBe(c.units.length);
    }
    expect(category('length')).toBeDefined();
  });

  test('the store description counts the units correctly', () => {
    expect(CATEGORIES.length).toBe(13);
    expect(CATEGORIES.reduce((n: number, c: any) => n + c.units.length, 0)).toBe(95);
  });

  test('currency goes through the base currency', () => {
    const rates = { base: 'EUR', rates: { USD: 1.1, KRW: 1500 } };
    close(convertCurrency(11, 'USD', 'EUR', rates), 10);
    close(convertCurrency(1, 'USD', 'KRW', rates), 1500 / 1.1);
    expect(convertCurrency(1, 'USD', 'XXX', rates)).toBeNaN();
  });

  test('parsing accepts grouping and decimal commas', () => {
    expect(parseNumber('1,234.5')).toBe(1234.5);
    expect(parseNumber('1.234,5', ',')).toBe(1234.5);
    expect(parseNumber(' -3 ')).toBe(-3);
    expect(parseNumber('1e3')).toBe(1000);
    expect(parseNumber('.5')).toBe(0.5);
    expect(parseNumber('abc')).toBeNaN();
    expect(parseNumber('1.2.3')).toBeNaN();
    expect(parseNumber('')).toBeNaN();
  });

  test('formatting', () => {
    expect(formatNumber(0.3937007874015748, 'en')).toBe('0.3937007874');
    expect(formatNumber(1234567.891, 'en')).toBe('1,234,567.891');
    expect(formatNumber(1e20, 'en')).toBe('1×10²⁰');
    expect(formatNumber(NaN, 'en')).toBe('—');
    expect(plainNumber(0.1 + 0.2)).toBe('0.3');
  });
});

describe('US-first defaults', () => {
  test('the kit reads region, measurement system and temperature unit from the locale', () => {
    expect(regionOf('en-US')).toBe('US');
    expect(regionOf('zh-Hant-TW')).toBe('TW');
    expect(regionOf('es-419')).toBe('419');
    expect(regionOf('en')).toBe('');
    expect(preferencesFor('en-US')).toEqual({ region: 'US', measurementSystem: 'us', temperatureUnit: 'fahrenheit', currency: '' });
    expect(preferencesFor('ko-KR')).toEqual({ region: 'KR', measurementSystem: 'metric', temperatureUnit: 'celsius', currency: '' });
    expect(preferencesFor('en-GB').measurementSystem).toBe('uk');
    // Values a host passes win over the locale (a US user who set metric and Celsius).
    expect(preferencesFor('en-US', { measurementSystem: 'metric', temperatureUnit: 'celsius', currency: 'USD' })).toEqual({
      region: 'US',
      measurementSystem: 'metric',
      temperatureUnit: 'celsius',
      currency: 'USD',
    });
  });

  test('Units: US devices start from US units, Korean devices keep Korean units', () => {
    const us = { measurementSystem: 'us', temperatureUnit: 'fahrenheit' };
    const ko = { korean: true, measurementSystem: 'metric', temperatureUnit: 'celsius' };
    const world = {};
    expect(defaultPair(category('area'), us)).toEqual(['ft2', 'm2']);
    expect(defaultPair(category('area'), ko)).toEqual(['m2', 'pyeong']);
    expect(defaultPair(category('area'), world)).toEqual(['m2', 'ft2']);
    expect(defaultPair(category('temperature'), us)).toEqual(['f', 'c']);
    expect(defaultPair(category('fuel'), us)).toEqual(['mpg', 'l100']);
    expect(defaultPair(category('fuel'), ko)).toEqual(['kml', 'mpg']);
    expect(defaultPair(category('power'), us)).toEqual(['hp', 'kw']);
    expect(defaultPair(category('power'), world)).toEqual(['kw', 'hp']);
    for (const c of CATEGORIES) {
      for (const setting of [us, ko, world]) {
        const pair = defaultPair(c, setting);
        const visible = visibleUnits(c, Boolean((setting as any).korean)).map((x: any) => x.id);
        expect(pair.every((id: string) => visible.includes(id))).toBe(true);
      }
    }
    expect(visibleUnits(category('area'), false).map((x: any) => x.id)).not.toContain('pyeong');
    expect(visibleUnits(category('mass'), false).map((x: any) => x.id)).not.toContain('don');
    expect(visibleUnits(category('mass'), true).map((x: any) => x.id)).toContain('geun');
    // American spelling in English.
    const english = CATEGORIES.flatMap((c: any) => c.units.map((x: any) => x.name.en)).join(' ');
    expect(english).not.toMatch(/metre|litre|tonne/i);
    expect(unitIn('length', 'm').name.en).toBe('Meter');
  });

  test('Split: dollars tip like Americans do', () => {
    expect(defaultCurrency('en-US')).toBe('USD');
    expect(tipPresets('USD')).toEqual([0, 15, 18, 20, 22, 25]);
    expect(defaultTip('USD')).toBe(18);
    expect(defaultTip('CAD')).toBe(18);
    expect(tipPresets('KRW')).toEqual([0, 5, 10, 15, 18, 20]);
    expect(defaultTip('KRW')).toBe(0);
    expect(defaultTip('EUR')).toBe(0);
    expect(tipGuide('USD')).toEqual({ typical: 20, note: 'expected' });
    expect(tipGuide('JPY')).toEqual({ typical: 0, note: 'none' });
    expect(tipGuide('GBP')).toEqual({ typical: 12.5, note: 'service' });
    expect(tipGuide('AUD')).toEqual({ typical: 10, note: 'optional' });
    expect(tipPresets('GBP')).toContain(12.5);
    expect(tipGuide('CHF')).toBeNull();
  });
});

describe('Countdowns', () => {
  test('day counts ignore time zones and daylight saving', () => {
    expect(daysBetween('2026-03-07', '2026-03-09')).toBe(2);
    expect(daysBetween('2026-12-31', '2027-01-01')).toBe(1);
    expect(daysBetween('2024-02-28', '2024-03-01')).toBe(2);
    expect(daysBetween('2026-01-10', '2026-01-01')).toBe(-9);
  });

  test('validates real calendar dates only', () => {
    expect(isValidISODate('2024-02-29')).toBe(true);
    expect(isValidISODate('2026-02-29')).toBe(false);
    expect(isValidISODate('2026-13-01')).toBe(false);
    expect(isValidISODate('26-1-1')).toBe(false);
  });

  test('month arithmetic clamps to the end of shorter months', () => {
    expect(addMonths('2026-01-31', 1)).toBe('2026-02-28');
    expect(addMonths('2024-01-31', 1)).toBe('2024-02-29');
    expect(addMonths('2026-03-15', -3)).toBe('2025-12-15');
    expect(addDays('2026-12-30', 3)).toBe('2027-01-02');
  });

  test('weeks, months and labels', () => {
    expect(weeksAndDays(100)).toEqual({ weeks: 14, days: 2 });
    expect(monthsAndDays('2026-01-31', '2026-03-01')).toEqual({ months: 1, days: 1 });
    expect(dLabel(0)).toBe('D-Day');
    expect(dLabel(12)).toBe('D-12');
    expect(dLabel(-3)).toBe('D+3');
  });

  test('upcoming first (soonest first), then past (most recent first)', () => {
    const events = [
      { id: 'a', date: '2026-12-01' },
      { id: 'b', date: '2027-01-01' },
      { id: 'c', date: '2026-12-10' },
      { id: 'd', date: '2026-11-01' },
      { id: 'e', date: '2026-12-04' },
    ];
    expect(sortEvents(events, '2026-12-04').map((e: any) => e.id)).toEqual(['e', 'c', 'b', 'a', 'd']);
  });

  test('1.1: yearly dates count down to the next anniversary, leap days included', () => {
    expect(nextYearly('1990-04-23', '2026-12-04')).toBe('2027-04-23');
    expect(nextYearly('1990-12-04', '2026-12-04')).toBe('2026-12-04');
    expect(nextYearly('2000-02-29', '2026-01-10')).toBe('2026-02-28');
    expect(nextYearly('2000-02-29', '2027-03-01')).toBe('2028-02-29');
    expect(daysUntil({ date: '1990-12-14', repeat: 'yearly' }, '2026-12-04')).toBe(10);
    expect(daysUntil({ date: '1990-12-14' }, '2026-12-04')).toBe(-13139);
  });

  test('1.1: Korean-style counting makes the first day day 1', () => {
    expect(dayCount('2026-12-04', '2026-12-04')).toBe(1);
    expect(dayCount('2026-08-27', '2026-12-04')).toBe(100);
    expect(nextMilestone('2026-08-27', '2026-12-04')).toEqual({ day: 100, date: '2026-12-04' });
    expect(nextMilestone('2026-08-27', '2026-12-05')).toEqual({ day: 200, date: '2027-03-14' });
  });

  test('today uses the device calendar', () => {
    expect(todayISO(new Date(2026, 0, 5, 23, 59))).toBe('2026-01-05');
  });
});

describe('Dev Tools', () => {
  test('JSON format, sort and errors', () => {
    expect(formatJSON('{"b":1,"a":[1,2]}', { sortKeys: true })).toEqual({ ok: true, output: '{\n  "a": [\n    1,\n    2\n  ],\n  "b": 1\n}' });
    expect(formatJSON('{"a": 1}', { minify: true })).toEqual({ ok: true, output: '{"a":1}' });
    expect(formatJSON('{a}').ok).toBe(false);
  });

  test('Base64 handles UTF-8, URL-safe and binary', () => {
    expect(base64Encode('한글 ✓')).toBe('7ZWc6riAIOKckw==');
    expect(base64Decode('7ZWc6riAIOKckw==')).toEqual({ ok: true, text: '한글 ✓' });
    expect(base64Encode('??>', { urlSafe: true })).toBe('Pz8-');
    expect(base64Decode('Pz8-')).toEqual({ ok: true, text: '??>' });
    expect(base64Decode('/w==')).toEqual({ ok: true, binary: true, hex: 'ff' });
    expect(base64Decode('***').ok).toBe(false);
  });

  test('URL decode and parse', () => {
    expect(urlDecode('a%20b+c')).toEqual({ ok: true, text: 'a b c' });
    expect(urlDecode('%E0%A4%A').ok).toBe(false);
    const parsed: any = parseURL('https://sobabear.com/mini-apps?q=units&x=1#top');
    expect(parsed.params).toEqual([
      ['q', 'units'],
      ['x', '1'],
    ]);
  });

  test('JWT decoding reports expiry without verifying', () => {
    const token =
      'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxIiwiZXhwIjoxNzAwMDAwMDAwLCJpYXQiOjE2OTk5OTk5MDB9.sig';
    const decoded: any = decodeJWT(token, Date.UTC(2026, 0, 1));
    expect(decoded.ok).toBe(true);
    expect(decoded.header.alg).toBe('HS256');
    expect(decoded.payload.sub).toBe('1');
    expect(decoded.expired).toBe(true);
    expect(decoded.times.exp.toISOString()).toBe('2023-11-14T22:13:20.000Z');
    expect(decodeJWT('not.a.jwt').ok).toBe(false);
  });

  test('timestamps in seconds or milliseconds', () => {
    expect(parseTime('1700000000')?.toISOString()).toBe('2023-11-14T22:13:20.000Z');
    expect(parseTime('1700000000000')?.toISOString()).toBe('2023-11-14T22:13:20.000Z');
    expect(parseTime('2026-12-04T00:00:00Z')?.getTime()).toBe(Date.UTC(2026, 11, 4));
    expect(parseTime('soon')).toBeNull();
  });

  test('case variants and text statistics', () => {
    const variants = Object.fromEntries(caseVariants('parseHTTPResponse body'));
    expect(variants.camelCase).toBe('parseHttpResponseBody');
    expect(variants.snake_case).toBe('parse_http_response_body');
    expect(variants['kebab-case']).toBe('parse-http-response-body');
    expect(variants.CONSTANT_CASE).toBe('PARSE_HTTP_RESPONSE_BODY');
    expect(textStats('héllo world\n둘째 줄')).toEqual({ characters: 16, words: 4, lines: 2, bytes: 23 });
  });

  test('number bases of any size', () => {
    expect(convertBase('255', 10)).toEqual({ ok: true, values: { 2: '11111111', 8: '377', 10: '255', 16: 'FF' } });
    expect(convertBase('0xFFFFFFFFFFFFFFFFFF', 16)).toEqual(expect.objectContaining({ ok: true, values: expect.objectContaining({ 10: '4722366482869645213695' }) }));
    expect(convertBase('102', 2).ok).toBe(false);
  });

  test('hex encodes and decodes UTF-8 text strictly', () => {
    expect(hexEncode('한글 😀')).toEqual({ ok: true, text: 'ed959ceab88020f09f9880' });
    expect(hexDecode('ed959c ea b880 20 f0 9f 98 80')).toEqual({ ok: true, text: '한글 😀' });
    expect(hexDecode('')).toEqual({ ok: true, text: '' });
    expect(hexDecode('abc')).toEqual({ ok: false, error: 'odd-hex' });
    expect(hexDecode('zz')).toEqual({ ok: false, error: 'invalid-hex' });
    expect(hexDecode('fffe')).toEqual({ ok: false, error: 'invalid-utf8' });
    expect(hexEncode('\ud800')).toEqual({ ok: false, error: 'lone-surrogate' });
    expect(ENCODING_INPUT_LIMIT).toBe(100000);
  });

  test('encoding byte counts report UTF-8 and UTF-16LE', () => {
    expect(encodingByteCounts('héllo')).toEqual({ ok: true, utf8: 6, utf16le: 10 });
    expect(encodingByteCounts('😀')).toEqual({ ok: true, utf8: 4, utf16le: 4 });
    expect(encodingByteCounts('\ud800')).toEqual({ ok: false, error: 'lone-surrogate' });
  });

  test('HTML entities encode and decode strictly', () => {
    expect(htmlEncode('<a href="x">&\'')).toEqual({ ok: true, text: '&lt;a href=&quot;x&quot;&gt;&amp;&#39;' });
    expect(htmlDecode('&lt;b&gt;&amp;&quot;&#39;&lt;/b&gt;')).toEqual({ ok: true, text: '<b>&"\'</b>' });
    expect(htmlDecode('&#60; &#x1F600; &nbsp;')).toEqual({ ok: true, text: '< 😀 \u00a0' });
    expect(htmlDecode('&bogus;')).toEqual({ ok: false, error: 'unknown-entity' });
    expect(htmlDecode('&amp')).toEqual({ ok: false, error: 'invalid-entity' });
    expect(htmlDecode('&#xD800;')).toEqual({ ok: false, error: 'invalid-codepoint' });
    expect(htmlDecode('&#x110000;')).toEqual({ ok: false, error: 'invalid-codepoint' });
    expect(htmlEncode('\udc00')).toEqual({ ok: false, error: 'lone-surrogate' });
  });

  test('Unicode escapes encode and decode code units and code points', () => {
    expect(unicodeEscape('A😀')).toEqual({ ok: true, text: '\\u0041\\ud83d\\ude00' });
    expect(unicodeUnescape('\\u0041\\uD83D\\uDE00')).toEqual({ ok: true, text: 'A😀' });
    expect(unicodeUnescape('\\u{1F600}')).toEqual({ ok: true, text: '😀' });
    expect(unicodeUnescape('C:\\temp\\u0041')).toEqual({ ok: true, text: 'C:\\tempA' });
    expect(unicodeUnescape('\\u12')).toEqual({ ok: false, error: 'invalid-escape' });
    expect(unicodeUnescape('\\uD83D')).toEqual({ ok: false, error: 'lone-surrogate' });
    expect(unicodeUnescape('\\u{110000}')).toEqual({ ok: false, error: 'invalid-escape' });
    expect(unicodeEscape('\udc00')).toEqual({ ok: false, error: 'lone-surrogate' });
  });
});

/** A fixed sequence of 32-bit values, then a deterministic xorshift stream. */
function sequence(values: number[], seed = 2463534242) {
  let i = 0;
  let x = seed;
  return () => {
    if (i < values.length) return values[i++];
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    return x >>> 0;
  };
}

describe('Pick', () => {
  test('random integers stay in range and reject the biased tail', () => {
    // 2^32 is 1 mod 3, so the last value would favour 0: it is redrawn.
    expect(randomInt(0, 2, sequence([2 ** 32 - 1, 7]))).toBe(1);
    expect(randomInt(5, 5, sequence([]))).toBe(5);
    expect(randomInt(-3, 3, sequence([0]))).toBe(-3);
    expect(() => randomInt(3, 1, sequence([]))).toThrow(RangeError);
    expect(() => randomInt(0, 2 ** 32, sequence([]))).toThrow(RangeError);
  });

  test('a fair die is fair over many rolls', () => {
    const rng = sequence([], 88172645);
    const counts = [0, 0, 0, 0, 0, 0];
    for (let i = 0; i < 60000; i += 1) counts[rollDice(1, 6, rng)[0] - 1] += 1;
    // 10,000 expected per face; ±500 is more than five standard deviations.
    counts.forEach((n) => expect(Math.abs(n - 10000)).toBeLessThan(500));
    expect(() => rollDice(7, 6, rng)).toThrow(RangeError);
    expect(() => rollDice(1, 7, rng)).toThrow(RangeError);
  });

  test('coin, pick and shuffle', () => {
    const rng = sequence([0, 1, 2]);
    expect(flipCoin(rng)).toBe('heads');
    expect(flipCoin(rng)).toBe('tails');
    expect(pickOne(['a', 'b', 'c'], rng)).toBe('c');
    expect(pickOne([], rng)).toBeUndefined();
    const input = ['a', 'b', 'c', 'd', 'e'];
    const out = shuffle(input, sequence([], 1));
    expect([...out].sort()).toEqual(input);
    expect(input).toEqual(['a', 'b', 'c', 'd', 'e']);
  });

  test('number draws: no repeats when asked, and clear errors', () => {
    const lotto = drawNumbers({ min: 1, max: 45, count: 6, unique: true }, sequence([], 5));
    expect(new Set(lotto).size).toBe(6);
    lotto.forEach((n) => expect(n >= 1 && n <= 45).toBe(true));
    expect(drawNumbers({ min: 1, max: 3, count: 3, unique: true }, sequence([], 9)).sort()).toEqual([1, 2, 3]);
    expect(checkDraw({ min: 1.5, max: 3, count: 1, unique: false })).toBe('whole');
    expect(checkDraw({ min: 5, max: 1, count: 1, unique: false })).toBe('order');
    expect(checkDraw({ min: 1, max: 9, count: 0, unique: false })).toBe('count');
    expect(checkDraw({ min: 1, max: 9, count: 101, unique: false })).toBe('count');
    expect(checkDraw({ min: 1, max: 3, count: 4, unique: true })).toBe('notEnough');
    expect(checkDraw({ min: 1, max: 3, count: 4, unique: false })).toBeNull();
  });

  test('lists: blank lines dropped, picks leave one copy at a time', () => {
    expect(parseOptions('  Pizza \n\n Sushi\r\nPizza\n')).toEqual(['Pizza', 'Sushi', 'Pizza']);
    expect(parseOptions('x'.repeat(100))[0]).toHaveLength(80);
    expect(parseOptions(Array.from({ length: 300 }, (_, i) => `o${i}`).join('\n'))).toHaveLength(200);
    expect(remainingOptions(['Pizza', 'Sushi', 'Pizza'], ['Pizza'])).toEqual(['Sushi', 'Pizza']);
    expect(remainingOptions(['a', 'b'], ['a', 'b', 'c'])).toEqual([]);
  });

  test('teams are even and keep everyone', () => {
    const names = ['A', 'B', 'C', 'D', 'E', 'F', 'G'];
    const teams = makeTeams(names, 3, sequence([], 3));
    expect(teams.map((t: string[]) => t.length)).toEqual([3, 2, 2]);
    expect(teams.flat().sort()).toEqual(names);
    expect(() => makeTeams(names, 1, sequence([]))).toThrow(RangeError);
    expect(teamsText([['A', 'B'], ['C']], (n: number) => `Team ${n}`)).toBe('Team 1: A, B\nTeam 2: C');
  });

  test('the app source uses Web Crypto', () => {
    const value = cryptoSource()();
    expect(Number.isInteger(value) && value >= 0 && value < 2 ** 32).toBe(true);
  });
});

describe('Tally', () => {
  test('counters step, never go below zero and cap at 999,999', () => {
    const c = { ...newCounter('1', 'Laps'), step: 5 };
    expect(bump(c, 1).value).toBe(5);
    expect(bump(c, -1).value).toBe(0);
    expect(bump({ ...c, value: 999998 }, 1).value).toBe(999999);
    expect(tallyTotal([{ ...c, value: 3 }, { ...c, value: 4 }])).toBe(7);
  });

  test('goals and the edit form', () => {
    expect(progress({ ...newCounter('1', 'x'), value: 5 })).toBeNull();
    expect(progress({ ...newCounter('1', 'x'), value: 5, target: 10 })).toBe(0.5);
    expect(progress({ ...newCounter('1', 'x'), value: 15, target: 10 })).toBe(1);
    expect(parseWhole('1,000')).toBe(1000);
    expect(parseWhole('-1')).toBeNaN();
    expect(parseWhole('2.5')).toBeNaN();
    expect(readCounterForm({ name: ' ', step: '1', target: '' })).toEqual({ error: 'nameRequired' });
    expect(readCounterForm({ name: 'Reps', step: '0', target: '' })).toEqual({ error: 'stepRange' });
    expect(readCounterForm({ name: 'Reps', step: '1', target: 'ten' })).toEqual({ error: 'targetRange' });
    expect(readCounterForm({ name: ' Reps ', step: '2', target: '100' })).toEqual({ value: { name: 'Reps', step: 2, target: 100 } });
    expect(readCounterForm({ name: 'Reps', step: '2', target: '' })).toEqual({ value: { name: 'Reps', step: 2, target: null } });
  });

  test('scoreboard: undo, swap and new game', () => {
    let game = newGame('Home', 'Away');
    game = score(game, 'a', 1);
    game = score(game, 'a', 1);
    game = score(game, 'b', 1);
    expect([game.a.score, game.b.score]).toEqual([2, 1]);
    expect(leader(game)).toBe('a');
    expect(score(newGame('x', 'y'), 'a', -1).history).toEqual([]);
    const swapped = swapSides(game);
    expect([swapped.a.name, swapped.a.score, swapped.b.name, swapped.b.score]).toEqual(['Away', 1, 'Home', 2]);
    // Undo still takes back the last point from the team that scored it.
    const undone = undo(swapped);
    expect([undone.a.name, undone.a.score]).toEqual(['Away', 0]);
    expect(undo(undo(undo(undo(game)))).a.score).toBe(0);
    const fresh = resetGame(game);
    expect([fresh.a.name, fresh.a.score, fresh.b.score, fresh.history.length]).toEqual(['Home', 0, 0, 0]);
    expect(leader(fresh)).toBeNull();
    let long = newGame('a', 'b');
    for (let i = 0; i < UNDO_LIMIT + 10; i += 1) long = score(long, 'a', 1);
    expect(long.history).toHaveLength(UNDO_LIMIT);
  });

  test('CSV export quotes names and keeps blank goals blank', () => {
    const counters = [
      { name: 'Laps', value: 12, step: 1, target: 20 },
      { name: 'Team "A", North', value: 3, step: 5, target: null },
    ];
    expect(countersCsv(counters)).toBe('Counter,Value,Step,Goal\nLaps,12,1,20\n"Team ""A"", North",3,5,\n');
    const game = score(score(newGame('Home', 'Away'), 'a', 1), 'b', 1);
    expect(scoreCsv(game)).toBe('Team,Score\nHome,1\nAway,1\n');
  });
});

describe('Split', () => {
  test('currency by locale and minor units', () => {
    expect(defaultCurrency('ko-KR')).toBe('KRW');
    expect(defaultCurrency('ko')).toBe('KRW');
    expect(defaultCurrency('en-GB')).toBe('GBP');
    expect(defaultCurrency('fr-FR')).toBe('EUR');
    expect(defaultCurrency('zh-Hant-TW')).toBe('TWD');
    expect(defaultCurrency('en')).toBe('USD');
    expect(currencyDigits('KRW')).toBe(0);
    expect(currencyDigits('JPY')).toBe(0);
    expect(currencyDigits('USD')).toBe(2);
    expect(roundingSteps('KRW')).toEqual([100, 1000]);
    expect(roundingSteps('USD')).toEqual([1, 5]);
    expect(formatMoney(48000, 'KRW', 'ko-KR')).toContain('48,000');
    expect(formatMoney(5275, 'USD', 'en-US')).toBe('$52.75');
  });

  test('amounts as people type them', () => {
    expect(parseAmount('48,000', 0)).toBe(48000);
    expect(parseAmount('₩ 12,500', 0)).toBe(12500);
    expect(parseAmount('12.500', 0)).toBe(12500);
    expect(parseAmount('12.50', 2)).toBe(1250);
    expect(parseAmount('12,50', 2)).toBe(1250);
    expect(parseAmount('1,234', 2)).toBe(123400);
    expect(parseAmount('1.234,56', 2)).toBe(123456);
    expect(parseAmount('1,234.56', 2)).toBe(123456);
    expect(parseAmount('.5', 2)).toBe(50);
    expect(parseAmount('', 0)).toBeNaN();
    expect(parseAmount('12a', 0)).toBeNaN();
    expect(parseAmount('-5', 0)).toBeNaN();
  });

  test('shares always add up to the bill', () => {
    expect(allocate(100, [1, 1, 1])).toEqual([34, 33, 33]);
    expect(allocate(100, [1, 3])).toEqual([25, 75]);
    expect(allocate(10, [0, 0])).toEqual([5, 5]);
    expect(allocate(7, [])).toEqual([]);
    const rng = sequence([], 77);
    for (let i = 0; i < 200; i += 1) {
      const total = rng() % 1000000;
      const weights = Array.from({ length: 1 + (rng() % 9) }, () => rng() % 50);
      expect(allocate(total, weights).reduce((a: number, b: number) => a + b, 0)).toBe(total);
    }
    expect(percentOf(10000, 15)).toBe(1500);
    expect(percentOf(1234, 12.5)).toBe(154);
  });

  test('even split: exact cents, or rounded up to cash with the surplus shown', () => {
    const exact = evenSplit({ bill: 10000, people: 3 });
    expect(exact.shares).toEqual([3334, 3333, 3333]);
    expect(shareGroups(exact.shares)).toEqual([
      { amount: 3334, count: 1 },
      { amount: 3333, count: 2 },
    ]);
    expect(evenSplit({ bill: 49800, people: 4, roundTo: 1000 })).toEqual(expect.objectContaining({ each: 13000, surplus: 2200 }));
    expect(evenSplit({ bill: 49800, people: 4, roundTo: 100 })).toEqual(expect.objectContaining({ each: 12500, surplus: 200 }));
    const tipped = evenSplit({ bill: 5275, tipPercent: 18, people: 2 });
    expect([tipped.tip, tipped.total, ...tipped.shares]).toEqual([950, 6225, 3113, 3112]);
    expect(() => evenSplit({ bill: 100, people: 0 })).toThrow(RangeError);
  });

  test('itemized split with a proportional tip and an even fee', () => {
    const people = [
      { id: 'a', name: 'Ana' },
      { id: 'b', name: 'Bo' },
      { id: 'c', name: 'Cy' },
    ];
    const items = [
      { price: 30000, shares: ['a', 'b', 'c'] },
      { price: 12000, shares: ['a', 'b'] },
    ];
    const plain = itemizedSplit({ people, items, fee: 3000 });
    expect(plain.rows.map((r: any) => r.total)).toEqual([17000, 17000, 11000]);
    expect(plain.total).toBe(45000);
    const tipped = itemizedSplit({ people, items, tipPercent: 10, fee: 3000 });
    expect(tipped.rows.map((r: any) => r.tip)).toEqual([1600, 1600, 1000]);
    expect(tipped.rows.reduce((sum: number, r: any) => sum + r.total, 0)).toBe(tipped.total);
    // An item whose sharers were all removed is shared by everyone.
    const orphan = itemizedSplit({ people, items: [{ price: 301, shares: ['gone'] }] });
    expect(orphan.rows.map((r: any) => r.items)).toEqual([101, 100, 100]);
  });
});

describe('kit locale', () => {
  test('a region sent twice by Snapnote 8.14.0/8.14.1 (pt-BR-BR) still formats', () => {
    expect(safeLocale('pt-BR-BR')).toBe('pt-BR');
    expect(() => new Intl.NumberFormat(safeLocale('pt-BR-BR')).format(1.5)).not.toThrow();
    expect(safeLocale('zh-Hant-TW')).toBe('zh-Hant-TW');
    expect(safeLocale('en-US')).toBe('en-US');
    expect(safeLocale('es-419')).toBe('es-419');
    expect(safeLocale('')).toBe('en');
  });
});
