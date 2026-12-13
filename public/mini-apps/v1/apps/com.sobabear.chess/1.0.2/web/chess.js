/**
 * Chess rules and a small computer opponent. No DOM.
 *
 * Squares are 0–63: 0 is a8 (top left from White's side), 7 is h8, 56 is a1, 63 is h1.
 * Pieces are FEN letters: uppercase White, lowercase Black, '' for empty.
 *
 * A game is stored as its starting FEN plus moves in UCI ("e2e4", "e7e8q"), so it can be
 * replayed, taken back and checked for repetition.
 */

export const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

const FILES = 'abcdefgh';
export const fileOf = (sq) => sq & 7;
export const rowOf = (sq) => sq >> 3;
export const squareName = (sq) => `${FILES[sq & 7]}${8 - (sq >> 3)}`;
export function squareIndex(name) {
  const file = FILES.indexOf(name[0]);
  const rank = Number(name[1]);
  if (file < 0 || !(rank >= 1 && rank <= 8)) return -1;
  return (8 - rank) * 8 + file;
}

export const colorOf = (piece) => (piece ? (piece === piece.toUpperCase() ? 'w' : 'b') : null);
export const typeOf = (piece) => piece.toLowerCase();
const other = (color) => (color === 'w' ? 'b' : 'w');

// MARK: - Positions

/** @returns {{board: string[], turn: 'w'|'b', castling: string, ep: number, half: number, full: number}} */
export function parseFen(fen) {
  const [placement, turn = 'w', castling = '-', ep = '-', half = '0', full = '1'] = fen.trim().split(/\s+/);
  const rows = placement.split('/');
  if (rows.length !== 8) throw new Error('Bad FEN');
  const board = [];
  for (const row of rows) {
    for (const ch of row) {
      if (/[1-8]/.test(ch)) for (let i = 0; i < Number(ch); i += 1) board.push('');
      else if (/[pnbrqkPNBRQK]/.test(ch)) board.push(ch);
      else throw new Error('Bad FEN');
    }
  }
  if (board.length !== 64) throw new Error('Bad FEN');
  return {
    board,
    turn: turn === 'b' ? 'b' : 'w',
    castling: castling === '-' ? '' : castling,
    ep: ep === '-' ? -1 : squareIndex(ep),
    half: Number(half) || 0,
    full: Number(full) || 1,
  };
}

export function toFen(pos) {
  const rows = [];
  for (let r = 0; r < 8; r += 1) {
    let row = '';
    let empty = 0;
    for (let c = 0; c < 8; c += 1) {
      const p = pos.board[r * 8 + c];
      if (!p) empty += 1;
      else {
        if (empty) row += empty;
        empty = 0;
        row += p;
      }
    }
    if (empty) row += empty;
    rows.push(row);
  }
  return [rows.join('/'), pos.turn, pos.castling || '-', pos.ep >= 0 ? squareName(pos.ep) : '-', pos.half, pos.full].join(' ');
}

/** The part of the position that counts for repetition. */
export function positionKey(pos) {
  const fen = toFen(pos).split(' ');
  // En passant only matters when a capture is actually possible.
  const ep = pos.ep >= 0 && legalMoves(pos).some((m) => m.flag === 'ep') ? fen[3] : '-';
  return `${fen[0]} ${fen[1]} ${fen[2]} ${ep}`;
}

function clonePos(pos) {
  return { board: pos.board.slice(), turn: pos.turn, castling: pos.castling, ep: pos.ep, half: pos.half, full: pos.full };
}

// MARK: - Attacks

const KNIGHT = [[-2, -1], [-2, 1], [-1, -2], [-1, 2], [1, -2], [1, 2], [2, -1], [2, 1]];
const KING = [[-1, -1], [-1, 0], [-1, 1], [0, -1], [0, 1], [1, -1], [1, 0], [1, 1]];
const ROOK_DIRS = [[-1, 0], [1, 0], [0, -1], [0, 1]];
const BISHOP_DIRS = [[-1, -1], [-1, 1], [1, -1], [1, 1]];

function inside(r, c) {
  return r >= 0 && r < 8 && c >= 0 && c < 8;
}

