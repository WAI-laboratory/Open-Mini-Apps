import { copyText, createI18n, h, header, host, prefs, render, toast } from './kit/kit.js';
import { openStore } from './kit/store.js';
import { STRINGS } from './strings.js';
import { CATEGORIES, CURRENCY, category, convert, convertCurrency, defaultPair, formatNumber, parseNumber, plainNumber, unitIn, visibleUnits } from './units.js';

const t = createI18n(STRINGS);
document.documentElement.lang = t.locale;
document.title = t('title');

const numberLocale = host.locale || t.locale;
// Korean units and pairs for Korean-language or Korean-region devices; US units first on US devices.
const korean = t.locale === 'ko' || host.region === 'KR';
const isVisible = (categoryId, unitId) => visibleUnits(category(categoryId), korean).some((u) => u.id === unitId);
const decimalSeparator = (() => {
  try {
    return new Intl.NumberFormat(numberLocale).formatToParts(1.5).find((part) => part.type === 'decimal').value;
  } catch {
    return '.';
  }
})();

const RATES_MAX_AGE = 6 * 60 * 60 * 1000;
const currencyNames = (() => {
  try {
    return new Intl.DisplayNames([t.locale], { type: 'currency' });
  } catch {
    return null;
  }
})();

const store = await openStore({ keys: ['favorites', 'fx'] });
const saved = prefs.get('units.last', null);
const state = {
  category: saved && (saved.category === CURRENCY.id || category(saved.category)) ? saved.category : 'length',
  from: saved ? saved.from : null,
  to: saved ? saved.to : null,
  input: saved && typeof saved.input === 'string' ? saved.input : '1',
  favorites: (await store.get('favorites')) || [],
  rates: (await store.get('fx')) || null,
  ratesState: 'idle', // idle | loading | failed
};

function unitsFor(categoryId) {
  if (categoryId !== CURRENCY.id) return visibleUnits(category(categoryId), korean);
  if (!state.rates) return [];
  const codes = [state.rates.base, ...Object.keys(state.rates.rates)].sort();
  return codes.map((code) => ({ id: code, symbol: code, name: { en: (currencyNames && currencyNames.of(code)) || code } }));
}

function ensurePair() {
  const units = unitsFor(state.category);
  const ids = units.map((unit) => unit.id);
  const defaults =
    state.category === CURRENCY.id
      ? preferredCurrencies(ids)
      : defaultPair(category(state.category), { korean, measurementSystem: host.measurementSystem, temperatureUnit: host.temperatureUnit });
  if (!ids.includes(state.from)) state.from = defaults[0];
  if (!ids.includes(state.to) || state.to === state.from) state.to = defaults[1];
}

function preferredCurrencies(ids) {
  const local = (() => {
    const region = host.region;
    const byRegion = { KR: 'KRW', JP: 'JPY', GB: 'GBP', CN: 'CNY', TW: 'TWD', IN: 'INR', CA: 'CAD', AU: 'AUD', CH: 'CHF' };
    return byRegion[region] || (t.locale === 'ko' ? 'KRW' : 'EUR');
  })();
  const first = ids.includes('USD') ? 'USD' : ids[0];
  const second = ids.includes(local) && local !== first ? local : ids.find((id) => id !== first);
  return [first, second];
}

function remember() {
  prefs.set('units.last', { category: state.category, from: state.from, to: state.to, input: state.input });
}

function convertValue(value, fromId, toId) {
  if (state.category === CURRENCY.id) return state.rates ? convertCurrency(value, fromId, toId, state.rates) : NaN;
  const c = category(state.category);
  return convert(value, unitIn(c, fromId), unitIn(c, toId));
}

function unitLabel(unit) {
  const name = unit.name[t.locale] || unit.name.en;
  return name === unit.symbol ? name : `${name} (${unit.symbol})`;
}

const symbolOf = (id) => {
  const unit = unitsFor(state.category).find((u) => u.id === id);
  return unit ? unit.symbol : id;
};

// MARK: - Rates

async function refreshRates({ force = false } = {}) {
  const fresh = state.rates && Date.now() - state.rates.fetchedAt < RATES_MAX_AGE;
  if ((fresh && !force) || state.ratesState === 'loading') return;
  state.ratesState = 'loading';
  if (state.category === CURRENCY.id) draw();
  try {
    const response = await fetch(`${host.platformOrigin}/api/mini-apps/v1/fx`, { cache: 'no-store' });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const data = await response.json();
    if (!data || typeof data.base !== 'string' || typeof data.rates !== 'object' || typeof data.date !== 'string') throw new Error('bad rates');
    state.rates = { base: data.base, date: data.date, rates: data.rates, fetchedAt: Date.now() };
    await store.set('fx', state.rates);
    state.ratesState = 'idle';
  } catch {
    state.ratesState = 'failed';
  }
  if (state.category === CURRENCY.id) draw();
}

