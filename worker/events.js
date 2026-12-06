import config from '../site.config.json';
import releases from '../releases.json';

export const DATASET = 'miniapp_events_v1';
export const apps = Object.entries(releases.apps).map(([id, app]) => ({
  id,
  slug: app.slug,
  versions: new Map(app.releases.map((release) => [release.version, Boolean(release.package)])),
}));
const appsById = new Map(apps.map((app) => [app.id, app]));
const nativeHosts = new Set(['snapnote-ios', 'openminiapp-android']);
const webEvents = new Set(['app_card_clicked', 'browser_open_clicked']);
const nativeEvents = new Set(['app_detail_viewed', 'install_completed', 'update_completed', 'repair_completed']);
const MAX_EVENT_BYTES = 512;

export function analyticsJson(body, status = 200, headers = {}) {
  return Response.json(body, { status, headers: { 'Cache-Control': 'no-store', ...headers } });
}

function eventHasValidSource(request, { host, event }) {
  const url = new URL(request.url);
  const origin = request.headers.get('Origin');
  const fetchSite = request.headers.get('Sec-Fetch-Site');
  if (host === 'web') {
    return webEvents.has(event) && origin === url.origin && (fetchSite === null || fetchSite === 'same-origin');
  }
  return nativeHosts.has(host) && nativeEvents.has(event) && origin === null && fetchSite === null;
}

async function readEvent(request) {
  const reader = request.body?.getReader();
  if (!reader) return null;
  const buffer = new Uint8Array(MAX_EVENT_BYTES);
  let size = 0;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    if (size + value.byteLength > buffer.length) {
      void reader.cancel().catch(() => {});
      return null;
    }
    buffer.set(value, size);
    size += value.byteLength;
  }
  return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(buffer.subarray(0, size)));
}

export async function handleEvent(request, env) {
  if (request.method !== 'POST') return analyticsJson({ error: 'method_not_allowed' }, 405, { Allow: 'POST' });
  const url = new URL(request.url);
  if (url.origin !== config.origin && !['localhost', '127.0.0.1'].includes(url.hostname)) {
    return analyticsJson({ error: 'not_found' }, 404);
  }
  if (request.headers.get('Sec-GPC') === '1' || request.headers.get('DNT') === '1') {
    return new Response(null, { status: 204, headers: { 'Cache-Control': 'no-store' } });
  }
  const contentType = request.headers.get('Content-Type')?.split(';', 1)[0].trim().toLowerCase();
  if (contentType !== 'application/json') return analyticsJson({ error: 'unsupported_media_type' }, 415);
  if (Number(request.headers.get('Content-Length')) > MAX_EVENT_BYTES) {
    return analyticsJson({ error: 'event_too_large' }, 413);
  }
  // Cloudflare supplies this header. The address is used only by the rate-limit binding.
  const key = request.headers.get('CF-Connecting-IP') ?? 'local';
  const { success } = await env.MINIAPP_EVENT_LIMIT.limit({ key });
  if (!success) return analyticsJson({ error: 'rate_limited' }, 429, { 'Retry-After': '60' });

  const data = await readEvent(request).catch(() => null);
  if (
    !data || Object.keys(data).length !== 4 ||
    !['appId', 'version', 'host', 'event'].every((field) => typeof data[field] === 'string') ||
    !appsById.get(data.appId)?.versions.has(data.version) ||
    !eventHasValidSource(request, data)
  ) {
    return analyticsJson({ error: 'invalid_event' }, 400);
  }
  const { appId, version, host, event } = data;
  env.MINIAPP_EVENTS.writeDataPoint({
    indexes: [appId],
    blobs: [appId, version, host, event],
  });
  return new Response(null, { status: 204, headers: { 'Cache-Control': 'no-store' } });
}
