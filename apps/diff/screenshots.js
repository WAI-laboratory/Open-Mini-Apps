module.exports = {
  shots: [
    {
      name: '1-light',
      scheme: 'light',
      before: async (page) => {
        await page.$$eval('textarea', (areas) => {
          areas[0].value = 'The quick brown fox\njumps over the lazy dog.\nSecond line stays.';
          areas[1].value = 'The quick red fox\njumps over the lazy dog.\nA new line appears.';
          areas.forEach((area) => area.dispatchEvent(new Event('input', { bubbles: true })));
        });
        await page.evaluate(() => {
          const button = [...document.querySelectorAll('button')].find((node) => /Compare|비교/.test(node.textContent || ''));
          if (button) button.click();
          const view = document.querySelector('.diff-view');
          if (view) view.scrollIntoView({ block: 'start' });
        });
      },
    },
    {
      name: '2-dark',
      scheme: 'dark',
      before: async (page) => {
        await page.$$eval('textarea', (areas) => {
          areas[0].value = 'alpha\nbeta\ngamma';
          areas[1].value = 'alpha\nBETA\ngamma';
          areas.forEach((area) => area.dispatchEvent(new Event('input', { bubbles: true })));
        });
        await page.evaluate(() => {
          const button = [...document.querySelectorAll('button')].find((node) => /Compare|비교/.test(node.textContent || ''));
          if (button) button.click();
          const view = document.querySelector('.diff-view');
          if (view) view.scrollIntoView({ block: 'start' });
        });
      },
    },
  ],
};
