import { createI18n, h, header, host, openSheet, render, toast } from './kit/kit.js';
import { openStore } from './kit/store.js';
import { STRINGS } from './strings.js';
import {
  BANDS,
  PRESETS,
  compassIndex,
  goldenWindows,
  guidanceFor,
  moonAt,
  moonDay,
  nextGoldenHour,
  nextMoonPhase,
  phaseAt,
  sunDay,
  sunPath,
} from './astro.js';
import { arcFill, arcPath, arcScales, moonLitPath, timelineBars } from './geometry.js';
import { formatCoordinates, loadPlaces, parseCoordinates, placeInZone, searchPlaces, zoneForPoint } from './places.js';
import { LocationError, STORE_KEYS, isFavorite, loadState, normalizeLocation, saveState, toggleFavorite } from './state.js';
import { cancelReminder, listReminders, needsHeadingPermission, readLocation, relativeBearing, requestHeadingPermission, scheduleReminder, startHeading, supports } from './device.js';
import { DEFAULT_REMINDER_LEAD, icsFilename, icsForWindow, parseReminderId, reminderId, reminderLeads, reminderWindow } from './reminders.js';
import { addDays, dateKeyIn, formatOffset, instantAt, isValidZone, minutesOfDay, offsetMinutes, parseDateKey, TIME } from './tz.js';

const t = createI18n(STRINGS);
document.documentElement.lang = t.locale;
document.title = t('title');
const locale = host.locale;
const korean = t.locale === 'ko';

const SVG = 'http://www.w3.org/2000/svg';
function s(tag, attrs = {}, ...children) {
  const node = document.createElementNS(SVG, tag);
  for (const [name, value] of Object.entries(attrs)) if (value !== null && value !== undefined && value !== false) node.setAttribute(name, String(value));
  for (const child of children) if (child) node.append(typeof child === 'string' ? document.createTextNode(child) : child);
  return node;
}

// MARK: - State

const store = await openStore({ schema: 1, keys: STORE_KEYS });
const saved = await loadState(store);
const state = {
  location: saved.location,
  favorites: saved.favorites,
  settings: saved.settings,
  dateKey: '',
  /** ms after the start of the selected day; follows the clock while `follow` is on. */
  offset: 0,
  follow: true,
};

let placesPromise;
function getPlaces() {
  placesPromise ??= fetch(new URL('data/places.json', document.baseURI))
    .then((response) => (response.ok ? response.json() : null))
    .then(loadPlaces)
    .catch(() => []);
  return placesPromise;
}

/** The Runtime 5 bridge (null in a browser). */
const native = typeof window !== 'undefined' ? window.SnapnoteMiniApp : null;
/** Native reminders when the host offers them, a calendar file in a browser, nothing in an old host. */
const reminderMode = supports(native, 'notifications.schedule') ? 'native' : native ? 'none' : 'calendar';
let pendingReminders = new Set();

function placeName(place) {
  return korean && place.nameKo ? place.nameKo : place.name;
}

function locationFromPlace(place, source = 'search') {
  return normalizeLocation({ name: placeName(place), region: place.region, country: place.country, lat: place.lat, lon: place.lon, zone: place.zone, source });
}

async function defaultLocation() {
  const places = await getPlaces();
  let deviceZone = '';
  try {
    deviceZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  } catch {
    deviceZone = '';
  }
  const inZone = deviceZone ? placeInZone(places, deviceZone) : null;
  if (inZone) return locationFromPlace(inZone, 'default');
  const fallback = searchPlaces(places, host.region === 'KR' ? 'Seoul' : 'New York', 1)[0];
  if (fallback) return locationFromPlace(fallback, 'default');
  return normalizeLocation({ name: 'New York', region: 'New York', country: 'US', lat: 40.7128, lon: -74.006, zone: 'America/New_York', source: 'default' });
}

if (!state.location) state.location = await defaultLocation();

// MARK: - Formatting

const formatters = new Map();
function formatter(options) {
  const key = JSON.stringify(options);
  let value = formatters.get(key);
  if (!value) {
    value = new Intl.DateTimeFormat(locale, options);
    formatters.set(key, value);
  }
  return value;
}
const zone = () => state.location.zone;
const timeOptions = () => ({ hour: 'numeric', minute: '2-digit', timeZone: zone() });

function fmtTime(ms) {
  return ms === null || ms === undefined ? t('none') : formatter(timeOptions()).format(ms);
}

function fmtRange(a, b) {
  const f = formatter(timeOptions());
  try {
    if (typeof f.formatRange === 'function') return f.formatRange(a, b);
  } catch {
    // fall through
  }
  return `${f.format(a)} – ${f.format(b)}`;
}

function dateFromKey(key) {
  const d = parseDateKey(key);
  return Date.UTC(d.year, d.month - 1, d.day, 12);
}

function fmtDate(key, options = { weekday: 'short', month: 'short', day: 'numeric' }) {
  return formatter({ ...options, timeZone: 'UTC' }).format(dateFromKey(key));
}

function fmtDuration(ms) {
  const minutes = Math.max(0, Math.round(ms / TIME.MINUTE));
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (hours === 0) return t('durationMinutes', { m: rest });
  if (rest === 0) return t('durationHours', { h: hours });
  return t('durationHoursMinutes', { h: hours, m: rest });
}

function zoneAbbreviation(ms) {
  try {
    const part = formatter({ timeZone: zone(), timeZoneName: 'short' })
      .formatToParts(ms)
      .find((p) => p.type === 'timeZoneName');
    return part ? part.value : '';
  } catch {
    return '';
  }
}

const compass = t('compass').split(',');
function fmtDirection(azimuth) {
  return t('direction', { deg: Math.round(azimuth), point: compass[compassIndex(azimuth)] });
}

function fmtAltitude(altitude) {
  return altitude < 0 ? t('belowHorizon') : t('altitude', { deg: Math.round(altitude) });
}

function countryName(code) {
  if (!/^[A-Z]{2}$/.test(code || '')) return code || '';
  try {
    return new Intl.DisplayNames([locale], { type: 'region' }).of(code) || code;
  } catch {
    return code;
  }
}

function relativeDay(key) {
  const today = dateKeyIn(Date.now(), zone());
  if (key === today) return t('today');
  if (key === addDays(today, 1)) return t('tomorrow');
  if (key === addDays(today, -1)) return t('yesterday');
  return fmtDate(key);
}

// MARK: - Derived data

let cache = { key: '' };
function derived() {
  const { location, dateKey, settings } = state;
  const key = `${location.lat},${location.lon},${location.zone},${dateKey},${settings.preset}`;
  if (cache.key !== key) {
    const thresholds = PRESETS[settings.preset];
    const day = sunDay(dateKey, location.zone, location.lat, location.lon, thresholds);
    const yesterday = sunDay(addDays(dateKey, -1), location.zone, location.lat, location.lon, thresholds);
    cache = {
      key,
      thresholds,
      day,
      yesterday,
      path: sunPath(day.start, day.end, location.lat, location.lon, 10),
      moonDay: moonDay(dateKey, location.zone, location.lat, location.lon),
      week: null,
      golden: null,
    };
  }
  return cache;
}

