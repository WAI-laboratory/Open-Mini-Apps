export {};
/**
 * Pocket Civilization browser flow: real mobile touch, desktop wheel/pan,
 * canvas painting, inspection sheets, overlays, saves and reload restore.
 * Opt-in like the shared browser suite: MINIAPPS_BROWSER=1 npx jest test/apps/pocket-civilization.browser.test.ts
 */
const run = process.env.MINIAPPS_BROWSER ? describe : describe.skip;

run('Pocket Civilization in a browser', () => {
  jest.setTimeout(120000);
  const { createServer } = require('../../tools/preview');
  let browser: any;
  let server: any;
  let url: string;
  const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

  beforeAll(async () => {
    const puppeteer = require('puppeteer');
    browser = await puppeteer.launch({ headless: true });
    server = createServer('pocket-civilization');
    await new Promise((resolve) => server.listen(0, resolve));
    url = `http://localhost:${server.address().port}/`;
  });

  afterAll(async () => {
    await browser?.close();
    server?.close();
  });

  async function mobilePage() {
    const page = await browser.newPage();
    const errors: string[] = [];
    page.on('pageerror', (error: Error) => errors.push(error.message));
    page.on('console', (message: any) => message.type() === 'error' && errors.push(message.text()));
    await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    await page.goto(url, { waitUntil: 'networkidle0' });
    await page.waitForFunction(() => Boolean(window.__pocketCivilization?.getWorld?.()));
    await page.evaluate(() => window.__pocketCivilization.scenario('age-of-trade'));
    await wait(500);
    return { page, errors };
  }

  test('the map renders, the tray applies a terrain power and undo restores it', async () => {
    const { page, errors } = await mobilePage();
    const canvas = await page.$('#pc-world');
    expect(canvas).toBeTruthy();
    await page.click('.pc-cat[data-category="terrain"]');
    await page.click('.pc-power[data-power="raise"]');
    const before = await page.evaluate(() => {
      const pc = window.__pocketCivilization;
      const world = pc.getWorld();
      const screen = pc.worldToScreen(world.size / 2, world.size / 2);
      const index = Math.floor(world.size / 2) * world.size + Math.floor(world.size / 2);
      return { elevation: world.elevation[index], revision: world.revision.terrain, screen };
    });
    await page.evaluate(() => {
      const pc = window.__pocketCivilization;
      const world = pc.getWorld();
      const index = Math.floor(world.size / 2) * world.size + Math.floor(world.size / 2);
      pc.setCamera(world.size / 2, world.size / 2, 10);
    });
    await wait(200);
    const point = await page.evaluate(() => {
      const pc = window.__pocketCivilization;
      const world = pc.getWorld();
      return pc.worldToScreen(world.size / 2, world.size / 2);
    });
    await page.mouse.click(point.x, point.y);
    await wait(350);
    const after = await page.evaluate(() => {
      const world = window.__pocketCivilization.getWorld();
      const index = Math.floor(world.size / 2) * world.size + Math.floor(world.size / 2);
      return { elevation: world.elevation[index], revision: world.revision.terrain, undo: world.undoStack.length };
    });
    expect(after.revision).toBeGreaterThan(before.revision);
    expect(after.elevation).not.toBe(before.elevation);
    expect(after.undo).toBeGreaterThan(0);
    await page.click('.pc-cat[data-category="tools"]');
    await page.click('.pc-undo');
    await wait(250);
    const restored = await page.evaluate(() => {
      const world = window.__pocketCivilization.getWorld();
      const index = Math.floor(world.size / 2) * world.size + Math.floor(world.size / 2);
      return { elevation: world.elevation[index], undo: world.undoStack.length };
    });
    expect(restored.elevation).toBe(before.elevation);
    expect(errors).toEqual([]);
    await page.close();
  });

  test('tap inspects, two touches pinch, and the kingdom overlay is legible', async () => {
    const { page, errors } = await mobilePage();
    const client = await page.target().createCDPSession();
    const camera0 = await page.evaluate(() => window.__pocketCivilization.getCamera());
    await client.send('Input.dispatchTouchEvent', {
      type: 'touchStart',
      touchPoints: [{ x: 140, y: 330, id: 1 }, { x: 250, y: 420, id: 2 }],
    });
    await new Promise((resolve) => setTimeout(resolve, 80));
    await client.send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: [{ x: 90, y: 280, id: 1 }, { x: 300, y: 470, id: 2 }],
    });
    await new Promise((resolve) => setTimeout(resolve, 80));
    await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await wait(250);
    const camera1 = await page.evaluate(() => window.__pocketCivilization.getCamera());
    expect(camera1.zoom).toBeGreaterThan(camera0.zoom);

    await page.evaluate(() => {
      const pc = window.__pocketCivilization;
      const world = pc.getWorld();
      const spot = world.settlements.find((settlement: any) => settlement.alive);
      pc.setCamera(spot.x, spot.y - 6, 9);
    });
    await wait(250);
    await client.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 195, y: 400, id: 3 }] });
    await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await wait(400);
    expect(await page.$('.pc-sheet-title')).toBeTruthy();
    await page.click('.pc-sheet-close');

    await page.click('.pc-overlay-btn');
    const rows = await page.$$('.pc-overlay-row');
    await rows[1].click();
    await wait(500);
    const legend = await page.$eval('.pc-legend', (element: Element) => element.textContent || '');
    expect(legend).toContain('Mercia');
    expect(legend).toContain('Orinth');
    expect(errors).toEqual([]);
    await page.close();
  });

  test('desktop wheel zooms, drag pans, and the UI never leaves a page error', async () => {
    const page = await browser.newPage();
    const errors: string[] = [];
    page.on('pageerror', (error: Error) => errors.push(error.message));
    page.on('console', (message: any) => message.type() === 'error' && errors.push(message.text()));
    await page.setViewport({ width: 1280, height: 800 });
    await page.goto(url, { waitUntil: 'networkidle0' });
    await page.waitForFunction(() => Boolean(window.__pocketCivilization?.getWorld?.()));
    await page.evaluate(() => { const pc = window.__pocketCivilization; const world = pc.getWorld(); pc.setCamera(world.size / 2, world.size / 2, 8); });
    const before = await page.evaluate(() => window.__pocketCivilization.getCamera());
    await page.mouse.move(640, 420);
    await page.mouse.wheel({ deltaY: -320 });
    await wait(250);
    const zoomed = await page.evaluate(() => window.__pocketCivilization.getCamera());
    expect(zoomed.zoom).toBeGreaterThan(before.zoom);
    await page.mouse.move(620, 400);
    await page.mouse.down();
    await page.mouse.move(520, 360, { steps: 5 });
    await page.mouse.up();
    await wait(250);
    const panned = await page.evaluate(() => window.__pocketCivilization.getCamera());
    expect(panned.x).not.toBe(zoomed.x);
    expect(errors).toEqual([]);
    await page.close();
  });

  test('a saved world survives a reload through IndexedDB autosave', async () => {
    const { page, errors } = await mobilePage();
    const name = await page.evaluate(() => window.__pocketCivilization.getWorld().name);
    page.on('dialog', (dialog: any) => dialog.accept('Browser Test World').catch(() => {}));
    await page.evaluate(() => window.__pocketCivilization.openSaves());
    await wait(300);
    await page.click('.pc-save-actions .pc-button.primary');
    await wait(900);
    expect(await page.$$('.pc-save-row')).toHaveLength(1);
    await page.reload({ waitUntil: 'networkidle0' });
    await page.waitForFunction(() => Boolean(window.__pocketCivilization?.getWorld?.()));
    const restored = await page.evaluate(() => ({
      name: window.__pocketCivilization.getWorld().name,
      tick: window.__pocketCivilization.getWorld().tick,
    }));
    expect(restored.name).toBe('Browser Test World');
    expect(restored.tick).toBeGreaterThan(0);
    expect(restored.name).not.toBe(name);
    expect(errors).toEqual([]);
    await page.close();
  });
});
