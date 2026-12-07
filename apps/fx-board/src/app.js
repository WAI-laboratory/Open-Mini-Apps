import { copyText, createI18n, h, header, host, openSheet, prefs, render, segments, toast } from './kit/kit.js';
import { openStore } from './kit/store.js';
import { STRINGS } from './strings.js';
import {
  MAX_CURRENCIES,
  RANGES,
  applyFee,
  chartGeometry,
  convert,
  currencyDigits,
  currencyName,
  defaultCodes,
  flagFor,
  formatDate,
  formatInput,
  formatMoney,
  formatMonthYear,
  formatPercent,
  formatRate,
  formatShortDate,
  isFresh,
  moveCode,
  parseAmount,
  rangeById,
  rangeStart,
  relativeTimeParts,
  replaceCode,
  searchCurrencies,
  todayISO,
  toggleFavorite as toggleFavoriteCode,
} from './fx.js';
import { ProviderError, createProvider } from './provider.js';

const t = createI18n(STRINGS);
const locale = host.locale || t.locale;
document.documentElement.lang = t.locale;
document.title = t('title');

const SVG_NS = 'http://www.w3.org/2000/svg';
const CURRENCIES_TTL = 24 * 60 * 60 * 1000;
const RATES_TTL = 60 * 60 * 1000;
const SERIES_TTL = 6 * 60 * 60 * 1000;
const REQUEST_TIMEOUT = 12000;
const HISTORY_CACHE_LIMIT = 80;
const SERIES_CACHE_LIMIT = 40;

const provider = createProvider({ platformOrigin: host.platformOrigin, inSnapnote: host.inSnapnote });
const root = document.getElementById('app');

const state = {
  currencies: [],
  currenciesFetchedAt: 0,
  currenciesState: 'idle',
  currenciesError: '',
  selected: [],
  favorites: [],
  savedSelection: null,
  fees: { markup: 0, fixed: 0 },
  settings: { range: '1M', chartBase: 'USD', chartQuote: 'EUR' },
  rates: null,
  ratesState: 'idle',
  ratesError: '',
  ratesLoading: false,
  ratesRequestCodes: [],
  seriesCache: {},
  chart: { key: '', status: 'idle', points: [], source: '', error: '' },
  historyCache: {},
  history: { date: '', amount: '1', status: 'idle', result: null, error: '' },
  anchor: 'USD',
  anchorRaw: '100',
  anchorValue: 100,
  firstRunSelection: true,
};

let store;
let ratesRequestId = 0;
let historyRequestId = 0;
let ratesAbort;
let seriesAbort;
let historyAbort;
let lastSaveTimer;

// MARK: - Small helpers

function online() {
  return typeof navigator === 'undefined' || navigator.onLine !== false;
}

function persist(key, value) {
  if (!store) return Promise.resolve();
  return Promise.resolve(store.set(key, value)).catch(() => undefined);
}

function withTimeout(factory, controller = new AbortController()) {
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT);
  return factory(controller.signal).finally(() => clearTimeout(timer));
}

function sourceLabel(source) {
  return source === 'sobabear' ? t('sourceSobabear') : t('sourceFrankfurter');
}

function errorText(error) {
  const code = error && error.code;
  if (code === 'rate_limited') return t('rateLimited');
  if (code === 'invalid' || code === 'not_found') return t('invalidRate');
  if (code === 'server' || code === 'http' || code === 'bad_response') return t('serverError');
  if (code === 'network' || code === 'aborted') return online() ? t('networkError') : t('offlineError');
  return online() ? t('networkError') : t('offlineError');
}

function relativeWhen(fetchedAt) {
  const parts = relativeTimeParts(Date.now(), fetchedAt);
  if (parts.unit === 'second') return t('justNow');
  if (parts.unit === 'minute') return t('minutesAgo', { n: parts.value });
  if (parts.unit === 'hour') return t('hoursAgo', { n: parts.value });
  return t('daysAgo', { n: parts.value });
}

function currencyInfo(code) {
  const found = state.currencies.find((currency) => currency.code === code);
  return {
    code,
    name: currencyName(code, found ? found.name : code, locale),
    symbol: (found && found.symbol) || code,
    flag: flagFor(code),
  };
}

/** A compact display amount: currency precision, four decimals only below 1. */
function displayAmount(value, code) {
  const number = Number(value);
  if (!Number.isFinite(number)) return '—';
  const digits = currencyDigits(code, locale);
  const maximumFractionDigits = number !== 0 && Math.abs(number) < 1 ? Math.max(digits, 4) : digits;
  try {
    return new Intl.NumberFormat(locale, {
      minimumFractionDigits: Math.min(digits, maximumFractionDigits),
      maximumFractionDigits,
    }).format(number);
  } catch {
    return formatInput(number, locale);
  }
}

function saveLastSoon() {
  clearTimeout(lastSaveTimer);
  lastSaveTimer = setTimeout(() => {
    prefs.set('fx.last', { anchor: state.anchor, amount: state.anchorRaw });
  }, 250);
}

function seriesKey() {
  return `${state.settings.chartBase}:${state.settings.chartQuote}:${state.settings.range}`;
}

function historyKey(base, quote, date) {
  return `${base}:${quote}:${date}`;
}

function cancelHistory() {
  if (historyAbort) {
    historyAbort.abort();
    historyAbort = null;
  }
  historyRequestId += 1;
}

function pruneObject(object, limit, timeKey) {
  const entries = Object.entries(object || {}).sort((a, b) => {
    const left = a[1] && a[1][timeKey] ? a[1][timeKey] : 0;
    const right = b[1] && b[1][timeKey] ? b[1][timeKey] : 0;
    return left - right;
  });
  return Object.fromEntries(entries.slice(-limit));
}

function svg(tag, attrs = {}) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [name, value] of Object.entries(attrs || {})) {
    if (value === false || value === null || value === undefined) continue;
    node.setAttribute(name, value === true ? '' : String(value));
  }
  return node;
}

function field(label, input) {
  return h('label', { class: 'mk-field' }, h('span', null, label), input);
}

// MARK: - Loading and selection

function loadingScreen() {
  render(root, header(t('title'), t('subtitle')), h('div', { class: 'mk-card fx-state-card' }, h('p', null, t('loading'))));
}

