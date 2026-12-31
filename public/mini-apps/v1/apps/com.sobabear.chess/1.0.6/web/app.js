import { copyText, createI18n, h, header, host, openSheet, render, segments, toast } from './kit/kit.js';
import { openStore } from './kit/store.js';
import { STRINGS } from './strings.js';
import { LEVELS, capturedPieces, chooseMove, colorOf, gameStatus, legalMoves, materialBalance, replay, squareName, toUci, typeOf } from './chess.js';
import { cleanGame, cleanSettings, cleanStats, canTakeBack, movePairs, newGame, outcomeFor, recordGame, takeBack, toPgn } from './game.js';
import { movePlan } from './motion.js';
import { pieceSvg } from './pieces.js';

const t = createI18n(STRINGS);
document.documentElement.lang = t.locale;
document.title = t('title');

const PIECE_NAMES = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' };
const sideName = (color) => t(color === 'w' ? 'white' : 'black');

const store = await openStore({ schema: 1, keys: ['game', 'settings', 'stats'] });
const state = {
  settings: cleanSettings(await store.get('settings')),
  stats: cleanStats(await store.get('stats')),
  game: cleanGame(await store.get('game')),
  selected: -1,
  busy: false,
  flipped: false,
  promotion: null,
  animate: null,
  checkPulse: null,
  note: '',
};
if (!state.game) state.game = newGame(state.settings);

let view = replay(state.game.fen, state.game.moves);
let status = gameStatus(view.pos, view.keys);
const root = document.getElementById('app');

function refresh() {
  view = replay(state.game.fen, state.game.moves);
  status = gameStatus(view.pos, view.keys);
}

const save = () => store.set('game', state.game);

const vsComputer = () => state.game.mode === 'computer';
const over = () => Boolean(state.game.result);
const humanTurn = () => !over() && !state.busy && (!vsComputer() || view.pos.turn === state.game.human);
/** The color at the bottom of the board. */
const bottom = () => {
  if (vsComputer()) return state.game.human;
  return state.flipped ? 'b' : 'w';
};

// MARK: - Playing

async function finish(result, reason) {
  state.game = { ...state.game, result, reason };
  const recorded = recordGame(state.stats, state.game);
  state.game = recorded.game;
  if (recorded.stats !== state.stats) {
    state.stats = recorded.stats;
    await store.set('stats', state.stats);
  }
}

async function play(move, { byComputer = false } = {}) {
  state.game = { ...state.game, moves: [...state.game.moves, toUci(move)] };
  state.selected = -1;
  state.promotion = null;
  state.animate = movePlan(move);
  refresh();
  state.note = byComputer ? t('computerPlayed', { san: view.sans[view.sans.length - 1] }) : '';
  if (status.over) await finish(status.result, status.reason);
  // If the computer moves next, show its thinking state in this same draw: a second
  // draw right after would wipe the slide and capture feedback that just started.
  const computerNext = !over() && vsComputer() && view.pos.turn !== state.game.human;
  if (computerNext) state.busy = true;
  await save();
  draw();
  computerTurn({ afterMoveDrawn: computerNext });
}

function computerTurn({ afterMoveDrawn = false } = {}) {
  if (!vsComputer() || over() || view.pos.turn === state.game.human) return;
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
      const level = LEVELS[state.game.level];
      const { move } = chooseMove(view.pos, { ...level, history: view.positions });
      state.busy = false;
      if (move) await play(move, { byComputer: true });
      else draw();
    }, 220),
  );
}

function tapSquare(sq) {
  if (!humanTurn()) return;
  const pos = view.pos;
  const piece = pos.board[sq];
  if (state.selected >= 0) {
    const options = legalMoves(pos).filter((m) => m.from === state.selected && m.to === sq);
    if (options.length) {
      if (options.length > 1) {
        state.promotion = { from: state.selected, to: sq };
        draw();
        return;
      }
      play(options[0]);
      return;
    }
  }
  if (piece && colorOf(piece) === pos.turn && sq !== state.selected) state.selected = sq;
  else state.selected = -1;
  state.promotion = null;
  draw();
}

function promote(type) {
  const { from, to } = state.promotion;
  const move = legalMoves(view.pos).find((m) => m.from === from && m.to === to && m.promo === type);
  if (move) play(move);
}

// MARK: - Dragging

let drag = null;
let suppressClick = false;

