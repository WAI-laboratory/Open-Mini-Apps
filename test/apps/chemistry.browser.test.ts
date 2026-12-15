import type { AddressInfo, Server } from 'node:net';
import type { Browser, BrowserContext, Page } from 'puppeteer';

const { createServer } = require('../../tools/preview');
const run = process.env.MINIAPPS_BROWSER ? describe : describe.skip;

run('chemistry calculators in a browser', () => {
  jest.setTimeout(30_000);
  let server: Server;
  let browser: Browser;
  let url: string;
  let context: BrowserContext;

  beforeAll(async () => {
    server = createServer('chemistry');
    await new Promise<void>((resolve) => server.listen(0, resolve));
    url = 'http://localhost:' + (server.address() as AddressInfo).port + '/';
    browser = await require('puppeteer').launch({ headless: true });
  });

  afterEach(async () => {
    await context?.close();
  });

  afterAll(async () => {
    await browser?.close();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  async function open(tab: string, { locale = 'en-US', width = 390 } = {}) {
    context = await browser.createBrowserContext();
    const page = await context.newPage();
    await page.setViewport({ width, height: 844, isMobile: true, hasTouch: true });
    await page.evaluateOnNewDocument((language) => {
      Object.defineProperty(navigator, 'language', { get: () => language });
    }, locale);
    await page.goto(url);
    await page.locator('::-p-aria([name="' + tab + '"][role="tab"])').click();
    return page;
  }

  const input = (label: string) => 'input[aria-label="' + label + '"]';
  const result = '.solver-result';
  const calculated = result + ' .value-row:first-child';
  const errorText = (page: Page) => page.$eval('.solver-error', (node) => node.textContent);

  async function edit(page: Page, label: string, value: string) {
    await page.$eval(input(label), (node: HTMLInputElement, next) => {
      node.value = next;
      node.dispatchEvent(new Event('input', { bubbles: true }));
    }, value);
  }

  async function expectCalculated(page: Page, label: string, number: number) {
    expect(await page.$eval(calculated + ' .value-label', (node) => node.textContent)).toBe(label);
    expect(await page.$eval(calculated + ' .value-number', (node) => Number(node.textContent))).toBeCloseTo(number, 4);
  }

  async function expectNoResult(page: Page) {
    expect(await page.$(result + ' .result-card')).toBeNull();
  }

  test('dilution distinguishes missing and invalid values and marks the calculated one', async () => {
    const page = await open('Solutions');
    await page.locator('::-p-aria(Try an example)').click();
    const v2 = input('V₂ (mL)');
    expect(await page.$eval(v2, (node: HTMLInputElement) => node.value)).toBe('');
    expect(await page.$eval(v2, (node) => node === document.activeElement)).toBe(true);
    await expectCalculated(page, 'Calculated V₂ (mL)', 200);

    for (const value of ['oops', '0', '-1']) {
      await edit(page, 'V₂ (mL)', value);
      expect(await page.$eval(v2, (node) => node.getAttribute('aria-invalid'))).toBe('true');
      expect(await errorText(page)).toBe('Enter positive numbers.');
      await expectNoResult(page);
    }

    await edit(page, 'V₂ (mL)', '200');
    expect(await page.$eval(v2, (node) => node.hasAttribute('aria-invalid'))).toBe(false);
    expect(await errorText(page)).toBe('Leave exactly one field blank.');
    await expectNoResult(page);

    await edit(page, 'C₁ (M)', '');
    expect(await errorText(page)).toBe('');
    await expectCalculated(page, 'Calculated C₁ (M)', 2);
  });

  test('ideal gas result recovers from an invalid field and clears when entry is incomplete', async () => {
    const page = await open('Gas');
    await page.locator('::-p-aria(Try an example)').click();
    const moles = input('Moles (mol)');
    expect(await page.$eval(moles, (node: HTMLInputElement) => node.value)).toBe('');
    expect(await page.$eval(moles, (node) => node === document.activeElement)).toBe(true);
    await expectCalculated(page, 'Calculated Moles (mol)', 1);

    await edit(page, 'Moles (mol)', 'oops');
    expect(await page.$eval(moles, (node) => node.getAttribute('aria-invalid'))).toBe('true');
    await expectNoResult(page);

    await edit(page, 'Moles (mol)', '   ');
    expect(await page.$eval(moles, (node) => node.hasAttribute('aria-invalid'))).toBe(false);
    await expectCalculated(page, 'Calculated Moles (mol)', 1);

    await edit(page, 'Pressure (atm)', '');
    expect(await errorText(page)).toBe('');
    await expectNoResult(page);
  });

  test('scientific notation works and overflow produces a range message', async () => {
    const page = await open('Gas');
    await edit(page, 'Pressure (atm)', '1e-3');
    expect(await page.$eval('.solver-example', (node: HTMLButtonElement) => node.hidden)).toBe(true);
    await edit(page, 'Volume (L)', '22.414');
    await edit(page, 'Temperature (K)', '273.15');
    await expectCalculated(page, 'Calculated Moles (mol)', 0.001);

    await edit(page, 'Pressure (atm)', '1e308');
    await edit(page, 'Volume (L)', '1e308');
    expect(await errorText(page)).toBe('The result is out of range. Try adjusting the input values.');
    expect(await page.$('.solver-fields [aria-invalid="true"]')).toBeNull();
    await expectNoResult(page);
  });

  test('Korean inputs and calculated values fit a 320 px screen', async () => {
    const page = await open('기체', { locale: 'ko-KR', width: 320 });
    await page.locator('::-p-aria(예제로 시작)').click();
    await expectCalculated(page, '계산한 값 · 몰 (mol)', 1);
    const hasOverflow = await page.$$eval(
      '.solver-fields label, .solver-fields input, .solver-result .value-label, .solver-result .value-number',
      (nodes) => nodes.some((node: HTMLElement) => {
        const bounds = node.getBoundingClientRect();
        return bounds.left < 0 || bounds.right > innerWidth || node.scrollWidth > node.clientWidth;
      }),
    );
    expect(hasOverflow).toBe(false);
  });
});
