import { copyText, createI18n, h, header, host, prefs, render, segments, toast } from './kit/kit.js';
import { openStore } from './kit/store.js';
import { STRINGS } from './strings.js';
import {
  DICE_SIDES,
  MAX_DICE,
  MAX_NUMBERS,
  checkDraw,
  cryptoSource,
  drawNumbers,
  flipCoin,
  makeTeams,
  parseOptions,
  pickOne,
  remainingOptions,
  rollDice,
  shuffle,
  teamsText,
} from './random.js';

const t = createI18n(STRINGS);
document.documentElement.lang = t.locale;
document.title = t('title');
const locale = host.locale || t.locale;
const rng = cryptoSource();
// Korea's lottery is 6 of 1–45, a handy default there; elsewhere one number from 1–100.
const lotto = t.locale === 'ko';

// Settings and lists people typed are kept; results and history are not.
const store = await openStore({ schema: 1, keys: ['settings'] });
const saved = (await store.get('settings')) || {};
const state = {
  tab: prefs.get('pick.tab', 'coin'),
  fresh: false,
  coin: { last: null, heads: 0, tails: 0 },
  dice: { count: saved.diceCount || 2, sides: saved.diceSides || 6, last: null },
  number: {
    min: saved.min ?? '1',
    max: saved.max ?? (lotto ? '45' : '100'),
    count: saved.count ?? (lotto ? '6' : '1'),
    unique: saved.unique ?? true,
    last: null,
    error: null,
  },
  list: { text: saved.listText ?? '', removePicked: saved.removePicked ?? false, picked: saved.picked || [], last: null, order: null, error: null },
  teams: { text: saved.teamText ?? '', count: saved.teamCount || 2, last: null, error: null },
  history: [],
};

const root = document.getElementById('app');

// Written on every change, not debounced: a write queued for later is lost if
// Snapnote closes the app first. IndexedDB applies the writes in order.
function persist() {
  store.set('settings', {
    diceCount: state.dice.count,
    diceSides: state.dice.sides,
    min: state.number.min,
    max: state.number.max,
    count: state.number.count,
    unique: state.number.unique,
    listText: state.list.text,
    removePicked: state.list.removePicked,
    picked: state.list.picked,
    teamText: state.teams.text,
    teamCount: state.teams.count,
  });
}

function remember(tool, text) {
  state.history = [{ tool, text }, ...state.history].slice(0, 8);
}

function show() {
  state.fresh = true;
  draw();
  state.fresh = false;
}

const fmt = (n) => n.toLocaleString(locale);

function chipRow(label, values, selected, onPick, format = String) {
  return h(
    'div',
    { class: 'mk-field' },
    h('span', null, label),
    h(
      'div',
      { class: 'mk-chips', role: 'group', 'aria-label': label },
      values.map((value) =>
        h('button', { type: 'button', class: 'mk-chip', 'aria-pressed': value === selected ? 'true' : 'false', onclick: () => onPick(value) }, format(value)),
      ),
    ),
  );
}

function resultCard(...children) {
  return h('section', { class: `mk-card result-card ${state.fresh ? 'fresh' : ''}`, 'aria-live': 'polite' }, ...children);
}

function primary(label, onclick) {
  return h('div', { class: 'mk-actions' }, h('button', { type: 'button', class: 'mk-button block big', onclick }, label));
}

async function copy(text) {
  toast((await copyText(text)) ? t('copied') : t('copyFailed'));
}

// MARK: - Coin

function coinView() {
  const { last, heads, tails } = state.coin;
  return [
    resultCard(
      h('div', { class: `coin ${last || 'idle'}` }, last ? t(last) : '?'),
      h('p', { class: 'mk-note center' }, t('tally', { h: fmt(heads), t: fmt(tails) })),
    ),
    primary(t('flip'), () => {
      const side = flipCoin(rng);
      state.coin.last = side;
      state.coin[side] += 1;
      remember(t('tabCoin'), t(side));
      show();
    }),
    heads + tails > 0
      ? h(
          'div',
          { class: 'mk-actions' },
          h(
            'button',
            {
              type: 'button',
              class: 'mk-button secondary',
              onclick: () => {
                state.coin = { last: null, heads: 0, tails: 0 };
                draw();
              },
            },
            t('reset'),
          ),
        )
      : null,
  ];
}

// MARK: - Dice

