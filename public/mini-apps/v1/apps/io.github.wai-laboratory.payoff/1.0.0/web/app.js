/**
 * Payoff — Compare, Track, Pay off.
 *
 * Storage keys (documented here because the source manifest has no storage
 * field):
 *   settings    language, theme, default currency, widget amount visibility
 *   compare     the purchase and up to three scenario forms
 *   plans       tracked payment plans with their scheduled and paid amounts
 *   debts       manually entered revolving debts
 *   simulation  strategy, currency, start date, extra and one-time payments
 *
 * No network calls, no accounts, no provider connections. Every number stays
 * on the device. Calculation lives in money.js, dates.js, installment.js,
 * xirr.js, commitments.js and debt.js; this file is the DOM shell.
 */
import { copyText, createI18n, h, header, host, openSheet, prefs, render, segments, toast } from './kit/kit.js';
import { openStore } from './kit/store.js';
import { STRINGS } from './strings.js';
import {
  CURRENCIES,
  currencyDigits,
  defaultCurrency,
  formatCompactMoney,
  formatMoney,
  formatPercent,
  formatRate,
  fromMinor,
  parseAmount,
} from './money.js';
import {
  addDays,
  addMonthsAnchored,
  addMonthsToKey,
  daysBetween,
  formatDate,
  formatMonth,
  isValidISODate,
  monthGrid,
  monthKey,
  todayISO,
  weekStart,
  weekdayLabels,
} from './dates.js';
import {
  FREQUENCIES,
  INTEREST_MODES,
  MAX_INSTALLMENTS,
  buildScenario,
  presetStructure,
  validateScenario,
} from './installment.js';
import {
  archivePlan,
  buildPlanSchedule,
  calendarTotals,
  createPlan,
  editPayment,
  markPaymentPaid,
  monthlyCommitments,
  newId,
  paymentStatus,
  paymentsOnDate,
  planStats,
  restorePlan,
  summariesByCurrency,
  undoPayment,
  upcomingPayments,
} from './commitments.js';
import { compareDebtStrategies, validateDebt } from './debt.js';

const APP_VERSION = '1.0.0';
const PROVIDER_SUGGESTIONS = [
  'Klarna', 'Affirm', 'Afterpay / Clearpay', 'Zip', 'PayPal Pay Later', 'Sezzle',
  'Atome', 'Grab PayLater', 'SPayLater', 'Tabby', 'Tamara', 'Alipay Huabei',
  'Credit card installment', '카드 할부',
];
const SCENARIO_IDS = ['a', 'b', 'c'];
const MAX_SCENARIOS = 3;

const store = await openStore({
  schema: 1,
  keys: ['settings', 'compare', 'plans', 'debts', 'simulation'],
});
let storageReadFailed = false;
async function readStore(key) {
  try {
    return await store.get(key);
  } catch {
    storageReadFailed = true;
    return undefined;
  }
}
const savedSettings = (await readStore('settings')) || {};
let settings = {
  language: ['system', 'en', 'ko'].includes(savedSettings.language) ? savedSettings.language : 'system',
  theme: ['system', 'light', 'dark'].includes(savedSettings.theme) ? savedSettings.theme : 'system',
  currency: CURRENCIES.includes(savedSettings.currency) ? savedSettings.currency : '',
  widgetShowAmounts: Boolean(savedSettings.widgetShowAmounts),
};
let t = createI18n(STRINGS, settings.language === 'system' ? host.locale : settings.language);
let locale = settings.language === 'ko' ? 'ko-KR' : settings.language === 'en' ? 'en-US' : host.locale || t.locale;
if (!settings.currency) settings.currency = CURRENCIES.includes(host.currency) ? host.currency : defaultCurrency(locale);

document.documentElement.lang = t.locale;
document.title = t('title');

function applyTheme() {
  if (settings.theme === 'system') delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = settings.theme;
}
applyTheme();

function applyLanguage() {
  t = createI18n(STRINGS, settings.language === 'system' ? host.locale : settings.language);
  locale = settings.language === 'ko' ? 'ko-KR' : settings.language === 'en' ? 'en-US' : host.locale || t.locale;
  document.documentElement.lang = t.locale;
  document.title = t('title');
}

const digitsFor = (code) => currencyDigits(code);
const money = (minor, code = state.compare.currency) => formatMoney(minor, code, locale);
const compactMoney = (minor, code) => formatCompactMoney(minor, code, locale);
const percentText = (value) => formatPercent(value, locale, 2);
const rateText = (value) => formatRate(value, locale);
const dateText = (iso) => formatDate(iso, locale);
const monthText = (key) => formatMonth(key, locale);

function currencyName(code) {
  try {
    return new Intl.DisplayNames([locale], { type: 'currency' }).of(code) || code;
  } catch {
    return code;
  }
}

function currencyOptions(selected) {
  return CURRENCIES.map((code) => h('option', { value: code, selected: code === selected }, `${code} · ${currencyName(code)}`));
}

function save(key, value) {
  store.set(key, value).catch(() => toast(t('storageError')));
}

function saveSettings() {
  save('settings', settings);
}
function saveCompare() {
  save('compare', state.compare);
}
function savePlans() {
  save('plans', state.plans);
}
function saveDebts() {
  save('debts', state.debts);
}
function saveSimulation() {
  save('simulation', state.simulation);
}

function inputAmount(minor, digits) {
  if (!Number.isFinite(minor)) return '';
  const value = (minor / 10 ** digits).toFixed(digits);
  return digits === 0 ? value : value.replace(/\.?0+$/, '');
}

function parseNumber(value) {
  const text = String(value ?? '').trim();
  if (!text) return 0;
  const number = Number(text.replace(/\s/g, '').replace(',', '.'));
  return Number.isFinite(number) ? number : NaN;
}

function parseInteger(value) {
  const text = String(value ?? '').trim();
  if (!text) return NaN;
  const number = Number(text);
  return Number.isInteger(number) ? number : NaN;
}

function signedMoney(minor, code) {
  if (!Number.isFinite(minor)) return '—';
  const text = money(Math.abs(minor), code);
  return `${minor > 0 ? '+' : minor < 0 ? '−' : ''}${text}`;
}

function errorText(code) {
  const keys = {
    price: 'errPrice',
    adjustment: 'errAdjustment',
    count: 'errCount',
    purchaseDate: 'errDate',
    firstPaymentDate: 'errDate',
    date: 'errDate',
    downPayment: 'errDown',
    annualRate: 'errRate',
    upfrontFee: 'errFee',
    financedFee: 'errFee',
    recurringFee: 'errFee',
    percentFee: 'errPercent',
    quoted: 'errQuote',
    schedule: 'errSchedule',
    scheduleOrder: 'errScheduleOrder',
    paymentTooLow: 'errPaymentTooLow',
    invalid: 'errInvalid',
    name: 'errorName',
    amount: 'errorAmount',
    balance: 'errorBalance',
    apr: 'errorApr',
    minimum: 'errorMinimum',
    currency: 'errorCurrency',
    mixedCurrency: 'errorMixedCurrency',
  };
  return t(keys[code] || 'errInvalid');
}

function rateReason(reason) {
  const keys = {
    noProceeds: 'rateNoProceeds',
    noFlows: 'rateNoFlows',
    zeroDuration: 'rateZeroDuration',
    noSolution: 'rateNoSolution',
    netBenefit: 'rateNetBenefit',
    incomplete: 'rateIncomplete',
    noSignChange: 'rateNoSolution',
  };
  return t(keys[reason] || 'rateNotMeaningful');
}

// MARK: - State

function scenarioDefaults(id, index, currency, purchaseDate) {
  const counts = ['12', '6', '24'];
  const presets = ['month12', 'month6', 'month24'];
  return {
    id,
    name: '',
    frequency: 'monthly',
    count: counts[index] || '6',
    firstPaymentDate: addMonthsAnchored(purchaseDate, 1),
    downPayment: '',
    interestMode: 'none',
    rate: '',
    upfrontFee: '',
    financedFee: '',
    percentFee: '',
    recurringFee: '',
    quoted: '',
    manual: false,
    manualRows: [],
    preset: presets[index] || 'custom',
    openFees: false,
    openQuote: false,
  };
}

function normalizeScenario(raw, id, index, currency, purchaseDate) {
  const base = scenarioDefaults(id, index, currency, purchaseDate);
  if (!raw || typeof raw !== 'object') return base;
  return {
    ...base,
    name: typeof raw.name === 'string' ? raw.name.slice(0, 40) : '',
    frequency: FREQUENCIES.includes(raw.frequency) ? raw.frequency : base.frequency,
    count: Number.isInteger(Number(raw.count)) ? String(raw.count) : base.count,
    firstPaymentDate: isValidISODate(raw.firstPaymentDate) ? raw.firstPaymentDate : base.firstPaymentDate,
    downPayment: typeof raw.downPayment === 'string' ? raw.downPayment : '',
    interestMode: INTEREST_MODES.includes(raw.interestMode) ? raw.interestMode : 'none',
    rate: raw.interestMode === 'none' && !raw.manual ? '' : typeof raw.rate === 'string' ? raw.rate : '',
    upfrontFee: typeof raw.upfrontFee === 'string' ? raw.upfrontFee : '',
    financedFee: typeof raw.financedFee === 'string' ? raw.financedFee : '',
    percentFee: typeof raw.percentFee === 'string' ? raw.percentFee : '',
    recurringFee: typeof raw.recurringFee === 'string' ? raw.recurringFee : '',
    quoted: typeof raw.quoted === 'string' ? raw.quoted : '',
    manual: Boolean(raw.manual),
    manualRows: Array.isArray(raw.manualRows)
      ? raw.manualRows
          .filter((row) => row && isValidISODate(row.date))
          .slice(0, MAX_INSTALLMENTS)
          .map((row) => ({ date: row.date, amount: typeof row.amount === 'string' ? row.amount : inputAmount(Number(row.amountMinor) || 0, digitsFor(currency)) }))
      : [],
    preset: ['pay3', 'pay4', 'month3', 'month6', 'month12', 'month24', 'custom'].includes(raw.preset) ? raw.preset : 'custom',
    openFees: Boolean(raw.openFees),
    openQuote: Boolean(raw.openQuote),
  };
}

function defaultCompare() {
  const purchaseDate = todayISO();
  return {
    name: '',
    price: '',
    currency: settings.currency,
    purchaseDate,
    adjustment: '',
    activeId: 'a',
    scenarios: [scenarioDefaults('a', 0, settings.currency, purchaseDate)],
  };
}

function normalizeCompare(raw) {
  const fallback = defaultCompare();
  if (!raw || typeof raw !== 'object') return fallback;
  const currency = CURRENCIES.includes(raw.currency) ? raw.currency : fallback.currency;
  const purchaseDate = isValidISODate(raw.purchaseDate) ? raw.purchaseDate : fallback.purchaseDate;
  const scenarios = Array.isArray(raw.scenarios) && raw.scenarios.length
    ? raw.scenarios.slice(0, MAX_SCENARIOS).map((row, index) => normalizeScenario(row, SCENARIO_IDS[index], index, currency, purchaseDate))
    : fallback.scenarios;
  return {
    name: typeof raw.name === 'string' ? raw.name.slice(0, 60) : '',
    price: typeof raw.price === 'string' ? raw.price : '',
    currency,
    purchaseDate,
    adjustment: typeof raw.adjustment === 'string' ? raw.adjustment : '',
    activeId: scenarios.some((scenario) => scenario.id === raw.activeId) ? raw.activeId : scenarios[0].id,
    scenarios,
  };
}

function normalizePlan(raw) {
  if (!raw || typeof raw !== 'object' || !raw.id || !String(raw.name || '').trim()) return null;
  const currency = CURRENCIES.includes(raw.currency) ? raw.currency : 'USD';
  const schedule = (Array.isArray(raw.schedule) ? raw.schedule : [])
    .slice(0, 200)
    .map((row, index) => {
      const amountMinor = Math.round(Number(row?.amountMinor));
      if (!isValidISODate(row?.date) || !Number.isSafeInteger(amountMinor) || amountMinor <= 0) return null;
      const rawPayments = Array.isArray(row.payments)
        ? row.payments
            .filter((payment) => isValidISODate(payment?.date) && Number.isSafeInteger(Math.round(Number(payment?.amountMinor))) && Number(payment.amountMinor) > 0)
            .map((payment) => ({ date: payment.date, amountMinor: Math.round(Number(payment.amountMinor)) }))
        : [];
      const legacyPaid = Math.max(0, Math.min(Math.round(Number(row.paidAmountMinor) || 0), amountMinor));
      if (!rawPayments.length && legacyPaid > 0) rawPayments.push({ date: isValidISODate(row.paidDate) ? row.paidDate : null, amountMinor: legacyPaid });
      let remainingPaid = amountMinor;
      const payments = rawPayments
        .map((payment) => {
          const amount = Math.min(payment.amountMinor, remainingPaid);
          remainingPaid -= amount;
          return { date: payment.date, amountMinor: amount };
        })
        .filter((payment) => payment.amountMinor > 0);
      const paidAmountMinor = payments.reduce((total, payment) => total + payment.amountMinor, 0);
      const lastPayment = payments[payments.length - 1];
      return {
        id: row.id || `${raw.id}-${index}`,
        date: row.date,
        amountMinor,
        paidAmountMinor,
        paidDate: lastPayment?.date || null,
        payments,
        edited: Boolean(row.edited),
      };
    })
    .filter(Boolean);
  if (!schedule.length) return null;
  return {
    id: String(raw.id),
    name: String(raw.name).slice(0, 80),
    provider: typeof raw.provider === 'string' ? raw.provider.slice(0, 40) : '',
    currency,
    source: raw.source === 'calculated' ? 'calculated' : 'manual',
    createdAt: typeof raw.createdAt === 'string' ? raw.createdAt : new Date().toISOString(),
    archived: Boolean(raw.archived),
    schedule,
  };
}

function normalizeDebt(raw) {
  if (!raw || typeof raw !== 'object' || !raw.id) return null;
  const debt = {
    id: String(raw.id),
    name: String(raw.name || '').slice(0, 60),
    balanceMinor: Math.round(Number(raw.balanceMinor)),
    aprPct: Number(raw.aprPct),
    minPaymentMinor: Math.round(Number(raw.minPaymentMinor)),
    currency: CURRENCIES.includes(raw.currency) ? raw.currency : 'USD',
  };
  return validateDebt(debt).length === 0 ? debt : null;
}