async function ensureCurrencies({ force = false } = {}) {
  if (state.currencies.length && !force && isFresh(state.currenciesFetchedAt, CURRENCIES_TTL)) return true;
  state.currenciesState = 'loading';
  state.currenciesError = '';
  try {
    const result = await withTimeout((signal) => provider.currencies({ signal }));
    state.currencies = result.list;
    state.currenciesFetchedAt = Date.now();
    state.currenciesState = 'idle';
    await persist('currencies', { list: result.list, fetchedAt: state.currenciesFetchedAt });
    return true;
  } catch (error) {
    state.currenciesState = state.currencies.length ? 'offline' : 'error';
    state.currenciesError = errorText(error);
    return false;
  }
}

function pickChartPair(available) {
  const codes = [...available];
  const base = state.selected[0] || (available.has('USD') ? 'USD' : codes[0]) || 'USD';
  const quote = state.selected.find((code) => code !== base) || (available.has('EUR') && base !== 'EUR' ? 'EUR' : codes.find((code) => code !== base)) || (base === 'USD' ? 'EUR' : 'USD');
  return { base, quote: quote === base ? (base === 'USD' ? 'EUR' : 'USD') : quote };
}

async function applySelection() {
  const available = new Set(state.currencies.map((currency) => currency.code));
  const hasList = available.size > 0;
  if (!Array.isArray(state.savedSelection)) {
    state.selected = defaultCodes({ currency: host.currency, region: host.region, available: hasList ? [...available] : [] });
  } else {
    const filtered = state.savedSelection.filter((code) => !hasList || available.has(code));
    state.selected = filtered.length ? filtered : hasList && state.savedSelection.length ? defaultCodes({ currency: host.currency, region: host.region, available: [...available] }) : filtered;
  }
  state.selected = [...new Set(state.selected)].slice(0, MAX_CURRENCIES);

  const pair = pickChartPair(available);
  const validPair =
    state.settings.chartBase &&
    state.settings.chartQuote &&
    state.settings.chartBase !== state.settings.chartQuote &&
    (!hasList || (available.has(state.settings.chartBase) && available.has(state.settings.chartQuote)));
  if (!validPair) {
    state.settings.chartBase = pair.base;
    state.settings.chartQuote = pair.quote;
  }
  if (!RANGES.some((range) => range.id === state.settings.range)) state.settings.range = '1M';

  if (!state.selected.includes(state.anchor)) state.anchor = state.selected[0] || 'USD';
  const parsed = parseAmount(state.anchorRaw, locale);
  if (parsed === null) {
    state.anchorRaw = '100';
    state.anchorValue = 100;
  } else {
    state.anchorValue = parsed;
  }
  if (!state.history.date) state.history.date = rangeStart('1Y');

  if (state.firstRunSelection || state.selected.length !== (state.savedSelection || []).length) {
    await persist('selected', state.selected);
  }
  await persist('settings', state.settings);
  state.firstRunSelection = false;
  state.savedSelection = [...state.selected];
}

async function hydrate() {
  const [
    savedSelected,
    savedFavorites,
    savedCurrencies,
    savedRates,
    savedSeries,
    savedHistory,
    savedFees,
    savedSettings,
  ] = await Promise.all([
    store.get('selected'),
    store.get('favorites'),
    store.get('currencies'),
    store.get('rates'),
    store.get('series'),
    store.get('history'),
    store.get('fees'),
    store.get('settings'),
  ]);

  state.savedSelection = Array.isArray(savedSelected) ? savedSelected : null;
  state.firstRunSelection = !Array.isArray(savedSelected);
  state.selected = Array.isArray(savedSelected) ? [...savedSelected] : [];

  if (Array.isArray(savedFavorites)) state.favorites = savedFavorites.filter((code) => typeof code === 'string' && /^[A-Z]{3}$/.test(code));

  if (savedCurrencies && Array.isArray(savedCurrencies.list) && savedCurrencies.list.length) {
    state.currencies = savedCurrencies.list;
    state.currenciesFetchedAt = Number(savedCurrencies.fetchedAt) || 0;
    state.currenciesState = 'cached';
  }

  if (savedRates && savedRates.base === 'USD' && savedRates.rates && typeof savedRates.rates === 'object') {
    state.rates = {
      base: 'USD',
      date: typeof savedRates.date === 'string' ? savedRates.date : '',
      rates: savedRates.rates,
      source: savedRates.source === 'sobabear' ? 'sobabear' : 'frankfurter',
      fetchedAt: Number(savedRates.fetchedAt) || 0,
    };
  }

  if (savedSeries && typeof savedSeries === 'object') state.seriesCache = savedSeries;
  if (savedHistory && typeof savedHistory === 'object') state.historyCache = savedHistory;

  if (savedFees && Number.isFinite(Number(savedFees.markup)) && Number.isFinite(Number(savedFees.fixed))) {
    state.fees = { markup: Math.max(0, Number(savedFees.markup)), fixed: Math.max(0, Number(savedFees.fixed)) };
  }

  if (savedSettings && typeof savedSettings === 'object') {
    state.settings = {
      range: RANGES.some((range) => range.id === savedSettings.range) ? savedSettings.range : '1M',
      chartBase: /^[A-Z]{3}$/.test(savedSettings.chartBase) ? savedSettings.chartBase : 'USD',
      chartQuote: /^[A-Z]{3}$/.test(savedSettings.chartQuote) ? savedSettings.chartQuote : 'EUR',
    };
  }

  const last = prefs.get('fx.last', null);
  if (last && typeof last.amount === 'string' && parseAmount(last.amount, locale) !== null) {
    state.anchorRaw = last.amount;
    state.anchorValue = parseAmount(last.amount, locale);
    if (typeof last.anchor === 'string' && /^[A-Z]{3}$/.test(last.anchor)) state.anchor = last.anchor;
  }
}

// MARK: - Rates

function neededCodes() {
  return [...new Set([...state.selected, state.settings.chartBase, state.settings.chartQuote].filter(Boolean))];
}

