/**
 * Frankfurter v2 adapter for FX Board. It talks to the sobabear.com cache
 * first when running inside a host, and falls back to the public API so the
 * browser copy and preview keep working without a deployed Worker route.
 *
 * The adapter owns request de-duplication and error mapping only. Durable
 * caching lives in the app (IndexedDB), which is what makes offline
 * conversion possible.
 */

import {
  buildRateTable,
  normalizeCurrencies,
  normalizeRates,
  observationDate,
  seriesPoints,
} from './fx.js';

const FRANKFURTER = 'https://api.frankfurter.dev/v2';
const PROXY_PATH = '/api/mini-apps/v1/currency';

export class ProviderError extends Error {
  constructor(code, message, { status = 0, url = '', cause } = {}) {
    super(message || code);
    this.name = 'ProviderError';
    this.code = code;
    this.status = status;
    this.url = url;
    this.cause = cause;
  }
}

export function buildUrl(base, path, params = {}) {
  const root = String(base || '').replace(/\/+$/, '');
  const suffix = path.startsWith('/') ? path : `/${path}`;
  const query = new URLSearchParams();
  for (const key of Object.keys(params).sort()) {
    const value = params[key];
    if (value === undefined || value === null || value === '') continue;
    query.set(key, String(value));
  }
  const search = query.toString();
  return `${root}${suffix}${search ? `?${search}` : ''}`;
}

function isAbort(error) {
  return Boolean(error && (error.name === 'AbortError' || error.code === 'aborted' || error.code === 'ABORT_ERR'));
}

function isFallbackWorthy(error) {
  if (!error) return true;
  if (error.code === 'invalid' || error.code === 'rate_limited' || error.code === 'aborted') return false;
  return true;
}

/**
 * @param {{
 *   platformOrigin?: string,
 *   inSnapnote?: boolean,
 *   fetchImpl?: typeof fetch,
 *   directBase?: string,
 *   proxyPath?: string,
 * }} [options]
 */
export function createProvider({
  platformOrigin = 'https://sobabear.com',
  inSnapnote = false,
  fetchImpl = fetch,
  directBase = FRANKFURTER,
  proxyPath = PROXY_PATH,
} = {}) {
  const proxyBase = `${String(platformOrigin || 'https://sobabear.com').replace(/\/+$/, '')}${proxyPath}`;
  const bases = inSnapnote ? [proxyBase, directBase] : [directBase, proxyBase];
  const inflight = new Map();

  function sourceFor(url) {
    return url.startsWith(proxyBase) ? 'sobabear' : 'frankfurter';
  }

  function attempt(url, signal) {
    if (inflight.has(url)) return inflight.get(url);
    const promise = (async () => {
      let response;
      try {
        response = await fetchImpl(url, {
          method: 'GET',
          signal,
          cache: 'no-store',
          headers: { Accept: 'application/json' },
        });
      } catch (error) {
        if (isAbort(error)) throw new ProviderError('aborted', 'Request aborted', { url, cause: error });
        throw new ProviderError('network', 'Network unavailable', { url, cause: error });
      }
      if (!response || !response.ok) {
        const status = (response && response.status) || 0;
        let body = null;
        try {
          body = response && response.json ? await response.json() : null;
        } catch {
          body = null;
        }
        const code =
          status === 404 || status === 405 || status === 401 || status === 403
            ? 'proxy_unavailable'
            : status === 422 || status === 400
              ? 'invalid'
              : status === 429
                ? 'rate_limited'
                : status >= 500
                  ? 'server'
                  : 'http';
        throw new ProviderError(code, (body && body.message) || `HTTP ${status || 'error'}`, { status, url });
      }
      let json;
      try {
        json = await response.json();
      } catch (error) {
        throw new ProviderError('bad_response', 'The rate service returned an unreadable response', { url, cause: error });
      }
      return { json, source: sourceFor(url), url };
    })().finally(() => inflight.delete(url));
    inflight.set(url, promise);
    return promise;
  }

  async function request(path, params, { signal } = {}) {
    let lastError;
    for (const base of bases) {
      const url = buildUrl(base, path, params);
      try {
        return await attempt(url, signal);
      } catch (error) {
        if (isAbort(error) || signal?.aborted) throw error;
        lastError = error;
        if (!isFallbackWorthy(error)) throw error;
      }
    }
    throw lastError || new ProviderError('network', 'Network unavailable');
  }

  async function currencies({ signal } = {}) {
    const { json, source } = await request('/currencies', {}, { signal });
    const list = normalizeCurrencies(json);
    if (!list.length) throw new ProviderError('bad_response', 'No currencies returned');
    return { list, source };
  }

  async function latest(base, quotes, { signal } = {}) {
    const list = [...new Set((quotes || []).map((code) => String(code).toUpperCase()).filter(Boolean))];
    if (!list.length) throw new ProviderError('invalid', 'No currencies selected');
    const { json, source } = await request('/rates', { base: String(base).toUpperCase(), quotes: list.join(',') }, { signal });
    const rows = normalizeRates(json);
    if (!rows.length) throw new ProviderError('bad_response', 'No rates returned');
    return { ...buildRateTable(rows, base), source, rows };
  }

  async function series(base, quote, from, to, group, { signal } = {}) {
    const params = { base: String(base).toUpperCase(), quotes: String(quote).toUpperCase(), from, to };
    if (group) params.group = group;
    const { json, source } = await request('/rates', params, { signal });
    const rows = normalizeRates(json);
    return { points: seriesPoints(rows, base, quote), source, rows };
  }

  async function historical(base, quote, date, { signal } = {}) {
    const params = {
      base: String(base).toUpperCase(),
      quotes: String(quote).toUpperCase(),
      date,
      expand: 'providers',
    };
    const { json, source } = await request('/rates', params, { signal });
    const rows = normalizeRates(json);
    if (!rows.length) throw new ProviderError('not_found', 'No rate for that date');
    const table = buildRateTable(rows, base, date);
    return {
      ...table,
      observationDate: observationDate(rows, date),
      source,
      rows,
    };
  }

  return { currencies, latest, series, historical, proxyBase, directBase };
}
