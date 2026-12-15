/** Store screenshots for the Contrast tool. */
async function showContrast(page, foreground, background) {
  await page.click('.mk-segments button:nth-child(2)');
  await page.$$eval('.contrast-controls input[type=text]', (inputs, colors) => {
    inputs.forEach((input, index) => {
      input.value = colors[index];
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
  }, [foreground, background]);
}

module.exports = {
  shots: [
    {
      name: '1-light',
      scheme: 'light',
      before: (page) => showContrast(page, '#d1fae5', '#064e3b'),
    },
    {
      name: '2-dark',
      scheme: 'dark',
      before: (page) => showContrast(page, '#ffffff', '#00000080'),
    },
  ],
};
