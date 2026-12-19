/** Store screenshots. Not part of the package. */
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function ready(page) {
  await page.waitForFunction(() => Boolean(window.__pocketCivilization?.getWorld?.()));
}

async function prepare(page, years) {
  await page.evaluate((count) => {
    const pc = window.__pocketCivilization;
    pc.scenario('age-of-trade');
    pc.setPaused(true);
    pc.step(360 * count);
    const world = pc.getWorld();
    const alive = world.settlements.filter((settlement) => settlement.alive).sort((a, b) => b.population - a.population);
    const focus = alive.slice(0, 4);
    if (focus.length) {
      const minX = Math.min(...focus.map((settlement) => settlement.x));
      const maxX = Math.max(...focus.map((settlement) => settlement.x));
      const minY = Math.min(...focus.map((settlement) => settlement.y));
      const maxY = Math.max(...focus.map((settlement) => settlement.y));
      const zoom = Math.max(3.3, Math.min(6.2, 390 / Math.max(24, maxX - minX + 18), 844 / Math.max(34, maxY - minY + 18)));
      pc.setCamera((minX + maxX) / 2, (minY + maxY) / 2 - 2, zoom);
    }
    pc.setPaused(false);
    document.querySelector('.pc-hint')?.remove();
    document.querySelector('.mk-toast')?.remove();
  }, years);
  await wait(900);
  await page.evaluate(() => {
    document.querySelector('.pc-hint')?.remove();
    document.querySelector('.mk-toast')?.remove();
    document.activeElement?.blur?.();
  });
}

module.exports = {
  shots: [
    { name: '0-village', scheme: 'light', locale: 'en-US' },
    {
      name: '1-living-world',
      scheme: 'light',
      locale: 'en-US',
      before: async (page) => {
        await ready(page);
        await prepare(page, 30);
        await page.evaluate(() => window.__pocketCivilization.setOverlay('kingdoms'));
        await wait(700);
      },
    },
    {
      name: '2-god-powers',
      scheme: 'dark',
      locale: 'en-US',
      before: async (page) => {
        await ready(page);
        await prepare(page, 24);
        await page.evaluate(() => window.__pocketCivilization.setOverlay('natural'));
        await page.click('.pc-cat[data-category="nature"]');
        await wait(250);
        await page.click('.pc-power[data-power="rain"]');
        await page.mouse.click(250, 300);
        await wait(700);
        await page.evaluate(() => { document.querySelector('.mk-toast')?.remove(); document.activeElement?.blur?.(); });
      },
    },
    {
      name: '3-chronicle',
      scheme: 'light',
      locale: 'en-US',
      before: async (page) => {
        await ready(page);
        await prepare(page, 36);
        await page.evaluate(() => window.__pocketCivilization.openChronicle());
        await wait(600);
        await page.evaluate(() => { document.querySelector('.mk-toast')?.remove(); document.activeElement?.blur?.(); });
      },
    },
    {
      name: '4-kingdom',
      scheme: 'dark',
      locale: 'en-US',
      before: async (page) => {
        await ready(page);
        await prepare(page, 36);
        const id = await page.evaluate(() => {
          const pc = window.__pocketCivilization;
          const world = pc.getWorld();
          return world.kingdoms.filter((kingdom) => kingdom.active).sort((a, b) => b.military - a.military)[0]?.id;
        });
        if (id) await page.evaluate((kingdomId) => window.__pocketCivilization.openKingdom(kingdomId), id);
        await wait(600);
        await page.evaluate(() => { document.querySelector('.mk-toast')?.remove(); document.activeElement?.blur?.(); });
      },
    },
  ],
};
