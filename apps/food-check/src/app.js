import { createI18n, h, header, host, render, toast } from './kit/kit.js';
import { openStore } from './kit/store.js';
import { STRINGS } from './strings.js';
import {
  additiveName,
  allergenLabel,
  displayBrand,
  displayIngredients,
  displayName,
  formatAmount,
  hasLimitedData,
  nutritionRows,
  normalizeBarcode,
  productPageUrl,
} from './food.js';
import { fetchProduct, fetchProductImage } from './api.js';
import { STORE_KEYS, clearHistory, normalizeProducts, normalizeRecents, recentEntries, recordCheck } from './state.js';
import { detectBarcode, nativeScanner, scanNative, webScannerAvailable } from './scanner.js';

const t = createI18n(STRINGS);
document.documentElement.lang = t.locale;
document.title = t('title');
const numberLocale = host.locale || t.locale;

const CLASS_KEYS = {
  antioxidant: 'classAntioxidant',
  carrier: 'classCarrier',
  coagulant: 'classCoagulant',
  colour: 'classColour',
  emulsifier: 'classEmulsifier',
  'flavour-enhancer': 'classFlavourEnhancer',
  humectant: 'classHumectant',
  preservative: 'classPreservative',
  'propellent-gas': 'classPropellentGas',
  sequestrant: 'classSequestrant',
  stabiliser: 'classStabiliser',
  sweetener: 'classSweetener',
  thickener: 'classThickener',
};

const ANALYSIS_KEYS = {
  'palm-oil': { key: 'analysisPalmOil', tone: 'warn' },
  'palm-oil-free': { key: 'analysisPalmOilFree', tone: 'good' },
  vegan: { key: 'analysisVegan', tone: 'good' },
  'non-vegan': { key: 'analysisNonVegan', tone: 'plain' },
  vegetarian: { key: 'analysisVegetarian', tone: 'good' },
  'non-vegetarian': { key: 'analysisNonVegetarian', tone: 'plain' },
};

const NUTRIENT_KEYS = {
  energy: 'nutrientEnergy',
  fat: 'nutrientFat',
  saturatedFat: 'nutrientSaturatedFat',
  carbohydrates: 'nutrientCarbohydrates',
  sugars: 'nutrientSugars',
  fiber: 'nutrientFiber',
  protein: 'nutrientProtein',
  salt: 'nutrientSalt',
};

const ERROR_COPY = {
  invalid: ['errorInvalidTitle', 'errorInvalidBody'],
  not_found: ['errorNotFoundTitle', 'errorNotFoundBody'],
  network: ['errorNetworkTitle', 'errorNetworkBody'],
  no_barcode: ['errorNoBarcodeTitle', 'errorNoBarcodeBody'],
  scan: ['errorScanTitle', 'errorScanBody'],
};

const store = await openStore({ keys: STORE_KEYS });
const native = nativeScanner();
const photoScan = !native && webScannerAvailable();
const canScanAny = Boolean(native || photoScan);

const state = {
  view: 'home',
  products: normalizeProducts(await store.get('products')),
  recents: [],
  draft: '',
  status: 'idle', // idle | loading | error
  error: null,
  loadingCode: '',
  current: null, // { product, savedAt, live, stale }
  scanning: false,
};
state.recents = normalizeRecents(await store.get('recents'), state.products);

let lookupToken = 0;
let activeController = null;
const imageCache = new Map();
let imageToken = 0;

const root = document.getElementById('app');

// MARK: - Helpers

function formatWhen(ms) {
  if (!ms) return '';
  const date = new Date(ms);
  if (Number.isNaN(date.getTime())) return '';
  try {
    return new Intl.DateTimeFormat(numberLocale, { year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }).format(date);
  } catch {
    return date.toLocaleString();
  }
}

function formatDay(ms) {
  if (!ms) return '';
  const date = new Date(ms);
  if (Number.isNaN(date.getTime())) return '';
  try {
    return new Intl.DateTimeFormat(numberLocale, { year: 'numeric', month: 'short', day: 'numeric' }).format(date);
  } catch {
    return date.toLocaleDateString();
  }
}

function gradeClass(grade) {
  return grade ? `grade-${grade}` : 'grade-none';
}

function scrollToTop() {
  try {
    window.scrollTo(0, 0);
  } catch {
    // A non-scrolling webview still renders fine.
  }
}

