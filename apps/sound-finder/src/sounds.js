const endpoint = 'https://api.openverse.org/v1/audio/';
const previewOrigin = 'https://cdn.freesound.org';
const previewPath = /^\/previews\/\d+\/\d+_\d+-(?:hq|lq)\.mp3$/;
const licenses = [
  'cc0', 'pdm', 'by', 'by-sa', 'by-nc', 'by-nc-sa', 'by-nd', 'by-nc-nd',
  'sampling+', 'nc-sampling+',
];
const aliases = new Map([
  ['비', 'rain'], ['비 소리', 'rain'], ['빗 소리', 'rain'], ['빗소리', 'rain'],
  ['문닫는소리', 'door closing'], ['문 닫는 소리', 'door closing'], ['문 닫기', 'door closing'],
  ['발걸음', 'footsteps'], ['발소리', 'footsteps'], ['발자국 소리', 'footsteps'],
  ['파도', 'ocean waves'], ['파도 소리', 'ocean waves'], ['파도소리', 'ocean waves'],
  ['새소리', 'birds chirping'], ['새 소리', 'birds chirping'],
  ['바람', 'wind'], ['바람 소리', 'wind'],
  ['천둥', 'thunder'], ['천둥 소리', 'thunder'],
  ['개', 'dog bark'], ['개 짖는 소리', 'dog bark'],
  ['고양이', 'cat meow'], ['고양이 소리', 'cat meow'],
  ['키보드', 'keyboard typing'], ['타이핑', 'typing'],
  ['카메라', 'camera shutter'], ['셔터', 'camera shutter'],
  ['시계', 'clock ticking'], ['시계 소리', 'clock ticking'],
  ['종', 'bell'], ['종소리', 'bell'],
  ['폭발', 'explosion'], ['폭발음', 'explosion'],
  ['자동차', 'car'], ['기차', 'train'],
  ['물', 'water'], ['물소리', 'water'],
  ['불', 'fire'], ['불소리', 'fire'],
  ['군중', 'crowd'], ['웃음', 'laughter'], ['웃음소리', 'laughter'],
  ['박수', 'applause'], ['박수 소리', 'applause'],
  ['휙', 'whoosh'], ['휙 소리', 'whoosh'],
  ['클릭', 'click'], ['클릭 소리', 'click'],
  ['책장', 'page turn'], ['책장 넘기는 소리', 'page turn'],
  ['알림', 'notification'], ['알림음', 'notification'],
  ['알람', 'alarm'], ['알람 소리', 'alarm'],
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
  if (url?.origin !== previewOrigin || !previewPath.test(url.pathname)) return '';
  // Freesound keeps an HQ and an LQ preview for every sound. Use the smaller
  // file when the HQ preview is above the in-memory cap, so long recordings
  // still get a preview instead of no button at all.
  const path = Number(filesize) > MAX_PREVIEW_BYTES
    ? url.pathname.replace(/-hq\.mp3$/, '-lq.mp3')
    : url.pathname;
  return previewOrigin + path;
}

const licenseNames = {
  cc0: 'CC0',
  pdm: 'PDM',
  'sampling+': 'CC Sampling+',
  'nc-sampling+': 'CC NC Sampling+',
};

export function licenseLabel(code, version) {
  const label = licenseNames[code] || `CC ${code.toUpperCase()}`;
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
  const version = typeof row.license_version === 'string' && /^\d{1,2}\.\d{1,2}$/.test(row.license_version)
    ? row.license_version
    : '';
  const officialLicense = httpsUrl(row.license_url);
  const terms = officialLicense?.hostname === 'creativecommons.org' ? officialLicense.href : licenseUrl(row.license, version);
  return {
    id: row.id,
    title: typeof row.title === 'string' ? row.title.trim().slice(0, 240) : '',
    creator: typeof row.creator === 'string' ? row.creator.trim().slice(0, 120) : '',
    attribution: typeof row.attribution === 'string' ? row.attribution.trim().slice(0, 4000) : '',
    license: row.license,
    licenseVersion: version,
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
  const total = Number.isSafeInteger(data.result_count) && data.result_count >= 0 ? data.result_count : null;
  return {
    results: appendResults([], results),
    hasMore: Number.isSafeInteger(data.page_count) && page < data.page_count,
    total,
  };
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
  if (!Number.isFinite(milliseconds) || milliseconds < 0) return '';
  const total = Math.round(milliseconds / 1000);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  if (hours) return `${hours}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
}

function cleanStoredResult(value) {
  if (!value || typeof value !== 'object') return null;
  if (typeof value.id !== 'string' || !value.id.trim()) return null;
  if (typeof value.license !== 'string' || !licenses.includes(value.license)) return null;
  const source = httpsUrl(value.sourceUrl);
  if (!source) return null;
  const version = typeof value.licenseVersion === 'string' && /^\d{1,2}\.\d{1,2}$/.test(value.licenseVersion)
    ? value.licenseVersion
    : '';
  const officialLicense = httpsUrl(value.licenseUrl);
  return {
    id: value.id.slice(0, 200),
    title: typeof value.title === 'string' ? value.title.trim().slice(0, 240) : '',
    creator: typeof value.creator === 'string' ? value.creator.trim().slice(0, 120) : '',
    attribution: typeof value.attribution === 'string' ? value.attribution.trim().slice(0, 4000) : '',
    license: value.license,
    licenseVersion: version,
    licenseLabel: licenseLabel(value.license, version),
    licenseUrl: officialLicense?.hostname === 'creativecommons.org' ? officialLicense.href : licenseUrl(value.license, version),
    sourceUrl: source.href,
    previewUrl: typeof value.previewUrl === 'string' ? previewUrl(value.previewUrl, 0) : '',
    duration: Number.isFinite(value.duration) && value.duration > 0 ? value.duration : null,
  };
}

/** Validates IndexedDB data written by an older or damaged app version. */
export function sanitizeRecent(value, limit = 8) {
  if (!Array.isArray(value) || limit <= 0) return [];
  const seen = new Set();
  const recent = [];
  for (const item of value) {
    if (!item || typeof item !== 'object') continue;
    const query = typeof item.query === 'string'
      ? item.query.trim().replace(/\s+/g, ' ').slice(0, MAX_QUERY)
      : '';
    const filter = typeof item.filter === 'string' && FILTERS[item.filter] ? item.filter : '';
    if (!query || !filter || !Array.isArray(item.results)) continue;
    const key = resultKey(query, filter);
    if (seen.has(key)) continue;
    const results = [];
    const ids = new Set();
    for (const candidate of item.results) {
      const result = cleanStoredResult(candidate);
      if (!result || ids.has(result.id)) continue;
      ids.add(result.id);
      results.push(result);
      if (results.length >= PAGE_SIZE) break;
    }
    if (!results.length) continue;
    seen.add(key);
    recent.push({
      key,
      query,
      filter,
      results,
      total: Number.isSafeInteger(item.total) && item.total >= results.length ? item.total : null,
      savedAt: Number.isFinite(item.savedAt) ? item.savedAt : null,
    });
    if (recent.length >= limit) break;
  }
  return recent;
}
