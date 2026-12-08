import {
  MAGNITUDE_BINS,
  computeStats,
  displaySubtitle,
  displayTitle,
  eventsInBounds,
  filterEvents,
  formatCoordinates,
  formatCount,
  formatDepth,
  formatMagnitude,
  formatPercent,
  formatRelativeTime,
  groupCounts,
  measurementsFor,
  mergeEvents,
  normalizeEonet,
  normalizeUsgs,
  querySignature,
  resolveRange,
  sanitizeFavorites,
  sanitizeSettings,
  sameSavedView,
  sortEvents,
  withAreas,
} from '../../apps/earth-live/src/earth.js';
import {
  bboxOfGeometry,
  countryName,
  eventBounds,
  eventFocus,
  focusBboxOfGeometry,
  geometryContains,
  lookupArea,
  prepareCountryIndex,
  ringContains,
  searchPlaces,
} from '../../apps/earth-live/src/geo.js';
import {
  buildUrl,
  createEarthProvider,
  directUrl,
  eonetParams,
  proxyUrl,
  retryDelay,
  usgsParams,
} from '../../apps/earth-live/src/providers.js';

const T = (key: string, vars: any = {}) => {
  const table: Record<string, string> = {
    quakeTitle: 'Earthquake',
    quakeTitleWithMag: 'M {mag} earthquake',
    unnamedEvent: 'Unnamed event',
    locationUnavailable: 'Location not reported',
    magnitude: 'Magnitude',
    depth: 'Depth',
    significance: 'Significance (USGS)',
    significanceSource: 'USGS significance score',
    reportedMagnitude: 'Reported magnitude',
    fromSource: 'From the source',
    notReported: 'Not reported',
  };
  return (table[key] || key).replace(/\{(\w+)\}/g, (_, name) => String(vars[name] ?? `{${name}}`));
};

const usgsPayload = {
  type: 'FeatureCollection',
  features: [
    {
      type: 'Feature',
      id: 'us1',
      properties: {
        mag: 4.7,
        place: '122 km NNE of Caluula, Somalia',
        time: 1796657000251,
        updated: 1796659254040,
        url: 'https://earthquake.usgs.gov/earthquakes/eventpage/us1',
        alert: 'yellow',
        status: 'reviewed',
        tsunami: 1,
        sig: 340,
        magType: 'mb',
        net: 'us',
        title: 'M 4.7 - 122 km NNE of Caluula, Somalia',
      },
      geometry: { type: 'Point', coordinates: [51.0584, 13.0304, 10] },
    },
    {
      type: 'Feature',
      id: 'no-geometry',
      properties: { mag: 2, time: 1796657000000 },
      geometry: null,
    },
    {
      type: 'Feature',
      id: 'deleted',
      properties: { mag: 2, time: 1796657000000, status: 'deleted' },
      geometry: { type: 'Point', coordinates: [0, 0, 1] },
    },
  ],
};

const eonetPayload = {
  events: [
    {
      id: 'EONET_FIRE',
      title: 'Wildfire Example',
      closed: null,
      categories: [{ id: 'wildfires', title: 'Wildfires' }],
      sources: [{ id: 'CALFIRE', url: 'https://example.gov/fire' }],
      geometry: [
        { date: '2026-11-01T00:00:00Z', type: 'Point', coordinates: [-120, 39] },
        {
          date: '2026-11-03T00:00:00Z',
          type: 'Polygon',
          coordinates: [[[-121, 38], [-119, 38], [-119, 40], [-121, 40], [-121, 38]]],
          magnitudeValue: 1200,
          magnitudeUnit: 'acres',
        },
        { date: '2026-11-05T00:00:00Z', type: 'Point', coordinates: [-118, 40] },
      ],
    },
    {
      id: 'EONET_QUAKE',
      title: 'Earthquake duplicate',
      categories: [{ id: 'earthquakes', title: 'Earthquakes' }],
      sources: [],
      geometry: [{ date: '2026-11-02T00:00:00Z', type: 'Point', coordinates: [10, 10] }],
    },
    {
      id: 'EONET_CLOSED',
      title: 'Closed with no geometry',
      closed: '2026-11-04T00:00:00Z',
      categories: [{ id: 'floods', title: 'Floods' }],
      sources: [],
      geometry: [],
    },
  ],
};

