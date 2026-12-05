/** Store screenshots, driven through the real UI as a US device sees it. Not part of the package. */
const tab = (page, n) => page.click(`.mk-segments button:nth-child(${n})`);

async function setField(page, key, value) {
  await page.click(`[data-key=${key}]`, { clickCount: 3 });
  await page.type(`[data-key=${key}]`, value);
}

module.exports = {
  shots: [
    {
      name: '1-numbers',
      scheme: 'light',
      locale: 'en-US',
      before: async (page) => {
        // A raffle: five winning tickets out of 500.
        await tab(page, 3);
        await setField(page, 'max', '500');
        await setField(page, 'count', '5');
        await page.click('.mk-button.big');
        await new Promise((r) => setTimeout(r, 400));
      },
    },
    {
      name: '2-teams',
      scheme: 'dark',
      locale: 'en-US',
      before: async (page) => {
        await tab(page, 5);
        await page.type('textarea', 'Emma\nLiam\nOlivia\nNoah\nAva\nJack\nMia\nEthan');
        await page.click('.mk-chips .mk-chip:nth-child(2)');
        await page.click('.mk-button.big');
        await new Promise((r) => setTimeout(r, 400));
      },
    },
  ],
};
