/* Renewals: pure logic tests. No DOM, no persistence. */
import fs from 'fs';
import path from 'path';
import { LOCALES, defaultCurrency, isRtl, resolveUiLocale } from '../../apps/renewals/src/locale.js';
import {
  currencyDigits,
  formatMoney,
  fromMinor,
  parseAmount,
  plainAmount,
  toMinor,
} from '../../apps/renewals/src/money.js';
import {
  addDays,
  addMonthsAnchored,
  addMonthsToKey,
  daysBetween,
  daysInMonth,
  formatDate,
  formatMonth,
  isValidISODate,
  lastOfMonth,
  monthKey,
  monthRange,
  monthStart,
} from '../../apps/renewals/src/dates.js';
import {
  CYCLE_PRESETS,
  MAX_HISTORY,
  advanceCycle,
  annualMinor,
  changePrice,
  costPerUseMinor,
  editSubscription,
  monthlyMinor,
  newSubscription,
  normalizeSettings,
  normalizeSubscription,
  periodsPerYear,
  presetId,
  readSubForm,
  rollCharge,
  sanitizeCurrency,
  sanitizeSubscriptions,
  setStatus,
  totals,
} from '../../apps/renewals/src/renewals.js';
import {
  monthForecast,
  nextUpcoming,
  occurrencesInRange,
  overdue,
  sortedSubscriptions,
  thisMonthRemaining,
  trialActive,
  trialsEnding,
} from '../../apps/renewals/src/schedule.js';
import {
  BackupError,
  buildBackup,
  buildCsv,
  buildMonthSummary,
  exportName,
  parseBackup,
} from '../../apps/renewals/src/backup.js';
import { buildIcs, escapeIcsText, foldIcsLine } from '../../apps/renewals/src/ics.js';
import { STRINGS } from '../../apps/renewals/src/strings.js';
import { createI18n } from '../../kit/kit.js';

const encoder = new TextEncoder();

type AnyObj = Record<string, any>;

function form(overrides: AnyObj = {}): AnyObj {
  return {
    name: 'Streaming plan',
    amount: '12',
    cycleUnit: 'month',
    cycleEvery: '1',
    nextChargeOn: '2026-12-25',
    trial: false,
    trialEndsOn: '',
    category: '',
    paymentLabel: '',
    note: '',
    usesPerMonth: '',
    ...overrides,
  };
}

function formValue(overrides: AnyObj = {}, digits = 2): AnyObj {
  const result = readSubForm(form(overrides), digits);
  if (result.error) throw new Error(`unexpected form error: ${result.error}`);
  return result.value;
}

function makeSub(overrides: AnyObj = {}, id = 'sub-1', today = '2026-12-20', digits = 2): AnyObj {
  return newSubscription(id, formValue(overrides, digits), today);
}

function errorOf(fn: () => unknown): string | null {
  try {
    fn();
    return null;
  } catch (error: any) {
    return error && error.code ? error.code : error && error.message ? error.message : 'unknown';
  }
}

describe('Renewals locale', () => {
  test('maps host locales to the 11 UI tables', () => {
    expect(LOCALES).toEqual(['en', 'ko', 'ja', 'zh-Hans', 'zh-Hant', 'fr', 'es', 'pt-BR', 'ru', 'nl', 'ar']);
    expect(resolveUiLocale('en-US')).toBe('en');
    expect(resolveUiLocale('en')).toBe('en');
    expect(resolveUiLocale('ko-KR')).toBe('ko');
    expect(resolveUiLocale('ja-JP')).toBe('ja');
    expect(resolveUiLocale('zh-CN')).toBe('zh-Hans');
    expect(resolveUiLocale('zh-Hans-CN')).toBe('zh-Hans');
    expect(resolveUiLocale('zh-TW')).toBe('zh-Hant');
    expect(resolveUiLocale('zh-Hant-TW')).toBe('zh-Hant');
    expect(resolveUiLocale('zh-HK')).toBe('zh-Hant');
    expect(resolveUiLocale('pt-PT')).toBe('pt-BR');
    expect(resolveUiLocale('pt_BR')).toBe('pt-BR');
    expect(resolveUiLocale('fr-CA')).toBe('fr');
    expect(resolveUiLocale('es-MX')).toBe('es');
    expect(resolveUiLocale('ru-RU')).toBe('ru');
    expect(resolveUiLocale('nl-BE')).toBe('nl');
    expect(resolveUiLocale('ar-SA')).toBe('ar');
    expect(resolveUiLocale('de-DE')).toBe('en');
    expect(resolveUiLocale('')).toBe('en');
    expect(resolveUiLocale(undefined)).toBe('en');
  });

  test('detects right-to-left', () => {
    expect(isRtl('ar')).toBe(true);
    expect(isRtl('ar-EG')).toBe(true);
    expect(isRtl('he-IL')).toBe(false);
    expect(isRtl('en-US')).toBe(false);
  });

  test('picks a default currency from host currency, region, then language', () => {
    expect(defaultCurrency('en-US', '')).toBe('USD');
    expect(defaultCurrency('en-US', 'eur')).toBe('EUR');
    expect(defaultCurrency('en-US', ' EUR ')).toBe('EUR');
    expect(defaultCurrency('en-US', 'not-a-code')).toBe('USD');
    expect(defaultCurrency('ko-KR', null)).toBe('KRW');
    expect(defaultCurrency('ja-JP', '')).toBe('JPY');
    expect(defaultCurrency('zh-TW', '')).toBe('TWD');
    expect(defaultCurrency('zh-CN', '')).toBe('CNY');
    expect(defaultCurrency('zh-Hant-HK', '')).toBe('HKD');
    expect(defaultCurrency('pt-BR', '')).toBe('BRL');
    expect(defaultCurrency('de-DE', '')).toBe('EUR');
    expect(defaultCurrency('en-GB', '')).toBe('GBP');
    expect(defaultCurrency('ko', '')).toBe('KRW');
    expect(defaultCurrency('xx', '')).toBe('USD');
  });
});

