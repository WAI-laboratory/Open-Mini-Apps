/** Reproducible screenshots of records returned by Openverse, without repeated public API calls. */
const sounds = [
  ['466864', 'Door closing, door closed', 'steinhyrningur', 4437, 'cc0', '1.0', '9135300'],
  ['219495', 'Door - Close 03.wav', 'JarredGibb', 1741, 'cc0', '1.0', '4056007'],
  ['401275', 'Rain, Moderate, C.wav', 'InspectorJ', 60116, 'by', '4.0', '5121236'],
  ['401277', 'Rain, Moderate, A.wav', 'InspectorJ', 60101, 'by', '4.0', '5121236'],
  ['531947', 'The rain falls against the parasol', 'straget', 60151, 'by', '4.0', '7707368'],
].map(([id, title, creator, duration, license, licenseVersion, file]) => ({
  id, title, creator, duration, license, license_version: licenseVersion,
  foreign_landing_url: `https://freesound.org/people/${creator}/sounds/${id}`,
  url: `https://cdn.freesound.org/previews/${Math.floor(Number(id) / 1000)}/${id}_${file}-hq.mp3`,
}));

async function showResults(page, query, filter) {
  await page.setRequestInterception(true);
  page.on('request', (request) => {
    const url = new URL(request.url());
    if (url.hostname !== 'api.openverse.org') return request.continue();
    const isRain = url.searchParams.get('q') === 'rain';
    return request.respond({
      status: 200,
      contentType: 'application/json',
      headers: { 'Access-Control-Allow-Origin': '*' },
      body: JSON.stringify({ page_count: 2, results: isRain ? sounds.slice(2) : sounds.slice(0, 2) }),
    });
  });
  await page.$eval('#sound-query', (input) => { input.value = ''; });
  await page.select('#sound-license', filter);
  await page.type('#sound-query', query);
  await page.click('.sf-search-row button');
  await page.waitForFunction((term) => document.querySelector('.sf-results h2')?.textContent.includes(term), {}, query);
}

module.exports = {
  shots: [
    { name: '1-search-light', scheme: 'light', before: (page) => showResults(page, 'Door closing', 'public') },
    { name: '2-results-dark', scheme: 'dark', locale: 'ko-KR', before: (page) => showResults(page, '빗소리', 'all') },
  ],
};
