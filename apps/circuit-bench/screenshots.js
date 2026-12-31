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
    {
      name: '8-board-weather-light',
      scheme: 'light',
      locale: 'en-US',
      before: async (page) => {
        await openBoard(page);
        await clickBoardPreset(page, 'weather');
        await wait(400);
        await scrollBoardWorkbench(page);
      },
    },
    {
      name: '9-board-plotter-dark',
      scheme: 'dark',
      locale: 'en-US',
      before: async (page) => {
        await openBoard(page);
        await clickBoardPreset(page, 'distance');
        await page.evaluate(() => document.querySelectorAll('.cb-serial-view button')[1].click());
        // Move the object so the graph has a shape.
        for (const distance of [70, 85, 95, 80, 55, 35, 20, 15, 25, 45]) {
          await page.evaluate((fraction) => {
            const canvas = document.querySelector('.cb-board-canvas');
            const rect = canvas.getBoundingClientRect();
            const at = (x) => ({ pointerId: 1, bubbles: true, pointerType: 'touch', clientX: rect.left + (x / 360) * rect.width, clientY: rect.top + (215 / 516) * rect.height });
            canvas.dispatchEvent(new PointerEvent('pointerdown', at(30)));
            canvas.dispatchEvent(new PointerEvent('pointermove', at(72 + fraction * 96)));
            canvas.dispatchEvent(new PointerEvent('pointerup', at(72 + fraction * 96)));
          }, distance / 400);
          await wait(320);
        }
        await scrollTo(page, '.cb-serial-card', 12);
      },
    },
    {
      name: '10-board-pir-alarm-dark',
      scheme: 'dark',
      locale: 'en-US',
      before: async (page) => {
        await openBoard(page);
        await clickBoardPreset(page, 'motion-alarm');
        await page.evaluate(() => {
          const canvas = document.querySelector('.cb-board-canvas');
          const rect = canvas.getBoundingClientRect();
          const at = { pointerId: 1, bubbles: true, pointerType: 'touch', clientX: rect.left + (94 / 360) * rect.width, clientY: rect.top + (214 / 516) * rect.height };
          canvas.dispatchEvent(new PointerEvent('pointerdown', at));
          canvas.dispatchEvent(new PointerEvent('pointerup', at));
        });
        await wait(250);
        await scrollBoardWorkbench(page);
      },
    },
    {
      name: '11-board-seven-segment-light',
      scheme: 'light',
      locale: 'en-US',
      before: async (page) => {
        await openBoard(page);
        await clickBoardPreset(page, 'seven-counter');
        for (let i = 0; i < 3; i += 1) {
          await page.evaluate(() => {
            const canvas = document.querySelector('.cb-board-canvas');
            const rect = canvas.getBoundingClientRect();
            const at = { pointerId: 1, bubbles: true, pointerType: 'touch', clientX: rect.left + (94 / 360) * rect.width, clientY: rect.top + (214 / 516) * rect.height };
            canvas.dispatchEvent(new PointerEvent('pointerdown', at));
          });
          await wait(55);
          await page.evaluate(() => {
            const canvas = document.querySelector('.cb-board-canvas');
            const rect = canvas.getBoundingClientRect();
            const at = { pointerId: 1, bubbles: true, pointerType: 'touch', clientX: rect.left + (94 / 360) * rect.width, clientY: rect.top + (214 / 516) * rect.height };
            canvas.dispatchEvent(new PointerEvent('pointerup', at));
          });
          await wait(55);
        }
        await scrollBoardWorkbench(page);
      },
    },
    {
      name: '12-board-custom-builder-dark',
      scheme: 'dark',
      locale: 'en-US',
      before: async (page) => {
        await openBoard(page);
        await clickBoardPreset(page, 'blank');
        await page.evaluate(() => document.querySelector('[data-new-part]').click());
        await page.waitForSelector('.cb-builder');
        await page.type('.cb-builder input.mk-input', 'Water probe');
        await page.select('.cb-builder select', 'analog');
        await page.evaluate(() => document.querySelector('.mk-sheet-header button.confirm').click());
        await page.waitForFunction(() => !document.querySelector('.cb-builder'));
        await page.evaluate(() => document.querySelector('[data-new-part]').click());
        await page.waitForSelector('.cb-builder-row');
        await page.evaluate(() => {
          const row = document.querySelector('.cb-builder-row');
          [...row.querySelectorAll('button')].find((node) => node.textContent.trim() === 'Edit').click();
        });
        await wait(200);
      },
    },
  ],
};
