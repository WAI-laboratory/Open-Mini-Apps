/**
 * Sea Battle rules and computer opponent. No DOM: everything here is pure and
 * testable, and every state is plain data that can be saved as is.
 *
 * The computer's targeting is adapted from Battleboat by Bill Mei
 * (https://github.com/billmei/battleboat, MIT License, Copyright (c) 2014 Bill Mei).
 * It counts, for every unknown cell, how many legal placements of the ships still
 * afloat pass through it, weights placements through known hits heavily so that a
 * hit ship gets finished, and adds a small opening book.
 */

export const SIZE = 10;

export const EMPTY = 0;
export const SHIP = 1;
export const MISS = 2;
export const HIT = 3;
export const SUNK = 4;

export const SHIPS = Object.freeze([
  Object.freeze({ type: 'carrier', length: 5 }),
  Object.freeze({ type: 'battleship', length: 4 }),
  Object.freeze({ type: 'destroyer', length: 3 }),
  Object.freeze({ type: 'submarine', length: 3 }),
  Object.freeze({ type: 'patrol', length: 2 }),
]);

export const HORIZONTAL = 'h';
export const VERTICAL = 'v';

const PROB_WEIGHT = 5000;
const RANDOMNESS = 0.1;
/** Battleboat's opening book: cells worth trying early, as [row, col, low weight, high weight]. */
const OPENINGS = [
  [7, 3, 10, 20], [6, 2, 10, 20], [3, 7, 10, 20], [2, 6, 10, 20],
  [6, 6, 10, 20], [3, 3, 10, 20], [5, 5, 10, 20], [4, 4, 10, 20],
  [0, 8, 15, 25], [1, 9, 20, 30], [8, 0, 15, 25], [9, 1, 20, 30],
  [9, 9, 20, 30], [0, 0, 20, 30],
];

/** A small seeded random generator (mulberry32), so games and tests can be replayed. */
export function createRandom(seed = Date.now()) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const index = (row, col, size = SIZE) => row * size + col;

export function lengthOf(type) {
  const ship = SHIPS.find((s) => s.type === type);
  return ship ? ship.length : 0;
}

/** The cells a ship would cover, or null if any is off the board. */
export function shipCells(row, col, length, direction, size = SIZE) {
  const cells = [];
  for (let i = 0; i < length; i += 1) {
    const r = direction === VERTICAL ? row + i : row;
    const c = direction === VERTICAL ? col : col + i;
    if (r < 0 || c < 0 || r >= size || c >= size) return null;
    cells.push([r, c]);
  }
  return cells;
}

export function emptyBoard(size = SIZE) {
  return { size, cells: new Array(size * size).fill(EMPTY), ships: [] };
}

/** True when a ship of `length` fits at (row, col) without leaving the board or overlapping a ship. */
export function canPlace(board, length, row, col, direction) {
  const cells = shipCells(row, col, length, direction, board.size);
  if (!cells) return false;
  return cells.every(([r, c]) => board.cells[index(r, c, board.size)] === EMPTY);
}

/** Places a ship and returns the new board, or the same board when the placement is illegal. */
export function placeShip(board, type, row, col, direction) {
  const length = lengthOf(type);
  if (!length || board.ships.some((s) => s.type === type) || !canPlace(board, length, row, col, direction)) return board;
  const cells = board.cells.slice();
  for (const [r, c] of shipCells(row, col, length, direction, board.size)) cells[index(r, c, board.size)] = SHIP;
  return { ...board, cells, ships: [...board.ships, { type, row, col, direction, length, hits: 0 }] };
}

/** Removes a ship the player placed, to move it again. */
export function removeShip(board, type) {
  const ship = board.ships.find((s) => s.type === type);
  if (!ship) return board;
  const cells = board.cells.slice();
  for (const [r, c] of shipCells(ship.row, ship.col, ship.length, ship.direction, board.size)) cells[index(r, c, board.size)] = EMPTY;
  return { ...board, cells, ships: board.ships.filter((s) => s.type !== type) };
}

/** Places every ship not yet on the board at random legal spots. */
export function placeRemaining(board, random = Math.random) {
  let next = board;
  for (const { type, length } of SHIPS) {
    if (next.ships.some((s) => s.type === type)) continue;
    for (let tries = 0; tries < 10000; tries += 1) {
      const direction = random() < 0.5 ? HORIZONTAL : VERTICAL;
      const row = Math.floor(random() * next.size);
      const col = Math.floor(random() * next.size);
      if (canPlace(next, length, row, col, direction)) {
        next = placeShip(next, type, row, col, direction);
        break;
      }
    }
  }
  return next;
}

