/**
 * Pure market logic for Coin Board: supported assets, Kraken and Frankfurter
 * normalisation, cross-rate conversion, formatting and small list helpers.
 * No DOM and no network here, so Jest can exercise all of it.
 */

export const MAX_COINS = 12;

/**
 * Supported coins. `pair` is what Kraken accepts in the Ticker query; `key`
 * is the canonical pair name Kraken returns in `result`. Both were checked
 * against the live public Ticker endpoint.
 */
export const COINS = [
  { symbol: 'BTC', name: 'Bitcoin', ko: '비트코인', pair: 'XBTUSD', key: 'XXBTZUSD', glyph: '₿', color: '#F7931A' },
  { symbol: 'ETH', name: 'Ethereum', ko: '이더리움', pair: 'ETHUSD', key: 'XETHZUSD', glyph: 'Ξ', color: '#627EEA' },
  { symbol: 'XRP', name: 'XRP', ko: '엑스알피', pair: 'XRPUSD', key: 'XXRPZUSD', glyph: 'X', color: '#3B82F6' },
  { symbol: 'SOL', name: 'Solana', ko: '솔라나', pair: 'SOLUSD', key: 'SOLUSD', glyph: 'S', color: '#14B8A6' },
  { symbol: 'DOGE', name: 'Dogecoin', ko: '도지코인', pair: 'XDGUSD', key: 'XDGUSD', glyph: 'Ð', color: '#C2A633' },
  { symbol: 'ADA', name: 'Cardano', ko: '카르다노', pair: 'ADAUSD', key: 'ADAUSD', glyph: 'A', color: '#2563EB' },
  { symbol: 'LINK', name: 'Chainlink', ko: '체인링크', pair: 'LINKUSD', key: 'LINKUSD', glyph: 'L', color: '#2A5ADA' },
  { symbol: 'LTC', name: 'Litecoin', ko: '라이트코인', pair: 'LTCUSD', key: 'XLTCZUSD', glyph: 'Ł', color: '#64748B' },
  { symbol: 'BCH', name: 'Bitcoin Cash', ko: '비트코인 캐시', pair: 'BCHUSD', key: 'BCHUSD', glyph: 'B', color: '#8DC351' },
  { symbol: 'XLM', name: 'Stellar', ko: '스텔라', pair: 'XLMUSD', key: 'XXLMZUSD', glyph: 'S', color: '#0F766E' },
  { symbol: 'AVAX', name: 'Avalanche', ko: '아발란체', pair: 'AVAXUSD', key: 'AVAXUSD', glyph: 'A', color: '#E84142' },
  { symbol: 'DOT', name: 'Polkadot', ko: '폴카닷', pair: 'DOTUSD', key: 'DOTUSD', glyph: 'D', color: '#E6007A' },
  { symbol: 'ATOM', name: 'Cosmos', ko: '코스모스', pair: 'ATOMUSD', key: 'ATOMUSD', glyph: 'C', color: '#475569' },
  { symbol: 'UNI', name: 'Uniswap', ko: '유니스왑', pair: 'UNIUSD', key: 'UNIUSD', glyph: 'U', color: '#FF007A' },
];

export const COIN_BY_SYMBOL = Object.fromEntries(COINS.map((coin) => [coin.symbol, coin]));
export const CRYPTO_PAIRS = Object.fromEntries(COINS.map((coin) => [coin.symbol, coin.pair]));

const KEY_TO_SYMBOL = Object.fromEntries(COINS.map((coin) => [coin.key, coin.symbol]));
const COIN_ORDER = new Map(COINS.map((coin, index) => [coin.symbol, index]));

export const DEFAULT_COINS = ['BTC', 'ETH', 'XRP', 'SOL', 'DOGE', 'ADA', 'LINK', 'LTC'];

