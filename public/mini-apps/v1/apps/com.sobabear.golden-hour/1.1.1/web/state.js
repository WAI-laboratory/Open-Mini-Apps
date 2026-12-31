/**
 * What Golden Hour keeps on the device, and the one call that asks for the device's location.
 * Pure apart from the injected store and geolocation objects, so Jest can test both.
 *
 * Stored keys (IndexedDB through kit/store.js):
 *   location   the place being planned for
 *   favorites  saved shooting locations, newest first
 *   settings   { preset }: which golden/blue hour definition to use
 */
import { PRESETS } from './astro.js';
import { isValidZone } from './tz.js';
import { distanceKm, normalizeCoordinates } from './places.js';

export const STORE_KEYS = ['location', 'favorites', 'settings'];
export const MAX_FAVORITES = 40;
const SOURCES = ['search', 'gps', 'map', 'manual', 'default'];

/** A location as stored, or null if `value` is not one. */
export function normalizeLocation(value) {
  if (!value || typeof value !== 'object') return null;
  const coords = normalizeCoordinates(value.lat, value.lon);
  if (!coords || !isValidZone(value.zone)) return null;
  return {
    name: typeof value.name === 'string' ? value.name.slice(0, 120) : '',
    region: typeof value.region === 'string' ? value.region.slice(0, 120) : '',
    country: typeof value.country === 'string' ? value.country.slice(0, 80) : '',
    lat: Math.round(coords.lat * 1e5) / 1e5,
    lon: Math.round(coords.lon * 1e5) / 1e5,
    zone: value.zone,
    source: SOURCES.includes(value.source) ? value.source : 'manual',
  };
}

/** Two locations closer than 100 m are the same spot. */
export function sameSpot(a, b) {
  return Boolean(a && b) && distanceKm(a.lat, a.lon, b.lat, b.lon) < 0.1;
}

export function normalizeFavorites(value) {
  if (!Array.isArray(value)) return [];
  const out = [];
  for (const item of value) {
    const location = normalizeLocation(item);
    if (location && !out.some((other) => sameSpot(other, location))) out.push(location);
    if (out.length >= MAX_FAVORITES) break;
  }
  return out;
}

export function isFavorite(favorites, location) {
  return favorites.some((item) => sameSpot(item, location));
}

/** Adds the location (first) or removes it; returns a new list. */
export function toggleFavorite(favorites, location) {
  if (isFavorite(favorites, location)) return favorites.filter((item) => !sameSpot(item, location));
  const normalized = normalizeLocation(location);
  return normalized ? [normalized, ...favorites].slice(0, MAX_FAVORITES) : favorites;
}

export function renameFavorite(favorites, location, name) {
  return favorites.map((item) => (sameSpot(item, location) ? { ...item, name: String(name).trim().slice(0, 120) || item.name } : item));
}

export const DEFAULT_SETTINGS = Object.freeze({ preset: 'photo' });

export function normalizeSettings(value) {
  const preset = value && Object.hasOwn(PRESETS, value.preset) ? value.preset : DEFAULT_SETTINGS.preset;
  return { preset };
}

/** Reads everything, repairing anything malformed instead of failing. */
export async function loadState(store) {
  const [location, favorites, settings] = await Promise.all(STORE_KEYS.map((key) => store.get(key).catch(() => undefined)));
  return {
    location: normalizeLocation(location),
    favorites: normalizeFavorites(favorites),
    settings: normalizeSettings(settings),
  };
}

export async function saveState(store, key, value) {
  if (!STORE_KEYS.includes(key)) throw new Error(`Unknown key ${key}`);
  await store.set(key, value);
}

// MARK: - Device location

export class LocationError extends Error {
  /** @param {'unsupported'|'denied'|'unavailable'|'timeout'} code */
  constructor(code) {
    super(code);
    this.name = 'LocationError';
    this.code = code;
  }
}

/**
 * Asks the device for its position once. Called only from a tap on "Use my location", so
 * the permission prompt appears when the person asked for it and never at launch.
 * @param {Geolocation | undefined} geolocation navigator.geolocation
 * @returns {Promise<{lat: number, lon: number, accuracy: number}>}
 */
export function locate(geolocation, { timeout = 15000 } = {}) {
  return new Promise((resolve, reject) => {
    if (!geolocation || typeof geolocation.getCurrentPosition !== 'function') {
      reject(new LocationError('unsupported'));
      return;
    }
    try {
      geolocation.getCurrentPosition(
        (position) => {
          const coords = normalizeCoordinates(position?.coords?.latitude, position?.coords?.longitude);
          if (!coords) reject(new LocationError('unavailable'));
          else resolve({ ...coords, accuracy: Number(position.coords.accuracy) || 0 });
        },
        (error) => {
          // GeolocationPositionError: 1 PERMISSION_DENIED, 2 POSITION_UNAVAILABLE, 3 TIMEOUT
          const code = error?.code === 1 ? 'denied' : error?.code === 3 ? 'timeout' : 'unavailable';
          reject(new LocationError(code));
        },
        { enableHighAccuracy: false, timeout, maximumAge: 10 * 60 * 1000 },
      );
    } catch {
      // Some WebViews throw synchronously when the host has no location permission at all.
      reject(new LocationError('denied'));
    }
  });
}