function weekFor() {
  const c = derived();
  if (!c.week) {
    const { location, dateKey } = state;
    c.week = Array.from({ length: 7 }, (_, i) => {
      const key = addDays(dateKey, i);
      return i === 0 ? c.day : sunDay(key, location.zone, location.lat, location.lon, c.thresholds);
    });
  }
  return c.week;
}

let goldenCache = { key: '', value: null };
function nextGolden(now) {
  const { location, settings } = state;
  const key = `${location.lat},${location.lon},${location.zone},${settings.preset}`;
  const value = goldenCache.value;
  if (goldenCache.key === key && goldenCache.computed && (value === null ? now - goldenCache.computed < TIME.HOUR : now < value.end) && !(value && !value.active && now >= value.start)) return value;
  const today = dateKeyIn(now, location.zone);
  goldenCache = { key, computed: now, value: nextGoldenHour(now, today, location.zone, location.lat, location.lon, PRESETS[settings.preset]) };
  return goldenCache.value;
}

function selectedInstant() {
  const { day } = derived();
  return Math.min(day.end - TIME.MINUTE, day.start + state.offset);
}

function syncToNow() {
  const now = Date.now();
  state.dateKey = dateKeyIn(now, zone());
  cache.key = '';
  const { day } = derived();
  state.offset = now - day.start;
}

function goToDate(key) {
  const previous = selectedInstant();
  const wall = minutesOfDay(previous, zone());
  state.follow = false;
  state.dateKey = key;
  const { day } = derived();
  state.offset = instantAt(key, wall, zone()) - day.start;
  draw();
}

// MARK: - Elements that persist across draws

const root = document.getElementById('app');
root.classList.add('gh');

const heroTop = h('div', { class: 'gh-hero-top' });
const arcBox = h('div', { class: 'gh-arc-box' });
const slider = h('input', { type: 'range', class: 'gh-slider', min: '0', max: '1439', step: '1', 'aria-label': t('timeSlider') });
const sliderTime = h('strong', { class: 'gh-scrub-time' });
const sliderPhase = h('span', { class: 'gh-scrub-phase' });
const nowButton = h('button', { type: 'button', class: 'gh-now', onclick: () => {
  state.follow = true;
  syncToNow();
  draw();
} }, t('now'));
const hero = h(
  'section',
  { class: 'gh-hero', 'aria-label': t('heroLabel') },
  heroTop,
  arcBox,
  h('div', { class: 'gh-scrub' }, h('div', { class: 'gh-scrub-head' }, h('div', null, sliderTime, sliderPhase), nowButton), slider),
);
slider.addEventListener('input', () => {
  state.follow = false;
  state.offset = Number(slider.value) * TIME.MINUTE;
  draw();
});

const dateNav = h('nav', { class: 'gh-date', 'aria-label': t('dateNav') });
const timelineSection = h('section', { class: 'gh-section gh-timeline-section', 'aria-labelledby': 'gh-timeline-title' });
const sunSection = h('section', { class: 'gh-section', 'aria-labelledby': 'gh-sun-title' });
const mapBox = h('div', { class: 'gh-map', role: 'application', 'aria-label': t('mapLabel') });
const mapReadout = h('p', { class: 'gh-map-readout' });
const mapSection = h(
  'section',
  { class: 'gh-section', 'aria-labelledby': 'gh-map-title' },
  h('h2', { id: 'gh-map-title' }, t('mapTitle')),
  mapReadout,
  mapBox,
  h(
    'ul',
    { class: 'gh-legend gh-map-legend' },
    h('li', { class: 'rise' }, t('legendSunrise')),
    h('li', { class: 'set' }, t('legendSunset')),
    h('li', { class: 'path' }, t('legendPath')),
    h('li', { class: 'moon' }, t('legendMoon')),
  ),
  h('p', { class: 'gh-hint' }, t('mapHint')),
);
const moonSection = h('section', { class: 'gh-section', 'aria-labelledby': 'gh-moon-title' });
const compassSection = h('section', { class: 'gh-section gh-compass-section', 'aria-labelledby': 'gh-compass-title', hidden: true });
const tipsSection = h('section', { class: 'gh-section', 'aria-labelledby': 'gh-tips-title' });
const weekSection = h('section', { class: 'gh-section gh-week-section', 'aria-labelledby': 'gh-week-title' });
const footer = h('footer', { class: 'gh-footer' });

render(root, header(t('title'), t('subtitle')), hero, dateNav, timelineSection, sunSection, mapSection, compassSection, moonSection, tipsSection, weekSection, footer);

// MARK: - Hero

function drawHeroTop(now) {
  const { location } = state;
  const favorite = isFavorite(state.favorites, location);
  const sub = [location.region, countryName(location.country)].filter(Boolean).join(', ');
  const offset = formatOffset(offsetMinutes(now, location.zone));
  const golden = nextGolden(now);
  let countdown;
  if (!golden) {
    countdown = [h('p', { class: 'gh-count-label' }, t('nextGolden')), h('p', { class: 'gh-count-big small' }, t('noGolden'))];
  } else if (golden.active) {
    countdown = [
      h('p', { class: 'gh-count-label' }, h('span', { class: 'gh-live' }), t('goldenNow')),
      h('p', { class: 'gh-count-big' }, t('endsIn', { d: fmtDuration(golden.end - now) })),
      h('p', { class: 'gh-count-detail' }, `${relativeDay(dateKeyIn(golden.start, location.zone))} · ${fmtRange(golden.start, golden.end)}`),
    ];
  } else {
    countdown = [
      h('p', { class: 'gh-count-label' }, t('nextGolden')),
      h('p', { class: 'gh-count-big' }, t('inDuration', { d: fmtDuration(golden.start - now) })),
      h('p', { class: 'gh-count-detail' }, `${relativeDay(dateKeyIn(golden.start, location.zone))} · ${fmtRange(golden.start, golden.end)}`),
    ];
  }
  render(
    heroTop,
    h(
      'div',
      { class: 'gh-place-row' },
      h(
        'button',
        { type: 'button', class: 'gh-place', onclick: openLocationSheet, 'aria-label': t('changeLocation') },
        h('span', { class: 'gh-place-name' }, location.name || formatCoordinates(location.lat, location.lon, 2)),
        h('span', { class: 'gh-place-sub' }, [sub, `${zoneAbbreviation(now)} (UTC${offset})`].filter(Boolean).join(' · ')),
      ),
      h(
        'button',
        {
          type: 'button',
          class: 'gh-star',
          'aria-pressed': favorite ? 'true' : 'false',
          'aria-label': favorite ? t('unsave') : t('save'),
          onclick: async () => {
            const adding = !favorite;
            state.favorites = toggleFavorite(state.favorites, location);
            await saveState(store, 'favorites', state.favorites);
            toast(adding ? t('saved') : t('removed'));
            draw();
          },
        },
        favorite ? '★' : '☆',
      ),
    ),
    h('div', { class: 'gh-countdown', 'aria-live': 'polite' }, countdown),
  );
}