describe('Renewals money', () => {
  test('knows minor-unit digits', () => {
    expect(currencyDigits('USD')).toBe(2);
    expect(currencyDigits('KRW')).toBe(0);
    expect(currencyDigits('JPY')).toBe(0);
    expect(currencyDigits('KWD')).toBe(3);
  });

  test('converts major and minor units', () => {
    expect(toMinor(9.99, 2)).toBe(999);
    expect(toMinor(9900, 0)).toBe(9900);
    expect(toMinor('10.125', 3)).toBe(10125);
    expect(fromMinor(999, 2)).toBe(9.99);
    expect(plainAmount(999, 2)).toBe('9.99');
    expect(plainAmount(9900, 0)).toBe('9900');
    expect(plainAmount(10125, 3)).toBe('10.125');
  });

  test('parses amounts with grouping, symbols and digits', () => {
    expect(parseAmount('$9.99', 2)).toBe(999);
    expect(parseAmount('12,500', 2)).toBe(1250000);
    expect(parseAmount('12 500', 2)).toBe(1250000);
    expect(parseAmount('₩9,900', 0)).toBe(9900);
    expect(parseAmount('9,99 €', 2)).toBe(999);
    expect(parseAmount('1.234,56 €', 2)).toBe(123456);
    expect(parseAmount('1,234', 0)).toBe(1234);
    expect(parseAmount('١٢٣٤', 0)).toBe(1234);
    expect(parseAmount(' ٩٩ ', 0)).toBe(99);
    expect(parseAmount('', 2)).toBeNaN();
    expect(parseAmount('abc', 2)).toBeNaN();
    expect(parseAmount('1.2.3', 2)).toBeNaN();
    expect(parseAmount('-5', 2)).toBe(-500);
  });

  test('formats money with the currency digits', () => {
    expect(formatMoney(999, 'USD', 'en-US')).toBe('$9.99');
    expect(formatMoney(9900, 'KRW', 'ko-KR')).toContain('9,900');
    expect(formatMoney(10125, 'KWD', 'en-US')).toContain('10.125');
    expect(formatMoney(null, 'USD', 'en-US')).toBe('—');
  });
});

describe('Renewals dates', () => {
  test('validates real ISO dates', () => {
    expect(isValidISODate('2026-02-28')).toBe(true);
    expect(isValidISODate('2028-02-29')).toBe(true);
    expect(isValidISODate('2026-02-29')).toBe(false);
    expect(isValidISODate('2026-13-01')).toBe(false);
    expect(isValidISODate('2026-00-10')).toBe(false);
    expect(isValidISODate('2026-1-1')).toBe(false);
    expect(isValidISODate('')).toBe(false);
  });

  test('month helpers and ranges', () => {
    expect(daysInMonth(2028, 1)).toBe(29);
    expect(daysInMonth(2026, 1)).toBe(28);
    expect(monthKey('2026-12-20')).toBe('2026-12');
    expect(monthKey('bad')).toBeNull();
    expect(monthStart('2026-12')).toBe('2026-12-01');
    expect(monthStart('bad')).toBeNull();
    expect(lastOfMonth('2026-02-10')).toBe('2026-02-28');
    expect(monthRange('2028-02')).toEqual({ start: '2028-02-01', end: '2028-02-29' });
    expect(monthRange('bad')).toBeNull();
    expect(addMonthsToKey('2026-12', 1)).toBe('2027-01');
    expect(addMonthsToKey('2026-01', -1)).toBe('2025-12');
    expect(addMonthsToKey('bad', 1)).toBeNull();
  });

  test('anchor day survives month ends and leap years', () => {
    expect(addMonthsAnchored('2026-01-31', 1, 31)).toBe('2026-02-28');
    expect(addMonthsAnchored('2026-02-28', 1, 31)).toBe('2026-03-31');
    expect(addMonthsAnchored('2028-01-31', 1, 31)).toBe('2028-02-29');
    expect(addMonthsAnchored('2026-03-31', 12, 31)).toBe('2027-03-31');
    expect(addMonthsAnchored('2026-12-31', 2, 31)).toBe('2027-02-28');
    expect(addMonthsAnchored('bad', 1, 31)).toBeNull();
  });

  test('day arithmetic ignores daylight saving', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2026-03-08', 1)).toBe('2026-03-09');
    expect(addDays('bad', 1)).toBeNull();
    expect(daysBetween('2026-12-20', '2027-01-05')).toBe(16);
    expect(daysBetween('2026-12-20', '2026-12-20')).toBe(0);
    expect(daysBetween('2026-12-20', 'bad')).toBeNaN();
  });

  test('localized formatting is safe on bad input', () => {
    expect(formatDate('2026-12-20', 'en-US')).toContain('Dec');
    expect(formatDate('bad', 'en-US')).toBe('—');
    expect(formatDate('2026-12-20', 'ko-KR')).toMatch(/12/);
    expect(formatMonth('2027-01', 'en-US', { month: 'short' })).toBe('Jan');
    expect(formatMonth('bad', 'en-US')).toBe('bad');
  });
});

