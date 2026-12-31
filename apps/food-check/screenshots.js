/** Store screenshots for Food Check, as a US phone sees it. Not packaged. */
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function checkBarcode(page, code) {
  await page.waitForSelector('.fc-barcode-input');
  await page.type('.fc-barcode-input', code);
  await page.click('.fc-check-button');
  await page.waitForSelector('.fc-product-name', { timeout: 30000 });
  await pause(1400);
}

module.exports = {
  shots: [
    {
      name: '1-home-light',
      scheme: 'light',
      locale: 'en-US',
    },
    {
      name: '2-product-light',
      scheme: 'light',
      locale: 'en-US',
      before: (page) => checkBarcode(page, '049000042566'),
    },
    {
      name: '3-details-light',
      scheme: 'light',
      locale: 'en-US',
      before: async (page) => {
        await checkBarcode(page, '3017620422003');
        await page.evaluate(() => {
          const card = document.querySelectorAll('.fc-card')[2];
          if (card) window.scrollTo(0, card.getBoundingClientRect().top + window.scrollY - 14);
        });
        await pause(400);
      },
    },
    {
      name: '4-home-recent-dark',
      scheme: 'dark',
      locale: 'en-US',
      before: async (page) => {
        await page.waitForSelector('.fc-recent-row', { timeout: 10000 });
        await pause(300);
      },
    },
    {
      name: '5-product-dark',
      scheme: 'dark',
      locale: 'en-US',
      before: (page) => checkBarcode(page, '3017620422003'),
    },
  ],
};
