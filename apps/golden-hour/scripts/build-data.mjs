#!/usr/bin/env node
/**
 * Rebuilds Golden Hour's bundled map and place data. Not packaged; the app never runs it.
 *
 * Sources: Natural Earth (public domain, https://www.naturalearthdata.com/about/terms-of-use/)
 *   - ne_10m_populated_places: names, coordinates, IANA time zones (offline city search and
 *     the time zone of a point picked on the map)
 *   - ne_50m_land: the land the map draws
 *   - ne_110m_admin_0_boundary_lines_land: country borders
 *
 * Run from the repository root: node apps/golden-hour/scripts/build-data.mjs
 * Requires Node 18+ (fetch). Writes apps/golden-hour/src/data/{places,land,borders}.json.
 */
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DATA = path.join(ROOT, 'src', 'data');
const NE = 'https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson';

async function load(name) {
  const response = await fetch(`${NE}/${name}.geojson`);
  if (!response.ok) throw new Error(`${name}: HTTP ${response.status}`);
  return response.json();
}

const round = (value, places) => {
  if (Array.isArray(value)) return value.map((item) => round(item, places));
  const scale = 10 ** places;
  return Math.round(value * scale) / scale;
};

async function write(name, value) {
  const file = path.join(DATA, name);
  const text = JSON.stringify(value);
  await writeFile(file, text);
  console.log(`${path.relative(ROOT, file)}  ${(text.length / 1024).toFixed(1)} KiB`);
}

function validZone(zone) {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}

async function places() {
  const source = await load('ne_10m_populated_places');
  const zones = [];
  const zoneIndex = new Map();
  const rows = [];
  for (const feature of source.features) {
    const p = feature.properties;
    if (!p.TIMEZONE || !validZone(p.TIMEZONE)) continue;
    if (!zoneIndex.has(p.TIMEZONE)) {
      zoneIndex.set(p.TIMEZONE, zones.length);
      zones.push(p.TIMEZONE);
    }
    const name = p.NAME_EN || p.NAME;
    const country = /^[A-Z]{2}$/.test(p.ISO_A2) ? p.ISO_A2 : p.ADM0NAME || '';
    rows.push([
      name,
      p.NAME_KO && p.NAME_KO !== name ? p.NAME_KO : '',
      p.ADM1NAME || '',
      country,
      round(p.LATITUDE, 3),
      round(p.LONGITUDE, 3),
      zoneIndex.get(p.TIMEZONE),
      Math.max(0, Math.round(p.POP_MAX || 0)),
    ]);
  }
  // Biggest first, so search results and nearest-city ties favor well-known places.
  rows.sort((a, b) => b[7] - a[7]);
  await write('places.json', {
    source: 'Natural Earth 10m populated places (public domain)',
    fields: ['name', 'nameKo', 'region', 'country', 'lat', 'lon', 'zone', 'population'],
    zones,
    rows,
  });
}

async function shapes(name, file, type) {
  const source = await load(name);
  const features = source.features
    .filter((feature) => feature.geometry && feature.geometry.type.endsWith(type))
    .map((feature) => ({
      type: 'Feature',
      properties: {},
      geometry: { type: feature.geometry.type, coordinates: round(feature.geometry.coordinates, 2) },
    }));
  await write(file, { type: 'FeatureCollection', features });
}

await mkdir(DATA, { recursive: true });
await places();
await shapes('ne_50m_land', 'land.json', 'Polygon');
await shapes('ne_110m_admin_0_boundary_lines_land', 'borders.json', 'LineString');
