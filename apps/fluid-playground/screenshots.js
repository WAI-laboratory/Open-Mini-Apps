/** Store screenshots for Fluid Playground, as a US phone sees it. Not packaged. */
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function ready(page) {
  await page.waitForSelector('canvas', { timeout: 15000 });
  await wait(1400);
}

async function openWorlds(page) {
  await page.click('[data-action="worlds"]');
  await wait(450);
}

async function chooseWorld(page, name) {
  const found = await page.evaluate((worldName) => {
    const card = [...document.querySelectorAll('.fp-world-card')].find(
      (entry) => entry.querySelector('strong')?.textContent === worldName,
    );
    card?.click();
    return Boolean(card);
  }, name);
  await wait(550);
  return found;
}

async function closeSheet(page) {
  await page.click('.fp-sheet-close');
  await wait(380);
}

async function setMode(page, name) {
  await page.click('[data-action="modes"]');
  await wait(420);
  await page.evaluate((modeName) => {
    const card = [...document.querySelectorAll('.fp-mode-card')].find(
      (entry) => entry.querySelector('strong')?.textContent === modeName,
    );
    card?.click();
  }, name);
  await wait(260);
  if (name === 'Symmetry') {
    await page.evaluate(() => {
      const button = [...document.querySelectorAll('[data-symmetry-axis]')].find((entry) => entry.textContent === 'Four-way');
      button?.click();
    });
    await wait(260);
  }
  await closeSheet(page);
}

async function paint(page) {
  await page.mouse.move(120, 470);
  await page.mouse.down();
  for (let i = 1; i <= 18; i += 1) {
    const x = 120 + Math.sin(i / 3.2) * 70 + i * 3;
    const y = 470 + Math.cos(i / 4.1) * 90 - i * 2;
    await page.mouse.move(x, y, { steps: 2 });
    await wait(14);
  }
  await page.mouse.up();
}

async function aurora(page) {
  await ready(page);
  // Opening and closing Worlds dismisses the tips without painting over the
  // opening composition, so the first screenshot is the world as it ships.
  await openWorlds(page);
  await closeSheet(page);
  await wait(1400);
}

async function worlds(page) {
  await ready(page);
  await openWorlds(page);
  await wait(500);
}

async function modes(page) {
  await ready(page);
  await page.click('[data-action="modes"]');
  await wait(450);
  await page.evaluate(() => {
    const card = [...document.querySelectorAll('.fp-mode-card')].find(
      (entry) => entry.querySelector('strong')?.textContent === 'Symmetry',
    );
    card?.click();
  });
  await wait(300);
  await page.evaluate(() => {
    const button = [...document.querySelectorAll('[data-symmetry-axis]')].find((entry) => entry.textContent === 'Four-way');
    button?.click();
  });
  await wait(600);
}

async function settings(page) {
  await ready(page);
  await page.click('[data-action="settings"]');
  await wait(500);
  await page.evaluate(() => {
    const details = document.querySelector('.fp-details');
    if (details) details.open = true;
  });
  await wait(400);
  await page.evaluate(() => {
    const body = document.querySelector('.fp-sheet-body');
    if (body) body.scrollTop = 0;
  });
  await wait(400);
}

async function nebula(page) {
  await ready(page);
  await setMode(page, 'Ambient');
  await openWorlds(page);
  await chooseWorld(page, 'Nebula');
  await closeSheet(page);
  await wait(2600);
  await page.click('.fp-top-actions .fp-round-button:nth-child(3)');
  await wait(900);
}

async function inkArt(page) {
  await ready(page);
  // The previous shot left the UI hidden; bring it back.
  const restore = await page.$('.fp-restore:not([hidden])');
  if (restore) {
    await restore.click();
    await wait(400);
  }
  await setMode(page, 'Symmetry');
  await openWorlds(page);
  await chooseWorld(page, 'Ink');
  await closeSheet(page);
  await page.mouse.click(200, 420);
  await wait(600);
  await paint(page);
  await wait(1500);
}

async function capture(page) {
  await ready(page);
  const restore = await page.$('.fp-restore:not([hidden])');
  if (restore) {
    await restore.click();
    await wait(400);
  }
  await openWorlds(page);
  await chooseWorld(page, 'Ink');
  await closeSheet(page);
  await setMode(page, 'Symmetry');
  await page.mouse.click(200, 420);
  await wait(400);
  await paint(page);
  await wait(1500);
  await page.click('[data-action="capture"]');
  await wait(1400);
}

module.exports = {
  shots: [
    { name: '1-aurora', scheme: 'dark', locale: 'en-US', before: aurora },
    { name: '2-worlds', scheme: 'dark', locale: 'en-US', before: worlds },
    { name: '3-modes', scheme: 'dark', locale: 'en-US', before: modes },
    { name: '4-settings', scheme: 'dark', locale: 'en-US', before: settings },
    { name: '5-nebula', scheme: 'dark', locale: 'en-US', before: nebula },
    { name: '6-ink-art', scheme: 'dark', locale: 'en-US', before: inkArt },
    { name: '7-capture', scheme: 'dark', locale: 'en-US', before: capture },
  ],
};
