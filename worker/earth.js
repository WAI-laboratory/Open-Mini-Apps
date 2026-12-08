/**
 * GET /api/mini-apps/v1/earthquakes?from=…&to=…&minmag=…&limit=…
 * GET /api/mini-apps/v1/eonet?days=…&status=open|closed&limit=…
 * GET /api/mini-apps/v1/eonet?start=YYYY-MM-DD&end=YYYY-MM-DD&limit=…
 *
 * A small cached pass-through for Earth Live. USGS and NASA EONET need no key
 * and send open CORS, but the host cache gives both host apps one stable
 * origin, a descriptive User-Agent, parameter validation and an edge cache
 * that respects EONET's 60 requests/minute budget.
 *
 * The endpoints accept only the parameters documented here; this is not an
 * open proxy.
 */

const PREFIX = '/api/mini-apps/v1';
const USGS_URL = 'https://earthquake.usgs.gov/fdsnws/event/1/query';
const EONET_URL = 'https://eonet.gsfc.nasa.gov/api/v3/events';
const USER_AGENT = 'OpenMiniApps/1.0 (+https://sobabear.com)';
const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_SPAN_DAYS = 366;
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
};

function json(body, status = 200, cacheControl = 'no-store', extra = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...CORS,
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': cacheControl,
      ...extra,
    },
  });
}

function methodProblem(request) {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
  if (request.method !== 'GET') {
    return new Response(JSON.stringify({ error: 'Method not allowed' }), {
      status: 405,
      headers: { ...CORS, Allow: 'GET, OPTIONS', 'Content-Type': 'application/json; charset=utf-8' },
    });
  }
  return null;
}

function isoDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}/.test(value)) return '';
  const parsed = Date.parse(value.length === 10 ? `${value}T00:00:00Z` : value);
  return Number.isFinite(parsed) ? new Date(parsed).toISOString() : '';
}

function dateOnly(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return '';
  const parsed = Date.parse(`${value}T00:00:00Z`);
  return Number.isFinite(parsed) ? value : '';
}

function clampInt(value, min, max, fallback) {
  const number = Math.floor(Number(value));
  if (!Number.isFinite(number)) return fallback;
  return Math.min(max, Math.max(min, number));
}

/** Validated, sorted USGS parameters. Returns {error} when invalid. */
export function validateUsgs(searchParams, now = Date.now()) {
  const from = isoDate(searchParams.get('from'));
  const to = isoDate(searchParams.get('to'));
  const minmagText = searchParams.get('minmag') ?? '0';
  const minmag = Number(minmagText);
  const limit = clampInt(searchParams.get('limit'), 1, 5000, 5000);
  if (!from || !to) return { error: 'from and to must be ISO timestamps' };
  const start = Date.parse(from);
  const end = Date.parse(to);
  if (start >= end) return { error: 'from must be before to' };
  if (end - start > MAX_SPAN_DAYS * DAY_MS) return { error: `the range must be ${MAX_SPAN_DAYS} days or less` };
  if (!Number.isFinite(minmag) || minmag < 0 || minmag > 10) return { error: 'minmag must be between 0 and 10' };
  const params = {
    format: 'geojson',
    starttime: from,
    endtime: to,
    minmagnitude: String(minmag),
    orderby: 'time',
    limit: String(limit),
    eventtype: 'earthquake',
  };
  return {
    params,
    cacheSeconds: end < now - DAY_MS ? 21600 : 300,
    staleSeconds: end < now - DAY_MS ? 604800 : 3600,
  };
}

/** Validated, sorted EONET parameters. Returns {error} when invalid. */
export function validateEonet(searchParams, now = Date.now()) {
  const limit = clampInt(searchParams.get('limit'), 1, 1000, 1000);
  const daysText = searchParams.get('days');
  if (daysText !== null) {
    const days = clampInt(daysText, 1, MAX_SPAN_DAYS, 0);
    if (!days) return { error: `days must be between 1 and ${MAX_SPAN_DAYS}` };
    const status = searchParams.get('status');
    const params = { days: String(days), limit: String(limit) };
    if (status !== null) {
      if (status !== 'open' && status !== 'closed') return { error: 'status must be open or closed' };
      params.status = status;
    }
    return { params, cacheSeconds: 300, staleSeconds: 3600 };
  }
  const start = dateOnly(searchParams.get('start'));
  const end = dateOnly(searchParams.get('end'));
  if (!start || !end) return { error: 'start and end must be YYYY-MM-DD dates, or use days' };
  const startMs = Date.parse(`${start}T00:00:00Z`);
  const endMs = Date.parse(`${end}T00:00:00Z`);
  if (startMs > endMs) return { error: 'start must be before end' };
  if (endMs - startMs > MAX_SPAN_DAYS * DAY_MS) return { error: `the range must be ${MAX_SPAN_DAYS} days or less` };
  return {
    params: { start, end, limit: String(limit) },
    cacheSeconds: endMs < now - DAY_MS ? 21600 : 300,
    staleSeconds: endMs < now - DAY_MS ? 604800 : 3600,
  };
}

