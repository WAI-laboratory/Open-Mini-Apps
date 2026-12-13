/**
 * Pure FX logic: GTIN-free currency data normalisation, cross rates, fees,
 * locale-aware amount parsing/formatting, chart geometry and small list helpers.
 * No DOM and no network here, so Jest can exercise all of it.
 */

export const MAX_CURRENCIES = 8;

/** Chart ranges. `group` downsamples the Frankfurter v2 time series. */
export const RANGES = [
  { id: '7D', days: 7, group: null },
  { id: '1M', days: 30, group: null },
  { id: '3M', days: 90, group: 'week' },
  { id: '1Y', days: 365, group: 'week' },
  { id: '5Y', days: 1825, group: 'month' },
];

const REGION_CURRENCY = {
  US: 'USD',
  GB: 'GBP',
  KR: 'KRW',
  JP: 'JPY',
  CN: 'CNY',
  TW: 'TWD',
  HK: 'HKD',
  SG: 'SGD',
  CA: 'CAD',
  AU: 'AUD',
  NZ: 'NZD',
  CH: 'CHF',
  IN: 'INR',
  BR: 'BRL',
  MX: 'MXN',
  ZA: 'ZAR',
  TR: 'TRY',
  TH: 'THB',
  ID: 'IDR',
  MY: 'MYR',
  PH: 'PHP',
  VN: 'VND',
};

const FLAGS = {
  USD: '🇺🇸',
  EUR: '🇪🇺',
  JPY: '🇯🇵',
  GBP: '🇬🇧',
  CNY: '🇨🇳',
  KRW: '🇰🇷',
  CAD: '🇨🇦',
  AUD: '🇦🇺',
  CHF: '🇨🇭',
  HKD: '🇭🇰',
  SGD: '🇸🇬',
  NZD: '🇳🇿',
  SEK: '🇸🇪',
  NOK: '🇳🇴',
  DKK: '🇩🇰',
  PLN: '🇵🇱',
  CZK: '🇨🇿',
  HUF: '🇭🇺',
  INR: '🇮🇳',
  BRL: '🇧🇷',
  MXN: '🇲🇽',
  ZAR: '🇿🇦',
  TRY: '🇹🇷',
  ILS: '🇮🇱',
  AED: '🇦🇪',
  SAR: '🇸🇦',
  THB: '🇹🇭',
  IDR: '🇮🇩',
  MYR: '🇲🇾',
  PHP: '🇵🇭',
  TWD: '🇹🇼',
  VND: '🇻🇳',
};

const displayNames = new Map();

function currencyDisplayNames(locale) {
  const key = String(locale || 'en');
  if (displayNames.has(key)) return displayNames.get(key);
  let names = null;
  try {
    names = new Intl.DisplayNames([key], { type: 'currency' });
  } catch {
    names = null;
  }
  displayNames.set(key, names);
  return names;
}

/** The localized currency name, falling back to the API's English name. */
export function currencyName(code, fallback = '', locale = 'en') {
  const names = currencyDisplayNames(locale);
  try {
    const name = names && names.of(code);
    if (name && name !== code) return name;
  } catch {
    // Some ICU builds throw for unknown codes; the fallback is enough.
  }
  return fallback || code;
}

/** An emoji flag for the currencies where one is unambiguous; otherwise "". */
export function flagFor(code) {
  return FLAGS[code] || '';
}

export function currencySymbol(code, list = []) {
  const found = list.find((currency) => currency.code === code);
  return (found && found.symbol) || code;
}

/**
 * Normalises Frankfurter v2 `/currencies`: keep fiat currencies only, drop
 * crypto and metals (the app is not a trading client), de-duplicate and sort.
 */