describe('Earth Live normalization', () => {
  test('normalizes USGS features and never invents missing fields', () => {
    const events = normalizeUsgs(usgsPayload as any);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      key: 'usgs:us1',
      provider: 'usgs',
      group: 'earthquake',
      lat: 13.0304,
      lon: 51.0584,
      depthKm: 10,
      magnitude: 4.7,
      alert: 'yellow',
      tsunami: true,
      significance: 340,
      status: 'reviewed',
    });
    expect(events[0].url).toBe('https://earthquake.usgs.gov/earthquakes/eventpage/us1');
  });

  test('normalizes EONET events, picks the latest geometry within the window, and drops its earthquake duplicate', () => {
    const from = Date.parse('2026-11-01T00:00:00Z');
    const to = Date.parse('2026-11-04T00:00:00Z');
    const events = normalizeEonet(eonetPayload as any, { from, to });
    const fire = events.find((event) => event.id === 'EONET_FIRE')!;
    expect(fire).toMatchObject({
      key: 'eonet:EONET_FIRE',
      group: 'wildfire',
      magnitude: 1200,
      magnitudeUnit: 'acres',
      time: Date.parse('2026-11-03T00:00:00Z'),
      lat: 39,
      lon: -120,
    });
    expect(fire.geometry?.type).toBe('Polygon');
    expect(fire.sources[0]).toEqual({ id: 'CALFIRE', url: 'https://example.gov/fire' });
    expect(events.some((event) => event.id === 'EONET_QUAKE')).toBe(false);
    const closed = events.find((event) => event.id === 'EONET_CLOSED')!;
    expect(closed).toMatchObject({ hasLocation: false, status: 'closed', group: 'flood' });
  });

  test('merges duplicate provider ids and keeps the later observation', () => {
    const open = normalizeEonet(
      {
        events: [
          {
            id: 'E1',
            title: 'Storm',
            categories: [{ id: 'severeStorms', title: 'Severe Storms' }],
            geometry: [{ date: '2026-11-01T00:00:00Z', type: 'Point', coordinates: [1, 2] }],
          },
        ],
      } as any,
    );
    const closed = normalizeEonet(
      {
        events: [
          {
            id: 'E1',
            title: 'Storm',
            closed: '2026-11-02T00:00:00Z',
            categories: [{ id: 'severeStorms', title: 'Severe Storms' }],
            geometry: [{ date: '2026-11-02T00:00:00Z', type: 'Point', coordinates: [2, 3] }],
          },
        ],
      } as any,
    );
    const merged = mergeEvents(open, closed);
    expect(merged).toHaveLength(1);
    expect(merged[0].status).toBe('closed');
    expect(merged[0].time).toBe(Date.parse('2026-11-02T00:00:00Z'));
  });
});

describe('Earth Live time windows and signatures', () => {
  test('rounds recent windows to the minute and supports custom UTC days', () => {
    const now = Date.parse('2026-12-08T10:20:45.123Z');
    const day = resolveRange('24h', { now });
    expect(day.ok).toBe(true);
    if (!day.ok) return;
    expect(day.to).toBe(Date.parse('2026-12-08T10:20:00Z'));
    expect(day.from).toBe(day.to - 24 * 60 * 60 * 1000);
    expect(day.days).toBe(1);
    const custom = resolveRange('custom', {
      now,
      customFrom: '2026-11-01',
      customTo: '2026-11-07',
    });
    expect(custom.ok).toBe(true);
    if (!custom.ok) return;
    expect(custom.from).toBe(Date.parse('2026-11-01T00:00:00Z'));
    expect(custom.to).toBe(Date.parse('2026-11-07T23:59:59.999Z'));
    expect(custom.days).toBe(7);
    expect(resolveRange('custom', { now, customFrom: '2026-11-08', customTo: '2026-11-01' })).toEqual({
      ok: false,
      reason: 'order',
    });
  });

  test('keys recent snapshots by range and magnitude, not by the rolling minute', () => {
    const a = querySignature({ rangeId: '24h', from: 1, to: 2, minMagnitude: 0 });
    const b = querySignature({ rangeId: '24h', from: 999, to: 1000, minMagnitude: 0 });
    expect(a).toBe(b);
    expect(querySignature({ rangeId: '24h', from: 1, to: 2, minMagnitude: 2.5 })).not.toBe(a);
    const customA = querySignature({ rangeId: 'custom', from: Date.parse('2026-11-01T00:00:00Z'), to: Date.parse('2026-11-07T23:59:59.999Z'), minMagnitude: 4.5 });
    const customB = querySignature({ rangeId: 'custom', from: Date.parse('2026-11-01T00:00:00Z'), to: Date.parse('2026-11-07T23:59:59.999Z'), minMagnitude: 4.5 });
    expect(customA).toBe(customB);
  });
});

