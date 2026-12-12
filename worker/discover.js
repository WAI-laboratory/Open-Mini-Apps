/**
 * GET /api/mini-apps/v1/discover
 *
 * Unsigned, advisory ordering for store sections. The signed catalog remains
 * the only source of installable apps: clients intersect these ids with the
 * catalog, ignore unknown ids, and keep working when this endpoint is offline
 * or has too little data.
 *
 * Rankings come from native installs and detail views in Analytics Engine:
 *   - trending: installs in the last 7 days
 *   - popular:  installs in the last 30 days
 *   - new:      first published in the last 14 days
 *   - featured: editorial ids from site.config.json
 *
 * Counts are never returned. The operator stats endpoint remains the place to
 * read raw numbers. The response is cached at the edge and contains no user
 * identifiers or per-user data.
 */

import config from '../site.config.json';
import { analyticsEngineQuery } from './cloudflare.js';
import { apps as ledgerApps, DATASET } from './events.js';

const PREFIX = '/api/mini-apps/v1';
const DAY = 24 * 60 * 60 * 1000;
const WEEK_DAYS = 7;
const MONTH_DAYS = 30;
const NEW_DAYS = 14;
const MIN_INSTALLS = 3;
const MIN_RANKED_APPS = 3;
const LIMIT = 5;
const MAX_PER_CATEGORY = 2;
const CACHE_SECONDS = 300;

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
};

function json(body, status, cacheControl, extra = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...CORS,
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': cacheControl,
      'X-Content-Type-Options': 'nosniff',
      ...extra,
    },
  });
}

function methodProblem(request) {
  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: { ...CORS, 'Access-Control-Max-Age': '86400' } });
  }
  if (request.method !== 'GET') {
    return json({ error: 'method_not_allowed' }, 405, 'no-store', { Allow: 'GET, OPTIONS' });
  }
  return null;
}

function number(value) {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
}

/**
 * Ranks rows by installs, then detail views, then slug. At most
 * MAX_PER_CATEGORY apps from one category keep a small catalog varied.
 * Apps under MIN_INSTALLS in the window are left out entirely.
 */
export function rankApps(rows, appsById, {
  installs,
  views,
  limit = LIMIT,
  minimum = MIN_INSTALLS,
  perCategory = MAX_PER_CATEGORY,
} = {}) {
  const unique = new Map();
  for (const row of rows) {
    if (!unique.has(row.appId)) unique.set(row.appId, row);
  }
  const sorted = [...unique.values()]
    .map((row) => ({ row, app: appsById.get(row.appId) }))
    .filter(({ row, app }) => app && number(row[installs]) >= minimum)
    .sort((a, b) =>
      number(b.row[installs]) - number(a.row[installs]) ||
      number(b.row[views]) - number(a.row[views]) ||
      a.app.slug.localeCompare(b.app.slug));

  const ranked = [];
  const counts = new Map();
  for (const { app } of sorted) {
    const category = app.category;
    if (category && (counts.get(category) ?? 0) >= perCategory) continue;
    ranked.push({ id: app.id, slug: app.slug });
    if (category) counts.set(category, (counts.get(category) ?? 0) + 1);
    if (ranked.length >= limit) break;
  }
  return ranked;
}

/** Pure builder used by the handler and the tests. `now` is milliseconds. */
export function buildDiscover({ now, catalog, rows = [], analyticsStatus = 'ok', featured = [] }) {
  const appsById = new Map(catalog.map((app) => [app.id, app]));
  const trending = analyticsStatus === 'ok'
    ? rankApps(rows, appsById, { installs: 'installs7', views: 'views7' })
    : [];
  const popular = analyticsStatus === 'ok'
    ? rankApps(rows, appsById, { installs: 'installs30', views: 'views30' })
    : [];

  const featuredApps = [];
  const featuredIds = new Set();
  for (const id of Array.isArray(featured) ? featured : []) {
    if (typeof id !== 'string' || featuredIds.has(id)) continue;
    const app = appsById.get(id);
    if (!app) continue;
    featuredIds.add(id);
    featuredApps.push({ id: app.id, slug: app.slug });
    if (featuredApps.length >= 3) break;
  }

  const shown = new Set([...featuredApps, ...trending, ...popular].map((app) => app.id));
  const newApps = catalog
    .filter((app) => !shown.has(app.id))
    .filter((app) => {
      const first = Date.parse(app.firstPublishedAt ?? app.publishedAt);
      return Number.isFinite(first) && first <= now && first >= now - NEW_DAYS * DAY;
    })
    .sort((a, b) =>
      Date.parse(b.firstPublishedAt ?? b.publishedAt) - Date.parse(a.firstPublishedAt ?? a.publishedAt) ||
      a.slug.localeCompare(b.slug))
    .slice(0, LIMIT)
    .map((app) => ({ id: app.id, slug: app.slug }));

  const sections = [];
  if (featuredApps.length) sections.push({ id: 'featured', window: null, basis: 'editorial', apps: featuredApps });
  if (trending.length >= MIN_RANKED_APPS) sections.push({ id: 'trending', window: 'week', basis: 'native_installs', apps: trending });
  if (popular.length >= MIN_RANKED_APPS) sections.push({ id: 'popular', window: 'month', basis: 'native_installs', apps: popular });
  if (newApps.length) sections.push({ id: 'new', window: null, basis: 'first_published_at', apps: newApps });

  const status = analyticsStatus === 'ok'
    ? (trending.length >= MIN_RANKED_APPS || popular.length >= MIN_RANKED_APPS ? 'ok' : 'insufficient_data')
    : 'unavailable';

  return {
    schemaVersion: 1,
    generatedAt: new Date(now).toISOString(),
    status,
    windows: {
      week: { from: new Date(now - WEEK_DAYS * DAY).toISOString(), to: new Date(now).toISOString() },
      month: { from: new Date(now - MONTH_DAYS * DAY).toISOString(), to: new Date(now).toISOString() },
    },
    sections,
  };
}

