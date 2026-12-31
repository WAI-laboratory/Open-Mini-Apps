import { copyText, createI18n, h, header, host, openSheet, prefs, render, segments, toast } from './kit/kit.js';
import { openStore } from './kit/store.js';
import { STRINGS } from './strings.js';
import {
  MAX_COUNTERS,
  MAX_NAME,
  bump,
  countersCsv,
  leader,
  newCounter,
  newGame,
  progress,
  readCounterForm,
  reset,
  resetGame,
  score,
  scoreCsv,
  swapSides,
  total,
  undo,
} from './tally.js';

const t = createI18n(STRINGS);
document.documentElement.lang = t.locale;
document.title = t('title');
const locale = host.locale || t.locale;
const fmt = (n) => n.toLocaleString(locale);

const newId = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}`);

const store = await openStore({ schema: 1, keys: ['counters', 'game'] });
const state = {
  tab: prefs.get('tally.tab', 'counters'),
  counters: await store.get('counters'),
  game: (await store.get('game')) || newGame(t('teamA'), t('teamB')),
};
if (!Array.isArray(state.counters)) {
  // First launch: one counter ready to tap.
  state.counters = [newCounter(newId(), t('defaultCounter'))];
  await store.set('counters', state.counters);
}

const root = document.getElementById('app');

async function saveCounters() {
  await store.set('counters', state.counters);
}
async function saveGame() {
  await store.set('game', state.game);
}

async function copyCsv() {
  const csv =
    state.tab === 'score'
      ? scoreCsv(state.game, { team: t('csvTeam'), score: t('csvScore') })
      : countersCsv(state.counters, { name: t('csvName'), value: t('csvValue'), step: t('csvStep'), target: t('csvTarget') });
  toast((await copyText(csv)) ? t('copied') : t('copyFailed'));
}

async function updateCounter(id, change) {
  state.counters = state.counters.map((c) => (c.id === id ? change(c) : c));
  draw();
  await saveCounters();
}

// MARK: - Counters

function counterCard(counter) {
  const share = progress(counter);
  const reached = share === 1;
  return h(
    'li',
    { class: `mk-card counter ${reached ? 'reached' : ''}`, 'data-id': counter.id },
    h(
      'button',
      { type: 'button', class: 'counter-name', 'aria-label': t('edit', { name: counter.name }), onclick: () => editCounter(counter) },
      h('span', null, counter.name),
      h('span', { class: 'edit-mark', 'aria-hidden': 'true' }, '⋯'),
    ),
    h('output', { class: 'counter-value', 'aria-live': 'polite' }, fmt(counter.value)),
    share === null
      ? null
      : h(
          'div',
          { class: 'goal' },
          h('div', { class: 'bar', role: 'progressbar', 'aria-valuemin': '0', 'aria-valuemax': String(counter.target), 'aria-valuenow': String(counter.value) }, h('span', { style: `width:${(share * 100).toFixed(1)}%` })),
          h('span', { class: 'mk-row-detail' }, reached ? `✓ ${t('done')}` : t('of', { n: fmt(counter.target) })),
        ),
    h(
      'div',
      { class: 'counter-buttons' },
      h(
        'button',
        {
          type: 'button',
          class: 'mk-button secondary minus',
          disabled: counter.value === 0,
          'aria-label': t('minus', { n: counter.step, name: counter.name }),
          onclick: () => updateCounter(counter.id, (c) => bump(c, -1)),
        },
        counter.step === 1 ? '−' : `−${fmt(counter.step)}`,
      ),
      h(
        'button',
        {
          type: 'button',
          class: 'mk-button plus',
          'aria-label': t('plus', { n: counter.step, name: counter.name }),
          onclick: () => updateCounter(counter.id, (c) => bump(c, 1)),
        },
        counter.step === 1 ? '+' : `+${fmt(counter.step)}`,
      ),
    ),
  );
}

function countersView() {
  const many = state.counters.length > 1;
  return [
    h('ul', { class: 'counters' }, state.counters.map(counterCard)),
    many ? h('p', { class: 'mk-note center' }, t('total', { n: fmt(total(state.counters)) })) : null,
    h(
      'div',
      { class: 'mk-actions' },
      h(
        'button',
        {
          type: 'button',
          class: 'mk-button secondary block add-counter',
          onclick: () => {
            if (state.counters.length >= MAX_COUNTERS) {
              toast(t('tooMany', { n: MAX_COUNTERS }));
              return;
            }
            editCounter(null);
          },
        },
        `＋ ${t('add')}`,
      ),
    ),
    h(
      'div',
      { class: 'mk-actions' },
      h('button', { type: 'button', class: 'mk-button secondary block', onclick: copyCsv }, t('copyCsv')),
    ),
  ];
}

async function editCounter(existing) {
  const field = (label, input) => h('label', { class: 'mk-field' }, h('span', null, label), input);
  const name = h('input', {
    class: 'mk-input',
    type: 'text',
    maxlength: String(MAX_NAME),
    placeholder: t('namePlaceholder'),
    value: existing ? existing.name : t('counterN', { n: state.counters.length + 1 }),
    enterkeyhint: 'done',
  });
  const step = h('input', { class: 'mk-input', type: 'text', inputmode: 'numeric', value: String(existing ? existing.step : 1) });
  const target = h('input', {
    class: 'mk-input',
    type: 'text',
    inputmode: 'numeric',
    placeholder: t('targetPlaceholder'),
    value: existing && existing.target ? String(existing.target) : '',
  });
  const error = h('p', { class: 'mk-error', role: 'alert' });

  const closeSheet = (node) => node.closest('dialog').querySelector('.mk-sheet-header button').click();
  const body = h(
    'div',
    null,
    field(t('name'), name),
    h('div', { class: 'pair' }, field(t('step'), step), field(t('target'), target)),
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
              disabled: existing.value === 0,
              onclick: async (event) => {
                if (!window.confirm(t('resetConfirm', { name: existing.name }))) return;
                closeSheet(event.target);
                await updateCounter(existing.id, reset);
              },
            },
            t('resetCounter'),
          ),
          h(
            'button',
            {
              type: 'button',
              class: 'mk-button danger block',
              onclick: async (event) => {
                if (!window.confirm(t('deleteConfirm', { name: existing.name }))) return;
                closeSheet(event.target);
                state.counters = state.counters.filter((c) => c.id !== existing.id);
                draw();
                await saveCounters();
              },
            },
            t('delete'),
          ),
        )
      : null,
  );

  const result = await openSheet({
    title: existing ? t('editCounter') : t('newCounter'),
    cancel: t('cancel'),
    confirm: t('save'),
    body,
    onConfirm: () => {
      const read = readCounterForm({ name: name.value, step: step.value, target: target.value });
      if (read.error) {
        error.textContent = t(read.error);
        return false;
      }
      return read.value;
    },
  });
  if (!result) return;
  if (existing) {
    state.counters = state.counters.map((c) => (c.id === existing.id ? { ...c, ...result } : c));
  } else {
    state.counters = [...state.counters, { ...newCounter(newId(), result.name), step: result.step, target: result.target }];
  }
  draw();
  await saveCounters();
  toast(t('saved'));
}

// MARK: - Scoreboard

async function changeGame(next) {
  state.game = next;
  draw();
  await saveGame();
}

function side(id) {
  const team = state.game[id];
  return h(
    'div',
    { class: `side side-${id}` },
    h(
      'button',
      { type: 'button', class: 'side-tap', 'aria-label': t('scorePoint', { name: team.name }), onclick: () => changeGame(score(state.game, id, 1)) },
      h('span', { class: 'side-name' }, team.name),
      h('output', { class: 'side-score', 'aria-live': 'polite' }, fmt(team.score)),
    ),
    h(
      'button',
      {
        type: 'button',
        class: 'mk-button secondary side-minus',
        disabled: team.score === 0,
        'aria-label': t('minusPointLabel', { name: team.name }),
        onclick: () => changeGame(score(state.game, id, -1)),
      },
      t('minusPoint'),
    ),
  );
}

async function renameTeams() {
  const input = (value) => h('input', { class: 'mk-input', type: 'text', maxlength: '24', value, enterkeyhint: 'done' });
  const a = input(state.game.a.name);
  const b = input(state.game.b.name);
  const result = await openSheet({
    title: t('rename'),
    cancel: t('cancel'),
    confirm: t('save'),
    body: h('div', null, h('label', { class: 'mk-field' }, h('span', null, 'A'), a), h('label', { class: 'mk-field' }, h('span', null, 'B'), b)),
    onConfirm: () => ({ a: a.value.trim() || t('teamA'), b: b.value.trim() || t('teamB') }),
  });
  if (!result) return;
  await changeGame({ ...state.game, a: { ...state.game.a, name: result.a }, b: { ...state.game.b, name: result.b } });
}

function scoreView() {
  const game = state.game;
  const ahead = leader(game);
  const status = ahead
    ? t('leads', { name: game[ahead].name, n: fmt(Math.abs(game.a.score - game.b.score)) })
    : t('tied');
  return [
    h('p', { class: 'mk-note center' }, t('tapToScore')),
    h('div', { class: 'board' }, side('a'), side('b')),
    h('p', { class: 'status', 'aria-live': 'polite' }, status),
    h(
      'div',
      { class: 'mk-actions board-actions' },
      h('button', { type: 'button', class: 'mk-button secondary', disabled: !game.history.length, onclick: () => changeGame(undo(state.game)) }, t('undo')),
      h('button', { type: 'button', class: 'mk-button secondary', onclick: () => changeGame(swapSides(state.game)) }, t('swap')),
      h('button', { type: 'button', class: 'mk-button secondary', onclick: renameTeams }, t('rename')),
      h(
        'button',
        {
          type: 'button',
          class: 'mk-button secondary',
          disabled: game.a.score === 0 && game.b.score === 0,
          onclick: () => {
            if (window.confirm(t('newGameConfirm'))) changeGame(resetGame(state.game));
          },
        },
        t('newGame'),
      ),
    ),
    h(
      'div',
      { class: 'mk-actions' },
      h('button', { type: 'button', class: 'mk-button secondary block', onclick: copyCsv }, t('copyCsv')),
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
        { id: 'counters', label: t('tabCounters') },
        { id: 'score', label: t('tabScore') },
      ],
      state.tab,
      (id) => {
        state.tab = id;
        prefs.set('tally.tab', id);
        draw();
      },
      t('tabs'),
    ),
    state.tab === 'score' ? scoreView() : countersView(),
    h('p', { class: 'mk-note' }, t('stored')),
  );
}

draw();
host.ready();
