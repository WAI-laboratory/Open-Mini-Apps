import { createI18n, h, header, host, render, segments, toast } from './kit/kit.js';
import { openStore } from './kit/store.js';
import { STRINGS } from './strings.js';
import {
  MILESTONES,
  SIZES,
  cleanGame,
  cleanRecords,
  countGame,
  highestTile,
  newGame,
  slide,
  swipeDirection,
  undo,
  updateRecords,
} from './merge.js';

const t = createI18n(STRINGS);
document.documentElement.lang = t.locale;
document.title = t('title');
const locale = host.locale || t.locale;
const fmt = (n) => n.toLocaleString(locale);

const SLIDE_MS = 110;

const store = await openStore({ schema: 1, keys: ['game', 'records'] });
const state = {
  game: cleanGame(await store.get('game')) || newGame(4),
  records: cleanRecords(await store.get('records')),
};
const root = document.getElementById('app');

const save = () => Promise.all([store.set('game', state.game), store.set('records', state.records)]);

// MARK: - Tiles

/** Live tile elements by id, so moves can slide them instead of redrawing. */
const tileNodes = new Map();
let layer = null;

function tileClass(value) {
  const exp = Math.log2(value);
  return `tile v${Math.min(exp, 14)} d${Math.min(String(value).length, 5)}`;
}

function makeTile(tile, extra = '') {
  const node = h('div', { class: `${tileClass(tile.value)}${extra}`, 'aria-hidden': 'true' }, h('span', null, String(tile.value)));
  place(node, tile.r, tile.c);
  return node;
}

function place(node, r, c) {
  node.style.setProperty('--r', r);
  node.style.setProperty('--c', c);
}

function paintTiles(change) {
  if (!layer) return;
  const game = state.game;
  if (!change) {
    layer.replaceChildren();
    tileNodes.clear();
    for (const tile of game.tiles) {
      const node = makeTile(tile);
      tileNodes.set(tile.id, node);
      layer.append(node);
    }
    return;
  }
  // Slide the tiles that stay, and the merged-away tiles into the cell they merge in.
  for (const tile of game.tiles) {
    const node = tileNodes.get(tile.id);
    if (node) place(node, tile.r, tile.c);
  }
  for (const g of change.gone) {
    const node = tileNodes.get(g.id);
    if (!node) continue;
    place(node, g.r, g.c);
    tileNodes.delete(g.id);
    setTimeout(() => node.remove(), SLIDE_MS + 20);
  }
  for (const m of change.merges) {
    const node = makeTile(m, ' merged');
    tileNodes.set(m.id, node);
    layer.append(node);
  }
  const spawned = game.tiles.find((tile) => tile.id === game.spawned);
  if (spawned) {
    const node = makeTile(spawned, ' new');
    tileNodes.set(spawned.id, node);
    layer.append(node);
  }
}

// MARK: - Moves

let busy = false;

async function move(dir) {
  if (busy || state.game.over) return;
  const before = highestTile(state.game);
  const result = slide(state.game, dir);
  if (!result.moved) return;
  busy = true;
  state.game = result.game;
  state.records = updateRecords(state.records, state.game);
  if (state.game.over) state.records = countGame(state.records, state.game.size);
  paintTiles(result);
  drawScore();
  drawBoardLabel();
  const after = highestTile(state.game);
  if (result.merges.length || before !== after) drawLesson();
  const reached = MILESTONES.filter((m) => m > before && m <= after).pop();
  if (reached) toast(t('milestone', { n: fmt(reached) }));
  setTimeout(() => {
    busy = false;
    if (state.game.over) draw();
    else drawControls();
  }, SLIDE_MS);
  await save();
}

async function doUndo() {
  if (busy || !state.game.prev) return;
  state.game = undo(state.game);
  await save();
  draw();
}

async function restart(size = state.game.size) {
  if (state.game.moves > 0 && !state.game.over && !window.confirm(t('newGameConfirm'))) {
    draw();
    return;
  }
  state.game = newGame(size);
  await save();
  draw();
}

// Swipes on the board.
let swipe = null;
function onPointerDown(event) {
  if (event.button > 0) return;
  swipe = { x: event.clientX, y: event.clientY, id: event.pointerId };
}
function onPointerUp(event) {
  if (!swipe || event.pointerId !== swipe.id) return;
  const dir = swipeDirection(event.clientX - swipe.x, event.clientY - swipe.y);
  swipe = null;
  if (dir) move(dir);
}

const KEYS = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down', a: 'left', d: 'right', w: 'up', s: 'down' };
window.addEventListener('keydown', (event) => {
  if (event.metaKey || event.ctrlKey || event.altKey) return;
  if (event.target instanceof HTMLElement && event.target.closest('input, textarea, select')) return;
  const dir = KEYS[event.key];
  if (!dir) return;
  event.preventDefault();
  move(dir);
});

// MARK: - Views

let lessonNode = null;
let scoreNode = null;
let bestNode = null;
let controlsNode = null;
let boardNode = null;

