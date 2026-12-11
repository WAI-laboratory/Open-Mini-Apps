/**
 * Browser flows for Pocket Sandbox. Opt-in:
 * MINIAPPS_BROWSER=1 npx jest test/apps/pocket-sandbox.browser.test.ts --runInBand
 *
 * The suite uses a fresh browser context per flow so IndexedDB from one test
 * does not leak into the next. It covers touch input, tools, undo, scenes,
 * challenge completion, persistence, imports, downloads and landscape layout.
 */
export {};

const fs = require('fs');
const os = require('os');
const path = require('path');

const run = process.env.MINIAPPS_BROWSER ? describe : describe.skip;

run('Pocket Sandbox in a browser', () => {
  jest.setTimeout(120_000);
  const { createServer } = require('../../tools/preview');
  const { createWorld } = require('../../apps/pocket-sandbox/src/sim/world.js');
  const { serializeWorld } = require('../../apps/pocket-sandbox/src/sim/serialize.js');
  const { MATERIAL_BY_KEY } = require('../../apps/pocket-sandbox/src/sim/materials.js');
  let browser: any;
  let server: any;
  let url = '';
  const contexts: any[] = [];

  beforeAll(async () => {
    browser = await require('puppeteer').launch({ headless: true });
    server = createServer('pocket-sandbox');
    await new Promise((resolve) => server.listen(0, resolve));
    url = `http://localhost:${server.address().port}/`;
  });

  afterAll(async () => {
    await Promise.all(contexts.map((context) => context.close().catch(() => undefined)));
    await browser.close();
    server.close();
  });

  async function open({ width = 390, height = 844 }: { width?: number; height?: number } = {}) {
    const context = await browser.createBrowserContext();
    contexts.push(context);
    const page = await context.newPage();
    const errors: string[] = [];
    page.on('pageerror', (error: Error) => errors.push(error.message));
    page.on('console', (message: any) => message.type() === 'error' && errors.push(message.text()));
    await page.evaluateOnNewDocument(() => {
      Object.defineProperty(navigator, 'language', { get: () => 'en-US' });
      Object.defineProperty(navigator, 'languages', { get: () => ['en-US'] });
      // Headless Chrome exposes a Web Share shim that can hang. The app's
      // browser fallback (a download link) is what we want to exercise here.
      try {
        Object.defineProperty(navigator, 'share', { value: undefined, configurable: true });
        Object.defineProperty(navigator, 'canShare', { value: undefined, configurable: true });
      } catch {
        // Ignore browsers that do not expose the API at all.
      }
    });
    await page.setViewport({ width, height, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    await page.goto(url, { waitUntil: 'networkidle0' });
    await page.waitForFunction(() => Boolean((window as any).__pocketSandbox));
    await new Promise((resolve) => setTimeout(resolve, 700));
    return { page, errors };
  }

  async function state(page: any) {
    return page.evaluate(() => (window as any).__pocketSandbox.state);
  }

  async function counts(page: any) {
    return page.evaluate(() => (window as any).__pocketSandbox.counts());
  }

  async function clickMenuRow(page: any, label: string) {
    await page.click('.ps-menu-button');
    await page.waitForSelector('.ps-menu-row');
    await page.evaluate((text: string) => {
      const row = [...document.querySelectorAll('.ps-menu-row')].find((node) => ((node.textContent || '') as string).includes(text));
      if (!row) throw new Error(`Missing menu row ${text}`);
      (row as HTMLElement).click();
    }, label);
    await new Promise((resolve) => setTimeout(resolve, 260));
  }

  async function canvasRect(page: any) {
    return page.$eval('.ps-canvas', (element: Element) => {
      const rect = (element as HTMLElement).getBoundingClientRect();
      return { x: rect.x, y: rect.y, width: rect.width, height: rect.height };
    });
  }

  test('boots with a rendered world and no page errors', async () => {
    const { page, errors } = await open();
    const info = await page.evaluate(() => {
      const stage = document.querySelector('.ps-stage')!.getBoundingClientRect();
      const dock = document.querySelector('.ps-dock')!.getBoundingClientRect();
      const world = (window as any).__pocketSandbox.world;
      return {
        title: document.title,
        worldName: document.querySelector('.ps-world-name')!.textContent,
        stage: { width: stage.width, height: stage.height },
        dock: { width: dock.width, height: dock.height },
        world: { width: world.width, height: world.height },
        bodyHeight: document.body.scrollHeight,
        innerHeight: window.innerHeight,
        loadingHidden: document.querySelector('.ps-loading')!.getAttribute('hidden') !== null,
        swatches: document.querySelectorAll('.ps-swatch').length,
      };
    });
    expect(info.title).toBe('Pocket Sandbox');
    expect(info.world.width * info.world.height).toBeGreaterThan(10_000);
    expect(info.stage.height).toBeGreaterThan(300);
    expect(info.dock.height).toBeGreaterThan(150);
    expect(info.bodyHeight).toBe(info.innerHeight);
    expect(info.loadingHidden).toBe(true);
    expect(info.swatches).toBeGreaterThan(0);
    expect(errors).toEqual([]);
  });

  test('touch drawing paints sand and pause stops the simulation', async () => {
    const { page, errors } = await open();
    const before = await counts(page);
    const rect = await canvasRect(page);
    const client = await page.target().createCDPSession();
    const x = rect.x + rect.width * 0.5;
    const y = rect.y + rect.height * 0.3;
    await client.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
    await client.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x + 24, y: y + 34 }] });
    await client.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x + 48, y: y + 68 }] });
    await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await new Promise((resolve) => setTimeout(resolve, 350));
    const after = await counts(page);
    expect(after.sand).toBeGreaterThan(before.sand);
    await page.click('.ps-play');
    await new Promise((resolve) => setTimeout(resolve, 120));
    expect((await state(page)).paused).toBe(true);
    await page.click('.ps-play');
    expect((await state(page)).paused).toBe(false);
    expect(errors).toEqual([]);
  });

  test('line tool, undo and redo work together', async () => {
    const { page, errors } = await open();
    await page.evaluate(() => (window as any).__pocketSandbox.pause());
    await page.evaluate(() => document.querySelector('[data-material-key="water"]')?.dispatchEvent(new MouseEvent('click', { bubbles: true })));
    await page.click('[data-tool="line"]');
    const rect = await canvasRect(page);
    const before = (await counts(page)).water;
    await page.mouse.move(rect.x + rect.width * 0.22, rect.y + rect.height * 0.18);
    await page.mouse.down();
    await page.mouse.move(rect.x + rect.width * 0.72, rect.y + rect.height * 0.18, { steps: 12 });
    await page.mouse.up();
    await new Promise((resolve) => setTimeout(resolve, 250));
    const after = (await counts(page)).water;
    expect(after).toBeGreaterThan(before);
    await page.click('.ps-undo');
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect((await counts(page)).water).toBeLessThan(after);
    await page.click('.ps-redo');
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect((await counts(page)).water).toBeGreaterThanOrEqual(after);
    expect(errors).toEqual([]);
  });

  test('lab views, single-step, clear and undo work', async () => {
    const { page, errors } = await open();
    await page.evaluate(() => (window as any).__pocketSandbox.pause());
    await page.click('.ps-lab-toggle');
    await page.waitForSelector('.ps-lab:not([hidden])');
    await page.click('[data-mode="temperature"]');
    expect((await state(page)).mode).toBe('temperature');
    const beforeTick = await page.evaluate(() => (window as any).__pocketSandbox.world.tick);
    await page.evaluate(() => {
      const step = [...document.querySelectorAll('.ps-lab-action')].find((node) => (node.textContent || '').trim().endsWith('Step'));
      (step as HTMLElement).click();
    });
    expect(await page.evaluate(() => (window as any).__pocketSandbox.world.tick)).toBeGreaterThan(beforeTick);
    await page.evaluate(() => {
      const clear = [...document.querySelectorAll('.ps-lab-action')].find((node) => (node.textContent || '').includes('Clear canvas'));
      (clear as HTMLElement).click();
    });
    await page.waitForSelector('.ps-dialog');
    await page.click('.ps-dialog-actions .ps-button.danger');
    await new Promise((resolve) => setTimeout(resolve, 250));
    const cleared = await page.evaluate(() => {
      const values = Object.values((window as any).__pocketSandbox.counts()) as number[];
      return values.reduce((sum, value) => sum + value, 0);
    });
    expect(cleared).toBe(0);
    await page.click('.ps-undo');
    await new Promise((resolve) => setTimeout(resolve, 250));
    const restored = await page.evaluate(() => {
      const values = Object.values((window as any).__pocketSandbox.counts()) as number[];
      return values.reduce((sum, value) => sum + value, 0);
    });
    expect(restored).toBeGreaterThan(0);
    expect(errors).toEqual([]);
  });

  test('experiments load a real scene into a new world', async () => {
    const { page, errors } = await open();
    await clickMenuRow(page, 'Experiments');
    await page.waitForSelector('.ps-experiments');
    expect(await page.$$eval('.ps-exp-card', (nodes: Element[]) => nodes.length)).toBe(8);
    await page.evaluate(() => {
      const card = [...document.querySelectorAll('.ps-exp-card')].find((node) => (node.textContent || '').includes('Volcano Eruption'));
      (card as HTMLElement).click();
    });
    await page.waitForFunction(() => (window as any).__pocketSandbox.state.worldName === 'Volcano Eruption');
    await new Promise((resolve) => setTimeout(resolve, 500));
    const scene = await counts(page);
    expect(scene.stone).toBeGreaterThan(100);
    expect(scene.lava).toBeGreaterThan(0);
    expect(errors).toEqual([]);
  });

  test('a challenge can be completed and its progress survives reload', async () => {
    const { page, errors } = await open();
    await clickMenuRow(page, 'Challenges');
    await page.waitForSelector('.ps-challenge-card');
    await page.evaluate(() => (document.querySelectorAll('.ps-challenge-start')[0] as HTMLElement).click());
    await page.waitForFunction(() => (window as any).__pocketSandbox.state.activeChallenge === 'grow');
    await page.waitForFunction(() => document.querySelector('.ps-dialog')?.getAttribute('aria-label') === 'Challenge complete', { timeout: 15_000 });
    expect((await state(page)).completed).toContain('grow');
    await page.screenshot({ path: path.join(os.tmpdir(), 'pocket-sandbox-complete.png') });
    await page.evaluate(() => (document.querySelector('.ps-dialog-actions .ps-button.primary') as HTMLElement).click());
    await new Promise((resolve) => setTimeout(resolve, 400));
    expect((await state(page)).activeChallenge).toBeNull();
    await page.reload({ waitUntil: 'networkidle0' });
    await page.waitForFunction(() => Boolean((window as any).__pocketSandbox));
    expect((await state(page)).completed).toContain('grow');
    expect((await state(page)).worldName).toBe('A Hundred Leaves');
    expect(errors).toEqual([]);
  });

  test('worlds are saved, multiple worlds can be created, and a reload restores the current one', async () => {
    const { page, errors } = await open();
    await clickMenuRow(page, 'Worlds & saves');
    await page.waitForSelector('.ps-world-row');
    await page.evaluate(() => {
      const button = [...document.querySelectorAll('.ps-button')].find((node) => (node.textContent || '').includes('New blank world'));
      (button as HTMLElement).click();
    });
    await new Promise((resolve) => setTimeout(resolve, 800));
    const worldName = (await state(page)).worldName;
    expect(worldName).toContain('My Sandbox');
    await page.evaluate(() => document.querySelector('[data-category="powder"]')?.dispatchEvent(new MouseEvent('click', { bubbles: true })));
    await page.evaluate(() => document.querySelector('[data-material-key="sand"]')?.dispatchEvent(new MouseEvent('click', { bubbles: true })));
    const rect = await canvasRect(page);
    await page.mouse.move(rect.x + rect.width * 0.3, rect.y + rect.height * 0.25);
    await page.mouse.down();
    await page.mouse.move(rect.x + rect.width * 0.45, rect.y + rect.height * 0.4, { steps: 8 });
    await page.mouse.up();
    await new Promise((resolve) => setTimeout(resolve, 250));
    await clickMenuRow(page, 'Save now');
    await new Promise((resolve) => setTimeout(resolve, 700));
    await page.reload({ waitUntil: 'networkidle0' });
    await page.waitForFunction(() => Boolean((window as any).__pocketSandbox));
    expect((await state(page)).worldName).toBe(worldName);
    expect((await counts(page)).sand).toBeGreaterThan(0);
    expect(errors).toEqual([]);
  });

  test('a world can be renamed and the name survives reload', async () => {
    const { page, errors } = await open();
    await clickMenuRow(page, 'Worlds & saves');
    await page.waitForSelector('.ps-world-row');
    await page.click('.ps-world-actions .ps-icon-button');
    await page.waitForSelector('.ps-input');
    await page.$eval('.ps-input', (input: Element) => {
      (input as HTMLInputElement).value = '';
    });
    await page.type('.ps-input', 'Renamed World');
    await page.evaluate(() => {
      const save = [...document.querySelectorAll('.ps-dialog-actions .ps-button')].find((node) => (node.textContent || '').trim() === 'Save');
      (save as HTMLElement).click();
    });
    await new Promise((resolve) => setTimeout(resolve, 700));
    expect((await state(page)).worldName).toBe('Renamed World');
    await page.evaluate(() => {
      const close = [...document.querySelectorAll('.ps-dialog-actions .ps-button')].find((node) => (node.textContent || '').trim() === 'Close');
      (close as HTMLElement).click();
    });
    await page.reload({ waitUntil: 'networkidle0' });
    await page.waitForFunction(() => Boolean((window as any).__pocketSandbox));
    expect((await state(page)).worldName).toBe('Renamed World');
    expect(errors).toEqual([]);
  });

  test('landscape uses a side dock and still draws', async () => {
    const { page, errors } = await open();
    const portrait = await page.$eval('.ps-stage', (element: Element) => {
      const rect = element.getBoundingClientRect();
      return { width: rect.width, height: rect.height };
    });
    await page.setViewport({ width: 844, height: 390, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    await new Promise((resolve) => setTimeout(resolve, 700));
    const layout = await page.evaluate(() => {
      const stage = document.querySelector('.ps-stage')!.getBoundingClientRect();
      const dock = document.querySelector('.ps-dock')!.getBoundingClientRect();
      const world = (window as any).__pocketSandbox.world;
      return {
        stage: { x: stage.x, width: stage.width, height: stage.height },
        dock: { x: dock.x, width: dock.width, height: dock.height },
        world: { width: world.width, height: world.height },
      };
    });
    expect(layout.dock.x).toBeGreaterThan(layout.stage.x);
    expect(layout.dock.width).toBeGreaterThan(280);
    expect(layout.world.width).toBeGreaterThan(layout.world.height);
    expect(portrait.height).toBeGreaterThan(300);
    await page.evaluate(() => document.querySelector('[data-category="powder"]')?.dispatchEvent(new MouseEvent('click', { bubbles: true })));
    expect(await page.$$eval('.ps-swatch', (nodes: Element[]) => nodes.length)).toBeGreaterThan(3);
    expect(errors).toEqual([]);
  });

  test('imports a JSON world', async () => {
    const { page, errors } = await open();
    const imported = createWorld({ width: 24, height: 18, seed: 77 });
    imported.place(4, 4, MATERIAL_BY_KEY.wall);
    imported.place(5, 4, MATERIAL_BY_KEY.sand);
    imported.place(6, 4, MATERIAL_BY_KEY.lava);
    const data = serializeWorld(imported, { name: 'Imported Test' });
    const file = path.join(os.tmpdir(), `pocket-sandbox-${Date.now()}.json`);
    fs.writeFileSync(file, JSON.stringify(data));
    await page.evaluate(() => document.querySelector('input[type="file"]') as HTMLInputElement);
    const input = await page.$('input[type="file"]');
    await input!.uploadFile(file);
    await page.waitForFunction(() => (window as any).__pocketSandbox.state.worldName === 'Imported Test', { timeout: 10_000 });
    expect((await counts(page)).wall).toBeGreaterThan(0);
    expect((await counts(page)).lava).toBeGreaterThan(0);
    fs.rmSync(file, { force: true });
    expect(errors).toEqual([]);
  });

  test('exports PNG and JSON files', async () => {
    const { page, errors } = await open();
    const downloadDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pocket-sandbox-downloads-'));
    const client = await page.target().createCDPSession();
    await client.send('Page.setDownloadBehavior', { behavior: 'allow', downloadPath: downloadDir });
    await clickMenuRow(page, 'Export PNG');
    await new Promise((resolve) => setTimeout(resolve, 700));
    let files = fs.readdirSync(downloadDir);
    expect(files.some((file) => file.endsWith('.png'))).toBe(true);
    await clickMenuRow(page, 'Export JSON');
    await new Promise((resolve) => setTimeout(resolve, 700));
    files = fs.readdirSync(downloadDir);
    expect(files.some((file) => file.endsWith('.json'))).toBe(true);
    const jsonFile = files.find((file) => file.endsWith('.json'))!;
    const parsed = JSON.parse(fs.readFileSync(path.join(downloadDir, jsonFile), 'utf8'));
    expect(parsed.format).toBe('pocket-sandbox-world');
    fs.rmSync(downloadDir, { recursive: true, force: true });
    expect(errors).toEqual([]);
  });
});
