/** Store screenshots, driven through the real UI. Not part of the package. */

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function isoFromToday(page, days) {
  return page.evaluate((offset) => {
    const date = new Date();
    date.setDate(date.getDate() + offset);
    const pad = (n) => String(n).padStart(2, '0');
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
  }, days);
}

async function setValue(page, selector, value, eventName = 'input') {
  await page.$eval(
    selector,
    (el, { value, eventName }) => {
      if (el.type === 'checkbox') el.checked = value;
      else el.value = value;
      el.dispatchEvent(new Event(eventName, { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
    },
    { value, eventName },
  );
}

async function clickButton(page, text) {
  const clicked = await page.evaluate((label) => {
    const nodes = [...document.querySelectorAll('button, summary, label.mk-button')];
    const target = nodes.find((node) => (node.textContent || '').trim() === label) ||
      nodes.find((node) => (node.textContent || '').trim().startsWith(label)) ||
      nodes.find((node) => (node.textContent || '').trim().includes(label));
    if (!target) return false;
    target.click();
    return true;
  }, text);
  if (!clicked) throw new Error(`No button starting with “${text}”`);
  await sleep(80);
}

async function addSubscription(page, sub) {
  await clickButton(page, sub.trigger || 'Add subscription');
  await page.waitForFunction(() => document.querySelector('dialog.mk-sheet:not(.detail-sheet)'));
  await page.click('dialog.mk-sheet:not(.detail-sheet) input[name="name"]');
  await setValue(page, 'dialog.mk-sheet:not(.detail-sheet) input[name="name"]', sub.name);
  await setValue(page, 'dialog.mk-sheet:not(.detail-sheet) input[name="amount"]', sub.amount);
  await setValue(page, 'dialog.mk-sheet:not(.detail-sheet) select[name="cyclePreset"]', sub.preset || 'month', 'change');
  if (sub.trial) {
    await setValue(page, 'dialog.mk-sheet:not(.detail-sheet) input[name="trial"]', true);
    await sleep(50);
    await setValue(page, 'dialog.mk-sheet:not(.detail-sheet) input[name="trialEndsOn"]', sub.trialEndsOn);
  } else {
    await setValue(page, 'dialog.mk-sheet:not(.detail-sheet) input[name="nextChargeOn"]', sub.nextChargeOn);
  }
  if (sub.category) await setValue(page, 'dialog.mk-sheet:not(.detail-sheet) select[name="category"]', sub.category, 'change');
  if (sub.payment) await setValue(page, 'dialog.mk-sheet:not(.detail-sheet) input[name="paymentLabel"]', sub.payment);
  if (sub.uses) await setValue(page, 'dialog.mk-sheet:not(.detail-sheet) input[name="usesPerMonth"]', sub.uses);
  if (sub.note) await setValue(page, 'dialog.mk-sheet:not(.detail-sheet) textarea[name="note"]', sub.note);
  await page.click('dialog.mk-sheet:not(.detail-sheet) .mk-sheet-header button.confirm');
  await page.waitForFunction(() => !document.querySelector('dialog.mk-sheet:not(.detail-sheet)'));
  await sleep(80);
}

async function openDetail(page, name) {
  await page.evaluate((target) => {
    const row = [...document.querySelectorAll('button.mk-row')].find((node) => (node.textContent || '').includes(target));
    if (!row) throw new Error(`No row containing ${target}`);
    row.click();
  }, name);
  await page.waitForFunction(() => document.querySelector('dialog.detail-sheet'));
  await sleep(100);
}

async function closeDetail(page) {
  await page.evaluate(() => {
    const button = document.querySelector('dialog.detail-sheet .mk-sheet-header button');
    if (button) button.click();
  });
  await sleep(80);
}

async function changePrice(page, amount, date, confirm = true) {
  await page.evaluate(() => {
    const button = [...document.querySelectorAll('dialog.detail-sheet button')].find(
      (node) => (node.textContent || '').trim() === 'Change price',
    );
    if (!button) throw new Error('No Change price button');
    button.click();
  });
  await page.waitForFunction(() =>
    [...document.querySelectorAll('dialog.mk-sheet')].some((dialog) => dialog.querySelector('input[name="newAmount"]')),
  );
  await page.evaluate(
    ({ amount, date }) => {
      const dialog = [...document.querySelectorAll('dialog.mk-sheet')].find((node) => node.querySelector('input[name="newAmount"]'));
      const amountInput = dialog.querySelector('input[name="newAmount"]');
      amountInput.value = amount;
      amountInput.dispatchEvent(new Event('input', { bubbles: true }));
      const dateInput = dialog.querySelector('input[name="effectiveDate"]');
      dateInput.value = date;
      dateInput.dispatchEvent(new Event('input', { bubbles: true }));
    },
    { amount, date },
  );
  if (confirm) {
    await page.evaluate(() => {
      const dialog = [...document.querySelectorAll('dialog.mk-sheet')].find((node) => node.querySelector('input[name="newAmount"]'));
      dialog.querySelector('.mk-sheet-header button.confirm').click();
    });
    await sleep(200);
  }
}

async function setDetailStatus(page, label) {
  await page.evaluate((statusLabel) => {
    const dialog = document.querySelector('dialog.detail-sheet');
    const button = [...dialog.querySelectorAll('.status-chips button')].find(
      (node) => (node.textContent || '').trim() === statusLabel,
    );
    if (!button) throw new Error(`No status chip ${statusLabel}`);
    button.click();
  }, label);
  await sleep(200);
}

async function seedSubscriptions(page) {
  const dates = {
    due: await isoFromToday(page, 5),
    later: await isoFromToday(page, 12),
    cloud: await isoFromToday(page, 45),
    trial: await isoFromToday(page, 3),
    overdue: await isoFromToday(page, -2),
    priceDate: await isoFromToday(page, -60),
  };
  await addSubscription(page, {
    trigger: 'Add your first subscription',
    name: 'Streaming plan',
    amount: '15.99',
    preset: 'month',
    nextChargeOn: dates.due,
    category: 'streaming',
    payment: 'Card ••1234',
    note: 'Family plan',
  });
  await clickButton(page, 'Subscriptions');
  await addSubscription(page, {
    name: 'Music family',
    amount: '16.99',
    preset: 'month',
    nextChargeOn: dates.later,
    category: 'music',
  });
  await addSubscription(page, {
    name: 'Cloud backup',
    amount: '59.99',
    preset: 'year',
    nextChargeOn: dates.cloud,
    category: 'cloud',
    uses: '30',
  });
  await addSubscription(page, {
    name: 'Photo app',
    amount: '4.99',
    preset: 'month',
    trial: true,
    trialEndsOn: dates.trial,
    category: 'software',
  });
  await addSubscription(page, {
    name: 'News daily',
    amount: '5.00',
    preset: 'month',
    nextChargeOn: dates.overdue,
    category: 'news',
  });

  // Give the detail screen a price history and the list a "review" badge.
  await openDetail(page, 'Streaming plan');
  await changePrice(page, '17.99', dates.priceDate);
  await closeDetail(page);
  await openDetail(page, 'Music family');
  await setDetailStatus(page, 'Review');
  await closeDetail(page);
  await sleep(2200);
}

module.exports = {
  shots: [
    {
      name: '1-overview',
      scheme: 'light',
      locale: 'en-US',
      before: async (page) => {
        await seedSubscriptions(page);
        await clickButton(page, 'Overview');
        await page.evaluate(() => window.scrollTo(0, 0));
        await sleep(200);
      },
    },
    {
      name: '2-subscriptions',
      scheme: 'dark',
      locale: 'en-US',
      before: async (page) => {
        await page.evaluate(() => {
          const tab = [...document.querySelectorAll('.mk-segments button')].find((node) => node.textContent.trim() === 'Subscriptions');
          if (tab) tab.click();
        });
        await page.evaluate(() => window.scrollTo(0, 0));
        await sleep(200);
      },
    },
    {
      name: '3-calendar',
      scheme: 'light',
      locale: 'en-US',
      before: async (page) => {
        await page.evaluate(() => {
          const tab = [...document.querySelectorAll('.mk-segments button')].find((node) => node.textContent.trim() === 'Overview');
          if (tab) tab.click();
        });
        await sleep(120);
        await page.evaluate(() => {
          const grid = document.querySelector('.month-grid');
          if (grid) grid.scrollIntoView({ block: 'start' });
        });
        await sleep(200);
      },
    },
    {
      name: '4-detail',
      scheme: 'light',
      locale: 'en-US',
      before: async (page) => {
        await page.evaluate(() => {
          const tab = [...document.querySelectorAll('.mk-segments button')].find((node) => node.textContent.trim() === 'Subscriptions');
          if (tab) tab.click();
          window.scrollTo(0, 0);
        });
        await sleep(120);
        await openDetail(page, 'Streaming plan');
        await page.evaluate(() => {
          const dialog = document.querySelector('dialog.detail-sheet');
          const body = dialog.querySelector('.mk-sheet-body');
          if (body) body.scrollTop = body.scrollHeight;
          const history = dialog.querySelector('.detail-history');
          if (history) history.scrollIntoView({ block: 'nearest' });
        });
        await sleep(200);
      },
    },
    {
      name: '5-add',
      scheme: 'light',
      locale: 'en-US',
      before: async (page) => {
        await page.evaluate(() => {
          const close = document.querySelector('dialog.detail-sheet .mk-sheet-header button');
          if (close) close.click();
        });
        await sleep(120);
        await clickButton(page, 'Add subscription');
        await page.waitForFunction(() => document.querySelector('dialog.mk-sheet:not(.detail-sheet)'));
        await setValue(page, 'dialog.mk-sheet:not(.detail-sheet) input[name="name"]', 'Gym membership');
        await setValue(page, 'dialog.mk-sheet:not(.detail-sheet) input[name="amount"]', '39');
        await setValue(page, 'dialog.mk-sheet:not(.detail-sheet) select[name="category"]', 'fitness', 'change');
        await sleep(200);
      },
    },
  ],
};
