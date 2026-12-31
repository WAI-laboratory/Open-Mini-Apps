/**
 * Earth Live — provider adapters for the USGS earthquake catalogue and
 * NASA EONET v3.
 *
 * The adapters own URL construction, timeouts, bounded retries, in-flight
 * de-duplication and a short in-memory response cache. They return the
 * provider's JSON unchanged; earth.js normalizes it. The optional sobabear.com
 * proxy is tried first inside a host (where direct external requests may be
 * restricted) and second on the web, so an undeployed proxy never breaks the
 * browser copy.
 */

export const USGS_BASE = 'https://earthquake.usgs.gov/fdsnws/event/1/query';
export const EONET_BASE = 'https://eonet.gsfc.nasa.gov/api/v3/events';
export const PROXY_PREFIX = '/api/mini-apps/v1';

const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_LIMIT = 5000;
const DEFAULT_TIMEOUT = 15000;
const DEFAULT_TTL = 4 * 60 * 1000;
const MAX_CACHE_ENTRIES = 12;

export class ProviderError extends Error {
  constructor(code, message, { status = 0, url = '', retryAfterMs = 0, cause } = {}) {
    super(message || code);
    this.name = 'ProviderError';
    this.code = code;
    this.status = status;
    this.url = url;
    this.retryAfterMs = retryAfterMs;
    this.cause = cause;
  }
}

const isFiniteNumber = (value) => typeof value === 'number' && Number.isFinite(value);

function iso(value) {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return '';
  return date.toISOString();
}

function dateOnly(value) {
  const text = iso(value);
  return text ? text.slice(0, 10) : '';
}

function positiveInteger(value, fallback, max) {
  const number = Math.floor(Number(value));
  if (!Number.isFinite(number) || number < 1) return fallback;
  return Math.min(max, number);
}

/** Validates and sorts the args the Worker and direct URLs accept. */
export function usgsParams(query) {
  const from = Number(query && query.from);
  const to = Number(query && query.to);
  const minMagnitude = Number(query && query.minMagnitude);
  if (!isFiniteNumber(from) || !isFiniteNumber(to) || from >= to) {
    throw new ProviderError('invalid', 'A valid earthquake time range is required');
  }
  if (!isFiniteNumber(minMagnitude) || minMagnitude < 0 || minMagnitude > 10) {
    throw new ProviderError('invalid', 'Minimum magnitude must be between 0 and 10');
  }
  const limit = positiveInteger(query && query.limit, MAX_LIMIT, MAX_LIMIT);
  return {
    format: 'geojson',
    starttime: iso(from),
    endtime: iso(to),
    minmagnitude: String(minMagnitude),
    orderby: 'time',
    limit: String(limit),
    eventtype: 'earthquake',
  };
}

/** EONET wants either days + status, or a start/end date pair. */
export function eonetParams(query) {
  const limit = positiveInteger(query && query.limit, 1000, 1000);
  if (isFiniteNumber(Number(query && query.days)) && Number(query.days) > 0) {
    const days = Math.min(366, Math.max(1, Math.floor(Number(query.days))));
    const params = { days: String(days), limit: String(limit) };
    if (query && (query.status === 'open' || query.status === 'closed')) params.status = query.status;
    return params;
  }
  const from = Number(query && query.from);
  const to = Number(query && query.to);
  if (!isFiniteNumber(from) || !isFiniteNumber(to) || from > to) {
    throw new ProviderError('invalid', 'A valid EONET date range is required');
  }
  return {
    start: dateOnly(from),
    end: dateOnly(to),
    limit: String(limit),
  };
}

export function buildUrl(base, params = {}) {
  const root = String(base || '').replace(/\/+$/, '');
  const search = new URLSearchParams();
  for (const key of Object.keys(params).sort()) {
    const value = params[key];
    if (value === undefined || value === null || value === '') continue;
    search.set(key, String(value));
  }
  const query = search.toString();
  return query ? `${root}?${query}` : root;
}

/** The Worker's compact parameter names. */
export function proxyParams(query, kind) {
  if (kind === 'usgs') {
    const params = usgsParams(query);
    return {
      from: params.starttime,
      to: params.endtime,
      minmag: params.minmagnitude,
      limit: params.limit,
    };
  }
  return eonetParams(query);
}