function onPointerDown(event, sq) {
  if (!humanTurn() || event.button > 0) return;
  const piece = view.pos.board[sq];
  if (!piece || colorOf(piece) !== view.pos.turn) return;
  const art = event.currentTarget.querySelector('.piece');
  if (!art) return;
  drag = { sq, startX: event.clientX, startY: event.clientY, art, ghost: null, pointer: event.pointerId };
}

function onPointerMove(event) {
  if (!drag || event.pointerId !== drag.pointer) return;
  const dx = event.clientX - drag.startX;
  const dy = event.clientY - drag.startY;
  if (!drag.ghost) {
    if (Math.hypot(dx, dy) < 8) return;
    if (state.selected !== drag.sq) {
      state.selected = drag.sq;
      state.promotion = null;
      draw();
      drag.art = root.querySelector(`[data-sq="${drag.sq}"] .piece`);
    }
    const rect = drag.art.getBoundingClientRect();
    drag.size = rect.width;
    drag.ghost = drag.art.cloneNode(true);
    drag.ghost.classList.add('ghost');
    drag.ghost.style.width = `${rect.width * 1.25}px`;
    drag.ghost.style.height = `${rect.width * 1.25}px`;
    document.body.append(drag.ghost);
    drag.art.style.opacity = '0.25';
  }
  event.preventDefault();
  const size = drag.size * 1.25;
  drag.ghost.style.transform = `translate(${event.clientX - size / 2}px, ${event.clientY - size * 0.8}px)`;
  const over = document.elementFromPoint(event.clientX, event.clientY);
  const target = over && over.closest('[data-sq]');
  for (const node of root.querySelectorAll('.square.hover')) node.classList.remove('hover');
  if (target) target.classList.add('hover');
}

function onPointerUp(event) {
  if (!drag || event.pointerId !== drag.pointer) return;
  const current = drag;
  drag = null;
  if (!current.ghost) return;
  current.ghost.remove();
  current.art.style.opacity = '';
  suppressClick = true;
  setTimeout(() => {
    suppressClick = false;
  }, 0);
  const over = document.elementFromPoint(event.clientX, event.clientY);
  const target = over && over.closest('[data-sq]');
  if (target) {
    const sq = Number(target.dataset.sq);
    if (sq !== current.sq && legalMoves(view.pos).some((m) => m.from === current.sq && m.to === sq)) {
      tapSquare(sq);
      return;
    }
  }
  draw();
}

window.addEventListener('pointermove', onPointerMove, { passive: false });
window.addEventListener('pointerup', onPointerUp);
window.addEventListener('pointercancel', onPointerUp);

// MARK: - Views

function statusText() {
  const g = state.game;
  if (g.result) {
    let headline;
    if (g.result === '1/2-1/2') headline = t('draw');
    else if (vsComputer()) headline = outcomeFor(g.result, g.human) === 'won' ? `🎉 ${t('youWon')}` : t('youLost');
    else headline = g.result === '1-0' ? t('whiteWins') : t('blackWins');
    let detail = '';
    if (g.reason === 'resign') detail = t('resigned', { side: sideName(g.result === '1-0' ? 'b' : 'w') });
    else if (g.reason) detail = t(g.reason);
    return { headline, detail };
  }
  if (state.busy) return { headline: t('thinking'), detail: state.note };
  const turn = vsComputer() ? t('yourMove') : t(view.pos.turn === 'w' ? 'whiteToMove' : 'blackToMove');
  let detail = state.note;
  if (state.selected >= 0) {
    const piece = t(PIECE_NAMES[typeOf(view.pos.board[state.selected])]);
    detail = t(legalMoves(view.pos).some((m) => m.from === state.selected) ? 'moveTo' : 'blocked', { piece });
  } else if (!detail && !g.moves.length) {
    detail = t('choose');
  }
  return { headline: status.check ? `${t('check')} ${turn}` : turn, detail };
}

/** Names for PGN headers and shared results. */
function playerNames() {
  if (!vsComputer()) return { white: t('white'), black: t('black') };
  const computer = t('vsComputer', { level: t(state.game.level) });
  return state.game.human === 'w' ? { white: t('you'), black: computer } : { white: computer, black: t('you') };
}

