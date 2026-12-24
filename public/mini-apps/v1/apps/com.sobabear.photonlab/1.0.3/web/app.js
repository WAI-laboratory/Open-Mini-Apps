import { createI18n, h, host, openSheet, render, toast } from './kit/kit.js';
import { openStore } from './kit/store.js';
import { STRINGS } from './strings.js';
import { LEVELS } from './levels.js';
import { TILES, VELOCITY_I, VELOCITY_J, beamSegments, evaluate, sampleClick } from './optics.js';
import { s, drawTile, tileIcon } from './tiles.js';
import {
  boardTiles,
  cropFor,
  fixedTiles,
  isPlayerPiece,
  move,
  nextLevel,
  place,
  remaining,
  removeAt,
  restoreProgress,
  rotate,
  solvedCount,
  tileAt,
  viewFor,
} from './puzzle.js';

const t = createI18n(STRINGS);
document.documentElement.lang = t.locale;
document.title = t('title');

const reducedMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const store = await openStore({ schema: 1, keys: ['progress'] });
const progress = restoreProgress(await store.get('progress'));

const state = {
  levelId: progress.level,
  placed: progress.boards[progress.level] || [],
  selected: null,
  info: null,
  result: null,
  click: undefined,
  running: false,
  hintsOpen: false,
};

const root = document.getElementById('app');
const level = () => LEVELS.find((l) => l.id === state.levelId);
const percent = (p) => {
  const value = Math.round(p * 1000) / 10;
  return Number.isInteger(value) ? String(value) : value.toFixed(1);
};
const hints = (id) => {
  const value = t(`hint.${id}`);
  return Array.isArray(value) ? value : [];
};

// MARK: - Saving

function save() {
  progress.level = state.levelId;
  if (state.placed.length) progress.boards[state.levelId] = state.placed;
  else delete progress.boards[state.levelId];
  store.set('progress', progress);
}

function changeBoard(next) {
  if (next === state.placed) return;
  state.placed = next;
  state.result = null;
  state.click = undefined;
  save();
  frame();
}

function openLevel(id) {
  if (!LEVELS.some((l) => l.id === id)) return;
  save();
  state.levelId = id;
  state.hintsOpen = false;
  state.placed = progress.boards[id] || [];
  state.selected = null;
  state.info = null;
  state.result = null;
  state.click = undefined;
  save();
  frame();
  window.scrollTo({ top: 0 });
}

// MARK: - Goal

function goalLines(lvl) {
  const required = lvl.required ?? 1;
  const detectors = fixedTiles(lvl).filter((tile) => TILES[tile.name].detector).length;
  const toFeed = lvl.feed ?? detectors;
  const hasAlarm = lvl.tiles.some((tile) => tile.name === 'Mine');
  const lines = [];
  if (required === 0) lines.push(t('goalQuiet'));
  else if (required >= 1) lines.push(t(toFeed <= 1 ? 'goalAll' : 'goalAlways'));
  else lines.push(t('goalShare', { p: percent(required) }));
  if (toFeed > 1) lines.push(t('goalEvery', { n: toFeed }));
  if (hasAlarm && required > 0) lines.push(t('goalAlarm'));
  return lines;
}

// MARK: - Board

/** Pieces that are a line across the square: described by their tilt, not a direction. */
const LINE_BASE = { ThinMirror: 0, ThinSplitter: 0, Polarizer: 0, PolarizerNS: 0, PolarizerWE: 0, PolarizingSplitter: 45 };

/** How a piece sits on screen; a turned board turns it a quarter clockwise. */
function facing(tile, turned) {
  const type = TILES[tile.name];
  if (type.maxRotation === 1) return t('facingAny');
  if (tile.name in LINE_BASE) {
    const degrees = (((LINE_BASE[tile.name] + type.angle * tile.rotation - (turned ? 90 : 0)) % 180) + 180) % 180;
    return t(`tilt${degrees}`);
  }
  const quarter = Math.round((type.angle * tile.rotation) / 90) % 4;
  return t(`facing${turned ? (quarter + 3) % 4 : quarter}`);
}