/** Is `sq` attacked by any piece of `by`? */
export function attacked(board, sq, by) {
  const r = sq >> 3;
  const c = sq & 7;
  const white = by === 'w';
  // Pawns attack diagonally forward: White pawns sit one row below (r + 1).
  const pr = white ? r + 1 : r - 1;
  const pawn = white ? 'P' : 'p';
  for (const dc of [-1, 1]) if (inside(pr, c + dc) && board[pr * 8 + c + dc] === pawn) return true;
  const knight = white ? 'N' : 'n';
  for (const [dr, dc] of KNIGHT) if (inside(r + dr, c + dc) && board[(r + dr) * 8 + c + dc] === knight) return true;
  const king = white ? 'K' : 'k';
  for (const [dr, dc] of KING) if (inside(r + dr, c + dc) && board[(r + dr) * 8 + c + dc] === king) return true;
  const rook = white ? 'R' : 'r';
  const bishop = white ? 'B' : 'b';
  const queen = white ? 'Q' : 'q';
  for (const [dr, dc] of ROOK_DIRS) {
    for (let rr = r + dr, cc = c + dc; inside(rr, cc); rr += dr, cc += dc) {
      const p = board[rr * 8 + cc];
      if (!p) continue;
      if (p === rook || p === queen) return true;
      break;
    }
  }
  for (const [dr, dc] of BISHOP_DIRS) {
    for (let rr = r + dr, cc = c + dc; inside(rr, cc); rr += dr, cc += dc) {
      const p = board[rr * 8 + cc];
      if (!p) continue;
      if (p === bishop || p === queen) return true;
      break;
    }
  }
  return false;
}

export function kingSquare(board, color) {
  return board.indexOf(color === 'w' ? 'K' : 'k');
}

export function inCheck(pos, color = pos.turn) {
  const k = kingSquare(pos.board, color);
  return k >= 0 && attacked(pos.board, k, other(color));
}

// MARK: - Moves

/**
 * @typedef {{from: number, to: number, piece: string, captured: string, promo: string, flag: ''|'ep'|'castle'|'double'}} Move
 */

function pseudoMoves(pos) {
  const { board, turn } = pos;
  const moves = [];
  const white = turn === 'w';
  const add = (from, to, flag = '', captured = board[to]) => {
    const piece = board[from];
    if ((piece === 'P' && to < 8) || (piece === 'p' && to >= 56)) {
      for (const promo of 'qrbn') moves.push({ from, to, piece, captured, promo, flag });
    } else moves.push({ from, to, piece, captured, promo: '', flag });
  };
  for (let sq = 0; sq < 64; sq += 1) {
    const p = board[sq];
    if (!p || colorOf(p) !== turn) continue;
    const r = sq >> 3;
    const c = sq & 7;
    const type = typeOf(p);
    if (type === 'p') {
      const dir = white ? -1 : 1;
      const start = white ? 6 : 1;
      const one = sq + dir * 8;
      if (inside(r + dir, c) && !board[one]) {
        add(sq, one);
        const two = sq + dir * 16;
        if (r === start && !board[two]) add(sq, two, 'double');
      }
      for (const dc of [-1, 1]) {
        if (!inside(r + dir, c + dc)) continue;
        const to = (r + dir) * 8 + c + dc;
        if (board[to] && colorOf(board[to]) !== turn) add(sq, to);
        else if (to === pos.ep) add(sq, to, 'ep', white ? 'p' : 'P');
      }
    } else if (type === 'n' || type === 'k') {
      for (const [dr, dc] of type === 'n' ? KNIGHT : KING) {
        if (!inside(r + dr, c + dc)) continue;
        const to = (r + dr) * 8 + c + dc;
        if (!board[to] || colorOf(board[to]) !== turn) add(sq, to);
      }
    } else {
      const dirs = type === 'r' ? ROOK_DIRS : type === 'b' ? BISHOP_DIRS : [...ROOK_DIRS, ...BISHOP_DIRS];
      for (const [dr, dc] of dirs) {
        for (let rr = r + dr, cc = c + dc; inside(rr, cc); rr += dr, cc += dc) {
          const to = rr * 8 + cc;
          if (!board[to]) add(sq, to);
          else {
            if (colorOf(board[to]) !== turn) add(sq, to);
            break;
          }
        }
      }
    }
  }
  // Castling: the king and rook are home, the squares between are empty, and the king
  // does not start in, pass through or land on an attacked square.
  const enemy = other(turn);
  const home = white ? 60 : 4;
  if (board[home] === (white ? 'K' : 'k') && !attacked(board, home, enemy)) {
    const rook = white ? 'R' : 'r';
    const kingSide = white ? 'K' : 'k';
    const queenSide = white ? 'Q' : 'q';
    if (pos.castling.includes(kingSide) && board[home + 3] === rook && !board[home + 1] && !board[home + 2]
      && !attacked(board, home + 1, enemy) && !attacked(board, home + 2, enemy)) {
      moves.push({ from: home, to: home + 2, piece: board[home], captured: '', promo: '', flag: 'castle' });
    }
    if (pos.castling.includes(queenSide) && board[home - 4] === rook && !board[home - 1] && !board[home - 2] && !board[home - 3]
      && !attacked(board, home - 1, enemy) && !attacked(board, home - 2, enemy)) {
      moves.push({ from: home, to: home - 2, piece: board[home], captured: '', promo: '', flag: 'castle' });
    }
  }
  return moves;
}

