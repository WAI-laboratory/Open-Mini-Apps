import { createI18n, h, header, host, render, segments, toast } from './kit/kit.js';
import { openStore } from './kit/store.js';
import { STRINGS } from './strings.js';
import {
  EMPTY,
  HIT,
  HORIZONTAL,
  MISS,
  SHIP,
  SHIPS,
  SUNK,
  VERTICAL,
  accuracy,
  canPlace,
  computerFire,
  emptyBoard,
  fire,
  fleetReady,
  index,
  lengthOf,
  shipCells,
  newGame,
  placeRemaining,
  placeShip,
  playerFire,
  recordResult,
  removeShip,
  shipAt,
  shipsLeft,
  startBattle,
  createRandom,
} from './battle.js';

const t = createI18n(STRINGS);
document.documentElement.lang = t.locale;
document.title = t('title');
const locale = host.locale || t.locale;
const fmt = (n) => n.toLocaleString(locale);

const COMPUTER_DELAY = 550;
const LETTERS = 'ABCDEFGHIJ';
const cellName = (row, col) => `${LETTERS[col]}${row + 1}`;

const store = await openStore({ schema: 1, keys: ['game', 'stats', 'level'] });
const state = {
  level: (await store.get('level')) || 'hard',
  stats: (await store.get('stats')) || null,
  game: await store.get('game'),
  briefing: true,
  practice: practiceBoard(),
  selected: null,
  direction: HORIZONTAL,
  busy: false,
  message: '',
  playerNote: '',
};
if (!state.game || !state.game.player) state.game = newGame(Date.now(), state.level);

const root = document.getElementById('app');
const save = () => store.set('game', state.game);

function nextUnplaced(board) {
  const left = SHIPS.find(({ type }) => !board.ships.some((s) => s.type === type));
  return left ? left.type : null;
}

if (state.game.phase === 'placing') {
  state.selected = nextUnplaced(state.game.player);
  state.briefing = !state.game.player.ships.length;
}

// MARK: - Messages

function describe(last) {
  if (!last) return t('yourTurn');
  const cell = cellName(last.row, last.col);
  const ship = last.ship ? t(last.ship) : '';
  if (last.by === 'player') {
    if (last.result === 'miss') return t('youMiss', { cell });
    if (last.result === 'hit') return t('youHit', { cell });
    return t('youSunk', { ship });
  }
  if (last.result === 'miss') return t('theyMiss', { cell });
  if (last.result === 'hit') return t('theyHit', { cell, ship });
  return t('theySunk', { ship });
}

// MARK: - Boards

function cellLabel(value, row, col, own) {
  const cell = cellName(row, col);
  if (value === MISS) return t('cellMiss', { cell });
  if (value === HIT) return t('cellHit', { cell });
  if (value === SUNK) return t('cellSunk', { cell });
  if (own) return value === SHIP ? t('cellShip', { cell }) : t('cellEmpty', { cell });
  return t('cellUnknown', { cell });
}

/**
 * A 10 × 10 grid with A–J and 1–10 labels.
 * `reveal` shows ships; `onTap(row, col)` makes cells tappable.
 */
function boardView(board, { reveal, onTap, small, label, lastShot }) {
  const grid = h('div', { class: `board${small ? ' small' : ''}`, role: 'group', 'aria-label': label });
  grid.append(h('span', { class: 'corner', 'aria-hidden': 'true' }));
  for (let col = 0; col < board.size; col += 1) grid.append(h('span', { class: 'axis', 'aria-hidden': 'true' }, LETTERS[col]));
  for (let row = 0; row < board.size; row += 1) {
    grid.append(h('span', { class: 'axis', 'aria-hidden': 'true' }, String(row + 1)));
    for (let col = 0; col < board.size; col += 1) {
      const value = board.cells[index(row, col, board.size)];
      const shown = value === SHIP && !reveal ? EMPTY : value;
      const classes = ['cell', ['water', 'ship', 'miss', 'hit', 'sunk'][shown]];
      if (shown === SHIP) {
        const ship = shipAt(board, row, col);
        const vertical = ship.direction === VERTICAL;
        const part = vertical ? row - ship.row : col - ship.col;
        classes.push(vertical ? 'vertical' : 'horizontal');
        if (part === 0) classes.push('bow');
        if (part === ship.length - 1) classes.push('stern');
      }
      if (lastShot && lastShot.row === row && lastShot.col === col) classes.push('last');
      if (!reveal && (value === EMPTY || value === SHIP) && [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dr, dc]) => {
        const x = col + dc;
        return x >= 0 && x < board.size && board.cells[index(row + dr, x, board.size)] === HIT;
      })) classes.push('near');
      const fired = value === MISS || value === HIT || value === SUNK;
      grid.append(
        h(
          'button',
          {
            type: 'button',
            class: classes.join(' '),
            'aria-label': cellLabel(shown, row, col, reveal),
            disabled: !onTap || fired,
            onclick: onTap ? () => onTap(row, col) : null,
          },
          value === MISS ? h('span', { class: 'dot', 'aria-hidden': 'true' }) : null,
        ),
      );
    }
  }
  return grid;
}

