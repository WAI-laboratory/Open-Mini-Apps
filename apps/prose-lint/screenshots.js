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
      name: '2-suggestions-dark',
      scheme: 'dark',
      locale: 'en-US',
      before: async (page) => {
        await page.click('[data-action="sample"]');
        await page.waitForSelector('.summary-card');
        await page.evaluate(() => document.querySelector('.summary-card').scrollIntoView({ block: 'start' }));
      },
    },
    {
      name: '3-style-korean-light',
      scheme: 'light',
      locale: 'ko-KR',
      before: async (page) => {
        await page.click('[data-action="sample"]');
        await page.waitForSelector('.issue-filters');
        await page.evaluate(() => {
          const chip = [...document.querySelectorAll('.issue-filters .mk-chip')].find((node) => node.textContent.trim().startsWith('문체'));
          if (chip) chip.click();
        });
        await page.waitForSelector('.issue-style');
        await page.evaluate(() => document.querySelector('.issues-section').scrollIntoView({ block: 'start' }));
      },
    },
    {
      name: '4-clean-dark',
      scheme: 'dark',
      locale: 'en-US',
      before: async (page) => {
        await page.$eval('textarea', (area) => {
          area.value = 'The kitchen was quiet in the morning. She made tea and watched the rain. A small bird landed on the sill.';
          area.dispatchEvent(new Event('input', { bubbles: true }));
        });
        await new Promise((resolve) => setTimeout(resolve, 300));
        await page.waitForSelector('.summary-card');
        await page.evaluate(() => document.querySelector('.summary-card').scrollIntoView({ block: 'start' }));
      },
    },
  ],
};
