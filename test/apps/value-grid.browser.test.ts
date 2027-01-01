import type { Server } from 'node:http';
import type { Browser, Page } from 'puppeteer';

const { createServer } = require('../../tools/preview');
const run = process.env.MINIAPPS_BROWSER ? describe : describe.skip;

/** A 32×32 PNG with four colored quadrants (orange, blue, cream, dark slate). */
const TEST_PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAYAAABzenr0AAAARUlEQVR4nO3OIQEAIAxFwcVBo6dJQgiCLQQh0GgajBBfzDxx/uwuT4XPLTECBAgQIECAQHngnUhF60NCgAABAgQIECgPfFeTHpcHzydwAAAAAElFTkSuQmCC';

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

type BridgeOptions = {
  mode?:
    | 'ok'
    | 'cancelled'
    | 'error'
    | 'read-error'
    | 'read-format-error'
    | 'read-unsupported'
    | 'read-invalid'
    | 'export-format-error'
    | 'export-unsupported';
  exportName?: string;
};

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
              if (mode === 'read-format-error') return { status: 'error', code: 'unsupported_format' };
              if (mode === 'read-unsupported') return { status: 'unsupported' };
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
              if (mode === 'export-format-error') return { status: 'error', code: 'unsupported_format' };
              if (mode === 'export-unsupported') return { status: 'error', code: 'unsupported' };
              return { status: 'ok', value: { name: config.exportName || value?.name } };
            },
          },
        };
      },
      { mode: options.bridge.mode || 'ok', exportName: options.bridge.exportName || null, locale, png: TEST_PNG_BASE64 },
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