export function normalizeCurrencies(json) {
  if (!Array.isArray(json)) return [];
  const map = new Map();
  for (const raw of json) {
    if (!raw || raw.type !== 'currency') continue;
    const code = String(raw.iso_code || '').toUpperCase();
    if (!/^[A-Z]{3}$/.test(code) || code === 'XTS' || code === 'XXX') continue;
    map.set(code, {
      code,
      name: typeof raw.name === 'string' && raw.name.trim() ? raw.name.trim() : code,
      symbol: typeof raw.symbol === 'string' ? raw.symbol : '',
      start: typeof raw.start_date === 'string' ? raw.start_date : '',
      end: typeof raw.end_date === 'string' ? raw.end_date : '',
    });
  }
  return [...map.values()].sort((a, b) => a.code.localeCompare(b.code));
}

/** Normalises Frankfurter v2 `/rates` rows and keeps provider observations. */
export function normalizeRates(json) {
  if (!Array.isArray(json)) return [];
  return json
    .map((raw) => {
      if (!raw) return null;
      const date = String(raw.date || '');
      const base = String(raw.base || '').toUpperCase();
      const quote = String(raw.quote || '').toUpperCase();
      const rate = Number(raw.rate);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^[A-Z]{3}$/.test(base) || !/^[A-Z]{3}$/.test(quote)) return null;
      if (!Number.isFinite(rate) || rate <= 0) return null;
      const providers = Array.isArray(raw.providers)
        ? raw.providers
            .filter((item) => item && /^\d{4}-\d{2}-\d{2}$/.test(String(item.date || '')) && Number.isFinite(Number(item.rate)))
            .map((item) => ({
              key: typeof item.key === 'string' ? item.key : '',
              date: String(item.date),
              rate: Number(item.rate),
              excluded: Boolean(item.excluded),
            }))
        : null;
      return { date, base, quote, rate, providers };
    })
    .filter(Boolean)
    .sort((a, b) => a.date.localeCompare(b.date) || a.quote.localeCompare(b.quote));
}

/**
 * Builds a table of quote-per-base rates from rows of one date. A row may be
 * the inverse pair; that is inverted so a table is useful either way.
 */
export function buildRateTable(rows, base = 'USD', requestedDate = '') {
  const list = Array.isArray(rows) ? rows : [];
  const wantedBase = String(base || 'USD').toUpperCase();
  const latest = list.reduce((value, row) => (row.date > value ? row.date : value), '');
  let date = requestedDate && list.some((row) => row.date === requestedDate) ? requestedDate : latest;
  if (!date) date = requestedDate || '';
  const rates = { [wantedBase]: 1 };
  for (const row of list) {
    if (row.date !== date) continue;
    if (row.base === wantedBase) rates[row.quote] = row.rate;
    else if (row.quote === wantedBase) rates[row.base] = 1 / row.rate;
  }
  return { base: wantedBase, date, rates, requestedDate: requestedDate || date };
}

/**
 * The date most providers actually observed behind a Frankfurter blended row.
 * On a weekend the API may label the row with the requested date while most
 * central banks last published on Friday; the mode says which day that was.
 */
export function observationDate(rows, requestedDate = '') {
  const list = Array.isArray(rows) ? rows : [];
  const counts = new Map();
  for (const row of list) {
    for (const provider of row.providers || []) {
      if (provider.excluded || !provider.date) continue;
      counts.set(provider.date, (counts.get(provider.date) || 0) + 1);
    }
  }
  if (counts.size) {
    return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0][0];
  }
  return requestedDate || (list[0] && list[0].date) || '';
}

/** Converts a series of rows into sorted points for one pair. */
export function seriesPoints(rows, base, quote) {
  const list = Array.isArray(rows) ? rows : [];
  const wantedBase = String(base || '').toUpperCase();
  const wantedQuote = String(quote || '').toUpperCase();
  const seen = new Map();
  for (const row of list) {
    if (row.base !== wantedBase || row.quote !== wantedQuote) continue;
    seen.set(row.date, row.rate);
  }
  return [...seen.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([date, rate]) => ({ date, rate }));
}

