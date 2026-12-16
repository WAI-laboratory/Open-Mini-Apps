import { createI18n, h, header, host, openSheet, render, segments, toast } from './kit/kit.js';
import { openStore } from './kit/store.js';
import { STRINGS } from './strings.js';
import {
  BOARD_QUOTES,
  COINS,
  COIN_BY_SYMBOL,
  DEFAULT_COINS,
  MAX_COINS,
  ageParts,
  assetName,
  boardQuoteOptions,
  changeClass,
  coinName,
  defaultQuote,
  fiatOptions,
  formatAssetAmount,
  formatFiat,
  formatPercent,
  isFresh,
  parseAmount,
  rangePosition,
  rateBetween,
  sanitizeCachedFiat,
  sanitizeCachedPrices,
  sanitizeCoinList,
  sanitizeConverter,
  toggleCoin,
  visibleCoins,
} from './markets.js';
import { createProvider } from './provider.js';

const t = createI18n(STRINGS);
const locale = host.locale || t.locale;
document.documentElement.lang = t.locale;
document.title = t('title');

const STORE_KEYS = ['settings', 'coins', 'converter', 'prices', 'fiat'];
const PRICES_TTL = 25_000;
const FIAT_TTL = 60 * 60 * 1000;
const REQUEST_TIMEOUT = 12_000;
const AUTO_REFRESH_MS = 30_000;

const provider = createProvider({ platformOrigin: host.platformOrigin, inSnapnote: host.inSnapnote });
const root = document.getElementById('app');

const state = {
  tab: 'board',
  coins: [...DEFAULT_COINS],
  quote: defaultQuote({ currency: host.currency, region: host.region }),
  prices: {},
  pricesFetchedAt: 0,
  pricesSource: '',
  pricesState: 'idle',
  pricesError: '',
  pricesLoading: false,
  fiat: { currencies: [], rates: { USD: 1 }, date: '', fetchedAt: 0, source: '' },
  fiatState: 'idle',
  fiatError: '',
  fiatLoading: false,
  converter: { from: 'BTC', to: 'USD', amount: '1' },
};

let store;
let readyCalled = false;
let converterSaveTimer;

// MARK: - Small helpers

function online() {
  return typeof navigator === 'undefined' || navigator.onLine !== false;
}

function persist(key, value) {
  if (!store) return Promise.resolve();
  return Promise.resolve(store.set(key, value)).catch(() => undefined);
}

function saveSettings() {
  return persist('settings', { tab: state.tab, quote: state.quote });
}

function queueConverterSave() {
  clearTimeout(converterSaveTimer);
  converterSaveTimer = setTimeout(() => {
    persist('converter', { ...state.converter });
  }, 250);
}

function withTimeout(factory) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT);
  return factory(controller.signal).finally(() => clearTimeout(timer));
}

function sourceLabel() {
  return state.pricesSource === 'sobabear' ? t('sourceSobabear') : t('sourceKraken');
}

function errorText(error) {
  const code = error && error.code;
  if (code === 'rate_limited') return t('rateLimited');
  if (code === 'invalid' || code === 'not_found') return t('invalidRate');
  if (code === 'server' || code === 'http' || code === 'bad_response') return t('serverError');
  return online() ? t('networkError') : t('offlineError');
}

function updatedText(fetchedAt) {
  if (!fetchedAt) return '';
  const parts = ageParts(Date.now(), fetchedAt);
  let when;
  if (parts.unit === 'now') when = t('justNow');
  else if (parts.unit === 'minute') when = t('minutesAgo', { n: parts.value });
  else if (parts.unit === 'hour') when = t('hoursAgo', { n: parts.value });
  else when = t('daysAgo', { n: parts.value });
  return t('updatedWhen', { when });
}

function formatFiatDate(date) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return date || '';
  try {
    return new Intl.DateTimeFormat(locale || 'en', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      timeZone: 'UTC',
    }).format(new Date(`${date}T00:00:00Z`));
  } catch {
    return date;
  }
}

function assetTitle(code) {
  return assetName(code, locale, state.fiat.currencies);
}

function resolveQuote() {
  if (state.quote === 'USD') return;
  const rate = state.fiat.rates[state.quote];
  if (!(Number.isFinite(rate) && rate > 0)) {
    state.quote = 'USD';
    saveSettings();
  }
}

// MARK: - Shared UI pieces

