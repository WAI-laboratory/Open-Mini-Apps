// @ts-nocheck
// MINIAPPS_BROWSER=1 npx jest test/apps/circuit-bench.browser.test.ts --runInBand
const { createServer } = require('../../tools/preview');

const run = process.env.MINIAPPS_BROWSER ? describe : describe.skip;
run('Circuit Bench board in a browser', () => {
  jest.setTimeout(45_000);
  let browser, server, url;

  beforeAll(async () => {
    browser = await require('puppeteer').launch({ headless: true, args: ['--lang=en-US'] });
    server = createServer('circuit-bench');
    await new Promise((resolve) => server.listen(0, resolve));
    url = 'http://localhost:' + server.address().port + '/';
  });

  afterAll(async () => {
    await browser?.close();
    await new Promise((resolve) => server?.close(resolve));
  });

  async function open(seed = {}) {
    const context = await browser.createBrowserContext();
    const page = await context.newPage();
    const errors = [];
    page.setDefaultTimeout(7000);
    await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
    await page.evaluateOnNewDocument(() => {
      Object.defineProperty(navigator, 'language', { value: 'en-US' });
      Object.defineProperty(navigator, 'languages', { value: ['en-US'] });
    });
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
    await page.goto(url, { waitUntil: 'networkidle0' });
    // A string, because Babel rewrites import() inside functions.
    await page.evaluate(`(async (values) => {
      const { openStore } = await import('./kit/store.js');
      const store = await openStore({ schema: 1, keys: Object.keys(values) });
      for (const [key, value] of Object.entries(values)) await store.set(key, value);
    })(${JSON.stringify({ settings: { mode: 'board', boardSound: false }, ...seed })})`);
    await page.reload({ waitUntil: 'networkidle0' });
    await page.waitForSelector('.cb-board-canvas');
    await page.waitForSelector('.cb-presets .cb-preset');
    return { page, errors };
  }

  const click = async (page, text) => {
    await page.waitForFunction((label) => [...document.querySelectorAll('button')].some((node) => node.textContent.trim() === label), {}, text);
    await page.evaluate((label) => {
      [...document.querySelectorAll('button')].find((node) => node.textContent.trim() === label).click();
    }, text);
  };
  const chips = (page) => page.$$eval('.cb-presets .cb-preset', (nodes) => nodes.map((node) => node.textContent.trim()));
  const code = (page) => page.$eval('.cb-code', (node) => node.value);
  const setCode = (page, value) => page.evaluate((text) => {
    const node = document.querySelector('.cb-code');
    node.value = text;
    node.dispatchEvent(new Event('input', { bubbles: true }));
  }, value);
  const seesSerial = (page, text) => page.waitForFunction((value) => document.querySelector('.cb-serial-log').textContent.includes(value), {}, text);

  test('a sketch saved by 1.0.0 opens with its wiring and is listed once', async () => {
    const saved = { presetId: 'custom', modified: false, code: 'void setup() { Serial.println("mine"); }\nvoid loop() { delay(100); }', parts: [{ id: 'btn1', type: 'button', pin: 4 }] };
    const { page, errors } = await open({ board: saved, boardCustom: saved });
    expect(await code(page)).toBe(saved.code);
    expect(await page.$eval('.cb-board-canvas', (node) => node.getAttribute('aria-label'))).toContain('Pushbutton D4');
    await page.reload({ waitUntil: 'networkidle0' });
    expect((await chips(page)).filter((name) => name === 'My sketch')).toHaveLength(1);
    await click(page, 'Run');
    await seesSerial(page, 'mine');
    expect(errors).toEqual([]);
  });

  test('edited examples are kept separately and a deleted sketch can come back', async () => {
    const { page, errors } = await open();
    await setCode(page, '// one\nvoid loop() { delay(10); }');
    await click(page, 'Fade');
    await setCode(page, '// two\nvoid loop() { delay(10); }');
    await click(page, 'Button');
    expect((await chips(page)).slice(0, 2)).toEqual(['PWM fade', 'Blink']);
    await page.evaluate(() => document.querySelector('[data-preset="my-1"]').click());
    expect(await code(page)).toContain('// one');
    await click(page, 'Delete');
    expect(await page.$('[data-preset="my-1"]')).toBeNull();
    await click(page, 'Undo');
    expect(await code(page)).toContain('// one');
    await page.reload({ waitUntil: 'networkidle0' });
    expect(await page.$('[data-preset="my-1"]')).not.toBeNull();
    expect(errors).toEqual([]);
  });

  test('typed serial text drives the LED, and the plotter graphs numbers', async () => {
    const { page, errors } = await open();
    await click(page, 'Serial LED');
    await page.type('.cb-serial-input', '1');
    await page.keyboard.press('Enter');
    await seesSerial(page, 'Mode: 1');
    await page.waitForFunction(() => /LED D9 On/.test(document.querySelector('.cb-board-canvas').getAttribute('aria-label')));
    await click(page, 'Parking sensor');
    await click(page, 'Plotter');
    await page.waitForFunction(() => /Distance: \d+/.test(document.querySelector('.cb-plot-legend').textContent));
    expect(errors).toEqual([]);
  });

  test('an error selects its line in the editor', async () => {
    const { page } = await open();
    await setCode(page, 'void loop() {\n  int x = 1;\n  oops = 2;\n}');
    await click(page, 'Run');
    await click(page, 'Go to line');
    expect(await page.$eval('.cb-code', (node) => node.value.slice(node.selectionStart, node.selectionEnd))).toBe('  oops = 2;');
  });

  test.each([320, 390])('every added part has a working card at %d px', async (width) => {
    const { page, errors } = await open();
    await page.setViewport({ width, height: 844 });
    await click(page, 'Blank');
    for (const type of ['sonar', 'dht', 'pixels', 'lcd', 'led', 'button', 'pot', 'servo']) {
      await page.evaluate((name) => document.querySelector(`[data-add-part="${name}"]`).click(), type);
      expect(await page.$('.cb-part-panel')).not.toBeNull();
    }
    const label = await page.$eval('.cb-board-canvas', (node) => node.getAttribute('aria-label'));
    for (const name of ['Distance sensor', 'DHT sensor', 'NeoPixel strip', 'LCD 16×2', 'Servo motor']) expect(label).toContain(name);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    expect(errors).toEqual([]);
  });

  test.each([320, 390])('new built-in part cards fit and work at %d px', async (width) => {
    const { page, errors } = await open();
    await page.setViewport({ width, height: 844 });
    await click(page, 'Blank');
    for (const type of ['relay', 'switch', 'pir', 'soil', 'gas', 'flame', 'force', 'seg7']) {
      await page.evaluate((name) => document.querySelector(`[data-add-part="${name}"]`).click(), type);
      expect(await page.$('.cb-part-panel')).not.toBeNull();
    }
    const label = await page.$eval('.cb-board-canvas', (node) => node.getAttribute('aria-label'));
    for (const name of ['Relay module', 'Slide switch', 'PIR motion sensor', 'Soil moisture', 'Gas sensor', 'Flame sensor', 'Force sensor', '7-segment (595)']) expect(label).toContain(name);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    expect(errors).toEqual([]);
  });

  test('new presets drive the relay, 7-segment display and stepper', async () => {
    const { page, errors } = await open();
    await click(page, 'Plant relay');
    await page.waitForFunction(() => /Relay module D7 On/.test(document.querySelector('.cb-board-canvas').getAttribute('aria-label')));
    await click(page, '7-segment');
    await page.waitForFunction(() => /7-segment \(595\) 0/.test(document.querySelector('.cb-board-canvas').getAttribute('aria-label')));
    await click(page, 'Stepper');
    await page.waitForFunction(() => /Stepper motor D8 D9 D10 D11/.test(document.querySelector('.cb-board-canvas').getAttribute('aria-label')));
    await page.evaluate(() => {
      const canvas = document.querySelector('.cb-board-canvas');
      const rect = canvas.getBoundingClientRect();
      const x = rect.left + (90 / 360) * rect.width;
      const y = rect.top + (214 / 516) * rect.height;
      canvas.dispatchEvent(new PointerEvent('pointerdown', { clientX: x, clientY: y, pointerId: 1, bubbles: true }));
      canvas.dispatchEvent(new PointerEvent('pointerup', { clientX: x, clientY: y, pointerId: 1, bubbles: true }));
    });
    await page.waitForSelector('.cb-part-panel');
    expect(await page.$eval('.cb-part-panel h2', (node) => node.textContent)).toBe('Stepper motor');
    expect(errors).toEqual([]);
  });

  test('a custom part can be built, used, reloaded, edited and deleted', async () => {
    const { page, errors } = await open();
    await click(page, 'Blank');
    await page.evaluate(() => document.querySelector('[data-new-part]').click());
    await page.waitForSelector('.cb-builder');
    await page.type('.cb-builder input.mk-input', 'Water probe');
    await page.select('.cb-builder select', 'analog');
    await page.evaluate(() => document.querySelector('.mk-sheet-header button.confirm').click());
    await page.waitForFunction(() => !document.querySelector('.cb-builder'));
    await page.waitForSelector('[data-add-custom]');
    expect(await page.$eval('[data-add-custom]', (node) => node.textContent.trim())).toBe('Water probe');

    await page.evaluate(() => document.querySelector('[data-add-custom]').click());
    await page.waitForFunction(() => /Water probe A0 50% 512/.test(document.querySelector('.cb-board-canvas').getAttribute('aria-label')));
    expect(await page.$eval('.cb-part-panel h2', (node) => node.textContent)).toBe('Water probe');
    await page.evaluate(() => {
      const slider = document.querySelector('.cb-part-panel input[type="range"]');
      slider.value = '0.8';
      slider.dispatchEvent(new Event('input', { bubbles: true }));
      slider.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await page.waitForFunction(() => /Water probe A0 80% 818/.test(document.querySelector('.cb-board-canvas').getAttribute('aria-label')));
    await new Promise((resolve) => setTimeout(resolve, 250));

    await page.reload({ waitUntil: 'networkidle0' });
    await page.waitForSelector('.cb-board-canvas');
    await page.waitForSelector('[data-add-custom]');
    await page.waitForFunction(() => /Water probe A0 80% 818/.test(document.querySelector('.cb-board-canvas').getAttribute('aria-label')));

    await page.evaluate(() => document.querySelector('[data-new-part]').click());
    await page.waitForSelector('.cb-builder-row');
    await page.evaluate(() => {
      const row = [...document.querySelectorAll('.cb-builder-row')].find((node) => node.textContent.includes('Water probe'));
      [...row.querySelectorAll('button')].find((node) => node.textContent.trim() === 'Edit').click();
    });
    await page.waitForFunction(() => document.querySelector('.cb-builder input.mk-input').value === 'Water probe');
    await page.evaluate(() => { document.querySelector('.cb-builder input.mk-input').value = 'Water level'; });
    await page.evaluate(() => document.querySelector('.mk-sheet-header button.confirm').click());
    await page.waitForFunction(() => !document.querySelector('.cb-builder'));
    expect(await page.$eval('[data-add-custom]', (node) => node.textContent.trim())).toBe('Water level');

    await page.evaluate(() => document.querySelector('[data-new-part]').click());
    await page.waitForSelector('.cb-builder-row');
    await page.evaluate(() => {
      const row = [...document.querySelectorAll('.cb-builder-row')].find((node) => node.textContent.includes('Water level'));
      [...row.querySelectorAll('button')].find((node) => node.textContent.trim() === 'Delete').click();
    });
    await page.waitForFunction(() => !document.querySelector('[data-add-custom]'));
    await click(page, 'Cancel');
    await page.waitForFunction(() => !document.querySelector('.cb-builder'));
    await page.waitForFunction(() => /Water probe A0 80% 818/.test(document.querySelector('.cb-board-canvas').getAttribute('aria-label')));
    expect(errors).toEqual([]);
  });
});