/**
 * Reads the signed catalog the site already serves, for ids, categories and
 * first-publish dates. The signature is verified by the clients; this read is
 * only for advisory ordering, and the ids are intersected with each client's
 * own catalog again.
 */
async function readCatalog(request, env) {
  if (!env.ASSETS) return fallbackCatalog();
  const url = new URL(`${config.distPath}/catalog.json`, request.url);
  const response = await env.ASSETS.fetch(new Request(url, { headers: { Accept: 'application/json' } }));
  if (!response.ok) throw new Error(`catalog returned ${response.status}`);
  const envelope = await response.json();
  if (typeof envelope?.payload !== 'string') throw new Error('catalog payload missing');
  const payload = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(envelope.payload), (char) => char.charCodeAt(0))));
  const firstPublished = new Map(ledgerApps.map((app) => [app.id, app.firstPublishedAt]));
  return (payload.apps ?? [])
    .filter((app) => app && app.status === 'published' && typeof app.id === 'string' && typeof app.slug === 'string')
    .map((app) => ({
      id: app.id,
      slug: app.slug,
      category: app.category,
      publishedAt: app.publishedAt,
      firstPublishedAt: firstPublished.get(app.id) ?? app.publishedAt,
    }));
}

/** Used only when the catalog asset cannot be read; enough to keep the endpoint honest. */
function fallbackCatalog() {
  return ledgerApps
    .filter((app) => typeof app.slug === 'string')
    .map((app) => ({
      id: app.id,
      slug: app.slug,
      category: app.category,
      publishedAt: app.publishedAt,
      firstPublishedAt: app.firstPublishedAt,
    }));
}

function sqlDate(ms) {
  return new Date(ms).toISOString().slice(0, 19).replace('T', ' ');
}

async function readAnalytics(env, now, fetchImpl) {
  if (!env.MINIAPP_ANALYTICS_TOKEN || !env.MINIAPP_ACCOUNT_ID) {
    return { status: 'not_configured', rows: [] };
  }
  const week = sqlDate(now - WEEK_DAYS * DAY);
  const from = sqlDate(now - MONTH_DAYS * DAY);
  const to = sqlDate(now);
  const sql = `SELECT blob1 AS appId,
    SUM(IF(blob4 = 'install_completed' AND timestamp >= toDateTime('${week}'), _sample_interval, 0)) AS installs7,
    SUM(IF(blob4 = 'install_completed', _sample_interval, 0)) AS installs30,
    SUM(IF(blob4 = 'app_detail_viewed' AND timestamp >= toDateTime('${week}'), _sample_interval, 0)) AS views7,
    SUM(IF(blob4 = 'app_detail_viewed', _sample_interval, 0)) AS views30
    FROM ${DATASET}
    WHERE timestamp >= toDateTime('${from}') AND timestamp < toDateTime('${to}')
      AND blob4 IN ('install_completed', 'app_detail_viewed')
    GROUP BY blob1 FORMAT JSON`;
  try {
    const data = await analyticsEngineQuery(env, sql, fetchImpl);
    return {
      status: 'ok',
      rows: data.map((row) => ({
        appId: String(row.appId),
        installs7: number(row.installs7),
        installs30: number(row.installs30),
        views7: number(row.views7),
        views30: number(row.views30),
      })),
    };
  } catch (error) {
    console.error('Discovery analytics unavailable:', error);
    return { status: 'unavailable', rows: [] };
  }
}

export async function handleDiscover(request, env, {
  fetch: fetchImpl = fetch,
  cache,
  waitUntil = () => {},
  now = Date.now,
  catalog: providedCatalog,
  featured: providedFeatured,
} = {}) {
  const problem = methodProblem(request);
  if (problem) return problem;

  const key = new Request(new URL(`${PREFIX}/discover`, request.url), { method: 'GET' });
  const cached = cache && (await cache.match(key));
  if (cached) return cached;

  const at = now();
  let catalog;
  try {
    catalog = providedCatalog ?? await readCatalog(request, env);
  } catch (error) {
    console.error('Discovery catalog unavailable:', error);
    catalog = fallbackCatalog();
  }
  if (!Array.isArray(catalog) || catalog.length === 0) {
    return json({ error: 'catalog_unavailable' }, 503, 'no-store');
  }

  const analytics = await readAnalytics(env, at, fetchImpl);
  const body = buildDiscover({
    now: at,
    catalog,
    rows: analytics.rows,
    analyticsStatus: analytics.status,
    featured: providedFeatured ?? config.discover?.featured ?? [],
  });
  const cacheControl = body.status === 'unavailable'
    ? 'public, max-age=60, s-maxage=60'
    : `public, max-age=${CACHE_SECONDS}, s-maxage=${CACHE_SECONDS * 2}, stale-while-revalidate=3600`;
  const response = json(body, 200, cacheControl, { ETag: `W/"discover-${at}"` });
  if (cache) waitUntil(cache.put(key, response.clone()));
  return response;
}
