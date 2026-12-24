import { copyText, createI18n, h, header, host, openSheet, render, segments, toast } from './kit/kit.js';
import { openStore } from './kit/store.js';
import { STRINGS } from './strings.js';
import { SIZE, boardFrom, forbiddenReason, legalMove, runAt, winnerAfter } from './omok.js';
import { chooseMove } from './ai.js';
import { canTakeBack, cleanGame, cleanSettings, cleanStats, newGame, outcomeFor, recordGame, takeBack, turnAfter } from './game.js';

const t = createI18n(STRINGS);
document.documentElement.lang = t.locale;
document.title = t('title');

const COLUMNS = 'ABCDEFGHIJKLMNO';
const coordName = (p) => `${COLUMNS[p % SIZE]}${SIZE - Math.floor(p / SIZE)}`;
const sideName = (color) => t(color === 'b' ? 'black' : 'white');

const store = await openStore({ schema: 1, keys: ['game', 'settings', 'stats'] });
const state = {
  settings: cleanSettings(await store.get('settings'), host.region),
  stats: cleanStats(await store.get('stats')),
  game: cleanGame(await store.get('game')),
  preview: -1,
  busy: false,
  notice: '',
  note: '',
};
if (!state.game) state.game = newGame(state.settings);

const root = document.getElementById('app');
const save = () => store.set('game', state.game);
const boardNow = () => boardFrom(state.game.moves);
const vsComputer = () => state.game.mode === 'computer';
const over = () => Boolean(state.game.result);
const turn = () => turnAfter(state.game.moves.length);
const humanTurn = () => !over() && !state.busy && (!vsComputer() || turn() === state.game.human);

// MARK: - Playing

async function finish(result) {
  state.game = { ...state.game, result };
  const recorded = recordGame(state.stats, state.game);
  state.game = recorded.game;
  if (recorded.stats !== state.stats) {
    state.stats = recorded.stats;
    await store.set('stats', state.stats);
  }
}

async function play(p, { byComputer = false } = {}) {
  const g = state.game;
  const moves = [...g.moves, p];
  const result = winnerAfter(moves, g.rule);
  state.game = { ...g, moves, result };
  state.preview = -1;
  state.notice = '';
  state.note = byComputer ? t('computerPlayed', { coord: coordName(p) }) : '';
  if (result) await finish(result);
  const computerNext = !over() && vsComputer() && turn() !== state.game.human;
  if (computerNext) state.busy = true;
  await save();
  draw();
  computerTurn({ afterMoveDrawn: computerNext });
}

function computerTurn({ afterMoveDrawn = false } = {}) {
  if (!vsComputer() || over() || turn() === state.game.human) return;
  const game = state.game;
  if (!afterMoveDrawn) {
    if (state.busy) return;
    state.busy = true;
    draw();
  }
  // Let the board paint before the search blocks the thread.
  requestAnimationFrame(() =>
    setTimeout(async () => {
      // A new game started while the computer was waiting to move.
      if (state.game !== game) return;
      const color = turn();
      const pick = chooseMove(game.moves, { level: game.level, rule: game.rule, color });
      state.busy = false;
      if (pick !== null) await play(pick, { byComputer: true });
      else draw();
    }, 220),
  );
}

function tapCell(p) {
  if (!humanTurn()) return;
  const board = boardNow();
  if (board[p] !== 0) {
    if (state.preview >= 0) {
      state.preview = -1;
      draw();
    }
    return;
  }
  const color = turn();
  const rule = state.game.rule;
  if (!legalMove(board, p, color, rule)) {
    state.preview = -1;
    state.notice = forbiddenReason(board, p, rule) || 'double-three';
    draw();
    return;
  }
  if (state.preview === p) {
    play(p);
    return;
  }
  state.preview = p;
  state.notice = '';
  draw();
}

// MARK: - Views

