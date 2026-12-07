/** Store screenshots for FX Board, as a US device sees them. Not packaged. */
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function chart(page, index) {
  const segments = await page.$$('.fx-chart-card .mk-segments button');
  await segments[index].click();
  await pause(1800);
}

module.exports = {
  shots: [
    {
      name: '1-board-light',
      scheme: 'light',
      locale: 'en-US',
    },
    {
      name: '2-chart-dark',
      scheme: 'dark',
      locale: 'en-US',
      before: (page) => chart(page, 3),
    },
    {
      name: '3-date-light',
      scheme: 'light',
      locale: 'en-US',
      before: async (page) => {
        await page.$eval('.fx-history-date', (input) => {
          input.value = '2025-12-07';
          input.dispatchEvent(new Event('input', { bubbles: true }));
        });
        await page.click('.fx-history-convert');
        await page.waitForSelector('.fx-history-result');
      },
    },
    {
      name: '4-picker-dark',
      scheme: 'dark',
      locale: 'en-US',
      before: async (page) => {
        await page.click('.fx-add');
        await page.waitForSelector('.fx-picker');
      },
    },
  ],
};