async function ensureRates({ force = false } = {}) {
  const needed = neededCodes();
  if (!needed.length) return false;
  const table = state.rates;
  const complete = table && needed.every((code) => Number.isFinite(table.rates[code]));
  if (!force && complete && isFresh(table.fetchedAt, RATES_TTL)) return true;
  if (state.ratesLoading && needed.every((code) => state.ratesRequestCodes.includes(code))) return false;

  if (ratesAbort) ratesAbort.abort();
  const controller = new AbortController();
  ratesAbort = controller;
  state.ratesLoading = true;
  state.ratesRequestCodes = needed;
  state.ratesState = table ? 'refreshing' : 'loading';
  state.ratesError = '';
  draw();
  const id = ++ratesRequestId;
  try {
    const result = await withTimeout((signal) => provider.latest('USD', needed, { signal }), controller);
    if (id !== ratesRequestId) return false;
    state.rates = {
      base: 'USD',
      date: result.date,
      rates: result.rates,
      source: result.source,
      fetchedAt: Date.now(),
    };
    state.ratesState = 'idle';
    state.ratesError = '';
    await persist('rates', state.rates);
    return true;
  } catch (error) {
    if (id !== ratesRequestId) return false;
    state.ratesState = table ? 'offline' : 'error';
    state.ratesError = errorText(error);
    return false;
  } finally {
    if (ratesAbort === controller) ratesAbort = null;
    if (id === ratesRequestId) {
      state.ratesLoading = false;
      state.ratesRequestCodes = [];
      draw();
    }
  }
}

// MARK: - Chart

function currentChart() {
  const key = seriesKey();
  if (state.chart.key === key) return state.chart;
  const cached = state.seriesCache[key];
  if (cached && Array.isArray(cached.points)) {
    return { key, status: 'cached', points: cached.points, source: cached.source || '', error: '' };
  }
  return { key, status: 'idle', points: [], source: '', error: '' };
}

async function loadSeries({ force = false } = {}) {
  const base = state.settings.chartBase;
  const quote = state.settings.chartQuote;
  const range = rangeById(state.settings.range);
  const key = seriesKey();
  if (!base || !quote || base === quote) return;
  const cached = state.seriesCache[key];
  if (!force && cached && Array.isArray(cached.points) && isFresh(cached.fetchedAt, SERIES_TTL)) {
    if (seriesAbort) {
      seriesAbort.abort();
      seriesAbort = null;
    }
    state.chart = { key, status: 'cached', points: cached.points, source: cached.source || '', error: '' };
    draw();
    return;
  }
  if (state.chart.key === key && state.chart.status === 'loading') return;

  if (seriesAbort) seriesAbort.abort();
  const controller = new AbortController();
  seriesAbort = controller;
  state.chart = {
    key,
    status: 'loading',
    points: cached && Array.isArray(cached.points) ? cached.points : [],
    source: cached ? cached.source || '' : '',
    error: '',
  };
  draw();
  const from = rangeStart(range.id);
  const to = todayISO();
  try {
    const result = await withTimeout((signal) => provider.series(base, quote, from, to, range.group, { signal }), controller);
    if (controller !== seriesAbort || state.chart.key !== key) return;
    state.chart = { key, status: 'idle', points: result.points, source: result.source, error: '' };
    state.seriesCache[key] = { points: result.points, source: result.source, fetchedAt: Date.now() };
    state.seriesCache = pruneObject(state.seriesCache, SERIES_CACHE_LIMIT, 'fetchedAt');
    await persist('series', state.seriesCache);
    draw();
  } catch (error) {
    if (controller !== seriesAbort || state.chart.key !== key) return;
    state.chart = {
      key,
      status: 'error',
      points: cached && Array.isArray(cached.points) ? cached.points : [],
      source: cached ? cached.source || '' : '',
      error: errorText(error),
    };
    draw();
  } finally {
    if (seriesAbort === controller) seriesAbort = null;
  }
}

function changeLabel(percent) {
  if (percent === null || percent === undefined || Math.abs(percent) < 0.0005) return t('changeFlat');
  if (percent > 0) return t('changeUp', { value: formatPercent(Math.abs(percent), locale) });
  return t('changeDown', { value: formatPercent(Math.abs(percent), locale) });
}

function chartSvg(points, base, quote) {
  const geo = chartGeometry(points);
  const node = svg('svg', {
    viewBox: `0 0 ${geo.width} ${geo.height}`,
    class: 'fx-chart-svg',
    role: 'img',
    'aria-label': t('chartAria', {
      base,
      quote,
      range: t(`range${state.settings.range}`),
      change: changeLabel(geo.change === null ? null : geo.change * 100),
    }),
  });
  for (const fraction of [0, 0.5, 1]) {
    const y = 18 + fraction * (geo.height - 36);
    const line = svg('line', { x1: 18, y1: y, x2: geo.width - 18, y2: y });
    line.style.stroke = 'var(--line)';
    line.style.strokeWidth = '1';
    if (fraction === 0.5) line.style.strokeDasharray = '3 4';
    node.append(line);
  }
  if (geo.areaPath) {
    const area = svg('path', { d: geo.areaPath });
    area.style.fill = 'var(--accent)';
    area.style.fillOpacity = '0.08';
    node.append(area);
  }
  if (geo.points.length > 1) {
    const path = svg('path', { d: geo.path });
    path.style.fill = 'none';
    path.style.stroke = 'var(--accent)';
    path.style.strokeWidth = '2.5';
    path.style.strokeLinecap = 'round';
    path.style.strokeLinejoin = 'round';
    node.append(path);
  }
  const last = geo.last;
  if (last) {
    const dot = svg('circle', { cx: last.x, cy: last.y, r: '3.5' });
    dot.style.fill = 'var(--accent)';
    node.append(dot);
  }
  return { node, geo };
}

function chartWrap(points, base, quote) {
  const { node, geo } = chartSvg(points, base, quote);
  const tooltip = h('div', { class: 'fx-chart-tooltip', hidden: true });
  const wrap = h('div', { class: 'fx-chart-wrap' }, node, tooltip);
  node.addEventListener('pointermove', (event) => {
    const rect = node.getBoundingClientRect();
    if (!rect.width || !geo.points.length) return;
    const x = ((event.clientX - rect.left) / rect.width) * geo.width;
    let nearest = geo.points[0];
    for (const point of geo.points) {
      if (Math.abs(point.x - x) < Math.abs(nearest.x - x)) nearest = point;
    }
    tooltip.textContent = t('rateLine', { base, rate: formatRate(nearest.rate, locale), quote });
    tooltip.style.left = `${Math.min(90, Math.max(10, (nearest.x / geo.width) * 100))}%`;
    tooltip.hidden = false;
  });
  node.addEventListener('pointerleave', () => {
    tooltip.hidden = true;
  });
  return wrap;
}

