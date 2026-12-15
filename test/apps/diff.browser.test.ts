import type { Server } from 'node:http';
import type { Browser, BrowserContext, Page } from 'puppeteer';

const { createServer } = require('../../tools/preview');
const { launch } = require('puppeteer');

const run = process.env.MINIAPPS_BROWSER ? describe : describe.skip;
const original = 'textarea[aria-label="Original"]';
const changed = 'textarea[aria-label="Changed"]';
const summary = '#app p[aria-live="polite"]';
const diffView = '.diff-view';
const compare = '::-p-aria([name="Compare"][role="button"])';
const copy = '::-p-aria([name="Copy unified diff"][role="button"])';

function copyDisabled(page: Page) {
  return page.$eval(copy, (button: HTMLButtonElement) => button.disabled);
}

async function copyDiff(page: Page) {
  await page.click(copy);
  return page.evaluate(() => (window as Window & { copiedDiffs: string[] }).copiedDiffs.at(-1));
}

run('Diff & Compare in a browser', () => {
  jest.setTimeout(30_000);

  let browser: Browser;
  let server: Server;
  let url: string;
  let context: BrowserContext;
  let page: Page;
  let errors: string[];

  beforeAll(async () => {
    browser = await launch({ headless: true });
    server = createServer('diff');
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
    await page.evaluateOnNewDocument(() => {
      Object.defineProperty(navigator, 'language', { value: 'en-US' });
      const copiedDiffs: string[] = [];
      Object.assign(window, { copiedDiffs });
      Object.defineProperty(navigator, 'clipboard', {
        value: { writeText: async (text: string) => { copiedDiffs.push(text); } },
      });
    });
    await page.goto(url);
    await page.waitForSelector(copy);
  });

  afterEach(async () => {
    await context?.close();
    expect(errors).toEqual([]);
  });

  test('copies the current comparison, invalidates it after editing, and recomputes on Swap', async () => {
    expect(await copyDisabled(page)).toBe(true);
    await page.type(original, 'one\ntwo');
    await page.type(changed, 'one\nthree');
    await page.click(compare);

    expect(await copyDisabled(page)).toBe(false);
    expect(await copyDiff(page)).toContain('\n-two\n+three');

    await page.focus(changed);
    await page.$eval(changed, (input: HTMLTextAreaElement) => input.select());
    await page.keyboard.type('one\nfour');
    expect(await page.$eval(changed, (input) => document.activeElement === input)).toBe(true);
    expect(await page.$eval(diffView, (view) => view.textContent)).toBe('');
    expect(await page.$eval(summary, (message) => message.textContent)).toBe('Text changed. Select Compare to update.');
    expect(await copyDisabled(page)).toBe(true);

    await page.click(compare);
    expect(await copyDiff(page)).toContain('\n-two\n+four');

    await page.click('::-p-aria([name="Swap"][role="button"])');
    expect(await copyDiff(page)).toContain('\n-four\n+two');
  });

  test('disables copying when texts match, exceed the size limit, or are cleared', async () => {
    await page.type(original, 'Alpha');
    await page.type(changed, 'alpha');
    await page.click(compare);
    expect(await copyDisabled(page)).toBe(false);

    await page.click('::-p-aria([name="Ignore case"][role="checkbox"])');
    expect(await page.$eval(summary, (message) => message.textContent)).toBe('No differences.');
    expect(await copyDisabled(page)).toBe(true);

    await page.$eval(changed, (input: HTMLTextAreaElement) => {
      input.value = 'a'.repeat(200_001);
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await page.click(compare);
    expect(await page.$eval(summary, (message) => message.textContent)).toContain('This comparison is too large.');
    expect(await page.$eval(diffView, (view) => view.textContent)).toBe('');
    expect(await copyDisabled(page)).toBe(true);

    await page.click('::-p-aria([name="Clear"][role="button"])');
    expect(await page.$eval(summary, (message) => message.textContent)).toBe('Paste an original and a changed text, then compare.');
    expect(await page.$eval(diffView, (view) => view.textContent)).toBe('');
    expect(await copyDisabled(page)).toBe(true);
  });

  test('allows copying additions and deletions from one-sided comparisons', async () => {
    await page.type(changed, 'added text');
    await page.click(compare);
    expect(await copyDiff(page)).toContain('\n+added text');

    await page.click('::-p-aria([name="Swap"][role="button"])');
    expect(await copyDiff(page)).toContain('\n-added text');
  });
});