describe('Earth Live filtering and statistics', () => {
  const events = [
    {
      key: 'a',
      group: 'earthquake',
      magnitude: 4.7,
      region: 'africa',
      time: Date.parse('2026-12-08T00:00:00Z'),
      hasLocation: true,
      lat: 10,
      lon: 10,
      provider: 'usgs',
      status: 'reviewed',
    },
    {
      key: 'b',
      group: 'earthquake',
      magnitude: 2.1,
      region: 'asia',
      time: Date.parse('2026-12-07T00:00:00Z'),
      hasLocation: true,
      lat: 30,
      lon: 100,
      provider: 'usgs',
      status: 'automatic',
    },
    {
      key: 'c',
      group: 'wildfire',
      magnitude: null,
      region: 'north-america',
      time: Date.parse('2026-12-08T01:00:00Z'),
      hasLocation: true,
      lat: 39,
      lon: -120,
      provider: 'eonet',
      status: 'open',
    },
  ];

  test('filters category, earthquake magnitude, region and time', () => {
    expect(filterEvents(events as any, { groups: ['earthquake'] }).map((event) => event.key)).toEqual(['a', 'b']);
    expect(filterEvents(events as any, { minMagnitude: 4 }).map((event) => event.key)).toEqual(['a', 'c']);
    expect(filterEvents(events as any, { region: 'asia' }).map((event) => event.key)).toEqual(['b']);
    expect(
      filterEvents(events as any, {
        from: Date.parse('2026-12-08T00:00:00Z'),
        to: Date.parse('2026-12-08T23:59:59Z'),
      }).map((event) => event.key),
    ).toEqual(['a', 'c']);
  });

  test('counts groups with every other filter applied', () => {
    const counts = groupCounts(events as any, { groups: ['wildfire'], region: 'north-america' });
    expect(counts.wildfire).toBe(1);
    expect(counts.earthquake).toBe(0);
    expect(counts.volcano).toBe(0);
  });

  test('handles antimeridian bounds', () => {
    const near = [
      { key: 'east', lon: 179, lat: 0, hasLocation: true },
      { key: 'west', lon: -179, lat: 0, hasLocation: true },
      { key: 'middle', lon: 0, lat: 0, hasLocation: true },
    ];
    expect(eventsInBounds(near as any, { west: 170, south: -10, east: -170, north: 10 }).map((event) => event.key)).toEqual(['east', 'west']);
    expect(eventsInBounds(near as any, { west: -10, south: -10, east: 10, north: 10 }).map((event) => event.key)).toEqual(['middle']);
  });

  test('builds dataset counts, magnitude bins, regions and a timeline', () => {
    const stats = computeStats(events as any, {
      from: Date.parse('2026-12-07T00:00:00Z'),
      to: Date.parse('2026-12-08T23:59:59Z'),
    });
    expect(stats.total).toBe(3);
    expect(stats.quakes).toBe(2);
    expect(stats.other).toBe(1);
    expect(stats.byGroup.earthquake).toBe(2);
    expect(stats.byGroup.wildfire).toBe(1);
    expect(stats.byProvider).toEqual({ usgs: 2, eonet: 1 });
    expect(stats.byMagnitude).toMatchObject({ m0: 1, m25: 0, m45: 1, m6: 0, m7: 0 });
    expect(stats.byRegion.asia).toBe(1);
    expect(stats.timeline.buckets.reduce((sum, bucket) => sum + bucket.count, 0)).toBe(3);
    expect(stats.magnitudes).toMatchObject({ count: 2, min: 2.1, max: 4.7 });
    expect(MAGNITUDE_BINS).toHaveLength(5);
  });

  test('sorts newest first and attaches approximate regions', () => {
    const sorted = sortEvents(events as any);
    expect(sorted.map((event) => event.key)).toEqual(['c', 'a', 'b']);
    const enriched = withAreas(
      [{ ...events[0], region: null, country: null }] as any,
      () => ({ region: 'africa', country: 'SO' }),
    );
    expect(enriched[0]).toMatchObject({ region: 'africa', country: 'SO' });
  });
});

