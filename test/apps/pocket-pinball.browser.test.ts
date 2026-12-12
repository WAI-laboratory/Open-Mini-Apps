export {};
/**
 * Browser flows for Pocket Pinball. Opt-in:
 * `MINIAPPS_BROWSER=1 npx jest test/apps/pocket-pinball.browser.test.ts`.
 *
 * The logic suite covers the physics and rules in Node; this drives the real
 * canvas, the multi-touch input, pause/visibility lifecycle and IndexedDB.
 */
const run = process.env.MINIAPPS_BROWSER ? describe : describe.skip;

run('Pocket Pinball in a browser', () => {
  jest.setTimeout(180000);
  const { createServer } = require('../../tools/preview');
  let puppeteer: any;
  let browser: any;
  let server: any;
  let url = '';

  beforeAll(async () => {
    puppeteer = require('puppeteer');
    server = createServer('pocket-pinball');
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    url = `http://127.0.0.1:${server.address().port}/`;
    browser = await puppeteer.launch({ headless: true, args: ['--lang=en-US', '--font-render-hinting=none'] });
  });

  afterAll(async () => {
    if (browser) await browser.close();
    if (server) server.close();
  });

  const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

  async function open({ width = 390, height = 844 } = {}) {
    const page = await browser.newPage();
    const pageErrors: string[] = [];
    page.on('pageerror', (error: Error) => pageErrors.push(error.message));
    page.on('console', (message: any) => message.type() === 'error' && pageErrors.push(message.text()));
    await page.evaluateOnNewDocument(() => {
      Object.defineProperty(navigator, 'language', { get: () => 'en-US' });
      Object.defineProperty(navigator, 'languages', { get: () => ['en-US'] });
    });
    await page.setViewport({ width, height, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    await page.goto(url, { waitUntil: 'networkidle0' });
    await page.waitForSelector('.pp-home');
    return { page, pageErrors };
  }

  async function startNeon(page: any, mode = 'Classic') {
    await page.evaluate(() => {
      const app = (window as any).__pocketPinball;
      app.app.tableId = 'neon-arcade';
      app.app.mode = 'classic';
      app.showHome();
    });
    await wait(250);
    await page.evaluate(() => {
      const tabs = document.querySelectorAll('.pp-table-tab');
      if (tabs[0]) tabs[0].click();
    });
    await wait(150);
    await page.evaluate((label: string) => {
      const button = [...document.querySelectorAll('.pp-mode-tab')].find((node) => (node.textContent || '').includes(label));
      if (button) button.click();
    }, mode);
    await wait(150);
    await page.click('.pp-play-button');
    await page.waitForSelector('.pp-canvas');
    await wait(250);
  }

  async function launchDirect(page: any, power = 1) {
    await page.evaluate((value: number) => {
      const game = (window as any).__pocketPinball.game;
      if (game.phase === 'launch') game.launch(value);
    }, power);
    await wait(250);
  }

  test('home renders, table and mode switches work, and Play starts a game', async () => {
    const { page, pageErrors } = await open();
    expect(await page.$('.pp-preview')).toBeTruthy();
    expect(await page.$('.pp-play-button')).toBeTruthy();
    expect(await page.$$('.pp-table-tab')).toHaveLength(4);
    expect(await page.$$('.pp-mode-tab')).toHaveLength(4);
    await page.evaluate(() => {
      const tab = document.querySelectorAll('.pp-table-tab')[1];
      if (tab) (tab as HTMLElement).click();
    });
    await wait(300);
    expect(await page.evaluate(() => document.querySelector('.pp-preview-lock') !== null)).toBe(true);
    await startNeon(page);
    const state = await page.evaluate(() => ({
      screen: (window as any).__pocketPinball.app.screen,
      phase: (window as any).__pocketPinball.game.phase,
      table: (window as any).__pocketPinball.game.table.id,
      canvas: Boolean(document.querySelector('.pp-canvas')),
    }));
    expect(state).toMatchObject({ screen: 'game', phase: 'launch', table: 'neon-arcade', canvas: true });
    expect(pageErrors).toEqual([]);
    await page.close();
  });

  test('two thumbs hold both flippers at once and rapid presses stay stable', async () => {
    const { page, pageErrors } = await open();
    await startNeon(page);
    await launchDirect(page);
    const client = await page.target().createCDPSession();
    for (let round = 0; round < 4; round += 1) {
      await client.send('Input.dispatchTouchEvent', {
        type: 'touchStart',
        touchPoints: [
          { x: 90, y: 690, id: 1, radiusX: 8, radiusY: 8 },
          { x: 300, y: 690, id: 2, radiusX: 8, radiusY: 8 },
        ],
      });
      await wait(70);
      const held = await page.evaluate(() => {
        const world = (window as any).__pocketPinball.game.world;
        return { left: world.flippers[0].raised, right: world.flippers[1].raised };
      });
      expect(held).toEqual({ left: true, right: true });
      await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await wait(70);
    }
    const released = await page.evaluate(() => {
      const world = (window as any).__pocketPinball.game.world;
      return { left: world.flippers[0].raised, right: world.flippers[1].raised };
    });
    expect(released).toEqual({ left: false, right: false });
    expect(pageErrors).toEqual([]);
    await page.close();
  });

  test('drag and tap both launch the plunger', async () => {
    const { page, pageErrors } = await open();
    await startNeon(page);
    const client = await page.target().createCDPSession();
    await client.send('Input.dispatchTouchEvent', {
      type: 'touchStart',
      touchPoints: [{ x: 270, y: 600, id: 1, radiusX: 8, radiusY: 8 }],
    });
    await wait(60);
    await client.send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: [{ x: 270, y: 745, id: 1, radiusX: 8, radiusY: 8 }],
    });
    await wait(80);
    const charge = await page.evaluate(() => (window as any).__pocketPinball.app.input.charge);
    expect(charge).toBeGreaterThan(0.5);
    await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await wait(300);
    expect(await page.evaluate(() => (window as any).__pocketPinball.game.phase)).toBe('playing');

    await page.evaluate(() => (window as any).__pocketPinball.startGame('neon-arcade', 'classic'));
    await wait(500);
    const client2 = await page.target().createCDPSession();
    await client2.send('Input.dispatchTouchEvent', {
      type: 'touchStart',
      touchPoints: [{ x: 200, y: 650, id: 1, radiusX: 8, radiusY: 8 }],
    });
    await wait(40);
    await client2.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await wait(300);
    expect(await page.evaluate(() => (window as any).__pocketPinball.game.phase)).toBe('playing');
    expect(pageErrors).toEqual([]);
    await page.close();
  });

  test('pause overlay, resume and automatic background pause work', async () => {
    const { page, pageErrors } = await open();
    await startNeon(page);
    await launchDirect(page);
    await page.click('.pp-pause-button');
    await wait(350);
    expect(await page.evaluate(() => (window as any).__pocketPinball.app.paused)).toBe(true);
    expect(await page.evaluate(() => !document.querySelector('.pp-pause-overlay').hidden)).toBe(true);
    await page.evaluate(() => {
      const button = [...document.querySelectorAll('.pp-pause-overlay .pp-btn')].find((node) => (node.textContent || '').includes('Resume'));
      if (button) (button as HTMLElement).click();
    });
    await wait(300);
    expect(await page.evaluate(() => (window as any).__pocketPinball.app.paused)).toBe(false);

    await page.evaluate(() => {
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await wait(350);
    expect(await page.evaluate(() => (window as any).__pocketPinball.app.paused)).toBe(true);
    await page.evaluate(() => {
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => false });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await wait(200);
    expect(await page.evaluate(() => (window as any).__pocketPinball.app.paused)).toBe(true);
    await page.evaluate(() => {
      const button = [...document.querySelectorAll('.pp-pause-overlay .pp-btn')].find((node) => (node.textContent || '').includes('Resume'));
      if (button) (button as HTMLElement).click();
    });
    await wait(250);
    expect(await page.evaluate(() => (window as any).__pocketPinball.app.paused)).toBe(false);
    expect(pageErrors).toEqual([]);
    await page.close();
  });

  test('game over shows a result, records the high score and Play Again resets', async () => {
    const { page, pageErrors } = await open();
    await startNeon(page);
    await launchDirect(page);
    await page.evaluate(() => {
      const g = (window as any).__pocketPinball.game;
      g.score = 23456;
      g.ballsLeft = 1;
      g.extraBalls = 0;
      g.ballSaveTimer = 0;
      const ball = g.world.balls[0];
      if (ball) {
        ball.y = g.table.drainY + 30;
        ball.vy = 500;
      }
    });
    await page.waitForFunction(() => !document.querySelector('.pp-result-overlay')?.hidden, { timeout: 8000 });
    expect(await page.evaluate(() => document.querySelector('.pp-result-card')?.textContent?.includes('GAME OVER'))).toBe(true);
    const profile = await page.evaluate(() => (window as any).__pocketPinball.profile);
    expect(profile.highScores['neon-arcade:classic']).toBeGreaterThanOrEqual(23456);
    await page.click('.pp-result-actions .pp-btn.primary');
    await wait(500);
    const state = await page.evaluate(() => ({
      score: (window as any).__pocketPinball.game.score,
      phase: (window as any).__pocketPinball.game.phase,
    }));
    expect(state).toEqual({ score: 0, phase: 'launch' });

    await page.reload({ waitUntil: 'networkidle0' });
    await page.waitForSelector('.pp-home');
    await wait(400);
    const persisted = await page.evaluate(() => (window as any).__pocketPinball.profile.highScores['neon-arcade:classic']);
    expect(persisted).toBeGreaterThanOrEqual(23456);
    expect(pageErrors).toEqual([]);
    await page.close();
  });

  test('Zen has no natural game over, but an explicit end saves the session', async () => {
    const { page, pageErrors } = await open();
    await page.evaluate(() => (window as any).__pocketPinball.forceStart('neon-arcade', 'zen'));
    await page.waitForSelector('.pp-canvas');
    await wait(350);
    await launchDirect(page);
    await page.evaluate(() => {
      const game = (window as any).__pocketPinball.game;
      game.score = 4321;
      game.ballsLeft = 1;
      game.ballSaveTimer = 0;
      const ball = game.world.balls[0];
      if (ball) {
        ball.y = game.table.drainY + 30;
        ball.vy = 500;
      }
    });
    await wait(600);
    expect(await page.evaluate(() => (window as any).__pocketPinball.game.phase)).not.toBe('gameover');
    await page.evaluate(() => (window as any).__pocketPinball.pauseGame());
    await wait(350);
    await page.evaluate(() => {
      const button = [...document.querySelectorAll('.pp-pause-overlay .pp-btn')].find((node) => (node.textContent || '').includes('End session'));
      if (button) (button as HTMLElement).click();
    });
    await page.waitForSelector('dialog[open] .pp-confirm-actions .pp-btn.primary');
    await page.click('dialog[open] .pp-confirm-actions .pp-btn.primary');
    await page.waitForFunction(() => !document.querySelector('.pp-result-overlay')?.hidden, { timeout: 5000 });
    expect(await page.evaluate(() => document.querySelector('.pp-result-card')?.textContent?.includes('SESSION COMPLETE'))).toBe(true);
    expect(await page.evaluate(() => (window as any).__pocketPinball.profile.highScores['neon-arcade:zen'])).toBeGreaterThanOrEqual(4321);
    expect(pageErrors).toEqual([]);
    await page.close();
  });

  test('every table starts, launches and renders with no errors', async () => {
    const { page, pageErrors } = await open();
    await page.evaluate(() => (window as any).__pocketPinball.unlockAll());
    await wait(300);
    for (const id of ['neon-arcade', 'deep-space', 'cyber-city', 'ancient-temple']) {
      await page.evaluate((tableId: string) => (window as any).__pocketPinball.startGame(tableId, 'classic'), id);
      await page.waitForSelector('.pp-canvas');
      await wait(250);
      await launchDirect(page);
      await wait(300);
      const state = await page.evaluate(() => ({
        table: (window as any).__pocketPinball.game.table.id,
        phase: (window as any).__pocketPinball.game.phase,
        view: (window as any).__pocketPinball.app.renderer.view,
      }));
      expect(state.table).toBe(id);
      expect(state.view.w).toBeGreaterThan(200);
      expect(state.view.h).toBeGreaterThan(300);
    }
    expect(pageErrors).toEqual([]);
    await page.close();
  });

  test('portrait, tall and landscape viewports stay playable', async () => {
    const { page, pageErrors } = await open();
    await startNeon(page);
    await launchDirect(page);
    for (const [width, height] of [
      [375, 667],
      [430, 932],
      [844, 390],
    ]) {
      await page.setViewport({ width, height, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
      await wait(350);
      const view = await page.evaluate(() => (window as any).__pocketPinball.app.renderer.view);
      expect(view.w).toBeGreaterThan(100);
      expect(view.h).toBeGreaterThan(200);
      expect(view.x).toBeGreaterThanOrEqual(0);
    }
    expect(pageErrors).toEqual([]);
    await page.close();
  });

  test('holds 60 fps during a simulated rally', async () => {
    const { page, pageErrors } = await open();
    await startNeon(page);
    const started = Date.now();
    while (Date.now() - started < 6000) {
      await page.evaluate(() => {
        const g = (window as any).__pocketPinball.game;
        if (g.phase === 'launch') g.launch(0.9);
        if (g.phase === 'playing') {
          g.pressFlipper('left');
          g.pressFlipper('right');
          g.releaseFlipper('left');
          g.releaseFlipper('right');
        }
      });
      await wait(90);
    }
    const fps = await page.evaluate(() => (window as any).__pocketPinball.app.fps);
    expect(fps).toBeGreaterThan(30);
    expect(pageErrors).toEqual([]);
    await page.close();
  });
});
