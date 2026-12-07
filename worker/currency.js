/**
 * GET /api/mini-apps/v1/currency/currencies
 * GET /api/mini-apps/v1/currency/rates
 *
 * A small, cached pass-through for FX Board. Frankfurter v2 has no key and
 * open CORS, but the host cache gives the iOS/Android packages one origin, a
 * stable response shape and an edge cache, and lets us set a descriptive
 * User-Agent as the provider asks.
 */

const FRANKFURTER = 'https://api.frankfurter.dev/v2';
const PREFIX = '/api/mini-apps/v1/currency';
const USER_AGENT = 'OpenMiniApps/1.0 (+https://sobabear.com)';
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
};
const CODE = /^[A-Za-z]{3}$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const ALLOWED = {
  rates: new Set(['base', 'quotes', 'date', 'from', 'to', 'group', 'expand']),
  currencies: new Set(['scope']),
};

function json(body, status, cacheControl = 'no-store') {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...CORS,
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': cacheControl,
    },
  });
}

function sortedParams(searchParams, allowed) {
  const params = new URLSearchParams();
  for (const key of [...searchParams.keys()].sort()) {
    if (!allowed.has(key)) continue;
    params.set(key, searchParams.get(key) || '');
  }
  return params;
}

function validRatesParams(params) {
  const base = params.get('base');
  if (base && !CODE.test(base)) return 'base must be a three-letter currency code';
  const quotes = params.get('quotes');
  if (quotes) {
    const codes = quotes.split(',').map((code) => code.trim()).filter(Boolean);
    if (codes.length > 20) return 'quotes has too many currencies';
    if (codes.some((code) => !CODE.test(code))) return 'quotes must be three-letter currency codes';
  }
  const date = params.get('date');
  if (date && !DATE.test(date)) return 'date must be YYYY-MM-DD';
  const from = params.get('from');
  const to = params.get('to');
  if (from && !DATE.test(from)) return 'from must be YYYY-MM-DD';
  if (to && !DATE.test(to)) return 'to must be YYYY-MM-DD';
  if (from && to) {
    const start = Date.parse(`${from}T00:00:00Z`);
    const end = Date.parse(`${to}T00:00:00Z`);
    if (!Number.isFinite(start) || !Number.isFinite(end) || start > end) return 'from must be before to';
    if (end - start > 3650 * 86400000) return 'range is too long';
  }
  const group = params.get('group');
  if (group && group !== 'week' && group !== 'month') return 'group must be week or month';
  const expand = params.get('expand');
  if (expand && expand !== 'providers') return 'expand must be providers';
  return '';
}

function cacheControlFor(path, params) {
  if (path === '/currencies') return 'public, max-age=86400, s-maxage=86400, stale-while-revalidate=604800';
  if (params.get('date') || params.get('from') || params.get('to')) {
    return 'public, max-age=86400, s-maxage=86400, stale-while-revalidate=604800';
  }
  return 'public, max-age=3600, s-maxage=3600, stale-while-revalidate=86400';
}

function upstreamResponse(text, status, cacheControl) {
  return new Response(text, {
    status,
    headers: {
      ...CORS,
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': cacheControl,
    },
  });
}

/**
 * @param {Request} request
 * @param {{fetch?: typeof fetch, cache?: {match: Function, put: Function}, waitUntil?: (p: Promise<unknown>) => void}} [deps]
 */
export async function handleCurrency(request, { fetch: fetchImpl = fetch, cache, waitUntil = () => {} } = {}) {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
  if (request.method !== 'GET') {
    return new Response(JSON.stringify({ error: 'Method not allowed' }), {
      status: 405,
      headers: { ...CORS, Allow: 'GET, OPTIONS', 'Content-Type': 'application/json; charset=utf-8' },
    });
  }

  const url = new URL(request.url);
  const path = url.pathname.slice(PREFIX.length) || '/';
  if (path !== '/' && path !== '/currencies' && path !== '/rates') return json({ error: 'Not found' }, 404);
  const allowed = path === '/currencies' ? ALLOWED.currencies : ALLOWED.rates;
  const params = sortedParams(url.searchParams, allowed);
  if (path === '/rates') {
    const problem = validRatesParams(params);
    if (problem) return json({ error: problem }, 400);
  }
  if (path === '/') return json({ error: 'Not found' }, 404);

  const query = params.toString();
  const key = new Request(`${url.origin}${PREFIX}${path}${query ? `?${query}` : ''}`, { method: 'GET' });
  if (cache) {
    const cached = await cache.match(key);
    if (cached) return cached;
  }

  const target = `${FRANKFURTER}${path}${query ? `?${query}` : ''}`;
  let upstream;
  try {
    upstream = await fetchImpl(target, {
      headers: { Accept: 'application/json', 'User-Agent': USER_AGENT },
    });
  } catch (error) {
    console.error('Frankfurter request failed:', error);
    return json({ error: 'Rate service is unavailable' }, 502);
  }

  const text = await upstream.text();
  if (!upstream.ok) {
    return upstreamResponse(text || JSON.stringify({ error: `Frankfurter returned ${upstream.status}` }), upstream.status, 'no-store');
  }

  const response = upstreamResponse(text, 200, cacheControlFor(path, params));
  if (cache) waitUntil(cache.put(key, response.clone()));
  return response;
}
