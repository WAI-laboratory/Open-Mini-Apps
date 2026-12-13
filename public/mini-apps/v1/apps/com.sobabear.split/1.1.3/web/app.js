import { copyText, createI18n, h, header, host, openSheet, prefs, render, segments, toast } from './kit/kit.js';
import { openStore } from './kit/store.js';
import { STRINGS } from './strings.js';
import {
  CURRENCIES,
  MAX_PEOPLE,
  currencyDigits,
  defaultCurrency,
  defaultTip,
  evenSplit,
  formatMoney,
  itemizedSplit,
  parseAmount,
  roundingSteps,
  shareGroups,
  tipGuide,
  tipPresets,
  toMinor,
} from './split.js';

const t = createI18n(STRINGS);
document.documentElement.lang = t.locale;
document.title = t('title');
const locale = host.locale || t.locale;
const MAX_ITEMS = 60;

const newId = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}`);

const store = await openStore({ schema: 1, keys: ['even', 'currency', 'itemized'] });
const savedEven = (await store.get('even')) || {};
const startCurrency = (await store.get('currency')) || (CURRENCIES.includes(host.currency) ? host.currency : defaultCurrency(locale));
const state = {
  tab: prefs.get('split.tab', 'even'),
  currency: startCurrency,
  even: {
    bill: savedEven.bill ?? '',
    tip: savedEven.tip ?? defaultTip(startCurrency),
    tipText: savedEven.tipText ?? '',
    customTip: savedEven.customTip ?? false,
    people: savedEven.people ?? 2,
    round: savedEven.round ?? 0,
  },
  itemized: (await store.get('itemized')) || {
    people: [
      { id: newId(), name: t('personN', { n: 1 }) },
      { id: newId(), name: t('personN', { n: 2 }) },
    ],
    items: [],
    tip: defaultTip(startCurrency),
    tipText: '',
    customTip: false,
    fee: '',
  },
};
if (!CURRENCIES.includes(state.currency)) state.currency = 'USD';

const root = document.getElementById('app');
const money = (minor) => formatMoney(minor, state.currency, locale);
const digits = () => currencyDigits(state.currency);

// Written on every change, not debounced: a write queued for later is lost if
// Snapnote closes the app first. IndexedDB applies the writes in order.
function persist() {
  store.set('even', state.even);
  store.set('itemized', state.itemized);
  store.set('currency', state.currency);
}

async function copySummary(text) {
  toast((await copyText(text)) ? t('copied') : t('copyFailed'));
}

/** The tip percent a form holds, or NaN when the custom field is not a percent. */
function tipPercent(form) {
  if (!form.customTip) return form.tip;
  const value = Number(String(form.tipText).replace(',', '.').trim() || '0');
  return Number.isFinite(value) && value >= 0 && value <= 100 ? value : NaN;
}

/** `pressed` null makes a plain button rather than a toggle. */
function chip(label, pressed, onclick, extra = {}) {
  const ariaPressed = pressed === null ? null : pressed ? 'true' : 'false';
  return h('button', { type: 'button', class: 'mk-chip', 'aria-pressed': ariaPressed, onclick, ...extra }, label);
}

function tipGuideText(guide) {
  if (guide.note === 'none') return t('tipGuideNone');
  if (guide.note === 'service') return t('tipGuideService', { percent: guide.typical });
  if (guide.note === 'optional') return t('tipGuideOptional', { percent: guide.typical });
  return t('tipGuideTypical', { percent: guide.typical });
}

function tipControls(form, onChange) {
  const custom = h('input', {
    class: 'mk-input tip-input',
    type: 'text',
    inputmode: 'decimal',
    placeholder: '12.5',
    'aria-label': t('tipCustomLabel'),
    value: form.tipText,
    oninput: (event) => {
      form.tipText = event.target.value;
      persist();
      onChange(false);
    },
  });
  const guide = tipGuide(state.currency);
  return h(
    'div',
    { class: 'mk-field' },
    h('span', null, t('tip')),
    h(
      'div',
      { class: 'mk-chips wrap', role: 'group', 'aria-label': t('tip') },
      tipPresets(state.currency).map((p) =>
        chip(`${p}%`, !form.customTip && form.tip === p, () => {
          form.customTip = false;
          form.tip = p;
          persist();
          onChange(true);
        }),
      ),
      chip(t('tipCustom'), form.customTip, () => {
        form.customTip = true;
        persist();
        onChange(true);
      }),
    ),
    guide ? h('p', { class: 'mk-note tip-guide' }, tipGuideText(guide)) : null,
    form.customTip ? h('div', { class: 'tip-custom' }, custom, h('span', { 'aria-hidden': 'true' }, '%')) : null,
  );
}

function currencyField() {
  let names;
  try {
    names = new Intl.DisplayNames([locale], { type: 'currency' });
  } catch {
    names = null;
  }
  return h(
    'label',
    { class: 'mk-field' },
    h('span', null, t('currency')),
    h(
      'select',
      {
        class: 'mk-select',
        onchange: (event) => {
          state.currency = event.target.value;
          // A tip that is not one of the new currency's chips moves to "Other" instead of vanishing.
          for (const form of [state.even, state.itemized]) {
            if (!form.customTip && !tipPresets(state.currency).includes(form.tip)) {
              form.customTip = true;
              form.tipText = String(form.tip);
            }
          }
          const steps = roundingSteps(state.currency);
          if (!steps.includes(state.even.round)) state.even.round = 0;
          persist();
          draw();
        },
      },
      CURRENCIES.map((code) => h('option', { value: code, selected: code === state.currency }, names ? `${code} · ${names.of(code)}` : code)),
    ),
  );
}

// MARK: - Even

const evenResult = h('section', { class: 'mk-card result', 'aria-live': 'polite' });

function drawEvenResult() {
  const form = state.even;
  if (!String(form.bill).trim()) {
    render(evenResult, h('p', { class: 'mk-note center' }, t('enterBill')));
    return;
  }
  const bill = parseAmount(form.bill, digits());
  const percent = tipPercent(form);
  if (Number.isNaN(bill)) {
    render(evenResult, h('p', { class: 'mk-error' }, t('badAmount')));
    return;
  }
  if (Number.isNaN(percent)) {
    render(evenResult, h('p', { class: 'mk-error' }, t('badPercent')));
    return;
  }
  const roundTo = form.round ? toMinor(form.round, digits()) : 0;
  const result = evenSplit({ bill, tipPercent: percent, people: form.people, roundTo });
  const groups = shareGroups(result.shares);
  let summary;
  if (result.surplus > 0) summary = t('summaryEvenRounded', { total: money(result.total), n: form.people, each: money(result.each), surplus: money(result.surplus) });
  else if (groups.length > 1) summary = t('summaryEvenUneven', { total: money(result.total), n: form.people, groups: groups.map((g) => t('unevenLine', { a: money(g.amount), n: g.count })).join(', ') });
  else summary = t('summaryEven', { total: money(result.total), n: form.people, each: money(result.each) });

  render(
    evenResult,
    h('p', { class: 'result-label' }, t('perPerson')),
    h('output', { class: 'result-amount' }, money(result.each)),
    groups.length > 1 ? h('p', { class: 'result-line' }, groups.map((g) => t('unevenLine', { a: money(g.amount), n: g.count })).join(' · ')) : null,
    h(
      'p',
      { class: 'result-line muted' },
      [result.tip > 0 ? t('tipLine', { amount: money(result.tip) }) : null, t('totalLine', { amount: money(result.total) })].filter(Boolean).join(' · '),
    ),
    result.surplus > 0 ? h('p', { class: 'result-line surplus' }, t('surplus', { amount: money(result.surplus) })) : null,
    h('div', { class: 'mk-actions center-actions' }, h('button', { type: 'button', class: 'mk-button secondary', onclick: () => copySummary(summary) }, t('copy'))),
  );
}

function evenView() {
  const form = state.even;
  const bill = h('input', {
    class: 'mk-input bill-input',
    type: 'text',
    inputmode: 'decimal',
    placeholder: t('billPlaceholder'),
    value: form.bill,
    'aria-label': t('bill'),
    oninput: (event) => {
      form.bill = event.target.value;
      persist();
      drawEvenResult();
    },
  });
  const setPeople = (n) => {
    form.people = Math.min(MAX_PEOPLE, Math.max(1, n));
    persist();
    draw();
  };
  const steps = roundingSteps(state.currency);
  drawEvenResult();
  return [
    h('label', { class: 'mk-field' }, h('span', null, t('bill')), bill),
    tipControls(form, (full) => (full ? draw() : drawEvenResult())),
    h(
      'div',
      { class: 'mk-field' },
      h('span', null, t('people')),
      h(
        'div',
        { class: 'stepper' },
        h('button', { type: 'button', class: 'mk-button secondary', 'aria-label': t('fewer'), disabled: form.people <= 1, onclick: () => setPeople(form.people - 1) }, '−'),
        h('output', { class: 'stepper-value', 'aria-live': 'polite' }, form.people.toLocaleString(locale)),
        h('button', { type: 'button', class: 'mk-button secondary', 'aria-label': t('more'), disabled: form.people >= MAX_PEOPLE, onclick: () => setPeople(form.people + 1) }, '+'),
      ),
    ),
    h(
      'div',
      { class: 'mk-field' },
      h('span', null, t('rounding')),
      h(
        'div',
        { class: 'mk-chips wrap', role: 'group', 'aria-label': t('rounding') },
        chip(t('exact'), form.round === 0, () => {
          form.round = 0;
          persist();
          draw();
        }),
        steps.map((unit) =>
          chip(t('roundUp', { unit: money(toMinor(unit, digits())) }), form.round === unit, () => {
            form.round = unit;
            persist();
            draw();
          }),
        ),
      ),
    ),
    evenResult,
  ];
}

// MARK: - By item

const itemsResult = h('section', { class: 'result-block', 'aria-live': 'polite' });

function personName(id) {
  const person = state.itemized.people.find((p) => p.id === id);
  return person ? person.name : '';
}

function drawItemsResult() {
  const data = state.itemized;
  const d = digits();
  const fee = String(data.fee).trim() ? parseAmount(data.fee, d) : 0;
  const percent = tipPercent(data);
  if (Number.isNaN(fee)) {
    render(itemsResult, h('p', { class: 'mk-error' }, t('badAmount')));
    return;
  }
  if (Number.isNaN(percent)) {
    render(itemsResult, h('p', { class: 'mk-error' }, t('badPercent')));
    return;
  }
  const items = data.items.map((item) => ({ price: parseAmount(item.price, d), shares: item.shares })).filter((item) => !Number.isNaN(item.price));
  if (!items.length && !fee) {
    render(itemsResult, null);
    return;
  }
  const result = itemizedSplit({ people: data.people, items, tipPercent: percent, fee });
  const summary = [...result.rows.map((row) => `${row.name}: ${money(row.total)}`), t('grandTotal', { amount: money(result.total) })].join('\n');
  render(
    itemsResult,
    h('section', { class: 'mk-section' }, h('h2', null, t('whoPays'))),
    h(
      'ul',
      { class: 'mk-list' },
      result.rows.map((row) =>
        h(
          'li',
          { class: 'mk-row person-total' },
          h(
            'span',
            { class: 'mk-row-main' },
            h('span', { class: 'mk-row-title' }, row.name),
            h('span', { class: 'mk-row-detail' }, t('personDetail', { items: money(row.items), tip: money(row.tip), fee: money(row.fee) })),
          ),
          h('span', { class: 'amount' }, money(row.total)),
        ),
      ),
    ),
    h(
      'p',
      { class: 'result-line grand' },
      [t('subtotal', { amount: money(result.subtotal) }), result.tip ? t('tipLine', { amount: money(result.tip) }) : null, t('grandTotal', { amount: money(result.total) })]
        .filter(Boolean)
        .join(' · '),
    ),
    h('div', { class: 'mk-actions center-actions' }, h('button', { type: 'button', class: 'mk-button secondary', onclick: () => copySummary(summary) }, t('copy'))),
  );
}

async function editPerson(person) {
  const data = state.itemized;
  const input = h('input', { class: 'mk-input', type: 'text', maxlength: '24', value: person.name, enterkeyhint: 'done' });
  const remove = h(
    'button',
    {
      type: 'button',
      class: 'mk-button danger block',
      onclick: (event) => {
        if (data.people.length <= 1) {
          toast(t('keepOne'));
          return;
        }
        if (!window.confirm(t('removeConfirm', { name: person.name }))) return;
        data.people = data.people.filter((p) => p.id !== person.id);
        data.items = data.items.map((item) => ({ ...item, shares: item.shares.filter((id) => id !== person.id) }));
        persist();
        event.target.closest('dialog').querySelector('.mk-sheet-header button').click();
        draw();
      },
    },
    t('remove', { name: person.name }),
  );
  const result = await openSheet({
    title: t('personName'),
    cancel: t('cancel'),
    confirm: t('save'),
    body: h('div', null, h('label', { class: 'mk-field' }, h('span', null, t('personName')), input), remove),
    onConfirm: () => input.value.trim() || person.name,
  });
  if (!result) return;
  data.people = data.people.map((p) => (p.id === person.id ? { ...p, name: result.slice(0, 24) } : p));
  persist();
  draw();
}

async function editItem(existing) {
  const data = state.itemized;
  let shares = existing ? existing.shares.filter((id) => data.people.some((p) => p.id === id)) : data.people.map((p) => p.id);
  if (!shares.length) shares = data.people.map((p) => p.id);
  const name = h('input', { class: 'mk-input', type: 'text', maxlength: '40', placeholder: t('itemPlaceholder'), value: existing ? existing.name : '', enterkeyhint: 'next' });
  const price = h('input', { class: 'mk-input', type: 'text', inputmode: 'decimal', placeholder: '0', value: existing ? existing.price : '' });
  const who = h('div', { class: 'mk-chips wrap', role: 'group', 'aria-label': t('sharedBy') });
  const error = h('p', { class: 'mk-error', role: 'alert' });
  const drawWho = () => {
    const all = shares.length === data.people.length;
    render(
      who,
      chip(t('everyone'), all, () => {
        shares = all ? [] : data.people.map((p) => p.id);
        drawWho();
      }),
      data.people.map((p) =>
        chip(p.name, shares.includes(p.id), () => {
          shares = shares.includes(p.id) ? shares.filter((id) => id !== p.id) : [...shares, p.id];
          drawWho();
        }),
      ),
    );
  };
  drawWho();
  const body = h(
    'div',
    null,
    h('label', { class: 'mk-field' }, h('span', null, t('itemName')), name),
    h('label', { class: 'mk-field' }, h('span', null, t('price')), price),
    h('div', { class: 'mk-field' }, h('span', null, t('sharedBy')), who),
    error,
    existing
      ? h(
          'button',
          {
            type: 'button',
            class: 'mk-button danger block',
            onclick: (event) => {
              data.items = data.items.filter((item) => item.id !== existing.id);
              persist();
              event.target.closest('dialog').querySelector('.mk-sheet-header button').click();
              draw();
            },
          },
          t('deleteItem'),
        )
      : null,
  );
  const result = await openSheet({
    title: existing ? t('editItem') : t('newItem'),
    cancel: t('cancel'),
    confirm: t('save'),
    body,
    onConfirm: () => {
      if (!name.value.trim()) {
        error.textContent = t('itemRequired');
        return false;
      }
      if (Number.isNaN(parseAmount(price.value, digits()))) {
        error.textContent = t('badAmount');
        return false;
      }
      if (!shares.length) {
        error.textContent = t('pickSomeone');
        return false;
      }
      return { name: name.value.trim().slice(0, 40), price: price.value.trim(), shares };
    },
  });
  if (!result) return;
  if (existing) data.items = data.items.map((item) => (item.id === existing.id ? { ...item, ...result } : item));
  else data.items = [...data.items, { id: newId(), ...result }];
  persist();
  draw();
}

function itemsView() {
  const data = state.itemized;
  const d = digits();
  const fee = h('input', {
    class: 'mk-input',
    type: 'text',
    inputmode: 'decimal',
    placeholder: '0',
    value: data.fee,
    'aria-label': t('fee'),
    oninput: (event) => {
      data.fee = event.target.value;
      persist();
      drawItemsResult();
    },
  });
  drawItemsResult();
  return [
    h(
      'div',
      { class: 'mk-field' },
      h('span', null, t('people')),
      h(
        'div',
        { class: 'mk-chips wrap', role: 'group', 'aria-label': t('people') },
        data.people.map((p) => chip(p.name, null, () => editPerson(p), { class: 'mk-chip person', 'aria-label': t('renameOrRemove', { name: p.name }) })),
        data.people.length < MAX_PEOPLE
          ? chip(`＋ ${t('addPerson')}`, null, () => {
              data.people = [...data.people, { id: newId(), name: t('personN', { n: data.people.length + 1 }) }];
              persist();
              draw();
            })
          : null,
      ),
    ),
    h('section', { class: 'mk-section' }, h('h2', null, t('items'))),
    data.items.length
      ? h(
          'ul',
          { class: 'mk-list' },
          data.items.map((item) => {
            const everyone = item.shares.length === data.people.length;
            const detail = everyone ? t('everyone') : item.shares.length <= 3 ? item.shares.map(personName).join(', ') : t('sharedCount', { n: item.shares.length });
            const amount = parseAmount(item.price, d);
            return h(
              'li',
              null,
              h(
                'button',
                { type: 'button', class: 'mk-row item-row', onclick: () => editItem(item) },
                h('span', { class: 'mk-row-main' }, h('span', { class: 'mk-row-title' }, item.name), h('span', { class: 'mk-row-detail' }, detail)),
                h('span', { class: 'mk-row-value' }, Number.isNaN(amount) ? '—' : money(amount)),
              ),
            );
          }),
        )
      : h('p', { class: 'mk-note' }, t('noItems')),
    h(
      'div',
      { class: 'mk-actions' },
      h(
        'button',
        {
          type: 'button',
          class: 'mk-button secondary block',
          disabled: data.items.length >= MAX_ITEMS,
          onclick: () => editItem(null),
        },
        `＋ ${t('addItem')}`,
      ),
    ),
    tipControls(data, (full) => (full ? draw() : drawItemsResult())),
    h('label', { class: 'mk-field' }, h('span', null, t('fee')), fee),
    h('p', { class: 'mk-note fee-help' }, t('feeHelp')),
    itemsResult,
  ];
}

// MARK: - Shell

function draw() {
  render(
    root,
    header(t('title'), t('subtitle')),
    segments(
      [
        { id: 'even', label: t('tabEven') },
        { id: 'items', label: t('tabItems') },
      ],
      state.tab,
      (id) => {
        state.tab = id;
        prefs.set('split.tab', id);
        draw();
      },
      t('tabs'),
    ),
    currencyField(),
    state.tab === 'items' ? itemsView() : evenView(),
    h('p', { class: 'mk-note' }, t('stored')),
  );
}

draw();
host.ready();
