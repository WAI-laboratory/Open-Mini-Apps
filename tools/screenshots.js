/* eslint-disable no-console */
/**
 * `npm run miniapps -- screenshots <slug>` renders store screenshots from the
 * live source with Puppeteer (a dev dependency) at iPhone size.
 *
 * An app can add apps/<slug>/screenshots.js exporting
 * `async (page) => [{ name, before? }]` to drive the page into the states worth
 * showing; otherwise one light and one dark capture of the first screen are
 * taken. Shots render as a US device (en-US) unless a shot names another
 * `locale`, so the store never shows the publisher's own Mac language. Output: apps/<slug>/screenshots/*.webp, which publish
 * copies into the release.
 */

const fs = require('fs');
const path = require('path');
const platform = require('./lib/platform');
const { createServer } = require('./preview');

async function capture(slug) {
  if (!slug) throw new Error('Usage: screenshots <slug>');
  const source = platform.loadSource(slug);
  const puppeteer = require('puppeteer');
  const server = createServer(slug);
  await new Promise((resolve) => server.listen(0, resolve));
  const { port } = server.address();
  const browser = await puppeteer.launch({ headless: true, args: ['--lang=en-US'] });
  const outDir = path.join(source.dir, 'screenshots');
  fs.mkdirSync(outDir, { recursive: true });
  try {
    const script = path.join(source.dir, 'screenshots.js');
    const plan = fs.existsSync(script) ? require(script) : null;
    const shots = plan ? plan.shots : [{ name: '1-light', scheme: 'light' }, { name: '2-dark', scheme: 'dark' }];
    for (const shot of shots) {
      const page = await browser.newPage();
      await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
      await page.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: shot.scheme || 'light' }]);
      const locale = shot.locale || 'en-US';
      await page.setExtraHTTPHeaders({ 'Accept-Language': locale });
      await page.evaluateOnNewDocument((value) => {
        Object.defineProperty(navigator, 'language', { get: () => value });
        Object.defineProperty(navigator, 'languages', { get: () => [value] });
      }, locale);
      await page.goto(`http://localhost:${port}/`, { waitUntil: 'networkidle0' });
      if (shot.before) await shot.before(page);
      await new Promise((resolve) => setTimeout(resolve, 300));
      const file = path.join(outDir, `${shot.name}.webp`);
      await page.screenshot({ path: file, type: 'webp', quality: 82 });
      console.log(`wrote ${path.relative(platform.ROOT, file)}`);
      await page.close();
    }
  } finally {
    await browser.close();
    server.close();
  }
}

module.exports = { capture };