function badgeFor(code, extraClass = '') {
  const coin = COIN_BY_SYMBOL[code];
  if (coin) {
    return h(
      'span',
      { class: `cb-badge ${extraClass}`.trim(), style: `background:${coin.color}`, 'aria-hidden': 'true' },
      coin.glyph,
    );
  }
  return h('span', { class: `cb-badge is-fiat ${extraClass}`.trim(), 'aria-hidden': 'true' }, code);
}

function refreshButton() {
  const spinning = state.pricesLoading;
  return h(
    'button',
    {
      type: 'button',
      class: `cb-refresh${spinning ? ' is-spinning' : ''}`,
      'aria-label': t('refresh'),
      disabled: spinning,
      onclick: manualRefresh,
    },
    h('span', { 'aria-hidden': 'true' }, '↻'),
  );
}

// MARK: - Board view

function boardStatus() {
  const hasData = visibleCoins(state.coins, state.prices).length > 0 || Object.keys(state.prices).length > 0;
  const offline = !online();
  let cls = '';
  let primary = '';
  let secondary = '';
  if (!hasData) {
    if (state.pricesError && !state.pricesLoading) {
      primary = t('pricesUnavailable');
      cls = 'is-offline';
    } else {
      primary = t('loadingPrices');
      cls = 'is-loading';
    }
  } else if (offline) {
    primary = t('offlineSaved');
    cls = 'is-offline';
  } else if (state.pricesLoading) {
    primary = t('refreshingPrices');
    cls = 'is-loading';
  } else if (state.pricesState === 'offline') {
    primary = t('savedFallback');
    cls = 'is-offline';
  } else {
    primary = t('liveMarket');
  }
  if (hasData) secondary = `${updatedText(state.pricesFetchedAt)} · ${sourceLabel()}`;
  return h(
    'div',
    { class: `cb-status ${cls}`.trim() },
    h(
      'div',
      { class: 'cb-status-text' },
      h('div', { class: 'cb-status-primary' }, h('span', { class: 'cb-dot', 'aria-hidden': 'true' }), h('span', null, primary)),
      secondary ? h('div', { class: 'cb-status-secondary' }, secondary) : null,
    ),
    refreshButton(),
  );
}

function quoteSelector() {
  const quote = state.quote;
  const codes = boardQuoteOptions(state.fiat.rates);
  if (!codes.includes(quote)) codes.unshift(quote);
  const select = h(
    'select',
    {
      class: 'mk-select cb-quote-select',
      'aria-label': t('quoteLabel'),
      onchange: (event) => {
        const next = event.target.value;
        if (!BOARD_QUOTES.includes(next)) return;
        state.quote = next;
        saveSettings();
        paintBoard();
      },
    },
    codes.map((code) => h('option', { value: code, selected: code === quote }, code)),
  );
  select.value = quote;
  return select;
}

function coinRow(row) {
  const quote = state.quote;
  const rate = quote === 'USD' ? 1 : state.fiat.rates[quote];
  const hasRate = Number.isFinite(rate) && rate > 0;
  const price = hasRate ? row.usd * rate : NaN;
  const priceText = hasRate ? formatFiat(price, quote, locale, 'price') : '—';
  const changeText = formatPercent(row.change24h);
  const lowText = hasRate ? formatFiat(row.low24h * rate, quote, locale, 'price') : '—';
  const highText = hasRate ? formatFiat(row.high24h * rate, quote, locale, 'price') : '—';
  const name = coinName(row.symbol, locale);
  const position = rangePosition(row.low24h, row.high24h, row.usd);
  return h(
    'button',
    {
      type: 'button',
      class: 'cb-row',
      'aria-label': t('rowAria', {
        sym: row.symbol,
        name,
        price: priceText,
        change: changeText,
        low: lowText,
        high: highText,
      }),
      onclick: () => openConvertFor(row.symbol),
    },
    badgeFor(row.symbol),
    h(
      'span',
      { class: 'cb-row-main' },
      h('span', { class: 'cb-row-title' }, h('span', { class: 'cb-sym' }, row.symbol), h('span', { class: 'cb-name' }, name)),
      h('span', { class: 'cb-range', 'aria-hidden': 'true', style: `--pos:${position.toFixed(4)}` }, h('span', { class: 'cb-range-dot' })),
    ),
    h(
      'span',
      { class: 'cb-row-value' },
      h('span', { class: 'cb-price' }, priceText),
      h('span', { class: `cb-change ${changeClass(row.change24h)}` }, changeText),
    ),
  );
}