function chartMeta(geo, base, quote) {
  const percent = geo.change === null ? null : geo.change * 100;
  const cls = percent === null || Math.abs(percent) < 0.0005 ? 'flat' : percent > 0 ? 'up' : 'down';
  return h(
    'div',
    { class: 'fx-chart-meta' },
    h(
      'div',
      { class: 'fx-chart-rate' },
      h('strong', null, t('rateLine', { base, rate: formatRate(geo.last.rate, locale), quote })),
      h('span', { class: 'fx-chart-date' }, formatDate(geo.last.date, locale)),
    ),
    h('span', { class: `fx-change ${cls}` }, changeLabel(percent)),
  );
}

// MARK: - History

async function convertHistory() {
  const base = state.settings.chartBase;
  const quote = state.settings.chartQuote;
  const date = state.history.date;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    toast(t('dateInvalid'));
    return;
  }
  if (date > todayISO()) {
    toast(t('historyFuture'));
    return;
  }
  const amount = parseAmount(state.history.amount, locale);
  if (amount === null) {
    toast(t('amountInvalid'));
    return;
  }
  const key = historyKey(base, quote, date);
  const cached = state.historyCache[key];
  if (cached) {
    cancelHistory();
    state.history = { ...state.history, status: 'idle', result: cached, error: '' };
    draw();
    return;
  }
  if (historyAbort) historyAbort.abort();
  const controller = new AbortController();
  historyAbort = controller;
  const id = ++historyRequestId;
  state.history = { ...state.history, status: 'loading', result: null, error: '' };
  draw();
  try {
    const result = await withTimeout((signal) => provider.historical(base, quote, date, { signal }), controller);
    if (id !== historyRequestId || controller !== historyAbort) return;
    const rate = convert(1, base, quote, result);
    if (!Number.isFinite(rate)) throw new ProviderError('bad_response', 'No rate');
    const saved = {
      base,
      quote,
      requestedDate: date,
      date: result.date || date,
      observationDate: result.observationDate || result.date || date,
      rate,
      source: result.source,
      savedAt: Date.now(),
    };
    state.historyCache[key] = saved;
    state.historyCache = pruneObject(state.historyCache, HISTORY_CACHE_LIMIT, 'savedAt');
    await persist('history', state.historyCache);
    state.history = { ...state.history, status: 'idle', result: saved, error: '' };
    draw();
  } catch (error) {
    if (id !== historyRequestId || controller !== historyAbort) return;
    state.history = { ...state.history, status: 'error', result: null, error: errorText(error) };
    draw();
  } finally {
    if (historyAbort === controller) historyAbort = null;
  }
}

// MARK: - Board

function rowValue(code) {
  if (code === state.anchor) return state.anchorRaw;
  if (state.anchorValue === null || !state.rates) return '—';
  const value = convert(applyFee(state.anchorValue, state.fees), state.anchor, code, state.rates);
  return Number.isFinite(value) ? displayAmount(value, code) : '—';
}

function summaryLine(code) {
  const other = state.selected.find((item) => item !== code);
  if (!other || !state.rates) return '';
  const feesActive = state.fees.markup > 0 || state.fees.fixed > 0;
  const line = t('rateLine', { base: code, rate: formatRate(convert(1, code, other, state.rates), locale), quote: other });
  return feesActive ? `${t('midMarket')}: ${line}` : line;
}

function updateSummary(code, parsed) {
  const summary = root.querySelector('#fx-summary');
  if (summary) {
    summary.textContent = parsed === null ? '' : summaryLine(code);
  }
  const fee = root.querySelector('#fx-fee-text');
  if (fee) {
    const active = state.fees.markup > 0 || state.fees.fixed > 0;
    fee.textContent = active
      ? t('feeWith', { markup: formatInput(state.fees.markup, locale), fee: formatMoney(state.fees.fixed, code, locale) })
      : t('noFees');
  }
  for (const row of root.querySelectorAll('.fx-row')) {
    row.classList.toggle('anchor', row.dataset.code === code);
  }
}

function updateOtherAmounts(activeCode, parsed) {
  for (const row of root.querySelectorAll('.fx-row')) {
    const code = row.dataset.code;
    if (!code || code === activeCode) continue;
    const input = row.querySelector('.fx-amount');
    if (!input || document.activeElement === input) continue;
    if (parsed === null || !state.rates) {
      input.value = '—';
      continue;
    }
    const value = convert(applyFee(parsed, state.fees), activeCode, code, state.rates);
    input.value = Number.isFinite(value) ? displayAmount(value, code) : '—';
  }
}

function onFocusAmount(event, code) {
  if (code !== state.anchor && state.anchorValue !== null && state.rates) {
    const exact = convert(applyFee(state.anchorValue, state.fees), state.anchor, code, state.rates);
    if (Number.isFinite(exact)) {
      event.target.value = String(exact);
      return;
    }
  }
  const parsed = parseAmount(event.target.value, locale);
  if (parsed !== null) event.target.value = String(parsed);
}

function onInputAmount(event, code) {
  const raw = event.target.value;
  const parsed = parseAmount(raw, locale);
  event.target.setAttribute('aria-invalid', parsed === null ? 'true' : 'false');
  if (parsed === null) return;
  state.anchor = code;
  state.anchorRaw = raw;
  state.anchorValue = parsed;
  updateSummary(code, parsed);
  updateOtherAmounts(code, parsed);
  saveLastSoon();
}

function onBlurAmount(event, code) {
  const parsed = parseAmount(event.target.value, locale);
  if (parsed === null) {
    toast(t('amountInvalid'));
    event.target.value = rowValue(code);
    event.target.setAttribute('aria-invalid', 'false');
    return;
  }
  state.anchor = code;
  state.anchorValue = parsed;
  event.target.value = formatInput(parsed, locale);
  state.anchorRaw = event.target.value;
  event.target.setAttribute('aria-invalid', 'false');
  updateSummary(code, parsed);
  updateOtherAmounts(code, parsed);
  saveLastSoon();
}

