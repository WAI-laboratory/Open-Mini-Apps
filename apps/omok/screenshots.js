/** Store screenshots. Not part of the package. */
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// A freestyle game in progress after 24 moves, Black to play.
const MIDGAME = [112, 96, 97, 82, 68, 81, 83, 111, 126, 98, 66, 67, 53, 38, 52, 54, 84, 36, 37, 22, 70, 21, 23, 51];
// Black builds a row while White blocks one end, then wins at the other in 13 moves.
const BLACK_WIN = [112, 128, 111, 98, 113, 126, 97, 96, 127, 125, 110, 109, 114];

async function seed(page, values) {
  await page.evaluate(async (entries) => {
    const names = (await indexedDB.databases()).map((d) => d.name).filter((n) => n && n.startsWith('miniapp'));
    const name = names.find((n) => n.includes(':')) || names[0];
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

const stats = { easy: { won: 0, drawn: 0, lost: 0 }, medium: { won: 2, drawn: 0, lost: 1 }, hard: { won: 0, drawn: 0, lost: 0 } };

module.exports = {
  shots: [
    {
      name: '1-play',
      scheme: 'light',
      locale: 'en-US',
      before: async (page) => {
        await seed(page, {
          game: { moves: MIDGAME, mode: 'computer', level: 'medium', rule: 'freestyle', human: 'b', result: null, counted: false },
          stats,
        });
        // Tap one empty point to show the double-tap preview.
        await page.click('.board .cell[data-cell="127"]');
        await wait(100);
      },
    },
    {
      name: '2-win',
      scheme: 'dark',
      locale: 'en-US',
      before: async (page) => {
        await seed(page, {
          game: { moves: BLACK_WIN, mode: 'computer', level: 'medium', rule: 'freestyle', human: 'b', result: 'b', counted: true },
          stats,
        });
      },
    },
  ],
};