export function proxyBase(platformOrigin) {
  const origin = String(platformOrigin || '').replace(/\/+$/, '');
  return /^https:\/\//i.test(origin) ? `${origin}${PROXY_PREFIX}` : '';
}

export function proxyUrl(origin, kind, query) {
  const base = proxyBase(origin);
  if (!base) return '';
  return buildUrl(`${base}/${kind === 'usgs' ? 'earthquakes' : 'eonet'}`, proxyParams(query, kind));
}

export function directUrl(kind, query) {
  return buildUrl(kind === 'usgs' ? USGS_BASE : EONET_BASE, kind === 'usgs' ? usgsParams(query) : eonetParams(query));
}

/** Stable, bounded delay. A long Retry-After stops retrying instead. */
export function retryDelay(attempt, retryAfterMs = 0) {
  const index = Math.max(0, Math.floor(attempt));
  if (isFiniteNumber(retryAfterMs) && retryAfterMs > 10000) return null;
  return Math.max(isFiniteNumber(retryAfterMs) ? retryAfterMs : 0, 550 * 2 ** index);
}

function retryAfterFrom(response) {
  const value = response && response.headers && typeof response.headers.get === 'function' ? response.headers.get('Retry-After') : null;
  if (!value) return 0;
  const seconds = Number(value);
  if (Number.isFinite(seconds)) return Math.max(0, seconds * 1000);
  const date = Date.parse(value);
  return Number.isFinite(date) ? Math.max(0, date - Date.now()) : 0;
}

function statusCode(status) {
  if (status === 400 || status === 422) return 'invalid';
  if (status === 401 || status === 403 || status === 404 || status === 405) return 'proxy_unavailable';
  if (status === 429) return 'rate_limited';
  if (status >= 500) return 'server';
  return 'http';
}

function isAbort(error) {
  return Boolean(error && (error.name === 'AbortError' || error.code === 'ABORT_ERR' || error.code === 'aborted'));
}

function fallbackWorthy(error) {
  if (!error) return true;
  if (error.code === 'aborted' || error.code === 'invalid') return false;
  return true;
}

/**
 * @param {{
 *   fetchImpl?: typeof fetch,
 *   platformOrigin?: string,
 *   inHost?: boolean,
 *   timeoutMs?: number,
 *   ttlMs?: number,
 *   retries?: number,
 *   sleep?: (ms: number) => Promise<void>,
 *   now?: () => number,
 * }} [options]
 */
