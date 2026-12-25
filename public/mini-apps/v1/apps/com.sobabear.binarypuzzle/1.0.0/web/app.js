import { createI18n, h, header, host, openSheet, render } from './kit/kit.js';
import { openStore } from './kit/store.js';
import { STRINGS } from './strings.js';
import {
  LEVELS, cleanBestTimes, cleanGame, hintCell, isSolved, newGame, play, undo, violations,
} from './binary.js';

const t = createI18n(STRINGS);
document.documentElement.lang = t.locale;
document.title = t('title');

const KEY = 'binary-session';
const store = await openStore({ keys: [KEY] }).catch(() => null);
const loaded = await store?.get(KEY).then((value) => ({ value }), () => null);
let game = cleanGame(loaded?.value?.game) ?? newGame();
let bestTimes = cleanBestTimes(loaded?.value?.bestTimes);
let selected = -1;
let notice = '';
let lastResultNewBest = false;
let activeSince = !document.hidden && !isSolved(game) ? performance.now() : null;
let lastSavedTime = game.elapsedMs;

function button(label, action, className = 'action') {
  return h('button', { type: 'button', class: className, onclick: action }, label);
}

function stat(label) {
  return h('span', { class: 'metric' }, h('span', { class: 'caption' }, label), h('strong'));
}

const levelValue = stat(t('level'));
const timeValue = stat(t('time'));
const bestValue = stat(t('best'));
const status = h('p', { class: 'status', role: 'status', 'aria-live': 'polite' });
const undoButton = button(t('undo'), takeBack);
const hintButton = button(t('hint'), revealHint);
const newButton = button(t('newPuzzle'), choosePuzzle, 'action primary');
const actionsBar = h('div', { class: 'actions', role: 'group', 'aria-label': t('tools') }, undoButton, hintButton, newButton);
const resultTitle = h('h2');
const resultDetail = h('p');
const resultCard = h('section', { class: 'mk-card result', hidden: true },
  resultTitle,
  resultDetail,
  button(t('newPuzzle'), choosePuzzle, 'mk-button'),
);
const saveError = h('p', { class: 'save-error', role: 'status', hidden: true }, t('saveError'));
const boardHolder = h('div', { class: 'board-holder' });

let cells = [];

function renderBoard() {
  const n = game.n;
  const rows = [];
  let index = 0;
  for (let row = 0; row < n; row += 1) {
    const rowCells = [];
    for (let column = 0; column < n; column += 1) {
      const cell = index;
      index += 1;
      rowCells.push(h('button', {
        type: 'button',
        class: 'cell',
        role: 'gridcell',
        'data-cell': cell,
        onclick: () => tap(cell),
      }));
    }
    rows.push(h('div', { class: 'board-row', role: 'row' }, rowCells));
  }
  return h('div', {
    class: 'board',
    role: 'grid',
    'aria-label': t('board'),
    'data-size': n,
    onkeydown: boardKey,
  }, rows);
}

function mountBoard() {
  const board = renderBoard();
  boardHolder.replaceChildren(board);
  cells = [...board.querySelectorAll('.cell')];
}

mountBoard();

