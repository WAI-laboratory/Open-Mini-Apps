/** Store screenshots for Night Street, driven through the real app. Not packaged. */
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function ready(page) {
  await page.waitForFunction(() => Boolean(window.__nightStreet && window.__nightStreet.getState), { timeout: 15000 });
}

async function view(page, next) {
  await page.evaluate((state) => {
    window.__nightStreet.setPaused(true);
    window.__nightStreet.setView(state);
  }, next);
  await wait(700);
}

module.exports = {
  shots: [
    {
      name: '1-after-rain',
      scheme: 'dark',
      locale: 'en-US',
      before: async (page) => {
        await ready(page);
        await view(page, { seed: 'rain', z: 41, look: 0 });
      },
    },
    {
      name: '2-neon-look',
      scheme: 'dark',
      locale: 'en-US',
      before: async (page) => {
        await ready(page);
        await view(page, { seed: 'neon', z: 118, look: 0.5, hold: true });
      },
    },
    {
      name: '3-harbor-ko',
      scheme: 'dark',
      locale: 'ko-KR',
      before: async (page) => {
        await ready(page);
        await view(page, { seed: 'harbor', z: 74, look: 0 });
      },
    },
  ],
};
