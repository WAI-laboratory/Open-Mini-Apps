/**
 * Sun and moon for a place and a date at that place. Pure: no DOM, no network.
 *
 * SunCalc (vendor/suncalc.js) does the astronomy. This module decides what a "day" is
 * (the date at the place, see tz.js), which sun altitudes bound golden and blue hour, and
 * turns SunCalc's answers into the timeline, events and countdowns the app shows.
 *
 * Altitudes: the thresholds below are geometric (true) altitudes of the Sun's center,
 * as SunCalc's getTimes uses them; -0.833° is the standard sunrise/sunset altitude, which
 * already allows for refraction and the Sun's radius. getPosition returns apparent
 * (refracted) altitude, so positions are converted back before they are compared.
 */
import * as SunCalc from './vendor/suncalc.js';
import { addDays, dayBounds, offsetMinutes, TIME } from './tz.js';

export const HORIZON = -0.833;
export const CIVIL = -6;
export const NAUTICAL = -12;
export const ASTRONOMICAL = -18;

/**
 * Golden and blue hour bounds, in degrees of sun altitude. There is no single official
 * definition; these presets are the two photographers use most.
 *   photo:   golden −4° … +6°, blue −6° … −4° (what most photo planners show)
 *   classic: golden sunrise … +6°, blue = civil twilight (−6° … sunrise)
 */
export const PRESETS = Object.freeze({
  photo: Object.freeze({ goldenUpper: 6, goldenLower: -4, blueLower: -6 }),
  classic: Object.freeze({ goldenUpper: 6, goldenLower: HORIZON, blueLower: -6 }),
});

export const DEFAULT_THRESHOLDS = PRESETS.photo;

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

/**
 * Valid, ordered thresholds from anything (saved settings, a preset name). Each band keeps at
 * least half a degree, and blue hour stays above nautical twilight.
 */
export function normalizeThresholds(input) {
  const source = typeof input === 'string' ? PRESETS[input] : input;
  const base = DEFAULT_THRESHOLDS;
  const num = (value, fallback) => (typeof value === 'number' && Number.isFinite(value) ? value : fallback);
  const goldenUpper = clamp(num(source?.goldenUpper, base.goldenUpper), 1, 15);
  const goldenLower = clamp(num(source?.goldenLower, base.goldenLower), -8, goldenUpper - 0.5);
  const blueLower = clamp(num(source?.blueLower, base.blueLower), NAUTICAL + 0.5, goldenLower - 0.5);
  return { goldenUpper, goldenLower, blueLower };
}

/** Band ids, darkest first. */
export const BANDS = ['night', 'astronomical', 'nautical', 'blue', 'golden', 'day'];

/** The band a true sun altitude falls in. */
export function bandOf(altitude, thresholds = DEFAULT_THRESHOLDS) {
  if (altitude >= thresholds.goldenUpper) return 'day';
  if (altitude >= thresholds.goldenLower) return 'golden';
  if (altitude >= thresholds.blueLower) return 'blue';
  if (altitude >= NAUTICAL) return 'nautical';
  if (altitude >= ASTRONOMICAL) return 'astronomical';
  return 'night';
}

const RAD = Math.PI / 180;

/** SunCalc's refraction (Meeus 16.4), radians in and out; clamped at the horizon as SunCalc does. */
function refraction(h) {
  const x = Math.max(h, 0);
  return 0.0002967 / Math.tan(x + 0.00312536 / (x + 0.08901179));
}

/** Inverts SunCalc's refraction: apparent altitude (deg) → true altitude (deg). */
export function trueAltitude(apparent) {
  const a = apparent * RAD;
  let h = a;
  for (let i = 0; i < 4; i += 1) h = a - refraction(h);
  return h / RAD;
}

/** Apparent sun position: { azimuth (0 = N, clockwise), altitude (deg, refracted), trueAltitude }. */
export function sunPosition(ms, lat, lon) {
  const p = SunCalc.getPosition(new Date(ms), lat, lon);
  return { azimuth: p.azimuth, altitude: p.altitude, trueAltitude: trueAltitude(p.altitude) };
}

// SunCalc computes every altitude in its exported `times` table. Register each threshold
// the app needs once, under its own names.
const levelNames = new Map(SunCalc.times.map(([angle, rise, set]) => [angle, { rise, set }]));

function namesFor(angle) {
  let names = levelNames.get(angle);
  if (!names) {
    names = { rise: `gh-rise:${angle}`, set: `gh-set:${angle}` };
    SunCalc.addTime(angle, names.rise, names.set);
    levelNames.set(angle, names);
  }
  return names;
}