const CASTLE_RIGHTS = { 60: 'KQ', 56: 'Q', 63: 'K', 4: 'kq', 0: 'q', 7: 'k' };

/** Plays `move` on a copy of `pos`. The move must come from `legalMoves` or `pseudoMoves`. */
export function applyMove(pos, move) {
  const next = clonePos(pos);
  const b = next.board;
  b[move.to] = move.promo ? (pos.turn === 'w' ? move.promo.toUpperCase() : move.promo) : move.piece;
  b[move.from] = '';
  if (move.flag === 'ep') b[move.to + (pos.turn === 'w' ? 8 : -8)] = '';
  if (move.flag === 'castle') {
    const kingSide = move.to > move.from;
    const rookFrom = kingSide ? move.from + 3 : move.from - 4;
    const rookTo = kingSide ? move.from + 1 : move.from - 1;
    b[rookTo] = b[rookFrom];
    b[rookFrom] = '';
  }
  let rights = next.castling;
  for (const sq of [move.from, move.to]) {
    const lost = CASTLE_RIGHTS[sq];
    if (lost) for (const ch of lost) rights = rights.replace(ch, '');
  }
  next.castling = rights;
  next.ep = move.flag === 'double' ? (move.from + move.to) / 2 : -1;
  next.half = typeOf(move.piece) === 'p' || move.captured ? 0 : pos.half + 1;
  if (pos.turn === 'b') next.full = pos.full + 1;
  next.turn = other(pos.turn);
  return next;
}

export function legalMoves(pos) {
  return pseudoMoves(pos).filter((m) => !inCheck(applyMove(pos, m), pos.turn));
}

export function legalFrom(pos, from) {
  return legalMoves(pos).filter((m) => m.from === from);
}

export const toUci = (m) => `${squareName(m.from)}${squareName(m.to)}${m.promo || ''}`;

export function fromUci(pos, uci) {
  const from = squareIndex(uci.slice(0, 2));
  const to = squareIndex(uci.slice(2, 4));
  const promo = uci[4] || '';
  return legalMoves(pos).find((m) => m.from === from && m.to === to && m.promo === promo) || null;
}

/** Standard algebraic notation, e.g. "Nf3", "exd5", "O-O", "e8=Q+". */
export function toSan(pos, move) {
  let san;
  if (move.flag === 'castle') san = move.to > move.from ? 'O-O' : 'O-O-O';
  else {
    const type = typeOf(move.piece);
    const capture = Boolean(move.captured);
    if (type === 'p') {
      san = capture ? `${FILES[fileOf(move.from)]}x${squareName(move.to)}` : squareName(move.to);
      if (move.promo) san += `=${move.promo.toUpperCase()}`;
    } else {
      const rivals = legalMoves(pos).filter((m) => m.piece === move.piece && m.to === move.to && m.from !== move.from);
      let which = '';
      if (rivals.length) {
        const sameFile = rivals.some((m) => fileOf(m.from) === fileOf(move.from));
        const sameRow = rivals.some((m) => rowOf(m.from) === rowOf(move.from));
        if (!sameFile) which = FILES[fileOf(move.from)];
        else if (!sameRow) which = String(8 - rowOf(move.from));
        else which = squareName(move.from);
      }
      san = `${type.toUpperCase()}${which}${capture ? 'x' : ''}${squareName(move.to)}`;
    }
  }
  const after = applyMove(pos, move);
  if (inCheck(after)) san += legalMoves(after).length ? '+' : '#';
  return san;
}

