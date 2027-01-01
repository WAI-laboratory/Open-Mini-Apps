/** Store screenshots for Atlantis, driven through the real app. Not packaged. */
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function ready(page) {
  await page.waitForFunction(() => Boolean(window.__atlantis && window.__atlantis.getCity()), { timeout: 15000 });
  const mode = await page.evaluate(() => window.__atlantis.getMode());
  if (mode !== 'webgl2') throw new Error(`Atlantis screenshots need WebGL2, got: ${mode}`);
  // Let the startup hint finish its real auto-hide so the diorama reads cleanly.
  await page.waitForFunction(() => document.getElementById('at-hint')?.classList.contains('is-hidden'), { timeout: 8000 });
}

async function atTarget(page, targetSeconds, settle = 380) {
  await page.evaluate((t) => window.__atlantis.setTime(t), Math.max(0, targetSeconds - settle / 1000));
  await wait(settle);
}

module.exports = {
  shots: [
    {
      name: '1-harbor-life',
      scheme: 'light',
      locale: 'en-US',
      before: async (page) => {
        await ready(page);
        await atTarget(page, 4.3);
      },
    },
    {
      name: '2-piazza-crystal',
      scheme: 'light',
      locale: 'en-US',
      before: async (page) => {
        await ready(page);
        await atTarget(page, 18.6);
      },
    },
    {
      name: '3-campanile-bridge',
      scheme: 'light',
      locale: 'en-US',
      before: async (page) => {
        await ready(page);
        await atTarget(page, 35.7);
      },
    },
    {
      name: '4-harbor-steering-ko',
      scheme: 'light',
      locale: 'ko-KR',
      before: async (page) => {
        await ready(page);
        await page.evaluate(() => window.__atlantis.setTime(72.2));
        await wait(120);
        // Take the controls with a drag and look across the harbour mouth.
        await page.mouse.move(200, 500);
        await page.mouse.down();
        await page.mouse.move(180, 505, { steps: 6 });
        await page.mouse.up();
        await wait(320);
      },
    },
  ],
};
