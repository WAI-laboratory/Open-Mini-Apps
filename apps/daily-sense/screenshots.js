/** Store screenshots for Daily Sense, driven through the real UI. Not packaged. */
const path = require('path');
const { pathToFileURL } = require('url');

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

let rulesPromise;
function rules() {
  if (!rulesPromise) rulesPromise = import(pathToFileURL(path.join(__dirname, 'src', 'daily.js')).href);
  return rulesPromise;
}

const HOME_DATE = '2026-12-29';

async function pinDate(page, dateKey) {
  const fixed = Date.parse(`${dateKey}T12:00:00Z`);
  await page.evaluateOnNewDocument((dateMs) => {
    const NativeDate = Date;
    function FakeDate(...args) {
      if (!new.target) return new NativeDate(dateMs).toString();
      return args.length === 0 ? new NativeDate(dateMs) : new NativeDate(...args);
    }
    FakeDate.prototype = NativeDate.prototype;
    Object.setPrototypeOf(FakeDate, NativeDate);
    FakeDate.now = () => dateMs;
    FakeDate.parse = NativeDate.parse;
    FakeDate.UTC = NativeDate.UTC;
    Object.defineProperty(window, 'Date', { configurable: true, writable: true, value: FakeDate });
  }, fixed);
  await page.reload({ waitUntil: 'networkidle0' });
  await page.waitForSelector('.ds-hero');
}

async function seedHistory(page, entries) {
  const names = await page.evaluate(async () => (indexedDB.databases ? (await indexedDB.databases()).map((db) => db.name) : []));
  const name = names.find((item) => item && item.startsWith('miniapp:'));
  if (!name) return;
  await page.evaluate(
    async ({ name, entries }) => {
      await new Promise((resolve, reject) => {
        const request = indexedDB.open(name, 1);
        request.onupgradeneeded = () => {
          if (!request.result.objectStoreNames.contains('kv')) request.result.createObjectStore('kv');
        };
        request.onsuccess = () => {
          const db = request.result;
          const tx = db.transaction('kv', 'readwrite');
          tx.objectStore('kv').put(entries, 'history');
          tx.oncomplete = () => {
            db.close();
            resolve();
          };
          tx.onerror = () => reject(tx.error);
        };
        request.onerror = () => reject(request.error);
      });
    },
    { name, entries },
  );
  await page.reload({ waitUntil: 'networkidle0' });
}

async function buildHistory() {
  const mod = await rules();
  const today = HOME_DATE;
  const history = {};
  const seeds = [
    [1, [84, 72, 61]],
    [2, [91, 65, 55]],
    [3, [78, 83, 70]],
  ];
  for (const [daysAgo, values] of seeds) {
    const dateKey = mod.shiftDateKey(today, -daysAgo);
    const plan = mod.dailyPlan(dateKey);
    const scores = {};
    let total = 0;
    plan.forEach((challenge, index) => {
      const score = values[index % values.length];
      scores[challenge.id] = score;
      total += score;
    });
    history[dateKey] = { scores, total, playedAt: 1 };
  }
  return { history, today };
}

async function setRange(page, selector, value) {
  await page.evaluate(
    ({ selector, value }) => {
      const input = document.querySelector(selector);
      if (!input) return;
      input.value = String(value);
      input.dispatchEvent(new Event('input', { bubbles: true }));
    },
    { selector, value },
  );
}

async function nextChallenge(page) {
  await page.click('.ds-result .ds-primary');
  await wait(160);
}

async function startToday(page) {
  await page.waitForSelector('.ds-primary');
  await page.click('.ds-primary');
  await page.waitForSelector('.ds-play-card');
  await wait(150);
}

