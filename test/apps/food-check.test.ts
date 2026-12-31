import {
  additiveName,
  allergenLabel,
  displayBrand,
  displayIngredients,
  displayName,
  expandUpcE,
  formatAmount,
  hasLimitedData,
  isAllowedImageUrl,
  normalizeBarcode,
  normalizeProduct,
  nutritionRows,
  productPageUrl,
} from '../../apps/food-check/src/food.js';
import { PRODUCT_FIELDS, fetchProduct, fetchProductImage, productApiUrl } from '../../apps/food-check/src/api.js';
import {
  MAX_PRODUCTS,
  MAX_RECENTS,
  STORE_KEYS,
  clearHistory,
  normalizeProducts,
  normalizeRecents,
  recentEntries,
  recordCheck,
} from '../../apps/food-check/src/state.js';
import {
  NATIVE_SCAN_FORMATS,
  WEB_SCAN_FORMATS,
  detectBarcode,
  nativeScanner,
  scanNative,
  webScannerAvailable,
} from '../../apps/food-check/src/scanner.js';
import { STRINGS } from '../../apps/food-check/src/strings.js';

const NUTELLA_RESPONSE = {
  status: 1,
  product: {
    code: '3017620422003',
    product_name: 'Nutella',
    product_name_en: 'Nutella',
    brands: 'Ferrero, Nutella',
    quantity: '400 g e',
    nutriscore_grade: 'e',
    nutriscore_score: 31,
    nova_group: 4,
    additives_tags: ['en:e322'],
    additives_n: 1,
    allergens_tags: ['en:milk', 'en:nuts', 'en:soybeans'],
    traces_tags: [],
    ingredients_analysis_tags: ['en:palm-oil', 'en:non-vegan', 'en:vegetarian'],
    ingredients_text: 'sucre, huile de palme, NOISETTES',
    ingredients_text_en: 'sugar, palm oil, HAZELNUTS (13%), skimmed MILK powder',
    nutriments: {
      'energy-kcal_100g': 539,
      fat_100g: 30.9,
      'saturated-fat_100g': 10.6,
      carbohydrates_100g: 57.5,
      sugars_100g: 56.3,
      fiber_100g: 0,
      proteins_100g: 6.3,
      salt_100g: 0.107,
    },
    nutrition_data_per: '100g',
    image_front_small_url: 'https://images.openfoodfacts.org/images/products/301/762/042/2003/front_en.879.200.jpg',
    last_modified_t: 1798465394,
  },
};

describe('food-check: barcode handling', () => {
  test('accepts EAN-13, EAN-8 and 14-digit codes, removing spaces and hyphens', () => {
    expect(normalizeBarcode('3017620422003')).toEqual({ ok: true, code: '3017620422003' });
    expect(normalizeBarcode(' 3017-6204-2200 3 ')).toEqual({ ok: true, code: '3017620422003' });
    expect(normalizeBarcode('40063813')).toEqual({ ok: true, code: '40063813' });
    expect(normalizeBarcode('12345678901234')).toEqual({ ok: true, code: '12345678901234' });
  });

  test('pads a 12-digit UPC-A to its 13-digit EAN form, with or without the format hint', () => {
    expect(normalizeBarcode('049000042566')).toEqual({ ok: true, code: '0049000042566' });
    expect(normalizeBarcode('049000042566', { format: 'upc_a' })).toEqual({ ok: true, code: '0049000042566' });
    expect(normalizeBarcode('049000042566', { format: 'upca' })).toEqual({ ok: true, code: '0049000042566' });
  });

  test('expands UPC-E to UPC-A for every last-digit family', () => {
    // number system 0, data 425261 (d6=1), check 4
    expect(expandUpcE('04252614')).toBe('042100005264');
    expect(expandUpcE('01234537')).toBe('012300000457');
    expect(expandUpcE('01234546')).toBe('012340000056');
    expect(expandUpcE('01234556')).toBe('012345000056');
    expect(expandUpcE('11234564')).toBe('112345000064');
    expect(expandUpcE('21234565')).toBeNull();
    expect(expandUpcE('1234567')).toBeNull();
  });

  test('a UPC-E scan becomes a 13-digit EAN, while a typed EAN-8 stays untouched', () => {
    expect(normalizeBarcode('04252614', { format: 'upc_e' })).toEqual({ ok: true, code: '0042100005264' });
    expect(normalizeBarcode('04252614', { format: 'upce' })).toEqual({ ok: true, code: '0042100005264' });
    expect(normalizeBarcode('04252614', { format: 'ean8' })).toEqual({ ok: true, code: '04252614' });
    expect(normalizeBarcode('04252614')).toEqual({ ok: true, code: '04252614' });
  });

  test('rejects empty, non-numeric and wrong-length input', () => {
    expect(normalizeBarcode('')).toEqual({ ok: false, reason: 'empty' });
    expect(normalizeBarcode('   ')).toEqual({ ok: false, reason: 'empty' });
    expect(normalizeBarcode(null)).toEqual({ ok: false, reason: 'empty' });
    expect(normalizeBarcode('30176204220O3')).toEqual({ ok: false, reason: 'characters' });
    expect(normalizeBarcode('https://example.com/3017620422003')).toEqual({ ok: false, reason: 'characters' });
    expect(normalizeBarcode('1234567')).toEqual({ ok: false, reason: 'length' });
    expect(normalizeBarcode('123456789012345')).toEqual({ ok: false, reason: 'length' });
  });

  test('links to the product page on Open Food Facts', () => {
    expect(productPageUrl('3017620422003')).toBe('https://world.openfoodfacts.org/product/3017620422003');
  });
});

