/**
 * Earth Live — pure logic: a normalized natural-event model, the provider
 * adapters' data shapes, filtering, statistics and formatting.
 *
 * Nothing here touches the DOM, the network or storage, so every rule can be
 * tested with Jest. The app keeps three ideas apart:
 *
 *   raw provider payload → normalized event → the selected dataset
 *
 * A normalized event only carries fields a provider actually sent. Missing
 * measurements stay null; the UI prints "Not reported" instead of guessing.
 */

export const EARTHQUAKE = 'earthquake';
export const EONET_EARTHQUAKE_CATEGORY = 'earthquakes';

/** The eight groups the interface filters and charts. */
export const GROUPS = [
  { id: 'earthquake', color: '#f2a93b', icon: 'quake' },
  { id: 'wildfire', color: '#ff6b35', icon: 'fire' },
  { id: 'volcano', color: '#e5484d', icon: 'volcano' },
  { id: 'storm', color: '#5b8def', icon: 'storm' },
  { id: 'flood', color: '#2ec4b6', icon: 'flood' },
  { id: 'ice', color: '#8dd3e8', icon: 'ice' },
  { id: 'climate', color: '#d4a017', icon: 'climate' },
  { id: 'other', color: '#9b5de5', icon: 'other' },
];

export const GROUP_IDS = GROUPS.map((group) => group.id);
export const GROUP_BY_ID = Object.fromEntries(GROUPS.map((group) => [group.id, group]));

/**
 * EONET category id → display group. Earthquakes are deliberately absent:
 * the USGS catalogue is the earthquake source, and EONET republishes USGS
 * events, so including both would double-count them.
 */
export const EONET_GROUPS = {
  wildfires: 'wildfire',
  volcanoes: 'volcano',
  severeStorms: 'storm',
  floods: 'flood',
  drought: 'climate',
  dustHaze: 'climate',
  tempExtremes: 'climate',
  waterColor: 'climate',
  seaLakeIce: 'ice',
  snow: 'ice',
  landslides: 'other',
  manmade: 'other',
};

/** Pick a primary EONET category when the source lists several. */
const EONET_PRIORITY = [
  'volcanoes',
  'wildfires',
  'severeStorms',
  'floods',
  'landslides',
  'drought',
  'dustHaze',
  'seaLakeIce',
  'snow',
  'tempExtremes',
  'waterColor',
  'manmade',
  'earthquakes',
];

export const RANGES = [
  { id: '24h', hours: 24, defaultMinMagnitude: 0 },
  { id: '7d', hours: 24 * 7, defaultMinMagnitude: 1 },
  { id: '30d', hours: 24 * 30, defaultMinMagnitude: 2.5 },
  { id: 'custom', hours: 0, defaultMinMagnitude: 4.5 },
];

export const RANGE_BY_ID = Object.fromEntries(RANGES.map((range) => [range.id, range]));
export const MAGNITUDE_OPTIONS = [0, 1, 2.5, 4.5, 6, 7];
export const MAX_CUSTOM_DAYS = 366;
export const MAX_EVENTS = 5000;
export const EONET_LIMIT = 1000;
export const AUTO_REFRESH_MS = 5 * 60 * 1000;

export const REGIONS = [
  { id: 'africa', continent: 'Africa' },
  { id: 'asia', continent: 'Asia' },
  { id: 'europe', continent: 'Europe' },
  { id: 'north-america', continent: 'North America' },
  { id: 'south-america', continent: 'South America' },
  { id: 'oceania', continent: 'Oceania' },
  { id: 'antarctica', continent: 'Antarctica' },
  { id: 'ocean', continent: 'Seven seas (open ocean)' },
];
export const REGION_IDS = REGIONS.map((region) => region.id).concat('unknown');
export const REGION_BY_ID = Object.fromEntries(REGIONS.map((region) => [region.id, region]));

export const DEFAULT_SETTINGS = Object.freeze({
  range: '24h',
  customFrom: '',
  customTo: '',
  minMagnitude: 0,
  groups: [],
  region: 'all',
  // On a portrait phone the Mercator viewport shows a wide slice, not the
  // whole world. The feed starts with the whole period; "In view" is opt-in.
  syncMap: false,
  basemap: 'atlas',
  theme: 'auto',
  tab: 'feed',
  sidebarOpen: true,
  labels: true,
  sheet: 'peek',
});

export const MAGNITUDE_BINS = [
  { id: 'm0', min: -Infinity, max: 2.5, value: 2.5 },
  { id: 'm25', min: 2.5, max: 4.5, value: 4.5 },
  { id: 'm45', min: 4.5, max: 6, value: 6 },
  { id: 'm6', min: 6, max: 7, value: 7 },
  { id: 'm7', min: 7, max: Infinity, value: 7 },
];