function boardCard() {
  const rows = visibleCoins(state.coins, state.prices);
  const card = h(
    'section',
    { class: 'mk-card cb-board-card' },
    h(
      'div',
      { class: 'cb-card-head' },
      h('h2', null, t('boardTitle')),
      h(
        'div',
        { class: 'cb-head-actions' },
        quoteSelector(),
        h('button', { type: 'button', class: 'cb-text-button', onclick: openManageCoins }, t('edit')),
      ),
    ),
    h('p', { class: 'cb-hint' }, t('boardHint', { quote: state.quote })),
  );

  if (rows.length) {
    card.append(h('div', { class: 'cb-rows' }, rows.map((symbol) => coinRow(state.prices[symbol]))));
  } else if (state.pricesError && !state.pricesLoading) {
    card.append(
      h(
        'div',
        { class: 'cb-empty' },
        h('strong', null, t('pricesUnavailable')),
        h('span', null, t('pricesUnavailableBody')),
        h('button', { type: 'button', class: 'mk-button', onclick: manualRefresh }, t('tryAgain')),
      ),
    );
  } else if (state.pricesFetchedAt && !state.pricesLoading) {
    card.append(h('div', { class: 'cb-empty' }, h('span', null, t('noCoins'))));
  } else {
    card.append(h('div', { class: 'cb-empty cb-loading' }, h('span', null, t('loadingPrices'))));
  }
  return card;
}

function paintBoardSlot(slot) {
  render(slot, boardStatus(), boardCard(), h('p', { class: 'mk-note cb-note' }, t('dataNote')));
}

function paintBoard() {
  const slot = root.querySelector('.cb-board-slot');
  if (slot) paintBoardSlot(slot);
}

function openConvertFor(symbol) {
  const to = state.quote && state.quote !== symbol ? state.quote : 'USD';
  state.converter = { ...state.converter, from: symbol, to, amount: '1' };
  persist('converter', { ...state.converter });
  state.tab = 'convert';
  saveSettings();
  draw();
}

async function openManageCoins() {
  const body = h(
    'div',
    { class: 'cb-manage' },
    h('p', { class: 'cb-sheet-note' }, t('manageHint', { n: MAX_COINS })),
    h(
      'div',
      { class: 'mk-list cb-manage-list' },
      COINS.map((coin) => {
        const input = h('input', {
          type: 'checkbox',
          checked: state.coins.includes(coin.symbol),
          onchange: (event) => {
            const checked = event.target.checked;
            const selected = state.coins.includes(coin.symbol);
            if (checked && !selected) {
              if (state.coins.length >= MAX_COINS) {
                event.target.checked = false;
                toast(t('maxCoins', { n: MAX_COINS }));
                return;
              }
              state.coins = toggleCoin(state.coins, coin.symbol);
            } else if (!checked && selected) {
              if (state.coins.length <= 1) {
                event.target.checked = true;
                toast(t('keepOneCoin'));
                return;
              }
              state.coins = toggleCoin(state.coins, coin.symbol);
            } else {
              return;
            }
            persist('coins', [...state.coins]);
            paintBoard();
          },
        });
        return h(
          'label',
          { class: 'mk-row cb-manage-row' },
          badgeFor(coin.symbol),
          h(
            'span',
            { class: 'mk-row-main' },
            h('span', { class: 'mk-row-title' }, coin.symbol),
            h('span', { class: 'mk-row-detail' }, coinName(coin.symbol, locale)),
          ),
          input,
        );
      }),
    ),
  );
  await openSheet({ title: t('manageTitle'), cancel: t('cancel'), confirm: t('done'), body });
  paintBoard();
}

// MARK: - Converter view

function convertSnapshot() {
  const { from, to, amount } = state.converter;
  const parsed = parseAmount(amount, locale);
  const rawRate = from === to ? 1 : rateBetween(from, to, state.prices, state.fiat.rates);
  const rate = Number.isFinite(rawRate) && rawRate > 0 ? rawRate : NaN;
  return { from, to, amount, parsed, rate };
}

