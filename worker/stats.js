import config from '../site.config.json';
import { analyticsEngineQuery, cloudflareRequest } from './cloudflare.js';
import { analyticsJson, apps, DATASET } from './events.js';

const DAY = 24 * 60 * 60 * 1000;

const trafficPaths = { details: new Map(), launches: new Map(), downloads: new Map() };
for (const app of apps) {
  const detail = `/mini-apps/${app.slug}`;
  trafficPaths.details.set(detail, app.id);
  trafficPaths.details.set(`${detail}/`, app.id);
  trafficPaths.launches.set(`${detail}/launch`, app.id);
  for (const [version, hasPackage] of app.versions) {
    if (hasPackage) trafficPaths.downloads.set(`${config.distPath}/apps/${app.id}/${version}/package.zip`, { appId: app.id, version });
  }
}

async function hasStatsAccess(request, secret) {
  const authorization = request.headers.get('Authorization');
  if (!secret || !authorization?.startsWith('Bearer ')) return false;
  const encoder = new TextEncoder();
  const [supplied, expected] = await Promise.all(
    [authorization.slice(7), secret].map((value) => crypto.subtle.digest('SHA-256', encoder.encode(value))),
  );
  return crypto.subtle.timingSafeEqual(supplied, expected);
}

async function zoneQuery(env, query) {
  const json = await cloudflareRequest('graphql', env.MINIAPP_ANALYTICS_TOKEN, JSON.stringify({ query }), 'application/json');
  const zone = json.data?.viewer?.zones?.[0];
  if (json.errors?.length || !zone) throw new Error('Zone analytics query failed');
  return zone;
}

function pathQuery(start, end) {
  const filters = {
    details: 'edgeResponseStatus_in: [200, 304]',
    launches: 'edgeResponseStatus: 302',
    downloads: 'edgeResponseStatus: 200',
  };
  return Object.entries(trafficPaths).filter(([, paths]) => paths.size).map(([metric, paths]) => `
  ${metric}: httpRequestsAdaptiveGroups(limit: ${paths.size}, filter: {
    datetime_geq: ${JSON.stringify(start)}, datetime_lt: ${JSON.stringify(end)},
    clientRequestHTTPHost: ${JSON.stringify(new URL(config.origin).hostname)},
    clientRequestHTTPMethodName: "GET", requestSource: "eyeball",
    clientRequestPath_in: ${JSON.stringify([...paths.keys()])}, ${filters[metric]}
  }) { count dimensions { clientRequestPath } }`).join('\n');
}

async function readTraffic(env, start, end) {
  const zone = `viewer { zones(filter: { zoneTag: ${JSON.stringify(env.MINIAPP_ZONE_ID)} })`;
  const settings = await zoneQuery(env, `{ ${zone} { settings { httpRequestsAdaptiveGroups {
    enabled maxDuration maxPageSize notOlderThan
  } } } } }`);
  const limits = settings.settings?.httpRequestsAdaptiveGroups;
  const available = limits?.notOlderThan * 1000;
  const duration = limits?.maxDuration * 1000;
  if (
    !limits?.enabled || !Number.isSafeInteger(duration) || duration <= 0 ||
    !(available >= end - start) || !(limits.maxPageSize >= Math.max(...Object.values(trafficPaths).map((paths) => paths.size)))
  ) throw new Error('Zone analytics limits do not cover this report');

  // Leave room for the settings and Analytics Engine queries within the Workers Free subrequest budget.
  if (Math.ceil((end - start) / duration) > 30) throw new Error('Zone analytics requires too many queries');
  const windows = [];
  for (let since = start; since < end; since += duration) {
    windows.push([new Date(since).toISOString(), new Date(Math.min(end, since + duration)).toISOString()]);
  }

  const totals = new Map(apps.map(({ id }) => [id, {
    appId: id, detailRequests: 0, browserLaunchRequests: 0, zipRequests: 0, zipRequestsByVersion: {},
  }]));
  for (let i = 0; i < windows.length; i += 4) {
    const slices = await Promise.all(windows.slice(i, i + 4).map(([from, to]) =>
      zoneQuery(env, `{ ${zone} { ${pathQuery(from, to)} } } }`)));
    for (const slice of slices) {
      for (const [metric, paths] of Object.entries(trafficPaths)) {
        if (paths.size && !Array.isArray(slice[metric])) throw new Error('Incomplete zone analytics response');
      }
      for (const { count, dimensions } of slice.details ?? []) {
        totals.get(trafficPaths.details.get(dimensions.clientRequestPath)).detailRequests += count;
      }
      for (const { count, dimensions } of slice.launches ?? []) {
        totals.get(trafficPaths.launches.get(dimensions.clientRequestPath)).browserLaunchRequests += count;
      }
      for (const { count, dimensions } of slice.downloads ?? []) {
        const { appId, version } = trafficPaths.downloads.get(dimensions.clientRequestPath);
        const app = totals.get(appId);
        app.zipRequests += count;
        app.zipRequestsByVersion[version] = (app.zipRequestsByVersion[version] ?? 0) + count;
      }
    }
  }
  return [...totals.values()];
}