const DAY_MS = 24 * 60 * 60 * 1000;

const isFiniteNumber = (value) => typeof value === 'number' && Number.isFinite(value);
const isNonEmptyString = (value) => typeof value === 'string' && value.trim() !== '';

/** Parses an ISO date or timestamp. Returns null for anything unusable. */
export function toTimestamp(value) {
  if (isFiniteNumber(value)) return value > 0 ? value : null;
  if (typeof value !== 'string' || !value.trim()) return null;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : null;
}

/** UTC start of the day containing `value`. */
export function startOfUtcDay(value) {
  const date = new Date(value);
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
}

/** UTC end of the day containing `value`, in milliseconds. */
export function endOfUtcDay(value) {
  return startOfUtcDay(value) + DAY_MS - 1;
}

/** YYYY-MM-DD in UTC. */
export function utcDateString(value) {
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? date.toISOString().slice(0, 10) : '';
}

export function daysBetween(from, to) {
  return (endOfUtcDay(to) - startOfUtcDay(from)) / DAY_MS + 1;
}

/**
 * Resolves the time window for a range selection. Custom ranges are UTC days
 * and may span at most one year.
 * @returns {{ok: true, from: number, to: number, rangeId: string, days: number|null, custom: boolean}|{ok: false, reason: string}}
 */
export function resolveRange(rangeId, { now = Date.now(), customFrom = '', customTo = '' } = {}) {
  const range = RANGE_BY_ID[rangeId];
  if (!range) return { ok: false, reason: 'range' };
  if (rangeId !== 'custom') {
    // Round the rolling window to the current minute so a manual refresh in
    // the same minute can reuse the provider cache, and edge caches can share
    // a request across clients. Auto-refresh still moves the window.
    const to = Math.floor(now / 60000) * 60000;
    return { ok: true, from: to - range.hours * 60 * 60 * 1000, to, rangeId, days: range.hours / 24, custom: false };
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(customFrom) || !/^\d{4}-\d{2}-\d{2}$/.test(customTo)) {
    return { ok: false, reason: 'dates' };
  }
  const fromDay = Date.parse(`${customFrom}T00:00:00Z`);
  const toDay = Date.parse(`${customTo}T00:00:00Z`);
  if (!Number.isFinite(fromDay) || !Number.isFinite(toDay) || fromDay > toDay) return { ok: false, reason: 'order' };
  if (toDay > endOfUtcDay(now)) return { ok: false, reason: 'future' };
  const days = (toDay - fromDay) / DAY_MS + 1;
  if (days > MAX_CUSTOM_DAYS) return { ok: false, reason: 'long' };
  return { ok: true, from: fromDay, to: endOfUtcDay(toDay), rangeId, days, custom: true };
}

/**
 * Stable cache and snapshot key. A rolling recent window moves every minute;
 * keying on its exact timestamps would make every refresh look like a new
 * query and throw away the last complete dataset. Custom dates are fixed, so
 * they stay in the key.
 */
export function querySignature(query) {
  if (!query) return '';
  const magnitude = Number(query.minMagnitude) || 0;
  if (query.rangeId === 'custom') {
    return `custom|${utcDateString(query.from)}|${utcDateString(query.to)}|${magnitude}`;
  }
  return `${query.rangeId || '24h'}|${magnitude}`;
}

/** The keys the provider fetches depend on; category and region are local. */
export function providerQuery(query) {
  if (!query) return null;
  return {
    rangeId: query.rangeId,
    from: query.from,
    to: query.to,
    minMagnitude: query.minMagnitude,
    limit: MAX_EVENTS,
  };
}

function normalizeCoordinates(coordinates) {
  if (!Array.isArray(coordinates) || coordinates.length < 2) return null;
  const lon = Number(coordinates[0]);
  const lat = Number(coordinates[1]);
  if (!Number.isFinite(lon) || !Number.isFinite(lat) || Math.abs(lat) > 90) return null;
  const wrapped = lon >= -180 && lon <= 180 ? lon : ((((lon + 180) % 360) + 360) % 360) - 180;
  const rawDepth = coordinates[2];
  return {
    lon: wrapped,
    lat,
    depthKm: rawDepth !== null && rawDepth !== undefined && rawDepth !== '' && isFiniteNumber(Number(rawDepth))
      ? Number(rawDepth)
      : null,
  };
}

function pointGeometry(lon, lat) {
  return { type: 'Point', coordinates: [lon, lat] };
}