function shareText() {
  const g = state.game;
  const moves = view.sans.length;
  if (!g.result) return t('shareOngoing', { moves });
  const reason = t(`end_${g.reason || 'checkmate'}`);
  if (g.result === '1/2-1/2') return t('shareDraw', { reason, moves });
  if (vsComputer()) return t('shareComputer', { outcome: outcomeFor(g.result, g.human) === 'won' ? t('won') : t('lost'), level: t(g.level), moves });
  return t('shareFriend', { side: sideName(g.result === '1-0' ? 'w' : 'b'), reason, moves });
}

async function copyPgn() {
  const { white, black } = playerNames();
  toast((await copyText(toPgn(state.game, view.sans, { white, black }))) ? t('pgnCopied') : t('copyFailed'));
}

async function copyResult() {
  toast((await copyText(shareText())) ? t('resultCopied') : t('copyFailed'));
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
        ? `${t('vsComputer', { level: t(state.game.level) })} · ${t('playingAs', { side: sideName(state.game.human) })}`
        : t('friend'),
    ),
  );
}

function capturedView(color) {
  // Pieces `color` has captured are the other side's losses.
  const lost = capturedPieces(view.pos.board)[color === 'w' ? 'b' : 'w'];
  const balance = materialBalance(view.pos.board) * (color === 'w' ? 1 : -1);
  return h(
    'div',
    { class: 'captured', 'aria-label': t('capturedBy', { side: sideName(color) }) },
    h('span', { class: `side-dot ${color}`, 'aria-hidden': 'true' }),
    h('span', { class: 'side-name' }, vsComputer() ? (color === state.game.human ? sideName(color) : t('computer')) : sideName(color)),
    h('span', { class: 'pieces' }, lost.map((p) => pieceSvg(p))),
    balance > 0 ? h('span', { class: 'ahead' }, t('ahead', { n: balance })) : null,
  );
}

function squareLabel(sq, piece, targets) {
  let label = piece
    ? t('squarePiece', { square: squareName(sq), color: sideName(colorOf(piece)), piece: t(PIECE_NAMES[typeOf(piece)]) })
    : t('squareEmpty', { square: squareName(sq) });
  if (sq === state.selected) label += `, ${t('selected')}`;
  if (targets.has(sq)) label += `, ${t(piece ? 'canCapture' : 'canMove')}`;
  return label;
}

function boardView() {
  const pos = view.pos;
  const flip = bottom() === 'b';
  const targets = new Set(state.selected >= 0 ? legalMoves(pos).filter((m) => m.from === state.selected).map((m) => m.to) : []);
  const last = view.moves[view.moves.length - 1];
  const checkSq = status.check ? pos.board.indexOf(pos.turn === 'w' ? 'K' : 'k') : -1;
  const grid = h('div', { class: 'board', role: 'group', 'aria-label': t('board') });
  for (let i = 0; i < 64; i += 1) {
    const sq = flip ? 63 - i : i;
    const row = sq >> 3;
    const col = sq & 7;
    const piece = pos.board[sq];
    const classes = ['square', (row + col) % 2 ? 'dark' : 'light'];
    if (last && (sq === last.from || sq === last.to)) classes.push('last');
    if (sq === state.selected) classes.push('selected');
    if (targets.has(sq)) classes.push(piece ? 'capture' : 'target');
    if (targets.has(sq) && !piece && pos.ep === sq) classes.splice(classes.indexOf('target'), 1, 'capture');
    if (sq === checkSq) classes.push('check');
    const showFile = i >= 56;
    const showRank = i % 8 === 0;
    grid.append(
      h(
        'button',
        {
          type: 'button',
          class: classes.join(' '),
          'data-sq': sq,
          'aria-label': squareLabel(sq, piece, targets),
          onclick: () => {
            if (!suppressClick) tapSquare(sq);
          },
          onpointerdown: (event) => onPointerDown(event, sq),
        },
        showRank ? h('span', { class: 'coord rank', 'aria-hidden': 'true' }, String(8 - row)) : null,
        showFile ? h('span', { class: 'coord file', 'aria-hidden': 'true' }, 'abcdefgh'[col]) : null,
        piece ? pieceSvg(piece) : null,
      ),
    );
  }
  const wrap = h('div', { class: 'board-wrap' }, grid);
  if (state.promotion) {
    const color = pos.turn;
    wrap.append(
      h(
        'div',
        { class: 'promotion', role: 'dialog', 'aria-label': t('promoteTo') },
        h('p', null, t('promoteTo')),
        h(
          'div',
          { class: 'choices' },
          ['q', 'r', 'b', 'n'].map((type) =>
            h(
              'button',
              { type: 'button', class: 'choice', 'aria-label': t(PIECE_NAMES[type]), onclick: () => promote(type) },
              pieceSvg(color === 'w' ? type.toUpperCase() : type),
            ),
          ),
        ),
        h(
          'button',
          {
            type: 'button',
            class: 'mk-button secondary',
            onclick: () => {
              state.promotion = null;
              draw();
            },
          },
          t('cancel'),
        ),
      ),
    );
  }
  return wrap;
}

