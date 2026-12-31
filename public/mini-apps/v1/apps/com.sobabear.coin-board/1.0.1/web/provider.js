/**
 * Data adapter for Coin Board. It talks to Kraken's public Ticker endpoint
 * and Frankfurter v2 directly on the web, and prefers the cached sobabear.com
 * routes inside a host. Each request falls back to the other path when the
 * first one is unreachable.
 *
 * The adapter owns request de-duplication, timeouts (through the caller's
 * AbortSignal) and error mapping. Durable caching lives in the app (IndexedDB).
 */

import {
  CRYPTO_PAIRS,
  normalizeFiatCurrencies,
  normalizeFiatRates,
  normalizeKrakenTickers,
} from './markets.js';

const KRAKEN = 'https://api.kraken.com/0/public';
const FRANKFURTER = 'https://api.frankfurter.dev/v2';
const CRYPTO_PROXY_PATH = '/api/mini-apps/v1/crypto/tickers';
const FIAT_PROXY_PATH = '/api/mini-apps/v1/currency';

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
  const suffix = !path ? '' : path.startsWith('/') ? path : `/${path}`;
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
 *   directCryptoBase?: string,
 *   directFiatBase?: string,
 *   proxyCryptoPath?: string,
 *   proxyFiatPath?: string,
 * }} [options]
 */
export function createProvider({
  platformOrigin = 'https://sobabear.com',
  inSnapnote = false,
  fetchImpl = fetch,
  directCryptoBase = KRAKEN,
  directFiatBase = FRANKFURTER,
  proxyCryptoPath = CRYPTO_PROXY_PATH,
  proxyFiatPath = FIAT_PROXY_PATH,
} = {}) {
  const origin = String(platformOrigin || 'https://sobabear.com').replace(/\/+$/, '');
  const proxyCryptoBase = `${origin}${proxyCryptoPath}`;
  const proxyFiatBase = `${origin}${proxyFiatPath}`;
  const inflight = new Map();

  function attempt(url, source, signal) {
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
        throw new ProviderError(code, (body && body.error) || (body && body.message) || `HTTP ${status || 'error'}`, { status, url });
      }
      let json;
      try {
        json = await response.json();
      } catch (error) {
        throw new ProviderError('bad_response', 'The market service returned an unreadable response', { url, cause: error });
      }
      return { json, source, url };
    })().finally(() => inflight.delete(url));
    inflight.set(url, promise);
    return promise;
  }

  async function prices(symbols, { signal } = {}) {
    const list = [...new Set(symbols || [])].filter((symbol) => CRYPTO_PAIRS[symbol]).sort();
    if (!list.length) throw new ProviderError('invalid', 'No supported coins selected');

    const proxyUrl = buildUrl(proxyCryptoBase, '', { symbols: list.join(',') });
    const directUrl = buildUrl(directCryptoBase, '/Ticker', { pair: list.map((symbol) => CRYPTO_PAIRS[symbol]).join(',') });
    const sources = inSnapnote
      ? [
          { url: proxyUrl, source: 'sobabear' },
          { url: directUrl, source: 'kraken' },
        ]
      : [
          { url: directUrl, source: 'kraken' },
          { url: proxyUrl, source: 'sobabear' },
        ];

    let lastError;
    for (const item of sources) {
      try {
        const { json, source } = await attempt(item.url, item.source, signal);
        if (json && Array.isArray(json.error) && json.error.length) {
          throw new ProviderError('bad_response', String(json.error[0] || 'Market service rejected the request'), { url: item.url });
        }
        const pricesMap = normalizeKrakenTickers(json);
        if (!Object.keys(pricesMap).length) throw new ProviderError('bad_response', 'No prices returned', { url: item.url });
        return { prices: pricesMap, source };
      } catch (error) {
        if (isAbort(error) || error.code === 'aborted' || signal?.aborted) throw error;
        lastError = error;
        if (!isFallbackWorthy(error)) throw error;
      }
    }
    throw lastError || new ProviderError('network', 'Network unavailable');
  }

  async function fiat({ signal } = {}) {
    const sources = inSnapnote
      ? [
          { base: proxyFiatBase, source: 'sobabear' },
          { base: directFiatBase, source: 'frankfurter' },
        ]
      : [
          { base: directFiatBase, source: 'frankfurter' },
          { base: proxyFiatBase, source: 'sobabear' },
        ];

    let lastError;
    for (const item of sources) {
      try {
        const [currenciesResponse, ratesResponse] = await Promise.all([
          attempt(buildUrl(item.base, '/currencies'), item.source, signal),
          attempt(buildUrl(item.base, '/rates', { base: 'USD' }), item.source, signal),
        ]);
        const currencies = normalizeFiatCurrencies(currenciesResponse.json);
        const table = normalizeFiatRates(ratesResponse.json);
        if (!currencies.length || !table) {
          throw new ProviderError('bad_response', 'No reference rates returned', { url: buildUrl(item.base, '/rates', { base: 'USD' }) });
        }
        return { currencies, rates: table.rates, date: table.date, source: item.source };
      } catch (error) {
        if (isAbort(error) || error.code === 'aborted' || signal?.aborted) throw error;
        lastError = error;
        if (!isFallbackWorthy(error)) throw error;
      }
    }
    throw lastError || new ProviderError('network', 'Network unavailable');
  }

  return { prices, fiat, proxyCryptoBase, proxyFiatBase, directCryptoBase, directFiatBase };
}
