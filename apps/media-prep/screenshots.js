/**
 * Store screenshots for Media Prep.
 *
 * The crop and compress shots stub the native bridge in the page, reload, and
 * drive the real UI: pick a photo, then crop it or compress it. The batch shot
 * runs the browser path with real generated image files in the file picker.
 * Nothing here is drawn by hand; the captures are the app's own screens.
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
        appVersion: '1.2.0',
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

async function openPhoto(page) {
  await page.waitForSelector('[data-action="choose"]');
  await page.evaluate(() => document.querySelector('[data-action="choose"]').click());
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
  await openPhoto(page);
  await page.evaluate(() => window.scrollTo(0, 0));
}

async function compress(page) {
  await page.evaluate(() => document.querySelector('[data-action="compress-one"]').click());
  await page.waitForSelector('[data-compress-result]');
  await wait(300);
  await page.evaluate(() => {
    const section = document.querySelector('[data-section="compress"]');
    window.scrollTo(0, section.offsetTop - 8);
  });
  await wait(200);
}

async function video(page) {
  await bridge(page, { kind: 'video' });
  await page.waitForSelector('[data-action="choose"]');
  await page.evaluate(() => document.querySelector('[data-action="choose"]').click());
  await wait(350);
  await page.evaluate(() => window.scrollTo(0, 0));
}

/** Browser path: three real JPEG files picked through the hidden multi-file input. */
async function batch(page) {
  await page.waitForSelector('[data-action="choose-batch"]');
  await page.evaluate(async () => {
    const make = (name, width, height, hue) =>
      new Promise((resolve) => {
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const context = canvas.getContext('2d');
        const sky = context.createLinearGradient(0, 0, width, height);
        sky.addColorStop(0, `hsl(${hue}, 72%, 58%)`);
        sky.addColorStop(1, `hsl(${hue + 55}, 62%, 26%)`);
        context.fillStyle = sky;
        context.fillRect(0, 0, width, height);
        for (let index = 0; index < 160; index += 1) {
          context.fillStyle = `hsla(${hue + index}, 85%, 64%, 0.45)`;
          context.fillRect((index * 97) % width, (index * 53) % height, 46, 46);
        }
        canvas.toBlob((blob) => resolve(new File([blob], name, { type: 'image/jpeg' })), 'image/jpeg', 0.94);
      });
    const files = [
      await make('sunset-beach.jpg', 1600, 1200, 18),
      await make('city-night.jpg', 1920, 1080, 215),
      await make('mountain-trail.jpg', 1280, 1600, 125),
    ];
    const transfer = new DataTransfer();
    for (const file of files) transfer.items.add(file);
    const input = document.querySelector('input[type="file"][multiple]');
    input.files = transfer.files;
    input.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await page.waitForFunction(() => document.querySelectorAll('.batch-row').length === 3, { timeout: 15000 });
  await wait(250);
  await page.evaluate(() => {
    const batchNode = document.querySelector('.batch');
    const section = document.querySelector('[data-section="compress"]');
    window.scrollTo(0, Math.max(0, section.offsetTop + batchNode.offsetTop - 260));
  });
  await wait(200);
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
      name: '3-compress-light',
      scheme: 'light',
      locale: 'en-US',
      before: async (page) => {
        await photo(page);
        await compress(page);
      },
    },
    {
      name: '4-batch-dark',
      scheme: 'dark',
      locale: 'en-US',
      before: batch,
    },
    {
      name: '5-compress-ko',
      scheme: 'light',
      locale: 'ko-KR',
      before: async (page) => {
        await photo(page);
        await compress(page);
      },
    },
    {
      name: '6-trim-light',
      scheme: 'light',
      locale: 'en-US',
      before: video,
    },
  ],
};
