const endpoint = 'https://api.openverse.org/v1/audio/';
const previewOrigin = 'https://cdn.freesound.org';
const previewPath = /^\/previews\/\d+\/\d+_\d+-(?:hq|lq)\.mp3$/;
const licenses = ['cc0', 'pdm', 'by', 'by-sa', 'by-nc', 'by-nc-sa', 'by-nd', 'by-nc-nd'];
const aliases = new Map([
  ['비', 'rain'], ['비 소리', 'rain'], ['빗 소리', 'rain'], ['빗소리', 'rain'],
  ['문닫는소리', 'door closing'], ['문 닫는 소리', 'door closing'], ['문 닫기', 'door closing'],
  ['발걸음', 'footsteps'], ['발소리', 'footsteps'], ['발자국 소리', 'footsteps'],
  ['파도', 'ocean waves'], ['파도 소리', 'ocean waves'], ['파도소리', 'ocean waves'],
  ['새소리', 'birds chirping'], ['새 소리', 'birds chirping'],
]);
export const MAX_QUERY = 80;
export const PAGE_SIZE = 12;
export const MAX_PREVIEW_BYTES = 6 * 1024 * 1024;
export const FILTERS = {
  all: licenses.join(','),
  public: 'cc0,pdm',
  by: 'by',
  'by-sa': 'by-sa',
  'by-nc': 'by-nc',
  'by-nc-sa': 'by-nc-sa',
  'by-nd': 'by-nd',
  'by-nc-nd': 'by-nc-nd',
};

export function normalizeQuery(value) {
  const query = value.normalize('NFC').trim().replace(/\s+/g, ' ').slice(0, MAX_QUERY);
  return aliases.get(query) || query;
}

export function searchUrl(query, filter, page = 1) {
  const url = new URL(endpoint);
  url.search = new URLSearchParams({
    q: normalizeQuery(query),
    source: 'freesound',
    license: FILTERS[filter],
    page_size: String(PAGE_SIZE),
    page: String(page),
  });
  return url.href;
}

export function resultKey(query, filter) {
  return JSON.stringify([normalizeQuery(query).toLowerCase(), filter]);
}

function httpsUrl(value) {
  if (typeof value !== 'string' || value.length > 1500) return null;
  try {
    const url = new URL(value);
    if (url.protocol === 'https:' && !url.username && !url.password) return url;
  } catch {
    // Unusable source URL.
  }
  return null;
}

function previewUrl(value, filesize) {
  const url = httpsUrl(value);
  if (url?.origin !== previewOrigin || !previewPath.test(url.pathname) || filesize > MAX_PREVIEW_BYTES) return '';
  return previewOrigin + url.pathname;
}

export function licenseLabel(code, version) {
  const label = code === 'cc0' ? 'CC0' : code === 'pdm' ? 'PDM' : `CC ${code.toUpperCase()}`;
  return version ? `${label} ${version}` : label;
}

function licenseUrl(code, version) {
  if (!version) return '';
  if (code === 'pdm') return `https://creativecommons.org/publicdomain/mark/${version}/`;
  if (code === 'cc0') return `https://creativecommons.org/publicdomain/zero/${version}/`;
  return `https://creativecommons.org/licenses/${code}/${version}/`;
}

function normalizeResult(row, allowed) {
  if (!row || row.mature || row.unstable__sensitivity?.length || !allowed.includes(row.license)) return null;
  if (row.category && row.category !== 'sound_effect') return null;
  if (typeof row.id !== 'string' || !row.id.trim()) return null;
  const source = httpsUrl(row.foreign_landing_url);
  if (!source) return null;
  const version = /^(?:1\.0|2\.0|2\.5|3\.0|4\.0)$/.test(row.license_version) ? row.license_version : '';
  const officialLicense = httpsUrl(row.license_url);
  const terms = officialLicense?.hostname === 'creativecommons.org' ? officialLicense.href : licenseUrl(row.license, version);
  return {
    id: row.id,
    title: typeof row.title === 'string' ? row.title.trim().slice(0, 240) : '',
    creator: typeof row.creator === 'string' ? row.creator.trim().slice(0, 120) : '',
    attribution: typeof row.attribution === 'string' ? row.attribution.trim().slice(0, 4000) : '',
    license: row.license,
    licenseLabel: licenseLabel(row.license, version),
    licenseUrl: terms,
    sourceUrl: source.href,
    previewUrl: previewUrl(row.url, row.filesize),
    duration: Number.isFinite(row.duration) && row.duration > 0 ? row.duration : null,
  };
}

export function normalizePage(data, filter, page) {
  if (!Array.isArray(data?.results)) throw new Error('Invalid sound search response');
  const allowed = FILTERS[filter].split(',');
  const results = data.results.slice(0, PAGE_SIZE).map((row) => normalizeResult(row, allowed)).filter(Boolean);
  return { results: appendResults([], results), hasMore: Number.isSafeInteger(data.page_count) && page < data.page_count };
}

export function appendResults(previous, next) {
  const merged = new Map(previous.map((sound) => [sound.id, sound]));
  for (const sound of next) {
    if (!merged.has(sound.id)) merged.set(sound.id, sound);
  }
  return [...merged.values()];
}

export function attributionText(sound, fallback) {
  const credit = sound.attribution || [fallback, sound.licenseLabel, sound.licenseUrl].filter(Boolean).join(' · ');
  return credit.includes(sound.sourceUrl) ? credit : `${credit}\n${sound.sourceUrl}`;
}

export function durationLabel(milliseconds) {
  if (milliseconds === null) return '';
  const seconds = Math.round(milliseconds / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}
