export {};
/**
 * Browser flows for the December 2026 expansion apps. Opt-in:
 * `MINIAPPS_BROWSER=1 npx jest test/ecosystem-apps.browser.test.ts`.
 */
const run = process.env.MINIAPPS_BROWSER ? describe : describe.skip;

run('ecosystem apps in a browser', () => {
  jest.setTimeout(90000);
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
    await page.setViewport({ width: 390, height: 900, isMobile: true, hasTouch: true });
    await page.goto(`http://localhost:${server.address().port}/`, { waitUntil: 'networkidle0' });
    return { page, errors };
  }

  async function clickText(page: any, text: string) {
    await page.evaluate((label: string) => {
      const button = [...document.querySelectorAll('button')].find((node) => (node.textContent || '').trim() === label);
      if (button) (button as HTMLElement).click();
    }, text);
  }

  beforeAll(async () => {
    browser = await require('puppeteer').launch({ headless: true });
  });
  afterAll(async () => {
    await browser.close();
    servers.forEach((server) => server.close());
  });

  test('Diff compares two texts and shows added/removed lines', async () => {
    const { page, errors } = await open('diff');
    await page.$$eval('textarea', (areas: HTMLTextAreaElement[]) => {
      areas[0].value = 'a\nb\nc';
      areas[1].value = 'a\nx\nc';
      areas.forEach((area) => area.dispatchEvent(new Event('input', { bubbles: true })));
    });
    await clickText(page, 'Compare');
    await page.waitForSelector('.diff-add');
    expect(await page.$$eval('.diff-add', (nodes: Element[]) => nodes.length)).toBeGreaterThan(0);
    expect(await page.$$eval('.diff-remove', (nodes: Element[]) => nodes.length)).toBeGreaterThan(0);
    expect(errors).toEqual([]);
  });

  test('Color shows contrast results and palette swatches', async () => {
    const { page, errors } = await open('color');
    await clickText(page, 'Contrast');
    await page.waitForSelector('.ratio-card');
    expect(await page.$eval('.ratio-card', (node: Element) => node.textContent)).toMatch(/\d+\.\d+:1/);
    await clickText(page, 'Palette');
    await page.waitForSelector('.swatch-grid');
    expect(await page.$$eval('.swatch', (nodes: Element[]) => nodes.length)).toBeGreaterThan(10);
    expect(errors).toEqual([]);
  });

  test('Password generates a password and a passphrase', async () => {
    const { page, errors } = await open('password');
    const password = await page.$eval('.secret', (node: Element) => node.textContent || '');
    expect(password.length).toBe(20);
    await clickText(page, 'Passphrase');
    await page.waitForSelector('.secret');
    const phrase = await page.$eval('.secret', (node: Element) => node.textContent || '');
    expect(phrase.split('-').length).toBeGreaterThanOrEqual(3);
    expect(errors).toEqual([]);
  });

  test('IP computes IPv4 and IPv6 information', async () => {
    const { page, errors } = await open('ip');
    expect(await page.evaluate(() => document.body.innerText)).toContain('192.168.1.0/24');
    await clickText(page, 'IPv6');
    await page.waitForFunction(() => document.body.innerText.includes('2001:db8::/64'));
    expect(await page.evaluate(() => document.body.innerText)).toContain('IPv6');
    await clickText(page, 'ULA');
    await page.waitForFunction(() => document.body.innerText.includes('/48'));
    expect(errors).toEqual([]);
  });

  test('Regex highlights matches and previews a replacement', async () => {
    const { page, errors } = await open('regex');
    await page.waitForSelector('.highlight mark');
    expect(await page.$$eval('.highlight mark', (nodes: Element[]) => nodes.length)).toBe(2);
    const replacement = await page.$('input[aria-label="Replacement"]');
    await replacement.type('$2:$1');
    await page.waitForFunction(() => document.body.innerText.includes('example.com:ada'));
    expect(errors).toEqual([]);
  });

  test('Electronics solves Ohm and decodes resistor bands', async () => {
    const { page, errors } = await open('electronics');
    expect(await page.evaluate(() => document.body.innerText)).toContain('24 Ω');
    await clickText(page, 'Resistor');
    await page.waitForFunction(() => document.body.innerText.includes('1 kΩ'));
    expect(await page.evaluate(() => document.body.innerText)).toContain('±5%');
    expect(errors).toEqual([]);
  });

  test('Chemistry shows 118 elements and computes molar mass', async () => {
    const { page, errors } = await open('chemistry');
    expect(await page.$$eval('.element', (nodes: Element[]) => nodes.length)).toBe(118);
    await clickText(page, 'Molar mass');
    await page.waitForFunction(() => document.body.innerText.includes('18.015 g/mol'));
    await clickText(page, 'Solutions');
    await page.waitForFunction(() => document.body.innerText.includes('Dilution'));
    await clickText(page, 'pH');
    await page.waitForFunction(() => document.body.innerText.includes('pH from [H⁺]'));
    await clickText(page, 'Gas');
    await page.waitForFunction(() => document.body.innerText.includes('Ideal gas law'));
    expect(errors).toEqual([]);
  });
});
