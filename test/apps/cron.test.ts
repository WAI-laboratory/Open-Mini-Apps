import {
  consecutiveRuns,
  describeSchedule,
  formatClock,
  formatValueRuns,
  isValidTimeZone,
  listTimeZones,
  parseCron,
  scheduleRuns,
  timeZoneOffsetMinutes,
  wallTimeToInstants,
} from '../../apps/cron/src/cron.js';
import { STRINGS } from '../../apps/cron/src/strings.js';

const LOCALES = ['en', 'ko', 'ja', 'zh-Hans', 'zh-Hant', 'fr', 'es', 'pt-BR', 'ru', 'nl', 'ar'];

const makeT = (lang: string) => {
  const tables = STRINGS as Record<string, Record<string, string>>;
  const table = tables[lang] || tables.en;
  const fallback = tables.en;
  const t: any = (key: string, vars?: Record<string, unknown>) => {
    const template = table[key] ?? fallback[key] ?? key;
    if (!vars) return template;
    return template.replace(/\{(\w+)\}/g, (_, name: string) => (vars[name] === undefined ? `{${name}}` : String(vars[name])));
  };
  t.locale = lang;
  return t;
};

const tEn = makeT('en');
const tKo = makeT('ko');

describe('Cron parser', () => {
  test('parses five fields, steps, ranges and lists', () => {
    const parsed: any = parseCron('*/15 9-18 * * 1-5');
    expect(parsed.ok).toBe(true);
    expect(parsed.expression).toBe('*/15 9-18 * * 1-5');
    expect(parsed.fields.minute.values).toEqual([0, 15, 30, 45]);
    expect(parsed.fields.hour.values).toEqual([9, 10, 11, 12, 13, 14, 15, 16, 17, 18]);
    expect(parsed.fields.dayOfMonth.values).toHaveLength(31);
    expect(parsed.fields.dayOfMonth.star).toBe(true);
    expect(parsed.fields.dayOfWeek.values).toEqual([1, 2, 3, 4, 5]);
    expect(parsed.dayOr).toBe(false);
  });

  test('normalizes whitespace and supports month and weekday names', () => {
    const parsed: any = parseCron('  0\t9  * jan-mar MON-FRI  ');
    expect(parsed.ok).toBe(true);
    expect(parsed.expression).toBe('0 9 * jan-mar MON-FRI');
    expect(parsed.fields.month.values).toEqual([1, 2, 3]);
    expect(parsed.fields.dayOfWeek.values).toEqual([1, 2, 3, 4, 5]);
  });

  test('handles Sunday as 0 or 7 and wraps FRI-SUN', () => {
    expect((parseCron('0 0 * * 7') as any).fields.dayOfWeek.values).toEqual([0]);
    expect((parseCron('0 0 * * 0-7') as any).fields.dayOfWeek.values).toEqual([0, 1, 2, 3, 4, 5, 6]);
    expect((parseCron('0 0 * * FRI-SUN') as any).fields.dayOfWeek.values).toEqual([0, 5, 6]);
    expect((parseCron('0 0 * * MON-SUN') as any).fields.dayOfWeek.values).toEqual([0, 1, 2, 3, 4, 5, 6]);
    expect((parseCron('0 0 * * SUN-SAT') as any).fields.dayOfWeek.values).toEqual([0, 1, 2, 3, 4, 5, 6]);
  });

  test('steps start at the field minimum', () => {
    expect((parseCron('0 0 */2 * *') as any).fields.dayOfMonth.values).toEqual([1, 3, 5, 7, 9, 11, 13, 15, 17, 19, 21, 23, 25, 27, 29, 31]);
    expect((parseCron('0 0 * */2 *') as any).fields.month.values).toEqual([1, 3, 5, 7, 9, 11]);
    expect((parseCron('0 0 * * */2') as any).fields.dayOfWeek.values).toEqual([0, 2, 4, 6]);
  });

  test('day-of-month and day-of-week combine with OR only when neither starts with *', () => {
    expect((parseCron('0 0 13 * 5') as any).dayOr).toBe(true);
    expect((parseCron('0 0 13 * *') as any).dayOr).toBe(false);
    expect((parseCron('0 0 * * 5') as any).dayOr).toBe(false);
    const leadingStar: any = parseCron('0 0 */2 * 1-5');
    expect(leadingStar.dayOr).toBe(false);
    expect(leadingStar.fields.dayOfMonth.star).toBe(true);
  });

  test('expands shortcuts', () => {
    const daily: any = parseCron('@DAILY');
    expect(daily.ok).toBe(true);
    expect(daily.macro).toBe('@daily');
    expect(daily.expression).toBe('@daily');
    expect(daily.fieldsExpression).toBe('0 0 * * *');
    expect(daily.fields.minute.values).toEqual([0]);
    expect(daily.fields.hour.values).toEqual([0]);

    expect((parseCron('@yearly') as any).fieldsExpression).toBe('0 0 1 1 *');
    expect((parseCron('@annually') as any).fieldsExpression).toBe('0 0 1 1 *');
    expect((parseCron('@monthly') as any).fieldsExpression).toBe('0 0 1 * *');
    expect((parseCron('@weekly') as any).fieldsExpression).toBe('0 0 * * 0');
    expect((parseCron('@midnight') as any).fieldsExpression).toBe('0 0 * * *');
    expect((parseCron('@hourly') as any).fieldsExpression).toBe('0 * * * *');

    const reboot: any = parseCron('@REBOOT');
    expect(reboot).toMatchObject({ ok: true, special: 'reboot', expression: '@reboot', fields: null });
  });

  test('reports specific errors', () => {
    expect((parseCron('') as any).error.code).toBe('empty');
    expect((parseCron('   ') as any).error.code).toBe('empty');
    expect((parseCron('* * * *') as any).error).toMatchObject({ code: 'fieldCount', count: 4 });
    expect((parseCron('0 0 9 * * *') as any).error).toMatchObject({ code: 'fieldCount', count: 6 });
    expect((parseCron('@sometimes') as any).error).toEqual({ code: 'unknownMacro', macro: '@sometimes' });
    expect((parseCron('60 * * * *') as any).error).toMatchObject({ code: 'outOfRange', field: 'minute', value: '60', min: 0, max: 59 });
    expect((parseCron('* 24 * * *') as any).error).toMatchObject({ code: 'outOfRange', field: 'hour', value: '24', min: 0, max: 23 });
    expect((parseCron('* * 0 * *') as any).error).toMatchObject({ code: 'outOfRange', field: 'dayOfMonth', value: '0', min: 1, max: 31 });
    expect((parseCron('* * * 13 *') as any).error).toMatchObject({ code: 'outOfRange', field: 'month', value: '13', min: 1, max: 12 });
    expect((parseCron('* * * * 8') as any).error).toMatchObject({ code: 'outOfRange', field: 'dayOfWeek', value: '8', min: 0, max: 7 });
    expect((parseCron('abc * * * *') as any).error).toMatchObject({ code: 'badValue', field: 'minute', value: 'abc' });
    expect((parseCron('5-2 * * * *') as any).error).toMatchObject({ code: 'rangeOrder', field: 'minute', token: '5-2' });
    expect((parseCron('*/0 * * * *') as any).error).toMatchObject({ code: 'badStep', field: 'minute', max: 59 });
    expect((parseCron('*/60 * * * *') as any).error).toMatchObject({ code: 'badStep', field: 'minute', max: 59 });
    expect((parseCron('5/15 * * * *') as any).error).toMatchObject({ code: 'stepNeedsRange', field: 'minute' });
    expect((parseCron('1,,2 * * * *') as any).error.code).toBe('badValue');
    expect((parseCron('0 9 L * *') as any).error).toMatchObject({ code: 'unsupportedSyntax', field: 'dayOfMonth' });
    expect((parseCron('0 9 LW * *') as any).error).toMatchObject({ code: 'unsupportedSyntax', field: 'dayOfMonth' });
    expect((parseCron('0 9 * * 5L') as any).error).toMatchObject({ code: 'unsupportedSyntax', field: 'dayOfWeek' });
    expect((parseCron('0 9 ? * *') as any).error).toMatchObject({ code: 'unsupportedSyntax' });
    expect((parseCron('0 9 * * 5#2') as any).error).toMatchObject({ code: 'unsupportedSyntax' });
  });
});