function levelsFor(thresholds) {
  return [...new Set([ASTRONOMICAL, NAUTICAL, CIVIL, HORIZON, thresholds.blueLower, thresholds.goldenLower, thresholds.goldenUpper])];
}

/**
 * Every crossing of each level within [start, end): SunCalc answers for one civil day at a
 * fixed UTC offset, so ask for the day before, the day and the day after (each at its own
 * offset) and keep what falls inside the place's real day. That covers days of 23 or 25
 * hours and events SunCalc files under a neighbouring date.
 */
function crossings(key, zone, lat, lon, levels, start, end) {
  const found = new Map(levels.map((level) => [level, { rise: [], set: [] }]));
  let solarNoon = null;
  for (const k of [addDays(key, -1), key, addDays(key, 1)]) {
    const bounds = k === key ? { start, end, length: end - start } : dayBounds(k, zone);
    const noon = bounds.start + bounds.length / 2;
    const times = SunCalc.getTimes(new Date(noon), lat, lon, 0, offsetMinutes(noon, zone));
    if (times.solarNoon && times.solarNoon >= start && times.solarNoon < end && solarNoon === null) solarNoon = +times.solarNoon;
    for (const level of levels) {
      const names = namesFor(level);
      for (const kind of ['rise', 'set']) {
        const value = times[names[kind]];
        if (!value) continue;
        const ms = +value;
        const list = found.get(level)[kind];
        if (ms >= start && ms < end && !list.some((other) => Math.abs(other - ms) < 120_000)) list.push(ms);
      }
    }
  }
  for (const entry of found.values()) {
    entry.rise.sort((a, b) => a - b);
    entry.set.sort((a, b) => a - b);
  }
  return { found, solarNoon };
}

function trueAltitudeAt(ms, lat, lon) {
  return sunPosition(ms, lat, lon).trueAltitude;
}

/** Total time in [start, end) with the true altitude above a level, from its crossings. */
function timeAbove(level, entry, start, end, lat, lon) {
  const events = [...entry.rise.map((t) => ({ t, up: true })), ...entry.set.map((t) => ({ t, up: false }))].sort((a, b) => a.t - b.t);
  let up = trueAltitudeAt(start, lat, lon) > level;
  let since = start;
  let total = 0;
  for (const event of events) {
    if (up && !event.up) total += event.t - since;
    if (!up && event.up) since = event.t;
    up = event.up;
  }
  if (up) total += end - since;
  return total;
}

/**
 * Everything about the sun on a date at a place.
 * @returns {{
 *   key: string, zone: string, start: number, end: number, length: number,
 *   events: Record<string, number|null>, segments: {band: string, start: number, end: number}[],
 *   daylight: number, polar: 'day'|'night'|null, solarNoon: number|null, noonAltitude: number,
 *   sunriseAzimuth: number|null, sunsetAzimuth: number|null, thresholds: object
 * }}
 */
