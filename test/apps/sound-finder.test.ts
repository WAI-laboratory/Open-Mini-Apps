import {
  MAX_PREVIEW_BYTES, appendResults, attributionText, durationLabel, licenseLabel,
  normalizePage, normalizeQuery, resultKey, sanitizeRecent, searchUrl,
} from '../../apps/sound-finder/src/sounds.js';

const sourceUrl = 'https://freesound.org/people/artist/sounds/123';
const previewUrl = 'https://cdn.freesound.org/previews/0/123_42-hq.mp3';
const row = {
  id: 'rain-1',
  title: 'Rain at night',
  creator: 'A. Artist',
  attribution: '"Rain at night" by A. Artist is marked with CC0 1.0.',
  license: 'cc0',
  license_version: '1.0',
  foreign_landing_url: sourceUrl,
  url: previewUrl,
  duration: 63_000,
  filesize: 42_000,
};

test('normalizes common Korean queries and asks Openverse to filter before paging', () => {
  const request = new URL(searchUrl('  문   닫는 소리 ', 'public', 2));
  expect(request.origin + request.pathname).toBe('https://api.openverse.org/v1/audio/');
  expect(Object.fromEntries(request.searchParams)).toEqual({
    q: 'door closing', source: 'freesound', license: 'cc0,pdm', page_size: '12', page: '2',
  });
  expect(normalizeQuery('  leaves rustling  ')).toBe('leaves rustling');
  expect(normalizeQuery('바람 소리')).toBe('wind');
  expect(normalizeQuery('고양이')).toBe('cat meow');
  expect(resultKey('빗소리', 'by')).toBe(resultKey('Rain', 'by'));
  expect(resultKey('고양이', 'all')).toBe(resultKey('cat meow', 'all'));
  expect(resultKey('rain', 'by')).not.toBe(resultKey('rain', 'all'));
});

test('only shows compatible safe hits and accepts effect recordings without a category', () => {
  const response = normalizePage({
    page_count: 2,
    result_count: 240,
    results: [
      row,
      row,
      { ...row, id: 'wrong-license', license: 'by-nc' },
      { ...row, id: 'music', category: 'music' },
      { ...row, id: 'mature', mature: true },
      { ...row, id: 'sensitive', unstable__sensitivity: ['violence'] },
      { ...row, id: 'invalid-source', foreign_landing_url: 'javascript:alert(1)' },
      { ...row, id: 'no-preview', url: 'https://example.com/audio.mp3' },
      { ...row, id: 'too-large', filesize: MAX_PREVIEW_BYTES + 1 },
    ],
  }, 'public', 1);
  expect(response.hasMore).toBe(true);
  expect(response.total).toBe(240);
  expect(response.results.map((sound) => [sound.id, sound.previewUrl])).toEqual([
    ['rain-1', previewUrl],
    ['no-preview', ''],
    ['too-large', 'https://cdn.freesound.org/previews/0/123_42-lq.mp3'],
  ]);
  expect(response.results[0]).toMatchObject({
    title: 'Rain at night', licenseLabel: 'CC0 1.0', licenseVersion: '1.0',
    licenseUrl: 'https://creativecommons.org/publicdomain/zero/1.0/',
  });
  expect(normalizePage({ page_count: 2, results: [] }, 'all', 2)).toMatchObject({ hasMore: false, total: null });
  expect(() => normalizePage({}, 'all', 1)).toThrow();
});

test('includes sampling licenses in the All filter', () => {
  const response = normalizePage({
    result_count: 1,
    results: [{
      ...row, id: 'sampling', license: 'sampling+', license_url: 'https://creativecommons.org/licenses/sampling+/1.0/',
    }],
  }, 'all', 1);
  expect(response.results).toHaveLength(1);
  expect(response.results[0]).toMatchObject({
    licenseLabel: 'CC Sampling+ 1.0',
    licenseUrl: 'https://creativecommons.org/licenses/sampling+/1.0/',
  });
  expect(new URL(searchUrl('rain', 'all', 1)).searchParams.get('license')).toContain('sampling+');
});

test('keeps pagination order and copies attributable source and terms together', () => {
  const first = normalizePage({ results: [row] }, 'all', 1).results[0];
  const second = normalizePage({ results: [{
    ...row, id: 'rain-2', attribution: null, license: 'by', license_version: '4.0',
  }] }, 'all', 2).results[0];
  expect(appendResults([first], [first, second])).toEqual([first, second]);
  expect(attributionText(first, 'Fallback credit')).toBe(`${row.attribution}\n${sourceUrl}`);
  expect(attributionText(second, '"Rain at night" by A. Artist')).toBe(
    `"Rain at night" by A. Artist · CC BY 4.0 · https://creativecommons.org/licenses/by/4.0/\n${sourceUrl}`,
  );
  expect(attributionText({ ...first, attribution: sourceUrl }, 'Fallback')).toBe(sourceUrl);
  expect(durationLabel(first.duration)).toBe('1:03');
  expect(durationLabel(3_600_000)).toBe('1:00:00');
  expect(durationLabel(3_661_000)).toBe('1:01:01');
  expect(durationLabel(null)).toBe('');
  expect(durationLabel(undefined)).toBe('');
  expect(licenseLabel('pdm', '1.0')).toBe('PDM 1.0');
  expect(licenseLabel('nc-sampling+', '1.0')).toBe('CC NC Sampling+ 1.0');
});

test('sanitizes damaged recent entries before they reach the UI', () => {
  const normalized = normalizePage({ results: [row] }, 'all', 1).results[0];
  const saved = sanitizeRecent([
    null,
    { key: 'old', query: 'Rain', filter: 'all', results: [normalized], total: 10, savedAt: 1 },
    { key: 'duplicate', query: 'rain', filter: 'all', results: [normalized] },
    { key: 'bad-filter', query: 'Rain', filter: 'nope', results: [normalized] },
    { key: 'bad-url', query: 'Rain', filter: 'all', results: [{ ...normalized, sourceUrl: 'javascript:alert(1)' }] },
    { key: 'empty', query: 'Rain', filter: 'all', results: [] },
    { key: 'bad-result', query: 'Wind', filter: 'all', results: [null, { ...normalized, id: 'ok' }, { ...normalized, id: 'ok' }] },
  ], 8);
  expect(saved).toHaveLength(2);
  expect(saved[0]).toMatchObject({
    key: resultKey('Rain', 'all'), query: 'Rain', filter: 'all', total: 10, savedAt: 1,
  });
  expect(saved[0].results[0]).toMatchObject({
    id: 'rain-1', sourceUrl, previewUrl, licenseLabel: 'CC0 1.0',
    licenseUrl: 'https://creativecommons.org/publicdomain/zero/1.0/',
  });
  expect(saved[1].results.map((sound) => sound.id)).toEqual(['ok']);
  expect(sanitizeRecent('not a list')).toEqual([]);
});