describe('Renewals model', () => {
  test('validates the add/edit form', () => {
    const valid = formValue();
    expect(valid).toMatchObject({
      name: 'Streaming plan',
      amountMinor: 1200,
      cycle: { unit: 'month', every: 1 },
      nextChargeOn: '2026-12-25',
      trialEndsOn: null,
      category: null,
      paymentLabel: null,
      note: null,
      usesPerMonth: null,
    });
    expect(readSubForm(form({ name: '   ' }), 2)).toEqual({ error: 'errName' });
    expect(readSubForm(form({ name: 'x'.repeat(61) }), 2)).toEqual({ error: 'errName' });
    expect(readSubForm(form({ amount: '0' }), 2)).toEqual({ error: 'errAmount' });
    expect(readSubForm(form({ amount: '-3' }), 2)).toEqual({ error: 'errAmount' });
    expect(readSubForm(form({ amount: 'abc' }), 2)).toEqual({ error: 'errAmount' });
    expect(readSubForm(form({ cycleUnit: 'fortnight' }), 2)).toEqual({ error: 'errCycle' });
    expect(readSubForm(form({ cycleEvery: '0' }), 2)).toEqual({ error: 'errCycle' });
    expect(readSubForm(form({ cycleEvery: '100' }), 2)).toEqual({ error: 'errCycle' });
    expect(readSubForm(form({ cycleEvery: '1.5' }), 2)).toEqual({ error: 'errCycle' });
    expect(readSubForm(form({ nextChargeOn: '2026-02-30' }), 2)).toEqual({ error: 'errDate' });
    expect(readSubForm(form({ trial: true, trialEndsOn: '' }), 2)).toEqual({ error: 'errTrialDate' });
    expect(readSubForm(form({ trial: true, trialEndsOn: 'bad' }), 2)).toEqual({ error: 'errTrialDate' });
    expect(readSubForm(form({ paymentLabel: 'x'.repeat(41) }), 2)).toEqual({ error: 'errPaymentLabel' });
    expect(readSubForm(form({ note: 'x'.repeat(281) }), 2)).toEqual({ error: 'errNote' });
    expect(readSubForm(form({ usesPerMonth: '0' }), 2)).toEqual({ error: 'errUses' });
    expect(readSubForm(form({ usesPerMonth: '10001' }), 2)).toEqual({ error: 'errUses' });
    expect(readSubForm(form({ usesPerMonth: 'abc' }), 2)).toEqual({ error: 'errUses' });
  });

  test('cleans values and syncs a trial end date to the next charge', () => {
    const clean = formValue({
      name: '  Plan  ',
      category: 'streaming',
      paymentLabel: '  Card  ',
      note: '  hello  ',
      usesPerMonth: '8',
    });
    expect(clean).toMatchObject({
      name: 'Plan',
      category: 'streaming',
      paymentLabel: 'Card',
      note: 'hello',
      usesPerMonth: 8,
    });
    expect(readSubForm(form({ category: 'unknown' }), 2).value.category).toBeNull();
    expect(readSubForm(form({ category: 'none' }), 2).value.category).toBeNull();
    expect(readSubForm(form({ amount: '9,900' }), 0).value.amountMinor).toBe(9900);
    expect(readSubForm(form({ trial: true, trialEndsOn: '2027-01-05', nextChargeOn: 'ignored' }), 2).value).toMatchObject({
      nextChargeOn: '2027-01-05',
      trialEndsOn: '2027-01-05',
    });
  });

  test('recognizes presets and normalizes annual and monthly costs', () => {
    expect(presetId({ unit: 'week', every: 1 })).toBe('week');
    expect(presetId({ unit: 'month', every: 3 })).toBe('quarter');
    expect(presetId({ unit: 'month', every: 6 })).toBe('half');
    expect(presetId({ unit: 'month', every: 2 })).toBe('custom');
    expect(CYCLE_PRESETS.length).toBe(5);

    expect(annualMinor(makeSub({ amount: '5', cycleUnit: 'week', cycleEvery: '1' }))).toBe(26000);
    expect(monthlyMinor(makeSub({ amount: '5', cycleUnit: 'week', cycleEvery: '1' }))).toBe(2167);
    expect(annualMinor(makeSub({ amount: '10', cycleUnit: 'month', cycleEvery: '1' }))).toBe(12000);
    expect(annualMinor(makeSub({ amount: '30', cycleUnit: 'month', cycleEvery: '3' }))).toBe(12000);
    expect(annualMinor(makeSub({ amount: '60', cycleUnit: 'month', cycleEvery: '6' }))).toBe(12000);
    expect(annualMinor(makeSub({ amount: '120', cycleUnit: 'year', cycleEvery: '1' }))).toBe(12000);
    expect(monthlyMinor(makeSub({ amount: '120', cycleUnit: 'year', cycleEvery: '1' }))).toBe(1000);
    expect(annualMinor(makeSub({ amount: '1', cycleUnit: 'day', cycleEvery: '10' }))).toBe(3650);
    expect(monthlyMinor(makeSub({ amount: '1', cycleUnit: 'day', cycleEvery: '10' }))).toBe(304);
    expect(annualMinor(makeSub({ amount: '5', cycleUnit: 'week', cycleEvery: '2' }))).toBe(13000);
    expect(periodsPerYear({ unit: 'month', every: 0 })).toBe(0);
  });

  test('creates, edits and changes price with history', () => {
    const base = makeSub({ nextChargeOn: '2026-01-31', amount: '10' });
    expect(base.anchorDay).toBe(31);
    expect(base.status).toBe('active');
    expect(base.priceHistory).toEqual([{ on: '2026-12-20', amountMinor: 1000 }]);

    let edited = editSubscription(base, formValue({ amount: '12', nextChargeOn: '2026-01-31' }), '2027-01-02');
    expect(edited.amountMinor).toBe(1200);
    expect(edited.priceHistory).toEqual([
      { on: '2026-12-20', amountMinor: 1000 },
      { on: '2027-01-02', amountMinor: 1200 },
    ]);
    expect(edited.anchorDay).toBe(31);

    edited = editSubscription(base, formValue({ amount: '10', nextChargeOn: '2026-02-15' }), '2027-01-02');
    expect(edited.anchorDay).toBe(15);
    expect(edited.priceHistory).toEqual([{ on: '2026-12-20', amountMinor: 1000 }]);

    const review = setStatus(base, 'review', '2027-01-03');
    const kept = editSubscription(review, formValue({ amount: '10', nextChargeOn: '2026-01-31' }), '2027-01-04');
    expect(kept.status).toBe('review');

    let changed = changePrice(base, 1500, '2027-01-01');
    expect(changed.amountMinor).toBe(1500);
    expect(changed.priceHistory.length).toBe(2);
    expect(changePrice(changed, 1500, '2027-01-02')).toBe(changed);
    changed = changePrice(changed, 1600, '2027-01-01');
    expect(changed.priceHistory.map((entry: AnyObj) => entry.amountMinor)).toEqual([1000, 1500, 1600]);
    expect(changePrice(changed, 1600, '2027-01-05')).toBe(changed);

    let long = base;
    let day = '2026-01-01';
    for (let i = 0; i < 60; i += 1) {
      day = addDays(day, 1);
      long = changePrice(long, 1001 + i, day);
    }
    expect(long.priceHistory.length).toBe(MAX_HISTORY);
    expect(long.priceHistory[long.priceHistory.length - 1].amountMinor).toBe(1060);
  });

  test('rolls charges with the month-end anchor and clears trials', () => {
    const base = makeSub({ nextChargeOn: '2026-01-31', amount: '10' });
    const feb = rollCharge(base, '2026-02-01');
    expect(feb.nextChargeOn).toBe('2026-02-28');
    const mar = rollCharge(feb, '2026-03-01');
    expect(mar.nextChargeOn).toBe('2026-03-31');
    const apr = rollCharge(mar, '2026-04-01');
    expect(apr.nextChargeOn).toBe('2026-04-30');

    const weekly = makeSub({ nextChargeOn: '2026-12-22', cycleUnit: 'week', cycleEvery: '1' });
    expect(rollCharge(weekly, '2026-12-23').nextChargeOn).toBe('2026-12-29');

    const yearly = makeSub({ nextChargeOn: '2028-02-29', cycleUnit: 'year', cycleEvery: '1' });
    expect(rollCharge(yearly, '2028-03-01').nextChargeOn).toBe('2029-02-28');

    const trial = makeSub({ trial: true, trialEndsOn: '2027-01-05', amount: '12' });
    expect(trial.trialEndsOn).toBe('2027-01-05');
    const converted = rollCharge(trial, '2027-01-05');
    expect(converted.trialEndsOn).toBeNull();
    expect(converted.nextChargeOn).toBe('2027-02-05');

    expect(advanceCycle('bad', { unit: 'month', every: 1 }, 1)).toBeNull();
  });

  test('status changes and totals keep review separate', () => {
    const active = makeSub({ name: 'A', amount: '12' }, 'a');
    const review = setStatus(makeSub({ name: 'B', amount: '6' }, 'b'), 'review', '2026-12-20');
    const cancelled = setStatus(makeSub({ name: 'C', amount: '30' }, 'c'), 'cancelled', '2026-12-20');
    expect(setStatus(active, 'paused', '2026-12-20')).toBe(active);
    expect(setStatus(active, 'active', '2026-12-20')).toBe(active);
    expect(totals([active, review, cancelled])).toEqual({
      annual: 21600,
      monthly: 1800,
      reviewAnnual: 7200,
      reviewMonthly: 600,
      activeCount: 1,
      reviewCount: 1,
      cancelledCount: 1,
    });
    const withUses = makeSub({ amount: '12', usesPerMonth: '4' }, 'u');
    expect(costPerUseMinor(withUses)).toBe(300);
    expect(costPerUseMinor({ ...withUses, usesPerMonth: null })).toBeNull();
  });

  test('normalizes valid records and rejects malformed ones', () => {
    const base = makeSub({ name: 'Plan', category: 'music', paymentLabel: 'Card', note: 'note', usesPerMonth: '4' });
    const copy = JSON.parse(JSON.stringify(base));
    delete copy.anchorDay;
    delete copy.priceHistory;
    expect(normalizeSubscription(copy)).toMatchObject({
      id: 'sub-1',
      name: 'Plan',
      amountMinor: 1200,
      anchorDay: 25,
      category: 'music',
      paymentLabel: 'Card',
      note: 'note',
      usesPerMonth: 4,
      priceHistory: [{ on: '2026-12-20', amountMinor: 1200 }],
    });

    expect(normalizeSubscription(null)).toBeNull();
    expect(normalizeSubscription({ ...base, id: '' })).toBeNull();
    expect(normalizeSubscription({ ...base, name: '' })).toBeNull();
    expect(normalizeSubscription({ ...base, amountMinor: 0 })).toBeNull();
    expect(normalizeSubscription({ ...base, amountMinor: 12.5 })).toBeNull();
    expect(normalizeSubscription({ ...base, cycle: { unit: 'fortnight', every: 1 } })).toBeNull();
    expect(normalizeSubscription({ ...base, cycle: { unit: 'month', every: 0 } })).toBeNull();
    expect(normalizeSubscription({ ...base, nextChargeOn: '2026-02-30' })).toBeNull();
    expect(normalizeSubscription({ ...base, status: 'paused' })).toBeNull();
    expect(normalizeSubscription({ ...base, trialEndsOn: 'soon' })).toBeNull();
    expect(normalizeSubscription({ ...base, priceHistory: [] })).toBeNull();
    expect(normalizeSubscription({ ...base, priceHistory: [{ on: 'bad', amountMinor: 100 }] })).toBeNull();
    expect(normalizeSubscription({ ...base, usesPerMonth: 0 })).toBeNull();
    expect(normalizeSubscription({ ...base, note: 123 })).toBeNull();
  });

  test('sanitizes stored lists and settings', () => {
    const a = makeSub({ name: 'A' }, 'id-1');
    const b = makeSub({ name: 'B' }, 'id-2');
    const dup = { ...a, name: 'Dup' };
    const bad = { ...b, id: 'id-3', amountMinor: -1 };
    const out = sanitizeSubscriptions([a, bad, b, dup, null]);
    expect(out.map((item: AnyObj) => item.id)).toEqual(['id-1', 'id-2']);
    expect(out[0].name).toBe('A');
    expect(sanitizeSubscriptions('nope')).toEqual([]);

    expect(sanitizeCurrency('usd')).toBe('USD');
    expect(sanitizeCurrency('US')).toBeNull();
    expect(sanitizeCurrency('')).toBeNull();
    expect(normalizeSettings({ currency: 'KRW' })).toEqual({ currency: 'KRW' });
    expect(normalizeSettings({ currency: 'bad' })).toBeNull();
    expect(normalizeSettings(null)).toBeNull();
  });
});

