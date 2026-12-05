/**
 * GET /api/mini-apps/v1/fx: public reference exchange rates for the Units
 * mini-app, from the European Central Bank's daily feed. The feed needs no
 * key and changes once per working day, so the response is cached at the
 * edge for hours. Mini-apps call it from their own origin, so CORS is open;
 * the data is public and no credentials are involved.
 */

export const ECB_DAILY_URL = 'https://www.ecb.europa.eu/stats/eurofxref/eurofxref-daily.xml';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
};

/** Parses the ECB eurofxref-daily.xml document. Throws when the shape is not what the ECB publishes. */
export function parseEcbDaily(xml) {
  const date = /<Cube\s+time=['"](\d{4}-\d{2}-\d{2})['"]/.exec(xml)?.[1];
  if (!date) throw new Error('ECB feed has no date');
  const rates = {};
  const pattern = /<Cube\s+currency=['"]([A-Z]{3})['"]\s+rate=['"]([0-9.]+)['"]\s*\/>/g;
  let match;
  while ((match = pattern.exec(xml)) !== null) {
    const rate = Number(match[2]);
    if (Number.isFinite(rate) && rate > 0) rates[match[1]] = rate;
  }
  if (Object.keys(rates).length < 10) throw new Error('ECB feed has too few rates');
  return { base: 'EUR', date, rates, source: 'European Central Bank euro foreign exchange reference rates' };
}

function json(body, status, cacheControl) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': cacheControl },
  });
}

/**
 * @param {Request} request
 * @param {{ fetch?: typeof fetch, cache?: Cache, waitUntil?: (p: Promise<unknown>) => void }} [deps]
 */
export async function handleFx(request, { fetch: fetchImpl = fetch, cache, waitUntil = () => {} } = {}) {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
  if (request.method !== 'GET') {
    return new Response(JSON.stringify({ error: 'Method not allowed' }), {
      status: 405,
      headers: { ...CORS, Allow: 'GET, OPTIONS', 'Content-Type': 'application/json; charset=utf-8' },
    });
  }
  const key = new Request(new URL(request.url).origin + '/api/mini-apps/v1/fx', { method: 'GET' });
  const cached = cache && (await cache.match(key));
  if (cached) return cached;
  try {
    const upstream = await fetchImpl(ECB_DAILY_URL, { headers: { Accept: 'application/xml' } });
    if (!upstream.ok) throw new Error(`ECB returned ${upstream.status}`);
    const response = json(parseEcbDaily(await upstream.text()), 200, 'public, max-age=3600, s-maxage=21600, stale-while-revalidate=86400');
    if (cache) waitUntil(cache.put(key, response.clone()));
    return response;
  } catch (error) {
    console.error('Exchange rates unavailable:', error);
    return json({ error: 'Exchange rates are unavailable right now' }, 502, 'no-store');
  }
}