async function setRange(page: Page, selector: string, value: number) {
  await page.$eval(
    selector,
    (input: HTMLInputElement, next: number) => {
      input.value = String(next);
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(new Event('change', { bubbles: true }));
    },
    value,
  );
}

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

  test('unsupported_format errors show generic copy; unavailable capabilities keep their message', async () => {
    const { context, page, errors } = await openPage(browser, url, { bridge: { mode: 'read-format-error' } });
    try {
      await page.waitForSelector('[data-action="pick"]');
      await page.click('[data-action="pick"]');
      await page.waitForFunction(() => (document.querySelector('.photo-error')?.textContent || '').trim().length > 0);
      expect(await errorText(page)).toBe("Couldn't open that photo. Try another one.");
      expect(await page.$('.photo-bar')).toBeNull();

      await setBridgeMode(page, 'read-unsupported');
      await page.click('[data-action="pick"]');
      await page.waitForFunction(
        () => (document.querySelector('.photo-error')?.textContent || '').trim() === "Choosing a photo isn't available here.",
      );
      expect(await errorText(page)).toBe("Choosing a photo isn't available here.");

      await page.click('[data-action="sample"]');
      await page.waitForSelector('.photo-bar');
      const changeHeight = await page.$eval(
        '[data-action="change-photo"]',
        (node: Element) => node.getBoundingClientRect().height,
      );
      expect(changeHeight).toBeGreaterThanOrEqual(44);

      await setBridgeMode(page, 'export-format-error');
      await page.click('.save-button');
      await page.waitForFunction(
        () => (document.querySelector('.mk-toast')?.textContent || '').trim() === "Couldn't save the PNG.",
      );
      expect(await page.$eval('.mk-toast', (node: Element) => (node.textContent || '').trim())).toBe(
        "Couldn't save the PNG.",
      );

      await setBridgeMode(page, 'export-unsupported');
      await page.click('.save-button');
      await page.waitForFunction(
        () => (document.querySelector('.mk-toast')?.textContent || '').trim() === "Saving isn't available here.",
      );
      expect(await page.$eval('.mk-toast', (node: Element) => (node.textContent || '').trim())).toBe(
        "Saving isn't available here.",
      );
      expect(errors).toEqual([]);
    } finally {
      await context.close();
    }
  });

  test('values tab posterizes, changes steps/squint, toggles original and reads L*', async () => {
    const { context, page, errors } = await openPage(browser, url);
    try {
      await page.waitForSelector('[data-action="sample"]');
      await page.click('[data-action="sample"]');
      await page.waitForSelector('.values-canvas');

      expect(
        await page.$eval('.values-canvas', (node: HTMLCanvasElement) => ({
          width: node.width,
          height: node.height,
          role: node.getAttribute('role'),
          label: node.getAttribute('aria-label'),
        })),
      ).toEqual({ width: 1200, height: 900, role: 'img', label: 'Canvas' });
      expect(await page.$$('.value-band')).toHaveLength(4);

      const percentSum = () =>
        page.$$eval('.value-band', (nodes) =>
          nodes.reduce((sum, node) => {
            const match = (node.textContent || '').match(/(\d+)%/);
            return sum + (match ? Number(match[1]) : 0);
          }, 0),
        );
      const allGray = () =>
        page.$eval('.values-canvas', (canvas: HTMLCanvasElement) => {
          const ctx = canvas.getContext('2d')!;
          const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
          for (let i = 0; i < data.length; i += 4 * 997) {
            if (data[i] !== data[i + 1] || data[i + 1] !== data[i + 2]) return false;
          }
          return true;
        });
      const hasColor = () =>
        page.$eval('.values-canvas', (canvas: HTMLCanvasElement) => {
          const ctx = canvas.getContext('2d')!;
          const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
          for (let i = 0; i < data.length; i += 4 * 997) {
            if (data[i] !== data[i + 1] || data[i + 1] !== data[i + 2]) return true;
          }
          return false;
        });
      const canvasSignature = () =>
        page.$eval('.values-canvas', (canvas: HTMLCanvasElement) => {
          const ctx = canvas.getContext('2d')!;
          const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
          let hash = 0;
          for (let i = 0; i < data.length; i += 4 * 509) {
            hash = (hash * 31 + data[i] + data[i + 1] * 3 + data[i + 2] * 7) % 2147483647;
          }
          return String(hash);
        });

      expect(await percentSum()).toBe(100);
      expect(await allGray()).toBe(true);
      expect(await page.$eval('[data-control="steps"]', (input: HTMLInputElement) => input.value)).toBe('4');
      expect(await page.$eval('[data-control="squint"]', (input: HTMLInputElement) => input.value)).toBe('0');
      expect(await page.$eval('.steps-value', (node: Element) => (node.textContent || '').trim())).toBe('4 values');

      await page.focus('[data-control="steps"]');
      await setRange(page, '[data-control="steps"]', 2);
      await page.waitForFunction(() => document.querySelectorAll('.value-band').length === 2);
      expect(await page.$eval('.steps-value', (node: Element) => (node.textContent || '').trim())).toBe('2 values');
      expect(await percentSum()).toBe(100);
      expect(await page.evaluate(() => document.activeElement?.getAttribute('data-control'))).toBe('steps');

      await setRange(page, '[data-control="steps"]', 8);
      await page.waitForFunction(() => document.querySelectorAll('.value-band').length === 8);
      expect(await page.$eval('.steps-value', (node: Element) => (node.textContent || '').trim())).toBe('8 values');
      expect(await percentSum()).toBe(100);

      const toggle = '[data-action="toggle-original"]';
      expect(await page.$eval(toggle, (node: Element) => node.getAttribute('aria-pressed'))).toBe('false');
      await page.click(toggle);
      await page.waitForFunction(
        () => document.querySelector('[data-action="toggle-original"]')?.getAttribute('aria-pressed') === 'true',
      );
      expect(await hasColor()).toBe(true);
      await page.click(toggle);
      await page.waitForFunction(
        () => document.querySelector('[data-action="toggle-original"]')?.getAttribute('aria-pressed') === 'false',
      );
      expect(await allGray()).toBe(true);

      expect(await page.$eval('.value-readout', (node: Element) => node.getAttribute('aria-live'))).toBe('polite');
      expect(await page.$eval('.value-readout', (node: Element) => (node.textContent || '').trim())).toBe(
        'Tap the image to read a value.',
      );
      await page.click('.values-canvas');
      await page.waitForFunction(() =>
        /L\* \d+ · step \d+ of \d+/.test(document.querySelector('.value-readout')?.textContent || ''),
      );
      expect(await page.$eval('.value-readout', (node: Element) => (node.textContent || '').trim())).toMatch(
        /^L\* \d+ · step \d+ of 8$/,
      );

      const beforeSignature = await canvasSignature();
      await setRange(page, '[data-control="squint"]', 10);
      await page.waitForFunction(
        (previous) => {
          const canvas = document.querySelector('.values-canvas') as HTMLCanvasElement | null;
          if (!canvas) return false;
          const ctx = canvas.getContext('2d')!;
          const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
          let hash = 0;
          for (let i = 0; i < data.length; i += 4 * 509) {
            hash = (hash * 31 + data[i] + data[i + 1] * 3 + data[i + 2] * 7) % 2147483647;
          }
          return String(hash) !== previous;
        },
        {},
        beforeSignature,
      );
      expect(await page.$eval('[data-control="squint"]', (input: HTMLInputElement) => input.value)).toBe('10');
      expect(await page.$$('.value-band')).toHaveLength(8);
      expect(await percentSum()).toBe(100);

      await wait(300);
      await page.reload({ waitUntil: 'networkidle0' });
      await page.waitForSelector('[data-action="sample"]');
      await page.click('[data-action="sample"]');
      await page.waitForSelector('.values-canvas');
      expect(await page.$eval('.tab-panel', (node: Element) => node.getAttribute('data-tab'))).toBe('values');
      expect(await page.$eval('[data-control="steps"]', (input: HTMLInputElement) => input.value)).toBe('8');
      expect(await page.$eval('[data-control="squint"]', (input: HTMLInputElement) => input.value)).toBe('10');
      expect(await page.$$('.value-band')).toHaveLength(8);
      expect(await page.$eval('.value-readout', (node: Element) => (node.textContent || '').trim())).toBe(
        'Tap the image to read a value.',
      );
      expect(errors).toEqual([]);
    } finally {
      await context.close();
    }
  });

  test('values save PNG uses files.export or browser download with retry over 9 MiB', async () => {
    const bridged = await openPage(browser, url, { bridge: { mode: 'ok', exportName: 'my-value-study.png' } });
    try {
      await bridged.page.waitForSelector('[data-action="sample"]');
      await bridged.page.click('[data-action="sample"]');
      await bridged.page.waitForSelector('.values-canvas');
      expect(
        await bridged.page.$eval('.save-button', (node: Element) => ({
          action: node.getAttribute('data-action'),
          text: (node.textContent || '').trim(),
        })),
      ).toEqual({ action: 'save', text: 'Save value study' });
      await bridged.page.click('.save-button');
      await bridged.page.waitForFunction(() =>
        (window as any).__calls.some((call: { op?: string }) => call.op === 'export'),
      );
      const exportCall = (await calls(bridged.page)).find((call) => call.op === 'export');
      expect(exportCall).toMatchObject({ name: 'value-study.png', mimeType: 'image/png' });
      expect(String(exportCall?.data || '').startsWith('iVBORw0KGgo')).toBe(true);
      await bridged.page.waitForFunction(
        () => (document.querySelector('.mk-toast')?.textContent || '').trim() === 'Saved my-value-study.png',
      );
      expect(bridged.errors).toEqual([]);
    } finally {
      await bridged.context.close();
    }

    const plain = await openPage(browser, url);
    try {
      await plain.page.waitForSelector('[data-action="sample"]');
      await plain.page.click('[data-action="sample"]');
      await plain.page.waitForSelector('.values-canvas');
      await plain.page.evaluate(() => {
        HTMLAnchorElement.prototype.click = function recordDownload(this: HTMLAnchorElement) {
          document.documentElement.dataset.downloaded = this.getAttribute('download') || '';
        };
      });
      await plain.page.click('.save-button');
      await plain.page.waitForFunction(() => document.documentElement.dataset.downloaded === 'value-study.png');
      expect(await plain.page.$eval('html', (node: HTMLElement) => node.dataset.downloaded)).toBe('value-study.png');
      expect(plain.errors).toEqual([]);
    } finally {
      await plain.context.close();
    }

    const retry = await openPage(browser, url, { bridge: { mode: 'ok' } });
    try {
      await retry.page.waitForSelector('[data-action="sample"]');
      await retry.page.click('[data-action="sample"]');
      await retry.page.waitForSelector('.values-canvas');
      await retry.page.evaluate(() => {
        const original = HTMLCanvasElement.prototype.toBlob;
        let count = 0;
        (window as any).__toBlobCalls = () => count;
        HTMLCanvasElement.prototype.toBlob = function patched(
          this: HTMLCanvasElement,
          callback: BlobCallback,
          type?: string,
          quality?: any,
        ) {
          count += 1;
          if (count === 1) {
            const big = new Blob([new Uint8Array(9 * 1024 * 1024 + 1)], { type: 'image/png' });
            setTimeout(() => callback(big), 0);
            return;
          }
          original.call(this, callback, type, quality);
        };
      });
      await retry.page.click('.save-button');
      await retry.page.waitForFunction(() =>
        (window as any).__calls.some((call: { op?: string }) => call.op === 'export'),
      );
      await retry.page.waitForFunction(
        () => (document.querySelector('.mk-toast')?.textContent || '').trim() === 'Saved value-study.png',
      );
      expect(await retry.page.evaluate(() => (window as any).__toBlobCalls())).toBe(2);
      const exportCalls = (await calls(retry.page)).filter((call) => call.op === 'export');
      expect(exportCalls).toHaveLength(1);
      expect(String(exportCalls[0].data || '').startsWith('iVBORw0KGgo')).toBe(true);
      expect(await retry.page.$eval('#app', (node: Element) => node.textContent || '')).not.toContain(
        "Couldn't save the PNG.",
      );
      expect(retry.errors).toEqual([]);
    } finally {
      await retry.context.close();
    }
  });

  test('grid tab plans the grid, validates dimensions and converts units', async () => {
    const { context, page, errors } = await openPage(browser, url);
    try {
      await page.waitForSelector('[data-action="sample"]');
      await page.click('[data-action="sample"]');
      await page.waitForSelector('.values-canvas');
      await page.click('.mk-segments button:nth-child(2)');
      await page.waitForSelector('.grid-canvas');

      expect(
        await page.$eval('.grid-canvas', (node: HTMLCanvasElement) => ({
          width: node.width,
          height: node.height,
          role: node.getAttribute('role'),
          label: node.getAttribute('aria-label'),
        })),
      ).toEqual({ width: 1200, height: 900, role: 'img', label: 'Canvas' });

      expect(
        await page.$eval('[data-control="canvas-width"]', (input: HTMLInputElement) => ({
          type: input.type,
          inputmode: input.getAttribute('inputmode'),
          dir: input.getAttribute('dir'),
          value: input.value,
        })),
      ).toEqual({ type: 'text', inputmode: 'decimal', dir: 'ltr', value: '8' });
      expect(
        await page.$eval('[data-control="canvas-height"]', (input: HTMLInputElement) => ({
          type: input.type,
          inputmode: input.getAttribute('inputmode'),
          dir: input.getAttribute('dir'),
          value: input.value,
        })),
      ).toEqual({ type: 'text', inputmode: 'decimal', dir: 'ltr', value: '10' });
      expect(
        await page.$eval('[data-control="columns"]', (input: HTMLInputElement) => ({
          type: input.type,
          min: input.min,
          max: input.max,
          step: input.step,
          value: input.value,
        })),
      ).toEqual({ type: 'range', min: '2', max: '12', step: '1', value: '4' });
      expect(await page.$eval('.columns-value', (node: Element) => (node.textContent || '').trim())).toBe(
        '4 columns',
      );
      expect(await page.$eval('.grid-summary', (node: Element) => (node.textContent || '').trim())).toBe(
        '4 × 5 grid · 2 × 2 in cells',
      );
      expect(await page.$eval('.grid-note', (node: Element) => (node.textContent || '').trim())).toBe(
        'The photo is divided into the same rows and columns as your canvas.',
      );
      expect(
        await page.$eval('.dimension-error', (node: Element) => ({
          role: node.getAttribute('role'),
          text: (node.textContent || '').trim(),
        })),
      ).toEqual({ role: 'alert', text: '' });
      expect(
        await page.$eval('[data-unit="in"]', (node: Element) => node.getAttribute('aria-pressed')),
      ).toBe('true');
      expect(
        await page.$eval('[data-unit="cm"]', (node: Element) => node.getAttribute('aria-pressed')),
      ).toBe('false');

      const signature = () =>
        page.$eval('.grid-canvas', (canvas: HTMLCanvasElement) => {
          const ctx = canvas.getContext('2d')!;
          const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
          let hash = 0;
          for (let i = 0; i < data.length; i += 4 * 509) {
            hash = (hash * 31 + data[i] + data[i + 1] * 3 + data[i + 2] * 7) % 2147483647;
          }
          return String(hash);
        });
      const initialSignature = await signature();

      await setRange(page, '[data-control="columns"]', 6);
      await page.waitForFunction(() => /6 × 8 grid/.test(document.querySelector('.grid-summary')?.textContent || ''));
      expect(await page.$eval('.columns-value', (node: Element) => (node.textContent || '').trim())).toBe(
        '6 columns',
      );
      const afterColumnsSignature = await signature();
      expect(afterColumnsSignature).not.toBe(initialSignature);
      const sixColumnSummary = await page.$eval(
        '.grid-summary',
        (node: Element) => (node.textContent || '').trim(),
      );
      expect(sixColumnSummary).toMatch(/^6 × 8 grid · /);

      const setText = (selector: string, value: string) =>
        page.$eval(
          selector,
          (input: HTMLInputElement, next: string) => {
            input.value = next;
            input.dispatchEvent(new Event('input', { bubbles: true }));
            input.dispatchEvent(new Event('change', { bubbles: true }));
          },
          value,
        );

      await setText('[data-control="canvas-width"]', 'abc');
      await page.waitForFunction(
        () => (document.querySelector('.dimension-error')?.textContent || '').trim().length > 0,
      );
      expect(await page.$eval('.dimension-error', (node: Element) => (node.textContent || '').trim())).toBe(
        'Enter a value from 2 to 200 in.',
      );
      expect(
        await page.$eval('[data-control="canvas-width"]', (node: Element) => node.getAttribute('aria-invalid')),
      ).toBe('true');
      expect(await page.$eval('.grid-summary', (node: Element) => (node.textContent || '').trim())).toBe(
        sixColumnSummary,
      );
      expect(await signature()).toBe(afterColumnsSignature);

      await setText('[data-control="canvas-width"]', '20');
      await page.waitForFunction(
        () => (document.querySelector('.dimension-error')?.textContent || '').trim() === '',
      );
      expect(
        await page.$eval('[data-control="canvas-width"]', (node: Element) => node.hasAttribute('aria-invalid')),
      ).toBe(false);
      expect(await page.$eval('.grid-summary', (node: Element) => (node.textContent || '').trim())).toBe(
        '6 × 3 grid · 3.33 × 3.33 in cells',
      );
      expect(await signature()).not.toBe(afterColumnsSignature);

      await page.click('[data-unit="cm"]');
      await page.waitForFunction(
        () => (document.querySelector('.grid-summary')?.textContent || '').trim().endsWith(' cm cells'),
      );
      expect(await page.$eval('[data-control="canvas-width"]', (input: HTMLInputElement) => input.value)).toBe('50.8');
      expect(await page.$eval('[data-control="canvas-height"]', (input: HTMLInputElement) => input.value)).toBe(
        '25.4',
      );
      expect(await page.$eval('.grid-summary', (node: Element) => (node.textContent || '').trim())).toBe(
        '6 × 3 grid · 8.47 × 8.47 cm cells',
      );
      expect(
        await page.$eval('[data-unit="cm"]', (node: Element) => node.getAttribute('aria-pressed')),
      ).toBe('true');
      expect(
        await page.$eval('[data-unit="in"]', (node: Element) => node.getAttribute('aria-pressed')),
      ).toBe('false');
      expect(await page.$eval('.dimension-error', (node: Element) => (node.textContent || '').trim())).toBe('');

      await page.click('[data-unit="in"]');
      await page.waitForFunction(
        () => (document.querySelector('.grid-summary')?.textContent || '').trim().endsWith(' in cells'),
      );
      expect(await page.$eval('[data-control="canvas-width"]', (input: HTMLInputElement) => input.value)).toBe('20');
      expect(await page.$eval('[data-control="canvas-height"]', (input: HTMLInputElement) => input.value)).toBe('10');
      expect(await page.$eval('.grid-summary', (node: Element) => (node.textContent || '').trim())).toBe(
        '6 × 3 grid · 3.33 × 3.33 in cells',
      );

      await wait(300);
      await page.reload({ waitUntil: 'networkidle0' });
      await page.waitForSelector('[data-action="sample"]');
      await page.click('[data-action="sample"]');
      await page.waitForSelector('.grid-canvas');
      expect(
        await page.$eval('.mk-segments button:nth-child(2)', (node: Element) => node.getAttribute('aria-selected')),
      ).toBe('true');
      expect(await page.$eval('.tab-panel', (node: Element) => node.getAttribute('data-tab'))).toBe('grid');
      expect(await page.$eval('[data-control="canvas-width"]', (input: HTMLInputElement) => input.value)).toBe('20');
      expect(await page.$eval('[data-control="canvas-height"]', (input: HTMLInputElement) => input.value)).toBe('10');
      expect(await page.$eval('[data-control="columns"]', (input: HTMLInputElement) => input.value)).toBe('6');
      expect(await page.$eval('.columns-value', (node: Element) => (node.textContent || '').trim())).toBe(
        '6 columns',
      );
      expect(await page.$eval('.grid-summary', (node: Element) => (node.textContent || '').trim())).toBe(
        '6 × 3 grid · 3.33 × 3.33 in cells',
      );
      expect(errors).toEqual([]);
    } finally {
      await context.close();
    }
  });

  test('grid save exports a PNG through the bridge', async () => {
    const { context, page, errors } = await openPage(browser, url, { bridge: { mode: 'ok' } });
    try {
      await page.waitForSelector('[data-action="sample"]');
      await page.click('[data-action="sample"]');
      await page.waitForSelector('.values-canvas');
      await page.click('.mk-segments button:nth-child(2)');
      await page.waitForSelector('.grid-canvas');
      expect(
        await page.$eval('.save-button', (node: Element) => ({
          action: node.getAttribute('data-action'),
          text: (node.textContent || '').trim(),
        })),
      ).toEqual({ action: 'save', text: 'Save gridded photo' });

      await page.click('.save-button');
      await page.waitForFunction(() =>
        (window as any).__calls.some((call: { op?: string }) => call.op === 'export'),
      );
      const exportCall = (await calls(page)).find((call) => call.op === 'export');
      expect(exportCall).toMatchObject({ name: 'grid-study.png', mimeType: 'image/png' });
      expect(String(exportCall?.data || '').startsWith('iVBORw0KGgo')).toBe(true);
      await page.waitForFunction(
        () => (document.querySelector('.mk-toast')?.textContent || '').trim() === 'Saved grid-study.png',
      );
      expect(errors).toEqual([]);
    } finally {
      await context.close();
    }
  });

  test('palette tab extracts swatches, shows share/value/temperature and copies HEX', async () => {
    const { context, page, errors } = await openPage(browser, url);
    try {
      await page.waitForSelector('[data-action="sample"]');
      await page.click('[data-action="sample"]');
      await page.waitForSelector('.values-canvas');
      await page.click('.mk-segments button:nth-child(3)');
      await page.waitForSelector('.palette-strip');

      expect(await page.$eval('.tab-panel', (node: Element) => node.getAttribute('data-tab'))).toBe('palette');
      expect(
        await page.$eval('.palette-photo', (node: HTMLCanvasElement) => ({
          width: node.width,
          height: node.height,
          role: node.getAttribute('role'),
        })),
      ).toEqual({ width: 1200, height: 900, role: 'img' });
      expect(await page.$eval('.palette-note', (node: Element) => (node.textContent || '').trim())).toBe(
        'Tap a color to copy its HEX.',
      );

      const rows = await page.$$('.palette-row');
      expect(rows.length).toBeGreaterThanOrEqual(2);
      expect(rows.length).toBeLessThanOrEqual(6);
      const hexes = await page.$$eval('.palette-row', (nodes) =>
        nodes.map((node) => node.getAttribute('data-hex') || ''),
      );
      for (const hex of hexes) {
        expect(hex).toMatch(/^#[0-9a-f]{6}$/);
      }
      expect(
        await page.$$eval('.palette-row', (nodes) => nodes.map((node) => node.getAttribute('aria-label') || '')),
      ).toEqual(hexes.map((hex) => `Copy ${hex}`));

      const percentSum = await page.$$eval('.palette-row', (nodes) =>
        nodes.reduce((sum, node) => {
          const match = (node.querySelector('.palette-share')?.textContent || '').match(/(\d+)%/);
          return sum + (match ? Number(match[1]) : 0);
        }, 0),
      );
      expect(percentSum).toBe(100);

      const metas = await page.$$eval('.palette-meta', (nodes) =>
        nodes.map((node) => (node.textContent || '').trim()),
      );
      expect(metas).toHaveLength(hexes.length);
      for (const meta of metas) {
        expect(meta).toMatch(/^L\* \d+ · (Warm|Cool|Neutral)$/);
      }

      const stripCount = await page.$$eval('.palette-strip > *', (nodes) => nodes.length);
      expect(stripCount).toBe(rows.length);
      expect(await page.$('.save-button')).toBeNull();

      await page.click('.palette-row');
      await page.waitForFunction(
        (hex) => document.documentElement.dataset.copiedText === hex,
        {},
        hexes[0],
      );
      expect(await page.$eval('html', (node: HTMLElement) => node.dataset.copiedText)).toBe(hexes[0]);
      await page.waitForFunction(
        () => (document.querySelector('.mk-toast')?.textContent || '').trim() === 'Copied',
      );

      await page.click('[data-action="copy-all"]');
      await page.waitForFunction(
        (expected) => document.documentElement.dataset.copiedText === expected,
        {},
        hexes.join(', '),
      );
      expect(await page.$eval('html', (node: HTMLElement) => node.dataset.copiedText)).toBe(hexes.join(', '));
      expect(await page.$eval('.mk-toast', (node: Element) => (node.textContent || '').trim())).toBe('Copied');
      expect(errors).toEqual([]);
    } finally {
      await context.close();
    }
  });

  test.each([
    { locale: 'en-US', width: 320 },
    { locale: 'ko-KR', width: 390 },
    { locale: 'ar', width: 320 },
  ])('fits the viewport on every tab at $width px ($locale)', async ({ locale, width }) => {
    const { context, page, errors } = await openPage(browser, url, { locale, width });
    try {
      await page.waitForSelector('[data-action="sample"]');
      const overflow = () =>
        page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(await overflow()).toBeLessThanOrEqual(1);

      await page.click('[data-action="sample"]');
      await page.waitForSelector('.values-canvas');
      expect(await overflow()).toBeLessThanOrEqual(1);

      await page.click('.mk-segments button:nth-child(2)');
      await page.waitForSelector('.grid-summary');
      expect(await overflow()).toBeLessThanOrEqual(1);

      await page.click('.mk-segments button:nth-child(3)');
      await page.waitForSelector('.palette-row');
      expect(await overflow()).toBeLessThanOrEqual(1);
      expect(errors).toEqual([]);
    } finally {
      await context.close();
    }
  });
});