function defaultSimulation() {
  return {
    currency: settings.currency,
    strategy: 'snowball',
    startDate: todayISO(),
    extra: '',
    oneTime: '',
  };
}

function normalizeSimulation(raw) {
  const base = defaultSimulation();
  if (!raw || typeof raw !== 'object') return base;
  return {
    currency: CURRENCIES.includes(raw.currency) ? raw.currency : base.currency,
    strategy: ['minimum', 'snowball', 'avalanche'].includes(raw.strategy) ? raw.strategy : base.strategy,
    startDate: isValidISODate(raw.startDate) ? raw.startDate : base.startDate,
    extra: typeof raw.extra === 'string' ? raw.extra : '',
    oneTime: typeof raw.oneTime === 'string' ? raw.oneTime : '',
  };
}

const savedPlans = (await readStore('plans')) || [];
const savedDebts = (await readStore('debts')) || [];
const state = {
  tab: 'compare',
  today: todayISO(),
  compare: normalizeCompare(await readStore('compare')),
  plans: (Array.isArray(savedPlans) ? savedPlans : []).map(normalizePlan).filter(Boolean),
  debts: (Array.isArray(savedDebts) ? savedDebts : []).map(normalizeDebt).filter(Boolean),
  simulation: normalizeSimulation(await readStore('simulation')),
  track: {
    calendarKey: monthKey(todayISO()),
    calendarCurrency: null,
    openPlanId: null,
  },
};
state.tab = state.plans.length ? prefs.get('payoff.tab', 'compare') : 'compare';
if (!['compare', 'track', 'payoff'].includes(state.tab)) state.tab = 'compare';
if (!state.plans.length) state.tab = 'compare';
if (!CURRENCIES.includes(state.simulation.currency)) state.simulation.currency = settings.currency;

const root = document.getElementById('app');

// MARK: - Shared controls

const SVG_NS = 'http://www.w3.org/2000/svg';

/** The kit's h() creates HTML elements; SVG needs its own namespace. */
function svgEl(tag, attrs, ...children) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [name, value] of Object.entries(attrs || {})) {
    if (value === false || value === null || value === undefined) continue;
    if (name.startsWith('on') && typeof value === 'function') node.addEventListener(name.slice(2), value);
    else node.setAttribute(name, String(value));
  }
  for (const child of children.flat(Infinity)) {
    if (child === null || child === undefined || child === false) continue;
    node.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return node;
}

function iconButton(label, onclick, children) {
  return h('button', { type: 'button', class: 'icon-button', 'aria-label': label, onclick }, children);
}

function settingsIcon() {
  return svgEl(
    'svg',
    { viewBox: '0 0 24 24', width: '20', height: '20', 'aria-hidden': 'true', focusable: 'false' },
    svgEl('path', { d: 'M4 7h10M18 7h2M4 17h2M10 17h10M4 12h16', fill: 'none', stroke: 'currentColor', 'stroke-width': '1.8', 'stroke-linecap': 'round' }),
    svgEl('circle', { cx: '16', cy: '7', r: '2', fill: 'none', stroke: 'currentColor', 'stroke-width': '1.8' }),
    svgEl('circle', { cx: '8', cy: '17', r: '2', fill: 'none', stroke: 'currentColor', 'stroke-width': '1.8' }),
  );
}

function chip(label, pressed, onclick, extra = {}) {
  const ariaPressed = pressed === null ? null : pressed ? 'true' : 'false';
  return h('button', { type: 'button', class: 'mk-chip', 'aria-pressed': ariaPressed, onclick, ...extra }, label);
}

function moneyField(labelText, value, oninput, options = {}) {
  return h(
    'label',
    { class: `mk-field ${options.className || ''}` },
    h('span', null, labelText),
    h('input', {
      class: `mk-input ${options.big ? 'money-input-big' : ''}`,
      type: 'text',
      inputmode: 'decimal',
      autocomplete: 'off',
      placeholder: options.placeholder || '0',
      value,
      disabled: options.disabled || undefined,
      'aria-label': options.ariaLabel || labelText,
      oninput: (event) => oninput(event.target.value),
    }),
    options.help ? h('p', { class: 'mk-note field-help' }, options.help) : null,
  );
}

function textField(labelText, value, oninput, options = {}) {
  return h(
    'label',
    { class: `mk-field ${options.className || ''}` },
    h('span', null, labelText),
    h('input', {
      class: 'mk-input',
      type: 'text',
      maxlength: options.maxlength || '80',
      placeholder: options.placeholder || '',
      value,
      'aria-label': options.ariaLabel || labelText,
      oninput: (event) => oninput(event.target.value),
      onchange: options.onchange ? (event) => options.onchange(event.target.value) : undefined,
    }),
    options.help ? h('p', { class: 'mk-note field-help' }, options.help) : null,
  );
}

function numberField(labelText, value, oninput, options = {}) {
  return h(
    'label',
    { class: 'mk-field' },
    h('span', null, labelText),
    h('input', {
      class: 'mk-input',
      type: 'text',
      inputmode: 'numeric',
      value,
      'aria-label': options.ariaLabel || labelText,
      oninput: (event) => oninput(event.target.value),
    }),
    options.help ? h('p', { class: 'mk-note field-help' }, options.help) : null,
  );
}

function dateField(labelText, value, oninput, options = {}) {
  return h(
    'label',
    { class: 'mk-field' },
    h('span', null, labelText),
    h('input', {
      class: 'mk-input',
      type: 'date',
      value,
      'aria-label': options.ariaLabel || labelText,
      oninput: (event) => oninput(event.target.value),
    }),
    options.help ? h('p', { class: 'mk-note field-help' }, options.help) : null,
  );
}

function selectField(labelText, value, options, onchange, help) {
  return h(
    'label',
    { class: 'mk-field' },
    h('span', null, labelText),
    h(
      'select',
      { class: 'mk-select', onchange: (event) => onchange(event.target.value) },
      options.map((option) => {
        const item = typeof option === 'string' ? { value: option, label: option } : option;
        return h('option', { value: item.value, selected: item.value === value }, item.label);
      }),
    ),
    help ? h('p', { class: 'mk-note field-help' }, help) : null,
  );
}

function currencyField(value, onchange, help) {
  return selectField(t('currency'), value, CURRENCIES.map((code) => ({ value: code, label: `${code} · ${currencyName(code)}` })), onchange, help);
}

function detailsBlock(title, open, ontoggle, children) {
  return h(
    'details',
    { class: 'disclosure', open: open || undefined, ontoggle: (event) => ontoggle(event.target.open) },
    h('summary', null, title),
    h('div', { class: 'disclosure-body' }, children),
  );
}

function badge(text, tone = '') {
  return h('span', { class: `badge ${tone}` }, text);
}

function statusBadge(status) {
  const map = {
    paid: ['paid', 'paid'],
    partial: ['partial', 'partial'],
    overdue: ['overdue', 'overdue'],
    today: ['dueToday', 'today'],
    due: ['due', 'due'],
  };
  const [key, tone] = map[status.kind] || ['due', 'due'];
  return badge(t(key), tone);
}

function progressBar(plan) {
  const stats = planStats(plan, state.today);
  return h(
    'span',
    { class: 'progress-track', role: 'progressbar', 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': String(Math.round(stats.progress * 100)) },
    h('span', { style: `width:${Math.round(stats.progress * 100)}%` }),
  );
}

function relativeDays(iso) {
  const days = daysBetween(state.today, iso);
  if (days < 0) return days === -1 ? t('duePastOne') : t('duePast', { n: Math.abs(days) });
  if (days === 0) return t('dueToday');
  if (days === 1) return t('dueTomorrow');
  return t('dueIn', { n: days });
}

function monthsLabel(months) {
  return months === 1 ? t('monthsCountOne') : t('monthsCount', { n: months });
}

function paymentPhrase(count) {
  return count === 1 ? t('paymentOne') : t('paymentMany', { n: count });
}

function planDisplaySource(plan) {
  return plan.source === 'calculated' ? t('planSourceCalculated') : t('planSourceManual');
}

function scenarioLabel(index) {
  return SCENARIO_IDS[index] ? SCENARIO_IDS[index].toUpperCase() : String(index + 1);
}

function scenarioName(scenario, index) {
  return scenario.name.trim() || `${t('scenario')} ${scenarioLabel(index)}`;
}

// MARK: - Compare

function scenarioInput(scenario, compare) {
  const digits = digitsFor(compare.currency);
  const amount = (text) => (String(text ?? '').trim() ? parseAmount(text, digits) : 0);
  return {
    priceMinor: parseAmount(compare.price, digits),
    currency: compare.currency,
    purchaseDate: compare.purchaseDate,
    frequency: scenario.frequency,
    count: parseInteger(scenario.count),
    firstPaymentDate: scenario.firstPaymentDate,
    interestMode: scenario.interestMode,
    annualRatePct: scenario.manual ? parseNumber(scenario.rate) : scenario.interestMode === 'none' ? 0 : parseNumber(scenario.rate),
    priceAdjustmentMinor: amount(compare.adjustment),
    downPaymentMinor: amount(scenario.downPayment),
    upfrontFeeMinor: amount(scenario.upfrontFee),
    financedFeeMinor: amount(scenario.financedFee),
    percentFeePct: parseNumber(scenario.percentFee),
    recurringFeeMinor: amount(scenario.recurringFee),
    quotedInstallmentMinor: String(scenario.quoted ?? '').trim() ? parseAmount(scenario.quoted, digits) : null,
    manualSchedule: scenario.manual
      ? scenario.manualRows
          .slice()
          .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))
          .map((row) => ({ date: row.date, amountMinor: String(row.amount ?? '').trim() ? parseAmount(row.amount, digits) : 0 }))
      : null,
  };
}

function computeCompare() {
  const compare = state.compare;
  const priceEntered = String(compare.price ?? '').trim().length > 0;
  const digits = digitsFor(compare.currency);
  const priceMinor = parseAmount(compare.price, digits);
  const rows = compare.scenarios.map((scenario, index) => {
    if (!priceEntered) return { scenario, index, empty: true };
    const input = scenarioInput(scenario, compare);
    const errors = validateScenario(input);
    if (errors.length) return { scenario, index, input, error: errors[0] };
    try {
      return { scenario, index, input, result: buildScenario(input) };
    } catch (error) {
      return { scenario, index, input, error: error.code || 'invalid' };
    }
  });
  const valid = rows.filter((row) => row.result && row.result.complete);
  if (valid.length >= 2) {
    const lowestTotal = Math.min(...valid.map((row) => row.result.totalRepaymentMinor));
    const lowestToday = Math.min(...valid.map((row) => row.result.amountDueTodayMinor));
    for (const row of valid) {
      row.lowestTotal = row.result.totalRepaymentMinor === lowestTotal;
      row.lowestToday = row.result.amountDueTodayMinor === lowestToday;
    }
  }
  return { empty: !priceEntered, priceMinor, rows };
}

let compareResultsRoot = null;
let beforeBuyRoot = null;

function regularLabel(result) {
  if (!result.scheduledCount) return '—';
  if (result.regularMinor !== null) return money(result.regularMinor, result.currency);
  return t('installmentRange', { min: money(result.regularMinMinor, result.currency), max: money(result.regularMaxMinor, result.currency) });
}

function costBar(result) {
  const principal = Math.max(0, result.adjustedPriceMinor);
  const interest = Math.max(0, result.totalInterestMinor);
  const fees = Math.max(0, result.totalFeesMinor);
  const total = principal + interest + fees;
  if (!total) return null;
  const width = (value) => `${Math.max(0, (value / total) * 100)}%`;
  return h(
    'div',
    { class: 'cost-breakdown' },
    h('div', { class: 'cost-bar', role: 'img', 'aria-label': `${t('principal')} ${money(principal, result.currency)}, ${t('interest')} ${money(interest, result.currency)}, ${t('fees')} ${money(fees, result.currency)}` },
      h('span', { class: 'cost-principal', style: `width:${width(principal)}` }),
      h('span', { class: 'cost-interest', style: `width:${width(interest)}` }),
      h('span', { class: 'cost-fees', style: `width:${width(fees)}` }),
    ),
    h('div', { class: 'cost-legend' },
      h('span', null, h('i', { class: 'dot principal' }), `${t('principal')} ${money(principal, result.currency)}`),
      h('span', null, h('i', { class: 'dot interest' }), `${t('interest')} ${money(interest, result.currency)}`),
      h('span', null, h('i', { class: 'dot fees' }), `${t('fees')} ${money(fees, result.currency)}`),
    ),
  );
}

function scheduleRows(result) {
  return h(
    'div',
    { class: 'schedule-list' },
    result.schedule.map((row, index) =>
      h(
        'div',
        { class: 'schedule-row' },
        h(
          'div',
          { class: 'schedule-top' },
          h('span', { class: 'schedule-date' }, `#${index + 1} · ${dateText(row.date)}`),
          h('span', { class: 'schedule-payment' }, money(row.paymentMinor, result.currency)),
        ),
        h(
          'div',
          { class: 'schedule-detail' },
          h('span', { class: 'amount-principal' }, `${t('principal')} ${money(row.principalMinor, result.currency)}`),
          h('span', { class: 'amount-interest' }, `${t('interest')} ${money(row.interestMinor, result.currency)}`),
          h('span', { class: 'amount-fees' }, `${t('fees')} ${money(row.feeMinor, result.currency)}`),
          h('span', { class: 'amount-balance' }, `${t('balance')} ${money(row.balanceMinor, result.currency)}`),
        ),
      ),
    ),
  );
}