function winningLine(board, moves, result) {
  const cells = new Set();
  if (result !== 'b' && result !== 'w') return cells;
  const last = moves[moves.length - 1];
  if (last === undefined || board[last] === 0) return cells;
  const stone = result === 'b' ? 1 : 2;
  if (board[last] !== stone) return cells;
  const row = Math.floor(last / SIZE);
  const col = last % SIZE;
  for (const dir of [[0, 1], [1, 0], [1, 1], [1, -1]]) {
    if (runAt(board, last, result, dir) < 5) continue;
    cells.add(last);
    for (const sign of [1, -1]) {
      let r = row + dir[0] * sign;
      let c = col + dir[1] * sign;
      while (r >= 0 && r < SIZE && c >= 0 && c < SIZE && board[r * SIZE + c] === stone) {
        cells.add(r * SIZE + c);
        r += dir[0] * sign;
        c += dir[1] * sign;
      }
    }
    break;
  }
  return cells;
}

function statusText() {
  const g = state.game;
  const moves = g.moves.length;
  if (g.result) {
    let headline;
    if (g.result === 'draw') headline = t('draw');
    else if (vsComputer()) headline = outcomeFor(g.result, g.human) === 'won' ? `🎉 ${t('youWon')}` : t('youLost');
    else headline = g.result === 'b' ? t('blackWins') : t('whiteWins');
    return { headline, detail: t('movesPlayed', { n: moves }) };
  }
  if (state.busy) return { headline: t('thinking'), detail: state.note };
  const color = turn();
  const headline = vsComputer() ? t('yourMove') : t(color === 'b' ? 'blackToMove' : 'whiteToMove');
  let detail = '';
  if (state.preview >= 0) detail = t('tapAgain');
  else if (state.notice) detail = t(`forbidden_${state.notice.replace('-', '_')}`);
  else if (state.note) detail = state.note;
  else if (!moves) detail = t('firstMove');
  return { headline, detail };
}

function statusView() {
  const { headline, detail } = statusText();
  return h(
    'section',
    { class: `mk-card status${over() ? ' over' : ''}${state.busy ? ' busy' : ''}`, role: 'status', 'aria-live': 'polite' },
    h('p', { class: 'headline' }, headline),
    h('p', { class: 'detail' }, detail),
    h(
      'p',
      { class: 'meta' },
      vsComputer()
        ? `${t('vsComputer', { level: t(state.game.level) })} · ${t('playingAs', { side: sideName(state.game.human) })} · ${t(state.game.rule)}`
        : `${t('friend')} · ${t(state.game.rule)}`,
    ),
  );
}

function boardView() {
  const board = boardNow();
  const moves = state.game.moves;
  const last = moves[moves.length - 1];
  const win = winningLine(board, moves, state.game.result);
  const previewColor = turn() === 'b' ? 'black' : 'white';
  const grid = h('div', { class: 'board', role: 'group', 'aria-label': t('board') });
  for (let p = 0; p < SIZE * SIZE; p += 1) {
    const coord = coordName(p);
    const value = board[p];
    const classes = ['cell'];
    if (value === 1) classes.push('black');
    else if (value === 2) classes.push('white');
    if (p === last) classes.push('last');
    if (win.has(p)) classes.push('win');
    if (p === state.preview) classes.push('preview');
    let label = t('cellEmpty', { coord });
    if (value === 1) label = t('cellBlack', { coord });
    else if (value === 2) label = t('cellWhite', { coord });
    grid.append(
      h(
        'button',
        {
          type: 'button',
          class: classes.join(' '),
          'data-cell': p,
          'aria-label': label,
          onclick: () => tapCell(p),
        },
        value ? h('span', { class: `stone ${value === 1 ? 'black' : 'white'}`, 'aria-hidden': 'true' }) : null,
        p === state.preview ? h('span', { class: `stone preview ${previewColor}`, 'aria-hidden': 'true' }) : null,
      ),
    );
  }
  return h('div', { class: 'board-wrap' }, grid);
}

