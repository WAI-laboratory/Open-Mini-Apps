/**
 * GET /api/mini-apps/v1/crypto/tickers?symbols=BTC,ETH,...
 *
 * A small, cached pass-through to Kraken's public Ticker endpoint for Coin
 * Board. Kraken needs no key and sends CORS headers, but the host cache gives
 * the app one stable origin, a descriptive User-Agent, symbol validation and
 * an edge cache so every open board shares one upstream request.
 *
 * Only the symbols listed here can be requested; this is not an open proxy.
 */

const PREFIX = '/api/mini-apps/v1/crypto';
const KRAKEN_TICKER = 'https://api.kraken.com/0/public/Ticker';
const USER_AGENT = 'OpenMiniApps/1.0 (+https://sobabear.com)';
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
};

/** Coin symbol → Kraken pair name, kept in step with apps/coin-board/src/markets.js. */
export const SYMBOLS = Object.freeze({
  BTC: 'XBTUSD',
  ETH: 'ETHUSD',
  XRP: 'XRPUSD',
  SOL: 'SOLUSD',
  DOGE: 'XDGUSD',
  ADA: 'ADAUSD',
  LINK: 'LINKUSD',
  LTC: 'LTCUSD',
  BCH: 'BCHUSD',
  XLM: 'XLMUSD',
  AVAX: 'AVAXUSD',
  DOT: 'DOTUSD',
  ATOM: 'ATOMUSD',
  UNI: 'UNIUSD',
});

export const DEFAULT_SYMBOLS = Object.freeze(['BTC', 'ETH', 'XRP', 'SOL', 'DOGE', 'ADA', 'LINK', 'LTC']);
export const MAX_SYMBOLS = 20;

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

/**
 * Validates the `symbols` query. Returns `{ symbols }` in canonical sorted
 * order, or `{ error }` with a client-facing message.
 */
export function validateSymbols(searchParams) {
  const raw = searchParams.get('symbols');
  if (raw === null) return { symbols: [...DEFAULT_SYMBOLS].sort() };
  if (!raw.trim()) return { error: 'symbols cannot be empty' };
  const parts = raw.split(',').map((part) => part.trim().toUpperCase());
  if (parts.length > MAX_SYMBOLS) return { error: `symbols has too many entries (max ${MAX_SYMBOLS})` };
  const unique = [...new Set(parts)].sort();
  if (unique.some((symbol) => !Object.prototype.hasOwnProperty.call(SYMBOLS, symbol))) {
    return { error: 'symbols must be supported coin symbols' };
  }
  return { symbols: unique };
}

/**
 * @param {Request} request
 * @param {{ fetch?: typeof fetch, cache?: { match: Function, put: Function }, waitUntil?: (p: Promise<unknown>) => void }} [deps]
 */
export async function handleCrypto(request, { fetch: fetchImpl = fetch, cache, waitUntil = () => {} } = {}) {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
  if (request.method !== 'GET') {
    return new Response(JSON.stringify({ error: 'Method not allowed' }), {
      status: 405,
      headers: { ...CORS, Allow: 'GET, OPTIONS', 'Content-Type': 'application/json; charset=utf-8' },
    });
  }
  const url = new URL(request.url);
  if (url.pathname !== PREFIX && url.pathname !== `${PREFIX}/tickers`) {
    return json({ error: 'Not found' }, 404);
  }
  const { symbols, error } = validateSymbols(url.searchParams);
  if (error) return json({ error }, 400);

  const key = new Request(`${url.origin}${PREFIX}/tickers?symbols=${symbols.join(',')}`, { method: 'GET' });
  if (cache) {
    const cached = await cache.match(key);
    if (cached) return cached;
  }

  const pairs = symbols.map((symbol) => SYMBOLS[symbol]).join(',');
  let upstream;
  try {
    upstream = await fetchImpl(`${KRAKEN_TICKER}?pair=${encodeURIComponent(pairs)}`, {
      headers: { Accept: 'application/json', 'User-Agent': USER_AGENT },
    });
  } catch (fetchError) {
    console.error('Kraken ticker request failed:', fetchError);
    return json({ error: 'Market data is unavailable right now' }, 502);
  }

  const text = await upstream.text();
  let parsed = null;
  try {
    parsed = JSON.parse(text);
  } catch {
    parsed = null;
  }
  if (!upstream.ok) {
    const status = upstream.status >= 400 && upstream.status < 600 ? upstream.status : 502;
    return json({ error: (parsed && parsed.error) || `Kraken returned ${upstream.status}` }, status, 'no-store');
  }
  if (!parsed || typeof parsed !== 'object' || !parsed.result || typeof parsed.result !== 'object') {
    return json({ error: 'Market data is unavailable right now' }, 502);
  }
  if (Array.isArray(parsed.error) && parsed.error.length) {
    return json({ error: `Kraken rejected the request: ${parsed.error.join(', ')}` }, 502);
  }
  if (!Object.keys(parsed.result).length) {
    return json({ error: 'No tickers returned' }, 502);
  }

  const response = new Response(JSON.stringify(parsed), {
    status: 200,
    headers: {
      ...CORS,
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'public, max-age=10, s-maxage=30, stale-while-revalidate=60',
    },
  });
  if (cache) waitUntil(cache.put(key, response.clone()));
  return response;
}