let arc;
function buildArc() {
  const bands = s('g');
  const fill = s('path', { class: 'gh-arc-fill' });
  const curve = s('path', { class: 'gh-arc-curve', pathLength: '1' });
  const horizon = s('line', { class: 'gh-arc-horizon', x1: 0 });
  const nowLine = s('line', { class: 'gh-arc-now' });
  const sun = s('g', { class: 'gh-arc-sun' }, s('circle', { r: 13, class: 'glow' }), s('circle', { r: 7, class: 'core' }));
  const svg = s('svg', { class: 'gh-arc', role: 'img' }, bands, fill, horizon, curve, nowLine, sun);
  arcBox.append(svg);
  arc = { svg, width: 0, height: 0, bands, fill, curve, horizon, nowLine, sun, key: '' };
}

function drawArc(selected, now) {
  if (!arc) buildArc();
  const { day, path, thresholds } = derived();
  // Drawn in real pixels (no stretching), so the sun stays round at any width.
  const width = Math.round(arcBox.clientWidth) || 360;
  const height = Math.round(arcBox.clientHeight) || 150;
  if (width !== arc.width || height !== arc.height) {
    arc.width = width;
    arc.height = height;
    arc.svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
    arc.horizon.setAttribute('x2', width);
    arc.key = '';
  }
  const scales = arcScales({ start: day.start, end: day.end, width: arc.width, height: arc.height, maxAltitude: Math.max(...path.map((p) => p.altitude)) });
  if (arc.key !== cache.key) {
    arc.key = cache.key;
    arc.bands.replaceChildren(
      s('rect', { class: 'gh-band-golden', x: 0, width: arc.width, y: scales.y(thresholds.goldenUpper), height: Math.max(1, scales.y(thresholds.goldenLower) - scales.y(thresholds.goldenUpper)) }),
      s('rect', { class: 'gh-band-blue', x: 0, width: arc.width, y: scales.y(thresholds.goldenLower), height: Math.max(1, scales.y(thresholds.blueLower) - scales.y(thresholds.goldenLower)) }),
    );
    arc.fill.setAttribute('d', arcFill(path, scales));
    arc.curve.setAttribute('d', arcPath(path, scales));
    arc.horizon.setAttribute('y1', scales.y(0));
    arc.horizon.setAttribute('y2', scales.y(0));
    if (arc.animatedKey !== cache.key) {
      // Replay the draw-in animation for a new day or place (not for a resize).
      arc.animatedKey = cache.key;
      arc.curve.classList.remove('drawn');
      void arc.curve.getBoundingClientRect();
      arc.curve.classList.add('drawn');
    }
  }
  const showNow = now >= day.start && now < day.end;
  arc.nowLine.style.display = showNow ? '' : 'none';
  if (showNow) {
    const x = scales.x(now);
    arc.nowLine.setAttribute('x1', x);
    arc.nowLine.setAttribute('x2', x);
    arc.nowLine.setAttribute('y1', 0);
    arc.nowLine.setAttribute('y2', arc.height);
  }
  const phase = phaseAt(selected, state.location.lat, state.location.lon, thresholds);
  arc.sun.style.transform = `translate(${scales.x(selected)}px, ${scales.y(phase.altitude)}px)`;
  arc.sun.classList.toggle('below', phase.altitude < -0.833);
  arc.svg.setAttribute('aria-label', t('arcLabel', { time: fmtTime(selected), altitude: fmtAltitude(phase.altitude), direction: fmtDirection(phase.azimuth) }));
  return phase;
}

function bandLabel(band, rising) {
  if (band === 'golden' || band === 'blue') return t(`band_${band}`);
  return t(`band_${band}`) + (band === 'day' || band === 'night' ? '' : ` · ${rising ? t('morning') : t('evening')}`);
}

function drawScrub(selected, phase) {
  const { day } = derived();
  const max = Math.round(day.length / TIME.MINUTE) - 1;
  slider.max = String(max);
  slider.value = String(Math.round((selected - day.start) / TIME.MINUTE));
  sliderTime.textContent = fmtTime(selected);
  sliderPhase.textContent = `${bandLabel(phase.band, phase.rising)} · ${t('sunShort', { altitude: fmtAltitude(phase.altitude), direction: fmtDirection(phase.azimuth) })}`;
  slider.setAttribute('aria-valuetext', `${fmtTime(selected)}, ${bandLabel(phase.band, phase.rising)}`);
  // The slider track shows the day's bands.
  const stops = timelineBars(day.segments, day.start, day.end)
    .map((bar) => `var(--band-${bar.band}) ${bar.left.toFixed(2)}% ${(bar.left + bar.width).toFixed(2)}%`)
    .join(', ');
  slider.style.setProperty('--track', `linear-gradient(90deg, ${stops})`);
  nowButton.hidden = state.follow;
  hero.dataset.band = phase.band;
}

// MARK: - Date

/** "Today · Tue, Dec 8", "Fri, Jan 15, 2027": the year only when it is not this year. */
function dateLabel(key, today) {
  const options = { weekday: 'short', month: 'short', day: 'numeric' };
  if (key.slice(0, 4) !== today.slice(0, 4)) options.year = 'numeric';
  const date = fmtDate(key, options);
  const relative = relativeDay(key);
  return relative === fmtDate(key) ? date : `${relative} · ${date}`;
}

function drawDateNav() {
  const today = dateKeyIn(Date.now(), zone());
  const input = h('input', {
    type: 'date',
    class: 'gh-date-input',
    value: state.dateKey,
    'aria-label': t('pickDate'),
    onchange: (event) => {
      if (parseDateKey(event.target.value)) goToDate(event.target.value);
    },
  });
  render(
    dateNav,
    h('button', { type: 'button', class: 'gh-step', 'aria-label': t('previousDay'), onclick: () => goToDate(addDays(state.dateKey, -1)) }, '‹'),
    h('label', { class: 'gh-date-label' }, h('span', { class: 'gh-date-text' }, dateLabel(state.dateKey, today)), input),
    h('button', { type: 'button', class: 'gh-step', 'aria-label': t('nextDay'), onclick: () => goToDate(addDays(state.dateKey, 1)) }, '›'),
    state.dateKey !== today
      ? h('button', { type: 'button', class: 'gh-today', onclick: () => {
          state.follow = true;
          syncToNow();
          draw();
        } }, t('today'))
      : null,
  );
}

// MARK: - Timeline

function drawTimeline(selected, now) {
  const { day } = derived();
  const bars = timelineBars(day.segments, day.start, day.end);
  const pct = (ms) => `${(((ms - day.start) / day.length) * 100).toFixed(2)}%`;
  const ticks = [0, 6, 12, 18].map((hour) => {
    const at = instantAt(state.dateKey, hour * 60, zone());
    return h('span', { class: 'gh-tick', style: `left:${pct(at)}` }, formatter({ hour: 'numeric', timeZone: zone() }).format(at));
  });
  const summary = bars.map((bar) => `${t(`band_${bar.band}`)} ${fmtRange(bar.start, bar.end)}`).join('; ');
  const used = BANDS.filter((band) => bars.some((bar) => bar.band === band));
  render(
    timelineSection,
    h('h2', { id: 'gh-timeline-title' }, t('timelineTitle')),
    h(
      'div',
      { class: 'gh-timeline', role: 'img', 'aria-label': summary },
      bars.map((bar) => h('span', { class: `gh-seg band-${bar.band}`, style: `left:${bar.left.toFixed(3)}%;width:${bar.width.toFixed(3)}%` })),
      now >= day.start && now < day.end ? h('span', { class: 'gh-marker now', style: `left:${pct(now)}`, title: t('now') }) : null,
      h('span', { class: 'gh-marker selected', style: `left:${pct(selected)}` }),
    ),
    h('div', { class: 'gh-ticks', 'aria-hidden': 'true' }, ticks),
    h('ul', { class: 'gh-legend' }, used.map((band) => h('li', { class: `band-${band}` }, t(`band_${band}`)))),
  );
}

