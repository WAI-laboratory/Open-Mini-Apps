import type { Server } from 'node:http';
import type { Browser, Page } from 'puppeteer';

const { createServer } = require('../../tools/preview');
const run = process.env.MINIAPPS_BROWSER ? describe : describe.skip;

/** A 32×32 PNG with four colored quadrants (orange, blue, cream, dark slate). */
const TEST_PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAYAAABzenr0AAAARUlEQVR4nO3OIQEAIAxFwcVBo6dJQgiCLQQh0GgajBBfzDxx/uwuT4XPLTECBAgQIECAQHngnUhF60NCgAABAgQIECgPfFeTHpcHzydwAAAAAElFTkSuQmCC';

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

type BridgeOptions = { mode?: 'ok' | 'cancelled' | 'error' | 'read-error' | 'read-invalid' };

async function openPage(
  browser: Browser,
  url: string,
  options: { locale?: string; width?: number; scheme?: string; bridge?: BridgeOptions } = {},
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
  if (options.bridge) {
    await page.evaluateOnNewDocument(
      (config) => {
        const calls: Array<Record<string, unknown>> = [];
        let mode = config.mode;
        (window as any).__calls = calls;
        (window as any).__setBridgeMode = (next: string) => {
          mode = next;
        };
        (window as any).SnapnoteMiniApp = {
          runtime: 4,
          host: 'snapnote-ios',
          locale: config.locale,
          appId: 'com.sobabear.value-grid',
          capabilities: ['files.export', 'media.pick', 'media.read'],
          ready() {
            calls.push({ op: 'ready' });
          },
          media: {
            async pick(value: any) {
              calls.push({ op: 'pick', types: value?.types, limit: value?.limit });
              if (mode === 'cancelled') return { status: 'cancelled' };
              if (mode === 'error') return { status: 'error', code: 'denied' };
              return {
                status: 'ok',
                value: [{ fileHandle: 'h1', name: 'reference.png', mimeType: 'image/png', width: 32, height: 32 }],
              };
            },
            async read(value: any) {
              calls.push({
                op: 'read',
                file: value?.file,
                maxEdge: value?.maxEdge,
                format: value?.format,
                quality: value?.quality,
              });
              if (mode === 'read-error') return { status: 'error', code: 'read_failed' };
              if (mode === 'read-invalid') {
                return { status: 'ok', value: { mimeType: 'image/png', data: 'bm90LWFuLWltYWdl' } };
              }
              return { status: 'ok', value: { mimeType: 'image/png', data: config.png } };
            },
            async release(value: any) {
              calls.push({ op: 'release', file: value?.file });
              return { status: 'ok' };
            },
          },
          files: {
            async export(value: any) {
              calls.push({ op: 'export', name: value?.name, mimeType: value?.mimeType, data: value?.data });
              return { status: 'ok', name: value?.name };
            },
          },
        };
      },
      { mode: options.bridge.mode || 'ok', locale, png: TEST_PNG_BASE64 },
    );
  }
  await page.setViewport({
    width: options.width || 390,
    height: 844,
    isMobile: true,
    hasTouch: true,
  });
  await page.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: options.scheme || 'light' }]);
  page.on('pageerror', (error: Error) => errors.push(error.message));
  page.on('console', (message: any) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  await page.goto(url, { waitUntil: 'networkidle0' });
  return { context, page, errors };
}

/** Keys stored in IndexedDB for the web copy of the app (no bridge). */
function storedKeys(page: Page): Promise<string[]> {
  return page.evaluate(
    () =>
      new Promise<string[]>((resolve, reject) => {
        const request = indexedDB.open('miniapp:com.sobabear.value-grid', 1);
        request.onerror = () => reject(request.error);
        request.onsuccess = () => {
          const db = request.result;
          const tx = db.transaction('kv', 'readonly');
          const all = tx.objectStore('kv').getAllKeys();
          all.onsuccess = () => {
            db.close();
            resolve(all.result as string[]);
          };
          all.onerror = () => reject(all.error);
        };
      }),
  );
}

const calls = (page: Page) => page.evaluate(() => (window as any).__calls as Array<Record<string, unknown>>);
const setBridgeMode = (page: Page, mode: string) =>
  page.evaluate((next) => (window as any).__setBridgeMode(next), mode);
