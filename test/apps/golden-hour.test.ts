import fs from 'fs';
import path from 'path';
import * as SunCalc from '../../apps/golden-hour/src/vendor/suncalc.js';
import {
  PRESETS,
  bandOf,
  compassIndex,
  goldenWindows,
  guidanceFor,
  moonAt,
  moonDay,
  nextGoldenHour,
  nextMoonPhase,
  normalizeThresholds,
  phaseAt,
  phaseName,
  sunDay,
  sunPath,
  trueAltitude,
} from '../../apps/golden-hour/src/astro.js';
import { addDays, dateKeyIn, dayBounds, formatOffset, instantAt, minutesOfDay, nauticalZone, offsetMinutes, parseDateKey, startOfDay } from '../../apps/golden-hour/src/tz.js';
import { fold, loadPlaces, nearestPlace, parseCoordinates, placeInZone, searchPlaces, zoneForPoint } from '../../apps/golden-hour/src/places.js';
import {
  LocationError,
  STORE_KEYS,
  isFavorite,
  loadState,
  locate,
  normalizeFavorites,
  normalizeLocation,
  normalizeSettings,
  saveState,
  toggleFavorite,
} from '../../apps/golden-hour/src/state.js';
import { arcScales, domePath, domePoint, moonLitPath, timelineBars } from '../../apps/golden-hour/src/geometry.js';
import {
  bridgeFrom,
  cancelReminder,
  headingFromOrientation,
  listReminders,
  normalizeHeading,
  readLocation,
  relativeBearing,
  scheduleReminder,
  startHeading,
  supports,
} from '../../apps/golden-hour/src/device.js';
import { icsFilename, icsForWindow, icsText, parseReminderId, reminderId, reminderLeads, reminderWindow } from '../../apps/golden-hour/src/reminders.js';

const APP = path.join(__dirname, '../../apps/golden-hour');
const places = loadPlaces(JSON.parse(fs.readFileSync(path.join(APP, 'src/data/places.json'), 'utf8')));

