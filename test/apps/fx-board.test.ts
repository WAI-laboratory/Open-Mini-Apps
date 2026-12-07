import {
  RANGES,
  applyFee,
  buildRateTable,
  chartGeometry,
  convert,
  convertedAmounts,
  currencyName,
  defaultCodes,
  flagFor,
  formatDate,
  formatInput,
  formatMoney,
  formatMonthYear,
  formatPercent,
  formatRate,
  formatShortDate,
  isFresh,
  moveCode,
  normalizeCurrencies,
  normalizeRates,
  observationDate,
  parseAmount,
  rangeById,
  rangeStart,
  relativeTimeParts,
  replaceCode,
  searchCurrencies,
  seriesPoints,
  toggleFavorite,
} from '../../apps/fx-board/src/fx.js';
import { buildUrl, createProvider, ProviderError } from '../../apps/fx-board/src/provider.js';

const close = (a: number, b: number, digits = 8) => expect(a).toBeCloseTo(b, digits);

const rows = [
  { date: '2026-12-07', base: 'USD', quote: 'EUR', rate: 0.92 },
  { date: '2026-12-07', base: 'USD', quote: 'KRW', rate: 1300 },
  { date: '2026-12-07', base: 'USD', quote: 'JPY', rate: 150 },
];

describe('FX Board logic', () => {
  test('keeps only fiat currencies and de-duplicates them', () => {
    const list = normalizeCurrencies([
      { iso_code: 'USD', name: 'United States Dollar', symbol: '$', type: 'currency', start_date: '1999-01-04', end_date: '2026-12-07' },
      { iso_code: 'EUR', name: 'Euro', symbol: '€', type: 'currency', start_date: '1999-01-04', end_date: '2026-12-07' },
      { iso_code: 'BTC', name: 'Bitcoin', symbol: '₿', type: 'crypto' },
      { iso_code: 'XAU', name: 'Gold', symbol: 'oz', type: 'metal' },
      { iso_code: 'USD', name: 'United States Dollar', symbol: '$', type: 'currency' },
    ]);
    expect(list.map((item) => item.code)).toEqual(['EUR', 'USD']);
    expect(list[1].name).toBe('United States Dollar');
  });

  test('normalizes rate rows and keeps provider observations', () => {
    const list = normalizeRates([
      { date: '2026-12-07', base: 'usd', quote: 'eur', rate: '0.92', providers: [{ key: 'ECB', date: '2026-12-04', rate: 0.91 }] },
      { date: 'bad', base: 'USD', quote: 'EUR', rate: 1 },
      { date: '2026-12-07', base: 'USD', quote: 'EUR', rate: -1 },
      { date: '2026-12-07', base: 'USD', quote: 'KRW', rate: 1300 },
    ]);
    expect(list).toHaveLength(2);
    expect(list[0]).toMatchObject({ base: 'USD', quote: 'EUR', rate: 0.92 });
    expect(list[0].providers).toEqual([{ key: 'ECB', date: '2026-12-04', rate: 0.91, excluded: false }]);
  });

  test('builds cross rates from one base table', () => {
    const table = buildRateTable(rows, 'USD');
    expect(table.base).toBe('USD');
    expect(table.rates.USD).toBe(1);
    expect(table.rates.EUR).toBe(0.92);
    close(convert(100, 'USD', 'EUR', table), 92);
    close(convert(1300, 'KRW', 'USD', table), 1);
    close(convert(1, 'USD', 'KRW', table), 1300);
    expect(Number.isNaN(convert(1, 'USD', 'GBP', table))).toBe(true);
  });

  test('uses the actual row date when the requested date is missing', () => {
    const table = buildRateTable([{ date: '2024-01-12', base: 'USD', quote: 'EUR', rate: 0.91 }], 'USD', '2024-01-13');
    expect(table.date).toBe('2024-01-12');
  });

  test('reports the mode of provider observation dates', () => {
    const list = normalizeRates([
      {
        date: '2025-12-07',
        base: 'USD',
        quote: 'EUR',
        rate: 0.858,
        providers: [
          { key: 'A', date: '2025-12-05', rate: 0.858 },
          { key: 'B', date: '2025-12-05', rate: 0.858 },
          { key: 'C', date: '2025-12-07', rate: 0.858 },
        ],
      },
    ]);
    expect(observationDate(list, '2025-12-07')).toBe('2025-12-05');
  });

  test('applies fees before conversion', () => {
    expect(applyFee(100, { markup: 2, fixed: 1 })).toBe(103);
    expect(applyFee(100, { markup: 0, fixed: 0 })).toBe(100);
    const table = buildRateTable(rows, 'USD');
    const values = convertedAmounts({ anchor: 'USD', amount: 100, codes: ['USD', 'EUR'], table, fees: { markup: 2, fixed: 1 } });
    expect(values[0]).toMatchObject({ code: 'USD', mid: 100, gross: 103 });
    close(values[1].mid, 92);
    close(values[1].gross, 94.76);
  });

  test('parses amounts with locale separators', () => {
    expect(parseAmount('1,234.56', 'en-US')).toBe(1234.56);
    expect(parseAmount('1.234,56', 'de-DE')).toBe(1234.56);
    expect(parseAmount('1\u202f234,56', 'fr-FR')).toBe(1234.56);
    expect(parseAmount('1,234', 'de-DE')).toBe(1.234);
    expect(parseAmount('', 'en-US')).toBeNull();
    expect(parseAmount('12..3', 'en-US')).toBeNull();
    expect(parseAmount('abc', 'en-US')).toBeNull();
  });

  test('formats inputs, money and dates', () => {
    expect(formatInput(1234.5, 'en-US')).toContain('1,234');
    expect(formatMoney(92.3, 'EUR', 'en-US')).toMatch(/92\.30/);
    expect(formatMoney(0.0007, 'USD', 'en-US')).toMatch(/0\.0007/);
    expect(formatRate(1300, 'en-US')).toContain('1,300');
    expect(formatPercent(1.2, 'en-US')).toBe('1.2%');
    expect(formatPercent(-1.2, 'en-US')).toBe('-1.2%');
    expect(formatDate('2025-12-07', 'en-US')).toContain('2025');
    expect(formatShortDate('2025-12-07', 'en-US')).not.toContain('2025');
    expect(formatMonthYear('2025-12-07', 'en-US')).toContain('2025');
    expect(formatMonthYear('2025-12-07', 'en-US')).not.toContain('2025-12');
  });

  test('charts handle normal, flat and single-point series', () => {
    const geo = chartGeometry([
      { date: '2026-12-01', rate: 1 },
      { date: '2026-12-02', rate: 2 },
      { date: '2026-12-03', rate: 1.5 },
    ]);
    expect(geo.path.startsWith('M')).toBe(true);
    expect(geo.areaPath.startsWith('M')).toBe(true);
    expect(geo.min).toBe(1);
    expect(geo.max).toBe(2);
    expect(geo.change).toBeCloseTo(0.5);
    expect(geo.points).toHaveLength(3);

    const flat = chartGeometry([
      { date: '2026-12-01', rate: 2 },
      { date: '2026-12-02', rate: 2 },
    ]);
    expect(flat.max).toBeGreaterThan(flat.min);

    const single = chartGeometry([{ date: '2026-12-01', rate: 2 }]);
    expect(single.path).toContain('M');
    expect(single.points).toHaveLength(1);
    expect(chartGeometry([]).points).toHaveLength(0);
  });

  test('range starts and relative times', () => {
    const now = new Date(2026, 11, 8, 12);
    expect(rangeStart('7D', now)).toBe('2026-12-01');
    expect(rangeById('1M').days).toBe(30);
    expect(RANGES).toHaveLength(5);
    expect(relativeTimeParts(1000, 900)).toEqual({ value: 0, unit: 'second' });
    expect(relativeTimeParts(120000, 0)).toEqual({ value: 2, unit: 'minute' });
    expect(relativeTimeParts(7200000, 0)).toEqual({ value: 2, unit: 'hour' });
    expect(relativeTimeParts(172800000, 0)).toEqual({ value: 2, unit: 'day' });
    expect(isFresh(1000, 2000, 2500)).toBe(true);
    expect(isFresh(1000, 2000, 3500)).toBe(false);
  });

  test('defaults and list helpers', () => {
    expect(defaultCodes({ region: 'US', available: ['USD', 'EUR', 'JPY', 'GBP'] })).toEqual(['USD', 'EUR', 'JPY', 'GBP']);
    expect(defaultCodes({ region: 'KR', available: ['USD', 'EUR', 'JPY', 'KRW'] })[0]).toBe('KRW');
    expect(defaultCodes({ currency: 'CAD', available: ['USD', 'CAD'] })).toEqual(['CAD', 'USD']);
    expect(moveCode(['USD', 'EUR', 'JPY'], 'EUR', -1)).toEqual(['EUR', 'USD', 'JPY']);
    expect(moveCode(['USD', 'EUR'], 'USD', -1)).toEqual(['USD', 'EUR']);
    expect(replaceCode(['USD', 'EUR'], 'EUR', 'GBP')).toEqual(['USD', 'GBP']);
    expect(replaceCode(['USD', 'EUR'], 'EUR', 'USD')).toBeNull();
    expect(toggleFavorite(['USD'], 'EUR')).toEqual(['USD', 'EUR']);
    expect(toggleFavorite(['USD', 'EUR'], 'USD')).toEqual(['EUR']);
  });

  test('searches localized names and puts favorites first', () => {
    const list = normalizeCurrencies([
      { iso_code: 'USD', name: 'United States Dollar', type: 'currency' },
      { iso_code: 'EUR', name: 'Euro', type: 'currency' },
      { iso_code: 'JPY', name: 'Japanese Yen', type: 'currency' },
    ]);
    expect(searchCurrencies(list, 'eur', 'en-US').map((item) => item.code)).toEqual(['EUR']);
    expect(searchCurrencies(list, 'usd', 'en-US')[0].code).toBe('USD');
    expect(searchCurrencies(list, '', 'en-US', ['JPY'])[0].code).toBe('JPY');
  });

  test('localized names and flags have safe fallbacks', () => {
    expect(currencyName('USD', 'US Dollar', 'en-US')).toMatch(/dollar/i);
    expect(currencyName('ZZZ', 'Fallback', 'en-US')).toBe('Fallback');
    expect(flagFor('USD')).toBe('🇺🇸');
    expect(flagFor('ZZZ')).toBe('');
  });

  test('series points are sorted and de-duplicated', () => {
    const points = seriesPoints(
      [
        { date: '2026-12-02', base: 'USD', quote: 'EUR', rate: 2 },
        { date: '2026-12-01', base: 'USD', quote: 'EUR', rate: 1 },
        { date: '2026-12-02', base: 'USD', quote: 'EUR', rate: 3 },
        { date: '2026-12-02', base: 'USD', quote: 'JPY', rate: 9 },
      ],
      'USD',
      'EUR',
    );
    expect(points).toEqual([
      { date: '2026-12-01', rate: 1 },
      { date: '2026-12-02', rate: 3 },
    ]);
  });
});

