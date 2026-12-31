import type { Server } from 'node:http';
import type { Browser, BrowserContext, Page } from 'puppeteer';

const { createServer } = require('../../tools/preview');
const run = process.env.MINIAPPS_BROWSER ? describe : describe.skip;

const PRODUCT_RESPONSE = {
  status: 1,
  product: {
    code: '0049000042566',
    product_name: 'Coca-Cola Zero Sugar',
    product_name_en: 'Coca-Cola Zero Sugar',
    brands: 'Coca-Cola',
    quantity: '355 ml',
    nutriscore_grade: 'c',
    nutriscore_score: 4,
    nova_group: 4,
    additives_tags: ['en:e150a', 'en:e212', 'en:e338', 'en:e950', 'en:e951'],
    additives_n: 5,
    allergens_tags: [],
    traces_tags: [],
    ingredients_analysis_tags: ['en:palm-oil-free'],
    ingredients_text_en: 'Carbonated water, caramel color, phosphoric acid, aspartame.',
    nutriments: { 'energy-kcal_100g': 0, carbohydrates_100g: 0, sugars_100g: 0, salt_100g: 0.0247 },
    nutrition_data_per: '100g',
    image_front_small_url: 'https://images.openfoodfacts.org/images/products/004/900/004/2566/front_en.108.200.jpg',
    last_modified_t: 1798439375,
  },
};

// 1×1 transparent PNG for the mocked product photo.
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64');

