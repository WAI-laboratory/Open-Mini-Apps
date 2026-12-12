/** Store screenshots for Pocket Pinball. Not packaged. */
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function boot(page) {
  await page.waitForSelector('.pp-home', { timeout: 20000 });
  await page.waitForFunction(() => Boolean(globalThis.__pocketPinball), { timeout: 20000 });
  await wait(1100);
}

async function startTable(page, tableId, mode = 'classic') {
  await page.evaluate(
    (id, gameMode) => {
      globalThis.__pocketPinball.forceStart(id, gameMode);
    },
    tableId,
    mode,
  );
  await page.waitForSelector('.pp-canvas', { timeout: 20000 });
  await wait(450);
}

async function launch(page, power = 0.92) {
  await page.evaluate((value) => {
    const game = globalThis.__pocketPinball.game;
    if (game.phase === 'launch') game.launch(value);
  }, power);
  await wait(350);
}

async function freeze(page) {
  await page.evaluate(() => globalThis.__pocketPinball.freeze());
}

async function primeNeon(page) {
  await freeze(page);
  await page.evaluate(() => {
    const app = globalThis.__pocketPinball;
    const game = app.game;
    game.score = 38640;
    app.app.displayScore = 38640;
    app.app.sessionHigh = 71200;
    game.multiplier = 4;
    game.combo = 7;
    game.comboTimer = 2.5;
    game.bestCombo = 9;
    game.ballSaveTimer = 5.2;
    game.missionsCompleted = 1;
    game.startMission(2);
    game.missionProgress.count = 3;
    game.missionTimer = 11;
    game.lanesLit = new Set(game.table.elements.topLanes.slice(0, 2).map((lane) => lane.id));
    game.standupsLit = new Set(game.table.elements.standups.slice(0, 2).map((target) => target.id));
    const ball = game.world.balls[0];
    if (ball) {
      ball.x = 168;
      ball.y = 246;
      ball.px = ball.x;
      ball.py = ball.y;
      ball.vx = 210;
      ball.vy = -70;
      ball.inLauncher = false;
    }
    const renderer = app.app.renderer;
    renderer.handleEvents([
      { type: 'bumperHit', id: 'neon-a', x: 154, y: 286 },
      { type: 'laneHit', x: 137, y: 132 },
      { type: 'targetHit', x: 126, y: 448 },
    ]);
    renderer.scoreText(250, 126, 448, { color: game.table.theme.target });
    renderer.burst(200, 330, game.table.theme.primary, 10, { speed: 140, size: 1.2 });
  });
  await wait(180);
}

async function primeDeepSpace(page) {
  await freeze(page);
  await page.evaluate(() => {
    const app = globalThis.__pocketPinball;
    const game = app.game;
    game.score = 45200;
    app.app.displayScore = 45200;
    app.app.sessionHigh = 68400;
    game.multiplier = 3;
    game.combo = 5;
    game.comboTimer = 2.2;
    game.bestCombo = 8;
    game.ballSaveTimer = 4.2;
    game.startMission(3);
    game.missionProgress.count = 1;
    game.lanesLit = new Set(game.table.elements.topLanes.slice(0, 2).map((lane) => lane.id));
    game.standupsLit = new Set([game.table.elements.standups[0].id]);
    const saucer = game.table.elements.saucers[0];
    const ball = game.world.balls[0];
    if (ball && saucer) {
      ball.x = saucer.x;
      ball.y = saucer.y;
      ball.px = ball.x;
      ball.py = ball.y;
      ball.vx = 0;
      ball.vy = 0;
      ball.inLauncher = false;
      ball.held = {
        kind: 'saucer',
        sensorId: saucer.id,
        timer: (saucer.hold || 0.9) * 0.45,
        total: saucer.hold || 0.9,
        x: saucer.x,
        y: saucer.y,
        eject: saucer.eject,
      };
      ball.hidden = true;
      game.world.saucerLocks.set(saucer.id, ball.id);
    }
    const renderer = app.app.renderer;
    renderer.flash(game.table.theme.secondary, 0.14);
    renderer.handleEvents([{ type: 'saucerCapture', x: saucer.x, y: saucer.y }]);
    app.announce('EVENT HORIZON', '+2,500', 'secondary', 2800);
  });
  await wait(230);
}

