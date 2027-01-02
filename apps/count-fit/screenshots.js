module.exports = {
  shots: [
    {
      name: '1-sample-light',
      scheme: 'light',
      locale: 'en-US',
      before: async (page) => {
        await page.click('[data-action="sample"]');
        await page.waitForSelector('.target-card');
        await page.evaluate(() => window.scrollTo(0, 0));
      },
    },
    {
      name: '2-target-dark',
      scheme: 'dark',
      locale: 'en-US',
      before: async (page) => {
        await page.click('[data-action="sample"]');
        await page.waitForSelector('.target-card');
        await page.evaluate(() => document.querySelector('.target-section').scrollIntoView({ block: 'start' }));
      },
    },
    {
      name: '3-korean-light',
      scheme: 'light',
      locale: 'ko-KR',
      before: async (page) => {
        await page.click('[data-action="sample"]');
        await page.waitForSelector('.target-card');
        await page.evaluate(() => document.querySelector('.target-section').scrollIntoView({ block: 'start' }));
      },
    },
    {
      name: '4-custom-dark',
      scheme: 'dark',
      locale: 'en-US',
      before: async (page) => {
        await page.click('[data-action="sample"]');
        await page.waitForSelector('.target-card');
        await page.click('[data-target="custom"]');
        await page.waitForSelector('.custom-input');
        await page.$eval('.custom-input', (input) => {
          input.value = '400';
          input.dispatchEvent(new Event('input', { bubbles: true }));
        });
        await new Promise((resolve) => setTimeout(resolve, 100));
        await page.evaluate(() => document.querySelector('.target-section').scrollIntoView({ block: 'start' }));
      },
    },
  ],
};