export function createEarthProvider({
  fetchImpl = fetch,
  platformOrigin = 'https://sobabear.com',
  inHost = false,
  timeoutMs = DEFAULT_TIMEOUT,
  ttlMs = DEFAULT_TTL,
  retries = 2,
  sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  now = () => Date.now(),
} = {}) {
  const cache = new Map();
  const inflight = new Map();
  const signalIds = new WeakMap();
  let nextSignalId = 1;

  function signalKey(signal) {
    if (!signal) return 'none';
    if (!signalIds.has(signal)) signalIds.set(signal, nextSignalId++);
    return `s${signalIds.get(signal)}`;
  }

  function pruneCache() {
    while (cache.size > MAX_CACHE_ENTRIES) {
      const oldest = [...cache.entries()].sort((a, b) => a[1].at - b[1].at)[0];
      if (!oldest) break;
      cache.delete(oldest[0]);
    }
  }

  async function attempt(url, externalSignal) {
    const controller = new AbortController();
    let timedOut = false;
    let timer;
    const onAbort = () => controller.abort();
    if (externalSignal) {
      if (externalSignal.aborted) throw new ProviderError('aborted', 'Request aborted', { url });
      externalSignal.addEventListener('abort', onAbort, { once: true });
    }
    timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, timeoutMs);
    try {
      let response;
      try {
        response = await fetchImpl(url, {
          method: 'GET',
          signal: controller.signal,
          cache: 'no-store',
          headers: { Accept: 'application/json' },
        });
      } catch (error) {
        if (externalSignal && externalSignal.aborted) throw new ProviderError('aborted', 'Request aborted', { url, cause: error });
        if (timedOut) throw new ProviderError('timeout', 'The provider took too long to answer', { url, cause: error });
        if (isAbort(error)) throw new ProviderError('aborted', 'Request aborted', { url, cause: error });
        throw new ProviderError('network', 'The provider could not be reached', { url, cause: error });
      }
      if (!response || !response.ok) {
        const status = (response && response.status) || 0;
        throw new ProviderError(statusCode(status), `Provider returned ${status || 'an error'}`, {
          status,
          url,
          retryAfterMs: retryAfterFrom(response),
        });
      }
      try {
        return await response.json();
      } catch (error) {
        throw new ProviderError('bad_response', 'The provider returned unreadable JSON', { url, cause: error });
      }
    } finally {
      clearTimeout(timer);
      if (externalSignal) externalSignal.removeEventListener('abort', onAbort);
    }
  }

  async function request(url, { signal, force = false } = {}) {
    if (!url) throw new ProviderError('invalid', 'No provider URL');
    const cached = cache.get(url);
    if (!force && cached && now() - cached.at < ttlMs) return { json: cached.json, url, cached: true };
    const key = `${url}|${signalKey(signal)}`;
    if (inflight.has(key)) return inflight.get(key);
    const promise = (async () => {
      let lastError;
      for (let attemptIndex = 0; attemptIndex <= retries; attemptIndex += 1) {
        try {
          const json = await attempt(url, signal);
          cache.set(url, { json, at: now() });
          pruneCache();
          return { json, url, cached: false };
        } catch (error) {
          lastError = error;
          if (signal && signal.aborted) throw new ProviderError('aborted', 'Request aborted', { url });
          if (error && ['aborted', 'invalid', 'proxy_unavailable'].includes(error.code)) throw error;
          if (attemptIndex >= retries) throw error;
          const delay = retryDelay(attemptIndex, error && error.retryAfterMs);
          if (delay === null) throw error;
          await sleep(delay);
        }
      }
      throw lastError || new ProviderError('network', 'The provider could not be reached', { url });
    })().finally(() => inflight.delete(key));
    inflight.set(key, promise);
    return promise;
  }

  function candidateUrls(kind, query) {
    const direct = directUrl(kind, query);
    const proxy = proxyUrl(platformOrigin, kind, query);
    if (!proxy) return [{ url: direct, via: 'direct' }];
    return inHost
      ? [{ url: proxy, via: 'proxy' }, { url: direct, via: 'direct' }]
      : [{ url: direct, via: 'direct' }, { url: proxy, via: 'proxy' }];
  }

  async function fetchFrom(kind, query, { signal, force = false } = {}) {
    let lastError;
    for (const candidate of candidateUrls(kind, query)) {
      try {
        const result = await request(candidate.url, { signal, force });
        return { ...result, via: candidate.via, candidateUrl: candidate.url };
      } catch (error) {
        lastError = error;
        if (!fallbackWorthy(error)) throw error;
      }
    }
    throw lastError || new ProviderError('network', 'The provider could not be reached');
  }

  return {
    usgs(query, options) {
      return fetchFrom('usgs', query, options);
    },
    eonet(query, options) {
      return fetchFrom('eonet', query, options);
    },
    clearCache() {
      cache.clear();
    },
    cacheSize() {
      return cache.size;
    },
    proxyOrigin: proxyBase(platformOrigin),
  };
}

/** True when a retry can be useful for this error. */
export function retryable(error) {
  return Boolean(error && !['aborted', 'invalid', 'proxy_unavailable'].includes(error.code));
}

/** Exposed for tests: a readable message without leaking a response body. */
export function providerErrorMessage(error) {
  if (!error) return '';
  if (error.code === 'rate_limited') return 'The provider asked us to slow down.';
  if (error.code === 'timeout') return 'The provider took too long to answer.';
  if (error.code === 'network') return 'The provider could not be reached.';
  if (error.code === 'bad_response') return 'The provider returned an unreadable response.';
  if (error.code === 'server') return 'The provider is having trouble right now.';
  return 'The provider is unavailable.';
}

export { DAY_MS, MAX_LIMIT };
