/**
 * Earth Live — geography helpers that are pure enough to test: bounding
 * boxes, point-in-polygon country lookup, map-view bounds and place search.
 *
 * Country shapes come from Natural Earth 1:110m (public domain). They are a
 * display and orientation aid, not a legal or survey boundary: the app labels
 * a country derived from them as approximate.
 */

const EARTH_RADIUS = 6371;

const isFiniteNumber = (value) => typeof value === 'number' && Number.isFinite(value);

/** True when a coordinate pair is in range. */
export function validLatLon(lat, lon) {
  return isFiniteNumber(lat) && isFiniteNumber(lon) && lat >= -90 && lat <= 90 && lon >= -180 && lon <= 180;
}

function visitCoordinates(coordinates, visit) {
  if (!Array.isArray(coordinates)) return;
  if (isFiniteNumber(coordinates[0]) && isFiniteNumber(coordinates[1])) {
    visit(coordinates[0], coordinates[1]);
    return;
  }
  for (const child of coordinates) visitCoordinates(child, visit);
}

/** [west, south, east, north] for any GeoJSON geometry, or null. */
export function bboxOfGeometry(geometry) {
  if (!geometry || !geometry.type) return null;
  let west = Infinity;
  let south = Infinity;
  let east = -Infinity;
  let north = -Infinity;
  visitCoordinates(geometry.coordinates, (lon, lat) => {
    if (lon < west) west = lon;
    if (lon > east) east = lon;
    if (lat < south) south = lat;
    if (lat > north) north = lat;
  });
  return Number.isFinite(west) ? [west, south, east, north] : null;
}

function ringArea(ring) {
  let area = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
    area += (ring[j][0] + ring[i][0]) * (ring[j][1] - ring[i][1]);
  }
  return Math.abs(area / 2);
}

/**
 * The bbox of the largest polygon in a country. Russia and Fiji cross the
 * antimeridian; their full bbox spans the world, which is useless for a
 * search result's fitBounds. The largest landmass is the useful focus.
 */
export function focusBboxOfGeometry(geometry) {
  if (!geometry) return null;
  if (geometry.type !== 'Polygon' && geometry.type !== 'MultiPolygon') return bboxOfGeometry(geometry);
  const polygons = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates;
  let best = null;
  let bestArea = -1;
  for (const polygon of polygons || []) {
    const ring = polygon && polygon[0];
    if (!Array.isArray(ring) || !ring.length) continue;
    const area = ringArea(ring);
    if (area <= bestArea) continue;
    const bbox = bboxOfGeometry({ type: 'Polygon', coordinates: polygon });
    if (!bbox) continue;
    bestArea = area;
    best = bbox;
  }
  return best || bboxOfGeometry(geometry);
}

/**
 * Unwraps a ring's longitudes into a continuous line: -179 → 181 when the
 * next vertex is reached the short way across the antimeridian. This keeps a
 * dateline rectangle from being interpreted as the 358° polygon around the
 * rest of the world.
 */
function unwrapRing(ring) {
  const unwrapped = [];
  let offset = 0;
  let previous = null;
  for (const point of ring) {
    if (!point) continue;
    const raw = point[0];
    if (previous !== null) {
      const delta = raw - previous;
      if (delta > 180) offset -= 360;
      else if (delta < -180) offset += 360;
    }
    unwrapped.push([raw + offset, point[1]]);
    previous = raw;
  }
  return unwrapped;
}

function rayContains(ring, lat, lon) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
    const a = ring[i];
    const b = ring[j];
    if (!a || !b) continue;
    const ay = a[1];
    const by = b[1];
    const crosses = (ay > lat) !== (by > lat);
    if (crosses && lon < ((b[0] - a[0]) * (lat - ay)) / (by - ay) + a[0]) inside = !inside;
  }
  return inside;
}

/** Ray casting in an unwrapped longitude frame, testing wrapped copies. */
export function ringContains(ring, lat, lon) {
  if (!Array.isArray(ring) || ring.length < 3) return false;
  const unwrapped = unwrapRing(ring);
  if (unwrapped.length < 3) return false;
  return rayContains(unwrapped, lat, lon) || rayContains(unwrapped, lat, lon + 360) || rayContains(unwrapped, lat, lon - 360);
}

