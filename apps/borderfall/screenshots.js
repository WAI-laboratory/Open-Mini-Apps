/** Store screenshots for Borderfall, driven through the real UI. Not packaged. */
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function quickStart(page) {
  await page.click('.bf-menu-item.is-primary');
  await page.waitForSelector('.bf-setup-cta .bf-button');
  await page.click('.bf-setup-cta .bf-button');
  await page.waitForSelector('.bf-spawn-canvas');
  await wait(500);
  await page.click('.bf-spawn-actions .bf-button-primary');
  await page.waitForSelector('canvas.bf-canvas');
  await page.waitForSelector('.bf-rush:not([hidden])', { timeout: 15000 });
  await wait(1200);
  await page.click('.bf-rush button');
  await page.waitForFunction(() => window.__borderfall?.game?.phase === 'playing', { timeout: 15000 });
}

async function center(page, zoom = 3.6) {
  await page.evaluate((value) => {
    const game = window.__borderfall.game;
    window.__borderfall.renderer.centerOn(game.players[game.humanId].capital, value);
  }, zoom);
  await wait(350);
}

async function neutralPoint(page) {
  return page.evaluate(() => {
    const game = window.__borderfall.game;
    const renderer = window.__borderfall.renderer;
    const world = game.world;
    const human = game.players[game.humanId];
    const camera = renderer.getCamera();
    const rect = document.querySelector('canvas.bf-canvas').getBoundingClientRect();
    let best = null;
    let bestDistance = Infinity;
    for (let tile = 0; tile < game.owner.length; tile += 1) {
      if (game.owner[tile] !== -1 || (world.terrain[tile] !== 1 && world.terrain[tile] !== 2)) continue;
      const x = tile % world.width;
      const y = Math.floor(tile / world.width);
      const next = [tile - 1, tile + 1, tile - world.width, tile + world.width];
      if (!next.some((n) => n >= 0 && n < game.owner.length && game.owner[n] === human.id)) continue;
      const distance = (x + 0.5 - camera.x) ** 2 + (y + 0.5 - camera.y) ** 2;
      if (distance >= bestDistance) continue;
      bestDistance = distance;
      best = {
        tile,
        x: (x + 0.5 - camera.x) * camera.zoom + rect.width / 2 + rect.left,
        y: (y + 0.5 - camera.y) * camera.zoom + rect.height / 2 + rect.top,
      };
    }
    return best;
  });
}

async function expandAndFight(page) {
  await center(page, 4.2);
  for (let i = 0; i < 10; i += 1) {
    const point = await neutralPoint(page);
    if (!point) break;
    await page.mouse.click(point.x, point.y);
    await wait(420);
  }
  await page.click('.bf-speed-btn');
  await wait(120);
  await page.click('.bf-speed-btn');
  await wait(2400);
  await center(page, 3.4);
  await wait(300);
  const point = await neutralPoint(page);
  if (point) {
    await page.mouse.click(point.x, point.y);
    await wait(120);
  }
  await page.evaluate(() => {
    const alert = document.querySelector('.bf-alert');
    if (alert) alert.hidden = true;
  });
}

async function makeEnemyBorder(page) {
  const point = await neutralPoint(page);
  if (!point) return;
  const created = await page.evaluate((tile) => {
    const game = window.__borderfall.game;
    const world = game.world;
    const enemy = game.players[1];
    const cx = tile % world.width;
    const cy = Math.floor(tile / world.width);
    let count = 0;
    for (let dy = -10; dy <= 10; dy += 1) {
      for (let dx = -10; dx <= 10; dx += 1) {
        if (dx * dx + dy * dy > 100) continue;
        const next = (cy + dy) * world.width + (cx + dx);
        if (next < 0 || next >= game.owner.length) continue;
        if (world.terrain[next] !== 1 && world.terrain[next] !== 2) continue;
        if (game.owner[next] === 0) continue;
        game.owner[next] = 1;
        count += 1;
      }
    }
    enemy.tiles += count;
    enemy.capital = tile;
    game.mapDirty = true;
    return count > 0;
  }, point.tile);
  if (!created) return;
  await wait(500);
  const updated = await page.evaluate((tile) => {
    const game = window.__borderfall.game;
    const renderer = window.__borderfall.renderer;
    const world = game.world;
    const camera = renderer.getCamera();
    const rect = document.querySelector('canvas.bf-canvas').getBoundingClientRect();
    const x = tile % world.width;
    const y = Math.floor(tile / world.width);
    return {
      x: (x + 0.5 - camera.x) * camera.zoom + rect.width / 2 + rect.left,
      y: (y + 0.5 - camera.y) * camera.zoom + rect.height / 2 + rect.top,
    };
  }, point.tile);
  await page.mouse.click(updated.x, updated.y);
  await wait(550);
}

module.exports = {
  shots: [
    {
      name: '1-home',
      scheme: 'light',
      locale: 'en-US',
      before: async (page) => {
        await page.waitForSelector('.bf-wordmark');
        await wait(900);
      },
    },
    {
      name: '2-setup',
      scheme: 'dark',
      locale: 'en-US',
      before: async (page) => {
        await page.waitForSelector('.bf-wordmark');
        await page.click('.bf-menu-item.is-primary');
        await page.waitForSelector('.bf-setup-cta .bf-button');
        await wait(900);
      },
    },
    {
      name: '3-spawn',
      scheme: 'light',
      locale: 'en-US',
      before: async (page) => {
        await page.waitForSelector('.bf-wordmark');
        await page.click('.bf-menu-item.is-primary');
        await page.waitForSelector('.bf-setup-cta .bf-button');
        await page.click('.bf-setup-cta .bf-button');
        await page.waitForSelector('.bf-spawn-canvas');
        await wait(1000);
      },
    },
    {
      name: '4-match',
      scheme: 'dark',
      locale: 'en-US',
      before: async (page) => {
        await page.waitForSelector('.bf-wordmark');
        await quickStart(page);
        await expandAndFight(page);
      },
    },
    {
      name: '5-army',
      scheme: 'light',
      locale: 'en-US',
      before: async (page) => {
        await page.waitForSelector('.bf-wordmark');
        await quickStart(page);
        await center(page, 4.6);
        await makeEnemyBorder(page);
      },
    },
    {
      name: '6-build',
      scheme: 'dark',
      locale: 'en-US',
      before: async (page) => {
        await page.waitForSelector('.bf-wordmark');
        await quickStart(page);
        await center(page, 4.2);
        await page.click('.bf-dock-actions button:nth-child(2)');
        await page.waitForSelector('dialog.bf-sheet .bf-build-card');
        await wait(500);
      },
    },
  ],
};
