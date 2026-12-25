/**
 * Build Map Quiz capitals from Natural Earth populated places + Golden Hour
 * place names. Downloads the Natural Earth file into /tmp/map-quiz, never
 * into the repository.
 *
 * Usage: node apps/map-quiz/scripts/build-capitals.mjs
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, '../../..');
const APP = path.join(REPO, 'apps/map-quiz');
const COUNTRIES_FILE = path.join(APP, 'src/data/countries.json');
const PLACES_FILE = path.join(REPO, 'apps/golden-hour/src/data/places.json');
const OUT_FILE = path.join(APP, 'src/data/capitals.json');
const TMP_DIR = '/tmp/map-quiz';
const SOURCE_URL =
  'https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_110m_populated_places_simple.geojson';

/** Territories and disputed areas kept off the question list (drawn muted on the map). */
const EXCLUDED = new Set(['EH', 'FK', 'GL', 'PR', 'PS', 'NC', 'XK']);

/** Countries with several Natural Earth capitals: pick the quiz's conventional answer. */
const PREFERRED = {
  ZA: 'Pretoria',
  BO: 'Sucre',
  CI: 'Yamoussoukro',
  MM: 'Naypyidaw',
};

/** Korean names the 40 km Golden Hour match could not find (checked by the spike review). */
const KO_FALLBACK = {
  RU: '모스크바',
  YE: '사나',
  LY: '트리폴리',
};

/** English answers corrected in review. Every key here is a review override. */
const EN_OVERRIDES = {
  BJ: 'Porto-Novo',
  CO: 'Bogotá',
  DK: 'Copenhagen',
  KZ: 'Astana',
  LK: 'Sri Jayawardenepura Kotte',
  TZ: 'Dodoma',
};

/** Korean answers corrected in review. Every key here is a review override. */
const KO_OVERRIDES = {
  BE: '브뤼셀',
  BJ: '포르토노보',
  CN: '베이징',
  GT: '과테말라시티',
  KP: '평양',
  KW: '쿠웨이트시티',
  KZ: '아스타나',
  LK: '스리자야와르데네푸라코테',
  SY: '다마스쿠스',
  TW: '타이베이',
  TZ: '도도마',
  UA: '키이우',
};

