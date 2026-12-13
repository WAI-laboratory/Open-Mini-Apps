import { copyText, createI18n, h, header, host, openSheet, prefs, render, segments, toast } from './kit/kit.js';
import { openStore } from './kit/store.js';
import { STRINGS } from './strings.js';
import {
  addDays,
  addMonths,
  addYears,
  dLabel,
  dayCount,
  daysBetween,
  daysUntil,
  formatDate,
  nextMilestone,
  targetDate,
  isValidISODate,
  monthsAndDays,
  sortEvents,
  todayISO,
  weeksAndDays,
} from './dates.js';

const t = createI18n(STRINGS);
document.documentElement.lang = t.locale;
document.title = t('title');
const locale = host.locale || t.locale;
// "D-12 / D-Day / D+30" is how Korea counts days; English shows "12 days left".
const dStyle = t.locale === 'ko';
const EMOJI = ['✈️', '🎂', '💍', '📚', '🎓', '🏖️', '🎄', '🏃', '💼', '❤️', '🎉', '🏥'];

// Schema 2 (1.1.0) adds yearly repeats and first-day-as-day-1 counting.
// Dates saved by 1.0.0 are kept and gain the defaults.
const store = await openStore({
  keys: ['events'],
  schema: 2,
  migrations: {
    2: async (s) => {
      const events = (await s.get('events')) || [];
      await s.set(
        'events',
        events.map((event) => ({ repeat: 'none', countFromOne: false, ...event })),
      );
    },
  },
});
const state = {
  tab: prefs.get('countdowns.tab', 'list'),
  events: (await store.get('events')) || [],
  today: todayISO(),
  calc: prefs.get('countdowns.calc', null) || { start: todayISO(), end: addDays(todayISO(), 100), includeEnd: false, base: todayISO(), amount: '100', unit: 'days' },
};

const root = document.getElementById('app');

async function saveEvents() {
  await store.set('events', state.events);
}

