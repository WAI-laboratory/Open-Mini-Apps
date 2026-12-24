import type { Server } from 'node:http';
import type { Browser, BrowserContext, Page } from 'puppeteer';

const { createServer } = require('../../tools/preview');
const { launch } = require('puppeteer');

const run = process.env.MINIAPPS_BROWSER ? describe : describe.skip;

const friendGame = (moves: number[], rule = 'freestyle') => ({
  moves,
  mode: 'friend',
  level: 'medium',
  rule,
  human: 'b',
  result: null,
  counted: false,
});

async function waitFor(page: Page, expression: string, timeout = 5000) {
  await page.waitForFunction(expression, { polling: 'raf', timeout });
}

async function seed(page: Page, entries: Record<string, unknown>) {
  await page.evaluate(async (values) => {
    const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
    let db: IDBDatabase | null = null;
    for (let tries = 0; tries < 100 && !db; tries += 1) {
      const names = ((await indexedDB.databases()) || [])
        .map((d) => d.name || '')
        .filter((name) => name.startsWith('miniapp'))
        .sort((a, b) => Number(b.includes(':')) - Number(a.includes(':')));
      for (const name of names) {
        const opened: IDBDatabase | null = await new Promise((resolve) => {
          const request = indexedDB.open(name);
          request.onsuccess = () => resolve(request.result);
          request.onerror = () => resolve(null);
        });
        if (opened && opened.objectStoreNames.contains('kv')) {
          db = opened;
          break;
        }
        if (opened) opened.close();
      }
      if (!db) await wait(50);
    }
    if (!db) throw new Error('store was not created');
    await new Promise<void>((resolve, reject) => {
      const tx = db!.transaction('kv', 'readwrite');
      for (const [key, value] of Object.entries(values)) tx.objectStore('kv').put(value, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  }, entries);
  await page.reload({ waitUntil: 'networkidle0' });
  await page.waitForSelector('.board');
}

/** Reloads once every write the app has started is committed. */
async function reload(page: Page) {
  await page.evaluate(async () => {
    const names = ((await indexedDB.databases()) || []).map((d) => d.name || '').filter((n) => n.startsWith('miniapp'));
    for (const name of names) {
      const db: IDBDatabase = await new Promise((resolve, reject) => {
        const req = indexedDB.open(name);
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
      if (db.objectStoreNames.contains('kv')) {
        await new Promise<void>((resolve, reject) => {
          const tx = db.transaction('kv', 'readwrite');
          tx.oncomplete = () => resolve();
          tx.onerror = () => reject(tx.error);
        });
      }
      db.close();
    }
  });
  await page.reload({ waitUntil: 'networkidle0' });
  await page.waitForSelector('.board');
}

run('Omok in a browser', () => {
  jest.setTimeout(60_000);

  let browser: Browser;
  let server: Server;
  let url: string;
  let context: BrowserContext;
  let page: Page;
  let errors: string[];

  beforeAll(async () => {
    browser = await launch({ headless: true });
    server = createServer('omok');
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('Expected a TCP address');
    url = 'http://127.0.0.1:' + address.port + '/';
  });

  afterAll(async () => {
    await browser?.close();
    if (server) await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  beforeEach(async () => {
    context = await browser.createBrowserContext();
    page = await context.newPage();
    errors = [];
    page.on('pageerror', (error) => errors.push(String(error)));
    page.on('console', (message) => {
      if (message.type() === 'error') errors.push(message.text());
    });
    await page.setViewport({ width: 375, height: 667, isMobile: true, hasTouch: true });
    await page.evaluateOnNewDocument(() => Object.defineProperty(navigator, 'language', { value: 'en-US' }));
    await page.goto(url, { waitUntil: 'networkidle0' });
    await page.waitForSelector('.board .cell');
  });

  afterEach(async () => {
    await context?.close();
    expect(errors).toEqual([]);
  });

  test('tapping an empty point twice places a stone and updates the status', async () => {
    expect(await page.$$eval('.board .cell', (cells) => cells.length)).toBe(225);
    expect(await page.$eval('.board .cell[data-cell="112"]', (cell) => cell.getAttribute('aria-label'))).toBe('H8, empty');
    const initial = await page.$eval('.status .detail', (node) => node.textContent);
    expect(initial).toContain('Tap a point once');

    await page.click('.board .cell[data-cell="112"]');
    await waitFor(page, "Boolean(document.querySelector('.board .cell[data-cell=\"112\"].preview .stone.preview'))");
    expect(await page.$eval('.status .detail', (node) => node.textContent)).toBe('Tap the same point again to place it.');

    await page.click('.board .cell[data-cell="112"]');
    await waitFor(page, "Boolean(document.querySelector('.board .cell[data-cell=\"112\"] .stone:not(.preview)'))");
    await waitFor(
      page,
      "!document.querySelector('.status.busy') && /^Computer played/.test(document.querySelector('.status .detail')?.textContent || '')",
    );
    const state = await page.evaluate(() => ({
      label: document.querySelector('.board .cell[data-cell="112"]')?.getAttribute('aria-label'),
      stones: document.querySelectorAll('.board .stone:not(.preview)').length,
      detail: document.querySelector('.status .detail')?.textContent,
    }));
    expect(state.label).toBe('H8, black');
    expect(state.stones).toBe(2);
    expect(state.detail).toMatch(/^Computer played [A-O]\d+\.$/);
  });

  test('renju rejects a seeded double-three point without placing a stone', async () => {
    // Black has (7,5), (7,6), (5,7) and (6,7); White has four corners far away.
    await seed(page, {
      game: friendGame([110, 0, 111, 1, 82, 2, 97, 3], 'renju'),
    });
    expect(await page.$eval('.status .meta', (node) => node.textContent)).toContain('Renju');
    expect(await page.$$eval('.board .stone:not(.preview)', (stones) => stones.length)).toBe(8);

    await page.click('.board .cell[data-cell="112"]');
    await waitFor(page, "/double-three/.test(document.querySelector('.status .detail')?.textContent || '')");
    const state = await page.evaluate(() => ({
      detail: document.querySelector('.status .detail')?.textContent,
      preview: Boolean(document.querySelector('.board .cell[data-cell="112"].preview')),
      stoneAtPoint: Boolean(document.querySelector('.board .cell[data-cell="112"] .stone')),
      stones: document.querySelectorAll('.board .stone:not(.preview)').length,
    }));
    expect(state.detail).toBe('Forbidden move: double-three.');
    expect(state.preview).toBe(false);
    expect(state.stoneAtPoint).toBe(false);
    expect(state.stones).toBe(8);

    await page.click('.board .cell[data-cell="112"]');
    expect(await page.$$eval('.board .stone:not(.preview)', (stones) => stones.length)).toBe(8);
  });

  test('reloading keeps the moves placed in the game', async () => {
    await page.click('.board .cell[data-cell="112"]');
    await page.click('.board .cell[data-cell="112"]');
    await waitFor(page, "Boolean(document.querySelector('.board .cell[data-cell=\"112\"] .stone:not(.preview)'))");
    await waitFor(
      page,
      "!document.querySelector('.status.busy') && document.querySelectorAll('.board .stone:not(.preview)').length === 2",
    );
    const before = await page.$$eval('.board .stone:not(.preview)', (stones) =>
      stones.map((stone) => (stone.parentElement as HTMLElement).getAttribute('data-cell')).sort(),
    );
    expect(before).toContain('112');

    await reload(page);
    const after = await page.evaluate(() => ({
      stones: [...document.querySelectorAll('.board .stone:not(.preview)')]
        .map((stone) => (stone.parentElement as HTMLElement).getAttribute('data-cell'))
        .sort(),
      center: document.querySelector('.board .cell[data-cell="112"]')?.getAttribute('aria-label'),
      headline: document.querySelector('.status .headline')?.textContent,
    }));
    expect(after.stones).toEqual(before);
    expect(after.center).toBe('H8, black');
    expect(after.headline).toBe('Your move.');
  });
});