function isOffline() {
  return typeof navigator !== 'undefined' && navigator.onLine === false;
}

async function saveHistory() {
  try {
    await Promise.all([store.set('products', state.products), store.set('recents', state.recents)]);
  } catch {
    // Storage refused or full: keep the in-memory copy for this session.
  }
}

// MARK: - Actions

async function lookup(rawInput, options = {}) {
  const normalized = normalizeBarcode(rawInput, { format: options.format || '' });
  if (!normalized.ok) {
    lookupToken += 1;
    if (activeController) activeController.abort();
    state.view = 'home';
    state.current = null;
    state.status = 'error';
    state.error = { kind: 'invalid', code: String(rawInput ?? '').trim() };
    state.draft = String(rawInput ?? '').trim();
    draw();
    return;
  }

  const code = normalized.code;
  const token = ++lookupToken;
  if (activeController) activeController.abort();
  const controller = typeof AbortController === 'function' ? new AbortController() : null;
  activeController = controller;
  const timer = controller ? setTimeout(() => controller.abort(), 12000) : null;

  state.view = 'home';
  state.current = null;
  state.status = 'loading';
  state.error = null;
  state.loadingCode = code;
  state.draft = String(rawInput ?? '').trim();
  draw();
  scrollToTop();

  try {
    const result = await fetchProduct(code, { signal: controller ? controller.signal : undefined });
    if (token !== lookupToken) return;
    if (result.status === 'found') {
      const savedAt = Date.now();
      const next = recordCheck(state.products, state.recents, result.product, savedAt);
      state.products = next.products;
      state.recents = next.recents;
      await saveHistory();
      if (token !== lookupToken) return;
      state.current = { product: result.product, savedAt, live: true, stale: false };
      state.view = 'product';
      state.status = 'idle';
      state.error = null;
      state.draft = '';
      draw();
      scrollToTop();
    } else {
      state.status = 'error';
      state.error = { kind: 'not_found', code };
      draw();
    }
  } catch {
    if (token !== lookupToken) return;
    const cached = state.products[code];
    if (cached) {
      state.current = { product: cached.product, savedAt: cached.savedAt, live: false, stale: true };
      state.view = 'product';
      state.status = 'idle';
      state.error = null;
      state.draft = '';
      draw();
      scrollToTop();
    } else {
      state.status = 'error';
      state.error = { kind: 'network', code };
      draw();
    }
  } finally {
    if (timer) clearTimeout(timer);
    if (activeController === controller) activeController = null;
  }
}

function submitManual() {
  if (state.status === 'loading') return;
  lookup(state.draft);
}

function openRecent(code) {
  const cached = state.products[code];
  if (!cached) return;
  lookupToken += 1;
  if (activeController) {
    activeController.abort();
    activeController = null;
  }
  state.current = { product: cached.product, savedAt: cached.savedAt, live: false, stale: isOffline() };
  state.view = 'product';
  state.status = 'idle';
  state.error = null;
  draw();
  scrollToTop();
}

function goHome() {
  lookupToken += 1;
  if (activeController) {
    activeController.abort();
    activeController = null;
  }
  state.view = 'home';
  state.current = null;
  state.status = 'idle';
  state.error = null;
  draw();
  scrollToTop();
}

async function clearAll() {
  const ok = typeof window !== 'undefined' && typeof window.confirm === 'function' ? window.confirm(t('clearConfirm')) : true;
  if (!ok) return;
  const cleared = clearHistory();
  state.products = cleared.products;
  state.recents = cleared.recents;
  await saveHistory();
  toast(t('cleared'));
  draw();
}

async function scanAndLookup() {
  if (state.scanning) return;
  if (native) {
    state.scanning = true;
    let result;
    try {
      result = await scanNative();
    } finally {
      state.scanning = false;
    }
    if (result.status === 'ok') {
      await lookup(result.text, { format: result.format });
      return;
    }
    if (result.status === 'cancelled') return;
    if (result.status === 'unsupported') {
      toast(t('scanUnavailableToast'));
      return;
    }
    state.view = 'home';
    state.current = null;
    state.status = 'error';
    state.error = { kind: 'scan', code: '' };
    draw();
    scrollToTop();
    return;
  }
  if (photoScan && photoInput) {
    photoInput.click();
    return;
  }
  toast(t('scanUnavailableToast'));
}

