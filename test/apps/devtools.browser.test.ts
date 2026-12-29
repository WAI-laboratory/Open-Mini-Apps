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
      const hashChip = 'nav button:nth-child(6)';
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

  test('Hex and Escapes tabs convert, report errors and keep drafts', async () => {
    const context = await browser.createBrowserContext();
    try {
      const page = await context.newPage();
      const errors: string[] = [];
      await page.evaluateOnNewDocument(() => {
        Object.defineProperty(navigator, 'language', { value: 'en-US' });
        Object.defineProperty(navigator, 'languages', { value: ['en-US'] });
      });
      await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
      await page.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: 'light' }]);
      page.on('pageerror', (error) => errors.push(error.message));
      page.on('console', (message) => {
        if (message.type() === 'error') errors.push(message.text());
      });
      await page.goto(url, { waitUntil: 'load' });

      const input = '.tool textarea';
      const output = '.tool pre';
      const error = '.tool .mk-error';
      const setInput = (value: string) =>
        page.$eval(
          input,
          (node: HTMLTextAreaElement, next: string) => {
            node.value = next;
            node.dispatchEvent(new Event('input', { bubbles: true }));
          },
          value,
        );
      const text = (selector: string) => page.$eval(selector, (node: HTMLElement) => node.textContent || '');
      const hexChip = 'nav button:nth-child(3)';
      const escapesChip = 'nav button:nth-child(4)';
      const clickSegment = async (bar: number, button: number) => {
        const bars = await page.$$('.tool .mk-segments');
        const buttons = await bars[bar].$$('button');
        await buttons[button].click();
      };

      await page.click(hexChip);
      expect(await page.$eval('.tool .encoding-empty', (node: HTMLElement) => node.hidden)).toBe(false);
      expect(await page.$eval('.tool .mk-section', (node: HTMLElement) => node.hidden)).toBe(true);
      await page.type(input, '한글 😀');
      expect(await text(output)).toBe('ed959ceab88020f09f9880');
      expect(await text('.tool .encoding-counts')).toContain('UTF-8 bytes: 11');
      expect(await text('.tool .encoding-counts')).toContain('UTF-16LE bytes: 10');

      await clickSegment(0, 1);
      expect(await page.evaluate(() => document.activeElement?.textContent)).toBe('Hex → Text');
      await setInput('ed959c ea b880 20 f0 9f 98 80');
      expect(await text(output)).toBe('한글 😀');
      await setInput('abc');
      expect(await text(error)).toBe('Hex needs an even number of digits.');
      expect(await text(output)).toBe('');
      await setInput('fffe');
      expect(await text(error)).toBe('These bytes are not valid UTF-8 text.');

      await page.click(escapesChip);
      await page.type(input, '<b>&"');
      expect(await text(output)).toBe('&lt;b&gt;&amp;&quot;');
      await clickSegment(1, 1);
      expect(await text(error)).toBe('Not a valid HTML entity.');
      await setInput('&lt;b&gt;&amp;');
      expect(await text(output)).toBe('<b>&');
      await clickSegment(0, 1);
      await setInput('\\u0041\\uD83D\\uDE00');
      expect(await text(output)).toBe('A😀');
      await clickSegment(1, 0);
      await setInput('A😀');
      expect(await text(output)).toBe('\\u0041\\ud83d\\ude00');
      await clickSegment(1, 1);
      await setInput('\\u12');
      expect(await text(error)).toBe('Not a valid Unicode escape.');

      await page.click('nav button:nth-child(6)');
      await page.click(hexChip);
      expect(await page.$eval(input, (node: HTMLTextAreaElement) => node.value)).toBe('fffe');
      expect(errors).toEqual([]);
    } finally {
      await context.close();
    }
  });
});