function ratesStatus() {
  if (state.category !== CURRENCY.id) return null;
  if (!state.rates) {
    return h(
      'div',
      { class: 'mk-card', role: 'status' },
      h('p', { style: 'margin:0' }, state.ratesState === 'loading' ? t('ratesLoading') : t('ratesMissing')),
      state.ratesState === 'failed' ? h('div', { class: 'mk-actions' }, h('button', { type: 'button', class: 'mk-button', onclick: () => refreshRates({ force: true }) }, t('retry'))) : null,
    );
  }
  const date = new Date(`${state.rates.date}T12:00:00Z`).toLocaleDateString(t.locale, { year: 'numeric', month: 'short', day: 'numeric' });
  const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
  const text = state.ratesState === 'loading' ? t('ratesLoading') : offline ? t('ratesOffline', { date }) : state.ratesState === 'failed' ? t('ratesStale', { date }) : t('ratesSource', { date });
  return h(
    'div',
    { class: 'rates-status', role: 'status' },
    h('span', null, text),
    state.ratesState === 'failed' ? h('button', { type: 'button', class: 'mk-chip', onclick: () => refreshRates({ force: true }) }, t('retry')) : null,
  );
}

// MARK: - View

const root = document.getElementById('app');
let resultNode;
let listNode;
let starNode;

function draw() {
  ensurePair();
  const units = unitsFor(state.category);
  const chips = h(
    'nav',
    { class: 'mk-chips', 'aria-label': t('categories') },
    [...CATEGORIES, CURRENCY].map((c) =>
      h(
        'button',
        {
          type: 'button',
          class: 'mk-chip',
          'aria-pressed': c.id === state.category ? 'true' : 'false',
          onclick: () => {
            state.category = c.id;
            remember();
            draw();
            if (c.id === CURRENCY.id) refreshRates();
            window.scrollTo({ top: 0 });
          },
        },
        c.name[t.locale] || c.name.en,
      ),
    ),
  );

  const select = (value, label, onchange) =>
    h(
      'select',
      { class: 'mk-select', 'aria-label': label, onchange: (event) => onchange(event.target.value), disabled: units.length === 0 },
      units.map((unit) => h('option', { value: unit.id, selected: unit.id === value }, unitLabel(unit))),
    );

  const input = h('input', {
    class: 'mk-input value-input',
    type: 'text',
    inputmode: 'decimal',
    autocomplete: 'off',
    enterkeyhint: 'done',
    'aria-label': t('value'),
    value: state.input,
    oninput: (event) => {
      state.input = event.target.value;
      remember();
      update();
    },
  });

  resultNode = h('button', {
    type: 'button',
    class: 'result',
    'aria-label': t('result'),
    onclick: async () => {
      const value = convertValue(parseNumber(state.input, decimalSeparator), state.from, state.to);
      if (!Number.isFinite(value)) return;
      toast((await copyText(plainNumber(value))) ? t('copied') : t('copyFailed'));
    },
  });

  starNode = h('button', { type: 'button', class: 'mk-icon-button star', onclick: toggleFavorite });

  const converter = h(
    'section',
    { class: 'mk-card converter', 'aria-label': t('title') },
    h('label', { class: 'mk-field' }, h('span', null, t('from')), input),
    select(state.from, t('from'), (value) => {
      state.from = value;
      if (state.to === value) state.to = units.find((u) => u.id !== value).id;
      remember();
      draw();
    }),
    h(
      'div',
      { class: 'swap-row' },
      h(
        'button',
        {
          type: 'button',
          class: 'mk-icon-button',
          'aria-label': t('swap'),
          onclick: () => {
            [state.from, state.to] = [state.to, state.from];
            remember();
            draw();
          },
        },
        '⇅',
      ),
      starNode,
    ),
    h('div', { class: 'mk-field' }, h('span', null, t('to')), resultNode),
    select(state.to, t('to'), (value) => {
      state.to = value;
      if (state.from === value) state.from = units.find((u) => u.id !== value).id;
      remember();
      draw();
    }),
  );

  // A pair saved with a unit this device does not list (a Korean unit on an English device) is hidden, not lost.
  const favorites = state.favorites.filter(
    (f) => f.category === CURRENCY.id || (category(f.category) && isVisible(f.category, f.from) && isVisible(f.category, f.to)),
  );
  listNode = h('ul', { class: 'mk-list' });

  render(
    root,
    header(t('title'), t('subtitle')),
    chips,
    ratesStatus(),
    converter,
    favorites.length
      ? h(
          'section',
          { class: 'mk-section' },
          h('h2', null, t('favorites')),
          h(
            'ul',
            { class: 'mk-list' },
            favorites.map((fav) => {
              const c = fav.category === CURRENCY.id ? CURRENCY : category(fav.category);
              const pair = fav.category === CURRENCY.id ? `${fav.from} → ${fav.to}` : `${unitIn(c, fav.from).symbol} → ${unitIn(c, fav.to).symbol}`;
              return h(
                'li',
                { class: 'mk-row' },
                h(
                  'button',
                  {
                    type: 'button',
                    class: 'fav',
                    onclick: () => {
                      Object.assign(state, { category: fav.category, from: fav.from, to: fav.to });
                      remember();
                      draw();
                      if (fav.category === CURRENCY.id) refreshRates();
                    },
                  },
                  h('span', { class: 'mk-row-title' }, pair),
                  h('span', { class: 'mk-row-detail' }, c.name[t.locale] || c.name.en),
                ),
                h('button', { type: 'button', class: 'mk-icon-button', 'aria-label': t('removePair', { pair }), onclick: () => removeFavorite(fav) }, '✕'),
              );
            }),
          ),
        )
      : null,
    units.length ? h('section', { class: 'mk-section' }, h('h2', null, t('allUnits')), listNode) : null,
    state.category === CURRENCY.id ? h('p', { class: 'mk-note' }, t('ratesNote')) : null,
  );
  update();
}

