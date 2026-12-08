/** Store screenshots. Not part of the package. */
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/** The solution pieces for a level, as the player would place them. */
const SOLUTIONS = {
  2: [
    { i: 5, j: 6, name: 'ThinSplitter', rotation: 1 },
    { i: 7, j: 4, name: 'ThinSplitter', rotation: 1 },
    { i: 7, j: 6, name: 'ThinSplitter', rotation: 3 },
    { i: 9, j: 4, name: 'ThinSplitter', rotation: 1 },
  ],
  4: [
    { i: 7, j: 3, name: 'ThinMirror', rotation: 1 },
    { i: 7, j: 5, name: 'ThinSplitter', rotation: 1 },
    { i: 9, j: 5, name: 'ThinMirror', rotation: 1 },
  ],
};

async function seed(page, progress) {
  await page.evaluate(async (value) => {
    const name = (await indexedDB.databases()).map((d) => d.name).find((n) => n && n.startsWith('miniapp'));
    const db = await new Promise((resolve) => {
      const req = indexedDB.open(name);
      req.onsuccess = () => resolve(req.result);
    });
    await new Promise((resolve) => {
      const tx = db.transaction('kv', 'readwrite');
      tx.objectStore('kv').put(value, 'progress');
      tx.oncomplete = resolve;
    });
    db.close();
  }, progress);
  await page.reload({ waitUntil: 'networkidle0' });
  await wait(300);
}

module.exports = {
  shots: [
    {
      name: '1-interference',
      scheme: 'light',
      locale: 'en-US',
      before: async (page) => {
        await seed(page, { level: 2, solved: { 1: true }, boards: { 2: SOLUTIONS[2] } });
        await page.click('.fire');
        await wait(2600);
        await page.evaluate(() => window.scrollTo(0, 0));
      },
    },
    {
      name: '2-interferometer',
      scheme: 'dark',
      locale: 'en-US',
      before: async (page) => {
        await seed(page, { level: 4, solved: { 1: true, 2: true, 3: true }, boards: { 4: SOLUTIONS[4] } });
        await page.click('.fire');
        await wait(2400);
        await page.evaluate(() => document.querySelector('.board-wrap').scrollIntoView({ block: 'start' }));
        await wait(200);
      },
    },
    {
      name: '3-levels',
      scheme: 'dark',
      locale: 'en-US',
      before: async (page) => {
        await seed(page, { level: 5, solved: { 1: true, 2: true, 3: true, 4: true }, boards: {} });
        await page.click('.level-title');
        await wait(400);
      },
    },
  ],
};
