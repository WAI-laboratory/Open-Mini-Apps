/** Store screenshots for Markdown Editor. Not packaged. */

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const SAMPLE_EN = [
  '# Trip notes',
  '',
  'A short plan for the **weekend** in *Busan*.',
  '',
  '## Saturday',
  '- [x] Book the train',
  '- [ ] Pack a raincoat',
  '- Visit [the market](https://example.com/market)',
  '',
  '> Take the slow route along the coast.',
  '',
  '## Budget',
  '| Item | Cost |',
  '| --- | ---: |',
  '| Train | $48 |',
  '| Food | $60 |',
  '',
  '```js',
  "const stops = ['Haeundae', 'Gamcheon'];",
  '```',
].join('\n');

const SAMPLE_KO = [
  '# 부산 여행 메모',
  '',
  '주말에 다녀올 **부산** 계획을 적어 둡니다.',
  '',
  '## 토요일',
  '- [x] 기차 예매하기',
  '- [ ] 우산 챙기기',
  '- [시장](https://example.com/market)에 들르기',
  '',
  '> 바닷길을 천천히 걸어 보세요.',
  '',
  '## 예산',
  '| 항목 | 비용 |',
  '| --- | ---: |',
  '| 기차 | 48,000원 |',
  '| 식비 | 60,000원 |',
].join('\n');

async function seed(page, draft) {
  await page.waitForSelector('.mk-segments');
  await page.evaluate(async (draft) => {
    const name = (await indexedDB.databases()).map((db) => db.name).find((value) => value && value.startsWith('miniapp'));
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open(name);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    await new Promise((resolve, reject) => {
      const tx = db.transaction('kv', 'readwrite');
      tx.objectStore('kv').put(draft, 'draft');
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  }, draft);
  await page.reload({ waitUntil: 'networkidle0' });
  await page.waitForSelector('.mk-segments');
  await wait(250);
}

module.exports = {
  shots: [
    {
      name: '1-split-light',
      scheme: 'light',
      locale: 'en-US',
      before: async (page) => {
        await seed(page, { text: SAMPLE_EN, mode: 'split', updatedAt: 0 });
      },
    },
    {
      name: '2-preview-dark',
      scheme: 'dark',
      locale: 'en-US',
      before: async (page) => {
        await seed(page, { text: SAMPLE_EN, mode: 'preview', updatedAt: 0 });
      },
    },
    {
      name: '3-table-ko',
      scheme: 'light',
      locale: 'ko-KR',
      before: async (page) => {
        await seed(page, { text: SAMPLE_KO, mode: 'write', updatedAt: 0 });
        await page.evaluate(() => document.querySelector('[data-action="toolTable"]').click());
        await wait(250);
      },
    },
    {
      name: '4-preview-ko',
      scheme: 'light',
      locale: 'ko-KR',
      before: async (page) => {
        await seed(page, { text: SAMPLE_KO, mode: 'preview', updatedAt: 0 });
      },
    },
  ],
};
