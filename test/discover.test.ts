import { buildDiscover, handleDiscover, rankApps } from '../worker/discover.js';

const NOW = Date.parse('2026-12-11T12:00:00.000Z');
const DAY = 24 * 60 * 60 * 1000;

const catalog = [
  { id: 'dev1', slug: 'dev1', category: 'developer', publishedAt: '2026-12-01T00:00:00.000Z', firstPublishedAt: '2026-11-01T00:00:00.000Z' },
  { id: 'dev2', slug: 'dev2', category: 'developer', publishedAt: '2026-12-01T00:00:00.000Z', firstPublishedAt: '2026-11-01T00:00:00.000Z' },
  { id: 'dev3', slug: 'dev3', category: 'developer', publishedAt: '2026-12-01T00:00:00.000Z', firstPublishedAt: '2026-11-01T00:00:00.000Z' },
  { id: 'dev4', slug: 'dev4', category: 'developer', publishedAt: '2026-12-01T00:00:00.000Z', firstPublishedAt: '2026-11-01T00:00:00.000Z' },
  { id: 'game1', slug: 'game1', category: 'games', publishedAt: '2026-12-01T00:00:00.000Z', firstPublishedAt: '2026-11-01T00:00:00.000Z' },
  { id: 'game2', slug: 'game2', category: 'games', publishedAt: '2026-12-01T00:00:00.000Z', firstPublishedAt: '2026-11-01T00:00:00.000Z' },
  { id: 'util1', slug: 'util1', category: 'utilities', publishedAt: '2026-12-01T00:00:00.000Z', firstPublishedAt: '2026-11-01T00:00:00.000Z' },
  { id: 'fresh', slug: 'fresh', category: 'education', publishedAt: '2026-12-10T00:00:00.000Z', firstPublishedAt: '2026-12-10T00:00:00.000Z' },
];

const appsById = new Map(catalog.map((app) => [app.id, app]));
const row = (appId: string, installs7: number, installs30: number, views7 = 0, views30 = 0) =>
  ({ appId, installs7, installs30, views7, views30 });

function request(path: string, method = 'GET') {
  return new Request(`https://example.test/api/mini-apps/v1${path}`, { method });
}

function mockCache(hit?: Response) {
  return {
    match: jest.fn().mockResolvedValue(hit),
    put: jest.fn().mockResolvedValue(undefined),
  };
}

describe('discovery ranking', () => {
  test('orders by installs, excludes low counts and caps one category', () => {
    const ranked = rankApps([
      row('dev1', 100, 100),
      row('dev2', 90, 90),
      row('dev3', 80, 80),
      row('dev4', 70, 70),
      row('game1', 60, 60),
      row('game2', 50, 50),
      row('util1', 40, 40),
      row('fresh', 2, 2),
    ], appsById, { installs: 'installs7', views: 'views7' });
    expect(ranked.map((app) => app.id)).toEqual(['dev1', 'dev2', 'game1', 'game2', 'util1']);
  });

  test('breaks ties by detail views, then slug', () => {
    const ranked = rankApps([
      row('dev2', 10, 10, 1, 1),
      row('dev1', 10, 10, 1, 1),
      row('game1', 10, 10, 5, 5),
    ], appsById, { installs: 'installs7', views: 'views7' });
    expect(ranked.map((app) => app.id)).toEqual(['game1', 'dev1', 'dev2']);
  });
});

describe('discovery document', () => {
  test('returns ranked, editorial and new sections', () => {
    const doc = buildDiscover({
      now: NOW,
      catalog,
      rows: [
        row('dev1', 10, 40),
        row('dev2', 8, 30),
        row('game1', 6, 20),
        row('fresh', 1, 1),
      ],
      featured: ['dev3', 'unknown', 'dev3'],
    });
    expect(doc.status).toBe('ok');
    expect(doc.windows.week.from).toBe(new Date(NOW - 7 * DAY).toISOString());
    expect(doc.sections.map((section) => section.id)).toEqual(['featured', 'trending', 'popular', 'new']);
    expect(doc.sections[0].apps).toEqual([{ id: 'dev3', slug: 'dev3' }]);
    expect(doc.sections[1].apps.map((app) => app.id)).toEqual(['dev1', 'dev2', 'game1']);
    expect(doc.sections[2].apps.map((app) => app.id)).toEqual(['dev1', 'dev2', 'game1']);
    expect(doc.sections[3].apps).toEqual([{ id: 'fresh', slug: 'fresh' }]);
  });

  test('reports insufficient data without hiding new or featured apps', () => {
    const doc = buildDiscover({
      now: NOW,
      catalog,
      rows: [row('dev1', 3, 3), row('dev2', 2, 2)],
      featured: ['util1'],
    });
    expect(doc.status).toBe('insufficient_data');
    expect(doc.sections.map((section) => section.id)).toEqual(['featured', 'new']);
    expect(doc.sections.find((section) => section.id === 'new')?.apps).toEqual([{ id: 'fresh', slug: 'fresh' }]);
  });

  test('keeps working when analytics is unavailable', () => {
    const doc = buildDiscover({ now: NOW, catalog, rows: [], analyticsStatus: 'unavailable' });
    expect(doc.status).toBe('unavailable');
    expect(doc.sections.map((section) => section.id)).toEqual(['new']);
  });
});