/** Fiat currencies offered in the quote selector and the picker, in display order. */
export const COMMON_FIATS = [
  'USD', 'EUR', 'KRW', 'JPY', 'GBP', 'CNY', 'CAD', 'AUD', 'CHF', 'INR',
  'HKD', 'SGD', 'TWD', 'THB', 'VND', 'BRL', 'MXN', 'SEK', 'NOK', 'PLN',
  'TRY', 'ZAR', 'AED', 'IDR', 'MYR', 'PHP', 'NZD', 'DKK', 'CZK', 'HUF',
  'ILS', 'SAR',
];

export const BOARD_QUOTES = COMMON_FIATS;

const REGION_QUOTE = {
  US: 'USD', KR: 'KRW', JP: 'JPY', GB: 'GBP', CA: 'CAD', AU: 'AUD', NZ: 'NZD',
  CH: 'CHF', IN: 'INR', CN: 'CNY', HK: 'HKD', SG: 'SGD', TW: 'TWD', TH: 'THB',
  VN: 'VND', ID: 'IDR', MY: 'MYR', PH: 'PHP', BR: 'BRL', MX: 'MXN', ZA: 'ZAR',
  TR: 'TRY', SE: 'SEK', NO: 'NOK', DK: 'DKK', PL: 'PLN', CZ: 'CZK', HU: 'HUF',
  IL: 'ILS', AE: 'AED', SA: 'SAR',
  // Euro area
  AT: 'EUR', BE: 'EUR', CY: 'EUR', DE: 'EUR', EE: 'EUR', ES: 'EUR', FI: 'EUR',
  FR: 'EUR', GR: 'EUR', HR: 'EUR', IE: 'EUR', IT: 'EUR', LT: 'EUR', LU: 'EUR',
  LV: 'EUR', MT: 'EUR', NL: 'EUR', PT: 'EUR', SI: 'EUR', SK: 'EUR',
};

export function isCoin(code) {
  return typeof code === 'string' && Object.prototype.hasOwnProperty.call(COIN_BY_SYMBOL, code);
}

export function coinName(symbol, locale = 'en') {
  const coin = COIN_BY_SYMBOL[symbol];
  if (!coin) return symbol;
  return String(locale || 'en').toLowerCase().startsWith('ko') ? coin.ko : coin.name;
}

/** The quote currency a new device should start with. */
export function defaultQuote({ currency = '', region = '' } = {}) {
  if (typeof currency === 'string' && BOARD_QUOTES.includes(currency)) return currency;
  const local = REGION_QUOTE[String(region || '').toUpperCase()];
  return local && BOARD_QUOTES.includes(local) ? local : 'USD';
}

/** Keeps a saved coin list valid; an empty or unknown list falls back to the defaults. */
export function sanitizeCoinList(value, { fallback = DEFAULT_COINS } = {}) {
  if (!Array.isArray(value)) return [...fallback];
  const seen = new Set();
  const list = [];
  for (const symbol of value) {
    if (typeof symbol === 'string' && isCoin(symbol) && !seen.has(symbol)) {
      seen.add(symbol);
      list.push(symbol);
    }
  }
  list.sort((a, b) => COIN_ORDER.get(a) - COIN_ORDER.get(b));
  if (!list.length) return [...fallback];
  return list.slice(0, MAX_COINS);
}

/** Toggles a coin on the board, keeping at least one and at most MAX_COINS. */
export function toggleCoin(list, symbol) {
  if (!isCoin(symbol)) return sanitizeCoinList(list);
  const current = sanitizeCoinList(list);
  if (current.includes(symbol)) {
    if (current.length <= 1) return current;
    return current.filter((item) => item !== symbol);
  }
  if (current.length >= MAX_COINS) return current;
  return sanitizeCoinList([...current, symbol]);
}

/** Coins in canonical order that have a price in the given map. */
export function visibleCoins(list, prices) {
  return sanitizeCoinList(list).filter((symbol) => prices && prices[symbol] && Number.isFinite(prices[symbol].usd));
}

function num(value) {
  const number = typeof value === 'string' ? Number(value) : value;
  return typeof number === 'number' && Number.isFinite(number) ? number : NaN;
}

