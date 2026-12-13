/**
 * Store screenshots for Media Prep.
 *
 * The app draws its editor only when a host injects `window.SnapnoteMiniApp`,
 * so each shot stubs that bridge in the page, reloads, and drives the real UI:
 * pick an item, then resize an image or trim a video. Nothing here is drawn by
 * hand; the captures are the app's own screens in a host that offers every
 * operation.
 */

const photo = {
  fileHandle: 'shot-photo',
  type: 'image',
  mimeType: 'image/jpeg',
  width: 4032,
  height: 3024,
  byteSize: 3_100_000,
};

const clip = {
  fileHandle: 'shot-clip',
  type: 'video',
  mimeType: 'video/mp4',
  width: 1920,
  height: 1080,
  byteSize: 24_000_000,
  durationMs: 12_400,
};

async function bridge(page, { kind }) {
  const item = kind === 'video' ? clip : photo;
  const result = { ...item, fileHandle: `shot-${kind}-result`, width: 1280, height: 960 };
  // evaluateOnNewDocument survives the reload that the app needs to draw.
  await page.evaluateOnNewDocument(({ item, result }) => {
    window.SnapnoteMiniApp = {
      capabilities: [
        'media.pick',
        'media.preview',
        'image.resize',
        'image.convert',
        'video.trim',
        'media.saveToLibrary',
        'share.open',
      ],
      media: {
        async pick() {
          return { status: 'ok', value: [item] };
        },
        async preview() {
          return { status: 'ok' };
        },
        async release() {
          return { status: 'ok' };
        },
        async saveToLibrary() {
          return { status: 'ok' };
        },
      },
      image: {
        async resize() {
          return { status: 'ok', value: result };
        },
        async convert() {
          return { status: 'ok', value: result };
        },
      },
      video: {
        async trim() {
          return { status: 'ok', value: result };
        },
      },
      share: {
        async open() {
          return { status: 'ok' };
        },
      },
    };
  }, { item, result });
  await page.reload({ waitUntil: 'networkidle0' });
}

async function click(page, label) {
  await page.waitForFunction((text) => [...document.querySelectorAll('button')].some((b) => b.textContent.trim() === text), {}, label);
  await page.evaluate((text) => {
    [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === text).click();
  }, label);
  await new Promise((resolve) => setTimeout(resolve, 250));
}

async function image(page) {
  await bridge(page, { kind: 'image' });
  await click(page, 'Choose photo or video');
  await click(page, 'Resize image');
  await page.evaluate(() => window.scrollTo(0, 0));
}

async function video(page) {
  await bridge(page, { kind: 'video' });
  await click(page, 'Choose photo or video');
  await page.evaluate(() => window.scrollTo(0, 0));
}

module.exports = {
  shots: [
    {
      name: '1-resize-light',
      scheme: 'light',
      before: image,
    },
    {
      name: '2-trim-dark',
      scheme: 'dark',
      before: video,
    },
  ],
};