run('Food Check in a browser', () => {
  jest.setTimeout(30_000);
  let browser: Browser;
  let server: Server;
  let url: string;

  beforeAll(async () => {
    browser = await require('puppeteer').launch({ headless: true });
    server = createServer('food-check');
    await new Promise<void>((resolve) => server.listen(0, resolve));
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('Food Check preview has no TCP port');
    url = 'http://localhost:' + address.port + '/';
  });

  afterAll(async () => {
    await browser?.close();
    if (server) await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  type Network = { requests: string[]; offline: boolean };

  async function openPage(
    context: BrowserContext,
    options: { locale?: string; width?: number; scheme?: string; bridge?: boolean } = {},
  ): Promise<{ page: Page; errors: string[]; network: Network }> {
    const page = await context.newPage();
    const errors: string[] = [];
    const network: Network = { requests: [], offline: false };
    const locale = options.locale || 'en-US';
    await page.setViewport({ width: options.width || 390, height: 844, isMobile: true, hasTouch: true });
    await page.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: options.scheme || 'light' }]);
    await page.evaluateOnNewDocument(
      (language, bridge) => {
        Object.defineProperty(navigator, 'language', { get: () => language });
        Object.defineProperty(navigator, 'languages', { get: () => [language] });
        if (!bridge) return;
        window.__nextScan = null;
        window.__scanFormats = null;
        window.__ready = false;
        window.SnapnoteMiniApp = {
          runtime: 5,
          host: 'snapnote-ios',
          hostVersion: '8.15.0',
          appId: 'com.sobabear.food-check',
          appVersion: '1.0.0',
          locale: language,
          region: 'US',
          measurementSystem: 'us',
          temperatureUnit: 'fahrenheit',
          currency: 'USD',
          platformOrigin: 'https://sobabear.com',
          surface: 'app',
          capabilities: ['scanner.scanCode'],
          scanner: {
            async scanCode({ formats }: { formats: string[] }) {
              window.__scanFormats = formats;
              return (
                window.__nextScan || {
                  status: 'ok',
                  value: { text: '049000042566', format: 'upc_a' },
                }
              );
            },
          },
          ready() {
            window.__ready = true;
          },
          close() {},
        };
      },
      locale,
      Boolean(options.bridge),
    );
    page.on('pageerror', (error: Error) => errors.push(error.message));
    page.on('console', (message: any) => {
      if (message.type() === 'error') errors.push(message.text());
    });
    await page.setRequestInterception(true);
    page.on('request', (request: any) => {
      const target = request.url();
      if (request.method() === 'OPTIONS' && (target.startsWith('https://world.openfoodfacts.org/') || target.startsWith('https://images.openfoodfacts.org/'))) {
        request.respond({ status: 204, headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Accept' } });
        return;
      }
      if (target.startsWith('https://world.openfoodfacts.org/api/v2/product/')) {
        network.requests.push(target);
        if (network.offline) {
          request.abort('failed');
          return;
        }
        const match = /\/product\/([^/.]+)\.json/.exec(target);
        const code = match ? decodeURIComponent(match[1]) : '';
        const body = code === '0049000042566' ? PRODUCT_RESPONSE : { status: 0, status_verbose: 'product not found' };
        request.respond({
          status: 200,
          contentType: 'application/json',
          headers: { 'Access-Control-Allow-Origin': '*' },
          body: JSON.stringify(body),
        });
        return;
      }
      if (target.startsWith('https://images.openfoodfacts.org/')) {
        if (network.offline) {
          request.abort('failed');
          return;
        }
        request.respond({
          status: 200,
          contentType: 'image/png',
          headers: { 'Access-Control-Allow-Origin': '*' },
          body: PNG,
        });
        return;
      }
      request.continue();
    });
    await page.goto(url, { waitUntil: 'load' });
    return { page, errors, network };
  }

  const textOf = (page: Page, selector: string) => page.$eval(selector, (node: any) => node.textContent.replace(/\s+/g, ' ').trim());

  async function typeBarcode(page: Page, code: string) {
    await page.click('.fc-barcode-input');
    await page.type('.fc-barcode-input', code);
    await page.click('.fc-check-button');
  }

  test('looks up a typed UPC-A, shows the label and keeps recents usable offline', async () => {
    const context = await browser.createBrowserContext();
    try {
      const { page, errors, network } = await openPage(context);
      await page.waitForSelector('.fc-scan-card');
      await typeBarcode(page, '049000042566');
      await page.waitForSelector('.fc-product-name');
      await page.waitForSelector('.fc-thumb-img');

      expect(await textOf(page, '.fc-product-name')).toBe('Coca-Cola Zero Sugar');
      expect(await textOf(page, '.fc-product-code')).toContain('0049000042566');
      expect(network.requests[0]).toContain('/api/v2/product/0049000042566.json');
      const tiles = await page.$$eval('.fc-tile', (nodes) => nodes.map((node) => node.textContent.replace(/\s+/g, ' ').trim()));
      expect(tiles).toEqual(['Nutri-ScoreCScore 4A is best · E is worst', 'NOVA group4Ultra-processed1 is least processed']);
      const cards = await page.$$eval('.fc-card', (nodes) => nodes.map((node) => node.textContent.replace(/\s+/g, ' ').trim()));
      expect(cards[0]).toContain('E951');
      expect(cards[0]).toContain('Aspartame');
      expect(cards[0]).toContain('Sweetener');
      expect(cards[1]).toContain('No allergens are listed for this product.');
      expect(cards[2]).toContain('No palm oil');
      expect(cards[3]).toContain('Per 100 g');
      expect(cards[3]).toContain('Salt0.02 g');

      await page.click('.fc-back');
      await page.waitForSelector('.fc-recent-row');
      expect(await textOf(page, '.fc-recent-row')).toContain('Coca-Cola Zero Sugar');

      page.once('dialog', (dialog: any) => dialog.accept());
      await page.click('.fc-clear');
      await page.waitForSelector('.fc-intro');
      expect(await page.$('.fc-recent-row')).toBeNull();
      await page.reload({ waitUntil: 'load' });
      await page.waitForSelector('.fc-scan-card');
      expect(await page.$('.fc-recent-row')).toBeNull();

      await typeBarcode(page, '049000042566');
      await page.waitForSelector('.fc-product-name');
      await page.click('.fc-back');
      await page.waitForSelector('.fc-recent-row');
      network.offline = true;
      await page.setOfflineMode(true);
      await page.click('.fc-recent-row');
      await page.waitForSelector('.fc-offline');
      expect(await textOf(page, '.fc-offline')).toContain('Offline — showing a saved copy');
      expect(await textOf(page, '.fc-product-name')).toBe('Coca-Cola Zero Sugar');
      expect(await textOf(page, '.fc-tile')).toContain('Score 4');
      expect(errors).toEqual([]);
    } finally {
      await context.close();
    }
  });

  test('uses the native scanner bridge and reports unknown barcodes', async () => {
    const context = await browser.createBrowserContext();
    try {
      const { page, errors, network } = await openPage(context, { bridge: true });
      await page.waitForSelector('.fc-scan-button');
      expect(await textOf(page, '.fc-scan-button')).toBe('Scan barcode');
      expect(await page.$('.mk-header')).not.toBeNull();
      expect(await page.evaluate(() => (document.querySelector('.mk-header') as HTMLElement).offsetParent)).toBeNull();
      expect(await page.evaluate(() => (window as any).__ready)).toBe(true);

      await page.click('.fc-scan-button');
      await page.waitForSelector('.fc-product-name');
      expect(await textOf(page, '.fc-product-name')).toBe('Coca-Cola Zero Sugar');
      expect(await page.evaluate(() => (window as any).__scanFormats)).toEqual(['ean13', 'ean8', 'upce']);
      expect(network.requests[0]).toContain('/product/0049000042566.json');

      await page.evaluate(() => {
        (window as any).__nextScan = { status: 'ok', value: { text: '0000000000000', format: 'ean13' } };
      });
      await page.click('.fc-back');
      await page.waitForSelector('.fc-scan-button');
      await page.click('.fc-scan-button');
      await page.waitForSelector('.fc-error-card');
      expect(await textOf(page, '.fc-error-card')).toContain('Product not found');
      expect(await textOf(page, '.fc-error-card')).toContain('0000000000000');
      expect(await page.$eval('.fc-error-link', (node: any) => node.getAttribute('href'))).toBe('https://world.openfoodfacts.org/product/0000000000000');
      expect(errors).toEqual([]);
    } finally {
      await context.close();
    }
  });

  test('renders Korean labels in dark mode at 320 px without horizontal overflow', async () => {
    const context = await browser.createBrowserContext();
    try {
      const { page, errors } = await openPage(context, { locale: 'ko-KR', width: 320, scheme: 'dark' });
      await typeBarcode(page, '049000042566');
      await page.waitForSelector('.fc-product-name');
      const tiles = await page.$$eval('.fc-tile', (nodes) => nodes.map((node) => node.textContent.replace(/\s+/g, ' ').trim()));
      expect(tiles[0]).toContain('뉴트리 스코어');
      expect(tiles[1]).toContain('초가공 식품');
      const cards = await page.$$eval('.fc-card', (nodes) => nodes.map((node) => node.textContent.replace(/\s+/g, ' ').trim()));
      expect(cards[0]).toContain('첨가물');
      expect(cards[1]).toContain('알레르기');
      expect(cards[3]).toContain('100g당');
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
      expect(errors).toEqual([]);
    } finally {
      await context.close();
    }
  });
});