// MARK: - Sun

function lightWindows(day) {
  const noon = day.solarNoon ?? day.start + day.length / 2;
  return day.segments
    .filter((segment) => segment.band === 'golden' || segment.band === 'blue')
    .map((segment) => ({ ...segment, morning: (segment.start + segment.end) / 2 < noon }));
}

function drawSun() {
  const { day, yesterday } = derived();
  const e = day.events;
  const tile = (kind, time, azimuth) =>
    h(
      'div',
      { class: `gh-tile ${kind}` },
      h('p', { class: 'gh-tile-label' }, t(kind)),
      h('p', { class: 'gh-tile-time' }, time === null ? t(kind === 'sunrise' ? 'noSunrise' : 'noSunset') : fmtTime(time)),
      time === null
        ? h('p', { class: 'gh-tile-detail' }, day.polar === 'day' ? t('polarDay') : day.polar === 'night' ? t('polarNight') : t('notThisDay'))
        : h(
            'p',
            { class: 'gh-tile-detail' },
            h('span', { class: 'gh-arrow', style: `transform:rotate(${Math.round(azimuth)}deg)`, 'aria-hidden': 'true' }, '↑'),
            fmtDirection(azimuth),
          ),
    );
  const change = Math.round((day.daylight - yesterday.daylight) / TIME.MINUTE);
  const changeText = change === 0 ? t('sameAsYesterday') : change > 0 ? t('longerThanYesterday', { d: fmtDuration(change * TIME.MINUTE) }) : t('shorterThanYesterday', { d: fmtDuration(-change * TIME.MINUTE) });
  const windows = lightWindows(day);
  const windowRow = (w) => {
    const id = reminderId(state.dateKey, w.band, w.morning);
    const set = pendingReminders.has(id);
    const target = { dateKey: state.dateKey, band: w.band, morning: w.morning, start: w.start };
    // A window that has started, or starts inside the shortest lead, offers no bell.
    const canRemind = reminderMode !== 'none' && reminderLeads(target, Date.now()).some((option) => option.available);
    return h(
      'li',
      { class: `band-${w.band}${canRemind || set ? '' : ' no-bell'}` },
      h('span', { class: 'gh-window-name' }, `${t(`band_${w.band}`)} · ${w.morning ? t('morning') : t('evening')}`),
      h('span', { class: 'gh-window-time' }, fmtRange(w.start, w.end)),
      h('span', { class: 'gh-window-length' }, fmtDuration(w.end - w.start)),
      canRemind || set
        ? h(
            'button',
            {
              type: 'button',
              class: 'gh-bell',
              'aria-pressed': set ? 'true' : 'false',
              'aria-label': set ? t('reminderCancel') : t('reminderAdd'),
              onclick: () => (set ? cancelWindowReminder(id) : openReminderSheet(w)),
            },
            bellIcon(),
          )
        : null,
    );
  };
  const twilight = [
    ['astronomicalDawn', e.astronomicalDawn],
    ['nauticalDawn', e.nauticalDawn],
    ['civilDawn', e.civilDawn],
    ['civilDusk', e.civilDusk],
    ['nauticalDusk', e.nauticalDusk],
    ['astronomicalDusk', e.astronomicalDusk],
  ];
  render(
    sunSection,
    h('h2', { id: 'gh-sun-title' }, t('sunTitle')),
    h('div', { class: 'gh-tiles' }, tile('sunrise', e.sunrise, day.sunriseAzimuth), tile('sunset', e.sunset, day.sunsetAzimuth)),
    h(
      'dl',
      { class: 'gh-facts' },
      h('div', null, h('dt', null, t('solarNoon')), h('dd', null, e.solarNoon === null ? t('none') : fmtTime(e.solarNoon), h('small', null, t('maxAltitude', { deg: Math.round(day.noonAltitude) })))),
      h('div', null, h('dt', null, t('daylight')), h('dd', null, fmtDuration(day.daylight), h('small', null, changeText))),
    ),
    h(
      'ul',
      { class: 'gh-windows' },
      windows.length
        ? windows.map(windowRow)
        : h('li', { class: 'empty' }, t('noWindows')),
    ),
    h(
      'details',
      { class: 'gh-twilight' },
      h('summary', null, t('twilightTitle')),
      h('dl', null, twilight.map(([key, value]) => h('div', null, h('dt', null, t(key)), h('dd', null, value === null ? t('doesNotOccur') : fmtTime(value))))),
      h('p', { class: 'gh-hint' }, t('definitionNote', { preset: t(`preset_${state.settings.preset}`) })),
    ),
  );
}

// MARK: - Map

let sunMap = null;
let mapState = 'idle';
function ensureMap() {
  if (mapState !== 'idle') return;
  mapState = 'loading';
  mapBox.append(h('p', { class: 'gh-map-status' }, t('mapLoading')));
  import('./map.js')
    .then(({ createSunMap }) =>
      createSunMap(mapBox, {
        labels: { zoomIn: t('zoomIn'), zoomOut: t('zoomOut'), compass: [compass[0], compass[4], compass[8], compass[12]] },
        onPick: (lat, lon) => pickOnMap(lat, lon),
      }),
    )
    .then((created) => {
      sunMap = created;
      mapState = 'ready';
      mapBox.querySelector('.gh-map-status')?.remove();
      sunMap.setLocation(state.location);
      updateMap(selectedInstant());
    })
    .catch(() => {
      mapState = 'failed';
      render(mapBox, h('p', { class: 'gh-map-status' }, t('mapFailed')));
    });
}

function updateMap(selected) {
  const { day, path } = derived();
  const sun = phaseAt(selected, state.location.lat, state.location.lon);
  const moon = moonAt(selected, state.location.lat, state.location.lon);
  mapReadout.textContent = t('mapReadout', {
    time: fmtTime(selected),
    sun: sun.altitude > -0.833 ? `${fmtDirection(sun.azimuth)}, ${fmtAltitude(sun.altitude)}` : t('sunDown', { direction: fmtDirection(sun.azimuth) }),
  });
  if (!sunMap) return;
  sunMap.setView({ sunriseAzimuth: day.sunriseAzimuth, sunsetAzimuth: day.sunsetAzimuth, path, sun, moon });
}