function upstreamUrl(base, params) {
  const url = new URL(base);
  for (const key of Object.keys(params).sort()) url.searchParams.set(key, params[key]);
  return url.toString();
}

function cacheControl(seconds, staleSeconds) {
  return `public, max-age=${seconds}, s-maxage=${seconds}, stale-while-revalidate=${staleSeconds}`;
}

async function cachedJson(request, { target, cacheSeconds, staleSeconds, cache, waitUntil, fetchImpl, provider }) {
  const key = new Request(request.url, { method: 'GET' });
  if (cache) {
    const cached = await cache.match(key);
    if (cached) return cached;
  }
  let upstream;
  try {
    upstream = await fetchImpl(target, {
      headers: { Accept: 'application/json', 'User-Agent': USER_AGENT },
    });
  } catch (error) {
    console.error(`${provider} request failed:`, error);
    return json({ error: `${provider} is unavailable` }, 502, 'no-store');
  }
  if (!upstream.ok) {
    let body = '';
    try {
      body = await upstream.text();
    } catch {
      body = '';
    }
    let parsed = null;
    try {
      parsed = body ? JSON.parse(body) : null;
    } catch {
      parsed = null;
    }
    return json(
      parsed && typeof parsed === 'object' ? parsed : { error: `${provider} returned ${upstream.status}` },
      upstream.status,
      'no-store',
      { 'X-Earth-Provider': provider },
    );
  }
  let text;
  try {
    text = await upstream.text();
  } catch (error) {
    return json({ error: `${provider} returned an unreadable response` }, 502, 'no-store');
  }
  // The largest valid USGS response in this app is about 1.5 MB. Keep a hard
  // ceiling so a changed upstream cannot turn the route into a memory sink.
  if (text.length > 8 * 1024 * 1024) {
    return json({ error: `${provider} returned an oversized response` }, 502, 'no-store');
  }
  const response = new Response(text, {
    status: 200,
    headers: {
      ...CORS,
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': cacheControl(cacheSeconds, staleSeconds),
      'X-Earth-Provider': provider,
    },
  });
  if (cache) waitUntil(cache.put(key, response.clone()));
  return response;
}

/**
 * @param {Request} request
 * @param {{fetch?: typeof fetch, cache?: {match: Function, put: Function}, waitUntil?: (p: Promise<unknown>) => void, now?: () => number}} [deps]
 */
export async function handleEarthquakes(request, { fetch: fetchImpl = fetch, cache, waitUntil = () => {}, now = () => Date.now() } = {}) {
  const problem = methodProblem(request);
  if (problem) return problem;
  const url = new URL(request.url);
  const validated = validateUsgs(url.searchParams, now());
  if (validated.error) return json({ error: validated.error }, 400);
  return cachedJson(request, {
    target: upstreamUrl(USGS_URL, validated.params),
    cacheSeconds: validated.cacheSeconds,
    staleSeconds: validated.staleSeconds,
    cache,
    waitUntil,
    fetchImpl,
    provider: 'USGS',
  });
}

/**
 * @param {Request} request
 * @param {{fetch?: typeof fetch, cache?: {match: Function, put: Function}, waitUntil?: (p: Promise<unknown>) => void, now?: () => number}} [deps]
 */
export async function handleEonet(request, { fetch: fetchImpl = fetch, cache, waitUntil = () => {}, now = () => Date.now() } = {}) {
  const problem = methodProblem(request);
  if (problem) return problem;
  const url = new URL(request.url);
  const validated = validateEonet(url.searchParams, now());
  if (validated.error) return json({ error: validated.error }, 400);
  return cachedJson(request, {
    target: upstreamUrl(EONET_URL, validated.params),
    cacheSeconds: validated.cacheSeconds,
    staleSeconds: validated.staleSeconds,
    cache,
    waitUntil,
    fetchImpl,
    provider: 'EONET',
  });
}

export { PREFIX, USGS_URL, EONET_URL };
