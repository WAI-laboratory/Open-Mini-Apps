/** Store screenshots for Golden Hour, as a US device sees them. Not packaged. */
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Picks a place through the location sheet, the way a person would. */
async function choose(page, query) {
  await page.click('.gh-place');
  await page.waitForSelector('dialog input[type=search]');
  await page.type('dialog input[type=search]', query);
  await page.waitForSelector('dialog .gh-result-main');
  await page.click('dialog .gh-result-main');
  await pause(400);
}

/** Moves the time slider into the evening golden hour. */
async function evening(page) {
  await page.evaluate(() => {
    const slider = document.querySelector('.gh-slider');
    const hero = document.querySelector('.gh-hero');
    const max = Number(slider.max);
    for (let v = Math.round(max / 2); v <= max; v += 2) {
      slider.value = String(v);
      slider.dispatchEvent(new Event('input', { bubbles: true }));
      if (hero.dataset.band === 'golden') {
        slider.value = String(v + 20);
        slider.dispatchEvent(new Event('input', { bubbles: true }));
        break;
      }
    }
  });
  await pause(1400);
}

module.exports = {
  shots: [
    {
      name: '1-golden-light',
      scheme: 'light',
      locale: 'en-US',
      before: async (page) => {
        await choose(page, 'San Francisco');
        await evening(page);
      },
    },
    {
      name: '2-map-dark',
      scheme: 'dark',
      locale: 'en-US',
      before: async (page) => {
        await choose(page, 'New York');
        await page.evaluate(() => document.querySelector('.gh-sun-direction')?.scrollIntoView() ?? document.querySelector('#gh-map-title').scrollIntoView());
        await pause(1800);
      },
    },
    {
      name: '3-moon-light',
      scheme: 'light',
      locale: 'en-US',
      before: async (page) => {
        await choose(page, 'Seattle');
        await page.evaluate(() => document.querySelector('#gh-moon-title').scrollIntoView());
        await pause(600);
      },
    },
    {
      name: '4-polar-dark',
      scheme: 'dark',
      locale: 'en-US',
      before: async (page) => {
        await choose(page, 'Tromso');
        await page.evaluate(() => {
          const input = document.querySelector('.gh-date-input');
          input.value = '2026-12-21';
          input.dispatchEvent(new Event('change', { bubbles: true }));
        });
        await pause(1400);
      },
    },
  ],
};