function resultNodes() {
  const { from, to, amount, parsed, rate } = convertSnapshot();
  const nodes = [h('div', { class: 'cb-result-label' }, t('resultLabel'))];
  if (!Number.isFinite(rate)) {
    nodes.push(h('div', { class: 'cb-result-value is-missing' }, '—'));
    nodes.push(
      h(
        'div',
        { class: 'cb-result-note' },
        state.pricesLoading || state.fiatLoading ? t('waitingPrices') : t('missingRate'),
      ),
    );
    return nodes;
  }
  if (amount.trim() === '') {
    nodes.push(h('div', { class: 'cb-result-value is-muted' }, '—'));
  } else if (parsed === null || parsed < 0) {
    nodes.push(h('div', { class: 'cb-result-value is-error' }, t('invalidAmount')));
  } else {
    nodes.push(h('div', { class: 'cb-result-value' }, formatAssetAmount(parsed * rate, to, locale, 'money')));
  }
  nodes.push(h('div', { class: 'cb-rate-line' }, `1 ${from} = ${formatAssetAmount(rate, to, locale, 'price')}`));
  nodes.push(h('div', { class: 'cb-inverse-line' }, `1 ${to} = ${formatAssetAmount(1 / rate, from, locale, 'money')}`));
  const meta = [h('span', { class: 'cb-age' }, updatedText(state.pricesFetchedAt))];
  if (state.fiat.date) meta.push(h('span', null, ` · ${t('fiatDate', { date: formatFiatDate(state.fiat.date) })}`));
  nodes.push(h('div', { class: 'cb-result-meta' }, meta));
  return nodes;
}

function updateConverterResult() {
  const el = document.getElementById('cb-result');
  if (el) render(el, resultNodes());
}

function assetButton(side, code) {
  const role = side === 'from' ? t('fromLabel') : t('toLabel');
  return h(
    'button',
    {
      type: 'button',
      class: `cb-asset-button is-${side}`,
      'aria-label': `${role}: ${code} ${assetTitle(code)}`,
      onclick: () => openAssetPicker(side),
    },
    badgeFor(code),
    h(
      'span',
      { class: 'cb-asset-text' },
      h('span', { class: 'cb-asset-role' }, role),
      h('span', { class: 'cb-asset-name' }, h('strong', null, code), ` ${assetTitle(code)}`),
    ),
    h('span', { class: 'cb-chevron', 'aria-hidden': 'true' }, '▾'),
  );
}

function paintConverterSlot(slot) {
  const { from, to, amount } = state.converter;
  const input = h('input', {
    type: 'text',
    class: 'cb-amount-input',
    inputmode: 'decimal',
    autocomplete: 'off',
    autocorrect: 'off',
    autocapitalize: 'off',
    spellcheck: 'false',
    placeholder: '0',
    'aria-label': t('amountLabel'),
    value: amount,
    oninput: (event) => {
      state.converter = { ...state.converter, amount: event.target.value };
      queueConverterSave();
      updateConverterResult();
    },
  });
  render(
    slot,
    h(
      'section',
      { class: 'mk-card cb-convert-card' },
      h('label', { class: 'cb-amount-field' }, h('span', { class: 'cb-label' }, t('amountLabel')), input),
      assetButton('from', from),
      h(
        'div',
        { class: 'cb-swap-row' },
        h('span', { class: 'cb-swap-line', 'aria-hidden': 'true' }),
        h(
          'button',
          { type: 'button', class: 'cb-swap', 'aria-label': t('swap'), onclick: swapConverter },
          h('span', { 'aria-hidden': 'true' }, '⇅'),
        ),
        h('span', { class: 'cb-swap-line', 'aria-hidden': 'true' }),
      ),
      assetButton('to', to),
      h('div', { class: 'cb-result', id: 'cb-result' }, resultNodes()),
    ),
    h('p', { class: 'mk-note cb-note' }, t('convertNote')),
  );
}

function paintConverter() {
  const slot = root.querySelector('.cb-convert-slot');
  if (slot) paintConverterSlot(slot);
}

function swapConverter() {
  const current = state.converter;
  state.converter = { ...current, from: current.to, to: current.from };
  persist('converter', { ...state.converter });
  paintConverter();
}

function chooseConverterAsset(side, code) {
  const current = { ...state.converter };
  if (side === 'from') {
    if (code === current.to) current.to = current.from;
    current.from = code;
  } else {
    if (code === current.from) current.from = current.to;
    current.to = code;
  }
  if (current.from === current.to) current.to = current.from === 'USD' ? 'EUR' : 'USD';
  state.converter = current;
  persist('converter', { ...current });
  paintConverter();
}