function resultCard(row, selectedId) {
  const result = row.result;
  const scenario = row.scenario;
  const badges = [
    row.lowestTotal ? badge(t('lowestTotal'), 'low') : null,
    row.lowestToday ? badge(t('lowestToday'), 'today') : null,
  ].filter(Boolean);
  const rate = result.effectiveRate;
  const effective = rate.status === 'ok' ? rateText(rate.rate) : t('notAvailable');
  const extraPct = result.extraCostPct === null ? '' : ` · ${percentText(result.extraCostPct)}`;
  const dateLabel = result.complete ? t('finalPayment') : t('lastScheduledPayment');
  const feeParts = [
    result.upfrontFeeMinor ? `${t('upfrontFee')} ${money(result.upfrontFeeMinor, result.currency)}` : null,
    result.financedFeeMinor ? `${t('financedFee')} ${money(result.financedFeeMinor, result.currency)}` : null,
    result.percentFeeMinor ? `${t('percentFee')} ${money(result.percentFeeMinor, result.currency)}` : null,
    result.recurringFeeMinor ? `${t('recurringFee')} ${money(result.recurringFeeMinor, result.currency)} × ${result.scheduledCount}` : null,
  ].filter(Boolean);
  return h(
    'article',
    { class: `result-card ${scenario.id === selectedId ? 'active' : ''}`, 'data-scenario': scenario.id },
    h(
      'div',
      { class: 'result-head' },
      h('div', { class: 'result-title' },
        h('h3', null, scenarioName(scenario, row.index)),
        h('p', { class: 'mk-note' }, `${dateLabel} ${dateText(result.finalPaymentDate)}`),
      ),
      h('div', { class: 'result-badges' }, badges),
    ),
    h(
      'div',
      { class: 'result-amounts' },
      h('div', { class: 'amount-block' },
        h('span', { class: 'metric-label' }, t('amountDueToday')),
        h('output', { class: 'big-money' }, money(result.amountDueTodayMinor, result.currency)),
      ),
      h('div', { class: 'amount-block' },
        h('span', { class: 'metric-label' }, t('regularInstallment')),
        h('output', { class: `big-money ${result.regularMinor === null ? 'range' : ''}` }, regularLabel(result)),
      ),
    ),
    h(
      'div',
      { class: 'metric-grid' },
      h('div', { class: 'metric' }, h('span', { class: 'metric-label' }, result.complete ? t('totalRepayment') : t('scheduledPayments')), h('strong', null, money(result.totalRepaymentMinor, result.currency))),
      h('div', { class: 'metric' }, h('span', { class: 'metric-label' }, t('extraCost')), h('strong', { class: result.extraCostMinor > 0 ? 'costly' : 'good' }, result.complete ? `${money(result.extraCostMinor, result.currency)}${extraPct}` : t('notAvailable'))),
      h('div', { class: 'metric' }, h('span', { class: 'metric-label' }, t('totalInterest')), h('strong', null, money(result.totalInterestMinor, result.currency))),
      h('div', { class: 'metric' }, h('span', { class: 'metric-label' }, t('totalFees')), h('strong', null, money(result.totalFeesMinor, result.currency))),
      h('div', { class: 'metric' }, h('span', { class: 'metric-label' }, t('annualRate')), h('strong', null, percentText(result.statedAprPct / 100))),
      h('div', { class: 'metric' }, h('span', { class: 'metric-label' }, t('effectiveRate')), h('strong', null, effective)),
      h('div', { class: 'metric' }, h('span', { class: 'metric-label' }, t('installmentsLeft')), h('strong', null, result.scheduledCount ? String(result.scheduledCount) : '—')),
    ),
    rate.status !== 'ok' ? h('p', { class: 'mk-note rate-note' }, rateReason(rate.reason)) : null,
    result.complete ? costBar(result) : null,
    result.complete && feeParts.length ? h('p', { class: 'mk-note fee-breakdown' }, feeParts.join(' · ')) : null,
    result.complete
      ? null
      : h('p', { class: 'warning' }, t('scheduleIncomplete', { amount: money(result.shortfallMinor, result.currency) })),
    h(
      'details',
      { class: 'disclosure schedule-disclosure' },
      h('summary', null, `${t('schedule')} · ${result.scheduledCount || 0}`),
      h('p', { class: 'mk-note' }, t('scheduleEstimated')),
      result.manual ? h('p', { class: 'mk-note' }, t('manualModeNote')) : null,
      scheduleRows(result),
    ),
    h(
      'div',
      { class: 'mk-actions result-actions' },
      h('button', { type: 'button', class: 'mk-button', disabled: !result.scheduledCount || !result.complete, onclick: () => saveScenario(row) }, t('saveToTrack')),
      h('button', { type: 'button', class: 'mk-button secondary', onclick: () => shareResult(row) }, t('share')),
      h('button', { type: 'button', class: 'link-button', onclick: () => selectScenario(scenario.id) }, t('edit')),
    ),
  );
}

function errorCard(row) {
  return h(
    'article',
    { class: 'result-card error-card' },
    h('div', { class: 'result-head' },
      h('h3', null, scenarioName(row.scenario, row.index)),
      h('span', { class: 'badge error' }, t('errInvalid')),
    ),
    h('p', { class: 'warning' }, errorText(row.error)),
    h('button', { type: 'button', class: 'link-button', onclick: () => selectScenario(row.scenario.id) }, t('edit')),
  );
}

function saveScenario(row) {
  const result = row.result;
  if (!result || !result.schedule.length) {
    toast(t('nothingToTrack'));
    return;
  }
  if (!result.complete) {
    toast(t('errorSchedule'));
    return;
  }
  const presetNames = {
    pay3: t('presetPay3'),
    pay4: t('presetPay4'),
    month3: t('presetMonth3'),
    month6: t('presetMonth6'),
    month12: t('presetMonth12'),
    month24: t('presetMonth24'),
  };
  const name = state.compare.name.trim() || row.scenario.name.trim() || presetNames[row.scenario.preset] || scenarioName(row.scenario, row.index);
  try {
    const plan = createPlan({
      name,
      provider: '',
      currency: result.currency,
      source: 'calculated',
      schedule: result.schedule.map((payment) => ({ date: payment.date, amountMinor: payment.paymentMinor })),
    });
    state.plans = [plan, ...state.plans];
    savePlans();
    toast(t('planSavedDetail', { name: plan.name, n: paymentPhrase(result.schedule.length) }));
  } catch {
    toast(t('errorSchedule'));
  }
}

function shareResult(row) {
  const result = row.result;
  const paymentCount = result.scheduledCount + (result.downPaymentMinor > 0 ? 1 : 0);
  const summary = !result.complete
    ? t('shareIncomplete', {
        price: money(result.priceMinor, result.currency),
        total: money(result.totalRepaymentMinor, result.currency),
        shortfall: money(result.shortfallMinor, result.currency),
      })
    : result.effectiveRate.status === 'ok'
      ? t('shareScenario', {
          price: money(result.priceMinor, result.currency),
          n: paymentPhrase(paymentCount),
          total: money(result.totalRepaymentMinor, result.currency),
          extra: money(result.extraCostMinor, result.currency),
          rate: rateText(result.effectiveRate.rate),
        })
      : t('shareScenarioNoRate', {
          price: money(result.priceMinor, result.currency),
          n: paymentPhrase(paymentCount),
          total: money(result.totalRepaymentMinor, result.currency),
          extra: money(result.extraCostMinor, result.currency),
        });
  const body = h(
    'div',
    null,
    h('p', { class: 'mk-output share-text' }, summary),
    h('p', { class: 'mk-note' }, t('shareNote')),
    h('button', { type: 'button', class: 'mk-button block', onclick: async () => toast((await copyText(summary)) ? t('copied') : t('copyFailed')) }, t('copy')),
  );
  openSheet({ title: t('shareTitle'), cancel: t('close'), body });
}

function selectScenario(id) {
  state.compare.activeId = id;
  saveCompare();
  draw();
  document.querySelector('.scenario-editor')?.scrollIntoView({ block: 'start' });
}

function renderCompareResults(computed) {
  if (!compareResultsRoot) return;
  if (computed.empty) {
    render(compareResultsRoot, h('p', { class: 'mk-empty' }, h('strong', null, t('compareEmpty')), t('compareFootnote')));
  } else {
    const cash = h(
      'div',
      { class: 'cash-row' },
      h('div', null, h('span', { class: 'metric-label' }, t('cashOption')), h('strong', null, money(computed.priceMinor))),
      h('span', { class: 'badge quiet' }, t('noFinancingCost')),
    );
    render(
      compareResultsRoot,
      h('div', { class: 'section-heading' }, h('h2', null, t('results')), h('p', { class: 'mk-note' }, t('compareFootnote'))),
      cash,
      computed.rows.map((row) => (row.result ? resultCard(row, state.compare.activeId) : errorCard(row))),
    );
  }
  renderBeforeBuy(computed);
}

function beforeBuyData(computed) {
  const active = computed.rows.find((row) => row.scenario.id === state.compare.activeId && row.result)?.result;
  if (!active || !active.complete) return null;
  const currency = active.currency;
  const plans = state.plans.filter((plan) => !plan.archived && plan.currency === currency);
  if (!plans.length) return { currency, active, plans: [] };
  const existing = [];
  for (const plan of plans) {
    for (const payment of plan.schedule) {
      const left = Math.max(0, payment.amountMinor - (payment.paidAmountMinor || 0));
      if (left > 0) existing.push({ date: payment.date, amountMinor: left });
    }
  }
  const proposed = active.schedule
    .filter((row) => row.date >= state.today)
    .map((row) => ({ date: row.date, amountMinor: row.paymentMinor }));
  const horizon = addDays(state.today, 30);
  const inNext30 = (row) => row.date >= state.today && row.date <= horizon;
  const before30 = existing.filter(inNext30).reduce((total, row) => total + row.amountMinor, 0);
  const proposed30 = proposed.filter(inNext30).reduce((total, row) => total + row.amountMinor, 0);
  const monthRows = [];
  for (let index = 0; index < 12; index += 1) {
    const key = addMonthsToKey(monthKey(state.today), index);
    const start = `${key}-01`;
    const end = addMonthsToKey(key, 1) ? `${addMonthsToKey(key, 1)}-01` : null;
    const inMonth = (row) => row.date >= start && (!end || row.date < end);
    monthRows.push({
      key,
      existingMinor: existing.filter(inMonth).reduce((total, row) => total + row.amountMinor, 0),
      proposedMinor: proposed.filter(inMonth).reduce((total, row) => total + row.amountMinor, 0),
    });
  }
  const highest = monthRows.reduce((best, row) => {
    const total = row.existingMinor + row.proposedMinor;
    return !best || total > best.total ? { ...row, total } : best;
  }, null);
  const existingDates = new Set(existing.map((row) => row.date));
  const overlaps = [...new Set(proposed.filter((row) => existingDates.has(row.date)).map((row) => row.date))];
  return {
    currency,
    active,
    plans,
    before30,
    proposed30,
    after30: before30 + proposed30,
    increase: proposed30,
    monthRows,
    highest,
    overlaps,
  };
}

function renderBeforeBuy(computed) {
  if (!beforeBuyRoot) return;
  const data = beforeBuyData(computed);
  if (!data) {
    render(beforeBuyRoot, null);
    return;
  }
  if (!data.plans.length) {
    render(beforeBuyRoot,
      h('div', { class: 'before-buy-card' },
        h('h2', null, t('beforeBuy')),
        h('p', { class: 'mk-note' }, t('beforeBuyNoPlans')),
      ),
    );
    return;
  }
  const maxTotal = Math.max(1, ...data.monthRows.map((row) => row.existingMinor + row.proposedMinor));
  const width = (minor) => `${Math.max(0, (minor / maxTotal) * 100)}%`;
  const highestTotal = data.highest ? data.highest.existingMinor + data.highest.proposedMinor : 0;
  render(
    beforeBuyRoot,
    h('div', { class: 'section-heading' }, h('h2', null, t('beforeBuy'))),
    h('p', { class: 'mk-note before-buy-intro' }, t('beforeBuyIntro')),
    h(
      'div',
      { class: 'before-buy-card' },
      h(
        'div',
        { class: 'metric-grid three' },
        h('div', { class: 'metric' }, h('span', { class: 'metric-label' }, t('next30Before')), h('strong', null, money(data.before30, data.currency))),
        h('div', { class: 'metric' }, h('span', { class: 'metric-label' }, t('next30After')), h('strong', null, money(data.after30, data.currency))),
        h('div', { class: 'metric' }, h('span', { class: 'metric-label' }, t('next30Increase')), h('strong', { class: 'costly' }, signedMoney(data.increase, data.currency))),
      ),
      h(
        'div',
        { class: 'metric-grid two' },
        h('div', { class: 'metric' }, h('span', { class: 'metric-label' }, t('highestMonth')), h('strong', null, data.highest ? `${monthText(data.highest.key)} · ${money(highestTotal, data.currency)}` : '—')),
        h('div', { class: 'metric' }, h('span', { class: 'metric-label' }, t('overlaps')), h('strong', null, data.overlaps.length ? t(data.overlaps.length === 1 ? 'overlapsOne' : 'overlapsCount', { n: data.overlaps.length }) : t('overlapsNone'))),
      ),
      h('div', { class: 'legend-row' },
        h('span', null, h('i', { class: 'dot existing' }), t('existingCommitments')),
        h('span', null, h('i', { class: 'dot proposed' }), t('proposedCommitment')),
      ),
      h(
        'div',
        { class: 'commitment-bars' },
        data.monthRows.map((row) =>
          h(
            'div',
            { class: `commitment-row ${data.highest && row.key === data.highest.key ? 'highest' : ''}` },
            h('span', { class: 'commitment-month' }, monthText(row.key)),
            h(
              'span',
              { class: 'commitment-track' },
              h('span', { class: 'commitment-existing', style: `width:${width(row.existingMinor)}` }),
              h('span', { class: 'commitment-proposed', style: `width:${width(row.proposedMinor)}` }),
            ),
            h('span', { class: 'commitment-total' }, money(row.existingMinor + row.proposedMinor, data.currency)),
          ),
        ),
      ),
      data.overlaps.length
        ? h('div', { class: 'overlap-list' }, data.overlaps.slice(0, 6).map((date) => badge(dateText(date), 'today')))
        : h('p', { class: 'mk-note' }, t('overlapsNone')),
      h('p', { class: 'mk-note' }, t('beforeBuyCurrencyNote', { currency: data.currency })),
    ),
  );
}

function updateCompare() {
  const computed = computeCompare();
  renderCompareResults(computed);
}

