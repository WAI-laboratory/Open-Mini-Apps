import { handleStats } from '../worker/stats.js';

function request(headers: Record<string, string> = {}) {
  return new Request('https://example.test/api/mini-apps/v1/stats?days=7', { headers });
}

describe('operator stats', () => {
  beforeAll(() => {
    // Cloudflare's WebCrypto adds timingSafeEqual; Node's does not.
    Object.defineProperty(crypto.subtle, 'timingSafeEqual', { value: () => true, configurable: true });
  });

  test('requires the operator bearer token', async () => {
    expect((await handleStats(request(), {})).status).toBe(401);
  });

  test('reports every source as not configured without secrets', async () => {
    const res = await handleStats(request({ Authorization: 'Bearer secret' }), { MINIAPP_STATS_TOKEN: 'secret' });
    expect(res.status).toBe(503);
    const body = await res.json();
    expect(body.traffic.status).toBe('not_configured');
    expect(body.events.status).toBe('not_configured');
    expect(body.sections.status).toBe('not_configured');
  });
});