export const fleetReady = (board) => SHIPS.every(({ type }) => board.ships.some((s) => s.type === type));

/** The ship covering (row, col), if any. */
export function shipAt(board, row, col) {
  return (
    board.ships.find((ship) =>
      shipCells(ship.row, ship.col, ship.length, ship.direction, board.size).some(([r, c]) => r === row && c === col),
    ) || null
  );
}

/**
 * Fires at (row, col). Returns { board, result, ship } where result is
 * 'miss', 'hit', 'sunk' or null when the cell was already fired at.
 */
export function fire(board, row, col) {
  const at = index(row, col, board.size);
  const cell = board.cells[at];
  if (cell === MISS || cell === HIT || cell === SUNK) return { board, result: null, ship: null };
  const cells = board.cells.slice();
  if (cell === EMPTY) {
    cells[at] = MISS;
    return { board: { ...board, cells }, result: 'miss', ship: null };
  }
  cells[at] = HIT;
  const target = shipAt(board, row, col);
  const ship = { ...target, hits: target.hits + 1 };
  const ships = board.ships.map((s) => (s.type === ship.type ? ship : s));
  if (ship.hits >= ship.length) {
    for (const [r, c] of shipCells(ship.row, ship.col, ship.length, ship.direction, board.size)) cells[index(r, c, board.size)] = SUNK;
    return { board: { ...board, cells, ships }, result: 'sunk', ship };
  }
  return { board: { ...board, cells, ships }, result: 'hit', ship };
}

export const allSunk = (board) => board.ships.length > 0 && board.ships.every((s) => s.hits >= s.length);
export const shipsLeft = (board) => board.ships.filter((s) => s.hits < s.length).length;

// MARK: - Computer opponent

/**
 * What the computer knows about the player's board: EMPTY for unknown, MISS,
 * HIT (a hit on a ship not yet sunk) or SUNK, plus the ships still afloat.
 */
export function newIntel(random = Math.random, size = SIZE) {
  return {
    size,
    cells: new Array(size * size).fill(EMPTY),
    afloat: SHIPS.map((s) => s.type),
    openings: OPENINGS.filter(([r, c]) => r < size && c < size).map(([r, c, low, high]) => [
      r,
      c,
      Math.round(low + random() * (high - low)),
    ]),
  };
}

/** Records the outcome of a shot at (row, col) so the next estimate uses it. */
export function learn(intel, row, col, outcome) {
  const cells = intel.cells.slice();
  let afloat = intel.afloat;
  if (outcome.result === 'miss') cells[index(row, col, intel.size)] = MISS;
  else if (outcome.result === 'hit') cells[index(row, col, intel.size)] = HIT;
  else if (outcome.result === 'sunk') {
    const s = outcome.ship;
    for (const [r, c] of shipCells(s.row, s.col, s.length, s.direction, intel.size)) cells[index(r, c, intel.size)] = SUNK;
    afloat = afloat.filter((type) => type !== s.type);
  }
  return { ...intel, cells, afloat };
}

/**
 * Battleboat's heat map. A placement is legal when it covers no MISS or SUNK
 * cell. Each legal placement adds 1 to its cells, or PROB_WEIGHT × (hits it
 * covers) when it passes through a known hit. Cells already fired at score 0.
 */
export function heatMap(intel) {
  const { size, cells } = intel;
  const map = new Array(size * size).fill(0);
  for (const type of intel.afloat) {
    const length = lengthOf(type);
    for (let row = 0; row < size; row += 1) {
      for (let col = 0; col < size; col += 1) {
        for (const direction of [VERTICAL, HORIZONTAL]) {
          const covered = shipCells(row, col, length, direction, size);
          if (!covered) continue;
          let hits = 0;
          let legal = true;
          for (const [r, c] of covered) {
            const value = cells[index(r, c, size)];
            if (value === MISS || value === SUNK) {
              legal = false;
              break;
            }
            if (value === HIT) hits += 1;
          }
          if (!legal) continue;
          const weight = hits > 0 ? PROB_WEIGHT * hits : 1;
          for (const [r, c] of covered) map[index(r, c, size)] += weight;
        }
      }
    }
  }
  for (let i = 0; i < map.length; i += 1) if (cells[i] !== EMPTY) map[i] = 0;
  return map;
}

/**
 * The computer's next shot as [row, col].
 * `level` 'hard' is Battleboat's targeting; 'easy' fires at random until it
 * hits, then tries the neighbors of its hits.
 */