async function handlePhotoFile(file) {
  if (!file || state.scanning) return;
  state.scanning = true;
  let hit = null;
  let failed = false;
  try {
    const bitmap = await createImageBitmap(file);
    try {
      hit = await detectBarcode(bitmap);
    } finally {
      if (bitmap && typeof bitmap.close === 'function') bitmap.close();
    }
  } catch {
    failed = true;
  }
  state.scanning = false;
  if (hit && hit.text) {
    await lookup(hit.text, { format: hit.format });
    return;
  }
  state.view = 'home';
  state.current = null;
  state.status = 'error';
  state.error = { kind: failed ? 'scan' : 'no_barcode', code: '' };
  draw();
  scrollToTop();
}

// MARK: - Images

function fillThumb(slot, src, alt) {
  if (!slot) return;
  slot.removeAttribute('aria-hidden');
  slot.replaceChildren(h('img', { class: 'fc-thumb-img', src, alt, loading: 'lazy' }));
}

function hydrateProductImage(product) {
  const token = ++imageToken;
  const url = product.imageUrl;
  if (!url || isOffline()) return;
  const alt = displayName(product, t.locale) || t('unnamedProduct');
  if (imageCache.has(url)) {
    fillThumb(document.querySelector('.fc-thumb'), imageCache.get(url), alt);
    return;
  }
  fetchProductImage(url).then((blob) => {
    if (!blob) return;
    const objectUrl = URL.createObjectURL(blob);
    imageCache.set(url, objectUrl);
    while (imageCache.size > 12) {
      const [oldUrl, oldObjectUrl] = imageCache.entries().next().value;
      imageCache.delete(oldUrl);
      URL.revokeObjectURL(oldObjectUrl);
    }
    if (token !== imageToken) return;
    fillThumb(document.querySelector('.fc-thumb'), objectUrl, alt);
  });
}

// MARK: - Home

function scanCard() {
  const busy = state.status === 'loading';
  const scanButton = canScanAny
    ? h(
        'button',
        { type: 'button', class: 'mk-button fc-scan-button', disabled: busy || state.scanning, onclick: scanAndLookup },
        h('span', { class: 'fc-scan-glyph', 'aria-hidden': 'true' }),
        native ? t('scanButton') : t('photoButton'),
      )
    : null;
  const help = native ? t('scanHelp') : photoScan ? t('photoHelp') : t('scannerUnavailable');
  const input = h('input', {
    class: 'mk-input fc-barcode-input',
    type: 'text',
    inputmode: 'numeric',
    autocomplete: 'off',
    autocapitalize: 'off',
    spellcheck: 'false',
    maxlength: '20',
    enterkeyhint: 'search',
    placeholder: t('manualPlaceholder'),
    value: state.draft,
    'aria-label': t('manualLabel'),
    oninput: (event) => {
      state.draft = event.target.value;
    },
  });
  return h(
    'section',
    { class: 'fc-scan-card', 'aria-label': t('title') },
    scanButton,
    h('p', { class: 'fc-scan-help' }, help),
    h(
      'form',
      {
        class: 'fc-manual-form',
        onsubmit: (event) => {
          event.preventDefault();
          submitManual();
        },
      },
      h('label', { class: 'fc-manual-field' }, h('span', null, t('manualLabel')), input),
      h('button', { type: 'submit', class: 'mk-button fc-check-button', disabled: busy }, t('manualAction')),
    ),
    h('p', { class: 'fc-home-note' }, t('homeNote')),
    store.volatile ? h('p', { class: 'fc-home-note' }, t('storageVolatile')) : null,
  );
}