export function convert(amount, from, to, table) {
  if (amount === null || amount === undefined || !Number.isFinite(Number(amount))) return NaN;
  if (!table || !table.rates) return NaN;
  if (from === to) return Number(amount);
  const a = table.rates[from];
  const b = table.rates[to];
  if (!Number.isFinite(a) || !Number.isFinite(b) || a === 0) return NaN;
  return (Number(amount) * b) / a;
}

/** Applies a percentage markup and a fixed fee in the anchor currency. */
export function applyFee(amount, { markup = 0, fixed = 0 } = {}) {
  const value = Number(amount);
  const percent = Number(markup);
  const flat = Number(fixed);
  if (!Number.isFinite(value)) return NaN;
  return value * (1 + (Number.isFinite(percent) ? percent : 0) / 100) + (Number.isFinite(flat) ? flat : 0);
}

/** All converted values for a board, both mid-market and with the chosen fees. */
export function convertedAmounts({ anchor, amount, codes = [], table, fees = {} }) {
  return codes.map((code) => {
    const mid = convert(amount, anchor, code, table);
    const gross = convert(applyFee(amount, fees), anchor, code, table);
    return { code, mid, gross };
  });
}

function formatToParts(locale, value) {
  try {
    return new Intl.NumberFormat(locale || 'en', { maximumFractionDigits: 8 }).formatToParts(value);
  } catch {
    return null;
  }
}

function decimalSeparator(locale) {
  const parts = formatToParts(locale, 1.1);
  return (parts && parts.find((part) => part.type === 'decimal') && parts.find((part) => part.type === 'decimal').value) || '.';
}

function groupSeparators(locale) {
  const parts = formatToParts(locale, 1234567.8);
  if (!parts) return [','];
  return parts.filter((part) => part.type === 'group').map((part) => part.value);
}