async function readEvents(env, start, end) {
  const dateTime = (ms) => new Date(ms).toISOString().slice(0, 19).replace('T', ' ');
  const sql = `SELECT blob1 AS appId, blob2 AS version, blob3 AS host, blob4 AS event,
    SUM(_sample_interval) AS count FROM ${DATASET}
    WHERE timestamp >= toDateTime('${dateTime(start)}') AND timestamp < toDateTime('${dateTime(end)}')
    GROUP BY blob1, blob2, blob3, blob4 FORMAT JSON`;
  const data = await analyticsEngineQuery(env, sql);
  return data.map((row) => ({ ...row, count: Number(row.count) }));
}

async function readSections(env, start, end) {
  const dateTime = (ms) => new Date(ms).toISOString().slice(0, 19).replace('T', ' ');
  const sql = `SELECT blob1 AS appId, blob4 AS event, blob5 AS section,
    SUM(_sample_interval) AS count FROM ${DATASET}
    WHERE timestamp >= toDateTime('${dateTime(start)}') AND timestamp < toDateTime('${dateTime(end)}')
      AND blob5 != ''
    GROUP BY blob1, blob4, blob5 FORMAT JSON`;
  const data = await analyticsEngineQuery(env, sql);
  return data.map((row) => ({ ...row, count: Number(row.count) }));
}

async function source(configured, load) {
  if (!configured) return { status: 'not_configured' };
  try {
    return { status: 'ok', rows: await load() };
  } catch {
    return { status: 'unavailable' };
  }
}

export async function handleStats(request, env) {
  if (request.method !== 'GET') return analyticsJson({ error: 'method_not_allowed' }, 405, { Allow: 'GET' });
  if (!(await hasStatsAccess(request, env.MINIAPP_STATS_TOKEN))) {
    return analyticsJson({ error: 'unauthorized' }, 401, { 'WWW-Authenticate': 'Bearer' });
  }
  const { searchParams } = new URL(request.url);
  const days = searchParams.get('days') ?? '7';
  if (days !== '7' && days !== '30') return analyticsJson({ error: 'invalid_days' }, 400);

  const end = Math.floor(Date.now() / 1000) * 1000;
  const start = end - Number(days) * DAY;
  const [traffic, events, sections] = await Promise.all([
    source(env.MINIAPP_ANALYTICS_TOKEN && env.MINIAPP_ZONE_ID, () => readTraffic(env, start, end)),
    source(env.MINIAPP_ANALYTICS_TOKEN && env.MINIAPP_ACCOUNT_ID, () => readEvents(env, start, end)),
    source(env.MINIAPP_ANALYTICS_TOKEN && env.MINIAPP_ACCOUNT_ID, () => readSections(env, start, end)),
  ]);
  return analyticsJson({
    from: new Date(start).toISOString(),
    to: new Date(end).toISOString(),
    apps: apps.map(({ id, slug }) => ({ id, slug })),
    traffic,
    events,
    sections,
  }, traffic.status === 'ok' || events.status === 'ok' || sections.status === 'ok' ? 200 : 503);
}