/**
 * Normalises a Kraken `/0/public/Ticker` response into a map keyed by our
 * coin symbols. Bad rows are dropped; high/low are clamped around the last
 * price so the range marker never sits outside its track.
 */
export function normalizeKrakenTickers(json) {
  const out = {};
  if (!json || typeof json !== 'object' || !json.result || typeof json.result !== 'object') return out;
  const found = new Map();
  for (const [key, ticker] of Object.entries(json.result)) {
    const symbol = KEY_TO_SYMBOL[key];
    if (!symbol || !ticker || typeof ticker !== 'object') continue;
    const last = num(Array.isArray(ticker.c) ? ticker.c[0] : NaN);
    const open = num(ticker.o);
    if (!(last > 0) || !(open > 0)) continue;
    const rawHigh = num(Array.isArray(ticker.h) ? ticker.h[1] ?? ticker.h[0] : NaN);
    const rawLow = num(Array.isArray(ticker.l) ? ticker.l[1] ?? ticker.l[0] : NaN);
    const volume = num(Array.isArray(ticker.v) ? ticker.v[1] ?? ticker.v[0] : NaN);
    const vwap = num(Array.isArray(ticker.p) ? ticker.p[1] ?? ticker.p[0] : NaN);
    const high24h = Number.isFinite(rawHigh) && rawHigh > 0 ? Math.max(rawHigh, last) : last;
    const low24h = Number.isFinite(rawLow) && rawLow > 0 ? Math.min(rawLow, last) : last;
    found.set(symbol, {
      symbol,
      usd: last,
      open24h: open,
      high24h,
      low24h,
      vwap24h: Number.isFinite(vwap) && vwap > 0 ? vwap : last,
      volume24h: Number.isFinite(volume) && volume >= 0 ? volume : 0,
      change24h: ((last - open) / open) * 100,
    });
  }
  for (const coin of COINS) {
    if (found.has(coin.symbol)) out[coin.symbol] = found.get(coin.symbol);
  }
  return out;
}

/** Frankfurter v2 `/currencies` → fiat currencies only, de-duplicated and sorted. */
export function normalizeFiatCurrencies(json) {
  if (!Array.isArray(json)) return [];
  const map = new Map();
  for (const item of json) {
    if (!item || typeof item !== 'object' || item.type !== 'currency') continue;
    const code = String(item.iso_code || item.code || '').toUpperCase();
    if (!/^[A-Z]{3}$/.test(code)) continue;
    const name = typeof item.name === 'string' && item.name.trim() ? item.name.trim() : code;
    if (!map.has(code)) map.set(code, { code, name });
  }
  return [...map.values()].sort((a, b) => a.code.localeCompare(b.code));
}

