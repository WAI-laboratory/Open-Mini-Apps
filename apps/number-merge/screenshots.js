/** Store screenshots. Not part of the package. */
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

function board(size, rows, extra) {
  const tiles = [];
  let id = 1;
  rows.forEach((row, r) =>
    row.forEach((value, c) => {
      if (value) tiles.push({ id: id++, value, r, c });
    }),
  );
  return { size, tiles, nextId: id, seed: 12345, moves: 600, prev: null, ...extra };
}

async function seed(page, values) {
  await page.evaluate(async (entries) => {
    const name = (await indexedDB.databases()).map((d) => d.name).find((n) => n && n.startsWith('miniapp'));
    const db = await new Promise((resolve) => {
      const req = indexedDB.open(name);
      req.onsuccess = () => resolve(req.result);
    });
    await new Promise((resolve) => {
      const tx = db.transaction('kv', 'readwrite');
      for (const [key, value] of Object.entries(entries)) tx.objectStore('kv').put(value, key);
      tx.oncomplete = resolve;
    });
    db.close();
  }, values);
  await page.reload({ waitUntil: 'networkidle0' });
  await wait(300);
}

const records = { 4: { score: 36120, tile: 2048, games: 23 }, 5: { score: 18452, tile: 1024, games: 4 }, 6: { score: 0, tile: 0, games: 0 } };

module.exports = {
  shots: [
    {
      name: '1-play',
      scheme: 'light',
      locale: 'en-US',
      before: async (page) => {
        await seed(page, {
          game: board(4, [[2, 0, 4, 2], [4, 16, 32, 8], [8, 64, 128, 256], [1024, 512, 512, 16]], { score: 21876 }),
          records,
        });
      },
    },
    {
      name: '2-big-board',
      scheme: 'dark',
      locale: 'en-US',
      before: async (page) => {
        await seed(page, {
          game: board(5, [[2, 0, 4, 2, 0], [8, 4, 16, 8, 2], [16, 32, 64, 4, 8], [128, 256, 512, 32, 16], [2048, 1024, 64, 8, 4]], { score: 27530 }),
          records: { ...records, 5: { score: 27530, tile: 2048, games: 5 } },
        });
      },
    },
  ],
};