function manualRowButton(scenario, row, index) {
  return h(
    'button',
    { type: 'button', class: 'mk-row mini-row', onclick: () => openManualRow(scenario, index) },
    h('span', { class: 'mk-row-main' },
      h('span', { class: 'mk-row-title' }, dateText(row.date)),
      h('span', { class: 'mk-row-detail' }, row.amount ? money(parseAmount(row.amount, digitsFor(state.compare.currency)), state.compare.currency) : '—'),
    ),
    h('span', { class: 'mk-row-value' }, `#${index + 1}`),
  );
}

async function openManualRow(scenario, index) {
  if (index < 0 && scenario.manualRows.length >= MAX_INSTALLMENTS) {
    toast(t('errCount'));
    return;
  }
  const existing = index >= 0 ? scenario.manualRows[index] : null;
  const digits = digitsFor(state.compare.currency);
  const date = h('input', { class: 'mk-input', type: 'date', value: existing ? existing.date : state.compare.purchaseDate, 'aria-label': t('manualDate') });
  const amount = h('input', { class: 'mk-input', type: 'text', inputmode: 'decimal', value: existing ? existing.amount : '', placeholder: '0', 'aria-label': t('manualAmount') });
  const error = h('p', { class: 'mk-error', role: 'alert' });
  const remove = existing
    ? h(
        'button',
        {
          type: 'button',
          class: 'mk-button danger block',
          onclick: (event) => {
            scenario.manualRows.splice(index, 1);
            saveCompare();
            event.target.closest('dialog').querySelector('.mk-sheet-header button').click();
            draw();
          },
        },
        t('delete'),
      )
    : null;
  const body = h(
    'div',
    null,
    h('label', { class: 'mk-field' }, h('span', null, t('manualDate')), date),
    h('label', { class: 'mk-field' }, h('span', null, t('manualAmount')), amount),
    error,
    remove,
  );
  const result = await openSheet({
    title: existing ? t('editPayment') : t('addManualPayment'),
    cancel: t('cancel'),
    confirm: t('save'),
    body,
    onConfirm: () => {
      if (!isValidISODate(date.value)) {
        error.textContent = t('errDate');
        return false;
      }
      if (date.value < state.compare.purchaseDate) {
        error.textContent = t('errDate');
        return false;
      }
      const parsed = parseAmount(amount.value, digits);
      if (!Number.isSafeInteger(parsed) || parsed <= 0) {
        error.textContent = t('errSchedule');
        return false;
      }
      return { date: date.value, amount: inputAmount(parsed, digits) };
    },
  });
  if (!result) return;
  if (existing) scenario.manualRows[index] = result;
  else scenario.manualRows.push(result);
  scenario.manualRows.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  saveCompare();
  draw();
}

function applyPreset(scenario, preset) {
  scenario.preset = preset;
  if (preset === 'custom') {
    saveCompare();
    draw();
    return;
  }
  const digits = digitsFor(state.compare.currency);
  const price = parseAmount(state.compare.price, digits);
  const structure = Number.isSafeInteger(price) && price > 0 ? presetStructure(preset, price, state.compare.purchaseDate) : null;
  if (structure) {
    scenario.frequency = structure.frequency;
    scenario.count = String(structure.count);
    scenario.firstPaymentDate = structure.firstPaymentDate;
    scenario.downPayment = inputAmount(structure.downPaymentMinor, digits);
  } else if (preset.startsWith('month')) {
    const months = { month3: 3, month6: 6, month12: 12, month24: 24 }[preset];
    scenario.frequency = 'monthly';
    scenario.count = String(months);
    scenario.firstPaymentDate = addMonthsAnchored(state.compare.purchaseDate, 1);
    scenario.downPayment = '';
  } else {
    scenario.preset = 'custom';
    saveCompare();
    draw();
    toast(t('errPrice'));
    return;
  }
  saveCompare();
  draw();
  toast(t('applyPresetNote'));
}

function scenarioEditor(compare, scenario, index) {
  const digits = digitsFor(compare.currency);
  const presetOptions = [
    ['pay3', t('presetPay3')],
    ['pay4', t('presetPay4')],
    ['month3', t('presetMonth3')],
    ['month6', t('presetMonth6')],
    ['month12', t('presetMonth12')],
    ['month24', t('presetMonth24')],
    ['custom', t('presetCustom')],
  ];
  const onField = (key, value, update = true) => {
    scenario[key] = value;
    saveCompare();
    if (update) updateCompare();
  };
  const remove = compare.scenarios.length > 1
    ? h('button', { type: 'button', class: 'link-button danger-link', onclick: () => {
        compare.scenarios = compare.scenarios.filter((row) => row.id !== scenario.id);
        if (compare.activeId === scenario.id) compare.activeId = compare.scenarios[0].id;
        saveCompare();
        draw();
      } }, t('removeScenario'))
    : null;
  return h(
    'section',
    { class: 'scenario-editor card', role: 'tabpanel', 'aria-label': scenarioName(scenario, index) },
    h('div', { class: 'scenario-editor-head' },
      h('div', null, h('h2', null, scenarioName(scenario, index))),
      remove,
    ),
    textField(t('scenarioName'), scenario.name, (value) => { scenario.name = value; saveCompare(); }, { placeholder: t('scenarioPlaceholder'), maxlength: '40', onchange: () => draw() }),
    h('div', { class: 'mk-field' },
      h('span', null, t('preset')),
      h('div', { class: 'mk-chips wrap', role: 'group', 'aria-label': t('preset') },
        presetOptions.map(([value, label]) => chip(label, scenario.preset === value, () => applyPreset(scenario, value))),
      ),
      h('p', { class: 'mk-note' }, t('presetNote')),
    ),
    h(
      'div',
      { class: 'form-grid' },
      selectField(t('frequency'), scenario.frequency, FREQUENCIES.map((value) => ({ value, label: t(value) })), (value) => { scenario.frequency = value; saveCompare(); draw(); }),
      numberField(t('installments'), scenario.count, (value) => onField('count', value), { help: `1–${MAX_INSTALLMENTS}` }),
      dateField(t('firstPaymentDate'), scenario.firstPaymentDate, (value) => onField('firstPaymentDate', value)),
      moneyField(t('downPayment'), scenario.downPayment, (value) => onField('downPayment', value), { placeholder: '0', help: t('downPaymentHelp') }),
    ),
    detailsBlock(
      t('feesInterest'),
      scenario.openFees,
      (open) => { scenario.openFees = open; saveCompare(); },
      h(
        'div',
        null,
        selectField(t('interestMode'), scenario.interestMode, INTEREST_MODES.map((value) => ({ value, label: t(value === 'none' ? 'modeNone' : value === 'amortized' ? 'modeAmortized' : 'modeFlat') })), (value) => {
          scenario.interestMode = value;
          if (value === 'none' && !scenario.manual) scenario.rate = '';
          saveCompare();
          draw();
        }, t('modeHelp')),
        h(
          'div',
          { class: 'form-grid' },
          moneyField(t('annualRate'), scenario.rate, (value) => onField('rate', value), {
            placeholder: '0',
            disabled: scenario.interestMode === 'none' && !scenario.manual,
            help: scenario.interestMode === 'none' && !scenario.manual ? t('modeNoneRateHelp') : t('annualRateHelp'),
          }),
          moneyField(t('percentFee'), scenario.percentFee, (value) => onField('percentFee', value), { placeholder: '0', help: t('percentFeeHelp') }),
          moneyField(t('upfrontFee'), scenario.upfrontFee, (value) => onField('upfrontFee', value), { placeholder: '0', help: t('upfrontFeeHelp') }),
          moneyField(t('financedFee'), scenario.financedFee, (value) => onField('financedFee', value), { placeholder: '0', help: t('financedFeeHelp') }),
          moneyField(t('recurringFee'), scenario.recurringFee, (value) => onField('recurringFee', value), { placeholder: '0', help: t('recurringFeeHelp') }),
        ),
        h('p', { class: 'mk-note' }, t('feesHelp')),
      ),
    ),
    detailsBlock(
      t('quotedAndManual'),
      scenario.openQuote,
      (open) => { scenario.openQuote = open; saveCompare(); },
      h(
        'div',
        null,
        !scenario.manual
          ? moneyField(t('quotedInstallment'), scenario.quoted, (value) => onField('quoted', value), { placeholder: '0', help: t('quotedHelp') })
          : h('p', { class: 'mk-note' }, t('manualOverridesQuote')),
        h(
          'label',
          { class: 'mk-toggle toggle-line' },
          h('span', null, t('manualSchedule')),
          h('input', { type: 'checkbox', checked: scenario.manual, onchange: (event) => {
            scenario.manual = event.target.checked;
            if (!scenario.manual && scenario.interestMode === 'none') scenario.rate = '';
            saveCompare();
            draw();
          } }),
        ),
        h('p', { class: 'mk-note' }, t('manualHelp')),
        scenario.manual
          ? h(
              'div',
              null,
              scenario.manualRows.length
                ? h('div', { class: 'mk-list mini-list' }, scenario.manualRows.map((row, rowIndex) => h('div', null, manualRowButton(scenario, row, rowIndex))))
                : h('p', { class: 'mk-note' }, t('manualEmpty')),
              h('button', { type: 'button', class: 'mk-button secondary block', disabled: scenario.manualRows.length >= MAX_INSTALLMENTS, onclick: () => openManualRow(scenario, -1) }, `＋ ${t('addManualPayment')}`),
            )
          : null,
      ),
    ),
  );
}

function compareView() {
  const compare = state.compare;
  const rows = compare.scenarios;
  compareResultsRoot = h('section', { class: 'compare-results', 'aria-live': 'polite' });
  beforeBuyRoot = h('section', { class: 'before-buy', 'aria-live': 'polite' });
  const view = [
    h('p', { class: 'intro-note' }, t('compareIntro')),
    h(
      'section',
      { class: 'purchase-card card' },
      h('div', { class: 'section-heading compact-heading' }, h('h2', null, t('purchase')), h('button', { type: 'button', class: 'link-button', onclick: loadExample }, t('example'))),
      textField(t('purchaseName'), compare.name, (value) => { compare.name = value; saveCompare(); }, { placeholder: t('purchaseNamePlaceholder'), maxlength: '60' }),
      moneyField(`${t('price')} · ${compare.currency}`, compare.price, (value) => {
        compare.price = value;
        saveCompare();
        updateCompare();
      }, { big: true, placeholder: '0' }),
      h(
        'div',
        { class: 'form-grid' },
        currencyField(compare.currency, (value) => { compare.currency = value; saveCompare(); draw(); }, t('currencyChangeNote')),
        dateField(t('purchaseDate'), compare.purchaseDate, (value) => {
          compare.purchaseDate = value;
          for (const scenario of compare.scenarios) {
            if (!isValidISODate(scenario.firstPaymentDate) || scenario.firstPaymentDate < value) scenario.firstPaymentDate = addMonthsAnchored(value, 1);
            scenario.manualRows = scenario.manualRows.filter((row) => row.date >= value);
          }
          saveCompare();
          draw();
        }),
      ),
      moneyField(t('priceAdjustment'), compare.adjustment, (value) => { compare.adjustment = value; saveCompare(); updateCompare(); }, { placeholder: '0', help: t('priceAdjustmentHelp') }),
    ),
    h('div', { class: 'scenario-tabs', role: 'tablist', 'aria-label': t('scenarios') },
      rows.map((scenario, index) => h('button', {
        type: 'button',
        role: 'tab',
        class: `scenario-tab ${scenario.id === compare.activeId ? 'active' : ''}`,
        'aria-selected': scenario.id === compare.activeId ? 'true' : 'false',
        onclick: () => selectScenario(scenario.id),
      }, `${scenarioLabel(index)}${scenario.name.trim() ? ` · ${scenario.name.trim()}` : ''}`)),
      rows.length < MAX_SCENARIOS
        ? h('button', { type: 'button', class: 'scenario-tab add', onclick: addScenario }, `＋ ${t('addScenario')}`)
        : null,
    ),
    scenarioEditor(compare, rows.find((row) => row.id === compare.activeId) || rows[0], rows.findIndex((row) => row.id === compare.activeId) === -1 ? 0 : rows.findIndex((row) => row.id === compare.activeId)),
    h('p', { class: 'mk-note cash-note' }, t('compareCashNote')),
    compareResultsRoot,
    beforeBuyRoot,
    h('div', { class: 'disclaimer-block' },
      h('p', { class: 'mk-note' }, t('assumptions')),
      h('p', { class: 'mk-note' }, t('rateAssumption')),
      h('p', { class: 'mk-note' }, t('disclaimerShort')),
      h('p', { class: 'mk-note' }, t('disclaimerRate')),
      h('p', { class: 'mk-note' }, t('disclaimerAdvice')),
    ),
  ];
  const computed = computeCompare();
  renderCompareResults(computed);
  return view;
}

function addScenario() {
  if (state.compare.scenarios.length >= MAX_SCENARIOS) {
    toast(t('scenarioLimit'));
    return;
  }
  const index = state.compare.scenarios.length;
  const scenario = scenarioDefaults(SCENARIO_IDS[index], index, state.compare.currency, state.compare.purchaseDate);
  state.compare.scenarios.push(scenario);
  state.compare.activeId = scenario.id;
  saveCompare();
  draw();
}

function loadExample() {
  const purchaseDate = todayISO();
  const currency = CURRENCIES.includes(host.currency) ? host.currency : settings.currency;
  const digits = digitsFor(currency);
  const priceText = digits === 0 ? '120000' : digits === 3 ? '1200' : '1200';
  const priceMinor = parseAmount(priceText, digits);
  state.compare = {
    name: '',
    price: priceText,
    currency,
    purchaseDate,
    adjustment: '',
    activeId: 'a',
    scenarios: [
      {
        ...scenarioDefaults('a', 0, currency, purchaseDate),
        name: t('presetPay4'),
        frequency: 'biweekly',
        count: '3',
        firstPaymentDate: addDays(purchaseDate, 14),
        downPayment: inputAmount(Math.round(priceMinor / 4), digits),
        preset: 'pay4',
      },
      {
        ...scenarioDefaults('b', 1, currency, purchaseDate),
        name: t('presetMonth6'),
        frequency: 'monthly',
        count: '6',
        firstPaymentDate: addMonthsAnchored(purchaseDate, 1),
        interestMode: 'amortized',
        rate: '19.99',
        preset: 'month6',
      },
    ],
  };
  state.compare.activeId = 'a';
  saveCompare();
  draw();
  toast(t('exampleLoaded'));
}