describe('Renewals schedule', () => {
  const today = '2026-12-20';

  test('expands occurrence dates with the saved anchor', () => {
    const monthly = makeSub({ nextChargeOn: '2027-01-31' }, 'm1');
    const dates = occurrencesInRange(monthly, '2027-01-01', '2027-04-30').map((item: AnyObj) => item.date);
    expect(dates).toEqual(['2027-01-31', '2027-02-28', '2027-03-31', '2027-04-30']);

    const weekly = makeSub({ nextChargeOn: '2026-12-20', cycleUnit: 'week', cycleEvery: '1' }, 'w1');
    expect(occurrencesInRange(weekly, '2026-12-20', '2027-01-03').map((item: AnyObj) => item.date)).toEqual([
      '2026-12-20',
      '2026-12-27',
      '2027-01-03',
    ]);
    expect(occurrencesInRange(weekly, '2027-01-04', '2027-01-01')).toEqual([]);
    expect(occurrencesInRange(weekly, 'bad', '2027-01-03')).toEqual([]);
  });

  test('marks only the trial conversion occurrence', () => {
    const trial = makeSub({ trial: true, trialEndsOn: '2027-01-05', amount: '12' }, 't1');
    const occurrences = occurrencesInRange(trial, '2026-12-20', '2027-03-10');
    expect(occurrences.map((item: AnyObj) => [item.date, item.trial])).toEqual([
      ['2027-01-05', true],
      ['2027-02-05', false],
      ['2027-03-05', false],
    ]);
  });

  test('excludes cancelled subscriptions from schedules', () => {
    const cancelled = setStatus(makeSub({ nextChargeOn: '2026-12-25' }, 'c1'), 'cancelled', today);
    expect(occurrencesInRange(cancelled, '2026-12-20', '2027-01-31')).toEqual([]);
  });

  test('lists what is left this month and what is overdue', () => {
    const weekly = makeSub({ name: 'Weekly', nextChargeOn: '2026-12-22', cycleUnit: 'week', cycleEvery: '1' }, 'w1');
    const later = makeSub({ name: 'Later', nextChargeOn: '2027-01-02' }, 'l1');
    const overdueSub = makeSub({ name: 'Over', nextChargeOn: '2026-12-19' }, 'o1');
    const laterReview = setStatus(makeSub({ name: 'Soon', nextChargeOn: '2026-12-30' }, 'r1'), 'review', today);

    const remaining = thisMonthRemaining([weekly, later, overdueSub, laterReview], today);
    expect(remaining.monthKey).toBe('2026-12');
    expect(remaining.items.map((item: AnyObj) => item.date)).toEqual(['2026-12-22', '2026-12-29', '2026-12-30']);
    expect(remaining.totalMinor).toBe(3600);

    const late = overdue([weekly, later, overdueSub, laterReview], today);
    expect(late.length).toBe(1);
    expect(late[0]).toMatchObject({ subscriptionId: 'o1', date: '2026-12-19', daysLate: 1 });
  });

  test('finds ending trials inside the window only', () => {
    const trialToday = makeSub({ trial: true, trialEndsOn: '2026-12-20' }, 't-today');
    const trialSoon = makeSub({ trial: true, trialEndsOn: '2026-12-27' }, 't-7');
    const trialLater = makeSub({ trial: true, trialEndsOn: '2026-12-28' }, 't-8');
    const trialPast = makeSub({ trial: true, trialEndsOn: '2026-12-19' }, 't-past');
    const ending = trialsEnding([trialToday, trialSoon, trialLater, trialPast], today, 7);
    expect(ending.map((item: AnyObj) => item.subscriptionId)).toEqual(['t-today', 't-7']);
    expect(trialActive(trialSoon, today)).toBe(true);
    expect(trialActive(trialLater, today)).toBe(true);
    expect(trialActive(trialPast, today)).toBe(false);
  });

  test('picks the next upcoming open charge', () => {
    const later = makeSub({ name: 'Later', nextChargeOn: '2027-01-02' }, 'l1');
    const weekly = makeSub({ name: 'Weekly', nextChargeOn: '2026-12-22' }, 'w1');
    const overdueSub = makeSub({ name: 'Over', nextChargeOn: '2026-12-19' }, 'o1');
    const next = nextUpcoming([later, weekly, overdueSub], today);
    expect(next).toMatchObject({ subscriptionId: 'w1', date: '2026-12-22', daysLeft: 2 });
    expect(nextUpcoming([overdueSub], today)).toBeNull();
  });

  test('builds a 12-month forecast and ignores cancelled items', () => {
    const yearlySub = makeSub(
      { name: 'Yearly', amount: '120', cycleUnit: 'year', cycleEvery: '1', nextChargeOn: '2027-02-10' },
      'y1',
    );
    const monthlySub = makeSub({ name: 'Monthly', amount: '10', nextChargeOn: '2026-12-25' }, 'mo1');
    const cancelled = setStatus(makeSub({ name: 'Cancel', nextChargeOn: '2026-12-26' }, 'can1'), 'cancelled', today);

    const forecast = monthForecast([yearlySub, monthlySub, cancelled], '2026-12', 12);
    expect(forecast.length).toBe(12);
    expect(forecast[0].monthKey).toBe('2026-12');
    expect(forecast[11].monthKey).toBe('2027-11');
    expect(forecast[0].items.map((item: AnyObj) => item.subscriptionId)).toEqual(['mo1']);
    expect(forecast[0].totalMinor).toBe(1000);
    expect(forecast[2].monthKey).toBe('2027-02');
    expect(forecast[2].items.map((item: AnyObj) => item.subscriptionId).sort()).toEqual(['mo1', 'y1']);
    expect(forecast[2].totalMinor).toBe(13000);
    expect(forecast[3].totalMinor).toBe(1000);
    expect(forecast.reduce((sum: number, month: AnyObj) => sum + month.count, 0)).toBe(13);
    expect(monthForecast([monthlySub], 'bad', 12)).toEqual([]);
    expect(monthForecast([monthlySub], '2026-12', 0)).toEqual([]);
  });

  test('sorts open items by date and name, keeping cancelled last', () => {
    const a = makeSub({ name: 'B plan', nextChargeOn: '2026-12-21' }, 'a1');
    const b = makeSub({ name: 'A plan', nextChargeOn: '2026-12-21' }, 'a2');
    const c = makeSub({ name: 'Earlier', nextChargeOn: '2026-12-20' }, 'a3');
    const d = setStatus(makeSub({ name: 'Review plan', nextChargeOn: '2026-12-22' }, 'a4'), 'review', today);
    const e = setStatus(makeSub({ name: 'Gone', nextChargeOn: '2026-12-01' }, 'a5'), 'cancelled', today);
    expect(sortedSubscriptions([a, b, c, d, e]).map((item: AnyObj) => item.name)).toEqual([
      'Earlier',
      'A plan',
      'B plan',
      'Review plan',
      'Gone',
    ]);
  });
});

