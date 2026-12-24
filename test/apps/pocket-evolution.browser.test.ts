export {};
/**
 * Browser flows for Pocket Evolution. Opt-in:
 * `MINIAPPS_BROWSER=1 npx jest test/apps/pocket-evolution.browser.test.ts`.
 *
 * The logic suite covers simulation and terrain colour in Node; this drives
 * the real Canvas 2D renderer, share captures and resizing.
 */
const run = process.env.MINIAPPS_BROWSER ? describe : describe.skip;

run('Pocket Evolution in a browser', () => {
  jest.setTimeout(180000);
  const { createServer } = require('../../tools/preview');
  let puppeteer: any;
  let browser: any;
  let server: any;
  let url = '';

  beforeAll(async () => {
    puppeteer = require('puppeteer');
    server = createServer('pocket-evolution');
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    url = `http://127.0.0.1:${server.address().port}/`;
    browser = await puppeteer.launch({ headless: true, args: ['--lang=en-US'] });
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
    await page.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: 'dark' }]);
    await page.goto(url, { waitUntil: 'networkidle0' });
    await page.waitForFunction(() => Boolean((window as any).__pocketEvolution?.world), { timeout: 20000 });
    await wait(400);
    return { page, pageErrors };
  }

  test('new terrain paints and share/thumbnail captures keep their sizes', async () => {
    const { page, pageErrors } = await open();
    const result = await page.evaluate(async () => {
      const app = (window as any).__pocketEvolution;
      app.suspended = true;
      app.renderer.setTheme('dark');
      app.renderer.setWorld(app.world);
      app.renderer.render(app.world, { alpha: 1, selectedId: -1 });
      const canvas = app.renderer.canvas;
      const thumb = app.renderer.captureThumbnail();
      const share = app.renderer.captureShareImage(app.world, { summary: 'browser test' });
      const load = (src: string) =>
        new Promise<{ width: number; height: number; colors: number }>((resolve, reject) => {
          const img = new Image();
          img.onload = () => {
            const probe = document.createElement('canvas');
            probe.width = 64;
            probe.height = 64;
            const ctx = probe.getContext('2d');
            ctx.drawImage(img, 0, 0, 64, 64);
            const data = ctx.getImageData(0, 0, 64, 64).data;
            const colors = new Set();
            for (let i = 0; i < data.length; i += 4) {
              colors.add(`${data[i] >> 3},${data[i + 1] >> 3},${data[i + 2] >> 3}`);
            }
            resolve({ width: img.naturalWidth, height: img.naturalHeight, colors: colors.size });
          };
          img.onerror = () => reject(new Error('capture did not decode'));
          img.src = src;
        });
      const thumbInfo = await load(thumb);
      const shareInfo = await load(share);
      return {
        canvasWidth: canvas.width,
        canvasHeight: canvas.height,
        viewWidth: app.renderer.view.width,
        viewHeight: app.renderer.view.height,
        thumbPrefix: thumb.slice(0, 23),
        sharePrefix: share.slice(0, 22),
        thumbInfo,
        shareInfo,
      };
    });
    expect(result.canvasWidth).toBe(result.viewWidth * 2);
    expect(result.canvasHeight).toBe(result.viewHeight * 2);
    expect(result.thumbPrefix).toBe('data:image/jpeg;base64,');
    expect(result.sharePrefix).toBe('data:image/png;base64,');
    expect(result.thumbInfo).toMatchObject({ width: 300, height: 400 });
    expect(result.shareInfo).toMatchObject({ width: 1080, height: 1350 });
    expect(result.thumbInfo.colors).toBeGreaterThan(12);
    expect(result.shareInfo.colors).toBeGreaterThan(12);
    expect(pageErrors).toEqual([]);
    await page.close();
  });

  test('paused world does not repaint terrain for 3 seconds, but terrainDirty still repaints', async () => {
    const { page, pageErrors } = await open();
    await page.evaluate(() => {
      const button = [...document.querySelectorAll('button')].find((node) => /begin a world/i.test(node.textContent || '') && (node as HTMLElement).offsetParent);
      if (button) (button as HTMLElement).click();
    });
    await wait(900);
    await page.evaluate(() => {
      const proto = CanvasRenderingContext2D.prototype as any;
      const original = proto.putImageData;
      (window as any).__putImageDataCount = 0;
      proto.putImageData = function (...args: any[]) {
        (window as any).__putImageDataCount += 1;
        return original.apply(this, args);
      };
      (window as any).__pocketEvolution.running = false;
    });
    await wait(500);
    await page.evaluate(() => {
      (window as any).__putImageDataCount = 0;
    });
    await wait(3000);
    const pausedCount = await page.evaluate(() => (window as any).__putImageDataCount);
    expect(pausedCount).toBe(0);

    await page.evaluate(() => {
      const app = (window as any).__pocketEvolution;
      app.world.terrainDirty = true;
      app.world.terrainDirtyRect = null;
    });
    await wait(250);
    const dirtyCount = await page.evaluate(() => (window as any).__putImageDataCount);
    expect(dirtyCount).toBeGreaterThan(0);

    await page.evaluate(() => {
      const app = (window as any).__pocketEvolution;
      app.world.terrainDirtyRect = { minX: 20, minY: 20, maxX: 23, maxY: 23 };
      app.world.terrainDirty = true;
    });
    await wait(250);
    const rectCount = await page.evaluate(() => (window as any).__putImageDataCount);
    expect(rectCount).toBeGreaterThan(dirtyCount);
    expect(pageErrors).toEqual([]);
    await page.close();
  });

  test('lineage tree draws 11px labels with counts beside names and at least 5px nodes', async () => {
    const { page, pageErrors } = await open();
    await page.evaluate(() => {
      const proto = CanvasRenderingContext2D.prototype as any;
      const origFillText = proto.fillText;
      const origArc = proto.arc;
      const records: any[] = [];
      const arcs: number[] = [];
      (window as any).__treeTexts = records;
      (window as any).__treeArcs = arcs;
      proto.fillText = function (...args: any[]) {
        if (this.canvas && this.canvas.classList && this.canvas.classList.contains('pe-tree-canvas')) {
          records.push({ text: String(args[0]), x: args[1], y: args[2], font: this.font, width: this.measureText(String(args[0])).width });
        }
        return origFillText.apply(this, args);
      };
      proto.arc = function (...args: any[]) {
        if (this.canvas && this.canvas.classList && this.canvas.classList.contains('pe-tree-canvas')) {
          arcs.push(Number(args[2]));
        }
        return origArc.apply(this, args);
      };
    });
    // The screenshot driver's lineage flow creates a Genesis world first, then opens Lineages.
    await page.evaluate(() => {
      const button = [...document.querySelectorAll('button')].find((node) => /begin a world/i.test(node.textContent || '') && (node as HTMLElement).offsetParent);
      if (button) (button as HTMLElement).click();
    });
    await wait(800);
    await page.evaluate(() => {
      const worlds = document.querySelectorAll('.pe-dock-button')[4];
      if (worlds) (worlds as HTMLElement).click();
    });
    await wait(400);
    await page.evaluate(() => {
      const button = [...document.querySelectorAll('button')].find((node) => /new world/i.test(node.textContent || ''));
      if (button) (button as HTMLElement).click();
    });
    await wait(350);
    await page.evaluate(() => {
      const toggle = document.querySelector('dialog[open] .pe-toggle') as HTMLElement | null;
      if (toggle) toggle.click();
    });
    await wait(200);
    await page.evaluate(() => {
      const button = [...document.querySelectorAll('dialog[open] .pe-button.primary')].find((node) => /begin/i.test(node.textContent || ''));
      if (button) (button as HTMLElement).click();
    });
    await wait(2600);
    await page.evaluate(() => {
      const button = document.querySelector('.pe-top-actions .pe-round') as HTMLElement | null;
      if (button && (window as any).__pocketEvolution.running) button.click();
    });
    await wait(500);
    await page.evaluate(() => {
      const button = document.querySelectorAll('.pe-dock-button')[3];
      if (button) (button as HTMLElement).click();
    });
    await wait(500);
    await page.evaluate(() => {
      const app = (window as any).__pocketEvolution;
      const root = app.world.species[0];
      const names = ['Dawn Drifter', 'Tide Mote', 'Reef Spore', 'Sun Wisp', 'Cloud Crawler', 'Meadow Mote', 'Glow Spore', 'Reed Darter', 'Prowler', 'Moss Hopper', 'Coral Snapper', 'Dune Skimmer', 'Fern Glider'];
      for (let i = 0; i < names.length; i += 1) {
        app.world.species.push({
          id: `s-extra-${i}`,
          name: names[i],
          parentId: root ? root.id : null,
          bornAt: 10 + i,
          extinctAt: i % 5 === 4 ? 20 + i : null,
          liveCount: i % 5 === 4 ? 0 : 12 + i,
          peakCount: 12 + i,
          primary: '#7df3c5',
          color: '#7df3c5',
          generation: 1,
          diet: 'herbivore',
        });
      }
      const tab = [...document.querySelectorAll('.pe-tabs button')].find((node) => /lineages/i.test(node.textContent || ''));
      if (tab) (tab as HTMLElement).click();
      (window as any).__treeTexts.length = 0;
      (window as any).__treeArcs.length = 0;
    });
    await wait(500);
    const tree = await page.evaluate(() => ({
      texts: (window as any).__treeTexts,
      arcs: (window as any).__treeArcs,
      canvasWidth: document.querySelector('.pe-tree-canvas')?.getBoundingClientRect().width || 0,
    }));
    expect(tree.texts.length).toBeGreaterThan(0);
    for (const entry of tree.texts) {
      const size = parseFloat(String(entry.font).match(/([0-9.]+)px/)?.[1] || '0');
      expect(size).toBeGreaterThanOrEqual(11);
      expect(entry.width).toBeLessThanOrEqual(tree.canvasWidth);
    }
    expect(tree.arcs.length).toBeGreaterThan(0);
    for (const radius of tree.arcs) expect(radius).toBeGreaterThanOrEqual(5);
    expect(tree.texts.some((entry: any) => / · \d+/.test(entry.text))).toBe(true);
    // Check drawn text boxes at the same vertical band do not overlap horizontally.
    const boxes = tree.texts.map((entry: any) => ({ left: entry.x - entry.width / 2, right: entry.x + entry.width / 2, y: entry.y }));
    for (let i = 0; i < boxes.length; i += 1) {
      for (let j = i + 1; j < boxes.length; j += 1) {
        if (Math.abs(boxes[i].y - boxes[j].y) < 10) {
          expect(Math.max(boxes[i].left, boxes[j].left)).toBeGreaterThanOrEqual(Math.min(boxes[i].right, boxes[j].right) - 0.5);
        }
      }
    }
    expect(pageErrors).toEqual([]);
    await page.close();
  });

  test('light theme terrain and captures render, and resizing repaints at the new size', async () => {
    const { page, pageErrors } = await open();
    const result = await page.evaluate(async () => {
      const app = (window as any).__pocketEvolution;
      app.suspended = true;
      app.renderer.setTheme('light');
      app.renderer.setWorld(app.world);
      app.renderer.render(app.world, { alpha: 1, selectedId: -1 });
      const lightShare = app.renderer.captureShareImage(app.world, {});
      app.renderer.resize(375, 667, 2);
      app.renderer.render(app.world, { alpha: 1, selectedId: -1 });
      const pixels = app.renderer.canvas.getContext('2d').getImageData(20, 20, 12, 12).data;
      const unique = new Set();
      for (let i = 0; i < pixels.length; i += 4) unique.add(`${pixels[i]},${pixels[i + 1]},${pixels[i + 2]}`);
      return {
        lightPrefix: lightShare.slice(0, 22),
        canvasWidth: app.renderer.canvas.width,
        canvasHeight: app.renderer.canvas.height,
        uniqueColors: unique.size,
      };
    });
    expect(result.lightPrefix).toBe('data:image/png;base64,');
    expect(result.canvasWidth).toBe(750);
    expect(result.canvasHeight).toBe(1334);
    expect(result.uniqueColors).toBeGreaterThan(3);
    expect(pageErrors).toEqual([]);
    await page.close();
  });
});