function haversineKm(lat1, lon1, lat2, lon2) {
  const toRad = (value) => (value * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function cleanKo(value) {
  return value
    .replace(/도쿄도$/, '도쿄')
    .replace(/특별시$/, '')
    .replace(/광역시$/, '');
}

async function downloadSource() {
  fs.mkdirSync(TMP_DIR, { recursive: true });
  const target = path.join(TMP_DIR, 'ne_110m_populated_places_simple.geojson');
  const response = await fetch(SOURCE_URL, {
    headers: { 'User-Agent': 'OpenMiniApps-MapQuiz/1.0 (+https://sobabear.com)' },
  });
  if (!response.ok) throw new Error(`Natural Earth download failed: HTTP ${response.status}`);
  const bytes = Buffer.from(await response.arrayBuffer());
  fs.writeFileSync(target, bytes);
  console.log(`downloaded ${SOURCE_URL} → ${target} (${bytes.length} bytes)`);
  return JSON.parse(bytes.toString('utf8'));
}

async function main() {
  const countries = JSON.parse(fs.readFileSync(COUNTRIES_FILE, 'utf8'));
  const targetIsos = [];
  for (const feature of countries.features) {
    const props = feature.properties || {};
    const iso = props.iso;
    if (!iso || EXCLUDED.has(iso) || targetIsos.includes(iso)) continue;
    if (props.continent === 'Antarctica' || props.continent === 'Seven seas (open ocean)') continue;
    if (props.name === 'Antarctica' || props.name === 'French Southern and Antarctic Lands') continue;
    targetIsos.push(iso);
  }
  targetIsos.sort();
  console.log(`target countries: ${targetIsos.length}`);
  if (targetIsos.length !== 166) throw new Error(`Expected 166 target countries, got ${targetIsos.length}`);

  const places = JSON.parse(fs.readFileSync(PLACES_FILE, 'utf8'));
  if (!Array.isArray(places.rows)) throw new Error('places.json has no rows');
  const goldenRows = places.rows;

  const source = await downloadSource();
  const capitalsByIso = new Map();
  for (const feature of source.features) {
    const p = feature.properties || {};
    if (p.featurecla !== 'Admin-0 capital' && p.adm0cap !== 1) continue;
    const iso = String(p.iso_a2 || '').toUpperCase();
    if (!iso || iso === '-99') continue;
    if (!capitalsByIso.has(iso)) capitalsByIso.set(iso, []);
    capitalsByIso.get(iso).push(p);
  }

  const result = {};
  const missing = [];
  const unmatchedKo = [];
  const usedFallback = [];
  const usedEnOverrides = [];
  const usedKoOverrides = [];
  for (const iso of targetIsos) {
    const pool = capitalsByIso.get(iso) || [];
    let chosen;
    if (PREFERRED[iso]) {
      chosen = pool.find((p) => p.name === PREFERRED[iso]);
      if (!chosen) throw new Error(`Preferred capital ${PREFERRED[iso]} not found for ${iso}`);
    } else {
      chosen = pool.find((p) => p.featurecla === 'Admin-0 capital') || pool[0];
    }
    if (!chosen) {
      missing.push(iso);
      continue;
    }
    let en = String(chosen.name || '').replace(/\s+/g, ' ').trim();
    if (Object.hasOwn(EN_OVERRIDES, iso)) {
      en = EN_OVERRIDES[iso];
      usedEnOverrides.push(iso);
    }
    const lat = Number(chosen.latitude);
    const lon = Number(chosen.longitude);

    let ko = '';
    if (Object.hasOwn(KO_OVERRIDES, iso)) {
      ko = KO_OVERRIDES[iso];
      usedKoOverrides.push(iso);
    } else {
      let bestName = '';
      let bestKm = Infinity;
      for (const row of goldenRows) {
        if (row[3] !== iso || !row[1]) continue;
        const rowLat = Number(row[4]);
        const rowLon = Number(row[5]);
        if (!Number.isFinite(rowLat) || !Number.isFinite(rowLon)) continue;
        const km = haversineKm(lat, lon, rowLat, rowLon);
        if (km <= 40 && km < bestKm) {
          bestKm = km;
          bestName = row[1];
        }
      }
      if (bestName) ko = cleanKo(String(bestName).trim());
      else if (Object.hasOwn(KO_FALLBACK, iso)) {
        ko = KO_FALLBACK[iso];
        usedFallback.push(iso);
      } else {
        unmatchedKo.push(`${iso} (${en})`);
      }
    }

    if (!en || !ko) {
      unmatchedKo.push(`${iso} (${en || 'no en'} / ${ko || 'no ko'})`);
      continue;
    }
    result[iso] = { en, ko };
  }

  if (missing.length) throw new Error(`No capital found for: ${missing.join(', ')}`);
  if (unmatchedKo.length) throw new Error(`No Korean name found for: ${unmatchedKo.join(', ')}`);
  if (Object.keys(result).length !== 166) {
    throw new Error(`Expected 166 capitals, got ${Object.keys(result).length}`);
  }

  const ordered = Object.fromEntries(Object.keys(result).sort().map((iso) => [iso, result[iso]]));
  fs.writeFileSync(OUT_FILE, `${JSON.stringify(ordered, null, 2)}\n`);
  console.log(`wrote ${path.relative(REPO, OUT_FILE)} (${Object.keys(ordered).length} capitals)`);
  console.log(`fallback Korean names: ${usedFallback.join(', ') || 'none'}`);
  console.log(`en overrides: ${usedEnOverrides.join(', ') || 'none'}`);
  console.log(`ko overrides: ${usedKoOverrides.join(', ') || 'none'}`);
  for (const iso of Object.keys(ordered)) {
    const mark = usedEnOverrides.includes(iso)
      ? ' *EN_OVERRIDE'
      : usedKoOverrides.includes(iso)
        ? ' *KO_OVERRIDE'
        : '';
    console.log(`${iso}\t${ordered[iso].en}\t${ordered[iso].ko}${mark}`);
  }
}

main().catch((error) => {
  console.error(`STOP: ${error.message}`);
  process.exit(1);
});
