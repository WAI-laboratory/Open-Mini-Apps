function openExample(tab) {
  return async (page) => {
    await page.locator('::-p-aria([name="' + tab + '"][role="tab"])').click();
    await page.click('.solver-example');
    await page.waitForSelector('.solver-result .result-card');
  };
}

module.exports = {
  shots: [
    { name: '1-light', scheme: 'light', before: openExample('Solutions') },
    { name: '2-dark', scheme: 'dark', before: openExample('Gas') },
  ],
};