describe('Cron descriptions', () => {
  test('describes common schedules in English', () => {
    const desc = (expr: string) => describeSchedule(parseCron(expr), tEn);
    expect(desc('*/15 9-18 * * 1-5')).toBe('Every 15 minutes from 9:00 AM to 6:59 PM, Monday through Friday.');
    expect(desc('0 9 * * 1-5')).toBe('At 9:00 AM, Monday through Friday.');
    expect(desc('0 9 * * *')).toBe('At 9:00 AM, every day.');
    expect(desc('0 0 1 * *')).toBe('At midnight, day 1 of the month.');
    expect(desc('0 0 13 * 5')).toBe('At midnight, day 13 of the month or Fridays.');
    expect(desc('0 9 * 1 *')).toBe('At 9:00 AM, every day in January.');
    expect(desc('30 9,18 * * *')).toBe('At 9:30 AM and 6:30 PM, every day.');
    expect(desc('0 9-17 * * 1-5')).toBe('Every hour from 9:00 AM to 5:00 PM, Monday through Friday.');
    expect(desc('0 * * * *')).toBe('At the start of every hour, every day.');
    expect(desc('* * * * *')).toBe('Every minute, every day.');
    expect(desc('0 0 * * 0,6')).toBe('At midnight, Saturdays and Sundays.');
    expect(desc('0 0 * * 5')).toBe('At midnight, Fridays.');
    expect(desc('@weekly')).toBe('At midnight, Sundays.');
    expect(desc('@daily')).toBe('At midnight, every day.');
    expect(desc('@reboot')).toBe('@reboot runs once when the cron daemon starts.');
    expect(desc('15 9 * * 1,3,5')).toBe('At 9:15 AM, Monday, Wednesday, and Friday.');
  });

  test('describes common schedules in Korean', () => {
    const desc = (expr: string) => describeSchedule(parseCron(expr), tKo);
    expect(desc('*/15 9-18 * * 1-5')).toBe('평일 오전 9시부터 오후 6시 59분까지 15분마다 실행돼요.');
    expect(desc('0 9 * * 1-5')).toBe('평일 오전 9시에 실행돼요.');
    expect(desc('0 9 * * *')).toBe('매일 오전 9시에 실행돼요.');
    expect(desc('0 0 1 * *')).toBe('매달 1일 자정에 실행돼요.');
    expect(desc('0 0 13 * 5')).toBe('매달 13일 또는 매주 금요일 자정에 실행돼요.');
    expect(desc('0 9 * 1 *')).toBe('매년 1월 매일 오전 9시에 실행돼요.');
    expect(desc('30 9,18 * * *')).toBe('매일 오전 9시 30분, 오후 6시 30분에 실행돼요.');
    expect(desc('0 9-17 * * 1-5')).toBe('평일 오전 9시부터 오후 5시까지 매시 정각에 실행돼요.');
    expect(desc('0 0 * * 0,6')).toBe('주말 자정에 실행돼요.');
    expect(desc('@daily')).toBe('매일 자정에 실행돼요.');
    expect(desc('@reboot')).toBe('@reboot는 크론 데몬이 시작될 때 한 번 실행돼요.');
  });

  test('describes steps and combined day fields', () => {
    const and: any = parseCron('0 0 */2 * 1-5');
    expect(describeSchedule(and, tEn)).toContain('every 2 days');
    expect(describeSchedule(and, tEn)).toContain('Monday through Friday');
    expect(describeSchedule(and, tKo)).toContain('2일 간격이면서 평일');

    const monthly: any = parseCron('0 12 1,15 * *');
    expect(describeSchedule(monthly, tEn)).toBe('At noon, days 1 and 15 of the month.');
    expect(describeSchedule(monthly, tKo)).toBe('매달 1일, 15일 정오에 실행돼요.');

    const minutes: any = parseCron('15 * * * *');
    expect(describeSchedule(minutes, tEn)).toBe('At minute 15 of every hour, every day.');
    expect(describeSchedule(minutes, tKo)).toBe('매일 매시 15분에 실행돼요.');
  });
});

