/** Store screenshots, driven through the real UI. Not part of the package. */
module.exports = {
  shots: [
    {
      name: '1-light',
      scheme: 'light',
      locale: 'en-US',
      before: async (page) => {
        await page.click('.example-button');
        await page.waitForSelector('.result-card .result-output');
      },
    },
    {
      name: '2-dark',
      scheme: 'dark',
      locale: 'en-US',
      before: async (page) => {
        await page.click('.example-button');
        await page.waitForSelector('.result-card .result-output');
        await page.click('.mk-segments button:nth-child(3)');
        await page.waitForSelector('.frame-select');
      },
    },
  ],
};
