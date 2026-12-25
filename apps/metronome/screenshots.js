/** Store screenshots for Metronome. Not packaged. */
async function seed(page, settings) {
  await page.evaluate(async (settings) => {
    const name = (await indexedDB.databases()).map((db) => db.name).find((value) => value && value.startsWith('miniapp'));
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open(name);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    await new Promise((resolve, reject) => {
      const tx = db.transaction('kv', 'readwrite');
      tx.objectStore('kv').put(settings, 'settings');
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  }, settings);
  await page.reload({ waitUntil: 'networkidle0' });
}

module.exports = {
  shots: [
    {
      name: '1-default-light',
      scheme: 'light',
      locale: 'en-US',
      before: async (page) => {
        await seed(page, {
          bpm: 120,
          beats: 4,
          subdivision: 1,
          accents: ['accent', 'normal', 'normal', 'normal'],
        });
      },
    },
    {
      name: '2-waltz-dark',
      scheme: 'dark',
      locale: 'en-US',
      before: async (page) => {
        await seed(page, {
          bpm: 90,
          beats: 3,
          subdivision: 2,
          accents: ['accent', 'normal', 'mute'],
        });
      },
    },
    {
      name: '3-korean-light',
      scheme: 'light',
      locale: 'ko-KR',
      before: async (page) => {
        await seed(page, {
          bpm: 72,
          beats: 6,
          subdivision: 3,
          accents: ['accent', 'normal', 'normal', 'accent', 'normal', 'normal'],
        });
      },
    },
    {
      name: '4-twelve-dark',
      scheme: 'dark',
      locale: 'en-US',
      before: async (page) => {
        await seed(page, {
          bpm: 200,
          beats: 12,
          subdivision: 4,
          accents: [
            'accent',
            'normal',
            'normal',
            'normal',
            'normal',
            'normal',
            'normal',
            'normal',
            'normal',
            'normal',
            'normal',
            'normal',
          ],
        });
      },
    },
  ],
};
