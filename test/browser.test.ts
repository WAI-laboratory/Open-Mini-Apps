export {};
/**
 * Drives the mini-apps in headless Chrome, served the way Snapnote serves
 * them (own origin, kit at kit/, runtime CSP). Opt-in because it starts a
 * browser: `npm run test:browser`.
 */
const path = require('path');

const run = process.env.MINIAPPS_BROWSER ? describe : describe.skip;

run('mini-apps in a browser', () => {
  jest.setTimeout(60000);
  const { createServer } = require('../tools/preview');
  let browser: any;
  const servers: any[] = [];

  async function open(slug: string) {
    const server = createServer(slug);
    await new Promise((resolve) => server.listen(0, resolve));
    servers.push(server);
    const page = await browser.newPage();
    const errors: string[] = [];
    page.on('pageerror', (error: Error) => errors.push(error.message));
    page.on('console', (message: any) => message.type() === 'error' && errors.push(message.text()));
    await page.evaluateOnNewDocument(() => Object.defineProperty(navigator, 'language', { get: () => 'en-US' }));
    await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
    const url = `http://localhost:${server.address().port}/`;
    await page.goto(url, { waitUntil: 'networkidle0' });
    return { page, errors, url };
  }

  /**
   * Reloads once every write the app has started is committed. Apps save after they redraw, so an
   * immediate reload can beat the last IndexedDB transaction (it did on Linux CI). Readwrite
   * transactions on one store run in order, so an empty one completes only after the earlier ones.
   */
  async function reload(page: any) {
    await page.evaluate(async () => {
      const names = ((await indexedDB.databases()) || []).map((d) => d.name || '').filter((n) => n.startsWith('miniapp'));
      for (const name of names) {
        const db: IDBDatabase = await new Promise((resolve, reject) => {
          const req = indexedDB.open(name);
          req.onsuccess = () => resolve(req.result);
          req.onerror = () => reject(req.error);
        });
        if (db.objectStoreNames.contains('kv')) {
          await new Promise((resolve, reject) => {
            const tx = db.transaction('kv', 'readwrite');
            tx.oncomplete = resolve;
            tx.onerror = () => reject(tx.error);
          });
        }
        db.close();
      }
    });
    await page.reload({ waitUntil: 'networkidle0' });
  }

  beforeAll(async () => {
    browser = await require('puppeteer').launch({ headless: true });
  });
  afterAll(async () => {
    await browser.close();
    servers.forEach((s) => s.close());
  });

  test('Units converts as you type and keeps saved pairs across reloads', async () => {
    const { page, errors } = await open('units');
    // A US device starts length at inches → centimeters.
    await page.click('.value-input', { clickCount: 3 });
    await page.type('.value-input', '180');
    await page.waitForFunction(() => document.querySelector('.result')?.textContent?.startsWith('457.2'));
    await page.click('.star');
    await page.waitForSelector('.fav');
    await reload(page);
    const pairs = await page.$$eval('.fav .mk-row-title', (nodes: Element[]) => nodes.map((n) => n.textContent));
    expect(pairs).toEqual(['in → cm']);
    expect(errors).toEqual([]);
  });

  test('Countdowns stores dates in IndexedDB and shows D-day counts', async () => {
    const { page, errors } = await open('countdowns');
    await page.click('.mk-actions .mk-button');
    await page.type('dialog input[type=text]', 'Launch');
    const target = await page.evaluate(() => {
      const d = new Date();
      d.setDate(d.getDate() + 10);
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    });
    await page.$eval('dialog input[type=date]', (el: HTMLInputElement, value: string) => (el.value = value), target);
    await page.click('dialog .mk-sheet-header button.confirm');
    await page.waitForSelector('.event');
    await reload(page);
    await page.waitForSelector('.event');
    const row = await page.$eval('.event', (el: Element) => el.textContent);
    expect(row).toContain('Launch');
    // English counts the American way; D-10 is the Korean label.
    expect(row).toContain('10days left');
    expect(row).not.toContain('D-10');
    const stored = await page.evaluate(
      () =>
        new Promise((resolve) => {
          // On the web each app has its own database (apps share sobabear.com's origin).
          const open = indexedDB.open('miniapp:com.sobabear.countdowns');
          open.onsuccess = () => {
            const get = open.result.transaction('kv').objectStore('kv').get('events');
            get.onsuccess = () => resolve(get.result.map((e: any) => e.title));
          };
        }),
    );
    expect(stored).toEqual(['Launch']);
    expect(errors).toEqual([]);
  });

  test('Countdowns refuses to save without a name', async () => {
    const { page } = await open('countdowns');
    await page.click('.mk-actions .mk-button');
    await page.click('dialog .mk-sheet-header button.confirm');
    expect(await page.$eval('dialog .mk-error', (el: Element) => el.textContent)).toBe('Give it a name.');
  });

  test('Dev Tools formats JSON and hashes with Web Crypto', async () => {
    const { page, errors } = await open('devtools');
    await page.type('textarea', '{"b":1,"a":2}');
    await page.waitForFunction(() => document.querySelector('pre.mk-output')?.textContent?.includes('"b": 1'));
    const chips = await page.$$('.mk-chip');
    await chips[3].click();
    await page.type('textarea', 'abc');
    await page.waitForFunction(() => document.body.textContent?.includes('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'));
    expect(errors).toEqual([]);
  });

  const tab = (page: any, n: number) => page.click(`.mk-segments button:nth-child(${n})`);
  const texts = (page: any, selector: string) => page.$$eval(selector, (nodes: Element[]) => nodes.map((n) => n.textContent));

  test('Pick rolls dice, draws unique numbers, drains a list and splits teams', async () => {
    const { page, errors } = await open('pick');
    await tab(page, 2);
    await page.click('.mk-button.big');
    const dice = (await texts(page, '.die')).map(Number);
    expect(dice).toHaveLength(2);
    dice.forEach((n: number) => expect(n >= 1 && n <= 6).toBe(true));

    await tab(page, 3);
    // English starts at one number from 1–100; ask for six from 1–45.
    expect(await page.$eval('[data-key=max]', (el: HTMLInputElement) => el.value)).toBe('100');
    for (const [key, value] of [['max', '45'], ['count', '6']]) {
      await page.click(`[data-key=${key}]`, { clickCount: 3 });
      await page.type(`[data-key=${key}]`, value);
    }
    await page.click('.mk-button.big');
    const numbers = (await texts(page, '.numbers li')).map(Number);
    expect(numbers).toHaveLength(6);
    expect(new Set(numbers).size).toBe(6);

    await tab(page, 4);
    await page.type('textarea', 'Pizza\nSushi\nTacos');
    await page.click('.toggle-card input[type=checkbox]');
    for (let i = 0; i < 3; i += 1) await page.click('.mk-actions.two .mk-button:first-child');
    expect(await page.$eval('.result-card .mk-note', (el: Element) => el.textContent)).toBe('0 left');
    await page.click('.mk-actions.two .mk-button:first-child');
    expect(await page.$eval('.mk-error', (el: Element) => el.textContent)).toContain('Everything has been picked');
    // The list and what was picked survive a reload.
    await reload(page);
    expect(await page.$eval('textarea', (el: HTMLTextAreaElement) => el.value)).toBe('Pizza\nSushi\nTacos');
    expect(await page.$eval('.result-card .mk-note', (el: Element) => el.textContent)).toBe('0 left');

    await tab(page, 5);
    await page.type('textarea', 'A\nB\nC\nD\nE');
    await page.click('.mk-button.big');
    const sizes = await page.$$eval('.team ul', (lists: Element[]) => lists.map((l) => l.children.length));
    expect(sizes).toEqual([3, 2]);
    expect(errors).toEqual([]);
  });

  test('Tally counts with saved counters, keeps a two-team score and shows them in its widget', async () => {
    const { page, errors, url } = await open('tally');
    for (let i = 0; i < 3; i += 1) await page.click('.counter .plus');
    await page.click('.counter .minus');
    expect(await page.$eval('.counter-value', (el: Element) => el.textContent)).toBe('2');
    await reload(page);
    expect(await page.$eval('.counter-value', (el: Element) => el.textContent)).toBe('2');

    await page.click('.mk-actions .mk-button.block');
    await page.$eval('dialog .pair input', (el: HTMLInputElement) => (el.value = '5'));
    await page.click('dialog .mk-sheet-header button.confirm');
    await page.waitForFunction(() => document.querySelectorAll('.counter').length === 2);
    await page.click('.counter:nth-child(2) .plus');
    expect(await texts(page, '.counter-value')).toEqual(['2', '5']);

    await tab(page, 2);
    await page.click('.side-a .side-tap');
    await page.click('.side-a .side-tap');
    await page.click('.side-b .side-tap');
    expect(await page.$eval('.status', (el: Element) => el.textContent)).toBe('Home leads by 1');
    await page.click('.board-actions .mk-button:first-child');
    expect(await page.$eval('.status', (el: Element) => el.textContent)).toBe('Home leads by 2');
    await reload(page);
    expect(await texts(page, '.side-score')).toEqual(['2', '0']);

    // The widget page reads the same store, without touching it.
    await page.goto(`${url}widget.html`, { waitUntil: 'networkidle0' });
    expect(await texts(page, '.tile .value')).toEqual(['2', '5']);
    expect(await page.$$('.more')).toHaveLength(0);
    expect(errors).toEqual([]);
  });

  test('Split divides evenly with tip and rounding, and by item', async () => {
    const { page, errors } = await open('split');
    expect(await page.$eval('select', (el: HTMLSelectElement) => el.value)).toBe('USD');
    await page.type('.bill-input', '100');
    // Dollar bills start with an 18% tip.
    expect(await page.$eval('.result-amount', (el: Element) => el.textContent)).toBe('$59.00');
    const chips = await page.$$('.mk-chip');
    await chips[1].click(); // 15%
    expect(await page.$eval('.result-amount', (el: Element) => el.textContent)).toBe('$57.50');
    await page.click('.stepper .mk-button:last-child');
    expect(await page.$eval('.result-line', (el: Element) => el.textContent)).toBe('$38.34 × 1 · $38.33 × 2');
    const rounding = await page.$$('.mk-field:nth-of-type(4) .mk-chip');
    await rounding[2].click(); // round up to $5
    expect(await page.$eval('.result-amount', (el: Element) => el.textContent)).toBe('$40.00');
    expect(await page.$eval('.surplus', (el: Element) => el.textContent)).toBe('$5.00 left over for whoever paid');

    await tab(page, 2);
    await page.click('.mk-actions .mk-button.block');
    const inputs = await page.$$('dialog input');
    await inputs[0].type('Pizza');
    await inputs[1].type('30');
    await page.click('dialog .mk-sheet-header button.confirm');
    await page.waitForSelector('.person-total');
    // $30 with the 18% dollar tip, split two ways.
    expect(await texts(page, '.person-total .amount')).toEqual(['$17.70', '$17.70']);
    await reload(page);
    await page.waitForSelector('.person-total');
    expect(await texts(page, '.item-row .mk-row-title')).toEqual(['Pizza']);
    expect(errors).toEqual([]);
  });

  test('on the web, apps sharing an origin keep separate databases, and old shared data moves over once', async () => {
    // Web copies all live on sobabear.com; the preview gives each app its own port, so simulate two apps here.
    const { page } = await open('countdowns');
    // A string, so Babel leaves the dynamic import alone.
    const result = await page.evaluate(`(async () => {
      const { openStore, databaseName } = await import('./kit/store.js');
      const own = await databaseName({ inHost: false });
      // The pre-2026-12 shared database: another app's schema 2 and this app's data.
      await new Promise((resolve, reject) => {
        const req = indexedDB.open('miniapp', 1);
        req.onupgradeneeded = () => req.result.createObjectStore('kv');
        req.onsuccess = () => {
          const tx = req.result.transaction('kv', 'readwrite');
          tx.objectStore('kv').put(2, '__schema');
          tx.objectStore('kv').put([{ name: 'kept' }], 'counters');
          tx.oncomplete = () => { req.result.close(); resolve(); };
          tx.onerror = () => reject(tx.error);
        };
        req.onerror = () => reject(req.error);
      });
      const a = await openStore({ appId: 'com.test.a', schema: 2 });
      const migrated = [];
      const b = await openStore({
        appId: 'com.test.b',
        schema: 2,
        keys: ['counters'],
        migrations: { 2: async (s) => { migrated.push('2'); await s.set('counters', ((await s.get('counters')) || []).map((c) => ({ step: 1, ...c }))); } },
      });
      return { own, a: [await a.get('__schema'), await a.get('counters') ?? null], b: [await b.get('__schema'), await b.get('counters')], migrated };
    })()`);
    expect(result.own).toBe('miniapp:com.sobabear.countdowns');
    // A fresh app does not inherit another app's data or schema.
    expect(result.a).toEqual([2, null]);
    // The listed keys are copied and every migration runs, whatever the shared __schema said.
    expect(result.b).toEqual([2, [{ step: 1, name: 'kept' }]]);
    expect(result.migrated).toEqual(['2']);
  });

  test('the runtime CSP blocks undeclared network access', async () => {
    const { page } = await open('countdowns');
    const result = await page.evaluate(() =>
      fetch('https://example.com/')
        .then(() => 'allowed')
        .catch(() => 'blocked'),
    );
    expect(result).toBe('blocked');
  });

  test('the built package runs from its web copy exactly as published', async () => {
    const fs = require('fs');
    const platform = require('../tools/lib/platform');
    const ledger = platform.loadLedger();
    const release = ledger.apps['com.sobabear.units'].releases.slice(-1)[0];
    const root = path.join(platform.ROOT, 'public/mini-apps/v1/apps/com.sobabear.units', release.version, 'web');
    expect(fs.existsSync(root)).toBe(true);
    const server = createServer('units', { root });
    await new Promise((resolve) => server.listen(0, resolve));
    servers.push(server);
    const page = await browser.newPage();
    const errors: string[] = [];
    page.on('pageerror', (error: Error) => errors.push(error.message));
    await page.goto(`http://localhost:${server.address().port}/`, { waitUntil: 'networkidle0' });
    expect(await page.$('.result')).not.toBeNull();
    expect(errors).toEqual([]);
  });
});
