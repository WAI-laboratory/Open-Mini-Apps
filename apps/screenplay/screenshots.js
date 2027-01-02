module.exports = {
  shots: [
    {
      name: '1-sample-light',
      scheme: 'light',
      locale: 'en-US',
      before: async (page) => {
        await page.click('[data-action="sample"]');
        await page.waitForSelector('.summary-card');
        await page.evaluate(() => window.scrollTo(0, 0));
      },
    },
    {
      name: '2-summary-dark',
      scheme: 'dark',
      locale: 'en-US',
      before: async (page) => {
        await page.click('[data-action="sample"]');
        await page.waitForSelector('.summary-card');
        await page.evaluate(() => document.querySelector('.summary-card').scrollIntoView({ block: 'start' }));
      },
    },
    {
      name: '3-korean-light',
      scheme: 'light',
      locale: 'ko-KR',
      before: async (page) => {
        await page.click('[data-action="sample"]');
        await page.waitForSelector('.preview-section');
        await page.evaluate(() => document.querySelector('.preview-section').scrollIntoView({ block: 'start' }));
      },
    },
    {
      name: '4-preview-dark',
      scheme: 'dark',
      locale: 'en-US',
      before: async (page) => {
        await page.click('[data-action="sample"]');
        await page.waitForSelector('.preview-section');
        await page.evaluate(() => document.querySelector('.preview-section').scrollIntoView({ block: 'start' }));
      },
    },
  ],
};