export function polygonContains(polygon, lat, lon) {
  if (!Array.isArray(polygon) || !polygon.length) return false;
  if (!ringContains(polygon[0], lat, lon)) return false;
  for (let index = 1; index < polygon.length; index += 1) {
    if (ringContains(polygon[index], lat, lon)) return false;
  }
  return true;
}

export function geometryContains(geometry, lat, lon) {
  if (!geometry || !validLatLon(lat, lon)) return false;
  if (geometry.type === 'Polygon') return polygonContains(geometry.coordinates, lat, lon);
  if (geometry.type === 'MultiPolygon') {
    return (geometry.coordinates || []).some((polygon) => polygonContains(polygon, lat, lon));
  }
  return false;
}

export function bboxContains(bbox, lat, lon) {
  if (!bbox || !validLatLon(lat, lon)) return false;
  if (lat < bbox[1] || lat > bbox[3]) return false;
  // A feature that spans both sides of the antimeridian gets a near-world
  // bbox from min/max; let the point-in-polygon test decide.
  if (bbox[2] - bbox[0] >= 350) return true;
  return lon >= bbox[0] && lon <= bbox[2];
}

/**
 * Precomputes bboxes so a country lookup tests only candidates. A shape that
 * crosses the antimeridian has a full-width bbox and stays a candidate.
 */
export function prepareCountryIndex(features) {
  return (features || [])
    .filter((feature) => feature && feature.geometry && feature.properties)
    .map((feature) => ({
      feature,
      iso: feature.properties.iso || '',
      name: feature.properties.name || '',
      continent: feature.properties.continent || '',
      label: feature.properties.label || null,
      bbox: bboxOfGeometry(feature.geometry),
      focusBbox: focusBboxOfGeometry(feature.geometry),
    }))
    .filter((entry) => entry.bbox);
}

export const CONTINENT_REGIONS = {
  Africa: 'africa',
  Asia: 'asia',
  Europe: 'europe',
  'North America': 'north-america',
  'South America': 'south-america',
  Oceania: 'oceania',
  Antarctica: 'antarctica',
  'Seven seas (open ocean)': 'ocean',
};

export function regionForContinent(continent) {
  return CONTINENT_REGIONS[continent] || 'ocean';
}

/**
 * Approximate area for a coordinate. Returns the country ISO code (when the
 * 1:110m shape has one), the continent region, and the country entry.
 */
export function lookupArea(index, lat, lon) {
  if (!Array.isArray(index) || !validLatLon(lat, lon)) return { country: null, region: 'unknown', entry: null };
  for (const entry of index) {
    if (!bboxContains(entry.bbox, lat, lon)) continue;
    if (!geometryContains(entry.feature.geometry, lat, lon)) continue;
    return {
      country: entry.iso || null,
      region: regionForContinent(entry.continent),
      entry,
    };
  }
  return { country: null, region: 'ocean', entry: null };
}

/** Localized country name through Intl, with the Natural Earth name as fallback. */
const displayNameCache = new Map();

export function countryName(iso, locale = 'en', fallback = '') {
  if (!iso || iso.length !== 2) return fallback;
  const key = `${locale || 'en'}:${iso}`;
  if (displayNameCache.has(key)) return displayNameCache.get(key);
  let name = fallback;
  try {
    if (typeof Intl.DisplayNames === 'function') {
      name = new Intl.DisplayNames([locale || 'en'], { type: 'region' }).of(iso) || fallback;
    }
  } catch {
    name = fallback;
  }
  displayNameCache.set(key, name);
  return name;
}

const COUNTRY_ALIASES = {
  US: ['usa', 'u.s.a.', 'u.s.', 'united states of america', 'america'],
  GB: ['uk', 'u.k.', 'britain', 'great britain', 'england', 'scotland', 'wales'],
  KR: ['korea', 'south korea', 'republic of korea', '한국', '대한민국', '남한'],
  KP: ['north korea', 'dprk', '조선', '북한'],
  AE: ['uae', 'u.a.e.'],
  CZ: ['czech republic'],
  TR: ['türkiye', 'turkiye'],
  RU: ['russian federation'],
  CD: ['drc', 'democratic republic of the congo', 'zaire'],
  CG: ['republic of the congo'],
  CI: ['ivory coast', "côte d'ivoire", 'cote d ivoire'],
  VA: ['vatican', 'holy see'],
  TW: ['taiwan', '대만'],
  MM: ['burma'],
  SZ: ['swaziland'],
  MK: ['macedonia'],
  TL: ['east timor'],
  CV: ['cape verde'],
  ST: ['são tomé and príncipe', 'sao tome and principe'],
  LA: ['laos'],
  SY: ['syria'],
  TZ: ['tanzania'],
  VE: ['venezuela'],
  BO: ['bolivia'],
  IR: ['iran', 'persia'],
  MD: ['moldova'],
  PS: ['palestine', 'palestinian territories'],
  XK: ['kosovo'],
};

