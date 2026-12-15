import type { Server } from 'node:http';
import type { Browser, Page } from 'puppeteer';

const { createServer } = require('../../tools/preview');
const run = process.env.MINIAPPS_BROWSER ? describe : describe.skip;

const preview = '.contrast-preview';
const ratio = '.ratio-card strong';
const backdrop = '.backdrop-note';

async function enterHex(page: Page, selector: string, value: string) {
  await page.$eval(selector, (input: HTMLInputElement, hex) => {
    input.value = hex;
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }, value);
}

run('Color & Contrast in a browser', () => {
  jest.setTimeout(30_000);
  let browser: Browser;
  let server: Server;
  let url: string;

  beforeAll(async () => {
    browser = await require('puppeteer').launch({ headless: true });
    server = createServer('color');
    await new Promise<void>((resolve) => server.listen(0, resolve));
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('Color preview has no TCP port');
    url = 'http://localhost:' + address.port + '/';
  });

  afterAll(async () => {
    await browser?.close();
    if (server) await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  test.each([
    { locale: 'en-US', width: 320, scheme: 'light' },
    { locale: 'en-US', width: 390, scheme: 'dark' },
    { locale: 'ko-KR', width: 320, scheme: 'dark' },
    { locale: 'ko-KR', width: 390, scheme: 'light' },
  ])('paints the contrast samples at $width px ($locale, $scheme)', async ({ locale, width, scheme }) => {
    const context = await browser.createBrowserContext();
    try {
      const page = await context.newPage();
      const errors: string[] = [];
      await page.evaluateOnNewDocument((language) => {
        Object.defineProperty(navigator, 'language', { value: language });
        Object.defineProperty(navigator, 'languages', { value: [language] });
        Object.defineProperty(navigator, 'clipboard', {
          value: {
            async writeText(value: string) {
              document.documentElement.dataset.copiedText = value;
            },
          },
        });
      }, locale);
      await page.setViewport({ width, height: 844, isMobile: true, hasTouch: true });
      await page.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: scheme }]);
      page.on('pageerror', (error) => errors.push(error.message));
      page.on('console', (message) => {
        if (message.type() === 'error') errors.push(message.text());
      });
      await page.goto(url, { waitUntil: 'load' });
      await page.click('.mk-segments button:nth-child(2)');

      const english = locale === 'en-US';
      const foregroundHex = english ? '[aria-label="Text HEX"]' : '[aria-label="글자 HEX"]';
      const backgroundHex = english ? '[aria-label="Background HEX"]' : '[aria-label="배경 HEX"]';
      const whiteBackdrop = english ? 'Transparent backgrounds are shown over white.' : '투명한 배경은 흰색 위에 올려 표시해요.';
      const previewBackground = () => page.$eval(preview, (node) => getComputedStyle(node).backgroundColor);
      const shownRatio = () => page.$eval(ratio, (node) => node.textContent);

      await enterHex(page, foregroundHex, '#ffffff');
      await enterHex(page, backgroundHex, '#000000');
      const samples = await page.$$eval(preview + ' p', (nodes) => nodes.map((node) => ({
        text: node.textContent,
        color: getComputedStyle(node).color,
        fontSize: parseFloat(getComputedStyle(node).fontSize),
        fits: node.scrollWidth <= node.clientWidth,
      })));
      expect(samples.map(({ text }) => text)).toEqual(english
        ? ['Sample heading', 'The quick brown fox jumps over the lazy dog.']
        : ['제목 예시', '다람쥐 헌 쳇바퀴에 타고파.']);
      expect(samples.every(({ color, fits }) => color === 'rgb(255, 255, 255)' && fits)).toBe(true);
      expect(samples[0].fontSize).toBeGreaterThanOrEqual(24);
      expect(samples[1].fontSize).toBeLessThan(samples[0].fontSize);
      expect(await previewBackground()).toBe('rgb(0, 0, 0)');
      expect(await shownRatio()).toBe('21.00:1');

      await enterHex(page, backgroundHex, '#00000080');
      expect(await previewBackground()).toBe('rgb(127, 127, 127)');
      expect(await shownRatio()).toBe('4.00:1');
      expect(await page.$eval(backdrop, (node: HTMLElement) => ({ text: node.textContent, hidden: node.hidden })))
        .toEqual({ text: whiteBackdrop, hidden: false });
      expect(await page.$$eval('.check-list .status', (nodes) => nodes.slice(0, 2).map((node) => node.classList.contains('pass'))))
        .toEqual([false, true]);

      await page.click('.tool .mk-actions button');
      await page.waitForFunction(() => document.documentElement.dataset.copiedText);
      const summary = await page.$eval('html', (node) => node.dataset.copiedText);
      expect(summary).toContain('#ffffff');
      expect(summary).toContain('#00000080');
      expect(summary).toContain('4.00:1');
      expect(summary).toContain(whiteBackdrop);

      await page.reload({ waitUntil: 'load' });
      expect(await page.$eval(backgroundHex, (node: HTMLInputElement) => node.value)).toBe('#00000080');
      expect(await previewBackground()).toBe('rgb(127, 127, 127)');
      expect(await shownRatio()).toBe('4.00:1');
      await enterHex(page, backgroundHex, '');
      expect(await page.$eval('.contrast-controls [role=alert]', (node) => node.textContent)).toBe('');
      expect(await page.$eval('.contrast-controls .color-control:last-child [role=alert]', (node) => node.textContent)).toMatch(english ? /valid HEX/ : /올바른 HEX/);
      expect(await shownRatio()).toBe('4.00:1');

      await enterHex(page, backgroundHex, '#000000');
      expect(await page.$eval(backdrop, (node: HTMLElement) => node.hidden)).toBe(true);
      expect(await shownRatio()).toBe('21.00:1');
      expect(await page.$eval('.contrast-controls .color-control:last-child [role=alert]', (node) => node.textContent)).toBe('');
      expect(errors).toEqual([]);
    } finally {
      await context.close();
    }
  });
});