// MARK: - Games

/** Material that cannot deliver mate: K v K, K+minor v K, K+B v K+B with bishops on one color. */
export function insufficientMaterial(board) {
  const minors = [];
  for (let sq = 0; sq < 64; sq += 1) {
    const p = board[sq];
    if (!p || typeOf(p) === 'k') continue;
    const type = typeOf(p);
    if (type === 'p' || type === 'r' || type === 'q') return false;
    minors.push({ type, shade: (rowOf(sq) + fileOf(sq)) % 2 });
  }
  if (minors.length <= 1) return true;
  return minors.every((m) => m.type === 'b' && m.shade === minors[0].shade);
}

/**
 * Replays a game.
 * @returns {{pos, positions: object[], moves: Move[], sans: string[], keys: string[]}}
 */
export function replay(fen, ucis) {
  let pos = parseFen(fen);
  const positions = [pos];
  const moves = [];
  const sans = [];
  const keys = [positionKey(pos)];
  for (const uci of ucis) {
    const move = fromUci(pos, uci);
    if (!move) break;
    sans.push(toSan(pos, move));
    moves.push(move);
    pos = applyMove(pos, move);
    positions.push(pos);
    keys.push(positionKey(pos));
  }
  return { pos, positions, moves, sans, keys };
}

/**
 * How the game stands.
 * @returns {{over: boolean, result: '1-0'|'0-1'|'1/2-1/2'|null, reason: string, check: boolean}}
 */
export function gameStatus(pos, keys = []) {
  const check = inCheck(pos);
  const moves = legalMoves(pos);
  if (!moves.length) {
    if (check) return { over: true, result: pos.turn === 'w' ? '0-1' : '1-0', reason: 'checkmate', check };
    return { over: true, result: '1/2-1/2', reason: 'stalemate', check };
  }
  if (insufficientMaterial(pos.board)) return { over: true, result: '1/2-1/2', reason: 'material', check };
  if (pos.half >= 100) return { over: true, result: '1/2-1/2', reason: 'fifty', check };
  if (keys.length) {
    const last = keys[keys.length - 1];
    if (keys.filter((k) => k === last).length >= 3) return { over: true, result: '1/2-1/2', reason: 'repetition', check };
  }
  return { over: false, result: null, reason: '', check };
}

/** Pieces each side has lost, for the captured-pieces strip. */
export function capturedPieces(board) {
  const full = { p: 8, n: 2, b: 2, r: 2, q: 1 };
  const out = { w: [], b: [] };
  for (const color of ['w', 'b']) {
    for (const type of ['q', 'r', 'b', 'n', 'p']) {
      const letter = color === 'w' ? type.toUpperCase() : type;
      const have = board.filter((p) => p === letter).length;
      for (let i = have; i < full[type]; i += 1) out[color].push(letter);
    }
  }
  return out;
}

export function materialBalance(board) {
  let score = 0;
  for (const p of board) if (p && typeOf(p) !== 'k') score += (colorOf(p) === 'w' ? 1 : -1) * VALUE[typeOf(p)] / 100;
  return Math.round(score);
}

/** Counts leaf positions, to check move generation against known totals. */
export function perft(pos, depth) {
  if (depth === 0) return 1;
  const moves = legalMoves(pos);
  if (depth === 1) return moves.length;
  let n = 0;
  for (const m of moves) n += perft(applyMove(pos, m), depth - 1);
  return n;
}

// MARK: - Computer opponent

const VALUE = { p: 100, n: 320, b: 330, r: 500, q: 900, k: 0 };