export function sunDay(key, zone, lat, lon, thresholdsInput) {
  const thresholds = normalizeThresholds(thresholdsInput);
  const { start, end, length } = dayBounds(key, zone);
  const levels = levelsFor(thresholds);
  const { found, solarNoon } = crossings(key, zone, lat, lon, levels, start, end);
  const first = (level, kind) => found.get(level)[kind][0] ?? null;
  const last = (level, kind) => found.get(level)[kind].at(-1) ?? null;

  const events = {
    astronomicalDawn: first(ASTRONOMICAL, 'rise'),
    nauticalDawn: first(NAUTICAL, 'rise'),
    civilDawn: first(CIVIL, 'rise'),
    blueMorningStart: first(thresholds.blueLower, 'rise'),
    goldenMorningStart: first(thresholds.goldenLower, 'rise'),
    sunrise: first(HORIZON, 'rise'),
    goldenMorningEnd: first(thresholds.goldenUpper, 'rise'),
    solarNoon,
    goldenEveningStart: last(thresholds.goldenUpper, 'set'),
    sunset: last(HORIZON, 'set'),
    goldenEveningEnd: last(thresholds.goldenLower, 'set'),
    blueEveningEnd: last(thresholds.blueLower, 'set'),
    civilDusk: last(CIVIL, 'set'),
    nauticalDusk: last(NAUTICAL, 'set'),
    astronomicalDusk: last(ASTRONOMICAL, 'set'),
  };

  // Timeline: cut the day at every band boundary, then name each piece by the altitude
  // in its middle (between two consecutive crossings the band cannot change).
  const cuts = new Set([start, end]);
  for (const level of [ASTRONOMICAL, NAUTICAL, thresholds.blueLower, thresholds.goldenLower, thresholds.goldenUpper]) {
    for (const t of [...found.get(level).rise, ...found.get(level).set]) cuts.add(t);
  }
  const sorted = [...cuts].sort((a, b) => a - b);
  const segments = [];
  for (let i = 0; i < sorted.length - 1; i += 1) {
    const [a, b] = [sorted[i], sorted[i + 1]];
    if (b - a < 1000) continue;
    const band = bandOf(trueAltitudeAt((a + b) / 2, lat, lon), thresholds);
    const previous = segments.at(-1);
    if (previous && previous.band === band) previous.end = b;
    else segments.push({ band, start: a, end: b });
  }

  const noon = solarNoon ?? start + length / 2;
  const noonAltitude = trueAltitudeAt(noon, lat, lon);
  const horizon = found.get(HORIZON);
  const daylight = timeAbove(HORIZON, horizon, start, end, lat, lon);
  const polar = horizon.rise.length || horizon.set.length ? null : noonAltitude > HORIZON ? 'day' : 'night';

  return {
    key,
    zone,
    start,
    end,
    length,
    thresholds,
    events,
    segments,
    daylight,
    polar,
    solarNoon,
    noonAltitude,
    sunriseAzimuth: events.sunrise === null ? null : sunPosition(events.sunrise, lat, lon).azimuth,
    sunsetAzimuth: events.sunset === null ? null : sunPosition(events.sunset, lat, lon).azimuth,
  };
}

/** The band at an instant, and whether the sun is climbing. */
export function phaseAt(ms, lat, lon, thresholdsInput) {
  const thresholds = normalizeThresholds(thresholdsInput);
  const now = sunPosition(ms, lat, lon);
  const later = sunPosition(ms + 60_000, lat, lon);
  return {
    band: bandOf(now.trueAltitude, thresholds),
    rising: later.trueAltitude > now.trueAltitude,
    azimuth: now.azimuth,
    altitude: now.altitude,
    trueAltitude: now.trueAltitude,
  };
}

/** Golden-hour windows of a day: [{start, end, morning}] (a window can run past midnight; it is cut at the day's edges). */
export function goldenWindows(day) {
  return day.segments
    .filter((segment) => segment.band === 'golden')
    .map((segment) => ({
      start: segment.start,
      end: segment.end,
      morning: day.solarNoon === null ? segment.start < day.start + day.length / 2 : segment.start < day.solarNoon,
    }));
}

/**
 * The golden hour happening now, or the next one within `days` days.
 * @returns {{active: boolean, start: number, end: number, morning: boolean, key: string} | null}
 */
export function nextGoldenHour(now, today, zone, lat, lon, thresholds, days = 7) {
  const windows = [];
  for (let i = 0; i <= days; i += 1) {
    const key = addDays(today, i);
    const day = sunDay(key, zone, lat, lon, thresholds);
    for (const window of goldenWindows(day)) {
      const previous = windows.at(-1);
      // A window cut at midnight continues in the next day: join the two.
      if (previous && Math.abs(previous.end - window.start) < 1000) previous.end = window.end;
      else windows.push({ ...window, key });
    }
    // Answer once the first upcoming window is known to be whole (it ends before this day does).
    const upcoming = windows.find((window) => window.end > now);
    if (upcoming && upcoming.end < day.end) return { ...upcoming, active: upcoming.start <= now };
  }
  const upcoming = windows.find((window) => window.end > now);
  return upcoming ? { ...upcoming, active: upcoming.start <= now } : null;
}

/** Sun positions through a day, every `step` minutes, for the arc and the map path. */
export function sunPath(start, end, lat, lon, step = 10) {
  const points = [];
  for (let t = start; t <= end; t += step * TIME.MINUTE) {
    const p = sunPosition(t, lat, lon);
    points.push({ t, azimuth: p.azimuth, altitude: p.altitude });
  }
  return points;
}

// MARK: - Moon

const SYNODIC_DAYS = 29.530588;
const PHASE_WINDOW = 1 / SYNODIC_DAYS; // a named instant phase lasts about a day either side

