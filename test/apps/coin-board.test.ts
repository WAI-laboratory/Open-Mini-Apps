import {
  COINS,
  COMMON_FIATS,
  CRYPTO_PAIRS,
  DEFAULT_COINS,
  MAX_COINS,
  ageParts,
  assetName,
  boardQuoteOptions,
  changeClass,
  coinName,
  convertAmount,
  currencyDigits,
  defaultQuote,
  fiatOptions,
  formatAssetAmount,
  formatCryptoAmount,
  formatFiat,
  formatPercent,
  isCoin,
  isFresh,
  isFiatAsset,
  normalizeFiatCurrencies,
  normalizeFiatRates,
  normalizeKrakenTickers,
  parseAmount,
  priceInUsd,
  rangePosition,
  rateBetween,
  sanitizeCachedFiat,
  sanitizeCachedPrices,
  sanitizeCoinList,
  sanitizeConverter,
  toggleCoin,
  visibleCoins,
} from '../../apps/coin-board/src/markets.js';
import { buildUrl, createProvider, ProviderError } from '../../apps/coin-board/src/provider.js';

const close = (a: number, b: number, digits = 8) => expect(a).toBeCloseTo(b, digits);

const KRAKEN_SAMPLE = {
  error: [],
  result: {
    XXBTZUSD: {
      a: ['44001.00', '1', '1.000'],
      b: ['44000.00', '1', '1.000'],
      c: ['44000.00', '0.0123'],
      v: ['100', '250.5'],
      p: ['43000', '43500'],
      t: [10, 20],
      l: ['42000', '41500'],
      h: ['44200', '44800'],
      o: '43000.0',
    },
    XETHZUSD: {
      a: ['2201', '1', '1'],
      b: ['2200', '1', '1'],
      c: ['2200.5', '2'],
      v: ['500', '1000'],
      p: ['2100', '2150'],
      t: [5, 8],
      l: ['2050', '2000'],
      h: ['2250', '2300'],
      o: '2150.0',
    },
    XDGUSD: {
      a: ['0.121', '1', '1'],
      b: ['0.12', '1', '1'],
      c: ['0.12', '100'],
      v: ['1000', '5000'],
      p: ['0.11', '0.115'],
      t: [1, 2],
      l: ['0.10', '0.10'],
      h: ['0.13', '0.13'],
      o: '0.125',
    },
    SOLUSD: { c: ['0'], o: '1', l: ['1', '1'], h: ['1', '1'], v: ['1', '1'], p: ['1', '1'] },
    BADUSD: { c: ['99'], o: '50', l: ['1', '1'], h: ['100', '100'], v: ['1', '1'], p: ['1', '1'] },
  },
};

const FIAT_CURRENCIES = [
  { iso_code: 'USD', name: 'United States Dollar', type: 'currency' },
  { iso_code: 'EUR', name: 'Euro', type: 'currency' },
  { iso_code: 'KRW', name: 'South Korean Won', type: 'currency' },
  { iso_code: 'BTC', name: 'Bitcoin', type: 'crypto' },
  { iso_code: 'XAU', name: 'Gold', type: 'metal' },
  { iso_code: 'EUR', name: 'Euro duplicate', type: 'currency' },
];

const FIAT_RATES = [
  { date: '2026-12-15', base: 'USD', quote: 'EUR', rate: 0.9 },
  { date: '2026-12-16', base: 'USD', quote: 'EUR', rate: 0.93 },
  { date: '2026-12-16', base: 'USD', quote: 'KRW', rate: 1300 },
  { date: '2026-12-16', base: 'USD', quote: 'JPY', rate: 150 },
  { date: 'not-a-date', base: 'USD', quote: 'GBP', rate: 0.8 },
  { date: '2026-12-16', base: 'USD', quote: 'EUR', rate: 0.94 },
];

const prices = normalizeKrakenTickers(KRAKEN_SAMPLE);
const fiat = normalizeFiatRates(FIAT_RATES)!;

