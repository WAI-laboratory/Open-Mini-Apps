/**
 * Store screenshots for Media Prep.
 *
 * The app draws its editor only when a host injects `window.SnapnoteMiniApp`,
 * so each shot stubs that bridge in the page, reloads, and drives the real UI:
 * pick an item, then crop a photo or show the video trim controls. Nothing here
 * is drawn by hand; the captures are the app's own screens in a host that
 * offers every operation.
 */

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const clip = {
  fileHandle: 'shot-photo',
  type: 'video',
  mimeType: 'video/mp4',
  width: 1920,
  height: 1080,
  sizeBytes: 24_000_000,
  durationMs: 12_400,
};

/** A fair-weather sunset, drawn once per page so the crop frame has something to sit on. */
function paint() {
  const canvas = document.createElement('canvas');
  canvas.width = 1600;
  canvas.height = 1200;
  const context = canvas.getContext('2d');
  const sky = context.createLinearGradient(0, 0, 0, 780);
  sky.addColorStop(0, '#1b2a52');
  sky.addColorStop(0.45, '#8c5a7a');
  sky.addColorStop(0.78, '#e78a5a');
  sky.addColorStop(1, '#f6c07a');
  context.fillStyle = sky;
  context.fillRect(0, 0, 1600, 780);
  context.fillStyle = '#ffe4a6';
  context.beginPath();
  context.arc(1080, 686, 92, 0, Math.PI * 2);
  context.fill();
  context.fillStyle = '#3a2f4a';
  context.beginPath();
  context.moveTo(0, 804);
  context.lineTo(330, 612);
  context.lineTo(620, 792);
  context.lineTo(920, 652);
  context.lineTo(1260, 808);
  context.lineTo(1600, 700);
  context.lineTo(1600, 864);
  context.lineTo(0, 864);
  context.closePath();
  context.fill();
  const water = context.createLinearGradient(0, 780, 0, 1200);
  water.addColorStop(0, '#2b2a45');
  water.addColorStop(1, '#101321');
  context.fillStyle = water;
  context.fillRect(0, 780, 1600, 420);
  context.fillStyle = 'rgba(255, 206, 140, 0.4)';
  for (let line = 0; line < 9; line += 1) {
    const width = 150 - line * 12;
    context.fillRect(1080 - width / 2, 800 + line * 42, width, 9);
  }
  return canvas.toDataURL('image/jpeg', 0.92);
}

async function bridge(page, { kind }) {
  // evaluateOnNewDocument survives the reload that the app needs to draw.
  await page.evaluateOnNewDocument(
    ({ kind: picked, clip: video, draw }) => {
      let picture;
      const pixels = () => {
        if (!picture) {
          const url = new Function(draw)();
          picture = { mimeType: 'image/jpeg', width: 1600, height: 1200, data: url.slice(url.indexOf(',') + 1) };
        }
        return picture;
      };
      const ok = (value) => Promise.resolve({ status: 'ok', value });
      const photo = {
        fileHandle: 'shot-photo',
        mimeType: 'image/jpeg',
        width: 1600,
        height: 1200,
        sizeBytes: 1_842_000,
      };
      const resized = { ...photo, fileHandle: 'shot-photo-resized', width: 1280, height: 960, sizeBytes: 240_000 };
      window.SnapnoteMiniApp = {
        runtime: 4,
        locale: navigator.language,
        appId: 'com.sobabear.media-prep',
        appVersion: '1.1.0',
        capabilities: Object.freeze([
          'files.export',
          'image.resize',
          'media.pick',
          'media.preview',
          'media.read',
          'media.saveToLibrary',
          'share.compose',
          'share.open',
          'video.trim',
        ]),
        ready() {},
        close() {},
        media: {
          pick: () => ok(picked === 'video' ? [video] : [photo]),
          read: () => ok(pixels()),
          preview: () => ok({}),
          release: () => ok({}),
          saveToLibrary: () => ok({}),
        },
        image: { resize: () => ok(resized) },
        share: { open: () => ok({}), compose: () => ok({}) },
        files: { export: () => ok({ name: 'media-prep.jpg' }) },
      };
    },
    { kind, clip, draw: `${paint.toString()}\nreturn paint();` },
  );
  await page.reload({ waitUntil: 'networkidle0' });
}

async function choose(page) {
  await page.waitForSelector('.mk-button');
  await page.evaluate(() => document.querySelector('.mk-button').click());
  await page.waitForSelector('.stage-canvas');
  await wait(350);
}

async function chip(page, ratio) {
  await page.evaluate((label) => {
    [...document.querySelectorAll('.mk-chip')].find((node) => node.textContent.trim() === label).click();
  }, ratio);
  await wait(250);
}

async function nudgeCrop(page) {
  const box = await page.$eval('.stage-canvas', (canvas) => {
    const rect = canvas.getBoundingClientRect();
    return { x: rect.x, y: rect.y, width: rect.width, height: rect.height };
  });
  const centre = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  await page.mouse.move(centre.x, centre.y);
  await page.mouse.down();
  await page.mouse.move(centre.x + 26, centre.y - 34, { steps: 10 });
  await page.mouse.up();
  await wait(200);
}

async function photo(page) {
  await bridge(page, { kind: 'image' });
  await choose(page);
  await page.evaluate(() => window.scrollTo(0, 0));
}

async function video(page) {
  await bridge(page, { kind: 'video' });
  await page.waitForSelector('.mk-button');
  await page.evaluate(() => document.querySelector('.mk-button').click());
  await wait(350);
  await page.evaluate(() => window.scrollTo(0, 0));
}

module.exports = {
  shots: [
    {
      name: '1-crop-light',
      scheme: 'light',
      locale: 'en-US',
      before: async (page) => {
        await photo(page);
        await chip(page, '4:5');
      },
    },
    {
      name: '2-move-dark',
      scheme: 'dark',
      locale: 'en-US',
      before: async (page) => {
        await photo(page);
        await nudgeCrop(page);
        await chip(page, '1:1');
      },
    },
    {
      name: '3-trim-light',
      scheme: 'light',
      locale: 'en-US',
      before: video,
    },
    {
      name: '4-crop-ko',
      scheme: 'light',
      locale: 'ko-KR',
      before: async (page) => {
        await photo(page);
        await chip(page, '16:9');
      },
    },
  ],
};