function rowNode(code) {
  const info = currencyInfo(code);
  const isAnchor = code === state.anchor;
  const favorite = state.favorites.includes(code);
  return h(
    'li',
    { class: `fx-row${isAnchor ? ' anchor' : ''}`, 'data-code': code },
    h(
      'button',
      {
        type: 'button',
        class: 'fx-currency',
        'aria-label': t('editCurrency', { code }),
        onclick: () =>
          openPicker({
            title: t('pickerChangeTitle'),
            current: code,
            onPick: (next) => replaceCurrency(code, next),
          }),
      },
      info.flag
        ? h('span', { class: 'fx-flag', 'aria-hidden': 'true' }, info.flag)
        : h('span', { class: 'fx-symbol', 'aria-hidden': 'true' }, info.symbol),
      h(
        'span',
        { class: 'fx-currency-text' },
        h('span', { class: 'fx-code-line' }, h('span', { class: 'fx-code' }, code), h('span', { class: 'fx-base' }, t('base'))),
        h('span', { class: 'fx-name' }, info.name),
      ),
    ),
    h('input', {
      class: 'fx-amount',
      type: 'text',
      inputmode: 'decimal',
      autocomplete: 'off',
      autocapitalize: 'off',
      spellcheck: 'false',
      enterkeyhint: 'done',
      'aria-label': `${code} ${t('historyAmount')}`,
      'data-code': code,
      value: rowValue(code),
      onfocus: (event) => onFocusAmount(event, code),
      oninput: (event) => onInputAmount(event, code),
      onblur: (event) => onBlurAmount(event, code),
      onkeydown: (event) => {
        if (event.key === 'Enter') event.target.blur();
      },
    }),
    h(
      'button',
      {
        type: 'button',
        class: 'fx-icon-button fx-star',
        'aria-pressed': favorite ? 'true' : 'false',
        'aria-label': favorite ? t('unfavorite', { code }) : t('favorite', { code }),
        onclick: async () => {
          state.favorites = toggleFavoriteCode(state.favorites, code);
          await persist('favorites', state.favorites);
          draw();
        },
      },
      favorite ? '★' : '☆',
    ),
    h(
      'button',
      {
        type: 'button',
        class: 'fx-icon-button fx-remove',
        'aria-label': t('remove', { code }),
        onclick: () => removeCurrency(code),
      },
      '×',
    ),
  );
}

function boardCard() {
  const some = state.selected.length > 0;
  const atMax = state.selected.length >= MAX_CURRENCIES;
  return h(
    'section',
    { class: 'mk-card fx-board-card' },
    h(
      'div',
      { class: 'fx-card-head' },
      h('div', null, h('h2', null, t('boardTitle')), h('p', { class: 'fx-hint' }, t('amountHint'))),
      h(
        'div',
        { class: 'fx-head-actions' },
        h(
          'button',
          {
            type: 'button',
            class: 'fx-text-button fx-manage',
            disabled: !some,
            onclick: openManage,
          },
          t('manage'),
        ),
        h(
          'button',
          {
            type: 'button',
            class: 'fx-text-button fx-copy',
            disabled: !some || !state.rates || state.selected.some((code) => !Number.isFinite(state.rates.rates[code])),
            onclick: copySummary,
          },
          t('copy'),
        ),
      ),
    ),
    some
      ? h('ul', { class: 'fx-rows' }, state.selected.map(rowNode))
      : h(
          'div',
          { class: 'fx-empty' },
          h('strong', null, t('emptyTitle')),
          h('p', null, t('emptyBody')),
          h(
            'button',
            { type: 'button', class: 'mk-button fx-add-empty', onclick: () => openPicker({ title: t('pickerTitle'), onPick: addCurrency }) },
            `＋ ${t('addCurrency')}`,
          ),
        ),
    h(
      'div',
      { class: 'fx-board-foot' },
      some
        ? h(
            'div',
            { class: 'fx-board-actions' },
            h(
              'button',
              {
                type: 'button',
                class: 'mk-button secondary fx-add',
                disabled: atMax,
                onclick: () => openPicker({ title: t('pickerTitle'), onPick: addCurrency }),
              },
              `＋ ${t('addCurrency')}`,
            ),
          )
        : null,
      h(
        'div',
        { class: 'fx-fee-line' },
        h('span', { id: 'fx-fee-text' }, state.fees.markup > 0 || state.fees.fixed > 0 ? t('feeWith', { markup: formatInput(state.fees.markup, locale), fee: formatMoney(state.fees.fixed, state.anchor, locale) }) : t('noFees')),
        h('button', { type: 'button', class: 'fx-text-button fx-fees', onclick: openFees }, t('fees')),
      ),
    ),
    h('p', { class: 'fx-summary', id: 'fx-summary' }),
  );
}

function copySummary() {
  if (!state.rates || !state.selected.length) return;
  if (state.selected.some((code) => !Number.isFinite(state.rates.rates[code]))) return;
  const amount = state.anchorValue === null ? 0 : state.anchorValue;
  const lines = [t('copyHeader'), ''];
  lines.push(`${formatMoney(amount, state.anchor, locale)} ${state.anchor}`);
  for (const code of state.selected) {
    if (code === state.anchor) continue;
    const gross = convert(applyFee(amount, state.fees), state.anchor, code, state.rates);
    lines.push(`= ${formatMoney(gross, code, locale)} ${code}`);
  }
  if (state.fees.markup > 0 || state.fees.fixed > 0) {
    lines.push('');
    lines.push(t('feeWith', { markup: formatInput(state.fees.markup, locale), fee: formatMoney(state.fees.fixed, state.anchor, locale) }));
    const other = state.selected.find((code) => code !== state.anchor);
    if (other) {
      lines.push(
        `${t('midMarket')}: ${t('rateLine', {
          base: state.anchor,
          rate: formatRate(convert(1, state.anchor, other, state.rates), locale),
          quote: other,
        })}`,
      );
    }
  }
  lines.push('');
  lines.push(t('copyRates', { date: formatDate(state.rates.date, locale) }));
  lines.push(t('copyNote'));
  copyText(lines.join('\n')).then((ok) => toast(ok ? t('copied') : t('copyFailed')));
}

// MARK: - Chart card

function openChartPicker(side) {
  openPicker({
    title: t('selectCurrency'),
    allowSelected: true,
    onPick: (code) => setChartSide(side, code),
  });
}

function setChartSide(side, code) {
  let base = state.settings.chartBase;
  let quote = state.settings.chartQuote;
  if (side === 'base') {
    if (code === quote) quote = base;
    base = code;
  } else {
    if (code === base) base = quote;
    quote = code;
  }
  state.settings.chartBase = base;
  state.settings.chartQuote = quote;
  cancelHistory();
  state.history = { ...state.history, status: 'idle', result: null, error: '' };
  persist('settings', state.settings);
  draw();
  ensureRates();
  loadSeries();
}