function cellLabel(tile, turned) {
  if (!tile) return t('cellEmpty');
  return t(tile.frozen ? 'cellFixed' : 'cellPiece', { name: t(`tile.${tile.name}`), facing: facing(tile, turned) });
}

let boardRefs = null;

function buildBoard(wrap) {
  const lvl = level();
  const crop = cropFor(lvl);
  const width = wrap.clientWidth || 358;
  // Fit the board, the piece tray and the Fire button inside the viewport on one
  // screen. The tray and buttons below the board are already laid out: with an
  // empty board wrap their distance below the wrap top is the fixed overhead.
  const fire = root.querySelector('.fire');
  const trayNode = root.querySelector('.tray');
  const currentTrayHeight = trayNode ? trayNode.getBoundingClientRect().height : 0;
  let fullTrayHeight = currentTrayHeight;
  const savedPlaced = state.placed;
  const savedSelected = state.selected;
  try {
    state.placed = [];
    state.selected = null;
    const probe = trayView(lvl);
    const holder = document.createElement('div');
    holder.style.cssText = `position:absolute;left:-9999px;top:0;width:${width}px;visibility:hidden;pointer-events:none`;
    holder.setAttribute('aria-hidden', 'true');
    holder.append(probe);
    document.body.append(holder);
    fullTrayHeight = probe.getBoundingClientRect().height;
    holder.remove();
  } finally {
    state.placed = savedPlaced;
    state.selected = savedSelected;
  }
  const baseOverhead = fire ? Math.max(0, fire.getBoundingClientRect().bottom - wrap.getBoundingClientRect().top) : 162;
  // Reserve the height of the full tray so placing pieces never resizes the board.
  const overhead = baseOverhead + Math.max(0, fullTrayHeight - currentTrayHeight);
  const height = Math.max(120, Math.min(window.innerHeight - overhead - 1, 560));
  const flat = viewFor(crop, false);
  const flatCell = Math.floor(Math.min(width / flat.columns, height / flat.rows, 72));
  let turned = false;
  let cell = flatCell;
  if (flatCell < 30) {
    const rotated = viewFor(crop, true);
    const turnedCell = Math.floor(Math.min(width / rotated.columns, height / rotated.rows, 72));
    if (turnedCell > flatCell) {
      turned = true;
      cell = turnedCell;
    }
  }
  const view = viewFor(crop, turned);
  const grid = h('div', {
    class: 'board',
    role: 'group',
    'aria-label': t('boardLabel', { columns: view.columns, rows: view.rows }),
    style: `--cols:${view.columns};--rows:${view.rows};--cell:${cell}px`,
  });
  const cells = new Map();
  const absorbed = new Map((state.result ? state.result.absorption : []).map((a) => [`${a.i},${a.j}`, a]));
  for (let row = 0; row < view.rows; row += 1) {
    for (let col = 0; col < view.columns; col += 1) {
      const { i, j } = view.toBoard(col, row);
      const tile = tileAt(lvl, state.placed, i, j);
      const mine = tile && !tile.frozen;
      const hit = absorbed.get(`${i},${j}`);
      const caught = state.click && state.click.i === i && state.click.j === j;
      const button = h(
        'button',
        {
          type: 'button',
          class: `cell${tile?.name === 'Source' ? ' emitter' : tile?.name.startsWith('Detector') ? ' receiver' : ''}${tile ? (tile.frozen ? ' fixed' : ' mine') : ''}${caught ? ' caught' : ''}${state.selected && !tile ? ' target' : ''}`,
          'data-i': i,
          'data-j': j,
          'aria-label': hit ? `${cellLabel(tile, view.turned)}, ${percent(hit.probability)}%` : cellLabel(tile, view.turned),
        },
        tile
          ? s(
              'svg',
              { viewBox: '-50 -50 100 100', 'aria-hidden': 'true', focusable: 'false' },
              s('g', { transform: view.turned ? 'rotate(90)' : null }, drawTile(tile.name, tile.rotation)),
            )
          : null,
        hit && hit.probability >= 0.005
          ? h('span', { class: `prob${tile && TILES[tile.name].detector ? ' good' : ''}${tile && tile.name === 'Mine' ? ' bad' : ''}`, 'aria-hidden': 'true' }, `${percent(hit.probability)}%`)
          : null,
      );
      if (mine) button.style.touchAction = 'none';
      cells.set(`${i},${j}`, button);
      grid.append(button);
    }
  }
  const beam = s('svg', { class: 'beam', viewBox: `0 0 ${view.columns * 100} ${view.rows * 100}`, preserveAspectRatio: 'none', 'aria-hidden': 'true' });
  grid.append(beam);
  wrap.replaceChildren(grid);
  boardRefs = { grid, beam, view, cells };
  if (state.result) drawBeam(state.result.history, false);
  grid.addEventListener('click', onBoardClick);
  grid.addEventListener('pointerdown', onBoardPointerDown);
}