describe('food-check: product normalization', () => {
  test('reads Nutri-Score, NOVA, additives, allergens, ingredients and nutrition', () => {
    const product: any = normalizeProduct(NUTELLA_RESPONSE.product, '3017620422003');
    expect(product.code).toBe('3017620422003');
    expect(product.names).toEqual({ default: 'Nutella', en: 'Nutella', ko: '' });
    expect(product.brands).toBe('Ferrero, Nutella');
    expect(product.quantity).toBe('400 g e');
    expect(product.grade).toBe('e');
    expect(product.score).toBe(31);
    expect(product.nova).toBe(4);
    expect(product.basis).toBe('100g');
    expect(product.additives).toEqual([
      { id: 'e322', code: 'E322', name: { en: 'Lecithins', ko: '' }, classes: ['antioxidant', 'emulsifier'] },
    ]);
    expect(product.additivesCount).toBe(1);
    expect(product.allergens).toEqual([
      { id: 'milk', name: { en: 'Milk', ko: '우유' } },
      { id: 'nuts', name: { en: 'Nuts', ko: '견과류' } },
      { id: 'soybeans', name: { en: 'Soybeans', ko: '대두' } },
    ]);
    expect(product.traces).toEqual([]);
    expect(product.analysis).toEqual(['palm-oil', 'non-vegan', 'vegetarian']);
    expect(product.ingredients.en).toBe('sugar, palm oil, HAZELNUTS (13%), skimmed MILK powder');
    expect(product.nutrition).toEqual({
      energyKcal: 539,
      fat: 30.9,
      saturatedFat: 10.6,
      carbohydrates: 57.5,
      sugars: 56.3,
      fiber: 0,
      protein: 6.3,
      salt: 0.107,
    });
    expect(product.imageUrl).toBe('https://images.openfoodfacts.org/images/products/301/762/042/2003/front_en.879.200.jpg');
    expect(product.updatedAt).toBe(1798465394 * 1000);
    expect(hasLimitedData(product)).toBe(false);
  });

  test('picks names, brands and ingredients for the interface language', () => {
    const product: any = normalizeProduct({
      ...NUTELLA_RESPONSE.product,
      product_name: 'Nouilles',
      product_name_en: 'Noodles',
      product_name_ko: '라면',
      brands: 'Nongshim, 라면',
      ingredients_text: 'blé',
      ingredients_text_en: 'wheat',
      ingredients_text_ko: '밀',
    });
    expect(displayName(product, 'en-US')).toBe('Noodles');
    expect(displayName(product, 'ko-KR')).toBe('라면');
    expect(displayName(normalizeProduct({ product_name: 'Plain' }), 'en')).toBe('Plain');
    expect(displayName(normalizeProduct({ product_name: 'Plain' }), 'ko')).toBe('Plain');
    expect(displayName(normalizeProduct({}), 'en')).toBe('');
    expect(displayBrand(product, displayName(product, 'en-US'))).toBe('Nongshim');
    expect(displayBrand({ brands: 'Coca-Cola', names: { en: 'Coca-Cola' } }, 'Coca-Cola')).toBe('');
    expect(displayBrand({ brands: '', names: {} }, '')).toBe('');
    expect(displayIngredients(product, 'en-US')).toBe('wheat');
    expect(displayIngredients(product, 'ko-KR')).toBe('밀');
    const frenchOnly: any = normalizeProduct({ ingredients_text: 'sucre, lait' });
    expect(displayIngredients(frenchOnly, 'en-US')).toBe('sucre, lait');
    expect(displayIngredients(frenchOnly, 'ko-KR')).toBe('sucre, lait');
  });

  test('formats additive and allergen labels with fallbacks', () => {
    const product: any = normalizeProduct(NUTELLA_RESPONSE.product);
    expect(additiveName(product.additives[0], 'en')).toBe('Lecithins');
    expect(additiveName(product.additives[0], 'ko')).toBe('Lecithins');
    expect(additiveName({ name: { en: 'Aspartame', ko: '아스파탐' } }, 'ko')).toBe('아스파탐');
    expect(additiveName({ name: { en: '', ko: '' } }, 'en')).toBe('');
    expect(allergenLabel(product.allergens[0], 'en')).toBe('Milk');
    expect(allergenLabel(product.allergens[0], 'ko')).toBe('우유');
  });

  test('keeps missing fields empty instead of guessing', () => {
    const product: any = normalizeProduct({ code: '40063813', product_name: 'Water' });
    expect(product.grade).toBeNull();
    expect(product.score).toBeNull();
    expect(product.nova).toBeNull();
    expect(product.additives).toEqual([]);
    expect(product.additivesCount).toBe(0);
    expect(product.allergens).toEqual([]);
    expect(product.traces).toEqual([]);
    expect(product.analysis).toEqual([]);
    expect(product.imageUrl).toBeNull();
    expect(product.updatedAt).toBeNull();
    expect(product.nutrition).toEqual({
      energyKcal: null,
      fat: null,
      saturatedFat: null,
      carbohydrates: null,
      sugars: null,
      fiber: null,
      protein: null,
      salt: null,
    });
    expect(nutritionRows(product)).toEqual([]);
    expect(hasLimitedData(product)).toBe(true);
    expect(normalizeProduct(null)).toBeNull();
    expect(normalizeProduct('bad')).toBeNull();
  });

  test('ignores unknown grades and NOVA values, and accepts numeric strings', () => {
    const bad = normalizeProduct({ nutriscore_grade: 'f', nova_group: 5, additives_n: 'x', last_modified_t: 'soon' });
    expect(bad.grade).toBeNull();
    expect(bad.nova).toBeNull();
    expect(bad.additivesCount).toBe(0);
    expect(bad.updatedAt).toBeNull();
    const good = normalizeProduct({ nutriscore_grade: 'A', nutriscore_score: '-3', nova_group: '2', nutrition_data_per: '100ml' });
    expect(good.grade).toBe('a');
    expect(good.score).toBe(-3);
    expect(good.nova).toBe(2);
    expect(good.basis).toBe('100ml');
  });

  test('normalizes additive tags: unknown codes, duplicates and count-only data', () => {
    const product: any = normalizeProduct({
      additives_tags: ['en:e330', 'en:e999x', 'en:e330', 'e621'],
      additives_n: 7,
    });
    expect(product.additives.map((item: any) => item.code)).toEqual(['E330', 'E999X', 'E621']);
    expect(product.additives[0].name.en).toBe('Citric acid');
    expect(product.additives[0].name.ko).toBe('시트르산');
    expect(product.additives[0].classes).toEqual(['antioxidant', 'sequestrant']);
    expect(product.additives[1]).toEqual({ id: 'e999x', code: 'E999X', name: { en: '', ko: '' }, classes: [] });
    expect(product.additives[2].name.en).toBe('Monosodium glutamate');
    expect(product.additivesCount).toBe(7);

    const countOnly = normalizeProduct({ additives_n: 2 });
    expect(countOnly.additives).toEqual([]);
    expect(countOnly.additivesCount).toBe(2);
  });

  test('normalizes allergen and trace tags with aliases and unknown names', () => {
    const product: any = normalizeProduct({
      allergens_tags: ['en:milk', 'en:tree-nuts', 'en:sesame', 'en:mystery-additive', 'en:milk'],
      traces_tags: ['en:peanuts', 'fr:soja'],
    });
    expect(product.allergens.map((item: any) => item.id)).toEqual(['milk', 'nuts', 'sesame-seeds', 'mystery-additive']);
    expect(product.allergens[3].name.en).toBe('Mystery Additive');
    expect(product.traces).toEqual([
      { id: 'peanuts', name: { en: 'Peanuts', ko: '땅콩' } },
      { id: 'soybeans', name: { en: 'Soybeans', ko: '대두' } },
    ]);
    expect(allergenLabel(product.allergens[3], 'ko')).toBe('Mystery Additive');
  });

  test('converts energy from kJ and derives salt from sodium only when needed', () => {
    const fromKj = normalizeProduct({ nutriments: { 'energy-kj_100g': 418.4, sodium_100g: 0.4, fat_100g: '12.5', sugars_100g: -1 } });
    expect(fromKj.nutrition.energyKcal).toBe(100);
    expect(fromKj.nutrition.salt).toBe(1);
    expect(fromKj.nutrition.fat).toBe(12.5);
    expect(fromKj.nutrition.sugars).toBeNull();
    const withSalt = normalizeProduct({ nutriments: { salt_100g: 0.2, sodium_100g: 0.9, energy_100g: 836.8 } });
    expect(withSalt.nutrition.salt).toBe(0.2);
    expect(withSalt.nutrition.energyKcal).toBe(200);
  });

  test('builds nutrition rows in label order and marks indented children', () => {
    const product: any = normalizeProduct({ nutriments: NUTELLA_RESPONSE.product.nutriments });
    const rows = nutritionRows(product);
    expect(rows.map((row: any) => row.key)).toEqual(['energy', 'fat', 'saturatedFat', 'carbohydrates', 'sugars', 'fiber', 'protein', 'salt']);
    expect(rows.filter((row: any) => row.indent).map((row: any) => row.key)).toEqual(['saturatedFat', 'sugars']);
    expect(rows[0]).toEqual({ key: 'energy', value: 539, unit: 'kcal', digits: 0 });
    expect(rows[5].value).toBe(0);
  });

  test('formats amounts with locale decimal rules', () => {
    expect(formatAmount(30.9, 'en-US')).toBe('30.9');
    expect(formatAmount(0.107, 'en-US')).toBe('0.11');
    expect(formatAmount(539, 'en-US', 0)).toBe('539');
    expect(formatAmount(30.9, 'ko-KR')).toBe('30.9');
    expect(formatAmount(null, 'en-US')).toBe('');
    expect(formatAmount(Number.NaN, 'en-US')).toBe('');
  });

  test('only allows product photos from the declared HTTPS origin', () => {
    expect(isAllowedImageUrl('https://images.openfoodfacts.org/images/products/a.jpg')).toBe(true);
    expect(isAllowedImageUrl('http://images.openfoodfacts.org/a.jpg')).toBe(false);
    expect(isAllowedImageUrl('https://images.openfoodfacts.org.evil.test/a.jpg')).toBe(false);
    expect(isAllowedImageUrl('https://user:pass@images.openfoodfacts.org/a.jpg')).toBe(false);
    expect(isAllowedImageUrl('https://world.openfoodfacts.org/a.jpg')).toBe(false);
    expect(isAllowedImageUrl('javascript:alert(1)')).toBe(false);
    expect(isAllowedImageUrl('')).toBe(false);
    expect(isAllowedImageUrl(null)).toBe(false);
    expect(normalizeProduct({ image_front_small_url: 'https://evil.test/x.jpg', image_front_url: 'https://images.openfoodfacts.org/front.jpg' }).imageUrl).toBe(
      'https://images.openfoodfacts.org/front.jpg',
    );
  });
});