// MARK: - Placing

function begin(player) {
  state.game = startBattle({ ...state.game, player, level: state.level });
  state.message = t('yourTurn');
  save();
  draw();
  window.scrollTo(0, 0);
}

function legend() {
  return h('div', { class: 'legend' }, ['miss', 'hit', 'sunk'].map((kind) =>
    h('span', null, h('i', { class: `cell ${kind}`, 'aria-hidden': 'true' },
      kind === 'miss' ? h('i', { class: 'dot' }) : null), t(`${kind}Key`))));
}

// A separate practice board uses the same hit and sink rules as a match.
function practiceBoard() {
  const boat = placeShip(emptyBoard(4), 'patrol', 1, 1, HORIZONTAL);
  return fire(boat, 1, 1).board;
}

function briefingView() {
  const exercise = h('div', { class: 'exercise' });
  const note = h('p', { role: 'status' }, t(shipsLeft(state.practice) ? 'tryShot' : 'success'));
  function paint() {
    const sunk = !shipsLeft(state.practice);
    const grid = boardView(state.practice, {
      reveal: false, label: t('drill'),
      onTap: sunk ? null : (r, c) => {
        const shot = fire(state.practice, r, c);
        state.practice = shot.board;
        note.textContent = t(shot.result === 'sunk' ? 'success' : 'splash');
        paint();
      },
    });
    exercise.replaceChildren(grid);
  }
  paint();
  return [
    h('section', { class: 'brief' },
      h('img', { src: 'fleet.svg', alt: '' }),
      h('h2', null, t('mission')), h('p', null, t('brief')),
      h('div', { class: 'drill' }, exercise, h('div', null, h('strong', null, t('drill')), note)),
      legend()),
    difficulty(),
    h('button', { type: 'button', class: 'mk-button block quick', onclick: () =>
      begin(placeRemaining(state.game.player)) }, t('quick')),
    h('button', { type: 'button', class: 'mk-button secondary block manual', onclick: () => {
      state.briefing = false;
      draw();
    } }, t('manual')),
  ];
}

function difficulty() {
  return h(
    'div',
    { class: 'controls' },
    h('span', { class: 'control-label' }, t('level')),
    segments(
      [
        { id: 'easy', label: t('easy') },
        { id: 'hard', label: t('hard') },
      ],
      state.level,
      (id) => {
        state.level = id;
        state.game = { ...state.game, level: id };
        store.set('level', id);
        save();
        draw();
      },
      t('level'),
    ),
  );
}

