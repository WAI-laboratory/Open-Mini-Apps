import { copyText, createI18n, h, header, host, openSheet, prefs, render, segments, toast } from './kit/kit.js';
import { openStore } from './kit/store.js';
import { STRINGS } from './strings.js';
import { defaultCurrency, resolveUiLocale } from './locale.js';
import { CURRENCIES, currencyDigits, formatCompactMoney, formatMoney, parseAmount, plainAmount } from './money.js';
import { addMonths, daysBetween, formatDate, formatMonth, monthKey, todayISO } from './dates.js';
import {
  CYCLE_PRESETS,
  CYCLE_UNITS,
  MAX_SUBSCRIPTIONS,
  changePrice,
  costPerUseMinor,
  editSubscription,
  newSubscription,
  normalizeSettings,
  presetId,
  readSubForm,
  rollCharge,
  sanitizeCurrency,
  sanitizeSubscriptions,
  setStatus,
  totals,
} from './renewals.js';
import { monthForecast, overdue, sortedSubscriptions, thisMonthRemaining, trialsEnding } from './schedule.js';
import { BackupError, buildBackup, buildCsv, buildMonthSummary, exportName, parseBackup } from './backup.js';
import { buildIcs } from './ics.js';

const uiLocale = resolveUiLocale(host.locale);
const t = createI18n(STRINGS, uiLocale);
const locale = host.locale || uiLocale;
document.documentElement.lang = t.locale;
document.documentElement.dir = t.dir;
document.title = t('title');