function openAssetPicker(side) {
  const current = side === 'from' ? state.converter.from : state.converter.to;
  const title = t(side === 'from' ? 'pickFrom' : 'pickTo');
  const dialog = h('dialog', { class: 'mk-sheet cb-picker', 'aria-label': title });
  const close = () => {
    if (dialog.open) dialog.close();
    dialog.remove();
  };
  const search = h('input', {
    type: 'search',
    class: 'mk-input cb-picker-search',
    placeholder: t('searchAssets'),
    'aria-label': t('searchAssets'),
    autocomplete: 'off',
    autocorrect: 'off',
    autocapitalize: 'off',
    spellcheck: 'false',
    oninput: () => filterRows(),
  });
  const groups = [
    { title: t('cryptoSection'), items: COINS.map((coin) => ({ code: coin.symbol, name: coinName(coin.symbol, locale) })) },
    {
      title: t('fiatSection'),
      items: fiatOptions(state.fiat.currencies, state.fiat.rates).map((item) => ({
        code: item.code,
        name: assetName(item.code, locale, state.fiat.currencies),
      })),
    },
  ];
  const rows = [];
  const sections = [];
  for (const group of groups) {
    if (!group.items.length) continue;
    const list = h('div', { class: 'mk-list cb-pick-list' });
    for (const item of group.items) {
      const row = h(
        'button',
        {
          type: 'button',
          class: 'mk-row cb-pick-row',
          'data-search': `${item.code} ${item.name}`.toLowerCase(),
          onclick: () => {
            close();
            chooseConverterAsset(side, item.code);
          },
        },
        badgeFor(item.code),
        h(
          'span',
          { class: 'mk-row-main' },
          h('span', { class: 'mk-row-title' }, item.code),
          h('span', { class: 'mk-row-detail' }, item.name),
        ),
        item.code === current ? h('span', { class: 'cb-pick-check', 'aria-label': t('selectedAsset') }, '✓') : null,
      );
      rows.push(row);
      list.append(row);
    }
    const heading = h('h3', { class: 'cb-pick-heading' }, group.title);
    sections.push({ heading, list });
  }
  const empty = h('p', { class: 'cb-pick-empty', hidden: true });

  function filterRows() {
    const query = search.value.trim().toLowerCase();
    let visible = 0;
    for (const row of rows) {
      const match = !query || row.dataset.search.includes(query);
      row.hidden = !match;
      if (match) visible += 1;
    }
    for (const section of sections) {
      const any = Array.from(section.list.children).some((child) => !child.hidden);
      section.heading.hidden = !any;
      section.list.hidden = !any;
    }
    if (visible === 0) {
      empty.hidden = false;
      empty.textContent = t('noMatches', { query: search.value.trim() });
    } else {
      empty.hidden = true;
    }
  }

  const headerRow = h(
    'div',
    { class: 'mk-sheet-header' },
    h('button', { type: 'button', onclick: close }, t('cancel')),
    h('h2', null, title),
    h('span', { class: 'cb-sheet-spacer' }),
  );
  const body = h(
    'div',
    { class: 'mk-sheet-body cb-picker-body' },
    search,
    sections.map((section) => [section.heading, section.list]),
    empty,
  );
  dialog.append(headerRow, body);
  dialog.addEventListener('cancel', (event) => {
    event.preventDefault();
    close();
  });
  dialog.addEventListener('click', (event) => {
    if (event.target === dialog) close();
  });
  document.body.append(dialog);
  dialog.showModal();
  setTimeout(() => search.focus(), 50);
}

// MARK: - Data loading

function refreshChrome() {
  if (state.tab === 'board') paintBoard();
  else updateConverterResult();
}

async function loadPrices({ force = false } = {}) {
  if (state.pricesLoading) return;
  if (!force && state.pricesFetchedAt && isFresh(state.pricesFetchedAt, PRICES_TTL)) return;
  const hasData = Object.keys(state.prices).length > 0;
  state.pricesLoading = true;
  state.pricesState = hasData ? 'refreshing' : 'loading';
  state.pricesError = '';
  refreshChrome();
  try {
    const result = await withTimeout((signal) =>
      provider.prices(
        COINS.map((coin) => coin.symbol),
        { signal },
      ),
    );
    state.prices = result.prices;
    state.pricesFetchedAt = Date.now();
    state.pricesSource = result.source;
    state.pricesState = 'idle';
    state.pricesError = '';
    await persist('prices', { prices: state.prices, fetchedAt: state.pricesFetchedAt, source: state.pricesSource });
  } catch (error) {
    state.pricesState = hasData ? 'offline' : 'error';
    state.pricesError = errorText(error);
  } finally {
    state.pricesLoading = false;
    refreshChrome();
  }
}