/** Parses a user-typed amount with the device locale's separators. */
export function parseAmount(text, locale = 'en') {
  if (typeof text !== 'string') return null;
  let value = text.trim().replace(/\u2212/g, '-');
  if (!value) return null;
  const decimal = decimalSeparator(locale);
  for (const group of groupSeparators(locale)) {
    if (group) value = value.split(group).join('');
  }
  if (decimal !== '.') value = value.split(decimal).join('.');
  // Normalise the Arabic-Indic and Persian digits some locales print.
  value = value
    .replace(/[\u0660-\u0669]/g, (digit) => String(digit.charCodeAt(0) - 0x0660))
    .replace(/[\u06f0-\u06f9]/g, (digit) => String(digit.charCodeAt(0) - 0x06f0));
  value = value.replace(/[^0-9.-]/g, '');
  if (!/^-?(?:\d+\.?\d*|\.\d+)$/.test(value)) return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

/** A grouped, symbol-free number for an editable input. */
export function formatInput(value, locale = 'en') {
  if (!Number.isFinite(Number(value))) return '';
  try {
    return new Intl.NumberFormat(locale || 'en', { maximumFractionDigits: 8 }).format(Number(value));
  } catch {
    return String(value);
  }
}

export function currencyDigits(code, locale = 'en') {
  try {
    return new Intl.NumberFormat(locale || 'en', { style: 'currency', currency: code }).resolvedOptions().maximumFractionDigits;
  } catch {
    return 2;
  }
}

/** A currency-formatted amount. Very small non-zero values keep four decimals. */
export function formatMoney(value, code, locale = 'en') {
  const number = Number(value);
  if (!Number.isFinite(number)) return '—';
  const digits = currencyDigits(code, locale);
  const small = number !== 0 && Math.abs(number) < 1;
  const maximumFractionDigits = small ? Math.max(digits, 4) : digits;
  try {
    return new Intl.NumberFormat(locale || 'en', {
      style: 'currency',
      currency: code,
      currencyDisplay: 'narrowSymbol',
      minimumFractionDigits: Math.min(digits, maximumFractionDigits),
      maximumFractionDigits,
    }).format(number);
  } catch {
    return `${code} ${formatInput(number, locale)}`;
  }
}

/** A rate without a currency symbol; six significant digits is enough to compare. */
export function formatRate(value, locale = 'en') {
  const number = Number(value);
  if (!Number.isFinite(number)) return '—';
  try {
    return new Intl.NumberFormat(locale || 'en', { maximumSignificantDigits: 6 }).format(number);
  } catch {
    return String(number);
  }
}

/** `percent` is already multiplied by 100 (1.2 means 1.2%). */
export function formatPercent(percent, locale = 'en') {
  const number = Number(percent);
  if (!Number.isFinite(number)) return '—';
  try {
    return new Intl.NumberFormat(locale || 'en', {
      style: 'percent',
      maximumFractionDigits: 1,
    }).format(number / 100);
  } catch {
    return `${number > 0 ? '+' : ''}${number.toFixed(1)}%`;
  }
}

function utcDate(value) {
  if (value instanceof Date && Number.isFinite(value.getTime())) return value;
  const text = String(value || '');
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  if (!match) return null;
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  return Number.isFinite(date.getTime()) ? date : null;
}

export function formatDate(value, locale = 'en', options = {}) {
  const date = utcDate(value);
  if (!date) return String(value || '');
  const formatOptions = {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
    ...options,
  };
  if (Object.prototype.hasOwnProperty.call(options, 'year') && options.year === undefined) delete formatOptions.year;
  if (Object.prototype.hasOwnProperty.call(options, 'day') && options.day === undefined) delete formatOptions.day;
  try {
    return new Intl.DateTimeFormat(locale || 'en', formatOptions).format(date);
  } catch {
    return String(value || '');
  }
}

export function formatShortDate(value, locale = 'en') {
  return formatDate(value, locale, { year: undefined, month: 'short', day: 'numeric' });
}

export function formatMonthYear(value, locale = 'en') {
  return formatDate(value, locale, { day: undefined, month: 'short', year: 'numeric' });
}

function localISO(value) {
  const date = new Date(value);
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function todayISO(now = new Date()) {
  return localISO(now);
}

/** Start date for a chart range on the reader's calendar. */
export function rangeStart(rangeId, now = new Date()) {
  const range = RANGES.find((item) => item.id === rangeId) || RANGES[1];
  const today = new Date(now);
  return localISO(new Date(today.getFullYear(), today.getMonth(), today.getDate() - range.days));
}

export function rangeById(id) {
  return RANGES.find((item) => item.id === id) || RANGES[1];
}

/** Coarse relative time; the app turns the unit into a localized string. */
export function relativeTimeParts(now, then) {
  const diff = Math.max(0, Number(now) - Number(then));
  if (!Number.isFinite(diff) || diff < 60000) return { value: 0, unit: 'second' };
  if (diff < 3600000) return { value: Math.floor(diff / 60000), unit: 'minute' };
  if (diff < 86400000) return { value: Math.floor(diff / 3600000), unit: 'hour' };
  return { value: Math.floor(diff / 86400000), unit: 'day' };
}

export function isFresh(fetchedAt, maxAge, now = Date.now()) {
  return Number.isFinite(fetchedAt) && fetchedAt <= now && now - fetchedAt < maxAge;
}

/** Default board for a device: its own currency plus the big reference ones. */
export function defaultCodes({ currency = '', region = '', available = [] } = {}) {
  const codes = new Set(available);
  const has = (code) => codes.size === 0 || codes.has(code);
  const local = /^[A-Z]{3}$/.test(currency) ? currency : REGION_CURRENCY[region] || '';
  const ordered = [];
  if (local && has(local)) ordered.push(local);
  for (const code of ['USD', 'EUR', 'JPY', 'GBP', 'CNY']) {
    if (has(code) && !ordered.includes(code)) ordered.push(code);
  }
  if (!ordered.length) return ['USD', 'EUR', 'JPY', 'GBP'];
  return ordered.slice(0, 4);
}

/** A chart line and area in a 640×220 viewBox, with useful min/max metadata. */
export function chartGeometry(points, { width = 640, height = 220, padding = 18 } = {}) {
  const list = (Array.isArray(points) ? points : [])
    .filter((point) => point && /^\d{4}-\d{2}-\d{2}$/.test(point.date) && Number.isFinite(Number(point.rate)))
    .map((point) => ({ date: point.date, rate: Number(point.rate) }))
    .sort((a, b) => a.date.localeCompare(b.date));
  if (!list.length) {
    return { path: '', areaPath: '', min: 0, max: 0, first: null, last: null, change: null, points: [], width, height };
  }
  const rates = list.map((point) => point.rate);
  let min = Math.min(...rates);
  let max = Math.max(...rates);
  if (min === max) {
    const pad = Math.max(Math.abs(min) * 0.01, 0.000001);
    min -= pad;
    max += pad;
  }
  const left = padding;
  const right = width - padding;
  const top = padding;
  const bottom = height - padding;
  const count = list.length;
  const xs = list.map((_, index) => (count === 1 ? width / 2 : left + (index / (count - 1)) * (right - left)));
  const ys = list.map((point) => top + (1 - (point.rate - min) / (max - min)) * (bottom - top));
  const path = list.map((point, index) => `${index === 0 ? 'M' : 'L'}${xs[index].toFixed(2)} ${ys[index].toFixed(2)}`).join(' ');
  const areaPath =
    count > 1
      ? `M${xs[0].toFixed(2)} ${bottom} L${list.map((point, index) => `${xs[index].toFixed(2)} ${ys[index].toFixed(2)}`).join(' L')} L${xs[count - 1].toFixed(2)} ${bottom} Z`
      : '';
  const first = list[0];
  const last = list[count - 1];
  const change = first.rate === 0 ? null : (last.rate - first.rate) / first.rate;
  return {
    path,
    areaPath,
    min,
    max,
    first,
    last,
    change,
    points: list.map((point, index) => ({ ...point, x: xs[index], y: ys[index] })),
    width,
    height,
  };
}

export function searchCurrencies(list, query, locale = 'en', favorites = []) {
  const needle = String(query || '').trim().toLowerCase();
  const favoriteSet = new Set(favorites);
  return (Array.isArray(list) ? list : [])
    .map((currency) => {
      const name = currencyName(currency.code, currency.name, locale);
      const haystack = `${currency.code} ${currency.name} ${name} ${currency.symbol || ''}`.toLowerCase();
      if (needle && !haystack.includes(needle)) return null;
      const score = currency.code.toLowerCase() === needle ? 0 : favoriteSet.has(currency.code) ? 1 : 2;
      return { ...currency, name, flag: flagFor(currency.code), score };
    })
    .filter(Boolean)
    .sort((a, b) => a.score - b.score || a.code.localeCompare(b.code));
}

export function moveCode(codes, code, delta) {
  const list = [...codes];
  const index = list.indexOf(code);
  const next = index + delta;
  if (index < 0 || next < 0 || next >= list.length) return list;
  [list[index], list[next]] = [list[next], list[index]];
  return list;
}

/** Replaces one currency; returns null when the replacement is already used. */
export function replaceCode(codes, oldCode, newCode) {
  if (oldCode === newCode) return [...codes];
  const index = codes.indexOf(oldCode);
  if (index < 0) return [...codes];
  if (codes.includes(newCode)) return null;
  const next = [...codes];
  next[index] = newCode;
  return next;
}

export function toggleFavorite(favorites, code) {
  return favorites.includes(code) ? favorites.filter((item) => item !== code) : [...favorites, code];
}
