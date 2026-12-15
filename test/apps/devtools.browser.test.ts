import type { Server } from 'node:http';
import type { Browser } from 'puppeteer';

const { createServer } = require('../../tools/preview');
const run = process.env.MINIAPPS_BROWSER ? describe : describe.skip;

run('Dev Tools in a browser', () => {
  jest.setTimeout(30_000);
  let browser: Browser;
  let server: Server;
  let url: string;

  beforeAll(async () => {
    browser = await require('puppeteer').launch({ headless: true });
    server = createServer('devtools');
    await new Promise<void>((resolve) => server.listen(0, resolve));
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('Dev Tools preview has no TCP port');
    url = 'http://localhost:' + address.port + '/';
  });

  afterAll(async () => {
    await browser?.close();
    if (server) await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  test.each([
    { locale: 'en-US', width: 320, scheme: 'light', hash: 'Hash' },
    { locale: 'en-US', width: 390, scheme: 'dark', hash: 'Hash' },
    { locale: 'ko-KR', width: 320, scheme: 'dark', hash: '해시' },
    { locale: 'ko-KR', width: 390, scheme: 'light', hash: '해시' },
  ])('keeps tool drafts in the document at $width px ($locale, $scheme)', async ({ locale, width, scheme, hash }) => {
    const context = await browser.createBrowserContext();
    try {
      const page = await context.newPage();
      const errors: string[] = [];
      await page.evaluateOnNewDocument((language) => {
        Object.defineProperty(navigator, 'language', { value: language });
        Object.defineProperty(navigator, 'languages', { value: [language] });
      }, locale);
      await page.setViewport({ width, height: 844, isMobile: true, hasTouch: true });
      await page.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: scheme }]);
      page.on('pageerror', (error) => errors.push(error.message));
      page.on('console', (message) => {
        if (message.type() === 'error') errors.push(message.text());
      });
      await page.goto(url, { waitUntil: 'load' });

      const input = '.tool textarea';
      const sortKeys = '.tool input[type=checkbox]';
      const jsonChip = 'nav button:first-child';
      const hashChip = 'nav button:nth-child(4)';
      const selected = 'nav button[aria-pressed=true]';
      const draft = '{"b":1,"a":2}';
      const expectedJson = JSON.stringify({ a: 2, b: 1 }, null, 2);
      const sha256 = 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad';

      const inputValue = () => page.$eval(input, (node: HTMLTextAreaElement) => node.value);
      const sortEnabled = () => page.$eval(sortKeys, (node: HTMLInputElement) => node.checked);
      const output = () => page.$eval('.tool pre', (node: HTMLElement) => node.textContent);
      const selectedIsVisible = () => page.$eval(selected, (button) => {
        const bounds = button.getBoundingClientRect();
        const rail = button.parentElement!.getBoundingClientRect();
        return bounds.left >= rail.left && bounds.right <= rail.right;
      });
      const expectJsonDraft = async () => {
        expect(await inputValue()).toBe(draft);
        expect(await sortEnabled()).toBe(true);
        expect(await output()).toBe(expectedJson);
      };

      await page.type(input, draft);
      await page.click(sortKeys);
      await page.click(jsonChip);
      await expectJsonDraft();

      await page.focus(hashChip);
      await page.keyboard.press('Enter');
      expect(await page.$eval(selected, (node) => node.textContent)).toBe(hash);
      expect(await selectedIsVisible()).toBe(true);
      expect(await page.$eval(hashChip, (node) => node === document.activeElement)).toBe(true);
      await page.type(input, 'abc');
      await page.waitForFunction((digest) => document.querySelector('.tool')?.textContent?.includes(digest), {}, sha256);

      await page.click(jsonChip);
      await expectJsonDraft();
      await page.click(hashChip);
      expect(await inputValue()).toBe('abc');
      expect(await page.$eval('.tool', (node) => node.textContent)).toContain(sha256);
      expect(await page.$$eval('.tool', (nodes) => nodes.length)).toBe(1);
      expect(await page.$$eval('textarea', (nodes) => nodes.length)).toBe(1);
      expect(await page.evaluate(() => Object.entries(localStorage))).toEqual([['devtools.tool', '"hash"']]);

      await page.reload({ waitUntil: 'load' });
      expect(await page.$eval(selected, (node) => node.textContent)).toBe(hash);
      expect(await selectedIsVisible()).toBe(true);
      expect(await inputValue()).toBe('');
      await page.click(jsonChip);
      expect(await inputValue()).toBe('');
      expect(await sortEnabled()).toBe(false);
      expect(await output()).toBe('');
      expect(errors).toEqual([]);
    } finally {
      await context.close();
    }
  });
});