// MARK: - Track

function openPlan(id) {
  state.track.openPlanId = id;
  state.tab = 'track';
  prefs.set('payoff.tab', 'track');
  draw();
  window.scrollTo(0, 0);
}

function openDaySheet(date, currency) {
  const rows = paymentsOnDate(state.plans, date, currency);
  const body = rows.length
    ? h('div', { class: 'mk-list day-list' }, rows.map(({ plan, payment, remainingMinor }) =>
        h('div', { class: 'mk-row' },
          h('span', { class: 'mk-row-main' },
            h('span', { class: 'mk-row-title' }, plan.name),
            h('span', { class: 'mk-row-detail' }, `${plan.provider || planDisplaySource(plan)} · ${t('remaining')}`),
          ),
          h('span', { class: 'mk-row-value' }, money(remainingMinor, plan.currency)),
        ),
      ))
    : h('p', { class: 'mk-note' }, t('noPaymentsOnDay'));
  openSheet({ title: t('dayDetails', { date: dateText(date) }), cancel: t('close'), body });
}

function summaryCard(summary) {
  const next = summary.next;
  return h(
    'section',
    { class: 'currency-summary card' },
    h('div', { class: 'currency-summary-head' },
      h('h2', null, summary.currency),
    ),
    h('p', { class: 'metric-label' }, t('dueThisMonth')),
    h('output', { class: 'summary-amount' }, money(summary.thisMonthMinor, summary.currency)),
    h(
      'div',
      { class: 'metric-grid two' },
      h('div', { class: 'metric' }, h('span', { class: 'metric-label' }, t('dueNext30')), h('strong', null, money(summary.next30Minor, summary.currency))),
      h('div', { class: 'metric' }, h('span', { class: 'metric-label' }, t('overdue')), h('strong', { class: summary.overdueMinor > 0 ? 'costly' : '' }, money(summary.overdueMinor, summary.currency))),
      h('div', { class: 'metric' }, h('span', { class: 'metric-label' }, t('remainingScheduled')), h('strong', null, money(summary.remainingMinor, summary.currency))),
      h('div', { class: 'metric' }, h('span', { class: 'metric-label' }, t('activePlans')), h('strong', null, String(summary.activePlans))),
    ),
    next
      ? h(
          'div',
          { class: 'next-card' },
          h('div', null,
            h('span', { class: 'metric-label' }, t('nextPayment')),
            h('strong', null, `${dateText(next.date)} · ${money(next.amountMinor, summary.currency)}`),
            h('span', { class: 'mk-row-detail' }, `${next.name}${next.provider ? ` · ${next.provider}` : ''} · ${relativeDays(next.date)}`),
          ),
          h('button', { type: 'button', class: 'mk-button secondary compact-button', onclick: () => openPlan(next.planId) }, t('planDetail')),
        )
      : h('p', { class: 'mk-note' }, t('noNextPayment')),
  );
}

function calendarView() {
  const currencies = [...new Set(state.plans.filter((plan) => !plan.archived).map((plan) => plan.currency))];
  if (!currencies.length) currencies.push(settings.currency);
  let currency = state.track.calendarCurrency;
  if (!currencies.includes(currency)) currency = currencies[0];
  state.track.calendarCurrency = currency;
  let key = state.track.calendarKey;
  if (!key) key = monthKey(state.today);
  const grid = monthGrid(key, locale, state.today);
  const totals = calendarTotals(state.plans, key, currency, state.today);
  const weekdays = weekdayLabels(locale, weekStart(locale), 'narrow');
  return h(
    'section',
    { class: 'calendar-section' },
    h('div', { class: 'section-heading calendar-heading' },
      h('h2', null, t('calendar')),
      h('div', { class: 'calendar-nav' },
        h('button', { type: 'button', class: 'icon-button small', 'aria-label': t('previous'), onclick: () => { state.track.calendarKey = addMonthsToKey(key, -1); draw(); } }, '‹'),
        h('strong', null, monthText(key)),
        h('button', { type: 'button', class: 'icon-button small', 'aria-label': t('next'), onclick: () => { state.track.calendarKey = addMonthsToKey(key, 1); draw(); } }, '›'),
        h('button', { type: 'button', class: 'link-button', onclick: () => { state.track.calendarKey = monthKey(state.today); draw(); } }, t('today')),
      ),
    ),
    currencies.length > 1
      ? h('div', { class: 'mk-chips wrap calendar-currency', role: 'group', 'aria-label': t('calendarCurrency') },
          currencies.map((code) => chip(code, code === currency, () => { state.track.calendarCurrency = code; draw(); })),
        )
      : null,
    h('div', { class: 'calendar card' },
      h('div', { class: 'calendar-grid weekday-row' }, weekdays.map((label) => h('span', { class: 'calendar-weekday' }, label))),
      h('div', { class: 'calendar-grid' }, grid.cells.map((cell) => {
        const day = totals.get(cell.date);
        const has = day && day.count > 0;
        const classes = ['calendar-day', cell.inMonth ? '' : 'outside', cell.today ? 'today' : '', day?.overdue ? 'overdue' : '', has ? 'has-payment' : ''].join(' ');
        const content = [
          h('span', { class: 'day-num' }, String(cell.day)),
          has ? h('span', { class: 'day-amount' }, compactMoney(day.totalMinor, currency)) : null,
          day && day.count > 1 ? h('span', { class: 'collision-badge' }, String(day.count)) : null,
        ];
        const label = `${dateText(cell.date)}${has ? ` · ${money(day.totalMinor, currency)} · ${t('collisionCount', { n: day.count })}` : ''}`;
        return has
          ? h('button', { type: 'button', class: classes, 'aria-label': label, 'data-date': cell.date, onclick: () => openDaySheet(cell.date, currency) }, content)
          : h('div', { class: classes, 'aria-label': label, 'data-date': cell.date }, content);
      })),
    ),
    h('div', { class: 'legend-row calendar-legend' },
      h('span', null, h('i', { class: 'dot due' }), t('calendarLegendDue')),
      h('span', null, h('i', { class: 'dot overdue' }), t('calendarLegendOverdue')),
      h('span', null, h('i', { class: 'dot collision' }), t('calendarLegendCollision')),
      h('span', { class: 'mk-note' }, currency),
    ),
    !totals.size ? h('p', { class: 'mk-note' }, t('calendarEmptyMonth')) : null,
  );
}

function upcomingView() {
  const rows = upcomingPayments(state.plans, state.today, 8);
  return h(
    'section',
    { class: 'mk-section' },
    h('h2', null, t('upcoming')),
    rows.length
      ? h('div', { class: 'mk-list upcoming-list' }, rows.map((row) =>
          h('button', { type: 'button', class: 'mk-row upcoming-row', onclick: () => openPlan(row.planId) },
            h('span', { class: 'upcoming-date' }, dateText(row.date)),
            h('span', { class: 'mk-row-main' },
              h('span', { class: 'mk-row-title' }, row.name),
              h('span', { class: 'mk-row-detail' }, `${row.provider || t('plan')} · ${relativeDays(row.date)}`),
            ),
            h('span', { class: 'upcoming-amount' }, money(row.amountMinor, row.currency)),
            statusBadge(row.status),
          ),
        ))
      : h('p', { class: 'mk-note' }, t('noUpcoming')),
  );
}

function commitmentsView() {
  const currencies = [...new Set(state.plans.filter((plan) => !plan.archived).map((plan) => plan.currency))];
  if (!currencies.length) currencies.push(settings.currency);
  const currency = currencies.includes(state.track.calendarCurrency) ? state.track.calendarCurrency : currencies[0];
  const rows = monthlyCommitments(state.plans, monthKey(state.today), 12, currency);
  const max = Math.max(1, ...rows.map((row) => row.totalMinor));
  const any = rows.some((row) => row.totalMinor > 0);
  const highest = rows.reduce((best, row) => (!best || row.totalMinor > best.totalMinor ? row : best), null);
  return h(
    'section',
    { class: 'mk-section' },
    h('h2', null, `${t('next12Months')} · ${currency}`),
    any
      ? h('div', { class: 'mk-card commitments' }, rows.map((row) =>
          h('div', { class: `commitment-row ${highest && row.key === highest.key ? 'highest' : ''}` },
            h('span', { class: 'commitment-month' }, monthText(row.key)),
            h('span', { class: 'commitment-track single' },
              h('span', { class: 'commitment-existing', style: `width:${(row.totalMinor / max) * 100}%` }),
            ),
            h('span', { class: 'commitment-total' }, money(row.totalMinor, currency)),
          ),
        ))
      : h('p', { class: 'mk-note' }, t('noCommitments')),
  );
}

function planRow(plan) {
  const stats = planStats(plan, state.today);
  const next = stats.next;
  return h(
    'button',
    { type: 'button', class: 'mk-row plan-row', onclick: () => openPlan(plan.id), 'data-plan': plan.id },
    h('span', { class: 'mk-row-main' },
      h('span', { class: 'plan-title-line' },
        h('span', { class: 'mk-row-title' }, plan.name),
        stats.complete ? badge(t('completed'), 'paid') : null,
      ),
      h('span', { class: 'mk-row-detail' }, `${plan.provider || planDisplaySource(plan)} · ${t('progress', { paid: money(stats.paidMinor, plan.currency), total: money(stats.scheduledMinor, plan.currency) })}`),
      progressBar(plan),
      next ? h('span', { class: 'mk-row-detail' }, `${dateText(next.date)} · ${relativeDays(next.date)}`) : h('span', { class: 'mk-row-detail' }, t('allPaid')),
    ),
    h('span', { class: 'plan-row-amount' }, h('strong', null, money(stats.remainingMinor, plan.currency)), h('span', { class: 'mk-row-detail' }, t('remaining'))),
  );
}

function plansView() {
  const active = state.plans.filter((plan) => !plan.archived).sort((a, b) => {
    const an = planStats(a, state.today).next?.date || '9999-12-31';
    const bn = planStats(b, state.today).next?.date || '9999-12-31';
    return an < bn ? -1 : an > bn ? 1 : a.name.localeCompare(b.name);
  });
  const archived = state.plans.filter((plan) => plan.archived);
  return h(
    'section',
    { class: 'mk-section plans-section' },
    h('div', { class: 'section-heading' }, h('h2', null, t('plans')), h('button', { type: 'button', class: 'link-button', onclick: () => openPlanForm(null) }, `＋ ${t('addPlan')}`)),
    active.length
      ? h('div', { class: 'mk-list plan-list' }, active.map(planRow))
      : h('p', { class: 'mk-note' }, t('trackEmptyBody')),
    archived.length
      ? h('details', { class: 'disclosure archived' },
          h('summary', null, `${t('archivedPlans')} · ${archived.length}`),
          h('div', { class: 'mk-list plan-list' }, archived.map(planRow)),
        )
      : null,
    h('p', { class: 'mk-note provider-note' }, t('providerNote')),
  );
}

function trackView() {
  if (state.track.openPlanId) {
    const plan = state.plans.find((row) => row.id === state.track.openPlanId);
    if (plan) return planDetailView(plan);
    state.track.openPlanId = null;
  }
  if (!state.plans.length) {
    return [
      h('div', { class: 'mk-empty track-empty' },
        h('strong', null, t('trackEmptyTitle')),
        h('span', null, t('trackEmptyBody')),
        h('div', { class: 'empty-actions' },
          h('button', { type: 'button', class: 'mk-button', onclick: () => openPlanForm(null) }, t('addFirstPlan')),
          h('button', { type: 'button', class: 'mk-button secondary', onclick: () => switchTab('compare') }, t('comparePurchase')),
        ),
      ),
    ];
  }
  const summaries = summariesByCurrency(state.plans, state.today);
  return [
    h('div', { class: 'mk-actions' },
      h('button', { type: 'button', class: 'mk-button', onclick: () => openPlanForm(null) }, `＋ ${t('addPlan')}`),
      h('button', { type: 'button', class: 'mk-button secondary', onclick: () => switchTab('compare') }, t('comparePurchase')),
    ),
    summaries.length
      ? h('div', { class: 'summary-stack' }, summaries.map(summaryCard))
      : h('p', { class: 'mk-note' }, t('allPlansComplete')),
    h('p', { class: 'mk-note boundary-note' }, t('monthBoundaryNote')),
    calendarView(),
    upcomingView(),
    commitmentsView(),
    plansView(),
    h('p', { class: 'mk-note' }, t('overdueNote')),
  ];
}

function paymentRow(plan, payment) {
  const status = paymentStatus(payment, state.today);
  const paidAmount = Math.min(payment.paidAmountMinor || 0, payment.amountMinor);
  const left = payment.amountMinor - paidAmount;
  const actions = [];
  if (status.kind === 'paid' || status.kind === 'partial') {
    actions.push(h('button', { type: 'button', class: 'mini-button secondary', onclick: () => undoRecordedPayment(plan, payment) }, t('undoPaid')));
  }
  if (status.kind !== 'paid') {
    actions.push(h('button', { type: 'button', class: 'mini-button', onclick: () => openPaymentForm(plan, payment) }, t('markPaid')));
  }
  if (status.kind !== 'paid' && (payment.paidAmountMinor || 0) === 0 && payment.date >= state.today) {
    actions.push(h('button', { type: 'button', class: 'mini-button secondary', onclick: () => openEditPaymentForm(plan, payment) }, t('edit')));
  }
  return h(
    'div',
    { class: `payment-row ${status.kind}` },
    h('div', { class: 'payment-main' },
      h('div', { class: 'payment-date-line' },
        h('span', { class: 'payment-date' }, dateText(payment.date)),
        statusBadge(status),
        status.kind === 'partial' && status.overdue ? badge(t('overdue'), 'overdue') : null,
        payment.edited ? badge(t('edited'), 'quiet') : null,
      ),
      status.kind === 'paid' || status.kind === 'partial'
        ? h('span', { class: 'mk-row-detail' }, t('paidOn', { amount: money(paidAmount, plan.currency), date: payment.paidDate ? dateText(payment.paidDate) : '—' }))
        : h('span', { class: 'mk-row-detail' }, relativeDays(payment.date)),
      Array.isArray(payment.payments) && payment.payments.length > 1
        ? h('span', { class: 'mk-row-detail' }, t('paymentCount', { n: payment.payments.length }))
        : null,
      status.kind === 'partial' ? h('span', { class: 'mk-row-detail' }, `${t('remaining')} ${money(left, plan.currency)}`) : null,
    ),
    h('div', { class: 'payment-side' },
      h('strong', { class: 'payment-amount' }, money(status.kind === 'paid' ? payment.amountMinor : left, plan.currency)),
      h('div', { class: 'payment-actions' }, actions),
    ),
  );
}

