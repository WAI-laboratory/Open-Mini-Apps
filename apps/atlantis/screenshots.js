/** Store screenshots for Atlantis, driven through the real app. Not packaged. */
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function ready(page) {
  await page.waitForFunction(() => Boolean(window.__atlantis && window.__atlantis.getCity()), { timeout: 15000 });
}
async function at(page, seconds) {
  await page.evaluate((t) => window.__atlantis.setTime(t), seconds);
  await wait(500);
}

module.exports = {
  shots: [
    {
      name: '1-garden-city',
      scheme: 'light',
      locale: 'en-US',
      before: async (page) => {
        await ready(page);
        await at(page, 1.5);
      },
    },
    {
      name: '2-crystal-lotus',
      scheme: 'light',
      locale: 'en-US',
      before: async (page) => {
        await ready(page);
        await at(page, 27);
      },
    },
    {
      name: '3-steering-ko',
      scheme: 'light',
      locale: 'ko-KR',
      before: async (page) => {
        await ready(page);
        await at(page, 48);
        // Take the controls and look toward the center.
        await page.mouse.move(210, 520);
        await page.mouse.down();
        await page.mouse.move(150, 540, { steps: 8 });
        await page.mouse.up();
        await wait(300);
      },
    },
  ],
};