async function loadFiat({ force = false } = {}) {
  if (state.fiatLoading) return;
  if (!force && state.fiat.fetchedAt && isFresh(state.fiat.fetchedAt, FIAT_TTL)) {
    resolveQuote();
    return;
  }
  const hasData = Boolean(state.fiat.fetchedAt);
  state.fiatLoading = true;
  state.fiatState = hasData ? 'refreshing' : 'loading';
  state.fiatError = '';
  try {
    const result = await withTimeout((signal) => provider.fiat({ signal }));
    state.fiat = {
      currencies: result.currencies,
      rates: result.rates,
      date: result.date,
      fetchedAt: Date.now(),
      source: result.source,
    };
    state.fiatState = 'idle';
    state.fiatError = '';
    resolveQuote();
    await persist('fiat', state.fiat);
  } catch (error) {
    state.fiatState = hasData ? 'offline' : 'error';
    state.fiatError = errorText(error);
    resolveQuote();
  } finally {
    state.fiatLoading = false;
    refreshChrome();
  }
}

function manualRefresh() {
  if (state.pricesLoading) return;
  loadPrices({ force: true });
  if (!state.fiat.fetchedAt || !isFresh(state.fiat.fetchedAt, FIAT_TTL)) loadFiat({ force: true });
}

// MARK: - Boot

function switchTab(id) {
  if (id !== 'board' && id !== 'convert') return;
  if (state.tab === id) return;
  state.tab = id;
  saveSettings();
  draw();
}

function draw() {
  const slot = h('div', { class: state.tab === 'board' ? 'cb-board-slot' : 'cb-convert-slot' });
  render(
    root,
    header(t('title'), t('subtitle')),
    segments(
      [
        { id: 'board', label: t('tabBoard') },
        { id: 'convert', label: t('tabConvert') },
      ],
      state.tab,
      switchTab,
      t('tabsLabel'),
    ),
    slot,
  );
  if (state.tab === 'board') paintBoardSlot(slot);
  else paintConverterSlot(slot);
  if (!readyCalled) {
    readyCalled = true;
    host.ready();
  }
}

async function hydrate() {
  try {
    store = await openStore({ schema: 1, keys: STORE_KEYS });
  } catch {
    store = null;
  }
  if (!store) return;
  let saved;
  try {
    saved = await Promise.all(STORE_KEYS.map((key) => store.get(key)));
  } catch {
    return;
  }
  const [savedSettings, savedCoins, savedConverter, savedPrices, savedFiat] = saved;
  if (savedSettings && typeof savedSettings === 'object') {
    if (savedSettings.tab === 'convert' || savedSettings.tab === 'board') state.tab = savedSettings.tab;
    if (typeof savedSettings.quote === 'string' && BOARD_QUOTES.includes(savedSettings.quote)) {
      state.quote = savedSettings.quote;
    }
  }
  if (Array.isArray(savedCoins)) state.coins = sanitizeCoinList(savedCoins);
  if (savedConverter) state.converter = sanitizeConverter(savedConverter);
  const priceCache = sanitizeCachedPrices(savedPrices);
  if (priceCache) {
    state.prices = priceCache.prices;
    state.pricesFetchedAt = priceCache.fetchedAt;
    state.pricesSource = priceCache.source;
    state.pricesState = 'cached';
  }
  const fiatCache = sanitizeCachedFiat(savedFiat);
  if (fiatCache) {
    state.fiat = fiatCache;
    state.fiatState = 'cached';
    resolveQuote();
  }
}

await hydrate();
draw();
loadPrices();
loadFiat();

setInterval(() => {
  document.querySelectorAll('.cb-age').forEach((node) => {
    node.textContent = updatedText(state.pricesFetchedAt);
  });
}, 1000);

setInterval(() => {
  if (document.visibilityState !== 'hidden') loadPrices();
}, AUTO_REFRESH_MS);

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') return;
  loadPrices();
  if (!state.fiat.fetchedAt || !isFresh(state.fiat.fetchedAt, FIAT_TTL)) loadFiat();
});

window.addEventListener('online', () => {
  refreshChrome();
  loadPrices();
});

window.addEventListener('offline', () => {
  refreshChrome();
});