// MARK: - Beam

const center = (view, i, j) => {
  const { col, row } = view.toScreen(i, j);
  return { x: col * 100 + 50, y: row * 100 + 50 };
};

/** Draws the light's path; with `animate`, step by step. Resolves when done. */
function drawBeam(history, animate) {
  const { beam, view } = boardRefs;
  beam.replaceChildren();
  const steps = beamSegments(history);
  const lines = new Map();
  const glow = s('g', { class: 'front' });
  const paths = s('g');
  beam.append(paths, glow);
  const showStep = (k) => {
    glow.replaceChildren();
    for (const seg of steps[k]) {
      const a = center(view, seg.i, seg.j);
      const b = center(view, seg.i + VELOCITY_I[seg.dir], seg.j + VELOCITY_J[seg.dir]);
      const key = `${seg.i}_${seg.j}_${seg.dir}`;
      const strength = Math.min(1, Math.sqrt(seg.intensity));
      let node = lines.get(key);
      if (!node) {
        node = s('line', { x1: a.x, y1: a.y, x2: b.x, y2: b.y, class: 'ray' });
        node.dataset.strength = '0';
        lines.set(key, node);
        paths.append(node);
      }
      if (strength > Number(node.dataset.strength)) {
        node.dataset.strength = String(strength);
        node.setAttribute('stroke-width', String(3 + 7 * strength));
        node.setAttribute('stroke-opacity', String(0.3 + 0.7 * strength));
      }
      if (animate) glow.append(s('circle', { cx: b.x, cy: b.y, r: 6 + 10 * strength, 'fill-opacity': 0.25 + 0.75 * strength }));
    }
  };
  if (!animate || reducedMotion) {
    steps.forEach((_, k) => showStep(k));
    glow.replaceChildren();
    return Promise.resolve();
  }
  const stepMs = steps.length <= 24 ? 85 : Math.max(12, 2000 / steps.length);
  return new Promise((resolve) => {
    let k = 0;
    const started = performance.now();
    const tick = (now) => {
      const target = Math.min(steps.length, Math.floor((now - started) / stepMs) + 1);
      while (k < target) showStep(k++);
      if (k < steps.length) requestAnimationFrame(tick);
      else {
        glow.replaceChildren();
        resolve();
      }
    };
    requestAnimationFrame(tick);
  });
}

async function fire() {
  if (state.running) return;
  const lvl = level();
  state.running = true;
  state.result = null;
  state.click = undefined;
  frame();
  const result = evaluate(boardTiles(lvl, state.placed), lvl);
  await drawBeam(result.history, true);
  state.result = result;
  state.click = sampleClick(result.absorption);
  state.running = false;
  if (result.won && !progress.solved[lvl.id]) {
    progress.solved[lvl.id] = true;
    save();
  }
  frame();
  const status = document.querySelector('.result');
  if (status) status.scrollIntoView({ block: 'nearest', behavior: reducedMotion ? 'auto' : 'smooth' });
}