describe('Earth Live formatting', () => {
  test('formats coordinates, depths, counts and percentages', () => {
    expect(formatCoordinates(13.03, 51.06, 'en-US')).toBe('13.03°N, 51.06°E');
    expect(formatCoordinates(-13.03, -51.06, 'en-US')).toBe('13.03°S, 51.06°W');
    expect(formatDepth(10, 'us', 'en-US')).toBe('10 km (6.2 mi)');
    expect(formatDepth(10, 'metric', 'en-US')).toBe('10 km');
    expect(formatCount(1234, 'en-US')).toBe('1,234');
    expect(formatPercent(1, 4, 'en-US')).toBe('25%');
    expect(formatMagnitude(4.7, 'en-US')).toBe('4.7');
  });

  test('uses relative time and source titles without inventing a place', () => {
    const now = Date.parse('2026-12-08T12:00:00Z');
    expect(formatRelativeTime(now, now - 2 * 60 * 60 * 1000, 'en-US')).toBe('2 hours ago');
    expect(displayTitle({ title: '', group: 'earthquake', magnitude: 4.2 } as any, T)).toBe('M 4.2 earthquake');
    expect(displayTitle({ title: 'Wildfire', group: 'wildfire', magnitude: null } as any, T)).toBe('Wildfire');
    expect(displaySubtitle({ title: 'x', group: 'wildfire', categories: [{ title: 'Wildfires' }], place: '', hasLocation: false } as any, T, 'en-US')).toBe('Wildfires');
  });

  test('builds only the measurement rows the source supports', () => {
    const rows = measurementsFor(
      { group: 'earthquake', magnitude: 4.7, magnitudeType: 'mb', depthKm: 10, significance: 340 } as any,
      T,
      { locale: 'en-US', measurementSystem: 'us' },
    );
    expect(rows.map((row) => row.id)).toEqual(['magnitude', 'depth', 'significance']);
    const empty = measurementsFor({ group: 'wildfire', magnitude: null } as any, T, { locale: 'en-US' });
    expect(empty).toEqual([]);
  });
});

