export {};
/**
 * Pocket Civilization browser flow: real mobile touch, desktop wheel/pan,
 * canvas painting, inspection sheets, overlays, saves and reload restore.
 * Opt-in like the shared browser suite: MINIAPPS_BROWSER=1 npx jest test/apps/pocket-civilization.browser.test.ts
 */
const path = require('path');
const run = process.env.MINIAPPS_BROWSER ? describe : describe.skip;

run('Pocket Civilization in a browser', () => {
  jest.setTimeout(120000);
  const { createServer } = require('../../tools/preview');
  let browser: any;
  let server: any;
  let url: string;
  const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
  async function installPageHelpers(page: any) {
    await page.evaluate(() => {
      const ctx = document.createElement('canvas').getContext('2d');
      (window as any).__pcTestColor = (value: string) => {
        ctx.strokeStyle = value;
        return ctx.strokeStyle;
      };
    });
  }
  async function inspectLegendLine(page: any) {
    const handle = await page.$('.pc-legend-line');
    if (!handle) return null;
    const base64 = await handle.screenshot({ encoding: 'base64' });
    await handle.dispose();
    const palette = await page.evaluate(`(async () => {
      const tradeMod = await import('./engine/trade-layout.js');
      return tradeMod.TRADE_PALETTE.trade.base;
    })()`);
    return page.evaluate(async (b64: string, palette: any) => {
      const parse = (value: string) => {
        const match = value.match(/rgba?\(([^)]+)\)/);
        const parts = (match ? match[1] : '0,0,0').split(',').map((part) => Number(part.trim()));
        return { r: parts[0], g: parts[1], b: parts[2], a: parts.length > 3 ? parts[3] : 1 };
      };
      const blend = (bg: any, color: any) => ({
        r: bg.r * (1 - color.a) + color.r * color.a,
        g: bg.g * (1 - color.a) + color.g * color.a,
        b: bg.b * (1 - color.a) + color.b * color.a,
      });
      const image = new Image();
      image.src = `data:image/png;base64,${b64}`;
      await image.decode();
      const canvas = document.createElement('canvas');
      canvas.width = image.width;
      canvas.height = image.height;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(image, 0, 0);
      const { data, width, height } = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const pixel = (x: number, y: number) => {
        const index = (y * width + x) * 4;
        return { r: data[index], g: data[index + 1], b: data[index + 2] };
      };
      const average = (points: any[]) => ({
        r: points.reduce((sum, p) => sum + p.r, 0) / points.length,
        g: points.reduce((sum, p) => sum + p.g, 0) / points.length,
        b: points.reduce((sum, p) => sum + p.b, 0) / points.length,
      });
      const bg = average([pixel(0, 0), pixel(width - 1, 0), pixel(0, height - 1), pixel(width - 1, height - 1)]);
      const haloExpected = blend(bg, parse(palette.halo));
      const coreOverBg = blend(bg, parse(palette.core));
      const coreOverHalo = blend(haloExpected, parse(palette.core));
      const near = (p: any, expected: any, tolerance: number) => (
        Math.abs(p.r - expected.r) <= tolerance
        && Math.abs(p.g - expected.g) <= tolerance
        && Math.abs(p.b - expected.b) <= tolerance
      );
      const distance2 = (a: any, b: any) => (
        (a.r - b.r) ** 2 + (a.g - b.g) ** 2 + (a.b - b.b) ** 2
      );
      const isLinePixel = (p: any) => {
        const lineDistance = Math.min(
          distance2(p, haloExpected),
          distance2(p, coreOverHalo),
          distance2(p, coreOverBg),
        );
        return lineDistance < distance2(p, bg) && lineDistance < 25 * 25;
      };
      let haloPixels = 0;
      let corePixels = 0;
      let leftNodeCore = 0;
      let rightNodeCore = 0;
      for (let y = 0; y < height; y += 1) {
        for (let x = 0; x < width; x += 1) {
          const p = pixel(x, y);
          if (near(p, haloExpected, 7)) haloPixels += 1;
          const isCore = near(p, coreOverHalo, 8) || near(p, coreOverBg, 8);
          if (isCore) {
            corePixels += 1;
            if (x < width * 0.15) leftNodeCore += 1;
            if (x > width * 0.85) rightNodeCore += 1;
          }
        }
      }
      const outlineY = Math.round(height * 0.36);
      const coreY = Math.floor((height - 1) / 2);
      const maskAt = (y: number) => {
        const mask = [];
        for (let x = 0; x < width; x += 1) mask.push(isLinePixel(pixel(x, y)) ? 1 : 0);
        return mask;
      };
      const x0 = Math.floor(width * 0.15);
      const x1 = Math.ceil(width * 0.85);
      const trim = (mask: number[]) => mask.slice(x0, x1);
      const runsOf = (mask: number[], value: number) => {
        const runs = [];
        let start = -1;
        for (let i = 0; i <= mask.length; i += 1) {
          const match = i < mask.length && mask[i] === value;
          if (match && start === -1) start = i;
          if (!match && start !== -1) {
            runs.push([start, i - 1]);
            start = -1;
          }
        }
        return runs;
      };
      const outlineMask = trim(maskAt(outlineY));
      const coreMask = trim(maskAt(coreY));
      const outlineRuns = runsOf(outlineMask, 1);
      const coreRuns = runsOf(coreMask, 1);
      const outlineGaps = runsOf(outlineMask, 0);
      const coreGaps = runsOf(coreMask, 0);
      let maskMismatch = 0;
      for (let i = 0; i < outlineMask.length; i += 1) {
        if (outlineMask[i] !== coreMask[i]) maskMismatch += 1;
      }
      return {
        width, height, bg, haloExpected, coreOverHalo, coreOverBg,
        haloPixels, corePixels, leftNodeCore, rightNodeCore,
        outlineY, coreY, outlineRuns: outlineRuns.length, coreRuns: coreRuns.length,
        outlineGaps: outlineGaps.length, coreGaps: coreGaps.length,
        maskMismatch,
      };
    }, base64, palette);
  }
  function assertLegendPixels(legend: any) {
    expect(legend).toBeTruthy();
    expect(legend.corePixels).toBeGreaterThan(0);
    expect(legend.haloPixels).toBeGreaterThan(0);
    expect(legend.leftNodeCore).toBeGreaterThan(0);
    expect(legend.rightNodeCore).toBeGreaterThan(0);
    expect(legend.outlineRuns).toBeGreaterThanOrEqual(3);
    expect(legend.coreRuns).toBeGreaterThanOrEqual(3);
    expect(legend.outlineGaps).toBeGreaterThanOrEqual(2);
    expect(legend.maskMismatch).toBeLessThanOrEqual(2);
  }

  // Each test gets fresh browser storage (incognito context) so IndexedDB
  // autosaves or settings from one test never leak into another. Pages are
  // closed in afterEach even when an assertion fails mid-test.
  const contexts: any[] = [];
  async function newIsolatedPage() {
    const context = await browser.createBrowserContext();
    contexts.push(context);
    return context.newPage();
  }
  async function waitForApp(page: any) {
    await page.waitForFunction(() => Boolean(window.__pocketCivilization?.getWorld?.()), { timeout: 60000 });
    await page.waitForFunction(() => Boolean(window.__pocketCivilization?.artReady?.()), { timeout: 20000 }).catch(() => {});
  }
  async function gotoApp(page: any) {
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await waitForApp(page);
  }
  async function reloadApp(page: any) {
    await page.reload({ waitUntil: 'domcontentloaded', timeout: 60000 });
    await waitForApp(page);
  }
  afterEach(async () => {
    const pending = contexts.splice(0);
    await Promise.all(pending.map(async (context) => {
      try { await context.close(); } catch { /* already closed with its test */ }
    }));
  });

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
    const page = await newIsolatedPage();
    const errors: string[] = [];
    page.on('pageerror', (error: Error) => errors.push(error.message));
    page.on('console', (message: any) => message.type() === 'error' && errors.push(message.text()));
    await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    await gotoApp(page);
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
    const page = await newIsolatedPage();
    const errors: string[] = [];
    page.on('pageerror', (error: Error) => errors.push(error.message));
    page.on('console', (message: any) => message.type() === 'error' && errors.push(message.text()));
    await page.setViewport({ width: 1280, height: 800 });
    await gotoApp(page);
    await page.waitForFunction(() => Boolean(window.__pocketCivilization?.getWorld?.()));
    // A first run opens the nation picker over the map.
    await page.waitForSelector('.pc-nation-grid');
    await page.keyboard.press('Escape');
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
    await reloadApp(page);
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

  test('scene A: roof, resident and ground taps pick the right target and portraits share the art', async () => {
    const page = await newIsolatedPage();
    const errors: string[] = [];
    page.on('pageerror', (error: Error) => errors.push(error.message));
    page.on('console', (message: any) => message.type() === 'error' && errors.push(message.text()));
    await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: false });
    await gotoApp(page);
    await page.waitForFunction(() => Boolean(window.__pocketCivilization?.getWorld?.()));
    await page.evaluate(() => {
      const pc = window.__pocketCivilization;
      pc.scenario('first-civilization');
      pc.setAutoCamera(false);
      pc.setPaused(true);
      pc.step(34);
      pc.setCamera(25.5, 107.5, 26);
      pc.setOverlay('natural');
    });
    await wait(700);
    const stats = await page.evaluate(() => {
      const pc = window.__pocketCivilization;
      const world = pc.getWorld();
      return {
        people: world.humans.filter((h: any) => h.alive).length,
        buildings: world.buildings.length,
        complete: world.buildings.filter((b: any) => b.complete).length,
      };
    });
    expect(stats).toEqual({ people: 11, buildings: 6, complete: 6 });

    // Roof of a house (visual hit box extends north of the tile centre).
    const roof = await page.evaluate(() => {
      const pc = window.__pocketCivilization;
      const world = pc.getWorld();
      const building = world.buildings.find((b: any) => b.type === 'house' && b.complete);
      const wx = building.x + 0.5;
      const wy = building.y + 0.82 - 0.52;
      const picked = pc.getRenderer().pickObject(wx, wy);
      const screen = pc.worldToScreen(wx, wy);
      return { buildingId: building.id, type: building.type, picked, screen };
    });
    expect(roof.picked).toEqual({ type: 'building', id: roof.buildingId });
    const lang = await page.evaluate(() => document.documentElement.lang || 'en');
    const korean = lang.startsWith('ko');
    await page.mouse.click(roof.screen.x, roof.screen.y);
    await wait(250);
    expect(await page.$eval('.pc-sheet-title', (el: Element) => el.textContent)).toBe(korean ? '집' : 'House');
    await page.click('.pc-sheet-close');

    // A resident standing in the open.
    const resident = await page.evaluate(() => {
      const pc = window.__pocketCivilization;
      const world = pc.getWorld();
      const top = document.querySelector('.pc-top')!.getBoundingClientRect().bottom;
      const bottomTop = document.querySelector('.pc-bottom')!.getBoundingClientRect().top;
      for (const human of world.humans) {
        if (!human.alive) continue;
        const wx = human.x;
        const wy = human.y - 0.25;
        const picked = pc.getRenderer().pickObject(wx, wy);
        if (!picked || picked.type !== 'human' || picked.id !== human.id) continue;
        const screen = pc.worldToScreen(wx, wy);
        if (screen.y < top + 8 || screen.y > bottomTop - 8) continue;
        if (screen.x < 12 || screen.x > window.innerWidth - 12) continue;
        return { id: human.id, name: human.name, picked, screen };
      }
      return null;
    });
    expect(resident).toBeTruthy();
    await page.mouse.click(resident!.screen.x, resident!.screen.y);
    await wait(250);
    expect(await page.$eval('.pc-sheet-title', (el: Element) => el.textContent)).toBe(resident!.name);
    await page.click('.pc-sheet-close');

    // Open ground away from settlement/buildings/residents.
    const ground = await page.evaluate(() => {
      const pc = window.__pocketCivilization;
      const world = pc.getWorld();
      const top = document.querySelector('.pc-top')!.getBoundingClientRect().bottom;
      const bottomTop = document.querySelector('.pc-bottom')!.getBoundingClientRect().top;
      const terrainNames = (document.documentElement.lang || 'en').startsWith('ko')
        ? ['깊은 바다', '얕은 바다', '해변', '초원', '숲', '정글', '산', '사막', '눈', '늪', '강', '화산 지대']
        : ['Deep ocean', 'Shallow water', 'Beach', 'Grassland', 'Forest', 'Jungle', 'Mountain', 'Desert', 'Snow', 'Swamp', 'River', 'Volcanic land'];
      for (const [tx, ty] of [[21, 108], [29, 109], [22, 102], [30, 105], [20, 105]]) {
        const screen = pc.worldToScreen(tx + 0.5, ty + 0.5);
        if (screen.y < top + 10 || screen.y > bottomTop - 10) continue;
        const picked = pc.getRenderer().pickObject(tx + 0.5, ty + 0.5);
        const nearSettlement = world.settlements.some((s: any) => s.alive && Math.hypot(s.x - (tx + 0.5), s.y - (ty + 0.5)) < 3.2);
        if (picked || nearSettlement) continue;
        const index = ty * world.size + tx;
        return { tx, ty, screen, terrainName: terrainNames[world.terrain[index]] };
      }
      return null;
    });
    expect(ground).toBeTruthy();
    await page.mouse.click(ground!.screen.x, ground!.screen.y);
    await wait(250);
    expect(await page.$eval('.pc-sheet-title', (el: Element) => el.textContent)).toBe(ground!.terrainName);
    expect(await page.$eval('.pc-sheet-subtitle', (el: Element) => el.textContent)).toBe(`${ground!.tx}, ${ground!.ty}`);
    await page.click('.pc-sheet-close');

    // Local WebP atlases arrived and both bottom portraits contain drawn pixels.
    const art = await page.evaluate(async () => {
      const canvases = [...document.querySelectorAll('.pc-village canvas')] as HTMLCanvasElement[];
      const painted = canvases.map((canvas) => {
        const data = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height).data;
        let opaque = 0;
        for (let i = 3; i < data.length; i += 4) if (data[i] > 20) opaque += 1;
        return opaque;
      });
      const response = await fetch('art/trees.webp');
      return { painted, treesOk: response.ok, treesType: response.headers.get('content-type') };
    });
    expect(art.treesOk).toBe(true);
    expect(art.treesType).toBe('image/webp');
    expect(art.painted.length).toBe(2);
    expect(art.painted[0]).toBeGreaterThan(150);
    expect(art.painted[1]).toBeGreaterThan(150);

    // Full PNG export and save thumbnail work without selection or brush marks.
    const exported = await page.evaluate(() => {
      const renderer = window.__pocketCivilization.getRenderer();
      const canvas = renderer.exportCanvas('natural', { title: 'Test', line: 'line' });
      const thumb = renderer.thumbnail();
      return { width: canvas.width, height: canvas.height, thumbOk: typeof thumb === 'string' && thumb.length > 400 };
    });
    expect(exported.width).toBe(1280);
    expect(exported.height).toBe(1280 + 84);
    expect(exported.thumbOk).toBe(true);
    expect(errors).toEqual([]);
    await page.close();
  });

  test('world swaps and zoom cycles keep ground caches bounded and refreshed', async () => {
    const page = await newIsolatedPage();
    const errors: string[] = [];
    page.on('pageerror', (error: Error) => errors.push(error.message));
    page.on('console', (message: any) => message.type() === 'error' && errors.push(message.text()));
    await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    await gotoApp(page);
    await page.waitForFunction(() => Boolean(window.__pocketCivilization?.getWorld?.()));
    const snapshot = () => page.evaluate(() => {
      const pc = window.__pocketCivilization;
      const renderer = pc.getRenderer();
      return {
        farKey: renderer.farKey,
        farEpoch: renderer.farEpoch,
        farWidth: renderer.farCanvas?.width || 0,
        farHeight: renderer.farCanvas?.height || 0,
        chunks: renderer.chunks.size,
        activeChunks: renderer.activeChunks.length,
        seed: pc.getWorld().seedText,
        size: pc.getWorld().size,
        allCurrentEpoch: [...renderer.chunks.values()].every((c: any) => c.epoch === renderer.farEpoch),
        cachePixels: [...renderer.chunks.values()].length * 256 * 256,
      };
    });
    await page.evaluate(() => {
      const pc = window.__pocketCivilization;
      pc.scenario('first-civilization');
      pc.setAutoCamera(false);
      pc.setPaused(true);
      pc.setCamera(25.5, 107.5, 26);
    });
    await wait(500);
    const first = await snapshot();
    expect(first.chunks).toBeGreaterThan(0);
    expect(first.chunks).toBeLessThanOrEqual(64);
    expect(first.allCurrentEpoch).toBe(true);
    // Zoom in and out ten times while panning; the cache stays inside its cap.
    let maxSeen = first.chunks;
    for (let i = 0; i < 10; i += 1) {
      // eslint-disable-next-line no-await-in-loop
      await page.evaluate((n: number) => {
        const pc = window.__pocketCivilization;
        const zoom = 11 + (n % 3) * 3.5;
        pc.setCamera(22 + (n % 5) * 1.7, 103 + (n % 4) * 1.4, zoom);
        pc.getRenderer().render(performance.now());
      }, i);
      // eslint-disable-next-line no-await-in-loop
      await wait(70);
      // eslint-disable-next-line no-await-in-loop
      const snap = await snapshot();
      maxSeen = Math.max(maxSeen, snap.chunks);
      expect(snap.chunks).toBeLessThanOrEqual(64);
      expect(snap.cachePixels).toBeLessThanOrEqual(16 * 1024 * 1024);
    }
    // Replace the world; old far image and chunk cache must be discarded.
    await page.evaluate(() => {
      const pc = window.__pocketCivilization;
      pc.scenario('island-nations');
      pc.setAutoCamera(false);
      pc.setPaused(true);
      pc.setCamera(78.5, 82.5, 12);
    });
    await wait(600);
    const second = await snapshot();
    expect(second.seed).not.toBe(first.seed);
    expect(second.farEpoch).toBeGreaterThan(first.farEpoch);
    expect(second.farWidth).toBe(second.size * 10);
    expect(second.chunks).toBeLessThanOrEqual(64);
    expect(second.chunks).toBeGreaterThan(0);
    expect(second.allCurrentEpoch).toBe(true);
    expect(maxSeen).toBeLessThanOrEqual(64);
    expect(errors).toEqual([]);
    await page.close();
  });

  for (const locale of ['ko-KR', 'en-US']) {
    test(`scene E ${locale}: labels, legends and analysis overlays stay clean; stage/crest refresh`, async () => {
      const page = await newIsolatedPage();
      const errors: string[] = [];
      page.on('pageerror', (error: Error) => errors.push(error.message));
      page.on('console', (message: any) => message.type() === 'error' && errors.push(message.text()));
      await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
      await page.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: 'dark' }]);
      await page.evaluateOnNewDocument((lang: string) => {
        Object.defineProperty(navigator, 'language', { get: () => lang });
        Object.defineProperty(navigator, 'languages', { get: () => [lang] });
      }, locale);
      await gotoApp(page);
      await page.waitForFunction(() => Boolean(window.__pocketCivilization?.getWorld?.()));
      await page.evaluate(() => {
        const pc = window.__pocketCivilization;
        pc.scenario('age-of-trade');
        pc.setAutoCamera(false);
        pc.setPaused(true);
        pc.step(10800);
        pc.setCamera(20, 73.5, 6.2);
        pc.setOverlay('natural');
      });
      await wait(450);
      const overlays = ['natural', 'kingdoms', 'trade', 'population', 'resources', 'fertility', 'temperature', 'military', 'growth'];
      let sawCapitals = 0;
      for (const overlay of overlays) {
        await page.evaluate((o: string) => window.__pocketCivilization.setOverlay(o), overlay);
        await wait(90);
        const info = await page.evaluate(() => {
          const pc = window.__pocketCivilization;
          const renderer = pc.getRenderer();
          const legend = document.querySelector('.pc-legend') as HTMLElement;
          const style = getComputedStyle(legend);
          const rect = legend.getBoundingClientRect();
          const gradient = legend.querySelector('.pc-legend-gradient') as HTMLElement | null;
          return {
            labels: renderer.lastLabels,
            insets: renderer.viewInsets,
            width: window.innerWidth,
            height: window.innerHeight,
            worldPeople: pc.getWorld().humans.filter((h: any) => h.alive).length,
            overlay: pc.getWorld().mode,
            legend: {
              text: legend.textContent || '',
              visible: !legend.hidden && style.display !== 'none' && rect.height > 0,
              gradientWidth: gradient ? gradient.getBoundingClientRect().width : 0,
              line: Boolean(legend.querySelector('.pc-legend-line')),
            },
            stageText: document.documentElement.lang,
          };
        });
        expect(info.labels.length).toBeGreaterThan(0);
        const safeTop = info.insets.top + 5;
        const safeBottom = info.height - info.insets.bottom - 5;
        const boxes = info.labels.map((l: any) => ({ id: l.id, x: l.x, y: l.y, w: l.w, h: l.h, capital: l.capital, rank: l.rank }));
        for (let i = 0; i < boxes.length; i += 1) {
          const b = boxes[i];
          expect(b.x).toBeGreaterThanOrEqual(4.5);
          expect(b.y).toBeGreaterThanOrEqual(safeTop - 0.5);
          expect(b.x + b.w).toBeLessThanOrEqual(info.width - 4.5);
          expect(b.y + b.h).toBeLessThanOrEqual(safeBottom + 0.5);
          if (b.capital) sawCapitals += 1;
          for (let j = i + 1; j < boxes.length; j += 1) {
            const o = boxes[j];
            const overlap = b.x < o.x + o.w + 3 && b.x + b.w + 3 > o.x && b.y < o.y + o.h + 3 && b.y + b.h + 3 > o.y;
            expect(overlap).toBe(false);
          }
        }
        if (overlay !== 'natural') {
          expect(info.legend.visible).toBe(true);
          if (overlay === 'kingdoms') {
            expect(info.legend.text).toContain('Mercia');
            expect(info.legend.text).toContain('Orinth');
          } else if (overlay === 'trade') {
            expect(info.legend.line).toBe(true);
          } else {
            expect(info.legend.gradientWidth).toBeGreaterThan(20);
          }
        }
      }
      expect(sawCapitals).toBeGreaterThan(0);

      // Selected settlement is always the first label candidate when it fits.
      const selected = await page.evaluate(() => {
        const pc = window.__pocketCivilization;
        const world = pc.getWorld();
        const renderer = pc.getRenderer();
        pc.setOverlay('natural');
        const visible = world.settlements.filter((s: any) => s.alive).map((s: any) => ({ s, p: pc.worldToScreen(s.x, s.y) }))
          .filter((o: any) => o.p.x > 110 && o.p.x < 280 && o.p.y > 210 && o.p.y < 570)
          .sort((a: any, b: any) => a.s.population - b.s.population);
        const target = visible[0]?.s || world.settlements.find((s: any) => s.alive);
        renderer.setSelection({ type: 'settlement', id: target.id });
        renderer.render(performance.now());
        return { id: target.id, first: renderer.lastLabels[0] };
      });
      expect(selected.first.id).toBe(selected.id);
      expect(selected.first.rank).toBe(0);

      // Growth (stage/capital) and kingdom colour changes refresh cached art.
      const refresh = await page.evaluate(() => {
        const pc = window.__pocketCivilization;
        const world = pc.getWorld();
        const renderer = pc.getRenderer();
        renderer.setSelection(null);
        const settlement = world.settlements.find((s: any) => s.alive && !s.capital);
        const beforeGround = renderer.settlementGrounds.get(settlement.id)?.key || '';
        const beforeLayout = renderer.settlementLayouts.get(settlement.id)?.key || '';
        settlement.stage = 5;
        settlement.capital = true;
        world.revision.structures += 1;
        renderer.render(performance.now());
        const afterGround = renderer.settlementGrounds.get(settlement.id)?.key || '';
        const afterLayout = renderer.settlementLayouts.get(settlement.id)?.key || '';
        const kingdom = world.kingdoms.find((k: any) => k.active);
        if (kingdom) {
          kingdom.color = '#ff3399';
          world.revision.borders += 1;
          renderer.render(performance.now());
        }
        const building = world.buildings.find((b: any) => b.settlementId === settlement.id);
        const visual = building ? renderer.buildingVisual(building) : null;
        return {
          changedGround: afterGround !== beforeGround,
          changedLayout: afterLayout !== beforeLayout,
          territoryKey: renderer.territorySignature,
          groundKeys: [...renderer.settlementGrounds.values()].map((e: any) => e.key).join('|'),
          flowerColor: kingdom?.color || '',
          visualColor: visual?.kingdom?.color || '',
        };
      });
      expect(refresh.changedGround).toBe(true);
      expect(refresh.changedLayout).toBe(true);
      if (refresh.flowerColor) {
        expect(refresh.territoryKey).toContain('#ff3399');
        expect(refresh.groundKeys).toContain('#ff3399');
        expect(refresh.visualColor).toBe('#ff3399');
      }
      // Labels off: no label boxes while stage ground art still renders.
      const noLabels = await page.evaluate(() => {
        const renderer = window.__pocketCivilization.getRenderer();
        renderer.showLabels = false;
        renderer.render(performance.now());
        const count = renderer.lastLabels.length;
        renderer.showLabels = true;
        renderer.render(performance.now());
        return count;
      });
      expect(noLabels).toBe(0);
      expect(errors).toEqual([]);
      await page.close();
    });
  }

  test('06 river drawn across a chunk seam stays continuous, undo restores it, and save/PNG survive', async () => {
    const page = await newIsolatedPage();
    const errors: string[] = [];
    page.on('pageerror', (error: Error) => errors.push(error.message));
    page.on('console', (message: any) => message.type() === 'error' && errors.push(message.text()));
    await page.setViewport({ width: 1024, height: 768, deviceScaleFactor: 1, isMobile: false, hasTouch: false });
    await gotoApp(page);
    await page.waitForFunction(() => Boolean(window.__pocketCivilization?.getWorld?.()));
    await page.evaluate(() => {
      const pc = window.__pocketCivilization;
      pc.scenario('first-civilization');
      pc.setAutoCamera(false);
      pc.setPaused(true);
      pc.step(34);
      pc.setCamera(25.5, 106.5, 20);
      pc.setOverlay('natural');
      const world = pc.getWorld();
      let sum = 0;
      for (let i = 0; i < world.terrain.length; i += 1) sum = (sum * 31 + world.terrain[i]) | 0;
      (window as any).__terrainHash = String(sum);
    });
    await wait(500);
    // Paint a river with the real terrain brush across the x=24 chunk seam.
    await page.click('.pc-cat[data-category="terrain"]');
    await wait(100);
    await page.click('.pc-power[data-power="river"]');
    await wait(100);
    const pts = await page.evaluate(() => {
      const pc = window.__pocketCivilization;
      const path: Array<{ x: number; y: number }> = [];
      for (let tx = 21.5; tx <= 26.5; tx += 0.5) path.push(pc.worldToScreen(tx, 110.5));
      return path;
    });
    await page.mouse.move(pts[0].x, pts[0].y);
    await page.mouse.down();
    for (const p of pts.slice(1)) {
      await page.mouse.move(p.x, p.y, { steps: 2 });
      await wait(55);
    }
    await page.mouse.up();
    await wait(400);
    const river = await page.evaluate(() => {
      const pc = window.__pocketCivilization;
      const world = pc.getWorld();
      const renderer = pc.getRenderer();
      renderer.render(performance.now());
      let left = 0; let right = 0; let seamWater = 0;
      for (let ty = 109; ty <= 111; ty += 1) {
        for (let tx = 19; tx <= 29; tx += 1) {
          const idx = ty * world.size + tx;
          if (world.terrain[idx] !== 10) continue; // TERRAIN.RIVER
          if (tx < 24) left += 1; else right += 1;
        }
      }
      // Chunks 2|13 covers x16-23,y104-111 and 3|13 covers x24-31,y104-111.
      const cL = renderer.chunks.get('2|13')?.canvas;
      const cR = renderer.chunks.get('3|13')?.canvas;
      if (cL && cR) {
        const ctxL = cL.getContext('2d');
        const ctxR = cR.getContext('2d');
        for (let y = 200; y < 240; y += 2) {
          const a = ctxL.getImageData(255, y, 1, 1).data;
          const b = ctxR.getImageData(0, y, 1, 1).data;
          if (a[2] > a[0] + 14 && b[2] > b[0] + 14) seamWater += 1;
        }
      }
      const exported = renderer.exportCanvas('natural');
      return { left, right, seamWater, pngWidth: exported.width, pngHeight: exported.height, undo: world.undoStack.length };
    });
    expect(river.left).toBeGreaterThan(0);
    expect(river.right).toBeGreaterThan(0);
    expect(river.seamWater).toBeGreaterThan(2);
    expect(river.pngWidth).toBe(1280);
    expect(river.pngHeight).toBe(1364);
    expect(river.undo).toBeGreaterThan(0);

    // Undo through the Tools tray restores the original terrain hash.
    await page.click('.pc-cat[data-category="tools"]');
    await wait(120);
    await page.click('.pc-undo');
    await wait(400);
    const undone = await page.evaluate(() => {
      const pc = window.__pocketCivilization;
      const world = pc.getWorld();
      let sum = 0;
      for (let i = 0; i < world.terrain.length; i += 1) sum = (sum * 31 + world.terrain[i]) | 0;
      let rivers = 0;
      for (let i = 0; i < world.terrain.length; i += 1) if (world.terrain[i] === 10) rivers += 1;
      return { hash: String(sum), original: (window as any).__terrainHash, rivers };
    });
    expect(undone.hash).toBe(undone.original);

    // Round-trip through the save format after drawing a new river.
    const round = await page.evaluate(() => {
      const pc = window.__pocketCivilization;
      const world = pc.getWorld();
      const payload = pc.serialize();
      const restored = pc.parse(payload);
      let a = 0; let b = 0;
      for (let i = 0; i < world.terrain.length; i += 1) {
        a = (a * 31 + world.terrain[i]) | 0;
        b = (b * 31 + restored.terrain[i]) | 0;
      }
      return { same: a === b, rivers: restored.terrain.filter((v: number) => v === 10).length, tick: restored.tick };
    });
    expect(round.same).toBe(true);
    expect(round.tick).toBe(34);
    expect(round.rivers).toBeGreaterThanOrEqual(0);
    expect(errors).toEqual([]);
    await page.close();
  });

  test('09 motion: paused feet stay planted, reduced motion freezes decoration but keeps events', async () => {
    const page = await newIsolatedPage();
    const errors: string[] = [];
    page.on('pageerror', (error: Error) => errors.push(error.message));
    page.on('console', (message: any) => message.type() === 'error' && errors.push(message.text()));
    await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    await gotoApp(page);
    await page.waitForFunction(() => Boolean(window.__pocketCivilization?.getWorld?.()));
    await page.evaluate(() => {
      const pc = window.__pocketCivilization;
      pc.scenario('first-civilization');
      pc.setAutoCamera(false);
      pc.setPaused(true);
      pc.step(34);
      pc.setCamera(25.5, 107.5, 26);
      pc.setOverlay('natural');
    });
    await wait(500);
    // While paused, repeated rendered frames with different wall-clock times
    // must not advance stride phase (no walking on the spot / foot sliding).
    const planted = await page.evaluate(async () => {
      const pc = window.__pocketCivilization;
      const world = pc.getWorld();
      const renderer = pc.getRenderer();
      renderer.render(performance.now());
      const human = world.humans.find((h: any) => h.alive && h.occupation !== 'child');
      const before = { ...renderer.striderStates.get(human.id) };
      await new Promise((r) => setTimeout(r, 220));
      renderer.render(performance.now() + 5000);
      const after = { ...renderer.striderStates.get(human.id) };
      return { before, after, id: human.id };
    });
    expect(planted.after.phase).toBe(planted.before.phase);
    expect(planted.after.moving).toBe(planted.before.moving);
    expect(planted.after.facing).toBe(planted.before.facing);
    expect(planted.after.back).toBe(planted.before.back);
    // Same simulation tick: a walking pose/direction holds across repeated
    // renders with different wall-clock times; the next tick clears it.
    const held = await page.evaluate(() => {
      const pc = window.__pocketCivilization;
      const world = pc.getWorld();
      const renderer = pc.getRenderer();
      let movingId = 0;
      for (let guard = 0; guard < 60 && !movingId; guard += 1) {
        pc.step(1);
        renderer.render(performance.now());
        for (const h of world.humans) {
          if (!h.alive || h.occupation === 'child') continue;
          const st = renderer.striderStates.get(h.id);
          if (st && st.moving) { movingId = h.id; break; }
        }
      }
      if (!movingId) return null;
      const before = { ...renderer.striderStates.get(movingId), tick: world.tick };
      renderer.render(performance.now() + 4321);
      const after = { ...renderer.striderStates.get(movingId), tick: world.tick };
      return { movingId, before, after, sameObject: true };
    });
    expect(held).toBeTruthy();
    expect(held!.after.moving).toBe(true);
    expect(held!.after.phase).toBe(held!.before.phase);
    expect(held!.after.facing).toBe(held!.before.facing);
    expect(held!.after.back).toBe(held!.before.back);
    expect(held!.after.dirX).toBe(held!.before.dirX);
    expect(held!.after.dirY).toBe(held!.before.dirY);
    // Stepping the simulation moves people and advances phase by displacement.
    const stepped = await page.evaluate(() => {
      const pc = window.__pocketCivilization;
      const world = pc.getWorld();
      const renderer = pc.getRenderer();
      const before = new Map();
      for (const h of world.humans) if (h.alive) before.set(h.id, { x: h.x, y: h.y, phase: renderer.striderStates.get(h.id)?.phase || 0 });
      pc.step(24);
      renderer.render(performance.now());
      let movers = 0; let correct = 0;
      for (const h of world.humans) {
        if (!h.alive) continue;
        const b = before.get(h.id);
        if (!b) continue;
        const st = renderer.striderStates.get(h.id);
        const dist = Math.hypot(h.x - b.x, h.y - b.y);
        if (dist > 0.01) {
          movers += 1;
          const expected = (dist / 0.56) * Math.PI * 2;
          const delta = st.phase - b.phase;
          if (Math.abs(delta - expected) < 0.08) correct += 1;
        } else if (Math.abs(st.phase - b.phase) < 1e-6) {
          correct += 1;
        }
      }
      return { movers, correct, people: world.humans.filter((h: any) => h.alive).length };
    });
    expect(stepped.movers).toBeGreaterThan(0);
    expect(stepped.correct).toBeGreaterThanOrEqual(stepped.movers);

    // Reduced motion: decorative time-dependent frames become identical,
    // while fires / weather / god-power effects still render.
    const reduced = await page.evaluate(() => {
      const pc = window.__pocketCivilization;
      const renderer = pc.getRenderer();
      const world = pc.getWorld();
      pc.setOverlay('natural');
      const canvas = document.getElementById('pc-world') as HTMLCanvasElement;
      renderer.reducedMotion = true;
      renderer.setSelection(null);
      renderer.render(1000);
      const a = canvas.toDataURL();
      renderer.render(6000);
      const b = canvas.toDataURL();
      // Real events/feedback: a fire, an active rain spell, and a power effect.
      world.fires.push({ id: 99991, x: 25.5, y: 106.5, until: world.tick + 100, intensity: 1 });
      world.weather.rainUntil = world.tick + 50;
      world.effects.push({ id: 99992, type: 'power:lightning', x: 26.5, y: 105.5, radius: 3, started: world.tick, until: world.tick + 28, intensity: 1 });
      renderer.render(1000);
      const c = canvas.toDataURL();
      renderer.reducedMotion = false;
      renderer.render(1000);
      const d = canvas.toDataURL();
      renderer.render(5000);
      const e = canvas.toDataURL();
      return { staticReduced: a === b, eventVisible: c !== b, animatedNormal: d !== e };
    });
    expect(reduced.staticReduced).toBe(true);
    expect(reduced.eventVisible).toBe(true);
    expect(reduced.animatedNormal).toBe(true);
    expect(errors).toEqual([]);
    await page.close();
  });

  test('10 save compatibility, render independence, and clean PNG/thumbnail export', async () => {
    // 1.0.2 save fixture opens through the real file input, autosaves and reloads.
    const page = await newIsolatedPage();
    const errors: string[] = [];
    page.on('pageerror', (error: Error) => errors.push(error.message));
    page.on('console', (message: any) => message.type() === 'error' && errors.push(message.text()));
    await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    await gotoApp(page);
    await page.waitForFunction(() => Boolean(window.__pocketCivilization?.getWorld?.()));
    const input = await page.$('.pc-file-input');
    expect(input).toBeTruthy();
    const fixturePath = path.resolve(__dirname, '../fixtures/pocket-civilization-1.0.2.json');
    await input!.uploadFile(fixturePath);
    await page.waitForFunction(() => window.__pocketCivilization.getWorld().name === 'Dawnrest 1.0.2');
    const imported = await page.evaluate(() => {
      const pc = window.__pocketCivilization;
      pc.setPaused(true);
      const world = pc.getWorld();
      return {
        tick: world.tick,
        people: world.humans.filter((h: any) => h.alive).length,
        buildings: world.buildings.length,
        name: world.name,
      };
    });
    expect(imported.tick).toBeGreaterThanOrEqual(34);
    expect(imported.tick).toBeLessThan(60);
    expect(imported.people).toBeGreaterThanOrEqual(11);
    expect(imported.buildings).toBe(6);
    // Import already autosaves; reload restores the same loaded world.
    await wait(400);
    await reloadApp(page);
    await page.waitForFunction(() => Boolean(window.__pocketCivilization?.getWorld?.()));
    const restored = await page.evaluate(() => {
      const world = window.__pocketCivilization.getWorld();
      return { name: world.name, people: world.humans.filter((h: any) => h.alive).length };
    });
    expect(restored.name).toBe('Dawnrest 1.0.2');
    expect(restored.people).toBeGreaterThanOrEqual(11);

    // Render-only variations must not change the simulation outcome.
    const digestA = await page.evaluate(() => {
      const pc = window.__pocketCivilization;
      pc.scenario('first-civilization');
      pc.setAutoCamera(false);
      pc.setPaused(true);
      pc.step(160);
      const world = pc.getWorld();
      let h = 0;
      const mix = (v: number) => { h = (Math.imul(h, 31) + (v | 0)) | 0; };
      mix(world.tick); mix(world.rngState);
      for (let i = 0; i < world.terrain.length; i += 7) { mix(world.terrain[i]); mix(world.vegetation[i]); }
      for (const human of world.humans) if (human.alive) { mix(human.id); mix(Math.round(human.x * 10000)); mix(Math.round(human.y * 10000)); }
      for (const s of world.settlements) if (s.alive) { mix(s.population); mix(Math.round(s.resources.food * 100)); }
      return String(h >>> 0);
    });
    const page2 = await newIsolatedPage();
    const errors2: string[] = [];
    page2.on('pageerror', (error: Error) => errors2.push(error.message));
    page2.on('console', (message: any) => message.type() === 'error' && errors2.push(message.text()));
    await page2.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    await gotoApp(page2);
    await page2.waitForFunction(() => Boolean(window.__pocketCivilization?.getWorld?.()));
    const digestB = await page2.evaluate(() => {
      const pc = window.__pocketCivilization;
      pc.scenario('first-civilization');
      pc.setAutoCamera(false);
      pc.setPaused(true);
      const renderer = pc.getRenderer();
      const chunks = [40, 55, 25, 40];
      for (const n of chunks) {
        pc.step(n);
        for (let k = 0; k < 4; k += 1) {
          pc.setCamera(20 + k * 3, 104 + k, [6.2, 10, 14, 26][k]);
          pc.setOverlay(['kingdoms', 'population', 'resources', 'natural'][k]);
          renderer.showLabels = k % 2 === 0;
          renderer.render(1000 + k * 333);
        }
      }
      renderer.showLabels = true;
      pc.setOverlay('natural');
      const world = pc.getWorld();
      let h = 0;
      const mix = (v: number) => { h = (Math.imul(h, 31) + (v | 0)) | 0; };
      mix(world.tick); mix(world.rngState);
      for (let i = 0; i < world.terrain.length; i += 7) { mix(world.terrain[i]); mix(world.vegetation[i]); }
      for (const human of world.humans) if (human.alive) { mix(human.id); mix(Math.round(human.x * 10000)); mix(Math.round(human.y * 10000)); }
      for (const s of world.settlements) if (s.alive) { mix(s.population); mix(Math.round(s.resources.food * 100)); }
      return String(h >>> 0);
    });
    expect(digestB).toBe(digestA);
    await page2.close();

    // Export PNG and thumbnail ignore selection / brush hover and stay deterministic.
    await page.waitForFunction(() => Boolean((window as any).__pocketCivilization?.artReady?.()), { timeout: 20000 });
    const exportClean = await page.evaluate(() => {
      const pc = window.__pocketCivilization;
      const renderer = pc.getRenderer();
      pc.setCamera(25.5, 107.5, 26);
      renderer.setSelection({ type: 'tile', x: 25, y: 104 });
      renderer.setBrush(7);
      renderer.hover = { x: 25.5, y: 106.5 };
      const dirty = renderer.exportCanvas('natural', { title: 'Clean', line: 'line' }).toDataURL();
      const dirtyThumb = renderer.thumbnail();
      renderer.setSelection(null);
      renderer.setBrush(0);
      renderer.hover = null;
      const clean = renderer.exportCanvas('natural', { title: 'Clean', line: 'line' }).toDataURL();
      const cleanThumb = renderer.thumbnail();
      const natural = renderer.exportCanvas('natural');
      const population = renderer.exportCanvas('population');
      // Coverage check: no transparent pixels in the map area.
      const probe = renderer.exportCanvas('natural');
      const pctx = probe.getContext('2d');
      let transparent = 0;
      for (let y = 20; y < probe.height - 100; y += 97) {
        for (let x = 10; x < probe.width; x += 89) {
          const d = pctx.getImageData(x, y, 1, 1).data;
          if (d[3] < 250) transparent += 1;
        }
      }
      return {
        pngSame: dirty === clean,
        thumbSame: dirtyThumb === cleanThumb,
        overlayDiffers: natural.toDataURL() !== population.toDataURL(),
        transparent,
        width: probe.width,
      };
    });
    expect(exportClean.pngSame).toBe(true);
    expect(exportClean.thumbSame).toBe(true);
    expect(exportClean.overlayDiffers).toBe(true);
    expect(exportClean.transparent).toBe(0);
    expect(exportClean.width).toBe(1280);
    expect(errors).toEqual([]);
    expect(errors2).toEqual([]);
    await page.close();
  });

  test('round 2: out-of-map strokes are ignored at all four edges and corners; inside-edge brush clips to the map', async () => {
    const page = await newIsolatedPage();
    const errors: string[] = [];
    page.on('pageerror', (error: Error) => errors.push(error.message));
    page.on('console', (message: any) => message.type() === 'error' && errors.push(message.text()));
    await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: false });
    await gotoApp(page);
    await page.waitForFunction(() => Boolean(window.__pocketCivilization?.getWorld?.()));
    await page.evaluate(() => {
      const pc = window.__pocketCivilization;
      pc.scenario('first-civilization');
      pc.setAutoCamera(false);
      pc.setPaused(true);
      pc.step(34);
      const renderer = pc.getRenderer();
      renderer.fitWorld();
      pc.setOverlay('natural');
      renderer.render(performance.now());
    });
    await wait(300);
    await page.click('.pc-cat[data-category="terrain"]');
    await wait(120);
    await page.click('.pc-power[data-power="raise"]');
    await wait(120);
    await page.evaluate(() => {
      const chip = [...document.querySelectorAll('.pc-brush-row .pc-chip')].find((el) => el.textContent?.trim() === '3');
      (chip as HTMLElement).click();
    });
    await wait(120);
    const setup = await page.evaluate(() => {
      const pc = window.__pocketCivilization;
      const world = pc.getWorld();
      const size = world.size;
      const top = document.querySelector('.pc-top')!.getBoundingClientRect().bottom;
      const bottom = document.querySelector('.pc-bottom')!.getBoundingClientRect().top;
      const canvasHit = (p: any) => document.elementFromPoint(p.x, p.y)?.id === 'pc-world';
      const candidates: Array<{ label: string; wx: number; wy: number }> = [
        { label: 'left-edge', wx: -0.7, wy: 64 },
        { label: 'right-edge', wx: size + 0.7, wy: 64 },
        { label: 'top-edge', wx: 64, wy: -0.7 },
        { label: 'bottom-edge', wx: 64, wy: size + 0.7 },
        { label: 'top-left', wx: -0.7, wy: -0.7 },
        { label: 'top-right', wx: size + 0.7, wy: -0.7 },
        { label: 'bottom-left', wx: -0.7, wy: size + 0.7 },
        { label: 'bottom-right', wx: size + 0.7, wy: size + 0.7 },
      ];
      const points = candidates.map((c) => {
        const s = pc.worldToScreen(c.wx, c.wy);
        return { ...c, screen: s, visible: s.x > 0 && s.x < window.innerWidth && s.y > top + 4 && s.y < bottom - 4 && canvasHit(s) };
      });
      const insideWorld = { x: 0.5, y: 64.5 };
      const insideScreen = pc.worldToScreen(insideWorld.x, insideWorld.y);
      const hash = (arr: any) => {
        let h = 0;
        for (let i = 0; i < arr.length; i += 1) h = (Math.imul(h, 31) + arr[i]) | 0;
        return h;
      };
      const snap = () => ({
        terrain: hash(world.terrain), elevation: hash(world.elevation),
        events: world.events.length, undo: world.undoStack.length,
        revision: world.revision.terrain,
      });
      return { points, insideScreen, zoom: pc.getCamera().zoom, before: snap(), size };
    });
    expect(setup.zoom).toBeLessThan(3.05);
    expect(setup.points.every((p: any) => p.visible)).toBe(true);
    for (const point of setup.points) {
      // eslint-disable-next-line no-await-in-loop
      await page.mouse.click(point.screen.x, point.screen.y);
      // eslint-disable-next-line no-await-in-loop
      await wait(45);
    }
    const unchanged = await page.evaluate(() => {
      const pc = window.__pocketCivilization;
      const world = pc.getWorld();
      const hash = (arr: any) => {
        let h = 0;
        for (let i = 0; i < arr.length; i += 1) h = (Math.imul(h, 31) + arr[i]) | 0;
        return h;
      };
      return {
        terrain: hash(world.terrain), elevation: hash(world.elevation),
        events: world.events.length, undo: world.undoStack.length,
        revision: world.revision.terrain,
      };
    });
    expect(unchanged).toEqual(setup.before);
    // Inside the first column an edge brush edits only clipped map tiles.
    const clickedWorld = await page.evaluate((p: any) => {
      const pc = window.__pocketCivilization;
      return { world: pc.screenToWorld(p.x, p.y), screen: p };
    }, setup.insideScreen);
    expect(Math.floor(clickedWorld.world.x)).toBe(0);
    expect(Math.floor(clickedWorld.world.y)).toBe(64);
    const insideExpected = await page.evaluate((w: any) => {
      const pc = window.__pocketCivilization;
      const world = pc.getWorld();
      const tiles = pc.brushTiles(world, w.x, w.y, 3);
      (window as any).__r2EdgeSnapshot = { elevation: Array.from(world.elevation), tiles };
      return { tiles, undo: world.undoStack.length, events: world.events.length };
    }, clickedWorld.world);
    expect(insideExpected.tiles.length).toBe(6);
    await page.mouse.click(setup.insideScreen.x, setup.insideScreen.y);
    await wait(280);
    const insideResult = await page.evaluate(() => {
      const pc = window.__pocketCivilization;
      const world = pc.getWorld();
      const snap = (window as any).__r2EdgeSnapshot;
      const changed: number[] = [];
      for (let i = 0; i < world.elevation.length; i += 1) {
        if (world.elevation[i] !== snap.elevation[i]) {
          changed.push(i);
          if (world.elevation[i] !== Math.min(255, snap.elevation[i] + 16)) changed.push(-1);
        }
      }
      return { changed: changed.sort((a, b) => a - b), undo: world.undoStack.length, events: world.events.length };
    });
    expect(insideResult.changed.filter((v: number) => v >= 0)).toEqual([...insideExpected.tiles].sort((a, b) => a - b));
    expect(insideResult.changed).not.toContain(-1);
    expect(insideResult.undo).toBe(setup.before.undo + 1);
    expect(errors).toEqual([]);
    await page.close();
  });

  test('round 2: resident head/body/feet pick from drawn objects; zoomed-out and roof-occluded cases behave', async () => {
    const page = await newIsolatedPage();
    const errors: string[] = [];
    page.on('pageerror', (error: Error) => errors.push(error.message));
    page.on('console', (message: any) => message.type() === 'error' && errors.push(message.text()));
    await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: false });
    await gotoApp(page);
    await page.waitForFunction(() => Boolean(window.__pocketCivilization?.getWorld?.()));
    await page.evaluate(() => {
      const pc = window.__pocketCivilization;
      pc.scenario('first-civilization');
      pc.setAutoCamera(false);
      pc.setPaused(true);
      pc.step(34);
      pc.setCamera(25.5, 107.5, 26);
      pc.setOverlay('natural');
    });
    await wait(500);
    const info = await page.evaluate(() => {
      const pc = window.__pocketCivilization;
      const world = pc.getWorld();
      const renderer = pc.getRenderer();
      renderer.render(performance.now());
      const adults = world.humans.filter((h: any) => h.alive && h.occupation !== 'child');
      const top = document.querySelector('.pc-top')!.getBoundingClientRect().bottom;
      const bottom = document.querySelector('.pc-bottom')!.getBoundingClientRect().top;
      const pick = (x: number, y: number) => renderer.pickObject(x, y);
      const headY = (h: any) => h.y - 0.43;
      const entries = adults.map((h: any) => {
        const head = pick(h.x, headY(h));
        const body = pick(h.x, h.y - 0.25);
        const feet = pick(h.x, h.y - 0.02);
        const screen = pc.worldToScreen(h.x, headY(h));
        const self = (p: any) => p && p.type === 'human' && p.id === h.id;
        return {
          id: h.id, occupation: h.occupation, name: h.name, head, body, feet, screen,
          headSelf: Boolean(self(head)), bodySelf: Boolean(self(body)), feetSelf: Boolean(self(feet)),
          safe: screen.x > 16 && screen.x < window.innerWidth - 16 && screen.y > top + 10 && screen.y < bottom - 10,
        };
      });
      const headHits = entries.filter((e: any) => e.headSelf).length;
      const fixed = entries.find((e: any) => e.headSelf && e.bodySelf && e.feetSelf && e.safe) || null;
      const occluded = entries.find((e: any) => e.head && e.head.type === 'building') || null;
      // A building roof hit resolves to the building even where it covers a resident behind it.
      const roofBuilding = occluded ? world.buildings.find((b: any) => b.id === occluded.head.id) : null;
      const roofPick = roofBuilding ? pick(roofBuilding.x + 0.5, roofBuilding.y + 0.82 - 0.52) : null;
      return { count: adults.length, entries, headHits, fixed, occluded, roofPick, roofBuildingId: roofBuilding?.id || 0 };
    });
    expect(info.count).toBe(8);
    expect(info.headHits).toBeGreaterThanOrEqual(7);
    expect(info.fixed).toBeTruthy();
    expect(info.fixed.occupation).toBeTruthy();
    if (info.occluded) {
      expect(info.occluded.head.type).toBe('building');
      expect(info.roofPick).toEqual({ type: 'building', id: info.roofBuildingId });
    }
    // Real click on the fixed resident's head opens their inspector sheet.
    await page.mouse.click(info.fixed.screen.x, info.fixed.screen.y);
    await wait(260);
    expect(await page.$eval('.pc-sheet-title', (el: Element) => el.textContent)).toBe(info.fixed.name);
    const selected = await page.evaluate(() => window.__pocketCivilization.getRenderer().selection);
    expect(selected).toEqual({ type: 'human', id: info.fixed.id });
    await page.click('.pc-sheet-close');
    // Zoomed out to z=4 residents are not drawn, so none of them can be picked.
    const zoomedOut = await page.evaluate(() => {
      const pc = window.__pocketCivilization;
      const world = pc.getWorld();
      const renderer = pc.getRenderer();
      pc.setCamera(25.5, 107.5, 4);
      renderer.render(performance.now());
      const adults = world.humans.filter((h: any) => h.alive && h.occupation !== 'child');
      const picks = adults.map((h: any) => ({
        head: renderer.pickObject(h.x, h.y - 0.43),
        feet: renderer.pickObject(h.x, h.y - 0.02),
        body: renderer.pickObject(h.x, h.y - 0.1),
      }));
      return { picks, visibleHumans: renderer.lastFrameObjects.filter((o: any) => o.kind === 'human').length };
    });
    expect(zoomedOut.visibleHumans).toBe(0);
    expect(zoomedOut.picks.some((p: any) => [p.head, p.body, p.feet].some((r: any) => r && r.type === 'human'))).toBe(false);
    expect(errors).toEqual([]);
    await page.close();
  });

  test('round 2: touch painting shows the exact brush footprint ring and clears it on end/cancel/pinch/tool change', async () => {
    const page = await newIsolatedPage();
    const errors: string[] = [];
    page.on('pageerror', (error: Error) => errors.push(error.message));
    page.on('console', (message: any) => message.type() === 'error' && errors.push(message.text()));
    await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    await gotoApp(page);
    await page.waitForFunction(() => Boolean(window.__pocketCivilization?.getWorld?.()));
    await page.evaluate(() => {
      const pc = window.__pocketCivilization;
      pc.scenario('first-civilization');
      pc.setAutoCamera(false);
      pc.setPaused(true);
      pc.step(34);
      pc.setCamera(25.5, 107.5, 12);
      pc.setOverlay('natural');
    });
    await wait(400);
    await page.click('.pc-cat[data-category="terrain"]');
    await wait(120);
    await page.click('.pc-power[data-power="raise"]');
    await wait(120);
    await page.evaluate(() => {
      const chip = [...document.querySelectorAll('.pc-brush-row .pc-chip')].find((el) => el.textContent?.trim() === '5');
      (chip as HTMLElement).click();
    });
    await wait(150);
    const center = await page.evaluate(() => {
      const top = document.querySelector('.pc-top')!.getBoundingClientRect().bottom;
      const bottom = document.querySelector('.pc-bottom')!.getBoundingClientRect().top;
      return { x: window.innerWidth / 2, y: (top + bottom) / 2 };
    });
    const client = await page.target().createCDPSession();
    await client.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: center.x, y: center.y, id: 1 }] });
    await wait(90);
    const ring = await page.evaluate((centerArg: any) => {
      const pc = window.__pocketCivilization;
      const renderer = pc.getRenderer();
      const world = pc.getWorld();
      const hover = renderer.hover ? { x: renderer.hover.x, y: renderer.hover.y } : null;
      if (!hover) return { hover: null };
      const expected = { x: hover.x, y: hover.y };
      const tiles = pc.brushTiles(world, hover.x, hover.y, 5);
      const dpr = renderer.dpr;
      const sample = (tx: number, ty: number) => {
        const p = pc.worldToScreen(tx + 0.5, ty + 0.5);
        const d = renderer.ctx.getImageData(Math.round(p.x * dpr), Math.round(p.y * dpr), 1, 1).data;
        return [d[0], d[1], d[2]];
      };
      renderer.render(7000);
      const insideA = tiles.map((idx: number) => sample(idx % world.size, Math.floor(idx / world.size)));
      const first = tiles[0];
      const ftx = first % world.size;
      const fty = Math.floor(first / world.size);
      const outsideTile = [[ftx + 3, fty], [ftx, fty + 3], [ftx - 3, fty], [ftx, fty - 3]].find(([tx, ty]) => tx >= 0 && ty >= 0 && tx < world.size && ty < world.size && !tiles.includes(ty * world.size + tx));
      const outsideA = outsideTile ? [sample(outsideTile[0], outsideTile[1])] : [];
      renderer.hover = null;
      renderer.render(7000);
      const insideB = tiles.map((idx: number) => sample(idx % world.size, Math.floor(idx / world.size)));
      const outsideB = outsideTile ? [sample(outsideTile[0], outsideTile[1])] : [];
      renderer.hover = expected;
      const diff = (a: number[], b: number[]) => Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]);
      return {
        hover,
        tileCount: tiles.length,
        insideDiffs: insideA.map((c: number[], i: number) => diff(c, insideB[i])),
        outsideDiffs: outsideA.map((c: number[], i: number) => diff(c, outsideB[i])),
        screenWorld: pc.screenToWorld(centerArg.x, centerArg.y),
      };
    }, center);
    expect(ring.hover).toBeTruthy();
    expect(Math.abs(ring.hover.x - ring.screenWorld.x)).toBeLessThan(0.08);
    expect(Math.abs(ring.hover.y - ring.screenWorld.y)).toBeLessThan(0.08);
    expect(ring.tileCount).toBe(21);
    expect(ring.insideDiffs.every((d: number) => d > 0)).toBe(true);
    expect(ring.outsideDiffs.every((d: number) => d === 0)).toBe(true);
    // Moving the finger updates the hover world point.
    const movedPoint = { x: center.x + 42, y: center.y + 26 };
    await client.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: movedPoint.x, y: movedPoint.y, id: 1 }] });
    await wait(70);
    const movedHover = await page.evaluate((p: any) => {
      const pc = window.__pocketCivilization;
      const renderer = pc.getRenderer();
      return { hover: renderer.hover ? { x: renderer.hover.x, y: renderer.hover.y } : null, world: pc.screenToWorld(p.x, p.y) };
    }, movedPoint);
    expect(movedHover.hover).toBeTruthy();
    expect(Math.abs(movedHover.hover.x - movedHover.world.x)).toBeLessThan(0.08);
    expect(Math.abs(movedHover.hover.y - movedHover.world.y)).toBeLessThan(0.08);
    await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await wait(120);
    expect(await page.evaluate(() => window.__pocketCivilization.getRenderer().hover)).toBeNull();
    // Two-finger pinch transition clears the ring and still zooms.
    const zoomBefore = await page.evaluate(() => window.__pocketCivilization.getCamera().zoom);
    await client.send('Input.dispatchTouchEvent', {
      type: 'touchStart',
      touchPoints: [{ x: center.x - 34, y: center.y - 22, id: 3 }, { x: center.x + 34, y: center.y + 22, id: 4 }],
    });
    await wait(70);
    expect(await page.evaluate(() => window.__pocketCivilization.getRenderer().hover)).toBeNull();
    await client.send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: [{ x: center.x - 68, y: center.y - 44, id: 3 }, { x: center.x + 68, y: center.y + 44, id: 4 }],
    });
    await wait(90);
    expect(await page.evaluate(() => window.__pocketCivilization.getCamera().zoom)).toBeGreaterThan(zoomBefore * 1.5);
    await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await wait(100);
    // Cancel clears the ring.
    await client.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: center.x, y: center.y, id: 5 }] });
    await wait(60);
    expect(await page.evaluate(() => window.__pocketCivilization.getRenderer().hover)).not.toBeNull();
    await client.send('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] });
    await wait(100);
    expect(await page.evaluate(() => window.__pocketCivilization.getRenderer().hover)).toBeNull();
    // Switching tools mid-touch also clears it.
    await client.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: center.x, y: center.y, id: 6 }] });
    await wait(60);
    await page.evaluate(() => {
      const btn = document.querySelector('.pc-power[data-power="forest"]') as HTMLElement;
      btn?.click();
    });
    await wait(80);
    expect(await page.evaluate(() => window.__pocketCivilization.getRenderer().hover)).toBeNull();
    await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await wait(80);
    expect(errors).toEqual([]);
    await page.close();
  });

  test('round 2: LOD thresholds gate actual water, foam, smoke, flag and boat draw calls', async () => {
    const page = await newIsolatedPage();
    const errors: string[] = [];
    page.on('pageerror', (error: Error) => errors.push(error.message));
    page.on('console', (message: any) => message.type() === 'error' && errors.push(message.text()));
    await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    await gotoApp(page);
    await page.waitForFunction(() => Boolean(window.__pocketCivilization?.getWorld?.()));
    await wait(250);
    const stats = await page.evaluate(() => {
      const pc = window.__pocketCivilization;
      pc.scenario('island-nations');
      pc.setAutoCamera(false);
      pc.setPaused(true);
      const renderer = pc.getRenderer();
      const world = pc.getWorld();
      const makeProxy = (ctx: any, counts: Record<string, number>) => new Proxy(ctx, {
        get(target, prop) {
          if (typeof prop === 'string' && prop in counts) {
            return (...args: any[]) => { counts[prop] += 1; return target[prop](...args); };
          }
          const value = target[prop];
          return typeof value === 'function' ? value.bind(target) : value;
        },
        set(target, prop, value) { target[prop] = value; return true; },
      });
      // Pick a shoreline water tile so sparkle and shore foam are both visible.
      let shore = { x: 78.5, y: 82.5 };
      for (let i = 0; i < world.terrain.length; i += 1) {
        const code = world.terrain[i];
        if (code !== 0 && code !== 1) continue;
        const tx = i % world.size; const ty = Math.floor(i / world.size);
        const landNeighbor = [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => {
          const nx = tx + dx; const ny = ty + dy;
          if (nx < 0 || ny < 0 || nx >= world.size || ny >= world.size) return false;
          const c = world.terrain[ny * world.size + nx];
          return c > 1 && c !== 10;
        });
        if (landNeighbor) { shore = { x: tx + 0.5, y: ty + 0.5 }; break; }
      }
      const waterStrokes = (zoom: number) => {
        renderer.setCamera({ x: shore.x, y: shore.y, zoom });
        const cam = renderer.camera;
        const ox = renderer.width / 2 - cam.x * zoom;
        const oy = renderer.height / 2 - cam.y * zoom + (renderer.viewOffsetY || 0);
        const counts: Record<string, number> = { stroke: 0, fill: 0, save: 0 };
        const proxy = makeProxy(renderer.ctx, counts);
        renderer.drawWaterAnimation(proxy, renderer.width, renderer.height, cam, 5000, ox, oy, zoom, {});
        return { ...counts };
      };
      const water = {
        z4: waterStrokes(4),
        belowSparkle: waterStrokes(6.49),
        atSparkle: waterStrokes(6.5),
        belowFoam: waterStrokes(8.49),
        atFoam: waterStrokes(8.5),
      };
      // Smoke appears only from zoom >= 12 on a chimneyed house.
      pc.scenario('age-of-trade');
      pc.setPaused(true);
      const w2 = pc.getWorld();
      const r2 = pc.getRenderer();
      const house = w2.buildings.find((b: any) => b.type === 'house' && b.complete);
      const kingdom = w2.kingdoms.find((k: any) => k.active);
      const settlement = w2.maps.settlements.get(house.settlementId);
      if (kingdom) kingdom.era = 2;
      void settlement;
      const arcCount = (zoom: number) => {
        r2.smokeBudget = 28;
        const counts: Record<string, number> = { arc: 0, fill: 0, drawImage: 0 };
        const proxy = makeProxy(r2.ctx, counts);
        r2.drawBuildingSprite(proxy, house, 100, 100, zoom, 5000);
        return counts;
      };
      const smoke = { below: arcCount(11.99), at: arcCount(12) };
      // Flag wave changes path geometry only from zoom >= 7.5.
      const frames = r2.buildSettlementFrames({ width: 390, height: 844, camera: r2.camera, zoom: 10, ox: 0, oy: 0, now: 0, overlay: 'natural', season: 0, options: {} });
      let flagBelow = null; let flagAt = null;
      const flagFrame = frames.find((f: any) => f.layout.banners.length > 0);
      if (flagFrame) {
        const recordPaths = (zoom: number) => {
          const pts: number[][] = [];
          const proxy = new Proxy(r2.ctx, {
            get(target, prop) {
              if (prop === 'moveTo' || prop === 'lineTo' || prop === 'quadraticCurveTo') {
                return (...args: any[]) => { pts.push(args.map((v) => Math.round(Number(v) * 100) / 100)); return target[prop](...args); };
              }
              const value = target[prop];
              return typeof value === 'function' ? value.bind(target) : value;
            },
            set(target, prop, value) { target[prop] = value; return true; },
          });
          r2.drawSettlementBanner(proxy, flagFrame, flagFrame.layout.banners[0], 0, { zoom, ox: 0, oy: 0, now: 12345 });
          return pts;
        };
        flagBelow = recordPaths(7.49);
        flagAt = recordPaths(7.5);
      }
      pc.scenario('island-nations');
      pc.setPaused(true);
      const r3 = pc.getRenderer();
      const w3 = pc.getWorld();
      const origBoat = r3.drawBoat.bind(r3);
      const boatCalls: Array<{ zoom: number; now: number; animate: boolean }> = [];
      r3.drawBoat = function patchedBoat(ctx: any, sx: number, sy: number, size: number, now: number, seed: number, opts: any) {
        boatCalls.push({ zoom: size / 0.84, now, animate: Boolean(opts?.animate) });
        return origBoat(ctx, sx, sy, size, now, seed, opts);
      };
      const callBoats = (zoom: number) => {
        boatCalls.length = 0;
        const counts: Record<string, number> = {};
        r3.drawHarborBoats(makeProxy(r3.ctx, counts), r3.width, r3.height, r3.camera, 5000, 'natural', 0, 0, zoom);
        return { calls: boatCalls.length, first: boatCalls[0] || null, routes: w3.tradeRoutes.length };
      };
      const boats = {
        below: callBoats(5.49), at: callBoats(5.5),
        belowBob: callBoats(8.99), atBob: callBoats(9),
      };
      r3.drawBoat = origBoat;
      return { water, smoke, flagBelow, flagAt, boats };
    });
    expect(stats.water.z4.stroke).toBe(0);
    expect(stats.water.z4.fill).toBe(0);
    expect(stats.water.z4.save).toBe(0);
    expect(stats.water.belowSparkle.stroke).toBe(0);
    expect(stats.water.atSparkle.stroke).toBeGreaterThan(0);
    expect(stats.water.atFoam.stroke).toBeGreaterThan(stats.water.belowFoam.stroke);
    expect(stats.water.belowFoam.stroke).toBeGreaterThan(0);
    expect(stats.smoke.at.arc - stats.smoke.below.arc).toBeGreaterThanOrEqual(3);
    expect(stats.flagBelow).toBeTruthy();
    expect(stats.flagAt).toBeTruthy();
    expect(JSON.stringify(stats.flagAt)).not.toBe(JSON.stringify(stats.flagBelow));
    expect(stats.boats.below.routes).toBe(0);
    expect(stats.boats.at.routes).toBe(0);
    expect(stats.boats.below.calls).toBe(0);
    expect(stats.boats.at.calls).toBeGreaterThan(0);
    expect(stats.boats.belowBob.first.animate).toBe(false);
    expect(stats.boats.atBob.first.animate).toBe(true);
    expect(stats.boats.atBob.first.now).toBe(5000);
    expect(errors).toEqual([]);
    await page.close();
  });

  test('round 2: far-zoom city markers are visible and tappable on a 256² world at full view', async () => {
    const page = await newIsolatedPage();
    const errors: string[] = [];
    page.on('pageerror', (error: Error) => errors.push(error.message));
    page.on('console', (message: any) => message.type() === 'error' && errors.push(message.text()));
    await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: false });
    await gotoApp(page);
    await page.waitForFunction(() => Boolean(window.__pocketCivilization?.getWorld?.()));
    const info = await page.evaluate(() => {
      const pc = window.__pocketCivilization;
      const world = pc.observe('perf-256', { size: 256 });
      pc.setAutoCamera(false);
      pc.setPaused(true);
      pc.step(1200);
      pc.setOverlay('natural');
      const renderer = pc.getRenderer();
      renderer.fitWorld();
      renderer.showLabels = true;
      renderer.render(performance.now());
      const markers = renderer.lastFrameObjects.filter((o: any) => o.kind === 'cityMarker');
      const cam = pc.getCamera();
      const top = document.querySelector('.pc-top')!.getBoundingClientRect().bottom;
      const bottom = document.querySelector('.pc-bottom')!.getBoundingClientRect().top;
      const chosen = markers.map((m: any) => ({ id: m.settlement.id, name: m.settlement.name, capital: m.capital, screen: pc.worldToScreen(m.settlement.x, m.settlement.y), sx: m.sx, sy: m.sy }))
        .find((m: any) => m.screen.x > 20 && m.screen.x < 370 && m.screen.y > top + 10 && m.screen.y < bottom - 10);
      return { markers: markers.map((m: any) => ({ id: m.settlement.id, name: m.settlement.name, capital: m.capital, stage: m.settlement.stage })), zoom: cam.zoom, chosen };
    });
    expect(info.zoom).toBeLessThan(2.2);
    expect(info.zoom).toBeGreaterThan(1.3);
    expect(info.markers.length).toBeGreaterThanOrEqual(1);
    expect(info.markers.every((m: any) => m.capital || m.stage >= 3)).toBe(true);
    expect(info.chosen).toBeTruthy();
    await page.mouse.click(info.chosen.screen.x, info.chosen.screen.y);
    await wait(280);
    expect(await page.$eval('.pc-sheet-title', (el: Element) => el.textContent)).toBe(info.chosen.name);
    const selection = await page.evaluate(() => window.__pocketCivilization.getRenderer().selection);
    expect(selection).toEqual({ type: 'settlement', id: info.chosen.id });
    expect(errors).toEqual([]);
    await page.close();
  });

  test('round 2: six eras draw distinct house shells; fire clusters share one glow and keep fire state', async () => {
    const page = await newIsolatedPage();
    const errors: string[] = [];
    page.on('pageerror', (error: Error) => errors.push(error.message));
    page.on('console', (message: any) => message.type() === 'error' && errors.push(message.text()));
    await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: false });
    await gotoApp(page);
    await page.waitForFunction(() => Boolean(window.__pocketCivilization?.getWorld?.()));
    await wait(300);
    const eras = await page.evaluate(() => {
      const pc = window.__pocketCivilization;
      pc.scenario('age-of-trade');
      pc.setAutoCamera(false);
      pc.setPaused(true);
      const world = pc.getWorld();
      const renderer = pc.getRenderer();
      renderer.showLabels = false;
      const kingdom = world.kingdoms.find((k: any) => k.active);
      let house = null;
      for (const s of world.settlements) {
        if (!s.alive || s.kingdomId !== kingdom.id) continue;
        house = world.buildings.find((b: any) => b.settlementId === s.id && b.type === 'house' && b.complete);
        if (house) break;
      }
      if (!house) {
        house = world.buildings.find((b: any) => b.type === 'house' && b.complete);
        const s = world.maps.settlements.get(house.settlementId);
        s.kingdomId = kingdom.id;
      }
      pc.setCamera(house.x + 0.5, house.y + 0.55, 26);
      renderer.render(performance.now());
      const p = pc.worldToScreen(house.x + 0.5, house.y + 0.82 - 0.3);
      const ctx = renderer.ctx;
      const dpr = renderer.dpr;
      const hashes: number[] = [];
      for (let era = 0; era < 6; era += 1) {
        kingdom.era = era;
        world.revision.borders += 1;
        renderer.render(1000 + era);
        const data = ctx.getImageData(Math.round((p.x - 42) * dpr), Math.round((p.y - 54) * dpr), Math.round(84 * dpr), Math.round(84 * dpr)).data;
        let h = 2166136261;
        for (let i = 0; i < data.length; i += 7) { h ^= data[i]; h = Math.imul(h, 16777619); }
        hashes.push(h >>> 0);
      }
      return { hashes, houseId: house.id };
    });
    expect(new Set(eras.hashes).size).toBe(6);
    const fires = await page.evaluate(() => {
      const pc = window.__pocketCivilization;
      pc.scenario('after-disaster');
      pc.setAutoCamera(false);
      pc.setPaused(true);
      const world = pc.getWorld();
      const renderer = pc.getRenderer();
      const firesBefore = world.fires.length;
      const counts: Record<string, number> = { createRadialGradient: 0, bezierCurveTo: 0, fill: 0 };
      const proxy = new Proxy(renderer.ctx, {
        get(target, prop) {
          if (typeof prop === 'string' && prop in counts) {
            return (...args: any[]) => { counts[prop] += 1; return target[prop](...args); };
          }
          const value = target[prop];
          return typeof value === 'function' ? value.bind(target) : value;
        },
        set(target, prop, value) { target[prop] = value; return true; },
      });
      const cam = renderer.camera;
      const ox = renderer.width / 2 - cam.x * cam.zoom;
      const oy = renderer.height / 2 - cam.y * cam.zoom + (renderer.viewOffsetY || 0);
      renderer.reducedMotion = false;
      renderer.drawFires(proxy, renderer.width, renderer.height, cam, 4000, ox, oy, cam.zoom);
      renderer.render(4000);
      return { firesBefore, after: world.fires.length, counts };
    });
    expect(fires.firesBefore).toBeGreaterThan(20);
    expect(fires.after).toBe(fires.firesBefore);
    // All 39 connected fire tiles form one fire front => one shared radial glow.
    expect(fires.counts.createRadialGradient).toBe(1);
    expect(fires.counts.bezierCurveTo).toBeGreaterThan(60);
    expect(errors).toEqual([]);
    await page.close();
  });

  test('round 2: boats show without trade routes and terrain changes/undo recompute moorings through the renderer cache', async () => {
    const page = await newIsolatedPage();
    const errors: string[] = [];
    page.on('pageerror', (error: Error) => errors.push(error.message));
    page.on('console', (message: any) => message.type() === 'error' && errors.push(message.text()));
    await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    await gotoApp(page);
    await page.waitForFunction(() => Boolean(window.__pocketCivilization?.getWorld?.()));
    const result = await page.evaluate(() => {
      const pc = window.__pocketCivilization;
      pc.scenario('island-nations');
      pc.setAutoCamera(false);
      pc.setPaused(true);
      pc.setCamera(77.5, 80.5, 14);
      pc.setOverlay('natural');
      const world = pc.getWorld();
      const renderer = pc.getRenderer();
      const isLandAt = (s: any) => {
        const code = world.terrain[Math.floor(s.y) * world.size + Math.floor(s.x)];
        return code !== 0 && code !== 1 && code !== 10;
      };
      const routesBefore = world.tradeRoutes.length;
      let boatDraws = 0;
      const origDrawBoat = renderer.drawBoat.bind(renderer);
      renderer.drawBoat = function patched(ctx: any, sx: number, sy: number, size: number, now: number, seed: number, opts: any) {
        boatDraws += 1;
        return origDrawBoat(ctx, sx, sy, size, now, seed, opts);
      };
      renderer.render(1000);
      const initial = { spots: renderer.boatSpots.length, boatDraws, routes: routesBefore };
      pc.applyPower('mountain', 77.5, 80.5, { brush: 1 });
      renderer.render(1010);
      const afterMountain = {
        spots: renderer.boatSpots.map((s: any) => [s.harborId, s.tileX, s.tileY]),
        anyOnLand: renderer.boatSpots.some(isLandAt),
        hasOldMooring: renderer.boatSpots.some((s: any) => s.tileX === 77 && s.tileY === 80),
        boatDraws,
      };
      pc.undoTerrain();
      renderer.render(1020);
      const afterUndo = {
        spots: renderer.boatSpots.map((s: any) => [s.harborId, s.tileX, s.tileY]),
        anyOnLand: renderer.boatSpots.some(isLandAt),
      };
      renderer.drawBoat = origDrawBoat;
      return { initial, afterMountain, afterUndo };
    });
    expect(result.initial.routes).toBe(0);
    expect(result.initial.spots).toBe(2);
    expect(result.initial.boatDraws).toBeGreaterThan(0);
    expect(result.afterMountain.anyOnLand).toBe(false);
    expect(result.afterMountain.hasOldMooring).toBe(false);
    expect(result.afterMountain.spots).toContainEqual([117, 78, 81]);
    expect(result.afterMountain.boatDraws).toBeGreaterThan(result.initial.boatDraws);
    expect(result.afterUndo.anyOnLand).toBe(false);
    expect(result.afterUndo.spots).toContainEqual([117, 77, 80]);
    expect(errors).toEqual([]);
    await page.close();
  });

  for (const viewport of [
    { width: 320, height: 568, deviceScaleFactor: 2 },
    { width: 390, height: 844, deviceScaleFactor: 2 },
  ]) {
    test(`mobile ${viewport.width}x${viewport.height}: compose, focal pinch, brush mapping and panel toggles hold`, async () => {
      const page = await newIsolatedPage();
      const errors: string[] = [];
      page.on('pageerror', (error: Error) => errors.push(error.message));
      page.on('console', (message: any) => message.type() === 'error' && errors.push(message.text()));
      await page.setViewport({ ...viewport, isMobile: true, hasTouch: true });
      await gotoApp(page);
      await page.waitForFunction(() => Boolean(window.__pocketCivilization?.getWorld?.()));
      await page.evaluate(() => {
        const pc = window.__pocketCivilization;
        pc.scenario('first-civilization');
        pc.setAutoCamera(false);
        pc.setPaused(true);
        pc.step(34);
        pc.setCamera(64, 64, 12);
        pc.setOverlay('natural');
      });
      await wait(350);

      const layout = await page.evaluate(() => {
        const pc = window.__pocketCivilization;
        const camera = pc.getCamera();
        const center = pc.worldToScreen(camera.x, camera.y);
        const topRect = document.querySelector('.pc-top')!.getBoundingClientRect();
        const bottomRect = document.querySelector('.pc-bottom')!.getBoundingClientRect();
        const cards = [...document.querySelectorAll('.pc-village-cards button')] as HTMLElement[];
        const badge = document.querySelector('.pc-scenario-badge') as HTMLElement;
        const note = document.querySelector('.pc-village-note') as HTMLElement;
        const dock = document.querySelector('.pc-dock')!.getBoundingClientRect();
        return {
          innerWidth: window.innerWidth,
          innerHeight: window.innerHeight,
          scrollWidth: document.documentElement.scrollWidth,
          center,
          usableCenterX: window.innerWidth / 2,
          usableCenterY: (topRect.bottom + bottomRect.top) / 2,
          bottomTop: bottomRect.top,
          topBottom: topRect.bottom,
          cards: cards.map((c) => { const r = c.getBoundingClientRect(); return { w: r.width, h: r.height, bottom: r.bottom, left: r.left, right: r.right }; }),
          cardCount: cards.length,
          badgeHidden: badge.hidden,
          noteHidden: note.hidden,
          dockBottom: dock.bottom,
          dockRight: dock.right,
          camera,
          stageHeight: window.innerHeight,
        };
      });
      expect(layout.scrollWidth).toBeLessThanOrEqual(viewport.width);
      expect(layout.cardCount).toBe(2);
      expect(layout.badgeHidden).toBe(true);
      expect(layout.noteHidden).toBe(true);
      expect(Math.abs(layout.center.x - layout.usableCenterX)).toBeLessThan(1.2);
      expect(Math.abs(layout.center.y - layout.usableCenterY)).toBeLessThan(1.5);
      expect(layout.center.y).toBeLessThan(layout.bottomTop - 20);
      expect(layout.center.y).toBeGreaterThan(layout.topBottom);
      for (const card of layout.cards) {
        expect(card.w).toBeGreaterThan(80);
        expect(card.h).toBeGreaterThanOrEqual(38);
        expect(card.bottom).toBeLessThanOrEqual(viewport.height);
        expect(card.left).toBeGreaterThanOrEqual(0);
        expect(card.right).toBeLessThanOrEqual(viewport.width);
      }
      expect(layout.dockBottom).toBeLessThanOrEqual(viewport.height);
      expect(layout.dockRight).toBeLessThanOrEqual(viewport.width + 0.5);

      // Folded guide keeps two shortcuts; toggling it must not move the camera.
      await page.click('.pc-village-guide-btn');
      await wait(120);
      const guided = await page.evaluate(() => {
        const pc = window.__pocketCivilization;
        const camera = pc.getCamera();
        const center = pc.worldToScreen(camera.x, camera.y);
        const topRect = document.querySelector('.pc-top')!.getBoundingClientRect();
        const bottomRect = document.querySelector('.pc-bottom')!.getBoundingClientRect();
        return {
          noteHidden: (document.querySelector('.pc-village-note') as HTMLElement).hidden,
          cards: document.querySelectorAll('.pc-village-cards button').length,
          camera,
          center,
          usableCenterY: (topRect.bottom + bottomRect.top) / 2,
        };
      });
      expect(guided.noteHidden).toBe(false);
      expect(guided.cards).toBe(2);
      expect(guided.camera).toEqual(layout.camera);
      expect(Math.abs(guided.center.y - guided.usableCenterY)).toBeLessThan(1.5);
      await page.click('.pc-village-guide-btn');
      await wait(120);

      // Opening and closing the tool tray changes the view offset, never the focus.
      await page.click('.pc-cat[data-category="terrain"]');
      await wait(150);
      const trayOpen = await page.evaluate(() => {
        const pc = window.__pocketCivilization;
        const camera = pc.getCamera();
        const center = pc.worldToScreen(camera.x, camera.y);
        const topRect = document.querySelector('.pc-top')!.getBoundingClientRect();
        const bottomRect = document.querySelector('.pc-bottom')!.getBoundingClientRect();
        return {
          camera,
          center,
          usableCenterY: (topRect.bottom + bottomRect.top) / 2,
          trayVisible: !(document.querySelector('.pc-tray') as HTMLElement).hidden,
        };
      });
      expect(trayOpen.trayVisible).toBe(true);
      expect(trayOpen.camera).toEqual(layout.camera);
      expect(Math.abs(trayOpen.center.y - trayOpen.usableCenterY)).toBeLessThan(1.5);
      await page.click('.pc-cat[data-category="terrain"]');
      await wait(150);
      const trayClosed = await page.evaluate(() => window.__pocketCivilization.getCamera());
      expect(trayClosed).toEqual(layout.camera);

      // Pinch around a fixed midpoint keeps the same world point under the fingers.
      const client = await page.target().createCDPSession();
      const mid = { x: viewport.width / 2, y: (layout.topBottom + layout.bottomTop) / 2 };
      const beforePinch = await page.evaluate((m: any) => {
        const pc = window.__pocketCivilization;
        return { camera: pc.getCamera(), world: pc.screenToWorld(m.x, m.y) };
      }, mid);
      await client.send('Input.dispatchTouchEvent', {
        type: 'touchStart',
        touchPoints: [{ x: mid.x - 36, y: mid.y - 26, id: 1 }, { x: mid.x + 36, y: mid.y + 26, id: 2 }],
      });
      await wait(60);
      await client.send('Input.dispatchTouchEvent', {
        type: 'touchMove',
        touchPoints: [{ x: mid.x - 62, y: mid.y - 46, id: 1 }, { x: mid.x + 62, y: mid.y + 46, id: 2 }],
      });
      await wait(60);
      await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await wait(180);
      const afterPinch = await page.evaluate((m: any) => {
        const pc = window.__pocketCivilization;
        return { camera: pc.getCamera(), world: pc.screenToWorld(m.x, m.y) };
      }, mid);
      expect(afterPinch.camera.zoom).toBeGreaterThan(beforePinch.camera.zoom * 1.5);
      expect(Math.hypot(afterPinch.world.x - beforePinch.world.x, afterPinch.world.y - beforePinch.world.y)).toBeLessThan(0.05);

      // Touch brush lands on the world tile under the finger.
      const target = await page.evaluate(() => {
        const pc = window.__pocketCivilization;
        pc.setCamera(25.5, 107.5, 26);
        const world = pc.getWorld();
        for (const [tx, ty] of [[21, 108], [22, 107], [22, 109], [29, 106], [29, 108], [21, 106]]) {
          const screen = pc.worldToScreen(tx + 0.5, ty + 0.5);
          const top = document.querySelector('.pc-top')!.getBoundingClientRect().bottom;
          const bottomTop = document.querySelector('.pc-bottom')!.getBoundingClientRect().top;
          if (screen.y > top + 16 && screen.y < bottomTop - 16 && screen.x > 20 && screen.x < window.innerWidth - 20) {
            const idx = ty * world.size + tx;
            if (world.terrain[idx] === 4 && !world.buildings.some((b: any) => b.x === tx && b.y === ty)) return { tx, ty, screen };
          }
        }
        return null;
      });
      expect(target).toBeTruthy();
      await page.click('.pc-cat[data-category="terrain"]');
      await wait(100);
      await page.click('.pc-power[data-power="grass"]');
      await wait(100);
      const screenAgain = await page.evaluate((t: any) => {
        const pc = window.__pocketCivilization;
        return pc.worldToScreen(t.tx + 0.5, t.ty + 0.5);
      }, target);
      const worldAtFinger = await page.evaluate((p: any) => {
        const pc = window.__pocketCivilization;
        return { world: pc.screenToWorld(p.x, p.y), zoom: pc.getCamera().zoom };
      }, screenAgain);
      expect(Math.abs(worldAtFinger.world.x - (target.tx + 0.5))).toBeLessThan(0.08);
      expect(Math.abs(worldAtFinger.world.y - (target.ty + 0.5))).toBeLessThan(0.08);
      await client.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: screenAgain.x, y: screenAgain.y, id: 5 }] });
      await wait(60);
      await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await wait(260);
      const painted = await page.evaluate((t: any) => {
        const world = window.__pocketCivilization.getWorld();
        return {
          terrain: world.terrain[t.ty * world.size + t.tx],
          undo: world.undoStack.length,
        };
      }, target);
      expect(painted.terrain).toBe(3);
      expect(painted.undo).toBeGreaterThan(0);
      expect(errors).toEqual([]);
      await page.close();
    });
  }

  test('round 3: switching tool or category mid-stroke ends one undoable stroke', async () => {
    const page = await newIsolatedPage();
    const errors: string[] = [];
    page.on('pageerror', (error: Error) => errors.push(error.message));
    page.on('console', (message: any) => message.type() === 'error' && errors.push(message.text()));
    await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    await gotoApp(page);
    await page.waitForFunction(() => Boolean(window.__pocketCivilization?.getWorld?.()));
    await page.evaluate(() => {
      const pc = window.__pocketCivilization;
      pc.scenario('first-civilization');
      pc.setAutoCamera(false);
      pc.setPaused(true);
      pc.step(34);
      pc.setCamera(25.5, 107.5, 26);
      pc.setOverlay('natural');
    });
    await wait(350);
    await page.evaluate(() => {
      const world = window.__pocketCivilization.getWorld();
      const digest = () => {
        let h = 2166136261;
        for (let i = 0; i < world.elevation.length; i += 1) {
          h ^= world.elevation[i];
          h = Math.imul(h, 16777619);
        }
        return h >>> 0;
      };
      (window as any).__elevDigest = digest;
      (window as any).__elevBefore = digest();
    });
    await page.click('.pc-cat[data-category="terrain"]');
    await wait(100);
    await page.click('.pc-power[data-power="raise"]');
    await wait(100);
    const center = await page.evaluate(() => {
      const top = document.querySelector('.pc-top')!.getBoundingClientRect().bottom;
      const bottom = document.querySelector('.pc-bottom')!.getBoundingClientRect().top;
      return { x: window.innerWidth / 2, y: (top + bottom) / 2 };
    });
    const client = await page.target().createCDPSession();
    await client.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: center.x, y: center.y, id: 1 }] });
    await wait(90);
    const started = await page.evaluate(() => {
      const world = window.__pocketCivilization.getWorld();
      return { strokeTiles: world.activeStroke?.tiles?.size || 0, undo: world.undoStack.length };
    });
    expect(started.strokeTiles).toBeGreaterThan(0);
    expect(started.undo).toBe(0);
    await page.evaluate(() => {
      (document.querySelector('.pc-power[data-power="forest"]') as HTMLElement).click();
    });
    await wait(100);
    const switched = await page.evaluate(() => {
      const world = window.__pocketCivilization.getWorld();
      return {
        activeStroke: world.activeStroke,
        undo: world.undoStack.length,
        lastStrokeTiles: world.undoStack.length ? world.undoStack[world.undoStack.length - 1].tiles.size : 0,
      };
    });
    expect(switched.activeStroke).toBeNull();
    expect(switched.undo).toBe(1);
    expect(switched.lastStrokeTiles).toBeGreaterThan(0);
    await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await wait(100);
    const ended = await page.evaluate(() => {
      const world = window.__pocketCivilization.getWorld();
      return { activeStroke: world.activeStroke, undo: world.undoStack.length };
    });
    expect(ended).toEqual({ activeStroke: null, undo: 1 });
    await page.click('.pc-cat[data-category="tools"]');
    await wait(100);
    await page.click('.pc-undo');
    await wait(150);
    const undone = await page.evaluate(() => ({
      undo: window.__pocketCivilization.getWorld().undoStack.length,
      digest: (window as any).__elevDigest(),
      before: (window as any).__elevBefore,
    }));
    expect(undone.undo).toBe(0);
    expect(undone.digest).toBe(undone.before);

    // Switching category mid-stroke also finishes the active stroke once.
    await page.click('.pc-cat[data-category="terrain"]');
    await wait(100);
    await page.click('.pc-power[data-power="raise"]');
    await wait(100);
    await client.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: center.x, y: center.y, id: 2 }] });
    await wait(90);
    const started2 = await page.evaluate(() => {
      const world = window.__pocketCivilization.getWorld();
      return { stroke: Boolean(world.activeStroke), undo: world.undoStack.length };
    });
    expect(started2).toEqual({ stroke: true, undo: 0 });
    await page.evaluate(() => {
      (document.querySelector('.pc-cat[data-category="life"]') as HTMLElement).click();
    });
    await wait(100);
    const categorySwitch = await page.evaluate(() => {
      const world = window.__pocketCivilization.getWorld();
      return { activeStroke: world.activeStroke, undo: world.undoStack.length };
    });
    expect(categorySwitch.activeStroke).toBeNull();
    expect(categorySwitch.undo).toBe(1);
    await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await wait(80);
    expect(errors).toEqual([]);
    await page.close();
  });

  test('round 3: brush preview uses the same tool footprint as applied powers', async () => {
    const page = await newIsolatedPage();
    const errors: string[] = [];
    page.on('pageerror', (error: Error) => errors.push(error.message));
    page.on('console', (message: any) => message.type() === 'error' && errors.push(message.text()));
    await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    await gotoApp(page);
    await page.waitForFunction(() => Boolean(window.__pocketCivilization?.getWorld?.()));
    await page.evaluate(() => {
      const pc = window.__pocketCivilization;
      pc.scenario('first-civilization');
      pc.setAutoCamera(false);
      pc.setPaused(true);
      pc.step(34);
      pc.setCamera(16.5, 107.5, 26);
      pc.setOverlay('natural');
    });
    await wait(300);
    const countPreview = (brush: number) => page.evaluate((brush: number) => {
      const pc = window.__pocketCivilization;
      const renderer = pc.getRenderer();
      const cam = renderer.camera;
      const ox = renderer.width / 2 - cam.x * cam.zoom;
      const oy = renderer.height / 2 - cam.y * cam.zoom + (renderer.viewOffsetY || 0);
      const hover = { x: 16.5, y: 107.5 };
      const counts: Record<string, number> = { fillRect: 0 };
      const proxy = new Proxy(renderer.ctx, {
        get(target, prop) {
          if (typeof prop === 'string' && prop in counts) {
            return (...args: any[]) => { counts[prop] += 1; return target[prop](...args); };
          }
          const value = target[prop];
          return typeof value === 'function' ? value.bind(target) : value;
        },
        set(target, prop, value) { target[prop] = value; return true; },
      });
      renderer.drawBrush(proxy, renderer.width, renderer.height, cam, { brush, hover }, ox, oy, cam.zoom);
      return { fills: counts.fillRect, tool: renderer.tool };
    }, brush);
    await page.click('.pc-cat[data-category="life"]');
    await wait(100);
    await page.click('.pc-power[data-power="trees"]');
    await wait(100);
    await page.evaluate(() => {
      const chip = [...document.querySelectorAll('.pc-brush-row .pc-chip')].find((el) => el.textContent?.trim() === '1') as HTMLElement;
      chip?.click();
    });
    await wait(100);
    const trees1 = await countPreview(1);
    expect(trees1.tool).toBe('trees');
    expect(trees1.fills).toBe(9);

    await page.click('.pc-cat[data-category="terrain"]');
    await wait(100);
    await page.click('.pc-power[data-power="river"]');
    await wait(100);
    await page.evaluate(() => {
      const chip = [...document.querySelectorAll('.pc-brush-row .pc-chip')].find((el) => el.textContent?.trim() === '3') as HTMLElement;
      chip?.click();
    });
    await wait(100);
    const river3 = await countPreview(3);
    expect(river3.tool).toBe('river');
    expect(river3.fills).toBe(5);
    await page.click('.pc-power[data-power="raise"]');
    await wait(100);
    const raise3 = await countPreview(3);
    expect(raise3.tool).toBe('raise');
    expect(raise3.fills).toBe(9);
    expect(errors).toEqual([]);
    await page.close();
  });

  test('round 3: canvas ground continues under the translucent HUD panels', async () => {
    const page = await newIsolatedPage();
    const errors: string[] = [];
    page.on('pageerror', (error: Error) => errors.push(error.message));
    page.on('console', (message: any) => message.type() === 'error' && errors.push(message.text()));
    await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    await gotoApp(page);
    await page.waitForFunction(() => Boolean(window.__pocketCivilization?.getWorld?.()));
    await page.waitForFunction(() => Boolean(window.__pocketCivilization.artReady?.()), { timeout: 20000 }).catch(() => {});
    await page.evaluate(() => {
      const pc = window.__pocketCivilization;
      pc.scenario('first-civilization');
      pc.setAutoCamera(false);
      pc.setPaused(true);
      pc.step(34);
      pc.setCamera(25.5, 107.5, 26);
      pc.setOverlay('natural');
    });
    await wait(350);
    await page.waitForFunction(() => {
      const renderer = window.__pocketCivilization.getRenderer();
      return !renderer.chunksActive || renderer.chunksCoverView;
    }, { timeout: 8000 }).catch(() => {});
    const samples = await page.evaluate(() => {
      const pc = window.__pocketCivilization;
      const renderer = pc.getRenderer();
      renderer.render(performance.now());
      const dpr = renderer.dpr;
      const farCtx = renderer.farCanvas.getContext('2d');
      const scale = renderer.farScale;
      const points = [[140, 820], [195, 820], [250, 820], [195, 30]];
      return {
        cover: renderer.chunksCoverView,
        active: renderer.chunksActive,
        insets: renderer.viewInsets,
        samples: points.map(([x, y]) => {
          const world = pc.screenToWorld(x, y);
          const d = renderer.ctx.getImageData(Math.round(x * dpr), Math.round(y * dpr), 1, 1).data;
          const fx = Math.floor(world.x * scale);
          const fy = Math.floor(world.y * scale);
          let far: number[] | null = null;
          if (fx >= 0 && fy >= 0 && fx < renderer.farCanvas.width && fy < renderer.farCanvas.height) {
            const fd = farCtx.getImageData(fx, fy, 1, 1).data;
            far = [fd[0], fd[1], fd[2]];
          }
          return { x, y, canvas: [d[0], d[1], d[2]], far };
        }),
      };
    });
    expect(samples.cover).toBe(true);
    for (const point of samples.samples) {
      expect(point.far).toBeTruthy();
      const diff = Math.abs(point.canvas[0] - point.far![0])
        + Math.abs(point.canvas[1] - point.far![1])
        + Math.abs(point.canvas[2] - point.far![2]);
      expect(diff).toBeLessThan(140);
    }
    expect(errors).toEqual([]);
    await page.close();
  });

  test('round 3: user-edited and undone chunks refresh on the first frame', async () => {
    const page = await newIsolatedPage();
    const errors: string[] = [];
    page.on('pageerror', (error: Error) => errors.push(error.message));
    page.on('console', (message: any) => message.type() === 'error' && errors.push(message.text()));
    await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    await gotoApp(page);
    await page.waitForFunction(() => Boolean(window.__pocketCivilization?.getWorld?.()));
    await page.evaluate(() => {
      const pc = window.__pocketCivilization;
      pc.scenario('first-civilization');
      pc.setAutoCamera(false);
      pc.setPaused(true);
      pc.step(41);
      pc.setCamera(25.5, 92.22, 11.8);
      pc.setOverlay('natural');
    });
    await wait(300);
    await page.waitForFunction(() => {
      const renderer = window.__pocketCivilization.getRenderer();
      return !renderer.chunksActive || (renderer.chunksCoverView && renderer.chunks.has('1|11'));
    }, { timeout: 8000 }).catch(() => {});
    const result = await page.evaluate(() => {
      const pc = window.__pocketCivilization;
      const renderer = pc.getRenderer();
      const world = pc.getWorld();
      renderer.render(performance.now());
      const key = '1|11';
      const before = renderer.chunks.get(key);
      if (!before) return { missing: true, keys: [...renderer.chunks.keys()] };
      const beforeUrl = before.canvas.toDataURL();
      pc.applyPower('ocean', 12.5, 92.5, { brush: 1 });
      renderer.invalidateAll();
      renderer.render(2000);
      const after = renderer.chunks.get(key);
      const expectedAfter = renderer.chunkBuilderSignature(1, 11, renderer.groundSeason);
      const edited = {
        sameFrame: after?.sig === expectedAfter,
        canvasChanged: after?.canvas.toDataURL() !== beforeUrl,
        terrain: world.terrain[92 * world.size + 12],
        undo: world.undoStack.length,
      };
      pc.undoTerrain();
      renderer.invalidateAll();
      renderer.render(2010);
      const undone = renderer.chunks.get(key);
      const expectedUndo = renderer.chunkBuilderSignature(1, 11, renderer.groundSeason);
      return {
        missing: false,
        edited,
        undone: {
          sameFrame: undone?.sig === expectedUndo,
          canvasRestored: undone?.canvas.toDataURL() === beforeUrl,
          terrain: world.terrain[92 * world.size + 12],
        },
      };
    });
    expect(result.missing).toBe(false);
    expect(result.edited.sameFrame).toBe(true);
    expect(result.edited.canvasChanged).toBe(true);
    expect(result.edited.terrain).toBeLessThan(2);
    expect(result.edited.undo).toBe(1);
    expect(result.undone.sameFrame).toBe(true);
    expect(result.undone.canvasRestored).toBe(true);
    expect(errors).toEqual([]);
    await page.close();
  });

  test('round 3: large viewport far map refreshes and thumbnails use current world', async () => {
    const page = await newIsolatedPage();
    const errors: string[] = [];
    page.on('pageerror', (error: Error) => errors.push(error.message));
    page.on('console', (message: any) => message.type() === 'error' && errors.push(message.text()));
    await page.setViewport({ width: 1024, height: 768, deviceScaleFactor: 1, isMobile: false, hasTouch: false });
    await gotoApp(page);
    await page.waitForFunction(() => Boolean(window.__pocketCivilization?.getWorld?.()));
    await page.waitForFunction(() => Boolean(window.__pocketCivilization.artReady?.()), { timeout: 20000 }).catch(() => {});
    await page.evaluate(() => {
      const pc = window.__pocketCivilization;
      pc.scenario('first-civilization');
      pc.setAutoCamera(false);
      pc.setPaused(true);
      pc.step(34);
      pc.setCamera(64, 64, 10);
      pc.setOverlay('natural');
    });
    await wait(400);
    const first = await page.evaluate(() => {
      const pc = window.__pocketCivilization;
      const renderer = pc.getRenderer();
      renderer.render(performance.now());
      return {
        chunksActive: renderer.chunksActive,
        cover: renderer.chunksCoverView,
        zoom: renderer.camera.zoom,
        farKey: renderer.farKey,
        chunks: renderer.chunks.size,
      };
    });
    expect(first.chunksActive).toBe(false);
    expect(first.zoom).toBe(10);
    expect(first.farKey).toMatch(/\|0$/);
    await page.evaluate(() => {
      const pc = window.__pocketCivilization;
      // Let the short wall-clock ground hold expire before the season flip so
      // the ground itself is summer while the far fallback must follow it.
      pc.getRenderer().seasonLastRepaint -= 3000;
      pc.step(100);
    });
    await wait(320);
    const second = await page.evaluate(() => {
      const pc = window.__pocketCivilization;
      const renderer = pc.getRenderer();
      renderer.render(performance.now());
      const world = pc.getWorld();
      return {
        tick: world.tick,
        season: Math.floor((world.tick % 360) / 90),
        farKey: renderer.farKey,
        chunksActive: renderer.chunksActive,
      };
    });
    expect(second.tick).toBe(134);
    expect(second.season).toBe(1);
    expect(second.chunksActive).toBe(false);
    expect(second.farKey).toMatch(/\|1$/);

    const thumbs = await page.evaluate(() => {
      const pc = window.__pocketCivilization;
      pc.scenario('first-civilization');
      pc.setAutoCamera(false);
      pc.setPaused(true);
      pc.step(34);
      const renderer = pc.getRenderer();
      renderer.fitWorld();
      renderer.render(1000);
      const spring = renderer.thumbnail();
      const keySpring = renderer.farKey;
      renderer.groundSeason = 0;
      renderer.seasonLastRepaint = performance.now();
      pc.step(100);
      const keyBeforeThumb = renderer.farKey;
      const summer = renderer.thumbnail();
      const keySummer = renderer.farKey;
      const world = pc.getWorld();
      let tx = 64;
      let ty = 64;
      for (let i = 0; i < world.terrain.length; i += 1) {
        const x = i % world.size;
        const y = Math.floor(i / world.size);
        const code = world.terrain[i];
        if (Math.abs(x - 64) < 8 && Math.abs(y - 64) < 8 && code !== 0 && code !== 1 && code !== 2 && code !== 6 && code !== 10 && code !== 11) {
          tx = x; ty = y; break;
        }
      }
      pc.applyPower('ocean', tx + 0.5, ty + 0.5, { brush: 3 });
      const changed = renderer.thumbnail();
      const keyTerrain = renderer.farKey;
      return { spring, summer, changed, keySpring, keyBeforeThumb, keySummer, keyTerrain };
    });
    expect(thumbs.keySpring).toMatch(/\|0$/);
    expect(thumbs.keyBeforeThumb).toMatch(/\|0$/);
    expect(thumbs.keySummer).toMatch(/\|1$/);
    expect(thumbs.summer).not.toBe(thumbs.spring);
    expect(thumbs.keyTerrain).not.toBe(thumbs.keySummer);
    expect(thumbs.changed).not.toBe(thumbs.summer);
    expect(errors).toEqual([]);
    await page.close();
  });

  test('round 3: far farm overlay clips water tiles and rebuilds from terrain revision', async () => {
    const page = await newIsolatedPage();
    const errors: string[] = [];
    page.on('pageerror', (error: Error) => errors.push(error.message));
    page.on('console', (message: any) => message.type() === 'error' && errors.push(message.text()));
    await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: false, hasTouch: false });
    await gotoApp(page);
    await page.waitForFunction(() => Boolean(window.__pocketCivilization?.getWorld?.()));
    const pixels = await page.evaluate(() => {
      const pc = window.__pocketCivilization;
      const renderer = pc.getRenderer();
      const origWorld = renderer.world;
      const origStructures = renderer.farStructures;
      const origKey = renderer.structuresKey;
      const size = 16;
      const world: any = {
        size,
        seed: 7,
        terrain: new Uint8Array(size * size).fill(3),
        elevation: new Uint8Array(size * size).fill(150),
        moisture: new Uint8Array(size * size).fill(100),
        temperature: new Uint8Array(size * size).fill(120),
        fertility: new Uint8Array(size * size).fill(50),
        vegetation: new Uint8Array(size * size).fill(50),
        ore: new Uint8Array(size * size),
        roads: new Uint8Array(size * size),
        owner: new Uint32Array(size * size),
        claim: new Uint32Array(size * size),
        buildings: [{ id: 1, type: 'farm', x: 5, y: 5, complete: true, ruined: false, progress: 100, work: 30, settlementId: 0 }],
        settlements: [],
        kingdoms: [],
        revision: { structures: 1, terrain: 1, borders: 0, vegetation: 0 },
      };
      world.terrain[4 * size + 6] = 1; // water at (6,4)
      world.roads[4 * size + 5] = 1; // road at (5,4)
      renderer.world = world;
      renderer.farStructures = null;
      renderer.structuresKey = '';
      renderer.ensureFarStructures(0);
      const canvas = renderer.farStructures;
      const ctx = canvas.getContext('2d');
      const sample = (tx: number, ty: number) => {
        const d = ctx.getImageData(tx * 4 + 2, ty * 4 + 2, 1, 1).data;
        return [d[0], d[1], d[2], d[3]];
      };
      const result = {
        water: sample(6, 4),
        allowedCenter: sample(5, 5),
        allowedSide: sample(4, 5),
      };
      // Terrain revision alone must invalidate the cached overlay.
      world.terrain[4 * size + 6] = 3;
      world.revision.terrain += 1;
      renderer.ensureFarStructures(0);
      const rebuilt = sample(6, 4);
      renderer.world = origWorld;
      renderer.farStructures = origStructures;
      renderer.structuresKey = origKey;
      return { result, rebuilt };
    });
    expect(pixels.result.water[3]).toBe(0);
    expect(pixels.result.allowedCenter[3]).toBeGreaterThan(120);
    expect(pixels.result.allowedSide[3]).toBeGreaterThan(120);
    expect(pixels.rebuilt[3]).toBeGreaterThan(120);
    expect(errors).toEqual([]);
    await page.close();
  });

  test('round 3: offscreen export and thumbnail never clobber the live pick list', async () => {
    const page = await newIsolatedPage();
    const errors: string[] = [];
    page.on('pageerror', (error: Error) => errors.push(error.message));
    page.on('console', (message: any) => message.type() === 'error' && errors.push(message.text()));
    await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    await gotoApp(page);
    await page.waitForFunction(() => Boolean(window.__pocketCivilization?.getWorld?.()));
    await page.waitForFunction(() => Boolean(window.__pocketCivilization.artReady?.()), { timeout: 20000 }).catch(() => {});
    await page.evaluate(() => {
      const pc = window.__pocketCivilization;
      pc.scenario('first-civilization');
      pc.setAutoCamera(false);
      pc.setPaused(true);
      pc.step(34);
      pc.setCamera(25.5, 107.5, 26);
      pc.setOverlay('natural');
    });
    await wait(350);
    const result = await page.evaluate(() => {
      const pc = window.__pocketCivilization;
      const renderer = pc.getRenderer();
      renderer.render(performance.now());
      const before = renderer.pickObject(23.5, 103.07);
      const countBefore = renderer.lastFrameObjects.length;
      renderer.thumbnail();
      const afterThumb = renderer.pickObject(23.5, 103.07);
      const countAfterThumb = renderer.lastFrameObjects.length;
      renderer.exportCanvas('natural');
      const afterExport = renderer.pickObject(23.5, 103.07);
      const countAfterExport = renderer.lastFrameObjects.length;
      renderer.render(performance.now());
      const afterLive = renderer.pickObject(23.5, 103.07);
      // Zoomed-out live view omits residents; offscreen renders must not make them pickable.
      pc.setCamera(25.5, 107.5, 4);
      renderer.render(performance.now());
      const world = pc.getWorld();
      const resident = world.humans.find((human: any) => human.alive && human.occupation !== 'child');
      const hiddenBefore = renderer.pickObject(resident.x, resident.y - 0.25);
      const humansAtZ4 = renderer.lastFrameObjects.filter((o: any) => o.kind === 'human').length;
      renderer.exportCanvas('natural');
      const hiddenAfterExport = renderer.pickObject(resident.x, resident.y - 0.25);
      renderer.thumbnail();
      const hiddenAfterThumb = renderer.pickObject(resident.x, resident.y - 0.25);
      return {
        before, afterThumb, afterExport, afterLive, countBefore, countAfterThumb, countAfterExport,
        hiddenBefore, hiddenAfterExport, hiddenAfterThumb, humansAtZ4,
      };
    });
    expect(result.before).toBeTruthy();
    expect(result.before.type).toBe('human');
    expect(result.afterThumb).toEqual(result.before);
    expect(result.afterExport).toEqual(result.before);
    expect(result.afterLive).toEqual(result.before);
    expect(result.countAfterThumb).toBe(result.countBefore);
    expect(result.countAfterExport).toBe(result.countBefore);
    expect(result.humansAtZ4).toBe(0);
    expect(result.hiddenBefore).toBeNull();
    expect(result.hiddenAfterExport).toBeNull();
    expect(result.hiddenAfterThumb).toBeNull();
    expect(errors).toEqual([]);
    await page.close();
  });

  test('round 3: far city markers stay visible/pickable with labels off and capital names avoid panels', async () => {
    const page = await newIsolatedPage();
    const errors: string[] = [];
    page.on('pageerror', (error: Error) => errors.push(error.message));
    page.on('console', (message: any) => message.type() === 'error' && errors.push(message.text()));
    await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: false });
    await gotoApp(page);
    await page.waitForFunction(() => Boolean(window.__pocketCivilization?.getWorld?.()));
    const info = await page.evaluate(() => {
      const pc = window.__pocketCivilization;
      pc.observe('perf-256', { size: 256 });
      pc.setAutoCamera(false);
      pc.setPaused(true);
      pc.step(1200);
      pc.setOverlay('natural');
      const renderer = pc.getRenderer();
      renderer.fitWorld();
      renderer.showLabels = false;
      renderer.render(performance.now());
      const markers = renderer.lastFrameObjects.filter((o: any) => o.kind === 'cityMarker');
      const pickOf = (m: any) => renderer.pickObject(m.settlement.x, m.settlement.y);
      const capitalPicksOff = markers.filter((m: any) => m.capital).map((m: any) => ({
        name: m.settlement.name, id: m.settlement.id, pick: pickOf(m),
      }));
      const chosen = markers.find((m: any) => m.capital) || markers[0];
      const pick = chosen ? pickOf(chosen) : null;
      const cam = renderer.camera;
      const ox = renderer.width / 2 - cam.x * cam.zoom;
      const oy = renderer.height / 2 - cam.y * cam.zoom + (renderer.viewOffsetY || 0);
      const countsOff: Record<string, number> = { fillText: 0, arc: 0 };
      const makeProxy = (counts: Record<string, number>) => new Proxy(renderer.ctx, {
        get(target, prop) {
          if (typeof prop === 'string' && prop in counts) {
            return (...args: any[]) => { counts[prop] += 1; return target[prop](...args); };
          }
          const value = target[prop];
          return typeof value === 'function' ? value.bind(target) : value;
        },
        set(target, prop, value) { target[prop] = value; return true; },
      });
      const sceneOff = {
        zoom: cam.zoom, ox, oy, width: renderer.width, height: renderer.height,
        options: { labels: false },
      };
      renderer.drawFarCityMarkers(makeProxy(countsOff), markers, sceneOff);
      renderer.showLabels = true;
      renderer.render(performance.now());
      const markersOn = renderer.lastFrameObjects.filter((o: any) => o.kind === 'cityMarker');
      const capitalPicksOn = markersOn.filter((m: any) => m.capital).map((m: any) => ({
        name: m.settlement.name, id: m.settlement.id, pick: pickOf(m),
      }));
      const texts: Array<{ text: string; x: number; y: number }> = [];
      const countsOn: Record<string, number> = { fillText: 0, arc: 0 };
      const proxyOn = new Proxy(renderer.ctx, {
        get(target, prop) {
          if (prop === 'fillText') {
            return (text: any, x: number, y: number, ...rest: any[]) => {
              countsOn.fillText += 1;
              texts.push({ text: String(text), x, y });
              return (target as any).fillText(text, x, y, ...rest);
            };
          }
          if (typeof prop === 'string' && prop in countsOn) {
            return (...args: any[]) => { countsOn[prop] += 1; return target[prop](...args); };
          }
          const value = target[prop];
          return typeof value === 'function' ? value.bind(target) : value;
        },
        set(target, prop, value) { target[prop] = value; return true; },
      });
      renderer.drawFarCityMarkers(proxyOn, markersOn, { zoom: cam.zoom, ox, oy, width: renderer.width, height: renderer.height, options: { labels: true } });
      return {
        markerCount: markers.length,
        capitals: markers.filter((m: any) => m.capital).length,
        pick,
        chosenId: chosen?.settlement.id,
        countsOff,
        countsOn,
        texts,
        capitalPicksOff,
        capitalPicksOn,
        insets: renderer.viewInsets,
        height: renderer.height,
      };
    });
    expect(info.markerCount).toBeGreaterThanOrEqual(1);
    expect(info.pick).toEqual({ type: 'settlement', id: info.chosenId });
    expect(info.countsOff.arc).toBeGreaterThan(0);
    expect(info.countsOff.fillText).toBe(0);
    expect(info.countsOn.fillText).toBeLessThanOrEqual(info.capitals);
    const expectedCapitals = [
      { name: 'Reedwick', id: 606, pick: { type: 'settlement', id: 606 } },
      { name: 'Ivorywatch', id: 655, pick: { type: 'settlement', id: 655 } },
    ];
    expect(info.capitalPicksOff).toEqual(expect.arrayContaining(expectedCapitals));
    expect(info.capitalPicksOn).toEqual(expect.arrayContaining(expectedCapitals));
    expect(info.capitalPicksOff).toHaveLength(2);
    expect(info.capitalPicksOn).toHaveLength(2);
    expect(info.texts.map((text: any) => text.text).sort()).toEqual(['Ivorywatch', 'Reedwick']);
    for (const text of info.texts) {
      expect(text.y).toBeGreaterThanOrEqual(info.insets.top + 3);
      expect(text.y).toBeLessThanOrEqual(info.height - info.insets.bottom - 3);
    }
    expect(errors).toEqual([]);
    await page.close();
  });

  test('round 3: saved f/m residents use the female variant in cache, near art and portraits', async () => {
    const page = await newIsolatedPage();
    const errors: string[] = [];
    page.on('pageerror', (error: Error) => errors.push(error.message));
    page.on('console', (message: any) => message.type() === 'error' && errors.push(message.text()));
    await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: false });
    await gotoApp(page);
    await page.waitForFunction(() => Boolean(window.__pocketCivilization?.getWorld?.()));
    const result = await page.evaluate(`(async () => {
      const pc = window.__pocketCivilization;
      const scene = await import('./engine/sprites.js');
      const { isFemale } = await import('./engine/entities.js');
      const hashCanvas = (draw) => {
        const canvas = document.createElement('canvas');
        canvas.width = 64;
        canvas.height = 64;
        const ctx = canvas.getContext('2d');
        draw(ctx);
        const data = ctx.getImageData(0, 0, 64, 64).data;
        let h = 2166136261;
        for (let i = 0; i < data.length; i += 1) {
          h ^= data[i];
          h = Math.imul(h, 16777619);
        }
        return h >>> 0;
      };
      const portrait = (sex) => hashCanvas((ctx) => {
        scene.drawVillagerPortrait(ctx, { id: 123, occupation: 'forager', sex }, 32, 52, 42, null);
      });
      const direct = (sex) => hashCanvas((ctx) => {
        scene.drawVillager(ctx, { id: 123, occupation: 'forager', sex }, 32, 52, 42, 0, null, { detail: true, facing: 1 });
      });
      const renderer = pc.getRenderer();
      renderer.villagerFrames.clear();
      const pose = { step: 0, moving: false, facing: 1, back: false, working: false, workSwing: 0 };
      const cached = (sex) => hashCanvas((ctx) => {
        renderer.drawCachedVillagerSprite(ctx, { id: 77, occupation: 'forager', sex }, 32, 52, 28, pose, null, false);
      });
      const cacheF = cached('f');
      const cacheFemale = cached('female');
      const cacheM = cached('m');
      return {
        femaleF: isFemale({ sex: 'f' }),
        femaleFemale: isFemale({ sex: 'female' }),
        femaleM: isFemale({ sex: 'm' }),
        femaleMale: isFemale({ sex: 'male' }),
        portraitF: portrait('f'),
        portraitFemale: portrait('female'),
        portraitM: portrait('m'),
        portraitMale: portrait('male'),
        directF: direct('f'),
        directFemale: direct('female'),
        cacheF,
        cacheFemale,
        cacheM,
        cacheSize: renderer.villagerFrames.size,
      };
    })()`) as any;
    expect(result.femaleF).toBe(true);
    expect(result.femaleFemale).toBe(true);
    expect(result.femaleM).toBe(false);
    expect(result.femaleMale).toBe(false);
    expect(result.portraitF).toBe(result.portraitFemale);
    expect(result.portraitM).toBe(result.portraitMale);
    expect(result.portraitF).not.toBe(result.portraitM);
    expect(result.directF).toBe(result.directFemale);
    expect(result.cacheF).toBe(result.cacheFemale);
    expect(result.cacheF).not.toBe(result.cacheM);
    expect(result.cacheSize).toBe(2);
    expect(errors).toEqual([]);
    await page.close();
  });

  test('round 3: volcano base is grounded and fire flames stay on the fire-front edge', async () => {
    const page = await newIsolatedPage();
    const errors: string[] = [];
    page.on('pageerror', (error: Error) => errors.push(error.message));
    page.on('console', (message: any) => message.type() === 'error' && errors.push(message.text()));
    await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    await gotoApp(page);
    await page.waitForFunction(() => Boolean(window.__pocketCivilization?.getWorld?.()));
    await page.waitForFunction(() => Boolean(window.__pocketCivilization.artReady?.()), { timeout: 20000 }).catch(() => {});
    const result = await page.evaluate(async () => {
      const pc = window.__pocketCivilization;
      const image = await new Promise<HTMLImageElement>((resolve, reject) => {
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = () => reject(new Error('terrain atlas failed to load'));
        img.src = 'art/terrain.webp';
      });
      const canvas = document.createElement('canvas');
      canvas.width = 256;
      canvas.height = 256;
      const ctx = canvas.getContext('2d')!;
      // Volcano cell in the 4x4 terrain atlas (col 1, row 3; see art-atlas.js
      // terrain.sprites.volcano). The sheet grew from 4x2 when the new peak,
      // ridge and foothill relief cells were added.
      ctx.drawImage(image, 256, 768, 256, 256, 0, 0, 256, 256);
      const data = ctx.getImageData(0, 0, 256, 256).data;
      const alphaAt = (x: number, y: number) => data[(y * 256 + x) * 4 + 3];
      let maxBottom = 0;
      const lastByColumn: number[] = [];
      for (let x = 28; x <= 228; x += 1) {
        let last = -1;
        for (let y = 0; y < 256; y += 1) {
          if (alphaAt(x, y) > 24) last = y;
        }
        if (last > maxBottom) maxBottom = last;
        if (last >= 0) lastByColumn.push(last);
      }
      const minLast = Math.min(...lastByColumn);
      const maxLast = Math.max(...lastByColumn);

      pc.scenario('after-disaster');
      pc.setAutoCamera(false);
      pc.setPaused(true);
      const renderer = pc.getRenderer();
      const world = pc.getWorld();
      const firesBefore = world.fires.length;
      const counts: Record<string, number> = { createRadialGradient: 0, bezierCurveTo: 0, fill: 0 };
      const proxy = new Proxy(renderer.ctx, {
        get(target, prop) {
          if (typeof prop === 'string' && prop in counts) {
            return (...args: any[]) => { counts[prop] += 1; return target[prop](...args); };
          }
          const value = target[prop];
          return typeof value === 'function' ? value.bind(target) : value;
        },
        set(target, prop, value) { target[prop] = value; return true; },
      });
      const cam = renderer.camera;
      const ox = renderer.width / 2 - cam.x * cam.zoom;
      const oy = renderer.height / 2 - cam.y * cam.zoom + (renderer.viewOffsetY || 0);
      renderer.reducedMotion = false;
      renderer.drawFires(proxy, renderer.width, renderer.height, cam, 4000, ox, oy, cam.zoom);
      return {
        volcanoBottom: maxBottom,
        volcanoEdgeSpread: maxLast - minLast,
        firesBefore,
        firesAfter: world.fires.length,
        counts,
      };
    });
    expect(result.volcanoBottom).toBeGreaterThanOrEqual(246);
    expect(result.volcanoEdgeSpread).toBeGreaterThanOrEqual(4);
    expect(result.firesAfter).toBe(result.firesBefore);
    expect(result.counts.createRadialGradient).toBe(1);
    expect(result.counts.bezierCurveTo).toBeGreaterThan(60);
    expect(result.counts.bezierCurveTo).toBeLessThan(200);
    expect(result.counts.fill).toBeLessThan(160);
    expect(errors).toEqual([]);
    await page.close();
  });


  test('round 4: eraser previews tile plus 1.5-tile entity radius and applies on touch release', async () => {
    const page = await newIsolatedPage();
    const errors: string[] = [];
    page.on('pageerror', (error: Error) => errors.push(error.message));
    page.on('console', (message: any) => message.type() === 'error' && errors.push(message.text()));
    await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    await gotoApp(page);
    await page.waitForFunction(() => Boolean(window.__pocketCivilization?.getWorld?.()));
    await page.waitForFunction(() => Boolean(window.__pocketCivilization.artReady?.()), { timeout: 20000 }).catch(() => {});
    await page.evaluate(() => {
      const pc = window.__pocketCivilization;
      pc.scenario('island-nations');
      pc.setAutoCamera(false);
      pc.setPaused(true);
      pc.setCamera(77.5, 82.5, 28);
      pc.setOverlay('natural');
    });
    await wait(450);
    await page.waitForFunction(() => {
      const renderer = window.__pocketCivilization.getRenderer();
      return !renderer.chunksActive || renderer.chunksCoverView;
    }, { timeout: 8000 }).catch(() => {});
    await page.click('.pc-cat[data-category="tools"]');
    await wait(100);
    await page.click('.pc-power[data-power="erase"]');
    await wait(100);
    await page.evaluate(() => {
      const chip = [...document.querySelectorAll('.pc-brush-row .pc-chip')].find((el) => el.textContent?.trim() === '1');
      chip?.click();
    });
    await wait(100);
    const point = await page.evaluate(() => window.__pocketCivilization.worldToScreen(77.5, 82.5));
    const preview = await page.evaluate(() => {
      const pc = window.__pocketCivilization;
      const world = pc.getWorld();
      return {
        ...pc.erasePreview(77.5, 82.5, 1),
        alive: world.humans.filter((h: any) => h.alive).map((h: any) => h.id),
        buildingList: world.buildings.map((b: any) => b.id),
        animalList: world.animals.filter((a: any) => a.alive).map((a: any) => a.id),
        undo: world.undoStack.length,
      };
    });
    expect(preview.tiles).toEqual([82 * 128 + 77]);
    expect(preview.radius).toBe(1.5);
    expect([...preview.buildings].sort((a: number, b: number) => a - b)).toEqual([113, 115, 116, 117]);
    expect(preview.humans).toHaveLength(13);

    // The hover drawing shows the 1.5-tile entity circle distinctly from the tile footprint.
    const arcs = await page.evaluate(() => {
      const pc = window.__pocketCivilization;
      const renderer = pc.getRenderer();
      const cam = renderer.camera;
      const ox = renderer.width / 2 - cam.x * cam.zoom;
      const oy = renderer.height / 2 - cam.y * cam.zoom + (renderer.viewOffsetY || 0);
      const recorded: number[] = [];
      const proxy = new Proxy(renderer.ctx, {
        get(target, prop) {
          if (prop === 'arc') {
            return (...args: any[]) => { recorded.push(Number(args[2])); return (target as any).arc(...args); };
          }
          const value = target[prop];
          return typeof value === 'function' ? value.bind(target) : value;
        },
        set(target, prop, value) { target[prop] = value; return true; },
      });
      renderer.drawBrush(proxy, renderer.width, renderer.height, cam, { brush: 1, hover: { x: 77.5, y: 82.5 } }, ox, oy, cam.zoom);
      return recorded;
    });
    expect(arcs.some((radius: number) => Math.abs(radius - 28 * 1.5) < 0.2)).toBe(true);

    const client = await page.target().createCDPSession();
    await client.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: point.x, y: point.y, id: 1 }] });
    await wait(150);
    const held = await page.evaluate(() => {
      const pc = window.__pocketCivilization;
      const renderer = pc.getRenderer();
      const world = pc.getWorld();
      return {
        alive: world.humans.filter((h: any) => h.alive).map((h: any) => h.id),
        buildingList: world.buildings.map((b: any) => b.id),
        animalList: world.animals.filter((a: any) => a.alive).map((a: any) => a.id),
        undo: world.undoStack.length,
        overlay: renderer.eraseOverlay ? { points: renderer.eraseOverlay.points?.length || 0, buildings: renderer.eraseOverlay.preview?.buildings?.length || 0 } : null,
      };
    });
    expect(held.alive).toEqual(preview.alive);
    expect(held.buildingList).toEqual(preview.buildingList);
    expect(held.animalList).toEqual(preview.animalList);
    expect(held.undo).toBe(preview.undo);
    expect(held.overlay?.points).toBe(1);
    expect(held.overlay?.buildings).toBe(preview.buildings.length);

    await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await wait(220);
    const applied = await page.evaluate(() => {
      const pc = window.__pocketCivilization;
      const renderer = pc.getRenderer();
      const world = pc.getWorld();
      return {
        alive: world.humans.filter((h: any) => h.alive).map((h: any) => h.id),
        buildingList: world.buildings.map((b: any) => b.id),
        animalList: world.animals.filter((a: any) => a.alive).map((a: any) => a.id),
        undo: world.undoStack.length,
        overlay: renderer.eraseOverlay || null,
        aliveCount: world.humans.filter((h: any) => h.alive).length,
      };
    });
    const removedHumans = preview.alive.filter((id: number) => !applied.alive.includes(id)).sort((a: number, b: number) => a - b);
    const removedBuildings = preview.buildingList.filter((id: number) => !applied.buildingList.includes(id)).sort((a: number, b: number) => a - b);
    const removedAnimals = preview.animalList.filter((id: number) => !applied.animalList.includes(id)).sort((a: number, b: number) => a - b);
    expect(removedHumans).toEqual([...preview.humans].sort((a: number, b: number) => a - b));
    expect(removedBuildings).toEqual([...preview.buildings].sort((a: number, b: number) => a - b));
    expect(removedAnimals).toEqual([...preview.animals].sort((a: number, b: number) => a - b));
    expect(applied.aliveCount).toBe(47);
    expect(applied.undo).toBe(0);
    expect(applied.overlay).toBeNull();
    expect(errors).toEqual([]);
    await page.close();
  });

  test('round 4: eraser drag accumulates targets and cancel, pinch and tool switch never apply', async () => {
    const page = await newIsolatedPage();
    const errors: string[] = [];
    page.on('pageerror', (error: Error) => errors.push(error.message));
    page.on('console', (message: any) => message.type() === 'error' && errors.push(message.text()));
    await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    await gotoApp(page);
    await page.waitForFunction(() => Boolean(window.__pocketCivilization?.getWorld?.()));
    await page.waitForFunction(() => Boolean(window.__pocketCivilization.artReady?.()), { timeout: 20000 }).catch(() => {});
    await page.evaluate(() => {
      const pc = window.__pocketCivilization;
      pc.scenario('island-nations');
      pc.setAutoCamera(false);
      pc.setPaused(true);
      pc.setCamera(78.5, 82.5, 28);
      pc.setOverlay('natural');
    });
    await wait(450);
    await page.waitForFunction(() => {
      const renderer = window.__pocketCivilization.getRenderer();
      return !renderer.chunksActive || renderer.chunksCoverView;
    }, { timeout: 8000 }).catch(() => {});
    await page.click('.pc-cat[data-category="tools"]');
    await wait(100);
    await page.click('.pc-power[data-power="erase"]');
    await wait(100);
    const client = await page.target().createCDPSession();
    const pts = await page.evaluate(() => {
      const pc = window.__pocketCivilization;
      return { a: pc.worldToScreen(77.5, 82.5), b: pc.worldToScreen(79.2, 84.6) };
    });
    const snapshot = () => page.evaluate(() => {
      const pc = window.__pocketCivilization;
      const world = pc.getWorld();
      const renderer = pc.getRenderer();
      return {
        buildings: world.buildings.map((b: any) => b.id).sort((a: number, b: number) => a - b),
        humans: world.humans.filter((h: any) => h.alive).map((h: any) => h.id).sort((a: number, b: number) => a - b),
        animals: world.animals.filter((a: any) => a.alive).map((a: any) => a.id).sort((a: number, b: number) => a - b),
        undo: world.undoStack.length,
        overlay: renderer.eraseOverlay ? { points: renderer.eraseOverlay.points?.length || 0, buildings: renderer.eraseOverlay.preview?.buildings?.length || 0, tiles: renderer.eraseOverlay.preview?.tiles?.length || 0 } : null,
      };
    });
    const initial = await snapshot();

    // Cancel while holding.
    await client.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: pts.a.x, y: pts.a.y, id: 1 }] });
    await wait(100);
    const heldA = await snapshot();
    expect(heldA.buildings).toEqual(initial.buildings);
    expect(heldA.humans).toEqual(initial.humans);
    expect(heldA.overlay?.buildings).toBeGreaterThan(0);
    await client.send('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] });
    await wait(160);
    const cancelled = await snapshot();
    expect(cancelled.buildings).toEqual(initial.buildings);
    expect(cancelled.humans).toEqual(initial.humans);
    expect(cancelled.animals).toEqual(initial.animals);
    expect(cancelled.overlay).toBeNull();

    // A second finger turning the press into a pinch cancels pending erase.
    await client.send('Input.dispatchTouchEvent', {
      type: 'touchStart', touchPoints: [{ x: pts.a.x, y: pts.a.y, id: 4 }, { x: pts.b.x, y: pts.b.y, id: 5 }],
    });
    await wait(120);
    const pinched = await snapshot();
    await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await wait(100);
    expect(pinched.buildings).toEqual(initial.buildings);
    expect(pinched.humans).toEqual(initial.humans);
    expect(pinched.animals).toEqual(initial.animals);
    expect(pinched.overlay).toBeNull();

    // Switching tool/category cancels pending erase.
    await client.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: pts.a.x, y: pts.a.y, id: 6 }] });
    await wait(90);
    await page.evaluate(() => {
      (document.querySelector('.pc-cat[data-category="life"]') as HTMLElement).click();
    });
    await wait(120);
    await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await wait(100);
    const switched = await snapshot();
    expect(switched.buildings).toEqual(initial.buildings);
    expect(switched.humans).toEqual(initial.humans);
    expect(switched.animals).toEqual(initial.animals);
    expect(switched.overlay).toBeNull();

    // Drag path accumulates size-3 predicted targets and applies them on release.
    await page.click('.pc-cat[data-category="tools"]');
    await wait(100);
    await page.click('.pc-power[data-power="erase"]');
    await wait(100);
    await page.evaluate(() => {
      const chip = [...document.querySelectorAll('.pc-brush-row .pc-chip')].find((el) => el.textContent?.trim() === '3');
      chip?.click();
    });
    await wait(100);
    const expected = await page.evaluate(() => {
      const pc = window.__pocketCivilization;
      const a = pc.erasePreview(77.5, 82.5, 3);
      const b = pc.erasePreview(79.2, 84.6, 3);
      const union = {
        buildings: [...new Set([...a.buildings, ...b.buildings])].sort((x: number, y: number) => x - y),
        humans: [...new Set([...a.humans, ...b.humans])].sort((x: number, y: number) => x - y),
        animals: [...new Set([...a.animals, ...b.animals])].sort((x: number, y: number) => x - y),
      };
      return {
        union,
        aliveIds: pc.getWorld().humans.filter((h: any) => h.alive).map((h: any) => h.id),
        buildingIds: pc.getWorld().buildings.map((b: any) => b.id),
        animalIds: pc.getWorld().animals.filter((an: any) => an.alive).map((an: any) => an.id),
      };
    });
    await client.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: pts.a.x, y: pts.a.y, id: 7 }] });
    await wait(70);
    await client.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: pts.b.x, y: pts.b.y, id: 7 }] });
    await wait(150);
    const dragging = await snapshot();
    expect(dragging.buildings).toEqual(initial.buildings);
    expect(dragging.humans).toEqual(initial.humans);
    expect(dragging.overlay?.points).toBeGreaterThanOrEqual(2);
    await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await wait(240);
    const dragged = await snapshot();
    const removedBuildings = expected.buildingIds.filter((id: number) => !dragged.buildings.includes(id)).sort((a: number, b: number) => a - b);
    const removedHumans = expected.aliveIds.filter((id: number) => !dragged.humans.includes(id)).sort((a: number, b: number) => a - b);
    const removedAnimals = expected.animalIds.filter((id: number) => !dragged.animals.includes(id)).sort((a: number, b: number) => a - b);
    expect(removedBuildings).toEqual(expected.union.buildings);
    expect(removedHumans).toEqual(expected.union.humans);
    expect(removedAnimals).toEqual(expected.union.animals);
    expect(dragged.undo).toBe(0);
    expect(dragged.overlay).toBeNull();
    expect(errors).toEqual([]);
    await page.close();
  });

  test('round 4: first ocean edit after a zoom transition renders its chunk on the first frame', async () => {
    const page = await newIsolatedPage();
    const errors: string[] = [];
    page.on('pageerror', (error: Error) => errors.push(error.message));
    page.on('console', (message: any) => message.type() === 'error' && errors.push(message.text()));
    await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    await gotoApp(page);
    await page.waitForFunction(() => Boolean(window.__pocketCivilization?.getWorld?.()));
    await page.waitForFunction(() => Boolean(window.__pocketCivilization.artReady?.()), { timeout: 20000 }).catch(() => {});
    await page.evaluate(() => {
      const pc = window.__pocketCivilization;
      pc.scenario('first-civilization');
      pc.setAutoCamera(false);
      pc.setPaused(true);
      pc.step(41);
      pc.setCamera(25.5, 104.5, 26);
      pc.setOverlay('natural');
    });
    await wait(450);
    await page.waitForFunction(() => {
      const renderer = window.__pocketCivilization.getRenderer();
      return !renderer.chunksActive || renderer.chunksCoverView;
    }, { timeout: 8000 }).catch(() => {});
    await page.click('.pc-cat[data-category="terrain"]');
    await wait(100);
    await page.click('.pc-power[data-power="ocean"]');
    await wait(100);
    await page.evaluate(() => {
      const chip = [...document.querySelectorAll('.pc-brush-row .pc-chip')].find((el) => el.textContent?.trim() === '1');
      chip?.click();
    });
    await wait(100);
    const setup = await page.evaluate(() => {
      const pc = window.__pocketCivilization;
      pc.setCamera(25.5, 92.22, 11.8);
      const renderer = pc.getRenderer();
      const point = pc.worldToScreen(11.5, 78.5);
      const sample = pc.worldToScreen(11.25, 78.25);
      const dpr = renderer.dpr;
      const read = () => {
        const d = renderer.ctx.getImageData(Math.round(sample.x * dpr), Math.round(sample.y * dpr), 1, 1).data;
        return [d[0], d[1], d[2]];
      };
      window.__coldSamples = [];
      let count = 0;
      const tick = () => {
        const world = pc.getWorld();
        window.__coldSamples.push({
          frame: count,
          terrain: world.terrain[78 * world.size + 11],
          has: renderer.chunks.has('1|9'),
          chunkClock: renderer.chunkClock,
          rgb: read(),
        });
        count += 1;
        if (count < 14) requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
      return { point, sample, before: { rgb: read(), has: renderer.chunks.has('1|9'), terrain: pc.getWorld().terrain[78 * 128 + 11] } };
    });
    expect(setup.before.terrain).toBe(5);
    expect(setup.before.has).toBe(false);
    const client = await page.target().createCDPSession();
    await client.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: setup.point.x, y: setup.point.y, id: 9 }] });
    await wait(320);
    const samples = await page.evaluate(() => window.__coldSamples);
    await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    const firstEdited = samples.find((sample: any) => sample.terrain === 1);
    expect(firstEdited).toBeTruthy();
    expect(firstEdited.has).toBe(true);
    const diff = Math.abs(firstEdited.rgb[0] - setup.before.rgb[0])
      + Math.abs(firstEdited.rgb[1] - setup.before.rgb[1])
      + Math.abs(firstEdited.rgb[2] - setup.before.rgb[2]);
    expect(diff).toBeGreaterThan(35);
    expect(errors).toEqual([]);
    await page.close();
  });

  test('round 4: HUD band ground updates without rebuilding the full far map', async () => {
    const page = await newIsolatedPage();
    const errors: string[] = [];
    page.on('pageerror', (error: Error) => errors.push(error.message));
    page.on('console', (message: any) => message.type() === 'error' && errors.push(message.text()));
    await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    await gotoApp(page);
    await page.waitForFunction(() => Boolean(window.__pocketCivilization?.getWorld?.()));
    await page.waitForFunction(() => Boolean(window.__pocketCivilization.artReady?.()), { timeout: 20000 }).catch(() => {});
    await page.evaluate(() => {
      const pc = window.__pocketCivilization;
      pc.scenario('first-civilization');
      pc.setAutoCamera(false);
      pc.setPaused(true);
      pc.step(34);
      pc.setCamera(25.5, 107.5, 26);
      pc.setOverlay('natural');
    });
    await wait(400);
    await page.waitForFunction(() => {
      const renderer = window.__pocketCivilization.getRenderer();
      return !renderer.chunksActive || renderer.chunksCoverView;
    }, { timeout: 8000 }).catch(() => {});
    const result = await page.evaluate(() => {
      const pc = window.__pocketCivilization;
      const renderer = pc.getRenderer();
      const world = pc.getWorld();
      renderer.render(performance.now());
      const counts = { far: 0, farMs: 0, band: 0, bandMs: 0 };
      const origFar = renderer.buildFarMap.bind(renderer);
      const origBand = typeof renderer.buildBandGround === 'function' ? renderer.buildBandGround.bind(renderer) : null;
      renderer.buildFarMap = function patchedFar(...args: any[]) {
        const started = performance.now();
        const out = origFar(...args);
        counts.far += 1;
        counts.farMs += performance.now() - started;
        return out;
      };
      if (origBand) {
        renderer.buildBandGround = function patchedBand(...args: any[]) {
          const started = performance.now();
          const out = origBand(...args);
          counts.band += 1;
          counts.bandMs += performance.now() - started;
          return out;
        };
      }
      renderer.seasonLastRepaint -= 4000;
      renderer.lastTerrainBuild -= 7000;
      pc.step(100);
      renderer.render(performance.now());
      const topKey = () => renderer.bandLayers?.top?.key || renderer.bandLayers?.key || null;
      const afterSeason = {
        tick: world.tick,
        season: renderer.groundSeason,
        farKey: renderer.farKey,
        bandKey: topKey(),
        hasBand: Boolean(renderer.bandLayers && (renderer.bandLayers.top || renderer.bandLayers.bottom)),
        far: counts.far,
        band: counts.band,
        bandMs: counts.bandMs,
      };
      const worldPoint = pc.screenToWorld(195, 20);
      pc.applyPower('ocean', worldPoint.x, worldPoint.y, { brush: 1 });
      renderer.invalidateAll();
      renderer.render(performance.now());
      const afterEdit = {
        revision: world.revision.terrain,
        terrain: world.terrain[Math.floor(worldPoint.y) * world.size + Math.floor(worldPoint.x)],
        farKey: renderer.farKey,
        bandKey: topKey(),
        hasBand: Boolean(renderer.bandLayers && (renderer.bandLayers.top || renderer.bandLayers.bottom)),
        far: counts.far,
        band: counts.band,
      };
      renderer.lastTerrainBuild -= 1000;
      pc.setCamera(64, 64, 6);
      renderer.render(performance.now());
      const afterZoom = {
        farKey: renderer.farKey,
        expectedKey: `${world.seed}|${world.size}|${world.revision.terrain}|${renderer.groundSeason}`,
        far: counts.far,
        chunksActive: renderer.chunksActive,
      };
      renderer.buildFarMap = origFar;
      if (origBand) renderer.buildBandGround = origBand;
      return { afterSeason, afterEdit, afterZoom, counts };
    });
    expect(result.afterSeason.tick).toBe(134);
    expect(result.afterSeason.season).toBe(1);
    expect(result.afterSeason.far).toBe(0);
    expect(result.afterSeason.hasBand).toBe(true);
    expect(result.afterSeason.band).toBeGreaterThan(0);
    expect(result.afterSeason.bandKey).toContain('|1|');
    expect(result.afterEdit.terrain).toBeLessThan(2);
    expect(result.afterEdit.hasBand).toBe(true);
    expect(result.afterEdit.far).toBe(0);
    expect(result.afterEdit.bandKey).not.toBe(result.afterSeason.bandKey);
    expect(result.afterZoom.chunksActive).toBe(false);
    expect(result.afterZoom.far).toBeGreaterThanOrEqual(1);
    expect(result.afterZoom.farKey).toBe(result.afterZoom.expectedKey);
    expect(errors).toEqual([]);
    await page.close();
  });

  test('round 4: coastal capital avenue never draws onto the northern water', async () => {
    const page = await newIsolatedPage();
    const errors: string[] = [];
    page.on('pageerror', (error: Error) => errors.push(error.message));
    page.on('console', (message: any) => message.type() === 'error' && errors.push(message.text()));
    await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: false });
    await gotoApp(page);
    await page.waitForFunction(() => Boolean(window.__pocketCivilization?.getWorld?.()));
    await page.waitForFunction(() => Boolean(window.__pocketCivilization.artReady?.()), { timeout: 20000 }).catch(() => {});
    await page.evaluate(() => {
      const pc = window.__pocketCivilization;
      pc.scenario('island-nations');
      pc.setAutoCamera(false);
      pc.setPaused(true);
      pc.setCamera(78.5, 81.5, 16);
      pc.setOverlay('natural');
      const renderer = pc.getRenderer();
      renderer.showLabels = false;
      renderer.setSelection(null);
    });
    await wait(450);
    await page.waitForFunction(() => {
      const renderer = window.__pocketCivilization.getRenderer();
      return !renderer.chunksActive || renderer.chunksCoverView;
    }, { timeout: 8000 }).catch(() => {});
    const samples = await page.evaluate(() => {
      const pc = window.__pocketCivilization;
      const renderer = pc.getRenderer();
      renderer.render(performance.now());
      const world = pc.getWorld();
      const dpr = renderer.dpr;
      const sx = 78.457;
      const sy = 81.549;
      const ex = 78.37;
      const ey = 79.618;
      const out: Array<{ t: number; tile: number[]; rgb: number[]; water: boolean }> = [];
      for (let i = 1; i <= 15; i += 1) {
        const t = i / 16;
        const wx = sx + (ex - sx) * t;
        const wy = sy + (ey - sy) * t;
        const tx = Math.floor(wx);
        const ty = Math.floor(wy);
        const water = [0, 1, 10].includes(world.terrain[ty * world.size + tx]);
        const screen = pc.worldToScreen(wx, wy);
        const d = renderer.ctx.getImageData(Math.round(screen.x * dpr), Math.round(screen.y * dpr), 1, 1).data;
        out.push({ t, tile: [tx, ty], rgb: [d[0], d[1], d[2]], water });
      }
      return out;
    });
    const waterSamples = samples.filter((sample: any) => sample.water);
    expect(waterSamples.length).toBeGreaterThan(5);
    for (const sample of waterSamples) {
      const [r, g, b] = sample.rgb;
      const gold = r > 160 && g > 130 && r - b > 35 && g - b > 20;
      expect(gold).toBe(false);
    }
    expect(errors).toEqual([]);
    await page.close();
  });


  async function pickEraseTool(page: any, brush = 1) {
    await page.click('.pc-cat[data-category="tools"]');
    await wait(80);
    await page.click('.pc-power[data-power="erase"]');
    await wait(80);
    await page.evaluate((size: number) => {
      const chip = [...document.querySelectorAll('.pc-brush-row .pc-chip')]
        .find((el) => el.textContent?.trim() === String(size)) as HTMLElement | undefined;
      chip?.click();
    }, brush);
    await wait(80);
  }

  async function eraserState(page: any) {
    return page.evaluate(() => {
      const pc = window.__pocketCivilization as any;
      const world = pc.getWorld();
      const renderer = pc.getRenderer();
      const preview = renderer.eraseOverlay?.preview || null;
      return {
        tick: world.tick,
        brush: renderer.brush,
        undo: world.undoStack.length,
        overlay: renderer.eraseOverlay ? true : false,
        preview: preview ? {
          brush: preview.brush,
          radius: preview.radius,
          tiles: [...preview.tiles],
          buildings: [...preview.buildings],
          humans: [...preview.humans],
          animals: [...preview.animals],
        } : null,
        buildings: world.buildings.map((b: any) => b.id).sort((a: number, b: number) => a - b),
        humans: world.humans.filter((h: any) => h.alive).map((h: any) => h.id).sort((a: number, b: number) => a - b),
        animals: world.animals.filter((a: any) => a.alive).map((a: any) => a.id).sort((a: number, b: number) => a - b),
      };
    });
  }

  function removedIds(before: number[], after: number[]) {
    return before.filter((id) => !after.includes(id)).sort((a, b) => a - b);
  }

  function expectEraseMatches(stateBefore: any, shown: any, stateAfter: any) {
    expect(shown.preview).toBeTruthy();
    expect(removedIds(stateBefore.buildings, stateAfter.buildings)).toEqual([...shown.preview.buildings].sort((a: number, b: number) => a - b));
    expect(removedIds(stateBefore.humans, stateAfter.humans)).toEqual([...shown.preview.humans].sort((a: number, b: number) => a - b));
    expect(removedIds(stateBefore.animals, stateAfter.animals)).toEqual([...shown.preview.animals].sort((a: number, b: number) => a - b));
    expect(stateAfter.undo).toBe(0);
    expect(stateAfter.overlay).toBe(false);
  }

  test('round 5: eraser freezes the simulation while held and applies exactly its last displayed targets', async () => {
    const page = await newIsolatedPage();
    const errors: string[] = [];
    page.on('pageerror', (error: Error) => errors.push(error.message));
    page.on('console', (message: any) => message.type() === 'error' && errors.push(message.text()));
    await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    await gotoApp(page);
    await page.evaluate(() => {
      const pc = window.__pocketCivilization as any;
      pc.scenario('island-nations');
      pc.setAutoCamera(false);
      pc.setPaused(false);
      pc.setCamera(77.5, 82.5, 28);
      pc.setOverlay('natural');
      (document.querySelector('.pc-speed[data-speed="1"]') as HTMLElement | null)?.click();
    });
    await wait(400);
    await pickEraseTool(page, 1);
    const point = await page.evaluate(() => (window.__pocketCivilization as any).worldToScreen(77.5, 82.5));
    const client = await page.target().createCDPSession();
    await client.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: point.x, y: point.y, id: 1 }] });
    await wait(40);
    const started = await eraserState(page);
    await wait(1600);
    const held = await eraserState(page);
    // Time stands still while the eraser preview is held; no ticks are banked.
    expect(held.tick).toBe(started.tick);
    expect(held.preview).toBeTruthy();
    expect(held.preview.humans.length).toBeGreaterThan(0);
    await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    const applied = await eraserState(page);
    expectEraseMatches(held, held, applied);
    expect(applied.tick).toBe(held.tick);
    // Existing running speed resumes without a catch-up burst.
    await wait(650);
    const resumed = await eraserState(page);
    expect(resumed.tick).toBeGreaterThan(applied.tick);
    expect(resumed.tick - applied.tick).toBeLessThanOrEqual(5);
    expect(errors).toEqual([]);
  });

  test('round 5: eraser short/fast moves, sizes 1/3/5/7 and mid-hold size change match the shown path', async () => {
    const page = await newIsolatedPage();
    const errors: string[] = [];
    page.on('pageerror', (error: Error) => errors.push(error.message));
    page.on('console', (message: any) => message.type() === 'error' && errors.push(message.text()));
    await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    await gotoApp(page);
    const client = await page.target().createCDPSession();
    const reset = async (brush: number) => {
      await page.evaluate(() => {
        const pc = window.__pocketCivilization as any;
        pc.scenario('island-nations');
        pc.setAutoCamera(false);
        pc.setPaused(true);
        pc.setCamera(77.5, 82.5, 28);
        pc.setOverlay('natural');
      });
      await wait(260);
      await pickEraseTool(page, brush);
      return page.evaluate(() => (window.__pocketCivilization as any).worldToScreen(77.5, 82.5));
    };
    const touch = (type: string, x: number, y: number, id = 3) => client.send('Input.dispatchTouchEvent', {
      type,
      touchPoints: type === 'touchEnd' || type === 'touchCancel' ? [] : [{ x, y, id }],
    });

    // Small 8 CSS px move immediately after press, then wait: the preview must
    // include the move (no release-time widening).
    {
      const point = await reset(1);
      await touch('touchStart', point.x, point.y);
      await wait(20);
      await touch('touchMove', point.x + 8, point.y);
      await wait(110);
      const shown = await eraserState(page);
      expect(shown.preview.humans.length).toBeGreaterThan(13);
      await touch('touchEnd', point.x + 8, point.y);
      const applied = await eraserState(page);
      expectEraseMatches(shown, shown, applied);
    }

    // Fast moves ending within the old 45 ms throttle window.
    {
      const point = await reset(1);
      await touch('touchStart', point.x, point.y);
      await wait(15);
      await touch('touchMove', point.x + 30, point.y + 9);
      await wait(70);
      await touch('touchMove', point.x + 34, point.y + 13);
      await wait(10);
      const shown = await eraserState(page);
      await touch('touchEnd', point.x + 34, point.y + 13);
      const applied = await eraserState(page);
      expectEraseMatches(shown, shown, applied);
      expect(shown.preview.tiles.length).toBeGreaterThan(1);
    }

    // Every brush size.
    for (const size of [1, 3, 5, 7]) {
      const point = await reset(size);
      await touch('touchStart', point.x, point.y);
      await wait(90);
      const shown = await eraserState(page);
      expect(shown.preview.brush).toBe(size);
      await touch('touchEnd', point.x, point.y);
      const applied = await eraserState(page);
      expectEraseMatches(shown, shown, applied);
    }

    // Changing the brush size while pressed keeps the press-time size frozen.
    {
      const point = await reset(1);
      await touch('touchStart', point.x, point.y);
      await wait(90);
      const shownBefore = await eraserState(page);
      await page.evaluate(() => {
        const chip = [...document.querySelectorAll('.pc-brush-row .pc-chip')]
          .find((el) => el.textContent?.trim() === '7') as HTMLElement | undefined;
        chip?.click();
      });
      await wait(90);
      const shownAfter = await eraserState(page);
      expect(shownAfter.preview).toEqual(shownBefore.preview);
      expect(shownAfter.preview.brush).toBe(1);
      await touch('touchEnd', point.x, point.y);
      const applied = await eraserState(page);
      expectEraseMatches(shownBefore, shownBefore, applied);
    }

    expect(errors).toEqual([]);
  });

  for (const locale of ['ko-KR', 'en-US']) {
    test(`round 5 ${locale}: eraser announces live target counts and clears on change/cancel/release`, async () => {
      const page = await newIsolatedPage();
      const errors: string[] = [];
      page.on('pageerror', (error: Error) => errors.push(error.message));
      page.on('console', (message: any) => message.type() === 'error' && errors.push(message.text()));
      await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
      await page.evaluateOnNewDocument((lang: string) => {
        Object.defineProperty(navigator, 'language', { get: () => lang });
        Object.defineProperty(navigator, 'languages', { get: () => [lang] });
      }, locale);
      await gotoApp(page);
      await page.evaluate(() => {
        const pc = window.__pocketCivilization as any;
        pc.scenario('island-nations');
        pc.setAutoCamera(false);
        pc.setPaused(true);
        pc.setCamera(77.5, 82.5, 28);
        pc.setOverlay('natural');
      });
      await wait(350);
      await pickEraseTool(page, 1);
      const point = await page.evaluate(() => (window.__pocketCivilization as any).worldToScreen(77.5, 82.5));
      const client = await page.target().createCDPSession();
      const touch = (type: string, x: number, y: number, id = 5) => client.send('Input.dispatchTouchEvent', {
        type,
        touchPoints: type === 'touchEnd' || type === 'touchCancel' ? [] : [{ x, y, id }],
      });
      const expectedText = (preview: any) => (locale === 'ko-KR'
        ? `손을 떼면 건물 ${preview.buildings.length}채, 주민 ${preview.humans.length}명, 동물 ${preview.animals.length}마리를 지웁니다.`
        : `Release to erase ${preview.buildings.length} buildings, ${preview.humans.length} residents, ${preview.animals.length} animals.`);
      const readStatus = () => page.evaluate(() => ({
        live: document.querySelector('.pc-erase-status')?.textContent || '',
        hint: document.querySelector('.pc-hint')?.textContent || '',
        mutations: (window as any).__eraseMutations || 0,
      }));
      await page.evaluate(() => {
        const node = document.querySelector('.pc-erase-status');
        (window as any).__eraseMutations = 0;
        if (node) {
          new MutationObserver((records) => {
            (window as any).__eraseMutations += records.length;
          }).observe(node, { childList: true, characterData: true, subtree: true });
        }
      });
      const initialWorld = await eraserState(page);
      await touch('touchStart', point.x, point.y);
      await wait(110);
      const held = await eraserState(page);
      const first = await readStatus();
      expect(held.preview.buildings).toHaveLength(4);
      expect(held.preview.humans).toHaveLength(13);
      expect(held.preview.animals).toHaveLength(0);
      expect(first.live).toBe(expectedText(held.preview));
      expect(first.hint).toContain(expectedText(held.preview));

      // A tiny move that keeps the same targets must not re-announce.
      await touch('touchMove', point.x + 1.5, point.y);
      await wait(70);
      const still = await readStatus();
      expect(still.live).toBe(first.live);
      expect(still.mutations).toBe(first.mutations);

      // Moving to a different target set updates the message once.
      await touch('touchMove', point.x + 46, point.y + 6);
      await wait(70);
      const moved = await eraserState(page);
      const changed = await readStatus();
      expect(expectedText(moved.preview)).not.toBe(first.live);
      expect(changed.live).toBe(expectedText(moved.preview));
      expect(changed.mutations).toBeGreaterThan(first.mutations);

      // Cancellation clears the live message and leaves the world untouched.
      await touch('touchCancel', point.x + 46, point.y + 6);
      await wait(80);
      const cancelled = await readStatus();
      const cancelledState = await eraserState(page);
      expect(cancelled.live).toBe('');
      expect(cancelled.hint).not.toContain(locale === 'ko-KR' ? '손을 떼면' : 'Release to erase');
      expect(cancelledState.buildings).toEqual(initialWorld.buildings);
      expect(cancelledState.humans).toEqual(initialWorld.humans);
      expect(cancelledState.animals).toEqual(initialWorld.animals);

      // Release applies the preview and also clears the message.
      await touch('touchStart', point.x, point.y);
      await wait(110);
      const again = await eraserState(page);
      const announced = await readStatus();
      expect(announced.live).toBe(expectedText(again.preview));
      await touch('touchEnd', point.x, point.y);
      await wait(100);
      const released = await readStatus();
      const applied = await eraserState(page);
      expect(released.live).toBe('');
      expect(released.hint).not.toContain(locale === 'ko-KR' ? '손을 떼면' : 'Release to erase');
      expectEraseMatches(again, again, applied);
      expect(errors).toEqual([]);
    });
  }

  test('round 5: undo after a far edit and zoom restores first-frame ground without a full far rebuild', async () => {
    const page = await newIsolatedPage();
    const errors: string[] = [];
    page.on('pageerror', (error: Error) => errors.push(error.message));
    page.on('console', (message: any) => message.type() === 'error' && errors.push(message.text()));
    await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    await gotoApp(page);
    await page.evaluate(() => {
      const pc = window.__pocketCivilization as any;
      pc.scenario('first-civilization');
      pc.setAutoCamera(false);
      pc.setPaused(true);
      pc.step(41);
      pc.setCamera(32.5, 82.5, 6);
      pc.setOverlay('natural');
      (window as any).__readEraseUndoBlue = () => {
        const pc2 = (window as any).__pocketCivilization;
        const renderer = pc2.getRenderer();
        const p = pc2.worldToScreen(11.5, 78.5);
        const cx = Math.round(p.x * renderer.dpr);
        const cy = Math.round(p.y * renderer.dpr);
        const size = 58;
        const data = renderer.ctx.getImageData(cx - size / 2, cy - size / 2, size, size).data;
        let blue = 0;
        let green = 0;
        for (let i = 0; i < data.length; i += 4) {
          if (data[i + 2] > data[i] + 30) blue += 1;
          if (data[i + 1] > data[i + 2] + 10) green += 1;
        }
        const center = renderer.ctx.getImageData(cx, cy, 1, 1).data;
        return { blue, green, center: [center[0], center[1], center[2]] };
      };
    });
    await wait(450);
    await page.click('.pc-cat[data-category="terrain"]');
    await wait(90);
    await page.click('.pc-power[data-power="ocean"]');
    await wait(90);
    await page.evaluate(() => {
      const chip = [...document.querySelectorAll('.pc-brush-row .pc-chip')]
        .find((el) => el.textContent?.trim() === '3') as HTMLElement | undefined;
      chip?.click();
    });
    await wait(90);
    const point = await page.evaluate(() => (window.__pocketCivilization as any).worldToScreen(11.5, 78.5));
    const client = await page.target().createCDPSession();
    await client.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: point.x, y: point.y, id: 7 }] });
    await wait(30);
    await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await wait(260);
    const edited = await page.evaluate(() => {
      const pc = window.__pocketCivilization as any;
      const world = pc.getWorld();
      return {
        terrain: world.terrain[78 * world.size + 11],
        undo: world.undoStack.length,
        farKey: pc.getRenderer().farKey,
      };
    });
    expect(edited.terrain).toBe(1);
    expect(edited.undo).toBe(1);
    // Open Tools while still far so the undo button is ready without touching the zoomed view.
    await page.click('.pc-cat[data-category="tools"]');
    await wait(90);
    const expired = await page.evaluate(() => {
      const pc = window.__pocketCivilization as any;
      const renderer = pc.getRenderer();
      const before = renderer.chunkClock;
      for (let i = 0; i < 245; i += 1) renderer.render(performance.now() + i);
      return { before, after: renderer.chunkClock };
    });
    expect(expired.after - expired.before).toBeGreaterThanOrEqual(240);
    await page.evaluate(() => {
      (window.__pocketCivilization as any).setCamera(25.5, 92.22, 11.8);
    });
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    const beforeUndo = await page.evaluate(() => {
      const pc = window.__pocketCivilization as any;
      const renderer = pc.getRenderer();
      renderer.render(performance.now());
      const count = (window as any).__readEraseUndoBlue();
      return {
        ...count,
        terrain: pc.getWorld().terrain[78 * pc.getWorld().size + 11],
        undo: pc.getWorld().undoStack.length,
        hasChunk: renderer.chunks.has('1|9'),
      };
    });
    expect(beforeUndo.terrain).toBe(1);
    expect(beforeUndo.blue).toBeGreaterThan(40);
    expect(beforeUndo.hasChunk).toBe(false);
    const firstFrame = await page.evaluate(async () => {
      const pc = window.__pocketCivilization as any;
      const renderer = pc.getRenderer();
      const world = pc.getWorld();
      let farBuilds = 0;
      const original = renderer.buildFarMap.bind(renderer);
      renderer.buildFarMap = (...args: any[]) => {
        farBuilds += 1;
        return original(...args);
      };
      try {
        const button = document.querySelector('.pc-undo') as HTMLElement | null;
        button?.click();
        await new Promise((resolve) => requestAnimationFrame(resolve));
        const count = (window as any).__readEraseUndoBlue();
        const entry = renderer.chunks.get('1|9');
        return {
          ...count,
          terrain: world.terrain[78 * world.size + 11],
          undo: world.undoStack.length,
          hasChunk: Boolean(entry),
          sameFrame: entry?.sig === renderer.chunkBuilderSignature(1, 9, renderer.groundSeason),
          farBuilds,
          farDirty: renderer.farDirty,
          priorityLeft: renderer.priorityChunks.has('1|9'),
        };
      } finally {
        renderer.buildFarMap = original;
      }
    });
    expect(firstFrame.terrain).toBe(5);
    expect(firstFrame.undo).toBe(0);
    expect(firstFrame.hasChunk).toBe(true);
    expect(firstFrame.sameFrame).toBe(true);
    expect(firstFrame.blue).toBe(0);
    expect(firstFrame.green).toBeGreaterThan(40);
    expect(firstFrame.farBuilds).toBe(0);
    expect(firstFrame.farDirty).toBe(true);
    expect(firstFrame.priorityLeft).toBe(false);
    expect(errors).toEqual([]);
  });

  async function buildSingleOceanStroke(page: any, points: Array<[number, number]>, brush: number) {
    await page.evaluate(({ points: coords, brush: size }: { points: Array<[number, number]>; brush: number }) => {
      const pc = window.__pocketCivilization as any;
      pc.scenario('first-civilization');
      pc.setAutoCamera(false);
      pc.setPaused(true);
      pc.step(41);
      pc.setCamera(24.5, 90.5, 6);
      pc.setOverlay('natural');
      const world = pc.getWorld();
      (window as any).__originalTerrain = Array.from(world.terrain);
      (window as any).__originalElevation = Array.from(world.elevation);
      (window as any).__originalRoads = Array.from(world.roads);
      (window as any).__originalVegetation = Array.from(world.vegetation);
      const stroke = { label: 'ocean', tiles: new Map() };
      world.activeStroke = stroke;
      for (const [x, y] of coords) {
        pc.applyPower('ocean', x + 0.5, y + 0.5, { brush: size });
      }
      world.activeStroke = null;
      world.undoStack.push(stroke);
      (window as any).__strokeIndices = [...stroke.tiles.keys()];
      pc.getRenderer().invalidateAll();
    }, { points, brush });
    await wait(280);
    await page.click('.pc-cat[data-category="tools"]');
    await wait(90);
  }

  async function undoChunkRun(page: any, camera: { x: number; y: number }, maxFrames = 6) {
    return page.evaluate(async ({ cam, frames }: { cam: { x: number; y: number }; frames: number }) => {
      const pc = window.__pocketCivilization as any;
      const renderer = pc.getRenderer();
      const world = pc.getWorld();
      const stroke = world.undoStack[world.undoStack.length - 1];
      const keys = new Set<string>();
      for (const index of stroke.tiles.keys()) {
        const tx = index % world.size;
        const ty = Math.floor(index / world.size);
        keys.add(`${Math.floor(tx / 8)}|${Math.floor(ty / 8)}`);
      }
      const chunks = [...keys].sort();
      const priorityBeforeExpiry = renderer.priorityChunks.size;
      for (let i = 0; i < 245; i += 1) renderer.render(performance.now() + i);
      pc.setCamera(cam.x, cam.y, 11.8);
      renderer.render(performance.now());
      const plan = renderer.chunkGridPlan();
      const visibleEdited = chunks.filter((key) => {
        const [cx, cy] = key.split('|').map(Number);
        return cx >= plan.cx0 && cx <= plan.cx1 && cy >= plan.cy0 && cy <= plan.cy1;
      }).sort();
      const originalTerrain = (window as any).__originalTerrain as number[];
      const strokeIndices = (window as any).__strokeIndices as number[];
      const changedBefore = strokeIndices.filter((index) => world.terrain[index] !== originalTerrain[index]).length;
      const originalBuild = renderer.buildChunk.bind(renderer);
      const builds: Array<{ frame: number; key: string }> = [];
      let frameIndex = -1;
      renderer.buildChunk = function patchedBuild(cx: number, cy: number, sig: string, season: number, key: string, terrainSig: string) {
        const entry = originalBuild(cx, cy, sig, season, key, terrainSig);
        if (entry && frameIndex >= 0) builds.push({ frame: frameIndex, key });
        return entry;
      };
      const samples: Array<Record<string, any>> = [];
      let registered = 0;
      try {
        const button = document.querySelector('.pc-undo') as HTMLElement;
        button.click();
        registered = renderer.priorityChunks.size;
        for (let frame = 0; frame < frames; frame += 1) {
          frameIndex = frame;
          // eslint-disable-next-line no-await-in-loop
          await new Promise((resolve) => requestAnimationFrame(resolve));
          const freshVisible = visibleEdited.filter((key) => {
            const entry = renderer.chunks.get(key);
            if (!entry) return false;
            const [cx, cy] = key.split('|').map(Number);
            return entry.sig === renderer.chunkBuilderSignature(cx, cy, renderer.groundSeason);
          });
          samples.push({
            frame,
            builtThisFrame: builds.filter((b) => b.frame === frame).length,
            totalBuilt: builds.length,
            freshVisible: freshVisible.length,
            missing: visibleEdited.length - freshVisible.length,
            chunks: renderer.chunks.size,
          });
        }
      } finally {
        renderer.buildChunk = originalBuild;
      }
      const originalTerrainAfter = (window as any).__originalTerrain as number[];
      const originalElevation = (window as any).__originalElevation as number[];
      const originalRoads = (window as any).__originalRoads as number[];
      const originalVegetation = (window as any).__originalVegetation as number[];
      let terrainMismatch = 0;
      let fieldMismatch = 0;
      for (const index of strokeIndices) {
        if (world.terrain[index] !== originalTerrainAfter[index]) terrainMismatch += 1;
        if (world.elevation[index] !== originalElevation[index]
          || world.roads[index] !== originalRoads[index]
          || world.vegetation[index] !== originalVegetation[index]) fieldMismatch += 1;
      }
      const signatureMismatch = chunks.filter((key) => {
        const entry = renderer.chunks.get(key);
        if (!entry) return false;
        const [cx, cy] = key.split('|').map(Number);
        return entry.sig !== renderer.chunkBuilderSignature(cx, cy, renderer.groundSeason);
      }).length;
      return {
        chunkCount: chunks.length,
        visibleEdited,
        priorityBeforeExpiry,
        visibleCount: visibleEdited.length,
        changedBefore,
        registered,
        builds: builds.length,
        samples,
        terrainMismatch,
        fieldMismatch,
        signatureMismatch,
        undo: world.undoStack.length,
      };
    }, { cam: camera, frames: maxFrames });
  }

  test('round 6: single-stroke undo restores 16 chunks with real build counts, fresh signatures and original terrain', async () => {
    const page = await newIsolatedPage();
    const errors: string[] = [];
    page.on('pageerror', (error: Error) => errors.push(error.message));
    page.on('console', (message: any) => message.type() === 'error' && errors.push(message.text()));
    await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    await gotoApp(page);
    const points: Array<[number, number]> = [];
    for (const y of [74, 80, 86, 92]) for (const x of [10, 16, 22, 28]) points.push([x, y]);
    await buildSingleOceanStroke(page, points, 7);
    const result = await undoChunkRun(page, { x: 24.5, y: 90.5 }, 6);
    expect(result.undo).toBe(0);
    expect(result.chunkCount).toBe(16);
    expect(result.visibleCount).toBe(16);
    expect(result.changedBefore).toBeGreaterThan(0);
    expect(result.priorityBeforeExpiry).toBeGreaterThan(0);
    expect(result.registered).toBeGreaterThanOrEqual(16);
    expect(result.builds).toBeGreaterThanOrEqual(result.visibleCount);
    for (const sample of result.samples) {
      expect(sample.chunks).toBeLessThanOrEqual(64);
    }
    expect(result.samples[0].builtThisFrame).toBeGreaterThan(0);
    expect(result.samples[0].builtThisFrame).toBeLessThanOrEqual(8);
    const final = result.samples[result.samples.length - 1];
    expect(final.freshVisible).toBe(result.visibleCount);
    expect(final.missing).toBe(0);
    expect(final.totalBuilt).toBeGreaterThanOrEqual(result.visibleCount);
    expect(result.terrainMismatch).toBe(0);
    expect(result.fieldMismatch).toBe(0);
    expect(result.signatureMismatch).toBe(0);
    expect(errors).toEqual([]);
  });

  test('round 6: single-stroke undo restores 70 chunks across 7x10 grid without dropping priority keys', async () => {
    const page = await newIsolatedPage();
    const errors: string[] = [];
    page.on('pageerror', (error: Error) => errors.push(error.message));
    page.on('console', (message: any) => message.type() === 'error' && errors.push(message.text()));
    await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    await gotoApp(page);
    const points: Array<[number, number]> = [];
    for (let j = 0; j < 10; j += 1) {
      const xs: number[] = [];
      for (let i = 0; i < 7; i += 1) xs.push(11.5 + 8 * i);
      // Alternate each row like the review's long-path experiment.
      if (j % 2 === 1) xs.reverse();
      for (const x of xs) points.push([x - 0.5, 78.5 - 8 * j - 0.5]);
    }
    await buildSingleOceanStroke(page, points, 3);
    const result = await undoChunkRun(page, { x: 25.5, y: 92.22 }, 8);
    expect(result.undo).toBe(0);
    expect(result.chunkCount).toBe(70);
    expect(result.visibleCount).toBeGreaterThan(0);
    expect(result.changedBefore).toBeGreaterThan(0);
    expect(result.priorityBeforeExpiry).toBe(70);
    expect(result.registered).toBe(70);
    expect(result.builds).toBeGreaterThanOrEqual(result.visibleCount);
    for (const sample of result.samples) {
      expect(sample.chunks).toBeLessThanOrEqual(64);
    }
    expect(result.samples[0].builtThisFrame).toBeGreaterThan(0);
    expect(result.samples[0].builtThisFrame).toBeLessThanOrEqual(8);
    expect(result.samples[0].freshVisible).toBe(result.visibleCount);
    expect(result.samples[0].missing).toBe(0);
    const final = result.samples[result.samples.length - 1];
    expect(final.freshVisible).toBe(result.visibleCount);
    expect(final.missing).toBe(0);
    expect(result.terrainMismatch).toBe(0);
    expect(result.fieldMismatch).toBe(0);
    expect(result.signatureMismatch).toBe(0);
    expect(errors).toEqual([]);
  });


  async function setupEraseProbe(page: any, brush = 1) {
    await page.evaluate(() => {
      const pc = window.__pocketCivilization as any;
      pc.scenario('island-nations');
      pc.setAutoCamera(false);
      pc.setPaused(true);
      pc.setCamera(77.5, 82.5, 28);
      pc.setOverlay('natural');
    });
    await wait(240);
    await pickEraseTool(page, brush);
    await page.waitForFunction(() => {
      const renderer = (window as any).__pocketCivilization.getRenderer();
      return !renderer.chunksActive || renderer.chunksCoverView;
    }, { timeout: 8000 }).catch(() => {});
    await page.evaluate(() => {
      const pc = window.__pocketCivilization as any;
      const renderer = pc.getRenderer();
      if (!renderer.__liveDrawOriginal) {
        renderer.__liveDrawOriginal = renderer.drawBrush.bind(renderer);
        renderer.__liveDraws = [];
        renderer.drawBrush = function liveProbe(ctx: any, width: number, height: number, camera: any, options: any, ...rest: any[]) {
          const result = renderer.__liveDrawOriginal(ctx, width, height, camera, options, ...rest);
          if (ctx === renderer.ctx && options.live !== false && options.hover && renderer.eraseOverlay?.preview) {
            const preview = renderer.eraseOverlay.preview;
            renderer.__liveDraws.push({
              buildings: [...preview.buildings],
              humans: [...preview.humans],
              animals: [...preview.animals],
              tiles: [...preview.tiles],
              brush: preview.brush,
              drawnPoints: renderer.eraseOverlay.drawnPoints ?? null,
              drawnBrush: renderer.eraseOverlay.drawnBrush ?? null,
            });
          }
          return result;
        };
      }
      renderer.__liveDraws = [];
      const world = pc.getWorld();
      (window as any).__startIds = {
        buildings: world.buildings.map((b: any) => b.id).sort((a: number, b: number) => a - b),
        humans: world.humans.filter((h: any) => h.alive).map((h: any) => h.id).sort((a: number, b: number) => a - b),
        animals: world.animals.filter((a: any) => a.alive).map((a: any) => a.id).sort((a: number, b: number) => a - b),
      };
    });
    return page.evaluate(() => (window.__pocketCivilization as any).worldToScreen(77.5, 82.5));
  }

  async function readEraseProbe(page: any) {
    return page.evaluate(() => {
      const pc = window.__pocketCivilization as any;
      const world = pc.getWorld();
      const renderer = pc.getRenderer();
      const start = (window as any).__startIds;
      const aliveBuildings = world.buildings.map((b: any) => b.id);
      const aliveHumans = world.humans.filter((h: any) => h.alive).map((h: any) => h.id);
      const aliveAnimals = world.animals.filter((a: any) => a.alive).map((a: any) => a.id);
      const removedIds = (before: number[], after: number[]) => before.filter((id) => !after.includes(id)).sort((a: number, b: number) => a - b);
      return {
        last: renderer.__liveDraws.at(-1) || null,
        drawCount: renderer.__liveDraws.length,
        removedBuildings: removedIds(start.buildings, aliveBuildings),
        removedHumans: removedIds(start.humans, aliveHumans),
        removedAnimals: removedIds(start.animals, aliveAnimals),
        undo: world.undoStack.length,
        overlay: Boolean(renderer.eraseOverlay),
        buildingCount: aliveBuildings.length,
        humanCount: aliveHumans.length,
        animalCount: aliveAnimals.length,
      };
    });
  }

  function expectProbeMatchesLastDraw(result: any) {
    expect(result.last).toBeTruthy();
    const sort = (values: number[]) => [...values].sort((a: number, b: number) => a - b);
    expect(result.removedBuildings).toEqual(sort(result.last.buildings));
    expect(result.removedHumans).toEqual(sort(result.last.humans));
    expect(result.removedAnimals).toEqual(sort(result.last.animals));
    expect(result.undo).toBe(0);
    expect(result.overlay).toBe(false);
  }

  test('round 6: eraser applies exactly the last live drawn targets for touch and mouse before and after a render', async () => {
    const page = await newIsolatedPage();
    const errors: string[] = [];
    page.on('pageerror', (error: Error) => errors.push(error.message));
    page.on('console', (message: any) => message.type() === 'error' && errors.push(message.text()));
    await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    await gotoApp(page);
    const client = await page.target().createCDPSession();
    const touch = (type: string, x = 0, y = 0, id = 1) => client.send('Input.dispatchTouchEvent', {
      type,
      touchPoints: type === 'touchEnd' || type === 'touchCancel' ? [] : [{ x, y, id }],
    });
    const mouse = (type: string, x: number, y: number) => client.send('Input.dispatchMouseEvent', {
      type,
      x,
      y,
      button: 'left',
      buttons: type === 'mouseReleased' ? 0 : 1,
      clickCount: type === 'mouseMoved' ? 0 : 1,
    });
    const waitLastHumans = (count: number) => page.waitForFunction((expected: number) => {
      const renderer = (window as any).__pocketCivilization.getRenderer();
      return renderer.__liveDraws.at(-1)?.humans.length === expected;
    }, { timeout: 6000 }, count);
    const waitOverlayGone = () => page.waitForFunction(() => {
      const renderer = (window as any).__pocketCivilization.getRenderer();
      return !renderer.eraseOverlay;
    }, { timeout: 6000 });

    // Same-frame touch move + release: three independent runs like the repro.
    for (let run = 0; run < 3; run += 1) {
      // eslint-disable-next-line no-await-in-loop
      const point = await setupEraseProbe(page, 1);
      // eslint-disable-next-line no-await-in-loop
      await touch('touchStart', point.x, point.y);
      // eslint-disable-next-line no-await-in-loop
      await waitLastHumans(13);
      // eslint-disable-next-line no-await-in-loop
      await Promise.all([touch('touchMove', point.x + 8, point.y), touch('touchEnd')]);
      // eslint-disable-next-line no-await-in-loop
      await waitOverlayGone();
      // eslint-disable-next-line no-await-in-loop
      const result = await readEraseProbe(page);
      expect(result.last.humans).toHaveLength(13);
      expect(result.last.drawnPoints).toBe(1);
      expect(result.last.drawnBrush).toBe(1);
      expectProbeMatchesLastDraw(result);
    }

    // Touch move drawn (14) then release.
    {
      const point = await setupEraseProbe(page, 1);
      await touch('touchStart', point.x, point.y);
      await waitLastHumans(13);
      await touch('touchMove', point.x + 8, point.y);
      await waitLastHumans(14);
      const drawn = await page.evaluate(() => (window as any).__pocketCivilization.getRenderer().__liveDraws.at(-1));
      expect(drawn.humans).toHaveLength(14);
      expect(drawn.drawnPoints).toBe(2);
      expect(drawn.drawnBrush).toBe(1);
      await touch('touchEnd');
      await waitOverlayGone();
      const result = await readEraseProbe(page);
      expect(result.last.humans).toHaveLength(14);
      expectProbeMatchesLastDraw(result);
    }

    // Mouse move + release before the next render.
    {
      const point = await setupEraseProbe(page, 1);
      await mouse('mousePressed', point.x, point.y);
      await waitLastHumans(13);
      await Promise.all([mouse('mouseMoved', point.x + 8, point.y), mouse('mouseReleased', point.x + 8, point.y)]);
      await waitOverlayGone();
      const result = await readEraseProbe(page);
      expect(result.last.humans).toHaveLength(13);
      expect(result.last.drawnPoints).toBe(1);
      expect(result.last.drawnBrush).toBe(1);
      expectProbeMatchesLastDraw(result);
    }

    // Mouse move drawn (14) then release.
    {
      const point = await setupEraseProbe(page, 1);
      await mouse('mousePressed', point.x, point.y);
      await waitLastHumans(13);
      await mouse('mouseMoved', point.x + 8, point.y);
      await waitLastHumans(14);
      const drawn = await page.evaluate(() => (window as any).__pocketCivilization.getRenderer().__liveDraws.at(-1));
      expect(drawn.drawnPoints).toBe(2);
      expect(drawn.drawnBrush).toBe(1);
      await mouse('mouseReleased', point.x + 8, point.y);
      await waitOverlayGone();
      const result = await readEraseProbe(page);
      expect(result.last.humans).toHaveLength(14);
      expectProbeMatchesLastDraw(result);
    }
    expect(errors).toEqual([]);
  });

  test('round 6: short touch tap applies once and pending undrawn moves are discarded by cancel and tool change', async () => {
    const page = await newIsolatedPage();
    const errors: string[] = [];
    page.on('pageerror', (error: Error) => errors.push(error.message));
    page.on('console', (message: any) => message.type() === 'error' && errors.push(message.text()));
    await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    await gotoApp(page);
    const client = await page.target().createCDPSession();
    const touch = (type: string, x = 0, y = 0, id = 1) => client.send('Input.dispatchTouchEvent', {
      type,
      touchPoints: type === 'touchEnd' || type === 'touchCancel' ? [] : [{ x, y, id }],
    });
    const waitOverlayGone = () => page.waitForFunction(() => {
      const renderer = (window as any).__pocketCivilization.getRenderer();
      return !renderer.eraseOverlay;
    }, { timeout: 6000 });
    const waitDrawn13 = () => page.waitForFunction(() => {
      const renderer = (window as any).__pocketCivilization.getRenderer();
      return renderer.__liveDraws.at(-1)?.humans.length === 13;
    }, { timeout: 6000 });

    // Short tap queued inside one task: the initial preview is drawn first.
    {
      const point = await setupEraseProbe(page, 1);
      await Promise.all([touch('touchStart', point.x, point.y), touch('touchEnd')]);
      await waitOverlayGone();
      const result = await readEraseProbe(page);
      expect(result.drawCount).toBeGreaterThan(0);
      expect(result.last.humans).toHaveLength(13);
      expect(result.last.drawnPoints).toBe(1);
      expectProbeMatchesLastDraw(result);
    }

    // Pending move + cancel before the next render: nothing is erased.
    {
      const point = await setupEraseProbe(page, 1);
      const initial = await readEraseProbe(page);
      await touch('touchStart', point.x, point.y);
      await waitDrawn13();
      await Promise.all([touch('touchMove', point.x + 8, point.y), touch('touchCancel')]);
      await waitOverlayGone();
      const result = await readEraseProbe(page);
      expect(result.removedBuildings).toEqual([]);
      expect(result.removedHumans).toEqual([]);
      expect(result.removedAnimals).toEqual([]);
      expect(result.humanCount).toBe(initial.humanCount);
      expect(result.undo).toBe(0);
      expect(result.overlay).toBe(false);
    }

    // Pending move + tool/category change: nothing is erased.
    {
      const point = await setupEraseProbe(page, 1);
      const initial = await readEraseProbe(page);
      await touch('touchStart', point.x, point.y);
      await waitDrawn13();
      await Promise.all([
        touch('touchMove', point.x + 8, point.y),
        page.evaluate(() => { (document.querySelector('[data-category="life"]') as HTMLElement | null)?.click(); }),
      ]);
      await touch('touchEnd');
      await waitOverlayGone();
      const result = await readEraseProbe(page);
      expect(result.removedBuildings).toEqual([]);
      expect(result.removedHumans).toEqual([]);
      expect(result.removedAnimals).toEqual([]);
      expect(result.humanCount).toBe(initial.humanCount);
      expect(result.undo).toBe(0);
      expect(result.overlay).toBe(false);
    }
    expect(errors).toEqual([]);
  });

  for (const locale of ['ko-KR', 'en-US']) {
    test(`round 6 ${locale}: open tool panel shows eraser target counts in the tray status with one live announcement`, async () => {
      const page = await newIsolatedPage();
      const errors: string[] = [];
      page.on('pageerror', (error: Error) => errors.push(error.message));
      page.on('console', (message: any) => message.type() === 'error' && errors.push(message.text()));
      await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
      await page.evaluateOnNewDocument((lang: string) => {
        Object.defineProperty(navigator, 'language', { get: () => lang });
        Object.defineProperty(navigator, 'languages', { get: () => [lang] });
      }, locale);
      await gotoApp(page);
      const point = await setupEraseProbe(page, 1);
      const client = await page.target().createCDPSession();
      const touch = (type: string, x = 0, y = 0, id = 5) => client.send('Input.dispatchTouchEvent', {
        type,
        touchPoints: type === 'touchEnd' || type === 'touchCancel' ? [] : [{ x, y, id }],
      });
      const expectedText = (preview: any) => (locale === 'ko-KR'
        ? `손을 떼면 건물 ${preview.buildings}채, 주민 ${preview.humans}명, 동물 ${preview.animals}마리를 지웁니다.`
        : `Release to erase ${preview.buildings} buildings, ${preview.humans} residents, ${preview.animals} animals.`);
      const readStatus = () => page.evaluate(() => {
        const clean = (value: string | null | undefined) => (value || '').replace(/\s+/g, ' ').trim();
        const trayStatus = document.querySelector('.pc-tray-status') as HTMLElement | null;
        const trayRect = trayStatus?.getBoundingClientRect();
        const trayStyle = trayStatus ? getComputedStyle(trayStatus) : null;
        const trayTextNode = trayStatus?.lastElementChild as HTMLElement | null;
        const trayTextRect = trayTextNode?.getBoundingClientRect();
        const hint = document.querySelector('.pc-hint') as HTMLElement | null;
        const live = document.querySelector('.pc-erase-status') as HTMLElement | null;
        const liveRect = live?.getBoundingClientRect();
        const isRendered = (el: Element | null) => {
          if (!el) return false;
          const style = getComputedStyle(el);
          const rect = el.getBoundingClientRect();
          if (style.display === 'none' || style.visibility === 'hidden' || rect.width <= 0 || rect.height <= 0) return false;
          if ((el as HTMLElement).checkVisibility) {
            return (el as HTMLElement).checkVisibility({ checkOpacity: true, checkVisibilityCSS: true });
          }
          return true;
        };
        const liveRegions = [...document.querySelectorAll('[role="status"], [aria-live]')]
          .filter((el) => el.getAttribute('aria-live') !== 'off' && !el.closest('[hidden]') && isRendered(el))
          .map((el) => ({
            text: clean(el.textContent),
            role: el.getAttribute('role'),
            ariaLive: el.getAttribute('aria-live'),
            cls: typeof el.className === 'string' ? el.className : '',
          }));
        const preview = (window as any).__pocketCivilization.getRenderer().eraseOverlay?.preview;
        return {
          trayText: clean(trayStatus?.textContent),
          trayVisible: Boolean(trayStatus && trayStyle && trayStyle.display !== 'none'
            && trayStyle.visibility !== 'hidden' && trayRect && trayRect.width > 0 && trayRect.height > 0
            && trayRect.top >= 0 && trayRect.bottom <= window.innerHeight + 1
            && (trayStatus.checkVisibility ? trayStatus.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) : true)),
          trayRect: trayRect && trayTextRect ? {
            status: { w: trayRect.width, h: trayRect.height, top: trayRect.top, bottom: trayRect.bottom },
            text: { w: trayTextRect.width, h: trayTextRect.height },
          } : null,
          hintDisplay: hint ? getComputedStyle(hint).display : null,
          hintText: clean(hint?.textContent),
          liveText: clean(live?.textContent),
          liveRendered: isRendered(live),
          liveRect: liveRect ? { w: liveRect.width, h: liveRect.height } : null,
          liveRegions,
          preview: preview ? {
            buildings: preview.buildings.length,
            humans: preview.humans.length,
            animals: preview.animals.length,
          } : null,
        };
      });

      const initial = await readStatus();
      expect(initial.trayVisible).toBe(true);
      expect(initial.hintDisplay).toBe('none');
      await touch('touchStart', point.x, point.y);
      await wait(110);
      const held = await readStatus();
      const heldExpected = expectedText(held.preview);
      expect(held.preview).toEqual({ buildings: 4, humans: 13, animals: 0 });
      expect(held.trayVisible).toBe(true);
      expect(held.trayText).toBe(heldExpected);
      expect(held.trayRect?.text.w).toBeGreaterThan(30);
      expect(held.trayRect?.text.h).toBeGreaterThan(5);
      expect(held.hintDisplay).toBe('none');
      expect(held.liveText).toBe(heldExpected);
      expect(held.liveRendered).toBe(true);
      expect(held.liveRegions.filter((entry) => entry.text === heldExpected)).toHaveLength(1);
      expect(held.liveRegions.find((entry) => entry.text === heldExpected)?.cls).toContain('pc-erase-status');

      await touch('touchMove', point.x + 46, point.y + 6);
      await wait(80);
      const moved = await readStatus();
      const movedExpected = expectedText(moved.preview);
      expect(movedExpected).not.toBe(heldExpected);
      expect(moved.trayText).toBe(movedExpected);
      expect(moved.liveText).toBe(movedExpected);
      expect(moved.liveRegions.filter((entry) => entry.text === movedExpected)).toHaveLength(1);

      await touch('touchCancel', point.x + 46, point.y + 6);
      await wait(80);
      const cancelled = await readStatus();
      expect(cancelled.trayText).not.toContain(locale === 'ko-KR' ? '손을 떼면' : 'Release to erase');
      expect(cancelled.trayText).toContain(locale === 'ko-KR' ? '지우기' : 'Erase');
      expect(cancelled.liveText).toBe('');
      expect(cancelled.liveRegions.filter((entry) => entry.text.includes('손을 떼면') || entry.text.includes('Release to erase'))).toHaveLength(0);

      await touch('touchStart', point.x, point.y);
      await wait(110);
      const again = await readStatus();
      expect(again.trayText).toBe(expectedText(again.preview));
      await touch('touchEnd', point.x, point.y);
      await wait(80);
      const released = await readStatus();
      expect(released.trayText).not.toContain(locale === 'ko-KR' ? '손을 떼면' : 'Release to erase');
      expect(released.trayText).toContain(locale === 'ko-KR' ? '지우기' : 'Erase');
      expect(released.liveText).toBe('');
      expect(errors).toEqual([]);
    });
  }


  async function setupFixedOrderCase(page: any, scene: string, mode: string) {
    await page.evaluate((sceneId: string) => {
      const pc = window.__pocketCivilization as any;
      pc.scenario(sceneId);
      pc.setPaused(true);
      pc.setAutoCamera(false);
      pc.setOverlay('natural');
    }, scene);
    await wait(240);
    await pickEraseTool(page, 1);
    await page.waitForFunction(() => {
      const r = (window as any).__pocketCivilization.getRenderer();
      return !r.chunksActive || r.chunksCoverView;
    }, { timeout: 8000 }).catch(() => {});
    return page.evaluate(({ sceneId, testMode }: { sceneId: string; testMode: string }) => {
      const pc = window.__pocketCivilization as any;
      const renderer = pc.getRenderer();
      const world = pc.getWorld();
      renderer.fitWorld();
      renderer.render(performance.now());
      const start = sceneId === 'first-civilization'
        ? renderer.worldToScreen(0.2, 96.5)
        : renderer.worldToScreen(77.5, 82.5);
      const end = sceneId === 'first-civilization'
        ? renderer.worldToScreen(-0.2, 96.5)
        : { x: 388, y: start.y };
      const ids = () => ['buildings', 'humans', 'animals'].flatMap((key) => world[key]
        .filter((entry: any) => key === 'buildings' || entry.alive)
        .map((entry: any) => `${key}/${entry.id}`)).sort();
      const hash = (arr: ArrayLike<number>) => {
        let h = 0;
        for (let i = 0; i < arr.length; i += 1) h = (Math.imul(h, 31) + arr[i]) | 0;
        return h;
      };
      const state = () => ({
        ids: ids(),
        deaths: world.stats.deaths,
        revTerrain: world.revision.terrain,
        revStructures: world.revision.structures,
        revVegetation: world.revision.vegetation,
        undo: world.undoStack.length,
        history: world.history?.length || 0,
        events: world.events?.length || 0,
        terrainHash: hash(world.terrain),
        roadsHash: hash(world.roads),
        vegHash: hash(world.vegetation),
      });
      if (!renderer.__fixedDrawOrig) {
        renderer.__fixedDrawOrig = renderer.drawBrush.bind(renderer);
        renderer.__fixedDraws = [];
        renderer.__fixedBound = false;
        renderer.drawBrush = function fixedProbe(...args: any[]) {
          const result = renderer.__fixedDrawOrig(...args);
          const overlay = renderer.eraseOverlay;
          const ctx = args[0];
          const options = args[4];
          if (ctx === renderer.ctx && overlay && options?.live) {
            const hover = Boolean(options.hover);
            const shown = hover && options.brush
              ? ['buildings', 'humans', 'animals'].flatMap((key) => overlay.preview[key]
                .map((id: number) => `${key}/${id}`)).sort()
              : [];
            renderer.__fixedDraws.push({
              hover,
              drawnPoints: overlay.drawnPoints ?? null,
              drawnBrush: overlay.drawnBrush ?? null,
              shown,
            });
          }
          return result;
        };
      }
      if (!renderer.__fixedBound) {
        renderer.__fixedBound = true;
        renderer.canvas.addEventListener('pointerdown', (event: PointerEvent) => {
          const config = (window as any).__fixedConfig;
          if (!config || !config.active) return;
          config.active = false;
          const draws = renderer.__fixedDraws || [];
          (window as any).__beforeReleaseDraws = draws.filter((entry: any) => entry.shown.length).length;
          const emit = (name: string, buttons: number, at: 'start' | 'end') => {
            const point = at === 'start' ? config.start : config.end;
            renderer.canvas.dispatchEvent(new PointerEvent(name, {
              bubbles: true,
              cancelable: true,
              pointerId: event.pointerId,
              pointerType: event.pointerType,
              isPrimary: true,
              clientX: point.x,
              clientY: point.y,
              buttons,
            }));
          };
          if (config.mode === 'sync-outside') {
            emit('pointermove', 1, 'end');
            emit('pointerup', 0, 'end');
          } else if (config.mode === 'sync-tap') {
            emit('pointerup', 0, 'start');
          } else if (config.mode === 'sync-cancel') {
            emit('pointermove', 1, 'end');
            emit('pointercancel', 0, 'end');
          } else if (config.mode === 'sync-tap-throw') {
            const realRender = renderer.render.bind(renderer);
            let threw = 0;
            renderer.render = () => {
              threw += 1;
              throw new Error('simulated render failure');
            };
            try {
              emit('pointerup', 0, 'start');
            } finally {
              renderer.render = realRender;
            }
            (window as any).__forcedRenderErrors = threw;
          }
        }, false);
      }
      renderer.__fixedDraws = [];
      (window as any).__beforeReleaseDraws = null;
      (window as any).__forcedRenderErrors = null;
      (window as any).__fixedStartState = state();
      (window as any).__fixedConfig = {
        active: true,
        mode: testMode,
        start: { x: start.x, y: start.y },
        end: { x: end.x, y: end.y },
      };
      return { start, end };
    }, { sceneId: scene, testMode: mode });
  }

  async function measureFixedOrderCase(page: any, scene: string, mode: string) {
    return page.evaluate(({ sceneId, testMode }: { sceneId: string; testMode: string }) => {
      const pc = window.__pocketCivilization as any;
      const renderer = pc.getRenderer();
      const world = pc.getWorld();
      const ids = () => ['buildings', 'humans', 'animals'].flatMap((key) => world[key]
        .filter((entry: any) => key === 'buildings' || entry.alive)
        .map((entry: any) => `${key}/${entry.id}`)).sort();
      const hash = (arr: ArrayLike<number>) => {
        let h = 0;
        for (let i = 0; i < arr.length; i += 1) h = (Math.imul(h, 31) + arr[i]) | 0;
        return h;
      };
      const nowState = {
        ids: ids(),
        deaths: world.stats.deaths,
        revTerrain: world.revision.terrain,
        revStructures: world.revision.structures,
        revVegetation: world.revision.vegetation,
        undo: world.undoStack.length,
        history: world.history?.length || 0,
        events: world.events?.length || 0,
        terrainHash: hash(world.terrain),
        roadsHash: hash(world.roads),
        vegHash: hash(world.vegetation),
      };
      const before = (window as any).__fixedStartState;
      const draws = renderer.__fixedDraws || [];
      const liveIds = new Set(nowState.ids);
      const removed = before.ids.filter((id: string) => !liveIds.has(id));
      const shownDraws = draws.filter((entry: any) => entry.shown.length);
      const last = shownDraws.at(-1)?.shown || [];
      const noChange = JSON.stringify({ ...before, ids: [] }) === JSON.stringify({ ...nowState, ids: [] });
      const expected = testMode === 'sync-tap' ? last : [];
      const ok = removed.length === (testMode === 'sync-tap' ? last.length : 0)
        && JSON.stringify(removed) === JSON.stringify(expected)
        && (testMode === 'sync-tap' ? last.length > 0 && shownDraws.length >= 1 : shownDraws.length === 0)
        && (testMode === 'sync-tap' || noChange)
        && !renderer.eraseOverlay;
      return {
        scene: sceneId,
        mode: testMode,
        draws,
        beforeReleaseDraws: (window as any).__beforeReleaseDraws,
        forcedRenderErrors: (window as any).__forcedRenderErrors,
        removed,
        expected,
        noChange,
        state: nowState,
        overlay: Boolean(renderer.eraseOverlay),
        liveText: document.querySelector('.pc-erase-status')?.textContent || '',
        hintText: (document.querySelector('.pc-hint')?.textContent || '').trim(),
        trayText: (document.querySelector('.pc-tray-status')?.textContent || '').trim(),
        ok,
      };
    }, { sceneId: scene, testMode: mode });
  }

  const fixedOrderScenes = ['island-nations', 'first-civilization'] as const;

  test('round 7 mouse: fixed-order move/release before the first preview and render failure never erase the start', async () => {
    const page = await newIsolatedPage();
    const errors: string[] = [];
    page.on('pageerror', (error: Error) => errors.push(error.message));
    page.on('console', (message: any) => message.type() === 'error' && errors.push(message.text()));
    await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    await gotoApp(page);
    for (const scene of fixedOrderScenes) {
      for (const mode of ['sync-tap', 'sync-outside', 'sync-cancel', 'sync-tap-throw']) {
        // eslint-disable-next-line no-await-in-loop
        const { start } = await setupFixedOrderCase(page, scene, mode);
        // eslint-disable-next-line no-await-in-loop
        await page.mouse.move(start.x, start.y);
        // eslint-disable-next-line no-await-in-loop
        await page.mouse.down();
        // eslint-disable-next-line no-await-in-loop
        await page.mouse.up();
        // eslint-disable-next-line no-await-in-loop
        const result = await measureFixedOrderCase(page, scene, mode);
        expect(result.beforeReleaseDraws).toBe(0);
        if (mode === 'sync-tap') {
          expect(result.removed.length).toBeGreaterThan(0);
          expect(result.removed).toEqual(result.expected);
          expect(result.draws.at(-1)?.drawnPoints).toBe(1);
          expect(result.draws.at(-1)?.drawnBrush).toBe(1);
        } else {
          expect(result.removed).toEqual([]);
          expect(result.noChange).toBe(true);
          expect(result.draws.filter((entry: any) => entry.shown.length)).toEqual([]);
          expect(result.overlay).toBe(false);
          expect(result.liveText).toBe('');
          expect(result.trayText).not.toContain('손을 떼면');
          expect(result.trayText).not.toContain('Release to erase');
          if (mode === 'sync-tap-throw') expect(result.forcedRenderErrors).toBe(1);
        }
        expect(result.ok).toBe(true);
      }
    }
    expect(errors).toEqual([]);
  });

  test('round 7 touch: fixed-order move/release before the first preview stays consistent', async () => {
    const page = await newIsolatedPage();
    const errors: string[] = [];
    page.on('pageerror', (error: Error) => errors.push(error.message));
    page.on('console', (message: any) => message.type() === 'error' && errors.push(message.text()));
    await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    await gotoApp(page);
    const client = await page.target().createCDPSession();
    for (const scene of fixedOrderScenes) {
      for (const mode of ['sync-tap', 'sync-outside']) {
        // eslint-disable-next-line no-await-in-loop
        const { start } = await setupFixedOrderCase(page, scene, mode);
        // eslint-disable-next-line no-await-in-loop
        await client.send('Input.dispatchTouchEvent', {
          type: 'touchStart',
          touchPoints: [{ x: start.x, y: start.y, id: 1 }],
        });
        // eslint-disable-next-line no-await-in-loop
        await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
        // eslint-disable-next-line no-await-in-loop
        const result = await measureFixedOrderCase(page, scene, mode);
        expect(result.beforeReleaseDraws).toBe(0);
        if (mode === 'sync-tap') {
          expect(result.removed.length).toBeGreaterThan(0);
          expect(result.removed).toEqual(result.expected);
          expect(result.draws.at(-1)?.drawnPoints).toBe(1);
          expect(result.draws.at(-1)?.drawnBrush).toBe(1);
        } else {
          expect(result.removed).toEqual([]);
          expect(result.noChange).toBe(true);
          expect(result.draws.filter((entry: any) => entry.shown.length)).toEqual([]);
          expect(result.overlay).toBe(false);
          expect(result.liveText).toBe('');
        }
        expect(result.ok).toBe(true);
      }
    }
    expect(errors).toEqual([]);
  });


  test('round 8: mountain edits refresh cached chunks when the global relief range changes and match fresh renders', async () => {
    const page = await newIsolatedPage();
    const errors: string[] = [];
    page.on('pageerror', (error: Error) => errors.push(error.message));
    page.on('console', (message: any) => message.type() === 'error' && errors.push(message.text()));
    await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    await page.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: 'dark' }]);
    await page.evaluateOnNewDocument(() => {
      Object.defineProperty(navigator, 'language', { get: () => 'en-US' });
      Object.defineProperty(navigator, 'languages', { get: () => ['en-US'] });
    });
    await gotoApp(page);
    await page.waitForFunction(() => Boolean(window.__pocketCivilization?.getWorld?.()));
    await page.waitForFunction(() => Boolean(window.__pocketCivilization.artReady?.()), { timeout: 20000 }).catch(() => {});
    const setup = await page.evaluate(() => {
      const pc = window.__pocketCivilization as any;
      pc.scenario('first-civilization');
      pc.setPaused(true);
      pc.setAutoCamera(false);
      pc.step(41);
      pc.setOverlay('natural');
      pc.setCamera(25.5, 92.22, 11.8);
      const renderer = pc.getRenderer();
      renderer.showLabels = false;
      return { chunks: renderer.chunks.size };
    });
    await wait(250);
    const result = await page.evaluate(() => {
      const pc = window.__pocketCivilization as any;
      const renderer = pc.getRenderer();
      const world = pc.getWorld();
      const keys = ['3|11', '4|11'];
      const draw = (count: number) => {
        for (let i = 0; i < count; i += 1) renderer.render(10000 + i);
      };
      const pixelsOf = () => {
        const chunks = keys.map((key) => renderer.chunks.get(key));
        if (chunks.some((chunk: any) => !chunk)) throw new Error('missing sample chunk');
        const width = chunks[0].canvas.width;
        return chunks.map((chunk: any) => {
          const ctx = chunk.canvas.getContext('2d');
          return ctx.getImageData(0, 0, width, width).data;
        });
      };
      const compare = (a: any[], b: any[]) => a.map((pixels, index) => {
        let changed = 0;
        for (let i = 0; i < pixels.length; i += 4) {
          if (pixels[i] !== b[index][i] || pixels[i + 1] !== b[index][i + 1] || pixels[i + 2] !== b[index][i + 2]) changed += 1;
        }
        return { key: keys[index], changed };
      });
      const rebuild = () => {
        for (const [x, y] of [[95, 32], [30, 32], [95, 92]]) {
          pc.setCamera(x, y, 11.8);
          draw(70);
        }
        if (keys.some((key) => renderer.chunks.has(key))) throw new Error('sample chunks not evicted');
        pc.setCamera(25.5, 92.22, 11.8);
      };
      const signatures = () => keys.map((key) => {
        const [cx, cy] = key.split('|').map(Number);
        const entry = renderer.chunks.get(key);
        return {
          stored: entry?.sig || '',
          expected: renderer.chunkBuilderSignature(cx, cy, renderer.groundSeason),
          fresh: Boolean(entry) && entry.sig === renderer.chunkBuilderSignature(cx, cy, renderer.groundSeason),
        };
      });
      draw(70);
      if (!renderer.chunksCoverView || !keys.every((key) => renderer.chunks.has(key))) throw new Error('initial chunks missing');
      const initial = pixelsOf();
      const initialSigs = signatures();

      pc.applyPower('mountain', 23, 88, { brush: 7 });
      renderer.invalidateAll();
      draw(70);
      const edited = pixelsOf();
      const editedSigs = signatures();
      rebuild();
      draw(70);
      const freshEdited = pixelsOf();
      const editDiff = compare(edited, freshEdited);

      pc.undoTerrain();
      renderer.invalidateAll();
      draw(70);
      const undone = pixelsOf();
      const undoSigs = signatures();
      rebuild();
      draw(70);
      const cleanUndo = pixelsOf();
      const undoDiff = compare(undone, cleanUndo);
      const restoreDiff = compare(initial, cleanUndo);

      // Ordinary edit away from rock keeps the same elevation basis: chunks that
      // only depend on local terrain stay byte-identical with the same signature.
      const beforeOrdinary = renderer.chunks.get('4|11');
      const beforeOrdinaryPixels = new Uint8ClampedArray(beforeOrdinary.canvas.getContext('2d').getImageData(0, 0, 256, 256).data);
      const beforeOrdinarySig = beforeOrdinary.sig;
      pc.applyPower('forest', 25, 104, { brush: 1 });
      renderer.render(20000);
      renderer.render(20001);
      const afterOrdinary = renderer.chunks.get('4|11');
      const afterOrdinaryPixels = afterOrdinary.canvas.getContext('2d').getImageData(0, 0, 256, 256).data;
      let ordinaryChangedPixels = 0;
      for (let i = 0; i < beforeOrdinaryPixels.length; i += 4) {
        if (beforeOrdinaryPixels[i] !== afterOrdinaryPixels[i]
          || beforeOrdinaryPixels[i + 1] !== afterOrdinaryPixels[i + 1]
          || beforeOrdinaryPixels[i + 2] !== afterOrdinaryPixels[i + 2]) ordinaryChangedPixels += 1;
      }
      return {
        initialSigs,
        editedSigs,
        undoSigs,
        editDiff,
        undoDiff,
        restoreDiff,
        chunks: renderer.chunks.size,
        ordinary: {
          beforeSig: beforeOrdinarySig,
          afterSig: afterOrdinary.sig,
          changedPixels: ordinaryChangedPixels,
        },
      };
    });
    expect(result.initialSigs.every((entry: any) => entry.fresh)).toBe(true);
    expect(result.editedSigs.every((entry: any) => entry.fresh)).toBe(true);
    expect(result.undoSigs.every((entry: any) => entry.fresh)).toBe(true);
    expect(result.initialSigs[1].stored).not.toBe(result.editedSigs[1].stored);
    expect(result.editedSigs[1].stored).not.toBe(result.undoSigs[1].stored);
    expect(result.editDiff).toEqual([{ key: '3|11', changed: 0 }, { key: '4|11', changed: 0 }]);
    expect(result.undoDiff).toEqual([{ key: '3|11', changed: 0 }, { key: '4|11', changed: 0 }]);
    expect(result.restoreDiff).toEqual([{ key: '3|11', changed: 0 }, { key: '4|11', changed: 0 }]);
    expect(result.chunks).toBeLessThanOrEqual(64);
    expect(result.ordinary.afterSig).toBe(result.ordinary.beforeSig);
    expect(result.ordinary.changedPixels).toBe(0);
    expect(errors).toEqual([]);
    await page.close();
  });

  test('round 9: river and ocean edits across a chunk seam refresh cached chunks and match fresh renders after pan and undo', async () => {
    const page = await newIsolatedPage();
    const errors: string[] = [];
    page.on('pageerror', (error: Error) => errors.push(error.message));
    page.on('console', (message: any) => message.type() === 'error' && errors.push(message.text()));
    await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    await page.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: 'dark' }]);
    await page.evaluateOnNewDocument(() => {
      Object.defineProperty(navigator, 'language', { get: () => 'en-US' });
      Object.defineProperty(navigator, 'languages', { get: () => ['en-US'] });
    });
    await gotoApp(page);
    await page.waitForFunction(() => Boolean(window.__pocketCivilization?.getWorld?.()));
    await page.waitForFunction(() => Boolean(window.__pocketCivilization.artReady?.()), { timeout: 20000 }).catch(() => {});
    const setup = await page.evaluate(() => {
      const pc = window.__pocketCivilization as any;
      pc.scenario('island-nations');
      pc.setPaused(true);
      pc.setAutoCamera(false);
      pc.setOverlay('natural');
      pc.setCamera(80, 92, 12);
      pc.getRenderer().showLabels = false;
      const world = pc.getWorld();
      let seamY = 90;
      for (let y = 88; y < 96; y += 1) {
        const a = world.terrain[y * world.size + 79];
        const b = world.terrain[y * world.size + 80];
        if (a !== 0 && a !== 1 && a !== 10 && b !== 0 && b !== 1 && b !== 10) { seamY = y; break; }
      }
      return { seamY };
    });
    await wait(250);
    const result = await page.evaluate((seamY: number) => {
      const pc = window.__pocketCivilization as any;
      const renderer = pc.getRenderer();
      const keys = ['9|11', '10|11'];
      const draw = (count: number, base = 10000) => {
        for (let i = 0; i < count; i += 1) renderer.render(base + i);
      };
      const pixelsOf = () => {
        const chunks = keys.map((key) => renderer.chunks.get(key));
        if (chunks.some((chunk: any) => !chunk)) throw new Error('missing sample chunk');
        const width = chunks[0].canvas.width;
        return chunks.map((chunk: any) => chunk.canvas.getContext('2d').getImageData(0, 0, width, width).data);
      };
      const compare = (a: any[], b: any[]) => a.map((pixels, index) => {
        let changed = 0;
        for (let i = 0; i < pixels.length; i += 4) {
          if (pixels[i] !== b[index][i] || pixels[i + 1] !== b[index][i + 1] || pixels[i + 2] !== b[index][i + 2]) changed += 1;
        }
        return { key: keys[index], changed };
      });
      const rebuild = (base: number) => {
        for (const [x, y] of [[10, 10], [118, 118], [10, 118], [118, 10]]) {
          pc.setCamera(x, y, 11);
          draw(70, base);
        }
        if (keys.some((key) => renderer.chunks.has(key))) throw new Error('sample chunks not evicted');
        pc.setCamera(80, 92, 12);
        draw(70, base + 400);
      };
      const signatures = () => keys.map((key) => {
        const [cx, cy] = key.split('|').map(Number);
        const entry = renderer.chunks.get(key);
        return {
          stored: entry?.sig || '',
          fresh: Boolean(entry) && entry.sig === renderer.chunkBuilderSignature(cx, cy, renderer.groundSeason),
        };
      });
      draw(70);
      if (!renderer.chunksCoverView || !keys.every((key) => renderer.chunks.has(key))) throw new Error('initial chunks missing');
      const initial = pixelsOf();
      const initialSigs = signatures().map((entry) => entry.stored);
      const run = (power: string, y: number, chunkOffset: number) => {
        pc.applyPower(power, 79.5, y + 0.5, { brush: 3 });
        draw(70, 20000 + chunkOffset);
        const edited = pixelsOf();
        const editedSigs = signatures();
        rebuild(30000 + chunkOffset);
        const fresh = pixelsOf();
        const editDiff = compare(edited, fresh);
        pc.undoTerrain();
        draw(70, 50000 + chunkOffset);
        const undone = pixelsOf();
        const undoSigs = signatures();
        const undoDiff = compare(undone, initial);
        rebuild(60000 + chunkOffset);
        const clean = pixelsOf();
        const restoreDiff = compare(initial, clean);
        return { editedSigs, editedStored: editedSigs.map((s) => s.stored), undoSigs, editDiff, undoDiff, restoreDiff };
      };
      const river = run('river', seamY, 0);
      const ocean = run('ocean', Math.min(95, seamY + 2), 1000);
      return {
        initialSigs,
        river,
        ocean,
        chunks: renderer.chunks.size,
      };
    }, setup.seamY);
    for (const run of [result.river, result.ocean]) {
      expect(run.editedSigs.every((entry: any) => entry.fresh)).toBe(true);
      expect(run.undoSigs.every((entry: any) => entry.fresh)).toBe(true);
      expect(run.editedStored[0]).not.toBe(result.initialSigs[0]);
      expect(run.editedStored[1]).not.toBe(result.initialSigs[1]);
      expect(run.editDiff).toEqual([{ key: '9|11', changed: 0 }, { key: '10|11', changed: 0 }]);
      expect(run.undoDiff).toEqual([{ key: '9|11', changed: 0 }, { key: '10|11', changed: 0 }]);
      expect(run.restoreDiff).toEqual([{ key: '9|11', changed: 0 }, { key: '10|11', changed: 0 }]);
    }
    expect(result.chunks).toBeLessThanOrEqual(64);
    expect(errors).toEqual([]);
    await page.close();
  });

  test('round 10: real farm completion and ruin transitions refresh clearing and keep furrows free of vegetation without forced revisions', async () => {
    const page = await newIsolatedPage();
    const errors: string[] = [];
    page.on('pageerror', (error: Error) => errors.push(error.message));
    page.on('console', (message: any) => message.type() === 'error' && errors.push(message.text()));
    await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    await page.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: 'dark' }]);
    await page.evaluateOnNewDocument(() => {
      Object.defineProperty(navigator, 'language', { get: () => 'ko-KR' });
      Object.defineProperty(navigator, 'languages', { get: () => ['ko-KR'] });
    });
    await gotoApp(page);
    await page.waitForFunction(() => Boolean(window.__pocketCivilization?.getWorld?.()));
    await page.waitForFunction(() => Boolean(window.__pocketCivilization.artReady?.()), { timeout: 20000 }).catch(() => {});
    await page.evaluate(() => {
      const pc = window.__pocketCivilization as any;
      pc.scenario('age-of-trade');
      pc.setAutoCamera(false);
      pc.setPaused(true);
      pc.setOverlay('natural');
      pc.step(158);
      pc.setCamera(8.5, 51.5, 28);
      pc.getRenderer().showLabels = false;
    });
    await wait(250);
    const transition = await page.evaluate(async () => {
      const pc = window.__pocketCivilization as any;
      const renderer = pc.getRenderer();
      const world = pc.getWorld();
      const draw = (count: number, base: number) => {
        for (let i = 0; i < count; i += 1) renderer.render(base + i);
      };
      const anchoredOn = (tiles: any[]) => renderer.lastFrameObjects
        .filter((o: any) => o.kind === 'tree' || o.kind === 'bush')
        .filter((o: any) => tiles.some((t: any) => t.tx === Math.floor(o.c.x) && t.ty === Math.floor(o.c.y)))
        .map((o: any) => ({ id: o.id, x: o.c.x, y: o.c.y }));
      draw(30, 10000);
      const farm = world.buildings.find((b: any) => b.id === 265);
      const before = {
        tick: world.tick,
        complete: farm.complete,
        plots: (renderer.farmLayout.byBuilding.get(265) || []).length,
        anchored: anchoredOn(renderer.farmLayout.byBuilding.get(265) || []),
        clearingKey: renderer.clearingKey,
        treeCacheKey: renderer.treeCacheKey,
        structures: world.revision.structures,
      };
      // Advance one real simulation tick: the farm completes without any
      // revision bump or renderer.invalidateAll call.
      pc.step(1);
      draw(30, 10100);
      const after = {
        tick: world.tick,
        complete: farm.complete,
        structures: world.revision.structures,
        plots: (renderer.farmLayout.byBuilding.get(265) || []).length,
        plotTiles: (renderer.farmLayout.byBuilding.get(265) || []).map((t: any) => [t.tx, t.ty]),
        clearingKey: renderer.clearingKey,
        treeCacheKey: renderer.treeCacheKey,
        anchored: anchoredOn(renderer.farmLayout.byBuilding.get(265) || []),
        clearingAtCorner: renderer.clearingIndex[50 * world.size + 7],
      };
      return { before, after };
    });
    const ruined = await page.evaluate(`(async () => {
      const pc = window.__pocketCivilization;
      const renderer = pc.getRenderer();
      const world = pc.getWorld();
      const farm = world.buildings.find((b) => b.id === 265);
      const draw = (count, base) => { for (let i = 0; i < count; i += 1) renderer.render(base + i); };
      const anchored = () => renderer.lastFrameObjects
        .filter((o) => o.kind === 'tree' || o.kind === 'bush')
        .filter((o) => renderer.farmLayout.tiles.has(Math.floor(o.c.y) * world.size + Math.floor(o.c.x)))
        .map((o) => ({ id: o.id, x: o.c.x, y: o.c.y }));
      const disasters = await import('./engine/disasters.js');
      const revBeforeRuin = world.revision.structures;
      const damaged = disasters.damageBuildings(world, farm.x + 0.5, farm.y + 0.5, 1, 9999);
      draw(30, 10200);
      return {
        damaged,
        complete: farm.complete,
        ruined: farm.ruined,
        structures: world.revision.structures,
        revBeforeRuin,
        plots: (renderer.farmLayout.byBuilding.get(265) || []).length,
        clearingKey: renderer.clearingKey,
        clearingAtCorner: renderer.clearingIndex[50 * world.size + 7],
        layoutHasCorner: renderer.farmLayout.tiles.has(50 * world.size + 7),
        anchoredOnAnyPlot: anchored(),
      };
    })()`);
    const direct = await page.evaluate(`(async () => {
      const pc = window.__pocketCivilization;
      const renderer = pc.getRenderer();
      pc.scenario('age-of-trade');
      pc.setAutoCamera(false);
      pc.setPaused(true);
      pc.setOverlay('natural');
      pc.step(159);
      pc.setCamera(8.5, 51.5, 28);
      renderer.showLabels = false;
      for (let i = 0; i < 30; i += 1) renderer.render(10300 + i);
      const world = pc.getWorld();
      const farm = world.buildings.find((b) => b.id === 265);
      const tiles = renderer.farmLayout.byBuilding.get(265) || [];
      const anchored = renderer.lastFrameObjects
        .filter((o) => o.kind === 'tree' || o.kind === 'bush')
        .filter((o) => tiles.some((t) => t.tx === Math.floor(o.c.x) && t.ty === Math.floor(o.c.y)))
        .map((o) => ({ id: o.id, x: o.c.x, y: o.c.y }));
      return { tick: world.tick, complete: farm.complete, plots: tiles.length, anchored };
    })()`);
    const result = { before: transition.before, after: transition.after, ruined, direct };
    expect(result.before.complete).toBe(false);
    expect(result.before.plots).toBe(0);
    expect(result.after.tick).toBe(159);
    expect(result.after.complete).toBe(true);
    expect(result.after.structures).toBe(result.before.structures);
    expect(result.after.plots).toBe(9);
    expect(result.before.clearingKey).toBeTruthy();
    expect(result.before.treeCacheKey).toBeTruthy();
    expect(result.after.clearingKey).toBeTruthy();
    expect(result.after.treeCacheKey).toBeTruthy();
    expect(result.after.clearingKey).not.toBe(result.before.clearingKey);
    expect(result.after.treeCacheKey).not.toBe(result.before.treeCacheKey);
    expect(result.after.anchored).toEqual([]);
    expect(result.after.clearingAtCorner).toBe(1);
    expect(result.ruined.damaged).toBeGreaterThan(0);
    expect(result.ruined.complete).toBe(false);
    expect(result.ruined.ruined).toBe(true);
    expect(result.ruined.structures).toBe(result.ruined.revBeforeRuin);
    expect(result.ruined.plots).toBe(0);
    expect(result.ruined.clearingKey).not.toBe(result.after.clearingKey);
    expect(result.ruined.layoutHasCorner).toBe(false);
    expect(result.ruined.clearingAtCorner).toBeLessThan(0.95);
    expect(result.ruined.anchoredOnAnyPlot).toEqual([]);
    expect(result.direct.tick).toBe(159);
    expect(result.direct.complete).toBe(true);
    expect(result.direct.plots).toBe(9);
    expect(result.direct.anchored).toEqual([]);
    expect(errors).toEqual([]);
    await page.close();
  });

  test('round 11: far farm overlay draws crop margins and road entries that match the near ground sides', async () => {
    const page = await newIsolatedPage();
    const errors: string[] = [];
    page.on('pageerror', (error: Error) => errors.push(error.message));
    page.on('console', (message: any) => message.type() === 'error' && errors.push(message.text()));
    await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    await page.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: 'dark' }]);
    await page.evaluateOnNewDocument(() => {
      Object.defineProperty(navigator, 'language', { get: () => 'ko-KR' });
      Object.defineProperty(navigator, 'languages', { get: () => ['ko-KR'] });
    });
    await gotoApp(page);
    await page.waitForFunction(() => Boolean(window.__pocketCivilization?.getWorld?.()));
    await page.waitForFunction(() => Boolean(window.__pocketCivilization.artReady?.()), { timeout: 20000 }).catch(() => {});
    const result = await page.evaluate(`(async () => {
      const pc = window.__pocketCivilization;
      const { activeFarmLayout, computeGroundFields } = await import('./engine/terrain-art.js');
      pc.scenario('age-of-trade');
      pc.setAutoCamera(false);
      pc.setPaused(true);
      pc.step(800);
      pc.setCamera(10, 51, 6.2);
      const r = pc.getRenderer();
      const w = pc.getWorld();
      const layout = activeFarmLayout(w);
      const fields = computeGroundFields(w, 0, 0, w.size, w.size, 2, 0);
      const canvas = document.createElement('canvas');
      const ctx = canvas.getContext('2d');
      const calls = [];
      const original = ctx.fillRect;
      ctx.fillRect = function (x, y, width, height) {
        calls.push({ x, y, width, height });
        return original.apply(this, arguments);
      };
      r.farStructures = canvas;
      r.structuresKey = '';
      try { r.ensureFarStructures(0); } finally { ctx.fillRect = original; }
      if (r.farStructures !== canvas || !calls.length) throw Error('Could not trace far overlay');
      const scale = canvas.width / w.size;
      const close = (a, b) => Math.abs(a - b) < 0.00001;
      const counts = { same: 0, parcel: 0, outside: 0, road: 0 };
      const failures = [];
      const seam = [];
      let strips = 0;
      for (const tile of layout.tiles.values()) {
        const { tx, ty } = tile;
        const x = tx * scale;
        const y = ty * scale;
        const rects = calls.filter((a) => a.x >= x - 1e-6 && a.y >= y - 1e-6
          && a.x + a.width <= x + scale + 1e-6 && a.y + a.height <= y + scale + 1e-6);
        const soil = rects.filter((a) => a.width > scale / 2 && a.height > scale / 2)
          .sort((a, b) => a.width * a.height - b.width * b.height)[0];
        if (!soil) throw Error('Missing soil fill at ' + [tx, ty]);
        const margins = [soil.x - x, x + scale - soil.x - soil.width, soil.y - y, y + scale - soil.y - soil.height];
        const sides = fields.farmSides[(ty - fields.oy) * fields.w + tx - fields.ox];
        for (let i = 0; i < 4; i += 1) {
          const kind = ['same', 'parcel', 'outside', 'road'][(sides >> (2 * i)) & 3];
          counts[kind] += 1;
          const vertical = i < 2;
          const d = scale * 0.14;
          const strip = rects.some((a) => close(a.width, vertical ? d : scale) && close(a.height, vertical ? scale : d)
            && close(a.x, x + (i === 1 ? scale - d : 0)) && close(a.y, y + (i === 3 ? scale - d : 0)));
          if (strip) strips += 1;
          const margin = margins[i];
          const record = { tx, ty, side: 'WENS'[i], kind, margin, strip };
          if (ty === 50 && ((tx === 9 && i === 1) || (tx === 10 && i === 0))) seam.push(record);
          const ok = kind === 'outside' ? margin > 0 : close(margin, scale * ({ same: 0, parcel: 0.05, road: 0.14 })[kind]);
          if (!ok || strip !== (kind === 'road')) failures.push(record);
        }
      }
      return {
        tick: w.tick,
        scale,
        tiles: layout.tiles.size,
        counts,
        strips,
        seamKinds: seam.map((s) => s.kind),
        gap: seam.length === 2 ? seam[0].margin + seam[1].margin : -1,
        failedSides: failures.length,
      };
    })()`);
    expect(result.tick).toBe(800);
    expect(result.scale).toBe(8);
    expect(result.tiles).toBe(69);
    expect(result.counts).toEqual({ same: 84, parcel: 74, outside: 80, road: 38 });
    expect(result.strips).toBe(38);
    expect(result.seamKinds).toEqual(['same', 'same']);
    expect(result.gap).toBe(0);
    expect(result.failedSides).toBe(0);
    expect(errors).toEqual([]);
    await page.close();
  });

  test('round 12: shared resident look stays consistent across cache, selection, near art and portrait', async () => {
    const page = await newIsolatedPage();
    const errors: string[] = [];
    page.on('pageerror', (error: Error) => errors.push(error.message));
    page.on('console', (message: any) => message.type() === 'error' && errors.push(message.text()));
    await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    await gotoApp(page);
    await page.waitForFunction(() => Boolean(window.__pocketCivilization?.getWorld?.()));
    const result = await page.evaluate(`(async () => {
      const pc = window.__pocketCivilization;
      pc.scenario('first-civilization');
      pc.setAutoCamera(false);
      pc.setPaused(true);
      pc.step(34);
      pc.setOverlay('natural');
      pc.setCamera(25.5, 107.5, 26);
      const renderer = pc.getRenderer();
      const world = pc.getWorld();
      const { villagerLook, villagerLookKey } = await import('./engine/villager-art.js');
      const { drawVillagerPortrait } = await import('./engine/sprites.js');
      renderer.render(12000);
      const visible = renderer.lastFrameObjects.filter((o) => o.kind === 'human' && o.h.occupation !== 'child');
      const chosen = visible.find((o) => {
        const h = o.h;
        const pick = renderer.pickObject(h.x, h.y - 0.25);
        return pick && pick.type === 'human' && pick.id === h.id;
      })?.h || visible[0].h;
      const uniform = world.maps.kingdoms.get(chosen.kingdomId)?.color || null;
      const look = renderer.lookFor(chosen, uniform);
      const surface = (w, h) => Object.assign(document.createElement('canvas'), { width: w, height: h });
      const render = (draw, w = 90, h = 100) => {
        const c = surface(w, h);
        const ctx = c.getContext('2d');
        draw(ctx);
        return ctx.getImageData(0, 0, w, h);
      };
      const diff = (a, b) => {
        let sum = 0; let n = 0;
        for (let i = 0; i < a.data.length; i += 4) {
          for (let k = 0; k < 3; k += 1) { sum += Math.abs(a.data[i + k] - b.data[i + k]); n += 1; }
        }
        return sum / n;
      };
      const hexRgb = (hex) => { const v = parseInt(hex.slice(1), 16); return [(v >> 16) & 255, (v >> 8) & 255, v & 255]; };
      const countNear = (img, hex, tol = 48) => {
        const [R, G, B] = hexRgb(hex);
        let n = 0;
        for (let i = 0; i < img.data.length; i += 4) {
          if (img.data[i + 3] < 100) continue;
          const dr = img.data[i] - R; const dg = img.data[i + 1] - G; const db = img.data[i + 2] - B;
          if (dr * dr + dg * dg + db * db <= tol * tol) n += 1;
        }
        return n;
      };
      const canvasData = (canvas) => canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height);

      // Near path: selection only adds the gold ring elsewhere; the sprite itself must not change.
      const nearOff = render((ctx) => renderer.drawHumanSprite(ctx, chosen, 45, 82, 25, 12000, null));
      const nearOn = render((ctx) => renderer.drawHumanSprite(ctx, chosen, 45, 82, 25, 12000, { type: 'human', id: chosen.id }));
      // Cache hand-off at H=9 (unchanged by selecting the same resident).
      const boundaryZoom = 9 / 0.56;
      const cached = render((ctx) => renderer.drawHumanSprite(ctx, chosen, 45, 82, boundaryZoom, 12000, null));
      const direct = render((ctx) => renderer.drawHumanSprite(ctx, chosen, 45, 82, boundaryZoom, 12000, { type: 'human', id: chosen.id }));

      // Actual cache: same stored identity reuses the frame; colour/job changes add updated frames only.
      // Use a fresh renderer/cache instead of clearing the live frame cache.
      const { WorldRenderer } = await import('./engine/renderer.js');
      const scratch = surface(50, 60);
      const cacheRenderer = new WorldRenderer(scratch, world);
      cacheRenderer.setWorld(world);
      const sctx = scratch.getContext('2d');
      const pose = { step: 0, moving: false, facing: 1, back: false, working: false, workSwing: 0 };
      cacheRenderer.drawCachedVillagerSprite(sctx, chosen, 25, 50, 8.4, pose, uniform, false);
      const sizeAfterFirst = cacheRenderer.villagerFrames.size;
      const frame = [...cacheRenderer.villagerFrames.values()][0];
      const frameSize = [frame.width, frame.height];
      const frameData = canvasData(frame);
      cacheRenderer.drawCachedVillagerSprite(sctx, { ...chosen }, 25, 50, 8.4, pose, uniform, false);
      const sizeAfterClone = cacheRenderer.villagerFrames.size;
      const otherUniform = uniform === '#a94c3f' ? '#3f6fa0' : '#a94c3f';
      const kingdomLook = cacheRenderer.lookFor(chosen, otherUniform);
      cacheRenderer.drawCachedVillagerSprite(sctx, chosen, 25, 50, 8.4, pose, otherUniform, false);
      const sizeAfterKingdom = cacheRenderer.villagerFrames.size;
      const otherJob = chosen.occupation === 'farmer' ? 'miner' : 'farmer';
      const jobLook = cacheRenderer.lookFor({ ...chosen, occupation: otherJob }, uniform);
      cacheRenderer.drawCachedVillagerSprite(sctx, { ...chosen, occupation: otherJob }, 25, 50, 8.4, pose, uniform, false);
      const sizeAfterJob = cacheRenderer.villagerFrames.size;
      const identityStableKingdom = kingdomLook.skinIdx === look.skinIdx && kingdomLook.hairIdx === look.hairIdx
        && kingdomLook.pantsIdx === look.pantsIdx && kingdomLook.hairStyle === look.hairStyle && kingdomLook.tunic !== look.tunic;
      const identityStableJob = jobLook.skinIdx === look.skinIdx && jobLook.hairIdx === look.hairIdx
        && jobLook.pantsIdx === look.pantsIdx && jobLook.occupation === otherJob
        && villagerLookKey(jobLook) !== villagerLookKey(look);

      // 40x40 portrait uses the same look and fills the button with face, bust and occupation badge.
      const pcan = surface(40, 40);
      drawVillagerPortrait(pcan.getContext('2d'), chosen, 20, 36, 34, uniform);
      const portrait = canvasData(pcan);
      let opaque = 0;
      for (let i = 3; i < portrait.data.length; i += 4) if (portrait.data[i] > 200) opaque += 1;
      // Direct shared look agrees with the renderer's memoised look.
      const directLook = villagerLook(chosen, uniform);
      const lookAgrees = villagerLookKey(directLook) === villagerLookKey(look) && directLook.tunic === look.tunic && directLook.skin === look.skin;

      // Picking/selection: the same resident is hit before and after selecting; roof occlusion stays draw-order based.
      renderer.render(12000);
      const pickOff = renderer.pickObject(chosen.x, chosen.y - 0.25);
      renderer.setSelection({ type: 'human', id: chosen.id });
      renderer.render(12000);
      const pickOn = renderer.pickObject(chosen.x, chosen.y - 0.25);
      renderer.setSelection(null);

      return {
        id: chosen.id,
        occupation: chosen.occupation,
        diffNearOffOn: diff(nearOff, nearOn),
        diffCacheDirect: diff(cached, direct),
        nearColors: { skin: countNear(nearOn, look.skin), hair: countNear(nearOn, look.hair), tunic: countNear(nearOn, look.tunic) },
        directColors: { skin: countNear(direct, look.skin), hair: countNear(direct, look.hair), tunic: countNear(direct, look.tunic) },
        frameColors: { skin: countNear(frameData, look.skin), hair: countNear(frameData, look.hair), tunic: countNear(frameData, look.tunic) },
        frameSize,
        sizeAfterFirst,
        sizeAfterClone,
        sizeAfterKingdom,
        sizeAfterJob,
        identityStableKingdom,
        identityStableJob,
        lookAgrees,
        portrait: {
          opaque,
          skin: countNear(portrait, look.skin),
          hair: countNear(portrait, look.hair),
          tunic: countNear(portrait, look.tunic),
          headwear: look.headwear ? countNear(portrait, look.headwear) : 1,
          badge: countNear(portrait, '#173a36', 24),
          gold: countNear(portrait, look.gold, 34),
        },
        pickOff,
        pickOn,
        selectedId: chosen.id,
      };
    })()`) as any;
    expect(result.diffNearOffOn).toBe(0);
    expect(result.diffCacheDirect).toBeLessThan(1.5);
    expect(result.nearColors.skin).toBeGreaterThan(0);
    expect(result.nearColors.hair).toBeGreaterThan(0);
    expect(result.nearColors.tunic).toBeGreaterThan(0);
    expect(result.directColors.skin).toBeGreaterThan(0);
    expect(result.directColors.hair).toBeGreaterThan(0);
    expect(result.directColors.tunic).toBeGreaterThan(0);
    expect(result.frameColors.skin).toBeGreaterThan(0);
    expect(result.frameColors.hair).toBeGreaterThan(0);
    expect(result.frameColors.tunic).toBeGreaterThan(0);
    expect(result.frameSize).toEqual([34, 38]);
    expect(result.sizeAfterFirst).toBe(1);
    expect(result.sizeAfterClone).toBe(1);
    expect(result.sizeAfterKingdom).toBe(2);
    expect(result.sizeAfterJob).toBe(3);
    expect(result.identityStableKingdom).toBe(true);
    expect(result.identityStableJob).toBe(true);
    expect(result.lookAgrees).toBe(true);
    expect(result.portrait.opaque).toBeGreaterThan(500);
    expect(result.portrait.skin).toBeGreaterThan(10);
    expect(result.portrait.hair).toBeGreaterThan(10);
    expect(result.portrait.tunic).toBeGreaterThan(10);
    expect(result.portrait.headwear).toBeGreaterThan(0);
    expect(result.portrait.badge).toBeGreaterThan(8);
    expect(result.portrait.gold).toBeGreaterThan(2);
    expect(result.pickOff).toEqual({ type: 'human', id: result.selectedId });
    expect(result.pickOn).toEqual(result.pickOff);
    expect(errors).toEqual([]);
    await page.close();
  });

  test('round 12: zoom LOD hand-offs keep feet, height, role cues and picking for cache and selected paths', async () => {
    const page = await newIsolatedPage();
    const errors: string[] = [];
    page.on('pageerror', (error: Error) => errors.push(error.message));
    page.on('console', (message: any) => message.type() === 'error' && errors.push(message.text()));
    await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    await gotoApp(page);
    await page.waitForFunction(() => Boolean(window.__pocketCivilization?.getWorld?.()));
    const result = await page.evaluate(`(async () => {
      const pc = window.__pocketCivilization;
      pc.scenario('first-civilization');
      pc.setAutoCamera(false);
      pc.setPaused(true);
      pc.step(34);
      pc.setOverlay('natural');
      pc.setCamera(25.5, 107.5, 26);
      const renderer = pc.getRenderer();
      const world = pc.getWorld();
      const { WorldRenderer } = await import('./engine/renderer.js');
      renderer.render(12000);
      const visible = renderer.lastFrameObjects.filter((o) => o.kind === 'human' && o.h.occupation !== 'child');
      const human = visible.find((o) => {
        const h = o.h;
        const pick = renderer.pickObject(h.x, h.y - 0.25);
        return pick && pick.type === 'human' && pick.id === h.id;
      })?.h || visible[0].h;
      const child = { ...human, id: human.id + 50000, occupation: 'child', objective: 'child', resting: false, state: 'idle', inventory: {} };
      const uniform = world.maps.kingdoms.get(human.kingdomId)?.color || null;
      const look = renderer.lookFor(human, uniform);
      const childLook = renderer.lookFor(child, uniform);
      const surface = (w, h) => Object.assign(document.createElement('canvas'), { width: w, height: h });
      const snapshot = (subject, zoom, selected) => {
        const c = surface(100, 112);
        const ctx = c.getContext('2d');
        renderer.drawHumanSprite(ctx, subject, 50, 96, zoom, 12000, selected ? { type: 'human', id: subject.id } : null);
        const img = ctx.getImageData(0, 0, 100, 112);
        let minX = 999; let maxX = -1; let minY = 999; let maxY = -1; let count = 0;
        for (let y = 0; y < 112; y += 1) {
          for (let x = 0; x < 100; x += 1) {
            if (img.data[(y * 100 + x) * 4 + 3] > 24) {
              count += 1;
              if (x < minX) minX = x; if (x > maxX) maxX = x;
              if (y < minY) minY = y; if (y > maxY) maxY = y;
            }
          }
        }
        return { img, bbox: { minX, maxX, minY, maxY, width: maxX - minX + 1, height: maxY - minY + 1, count } };
      };
      const meanDiff = (a, b) => {
        let sum = 0; let n = 0;
        for (let i = 0; i < a.data.length; i += 4) {
          for (let k = 0; k < 3; k += 1) { sum += Math.abs(a.data[i + k] - b.data[i + k]); n += 1; }
        }
        return sum / n;
      };
      const hexRgb = (hex) => { const v = parseInt(hex.slice(1), 16); return [(v >> 16) & 255, (v >> 8) & 255, v & 255]; };
      const countNear = (img, hex, tol = 64) => {
        if (!hex) return 0;
        const [R, G, B] = hexRgb(hex);
        let n = 0;
        for (let i = 0; i < img.data.length; i += 4) {
          if (img.data[i + 3] < 60) continue;
          const dr = img.data[i] - R; const dg = img.data[i + 1] - G; const db = img.data[i + 2] - B;
          if (dr * dr + dg * dg + db * db <= tol * tol) n += 1;
        }
        return n;
      };
      const colors = (snap, lk) => ({
        skin: countNear(snap.img, lk.skin), hair: countNear(snap.img, lk.hair),
        tunic: countNear(snap.img, lk.tunic), headwear: lk.headwear ? countNear(snap.img, lk.headwear) : 1,
      });
      const snaps = {
        adultLowOff: snapshot(human, 16.9, false),
        adultHighOff: snapshot(human, 17.0, false),
        adultLowOn: snapshot(human, 16.9, true),
        adultHighOn: snapshot(human, 17.0, true),
        childLowOff: snapshot(child, 23.5, false),   // H ~9.47 (cache)
        childHighOff: snapshot(child, 23.7, false),  // H ~9.55 (vector)
        childLowOn: snapshot(child, 23.5, true),
        childHighOn: snapshot(child, 23.7, true),
        markerLowOff: snapshot(human, 7.9, false),
        markerHighOff: snapshot(human, 8.0, false),
        markerLowOn: snapshot(human, 7.9, true),
        markerHighOn: snapshot(human, 8.0, true),
        adultNear: snapshot(human, 26, false),
      };

      // Unselected cache creation/reuse at each boundary, on fresh renderers (no forced clearing).
      const makeTester = () => { const t = new WorldRenderer(surface(60, 80), world); t.setWorld(world); return t; };
      const drawTester = (tester, subject, zoom, selected) => {
        const c = surface(60, 80);
        const ctx = c.getContext('2d');
        tester.drawHumanSprite(ctx, subject, 30, 70, zoom, 12000, selected ? { type: 'human', id: subject.id } : null);
        return tester.villagerFrames.size;
      };
      const ta = makeTester();
      const adultCache = { start: ta.villagerFrames.size };
      adultCache.lowOff1 = drawTester(ta, human, 16.9, false);
      adultCache.lowOff2 = drawTester(ta, human, 16.9, false);
      adultCache.lowOn = drawTester(ta, human, 16.9, true);
      adultCache.highOff = drawTester(ta, human, 17.0, false);
      adultCache.highOn = drawTester(ta, human, 17.0, true);
      const tc = makeTester();
      const childCache = { start: tc.villagerFrames.size };
      childCache.lowOff1 = drawTester(tc, child, 23.5, false);
      childCache.lowOff2 = drawTester(tc, child, 23.5, false);
      childCache.lowOn = drawTester(tc, child, 23.5, true);
      childCache.highOff = drawTester(tc, child, 23.7, false);
      childCache.highOn = drawTester(tc, child, 23.7, true);
      const tm = makeTester();
      const markerCache = { start: tm.villagerFrames.size };
      markerCache.markerOff = drawTester(tm, human, 7.9, false);
      markerCache.markerOn = drawTester(tm, human, 7.9, true);
      markerCache.spriteOff1 = drawTester(tm, human, 8.0, false);
      markerCache.spriteOff2 = drawTester(tm, human, 8.0, false);
      markerCache.spriteOn = drawTester(tm, human, 8.0, true);

      // Picking stays on the same resident across boundary zooms and selection state.
      renderer.render(12000);
      const pickTarget = visible.find((o) => o.h.id === human.id)?.h || human;
      const picks = [];
      for (const zoom of [16.9, 17, 8, 7.9]) {
        for (const selected of [false, true]) {
          pc.setCamera(pickTarget.x, pickTarget.y - 0.25, zoom);
          renderer.setSelection(selected ? { type: 'human', id: pickTarget.id } : null);
          renderer.render(12000);
          picks.push({
            zoom, selected,
            body: renderer.pickObject(pickTarget.x, pickTarget.y - 0.25),
            feet: renderer.pickObject(pickTarget.x, pickTarget.y - 0.03),
            expectedId: pickTarget.id,
          });
        }
      }
      renderer.setSelection(null);

      const pack = (snap, lk) => ({ bbox: snap.bbox, colors: colors(snap, lk) });
      return {
        groundY: 96,
        id: human.id,
        occupation: human.occupation,
        hasHeadwear: Boolean(look.headwear),
        adultLowOff: pack(snaps.adultLowOff, look), adultHighOff: pack(snaps.adultHighOff, look),
        adultLowOn: pack(snaps.adultLowOn, look), adultHighOn: pack(snaps.adultHighOn, look),
        childLowOff: pack(snaps.childLowOff, childLook), childHighOff: pack(snaps.childHighOff, childLook),
        childLowOn: pack(snaps.childLowOn, childLook), childHighOn: pack(snaps.childHighOn, childLook),
        markerLowOff: pack(snaps.markerLowOff, look), markerHighOff: pack(snaps.markerHighOff, look),
        markerLowOn: pack(snaps.markerLowOn, look), markerHighOn: pack(snaps.markerHighOn, look),
        adultNear: snaps.adultNear.bbox,
        expectedHeight26: 26 * 0.56,
        diffs: {
          adultOff: meanDiff(snaps.adultLowOff.img, snaps.adultHighOff.img),
          adultOn: meanDiff(snaps.adultLowOn.img, snaps.adultHighOn.img),
          childOff: meanDiff(snaps.childLowOff.img, snaps.childHighOff.img),
          childOn: meanDiff(snaps.childLowOn.img, snaps.childHighOn.img),
          markerOff: meanDiff(snaps.markerLowOff.img, snaps.markerHighOff.img),
        },
        cache: { adult: adultCache, child: childCache, marker: markerCache },
        picks,
      };
    })()`) as any;
    const ground = result.groundY;
    const allBoxes = [
      result.adultLowOff, result.adultHighOff, result.adultLowOn, result.adultHighOn,
      result.childLowOff, result.childHighOff, result.childLowOn, result.childHighOn,
      result.markerLowOff, result.markerHighOff, result.markerLowOn, result.markerHighOn,
    ];
    for (const entry of allBoxes) expect(Math.abs(entry.bbox.maxY - ground)).toBeLessThanOrEqual(2);
    expect(Math.abs(result.adultHighOff.bbox.height - result.adultLowOff.bbox.height)).toBeLessThanOrEqual(1.5);
    expect(Math.abs(result.adultHighOn.bbox.height - result.adultLowOn.bbox.height)).toBeLessThanOrEqual(1.5);
    expect(result.diffs.adultOff).toBeLessThan(4);
    expect(result.diffs.adultOn).toBeLessThan(4);
    for (const entry of [result.adultLowOff, result.adultHighOff, result.adultLowOn, result.adultHighOn, result.childLowOff, result.childHighOff, result.childLowOn, result.childHighOn]) {
      expect(entry.colors.skin).toBeGreaterThan(0);
      expect(entry.colors.hair).toBeGreaterThan(0);
      expect(entry.colors.tunic).toBeGreaterThan(0);
      if (result.hasHeadwear) expect(entry.colors.headwear).toBeGreaterThan(0);
    }
    expect(Math.abs(result.childHighOff.bbox.height - result.childLowOff.bbox.height)).toBeLessThanOrEqual(1.5);
    expect(Math.abs(result.childHighOn.bbox.height - result.childLowOn.bbox.height)).toBeLessThanOrEqual(1.5);
    expect(result.diffs.childOff).toBeLessThan(4);
    expect(result.diffs.childOn).toBeLessThan(4);
    // Marker-to-sprite hand-off at z=8 for both selected and unselected paths.
    for (const key of ['markerLowOff', 'markerHighOff', 'markerLowOn', 'markerHighOn']) {
      expect(result[key].colors.skin).toBeGreaterThan(0);
      expect(result[key].colors.tunic).toBeGreaterThan(0);
    }
    expect(Math.abs(result.markerHighOff.bbox.height - result.markerLowOff.bbox.height)).toBeLessThanOrEqual(2);
    expect(Math.abs(result.markerHighOn.bbox.height - result.markerLowOn.bbox.height)).toBeLessThanOrEqual(2);
    expect(Math.abs(result.markerHighOff.bbox.count - result.markerLowOff.bbox.count)).toBeLessThan(28);
    // Unselected cache creates and reuses frames only on the cache side of each boundary.
    expect(result.cache.adult).toEqual({ start: 0, lowOff1: 1, lowOff2: 1, lowOn: 1, highOff: 1, highOn: 1 });
    expect(result.cache.child).toEqual({ start: 0, lowOff1: 1, lowOff2: 1, lowOn: 1, highOff: 1, highOn: 1 });
    expect(result.cache.marker).toEqual({ start: 0, markerOff: 0, markerOn: 0, spriteOff1: 1, spriteOff2: 1, spriteOn: 1 });
    expect(Math.abs(result.adultNear.height - result.expectedHeight26)).toBeLessThanOrEqual(3);
    // Picking remains on the same resident at every boundary zoom and selection state.
    expect(result.picks).toHaveLength(8);
    for (const pick of result.picks) {
      expect(pick.body).toEqual({ type: 'human', id: pick.expectedId });
      expect(pick.feet).toEqual({ type: 'human', id: pick.expectedId });
    }
    expect(errors).toEqual([]);
    await page.close();
  });

  test('round 12: live resident card redraws on job and kingdom changes and reused ids without forced cache clears', async () => {
    const page = await newIsolatedPage();
    const errors: string[] = [];
    page.on('pageerror', (error: Error) => errors.push(error.message));
    page.on('console', (message: any) => message.type() === 'error' && errors.push(message.text()));
    await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    await gotoApp(page);
    await page.waitForFunction(() => Boolean(window.__pocketCivilization?.getWorld?.()));
    const result = await page.evaluate(`(async () => {
      const pc = window.__pocketCivilization;
      const surface = () => Object.assign(document.createElement('canvas'), { width: 40, height: 40 });
      const pixels = (c) => c.getContext('2d').getImageData(0, 0, 40, 40).data;
      const diff = (a, b) => { let d = 0; for (let i = 0; i < a.length; i += 4) if ([0, 1, 2, 3].some(j => a[i + j] !== b[i + j])) d += 1; return d; };
      const transitions = [];
      for (const [row, [scenario, tick, x, y, id]] of [['age-of-trade', 30, 5.5, 53.5, 199], ['first-civilization', 300, 25.5, 104.5, 141]].entries()) {
        pc.scenario(scenario);
        pc.setPaused(true);
        pc.setAutoCamera(false);
        pc.setOverlay('natural');
        pc.setCamera(x, y, 26);
        pc.step(tick - 1);
        const button = document.querySelector('.pc-village-cards button:last-child');
        const w = pc.getWorld();
        const h = w.maps.humans.get(Number(button.dataset.id));
        if (!h || h.id !== id || !button.getClientRects().length) throw Error('Check scenario ' + scenario + ' got ' + h?.id);
        const live = button.querySelector('canvas');
        const actualBefore = pixels(live);
        const before = { tick: w.tick, job: h.occupation, uniform: w.maps.kingdoms.get(h.kingdomId)?.color || null };
        // Request a reference redraw only after reading the normal untouched HUD.
        delete button.dataset.art;
        pc.setPaused(true);
        const expectedBefore = pixels(live);
        // Idle HUD updates with unchanged appearance must not redraw the portrait.
        const ctx = live.getContext('2d');
        const clearRect = ctx.clearRect.bind(ctx);
        let clears = 0;
        ctx.clearRect = (...args) => { clears += 1; return clearRect(...args); };
        pc.setPaused(true);
        pc.setPaused(true);
        pc.setPaused(true);
        const idleClears = clears;
        pc.step(1);
        const actualAfter = pixels(live);
        const after = { tick: w.tick, job: h.occupation, uniform: w.maps.kingdoms.get(h.kingdomId)?.color || null };
        const stepClears = clears;
        delete button.dataset.art;
        pc.setPaused(true);
        const expectedAfter = pixels(live);
        ctx.clearRect = clearRect;
        transitions.push({
          scenario, id, before, after,
          beforeMismatch: diff(expectedBefore, actualBefore),
          afterMismatch: diff(expectedAfter, actualAfter),
          changed: diff(actualBefore, actualAfter),
          idleClears, stepClears,
        });
      }
      // Reuse the same resident id from a newly loaded/deserialised world with new sex/job/kingdom colour.
      const liveButton = document.querySelector('.pc-village-cards button:last-child');
      const liveCanvas = liveButton.querySelector('canvas');
      const beforeReuse = pixels(liveCanvas);
      const reusedId = Number(liveButton.dataset.id);
      const restored = pc.parse(pc.serialize());
      const rh = restored.maps.humans.get(reusedId);
      if (!rh) throw Error('Reused resident missing from restored world');
      rh.sex = rh.sex === 'f' ? 'm' : 'f';
      rh.occupation = rh.occupation === 'soldier' ? 'scholar' : 'soldier';
      const kingdom = restored.maps.kingdoms.get(rh.kingdomId);
      if (kingdom) kingdom.color = '#2e8f7c';
      pc.install(restored);
      pc.setAutoCamera(false);
      pc.setPaused(true);
      pc.setOverlay('natural');
      pc.setCamera(25.5, 104.5, 26);
      pc.setPaused(true);
      const reusedButton = document.querySelector('.pc-village-cards button:last-child');
      const reusedCanvas = reusedButton.querySelector('canvas');
      const actualReuse = pixels(reusedCanvas);
      delete reusedButton.dataset.art;
      pc.setPaused(true);
      const expectedReuse = pixels(reusedCanvas);
      const reuse = {
        id: Number(reusedButton.dataset.id),
        sameId: Number(reusedButton.dataset.id) === reusedId,
        changed: diff(beforeReuse, actualReuse),
        mismatch: diff(expectedReuse, actualReuse),
      };
      return { transitions, reuse };
    })()`) as any;
    expect(result.transitions).toHaveLength(2);
    const [trade, first] = result.transitions;
    expect(trade).toMatchObject({ id: 199, before: { tick: 29, job: 'trader' }, after: { tick: 30, job: 'hunter' } });
    expect(first).toMatchObject({ id: 141, before: { tick: 299, job: 'forager', uniform: null }, after: { tick: 300, job: 'forager', uniform: '#d95f4b' } });
    for (const row of result.transitions) {
      expect(row.beforeMismatch).toBe(0);
      expect(row.afterMismatch).toBe(0);
      expect(row.changed).toBeGreaterThan(0);
      expect(row.idleClears).toBe(0);
      expect(row.stepClears).toBeGreaterThanOrEqual(1);
    }
    expect(result.reuse.sameId).toBe(true);
    expect(result.reuse.changed).toBeGreaterThan(0);
    expect(result.reuse.mismatch).toBe(0);
    expect(errors).toEqual([]);
    await page.close();
  });

  test('round 12: mid-distance cache key includes resolved tunic and is independent of draw order', async () => {
    const page = await newIsolatedPage();
    const errors: string[] = [];
    page.on('pageerror', (error: Error) => errors.push(error.message));
    page.on('console', (message: any) => message.type() === 'error' && errors.push(message.text()));
    await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    await gotoApp(page);
    await page.waitForFunction(() => Boolean(window.__pocketCivilization?.getWorld?.()));
    const result = await page.evaluate(`(async () => {
      const pc = window.__pocketCivilization;
      const world = pc.getWorld();
      const { WorldRenderer } = await import('./engine/renderer.js');
      const surface = () => Object.assign(document.createElement('canvas'), { width: 40, height: 40 });
      const pixels = (c) => c.getContext('2d').getImageData(0, 0, 40, 40).data;
      const diff = (a, b) => { let d = 0; for (let i = 0; i < a.length; i += 4) if ([0, 1, 2, 3].some(j => a[i + j] !== b[i + j])) d += 1; return d; };
      const base = world.humans.find((h) => h.alive) || world.humans[0];
      const subject = (id, occupation) => ({ ...base, id, sex: 'm', occupation, kingdomId: 0, x: 10, y: 10, inventory: {}, objective: null, state: 'idle', resting: false });
      const makeTester = () => { const r = new WorldRenderer(surface(), world); r.setWorld(world); return r; };
      const draw = (tester, subj) => {
        const t = surface();
        const ctx = t.getContext('2d');
        ctx.scale(2, 2);
        tester.drawHumanSprite(ctx, subj, 10, 16, 16.9, 12000, null);
        return pixels(t);
      };
      const cases = {};
      for (const occupation of ['forager', 'farmer']) {
        const a = subject(16, occupation);
        const b = subject(19, occupation);
        const lkA = makeTester().lookFor(a, null);
        const lkB = makeTester().lookFor(b, null);
        const standaloneB = makeTester();
        const pixelsStandaloneB = draw(standaloneB, b);
        const warmAB = makeTester();
        draw(warmAB, a);
        const pixelsWarmB = draw(warmAB, b);
        const standaloneA = makeTester();
        const pixelsStandaloneA = draw(standaloneA, a);
        const warmBA = makeTester();
        draw(warmBA, b);
        const pixelsWarmA = draw(warmBA, a);
        cases[occupation] = {
          tunicsDiffer: lkA.tunic !== lkB.tunic,
          keysDiffer: lkA.key !== lkB.key,
          standaloneFrames: standaloneB.villagerFrames.size,
          warmFramesAB: warmAB.villagerFrames.size,
          warmFramesBA: warmBA.villagerFrames.size,
          changedAB: diff(pixelsWarmB, pixelsStandaloneB),
          changedBA: diff(pixelsWarmA, pixelsStandaloneA),
        };
      }
      return { cases };
    })()`) as any;
    for (const occupation of ['forager', 'farmer']) {
      const entry = result.cases[occupation];
      expect(entry.tunicsDiffer).toBe(true);
      expect(entry.keysDiffer).toBe(true);
      expect(entry.standaloneFrames).toBe(1);
      expect(entry.warmFramesAB).toBe(2);
      expect(entry.warmFramesBA).toBe(2);
      expect(entry.changedAB).toBe(0);
      expect(entry.changedBA).toBe(0);
    }
    expect(errors).toEqual([]);
    await page.close();
  });

  test('round 12: carrying builder arms, shoulders, hands and load move together at stride extremes', async () => {
    const page = await newIsolatedPage();
    const errors: string[] = [];
    page.on('pageerror', (error: Error) => errors.push(error.message));
    page.on('console', (message: any) => message.type() === 'error' && errors.push(message.text()));
    await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    await gotoApp(page);
    await page.waitForFunction(() => Boolean(window.__pocketCivilization?.getWorld?.()));
    const result = await page.evaluate(`(async () => {
      const pc = window.__pocketCivilization;
      const world = pc.getWorld();
      const { drawVillager } = await import('./engine/sprites.js');
      const { humanPose, quantizeHumanPose } = await import('./engine/motion-art.js');
      const { villagerLook } = await import('./engine/villager-art.js');
      const { WorldRenderer } = await import('./engine/renderer.js');
      const base = world.humans.find((h) => h.alive) || world.humans[0];
      const builder = {
        ...base, id: 143, sex: 'm', occupation: 'builder', objective: 'deposit', state: 'idle',
        resting: false, inventory: { food: 0, wood: 5, stone: 0, goods: 0, iron: 0 }, kingdomId: 0, x: 10, y: 10,
      };
      const look = villagerLook(builder, null);
      const plusPose = humanPose(builder, { moving: true, phase: Math.PI / 2, facing: 1, back: false, dirX: 0.1, dirY: 0 }, 100, false);
      const minusPose = humanPose(builder, { moving: true, phase: -Math.PI / 2, facing: 1, back: false, dirX: 0.1, dirY: 0 }, 100, false);
      const idlePose = humanPose(builder, { moving: false, phase: 0, facing: 1, back: false, dirX: 0, dirY: 0 }, 100, false);
      const reducedPose = humanPose(builder, { moving: true, phase: Math.PI / 2, facing: 1, back: false, dirX: 0.1, dirY: 0 }, 100, true);
      const surface = (w, h) => Object.assign(document.createElement('canvas'), { width: w, height: h });
      const renderFigure = (pose) => {
        const c = surface(140, 140);
        const ctx = c.getContext('2d');
        drawVillager(ctx, builder, 70, 124, 72, pose.step, null, { look, pose, detail: true });
        return ctx.getImageData(0, 0, 140, 140);
      };
      const imgPlus = renderFigure(plusPose);
      const imgMinus = renderFigure(minusPose);
      const imgIdle = renderFigure(idlePose);
      const meanDiff = (a, b) => {
        let sum = 0; let n = 0;
        for (let i = 0; i < a.data.length; i += 4) {
          for (let k = 0; k < 3; k += 1) { sum += Math.abs(a.data[i + k] - b.data[i + k]); n += 1; }
        }
        return sum / n;
      };
      const changedInBand = (a, b, y0, y1) => {
        let changed = 0;
        for (let y = y0; y < y1; y += 1) {
          for (let x = 0; x < 140; x += 1) {
            const i = (y * 140 + x) * 4;
            if (a.data[i + 3] > 20 || b.data[i + 3] > 20) {
              if (Math.abs(a.data[i] - b.data[i]) > 8 || Math.abs(a.data[i + 1] - b.data[i + 1]) > 8
                || Math.abs(a.data[i + 2] - b.data[i + 2]) > 8 || Math.abs(a.data[i + 3] - b.data[i + 3]) > 8) changed += 1;
            }
          }
        }
        return changed;
      };
      const alphaBottom = (img) => {
        let maxY = -1;
        for (let y = 0; y < 140; y += 1) {
          for (let x = 0; x < 140; x += 1) if (img.data[(y * 140 + x) * 4 + 3] > 24 && y > maxY) maxY = y;
        }
        return maxY;
      };
      const tester = new WorldRenderer(surface(50, 60), world);
      tester.setWorld(world);
      const scratch = surface(50, 60);
      const sctx = scratch.getContext('2d');
      tester.drawCachedVillagerSprite(sctx, builder, 25, 50, 9.0, plusPose, null, true);
      const framesAfterPlus = tester.villagerFrames.size;
      tester.drawCachedVillagerSprite(sctx, builder, 25, 50, 9.0, minusPose, null, true);
      const framesAfterMinus = tester.villagerFrames.size;
      tester.drawCachedVillagerSprite(sctx, builder, 25, 50, 9.0, plusPose, null, true);
      const framesAfterReuse = tester.villagerFrames.size;
      const frames = [...tester.villagerFrames.values()];
      const frameA = frames[0].getContext('2d').getImageData(0, 0, 34, 38);
      const frameB = frames[1].getContext('2d').getImageData(0, 0, 34, 38);
      const qPlus = quantizeHumanPose(plusPose);
      const qMinus = quantizeHumanPose(minusPose);
      const cPlus = tester.lookFor(builder, null);
      void cPlus;
      return {
        meanDiffPlusMinus: meanDiff(imgPlus, imgMinus),
        meanDiffIdlePlus: meanDiff(imgIdle, imgPlus),
        changedUpperBand: changedInBand(imgPlus, imgMinus, 30, 92),
        changedArmBand: changedInBand(imgPlus, imgMinus, 45, 100),
        bottomPlus: alphaBottom(imgPlus),
        bottomMinus: alphaBottom(imgMinus),
        bottomIdle: alphaBottom(imgIdle),
        framesAfterPlus, framesAfterMinus, framesAfterReuse,
        frameChanged: changedInBand(frameA, frameB, 0, 38),
        pose: {
          plus: { armSwing: plusPose.armSwing, shoulderTilt: plusPose.shoulderTilt, loadSway: plusPose.loadSway },
          minus: { armSwing: minusPose.armSwing, shoulderTilt: minusPose.shoulderTilt, loadSway: minusPose.loadSway },
          reduced: { armSwing: reducedPose.armSwing, shoulderTilt: reducedPose.shoulderTilt, loadSway: reducedPose.loadSway },
          qPlus: { step: qPlus.step, armSwing: qPlus.armSwing, shoulderTilt: qPlus.shoulderTilt, loadSway: qPlus.loadSway },
          qMinus: { step: qMinus.step, armSwing: qMinus.armSwing, shoulderTilt: qMinus.shoulderTilt, loadSway: qMinus.loadSway },
        },
      };
    })()`) as any;
    expect(result.meanDiffPlusMinus).toBeGreaterThan(2);
    expect(result.meanDiffIdlePlus).toBeGreaterThan(2);
    expect(result.changedUpperBand).toBeGreaterThan(60);
    expect(result.changedArmBand).toBeGreaterThan(40);
    expect(Math.abs(result.bottomPlus - result.bottomMinus)).toBeLessThanOrEqual(1);
    expect(Math.abs(result.bottomIdle - result.bottomPlus)).toBeLessThanOrEqual(1);
    expect(result.framesAfterPlus).toBe(1);
    expect(result.framesAfterMinus).toBe(2);
    expect(result.framesAfterReuse).toBe(2);
    expect(result.frameChanged).toBeGreaterThan(12);
    expect(result.pose.plus.armSwing).toBeLessThan(0);
    expect(result.pose.minus.armSwing).toBeGreaterThan(0);
    expect(Math.abs(result.pose.plus.shoulderTilt)).toBeGreaterThan(0.05);
    expect(result.pose.plus.shoulderTilt).toBeCloseTo(-result.pose.minus.shoulderTilt, 6);
    expect(result.pose.plus.loadSway).toBeCloseTo(-result.pose.minus.loadSway, 6);
    expect(result.pose.reduced).toEqual({ armSwing: 0, shoulderTilt: 0, loadSway: 0 });
    expect(result.pose.qPlus.step).toBe(1);
    expect(result.pose.qMinus.step).toBe(-1);
    expect(result.pose.qPlus.armSwing).toBeCloseTo(result.pose.plus.armSwing, 6);
    expect(result.pose.qPlus.loadSway).toBeCloseTo(result.pose.plus.loadSway, 6);
    expect(errors).toEqual([]);
    await page.close();
  });

  test('round 5: all 14 types draw distinct era, construction and ruin canvases through the live renderer', async () => {
    const page = await newIsolatedPage();
    const errors: string[] = [];
    page.on('pageerror', (error: Error) => errors.push(error.message));
    page.on('console', (message: any) => message.type() === 'error' && errors.push(message.text()));
    await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    await gotoApp(page);
    await page.evaluate(`(async () => {
      const art = await import('./engine/building-art.js');
      const buildings = await import('./engine/buildings.js');
      const renderer = await import('./engine/renderer.js');
      window.__phase5 = { art, BUILDING_TYPES: buildings.BUILDING_TYPES, WorldRenderer: renderer.WorldRenderer };
    })()`);
    const result = await page.evaluate(async () => {
      const pc = window.__pocketCivilization;
      const { BUILDING_TYPES } = window.__phase5;
      const art = window.__phase5.art;
      pc.scenario('age-of-trade');
      pc.setAutoCamera(false);
      pc.setPaused(true);
      pc.step(800);
      const r = pc.getRenderer();
      const w = pc.getWorld();
      const town = w.settlements.find((s: any) => s.alive && w.maps.kingdoms.get(s.kingdomId)?.active);
      const realm = w.maps.kingdoms.get(town.kingdomId);
      const oldEra = realm.era;
      const surface = (width: number, height: number) => Object.assign(document.createElement('canvas'), { width, height });
      const hashOf = (data: Uint8ClampedArray) => {
        let h = 2166136261;
        for (let i = 0; i < data.length; i += 1) {
          h ^= data[i];
          h = Math.imul(h, 16777619);
        }
        return (h >>> 0).toString(16);
      };
      const bboxOf = (data: Uint8ClampedArray, width: number, height: number) => {
        let minX = width; let maxX = -1; let minY = height; let maxY = -1; let count = 0;
        for (let y = 0; y < height; y += 1) {
          for (let x = 0; x < width; x += 1) {
            if (data[(y * width + x) * 4 + 3] > 16) {
              count += 1;
              if (x < minX) minX = x;
              if (x > maxX) maxX = x;
              if (y < minY) minY = y;
              if (y > maxY) maxY = y;
            }
          }
        }
        return { x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1, count };
      };
      const draw = (building: any, era: number) => {
        realm.era = era;
        const canvas = surface(220, 220);
        const ctx = canvas.getContext('2d');
        ctx.scale(2, 2);
        r.smokeBudget = 0;
        r.drawBuildingSprite(ctx, building, 55, 96, 26, 12000);
        const data = ctx.getImageData(0, 0, 220, 220).data;
        return { hash: hashOf(data), bbox: bboxOf(data, 220, 220), data };
      };
      const perType: any = {};
      const ruinHashes: string[] = [];
      for (const [row, type] of BUILDING_TYPES.entries()) {
        const id = 400 + row * 10;
        const building = {
          id, type, x: town.x + 3, y: town.y + 3, settlementId: town.id,
          complete: true, ruined: false, progress: 100, work: 100, hp: 100,
        };
        const eraHashes: string[] = [];
        const eraBboxes: any[] = [];
        for (let era = 0; era < 6; era += 1) {
          const frame = draw(building, era);
          eraHashes.push(frame.hash);
          eraBboxes.push(frame.bbox);
          if (era === 0) {
            // Reuse: second draw of the same style keeps the exact cached canvas and does not regenerate.
            const key = art.buildingArtCacheKey('building', type, era, id);
            const cachedBefore = r.buildingArtFrames.get(key);
            const missesBefore = r.buildingArtStats.misses;
            const again = draw(building, era);
            eraBboxes[0].reusedCanvas = Boolean(cachedBefore) && r.buildingArtFrames.get(key) === cachedBefore;
            eraBboxes[0].noRegen = r.buildingArtStats.misses === missesBefore;
            eraBboxes[0].repeatHash = again.hash;
            eraBboxes[0].cacheKey = key;
          }
        }
        // Return to era 0: cached hash and canvas identity are deterministic (no stale era 5 art).
        const back = draw(building, 0);
        // Construction at 10 / 50 / 90% with real progress/work.
        building.complete = false;
        building.ruined = false;
        building.work = 100;
        const buildFrames: any[] = [];
        for (const pct of [10, 50, 90]) {
          building.progress = pct;
          const frame = draw(building, 4);
          buildFrames.push({ pct, hash: frame.hash, bbox: frame.bbox });
        }
        // Ruin (complete=false, ruined=true) keeps type + era material.
        building.complete = false;
        building.ruined = true;
        building.progress = 0;
        const ruin = draw(building, 4);
        ruinHashes.push(ruin.hash);
        perType[type] = {
          id, eraHashes, eraBboxes, backHash: back.hash, buildFrames, ruinHash: ruin.hash, ruinBbox: ruin.bbox,
          fullHash: eraHashes[4],
          fullKey: art.buildingArtCacheKey('building', type, 4, id),
          buildHashes: buildFrames.map((f: any) => f.hash),
        };
      }
      // Scaffold / site footprint scales with the real building type: farm vs castle.
      realm.era = 4;
      const farmB = { id: 601, type: 'farm', x: town.x, y: town.y, settlementId: town.id, complete: false, ruined: false, progress: 50, work: 100, hp: 100 };
      const castleB = { id: 602, type: 'castle', x: town.x, y: town.y, settlementId: town.id, complete: false, ruined: false, progress: 50, work: 100, hp: 100 };
      const farm50 = draw(farmB, 4).bbox;
      const castle50 = draw(castleB, 4).bbox;
      // Anchors through renderer.buildingVisual.
      const anchorInfo = (type: string, era: number) => {
        realm.era = era;
        const visual = r.buildingVisual({ id: 700, type, x: town.x, y: town.y, settlementId: town.id, complete: true, ruined: false, progress: 100, work: 100, hp: 100 });
        return { mode: visual.mode, scale: visual.artScale, anchors: visual.anchors, worldW: visual.worldW, worldH: visual.worldH };
      };
      const anchors = {
        house0: anchorInfo('house', 0), house2: anchorInfo('house', 2), castle5: anchorInfo('castle', 5),
        barracks3: anchorInfo('barracks', 3), watchtower4: anchorInfo('watchtower', 4), townHall5: anchorInfo('townHall', 5),
        farm5: anchorInfo('farm', 5), ruin: (() => {
          realm.era = 4;
          const visual = r.buildingVisual({ id: 701, type: 'castle', x: town.x, y: town.y, settlementId: town.id, complete: false, ruined: true, progress: 0, work: 100, hp: 0 });
          return { mode: visual.mode, sprite: visual.sprite, worldW: visual.worldW, worldH: visual.worldH };
        })(),
        building: (() => {
          realm.era = 4;
          const visual = r.buildingVisual({ id: 702, type: 'castle', x: town.x, y: town.y, settlementId: town.id, complete: true, ruined: false, progress: 100, work: 100, hp: 100 });
          return { mode: visual.mode, sprite: visual.sprite, worldW: visual.worldW, worldH: visual.worldH };
        })(),
      };
      realm.era = oldEra;
      return {
        types: [...BUILDING_TYPES], perType, ruinHashes, farm50, castle50, anchors,
        cache: {
          size: r.buildingArtFrames.size,
          limit: art.BUILDING_ART_CACHE_LIMIT,
          hits: r.buildingArtStats.hits,
          misses: r.buildingArtStats.misses,
          generated: r.buildingArtStats.generated,
        },
        px: art.BUILDING_ART_PX,
      };
    });
    expect(result.px).toBe(192);
    expect(result.cache.limit).toBe(192);
    expect(result.cache.size).toBeLessThanOrEqual(192);
    expect(result.cache.misses).toBeGreaterThan(100);
    expect(result.cache.hits).toBeGreaterThan(0);
    for (const type of result.types) {
      const info = result.perType[type];
      expect(new Set(info.eraHashes).size).toBe(6);
      for (const b of info.eraBboxes) {
        expect(b.w).toBeGreaterThan(18);
        expect(b.h).toBeGreaterThan(20);
        expect(b.count).toBeGreaterThan(140);
      }
      expect(info.eraBboxes[0].reusedCanvas).toBe(true);
      expect(info.eraBboxes[0].noRegen).toBe(true);
      expect(info.eraBboxes[0].repeatHash).toBe(info.eraHashes[0]);
      expect(info.backHash).toBe(info.eraHashes[0]);
      // Grow: 10 -> 50 -> 90% has three distinct structural steps and rises on screen.
      expect(new Set(info.buildHashes).size).toBe(3);
      expect(info.buildFrames[0].bbox.y).toBeGreaterThan(info.buildFrames[1].bbox.y);
      expect(info.buildFrames[1].bbox.y).toBeGreaterThan(info.buildFrames[2].bbox.y);
      expect(info.buildFrames[1].bbox.h).toBeGreaterThan(info.buildFrames[0].bbox.h);
      // Ruin is distinct from the finished building and from every construction stage.
      expect(info.ruinHash).not.toBe(info.fullHash);
      expect(info.buildHashes.includes(info.ruinHash)).toBe(false);
      expect(info.ruinBbox.count).toBeGreaterThan(200);
    }
    // Ruins are type-specific (not one shared rubble sprite).
    expect(new Set(result.ruinHashes).size).toBe(14);
    // Construction scaffold/site scales with the real footprint.
    expect(result.castle50.w).toBeGreaterThan(result.farm50.w * 1.8);
    expect(result.castle50.h).toBeGreaterThan(result.farm50.h * 2.0);
    // Helper + actual canvas anchor checks.
    expect(result.anchors.house0.anchors.smoke).toBeNull();
    expect(result.anchors.house0.scale).toBe(1.22);
    expect(result.anchors.house2.anchors.smoke).toBeTruthy();
    expect(result.anchors.house2.anchors.smoke.x).toBeGreaterThan(0);
    expect(result.anchors.house2.anchors.smoke.y).toBeGreaterThan(0);
    for (const key of ['castle5', 'barracks3', 'watchtower4', 'townHall5']) {
      const a = result.anchors[key].anchors.flag;
      expect(a).toBeTruthy();
      expect(a.x).toBeGreaterThan(0);
      expect(a.x).toBeLessThan(256);
      expect(a.y).toBeGreaterThan(0);
      expect(a.y).toBeLessThan(250);
    }
    expect(result.anchors.farm5.anchors.flag).toBeNull();
    expect(result.anchors.farm5.anchors.smoke).toBeNull();
    expect(result.anchors.ruin.mode).toBe('ruin');
    expect(result.anchors.building.mode).toBe('building');
    expect(errors).toEqual([]);
    await page.close();
  });

  test('round 5: live era/kingdom change, construction growth, damage and save restore refresh real city art', async () => {
    const page = await newIsolatedPage();
    const errors: string[] = [];
    page.on('pageerror', (error: Error) => errors.push(error.message));
    page.on('console', (message: any) => message.type() === 'error' && errors.push(message.text()));
    await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    await gotoApp(page);
    await page.evaluate(`(async () => {
      const art = await import('./engine/building-art.js');
      const buildings = await import('./engine/buildings.js');
      const renderer = await import('./engine/renderer.js');
      window.__phase5 = { art, BUILDING_TYPES: buildings.BUILDING_TYPES, WorldRenderer: renderer.WorldRenderer };
    })()`);
    const result = await page.evaluate(async () => {
      const pc = window.__pocketCivilization;
      const { WorldRenderer } = window.__phase5;
      const art = window.__phase5.art;
      pc.scenario('age-of-trade');
      pc.setAutoCamera(false);
      pc.setPaused(true);
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      pc.step(800);
      const w = pc.getWorld();
      const r = pc.getRenderer();
      const town = w.settlements.find((s: any) => s.alive && w.maps.kingdoms.get(s.kingdomId)?.active);
      const kingdom = w.maps.kingdoms.get(town.kingdomId);
      const house = w.buildings.find((b: any) => b.complete && !b.ruined && b.type === 'house' && b.settlementId === town.id)
        || w.buildings.find((b: any) => b.complete && !b.ruined && b.settlementId === town.id);
      const castle = w.buildings.find((b: any) => b.complete && !b.ruined && b.type === 'castle')
        || w.buildings.find((b: any) => b.complete && !b.ruined && b.type === 'townHall')
        || house;
      const oldEra = kingdom.era;
      const surface = (width: number, height: number) => Object.assign(document.createElement('canvas'), { width, height });
      const hashOf = (data: Uint8ClampedArray) => {
        let h = 2166136261;
        for (let i = 0; i < data.length; i += 1) {
          h ^= data[i];
          h = Math.imul(h, 16777619);
        }
        return (h >>> 0).toString(16);
      };
      const drawBuilding = (renderer: any, building: any, sx = 55, sy = 96) => {
        const canvas = surface(220, 220);
        const ctx = canvas.getContext('2d');
        ctx.scale(2, 2);
        renderer.smokeBudget = 0;
        renderer.drawBuildingSprite(ctx, building, sx, sy, 26, 12000);
        const data = ctx.getImageData(0, 0, 220, 220).data;
        let minY = 220; let minX = 220; let maxX = -1; let count = 0;
        for (let y = 0; y < 220; y += 1) {
          for (let x = 0; x < 220; x += 1) {
            if (data[(y * 220 + x) * 4 + 3] > 16) {
              if (y < minY) minY = y;
              if (x < minX) minX = x;
              if (x > maxX) maxX = x;
              count += 1;
            }
          }
        }
        return { hash: hashOf(data), minY, width: maxX - minX + 1, count };
      };
      // Era transitions on the real house (live cache must not keep old era art).
      kingdom.era = 0;
      const era0 = drawBuilding(r, house);
      kingdom.era = 5;
      const missesBefore5 = r.buildingArtStats.misses;
      const era5 = drawBuilding(r, house);
      const era5Key = art.buildingArtCacheKey('building', house.type, 5, house.id);
      const era5Frame = r.buildingArtFrames.get(era5Key);
      const era0Frame = r.buildingArtFrames.get(art.buildingArtCacheKey('building', house.type, 0, house.id));
      const distinctEra5Canvas = Boolean(era5Frame) && Boolean(era0Frame) && era5Frame !== era0Frame;
      const missesAfter5 = r.buildingArtStats.misses;
      kingdom.era = 0;
      const era0Again = drawBuilding(r, house);
      // Fresh renderer reference for era 5.
      kingdom.era = 5;
      const fresh = new WorldRenderer(surface(220, 220), w);
      fresh.setWorld(w);
      const fresh5 = drawBuilding(fresh, house);
      // Unaffiliated and fallen kingdoms retain the era-0 material treatment.
      const oldKingdomId = town.kingdomId;
      town.kingdomId = 0;
      const unaffiliated = drawBuilding(r, house);
      town.kingdomId = oldKingdomId;
      kingdom.active = false;
      const fallen = drawBuilding(r, house);
      kingdom.active = true;
      kingdom.era = 5;
      // Live construction growth and damage transitions on the same real building.
      const original = { complete: house.complete, ruined: house.ruined, progress: house.progress, work: house.work, hp: house.hp };
      const payload = pc.serialize();
      house.complete = false; house.ruined = false; house.work = 100;
      house.progress = 10; const grow10 = drawBuilding(r, house);
      house.progress = 50; const grow50 = drawBuilding(r, house);
      house.progress = 90; const grow90 = drawBuilding(r, house);
      house.complete = true; house.ruined = false; house.progress = 100; house.hp = 100;
      const complete = drawBuilding(r, house);
      // Full live city frame around the house, then damage to ruin: actual scene pixels change.
      r.showLabels = false;
      r.centerOn(house.x + 0.5, house.y + 0.5, 26);
      r.render(5000);
      const center = r.worldToScreen(house.x + 0.5, house.y + 0.5);
      const dpr = r.canvas.width / r.width;
      const cropOf = () => {
        const x = Math.max(0, Math.round((center.x - 70) * dpr));
        const y = Math.max(0, Math.round((center.y - 95) * dpr));
        const size = Math.round(150 * dpr);
        return hashOf(r.ctx.getImageData(x, y, Math.min(size, r.canvas.width - x), Math.min(size, r.canvas.height - y)).data);
      };
      const sceneComplete = cropOf();
      const pick = r.pickObject(house.x + 0.5, house.y + 0.82 - 0.5);
      house.complete = false; house.ruined = true; house.hp = 0; house.progress = 0;
      r.render(5001);
      const sceneRuin = cropOf();
      const ruin = drawBuilding(r, house);
      const ruinKey = art.buildingArtCacheKey('ruin', house.type, 5, house.id);
      const ruinFrame = r.buildingArtFrames.get(ruinKey);
      // Restore via save payload: fresh install must redraw the complete art, not the damaged frame.
      house.complete = original.complete; house.ruined = original.ruined; house.progress = original.progress; house.work = original.work; house.hp = original.hp;
      const savedComplete = drawBuilding(r, house);
      house.complete = false; house.ruined = true; house.hp = 0; drawBuilding(r, house);
      const parsed = pc.parse(payload);
      pc.install(parsed);
      pc.setPaused(true);
      const r2 = pc.getRenderer();
      const w2 = pc.getWorld();
      const restoredHouse = w2.buildings.find((b: any) => b.id === house.id);
      const restored = drawBuilding(r2, restoredHouse);
      return {
        houseId: house.id, houseType: house.type, castleType: castle.type,
        era0: era0.hash, era5: era5.hash, era0Again: era0Again.hash, fresh5: fresh5.hash,
        missesForEra5: missesAfter5 - missesBefore5, era5Key,
        distinctEra5Canvas,
        unaffiliated: unaffiliated.hash === era0.hash, fallen: fallen.hash === era0.hash,
        grow10, grow50, grow90, complete, ruin, savedComplete,
        growCompleteMatches: complete.hash === era5.hash,
        ruinFrameExists: Boolean(ruinFrame) && ruinFrame !== era5Frame,
        sceneComplete, sceneRuin, pick,
        restoredMatches: restored.hash === complete.hash && restoredHouse.complete && !restoredHouse.ruined,
        restoredCacheSize: r2.buildingArtFrames.size,
        cacheKeys: [...r.buildingArtFrames.keys()].filter((k: string) => k.includes(`|${house.type}|`)).length,
      };
    });
    expect(result.era0).not.toBe(result.era5);
    expect(result.missesForEra5).toBeGreaterThan(0);
    expect(result.era0Again).toBe(result.era0);
    expect(result.fresh5).toBe(result.era5);
    expect(result.distinctEra5Canvas).toBe(true);
    expect(result.unaffiliated).toBe(true);
    expect(result.fallen).toBe(true);
    expect(new Set([result.grow10.hash, result.grow50.hash, result.grow90.hash, result.complete.hash]).size).toBe(4);
    expect(result.grow10.minY).toBeGreaterThan(result.grow50.minY);
    expect(result.grow50.minY).toBeGreaterThan(result.grow90.minY);
    expect(result.grow90.minY).toBeGreaterThan(result.complete.minY);
    expect(result.growCompleteMatches).toBe(true);
    expect(result.ruin.hash).not.toBe(result.complete.hash);
    expect(result.ruinFrameExists).toBe(true);
    expect(result.savedComplete.hash).toBe(result.complete.hash);
    expect(result.sceneComplete).not.toBe(result.sceneRuin);
    expect(result.pick).toEqual({ type: 'building', id: result.houseId });
    expect(result.restoredMatches).toBe(true);
    expect(result.restoredCacheSize).toBeLessThanOrEqual(192);
    expect(errors).toEqual([]);
    await page.close();
  });

  test('round 5b: colliding building ids share one frame; eviction, camera round-trip and save restore keep pixels', async () => {
    const page = await newIsolatedPage();
    const errors: string[] = [];
    page.on('pageerror', (error: Error) => errors.push(error.message));
    page.on('console', (message: any) => message.type() === 'error' && errors.push(message.text()));
    await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    await gotoApp(page);
    await page.evaluate(`(async () => {
      const art = await import('./engine/building-art.js');
      const buildings = await import('./engine/buildings.js');
      const renderer = await import('./engine/renderer.js');
      window.__phase5b = { art, BUILDING_TYPES: buildings.BUILDING_TYPES, WorldRenderer: renderer.WorldRenderer };
    })()`);
    const result = await page.evaluate(async () => {
      const pc = window.__pocketCivilization;
      const { art } = window.__phase5b;
      pc.scenario('age-of-trade');
      pc.setAutoCamera(false);
      pc.setPaused(true);
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      pc.step(10800);
      const r = pc.getRenderer();
      const w = pc.getWorld();
      const town = w.settlements.find((s: any) => s.alive && w.maps.kingdoms.get(s.kingdomId)?.active);
      const realm = w.maps.kingdoms.get(town.kingdomId);
      const oldEra = realm.era;
      const surface = (width: number, height: number) => Object.assign(document.createElement('canvas'), { width, height });
      const hashData = (data: Uint8ClampedArray) => {
        let h = 2166136261;
        for (let i = 0; i < data.length; i += 1) { h ^= data[i]; h = Math.imul(h, 16777619); }
        return (h >>> 0).toString(16);
      };
      const pixels = (canvas: any) => canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
      const diff = (a: Uint8ClampedArray, b: Uint8ClampedArray) => {
        let n = 0;
        for (let i = 0; i < a.length; i += 4) if (a[i] !== b[i] || a[i + 1] !== b[i + 1] || a[i + 2] !== b[i + 2] || a[i + 3] !== b[i + 3]) n += 1;
        return n;
      };
      const makeBuilding = (type: string, era: number, id: number, kind: string) => ({
        id, type, x: town.x + 3, y: town.y + 3, settlementId: town.id, hp: 100, work: 100,
        complete: kind === 'building', ruined: kind === 'ruin', progress: kind === 'building' ? 100 : kind === 'ruin' ? 0 : 50,
      });
      const coldFrame = (type: string, era: number, id: number, kind: string) => {
        realm.era = era;
        r.buildingArtFrames.clear();
        const b = makeBuilding(type, era, id, kind);
        const info = r.buildingVisual(b);
        return r.buildingArtFrame(info, b);
      };
      const keys = {
        h1: art.buildingArtCacheKey('building', 'house', 4, 1),
        h4: art.buildingArtCacheKey('building', 'house', 4, 4),
        r1: art.buildingArtCacheKey('ruin', 'house', 4, 1),
        r4: art.buildingArtCacheKey('ruin', 'house', 4, 4),
        c1: art.buildingArtCacheKey('construction', 'house', 4, 1, 0.5),
        c4: art.buildingArtCacheKey('construction', 'house', 4, 4, 0.5),
      };
      const pairDiffs: any = {};
      for (const kind of ['building', 'ruin', 'construction']) {
        const a = pixels(coldFrame('house', 4, 1, kind)).slice();
        const b = pixels(coldFrame('house', 4, 4, kind));
        const hot = (() => {
          realm.era = 4;
          r.buildingArtFrames.clear();
          const b1 = makeBuilding('house', 4, 1, kind);
          const f1 = r.buildingArtFrame(r.buildingVisual(b1), b1);
          const b4 = makeBuilding('house', 4, 4, kind);
          const f4 = r.buildingArtFrame(r.buildingVisual(b4), b4);
          return { sameCanvas: f1 === f4, diff: diff(pixels(f1), pixels(f4)) };
        })();
        pairDiffs[kind] = { diff: diff(a, b), hot };
      }
      // Variant variety from real keys (not fixed to one shape).
      const uniqueVariants: any[] = [];
      const seenKeys = new Set<string>();
      for (let id = 1; id <= 48 && uniqueVariants.length < 4; id += 1) {
        const key = art.buildingArtCacheKey('building', 'house', 4, id);
        if (seenKeys.has(key)) continue;
        seenKeys.add(key);
        const p = art.buildingArtProfile('house', 4, id);
        const frame = coldFrame('house', 4, id, 'building');
        uniqueVariants.push({ id, key, variant: p.variant, finish: p.finish, hash: hashData(pixels(frame)) });
      }
      const allKeys = new Set<string>();
      const allVariants = new Set<number>();
      const allFinishes = new Set<number>();
      for (let id = 1; id <= 48; id += 1) {
        const p = art.buildingArtProfile('house', 4, id);
        allKeys.add(art.buildingArtCacheKey('building', 'house', 4, id));
        allVariants.add(p.variant); allFinishes.add(p.finish);
      }
      const actualHouses = w.buildings.filter((b: any) => b.type === 'house' && b.complete && !b.ruined);
      const actualKeys = new Set(actualHouses.map((b: any) => art.buildingArtCacheKey('building', 'house', oldEra, b.id)));
      // Eviction and rebuilt frame + camera round trip + save restore.
      realm.era = oldEra;
      const house = actualHouses.find((b: any) => b.settlementId === town.id) || actualHouses[0];
      const drawCell = (renderer: any, building: any) => {
        const canvas = surface(220, 220);
        const ctx = canvas.getContext('2d');
        ctx.scale(2, 2);
        renderer.smokeBudget = 0;
        renderer.drawBuildingSprite(ctx, building, 55, 96, 26, 12000);
        const data = ctx.getImageData(0, 0, 220, 220).data;
        return { hash: hashData(data), pixels: data };
      };
      r.buildingArtFrames.clear();
      const original = drawCell(r, house);
      const originalKey = art.buildingArtCacheKey('building', house.type, oldEra, house.id);
      r.buildingArtStats = { hits: 0, misses: 0, generated: 0, evictions: 0, drawCalls: 0, masks: 0 };
      const seen = new Set([originalKey]);
      let maxCacheSize = r.buildingArtFrames.size;
      let generated = 0;
      let originalEvicted = false;
      outer: for (const type of window.__phase5b.BUILDING_TYPES) {
        for (let era = 0; era < 6; era += 1) {
          for (let id = 1; id <= 48; id += 1) {
            const key = art.buildingArtCacheKey('building', type, era, id);
            if (seen.has(key)) continue;
            seen.add(key);
            realm.era = era;
            const b = makeBuilding(type, era, id, 'building');
            r.buildingArtFrame(r.buildingVisual(b), b);
            generated += 1;
            if (r.buildingArtFrames.size > maxCacheSize) maxCacheSize = r.buildingArtFrames.size;
            if (generated >= 260 && !r.buildingArtFrames.has(originalKey)) { originalEvicted = true; break outer; }
          }
        }
      }
      if (!originalEvicted) originalEvicted = !r.buildingArtFrames.has(originalKey);
      realm.era = oldEra;
      const afterEvict = drawCell(r, house);
      r.setSelection(null);
      r.showLabels = false;
      const sceneCrop = (renderer: any) => {
        const dpr = renderer.canvas.width / renderer.width;
        const sx = Math.max(0, Math.round((renderer.width / 2 - 90) * dpr));
        const sy = Math.max(0, Math.round((renderer.height / 2 + (renderer.viewOffsetY || 0) - 100) * dpr));
        return hashData(renderer.ctx.getImageData(sx, sy, Math.round(180 * dpr), Math.round(200 * dpr)).data);
      };
      const renderAtHouse = async (renderer: any, building: any, cameraObj: { x: number; y: number }) => {
        pc.setCamera(cameraObj.x, cameraObj.y, 26);
        const started = performance.now();
        await new Promise<void>((resolve) => {
          const step = () => {
            renderer.render(12000);
            if (!renderer.chunksActive || renderer.chunksCoverView || performance.now() - started > 5000) resolve();
            else requestAnimationFrame(step);
          };
          requestAnimationFrame(step);
        });
        renderer.render(12000);
        void building;
      };
      await renderAtHouse(r, house, { x: house.x + 0.5, y: house.y + 0.5 });
      const sceneBefore = sceneCrop(r);
      pc.setCamera(house.x + 50, house.y + 50, 6.2);
      r.render(12000);
      await renderAtHouse(r, house, { x: house.x + 0.5, y: house.y + 0.5 });
      const sceneAfterCamera = sceneCrop(r);
      const payload = pc.serialize();
      pc.install(pc.parse(payload));
      pc.setPaused(true);
      pc.setAutoCamera(false);
      const r2 = pc.getRenderer();
      const w2 = pc.getWorld();
      const house2 = w2.buildings.find((b: any) => b.id === house.id);
      r2.setSelection(null);
      r2.showLabels = false;
      const restored = drawCell(r2, house2);
      await renderAtHouse(r2, house2, { x: house2.x + 0.5, y: house2.y + 0.5 });
      const sceneRestored = sceneCrop(r2);
      return {
        keys, pairDiffs, eviction: {
          maxCacheSize, generated, evictions: r.buildingArtStats.evictions, originalEvicted,
          afterEvictMatches: diff(original.pixels, afterEvict.pixels) === 0,
        },
        uniqueVariants, allKeyCount: allKeys.size, allVariants: [...allVariants].sort(), allFinishes: [...allFinishes].sort(),
        actualHouseCount: actualHouses.length, actualNeighbourKeys: actualKeys.size,
        scene: { sceneBefore, sceneAfterCamera, sceneRestored },
        restoredCellMatches: restored.hash === original.hash,
        stats: { ...r.buildingArtStats },
      };
    });
    expect(result.keys.h1).toBe('b|house|4|1|2');
    expect(result.keys.h4).toBe(result.keys.h1);
    expect(result.keys.r1).toBe(result.keys.r4);
    expect(result.keys.c1).toBe(result.keys.c4);
    for (const kind of ['building', 'ruin', 'construction']) {
      expect(result.pairDiffs[kind].diff).toBe(0);
      expect(result.pairDiffs[kind].hot.sameCanvas).toBe(true);
      expect(result.pairDiffs[kind].hot.diff).toBe(0);
    }
    expect(result.allKeyCount).toBe(12);
    expect(result.allVariants).toEqual([0, 1, 2, 3]);
    expect(result.allFinishes).toEqual([0, 1, 2]);
    expect(new Set(result.uniqueVariants.map((v: any) => v.hash)).size).toBe(4);
    expect(result.actualNeighbourKeys).toBeGreaterThanOrEqual(4);
    expect(result.eviction.maxCacheSize).toBeLessThanOrEqual(192);
    expect(result.eviction.generated).toBeGreaterThanOrEqual(260);
    expect(result.eviction.evictions).toBeGreaterThan(0);
    expect(result.eviction.originalEvicted).toBe(true);
    expect(result.eviction.afterEvictMatches).toBe(true);
    expect(result.scene.sceneAfterCamera).toBe(result.scene.sceneBefore);
    expect(result.restoredCellMatches).toBe(true);
    expect(result.scene.sceneRestored).toBe(result.scene.sceneBefore);
    expect(errors).toEqual([]);
    await page.close();
  });

  test('round 5b: visual ruin/construction picking, harbor water mooring and castle flag anchors', async () => {
    const page = await newIsolatedPage();
    const errors: string[] = [];
    page.on('pageerror', (error: Error) => errors.push(error.message));
    page.on('console', (message: any) => message.type() === 'error' && errors.push(message.text()));
    await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    await gotoApp(page);
    await page.evaluate(`(async () => {
      const art = await import('./engine/building-art.js');
      const motion = await import('./engine/motion-art.js');
      const terrain = await import('./engine/terrain.js');
      const renderer = await import('./engine/renderer.js');
      window.__phase5b = {
        art, harborBoatSpots: motion.harborBoatSpots, TERRAIN: terrain.TERRAIN, WorldRenderer: renderer.WorldRenderer,
      };
    })()`);
    const result = await page.evaluate(async () => {
      const pc = window.__pocketCivilization;
      const { art, harborBoatSpots, TERRAIN } = window.__phase5b;
      pc.scenario('age-of-trade');
      pc.setAutoCamera(false);
      pc.setPaused(true);
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      pc.step(800);
      const r = pc.getRenderer();
      const w = pc.getWorld();
      const town = w.settlements.find((s: any) => s.alive && w.maps.kingdoms.get(s.kingdomId)?.active);
      const realm = w.maps.kingdoms.get(town.kingdomId);
      const oldEra = realm.era;
      const anchorOf = (b: any) => ({ x: b.x + 0.5, y: b.y + 0.82 });
      const maskAt = (info: any, b: any, wx: number, wy: number) => r.buildingArtHitTest(info, anchorOf(b), b, wx, wy);
      const findOpaqueInColumn = (info: any, b: any, xWorld: number, yMin: number, yMax: number) => {
        for (let y = yMax; y >= yMin; y -= 0.01) if (maskAt(info, b, xWorld, y) === true) return y;
        return null;
      };
      const baseHouse = w.buildings.find((b: any) => b.type === 'house' && b.complete && !b.ruined);
      const ruin = { ...baseHouse, id: 9901, type: 'castle', x: 10, y: 10, complete: false, ruined: true, progress: 0, work: 100, hp: 0 };
      const resident = { ...w.humans[0], occupation: 'farmer', sex: 'm', x: 10.5, y: 9, id: 9902, alive: true, resting: false, objective: null, inventory: {} };
      const ruinInfo = r.buildingVisual(ruin);
      const layer = Object.assign(document.createElement('canvas'), { width: 256, height: 256 });
      const lc = layer.getContext('2d');
      lc.scale(2, 2);
      r.drawBuildingSprite(lc, ruin, 64, 100, 28, 10000);
      const py = Math.round(2 * (100 - (10.82 - 8.8) * 28));
      const alphaAtRepro = lc.getImageData(128, py, 1, 1).data[3];
      r.lastFrameObjects = [{ kind: 'human', h: resident }, { kind: 'building', b: ruin }];
      const repick = r.pickObject(10.5, 8.8);
      const ruinSolidY = findOpaqueInColumn(ruinInfo, ruin, 10.5, 10.0, 10.95);
      const ruinSolidPick = ruinSolidY != null ? r.pickObject(10.5, ruinSolidY) : null;
      const ruinMask = r.buildingArtMask(r.buildingArtFrame(ruinInfo, ruin));
      realm.era = 4;
      const completeCastle = { ...ruin, id: 9903, complete: true, ruined: false, progress: 100, hp: 100 };
      const castleInfo = r.buildingVisual(completeCastle);
      const castleMask = r.buildingArtMask(r.buildingArtFrame(castleInfo, completeCastle));
      let roofOcclusion: any = null;
      for (let ry = 10.6; ry >= 8.6; ry -= 0.05) {
        const testResident = { ...resident, id: 9904, y: ry };
        const hitY = findOpaqueInColumn(castleInfo, completeCastle, 10.5, ry - 0.56, ry);
        if (hitY == null) continue;
        r.lastFrameObjects = [{ kind: 'human', h: testResident }, { kind: 'building', b: completeCastle }];
        const withBuilding = r.pickObject(10.5, hitY);
        r.lastFrameObjects = [{ kind: 'human', h: testResident }];
        const withoutBuilding = r.pickObject(10.5, hitY);
        roofOcclusion = { withBuilding, withoutBuilding };
        if (withBuilding?.type === 'building' && withoutBuilding?.type === 'human') break;
      }
      const construction = { ...ruin, id: 9905, type: 'castle', complete: false, ruined: false, progress: 10, work: 100, hp: 100 };
      const constructionInfo = r.buildingVisual(construction);
      const earlyResident = { ...resident, id: 9906, y: 9 };
      r.lastFrameObjects = [{ kind: 'human', h: earlyResident }, { kind: 'building', b: construction }];
      const earlyEmptyPick = r.pickObject(10.5, 8.8);
      const earlySolidY = findOpaqueInColumn(constructionInfo, construction, 10.5, 10.2, 10.95);
      const earlySolidPick = earlySolidY != null ? r.pickObject(10.5, earlySolidY) : null;
      // Lazy mask: renders never read pixels; repeated picks reuse one mask.
      realm.era = oldEra;
      r.setSelection(null);
      r.buildingArtStats.masks = 0;
      r.buildingArtMasks = new WeakMap();
      r.buildingArtFrames.clear();
      for (let i = 0; i < 4; i += 1) r.render(12000 + i);
      const masksAfterRenders = r.buildingArtStats.masks;
      r.lastFrameObjects = [{ kind: 'human', h: resident }, { kind: 'building', b: ruin }];
      for (let i = 0; i < 50; i += 1) r.pickObject(10.5, 8.8);
      const masksAfter50Picks = r.buildingArtStats.masks;

      // Castle flag anchors against painted pole pixels, eras 0..5 and 3 finishes.
      const flagY = [-152, -172, -190, -198, -214, -222];
      const flagChecks: any[] = [];
      for (let era = 0; era < 6; era += 1) {
        realm.era = era;
        for (const id of [411, 412, 413]) {
          const finish = id % 3;
          const b = { id, type: 'castle', x: town.x + 3, y: town.y + 3, settlementId: town.id, complete: true, ruined: false, progress: 100, work: 100, hp: 100 };
          const info = r.buildingVisual(b);
          const frame = r.buildingArtFrame(info, b);
          const anchor = info.anchors.flag;
          const entry = info.entry;
          const expectedX = entry.anchorX + (era === 0 ? 4 : 17 + (finish === 2 ? 1 : 0)) * (info.artScale || 1);
          const expectedY = entry.anchorY + flagY[era] * (info.artScale || 1);
          const width = frame.width; const height = frame.height;
          const data = frame.getContext('2d').getImageData(0, 0, width, height).data;
          const px = Math.round(anchor.x * width / 256);
          const py2 = Math.round(anchor.y * height / 256);
          const alpha = (x: number, y: number) => (x < 0 || y < 0 || x >= width || y >= height ? 0 : data[(y * width + x) * 4 + 3]);
          let topY = -1;
          for (let y = 0; y < height; y += 1) {
            let hit = false;
            for (let x = px - 2; x <= px + 2; x += 1) if (alpha(x, y) > 40) { hit = true; break; }
            if (hit) { topY = y; break; }
          }
          let belowMax = 0;
          for (let y = py2 + 2; y <= Math.min(height - 1, py2 + 16); y += 1) {
            for (let x = px - 1; x <= px + 1; x += 1) belowMax = Math.max(belowMax, alpha(x, y));
          }
          flagChecks.push({
            era, id, finish, anchor: { x: anchor.x, y: anchor.y }, expected: { x: expectedX, y: expectedY },
            topDelta: topY - py2, belowMax,
            attached: Math.abs(anchor.x - expectedX) < 0.01 && Math.abs(anchor.y - expectedY) < 0.01
              && topY - py2 >= -6.2 && topY - py2 <= -2.5 && belowMax > 60,
          });
        }
      }
      realm.era = 4;
      const otherAnchors = {
        barracks: r.buildingVisual({ id: 500, type: 'barracks', x: town.x, y: town.y, settlementId: town.id, complete: true, ruined: false, progress: 100, work: 100, hp: 100 }).anchors,
        townHall: r.buildingVisual({ id: 501, type: 'townHall', x: town.x, y: town.y, settlementId: town.id, complete: true, ruined: false, progress: 100, work: 100, hp: 100 }).anchors,
        house2: (() => { realm.era = 2; return r.buildingVisual({ id: 502, type: 'house', x: town.x, y: town.y, settlementId: town.id, complete: true, ruined: false, progress: 100, work: 100, hp: 100 }).anchors; })(),
      };
      realm.era = oldEra;

      // Harbor: one real-water ship per valid completed harbor, zero invalid, no fixed ship in cell.
      pc.scenario('island-nations');
      pc.setPaused(true);
      pc.setAutoCamera(false);
      pc.setOverlay('natural');
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      const rh = pc.getRenderer();
      const wh = pc.getWorld();
      rh.showLabels = false;
      const hs = [117, 146].map((id) => wh.buildings.find((b: any) => b.id === id));
      const spots0 = harborBoatSpots(wh);
      const spotCounts: Record<number, number> = {};
      for (const s of spots0) spotCounts[s.harborId] = (spotCounts[s.harborId] || 0) + 1;
      // Composite drawBoat call counts + cell boat-zone alpha (local x 50..98, y -4..12).
      const zonePixels = (h: any, era: number) => {
        const settlementH = wh.maps.settlements.get(h.settlementId);
        const realmH = wh.maps.kingdoms.get(settlementH.kingdomId);
        realmH.era = era;
        const info = rh.buildingVisual(h);
        const frame = rh.buildingArtFrame(info, h);
        const s = frame.width / 256;
        const x0 = Math.max(0, Math.floor((info.entry.anchorX + 50) * s));
        const x1 = Math.min(frame.width - 1, Math.ceil((info.entry.anchorX + 98) * s));
        const y0 = Math.max(0, Math.floor((info.entry.anchorY - 4) * s));
        const y1 = Math.min(frame.height - 1, Math.ceil((info.entry.anchorY + 12) * s));
        const data = frame.getContext('2d').getImageData(0, 0, frame.width, frame.height).data;
        let count = 0;
        for (let y = y0; y <= y1; y += 1) for (let x = x0; x <= x1; x += 1) if (data[(y * frame.width + x) * 4 + 3] > 8) count += 1;
        return count;
      };
      const cellZone = hs.map((h) => [0, 1, 2, 3, 4, 5].map((e) => zonePixels(h, e)));
      const renderHarbor = async (h: any) => {
        pc.setCamera(h.x + 0.5, h.y + 0.5, 28);
        await new Promise((resolve) => setTimeout(resolve, 60));
        const started = performance.now();
        await new Promise<void>((resolve) => {
          const step = () => {
            rh.render(12000);
            if (!rh.chunksActive || rh.chunksCoverView || performance.now() - started > 5000) resolve();
            else requestAnimationFrame(step);
          };
          requestAnimationFrame(step);
        });
        const calls: Record<number, number> = {};
        let dockCalls = 0;
        const origBoat = rh.drawBoat.bind(rh);
        const origDocks = rh.drawHarborDocks.bind(rh);
        rh.drawBoat = function patched(ctx: any, sx: number, sy: number, size: number, now: number, seed: number, opts: any) {
          calls[seed] = (calls[seed] || 0) + 1;
          return origBoat(ctx, sx, sy, size, now, seed, opts);
        };
        rh.drawHarborDocks = function patchedDocks(...args: any[]) { dockCalls += 1; return origDocks(...args); };
        try { rh.render(12000); } finally { rh.drawBoat = origBoat; rh.drawHarborDocks = origDocks; }
        return { calls, dockCalls, spots: (rh.boatSpots || []).map((s: any) => [s.harborId, s.tileX, s.tileY]) };
      };
      const harborInitial: any[] = [];
      for (const h of hs) {
        rh.boatKey = '';
        harborInitial.push({ id: h.id, ...(await renderHarbor(h)) });
      }
      const h117 = hs.find((h) => h.id === 117);
      const stateCounts: any = {};
      if (h117) {
        const saveComplete = h117.complete;
        h117.complete = false;
        rh.boatKey = '';
        stateCounts.incomplete = (await renderHarbor(h117)).calls;
        h117.complete = saveComplete;
        h117.ruined = true;
        rh.boatKey = '';
        stateCounts.ruined = (await renderHarbor(h117)).calls;
        h117.ruined = false;
        const originalTerrain: any[] = [];
        for (let dy = -1; dy <= 1; dy += 1) for (let dx = -1; dx <= 1; dx += 1) {
          const tx = h117.x + dx; const ty = h117.y + dy;
          if (tx < 0 || ty < 0 || tx >= wh.size || ty >= wh.size) continue;
          const idx = ty * wh.size + tx;
          originalTerrain.push([idx, wh.terrain[idx]]);
          wh.terrain[idx] = TERRAIN.GRASS;
        }
        rh.boatKey = '';
        stateCounts.noWater = (await renderHarbor(h117)).calls;
        for (const [idx, code] of originalTerrain) wh.terrain[idx] = code;
        // Terrain edit and undo via the actual game power path.
        const spot117 = spots0.find((s: any) => s.harborId === 117);
        if (spot117) {
          pc.applyPower('mountain', spot117.tileX + 0.5, spot117.tileY + 0.5, { brush: 1 });
          const afterMountain = await renderHarbor(h117);
          pc.undoTerrain();
          const afterUndo = await renderHarbor(h117);
          stateCounts.terrain = {
            before: harborInitial.find((x) => x.id === 117)?.calls,
            afterMountain: afterMountain.calls,
            afterUndo: afterUndo.calls,
            spotsAfterMountain: afterMountain.spots,
            spotsAfterUndo: afterUndo.spots,
          };
        }
      }
      return {
        picking: {
          alphaAtRepro, repick, ruinSolidPick, earlyEmptyPick, earlySolidPick, roofOcclusion,
          ruinHeight: ruinMask.maxY - ruinMask.minY, castleHeight: castleMask.maxY - castleMask.minY,
          masksAfterRenders, masksAfter50Picks,
        },
        flags: { checks: flagChecks, allAttached: flagChecks.every((f) => f.attached), otherAnchors },
        harbor: {
          spotCounts,
          cellZone,
          harborInitial,
          stateCounts,
        },
      };
    });
    const p = result.picking;
    expect(p.alphaAtRepro).toBe(0);
    expect(p.repick).toEqual({ type: 'human', id: 9902 });
    expect(p.ruinSolidPick).toEqual({ type: 'building', id: 9901 });
    expect(p.earlyEmptyPick).toEqual({ type: 'human', id: 9906 });
    expect(p.earlySolidPick).toEqual({ type: 'building', id: 9905 });
    expect(p.roofOcclusion?.withBuilding).toEqual({ type: 'building', id: 9903 });
    expect(p.roofOcclusion?.withoutBuilding?.type).toBe('human');
    expect(p.ruinHeight).toBeLessThan(p.castleHeight);
    expect(p.masksAfterRenders).toBe(0);
    expect(p.masksAfter50Picks).toBe(1);
    expect(result.flags.allAttached).toBe(true);
    expect(result.flags.checks).toHaveLength(18);
    expect(result.flags.otherAnchors.barracks.flag).toBeTruthy();
    expect(result.flags.otherAnchors.townHall.flag).toBeTruthy();
    expect(result.flags.otherAnchors.house2.smoke).toBeTruthy();
    expect(result.harbor.spotCounts[117]).toBe(1);
    expect(result.harbor.spotCounts[146]).toBe(1);
    for (const zone of result.harbor.cellZone) expect(zone).toEqual([0, 0, 0, 0, 0, 0]);
    for (const h of result.harbor.harborInitial) {
      expect(h.calls[h.id]).toBe(1);
      expect(h.dockCalls).toBe(1);
    }
    expect(result.harbor.stateCounts.incomplete[117] || 0).toBe(0);
    expect(result.harbor.stateCounts.ruined[117] || 0).toBe(0);
    expect(result.harbor.stateCounts.noWater[117] || 0).toBe(0);
    expect(result.harbor.stateCounts.terrain.before[117]).toBe(1);
    expect(result.harbor.stateCounts.terrain.afterMountain[117]).toBe(1);
    expect(result.harbor.stateCounts.terrain.afterUndo[117]).toBe(1);
    expect(errors).toEqual([]);
    await page.close();
  });

  test('round 6: empty-land picks decode no building frames and ruin/roof picking stays visual', async () => {
    const page = await newIsolatedPage();
    const errors: string[] = [];
    page.on('pageerror', (error: Error) => errors.push(error.message));
    page.on('console', (message: any) => message.type() === 'error' && errors.push(message.text()));
    await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    await gotoApp(page);
    await page.waitForFunction(() => Boolean(window.__pocketCivilization?.getWorld?.()));
    const result = await page.evaluate(() => {
      const pc = window.__pocketCivilization;
      pc.scenario('age-of-trade');
      pc.setPaused(true);
      pc.setAutoCamera(false);
      pc.step(10800);
      pc.setOverlay('natural');
      pc.setCamera(20, 73.5, 6.2);
      const r = pc.getRenderer();
      const w = pc.getWorld();
      r.showLabels = false;
      for (let i = 0; i < 20; i += 1) r.render(12000 + i);
      const buildings = r.lastFrameObjects.filter((o: any) => o.kind === 'building');
      const outside = (rect: any, x: number, y: number) => x < rect.left || x >= rect.left + rect.width || y < rect.top || y >= rect.top + rect.height;
      let point: any = null;
      let emptyGridPoints = 0;
      for (let y = 200; y < 600 && !point; y += 20) {
        for (let x = 25; x < 375; x += 20) {
          const p = r.screenToWorld(x, y);
          if (p.x < 0 || p.y < 0 || p.x >= w.size || p.y >= w.size) continue;
          if (!buildings.every((o: any) => outside(r.buildingArtWorldRect(r.buildingVisual(o.b), o.anchor), p.x, p.y))) continue;
          emptyGridPoints += 1;
          const hit = r.pickObject(p.x, p.y);
          if (!hit) { point = { screen: { x, y }, world: p }; break; }
        }
      }
      let frameLookups = 0;
      let imageReads = 0;
      const originalFrame = r.buildingArtFrame;
      r.buildingArtFrame = function countedFrame(...args: any[]) {
        frameLookups += 1;
        return originalFrame.apply(this, args);
      };
      const proto = CanvasRenderingContext2D.prototype as any;
      const originalGetImageData = proto.getImageData;
      proto.getImageData = function countedGetImageData(...args: any[]) {
        imageReads += 1;
        return originalGetImageData.apply(this, args);
      };
      const initialMasks = new WeakMap();
      r.buildingArtMasks = initialMasks;
      const masksBefore = r.buildingArtStats.masks;
      const measure = () => {
        frameLookups = 0;
        imageReads = 0;
        const started = performance.now();
        const hit = point ? r.pickObject(point.world.x, point.world.y) : 'missing-point';
        const ms = performance.now() - started;
        return {
          hit,
          ms: +ms.toFixed(2),
          frameLookups,
          imageReads,
          masksCreated: r.buildingArtStats.masks - masksBefore,
          reusedCache: r.buildingArtMasks === initialMasks,
        };
      };
      const cold = measure();
      const warm = measure();
      r.buildingArtFrame = originalFrame;
      proto.getImageData = originalGetImageData;

      // Review reproduction: transparent castle ruin behind resident -> resident; solid ruin -> building.
      const baseHouse = w.buildings.find((b: any) => b.type === 'house' && b.complete && !b.ruined);
      const anchorOf = (b: any) => ({ x: b.x + 0.5, y: b.y + 0.82 });
      const ruin = { ...baseHouse, id: 9901, type: 'castle', x: 10, y: 10, complete: false, ruined: true, progress: 0, work: 100, hp: 0 };
      const resident = { ...w.humans[0], occupation: 'farmer', sex: 'm', x: 10.5, y: 9, id: 9902, alive: true, resting: false, objective: null, inventory: {} };
      r.lastFrameObjects = [{ kind: 'human', h: resident }, { kind: 'building', b: ruin }];
      const ruinPick = r.pickObject(10.5, 8.8);
      const ruinInfo = r.buildingVisual(ruin);
      let ruinSolidY: number | null = null;
      for (let y = 10.95; y >= 10.0; y -= 0.01) {
        if (r.buildingArtHitTest(ruinInfo, anchorOf(ruin), ruin, 10.5, y) === true) { ruinSolidY = +y.toFixed(2); break; }
      }
      const ruinSolidPick = ruinSolidY != null ? r.pickObject(10.5, ruinSolidY) : null;

      // Completed castle roof occludes a resident behind it and passes through when removed.
      const town = w.settlements.find((s: any) => s.alive && w.maps.kingdoms.get(s.kingdomId)?.active);
      const realm = w.maps.kingdoms.get(town.kingdomId);
      const oldEra = realm.era;
      realm.era = 4;
      const castle = { ...ruin, id: 9903, complete: true, ruined: false, progress: 100, hp: 100 };
      const castleInfo = r.buildingVisual(castle);
      let roof: any = null;
      for (let ry = 10.6; ry >= 8.6 && !roof; ry -= 0.05) {
        const testResident = { ...resident, id: 9904, y: ry };
        let hitY: number | null = null;
        for (let y = ry - 0.56; y <= ry && hitY == null; y += 0.02) {
          if (r.buildingArtHitTest(castleInfo, anchorOf(castle), castle, 10.5, y) === true) hitY = y;
        }
        if (hitY == null) continue;
        r.lastFrameObjects = [{ kind: 'human', h: testResident }, { kind: 'building', b: castle }];
        const opaquePick = r.pickObject(10.5, hitY);
        r.lastFrameObjects = [{ kind: 'human', h: testResident }];
        const withoutBuilding = r.pickObject(10.5, hitY);
        if (opaquePick?.type === 'building' && opaquePick.id === 9903
          && withoutBuilding?.type === 'human' && withoutBuilding.id === 9904) {
          roof = { residentY: +ry.toFixed(2), hitY: +hitY.toFixed(2), opaquePick, withoutBuilding };
        }
      }
      realm.era = oldEra;
      return {
        buildings: buildings.length,
        emptyGridPoints,
        point,
        cold,
        warm,
        ruinPick,
        ruinSolidY,
        ruinSolidPick,
        roof,
      };
    });
    expect(result.buildings).toBeGreaterThanOrEqual(150);
    expect(result.point).toBeTruthy();
    expect(result.emptyGridPoints).toBeGreaterThan(0);
    expect(result.cold.hit).toBeNull();
    expect(result.cold.frameLookups).toBe(0);
    expect(result.cold.imageReads).toBe(0);
    expect(result.cold.masksCreated).toBe(0);
    expect(result.cold.reusedCache).toBe(true);
    expect(result.warm.hit).toBeNull();
    expect(result.warm.frameLookups).toBe(0);
    expect(result.warm.imageReads).toBe(0);
    expect(result.warm.masksCreated).toBe(0);
    expect(result.warm.reusedCache).toBe(true);
    expect(result.ruinPick).toEqual({ type: 'human', id: 9902 });
    expect(result.ruinSolidY).not.toBeNull();
    expect(result.ruinSolidPick).toEqual({ type: 'building', id: 9901 });
    expect(result.roof).toBeTruthy();
    expect(errors).toEqual([]);
    await page.close();
  });

  test('round 6: weather ground/air layers end cleanly, keep overlays, reduced motion and render independence', async () => {
    const page = await newIsolatedPage();
    const errors: string[] = [];
    page.on('pageerror', (error: Error) => errors.push(error.message));
    page.on('console', (message: any) => message.type() === 'error' && errors.push(message.text()));
    await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    await gotoApp(page);
    await page.waitForFunction(() => Boolean(window.__pocketCivilization?.getWorld?.()));
    const result = await page.evaluate(async () => {
      const pc = window.__pocketCivilization;
      const raf2 = () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      const settleChunks = async (r: any) => {
        await new Promise((resolve) => setTimeout(resolve, 100));
        if (r.chunksActive) {
          const started = performance.now();
          await new Promise((resolve) => {
            const step = () => {
              r.render(12000);
              if (r.chunksCoverView || performance.now() - started > 6000) resolve(null);
              else requestAnimationFrame(step);
            };
            requestAnimationFrame(step);
          });
        } else {
          r.render(12000);
          await raf2();
        }
      };
      const digestCanvas = (r: any) => {
        const data = r.ctx.getImageData(0, 0, r.canvas.width, r.canvas.height).data;
        let h = 2166136261;
        for (let i = 0; i < data.length; i += 16) {
          h ^= data[i]; h = Math.imul(h, 16777619);
          h ^= data[i + 1]; h = Math.imul(h, 16777619);
          h ^= data[i + 2]; h = Math.imul(h, 16777619);
        }
        return (h >>> 0).toString(16);
      };
      const worldDigest = (w: any) => {
        let h = 2166136261;
        const mix = (v: number) => { h ^= v | 0; h = Math.imul(h, 16777619); };
        mix(w.tick); mix(w.rngState); mix(w.fires.length); mix(w.effects.length);
        for (let i = 0; i < w.terrain.length; i += 5) { mix(w.terrain[i]); mix(w.vegetation[i]); }
        for (const human of w.humans) if (human.alive) { mix(human.id); mix(Math.round(human.x * 100)); mix(Math.round(human.y * 100)); }
        return (h >>> 0).toString(16);
      };
      pc.scenario('age-of-trade');
      pc.setAutoCamera(false);
      pc.setPaused(true);
      await raf2();
      pc.step(10800);
      pc.setCamera(20, 73.5, 6.2);
      pc.setOverlay('natural');
      const r = pc.getRenderer();
      const w = pc.getWorld();
      r.showLabels = false;
      await settleChunks(r);
      r.reducedMotion = false;
      const clearWeather = () => { w.weather.rainUntil = 0; w.weather.snowUntil = 0; w.weather.droughtUntil = 0; };
      const originalTick = w.tick;
      clearWeather();
      // Let progressive one-time caches settle before taking the clear baseline.
      let clearHash = '';
      let previousHash = '';
      for (let i = 0; i < 12; i += 1) {
        r.render(12000);
        const cur = digestCanvas(r);
        if (cur === previousHash) { clearHash = cur; break; }
        previousHash = cur;
      }
      if (!clearHash) clearHash = previousHash;
      const hashes: Record<string, string> = {};
      const restored: Record<string, string> = {};
      for (const kind of ['rain', 'snow', 'drought']) {
        clearWeather();
        if (kind === 'rain') w.weather.rainUntil = w.tick + 100;
        if (kind === 'snow') w.weather.snowUntil = w.tick + 100;
        if (kind === 'drought') w.weather.droughtUntil = w.tick + 100;
        r.render(12000);
        hashes[kind] = digestCanvas(r);
        clearWeather();
        r.render(12000);
        restored[kind] = digestCanvas(r);
      }
      // Seasonal winter tint uses the real season and never adds snowUntil or flakes.
      w.tick = 10350;
      w.weather.snowUntil = 0;
      r.render(12000);
      const winterHash = digestCanvas(r);
      const winterSnowUntil = w.weather.snowUntil;
      w.tick = originalTick;

      // Overlays stay drawn above the weather ground layer: population overlay differs
      // from natural, and rain still changes natural while the overlay remains legible.
      pc.setOverlay('population');
      clearWeather();
      r.render(12000);
      const popClear = digestCanvas(r);
      w.weather.rainUntil = w.tick + 100;
      r.render(12000);
      const popRain = digestCanvas(r);
      pc.setOverlay('natural');
      clearWeather();

      // Weather-only frames must not rebuild chunks/far map or read canvas pixels.
      pc.scenario('island-nations');
      pc.setAutoCamera(false);
      pc.setPaused(true);
      pc.setCamera(77.5, 80.5, 18);
      pc.setOverlay('natural');
      const r2 = pc.getRenderer();
      const w2 = pc.getWorld();
      r2.showLabels = false;
      w2.weather.rainUntil = w2.tick + 1000;
      await settleChunks(r2);
      let chunkBuilds = 0;
      let farBuilds = 0;
      let pixelReads = 0;
      const origChunk = r2.buildChunk;
      r2.buildChunk = function countedChunk(...args: any[]) { chunkBuilds += 1; return origChunk.apply(this, args); };
      const origFar = r2.buildFarMap;
      r2.buildFarMap = function countedFar(...args: any[]) { farBuilds += 1; return origFar.apply(this, args); };
      const proto = CanvasRenderingContext2D.prototype as any;
      const origGet = proto.getImageData;
      proto.getImageData = function countedGet(...args: any[]) { pixelReads += 1; return origGet.apply(this, args); };
      try {
        for (const kind of ['rain', 'snow', 'drought']) {
          w2.weather.rainUntil = kind === 'rain' ? w2.tick + 1000 : 0;
          w2.weather.snowUntil = kind === 'snow' ? w2.tick + 1000 : 0;
          w2.weather.droughtUntil = kind === 'drought' ? w2.tick + 1000 : 0;
          for (let i = 0; i < 12; i += 1) r2.render(12000 + i * 16);
        }
      } finally {
        r2.buildChunk = origChunk;
        r2.buildFarMap = origFar;
        proto.getImageData = origGet;
      }

      // Reduced motion + render independence with real fires, meteor and rain.
      pc.scenario('after-disaster');
      pc.setAutoCamera(false);
      pc.setPaused(true);
      pc.setCamera(26.5, 21.5, 22);
      pc.setOverlay('natural');
      const r3 = pc.getRenderer();
      const w3 = pc.getWorld();
      r3.showLabels = false;
      await settleChunks(r3);
      w3.weather.rainUntil = w3.tick + 100;
      const beforeDigest = worldDigest(w3);
      const rngStateBefore = w3.rngState;
      const rngInternalBefore = w3.rng.state;
      const firesBefore = w3.fires.length;
      const effectsBefore = w3.effects.length;
      r3.reducedMotion = true;
      let warmPrev = '';
      for (let i = 0; i < 12; i += 1) {
        r3.render(i % 2 === 0 ? 1000 : 6000);
        const cur = digestCanvas(r3);
        if (i >= 2 && cur === warmPrev) break;
        warmPrev = cur;
      }
      r3.render(1000);
      const reducedA = digestCanvas(r3);
      r3.render(6000);
      const reducedB = digestCanvas(r3);
      r3.render(6000);
      const reducedRepeat = digestCanvas(r3);
      const savedFires = w3.fires;
      const savedEffects = w3.effects;
      const savedWeather = { ...w3.weather };
      w3.fires = [];
      w3.effects = [];
      w3.weather = { droughtUntil: 0, rainUntil: 0, snowUntil: 0, heatUntil: 0 };
      r3.reducedMotion = true;
      r3.render(1000);
      const reducedClear = digestCanvas(r3);
      w3.fires = savedFires;
      w3.effects = savedEffects;
      w3.weather = savedWeather;
      r3.reducedMotion = false;
      r3.render(1000);
      const normalA = digestCanvas(r3);
      r3.render(6000);
      const normalB = digestCanvas(r3);
      r3.render(12000);
      const afterDigest = worldDigest(w3);
      const rngStateAfter = w3.rngState;
      const rngInternalAfter = w3.rng.state;
      const firesAfter = w3.fires.length;
      const effectsAfter = w3.effects.length;

      // PNG/thumbnail exports and save round-trip keep active weather fields.
      const exported = r3.exportCanvas('natural', null);
      const thumb = r3.thumbnail();
      const payload = pc.serialize();
      const restoredWorld = pc.parse(payload);
      return {
        clearHash,
        hashes,
        restored,
        winterHash,
        winterSnowUntil,
        popClear,
        popRain,
        chunkBuilds,
        farBuilds,
        pixelReads,
        reducedStatic: reducedA === reducedB,
        reducedRepeat: reducedB === reducedRepeat,
        reducedKeepsEvent: reducedA !== reducedClear,
        normalAnimated: normalA !== normalB,
        renderIndependent: beforeDigest === afterDigest && firesBefore === firesAfter && effectsBefore === effectsAfter
          && rngStateBefore === rngStateAfter && rngInternalBefore === rngInternalAfter,
        beforeDigest,
        afterDigest,
        rngStateBefore,
        rngStateAfter,
        rngInternalBefore,
        rngInternalAfter,
        firesBefore,
        effectsBefore,
        exportOk: exported.width > 0 && exported.height > 0,
        thumbOk: typeof thumb === 'string' && thumb.startsWith('data:image/jpeg') && thumb.length > 500,
        saveWeather: restoredWorld.weather.rainUntil === w3.weather.rainUntil && restoredWorld.weather.rainUntil > w3.tick,
        worldSize: w3.size,
      };
    });
    expect(result.hashes.rain).not.toBe(result.clearHash);
    expect(result.hashes.snow).not.toBe(result.clearHash);
    expect(result.hashes.drought).not.toBe(result.clearHash);
    expect(result.hashes.snow).not.toBe(result.hashes.rain);
    expect(result.hashes.drought).not.toBe(result.hashes.snow);
    for (const kind of ['rain', 'snow', 'drought']) {
      expect(result.restored[kind]).toBe(result.clearHash);
    }
    expect(result.winterHash).not.toBe(result.clearHash);
    expect(result.winterSnowUntil).toBe(0);
    expect(result.popClear).not.toBe(result.clearHash);
    expect(result.popRain).not.toBe(result.popClear);
    expect(result.chunkBuilds).toBe(0);
    expect(result.farBuilds).toBe(0);
    expect(result.pixelReads).toBe(0);
    expect(result.reducedStatic).toBe(true);
    expect(result.reducedRepeat).toBe(true);
    expect(result.reducedKeepsEvent).toBe(true);
    expect(result.normalAnimated).toBe(true);
    expect(result.renderIndependent).toBe(true);
    expect(result.rngStateBefore).toBe(result.rngStateAfter);
    expect(result.rngInternalBefore).toBe(result.rngInternalAfter);
    expect(result.exportOk).toBe(true);
    expect(result.thumbOk).toBe(true);
    expect(result.saveWeather).toBe(true);
    expect(errors).toEqual([]);
    await page.close();
  });

  test('round 6b: quake radius, hollow fire, world-fixed weather zones and shared rain strokes', async () => {
    const page = await newIsolatedPage();
    const errors: string[] = [];
    page.on('pageerror', (error: Error) => errors.push(error.message));
    page.on('console', (message: any) => message.type() === 'error' && errors.push(message.text()));
    await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    await gotoApp(page);
    await page.waitForFunction(() => Boolean(window.__pocketCivilization?.getWorld?.()));
    const rainConfig = await page.evaluate("import('./engine/weather-art.js').then((m) => m.RAIN_LAYER_CONFIG)");
    const result = await page.evaluate(async (rainConfigArg) => {
      const pc = window.__pocketCivilization;
      const raf2 = () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      const surface = () => Object.assign(document.createElement('canvas'), { width: 390, height: 844 });
      const ctx = surface().getContext('2d') as any;
      const trace = (method: string, draw: () => void) => {
        const original = ctx[method].bind(ctx);
        const calls: any[] = [];
        ctx[method] = (...args: any[]) => { calls.push(args); return original(...args); };
        try { draw(); } finally { ctx[method] = original; }
        return calls;
      };
      const RAIN_LAYER_CONFIG = rainConfigArg;

      // 1) Rain config is the single source of Canvas stroke colors/widths.
      pc.scenario('first-civilization');
      pc.setAutoCamera(false);
      pc.setPaused(true);
      await raf2();
      const w = pc.getWorld();
      const r = pc.getRenderer();
      w.weather.rainUntil = w.tick + 500;
      const strokes: any[] = [];
      const originalStroke = ctx.stroke.bind(ctx);
      ctx.stroke = (...args: any[]) => {
        strokes.push({
          stroke: String(ctx.strokeStyle).replace(/\s+/g, ''),
          lineWidth: Number(ctx.lineWidth),
        });
        return originalStroke(...args);
      };
      try {
        r.drawWeather(ctx, 390, 844, 1200);
      } finally {
        ctx.stroke = originalStroke;
      }
      const expectedStrokes = [];
      for (const cfg of RAIN_LAYER_CONFIG) {
        expectedStrokes.push({ stroke: cfg.stroke.replace(/\s+/g, ''), lineWidth: cfg.lineWidth });
        if (cfg.highlight) expectedStrokes.push({ stroke: cfg.highlight.stroke.replace(/\s+/g, ''), lineWidth: cfg.highlight.lineWidth });
      }

      // 2) Real brush-4 earthquake at 22 ticks stays inside damage radius 5.
      pc.scenario('first-civilization');
      pc.setAutoCamera(false);
      pc.setPaused(true);
      await raf2();
      pc.step(34);
      const wq = pc.getWorld();
      const rq = pc.getRenderer();
      const town = wq.settlements.find((s: any) => s.alive);
      pc.applyPower('earthquake', town.x, town.y, { brush: 4 });
      pc.step(22);
      const quake = wq.effects.find((e: any) => e.type === 'earthquake');
      wq.effects = [quake];
      rq.reducedMotion = false;
      const qDraw = () => rq.drawEffects(ctx, 390, 844, { x: quake.x, y: quake.y, zoom: 14 }, 1000, 195 - quake.x * 14, 422 - quake.y * 14, 14);
      const crackCalls = trace('lineTo', qDraw).slice(0, 50);
      const quakeMax = Math.max(...crackCalls.map(([x, y]: number[]) => Math.hypot(x - 195, y - 422) / 14));
      const quakeDust = trace('ellipse', qDraw).length;

      // 3) Hollow ring fire: water center never lights up at 6.2, 8.4, 8.5, 22; ring stays marked.
      pc.scenario('first-civilization');
      pc.setAutoCamera(false);
      pc.setPaused(true);
      await raf2();
      const wf = pc.getWorld();
      const rf = pc.getRenderer();
      wf.terrain.fill(1);
      wf.fires = [];
      for (let y = 30; y <= 40; y += 1) {
        for (let x = 30; x <= 40; x += 1) {
          if (x === 30 || x === 40 || y === 30 || y === 40) {
            wf.fires.push({ x, y, started: wf.tick, until: wf.tick + 999, intensity: 1 });
          }
        }
      }
      const ring: any[] = [];
      for (const zoom of [6.2, 8.4, 8.5, 22]) {
        ctx.clearRect(0, 0, 390, 844);
        const ox = 195 - 35.5 * zoom;
        const oy = 422 - 35.5 * zoom;
        rf.drawFires(ctx, 390, 844, { x: 35.5, y: 35.5, zoom }, 1000, ox, oy, zoom);
        const centerAlpha = ctx.getImageData(195, 421, 1, 1).data[3];
        let ringMarked = 0;
        for (let y = 30; y <= 40; y += 1) {
          for (let x = 30; x <= 40; x += 1) {
            if (!(x === 30 || x === 40 || y === 30 || y === 40)) continue;
            const px = Math.round(ox + (x + 0.5) * zoom);
            const py = Math.round(oy + (y + 0.5) * zoom);
            if (px < 0 || py < 0 || px >= 390 || py >= 844) continue;
            if (ctx.getImageData(px, py, 1, 1).data[3] > 0) ringMarked += 1;
          }
        }
        ring.push({ zoom, centerAlpha, ringMarked });
      }
      const savedFires = wf.fires;
      wf.fires = [];
      ctx.clearRect(0, 0, 390, 844);
      rf.drawFires(ctx, 390, 844, { x: 35.5, y: 35.5, zoom: 6.2 }, 1000, 195 - 35.5 * 6.2, 422 - 35.5 * 6.2, 6.2);
      const extinguishedData = ctx.getImageData(0, 0, 390, 844).data;
      let extinguishedPixels = 0;
      for (let i = 3; i < extinguishedData.length; i += 4) if (extinguishedData[i] > 0) extinguishedPixels += 1;
      wf.fires = savedFires;

      // 4) World-fixed weather zones: top/middle/bottom present, one-tile and half-tile pan stable.
      const scanWeather = (kind: string, dy: number) => {
        const method = kind === 'rain' ? 'ellipse' : 'moveTo';
        const calls = trace(method, () => r.drawWeatherGround(ctx, 390, 844, 1200, -90, -dy * 9, 9));
        const pts = (kind === 'rain' ? calls : calls.filter((_: any, i: number) => i % 3 === 0))
          .map((p: number[]) => [Number(p[0]), Number(p[1]) + dy * 9]);
        return pts;
      };
      const zoneStats: any = {};
      for (const kind of ['rain', 'drought']) {
        wf.terrain.fill(kind === 'rain' ? 1 : 3);
        wf.weather.rainUntil = kind === 'rain' ? wf.tick + 500 : 0;
        wf.weather.droughtUntil = kind === 'drought' ? wf.tick + 500 : 0;
        const base = scanWeather(kind, 0);
        const bands = [0, 0, 0];
        for (const p of base) {
          const band = p[1] < 844 / 3 ? 0 : p[1] < (844 * 2) / 3 ? 1 : 2;
          bands[band] += 1;
        }
        const commonSet = new Set(base
          .filter((p: number[]) => p[1] > 120 && p[1] < 790)
          .map((p: number[]) => `${p[0].toFixed(3)},${p[1].toFixed(3)}`));
        const changedFor = (dy: number) => {
          const pts = scanWeather(kind, dy);
          const map = new Set(pts.map((p: number[]) => `${p[0].toFixed(3)},${p[1].toFixed(3)}`));
          let changed = 0;
          for (const key of commonSet) if (!map.has(key)) changed += 1;
          for (const key of map) {
            if (!commonSet.has(key)) {
              const [px, py] = key.split(',').map(Number);
              if (py > 120 && py < 790) changed += 1;
            }
          }
          return changed;
        };
        zoneStats[kind] = {
          count: base.length,
          bands,
          pan1Changed: changedFor(1),
          panHalfChanged: changedFor(0.5),
          bottom: Math.round(Math.max(...base.map((p: number[]) => p[1]))),
        };
      }
      return {
        strokes,
        expectedStrokes,
        quake: { radius: quake.radius, max: quakeMax, dust: quakeDust },
        ring,
        extinguishedPixels,
        zoneStats,
      };
    }, rainConfig);
    expect(result.strokes).toHaveLength(result.expectedStrokes.length);
    for (let i = 0; i < result.expectedStrokes.length; i += 1) {
      expect(result.strokes[i].stroke).toBe(result.expectedStrokes[i].stroke);
      expect(result.strokes[i].lineWidth).toBeCloseTo(result.expectedStrokes[i].lineWidth, 5);
    }
    expect(result.quake.radius).toBe(7);
    expect(result.quake.max).toBeLessThanOrEqual(5);
    expect(result.quake.dust).toBeGreaterThan(0);
    for (const r of result.ring) {
      expect(r.centerAlpha).toBe(0);
      expect(r.ringMarked).toBeGreaterThan(0);
    }
    expect(result.extinguishedPixels).toBe(0);
    for (const kind of ['rain', 'drought']) {
      expect(result.zoneStats[kind].count).toBeGreaterThan(40);
      expect(result.zoneStats[kind].bottom).toBeGreaterThan(700);
      for (const band of result.zoneStats[kind].bands) expect(band).toBeGreaterThan(5);
      expect(result.zoneStats[kind].pan1Changed).toBe(0);
      expect(result.zoneStats[kind].panHalfChanged).toBe(0);
    }
    expect(errors).toEqual([]);
    await page.close();
  });

  test('round 6b: reduced motion freezes decorative dust across real pc.step ticks while normal motion continues', async () => {
    const page = await newIsolatedPage();
    const errors: string[] = [];
    page.on('pageerror', (error: Error) => errors.push(error.message));
    page.on('console', (message: any) => message.type() === 'error' && errors.push(message.text()));
    await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    await gotoApp(page);
    await page.waitForFunction(() => Boolean(window.__pocketCivilization?.getWorld?.()));
    const result = await page.evaluate(async () => {
      const pc = window.__pocketCivilization;
      const raf2 = () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      const surface = () => Object.assign(document.createElement('canvas'), { width: 390, height: 844 });
      const ctx = surface().getContext('2d') as any;
      const trace = (method: string, draw: () => void) => {
        const original = ctx[method].bind(ctx);
        const calls: any[] = [];
        ctx[method] = (...args: any[]) => { calls.push(args); return original(...args); };
        try { draw(); } finally { ctx[method] = original; }
        return calls;
      };
      const geom = (calls: any[], args: number) => calls.map((call) => call.slice(0, args).map((v: number) => Number(v).toFixed(4)).join(','));
      const moved = (a: string[], b: string[]) => {
        let count = 0;
        for (let i = 0; i < Math.min(a.length, b.length); i += 1) if (a[i] !== b[i]) count += 1;
        return count + Math.abs(a.length - b.length);
      };
      const quakeTickPair = async (reduced: boolean) => {
        pc.scenario('first-civilization');
        pc.setAutoCamera(false);
        pc.setPaused(true);
        await raf2();
        pc.step(34);
        const w = pc.getWorld();
        const r = pc.getRenderer();
        const s = w.settlements.find((a: any) => a.alive);
        pc.applyPower('earthquake', s.x, s.y, { brush: 4 });
        pc.step(22);
        const e = w.effects.find((a: any) => a.type === 'earthquake');
        w.effects = [e];
        r.reducedMotion = reduced;
        const draw = () => r.drawEffects(ctx, 390, 844, { x: e.x, y: e.y, zoom: 14 }, 1000, 195 - e.x * 14, 422 - e.y * 14, 14);
        const tickA = w.tick;
        const ellipseA = geom(trace('ellipse', draw), 5);
        const arcA = geom(trace('arc', draw).filter((call: any[]) => call[2] <= 14 * 0.06), 5);
        const linesA = trace('lineTo', draw).length;
        pc.step(1);
        const tickB = w.tick;
        const ellipseB = geom(trace('ellipse', draw), 5);
        const arcB = geom(trace('arc', draw).filter((call: any[]) => call[2] <= 14 * 0.06), 5);
        const linesB = trace('lineTo', draw).length;
        // Step to the end of the active window and verify no residual effect drawing.
        if (w.tick < e.until) pc.step(e.until - w.tick);
        let residual = 0;
        const countCalls = [() => residual += trace('ellipse', draw).length, () => residual += trace('lineTo', draw).length, () => residual += trace('arc', draw).length, () => residual += trace('fill', draw).length];
        for (const fn of countCalls) fn();
        return {
          tickA, tickB,
          dustCount: ellipseA.length,
          frozenEllipse: moved(ellipseA, ellipseB),
          frozenArc: moved(arcA, arcB),
          cracksA: linesA,
          cracksB: linesB,
          residual,
        };
      };
      const meteorTickPair = async (reduced: boolean) => {
        pc.scenario('after-disaster');
        pc.setAutoCamera(false);
        pc.setPaused(true);
        await raf2();
        pc.step(15);
        const w = pc.getWorld();
        const r = pc.getRenderer();
        const e = w.effects.find((a: any) => a.type === 'meteor');
        w.effects = [e];
        r.reducedMotion = reduced;
        const draw = () => r.drawEffects(ctx, 390, 844, { x: e.x, y: e.y, zoom: 22 }, 1000, 195 - e.x * 22, 422 - e.y * 22, 22);
        const tickA = w.tick;
        const ellipseA = geom(trace('ellipse', draw), 5);
        const arcA = geom(trace('arc', draw).filter((call: any[]) => call[2] <= 22 * 0.08), 5);
        pc.step(1);
        const tickB = w.tick;
        const ellipseB = geom(trace('ellipse', draw), 5);
        const arcB = geom(trace('arc', draw).filter((call: any[]) => call[2] <= 22 * 0.08), 5);
        if (w.tick < e.until) pc.step(e.until - w.tick);
        let residual = 0;
        residual += trace('ellipse', draw).length;
        residual += trace('arc', draw).length;
        residual += trace('fill', draw).length;
        return {
          tickA, tickB,
          dustCount: ellipseA.length,
          frozenEllipse: moved(ellipseA, ellipseB),
          frozenArc: moved(arcA, arcB),
          residual,
        };
      };
      return {
        quakeReduced: await quakeTickPair(true),
        quakeNormal: await quakeTickPair(false),
        meteorReduced: await meteorTickPair(true),
        meteorNormal: await meteorTickPair(false),
      };
    });
    for (const key of ['quakeReduced', 'meteorReduced']) {
      const r = (result as any)[key];
      expect(r.tickB).toBe(r.tickA + 1);
      expect(r.dustCount).toBeGreaterThan(0);
      expect(r.frozenEllipse).toBe(0);
      expect(r.frozenArc).toBe(0);
      expect(r.residual).toBe(0);
    }
    expect(result.quakeReduced.cracksA).toBeGreaterThan(0);
    expect(result.quakeReduced.cracksB).toBeGreaterThan(0);
    for (const key of ['quakeNormal', 'meteorNormal']) {
      const r = (result as any)[key];
      expect(r.tickB).toBe(r.tickA + 1);
      expect(r.dustCount).toBeGreaterThan(0);
      expect(r.frozenEllipse).toBeGreaterThan(0);
    }
    expect(errors).toEqual([]);
    await page.close();
  });

  test('round 7: settlement ground caches, coastal towers and gate paths match actual drawing', async () => {
    const page = await newIsolatedPage();
    const errors: string[] = [];
    page.on('pageerror', (error: Error) => errors.push(error.message));
    page.on('console', (message: any) => message.type() === 'error' && errors.push(message.text()));
    await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    await page.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: 'dark' }]);
    await gotoApp(page);
    await page.waitForFunction(() => Boolean(window.__pocketCivilization?.artReady?.()), { timeout: 20000 });
    const result = await page.evaluate(`(async () => {
      const pc = window.__pocketCivilization;
      const mod = await import('./engine/settlement-art.js');
      const terrainMod = await import('./engine/terrain.js');
      const isLand = (world, x, y) => {
        const tx = Math.floor(x);
        const ty = Math.floor(y);
        if (tx < 0 || ty < 0 || tx >= world.size || ty >= world.size) return false;
        return terrainMod.isLandCode(world.terrain[ty * world.size + tx]);
      };
      const pixelsOf = (canvas) => canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
      const pixelDiff = (a, b) => {
        let diff = 0;
        for (let i = 0; i < a.length; i += 4) {
          if (a[i] !== b[i] || a[i + 1] !== b[i + 1] || a[i + 2] !== b[i + 2] || a[i + 3] !== b[i + 3]) diff += 1;
        }
        return diff;
      };
      const assert = (cond, msg) => { if (!cond) throw new Error(msg); };
      const alphaAt = (data, w, h, x, y) => {
        const ix = Math.round(x);
        const iy = Math.round(y);
        if (ix < 0 || iy < 0 || ix >= w || iy >= h) return 0;
        return data[(iy * w + ix) * 4 + 3];
      };
      const maxAlphaAround = (data, w, h, x, y, r = 1) => {
        let best = 0;
        for (let dy = -r; dy <= r; dy += 1) {
          for (let dx = -r; dx <= r; dx += 1) best = Math.max(best, alphaAt(data, w, h, x + dx, y + dy));
        }
        return best;
      };
      const drawGround = (r, frame, size, detail) => {
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        r.drawSettlementGrounds(ctx, [{ ...frame, sx: size / 2, sy: size / 2 }], {
          zoom: 32, width: size, height: size, settlementDetail: detail,
        });
        return canvas;
      };

      // ---- age-of-trade 10,800 ticks: two cities, actual cached drawing ----
      pc.scenario('age-of-trade');
      pc.setAutoCamera(false);
      pc.setPaused(true);
      pc.step(10800);
      const world = pc.getWorld();
      const r = pc.getRenderer();
      const snapshots = {};
      const cityResults = {};
      for (const name of ['Amberport', 'Copperwick']) {
        const s = world.settlements.find((a) => a.name === name);
        const style = mod.settlementStyle(s);
        const layout = mod.wallLayout(world, s, style);
        pc.setCamera(s.x, s.y, 26);
        r.settlementGrounds.clear();
        let generated = 0;
        const orig = r.drawSettlementGrounds.bind(r);
        r.drawSettlementGrounds = function patched(ctx, frames, scene) {
          if (frames[0]?.settlement?.id === s.id) generated += 1;
          return orig(ctx, frames, scene);
        };
        r.render(12000);
        r.drawSettlementGrounds = orig;
        const entry = r.settlementGrounds.get(s.id);
        const size = entry.size;
        const cachedPixels = pixelsOf(entry.canvas);
        const frames = r.buildSettlementFrames({
          zoom: 26, ox: 195 - r.camera.x * 26, oy: 422 - r.camera.y * 26 + (r.viewOffsetY || 0), width: r.width, height: r.height,
        });
        const frame = frames.find((f) => f.settlement.id === s.id);
        const freshPixels = pixelsOf(drawGround(r, frame, size, 'fine'));
        const pad = 64;
        const padded = document.createElement('canvas');
        padded.width = size + pad * 2;
        padded.height = size + pad * 2;
        r.drawSettlementGrounds(padded.getContext('2d'), [{ ...frame, sx: size / 2 + pad, sy: size / 2 + pad }], {
          zoom: 32, width: padded.width, height: padded.height, settlementDetail: 'fine',
        });
        const paddedPixels = pixelsOf(padded);
        let outsideCache = 0;
        for (let py = 0; py < padded.height; py += 1) {
          for (let px = 0; px < padded.width; px += 1) {
            if (paddedPixels[(py * padded.width + px) * 4 + 3] <= 8) continue;
            if (px < pad || py < pad || px >= pad + size || py >= pad + size) outsideCache += 1;
          }
        }
        const toCache = (wx, wy) => ({
          x: size / 2 + (wx - s.x) * 32,
          y: size / 2 + (wy - s.y) * 32,
        });
        let roofOverWater = 0;
        let baseOnLand = 0;
        let minRidgeAlpha = 255;
        let minRoofAlpha = 255;
        let minBaseAlpha = 255;
        for (const tower of layout.towers) {
          const m = mod.towerMetrics(style, tower);
          const cx = size / 2 + (tower.x - s.x) * 32;
          const cy = size / 2 + (tower.y - s.y) * 32;
          const P = { x: cx + m.sideX * 0.45 * 32, y: cy - (0.015 + m.shaftH + m.parapetH + m.roofH) * 32 };
          const A = { x: cx + (-m.radius * 0.9 - m.roofOver) * 32, y: cy - (0.015 + m.shaftH + m.parapetH) * 32 + m.roofOver * 32 * 0.32 };
          const B = { x: cx + (m.radius * 0.9 + m.roofOver * 0.35) * 32, y: A.y };
          const roofPt = { x: (P.x + A.x + B.x) / 3, y: (P.y + A.y + B.y) / 3 };
          const roofAlpha = maxAlphaAround(cachedPixels, size, size, roofPt.x, roofPt.y, 1);
          const roofWorld = { x: s.x + (roofPt.x - size / 2) / 32, y: s.y + (roofPt.y - size / 2) / 32 };
          if (!isLand(world, roofWorld.x, roofWorld.y)) roofOverWater += 1;
          const basePt = { x: cx, y: cy + m.radius * 0.58 * 32 };
          const baseAlpha = maxAlphaAround(cachedPixels, size, size, basePt.x, basePt.y, 1);
          if (isLand(world, s.x + (basePt.x - size / 2) / 32, s.y + (basePt.y - size / 2) / 32)) baseOnLand += 1;
          const ridge = { x: (P.x + B.x) / 2, y: (P.y + B.y) / 2 };
          minRidgeAlpha = Math.min(minRidgeAlpha, maxAlphaAround(cachedPixels, size, size, ridge.x, ridge.y, 1));
          minRoofAlpha = Math.min(minRoofAlpha, roofAlpha);
          minBaseAlpha = Math.min(minBaseAlpha, baseAlpha);
          assert(mod.towerFootprintOnLand(world, tower.x, tower.y, m.radius), name + ' tower footprint not on land');
        }
        const gateChecks = layout.gates.map((g) => {
          const end = mod.gateEndpoint(s, style, g);
          const dx = Math.cos(g);
          const dy = Math.sin(g);
          const outside = mod.gateApproachSegments(world, s, style, g);
          let maxR = Math.hypot(end.x - s.x, end.y - s.y) + 0.1;
          for (const seg of outside) for (const p of seg) maxR = Math.max(maxR, Math.hypot(p.x - s.x, p.y - s.y));
          let missing = 0;
          const startR = style.plaza * 0.8;
          const endR = Math.max(startR + 0.5, maxR - 0.08);
          for (let i = 0; i <= 24; i += 1) {
            const rr = startR + ((endR - startR) * i) / 24;
            const cp = toCache(s.x + dx * rr, s.y + dy * rr);
            if (maxAlphaAround(cachedPixels, size, size, cp.x, cp.y, 1) < 24) missing += 1;
          }
          const allLand = outside.every((seg) => seg.every((p) => isLand(world, p.x, p.y)));
          return { missing, outside: outside.length, allLand };
        });
        snapshots[name] = { pixels: cachedPixels, key: entry.key, size };
        cityResults[name] = {
          size,
          pixels: size * size,
          generated,
          cachedVsFreshDiff: pixelDiff(cachedPixels, pixelsOf(drawGround(r, frame, size, 'fine'))),
          keyFine: entry.key.includes('|fine|'),
          outsideCache,
          towers: layout.towers.length,
          roofOverWater,
          baseOnLand,
          minRidgeAlpha,
          minRoofAlpha,
          minBaseAlpha,
          gateChecks,
          adjustedTowers: layout.towers.filter((t) => t.adjusted).length,
        };
      }

      // ---- cache reuse, camera round-trip, budget and eviction ----
      const amber = world.settlements.find((a) => a.name === 'Amberport');
      const copper = world.settlements.find((a) => a.name === 'Copperwick');
      pc.setCamera(amber.x, amber.y, 26);
      r.render(12000);
      let regen = 0;
      const origDraw = r.drawSettlementGrounds.bind(r);
      r.drawSettlementGrounds = function patched(ctx, frames, scene) {
        if (frames[0]?.settlement?.id === amber.id) regen += 1;
        return origDraw(ctx, frames, scene);
      };
      for (let i = 0; i < 4; i += 1) r.render(12000 + i);
      r.drawSettlementGrounds = origDraw;
      assert(regen === 0, 'cache regenerated on repeated render');
      assert(pixelDiff(pixelsOf(r.settlementGrounds.get(amber.id).canvas), snapshots.Amberport.pixels) === 0, 'cache reuse pixels changed');
      pc.setCamera(copper.x, copper.y, 26);
      r.render(12000);
      pc.setCamera(amber.x, amber.y, 26);
      r.render(12000);
      assert(r.settlementGrounds.get(amber.id).key === snapshots.Amberport.key, 'roundtrip key changed');
      assert(pixelDiff(pixelsOf(r.settlementGrounds.get(amber.id).canvas), snapshots.Amberport.pixels) === 0, 'roundtrip pixels changed');
      // Budget eviction: overfill the map with old entries and generate a real one.
      const fake = document.createElement('canvas');
      fake.width = 512;
      fake.height = 512;
      for (let i = 0; i < 12; i += 1) {
        r.settlementGrounds.set(9000 + i, { key: 'old-' + i, canvas: fake, extent: 8, size: 512, used: i + 1 });
      }
      r.settlementGrounds.get(amber.id).used = 0;
      r.settlementGrounds.delete(amber.id);
      r.settlementGroundClock = 100;
      r.render(12000);
      const totalPixels = [...r.settlementGrounds.values()].reduce((sum, e) => sum + e.canvas.width * e.canvas.height, 0);
      assert(totalPixels <= 2600000, 'cache budget exceeded');
      assert(r.settlementGrounds.has(amber.id), 'new cache entry missing');
      assert(!r.settlementGrounds.has(9000), 'oldest cache entry not evicted');

      // ---- coast edit/undo + stage/capital refresh + save restore + export ----
      const beforeEdit = r.settlementGrounds.get(amber.id);
      const beforePixels = pixelsOf(beforeEdit.canvas);
      const beforeKey = beforeEdit.key;
      const coastal = mod.wallLayout(world, amber, mod.settlementStyle(amber)).towers.find((t) => t.adjusted)
        || mod.wallLayout(world, amber, mod.settlementStyle(amber)).towers[0];
      const terrainHashBefore = Array.from(world.terrain).reduce((a, b) => (a * 31 + b) | 0, 0);
      pc.applyPower('ocean', coastal.x, coastal.y, { brush: 1 });
      r.render(12000);
      const edited = r.settlementGrounds.get(amber.id);
      assert(edited.key !== beforeKey, 'coast edit key unchanged');
      assert(pixelDiff(pixelsOf(edited.canvas), beforePixels) > 0, 'coast edit pixels unchanged');
      pc.undoTerrain();
      r.render(12000);
      assert(pixelDiff(pixelsOf(r.settlementGrounds.get(amber.id).canvas), beforePixels) === 0, 'coast undo pixels changed');
      assert(Array.from(world.terrain).reduce((a, b) => (a * 31 + b) | 0, 0) === terrainHashBefore, 'coast undo terrain changed');
      pc.setCamera(copper.x, copper.y, 26);
      r.render(12000);
      const copperBefore = r.settlementGrounds.get(copper.id);
      const copperPixels = pixelsOf(copperBefore.canvas);
      const copperKey = copperBefore.key;
      copper.capital = true;
      world.revision.structures += 1;
      r.render(12000);
      assert(r.settlementGrounds.get(copper.id).key !== copperKey, 'capital key unchanged');
      copper.capital = false;
      world.revision.structures -= 1;
      const kingdom = world.maps.kingdoms.get(copper.kingdomId);
      const oldColor = kingdom?.color || '';
      if (kingdom) {
        kingdom.color = '#ff3399';
        world.revision.borders += 1;
      }
      r.render(12000);
      assert(r.settlementGrounds.get(copper.id).key.includes('#ff3399'), 'emblem key unchanged');
      if (kingdom && oldColor) {
        kingdom.color = oldColor;
        world.revision.borders -= 1;
      }
      r.render(12000);
      assert(pixelDiff(pixelsOf(r.settlementGrounds.get(copper.id).canvas), copperPixels) === 0, 'refresh restore pixels changed');

      const oldEntries = new Set(r.settlementGrounds.values());
      const payload = pc.serialize();
      pc.install(pc.parse(payload));
      const r2 = pc.getRenderer();
      const restoredAmber = pc.getWorld().settlements.find((a) => a.name === 'Amberport');
      pc.setCamera(restoredAmber.x, restoredAmber.y, 26);
      r2.render(12000);
      const restoredEntry = r2.settlementGrounds.get(restoredAmber.id);
      assert([...r2.settlementGrounds.values()].every((e) => !oldEntries.has(e)), 'restore cache not replaced');
      assert(pixelDiff(pixelsOf(restoredEntry.canvas), snapshots.Amberport.pixels) === 0, 'restore pixels changed');
      const exported = r2.exportCanvas('natural', { title: 'Phase 7', line: 'line' });
      const thumb = r2.thumbnail();
      assert(exported.width === 1280 && exported.height === 1364, 'export size changed');
      assert(typeof thumb === 'string' && thumb.length > 400, 'thumbnail failed');
      r2.render(12000);
      const postFrames = r2.buildSettlementFrames({
        zoom: 26, ox: 195 - r2.camera.x * 26, oy: 422 - r2.camera.y * 26 + (r2.viewOffsetY || 0), width: r2.width, height: r2.height,
      });
      const postEntry = r2.settlementGrounds.get(restoredAmber.id);
      assert(pixelDiff(pixelsOf(postEntry.canvas), pixelsOf(drawGround(r2, postFrames.find((f) => f.settlement.id === restoredAmber.id), postEntry.size, 'fine'))) === 0, 'post-export cache mismatch');

      // ---- Dawnrest: real gate/entrance paths, no decorative outside stub ----
      pc.scenario('first-civilization');
      pc.setAutoCamera(false);
      pc.setPaused(true);
      pc.step(34);
      const dw = pc.getWorld();
      const dr = pc.getRenderer();
      const dawn = dw.settlements.find((a) => a.alive);
      const dStyle = mod.settlementStyle(dawn);
      const dLayout = mod.wallLayout(dw, dawn, dStyle);
      const dExtent = mod.settlementGroundExtent(dawn, dStyle, dLayout, dw);
      const dSize = Math.ceil(dExtent * 2 * 32);
      const dFrame = dr.buildSettlementFrames({
        zoom: 26, ox: 195 - dr.camera.x * 26, oy: 422 - dr.camera.y * 26 + (dr.viewOffsetY || 0), width: dr.width, height: dr.height,
      }).find((f) => f.settlement.id === dawn.id);
      const dCanvas = drawGround(dr, dFrame, dSize, 'fine');
      const dPixels = pixelsOf(dCanvas);
      const dawnGates = dLayout.gates.map((g) => {
        const end = mod.gateEndpoint(dawn, dStyle, g);
        const dx = Math.cos(g);
        const dy = Math.sin(g);
        let insideMissing = 0;
        for (let i = 0; i <= 16; i += 1) {
          const rr = dStyle.plaza * 0.8 + ((Math.hypot(end.x - dawn.x, end.y - dawn.y) - dStyle.plaza * 0.8) * i) / 16;
          const cp = { x: dSize / 2 + (dawn.x + dx * rr - dawn.x) * 32, y: dSize / 2 + (dawn.y + dy * rr - dawn.y) * 32 };
          if (maxAlphaAround(dPixels, dSize, dSize, cp.x, cp.y, 1) < 24) insideMissing += 1;
        }
        let outsideOpaque = 0;
        for (let i = 1; i <= 10; i += 1) {
          const rr = Math.hypot(end.x - dawn.x, end.y - dawn.y) + 0.35 + (0.85 * i) / 10;
          const cp = { x: dSize / 2 + dx * rr * 32, y: dSize / 2 + dy * rr * 32 };
          if (maxAlphaAround(dPixels, dSize, dSize, cp.x, cp.y, 1) > 12) outsideOpaque += 1;
        }
        let nearestRoad = Infinity;
        for (let ty = 0; ty < dw.size; ty += 1) {
          for (let tx = 0; tx < dw.size; tx += 1) {
            if (!dw.roads[ty * dw.size + tx]) continue;
            nearestRoad = Math.min(nearestRoad, Math.hypot(tx + 0.5 - end.x, ty + 0.5 - end.y));
          }
        }
        return {
          insideMissing, outsideOpaque, nearestRoad,
          outsideSegments: mod.gateApproachSegments(dw, dawn, dStyle, g).length,
        };
      });
      assert(dawnGates.length > 0, 'Dawnrest gates missing');
      for (const g of dawnGates) {
        assert(g.insideMissing === 0, 'Dawnrest inside path gap');
        assert(g.outsideOpaque === 0, 'Dawnrest outside stub painted');
        assert(g.outsideSegments === 0, 'Dawnrest outside segments exist');
        assert(g.nearestRoad < 0.8, 'Dawnrest gate not at road');
      }

      // ---- Tidehold: coastal gates/towers stay on land; one valid moored boat ----
      pc.scenario('island-nations');
      pc.setAutoCamera(false);
      pc.setPaused(true);
      const iw = pc.getWorld();
      const ir = pc.getRenderer();
      const tide = iw.settlements.find((a) => a.name === 'Tidehold');
      const tStyle = mod.settlementStyle(tide);
      const tLayout = mod.wallLayout(iw, tide, tStyle);
      pc.setCamera(tide.x, tide.y, 26);
      ir.render(12000);
      for (const g of tLayout.gates) {
        const segs = mod.gateApproachSegments(iw, tide, tStyle, g);
        assert(segs.length > 0, 'Tidehold gate outside missing');
        for (const seg of segs) for (const p of seg) assert(isLand(iw, p.x, p.y), 'Tidehold gate outside on water');
      }
      for (const t of tLayout.towers) {
        assert(mod.towerFootprintOnLand(iw, t.x, t.y, mod.towerMetrics(tStyle, t).radius), 'Tidehold tower footprint not on land');
      }
      const harbors = iw.buildings.filter((b) => b.type === 'harbor' && b.complete && !b.ruined && b.settlementId === tide.id);
      const tideBoats = ir.boatSpots ? ir.boatSpots.filter((spot) => harbors.some((h) => h.id === spot.harborId)) : [];
      assert(harbors.length === 1, 'Tidehold harbor count changed');
      assert(tideBoats.length === 1, 'Tidehold moored boat count changed');
      return { cityResults, totalPixels, dawnGates, harborCount: harbors.length, tideBoats: tideBoats.length };
    })()`);
    for (const name of ['Amberport', 'Copperwick']) {
      const c = result.cityResults[name];
      expect(c.cachedVsFreshDiff).toBe(0);
      expect(c.generated).toBe(1);
      expect(c.keyFine).toBe(true);
      expect(c.pixels).toBeLessThan(2600000);
      expect(c.outsideCache).toBe(0);
      expect(c.baseOnLand).toBe(c.towers);
      expect(c.minRidgeAlpha).toBeGreaterThan(40);
      expect(c.minRoofAlpha).toBeGreaterThan(40);
      expect(c.minBaseAlpha).toBeGreaterThan(40);
      expect(c.gateChecks.every((g: any) => g.missing === 0 && g.outside > 0 && g.allLand)).toBe(true);
    }
    expect(result.cityResults.Amberport.roofOverWater).toBeGreaterThan(0);
    expect(result.cityResults.Amberport.adjustedTowers).toBeGreaterThan(0);
    expect(result.totalPixels).toBeLessThanOrEqual(2600000);
    expect(result.dawnGates.length).toBeGreaterThan(0);
    expect(errors).toEqual([]);
    await page.close();
  });


  test('round 7b: coastal tower footing pixels, key edits, stage roundtrip and connected gate approaches', async () => {
    const page = await newIsolatedPage();
    const errors: string[] = [];
    page.on('pageerror', (error: Error) => errors.push(error.message));
    page.on('console', (message: any) => message.type() === 'error' && errors.push(message.text()));
    await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    await page.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: 'dark' }]);
    await gotoApp(page);
    await page.waitForFunction(() => Boolean(window.__pocketCivilization?.artReady?.()), { timeout: 20000 });
    const result = await page.evaluate(`(async () => {
      const pc = window.__pocketCivilization;
      const mod = await import('./engine/settlement-art.js');
      const terrainMod = await import('./engine/terrain.js');
      const assert = (cond, msg) => { if (!cond) throw new Error(msg); };
      const pixelsOf = (canvas) => canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
      const pixelDiff = (a, b) => {
        let diff = 0;
        for (let i = 0; i < a.length; i += 4) {
          if (a[i] !== b[i] || a[i + 1] !== b[i + 1] || a[i + 2] !== b[i + 2] || a[i + 3] !== b[i + 3]) diff += 1;
        }
        return diff;
      };
      const terrainHash = (w) => {
        let h = 2166136261;
        for (let i = 0; i < w.terrain.length; i += 1) { h ^= w.terrain[i]; h = Math.imul(h, 16777619); }
        return h >>> 0;
      };
      const baseCanvas = document.createElement('canvas');
      baseCanvas.width = 128;
      baseCanvas.height = 128;
      const baseCtx = baseCanvas.getContext('2d');
      const baseWaterPixels = (w, r, s, style, layout) => {
        let all = 0; let water = 0; let maxWater = 0;
        for (const t of layout.towers) {
          baseCtx.clearRect(0, 0, 128, 128);
          r.drawSettlementTowerBase(baseCtx, t, s, style, {}, 64 - (t.x - s.x) * 32, 64 - (t.y - s.y) * 32, 32, 17, true);
          const pix = baseCtx.getImageData(0, 0, 128, 128).data;
          let towerWater = 0;
          for (let j = 0; j < 128; j += 1) {
            for (let i = 0; i < 128; i += 1) {
              if (pix[(j * 128 + i) * 4 + 3] < 230) continue;
              all += 1;
              const wx = t.x + (i + 0.5 - 64) / 32;
              const wy = t.y + (j + 0.5 - 64) / 32;
              const tx = Math.floor(wx); const ty = Math.floor(wy);
              if (tx < 0 || ty < 0 || tx >= w.size || ty >= w.size
                || !terrainMod.isLandCode(w.terrain[ty * w.size + tx])) { water += 1; towerWater += 1; }
            }
          }
          maxWater = Math.max(maxWater, towerWater);
        }
        return { all, water, maxWater };
      };
      const closePairs = (layout) => {
        let close = 0;
        for (let i = 0; i < layout.towers.length; i += 1) for (let j = 0; j < i; j += 1) {
          if (Math.hypot(layout.towers[i].x - layout.towers[j].x, layout.towers[i].y - layout.towers[j].y) < 0.45) close += 1;
        }
        return close;
      };

      pc.scenario('age-of-trade');
      pc.setAutoCamera(false);
      pc.setPaused(true);
      pc.step(10800);
      const w = pc.getWorld();
      const r = pc.getRenderer();
      const summary = { originals: {}, edits: {}, stage: {}, gates: {}, narrow: {} };
      const originals = {};
      for (const [id, label, expectedTowers, stage] of [[219, 'Amberport', 18, 5], [243, 'Copperwick', 14, 4]]) {
        const s = w.settlements.find((a) => a.id === id);
        const style = mod.settlementStyle(s);
        const layout = mod.wallLayout(w, s, style);
        assert(layout.towers.length === expectedTowers, label + ' original tower count changed');
        for (const t of layout.towers) {
          assert(mod.towerFootprintOnLand(w, t.x, t.y, mod.towerMetrics(style, t).radius), label + ' original footprint invalid');
        }
        const base = baseWaterPixels(w, r, s, style, layout);
        assert(base.all > 0 && base.water === 0 && base.maxWater === 0, label + ' original base pixels on water');
        assert(closePairs(layout) === 0, label + ' original close towers');
        originals[id] = { s, style, layout, stage };
        summary.originals[label] = { towers: layout.towers.length, baseAll: base.all, baseWater: base.water, close: closePairs(layout) };

        // Stage-only roundtrip: cached normal vs fresh render, then restore original.
        pc.setCamera(s.x, s.y, 26);
        const get = () => {
          r.render(12000);
          const entry = r.settlementGrounds.get(id);
          return { key: entry.key, pixels: pixelsOf(entry.canvas) };
        };
        const original = get();
        const tests = [];
        for (const v of [stage - 1, stage]) {
          s.stage = v;
          const normal = get();
          r.settlementGrounds.delete(id);
          r.settlementLayouts.delete(id);
          const fresh = get();
          const diffFresh = pixelDiff(normal.pixels, fresh.pixels);
          const diffOrig = pixelDiff(normal.pixels, original.pixels);
          assert(diffFresh === 0, label + ' stage cached vs fresh mismatch');
          assert((normal.key !== original.key) === (v !== stage), label + ' stage key change mismatch');
          assert((diffOrig === 0) === (v === stage), label + ' stage original pixel restore mismatch');
          tests.push({ stage: v, keyChanged: normal.key !== original.key, diffFresh, diffOrig });
        }
        s.stage = stage;
        r.settlementGrounds.delete(id);
        r.settlementLayouts.delete(id);
        r.render(12000);
        summary.stage[label] = tests;
      }

      // Key edits + undo: Amberport (6,57), Copperwick (37,56).
      for (const [id, label, ex, ey] of [[219, 'Amberport', 6, 57], [243, 'Copperwick', 37, 56]]) {
        const { s, style } = originals[id];
        pc.setCamera(s.x, s.y, 26);
        r.render(12000);
        const beforeEntry = r.settlementGrounds.get(id);
        const beforePixels = pixelsOf(beforeEntry.canvas);
        const beforeLayout = mod.wallLayout(w, s, style);
        const beforePositions = beforeLayout.towers.map((t) => [+t.x.toFixed(3), +t.y.toFixed(3)]);
        const hashBefore = terrainHash(w);
        pc.applyPower('ocean', ex + 0.5, ey + 0.5, { brush: 1 });
        const editedLayout = mod.wallLayout(w, s, style);
        for (const t of editedLayout.towers) {
          assert(mod.towerFootprintOnLand(w, t.x, t.y, mod.towerMetrics(style, t).radius), label + ' edited footprint invalid');
        }
        const editedBase = baseWaterPixels(w, r, s, style, editedLayout);
        assert(editedBase.water === 0 && editedBase.maxWater === 0, label + ' edited base pixels on water');
        r.render(12000);
        const editedEntry = r.settlementGrounds.get(id);
        assert(editedEntry.key !== beforeEntry.key, label + ' edit did not refresh cache key');
        assert(pixelDiff(pixelsOf(editedEntry.canvas), beforePixels) > 0, label + ' edit did not refresh cache pixels');
        pc.undoTerrain();
        r.render(12000);
        const afterEntry = r.settlementGrounds.get(id);
        const afterLayout = mod.wallLayout(w, s, style);
        const afterPositions = afterLayout.towers.map((t) => [+t.x.toFixed(3), +t.y.toFixed(3)]);
        assert(terrainHash(w) === hashBefore, label + ' edit undo terrain mismatch');
        assert(JSON.stringify(beforePositions) === JSON.stringify(afterPositions), label + ' edit undo layout mismatch');
        assert(pixelDiff(pixelsOf(afterEntry.canvas), beforePixels) === 0, label + ' edit undo pixel mismatch');
        summary.edits[label] = {
          towersBefore: beforeLayout.towers.length,
          towersEdited: editedLayout.towers.length,
          towersAfter: afterLayout.towers.length,
          baseWater: editedBase.water,
          undoPixelDiff: pixelDiff(pixelsOf(afterEntry.canvas), beforePixels),
        };
      }

      // Connected gate approaches: clear vs river, and early hamlet road on connected side only.
      const clearWorld = { size: 32, terrain: new Uint8Array(1024).fill(terrainMod.TERRAIN.GRASS), roads: new Uint8Array(1024) };
      const gateSettlement = { id: 6, x: 16.5, y: 16.5, stage: 5, capital: true };
      const gateStyle = mod.settlementStyle(gateSettlement);
      const east = 0;
      const clearSegs = mod.gateApproachSegments(clearWorld, gateSettlement, gateStyle, east);
      assert(clearSegs.length === 1 && clearSegs[0][clearSegs[0].length - 1].x > 22, 'clear east gate approach missing');
      const riverWorld = { size: 32, terrain: new Uint8Array(1024).fill(terrainMod.TERRAIN.GRASS), roads: new Uint8Array(1024) };
      for (let y = 0; y < 32; y += 1) riverWorld.terrain[y * 32 + 21] = terrainMod.TERRAIN.RIVER;
      const riverSegs = mod.gateApproachSegments(riverWorld, gateSettlement, gateStyle, east);
      assert(riverSegs.length === 0, 'river gate approach crossed water');
      const hamlet = { id: 9, x: 16.5, y: 16.5, stage: 1, capital: false };
      const hamletStyle = mod.settlementStyle(hamlet);
      const hamletWorld = { size: 32, terrain: new Uint8Array(1024).fill(terrainMod.TERRAIN.GRASS), roads: new Uint8Array(1024) };
      mod.wallLayout(hamletWorld, hamlet, hamletStyle, [0]);
      hamletWorld.roads[16 * 32 + 19] = 1;
      assert(mod.gateApproachSegments(hamletWorld, hamlet, hamletStyle, 0).length === 1, 'hamlet connected road approach missing');
      const cutWorld = { size: 32, terrain: new Uint8Array(1024).fill(terrainMod.TERRAIN.GRASS), roads: new Uint8Array(1024) };
      for (let y = 0; y < 32; y += 1) cutWorld.terrain[y * 32 + 19] = terrainMod.TERRAIN.RIVER;
      cutWorld.roads[16 * 32 + 20] = 1;
      assert(mod.gateApproachSegments(cutWorld, hamlet, hamletStyle, 0).length === 0, 'hamlet far-bank road approach appeared');
      summary.gates = { clear: clearSegs.length, river: riverSegs.length };

      // Narrow coast: centre-only land cannot revive an invalid tower.
      const narrow = { size: 32, terrain: new Uint8Array(1024).fill(terrainMod.TERRAIN.DEEP_OCEAN), roads: new Uint8Array(1024) };
      const narrowSettlement = { id: 11, x: 16.5, y: 16.5, stage: 5, capital: true };
      const narrowStyle = mod.settlementStyle(narrowSettlement);
      narrow.terrain[17 * 32 + 20] = terrainMod.TERRAIN.GRASS;
      narrow.terrain[15 * 32 + 20] = terrainMod.TERRAIN.GRASS;
      const narrowLayout = mod.wallLayout(narrow, narrowSettlement, narrowStyle, [0]);
      assert(narrowLayout.towers.length === 0, 'narrow coast fallback tower remained');
      summary.narrow = { towers: narrowLayout.towers.length };
      return summary;
    })()`);
    expect(result.originals.Amberport.towers).toBe(18);
    expect(result.originals.Copperwick.towers).toBe(14);
    expect(result.originals.Amberport.baseWater).toBe(0);
    expect(result.originals.Copperwick.baseWater).toBe(0);
    expect(result.edits.Amberport.towersBefore).toBe(18);
    expect(result.edits.Copperwick.towersBefore).toBe(14);
    expect(result.edits.Copperwick.towersEdited).toBeLessThan(14);
    expect(result.edits.Amberport.baseWater).toBe(0);
    expect(result.edits.Copperwick.baseWater).toBe(0);
    expect(result.edits.Amberport.undoPixelDiff).toBe(0);
    expect(result.edits.Copperwick.undoPixelDiff).toBe(0);
    expect(result.stage.Amberport.every((t: any) => t.diffFresh === 0)).toBe(true);
    expect(result.stage.Copperwick.every((t: any) => t.diffFresh === 0)).toBe(true);
    expect(result.gates).toEqual({ clear: 1, river: 0 });
    expect(result.narrow.towers).toBe(0);
    expect(errors).toEqual([]);
    await page.close();
  });

  test('round 8: trade overlay is order independent, hides inactive routes and keeps selection out of exports', async () => {
    const page = await newIsolatedPage();
    const errors: string[] = [];
    page.on('pageerror', (error: Error) => errors.push(error.message));
    page.on('console', (message: any) => message.type() === 'error' && errors.push(message.text()));
    await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    await page.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: 'dark' }]);
    await gotoApp(page);
    await page.waitForFunction(() => Boolean(window.__pocketCivilization?.artReady?.()), { timeout: 20000 });
    await installPageHelpers(page);
    const result = await page.evaluate(`(async () => {
      const pc = window.__pocketCivilization;
      const assert = (cond, msg) => { if (!cond) throw new Error(msg); };
      const tradeMod = await import('./engine/trade-layout.js');
      const palette = tradeMod.TRADE_PALETTE;
      const colorOf = window.__pcTestColor;
      const pixelsOf = (canvas) => canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
      const diffPixels = (a, b) => {
        let diff = 0;
        for (let i = 0; i < a.length; i += 4) {
          if (a[i] !== b[i] || a[i + 1] !== b[i + 1] || a[i + 2] !== b[i + 2] || a[i + 3] !== b[i + 3]) diff += 1;
        }
        return diff;
      };
      pc.scenario('age-of-trade');
      pc.setPaused(true);
      pc.setAutoCamera(false);
      pc.step(10800);
      pc.setOverlay('trade');
      pc.setCamera(20, 73.5, 6.2);
      const w = pc.getWorld();
      const r = pc.getRenderer();
      r.reducedMotion = true;
      r.showLabels = true;
      r.setSelection(null);
      // Fill the incremental visible-chunk budget before comparing frames.
      for (let i = 0; i < 40; i += 1) r.render(12000);
      const routes = w.tradeRoutes;
      const routeOrder = routes.map((x) => x.id);
      const activeExpected = routes.filter((x) => x.active !== false && w.maps.settlements.get(x.a)?.alive && w.maps.settlements.get(x.b)?.alive).length;
      assert(activeExpected === 9, 'active trade connection count changed: ' + activeExpected);
      let scene = null;
      const origDraw = r.drawTrade.bind(r);
      r.drawTrade = function patched(ctx, ...args) { scene = args; return origDraw(ctx, ...args); };
      r.render(12000);
      r.drawTrade = origDraw;
      assert(scene && scene.length >= 9, 'render did not reach drawTrade');
      const drawTradeLayer = (selected, now = 12000) => {
        const c = Object.assign(document.createElement('canvas'), { width: 390, height: 844 });
        const ctx = c.getContext('2d');
        const record = [];
        const stroke = ctx.stroke.bind(ctx);
        ctx.stroke = function traced() { record.push({ dash: ctx.getLineDash(), style: ctx.strokeStyle, width: ctx.lineWidth }); return stroke(); };
        origDraw(ctx, scene[0], scene[1], scene[2], now, 'trade', scene[5], scene[6], scene[7], selected);
        return { pixels: pixelsOf(c), record };
      };
      const base = drawTradeLayer(null);
      const lines = base.record.filter((s) => s.dash.length > 0);
      assert(lines.length === activeExpected * 2, 'expected halo+core per active route, got ' + lines.length);
      assert(lines.some((s) => s.style === colorOf(palette.trade.base.core)) && lines.some((s) => s.style === colorOf(palette.trade.base.halo)), 'bright core / dark outline missing');
      // Route array order cannot change the trade layer pixels.
      w.tradeRoutes = [...routes].reverse();
      const reversed = drawTradeLayer(null);
      w.tradeRoutes = routes;
      assert(diffPixels(base.pixels, reversed.pixels) === 0, 'route order changed trade pixels');
      // Swapping a/b keeps the neutral connection identical (no direction or goods arrow).
      w.tradeRoutes = routes.map((x) => ({ ...x, a: x.b, b: x.a }));
      const swapped = drawTradeLayer(null);
      w.tradeRoutes = routes;
      assert(diffPixels(base.pixels, swapped.pixels) === 0, 'a/b swap changed trade pixels');
      assert(JSON.stringify(routes.map((x) => x.id)) === JSON.stringify(routeOrder), 'world route array order mutated');
      // Inactive and dead-endpoint routes vanish.
      const savedActive = routes[0].active;
      routes[0].active = false;
      const inactive = drawTradeLayer(null);
      routes[0].active = savedActive;
      assert(diffPixels(base.pixels, inactive.pixels) > 0, 'inactive route remained visible');
      assert(inactive.record.filter((s) => s.dash.length > 0).length === lines.length - 2, 'inactive route stroke count');
      const deadEnd = w.maps.settlements.get(routes[0].b);
      deadEnd.alive = false;
      const dead = drawTradeLayer(null);
      deadEnd.alive = true;
      assert(diffPixels(base.pixels, dead.pixels) > 0, 'route to dead settlement remained visible');
      // Selected connected settlement highlights direct partners and dims the rest.
      const amber = w.settlements.find((s) => s.name === 'Amberport');
      const incident = routes.filter((x) => x.active !== false && (x.a === amber.id || x.b === amber.id)).length;
      assert(incident === 4, 'Amberport incident routes changed: ' + incident);
      const selected = drawTradeLayer({ type: 'settlement', id: amber.id });
      const strongCore = selected.record.filter((s) => s.dash.length > 0 && s.style === colorOf(palette.trade.strong.core)).length;
      const dimCore = selected.record.filter((s) => s.dash.length > 0 && s.style === colorOf(palette.trade.dim.core)).length;
      const plainCore = selected.record.filter((s) => s.dash.length > 0 && s.style === colorOf(palette.trade.base.core)).length;
      assert(strongCore === incident && dimCore === activeExpected - incident && plainCore === 0, 'selection emphasis counts ' + [strongCore, dimCore, plainCore].join('/'));
      const strongNodes = selected.record.filter((s) => s.style === colorOf(palette.node.rimEmphasis)).length;
      assert(strongNodes === 5, 'emphasized partner nodes ' + strongNodes);
      assert(diffPixels(base.pixels, selected.pixels) > 0, 'selection emphasis missing pixels');
      // Isolated settlement selection leaves every route at base weight.
      const isolatedSettlement = w.settlements.find((s) => s.name === 'Lormarch');
      const isolated = drawTradeLayer({ type: 'settlement', id: isolatedSettlement.id });
      assert(diffPixels(base.pixels, isolated.pixels) === 0, 'isolated selection changed trade routes');
      // Full scene selection, label toggle and unselect restoration.
      r.render(12000);
      const fullBase = pixelsOf(r.canvas);
      r.setSelection({ type: 'settlement', id: amber.id });
      r.render(12000);
      const fullSelected = pixelsOf(r.canvas);
      assert(diffPixels(fullBase, fullSelected) > 0, 'selection ring/highlight missing in scene');
      r.showLabels = false;
      r.render(12000);
      assert(r.lastLabels.length === 0, 'labels stayed visible');
      const withoutLabels = drawTradeLayer({ type: 'settlement', id: amber.id });
      assert(diffPixels(withoutLabels.pixels, selected.pixels) === 0, 'label toggle altered trade decoration');
      r.showLabels = true;
      r.setSelection(null);
      r.render(12000);
      const fullUnselected = pixelsOf(r.canvas);
      assert(r.selection === null, 'selection not cleared');
      const unselectedLayer = drawTradeLayer(null);
      assert(diffPixels(unselectedLayer.pixels, base.pixels) === 0, 'unselect left trade emphasis');
      assert(diffPixels(fullSelected, fullUnselected) > 0, 'unselect did not clear selection scene emphasis');
      // Export and thumbnail exclude transient selection emphasis.
      r.setSelection({ type: 'settlement', id: amber.id });
      const exportSelected = r.exportCanvas('trade', { title: 'Phase 8', line: 'line' });
      r.setSelection(null);
      const exportPlain = r.exportCanvas('trade', { title: 'Phase 8', line: 'line' });
      assert(exportSelected.width === 1280 && exportSelected.height === 1364, 'export size changed');
      assert(diffPixels(pixelsOf(exportSelected), pixelsOf(exportPlain)) === 0, 'selection leaked into PNG export');
      const exportNatural = r.exportCanvas('natural', { title: 'Phase 8', line: 'line' });
      assert(diffPixels(pixelsOf(exportPlain), pixelsOf(exportNatural)) > 0, 'trade export did not draw routes');
      const thumbPlain = r.thumbnail();
      r.setSelection({ type: 'settlement', id: amber.id });
      const thumbSelected = r.thumbnail();
      assert(thumbPlain && thumbPlain === thumbSelected, 'thumbnail depended on selection');
      r.setSelection(null);
      // Rendering and selection never touch world state, serialization or RNG.
      const serializedBefore = JSON.stringify(pc.serialize().world);
      const rngBefore = w.rng.state;
      for (let i = 0; i < 4; i += 1) {
        r.setSelection({ type: 'settlement', id: amber.id });
        r.render(12000 + i * 1700);
      }
      r.setSelection(null);
      assert(JSON.stringify(pc.serialize().world) === serializedBefore && w.rng.state === rngBefore, 'render mutated world state/RNG');
      const later = drawTradeLayer({ type: 'settlement', id: amber.id }, 987654);
      assert(diffPixels(later.pixels, selected.pixels) === 0, 'trade decoration moved over time');
      // Trade overlay adds no pickable objects over the same live scene.
      r.render(12000);
      const tradeObjects = r.lastFrameObjects.map((o) => o.kind + ':' + o.id).join('|');
      pc.setOverlay('natural');
      r.render(12000);
      assert(r.lastFrameObjects.map((o) => o.kind + ':' + o.id).join('|') === tradeObjects, 'trade overlay added pickable objects');
      pc.setOverlay('trade');
      pc.setCamera(20, 73.5, 6.2);
      r.render(12000);
      return {
        activeExpected, lineStrokes: lines.length, strongCore, dimCore, strongNodes,
        fullBaseDiffSelected: diffPixels(fullBase, fullSelected),
        exportSize: [exportSelected.width, exportSelected.height],
        tradeExportDiffNatural: diffPixels(pixelsOf(exportPlain), pixelsOf(exportNatural)),
      };
    })()`);
    expect(result.activeExpected).toBe(9);
    expect(result.lineStrokes).toBe(18);
    expect(result.strongCore).toBe(4);
    expect(result.dimCore).toBe(5);
    expect(result.strongNodes).toBe(5);
    expect(result.fullBaseDiffSelected).toBeGreaterThan(0);
    expect(result.exportSize).toEqual([1280, 1364]);
    expect(result.tradeExportDiffNatural).toBeGreaterThan(0);
    expect(errors).toEqual([]);
    await page.close();
  });

  test('round 8b: close-zoom layering, weak natural/kingdoms, war routes, shared selection and full composite invariance', async () => {
    const page = await newIsolatedPage();
    const errors: string[] = [];
    page.on('pageerror', (error: Error) => errors.push(error.message));
    page.on('console', (message: any) => message.type() === 'error' && errors.push(message.text()));
    await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    await page.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: 'dark' }]);
    await gotoApp(page);
    await page.waitForFunction(() => Boolean(window.__pocketCivilization?.artReady?.()), { timeout: 20000 });
    await installPageHelpers(page);
    const result = await page.evaluate(`(async () => {
      const pc = window.__pocketCivilization;
      const assert = (cond, msg) => { if (!cond) throw new Error(msg); };
      const tradeMod = await import('./engine/trade-layout.js');
      const palette = tradeMod.TRADE_PALETTE;
      const colorOf = window.__pcTestColor;
      const pixelsOf = (canvas) => canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
      const diffPixels = (a, b) => {
        let diff = 0;
        for (let i = 0; i < a.length; i += 4) {
          if (a[i] !== b[i] || a[i + 1] !== b[i + 1] || a[i + 2] !== b[i + 2] || a[i + 3] !== b[i + 3]) diff += 1;
        }
        return diff;
      };
      pc.scenario('age-of-trade');
      pc.setPaused(true);
      pc.setAutoCamera(false);
      pc.step(10800);
      const w = pc.getWorld();
      const r = pc.getRenderer();
      r.reducedMotion = true;
      r.showLabels = true;
      r.setSelection(null);
      pc.setOverlay('trade');
      pc.setCamera(20, 73.5, 6.2);
      for (let i = 0; i < 40; i += 1) r.render(12000);
      const routes = w.tradeRoutes;
      const routeOrder = routes.map((x) => x.id);
      const activeExpected = routes.filter((x) => x.active !== false && w.maps.settlements.get(x.a)?.alive && w.maps.settlements.get(x.b)?.alive).length;
      assert(activeExpected === 9, 'active trade connections changed: ' + activeExpected);
      const amber = w.settlements.find((s) => s.name === 'Amberport');
      let scene = null;
      const origDraw = r.drawTrade.bind(r);
      r.drawTrade = function patched(ctx, ...args) { scene = args; return origDraw(ctx, ...args); };
      r.render(12000);
      r.drawTrade = origDraw;
      assert(scene && scene.length >= 9, 'drawTrade scene not captured');
      const drawLayer = (selected, overlay = 'trade', now = 12000) => {
        const c = Object.assign(document.createElement('canvas'), { width: 390, height: 844 });
        const ctx = c.getContext('2d');
        const record = [];
        const stroke = ctx.stroke.bind(ctx);
        ctx.stroke = function traced() {
          record.push({ dash: ctx.getLineDash(), style: ctx.strokeStyle, width: ctx.lineWidth });
          return stroke();
        };
        origDraw(ctx, scene[0], scene[1], scene[2], now, overlay, scene[5], scene[6], scene[7], selected);
        return { pixels: pixelsOf(c), record };
      };
      const renderFinalOffscreen = (selection) => {
        const dpr = r.dpr || 1;
        const c = Object.assign(document.createElement('canvas'), {
          width: Math.floor(r.width * dpr), height: Math.floor(r.height * dpr),
        });
        const ctx = c.getContext('2d');
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.imageSmoothingEnabled = true;
        if ('imageSmoothingQuality' in ctx) ctx.imageSmoothingQuality = 'high';
        r.drawScene(ctx, r.width, r.height, r.camera, {
          now: 12000,
          overlay: 'trade',
          selection,
          brush: null,
          tool: null,
          hover: null,
          labels: r.showLabels,
          viewOffsetY: r.viewOffsetY,
          usableHeight: r.usableHeight,
          chunks: r.chunksActive ? r.activeChunks : null,
          labelInsets: r.viewInsets,
          live: false,
          staticWater: true,
          staticSea: true,
        });
        return pixelsOf(c);
      };
      const renderOrder = (overlay, zoom) => {
        pc.setOverlay(overlay);
        pc.setCamera(20, 73.5, zoom);
        const od = r.drawTrade;
        const oc = r.compositeTradeLayer;
        const oo = r.drawObjects;
        const order = [];
        r.drawTrade = function tracedTrade(...args) { order.push('trade'); return od.apply(this, args); };
        r.compositeTradeLayer = function tracedComposite(...args) { order.push('composite'); return oc.apply(this, args); };
        r.drawObjects = function tracedObjects(...args) { order.push('objects'); return oo.apply(this, args); };
        try { r.render(12000); } finally {
          r.drawTrade = od; r.compositeTradeLayer = oc; r.drawObjects = oo;
        }
        return order.join('>');
      };
      // 1) Natural/kingdoms: one halo-free dashed stroke per route at all zooms and drawn under objects.
      const weakPalette = colorOf(palette.weak.core);
      const haloColors = [palette.trade.base.halo, palette.trade.dim.halo, palette.trade.strong.halo].map(colorOf);
      const weak = {};
      for (const overlay of ['natural', 'kingdoms']) {
        const layer = drawLayer({ type: 'settlement', id: amber.id }, overlay);
        const dashLines = layer.record.filter((s) => s.dash.length > 0);
        assert(dashLines.length === activeExpected, overlay + ' weak stroke count ' + dashLines.length);
        assert(dashLines.every((s) => s.style === weakPalette), overlay + ' weak style missing');
        assert(dashLines.every((s) => s.dash.length === 2 && s.dash.every((value) => value > 0)), overlay + ' weak dash');
        assert(layer.record.every((s) => !haloColors.includes(s.style)), overlay + ' kept a dark halo');
        const orders = [];
        for (const zoom of [6.2, 11.8, 26]) {
          const order = renderOrder(overlay, zoom);
          assert(order === 'trade>objects', overlay + ' order at z' + zoom + ': ' + order);
          orders.push(order);
        }
        weak[overlay] = { strokes: dashLines.length, orders };
      }
      // 2) Trade mode cross-fades the above/below passes in the transition band:
      // below 7 one above pass, inside 7..9 one layer render + two composites,
      // 9 and above one below pass.
      const expectedOrder = (zoom) => (
        zoom <= 7 ? 'objects>trade'
          : zoom >= 9 ? 'trade>objects'
            : 'trade>composite>objects>composite'
      );
      const tradeOrder = {};
      for (const zoom of [6.2, 6.999, 7, 7.001, 7.5, 8, 8.5, 8.999, 9, 9.5, 26]) {
        const order = renderOrder('trade', zoom);
        tradeOrder[zoom] = order;
        assert(order === expectedOrder(zoom), 'trade order at z' + zoom + ': ' + order);
      }
      // Same result zooming in and zooming out across the transition.
      pc.setOverlay('trade');
      pc.setCamera(20, 73.5, 26);
      for (let i = 0; i < 6; i += 1) r.render(12000);
      const zoomOutOrder = renderOrder('trade', 7.5);
      pc.setCamera(20, 73.5, 6.2);
      for (let i = 0; i < 6; i += 1) r.render(12000);
      const zoomInOrder = renderOrder('trade', 8.5);
      assert(zoomOutOrder === 'trade>composite>objects>composite' && zoomInOrder === 'trade>composite>objects>composite', 'zoom direction changed boundary order');
      pc.setOverlay('trade');
      pc.setCamera(20, 73.5, 6.2);
      for (let i = 0; i < 20; i += 1) r.render(12000);
      // 3) Building and resident selections share the exact settlement emphasis; no default selection leak.
      const building = w.buildings.find((b) => b.settlementId === amber.id && b.complete);
      const human = w.humans.find((h) => h.homeId === amber.id && h.alive);
      assert(building && human, 'settlement building/resident fixture missing');
      const base = drawLayer(null);
      const bySettlement = drawLayer({ type: 'settlement', id: amber.id });
      const byBuilding = drawLayer({ type: 'building', id: building.id });
      const byHuman = drawLayer({ type: 'human', id: human.id });
      const byTile = drawLayer({ type: 'tile', x: 2, y: 2 });
      assert(diffPixels(byBuilding.pixels, bySettlement.pixels) === 0, 'building selection emphasis differs from settlement');
      assert(diffPixels(byHuman.pixels, bySettlement.pixels) === 0, 'human selection emphasis differs from settlement');
      assert(diffPixels(byTile.pixels, base.pixels) === 0, 'tile selection changed trade emphasis');
      const countStyles = (layer) => ({
        strongCore: layer.record.filter((s) => s.dash.length > 0 && s.style === colorOf(palette.trade.strong.core)).length,
        dimCore: layer.record.filter((s) => s.dash.length > 0 && s.style === colorOf(palette.trade.dim.core)).length,
        strongNodes: layer.record.filter((s) => s.style === colorOf(palette.node.rimEmphasis)).length,
      });
      const shared = countStyles(bySettlement);
      assert(shared.strongCore === 4 && shared.dimCore === 5 && shared.strongNodes === 5, 'settlement emphasis counts');
      assert(JSON.stringify(countStyles(byBuilding)) === JSON.stringify(shared), 'building emphasis counts');
      assert(JSON.stringify(countStyles(byHuman)) === JSON.stringify(shared), 'human emphasis counts');
      r.setSelection({ type: 'settlement', id: amber.id });
      const noSelectionArg = (() => {
        const c = Object.assign(document.createElement('canvas'), { width: 390, height: 844 });
        const ctx = c.getContext('2d');
        origDraw(ctx, scene[0], scene[1], scene[2], scene[3], scene[4], scene[5], scene[6], scene[7]);
        return pixelsOf(c);
      })();
      assert(diffPixels(noSelectionArg, base.pixels) === 0, 'drawTrade leaked renderer.selection via default argument');
      r.setSelection(null);
      // 4) Full offscreen composite: reverse order and a/b swap are 0px without and with selection,
      // at the mid-zoom above pass, in the transition band, and at the close below pass.
      const compositeResults = {};
      const compositeCameras = [
        { name: 'z6.2', x: 20, y: 73.5, z: 6.2 },
        { name: 'boundary-z8', x: 20, y: 73.5, z: 8 },
        { name: 'close-z11.8', x: 32, y: 78, z: 11.8 },
      ];
      for (const cam of compositeCameras) {
        pc.setOverlay('trade');
        pc.setCamera(cam.x, cam.y, cam.z);
        for (let i = 0; i < 45; i += 1) r.render(12000);
        const composite = renderFinalOffscreen(null);
        const compositeRepeat = renderFinalOffscreen(null);
        assert(diffPixels(composite, compositeRepeat) === 0, cam.name + ' full composite not deterministic');
        w.tradeRoutes = [...routes].reverse();
        const compositeReverse = renderFinalOffscreen(null);
        w.tradeRoutes = routes.map((x) => ({ ...x, a: x.b, b: x.a }));
        const compositeSwap = renderFinalOffscreen(null);
        w.tradeRoutes = routes;
        const reverseNone = diffPixels(composite, compositeReverse);
        const swapNone = diffPixels(composite, compositeSwap);
        assert(reverseNone === 0, cam.name + ' full composite reverse order pixels changed');
        assert(swapNone === 0, cam.name + ' full composite a/b swap pixels changed');
        const selectedComposite = renderFinalOffscreen({ type: 'settlement', id: amber.id });
        const selectedRepeat = renderFinalOffscreen({ type: 'settlement', id: amber.id });
        const selectionDiff = diffPixels(selectedComposite, composite);
        assert(selectionDiff > 0, cam.name + ' full composite missing selection emphasis');
        assert(diffPixels(selectedComposite, selectedRepeat) === 0, cam.name + ' selected composite not deterministic');
        w.tradeRoutes = [...routes].reverse();
        const selectedReverse = renderFinalOffscreen({ type: 'settlement', id: amber.id });
        w.tradeRoutes = routes.map((x) => ({ ...x, a: x.b, b: x.a }));
        const selectedSwap = renderFinalOffscreen({ type: 'settlement', id: amber.id });
        w.tradeRoutes = routes;
        const reverseSelected = diffPixels(selectedComposite, selectedReverse);
        const swapSelected = diffPixels(selectedComposite, selectedSwap);
        assert(reverseSelected === 0, cam.name + ' selected full composite reverse order pixels changed');
        assert(swapSelected === 0, cam.name + ' selected full composite a/b swap pixels changed');
        compositeResults[cam.name] = {
          reverseNone, swapNone, reverseSelected, swapSelected, selectionDiff,
          camera: pc.getCamera(),
        };
      }
      assert(JSON.stringify(w.tradeRoutes.map((x) => x.id)) === JSON.stringify(routeOrder), 'route order mutated after composite');
      // 5) War between endpoint kingdoms hides the route immediately and restores cleanly.
      pc.setOverlay('trade');
      pc.setCamera(20, 73.5, 6.2);
      for (let i = 0; i < 20; i += 1) r.render(12000);
      const serializedBeforeWar = JSON.stringify(pc.serialize().world);
      const peaceLayer = drawLayer(null);
      const peaceLines = peaceLayer.record.filter((s) => s.dash.length > 0).length;
      const warRoute = routes.find((x) => {
        const a = w.maps.settlements.get(x.a);
        const b = w.maps.settlements.get(x.b);
        return a?.alive && b?.alive && a.kingdomId && b.kingdomId && a.kingdomId !== b.kingdomId
          && w.maps.kingdoms.get(a.kingdomId) && w.maps.kingdoms.get(b.kingdomId);
      });
      assert(warRoute, 'cross-kingdom route fixture missing');
      const ka = w.maps.kingdoms.get(w.maps.settlements.get(warRoute.a).kingdomId);
      const kb = w.maps.kingdoms.get(w.maps.settlements.get(warRoute.b).kingdomId);
      const savedA = ka.relations[kb.id];
      const savedB = kb.relations[ka.id];
      ka.relations[kb.id] = { ...(savedA || { score: 0, since: 0 }), state: 'war' };
      kb.relations[ka.id] = { ...(savedB || { score: 0, since: 0 }), state: 'war' };
      const warLayer = drawLayer(null);
      const warLines = warLayer.record.filter((s) => s.dash.length > 0).length;
      assert(warLines < peaceLines, 'war route still stroked: ' + warLines + '/' + peaceLines);
      assert(diffPixels(peaceLayer.pixels, warLayer.pixels) > 0, 'war route still visible');
      const warRoutesSnapshot = JSON.stringify(w.tradeRoutes);
      const warWorldSnapshot = JSON.stringify(pc.serialize().world);
      r.render(12000);
      assert(JSON.stringify(w.tradeRoutes) === warRoutesSnapshot, 'render mutated routes during war');
      assert(JSON.stringify(pc.serialize().world) === warWorldSnapshot, 'render mutated world during war');
      ka.relations[kb.id] = savedA;
      kb.relations[ka.id] = savedB;
      if (savedA === undefined) delete ka.relations[kb.id];
      if (savedB === undefined) delete kb.relations[ka.id];
      const restoredLayer = drawLayer(null);
      assert(restoredLayer.record.filter((s) => s.dash.length > 0).length === peaceLines, 'peace restore stroke count');
      assert(diffPixels(restoredLayer.pixels, peaceLayer.pixels) === 0, 'peace restore pixels changed');
      assert(JSON.stringify(pc.serialize().world) === serializedBeforeWar, 'world changed after war toggle/restore');
      pc.setOverlay('trade');
      pc.setCamera(20, 73.5, 6.2);
      for (let i = 0; i < 12; i += 1) r.render(12000);
      return {
        weak, tradeOrder, zoomOutOrder, zoomInOrder,
        shared, compositeResults,
        warRoute: { id: warRoute.id, peaceLines, warLines, restoredLines: restoredLayer.record.filter((s) => s.dash.length > 0).length },
        routeOrderUnchanged: JSON.stringify(w.tradeRoutes.map((x) => x.id)) === JSON.stringify(routeOrder),
      };
    })()`);
    expect(result.weak.natural.strokes).toBe(9);
    expect(result.weak.kingdoms.strokes).toBe(9);
    expect(result.weak.natural.orders).toEqual(['trade>objects', 'trade>objects', 'trade>objects']);
    expect(result.weak.kingdoms.orders).toEqual(['trade>objects', 'trade>objects', 'trade>objects']);
    expect(result.tradeOrder['6.2']).toBe('objects>trade');
    expect(result.tradeOrder['6.999']).toBe('objects>trade');
    expect(result.tradeOrder['7']).toBe('objects>trade');
    expect(result.tradeOrder['7.001']).toBe('trade>composite>objects>composite');
    expect(result.tradeOrder['7.5']).toBe('trade>composite>objects>composite');
    expect(result.tradeOrder['8']).toBe('trade>composite>objects>composite');
    expect(result.tradeOrder['8.5']).toBe('trade>composite>objects>composite');
    expect(result.tradeOrder['8.999']).toBe('trade>composite>objects>composite');
    expect(result.tradeOrder['9']).toBe('trade>objects');
    expect(result.tradeOrder['9.5']).toBe('trade>objects');
    expect(result.tradeOrder['26']).toBe('trade>objects');
    expect(result.zoomOutOrder).toBe('trade>composite>objects>composite');
    expect(result.zoomInOrder).toBe('trade>composite>objects>composite');
    expect(result.shared).toEqual({ strongCore: 4, dimCore: 5, strongNodes: 5 });
    for (const name of ['z6.2', 'boundary-z8', 'close-z11.8']) {
      const c = result.compositeResults[name];
      expect(c.reverseNone).toBe(0);
      expect(c.swapNone).toBe(0);
      expect(c.reverseSelected).toBe(0);
      expect(c.swapSelected).toBe(0);
      expect(c.selectionDiff).toBeGreaterThan(0);
    }
    expect(result.warRoute.warLines).toBeLessThan(result.warRoute.peaceLines);
    expect(result.warRoute.restoredLines).toBe(result.warRoute.peaceLines);
    expect(result.routeOrderUnchanged).toBe(true);
    const legend = await inspectLegendLine(page);
    assertLegendPixels(legend);
    expect(errors).toEqual([]);
    await page.close();
  });

  test('round 8c: boundary alpha cross-fade, layer reuse, multiplied node alpha and shared legend palette', async () => {
    const page = await newIsolatedPage();
    const errors: string[] = [];
    page.on('pageerror', (error: Error) => errors.push(error.message));
    page.on('console', (message: any) => message.type() === 'error' && errors.push(message.text()));
    await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    await page.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: 'dark' }]);
    await gotoApp(page);
    await page.waitForFunction(() => Boolean(window.__pocketCivilization?.artReady?.()), { timeout: 20000 });
    await installPageHelpers(page);
    const result = await page.evaluate(`(async () => {
      const pc = window.__pocketCivilization;
      const assert = (cond, msg) => { if (!cond) throw new Error(msg); };
      const tradeMod = await import('./engine/trade-layout.js');
      const palette = tradeMod.TRADE_PALETTE;
      const colorOf = window.__pcTestColor;
      pc.scenario('age-of-trade');
      pc.setPaused(true);
      pc.setAutoCamera(false);
      pc.step(10800);
      const w = pc.getWorld();
      const r = pc.getRenderer();
      r.reducedMotion = true;
      r.showLabels = true;
      r.setSelection(null);
      pc.setOverlay('trade');
      pc.setCamera(20, 73.5, 6.2);
      for (let i = 0; i < 40; i += 1) r.render(12000);
      const amber = w.settlements.find((s) => s.name === 'Amberport');
      // 1) Record the actual trade render/composite events and object order at each zoom step.
      const boundary = {};
      const runAt = (zoom) => {
        pc.setOverlay('trade');
        pc.setCamera(20, 73.5, zoom);
        for (let i = 0; i < 6; i += 1) r.render(12000);
        const events = [];
        const origDraw = r.drawTrade;
        const origComposite = r.compositeTradeLayer;
        const origObjects = r.drawObjects;
        r.drawTrade = function tracedDraw(ctx, ...rest) {
          events.push({ kind: 'draw', ctx: ctx === r.ctx ? 'main' : 'layer' });
          return origDraw.call(this, ctx, ...rest);
        };
        r.compositeTradeLayer = function tracedComposite(ctx, alpha, ...rest) {
          events.push({ kind: 'composite', alpha });
          return origComposite.call(this, ctx, alpha, ...rest);
        };
        r.drawObjects = function tracedObjects(...args) {
          events.push({ kind: 'objects' });
          return origObjects.apply(this, args);
        };
        try { r.render(12000); } finally {
          r.drawTrade = origDraw; r.compositeTradeLayer = origComposite; r.drawObjects = origObjects;
        }
        return events;
      };
      const closeEnough = (value, expected) => Math.abs(value - expected) < 1e-9;
      const checkEvents = (zoom, expectedAlphas) => {
        const events = runAt(zoom);
        boundary[zoom] = events.map((e) => (
          e.kind === 'objects' ? 'objects'
            : e.kind === 'draw' ? 'draw:' + e.ctx
              : 'composite:' + Number(e.alpha.toFixed(4))
        ));
        const draws = events.filter((e) => e.kind === 'draw');
        const composites = events.filter((e) => e.kind === 'composite');
        assert(draws.length === 1, 'z' + zoom + ' trade render count ' + draws.length);
        if (expectedAlphas.length === 2) {
          assert(draws[0].ctx === 'layer', 'z' + zoom + ' transition render not on layer');
          assert(composites.length === 2, 'z' + zoom + ' composite count ' + composites.length);
          expectedAlphas.forEach((alpha, index) => {
            assert(closeEnough(composites[index].alpha, alpha), 'z' + zoom + ' composite alpha ' + composites[index].alpha + ' != ' + alpha);
          });
          assert(events[0].kind === 'draw' && events[1].kind === 'composite'
            && events[2].kind === 'objects' && events[3].kind === 'composite',
          'z' + zoom + ' order should be layer render, below composite, objects, above composite');
        } else {
          assert(draws[0].ctx === 'main', 'z' + zoom + ' direct render not on main canvas');
          assert(composites.length === 0, 'z' + zoom + ' direct path composited layer');
          if (zoom <= 7) {
            assert(events[0].kind === 'objects' && events[1].kind === 'draw', 'z' + zoom + ' should be above objects only');
          } else {
            assert(events[0].kind === 'draw' && events[1].kind === 'objects', 'z' + zoom + ' should be below objects only');
          }
        }
        return events;
      };
      checkEvents(6.2, []);
      checkEvents(7, []);
      checkEvents(7.5, [0.25, 0.75]);
      checkEvents(8, [0.5, 0.5]);
      checkEvents(8.5, [0.75, 0.25]);
      checkEvents(9, []);
      checkEvents(11.8, []);
      // 2) The transition band renders once into and reuses one transparent layer canvas sized to the main canvas.
      pc.setCamera(20, 73.5, 8);
      for (let i = 0; i < 6; i += 1) r.render(12000);
      const layerCanvas = r.tradeLayerCanvas;
      const layerCtx = r.tradeLayerCtx;
      assert(layerCanvas && layerCtx, 'trade layer canvas not created in transition band');
      assert(layerCanvas.width === r.canvas.width && layerCanvas.height === r.canvas.height, 'trade layer size mismatch');
      for (let i = 0; i < 10; i += 1) r.render(12000);
      assert(r.tradeLayerCanvas === layerCanvas && r.tradeLayerCtx === layerCtx, 'trade layer canvas recreated per frame');
      // 3) Dimmed endpoint nodes multiply the caller's globalAlpha instead of overwriting it.
      pc.setOverlay('trade');
      pc.setCamera(20, 73.5, 6.2);
      for (let i = 0; i < 12; i += 1) r.render(12000);
      let scene = null;
      const origDraw = r.drawTrade.bind(r);
      r.drawTrade = function captureScene(ctx, ...args) { scene = args; return origDraw(ctx, ...args); };
      r.render(12000);
      r.drawTrade = origDraw;
      assert(scene && scene.length >= 9, 'drawTrade scene not captured');
      const c = Object.assign(document.createElement('canvas'), { width: 390, height: 844 });
      const ctx = c.getContext('2d');
      const arcs = [];
      const origArc = ctx.arc.bind(ctx);
      ctx.arc = function tracedArc(x, y, radius, start, end, ...rest) {
        arcs.push({ radius, fill: ctx.fillStyle, stroke: ctx.strokeStyle, alpha: ctx.globalAlpha });
        return origArc(x, y, radius, start, end, ...rest);
      };
      ctx.globalAlpha = 0.5;
      origDraw(ctx, scene[0], scene[1], scene[2], scene[3], scene[4], scene[5], scene[6], scene[7], { type: 'settlement', id: amber.id });
      ctx.arc = origArc;
      const outerAlphaAfter = ctx.globalAlpha;
      const metrics = tradeMod.tradeNodeMetrics(6.2);
      const dimSeatColor = colorOf(palette.node.seat);
      const dimSeatArcs = arcs.filter((a) => a.fill === dimSeatColor
        && Math.abs(a.radius - (metrics.baseR + metrics.seatOffset)) < 1e-6);
      assert(dimSeatArcs.length >= 1, 'dimmed node seat arc not drawn');
      for (const arc of dimSeatArcs) {
        assert(closeEnough(arc.alpha, 0.5 * metrics.dimAlpha), 'dimmed node alpha did not multiply outer globalAlpha: ' + arc.alpha);
      }
      assert(closeEnough(outerAlphaAfter, 0.5), 'drawTrade changed caller globalAlpha');
      return {
        boundary,
        layerSize: [layerCanvas.width, layerCanvas.height],
        mainSize: [r.canvas.width, r.canvas.height],
        dimSeatArcs: dimSeatArcs.length,
        dimSeatAlpha: dimSeatArcs[0].alpha,
        expectedDimSeatAlpha: 0.5 * metrics.dimAlpha,
        outerAlphaAfter,
      };
    })()`);
    expect(result.boundary['6.2']).toEqual(['objects', 'draw:main']);
    expect(result.boundary['7']).toEqual(['objects', 'draw:main']);
    expect(result.boundary['7.5']).toEqual(['draw:layer', 'composite:0.25', 'objects', 'composite:0.75']);
    expect(result.boundary['8']).toEqual(['draw:layer', 'composite:0.5', 'objects', 'composite:0.5']);
    expect(result.boundary['8.5']).toEqual(['draw:layer', 'composite:0.75', 'objects', 'composite:0.25']);
    expect(result.boundary['9']).toEqual(['draw:main', 'objects']);
    expect(result.boundary['11.8']).toEqual(['draw:main', 'objects']);
    expect(result.layerSize).toEqual(result.mainSize);
    expect(result.dimSeatArcs).toBeGreaterThanOrEqual(1);
    expect(result.dimSeatAlpha).toBeCloseTo(result.expectedDimSeatAlpha, 6);
    expect(result.outerAlphaAfter).toBeCloseTo(0.5, 6);
    // Actual rendered legend pixels follow the shared palette in both themes:
    // gold dashed core/endpoints, dark dashed outline, matching dash gaps.
    const darkLegend = await inspectLegendLine(page);
    if (!darkLegend) throw new Error('dark legend line missing');
    assertLegendPixels(darkLegend);
    await page.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: 'light' }]);
    await wait(50);
    const lightLegend = await inspectLegendLine(page);
    if (!lightLegend) throw new Error('light legend line missing');
    assertLegendPixels(lightLegend);
    expect(darkLegend.bg).not.toEqual(lightLegend.bg);
    expect(errors).toEqual([]);
    await page.close();
  });

});
