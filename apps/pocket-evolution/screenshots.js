/** Store screenshots for Pocket Evolution. Not packaged. */
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function ready(page) {
  await page.waitForFunction(() => Boolean(globalThis.__pocketEvolution && globalThis.__pocketEvolution.world), { timeout: 20000 });
  await wait(900);
}

async function clickText(page, text) {
  const clicked = await page.evaluate((label) => {
    const node = [...document.querySelectorAll('button')].find((button) => (button.textContent || '').trim().toLowerCase().includes(label.toLowerCase()));
    if (node) node.click();
    return Boolean(node);
  }, text);
  await wait(250);
  return clicked;
}

async function beginIfNeeded(page) {
  const onboarding = await page.evaluate(() => !document.querySelector('.pe-onboarding')?.hidden);
  if (onboarding) {
    await clickText(page, 'Begin a world');
    await wait(2200);
  }
  await ready(page);
}

async function pause(page) {
  const running = await page.evaluate(() => globalThis.__pocketEvolution?.running);
  if (running) {
    await page.evaluate(() => {
      const button = document.querySelector('.pe-top-actions .pe-round');
      if (button) button.click();
    });
    await wait(650);
  }
}

async function run(page, seconds) {
  await page.evaluate(() => {
    const app = globalThis.__pocketEvolution;
    app.speed = 10;
    app.settings.speed = 10;
  });
  await wait(seconds * 1000);
}

async function openDataSheet(page, tab) {
  await page.evaluate(() => {
    const button = document.querySelectorAll('.pe-dock-button')[3];
    if (button) button.click();
  });
  await wait(650);
  if (tab) {
    await page.evaluate((label) => {
      const button = [...document.querySelectorAll('.pe-tabs button')].find((node) => node.textContent === label);
      if (button) button.click();
    }, tab);
    await wait(650);
  }
}

async function beginGenesis(page) {
  await page.evaluate(() => {
    const worlds = document.querySelectorAll('.pe-dock-button')[4];
    if (worlds) worlds.click();
  });
  await wait(450);
  await clickText(page, 'New world');
  await wait(500);
  await page.evaluate(() => {
    const toggle = [...document.querySelectorAll('dialog[open] .pe-toggle')][0];
    if (toggle) toggle.click();
  });
  await wait(250);
  await page.evaluate(() => {
    const button = [...document.querySelectorAll('dialog[open] .pe-button.primary')].find((node) => (node.textContent || '').includes('Begin a world'));
    if (button) button.click();
  });
  await wait(2800);
  await ready(page);
}

module.exports = {
  shots: [
    {
      name: '01-onboarding',
      scheme: 'dark',
      locale: 'en-US',
      before: async (page) => {
        await page.waitForSelector('.pe-onboarding', { timeout: 15000 });
        await wait(1800);
      },
    },
    {
      name: '02-living-world',
      scheme: 'dark',
      locale: 'en-US',
      before: async (page) => {
        await page.waitForSelector('.pe-onboarding', { timeout: 15000 });
        await wait(800);
        await clickText(page, 'Begin a world');
        await wait(2200);
        await ready(page);
        await run(page, 9);
        await pause(page);
        await wait(800);
      },
    },
    {
      name: '03-specimen',
      scheme: 'dark',
      locale: 'en-US',
      before: async (page) => {
        await beginIfNeeded(page);
        await pause(page);
        const point = await page.evaluate(() => {
          const app = globalThis.__pocketEvolution;
          const candidates = app.world.organisms.filter((org) => org.alive).sort((a, b) => b.radius - a.radius);
          const org = candidates[0];
          if (!org) return null;
          app.renderer.camera.zoom = 2.05;
          app.renderer.snapTo(org.x, org.y);
          return app.renderer.worldToScreen(org.x, org.y);
        });
        if (point) {
          await page.mouse.click(point.x, point.y);
          await wait(650);
        }
      },
    },
    {
      name: '04-analytics',
      scheme: 'dark',
      locale: 'en-US',
      before: async (page) => {
        await beginIfNeeded(page);
        await pause(page);
        await openDataSheet(page, null);
      },
    },
    {
      name: '05-traits',
      scheme: 'dark',
      locale: 'en-US',
      before: async (page) => {
        await beginIfNeeded(page);
        await pause(page);
        await openDataSheet(page, 'Life');
      },
    },
    {
      name: '06-species-creator',
      scheme: 'dark',
      locale: 'en-US',
      before: async (page) => {
        await beginIfNeeded(page);
        await pause(page);
        await page.evaluate(() => {
          const button = document.querySelectorAll('.pe-dock-button')[1];
          if (button) button.click();
        });
        await wait(650);
        await page.evaluate(() => {
          const preset = [...document.querySelectorAll('.pe-preset-chip')].find((node) => node.textContent === 'Apex Predator');
          if (preset) preset.click();
        });
        await wait(750);
      },
    },
    {
      name: '07-world-tools',
      scheme: 'dark',
      locale: 'en-US',
      before: async (page) => {
        await beginIfNeeded(page);
        await pause(page);
        await page.evaluate(() => {
          const button = document.querySelectorAll('.pe-dock-button')[0];
          if (button) button.click();
        });
        await wait(650);
      },
    },
    {
      name: '08-lineage-tree',
      scheme: 'dark',
      locale: 'en-US',
      before: async (page) => {
        await beginIfNeeded(page);
        await pause(page);
        await beginGenesis(page);
        await run(page, 30);
        await pause(page);
        await wait(900);
        await openDataSheet(page, 'Lineages');
      },
    },
    {
      name: '09-challenges',
      scheme: 'dark',
      locale: 'en-US',
      before: async (page) => {
        await beginIfNeeded(page);
        await pause(page);
        await page.evaluate(() => {
          const menu = document.querySelectorAll('.pe-top-actions .pe-round')[2];
          if (menu) menu.click();
        });
        await wait(450);
        await clickText(page, 'challenge');
        await wait(700);
      },
    },
    {
      name: '10-light',
      scheme: 'light',
      locale: 'en-US',
      before: async (page) => {
        await beginIfNeeded(page);
        await pause(page);
        await page.evaluate(() => {
          const worlds = document.querySelectorAll('.pe-dock-button')[4];
          if (worlds) worlds.click();
        });
        await wait(450);
        await page.evaluate(() => {
          const card = [...document.querySelectorAll('.pe-world-open')].find((node) => !node.textContent.includes('Genesis'));
          if (card) card.click();
        });
        await wait(1400);
        await pause(page);
        await wait(700);
      },
    },
  ],
};