const errorText = (page: Page) => page.$eval('.photo-error', (node: Element) => (node.textContent || '').trim());

async function pickFile(page: Page, bytes: Uint8Array, name: string, type: string) {
  await page.$eval(
    '#photo-input',
    (input: HTMLInputElement, file: { data: number[]; name: string; type: string }) => {
      const blob = new File([new Uint8Array(file.data)], file.name, { type: file.type });
      const transfer = new DataTransfer();
      transfer.items.add(blob);
      input.files = transfer.files;
      input.dispatchEvent(new Event('change', { bubbles: true }));
    },
    { data: Array.from(bytes), name, type },
  );
}

const TEST_PNG_BYTES = Array.from(Buffer.from(TEST_PNG_BASE64, 'base64'));

run('Value & Grid Studio in a browser', () => {
  jest.setTimeout(60_000);
  let browser: Browser;
  let server: Server;
  let url: string;

  beforeAll(async () => {
    browser = await require('puppeteer').launch({ headless: true });
    server = createServer('value-grid');
    await new Promise<void>((resolve) => server.listen(0, resolve));
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('Value & Grid Studio preview has no TCP port');
    url = 'http://localhost:' + address.port + '/';
  });

  afterAll(async () => {
    await browser?.close();
    if (server) await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  test('empty state loads the sample, switches tabs and keeps the photo out of storage', async () => {
    const { context, page, errors } = await openPage(browser, url);
    try {
      await page.waitForSelector('[data-action="pick"]');
      expect(await page.$('[data-action="sample"]')).toBeTruthy();
      expect(await page.$eval('#app', (node: Element) => node.textContent || '')).toContain(
        'Your photo stays on this device and is never uploaded or saved.',
      );

      await page.click('[data-action="sample"]');
      await page.waitForSelector('.photo-bar');
      expect(await page.$$('.mk-segments button')).toHaveLength(3);
      expect(await page.$eval('.photo-name', (node: Element) => node.textContent)).toBe('Sample reference');

      await page.click('.mk-segments button:nth-child(2)');
      await page.waitForFunction(
        () => document.querySelector('.mk-segments button:nth-child(2)')?.getAttribute('aria-selected') === 'true',
      );
      expect(await page.$eval('.tab-panel', (node: Element) => node.getAttribute('data-tab'))).toBe('grid');
      await wait(250);
      expect((await storedKeys(page)).sort()).toEqual(['__schema', 'settings']);

      await page.reload({ waitUntil: 'networkidle0' });
      await page.waitForSelector('[data-action="sample"]');
      expect(await page.$('.photo-bar')).toBeNull();
      expect(await page.$('.mk-segments')).toBeNull();
      expect((await storedKeys(page)).sort()).toEqual(['__schema', 'settings']);

      await page.click('[data-action="sample"]');
      await page.waitForSelector('.photo-bar');
      expect(
        await page.$eval('.mk-segments button:nth-child(2)', (node: Element) => node.getAttribute('aria-selected')),
      ).toBe('true');
      expect(await page.$eval('.tab-panel', (node: Element) => node.getAttribute('data-tab'))).toBe('grid');
      expect(errors).toEqual([]);
    } finally {
      await context.close();
    }
  });

  test('browser file input fallback loads an image', async () => {
    const { context, page, errors } = await openPage(browser, url);
    try {
      await page.waitForSelector('#photo-input');
      expect(
        await page.$eval('#photo-input', (input: HTMLInputElement) => ({
          type: input.type,
          accept: input.accept,
          hidden: input.classList.contains('mk-visually-hidden'),
        })),
      ).toEqual({ type: 'file', accept: 'image/*', hidden: true });

      await pickFile(page, new Uint8Array(TEST_PNG_BYTES), 'quadrants.png', 'image/png');
      await page.waitForSelector('.photo-bar');
      const barText = await page.$eval('.photo-bar', (node: Element) => node.textContent || '');
      expect(barText).not.toContain('Sample reference');
      expect(barText).toContain('Reference photo');
      expect(await errorText(page)).toBe('');
      expect(await page.$('[data-action="change-photo"]')).toBeTruthy();
      expect((await storedKeys(page)).every((key) => key === '__schema' || key === 'settings')).toBe(true);
      expect(errors).toEqual([]);
    } finally {
      await context.close();
    }
  });

  test('native bridge pick/read/release loads a photo; cancel and failure keep state', async () => {
    const { context, page, errors } = await openPage(browser, url, { bridge: { mode: 'ok' } });
    try {
      await page.waitForSelector('[data-action="pick"]');
      await page.click('[data-action="pick"]');
      await page.waitForSelector('.photo-bar');
      const first = await calls(page);
      expect(first.find((call) => call.op === 'ready')).toBeTruthy();
      expect(first.find((call) => call.op === 'pick')).toMatchObject({ types: ['image'], limit: 1 });
      expect(first.find((call) => call.op === 'read')).toMatchObject({
        file: 'h1',
        maxEdge: 2048,
        format: 'jpeg',
        quality: 90,
      });
      expect(first.find((call) => call.op === 'release')).toMatchObject({ file: 'h1' });
      expect(await page.$eval('.photo-name', (node: Element) => node.textContent)).toBe('Reference photo');
      expect(await errorText(page)).toBe('');

      await setBridgeMode(page, 'cancelled');
      await page.click('[data-action="change-photo"]');
      await page.waitForFunction(() => (window as any).__calls.filter((call: any) => call.op === 'pick').length === 2);
      await page.waitForFunction(
        () => document.querySelector('[data-action="change-photo"]')?.hasAttribute('disabled') === false,
      );
      expect(await page.$('.photo-bar')).toBeTruthy();
      expect(await errorText(page)).toBe('');
      expect((await calls(page)).filter((call) => call.op === 'read')).toHaveLength(1);

      await setBridgeMode(page, 'error');
      await page.click('[data-action="change-photo"]');
      await page.waitForFunction(() => (window as any).__calls.filter((call: any) => call.op === 'pick').length === 3);
      await page.waitForFunction(() => (document.querySelector('.photo-error')?.textContent || '').trim().length > 0);
      expect(await page.$('.photo-bar')).toBeTruthy();
      expect(await page.$eval('.photo-name', (node: Element) => node.textContent)).toBe('Reference photo');

      await setBridgeMode(page, 'ok');
      await page.click('[data-action="change-photo"]');
      await page.waitForFunction(() => (window as any).__calls.filter((call: any) => call.op === 'pick').length === 4);
      await page.waitForFunction(() => (window as any).__calls.filter((call: any) => call.op === 'release').length === 2);
      await page.waitForFunction(
        () =>
          (document.querySelector('.photo-error')?.textContent || '').trim() === '' &&
          document.querySelector('[data-action="change-photo"]')?.hasAttribute('disabled') === false,
      );
      expect(await page.$eval('.photo-name', (node: Element) => node.textContent)).toBe('Reference photo');

      await setBridgeMode(page, 'read-invalid');
      await page.click('[data-action="change-photo"]');
      await page.waitForFunction(() => (window as any).__calls.filter((call: any) => call.op === 'pick').length === 5);
      await page.waitForFunction(() => (document.querySelector('.photo-error')?.textContent || '').trim().length > 0);
      expect(await page.$('.photo-bar')).toBeTruthy();
      expect(await page.$eval('.photo-name', (node: Element) => node.textContent)).toBe('Reference photo');
      const finalCalls = await calls(page);
      expect(finalCalls.filter((call) => call.op === 'read')).toHaveLength(3);
      expect(finalCalls.filter((call) => call.op === 'release')).toHaveLength(3);
      expect(errors).toEqual([]);
    } finally {
      await context.close();
    }

    const blank = await openPage(browser, url);
    try {
      await blank.page.waitForSelector('[data-action="sample"]');
      await blank.page.$eval(
        '#photo-input',
        (input: HTMLInputElement) => {
          const blob = new File([new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8])], 'broken.png', { type: 'image/png' });
          const transfer = new DataTransfer();
          transfer.items.add(blob);
          input.files = transfer.files;
          input.dispatchEvent(new Event('change', { bubbles: true }));
        },
      );
      await blank.page.waitForFunction(() => (document.querySelector('.photo-error')?.textContent || '').trim().length > 0);
      expect(await blank.page.$('.photo-bar')).toBeNull();
      expect(await blank.page.$('[data-action="sample"]')).toBeTruthy();
      expect(await blank.page.$('[data-action="pick"]')).toBeTruthy();
      expect(blank.errors).toEqual([]);
    } finally {
      await blank.context.close();
    }
  });
});