async function primeCyber(page) {
  await freeze(page);
  await page.evaluate(() => {
    const app = globalThis.__pocketPinball;
    const game = app.game;
    game.score = 52800;
    app.app.displayScore = 52800;
    app.app.sessionHigh = 88600;
    game.multiplier = 4;
    game.combo = 9;
    game.comboTimer = 2.4;
    game.bestCombo = 11;
    game.ballSaveTimer = 5.8;
    game.startMission(4);
    game.dataLit = new Set(game.table.elements.standups.map((target) => target.id));
    game.standupsLit = new Set(game.dataLit);
    game.coreCharged = true;
    game.missionProgress.ids = new Set(game.table.elements.standups.slice(0, 3).map((target) => target.id));
    game.lanesLit = new Set(game.table.elements.topLanes.slice(1, 3).map((lane) => lane.id));
    const ball = game.world.balls[0];
    if (ball) {
      ball.x = 202;
      ball.y = 330;
      ball.px = ball.x;
      ball.py = ball.y;
      ball.vx = 130;
      ball.vy = -40;
      ball.inLauncher = false;
    }
    const renderer = app.app.renderer;
    renderer.handleEvents([
      { type: 'coreCharged', x: 200, y: 395 },
      { type: 'laneHit', x: 137, y: 132 },
    ]);
    renderer.scoreText(750, 304, 408, { color: game.table.theme.accent, size: 12 });
    renderer.burst(200, 395, game.table.theme.accent, 22, { speed: 190, size: 1.6 });
    app.announce('CORE CHARGED', '', 'accent', 2800);
  });
  await wait(230);
}

async function primeTemple(page) {
  await freeze(page);
  await page.evaluate(() => {
    const app = globalThis.__pocketPinball;
    const game = app.game;
    game.score = 47300;
    app.app.displayScore = 47300;
    app.app.sessionHigh = 92400;
    game.multiplier = 3;
    game.combo = 6;
    game.comboTimer = 2.3;
    game.bestCombo = 10;
    game.ballSaveTimer = 4.6;
    game.startMission(4);
    game.missionProgress.count = 1;
    game.lanesLit = new Set(game.table.elements.topLanes.slice(0, 2).map((lane) => lane.id));
    game.standupsLit = new Set(game.table.elements.standups.slice(0, 2).map((target) => target.id));
    const trap = game.table.elements.saucers[0];
    const ball = game.world.balls[0];
    if (ball && trap) {
      ball.x = trap.x;
      ball.y = trap.y;
      ball.px = ball.x;
      ball.py = ball.y;
      ball.vx = 0;
      ball.vy = 0;
      ball.inLauncher = false;
      ball.held = {
        kind: 'saucer',
        sensorId: trap.id,
        timer: (trap.hold || 1) * 0.45,
        total: trap.hold || 1,
        x: trap.x,
        y: trap.y,
        eject: trap.eject,
      };
      ball.hidden = true;
      game.world.saucerLocks.set(trap.id, ball.id);
    }
    const renderer = app.app.renderer;
    renderer.flash(game.table.theme.primary, 0.14);
    renderer.handleEvents([{ type: 'saucerCapture', x: trap.x, y: trap.y }]);
    renderer.scoreText(1250, trap.x, trap.y - 20, { color: game.table.theme.accent, size: 12 });
    app.announce('TRAP DOOR', '+1,250', 'accent', 2800);
  });
  await wait(230);
}

async function primeMultiball(page) {
  await freeze(page);
  await page.evaluate(() => {
    const app = globalThis.__pocketPinball;
    const game = app.game;
    game.score = 64200;
    app.app.displayScore = 64200;
    app.app.sessionHigh = 98400;
    game.multiplier = 5;
    game.combo = 11;
    game.comboTimer = 2.1;
    game.bestCombo = 13;
    game.ballSaveTimer = 4.1;
    game.lanesLit = new Set(game.table.elements.topLanes.slice(0, 3).map((lane) => lane.id));
    game.startMultiball();
    game.multiballCount = 3;
    const spots = [
      [140, 302],
      [262, 318],
      [202, 418],
    ];
    game.world.balls.slice(0, 3).forEach((ball, index) => {
      const [x, y] = spots[index];
      ball.x = x;
      ball.y = y;
      ball.px = x;
      ball.py = y;
      ball.vx = index === 0 ? 170 : index === 1 ? -150 : 40;
      ball.vy = -40;
      ball.inLauncher = false;
      ball.age = 0;
    });
    const renderer = app.app.renderer;
    renderer.flash(game.table.theme.accent, 0.2);
    renderer.handleEvents([
      { type: 'jackpot', amount: 12500 },
      { type: 'multiball', count: 3 },
    ]);
    renderer.burst(200, 300, game.table.theme.accent, 24, { speed: 230, size: 1.6 });
    app.announce('JACKPOT', '+12,500', 'accent', 3200);
  });
  await wait(190);
}

