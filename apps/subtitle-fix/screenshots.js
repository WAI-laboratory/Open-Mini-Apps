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
      name: '2-issues-dark',
      scheme: 'dark',
      locale: 'en-US',
      before: async (page) => {
        await page.click('[data-action="sample"]');
        await page.waitForSelector('.summary-card');
        await page.evaluate(() => document.querySelector('.summary-card').scrollIntoView({ block: 'start' }));
      },
    },
    {
      name: '3-errors-korean-light',
      scheme: 'light',
      locale: 'ko-KR',
      before: async (page) => {
        await page.click('[data-action="sample"]');
        await page.waitForSelector('.issue-filters');
        await page.evaluate(() => {
          const chip = [...document.querySelectorAll('.issue-filters .mk-chip')].find((node) => node.textContent.trim().startsWith('오류'));
          if (chip) chip.click();
        });
        await page.waitForSelector('.issue-error');
        await page.evaluate(() => document.querySelector('.issues-section').scrollIntoView({ block: 'start' }));
      },
    },
    {
      name: '4-fixed-dark',
      scheme: 'dark',
      locale: 'en-US',
      before: async (page) => {
        await page.click('[data-action="sample"]');
        await page.waitForSelector('[data-action="fix-all"]');
        await page.click('[data-action="fix-all"]');
        await page.waitForSelector('[data-action="undo"]:not(:disabled)');
        await new Promise((resolve) => setTimeout(resolve, 2000));
        await page.evaluate(() => document.querySelector('.summary-card').scrollIntoView({ block: 'start' }));
      },
    },
  ],
};
