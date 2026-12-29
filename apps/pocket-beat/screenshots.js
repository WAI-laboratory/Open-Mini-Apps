/** Store screenshots for Pocket Beat. Not packaged. */

async function fresh(page) {
  const client = await page.createCDPSession();
  await client.send('Storage.clearDataForOrigin', {
    origin: new URL(page.url()).origin,
    storageTypes: 'indexeddb,localstorage',
  });
  await client.detach();
  await page.reload({ waitUntil: 'networkidle0' });
}

async function seed(page, pattern, settings) {
  await page.evaluate(
    async ({ pattern, settings }) => {
      const name = (await indexedDB.databases()).map((db) => db.name).find((value) => value && value.startsWith('miniapp'));
      const db = await new Promise((resolve, reject) => {
        const request = indexedDB.open(name);
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      await new Promise((resolve, reject) => {
        const tx = db.transaction('kv', 'readwrite');
        tx.objectStore('kv').put(pattern, 'pattern');
        tx.objectStore('kv').put(settings, 'settings');
        tx.oncomplete = resolve;
        tx.onerror = () => reject(tx.error);
      });
      db.close();
    },
    { pattern, settings },
  );
  await page.reload({ waitUntil: 'networkidle0' });
}

const on = (...steps) => Array.from({ length: 16 }, (_, step) => steps.includes(step));

module.exports = {
  shots: [
    {
      name: '1-house-light',
      scheme: 'light',
      locale: 'en-US',
      before: async (page) => {
        await fresh(page);
        await seed(
          page,
          { kick: on(0, 4, 8, 12), snare: on(4, 12), hat: on(2, 6, 10, 14), bleep: on(0, 6, 8, 11) },
          { bpm: 118, swing: 0 },
        );
      },
    },
    {
      name: '2-boombap-dark',
      scheme: 'dark',
      locale: 'en-US',
      before: async (page) => {
        await fresh(page);
        await seed(
          page,
          { kick: on(0, 3, 8, 10), snare: on(4, 12), hat: on(0, 2, 4, 6, 8, 10, 12, 14), bleep: on(2, 7, 9, 14) },
          { bpm: 90, swing: 0.2 },
        );
      },
    },
    {
      name: '3-korean-light',
      scheme: 'light',
      locale: 'ko-KR',
      before: async (page) => {
        await fresh(page);
        await seed(
          page,
          { kick: on(0, 4, 8, 12, 14), snare: on(4, 12), hat: on(0, 2, 4, 6, 8, 10, 12, 14, 15), bleep: on(3, 6, 10, 13) },
          { bpm: 128, swing: 0 },
        );
      },
    },
    {
      name: '4-sixteenths-dark-ko',
      scheme: 'dark',
      locale: 'ko-KR',
      before: async (page) => {
        await fresh(page);
        await seed(
          page,
          { kick: on(0, 7, 10), snare: on(4, 12), hat: on(0, 1, 2, 3, 4, 6, 7, 8, 10, 11, 12, 14, 15), bleep: on(1, 5, 8, 12, 15) },
          { bpm: 76, swing: 0.3 },
        );
      },
    },
  ],
};
