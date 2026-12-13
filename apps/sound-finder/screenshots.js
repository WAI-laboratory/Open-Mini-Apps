/** Reproducible screenshots of records returned by Openverse, without repeated public API calls. */
const toSound = ([id, title, creator, duration, license, licenseVersion, file]) => ({
  id, title, creator, duration, license, license_version: licenseVersion,
  foreign_landing_url: `https://freesound.org/people/${creator}/sounds/${id}`,
  url: `https://cdn.freesound.org/previews/${Math.floor(Number(id) / 1000)}/${id}_${file}-hq.mp3`,
});
const doorSounds = [
  ['466864', 'Door closing, door closed', 'steinhyrningur', 4437, 'cc0', '1.0', '9135300'],
  ['219495', 'Door - Close 03.wav', 'JarredGibb', 1741, 'cc0', '1.0', '4056007'],
  ['467001', 'Door open and close', 'steinhyrningur', 3800, 'cc0', '1.0', '9135301'],
  ['219496', 'Door - Close 04.wav', 'JarredGibb', 2100, 'cc0', '1.0', '4056008'],
].map(toSound);
const rainSounds = [
  ['401275', 'Rain, Moderate, C.wav', 'InspectorJ', 60116, 'by', '4.0', '5121236'],
  ['401277', 'Rain, Moderate, A.wav', 'InspectorJ', 60101, 'by', '4.0', '5121236'],
  ['531947', 'The rain falls against the parasol', 'straget', 60151, 'by', '4.0', '7707368'],
].map(toSound);

/** A short silent WAV so the preview screenshot does not need a binary fixture. */
function silentWav(seconds = 2, sampleRate = 8000) {
  const dataSize = Math.floor(seconds * sampleRate) * 2;
  const buffer = Buffer.alloc(44 + dataSize);
  buffer.write('RIFF', 0);
  buffer.writeUInt32LE(36 + dataSize, 4);
  buffer.write('WAVE', 8);
  buffer.write('fmt ', 12);
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(1, 22);
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(sampleRate * 2, 28);
  buffer.writeUInt16LE(2, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write('data', 36);
  buffer.writeUInt32LE(dataSize, 40);
  return buffer;
}

/** Start each shot from the same local state so recent searches never leak between shots. */
async function resetStorage(page) {
  const origin = new URL(page.url()).origin;
  await page.goto(`${origin}/miniapp.json`, { waitUntil: 'domcontentloaded' });
  await page.evaluate(async () => {
    const manifest = await (await fetch('miniapp.json')).json();
    await new Promise((resolve) => {
      const request = indexedDB.deleteDatabase(`miniapp:${manifest.id}`);
      request.onsuccess = resolve;
      request.onerror = resolve;
      request.onblocked = resolve;
    });
  });
  await page.goto(origin, { waitUntil: 'networkidle0' });
}

async function runSearch(page, query, filter) {
  await page.$eval('#sound-query', (input) => { input.value = ''; });
  await page.select('#sound-license', filter);
  await page.type('#sound-query', query);
  await page.click('.sf-search-row button');
  await page.waitForFunction((term) => document.querySelector('.sf-results h2')?.textContent.includes(term), {}, query);
}

const previewAudio = silentWav();

async function showResults(page, query, filter, seed) {
  await page.setRequestInterception(true);
  page.on('request', (request) => {
    const url = new URL(request.url());
    if (url.hostname === 'cdn.freesound.org') {
      return request.respond({
        status: 200,
        contentType: 'audio/wav',
        headers: {
          'Access-Control-Allow-Origin': '*',
          'Access-Control-Expose-Headers': 'Content-Length',
          'Content-Length': String(previewAudio.length),
        },
        body: previewAudio,
      });
    }
    if (url.hostname !== 'api.openverse.org') return request.continue();
    const isRain = url.searchParams.get('q') === 'rain';
    return request.respond({
      status: 200,
      contentType: 'application/json',
      headers: { 'Access-Control-Allow-Origin': '*' },
      body: JSON.stringify({
        page_count: 2,
        result_count: isRain ? 240 : 180,
        results: isRain ? rainSounds : doorSounds,
      }),
    });
  });
  await resetStorage(page);
  if (seed) await runSearch(page, seed.query, seed.filter);
  await runSearch(page, query, filter);
}

module.exports = {
  shots: [
    {
      name: '1-search-light',
      scheme: 'light',
      before: (page) => showResults(page, 'Door closing', 'public', { query: 'Footsteps', filter: 'all' }),
    },
    {
      name: '2-results-dark',
      scheme: 'dark',
      locale: 'ko-KR',
      before: (page) => showResults(page, '빗소리', 'all', { query: '문 닫는 소리', filter: 'public' }),
    },
    {
      name: '3-preview-light',
      scheme: 'light',
      before: async (page) => {
        await showResults(page, 'Door closing', 'public', { query: 'Footsteps', filter: 'all' });
        await page.click('.sf-play');
        await page.waitForSelector('.sf-preview audio');
      },
    },
  ],
};
