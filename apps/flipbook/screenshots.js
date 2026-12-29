/** Store screenshots for Flipbook. Not packaged. */

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function fresh(page) {
  const client = await page.createCDPSession();
  await client.send('Storage.clearDataForOrigin', {
    origin: new URL(page.url()).origin,
    storageTypes: 'indexeddb,localstorage',
  });
  await client.detach();
  await page.reload({ waitUntil: 'networkidle0' });
}

async function pageBox(page) {
  return page.$eval('#page', (el) => {
    const r = el.getBoundingClientRect();
    return { x: r.x, y: r.y, w: r.width, h: r.height };
  });
}

const onPage = (box, [fx, fy]) => [Math.round(box.x + fx * box.w), Math.round(box.y + fy * box.h)];

async function setBrush(page, value) {
  await page.$eval(
    '#fb-size',
    (el, next) => {
      el.value = String(next);
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
    },
    value,
  );
}

async function stroke(page, box, points, steps = 4) {
  const [first, ...rest] = points.map((point) => onPage(box, point));
  await page.mouse.move(first[0], first[1]);
  await page.mouse.down();
  for (const point of rest) await page.mouse.move(point[0], point[1], { steps });
  await page.mouse.up();
}

async function dot(page, box, [fx, fy]) {
  const [x, y] = onPage(box, [fx, fy]);
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 1, y + 1, { steps: 1 });
  await page.mouse.up();
}

const circle = (cx, cy, r, count = 14) =>
  Array.from({ length: count + 1 }, (_, i) => {
    const angle = (Math.PI * 2 * i) / count - Math.PI / 2;
    return [cx + Math.cos(angle) * r, cy + Math.sin(angle) * r];
  });

async function nextFrame(page) {
  await page.click('[data-action="add"]');
  await page.click('[data-action="clear"]');
}

async function pickFrame(page, index) {
  await page.click(`[data-frame="${index}"]`);
}

const groundY = 0.8;
const ground = [[0.12, groundY], [0.88, groundY]];