function chartCard() {
  const chart = currentChart();
  const base = state.settings.chartBase;
  const quote = state.settings.chartQuote;
  const points = chart.points || [];
  const geo = points.length ? chartGeometry(points) : null;
  let body;
  if (chart.status === 'error' && !points.length) {
    body = h(
      'div',
      { class: 'fx-chart-state' },
      h('p', null, chart.error || t('chartError')),
      h('button', { type: 'button', class: 'mk-button secondary', onclick: () => loadSeries({ force: true }) }, t('chartRetry')),
    );
  } else if (!points.length && chart.status === 'loading') {
    body = h('div', { class: 'fx-chart-state' }, t('chartLoading'));
  } else if (!points.length) {
    body = h('div', { class: 'fx-chart-state' }, t('chartEmpty'));
  } else {
    body = [
      chartMeta(geo, base, quote),
      chartWrap(points, base, quote),
      h(
        'div',
        { class: 'fx-chart-axis' },
        h(
          'span',
          null,
          state.settings.range === '1Y' || state.settings.range === '5Y' ? formatMonthYear(geo.first.date, locale) : formatShortDate(geo.first.date, locale),
        ),
        h(
          'span',
          null,
          state.settings.range === '1Y' || state.settings.range === '5Y' ? formatMonthYear(geo.last.date, locale) : formatShortDate(geo.last.date, locale),
        ),
      ),
      chart.status === 'error'
        ? h(
            'div',
            { class: 'fx-chart-note' },
            h('span', null, chart.error || t('chartError')),
            h('button', { type: 'button', class: 'fx-text-button', onclick: () => loadSeries({ force: true }) }, t('chartRetry')),
          )
        : chart.status === 'loading'
          ? h('div', { class: 'fx-chart-note' }, t('refreshing'))
          : null,
    ];
  }
  return h(
    'section',
    { class: 'mk-card fx-chart-card' },
    h(
      'div',
      { class: 'fx-card-head' },
      h('h2', null, t('chartTitle')),
      h(
        'div',
        { class: 'fx-pair' },
        h('button', { type: 'button', class: 'fx-pair-button fx-pair-base', 'aria-label': t('selectCurrency'), onclick: () => openChartPicker('base') }, base),
        h('span', { class: 'fx-pair-arrow', 'aria-hidden': 'true' }, '→'),
        h('button', { type: 'button', class: 'fx-pair-button fx-pair-quote', 'aria-label': t('selectCurrency'), onclick: () => openChartPicker('quote') }, quote),
      ),
    ),
    segments(
      RANGES.map((range) => ({ id: range.id, label: t(`range${range.id}`) })),
      state.settings.range,
      (id) => {
        state.settings.range = id;
        persist('settings', state.settings);
        draw();
        loadSeries();
      },
      t('chartTitle'),
    ),
    body,
  );
}

// MARK: - History card

function historyResultText(result, rawAmount) {
  const amount = parseAmount(rawAmount, locale);
  const safeAmount = amount === null ? 0 : amount;
  return t('historyResult', {
    amount: formatMoney(safeAmount, result.base, locale),
    converted: formatMoney(safeAmount * result.rate, result.quote, locale),
    base: result.base,
    quote: result.quote,
  });
}

function historyCard() {
  const base = state.settings.chartBase;
  const quote = state.settings.chartQuote;
  const result = state.history.result;
  let resultNode = null;
  if (state.history.status === 'loading') {
    resultNode = h('p', { class: 'fx-history-status' }, t('historyLoading'));
  } else if (state.history.status === 'error') {
    resultNode = h(
      'div',
      { class: 'fx-history-status' },
      h('p', null, state.history.error || t('historyError')),
      h('button', { type: 'button', class: 'fx-text-button', onclick: convertHistory }, t('chartRetry')),
    );
  } else if (result) {
    resultNode = h(
      'div',
      { class: 'fx-history-result' },
      h('strong', { id: 'fx-history-result' }, historyResultText(result, state.history.amount)),
      h('span', { class: 'fx-history-rate' }, t('historyRate', { rate: formatRate(result.rate, locale) })),
      h(
        'span',
        { class: 'fx-history-note' },
        result.observationDate && result.observationDate !== (result.requestedDate || result.date)
          ? t('historyObservation', {
              date: formatDate(result.requestedDate || result.date, locale),
              observed: formatDate(result.observationDate, locale),
            })
          : t('historySameDay', { date: formatDate(result.date, locale) }),
      ),
    );
  }
  return h(
    'section',
    { class: 'mk-card fx-history-card' },
    h('div', { class: 'fx-card-head' }, h('h2', null, t('historyTitle')), h('span', { class: 'fx-pair-label' }, `${base} → ${quote}`)),
    h('p', { class: 'fx-hint' }, t('historyHint')),
    h(
      'div',
      { class: 'fx-history-form' },
      field(
        t('historyDate'),
        h('input', {
          class: 'mk-input fx-history-date',
          type: 'date',
          min: '1999-01-04',
          max: todayISO(),
          value: state.history.date,
          oninput: (event) => {
            cancelHistory();
            state.history = { ...state.history, date: event.target.value, status: 'idle', result: null, error: '' };
            prefs.set('fx.historyDate', event.target.value);
            const staleResult = root.querySelector('.fx-history-result');
            if (staleResult) staleResult.remove();
            const staleStatus = root.querySelector('.fx-history-status');
            if (staleStatus) staleStatus.remove();
          },
        }),
      ),
      field(
        t('historyAmount'),
        h('input', {
          class: 'mk-input fx-history-amount',
          type: 'text',
          inputmode: 'decimal',
          value: state.history.amount,
          oninput: (event) => {
            state.history = { ...state.history, amount: event.target.value };
            if (state.history.result) {
              const result = root.querySelector('#fx-history-result');
              if (result) result.textContent = historyResultText(state.history.result, event.target.value);
            }
          },
        }),
      ),
      h(
        'button',
        { type: 'button', class: 'mk-button fx-history-convert', disabled: state.history.status === 'loading', onclick: convertHistory },
        t('historyConvert'),
      ),
    ),
    resultNode,
    h('p', { class: 'fx-history-min' }, t('historyMin')),
  );
}

// MARK: - Sheets and pickers

