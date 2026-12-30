/** Store screenshots for Huolong, driven through the real app. Not packaged. */
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function ready(page) {
  await page.waitForFunction(() => Boolean(window.__huolong && window.__huolong.stats), { timeout: 15000 });
}

async function stroke(page, points) {
  await page.evaluate((pts) => window.__huolong.drawStroke(pts), points);
}

function spiral(cx, cy, r0, r1, turns, steps) {
  const points = [];
  for (let i = 0; i <= steps; i += 1) {
    const t = i / steps;
    const angle = t * Math.PI * 2 * turns;
    const radius = r0 + (r1 - r0) * t;
    points.push({ x: cx + Math.cos(angle) * radius, y: cy + Math.sin(angle) * radius * 0.9 });
  }
  return points;
}

function wave(y, steps) {
  const points = [];
  for (let i = 0; i <= steps; i += 1) {
    const t = i / steps;
    points.push({ x: 40 + t * 310, y: y + Math.sin(t * Math.PI * 3.2) * 26 });
  }
  return points;
}

module.exports = {
  shots: [
    {
      name: '1-first-bloom',
      scheme: 'light',
      locale: 'en-US',
      before: async (page) => {
        await ready(page);
        await stroke(page, spiral(195, 450, 26, 150, 2.4, 110));
        await stroke(page, wave(250, 50));
        await wait(2100);
      },
    },
    {
      name: '2-blossom-garden',
      scheme: 'light',
      locale: 'en-US',
      before: async (page) => {
        await ready(page);
        await page.evaluate(() => window.__huolong.setPalette('blossom'));
        await stroke(page, spiral(150, 380, 14, 96, 2.1, 90));
        await stroke(page, spiral(255, 520, 14, 110, 2.4, 100));
        await stroke(page, wave(300, 46));
        await wait(4200);
        await page.waitForFunction(() => window.__huolong.stats().ink < 40, { timeout: 12000 }).catch(() => {});
        await wait(900);
      },
    },
    {
      name: '3-tide-ko',
      scheme: 'light',
      locale: 'ko-KR',
      before: async (page) => {
        await ready(page);
        await page.evaluate(() => window.__huolong.setPalette('tide'));
        await stroke(page, spiral(200, 460, 22, 148, 2.2, 110));
        await wait(3400);
      },
    },
  ],
};
