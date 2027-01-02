/** Store screenshots for Electronics & Engineering. Not part of the package. */
module.exports = {
  shots: [
    {
      name: '1-light',
      scheme: 'light',
      locale: 'en-US',
      before: async (page) => {
        await page.click('.mk-segments button:nth-child(5)');
      },
    },
    {
      name: '2-dark',
      scheme: 'dark',
      locale: 'en-US',
      before: async (page) => {
        await page.click('.mk-segments button:nth-child(6)');
        await page.evaluate(() => {
          const result = document.querySelector('.result-card');
          if (result) result.scrollIntoView({ block: 'center' });
        });
      },
    },
  ],
};
