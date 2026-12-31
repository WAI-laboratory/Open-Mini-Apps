/** Store screenshots for Circuit Bench, driven through the real UI. Not packaged. */
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function clickPreset(page, id) {
  await page.waitForSelector(`[data-preset="${id}"]`);
  await page.evaluate((preset) => document.querySelector(`[data-preset="${preset}"]`).click(), id);
  await wait(450);
}

async function scrollTo(page, selector, offset = 10) {
  await page.evaluate(([target, gap]) => {
    const node = document.querySelector(target);
    if (!node) return;
    const top = node.getBoundingClientRect().top + window.scrollY - gap;
    window.scrollTo(0, Math.max(0, top));
  }, [selector, offset]);
  await wait(250);
}

async function openBoard(page) {
  await page.waitForSelector('.mk-segments');
  await page.evaluate(() => {
    const tab = [...document.querySelectorAll('.mk-segments button')].find((node) => (node.textContent || '').trim() === 'Board');
    if (tab) tab.click();
  });
  await page.waitForSelector('.cb-board-canvas');
  await wait(350);
}

async function clickBoardPreset(page, id) {
  await page.waitForSelector(`.cb-board-lab [data-preset="${id}"]`);
  await page.evaluate((preset) => document.querySelector(`.cb-board-lab [data-preset="${preset}"]`).click(), id);
  await wait(320);
}

async function scrollBoardWorkbench(page) {
  await page.evaluate(() => {
    const node = document.querySelector('.cb-workbench-card');
    if (!node) return;
    const top = node.getBoundingClientRect().top + window.scrollY - 160;
    window.scrollTo(0, Math.max(0, top));
  });
  await wait(180);
}

module.exports = {
  shots: [
    {
      name: '1-led-light',
      scheme: 'light',
      locale: 'en-US',
      before: async (page) => {
        await page.waitForSelector('.cb-canvas');
        await wait(500);
      },
    },
    {
      name: '2-two-led-dark',
      scheme: 'dark',
      locale: 'en-US',
      before: async (page) => {
        await page.waitForSelector('.cb-canvas');
        await clickPreset(page, 'two-led');
        await wait(500);
      },
    },
    {
      name: '3-inspector-light',
      scheme: 'light',
      locale: 'en-US',
      before: async (page) => {
        await page.waitForSelector('.cb-canvas');
        await clickPreset(page, 'led');
        await page.evaluate(() => document.querySelector('[data-part="R1"]').click());
        await wait(300);
        await scrollTo(page, '.cb-panel', 12);
      },
    },
    {
      name: '4-readout-dark',
      scheme: 'dark',
      locale: 'en-US',
      before: async (page) => {
        await page.waitForSelector('.cb-canvas');
        await clickPreset(page, 'divider');
        await wait(450);
        await scrollTo(page, '.cb-panel', 12);
      },
    },
    {
      name: '5-board-blink-light',
      scheme: 'light',
      locale: 'en-US',
      before: async (page) => {
        await openBoard(page);
        await scrollBoardWorkbench(page);
        // Start Blink near the end of the callback so it is in its "on" phase
        // when the screenshot is taken ~300 ms later.
        await page.evaluate(() => document.querySelector('.cb-run-btn').click());
        await wait(80);
      },
    },
    {
      name: '6-board-night-light-dark',
      scheme: 'dark',
      locale: 'en-US',
      before: async (page) => {
        await openBoard(page);
        await clickBoardPreset(page, 'night-light');
        await wait(350);
        await scrollBoardWorkbench(page);
      },
    },
    {
      name: '7-board-editor-light',
      scheme: 'light',
      locale: 'en-US',
      before: async (page) => {
        await openBoard(page);
        await clickBoardPreset(page, 'rgb-mixer');
        await wait(400);
        await scrollTo(page, '.cb-sketch-card', 12);
      },
    },
  ],
};