function planDetailView(plan) {
  const stats = planStats(plan, state.today);
  const next = stats.next;
  return [
    h('button', { type: 'button', class: 'back-button', onclick: () => { state.track.openPlanId = null; draw(); } }, `‹ ${t('back')}`),
    h(
      'section',
      { class: 'plan-hero card' },
      h('div', { class: 'plan-hero-head' },
        h('div', null, h('span', { class: 'eyebrow' }, planDisplaySource(plan)), h('h2', null, plan.name)),
        stats.complete ? badge(t('completed'), 'paid') : badge(plan.currency, 'quiet'),
      ),
      h('p', { class: 'metric-label' }, t('remaining')),
      h('output', { class: 'summary-amount' }, money(stats.remainingMinor, plan.currency)),
      progressBar(plan),
      h('div', { class: 'metric-grid three' },
        h('div', { class: 'metric' }, h('span', { class: 'metric-label' }, t('totalScheduled')), h('strong', null, money(stats.scheduledMinor, plan.currency))),
        h('div', { class: 'metric' }, h('span', { class: 'metric-label' }, t('paidSoFar')), h('strong', null, money(stats.paidMinor, plan.currency))),
        h('div', { class: 'metric' }, h('span', { class: 'metric-label' }, t('installmentsLeft')), h('strong', null, String(stats.unpaidCount))),
      ),
      next
        ? h('div', { class: 'next-card' },
            h('div', null, h('span', { class: 'metric-label' }, t('nextPayment')), h('strong', null, `${dateText(next.date)} · ${money(stats.nextStatus.remainingMinor, plan.currency)}`), h('span', { class: 'mk-row-detail' }, relativeDays(next.date))),
            h('button', { type: 'button', class: 'mk-button compact-button', onclick: () => openPaymentForm(plan, next) }, t('markPaid')),
          )
        : h('p', { class: 'mk-note' }, t('planPaidAll')),
      h('p', { class: 'mk-note' }, t('planCurrencyNote', { currency: plan.currency })),
    ),
    h(
      'section',
      { class: 'mk-section' },
      h('div', { class: 'section-heading' }, h('h2', null, t('schedule')), h('span', { class: 'badge quiet' }, plan.source === 'calculated' ? t('scheduleEstimated') : t('scheduleManual'))),
      h('p', { class: 'mk-note' }, t('planScheduleNote')),
      h('div', { class: 'payment-list' }, plan.schedule.slice().sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0)).map((payment) => paymentRow(plan, payment))),
    ),
    h('div', { class: 'mk-actions plan-actions' },
      h('button', { type: 'button', class: 'mk-button secondary', onclick: () => openPlanMeta(plan) }, t('editPlanDetails')),
      plan.archived
        ? h('button', { type: 'button', class: 'mk-button', onclick: () => restoreArchivedPlan(plan) }, t('restore'))
        : h('button', { type: 'button', class: 'mk-button secondary', onclick: () => archiveTrackedPlan(plan) }, t('archive')),
      h('button', { type: 'button', class: 'mk-button danger', onclick: () => deleteTrackedPlan(plan) }, t('deletePlan')),
    ),
    h('p', { class: 'mk-note' }, t('planArchiveHint')),
  ];
}

async function openPlanForm() {
  const currency = settings.currency;
  const digits = digitsFor(currency);
  const name = h('input', { class: 'mk-input', type: 'text', maxlength: '80', placeholder: t('purchaseNamePlaceholder'), 'aria-label': t('purchaseName') });
  const provider = h('input', { class: 'mk-input', type: 'text', maxlength: '40', list: 'payoff-provider-list', placeholder: t('providerOptional'), 'aria-label': t('providerOptional') });
  const currencySelect = h('select', { class: 'mk-select', 'aria-label': t('currency') }, currencyOptions(currency));
  const remaining = h('input', { class: 'mk-input', type: 'text', inputmode: 'decimal', placeholder: '0', 'aria-label': t('remainingAmount') });
  const count = h('input', { class: 'mk-input', type: 'text', inputmode: 'numeric', value: '4', 'aria-label': t('unpaidInstallments') });
  const installment = h('input', { class: 'mk-input', type: 'text', inputmode: 'decimal', placeholder: t('installmentAmountOptional'), 'aria-label': t('installmentAmountOptional') });
  const firstDate = h('input', { class: 'mk-input', type: 'date', value: addMonthsAnchored(state.today, 1), 'aria-label': t('nextPaymentDate') });
  const frequency = h('select', { class: 'mk-select', 'aria-label': t('frequency') }, FREQUENCIES.map((value) => h('option', { value, selected: value === 'monthly' }, t(value))));
  const error = h('p', { class: 'mk-error', role: 'alert' });
  const preview = h('div', { class: 'plan-preview' });
  const updatePreview = () => {
    const code = currencySelect.value;
    const d = digitsFor(code);
    const remainingMinor = parseAmount(remaining.value, d);
    const countValue = parseInteger(count.value);
    const installmentMinor = String(installment.value).trim() ? parseAmount(installment.value, d) : null;
    if (!Number.isSafeInteger(remainingMinor) || remainingMinor <= 0 || !Number.isInteger(countValue) || countValue < 1 || countValue > MAX_INSTALLMENTS || !isValidISODate(firstDate.value)) {
      render(preview, null);
      return;
    }
    try {
      const rows = buildPlanSchedule({ remainingMinor, count: countValue, installmentMinor, firstDate: firstDate.value, frequency: frequency.value });
      render(preview,
        h('p', { class: 'metric-label' }, t('planPreview')),
        h('p', { class: 'mk-note' }, t('planReconciles')),
        h('div', { class: 'preview-rows' }, rows.slice(0, 4).map((row) => h('div', { class: 'preview-row' }, h('span', null, dateText(row.date)), h('strong', null, money(row.amountMinor, code))))),
        rows.length > 4 ? h('p', { class: 'mk-note' }, `+${rows.length - 4}`) : null,
      );
    } catch {
      render(preview, null);
    }
  };
  for (const input of [remaining, count, installment, firstDate]) input.addEventListener('input', updatePreview);
  for (const select of [currencySelect, frequency]) select.addEventListener('change', updatePreview);
  currencySelect.addEventListener('change', () => {
    // A typed number is not converted; clear it so the new currency is explicit.
    remaining.value = '';
    installment.value = '';
    updatePreview();
  });
  updatePreview();
  const body = h(
    'div',
    null,
    h('label', { class: 'mk-field' }, h('span', null, t('purchaseName')), name),
    h('label', { class: 'mk-field' }, h('span', null, t('providerOptional')), provider),
    h('p', { class: 'mk-note field-help' }, t('providerLabelNote')),
    h('datalist', { id: 'payoff-provider-list' }, PROVIDER_SUGGESTIONS.map((value) => h('option', { value }))),
    h('div', { class: 'form-grid' },
      h('label', { class: 'mk-field' }, h('span', null, t('currency')), currencySelect),
      h('label', { class: 'mk-field' }, h('span', null, t('remainingAmount')), remaining),
      h('label', { class: 'mk-field' }, h('span', null, t('unpaidInstallments')), count),
      h('label', { class: 'mk-field' }, h('span', null, t('installmentAmountOptional')), installment),
      h('label', { class: 'mk-field' }, h('span', null, t('nextPaymentDate')), firstDate),
      h('label', { class: 'mk-field' }, h('span', null, t('frequency')), frequency),
    ),
    preview,
    h('p', { class: 'mk-note' }, t('planReconciles')),
    error,
  );
  const result = await openSheet({
    title: t('addPlan'),
    cancel: t('cancel'),
    confirm: t('save'),
    body,
    onConfirm: () => {
      const code = currencySelect.value;
      const d = digitsFor(code);
      const remainingMinor = parseAmount(remaining.value, d);
      const countValue = parseInteger(count.value);
      const installmentMinor = String(installment.value).trim() ? parseAmount(installment.value, d) : null;
      if (!name.value.trim()) { error.textContent = t('planNameRequired'); return false; }
      if (!Number.isSafeInteger(remainingMinor) || remainingMinor <= 0) { error.textContent = t('planAmountRequired'); return false; }
      if (!Number.isInteger(countValue) || countValue < 1 || countValue > MAX_INSTALLMENTS) { error.textContent = t('planCountRange'); return false; }
      if (!isValidISODate(firstDate.value)) { error.textContent = t('errDate'); return false; }
      if (installmentMinor !== null && (!Number.isSafeInteger(installmentMinor) || installmentMinor <= 0)) { error.textContent = t('errorAmount'); return false; }
      return {
        name: name.value.trim(),
        provider: provider.value.trim(),
        currency: code,
        remainingMinor,
        count: countValue,
        installmentMinor,
        firstDate: firstDate.value,
        frequency: frequency.value,
      };
    },
  });
  if (!result) return;
  try {
    const plan = createPlan({ ...result, source: 'manual' });
    state.plans = [plan, ...state.plans];
    savePlans();
    toast(t('planAdded'));
    draw();
  } catch {
    toast(t('errorSchedule'));
  }
}

async function openPlanMeta(plan) {
  const name = h('input', { class: 'mk-input', type: 'text', maxlength: '80', value: plan.name, 'aria-label': t('purchaseName') });
  const provider = h('input', { class: 'mk-input', type: 'text', maxlength: '40', list: 'payoff-provider-list', value: plan.provider, 'aria-label': t('providerOptional') });
  const error = h('p', { class: 'mk-error', role: 'alert' });
  const result = await openSheet({
    title: t('edit'),
    cancel: t('cancel'),
    confirm: t('save'),
    body: h('div', null,
      h('label', { class: 'mk-field' }, h('span', null, t('purchaseName')), name),
      h('label', { class: 'mk-field' }, h('span', null, t('providerOptional')), provider),
      h('datalist', { id: 'payoff-provider-list' }, PROVIDER_SUGGESTIONS.map((value) => h('option', { value }))),
      error,
    ),
    onConfirm: () => {
      if (!name.value.trim()) { error.textContent = t('planNameRequired'); return false; }
      return { name: name.value.trim(), provider: provider.value.trim() };
    },
  });
  if (!result) return;
  state.plans = state.plans.map((row) => (row.id === plan.id ? { ...row, ...result } : row));
  savePlans();
  toast(t('planUpdated'));
  draw();
}

async function openPaymentForm(plan, payment) {
  const left = payment.amountMinor - Math.min(payment.paidAmountMinor || 0, payment.amountMinor);
  const date = h('input', { class: 'mk-input', type: 'date', value: state.today, 'aria-label': t('paymentDate') });
  const amount = h('input', { class: 'mk-input', type: 'text', inputmode: 'decimal', value: inputAmount(left, digitsFor(plan.currency)), 'aria-label': t('paymentAmount') });
  const error = h('p', { class: 'mk-error', role: 'alert' });
  const result = await openSheet({
    title: t('markPaidTitle'),
    cancel: t('cancel'),
    confirm: t('savePayment'),
    body: h('div', null,
      h('label', { class: 'mk-field' }, h('span', null, t('paymentDate')), date),
      h('label', { class: 'mk-field' }, h('span', null, t('paymentAmount')), amount),
      h('p', { class: 'mk-note' }, `${t('remaining')}: ${money(left, plan.currency)}`),
      error,
    ),
    onConfirm: () => {
      const parsed = parseAmount(amount.value, digitsFor(plan.currency));
      if (!isValidISODate(date.value)) { error.textContent = t('errDate'); return false; }
      if (!Number.isSafeInteger(parsed) || parsed <= 0) { error.textContent = t('amountTooLow'); return false; }
      if (parsed > left) { error.textContent = t('amountTooHigh'); return false; }
      return { dateISO: date.value, amountMinor: parsed };
    },
  });
  if (!result) return;
  try {
    const updated = markPaymentPaid(plan, payment.id, result);
    state.plans = state.plans.map((row) => (row.id === plan.id ? updated : row));
    savePlans();
    toast(t('paymentRecorded'));
    draw();
  } catch {
    toast(t('errorPayment'));
  }
}

async function openEditPaymentForm(plan, payment) {
  const date = h('input', { class: 'mk-input', type: 'date', value: payment.date, 'aria-label': t('paymentDate') });
  const amount = h('input', { class: 'mk-input', type: 'text', inputmode: 'decimal', value: inputAmount(payment.amountMinor, digitsFor(plan.currency)), 'aria-label': t('paymentAmount') });
  const error = h('p', { class: 'mk-error', role: 'alert' });
  const result = await openSheet({
    title: t('editPayment'),
    cancel: t('cancel'),
    confirm: t('save'),
    body: h('div', null,
      h('p', { class: 'mk-note' }, t('editPaymentHelp')),
      h('label', { class: 'mk-field' }, h('span', null, t('paymentDate')), date),
      h('label', { class: 'mk-field' }, h('span', null, t('paymentAmount')), amount),
      error,
    ),
    onConfirm: () => {
      const parsed = parseAmount(amount.value, digitsFor(plan.currency));
      if (!isValidISODate(date.value)) { error.textContent = t('errDate'); return false; }
      if (!Number.isSafeInteger(parsed) || parsed <= 0) { error.textContent = t('amountTooLow'); return false; }
      return { dateISO: date.value, amountMinor: parsed };
    },
  });
  if (!result) return;
  try {
    const updated = editPayment(plan, payment.id, result);
    state.plans = state.plans.map((row) => (row.id === plan.id ? updated : row));
    savePlans();
    toast(t('planUpdated'));
    draw();
  } catch {
    toast(t('errorPayment'));
  }
}