describe('food-check: API client', () => {
  test('builds a product URL with the fields the app reads', () => {
    const url = productApiUrl('3017620422003');
    expect(url.startsWith('https://world.openfoodfacts.org/api/v2/product/3017620422003.json?fields=')).toBe(true);
    for (const field of ['nutriscore_grade', 'nova_group', 'additives_tags', 'allergens_tags', 'nutriments', 'image_front_small_url']) {
      expect(PRODUCT_FIELDS).toContain(field);
      expect(url).toContain(field);
    }
  });

  const response = (body: any, status = 200) => ({
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  });

  test('fetchProduct returns a normalized product when found', async () => {
    let seenUrl = '';
    let seenInit: any;
    const result: any = await fetchProduct('3017620422003', {
      fetchImpl: async (url: string, init: any) => {
        seenUrl = url;
        seenInit = init;
        return response(NUTELLA_RESPONSE);
      },
    });
    expect(result.status).toBe('found');
    expect(result.product.name).toBeUndefined();
    expect(result.product.names.en).toBe('Nutella');
    expect(result.product.grade).toBe('e');
    expect(seenUrl).toBe(productApiUrl('3017620422003'));
    expect(seenInit.headers).toEqual({ Accept: 'application/json' });
  });

  test('fetchProduct treats missing products as not_found', async () => {
    expect(await fetchProduct('12345678', { fetchImpl: async () => response({ status: 0 }, 404) })).toEqual({
      status: 'not_found',
      code: '12345678',
    });
    expect(await fetchProduct('12345678', { fetchImpl: async () => response({ status: 0, status_verbose: 'no code or invalid code' }) })).toEqual({
      status: 'not_found',
      code: '12345678',
    });
    expect(await fetchProduct('12345678', { fetchImpl: async () => response({ status: 1 }) })).toEqual({
      status: 'not_found',
      code: '12345678',
    });
  });

  test('fetchProduct throws on server errors and network failures', async () => {
    await expect(fetchProduct('12345678', { fetchImpl: async () => response({}, 500) })).rejects.toThrow('HTTP 500');
    await expect(fetchProduct('12345678', { fetchImpl: async () => response({}, 429) })).rejects.toThrow('HTTP 429');
    await expect(
      fetchProduct('12345678', {
        fetchImpl: async () => {
          throw new Error('offline');
        },
      }),
    ).rejects.toThrow('offline');
  });

  test('fetchProductImage only downloads from the allowed image origin', async () => {
    let calls = 0;
    const blob = { size: 12, type: 'image/jpeg' };
    const okResponse = { ok: true, status: 200, headers: { get: () => 'image/jpeg' }, blob: async () => blob };
    const allowed = 'https://images.openfoodfacts.org/front.jpg';
    expect(await fetchProductImage(allowed, { fetchImpl: async () => ((calls += 1), okResponse) })).toBe(blob);
    expect(calls).toBe(1);
    expect(await fetchProductImage('https://evil.test/front.jpg', { fetchImpl: async () => ((calls += 1), okResponse) })).toBeNull();
    expect(calls).toBe(1);
    expect(await fetchProductImage(allowed, { fetchImpl: async () => ({ ok: true, headers: { get: () => 'text/html' }, blob: async () => blob }) })).toBeNull();
    expect(await fetchProductImage(allowed, { fetchImpl: async () => ({ ok: false, status: 404, headers: { get: () => 'image/jpeg' } }) })).toBeNull();
    expect(await fetchProductImage(allowed, { fetchImpl: async () => ({ ok: true, headers: { get: () => 'image/jpeg' }, blob: async () => ({ size: 0 }) }) })).toBeNull();
    expect(
      await fetchProductImage(allowed, {
        fetchImpl: async () => {
          throw new Error('offline');
        },
      }),
    ).toBeNull();
  });
});

