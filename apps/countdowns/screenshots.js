/** Store screenshots: a few dates entered through the real UI. Not part of the package. */
const addDays = (days) => {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

async function addEvent(page, title, days, emoji) {
  const before = await page.$$eval('.event', (rows) => rows.length);
  await page.click('.mk-actions .mk-button');
  await page.waitForSelector('dialog .mk-input');
  await page.type('dialog input[type=text]', title);
  await page.$eval('dialog input[type=date]', (el, value) => {
    el.value = value;
  }, addDays(days));
  await page.click(`dialog .emoji-picker button[aria-label="${emoji}"]`);
  await page.click('dialog .mk-sheet-header button.confirm');
  await page.waitForFunction((n) => document.querySelectorAll('.event').length === n + 1, {}, before);
}

async function seed(page) {
  await addEvent(page, 'Trip to Hawaii', 12, '✈️');
  await addEvent(page, 'Final exam', 45, '📚');
  await addEvent(page, "Mom's birthday", 140, '🎂');
  await addEvent(page, 'Started running', -100, '🏃');
  await new Promise((r) => setTimeout(r, 2000));
}

module.exports = {
  shots: [
    { name: '1-countdowns', scheme: 'light', locale: 'en-US', before: seed },
    {
      name: '2-calculator',
      scheme: 'dark',
      locale: 'en-US',
      before: async (page) => {
        await page.click('.mk-segments button:nth-child(2)');
      },
    },
  ],
};