describe('Earth Live geography', () => {
  const square = {
    type: 'Feature',
    properties: { iso: 'XX', name: 'Square', continent: 'Asia', label: [5, 5] },
    geometry: { type: 'Polygon', coordinates: [[[0, 0], [10, 0], [10, 10], [0, 10], [0, 0]]] },
  };
  const dateline = {
    type: 'Feature',
    properties: { iso: 'DL', name: 'Dateline', continent: 'Oceania', label: [180, 0] },
    geometry: {
      type: 'Polygon',
      coordinates: [[[179, -10], [-179, -10], [-179, 10], [179, 10], [179, -10]]],
    },
  };

  test('does point-in-polygon including a dateline span', () => {
    expect(geometryContains(square.geometry, 5, 5)).toBe(true);
    expect(geometryContains(square.geometry, 11, 5)).toBe(false);
    expect(ringContains(dateline.geometry.coordinates[0], 0, 179.5)).toBe(true);
    expect(ringContains(dateline.geometry.coordinates[0], 0, -179.5)).toBe(true);
    expect(ringContains(dateline.geometry.coordinates[0], 0, 0)).toBe(false);
  });

  test('computes bboxes, focus bboxes and looks up areas', () => {
    expect(bboxOfGeometry(square.geometry)).toEqual([0, 0, 10, 10]);
    const multi = {
      type: 'MultiPolygon',
      coordinates: [
        square.geometry.coordinates,
        [[[20, 0], [30, 0], [30, 10], [20, 10], [20, 0]]],
      ],
    };
    expect(focusBboxOfGeometry(multi)).toEqual([0, 0, 10, 10]);
    const index = prepareCountryIndex([square, dateline] as any);
    expect(lookupArea(index, 5, 5)).toMatchObject({ country: 'XX', region: 'asia' });
    expect(lookupArea(index, 0, 179.5)).toMatchObject({ country: 'DL', region: 'oceania' });
    expect(lookupArea(index, 50, 50)).toMatchObject({ country: null, region: 'ocean' });
  });

  test('searches countries, cities and events with folded text', () => {
    const index = prepareCountryIndex([square, dateline] as any);
    const cities = [
      { name: 'São Paulo', country: 'BR', lat: -23.55, lon: -46.63 },
      { name: 'Seoul', country: 'KR', lat: 37.56, lon: 126.98 },
    ];
    const events = [{ key: 'eonet:1', title: 'Wildfire in Canada', place: '', group: 'wildfire', lat: 55, lon: -110, categories: [{ title: 'Wildfires' }] }];
    expect(searchPlaces('square', { countries: index, cities, events, locale: 'en-US' })[0].type).toBe('country');
    expect(searchPlaces('sao', { countries: index, cities, events, locale: 'en-US' })[0].name).toBe('São Paulo');
    expect(searchPlaces('서울', { countries: index, cities, events, locale: 'ko-KR' })[0].name).toBe('Seoul');
    expect(searchPlaces('canada', { countries: index, cities, events, locale: 'en-US' })[0].type).toBe('event');
    expect(searchPlaces('zzzz', { countries: index, cities, events, locale: 'en-US' })).toEqual([]);
  });

  test('formats country names and event focus', () => {
    expect(countryName('JP', 'en', 'Japan')).toBe('Japan');
    const event = {
      lat: 10,
      lon: 20,
      bbox: [9, 9, 11, 11],
      hasLocation: true,
    };
    expect(eventFocus(event as any)).toEqual({ lat: 10, lon: 20 });
    expect(eventBounds(event as any)).toEqual([[9, 9], [11, 11]]);
  });
});

describe('Earth Live saved state', () => {
  test('sanitizes settings and favorites', () => {
    const settings = sanitizeSettings({
      range: '30d',
      minMagnitude: 4.5,
      groups: ['earthquake', 'nope'],
      region: 'asia',
      basemap: 'satellite',
      theme: 'dark',
      syncMap: true,
    });
    expect(settings).toMatchObject({
      range: '30d',
      minMagnitude: 4.5,
      groups: ['earthquake'],
      region: 'asia',
      basemap: 'satellite',
      theme: 'dark',
      syncMap: true,
    });
    const favorites = sanitizeFavorites([
      { name: 'Japan', lat: 36, lon: 138, zoom: 4 },
      { name: '', lat: 1, lon: 2 },
      { name: 'Bad', lat: 'x', lon: 2 },
    ]);
    expect(favorites).toHaveLength(1);
    expect(favorites[0].name).toBe('Japan');
    expect(sameSavedView(favorites[0], { lat: 36.1, lon: 138.1, zoom: 4.1 })).toBe(true);
    expect(sameSavedView(favorites[0], { lat: 40, lon: 138, zoom: 4 })).toBe(false);
  });
});

