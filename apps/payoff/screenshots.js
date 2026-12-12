/** Store screenshots, driven through the real UI. Not part of the package. */
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function setValue(page, selector, value) {
  await page.$eval(
    selector,
    (element, next) => {
      element.value = next;
      element.dispatchEvent(new Event('input', { bubbles: true }));
      element.dispatchEvent(new Event('change', { bubbles: true }));
    },
    value,
  );
}

async function dateIn(page, days) {
  return page.evaluate((offset) => {
    const date = new Date();
    date.setDate(date.getDate() + offset);
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
  }, days);
}

async function addPlan(page, { name, provider, remaining, count, installment, days }) {
  const button = (await page.$('.track-empty .mk-button')) || (await page.$('.mk-actions .mk-button'));
  await button.click();
  await page.waitForSelector('dialog');
  await setValue(page, 'dialog input[aria-label="Purchase name"]', name);
  if (provider) await setValue(page, 'dialog input[aria-label="Provider (optional)"]', provider);
  await setValue(page, 'dialog input[aria-label="Remaining amount"]', remaining);
  await setValue(page, 'dialog input[aria-label="Number of unpaid installments"]', count);
  if (installment) await setValue(page, 'dialog input[aria-label="Installment amount (optional)"]', installment);
  await setValue(page, 'dialog input[aria-label="Next payment date"]', await dateIn(page, days));
  await page.click('dialog .mk-sheet-header button.confirm');
  await page.waitForFunction(() => !document.querySelector('dialog'));
}

async function addDebt(page, { name, balance, apr, minimum }) {
  const button = (await page.$('.payoff-empty .mk-button')) || (await page.$('.mk-actions .mk-button'));
  await button.click();
  await page.waitForSelector('dialog');
  await setValue(page, 'dialog input[aria-label="Debt name"]', name);
  await setValue(page, 'dialog input[aria-label="Outstanding balance"]', balance);
  await setValue(page, 'dialog input[aria-label="Annual interest rate"]', apr);
  await setValue(page, 'dialog input[aria-label="Monthly minimum payment"]', minimum);
  await page.click('dialog .mk-sheet-header button.confirm');
  await page.waitForFunction(() => !document.querySelector('dialog'));
}

module.exports = {
  shots: [
    {
      name: '1-compare',
      scheme: 'light',
      locale: 'en-US',
      before: async (page) => {
        await page.click('.purchase-card .link-button');
        await page.waitForSelector('.result-card');
        await page.click('.scenario-editor details summary');
        await setValue(page, 'input[aria-label="Upfront fee"]', '40');
        await pause(2000);
        await page.evaluate(() => document.querySelector('.compare-results').scrollIntoView({ block: 'start' }));
      },
    },
    {
      name: '2-track',
      scheme: 'dark',
      locale: 'en-US',
      before: async (page) => {
        await page.click('.mk-segments button:nth-child(2)');
        await page.waitForSelector('.track-empty');
        await addPlan(page, { name: 'Phone', provider: 'Klarna', remaining: '480', count: '4', installment: '120', days: 14 });
        await addPlan(page, { name: 'Headphones', provider: 'Afterpay / Clearpay', remaining: '200', count: '2', days: 5 });
        await pause(2100);
        await page.evaluate(() => window.scrollTo(0, 0));
      },
    },
    {
      name: '3-before-buy',
      scheme: 'light',
      locale: 'en-US',
      before: async (page) => {
        await page.click('.mk-segments button:nth-child(1)');
        await page.click('.purchase-card .link-button');
        await page.waitForSelector('.before-buy-card');
        await pause(2100);
        await page.evaluate(() => {
          for (const selector of ['.intro-note', '.purchase-card', '.scenario-tabs', '.scenario-editor', '.compare-results', '.cash-note']) {
            const node = document.querySelector(selector);
            if (node) node.style.display = 'none';
          }
          window.scrollTo(0, 0);
        });
      },
    },
    {
      name: '4-payoff',
      scheme: 'dark',
      locale: 'en-US',
      before: async (page) => {
        await page.click('.mk-segments button:nth-child(3)');
        await page.waitForSelector('.payoff-empty');
        await addDebt(page, { name: 'Card A', balance: '5000', apr: '19.99', minimum: '150' });
        await addDebt(page, { name: 'Card B', balance: '2000', apr: '5', minimum: '60' });
        await setValue(page, 'input[aria-label="Exact amount"]', '250');
        await page.click('.simulation-card .mk-segments button:nth-child(3)');
        await pause(2100);
        await page.evaluate(() => document.querySelector('.debt-results').scrollIntoView({ block: 'start' }));
      },
    },
    {
      name: '5-korean',
      scheme: 'light',
      locale: 'ko-KR',
      before: async (page) => {
        await page.click('.mk-segments button:nth-child(2)');
        await pause(300);
        await page.evaluate(() => window.scrollTo(0, 0));
      },
    },
  ],
};
