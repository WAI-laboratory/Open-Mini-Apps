/** Store screenshots for Map Quiz, driven through the real UI. Not packaged. */

async function seed(page, scenario) {
  await page.waitForSelector('.choice');
  await new Promise((resolve) => setTimeout(resolve, 150));
  await page.evaluate(async (opts) => {
    const quiz = await import('./quiz.js');
    const mapModule = await import('./map.js');
    const [geo, capitals] = await Promise.all([
      fetch('data/countries.json').then((response) => response.json()),
      fetch('data/capitals.json').then((response) => response.json()),
    ]);
    const countries = mapModule.buildMap(geo).countries;
    let round = null;
    for (let seed = opts.seedStart; seed < opts.seedStart + 200; seed += 1) {
      const candidate = quiz.startRound({
        countries,
        capitals,
        mode: opts.mode,
        continent: opts.continent,
        seed,
        missed: [],
      });
      if (!opts.targetIso || candidate.questions.some((question) => question.iso === opts.targetIso)) {
        round = candidate;
        break;
      }
    }
    if (!round) throw new Error('Could not find a screenshot seed');
    if (opts.targetIso) {
      const at = round.questions.findIndex((question) => question.iso === opts.targetIso);
      const [target] = round.questions.splice(at, 1);
      round.questions.splice(opts.index, 0, target);
    }
    const wrong = opts.wrongCount
      ? round.questions.slice(0, opts.wrongCount).map((question) => question.iso)
      : [];
    round = { ...round, index: opts.index, score: opts.score, wrong };
    if (!quiz.cleanRound(round)) throw new Error('Seeded round failed cleanRound');

    const name = (await indexedDB.databases())
      .map((db) => db.name)
      .find((value) => value && value.startsWith('miniapp'));
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open(name);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    await new Promise((resolve, reject) => {
      const tx = db.transaction('kv', 'readwrite');
      const store = tx.objectStore('kv');
      store.put(round, 'round');
      store.put(opts.best, 'best');
      store.put(opts.missed, 'missed');
      store.put({ mode: opts.mode, continent: opts.continent }, 'settings');
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  }, scenario);
  await page.reload({ waitUntil: 'networkidle0' });
  await page.waitForSelector('.choice');
}

module.exports = {
  shots: [
    {
      name: '1-map-europe-light',
      scheme: 'light',
      locale: 'en-US',
      before: async (page) => {
        await seed(page, {
          mode: 'map',
          continent: 'Europe',
          targetIso: 'DE',
          index: 2,
          score: 2,
          wrongCount: 0,
          seedStart: 1,
          best: { 'map:Europe': 8 },
          missed: { map: [], capital: [] },
        });
      },
    },
    {
      name: '2-small-country-dark',
      scheme: 'dark',
      locale: 'en-US',
      before: async (page) => {
        await seed(page, {
          mode: 'map',
          continent: 'Europe',
          targetIso: 'LU',
          index: 4,
          score: 4,
          wrongCount: 0,
          seedStart: 1,
          best: { 'map:Europe': 8 },
          missed: { map: ['IT'], capital: [] },
        });
      },
    },
    {
      name: '3-capital-mode-light',
      scheme: 'light',
      locale: 'en-US',
      before: async (page) => {
        await seed(page, {
          mode: 'capital',
          continent: 'all',
          targetIso: 'BR',
          index: 0,
          score: 0,
          wrongCount: 0,
          seedStart: 1,
          best: {},
          missed: { map: [], capital: [] },
        });
      },
    },
    {
      name: '4-result-dark',
      scheme: 'dark',
      locale: 'en-US',
      before: async (page) => {
        await seed(page, {
          mode: 'map',
          continent: 'all',
          targetIso: 'JP',
          index: 9,
          score: 7,
          wrongCount: 2,
          seedStart: 1,
          best: { 'map:all': 6 },
          missed: { map: [], capital: [] },
        });
        const clicked = await page.evaluate(() => {
          const button = [...document.querySelectorAll('.choice')].find(
            (node) => !node.textContent.includes('Japan'),
          );
          if (!button) return null;
          button.click();
          return button.textContent;
        });
        if (!clicked) throw new Error('Could not pick a wrong choice for the result screenshot');
        await page.waitForSelector('.next-button');
        await page.click('.next-button');
        await page.waitForSelector('.result-card');
        await new Promise((resolve) => setTimeout(resolve, 120));
      },
    },
  ],
};
