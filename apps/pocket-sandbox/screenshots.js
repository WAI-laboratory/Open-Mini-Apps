/** Store screenshots. Not part of the package. */
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function boot(page) {
  await page.waitForFunction(() => Boolean(globalThis.__pocketSandbox));
  await wait(700);
}

async function hideHint(page) {
  await page.evaluate(() => {
    const close = document.querySelector('.ps-hint-close');
    if (close) close.click();
    const hint = document.querySelector('.ps-hint');
    if (hint) hint.hidden = true;
  });
  await wait(260);
}

async function load(page, id, steps = 0) {
  await page.evaluate((experiment) => globalThis.__pocketSandbox.loadExperiment(experiment), id);
  if (steps) {
    await page.evaluate((count) => globalThis.__pocketSandbox.step(count), steps);
  }
  await page.evaluate(() => globalThis.__pocketSandbox.pause());
  await wait(240);
}

async function chooseCategory(page, category) {
  await page.evaluate((value) => {
    const button = document.querySelector(`[data-category="${value}"]`);
    if (button) button.click();
  }, category);
  await wait(180);
}

async function chooseMaterial(page, key) {
  await page.evaluate((value) => {
    const button = document.querySelector(`[data-material-key="${value}"]`);
    if (button) button.click();
  }, key);
  await wait(180);
}

async function choose(page, category, key) {
  await chooseCategory(page, category);
  await chooseMaterial(page, key);
  await chooseCategory(page, category);
  await wait(180);
}

module.exports = {
  shots: [
    {
      name: '1-volcano',
      scheme: 'dark',
      locale: 'en-US',
      before: async (page) => {
        await boot(page);
        await load(page, 'volcano', 220);
        await hideHint(page);
        await choose(page, 'liquid', 'lava');
        await page.evaluate(() => globalThis.__pocketSandbox.render());
      },
    },
    {
      name: '2-forest',
      scheme: 'dark',
      locale: 'en-US',
      before: async (page) => {
        await boot(page);
        await load(page, 'forest', 360);
        await hideHint(page);
        await choose(page, 'organic', 'plant');
        await page.evaluate(() => globalThis.__pocketSandbox.render());
      },
    },
    {
      name: '3-temperature',
      scheme: 'dark',
      locale: 'en-US',
      before: async (page) => {
        await boot(page);
        await load(page, 'volcano', 260);
        await hideHint(page);
        await page.evaluate(() => globalThis.__pocketSandbox.setMode('temperature'));
        await choose(page, 'energy', 'heat');
        await page.evaluate(() => globalThis.__pocketSandbox.render());
      },
    },
    {
      name: '4-experiments',
      scheme: 'dark',
      locale: 'en-US',
      before: async (page) => {
        await boot(page);
        await load(page, 'volcano', 60);
        await hideHint(page);
        await page.evaluate(() => globalThis.__pocketSandbox.openExperiments());
        await wait(560);
      },
    },
    {
      name: '5-challenges',
      scheme: 'dark',
      locale: 'en-US',
      before: async (page) => {
        await boot(page);
        await hideHint(page);
        await page.evaluate(() => globalThis.__pocketSandbox.openChallenges());
        await wait(300);
        await page.evaluate(() => document.querySelectorAll('.ps-challenge-start')[0].click());
        await page.waitForFunction(() => document.querySelector('.ps-dialog')?.getAttribute('aria-label') === 'Challenge complete', { timeout: 20_000 });
        await wait(350);
        await page.evaluate(() => {
          const close = document.querySelector('.ps-dialog-close');
          if (close) close.click();
        });
        await wait(450);
        await page.evaluate(() => globalThis.__pocketSandbox.pause());
        await page.evaluate(() => globalThis.__pocketSandbox.openChallenges());
        await wait(500);
      },
    },
    {
      name: '6-worlds',
      scheme: 'dark',
      locale: 'en-US',
      before: async (page) => {
        await boot(page);
        await hideHint(page);
        await page.evaluate(() => globalThis.__pocketSandbox.openWorlds());
        await wait(500);
      },
    },
    {
      name: '7-circuit-landscape',
      scheme: 'dark',
      locale: 'en-US',
      before: async (page) => {
        await page.setViewport({ width: 844, height: 390, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
        await boot(page);
        await load(page, 'circuit', 0);
        await hideHint(page);
        await page.evaluate(() => {
          const app = globalThis.__pocketSandbox;
          const world = app.world;
          const y = Math.round(world.height * 0.5);
          for (let x = Math.round(world.width * 0.43); x <= Math.round(world.width * 0.57); x += 1) {
            app.paint('metal', x, y, 1);
          }
          app.paint('electricity', Math.round(world.width * 0.18), y, 2);
          app.step(28);
          app.pause();
          app.setMode('electric');
        });
        await choose(page, 'energy', 'electricity');
        await page.evaluate(() => globalThis.__pocketSandbox.render());
        await wait(300);
      },
    },
  ],
};
