import { handleCurrency } from '../worker/currency.js';

const CURRENCIES = JSON.stringify([{ iso_code: 'USD', name: 'United States Dollar', type: 'currency' }]);
const RATES = JSON.stringify([{ date: '2026-12-07', base: 'USD', quote: 'EUR', rate: 0.92 }]);

function request(path: string, method = 'GET') {
  return new Request(`https://example.test/api/mini-apps/v1/currency${path}`, { method });
}

function mockCache(hit?: Response) {
  return {
    match: jest.fn().mockResolvedValue(hit),
    put: jest.fn().mockResolvedValue(undefined),
  };
}

describe('currency API', () => {
  test('serves currencies with CORS and a long edge cache', async () => {
    const fetchImpl = jest.fn().mockResolvedValue({ ok: true, status: 200, text: async () => CURRENCIES });
    const cache = mockCache();
    const res = await handleCurrency(request('/currencies'), { fetch: fetchImpl as any, cache: cache as any });
    expect(res.status).toBe(200);
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe('*');
    expect(res.headers.get('Cache-Control')).toMatch(/s-maxage=86400/);
    expect(await res.json()).toEqual(JSON.parse(CURRENCIES));
    expect((fetchImpl.mock.calls[0][0] as string)).toContain('api.frankfurter.dev/v2/currencies');
    expect(cache.put).toHaveBeenCalled();
  });

  test('forwards latest and historical query parameters', async () => {
    const fetchImpl = jest.fn().mockResolvedValue({ ok: true, status: 200, text: async () => RATES });
    const latest = await handleCurrency(request('/rates?quotes=EUR,KRW&base=USD'), { fetch: fetchImpl as any });
    expect(latest.status).toBe(200);
    expect(fetchImpl.mock.calls[0][0]).toContain('base=USD');
    expect(fetchImpl.mock.calls[0][0]).toContain('quotes=EUR%2CKRW');
    expect(latest.headers.get('Cache-Control')).toMatch(/s-maxage=3600/);

    fetchImpl.mockClear();
    const historical = await handleCurrency(request('/rates?date=2025-12-07&quotes=EUR'), { fetch: fetchImpl as any });
    expect(historical.status).toBe(200);
    expect(fetchImpl.mock.calls[0][0]).toContain('date=2025-12-07');
    expect(historical.headers.get('Cache-Control')).toMatch(/s-maxage=86400/);
  });

  test('answers from the edge cache without calling Frankfurter', async () => {
    const cached = new Response(RATES, { headers: { 'Content-Type': 'application/json' } });
    const fetchImpl = jest.fn();
    const cache = mockCache(cached);
    const res = await handleCurrency(request('/rates?base=USD&quotes=EUR'), { fetch: fetchImpl as any, cache: cache as any });
    expect(res).toBe(cached);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  test('rejects malformed queries before the upstream call', async () => {
    const fetchImpl = jest.fn();
    const badQuote = await handleCurrency(request('/rates?quotes=EURO'), { fetch: fetchImpl as any });
    expect(badQuote.status).toBe(400);
    const badDate = await handleCurrency(request('/rates?date=12-07-2025'), { fetch: fetchImpl as any });
    expect(badDate.status).toBe(400);
    const badGroup = await handleCurrency(request('/rates?group=day'), { fetch: fetchImpl as any });
    expect(badGroup.status).toBe(400);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  test('keeps upstream failures out of the cache', async () => {
    const fetchImpl = jest.fn().mockResolvedValue({ ok: false, status: 429, text: async () => JSON.stringify({ message: 'slow down' }) });
    const cache = mockCache();
    const res = await handleCurrency(request('/rates?base=USD'), { fetch: fetchImpl as any, cache: cache as any });
    expect(res.status).toBe(429);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(cache.put).not.toHaveBeenCalled();
  });

  test('only serves GET and OPTIONS on known paths', async () => {
    expect((await handleCurrency(request('/rates', 'POST'))).status).toBe(405);
    expect((await handleCurrency(request('/rates', 'OPTIONS'))).status).toBe(204);
    expect((await handleCurrency(request('/nope'))).status).toBe(404);
    expect((await handleCurrency(request('/'))).status).toBe(404);
  });
});
