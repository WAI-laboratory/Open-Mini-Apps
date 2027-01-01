/**
 * Money for Renewals.
 *
 * Amounts are stored as integer minor units (cents, won, fils). Nothing here
 * touches the DOM, so parsing and formatting are testable on their own.
 */

/** Currencies offered in the picker. Includes 0-, 2- and 3-decimal currencies. */
export const CURRENCIES = [
  'USD', 'EUR', 'GBP', 'JPY', 'KRW', 'CNY', 'TWD', 'HKD', 'SGD', 'AUD', 'CAD', 'NZD',
  'INR', 'IDR', 'MYR', 'THB', 'VND', 'PHP', 'PKR', 'BDT',
  'BRL', 'MXN', 'ARS', 'CLP', 'COP', 'PEN',
  'RUB', 'UAH', 'TRY', 'ILS', 'SAR', 'AED', 'QAR', 'KWD', 'BHD', 'OMR', 'EGP',
  'ZAR', 'NGN', 'KES', 'MAD', 'SEK', 'NOK', 'DKK', 'ISK',
  'PLN', 'CZK', 'HUF', 'RON', 'BGN', 'CHF',
];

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

/** Integer minor units to major units. */
export function fromMinor(minor, digits) {
  return Number(minor) / 10 ** digits;
}

function asciiDigits(text) {
  return String(text)
    .replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[\u06F0-\u06F9]/g, (d) => String(d.charCodeAt(0) - 0x06f0));
}

/**
 * Reads a typed amount into integer minor units, or NaN.
 * Accepts grouping ("12,500", "12 500"), currency signs, Western or
 * Arabic-Indic digits, and a decimal point or comma ("12,50", "12.50").
 * A leading minus is accepted so callers can reject it themselves.
 */
export function parseAmount(text, digits) {
  let s = asciiDigits(text ?? '')
    .trim()
    .replace(/[\s'’₩$€¥£₹₺₽]|원|円|元|บาท|руб|ر\.س|د\.إ|﷼/g, '');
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
    return new Intl.NumberFormat(locale || 'en', {
      style: 'currency',
      currency: code,
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
    }).format(Number(minor) / 10 ** digits);
  } catch {
    return `${code} ${(Number(minor) / 10 ** digits).toFixed(digits)}`;
  }
}

/** Compact currency for the month tiles; the exact figure is in the month list. */
export function formatCompactMoney(minor, code, locale) {
  if (minor === null || minor === undefined || Number.isNaN(Number(minor))) return '—';
  const digits = currencyDigits(code);
  if (minor === 0) return formatMoney(0, code, locale);
  const major = Math.abs(Number(minor) / 10 ** digits);
  if (major < 1000) return formatMoney(minor, code, locale);
  try {
    return new Intl.NumberFormat(locale || 'en', {
      style: 'currency',
      currency: code,
      notation: 'compact',
      maximumFractionDigits: 1,
    }).format(Number(minor) / 10 ** digits);
  } catch {
    return formatMoney(minor, code, locale);
  }
}

/** A plain decimal string for CSV cells, with the currency's minor-unit digits. */
export function plainAmount(minor, digits) {
  return (Number(minor) / 10 ** digits).toFixed(digits);
}