function undoRecordedPayment(plan, payment) {
  if (!window.confirm(t('undoConfirm'))) return;
  try {
    const updated = undoPayment(plan, payment.id);
    state.plans = state.plans.map((row) => (row.id === plan.id ? updated : row));
    savePlans();
    toast(t('paymentUndone'));
    draw();
  } catch {
    toast(t('errorPayment'));
  }
}

function archiveTrackedPlan(plan) {
  const updated = archivePlan(plan);
  state.plans = state.plans.map((row) => (row.id === plan.id ? updated : row));
  state.track.openPlanId = null;
  savePlans();
  toast(t('planArchived'));
  draw();
}

function restoreArchivedPlan(plan) {
  const updated = restorePlan(plan);
  state.plans = state.plans.map((row) => (row.id === plan.id ? updated : row));
  state.track.openPlanId = null;
  savePlans();
  toast(t('planRestored'));
  draw();
}

function deleteTrackedPlan(plan) {
  if (!window.confirm(t('deletePlanConfirm', { name: plan.name }))) return;
  state.plans = state.plans.filter((row) => row.id !== plan.id);
  state.track.openPlanId = null;
  savePlans();
  toast(t('planDeleted'));
  draw();
}

// MARK: - Pay off

let debtResultsRoot = null;
let debtErrors = { extra: null, oneTime: null };

function debtsForCurrency(currency) {
  return state.debts.filter((debt) => debt.currency === currency);
}

function debtCurrencyList() {
  const currencies = [...new Set(state.debts.map((debt) => debt.currency))];
  if (!currencies.length) currencies.push(settings.currency);
  if (!currencies.includes(state.simulation.currency)) currencies.push(state.simulation.currency);
  return currencies;
}

function debtRow(debt) {
  return h(
    'button',
    { type: 'button', class: 'mk-row debt-row', onclick: () => openDebtForm(debt) },
    h('span', { class: 'mk-row-main' },
      h('span', { class: 'mk-row-title' }, debt.name),
      h('span', { class: 'mk-row-detail' }, `${debt.currency} · ${percentText(debt.aprPct / 100)} APR · ${t('debtMinimum')} ${money(debt.minPaymentMinor, debt.currency)}`),
    ),
    h('span', { class: 'debt-balance' }, h('strong', null, money(debt.balanceMinor, debt.currency)), h('span', { class: 'mk-row-detail' }, t('balance'))),
  );
}

function simulationCard() {
  const currency = state.simulation.currency;
  const debts = debtsForCurrency(currency);
  const isMinimum = state.simulation.strategy === 'minimum';
  const totalBalance = debts.reduce((total, debt) => total + debt.balanceMinor, 0);
  const totalMinimum = debts.reduce((total, debt) => total + debt.minPaymentMinor, 0);
  const digits = digitsFor(currency);
  const maxExtraMinor = Math.max(totalBalance, totalMinimum * 24, 10 ** digits * 1000);
  const maxExtraMajor = Math.ceil(fromMinor(maxExtraMinor, digits));
  const extraValue = parseAmount(state.simulation.extra, digits);
  const extraMajor = Number.isSafeInteger(extraValue) && extraValue > 0 ? Math.min(maxExtraMajor, Math.floor(fromMinor(extraValue, digits))) : 0;
  const extraSlider = h('input', { class: 'range-input', type: 'range', min: '0', max: String(maxExtraMajor), step: '1', value: String(extraMajor), 'aria-label': t('extraSlider'), disabled: isMinimum });
  const extraInput = h('input', { class: 'mk-input amount-input', type: 'text', inputmode: 'decimal', value: state.simulation.extra, placeholder: '0', 'aria-label': t('exactAmount'), disabled: isMinimum });
  const oneTimeInput = h('input', { class: 'mk-input', type: 'text', inputmode: 'decimal', value: state.simulation.oneTime, placeholder: '0', 'aria-label': t('oneTimeExtra'), disabled: isMinimum });
  debtErrors = { extra: h('p', { class: 'mk-error' }), oneTime: h('p', { class: 'mk-error' }) };
  const update = () => updateDebtResults();
  extraSlider.addEventListener('input', () => {
    state.simulation.extra = extraSlider.value;
    extraInput.value = extraSlider.value;
    saveSimulation();
    update();
  });
  extraInput.addEventListener('input', () => {
    state.simulation.extra = extraInput.value;
    const parsed = parseAmount(extraInput.value, digits);
    if (Number.isSafeInteger(parsed) && parsed > 0) extraSlider.value = String(Math.min(maxExtraMajor, Math.floor(fromMinor(parsed, digits))));
    saveSimulation();
    update();
  });
  oneTimeInput.addEventListener('input', () => {
    state.simulation.oneTime = oneTimeInput.value;
    saveSimulation();
    update();
  });
  return h(
    'section',
    { class: 'simulation-card card' },
    h('div', { class: 'section-heading compact-heading' }, h('h2', null, t('simulation')), h('span', { class: 'badge quiet' }, debts.length === 1 ? t('debtCountOne') : t('debtCount', { n: debts.length }))),
    h('div', { class: 'form-grid' },
      selectField(t('simulationCurrency'), currency, debtCurrencyList().map((code) => ({ value: code, label: `${code} · ${currencyName(code)}` })), (value) => {
        state.simulation.currency = value;
        saveSimulation();
        draw();
      }),
      dateField(t('startDate'), state.simulation.startDate, (value) => {
        state.simulation.startDate = value;
        saveSimulation();
        update();
      }, { help: t('startDateHelp') }),
    ),
    h('div', { class: 'mk-field' },
      h('span', null, t('strategy')),
      segments(
        [
          { id: 'minimum', label: t('minimumOnly') },
          { id: 'snowball', label: t('snowball') },
          { id: 'avalanche', label: t('avalanche') },
        ],
        state.simulation.strategy,
        (value) => { state.simulation.strategy = value; saveSimulation(); draw(); },
        t('strategy'),
      ),
      h('p', { class: 'mk-note' }, state.simulation.strategy === 'minimum' ? t('minimumHelp') : state.simulation.strategy === 'snowball' ? t('snowballHelp') : t('avalancheHelp')),
      h('p', { class: 'mk-note' }, t('strategyHelp')),
      isMinimum ? h('p', { class: 'warning' }, t('minimumIgnoresExtra')) : null,
    ),
    h('div', { class: 'mk-field' },
      h('span', null, `${t('extraMonthly')} · ${currency}`),
      h('div', { class: 'slider-row' },
        extraSlider,
        extraInput,
      ),
      debtErrors.extra,
      h('p', { class: 'mk-note' }, t('extraNote')),
    ),
    h('label', { class: 'mk-field' }, h('span', null, t('oneTimeExtra')), oneTimeInput, debtErrors.oneTime, h('p', { class: 'mk-note' }, t('oneTimeHelp'))),
    h('p', { class: 'mk-note' }, t('debtCurrencyNote')),
  );
}

function projectionSeries(result) {
  return result.projection.map((row) => ({ x: row.month, y: row.totalBalanceMinor, date: row.date }));
}

function chartSvg(selected, baseline) {
  const selectedPoints = projectionSeries(selected);
  const baselinePoints = baseline.status === 'ok' ? projectionSeries(baseline) : [];
  const maxX = Math.max(1, ...selectedPoints.map((point) => point.x), ...baselinePoints.map((point) => point.x));
  const maxY = Math.max(1, ...selectedPoints.map((point) => point.y), ...baselinePoints.map((point) => point.y));
  const width = 320;
  const height = 150;
  const pad = 10;
  const x = (value) => pad + (value / maxX) * (width - pad * 2);
  const y = (value) => height - pad - (value / maxY) * (height - pad * 2);
  const path = (points) => points.map((point, index) => `${index ? 'L' : 'M'}${x(point.x).toFixed(1)} ${y(point.y).toFixed(1)}`).join(' ');
  const selectedPath = path(selectedPoints);
  const allPoints = baselinePoints.length ? selectedPoints.concat(baselinePoints) : selectedPoints;
  const endDate = allPoints.reduce((latest, point) => (point.date > latest ? point.date : latest), '');
  const area = selectedPoints.length
    ? `${selectedPath} L${x(selectedPoints[selectedPoints.length - 1].x).toFixed(1)} ${height - pad} L${x(selectedPoints[0].x).toFixed(1)} ${height - pad} Z`
    : '';
  return svgEl(
    'svg',
    { class: 'balance-chart', viewBox: `0 0 ${width} ${height}`, role: 'img', 'aria-label': t('chartLabel') },
    svgEl('line', { x1: pad, y1: height - pad, x2: width - pad, y2: height - pad, class: 'chart-axis' }),
    svgEl('line', { x1: pad, y1: pad, x2: pad, y2: height - pad, class: 'chart-axis' }),
    area ? svgEl('path', { d: area, class: 'chart-area' }) : null,
    baselinePoints.length ? svgEl('path', { d: path(baselinePoints), class: 'chart-baseline' }) : null,
    selectedPath ? svgEl('path', { d: selectedPath, class: 'chart-line' }) : null,
    svgEl('text', { x: pad, y: height - 1, class: 'chart-label' }, selected.projection[0] ? dateText(selected.projection[0].date) : ''),
    svgEl('text', { x: width - pad, y: height - 1, class: 'chart-label end' }, endDate ? dateText(endDate) : ''),
  );
}

function statusMessage(result) {
  if (result.status === 'insufficient') return [t('statusInsufficient'), t('statusInsufficientBody')];
  if (result.status === 'negative_amortization') return [t('statusNegative'), t('statusNegativeBody')];
  if (result.status === 'horizon') return [t('statusHorizon'), t('statusHorizonBody')];
  return null;
}

function strategyComparison(comparison, selectedKey) {
  const rows = [
    ['minimum', t('baseline'), comparison.minimum],
    ['snowball', t('snowball'), comparison.snowball],
    ['avalanche', t('avalanche'), comparison.avalanche],
  ];
  return h(
    'section',
    { class: 'mk-section' },
    h('h2', null, t('compareStrategies')),
    h('p', { class: 'mk-note' }, t('sameBudget')),
    h('div', { class: 'strategy-compare' },
      rows.map(([key, label, result]) =>
        h('div', { class: `strategy-row ${key === selectedKey ? 'selected' : ''}` },
          h('div', { class: 'strategy-name' }, h('strong', null, label), key === selectedKey ? badge(t('selected'), 'low') : null),
          h('div', { class: 'strategy-values' },
            h('span', null, result.status === 'ok' ? dateText(result.debtFreeDate) : t('notAvailable')),
            h('span', null, result.status === 'ok' ? monthsLabel(result.months) : '—'),
            h('span', null, result.status === 'ok' ? money(result.totalInterestMinor, result.currency) : '—'),
          ),
        ),
      ),
    ),
    h('p', { class: 'mk-note' }, t('strategyColumns')),
  );
}