async function pickOnMap(lat, lon) {
  const places = await getPlaces();
  const { zone: pickedZone, near, km, source } = zoneForPoint(places, lat, lon);
  const name = near && km < 25 ? t('nearPlace', { place: placeName(near) }) : formatCoordinates(lat, lon, 2);
  const location = normalizeLocation({ name, country: near && km < 200 ? near.country : '', lat, lon, zone: pickedZone, source: 'map' });
  if (!location) return;
  await setLocation(location, { recenter: false });
  toast(source === 'longitude' ? t('zoneGuess', { zone: pickedZone }) : t('pinned'));
}

// MARK: - Moon

function drawMoon(selected) {
  const { moonDay: md } = derived();
  const moon = moonAt(selected, state.location.lat, state.location.lon);
  const southern = state.location.lat < 0;
  const r = 34;
  const lit = moonLitPath(moon.phase, r, 40, 40, southern);
  const nextFull = nextMoonPhase(selected, 0.5);
  const nextNew = nextMoonPhase(selected, 0);
  const dateOf = (ms) => (ms === null ? t('none') : `${fmtDate(dateKeyIn(ms, zone()), { month: 'short', day: 'numeric' })}, ${fmtTime(ms)}`);
  const riseSet = (value, always) => (value !== null ? fmtTime(value) : always === 'up' ? t('moonAlwaysUp') : always === 'down' ? t('moonAlwaysDown') : t('notThisDay'));
  render(
    moonSection,
    h('h2', { id: 'gh-moon-title' }, t('moonTitle')),
    h(
      'div',
      { class: 'gh-moon' },
      h(
        'div',
        { class: 'gh-moon-art' },
        s(
          'svg',
          { viewBox: '0 0 80 80', role: 'img', 'aria-label': t(`moon_${moon.name}`) },
          s('defs', {}, s('radialGradient', { id: 'gh-moon-shade', cx: '40%', cy: '35%', r: '75%' }, s('stop', { offset: '0%', class: 'lit-a' }), s('stop', { offset: '100%', class: 'lit-b' }))),
          s('circle', { cx: 40, cy: 40, r, class: 'gh-moon-dark' }),
          lit ? s('path', { d: lit, class: 'gh-moon-lit', fill: 'url(#gh-moon-shade)' }) : null,
          s('circle', { cx: 40, cy: 40, r, class: 'gh-moon-rim' }),
        ),
      ),
      h(
        'div',
        { class: 'gh-moon-main' },
        h('p', { class: 'gh-moon-name' }, t(`moon_${moon.name}`)),
        h('p', { class: 'gh-moon-lit-pct' }, t('illumination', { pct: Math.round(moon.fraction * 100) })),
        h('p', { class: 'gh-moon-pos' }, moon.altitude >= 0 ? `${fmtDirection(moon.azimuth)} · ${fmtAltitude(moon.altitude)}` : t('moonDown', { direction: fmtDirection(moon.azimuth) })),
      ),
    ),
    h(
      'dl',
      { class: 'gh-facts four' },
      h('div', null, h('dt', null, t('moonrise')), h('dd', null, riseSet(md.rise, md.always))),
      h('div', null, h('dt', null, t('moonset')), h('dd', null, riseSet(md.set, md.always))),
      h('div', null, h('dt', null, t('nextFull')), h('dd', null, dateOf(nextFull))),
      h('div', null, h('dt', null, t('nextNew')), h('dd', null, dateOf(nextNew))),
    ),
  );
  return moon;
}

// MARK: - Tips

const TIP_KEYS = ['golden', 'blue', 'horizon', 'day', 'midday', 'moon', 'night'];

function drawTips(selected, phase, moon) {
  const { day } = derived();
  const key = guidanceFor(phase, { ms: selected, events: day.events }, moon);
  const tip = (id, open) =>
    h('div', { class: `gh-tip tip-${id}${open ? ' current' : ''}` }, h('h3', null, t(`tip_${id}_title`)), h('p', null, t(`tip_${id}`)));
  render(
    tipsSection,
    h('h2', { id: 'gh-tips-title' }, t('tipsTitle', { time: fmtTime(selected) })),
    tip(key, true),
    h('details', { class: 'gh-more-tips' }, h('summary', null, t('allTips')), TIP_KEYS.filter((id) => id !== key).map((id) => tip(id, false))),
  );
}

// MARK: - Week

let weekKey = '';
function drawWeek() {
  if (weekKey === cache.key) return;
  weekKey = cache.key;
  const week = weekFor();
  render(
    weekSection,
    h('h2', { id: 'gh-week-title' }, t('weekTitle')),
    h(
      'ol',
      { class: 'gh-week' },
      week.map((day) => {
        const windows = goldenWindows(day);
        const morning = windows.filter((w) => w.morning);
        const evening = windows.filter((w) => !w.morning);
        const cell = (list) => (list.length ? list.map((w) => fmtRange(w.start, w.end)).join(', ') : t('none'));
        return h(
          'li',
          { class: day.key === state.dateKey ? 'selected' : '' },
          h(
            'button',
            { type: 'button', class: 'gh-week-day', onclick: () => goToDate(day.key) },
            h('span', { class: 'gh-week-date' }, h('strong', null, fmtDate(day.key, { weekday: 'short' })), ' ', fmtDate(day.key, { month: 'short', day: 'numeric' })),
            h('span', { class: 'gh-week-sun' }, `↑ ${day.events.sunrise === null ? t('none') : fmtTime(day.events.sunrise)}   ↓ ${day.events.sunset === null ? t('none') : fmtTime(day.events.sunset)}`),
            h('span', { class: 'gh-week-golden am' }, h('em', null, t('am')), cell(morning)),
            h('span', { class: 'gh-week-golden pm' }, h('em', null, t('pm')), cell(evening)),
          ),
        );
      }),
    ),
  );
}

// MARK: - Footer and settings

function drawFooter() {
  render(
    footer,
    h('p', { class: 'gh-disclaimer' }, t('disclaimer')),
    h('button', { type: 'button', class: 'mk-button secondary gh-settings', onclick: openSettings }, t('definitionButton', { preset: t(`preset_${state.settings.preset}`) })),
    h('p', { class: 'gh-credits' }, t('credits')),
  );
}

async function openSettings() {
  let choice = state.settings.preset;
  const body = h(
    'div',
    { class: 'gh-presets', role: 'radiogroup', 'aria-label': t('definitionTitle') },
    Object.keys(PRESETS).map((id) =>
      h(
        'label',
        { class: 'gh-preset' },
        h('input', { type: 'radio', name: 'preset', value: id, checked: id === choice, onchange: () => (choice = id) }),
        h('span', null, h('strong', null, t(`preset_${id}`)), h('small', null, t(`preset_${id}_detail`))),
      ),
    ),
    h('p', { class: 'gh-hint' }, t('definitionHelp')),
  );
  const result = await openSheet({ title: t('definitionTitle'), cancel: t('cancel'), confirm: t('done'), body, onConfirm: () => choice });
  if (!result || result === state.settings.preset) return;
  state.settings = { ...state.settings, preset: result };
  await saveState(store, 'settings', state.settings);
  cache.key = '';
  goldenCache.key = '';
  draw();
}

// MARK: - Location sheet