const newId = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}`);

const store = await openStore({ schema: 1, keys: ['subscriptions', 'settings'] });
const savedSettings = normalizeSettings(await store.get('settings'));
const storedSubscriptions = sanitizeSubscriptions(await store.get('subscriptions'));
const startCurrency = savedSettings
  ? savedSettings.currency
  : sanitizeCurrency(defaultCurrency(locale, host.currency)) || 'USD';
const state = {
  tab: prefs.get('renewals.tab', 'overview'),
  currency: startCurrency,
  subscriptions: storedSubscriptions,
  selectedMonth: monthKey(todayISO()),
};
if (!savedSettings) await store.set('settings', { currency: state.currency });

const root = document.getElementById('app');

const digits = () => currencyDigits(state.currency);
const money = (minor) => formatMoney(minor, state.currency, locale);
const compactMoney = (minor) => formatCompactMoney(minor, state.currency, locale);
const snapshot = () => ({ settings: { currency: state.currency }, subscriptions: state.subscriptions });

const CATEGORY_KEYS = {
  streaming: 'categoryStreaming',
  music: 'categoryMusic',
  software: 'categorySoftware',
  cloud: 'categoryCloud',
  membership: 'categoryMembership',
  news: 'categoryNews',
  fitness: 'categoryFitness',
  other: 'categoryOther',
};
const UNIT_KEYS = { day: 'unitDays', week: 'unitWeeks', month: 'unitMonths', year: 'unitYears' };
const UNIT_TYPES = { day: 'day', week: 'week', month: 'month', year: 'year' };
const PRESET_KEYS = { week: 'cycleWeek', month: 'cycleMonth', quarter: 'cycleQuarter', half: 'cycleHalf', year: 'cycleYear' };

function categoryLabel(category) {
  return category && CATEGORY_KEYS[category] ? t(CATEGORY_KEYS[category]) : null;
}

function unitPhrase(every, unit) {
  try {
    return new Intl.NumberFormat(locale, { style: 'unit', unit: UNIT_TYPES[unit] || 'day', unitDisplay: 'long' }).format(every);
  } catch {
    return `${every} ${unit}`;
  }
}

function cycleText(cycle) {
  const id = presetId(cycle);
  if (PRESET_KEYS[id]) return t(PRESET_KEYS[id]);
  return t('cycleEvery', { unit: unitPhrase(cycle.every, cycle.unit) });
}

let relativeFormat;
try {
  relativeFormat = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' });
} catch {
  relativeFormat = null;
}

function relativeDay(iso, today) {
  const diff = daysBetween(today, iso);
  if (!Number.isFinite(diff)) return formatDate(iso, locale);
  if (relativeFormat) {
    try {
      return relativeFormat.format(diff, 'day');
    } catch {
      // fall through to an absolute date
    }
  }
  return formatDate(iso, locale);
}

function shortDate(iso) {
  return formatDate(iso, locale, { month: 'short', day: 'numeric' });
}

function longDate(iso) {
  return formatDate(iso, locale, { year: 'numeric', month: 'short', day: 'numeric' });
}

function badge(text, kind) {
  return h('span', { class: `badge${kind ? ` ${kind}` : ''}` }, text);
}

async function persistSubscriptions() {
  await store.set('subscriptions', state.subscriptions);
}

async function persistSettings() {
  await store.set('settings', { currency: state.currency });
}

// MARK: - Overview

function emptyState() {
  return h(
    'section',
    { class: 'mk-card empty-card' },
    h('strong', null, t('emptyTitle')),
    h('p', null, t('emptyBody')),
    h(
      'div',
      { class: 'mk-actions' },
      h('button', { type: 'button', class: 'mk-button block', onclick: () => openSubForm(null) }, `＋ ${t('firstAdd')}`),
    ),
  );
}

function summaryCard() {
  const summary = totals(state.subscriptions);
  return h(
    'section',
    { class: 'mk-card summary-card' },
    h('p', { class: 'summary-label' }, t('monthlyTotal')),
    h('p', { class: 'summary-amount' }, money(summary.monthly), h('span', { class: 'summary-unit' }, ` ${t('perMonth')}`)),
    h(
      'div',
      { class: 'summary-rows' },
      h('div', { class: 'summary-row' }, h('span', null, t('yearlyTotal')), h('strong', null, money(summary.annual))),
      summary.reviewMonthly > 0
        ? h(
            'div',
            { class: 'summary-row' },
            h('span', null, t('underReview')),
            h('strong', null, `${money(summary.reviewMonthly)} ${t('perMonth')}`),
          )
        : null,
    ),
    h('p', { class: 'mk-note summary-note' }, t('estimateNote')),
  );
}

function alertRow(item, today, kind) {
  const detail =
    kind === 'overdue'
      ? `${t('dueDate', { date: longDate(item.date) })} · ${relativeDay(item.date, today)}`
      : t('trialEndsLine', { when: relativeDay(item.date, today), amount: money(item.amountMinor) });
  return h(
    'button',
    { type: 'button', class: `mk-row alert-row ${kind}`, onclick: () => openDetail(item.subscriptionId) },
    h(
      'span',
      { class: 'mk-row-main' },
      h('span', { class: 'mk-row-title' }, item.name, badge(kind === 'overdue' ? t('badgeOverdue') : t('badgeTrial'), kind)),
      h('span', { class: 'mk-row-detail' }, detail),
    ),
    kind === 'overdue' ? h('span', { class: 'mk-row-value' }, money(item.amountMinor)) : null,
  );
}

function occurrenceRow(item) {
  return h(
    'button',
    { type: 'button', class: 'mk-row item-row', onclick: () => openDetail(item.subscriptionId) },
    h(
      'span',
      { class: 'mk-row-main' },
      h('span', { class: 'mk-row-title' }, item.name, item.trial ? badge(t('badgeTrial'), 'trial') : null),
      h('span', { class: 'mk-row-detail' }, shortDate(item.date)),
    ),
    h('span', { class: 'mk-row-value' }, money(item.amountMinor)),
  );
}

function overviewView(today) {
  if (!state.subscriptions.length) return emptyState();
  const remaining = thisMonthRemaining(state.subscriptions, today);
  const late = overdue(state.subscriptions, today);
  const trials = trialsEnding(state.subscriptions, today, 7);
  const forecast = monthForecast(state.subscriptions, monthKey(today), 12);
  const forecastKeys = forecast.map((month) => month.monthKey);
  if (!forecastKeys.includes(state.selectedMonth)) state.selectedMonth = monthKey(today);
  const selected = forecast.find((month) => month.monthKey === state.selectedMonth) || forecast[0];

  return [
    summaryCard(),
    late.length
      ? h(
          'section',
          { class: 'mk-section' },
          h('h2', null, t('overdueTitle', { n: late.length })),
          h('div', { class: 'mk-list alert-list' }, late.map((item) => alertRow(item, today, 'overdue'))),
        )
      : null,
    trials.length
      ? h(
          'section',
          { class: 'mk-section' },
          h('h2', null, t('trialsEndingTitle')),
          h('div', { class: 'mk-list alert-list' }, trials.map((item) => alertRow(item, today, 'trial'))),
        )
      : null,
    h(
      'section',
      { class: 'mk-section' },
      h('h2', null, t('remainingTitle', { month: formatMonth(monthKey(today), locale, { month: 'long' }) })),
      remaining.items.length
        ? h(
            'div',
            { class: 'mk-card remaining-card' },
            h('p', { class: 'section-total' }, t('monthTotal', { amount: money(remaining.totalMinor) })),
            h('div', { class: 'mk-list flat' }, remaining.items.map(occurrenceRow)),
          )
        : h('p', { class: 'mk-note empty-note' }, t('remainingEmpty')),
    ),
    forecast.length
      ? h(
          'section',
          { class: 'mk-section' },
          h('h2', null, t('calendarTitle')),
          h('p', { class: 'mk-note calendar-hint' }, t('calendarHint')),
          h(
            'div',
            { class: 'month-grid', role: 'group', 'aria-label': t('calendarTitle') },
            forecast.map((month) =>
              h(
                'button',
                {
                  type: 'button',
                  class: `month-tile${month.monthKey === selected.monthKey ? ' selected' : ''}`,
                  'aria-pressed': month.monthKey === selected.monthKey ? 'true' : 'false',
                  onclick: () => {
                    state.selectedMonth = month.monthKey;
                    draw();
                  },
                },
                h('span', { class: 'month-name' }, formatMonth(month.monthKey, locale, { month: 'short' })),
                h('span', { class: 'month-amount' }, month.items.length ? compactMoney(month.totalMinor) : '—'),
              ),
            ),
          ),
          h(
            'div',
            { class: 'month-detail' },
            h(
              'p',
              { class: 'month-detail-title' },
              h('strong', null, formatMonth(selected.monthKey, locale, { month: 'long', year: 'numeric' })),
              selected.items.length ? h('span', null, t('monthTotal', { amount: money(selected.totalMinor) })) : null,
            ),
            selected.items.length
              ? h('div', { class: 'mk-list' }, selected.items.map(occurrenceRow))
              : h('p', { class: 'mk-note' }, t('monthEmpty', { month: formatMonth(selected.monthKey, locale, { month: 'long' }) })),
          ),
        )
      : null,
  ];
}

// MARK: - Subscriptions

function badgesFor(sub, today) {
  const out = [];
  if (sub.trialEndsOn && sub.trialEndsOn === sub.nextChargeOn && sub.status !== 'cancelled') out.push(badge(t('badgeTrial'), 'trial'));
  if (sub.status !== 'cancelled' && sub.nextChargeOn < today) out.push(badge(t('badgeOverdue'), 'overdue'));
  if (sub.status === 'review') out.push(badge(t('badgeReview'), 'review'));
  if (sub.status === 'cancelled') out.push(badge(t('badgeCancelled'), 'cancelled'));
  return out;
}

function subscriptionRow(sub, today) {
  const open = sub.status !== 'cancelled';
  const detail = open ? `${cycleText(sub.cycle)} · ${relativeDay(sub.nextChargeOn, today)}` : cycleText(sub.cycle);
  return h(
    'button',
    { type: 'button', class: `mk-row sub-row${open ? '' : ' cancelled'}`, onclick: () => openDetail(sub.id) },
    h(
      'span',
      { class: 'mk-row-main' },
      h('span', { class: 'mk-row-title' }, h('span', { class: 'sub-name' }, sub.name), ...badgesFor(sub, today)),
      h('span', { class: 'mk-row-detail' }, detail),
    ),
    h('span', { class: 'mk-row-value' }, money(sub.amountMinor)),
  );
}

function subsView(today) {
  const subs = sortedSubscriptions(state.subscriptions);
  if (!subs.length) return emptyState();
  const open = subs.filter((sub) => sub.status !== 'cancelled');
  const cancelled = subs.filter((sub) => sub.status === 'cancelled');
  return [
    open.length ? h('div', { class: 'mk-list' }, open.map((sub) => subscriptionRow(sub, today))) : null,
    cancelled.length
      ? h(
          'section',
          { class: 'mk-section' },
          h('h2', null, t('cancelledSection')),
          h('div', { class: 'mk-list' }, cancelled.map((sub) => subscriptionRow(sub, today))),
        )
      : null,
    h(
      'div',
      { class: 'mk-actions' },
      h('button', { type: 'button', class: 'mk-button block', onclick: () => openSubForm(null) }, `＋ ${t('addSubscription')}`),
    ),
  ];
}

// MARK: - Add / edit sheet

function selectField(label, select) {
  return h('label', { class: 'mk-field' }, h('span', null, label), select);
}

function openSubForm(existing) {
  const draft = {
    name: existing ? existing.name : '',
    amount: existing ? plainAmount(existing.amountMinor, digits()) : '',
    preset: existing ? presetId(existing.cycle) : 'month',
    cycleUnit: existing ? existing.cycle.unit : 'month',
    cycleEvery: existing ? String(existing.cycle.every) : '1',
    nextChargeOn: existing ? existing.nextChargeOn : addMonths(todayISO(), 1),
    trial: Boolean(existing && existing.trialEndsOn && existing.trialEndsOn === existing.nextChargeOn),
    trialEndsOn: existing && existing.trialEndsOn ? existing.trialEndsOn : '',
    category: existing && existing.category ? existing.category : '',
    paymentLabel: existing && existing.paymentLabel ? existing.paymentLabel : '',
    usesPerMonth: existing && existing.usesPerMonth ? String(existing.usesPerMonth) : '',
    note: existing && existing.note ? existing.note : '',
  };
  const errorEl = h('p', { class: 'mk-error form-error', role: 'alert', hidden: true });
  const customUnit = h(
    'select',
    {
      class: 'mk-select',
      name: 'cycleUnit',
      'aria-label': t('fieldUnit'),
      onchange: (event) => {
        draft.cycleUnit = event.target.value;
      },
    },
    CYCLE_UNITS.map((unit) => h('option', { value: unit, selected: unit === draft.cycleUnit }, t(UNIT_KEYS[unit]))),
  );
  const customEvery = h('input', {
    class: 'mk-input',
    type: 'number',
    name: 'cycleEvery',
    inputmode: 'numeric',
    min: '1',
    max: '99',
    step: '1',
    'aria-label': t('fieldEvery'),
    value: draft.cycleEvery,
    oninput: (event) => {
      draft.cycleEvery = event.target.value;
    },
  });
  const customWrap = h(
    'div',
    { class: 'custom-cycle', hidden: draft.preset !== 'custom' },
    h('label', { class: 'mk-field' }, h('span', null, t('fieldEvery')), customEvery),
    selectField(t('fieldUnit'), customUnit),
  );

  const nextInput = h('input', {
    class: 'mk-input',
    type: 'date',
    name: 'nextChargeOn',
    'aria-label': t('fieldNextCharge'),
    value: draft.nextChargeOn,
    oninput: (event) => {
      draft.nextChargeOn = event.target.value;
    },
  });
  const nextWrap = h('label', { class: 'mk-field', hidden: draft.trial }, h('span', null, t('fieldNextCharge')), nextInput);

  const trialInput = h('input', {
    class: 'mk-input',
    type: 'date',
    name: 'trialEndsOn',
    'aria-label': t('fieldTrialEnd'),
    value: draft.trialEndsOn || (draft.trial ? draft.nextChargeOn : ''),
    oninput: (event) => {
      draft.trialEndsOn = event.target.value;
    },
  });
  const trialWrap = h(
    'div',
    { class: 'trial-fields', hidden: !draft.trial },
    h('label', { class: 'mk-field' }, h('span', null, t('fieldTrialEnd')), trialInput),
    h('p', { class: 'mk-note' }, t('trialHint')),
  );

  const cyclePreset = h(
    'select',
    {
      class: 'mk-select',
      name: 'cyclePreset',
      'aria-label': t('fieldCycle'),
      onchange: (event) => {
        draft.preset = event.target.value;
        if (draft.preset !== 'custom') {
          const preset = CYCLE_PRESETS.find((item) => item.id === draft.preset);
          if (preset) {
            draft.cycleUnit = preset.unit;
            draft.cycleEvery = String(preset.every);
          }
        }
        customWrap.hidden = draft.preset !== 'custom';
      },
    },
    [...CYCLE_PRESETS.map((preset) => preset.id), 'custom'].map((id) =>
      h('option', { value: id, selected: id === draft.preset }, id === 'custom' ? t('cycleEveryCustom') : t(PRESET_KEYS[id])),
    ),
  );

  const trialToggle = h(
    'label',
    { class: 'mk-toggle' },
    h('span', null, t('fieldTrial')),
    h('input', {
      type: 'checkbox',
      name: 'trial',
      checked: draft.trial,
      onchange: (event) => {
        draft.trial = event.target.checked;
        if (draft.trial) {
          if (!trialInput.value) trialInput.value = nextInput.value || addMonths(todayISO(), 1);
          draft.trialEndsOn = trialInput.value;
        }
        nextWrap.hidden = draft.trial;
        trialWrap.hidden = !draft.trial;
      },
    }),
  );

  const categorySelect = h(
    'select',
    {
      class: 'mk-select',
      name: 'category',
      'aria-label': t('fieldCategory'),
      onchange: (event) => {
        draft.category = event.target.value;
      },
    },
    [{ value: '', label: t('categoryNone') }, ...Object.keys(CATEGORY_KEYS).map((value) => ({ value, label: t(CATEGORY_KEYS[value]) }))].map((option) =>
      h('option', { value: option.value, selected: option.value === draft.category }, option.label),
    ),
  );

  const body = h(
    'div',
    { class: 'sub-form' },
    errorEl,
    h(
      'label',
      { class: 'mk-field' },
      h('span', null, t('fieldName')),
      h('input', {
        class: 'mk-input',
        type: 'text',
        name: 'name',
        maxlength: '60',
        autocomplete: 'off',
        placeholder: t('namePlaceholder'),
        value: draft.name,
        oninput: (event) => {
          draft.name = event.target.value;
        },
      }),
    ),
    h(
      'label',
      { class: 'mk-field' },
      h('span', null, t('fieldAmount', { currency: state.currency })),
      h('input', {
        class: 'mk-input amount-input',
        type: 'text',
        name: 'amount',
        inputmode: 'decimal',
        autocomplete: 'off',
        placeholder: digits() === 0 ? '9900' : '9.99',
        value: draft.amount,
        oninput: (event) => {
          draft.amount = event.target.value;
        },
      }),
    ),
    selectField(t('fieldCycle'), cyclePreset),
    customWrap,
    nextWrap,
    h('div', { class: 'mk-toggle-row' }, trialToggle),
    trialWrap,
    selectField(t('fieldCategory'), categorySelect),
    h(
      'label',
      { class: 'mk-field' },
      h('span', null, t('fieldPayment')),
      h('input', {
        class: 'mk-input',
        type: 'text',
        name: 'paymentLabel',
        maxlength: '40',
        autocomplete: 'off',
        placeholder: t('paymentPlaceholder'),
        value: draft.paymentLabel,
        oninput: (event) => {
          draft.paymentLabel = event.target.value;
        },
      }),
      h('span', { class: 'mk-note field-hint' }, t('paymentHint')),
    ),
    h(
      'label',
      { class: 'mk-field' },
      h('span', null, t('fieldUses')),
      h('input', {
        class: 'mk-input',
        type: 'number',
        name: 'usesPerMonth',
        inputmode: 'numeric',
        min: '1',
        max: '10000',
        step: '1',
        autocomplete: 'off',
        placeholder: t('usesPlaceholder'),
        value: draft.usesPerMonth,
        oninput: (event) => {
          draft.usesPerMonth = event.target.value;
        },
      }),
    ),
    h(
      'label',
      { class: 'mk-field' },
      h('span', null, t('fieldNote')),
      h('textarea', {
        class: 'mk-input note-input',
        name: 'note',
        maxlength: '280',
        rows: '2',
        placeholder: t('notePlaceholder'),
        oninput: (event) => {
          draft.note = event.target.value;
        },
      }, draft.note),
    ),
  );

  return openSheet({
    title: existing ? t('editTitle') : t('addTitle'),
    cancel: t('cancel'),
    confirm: t('save'),
    body,
    onConfirm: () => {
      const result = readSubForm(draft, digits());
      if (result.error) {
        errorEl.textContent = t(result.error);
        errorEl.hidden = false;
        errorEl.scrollIntoView({ block: 'nearest' });
        return false;
      }
      return result.value;
    },
  }).then(async (value) => {
    if (!value) return;
    const today = todayISO();
    if (!existing) {
      if (state.subscriptions.length >= MAX_SUBSCRIPTIONS) {
        toast(t('errTooMany'));
        return;
      }
      const sub = newSubscription(newId(), value, today);
      state.subscriptions = [...state.subscriptions, sub];
    } else {
      state.subscriptions = state.subscriptions.map((sub) =>
        sub.id === existing.id ? editSubscription(sub, value, today) : sub,
      );
    }
    await persistSubscriptions();
    draw();
  });
}

// MARK: - Detail sheet

function detailRow(label, value, subtext) {
  return h(
    'div',
    { class: 'detail-row' },
    h('span', { class: 'detail-label' }, label),
    h('span', { class: 'detail-value' }, value, subtext ? h('span', { class: 'detail-sub' }, subtext) : null),
  );
}

function openDetail(subId) {
  let flash = null;
  const dialog = h('dialog', { class: 'mk-sheet detail-sheet', 'aria-label': t('detailTitle') });
  const body = h('div', { class: 'mk-sheet-body', tabindex: '-1' });
  const close = () => {
    dialog.close();
    dialog.remove();
  };
  const head = h(
    'div',
    { class: 'mk-sheet-header' },
    h('button', { type: 'button', onclick: close }, t('close')),
    h('h2', null, t('detailTitle')),
    h('span', { class: 'header-spacer' }),
  );
  dialog.append(head, body);
  dialog.addEventListener('cancel', (event) => {
    event.preventDefault();
    close();
  });
  document.body.append(dialog);
  dialog.showModal();
  body.focus();

  const getSub = () => state.subscriptions.find((sub) => sub.id === subId);

  async function commit(updated, message) {
    state.subscriptions = state.subscriptions.map((sub) => (sub.id === updated.id ? updated : sub));
    flash = message || null;
    await persistSubscriptions();
    draw();
    renderDetail();
  }

  async function openPriceSheet(sub) {
    const amountInput = h('input', {
      class: 'mk-input amount-input',
      type: 'text',
      name: 'newAmount',
      inputmode: 'decimal',
      autocomplete: 'off',
      value: plainAmount(sub.amountMinor, digits()),
      'aria-label': t('fieldNewAmount', { currency: state.currency }),
    });
    const dateInput = h('input', {
      class: 'mk-input',
      type: 'date',
      name: 'effectiveDate',
      value: todayISO(),
      'aria-label': t('fieldEffectiveDate'),
    });
    const errorEl = h('p', { class: 'mk-error', role: 'alert', hidden: true });
    const form = h(
      'div',
      null,
      errorEl,
      h('label', { class: 'mk-field' }, h('span', null, t('fieldNewAmount', { currency: state.currency })), amountInput),
      h('label', { class: 'mk-field' }, h('span', null, t('fieldEffectiveDate')), dateInput),
    );
    const result = await openSheet({
      title: t('priceChangeTitle'),
      cancel: t('cancel'),
      confirm: t('save'),
      body: form,
      onConfirm: () => {
        const amountMinor = parseAmount(amountInput.value, digits());
        if (!Number.isInteger(amountMinor) || amountMinor <= 0) {
          errorEl.textContent = t('errAmount');
          errorEl.hidden = false;
          return false;
        }
        if (amountMinor === sub.amountMinor) {
          errorEl.textContent = t('priceSameError');
          errorEl.hidden = false;
          return false;
        }
        if (!/^\d{4}-\d{2}-\d{2}$/.test(dateInput.value)) {
          errorEl.textContent = t('errDate');
          errorEl.hidden = false;
          return false;
        }
        return { amountMinor, date: dateInput.value };
      },
    });
    if (!result) return;
    const current = getSub();
    if (!current) return;
    const updated = changePrice(current, result.amountMinor, result.date);
    if (updated === current) {
      errorEl.textContent = t('priceSameError');
      errorEl.hidden = false;
      return;
    }
    await commit(updated, t('priceChanged'));
  }

  function renderDetail() {
    const sub = getSub();
    if (!sub) {
      close();
      return;
    }
    const today = todayISO();
    const isOpen = sub.status !== 'cancelled';
    const history = Array.isArray(sub.priceHistory) ? sub.priceHistory : [];
    const costPerUse = costPerUseMinor(sub);
    const nextRelative = relativeDay(sub.nextChargeOn, today);
    const trial = sub.trialEndsOn && sub.trialEndsOn === sub.nextChargeOn;

    const statusChips = h(
      'div',
      { class: 'status-chips', role: 'group', 'aria-label': t('detailStatus') },
      [
        ['active', 'statusActive'],
        ['review', 'statusReview'],
        ['cancelled', 'statusCancelled'],
      ].map(([value, key]) =>
        h(
          'button',
          {
            type: 'button',
            class: 'mk-chip',
            'aria-pressed': sub.status === value ? 'true' : 'false',
            onclick: async () => {
              const updated = setStatus(getSub() || sub, value, todayISO());
              if (updated !== sub) await commit(updated, null);
            },
          },
          t(key),
        ),
      ),
    );

    const rows = [
      detailRow(t('detailAmount'), money(sub.amountMinor)),
      detailRow(t('detailCycle'), cycleText(sub.cycle)),
      detailRow(t('detailNextCharge'), longDate(sub.nextChargeOn), nextRelative),
      trial ? detailRow(t('detailTrialEnds'), longDate(sub.trialEndsOn)) : null,
      sub.category ? detailRow(t('detailCategory'), categoryLabel(sub.category)) : null,
      sub.paymentLabel ? detailRow(t('detailPayment'), sub.paymentLabel) : null,
      sub.usesPerMonth ? detailRow(t('detailUses'), new Intl.NumberFormat(locale).format(sub.usesPerMonth)) : null,
      costPerUse !== null ? detailRow(t('detailCostPerUse'), money(costPerUse)) : null,
      sub.note ? detailRow(t('detailNote'), sub.note) : null,
    ].filter(Boolean);

    const historyRows = history
      .map((entry, index) => ({ entry, previous: index > 0 ? history[index - 1] : null }))
      .reverse()
      .map(({ entry, previous }) =>
        h(
          'div',
          { class: 'mk-row' },
          h(
            'span',
            { class: 'mk-row-main' },
            h('span', { class: 'mk-row-title' }, money(entry.amountMinor)),
            h(
              'span',
              { class: 'mk-row-detail' },
              previous ? `${longDate(entry.on)} · ${t('priceWas', { amount: money(previous.amountMinor) })}` : longDate(entry.on),
            ),
          ),
        ),
      );

    render(
      body,
      flash ? h('p', { class: 'flash', role: 'status' }, flash) : null,
      h(
        'div',
        { class: 'detail-head' },
        h('h3', { class: 'detail-name' }, sub.name),
        h('div', { class: 'badge-row' }, ...badgesFor(sub, today)),
      ),
      h('div', { class: 'mk-card detail-rows' }, rows),
      h('div', { class: 'mk-section detail-status' }, h('h4', null, t('detailStatus')), statusChips),
      h(
        'div',
        { class: 'mk-actions detail-actions' },
        isOpen
          ? h(
              'button',
              {
                type: 'button',
                class: 'mk-button block',
                onclick: async () => {
                  const current = getSub();
                  if (!current) return;
                  const rolled = rollCharge(current, todayISO());
                  await commit(rolled, t('markedPaid', { date: longDate(rolled.nextChargeOn) }));
                },
              },
              t('markPaid'),
            )
          : null,
        isOpen
          ? h('button', { type: 'button', class: 'mk-button secondary', onclick: () => openPriceSheet(sub) }, t('changePrice'))
          : null,
        h(
          'button',
          {
            type: 'button',
            class: 'mk-button secondary',
            onclick: () => {
              const current = getSub();
              close();
              if (current) openSubForm(current);
            },
          },
          t('edit'),
        ),
        h(
          'button',
          {
            type: 'button',
            class: 'mk-button danger',
            onclick: async () => {
              if (!window.confirm(t('confirmDelete', { name: sub.name }))) return;
              state.subscriptions = state.subscriptions.filter((item) => item.id !== subId);
              await persistSubscriptions();
              draw();
              close();
              toast(t('deleted'));
            },
          },
          t('delete'),
        ),
      ),
      h(
        'section',
        { class: 'mk-section detail-history' },
        h('h4', null, t('priceHistoryTitle')),
        h('div', { class: 'mk-list' }, historyRows),
      ),
    );
  }

  renderDetail();
}

// MARK: - Data view

function downloadFile(name, mime, text) {
  try {
    const blob = new Blob([text], { type: mime });
    const url = URL.createObjectURL(blob);
    const anchor = h('a', { href: url, download: name, style: 'display:none' });
    document.body.append(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
    return true;
  } catch {
    return false;
  }
}

async function offerDownload(name, mime, text) {
  if (downloadFile(name, mime, text)) toast(t('exportStarted', { name }));
  else toast((await copyText(text)) ? t('copied') : t('copyFailed'));
}

async function copyWithToast(text) {
  toast((await copyText(text)) ? t('copied') : t('copyFailed'));
}

function icsText() {
  return buildIcs(state.subscriptions, {
    from: todayISO(),
    months: 12,
    summaryLabel: (name, trial) => t(trial ? 'icsTrial' : 'icsCharge', { name }),
  });
}

async function importText(text) {
  let parsed;
  try {
    parsed = parseBackup(text);
  } catch (error) {
    toast(t(error instanceof BackupError || (error && error.code) ? error.code : 'backupInvalid'));
    return;
  }
  if (!window.confirm(t('confirmReplace'))) return;
  state.currency = parsed.settings.currency;
  state.subscriptions = parsed.subscriptions;
  await persistSettings();
  await persistSubscriptions();
  draw();
  toast(t('importDone'));
}

function currencyName(code) {
  try {
    const names = new Intl.DisplayNames([locale], { type: 'currency' });
    return names.of(code) || code;
  } catch {
    return code;
  }
}

function dataView() {
  const currencyOptions = CURRENCIES.includes(state.currency) ? CURRENCIES : [state.currency, ...CURRENCIES];
  const currencySelect = h(
    'select',
    {
      class: 'mk-select',
      'aria-label': t('currency'),
      onchange: async (event) => {
        state.currency = sanitizeCurrency(event.target.value) || 'USD';
        await persistSettings();
        draw();
        toast(t('currencyChanged'));
      },
    },
    currencyOptions.map((code) => {
      const name = currencyName(code);
      return h('option', { value: code, selected: code === state.currency }, name && name !== code ? `${code} · ${name}` : code);
    }),
  );

  const fileInput = h('input', {
    type: 'file',
    accept: 'application/json,.json',
    class: 'mk-visually-hidden',
    onchange: async (event) => {
      const file = event.target.files && event.target.files[0];
      event.target.value = '';
      if (!file) return;
      let text;
      try {
        text = await file.text();
      } catch {
        toast(t('backupInvalid'));
        return;
      }
      await importText(text);
    },
  });
  const pasteArea = h('textarea', {
    class: 'mk-textarea paste-area',
    rows: '4',
    placeholder: t('pastePlaceholder'),
    'aria-label': t('pasteBackupLabel'),
  });
  const pasteButton = h(
    'button',
    {
      type: 'button',
      class: 'mk-button secondary',
      onclick: async () => {
        const text = pasteArea.value.trim();
        if (!text) {
          toast(t('backupInvalid'));
          return;
        }
        await importText(text);
      },
    },
    t('restore'),
  );

  return [
    h(
      'section',
      { class: 'mk-section' },
      selectField(t('currency'), currencySelect),
      h('p', { class: 'mk-note' }, t('currencyHint')),
    ),
    h(
      'section',
      { class: 'mk-section' },
      h('h2', null, t('backupTitle')),
      h(
        'div',
        { class: 'mk-card export-card' },
        h(
          'div',
          { class: 'mk-actions' },
          h(
            'button',
            {
              type: 'button',
              class: 'mk-button',
              onclick: () =>
                offerDownload(exportName('json', todayISO()), 'application/json', buildBackup(snapshot(), new Date().toISOString())),
            },
            t('exportJson'),
          ),
          h(
            'button',
            {
              type: 'button',
              class: 'mk-button secondary',
              onclick: () => copyWithToast(buildBackup(snapshot(), new Date().toISOString())),
            },
            t('copyJson'),
          ),
        ),
        h('label', { class: 'mk-button secondary file-button' }, t('importJsonFile'), fileInput),
        h(
          'details',
          { class: 'paste-box' },
          h('summary', null, t('pasteBackupLabel')),
          h('div', { class: 'paste-body' }, pasteArea, h('div', { class: 'mk-actions' }, pasteButton)),
        ),
        h('hr', { class: 'divider' }),
        h(
          'div',
          { class: 'mk-actions' },
          h(
            'button',
            {
              type: 'button',
              class: 'mk-button',
              onclick: () => offerDownload(exportName('ics', todayISO()), 'text/calendar', icsText()),
            },
            t('exportIcs'),
          ),
          h('button', { type: 'button', class: 'mk-button secondary', onclick: () => copyWithToast(icsText()) }, t('copyIcs')),
        ),
        h(
          'div',
          { class: 'mk-actions' },
          h(
            'button',
            {
              type: 'button',
              class: 'mk-button',
              onclick: () => offerDownload(exportName('csv', todayISO()), 'text/csv', buildCsv(snapshot())),
            },
            t('exportCsv'),
          ),
          h(
            'button',
            {
              type: 'button',
              class: 'mk-button secondary',
              onclick: () => copyWithToast(buildCsv(snapshot())),
            },
            t('copyCsv'),
          ),
        ),
        h(
          'div',
          { class: 'mk-actions' },
          h(
            'button',
            {
              type: 'button',
              class: 'mk-button secondary',
              onclick: () => copyWithToast(buildMonthSummary(snapshot(), monthKey(todayISO()), locale, t)),
            },
            t('copyMonthSummary'),
          ),
        ),
      ),
    ),
    h(
      'section',
      { class: 'mk-section' },
      h(
        'button',
        {
          type: 'button',
          class: 'mk-button danger block-outline',
          onclick: async () => {
            if (!window.confirm(t('confirmClear'))) return;
            state.subscriptions = [];
            await persistSubscriptions();
            draw();
            toast(t('cleared'));
          },
        },
        t('clearAll'),
      ),
    ),
    h(
      'section',
      { class: 'mk-section' },
      h('h2', null, t('privacyTitle')),
      h(
        'div',
        { class: 'mk-card privacy-card' },
        h('p', null, t('privacyNote')),
        h('p', null, t('disclaimer')),
        h('p', { class: 'mk-note' }, t('storageNote')),
      ),
    ),
  ];
}

// MARK: - Shell

function draw() {
  render(
    root,
    header(t('title'), t('subtitle')),
    segments(
      [
        { id: 'overview', label: t('tabOverview') },
        { id: 'subs', label: t('tabSubs') },
        { id: 'data', label: t('tabData') },
      ],
      state.tab,
      (id) => {
        state.tab = id;
        prefs.set('renewals.tab', id);
        draw();
      },
      t('tabsLabel'),
    ),
    state.tab === 'overview' ? overviewView(todayISO()) : state.tab === 'subs' ? subsView(todayISO()) : dataView(),
  );
}

draw();
host.ready();
