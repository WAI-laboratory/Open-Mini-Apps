import {
  handleEarthquakes,
  handleEonet,
  validateEonet,
  validateUsgs,
} from '../worker/earth.js';

const USGS = JSON.stringify({ type: 'FeatureCollection', metadata: { count: 1 }, features: [] });
const EONET = JSON.stringify({ title: 'EONET Events', events: [] });

function request(path: string, params: Record<string, string> = {}, method = 'GET') {
  const url = new URL(`https://example.test/api/mini-apps/v1${path}`);
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
  return new Request(url, { method });
}

function mockCache(hit?: Response) {
  return {
    match: jest.fn().mockResolvedValue(hit),
    put: jest.fn().mockResolvedValue(undefined),
  };
}

describe('earth worker validation', () => {
  test('accepts a bounded USGS window and clamps the limit', () => {
    const validated = validateUsgs(
      new URLSearchParams({
        from: '2026-12-01T00:00:00.000Z',
        to: '2026-12-08T00:00:00.000Z',
        minmag: '2.5',
        limit: '99999',
      }),
      Date.parse('2026-12-20T00:00:00Z'),
    );
    if ('error' in validated) throw new Error(validated.error);
    expect(validated.params).toMatchObject({
      format: 'geojson',
      minmagnitude: '2.5',
      limit: '5000',
      eventtype: 'earthquake',
    });
    expect(validated.cacheSeconds).toBe(21600);
  });

  test('rejects unusual USGS inputs before any upstream call', () => {
    const now = Date.parse('2026-12-20T00:00:00Z');
    expect(validateUsgs(new URLSearchParams({ from: 'bad', to: '2026-12-08' }), now)).toHaveProperty('error');
    expect(validateUsgs(new URLSearchParams({ from: '2026-12-08T00:00:00Z', to: '2026-12-01T00:00:00Z' }), now)).toHaveProperty('error');
    expect(validateUsgs(new URLSearchParams({ from: '2026-12-01T00:00:00Z', to: '2026-12-08T00:00:00Z', minmag: '11' }), now)).toHaveProperty('error');
    expect(validateUsgs(new URLSearchParams({ from: '2020-01-01T00:00:00Z', to: '2026-12-08T00:00:00Z' }), now)).toHaveProperty('error');
  });

  test('accepts EONET recent and historical shapes', () => {
    const recent = validateEonet(new URLSearchParams({ days: '30', status: 'open', limit: '1000' }), Date.parse('2026-12-08T00:00:00Z'));
    if ('error' in recent) throw new Error(recent.error);
    expect(recent.params).toEqual({ days: '30', status: 'open', limit: '1000' });
    expect(recent.cacheSeconds).toBe(300);

    const historical = validateEonet(
      new URLSearchParams({ start: '2026-11-01', end: '2026-11-07', limit: '10' }),
      Date.parse('2026-12-08T00:00:00Z'),
    );
    if ('error' in historical) throw new Error(historical.error);
    expect(historical.params).toEqual({ start: '2026-11-01', end: '2026-11-07', limit: '10' });
    expect(historical.cacheSeconds).toBe(21600);

    expect(validateEonet(new URLSearchParams({ days: '7', status: 'paused' }))).toHaveProperty('error');
    expect(validateEonet(new URLSearchParams({ start: '2026-11-08', end: '2026-11-01' }))).toHaveProperty('error');
    expect(validateEonet(new URLSearchParams({ start: '2020-01-01', end: '2026-12-08' }))).toHaveProperty('error');
  });
});

