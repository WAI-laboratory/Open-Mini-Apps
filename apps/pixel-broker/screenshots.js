/** Store screenshots for Pixel Broker, driven through the real UI. Not packaged. */
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function waitForPainted(page, selector) {
  await page.waitForFunction(
    (css) => {
      const canvas = document.querySelector(css);
      if (!canvas) return false;
      const data = canvas.getContext('2d').getImageData(10, 10, 1, 1).data;
      return data[0] + data[1] + data[2] > 40;
    },
    { timeout: 8000 },
    selector,
  );
}

async function startSeeded(page, scenarioId = 'rookie', seed = 52) {
  await page.evaluate((scenario, value) => window.__pixelBroker.startSeeded(scenario, value), scenarioId, seed);
  await page.waitForSelector('.pb-game');
  await wait(500);
}

async function continueRun(page) {
  await page.waitForSelector('.pb-continue');
  await page.click('.pb-continue .pb-btn-primary');
  await page.waitForSelector('.pb-game');
  await wait(500);
}

/** Play one morning-wire day: sell everything held, buy the best positive wire tip, ring the bell. */
async function followNewsDay(page, { keepReportOpen = false } = {}) {
  const state = await page.evaluate(() => {
    const current = window.__pixelBroker.getState();
    return {
      effects: current.news.effects,
      held: Object.keys(current.positions).filter((id) => current.positions[id].shares > 0),
    };
  });
  for (const ticker of state.held) {
    await page.evaluate((value) => window.__pixelBroker.selectStock(value), ticker);
    await page.click('.pb-chip--all');
    await page.click('.pb-btn-sell');
  }
  const best = Object.entries(state.effects)
    .filter(([, effect]) => effect > 0.005)
    .sort((a, b) => b[1] - a[1])[0];
  if (best) {
    await page.evaluate((value) => window.__pixelBroker.selectStock(value), best[0]);
    await page.click('.pb-chip--max');
    await page.click('.pb-btn-buy');
  }
  await page.click('#pb-bell');
  await page.waitForSelector('dialog.pb-report[open]');
  if (keepReportOpen) return;
  const finished = await page.evaluate(() => window.__pixelBroker.getState().status !== 'playing');
  await page.click('.pb-report-btn');
  if (finished) await page.waitForSelector('.pb-result');
}

async function playFullWin(page) {
  await startSeeded(page, 'rookie', 52);
  for (let day = 1; day <= 12; day += 1) {
    const finished = await page.evaluate(() => window.__pixelBroker.getState().status !== 'playing');
    if (finished) break;
    await followNewsDay(page);
  }
  await page.waitForSelector('.pb-result');
  await wait(900);
}

module.exports = {
  shots: [
    {
      name: '1-home',
      scheme: 'dark',
      locale: 'en-US',
      before: async (page) => {
        await page.waitForSelector('.pb-home');
        await waitForPainted(page, '.pb-hero-canvas');
        await wait(700);
      },
    },
    {
      name: '2-game',
      scheme: 'dark',
      locale: 'en-US',
      before: async (page) => {
        await startSeeded(page, 'rookie', 52);
        // Seven closes bring the run to the morning of Day 8: sunset sky,
        // BOLT held overnight at a profit, and a fresh BREW wire tip.
        for (let day = 1; day <= 7; day += 1) await followNewsDay(page);
        await page.evaluate(() => window.__pixelBroker.selectStock('BOLT'));
        await page.evaluate(() => window.scrollTo(0, 0));
        await wait(900);
      },
    },
    {
      name: '3-chart',
      scheme: 'dark',
      locale: 'en-US',
      before: async (page) => {
        await continueRun(page);
        await page.evaluate(() => window.__pixelBroker.selectStock('BOLT'));
        await page.evaluate(() => {
          const card = document.querySelector('.pb-stock-card');
          if (card) window.scrollBy(0, card.getBoundingClientRect().top - 54);
        });
        await wait(600);
      },
    },
    {
      name: '4-report',
      scheme: 'dark',
      locale: 'en-US',
      before: async (page) => {
        await continueRun(page);
        await page.evaluate(() => window.scrollTo(0, 0));
        await followNewsDay(page, { keepReportOpen: true });
        await wait(500);
      },
    },
    {
      name: '5-result',
      scheme: 'dark',
      locale: 'en-US',
      before: async (page) => {
        await page.waitForSelector('.pb-home');
        await playFullWin(page);
      },
    },
    {
      name: '6-home-progress',
      scheme: 'light',
      locale: 'en-US',
      before: async (page) => {
        await page.waitForSelector('.pb-home');
        await playFullWin(page);
        await page.click('.pb-result-actions .pb-btn-secondary');
        await page.waitForSelector('.pb-home');
        await waitForPainted(page, '.pb-hero-canvas');
        await wait(700);
      },
    },
  ],
};