module.exports = {
  shots: [
    {
      name: '01-home',
      scheme: 'dark',
      locale: 'en-US',
      before: async (page) => {
        await boot(page);
        await wait(700);
      },
    },
    {
      name: '02-neon-arcade',
      scheme: 'dark',
      locale: 'en-US',
      before: async (page) => {
        await boot(page);
        await startTable(page, 'neon-arcade');
        await launch(page);
        await primeNeon(page);
      },
    },
    {
      name: '03-multiball',
      scheme: 'dark',
      locale: 'en-US',
      before: async (page) => {
        await boot(page);
        await startTable(page, 'neon-arcade');
        await launch(page);
        await primeMultiball(page);
      },
    },
    {
      name: '04-deep-space',
      scheme: 'dark',
      locale: 'en-US',
      before: async (page) => {
        await boot(page);
        await startTable(page, 'deep-space');
        await launch(page);
        await primeDeepSpace(page);
      },
    },
    {
      name: '05-cyber-city',
      scheme: 'dark',
      locale: 'en-US',
      before: async (page) => {
        await boot(page);
        await startTable(page, 'cyber-city');
        await launch(page);
        await primeCyber(page);
      },
    },
    {
      name: '06-ancient-temple',
      scheme: 'dark',
      locale: 'en-US',
      before: async (page) => {
        await boot(page);
        await startTable(page, 'ancient-temple');
        await launch(page);
        await primeTemple(page);
      },
    },
    {
      name: '07-pause',
      scheme: 'dark',
      locale: 'en-US',
      before: async (page) => {
        await boot(page);
        await startTable(page, 'neon-arcade');
        await launch(page);
        await primeNeon(page);
        await page.click('.pp-pause-button');
        await wait(450);
      },
    },
    {
      name: '08-result',
      scheme: 'dark',
      locale: 'en-US',
      before: async (page) => {
        await boot(page);
        await startTable(page, 'neon-arcade');
        await launch(page);
        await page.evaluate(() => {
          const app = globalThis.__pocketPinball;
          const game = app.game;
          game.score = 128450;
          app.app.displayScore = 128450;
          game.bonus = 0;
          game.ballBonusAwarded = true;
          game.missionsCompleted = 2;
          game.bestCombo = 12;
          game.modeTime = 212;
          game.bestBallTime = 88;
          game.ballsPlayed = 3;
          game.stats.multiballs = 0;
          game.stats.jackpots = 2;
          game.stats.skillShots = 3;
          game.multiball = false;
          game.ballsLeft = 1;
          game.extraBalls = 0;
          game.ballSaveTimer = 0;
          const ball = game.world.balls[0];
          if (ball) {
            ball.y = game.table.drainY + 40;
            ball.vy = 500;
          }
        });
        await page.waitForFunction(() => !document.querySelector('.pp-result-overlay')?.hidden, { timeout: 8000 });
        await wait(550);
      },
    },
    {
      name: '09-records',
      scheme: 'dark',
      locale: 'en-US',
      before: async (page) => {
        await boot(page);
        await page.evaluate(() => {
          document.querySelectorAll('.pp-top-actions .pp-icon-button')[0].click();
        });
        await page.waitForSelector('.pp-dialog');
        await wait(550);
      },
    },
    {
      name: '10-how-to-play',
      scheme: 'dark',
      locale: 'en-US',
      before: async (page) => {
        await boot(page);
        await page.evaluate(() => {
          const button = [...document.querySelectorAll('.pp-home-footer .pp-text-button')][0];
          if (button) button.click();
        });
        await page.waitForSelector('.pp-dialog');
        await wait(550);
      },
    },
    {
      name: '11-home-all-tables',
      scheme: 'dark',
      locale: 'en-US',
      before: async (page) => {
        await boot(page);
        await page.evaluate(() => globalThis.__pocketPinball.unlockAll());
        await wait(1200);
      },
    },
  ],
};