describe('food-check: offline history', () => {
  const product = (code: string) => ({ code, names: { default: `Product ${code}`, en: '', ko: '' } });
  const entry = (code: string, savedAt = 1000) => ({ product: product(code), savedAt });

  test('stores the declared keys only', () => {
    expect(STORE_KEYS).toEqual(['products', 'recents']);
  });

  test('normalizes stored data and drops malformed entries', () => {
    expect(normalizeProducts(null)).toEqual({});
    expect(normalizeProducts([])).toEqual({});
    expect(
      normalizeProducts({
        good: { product: product('11111111'), savedAt: 5 },
        missingSavedAt: { product: product('22222222') },
        noProduct: { savedAt: 1 },
        badKey: { product: { names: {} }, savedAt: 2 },
        broken: null,
      }),
    ).toEqual({
      '11111111': { product: product('11111111'), savedAt: 5 },
      '22222222': { product: product('22222222'), savedAt: 0 },
    });
    const products = { '11111111': entry('11111111'), '22222222': entry('22222222') };
    expect(normalizeRecents(['22222222', 'missing', '22222222', 7, '11111111'], products)).toEqual(['22222222', '11111111']);
    expect(normalizeRecents('bad', products)).toEqual([]);
    expect(normalizeRecents(['22222222'], null)).toEqual([]);
  });

  test('records checks without mutating inputs, newest first', () => {
    const products = { '11111111': entry('11111111', 1) };
    const recents = ['11111111'];
    const next = recordCheck(products, recents, product('22222222'), 2);
    expect(next.recents).toEqual(['22222222', '11111111']);
    expect(Object.keys(next.products).sort()).toEqual(['11111111', '22222222']);
    expect(products).toEqual({ '11111111': entry('11111111', 1) });
    expect(recents).toEqual(['11111111']);
    const again = recordCheck(next.products, next.recents, product('11111111'), 3);
    expect(again.recents).toEqual(['11111111', '22222222']);
    expect(again.products['11111111'].savedAt).toBe(3);
    expect(recordCheck(next.products, next.recents, null, 4)).toEqual({ products: next.products, recents: next.recents });
  });

  test('caps recent rows and evicts the oldest non-recent cached products', () => {
    const count = MAX_PRODUCTS + 3;
    const many = Array.from({ length: count }, (_, i) => String(10000000 + i));
    let products: any = {};
    let recents: string[] = [];
    for (const code of many) {
      const next = recordCheck(products, recents, product(code), Number(code));
      products = next.products;
      recents = next.recents;
    }
    expect(recents).toHaveLength(MAX_RECENTS);
    expect(recents[0]).toBe(many[count - 1]);
    expect(recents[recents.length - 1]).toBe(many[count - MAX_RECENTS]);
    expect(Object.keys(products)).toHaveLength(MAX_PRODUCTS);
    expect(products[many[0]]).toBeUndefined();
    expect(products[many[2]]).toBeUndefined();
    expect(products[many[3]]).toBeDefined();
    expect(products[many[count - 1]]).toBeDefined();

    const limited = recordCheck({ a: { ...entry('a', 1) }, b: { ...entry('b', 2) } }, ['a', 'b'], product('c'), 3, { maxProducts: 2, maxRecents: 2 });
    expect(Object.keys(limited.products).sort()).toEqual(['a', 'c']);
    expect(limited.recents).toEqual(['c', 'a']);
  });

  test('returns recent entries in order and clears everything', () => {
    const products = { a: entry('a', 1), b: entry('b', 2) };
    expect(recentEntries(products, ['b', 'missing', 'a'])).toEqual([
      { product: product('b'), savedAt: 2 },
      { product: product('a'), savedAt: 1 },
    ]);
    expect(recentEntries(products, null)).toEqual([]);
    expect(clearHistory()).toEqual({ products: {}, recents: [] });
    expect(MAX_PRODUCTS).toBeGreaterThan(MAX_RECENTS);
  });
});