describe('Cron next runs', () => {
  const runs = (expr: string, from: string, timeZone: string, count = 10) =>
    scheduleRuns(parseCron(expr), { from: new Date(from), timeZone, count });

  test('lists the next matching minutes and skips the current minute', () => {
    const result = runs('*/15 9-18 * * 1-5', '2026-01-01T09:07:00Z', 'UTC', 5);
    expect(result.runs.map((run) => run.iso)).toEqual([
      '2026-01-01T09:15:00.000Z',
      '2026-01-01T09:30:00.000Z',
      '2026-01-01T09:45:00.000Z',
      '2026-01-01T10:00:00.000Z',
      '2026-01-01T10:15:00.000Z',
    ]);
    expect(result.incomplete).toBe(false);
    expect(result.warnings).toEqual([]);

    const exact = runs('0 9 * * *', '2026-01-01T09:00:00Z', 'UTC', 1);
    expect(exact.runs[0].iso).toBe('2026-01-02T09:00:00.000Z');
  });

  test('skips weekends and respects weekdays', () => {
    const result = runs('0 9 * * 1-5', '2026-01-02T10:00:00Z', 'UTC', 1);
    expect(result.runs[0].iso).toBe('2026-01-05T09:00:00.000Z');
  });

  test('computes wall time in the selected time zone', () => {
    const ny = runs('0 9 * * *', '2026-01-01T00:00:00Z', 'America/New_York', 1);
    expect(ny.runs[0].iso).toBe('2026-01-01T14:00:00.000Z');
    expect(ny.runs[0]).toMatchObject({ year: 2026, month: 1, day: 1, hour: 9, minute: 0 });

    const seoul = runs('0 9 * * *', '2025-12-31T23:00:00Z', 'Asia/Seoul', 1);
    expect(seoul.runs[0].iso).toBe('2026-01-01T00:00:00.000Z');
    expect(seoul.runs[0].hour).toBe(9);
  });

  test('ORs day-of-month and day-of-week when both are restricted', () => {
    const result = runs('30 10 13 * 5', '2026-01-01T00:00:00Z', 'UTC', 4);
    expect(result.runs.map((run) => run.iso)).toEqual([
      '2026-01-02T10:30:00.000Z',
      '2026-01-09T10:30:00.000Z',
      '2026-01-13T10:30:00.000Z',
      '2026-01-16T10:30:00.000Z',
    ]);
  });

  test('ANDs day fields when a day field starts with *', () => {
    const parsed: any = parseCron('0 0 */2 * 1-5');
    expect(parsed.dayOr).toBe(false);
    const result = scheduleRuns(parsed, { from: new Date('2026-01-01T00:00:00Z'), timeZone: 'UTC', count: 2 });
    expect(result.runs.map((run) => run.iso)).toEqual(['2026-01-05T00:00:00.000Z', '2026-01-07T00:00:00.000Z']);
  });

  test('skips a run in the spring-forward DST gap and warns', () => {
    const result = runs('30 2 * * *', '2026-03-07T00:00:00Z', 'America/New_York', 3);
    expect(result.runs.map((run) => run.iso)).toEqual([
      '2026-03-07T07:30:00.000Z',
      '2026-03-09T06:30:00.000Z',
      '2026-03-10T06:30:00.000Z',
    ]);
    expect(result.warnings).toContainEqual({
      type: 'skipped',
      year: 2026,
      month: 3,
      day: 8,
      count: 1,
      first: { hour: 2, minute: 30 },
      last: { hour: 2, minute: 30 },
    });
  });

  test('reports many skipped runs for an every-minute spring gap', () => {
    const result = runs('* * * * *', '2026-03-08T06:59:00Z', 'America/New_York', 2);
    expect(result.runs.map((run) => run.iso)).toEqual(['2026-03-08T07:00:00.000Z', '2026-03-08T07:01:00.000Z']);
    expect(result.warnings).toContainEqual({
      type: 'skipped',
      year: 2026,
      month: 3,
      day: 8,
      count: 60,
      first: { hour: 2, minute: 0 },
      last: { hour: 2, minute: 59 },
    });
  });

  test('does not warn about a spring gap that comes after the listed runs', () => {
    const result = runs('* * * * *', '2026-03-08T05:00:00Z', 'America/New_York', 5);
    expect(result.runs.map((run) => run.iso)).toEqual([
      '2026-03-08T05:01:00.000Z',
      '2026-03-08T05:02:00.000Z',
      '2026-03-08T05:03:00.000Z',
      '2026-03-08T05:04:00.000Z',
      '2026-03-08T05:05:00.000Z',
    ]);
    expect(result.warnings).toEqual([]);
  });

  test('runs twice in the fall-back repeated hour and labels occurrences', () => {
    const result = runs('30 1 * * *', '2026-10-31T00:00:00Z', 'America/New_York', 4);
    expect(result.runs.map((run) => run.iso)).toEqual([
      '2026-10-31T05:30:00.000Z',
      '2026-11-01T05:30:00.000Z',
      '2026-11-01T06:30:00.000Z',
      '2026-11-02T06:30:00.000Z',
    ]);
    expect(result.runs.map((run) => [run.occurrence, run.occurrences])).toEqual([
      [1, 1],
      [1, 2],
      [2, 2],
      [1, 1],
    ]);
    expect(result.warnings).toContainEqual({
      type: 'repeated',
      year: 2026,
      month: 11,
      day: 1,
      count: 1,
      first: { hour: 1, minute: 30 },
      last: { hour: 1, minute: 30 },
    });
  });

  test('orders repeated-hour runs chronologically', () => {
    const result = runs('*/15 1 * * *', '2026-11-01T04:50:00Z', 'America/New_York', 6);
    expect(result.runs.map((run) => run.iso)).toEqual([
      '2026-11-01T05:00:00.000Z',
      '2026-11-01T05:15:00.000Z',
      '2026-11-01T05:30:00.000Z',
      '2026-11-01T05:45:00.000Z',
      '2026-11-01T06:00:00.000Z',
      '2026-11-01T06:15:00.000Z',
    ]);
    expect(result.runs.map((run) => run.occurrence)).toEqual([1, 1, 1, 1, 2, 2]);
  });

  test('finds leap-day runs and reports an impossible schedule', () => {
    const leap = runs('0 12 29 2 *', '2026-01-01T00:00:00Z', 'UTC', 10);
    expect(leap.runs.map((run) => run.iso.slice(0, 10))).toEqual([
      '2028-02-29',
      '2032-02-29',
      '2036-02-29',
      '2040-02-29',
      '2044-02-29',
      '2048-02-29',
      '2052-02-29',
      '2056-02-29',
      '2060-02-29',
      '2064-02-29',
    ]);
    expect(leap.incomplete).toBe(false);

    const none = runs('0 0 31 2 *', '2026-01-01T00:00:00Z', 'UTC', 5);
    expect(none.runs).toEqual([]);
    expect(none.warnings).toEqual([]);
    expect(none.incomplete).toBe(true);
  });

  test('@reboot has no upcoming runs', () => {
    const result = scheduleRuns(parseCron('@reboot'), { timeZone: 'UTC' });
    expect(result).toMatchObject({ special: 'reboot', runs: [], warnings: [], incomplete: false });
  });
});

