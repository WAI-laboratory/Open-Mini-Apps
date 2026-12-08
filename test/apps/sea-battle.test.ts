import {
  EMPTY,
  HIT,
  HORIZONTAL,
  MISS,
  SHIP,
  SHIPS,
  SUNK,
  VERTICAL,
  allSunk,
  canPlace,
  chooseShot,
  computerFire,
  createRandom,
  emptyBoard,
  fire,
  fleetReady,
  heatMap,
  index,
  learn,
  newGame,
  newIntel,
  placeRemaining,
  placeShip,
  playerFire,
  randomFor,
  recordResult,
  removeShip,
  shipCells,
  startBattle,
} from '../../apps/sea-battle/src/battle.js';

describe('Sea Battle', () => {
  test('ship cells stay on the board', () => {
    expect(shipCells(0, 0, 3, HORIZONTAL)).toEqual([
      [0, 0],
      [0, 1],
      [0, 2],
    ]);
    expect(shipCells(7, 0, 3, VERTICAL)).toEqual([
      [7, 0],
      [8, 0],
      [9, 0],
    ]);
    expect(shipCells(8, 0, 3, VERTICAL)).toBeNull();
    expect(shipCells(0, 9, 2, HORIZONTAL)).toBeNull();
  });

  test('places, refuses overlaps and removes ships', () => {
    let board = placeShip(emptyBoard(), 'carrier', 0, 0, HORIZONTAL);
    expect(board.ships).toHaveLength(1);
    expect(board.cells.filter((c: number) => c === SHIP)).toHaveLength(5);
    expect(canPlace(board, 4, 0, 2, VERTICAL)).toBe(false);
    expect(placeShip(board, 'battleship', 0, 2, VERTICAL)).toBe(board);
    // The same ship cannot be placed twice.
    expect(placeShip(board, 'carrier', 5, 0, HORIZONTAL)).toBe(board);
    board = removeShip(board, 'carrier');
    expect(board.ships).toHaveLength(0);
    expect(board.cells.every((c: number) => c === EMPTY)).toBe(true);
  });

  test('random placement completes a legal fleet', () => {
    for (let seed = 1; seed <= 25; seed += 1) {
      const board = placeRemaining(emptyBoard(), createRandom(seed));
      expect(fleetReady(board)).toBe(true);
      const total = SHIPS.reduce((n: number, s: { length: number }) => n + s.length, 0);
      expect(board.cells.filter((c: number) => c === SHIP)).toHaveLength(total);
    }
  });

  test('random placement keeps ships already placed', () => {
    const start = placeShip(emptyBoard(), 'patrol', 9, 8, HORIZONTAL);
    const board = placeRemaining(start, createRandom(3));
    expect(board.ships.find((s: { type: string }) => s.type === 'patrol')).toMatchObject({ row: 9, col: 8 });
    expect(fleetReady(board)).toBe(true);
  });

  test('firing reports miss, hit and sunk, and refuses repeats', () => {
    let board = placeShip(emptyBoard(), 'patrol', 2, 2, HORIZONTAL);
    let shot = fire(board, 0, 0);
    expect(shot.result).toBe('miss');
    expect(shot.board.cells[index(0, 0)]).toBe(MISS);
    expect(fire(shot.board, 0, 0).result).toBeNull();
    shot = fire(shot.board, 2, 2);
    expect(shot.result).toBe('hit');
    expect(shot.board.cells[index(2, 2)]).toBe(HIT);
    shot = fire(shot.board, 2, 3);
    expect(shot.result).toBe('sunk');
    expect(shot.ship.type).toBe('patrol');
    expect(shot.board.cells[index(2, 2)]).toBe(SUNK);
    expect(allSunk(shot.board)).toBe(true);
    board = shot.board;
    expect(fire(board, 2, 3).result).toBeNull();
  });

  test('the heat map follows legal placements and favors cells next to hits', () => {
    const intel = { ...newIntel(createRandom(1)), afloat: ['patrol'] };
    const map = heatMap(intel);
    // A corner cell fits a two-cell boat 2 ways; a middle cell 4 ways.
    expect(map[index(0, 0)]).toBe(2);
    expect(map[index(5, 5)]).toBe(4);

    const hit = learn(intel, 5, 5, { result: 'hit', ship: null });
    const after = heatMap(hit);
    expect(after[index(5, 5)]).toBe(0);
    const neighbors = [after[index(4, 5)], after[index(6, 5)], after[index(5, 4)], after[index(5, 6)]];
    for (const n of neighbors) expect(n).toBeGreaterThan(1000);
    expect(after[index(0, 0)]).toBeLessThan(10);
  });

  test('a miss rules out placements through it', () => {
    const intel = learn({ ...newIntel(createRandom(1)), afloat: ['patrol'] }, 0, 1, { result: 'miss', ship: null });
    // (0,0) can now only hold the boat vertically.
    expect(heatMap(intel)[index(0, 0)]).toBe(1);
  });

  test('a sunk ship leaves the list of ships afloat', () => {
    const ship = { type: 'destroyer', row: 0, col: 0, direction: HORIZONTAL, length: 3, hits: 3 };
    const intel = learn(newIntel(createRandom(1)), 0, 2, { result: 'sunk', ship });
    expect(intel.afloat).not.toContain('destroyer');
    expect(intel.cells[index(0, 0)]).toBe(SUNK);
  });

  test('the hard computer finishes a ship it has hit', () => {
    let intel = newIntel(createRandom(2));
    intel = learn(intel, 4, 4, { result: 'hit', ship: null });
    for (let i = 0; i < 5; i += 1) {
      const [r, c] = chooseShot(intel, createRandom(i), 'hard');
      expect(Math.abs(r - 4) + Math.abs(c - 4)).toBe(1);
    }
  });

  test('both levels only fire at unknown cells', () => {
    for (const level of ['easy', 'hard']) {
      let intel = newIntel(createRandom(5));
      const random = createRandom(9);
      const seen = new Set();
      for (let i = 0; i < 100; i += 1) {
        const shot = chooseShot(intel, random, level);
        expect(shot).not.toBeNull();
        const key = index(shot[0], shot[1]);
        expect(seen.has(key)).toBe(false);
        seen.add(key);
        intel = learn(intel, shot[0], shot[1], { result: 'miss', ship: null });
      }
      expect(chooseShot(intel, random, level)).toBeNull();
    }
  });

  test('the hard computer beats random shooting on average', () => {
    function shotsToWin(seed: number, level: string) {
      const random = createRandom(seed);
      const board = placeRemaining(emptyBoard(), random);
      let target = board;
      let intel = newIntel(random);
      let shots = 0;
      while (!allSunk(target)) {
        const [r, c] = chooseShot(intel, random, level);
        const outcome = fire(target, r, c);
        target = outcome.board;
        intel = learn(intel, r, c, outcome);
        shots += 1;
      }
      return shots;
    }
    let hard = 0;
    let easy = 0;
    for (let seed = 1; seed <= 30; seed += 1) {
      hard += shotsToWin(seed, 'hard');
      easy += shotsToWin(seed, 'easy');
    }
    expect(hard / 30).toBeLessThan(65);
    expect(hard).toBeLessThan(easy);
  });

  test('a game runs from placement to a winner and replays after a reload', () => {
    let game = newGame(42, 'hard');
    expect(startBattle(game)).toBe(game);
    game = { ...game, player: placeRemaining(game.player, createRandom(7)) };
    game = startBattle(game);
    expect(game.phase).toBe('playing');

    // Fire row by row; the computer answers each shot.
    outer: for (let r = 0; r < 10; r += 1) {
      for (let c = 0; c < 10; c += 1) {
        const before = game;
        game = playerFire(game, r, c);
        expect(game).not.toBe(before);
        if (game.phase === 'over') break outer;
        // A reload in the middle replays the same computer shot.
        const saved = JSON.parse(JSON.stringify(game));
        const a = computerFire(game);
        const b = computerFire(saved);
        expect(b.last).toEqual(a.last);
        game = a;
        if (game.phase === 'over') break outer;
      }
    }
    expect(game.phase).toBe('over');
    expect(['player', 'computer']).toContain(game.winner);
    expect(playerFire(game, 0, 0)).toBe(game);
    expect(computerFire(game)).toBe(game);
    expect(randomFor(game).count()).toBe(game.draws);
  });

  test('records results', () => {
    const won = { phase: 'over', winner: 'player', shots: 50, hits: 17 };
    const lost = { phase: 'over', winner: 'computer', shots: 70, hits: 12 };
    let stats = recordResult(null, won);
    expect(stats).toEqual({ played: 1, won: 1, shots: 50, hits: 17, best: 50 });
    stats = recordResult(stats, lost);
    expect(stats).toEqual({ played: 2, won: 1, shots: 120, hits: 29, best: 50 });
    stats = recordResult(stats, { ...won, shots: 40 });
    expect(stats.best).toBe(40);
    expect(recordResult(stats, { phase: 'playing' })).toEqual(stats);
  });
});
