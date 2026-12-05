/** Store screenshots, driven through the real UI. Not part of the package. */
const pause = (ms) => new Promise((r) => setTimeout(r, ms));

async function confirm(page) {
  await page.click('dialog .mk-sheet-header button.confirm');
  await pause(150);
}

async function renamePerson(page, index, name) {
  const chips = await page.$$('.mk-chip.person');
  await chips[index].click();
  const input = await page.$('dialog input');
  await input.click({ clickCount: 3 });
  await input.type(name);
  await confirm(page);
}

async function addItem(page, name, price, only) {
  await page.click('.mk-actions .mk-button.block');
  const inputs = await page.$$('dialog input');
  await inputs[0].type(name);
  await inputs[1].type(price);
  if (only) {
    // Clear "Everyone", then choose the people who shared it.
    await page.click('dialog .mk-chips .mk-chip:nth-child(1)');
    for (const n of only) await page.click(`dialog .mk-chips .mk-chip:nth-child(${n + 2})`);
  }
  await confirm(page);
}

module.exports = {
  shots: [
    {
      name: '1-even',
      scheme: 'light',
      locale: 'en-US',
      before: async (page) => {
        await page.type('.bill-input', '186.40');
        await page.click('.stepper .mk-button:last-child');
        await page.click('.stepper .mk-button:last-child');
        await (await page.$$('.mk-chips[aria-label="Each pays"] .mk-chip'))[1].click(); // round up to $1
        await page.evaluate(() => window.scrollTo(0, 0));
      },
    },
    {
      name: '2-by-item',
      scheme: 'dark',
      locale: 'en-US',
      before: async (page) => {
        await page.click('.mk-segments button:nth-child(2)');
        await page.click('.mk-chip.person + .mk-chip.person + .mk-chip');
        await pause(100);
        await renamePerson(page, 0, 'Ana');
        await renamePerson(page, 1, 'Bo');
        await renamePerson(page, 2, 'Cy');
        await addItem(page, 'Pizza', '30');
        await addItem(page, 'Wine', '42', [0, 1]);
        await addItem(page, 'Salad', '12', [2]);
        const fee = await page.$('input[aria-label^="Shared fee"]');
        await fee.type('5');
        await pause(200);
        await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
      },
    },
  ],
};