function drawLesson() {
  const tile = highestTile(state.game);
  const learning = state.game.score === 0;
  const value = learning ? 2 : tile;
  const example = h('span', { class: 'example', 'aria-hidden': 'true' },
    h('b', null, value), '+', h('b', null, value), '→', h('b', { class: 'v2' }, value * 2));
  lessonNode.replaceChildren(example, learning ? t('swipe') : t('nextTile', { n: fmt(value * 2) }));
}

function drawScore() {
  if (scoreNode) scoreNode.textContent = fmt(state.game.score);
  if (bestNode) bestNode.textContent = fmt(state.records[state.game.size].score);
}

function boardLabel() {
  const g = state.game;
  const at = new Map(g.tiles.map((tile) => [tile.r * g.size + tile.c, tile.value]));
  const rows = [];
  for (let r = 0; r < g.size; r += 1) {
    const cells = [];
    for (let c = 0; c < g.size; c += 1) cells.push(at.has(r * g.size + c) ? String(at.get(r * g.size + c)) : t('emptyBoard'));
    rows.push(t('row', { n: r + 1, tiles: cells.join(', ') }));
  }
  return `${t('board', { n: g.size })}. ${rows.join('. ')}`;
}

function drawBoardLabel() {
  if (boardNode) boardNode.setAttribute('aria-label', boardLabel());
}

function controls() {
  return [
    h('button', { type: 'button', class: 'mk-button secondary', disabled: !state.game.prev, onclick: doUndo }, t('undo')),
    h('button', { type: 'button', class: 'mk-button', onclick: () => restart() }, t('newGame')),
  ];
}

function drawControls() {
  if (controlsNode) controlsNode.replaceChildren(...controls());
}

function boardView() {
  const g = state.game;
  const cells = [];
  for (let i = 0; i < g.size * g.size; i += 1) cells.push(h('div', { class: 'cell' }));
  layer = h('div', { class: 'tiles' });
  boardNode = h(
    'div',
    {
      class: 'board',
      role: 'img',
      style: `--n: ${g.size}`,
      'aria-label': boardLabel(),
      onpointerdown: onPointerDown,
      onpointerup: onPointerUp,
      onpointercancel: () => {
        swipe = null;
      },
    },
    h('div', { class: 'grid' }, cells),
    layer,
  );
  const wrap = h('div', { class: 'board-wrap' }, boardNode);
  if (g.over) {
    wrap.append(
      h(
        'div',
        { class: 'over', role: 'status', 'aria-live': 'polite' },
        h('h2', null, t('over')),
        h('p', null, t('overDetail', { score: fmt(g.score), tile: fmt(highestTile(g)) })),
        h(
          'div',
          { class: 'over-actions' },
          g.prev ? h('button', { type: 'button', class: 'mk-button secondary', onclick: doUndo }, t('undo')) : null,
          h('button', { type: 'button', class: 'mk-button', onclick: () => restart() }, t('tryAgain')),
        ),
      ),
    );
  }
  return wrap;
}

function recordsView() {
  const rows = SIZES.filter((size) => state.records[size].score > 0);
  if (!rows.length) return null;
  return h(
    'section',
    { class: 'mk-section' },
    h('h2', null, t('records')),
    h(
      'div',
      { class: 'mk-card records' },
      h(
        'table',
        null,
        h('thead', null, h('tr', null, h('th', null, t('size')), h('th', null, t('bestScore')), h('th', null, t('bestTile')), h('th', null, t('games')))),
        h(
          'tbody',
          null,
          rows.map((size) => {
            const r = state.records[size];
            return h('tr', null, h('td', null, t('sizeLabel', { n: size })), h('td', null, fmt(r.score)), h('td', null, r.tile ? fmt(r.tile) : '–'), h('td', null, fmt(r.games)));
          }),
        ),
      ),
    ),
  );
}

function draw() {
  lessonNode = h('div', { class: 'lesson' });
  drawLesson();
  scoreNode = h('span', { class: 'value' }, fmt(state.game.score));
  bestNode = h('span', { class: 'value' }, fmt(state.records[state.game.size].score));
  controlsNode = h('div', { class: 'controls' }, controls());
  render(
    root,
    header(t('title'), t('subtitle')),
    segments(
      SIZES.map((n) => ({ id: String(n), label: t('sizeLabel', { n }) })),
      String(state.game.size),
      (id) => {
        if (Number(id) !== state.game.size) restart(Number(id));
      },
      t('size'),
    ),
    h(
      'div',
      { class: 'scores' },
      h('div', { class: 'score', 'aria-live': 'polite' }, h('span', { class: 'label' }, t('score')), scoreNode),
      h('div', { class: 'score' }, h('span', { class: 'label' }, t('best')), bestNode),
    ),
    !state.game.over && lessonNode,
    boardView(),
    h(
      'div',
      { class: 'directions', role: 'group', 'aria-label': t('moveButtons') },
      Object.entries({ left: '←', up: '↑', down: '↓', right: '→' }).map(([dir, arrow]) =>
        h('button', { type: 'button', disabled: state.game.over, 'aria-label': t(dir), onclick: () => move(dir) }, arrow)),
    ),
    controlsNode,
    h('p', { class: 'mk-note' }, t('help')),
    recordsView(),
  );
  paintTiles(null);
}

draw();
host.ready();