module.exports = {
  shots: [
    {
      name: '1-bounce-light',
      scheme: 'light',
      locale: 'en-US',
      before: async (page) => {
        await fresh(page);
        const box = await pageBox(page);
        await setBrush(page, 14);
        const ball = { r: 0.08 };
        const poses = [
          [0.16, 0.6],
          [0.3, 0.36],
          [0.46, 0.24],
          [0.62, 0.38],
          [0.76, 0.58],
          [0.85, 0.64],
        ];
        for (let i = 0; i < poses.length; i += 1) {
          if (i > 0) await nextFrame(page);
          await stroke(page, box, ground, 8);
          const [cx, cy] = poses[i];
          await stroke(page, box, circle(cx, cy, ball.r, 16), 3);
          if (i === 3) {
            await setBrush(page, 7);
            await dot(page, box, [cx - 0.026, cy - 0.02]);
            await dot(page, box, [cx + 0.026, cy - 0.02]);
            await stroke(page, box, [[cx - 0.035, cy + 0.02], [cx, cy + 0.048], [cx + 0.035, cy + 0.02]], 4);
            await setBrush(page, 14);
          }
        }
        await pickFrame(page, 3);
        await sleep(2100);
      },
    },
    {
      name: '2-flower-dark',
      scheme: 'dark',
      locale: 'en-US',
      before: async (page) => {
        await fresh(page);
        const box = await pageBox(page);
        await setBrush(page, 11);
        await stroke(page, box, [[0.1, groundY], [0.9, groundY]], 8);
        await stroke(page, box, [[0.5, groundY], [0.5, 0.66]], 6);

        await nextFrame(page);
        await stroke(page, box, [[0.1, groundY], [0.9, groundY]], 8);
        await stroke(page, box, [[0.5, groundY], [0.5, 0.56]], 6);
        await stroke(page, box, [[0.5, 0.7], [0.4, 0.63], [0.36, 0.67]], 4);
        await stroke(page, box, [[0.5, 0.66], [0.6, 0.6], [0.64, 0.64]], 4);

        await nextFrame(page);
        await stroke(page, box, [[0.1, groundY], [0.9, groundY]], 8);
        await stroke(page, box, [[0.5, groundY], [0.5, 0.46]], 6);
        await stroke(page, box, [[0.5, 0.7], [0.4, 0.63], [0.36, 0.67]], 4);
        await stroke(page, box, [[0.5, 0.64], [0.6, 0.58], [0.64, 0.62]], 4);
        await stroke(page, box, circle(0.5, 0.42, 0.05, 12), 3);

        await nextFrame(page);
        await stroke(page, box, [[0.1, groundY], [0.9, groundY]], 8);
        await stroke(page, box, [[0.5, groundY], [0.5, 0.48]], 6);
        await stroke(page, box, [[0.5, 0.7], [0.4, 0.63], [0.36, 0.67]], 4);
        await stroke(page, box, [[0.5, 0.64], [0.6, 0.58], [0.64, 0.62]], 4);
        for (let k = 0; k < 6; k += 1) {
          const angle = (Math.PI * 2 * k) / 6 - Math.PI / 2;
          const px = 0.5 + Math.cos(angle) * 0.085;
          const py = 0.36 + Math.sin(angle) * 0.085;
          await stroke(page, box, circle(px, py, 0.042, 10), 3);
        }
        await setBrush(page, 16);
        await dot(page, box, [0.5, 0.36]);
        await dot(page, box, [0.5, 0.37]);
        await setBrush(page, 11);
        await sleep(2100);
      },
    },
    {
      name: '3-walk-light-ko',
      scheme: 'light',
      locale: 'ko-KR',
      before: async (page) => {
        await fresh(page);
        const box = await pageBox(page);
        await setBrush(page, 9);
        const baseX = [0.3, 0.4, 0.5, 0.6];
        const legA = [
          [[0.26, 0.84], [0.6, 0.84]],
          [[0.4, 0.84], [0.74, 0.84]],
          [[0.4, 0.84], [0.74, 0.84]],
          [[0.48, 0.84], [0.82, 0.84]],
        ];
        for (let i = 0; i < 4; i += 1) {
          if (i > 0) await nextFrame(page);
          await stroke(page, box, legA[i], 8);
          const x = baseX[i];
          await stroke(page, box, [[x, 0.6], [x, 0.42]], 4);
          await stroke(page, box, circle(x, 0.35, 0.05, 12), 3);
          if (i === 0) {
            await stroke(page, box, [[x, 0.46], [x - 0.07, 0.52]], 3);
            await stroke(page, box, [[x, 0.46], [x + 0.07, 0.4]], 3);
            await stroke(page, box, [[x, 0.6], [x - 0.06, 0.76], [x - 0.06, 0.84]], 4);
            await stroke(page, box, [[x, 0.6], [x + 0.06, 0.76], [x + 0.04, 0.84]], 4);
          } else if (i === 1) {
            await stroke(page, box, [[x, 0.46], [x - 0.08, 0.45]], 3);
            await stroke(page, box, [[x, 0.46], [x + 0.08, 0.47]], 3);
            await stroke(page, box, [[x, 0.6], [x - 0.03, 0.82]], 4);
            await stroke(page, box, [[x, 0.6], [x + 0.1, 0.8], [x + 0.12, 0.84]], 4);
          } else if (i === 2) {
            await stroke(page, box, [[x, 0.46], [x - 0.07, 0.52]], 3);
            await stroke(page, box, [[x, 0.46], [x + 0.07, 0.4]], 3);
            await stroke(page, box, [[x, 0.6], [x - 0.06, 0.76], [x - 0.06, 0.84]], 4);
            await stroke(page, box, [[x, 0.6], [x + 0.06, 0.76], [x + 0.04, 0.84]], 4);
          } else {
            await stroke(page, box, [[x, 0.46], [x - 0.08, 0.45]], 3);
            await stroke(page, box, [[x, 0.46], [x + 0.08, 0.47]], 3);
            await stroke(page, box, [[x, 0.6], [x - 0.03, 0.82]], 4);
            await stroke(page, box, [[x, 0.6], [x + 0.1, 0.8], [x + 0.12, 0.84]], 4);
          }
        }
        await pickFrame(page, 2);
        await sleep(2100);
      },
    },
    {
      name: '4-rocket-dark-ko',
      scheme: 'dark',
      locale: 'ko-KR',
      before: async (page) => {
        await fresh(page);
        const box = await pageBox(page);
        await setBrush(page, 10);
        const spots = [
          [0.3, 0.66],
          [0.44, 0.54],
          [0.58, 0.42],
          [0.72, 0.3],
        ];
        const ux = 0.6;
        const uy = -0.8;
        const px = 0.8;
        const py = 0.6;
        const at = (cx, cy, a, b) => [cx + ux * a + px * b, cy + uy * a + py * b];
        for (let i = 0; i < 4; i += 1) {
          if (i > 0) await nextFrame(page);
          await dot(page, box, [0.14, 0.2]);
          await dot(page, box, [0.86, 0.12]);
          await dot(page, box, [0.8, 0.66]);
          await dot(page, box, [0.18, 0.46]);
          await dot(page, box, [0.9, 0.44]);
          const [cx, cy] = spots[i];
          await stroke(page, box, [at(cx, cy, -0.09, 0.03), at(cx, cy, -0.05, 0.05), at(cx, cy, 0.11, 0), at(cx, cy, -0.05, -0.05), at(cx, cy, -0.09, -0.03), at(cx, cy, -0.09, 0.03)], 3);
          await stroke(page, box, [at(cx, cy, -0.075, 0.035), at(cx, cy, -0.13, 0.095), at(cx, cy, -0.11, 0.03)], 3);
          await stroke(page, box, [at(cx, cy, -0.075, -0.035), at(cx, cy, -0.13, -0.095), at(cx, cy, -0.11, -0.03)], 3);
          await stroke(page, box, [at(cx, cy, -0.1, 0), at(cx, cy, -0.155, 0.03), at(cx, cy, -0.14, 0), at(cx, cy, -0.155, -0.025)], 3);
          await dot(page, box, at(cx, cy, 0.02, 0));
        }
        await pickFrame(page, 2);
        await sleep(2300);
      },
    },
  ],
};
