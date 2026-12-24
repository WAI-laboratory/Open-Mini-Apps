import type { Server } from 'node:http';
import type { Browser, BrowserContext, Page } from 'puppeteer';

const { createServer } = require('../../tools/preview');
const { launch } = require('puppeteer');

const run = process.env.MINIAPPS_BROWSER ? describe : describe.skip;
const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

const game = (fen: string, moves: string[], mode = 'friend') => ({
  fen,
  moves,
  mode,
  level: 'easy',
  human: 'w',
  result: null,
  reason: '',
  counted: false,
});

async function waitFor(page: Page, expression: string, timeout = 3000) {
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

run('Chess motion in a browser', () => {
  jest.setTimeout(60_000);

  let browser: Browser;
  let server: Server;
  let url: string;
  let context: BrowserContext;
  let page: Page;
  let errors: string[];

  beforeAll(async () => {
    browser = await launch({ headless: true });
    server = createServer('chess');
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
    await page.waitForSelector('.board');
  });

  afterEach(async () => {
    await context?.close();
    expect(errors).toEqual([]);
  });

  test('a move slides, and a second move during the slide updates state immediately', async () => {
    await seed(page, { game: game(START, []) });
    await page.evaluate(async () => {
      const b = (sq: number) => document.querySelector(`.board [data-sq="${sq}"]`) as HTMLElement;
      const raf = () => new Promise((resolve) => requestAnimationFrame(resolve));
      const waitFor = (fn: () => boolean) => new Promise<void>((resolve) => {
        const tick = () => (fn() ? resolve() : requestAnimationFrame(tick));
        tick();
      });
      b(52).click();
      await raf();
      b(36).click();
      await waitFor(() => Boolean(document.querySelector('.piece.sliding')));
      // Black replies while the white pawn is still sliding.
      b(12).click();
      await raf();
      b(28).click();
    });
    await waitFor(page, "document.querySelectorAll('.piece.sliding').length === 1");
    expect(await page.$eval('.piece.sliding', (node) => getComputedStyle(node).animationName)).toBe('chess-slide');
    const during = await page.evaluate(() => ({
      e4: document.querySelector('.board [data-sq="36"]')!.getAttribute('aria-label'),
      e5: document.querySelector('.board [data-sq="28"]')!.getAttribute('aria-label'),
      e2: document.querySelector('.board [data-sq="52"]')!.getAttribute('aria-label'),
      e7: document.querySelector('.board [data-sq="12"]')!.getAttribute('aria-label'),
    }));
    expect(during.e4).toContain('White Pawn');
    expect(during.e5).toContain('Black Pawn');
    expect(during.e2).toBe('e2');
    expect(during.e7).toBe('e7');

    await new Promise((resolve) => setTimeout(resolve, 260));
    const end = await page.evaluate(() => ({
      sliding: document.querySelectorAll('.piece.sliding').length,
      ghosts: document.querySelectorAll('.piece.ghost-capture').length,
      running: document.getAnimations().length,
      moves: [...document.querySelectorAll('.move-list li')].map((li) => li.textContent?.replace(/\s+/g, ' ').trim()),
      status: document.querySelector('.status .headline')?.textContent,
    }));
    expect(end).toEqual({ sliding: 0, ghosts: 0, running: 0, moves: ['1.e4e5'], status: 'White to move.' });
  });

  test('captures fade, castling slides both pieces, and check pulses', async () => {
    await seed(page, { game: game(START, ['e2e4', 'd7d5']) });
    await page.evaluate(async () => {
      const b = (sq: number) => document.querySelector(`.board [data-sq="${sq}"]`) as HTMLElement;
      const raf = () => new Promise((resolve) => requestAnimationFrame(resolve));
      const waitFor = (fn: () => boolean) => new Promise<void>((resolve) => {
        const tick = () => (fn() ? resolve() : requestAnimationFrame(tick));
        tick();
      });
      b(36).click();
      await raf();
      b(27).click();
      await waitFor(() => Boolean(document.querySelector('.piece.ghost-capture')));
    });
    const capture = await page.evaluate(() => ({
      ghost: Boolean(document.querySelector('.piece.ghost-capture')),
      ghostAnimation: getComputedStyle(document.querySelector('.piece.ghost-capture')!).animationName,
      ghostDuration: getComputedStyle(document.querySelector('.piece.ghost-capture')!).animationDuration,
      slideAnimation: getComputedStyle(document.querySelector('.piece.sliding')!).animationName,
    }));
    expect(capture).toEqual({ ghost: true, ghostAnimation: 'chess-capture', ghostDuration: '0.18s', slideAnimation: 'chess-slide' });

    await seed(page, { game: game(START, ['e2e4', 'e7e5', 'g1f3', 'b8c6', 'f1c4', 'f8c5']) });
    const castle = await page.evaluate(async () => {
      const b = (sq: number) => document.querySelector(`.board [data-sq="${sq}"]`) as HTMLElement;
      const raf = () => new Promise((resolve) => requestAnimationFrame(resolve));
      const waitFor = (fn: () => boolean) => new Promise<void>((resolve) => {
        const tick = () => (fn() ? resolve() : requestAnimationFrame(tick));
        tick();
      });
      b(60).click();
      await raf();
      b(62).click();
      await waitFor(() => document.querySelectorAll('.piece.sliding').length === 2);
      return [...document.querySelectorAll('.piece.sliding')].map((node) => (node.parentElement as HTMLElement).dataset.sq).sort();
    });
    expect(castle).toEqual(['61', '62']);
    await new Promise((resolve) => setTimeout(resolve, 260));
    expect(await page.$$eval('.board .piece', (pieces) => pieces.length)).toBe(32);
    expect(await page.$eval('.board [data-sq="62"]', (n) => n.getAttribute('aria-label'))).toContain('White King');
    expect(await page.$eval('.board [data-sq="61"]', (n) => n.getAttribute('aria-label'))).toContain('White Rook');

    await seed(page, { game: game('4k3/8/8/8/8/8/8/K6R w - - 0 1', []) });
    await page.evaluate(async () => {
      const b = (sq: number) => document.querySelector(`.board [data-sq="${sq}"]`) as HTMLElement;
      const raf = () => new Promise((resolve) => requestAnimationFrame(resolve));
      const waitFor = (fn: () => boolean) => new Promise<void>((resolve) => {
        const tick = () => (fn() ? resolve() : requestAnimationFrame(tick));
        tick();
      });
      b(63).click();
      await raf();
      b(60).click();
      await waitFor(() => Boolean(document.querySelector('.square.check-pulse')));
    });
    const check = await page.evaluate(() => ({
      cls: document.querySelector('.square.check-pulse')!.className,
      animation: getComputedStyle(document.querySelector('.square.check-pulse')!).animationName,
      duration: getComputedStyle(document.querySelector('.square.check-pulse')!).animationDuration,
      headline: document.querySelector('.status .headline')?.textContent,
    }));
    expect(check).toEqual({ cls: 'square light check check-pulse', animation: 'chess-check', duration: '0.72s', headline: 'Check! Black to move.' });
  });

  test('promotion keeps the pawn while it slides, then shows the chosen piece', async () => {
    await seed(page, { game: game('8/P6k/8/8/8/8/8/K7 w - - 0 1', []) });
    await page.click('.board [data-sq="8"]');
    await page.click('.board [data-sq="0"]');
    await page.waitForSelector('.promotion .choice');
    await page.click('.promotion .choice[aria-label="Queen"]');
    await waitFor(page, "Boolean(document.querySelector('.piece.sliding'))");
    expect(await page.$eval('.piece.sliding', (p) => p.querySelectorAll('path').length)).toBe(4);
    await waitFor(page, "document.querySelector('.board [data-sq=\"0\"] .piece')?.querySelectorAll('path').length === 9");
    expect(await page.$eval('.board [data-sq="0"]', (n) => n.getAttribute('aria-label'))).toContain('White Queen');
    expect(await page.$$eval('.piece.sliding', (n) => n.length)).toBe(0);
  });

  test('computer mode keeps the human slide until animationend', async () => {
    await seed(page, { game: game(START, [], 'computer') });
    const result = await page.evaluate(async () => {
      const b = (sq: number) => document.querySelector(`.board [data-sq="${sq}"]`) as HTMLElement;
      const raf = () => new Promise((resolve) => requestAnimationFrame(resolve));
      const waitFor = (fn: () => boolean) => new Promise<void>((resolve) => {
        const tick = () => (fn() ? resolve() : requestAnimationFrame(tick));
        tick();
      });
      b(52).click();
      await raf();
      const t0 = performance.now();
      b(36).click();
      await waitFor(() => Boolean(document.querySelector('.piece.sliding')));
      const node = document.querySelector('.piece.sliding');
      const thinking = document.querySelector('.status .headline')?.textContent;
      await waitFor(() => !node!.isConnected || !node!.classList.contains('sliding'));
      const lifetime = performance.now() - t0;
      await waitFor(() => /^Computer played/.test(document.querySelector('.status .detail')?.textContent || ''));
      return { lifetime, thinking, reply: document.querySelector('.status .detail')?.textContent, e4: b(36).getAttribute('aria-label') };
    });
    expect(result.lifetime).toBeGreaterThanOrEqual(150);
    expect(result.thinking).toBe('The computer is thinking…');
    expect(result.reply).toMatch(/^Computer played/);
    expect(result.e4).toContain('White Pawn');
  });

  test('computer mode keeps a human capture ghost for at least 150ms', async () => {
    await seed(page, { game: game(START, ['e2e4', 'd7d5'], 'computer') });
    const result = await page.evaluate(async () => {
      const b = (sq: number) => document.querySelector(`.board [data-sq="${sq}"]`) as HTMLElement;
      const raf = () => new Promise((resolve) => requestAnimationFrame(resolve));
      const waitFor = (fn: () => boolean) => new Promise<void>((resolve) => {
        const tick = () => (fn() ? resolve() : requestAnimationFrame(tick));
        tick();
      });
      b(36).click();
      await raf();
      const t0 = performance.now();
      b(27).click();
      await waitFor(() => Boolean(document.querySelector('.piece.ghost-capture')));
      const ghost = document.querySelector('.piece.ghost-capture');
      const animation = getComputedStyle(ghost!).animationName;
      const d5 = b(27).getAttribute('aria-label');
      await waitFor(() => !ghost!.isConnected);
      const lifetime = performance.now() - t0;
      await waitFor(() => /^Computer played/.test(document.querySelector('.status .detail')?.textContent || ''));
      return { lifetime, animation, d5 };
    });
    expect(result.animation).toBe('chess-capture');
    expect(result.lifetime).toBeGreaterThanOrEqual(150);
    expect(result.d5).toContain('White Pawn');
  });

  test('computer mode keeps a human check pulse for at least 600ms', async () => {
    await seed(page, { game: game('4k3/8/8/8/8/8/8/K6R w - - 0 1', [], 'computer') });
    const result = await page.evaluate(async () => {
      const b = (sq: number) => document.querySelector(`.board [data-sq="${sq}"]`) as HTMLElement;
      const raf = () => new Promise((resolve) => requestAnimationFrame(resolve));
      const waitFor = (fn: () => boolean) => new Promise<void>((resolve) => {
        const tick = () => (fn() ? resolve() : requestAnimationFrame(tick));
        tick();
      });
      b(63).click();
      await raf();
      const t0 = performance.now();
      b(60).click();
      await waitFor(() => Boolean(document.querySelector('.square.check-pulse')));
      const firstSquare = document.querySelector('.square.check-pulse')?.getAttribute('data-sq');
      const squareClass = document.querySelector('.square.check-pulse')?.className;
      await waitFor(() => !document.querySelector('.square.check-pulse'));
      const lifetime = performance.now() - t0;
      await waitFor(() => /^Computer played/.test(document.querySelector('.status .detail')?.textContent || ''));
      return { lifetime, firstSquare, squareClass, reply: document.querySelector('.status .detail')?.textContent };
    });
    expect(result.firstSquare).toBe('4');
    expect(result.squareClass).toContain('check');
    expect(result.lifetime).toBeGreaterThanOrEqual(600);
    expect(result.reply).toMatch(/^Computer played/);
  });

  test('reduced motion removes slides, fades, pulses and keeps animation time at zero', async () => {
    await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
    await seed(page, { game: game(START, []) });
    await page.evaluate(async () => {
      const b = (sq: number) => document.querySelector(`.board [data-sq="${sq}"]`) as HTMLElement;
      const raf = () => new Promise((resolve) => requestAnimationFrame(resolve));
      const waitFor = (fn: () => boolean) => new Promise<void>((resolve) => {
        const tick = () => (fn() ? resolve() : requestAnimationFrame(tick));
        tick();
      });
      b(52).click();
      await raf();
      b(36).click();
      await waitFor(() => /White Pawn/.test(document.querySelector('.board [data-sq="36"]')!.getAttribute('aria-label') || ''));
    });
    const state = await page.evaluate(() => {
      const piece = document.querySelector('.board [data-sq="36"] .piece') as HTMLElement;
      const cs = getComputedStyle(piece);
      return {
        e4: document.querySelector('.board [data-sq="36"]')!.getAttribute('aria-label'),
        sliding: document.querySelectorAll('.piece.sliding').length,
        ghosts: document.querySelectorAll('.piece.ghost-capture').length,
        running: document.getAnimations().length,
        animation: cs.animationDuration,
        transition: cs.transitionDuration,
      };
    });
    expect(state).toEqual({
      e4: 'e4, White Pawn',
      sliding: 0,
      ghosts: 0,
      running: 0,
      animation: '0s',
      transition: '0s',
    });
  });
});