describe('food-check: scanner bridge', () => {
  const nativeWith = (capabilities: string[], scanCode: any) => ({
    SnapnoteMiniApp: { capabilities, scanner: scanCode === undefined ? undefined : { scanCode } },
  });

  test('detects the host scanner only when the capability and call are present', () => {
    expect(nativeScanner(undefined)).toBeNull();
    expect(nativeScanner({})).toBeNull();
    expect(nativeScanner(nativeWith(['location.current'], async () => ({})))).toBeNull();
    expect(nativeScanner(nativeWith(['scanner.scanCode'], undefined))).toBeNull();
    const win = nativeWith(['scanner.scanCode'], async () => ({}));
    expect(nativeScanner(win)).toBe(win.SnapnoteMiniApp);
  });

  test('wraps the scanner result and asks for food barcode formats', async () => {
    let seen: any = null;
    const win = nativeWith(['scanner.scanCode'], async (args: any) => {
      seen = args;
      return { status: 'ok', value: { text: '3017620422003', format: 'ean13' } };
    });
    expect(await scanNative(win)).toEqual({ status: 'ok', text: '3017620422003', format: 'ean13' });
    expect(seen).toEqual({ formats: [...NATIVE_SCAN_FORMATS] });
    expect(NATIVE_SCAN_FORMATS).toEqual(['ean13', 'ean8', 'upce']);

    expect(await scanNative(nativeWith(['scanner.scanCode'], async () => ({ status: 'cancelled' })))).toEqual({ status: 'cancelled' });
    expect(await scanNative(nativeWith(['scanner.scanCode'], async () => ({ status: 'denied', code: 'busy' })))).toEqual({
      status: 'denied',
      code: 'busy',
    });
    expect(await scanNative(nativeWith(['scanner.scanCode'], async () => ({ status: 'ok', value: { text: '' } })))).toEqual({
      status: 'error',
      code: 'unavailable',
    });
    expect(await scanNative(nativeWith(['scanner.scanCode'], async () => null))).toEqual({ status: 'error', code: 'unavailable' });
    expect(
      await scanNative(
        nativeWith(['scanner.scanCode'], async () => {
          throw new Error('boom');
        }),
      ),
    ).toEqual({ status: 'error', code: 'unavailable' });
    expect(await scanNative(undefined)).toEqual({ status: 'unsupported' });
  });

  test('uses BarcodeDetector from the web only when image decoding exists too', () => {
    const Detector = function () {};
    expect(webScannerAvailable(undefined)).toBe(false);
    expect(webScannerAvailable({ BarcodeDetector: Detector })).toBe(false);
    expect(webScannerAvailable({ createImageBitmap: () => ({}) })).toBe(false);
    expect(webScannerAvailable({ BarcodeDetector: Detector, createImageBitmap: () => ({}) })).toBe(true);
  });

  test('reads the first barcode from a photo and tolerates missing detectors', async () => {
    expect(await detectBarcode({}, { Detector: undefined })).toBeNull();
    let seenFormats: any = null;
    let seenSource: any = null;
    class FakeDetector {
      constructor(options: any) {
        seenFormats = options.formats;
      }
      async detect(source: any) {
        seenSource = source;
        return [{ rawValue: '', format: 'ean_13' }, { rawValue: '3017620422003', format: 'ean_13' }];
      }
    }
    const source = { fake: true };
    expect(await detectBarcode(source, { Detector: FakeDetector })).toEqual({ text: '3017620422003', format: 'ean_13' });
    expect(seenFormats).toEqual([...WEB_SCAN_FORMATS]);
    expect(seenSource).toBe(source);
    class EmptyDetector {
      async detect() {
        return [];
      }
    }
    expect(await detectBarcode(source, { Detector: EmptyDetector })).toBeNull();
    class ThrowingDetector {
      constructor() {
        throw new Error('unsupported');
      }
    }
    expect(await detectBarcode(source, { Detector: ThrowingDetector })).toBeNull();
  });
});

describe('food-check: strings', () => {
  test('every English string has a Korean translation', () => {
    const enKeys = Object.keys(STRINGS.en).sort();
    const koKeys = Object.keys(STRINGS.ko).sort();
    expect(koKeys).toEqual(enKeys);
    for (const key of enKeys) {
      expect(STRINGS.en[key].length).toBeGreaterThan(0);
      expect(STRINGS.ko[key].length).toBeGreaterThan(0);
    }
  });
});