describe('Cron helpers', () => {
  test('formats runs and clocks', () => {
    expect(consecutiveRuns([0, 15, 30, 45])).toEqual([[0, 0], [15, 15], [30, 30], [45, 45]]);
    expect(consecutiveRuns([9, 10, 11, 15, 16])).toEqual([[9, 11], [15, 16]]);
    expect(formatValueRuns([9, 10, 11, 15, 16])).toBe('9–11, 15–16');
    expect(formatClock(0, 0, 'en')).toBe('midnight');
    expect(formatClock(12, 0, 'en')).toBe('noon');
    expect(formatClock(18, 45, 'en')).toBe('6:45 PM');
    expect(formatClock(0, 0, 'ko')).toBe('자정');
    expect(formatClock(12, 0, 'ko')).toBe('정오');
    expect(formatClock(9, 30, 'ko')).toBe('오전 9시 30분');
  });

  test('converts wall times through DST gaps and folds', () => {
    const iso = (times: number[]) => times.map((ms) => new Date(ms).toISOString());
    expect(wallTimeToInstants('America/New_York', 2026, 3, 8, 2, 30)).toEqual([]);
    expect(iso(wallTimeToInstants('America/New_York', 2026, 11, 1, 1, 30))).toEqual([
      '2026-11-01T05:30:00.000Z',
      '2026-11-01T06:30:00.000Z',
    ]);
    expect(iso(wallTimeToInstants('America/New_York', 2026, 1, 1, 9, 0))).toEqual(['2026-01-01T14:00:00.000Z']);
    expect(wallTimeToInstants('Australia/Lord_Howe', 2026, 10, 4, 2, 15)).toEqual([]);
    expect(iso(wallTimeToInstants('Australia/Lord_Howe', 2026, 10, 4, 2, 45))).toEqual(['2026-10-03T15:45:00.000Z']);
  });

  test('lists time zones and computes offsets', () => {
    expect(isValidTimeZone('UTC')).toBe(true);
    expect(isValidTimeZone('Asia/Seoul')).toBe(true);
    expect(isValidTimeZone('Mars/Olympus')).toBe(false);
    const zones = listTimeZones('America/New_York');
    expect(zones[0]).toBe('America/New_York');
    expect(zones[1]).toBe('UTC');
    expect(new Set(zones).size).toBe(zones.length);
    expect(zones).toContain('Asia/Seoul');
    expect(timeZoneOffsetMinutes('UTC', new Date('2026-01-01T00:00:00Z'))).toBe(0);
    expect(timeZoneOffsetMinutes('Asia/Seoul', new Date('2026-01-01T00:00:00Z'))).toBe(540);
    expect(timeZoneOffsetMinutes('America/New_York', new Date('2026-01-01T00:00:00Z'))).toBe(-300);
    expect(timeZoneOffsetMinutes('America/New_York', new Date('2026-07-01T00:00:00Z'))).toBe(-240);
  });

  test('describes schedules in every supported locale', () => {
    const expressions = ['*/15 9-18 * * 1-5', '0 9 * * 1-5', '0 0 1 * *', '0 0 13 * 5', '0 0 */2 * 1-5', '@daily', '@reboot'];
    for (const code of LOCALES) {
      const t = makeT(code);
      for (const expression of expressions) {
        const text = describeSchedule(parseCron(expression), t);
        expect(text.length).toBeGreaterThan(0);
        expect(text).not.toMatch(/\{[a-z]+\}/);
        expect(text).not.toContain('undefined');
      }
      expect(formatClock(9, 30, code).length).toBeGreaterThan(0);
    }
    expect(describeSchedule(parseCron('*/15 9-18 * * 1-5'), makeT('ja'))).toContain('15分ごと');
    expect(describeSchedule(parseCron('*/15 9-18 * * 1-5'), makeT('fr'))).toContain('15 minutes');
    expect(describeSchedule(parseCron('0 9 * * 1-5'), makeT('ar'))).toContain('الجمعة');
  });

  test('has every string in all supported locales with matching placeholders', () => {
    expect(Object.keys(STRINGS)).toEqual(LOCALES);
    const tables = STRINGS as Record<string, Record<string, string>>;
    const en = tables.en;
    const enKeys = Object.keys(en).sort();
    const vars = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((match) => match[1]).sort();
    for (const code of LOCALES) {
      expect(Object.keys(tables[code]).sort()).toEqual(enKeys);
      for (const key of enKeys) {
        expect(tables[code][key].trim().length).toBeGreaterThan(0);
        expect(vars(tables[code][key])).toEqual(vars(en[key]));
      }
    }
  });

  test('manifest is localized for all supported locales', () => {
    const manifest = require('../../apps/cron/miniapp.json');
    for (const field of ['name', 'subtitle', 'description', 'releaseNotes']) {
      expect(Object.keys(manifest[field]).sort()).toEqual([...LOCALES].sort());
      for (const code of LOCALES) expect(manifest[field][code].trim().length).toBeGreaterThan(0);
    }
    expect(Object.keys(manifest.privacy.summary).sort()).toEqual([...LOCALES].sort());
    for (const code of LOCALES) expect(manifest.privacy.summary[code].trim().length).toBeGreaterThan(0);
  });
});