// Square bonuses from White's side, a8 first. Black reads them mirrored.
const PST = {
  p: [
    0, 0, 0, 0, 0, 0, 0, 0,
    50, 50, 50, 50, 50, 50, 50, 50,
    10, 10, 20, 30, 30, 20, 10, 10,
    5, 5, 10, 25, 25, 10, 5, 5,
    0, 0, 0, 20, 20, 0, 0, 0,
    5, -5, -10, 0, 0, -10, -5, 5,
    5, 10, 10, -20, -20, 10, 10, 5,
    0, 0, 0, 0, 0, 0, 0, 0,
  ],
  n: [
    -50, -40, -30, -30, -30, -30, -40, -50,
    -40, -20, 0, 0, 0, 0, -20, -40,
    -30, 0, 10, 15, 15, 10, 0, -30,
    -30, 5, 15, 20, 20, 15, 5, -30,
    -30, 0, 15, 20, 20, 15, 0, -30,
    -30, 5, 10, 15, 15, 10, 5, -30,
    -40, -20, 0, 5, 5, 0, -20, -40,
    -50, -40, -30, -30, -30, -30, -40, -50,
  ],
  b: [
    -20, -10, -10, -10, -10, -10, -10, -20,
    -10, 0, 0, 0, 0, 0, 0, -10,
    -10, 0, 5, 10, 10, 5, 0, -10,
    -10, 5, 5, 10, 10, 5, 5, -10,
    -10, 0, 10, 10, 10, 10, 0, -10,
    -10, 10, 10, 10, 10, 10, 10, -10,
    -10, 5, 0, 0, 0, 0, 5, -10,
    -20, -10, -10, -10, -10, -10, -10, -20,
  ],
  r: [
    0, 0, 0, 0, 0, 0, 0, 0,
    5, 10, 10, 10, 10, 10, 10, 5,
    -5, 0, 0, 0, 0, 0, 0, -5,
    -5, 0, 0, 0, 0, 0, 0, -5,
    -5, 0, 0, 0, 0, 0, 0, -5,
    -5, 0, 0, 0, 0, 0, 0, -5,
    -5, 0, 0, 0, 0, 0, 0, -5,
    0, 0, 0, 5, 5, 0, 0, 0,
  ],
  q: [
    -20, -10, -10, -5, -5, -10, -10, -20,
    -10, 0, 0, 0, 0, 0, 0, -10,
    -10, 0, 5, 5, 5, 5, 0, -10,
    -5, 0, 5, 5, 5, 5, 0, -5,
    0, 0, 5, 5, 5, 5, 0, -5,
    -10, 5, 5, 5, 5, 5, 0, -10,
    -10, 0, 5, 0, 0, 0, 0, -10,
    -20, -10, -10, -5, -5, -10, -10, -20,
  ],
  k: [
    -30, -40, -40, -50, -50, -40, -40, -30,
    -30, -40, -40, -50, -50, -40, -40, -30,
    -30, -40, -40, -50, -50, -40, -40, -30,
    -30, -40, -40, -50, -50, -40, -40, -30,
    -20, -30, -30, -40, -40, -30, -30, -20,
    -10, -20, -20, -20, -20, -20, -20, -10,
    20, 20, 0, 0, 0, 0, 20, 20,
    20, 30, 10, 0, 0, 10, 30, 20,
  ],
  kEnd: [
    -50, -40, -30, -20, -20, -30, -40, -50,
    -30, -20, -10, 0, 0, -10, -20, -30,
    -30, -10, 20, 30, 30, 20, -10, -30,
    -30, -10, 30, 40, 40, 30, -10, -30,
    -30, -10, 30, 40, 40, 30, -10, -30,
    -30, -10, 20, 30, 30, 20, -10, -30,
    -30, -30, 0, 0, 0, 0, -30, -30,
    -50, -30, -30, -30, -30, -30, -30, -50,
  ],
};

/** Score in centipawns from the side to move's point of view. */
export function evaluate(pos) {
  const b = pos.board;
  let heavy = 0;
  for (const p of b) if (p && 'qrbnQRBN'.includes(p)) heavy += VALUE[typeOf(p)];
  const endgame = heavy <= 2600;
  let score = 0;
  for (let sq = 0; sq < 64; sq += 1) {
    const p = b[sq];
    if (!p) continue;
    const type = typeOf(p);
    const white = p === p.toUpperCase();
    const idx = white ? sq : (7 - (sq >> 3)) * 8 + (sq & 7);
    const table = type === 'k' && endgame ? PST.kEnd : PST[type];
    const v = VALUE[type] + table[idx];
    score += white ? v : -v;
  }
  return pos.turn === 'w' ? score : -score;
}

const MATE = 100000;
const quickKey = (p) => `${p.board.join(',')}${p.turn}${p.castling}`;

