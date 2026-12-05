import { handleFx, parseEcbDaily } from '../worker/fx.js';

const ECB_SAMPLE = `<?xml version="1.0" encoding="UTF-8"?>
<gesmes:Envelope xmlns:gesmes="http://www.gesmes.org/xml/2002-08-01" xmlns="http://www.ecb.int/vocabulary/2002-08-01/eurofxref">
  <gesmes:subject>Reference rates</gesmes:subject>
  <Cube>
    <Cube time='2026-12-03'>
      <Cube currency='USD' rate='1.0810'/><Cube currency='JPY' rate='162.11'/><Cube currency='GBP' rate='0.8513'/>
      <Cube currency='KRW' rate='1510.22'/><Cube currency='CHF' rate='0.9402'/><Cube currency='CNY' rate='7.8421'/>
      <Cube currency='CAD' rate='1.5112'/><Cube currency='AUD' rate='1.6503'/><Cube currency='SEK' rate='11.204'/>
      <Cube currency='NOK' rate='11.873'/><Cube currency='INR' rate='92.103'/>
    </Cube>
  </Cube>
</gesmes:Envelope>`;

describe('exchange rates for Units', () => {
  test('parses the ECB daily feed', () => {
    const rates = parseEcbDaily(ECB_SAMPLE);
    expect(rates.base).toBe('EUR');
    expect(rates.date).toBe('2026-12-03');
    expect(rates.rates.KRW).toBe(1510.22);
    expect(Object.keys(rates.rates)).toHaveLength(11);
  });

  test('rejects a feed without enough rates', () => {
    expect(() => parseEcbDaily("<Cube time='2026-12-03'><Cube currency='USD' rate='1.08'/></Cube>")).toThrow();
    expect(() => parseEcbDaily('<html>maintenance</html>')).toThrow();
  });

  const get = (method = 'GET') => new Request('https://example.test/api/mini-apps/v1/fx', { method });

  test('serves rates with CORS and an edge cache', async () => {
    const fetchImpl = jest.fn().mockResolvedValue({ ok: true, text: async () => ECB_SAMPLE });
    const res = await handleFx(get(), { fetch: fetchImpl as any });
    expect(res.status).toBe(200);
    expect((await res.json()).rates.USD).toBe(1.081);
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe('*');
    expect(res.headers.get('Cache-Control')).toMatch(/s-maxage=21600/);
  });

  test('answers from the edge cache without calling the ECB', async () => {
    const fetchImpl = jest.fn();
    const cached = new Response('{"base":"EUR"}');
    const cache = { match: jest.fn().mockResolvedValue(cached), put: jest.fn() };
    const res = await handleFx(get(), { fetch: fetchImpl as any, cache: cache as any });
    expect(res).toBe(cached);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  test('reports an upstream failure without caching it', async () => {
    const fetchImpl = jest.fn().mockResolvedValue({ ok: false, status: 503, text: async () => '' });
    const cache = { match: jest.fn().mockResolvedValue(undefined), put: jest.fn() };
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    const res = await handleFx(get(), { fetch: fetchImpl as any, cache: cache as any });
    expect(res.status).toBe(502);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(cache.put).not.toHaveBeenCalled();
  });

  test('only GET and OPTIONS', async () => {
    expect((await handleFx(get('POST'))).status).toBe(405);
    expect((await handleFx(get('OPTIONS'))).status).toBe(204);
  });
});
