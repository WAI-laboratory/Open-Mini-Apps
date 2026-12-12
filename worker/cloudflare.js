/**
 * Small wrappers around the Cloudflare API used by the operator stats report
 * and the public discovery endpoint. The analytics token stays in the Worker;
 * neither response exposes it.
 */

const API = 'https://api.cloudflare.com/client/v4';
const TIMEOUT = 8000;

export async function cloudflareRequest(path, token, body, contentType, fetchImpl = fetch) {
  const response = await fetchImpl(`${API}/${path}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': contentType },
    body,
    signal: AbortSignal.timeout(TIMEOUT),
  });
  if (!response.ok) throw new Error('Analytics request failed');
  return response.json();
}

/** Runs one Analytics Engine SQL query and returns its rows. */
export async function analyticsEngineQuery(env, sql, fetchImpl = fetch) {
  const json = await cloudflareRequest(
    `accounts/${encodeURIComponent(env.MINIAPP_ACCOUNT_ID)}/analytics_engine/sql`,
    env.MINIAPP_ANALYTICS_TOKEN,
    sql,
    'text/plain',
    fetchImpl,
  );
  if (!Array.isArray(json.data)) throw new Error('Invalid Analytics Engine response');
  return json.data;
}