function diceView() {
  const { count, sides, last } = state.dice;
  return [
    chipRow(t('diceCount'), Array.from({ length: MAX_DICE }, (_, i) => i + 1), count, (value) => {
      state.dice.count = value;
      state.dice.last = null;
      persist();
      draw();
    }),
    chipRow(
      t('diceSides'),
      DICE_SIDES,
      sides,
      (value) => {
        state.dice.sides = value;
        state.dice.last = null;
        persist();
        draw();
      },
      (n) => `d${n}`,
    ),
    resultCard(
      h(
        'div',
        { class: 'dice' },
        (last || Array.from({ length: count }, () => null)).map((n) => h('span', { class: `die ${n === null ? 'idle' : ''}` }, n === null ? '–' : fmt(n))),
      ),
      last && last.length > 1 ? h('p', { class: 'mk-note center total' }, t('total', { n: fmt(last.reduce((a, b) => a + b, 0)) })) : null,
    ),
    primary(t('roll'), () => {
      state.dice.last = rollDice(count, sides, rng);
      const sum = state.dice.last.reduce((a, b) => a + b, 0);
      remember(`${count}d${sides}`, count > 1 ? `${state.dice.last.join(' + ')} = ${sum}` : String(sum));
      show();
    }),
  ];
}

// MARK: - Number

function numberInput(key, label) {
  return h(
    'label',
    { class: 'mk-field' },
    h('span', null, label),
    h('input', {
      class: 'mk-input',
      type: 'text',
      inputmode: 'numeric',
      value: state.number[key],
      'data-key': key,
      oninput: (event) => {
        state.number[key] = event.target.value;
        persist();
      },
    }),
  );
}

function numberError(key) {
  const messages = {
    whole: t('errWhole'),
    order: t('errOrder'),
    tooWide: t('errTooWide'),
    count: t('errCount', { max: MAX_NUMBERS }),
    notEnough: t('errNotEnough'),
  };
  return messages[key] || '';
}

function numberView() {
  const { last, error } = state.number;
  return [
    h('div', { class: 'pair' }, numberInput('min', t('from')), numberInput('max', t('to'))),
    numberInput('count', t('howMany')),
    h(
      'label',
      { class: 'mk-toggle mk-card toggle-card' },
      h('span', null, t('noRepeats')),
      h('input', {
        type: 'checkbox',
        checked: state.number.unique,
        onchange: (event) => {
          state.number.unique = event.target.checked;
          persist();
        },
      }),
    ),
    error ? h('p', { class: 'mk-error', role: 'alert' }, numberError(error)) : null,
    resultCard(
      last
        ? h('ol', { class: 'numbers' }, last.map((n) => h('li', null, fmt(n))))
        : h('div', { class: 'numbers idle' }, '–'),
    ),
    primary(t('draw'), () => {
      const toInt = (text) => (/^\s*-?\d+\s*$/.test(text) ? Number(text) : NaN);
      const request = {
        min: toInt(state.number.min),
        max: toInt(state.number.max),
        count: toInt(state.number.count),
        unique: state.number.unique,
      };
      const problem = checkDraw(request);
      state.number.error = problem;
      if (problem) {
        draw();
        return;
      }
      state.number.last = drawNumbers(request, rng);
      remember(t('tabNumber'), state.number.last.join(', '));
      show();
    }),
    last && last.length > 1
      ? h('div', { class: 'mk-actions' }, h('button', { type: 'button', class: 'mk-button secondary', onclick: () => copy(last.join(', ')) }, t('copy')))
      : null,
  ];
}

// MARK: - List

function listView() {
  const list = state.list;
  const options = parseOptions(list.text);
  const pool = list.removePicked ? remainingOptions(options, list.picked) : options;
  const textarea = h('textarea', {
    class: 'mk-textarea',
    rows: '6',
    placeholder: t('optionsPlaceholder'),
    value: list.text,
    'aria-label': t('options'),
    oninput: (event) => {
      list.text = event.target.value;
      list.error = null;
      persist();
    },
  });
  textarea.value = list.text;
  return [
    h('label', { class: 'mk-field' }, h('span', null, t('options')), textarea),
    h(
      'div',
      { class: 'mk-card toggle-card' },
      h(
        'label',
        { class: 'mk-toggle' },
        h('span', null, t('removePicked')),
        h('input', {
          type: 'checkbox',
          checked: list.removePicked,
          onchange: (event) => {
            list.removePicked = event.target.checked;
            persist();
            draw();
          },
        }),
      ),
      h('p', { class: 'mk-note' }, t('removePickedHelp')),
    ),
    list.error ? h('p', { class: 'mk-error', role: 'alert' }, t(list.error)) : null,
    resultCard(
      list.order
        ? h('ol', { class: 'order' }, list.order.map((value) => h('li', null, value)))
        : h('div', { class: 'picked' }, list.last ?? '–'),
      list.removePicked ? h('p', { class: 'mk-note center' }, t('left', { n: fmt(pool.length) })) : null,
    ),
    h(
      'div',
      { class: 'mk-actions two' },
      h(
        'button',
        {
          type: 'button',
          class: 'mk-button big',
          onclick: () => {
            const fresh = parseOptions(list.text);
            const available = list.removePicked ? remainingOptions(fresh, list.picked) : fresh;
            if (fresh.length < 2) list.error = 'needOptions';
            else if (!available.length) list.error = 'allPicked';
            else {
              list.error = null;
              list.order = null;
              list.last = pickOne(available, rng);
              if (list.removePicked) list.picked = [...list.picked, list.last];
              remember(t('tabList'), list.last);
              persist();
            }
            show();
          },
        },
        t('pickOne'),
      ),
      h(
        'button',
        {
          type: 'button',
          class: 'mk-button secondary big',
          onclick: () => {
            const fresh = parseOptions(list.text);
            if (fresh.length < 2) list.error = 'needOptions';
            else {
              list.error = null;
              list.last = null;
              list.order = shuffle(fresh, rng);
              remember(t('shuffleOrder'), list.order.join(' → '));
            }
            show();
          },
        },
        t('shuffleOrder'),
      ),
    ),
    h(
      'div',
      { class: 'mk-actions' },
      list.order ? h('button', { type: 'button', class: 'mk-button secondary', onclick: () => copy(list.order.map((v, i) => `${i + 1}. ${v}`).join('\n')) }, t('copy')) : null,
      list.removePicked && list.picked.length
        ? h(
            'button',
            {
              type: 'button',
              class: 'mk-button secondary',
              onclick: () => {
                list.picked = [];
                list.last = null;
                list.error = null;
                persist();
                draw();
              },
            },
            t('restore'),
          )
        : null,
    ),
  ];
}

