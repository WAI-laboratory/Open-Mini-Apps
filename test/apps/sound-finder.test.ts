import {
  MAX_PREVIEW_BYTES, appendResults, attributionText, durationLabel, normalizePage,
  normalizeQuery, resultKey, searchUrl,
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
  expect(resultKey('빗소리', 'by')).toBe(resultKey('Rain', 'by'));
  expect(resultKey('rain', 'by')).not.toBe(resultKey('rain', 'all'));
});

test('only shows compatible safe hits and accepts effect recordings without a category', () => {
  const response = normalizePage({
    page_count: 2,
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
  expect(response.results.map((sound) => [sound.id, sound.previewUrl])).toEqual([
    ['rain-1', previewUrl], ['no-preview', ''], ['too-large', ''],
  ]);
  expect(response.results[0]).toMatchObject({
    title: 'Rain at night', licenseLabel: 'CC0 1.0',
    licenseUrl: 'https://creativecommons.org/publicdomain/zero/1.0/',
  });
  expect(normalizePage({ page_count: 2, results: [] }, 'all', 2).hasMore).toBe(false);
  expect(() => normalizePage({}, 'all', 1)).toThrow();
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
  expect(durationLabel(null)).toBe('');
});
