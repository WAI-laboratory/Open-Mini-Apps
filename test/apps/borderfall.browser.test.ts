export {};
/**
 * Browser flows for Borderfall. Opt-in:
 * `MINIAPPS_BROWSER=1 npx jest test/borderfall.browser.test.ts`.
 */
const run = process.env.MINIAPPS_BROWSER ? describe : describe.skip;

run('Borderfall in a browser', () => {
  jest.setTimeout(120000);
  const { createServer } = require('../../tools/preview');
  let browser: any;
  let server: any;
  let url = '';

  async function open({ width = 390, height = 844, scheme = 'dark' } = {}) {
    const page = await browser.newPage();
    const errors: string[] = [];
    page.on('pageerror', (error: Error) => errors.push(error.message));
    page.on('console', (message: any) => message.type() === 'error' && errors.push(message.text()));
    await page.evaluateOnNewDocument(() => Object.defineProperty(navigator, 'language', { get: () => 'en-US' }));
    await page.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: scheme }]);
    await page.setViewport({ width, height, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    await page.goto(url, { waitUntil: 'networkidle0' });
    return { page, errors };
  }

  async function startQuick(page: any) {
    await page.click('.bf-menu-item.is-primary');
    await page.waitForSelector('.bf-setup-cta .bf-button');
    await page.click('.bf-setup-cta .bf-button');
    await page.waitForSelector('.bf-spawn-canvas');
    await page.click('.bf-spawn-actions .bf-button-primary');
    await page.waitForSelector('canvas.bf-canvas');
    await page.waitForSelector('.bf-rush:not([hidden])', { timeout: 15000 });
    await new Promise((resolve) => setTimeout(resolve, 900));
    await page.click('.bf-rush button');
    await page.waitForFunction(() => window.__borderfall?.game?.phase === 'playing', { timeout: 15000 });
    return page.evaluate(() => ({ tick: window.__borderfall.game.tick, tiles: window.__borderfall.game.players[0].tiles }));
  }


  async function clickChip(page: any, label: string) {
    await page.evaluate((text: string) => {
      const chip = [...document.querySelectorAll('.bf-chip')].find((node) => (node.textContent || '').trim() === text);
      if (!chip) throw new Error(`missing chip ${text}`);
      (chip as HTMLElement).click();
    }, label);
    await new Promise((resolve) => setTimeout(resolve, 180));
  }

  async function startFromSetup(page: any) {
    await page.click('.bf-setup-cta .bf-button');
    await page.waitForSelector('.bf-spawn-canvas');
    await page.click('.bf-spawn-actions .bf-button-primary');
    await page.waitForSelector('canvas.bf-canvas');
    await page.waitForSelector('.bf-rush:not([hidden])', { timeout: 15000 });
    await new Promise((resolve) => setTimeout(resolve, 500));
    await page.click('.bf-rush button');
    await page.waitForFunction(() => window.__borderfall?.game?.phase === 'playing', { timeout: 15000 });
  }

  async function centerOnCapital(page: any, zoom = 4.2) {
    await page.evaluate((z: number) => {
      const game = window.__borderfall.game;
      window.__borderfall.renderer.centerOn(game.players[game.humanId].capital, z);
    }, zoom);
    await new Promise((resolve) => setTimeout(resolve, 250));
  }

  async function findNeutralTarget(page: any) {
    return page.evaluate(() => {
      const game = window.__borderfall.game;
      const renderer = window.__borderfall.renderer;
      const world = game.world;
      const human = game.players[game.humanId];
      const camera = renderer.getCamera();
      const canvas = document.querySelector('canvas.bf-canvas');
      const rect = canvas.getBoundingClientRect();
      let best: any = null;
      let bestDistance = Infinity;
      for (let tile = 0; tile < game.owner.length; tile += 1) {
        if (game.owner[tile] !== -1 || (world.terrain[tile] !== 1 && world.terrain[tile] !== 2)) continue;
        const x = tile % world.width;
        const y = Math.floor(tile / world.width);
        const next = [tile - 1, tile + 1, tile - world.width, tile + world.width];
        if (!next.some((n) => n >= 0 && n < game.owner.length && game.owner[n] === human.id)) continue;
        const distance = (x + 0.5 - camera.x) ** 2 + (y + 0.5 - camera.y) ** 2;
        if (distance >= bestDistance) continue;
        bestDistance = distance;
        best = {
          tile,
          x: (x + 0.5 - camera.x) * camera.zoom + rect.width / 2 + rect.left,
          y: (y + 0.5 - camera.y) * camera.zoom + rect.height / 2 + rect.top,
        };
      }
      return best;
    });
  }

  async function findOwnTile(page: any) {
    return page.evaluate(() => {
      const game = window.__borderfall.game;
      const renderer = window.__borderfall.renderer;
      const world = game.world;
      const human = game.players[game.humanId];
      const camera = renderer.getCamera();
      const canvas = document.querySelector('canvas.bf-canvas');
      const rect = canvas.getBoundingClientRect();
      let best: any = null;
      let bestDistance = Infinity;
      for (let tile = 0; tile < game.owner.length; tile += 1) {
        if (game.owner[tile] !== human.id || (world.terrain[tile] !== 1 && world.terrain[tile] !== 2)) continue;
        if (game.buildings.some((building: any) => building.tile === tile)) continue;
        const x = tile % world.width;
        const y = Math.floor(tile / world.width);
        const distance = (x - camera.x) ** 2 + (y - camera.y) ** 2;
        if (distance < bestDistance) {
          bestDistance = distance;
          best = {
            tile,
            x: (x + 0.5 - camera.x) * camera.zoom + rect.width / 2 + rect.left,
            y: (y + 0.5 - camera.y) * camera.zoom + rect.height / 2 + rect.top,
          };
        }
      }
      return best;
    });
  }

  async function flushWrites(page: any) {
    await page.evaluate(async () => {
      const names = ((await indexedDB.databases()) || []).map((db) => db.name || '').filter((name) => name.startsWith('miniapp'));
      for (const name of names) {
        const db: IDBDatabase = await new Promise((resolve, reject) => {
          const request = indexedDB.open(name);
          request.onsuccess = () => resolve(request.result);
          request.onerror = () => reject(request.error);
        });
        if (db.objectStoreNames.contains('kv')) {
          await new Promise((resolve, reject) => {
            const transaction = db.transaction('kv', 'readwrite');
            transaction.oncomplete = resolve;
            transaction.onerror = () => reject(transaction.error);
          });
        }
        db.close();
      }
    });
  }

  beforeAll(async () => {
    browser = await require('puppeteer').launch({ headless: true });
    server = createServer('borderfall');
    await new Promise((resolve) => server.listen(0, resolve));
    url = `http://localhost:${server.address().port}/`;
  });

  afterAll(async () => {
    await browser.close();
    server.close();
  });

  test('starts a quick match with a responsive, non-scrolling canvas', async () => {
    const { page, errors } = await open();
    await page.waitForSelector('.bf-wordmark');
    const started = await startQuick(page);
    expect(started.tiles).toBeGreaterThan(10);
    expect(await page.evaluate(() => window.__borderfall.game.players.length)).toBe(5);
    expect(await page.evaluate(() => document.body.dataset.screen)).toBe('game');
    expect(await page.evaluate(() => document.querySelector('canvas.bf-canvas') !== null)).toBe(true);
    expect(await page.evaluate(() => getComputedStyle(document.querySelector('canvas.bf-canvas')).touchAction)).toBe('none');
    expect(await page.evaluate(() => document.querySelector('.bf-hud')?.textContent || '')).toContain('Land');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    expect(errors).toEqual([]);
    await page.close();
  });

  test('quick-claims neutral border land without opening a sheet', async () => {
    const { page, errors } = await open();
    await startQuick(page);
    await centerOnCapital(page);
    const target = await findNeutralTarget(page);
    expect(target).not.toBeNull();
    const before = await page.evaluate(() => window.__borderfall.game.players[0].tiles);
    await page.mouse.click(target.x, target.y);
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(await page.evaluate(() => document.querySelectorAll('dialog.bf-sheet').length)).toBe(0);
    const state = await page.evaluate(() => ({
      troops: window.__borderfall.game.players[0].troops,
      attacks: window.__borderfall.game.attacks.filter((attack: any) => attack.attacker === 0 && attack.defender === -1).length,
    }));
    expect(state.troops).toBeLessThan(200000);
    expect(state.attacks).toBeGreaterThan(0);
    await page.waitForFunction((tiles: number) => window.__borderfall.game.players[0].tiles > tiles, { timeout: 8000 }, before);
    expect(errors).toEqual([]);
    await page.close();
  });

  test('opens the troop slider for an enemy border and sends troops', async () => {
    const { page, errors } = await open();
    await startQuick(page);
    await centerOnCapital(page);
    const target = await findNeutralTarget(page);
    expect(target).not.toBeNull();
    await page.evaluate((tile: number) => {
      const game = window.__borderfall.game;
      const world = game.world;
      const enemy = game.players[1];
      const x = tile % world.width;
      const y = Math.floor(tile / world.width);
      const ring = [tile, tile - 1, tile + 1, tile - world.width, tile + world.width, tile - world.width - 1, tile - world.width + 1];
      let claimed = 0;
      for (const next of ring) {
        if (next < 0 || next >= game.owner.length) continue;
        if (world.terrain[next] !== 1 && world.terrain[next] !== 2) continue;
        if (game.owner[next] === 0) continue;
        game.owner[next] = 1;
        claimed += 1;
      }
      enemy.tiles += claimed;
      enemy.capital = tile;
      game.mapDirty = true;
    }, target.tile);
    await page.mouse.click(target.x, target.y);
    await page.waitForSelector('dialog.bf-sheet');
    const sheet = await page.$eval('dialog.bf-sheet', (node: Element) => node.textContent || '');
    expect(sheet).toContain('Send');
    expect(sheet).toContain('Attack');
    await page.click('dialog.bf-sheet .bf-sheet-actions .bf-button-primary');
    await new Promise((resolve) => setTimeout(resolve, 400));
    expect(await page.evaluate(() => window.__borderfall.game.players[0].stats.tilesCaptured)).toBeGreaterThan(0);
    expect(errors).toEqual([]);
    await page.close();
  });

  test('builds a city from the dock and opens its own-tile sheet', async () => {
    const { page, errors } = await open();
    await startQuick(page);
    await centerOnCapital(page, 5);
    const own = await findOwnTile(page);
    expect(own).not.toBeNull();
    const goldBefore = await page.evaluate(() => window.__borderfall.game.players[0].gold);
    await page.click('.bf-dock-actions button:nth-child(2)');
    await page.waitForSelector('dialog.bf-sheet .bf-build-card');
    await page.click('dialog.bf-sheet .bf-build-card');
    await page.waitForFunction(() => document.querySelector('.bf-hint:not([hidden])'));
    await page.mouse.click(own.x, own.y);
    await page.waitForSelector('dialog.bf-sheet .bf-sheet-actions .bf-button-primary');
    await page.click('dialog.bf-sheet .bf-sheet-actions .bf-button-primary');
    await page.waitForFunction(() => window.__borderfall.game.buildings.some((building: any) => building.owner === 0 && building.type === 'city'));
    const goldAfter = await page.evaluate(() => window.__borderfall.game.players[0].gold);
    expect(goldAfter).toBeLessThan(goldBefore);
    await page.mouse.click(own.x, own.y);
    await page.waitForSelector('dialog.bf-sheet');
    expect(await page.$eval('dialog.bf-sheet', (node: Element) => node.textContent || '')).toContain('City');
    expect(errors).toEqual([]);
    await page.close();
  });

  test('saves on pause, resumes after a reload and keeps the same tick', async () => {
    const { page, errors } = await open();
    const started = await startQuick(page);
    await page.click('.bf-hud-icon');
    await page.waitForSelector('dialog.bf-sheet');
    await new Promise((resolve) => setTimeout(resolve, 400));
    await flushWrites(page);
    await page.click('dialog.bf-sheet .bf-sheet-actions .bf-button-primary');
    await page.waitForFunction(() => !window.__borderfall.paused);
    await page.reload({ waitUntil: 'networkidle0' });
    await page.waitForSelector('.bf-continue');
    await page.click('.bf-continue');
    await page.waitForSelector('canvas.bf-canvas');
    await page.waitForFunction(() => window.__borderfall.game?.tick > 0);
    const resumed = await page.evaluate(() => ({ tick: window.__borderfall.game.tick, phase: window.__borderfall.game.phase }));
    expect(resumed.tick).toBeGreaterThanOrEqual(started.tick);
    expect(['playing', 'landrush']).toContain(resumed.phase);
    expect(errors).toEqual([]);
    await page.close();
  });

  test('pinch zooms the map and survives landscape rotation', async () => {
    const { page, errors } = await open();
    await startQuick(page);
    await centerOnCapital(page, 3);
    const before = await page.evaluate(() => window.__borderfall.renderer.getCamera().zoom);
    const client = await page.createCDPSession();
    await client.send('Input.dispatchTouchEvent', {
      type: 'touchStart',
      touchPoints: [
        { x: 150, y: 420, id: 1 },
        { x: 240, y: 420, id: 2 },
      ],
    });
    await client.send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: [
        { x: 90, y: 420, id: 1 },
        { x: 300, y: 420, id: 2 },
      ],
    });
    await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await new Promise((resolve) => setTimeout(resolve, 250));
    const after = await page.evaluate(() => window.__borderfall.renderer.getCamera().zoom);
    expect(after).toBeGreaterThan(before);
    await page.setViewport({ width: 844, height: 390, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    await new Promise((resolve) => setTimeout(resolve, 450));
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    expect(await page.evaluate(() => document.querySelector('canvas.bf-canvas').clientWidth)).toBe(844);
    expect(await page.evaluate(() => document.querySelector('.bf-hud') !== null && document.querySelector('.bf-dock') !== null)).toBe(true);
    expect(errors).toEqual([]);
    await page.close();
  });

  test('custom setup starts the chosen terrain, size, rivals and difficulty', async () => {
    const { page, errors } = await open();
    await page.evaluate(() => [...document.querySelectorAll('.bf-menu-item')].find((node) => (node.textContent || '').includes('Custom game'))?.click());
    await page.waitForSelector('.bf-setup-cta .bf-button');
    await clickChip(page, 'Pangaea');
    await clickChip(page, 'Small');
    await clickChip(page, '2');
    await clickChip(page, 'Easy');
    await startFromSetup(page);
    const config = await page.evaluate(() => ({
      mapType: window.__borderfall.game.config.mapType,
      mapSize: window.__borderfall.game.config.mapSize,
      difficulty: window.__borderfall.game.config.difficulty,
      players: window.__borderfall.game.players.length,
      sandbox: window.__borderfall.game.config.sandbox,
    }));
    expect(config.mapType).toBe('pangaea');
    expect(config.mapSize).toBe('small');
    expect(config.difficulty).toBe('easy');
    expect(config.players).toBe(3);
    expect(config.sandbox).toBe(false);
    expect(errors).toEqual([]);
    await page.close();
  });

  test('sandbox turns on unlimited resources, instant build and peaceful AI', async () => {
    const { page, errors } = await open();
    await page.evaluate(() => [...document.querySelectorAll('.bf-menu-item')].find((node) => (node.textContent || '').includes('Sandbox'))?.click());
    await page.waitForSelector('.bf-setup-cta .bf-button');
    await startFromSetup(page);
    await new Promise((resolve) => setTimeout(resolve, 500));
    const state = await page.evaluate(() => ({
      sandbox: window.__borderfall.game.config.sandbox,
      unlimited: window.__borderfall.game.config.unlimited,
      instantBuild: window.__borderfall.game.config.instantBuild,
      aggressiveAI: window.__borderfall.game.config.aggressiveAI,
      gold: window.__borderfall.game.players[0].gold,
      troops: window.__borderfall.game.players[0].troops,
    }));
    expect(state.sandbox).toBe(true);
    expect(state.unlimited).toBe(true);
    expect(state.instantBuild).toBe(true);
    expect(state.aggressiveAI).toBe(false);
    expect(state.gold).toBeGreaterThanOrEqual(2_000_000);
    expect(state.troops).toBeGreaterThan(100_000_000);
    expect(errors).toEqual([]);
    await page.close();
  });

  test('expands the control panel and opens diplomacy', async () => {
    const { page, errors } = await open();
    await startQuick(page);
    await page.click('.bf-dock-actions button:nth-child(4)');
    await page.waitForSelector('.bf-dock-panel:not([hidden])');
    expect(await page.evaluate(() => document.querySelector('.bf-dock-panel')?.textContent || '')).toContain('Your offensives');
    await page.click('.bf-dock-actions button:nth-child(3)');
    await page.waitForSelector('dialog.bf-sheet');
    const rows = await page.$$eval('.bf-diplo-row', (nodes: Element[]) => nodes.length);
    expect(rows).toBe(4);
    expect(await page.$eval('dialog.bf-sheet', (node: Element) => node.textContent || '')).toContain('Propose alliance');
    expect(errors).toEqual([]);
    await page.close();
  });

  test('shows an incoming alliance offer and accepts it', async () => {
    const { page, errors } = await open();
    await startQuick(page);
    await page.evaluate(() => {
      const game = window.__borderfall.game;
      game.allianceRequests.push({
        id: game.next.request++,
        from: 1,
        to: 0,
        createdAt: game.tick,
        expiresAt: game.tick + 900,
      });
    });
    await page.waitForSelector('dialog.bf-sheet', { timeout: 5000 });
    expect(await page.$eval('dialog.bf-sheet', (node: Element) => node.textContent || '')).toContain('Alliance offer');
    await page.evaluate(() => {
      const button = [...document.querySelectorAll('dialog.bf-sheet .bf-button')].find((node) => (node.textContent || '').trim() === 'Accept');
      button?.click();
    });
    await page.waitForFunction(() => window.__borderfall.game.alliances.length > 0, { timeout: 5000 });
    expect(await page.evaluate(() => window.__borderfall.game.alliances.length)).toBe(1);
    expect(errors).toEqual([]);
    await page.close();
  });

  test('shows the victory report when the land threshold is crossed', async () => {
    const { page, errors } = await open();
    await startQuick(page);
    await page.evaluate(() => {
      const game = window.__borderfall.game;
      game.players[0].tiles = Math.ceil(game.world.landTiles * 0.82);
      game.players[0].peakTiles = game.players[0].tiles;
    });
    await page.waitForSelector('.bf-end', { timeout: 8000 });
    const text = await page.$eval('.bf-end', (node: Element) => node.textContent || '');
    expect(text).toContain('Victory');
    expect(text).toContain('Final standings');
    expect(errors).toEqual([]);
    await page.close();
  });

  test('completes a campaign and records it on the campaign screen', async () => {
    const { page, errors } = await open();
    await page.evaluate(() => [...document.querySelectorAll('.bf-menu-item')].find((node) => (node.textContent || '').includes('Campaign'))?.click());
    await page.waitForSelector('.bf-campaign-card');
    await page.evaluate(() => (document.querySelector('.bf-campaign-card') as HTMLElement).click());
    await page.waitForSelector('dialog.bf-sheet');
    await page.evaluate(() => [...document.querySelectorAll('dialog.bf-sheet .bf-button')].find((node) => (node.textContent || '').includes('Begin campaign'))?.click());
    await page.waitForSelector('.bf-spawn-canvas', { timeout: 20000 });
    await page.click('.bf-spawn-actions .bf-button-primary');
    await page.waitForSelector('canvas.bf-canvas');
    await page.waitForSelector('.bf-rush:not([hidden])', { timeout: 15000 });
    await page.click('.bf-rush button');
    await page.waitForFunction(() => window.__borderfall?.game?.phase === 'playing', { timeout: 15000 });
    expect(await page.evaluate(() => window.__borderfall.game.config.scenarioId)).toBe('mongol');
    await page.evaluate(() => {
      const game = window.__borderfall.game;
      game.players[0].tiles = Math.ceil(game.world.landTiles * 0.82);
      game.players[0].peakTiles = game.players[0].tiles;
    });
    await page.waitForSelector('.bf-end', { timeout: 8000 });
    await page.evaluate(() => {
      const button = [...document.querySelectorAll('.bf-end .bf-button')].find((node) => (node.textContent || '').trim() === 'Home');
      button?.click();
    });
    await page.waitForSelector('.bf-wordmark');
    await page.evaluate(() => [...document.querySelectorAll('.bf-menu-item')].find((node) => (node.textContent || '').includes('Campaign'))?.click());
    await page.waitForSelector('.bf-campaign-card');
    expect(await page.$eval('.bf-campaign-card', (node: Element) => node.textContent || '')).toContain('Won');
    expect(errors).toEqual([]);
    await page.close();
  });

  test('terrain repaints on theme changes but not when territory changes', async () => {
    const { page, errors } = await open();
    await startQuick(page);
    await new Promise((resolve) => setTimeout(resolve, 300));
    const before = await page.evaluate(() => window.__borderfall.renderer.getStats());
    expect(before.terrainPaints).toBeGreaterThanOrEqual(1);
    expect(before.terrainScale).toBeGreaterThanOrEqual(2);
    await page.evaluate(() => {
      window.__borderfall.game.mapDirty = true;
    });
    await new Promise((resolve) => setTimeout(resolve, 250));
    const afterTerritory = await page.evaluate(() => window.__borderfall.renderer.getStats());
    expect(afterTerritory.terrainPaints).toBe(before.terrainPaints);
    expect(afterTerritory.ownerPaints).toBeGreaterThan(before.ownerPaints);
    await page.evaluate(() => window.__borderfall.renderer.setTheme('light'));
    await new Promise((resolve) => setTimeout(resolve, 250));
    const afterTheme = await page.evaluate(() => window.__borderfall.renderer.getStats());
    expect(afterTheme.terrainPaints).toBe(before.terrainPaints + 1);
    expect(errors).toEqual([]);
    await page.close();
  });

  test('shows the match report and returns home', async () => {
    const { page, errors } = await open();
    await startQuick(page);
    await page.evaluate(() => {
      const game = window.__borderfall.game;
      game.players[0].alive = false;
      game.players[0].tiles = 0;
    });
    await page.waitForSelector('.bf-end', { timeout: 8000 });
    expect(await page.$eval('.bf-end', (node: Element) => node.textContent || '')).toContain('Defeat');
    await page.evaluate(() => {
      const button = [...document.querySelectorAll('.bf-end .bf-button')].find((node) => (node.textContent || '').trim() === 'Home');
      button?.click();
    });
    await page.waitForSelector('.bf-wordmark');
    expect(await page.evaluate(() => window.__borderfall.screen)).toBe('home');
    expect(errors).toEqual([]);
    await page.close();
  });
});