// MARK: - Tapping and dragging

let drag = null;
let suppressClick = false;

function cellAt(target) {
  const cell = target && target.closest && target.closest('.cell');
  return cell ? { i: Number(cell.dataset.i), j: Number(cell.dataset.j) } : null;
}

function onBoardClick(event) {
  if (suppressClick || state.running) return;
  const at = cellAt(event.target);
  if (!at) return;
  const lvl = level();
  const tile = tileAt(lvl, state.placed, at.i, at.j);
  if (tile && !tile.frozen) {
    state.info = tile.name;
    changeBoard(rotate(state.placed, at.i, at.j));
  } else if (tile) {
    state.info = tile.name;
    if (TILES[tile.name].source) fire();
    else frame();
  } else if (state.selected) {
    const name = state.selected;
    const next = place(lvl, state.placed, name, at.i, at.j);
    if (!remaining(lvl, next)[name]) state.selected = null;
    changeBoard(next);
  }
}

function onBoardPointerDown(event) {
  if (state.running || event.button > 0) return;
  const at = cellAt(event.target);
  if (!at || !isPlayerPiece(level(), state.placed, at.i, at.j)) return;
  const piece = state.placed.find((p) => p.i === at.i && p.j === at.j);
  startDrag(event, { from: at, name: piece.name, rotation: piece.rotation });
}

function startDrag(event, info) {
  drag = { ...info, x: event.clientX, y: event.clientY, moved: false, ghost: null, over: null };
}

function highlight(cell) {
  if (drag.over) drag.over.classList.remove('drop');
  drag.over = cell;
  if (cell) cell.classList.add('drop');
}

window.addEventListener(
  'pointermove',
  (event) => {
    if (!drag) return;
    if (!drag.moved) {
      if (Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < 8) return;
      drag.moved = true;
      const turned = boardRefs && boardRefs.view.turned;
      drag.ghost = h('div', { class: 'ghost', 'aria-hidden': 'true' }, tileIcon(drag.name, drag.rotation, turned ? 'turned' : ''));
      document.body.append(drag.ghost);
      if (drag.from) {
        const source = boardRefs.cells.get(`${drag.from.i},${drag.from.j}`);
        if (source) source.classList.add('lifted');
      }
    }
    event.preventDefault();
    const edge = 48;
    if (event.clientY > window.innerHeight - edge) window.scrollBy(0, 12);
    else if (event.clientY < edge) window.scrollBy(0, -12);
    drag.ghost.style.transform = `translate(${event.clientX}px, ${event.clientY}px)`;
    const under = document.elementFromPoint(event.clientX, event.clientY);
    const cell = under && under.closest('.cell');
    highlight(cell && !cell.classList.contains('fixed') ? cell : null);
  },
  { passive: false },
);

function endDrag(event, cancelled) {
  if (!drag) return;
  const current = drag;
  drag = null;
  if (current.over) current.over.classList.remove('drop');
  if (current.ghost) current.ghost.remove();
  if (!current.moved) return;
  suppressClick = true;
  setTimeout(() => {
    suppressClick = false;
  }, 0);
  if (cancelled) {
    frame();
    return;
  }
  const under = document.elementFromPoint(event.clientX, event.clientY);
  const at = cellAt(under);
  const lvl = level();
  if (current.from) {
    if (under && under.closest('.tray')) changeBoard(removeAt(state.placed, current.from.i, current.from.j));
    else if (at) changeBoard(move(lvl, state.placed, current.from, at));
    else frame();
  } else if (at) {
    state.info = current.name;
    changeBoard(place(lvl, state.placed, current.name, at.i, at.j));
  }
}

window.addEventListener('pointerup', (event) => endDrag(event, false));
window.addEventListener('pointercancel', (event) => endDrag(event, true));

// MARK: - Parts of the page