async function setLocation(location, { recenter = true } = {}) {
  const wall = minutesOfDay(selectedInstant(), zone());
  const following = state.follow;
  state.location = location;
  await saveState(store, 'location', location);
  goldenCache.key = '';
  cache.key = '';
  if (following) syncToNow();
  else {
    // Keep the same date and wall-clock time at the new place.
    const { day } = derived();
    state.offset = instantAt(state.dateKey, wall, zone()) - day.start;
  }
  sunMap?.setLocation(location, { recenter });
  draw();
}

function closeSheetOf(node) {
  node.closest('dialog')?.querySelector('.mk-sheet-header button')?.click();
}

function zoneOptions(current) {
  let zones = [];
  try {
    zones = Intl.supportedValuesOf('timeZone');
  } catch {
    zones = [];
  }
  if (!zones.includes(current)) zones = [current, ...zones];
  return zones;
}

function locationError(error) {
  const code = error instanceof LocationError ? error.code : 'unavailable';
  return t(`locate_${code}`);
}

async function openLocationSheet() {
  const status = h('p', { class: 'gh-status', role: 'status', 'aria-live': 'polite' });
  const results = h('ul', { class: 'mk-list gh-results' });
  const search = h('input', { type: 'search', class: 'mk-input', placeholder: t('searchPlaceholder'), 'aria-label': t('searchPlaceholder'), autocomplete: 'off', enterkeyhint: 'search' });
  const body = h('div', { class: 'gh-sheet' });

  const choose = async (location) => {
    if (!location) return;
    await setLocation(location);
    closeSheetOf(body);
  };

  const locateButton = h('button', {
    type: 'button',
    class: 'mk-button block gh-locate',
    onclick: async () => {
      locateButton.disabled = true;
      status.textContent = t('locating');
      try {
        const position = await readLocation(native, typeof navigator !== 'undefined' ? navigator.geolocation : undefined);
        const places = await getPlaces();
        const picked = zoneForPoint(places, position.lat, position.lon);
        const near = picked.near && picked.km < 30 ? placeName(picked.near) : '';
        await choose(normalizeLocation({ name: t('myLocation'), region: near ? t('nearPlace', { place: near }) : '', country: picked.near && picked.km < 200 ? picked.near.country : '', lat: position.lat, lon: position.lon, zone: picked.zone, source: 'gps' }));
      } catch (error) {
        status.textContent = locationError(error);
        locateButton.disabled = false;
      }
    },
  }, t('useMyLocation'));

  const row = (title, detail, onclick, extra) =>
    h('li', { class: 'mk-row gh-result' }, h('button', { type: 'button', class: 'gh-result-main', onclick }, h('span', { class: 'mk-row-title' }, title), detail ? h('span', { class: 'mk-row-detail' }, detail) : null), extra || null);

  const showResults = async () => {
    const query = search.value.trim();
    if (!query) {
      results.replaceChildren();
      return;
    }
    const items = [];
    const coords = parseCoordinates(query);
    if (coords) {
      items.push(
        row(t('goToCoordinates'), formatCoordinates(coords.lat, coords.lon), async () => {
          const places = await getPlaces();
          const picked = zoneForPoint(places, coords.lat, coords.lon);
          await choose(normalizeLocation({ name: formatCoordinates(coords.lat, coords.lon, 3), region: picked.near && picked.km < 30 ? t('nearPlace', { place: placeName(picked.near) }) : '', lat: coords.lat, lon: coords.lon, zone: picked.zone, source: 'manual' }));
        }),
      );
    }
    const places = await getPlaces();
    if (search.value.trim() !== query) return;
    for (const place of searchPlaces(places, query, 12)) {
      items.push(row(placeName(place), [place.region, countryName(place.country)].filter(Boolean).join(', '), () => choose(locationFromPlace(place))));
    }
    if (!items.length) items.push(h('li', { class: 'mk-row gh-empty' }, t('noResults')));
    results.replaceChildren(...items);
  };
  search.addEventListener('input', showResults);

  const favoritesList = h('ul', { class: 'mk-list gh-results' });
  const drawFavorites = () => {
    favoritesList.replaceChildren(
      ...(state.favorites.length
        ? state.favorites.map((fav) =>
            row(
              fav.name || formatCoordinates(fav.lat, fav.lon, 2),
              [fav.region, countryName(fav.country)].filter(Boolean).join(', ') || formatCoordinates(fav.lat, fav.lon, 2),
              () => choose(fav),
              h(
                'button',
                {
                  type: 'button',
                  class: 'gh-remove',
                  'aria-label': t('removeFavorite', { name: fav.name }),
                  onclick: async () => {
                    state.favorites = toggleFavorite(state.favorites, fav);
                    await saveState(store, 'favorites', state.favorites);
                    drawFavorites();
                    draw();
                  },
                },
                '×',
              ),
            ),
          )
        : [h('li', { class: 'mk-row gh-empty' }, t('noFavorites'))]),
    );
  };
  drawFavorites();

  const zoneSelect = h(
    'select',
    {
      class: 'mk-select',
      'aria-label': t('timeZone'),
      onchange: async (event) => {
        const value = event.target.value;
        if (!isValidZone(value)) return;
        await setLocation({ ...state.location, zone: value }, { recenter: false });
        status.textContent = t('zoneChanged', { zone: value });
      },
    },
    zoneOptions(state.location.zone).map((value) => h('option', { value, selected: value === state.location.zone }, value.replace(/_/g, ' '))),
  );

  body.append(
    locateButton,
    status,
    h('label', { class: 'mk-field' }, h('span', null, t('searchLabel')), search),
    results,
    h('h3', { class: 'gh-sheet-title' }, t('favoritesTitle')),
    favoritesList,
    h('label', { class: 'mk-field gh-zone-field' }, h('span', null, t('timeZoneFor', { name: state.location.name || formatCoordinates(state.location.lat, state.location.lon, 2) })), zoneSelect),
    h('p', { class: 'gh-hint' }, t('sheetHint')),
  );
  await openSheet({ title: t('locationTitle'), cancel: t('close'), body });
}

// MARK: - Reminders

/** The bell drawn on each golden or blue window. */
function bellIcon() {
  return s(
    'svg',
    { viewBox: '0 0 24 24', class: 'gh-bell-icon', 'aria-hidden': 'true' },
    s('path', { d: 'M12 3.5A5.5 5.5 0 0 0 6.5 9v3.6L4.8 16h14.4l-1.7-3.4V9A5.5 5.5 0 0 0 12 3.5Z' }),
    s('path', { d: 'M9.8 19a2.3 2.3 0 0 0 4.4 0' }),
  );
}

/** The host's own list is the truth; it survives a reload and a time change. */
async function loadPendingReminders() {
  if (reminderMode !== 'native') return;
  const result = await listReminders(native);
  if (result.status === 'ok') pendingReminders = new Set(result.items.map((item) => item.id));
}

async function cancelWindowReminder(id) {
  const result = await cancelReminder(native, id);
  if (result.status === 'ok') {
    pendingReminders.delete(id);
    toast(t('reminderRemoved'));
    draw();
  } else {
    toast(t('reminderFailed'));
  }
}