describe('discovery worker', () => {
  const env = { MINIAPP_ANALYTICS_TOKEN: 'token', MINIAPP_ACCOUNT_ID: 'account' };
  const rows = [row('dev1', 10, 40), row('dev2', 8, 30), row('game1', 6, 20)];

  test('queries Analytics Engine and caches the public response', async () => {
    const cache = mockCache();
    const waitUntil = jest.fn();
    const fetchImpl = jest.fn().mockResolvedValue(new Response(JSON.stringify({ data: rows }), { status: 200 }));
    const res = await handleDiscover(request('/discover'), env, {
      catalog,
      cache: cache as any,
      waitUntil,
      now: () => NOW,
      fetch: fetchImpl as any,
      featured: ['dev3'],
    });
    expect(res.status).toBe(200);
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe('*');
    expect(res.headers.get('Cache-Control')).toMatch(/s-maxage=600/);
    expect(res.headers.get('ETag')).toMatch(/^W\/"discover-/);
    const body = await res.json();
    expect(body.status).toBe('ok');
    expect(body.sections.map((section: any) => section.id)).toEqual(['featured', 'trending', 'popular', 'new']);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [url, options] = fetchImpl.mock.calls[0];
    expect(url).toContain('/accounts/account/analytics_engine/sql');
    expect(options.headers.Authorization).toBe('Bearer token');
    expect(options.body).toContain("'install_completed'");
    expect(options.body).toContain("'app_detail_viewed'");
    expect(options.body).not.toContain("'update_completed'");
    expect(cache.put).toHaveBeenCalled();
    expect(waitUntil).toHaveBeenCalled();
  });

  test('reads the signed catalog asset when no catalog is injected', async () => {
    const payload = { apps: catalog.map((app) => ({ ...app, status: 'published' })) };
    const assets = {
      fetch: jest.fn().mockResolvedValue(new Response(JSON.stringify({ payload: Buffer.from(JSON.stringify(payload)).toString('base64') }), { status: 200 })),
    };
    const fetchImpl = jest.fn().mockResolvedValue(new Response(JSON.stringify({ data: rows }), { status: 200 }));
    const res = await handleDiscover(request('/discover'), { ...env, ASSETS: assets }, {
      fetch: fetchImpl as any,
      now: () => NOW,
      featured: ['dev3'],
    });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.sections.map((section: any) => section.id)).toEqual(['featured', 'trending', 'popular', 'new']);
    expect(assets.fetch).toHaveBeenCalledTimes(1);
    expect(new URL(assets.fetch.mock.calls[0][0].url).pathname).toBe('/mini-apps/v1/catalog.json');
  });

  test('serves a cached response without calling Analytics Engine', async () => {
    const cached = new Response(JSON.stringify({ status: 'ok', sections: [] }), { headers: { 'Content-Type': 'application/json' } });
    const fetchImpl = jest.fn();
    const res = await handleDiscover(request('/discover'), env, {
      catalog,
      cache: mockCache(cached) as any,
      fetch: fetchImpl as any,
    });
    expect(res).toBe(cached);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  test('does not call Analytics Engine when the token is missing', async () => {
    const fetchImpl = jest.fn();
    const res = await handleDiscover(request('/discover'), {}, {
      catalog,
      fetch: fetchImpl as any,
      now: () => NOW,
    });
    expect(res.status).toBe(200);
    expect((await res.json()).status).toBe('unavailable');
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  test('only serves GET and OPTIONS', async () => {
    expect((await handleDiscover(request('/discover', 'POST'), env)).status).toBe(405);
    expect((await handleDiscover(request('/discover', 'OPTIONS'), env)).status).toBe(204);
  });
});