describe('FX Board provider', () => {
  const rates = [{ date: '2026-12-07', base: 'USD', quote: 'EUR', rate: 0.92 }];

  test('builds stable query URLs', () => {
    expect(buildUrl('https://api.example/v2/', '/rates', { quotes: 'EUR', base: 'USD' })).toBe('https://api.example/v2/rates?base=USD&quotes=EUR');
    expect(buildUrl('https://api.example/v2', '/currencies')).toBe('https://api.example/v2/currencies');
  });

  test('falls back from the host cache to the public API', async () => {
    const calls: string[] = [];
    const fetchImpl = jest.fn(async (url: string) => {
      calls.push(url);
      if (url.includes('/api/mini-apps/v1/currency/')) {
        return { ok: false, status: 404, json: async () => ({}) } as any;
      }
      return { ok: true, status: 200, json: async () => rates } as any;
    });
    const provider = createProvider({ inSnapnote: true, platformOrigin: 'https://sobabear.com', fetchImpl: fetchImpl as any });
    const result = await provider.latest('USD', ['EUR']);
    expect(calls).toHaveLength(2);
    expect(calls[0]).toContain('sobabear.com/api/mini-apps/v1/currency/rates');
    expect(calls[1]).toContain('api.frankfurter.dev/v2/rates');
    expect(result.source).toBe('frankfurter');
    expect(result.rates.EUR).toBe(0.92);
  });

  test('uses the host cache when it answers', async () => {
    const fetchImpl = jest.fn(async () => ({ ok: true, status: 200, json: async () => rates } as any));
    const provider = createProvider({ inSnapnote: true, platformOrigin: 'https://sobabear.com', fetchImpl: fetchImpl as any });
    const result = await provider.latest('USD', ['EUR']);
    expect(result.source).toBe('sobabear');
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  test('does not fall back for an invalid currency', async () => {
    const fetchImpl = jest.fn(async () => ({ ok: false, status: 422, json: async () => ({ message: 'invalid currency' }) } as any));
    const provider = createProvider({ inSnapnote: true, platformOrigin: 'https://sobabear.com', fetchImpl: fetchImpl as any });
    await expect(provider.latest('USD', ['ABC'])).rejects.toMatchObject({ code: 'invalid' });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  test('normalizes currencies from the adapter', async () => {
    const fetchImpl = jest.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => [
        { iso_code: 'USD', name: 'United States Dollar', type: 'currency' },
        { iso_code: 'BTC', name: 'Bitcoin', type: 'crypto' },
      ],
    } as any));
    const provider = createProvider({ fetchImpl: fetchImpl as any });
    const result = await provider.currencies();
    expect(result.list.map((item) => item.code)).toEqual(['USD']);
    expect(result.source).toBe('frankfurter');
  });

  test('exposes errors with a code and status', async () => {
    const fetchImpl = jest.fn(async () => ({ ok: false, status: 503, json: async () => ({ message: 'down' }) } as any));
    const provider = createProvider({ fetchImpl: fetchImpl as any, inSnapnote: true });
    await expect(provider.currencies()).rejects.toMatchObject({ code: 'server', status: 503 });
    expect(ProviderError).toBeDefined();
  });
});
