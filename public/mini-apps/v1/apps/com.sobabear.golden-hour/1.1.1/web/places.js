/**
 * Offline place search and the time zone of any point. Pure: no DOM, no network.
 *
 * The gazetteer (data/places.json) is Natural Earth's populated places, public domain:
 * about 6,000 cities and towns with their IANA time zone. Searching it needs no network
 * and no geocoding service, and the nearest place gives a tapped point its time zone.
 */
import { isValidZone, nauticalZone } from './tz.js';

const EARTH_RADIUS_KM = 6371;
const RAD = Math.PI / 180;

/** Normalizes the bundled file into place objects. */
export function loadPlaces(data) {
  if (!data || !Array.isArray(data.rows) || !Array.isArray(data.zones)) return [];
  return data.rows.map(([name, nameKo, region, country, lat, lon, zone, population]) => ({
    name,
    nameKo: nameKo || '',
    region: region || '',
    country: country || '',
    lat,
    lon,
    zone: data.zones[zone],
    population: population || 0,
    folded: fold(`${name} ${nameKo || ''}`),
  }));
}

/** Lower case without accents, so "sao paulo" finds "São Paulo". Hangul is kept as is. */
export function fold(text) {
  return String(text || '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    // Letters NFD does not split into a base letter and an accent.
    .replace(/[øœæßłđþı]/g, (c) => ({ ø: 'o', œ: 'oe', æ: 'ae', ß: 'ss', ł: 'l', đ: 'd', þ: 'th', ı: 'i' })[c])
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

/**
 * Places whose name starts with the query (best), then whose words start with it, then that
 * contain it; bigger places first within each group. "Paris, US" narrows by region or country.
 */
export function searchPlaces(places, query, limit = 12) {
  const [namePart, ...rest] = String(query || '').split(',');
  const q = fold(namePart);
  const qualifier = fold(rest.join(' '));
  if (!q) return [];
  const scored = [];
  for (const place of places) {
    const index = place.folded.indexOf(q);
    if (index < 0) continue;
    if (qualifier && !fold(`${place.region} ${place.country}`).includes(qualifier)) continue;
    const rank = index === 0 ? 0 : place.folded[index - 1] === ' ' ? 1 : 2;
    scored.push({ place, rank });
  }
  scored.sort((a, b) => a.rank - b.rank || b.place.population - a.place.population);
  return scored.slice(0, limit).map((entry) => entry.place);
}

/** Great-circle distance in km. */
export function distanceKm(lat1, lon1, lat2, lon2) {
  const dLat = (lat2 - lat1) * RAD;
  const dLon = (lon2 - lon1) * RAD;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * RAD) * Math.cos(lat2 * RAD) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(a)));
}

/** The nearest place and its distance, or null when there are none. */
export function nearestPlace(places, lat, lon) {
  let best = null;
  let bestKm = Infinity;
  for (const place of places) {
    // Cheap reject before the trigonometry: a degree of latitude is ~111 km.
    if (Math.abs(place.lat - lat) * 111 > bestKm) continue;
    const km = distanceKm(lat, lon, place.lat, place.lon);
    if (km < bestKm) {
      best = place;
      bestKm = km;
    }
  }
  return best ? { place: best, km: bestKm } : null;
}

/** How far a point may be from the nearest known place and still take its time zone. */
export const ZONE_RADIUS_KM = 500;

/**
 * The time zone for a point: the nearest place's within ZONE_RADIUS_KM, otherwise the
 * nautical zone for the longitude (open ocean, Antarctica). `source` says which, so the
 * app can tell the person the zone is a guess they can change.
 */
export function zoneForPoint(places, lat, lon) {
  const nearest = nearestPlace(places, lat, lon);
  if (nearest && nearest.km <= ZONE_RADIUS_KM && isValidZone(nearest.place.zone)) {
    return { zone: nearest.place.zone, source: 'nearest', near: nearest.place, km: nearest.km };
  }
  return { zone: nauticalZone(lon), source: 'longitude', near: nearest ? nearest.place : null, km: nearest ? nearest.km : null };
}

/** The biggest place in a zone, for a first-launch default from the device's own zone. */
export function placeInZone(places, zone) {
  let best = null;
  for (const place of places) if (place.zone === zone && (!best || place.population > best.population)) best = place;
  return best;
}

/** Wraps a longitude into [-180, 180) and clamps a latitude into [-90, 90]. */
export function normalizeCoordinates(lat, lon) {
  const la = Number(lat);
  const lo = Number(lon);
  if (!Number.isFinite(la) || !Number.isFinite(lo)) return null;
  if (la < -90 || la > 90) return null;
  return { lat: la, lon: lo >= -180 && lo < 180 ? lo : ((((lo + 180) % 360) + 360) % 360) - 180 };
}

/**
 * Coordinates typed by a person: "37.5665, 126.978", "37.5665 126.978",
 * "37.5665N 126.978E", "33.87 S, 151.21 E". Returns null when it is not a coordinate pair.
 */
export function parseCoordinates(text) {
  const match = /^\s*(-?\d+(?:\.\d+)?)\s*°?\s*([NS])?\s*[,;\s]\s*(-?\d+(?:\.\d+)?)\s*°?\s*([EW])?\s*$/i.exec(String(text || ''));
  if (!match) return null;
  let lat = Number(match[1]);
  let lon = Number(match[3]);
  if (match[2] && match[2].toUpperCase() === 'S') lat = -Math.abs(lat);
  if (match[4] && match[4].toUpperCase() === 'W') lon = -Math.abs(lon);
  if (Math.abs(lon) > 180) return null;
  return normalizeCoordinates(lat, lon);
}

/** "37.567° N, 126.978° E" */
export function formatCoordinates(lat, lon, digits = 3) {
  const ns = lat >= 0 ? 'N' : 'S';
  const ew = lon >= 0 ? 'E' : 'W';
  return `${Math.abs(lat).toFixed(digits)}° ${ns}, ${Math.abs(lon).toFixed(digits)}° ${ew}`;
}
