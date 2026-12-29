/** Store screenshots for Wet Paint. Not packaged. */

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

async function paperBox(page) {
  return page.$eval('#paper', (el) => {
    const r = el.getBoundingClientRect();
    return { x: r.x, y: r.y, w: r.width, h: r.height };
  });
}

const onPaper = (box, [fx, fy]) => [Math.round(box.x + fx * box.w), Math.round(box.y + fy * box.h)];

async function pick(page, selector) {
  await page.click(selector);
}

async function setBrush(page, value) {
  await page.$eval(
    '#wp-size',
    (el, next) => {
      el.value = String(next);
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
    },
    value,
  );
}

async function stroke(page, box, points, steps = 5) {
  const [first, ...rest] = points.map((point) => onPaper(box, point));
  await page.mouse.move(first[0], first[1]);
  await page.mouse.down();
  let previous = first;
  for (const point of rest) {
    await page.mouse.move(point[0], point[1], { steps });
    previous = point;
  }
  await page.mouse.up();
  return previous;
}

/** Upper half-ellipse from left to right, standing on `baseline`. */
const arc = (cx, baseline, rx, ry, count = 14) =>
  Array.from({ length: count + 1 }, (_, i) => {
    const angle = Math.PI * (1 - i / count);
    return [cx + Math.cos(angle) * rx, baseline - Math.sin(angle) * ry];
  });

async function dab(page, box, [fx, fy], loops = 1) {
  const [x, y] = onPaper(box, [fx, fy]);
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 2, y + 2, { steps: 2 });
  for (let i = 0; i < loops; i += 1) {
    await page.mouse.move(x - 2, y - 2, { steps: 2 });
    await page.mouse.move(x + 2, y + 1, { steps: 2 });
  }
  await page.mouse.up();
}

module.exports = {
  shots: [
    {
      name: '1-sunset-light',
      scheme: 'light',
      locale: 'en-US',
      before: async (page) => {
        await fresh(page);
        const box = await paperBox(page);
        await setBrush(page, 20);
        await pick(page, '[data-pigment="yellow"]');
        await dab(page, box, [0.3, 0.27], 1);
        await setBrush(page, 14);
        await pick(page, '[data-pigment="rose"]');
        await stroke(page, box, [[0.1, 0.5], [0.3, 0.46], [0.5, 0.52], [0.7, 0.47], [0.9, 0.52]]);
        await stroke(page, box, [[0.14, 0.6], [0.36, 0.56], [0.58, 0.61], [0.86, 0.57]]);
        await pick(page, '[data-pigment="blue"]');
        await setBrush(page, 16);
        await stroke(page, box, [[0.08, 0.78], [0.3, 0.74], [0.56, 0.79], [0.92, 0.75]]);
        await stroke(page, box, [[0.2, 0.88], [0.5, 0.85], [0.8, 0.9]]);
        await pick(page, '[data-pigment="yellow"]');
        await setBrush(page, 9);
        await dab(page, box, [0.62, 0.3], 1);
        await sleep(750);
      },
    },
    {
      name: '2-meadow-dark',
      scheme: 'dark',
      locale: 'en-US',
      before: async (page) => {
        await fresh(page);
        const box = await paperBox(page);
        await setBrush(page, 12);
        await pick(page, '[data-pigment="yellow"]');
        await dab(page, box, [0.76, 0.2], 2);
        await setBrush(page, 20);
        await pick(page, '[data-pigment="blue"]');
        await stroke(page, box, [[0.06, 0.1], [0.34, 0.09], [0.62, 0.12], [0.92, 0.1]]);
        await stroke(page, box, [[0.04, 0.22], [0.3, 0.2], [0.56, 0.24], [0.9, 0.2]]);
        await setBrush(page, 13);
        await pick(page, '[data-pigment="yellow"]');
        await stroke(page, box, [[0.08, 0.78], [0.2, 0.66], [0.3, 0.78], [0.42, 0.65], [0.54, 0.78], [0.66, 0.66], [0.78, 0.78], [0.9, 0.68]]);
        await pick(page, '[data-pigment="blue"]');
        await setBrush(page, 9);
        await stroke(page, box, [[0.1, 0.88], [0.26, 0.84], [0.44, 0.9]]);
        await stroke(page, box, [[0.56, 0.88], [0.72, 0.83], [0.9, 0.89]]);
        await setBrush(page, 7);
        await pick(page, '[data-pigment="rose"]');
        await dab(page, box, [0.3, 0.56], 3);
        await dab(page, box, [0.52, 0.6], 3);
        await dab(page, box, [0.7, 0.54], 3);
        await dab(page, box, [0.42, 0.48], 3);
        await dab(page, box, [0.86, 0.58], 3);
        await sleep(350);
        await page.click('[data-action="dry"]');
        await sleep(2300);
      },
    },
    {
      name: '3-rainbow-light-ko',
      scheme: 'light',
      locale: 'ko-KR',
      before: async (page) => {
        await fresh(page);
        const box = await paperBox(page);
        await setBrush(page, 15);
        await pick(page, '[data-pigment="rose"]');
        await stroke(page, box, arc(0.5, 0.8, 0.4, 0.54, 16), 6);
        await pick(page, '[data-pigment="yellow"]');
        await stroke(page, box, arc(0.5, 0.82, 0.31, 0.44, 16), 6);
        await pick(page, '[data-pigment="blue"]');
        await stroke(page, box, arc(0.5, 0.84, 0.22, 0.34, 14), 6);
        await setBrush(page, 10);
        await pick(page, '[data-tool="water"]');
        await stroke(page, box, [[0.12, 0.65], [0.28, 0.55], [0.46, 0.63], [0.64, 0.54], [0.86, 0.62]]);
        await sleep(600);
      },
    },
    {
      name: '4-ink-mountains-dark-ko',
      scheme: 'dark',
      locale: 'ko-KR',
      before: async (page) => {
        await fresh(page);
        const box = await paperBox(page);
        await setBrush(page, 11);
        await pick(page, '[data-pigment="ink"]');
        await stroke(page, box, [[0.06, 0.62], [0.22, 0.4], [0.36, 0.6], [0.54, 0.34], [0.72, 0.6], [0.9, 0.44]]);
        await setBrush(page, 8);
        await stroke(page, box, [[0.08, 0.72], [0.28, 0.56], [0.48, 0.7], [0.68, 0.54], [0.92, 0.68]]);
        await setBrush(page, 11);
        await pick(page, '[data-pigment="yellow"]');
        await dab(page, box, [0.78, 0.19], 6);
        await setBrush(page, 15);
        await pick(page, '[data-pigment="blue"]');
        await stroke(page, box, [[0.1, 0.82], [0.36, 0.8], [0.62, 0.83], [0.9, 0.8]]);
        await setBrush(page, 9);
        await stroke(page, box, [[0.24, 0.91], [0.5, 0.9], [0.76, 0.92]]);
        await setBrush(page, 6);
        await pick(page, '[data-pigment="rose"]');
        await dab(page, box, [0.16, 0.9], 1);
        await dab(page, box, [0.84, 0.9], 1);
        await sleep(350);
        await page.click('[data-action="dry"]');
        await sleep(2300);
      },
    },
  ],
};
