/**
 * Money for Payoff.
 *
 * Settled amounts are integer minor units (cents, won, yen, fils). Intermediate
 * compounding uses ordinary JS numbers and is rounded once, per settled amount,
 * with Math.round (half away from zero for the positive amounts this app uses).
 * Nothing here touches the DOM, so the rules are testable on their own.
 */

/** Currencies offered in the picker. Includes 0-, 2- and 3-decimal currencies. */
export const CURRENCIES = [
  'USD', 'EUR', 'GBP', 'CAD', 'AUD', 'SGD', 'HKD', 'CNY', 'JPY', 'KRW',
  'MYR', 'THB', 'IDR', 'PHP', 'INR', 'AED', 'SAR', 'KWD', 'BHD', 'OMR',
];

const REGION_CURRENCY = {
  US: 'USD', GB: 'GBP', CA: 'CAD', AU: 'AUD', SG: 'SGD', HK: 'HKD', CN: 'CNY',
  JP: 'JPY', KR: 'KRW', MY: 'MYR', TH: 'THB', ID: 'IDR', PH: 'PHP', IN: 'INR',
  AE: 'AED', SA: 'SAR', KW: 'KWD', BH: 'BHD', OM: 'OMR',
  DE: 'EUR', FR: 'EUR', ES: 'EUR', IT: 'EUR', NL: 'EUR', IE: 'EUR', AT: 'EUR',
  BE: 'EUR', PT: 'EUR', FI: 'EUR', GR: 'EUR', LU: 'EUR', CY: 'EUR', EE: 'EUR',
  LV: 'EUR', LT: 'EUR', MT: 'EUR', SK: 'EUR', SI: 'EUR', HR: 'EUR',
};
const LANGUAGE_CURRENCY = { ko: 'KRW', ja: 'JPY', zh: 'CNY', th: 'THB', id: 'IDR', ms: 'MYR', ar: 'AED' };

/** A sensible starting currency, never an invented conversion. */
export function defaultCurrency(locale) {
  const parts = String(locale || 'en-US').replace('_', '-').split('-');
  const region = parts.slice(1).find((p) => /^[A-Z]{2}$/i.test(p));
  if (region && REGION_CURRENCY[region.toUpperCase()]) return REGION_CURRENCY[region.toUpperCase()];
  return LANGUAGE_CURRENCY[parts[0].toLowerCase()] || 'USD';
}

const digitCache = new Map();

/** ISO 4217 minor-unit digits: KRW/JPY 0, USD 2, KWD/BHD/OMR 3. */
export function currencyDigits(code) {
  const key = String(code || '').toUpperCase();
  if (digitCache.has(key)) return digitCache.get(key);
  let digits = 2;
  try {
    digits = new Intl.NumberFormat('en', { style: 'currency', currency: key }).resolvedOptions().maximumFractionDigits;
  } catch {
    digits = 2;
  }
  digitCache.set(key, digits);
  return digits;
}

/** Major units to integer minor units. */
export function toMinor(major, digits) {
  const value = Math.round(Number(major) * 10 ** digits);
  return Number.isSafeInteger(value) ? value : NaN;
}

/** Integer minor units to major units, for charts and range inputs. */
export function fromMinor(minor, digits) {
  return Number(minor) / 10 ** digits;
}

/**
 * Reads a typed amount into integer minor units, or NaN.
 * Accepts grouping ("12,500", "12 500"), currency signs and a decimal point or
 * comma ("12,50"). A leading minus is allowed for a price adjustment.
 */
export function parseAmount(text, digits) {
  let s = String(text ?? '').trim().replace(/[\s'’₩$€¥£₹₺₽]|원|円|元|บาท|руб/g, '');
  if (!s) return NaN;
  let sign = 1;
  if (s.startsWith('-')) {
    sign = -1;
    s = s.slice(1);
  } else if (s.startsWith('+')) {
    s = s.slice(1);
  }
  if (!s) return NaN;
  const lastDot = s.lastIndexOf('.');
  const lastComma = s.lastIndexOf(',');
  if (lastDot >= 0 && lastComma >= 0) {
    const decimal = lastDot > lastComma ? '.' : ',';
    const group = decimal === '.' ? ',' : '.';
    s = s.split(group).join('').replace(decimal, '.');
  } else if (lastComma >= 0) {
    const after = s.length - lastComma - 1;
    const commas = s.split(',').length - 1;
    s = digits > 0 && commas === 1 && after > 0 && after <= digits ? s.replace(',', '.') : s.split(',').join('');
  } else if (lastDot >= 0 && digits === 0 && /^\d{1,3}(\.\d{3})+$/.test(s)) {
    s = s.split('.').join('');
  }
  if (!/^\d+(\.\d*)?$|^\.\d+$/.test(s)) return NaN;
  const value = sign * Number(s);
  if (!Number.isFinite(value)) return NaN;
  return toMinor(value, digits);
}

/** Money with the currency's own minor-unit digits. Returns an em dash for gaps. */
export function formatMoney(minor, code, locale) {
  if (minor === null || minor === undefined || Number.isNaN(Number(minor))) return '—';
  const digits = currencyDigits(code);
  try {
    return new Intl.NumberFormat(locale, {
      style: 'currency',
      currency: code,
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
    }).format(Number(minor) / 10 ** digits);
  } catch {
    return `${code} ${(Number(minor) / 10 ** digits).toFixed(digits)}`;
  }
}

/** A compact amount for a small calendar cell; the full amount is in the day sheet. */
export function formatCompactMoney(minor, code, locale) {
  if (minor === null || minor === undefined || Number.isNaN(Number(minor))) return '—';
  const digits = currencyDigits(code);
  try {
    return new Intl.NumberFormat(locale, {
      style: 'currency',
      currency: code,
      notation: 'compact',
      maximumFractionDigits: 1,
      minimumFractionDigits: 0,
    }).format(Number(minor) / 10 ** digits);
  } catch {
    return formatMoney(minor, code, locale);
  }
}

/** A rate held as a decimal (0.1999 → "19.99%"). */
export function formatPercent(value, locale, maximumFractionDigits = 2) {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  try {
    return new Intl.NumberFormat(locale, {
      style: 'percent',
      minimumFractionDigits: 0,
      maximumFractionDigits,
    }).format(value);
  } catch {
    return `${(value * 100).toFixed(maximumFractionDigits)}%`;
  }
}

/**
 * Effective annual rates can be enormous for a short, fee-heavy plan. The
 * engine keeps the finite value; the label stops at 9,999% so a phone layout
 * never has to render an absurd number. The raw value is still in the result.
 */
export function formatRate(value, locale) {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  if (value > 99.99) return `> ${new Intl.NumberFormat(locale, { maximumFractionDigits: 0 }).format(9999)}%`;
  return formatPercent(value, locale, 2);
}

/** Percent of an integer amount, rounded to the nearest minor unit. */
export function percentOf(amountMinor, percent) {
  const bp = Math.round(Number(percent || 0) * 100);
  return Math.round(Number(amountMinor) * (bp / 10000));
}

export function sum(values) {
  return values.reduce((total, value) => total + value, 0);
}

/**
 * Splits an integer total into `count` amounts whose sum is exactly `total`.
 * The first count-1 entries are equal and the last absorbs the remainder, so a
 * statement always reconciles on its final line.
 */
export function splitEven(total, count) {
  if (!Number.isInteger(count) || count < 1) return [];
  if (!Number.isSafeInteger(total)) throw new RangeError('total');
  const base = Math.trunc(total / count);
  const rows = Array(count).fill(base);
  rows[count - 1] = total - base * (count - 1);
  return rows;
}
