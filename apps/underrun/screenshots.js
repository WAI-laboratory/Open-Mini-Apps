/** Store screenshots for Underrun. Not packaged. */
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const STORE_KEY = 'underrun-profile';
const DB_NAME = 'miniapp:com.sobabear.underrun';

async function seedProfile(page, profile) {
  await page.evaluate(async ({ dbName, key, value }) => {
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open(dbName);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    await new Promise((resolve, reject) => {
      const tx = db.transaction('kv', 'readwrite');
      tx.objectStore('kv').put(value, key);
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  }, { dbName: DB_NAME, key: STORE_KEY, value: profile });
  await page.reload({ waitUntil: 'networkidle0' });
  await page.waitForSelector('.ur-title-panel', { timeout: 20000 });
  await wait(350);
}

async function resetProfile(page) {
  await page.evaluate(async (dbName) => {
    await new Promise((resolve) => {
      const request = indexedDB.deleteDatabase(dbName);
      request.onsuccess = resolve;
      request.onerror = resolve;
      request.onblocked = resolve;
    });
  }, DB_NAME);
  await page.reload({ waitUntil: 'networkidle0' });
  await page.waitForSelector('.ur-title-panel', { timeout: 20000 });
  await wait(250);
}

async function stageScene(page, sector, input, seconds) {
  await page.evaluate(({ level, state, duration }) => {
    const app = globalThis.__underrun;
    app.startSector(level);
    app.freeze();
    app.step(duration, state);
  }, { level: sector, state: input, duration: seconds });
  // Let the entry toast finish its real-time timeout while the scene is frozen.
  await wait(1900);
}

module.exports = {
  shots: [
    {
      name: '01-title',
      scheme: 'dark',
      locale: 'en-US',
      before: async (page) => {
        await page.waitForSelector('.ur-title-panel', { timeout: 20000 });
        await wait(300);
        await seedProfile(page, {
          bestScore: 1480,
          bestTimeMs: 754000,
          runs: 2,
          checkpoint: 1,
          checkpointRun: {
            sectorsCleared: 0, systemsRebooted: 0, kills: 0, pickups: 0, elapsedMs: 0,
          },
          sound: true,
        });
      },
    },
    {
      name: '02-sector-3',
      scheme: 'dark',
      locale: 'en-US',
      before: async (page) => {
        await page.waitForSelector('.ur-title-panel', { timeout: 20000 });
        await stageScene(
          page,
          3,
          { move: { x: -0.4, z: -0.5 }, aimAngle: -Math.PI / 2, shoot: true },
          2.4,
        );
      },
    },
    {
      name: '03-sector-clear',
      scheme: 'dark',
      locale: 'en-US',
      before: async (page) => {
        await page.waitForSelector('.ur-title-panel', { timeout: 20000 });
        await page.evaluate(() => {
          const app = globalThis.__underrun;
          app.startSector(1);
          app.freeze();
          app.step(19, { move: { x: 0, z: 0 } });
          app.rebootRemainingSystems();
        });
        await page.waitForSelector('.ur-clear-panel', { timeout: 10000 });
        await wait(1900);
      },
    },
    {
      name: '04-outro',
      scheme: 'dark',
      locale: 'en-US',
      before: async (page) => {
        await page.waitForSelector('.ur-title-panel', { timeout: 20000 });
        await resetProfile(page);
        await page.evaluate(() => {
          const app = globalThis.__underrun;
          app.startSector(3);
          app.freeze();
          app.step(2.4, { move: { x: -0.4, z: -0.5 }, aimAngle: -Math.PI / 2, shoot: true });
          // Prime totals from sectors 1 and 2 so the result card reads like a
          // real campaign finish while sector 3 is cleared through the game flow.
          Object.assign(app.run, {
            sectorsCleared: 2,
            systemsRebooted: 18,
            kills: 23,
            pickups: 2,
            elapsedMs: 191000,
          });
          app.rebootRemainingSystems();
        });
        await page.waitForSelector('.ur-outro-panel', { timeout: 10000 });
        await wait(300);
      },
    },
  ],
};