describe('earth worker handlers', () => {
  test('proxies USGS with CORS and an edge cache', async () => {
    const fetchImpl = jest.fn().mockResolvedValue(new Response(USGS, { status: 200 }));
    const cache = mockCache();
    const waitUntil = jest.fn();
    const res = await handleEarthquakes(
      request('/earthquakes', {
        from: '2026-12-01T00:00:00.000Z',
        to: '2026-12-08T00:00:00.000Z',
        minmag: '2.5',
        limit: '40',
      }),
      { fetch: fetchImpl as any, cache: cache as any, waitUntil, now: () => Date.parse('2026-12-20T00:00:00Z') },
    );
    expect(res.status).toBe(200);
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe('*');
    expect(res.headers.get('X-Earth-Provider')).toBe('USGS');
    expect(res.headers.get('Cache-Control')).toMatch(/s-maxage=21600/);
    expect(await res.json()).toEqual(JSON.parse(USGS));
    const target = fetchImpl.mock.calls[0][0] as string;
    expect(target).toContain('earthquake.usgs.gov');
    expect(target).toContain('starttime=2026-12-01T00%3A00%3A00.000Z');
    expect(target).toContain('minmagnitude=2.5');
    expect(target).toContain('eventtype=earthquake');
    expect(cache.put).toHaveBeenCalled();
    expect(waitUntil).toHaveBeenCalled();
  });

  test('serves a cached USGS response without touching the network', async () => {
    const cached = new Response(USGS, { headers: { 'Content-Type': 'application/json' } });
    const fetchImpl = jest.fn();
    const cache = mockCache(cached);
    const res = await handleEarthquakes(
      request('/earthquakes', { from: '2026-12-01T00:00:00Z', to: '2026-12-08T00:00:00Z' }),
      { fetch: fetchImpl as any, cache: cache as any },
    );
    expect(res).toBe(cached);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  test('proxies EONET open and closed ranges', async () => {
    const fetchImpl = jest.fn().mockResolvedValue(new Response(EONET, { status: 200 }));
    const cache = mockCache();
    const res = await handleEonet(
      request('/eonet', { days: '7', status: 'closed', limit: '100' }),
      { fetch: fetchImpl as any, cache: cache as any, now: () => Date.parse('2026-12-08T00:00:00Z') },
    );
    expect(res.status).toBe(200);
    expect(res.headers.get('X-Earth-Provider')).toBe('EONET');
    expect(await res.json()).toEqual(JSON.parse(EONET));
    const target = fetchImpl.mock.calls[0][0] as string;
    expect(target).toContain('eonet.gsfc.nasa.gov');
    expect(target).toContain('days=7');
    expect(target).toContain('status=closed');
    expect(target).toContain('limit=100');
    expect(res.headers.get('Cache-Control')).toMatch(/s-maxage=300/);
  });

  test('uses a long cache for historical EONET and validates bad queries', async () => {
    const fetchImpl = jest.fn().mockResolvedValue(new Response(EONET, { status: 200 }));
    const res = await handleEonet(
      request('/eonet', { start: '2026-11-01', end: '2026-11-07', limit: '100' }),
      { fetch: fetchImpl as any, now: () => Date.parse('2026-12-08T00:00:00Z') },
    );
    expect(res.headers.get('Cache-Control')).toMatch(/s-maxage=21600/);
    const bad = await handleEonet(request('/eonet', { days: '7', status: 'paused' }), { fetch: fetchImpl as any });
    expect(bad.status).toBe(400);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  test('only serves GET and OPTIONS, and keeps upstream failures out of the cache', async () => {
    expect((await handleEarthquakes(request('/earthquakes', {}, 'POST'))).status).toBe(405);
    expect((await handleEarthquakes(request('/earthquakes', {}, 'OPTIONS'))).status).toBe(204);
    expect((await handleEarthquakes(request('/earthquakes', { from: 'nope', to: 'nope' }))).status).toBe(400);
    const cache = mockCache();
    const fetchImpl = jest.fn().mockResolvedValue(
      new Response(JSON.stringify({ error: 'slow down' }), { status: 429, headers: { 'Content-Type': 'application/json' } }),
    );
    const res = await handleEarthquakes(
      request('/earthquakes', { from: '2026-12-01T00:00:00Z', to: '2026-12-08T00:00:00Z' }),
      { fetch: fetchImpl as any, cache: cache as any },
    );
    expect(res.status).toBe(429);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(cache.put).not.toHaveBeenCalled();
  });
});