describe('Coin Board logic', () => {
  test('maps every supported coin to one Kraken pair', () => {
    expect(COINS).toHaveLength(14);
    expect(new Set(COINS.map((coin) => coin.symbol)).size).toBe(COINS.length);
    expect(Object.keys(CRYPTO_PAIRS)).toHaveLength(COINS.length);
    expect(CRYPTO_PAIRS.BTC).toBe('XBTUSD');
    expect(CRYPTO_PAIRS.DOGE).toBe('XDGUSD');
    expect(DEFAULT_COINS).toHaveLength(8);
    expect(DEFAULT_COINS.every(isCoin)).toBe(true);
  });

  test('normalises Kraken tickers into a coin map', () => {
    expect(Object.keys(prices)).toEqual(['BTC', 'ETH', 'DOGE']);
    expect(prices.BTC.usd).toBe(44000);
    expect(prices.BTC.open24h).toBe(43000);
    expect(prices.BTC.high24h).toBe(44800);
    expect(prices.BTC.low24h).toBe(41500);
    expect(prices.BTC.volume24h).toBe(250.5);
    expect(prices.BTC.vwap24h).toBe(43500);
    close(prices.BTC.change24h, ((44000 - 43000) / 43000) * 100);
    expect(prices.DOGE.change24h).toBeCloseTo(-4, 6);
    expect(normalizeKrakenTickers(null)).toEqual({});
    expect(normalizeKrakenTickers({ result: {} })).toEqual({});
  });

  test('clamps high and low around the last price when a ticker is odd', () => {
    const odd = normalizeKrakenTickers({
      result: {
        XXBTZUSD: { c: ['120'], o: '100', h: ['110'], l: ['130'], v: ['1'], p: ['100'] },
      },
    });
    expect(odd.BTC.high24h).toBe(120);
    expect(odd.BTC.low24h).toBe(120);
  });

  test('normalises Frankfurter currencies and USD-based rates', () => {
    expect(normalizeFiatCurrencies(FIAT_CURRENCIES)).toEqual([
      { code: 'EUR', name: 'Euro' },
      { code: 'KRW', name: 'South Korean Won' },
      { code: 'USD', name: 'United States Dollar' },
    ]);
    expect(normalizeFiatCurrencies(null)).toEqual([]);
    expect(fiat).toEqual({
      date: '2026-12-16',
      rates: { USD: 1, EUR: 0.94, JPY: 150, KRW: 1300 },
    });
    expect(normalizeFiatRates([])).toBeNull();
    expect(normalizeFiatRates([{ base: 'EUR', quote: 'USD', rate: 1.2 }])).toBeNull();
  });

  test('selects a sensible default quote currency', () => {
    expect(defaultQuote({ currency: 'KRW', region: 'US' })).toBe('KRW');
    expect(defaultQuote({ region: 'KR' })).toBe('KRW');
    expect(defaultQuote({ region: 'DE' })).toBe('EUR');
    expect(defaultQuote({ region: 'US' })).toBe('USD');
    expect(defaultQuote({ currency: 'XYZ', region: 'ZZ' })).toBe('USD');
  });

  test('sanitises and toggles the board coin list', () => {
    expect(sanitizeCoinList(null)).toEqual(DEFAULT_COINS);
    expect(sanitizeCoinList([])).toEqual(DEFAULT_COINS);
    expect(sanitizeCoinList(['ETH', 'BTC', 'ETH', 'ZZZ'])).toEqual(['BTC', 'ETH']);
    expect(sanitizeCoinList(undefined, { fallback: ['SOL'] })).toEqual(['SOL']);
    expect(toggleCoin(['BTC', 'ETH'], 'SOL')).toEqual(['BTC', 'ETH', 'SOL']);
    expect(toggleCoin(['BTC', 'ETH'], 'BTC')).toEqual(['ETH']);
    expect(toggleCoin(['BTC'], 'BTC')).toEqual(['BTC']);
    const maxed = COINS.slice(0, MAX_COINS).map((coin) => coin.symbol);
    expect(MAX_COINS).toBeLessThan(COINS.length);
    expect(toggleCoin(maxed, COINS[MAX_COINS].symbol)).toEqual(maxed);
    expect(visibleCoins(['BTC', 'SOL', 'ETH'], prices)).toEqual(['BTC', 'ETH']);
  });

  test('converts between coins and fiat through USD', () => {
    expect(isCoin('BTC')).toBe(true);
    expect(isCoin('USD')).toBe(false);
    expect(isFiatAsset('KRW', fiat.rates)).toBe(true);
    expect(isFiatAsset('USD', {})).toBe(true);
    expect(isFiatAsset('ZZZ', fiat.rates)).toBe(false);
    expect(isFiatAsset('BTC', fiat.rates)).toBe(false);

    expect(priceInUsd('BTC', prices, fiat.rates)).toBe(44000);
    expect(priceInUsd('USD', prices, fiat.rates)).toBe(1);
    close(priceInUsd('EUR', prices, fiat.rates), 1 / 0.94);
    expect(Number.isNaN(priceInUsd('SOL', prices, fiat.rates))).toBe(true);

    close(rateBetween('BTC', 'KRW', prices, fiat.rates), 44000 * 1300);
    close(convertAmount(0.5, 'BTC', 'KRW', prices, fiat.rates), 0.5 * 44000 * 1300);
    close(convertAmount(130000, 'KRW', 'BTC', prices, fiat.rates), 100 / 44000);
    close(convertAmount(100, 'EUR', 'USD', prices, fiat.rates), 100 / 0.94);
    close(convertAmount(100, 'EUR', 'KRW', prices, fiat.rates), (100 / 0.94) * 1300);
    expect(convertAmount(1, 'SOL', 'USD', prices, fiat.rates)).toBeNaN();
    expect(convertAmount(-1, 'BTC', 'USD', prices, fiat.rates)).toBeNaN();
    expect(convertAmount(1, 'BTC', 'USD', prices, fiat.rates)).toBe(44000);
    expect(rateBetween('BTC', 'BTC', prices, fiat.rates)).toBe(1);
  });

  test('derives quote and picker options from available rates', () => {
    const quotes = boardQuoteOptions(fiat.rates);
    expect(quotes.slice(0, 4)).toEqual(['USD', 'EUR', 'KRW', 'JPY']);
    expect(quotes.every((code) => COMMON_FIATS.includes(code))).toBe(true);
    expect(boardQuoteOptions({ USD: 1 })).toEqual(['USD']);
    const options = fiatOptions(normalizeFiatCurrencies(FIAT_CURRENCIES), fiat.rates);
    expect(options.slice(0, 4).map((item) => item.code)).toEqual(['USD', 'EUR', 'KRW', 'JPY']);
    expect(options.some((item) => item.code === 'GBP')).toBe(false);
  });

  test('formats prices, crypto amounts and percentages', () => {
    expect(currencyDigits('USD', 'en-US')).toBe(2);
    expect(currencyDigits('KRW', 'en-US')).toBe(0);
    expect(currencyDigits('JPY', 'en-US')).toBe(0);
    expect(formatFiat(43983.92, 'USD', 'en-US', 'money')).toBe('$43,983.92');
    expect(formatFiat(0.1234, 'USD', 'en-US', 'price')).toBe('$0.1234');
    expect(formatFiat(0.000746, 'USD', 'en-US', 'money')).toBe('$0.000746');
    expect(formatFiat(26000000, 'KRW', 'en-US', 'money')).toBe('₩26,000,000');
    expect(formatFiat(19500000, 'USD', 'en-US', 'compact')).toBe('$19.5M');
    expect(formatFiat(NaN, 'USD', 'en-US')).toBe('—');
    expect(formatCryptoAmount(0.00002274, 'en-US')).toBe('0.00002274');
    expect(formatCryptoAmount(0.5, 'en-US')).toBe('0.5');
    expect(formatCryptoAmount(0, 'en-US')).toBe('0');
    expect(formatCryptoAmount(NaN, 'en-US')).toBe('—');
    expect(formatAssetAmount(44000, 'USD', 'en-US', 'money')).toBe('$44,000.00');
    expect(formatAssetAmount(0.0025, 'BTC', 'en-US')).toBe('0.0025 BTC');
    expect(formatPercent(1.234)).toBe('+1.23%');
    expect(formatPercent(-0.5)).toBe('−0.50%');
    expect(formatPercent(0)).toBe('0.00%');
    expect(formatPercent(NaN)).toBe('—');
    expect(changeClass(1)).toBe('up');
    expect(changeClass(-1)).toBe('down');
    expect(changeClass(0)).toBe('flat');
    expect(assetName('BTC', 'ko-KR')).toBe('비트코인');
    expect(assetName('BTC', 'en-US')).toBe('Bitcoin');
    expect(coinName('ETH', 'en-US')).toBe('Ethereum');
  });

  test('parses locale amounts and computes range positions', () => {
    expect(parseAmount('1,234.56', 'en-US')).toBe(1234.56);
    expect(parseAmount('1.234,56', 'de-DE')).toBe(1234.56);
    expect(parseAmount('1\u202f234,56', 'fr-FR')).toBe(1234.56);
    expect(parseAmount('0.00002274', 'en-US')).toBe(0.00002274);
    expect(parseAmount('', 'en-US')).toBeNull();
    expect(parseAmount('abc', 'en-US')).toBeNull();
    expect(rangePosition(100, 200, 150)).toBe(0.5);
    expect(rangePosition(100, 200, 50)).toBe(0);
    expect(rangePosition(100, 200, 250)).toBe(1);
    expect(rangePosition(100, 100, 100)).toBe(0.5);
    expect(rangePosition(NaN, 100, 1)).toBe(0.5);
  });

  test('sanitises saved converter and cache values', () => {
    expect(sanitizeConverter(null)).toEqual({ from: 'BTC', to: 'USD', amount: '1' });
    expect(sanitizeConverter({ from: 'ETH', to: 'ETH', amount: ' 2.5 ' })).toEqual({ from: 'ETH', to: 'USD', amount: '2.5' });
    expect(sanitizeConverter({ from: 'usd', to: 'BTC' })).toEqual({ from: 'BTC', to: 'USD', amount: '1' });
    expect(sanitizeConverter({ from: 'USD', to: 'USD', amount: '' })).toEqual({ from: 'USD', to: 'EUR', amount: '1' });

    const cachedPrices = sanitizeCachedPrices({ prices, fetchedAt: 123, source: 'sobabear' });
    expect(cachedPrices!.fetchedAt).toBe(123);
    expect(cachedPrices!.source).toBe('sobabear');
    expect(cachedPrices!.prices.BTC.usd).toBe(44000);
    expect(sanitizeCachedPrices(null)).toBeNull();
    expect(sanitizeCachedPrices({ prices: { BTC: { usd: -1 } } })).toBeNull();

    const currencies = normalizeFiatCurrencies(FIAT_CURRENCIES);
    const cachedFiat = sanitizeCachedFiat({ currencies, rates: fiat.rates, date: fiat.date, fetchedAt: 456, source: 'frankfurter' });
    expect(cachedFiat!.rates.KRW).toBe(1300);
    expect(cachedFiat!.currencies).toHaveLength(3);
    expect(sanitizeCachedFiat(null)).toBeNull();
    expect(sanitizeCachedFiat({ currencies: [] })).toBeNull();
  });

  test('reports age and freshness', () => {
    const now = 1_000_000_000;
    expect(ageParts(now, now - 10_000)).toEqual({ value: 0, unit: 'now' });
    expect(ageParts(now, now - 5 * 60_000)).toEqual({ value: 5, unit: 'minute' });
    expect(ageParts(now, now - 2 * 3600_000)).toEqual({ value: 2, unit: 'hour' });
    expect(ageParts(now, now - 3 * 86400_000)).toEqual({ value: 3, unit: 'day' });
    expect(isFresh(now - 1000, 25_000, now)).toBe(true);
    expect(isFresh(now - 30_000, 25_000, now)).toBe(false);
    expect(isFresh(0, 25_000, now)).toBe(false);
  });
});

