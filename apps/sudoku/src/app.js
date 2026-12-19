import { createI18n, h, header, host, openSheet, render } from './kit/kit.js';
import { openStore } from './kit/store.js';
import { STRINGS } from './strings.js';
import {
  CELLS, DIGITS, LEVELS, SIZE, canEdit, cleanBestTimes, cleanGame, columnOf, conflicts,
  hintCell, isSolved, newGame, noteDigits, play, rowOf, sameGroup, undo,
} from './sudoku.js';

const t = createI18n(STRINGS);
document.documentElement.lang = t.locale;
document.title = t('title');

const KEY = 'sudoku-session';
const store = await openStore({ keys: [KEY], appId: 'com.sobabear.sudoku' }).catch(() => null);
const loaded = await store?.get(KEY).then((value) => ({ value }), () => null);
let game = cleanGame(loaded?.value?.game) ?? newGame();
let bestTimes = cleanBestTimes(loaded?.value?.bestTimes);
let selected = -1;
let noteMode = false;
let notice = '';
let activeSince = !document.hidden && !isSolved(game) ? performance.now() : null;
let lastSavedTime = game.elapsedMs;

function button(label, action, className = 'action') {
  return h('button', { type: 'button', class: className, onclick: action }, label);
}

function stat(label) {
  return h('span', { class: 'metric' }, h('span', { class: 'caption' }, label), h('strong'));
}

const time = stat(t('time'));
const best = stat(t('best'));
const difficulty = stat(t('difficulty'));
const saveError = h('p', { class: 'save-error', role: 'status', hidden: true }, t('saveError'));
const progress = h('progress', { max: 81, 'aria-hidden': 'true' });
const status = h('p', { class: 'status', role: 'status' });
const filled = h('span', { class: 'filled caption' });
const notesButton = button(t('notes'), () => {
  noteMode = !noteMode;
  notice = '';
  paint();
});
const undoButton = button(t('undo'), () => {
  selected = game.history.at(-1).cell;
  commit(undo(game));
});
const hintButton = button(t('hint'), revealHint);
const eraseButton = button(t('erase'), () => enter(0), 'key erase');

const squares = CELLS.map((cell) => h('button', {
  type: 'button',
  class: 'square',
  role: 'gridcell',
  'data-cell': cell,
  onclick: () => select(cell),
}));
const board = h('div', {
  class: 'board', role: 'grid', 'aria-label': t('board'), onkeydown: boardKey,
}, CELLS.filter((cell) => columnOf(cell) === 0).map((first) =>
  h('div', { class: 'board-row', role: 'row' }, squares.slice(first, first + SIZE)),
));
const numberKeys = DIGITS.map((digit) => {
  const key = button(String(digit), () => enter(digit), 'key');
  key.dataset.digit = digit;
  return key;
});

render(document.getElementById('app'),
  header(t('title')),
  h('div', { class: 'puzzle' },
    h('div', { class: 'toolbar' }, difficulty, time, best, button(t('newPuzzle'), choosePuzzle, 'new-puzzle')),
    h('p', { class: 'rule' }, h('span', { 'aria-hidden': 'true' }), t('rule')),
    board,
    h('div', { class: 'feedback' }, status, h('div', { class: 'completion' }, filled, progress)),
    h('div', { class: 'keypad', role: 'group', 'aria-label': t('keypad') }, numberKeys, eraseButton),
    h('div', { class: 'actions', role: 'group', 'aria-label': t('tools') }, notesButton, undoButton, hintButton),
    saveError,
  ),
);
paint();
host.ready();
save();

function elapsed() {
  return game.elapsedMs + (activeSince === null ? 0 : performance.now() - activeSince);
}

