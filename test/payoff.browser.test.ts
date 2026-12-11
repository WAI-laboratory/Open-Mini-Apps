export {};
/**
 * Payoff browser flows: real UI, real IndexedDB, the runtime CSP and a phone
 * viewport. Opt in with `MINIAPPS_BROWSER=1 npx jest test/payoff.browser.test.ts`.
 */
const run = process.env.MINIAPPS_BROWSER ? describe : describe.skip;

run('Payoff in a browser', () => {
  jest.setTimeout(90000);
  const { createServer } = require('../tools/preview');
  let browser: any;
  const servers: any[] = [];

  async function open() {
    const server = createServer('payoff');
    await new Promise((resolve) => server.listen(0, resolve));
    servers.push(server);
    const page = await browser.newPage();
    const errors: string[] = [];
    const dialogs: string[] = [];
    page.on('pageerror', (error: Error) => errors.push(error.message));
    page.on('console', (message: any) => message.type() === 'error' && errors.push(message.text()));
    page.on('dialog', async (dialog: any) => {
      dialogs.push(dialog.message());
      await dialog.accept();
    });
    await page.evaluateOnNewDocument(() => Object.defineProperty(navigator, 'language', { get: () => 'en-US' }));
    await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
    const url = `http://localhost:${server.address().port}/`;
    await page.goto(url, { waitUntil: 'networkidle0' });
    return { page, errors, dialogs, url };
  }

  /** Waits for every queued IndexedDB write to commit, then reloads. */
  async function reload(page: any) {
    await page.evaluate(async () => {
      const names = ((await indexedDB.databases()) || []).map((db) => db.name || '').filter((name) => name.startsWith('miniapp'));
      for (const name of names) {
        const db: IDBDatabase = await new Promise((resolve, reject) => {
          const request = indexedDB.open(name);
          request.onsuccess = () => resolve(request.result);
          request.onerror = () => reject(request.error);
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

  async function setValue(page: any, selector: string, value: string) {
    await page.$eval(
      selector,
      (element: any, next: string) => {
        element.value = next;
        element.dispatchEvent(new Event('input', { bubbles: true }));
        element.dispatchEvent(new Event('change', { bubbles: true }));
      },
      value,
    );
  }

  async function clickText(page: any, selector: string, text: string) {
    const handles = await page.$$(selector);
    for (const handle of handles) {
      const label = await page.evaluate((node: Element) => node.textContent?.trim(), handle);
      if (label === text) {
        await handle.click();
        return;
      }
    }
    throw new Error(`No ${selector} with text “${text}”`);
  }

  async function text(page: any, selector: string) {
    return page.$eval(selector, (element: Element) => element.textContent || '');
  }

  async function addPlan(page: any, name: string, remaining: string, count: string, date: string) {
    if (await page.$('.track-empty')) await page.click('.track-empty .mk-button');
    else await page.click('.mk-actions .mk-button');
    await page.waitForSelector('dialog');
    await setValue(page, 'dialog input[aria-label="Purchase name"]', name);
    await setValue(page, 'dialog input[aria-label="Remaining amount"]', remaining);
    await setValue(page, 'dialog input[aria-label="Number of unpaid installments"]', count);
    await setValue(page, 'dialog input[aria-label="Next payment date"]', date);
    await page.click('dialog .mk-sheet-header button.confirm');
    await page.waitForFunction(() => !document.querySelector('dialog'));
  }

  async function addDebt(page: any, name: string, balance: string, apr: string, minimum: string) {
    if (await page.$('.debt-list')) await page.click('.mk-actions .mk-button');
    else await page.click('.empty-actions .mk-button');
    await page.waitForSelector('dialog');
    await setValue(page, 'dialog input[aria-label="Debt name"]', name);
    await setValue(page, 'dialog input[aria-label="Outstanding balance"]', balance);
    await setValue(page, 'dialog input[aria-label="Annual interest rate"]', apr);
    await setValue(page, 'dialog input[aria-label="Monthly minimum payment"]', minimum);
    await page.click('dialog .mk-sheet-header button.confirm');
    await page.waitForFunction(() => !document.querySelector('dialog'));
  }

  beforeAll(async () => {
    browser = await require('puppeteer').launch({ headless: true });
  });
  afterAll(async () => {
    await browser.close();
    servers.forEach((server) => server.close());
  });

  test('compares a plan, saves it, previews it against commitments, records and undoes a payment, and persists', async () => {
    const { page, errors, url } = await open();
    expect(await page.$eval('.mk-segments button[aria-selected="true"]', (element: Element) => element.textContent)).toBe('Compare');

    await setValue(page, '.money-input-big', '1200');
    await page.waitForFunction(() => document.querySelector('.compare-results')?.textContent?.includes('$1,200.00'));
    await clickText(page, '.scenario-editor .mk-chip', 'Pay in 4');
    await page.waitForFunction(() => document.querySelector('.compare-results')?.textContent?.includes('$300.00'));

    await page.click('.scenario-editor details summary');
    await page.waitForSelector('input[aria-label="Upfront fee"]');
    await setValue(page, 'input[aria-label="Upfront fee"]', '40');
    await page.waitForFunction(() => document.querySelector('.compare-results')?.textContent?.includes('$1,240.00'));
    const resultText = await text(page, '.compare-results');
    expect(resultText).toContain('Estimated effective annual rate');
    expect(resultText).toContain('Total fees');
    expect(resultText).toContain('$40.00');

    await page.click('.result-actions .mk-button');
    await page.waitForFunction(() => document.querySelector('.mk-toast')?.textContent?.includes('Track'));

    await page.click('.mk-segments button:nth-child(2)');
    await page.waitForSelector('.plan-row');
    const trackText = await text(page, '#app');
    expect(trackText).toContain('Pay in 4');
    expect(trackText).toContain('$900.00');

    await page.click('.mk-segments button:nth-child(1)');
    await page.waitForSelector('.before-buy-card');
    const beforeBuy = await text(page, '.before-buy');
    expect(beforeBuy).toContain('Before you buy');
    expect(beforeBuy).toContain('Increase in the next 30 days');
    expect(beforeBuy).toContain('$600.00');
    expect(beforeBuy).toContain('3 dates overlap');

    await page.click('.mk-segments button:nth-child(2)');
    await page.click('.plan-row');
    await page.waitForSelector('.payment-row');
    await clickText(page, '.payment-row .mini-button', 'Record payment');
    await page.waitForSelector('dialog');
    await page.click('dialog .mk-sheet-header button.confirm');
    await page.waitForFunction(() => document.querySelector('.payment-row.paid')?.textContent?.includes('Paid $300.00'));

    await page.click('.payment-row.paid .mini-button.secondary');
    await page.waitForFunction(() => !document.querySelector('.payment-row.paid'));

    await reload(page);
    await page.waitForSelector('.plan-row');
    expect(await text(page, '#app')).toContain('Pay in 4');

    const widget = await browser.newPage();
    await widget.setViewport({ width: 390, height: 120, isMobile: true, hasTouch: true });
    await widget.evaluateOnNewDocument(() => Object.defineProperty(navigator, 'language', { get: () => 'en-US' }));
    await widget.goto(`${url}widget.html`, { waitUntil: 'networkidle0' });
    const widgetText = await text(widget, '#widget');
    expect(widgetText).toContain('Amounts hidden');
    expect(widgetText).not.toContain('Pay in 4');
    await widget.close();

    await page.click('.icon-button');
    await page.waitForSelector('dialog');
    const selects = await page.$$('dialog select');
    await selects[0].select('ko');
    await page.waitForFunction(() => document.documentElement.lang === 'ko');
    expect(await text(page, '#app')).toContain('비교');

    await page.click('.icon-button');
    await page.waitForSelector('dialog');
    const themeSelects = await page.$$('dialog select');
    await themeSelects[1].select('dark');
    await page.waitForFunction(() => document.documentElement.dataset.theme === 'dark');

    await page.click('dialog .mk-button.danger');
    await page.waitForFunction(() => !document.querySelector('dialog'));
    await page.click('.mk-segments button:nth-child(2)');
    await page.waitForSelector('.track-empty');
    expect(await text(page, '#app')).toContain('결제 계획');
    expect(errors).toEqual([]);
  });

  test('adds debts, compares strategies, changes the extra payment, and works offline at 320px', async () => {
    const { page, errors } = await open();
    await page.click('.mk-segments button:nth-child(3)');
    await page.waitForSelector('.payoff-empty');
    await addDebt(page, 'Card A', '5000', '19.99', '150');
    await page.waitForSelector('.debt-row');
    await addDebt(page, 'Card B', '2000', '5', '60');
    await page.waitForFunction(() => document.querySelectorAll('.debt-row').length === 2);
    await page.waitForSelector('.balance-chart');

    await setValue(page, 'input[aria-label="Exact amount"]', '100');
    await page.waitForFunction(() => document.querySelector('.debt-results')?.textContent?.includes('Estimated debt-free date'));
    const before = await text(page, '.debt-free-months');
    await setValue(page, 'input[aria-label="Exact amount"]', '500');
    await page.waitForFunction((previous: string) => document.querySelector('.debt-free-months')?.textContent !== previous, {}, before);
    const after = await text(page, '.debt-free-months');
    expect(after).not.toBe(before);
    expect(await page.$$eval('.balance-chart path', (paths: Element[]) => paths.map((path) => path.getAttribute('class')))).toEqual(expect.arrayContaining(['chart-line']));

    await page.click('.simulation-card .mk-segments button:nth-child(3)');
    await page.waitForFunction(() => document.querySelector('.strategy-row.selected')?.textContent?.includes('Avalanche'));
    expect(await text(page, '.debt-results')).toContain('Interest saved vs. minimum-only');

    await page.setViewport({ width: 320, height: 700, isMobile: true, hasTouch: true });
    await page.waitForFunction(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);
    await page.click('.mk-segments button:nth-child(1)');
    await page.waitForFunction(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);
    await page.click('.mk-segments button:nth-child(2)');
    await page.waitForFunction(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);
    await page.click('.mk-segments button:nth-child(3)');

    await page.setOfflineMode(true);
    await setValue(page, 'input[aria-label="Exact amount"]', '700');
    await page.waitForFunction(() => document.querySelector('.debt-results')?.textContent?.includes('Estimated debt-free date'));
    await page.setOfflineMode(false);
    expect(errors).toEqual([]);
  });

  test('flags same-day payment collisions and keeps paid records out of the month total', async () => {
    const { page, errors } = await open();
    const today = await page.evaluate(() => {
      const date = new Date();
      return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
    });
    await page.click('.mk-segments button:nth-child(2)');
    await page.waitForSelector('.track-empty');
    await addPlan(page, 'Plan A', '100', '1', today);
    await page.waitForSelector('.plan-row');
    await addPlan(page, 'Plan B', '200', '1', today);
    await page.waitForFunction(() => document.querySelectorAll('.plan-row').length === 2);

    expect(await text(page, '.currency-summary .summary-amount')).toBe('$300.00');
    const cell = `[data-date="${today}"]`;
    await page.waitForSelector(cell);
    expect(await text(page, `${cell} .collision-badge`)).toBe('2');
    await page.click(cell);
    await page.waitForSelector('dialog');
    const day = await text(page, 'dialog');
    expect(day).toContain('Plan A');
    expect(day).toContain('Plan B');
    await page.click('dialog .mk-sheet-header button');
    await page.waitForFunction(() => !document.querySelector('dialog'));

    await page.click('.plan-row');
    await page.waitForSelector('.payment-row');
    await clickText(page, '.payment-row .mini-button', 'Record payment');
    await page.waitForSelector('dialog');
    await page.click('dialog .mk-sheet-header button.confirm');
    await page.waitForFunction(() => document.querySelector('.payment-row.paid'));
    await page.click('.back-button');
    await page.waitForFunction(() => document.querySelector('.currency-summary .summary-amount')?.textContent === '$200.00');

    await reload(page);
    await page.waitForSelector('.plan-row');
    expect(await text(page, '.currency-summary .summary-amount')).toBe('$200.00');
    expect(errors).toEqual([]);
  });

  test('enters a manual schedule, reports an unpaid balance, and completes it with a second payment', async () => {
    const { page, errors } = await open();
    const dates = await page.evaluate(() => {
      const make = (days: number) => {
        const date = new Date();
        date.setDate(date.getDate() + days);
        return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
      };
      return { first: make(10), second: make(40) };
    });
    await setValue(page, '.money-input-big', '1000');
    const details = await page.$$('.scenario-editor details');
    await details[1].click();
    await page.click('.scenario-editor details:nth-of-type(2) input[type=checkbox]');
    await page.waitForSelector('.scenario-editor details:nth-of-type(2) .mk-button.secondary.block');

    await page.click('.scenario-editor details:nth-of-type(2) .mk-button.secondary.block');
    await page.waitForSelector('dialog');
    await setValue(page, 'dialog input[aria-label="Due date"]', dates.first);
    await setValue(page, 'dialog input[aria-label="Payment amount"]', '400');
    await page.click('dialog .mk-sheet-header button.confirm');
    await page.waitForFunction(() => document.querySelector('.compare-results')?.textContent?.includes('still unpaid'));
    expect(await page.$eval('.result-actions .mk-button', (button: HTMLButtonElement) => button.disabled)).toBe(true);
    expect(await text(page, '.compare-results')).toContain('Last scheduled payment');
    expect(await text(page, '.compare-results')).toContain('N/A');

    await page.click('.scenario-editor details:nth-of-type(2) .mk-button.secondary.block');
    await page.waitForSelector('dialog');
    await setValue(page, 'dialog input[aria-label="Due date"]', dates.second);
    await setValue(page, 'dialog input[aria-label="Payment amount"]', '600');
    await page.click('dialog .mk-sheet-header button.confirm');
    await page.waitForFunction(() => document.querySelector('.compare-results')?.textContent?.includes('Final payment'));
    expect(await page.$eval('.result-actions .mk-button', (button: HTMLButtonElement) => button.disabled)).toBe(false);
    expect(errors).toEqual([]);
  });
});