function openFees() {
  const error = h('p', { class: 'mk-error', role: 'alert' });
  const markup = h('input', {
    class: 'mk-input',
    type: 'text',
    inputmode: 'decimal',
    value: formatInput(state.fees.markup, locale),
  });
  const fixed = h('input', {
    class: 'mk-input',
    type: 'text',
    inputmode: 'decimal',
    value: formatInput(state.fees.fixed, locale),
  });
  const body = h(
    'div',
    null,
    field(t('markupLabel'), markup),
    field(t('fixedLabel', { code: state.anchor }), fixed),
    h('p', { class: 'fx-hint' }, t('feeHint')),
    error,
  );
  openSheet({
    title: t('feeTitle'),
    cancel: t('cancel'),
    confirm: t('save'),
    body,
    onConfirm: () => {
      const markupValue = parseAmount(markup.value, locale);
      const fixedValue = parseAmount(fixed.value, locale);
      if (markupValue === null || fixedValue === null || markupValue < 0 || fixedValue < 0) {
        error.textContent = t('invalidFee');
        return false;
      }
      state.fees = { markup: markupValue, fixed: fixedValue };
      persist('fees', state.fees);
      draw();
      return true;
    },
  });
}

function manageRow(code, index) {
  const info = currencyInfo(code);
  const favorite = state.favorites.includes(code);
  const move = (delta) => {
    state.selected = moveCode(state.selected, code, delta);
    persist('selected', state.selected);
    paintManage();
  };
  const remove = () => {
    state.selected = state.selected.filter((item) => item !== code);
    if (state.anchor === code) state.anchor = state.selected[0] || 'USD';
    persist('selected', state.selected);
    paintManage();
  };
  const star = async () => {
    state.favorites = toggleFavoriteCode(state.favorites, code);
    await persist('favorites', state.favorites);
    paintManage();
  };
  return h(
    'li',
    { class: 'fx-manage-row' },
    h(
      'div',
      { class: 'fx-manage-name' },
      info.flag ? h('span', { class: 'fx-flag', 'aria-hidden': 'true' }, info.flag) : h('span', { class: 'fx-symbol' }, info.symbol),
      h('span', { class: 'fx-code' }, code),
      h('span', { class: 'fx-name' }, info.name),
    ),
    h(
      'div',
      { class: 'fx-manage-actions' },
      h(
        'button',
        { type: 'button', class: 'fx-icon-button', disabled: index === 0, 'aria-label': t('moveUp', { code }), onclick: () => move(-1) },
        '↑',
      ),
      h(
        'button',
        { type: 'button', class: 'fx-icon-button', disabled: index === state.selected.length - 1, 'aria-label': t('moveDown', { code }), onclick: () => move(1) },
        '↓',
      ),
      h(
        'button',
        { type: 'button', class: 'fx-icon-button', 'aria-pressed': favorite ? 'true' : 'false', 'aria-label': favorite ? t('unfavorite', { code }) : t('favorite', { code }), onclick: star },
        favorite ? '★' : '☆',
      ),
      h('button', { type: 'button', class: 'fx-icon-button fx-remove', 'aria-label': t('remove', { code }), onclick: remove }, '×'),
    ),
  );
}

let manageList;

function paintManage() {
  if (!manageList) return;
  if (!state.selected.length) {
    manageList.replaceChildren(h('p', { class: 'fx-hint' }, t('noCurrencies')));
    return;
  }
  manageList.replaceChildren(...state.selected.map((code, index) => manageRow(code, index)));
}

async function openManage() {
  const list = h('ul', { class: 'fx-manage-list' });
  manageList = list;
  paintManage();
  await openSheet({
    title: t('manageTitle'),
    cancel: t('cancel'),
    confirm: t('done'),
    body: h('div', null, h('p', { class: 'fx-hint' }, t('manageHint')), list),
    onConfirm: () => true,
  });
  manageList = null;
  draw();
  ensureRates();
}

function pickItem(currency, current, selectedSet, onPick, close, allowSelected = false) {
  const disabled = !allowSelected && selectedSet.has(currency.code) && currency.code !== current;
  return h(
    'button',
    {
      type: 'button',
      class: `fx-pick${disabled ? ' selected' : ''}`,
      'data-code': currency.code,
      disabled,
      onclick: () => {
        if (disabled) return;
        close();
        onPick(currency.code);
      },
    },
    currency.flag ? h('span', { class: 'fx-flag', 'aria-hidden': 'true' }, currency.flag) : h('span', { class: 'fx-symbol' }, currency.symbol || currency.code),
    h('span', { class: 'fx-code' }, currency.code),
    h('span', { class: 'fx-pick-name' }, currency.name),
    disabled ? h('span', { class: 'fx-selected-badge' }, t('selected')) : null,
  );
}

function openPicker({ title, current = '', allowSelected = false, onPick }) {
  if (!state.currencies.length) {
    toast(t('loading'));
    return;
  }
  const selectedSet = new Set(state.selected);
  const search = h('input', {
    class: 'mk-input fx-pick-search',
    type: 'search',
    placeholder: t('searchPlaceholder'),
    'aria-label': t('searchPlaceholder'),
    autocomplete: 'off',
  });
  const list = h('div', { class: 'fx-pick-list' });
  const dialog = h('dialog', { class: 'mk-sheet fx-picker', 'aria-label': title });
  const close = () => {
    dialog.close();
    dialog.remove();
  };
  const paint = () => {
    const results = searchCurrencies(state.currencies, search.value, locale, state.favorites);
    if (!results.length) {
      list.replaceChildren(h('p', { class: 'fx-hint' }, t('searchEmpty', { query: search.value })));
      return;
    }
    list.replaceChildren(...results.map((currency) => pickItem(currency, current, selectedSet, onPick, close, allowSelected)));
  };
  const head = h(
    'div',
    { class: 'mk-sheet-header' },
    h('button', { type: 'button', onclick: close }, t('cancel')),
    h('h2', null, title),
    h('span', { style: 'min-width:72px' }),
  );
  dialog.append(head, h('div', { class: 'mk-sheet-body' }, search, list));
  dialog.addEventListener('cancel', (event) => {
    event.preventDefault();
    close();
  });
  dialog.addEventListener('click', (event) => {
    if (event.target === dialog) close();
  });
  search.addEventListener('input', paint);
  document.body.append(dialog);
  paint();
  dialog.showModal();
  setTimeout(() => search.focus(), 50);
}

function addCurrency(code) {
  if (state.selected.includes(code)) {
    toast(t('selected'));
    return;
  }
  if (state.selected.length >= MAX_CURRENCIES) {
    toast(t('maxCurrencies', { n: MAX_CURRENCIES }));
    return;
  }
  state.selected = [...state.selected, code];
  if (!state.anchor || state.selected.length === 1) {
    state.anchor = code;
    state.anchorValue = parseAmount(state.anchorRaw, locale);
  }
  persist('selected', state.selected);
  draw();
  ensureRates();
}