describe('Earth Live provider adapters', () => {
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

  test('builds direct and proxy URLs without secrets', () => {
    const query = { from: Date.parse('2026-12-01T00:00:00Z'), to: Date.parse('2026-12-08T00:00:00Z'), minMagnitude: 2.5, limit: 100 };
    const params = usgsParams(query);
    expect(params).toMatchObject({ format: 'geojson', minmagnitude: '2.5', eventtype: 'earthquake' });
    expect(directUrl('usgs', query)).toContain('earthquake.usgs.gov');
    expect(proxyUrl('https://sobabear.com', 'usgs', query)).toContain('/api/mini-apps/v1/earthquakes');
    expect(proxyUrl('http://localhost:4300', 'usgs', query)).toBe('');
    expect(eonetParams({ days: 7, status: 'closed', limit: 10 })).toEqual({ days: '7', status: 'closed', limit: '10' });
    expect(eonetParams({ from: query.from, to: query.to, limit: 10 })).toEqual({ start: '2026-12-01', end: '2026-12-08', limit: '10' });
    expect(buildUrl('https://example.test/x', { b: 2, a: 1 })).toBe('https://example.test/x?a=1&b=2');
    expect(retryDelay(0)).toBe(550);
    expect(retryDelay(2)).toBe(2200);
    expect(retryDelay(0, 12000)).toBeNull();
  });

  test('de-duplicates concurrent requests and caches successful responses', async () => {
    const fetchImpl = jest.fn().mockImplementation(async () => json({ ok: true }));
    const adapter = createEarthProvider({ fetchImpl: fetchImpl as any, platformOrigin: 'https://example.test', ttlMs: 60000, sleep: async () => {} });
    const query = { from: 1_800_000_000_000, to: 1_800_086_400_000, minMagnitude: 0, limit: 10 };
    const signal = new AbortController().signal;
    const [a, b] = await Promise.all([adapter.usgs(query, { signal }), adapter.usgs(query, { signal })]);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(a.json).toEqual({ ok: true });
    expect(b.json).toEqual({ ok: true });
    const c = await adapter.usgs(query, { signal });
    expect(c.cached).toBe(true);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    await adapter.usgs(query, { signal, force: true });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  test('retries a server error, falls back from the proxy, and never retries a bad request', async () => {
    const query = { from: 1_800_000_000_000, to: 1_800_086_400_000, minMagnitude: 0, limit: 10 };
    let calls = 0;
    const flaky = createEarthProvider({
      platformOrigin: 'https://example.test',
      ttlMs: 1,
      sleep: async () => {},
      fetchImpl: jest.fn(async () => {
        calls += 1;
        return calls === 1 ? json({ error: 'down' }, 500) : json({ ok: true });
      }) as any,
    });
    const retried = await flaky.usgs(query);
    expect(retried.json).toEqual({ ok: true });
    expect(calls).toBe(2);

    const proxyFirst = createEarthProvider({
      platformOrigin: 'https://example.test',
      inHost: true,
      ttlMs: 1,
      sleep: async () => {},
      fetchImpl: jest.fn(async (url: string) => {
        if (url.includes('/api/mini-apps/')) return json({ error: 'not found' }, 404);
        return json({ ok: 'direct' });
      }) as any,
    });
    const fallback = await proxyFirst.usgs(query);
    expect(fallback.via).toBe('direct');
    expect(fallback.json).toEqual({ ok: 'direct' });

    const bad = createEarthProvider({
      platformOrigin: 'https://example.test',
      ttlMs: 1,
      sleep: async () => {},
      fetchImpl: jest.fn(async () => json({ error: 'bad' }, 400)) as any,
    });
    await expect(bad.usgs(query)).rejects.toMatchObject({ code: 'invalid' });
    expect((bad as any).cacheSize()).toBe(0);
  });

  test('aborts a request and turns a timeout into a provider error', async () => {
    const query = { from: 1_800_000_000_000, to: 1_800_086_400_000, minMagnitude: 0, limit: 10 };
    const controller = new AbortController();
    const aborting = createEarthProvider({
      platformOrigin: 'https://example.test',
      retries: 0,
      ttlMs: 1,
      fetchImpl: jest.fn((url: string, options: any) =>
        new Promise((_, reject) => {
          options.signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })));
        }),
      ) as any,
    });
    const pending = aborting.usgs(query, { signal: controller.signal });
    controller.abort();
    await expect(pending).rejects.toMatchObject({ code: 'aborted' });

    const timeout = createEarthProvider({
      platformOrigin: 'https://example.test',
      retries: 0,
      timeoutMs: 5,
      ttlMs: 1,
      fetchImpl: jest.fn((url: string, options: any) =>
        new Promise((_, reject) => {
          options.signal.addEventListener('abort', () => reject(Object.assign(new Error('timeout'), { name: 'AbortError' })));
        }),
      ) as any,
    });
    await expect(timeout.usgs(query)).rejects.toMatchObject({ code: 'timeout' });
  });
});
