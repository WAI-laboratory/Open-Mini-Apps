/** Store screenshots for Value & Grid Studio. */
async function loadSample(page) {
  await page.waitForSelector('[data-action="sample"]');
  await page.click('[data-action="sample"]');
  // The photo is not persisted, so every shot starts from the empty state.
  await page.waitForSelector('.mk-segments');
}

async function openTab(page, index, readySelector) {
  await page.click(`.mk-segments button:nth-child(${index})`);
  await page.waitForSelector(readySelector);
}

module.exports = {
  shots: [
    {
      name: '1-values-light',
      scheme: 'light',
      before: async (page) => {
        await loadSample(page);
        await openTab(page, 1, '.values-canvas');
      },
    },
    {
      name: '2-grid-dark',
      scheme: 'dark',
      before: async (page) => {
        await loadSample(page);
        await openTab(page, 2, '.grid-summary');
      },
    },
    {
      name: '3-palette-light',
      scheme: 'light',
      before: async (page) => {
        await loadSample(page);
        await openTab(page, 3, '.palette-row');
      },
    },
  ],
};