function actionsView() {
  const g = state.game;
  const buttons = [];
  if (!over()) {
    buttons.push(
      h('button', { type: 'button', class: 'mk-button secondary', disabled: !canTakeBack(g) || state.busy, onclick: undo }, t('undo')),
    );
  }
  if (!vsComputer()) {
    buttons.push(
      h(
        'button',
        {
          type: 'button',
          class: 'mk-button secondary',
          onclick: () => {
            state.flipped = !state.flipped;
            draw();
          },
        },
        t('flip'),
      ),
    );
  }
  if (!over() && g.moves.length) {
    buttons.push(h('button', { type: 'button', class: 'mk-button secondary', disabled: state.busy, onclick: resign }, t('resign')));
  }
  buttons.push(h('button', { type: 'button', class: 'mk-button', onclick: askNewGame }, t('newGame')));
  return h('div', { class: `actions n${buttons.length}` }, buttons);
}

function movesView() {
  const pairs = movePairs(view.sans);
  return h(
    'section',
    { class: 'mk-section' },
    h('h2', null, t('moves')),
    h(
      'div',
      { class: 'mk-card moves' },
      pairs.length
        ? h(
            'ol',
            { class: 'move-list' },
            pairs.map((p) => h('li', null, h('span', { class: 'n' }, `${p.n}.`), h('span', null, p.white), h('span', null, p.black))),
          )
        : h('p', { class: 'empty' }, t('noMoves')),
    ),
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

function shareView() {
  if (!state.game.moves.length) return null;
  const buttons = [h('button', { type: 'button', class: 'mk-button secondary', onclick: copyPgn }, t('copyPgn'))];
  if (state.game.result) buttons.push(h('button', { type: 'button', class: 'mk-button secondary', onclick: copyResult }, t('copyResult')));
  return h(
    'section',
    { class: 'mk-section' },
    h('h2', null, t('share')),
    h('div', { class: 'mk-card share-card' }, h('p', { class: 'mk-note' }, t('shareHint')), h('div', { class: 'mk-actions' }, buttons)),
  );
}

const MOTION_MS = 180;
const CHECK_PULSE_MS = 720;
const motionQuery = typeof window.matchMedia === 'function' ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
const reducedMotion = () => Boolean(motionQuery && motionQuery.matches);
let motionTimers = [];
function later(fn, ms) {
  const id = setTimeout(fn, ms);
  motionTimers.push(id);
  return id;
}
function clearMotionTimers() {
  for (const id of motionTimers) clearTimeout(id);
  motionTimers = [];
}

function draw() {
  const focusSquare = document.activeElement?.dataset.sq;
  clearMotionTimers();
  const top = bottom() === 'w' ? 'b' : 'w';
  render(
    root,
    header(t('title'), t('subtitle')),
    statusView(),
    h('div', { class: 'table' }, capturedView(top), boardView(), capturedView(bottom())),
    actionsView(),
    shareView(),
    movesView(),
    statsView(),
    h('p', { class: 'mk-note' }, t('rules')),
  );
  if (focusSquare) root.querySelector(`[data-sq="${focusSquare}"]`)?.focus({ preventScroll: true });
  animateLast();
}

function applyCheckPulse(pulse) {
  const cell = root.querySelector(`[data-sq="${pulse.square}"]`);
  const elapsed = Math.max(0, performance.now() - pulse.startedAt);
  const remaining = CHECK_PULSE_MS - elapsed;
  if (!cell || remaining <= 0) {
    if (state.checkPulse === pulse) state.checkPulse = null;
    return;
  }
  // A redraw while the pulse is still running continues it from the same point.
  cell.style.animationDelay = `${-elapsed}ms`;
  cell.classList.add('check-pulse');
  later(() => {
    if (cell.isConnected) {
      cell.classList.remove('check-pulse');
      cell.style.animationDelay = '';
    }
    if (state.checkPulse === pulse) state.checkPulse = null;
  }, remaining + 40);
}

function animateLast() {
  const a = state.animate;
  state.animate = null;
  // Visual only: the position is already final before any animation starts.
  if (reducedMotion()) {
    state.checkPulse = null;
    return;
  }
  if (a) {
    const flip = bottom() === 'b' ? -1 : 1;
    const slide = (from, to, pawn = null) => {
      const cell = root.querySelector(`[data-sq="${to}"]`);
      if (!cell) return;
      let node = cell.querySelector('.piece');
      if (!node) return;
      let finalPiece = null;
      if (pawn) {
        finalPiece = node;
        const moving = pieceSvg(pawn);
        finalPiece.replaceWith(moving);
        node = moving;
      }
      const size = cell.getBoundingClientRect().width;
      const dx = ((from & 7) - (to & 7)) * size * flip;
      const dy = ((from >> 3) - (to >> 3)) * size * flip;
      node.style.setProperty('--dx', `${dx}px`);
      node.style.setProperty('--dy', `${dy}px`);
      node.classList.add('sliding');
      let settled = false;
      const settle = () => {
        if (settled) return;
        settled = true;
        if (!node.isConnected) return;
        node.classList.remove('sliding');
        node.style.removeProperty('--dx');
        node.style.removeProperty('--dy');
        if (finalPiece && node.parentElement === cell) node.replaceWith(finalPiece);
      };
      node.addEventListener('animationend', settle, { once: true });
      later(settle, MOTION_MS + 200);
    };
    slide(a.from, a.to, a.promo ? a.piece : null);
    for (const step of a.companions) slide(step.from, step.to);
    for (const gone of a.disappearing) {
      const cell = root.querySelector(`[data-sq="${gone.square}"]`);
      if (!cell) continue;
      const ghost = pieceSvg(gone.piece);
      ghost.classList.add('ghost-capture');
      cell.append(ghost);
      let removed = false;
      const remove = () => {
        if (removed) return;
        removed = true;
        ghost.remove();
      };
      ghost.addEventListener('animationend', remove, { once: true });
      later(remove, MOTION_MS + 200);
    }
    if (status.check) {
      const kingSq = view.pos.board.indexOf(view.pos.turn === 'w' ? 'K' : 'k');
      state.checkPulse = { square: kingSq, startedAt: performance.now() };
    }
  }
  if (state.checkPulse) applyCheckPulse(state.checkPulse);
}

// MARK: - Commands

async function undo() {
  const next = takeBack(state.game);
  if (next === state.game) return;
  state.game = next;
  state.selected = -1;
  state.promotion = null;
  state.animate = null;
  state.checkPulse = null;
  state.note = '';
  refresh();
  await save();
  draw();
}

async function resign() {
  if (!window.confirm(t('resignConfirm'))) return;
  const loser = vsComputer() ? state.game.human : view.pos.turn;
  await finish(loser === 'w' ? '0-1' : '1-0', 'resign');
  state.selected = -1;
  state.animate = null;
  state.checkPulse = null;
  await save();
  draw();
}

function askNewGame() {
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
      ...(draft.mode === 'computer'
        ? [
            h('h3', null, t('yourSide')),
            segments(
              ['w', 'b', 'random'].map((id) => ({ id, label: id === 'random' ? t('random') : sideName(id) })),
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
          ]
        : []),
    );
  };
  paint();
  openSheet({ title: t('newGame'), cancel: t('cancel'), confirm: t('start'), body, onConfirm: () => draft }).then(async (chosen) => {
    if (!chosen) return;
    state.settings = cleanSettings(chosen);
    await store.set('settings', state.settings);
    state.game = newGame(state.settings);
    state.selected = -1;
    state.promotion = null;
    state.animate = null;
    state.checkPulse = null;
    state.busy = false;
    state.note = '';
    state.flipped = false;
    refresh();
    await save();
    draw();
    window.scrollTo(0, 0);
    computerTurn();
  });
}

window.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && (state.selected >= 0 || state.promotion)) {
    state.selected = -1;
    state.promotion = null;
    draw();
  }
});

draw();
host.ready();
// The app was closed while it was the computer's turn.
computerTurn();