function jsonResponse(body: unknown, status = 200) {
  return { ok: status >= 200 && status < 300, status, json: async () => body };
}

describe('Coin Board provider', () => {
  test('builds sorted URLs and handles an empty path', () => {
    expect(buildUrl('https://x.test/api/', '', { b: '2', a: '1', c: '' })).toBe('https://x.test/api?a=1&b=2');
    expect(buildUrl('https://x.test', '/Ticker', { pair: 'XBTUSD,ETHUSD' })).toBe(
      'https://x.test/Ticker?pair=XBTUSD%2CETHUSD',
    );
  });

  test('fetches Kraken directly on the web and normalises tickers', async () => {
    const urls: string[] = [];
    const fetchImpl = jest.fn(async (url: string) => {
      urls.push(url);
      return jsonResponse(KRAKEN_SAMPLE);
    });
    const provider = createProvider({ fetchImpl: fetchImpl as any });
    const result = await provider.prices(['ETH', 'BTC', 'BTC']);
    expect(urls).toEqual(['https://api.kraken.com/0/public/Ticker?pair=XBTUSD%2CETHUSD']);
    expect(result.source).toBe('kraken');
    expect(result.prices.BTC.usd).toBe(44000);
    expect(result.prices.ETH.usd).toBe(2200.5);
  });

  test('prefers the sobabear proxy inside a host', async () => {
    const urls: string[] = [];
    const fetchImpl = jest.fn(async (url: string) => {
      urls.push(url);
      return jsonResponse(KRAKEN_SAMPLE);
    });
    const provider = createProvider({ fetchImpl: fetchImpl as any, inSnapnote: true, platformOrigin: 'https://sobabear.com/' });
    const result = await provider.prices(['BTC']);
    expect(urls).toEqual(['https://sobabear.com/api/mini-apps/v1/crypto/tickers?symbols=BTC']);
    expect(result.source).toBe('sobabear');
  });

  test('falls back to the proxy when Kraken is unreachable or rejects the request', async () => {
    const networkFail = jest.fn(async (url: string) => {
      if (url.includes('api.kraken.com')) throw new TypeError('Failed to fetch');
      if (url.includes('/api/mini-apps/v1/crypto/tickers')) return jsonResponse(KRAKEN_SAMPLE);
      throw new Error(`unexpected ${url}`);
    });
    const fromNetwork = await createProvider({ fetchImpl: networkFail as any }).prices(['BTC']);
    expect(fromNetwork.source).toBe('sobabear');
    expect(fromNetwork.prices.BTC.usd).toBe(44000);

    const krakenError = jest.fn(async (url: string) => {
      if (url.includes('api.kraken.com')) return jsonResponse({ error: ['EQuery:Unknown asset pair'] });
      return jsonResponse(KRAKEN_SAMPLE);
    });
    const fromError = await createProvider({ fetchImpl: krakenError as any }).prices(['BTC']);
    expect(fromError.source).toBe('sobabear');
  });

  test('does not retry another source on rate limits or invalid input', async () => {
    const rateLimited = jest.fn(async () => jsonResponse({ error: 'slow down' }, 429));
    const provider = createProvider({ fetchImpl: rateLimited as any });
    await expect(provider.prices(['BTC'])).rejects.toMatchObject({ code: 'rate_limited' });
    expect(rateLimited).toHaveBeenCalledTimes(1);

    const fetchImpl = jest.fn();
    const empty = createProvider({ fetchImpl: fetchImpl as any });
    await expect(empty.prices(['NOPE'])).rejects.toMatchObject({ code: 'invalid' });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  test('throws the last provider error when both paths fail', async () => {
    const fetchImpl = jest.fn(async (url: string) => {
      if (url.includes('api.kraken.com')) throw new TypeError('Failed to fetch');
      return jsonResponse({ error: 'Not found' }, 404);
    });
    const provider = createProvider({ fetchImpl: fetchImpl as any });
    await expect(provider.prices(['BTC'])).rejects.toMatchObject({ code: 'proxy_unavailable' });
    const error = new ProviderError('network', 'down');
    expect(error.code).toBe('network');
  });

  test('loads and normalises fiat currencies and rates directly on the web', async () => {
    const urls: string[] = [];
    const fetchImpl = jest.fn(async (url: string) => {
      urls.push(url);
      if (url.endsWith('/currencies')) return jsonResponse(FIAT_CURRENCIES);
      if (url.includes('/rates')) return jsonResponse(FIAT_RATES);
      throw new Error(`unexpected ${url}`);
    });
    const result = await createProvider({ fetchImpl: fetchImpl as any }).fiat();
    expect(urls.sort()).toEqual([
      'https://api.frankfurter.dev/v2/currencies',
      'https://api.frankfurter.dev/v2/rates?base=USD',
    ]);
    expect(result.source).toBe('frankfurter');
    expect(result.rates.KRW).toBe(1300);
    expect(result.date).toBe('2026-12-16');
    expect(result.currencies.map((item: any) => item.code)).toEqual(['EUR', 'KRW', 'USD']);
  });

  test('uses the sobabear currency proxy inside a host and falls back on failure', async () => {
    const urls: string[] = [];
    const proxyFirst = jest.fn(async (url: string) => {
      urls.push(url);
      if (url.endsWith('/currencies')) return jsonResponse(FIAT_CURRENCIES);
      return jsonResponse(FIAT_RATES);
    });
    const result = await createProvider({ fetchImpl: proxyFirst as any, inSnapnote: true }).fiat();
    expect(urls.sort()).toEqual([
      'https://sobabear.com/api/mini-apps/v1/currency/currencies',
      'https://sobabear.com/api/mini-apps/v1/currency/rates?base=USD',
    ]);
    expect(result.source).toBe('sobabear');

    const fallback = jest.fn(async (url: string) => {
      if (url.startsWith('https://sobabear.com')) throw new TypeError('Failed to fetch');
      if (url.endsWith('/currencies')) return jsonResponse(FIAT_CURRENCIES);
      return jsonResponse(FIAT_RATES);
    });
    const fromDirect = await createProvider({ fetchImpl: fallback as any, inSnapnote: true }).fiat();
    expect(fromDirect.source).toBe('frankfurter');
    expect(fromDirect.rates.KRW).toBe(1300);
  });
});
