import type { Server } from 'node:http';
import type { Browser, Page } from 'puppeteer';

const { createServer } = require('../../tools/preview');
const run = process.env.MINIAPPS_BROWSER ? describe : describe.skip;

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function openPage(
  browser: Browser,
  url: string,
  options: { locale?: string; width?: number; scheme?: string; reducedMotion?: boolean } = {},
) {
  const context = await browser.createBrowserContext();
  const page = await context.newPage();
  const errors: string[] = [];
  const locale = options.locale || 'en-US';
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
  await page.setViewport({
    width: options.width || 390,
    height: 844,
    isMobile: true,
    hasTouch: true,
  });
  await page.emulateMediaFeatures([
    { name: 'prefers-color-scheme', value: options.scheme || 'light' },
    { name: 'prefers-reduced-motion', value: options.reducedMotion ? 'reduce' : 'no-preference' },
  ]);
  page.on('pageerror', (error: Error) => errors.push(error.message));
  page.on('console', (message: any) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  await page.goto(url, { waitUntil: 'networkidle0' });
  return { context, page, errors };
}

async function setText(page: Page, selector: string, value: string) {
  await page.$eval(
    selector,
    (input: HTMLInputElement, next) => {
      input.value = next;
      input.dispatchEvent(new Event('input', { bubbles: true }));
    },
    value,
  );
}

async function setRange(page: Page, selector: string, value: string) {
  await page.$eval(
    selector,
    (input: HTMLInputElement, next) => {
      input.value = next;
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(new Event('change', { bubbles: true }));
    },
    value,
  );
}

const outputs = (page: Page) =>
  page.$$eval('.output-code', (nodes: Element[]) => nodes.map((node) => node.textContent || ''));

const fields = (page: Page) =>
  page.$$eval('.curve-input', (nodes: HTMLInputElement[]) => nodes.map((node) => node.value));

async function clickPreset(page: Page, id: string) {
  await page.click(`.preset-chip[data-preset="${id}"]`);
}

run('Easing Editor in a browser', () => {
  jest.setTimeout(60_000);
  let browser: Browser;
  let server: Server;
  let url: string;

  beforeAll(async () => {
    browser = await require('puppeteer').launch({ headless: true });
    server = createServer('easing');
    await new Promise<void>((resolve) => server.listen(0, resolve));
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('Easing preview has no TCP port');
    url = 'http://localhost:' + address.port + '/';
  });

  afterAll(async () => {
    await browser?.close();
    if (server) await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  test('edits, validates, drags, persists and restores a bezier curve', async () => {
    const { context, page, errors } = await openPage(browser, url);
    try {
      await page.waitForSelector('.graph-svg');
      expect(await outputs(page)).toEqual([
        'cubic-bezier(0.4, 0, 0.2, 1)',
        'transition: transform 300ms cubic-bezier(0.4, 0, 0.2, 1);',
      ]);
      expect(await fields(page)).toEqual(['0.4', '0', '0.2', '1']);
      expect(await page.$eval('[data-preset="material"]', (node: Element) => node.getAttribute('aria-pressed'))).toBe('true');
      const dBefore = await page.$eval('.graph-curve', (node: Element) => node.getAttribute('d'));

      await clickPreset(page, 'backOut');
      await page.waitForFunction(() =>
        (document.querySelector('.output-code')?.textContent || '').includes('cubic-bezier(0.34, 1.56, 0.64, 1)'),
      );
      expect(await fields(page)).toEqual(['0.34', '1.56', '0.64', '1']);
      expect(await page.$eval('[data-preset="backOut"]', (node: Element) => node.getAttribute('aria-pressed'))).toBe('true');
      const dBackOut = await page.$eval('.graph-curve', (node: Element) => node.getAttribute('d'));
      expect(dBackOut).not.toBe(dBefore);

      await setText(page, '[data-coord="x1"]', '2');
      expect(await page.$eval('.curve-error', (node: Element) => node.textContent)).toContain('0');
      expect(await page.$eval('[data-coord="x1"]', (node: Element) => node.getAttribute('aria-invalid'))).toBe('true');
      expect((await outputs(page))[0]).toBe('cubic-bezier(0.34, 1.56, 0.64, 1)');

      await setText(page, '[data-coord="x1"]', '0.5');
      expect(await page.$eval('.curve-error', (node: Element) => node.textContent)).toBe('');
      expect((await outputs(page))[0]).toBe('cubic-bezier(0.5, 1.56, 0.64, 1)');

      await clickPreset(page, 'backOut');
      const handle = await page.$('.graph-handle[data-handle="1"] .handle-dot');
      const box = await handle?.boundingBox();
      if (!box) throw new Error('Missing first handle');
      const startX = box.x + box.width / 2;
      const startY = box.y + box.height / 2;
      await page.mouse.move(startX, startY);
      await page.mouse.down();
      await page.mouse.move(startX + 26, startY + 18, { steps: 6 });
      await page.mouse.up();
      const dragged = await fields(page);
      expect(dragged[0]).not.toBe('0.34');
      expect(Number(dragged[0])).toBeGreaterThan(0.34);
      expect(Number(dragged[0])).toBeLessThanOrEqual(1);
      expect(Number(dragged[1])).toBeLessThan(1.56);
      expect((await outputs(page))[0]).toBe(`cubic-bezier(${dragged.join(', ')})`);
      expect(await page.$eval('[data-preset="backOut"]', (node: Element) => node.getAttribute('aria-pressed'))).toBe('false');

      await setRange(page, '.duration-slider', '600');
      expect(await page.$eval('.duration-value', (node: Element) => node.textContent)).toBe('600 ms');
      expect((await outputs(page))[1]).toBe(`transition: transform 600ms cubic-bezier(${dragged.join(', ')});`);

      await wait(250);
      await page.reload({ waitUntil: 'networkidle0' });
      await page.waitForSelector('.graph-svg');
      expect(await fields(page)).toEqual(dragged);
      expect(await outputs(page)).toEqual([
        `cubic-bezier(${dragged.join(', ')})`,
        `transition: transform 600ms cubic-bezier(${dragged.join(', ')});`,
      ]);
      expect(errors).toEqual([]);
    } finally {
      await context.close();
    }
  });

  test('spring tab tunes bounce, copies output and restores its mode', async () => {
    const { context, page, errors } = await openPage(browser, url, { scheme: 'dark' });
    try {
      await page.click('.mk-segments button:nth-child(2)');
      await page.waitForSelector('.bounce-slider');
      const initialTiming = (await outputs(page))[0];
      expect(initialTiming.startsWith('linear(0, ')).toBe(true);
      expect(initialTiming.endsWith(', 1)')).toBe(true);
      expect(await page.$eval('.bounce-value', (node: Element) => node.textContent)).toBe('0.35');
      expect(await page.$eval('.graph-svg', (node: Element) => node.classList.contains('interactive'))).toBe(false);
      expect(await page.$eval('.output-card .mk-note', (node: Element) => node.textContent)).toContain('linear()');

      await clickPreset(page, 'playful');
      expect(await page.$eval('.bounce-value', (node: Element) => node.textContent)).toBe('0.65');
      expect(await page.$eval('.bounce-slider', (node: HTMLInputElement) => node.value)).toBe('0.65');
      expect((await outputs(page))[0]).not.toBe(initialTiming);
      expect(await page.$eval('[data-preset="playful"]', (node: Element) => node.getAttribute('aria-pressed'))).toBe('true');

      await setRange(page, '.bounce-slider', '0.25');
      expect(await page.$eval('.bounce-value', (node: Element) => node.textContent)).toBe('0.25');
      expect(await page.$eval('[data-preset="playful"]', (node: Element) => node.getAttribute('aria-pressed'))).toBe('false');
      const tuned = (await outputs(page))[0];
      expect(tuned).not.toBe(initialTiming);

      await setRange(page, '.duration-slider', '700');
      expect((await outputs(page))[1]).toBe(`transition: transform 700ms ${tuned};`);

      await page.click('[data-output="timingFunction"]');
      await page.waitForFunction(() => document.documentElement.dataset.copiedText?.startsWith('linear(0, '));
      expect(await page.evaluate(() => document.documentElement.dataset.copiedText)).toBe(tuned);
      await page.click('[data-output="transition"]');
      await page.waitForFunction(() => document.documentElement.dataset.copiedText?.startsWith('transition: transform 700ms '));
      expect(await page.evaluate(() => document.documentElement.dataset.copiedText)).toBe(
        `transition: transform 700ms ${tuned};`,
      );

      await clickPreset(page, 'smooth');
      expect(await page.$eval('.bounce-value', (node: Element) => node.textContent)).toBe('0.00');
      expect(await page.$eval('.bounce-slider', (node: HTMLInputElement) => node.value)).toBe('0');

      await wait(250);
      await page.reload({ waitUntil: 'networkidle0' });
      await page.waitForSelector('.bounce-slider');
      expect(await page.$eval('.mk-segments button:nth-child(2)', (node: Element) => node.getAttribute('aria-selected'))).toBe('true');
      expect(await page.$eval('.bounce-value', (node: Element) => node.textContent)).toBe('0.00');
      expect((await outputs(page))[1]).toBe(`transition: transform 700ms ${(await outputs(page))[0]};`);
      expect(errors).toEqual([]);
    } finally {
      await context.close();
    }
  });

  test('reduced motion stays still until Replay is pressed', async () => {
    const { context, page, errors } = await openPage(browser, url, { reducedMotion: true });
    try {
      await page.waitForSelector('.preview-dot');
      const before = await page.$eval('.preview-dot', (node: Element) => (node as HTMLElement).style.transform);
      await wait(250);
      const still = await page.$eval('.preview-dot', (node: Element) => (node as HTMLElement).style.transform);
      expect(still).toBe(before);
      await page.click('.replay-button');
      await page.waitForFunction(
        (start: string) => (document.querySelector('.preview-dot') as HTMLElement).style.transform !== start,
        {},
        before,
      );
      expect(errors).toEqual([]);
    } finally {
      await context.close();
    }
  });

  test.each([
    { locale: 'en-US', width: 320 },
    { locale: 'ko-KR', width: 390 },
    { locale: 'ar', width: 320 },
  ])('fits the viewport at $width px ($locale)', async ({ locale, width }) => {
    const { context, page, errors } = await openPage(browser, url, { locale, width });
    try {
      await page.waitForSelector('.graph-svg');
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(overflow).toBeLessThanOrEqual(1);
      await page.click('.mk-segments button:nth-child(2)');
      await page.waitForSelector('.bounce-slider');
      const springOverflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(springOverflow).toBeLessThanOrEqual(1);
      expect(errors).toEqual([]);
    } finally {
      await context.close();
    }
  });
});