const CITY_ALIASES = {
  seoul: ['서울'],
  tokyo: ['도쿄', '동경'],
  osaka: ['오사카'],
  kyoto: ['교토'],
  beijing: ['베이징', '북경'],
  shanghai: ['상하이', '상해'],
  'hong kong': ['홍콩'],
  singapore: ['싱가포르'],
  bangkok: ['방콕'],
  jakarta: ['자카르타'],
  manila: ['마닐라'],
  'new york': ['뉴욕', '뉴욕시'],
  'los angeles': ['로스앤젤레스', 'la'],
  'san francisco': ['샌프란시스코'],
  chicago: ['시카고'],
  toronto: ['토론토'],
  vancouver: ['밴쿠버'],
  'mexico city': ['멕시코시티'],
  'sao paulo': ['상파울루', '상파울로'],
  'rio de janeiro': ['리우데자네이루'],
  'buenos aires': ['부에노스아이레스'],
  lima: ['리마'],
  santiago: ['산티아고'],
  london: ['런던'],
  paris: ['파리'],
  berlin: ['베를린'],
  rome: ['로마'],
  madrid: ['마드리드'],
  barcelona: ['바르셀로나'],
  amsterdam: ['암스테르담'],
  moscow: ['모스크바'],
  istanbul: ['이스탄불'],
  cairo: ['카이로'],
  nairobi: ['나이로비'],
  'cape town': ['케이프타운'],
  johannesburg: ['요하네스버그'],
  mumbai: ['뭄바이', '봄베이'],
  delhi: ['델리'],
  'new delhi': ['뉴델리'],
  dubai: ['두바이'],
  sydney: ['시드니'],
  melbourne: ['멜버른'],
  auckland: ['오클랜드'],
  honolulu: ['호놀룰루'],
};

const FOLD_DIACRITICS = /[\u0300-\u036f]/g;

