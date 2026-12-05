/** Store screenshots, driven through the real UI. Not part of the package. */
async function fillSheet(page, name, step, target) {
  const inputs = await page.$$('dialog input');
  await inputs[0].click({ clickCount: 3 });
  await inputs[0].type(name);
  await inputs[1].click({ clickCount: 3 });
  await inputs[1].type(step);
  if (target) await inputs[2].type(target);
  await page.click('dialog .mk-sheet-header button.confirm');
  await new Promise((r) => setTimeout(r, 150));
}

async function tap(page, selector, times) {
  for (let i = 0; i < times; i += 1) await page.click(selector);
}

module.exports = {
  shots: [
    {
      name: '1-counters',
      scheme: 'light',
      locale: 'en-US',
      before: async (page) => {
        await page.click('.counter-name');
        await fillSheet(page, 'Laps', '1', '');
        await tap(page, '.counter:nth-child(1) .plus', 12);
        await page.click('.mk-actions .mk-button.block');
        await fillSheet(page, 'Push-ups', '10', '100');
        await tap(page, '.counter:nth-child(2) .plus', 6);
        await page.evaluate(() => window.scrollTo(0, 0));
        // Let the "Saved" toast go away.
        await new Promise((r) => setTimeout(r, 2000));
      },
    },
    {
      name: '2-scoreboard',
      scheme: 'dark',
      locale: 'en-US',
      before: async (page) => {
        await page.click('.mk-segments button:nth-child(2)');
        await page.click('.board-actions .mk-button:nth-child(3)');
        const inputs = await page.$$('dialog input');
        for (const [input, name] of [
          [inputs[0], 'Tigers'],
          [inputs[1], 'Bears'],
        ]) {
          await input.click({ clickCount: 3 });
          await input.type(name);
        }
        await page.click('dialog .mk-sheet-header button.confirm');
        await new Promise((r) => setTimeout(r, 150));
        await tap(page, '.side-a .side-tap', 21);
        await tap(page, '.side-b .side-tap', 18);
      },
    },
  ],
};
