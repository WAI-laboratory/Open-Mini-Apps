import { handleCrypto, validateSymbols, SYMBOLS, DEFAULT_SYMBOLS } from '../worker/crypto.js';
import { COINS, CRYPTO_PAIRS } from '../apps/coin-board/src/markets.js';

const KRAKEN_BODY = JSON.stringify({
  error: [],
  result: {
    XXBTZUSD: { c: ['44000'], o: '43000', h: ['44200', '44800'], l: ['42000', '41500'], v: ['1', '2'], p: ['1', '2'] },
    XETHZUSD: { c: ['2200'], o: '2150', h: ['2250', '2300'], l: ['2050', '2000'], v: ['1', '2'], p: ['1', '2'] },
  },
});

function request(path = '/tickers?symbols=BTC,ETH', method = 'GET') {
  return new Request(`https://example.test/api/mini-apps/v1/crypto${path}`, { method });
}

function mockCache(hit?: Response) {
  return {
    match: jest.fn().mockResolvedValue(hit),
    put: jest.fn().mockResolvedValue(undefined),
  };
}

describe('crypto tickers API', () => {
  test('stays in step with the app coin table', () => {
    expect(Object.keys(SYMBOLS).sort()).toEqual(COINS.map((coin) => coin.symbol).sort());
    for (const coin of COINS) expect(SYMBOLS[coin.symbol]).toBe(CRYPTO_PAIRS[coin.symbol]);
    expect([...DEFAULT_SYMBOLS].sort()).toEqual(['ADA', 'BTC', 'DOGE', 'ETH', 'LINK', 'LTC', 'SOL', 'XRP']);
  });

  test('validates, deduplicates and sorts requested symbols', () => {
    expect(validateSymbols(new URLSearchParams('symbols=eth,BTC,eth'))).toEqual({ symbols: ['BTC', 'ETH'] });
    expect(validateSymbols(new URLSearchParams(''))).toEqual({ symbols: [...DEFAULT_SYMBOLS].sort() });
    expect(validateSymbols(new URLSearchParams('symbols=')).error).toMatch(/cannot be empty/);
    expect(validateSymbols(new URLSearchParams('symbols=BTC,NOPE')).error).toMatch(/supported coin/);
    expect(validateSymbols(new URLSearchParams(`symbols=${Array(21).fill('BTC').join(',')}`)).error).toMatch(/too many/);
  });

  test('serves Kraken tickers with CORS and an edge cache', async () => {
    const fetchImpl = jest.fn().mockResolvedValue({ ok: true, status: 200, text: async () => KRAKEN_BODY });
    const cache = mockCache();
    const waitUntil = jest.fn();
    const res = await handleCrypto(request(), { fetch: fetchImpl as any, cache: cache as any, waitUntil });
    expect(res.status).toBe(200);
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe('*');
    expect(res.headers.get('Content-Type')).toMatch(/application\/json/);
    expect(res.headers.get('Cache-Control')).toMatch(/s-maxage=30/);
    expect(await res.json()).toEqual(JSON.parse(KRAKEN_BODY));
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [url, init] = fetchImpl.mock.calls[0];
    expect(url).toBe('https://api.kraken.com/0/public/Ticker?pair=XBTUSD%2CETHUSD');
    expect(init.headers['User-Agent']).toMatch(/OpenMiniApps/);
    expect(cache.match.mock.calls[0][0].url).toBe('https://example.test/api/mini-apps/v1/crypto/tickers?symbols=BTC,ETH');
    expect(cache.put).toHaveBeenCalled();
    expect(waitUntil).toHaveBeenCalled();
  });

  test('uses the default symbol set when symbols is omitted', async () => {
    const fetchImpl = jest.fn().mockResolvedValue({ ok: true, status: 200, text: async () => KRAKEN_BODY });
    const res = await handleCrypto(request('/tickers'), { fetch: fetchImpl as any });
    expect(res.status).toBe(200);
    const url = fetchImpl.mock.calls[0][0];
    for (const symbol of DEFAULT_SYMBOLS) expect(url).toContain(encodeURIComponent(SYMBOLS[symbol]));
  });

  test('answers from the edge cache without calling Kraken', async () => {
    const cached = new Response(KRAKEN_BODY, { headers: { 'Content-Type': 'application/json' } });
    const fetchImpl = jest.fn();
    const cache = mockCache(cached);
    const res = await handleCrypto(request(), { fetch: fetchImpl as any, cache: cache as any });
    expect(res).toBe(cached);
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(cache.put).not.toHaveBeenCalled();
  });

  test('rejects bad symbols before touching the cache or upstream', async () => {
    const fetchImpl = jest.fn();
    const cache = mockCache();
    const res = await handleCrypto(request('/tickers?symbols=BTC,MOON'), { fetch: fetchImpl as any, cache: cache as any });
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/supported coin/);
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(cache.match).not.toHaveBeenCalled();
  });

  test('keeps upstream failures out of the edge cache', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    const failing = jest.fn().mockResolvedValue({ ok: false, status: 503, text: async () => 'maintenance' });
    const cache = mockCache();
    const res = await handleCrypto(request(), { fetch: failing as any, cache: cache as any });
    expect(res.status).toBe(503);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(cache.put).not.toHaveBeenCalled();

    const throwing = jest.fn().mockRejectedValue(new TypeError('Failed to fetch'));
    const dropped = await handleCrypto(request(), { fetch: throwing as any, cache: cache as any });
    expect(dropped.status).toBe(502);
    expect(dropped.headers.get('Cache-Control')).toBe('no-store');
    expect(cache.put).not.toHaveBeenCalled();
  });

  test('treats Kraken error payloads and unreadable bodies as bad gateways', async () => {
    const rejected = jest.fn().mockResolvedValue({ ok: true, status: 200, text: async () => JSON.stringify({ error: ['EGeneral:Invalid arguments'], result: {} }) });
    const res = await handleCrypto(request(), { fetch: rejected as any });
    expect(res.status).toBe(502);
    expect(res.headers.get('Cache-Control')).toBe('no-store');

    const empty = jest.fn().mockResolvedValue({ ok: true, status: 200, text: async () => JSON.stringify({ error: [], result: {} }) });
    expect((await handleCrypto(request(), { fetch: empty as any })).status).toBe(502);

    const garbled = jest.fn().mockResolvedValue({ ok: true, status: 200, text: async () => '<html>' });
    expect((await handleCrypto(request(), { fetch: garbled as any })).status).toBe(502);
  });

  test('only serves GET and OPTIONS on known paths', async () => {
    expect((await handleCrypto(request('/tickers', 'POST'))).status).toBe(405);
    expect((await handleCrypto(request('/tickers', 'OPTIONS'))).status).toBe(204);
    expect((await handleCrypto(request('/other'))).status).toBe(404);
    expect((await handleCrypto(request('/tickers/extra'))).status).toBe(404);
  });

  test('accepts the base route as an alias for tickers', async () => {
    const fetchImpl = jest.fn().mockResolvedValue({ ok: true, status: 200, text: async () => KRAKEN_BODY });
    const res = await handleCrypto(new Request('https://example.test/api/mini-apps/v1/crypto?symbols=BTC', { method: 'GET' }), { fetch: fetchImpl as any });
    expect(res.status).toBe(200);
  });
});