render(document.getElementById('app'),
  header(t('title')),
  h('div', { class: 'puzzle' },
    h('div', { class: 'stats' }, levelValue, timeValue, bestValue),
    status,
    boardHolder,
    resultCard,
    actionsBar,
    h('details', { class: 'rules' },
      h('summary', null, t('howToPlay')),
      h('ul', null,
        h('li', null, t('ruleTap')),
        h('li', null, t('ruleFill')),
        h('li', null, t('ruleTriple')),
        h('li', null, t('ruleBalance')),
        h('li', null, t('ruleUnique')),
      ),
    ),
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
  const seconds = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

function paintTime() {
  timeValue.lastElementChild.textContent = formatTime(elapsed());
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

function commit(next, message = '') {
  if (next === game) return;
  if (isSolved(next)) {
    next = { ...next, elapsedMs: elapsed() };
    activeSince = null;
    const previous = bestTimes[next.level];
    lastResultNewBest = previous == null || next.elapsedMs < previous;
    bestTimes = { ...bestTimes, [next.level]: Math.min(previous ?? Infinity, next.elapsedMs) };
  }
  game = next;
  notice = message;
  paint();
  save();
}

function tap(cell) {
  if (isSolved(game) || game.givens[cell]) return;
  selected = cell;
  notice = '';
  commit(play(game, cell));
}

function selectCell(cell) {
  selected = cell;
  notice = '';
  paint();
  cells[cell]?.focus();
}

function boardKey(event) {
  if (event.metaKey || event.ctrlKey || event.altKey) return;
  const cell = Number(event.target.dataset.cell);
  if (!Number.isInteger(cell)) return;
  const n = game.n;
  const row = Math.floor(cell / n);
  const column = cell % n;
  let next = null;
  if (event.key === 'ArrowLeft' && column > 0) next = cell - 1;
  else if (event.key === 'ArrowRight' && column < n - 1) next = cell + 1;
  else if (event.key === 'ArrowUp' && row > 0) next = cell - n;
  else if (event.key === 'ArrowDown' && row < n - 1) next = cell + n;
  if (next === null) return;
  event.preventDefault();
  selectCell(next);
}

function takeBack() {
  if (!game.history.length) return;
  selected = game.history[game.history.length - 1].cell;
  notice = '';
  commit(undo(game));
}

function revealHint() {
  const next = hintCell(game, selected);
  if (next === game) return;
  const cell = next.values.findIndex((value, index) => value !== game.values[index]);
  selected = cell;
  commit(next, t('revealed', {
    row: Math.floor(cell / game.n) + 1,
    column: (cell % game.n) + 1,
  }));
}

async function choosePuzzle() {
  const inProgress = !isSolved(game) && (game.hints > 0 || game.history.length > 0);
  const options = h('select', { class: 'mk-select', 'aria-label': t('level') },
    LEVELS.map((level) => h('option', { value: level, selected: game.level === level }, t(level))),
  );
  const level = await openSheet({
    title: t('newPuzzle'),
    cancel: t('cancel'),
    confirm: t('startPuzzle'),
    body: h('div', { class: 'puzzle-options' },
      h('label', null, t('level'), options),
      inProgress ? h('p', { class: 'mk-note' }, t('replace')) : null,
    ),
    onConfirm: () => options.value,
  });
  if (!level) return;
  game = newGame(level);
  selected = -1;
  notice = '';
  lastResultNewBest = false;
  activeSince = document.hidden ? null : performance.now();
  mountBoard();
  paint();
  save();
}

function cellContent(value, given, broken) {
  let content = value === 0 ? t('empty') : t(value === 1 ? 'filledCircle' : 'hollowRing');
  if (given) content = t('givenSuffix', { content });
  if (broken) content = t('breakSuffix', { content });
  return content;
}

function paint() {
  const n = game.n;
  const solved = isSolved(game);
  const clashes = violations(game.values, n);
  const fresh = game.history.length === 0 && game.hints === 0;
  const tabStop = selected >= 0 && selected < cells.length ? selected : 0;
  for (let cell = 0; cell < cells.length; cell += 1) {
    const square = cells[cell];
    const value = game.values[cell];
    const given = Boolean(game.givens[cell]);
    const broken = clashes.has(cell);
    square.classList.toggle('value-1', value === 1);
    square.classList.toggle('value-2', value === 2);
    square.classList.toggle('given', given);
    square.classList.toggle('violation', broken);
    square.classList.toggle('selected', cell === selected);
    if (given) square.setAttribute('aria-disabled', 'true');
    else square.removeAttribute('aria-disabled');
    square.tabIndex = cell === tabStop ? 0 : -1;
    square.setAttribute('aria-label', t('square', {
      row: Math.floor(cell / n) + 1,
      column: (cell % n) + 1,
      content: cellContent(value, given, broken),
    }));
  }
  levelValue.lastElementChild.textContent = t(game.level);
  const best = bestTimes[game.level];
  bestValue.lastElementChild.textContent = best == null ? t('noBest') : formatTime(best);
  paintTime();
  let statusText;
  if (solved) statusText = '';
  else if (notice) statusText = notice;
  else if (clashes.size) statusText = t('conflict');
  else if (fresh) statusText = t('guide');
  else statusText = t('progress', { n: game.values.filter(Boolean).length, total: n * n });
  status.textContent = statusText;
  status.hidden = solved;
  status.classList.toggle('solved', solved);
  status.classList.toggle('warning', !solved && clashes.size > 0);
  resultCard.hidden = !solved;
  newButton.hidden = solved;
  actionsBar.classList.toggle('two', solved);
  if (solved) {
    resultTitle.textContent = t('solved');
    const time = formatTime(game.elapsedMs);
    resultDetail.textContent = lastResultNewBest
      ? t('resultNewBest', { time })
      : t('resultTime', { time, best: best == null ? t('noBest') : formatTime(best) });
  }
  undoButton.disabled = solved || !game.history.length;
  hintButton.disabled = solved;
}