function formatTime(ms) {
  const seconds = Math.floor(ms / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

function paintTime() {
  time.lastElementChild.textContent = formatTime(elapsed());
}

function save() {
  const elapsedMs = elapsed();
  lastSavedTime = elapsedMs;
  if (!loaded) {
    saveError.hidden = false;
    return;
  }
  store.set(KEY, { game: { ...game, elapsedMs }, bestTimes }).then(() => {
    saveError.hidden = !store.volatile;
  }, () => {
    saveError.hidden = false;
  });
}

function pauseClock() {
  if (activeSince === null) return;
  game = { ...game, elapsedMs: elapsed() };
  activeSince = null;
  save();
}

function resumeClock() {
  if (activeSince === null && !document.hidden && !isSolved(game)) activeSince = performance.now();
  paintTime();
}

document.addEventListener('visibilitychange', () => {
  if (document.hidden) pauseClock();
  else resumeClock();
});
window.addEventListener('pagehide', pauseClock);
window.addEventListener('pageshow', resumeClock);

setInterval(() => {
  if (activeSince === null) return;
  paintTime();
  if (elapsed() - lastSavedTime >= 5000) save();
}, 1000);

function select(cell, focus = false) {
  selected = cell;
  notice = '';
  paint();
  if (focus) squares[cell].focus();
}

function enter(digit) {
  commit(play(game, selected, digit, { note: noteMode }));
}

function revealHint() {
  const cell = hintCell(game, selected);
  if (cell === undefined) return;
  const digit = game.solution[cell];
  selected = cell;
  commit(play(game, cell, digit, { hint: true }), t('revealed', {
    n: digit, row: rowOf(cell) + 1, column: columnOf(cell) + 1,
  }));
}

function commit(next, message = '') {
  if (next === game) return;
  if (isSolved(next)) {
    next = { ...next, elapsedMs: elapsed() };
    activeSince = null;
    const best = bestTimes[next.difficulty] ?? Infinity;
    bestTimes = { ...bestTimes, [next.difficulty]: Math.min(best, next.elapsedMs) };
  }
  game = next;
  notice = message;
  paint();
  save();
}

async function choosePuzzle() {
  const inProgress = !isSolved(game) && (game.hints > 0 || game.history.length > 0);
  const options = h('select', { class: 'mk-select', 'aria-label': t('difficulty') },
    LEVELS.map((level) => h('option', { value: level, selected: game.difficulty === level }, t(level))),
  );
  const level = await openSheet({
    title: t('newPuzzle'),
    cancel: t('cancel'),
    confirm: t('startPuzzle'),
    body: h('div', { class: 'puzzle-options' },
      h('label', null, t('difficulty'), options),
      inProgress ? h('p', { class: 'mk-note' }, t('replace')) : null,
    ),
    onConfirm: () => options.value,
  });
  if (!level) return;
  game = newGame(level);
  selected = -1;
  noteMode = false;
  notice = '';
  activeSince = document.hidden ? null : performance.now();
  paint();
  save();
}

function boardKey(event) {
  if (event.metaKey || event.ctrlKey || event.altKey) return;
  const cell = Number(event.target.dataset.cell);
  if (!Number.isInteger(cell)) return;
  const directions = {
    ArrowLeft: columnOf(cell) > 0 ? cell - 1 : cell,
    ArrowRight: columnOf(cell) < SIZE - 1 ? cell + 1 : cell,
    ArrowUp: rowOf(cell) > 0 ? cell - SIZE : cell,
    ArrowDown: rowOf(cell) < SIZE - 1 ? cell + SIZE : cell,
  };
  if (Object.hasOwn(directions, event.key)) {
    event.preventDefault();
    select(directions[event.key], true);
  } else if (/^[1-9]$/.test(event.key) || event.key === 'Backspace' || event.key === 'Delete') {
    event.preventDefault();
    select(cell);
    enter(Number(event.key) || 0);
  }
}

function paintSquare(cell, clashes) {
  const square = squares[cell];
  const value = game.values[cell];
  const given = Boolean(game.givens[cell]);
  const repeated = clashes.has(cell);
  const isSelected = cell === selected;
  const peer = selected >= 0 && sameGroup(cell, selected);
  const match = Boolean(value && selected >= 0 && value === game.values[selected]);
  const notes = noteDigits(game.notes[cell]);
  const content = value
    ? t(given ? 'given' : 'entered', { n: value })
    : notes.length ? t('candidates', { numbers: notes.join(', ') }) : t('empty');
  const tabStop = selected < 0 ? game.givens.indexOf(0) : selected;

  square.classList.toggle('given', given);
  square.classList.toggle('peer', peer);
  square.classList.toggle('match', match);
  square.classList.toggle('selected', isSelected);
  square.classList.toggle('conflict', repeated);
  square.tabIndex = cell === tabStop ? 0 : -1;
  square.setAttribute('aria-selected', String(isSelected));
  square.setAttribute('aria-label', t('square', {
    row: rowOf(cell) + 1, column: columnOf(cell) + 1,
    content: repeated ? t('repeated', { content }) : content,
  }));
  if (value) {
    square.textContent = value;
  } else if (notes.length) {
    const candidates = h('span', { class: 'candidates', 'aria-hidden': 'true' },
      DIGITS.map((digit) => h('span', null, notes.includes(digit) ? digit : '')),
    );
    square.replaceChildren(candidates);
  } else {
    square.textContent = '';
  }
}

function paint() {
  const solved = isSolved(game);
  const editable = canEdit(game, selected);
  const clashes = conflicts(game.values);
  for (const cell of CELLS) paintSquare(cell, clashes);
  difficulty.lastElementChild.textContent = t(game.difficulty);
  const bestTime = bestTimes[game.difficulty];
  best.lastElementChild.textContent = bestTime === null ? t('noBest') : formatTime(bestTime);
  paintTime();
  progress.value = game.values.filter(Boolean).length;
  filled.textContent = t('filled', { n: progress.value });
  status.textContent = solved ? t('solved')
    : notice || (clashes.size ? t('conflict') : editable ? t(noteMode ? 'noteMode' : 'enter') : t('select'));
  status.classList.toggle('solved', solved);
  status.classList.toggle('warning', Boolean(clashes.size));
  notesButton.setAttribute('aria-pressed', String(noteMode && !solved));
  notesButton.disabled = solved;
  undoButton.disabled = solved || !game.history.length;
  eraseButton.disabled = !editable || !(game.values[selected] || game.notes[selected]);
  hintButton.disabled = solved;
  for (const key of numberKeys) key.disabled = !editable;
}