/** "HH:MM" of an instant at a zone. */
const clock = (ms: number | null, zone: string) =>
  ms === null ? null : new Intl.DateTimeFormat('en-GB', { timeZone: zone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(ms);
const minutesApart = (a: string, b: string) => {
  const [ah, am] = a.split(':').map(Number);
  const [bh, bm] = b.split(':').map(Number);
  return Math.abs(ah * 60 + am - (bh * 60 + bm));
};
const near = (actual: string | null, expected: string, tolerance = 2) => {
  expect(actual).not.toBeNull();
  expect(minutesApart(actual as string, expected)).toBeLessThanOrEqual(tolerance);
};

const LONDON = { lat: 51.5074, lon: -0.1278, zone: 'Europe/London' };
const NEW_YORK = { lat: 40.7128, lon: -74.006, zone: 'America/New_York' };
const SYDNEY = { lat: -33.8688, lon: 151.2093, zone: 'Australia/Sydney' };
const SEOUL = { lat: 37.5665, lon: 126.978, zone: 'Asia/Seoul' };
const TROMSO = { lat: 69.6492, lon: 18.9553, zone: 'Europe/Oslo' };
const day = (place: typeof LONDON, key: string, preset = PRESETS.photo) => sunDay(key, place.zone, place.lat, place.lon, preset);

describe('golden-hour: time zones', () => {
  test('a day starts at local midnight and is 23 or 25 hours long at daylight saving changes', () => {
    expect(new Date(startOfDay('2026-12-08', 'Asia/Seoul')).toISOString()).toBe('2026-12-07T15:00:00.000Z');
    expect(dayBounds('2026-03-08', 'America/New_York').length).toBe(23 * 3_600_000);
    expect(dayBounds('2026-11-01', 'America/New_York').length).toBe(25 * 3_600_000);
    expect(dayBounds('2026-03-29', 'Europe/London').length).toBe(23 * 3_600_000);
    expect(dayBounds('2026-04-05', 'Australia/Sydney').length).toBe(25 * 3_600_000);
    expect(dayBounds('2026-06-21', 'Asia/Kolkata').length).toBe(24 * 3_600_000);
  });

  test('offsets follow the zone rules, not the device', () => {
    expect(offsetMinutes(Date.UTC(2026, 0, 15), 'America/New_York')).toBe(-300);
    expect(offsetMinutes(Date.UTC(2026, 6, 15), 'America/New_York')).toBe(-240);
    expect(offsetMinutes(Date.UTC(2026, 6, 15), 'Asia/Kathmandu')).toBe(345);
    expect(offsetMinutes(Date.UTC(2026, 0, 15), 'Australia/Sydney')).toBe(660);
    expect(formatOffset(-240)).toBe('−04:00');
    expect(formatOffset(345)).toBe('+05:45');
  });

  test('date keys, wall-clock instants and date boundaries', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2028-03-01', -1)).toBe('2028-02-29');
    expect(parseDateKey('2026-02-30')).toBeNull();
    // 23:30 UTC on Dec 8 is already Dec 9 in Seoul and still Dec 8 in New York.
    const ms = Date.UTC(2026, 11, 8, 23, 30);
    expect(dateKeyIn(ms, 'Asia/Seoul')).toBe('2026-12-09');
    expect(dateKeyIn(ms, 'America/New_York')).toBe('2026-12-08');
    const at = instantAt('2026-03-08', 9 * 60, 'America/New_York');
    expect(new Date(at).toISOString()).toBe('2026-03-08T13:00:00.000Z');
    expect(minutesOfDay(at, 'America/New_York')).toBe(9 * 60);
  });

  test('open water gets a nautical zone with IANA’s reversed sign', () => {
    expect(nauticalZone(135)).toBe('Etc/GMT-9');
    expect(nauticalZone(-150)).toBe('Etc/GMT+10');
    expect(nauticalZone(3)).toBe('Etc/UTC');
  });
});

describe('golden-hour: sun', () => {
  test('London in December matches published sunrise and sunset (timeanddate.com)', () => {
    const d = day(LONDON, '2026-12-08');
    near(clock(d.events.sunrise, LONDON.zone), '07:52');
    near(clock(d.events.sunset, LONDON.zone), '15:52');
    near(clock(d.events.solarNoon, LONDON.zone), '11:52');
    expect(d.polar).toBeNull();
    expect(d.daylight / 3_600_000).toBeCloseTo(7.98, 1);
  });

  test('agrees with SunCalc’s own sunrise for the same day', () => {
    const d = day(SEOUL, '2026-06-21');
    const { start, length } = dayBounds('2026-06-21', SEOUL.zone);
    const direct = SunCalc.getTimes(new Date(start + length / 2), SEOUL.lat, SEOUL.lon, 0, 540);
    expect(Math.abs((d.events.sunrise as number) - +direct.sunrise)).toBeLessThan(1000);
    expect(Math.abs((d.events.sunset as number) - +direct.sunset)).toBeLessThan(1000);
  });

  test('southern hemisphere: Sydney’s long December day under daylight saving time', () => {
    const d = day(SYDNEY, '2026-12-21');
    near(clock(d.events.sunrise, SYDNEY.zone), '05:41');
    near(clock(d.events.sunset, SYDNEY.zone), '20:05');
    expect(d.daylight / 3_600_000).toBeGreaterThan(14.3);
    // The sun rises in the south-east and sets in the south-west there.
    expect(d.sunriseAzimuth).toBeGreaterThan(110);
    expect(d.sunriseAzimuth).toBeLessThan(125);
    expect(d.sunsetAzimuth).toBeGreaterThan(235);
  });

  test('northern sunrise azimuths swing with the season', () => {
    expect(day(NEW_YORK, '2026-06-21').sunriseAzimuth).toBeLessThan(60);
    expect(day(NEW_YORK, '2026-12-21').sunriseAzimuth).toBeGreaterThan(115);
  });

  test('on the spring-forward day, times stay in local wall-clock time', () => {
    const before = day(NEW_YORK, '2026-03-07');
    const after = day(NEW_YORK, '2026-03-08');
    near(clock(before.events.sunrise, NEW_YORK.zone), '06:19');
    near(clock(after.events.sunrise, NEW_YORK.zone), '07:17');
    expect(after.length).toBe(23 * 3_600_000);
    // The timeline still spans the whole (short) day with no gaps.
    expect(after.segments[0].start).toBe(after.start);
    expect(after.segments.at(-1)!.end).toBe(after.end);
    for (let i = 1; i < after.segments.length; i += 1) expect(after.segments[i].start).toBe(after.segments[i - 1].end);
  });

  test('golden and blue hour follow the configured thresholds, in order', () => {
    const d = day(LONDON, '2026-12-08');
    const e = d.events as Record<string, number>;
    const morning = ['astronomicalDawn', 'nauticalDawn', 'blueMorningStart', 'goldenMorningStart', 'sunrise', 'goldenMorningEnd', 'solarNoon'];
    const evening = ['solarNoon', 'goldenEveningStart', 'sunset', 'goldenEveningEnd', 'blueEveningEnd', 'nauticalDusk', 'astronomicalDusk'];
    for (const list of [morning, evening]) for (let i = 1; i < list.length; i += 1) expect(e[list[i]]).toBeGreaterThan(e[list[i - 1]]);
    expect(trueAltitude(SunCalc.getPosition(new Date(e.goldenMorningStart), LONDON.lat, LONDON.lon).altitude)).toBeCloseTo(-4, 1);
    expect(trueAltitude(SunCalc.getPosition(new Date(e.goldenMorningEnd), LONDON.lat, LONDON.lon).altitude)).toBeCloseTo(6, 1);
    expect(d.segments.map((s) => s.band)).toEqual(['night', 'astronomical', 'nautical', 'blue', 'golden', 'day', 'golden', 'blue', 'nautical', 'astronomical', 'night']);

    const classic = day(LONDON, '2026-12-08', PRESETS.classic);
    expect(classic.events.goldenMorningStart).toBe(classic.events.sunrise);
    expect(goldenWindows(classic)[0].start).toBeGreaterThan(goldenWindows(d)[0].start);
  });

  test('thresholds are clamped into a valid order', () => {
    expect(normalizeThresholds('classic')).toEqual(PRESETS.classic);
    expect(normalizeThresholds({ goldenUpper: 'x' })).toEqual(PRESETS.photo);
    const odd = normalizeThresholds({ goldenUpper: 2, goldenLower: 5, blueLower: 9 });
    expect(odd.goldenLower).toBeLessThan(odd.goldenUpper);
    expect(odd.blueLower).toBeLessThan(odd.goldenLower);
    expect(bandOf(10)).toBe('day');
    expect(bandOf(0)).toBe('golden');
    expect(bandOf(-5)).toBe('blue');
    expect(bandOf(-9)).toBe('nautical');
    expect(bandOf(-15)).toBe('astronomical');
    expect(bandOf(-30)).toBe('night');
  });

  test('refraction is inverted back to true altitude', () => {
    expect(trueAltitude(45)).toBeCloseTo(45 - 1 / 60, 2);
    expect(trueAltitude(0.3)).toBeLessThan(0);
  });
});

describe('golden-hour: high latitudes', () => {
  test('polar night in Tromsø: no sunrise or sunset, but golden and blue light around noon', () => {
    const d = day(TROMSO, '2026-12-21');
    expect(d.events.sunrise).toBeNull();
    expect(d.events.sunset).toBeNull();
    expect(d.polar).toBe('night');
    expect(d.daylight).toBe(0);
    expect(d.noonAltitude).toBeLessThan(-0.833);
    const golden = goldenWindows(d);
    expect(golden).toHaveLength(1);
    expect(golden[0].start).toBeLessThan(d.solarNoon as number);
    expect(golden[0].end).toBeGreaterThan(d.solarNoon as number);
  });

  test('midnight sun in Tromsø: up all day, golden light around midnight', () => {
    const d = day(TROMSO, '2026-06-21');
    expect(d.polar).toBe('day');
    expect(d.daylight).toBe(d.length);
    expect(d.events.sunrise).toBeNull();
    expect(d.events.civilDusk).toBeNull();
    expect(d.segments[0]).toMatchObject({ band: 'golden', start: d.start });
    expect(d.segments.at(-1)).toMatchObject({ band: 'golden', end: d.end });
  });

  test('a golden hour that runs across midnight is one window in the countdown', () => {
    const now = Date.UTC(2026, 5, 21, 18, 0);
    const next = nextGoldenHour(now, '2026-06-21', TROMSO.zone, TROMSO.lat, TROMSO.lon, PRESETS.photo);
    expect(next).not.toBeNull();
    expect(next!.active).toBe(false);
    expect(dateKeyIn(next!.start, TROMSO.zone)).toBe('2026-06-21');
    expect(dateKeyIn(next!.end, TROMSO.zone)).toBe('2026-06-22');
  });

  test('near the pole in deep winter there is no golden hour for a week', () => {
    const now = Date.UTC(2026, 11, 21, 12);
    expect(nextGoldenHour(now, '2026-12-21', 'Arctic/Longyearbyen', 85, 0, PRESETS.photo)).toBeNull();
    const d = sunDay('2026-12-21', 'Arctic/Longyearbyen', 85, 0, PRESETS.photo);
    expect(d.segments).toEqual([{ band: 'night', start: d.start, end: d.end }]);
  });

  test('Reykjavik’s summer twilight never reaches nautical darkness', () => {
    const d = sunDay('2026-06-21', 'Atlantic/Reykjavik', 64.1466, -21.9426, PRESETS.photo);
    expect(d.events.nauticalDusk).toBeNull();
    expect(d.events.astronomicalDusk).toBeNull();
    expect(d.segments.some((s) => s.band === 'night')).toBe(false);
  });
});

describe('golden-hour: countdown and guidance', () => {
  test('counts down to the evening golden hour, then reports it as active', () => {
    const before = nextGoldenHour(Date.UTC(2026, 11, 8, 12), '2026-12-08', LONDON.zone, LONDON.lat, LONDON.lon, PRESETS.photo);
    near(clock(before!.start, LONDON.zone), '14:51');
    expect(before!.active).toBe(false);
    expect(before!.morning).toBe(false);
    const during = nextGoldenHour(Date.UTC(2026, 11, 8, 15, 30), '2026-12-08', LONDON.zone, LONDON.lat, LONDON.lon, PRESETS.photo);
    expect(during!.active).toBe(true);
    const after = nextGoldenHour(Date.UTC(2026, 11, 8, 20), '2026-12-08', LONDON.zone, LONDON.lat, LONDON.lon, PRESETS.photo);
    expect(dateKeyIn(after!.start, LONDON.zone)).toBe('2026-12-09');
    expect(after!.morning).toBe(true);
  });

  test('phase at an instant and the tip that fits it', () => {
    const d = day(LONDON, '2026-12-08');
    const at = (ms: number) => phaseAt(ms, LONDON.lat, LONDON.lon, PRESETS.photo);
    const sunsetPhase = at(d.events.sunset as number);
    expect(guidanceFor(sunsetPhase, { ms: d.events.sunset, events: d.events }, null)).toBe('horizon');
    const golden = (d.events.goldenEveningStart as number) + 5 * 60_000;
    expect(guidanceFor(at(golden), { ms: golden, events: d.events }, null)).toBe('golden');
    const blue = (d.events.goldenEveningEnd as number) + 5 * 60_000;
    expect(at(blue).band).toBe('blue');
    expect(at(blue).rising).toBe(false);
    expect(guidanceFor(at(blue), { ms: blue, events: d.events }, null)).toBe('blue');
    const night = Date.UTC(2026, 11, 8, 23);
    expect(guidanceFor(at(night), { ms: night, events: d.events }, { altitude: 30, fraction: 0.9 })).toBe('moon');
    expect(guidanceFor(at(night), { ms: night, events: d.events }, { altitude: -10, fraction: 0.9 })).toBe('night');
    const sydneyNoon = day(SYDNEY, '2026-12-21').events.solarNoon as number;
    const high = phaseAt(sydneyNoon, SYDNEY.lat, SYDNEY.lon);
    expect(guidanceFor(high, { ms: sydneyNoon, events: {} }, null)).toBe('midday');
  });

  test('compass points', () => {
    expect(compassIndex(0)).toBe(0);
    expect(compassIndex(359)).toBe(0);
    expect(compassIndex(90)).toBe(4);
    expect(compassIndex(213)).toBe(9);
  });
});

describe('golden-hour: moon', () => {
  test('finds the December 2026 full and new moons (USNO: Dec 24 01:28 UT, Dec 9 00:52 UT)', () => {
    const from = Date.UTC(2026, 11, 8, 12);
    expect(Math.abs((nextMoonPhase(from, 0.5) as number) - Date.UTC(2026, 11, 24, 1, 28)) / 60_000).toBeLessThan(10);
    expect(Math.abs((nextMoonPhase(from, 0) as number) - Date.UTC(2026, 11, 9, 0, 52)) / 60_000).toBeLessThan(10);
  });

  test('illumination and phase names', () => {
    const full = moonAt(Date.UTC(2026, 11, 24, 1, 28), LONDON.lat, LONDON.lon);
    expect(full.name).toBe('full');
    expect(full.fraction).toBeGreaterThan(0.98);
    const fresh = moonAt(Date.UTC(2026, 11, 9, 0, 52), LONDON.lat, LONDON.lon);
    expect(fresh.fraction).toBeLessThan(0.02);
    expect(phaseName(0.1)).toBe('waxingCrescent');
    expect(phaseName(0.25)).toBe('firstQuarter');
    expect(phaseName(0.4)).toBe('waxingGibbous');
    expect(phaseName(0.6)).toBe('waningGibbous');
    expect(phaseName(0.75)).toBe('lastQuarter');
    expect(phaseName(0.9)).toBe('waningCrescent');
    expect(phaseName(0.99)).toBe('new');
  });

  test('moonrise and moonset fall inside the local day, and polar moons are flagged', () => {
    const md = moonDay('2026-12-08', LONDON.zone, LONDON.lat, LONDON.lon);
    const { start, end } = dayBounds('2026-12-08', LONDON.zone);
    for (const t of [md.rise, md.set]) {
      expect(t).not.toBeNull();
      expect(t as number).toBeGreaterThanOrEqual(start);
      expect(t as number).toBeLessThan(end);
    }
    expect(md.always).toBeNull();
    const polar = moonDay('2026-12-21', TROMSO.zone, TROMSO.lat, TROMSO.lon);
    expect(polar.rise).toBeNull();
    expect(polar.always).toBe('up');
  });

  test('the lit shape mirrors between hemispheres and vanishes at new moon', () => {
    expect(moonLitPath(0, 30, 40, 40)).toBe('');
    const north = moonLitPath(0.2, 30, 40, 40, false);
    const south = moonLitPath(0.2, 30, 40, 40, true);
    expect(north).not.toBe(south);
    expect(north).toContain('A30,30 0 0 1'); // waxing: lit limb on the right in the north
    expect(south).toContain('A30,30 0 0 0');
  });
});

describe('golden-hour: places (offline)', () => {
  test('the bundled gazetteer loads with valid time zones', () => {
    expect(places.length).toBeGreaterThan(5000);
    for (const zone of new Set(places.map((p) => p.zone))) expect(() => new Intl.DateTimeFormat('en', { timeZone: zone })).not.toThrow();
  });

  test('search is accent-insensitive, prefers prefixes and big places, and takes a country qualifier', () => {
    expect(fold('Tromsø')).toBe('tromso');
    expect(searchPlaces(places, 'sao paulo')[0].name).toBe('São Paulo');
    expect(searchPlaces(places, 'tromso')[0].zone).toBe('Europe/Oslo');
    expect(searchPlaces(places, 'seoul')[0].zone).toBe('Asia/Seoul');
    expect(searchPlaces(places, '서울')[0].name).toBe('Seoul');
    const portland = searchPlaces(places, 'Portland, US');
    expect(portland.map((p) => p.region).sort()).toEqual(['Maine', 'Oregon']);
    expect(searchPlaces(places, 'springfield, ohio').map((p) => p.region)).toEqual(['Ohio']);
    expect(searchPlaces(places, '   ')).toEqual([]);
  });

  test('a tapped point takes the nearest place’s zone, or a nautical zone at sea', () => {
    expect(zoneForPoint(places, 48.86, 2.35).zone).toBe('Europe/Paris');
    expect(zoneForPoint(places, 36.17, -115.14).zone).toBe('America/Los_Angeles');
    const ocean = zoneForPoint(places, -40, -130);
    expect(ocean.source).toBe('longitude');
    expect(ocean.zone).toBe('Etc/GMT+9');
    expect(nearestPlace(places, 37.57, 126.98)!.place.name).toBe('Seoul');
    expect(placeInZone(places, 'Asia/Seoul')!.name).toBe('Seoul');
  });

  test('typed coordinates', () => {
    expect(parseCoordinates('37.5665, 126.978')).toEqual({ lat: 37.5665, lon: 126.978 });
    expect(parseCoordinates('33.87 S, 151.21 E')).toEqual({ lat: -33.87, lon: 151.21 });
    expect(parseCoordinates('40.7N 74W')).toEqual({ lat: 40.7, lon: -74 });
    expect(parseCoordinates('95, 10')).toBeNull();
    expect(parseCoordinates('Paris')).toBeNull();
  });
});

describe('golden-hour: saved state and location permission', () => {
  const memoryStore = () => {
    const map = new Map<string, unknown>();
    return {
      map,
      get: async (key: string) => map.get(key),
      set: async (key: string, value: unknown) => {
        map.set(key, structuredClone(value));
      },
    };
  };
  const paris = { name: 'Paris', region: 'Île-de-France', country: 'FR', lat: 48.8566, lon: 2.3522, zone: 'Europe/Paris', source: 'search' };

  test('favorites and settings persist and reload', async () => {
    const store = memoryStore();
    let favorites = toggleFavorite([], paris);
    favorites = toggleFavorite(favorites, { ...paris, name: 'Tokyo', lat: 35.68, lon: 139.69, zone: 'Asia/Tokyo' });
    await saveState(store, 'favorites', favorites);
    await saveState(store, 'settings', { preset: 'classic' });
    await saveState(store, 'location', paris);
    const loaded = await loadState(store);
    expect(loaded.favorites.map((f) => f.name)).toEqual(['Tokyo', 'Paris']);
    expect(loaded.settings).toEqual({ preset: 'classic' });
    expect(loaded.location).toMatchObject({ name: 'Paris', zone: 'Europe/Paris' });
    expect(isFavorite(loaded.favorites, { ...paris, lat: 48.8567 })).toBe(true);
    expect(toggleFavorite(loaded.favorites, paris).map((f) => f.name)).toEqual(['Tokyo']);
    await expect(saveState(store, 'secrets', 1)).rejects.toThrow();
    expect(STORE_KEYS).toEqual(['location', 'favorites', 'settings']);
  });

  test('malformed saved data is repaired, not fatal', async () => {
    const store = memoryStore();
    store.map.set('location', { lat: 200, lon: 0, zone: 'Europe/Paris' });
    store.map.set('favorites', [paris, paris, { lat: 1, lon: 1, zone: 'Not/AZone' }, 'junk']);
    store.map.set('settings', { preset: 'nope' });
    const loaded = await loadState(store);
    expect(loaded.location).toBeNull();
    expect(loaded.favorites).toHaveLength(1);
    expect(loaded.settings).toEqual(normalizeSettings(undefined));
    expect(normalizeFavorites('x')).toEqual([]);
    expect(normalizeLocation({ ...paris, lon: 362.3522 })!.lon).toBeCloseTo(2.3522, 4);
  });

  const geolocation = (outcome: { coords?: object; code?: number; throws?: boolean }) => ({
    getCurrentPosition(success: (p: unknown) => void, failure: (e: unknown) => void) {
      if (outcome.throws) throw new Error('blocked');
      if (outcome.coords) success({ coords: outcome.coords });
      else failure({ code: outcome.code });
    },
  });

  test('location permission granted, denied, unavailable, timed out or missing', async () => {
    await expect(locate(geolocation({ coords: { latitude: 37.5, longitude: 127, accuracy: 30 } }) as never)).resolves.toEqual({ lat: 37.5, lon: 127, accuracy: 30 });
    const codeOf = (promise: Promise<unknown>) =>
      promise.then(
        () => 'resolved',
        (error) => (error instanceof LocationError ? error.code : 'other'),
      );
    expect(await codeOf(locate(geolocation({ code: 1 }) as never))).toBe('denied');
    expect(await codeOf(locate(geolocation({ code: 2 }) as never))).toBe('unavailable');
    expect(await codeOf(locate(geolocation({ code: 3 }) as never))).toBe('timeout');
    expect(await codeOf(locate(geolocation({ throws: true }) as never))).toBe('denied');
    expect(await codeOf(locate(undefined))).toBe('unsupported');
    expect(await codeOf(locate(geolocation({ coords: { latitude: 'x', longitude: 0 } }) as never))).toBe('unavailable');
  });
});

describe('golden-hour: offline', () => {
  test('calculations make no network requests', () => {
    const original = globalThis.fetch;
    const calls: unknown[] = [];
    globalThis.fetch = ((...args: unknown[]) => {
      calls.push(args);
      throw new Error('offline');
    }) as typeof fetch;
    try {
      const d = day(SEOUL, '2026-12-08');
      sunPath(d.start, d.end, SEOUL.lat, SEOUL.lon);
      moonDay('2026-12-08', SEOUL.zone, SEOUL.lat, SEOUL.lon);
      nextMoonPhase(Date.now(), 0.5);
      searchPlaces(places, 'busan');
      zoneForPoint(places, 35.1, 129.0);
    } finally {
      globalThis.fetch = original;
    }
    expect(calls).toHaveLength(0);
  });

  test('the package declares no network and full offline support, and ships its data', () => {
    const manifest = JSON.parse(fs.readFileSync(path.join(APP, 'miniapp.json'), 'utf8'));
    expect(manifest.network).toEqual([]);
    expect(manifest.offline).toBe('full');
    expect(manifest.runtime).toBe(5);
    expect(manifest.hosts).toEqual(['snapnote-ios', 'openminiapp-android']);
    expect(manifest.minimumHostVersion).toBe('8.15.0');
    expect(manifest.hostVersions).toEqual({ 'openminiapp-android': '1.4.0' });
    expect(manifest.permissions).toEqual(['location.current', 'notifications.schedule', 'sensors.watch']);
    for (const file of ['places.json', 'land.json', 'borders.json']) expect(fs.existsSync(path.join(APP, 'src/data', file))).toBe(true);
    const sources = ['app.js', 'astro.js', 'device.js', 'map.js', 'places.js', 'reminders.js', 'state.js', 'tz.js'].map((f) => fs.readFileSync(path.join(APP, 'src', f), 'utf8')).join('\n');
    expect(sources).not.toMatch(/https?:\/\/(?!www\.w3\.org)/);
  });
});

describe('golden-hour: drawing math', () => {
  test('timeline bars cover the day and the arc keeps the horizon visible', () => {
    const d = day(LONDON, '2026-12-08');
    const bars = timelineBars(d.segments, d.start, d.end);
    expect(bars.reduce((sum, b) => sum + b.width, 0)).toBeCloseTo(100, 6);
    const scales = arcScales({ start: d.start, end: d.end, width: 360, height: 150, maxAltitude: 15 });
    expect(scales.top).toBeGreaterThanOrEqual(20);
    expect(scales.x(d.start)).toBe(0);
    expect(scales.x(d.end)).toBe(360);
    expect(scales.y(0)).toBeGreaterThan(scales.y(10));
  });

  test('sky dome: horizon on the rim, zenith in the center, north up', () => {
    expect(domePoint(0, 0, 100)).toEqual({ x: 0, y: -100 });
    expect(domePoint(90, 0, 100)).toEqual({ x: 100, y: 0 });
    expect(domePoint(180, 90, 100)).toEqual({ x: 0, y: 0 });
    expect(domePath([{ azimuth: 90, altitude: -5 }, { azimuth: 120, altitude: 10 }, { azimuth: 180, altitude: 30 }], 90)).toMatch(/^M[^M]+L[^M]+$/);
  });
});

describe('golden-hour: reminders', () => {
  const START = Date.UTC(2026, 11, 12, 17, 42);
  const window = { dateKey: '2026-12-12', band: 'golden', morning: false, start: START };

  test('ids fit the host charset, round-trip, and reject impossible dates', () => {
    expect(reminderId('2026-12-12', 'golden', true)).toBe('gh-20261212-gm');
    expect(reminderId('2026-12-12', 'blue', false)).toBe('gh-20261212-be');
    expect(reminderId('2026-12-12', 'day', false)).toBe('');
    expect(reminderId('Saturday', 'golden', true)).toBe('');
    expect(parseReminderId('gh-20261212-gm')).toEqual({ dateKey: '2026-12-12', band: 'golden', morning: true });
    expect(parseReminderId('gh-20261212-be')).toEqual({ dateKey: '2026-12-12', band: 'blue', morning: false });
    expect(parseReminderId('gh-20260231-gm')).toBeNull();
    expect(parseReminderId('gh-20261212-gx')).toBeNull();
    expect(parseReminderId(undefined)).toBeNull();
    expect(reminderId('2026-12-12', 'golden', true)).toMatch(/^[A-Za-z0-9_-]{1,64}$/);
  });

  test('a reminder is due before the window, inside the host limits', () => {
    const now = START - 3 * 3600_000;
    expect(reminderWindow(window, 30, now)).toEqual({ id: 'gh-20261212-ge', at: START - 30 * 60_000, lead: 30 });
    expect(reminderWindow(window, 5, now)).toBeNull();
    expect(reminderWindow(window, 30, START - 10 * 60_000)).toBeNull();
    expect(reminderWindow({ ...window, start: now + 367 * 24 * 3600_000 }, 10, now)).toBeNull();
    const leads = reminderLeads(window, START - 3600_000);
    expect(leads.map((option) => option.lead)).toEqual([10, 30, 60]);
    expect(leads.find((option) => option.lead === 60)?.available).toBe(false);
    expect(leads.find((option) => option.lead === 30)?.available).toBe(true);
  });

  test('the calendar fallback escapes text, uses UTC, and adds the alert', () => {
    const ics = icsForWindow({
      start: START,
      end: START + 30 * 60_000,
      lead: 30,
      title: 'Golden hour · Oslo, NO',
      description: 'Line one; line two,\nline three',
      location: 'Oslo',
      uid: 'gh-20261212-ge@example.com',
      now: Date.UTC(2026, 11, 10, 9, 0),
    });
    expect(ics.startsWith('BEGIN:VCALENDAR\r\n')).toBe(true);
    expect(ics.endsWith('END:VCALENDAR\r\n')).toBe(true);
    expect(ics).toContain('DTSTAMP:20261210T090000Z');
    expect(ics).toContain('DTSTART:20261212T174200Z');
    expect(ics).toContain('DTEND:20261212T181200Z');
    expect(ics).toContain('SUMMARY:Golden hour · Oslo\\, NO');
    expect(ics).toContain('DESCRIPTION:Line one\\; line two\\,\\nline three');
    expect(ics).toContain('TRIGGER:-PT30M');
    expect(ics).not.toMatch(/[^\r]\n[^ ]/);
    expect(icsText('a\\b,c;d')).toBe('a\\\\b\\,c\\;d');
    expect(icsFilename('2026-12-12', 'golden', true)).toBe('golden-hour-2026-12-12-golden-am.ics');
    expect(icsFilename('2026-12-12', 'blue', false)).toBe('golden-hour-2026-12-12-blue-pm.ics');
    expect(icsFilename('nope', 'golden')).toBe('golden-hour-light-golden-pm.ics');
    const long = icsForWindow({ start: START, end: START + 1, title: 'x'.repeat(120), uid: 'u' });
    expect(long).toMatch(/\r\n {1}x/);
    expect(long).toContain('DTEND:20261212T174300Z');
    const korean = icsForWindow({ start: START, end: START + 1, title: '골든아워 · 서울특별시 광화문', description: '빛이 좋은 시간이에요. '.repeat(6), uid: 'u2' });
    for (const line of korean.split('\r\n')) expect(Buffer.byteLength(line, 'utf8')).toBeLessThanOrEqual(75);
    expect(korean).toContain('SUMMARY:골든아워 · 서울특별시 광화문');
  });
});

describe('golden-hour: runtime 5 device bridge', () => {
  const codeOf = async (promise: Promise<unknown>) => promise.then(() => 'ok', (error) => (error instanceof LocationError ? error.code : 'other'));

  test('location prefers the host, asks for an approximate fix, and falls back to the browser', async () => {
    const options: unknown[] = [];
    const native = {
      capabilities: ['location.current'],
      location: {
        getCurrent: async (given: unknown) => {
          options.push(given);
          return { status: 'ok', value: { latitude: 37.5665, longitude: 126.978, accuracy: 40, precise: false } };
        },
      },
    };
    await expect(readLocation(native as never, undefined)).resolves.toEqual({ lat: 37.5665, lon: 126.978, accuracy: 40, precise: false, source: 'native' });
    expect(options).toEqual([{ accuracy: 'approximate', timeoutMs: 15_000 }]);
    const denied = { capabilities: ['location.current'], location: { getCurrent: async () => ({ status: 'denied', code: 'permission_denied' }) } };
    expect(await codeOf(readLocation(denied as never, undefined))).toBe('denied');
    const timedOut = { capabilities: ['location.current'], location: { getCurrent: async () => ({ status: 'error', code: 'timeout' }) } };
    expect(await codeOf(readLocation(timedOut as never, undefined))).toBe('timeout');
    const broken = { capabilities: ['location.current'], location: { getCurrent: async () => ({ status: 'ok', value: { latitude: 'x', longitude: 0 } }) } };
    expect(await codeOf(readLocation(broken as never, undefined))).toBe('unavailable');
    const browser = { getCurrentPosition: (done: (value: unknown) => void) => done({ coords: { latitude: 51.5, longitude: -0.12, accuracy: 25 } }) };
    await expect(readLocation(null, browser as never)).resolves.toEqual({ lat: 51.5, lon: -0.12, accuracy: 25, precise: true, source: 'web' });
    await expect(readLocation({ capabilities: [] } as never, browser as never)).resolves.toMatchObject({ source: 'web' });
  });

  test('supports and bridgeFrom read only a declared capability', () => {
    const bridge = { capabilities: ['sensors.watch', 'location.current'] };
    expect(bridgeFrom({ SnapnoteMiniApp: bridge } as never)).toBe(bridge);
    expect(bridgeFrom({} as never)).toBeNull();
    expect(bridgeFrom(undefined)).toBeNull();
    expect(supports(bridge as never, 'sensors.watch')).toBe(true);
    expect(supports(bridge as never, 'torch.set')).toBe(false);
    expect(supports(null, 'sensors.watch')).toBe(false);
  });

  test('heading maths: absolute alpha, Safari compass, screen rotation', () => {
    expect(normalizeHeading(-10)).toBe(350);
    expect(normalizeHeading(370)).toBe(10);
    expect(normalizeHeading(Number.NaN)).toBeNull();
    expect(headingFromOrientation({ type: 'deviceorientationabsolute', absolute: true, alpha: 90 })).toBe(270);
    expect(headingFromOrientation({ type: 'deviceorientationabsolute', alpha: 0 }, 90)).toBe(90);
    expect(headingFromOrientation({ type: 'deviceorientation', absolute: false, alpha: 90 })).toBeNull();
    expect(headingFromOrientation({ type: 'deviceorientation', webkitCompassHeading: 42 })).toBe(42);
    expect(headingFromOrientation(null)).toBeNull();
    expect(relativeBearing(350, 10)).toBe(-20);
    expect(relativeBearing(10, 350)).toBe(20);
    expect(relativeBearing(90, 90)).toBe(0);
    expect(relativeBearing(Number.NaN, 0)).toBeNull();
  });

  test('reminders go through the host only when it declares the operation', async () => {
    const calls: unknown[] = [];
    const native = {
      capabilities: ['notifications.schedule'],
      notifications: {
        schedule: async (given: unknown) => {
          calls.push(given);
          return { status: 'ok', value: { id: 'gh-20261212-ge' } };
        },
        cancel: async (given: unknown) => {
          calls.push(given);
          return { status: 'ok' };
        },
        list: async () => ({ status: 'ok', value: { items: [{ id: 'gh-20261212-ge', at: 1, repeat: 'none' }, { id: 3 }, null] } }),
      },
    };
    await expect(
      scheduleReminder(native as never, { id: 'gh-20261212-ge', at: 1_766_000_000_000 }, { title: 'Golden hour in 30 min', body: 'My location · 4:33 – 5:32 PM' }),
    ).resolves.toEqual({ status: 'ok' });
    expect(calls[0]).toEqual({
      id: 'gh-20261212-ge',
      title: 'Golden hour in 30 min',
      body: 'My location · 4:33 – 5:32 PM',
      at: 1_766_000_000_000,
      repeat: 'none',
    });
    await expect(cancelReminder(native as never, 'gh-20261212-ge')).resolves.toEqual({ status: 'ok' });
    expect(calls[1]).toEqual({ id: 'gh-20261212-ge' });
    await expect(listReminders(native as never)).resolves.toEqual({ status: 'ok', items: [{ id: 'gh-20261212-ge', at: 1, repeat: 'none' }] });
    await expect(scheduleReminder(null, { id: 'x', at: 1 }, { title: 't', body: '' })).resolves.toEqual({ status: 'unsupported' });
    const denied = { capabilities: ['notifications.schedule'], notifications: { schedule: async () => ({ status: 'denied', code: 'permission_denied' }) } };
    await expect(scheduleReminder(denied as never, { id: 'x', at: 1 }, { title: 't', body: '' })).resolves.toEqual({ status: 'denied', code: 'permission_denied' });
    const broken = { capabilities: ['notifications.schedule'], notifications: { schedule: async () => { throw new Error('busy'); } } };
    await expect(scheduleReminder(broken as never, { id: 'x', at: 1 }, { title: 't', body: '' })).resolves.toEqual({ status: 'error' });
  });

  test('the host compass subscribes to heading events and stops the sensor', async () => {
    const listeners = new Map<string, (event: unknown) => void>();
    const watch = jest.fn(async () => ({ status: 'ok' }));
    const stop = jest.fn(async () => ({ status: 'ok' }));
    const bridge = {
      capabilities: ['sensors.watch'],
      on: (name: string, listener: (event: unknown) => void) => {
        listeners.set(name, listener);
        return () => listeners.delete(name);
      },
      sensors: { watch, stop },
    };
    const readings: unknown[] = [];
    const control = startHeading(bridge as never, (reading) => readings.push(reading), {} as never);
    expect(control.kind).toBe('native');
    expect(watch).toHaveBeenCalledWith({ type: 'heading', intervalMs: 250 });
    listeners.get('sensor')?.({ sensor: 'heading', magneticHeading: 358, trueHeading: 12, accuracy: 5 });
    expect(readings.at(-1)).toEqual({ heading: 12, trueNorth: true, accuracy: 5 });
    listeners.get('sensor')?.({ sensor: 'motion', alpha: 1 });
    expect(readings).toHaveLength(1);
    control.stop();
    expect(stop).toHaveBeenCalledWith({ type: 'heading' });
    expect(listeners.has('sensor')).toBe(false);
    expect(startHeading({ capabilities: [] } as never, () => {}, {} as never).kind).toBe('none');
  });
});
