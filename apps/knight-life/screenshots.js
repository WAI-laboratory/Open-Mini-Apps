/** Store screenshots. Not part of the package. */
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/** Starts from a mid-game save so the store shows more than the first minute. */
async function seed(page) {
  await page.evaluate(async () => {
    const game = {
      life: {
        coins: 1834567,
        days: 31 * 365 + 120,
        job: 'Knight',
        skill: 'Battle tactics',
        property: 'Cottage',
        items: ['Book', 'Dumbbells'],
        training: {
          Beggar: { level: 12, xp: 10 }, Farmer: { level: 11, xp: 30 }, Fisherman: { level: 10, xp: 50 },
          Miner: { level: 10, xp: 0 }, Blacksmith: { level: 6, xp: 2000 },
          Squire: { level: 14, xp: 500 }, Footman: { level: 18, xp: 4000 }, 'Veteran footman': { level: 12, xp: 40000 },
          Knight: { level: 7, xp: 420000 },
          Concentration: { level: 64, xp: 4000 }, Productivity: { level: 48, xp: 2000 }, Bargaining: { level: 31, xp: 900 },
          Meditation: { level: 42, xp: 1200 }, Strength: { level: 118, xp: 9000 }, 'Battle tactics': { level: 52, xp: 3000 },
          'Muscle memory': { level: 26, xp: 1000 },
        },
      },
      legacy: { evil: 0, rebirths: { eye: 1, evil: 0 }, bestLevels: { Beggar: 20, Farmer: 15, Strength: 90, Concentration: 50 } },
      settings: { paused: false, timeWarp: true },
      unlocked: { Shop: true, Automation: true, 'Quick task display': true, 'Rebirth tab': true },
    };
    const name = (await indexedDB.databases()).map((d) => d.name).find((n) => n && n.startsWith('miniapp'));
    const db = await new Promise((resolve) => {
      const req = indexedDB.open(name);
      req.onsuccess = () => resolve(req.result);
    });
    await new Promise((resolve) => {
      const tx = db.transaction('kv', 'readwrite');
      tx.objectStore('kv').put(game, 'game');
      tx.objectStore('kv').put({ autoPromote: true, autoLearn: false }, 'automation');
      tx.oncomplete = resolve;
    });
    db.close();
    // Keep this page's unload save from overwriting the seed.
    IDBObjectStore.prototype.put = function ignore() {
      return {};
    };
  });
  await page.reload({ waitUntil: 'networkidle0' });
  await wait(400);
}

module.exports = {
  shots: [
    { name: '0-adventure', scheme: 'light', locale: 'en-US' },
    {
      name: '1-jobs',
      scheme: 'light',
      locale: 'en-US',
      before: async (page) => {
        await seed(page);
        await page.click('.mk-segments button:nth-child(1)');
        await wait(400);
      },
    },
    {
      name: '2-shop',
      scheme: 'dark',
      locale: 'en-US',
      before: async (page) => {
        await seed(page);
        await page.click('.mk-segments button:nth-child(3)');
        await wait(400);
      },
    },
  ],
};