function update() {
  if (!resultNode) return;
  const value = parseNumber(state.input, decimalSeparator);
  const valid = Number.isFinite(value);
  const result = valid ? convertValue(value, state.from, state.to) : NaN;
  resultNode.textContent = valid ? `${formatNumber(result, numberLocale)} ${symbolOf(state.to)}` : t('enterNumber');
  resultNode.classList.toggle('placeholder', !valid);

  const isFavorite = state.favorites.some((f) => f.category === state.category && f.from === state.from && f.to === state.to);
  starNode.textContent = isFavorite ? '★' : '☆';
  starNode.setAttribute('aria-label', t('savePair'));
  starNode.setAttribute('aria-pressed', isFavorite ? 'true' : 'false');

  if (!listNode) return;
  const units = unitsFor(state.category);
  render(
    listNode,
    units
      .filter((unit) => unit.id !== state.from)
      .map((unit) => {
        const converted = valid ? convertValue(value, state.from, unit.id) : NaN;
        return h(
          'li',
          null,
          h(
            'button',
            {
              type: 'button',
              class: 'mk-row',
              onclick: async () => {
                if (!Number.isFinite(converted)) return;
                toast((await copyText(plainNumber(converted))) ? t('copied') : t('copyFailed'));
              },
            },
            h('span', { class: 'mk-row-main' }, h('span', { class: 'mk-row-title' }, unit.name[t.locale] || unit.name.en)),
            h('span', { class: 'mk-row-value' }, `${formatNumber(converted, numberLocale)} ${unit.symbol}`),
          ),
        );
      }),
  );
}

async function toggleFavorite() {
  const index = state.favorites.findIndex((f) => f.category === state.category && f.from === state.from && f.to === state.to);
  if (index >= 0) state.favorites.splice(index, 1);
  else state.favorites = [{ category: state.category, from: state.from, to: state.to }, ...state.favorites].slice(0, 20);
  await store.set('favorites', state.favorites);
  toast(index >= 0 ? t('pairRemoved') : t('pairSaved'));
  draw();
}

async function removeFavorite(fav) {
  state.favorites = state.favorites.filter((f) => f !== fav);
  await store.set('favorites', state.favorites);
  toast(t('pairRemoved'));
  draw();
}

window.addEventListener('online', () => {
  if (state.category === CURRENCY.id) refreshRates({ force: state.ratesState === 'failed' });
});
window.addEventListener('offline', () => {
  if (state.category === CURRENCY.id) draw();
});

draw();
if (state.category === CURRENCY.id) refreshRates();
host.ready();
