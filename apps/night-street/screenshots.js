/** Store screenshots for Night Street, driven through the real app. Not packaged. */
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function ready(page) {
  await page.waitForFunction(() => Boolean(window.__nightStreet && window.__nightStreet.getState), { timeout: 15000 });
  // Freeze the scene clock deterministically: reduced motion + pause holds
  // rain, cars and sign flicker at the current frame while keeping the HUD.
  await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
  await page.waitForFunction(
    () => {
      const state = window.__nightStreet.getState();
      return state.reduced === true && state.paused === true;
    },
    { timeout: 15000 }
  );
  const state = await page.evaluate(() => window.__nightStreet.getState());
  if (state.renderer !== 'webgl2') {
    throw new Error(`Night Street screenshots need the WebGL2 renderer (got ${state.renderer}: ${state.glError || 'no detail'})`);
  }
}

async function view(page, next) {
  await page.evaluate((state) => {
    window.__nightStreet.setPaused(true);
    window.__nightStreet.setView({ ...state, hud: true });
  }, next);
  await wait(850);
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
    {
      name: '4-puddle-mirror',
      scheme: 'dark',
      locale: 'en-US',
      before: async (page) => {
        await ready(page);
        await view(page, { seed: 'lagoon', z: 180, look: -0.55, hold: true });
      },
    },
  ],
};
