export {};
/**
 * Browser flows for Underrun. Opt-in:
 * `MINIAPPS_BROWSER=1 npx jest test/apps/underrun.browser.test.ts`.
 *
 * The Node suite covers RNG, level decoding, physics, combat and records;
 * this drives the real WebGL canvas, touch sticks, keyboard/mouse input,
 * overlays and IndexedDB persistence.
 */
const run = process.env.MINIAPPS_BROWSER ? describe : describe.skip;
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

run('Underrun in a browser', () => {
  jest.setTimeout(180000);
  const { createServer } = require('../../tools/preview');
  let puppeteer: any;
  let browser: any;
  let server: any;
  let url = '';

  beforeAll(async () => {
    puppeteer = require('puppeteer');
    server = createServer('underrun');
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    url = `http://127.0.0.1:${server.address().port}/`;
    browser = await puppeteer.launch({ headless: true, args: ['--lang=en-US'] });
  });

  afterAll(async () => {
    if (browser) await browser.close();
    if (server) server.close();
  });

  async function open({
    width = 390,
    height = 844,
    mobile = true,
    locale = 'en-US',
  } = {}) {
    const context = await browser.createBrowserContext();
    const page = await context.newPage();
    const errors: string[] = [];
    page.on('pageerror', (error: Error) => errors.push(error.message));
    page.on('console', (message: any) => {
      if (message.type() === 'error') errors.push(message.text());
    });
    await page.evaluateOnNewDocument((value: string) => {
      Object.defineProperty(navigator, 'language', { get: () => value });
      Object.defineProperty(navigator, 'languages', { get: () => [value] });
    }, locale);
    await page.setViewport({
      width,
      height,
      deviceScaleFactor: mobile ? 2 : 1,
      isMobile: mobile,
      hasTouch: mobile,
    });
    await page.goto(url, { waitUntil: 'networkidle0' });
    await page.waitForSelector('.ur-title-panel', { timeout: 20000 });
    return {
      page,
      errors,
      async close() {
        await context.close();
      },
    };
  }

  test('title deploys into a touch game with working dual sticks, pause and title return', async () => {
    const { page, errors, close } = await open();
    try {
      expect(await page.$eval('.ur-shell', (node: any) => node.dataset.touch)).toBe('true');
      expect(await page.$eval('[data-action="deploy"]', (node: any) => node.textContent)).toBe('Deploy');
      expect(await page.$('.ur-pad-move')).toBeTruthy();
      expect(await page.$('.ur-pad-aim')).toBeTruthy();
      // Desktop-only hint is hidden on a touch device.
      expect(await page.$eval('.ur-desktop-hint', (node: any) => getComputedStyle(node).display)).toBe('none');

      await page.click('[data-action="deploy"]');
      await page.waitForFunction(() => (window as any).__underrun?.screen === 'playing');
      expect(await page.$('.ur-overlay[hidden]')).toBeTruthy();

      const pads = await page.evaluate(() => {
        const move = (document.querySelector('.ur-pad-move') as HTMLElement).getBoundingClientRect();
        const aim = (document.querySelector('.ur-pad-aim') as HTMLElement).getBoundingClientRect();
        return {
          move: { x: move.left + move.width / 2, y: move.top + move.height / 2, r: move.width },
          aim: { x: aim.left + aim.width / 2, y: aim.top + aim.height / 2, r: aim.width },
        };
      });
      const start = await page.evaluate(() => {
        const sim = (window as any).__underrun.sim;
        return { x: sim.player.x, z: sim.player.z, entities: sim.entities.length };
      });

      const client = await page.target().createCDPSession();
      await client.send('Input.dispatchTouchEvent', {
        type: 'touchStart',
        touchPoints: [
          { x: pads.move.x - pads.move.r * 0.3, y: pads.move.y, id: 1, radiusX: 8, radiusY: 8 },
          { x: pads.aim.x, y: pads.aim.y - pads.aim.r * 0.3, id: 2, radiusX: 8, radiusY: 8 },
        ],
      });
      await page.waitForFunction(
        (initialX: number) => (window as any).__underrun.sim.player.x < initialX - 0.4,
        { timeout: 5000 },
        start.x,
      );
      const held = await page.evaluate(() => {
        const app = (window as any).__underrun;
        const movePad = document.querySelector('.ur-pad-move') as HTMLElement;
        const aimPad = document.querySelector('.ur-pad-aim') as HTMLElement;
        return {
          moveActive: movePad.classList.contains('is-active'),
          aimActive: aimPad.classList.contains('is-active'),
          thumb: (movePad.querySelector('.ur-pad-thumb') as HTMLElement).style.transform,
          sprite: app.sim.player.sprite,
          plasma: app.sim.entities.some((entity: any) => entity.sprite === 26),
          z: app.sim.player.z,
        };
      });
      expect(held.moveActive).toBe(true);
      expect(held.aimActive).toBe(true);
      expect(held.thumb).toContain('translate3d(-');
      // Aiming straight up selects the north-facing player sprite (18) and fires.
      expect(held.sprite).toBe(18);
      expect(held.plasma).toBe(true);

      await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await wait(120);
      const released = await page.evaluate(() => ({
        moveActive: (document.querySelector('.ur-pad-move') as HTMLElement).classList.contains('is-active'),
        aimActive: (document.querySelector('.ur-pad-aim') as HTMLElement).classList.contains('is-active'),
      }));
      expect(released).toEqual({ moveActive: false, aimActive: false });

      await page.click('.ur-pause-button');
      await page.waitForSelector('.ur-pause-panel');
      expect(await page.evaluate(() => (window as any).__underrun.screen)).toBe('paused');
      await page.click('[data-action="resume"]');
      await page.waitForFunction(() => (window as any).__underrun.screen === 'playing');

      await page.click('.ur-pause-button');
      await page.waitForSelector('.ur-pause-panel');
      await page.click('[data-action="quit"]');
      await page.waitForSelector('.ur-title-panel');
      expect(await page.evaluate(() => (window as any).__underrun.screen)).toBe('title');
      expect(errors).toEqual([]);
    } finally {
      await close();
    }
  });

  test('desktop uses keyboard and mouse without touch sticks, and P/Escape pause and resume', async () => {
    const { page, errors, close } = await open({
      width: 1280,
      height: 800,
      mobile: false,
    });
    try {
      expect(await page.$eval('.ur-shell', (node: any) => node.dataset.touch)).toBe('false');
      expect(await page.$eval('.ur-pads', (node: any) => getComputedStyle(node).display)).toBe('none');
      await page.click('[data-action="deploy"]');
      await page.waitForFunction(() => (window as any).__underrun?.screen === 'playing');

      const canvas = await page.$eval('.ur-canvas', (node: any) => {
        const rect = node.getBoundingClientRect();
        return { x: rect.left, y: rect.top, width: rect.width, height: rect.height };
      });
      await page.mouse.move(canvas.x + canvas.width * 0.85, canvas.y + canvas.height * 0.45);
      await page.mouse.down();
      await page.waitForFunction(() => {
        const app = (window as any).__underrun;
        return app.screen === 'playing'
          && app.sim.entities.some((entity: any) => entity.constructor.name === 'PlayerPlasmaEntity');
      }, { timeout: 5000 });
      const aimed = await page.evaluate(() => {
        const sim = (window as any).__underrun.sim;
        return { angle: sim.player.aimAngle, x: sim.player.x };
      });
      expect(Math.abs(aimed.angle)).toBeLessThan(1);
      await page.mouse.up();

      await page.keyboard.down('ArrowLeft');
      await page.waitForFunction(
        (initialX: number) => (window as any).__underrun.sim.player.x < initialX - 0.4,
        { timeout: 5000 },
        aimed.x,
      );
      await page.keyboard.up('ArrowLeft');

      await page.keyboard.press('KeyP');
      await page.waitForSelector('.ur-pause-panel');
      expect(await page.evaluate(() => (window as any).__underrun.screen)).toBe('paused');
      await page.keyboard.press('Escape');
      await page.waitForFunction(() => (window as any).__underrun.screen === 'playing');
      expect(errors).toEqual([]);
    } finally {
      await close();
    }
  });

  test('dying overlay restores the same sector and counts the retry', async () => {
    const { page, errors, close } = await open();
    try {
      await page.click('[data-action="deploy"]');
      await page.waitForFunction(() => (window as any).__underrun?.screen === 'playing');
      await page.evaluate(() => {
        const app = (window as any).__underrun;
        app.freeze();
        app.step(0.1, { move: { x: 0, z: 0 } });
        app.sim.player.receiveDamage(app.sim.player, 5);
      });
      await page.waitForSelector('.ur-danger-panel');
      expect(await page.evaluate(() => {
        const app = (window as any).__underrun;
        return { screen: app.screen, deaths: app.run.deaths };
      })).toEqual({ screen: 'dying', deaths: 1 });
      await page.click('[data-action="restore"]');
      await page.waitForFunction(() => (window as any).__underrun.screen === 'playing');
      const restored = await page.evaluate(() => {
        const app = (window as any).__underrun;
        return {
          sector: app.sector,
          deaths: app.run.deaths,
          health: app.sim.player.health,
          systems: app.sim.cpusRebooted,
          screen: app.screen,
        };
      });
      expect(restored).toEqual({
        sector: 1,
        deaths: 1,
        health: 5,
        systems: 0,
        screen: 'playing',
      });

      // The automatic three-second restore also returns to the same sector.
      await page.evaluate(() => {
        const app = (window as any).__underrun;
        app.step(0.1, { move: { x: 0, z: 0 } });
        app.sim.player.receiveDamage(app.sim.player, 5);
      });
      await page.waitForSelector('.ur-danger-panel');
      await page.waitForFunction(() => (window as any).__underrun.screen === 'playing', { timeout: 6000 });
      expect(await page.evaluate(() => {
        const app = (window as any).__underrun;
        return { sector: app.sector, deaths: app.run.deaths, screen: app.screen, health: app.sim.player.health };
      })).toEqual({ sector: 1, deaths: 2, screen: 'playing', health: 5 });
      expect(errors).toEqual([]);
    } finally {
      await close();
    }
  });

  test('checkpoint survives a reload and the campaign completes with saved records', async () => {
    const { page, errors, close } = await open();
    try {
      await page.click('[data-action="deploy"]');
      await page.waitForFunction(() => (window as any).__underrun?.screen === 'playing');
      await page.evaluate(() => (window as any).__underrun.rebootRemainingSystems());
      await page.waitForSelector('.ur-clear-panel');
      expect(await page.evaluate(() => (window as any).__underrun.screen)).toBe('sectorClear');
      await wait(250);

      await page.reload({ waitUntil: 'networkidle0' });
      await page.waitForSelector('.ur-title-panel');
      const continueButton = await page.$eval('[data-action="deploy"]', (node: any) => node.textContent);
      expect(continueButton).toBe('Continue · Sector 2');
      expect(await page.$('[data-action="restart-campaign"]')).toBeTruthy();

      await page.click('[data-action="deploy"]');
      await page.waitForFunction(() => {
        const app = (window as any).__underrun;
        return app.screen === 'playing' && app.sector === 2;
      });
      await page.evaluate(() => (window as any).__underrun.rebootRemainingSystems());
      await page.waitForFunction(() => (window as any).__underrun.screen === 'sectorClear');
      await page.click('[data-action="continue"]');
      await page.waitForFunction(() => {
        const app = (window as any).__underrun;
        return app.screen === 'playing' && app.sector === 3;
      });
      await page.evaluate(() => (window as any).__underrun.rebootRemainingSystems());
      await page.waitForSelector('.ur-outro-panel');
      expect(await page.evaluate(() => (window as any).__underrun.screen)).toBe('outro');
      await wait(250);

      const saved = await page.evaluate(async () => {
        const db = await new Promise<IDBDatabase>((resolve, reject) => {
          const request = indexedDB.open('miniapp:com.sobabear.underrun');
          request.onsuccess = () => resolve(request.result);
          request.onerror = () => reject(request.error);
        });
        const profile = await new Promise<any>((resolve, reject) => {
          const tx = db.transaction('kv', 'readonly');
          const request = tx.objectStore('kv').get('underrun-profile');
          request.onsuccess = () => resolve(request.result);
          request.onerror = () => reject(request.error);
        });
        db.close();
        return profile;
      });
      expect(saved).toMatchObject({ runs: 1, checkpoint: 1 });
      expect(saved.bestScore).toBeGreaterThan(0);

      await page.click('[data-action="title"]');
      await page.waitForSelector('.ur-title-panel');
      expect(await page.$eval('[data-action="deploy"]', (node: any) => node.textContent)).toBe('Deploy');
      expect(await page.$('.ur-record')).toBeTruthy();

      await page.reload({ waitUntil: 'networkidle0' });
      await page.waitForSelector('.ur-title-panel');
      expect(await page.$eval('[data-action="deploy"]', (node: any) => node.textContent)).toBe('Deploy');
      expect(await page.$eval('.ur-record', (node: any) => node.textContent)).toContain('BEST RUN');
      expect(errors).toEqual([]);
    } finally {
      await close();
    }
  });

  test('Korean locale renders the title, hud and pause dialog without page errors', async () => {
    const { page, errors, close } = await open({ locale: 'ko-KR' });
    try {
      expect(await page.$eval('.ur-logo', (node: any) => node.getAttribute('aria-label'))).toBe('Underrun');
      expect(await page.$eval('[data-action="deploy"]', (node: any) => node.textContent)).toBe('출격');
      expect(await page.$eval('.ur-terminal', (node: any) => node.textContent)).toContain('재부팅');
      await page.click('[data-action="deploy"]');
      await page.waitForFunction(() => (window as any).__underrun?.screen === 'playing');
      expect(await page.$eval('.ur-kicker', (node: any) => node.textContent)).toBe('구역 1 / 3');
      await page.click('.ur-pause-button');
      await page.waitForSelector('.ur-pause-panel');
      expect(await page.$eval('.ur-panel-title', (node: any) => node.textContent)).toBe('일시정지');
      expect(errors).toEqual([]);
    } finally {
      await close();
    }
  });
});
