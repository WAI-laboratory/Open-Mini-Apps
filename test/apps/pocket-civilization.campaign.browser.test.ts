export {};
/**
 * Browser flows for the turn-based campaign screen. Opt-in:
 * MINIAPPS_BROWSER=1 npx jest --watchman=false test/apps/pocket-civilization.campaign.browser.test.ts
 */
const run = process.env.MINIAPPS_BROWSER ? describe : describe.skip;

function parseCssColor(value: string) {
  const match = value.match(/rgba?\(([^)]+)\)/);
  const parts = (match ? match[1] : '0,0,0').split(',').map((part) => Number(part.trim()));
  return { r: parts[0] || 0, g: parts[1] || 0, b: parts[2] || 0, a: parts.length > 3 ? parts[3] : 1 };
}

function contrastRatio(foreground: string, background: string) {
  const lum = (color: string) => {
    const { r, g, b } = parseCssColor(color);
    const channel = (value: number) => {
      const n = value / 255;
      return n <= 0.03928 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4;
    };
    return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
  };
  const a = lum(foreground);
  const b = lum(background);
  const hi = Math.max(a, b);
  const lo = Math.min(a, b);
  return (hi + 0.05) / (lo + 0.05);
}

run('Pocket Civilization campaign screen', () => {
  jest.setTimeout(120000);
  const { createServer } = require('../../tools/preview');
  let browser: any;
  let server: any;
  let url: string;
  const contexts: any[] = [];
  const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

  beforeAll(async () => {
    const puppeteer = require('puppeteer');
    browser = await puppeteer.launch({ headless: true });
    server = createServer('pocket-civilization');
    await new Promise((resolve) => server.listen(0, resolve));
    url = `http://localhost:${server.address().port}/`;
  });

  afterAll(async () => {
    await browser?.close();
    server?.close();
  });

  afterEach(async () => {
    const pending = contexts.splice(0);
    await Promise.all(pending.map(async (context) => {
      try { await context.close(); } catch { /* already closed */ }
    }));
  });

  async function waitForApp(page: any) {
    await page.waitForFunction(() => Boolean((window as any).__pocketCivilization?.getWorld?.()), { timeout: 60000 });
    await wait(120);
  }

  async function openCampaignPage({
    width = 390,
    height = 844,
    locale = 'en-US',
    scheme = 'light',
    reduceMotion = false,
  }: { width?: number; height?: number; locale?: string; scheme?: string; reduceMotion?: boolean } = {}) {
    const context = await browser.createBrowserContext();
    contexts.push(context);
    const page = await context.newPage();
    const errors: string[] = [];
    page.on('pageerror', (error: Error) => errors.push(error.message));
    page.on('console', (message: any) => message.type() === 'error' && errors.push(message.text()));
    await page.evaluateOnNewDocument((loc: string) => {
      Object.defineProperty(navigator, 'language', { get: () => loc });
      Object.defineProperty(navigator, 'languages', { get: () => [loc] });
    }, locale);
    await page.setViewport({ width, height, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    await page.emulateMediaFeatures([
      { name: 'prefers-color-scheme', value: scheme },
      { name: 'prefers-reduced-motion', value: reduceMotion ? 'reduce' : 'no-preference' },
    ]);
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await waitForApp(page);
    return { page, errors };
  }

  async function tapWorld(page: any, wx: number, wy: number) {
    const point = await page.evaluate(([x, y]: [number, number]) => (window as any).__pocketCivilization.worldToScreen(x, y), [wx, wy]);
    await page.mouse.click(point.x, point.y);
  }

  async function reloadPage(page: any) {
    await page.reload({ waitUntil: 'domcontentloaded', timeout: 60000 });
    await waitForApp(page);
  }

  async function gotoApp(page: any) {
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await waitForApp(page);
    if ((page as any).__faviconHandler) {
      page.off('request', (page as any).__faviconHandler);
      (page as any).__faviconHandler = null;
      await page.setRequestInterception(false);
    }
  }

  async function openStorageEditor(page: any) {
    // A same-origin JSON page has no app pagehide autosave, so edge-case slots can be staged safely.
    // The bare JSON document makes Chromium ask for /favicon.ico; answer it so the console stays clean.
    const handler = (request: any) => {
      if (request.url().endsWith('/favicon.ico')) request.respond({ status: 204, contentType: 'text/plain', body: '' });
      else request.continue();
    };
    (page as any).__faviconHandler = handler;
    await page.setRequestInterception(true);
    page.on('request', handler);
    await page.goto(`${url}miniapp.json`, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await wait(300);
  }

  async function editStorage(page: any, code: string) {
    await page.evaluate(`(async () => {
      const storeMod = await import('./kit/store.js');
      const store = await storeMod.openStore({ schema: 2, keys: ['settings', 'worlds', 'autosave', 'campaignAutosave'] });
      ${code}
      store.close();
    })()`);
    await wait(120);
  }

  async function readStorage(page: any) {
    return page.evaluate(`(async () => {
      const storeMod = await import('./kit/store.js');
      const store = await storeMod.openStore({ schema: 2, keys: ['settings', 'worlds', 'autosave', 'campaignAutosave'] });
      const out = {
        hasAutosave: Boolean(await store.get('autosave')),
        hasCampaign: Boolean(await store.get('campaignAutosave')),
        settings: (await store.get('settings')) || {},
      };
      store.close();
      return out;
    })()`);
  }

  async function readStorageFromApp(page: any) {
    return page.evaluate(`(async () => {
      const storeMod = await import('./kit/store.js');
      const store = await storeMod.openStore({ schema: 2, keys: ['settings', 'worlds', 'autosave', 'campaignAutosave'] });
      const out = {
        hasAutosave: Boolean(await store.get('autosave')),
        hasCampaign: Boolean(await store.get('campaignAutosave')),
        settings: (await store.get('settings')) || {},
      };
      store.close();
      return out;
    })()`);
  }

  async function setCampaign(page: any, seed = 'B-TEST') {
    await page.evaluate((value: string) => {
      (window as any).__pocketCivilization.campaign({
        seed: value, size: 128, type: 'continents', rivals: 2, name: 'Aurelia',
      });
    }, seed);
    await wait(250);
  }

  /** First run opens the nation picker; this starts with the nation given, or closes it. */
  async function leavePicker(page: any, nation: string | null = null) {
    await page.waitForSelector('.pc-nation-grid');
    if (nation) {
      await page.click(`[data-nation="${nation}"]`);
      await page.click('.pc-sheet-footer .primary');
    } else {
      await page.keyboard.press('Escape');
    }
    await page.waitForFunction(() => !document.querySelector('.pc-sheet'), { timeout: 20000 });
  }

  async function chooseResearchByTab(page: any) {
    await page.click('[data-tab="research"]');
    await page.waitForSelector('.pc-camp-research-row');
    const chosen = await page.evaluate(() => {
      const row = document.querySelector('.pc-camp-research-row .pc-camp-badge.rec')?.closest('button') as HTMLElement | null
        || document.querySelector('.pc-camp-research-row') as HTMLElement | null;
      if (!row) throw new Error('No research row');
      const key = row.dataset.tech || '';
      row.click();
      return key;
    });
    await page.waitForFunction(() => !document.querySelector('.pc-sheet'));
    return chosen;
  }

  async function openProductionThroughCities(page: any) {
    await page.click('[data-tab="cities"]');
    await page.waitForSelector('.pc-camp-prod-row, .pc-camp-city-row');
    if (await page.$('.pc-camp-city-row')) {
      await page.click('.pc-camp-city-row');
      await page.waitForSelector('.pc-camp-prod-row');
    }
  }

  async function chooseProductionByTab(page: any) {
    await openProductionThroughCities(page);
    const chosen = await page.evaluate(() => {
      const row = document.querySelector('.pc-camp-prod-row .pc-camp-badge.rec')?.closest('button') as HTMLElement | null
        || document.querySelector('.pc-camp-prod-row:not([disabled])') as HTMLElement | null;
      if (!row) throw new Error('No production row');
      const item = row.dataset.item || '';
      row.click();
      return item;
    });
    await page.waitForFunction(() => !document.querySelector('.pc-sheet'));
    return chosen;
  }

  async function settleUnitsForTurn(page: any) {
    for (let i = 0; i < 16; i += 1) {
      const state = await page.evaluate(() => {
        const button = document.querySelector('.pc-camp-action') as HTMLButtonElement | null;
        return button ? { mode: button.dataset.mode || '', disabled: button.disabled } : null;
      });
      if (!state || state.mode !== 'unit' || state.disabled) return;
      // One press gives the order named on the button.
      await page.click('.pc-camp-action');
      await wait(90);
    }
  }

  async function meetRivals(page: any) {
    await page.evaluate(`(async () => {
      const w = window.__pocketCivilization.getWorld();
      const fog = await import('./engine/fog.js');
      const state = await import('./engine/campaign-state.js');
      const player = state.playerKingdom(w);
      for (const kingdom of w.kingdoms) {
        if (!kingdom || !kingdom.active || kingdom.id === player.id) continue;
        const capital = w.maps.settlements.get(kingdom.capitalId);
        if (capital) fog.revealAround(w, capital.x, capital.y, 3);
      }
      fog.refreshVision(w);
    })()`);
    await wait(140);
  }

  async function actionState(page: any) {
    return page.evaluate(() => {
      const button = document.querySelector('.pc-camp-action') as HTMLButtonElement;
      return {
        text: (button.textContent || '').trim(),
        mode: button.dataset.mode,
        disabled: button.disabled,
        live: button.querySelector('[aria-live]')?.getAttribute('aria-live') || '',
        icon: Boolean(button.querySelector('.pc-camp-action-icon svg')),
        background: getComputedStyle(button).backgroundColor,
        color: getComputedStyle(button).color,
      };
    });
  }

  async function collectMetrics(page: any) {
    return page.evaluate(() => {
      const isVisible = (el: Element) => {
        const style = getComputedStyle(el);
        if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0) return false;
        const rect = el.getBoundingClientRect();
        return rect.width > 0 && rect.height > 0;
      };
      const smallButtons: any[] = [];
      const smallFonts: any[] = [];
      const clipped: any[] = [];
      for (const el of document.querySelectorAll('.pc-stage *, .pc-sheet *')) {
        if (!isVisible(el)) continue;
        const tag = el.tagName.toLowerCase();
        if (['script', 'style', 'svg', 'path', 'canvas'].includes(tag)) continue;
        if (el.closest('.pc-sr-only, [hidden]')) continue;
        const rect = el.getBoundingClientRect();
        if (tag === 'button' || tag === 'input' || tag === 'select') {
          let touchHeight = rect.height;
          if (el.classList.contains('pc-camp-chip')) {
            if (!document.querySelector('.pc-sheet')) {
              const cx = rect.left + rect.width / 2;
              let minY = null;
              let maxY = null;
              for (let y = Math.floor(rect.top - 12); y <= Math.ceil(rect.bottom + 12); y += 1) {
                const hit = document.elementFromPoint(cx, y);
                if (hit === el || el.contains(hit as Node)) {
                  if (minY == null) minY = y;
                  maxY = y;
                }
              }
              touchHeight = minY == null ? 0 : (maxY as number) - minY + 1;
            } else {
              // A modal sheet covers the stage, so hit-testing the chip behind it always misses.
              // The compact getComputedStyle() bounds of its extended touch target still apply.
              const after = getComputedStyle(el, '::after');
              const top = parseFloat(after.top) || 0;
              const bottom = parseFloat(after.bottom) || 0;
              touchHeight = rect.height + Math.abs(Math.min(0, top)) + Math.abs(Math.min(0, bottom));
            }
          }
          if (rect.width < 43.5 || touchHeight < 43.5) {
            smallButtons.push({ cls: String(el.className).slice(0, 60), text: (el.textContent || '').trim().slice(0, 30), w: rect.width, h: rect.height, touchHeight });
          }
        }
        let hasText = false;
        for (const child of el.childNodes) if (child.nodeType === 3 && child.textContent.trim()) hasText = true;
        if (hasText) {
          const size = parseFloat(getComputedStyle(el).fontSize);
          if (size < 10.95) {
            smallFonts.push({ cls: String(el.className).slice(0, 60), text: (el.textContent || '').trim().slice(0, 30), size });
          }
        }
        if (rect.right > innerWidth + 0.7 || rect.left < -0.7) {
          clipped.push({ cls: String(el.className).slice(0, 60), left: Math.round(rect.left), right: Math.round(rect.right) });
        }
      }
      const top = document.querySelector('.pc-top')!.getBoundingClientRect();
      const bottom = document.querySelector('.pc-bottom')!.getBoundingClientRect();
      return {
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth,
        innerHeight,
        gap: bottom.top - top.bottom,
        smallButtons,
        smallFonts,
        clipped: clipped.slice(0, 8),
      };
    });
  }

  test('a first run starts in lead mode; tabs choose research and production, then Next turn reaches turn 2', async () => {
    const { page, errors } = await openCampaignPage();
    await leavePicker(page, 'egypt');
    const initial = await page.evaluate(() => {
      const world = (window as any).__pocketCivilization.getWorld();
      return {
        mode: world.mode,
        turn: world.campaign?.turn,
        guide: document.querySelector('.pc-camp-guide p')?.textContent || '',
        guideHidden: (document.querySelector('.pc-camp-guide') as HTMLElement)?.hidden,
      };
    });
    expect(initial.mode).toBe('lead');
    expect(initial.turn).toBe(1);
    expect(initial.guideHidden).toBe(false);
    expect(initial.guide).toContain('Start with research.');
    const start = await actionState(page);
    expect(start.text).toBe('Choose research');
    expect(start.mode).toBe('research');
    expect(start.disabled).toBe(false);
    expect(start.live).toBe('polite');
    expect(start.icon).toBe(true);

    const researchKey = await chooseResearchByTab(page);
    expect(researchKey).toBeTruthy();
    const afterResearch = await actionState(page);
    expect(afterResearch.mode).toBe('production');
    expect(afterResearch.text).toContain('Choose production');

    const productionItem = await chooseProductionByTab(page);
    expect(productionItem).toBeTruthy();
    const afterProduction = await actionState(page);
    expect(afterProduction.mode).toBe('unit');
    expect(afterProduction.text).toBe('Send scout exploring');
    await settleUnitsForTurn(page);
    const ready = await actionState(page);
    expect(ready.mode).toBe('next');
    expect(ready.text).toBe('Next turn');
    expect(ready.background).toBe(start.background);
    expect(ready.background).not.toBe('rgba(0, 0, 0, 0)');

    await page.click('.pc-camp-action');
    await page.waitForFunction(() => {
      const world = (window as any).__pocketCivilization.getWorld();
      const button = document.querySelector('.pc-camp-action') as HTMLButtonElement;
      return world.campaign.turn === 2 && !button.disabled;
    }, { timeout: 10000 });
    const after = await page.evaluate(() => {
      const world = (window as any).__pocketCivilization.getWorld();
      return {
        turn: world.campaign.turn,
        tick: world.tick,
        research: world.campaign.research,
        production: world.campaign.production,
      };
    });
    expect(after.turn).toBe(2);
    expect(after.tick).toBe(90);
    expect(after.research).toBe(researchKey);
    expect(Object.values(after.production).some((entry: any) => entry.item === productionItem)).toBe(true);
    // Exploring and defending carry on, so nothing asks for an order again.
    const next = await actionState(page);
    expect(next.mode).toBe('next');
    expect(next.text).toBe('Next turn');
    expect(errors).toEqual([]);
  });

  test('reloading while the first nation picker is open asks again, and a choice is kept', async () => {
    const { page, errors } = await openCampaignPage();
    await page.waitForSelector('.pc-nation-grid');
    await wait(1800); // Past the first autosave.
    await gotoApp(page);
    await page.waitForSelector('.pc-nation-grid');
    await leavePicker(page, 'greece');
    await wait(500);
    await gotoApp(page);
    await wait(300);
    expect(await page.$('.pc-nation-grid')).toBeNull();
    expect(await page.$eval('.pc-camp-name', (node: Element) => node.textContent)).toBe('Greece');
    expect(errors).toEqual([]);
  }, 60000);

  test('first-turn tips appear once per step, survive a reload, and can be turned off', async () => {
    const { page, errors } = await openCampaignPage();
    await leavePicker(page, 'egypt');
    const guide = () => page.$eval('.pc-camp-guide', (node: Element) => ((node as HTMLElement).hidden ? '' : node.querySelector('p')?.textContent || ''));
    expect(await guide()).toContain('Start with research.');
    await chooseResearchByTab(page);
    expect(await guide()).toContain('what your city makes');
    await chooseProductionByTab(page);
    expect(await guide()).toContain('Send it once');
    await settleUnitsForTurn(page);
    expect(await guide()).toContain('End the turn');
    await page.click('.pc-camp-action');
    await page.waitForFunction(() => (window as any).__pocketCivilization.getWorld().campaign.turn === 2, { timeout: 10000 });
    await wait(900); // Settings are saved shortly after a change.
    await gotoApp(page);
    await wait(300);
    expect(await guide()).toBe('');
    await setCampaign(page, 'G-GUIDE');
    expect(await guide()).toBe('');
    // Help can bring the tips back, and one press turns them off.
    await page.click('.pc-menu');
    await page.evaluate(() => ([...document.querySelectorAll('.pc-menu-row')]
      .find((node) => (node.textContent || '').includes('How to play')) as HTMLElement).click());
    await page.waitForSelector('.pc-turn-order');
    await page.click('.pc-sheet-footer .secondary');
    expect(await guide()).toContain('Start with research.');
    await page.click('.pc-camp-guide-off');
    expect(await guide()).toBe('');
    await chooseResearchByTab(page);
    expect(await guide()).toBe('');
    expect(errors).toEqual([]);
  }, 60000);

  test('a failed save says so and saves again on request', async () => {
    const { page } = await openCampaignPage();
    await setCampaign(page, 'G-SAVE');
    await page.evaluate(() => {
      const w = window as any;
      w.__put = IDBObjectStore.prototype.put;
      IDBObjectStore.prototype.put = () => { throw new DOMException('full', 'QuotaExceededError'); };
    });
    await page.evaluate(() => (window as any).__pocketCivilization.endTurn());
    await page.waitForFunction(() => !(document.querySelector('.pc-camp-save-error') as HTMLElement).hidden);
    expect(await page.$eval('.pc-camp-save-error', (node: Element) => node.textContent)).toContain('out of space');
    await page.evaluate(() => { IDBObjectStore.prototype.put = (window as any).__put; });
    await page.click('.pc-camp-save-error button');
    await page.waitForFunction(() => (document.querySelector('.pc-camp-save-error') as HTMLElement).hidden);
    expect((await readStorageFromApp(page)).hasCampaign).toBe(true);
  }, 60000);

  test('five presses while a turn runs advance once and the world stays still afterwards', async () => {
    const { page, errors } = await openCampaignPage();
    await setCampaign(page, 'B-CLICKS');
    await chooseResearchByTab(page);
    await chooseProductionByTab(page);
    await settleUnitsForTurn(page);
    const during = await page.evaluate(() => {
      const pc = (window as any).__pocketCivilization;
      const button = document.querySelector('.pc-camp-action') as HTMLButtonElement;
      const presses = [];
      for (let i = 0; i < 5; i += 1) {
        button.click();
        presses.push({ text: button.textContent.trim(), disabled: button.disabled });
      }
      return { presses, turn: pc.getWorld().campaign.turn };
    });
    expect(during.turn).toBe(1);
    expect(during.presses[0].text).toContain('Turn in progress');
    expect(during.presses.every((press: any) => press.disabled)).toBe(true);
    await page.waitForFunction(() => (window as any).__pocketCivilization.getWorld().campaign.turn === 2, { timeout: 10000 });
    const settled = await page.evaluate(() => {
      const world = (window as any).__pocketCivilization.getWorld();
      return { turn: world.campaign.turn, tick: world.tick };
    });
    expect(settled).toEqual({ turn: 2, tick: 90 });
    await wait(3100);
    const later = await page.evaluate(() => {
      const world = (window as any).__pocketCivilization.getWorld();
      return { turn: world.campaign.turn, tick: world.tick };
    });
    expect(later).toEqual({ turn: 2, tick: 90 });
    expect(errors).toEqual([]);
  });

  test('reload keeps turn, research and production; hiding mid-turn finishes and saves the next turn', async () => {
    const { page, errors } = await openCampaignPage();
    await setCampaign(page, 'B-RELOAD');
    const researchKey = await chooseResearchByTab(page);
    const productionItem = await chooseProductionByTab(page);
    await settleUnitsForTurn(page);
    await page.click('.pc-camp-action');
    await page.waitForFunction(() => {
      const world = (window as any).__pocketCivilization.getWorld();
      const button = document.querySelector('.pc-camp-action') as HTMLButtonElement;
      return world.campaign.turn === 2 && !button.disabled;
    }, { timeout: 10000 });
    await wait(600);
    await reloadPage(page);
    const restored = await page.evaluate(() => {
      const world = (window as any).__pocketCivilization.getWorld();
      return {
        mode: world.mode,
        turn: world.campaign?.turn,
        research: world.campaign?.research,
        production: world.campaign?.production,
        campaignVisible: !(document.querySelector('.pc-camp-bottom') as HTMLElement).hidden,
      };
    });
    expect(restored.mode).toBe('lead');
    expect(restored.turn).toBe(2);
    expect(restored.research).toBe(researchKey);
    expect(Object.values(restored.production).some((entry: any) => entry.item === productionItem)).toBe(true);
    expect(restored.campaignVisible).toBe(true);

    // A second fresh campaign: hide the tab while the turn is computing.
    await page.evaluate(() => { (window as any).__pocketCivilization.campaign({ seed: 'B-HIDE', name: 'Aurelia' }); });
    await wait(250);
    await chooseResearchByTab(page);
    await chooseProductionByTab(page);
    await settleUnitsForTurn(page);
    await page.click('.pc-camp-action');
    await wait(120);
    const mid = await page.evaluate(() => {
      const world = (window as any).__pocketCivilization.getWorld();
      return { turn: world.campaign.turn, tick: world.tick };
    });
    expect(mid.turn).toBe(1);
    expect(mid.tick).toBeLessThan(90);
    await page.evaluate(() => {
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await page.waitForFunction(() => (window as any).__pocketCivilization.getWorld().campaign.turn === 2, { timeout: 5000 });
    await wait(500);
    await reloadPage(page);
    const afterHide = await page.evaluate(() => {
      const world = (window as any).__pocketCivilization.getWorld();
      return { mode: world.mode, turn: world.campaign?.turn, tick: world.tick };
    });
    expect(afterHide).toEqual({ mode: 'lead', turn: 2, tick: 90 });
    expect(errors).toEqual([]);
  });

  test('an autosaved sandbox world opens as sandbox, and starting a scenario brings back the dock and speed bar', async () => {
    const { page, errors } = await openCampaignPage();
    await page.evaluate(() => { (window as any).__pocketCivilization.scenario('first-civilization'); });
    await wait(500);
    const sandbox = await page.evaluate(() => {
      const visible = (selector: string) => {
        const el = document.querySelector(selector) as HTMLElement | null;
        if (!el) return false;
        const rect = el.getBoundingClientRect();
        const style = getComputedStyle(el);
        return el.hidden === false && style.display !== 'none' && rect.height > 0;
      };
      return {
        mode: (window as any).__pocketCivilization.getWorld().mode,
        lead: document.querySelector('.pc-stage')!.classList.contains('pc-lead'),
        dock: visible('.pc-dock'),
        simbar: visible('.pc-simbar'),
        campaign: visible('.pc-camp-bottom'),
      };
    });
    expect(sandbox.mode).not.toBe('lead');
    expect(sandbox.lead).toBe(false);
    expect(sandbox.dock).toBe(true);
    expect(sandbox.simbar).toBe(true);
    expect(sandbox.campaign).toBe(false);
    await reloadPage(page);
    const reopened = await page.evaluate(() => {
      const visible = (selector: string) => {
        const el = document.querySelector(selector) as HTMLElement | null;
        if (!el) return false;
        const rect = el.getBoundingClientRect();
        const style = getComputedStyle(el);
        return el.hidden === false && style.display !== 'none' && rect.height > 0;
      };
      const world = (window as any).__pocketCivilization.getWorld();
      return { mode: world.mode, lead: document.querySelector('.pc-stage')!.classList.contains('pc-lead'), dock: visible('.pc-dock'), simbar: visible('.pc-simbar') };
    });
    expect(reopened.mode).not.toBe('lead');
    expect(reopened.lead).toBe(false);
    expect(reopened.dock).toBe(true);
    expect(reopened.simbar).toBe(true);

    // Back to campaign, then start a scenario from the menu.
    await page.evaluate(() => { (window as any).__pocketCivilization.campaign({ seed: 'B-SCENARIO' }); });
    await wait(250);
    expect(await page.evaluate(() => document.querySelector('.pc-stage')!.classList.contains('pc-lead'))).toBe(true);
    await page.click('.pc-icon-btn.pc-menu');
    await page.waitForSelector('.pc-menu-row');
    await page.evaluate(() => {
      const row = [...document.querySelectorAll('.pc-menu-row')].find((node) => (node.textContent || '').includes('Scenarios')) as HTMLElement | undefined;
      if (!row) throw new Error('Missing Scenarios row');
      row.click();
    });
    await page.waitForSelector('.pc-scenario .pc-button');
    await page.click('.pc-scenario .pc-button');
    await page.waitForFunction(() => (window as any).__pocketCivilization.getWorld().mode !== 'lead', { timeout: 15000 });
    await wait(300);
    const back = await page.evaluate(() => {
      const visible = (selector: string) => {
        const el = document.querySelector(selector) as HTMLElement | null;
        if (!el) return false;
        const rect = el.getBoundingClientRect();
        const style = getComputedStyle(el);
        return el.hidden === false && style.display !== 'none' && rect.height > 0;
      };
      return {
        lead: document.querySelector('.pc-stage')!.classList.contains('pc-lead'),
        dock: visible('.pc-dock'),
        simbar: visible('.pc-simbar'),
        campaign: visible('.pc-camp-bottom'),
      };
    });
    expect(back.lead).toBe(false);
    expect(back.dock).toBe(true);
    expect(back.simbar).toBe(true);
    expect(back.campaign).toBe(false);
    expect(errors).toEqual([]);
  });

  test('war declaration needs two presses and disabled diplomacy actions show their reasons', async () => {
    const { page, errors } = await openCampaignPage();
    await setCampaign(page, 'B-DIPLO');
    await meetRivals(page);
    await page.click('[data-tab="diplomacy"]');
    await page.waitForSelector('.pc-camp-rival');
    const before = await page.evaluate(() => {
      const disabled = [...document.querySelectorAll('.pc-camp-dip-btn[disabled]')];
      const reasonVisible = disabled.length > 0 && disabled.every((button) => {
        const small = button.querySelector('small');
        return Boolean(small && (small.textContent || '').trim().length > 2);
      });
      const card = document.querySelector('.pc-camp-rival') as HTMLElement;
      const cardRect = card.getBoundingClientRect();
      const war = card.querySelector('[data-dip-action="war"]') as HTMLElement;
      const trade = card.querySelector('[data-dip-action="trade"]') as HTMLElement;
      const alliance = card.querySelector('[data-dip-action="alliance"]') as HTMLElement;
      const actions = [...card.querySelectorAll('[data-dip-action]')].map((node) => (node as HTMLElement).dataset.dipAction);
      return {
        kingdom: Number(card.dataset.kingdom),
        reasonVisible,
        disabledCount: disabled.length,
        actions,
        header: card.querySelector('.pc-camp-rival-text small')?.textContent || '',
        tradeReason: trade?.querySelector('small')?.textContent || '',
        allianceReason: alliance?.querySelector('small')?.textContent || '',
        warFullRow: war.getBoundingClientRect().width > cardRect.width * 0.7,
      };
    });
    expect(before.disabledCount).toBeGreaterThan(0);
    expect(before.reasonVisible).toBe(true);
    expect(before.actions).toEqual(['gift', 'trade', 'alliance', 'war']);
    expect(before.header).toContain('Relation 0');
    expect(before.header).not.toContain('Score');
    expect(before.tradeReason).toBe('Both need a market or harbor');
    expect(before.allianceReason).toBe('Relation 40 needed (now 0)');
    expect(before.warFullRow).toBe(true);

    const warSelector = `.pc-camp-rival[data-kingdom="${before.kingdom}"] [data-dip-action="war"]`;
    await page.click(warSelector);
    await page.waitForSelector('.pc-camp-dip-confirm');
    const stateAfterOne = await page.evaluate((kingdomId: number) => {
      const world = (window as any).__pocketCivilization.getWorld();
      const player = world.kingdoms.find((k: any) => k.id === world.campaign.kingdomId);
      const other = world.kingdoms.find((k: any) => k.id === kingdomId);
      return {
        relation: player.relations[other.id]?.state || 'peace',
        confirmText: document.querySelector('.pc-camp-dip-confirm')?.textContent || '',
      };
    }, before.kingdom);
    expect(stateAfterOne.relation).not.toBe('war');
    expect(stateAfterOne.confirmText).toContain('Declare war');

    await page.click(`.pc-camp-rival[data-kingdom="${before.kingdom}"] [data-dip-action="war"][data-confirm="true"]`);
    await wait(200);
    const stateAfterTwo = await page.evaluate((kingdomId: number) => {
      const world = (window as any).__pocketCivilization.getWorld();
      const player = world.kingdoms.find((k: any) => k.id === world.campaign.kingdomId);
      const other = world.kingdoms.find((k: any) => k.id === kingdomId);
      const card = document.querySelector(`.pc-camp-rival[data-kingdom="${kingdomId}"]`);
      return {
        relation: player.relations[other.id]?.state || 'peace',
        tag: card?.querySelector('.pc-camp-tag.relation')?.textContent || '',
        confirmGone: !document.querySelector('.pc-camp-dip-confirm'),
        actions: [...(card?.querySelectorAll('[data-dip-action]') || [])].map((node) => (node as HTMLElement).dataset.dipAction),
        peaceReason: card?.querySelector('[data-dip-action="peace"] small')?.textContent || '',
      };
    }, before.kingdom);
    expect(stateAfterTwo.relation).toBe('war');
    expect(stateAfterTwo.tag).toContain('War');
    expect(stateAfterTwo.confirmGone).toBe(true);
    expect(stateAfterTwo.actions).toEqual(['gift', 'peace']);
    expect(stateAfterTwo.peaceReason).toContain('4 turns');
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => !document.querySelector('.pc-sheet'));
    const warTab = await page.evaluate(() => document.querySelector('[data-tab="diplomacy"] .pc-camp-tab-status')?.textContent || '');
    expect(warTab).toBe('War 1');
    expect(errors).toEqual([]);
  });

  test('the outcome sheet opens with Continue and New game; continuing still advances turns', async () => {
    const { page, errors } = await openCampaignPage();
    await setCampaign(page, 'B-OUTCOME');
    const outcome = await page.evaluate(async () => {
      const pc = (window as any).__pocketCivilization;
      const world = pc.getWorld();
      world.campaign.turn = 160;
      const result = await pc.endTurn();
      const title = document.querySelector('.pc-sheet-title')?.textContent || '';
      return {
        result: result?.outcome || world.campaign.outcome,
        title,
        continueButton: Boolean(document.querySelector('[data-outcome="continue"]')),
        newButton: Boolean(document.querySelector('[data-outcome="new"]')),
        turn: world.campaign.turn,
      };
    });
    expect(outcome.result).toBeTruthy();
    expect(['Victory', 'Defeat']).toContain(outcome.title);
    expect(outcome.continueButton).toBe(true);
    expect(outcome.newButton).toBe(true);
    expect(outcome.turn).toBe(161);
    await page.click('[data-outcome="continue"]');
    await page.waitForFunction(() => !document.querySelector('.pc-sheet'));
    const next = await page.evaluate(async () => {
      const pc = (window as any).__pocketCivilization;
      const world = pc.getWorld();
      const before = world.campaign.outcome;
      await pc.endTurn();
      return {
        turn: world.campaign.turn,
        sameOutcome: world.campaign.outcome === before,
        sheetOpen: Boolean(document.querySelector('.pc-sheet')),
      };
    });
    expect(next.turn).toBe(162);
    expect(next.sameOutcome).toBe(true);
    expect(next.sheetOpen).toBe(false);
    expect(errors).toEqual([]);
  });

  test('turn reports show at most three notices with +n, fly to a place, and dismiss', async () => {
    const { page, errors } = await openCampaignPage();
    await setCampaign(page, 'B-REPORT');
    await meetRivals(page);
    const events = await page.evaluate(`(async () => {
      const pc = window.__pocketCivilization;
      const world = pc.getWorld();
      const state = await import('./engine/campaign-state.js');
      const history = await import('./engine/history.js');
      const player = state.playerKingdom(world);
      const capital = world.maps.settlements.get(player.capitalId);
      const rivals = world.kingdoms.filter((kingdom) => kingdom.active && kingdom.id !== player.id);
      const add = (key, category, params, severity, dx = 0) => history.recordEvent(world, {
        key, category, params, severity, kingdomId: player.id, settlementId: capital.id, x: capital.x + dx, y: capital.y,
      });
      add('built', 'settlement', { settlement: capital.name, building: 'farm' }, 3);
      add('war', 'war', { a: rivals[0].name, b: rivals[1]?.name || 'others' }, 3, 2);
      add('offer', 'diplomacy', { kingdom: rivals[0].name, kind: 'trade' }, 2, -2);
      add('giftSent', 'diplomacy', { a: player.name, b: rivals[0].name, amount: 20 }, 1, 1);
      add('noSite', 'settlement', { settlement: capital.name, building: 'castle' }, 2, -1);
      const result = await pc.endTurn();
      return { total: (result.items || []).length };
    })()`);
    await page.waitForSelector('.pc-camp-notice');
    const report = await page.evaluate(() => {
      const box = document.querySelector('.pc-camp-notices') as HTMLElement;
      return {
        hidden: box.hidden,
        notices: [...box.querySelectorAll('.pc-camp-notice')].map((node) => (node.textContent || '').trim()),
        more: box.querySelector('.pc-camp-notice-more')?.textContent || '',
        close: Boolean(box.querySelector('.pc-camp-notice-close')),
      };
    });
    expect(report.hidden).toBe(false);
    expect(report.notices).toHaveLength(3);
    expect(report.notices.every((text: string) => text.length > 4)).toBe(true);
    expect(report.more).toMatch(/^\+\d+$/);
    expect(report.close).toBe(true);
    expect(events.total).toBeGreaterThan(3);
    {
      const moreBox = await page.evaluate(() => {
        const more = document.querySelector('.pc-camp-notice-more') as HTMLElement;
        const rect = more.getBoundingClientRect();
        return { h: rect.height, tag: more.tagName };
      });
      expect(moreBox.tag).toBe('BUTTON');
      expect(moreBox.h).toBeGreaterThanOrEqual(43.5);
      await page.click('.pc-camp-notice-more');
      await wait(100);
      const expanded = await page.evaluate(() => ({
        count: document.querySelectorAll('.pc-camp-notice').length,
        more: Boolean(document.querySelector('.pc-camp-notice-more')),
      }));
      expect(expanded.count).toBe(events.total);
      expect(expanded.more).toBe(false);
    }
    const cameraBefore = await page.evaluate(() => (window as any).__pocketCivilization.getCamera());
    await page.click('.pc-camp-notice');
    await wait(950);
    const cameraAfter = await page.evaluate(() => (window as any).__pocketCivilization.getCamera());
    expect(cameraAfter.x !== cameraBefore.x || cameraAfter.y !== cameraBefore.y || cameraAfter.zoom !== cameraBefore.zoom).toBe(true);
    await page.click('.pc-camp-notice-close');
    await wait(100);
    expect(await page.evaluate(() => (document.querySelector('.pc-camp-notices') as HTMLElement).hidden)).toBe(true);
    expect(errors).toEqual([]);
  });

  test('tapping a turn notice never zooms the map out beyond the current zoom', async () => {
    const { page, errors } = await openCampaignPage();
    await setCampaign(page, 'D-NOTICE-ZOOM');
    await page.evaluate(`(async () => {
      const pc = window.__pocketCivilization;
      const world = pc.getWorld();
      const state = await import('./engine/campaign-state.js');
      const history = await import('./engine/history.js');
      const player = state.playerKingdom(world);
      const capital = world.maps.settlements.get(player.capitalId);
      history.recordEvent(world, {
        key: 'built', category: 'settlement', params: { settlement: capital.name, building: 'farm' },
        severity: 3, kingdomId: player.id, settlementId: capital.id, x: capital.x + 8, y: capital.y + 8,
      });
      pc.setCamera(capital.x, capital.y, 14);
      await pc.endTurn();
    })()`);
    await page.waitForSelector('.pc-camp-notice');
    await wait(150);
    const before = await page.evaluate(() => (window as any).__pocketCivilization.getCamera());
    expect(before.zoom).toBeCloseTo(14, 1);
    await page.click('.pc-camp-notice');
    await wait(950);
    const after = await page.evaluate(() => (window as any).__pocketCivilization.getCamera());
    expect(after.zoom).toBeGreaterThanOrEqual(before.zoom - 0.05);
    expect(errors).toEqual([]);
  }, 60000);

  test('production sheet has no duplicate of the current item, shows integer resources, and gold purchase finishes immediately', async () => {
    const { page, errors } = await openCampaignPage();
    await setCampaign(page, 'B-BUY');
    await page.click('[data-tab="research"]');
    await page.waitForSelector('.pc-camp-research-row');
    await page.evaluate(() => {
      (document.querySelector('.pc-camp-research-row .pc-camp-badge.rec')?.closest('button') as HTMLElement | null)?.click();
    });
    await page.waitForFunction(() => !document.querySelector('.pc-sheet'));
    await openProductionThroughCities(page);
    // Storage is affordable after topping up gold for this purchase check.
    await page.evaluate(() => {
      const world = (window as any).__pocketCivilization.getWorld();
      const kingdom = world.kingdoms.find((k: any) => k.id === world.campaign.kingdomId);
      kingdom.treasury = 100;
      const capital = world.maps.settlements.get(kingdom.capitalId);
      capital.resources.food = 165.6;
      // Storage costs 5 wood: 36.4 leaves 31.4, which the sheet shows as 31.
      capital.resources.wood = 36.4;
    });
    await page.click('.pc-camp-prod-row[data-item="storage"]');
    await page.waitForFunction(() => !document.querySelector('.pc-sheet'));
    await page.click('[data-tab="cities"]');
    await page.waitForSelector('.pc-camp-current');
    const progress = await page.evaluate(() => {
      const world = (window as any).__pocketCivilization.getWorld();
      const before = { gold: world.kingdoms.find((k: any) => k.id === world.campaign.kingdomId).treasury };
      const current = document.querySelector('.pc-camp-current') as HTMLElement;
      return {
        before,
        hasBar: Boolean(current.querySelector('.pc-camp-bar')),
        buyText: current.querySelector('.pc-camp-buy')?.textContent || '',
        buyDisabled: (current.querySelector('.pc-camp-buy') as HTMLButtonElement)?.disabled,
        storageRows: document.querySelectorAll('.pc-camp-prod-row[data-item="storage"]').length,
        summary: document.querySelector('.pc-camp-city-summary')?.textContent || '',
      };
    });
    expect(progress.hasBar).toBe(true);
    expect(progress.buyText).toContain('gold');
    expect(progress.buyDisabled).toBe(false);
    expect(progress.storageRows).toBe(0);
    expect(progress.summary).not.toMatch(/\d\.\d/);
    expect(progress.summary).toContain('166');
    expect(progress.summary).toContain('31');
    await page.click('.pc-camp-buy');
    await page.waitForFunction(() => !document.querySelector('.pc-sheet'));
    const after = await page.evaluate(() => {
      const world = (window as any).__pocketCivilization.getWorld();
      const kingdom = world.kingdoms.find((k: any) => k.id === world.campaign.kingdomId);
      const settlement = world.maps.settlements.get(kingdom.capitalId);
      let storages = 0;
      for (const id of settlement.buildingIds) {
        const building = world.maps.buildings.get(id);
        if (building && building.complete && building.type === 'storage') storages += 1;
      }
      return { gold: kingdom.treasury, production: world.campaign.production, storages };
    });
    expect(after.gold).toBeLessThan(progress.before.gold - 10);
    await page.waitForFunction(() => !document.querySelector('.pc-sheet'));
    expect(Object.keys(after.production)).toHaveLength(0);
    expect(after.storages).toBeGreaterThanOrEqual(2);
    expect(errors).toEqual([]);
  });

  test('the wealth production row shows its per-turn gold before choosing it', async () => {
    const { page, errors } = await openCampaignPage({ width: 390, height: 844, locale: 'ko-KR', scheme: 'dark' });
    await setCampaign(page, 'D-WEALTH-ROW');
    await page.click('[data-tab="cities"]');
    await page.waitForSelector('.pc-camp-prod-row[data-item="wealth"]');
    const row = await page.$eval('.pc-camp-prod-row[data-item="wealth"]', (node) => node.textContent || '');
    expect(row).toMatch(/턴마다 금 \+\d+/);
    expect(errors).toEqual([]);
  }, 60000);

  test('the gold-ready badge only marks a city whose current production can be finished now, never wealth or idle cities, and not the title line', async () => {
    const { page, errors } = await openCampaignPage({ width: 390, height: 844, locale: 'ko-KR', scheme: 'light' });
    await setCampaign(page, 'F-GOLD-READY');
    const setup = await page.evaluate(`(async () => {
      const pc = window.__pocketCivilization;
      const w = pc.getWorld();
      const CS = await import('./engine/campaign-state.js');
      const C = await import('./engine/campaign.js');
      const E = await import('./engine/entities.js');
      const S = await import('./engine/settlements.js');
      const player = CS.playerKingdom(w);
      const capital = w.maps.settlements.get(player.capitalId);
      player.treasury = 320;
      capital.resources.food = 60;
      capital.resources.wood = 30;
      capital.resources.stone = 20;
      const pick = C.productionOptions(w, capital.id)
        .find((option) => !option.blocked && option.kind !== 'wealth' && option.buyCost <= player.treasury && C.setProduction(w, capital.id, option.item));
      const spawn = (dx) => {
        const x = Math.floor(capital.x) + dx;
        const y = Math.floor(capital.y);
        const founders = [0, 1, 2].map((index) => E.createHuman(w, {
          x, y, age: 22 + index, sex: index === 1 ? 'm' : 'f', homeId: 0, kingdomId: player.id,
        }));
        const city = S.foundSettlement(w, {
          x, y, founders, kingdomId: player.id, resources: { food: 30, wood: 10, stone: 0, iron: 0 }, starter: ['farm'],
        });
        S.updatePopulation(w, city);
        S.assignJobs(w, city);
        return city.id;
      };
      const idleId = spawn(10);
      const wealthId = spawn(20);
      C.setProduction(w, wealthId, 'wealth');
      return { capitalId: capital.id, idleId, wealthId, pick: pick?.item || null };
    })()`);
    expect(setup.pick).toBeTruthy();
    await page.click('[data-tab="cities"]');
    await page.waitForSelector('.pc-camp-cities-sheet');
    const sheet = await page.evaluate(() => ({
      lead: document.querySelector('.pc-camp-cities-sheet .pc-camp-sheet-lead')?.textContent || '',
      rows: [...document.querySelectorAll('.pc-camp-city-row')].map((row: any) => ({
        id: Number(row.dataset.city),
        badge: row.querySelector('.pc-camp-gold-ready')?.textContent || '',
      })),
    }));
    expect(sheet.lead).not.toContain('금으로 완성 가능');
    expect(sheet.rows.find((row: any) => row.id === setup.capitalId).badge).toBe('금으로 완성 가능');
    expect(sheet.rows.find((row: any) => row.id === setup.idleId).badge).toBe('');
    expect(sheet.rows.find((row: any) => row.id === setup.wealthId).badge).toBe('');
    await page.click(`.pc-camp-city-row[data-city="${setup.capitalId}"]`);
    await page.waitForSelector('.pc-camp-production-sheet');
    expect(await page.$eval('.pc-camp-production-sheet .pc-camp-city-summary .pc-camp-gold-ready', (node) => node.textContent || '')).toBe('금으로 완성 가능');
    expect(errors).toEqual([]);
  }, 60000);

  test('a threatened city can mark gold-ready for affordable warriors, but a wealth city never does', async () => {
    const { page, errors } = await openCampaignPage({ width: 390, height: 844, locale: 'en-US', scheme: 'dark' });
    await setCampaign(page, 'F-GOLD-THREAT');
    const setup = await page.evaluate(`(async () => {
      const pc = window.__pocketCivilization;
      const w = pc.getWorld();
      const CS = await import('./engine/campaign-state.js');
      const C = await import('./engine/campaign.js');
      const E = await import('./engine/entities.js');
      const S = await import('./engine/settlements.js');
      const D = await import('./engine/diplomacy.js');
      const player = CS.playerKingdom(w);
      const capital = w.maps.settlements.get(player.capitalId);
      const rival = w.kingdoms.find((kingdom) => kingdom.active && kingdom.id !== player.id);
      D.ensureRelation(w, player, rival);
      player.relations[rival.id].warningTurn = w.campaign.turn;
      rival.relations[player.id].warningTurn = w.campaign.turn;
      player.treasury = 320;
      C.setProduction(w, capital.id, 'wealth');
      const x = Math.floor(capital.x) + 10;
      const y = Math.floor(capital.y);
      const founders = [0, 1, 2].map((index) => E.createHuman(w, {
        x, y, age: 22 + index, sex: index === 1 ? 'm' : 'f', homeId: 0, kingdomId: player.id,
      }));
      const defender = S.foundSettlement(w, {
        x, y, founders, kingdomId: player.id, resources: { food: 30, wood: 0, stone: 0, iron: 0 }, starter: ['farm'],
      });
      S.updatePopulation(w, defender);
      S.assignJobs(w, defender);
      const warriors = C.productionOptions(w, defender.id).find((option) => option.item === 'warriors');
      return { capitalId: capital.id, defenderId: defender.id, warriorsCost: warriors?.buyCost ?? null };
    })()`);
    expect(setup.warriorsCost).toBeLessThanOrEqual(320);
    await page.click('[data-tab="cities"]');
    await page.waitForSelector('.pc-camp-cities-sheet');
    const sheet = await page.evaluate(() => ({
      lead: document.querySelector('.pc-camp-cities-sheet .pc-camp-sheet-lead')?.textContent || '',
      rows: [...document.querySelectorAll('.pc-camp-city-row')].map((row: any) => ({
        id: Number(row.dataset.city),
        badge: row.querySelector('.pc-camp-gold-ready')?.textContent || '',
      })),
    }));
    expect(sheet.lead).not.toContain('Can finish with gold');
    expect(sheet.rows.find((row: any) => row.id === setup.capitalId).badge).toBe('');
    expect(sheet.rows.find((row: any) => row.id === setup.defenderId).badge).toBe('Can finish with gold');
    expect(errors).toEqual([]);
  }, 60000);

  test('a threatened city without stone lists an affordable warrior first with a direct buy button', async () => {
    const { page, errors } = await openCampaignPage({ width: 390, height: 844, locale: 'ko-KR', scheme: 'dark' });
    await setCampaign(page, 'D-THREAT-UI');
    const setup = await page.evaluate(`(async () => {
      const pc = window.__pocketCivilization;
      const w = pc.getWorld();
      const CS = await import('./engine/campaign-state.js');
      const E = await import('./engine/entities.js');
      const S = await import('./engine/settlements.js');
      const D = await import('./engine/diplomacy.js');
      const player = CS.playerKingdom(w);
      const capital = w.maps.settlements.get(player.capitalId);
      const rival = w.kingdoms.find((kingdom) => kingdom.active && kingdom.id !== player.id);
      D.ensureRelation(w, player, rival);
      player.relations[rival.id].warningTurn = w.campaign.turn;
      rival.relations[player.id].warningTurn = w.campaign.turn;
      player.treasury = 520;
      capital.resources.food = 0;
      capital.resources.wood = 14;
      capital.resources.stone = 0;
      capital.resources.iron = 0;
      const x = Math.floor(capital.x) + 10;
      const y = Math.floor(capital.y);
      const founders = [0, 1, 2].map((index) => E.createHuman(w, {
        x, y, age: 22 + index, sex: index === 1 ? 'm' : 'f', homeId: 0, kingdomId: player.id,
      }));
      const city = S.foundSettlement(w, {
        x, y, founders, kingdomId: player.id,
        resources: { food: 40, wood: 0, stone: 0, iron: 0 }, starter: ['farm'],
      });
      S.updatePopulation(w, city);
      S.assignJobs(w, city);
      for (const type of ['lumberCamp', 'lumberCamp', 'mine', 'storage', 'house', 'house']) {
        S.addBuildingInstantly(w, city, type);
      }
      S.updatePopulation(w, city);
      S.assignJobs(w, city);
      return { cityId: city.id, warriorsBefore: w.units.filter((unit) => unit.kingdomId === player.id && unit.type === 'warriors').length };
    })()`);
    await page.click('[data-tab="cities"]');
    await page.waitForSelector(`.pc-camp-city-row[data-city="${setup.cityId}"]`);
    await page.click(`.pc-camp-city-row[data-city="${setup.cityId}"]`);
    await page.waitForSelector('.pc-camp-prod-row[data-item="warriors"]');
    const before = await page.evaluate(() => ({
      first: document.querySelector('.pc-camp-prod-row')?.dataset.item || '',
      rows: [...document.querySelectorAll('.pc-camp-prod')].map((row) => ({
        item: row.querySelector('.pc-camp-prod-row')?.dataset.item || '',
        buy: row.querySelector('.pc-camp-row-buy')?.textContent || '',
      })),
      sheetText: document.querySelector('.pc-camp-production-sheet')?.textContent || '',
    }));
    expect(before.first).toBe('warriors');
    expect(before.rows.every((row: any) => row.buy === '')).toBe(false);
    const buyText = await page.evaluate(() => document.querySelector('.pc-camp-prod-row[data-item="warriors"]')?.closest('.pc-camp-prod')?.querySelector('.pc-camp-row-buy')?.textContent || '');
    expect(buyText).toMatch(/^금 \d+로 바로 완성$/);
    const price = Number(buyText.match(/\d+/)?.[0] || 0);
    expect(price).toBeGreaterThan(30);
    await page.click('.pc-camp-prod[data-prod-item="warriors"] .pc-camp-row-buy');
    await wait(300);
    const after = await page.evaluate(([cityId]: [number]) => {
      const w = (window as any).__pocketCivilization.getWorld();
      const player = w.kingdoms.find((kingdom: any) => kingdom.id === w.campaign.kingdomId);
      const city = w.settlements.find((settlement: any) => settlement.id === cityId);
      return {
        sheetOpen: Boolean(document.querySelector('.pc-sheet')),
        gold: player.treasury,
        warriors: w.units.filter((unit: any) => unit.kingdomId === player.id && unit.type === 'warriors').length,
        production: city ? w.campaign.production[cityId] || null : null,
      };
    }, [setup.cityId]);
    expect(after.sheetOpen).toBe(false);
    expect(after.gold).toBe(520 - price);
    expect(after.warriors).toBe(setup.warriorsBefore + 1);
    expect(after.production).toBeNull();
    expect(errors).toEqual([]);
  }, 60000);

  test('compact layout: turn line under name, thin resources with 44px hit area, merged status tabs, filled action', async () => {
    const { page, errors } = await openCampaignPage({ width: 390, height: 844, locale: 'en-US', scheme: 'light' });
    await setCampaign(page, 'B-LAYOUT');
    const initial = await page.evaluate(() => {
      const turn = document.querySelector('.pc-camp-turn') as HTMLElement;
      const chip = document.querySelector('.pc-camp-chip') as HTMLElement;
      const rect = chip.getBoundingClientRect();
      const cx = rect.left + rect.width / 2;
      let hits = 0;
      for (let y = Math.floor(rect.top - 8); y <= Math.ceil(rect.bottom + 8); y += 1) {
        const hit = document.elementFromPoint(cx, y);
        if (hit === chip || chip.contains(hit as Node)) hits += 1;
      }
      const tabs = [...document.querySelectorAll('.pc-camp-tab')].map((tab) => ({
        id: (tab as HTMLElement).dataset.tab,
        name: tab.querySelector('.pc-camp-tab-name')?.textContent || '',
        nameColor: getComputedStyle(tab.querySelector('.pc-camp-tab-name') as Element).color,
        status: tab.querySelector('.pc-camp-tab-status')?.textContent || '',
        pending: tab.querySelector('.pc-camp-tab-status')?.classList.contains('pending') || false,
        icons: tab.querySelectorAll('.pc-camp-tab-icon svg').length,
      }));
      const action = document.querySelector('.pc-camp-action') as HTMLElement;
      const cs = getComputedStyle(action);
      const unit = document.querySelector('.pc-camp-units') as HTMLElement;
      const bottom = document.querySelector('.pc-camp-bottom') as HTMLElement;
      return {
        topText: document.querySelector('.pc-top')?.textContent || '',
        turnText: turn.textContent || '',
        turnInsideIdentity: turn.closest('.pc-camp-identity') !== null,
        chipHeight: rect.height,
        chipHits: hits,
        tabs,
        guideColor: getComputedStyle(document.querySelector('.pc-camp-guide p') as Element).color,
        actionBg: cs.backgroundColor,
        actionColor: cs.color,
        actionIcon: Boolean(action.querySelector('.pc-camp-action-icon svg')),
        unitHidden: unit.hidden,
        unitBeforeAction: Boolean(unit.compareDocumentPosition(action) & Node.DOCUMENT_POSITION_FOLLOWING),
        bottomHasUnit: bottom.contains(unit),
      };
    });
    expect(initial.turnInsideIdentity).toBe(true);
    expect(initial.turnText).toBe('Turn 1 · Spring, Year 0');
    expect(initial.topText).not.toContain('Primitive');
    expect(initial.chipHeight).toBeLessThanOrEqual(36);
    expect(initial.chipHits).toBeGreaterThanOrEqual(44);
    expect(initial.unitHidden).toBe(true);
    expect(initial.unitBeforeAction).toBe(true);
    expect(initial.bottomHasUnit).toBe(true);
    expect(initial.tabs.map((tab: any) => tab.id)).toEqual(['cities', 'research', 'diplomacy', 'victory']);
    expect(initial.tabs.every((tab: any) => tab.icons === 1)).toBe(true);
    expect(initial.tabs[0].status).toBe('Pick');
    expect(initial.tabs[0].pending).toBe(true);
    expect(initial.tabs[1].status).toBe('Pick');
    expect(initial.tabs[1].pending).toBe(true);
    expect(initial.tabs[2].status).toBe('Peace');
    expect(initial.tabs[2].pending).toBe(false);
    expect(initial.tabs[3].status).toMatch(/^#\d+$/);
    for (const tab of initial.tabs) expect(tab.nameColor).toBe(initial.guideColor);
    expect(initial.actionBg).not.toBe('rgba(0, 0, 0, 0)');
    expect(initial.actionIcon).toBe(true);
    expect(contrastRatio(initial.actionColor, initial.actionBg)).toBeGreaterThanOrEqual(4.5);

    await chooseResearchByTab(page);
    await chooseProductionByTab(page);
    await settleUnitsForTurn(page);
    const later = await page.evaluate(() => {
      const tabs = [...document.querySelectorAll('.pc-camp-tab')].map((tab) => ({
        id: (tab as HTMLElement).dataset.tab,
        status: tab.querySelector('.pc-camp-tab-status')?.textContent || '',
        title: tab.getAttribute('title') || '',
        pending: tab.querySelector('.pc-camp-tab-status')?.classList.contains('pending') || false,
      }));
      const action = document.querySelector('.pc-camp-action') as HTMLElement;
      const cs = getComputedStyle(action);
      return {
        tabs,
        actionBg: cs.backgroundColor,
        actionColor: cs.color,
        actionIcon: Boolean(action.querySelector('.pc-camp-action-icon svg')),
        actionMode: action.dataset.mode,
      };
    });
    expect(later.actionMode).toBe('next');
    expect(later.actionBg).toBe(initial.actionBg);
    expect(later.actionIcon).toBe(false);
    expect(later.tabs[0].pending).toBe(false);
    expect(later.tabs[0].status).toMatch(/^\d+ turns?$/);
    expect(later.tabs[0].title).toContain('·');
    expect(later.tabs[1].pending).toBe(false);
    expect(later.tabs[1].status).toMatch(/^\d+ turns?$/);
    expect(later.tabs[1].title).toContain('·');
    expect(contrastRatio(later.actionColor, later.actionBg)).toBeGreaterThanOrEqual(4.5);
    expect(errors).toEqual([]);
  });

  test('campaign and sandbox autosaves stay separate; lastMode restores the active slot and menus continue both', async () => {
    const { page, errors } = await openCampaignPage();
    await setCampaign(page, 'B-PERSIST');
    const before = await page.evaluate(`(async () => {
      const pc = window.__pocketCivilization;
      const w = pc.getWorld();
      const C = await import('./engine/campaign.js');
      const CS = await import('./engine/campaign-state.js');
      for (let t = 0; t < 3; t += 1) {
        if (w.campaign.research === null) {
          const pick = C.researchOptions(w).find((o) => o.recommended);
          if (pick) C.setResearch(w, pick.key);
        }
        const kingdom = CS.playerKingdom(w);
        for (const settlement of w.settlements.filter((s) => s.alive && s.kingdomId === kingdom.id)) {
          if (!w.campaign.production[settlement.id]) {
            const pick = C.productionOptions(w, settlement.id).find((o) => o.recommended && !o.blocked);
            if (pick) C.setProduction(w, settlement.id, pick.item);
          }
        }
        await pc.endTurn();
      }
      return {
        turn: w.campaign.turn,
        research: w.campaign.research,
        production: JSON.parse(JSON.stringify(w.campaign.production)),
      };
    })()`);
    expect(before.turn).toBe(4);
    await wait(200);
    // Open a scenario through the real menu path.
    await page.click('.pc-icon-btn.pc-menu');
    await page.waitForSelector('.pc-menu-row');
    await page.evaluate(() => {
      const row = [...document.querySelectorAll('.pc-menu-row')].find((node) => (node.textContent || '').includes('Scenarios')) as HTMLElement | undefined;
      if (!row) throw new Error('Missing Scenarios row');
      row.click();
    });
    await page.waitForSelector('.pc-scenario .pc-button');
    await page.click('.pc-scenario .pc-button');
    await page.waitForFunction(() => (window as any).__pocketCivilization.getWorld().mode !== 'lead', { timeout: 15000 });
    await wait(500);
    await reloadPage(page);
    const afterReload = await page.evaluate(() => {
      const w = (window as any).__pocketCivilization.getWorld();
      return {
        mode: w.mode,
        name: w.name,
        lead: document.querySelector('.pc-stage')!.classList.contains('pc-lead'),
      };
    });
    expect(afterReload.mode).not.toBe('lead');
    expect(afterReload.lead).toBe(false);

    // Sandbox menu: continue campaign with its turn number, then new civilization.
    await page.click('.pc-icon-btn.pc-menu');
    await page.waitForSelector('.pc-menu-row');
    const sandboxMenu = await page.evaluate(() => [...document.querySelectorAll('.pc-menu-row')].slice(0, 2).map((node) => ({
      text: node.querySelector('strong')?.textContent || '',
      cls: node.className,
    })));
    expect(sandboxMenu[0].text).toBe('Continue civilization · Turn 4');
    expect(sandboxMenu[0].cls).toContain('primary');
    expect(sandboxMenu[1].text).toBe('New civilization');
    await page.evaluate(() => {
      const row = [...document.querySelectorAll('.pc-menu-row')].find((node) => (node.textContent || '').includes('Continue civilization')) as HTMLElement | undefined;
      if (!row) throw new Error('Missing continue civilization row');
      row.click();
    });
    await page.waitForFunction(() => (window as any).__pocketCivilization.getWorld().mode === 'lead', { timeout: 15000 });
    await wait(350);
    const resumed = await page.evaluate(() => {
      const w = (window as any).__pocketCivilization.getWorld();
      return { turn: w.campaign.turn, research: w.campaign.research, production: w.campaign.production };
    });
    expect(resumed.turn).toBe(4);
    expect(resumed.research).toBe(before.research);
    const beforeItems = Object.fromEntries(Object.entries(before.production).map(([id, entry]: [string, any]) => [id, entry.item]));
    const resumedItems = Object.fromEntries(Object.entries(resumed.production).map(([id, entry]: [string, any]) => [id, entry.item]));
    expect(resumedItems).toEqual(beforeItems);

    // Campaign menu: the Sandbox group holds only New world, Scenarios and Observation;
    // Continue sandbox stays available as its own row, and records live in a second group.
    await page.click('.pc-icon-btn.pc-menu');
    await page.waitForSelector('.pc-menu-row');
    const campaignMenu = await page.evaluate(() => {
      const groups = [...document.querySelectorAll('.pc-menu-group')];
      const sandboxGroup = groups.find((node) => (node.textContent || '').trim() === 'Sandbox');
      const rows = [...document.querySelectorAll('.pc-menu-row')].map((node) => (node.querySelector('strong')?.textContent || '').trim());
      const sandboxIndex = rows.findIndex((text) => text === 'New world');
      return {
        groups: groups.map((node) => (node.textContent || '').trim()),
        rows,
        sandboxRows: rows.slice(sandboxIndex, sandboxIndex + 3),
        hasContinueSandbox: rows.includes('Continue sandbox'),
        records: ['World chronicle', 'Statistics', 'Worlds & sharing', 'Options', 'How to play'].every((label) => rows.includes(label)),
      };
    });
    expect(campaignMenu.groups).toEqual(['Sandbox', 'Records']);
    expect(campaignMenu.sandboxRows).toEqual(['New world', 'Scenarios', 'Observation mode']);
    expect(campaignMenu.hasContinueSandbox).toBe(true);
    expect(campaignMenu.records).toBe(true);
    const sandboxName = afterReload.name;
    await page.evaluate(() => {
      const row = [...document.querySelectorAll('.pc-menu-row')].find((node) => (node.textContent || '').includes('Continue sandbox')) as HTMLElement | undefined;
      if (!row) throw new Error('Missing continue sandbox row');
      row.click();
    });
    await page.waitForFunction(() => (window as any).__pocketCivilization.getWorld().mode !== 'lead', { timeout: 15000 });
    await wait(300);
    expect(await page.evaluate(() => (window as any).__pocketCivilization.getWorld().name)).toBe(sandboxName);
    expect(errors).toEqual([]);
  });

  test('legacy autosave campaign migrates safely and old sandbox saves still open', async () => {
    const { page, errors } = await openCampaignPage();
    await setCampaign(page, 'B-MIGRATE');
    await chooseResearchByTab(page);
    await chooseProductionByTab(page);
    await settleUnitsForTurn(page);
    await page.click('.pc-camp-action');
    await page.waitForFunction(() => (window as any).__pocketCivilization.getWorld().campaign.turn === 2, { timeout: 10000 });
    await wait(300);
    const campaignPayload = await page.evaluate(() => (window as any).__pocketCivilization.serialize());
    await openStorageEditor(page);
    await editStorage(page, `
      const payload = ${JSON.stringify(campaignPayload)};
      await store.set('autosave', payload);
      await store.delete('campaignAutosave');
      const settings = (await store.get('settings')) || {};
      delete settings.lastMode;
      settings.seenCampaignIntro = false;
      await store.set('settings', settings);
    `);
    await gotoApp(page);
    const migrated = await page.evaluate(() => {
      const w = (window as any).__pocketCivilization.getWorld();
      return { mode: w.mode, turn: w.campaign?.turn };
    });
    expect(migrated).toEqual({ mode: 'lead', turn: 2 });
    const slots = await readStorageFromApp(page);
    expect(slots.hasCampaign).toBe(true);
    expect(slots.hasAutosave).toBe(false);
    await reloadPage(page);
    const again = await page.evaluate(() => {
      const w = (window as any).__pocketCivilization.getWorld();
      return { mode: w.mode, turn: w.campaign?.turn };
    });
    expect(again).toEqual({ mode: 'lead', turn: 2 });
    const slotsAgain = await readStorageFromApp(page);
    expect(slotsAgain.hasCampaign).toBe(true);
    expect(slotsAgain.hasAutosave).toBe(false);

    // Old sandbox-only autosave still opens as sandbox.
    await page.evaluate(() => { (window as any).__pocketCivilization.scenario('first-civilization'); });
    await wait(500);
    const sandboxPayload = await page.evaluate(() => (window as any).__pocketCivilization.serialize());
    await openStorageEditor(page);
    await editStorage(page, `
      const payload = ${JSON.stringify(sandboxPayload)};
      await store.set('autosave', payload);
      await store.delete('campaignAutosave');
      const settings = (await store.get('settings')) || {};
      delete settings.lastMode;
      settings.seenCampaignIntro = false;
      await store.set('settings', settings);
    `);
    await gotoApp(page);
    const oldSandbox = await page.evaluate(() => {
      const w = (window as any).__pocketCivilization.getWorld();
      return {
        mode: w.mode,
        lead: document.querySelector('.pc-stage')!.classList.contains('pc-lead'),
        intro: !(document.querySelector('.pc-campaign-intro') as HTMLElement).hidden,
      };
    });
    expect(oldSandbox.mode).not.toBe('lead');
    expect(oldSandbox.lead).toBe(false);
    expect(oldSandbox.intro).toBe(true);
    const oldSlots = await readStorageFromApp(page);
    expect(oldSlots.hasCampaign).toBe(false);
    expect(oldSlots.hasAutosave).toBe(true);
    expect(errors).toEqual([]);
  });

  test('reset clears both autosave slots so an old campaign does not come back', async () => {
    const { page, errors } = await openCampaignPage();
    await setCampaign(page, 'B-RESET');
    await chooseResearchByTab(page);
    await chooseProductionByTab(page);
    await settleUnitsForTurn(page);
    await page.click('.pc-camp-action');
    await page.waitForFunction(() => {
      const world = (window as any).__pocketCivilization.getWorld();
      const button = document.querySelector('.pc-camp-action') as HTMLButtonElement;
      return world.campaign.turn === 2 && !button.disabled;
    }, { timeout: 10000 });
    await wait(350);
    expect((await readStorageFromApp(page)).hasCampaign).toBe(true);
    await page.evaluate(() => (window as any).__pocketCivilization.openSaves());
    await page.waitForSelector('.pc-saves .pc-button.danger.block');
    page.once('dialog', (dialog: any) => dialog.accept());
    await page.click('.pc-saves .pc-button.danger.block');
    await page.waitForFunction(() => (window as any).__pocketCivilization.getWorld().mode !== 'lead', { timeout: 15000 });
    await wait(600);
    const slots = await readStorageFromApp(page);
    expect(slots.hasCampaign).toBe(false);
    expect(slots.hasAutosave).toBe(true);
    expect(slots.settings.lastMode).toBe('sandbox');
    await reloadPage(page);
    const after = await page.evaluate(() => {
      const w = (window as any).__pocketCivilization.getWorld();
      return { mode: w.mode, lead: document.querySelector('.pc-stage')!.classList.contains('pc-lead') };
    });
    expect(after.mode).not.toBe('lead');
    expect(after.lead).toBe(false);
    await page.click('.pc-icon-btn.pc-menu');
    await page.waitForSelector('.pc-menu-row');
    const menu = await page.evaluate(() => [...document.querySelectorAll('.pc-menu-row')].map((node) => node.querySelector('strong')?.textContent || ''));
    expect(menu).not.toContain('Continue civilization · Turn 1');
    expect(menu[0]).toBe('Lead a civilization');
    expect(errors).toEqual([]);
  });

  test('starting a new civilization during an in-progress campaign shows a warning inside the sheet', async () => {
    const { page, errors } = await openCampaignPage();
    await setCampaign(page, 'B-WARN');
    await page.click('.pc-icon-btn.pc-menu');
    await page.waitForSelector('.pc-menu-row');
    await page.click('.pc-menu-row.primary');
    await page.waitForSelector('.pc-campaign-form');
    expect(await page.$('.pc-campaign-warning')).toBeNull();
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => !document.querySelector('.pc-sheet'));
    await chooseResearchByTab(page);
    await chooseProductionByTab(page);
    await settleUnitsForTurn(page);
    await page.click('.pc-camp-action');
    await page.waitForFunction(() => {
      const world = (window as any).__pocketCivilization.getWorld();
      const button = document.querySelector('.pc-camp-action') as HTMLButtonElement;
      return world.campaign.turn === 2 && !button.disabled;
    }, { timeout: 10000 });
    await page.click('.pc-icon-btn.pc-menu');
    await page.waitForSelector('.pc-menu-row');
    await page.click('.pc-menu-row.primary');
    await page.waitForSelector('.pc-campaign-warning');
    const warning = await page.$eval('.pc-campaign-warning', (node: Element) => node.textContent || '');
    expect(warning).toBe('Starting now replaces your current civilization.');
    expect(await page.evaluate(() => Boolean(document.querySelector('.pc-sheet')))).toBe(true);
    expect(errors).toEqual([]);
  });

  test('sandbox upgrade hint opens a new civilization once, dismisses, and sandbox menu leads with campaign rows', async () => {
    const { page, errors } = await openCampaignPage();
    await page.evaluate(() => { (window as any).__pocketCivilization.scenario('first-civilization'); });
    await wait(500);
    await openStorageEditor(page);
    await editStorage(page, `
      const settings = (await store.get('settings')) || {};
      settings.seenCampaignIntro = false;
      await store.set('settings', settings);
    `);
    await gotoApp(page);
    const intro = await page.evaluate(() => {
      const el = document.querySelector('.pc-campaign-intro') as HTMLElement;
      const main = el.querySelector('.pc-campaign-intro-main') as HTMLElement;
      const close = el.querySelector('.pc-campaign-intro-close') as HTMLElement;
      return {
        hidden: el.hidden,
        text: el.textContent || '',
        mainH: main.getBoundingClientRect().height,
        closeH: close.getBoundingClientRect().height,
        style: getComputedStyle(el).borderRadius,
      };
    });
    expect(intro.hidden).toBe(false);
    expect(intro.text).toContain('Lead a civilization');
    expect(intro.mainH).toBeGreaterThanOrEqual(43.5);
    expect(intro.closeH).toBeGreaterThanOrEqual(43.5);
    await page.click('.pc-campaign-intro-main');
    await page.waitForSelector('.pc-campaign-form');
    await wait(250);
    expect(await page.$eval('.pc-sheet-title', (node: Element) => node.textContent)).toBe('New civilization');
    const stored = await readStorageFromApp(page);
    expect(stored.settings.seenCampaignIntro).toBe(true);
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => !document.querySelector('.pc-sheet'));
    await reloadPage(page);
    expect(await page.evaluate(() => (document.querySelector('.pc-campaign-intro') as HTMLElement).hidden)).toBe(true);

    // Close path persists too, and sandbox menu shows campaign continue + new civilization.
    const second = await openCampaignPage();
    await second.page.evaluate(() => { (window as any).__pocketCivilization.scenario('first-civilization'); });
    await wait(500);
    await openStorageEditor(second.page);
    await editStorage(second.page, `
      const settings = (await store.get('settings')) || {};
      settings.seenCampaignIntro = false;
      await store.set('settings', settings);
    `);
    await gotoApp(second.page);
    await second.page.click('.pc-campaign-intro-close');
    await wait(220);
    expect(await second.page.evaluate(() => (document.querySelector('.pc-campaign-intro') as HTMLElement).hidden)).toBe(true);
    const closedSettings = await readStorageFromApp(second.page);
    expect(closedSettings.settings.seenCampaignIntro).toBe(true);
    await reloadPage(second.page);
    expect(await second.page.evaluate(() => (document.querySelector('.pc-campaign-intro') as HTMLElement).hidden)).toBe(true);
    expect(errors).toEqual([]);
    expect(second.errors).toEqual([]);
  });

  test('sandbox menu has continue and new rows when a campaign save exists; no save shows Lead a civilization', async () => {
    const { page, errors } = await openCampaignPage();
    await setCampaign(page, 'B-MENU');
    await chooseResearchByTab(page);
    await chooseProductionByTab(page);
    await settleUnitsForTurn(page);
    await page.click('.pc-camp-action');
    await page.waitForFunction(() => {
      const world = (window as any).__pocketCivilization.getWorld();
      const button = document.querySelector('.pc-camp-action') as HTMLButtonElement;
      return world.campaign.turn === 2 && !button.disabled;
    }, { timeout: 10000 });
    await wait(200);
    await page.evaluate(() => { (window as any).__pocketCivilization.scenario('first-civilization'); });
    await wait(500);
    await reloadPage(page);
    await page.click('.pc-icon-btn.pc-menu');
    await page.waitForSelector('.pc-menu-row');
    const rows = await page.evaluate(() => [...document.querySelectorAll('.pc-menu-row')].slice(0, 2).map((node) => ({
      text: node.querySelector('strong')?.textContent || '',
      cls: node.className,
    })));
    expect(rows[0].text).toBe('Continue civilization · Turn 2');
    expect(rows[0].cls).toContain('primary');
    expect(rows[1].text).toBe('New civilization');

    // Remove the campaign save and reload: one primary Lead a civilization row.
    await openStorageEditor(page);
    await editStorage(page, `
      await store.delete('campaignAutosave');
      const settings = (await store.get('settings')) || {};
      settings.lastMode = 'sandbox';
      settings.seenCampaignIntro = true;
      await store.set('settings', settings);
    `);
    await gotoApp(page);
    await page.click('.pc-icon-btn.pc-menu');
    await page.waitForSelector('.pc-menu-row');
    const freshRows = await page.evaluate(() => [...document.querySelectorAll('.pc-menu-row')].slice(0, 2).map((node) => ({
      text: node.querySelector('strong')?.textContent || '',
      cls: node.className,
    })));
    expect(freshRows[0].text).toBe('Lead a civilization');
    expect(freshRows[0].cls).toContain('primary');
    expect(freshRows[1].text).toBe('New world');
    expect(errors).toEqual([]);
  });

  test('Enter activates a focused button instead of the campaign shortcut; canvas and document keep shortcuts', async () => {
    const { page, errors } = await openCampaignPage();
    await setCampaign(page, 'B-KEYS');
    await page.focus('.pc-icon-btn.pc-menu');
    await page.keyboard.press('Enter');
    await page.waitForSelector('.pc-sheet');
    expect(await page.$eval('.pc-sheet-title', (node: Element) => node.textContent)).toBe('Menu');
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => !document.querySelector('.pc-sheet'));
    await page.focus('[data-tab="research"]');
    await page.keyboard.press('Enter');
    await page.waitForSelector('.pc-camp-research-row');
    expect(await page.$eval('.pc-sheet-title', (node: Element) => node.textContent)).toBe('Research');
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => !document.querySelector('.pc-sheet'));
    await page.evaluate(() => (document.getElementById('pc-world') as HTMLElement).focus());
    await page.keyboard.press('Enter');
    await page.waitForSelector('.pc-camp-research-row');
    expect(await page.$eval('.pc-sheet-title', (node: Element) => node.textContent)).toBe('Research');
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => !document.querySelector('.pc-sheet'));
    await page.evaluate(() => (document.getElementById('pc-world') as HTMLElement).focus());
    await page.keyboard.press('Space');
    await page.waitForSelector('.pc-camp-research-row');
    expect(errors).toEqual([]);
  });

  test('research list omits empty unlock lines and uses distinct icons for every technology', async () => {
    const { page, errors } = await openCampaignPage();
    await setCampaign(page, 'B-RESEARCH');
    await page.click('[data-tab="research"]');
    await page.waitForSelector('.pc-camp-research-row');
    const rows = await page.evaluate(() => [...document.querySelectorAll('.pc-camp-research-row')].map((row) => ({
      key: (row as HTMLElement).dataset.tech,
      unlocks: row.querySelector('.pc-camp-unlocks')?.textContent || '',
      hasUnlockLine: Boolean(row.querySelector('.pc-camp-unlocks')),
      icon: (row.querySelector('canvas.pc-item-art') as HTMLCanvasElement | null)?.toDataURL() || '',
      text: row.textContent || '',
    })));
    expect(rows).toHaveLength(8);
    const agriculture = rows.find((row: any) => row.key === 'agriculture');
    expect(agriculture.hasUnlockLine).toBe(false);
    expect(agriculture.text).not.toContain('Unlocks');
    const trade = rows.find((row: any) => row.key === 'trade');
    expect(trade.hasUnlockLine).toBe(true);
    expect(trade.unlocks).toContain('Market');
    expect(trade.unlocks).toContain('Harbor');
    expect(new Set(rows.map((row: any) => row.icon)).size).toBe(8);
    expect(rows.every((row: any) => row.icon.length > 0)).toBe(true);
    expect(errors).toEqual([]);
  });

  test('the first run offers eight nations, starts with the chosen one and remembers it', async () => {
    const { page, errors } = await openCampaignPage();
    await page.waitForSelector('.pc-nation-grid');
    const cards = await page.evaluate(() => [...document.querySelectorAll('.pc-nation')].map((node: any) => ({
      key: node.dataset.nation, pressed: node.getAttribute('aria-pressed'), trait: node.querySelector('small')?.textContent || '',
    })));
    expect(cards).toHaveLength(8);
    expect(cards.filter((card: any) => card.pressed === 'true').map((card: any) => card.key)).toEqual(['rome']);
    expect(cards.every((card: any) => /\d/.test(card.trait))).toBe(true);
    await page.click('[data-difficulty="hard"]');
    await page.click('[data-nation="mali"]');
    expect(await page.$eval('.pc-sheet-footer .primary', (node: Element) => node.textContent)).toBe('Start as Mali');
    await page.click('.pc-sheet-footer .primary');
    await page.waitForFunction(() => !document.querySelector('.pc-sheet'), { timeout: 20000 });
    const read = () => page.evaluate(() => {
      const world = (window as any).__pocketCivilization.getWorld();
      return {
        nation: world.campaign.nations[world.campaign.kingdomId],
        difficulty: world.campaign.difficulty,
        shown: document.querySelector('.pc-stage')?.textContent?.includes('Mali'),
        picker: Boolean(document.querySelector('.pc-nation-grid')),
      };
    });
    const expected = { nation: 'mali', difficulty: 'hard', shown: true, picker: false };
    expect(await read()).toEqual(expected);
    await wait(300);
    await reloadPage(page);
    expect(await read()).toEqual(expected);
    await page.click('.pc-icon-btn.pc-menu');
    await page.waitForSelector('.pc-menu-row');
    await page.click('.pc-menu-row.primary');
    await page.waitForSelector('.pc-nation.active');
    expect(await page.$eval('.pc-nation.active', (node: any) => node.dataset.nation)).toBe('mali');
    expect(await page.$eval('.pc-chip.active[data-difficulty]', (node: any) => node.dataset.difficulty)).toBe('hard');
    expect(errors).toEqual([]);
  });

  test('the nation picker fits small phones in both languages', async () => {
    for (const [width, height, locale] of [[320, 568, 'en-US'], [320, 568, 'ko-KR'], [390, 844, 'ko-KR']] as const) {
      const { page, errors } = await openCampaignPage({ width, height, locale });
      await page.waitForSelector('.pc-nation-grid');
      await wait(250);
      const metrics = await collectMetrics(page);
      expect(metrics.scrollWidth).toBeLessThanOrEqual(metrics.innerWidth);
      expect(metrics.smallButtons).toEqual([]);
      expect(metrics.smallFonts).toEqual([]);
      const layout = await page.evaluate(() => ({
        footer: document.querySelector('.pc-sheet-footer')!.getBoundingClientRect().bottom - window.innerHeight,
        active: (document.querySelector('.pc-nation.active') as HTMLElement).dataset.nation,
        clipped: [...document.querySelectorAll('.pc-nation')].filter((node) => node.scrollWidth > node.clientWidth + 1).length,
      }));
      expect(layout.footer).toBeLessThanOrEqual(0.5);
      expect(layout.active).toBe(locale === 'ko-KR' ? 'korea' : 'rome');
      expect(layout.clipped).toBe(0);
      expect(errors).toEqual([]);
    }
  });

  test('finishing a wonder shows its picture, and the victory sheet and tab agree on rank', async () => {
    const { page, errors } = await openCampaignPage();
    await leavePicker(page, 'egypt');
    await page.evaluate(`(async () => {
      const w = window.__pocketCivilization.getWorld();
      const CS = await import('./engine/campaign-state.js');
      const C = await import('./engine/campaign.js');
      const player = CS.playerKingdom(w);
      for (const key of Object.keys(player.tech)) player.tech[key] = 2;
      player.treasury = 5000;
      C.setProduction(w, player.capitalId, 'gardens');
      for (const rival of w.kingdoms) if (rival.id !== player.id) for (const key of Object.keys(rival.tech)) rival.tech[key] = 6;
    })()`);
    await page.click('[data-tab="cities"]');
    await page.waitForSelector('.pc-camp-current .pc-camp-buy');
    await page.click('.pc-camp-current .pc-camp-buy');
    await page.waitForSelector('.pc-camp-wonder .pc-wonder-art');
    const card = await page.evaluate(() => {
      const canvas = document.querySelector('.pc-camp-wonder .pc-wonder-art') as HTMLCanvasElement;
      const data = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height).data;
      let painted = 0;
      for (let i = 3; i < data.length; i += 4) if (data[i] > 0) painted += 1;
      return { title: document.querySelector('.pc-sheet-title')?.textContent, bonus: document.querySelector('.pc-camp-wonder-bonus')?.textContent, painted };
    });
    expect(card.title).toBe('Hanging Gardens');
    expect(card.bonus).toBe('Food +15%');
    expect(card.painted).toBeGreaterThan(5000);
    await page.click('.pc-sheet-footer .primary');
    await page.waitForFunction(() => !document.querySelector('.pc-sheet'));
    const tab = await page.$eval('[data-tab="victory"] .pc-camp-tab-status', (node: Element) => node.textContent);
    await page.click('[data-tab="victory"]');
    await page.waitForSelector('.pc-camp-victory-sheet');
    const sheet = await page.evaluate(() => ({
      place: [...document.querySelectorAll('.pc-camp-rank')].findIndex((node) => node.classList.contains('you')) + 1,
      owner: document.querySelector('[data-wonder="gardens"] .pc-camp-badge')?.textContent,
    }));
    expect(sheet.place).toBe(3);
    expect(tab).toBe('#3');
    expect(sheet.owner).toBe('Egypt');
    expect(errors).toEqual([]);
  });

  test('light primary buttons keep at least 4.5:1 contrast', async () => {
    const { page, errors } = await openCampaignPage({ scheme: 'light' });
    await leavePicker(page);
    await page.click('.pc-icon-btn.pc-menu');
    await page.waitForSelector('.pc-menu-row');
    await page.click('.pc-menu-row.primary');
    await page.waitForSelector('.pc-sheet-footer .pc-button.primary');
    const colors = await page.evaluate(() => {
      const button = document.querySelector('.pc-sheet-footer .pc-button.primary') as HTMLElement;
      const style = getComputedStyle(button);
      return { color: style.color, background: style.backgroundColor };
    });
    expect(contrastRatio(colors.color, colors.background)).toBeGreaterThanOrEqual(4.5);
    expect(errors).toEqual([]);
  });

  test('Korean turn report uses batchim-correct particles such as 창고가', async () => {
    const { page, errors } = await openCampaignPage({ locale: 'ko-KR' });
    await setCampaign(page, 'B-KO-PARTICLE');
    await page.evaluate(`(async () => {
      const pc = window.__pocketCivilization;
      const w = pc.getWorld();
      const CS = await import('./engine/campaign-state.js');
      const H = await import('./engine/history.js');
      const player = CS.playerKingdom(w);
      const capital = w.maps.settlements.get(player.capitalId);
      H.recordEvent(w, {
        key: 'built', category: 'settlement',
        params: { settlement: capital.name, building: 'storage' },
        severity: 3, kingdomId: player.id, settlementId: capital.id, x: capital.x, y: capital.y,
      });
      await pc.endTurn();
    })()`);
    await page.waitForSelector('.pc-camp-notice');
    const text = await page.$eval('.pc-camp-notices', (node: Element) => node.textContent || '');
    expect(text).toContain('창고가 완성되었습니다.');
    expect(text).not.toContain('창고이(가)');
    expect(errors).toEqual([]);
  });

  test('a unit standing behind a city name shows its badge clear of the name', async () => {
    const { page, errors } = await openCampaignPage();
    await setCampaign(page, 'D-BADGE');
    const result = await page.evaluate(async () => {
      const pc = (window as any).__pocketCivilization;
      const w = pc.getWorld();
      const player = w.kingdoms.find((kingdom: any) => kingdom.id === w.campaign.kingdomId);
      const capital = w.maps.settlements.get(player.capitalId);
      const renderer = pc.getRenderer();
      const unit = w.units.find((entry: any) => entry.kingdomId === player.id && entry.type === 'warriors');
      pc.setCamera(capital.x, capital.y, 14);
      const frame = () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      await frame();
      const hits: boolean[] = [];
      for (let dy = -6; dy <= -2; dy += 1) {
        for (let dx = -5; dx <= 5; dx += 1) {
          unit.x = Math.floor(capital.x) + dx;
          unit.y = Math.floor(capital.y) + dy;
          await frame();
          const plate = renderer.lastLabels.find((label: any) => label.id === capital.id);
          const badge = renderer.unitBadges.find((entry: any) => entry.id === unit.id);
          if (!plate || !badge?.r) continue; // Inside the city the badge sits beside the name.
          hits.push(badge.x > plate.x && badge.x < plate.x + plate.w && badge.y + badge.r > plate.y && badge.y - badge.r < plate.y + plate.h);
        }
      }
      return { checked: hits.length, covered: hits.filter(Boolean).length };
    });
    expect(result.checked).toBeGreaterThan(5);
    expect(result.covered).toBe(0);
    expect(errors).toEqual([]);
  }, 60000);

  test('tap selects a scout, tapping a highlighted tile moves it and reveals fog', async () => {
    const { page, errors } = await openCampaignPage();
    await setCampaign(page, 'D-TAP-MOVE');
    const setup = await page.evaluate(() => {
      const pc = (window as any).__pocketCivilization;
      const w = pc.getWorld();
      const scout = w.units.find((unit: any) => unit.kingdomId === w.campaign.kingdomId && unit.type === 'scout');
      pc.setCamera(scout.x + 0.5, scout.y + 0.5, 14);
      return { id: scout.id, x: scout.x, y: scout.y };
    });
    await wait(260);
    const before = await page.evaluate(() => {
      const w = (window as any).__pocketCivilization.getWorld();
      return w.explored.reduce((sum: number, value: number) => sum + (value ? 1 : 0), 0);
    });
    // A unit inside a city waits as a badge beside the city name.
    const badge = await page.evaluate(([id]: [number]) => (window as any).__pocketCivilization.getRenderer()
      .unitBadges.find((entry: any) => entry.id === id), [setup.id]);
    await page.mouse.click(badge.x, badge.y);
    await page.waitForSelector('.pc-camp-unit-card[data-type="scout"]');
    const overlay = await page.evaluate(() => {
      const r = (window as any).__pocketCivilization.getRenderer();
      return { reachable: r.unitOverlay?.reachable?.size || 0 };
    });
    expect(overlay.reachable).toBeGreaterThan(4);

    const target = await page.evaluate(([unitId]: [number]) => {
      const pc = (window as any).__pocketCivilization;
      const w = pc.getWorld();
      const unit = w.units.find((entry: any) => entry.id === unitId);
      const reachable = pc.getRenderer().unitOverlay.reachable;
      let best: any = null;
      for (const [index, cost] of reachable.entries()) {
        const tx = index % w.size;
        const ty = Math.floor(index / w.size);
        const p = pc.worldToScreen(tx + 0.5, ty + 0.5);
        if (p.x < 30 || p.x > innerWidth - 30 || p.y < 170 || p.y > innerHeight - 250) continue;
        if (!best || cost > best.cost) best = { x: tx, y: ty, index, cost, sx: p.x, sy: p.y };
      }
      return best || null;
    }, [setup.id]);
    expect(target).toBeTruthy();
    await page.mouse.click(target.sx, target.sy);
    await wait(450);
    const preview = await page.evaluate(([id]: [number]) => {
      const unit = (window as any).__pocketCivilization.getWorld().units.find((entry: any) => entry.id === id);
      return { x: unit.x, y: unit.y, action: (document.querySelector('.pc-camp-action')?.textContent || '').trim() };
    }, [setup.id]);
    expect(preview).toEqual({ x: setup.x, y: setup.y, action: 'Move here · 1 turn' });
    await page.mouse.click(target.sx, target.sy);
    await wait(450);
    const after = await page.evaluate(([beforeCount]: [number]) => {
      const pc = (window as any).__pocketCivilization;
      const w = pc.getWorld();
      const unit = w.units.find((entry: any) => entry.id === w.units.find((u: any) => u.type === 'scout' && u.kingdomId === w.campaign.kingdomId)?.id);
      return {
        x: unit.x,
        y: unit.y,
        explored: w.explored.reduce((sum: number, value: number) => sum + (value ? 1 : 0), 0),
        panelOpen: Boolean(document.querySelector('.pc-camp-unit-card')),
      };
    }, [before]);
    expect(`${after.x},${after.y}`).toBe(`${target.x},${target.y}`);
    expect(after.explored).toBeGreaterThan(before);
    expect(after.panelOpen).toBe(true);
    expect(errors).toEqual([]);
  }, 60000);

  test('producing settlers, moving them to a suggested site, and founding a city raises the city chip to two', async () => {
    const { page, errors } = await openCampaignPage({ reduceMotion: true });
    await setCampaign(page, 'D-SETTLER');
    await page.evaluate(`(async () => {
      const pc = window.__pocketCivilization;
      const w = pc.getWorld();
      const CS = await import('./engine/campaign-state.js');
      const E = await import('./engine/entities.js');
      const S = await import('./engine/settlements.js');
      const player = CS.playerKingdom(w);
      const capital = w.maps.settlements.get(player.capitalId);
      for (let i = 0; i < 4; i += 1) {
        E.createHuman(w, { x: capital.x, y: capital.y, age: 24 + i, sex: i % 2 ? 'm' : 'f', homeId: capital.id, kingdomId: player.id });
      }
      S.updatePopulation(w, capital);
      S.assignJobs(w, capital);
      capital.resources.food = 120;
      capital.resources.wood = 120;
      capital.resources.stone = 80;
      capital.resources.iron = 20;
    })()`);
    await page.click('[data-tab="cities"]');
    await page.waitForSelector('.pc-camp-prod-row[data-item="settlers"]');
    const groups = await page.$$eval('.pc-camp-group-h', (nodes) => nodes.map((node) => node.getAttribute('data-group')));
    expect(groups).toEqual(['units', 'buildings']);
    const settlersRow = await page.$eval('.pc-camp-prod-row[data-item="settlers"]', (node) => ({
      disabled: (node as HTMLButtonElement).disabled,
      text: node.textContent || '',
    }));
    expect(settlersRow.disabled).toBe(false);
    await page.click('.pc-camp-prod-row[data-item="settlers"]');
    await page.waitForFunction(() => !document.querySelector('.pc-sheet'));
    await page.evaluate(`(async () => {
      const pc = window.__pocketCivilization;
      const w = pc.getWorld();
      const CS = await import('./engine/campaign-state.js');
      const U = await import('./engine/units.js');
      const player = CS.playerKingdom(w);
      const entry = Object.values(w.campaign.production).find((value) => value.item === 'settlers');
      entry.saved = { settlers: U.UNIT_INFO.settlers.work - 0.5 };
      await pc.endTurn();
    })()`);
    const settler = await page.evaluate(`(() => {
      const w = window.__pocketCivilization.getWorld();
      const unit = w.units.find((u) => u.type === 'settlers' && u.kingdomId === w.campaign.kingdomId);
      return unit ? { id: unit.id, x: unit.x, y: unit.y } : null;
    })()`);
    expect(settler).toBeTruthy();
    const site = await page.evaluate(`(async () => {
      const pc = window.__pocketCivilization;
      const w = pc.getWorld();
      const U = await import('./engine/units.js');
      const sites = U.suggestedSites(w, ${settler.id}, 1);
      return sites[0] || null;
    })()`);
    expect(site).toBeTruthy();
    // The big button alone shows the best site, then sends the settlers there.
    await page.evaluate(([id]: [number]) => (window as any).__pocketCivilization.selectUnit(id), [settler.id]);
    await page.waitForSelector('.pc-camp-action[data-order="site"]');
    await page.click('.pc-camp-action');
    await page.waitForSelector('.pc-camp-action[data-order="depart"]');
    expect(await page.$('.pc-camp-unit-path')).toBeTruthy();
    await page.click('.pc-camp-action');
    await wait(200);
    {
      for (let turn = 0; turn < 10; turn += 1) {
        const atSite = await page.evaluate(([unitId, sx, sy]: [number, number, number]) => {
          const w = (window as any).__pocketCivilization.getWorld();
          const unit = w.units.find((entry: any) => entry.id === unitId);
          return !unit || (unit.x === sx && unit.y === sy);
        }, [settler.id, site.x, site.y]);
        if (atSite) break;
        await page.evaluate(() => (window as any).__pocketCivilization.endTurn());
        await wait(80);
      }
    }
    const arrived = await page.evaluate(([unitId, sx, sy]: [number, number, number]) => {
      const w = (window as any).__pocketCivilization.getWorld();
      const unit = w.units.find((entry: any) => entry.id === unitId);
      return Boolean(unit && unit.x === sx && unit.y === sy);
    }, [settler.id, site.x, site.y]);
    expect(arrived).toBe(true);
    await page.evaluate(([sx, sy]: [number, number]) => {
      (window as any).__pocketCivilization.setCamera(sx + 0.5, sy + 0.5, 16);
    }, [site.x, site.y]);
    await wait(250);
    if (!await page.$('.pc-camp-unit-card')) await tapWorld(page, site.x + 0.5, site.y + 0.5);
    await page.waitForSelector('.pc-camp-unit-card[data-type="settlers"]');
    await page.waitForSelector('.pc-camp-action[data-order="found"]');
    await page.click('.pc-camp-action');
    await wait(250);
    const founded = await page.evaluate(() => {
      const w = (window as any).__pocketCivilization.getWorld();
      const player = w.kingdoms.find((kingdom: any) => kingdom.id === w.campaign.kingdomId);
      const cities = w.settlements.filter((settlement: any) => settlement.alive && settlement.kingdomId === player.id);
      return {
        chip: document.querySelector('[data-chip="cities"] .pc-camp-chip-value')?.textContent || '',
        cities: cities.length,
        panelGone: !document.querySelector('.pc-camp-unit-card'),
      };
    });
    expect(founded.chip).toBe('2');
    expect(founded.cities).toBe(2);
    expect(founded.panelGone).toBe(true);
    expect(errors).toEqual([]);
  }, 90000);

  test('long numbers, long research and 12 cities never clip chips or tab labels on compact screens', async () => {
    for (const { width, height } of [{ width: 320, height: 568 }, { width: 375, height: 667 }, { width: 390, height: 844 }]) {
      for (const locale of ['en-US', 'ko-KR']) {
        const { page, errors } = await openCampaignPage({ width, height, locale, scheme: 'light' });
        await setCampaign(page, `D-TEXT-${width}-${locale}`);
        await page.evaluate(`(async () => {
          const pc = window.__pocketCivilization;
          const w = pc.getWorld();
          const CS = await import('./engine/campaign-state.js');
          const B = await import('./engine/settlements.js');
          const player = CS.playerKingdom(w);
          const capital = w.maps.settlements.get(player.capitalId);
          player.treasury = 2330;
          player.tech = {
            agriculture: 8, construction: 7, mining: 8, transport: 6,
            trade: 6, medicine: 6, military: 6, governance: 6,
          };
          for (let i = 0; i < 6; i += 1) B.addBuildingInstantly(w, capital, 'market');
          capital.population = 94;
          capital.stability = 99;
          capital.soldiers = 0;
          capital.resources.food = 1000;
          capital.resources.wood = 200;
          capital.resources.stone = 200;
          capital.jobCounts = { ...(capital.jobCounts || {}), scholar: 3 };
          capital.capital = true;
          w.campaign.research = 'construction';
          w.campaign.production[capital.id] = {
            item: 'settlers', stalled: 0, started: true, saved: { settlers: 20 },
          };
          for (let i = 0; i < 11; i += 1) {
            const clone = {
              ...capital,
              id: 9000 + i,
              name: 'Outpost' + i,
              capital: false,
              buildingIds: [],
              jobCounts: {},
              population: 0,
              stability: 99,
              resources: { food: 1000, wood: 0, stone: 0, iron: 0, gold: 0, tools: 0, weapons: 0, goods: 0 },
              x: capital.x + 20 + i,
              y: capital.y,
            };
            w.settlements.push(clone);
            w.maps.settlements.set(clone.id, clone);
            w.campaign.production[clone.id] = { item: 'wealth', stalled: 0 };
          }
        })()`);
        await wait(450);
        const data = await page.evaluate(() => {
          const text = (selector: string) => document.querySelector(selector)?.textContent || '';
          const leaf = [...document.querySelectorAll('.pc-camp-chip *, .pc-camp-tab-name, .pc-camp-tab-status')]
            .filter((node: any) => node.offsetParent && !node.children.length)
            .map((node: any) => ({
              cls: node.className,
              text: node.textContent || '',
              scroll: node.scrollWidth,
              client: node.clientWidth,
            }));
          return {
            science: text('[data-chip="science"]'),
            gold: text('[data-chip="gold"]'),
            cities: text('[data-chip="cities"]'),
            tabs: [...document.querySelectorAll('.pc-camp-tab')].map((tab: any) => ({
              id: tab.dataset.tab,
              name: tab.querySelector('.pc-camp-tab-name')?.textContent || '',
              status: tab.querySelector('.pc-camp-tab-status')?.textContent || '',
              title: tab.getAttribute('title') || '',
            })),
            clipped: leaf.filter((node: any) => node.scroll > node.client + 1),
          };
        });
        expect(data.gold.replace(/,/g, '')).toContain('2330');
        // Trade technology 6 adds 48% to the 27.6 the cities earn.
        expect(data.gold).toMatch(/\+40\.9/);
        expect(data.science).toContain('+12.0');
        expect(data.cities).toContain('12');
        const cityTab = data.tabs.find((tab: any) => tab.id === 'cities');
        const researchTab = data.tabs.find((tab: any) => tab.id === 'research');
        expect(cityTab.status).toMatch(locale === 'ko-KR' ? /^\d+턴$/ : /^\d+ turns?$/);
        expect(cityTab.title).toContain(locale === 'ko-KR' ? '정착민' : 'Settlers');
        expect(researchTab.status).toMatch(locale === 'ko-KR' ? /^\d+턴$/ : /^\d+ turns?$/);
        expect(researchTab.title).toContain(locale === 'ko-KR' ? '건축 VIII' : 'Construction VIII');
        expect(researchTab.title).toContain(locale === 'ko-KR' ? '12턴' : '12 turns');
        expect(data.clipped).toEqual([]);
        expect(errors).toEqual([]);
      }
    }
  }, 120000);

  test('a settler fits itself and its first suggested site between the bars, and explains when no site is revealed', async () => {
    for (const { width, height } of [{ width: 320, height: 568 }, { width: 375, height: 667 }, { width: 390, height: 844 }]) {
      for (const locale of ['en-US', 'ko-KR']) {
        const { page, errors } = await openCampaignPage({ width, height, locale, reduceMotion: true });
        await setCampaign(page, `D-SITE-${width}-${locale}`);
        const setup = await page.evaluate(`(async () => {
          const pc = window.__pocketCivilization;
          const w = pc.getWorld();
          const F = await import('./engine/fog.js');
          const U = await import('./engine/units.js');
          const CS = await import('./engine/campaign-state.js');
          const player = CS.playerKingdom(w);
          const capital = w.maps.settlements.get(player.capitalId);
          for (let i = 0; i < 8; i += 1) F.revealAround(w, capital.x, capital.y, 14);
          F.refreshVision(w);
          const unit = U.createUnit(w, 'settlers', player.id, Math.floor(capital.x), Math.floor(capital.y));
          let site = U.suggestedSites(w, unit.id, 1)[0] || null;
          for (let r = 1; r <= 8 && !site; r += 1) {
            for (let dy = -r; dy <= r && !site; dy += 1) {
              for (let dx = -r; dx <= r && !site; dx += 1) {
                if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
                unit.x = Math.floor(capital.x) + dx;
                unit.y = Math.floor(capital.y) + dy;
                site = U.suggestedSites(w, unit.id, 1)[0] || null;
              }
            }
          }
          pc.setCamera((capital.x + 48) % w.size, capital.y, 24);
          await pc.selectUnit(unit.id);
          await new Promise((resolve) => setTimeout(resolve, 120));
          const renderer = pc.getRenderer();
          const top = document.querySelector('.pc-top').getBoundingClientRect();
          const bottom = document.querySelector('.pc-camp-float').getBoundingClientRect();
          const unitPoint = pc.worldToScreen(unit.x + 0.5, unit.y + 0.5);
          const sitePoint = site ? pc.worldToScreen(site.x + 0.5, site.y + 0.5) : null;
          const hit = (p) => (p ? document.elementFromPoint(p.x, p.y)?.tagName || '' : 'missing');
          const fog = U.suggestedSites(w, unit.id, 1);
          return {
            unitId: unit.id, site,
            mapTop: Math.round(top.bottom), mapBottom: Math.round(bottom.top),
            unitPoint, sitePoint, unitHit: hit(unitPoint), siteHit: hit(sitePoint),
            width: renderer.width, height: renderer.height,
            fogCount: fog.length,
          };
        })()`);
        expect(setup.site).toBeTruthy();
        expect(setup.fogCount).toBeGreaterThan(0);
        for (const label of ['unit', 'site']) {
          const p = label === 'unit' ? setup.unitPoint : setup.sitePoint;
          expect({ label, x: Math.round(p.x), y: Math.round(p.y), hit: label === 'unit' ? setup.unitHit : setup.siteHit }).toEqual({
            label,
            x: Math.round(p.x),
            y: Math.round(p.y),
            hit: 'CANVAS',
          });
          expect(p.x).toBeGreaterThanOrEqual(4);
          expect(p.x).toBeLessThanOrEqual(width - 4);
          expect(p.y).toBeGreaterThanOrEqual(setup.mapTop + 4);
          expect(p.y).toBeLessThanOrEqual(setup.mapBottom - 4);
        }
        await page.evaluate(`(async () => {
          const pc = window.__pocketCivilization;
          const w = pc.getWorld();
          const F = await import('./engine/fog.js');
          const U = await import('./engine/units.js');
          const CS = await import('./engine/campaign-state.js');
          const player = CS.playerKingdom(w);
          w.explored.fill(0);
          document.querySelector('.pc-camp-unit-close')?.click();
          await pc.selectUnit(${setup.unitId});
          await new Promise((resolve) => setTimeout(resolve, 80));
          window.__fogSites = U.suggestedSites(w, ${setup.unitId}, 1).length;
        })()`);
        const fogged = await page.evaluate(() => ({
          fogSites: (window as any).__fogSites,
          note: document.querySelector('.pc-camp-unit-card .pc-camp-unit-nosites')?.textContent || '',
        }));
        expect(fogged.fogSites).toBe(0);
        expect(fogged.note).toBe(locale === 'ko-KR'
          ? '도시를 세울 자리가 아직 안 보여요. 정찰로 땅을 더 밝혀 보세요.'
          : 'No good city site in sight yet. Scout to reveal more land.');
        expect(errors).toEqual([]);
      }
    }
  }, 120000);

  test('a settler route keeps the card height, leaves the site tappable, and the big button departs', async () => {
    for (const { width, height, locale } of [
      { width: 320, height: 568, locale: 'ko-KR' },
      { width: 375, height: 667, locale: 'en-US' },
    ]) {
      const { page, errors } = await openCampaignPage({ width, height, locale, scheme: 'light', reduceMotion: true });
      await setCampaign(page, `F-ROUTE-${width}-${locale}`);
      const setup = await page.evaluate(`(async () => {
        const pc = window.__pocketCivilization;
        const w = pc.getWorld();
        const CS = await import('./engine/campaign-state.js');
        const U = await import('./engine/units.js');
        const F = await import('./engine/fog.js');
        const player = CS.playerKingdom(w);
        const capital = w.maps.settlements.get(player.capitalId);
        for (let i = 0; i < 8; i += 1) F.revealAround(w, capital.x, capital.y, 14);
        F.refreshVision(w);
        const unit = U.createUnit(w, 'settlers', player.id, Math.floor(capital.x), Math.floor(capital.y));
        pc.setCamera((capital.x + 48) % w.size, capital.y, 24);
        await pc.selectUnit(unit.id);
        await new Promise((resolve) => setTimeout(resolve, 150));
        const site = U.suggestedSites(w, unit.id, 1)[0];
        const point = site ? pc.worldToScreen(site.x + 0.5, site.y + 0.5) : null;
        const slot = document.querySelector('.pc-camp-units');
        return {
          unitId: unit.id, site, point,
          slotHeight: slot ? slot.getBoundingClientRect().height : null,
        };
      })()`);
      expect(setup.site).toBeTruthy();
      await page.touchscreen.tap(setup.point.x, setup.point.y);
      await wait(300);
      const afterTap = await page.evaluate(([sx, sy]: [number, number]) => {
        const pc = (window as any).__pocketCivilization;
        const point = pc.worldToScreen(sx + 0.5, sy + 0.5);
        const top = document.elementFromPoint(point.x, point.y);
        const slot = document.querySelector('.pc-camp-units') as HTMLElement;
        const path = document.querySelector('.pc-camp-unit-card .pc-camp-unit-path');
        return {
          hit: top?.tagName || '',
          pathVisible: Boolean(path),
          slotsHeight: slot ? slot.getBoundingClientRect().height : null,
          depart: (document.querySelector('.pc-camp-action')?.textContent || '').trim(),
        };
      }, [setup.site.x, setup.site.y]);
      expect(afterTap.pathVisible).toBe(true);
      expect(afterTap.hit).toBe('CANVAS');
      expect(Math.abs(afterTap.slotsHeight - setup.slotHeight)).toBeLessThanOrEqual(1);
      expect(afterTap.depart).toMatch(locale === 'ko-KR' ? /^여기로 이동 · \d+턴$/ : /^Move here · \d+ turns?$/);
      const beforeUnit = await page.evaluate(([id]: [number]) => {
        const w = (window as any).__pocketCivilization.getWorld();
        const unit = w.units.find((entry: any) => entry.id === id);
        return { x: unit.x, y: unit.y, goal: unit.goal };
      }, [setup.unitId]);
      await page.click('.pc-camp-action');
      await wait(300);
      const afterUnit = await page.evaluate(([id]: [number]) => {
        const w = (window as any).__pocketCivilization.getWorld();
        const unit = w.units.find((entry: any) => entry.id === id);
        return { x: unit.x, y: unit.y, goal: unit.goal };
      }, [setup.unitId]);
      expect(afterUnit.goal !== null || afterUnit.x !== beforeUnit.x || afterUnit.y !== beforeUnit.y).toBe(true);
      expect(errors).toEqual([]);
    }
  }, 120000);

  test('a settler on its own city land gets friendly own-city guidance, not a red foreign-land error', async () => {
    for (const locale of ['ko-KR', 'en-US']) {
      const { page, errors } = await openCampaignPage({ width: 320, height: 568, locale, scheme: 'dark' });
      await setCampaign(page, `F-OWN-LAND-${locale}`);
      const info = await page.evaluate(`(async () => {
        const pc = window.__pocketCivilization;
        const w = pc.getWorld();
        const CS = await import('./engine/campaign-state.js');
        const U = await import('./engine/units.js');
        const F = await import('./engine/fog.js');
        const player = CS.playerKingdom(w);
        const capital = w.maps.settlements.get(player.capitalId);
        for (let i = 0; i < 8; i += 1) F.revealAround(w, capital.x, capital.y, 14);
        const unit = U.createUnit(w, 'settlers', player.id, Math.floor(capital.x), Math.floor(capital.y));
        await pc.selectUnit(unit.id);
        await new Promise((resolve) => setTimeout(resolve, 100));
        const reason = document.querySelector('.pc-camp-unit-card .pc-camp-unit-reason');
        const probe = document.createElement('span');
        probe.style.color = 'var(--pc-danger)';
        document.querySelector('.pc-stage').append(probe);
        const danger = getComputedStyle(probe).color;
        probe.remove();
        return { text: reason?.textContent || '', color: reason ? getComputedStyle(reason).color : '', danger };
      })()`);
      expect(info.text).toBe(locale === 'ko-KR'
        ? '다른 도시와 너무 가까워요. 추천 자리로 옮기세요.'
        : 'Too close to another city. Move to the marked site.');
      expect(info.color).not.toBe(info.danger);
      expect(errors).toEqual([]);
    }
  }, 90000);

  test('fog hides an unexplored rival city so tapping it reveals no name or city sheet', async () => {
    const { page, errors } = await openCampaignPage();
    await setCampaign(page, 'D-FOG-HIDE');
    const rival = await page.evaluate(() => {
      const pc = (window as any).__pocketCivilization;
      const w = pc.getWorld();
      const player = w.kingdoms.find((kingdom: any) => kingdom.id === w.campaign.kingdomId);
      const enemy = w.kingdoms.find((kingdom: any) => kingdom.active && kingdom.id !== player.id);
      const capital = w.maps.settlements.get(enemy.capitalId);
      pc.setCamera(capital.x, capital.y, 16);
      return { id: capital.id, name: enemy.name, x: capital.x, y: capital.y, explored: Boolean(w.explored[Math.floor(capital.y) * w.size + Math.floor(capital.x)]) };
    });
    expect(rival.explored).toBe(false);
    await wait(300);
    const labels = await page.evaluate(() => (window as any).__pocketCivilization.getRenderer().lastLabels.map((label: any) => label.id));
    expect(labels).not.toContain(rival.id);
    await tapWorld(page, rival.x, rival.y);
    await wait(220);
    const after = await page.evaluate(([name, id, rx, ry]: [string, number, number, number]) => {
      const pc = (window as any).__pocketCivilization;
      const w = pc.getWorld();
      return {
        sheet: Boolean(document.querySelector('.pc-sheet')),
        bodyText: document.body.innerText,
        met: w.campaign.met.slice(),
        explored: Boolean(w.explored[Math.floor(ry) * w.size + Math.floor(rx)]),
        labels: pc.getRenderer().lastLabels.map((label: any) => label.id),
        name,
      };
    }, [rival.name, rival.id, rival.x, rival.y]);
    expect(after.sheet).toBe(false);
    expect(after.bodyText).not.toContain(after.name);
    expect(after.met).toEqual([]);
    expect(after.explored).toBe(false);
    expect(after.labels).not.toContain(rival.id);
    expect(errors).toEqual([]);
  }, 50000);

  test('a besieged city shows its siege percent in the label and city sheet', async () => {
    const { page, errors } = await openCampaignPage();
    await setCampaign(page, 'D-SIEGE-UI');
    const info = await page.evaluate(() => {
      const pc = (window as any).__pocketCivilization;
      const w = pc.getWorld();
      const player = w.kingdoms.find((kingdom: any) => kingdom.id === w.campaign.kingdomId);
      const capital = w.maps.settlements.get(player.capitalId);
      capital.siege = 60;
      const label = pc.getRenderer().labelDetail(capital);
      pc.openSettlement(capital.id);
      return { label, id: capital.id };
    });
    expect(info.label).toBe('Siege 60%');
    await page.waitForSelector('.pc-siege-meter');
    const sheet = await page.evaluate(() => ({
      text: document.querySelector('.pc-siege-meter')?.textContent || '',
      width: (document.querySelector('.pc-siege-meter .pc-meter-fill') as HTMLElement | null)?.style.width || '',
    }));
    expect(sheet.text).toContain('Siege 60%');
    expect(sheet.width).toBe('60%');
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => !document.querySelector('.pc-sheet'));
    expect(errors).toEqual([]);
  }, 40000);

  test('a war attack shows the damage preview and applies the same result on screen', async () => {
    const { page, errors } = await openCampaignPage();
    await setCampaign(page, 'D-ATTACK');
    const staged = await page.evaluate(`(async () => {
      const pc = window.__pocketCivilization;
      const w = pc.getWorld();
      const CS = await import('./engine/campaign-state.js');
      const D = await import('./engine/diplomacy.js');
      const U = await import('./engine/units.js');
      const F = await import('./engine/fog.js');
      const T = await import('./engine/terrain.js');
      const player = CS.playerKingdom(w);
      const rival = w.kingdoms.find((k) => k.active && k.id !== player.id);
      D.ensureRelation(w, player, rival);
      for (const [a, b] of [[player, rival], [rival, player]]) {
        a.relations[b.id].state = 'war';
        a.relations[b.id].score = -70;
        a.relations[b.id].since = w.tick;
        a.relations[b.id].warStart = w.tick;
      }
      player.atWar = true;
      rival.atWar = true;
      if (!w.campaign.met.includes(rival.id)) w.campaign.met.push(rival.id);
      const capital = w.maps.settlements.get(rival.capitalId);
      F.revealAround(w, capital.x, capital.y, 7);
      let spot = null;
      for (let r = 2; r <= 3 && !spot; r += 0.2) {
        for (let a = 0; a < 16 && !spot; a += 1) {
          const x = Math.floor(capital.x + Math.cos(a * Math.PI / 8) * r);
          const y = Math.floor(capital.y + Math.sin(a * Math.PI / 8) * r);
          if (x < 1 || y < 1 || x >= w.size - 1 || y >= w.size - 1) continue;
          const index = y * w.size + x;
          if (!T.isLandCode(w.terrain[index])) continue;
          if ((w.settlements || []).some((s) => s.alive && Math.floor(s.x) === x && Math.floor(s.y) === y)) continue;
          if ((w.buildings || []).some((b) => b.x === x && b.y === y)) continue;
          if ((w.units || []).some((u) => u.x === x && u.y === y)) continue;
          if (Math.hypot(x + 0.5 - capital.x, y + 0.5 - capital.y) > 3) continue;
          w.terrain[index] = T.TERRAIN.GRASS;
          spot = { x, y };
        }
      }
      if (spot) {
        const unit = U.createUnit(w, 'warriors', player.id, spot.x, spot.y);
        F.refreshVision(w);
        pc.setCamera(spot.x + 0.5, spot.y + 0.5, 16);
        return { unitId: unit.id, playerId: player.id, x: spot.x, y: spot.y, capX: capital.x, capY: capital.y, capId: capital.id, capOwner: capital.kingdomId, defense: U.cityDefense(w, capital) };
      }
      return null;
    })()`);
    expect(staged).toBeTruthy();
    await wait(300);
    await page.evaluate(([unitId]: [number]) => (window as any).__pocketCivilization.selectUnit(unitId), [staged.unitId]);
    await wait(220);
    await tapWorld(page, staged.capX + 0.2, staged.capY + 0.2);
    await page.waitForSelector('.pc-camp-unit-preview');
    const preview = await page.$eval('.pc-camp-unit-preview', (node: Element) => node.textContent || '');
    const numbers = (preview.match(/\d+/g) || []).map(Number);
    expect(numbers.length).toBeGreaterThanOrEqual(2);
    const [damageToTarget, damageToUnit] = numbers;
    expect((await actionState(page)).text).toBe('Attack');
    await page.click('.pc-camp-action');
    await page.waitForSelector('.pc-camp-unit-result');
    const result = await page.evaluate(([unitId, capId, defense]: [number, number, number]) => {
      const w = (window as any).__pocketCivilization.getWorld();
      const unit = w.units.find((entry: any) => entry.id === unitId);
      const cap = w.maps.settlements.get(capId);
      return {
        text: document.querySelector('.pc-camp-unit-result')?.textContent || '',
        toast: document.querySelector('.mk-toast')?.textContent || '',
        siege: cap ? cap.siege || 0 : -1,
        owner: cap?.kingdomId || 0,
        unitMoves: unit ? unit.moves : -1,
        unitHp: unit ? unit.hp : -1,
        defense,
      };
    }, [staged.unitId, staged.capId, staged.defense]);
    expect(result.text).toContain(String(damageToTarget));
    expect(result.text).toContain(String(damageToUnit));
    expect(result.unitMoves).toBe(0);
    if (result.owner === staged.capOwner) {
      expect(result.siege).toBe(Math.min(100, damageToTarget));
    } else {
      expect(result.owner).toBe(staged.playerId);
    }
    expect(errors).toEqual([]);
  }, 50000);

  test('dragging the map pans the camera without moving the selected unit and a pinch keeps the selection', async () => {
    const { page, errors } = await openCampaignPage();
    await setCampaign(page, 'D-DRAG-PINCH');
    const scout = await page.evaluate(() => {
      const pc = (window as any).__pocketCivilization;
      const w = pc.getWorld();
      const unit = w.units.find((entry: any) => entry.kingdomId === w.campaign.kingdomId && entry.type === 'scout');
      pc.setCamera(unit.x + 0.5, unit.y + 0.5, 16);
      return { id: unit.id, x: unit.x, y: unit.y };
    });
    await wait(250);
    await page.evaluate(([id]: [number]) => (window as any).__pocketCivilization.selectUnit(id), [scout.id]);
    await wait(200);
    expect(await page.$('.pc-camp-unit-card[data-type="scout"]')).toBeTruthy();
    const camera0 = await page.evaluate(() => (window as any).__pocketCivilization.getCamera());
    await page.mouse.move(195, 420);
    await page.mouse.down();
    await page.mouse.move(120, 360, { steps: 6 });
    await page.mouse.up();
    await wait(200);
    const afterDrag = await page.evaluate(([id]: [number]) => {
      const pc = (window as any).__pocketCivilization;
      const w = pc.getWorld();
      const unit = w.units.find((entry: any) => entry.id === id);
      return {
        camera: pc.getCamera(),
        x: unit.x,
        y: unit.y,
        panel: Boolean(document.querySelector('.pc-camp-unit-card[data-type="scout"]')),
      };
    }, [scout.id]);
    expect(Math.abs(afterDrag.camera.x - camera0.x) + Math.abs(afterDrag.camera.y - camera0.y)).toBeGreaterThan(0.5);
    expect(`${afterDrag.x},${afterDrag.y}`).toBe(`${scout.x},${scout.y}`);
    expect(afterDrag.panel).toBe(true);

    const client = await (page as any).target().createCDPSession();
    const zoom0 = afterDrag.camera.zoom;
    await client.send('Input.dispatchTouchEvent', {
      type: 'touchStart',
      touchPoints: [{ x: 150, y: 360, id: 11 }, { x: 240, y: 460, id: 12 }],
    });
    await wait(60);
    await client.send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: [{ x: 110, y: 330, id: 11 }, { x: 280, y: 490, id: 12 }],
    });
    await wait(60);
    await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await wait(250);
    const afterPinch = await page.evaluate(([id]: [number]) => {
      const pc = (window as any).__pocketCivilization;
      const w = pc.getWorld();
      const unit = w.units.find((entry: any) => entry.id === id);
      return {
        zoom: pc.getCamera().zoom,
        x: unit.x,
        y: unit.y,
        panel: Boolean(document.querySelector('.pc-camp-unit-card[data-type="scout"]')),
        overlaySelected: pc.getRenderer().unitOverlay?.selectedUnitId || 0,
      };
    }, [scout.id]);
    expect(afterPinch.zoom).toBeGreaterThan(zoom0);
    expect(`${afterPinch.x},${afterPinch.y}`).toBe(`${scout.x},${scout.y}`);
    expect(afterPinch.panel).toBe(true);
    expect(afterPinch.overlaySelected).toBe(scout.id);
    expect(errors).toEqual([]);
  }, 50000);

  test('units and buildings are grouped and the settler population reason is a sentence', async () => {
    const { page, errors } = await openCampaignPage();
    await setCampaign(page, 'D-PRODUCTION-GROUPS');
    await page.click('[data-tab="cities"]');
    await page.waitForSelector('.pc-camp-prod-row');
    const sheet = await page.evaluate(() => {
      const groups = [...document.querySelectorAll('.pc-camp-group-h')].map((node) => node.getAttribute('data-group'));
      const rows = [...document.querySelectorAll('.pc-camp-prod-row')].map((node) => ({
        item: (node as HTMLElement).dataset.item,
        kind: (node as HTMLElement).dataset.kind,
        disabled: (node as HTMLButtonElement).disabled,
        blocked: node.querySelector('.pc-camp-blocked')?.textContent || '',
      }));
      // The one recommendation sits above the groups.
      const grouped = [...document.querySelectorAll('.pc-camp-prod-row:not(.large)')];
      const unitIndex = grouped.findIndex((node) => (node as HTMLElement).dataset.kind === 'unit');
      const buildingIndex = grouped.findIndex((node) => (node as HTMLElement).dataset.kind === 'building');
      return { groups, rows, unitIndex, buildingIndex };
    });
    expect(sheet.groups).toEqual(['units', 'buildings']);
    expect(sheet.unitIndex).toBeGreaterThanOrEqual(0);
    expect(sheet.buildingIndex).toBeGreaterThan(sheet.unitIndex);
    expect(sheet.rows.filter((row: any) => row.kind === 'unit').map((row: any) => row.item)).toEqual(['scout', 'warriors', 'settlers']);
    // What cannot be made yet stays folded away at the end.
    const locked = await page.$eval('.pc-camp-locked', (node: Element) => ({
      open: (node as HTMLDetailsElement).open,
      items: [...node.querySelectorAll('.pc-camp-prod-row')].map((row) => (row as HTMLElement).dataset.item),
    }));
    expect(locked.open).toBe(false);
    expect(locked.items).toEqual(sheet.rows.filter((row: any) => row.disabled).map((row: any) => row.item));
    const settlers = sheet.rows.find((row: any) => row.item === 'settlers');
    expect(settlers.disabled).toBe(true);
    expect(settlers.blocked).toContain('population of 14');
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => !document.querySelector('.pc-sheet'));
    await page.click('.pc-icon-btn.pc-menu');
    await page.waitForSelector('.pc-menu-row');
    await page.evaluate(() => {
      const row = [...document.querySelectorAll('.pc-menu-row')].find((node) => (node.textContent || '').includes('How to play')) as HTMLElement | undefined;
      if (!row) throw new Error('Missing help row');
      row.click();
    });
    await page.waitForSelector('.pc-turn-order');
    const help = await page.evaluate(() => ({
      lines: [...document.querySelectorAll('.pc-turn-order li')].map((node) => (node.textContent || '').trim()),
      title: document.querySelector('.pc-section h3')?.textContent || '',
    }));
    expect(help.lines).toHaveLength(4);
    expect(help.lines.every((line: string) => line.length > 10)).toBe(true);
    expect(help.lines[3]).toContain('Next turn');
    expect(errors).toEqual([]);
  }, 40000);

  test('unmet civilizations are hidden in ranking, diplomacy, chronicle and statistics', async () => {
    const { page, errors } = await openCampaignPage();
    await setCampaign(page, 'D-HIDDEN-CIV');
    const rivals = await page.evaluate(() => {
      const w = (window as any).__pocketCivilization.getWorld();
      const player = w.kingdoms.find((kingdom: any) => kingdom.id === w.campaign.kingdomId);
      return w.kingdoms.filter((kingdom: any) => kingdom.active && kingdom.id !== player.id).map((kingdom: any) => kingdom.name);
    });
    expect(rivals.length).toBeGreaterThan(0);
    await page.click('[data-tab="victory"]');
    await page.waitForSelector('.pc-camp-victory-sheet');
    const victory = await page.evaluate(() => ({
      text: document.querySelector('.pc-camp-victory-sheet')?.textContent || '',
      unmet: document.querySelectorAll('.pc-camp-rank.unmet').length,
    }));
    expect(victory.unmet).toBe(rivals.length);
    expect(victory.text).toContain('Unmet civilization');
    for (const name of rivals) expect(victory.text).not.toContain(name);
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => !document.querySelector('.pc-sheet'));
    await page.click('[data-tab="diplomacy"]');
    await page.waitForSelector('.pc-camp-diplomacy-sheet');
    const diplomacy = await page.evaluate(() => ({
      text: document.querySelector('.pc-camp-diplomacy-sheet')?.textContent || '',
      rivals: document.querySelectorAll('.pc-camp-rival').length,
    }));
    expect(diplomacy.rivals).toBe(0);
    expect(diplomacy.text).toContain('No rivals met yet');
    for (const name of rivals) expect(diplomacy.text).not.toContain(name);
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => !document.querySelector('.pc-sheet'));
    await page.evaluate(() => (window as any).__pocketCivilization.openChronicle());
    await page.waitForSelector('.pc-chronicle');
    const chronicle = await page.$eval('.pc-chronicle', (node: Element) => node.textContent || '');
    for (const name of rivals) expect(chronicle).not.toContain(name);
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => !document.querySelector('.pc-sheet'));
    await page.evaluate(() => (window as any).__pocketCivilization.openStats());
    await page.waitForSelector('.pc-stats-sheet');
    const stats = await page.$eval('.pc-stats-sheet', (node: Element) => node.textContent || '');
    for (const name of rivals) expect(stats).not.toContain(name);
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => !document.querySelector('.pc-sheet'));
    await page.evaluate(`(async () => {
      const pc = window.__pocketCivilization;
      const w = pc.getWorld();
      const H = await import('./engine/history.js');
      const rival = w.kingdoms.find((kingdom) => kingdom.active && kingdom.id !== w.campaign.kingdomId);
      const capital = w.maps.settlements.get(rival.capitalId);
      H.recordEvent(w, {
        key: 'warning', category: 'diplomacy', params: { kingdom: rival.name }, severity: 2,
        kingdomId: rival.id, settlementId: capital.id, x: capital.x, y: capital.y,
      });
      H.recordEvent(w, {
        key: 'discovery', category: 'technology', params: { kingdom: rival.name, tech: 'agriculture' }, severity: 1,
        kingdomId: rival.id, settlementId: capital.id, x: capital.x, y: capital.y,
      });
      await pc.endTurn();
    })()`);
    await wait(350);
    const notices = await page.evaluate(() => document.querySelector('.pc-camp-notices')?.textContent || '');
    for (const name of rivals) expect(notices).not.toContain(name);
    expect(errors).toEqual([]);
  }, 60000);

  for (const viewport of [
    { width: 320, height: 568 },
    { width: 375, height: 667 },
    { width: 390, height: 844 },
  ]) {
    test(`unit built notices never cover unit panel buttons at ${viewport.width}x${viewport.height}`, async () => {
      const { page, errors } = await openCampaignPage({
        width: viewport.width, height: viewport.height, locale: 'en-US', scheme: 'light', reduceMotion: true,
      });
      await setCampaign(page, `D-NOTICE-${viewport.width}`);
      await page.evaluate(`(async () => {
        const pc = window.__pocketCivilization;
        const w = pc.getWorld();
        const H = await import('./engine/history.js');
        const CS = await import('./engine/campaign-state.js');
        const player = CS.playerKingdom(w);
        const capital = w.maps.settlements.get(player.capitalId);
        H.recordEvent(w, {
          key: 'unitBuilt', category: 'settlement', params: { settlement: capital.name, unit: 'warriors' },
          severity: 1, settlementId: capital.id, kingdomId: player.id, x: capital.x, y: capital.y,
        });
        await pc.endTurn();
      })()`);
      await page.waitForSelector('.pc-camp-notice');
      await page.evaluate(() => {
        const pc = (window as any).__pocketCivilization;
        const w = pc.getWorld();
        const scout = w.units.find((unit: any) => unit.kingdomId === w.campaign.kingdomId && unit.type === 'scout');
        pc.selectUnit(scout.id);
      });
      await page.waitForSelector('.pc-camp-unit-card');
      await wait(140);
      const buttons = await page.evaluate(() => [...document.querySelectorAll('.pc-camp-unit-card button')].map((node) => {
        const rect = node.getBoundingClientRect();
        const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
        return {
          action: (node as HTMLElement).dataset.unitAction || node.className,
          ok: hit === node || node.contains(hit as Node),
          hit: hit ? String((hit as HTMLElement).className || hit.tagName) : 'nothing',
          w: rect.width,
          h: rect.height,
        };
      }));
      expect(buttons.length).toBeGreaterThan(1);
      for (const button of buttons) {
        expect(button.w).toBeGreaterThanOrEqual(43.5);
        expect(button.h).toBeGreaterThanOrEqual(43.5);
        expect({ action: button.action, ok: button.ok, hit: button.hit }).toEqual({ action: button.action, ok: true, hit: button.hit });
      }
      expect(errors).toEqual([]);
    }, 40000);
  }

  for (const viewport of [
    { width: 320, height: 568 },
    { width: 375, height: 667 },
    { width: 390, height: 844 },
  ]) {
    for (const locale of ['en-US', 'ko-KR']) {
      test(`${viewport.width}x${viewport.height} ${locale}: no overflow, 44px targets, 11px text, no errors`, async () => {
        const { page, errors } = await openCampaignPage({
          width: viewport.width,
          height: viewport.height,
          locale,
          scheme: locale === 'ko-KR' ? 'dark' : 'light',
        });
        await setCampaign(page, `B-SIZE-${viewport.width}-${locale}`);
        await meetRivals(page);
        const action = await actionState(page);
        expect(action.text).toBe(locale === 'ko-KR' ? '연구 선택' : 'Choose research');
        const main = await collectMetrics(page);
        expect(main.scrollWidth).toBeLessThanOrEqual(main.innerWidth);
        expect(main.smallButtons).toEqual([]);
        expect(main.smallFonts).toEqual([]);
        expect(main.clipped).toEqual([]);
        const minimumMapRatio = viewport.width === 320 ? 0.55 : viewport.width === 375 ? 0.62 : 0.68;
        expect(main.gap).toBeGreaterThanOrEqual(viewport.height * minimumMapRatio);
        // Top row: turn line under the civilization name; thin resource chips with 44px touch height.
        const compact = await page.evaluate(() => {
          const turn = document.querySelector('.pc-camp-turn') as HTMLElement;
          const chip = document.querySelector('.pc-camp-chip') as HTMLElement;
          const rect = chip.getBoundingClientRect();
          const cx = rect.left + rect.width / 2;
          let hits = 0;
          for (let y = Math.floor(rect.top - 8); y <= Math.ceil(rect.bottom + 8); y += 1) {
            const hit = document.elementFromPoint(cx, y);
            if (hit === chip || chip.contains(hit as Node)) hits += 1;
          }
          return {
            turnParent: turn.parentElement?.classList.contains('pc-camp-identity-text') || false,
            turnText: turn.textContent || '',
            chipHeight: rect.height,
            chipTouch: hits,
            unitHidden: (document.querySelector('.pc-camp-units') as HTMLElement).hidden,
          };
        });
        expect(compact.turnParent).toBe(true);
        expect(compact.turnText).toMatch(locale === 'ko-KR' ? /^1턴 · 봄, 0년$/ : /^Turn 1 · Spring, Year 0$/);
        expect(compact.chipHeight).toBeLessThanOrEqual(36);
        expect(compact.chipTouch).toBeGreaterThanOrEqual(44);
        expect(compact.unitHidden).toBe(true);
        const guide = await page.$eval('.pc-camp-guide p', (node: Element) => node.textContent || '');
        expect(guide).toContain(locale === 'ko-KR' ? '먼저 연구할 기술을 골라요.' : 'Start with research.');
        // The unit panel above the action button keeps the same map height and sizing rules.
        await page.evaluate(() => {
          const pc = (window as any).__pocketCivilization;
          const w = pc.getWorld();
          const scout = w.units.find((unit: any) => unit.kingdomId === w.campaign.kingdomId && unit.type === 'scout');
          pc.setCamera(scout.x + 0.5, scout.y + 0.5, 16);
          pc.selectUnit(scout.id);
        });
        await wait(220);
        const unitMetrics = await collectMetrics(page);
        expect(await page.$('.pc-camp-unit-card')).toBeTruthy();
        expect(unitMetrics.scrollWidth).toBeLessThanOrEqual(unitMetrics.innerWidth);
        expect(unitMetrics.smallButtons).toEqual([]);
        expect(unitMetrics.smallFonts).toEqual([]);
        expect(unitMetrics.clipped).toEqual([]);
        expect(unitMetrics.gap).toBeGreaterThanOrEqual(viewport.height * minimumMapRatio);
        await page.evaluate(() => (window as any).__pocketCivilization.clearUnitSelection?.());
        // Sheets also obey the same sizing rules.
        await page.click('[data-tab="research"]');
        await page.waitForSelector('.pc-camp-research-row');
        const research = await collectMetrics(page);
        expect(research.scrollWidth).toBeLessThanOrEqual(research.innerWidth);
        expect(research.smallButtons).toEqual([]);
        expect(research.smallFonts).toEqual([]);
        await page.keyboard.press('Escape');
        await page.waitForFunction(() => !document.querySelector('.pc-sheet'));
        await openProductionThroughCities(page);
        const production = await collectMetrics(page);
        expect(production.scrollWidth).toBeLessThanOrEqual(production.innerWidth);
        expect(production.smallButtons).toEqual([]);
        expect(production.smallFonts).toEqual([]);
        await page.keyboard.press('Escape');
        await page.waitForFunction(() => !document.querySelector('.pc-sheet'));
        await page.click('[data-tab="diplomacy"]');
        await page.waitForSelector('.pc-camp-rival');
        const diplomacy = await collectMetrics(page);
        expect(diplomacy.scrollWidth).toBeLessThanOrEqual(diplomacy.innerWidth);
        expect(diplomacy.smallButtons).toEqual([]);
        expect(diplomacy.smallFonts).toEqual([]);
        await page.keyboard.press('Escape');
        await page.waitForFunction(() => !document.querySelector('.pc-sheet'));
        await page.click('[data-tab="victory"]');
        await page.waitForSelector('.pc-camp-victory-sheet');
        const victory = await collectMetrics(page);
        expect(victory.scrollWidth).toBeLessThanOrEqual(victory.innerWidth);
        expect(victory.smallButtons).toEqual([]);
        expect(victory.smallFonts).toEqual([]);
        expect(errors).toEqual([]);
      });
    }
  }
});
