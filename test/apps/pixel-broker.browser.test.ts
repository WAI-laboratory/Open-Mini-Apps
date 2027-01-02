export {};
/**
 * Browser flows for Pixel Broker. Opt-in:
 * `MINIAPPS_BROWSER=1 npx jest test/apps/pixel-broker.browser.test.ts`.
 *
 * The logic suite covers the market in Node; this drives the real UI, the
 * pixel canvases, dialogs, IndexedDB persistence, all 11 locales and a full
 * twelve-day winning run plus a losing run.
 */
const run = process.env.MINIAPPS_BROWSER ? describe : describe.skip;

run('Pixel Broker in a browser', () => {
  jest.setTimeout(240000);
  const fs = require('fs');
  const path = require('path');
  const { createServer } = require('../../tools/preview');
  const manifest = JSON.parse(fs.readFileSync(path.join(__dirname, '../../apps/pixel-broker/miniapp.json'), 'utf8'));
  let puppeteer: any;
  let browser: any;
  let server: any;
  let url = '';

  beforeAll(async () => {
    puppeteer = require('puppeteer');
    server = createServer('pixel-broker');
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    url = `http://127.0.0.1:${server.address().port}/`;
    browser = await puppeteer.launch({ headless: true, args: ['--lang=en-US', '--font-render-hinting=none'] });
  });

  afterAll(async () => {
    if (browser) await browser.close();
    if (server) server.close();
  });

  const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

  async function openPage({ width = 390, height = 844, locale = 'en-US', mobile = true } = {}) {
    const context = await browser.createBrowserContext();
    const page = await context.newPage();
    const errors: string[] = [];
    page.on('pageerror', (error: Error) => errors.push(error.message));
    page.on('console', (message: any) => {
      if (message.type() === 'error') errors.push(message.text());
    });
    await page.setViewport({ width, height, deviceScaleFactor: 2, isMobile: mobile, hasTouch: mobile });
    await page.evaluateOnNewDocument((value: string) => {
      Object.defineProperty(navigator, 'language', { get: () => value });
      Object.defineProperty(navigator, 'languages', { get: () => [value] });
    }, locale);
    await page.goto(url, { waitUntil: 'networkidle0' });
    await page.waitForSelector('.pb-home');
    return { context, page, errors };
  }

  async function startSeeded(page: any, scenarioId = 'rookie', seed = 52) {
    await page.evaluate((scenario: string, value: number) => (window as any).__pixelBroker.startSeeded(scenario, value), scenarioId, seed);
    await page.waitForSelector('.pb-game');
  }

  async function waitForPaintedCanvas(page: any, selector: string, probe = { x: 12, y: 12 }) {
    await page.waitForFunction(
      (css: string, point: { x: number; y: number }) => {
        const canvas = document.querySelector(css) as HTMLCanvasElement | null;
        if (!canvas) return false;
        const ctx = canvas.getContext('2d');
        if (!ctx) return false;
        const data = ctx.getImageData(point.x, point.y, 1, 1).data;
        return data[0] + data[1] + data[2] > 40;
      },
      { timeout: 8000 },
      selector,
      probe,
    );
  }

  async function metrics(page: any) {
    return page.evaluate(() => {
      const rect = (selector: string) => {
        const node = document.querySelector(selector);
        if (!node) return null;
        const box = (node as HTMLElement).getBoundingClientRect();
        return { top: Math.round(box.top), bottom: Math.round(box.bottom), left: Math.round(box.left), right: Math.round(box.right), width: Math.round(box.width), height: Math.round(box.height) };
      };
      return {
        innerWidth: window.innerWidth,
        scrollWidth: document.documentElement.scrollWidth,
        clientWidth: document.documentElement.clientWidth,
        order: rect('.pb-order-actions'),
        bell: rect('.pb-bell-bar'),
        scene: rect('.pb-scene-card'),
        stock: rect('.pb-stock-card'),
        chart: rect('.pb-chart-wrap'),
        hud: rect('.pb-hud'),
        topbar: rect('.pb-topbar'),
      };
    });
  }

  async function followNewsDay(page: any) {
    const state = await page.evaluate(() => {
      const current = (window as any).__pixelBroker.getState();
      return {
        effects: current.news.effects as Record<string, number>,
        held: Object.keys(current.positions).filter((id) => current.positions[id].shares > 0),
        day: current.day,
      };
    });
    for (const ticker of state.held) {
      await page.evaluate((value: string) => (window as any).__pixelBroker.selectStock(value), ticker);
      await page.click('.pb-chip--all');
      await page.click('.pb-btn-sell');
    }
    const best = Object.entries(state.effects)
      .filter(([, effect]) => effect > 0.005)
      .sort((a, b) => b[1] - a[1])[0];
    if (best) {
      await page.evaluate((value: string) => (window as any).__pixelBroker.selectStock(value), best[0]);
      await page.click('.pb-chip--max');
      await page.click('.pb-btn-buy');
    }
    await page.click('#pb-bell');
    await page.waitForSelector('dialog.pb-report[open]');
    const finished = await page.evaluate(() => (window as any).__pixelBroker.getState().status !== 'playing');
    await page.click('.pb-report-btn');
    if (finished) await page.waitForSelector('.pb-result');
    return { day: state.day, finished };
  }

  test('home, help, sound, intro, tower/board selection and the in-view order pad work', async () => {
    const { context, page, errors } = await openPage();
    try {
      expect(await page.$$('.pb-desk')).toHaveLength(3);
      expect(await page.$eval('[data-desk="rookie"] .pb-desk-name', (node: any) => node.textContent)).toBe('Rookie Desk');
      expect(await page.$eval('[data-desk="rookie"] .pb-desk-btn', (node: any) => node.disabled)).toBe(false);
      expect(await page.$eval('[data-desk="trader"] .pb-desk-btn', (node: any) => node.disabled)).toBe(true);
      expect(await page.$eval('[data-desk="tycoon"] .pb-desk-btn', (node: any) => node.disabled)).toBe(true);
      expect(await page.$eval('[data-desk="trader"]', (node: any) => node.textContent)).toContain('Win Rookie Desk to unlock');
      expect(await page.$eval('[data-desk="tycoon"]', (node: any) => node.textContent)).toContain('Win Trader Desk to unlock');
      await waitForPaintedCanvas(page, '.pb-hero-canvas', { x: 10, y: 150 });

      // How to play info sheet opens and closes without starting a run.
      await page.evaluate(() => (document.querySelectorAll('.pb-home-actions .pb-btn')[0] as HTMLElement).click());
      await page.waitForSelector('dialog.pb-howto[open]');
      expect(await page.$$('dialog.pb-howto .pb-how-step')).toHaveLength(4);
      expect(await page.$eval('dialog.pb-howto .pb-dialog-title', (node: any) => node.textContent)).toBe('Beat the closing bell');
      await page.click('dialog.pb-howto .pb-how-btn');
      await page.waitForFunction(() => !document.querySelector('dialog.pb-howto'));
      expect(await page.evaluate(() => (window as any).__pixelBroker.getActiveRun())).toBeNull();

      // Sound preference toggles and flips aria-pressed/label.
      expect(await page.$eval('.pb-home-actions [data-sound-toggle]', (node: any) => node.getAttribute('aria-pressed'))).toBe('true');
      await page.click('.pb-home-actions [data-sound-toggle]');
      expect(await page.$eval('.pb-home-actions [data-sound-toggle]', (node: any) => node.getAttribute('aria-pressed'))).toBe('false');
      expect(await page.$eval('.pb-home-actions [data-sound-toggle]', (node: any) => node.textContent)).toContain('Sound off');
      await page.click('.pb-home-actions [data-sound-toggle]');
      expect(await page.$eval('.pb-home-actions [data-sound-toggle]', (node: any) => node.getAttribute('aria-pressed'))).toBe('true');

      // First desk start shows the briefing; confirming starts Rookie Desk.
      await page.click('[data-desk="rookie"] .pb-desk-btn');
      await page.waitForSelector('dialog.pb-howto[open]');
      expect(await page.$eval('dialog.pb-howto .pb-how-btn', (node: any) => node.textContent)).toBe("GOT IT — LET'S TRADE");
      await page.click('dialog.pb-howto .pb-how-btn');
      await page.waitForSelector('.pb-game');
      const state = await page.evaluate(() => {
        const current = (window as any).__pixelBroker.getState();
        return { day: current.day, days: current.days, cash: current.cash, status: current.status, scenario: current.scenarioId };
      });
      expect(state).toEqual({ day: 1, days: 12, cash: 1000, status: 'playing', scenario: 'rookie' });

      // On a 390×844 phone the trading controls sit above the fixed bell bar
      // (a very long random headline may push the last few pixels under it).
      const box = await metrics(page);
      expect(box.scrollWidth).toBeLessThanOrEqual(box.innerWidth);
      expect(box.order.top).toBeLessThan(box.bell.top);
      expect(box.order.top).toBeLessThan(844);
      await waitForPaintedCanvas(page, '.pb-scene-canvas', { x: 40, y: 30 });

      // Tapping the Pixel Brew tower selects BREW on the market board.
      const towerPoint = await page.evaluate(() => {
        const canvas = document.querySelector('.pb-scene-canvas') as HTMLCanvasElement;
        const rect = canvas.getBoundingClientRect();
        return { x: rect.left + (128 / 256) * rect.width, y: rect.top + (70 / 112) * rect.height };
      });
      await page.mouse.click(towerPoint.x, towerPoint.y);
      await page.waitForFunction(() => document.querySelector('.pb-stock-badge')?.textContent === 'BREW');
      expect(await page.$eval('.pb-stock-name', (node: any) => node.textContent)).toBe('Pixel Brew');
      expect(await page.$eval('.pb-watchlist .pb-ticker:nth-child(3)', (node: any) => node.getAttribute('aria-pressed'))).toBe('true');

      // Ticker tiles select too.
      await page.click('.pb-watchlist .pb-ticker:nth-child(4)');
      expect(await page.$eval('.pb-stock-badge', (node: any) => node.textContent)).toBe('LUNA');
      await page.click('.pb-watchlist .pb-ticker:nth-child(5)');
      expect(await page.$eval('.pb-stock-badge', (node: any) => node.textContent)).toBe('GRID');
      expect(await page.$eval('.pb-chart-canvas', (node: any) => node.getAttribute('aria-label'))).toContain('GRID');

      // Help dialog can be dismissed with Escape from inside the game.
      await page.click('.pb-icon-help');
      await page.waitForSelector('dialog.pb-howto[open]');
      await page.keyboard.press('Escape');
      await page.waitForFunction(() => !document.querySelector('dialog.pb-howto[open]'));
      expect(errors).toEqual([]);
    } finally {
      await context.close();
    }
  });

  test('orders, dividends UI, closing report and resuming after reload work', async () => {
    const { context, page, errors } = await openPage();
    try {
      await startSeeded(page, 'rookie', 52);
      // Real-stock style fundamentals and the pending driver placeholder.
      expect(await page.$$('.pb-fundamentals .pb-fund')).toHaveLength(6);
      const fundLabels = await page.$$eval('.pb-fundamentals .pb-label', (nodes: any[]) => nodes.map((node) => node.textContent));
      expect(fundLabels).toEqual(['MKT CAP', 'P/E', 'EPS', 'DIV YIELD', 'BETA', 'VOLUME']);
      expect(await page.$eval('.pb-stock-desc', (node: any) => node.textContent)).toBe('Arcade games · Tech');
      expect(await page.$eval('.pb-driver-text', (node: any) => node.textContent)).toContain("Today's driver will show here after the closing bell.");
      expect(await page.$eval('.pb-range', (node: any) => node.getAttribute('aria-label'))).toContain('52W RANGE');
      expect(await page.$eval('.pb-fund-value', (node: any) => node.textContent)).toMatch(/^\$[\d.,]+[KMB]?$/);
      // Opening QTY controls: PIXL selected, no shares so SELL is disabled.
      expect(await page.$eval('.pb-btn-sell', (node: any) => node.disabled)).toBe(true);
      const start = await page.evaluate(() => {
        const current = (window as any).__pixelBroker.getState();
        return { cash: current.cash, price: current.prices.PIXL, template: current.news.templateId };
      });
      const expectedMax = Math.floor((start.cash + 1e-9) / start.price);
      await page.click('.pb-chip--max');
      expect(await page.$eval('.pb-qty-value', (node: any) => node.textContent)).toBe(String(expectedMax));
      expect(await page.$eval('.pb-btn-buy', (node: any) => node.disabled)).toBe(false);
      await page.click('.pb-btn-buy');
      const afterBuy = await page.evaluate(() => {
        const current = (window as any).__pixelBroker.getState();
        return { cash: current.cash, shares: current.positions.PIXL.shares, trades: current.tradesCount };
      });
      expect(afterBuy.shares).toBe(expectedMax);
      expect(afterBuy.cash).toBeLessThan(start.price);
      expect(afterBuy.trades).toBe(1);
      expect(await page.$eval('.pb-ticker-dot', (node: any) => node.hidden)).toBe(false);
      expect(await page.$eval('.pb-ticker-dot', (node: any) => node.textContent)).toBe(String(expectedMax));
      expect(await page.$$('.pb-holding')).toHaveLength(1);
      expect(await page.$eval('.pb-toast', (node: any) => node.textContent)).toContain(`Bought ${expectedMax} PIXL`);
      expect(await page.$eval('.pb-btn-sell', (node: any) => node.disabled)).toBe(false);

      // Sell everything with ALL.
      await page.click('.pb-chip--all');
      expect(await page.$eval('.pb-qty-value', (node: any) => node.textContent)).toBe(String(expectedMax));
      await page.click('.pb-btn-sell');
      const afterSell = await page.evaluate(() => {
        const current = (window as any).__pixelBroker.getState();
        return { cash: current.cash, shares: current.positions.PIXL.shares, trades: current.tradesCount };
      });
      expect(afterSell.shares).toBe(0);
      expect(afterSell.cash).toBeCloseTo(start.cash, 2);
      expect(afterSell.trades).toBe(2);
      expect(await page.$eval('.pb-toast', (node: any) => node.textContent)).toContain('Sold');
      expect(await page.$eval('.pb-ticker-dot', (node: any) => node.hidden)).toBe(true);
      expect(await page.$eval('.pb-empty', (node: any) => node.textContent)).toContain('All cash for now');

      // Buy one share and ring the bell.
      await page.click('.pb-chip:nth-child(1)');
      await page.click('.pb-btn-buy');
      const beforeClose = await page.evaluate(() => {
        const current = (window as any).__pixelBroker.getState();
        return { cash: current.cash, shares: current.positions.PIXL.shares, template: current.news.templateId };
      });
      await page.click('#pb-bell');
      await page.waitForSelector('dialog.pb-report[open]');
      expect(await page.$eval('dialog.pb-report .pb-dialog-title', (node: any) => node.textContent)).toBe('Closing Bell');
      expect(await page.$eval('dialog.pb-report .pb-dialog-title', (node: any) => node.textContent)).not.toContain('{');
      expect(await page.$eval('dialog.pb-report .pb-dialog-title', (node: any) => node.textContent)).toBeTruthy();
      expect(await page.$$('dialog.pb-report .pb-move')).toHaveLength(5);
      expect(await page.$$('dialog.pb-report .pb-move-reason')).toHaveLength(5);
      const moveReasons = await page.$$eval('dialog.pb-report .pb-move-reason', (nodes: any[]) => nodes.map((node) => node.textContent.trim()));
      expect(moveReasons.every((text: string) => text.length > 0)).toBe(true);
      expect(moveReasons[0]).not.toContain('{');
      expect(await page.$eval('dialog.pb-report .pb-report-btn', (node: any) => node.textContent)).toBe('OPEN DAY 2');
      expect(await page.$eval('dialog.pb-report .pb-dialog-inner', (node: any) => node.textContent)).toContain('CLOSING BELL');
      expect(await page.evaluate(() => (window as any).__pixelBroker.getState().day)).toBe(2);
      await page.click('dialog.pb-report .pb-report-btn');
      await page.waitForFunction(() => !document.querySelector('dialog.pb-report'));
      const dayTwo = await page.evaluate(() => {
        const current = (window as any).__pixelBroker.getState();
        return { day: current.day, cash: current.cash, shares: current.positions.PIXL.shares, template: current.news.templateId, newsDay: current.dayReport.day };
      });
      expect(dayTwo.day).toBe(2);
      expect(dayTwo.cash).toBe(beforeClose.cash);
      expect(dayTwo.shares).toBe(beforeClose.shares);
      expect(dayTwo.template).not.toBe(beforeClose.template);
      expect(dayTwo.newsDay).toBe(1);
      expect(await page.$eval('.pb-bell-sub', (node: any) => node.textContent)).toBe("Today's Morning Wire plays out at the close.");
      // The selected stock now explains the most recent close.
      expect(await page.$eval('.pb-driver-change', (node: any) => node.textContent)).toMatch(/^[+-]?\d/);
      expect((await page.$eval('.pb-driver-reason', (node: any) => node.textContent)).length).toBeGreaterThan(2);
      expect(await page.$eval('.pb-driver', (node: any) => node.getAttribute('aria-label'))).toContain('at last close');
      // Volume, EPS and the 52-week range remain populated on Day 2.
      expect(await page.$$('.pb-fundamentals .pb-fund')).toHaveLength(6);
      expect(await page.$eval('.pb-range', (node: any) => node.getAttribute('aria-label'))).toContain('$');

      // Reload: the home screen offers Continue and restores the exact run.
      await page.reload({ waitUntil: 'networkidle0' });
      await page.waitForSelector('.pb-home');
      expect(await page.$('.pb-continue')).toBeTruthy();
      expect(await page.$eval('.pb-continue', (node: any) => node.textContent)).toContain('Rookie Desk');
      expect(await page.$eval('.pb-continue', (node: any) => node.textContent)).toContain('Day 2 of 12');
      expect(await page.$eval('[data-desk="rookie"] .pb-desk-btn', (node: any) => node.textContent)).toBe('CONTINUE RUN');
      expect(await page.$eval('[data-desk="trader"] .pb-desk-btn', (node: any) => node.disabled)).toBe(true);
      await page.click('.pb-continue .pb-btn-primary');
      await page.waitForSelector('.pb-game');
      const resumed = await page.evaluate(() => {
        const current = (window as any).__pixelBroker.getState();
        return { day: current.day, cash: current.cash, shares: current.positions.PIXL.shares, template: current.news.templateId, selected: document.querySelector('.pb-stock-badge')?.textContent };
      });
      expect(resumed).toEqual({ day: 2, cash: dayTwo.cash, shares: dayTwo.shares, template: dayTwo.template, selected: 'PIXL' });
      // The last close's "why it moved" also survives the reload.
      expect((await page.$eval('.pb-driver-reason', (node: any) => node.textContent)).length).toBeGreaterThan(2);
      expect(errors).toEqual([]);
    } finally {
      await context.close();
    }
  });

  test('a full winning Rookie run unlocks Trader Desk and the abandon dialog protects an active run', async () => {
    const { context, page, errors } = await openPage();
    try {
      await startSeeded(page, 'rookie', 52);
      let finished = false;
      for (let day = 1; day <= 12 && !finished; day += 1) {
        const outcome = await followNewsDay(page);
        expect(outcome.day).toBe(day);
        finished = outcome.finished;
      }
      await page.waitForSelector('.pb-result');
      expect(await page.$eval('.pb-result-title', (node: any) => node.textContent)).toBe('YOU BEAT THE BELL!');
      expect(await page.$$('.pb-result .pb-star.is-on')).toHaveLength(3);
      expect(await page.$eval('.pb-result-worth', (node: any) => node.textContent)).toBe('$1,829.23');
      expect(await page.$eval('.pb-result-banner', (node: any) => node.textContent)).toBe('New desk unlocked: Trader Desk');
      expect(await page.$eval('.pb-result-primary', (node: any) => node.textContent)).toBe('NEXT DESK: Trader Desk');
      expect(await page.$eval('.pb-result-text', (node: any) => node.textContent)).toContain('$1,000.00');
      expect(await page.$eval('.pb-result-text', (node: any) => node.textContent)).toContain('$1,829.23');
      await waitForPaintedCanvas(page, '.pb-result-canvas', { x: 30, y: 20 });
      const finishedState = await page.evaluate(() => ({
        profile: (window as any).__pixelBroker.getProfile(),
        active: (window as any).__pixelBroker.getActiveRun(),
        screen: (window as any).__pixelBroker.app.screen,
        result: (window as any).__pixelBroker.getState().result,
      }));
      expect(finishedState.active).toBeNull();
      expect(finishedState.screen).toBe('result');
      expect(finishedState.result).toMatchObject({ won: true, stars: 3, finalNetWorth: 1829.23, trades: 17 });
      expect(finishedState.profile.desks.rookie).toMatchObject({ wins: 1, runs: 1, bestStars: 3, bestNetWorth: 1829.23 });

      // Next desk starts Trader Desk with its own cash, goal and calendar.
      await page.click('.pb-result-primary');
      await page.waitForSelector('.pb-game');
      const trader = await page.evaluate(() => {
        const current = (window as any).__pixelBroker.getState();
        return { scenario: current.scenarioId, day: current.day, days: current.days, cash: current.cash, goal: current.goal };
      });
      expect(trader).toEqual({ scenario: 'trader', day: 1, days: 20, cash: 2000, goal: 3600 });

      // Home shows progress and a continue strip for the active Trader run.
      await page.click('.pb-topbar-brand');
      await page.waitForSelector('.pb-home');
      expect(await page.$eval('.pb-continue', (node: any) => node.textContent)).toContain('Trader Desk');
      expect(await page.$eval('[data-desk="rookie"]', (node: any) => node.textContent)).toContain('BEST $1,829.23');
      expect(await page.$$('[data-desk="rookie"] .pb-star.is-on')).toHaveLength(3);
      expect(await page.$eval('[data-desk="rookie"] .pb-desk-btn', (node: any) => node.textContent)).toBe('PLAY AGAIN');
      expect(await page.$eval('[data-desk="trader"] .pb-desk-btn', (node: any) => node.textContent)).toBe('CONTINUE RUN');
      expect(await page.$eval('[data-desk="trader"] .pb-desk-btn', (node: any) => node.disabled)).toBe(false);
      expect(await page.$eval('[data-desk="tycoon"] .pb-desk-btn', (node: any) => node.disabled)).toBe(true);

      // Clicking Rookie while Trader is active asks before abandoning.
      await page.click('[data-desk="rookie"] .pb-desk-btn');
      await page.waitForSelector('dialog.pb-confirm[open]');
      expect(await page.$eval('dialog.pb-confirm .pb-dialog-title', (node: any) => node.textContent)).toBe('Abandon this run?');
      expect(await page.$eval('dialog.pb-confirm', (node: any) => node.textContent)).toContain('Trader Desk');
      await page.click('dialog.pb-confirm .pb-btn-secondary');
      await page.waitForFunction(() => !document.querySelector('dialog.pb-confirm'));
      expect(await page.evaluate(() => (window as any).__pixelBroker.getActiveRun()?.scenarioId)).toBe('trader');
      expect(await page.$eval('.pb-continue', (node: any) => node.textContent)).toContain('Trader Desk');

      // Confirming abandon starts a fresh Rookie run but keeps the profile records.
      await page.click('[data-desk="rookie"] .pb-desk-btn');
      await page.waitForSelector('dialog.pb-confirm[open]');
      await page.click('dialog.pb-confirm .pb-btn-danger');
      await page.waitForSelector('.pb-game');
      const fresh = await page.evaluate(() => {
        const current = (window as any).__pixelBroker.getState();
        return { scenario: current.scenarioId, day: current.day, cash: current.cash, active: (window as any).__pixelBroker.getActiveRun()?.scenarioId, profile: (window as any).__pixelBroker.getProfile() };
      });
      expect(fresh.scenario).toBe('rookie');
      expect(fresh.day).toBe(1);
      expect(fresh.cash).toBe(1000);
      expect(fresh.active).toBe('rookie');
      expect(fresh.profile.desks.rookie.bestStars).toBe(3);
      expect(fresh.profile.desks.trader?.runs ?? 0).toBe(0);
      expect(errors).toEqual([]);
    } finally {
      await context.close();
    }
  });

  test('a losing run shows the losing result, does not unlock and can replay', async () => {
    const { context, page, errors } = await openPage();
    try {
      await startSeeded(page, 'rookie', 12345);
      let finished = false;
      for (let day = 1; day <= 12 && !finished; day += 1) {
        await page.click('#pb-bell');
        await page.waitForSelector('dialog.pb-report[open]');
        finished = await page.evaluate(() => (window as any).__pixelBroker.getState().status !== 'playing');
        await page.click('.pb-report-btn');
        if (finished) await page.waitForSelector('.pb-result');
      }
      expect(finished).toBe(true);
      expect(await page.$eval('.pb-result-title', (node: any) => node.textContent)).toBe('OUT OF TIME!');
      expect(await page.$$('.pb-result .pb-star.is-on')).toHaveLength(0);
      expect(await page.$eval('.pb-result-primary', (node: any) => node.textContent)).toBe('PLAY AGAIN');
      expect(await page.$('.pb-result-banner')).toBeNull();
      expect(await page.$eval('.pb-result-worth', (node: any) => node.textContent)).toBe('$1,000.00');
      const lost = await page.evaluate(() => ({
        profile: (window as any).__pixelBroker.getProfile(),
        active: (window as any).__pixelBroker.getActiveRun(),
        result: (window as any).__pixelBroker.getState().result,
      }));
      expect(lost.result).toMatchObject({ won: false, stars: 0, finalNetWorth: 1000, trades: 0 });
      expect(lost.profile.desks.rookie).toMatchObject({ wins: 0, runs: 1, bestStars: 0, bestNetWorth: 1000 });
      expect(lost.active).toBeNull();

      // Replay starts a fresh Rookie run immediately (no intro dialog again).
      await page.click('.pb-result-primary');
      await page.waitForSelector('.pb-game');
      const replay = await page.evaluate(() => {
        const current = (window as any).__pixelBroker.getState();
        return { scenario: current.scenarioId, day: current.day, status: current.status, runs: (window as any).__pixelBroker.getProfile().desks.rookie.runs };
      });
      expect(replay).toEqual({ scenario: 'rookie', day: 1, status: 'playing', runs: 1 });
      expect(errors).toEqual([]);
    } finally {
      await context.close();
    }
  });

  test('all eleven locales fit a phone screen and keep their language, direction and currency isolated', async () => {
    const cases = [
      ['en-US', 'en'],
      ['ko-KR', 'ko'],
      ['ja-JP', 'ja'],
      ['zh-CN', 'zh-Hans'],
      ['zh-TW', 'zh-Hant'],
      ['fr-FR', 'fr'],
      ['es-ES', 'es'],
      ['pt-BR', 'pt-BR'],
      ['ru-RU', 'ru'],
      ['nl-NL', 'nl'],
      ['ar-SA', 'ar'],
    ];
    for (const [locale, code] of cases) {
      const { context, page, errors } = await openPage({ locale });
      try {
        expect(await page.evaluate(() => document.title)).toBe(manifest.name[code]);
        expect(await page.evaluate(() => document.documentElement.lang)).toBe(code);
        if (code === 'ar') expect(await page.evaluate(() => document.documentElement.dir)).toBe('rtl');
        const homeWidth = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }));
        expect(homeWidth.sw).toBeLessThanOrEqual(homeWidth.cw);
        await startSeeded(page, 'rookie', 52);
        const box = await metrics(page);
        expect(box.scrollWidth).toBeLessThanOrEqual(box.innerWidth);
        expect(box.order.bottom).toBeLessThan(box.bell.top);
        expect(box.scrollWidth).toBeLessThanOrEqual(box.clientWidth);
        await waitForPaintedCanvas(page, '.pb-scene-canvas', { x: 30, y: 30 });
        // The buy button always shows a dollar amount, even in RTL Arabic.
        expect(await page.$eval('.pb-btn-buy', (node: any) => node.textContent)).toContain('$');
        if (code === 'ar') {
          const buyText = await page.$eval('.pb-btn-buy', (node: any) => node.textContent);
          // Bidi isolates keep the symbol before the amount inside the Arabic button.
          expect(buyText.indexOf('$')).toBeLessThan(buyText.search(/\d/));
        }
        expect(errors).toEqual([]);
      } finally {
        await context.close();
      }
    }
  });

  test('desktop shows a two-column desk and three-across home cards', async () => {
    const { context, page, errors } = await openPage({ width: 1280, height: 900, mobile: false });
    try {
      const deskRects = await page.evaluate(() => [...document.querySelectorAll('.pb-desk')].map((node) => {
        const box = (node as HTMLElement).getBoundingClientRect();
        return { top: Math.round(box.top), left: Math.round(box.left), width: Math.round(box.width) };
      }));
      expect(deskRects).toHaveLength(3);
      expect(deskRects[0].top).toBe(deskRects[1].top);
      expect(deskRects[1].top).toBe(deskRects[2].top);
      expect(deskRects[0].left).toBeLessThan(deskRects[1].left);
      expect(deskRects[1].left).toBeLessThan(deskRects[2].left);

      await startSeeded(page, 'rookie', 52);
      const box = await metrics(page);
      expect(box.scrollWidth).toBeLessThanOrEqual(box.innerWidth);
      expect(box.stock.left).toBeGreaterThan(box.scene.right);
      expect(box.chart.top).toBeLessThan(box.order.top);
      expect(box.bell.bottom).toBeLessThanOrEqual(900);
      expect(box.order.bottom).toBeLessThan(box.bell.top);
      expect(errors).toEqual([]);
    } finally {
      await context.close();
    }
  });
});