describe('Renewals backup and export', () => {
  const krwForm = formValue(
    {
      name: '음악 구독',
      amount: '9,900',
      nextChargeOn: '2026-12-25',
      category: 'music',
    },
    0,
  );

  test('JSON backup round-trips and rejects bad files', () => {
    const sub = newSubscription('k1', krwForm, '2026-12-20');
    const state = { settings: { currency: 'KRW' }, subscriptions: [sub] };
    const text = buildBackup(state, '2026-12-20T00:00:00.000Z');
    expect(JSON.parse(text).format).toBe('renewals-backup');
    expect(JSON.parse(text).version).toBe(1);
    expect(parseBackup(text)).toEqual(state);

    const parsed = JSON.parse(text);
    expect(errorOf(() => parseBackup('not json'))).toBe('backupInvalid');
    expect(errorOf(() => parseBackup('[]'))).toBe('backupInvalid');
    expect(errorOf(() => parseBackup(JSON.stringify({ ...parsed, format: 'other' })))).toBe('backupFormat');
    expect(errorOf(() => parseBackup(JSON.stringify({ ...parsed, version: 2 })))).toBe('backupVersion');
    expect(errorOf(() => parseBackup(JSON.stringify({ ...parsed, settings: { currency: 'bad' } })))).toBe('backupInvalid');
    expect(
      errorOf(() =>
        parseBackup(JSON.stringify({ ...parsed, subscriptions: [{ ...sub, id: 'x' }, { ...sub, id: 'x' }] })),
      ),
    ).toBe('backupInvalid');
    expect(errorOf(() => parseBackup(JSON.stringify({ ...parsed, subscriptions: 'x' })))).toBe('backupInvalid');
    expect(errorOf(() => parseBackup(JSON.stringify({ ...parsed, subscriptions: [{ ...sub, amountMinor: -1 }] })))).toBe(
      'backupInvalid',
    );
    expect(() => parseBackup('nope')).toThrow(BackupError);
  });

  test('CSV quotes values, starts with a BOM and ends with CRLF', () => {
    const sub = makeSub(
      {
        name: 'Stream, "Plus"',
        amount: '9.99',
        note: 'line1\nline2',
        category: 'streaming',
        paymentLabel: 'Card ••1234',
      },
      'c1',
    );
    const csv = buildCsv({ settings: { currency: 'USD' }, subscriptions: [sub] });
    expect(csv.startsWith('\uFEFF')).toBe(true);
    expect(csv.endsWith('\r\n')).toBe(true);
    expect(csv.slice(1).split('\r\n')[0]).toBe(
      'Name,Amount,Currency,Cycle unit,Cycle every,Next charge,Status,Category,Payment method,Trial ends,Uses per month,Monthly equivalent,Annual equivalent,Note',
    );
    expect(csv).toContain('"Stream, ""Plus"""');
    expect(csv).toContain(
      ',2026-12-25,active,streaming,Card ••1234,,,9.99,119.88,"line1\nline2"',
    );
  });

  test('month summary follows the app language', () => {
    const tEn = createI18n(STRINGS, 'en');
    const tKo = createI18n(STRINGS, 'ko');
    const state = {
      settings: { currency: 'USD' },
      subscriptions: [makeSub({ name: 'Streaming', amount: '10', nextChargeOn: '2026-12-25' }, 's1')],
    };
    const english = buildMonthSummary(state, '2026-12', 'en-US', tEn);
    expect(english.split('\n')[0]).toContain('Subscriptions in December 2026');
    expect(english).toContain('Dec 25 · Streaming · $10.00');
    expect(english).toContain('Total: $10.00');
    const korean = buildMonthSummary(state, '2026-12', 'ko-KR', tKo);
    expect(korean).toContain('구독 내역');
    expect(korean).toContain('합계');
    expect(buildMonthSummary(state, '2026-11', 'en-US', tEn)).toContain('No charges scheduled this month.');
    expect(buildMonthSummary(state, 'bad', 'en-US', tEn)).toBe('');
  });

  test('export file names carry the date', () => {
    expect(exportName('json', '2026-12-20')).toBe('renewals-2026-12-20.json');
    expect(exportName('ics', '2026-12-20')).toBe('renewals-2026-12-20.ics');
    expect(exportName('csv', 'bad')).toBe('renewals.csv');
  });
});

