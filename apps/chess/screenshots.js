/** Store screenshots. Not part of the package. */
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

// An Italian Game against the computer, White to move.
const ITALIAN = ['e2e4', 'e7e5', 'g1f3', 'b8c6', 'f1c4', 'f8c5', 'c2c3', 'g8f6', 'd2d3', 'd7d6', 'e1g1', 'e8g8', 'f1e1', 'a7a6', 'c4b3', 'c5a7', 'b1d2', 'c8e6'];
// Paul Morphy's 1858 "Opera Game", ending in checkmate.
const OPERA = ['e2e4', 'e7e5', 'g1f3', 'd7d6', 'd2d4', 'c8g4', 'd4e5', 'g4f3', 'd1f3', 'd6e5', 'f1c4', 'g8f6', 'f3b3', 'd8e7', 'b1c3', 'c7c6', 'c1g5', 'b7b5', 'c3b5', 'c6b5', 'c4b5', 'b8d7', 'e1c1', 'a8d8', 'd1d7', 'd8d7', 'h1d1', 'e7e6', 'b5d7', 'f6d7', 'b3b8', 'd7b8', 'd1d8'];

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

const stats = { easy: { won: 6, drawn: 1, lost: 2 }, medium: { won: 4, drawn: 2, lost: 5 }, hard: { won: 0, drawn: 1, lost: 3 } };

module.exports = {
  shots: [
    {
      name: '1-play',
      scheme: 'light',
      locale: 'en-US',
      before: async (page) => {
        await seed(page, {
          game: { fen: START, moves: ITALIAN, mode: 'computer', level: 'medium', human: 'w', result: null, reason: '', counted: false },
          stats,
        });
        // Select the f3 knight to show where it can go.
        await page.click('[data-sq="45"]');
        await wait(100);
      },
    },
    {
      name: '2-checkmate',
      scheme: 'dark',
      locale: 'en-US',
      before: async (page) => {
        await seed(page, {
          game: { fen: START, moves: OPERA, mode: 'friend', level: 'medium', human: 'w', result: '1-0', reason: 'checkmate', counted: false },
          stats,
        });
      },
    },
  ],
};
