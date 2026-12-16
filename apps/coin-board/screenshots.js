/** Store screenshots for Coin Board, as a US device sees them. Not packaged. */
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function appReady(page) {
  await page.waitForSelector('.cb-board-slot, .cb-convert-slot', { timeout: 15000 });
  await page
    .waitForFunction(() => document.querySelectorAll('.cb-quote-select option').length > 1, { timeout: 15000 })
    .catch(() => undefined);
  await pause(350);
}

async function showBoard(page) {
  await appReady(page);
  if (!(await page.$('.cb-board-slot'))) {
    await page.$$eval('.mk-segments button', (buttons) => buttons[0].click());
    await page.waitForSelector('.cb-board-slot');
  }
  await page.waitForSelector('.cb-row', { timeout: 15000 });
  await pause(250);
}

async function showConvert(page) {
  await appReady(page);
  if (!(await page.$('.cb-convert-slot'))) {
    await page.$$eval('.mk-segments button', (buttons) => buttons[1].click());
    await page.waitForSelector('.cb-amount-input');
  }
  await page.waitForFunction(
    () => {
      const el = document.querySelector('.cb-result-value');
      return Boolean(el && el.textContent && el.textContent.trim() !== '—');
    },
    { timeout: 10000 },
  );
  await pause(250);
}

module.exports = {
  shots: [
    {
      name: '1-board-light',
      scheme: 'light',
      locale: 'en-US',
      before: showBoard,
    },
    {
      name: '2-board-dark',
      scheme: 'dark',
      locale: 'en-US',
      before: async (page) => {
        await showBoard(page);
        await page.select('.cb-quote-select', 'KRW');
        await pause(350);
      },
    },
    {
      name: '3-convert-light',
      scheme: 'light',
      locale: 'en-US',
      before: showConvert,
    },
    {
      name: '4-picker-dark',
      scheme: 'dark',
      locale: 'en-US',
      before: async (page) => {
        await showConvert(page);
        await page.click('.cb-asset-button.is-from');
        await page.waitForSelector('dialog.cb-picker');
        await pause(300);
      },
    },
  ],
};