describe('Renewals .ics export', () => {
  test('escapes text values', () => {
    expect(escapeIcsText('a,b;c\\d\ne')).toBe('a\\,b\\;c\\\\d\\ne');
    expect(escapeIcsText('plain')).toBe('plain');
  });

  test('folds lines to 75 octets without splitting UTF-8 characters', () => {
    const short = `SUMMARY:${'a'.repeat(60)}`;
    expect(encoder.encode(short).length).toBeLessThanOrEqual(75);
    expect(foldIcsLine(short)).toBe(short);

    const long = `SUMMARY:${Array.from({ length: 40 }, (_, i) => '가나다라마'[i % 5]).join('')}`;
    const folded = foldIcsLine(long);
    const lines = folded.split('\r\n');
    expect(lines.length).toBeGreaterThan(1);
    for (const line of lines) expect(encoder.encode(line).length).toBeLessThanOrEqual(75);
    expect(lines.slice(1).every((line) => line.startsWith(' '))).toBe(true);
    expect(lines.map((line, index) => (index === 0 ? line : line.slice(1))).join('')).toBe(long);
  });

  test('builds a 12-month calendar with trials and without cancelled items', () => {
    const streaming = makeSub({ name: 'Streaming, Plus', amount: '10', nextChargeOn: '2026-12-25' }, 'a1');
    const gone = setStatus(makeSub({ name: 'Gone', amount: '5', nextChargeOn: '2026-12-26' }, 'b1'), 'cancelled', '2026-12-20');
    const trial = makeSub({ name: 'Trial', amount: '20', trial: true, trialEndsOn: '2027-01-10' }, 'c1');
    const ics = buildIcs([streaming, gone, trial], { from: '2026-12-20', months: 12 });
    expect(ics.endsWith('\r\n')).toBe(true);
    const lines = ics.split('\r\n').filter(Boolean);
    for (const line of lines) expect(encoder.encode(line).length).toBeLessThanOrEqual(75);
    expect(lines[0]).toBe('BEGIN:VCALENDAR');
    expect(lines).toContain('VERSION:2.0');
    expect(lines).toContain('CALSCALE:GREGORIAN');
    expect(lines.filter((line) => line === 'BEGIN:VEVENT').length).toBe(12 + 11);
    expect(lines.filter((line) => line === 'END:VEVENT').length).toBe(12 + 11);
    expect(ics).not.toContain('Gone');
    const unfolded = ics.replace(/\r\n /g, '').split('\r\n');
    expect(unfolded).toContain('DTSTART;VALUE=DATE:20261225');
    expect(unfolded).toContain('SUMMARY:Streaming\\, Plus renews');
    expect(unfolded).toContain('SUMMARY:Trial free trial ends');
    expect(unfolded).toContain('DTSTAMP:20261220T000000Z');
    expect(unfolded).toContain('UID:c1-20270110@renewals.local');
  });

  test('uses the caller summary label and ignores invalid input', () => {
    const trial = makeSub({ name: 'Trial', amount: '20', trial: true, trialEndsOn: '2027-01-10' }, 'c1');
    const ics = buildIcs([trial], {
      from: '2026-12-20',
      months: 2,
      summaryLabel: (name: string, isTrial: boolean) => (isTrial ? `Koniec: ${name}` : `Odnowienie: ${name}`),
    });
    const unfolded = ics.replace(/\r\n /g, '').split('\r\n');
    expect(unfolded).toContain('SUMMARY:Koniec: Trial');
    expect(buildIcs([trial], { from: 'bad' })).toBe('');
  });
});

