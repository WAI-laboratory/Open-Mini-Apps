/** Store screenshots for Seed City, driven through the real UI. Not packaged. */
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function waitForCity(page) {
  await page.waitForFunction(() => Boolean(window.__seedCity && window.__seedCity.getCity()), { timeout: 15000 });
  await wait(900);
}

async function buildSeed(page, seed) {
  await page.evaluate((value) => {
    const input = document.getElementById('sc-input');
    input.value = value;
    document.getElementById('sc-form').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
  }, seed);
  await wait(700);
}

module.exports = {
  shots: [
    {
      name: '1-today',
      scheme: 'dark',
      locale: 'en-US',
      before: async (page) => {
        await waitForCity(page);
      },
    },
    {
      name: '2-tokyo',
      scheme: 'dark',
      locale: 'en-US',
      before: async (page) => {
        await waitForCity(page);
        await buildSeed(page, 'tokyo');
        // Give the orbit a small drag so the skyline shows depth.
        await page.mouse.move(200, 420);
        await page.mouse.down();
        await page.mouse.move(150, 445, { steps: 6 });
        await page.mouse.up();
        await wait(500);
      },
    },
    {
      name: '3-busan-ko',
      scheme: 'dark',
      locale: 'ko-KR',
      before: async (page) => {
        await waitForCity(page);
        await buildSeed(page, '부산');
      },
    },
  ],
};