/** Frankfurter v2 `/rates?base=USD` rows → latest rate per quote in USD base. */
export function normalizeFiatRates(json) {
  if (!Array.isArray(json)) return null;
  const latest = new Map();
  let date = '';
  for (const row of json) {
    if (!row || typeof row !== 'object') continue;
    const base = String(row.base || 'USD').toUpperCase();
    if (base !== 'USD') continue;
    const quote = String(row.quote || '').toUpperCase();
    const rate = num(row.rate);
    if (!/^[A-Z]{3}$/.test(quote) || !(rate > 0)) continue;
    const rowDate = typeof row.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(row.date) ? row.date : '';
    if (!rowDate) continue;
    const previous = latest.get(quote);
    if (!previous || rowDate >= previous.date) latest.set(quote, { rate, date: rowDate });
    if (rowDate > date) date = rowDate;
  }
  if (!latest.size) return null;
  const rates = { USD: 1 };
  for (const [quote, entry] of [...latest.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    rates[quote] = entry.rate;
  }
  return { date, rates };
}

/** Coins in `COINS` order that have a valid cached price row. */
function sanitizePriceRow(symbol, row) {
  if (!row || typeof row !== 'object') return null;
  const usd = num(row.usd);
  if (!(usd > 0)) return null;
  const open24h = num(row.open24h) > 0 ? num(row.open24h) : usd;
  const rawHigh = num(row.high24h);
  const rawLow = num(row.low24h);
  const high24h = Number.isFinite(rawHigh) && rawHigh > 0 ? Math.max(rawHigh, usd) : usd;
  const low24h = Number.isFinite(rawLow) && rawLow > 0 ? Math.min(rawLow, usd) : usd;
  const volume24h = num(row.volume24h);
  const change24h = num(row.change24h);
  return {
    symbol,
    usd,
    open24h,
    high24h,
    low24h,
    vwap24h: num(row.vwap24h) > 0 ? num(row.vwap24h) : usd,
    volume24h: Number.isFinite(volume24h) && volume24h >= 0 ? volume24h : 0,
    change24h: Number.isFinite(change24h) ? change24h : ((usd - open24h) / open24h) * 100,
  };
}

export function sanitizeCachedPrices(saved) {
  if (!saved || typeof saved !== 'object' || !saved.prices || typeof saved.prices !== 'object') return null;
  const prices = {};
  for (const coin of COINS) {
    const row = sanitizePriceRow(coin.symbol, saved.prices[coin.symbol]);
    if (row) prices[coin.symbol] = row;
  }
  if (!Object.keys(prices).length) return null;
  return {
    prices,
    fetchedAt: Number(saved.fetchedAt) || 0,
    source: saved.source === 'sobabear' ? 'sobabear' : 'kraken',
  };
}

export function sanitizeCachedFiat(saved) {
  if (!saved || typeof saved !== 'object') return null;
  const currencies = normalizeFiatCurrencies(
    Array.isArray(saved.currencies)
      ? saved.currencies.map((item) => ({ iso_code: item && item.code, name: item && item.name, type: 'currency' }))
      : [],
  );
  const rates = { USD: 1 };
  const source = saved.rates && typeof saved.rates === 'object' ? saved.rates : {};
  for (const [code, value] of Object.entries(source)) {
    const rate = num(value);
    if (/^[A-Z]{3}$/.test(code) && rate > 0) rates[code] = rate;
  }
  const hasOthers = Object.keys(rates).some((code) => code !== 'USD');
  if (!currencies.length || (!hasOthers && !saved.fetchedAt)) return null;
  return {
    currencies,
    rates,
    date: typeof saved.date === 'string' ? saved.date : '',
    fetchedAt: Number(saved.fetchedAt) || 0,
    source: saved.source === 'sobabear' ? 'sobabear' : 'frankfurter',
  };
}

export function sanitizeConverter(saved) {
  const fallback = { from: 'BTC', to: 'USD', amount: '1' };
  if (!saved || typeof saved !== 'object') return fallback;
  const code = (value) => (typeof value === 'string' && /^[A-Z]{3}$/.test(value) ? value : '');
  let from = code(saved.from) || fallback.from;
  let to = code(saved.to) || fallback.to;
  if (from === to) to = from === 'USD' ? 'EUR' : 'USD';
  const amount = typeof saved.amount === 'string' && saved.amount.trim() ? saved.amount.trim().slice(0, 40) : fallback.amount;
  return { from, to, amount };
}

export function isFiatAsset(code, fiatRates) {
  if (typeof code !== 'string' || !/^[A-Z]{3}$/.test(code) || isCoin(code)) return false;
  if (code === 'USD') return true;
  const rate = fiatRates && fiatRates[code];
  return Number.isFinite(rate) && rate > 0;
}

/** USD value of one unit of `asset`; NaN when its price is not available. */
export function priceInUsd(asset, prices, fiatRates) {
  if (isCoin(asset)) {
    const row = prices && prices[asset];
    return row && Number.isFinite(row.usd) && row.usd > 0 ? row.usd : NaN;
  }
  if (asset === 'USD') return 1;
  const rate = fiatRates && fiatRates[asset];
  return Number.isFinite(rate) && rate > 0 ? 1 / rate : NaN;
}

/** How many units of `to` one unit of `from` is worth. */
export function rateBetween(from, to, prices, fiatRates) {
  const fromUsd = priceInUsd(from, prices, fiatRates);
  const toUsd = priceInUsd(to, prices, fiatRates);
  if (!(fromUsd > 0) || !(toUsd > 0)) return NaN;
  return fromUsd / toUsd;
}

export function convertAmount(amount, from, to, prices, fiatRates) {
  if (!Number.isFinite(amount) || amount < 0) return NaN;
  const rate = rateBetween(from, to, prices, fiatRates);
  return Number.isFinite(rate) ? amount * rate : NaN;
}

/** Quote selector options: common fiat currencies that have a rate (USD always). */
export function boardQuoteOptions(fiatRates) {
  return COMMON_FIATS.filter((code) => code === 'USD' || (fiatRates && Number.isFinite(fiatRates[code]) && fiatRates[code] > 0));
}

/** Fiat picker options, common currencies first and the rest alphabetically. */
export function fiatOptions(currencies, fiatRates) {
  const byCode = new Map((currencies || []).map((item) => [item.code, item]));
  const ordered = [];
  const seen = new Set();
  for (const code of COMMON_FIATS) {
    const available = byCode.get(code);
    if ((code === 'USD' || (fiatRates && Number.isFinite(fiatRates[code]) && fiatRates[code] > 0)) && !seen.has(code)) {
      seen.add(code);
      ordered.push({ code, name: (available && available.name) || code });
    }
  }
  const rest = [...byCode.values()]
    .filter((item) => !seen.has(item.code) && Number.isFinite(fiatRates && fiatRates[item.code] ? fiatRates[item.code] : NaN) && fiatRates[item.code] > 0)
    .sort((a, b) => a.code.localeCompare(b.code));
  for (const item of rest) ordered.push({ code: item.code, name: item.name || item.code });
  return ordered;
}

export function assetName(code, locale = 'en', fiatCurrencies = []) {
  if (isCoin(code)) return coinName(code, locale);
  try {
    const names = new Intl.DisplayNames([String(locale || 'en')], { type: 'currency' });
    const name = names.of(code);
    if (name && name !== code) return name;
  } catch {
    // Older ICU builds can throw for unknown codes; the fallback list is enough.
  }
  const found = (fiatCurrencies || []).find((item) => item.code === code);
  return (found && found.name) || code;
}

// MARK: - Formatting

function formatToParts(locale, value) {
  try {
    return new Intl.NumberFormat(locale || 'en', { maximumFractionDigits: 8 }).formatToParts(value);
  } catch {
    return null;
  }
}

function decimalSeparator(locale) {
  const parts = formatToParts(locale, 1.1);
  const part = parts && parts.find((item) => item.type === 'decimal');
  return (part && part.value) || '.';
}

function groupSeparators(locale) {
  const parts = formatToParts(locale, 1234567.8);
  if (!parts) return [','];
  return parts.filter((item) => item.type === 'group').map((item) => item.value);
}

/** Parses a user-typed amount using the device locale's separators. */
export function parseAmount(text, locale = 'en') {
  if (typeof text !== 'string') return null;
  let value = text.trim().replace(/\u2212/g, '-');
  if (!value) return null;
  const decimal = decimalSeparator(locale);
  for (const group of groupSeparators(locale)) {
    if (group) value = value.split(group).join('');
  }
  if (decimal !== '.') value = value.split(decimal).join('.');
  value = value
    .replace(/[\u0660-\u0669]/g, (digit) => String(digit.charCodeAt(0) - 0x0660))
    .replace(/[\u06f0-\u06f9]/g, (digit) => String(digit.charCodeAt(0) - 0x06f0));
  value = value.replace(/[^0-9.-]/g, '');
  if (!/^-?(?:\d+\.?\d*|\.\d+)$/.test(value)) return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

export function currencyDigits(code, locale = 'en') {
  try {
    return new Intl.NumberFormat(locale || 'en', { style: 'currency', currency: code }).resolvedOptions().maximumFractionDigits;
  } catch {
    return 2;
  }
}

/**
 * Fiat formatting. Modes: `money` (conversion result, small values keep up to
 * six decimals), `price` (market row, sub-unit prices keep four decimals) and
 * `compact` (volumes).
 */
export function formatFiat(value, code, locale = 'en', mode = 'money') {
  const number = Number(value);
  if (!Number.isFinite(number)) return '—';
  try {
    if (mode === 'compact') {
      return new Intl.NumberFormat(locale || 'en', {
        style: 'currency',
        currency: code,
        currencyDisplay: 'narrowSymbol',
        notation: 'compact',
        maximumFractionDigits: 1,
      }).format(number);
    }
    const digits = currencyDigits(code, locale);
    let min = digits;
    let max = digits;
    if (mode === 'price' && number !== 0 && Math.abs(number) < 1) {
      min = Math.min(digits, 2);
      max = Math.max(digits, 4);
    }
    if (mode === 'money' && number !== 0 && Math.abs(number) < 0.01) {
      min = Math.min(digits, 2);
      max = Math.max(digits, 6);
    }
    return new Intl.NumberFormat(locale || 'en', {
      style: 'currency',
      currency: code,
      currencyDisplay: 'narrowSymbol',
      minimumFractionDigits: Math.min(min, max),
      maximumFractionDigits: max,
    }).format(number);
  } catch {
    return `${code} ${formatCryptoAmount(number, locale)}`;
  }
}

/** A coin amount without a symbol: up to six decimals, eight for sub-unit amounts. */
export function formatCryptoAmount(value, locale = 'en') {
  const number = Number(value);
  if (!Number.isFinite(number)) return '—';
  if (number === 0) return '0';
  const abs = Math.abs(number);
  if (abs < 1e-6) return number.toExponential(4).replace('e+', 'e');
  try {
    return new Intl.NumberFormat(locale || 'en', { maximumFractionDigits: abs >= 1 ? 6 : 8 }).format(number);
  } catch {
    return String(number);
  }
}

/** Formats an amount with its asset: `$43,983.92` for fiat, `0.25 BTC` for coins. */
export function formatAssetAmount(value, asset, locale = 'en', mode = 'money') {
  if (isCoin(asset)) return `${formatCryptoAmount(value, locale)} ${asset}`;
  return formatFiat(value, asset, locale, mode);
}

/** `percent` is already multiplied by 100 (1.2 means +1.20%). */
export function formatPercent(percent) {
  const number = Number(percent);
  if (!Number.isFinite(number)) return '—';
  const sign = number > 0 ? '+' : number < 0 ? '−' : '';
  return `${sign}${Math.abs(number).toFixed(2)}%`;
}

export function changeClass(percent) {
  const number = Number(percent);
  if (!Number.isFinite(number) || number === 0) return 'flat';
  return number > 0 ? 'up' : 'down';
}

/** Position of `value` inside a low..high range, clamped to 0..1. */
export function rangePosition(low, high, value) {
  const lo = Number(low);
  const hi = Number(high);
  const v = Number(value);
  if (!Number.isFinite(lo) || !Number.isFinite(hi) || !Number.isFinite(v) || hi <= lo) return 0.5;
  return Math.min(1, Math.max(0, (v - lo) / (hi - lo)));
}

export function ageParts(now, then) {
  const diff = Math.max(0, Number(now) - Number(then));
  if (!Number.isFinite(diff) || !then || diff < 60000) return { value: 0, unit: 'now' };
  if (diff < 3600000) return { value: Math.floor(diff / 60000), unit: 'minute' };
  if (diff < 86400000) return { value: Math.floor(diff / 3600000), unit: 'hour' };
  return { value: Math.floor(diff / 86400000), unit: 'day' };
}

export function isFresh(fetchedAt, maxAge, now = Date.now()) {
  return Number.isFinite(fetchedAt) && fetchedAt <= now && now - fetchedAt < maxAge;
}