function placingView() {
  const game = state.game;
  const board = game.player;
  const ready = fleetReady(board);
  const length = lengthOf(state.selected);
  const grid = boardView(board, { reveal: true, onTap, label: t('yourWaters') });
  const cells = grid.querySelectorAll('.cell');
  function preview(start) {
    grid.querySelectorAll('.preview').forEach((cell) => cell.classList.remove('preview'));
    if (start < 0 || !length) return;
    const row = Math.floor(start / board.size);
    const col = start % board.size;
    if (!canPlace(board, length, row, col, state.direction)) return;
    for (const [r, c] of shipCells(row, col, length, state.direction, board.size)) {
      cells[index(r, c, board.size)].classList.add('preview');
    }
  }
  cells.forEach((cell, i) => {
    cell.onpointerenter = cell.onfocus = () => preview(i);
  });
  grid.onpointerleave = grid.onfocusout = () => preview(-1);

  const roster = h(
    'div',
    { class: 'roster', role: 'group', 'aria-label': t('placeTitle') },
    SHIPS.map(({ type, length }) => {
      const placed = board.ships.some((s) => s.type === type);
      return h(
        'button',
        {
          type: 'button',
          class: `mk-chip ship-chip${placed ? ' placed' : ''}`,
          'aria-pressed': state.selected === type ? 'true' : 'false',
          'aria-label': t('shipLength', { name: t(type), n: length }),
          onclick: () => {
            if (placed) {
              state.game = { ...game, player: removeShip(board, type) };
              save();
            }
            state.selected = type;
            draw();
          },
        },
        h('span', { class: 'pips', 'aria-hidden': 'true' }, Array.from({ length }, () => h('i'))),
        h('span', null, t(type)),
        placed ? h('span', { class: 'check', 'aria-hidden': 'true' }, '✓') : null,
      );
    }),
  );

  function onTap(row, col) {
    const existing = shipAt(board, row, col);
    if (existing) {
      state.game = { ...game, player: removeShip(board, existing.type) };
      state.selected = existing.type;
      state.direction = existing.direction;
      save();
      draw();
      return;
    }
    if (!state.selected) return;
    const player = placeShip(board, state.selected, row, col, state.direction);
    if (player === board) {
      toast(t('cantPlace'));
      return;
    }
    state.game = { ...game, player };
    state.selected = nextUnplaced(player);
    save();
    draw();
  }

  return [
    !board.ships.length && h('button', { class: 'back', type: 'button', onclick: () => {
      state.briefing = true;
      draw();
    } }, `← ${t('back')}`),
    h('section', { class: 'mk-section' }, h('h2', null, t('placeTitle')), h('p', { class: 'mk-note' }, t('placeHelp'))),
    roster,
    ready ? null : h(
      'div',
      { class: 'controls' },
      segments(
        [
          { id: HORIZONTAL, label: `↔ ${t('horizontal')}` },
          { id: VERTICAL, label: `↕ ${t('vertical')}` },
        ],
        state.direction,
        (id) => {
          state.direction = id;
          draw();
        },
        t('direction'),
      ),
    ),
    h('div', { class: 'mk-card board-card' },
      h('div', { class: 'placement-summary', role: 'status' },
        h('strong', null, ready ? t('fleetReady') : t('placeNext', {
          ship: t(state.selected), n: length, arrow: state.direction === HORIZONTAL ? '→' : '↓',
        })),
        h('span', null, t('placementProgress', { placed: fmt(board.ships.length), total: fmt(SHIPS.length) }))),
      grid),
    difficulty(),
    h(
      'div',
      { class: 'mk-actions three' },
      h(
        'button',
        {
          type: 'button',
          class: 'mk-button',
          disabled: ready,
          onclick: () => {
            const player = placeRemaining(board, createRandom(Date.now()));
            state.game = { ...game, player };
            state.selected = nextUnplaced(player);
            save();
            draw();
          },
        },
        t('autoPlace'),
      ),
      h(
        'button',
        {
          type: 'button',
          class: 'mk-button secondary',
          disabled: board.ships.length === 0,
          onclick: () => {
            state.game = { ...game, player: { ...board, cells: board.cells.map(() => EMPTY), ships: [] } };
            state.selected = 'carrier';
            save();
            draw();
          },
        },
        t('clear'),
      ),
      h(
        'button',
        {
          type: 'button',
          class: 'mk-button start',
          disabled: !ready,
          onclick: () => begin(board),
        },
        t('start'),
      ),
    ),
  ];
}

// MARK: - Battle

function computerTurn() {
  state.busy = true;
  state.message = t('thinking');
  draw();
  setTimeout(async () => {
    state.game = computerFire(state.game);
    state.busy = false;
    state.message = describe(state.game.last);
    await finishIfOver();
    draw();
    await save();
  }, COMPUTER_DELAY);
}

async function finishIfOver() {
  if (state.game.phase !== 'over' || state.game.recorded) return;
  state.stats = recordResult(state.stats, state.game);
  state.game = { ...state.game, recorded: true };
  await store.set('stats', state.stats);
}

async function onFire(row, col) {
  if (state.busy || state.game.phase !== 'playing') return;
  const next = playerFire(state.game, row, col);
  if (next === state.game) return;
  state.game = next;
  state.playerNote = describe(next.last);
  state.message = '';
  if (next.phase === 'over') {
    await finishIfOver();
    draw();
    await save();
    return;
  }
  await save();
  computerTurn();
}

