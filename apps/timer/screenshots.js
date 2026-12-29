/** Store screenshots for Timer. Not packaged. */

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Clears the saved timer state so each shot starts from a fresh install. */
async function reset(page) {
  await page.evaluate(async () => {
    const names = ((await indexedDB.databases?.()) || [])
      .map((db) => db.name)
      .filter((name) => name && name.startsWith('miniapp'));
    for (const name of names) {
      const db = await new Promise((resolve, reject) => {
        const request = indexedDB.open(name);
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      await new Promise((resolve, reject) => {
        const tx = db.transaction('kv', 'readwrite');
        tx.objectStore('kv').delete('state');
        tx.oncomplete = resolve;
        tx.onerror = () => reject(tx.error);
      });
      db.close();
    }
  });
  await page.reload({ waitUntil: 'networkidle0' });
  await page.waitForSelector('.mk-segments');
}

async function click(page, selector, index = 0) {
  await page.evaluate(
    ({ selector, index }) => {
      const nodes = [...document.querySelectorAll(selector)];
      if (!nodes[index]) throw new Error(`Missing ${selector}[${index}]`);
      nodes[index].click();
    },
    { selector, index },
  );
}

async function tab(page, index) {
  await click(page, '.mk-segments button', index);
  await wait(150);
}

async function preset(page, index) {
  await click(page, '[data-action="preset"]', index);
  await wait(350);
}

module.exports = {
  shots: [
    {
      name: '1-countdown-light',
      scheme: 'light',
      locale: 'en-US',
      before: async (page) => {
        await reset(page);
        await preset(page, 5);
      },
    },
    {
      name: '2-countdown-dark',
      scheme: 'dark',
      locale: 'en-US',
      before: async (page) => {
        await reset(page);
        await preset(page, 3);
        await wait(400);
        await click(page, '[data-action="countdown-toggle"]');
        await wait(200);
      },
    },
    {
      name: '3-stopwatch-light',
      scheme: 'light',
      locale: 'en-US',
      before: async (page) => {
        await reset(page);
        await tab(page, 1);
        await click(page, '[data-action="stopwatch-toggle"]');
        await wait(900);
        await click(page, '[data-action="stopwatch-lap"]');
        await wait(800);
        await click(page, '[data-action="stopwatch-lap"]');
        await wait(350);
      },
    },
    {
      name: '4-pomodoro-dark',
      scheme: 'dark',
      locale: 'en-US',
      before: async (page) => {
        await reset(page);
        await tab(page, 2);
        await click(page, '[data-action="pomodoro-toggle"]');
        await wait(1200);
      },
    },
    {
      name: '5-countdown-ko',
      scheme: 'light',
      locale: 'ko-KR',
      before: async (page) => {
        await reset(page);
        await preset(page, 1);
      },
    },
  ],
};