/** The browser fallback: a calendar file with an alert before the window. */
function downloadCalendar(window, lead) {
  const place = state.location.name || formatCoordinates(state.location.lat, state.location.lon, 2);
  const ics = icsForWindow({
    start: window.start,
    end: window.end,
    lead,
    title: t('calendarEventTitle', { band: t(`band_${window.band}`), place }),
    description: t('calendarDescription', { range: fmtRange(window.start, window.end) }),
    location: place,
    uid: `${reminderId(state.dateKey, window.band, window.morning)}@golden-hour.sobabear.com`,
    now: Date.now(),
  });
  const url = URL.createObjectURL(new Blob([ics], { type: 'text/calendar;charset=utf-8' }));
  const link = h('a', { href: url, download: icsFilename(state.dateKey, window.band, window.morning) });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  toast(t('calendarSaved'));
}

async function openReminderSheet(window) {
  const now = Date.now();
  const target = { dateKey: state.dateKey, band: window.band, morning: window.morning, start: window.start };
  const options = reminderLeads(target, now);
  const available = options.filter((option) => option.available);
  const calendar = reminderMode === 'calendar';
  let lead = available.some((option) => option.lead === DEFAULT_REMINDER_LEAD) ? DEFAULT_REMINDER_LEAD : (available[0]?.lead ?? DEFAULT_REMINDER_LEAD);
  const note = h('p', { class: 'gh-hint' });
  const showNote = () => {
    note.textContent = calendar ? t('calendarNote', { minutes: lead }) : t('reminderNote');
  };
  showNote();
  const bandName = t(`band_${window.band}`);
  const result = await openSheet({
    title: t('reminderSheetTitle', { band: bandName }),
    cancel: t('cancel'),
    confirm: available.length ? (calendar ? t('calendarAdd') : t('reminderAdd')) : undefined,
    body: h(
      'div',
      { class: 'gh-reminder-sheet' },
      h('p', { class: 'gh-reminder-window' }, `${bandName} · ${window.morning ? t('morning') : t('evening')}`, h('span', null, fmtRange(window.start, window.end))),
      h(
        'ul',
        { class: 'mk-list gh-leads' },
        options.map((option) =>
          h(
            'li',
            null,
            h(
              'label',
              { class: `gh-lead${option.available ? '' : ' off'}` },
              h('input', {
                type: 'radio',
                name: 'gh-lead',
                value: String(option.lead),
                checked: option.lead === lead && option.available,
                disabled: !option.available,
                onchange: () => {
                  lead = option.lead;
                  showNote();
                },
              }),
              h('span', null, h('strong', null, t('reminderLead', { minutes: option.lead })), h('small', null, option.available ? fmtTime(option.at) : t('reminderLeadTooSoon'))),
            ),
          ),
        ),
      ),
      note,
    ),
    onConfirm: () => (available.length ? { lead } : undefined),
  });
  if (!result) return;
  if (calendar) {
    downloadCalendar(window, result.lead);
    return;
  }
  const reminder = reminderWindow(target, result.lead, Date.now());
  if (!reminder) {
    toast(t('reminderTooSoon'));
    return;
  }
  const place = state.location.name || formatCoordinates(state.location.lat, state.location.lon, 2);
  const response = await scheduleReminder(native, reminder, {
    title: t('reminderTitle', { minutes: result.lead, band: bandName }),
    body: t('reminderBody', { place, range: fmtRange(window.start, window.end) }),
  });
  if (response.status === 'ok') {
    pendingReminders.add(reminder.id);
    toast(t('reminderSet', { time: fmtTime(reminder.at) }));
    draw();
  } else if (response.status === 'denied') {
    toast(t('reminderDenied'));
  } else {
    toast(t('reminderFailed'));
  }
}

/** A notification tap carries only the id: jump to that window. */
function openReminder(reminder) {
  goToDate(reminder.dateKey);
  const { day } = derived();
  const target = lightWindows(day).find((item) => item.band === reminder.band && item.morning === reminder.morning);
  if (target) {
    state.follow = false;
    state.offset = target.start - day.start;
    draw();
  }
  toast(t('reminderOpened'));
  loadPendingReminders().then(() => draw());
}

// MARK: - Compass

const COMPASS = { size: 196, center: 98, radius: 78 };
const compassPlaceEl = h('p', { class: 'gh-compass-place' });
const compassFacingEl = h('p', { class: 'gh-compass-facing' });
const compassSunEl = h('p', { class: 'gh-compass-sunline' });
const compassMagnetic = h('p', { class: 'gh-hint gh-compass-magnetic' });
const compassStatus = h('p', { class: 'gh-hint gh-compass-status' });
const compassButton = h('button', { type: 'button', class: 'mk-button secondary gh-compass-enable', onclick: enableCompassFromTap }, t('compassEnable'));
let compassArt = null;
let compassObserver = null;
const compassState = { heading: null, trueNorth: false, hasReading: false, control: null, timer: 0, disabled: false };

function buildCompassArt() {
  const { size, center, radius } = COMPASS;
  const ring = s('g', { class: 'gh-compass-ring' });
  const ticks = [];
  for (let deg = 0; deg < 360; deg += 5) {
    const major = deg % 90 === 0;
    const medium = deg % 30 === 0;
    const inner = radius - (major ? 13 : medium ? 8 : 4);
    const rad = (deg * Math.PI) / 180;
    ticks.push(
      s('line', {
        x1: center + inner * Math.sin(rad),
        y1: center - inner * Math.cos(rad),
        x2: center + radius * Math.sin(rad),
        y2: center - radius * Math.cos(rad),
        class: major ? 'major' : medium ? 'medium' : 'minor',
      }),
    );
  }
  const points = t('compassPoints').split(',');
  const letters = points.map((label, index) => {
    const rad = (index * 90 * Math.PI) / 180;
    return s('text', { x: center + 55 * Math.sin(rad), y: center - 55 * Math.cos(rad) + 4.5, class: index === 0 ? 'gh-compass-letter north' : 'gh-compass-letter' }, label);
  });
  const sun = s('g', { class: 'gh-compass-sun' }, s('circle', { r: 10, class: 'glow' }), s('circle', { r: 5, class: 'core' }));
  const moon = s('circle', { r: 3.5, class: 'gh-compass-moon' });
  ring.append(...ticks, ...letters, sun, moon);
  const svg = s(
    'svg',
    { viewBox: `0 0 ${size} ${size}`, class: 'gh-compass-dial', role: 'img' },
    s('circle', { cx: center, cy: center, r: radius + 10, class: 'gh-compass-face' }),
    s('line', { x1: center, y1: center - radius + 14, x2: center, y2: center + radius - 14, class: 'gh-compass-axis' }),
    s('line', { x1: center - radius + 14, y1: center, x2: center + radius - 14, y2: center, class: 'gh-compass-axis' }),
    ring,
    s('circle', { cx: center, cy: center, r: 3, class: 'gh-compass-hub' }),
  );
  return { svg, ring, sun, moon };
}

/** A marker rides the outer face, clear of the ticks and letters, and turns with the dial. */
function placeCompassMarker(marker, azimuth) {
  const rad = (azimuth * Math.PI) / 180;
  const r = COMPASS.radius + 9;
  marker.setAttribute('transform', `translate(${COMPASS.center + r * Math.sin(rad)} ${COMPASS.center - r * Math.cos(rad)})`);
}