function boundsForGeometry(geometry) {
  if (!geometry) return null;
  if (geometry.type === 'Point') {
    const [lon, lat] = geometry.coordinates;
    return [lon, lat, lon, lat];
  }
  let west = Infinity;
  let south = Infinity;
  let east = -Infinity;
  let north = -Infinity;
  const visit = (coordinates) => {
    if (!Array.isArray(coordinates)) return;
    if (isFiniteNumber(coordinates[0]) && isFiniteNumber(coordinates[1])) {
      const lon = coordinates[0];
      const lat = coordinates[1];
      if (lon < west) west = lon;
      if (lon > east) east = lon;
      if (lat < south) south = lat;
      if (lat > north) north = lat;
      return;
    }
    coordinates.forEach(visit);
  };
  visit(geometry.coordinates);
  return Number.isFinite(west) ? [west, south, east, north] : null;
}

function safeUrl(value) {
  if (typeof value !== 'string' || !/^https:\/\//i.test(value)) return null;
  try {
    return new URL(value).toString();
  } catch {
    return null;
  }
}

/**
 * Normalizes the USGS FDSN GeoJSON feed.
 * Invalid features are skipped rather than repaired.
 */
export function normalizeUsgs(payload) {
  const features = payload && Array.isArray(payload.features) ? payload.features : [];
  const events = [];
  for (const feature of features) {
    if (!feature || feature.type !== 'Feature' || !feature.properties) continue;
    const props = feature.properties;
    const id = isNonEmptyString(feature.id) ? feature.id : isNonEmptyString(props.code) ? props.code : '';
    const point = feature.geometry && feature.geometry.type === 'Point' ? normalizeCoordinates(feature.geometry.coordinates) : null;
    const time = toTimestamp(props.time);
    if (!id || !point || time === null) continue;
    if (props.status === 'deleted') continue;
    const magnitude = isFiniteNumber(Number(props.mag)) && props.mag !== null && props.mag !== '' ? Number(props.mag) : null;
    const updated = toTimestamp(props.updated);
    const alert = ['green', 'yellow', 'orange', 'red'].includes(props.alert) ? props.alert : null;
    const tsunami = props.tsunami === 0 || props.tsunami === 1 ? props.tsunami === 1 : null;
    const significance = isFiniteNumber(Number(props.sig)) && props.sig !== null ? Number(props.sig) : null;
    const depthKm = point.depthKm;
    events.push({
      key: `usgs:${id}`,
      id,
      provider: 'usgs',
      providerId: 'usgs',
      rawCategory: 'earthquake',
      group: 'earthquake',
      title: isNonEmptyString(props.title) ? props.title.trim() : '',
      place: isNonEmptyString(props.place) ? props.place.trim() : '',
      time,
      updated,
      firstSeen: time,
      closedAt: null,
      lat: point.lat,
      lon: point.lon,
      depthKm,
      magnitude,
      magnitudeUnit: null,
      magnitudeType: isNonEmptyString(props.magType) ? props.magType : null,
      status: isNonEmptyString(props.status) ? props.status : '',
      alert,
      tsunami,
      significance,
      url: safeUrl(props.url),
      eonetUrl: null,
      sources: [],
      categories: [{ id: 'earthquake', title: 'Earthquakes' }],
      description: '',
      geometry: pointGeometry(point.lon, point.lat),
      bbox: [point.lon, point.lat, point.lon, point.lat],
      network: isNonEmptyString(props.net) ? props.net : '',
      region: null,
      country: null,
      hasLocation: true,
    });
  }
  return events;
}

function polygonRepresentative(geometry) {
  if (!geometry) return null;
  if (geometry.type === 'Point') return normalizeCoordinates(geometry.coordinates);
  // A representative point for a reported area: the centre of its bounding
  // box. It is a display position, never a claim about the event's origin.
  if (geometry.type === 'Polygon') {
    const ring = geometry.coordinates && geometry.coordinates[0];
    if (!Array.isArray(ring) || !ring.length) return null;
    const bbox = boundsForGeometry(geometry);
    return bbox ? normalizeCoordinates([(bbox[0] + bbox[2]) / 2, (bbox[1] + bbox[3]) / 2]) : null;
  }
  if (geometry.type === 'MultiPolygon') {
    const polygons = geometry.coordinates || [];
    let best = null;
    let bestArea = -1;
    for (const polygon of polygons) {
      const bbox = boundsForGeometry({ type: 'Polygon', coordinates: polygon });
      if (!bbox) continue;
      const area = Math.abs((bbox[2] - bbox[0]) * (bbox[3] - bbox[1]));
      if (area > bestArea) {
        bestArea = area;
        best = bbox;
      }
    }
    return best ? normalizeCoordinates([(best[0] + best[2]) / 2, (best[1] + best[3]) / 2]) : null;
  }
  if (geometry.type === 'MultiPoint') {
    return geometry.coordinates.length ? normalizeCoordinates(geometry.coordinates[0]) : null;
  }
  if (geometry.type === 'LineString') {
    const bbox = boundsForGeometry(geometry);
    return bbox ? normalizeCoordinates([(bbox[0] + bbox[2]) / 2, (bbox[1] + bbox[3]) / 2]) : null;
  }
  return null;
}

function validAreaGeometry(geometry) {
  if (!geometry || (geometry.type !== 'Polygon' && geometry.type !== 'MultiPolygon')) return null;
  const bbox = boundsForGeometry(geometry);
  if (!bbox) return null;
  // Keep the payload bounded: an event with thousands of vertices is not
  // useful at world scale and costs mobile GPUs more than it adds.
  let count = 0;
  const visit = (value) => {
    if (!Array.isArray(value)) return;
    if (isFiniteNumber(value[0]) && isFiniteNumber(value[1])) {
      count += 1;
      return;
    }
    value.forEach(visit);
  };
  visit(geometry.coordinates);
  if (count > 4000) return { type: 'Polygon', coordinates: [] };
  return geometry;
}

/**
 * Normalizes NASA EONET v3 events. `from`/`to` select the latest observation
 * inside the requested window; without them the latest observation wins.
 */
export function normalizeEonet(payload, { from = -Infinity, to = Infinity } = {}) {
  const list = payload && Array.isArray(payload.events) ? payload.events : [];
  const events = [];
  for (const raw of list) {
    if (!raw || !isNonEmptyString(raw.id)) continue;
    const categories = Array.isArray(raw.categories)
      ? raw.categories.filter((category) => category && isNonEmptyString(category.id)).map((category) => ({
          id: category.id,
          title: isNonEmptyString(category.title) ? category.title : category.id,
        }))
      : [];
    const hazardCategories = categories.filter((category) => category.id !== EONET_EARTHQUAKE_CATEGORY);
    const categoryIds = hazardCategories.map((category) => category.id);
    // EONET republishes USGS earthquakes; USGS is the earthquake source here.
    if (!hazardCategories.length) continue;
    // Prefer a known hazard category; keep a future category as "other" rather
    // than dropping an event the source published.
    const primary = EONET_PRIORITY.find((id) => categoryIds.includes(id)) || hazardCategories[0].id;
    const group = EONET_GROUPS[primary] || 'other';
    const geometries = Array.isArray(raw.geometry) ? raw.geometry : [];
    let latest = null;
    let earliest = null;
    for (const geometry of geometries) {
      if (!geometry || !geometry.type) continue;
      const observed = toTimestamp(geometry.date);
      if (observed === null) continue;
      if (observed > to) continue;
      if (!earliest || observed < earliest) earliest = observed;
      if (!latest || observed >= latest.time) {
        latest = { geometry, time: observed };
      }
    }
    if (!latest) {
      // A closed event can have a closure date but no usable geometry; keep it
      // in the list without a map position rather than inventing coordinates.
      const closed = toTimestamp(raw.closed);
      if (closed === null || closed > to || closed < from) continue;
      latest = { geometry: null, time: closed };
    }
    const representative = latest.geometry ? polygonRepresentative(latest.geometry) : null;
    const area = latest.geometry ? validAreaGeometry(latest.geometry) : null;
    const rawMagnitude = latest.geometry ? latest.geometry.magnitudeValue : null;
    const magnitude = rawMagnitude !== null && rawMagnitude !== undefined && rawMagnitude !== '' && isFiniteNumber(Number(rawMagnitude))
      ? Number(rawMagnitude)
      : null;
    const closedAt = toTimestamp(raw.closed);
    const sources = Array.isArray(raw.sources)
      ? raw.sources
          .filter((source) => source && isNonEmptyString(source.id))
          .map((source) => ({ id: source.id, url: safeUrl(source.url) }))
      : [];
    const sourceUrl = sources.find((source) => source.url)?.url || null;
    const eonetUrl = safeUrl(raw.link);
    const time = latest.time;
    if (time < from) continue;
    const bbox = latest.geometry ? boundsForGeometry(latest.geometry) : null;
    let geometry = null;
    if (latest.geometry && representative) {
      if (latest.geometry.type === 'Point') geometry = pointGeometry(representative.lon, representative.lat);
      else if (area && Array.isArray(area.coordinates) && area.coordinates.length) geometry = area;
      else geometry = pointGeometry(representative.lon, representative.lat);
    }
    events.push({
      key: `eonet:${raw.id}`,
      id: raw.id,
      provider: 'eonet',
      providerId: 'eonet',
      rawCategory: primary,
      group,
      title: isNonEmptyString(raw.title) ? raw.title.trim() : '',
      place: '',
      time,
      updated: Math.max(time, closedAt || 0),
      firstSeen: earliest || time,
      closedAt,
      lat: representative ? representative.lat : null,
      lon: representative ? representative.lon : null,
      depthKm: null,
      magnitude,
      magnitudeUnit: latest.geometry && isNonEmptyString(latest.geometry.magnitudeUnit) ? latest.geometry.magnitudeUnit : null,
      magnitudeType: null,
      status: closedAt ? 'closed' : 'open',
      alert: null,
      tsunami: null,
      significance: null,
      url: sourceUrl || eonetUrl,
      eonetUrl,
      sources,
      categories,
      description: isNonEmptyString(raw.description) ? raw.description.trim() : '',
      geometry,
      bbox,
      network: '',
      region: null,
      country: null,
      hasLocation: Boolean(representative),
    });
  }
  return events;
}

/** The latest event wins when the same EONET id arrives as both open and closed. */
export function mergeEvents(...lists) {
  const byKey = new Map();
  for (const list of lists) {
    for (const event of list || []) {
      const existing = byKey.get(event.key);
      if (!existing) {
        byKey.set(event.key, event);
        continue;
      }
      if ((event.updated || 0) >= (existing.updated || 0)) {
        byKey.set(event.key, { ...event, firstSeen: Math.min(existing.firstSeen || event.time, event.firstSeen || event.time) });
      }
    }
  }
  return sortEvents([...byKey.values()]);
}

/** Newest first; stable by key for equal timestamps. */
export function sortEvents(events) {
  return [...events].sort((a, b) => (b.time || 0) - (a.time || 0) || String(a.key).localeCompare(String(b.key)));
}

/** Attaches the point-in-polygon region and country computed by geo.js. */
export function withAreas(events, lookupArea) {
  if (typeof lookupArea !== 'function') return events;
  return events.map((event) => {
    if (!event.hasLocation) return { ...event, region: 'unknown', country: null };
    const area = lookupArea(event.lat, event.lon);
    return { ...event, region: area?.region || 'ocean', country: area?.country || null };
  });
}

/** Applies the local filters. Category, magnitude, region and time are all inclusive. */
export function filterEvents(events, filters = {}) {
  const groups = Array.isArray(filters.groups) ? filters.groups : [];
  const groupSet = new Set(groups);
  const minMagnitude = isFiniteNumber(filters.minMagnitude) ? filters.minMagnitude : 0;
  const region = filters.region || 'all';
  const from = isFiniteNumber(filters.from) ? filters.from : -Infinity;
  const to = isFiniteNumber(filters.to) ? filters.to : Infinity;
  return events.filter((event) => {
    if (groupSet.size && !groupSet.has(event.group)) return false;
    if (event.group === EARTHQUAKE && minMagnitude > 0) {
      if (!isFiniteNumber(event.magnitude) || event.magnitude < minMagnitude) return false;
    }
    if (region !== 'all' && event.region !== region) return false;
    if (!isFiniteNumber(event.time) || event.time < from || event.time > to) return false;
    return true;
  });
}

/** Counts per group after every filter except the category selection. */
export function groupCounts(events, filters = {}) {
  const counts = Object.fromEntries(GROUP_IDS.map((id) => [id, 0]));
  const candidates = filterEvents(events, { ...filters, groups: [] });
  for (const event of candidates) {
    if (counts[event.group] !== undefined) counts[event.group] += 1;
  }
  return counts;
}

/**
 * Bounds are {west, south, east, north}; a west > east pair crosses the
 * antimeridian, as MapLibre reports after panning east from Alaska.
 */
export function eventsInBounds(events, bounds) {
  if (!bounds) return events;
  const { west, south, east, north } = bounds;
  if (![west, south, east, north].every((value) => Number.isFinite(value))) return events;
  const crosses = west > east;
  return events.filter((event) => {
    if (!event.hasLocation || !isFiniteNumber(event.lat) || !isFiniteNumber(event.lon)) return false;
    if (event.lat < south || event.lat > north) return false;
    if (crosses) return event.lon >= west || event.lon <= east;
    return event.lon >= west && event.lon <= east;
  });
}

function chooseTimelineUnit(from, to) {
  const span = to - from;
  if (span <= 2 * DAY_MS) return { unit: 'hour', width: 60 * 60 * 1000 };
  if (span <= 120 * DAY_MS) return { unit: 'day', width: DAY_MS };
  return { unit: 'week', width: 7 * DAY_MS };
}

/** Time buckets start at `from` and are clipped to the window. */
export function timelineBuckets(events, from, to) {
  if (!isFiniteNumber(from) || !isFiniteNumber(to) || to <= from) {
    return { unit: 'day', buckets: [] };
  }
  const { unit, width } = chooseTimelineUnit(from, to);
  const count = Math.min(120, Math.max(1, Math.ceil((to - from) / width)));
  const buckets = Array.from({ length: count }, (_, index) => ({
    start: from + index * width,
    end: Math.min(to, from + (index + 1) * width - 1),
    count: 0,
  }));
  for (const event of events) {
    if (!isFiniteNumber(event.time) || event.time < from || event.time > to) continue;
    const index = Math.min(count - 1, Math.max(0, Math.floor((event.time - from) / width)));
    buckets[index].count += 1;
  }
  return { unit, buckets };
}

function magnitudeBinFor(value) {
  return MAGNITUDE_BINS.find((bin) => value >= bin.min && value < bin.max) || MAGNITUDE_BINS[MAGNITUDE_BINS.length - 1];
}

function median(values) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

/**
 * Statistics for the dataset the map and feed currently describe. These are
 * dataset counts, never worldwide totals.
 */
export function computeStats(events, { from, to } = {}) {
  const byGroup = Object.fromEntries(GROUP_IDS.map((id) => [id, 0]));
  const byRegion = Object.fromEntries(REGION_IDS.map((id) => [id, 0]));
  const byProvider = { usgs: 0, eonet: 0 };
  const quakes = [];
  let eonetOpen = 0;
  let eonetClosed = 0;
  for (const event of events) {
    if (byGroup[event.group] !== undefined) byGroup[event.group] += 1;
    const region = event.hasLocation ? event.region || 'ocean' : 'unknown';
    if (byRegion[region] !== undefined) byRegion[region] += 1;
    if (byProvider[event.provider] !== undefined) byProvider[event.provider] += 1;
    if (event.group === EARTHQUAKE) quakes.push(event);
    if (event.provider === 'eonet') {
      if (event.status === 'closed') eonetClosed += 1;
      else eonetOpen += 1;
    }
  }
  const magnitudes = quakes.map((event) => event.magnitude).filter(isFiniteNumber);
  const byMagnitude = Object.fromEntries(MAGNITUDE_BINS.map((bin) => [bin.id, 0]));
  for (const magnitude of magnitudes) byMagnitude[magnitudeBinFor(magnitude).id] += 1;
  const timeline = isFiniteNumber(from) && isFiniteNumber(to) ? timelineBuckets(events, from, to) : { unit: 'day', buckets: [] };
  return {
    total: events.length,
    quakes: quakes.length,
    other: events.length - quakes.length,
    eonetOpen,
    eonetClosed,
    byGroup,
    byProvider,
    byRegion,
    byMagnitude,
    magnitudes: {
      count: magnitudes.length,
      min: magnitudes.length ? Math.min(...magnitudes) : null,
      max: magnitudes.length ? Math.max(...magnitudes) : null,
      median: median(magnitudes),
    },
    timeline,
    peak: timeline.buckets.reduce((best, bucket) => (!best || bucket.count > best.count ? bucket : best), null),
  };
}

/** Display title for an event, never inventing a location or measurement. */
export function displayTitle(event, t) {
  if (isNonEmptyString(event.title)) return event.title;
  if (event.group === EARTHQUAKE) {
    return isFiniteNumber(event.magnitude) ? t('quakeTitleWithMag', { mag: formatMagnitude(event.magnitude) }) : t('quakeTitle');
  }
  return t('unnamedEvent');
}

/** A secondary line for the feed: provider place, source category, or coordinates. */
export function displaySubtitle(event, t, locale) {
  if (isNonEmptyString(event.place)) return event.place;
  const sourceCategory = event.categories && event.categories[0] && event.categories[0].title;
  if (isNonEmptyString(sourceCategory)) return sourceCategory;
  if (event.hasLocation) return formatCoordinates(event.lat, event.lon, locale);
  return t('locationUnavailable');
}

function numberFormat(locale, options) {
  try {
    return new Intl.NumberFormat(locale || 'en', options);
  } catch {
    return new Intl.NumberFormat('en', options);
  }
}

export function formatCount(value, locale) {
  if (!isFiniteNumber(value)) return '—';
  return numberFormat(locale, { maximumFractionDigits: 0 }).format(value);
}

export function formatMagnitude(value, locale) {
  if (!isFiniteNumber(value)) return '—';
  return numberFormat(locale, { minimumFractionDigits: 0, maximumFractionDigits: 1 }).format(value);
}

/** Depth is kilometres from USGS; US devices see miles in parentheses. */
export function formatDepth(km, measurementSystem = 'metric', locale = 'en') {
  if (!isFiniteNumber(km)) return null;
  const kmText = `${numberFormat(locale, { maximumFractionDigits: 1 }).format(km)} km`;
  if (measurementSystem !== 'us') return kmText;
  const miles = km * 0.621371;
  return `${kmText} (${numberFormat(locale, { maximumFractionDigits: 1 }).format(miles)} mi)`;
}

export function formatCoordinates(lat, lon, locale = 'en') {
  if (!isFiniteNumber(lat) || !isFiniteNumber(lon)) return '';
  const formatter = numberFormat(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const latDir = lat >= 0 ? 'N' : 'S';
  const lonDir = lon >= 0 ? 'E' : 'W';
  return `${formatter.format(Math.abs(lat))}°${latDir}, ${formatter.format(Math.abs(lon))}°${lonDir}`;
}

export function formatDate(value, locale, options = { dateStyle: 'medium' }) {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return '';
  try {
    return new Intl.DateTimeFormat(locale || 'en', options).format(date);
  } catch {
    return new Intl.DateTimeFormat('en', options).format(date);
  }
}

export function formatDateTime(value, locale) {
  return formatDate(value, locale, { dateStyle: 'medium', timeStyle: 'short' });
}

export function formatUtcDateTime(value, locale) {
  return `${formatDate(value, locale, { dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC' })} UTC`;
}

export function formatShortDate(value, locale) {
  return formatDate(value, locale, { month: 'short', day: 'numeric' });
}

export function formatMonthDay(value, locale) {
  return formatDate(value, locale, { month: 'short', day: 'numeric' });
}

/** "now", "3 minutes ago", "2 days ago"… or a short date beyond a month. */
export function formatRelativeTime(now, then, locale) {
  if (!isFiniteNumber(then)) return '';
  // Provider clocks can run a few seconds ahead of the device; "now" is more
  // honest than "in 1 minute" for a just-published event.
  const diff = Math.min(0, then - now);
  const abs = Math.abs(diff);
  const relative = (() => {
    try {
      return new Intl.RelativeTimeFormat(locale || 'en', { numeric: 'auto' });
    } catch {
      return new Intl.RelativeTimeFormat('en', { numeric: 'auto' });
    }
  })();
  const minute = 60 * 1000;
  const hour = 60 * minute;
  const day = 24 * hour;
  const week = 7 * day;
  if (abs < 45 * 1000) return relative.format(0, 'second');
  if (abs < 60 * minute) return relative.format(Math.round(diff / minute), 'minute');
  if (abs < 24 * hour) return relative.format(Math.round(diff / hour), 'hour');
  if (abs < 7 * day) return relative.format(Math.round(diff / day), 'day');
  if (abs < 30 * day) return relative.format(Math.round(diff / week), 'week');
  return formatShortDate(then, locale);
}

export function formatPercent(part, total, locale) {
  if (!isFiniteNumber(part) || !isFiniteNumber(total) || total <= 0) return '0%';
  return numberFormat(locale, { style: 'percent', maximumFractionDigits: 0 }).format(part / total);
}

/** USGS alert levels are the provider's PAGER classification, not ours. */
export function alertLabelKey(alert) {
  return alert ? `alert${alert[0].toUpperCase()}${alert.slice(1)}` : '';
}

export function statusLabelKey(event) {
  if (event.provider === 'usgs') {
    if (event.status === 'reviewed') return 'statusReviewed';
    if (event.status === 'automatic') return 'statusAutomatic';
    return 'statusUnknown';
  }
  return event.status === 'closed' ? 'statusClosed' : 'statusOpen';
}

/** The measurement rows the detail panel can show without inventing data. */
export function measurementsFor(event, t, { locale = 'en', measurementSystem = 'metric' } = {}) {
  const rows = [];
  if (event.group === EARTHQUAKE) {
    rows.push({
      id: 'magnitude',
      label: t('magnitude'),
      value: isFiniteNumber(event.magnitude) ? `M ${formatMagnitude(event.magnitude, locale)}` : t('notReported'),
      detail: event.magnitudeType || '',
    });
    rows.push({
      id: 'depth',
      label: t('depth'),
      value: isFiniteNumber(event.depthKm) ? formatDepth(event.depthKm, measurementSystem, locale) : t('notReported'),
      detail: '',
    });
    if (isFiniteNumber(event.significance)) {
      rows.push({ id: 'significance', label: t('significance'), value: formatCount(event.significance, locale), detail: t('significanceSource') });
    }
  } else if (isFiniteNumber(event.magnitude)) {
    rows.push({
      id: 'magnitude',
      label: t('reportedMagnitude'),
      value: `${formatMagnitude(event.magnitude, locale)}${event.magnitudeUnit ? ` ${event.magnitudeUnit}` : ''}`,
      detail: t('fromSource'),
    });
  }
  return rows;
}

/** A stable, human name for a saved map view. */
export function savedViewName(place, t, locale) {
  if (place && place.type === 'country' && place.name) return `${place.name}`;
  if (place && place.type === 'city' && place.name) return place.name;
  return t('savedViewFallback');
}

/** Sanitizes stored settings; unknown values fall back to defaults. */
export function sanitizeSettings(value) {
  const saved = value && typeof value === 'object' ? value : {};
  const settings = { ...DEFAULT_SETTINGS };
  if (RANGE_BY_ID[saved.range]) settings.range = saved.range;
  if (/^\d{4}-\d{2}-\d{2}$/.test(saved.customFrom || '')) settings.customFrom = saved.customFrom;
  if (/^\d{4}-\d{2}-\d{2}$/.test(saved.customTo || '')) settings.customTo = saved.customTo;
  if (MAGNITUDE_OPTIONS.includes(Number(saved.minMagnitude))) settings.minMagnitude = Number(saved.minMagnitude);
  if (Array.isArray(saved.groups)) settings.groups = saved.groups.filter((id) => GROUP_IDS.includes(id));
  if (saved.region === 'all' || REGION_IDS.includes(saved.region)) settings.region = saved.region;
  if (typeof saved.syncMap === 'boolean') settings.syncMap = saved.syncMap;
  if (saved.basemap === 'atlas' || saved.basemap === 'satellite') settings.basemap = saved.basemap;
  if (saved.theme === 'auto' || saved.theme === 'light' || saved.theme === 'dark') settings.theme = saved.theme;
  if (saved.tab === 'feed' || saved.tab === 'insights') settings.tab = saved.tab;
  if (typeof saved.sidebarOpen === 'boolean') settings.sidebarOpen = saved.sidebarOpen;
  if (typeof saved.labels === 'boolean') settings.labels = saved.labels;
  if (saved.sheet === 'peek' || saved.sheet === 'full') settings.sheet = saved.sheet;
  return settings;
}

/** Parses a custom range from two date inputs without throwing. */
export function customRangeFromSettings(settings) {
  return {
    customFrom: settings.customFrom || '',
    customTo: settings.customTo || '',
  };
}

/** Limits a saved-view list to valid entries and a bounded length. */
export function sanitizeFavorites(value) {
  if (!Array.isArray(value)) return [];
  return value
    .filter((item) => item && isNonEmptyString(item.name) && isFiniteNumber(Number(item.lat)) && isFiniteNumber(Number(item.lon)))
    .slice(0, 12)
    .map((item) => ({
      id: isNonEmptyString(item.id) ? item.id : `view-${Math.round(Number(item.lat) * 1000)}-${Math.round(Number(item.lon) * 1000)}`,
      name: item.name.trim().slice(0, 60),
      lat: Math.max(-85, Math.min(85, Number(item.lat))),
      lon: ((Number(item.lon) + 180) % 360 + 360) % 360 - 180,
      zoom: isFiniteNumber(Number(item.zoom)) ? Math.min(12, Math.max(1, Number(item.zoom))) : 4,
      savedAt: isFiniteNumber(Number(item.savedAt)) ? Number(item.savedAt) : Date.now(),
    }));
}

/** True when two map views are close enough to count as the same saved place. */
export function sameSavedView(a, b, tolerance = 0.35) {
  if (!a || !b) return false;
  return Math.abs(a.lat - b.lat) < tolerance && Math.abs(a.lon - b.lon) < tolerance && Math.abs((a.zoom || 0) - (b.zoom || 0)) < 0.75;
}

/** A compact "USGS · NASA EONET" source line, without duplication. */
export function providerSummary(events) {
  const providers = new Set(events.map((event) => event.provider));
  return {
    usgs: providers.has('usgs'),
    eonet: providers.has('eonet'),
  };
}

export function groupTitleKey(groupId) {
  return `group${groupId.split('-').map((part) => part[0].toUpperCase() + part.slice(1)).join('')}`;
}

export function rangeTitleKey(rangeId) {
  return rangeId === '24h' ? 'range24h' : rangeId === '7d' ? 'range7d' : rangeId === '30d' ? 'range30d' : 'rangeCustom';
}

export function regionTitleKey(regionId) {
  return regionId === 'all' ? 'regionAll' : `region${regionId.split('-').map((part) => part[0].toUpperCase() + part.slice(1)).join('')}`;
}