function levelNav(lvl) {
  const index = LEVELS.indexOf(lvl);
  return h(
    'nav',
    { class: 'level-nav' },
    h('button', { type: 'button', class: 'nav-arrow', 'aria-label': t('previous'), disabled: index === 0, onclick: () => openLevel(LEVELS[index - 1].id) }, '‹'),
    h(
      'button',
      { type: 'button', class: 'level-title', onclick: showLevels },
      h('span', { class: 'level-number' }, t('levelOf', { n: lvl.id, total: LEVELS.length }), progress.solved[lvl.id] ? h('span', { class: 'check' }, ` ✓ ${t('solved')}`) : null),
      h('strong', null, t(`level.${lvl.id}`)),
    ),
    h('button', { type: 'button', class: 'nav-arrow', 'aria-label': t('next'), disabled: index === LEVELS.length - 1, onclick: () => openLevel(LEVELS[index + 1].id) }, '›'),
  );
}

function goalCard(lvl) {
  const list = hints(lvl.id);
  return h(
    'section',
    { class: 'goal' },
    lvl.id === 1 ? h('p', null, t('route')) : goalLines(lvl).map((line) => h('p', null, line)),
    list.length
      ? h('details', { class: 'hints', open: state.hintsOpen, ontoggle: (event) => {
          if (event.target.isConnected) state.hintsOpen = event.target.open;
        } }, h('summary', null, t('hints')), h('ul', null, list.map((hint) => h('li', null, hint))))
      : null,
  );
}

function resultCard(lvl) {
  if (state.running) return h('p', { class: 'result running', role: 'status' }, t('firing'));
  const r = state.result;
  if (!r) return h('p', { class: 'result empty', role: 'status' });
  let message;
  if (r.won) message = t('wonDetail', { p: percent(r.detected) });
  else if (r.reason === 'alarm') message = t('failAlarm', { p: percent(r.alarm) });
  else if (r.reason === 'detectors') message = t('failDetectors', { n: r.missing });
  else if (r.reason === 'probability') message = t('failProbability', { p: percent(r.detected), goal: percent(r.required) });
  else message = t('failNone');
  const caught = state.click ? tileAt(lvl, state.placed, state.click.i, state.click.j) : null;
  const next = nextLevel(progress, lvl.id);
  return h(
    'section',
    { class: `result mk-card ${r.won ? 'won' : 'lost'}`, role: 'status' },
    r.won ? h('h2', null, `🎉 ${t('won')}`) : null,
    h('p', { class: 'message' }, message),
    h('p', { class: 'mk-note' }, caught ? t('clickAt', { name: t(`tile.${caught.name}`) }) : t('clickNone'), ' ', t('clickHelp')),
    r.won
      ? next
        ? h('button', { type: 'button', class: 'mk-button block', onclick: () => openLevel(next) }, `${t('next')} ›`)
        : h('p', { class: 'message' }, t('allSolved'))
      : null,
  );
}

function trayView(lvl) {
  const left = remaining(lvl, state.placed);
  const names = Object.keys(left);
  return h(
    'section',
    { class: 'tray', 'aria-label': t('tray') },
    h('h2', null, t('tray')),
    names.length
      ? h(
          'div',
          { class: 'tray-items' },
          names.map((name) => {
            const chip = h(
              'button',
              {
                type: 'button',
                class: 'piece-chip',
                'aria-pressed': state.selected === name ? 'true' : 'false',
                'aria-label': `${t(`tile.${name}`)} × ${left[name]}`,
                onclick: () => {
                  if (suppressClick) return;
                  state.selected = state.selected === name ? null : name;
                  state.info = name;
                  frame();
                },
              },
              tileIcon(name, 0),
              h('span', null, t(`tile.${name}`)),
              h('span', { class: 'count' }, `×${left[name]}`),
            );
            chip.style.touchAction = 'none';
            chip.addEventListener('pointerdown', (event) => {
              if (!state.running && event.button <= 0) startDrag(event, { from: null, name, rotation: 0 });
            });
            return chip;
          }),
        )
      : h('p', { class: 'mk-note' }, t('trayEmpty')),
    h('p', { class: 'mk-note' }, state.selected ? t('selected', { name: t(`tile.${state.selected}`) }) : t('trayHelp')),
  );
}

