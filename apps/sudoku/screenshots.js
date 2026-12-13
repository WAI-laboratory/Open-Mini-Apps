/** Capture real interactions with the number pad and pencil notes. */
async function playPuzzle(page) {
  await page.evaluate(async () => {
    const { newGame } = await import('./sudoku.js');
    let seed = 73;
    const game = newGame('medium', () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 2 ** 32;
    });
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open('miniapp:com.sobabear.sudoku');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    await new Promise((resolve, reject) => {
      const tx = db.transaction('kv', 'readwrite');
      tx.objectStore('kv').put({ game: { ...game, elapsedMs: 83000 }, bestTimes: { medium: 348000 } }, 'sudoku-session');
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  });
  await page.reload({ waitUntil: 'networkidle0' });
  for (let count = 0; count < 5; count += 1) await page.click('.actions button:last-child');
  const { cell, digits } = await page.evaluate(async () => {
    const { CELLS, DIGITS, sameGroup } = await import('./sudoku.js');
    const squares = [...document.querySelectorAll('.square')];
    const values = squares.map((square) => Number(square.textContent));
    for (const cell of CELLS) {
      if (values[cell]) continue;
      const digits = DIGITS.filter((digit) => !CELLS.some((peer) => sameGroup(cell, peer) && values[peer] === digit));
      if (digits.length >= 2) return { cell, digits: digits.slice(0, 2) };
    }
    throw new Error('The board has no square with two candidates');
  });
  await page.click(`[data-cell="${cell}"]`);
  await page.click('.actions button:first-child');
  for (const digit of digits) await page.click(`[data-digit="${digit}"]`);
}

module.exports = {
  shots: [
    { name: '1-light', scheme: 'light', before: playPuzzle },
    { name: '2-dark', scheme: 'dark', before: playPuzzle },
  ],
};
