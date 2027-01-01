export {};
/**
 * Browser flows for Night Street. Opt-in:
 * `MINIAPPS_BROWSER=1 npx jest test/apps/night-street.browser.test.ts`.
 *
 * Covers the WebGL2 path, the legacy 2D fallback, the auto-hiding HUD,
 * camera inertia, DPR cap and reduced motion. Logic lives in the Node suite.
 */
const run = process.env.MINIAPPS_BROWSER ? describe : describe.skip;
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

run('Night Street in a browser', () => {
  jest.setTimeout(180000);
  const { createServer } = require('../../tools/preview');
  let puppeteer: any;
  let browser: any;
  let server: any;
  let baseUrl = '';

  beforeAll(async () => {
    puppeteer = require('puppeteer');
    server = createServer('night-street');
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    baseUrl = `http://127.0.0.1:${server.address().port}/`;
    browser = await puppeteer.launch({ headless: true, args: ['--lang=en-US'] });
  });

  afterAll(async () => {
    if (browser) await browser.close();
    if (server) {
      if (typeof server.closeAllConnections === 'function') server.closeAllConnections();
      server.close();
    }
  });

  async function open({
    query = '',
    locale = 'en-US',
    reducedMotion = false,
    blockWebgl2 = false,
    deviceScaleFactor = 2,
  } = {}) {
    const context = await browser.createBrowserContext();
    const page = await context.newPage();
    const errors: string[] = [];
    page.on('pageerror', (error: Error) => errors.push(error.message));
    page.on('console', (message: any) => {
      if (message.type() === 'error') errors.push(message.text());
    });
    await page.evaluateOnNewDocument(
      (value: { language: string; blockWebgl2: boolean }) => {
        Object.defineProperty(navigator, 'language', { get: () => value.language });
        Object.defineProperty(navigator, 'languages', { get: () => [value.language] });
        if (value.blockWebgl2) {
          const original = HTMLCanvasElement.prototype.getContext;
          HTMLCanvasElement.prototype.getContext = function getContext(type: string, ...args: any[]) {
            if (type === 'webgl2') return null;
            return (original as any).call(this, type, ...args);
          } as any;
        }
      },
      { language: locale, blockWebgl2 }
    );
    if (reducedMotion) {
      await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
    }
    await page.setViewport({ width: 390, height: 844, deviceScaleFactor, isMobile: true, hasTouch: true });
    await page.goto(`${baseUrl}${query}`, { waitUntil: 'networkidle0' });
    await page.waitForFunction(() => Boolean(window.__nightStreet && window.__nightStreet.getState), { timeout: 20000 });
    return {
      page,
      errors,
      async close() {
        await context.close();
      },
    };
  }

  function state(page: any) {
    return page.evaluate(() => window.__nightStreet.getState());
  }

  test('mounts WebGL2 at DPR 2, caps DPR 3 at 2 and shows the compact HUD', async () => {
    const first = await open({ deviceScaleFactor: 3 });
    try {
      const s = await state(first.page);
      expect(s.renderer).toBe('webgl2');
      expect(s.glError).toBeNull();
      expect(s.quality.hasFloatTargets).toBe(true);
      expect(s.quality.width).toBe(780);
      expect(s.quality.height).toBe(1688);
      expect(first.errors).toEqual([]);

      const info = await first.page.evaluate(() => {
        const canvas = document.getElementById('ns-canvas') as HTMLCanvasElement;
        const hud = document.getElementById('ns-hud') as HTMLElement;
        const heading = document.getElementById('ns-title') as HTMLElement;
        const rect = heading.getBoundingClientRect();
        return {
          webgl2: canvas.getContext('webgl2') instanceof WebGL2RenderingContext,
          backing: [canvas.width, canvas.height],
          hudHeight: hud.getBoundingClientRect().height,
          hudTop: hud.getBoundingClientRect().top,
          headingSize: [rect.width, rect.height],
          headingText: heading.textContent,
          brand: Boolean(document.querySelector('.ns-brand')),
        };
      });
      expect(info.webgl2).toBe(true);
      expect(info.backing).toEqual([780, 1688]);
      expect(info.hudHeight).toBeGreaterThan(24);
      expect(info.hudHeight).toBeLessThanOrEqual(40);
      expect(info.hudTop).toBeLessThan(24);
      expect(info.headingSize[0]).toBeLessThanOrEqual(1);
      expect(info.headingText).toBe('After Rain');
      expect(info.brand).toBe(false);
    } finally {
      await first.close();
    }
  });

  test('HUD auto-hides while walking, returns on input and stays while paused', async () => {
    const { page, errors, close } = await open();
    try {
      // It starts visible, then hides after the idle window while walking.
      expect((await state(page)).hudVisible).toBe(true);
      await wait(4300);
      expect((await state(page)).hudVisible).toBe(false);
      expect(await page.$eval('#ns-hud', (node: any) => node.dataset.visible)).toBe('false');
      await wait(550);
      const hiddenOpacity = await page.$eval('#ns-hud', (node: any) => Number(getComputedStyle(node).opacity));
      expect(hiddenOpacity).toBeLessThan(0.05);

      // Pointer activity reveals it again.
      await page.mouse.move(140, 360);
      await page.mouse.move(170, 390);
      await wait(600);
      expect((await state(page)).hudVisible).toBe(true);
      const shownOpacity = await page.$eval('#ns-hud', (node: any) => Number(getComputedStyle(node).opacity));
      expect(shownOpacity).toBeGreaterThan(0.8);

      // Pausing keeps it visible; resuming restarts the hide timer.
      await page.click('#ns-walk');
      const paused = await state(page);
      expect(paused.paused).toBe(true);
      expect(paused.hudVisible).toBe(true);
      expect(await page.$eval('#ns-walk', (node: any) => node.textContent)).toBe('Resume walk');
      // Normal pause only stops walking: the scene clock keeps running smoothly.
      await wait(500);
      const pausedLater = await state(page);
      expect(pausedLater.time).toBeGreaterThan(paused.time + 0.25);
      await wait(3800);
      expect((await state(page)).hudVisible).toBe(true);

      await page.click('#ns-walk');
      expect((await state(page)).paused).toBe(false);
      expect(await page.$eval('#ns-walk', (node: any) => node.textContent)).toBe('Pause walk');
      await wait(4300);
      expect((await state(page)).hudVisible).toBe(false);
      expect(errors).toEqual([]);
    } finally {
      await close();
    }
  });

  test('drag look carries inertia, recenters, and keyboard/seed controls still work', async () => {
    const { page, errors, close } = await open();
    try {
      await page.mouse.move(150, 430);
      await page.mouse.down();
      await page.mouse.move(250, 430, { steps: 6 });
      await page.mouse.up();
      const released = await state(page);
      expect(released.look).toBeGreaterThan(0.3);
      expect(released.yaw).toBeGreaterThan(0);
      expect(released.yaw).toBeLessThan(released.look);

      // Inertia keeps the view moving briefly after release.
      const before = released.yaw;
      await wait(70);
      const after = (await state(page)).yaw;
      expect(after).toBeGreaterThan(before);

      await wait(3600);
      const settled = await state(page);
      expect(Math.abs(settled.yaw)).toBeLessThan(0.08);

      await page.focus('#ns-canvas');
      await page.keyboard.press('ArrowRight');
      await wait(60);
      expect((await state(page)).look).toBeGreaterThan(0.3);

      // Pause first so the reset position stays deterministic while we inspect it.
      await page.click('#ns-walk');
      const beforeSeed = (await state(page)).seed;
      await page.click('#ns-fresh');
      const next = await state(page);
      expect(next.seed).not.toBe(beforeSeed);
      expect(next.z).toBe(0);
      expect(next.hudVisible).toBe(true);
      await page.click('#ns-walk');
      expect((await state(page)).paused).toBe(false);

      await page.focus('#ns-canvas');
      await page.keyboard.press('Space');
      expect((await state(page)).paused).toBe(true);
      await page.keyboard.press('Space');
      expect((await state(page)).paused).toBe(false);
      expect(errors).toEqual([]);
    } finally {
      await close();
    }
  });

  test('falls back to the legacy 2D renderer when WebGL2 is blocked or forced', async () => {
    for (const options of [{ blockWebgl2: true }, { query: '?renderer=2d' }]) {
      const { page, errors, close } = await open(options);
      try {
        const s = await state(page);
        expect(s.renderer).toBe('canvas2d');
        expect(await page.$eval('#app', (node: any) => node.dataset.renderer)).toBe('canvas2d');
        expect(await page.evaluate(() => document.querySelectorAll('canvas').length)).toBe(1);

        // The 2D canvas actually painted a varied scene (not blank).
        const colors = await page.evaluate(() => {
          const canvas = document.getElementById('ns-canvas') as HTMLCanvasElement;
          const ctx = canvas.getContext('2d') as CanvasRenderingContext2D;
          const seen = new Set<string>();
          for (let gy = 1; gy < 8; gy += 1) {
            for (let gx = 1; gx < 5; gx += 1) {
              const x = Math.floor((canvas.width * gx) / 6);
              const y = Math.floor((canvas.height * gy) / 9);
              const d = ctx.getImageData(x, y, 1, 1).data;
              seen.add(`${d[0]},${d[1]},${d[2]}`);
            }
          }
          return seen.size;
        });
        expect(colors).toBeGreaterThan(4);

        // Controls and HUD work in fallback too.
        await page.click('#ns-walk');
        expect((await state(page)).paused).toBe(true);
        await wait(4200);
        expect((await state(page)).hudVisible).toBe(true);
        expect(errors).toEqual([]);
      } finally {
        await close();
      }
    }
  });

  test('recreates targets on viewport rotation without errors', async () => {
    const { page, errors, close } = await open();
    try {
      let s = await state(page);
      expect(s.quality.width).toBe(780);
      expect(s.quality.height).toBe(1688);
      await page.setViewport({ width: 844, height: 390, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
      await wait(500);
      s = await state(page);
      expect(s.renderer).toBe('webgl2');
      expect(s.quality.width).toBe(1688);
      expect(s.quality.height).toBe(780);
      expect(await page.$eval('#ns-canvas', (node: any) => [node.width, node.height])).toEqual([1688, 780]);
      expect(errors).toEqual([]);
    } finally {
      await close();
    }
  });

  test('falls back to the 2D renderer when the WebGL2 context is lost at runtime', async () => {
    const { page, errors, close } = await open();
    try {
      const prevented = await page.evaluate(() => {
        const canvas = document.getElementById('ns-canvas') as HTMLCanvasElement;
        const event = new Event('webglcontextlost', { bubbles: false, cancelable: true });
        canvas.dispatchEvent(event);
        return event.defaultPrevented;
      });
      expect(prevented).toBe(true);
      await page.waitForFunction(() => window.__nightStreet.getState().renderer === 'canvas2d', { timeout: 8000 });
      const s = await state(page);
      expect(s.renderer).toBe('canvas2d');
      expect(await page.evaluate(() => document.querySelectorAll('canvas').length)).toBe(1);
      expect(await page.$eval('#app', (node: any) => node.dataset.renderer)).toBe('canvas2d');

      // The HUD timer and controls keep working on the fallback renderer.
      await wait(4300);
      expect((await state(page)).hudVisible).toBe(false);
      await page.mouse.move(160, 380);
      await page.mouse.move(190, 400);
      await wait(500);
      expect((await state(page)).hudVisible).toBe(true);
      await page.click('#ns-walk');
      expect((await state(page)).paused).toBe(true);
      expect(errors).toEqual([]);
    } finally {
      await close();
    }
  });

  test('prefers-reduced-motion starts paused, disables bob and keeps walking usable', async () => {
    const { page, errors, close } = await open({ reducedMotion: true });
    try {
      const start = await state(page);
      expect(start.paused).toBe(true);
      expect(start.reduced).toBe(true);
      expect(start.renderer).toBe('webgl2');
      expect((await state(page)).hudVisible).toBe(true);
      // Reduced motion + pause freezes the scene clock completely (no resume jump).
      await wait(350);
      expect((await state(page)).time).toBe(start.time);

      await page.click('#ns-walk');
      await wait(700);
      const walking = await state(page);
      expect(walking.paused).toBe(false);
      expect(walking.bobAmp).toBe(0);
      expect(walking.z).toBeGreaterThan(0.5);
      expect(errors).toEqual([]);
    } finally {
      await close();
    }
  });

  test('localized HUD stays compact in Korean', async () => {
    const { page, errors, close } = await open({ locale: 'ko-KR' });
    try {
      const text = await page.$eval('#ns-hud', (node: any) => node.textContent.replace(/\s+/g, ' ').trim());
      expect(text).toContain('거리: rain');
      const overflow = await page.evaluate(() => {
        const hud = document.getElementById('ns-hud') as HTMLElement;
        const rect = hud.getBoundingClientRect();
        return rect.left >= 0 && rect.right <= window.innerWidth && rect.width < window.innerWidth - 20;
      });
      expect(overflow).toBe(true);
      expect(errors).toEqual([]);
    } finally {
      await close();
    }
  });
});