function replaceCurrency(oldCode, newCode) {
  if (oldCode === newCode) return;
  const next = replaceCode(state.selected, oldCode, newCode);
  if (!next) {
    toast(t('selected'));
    return;
  }
  const pairChanged = state.settings.chartBase === oldCode || state.settings.chartQuote === oldCode;
  state.selected = next;
  if (state.anchor === oldCode) state.anchor = newCode;
  if (state.settings.chartBase === oldCode) state.settings.chartBase = newCode;
  if (state.settings.chartQuote === oldCode) state.settings.chartQuote = newCode;
  if (state.settings.chartBase === state.settings.chartQuote) {
    state.settings.chartQuote = state.selected.find((code) => code !== state.settings.chartBase) || (state.settings.chartBase === 'USD' ? 'EUR' : 'USD');
  }
  if (pairChanged) {
    cancelHistory();
    state.history = { ...state.history, status: 'idle', result: null, error: '' };
  }
  persist('selected', state.selected);
  persist('settings', state.settings);
  draw();
  ensureRates();
  loadSeries();
}

function removeCurrency(code) {
  state.selected = state.selected.filter((item) => item !== code);
  if (state.anchor === code) state.anchor = state.selected[0] || 'USD';
  if (state.selected.length === 0) state.anchor = 'USD';
  persist('selected', state.selected);
  draw();
  ensureRates();
}

// MARK: - Status and footer

function syncLine() {
  const rates = state.rates;
  const offline = !online();
  if (rates) {
    const when = rates.fetchedAt ? t('synced', { when: relativeWhen(rates.fetchedAt) }) : t('staleRates');
    if (state.ratesState === 'refreshing') return t('refreshing');
    if (state.ratesState === 'offline') return offline ? t('offlineRates') : t('staleRates');
    return when;
  }
  if (state.ratesState === 'loading') return t('loadingRates');
  if (state.ratesState === 'error') return state.ratesError;
  return '';
}

function statusBar() {
  const rates = state.rates;
  const offline = !online();
  return h(
    'div',
    { class: `fx-status${offline ? ' is-offline' : ''}` },
    h(
      'div',
      { class: 'fx-status-text' },
      h('span', { class: 'fx-status-primary', 'aria-live': 'polite' }, rates ? t('ratesAsOf', { date: formatDate(rates.date, locale) }) : t('loadingRates')),
      h('span', { class: 'fx-status-secondary', id: 'fx-sync' }, syncLine()),
      rates && rates.source ? h('span', { class: 'fx-status-source' }, t('sourceVia', { source: sourceLabel(rates.source) })) : null,
      offline ? h('span', { class: 'fx-badge' }, t('offline')) : null,
    ),
    h(
      'button',
      {
        type: 'button',
        class: 'fx-refresh',
        'aria-label': t('refresh'),
        disabled: state.ratesLoading,
        onclick: refreshAll,
      },
      '↻',
    ),
  );
}

function footer() {
  return h(
    'footer',
    { class: 'fx-footer' },
    h(
      'p',
      null,
      t('sourceNote'),
      ' ',
      h('a', { href: 'https://frankfurter.dev', rel: 'noopener noreferrer' }, t('sourceLink')),
    ),
  );
}

function stateCard() {
  if (state.currenciesState === 'error') {
    return h(
      'div',
      { class: 'mk-card fx-state-card' },
      h('p', null, state.currenciesError || t('networkError')),
      h('button', { type: 'button', class: 'mk-button', onclick: retryCurrencies }, t('retry')),
    );
  }
  return h('div', { class: 'mk-card fx-state-card' }, h('p', null, t('loading')));
}

async function retryCurrencies() {
  await ensureCurrencies({ force: true });
  await applySelection();
  draw();
  ensureRates();
  loadSeries();
}

async function refreshAll() {
  if (state.ratesLoading) return;
  if (!state.currencies.length) {
    await retryCurrencies();
    return;
  }
  await ensureRates({ force: true });
  if (state.settings.chartBase && state.settings.chartQuote) loadSeries({ force: true });
}

// MARK: - Render

function draw() {
  const active = document.activeElement;
  const focusCode = active && active.classList && active.classList.contains('fx-amount') ? active.dataset.code : '';
  const selectionStart = focusCode && typeof active.selectionStart === 'number' ? active.selectionStart : null;
  const selectionEnd = focusCode && typeof active.selectionEnd === 'number' ? active.selectionEnd : null;

  if (!state.currencies.length) {
    render(root, header(t('title'), t('subtitle')), statusBar(), stateCard(), footer());
    return;
  }
  render(
    root,
    header(t('title'), t('subtitle')),
    statusBar(),
    h('div', { class: 'fx-layout' }, boardCard(), h('div', { class: 'fx-side' }, chartCard(), historyCard())),
    footer(),
  );
  const summary = root.querySelector('#fx-summary');
  if (summary) summary.textContent = summaryLine(state.anchor);
  if (focusCode) {
    const input = root.querySelector(`.fx-amount[data-code="${focusCode}"]`);
    if (input) {
      input.focus();
      if (selectionStart !== null) {
        try {
          input.setSelectionRange(selectionStart, selectionEnd);
        } catch {
          // Some input types ignore selection ranges.
        }
      }
    }
  }
}

// MARK: - Boot

async function start() {
  loadingScreen();
  host.ready();
  store = await openStore({
    schema: 1,
    keys: ['selected', 'favorites', 'currencies', 'rates', 'series', 'history', 'fees', 'settings'],
  });
  await hydrate();
  const savedHistoryDate = prefs.get('fx.historyDate', '');
  if (typeof savedHistoryDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(savedHistoryDate)) state.history.date = savedHistoryDate;
  if (!state.history.date) state.history.date = rangeStart('1Y');

  draw();
  const loaded = await ensureCurrencies();
  if (loaded || state.currencies.length) {
    await applySelection();
    draw();
    ensureRates();
    loadSeries();
  } else {
    draw();
  }
}

setInterval(() => {
  const sync = root.querySelector('#fx-sync');
  if (sync) sync.textContent = syncLine();
}, 60000);

window.addEventListener('online', () => {
  draw();
  if (!state.currencies.length) {
    retryCurrencies();
    return;
  }
  ensureRates({ force: true });
  if (state.chart.points.length) loadSeries({ force: true });
});
window.addEventListener('offline', () => draw());

start().catch((error) => {
  console.error(error);
  render(root, header(t('title'), t('subtitle')), h('div', { class: 'mk-card fx-state-card' }, h('p', null, t('networkError'))));
  host.ready();
});