module.exports = {
  shots: [
    {
      name: '1-home',
      scheme: 'light',
      locale: 'en-US',
      before: async (page) => {
        await pinDate(page, HOME_DATE);
        const { history } = await buildHistory();
        await seedHistory(page, history);
        await page.waitForSelector('.ds-hero');
        await wait(300);
      },
    },
    {
      name: '2-time',
      scheme: 'light',
      locale: 'en-US',
      before: async (page) => {
        await pinDate(page, HOME_DATE);
        await startToday(page);
        await page.click('.ds-time-btn');
        await wait(900);
      },
    },
    {
      name: '3-half',
      scheme: 'light',
      locale: 'en-US',
      before: async (page) => {
        await pinDate(page, HOME_DATE);
        await startToday(page);
        await page.click('.ds-time-btn');
        await wait(1300);
        await page.click('.ds-time-btn');
        await page.waitForSelector('.ds-result .ds-primary');
        await nextChallenge(page);
        await setRange(page, '.ds-half-range', 360);
        await wait(200);
      },
    },
    {
      name: '4-color',
      scheme: 'light',
      locale: 'en-US',
      before: async (page) => {
        await pinDate(page, HOME_DATE);
        await startToday(page);
        await page.click('.ds-time-btn');
        await wait(1000);
        await page.click('.ds-time-btn');
        await page.waitForSelector('.ds-result .ds-primary');
        await nextChallenge(page);
        await setRange(page, '.ds-half-range', 500);
        await page.click('.ds-stage .ds-primary');
        await page.waitForSelector('.ds-result .ds-primary');
        await nextChallenge(page);
        await page.waitForSelector('.ds-slider-row', { timeout: 6000 });
        const sliders = await page.$$('.ds-slider-row input');
        if (sliders.length === 3) {
          await setRange(page, '.ds-slider-row:nth-of-type(1) input', 230);
          await setRange(page, '.ds-slider-row:nth-of-type(2) input', 62);
          await setRange(page, '.ds-slider-row:nth-of-type(3) input', 48);
        }
        await wait(250);
      },
    },
    {
      name: '5-done',
      scheme: 'dark',
      locale: 'en-US',
      before: async (page) => {
        await pinDate(page, HOME_DATE);
        const mod = await rules();
        const plan = mod.dailyPlan(HOME_DATE);
        const time = plan.find((challenge) => challenge.id === 'time');
        const color = plan.find((challenge) => challenge.id === 'color');

        await startToday(page);
        // 1: time
        await page.click('.ds-time-btn');
        await wait(time ? Math.max(500, time.targetMs - 120) : 2000);
        await page.click('.ds-time-btn');
        await page.waitForSelector('.ds-result .ds-primary');
        await nextChallenge(page);
        // 2: half
        await setRange(page, '.ds-half-range', 512);
        await page.click('.ds-stage .ds-primary');
        await page.waitForSelector('.ds-result .ds-primary');
        await nextChallenge(page);
        // 3: color
        await page.waitForSelector('.ds-slider-row', { timeout: 6000 });
        if (color) {
          await setRange(page, '.ds-slider-row:nth-of-type(1) input', (color.target.h + 24) % 360);
          await setRange(page, '.ds-slider-row:nth-of-type(2) input', color.target.s - 6);
          await setRange(page, '.ds-slider-row:nth-of-type(3) input', color.target.l + 4);
        }
        await page.click('.ds-stage .ds-primary');
        await page.waitForSelector('.ds-result .ds-primary');
        await nextChallenge(page);
        await page.waitForSelector('.ds-done', { timeout: 4000 });
        await wait(350);
      },
    },
    {
      name: '6-angle',
      scheme: 'light',
      locale: 'en-US',
      before: async (page) => {
        await pinDate(page, '2027-01-02');
        await startToday(page);
        await page.waitForSelector('.ds-angle-range', { timeout: 5000 });
        await setRange(page, '.ds-angle-range', 120);
        await wait(220);
      },
    },
    {
      name: '7-length',
      scheme: 'light',
      locale: 'en-US',
      before: async (page) => {
        await pinDate(page, '2027-01-03');
        await startToday(page);
        await page.waitForSelector('.ds-length-range', { timeout: 5000 });
        await setRange(page, '.ds-length-range', 680);
        await wait(220);
      },
    },
    {
      name: '8-pattern',
      scheme: 'light',
      locale: 'en-US',
      before: async (page) => {
        await pinDate(page, '2027-01-04');
        const mod = await rules();
        const sequence = mod.dailyPlan('2027-01-04')[0].sequence;
        await startToday(page);
        await page.waitForSelector('.ds-stage .ds-primary');
        await page.click('.ds-stage .ds-primary');
        await page.waitForFunction(() => document.querySelectorAll('button.ds-pad').length === 4, { timeout: 6000 });
        await page.click(`.ds-pad.pad-${sequence[0]}`);
        await wait(200);
      },
    },
    {
      name: '9-reaction',
      scheme: 'dark',
      locale: 'en-US',
      before: async (page) => {
        await pinDate(page, '2027-01-05');
        await startToday(page);
        await page.waitForSelector('.ds-reaction-start');
        await page.click('.ds-reaction-start');
        await page.waitForSelector('.ds-reaction-btn', { timeout: 5000 });
        await wait(120);
      },
    },
  ],
};