function infoCard() {
  if (!state.info) return h('p', { class: 'mk-note' }, t('fixedNote'));
  return h(
    'div',
    { class: 'info mk-card' },
    tileIcon(state.info, 0),
    h('div', null, h('strong', null, t(`tile.${state.info}`)), h('p', null, t(`tileInfo.${state.info}`))),
  );
}

function showLevels() {
  const body = h(
    'div',
    null,
    h('p', { class: 'mk-note' }, t('solvedCount', { n: solvedCount(progress), total: LEVELS.length })),
    h(
      'ul',
      { class: 'level-list' },
      LEVELS.map((l) =>
        h(
          'li',
          null,
          h(
            'button',
            {
              type: 'button',
              class: `level-row${l.id === state.levelId ? ' current' : ''}`,
              'aria-current': l.id === state.levelId ? 'true' : null,
              onclick: (event) => {
                event.target.closest('dialog').querySelector('.mk-sheet-header button').click();
                openLevel(l.id);
              },
            },
            h('span', { class: 'num' }, String(l.id)),
            h('span', { class: 'name' }, t(`level.${l.id}`)),
            h('span', { class: `state${progress.solved[l.id] ? '' : ' now'}` }, progress.solved[l.id] ? '✓' : l.id === state.levelId ? t('current') : ''),
          ),
        ),
      ),
    ),
  );
  openSheet({ title: t('levels'), cancel: t('close'), body });
}

const GLOSSARY = ['Source', 'Detector', 'ThinMirror', 'ThinSplitter', 'Glass', 'VacuumJar', 'Rock', 'Absorber', 'Mine', 'SugarSolution', 'DoubleSugarSolution', 'PolarizerWE', 'PolarizingSplitter', 'FaradayRotator', 'DetectorFour'];

function showHowTo() {
  openSheet({
    title: t('howTo'),
    cancel: t('close'),
    body: h(
      'div',
      { class: 'howto' },
      ['how1', 'how2', 'how3'].map((k) => h('p', null, t(k))),
      h('h3', null, t('pieces')),
      h(
        'ul',
        { class: 'glossary' },
        GLOSSARY.map((name) => h('li', null, tileIcon(name, 0), h('div', null, h('strong', null, t(`tile.${name}`)), h('p', null, t(`tileInfo.${name}`))))),
      ),
    ),
  });
}

// MARK: - Layout

function frame() {
  const lvl = level();
  const wrap = h('div', { class: 'board-wrap' });
  render(
    root,
    levelNav(lvl),
    goalCard(lvl),
    wrap,
    trayView(lvl),
    h(
      'div',
      { class: 'controls' },
      h('button', { type: 'button', class: 'mk-button fire', disabled: state.running, onclick: fire }, `⚡ ${t('fire')}`),
      h(
        'button',
        {
          type: 'button',
          class: 'mk-button secondary',
          disabled: state.running || !state.placed.length,
          onclick: () => {
            state.selected = null;
            changeBoard([]);
            toast(t('resetDone'));
          },
        },
        t('reset'),
      ),
    ),
    resultCard(lvl),
    infoCard(),
    h(
      'footer',
      { class: 'footer' },
      h('button', { type: 'button', class: 'mk-button secondary block', onclick: showHowTo }, t('howTo')),
      h('p', { class: 'mk-note credit' }, t('credit'), ' ', h('a', { href: 'https://github.com/stared/quantum-game' }, t('source'))),
    ),
  );
  buildBoard(wrap);
}

frame();
host.ready();

let resizeTimer;
window.addEventListener('resize', () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => {
    if (!state.running && !drag) frame();
  }, 150);
});
window.addEventListener('pagehide', save);