describe('Renewals strings and manifest', () => {
  test('all 11 locales share the same non-empty keys and placeholders', () => {
    expect(Object.keys(STRINGS)).toEqual(LOCALES);
    const baseKeys = Object.keys(STRINGS.en);
    const placeholders = (text: string) => (text.match(/\{\w+\}/g) || []).sort().join(',');
    for (const code of LOCALES) {
      const table = (STRINGS as AnyObj)[code];
      expect(Object.keys(table)).toEqual(baseKeys);
      for (const key of baseKeys) {
        expect(typeof table[key]).toBe('string');
        expect(table[key].trim().length).toBeGreaterThan(0);
        expect(placeholders(table[key])).toBe(placeholders((STRINGS as AnyObj).en[key]));
      }
    }
  });

  test('the i18n helper maps variants, falls back to English and sets direction', () => {
    const zh = createI18n(STRINGS, resolveUiLocale('zh-Hant-TW'));
    expect(zh.locale).toBe('zh-Hant');
    expect(zh('tabOverview')).toBe('總覽');
    const zhCn = createI18n(STRINGS, resolveUiLocale('zh-CN'));
    expect(zhCn('tabOverview')).toBe('概览');
    const ar = createI18n(STRINGS, resolveUiLocale('ar-SA'));
    expect(ar.dir).toBe('rtl');
    const de = createI18n(STRINGS, resolveUiLocale('de-DE'));
    expect(de.locale).toBe('en');
    expect(de('tabOverview')).toBe('Overview');
  });

  test('manifest lists all locales and keeps runtime 1, offline full, no network', () => {
    const manifest = JSON.parse(fs.readFileSync(path.join(__dirname, '../../apps/renewals/miniapp.json'), 'utf8'));
    expect(manifest.id).toBe('com.sobabear.renewals');
    expect(manifest.slug).toBe('renewals');
    expect(manifest.version).toBe('1.0.0');
    expect(manifest.status).toBe('published');
    expect(manifest.runtime).toBe(1);
    expect(manifest.offline).toBe('full');
    expect(manifest.executionMode).toBe('packaged-web');
    expect(manifest.network).toEqual([]);
    expect(manifest.permissions).toEqual([]);
    expect(manifest.ageRating).toBe('4+');
    expect(manifest.category).toBe('finance');
    expect(manifest.widget).toEqual({ entry: 'widget.html', size: 'small' });
    expect(manifest.privacy.collectsData).toBe(false);

    const expected = [...LOCALES].sort();
    for (const field of ['name', 'subtitle', 'description', 'releaseNotes']) {
      expect(Object.keys(manifest[field]).sort()).toEqual(expected);
      for (const code of LOCALES) expect(manifest[field][code].trim().length).toBeGreaterThan(0);
    }
    expect(Object.keys(manifest.privacy.summary).sort()).toEqual(expected);
    for (const code of LOCALES) expect(manifest.privacy.summary[code].trim().length).toBeGreaterThan(0);
  });
});