function homeStatusCard() {
  if (state.status === 'loading') {
    return h(
      'div',
      { class: 'mk-card fc-status-card', role: 'status', 'aria-live': 'polite' },
      h('span', { class: 'fc-spinner', 'aria-hidden': 'true' }),
      h('span', { class: 'fc-status-text' }, t('loadingCode', { code: state.loadingCode })),
    );
  }
  if (state.status !== 'error' || !state.error) return null;
  const error = state.error;
  const kind = error.kind;
  const pair = ERROR_COPY[kind] || ERROR_COPY.network;
  const body = t(pair[1], { code: error.code || '' });
  const actions = [];
  if (kind === 'network' || kind === 'not_found') {
    actions.push(
      h('button', { type: 'button', class: 'mk-button fc-error-retry', onclick: () => lookup(error.code) }, t('tryAgain')),
    );
  } else if ((kind === 'scan' || kind === 'no_barcode') && canScanAny) {
    actions.push(h('button', { type: 'button', class: 'mk-button fc-error-retry', onclick: scanAndLookup }, t('tryAgain')));
  }
  if (kind === 'not_found' && error.code) {
    actions.push(
      h(
        'a',
        {
          class: 'mk-button secondary fc-error-link',
          href: productPageUrl(error.code),
          target: '_blank',
          rel: 'noopener noreferrer',
        },
        t('viewOnOff'),
      ),
    );
  }
  return h(
    'div',
    { class: 'mk-card fc-error-card', role: 'alert' },
    h('p', { class: 'fc-error-title' }, t(pair[0])),
    h('p', { class: 'fc-error-body' }, body),
    actions.length ? h('div', { class: 'fc-error-actions' }, actions) : null,
  );
}

function recentRow({ product, savedAt }) {
  const name = displayName(product, t.locale) || t('unnamedProduct');
  const brand = displayBrand(product, name);
  const detail = [brand, formatDay(savedAt)].filter(Boolean).join(' · ') || product.code;
  const grade = product.grade;
  return h(
    'li',
    null,
    h(
      'button',
      { type: 'button', class: 'mk-row fc-recent-row', onclick: () => openRecent(product.code) },
      h('span', { class: `fc-grade fc-grade-small ${gradeClass(grade)}`, 'aria-hidden': 'true' }, grade ? grade.toUpperCase() : '–'),
      h('span', { class: 'mk-visually-hidden' }, grade ? `${t('nutriscoreLabel')} ${grade.toUpperCase()}` : `${t('nutriscoreLabel')} ${t('notListed')}`),
      h('span', { class: 'mk-row-main' }, h('span', { class: 'mk-row-title' }, name), h('span', { class: 'mk-row-detail' }, detail)),
      h('span', { class: 'fc-chevron', 'aria-hidden': 'true' }, '›'),
    ),
  );
}

function introCard() {
  const items = [
    { badge: t('introNutriBadge'), title: t('introNutriTitle'), body: t('introNutriBody') },
    { badge: t('introNovaBadge'), title: t('introNovaTitle'), body: t('introNovaBody') },
    { badge: t('introAddBadge'), title: t('introAddTitle'), body: t('introAddBody') },
  ];
  return h(
    'section',
    { class: 'mk-card fc-intro', 'aria-label': t('introTitle') },
    h('h2', { class: 'fc-intro-heading' }, t('introTitle')),
    h(
      'ul',
      { class: 'fc-intro-list' },
      items.map((item) =>
        h(
          'li',
          { class: 'fc-intro-item' },
          h('span', { class: 'fc-intro-badge', 'aria-hidden': 'true' }, item.badge),
          h('div', null, h('p', { class: 'fc-intro-title' }, item.title), h('p', { class: 'fc-intro-text' }, item.body)),
        ),
      ),
    ),
  );
}

function homeView() {
  const children = [scanCard()];
  const status = homeStatusCard();
  if (status) children.push(status);
  const entries = recentEntries(state.products, state.recents);
  if (entries.length) {
    children.push(
      h(
        'section',
        { class: 'fc-recent-section', 'aria-label': t('recentTitle') },
        h(
          'div',
          { class: 'fc-section-head' },
          h('h2', null, t('recentTitle')),
          h('button', { type: 'button', class: 'fc-clear', onclick: clearAll }, t('clearHistory')),
        ),
        h('ul', { class: 'mk-list fc-recent-list' }, entries.map(recentRow)),
      ),
    );
  } else {
    children.push(introCard());
  }
  return children;
}

// MARK: - Product