// MARK: - Teams

function teamsView() {
  const teams = state.teams;
  const textarea = h('textarea', {
    class: 'mk-textarea',
    rows: '6',
    placeholder: t('peoplePlaceholder'),
    'aria-label': t('people'),
    oninput: (event) => {
      teams.text = event.target.value;
      teams.error = null;
      persist();
    },
  });
  textarea.value = teams.text;
  const label = (n) => t('team', { n: fmt(n) });
  return [
    h('label', { class: 'mk-field' }, h('span', null, t('people')), textarea),
    chipRow(t('teamCount'), [2, 3, 4, 5, 6], teams.count, (value) => {
      teams.count = value;
      teams.last = null;
      persist();
      draw();
    }),
    teams.error ? h('p', { class: 'mk-error', role: 'alert' }, t(teams.error)) : null,
    teams.last
      ? h(
          'div',
          { class: `teams ${state.fresh ? 'fresh' : ''}`, 'aria-live': 'polite' },
          teams.last.map((members, i) =>
            h(
              'section',
              { class: 'mk-card team' },
              h('h2', null, label(i + 1), h('span', { class: 'count' }, fmt(members.length))),
              h('ul', null, members.map((name) => h('li', null, name))),
            ),
          ),
        )
      : null,
    primary(t('makeTeams'), () => {
      const names = parseOptions(teams.text);
      if (names.length < teams.count) {
        teams.error = 'needPeople';
        teams.last = null;
      } else {
        teams.error = null;
        teams.last = makeTeams(names, teams.count, rng);
        remember(t('tabTeams'), teamsText(teams.last, label));
      }
      show();
    }),
    teams.last
      ? h('div', { class: 'mk-actions' }, h('button', { type: 'button', class: 'mk-button secondary', onclick: () => copy(teamsText(teams.last, label)) }, t('copy')))
      : null,
  ];
}

// MARK: - Shell

function historyView() {
  if (!state.history.length) return null;
  return h(
    'section',
    { class: 'mk-section' },
    h(
      'div',
      { class: 'history-head' },
      h('h2', null, t('history')),
      h(
        'button',
        {
          type: 'button',
          class: 'mk-icon-button text',
          onclick: () => {
            state.history = [];
            draw();
          },
        },
        t('clearHistory'),
      ),
    ),
    h(
      'ul',
      { class: 'mk-list' },
      state.history.map((entry) =>
        h('li', { class: 'mk-row' }, h('span', { class: 'mk-row-main' }, h('span', { class: 'mk-row-detail' }, entry.tool), h('span', { class: 'mk-row-title history-text' }, entry.text))),
      ),
    ),
  );
}

const TABS = ['coin', 'dice', 'number', 'list', 'teams'];
const VIEWS = { coin: coinView, dice: diceView, number: numberView, list: listView, teams: teamsView };
const TAB_LABELS = { coin: 'tabCoin', dice: 'tabDice', number: 'tabNumber', list: 'tabList', teams: 'tabTeams' };

function draw() {
  if (!VIEWS[state.tab]) state.tab = 'coin';
  render(
    root,
    header(t('title'), t('subtitle')),
    segments(
      TABS.map((id) => ({ id, label: t(TAB_LABELS[id]) })),
      state.tab,
      (id) => {
        state.tab = id;
        prefs.set('pick.tab', id);
        draw();
      },
      t('tabs'),
    ),
    VIEWS[state.tab](),
    historyView(),
    h('p', { class: 'mk-note' }, t('fair')),
  );
}

draw();
host.ready();