/** Lowercase, strip diacritics and collapse whitespace for matching. */
export function fold(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(FOLD_DIACRITICS, '')
    .toLowerCase()
    .replace(/[’']/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function matchScore(haystacks, query) {
  let best = -1;
  for (const raw of haystacks) {
    const value = fold(raw);
    if (!value) continue;
    let score = -1;
    if (value === query) score = 0;
    else if (value.startsWith(query)) score = 1;
    else if (value.split(/[\s,/]+/).some((word) => word.startsWith(query))) score = 2;
    else if (value.includes(query)) score = 3;
    if (score >= 0 && (best < 0 || score < best)) best = score;
  }
  return best;
}

function countryHaystack(entry, locale) {
  const localized = countryName(entry.iso, locale, entry.name);
  return [localized, entry.name, entry.iso, ...(COUNTRY_ALIASES[entry.iso] || [])];
}

/**
 * Searches countries, cities and the current events. Results are ordered by
 * match quality, then type (country, city, event), then name.
 */
export function searchPlaces(query, { countries = [], cities = [], events = [], locale = 'en', limit = 10, groupLabel = () => '' } = {}) {
  const q = fold(query);
  if (q.length < 1) return [];
  const results = [];
  const seenCountries = new Set();
  for (const entry of countries) {
    if (entry.iso && seenCountries.has(entry.iso)) continue;
    const score = matchScore(countryHaystack(entry, locale), q);
    if (score < 0) continue;
    if (entry.iso) seenCountries.add(entry.iso);
    const name = countryName(entry.iso, locale, entry.name);
    results.push({
      type: 'country',
      id: `country:${entry.iso || entry.name}`,
      name,
      detail: entry.continent || '',
      continent: entry.continent,
      iso: entry.iso,
      lat: entry.label ? entry.label[1] : entry.focusBbox ? (entry.focusBbox[1] + entry.focusBbox[3]) / 2 : null,
      lon: entry.label ? entry.label[0] : entry.focusBbox ? (entry.focusBbox[0] + entry.focusBbox[2]) / 2 : null,
      bbox: entry.focusBbox || entry.bbox,
      score,
    });
  }
  for (const city of cities) {
    const aliases = CITY_ALIASES[fold(city.name)] || [];
    const score = matchScore([city.name, city.country ? countryName(city.country, locale, '') : '', ...aliases], q);
    if (score < 0) continue;
    results.push({
      type: 'city',
      id: `city:${city.name}:${city.country}:${city.lat}:${city.lon}`,
      name: city.name,
      detail: countryName(city.country, locale, ''),
      lat: city.lat,
      lon: city.lon,
      score: score + 0.1,
    });
  }
  const seenEvents = new Set();
  for (const event of events) {
    if (!event || seenEvents.has(event.key)) continue;
    const score = matchScore(
      [event.title, event.place, event.rawCategory, groupLabel(event.group), ...(event.categories || []).map((category) => category.title)],
      q,
    );
    if (score < 0) continue;
    seenEvents.add(event.key);
    results.push({
      type: 'event',
      id: event.key,
      event,
      name: event.title || event.place || groupLabel(event.group) || '',
      detail: event.place || groupLabel(event.group) || '',
      lat: event.lat,
      lon: event.lon,
      bbox: event.bbox,
      score: score + 0.2,
    });
  }
  const typeOrder = { country: 0, city: 1, event: 2 };
  results.sort((a, b) => a.score - b.score || typeOrder[a.type] - typeOrder[b.type] || a.name.localeCompare(b.name, locale));
  return results.slice(0, limit);
}

/** Normalizes a MapLibre bounds object into plain numbers. */
export function boundsFromMap(map, { antimeridian = true } = {}) {
  if (!map || typeof map.getBounds !== 'function') return null;
  const bounds = map.getBounds();
  if (!bounds) return null;
  let west = bounds.getWest();
  let east = bounds.getEast();
  const south = bounds.getSouth();
  const north = bounds.getNorth();
  if (![west, south, east, north].every(isFiniteNumber)) return null;
  if (antimeridian) {
    west = Math.max(-180, Math.min(180, west));
    east = Math.max(-180, Math.min(180, east));
  }
  if (north - south >= 170) return { west: -180, south: -85, east: 180, north: 85, world: true };
  return { west, south, east, north, world: false };
}

/** True when a viewport is zoomed out enough to describe the whole world. */
export function isWorldView(bounds) {
  return Boolean(bounds && (bounds.world || bounds.east - bounds.west >= 350));
}

/** The point to fly to for an event: its coordinates, else a polygon centre. */
export function eventFocus(event) {
  if (!event) return null;
  if (isFiniteNumber(event.lat) && isFiniteNumber(event.lon)) return { lat: event.lat, lon: event.lon };
  if (event.bbox && event.bbox.every(isFiniteNumber)) {
    return { lat: (event.bbox[1] + event.bbox[3]) / 2, lon: (event.bbox[0] + event.bbox[2]) / 2 };
  }
  return null;
}

/** A MapLibre-friendly bounds array for an event, or null. */
export function eventBounds(event) {
  if (!event) return null;
  if (event.bbox && event.bbox.every(isFiniteNumber)) {
    const [west, south, east, north] = event.bbox;
    if (east - west < 0.001 && north - south < 0.001) {
      return [[west - 0.5, south - 0.5], [east + 0.5, north + 0.5]];
    }
    return [[west, south], [east, north]];
  }
  if (isFiniteNumber(event.lat) && isFiniteNumber(event.lon)) {
    return [[event.lon - 0.5, event.lat - 0.5], [event.lon + 0.5, event.lat + 0.5]];
  }
  return null;
}

/** Haversine distance in km, used only to name a saved view's scale. */
export function distanceKm(a, b) {
  if (!a || !b) return null;
  const toRad = (value) => (value * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLon = toRad(b.lon - a.lon);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Approximate span of a viewport in degrees, for labels and saved views. */
export function viewSpan(bounds) {
  if (!bounds) return { lon: 360, lat: 180 };
  return {
    lon: bounds.east >= bounds.west ? bounds.east - bounds.west : bounds.east + 360 - bounds.west,
    lat: bounds.north - bounds.south,
  };
}
