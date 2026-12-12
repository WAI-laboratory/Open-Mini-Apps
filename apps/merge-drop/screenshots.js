/** Store screenshots for Merge Drop, driven through the real UI. Not packaged. */
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function simulate(page, { seed, drops, ticks, bestScore = 0, largest = 0, combo = 0 }) {
  await page.evaluate(
    ({ seed, drops, ticks, bestScore, largest, combo }) => {
      const debug = window.__mergeDrop;
      debug.restartSeed(seed);
      const game = debug.getGame();
      for (let i = 0; i < drops; i += 1) {
        game.dropCooldown = 0;
        let x = 30 + ((i * 71 + seed) % 280);
        if (i % 3 === 0 && game.world.bodies.length) {
          const body = game.world.bodies[Math.floor((i * 37) % game.world.bodies.length)];
          x = body.x + (i % 2 ? 5 : -5);
        }
        game.dropAt(x);
        for (let j = 0; j < ticks; j += 1) game.update(1 / 60);
        if (game.over) break;
      }
      const stats = debug.getStats();
      stats.bestScore = Math.max(bestScore, game.score);
      stats.largestBall = Math.max(largest, game.largest);
      stats.bestCombo = Math.max(combo, game.bestCombo);
      debug.refreshHud();
      debug.render();
    },
    { seed, drops, ticks, bestScore, largest, combo },
  );
}

async function naturalBoard(page, { seed, drops, ticks = 30, bestScore = 0 }) {
  await page.evaluate(
    ({ seed, drops, ticks, bestScore }) => {
      const debug = window.__mergeDrop;
      debug.setTheme('midnight');
      debug.restartSeed(seed);
      const game = debug.getGame();
      for (let i = 0; i < drops && !game.over; i += 1) {
        game.dropCooldown = 0;
        const x = 35 + ((i * 71) % 270);
        game.dropAt(x);
        for (let j = 0; j < ticks; j += 1) game.update(1 / 60);
      }
      const stats = debug.getStats();
      stats.bestScore = Math.max(bestScore, game.score);
      stats.largestBall = Math.max(stats.largestBall, game.largest);
      debug.refreshHud();
      debug.render();
    },
    { seed, drops, ticks, bestScore },
  );
}

async function chainShot(page) {
  await page.evaluate(() => {
    const debug = window.__mergeDrop;
    const date = new Date().toISOString().slice(0, 10);
    const previous = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
    const stats = debug.getStats();
    stats.dailyBestDate = date;
    stats.dailyBestScore = 31240;
    stats.dailyStreak = 3;
    stats.dailyLastDate = previous;
    stats.largestBall = 1024;
    stats.bestCombo = 5;
    debug.setTheme('blossom');
    debug.startDaily(date);
    const game = debug.getGame();
    game.score = 0;
    // A settled-looking base.
    debug.addBall(2, 38, 448);
    debug.addBall(4, 64, 445);
    debug.addBall(16, 300, 438);
    debug.addBall(8, 268, 448);
    debug.addBall(4, 330, 438);
    // Four merges in one causal chain: 32s -> 64 -> 128 -> 256 -> 512.
    debug.addBall(32, 100, 400);
    debug.addBall(32, 156, 400);
    debug.addBall(64, 198, 400);
    debug.addBall(128, 249, 400);
    debug.addBall(256, 310, 400);
    debug.refreshHud();
  });
  await wait(170);
  await page.evaluate(() => {
    const debug = window.__mergeDrop;
    debug.getGame().score = 21536;
    debug.refreshHud();
    debug.render();
    document.querySelector('.mk-toast')?.remove();
  });
}

async function dailyOver(page) {
  await page.evaluate(() => {
    const debug = window.__mergeDrop;
    const date = new Date().toISOString().slice(0, 10);
    const previous = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
    const stats = debug.getStats();
    stats.dailyBestDate = '';
    stats.dailyBestScore = 0;
    stats.dailyStreak = 4;
    stats.dailyLastDate = previous;
    stats.largestBall = 512;
    stats.bestCombo = 4;
    debug.setTheme('lagoon');
    debug.startDaily(date);
    const game = debug.getGame();
    game.score = 18160;
    game.largest = 512;
    game.bestCombo = 5;
    debug.addBall(512, 170, 300);
    debug.addBall(256, 270, 380);
    debug.addBall(128, 90, 350);
    debug.addBall(64, 300, 430);
    debug.addBall(32, 100, 440);
    debug.refreshHud();
    debug.render();
  });
  await wait(250);
  await page.evaluate(() => window.__mergeDrop.finish());
  await wait(400);
}

async function collectionShot(page) {
  await page.evaluate(() => {
    const debug = window.__mergeDrop;
    const date = new Date().toISOString().slice(0, 10);
    const stats = debug.getStats();
    stats.gamesPlayed = 42;
    stats.totalMerges = 318;
    stats.largestBall = 1024;
    stats.bestCombo = 5;
    stats.bestScore = 42180;
    stats.dailyBestDate = date;
    stats.dailyBestScore = 28400;
    stats.dailyStreak = 6;
    stats.dailyLastDate = date;
    debug.setTheme('lagoon');
    debug.startDaily(date);
    const game = debug.getGame();
    game.score = 28400;
    game.largest = 1024;
    game.bestCombo = 5;
    debug.addBall(1024, 170, 280);
    debug.addBall(512, 280, 380);
    debug.addBall(256, 90, 350);
    debug.addBall(128, 250, 430);
    debug.refreshHud();
    debug.render();
  });
  await wait(300);
  await page.click('.pause-button');
  await wait(250);
  await page.click('.records-details summary');
  await new Promise((resolve) => setTimeout(resolve, 200));
  await page.evaluate(() => {
    const scroll = document.querySelector('.pause-scroll');
    scroll.scrollTop = scroll.scrollHeight;
  });
}

module.exports = {
  shots: [
    {
      name: '1-play',
      scheme: 'dark',
      locale: 'en-US',
      before: async (page) => {
        await page.waitForSelector('.game-canvas');
        await naturalBoard(page, { seed: 4242, drops: 120, ticks: 42, bestScore: 12640 });
        await wait(700);
      },
    },
    {
      name: '2-chain',
      scheme: 'dark',
      locale: 'en-US',
      before: async (page) => {
        await page.waitForSelector('.game-canvas');
        await chainShot(page);
      },
    },
    {
      name: '3-over',
      scheme: 'dark',
      locale: 'en-US',
      before: async (page) => {
        await page.waitForSelector('.game-canvas');
        await dailyOver(page);
      },
    },
    {
      name: '4-pause',
      scheme: 'dark',
      locale: 'en-US',
      before: async (page) => {
        await page.waitForSelector('.game-canvas');
        await page.evaluate(() => window.__mergeDrop.setTheme('blossom'));
        await simulate(page, { seed: 999, drops: 80, ticks: 32, bestScore: 18420, largest: 512, combo: 4 });
        await wait(550);
        await page.click('.pause-button');
        await wait(400);
      },
    },
    {
      name: '5-collection',
      scheme: 'dark',
      locale: 'en-US',
      before: async (page) => {
        await page.waitForSelector('.game-canvas');
        await collectionShot(page);
        await wait(300);
      },
    },
  ],
};
