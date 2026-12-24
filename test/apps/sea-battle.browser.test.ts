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

  test('at 375x667 the enemy board fits without scrolling and the fleet folds away with 28px cells', async () => {
    await page.setViewport({ width: 375, height: 667, isMobile: true, hasTouch: true });
    await page.click(autoPlace);
    await waitForSavedFleet(page, 5);
    await page.click(start);
    await page.waitForSelector('[role="group"][aria-label="Enemy waters"]', { visible: true });

    const closed = await page.evaluate(() => {
      const board = document.querySelector('.board-card:not(.own) .board') as HTMLElement;
      const cell = board.querySelector('button.cell') as HTMLElement;
      const rect = board.getBoundingClientRect();
      const toggle = document.querySelector('.fleet-toggle') as HTMLElement;
      return {
        bottom: rect.bottom,
        top: rect.top,
        vh: innerHeight,
        overflowX: document.documentElement.scrollWidth - innerWidth,
        cellWidth: cell.getBoundingClientRect().width,
        ownBoard: Boolean(document.querySelector('.board-card.own .board')),
        expanded: toggle.getAttribute('aria-expanded'),
      };
    });
    expect(closed.overflowX).toBe(0);
    expect(closed.top).toBeGreaterThanOrEqual(0);
    expect(closed.bottom).toBeLessThanOrEqual(closed.vh);
    expect(closed.cellWidth).toBeGreaterThanOrEqual(28);
    expect(closed.ownBoard).toBe(false);
    expect(closed.expanded).toBe('false');

    await page.click('.fleet-toggle');
    await page.waitForSelector('.board-card.own .board');
    const opened = await page.evaluate(() => {
      const cell = document.querySelector('.board-card.own .board button.cell') as HTMLElement;
      return {
        cellWidth: cell.getBoundingClientRect().width,
        overflowX: document.documentElement.scrollWidth - innerWidth,
        expanded: (document.querySelector('.fleet-toggle') as HTMLElement).getAttribute('aria-expanded'),
      };
    });
    expect(opened.cellWidth).toBeGreaterThanOrEqual(28);
    expect(opened.overflowX).toBe(0);
    expect(opened.expanded).toBe('true');

    await page.click('.fleet-toggle');
    expect(await page.$('.board-card.own .board')).toBeNull();
  });

  test('reduced motion fires shots without effects and with zero animation time', async () => {
    await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
    await page.click(autoPlace);
    await waitForSavedFleet(page, 5);
    await page.click(start);
    await page.waitForSelector('[role="group"][aria-label="Enemy waters"]', { visible: true });
    await page.evaluate(() => (document.querySelector('.board-card:not(.own) button.cell:not([disabled])') as HTMLElement).click());
    await page.waitForFunction(() => [...document.querySelectorAll('.board-card:not(.own) button.cell')].some((c) => /(miss|hit|sunk)$/.test(c.getAttribute('aria-label') || '')), { timeout: 3000 });
    const state = await page.evaluate(() => {
      const card = document.querySelector('.board-card:not(.own)') as HTMLElement;
      const cs = getComputedStyle(card);
      return {
        fx: document.querySelectorAll('.fx').length,
        running: document.getAnimations().length,
        animation: cs.animationDuration,
        transition: cs.transitionDuration,
      };
    });
    expect(state.fx).toBe(0);
    expect(state.running).toBe(0);
    expect(state.animation).toBe('0s');
    expect(state.transition).toBe('0s');
  });

  test('rapid taps take only one shot and the computer replies with the same effect on my fleet', async () => {
    await page.click(autoPlace);
    await waitForSavedFleet(page, 5);
    await page.click(start);
    await page.waitForSelector('[role="group"][aria-label="Enemy waters"]', { visible: true });
    await page.click('.fleet-toggle');
    await page.waitForSelector('.board-card.own .board');

    const before = await page.$$eval('.board-card:not(.own) button.cell', (cells) =>
      cells.filter((c) => /, (miss|hit|sunk)$/.test(c.getAttribute('aria-label') || '')).length,
    );
    await page.evaluate(() => {
      const cells = [...document.querySelectorAll('.board-card:not(.own) button.cell:not([disabled])')] as HTMLElement[];
      cells[0].click();
      setTimeout(() => cells[1].click(), 5);
    });
    await page.waitForFunction(
      () => !document.querySelector('.status.busy') && document.querySelectorAll('.board-card.own .cell.last').length === 1,
      { polling: 'raf', timeout: 4000 },
    );
    const after = await page.evaluate(() => ({
      enemyFired: [...document.querySelectorAll('.board-card:not(.own) button.cell')].filter((c) => /, (miss|hit|sunk)$/.test(c.getAttribute('aria-label') || '')).length,
      ownLast: document.querySelectorAll('.board-card.own .cell.last').length,
      ownFx: [...document.querySelectorAll('.board-card.own .fx')].map((n) => n.className),
      status: document.querySelector('.status')?.textContent || '',
    }));
    expect(after.enemyFired - before).toBe(1);
    expect(after.ownLast).toBe(1);
    expect(after.ownFx.length).toBe(1);
    expect(after.ownFx[0]).toMatch(/fx (ripple|blast)/);
    expect(after.status).toMatch(/The computer (missed|hit|sank)/);
    await page.waitForFunction(() => document.querySelectorAll('.fx').length === 0, { timeout: 2000 });
  });

  test('starting over while the computer is aiming discards the old shot', async () => {
    await page.click(autoPlace);
    await waitForSavedFleet(page, 5);
    await page.click(start);
    await page.waitForSelector('[role="group"][aria-label="Enemy waters"]', { visible: true });
    page.once('dialog', (dialog) => dialog.accept());
    await page.evaluate(() => {
      (document.querySelector('.board-card:not(.own) button.cell:not([disabled])') as HTMLElement).click();
      const button = [...document.querySelectorAll('.mk-actions button')].find((b) => b.textContent?.trim() === 'New game') as HTMLElement;
      setTimeout(() => button.click(), 50);
    });
    await page.waitForSelector('.quick');
    await new Promise((resolve) => setTimeout(resolve, 750));
    expect(await page.$('.quick')).not.toBeNull();
    expect(await page.$('.board-card')).toBeNull();
  });
});