function scoreTiles(product) {
  const hasGrade = Boolean(product.grade);
  let gradeMain = t('notListed');
  if (hasGrade) {
    gradeMain = product.score !== null ? t('scoreValue', { n: formatAmount(product.score, numberLocale, 0) }) : t('gradeValue', { grade: product.grade.toUpperCase() });
  }
  const nutri = h(
    'section',
    { class: 'fc-tile', 'aria-label': t('nutriscoreLabel') },
    h('div', { class: 'fc-tile-label' }, t('nutriscoreLabel')),
    h(
      'div',
      { class: 'fc-tile-body' },
      h('span', { class: `fc-grade ${gradeClass(product.grade)}` }, hasGrade ? product.grade.toUpperCase() : '–'),
      h('div', { class: 'fc-tile-copy' }, h('span', { class: 'fc-tile-main' }, gradeMain), h('span', { class: 'fc-tile-sub' }, t('nutriscoreBest'))),
    ),
  );

  const hasNova = product.nova === 1 || product.nova === 2 || product.nova === 3 || product.nova === 4;
  const novaMain = hasNova ? t(`nova${product.nova}`) : t('notListed');
  const nova = h(
    'section',
    { class: 'fc-tile', 'aria-label': t('novaLabel') },
    h('div', { class: 'fc-tile-label' }, t('novaLabel')),
    h(
      'div',
      { class: 'fc-tile-body' },
      h('span', { class: `fc-nova ${hasNova ? `nova-${product.nova}` : 'nova-none'}` }, hasNova ? String(product.nova) : '–'),
      h('div', { class: 'fc-tile-copy' }, h('span', { class: 'fc-tile-main' }, novaMain), h('span', { class: 'fc-tile-sub' }, t('novaScale'))),
    ),
  );
  return h('div', { class: 'fc-scores' }, nutri, nova);
}

function additivesCard(product) {
  const list = product.additives;
  let body;
  if (list.length) {
    body = h(
      'ul',
      { class: 'fc-additive-list' },
      list.map((additive) => {
        const name = additiveName(additive, t.locale);
        const classes = additive.classes.map((item) => (CLASS_KEYS[item] ? t(CLASS_KEYS[item]) : item.replace(/-/g, ' '))).filter(Boolean);
        return h(
          'li',
          { class: 'fc-additive-row' },
          h('span', { class: 'fc-additive-code' }, additive.code),
          h(
            'div',
            { class: 'fc-additive-info' },
            name ? h('span', { class: 'fc-additive-name' }, name) : null,
            classes.length ? h('span', { class: 'fc-additive-classes' }, classes.join(' · ')) : null,
          ),
        );
      }),
    );
  } else if (product.additivesCount > 0) {
    body = h('p', { class: 'fc-none' }, t('additivesMissing'));
  } else {
    body = h('p', { class: 'fc-none' }, t('additivesNone'));
  }
  return h(
    'section',
    { class: 'mk-card fc-card' },
    h(
      'div',
      { class: 'fc-card-title-row' },
      h('h2', { class: 'fc-card-title' }, t('additivesTitle')),
      list.length ? h('span', { class: 'fc-count' }, t('additiveCount', { n: list.length })) : null,
    ),
    body,
  );
}

function allergenCard(product) {
  const groups = [];
  if (product.allergens.length) {
    groups.push(
      h(
        'div',
        { class: 'fc-allergen-group' },
        h('span', { class: 'fc-group-label' }, t('contains')),
        h(
          'div',
          { class: 'fc-chips' },
          product.allergens.map((allergen) => h('span', { class: 'fc-allergen-chip' }, allergenLabel(allergen, t.locale))),
        ),
      ),
    );
  }
  if (product.traces.length) {
    groups.push(
      h(
        'div',
        { class: 'fc-allergen-group' },
        h('span', { class: 'fc-group-label' }, t('mayContain')),
        h(
          'div',
          { class: 'fc-chips' },
          product.traces.map((allergen) => h('span', { class: 'fc-allergen-chip fc-chip-outline' }, allergenLabel(allergen, t.locale))),
        ),
      ),
    );
  }
  return h(
    'section',
    { class: 'mk-card fc-card fc-allergen-card' },
    h('div', { class: 'fc-card-title-row' }, h('h2', { class: 'fc-card-title' }, t('allergensTitle'))),
    groups.length ? groups : h('p', { class: 'fc-none' }, t('allergensNone')),
    h('p', { class: 'fc-safety' }, t('allergensSafety')),
  );
}

function ingredientsCard(product) {
  const text = displayIngredients(product, t.locale);
  const chips = product.analysis.length
    ? h(
        'div',
        { class: 'fc-analysis' },
        product.analysis
          .map((tag) => {
            const info = ANALYSIS_KEYS[tag];
            if (!info) return null;
            return h('span', { class: `fc-analysis-chip fc-analysis-${info.tone}` }, t(info.key));
          })
          .filter(Boolean),
      )
    : null;
  return h(
    'section',
    { class: 'mk-card fc-card' },
    h('div', { class: 'fc-card-title-row' }, h('h2', { class: 'fc-card-title' }, t('ingredientsTitle'))),
    chips,
    text ? h('p', { class: 'fc-ingredients' }, text) : h('p', { class: 'fc-none' }, t('ingredientsNone')),
  );
}

