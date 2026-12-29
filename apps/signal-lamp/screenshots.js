/** Store screenshots for Signal Lamp, driven through the real UI. Not packaged. */
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function typeMessage(page, text) {
  await page.evaluate((value) => {
    const input = document.querySelector('.sl-input');
    input.value = value;
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }, text);
}

module.exports = {
  shots: [
    {
      name: '1-ready',
      scheme: 'light',
      locale: 'en-US',
      before: async (page) => {
        await page.waitForSelector('.sl-lamp');
        await typeMessage(page, 'hello world');
        await wait(200);
      },
    },
    {
      name: '2-playing',
      scheme: 'dark',
      locale: 'en-US',
      before: async (page) => {
        await page.waitForSelector('.sl-lamp');
        await page.evaluate(() => {
          const buttons = [...document.querySelectorAll('.sl-speed')];
          const slow = buttons.find((button) => button.textContent.includes('5'));
          if (slow) slow.click();
        });
        await typeMessage(page, 'SOS');
        await page.click('.sl-primary');
        // 5 WPM: the first dash of O lights the lamp from 1.92s to 2.64s.
        await wait(1700);
      },
    },
    {
      name: '3-reference',
      scheme: 'light',
      locale: 'en-US',
      before: async (page) => {
        await page.waitForSelector('.sl-ref');
        await typeMessage(page, 'the quick brown fox 123');
        await page.evaluate(() => {
          const details = document.querySelector('.sl-ref');
          details.open = true;
          details.scrollIntoView({ block: 'start' });
        });
        await wait(250);
      },
    },
  ],
};
