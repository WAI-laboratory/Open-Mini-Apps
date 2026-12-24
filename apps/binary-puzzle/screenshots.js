/** Store screenshots for Binary Puzzle, driven through the real UI. Not packaged. */
async function seed(page, { level, seedValue, elapsedMs, bestTimes }) {
  await page.evaluate(async ({ level, seedValue, elapsedMs, bestTimes }) => {
    const { newGame } = await import('./binary.js');
    let state = seedValue;
    const random = () => {
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
      return state / 2 ** 32;
    };
    const game = { ...newGame(level, random), elapsedMs };
    const name = (await indexedDB.databases()).map((db) => db.name).find((value) => value && value.startsWith('miniapp'));
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open(name);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    await new Promise((resolve, reject) => {
      const tx = db.transaction('kv', 'readwrite');
      tx.objectStore('kv').put({ game, bestTimes }, 'binary-session');
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  }, { level, seedValue, elapsedMs, bestTimes });
  await page.reload({ waitUntil: 'networkidle0' });
}

async function fill(page, count) {
  const empty = await page.evaluate(async () => {
    const { solve } = await import('./binary.js');
    const nodes = [...document.querySelectorAll('.cell')];
    const givens = nodes.map((node) => (node.classList.contains('given') ? (node.classList.contains('value-1') ? 1 : 2) : 0));
    const n = Math.sqrt(nodes.length);
    const { solution } = solve(givens, n, 1);
    return nodes
      .map((_, cell) => (givens[cell] ? null : { cell, value: solution[cell] }))
      .filter(Boolean);
  });
  const targets = count === null ? empty : empty.slice(0, count);
  for (const { cell, value } of targets) {
    for (let tries = 0; tries < 3; tries += 1) {
      const current = await page.evaluate((index) => {
        const node = document.querySelectorAll('.cell')[index];
        if (node.classList.contains('value-1')) return 1;
        if (node.classList.contains('value-2')) return 2;
        return 0;
      }, cell);
      if (current === value) break;
      await page.click(`.cell[data-cell="${cell}"]`);
    }
  }
}

module.exports = {
  shots: [
    {
      name: '1-progress-light',
      scheme: 'light',
      locale: 'en-US',
      before: async (page) => {
        await seed(page, { level: 'easy', seedValue: 17, elapsedMs: 18000, bestTimes: { easy: 41000 } });
        await fill(page, 10);
      },
    },
    {
      name: '2-progress-dark',
      scheme: 'dark',
      locale: 'en-US',
      before: async (page) => {
        await seed(page, { level: 'medium', seedValue: 42, elapsedMs: 52000, bestTimes: { medium: 128000 } });
        await fill(page, 15);
      },
    },
    {
      name: '3-solved-light',
      scheme: 'light',
      locale: 'en-US',
      before: async (page) => {
        await seed(page, { level: 'medium', seedValue: 91, elapsedMs: 98000, bestTimes: { medium: 145000 } });
        await fill(page, null);
      },
    },
    {
      name: '4-solved-dark',
      scheme: 'dark',
      locale: 'en-US',
      before: async (page) => {
        await seed(page, { level: 'hard', seedValue: 42, elapsedMs: 168000, bestTimes: { hard: 240000 } });
        await fill(page, null);
      },
    },
  ],
};