function newId() {
  return typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

/** The big label on a row: "D-12" in Korean, "12" (with "days left" under it) or "Today" in English. */
function bigLabel(days) {
  if (dStyle) return dLabel(days);
  return days === 0 ? t('today') : Math.abs(days).toLocaleString(locale);
}

/** The line under the big label. */
function underLabel(days) {
  if (dStyle) return countText(days);
  if (days === 0) return null;
  if (days > 0) return days === 1 ? t('unitDayLeft') : t('unitDaysLeft');
  return days === -1 ? t('unitDayAgo') : t('unitDaysAgo');
}

function countText(days) {
  if (days === 0) return t('today');
  if (days > 0) return days === 1 ? t('dayLeft') : t('daysLeft', { n: days.toLocaleString(locale) });
  return days === -1 ? t('dayAgo') : t('daysAgo', { n: (-days).toLocaleString(locale) });
}

/** One line for copying to a message: emoji, name, count and date. */
function eventLine(event) {
  const days = daysUntil(event, state.today);
  const counting = event.countFromOne && event.repeat !== 'yearly' && days <= 0;
  const when = counting ? t('dayN', { n: dayCount(event.date, state.today).toLocaleString(locale) }) : countText(days);
  const date = event.repeat === 'yearly' ? t('everyYear', { date: formatDate(targetDate(event, state.today), locale) }) : formatDate(event.date, locale);
  return `${event.emoji || '📅'} ${event.title} — ${when} · ${date}`;
}

// MARK: - Countdown list

function eventRow(event) {
  const days = daysUntil(event, state.today);
  const counting = event.countFromOne && event.repeat !== 'yearly' && days <= 0;
  const label = counting ? t('dayN', { n: dayCount(event.date, state.today).toLocaleString(locale) }) : bigLabel(days);
  let detail = formatDate(event.date, locale);
  if (event.repeat === 'yearly') detail = t('everyYear', { date: formatDate(targetDate(event, state.today), locale) });
  const milestone = counting ? nextMilestone(event.date, state.today) : null;
  return h(
    'li',
    null,
    h(
      'button',
      { type: 'button', class: `mk-row event ${days < 0 ? 'past' : days === 0 ? 'now' : ''} ${counting ? 'counting' : ''}`, onclick: () => editEvent(event) },
      h('span', { class: 'event-emoji', 'aria-hidden': 'true' }, event.emoji || '📅'),
      h(
        'span',
        { class: 'mk-row-main' },
        h('span', { class: 'mk-row-title' }, event.title),
        h('span', { class: 'mk-row-detail' }, detail),
        milestone ? h('span', { class: 'mk-row-detail' }, t('milestone', { n: milestone.day.toLocaleString(locale), date: formatDate(milestone.date, locale) })) : null,
      ),
      h('span', { class: 'event-count' }, h('span', { class: 'd-label' }, label), counting || underLabel(days) === null ? null : h('span', { class: 'mk-row-detail' }, underLabel(days))),
    ),
  );
}

function listView() {
  const sorted = sortEvents(state.events, state.today);
  const copyAll = sorted.length
    ? h(
        'button',
        {
          type: 'button',
          class: 'mk-button secondary',
          onclick: async () => toast((await copyText(sorted.map(eventLine).join('\n'))) ? t('copied') : t('copyFailed')),
        },
        t('copyAll'),
      )
    : null;
  return [
    h(
      'div',
      { class: sorted.length ? 'list-actions' : 'mk-actions' },
      h('button', { type: 'button', class: 'mk-button block add-event', onclick: () => editEvent(null) }, `＋ ${t('add')}`),
      copyAll,
    ),
    sorted.length
      ? h('ul', { class: 'mk-list', 'aria-label': t('tabCountdowns') }, sorted.map(eventRow))
      : h('div', { class: 'mk-empty' }, h('strong', null, t('emptyTitle')), t('emptyBody')),
  ];
}

async function editEvent(existing) {
  const title = h('input', { class: 'mk-input', type: 'text', maxlength: '60', placeholder: t('namePlaceholder'), value: existing ? existing.title : '', enterkeyhint: 'done' });
  const date = h('input', { class: 'mk-input', type: 'date', value: existing ? existing.date : addDays(state.today, 30) });
  let emoji = existing ? existing.emoji || '' : '';
  const yearly = h('input', { type: 'checkbox', checked: existing ? existing.repeat === 'yearly' : false });
  const fromOne = h('input', { type: 'checkbox', checked: existing ? Boolean(existing.countFromOne) : false });
  const error = h('p', { class: 'mk-error', role: 'alert' });
  const picker = h('div', { class: 'emoji-picker', role: 'radiogroup', 'aria-label': t('emoji') });
  const drawPicker = () =>
    render(
      picker,
      ['', ...EMOJI].map((value) =>
        h(
          'button',
          {
            type: 'button',
            role: 'radio',
            'aria-checked': value === emoji ? 'true' : 'false',
            'aria-label': value || t('noEmoji'),
            onclick: () => {
              emoji = value;
              drawPicker();
            },
          },
          value || '∅',
        ),
      ),
    );
  drawPicker();

  const body = h(
    'div',
    null,
    h('label', { class: 'mk-field' }, h('span', null, t('name')), title),
    h('label', { class: 'mk-field' }, h('span', null, t('date')), date),
    h('div', { class: 'mk-field' }, h('span', null, t('emoji')), picker),
    h(
      'div',
      { class: 'mk-card options' },
      h('label', { class: 'mk-toggle' }, h('span', null, t('repeatYearly')), yearly),
      h('p', { class: 'mk-note' }, t('repeatYearlyHelp')),
      h('label', { class: 'mk-toggle' }, h('span', null, t('countFromOne')), fromOne),
      h('p', { class: 'mk-note' }, t('countFromOneHelp')),
    ),
    error,
    existing
      ? h(
          'div',
          { class: 'sheet-actions' },
          h(
            'button',
            {
              type: 'button',
              class: 'mk-button secondary block',
              onclick: async () => {
                const ok = await copyText(eventLine(existing));
                body.closest('dialog').querySelector('.mk-sheet-header button').click();
                toast(ok ? t('copied') : t('copyFailed'));
              },
            },
            t('copy'),
          ),
          h(
            'button',
            {
              type: 'button',
              class: 'mk-button danger block',
              onclick: async () => {
                if (!window.confirm(t('deleteConfirm', { title: existing.title }))) return;
                state.events = state.events.filter((e) => e.id !== existing.id);
                await saveEvents();
                body.closest('dialog').querySelector('.mk-sheet-header button').click();
                toast(t('deleted'));
                draw();
              },
            },
            t('delete'),
          ),
        )
      : null,
  );

  const result = await openSheet({
    title: existing ? t('editDate') : t('newDate'),
    cancel: t('cancel'),
    confirm: t('save'),
    body,
    onConfirm: () => {
      const name = title.value.trim();
      if (!name) {
        error.textContent = t('nameRequired');
        title.focus();
        return false;
      }
      if (!isValidISODate(date.value)) {
        error.textContent = t('dateRequired');
        date.focus();
        return false;
      }
      return { title: name.slice(0, 60), date: date.value, emoji, repeat: yearly.checked ? 'yearly' : 'none', countFromOne: fromOne.checked };
    },
  });
  if (!result) return;
  if (existing) {
    state.events = state.events.map((e) => (e.id === existing.id ? { ...e, ...result, updatedAt: new Date().toISOString() } : e));
  } else {
    state.events = [...state.events, { id: newId(), ...result, createdAt: new Date().toISOString() }];
  }
  await saveEvents();
  toast(t('saved'));
  draw();
}

// MARK: - Calculator

function calculatorView() {
  const c = state.calc;
  const remember = () => prefs.set('countdowns.calc', c);

  const betweenResult = h('output', { class: 'mk-output calc-result', 'aria-live': 'polite' });
  const shiftResult = h('output', { class: 'mk-output calc-result', 'aria-live': 'polite' });

  const updateBetween = () => {
    if (!isValidISODate(c.start) || !isValidISODate(c.end)) {
      betweenResult.textContent = '—';
      return;
    }
    let days = daysBetween(c.start, c.end);
    if (c.includeEnd) days += days >= 0 ? 1 : -1;
    const wd = weeksAndDays(days);
    const md = monthsAndDays(c.start, c.includeEnd ? addDays(c.end, days >= 0 ? 1 : -1) : c.end);
    betweenResult.textContent = [
      t('resultDays', { n: days.toLocaleString(locale) }),
      t('resultWeeks', { w: wd.weeks, d: wd.days }),
      t('resultMonths', { m: md.months, d: md.days }),
    ].join('\n');
  };

  const updateShift = () => {
    const amount = Number.parseInt(c.amount, 10);
    if (!isValidISODate(c.base) || !Number.isFinite(amount) || Math.abs(amount) > 100000) {
      shiftResult.textContent = '—';
      return;
    }
    const target =
      c.unit === 'weeks' ? addDays(c.base, amount * 7) : c.unit === 'months' ? addMonths(c.base, amount) : c.unit === 'years' ? addYears(c.base, amount) : addDays(c.base, amount);
    shiftResult.textContent = `${formatDate(target, locale, { year: 'numeric', month: 'long', day: 'numeric', weekday: 'long' })}\n${dStyle ? dLabel(daysBetween(state.today, target)) : countText(daysBetween(state.today, target))}`;
  };

  const dateInput = (key, onChange) =>
    h('input', {
      class: 'mk-input',
      type: 'date',
      value: c[key],
      oninput: (event) => {
        c[key] = event.target.value;
        remember();
        onChange();
      },
    });

  const view = [
    h(
      'section',
      { class: 'mk-section' },
      h('h2', null, t('between')),
      h(
        'div',
        { class: 'mk-card' },
        h('div', { class: 'pair' }, h('label', { class: 'mk-field' }, h('span', null, t('start')), dateInput('start', updateBetween)), h('label', { class: 'mk-field' }, h('span', null, t('end')), dateInput('end', updateBetween))),
        h(
          'label',
          { class: 'mk-toggle' },
          h('span', null, t('includeEnd')),
          h('input', {
            type: 'checkbox',
            checked: c.includeEnd,
            onchange: (event) => {
              c.includeEnd = event.target.checked;
              remember();
              updateBetween();
            },
          }),
        ),
        betweenResult,
      ),
    ),
    h(
      'section',
      { class: 'mk-section' },
      h('h2', null, t('addSubtract')),
      h(
        'div',
        { class: 'mk-card' },
        h('label', { class: 'mk-field' }, h('span', null, t('start')), dateInput('base', updateShift)),
        h(
          'div',
          { class: 'pair' },
          h(
            'label',
            { class: 'mk-field' },
            h('span', null, t('amount')),
            h('input', {
              class: 'mk-input',
              type: 'text',
              inputmode: 'numeric',
              value: c.amount,
              oninput: (event) => {
                c.amount = event.target.value.replace(/[^0-9-]/g, '');
                remember();
                updateShift();
              },
            }),
          ),
          h(
            'label',
            { class: 'mk-field' },
            h('span', null, t('unit')),
            h(
              'select',
              {
                class: 'mk-select',
                onchange: (event) => {
                  c.unit = event.target.value;
                  remember();
                  updateShift();
                },
              },
              ['days', 'weeks', 'months', 'years'].map((unit) => h('option', { value: unit, selected: unit === c.unit }, t(`unit${unit[0].toUpperCase()}${unit.slice(1)}`))),
            ),
          ),
        ),
        h('span', { class: 'mk-visually-hidden' }, t('resultDate')),
        shiftResult,
      ),
    ),
  ];
  updateBetween();
  updateShift();
  return view;
}

// MARK: - Shell

function draw() {
  render(
    root,
    header(t('title'), t('subtitle')),
    segments(
      [
        { id: 'list', label: t('tabCountdowns') },
        { id: 'calc', label: t('tabCalculator') },
      ],
      state.tab,
      (id) => {
        state.tab = id;
        prefs.set('countdowns.tab', id);
        draw();
      },
      t('tabs'),
    ),
    store.volatile ? h('p', { class: 'mk-note', role: 'status' }, t('storageVolatile')) : null,
    state.tab === 'calc' ? calculatorView() : listView(),
  );
}

// Counts move at midnight; refresh when the app comes back.
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible') return;
  const today = todayISO();
  if (today !== state.today) {
    state.today = today;
    draw();
  }
});

draw();
host.ready();