function actionsView() {
  return h(
    'div',
    { class: 'actions' },
    h('button', { type: 'button', class: 'mk-button secondary', disabled: !canTakeBack(state.game) || state.busy, onclick: undo }, t('undo')),
    h('button', { type: 'button', class: 'mk-button', onclick: askNewGame }, t('newGame')),
    h('button', { type: 'button', class: 'mk-button secondary', disabled: !state.game.result, onclick: copyResult }, t('copyResult')),
  );
}

function statsView() {
  const rows = ['easy', 'medium', 'hard'].filter((level) => {
    const s = state.stats[level];
    return s.won + s.drawn + s.lost > 0;
  });
  if (!rows.length) return null;
  return h(
    'section',
    { class: 'mk-section' },
    h('h2', null, t('stats')),
    h(
      'div',
      { class: 'mk-list' },
      rows.map((level) =>
        h('div', { class: 'mk-row' }, h('span', { class: 'mk-row-title' }, t(level)), h('span', { class: 'mk-row-value' }, t('record', state.stats[level]))),
      ),
    ),
  );
}

function shareText() {
  const g = state.game;
  const moves = g.moves.length;
  if (!g.result) return t('shareOngoing', { moves });
  if (g.result === 'draw') return t('shareDraw', { moves });
  return t('shareWin', { side: sideName(g.result), moves });
}

async function copyResult() {
  toast((await copyText(shareText())) ? t('resultCopied') : t('copyFailed'));
}

function draw() {
  const focusCell = document.activeElement?.dataset?.cell;
  render(
    root,
    header(t('title'), t('subtitle')),
    statusView(),
    boardView(),
    actionsView(),
    statsView(),
    h('p', { class: 'mk-note' }, t('rules')),
  );
  if (focusCell !== undefined) root.querySelector(`[data-cell="${focusCell}"]`)?.focus({ preventScroll: true });
}

// MARK: - Commands

async function undo() {
  const next = takeBack(state.game);
  if (next === state.game) return;
  state.game = next;
  state.preview = -1;
  state.notice = '';
  state.note = '';
  await save();
  draw();
}

function askNewGame() {
  if (state.game.moves.length && !state.game.result) {
    if (!window.confirm(t('newGameConfirm'))) return;
  }
  let draft = { ...state.settings };
  const body = h('div', { class: 'new-game' });
  const paint = () => {
    body.replaceChildren(
      h('h3', null, t('opponent')),
      segments(
        [
          { id: 'computer', label: t('computer') },
          { id: 'friend', label: t('friend') },
        ],
        draft.mode,
        (id) => {
          draft = { ...draft, mode: id };
          paint();
        },
        t('opponent'),
      ),
      h('h3', null, t('yourSide')),
      segments(
        ['b', 'w', 'random'].map((id) => ({ id, label: id === 'random' ? t('random') : sideName(id) })),
        draft.side,
        (id) => {
          draft = { ...draft, side: id };
          paint();
        },
        t('yourSide'),
      ),
      h('h3', null, t('level')),
      segments(
        ['easy', 'medium', 'hard'].map((id) => ({ id, label: t(id) })),
        draft.level,
        (id) => {
          draft = { ...draft, level: id };
          paint();
        },
        t('level'),
      ),
      h('h3', null, t('rule')),
      segments(
        [
          { id: 'freestyle', label: t('freestyle') },
          { id: 'renju', label: t('renju') },
        ],
        draft.rule,
        (id) => {
          draft = { ...draft, rule: id };
          paint();
        },
        t('rule'),
      ),
    );
  };
  paint();
  openSheet({ title: t('newGame'), cancel: t('cancel'), confirm: t('start'), body, onConfirm: () => draft }).then(async (chosen) => {
    if (!chosen) return;
    state.settings = cleanSettings(chosen, host.region);
    await store.set('settings', state.settings);
    state.game = newGame(state.settings);
    state.preview = -1;
    state.notice = '';
    state.note = '';
    state.busy = false;
    await save();
    draw();
    window.scrollTo(0, 0);
    computerTurn();
  });
}

window.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && state.preview >= 0) {
    state.preview = -1;
    draw();
  }
});

draw();
host.ready();
// The app was closed while it was the computer's turn.
computerTurn();
