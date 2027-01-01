/** Store screenshots for the Easing Editor. */
async function setRange(page, selector, value) {
  await page.$eval(
    selector,
    (input, next) => {
      input.value = next;
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(new Event('change', { bubbles: true }));
    },
    value,
  );
}

module.exports = {
  shots: [
    {
      name: '1-light',
      scheme: 'light',
      before: async (page) => {
        await page.waitForSelector('.preset-chip[data-preset="backOut"]');
        await page.click('.preset-chip[data-preset="backOut"]');
        await setRange(page, '.duration-slider', '1200');
      },
    },
    {
      name: '2-dark',
      scheme: 'dark',
      before: async (page) => {
        await page.click('.mk-segments button:nth-child(2)');
        await page.waitForSelector('.bounce-slider');
        await page.click('.preset-chip[data-preset="playful"]');
        await setRange(page, '.duration-slider', '900');
      },
    },
  ],
};
