/** Store screenshots, driven through the real UI. Not part of the package. */
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function placeFleet(page) {
  // Random fills the board; then start.
  await page.click('.mk-actions.three .mk-button:nth-child(1)');
  await wait(100);
}

async function fireAt(page, cells) {
  for (const [row, col] of cells) {
    // Grid children: 11 header cells, then 11 per row (axis label + 10 cells).
    const n = 11 + row * 11 + col + 2;
    await page.click(`.board-card:not(.own) .board > :nth-child(${n})`);
    await wait(700);
  }
}

module.exports = {
  shots: [
    {
      name: '1-place',
      scheme: 'light',
      locale: 'en-US',
      before: async (page) => {
        await placeFleet(page);
      },
    },
    {
      name: '2-battle',
      scheme: 'dark',
      locale: 'en-US',
      before: async (page) => {
        await placeFleet(page);
        await page.click('.mk-actions.three .start');
        await wait(100);
        await fireAt(page, [[4, 4], [2, 7], [6, 2], [5, 5], [3, 3], [7, 7], [1, 1], [5, 3], [8, 4], [4, 8]]);
        await page.evaluate(() => window.scrollTo(0, 0));
      },
    },
  ],
};
