/** Store screenshots for Cron Explainer. Not part of the package. */
module.exports = {
  shots: [
    {
      name: '1-light',
      scheme: 'light',
      locale: 'en-US',
      before: async (page) => {
        await page.select('select', 'UTC');
      },
    },
    {
      name: '2-dark',
      scheme: 'dark',
      locale: 'en-US',
      before: async (page) => {
        await page.select('select', 'America/New_York');
        await page.$eval('input', (el) => {
          el.value = '0 9 * * 1-5';
          el.dispatchEvent(new Event('input', { bubbles: true }));
        });
        await page.evaluate(() => {
          const heading = [...document.querySelectorAll('h2')].find((node) => /Next runs/.test(node.textContent || ''));
          if (heading) heading.scrollIntoView({ block: 'start' });
        });
      },
    },
  ],
};
