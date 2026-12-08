/** Store screenshots. Not part of the package. */
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/** A lab some way into the game, so the store shows more than an empty list. */
async function seed(page) {
  await page.evaluate(async () => {
    const research = {
      cpv: { level: 12, cost: 11568, reputation: 2, read: 10 },
      jpsi: { level: 6, cost: 9654, reputation: 6, read: 5 },
      tau: { level: 3, cost: 40960, reputation: 33, read: 1 },
      beauty: { level: 1, cost: 300000, reputation: 185, read: 0 },
    };
    const workers = {
      masters: { hired: 14, cost: 11676, rate: 12 },
      phd: { hired: 8, cost: 11815, rate: 32 },
      postdocs: { hired: 3, cost: 20580, rate: 25 },
      fellows: { hired: 0, cost: 80000, rate: 100 },
    };
    const game = {
      lab: { detector: 6, factor: 5, data: 142300, money: 61250, reputation: 372, clicks: 1840, moneyCollected: 290000, moneySpent: 228750, dataCollected: 310000, dataSpent: 167700, time: 1960000 },
      research,
      workers,
      upgrades: { energy1: true, lumi1: true, masters1: true, masters2: true, cpv1: true },
      achievements: { 'research-cpv-1': 1000, 'research-cpv-5': 60000, 'research-jpsi-1': 200000, 'research-jpsi-5': 900000, 'research-tau-1': 1300000, 'research-beauty-1': 1900000, 'worker-masters-1': 30000, 'worker-masters-5': 120000, 'worker-phd-1': 400000, 'worker-phd-5': 1000000, 'worker-postdocs-1': 1500000, 'lab-clicks-1': 100, 'lab-clicks-100': 40000, 'lab-clicks-1000': 700000, 'lab-dataCollected-100': 2000, 'lab-dataCollected-10000': 300000, 'lab-moneyCollected-100': 50000, 'lab-moneyCollected-10000': 500000, 'lab-dataSpent-100': 9000, 'lab-dataSpent-10000': 450000, 'lab-moneySpent-100': 90000, 'lab-moneySpent-10000': 800000 },
    };
    const name = (await indexedDB.databases()).map((d) => d.name).find((n) => n && n.startsWith('miniapp'));
    const db = await new Promise((resolve) => {
      const req = indexedDB.open(name);
      req.onsuccess = () => resolve(req.result);
    });
    await new Promise((resolve) => {
      const tx = db.transaction('kv', 'readwrite');
      tx.objectStore('kv').put(game, 'game');
      tx.oncomplete = resolve;
    });
    db.close();
    IDBObjectStore.prototype.put = function ignore() {
      return {};
    };
  });
  await page.reload({ waitUntil: 'networkidle0' });
  await wait(300);
}

module.exports = {
  shots: [
    {
      name: '1-research',
      scheme: 'light',
      locale: 'en-US',
      before: async (page) => {
        await seed(page);
        await page.click('.mk-segments button:nth-child(1)');
        for (let i = 0; i < 6; i += 1) {
          await page.click('.detector');
          await wait(60);
        }
      },
    },
    {
      name: '2-article',
      scheme: 'dark',
      locale: 'en-US',
      before: async (page) => {
        await seed(page);
        await page.click('.mk-segments button:nth-child(1)');
        await wait(100);
        await page.click('.rows .row:nth-child(1) .read');
        await wait(400);
      },
    },
    {
      name: '3-hire',
      scheme: 'dark',
      locale: 'en-US',
      before: async (page) => {
        await seed(page);
        await page.click('.mk-segments button:nth-child(2)');
        await page.click('.detector');
        await wait(100);
      },
    },
  ],
};