function nutritionCard(product) {
  const rows = nutritionRows(product);
  const basis = product.basis === '100ml' ? t('per100ml') : t('per100g');
  let body;
  if (rows.length) {
    body = h(
      'table',
      { class: 'fc-nutrition' },
      h(
        'tbody',
        null,
        rows.map((row) =>
          h(
            'tr',
            { class: row.indent ? 'fc-sub' : null },
            h('th', { scope: 'row' }, t(NUTRIENT_KEYS[row.key] || row.key)),
            h('td', null, `${formatAmount(row.value, numberLocale, row.digits)} ${row.unit}`),
          ),
        ),
      ),
    );
  } else {
    body = h('p', { class: 'fc-none' }, t('nutritionNone'));
  }
  return h(
    'section',
    { class: 'mk-card fc-card' },
    h(
      'div',
      { class: 'fc-card-title-row' },
      h('h2', { class: 'fc-card-title' }, t('nutritionTitle')),
      rows.length ? h('span', { class: 'fc-basis' }, basis) : null,
    ),
    body,
  );
}

function productView(current) {
  const p = current.product;
  const name = displayName(p, t.locale) || t('unnamedProduct');
  const brand = displayBrand(p, name);
  const meta = [brand, p.quantity].filter(Boolean).join(' · ');
  const offline = current.stale || (!current.live && isOffline());
  const timeText = current.savedAt ? t(current.live ? 'checkedAt' : 'savedAt', { date: formatWhen(current.savedAt) }) : '';
  const top = h(
    'div',
    { class: 'fc-topbar' },
    h('button', { type: 'button', class: 'fc-back', onclick: goHome }, `‹ ${t('back')}`),
    canScanAny ? h('button', { type: 'button', class: 'fc-scan-again', onclick: scanAndLookup }, t('scanAnother')) : null,
  );
  const banner = offline
    ? h('p', { class: 'fc-offline', role: 'status' }, t('offlineBanner', { date: formatWhen(current.savedAt) }))
    : null;
  const card = h(
    'section',
    { class: 'mk-card fc-product-card' },
    h(
      'div',
      { class: 'fc-product-head' },
      h('div', { class: 'fc-thumb', 'aria-hidden': 'true' }, h('span', { class: 'fc-thumb-bars' })),
      h(
        'div',
        { class: 'fc-product-info' },
        h('h2', { class: 'fc-product-name' }, name),
        meta ? h('p', { class: 'fc-product-meta' }, meta) : null,
        h('p', { class: 'fc-product-code' }, `${t('barcodeLabel')} ${p.code}`),
      ),
    ),
    timeText ? h('p', { class: 'fc-time' }, timeText) : null,
  );
  const footer = h(
    'footer',
    { class: 'fc-footer' },
    h(
      'a',
      {
        class: 'mk-button secondary block fc-off-link',
        href: productPageUrl(p.code),
        target: '_blank',
        rel: 'noopener noreferrer',
      },
      t('viewOnOff'),
    ),
    hasLimitedData(p) ? h('p', { class: 'fc-limited' }, t('limitedData')) : null,
    h('p', null, t('dataSource')),
    h('p', null, t('safetyNote')),
  );
  return [top, banner, card, scoreTiles(p), additivesCard(p), allergenCard(p), ingredientsCard(p), nutritionCard(p), footer];
}

// MARK: - Render

function draw() {
  if (state.view === 'product' && state.current) {
    render(root, header(t('title'), t('subtitle')), productView(state.current));
    hydrateProductImage(state.current.product);
  } else {
    imageToken += 1;
    render(root, header(t('title'), t('subtitle')), homeView());
  }
}

let photoInput = null;
if (photoScan) {
  photoInput = h('input', {
    type: 'file',
    accept: 'image/*',
    capture: 'environment',
    class: 'fc-file-input',
    hidden: true,
    tabindex: '-1',
    'aria-hidden': 'true',
  });
  photoInput.addEventListener('change', () => {
    const file = photoInput.files && photoInput.files[0];
    photoInput.value = '';
    if (file) handlePhotoFile(file);
  });
  document.body.append(photoInput);
}

draw();
host.ready();