function ordered(moves, best) {
  const key = (m) => {
    if (best && m.from === best.from && m.to === best.to && m.promo === best.promo) return -1e6;
    let s = 0;
    if (m.captured) s -= 10 * VALUE[typeOf(m.captured)] - VALUE[typeOf(m.piece)];
    if (m.promo) s -= VALUE[m.promo];
    return s;
  };
  return moves.map((m) => [key(m), m]).sort((a, b) => a[0] - b[0]).map((x) => x[1]);
}

/**
 * Picks a move with iterative-deepening alpha-beta search.
 * @param {object} pos
 * @param {{depth?: number, timeMs?: number, random?: () => number, noise?: number, history?: object[], now?: () => number}} options
 *   `noise` adds up to that many centipawns of randomness at the root, so easy levels vary.
 *   `history` holds the game's earlier positions, so the search can see repetitions.
 * @returns {{move: Move|null, score: number, depth: number, nodes: number}}
 */
export function chooseMove(pos, { depth = 3, timeMs = 1500, random = Math.random, noise = 0, history = [], now = () => Date.now() } = {}) {
  const rootMoves = legalMoves(pos);
  if (!rootMoves.length) return { move: null, score: 0, depth: 0, nodes: 0 };
  const deadline = now() + timeMs;
  let nodes = 0;
  let stopped = false;
  // The first iteration always finishes, so there is always a searched move.
  let iteration = 1;
  const seen = new Set(history.map(quickKey));

  function quiesce(p, alpha, beta, ply) {
    nodes += 1;
    const stand = evaluate(p);
    if (stand >= beta) return beta;
    if (stand > alpha) alpha = stand;
    if (ply > 6) return alpha;
    const captures = ordered(pseudoMoves(p).filter((m) => m.captured || m.promo === 'q'));
    for (const m of captures) {
      const next = applyMove(p, m);
      if (inCheck(next, p.turn)) continue;
      const score = -quiesce(next, -beta, -alpha, ply + 1);
      if (score >= beta) return beta;
      if (score > alpha) alpha = score;
    }
    return alpha;
  }

  function search(p, d, alpha, beta, ply) {
    if (iteration > 1 && (nodes & 1023) === 0 && now() > deadline) stopped = true;
    if (stopped) return 0;
    if (ply > 0 && (p.half >= 100 || insufficientMaterial(p.board))) return 0;
    if (d <= 0) return quiesce(p, alpha, beta, 0);
    nodes += 1;
    let legal = 0;
    const check = inCheck(p);
    for (const m of ordered(pseudoMoves(p))) {
      const next = applyMove(p, m);
      if (inCheck(next, p.turn)) continue;
      legal += 1;
      // A position already seen in this game counts as a draw, so the computer avoids
      // repeating when it is ahead and steers into it when it is behind.
      let score;
      if (m.captured || typeOf(m.piece) === 'p' || !seen.has(quickKey(next))) {
        score = -search(next, d - 1 + (check && ply < 6 ? 1 : 0), -beta, -alpha, ply + 1);
      } else score = 0;
      if (stopped) return 0;
      if (score >= beta) return beta;
      if (score > alpha) alpha = score;
    }
    if (!legal) return check ? -MATE + ply : 0;
    return alpha;
  }

  let best = null;
  let bestScore = 0;
  let reached = 0;
  for (let d = 1; d <= depth; d += 1) {
    iteration = d;
    let alpha = -Infinity;
    let iterBest = null;
    const scored = [];
    for (const m of ordered(rootMoves, best)) {
      const next = applyMove(pos, m);
      let score = seen.has(quickKey(next)) && !m.captured && typeOf(m.piece) !== 'p' ? 0 : -search(next, d - 1, -Infinity, noise ? Infinity : -alpha, 1);
      if (stopped) break;
      score += noise ? random() * noise : 0;
      scored.push([score, m]);
      if (score > alpha) {
        alpha = score;
        iterBest = m;
      }
    }
    if (stopped && d > 1) break;
    if (iterBest) {
      best = iterBest;
      bestScore = alpha;
      reached = d;
    }
    if (stopped || Math.abs(bestScore) > MATE - 100 || now() > deadline) break;
  }
  return { move: best || rootMoves[0], score: Math.round(bestScore), depth: reached, nodes };
}

export const LEVELS = {
  easy: { depth: 1, timeMs: 300, noise: 180 },
  medium: { depth: 2, timeMs: 700, noise: 30 },
  hard: { depth: 4, timeMs: 1500, noise: 0 },
};
