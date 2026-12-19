import type { Server } from 'node:http';
import type { Browser, BrowserContext, Page } from 'puppeteer';

const { createServer } = require('../../tools/preview');
const { launch } = require('puppeteer');

const run = process.env.MINIAPPS_BROWSER ? describe : describe.skip;
const selectedShip = '.ship-chip[aria-pressed="true"]';
const progress = '.placement-summary span';
const autoPlace = '::-p-aria([name="Auto-place remaining"][role="button"])';
const start = '::-p-aria([name="Start battle"][role="button"])';

async function waitForSavedFleet(page: Page, count: number) {
  // Keep the dynamic import in the browser, outside Babel's test transform.
  await page.waitForFunction(`(async () => {
    const { openStore } = await import('./kit/store.js');
    const store = await openStore({ schema: 1, keys: ['game', 'stats', 'level'] });
    try {
      const game = await store.get('game');
      return game?.player.ships.length === ${count};
    } finally {
      store.close?.();
    }
  })()`, { polling: 50, timeout: 5_000 });
}

function selectedName(page: Page) {
  return page.$eval(selectedShip, (chip) => chip.getAttribute('aria-label'));
}

function placedCount(page: Page) {
  return page.$eval(progress, (text) => text.textContent);
}

function isDisabled(page: Page, selector: string) {
  return page.$eval(selector, (button: HTMLButtonElement) => button.disabled);
}

run('Fleet Hunt placement in a browser', () => {
  jest.setTimeout(30_000);

  let browser: Browser;
  let server: Server;
  let url: string;
  let context: BrowserContext;
  let page: Page;
  let errors: string[];

  beforeAll(async () => {
    browser = await launch({ headless: true });
    server = createServer('sea-battle');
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
    await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
    await page.evaluateOnNewDocument(() => Object.defineProperty(navigator, 'language', { value: 'en-US' }));
    await page.goto(url);
    await page.waitForSelector('.manual');
    await page.click('.manual');
    await page.waitForSelector(progress);
  });

  afterEach(async () => {
    await context?.close();
    expect(errors).toEqual([]);
  });

  test('resumes with the next ship, preserves manual placements, and can start a battle', async () => {
    expect(await selectedName(page)).toBe('Carrier, 5 cells');
    expect(await placedCount(page)).toBe('0 of 5 placed');
    expect(await isDisabled(page, start)).toBe(true);

    await page.click('[aria-label="A1, water"]');
    await waitForSavedFleet(page, 1);
    await page.reload();
    await page.waitForSelector(progress);

    expect(await selectedName(page)).toBe('Battleship, 4 cells');
    expect(await placedCount(page)).toBe('1 of 5 placed');
    await page.click('[aria-label="A2, water"]');
    expect(await selectedName(page)).toBe('Destroyer, 3 cells');
    expect(await placedCount(page)).toBe('2 of 5 placed');

    await page.click(autoPlace);
    await waitForSavedFleet(page, 5);
    await page.reload();
    await page.waitForSelector(progress);

    expect(await placedCount(page)).toBe('5 of 5 placed');
    expect(await page.$eval('.placement-summary strong', (text) => text.textContent)).toBe('Fleet ready');
    expect(await page.$(selectedShip)).toBeNull();
    expect(await page.$$eval('[aria-label="A1, your ship"], [aria-label="A2, your ship"]', (cells) => cells.length)).toBe(2);
    expect(await isDisabled(page, autoPlace)).toBe(true);
    expect(await isDisabled(page, start)).toBe(false);

    await page.click(start);
    await page.waitForSelector('[role="group"][aria-label="Enemy waters"]', { visible: true });
  });

  test('selects a picked-up ship and holds that selection after an invalid position', async () => {
    await page.click('[aria-label="A1, water"]');
    await page.click('[aria-label="A2, water"]');
    await page.click('[aria-label="A1, your ship"]');

    expect(await selectedName(page)).toBe('Carrier, 5 cells');
    expect(await placedCount(page)).toBe('1 of 5 placed');

    await page.click('[aria-label="J1, water"]');
    expect(await page.$eval('.mk-toast', (message) => message.textContent)).toBe('That ship does not fit there.');
    expect(await selectedName(page)).toBe('Carrier, 5 cells');
    expect(await placedCount(page)).toBe('1 of 5 placed');
    await waitForSavedFleet(page, 1);
  });
});