function battleView() {
  const game = state.game;
  const over = game.phase === 'over';
  const enemyLast = game.lastPlayer || null;
  const playerLast = game.last && game.last.by === 'computer' ? game.last : null;
  return [
    over
      ? resultCard()
      : h(
          'div',
          { class: `status${state.busy ? ' busy' : ''}`, role: 'status', 'aria-live': 'polite' },
          state.playerNote ? h('p', { class: 'note-player' }, state.playerNote) : null,
          h('p', null, state.message || describe(game.last)),
        ),
    h(
      'section',
      { class: 'mk-card board-card' },
      h('div', { class: 'board-head' }, h('h2', null, t('enemyWaters')), h('span', { class: 'mk-row-detail' }, t('shipsLeft', { n: shipsLeft(game.enemy) }))),
      !over && h('p', { class: 'aim' }, t(game.enemy.cells.includes(HIT) ? 'follow' : 'aim')),
      boardView(game.enemy, {
        reveal: over,
        onTap: over || state.busy ? null : onFire,
        label: t('enemyWaters'),
        lastShot: enemyLast,
      }),
      legend(),
    ),
    h(
      'section',
      { class: 'mk-card board-card own' },
      h('div', { class: 'board-head' }, h('h2', null, t('yourWaters')), h('span', { class: 'mk-row-detail' }, t('shipsLeft', { n: shipsLeft(game.player) }))),
      boardView(game.player, { reveal: true, small: true, label: t('yourWaters'), lastShot: playerLast }),
    ),
    over
      ? null
      : h(
          'div',
          { class: 'mk-actions' },
          h(
            'button',
            {
              type: 'button',
              class: 'mk-button secondary block',
              onclick: async () => {
                if (!window.confirm(t('giveUpConfirm'))) return;
                state.game = { ...state.game, phase: 'over', winner: 'computer' };
                await finishIfOver();
                restart();
              },
            },
            t('giveUp'),
          ),
        ),
  ];
}

function resultCard() {
  const game = state.game;
  const won = game.winner === 'player';
  return h(
    'section',
    { class: `mk-card result ${won ? 'won' : 'lost'}`, role: 'status', 'aria-live': 'polite' },
    h('h2', null, won ? `🎉 ${t('won')}` : t('lost')),
    h(
      'p',
      null,
      won
        ? t('wonDetail', { shots: fmt(game.shots), accuracy: accuracy(game.shots, game.hits) })
        : t('lostDetail', { shots: fmt(game.shots), hits: fmt(game.hits) }),
    ),
    h('button', { type: 'button', class: 'mk-button block', onclick: restart }, t('newGame')),
  );
}

function restart() {
  state.game = newGame(Date.now(), state.level);
  state.briefing = true;
  state.practice = practiceBoard();
  state.selected = 'carrier';
  state.direction = HORIZONTAL;
  state.busy = false;
  state.message = '';
  state.playerNote = '';
  save();
  draw();
  window.scrollTo(0, 0);
}

function statsView() {
  const s = state.stats;
  if (!s || s.played === 0) return null;
  const stat = (label, value) => h('div', { class: 'stat' }, h('span', { class: 'stat-value' }, value), h('span', { class: 'stat-label' }, label));
  return h(
    'section',
    { class: 'mk-section' },
    h('h2', null, t('stats')),
    h(
      'div',
      { class: 'mk-card stats' },
      stat(t('played'), fmt(s.played)),
      stat(t('winRate'), `${Math.round((s.won / s.played) * 100)}%`),
      stat(t('accuracy'), `${accuracy(s.shots, s.hits)}%`),
      stat(t('best'), s.best ? fmt(s.best) : t('none')),
    ),
  );
}

function draw() {
  const placing = state.game.phase === 'placing';
  render(
    root,
    header(t('title'), t('subtitle')),
    placing ? (state.briefing ? briefingView() : placingView()) : battleView(),
    statsView(),
    h(
      'p',
      { class: 'mk-note credit' },
      t('credit'),
      ' ',
      h('a', { href: 'https://github.com/billmei/battleboat' }, t('source')),
    ),
  );
}

draw();
host.ready();

// The app was closed while the computer was about to fire: let it fire now.
if (state.game.phase === 'playing' && state.game.last && state.game.last.by === 'player') {
  computerTurn();
}