function compassSide(offset) {
  if (offset === null) return '';
  const rounded = Math.round(Math.abs(offset));
  if (rounded < 1) return t('compassAhead');
  if (rounded > 179) return t('compassBehind');
  return offset < 0 ? t('compassLeft', { deg: rounded }) : t('compassRight', { deg: rounded });
}

function updateCompass(selected) {
  if (!compassArt) return;
  const sun = phaseAt(selected, state.location.lat, state.location.lon);
  const moon = moonAt(selected, state.location.lat, state.location.lon);
  compassPlaceEl.textContent = t('compassPlace', { place: state.location.name || formatCoordinates(state.location.lat, state.location.lon, 2) });
  placeCompassMarker(compassArt.sun, sun.azimuth);
  placeCompassMarker(compassArt.moon, moon.azimuth);
  compassArt.sun.classList.toggle('down', sun.altitude < -0.833);
  compassArt.moon.classList.toggle('down', moon.altitude < 0);
  const heading = compassState.heading;
  compassArt.ring.setAttribute('transform', `rotate(${heading === null ? 0 : -heading} ${COMPASS.center} ${COMPASS.center})`);
  const sunUp = sun.altitude > -0.833;
  const sunLine = sunUp ? t('compassSunLine', { direction: fmtDirection(sun.azimuth), altitude: fmtAltitude(sun.altitude) }) : t('compassSunBelow');
  compassSunEl.textContent = sunLine;
  if (heading === null) {
    compassFacingEl.textContent = sunLine;
    compassSunEl.hidden = true;
    compassMagnetic.hidden = true;
  } else {
    const side = sunUp ? compassSide(relativeBearing(sun.azimuth, heading)) : '';
    compassFacingEl.textContent = [t('compassFacing', { direction: fmtDirection(heading) }), side].filter(Boolean).join(' · ');
    compassSunEl.hidden = false;
    compassMagnetic.hidden = compassState.trueNorth;
  }
  compassArt.svg.setAttribute('aria-label', `${compassFacingEl.textContent}. ${sunUp ? sunLine : ''}`.trim());
}

function startCompassWatch() {
  if (compassState.control || compassState.disabled) return;
  compassState.control = startHeading(native, onCompassReading, window);
  if (compassState.control.kind === 'none') {
    compassState.control = null;
    failCompass();
    return;
  }
  compassStatus.textContent = t('compassWaiting');
  clearTimeout(compassState.timer);
  // A sensor that never answers (no hardware, a desktop browser) leaves no dead card.
  compassState.timer = setTimeout(() => {
    if (!compassState.hasReading) failCompass();
  }, 6000);
}

function stopCompassWatch() {
  clearTimeout(compassState.timer);
  compassState.timer = 0;
  compassState.control?.stop();
  compassState.control = null;
  // Keep the last heading: the card is off screen, and on return a new reading
  // replaces it within one interval instead of the dial flashing to north.
  compassState.hasReading = false;
  if (compassArt) updateCompass(selectedInstant());
}

function failCompass() {
  stopCompassWatch();
  compassState.disabled = true;
  compassSection.hidden = true;
  compassObserver?.disconnect();
  compassObserver = null;
}

function observeCompass() {
  if (compassObserver || compassState.disabled) return;
  if (!('IntersectionObserver' in window)) {
    startCompassWatch();
    return;
  }
  compassObserver = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (entry.isIntersecting) startCompassWatch();
        else stopCompassWatch();
      }
    },
    { rootMargin: '200px 0px' },
  );
  compassObserver.observe(compassSection);
}

function onCompassReading(reading) {
  if (!reading) {
    failCompass();
    return;
  }
  compassState.heading = reading.heading;
  compassState.trueNorth = reading.trueNorth;
  compassState.hasReading = true;
  clearTimeout(compassState.timer);
  compassState.timer = 0;
  compassStatus.hidden = true;
  compassMagnetic.hidden = reading.trueNorth;
  // The dial appears once a sensor answers, so a device without one shows no card.
  compassSection.hidden = false;
  updateCompass(selectedInstant());
  observeCompass();
}

async function enableCompassFromTap() {
  compassButton.disabled = true;
  const granted = await requestHeadingPermission(window);
  compassButton.disabled = false;
  if (!granted) {
    compassButton.hidden = true;
    compassStatus.hidden = false;
    compassStatus.textContent = t('compassUnavailable');
    return;
  }
  compassButton.hidden = true;
  compassStatus.hidden = false;
  compassStatus.textContent = t('compassWaiting');
  observeCompass();
}

function setupCompass() {
  const hostCompass = supports(native, 'sensors.watch');
  const webCompass = typeof window !== 'undefined' && typeof window.DeviceOrientationEvent !== 'undefined';
  if (!hostCompass && !webCompass) return;
  compassArt = buildCompassArt();
  render(
    compassSection,
    h('h2', { id: 'gh-compass-title' }, t('compassTitle')),
    compassPlaceEl,
    h('div', { class: 'gh-compass-art' }, compassArt.svg),
    compassFacingEl,
    compassSunEl,
    compassMagnetic,
    compassStatus,
    compassButton,
    h('p', { class: 'gh-hint' }, t('compassHint')),
  );
  updateCompass(selectedInstant());
  if (webCompass && !hostCompass && needsHeadingPermission()) {
    compassSection.hidden = false;
    compassStatus.textContent = t('compassEnableHint');
    return;
  }
  compassButton.hidden = true;
  startCompassWatch();
}

// MARK: - Draw loop

function draw() {
  const now = Date.now();
  if (!state.dateKey) syncToNow();
  if (state.follow) {
    const today = dateKeyIn(now, zone());
    if (today !== state.dateKey) {
      state.dateKey = today;
    }
    state.offset = now - derived().day.start;
  }
  const selected = selectedInstant();
  drawHeroTop(now);
  const phase = drawArc(selected, now);
  drawScrub(selected, phase);
  drawDateNav();
  drawTimeline(selected, now);
  drawSun();
  const moon = drawMoon(selected);
  drawTips(selected, phase, moon);
  drawWeek();
  drawFooter();
  updateMap(selected);
  updateCompass(selected);
}

draw();

if (reminderMode === 'native' && typeof native.on === 'function') {
  native.on('notification', (event) => {
    const reminder = parseReminderId(event?.id);
    if (reminder) openReminder(reminder);
  });
}

host.ready();
await loadPendingReminders();
draw();
setupCompass();

// The map loads when it scrolls near, so the first paint stays fast.
if ('IntersectionObserver' in window) {
  const observer = new IntersectionObserver(
    (entries) => {
      if (entries.some((entry) => entry.isIntersecting)) {
        observer.disconnect();
        ensureMap();
      }
    },
    { rootMargin: '400px 0px' },
  );
  observer.observe(mapBox);
} else {
  ensureMap();
}

setInterval(() => {
  if (!document.hidden) draw();
}, 20_000);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) return;
  if (reminderMode === 'native') loadPendingReminders().then(draw);
  else draw();
});
window.addEventListener('resize', () => {
  sunMap?.invalidate();
  draw();
});
