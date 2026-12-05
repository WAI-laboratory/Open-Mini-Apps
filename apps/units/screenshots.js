/** Store screenshots for Units, as a US device sees them. Not part of the package. */
async function setValue(page, value) {
  await page.click('.value-input', { clickCount: 3 });
  await page.type('.value-input', value);
}

module.exports = {
  shots: [
    { name: '1-length', scheme: 'light', locale: 'en-US', before: (page) => setValue(page, '70') },
    {
      name: '2-temperature',
      scheme: 'dark',
      locale: 'en-US',
      before: async (page) => {
        const chips = await page.$$('.mk-chip');
        await chips[4].click();
        await setValue(page, '350');
      },
    },
  ],
};