/** 'new' | 'waxingCrescent' | 'firstQuarter' | 'waxingGibbous' | 'full' | 'waningGibbous' | 'lastQuarter' | 'waningCrescent' */
export function phaseName(phase) {
  const p = ((phase % 1) + 1) % 1;
  if (p < PHASE_WINDOW || p > 1 - PHASE_WINDOW) return 'new';
  if (Math.abs(p - 0.25) < PHASE_WINDOW) return 'firstQuarter';
  if (Math.abs(p - 0.5) < PHASE_WINDOW) return 'full';
  if (Math.abs(p - 0.75) < PHASE_WINDOW) return 'lastQuarter';
  if (p < 0.25) return 'waxingCrescent';
  if (p < 0.5) return 'waxingGibbous';
  if (p < 0.75) return 'waningGibbous';
  return 'waningCrescent';
}

/** Moon at an instant: position, illuminated fraction and phase (0 new → 0.5 full → 1). */
export function moonAt(ms, lat, lon) {
  const position = SunCalc.getMoonPosition(new Date(ms), lat, lon);
  const light = SunCalc.getMoonIllumination(new Date(ms));
  return {
    azimuth: position.azimuth,
    altitude: position.altitude,
    fraction: light.fraction,
    phase: light.phase,
    waxing: light.waxing,
    name: phaseName(light.phase),
  };
}

/** Moonrise and moonset on a date at the place (null when the moon does not rise or set that day). */
export function moonDay(key, zone, lat, lon) {
  const { start, end, length } = dayBounds(key, zone);
  const rises = [];
  const sets = [];
  let alwaysUp = false;
  for (const k of [addDays(key, -1), key, addDays(key, 1)]) {
    const bounds = k === key ? { start, length } : dayBounds(k, zone);
    const noon = bounds.start + bounds.length / 2;
    const times = SunCalc.getMoonTimes(new Date(noon), lat, lon, offsetMinutes(noon, zone));
    if (times.rise && +times.rise >= start && +times.rise < end) rises.push(+times.rise);
    if (times.set && +times.set >= start && +times.set < end) sets.push(+times.set);
    if (k === key) alwaysUp = Boolean(times.alwaysUp);
  }
  const rise = rises.sort((a, b) => a - b)[0] ?? null;
  const set = sets.sort((a, b) => a - b)[0] ?? null;
  const always = rise === null && set === null ? (alwaysUp ? 'up' : 'down') : null;
  return { rise, set, always };
}

function phaseAtMs(ms) {
  return SunCalc.getMoonIllumination(new Date(ms)).phase;
}

/**
 * The next instant after `from` when the phase reaches `target` (0 = new, 0.5 = full),
 * to within a minute.
 */
export function nextMoonPhase(from, target) {
  const step = 6 * TIME.HOUR;
  // Distance still to go, in phase, wrapped to [0, 1): crosses from small to ~1 at the target.
  const togo = (ms) => (((target - phaseAtMs(ms)) % 1) + 1) % 1;
  let a = from;
  let previous = togo(a);
  for (let i = 0; i < 4 * 32; i += 1) {
    const b = a + step;
    const current = togo(b);
    if (current > previous + 0.5) {
      // Crossed: bisect in [a, b].
      let lo = a;
      let hi = b;
      while (hi - lo > TIME.MINUTE) {
        const mid = (lo + hi) / 2;
        if (togo(mid) > 0.5) hi = mid;
        else lo = mid;
      }
      return Math.round((lo + hi) / 2);
    }
    a = b;
    previous = current;
  }
  return null;
}

// MARK: - Directions and guidance

/** 0–15 for N, NNE, NE … NNW. */
export function compassIndex(azimuth) {
  return Math.round((((azimuth % 360) + 360) % 360) / 22.5) % 16;
}

/**
 * Which tip fits a moment: rule-based, from the band, the sun's height, the time to
 * sunrise or sunset, and the moon.
 * @returns {'horizon'|'golden'|'blue'|'day'|'midday'|'moon'|'night'}
 */
export function guidanceFor({ band, trueAltitude }, { ms, events }, moon) {
  const near = (t) => t !== null && t !== undefined && Math.abs(ms - t) <= 20 * TIME.MINUTE;
  if (near(events.sunrise) || near(events.sunset)) return 'horizon';
  if (band === 'golden') return 'golden';
  if (band === 'blue') return 'blue';
  if (band === 'day') return trueAltitude >= 50 ? 'midday' : 'day';
  if (moon && moon.altitude > 0 && moon.fraction >= 0.25) return 'moon';
  return 'night';
}
