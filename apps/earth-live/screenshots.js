/** Store screenshots for Earth Live, as a US phone sees it. Not packaged. */
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function firstEvent(page) {
  await page.waitForSelector('.earth-feed-row', { timeout: 30000 });
  await pause(2200);
}

async function details(page) {
  await firstEvent(page);
  await page.click('.earth-feed-row');
  await page.waitForSelector('#earth-details:not([hidden])', { timeout: 10000 });
  await pause(700);
}

async function insights(page) {
  await firstEvent(page);
  await page.click('.earth-sheet-handle');
  await pause(700);
  await page.click('.earth-tabs [data-tab="insights"]');
  await page.mouse.move(6, 6);
  await pause(900);
}

async function satellite(page) {
  await firstEvent(page);
  await page.click('[data-basemap="satellite"]');
  await pause(4200);
}

module.exports = {
  shots: [
    {
      name: '1-events-light',
      scheme: 'light',
      locale: 'en-US',
      before: firstEvent,
    },
    {
      name: '2-events-dark',
      scheme: 'dark',
      locale: 'en-US',
      before: firstEvent,
    },
    {
      name: '3-details-light',
      scheme: 'light',
      locale: 'en-US',
      before: details,
    },
    {
      name: '4-satellite-light',
      scheme: 'light',
      locale: 'en-US',
      before: satellite,
    },
    {
      name: '5-insights-dark',
      scheme: 'dark',
      locale: 'en-US',
      before: insights,
    },
  ],
};