export function chooseShot(intel, random = Math.random, level = 'hard') {
  const { size, cells } = intel;
  const unknown = [];
  for (let i = 0; i < cells.length; i += 1) if (cells[i] === EMPTY) unknown.push(i);
  if (unknown.length === 0) return null;
  const pick = (list) => list[Math.floor(random() * list.length)];
  const toCell = (i) => [Math.floor(i / size), i % size];

  if (level === 'easy') {
    const near = [];
    for (let i = 0; i < cells.length; i += 1) {
      if (cells[i] !== HIT) continue;
      const [r, c] = toCell(i);
      for (const [dr, dc] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nr = r + dr;
        const nc = c + dc;
        if (nr >= 0 && nc >= 0 && nr < size && nc < size && cells[index(nr, nc, size)] === EMPTY) near.push(index(nr, nc, size));
      }
    }
    return toCell(pick(near.length ? near : unknown));
  }

  const map = heatMap(intel);
  for (const [r, c, weight] of intel.openings) {
    const i = index(r, c, size);
    if (map[i] !== 0) map[i] += weight;
  }
  let best = 0;
  let ties = [];
  for (let i = 0; i < map.length; i += 1) {
    if (map[i] > best) {
      best = map[i];
      ties = [i];
    } else if (map[i] === best && best > 0) ties.push(i);
  }
  if (ties.length === 0) return toCell(pick(unknown));
  return toCell(random() < RANDOMNESS ? pick(ties) : ties[0]);
}

// MARK: - A whole game

/** A new game: the player places ships; the computer's fleet is placed at random. */
export function newGame(seed = Date.now(), level = 'hard') {
  const random = createRandom(seed);
  return {
    seed,
    draws: 0,
    level,
    phase: 'placing',
    player: emptyBoard(),
    enemy: placeRemaining(emptyBoard(), random),
    intel: newIntel(random),
    shots: 0,
    hits: 0,
    winner: null,
    last: null,
  };
}

/**
 * A replayable random source for a saved game: it skips the numbers already
 * drawn, so the computer behaves the same after the app is reopened.
 */
export function randomFor(game) {
  const random = createRandom(game.seed + 1);
  for (let i = 0; i < game.draws; i += 1) random();
  let draws = game.draws;
  const next = () => {
    draws += 1;
    return random();
  };
  next.count = () => draws;
  return next;
}

export function startBattle(game) {
  if (game.phase !== 'placing' || !fleetReady(game.player)) return game;
  return { ...game, phase: 'playing' };
}

/** The player fires at the enemy. Returns the same game if the shot is not allowed. */
export function playerFire(game, row, col) {
  if (game.phase !== 'playing') return game;
  const outcome = fire(game.enemy, row, col);
  if (!outcome.result) return game;
  const won = allSunk(outcome.board);
  return {
    ...game,
    enemy: outcome.board,
    shots: game.shots + 1,
    hits: game.hits + (outcome.result === 'miss' ? 0 : 1),
    phase: won ? 'over' : 'playing',
    winner: won ? 'player' : null,
    last: { by: 'player', row, col, result: outcome.result, ship: outcome.ship && outcome.ship.type },
    lastPlayer: { row, col },
  };
}

/** The computer fires once at the player. */
export function computerFire(game) {
  if (game.phase !== 'playing') return game;
  const random = randomFor(game);
  const shot = chooseShot(game.intel, random, game.level);
  if (!shot) return game;
  const [row, col] = shot;
  const outcome = fire(game.player, row, col);
  const lost = allSunk(outcome.board);
  return {
    ...game,
    draws: random.count(),
    player: outcome.board,
    intel: learn(game.intel, row, col, outcome),
    phase: lost ? 'over' : 'playing',
    winner: lost ? 'computer' : null,
    last: { by: 'computer', row, col, result: outcome.result, ship: outcome.ship && outcome.ship.type },
  };
}

export const accuracy = (shots, hits) => (shots > 0 ? Math.round((hits / shots) * 100) : 0);

export function recordResult(stats, game) {
  const base = { played: 0, won: 0, shots: 0, hits: 0, best: 0, ...(stats || {}) };
  if (game.phase !== 'over') return base;
  const won = game.winner === 'player';
  return {
    played: base.played + 1,
    won: base.won + (won ? 1 : 0),
    shots: base.shots + game.shots,
    hits: base.hits + game.hits,
    best: won && (base.best === 0 || game.shots < base.best) ? game.shots : base.best,
  };
}
