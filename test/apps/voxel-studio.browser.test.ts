// @ts-nocheck
// MINIAPPS_BROWSER=1 npx jest test/apps/voxel-studio.browser.test.ts --runInBand
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createServer } = require('../../tools/preview');

const run = process.env.MINIAPPS_BROWSER ? describe : describe.skip;
run('Voxel Studio browser', () => {
  jest.setTimeout(45_000);
  let browser, server, url;
  const contexts = [];
  const temporary = [];

  beforeAll(async () => {
    browser = await require('puppeteer').launch({ headless: true, args: ['--lang=en-US', '--enable-unsafe-swiftshader'] });
    server = createServer('voxel-studio');
    await new Promise((resolve) => server.listen(0, resolve));
    url = 'http://localhost:' + server.address().port + '/';
  });

  afterAll(async () => {
    await Promise.all(contexts.map((context) => context.close()));
    await browser?.close();
    await new Promise((resolve) => server?.close(resolve));
    for (const dir of temporary) fs.rmSync(dir, { recursive: true, force: true });
  });

  async function open({ touch = false, native = false, width = 390, height = 844, trackBuffers = false } = {}) {
    const context = await browser.createBrowserContext();
    contexts.push(context);
    const page = await context.newPage();
    const errors = [];
    page.setDefaultTimeout(7000);
    await page.evaluateOnNewDocument(() => {
      Object.defineProperty(navigator, 'language', { value: 'en-US' });
      Object.defineProperty(navigator, 'languages', { value: ['en-US'] });
    });
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
    if (trackBuffers) await page.evaluateOnNewDocument(() => {
      const prototype = WebGLRenderingContext.prototype;
      const create = prototype.createBuffer;
      const remove = prototype.deleteBuffer;
      const live = new Set();
      prototype.createBuffer = function () {
        const buffer = create.call(this);
        if (buffer) live.add(buffer);
        return buffer;
      };
      prototype.deleteBuffer = function (buffer) {
        live.delete(buffer);
        return remove.call(this, buffer);
      };
      window.voxelBufferCount = () => live.size;
    });
    if (native) await page.evaluateOnNewDocument(() => {
      window.hostEvents = {};
      window.hostFiles = [];
      window.SnapnoteMiniApp = {
        runtime: 4, host: 'openminiapp-android', locale: 'en-US', appId: 'com.sobabear.voxelstudio',
        capabilities: ['files.export', 'share.compose'],
        ready() { window.hostReady = true; },
        on(name, f) { window.hostEvents[name] = f; },
        files: { export(value) { window.hostFiles.push(value); return { status: 'ok' }; } },
        share: { compose(value) { window.hostFiles.push(...value.files); return { status: 'ok' }; } },
      };
    });
    await page.setViewport({ width, height, deviceScaleFactor: 2, isMobile: touch, hasTouch: touch });
    await page.goto(url);
    await page.waitForSelector('.vs-swatch');
    return { context, page, errors };
  }

  const click = (page, id) => page.click('[data-action="' + id + '"]');
  const clickPanel = async (page, id) => {
    const selector = 'dialog[open] [data-action="' + id + '"]';
    await page.waitForSelector(selector);
    await page.waitForFunction(() => document.getAnimations().every((animation) => animation.playState !== 'running'));
    await page.click(selector);
  };
  const count = (page, value) => page.waitForFunction((value) => document.querySelector('.vs-name p').textContent.split('·').at(-1).trim() === value + ' voxels', {}, value);
  const title = (page, name) => page.waitForFunction((name) => document.querySelector('h1').textContent === name, {}, name);
  const center = (page) => page.$eval('canvas', (canvas) => {
    const rect = canvas.getBoundingClientRect();
    return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2, height: rect.height };
  });

  async function blank(page, name) {
    await click(page, 'projects');
    await clickPanel(page, 'newProject');
    const input = 'dialog[open] input[type=text]';
    await page.$eval(input, (el) => el.select());
    await page.type(input, name);
    await page.select('dialog[open] select', '16');
    await clickPanel(page, 'create');
    await title(page, name);
    await page.waitForSelector('dialog[open]', { hidden: true });
    await count(page, 0);
  }

  async function downloadDir(page, context) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'voxel-studio-'));
    temporary.push(dir);
    const client = await page.createCDPSession();
    await client.send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: dir, browserContextId: context.id });
    return dir;
  }

  async function waitFile(dir, filename) {
    const file = path.join(dir, filename);
    const deadline = Date.now() + 6000;
    while (!fs.existsSync(file) && Date.now() < deadline) await new Promise((resolve) => setTimeout(resolve, 50));
    expect(fs.existsSync(file)).toBe(true);
    return file;
  }

  test('creates, builds, paints, erases, undoes, reloads, and round-trips JSON and PNG', async () => {
    const { page, context, errors } = await open({ width: 375, height: 812, touch: true });
    expect(await page.$eval('.vs-swatches', (node) => node.children.length)).toBe(10);
    await blank(page, 'Test diorama');
    await click(page, 'view');
    await clickPanel(page, 'top');
    await page.keyboard.press('Escape');
    const p = await center(page);
    await page.touchscreen.tap(p.x + 10, p.y + 10);
    await count(page, 1);
    await click(page, 'view');
    await clickPanel(page, 'iso');
    await page.keyboard.press('Escape');
    const q = await center(page);
    await page.touchscreen.tap(q.x, q.y - 23);
    await count(page, 2);
    await click(page, 'paint');
    await page.click('.vs-swatches button[aria-label="#437455"]');
    await page.touchscreen.tap(q.x, q.y);
    await page.waitForFunction(() => document.querySelector('.vs-save-status').textContent === 'Saved on this device');
    await click(page, 'erase');
    await page.touchscreen.tap(q.x, q.y);
    await count(page, 1);
    await click(page, 'undo');
    await count(page, 2);
    await click(page, 'redo');
    await count(page, 1);
    await click(page, 'undo');
    await count(page, 2);
    await page.waitForFunction(() => document.querySelector('.vs-save-status').textContent === 'Saved on this device');
    await page.reload();
    await title(page, 'Test diorama');
    await count(page, 2);

    const dir = await downloadDir(page, context);
    await click(page, 'export');
    await clickPanel(page, 'json');
    const json = await waitFile(dir, 'Test diorama.json');
    const data = JSON.parse(fs.readFileSync(json, 'utf8'));
    expect(data.voxels).toEqual(expect.arrayContaining([[8, 0, 8, 0x437455], [8, 1, 8, 0xeeb16f]]));

    await click(page, 'export');
    await clickPanel(page, 'transparent');
    const png = fs.readFileSync(await waitFile(dir, 'Test diorama.png'));
    expect(png.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
    const pixels = await page.evaluate(async (data) => {
      const bitmap = await createImageBitmap(new Blob([Uint8Array.from(data)], { type: 'image/png' }));
      const image = document.createElement('canvas');
      image.width = bitmap.width;
      image.height = bitmap.height;
      const ctx = image.getContext('2d');
      ctx.drawImage(bitmap, 0, 0);
      const alpha = ctx.getImageData(0, 0, image.width, image.height).data;
      return { corner: alpha[3], visible: alpha.some((value, i) => i % 4 === 3 && value > 0), width: image.width, height: image.height };
    }, Array.from(png));
    expect(pixels).toMatchObject({ corner: 0, visible: true, height: 1600 });
    await (await page.$('input[type=file]')).uploadFile(json);
    await page.waitForFunction(() => document.querySelector('.vs-save-status').textContent === 'Saved on this device');
    await count(page, 2);
    await click(page, 'projects');
    await page.waitForSelector('[data-project=voxel-project-3]');
    expect(await page.$$('.vs-card')).toHaveLength(3);
    expect(errors).toEqual([]);
  });

  test('keeps navigation, pinch and long-press isolated from edit transactions', async () => {
    const { page, errors } = await open({ touch: true, width: 360, height: 760, native: true });
    await blank(page, 'Touch world');
    expect(await page.evaluate(() => window.hostReady)).toBe(true);
    await click(page, 'navigate');
    const p = await center(page);
    const client = await page.createCDPSession();
    const send = (type, touchPoints) => client.send('Input.dispatchTouchEvent', { type, touchPoints });
    await send('touchStart', [{ x: p.x, y: p.y, id: 1 }]);
    await send('touchMove', [{ x: p.x + 55, y: p.y - 10, id: 1 }]);
    await send('touchEnd', []);
    await count(page, 0);
    await click(page, 'edit');
    await send('touchStart', [{ x: p.x - 20, y: p.y, id: 1 }]);
    await send('touchMove', [{ x: p.x + 6, y: p.y - 10, id: 1 }]);
    await send('touchStart', [{ x: p.x + 6, y: p.y - 10, id: 1 }, { x: p.x + 55, y: p.y + 25, id: 2 }]);
    await send('touchMove', [{ x: p.x - 19, y: p.y - 26, id: 1 }, { x: p.x + 65, y: p.y + 34, id: 2 }]);
    await send('touchEnd', []);
    await count(page, 0);
    expect(await page.$eval('[data-action=undo]', (node) => node.disabled)).toBe(true);
    await click(page, 'axis');
    await send('touchStart', [{ x: p.x - 42, y: p.y - 12, id: 1 }]);
    await send('touchMove', [{ x: p.x + 38, y: p.y + 14, id: 1 }]);
    await send('touchEnd', []);
    await page.waitForFunction(() => Number(document.querySelector('.vs-name p').textContent.match(/(\d+) voxels/)[1]) > 1);
    await send('touchStart', [{ x: p.x, y: p.y, id: 1 }]);
    await new Promise((resolve) => setTimeout(resolve, 600));
    await send('touchEnd', []);
    await click(page, 'undo');
    await count(page, 0);
    await click(page, 'redo');
    await page.waitForFunction(() => Number(document.querySelector('.vs-name p').textContent.match(/(\d+) voxels/)[1]) > 1);

    await page.evaluate(() => { window.hostEvents.pause(); window.hostEvents.resume(); });
    await click(page, 'export');
    await clickPanel(page, 'json');
    await page.waitForFunction(() => window.hostFiles.length === 1);
    const result = await page.evaluate(() => window.hostFiles[0]);
    expect(result.mimeType).toBe('application/json');
    expect(JSON.parse(Buffer.from(result.data, 'base64').toString()).voxels.length).toBeGreaterThan(1);
    expect(errors).toEqual([]);
  });

  test('previews advanced placement before applying it and switches projects repeatedly', async () => {
    const { page, errors } = await open({ width: 1440, height: 900, trackBuffers: true });
    await blank(page, 'Shape test');
    await click(page, 'shape');
    const p = await center(page);
    await page.mouse.click(p.x - 40, p.y - 15);
    await page.mouse.click(p.x + 38, p.y + 20);
    await page.waitForSelector('[data-action=place]');
    await count(page, 0);
    await click(page, 'place');
    await page.waitForFunction(() => !document.querySelector('.vs-name p').textContent.endsWith('·  0 voxels'));
    const before = await page.$eval('.vs-name p', (node) => node.textContent);
    await click(page, 'tools');
    await clickPanel(page, 'terrain');
    await clickPanel(page, 'preview');
    await page.waitForSelector('[data-action=replace]');
    expect(await page.$eval('.vs-name p', (node) => node.textContent)).toBe(before);
    await click(page, 'cancel');
    expect(await page.$eval('.vs-name p', (node) => node.textContent)).toBe(before);
    const buffers = () => page.evaluate(() => new Promise((resolve) => {
      requestAnimationFrame(() => requestAnimationFrame(() => resolve(window.voxelBufferCount())));
    }));
    const beforeSwitching = await buffers();
    for (let i = 0; i < 3; i++) {
      await click(page, 'projects');
      await page.waitForSelector('[data-project=voxel-project-1]');
      await page.waitForFunction(() => document.getAnimations().every((animation) => animation.playState !== 'running'));
      await page.click('[data-project=voxel-project-1]');
      await title(page, 'Alder Cabin');
      await click(page, 'projects');
      await page.waitForSelector('[data-project=voxel-project-2]');
      await page.waitForFunction(() => document.getAnimations().every((animation) => animation.playState !== 'running'));
      await page.click('[data-project=voxel-project-2]');
      await title(page, 'Shape test');
      expect(await page.$eval('.vs-name p', (node) => node.textContent)).toBe(before);
      expect(await buffers()).toBe(beforeSwitching);
    }
    expect(errors).toEqual([]);
  });
  test('recovers the renderer after context loss and retains the active artwork', async () => {
    const { page, errors } = await open({ width: 844, height: 390, touch: true });
    const lost = await page.$eval('canvas', (canvas) => {
      const gl = canvas.getContext('webgl');
      window.loseVoxelContext = gl.getExtension('WEBGL_lose_context');
      if (!window.loseVoxelContext) return false;
      window.loseVoxelContext.loseContext();
      return true;
    });
    expect(lost).toBe(true);
    await page.waitForFunction(() => document.querySelector('.vs-status').textContent.includes('restarting'));
    await page.evaluate(() => window.loseVoxelContext.restoreContext());
    await page.waitForSelector('.vs-status', { hidden: true });
    await count(page, 874);
    const ratio = await page.$eval('canvas', (canvas) => canvas.clientHeight / innerHeight);
    expect(ratio).toBeGreaterThan(.5);
    expect(errors).toEqual([]);
  });
});