function updateDebtResults() {
  if (!debtResultsRoot) return;
  const currency = state.simulation.currency;
  const digits = digitsFor(currency);
  const debts = debtsForCurrency(currency);
  const extraText = String(state.simulation.extra ?? '').trim();
  const oneTimeText = String(state.simulation.oneTime ?? '').trim();
  const extraMinor = extraText ? parseAmount(extraText, digits) : 0;
  const oneTimeMinor = oneTimeText ? parseAmount(oneTimeText, digits) : 0;
  if (debtErrors.extra) debtErrors.extra.textContent = extraText && (!Number.isSafeInteger(extraMinor) || extraMinor < 0) ? t('errorAmount') : '';
  if (debtErrors.oneTime) debtErrors.oneTime.textContent = oneTimeText && (!Number.isSafeInteger(oneTimeMinor) || oneTimeMinor < 0) ? t('errorAmount') : '';
  if (!debts.length) {
    render(debtResultsRoot,
      h('div', { class: 'mk-empty' },
        h('strong', null, t('statusEmpty')),
        t('statusEmptyBody', { currency }),
      ),
    );
    return;
  }
  const comparison = compareDebtStrategies({
    debts,
    extraMonthlyMinor: Number.isSafeInteger(extraMinor) && extraMinor > 0 ? extraMinor : 0,
    oneTimeMinor: Number.isSafeInteger(oneTimeMinor) && oneTimeMinor > 0 ? oneTimeMinor : 0,
    startDate: isValidISODate(state.simulation.startDate) ? state.simulation.startDate : state.today,
  });
  const selected = comparison[state.simulation.strategy] || comparison.snowball;
  const message = statusMessage(selected);
  const baselineOk = comparison.minimum.status === 'ok';
  const selectedOk = selected.status === 'ok';
  const savedInterest = selectedOk && baselineOk ? comparison.minimum.totalInterestMinor - selected.totalInterestMinor : null;
  const savedMonths = selectedOk && baselineOk ? comparison.minimum.months - selected.months : null;
  const content = [
    h('div', { class: 'section-heading' }, h('h2', null, t('results')), h('span', { class: 'badge quiet' }, currency)),
  ];
  if (message) {
    content.push(h('div', { class: 'warning status-warning' }, h('strong', null, message[0]), h('p', null, message[1])));
  } else {
    content.push(
      h('div', { class: 'debt-hero card' },
        h('span', { class: 'metric-label' }, t('debtFreeDate')),
        h('output', { class: 'debt-free-date' }, dateText(selected.debtFreeDate)),
        h('p', { class: 'debt-free-months' }, monthsLabel(selected.months)),
        h('div', { class: 'metric-grid two' },
          h('div', { class: 'metric' }, h('span', { class: 'metric-label' }, t('totalInterestPaid')), h('strong', null, money(selected.totalInterestMinor, currency))),
          h('div', { class: 'metric' }, h('span', { class: 'metric-label' }, t('totalRepaid')), h('strong', null, money(selected.totalPaidMinor, currency))),
          h('div', { class: 'metric' }, h('span', { class: 'metric-label' }, t('interestSaved')), h('strong', { class: savedInterest !== null && savedInterest > 0 ? 'good' : '' }, savedInterest === null ? t('notAvailable') : money(savedInterest, currency))),
          h('div', { class: 'metric' }, h('span', { class: 'metric-label' }, t('monthsSaved')), h('strong', null, savedMonths === null ? t('notAvailable') : String(savedMonths))),
        ),
        h('p', { class: 'mk-note' }, selected.budgetMinor ? t('budgetNote', { amount: money(selected.budgetMinor, currency) }) : t('minimumNote')),
      ),
    );
  }
  if (selected.projection.length > 1) {
    content.push(
      h('div', { class: 'chart-card card' },
        h('div', { class: 'legend-row' },
          h('span', null, h('i', { class: 'dot selected' }), t('selected')),
          baselineOk ? h('span', null, h('i', { class: 'dot baseline' }), t('baseline')) : null,
        ),
        chartSvg(selected, comparison.minimum),
        h('p', { class: 'mk-note' }, t('projectionNote')),
      ),
    );
  }
  content.push(strategyComparison(comparison, state.simulation.strategy));
  if (selected.order.length) {
    content.push(
      h('section', { class: 'mk-section' },
        h('h2', null, t('payoffOrder')),
        h('div', { class: 'mk-list order-list' }, selected.order.map((item, index) =>
          h('div', { class: 'mk-row' },
            h('span', { class: 'order-number' }, String(index + 1)),
            h('span', { class: 'mk-row-main' },
              h('span', { class: 'mk-row-title' }, item.name),
              h('span', { class: 'mk-row-detail' }, t('debtPaidOff', { name: item.name, date: dateText(item.date) })),
            ),
            h('span', { class: 'mk-row-value' }, money(item.interestPaidMinor, currency)),
          ),
        )),
      ),
    );
  }
  if (selected.projection.length > 1) {
    content.push(
      h('details', { class: 'disclosure projection-disclosure' },
        h('summary', null, t('monthlyProjection')),
        h('div', { class: 'projection-scroll' },
          h('div', { class: 'projection-head' },
            h('span', null, t('monthLabel')),
            h('span', null, t('openingBalance')),
            h('span', null, t('interestThisMonth')),
            h('span', null, t('paidThisMonth')),
            h('span', null, t('closingBalance')),
          ),
          selected.projection.slice(1).map((row) =>
            h('div', { class: 'projection-row' },
              h('div', { class: 'projection-top' },
                h('span', null, `${row.month} · ${dateText(row.date)}`),
                h('strong', null, money(row.totalBalanceMinor, currency)),
              ),
              h('div', { class: 'projection-detail' },
                h('span', null, `${t('openingBalance')} ${money(row.openingBalanceMinor, currency)}`),
                h('span', null, `${t('interestThisMonth')} ${money(row.interestMinor, currency)}`),
                h('span', null, `${t('paidThisMonth')} ${money(row.paymentMinor, currency)}`),
              ),
            ),
          ),
        ),
      ),
    );
  }
  content.push(
    h('p', { class: 'mk-note' }, t('aprNote')),
    h('p', { class: 'mk-note' }, t('rolloverNote')),
    h('p', { class: 'mk-note' }, t('minimumNote')),
    baselineOk ? null : h('p', { class: 'mk-note' }, t('interestSavedNone')),
    h('p', { class: 'mk-note' }, t('fixedNote')),
    h('p', { class: 'mk-note' }, t('maxHorizonNote')),
  );
  render(debtResultsRoot, content);
}

function payoffView() {
  debtResultsRoot = h('section', { class: 'debt-results', 'aria-live': 'polite' });
  if (!state.debts.length) {
    return [
      h('div', { class: 'mk-empty payoff-empty' },
        h('strong', null, t('payoffEmptyTitle')),
        h('span', null, t('payoffEmptyBody')),
        h('div', { class: 'empty-actions' },
          h('button', { type: 'button', class: 'mk-button', onclick: () => openDebtForm(null) }, t('addDebt')),
        ),
      ),
      h('p', { class: 'mk-note' }, t('aprNote')),
    ];
  }
  const currency = state.simulation.currency;
  return [
    h('div', { class: 'mk-actions' },
      h('button', { type: 'button', class: 'mk-button', onclick: () => openDebtForm(null) }, `＋ ${t('addDebt')}`),
    ),
    h('section', { class: 'mk-section' },
      h('div', { class: 'section-heading' }, h('h2', null, t('debts')), h('span', { class: 'badge quiet' }, `${state.debts.length}`)),
      h('div', { class: 'mk-list debt-list' }, state.debts.map(debtRow)),
      debtsForCurrency(currency).length ? null : h('p', { class: 'mk-note' }, t('noDebtsForCurrency', { currency })),
    ),
    simulationCard(),
    debtResultsRoot,
    h('p', { class: 'mk-note' }, t('dailyNote')),
  ];
}

async function openDebtForm(existing) {
  const currency = existing ? existing.currency : state.simulation.currency;
  const digits = digitsFor(currency);
  const name = h('input', { class: 'mk-input', type: 'text', maxlength: '60', value: existing ? existing.name : '', placeholder: t('debtName'), 'aria-label': t('debtName') });
  const balance = h('input', { class: 'mk-input', type: 'text', inputmode: 'decimal', value: existing ? inputAmount(existing.balanceMinor, digits) : '', placeholder: '0', 'aria-label': t('debtBalance') });
  const apr = h('input', { class: 'mk-input', type: 'text', inputmode: 'decimal', value: existing ? String(existing.aprPct) : '', placeholder: '19.99', 'aria-label': t('debtApr') });
  const minimum = h('input', { class: 'mk-input', type: 'text', inputmode: 'decimal', value: existing ? inputAmount(existing.minPaymentMinor, digits) : '', placeholder: '0', 'aria-label': t('debtMinimum') });
  const currencySelect = h('select', { class: 'mk-select', 'aria-label': t('debtCurrency'), disabled: Boolean(existing) }, currencyOptions(currency));
  const error = h('p', { class: 'mk-error', role: 'alert' });
  if (!existing) {
    currencySelect.addEventListener('change', () => {
      // Do not silently reinterpret a typed balance in a new currency.
      balance.value = '';
      minimum.value = '';
    });
  }
  const remove = existing
    ? h('button', {
        type: 'button',
        class: 'mk-button danger block',
        onclick: (event) => {
          if (!window.confirm(t('deleteDebtConfirm', { name: existing.name }))) return;
          state.debts = state.debts.filter((debt) => debt.id !== existing.id);
          saveDebts();
          event.target.closest('dialog').querySelector('.mk-sheet-header button').click();
          toast(t('debtDeleted'));
          draw();
        },
      }, t('deleteDebt'))
    : null;
  const body = h(
    'div',
    null,
    h('label', { class: 'mk-field' }, h('span', null, t('debtName')), name),
    h('div', { class: 'form-grid' },
      h('label', { class: 'mk-field' }, h('span', null, t('debtBalance')), balance),
      h('label', { class: 'mk-field' }, h('span', null, t('debtApr')), apr),
      h('label', { class: 'mk-field' }, h('span', null, t('debtMinimum')), minimum),
      h('label', { class: 'mk-field' }, h('span', null, t('debtCurrency')), currencySelect),
    ),
    h('p', { class: 'mk-note' }, existing ? t('debtCurrencyFixed', { currency: existing.currency }) : t('debtCurrencyChangeNote')),
    error,
    remove,
  );
  const result = await openSheet({
    title: existing ? t('editDebt') : t('addDebt'),
    cancel: t('cancel'),
    confirm: t('save'),
    body,
    onConfirm: () => {
      const code = currencySelect.value;
      const d = digitsFor(code);
      const balanceMinor = parseAmount(balance.value, d);
      const minPaymentMinor = String(minimum.value).trim() ? parseAmount(minimum.value, d) : 0;
      const aprPct = parseNumber(apr.value);
      if (!name.value.trim()) { error.textContent = t('errorName'); return false; }
      if (!Number.isSafeInteger(balanceMinor) || balanceMinor < 0) { error.textContent = t('errorBalance'); return false; }
      if (!Number.isFinite(aprPct) || aprPct < 0 || aprPct > 1000) { error.textContent = t('errorApr'); return false; }
      if (!Number.isSafeInteger(minPaymentMinor) || minPaymentMinor < 0) { error.textContent = t('errorMinimum'); return false; }
      return {
        id: existing ? existing.id : newId(),
        name: name.value.trim(),
        currency: code,
        balanceMinor,
        aprPct,
        minPaymentMinor,
      };
    },
  });
  if (!result) return;
  const errors = validateDebt(result);
  if (errors.length) {
    toast(errorText(errors[0]));
    return;
  }
  if (existing) state.debts = state.debts.map((debt) => (debt.id === existing.id ? result : debt));
  else state.debts = [result, ...state.debts];
  state.simulation.currency = result.currency;
  saveDebts();
  saveSimulation();
  toast(t('debtSaved'));
  draw();
}

// MARK: - Settings

async function deleteAllFinancialData() {
  if (!window.confirm(t('deleteDataConfirm'))) return;
  try {
    await Promise.all(['compare', 'plans', 'debts', 'simulation'].map((key) => store.delete(key)));
  } catch {
    toast(t('storageError'));
    return;
  }
  state.compare = defaultCompare();
  state.plans = [];
  state.debts = [];
  state.simulation = defaultSimulation();
  state.track.openPlanId = null;
  state.track.calendarKey = monthKey(state.today);
  state.track.calendarCurrency = null;
  state.tab = 'compare';
  prefs.set('payoff.tab', 'compare');
  closeOpenSheet();
  toast(t('dataDeleted'));
  draw();
}

function closeOpenSheet() {
  const dialog = document.querySelector('dialog.mk-sheet');
  const button = dialog && dialog.querySelector('.mk-sheet-header button');
  if (button) button.click();
}

function openSettings() {
  const language = h(
    'select',
    { class: 'mk-select', onchange: (event) => {
        settings.language = event.target.value;
        saveSettings();
        applyLanguage();
        closeOpenSheet();
        draw();
      } },
    [
      ['system', t('languageSystem')],
      ['en', t('languageEn')],
      ['ko', t('languageKo')],
    ].map(([value, label]) => h('option', { value, selected: value === settings.language }, label)),
  );
  const theme = h(
    'select',
    { class: 'mk-select', onchange: (event) => { settings.theme = event.target.value; saveSettings(); applyTheme(); } },
    [
      ['system', t('themeSystem')],
      ['light', t('themeLight')],
      ['dark', t('themeDark')],
    ].map(([value, label]) => h('option', { value, selected: value === settings.theme }, label)),
  );
  const currency = h(
    'select',
    { class: 'mk-select', onchange: (event) => { settings.currency = event.target.value; saveSettings(); } },
    currencyOptions(settings.currency),
  );
  const widget = h('input', {
    type: 'checkbox',
    checked: settings.widgetShowAmounts,
    onchange: (event) => { settings.widgetShowAmounts = event.target.checked; saveSettings(); },
  });
  const body = h(
    'div',
    null,
    h('div', { class: 'form-grid' },
      h('label', { class: 'mk-field' }, h('span', null, t('settingsLanguage')), language),
      h('label', { class: 'mk-field' }, h('span', null, t('settingsTheme')), theme),
    ),
    h('label', { class: 'mk-field' }, h('span', null, t('settingsCurrency')), currency, h('p', { class: 'mk-note' }, t('defaultCurrencyHelp'))),
    h('div', { class: 'settings-block' },
      h('h3', null, t('settingsWidget')),
      h('label', { class: 'mk-toggle' }, h('span', null, t('widgetAmounts')), widget),
      h('p', { class: 'mk-note' }, t('widgetAmountsHelp')),
    ),
    h('div', { class: 'settings-block' },
      h('h3', null, t('settingsPrivacy')),
      h('p', { class: 'mk-note' }, t('privacyBody')),
    ),
    h('div', { class: 'settings-block' },
      h('h3', null, t('settingsData')),
      h('button', { type: 'button', class: 'mk-button danger block', onclick: deleteAllFinancialData }, t('settingsDelete')),
      h('p', { class: 'mk-note' }, `${t('settingsDeleteHelp')} ${t('settingsStorageHelp')}`),
    ),
    h('div', { class: 'settings-block' },
      h('h3', null, t('settingsAbout')),
      h('p', { class: 'mk-note' }, `${t('settingsVersion')} ${APP_VERSION} · ${t('notFinancialAdvice')}`),
      h('p', { class: 'mk-note' }, t('disclaimerShort')),
      h('p', { class: 'mk-note' }, t('disclaimerRate')),
      h('p', { class: 'mk-note' }, t('disclaimerAdvice')),
    ),
  );
  openSheet({ title: t('settingsTitle'), cancel: t('close'), confirm: t('done'), body });
}

// MARK: - Shell

function switchTab(id) {
  state.tab = id;
  if (id !== 'track') state.track.openPlanId = null;
  prefs.set('payoff.tab', id);
  draw();
  window.scrollTo(0, 0);
}

function toolbar() {
  return h(
    'div',
    { class: 'app-toolbar' },
    segments(
      [
        { id: 'compare', label: t('tabCompare') },
        { id: 'track', label: t('tabTrack') },
        { id: 'payoff', label: t('tabPayoff') },
      ],
      state.tab,
      switchTab,
      t('tabs'),
    ),
    iconButton(t('settings'), openSettings, settingsIcon()),
  );
}

function footer() {
  return h(
    'footer',
    { class: 'app-footer' },
    h('p', { class: 'mk-note' }, t('notFinancialAdvice')),
    h('p', { class: 'mk-note' }, `${t('version')} ${APP_VERSION}`),
  );
}

function draw() {
  state.today = todayISO();
  render(
    root,
    header(t('title'), t('subtitle')),
    toolbar(),
    store.volatile ? h('p', { class: 'mk-note storage-warning', role: 'status' }, t('storageVolatile')) : null,
    storageReadFailed ? h('p', { class: 'mk-note storage-warning', role: 'status' }, t('storageLoadError')) : null,
    state.tab === 'compare' ? compareView() : state.tab === 'track' ? trackView() : payoffView(),
    footer(),
  );
  if (state.tab === 'payoff') updateDebtResults();
}

draw();
host.ready();

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible') return;
  const today = todayISO();
  if (today !== state.today) draw();
});

