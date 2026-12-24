import {
  LEVELS,
  START_FEN,
  applyMove,
  capturedPieces,
  chooseMove,
  fromUci,
  gameStatus,
  insufficientMaterial,
  legalMoves,
  materialBalance,
  parseFen,
  perft,
  positionKey,
  replay,
  squareIndex,
  squareName,
  toFen,
  toSan,
  toUci,
} from '../../apps/chess/src/chess.js';
import {
  canTakeBack,
  cleanGame,
  cleanSettings,
  cleanStats,
  movePairs,
  newGame,
  outcomeFor,
  recordGame,
  takeBack,
  toPgn,
} from '../../apps/chess/src/game.js';
import { movePlan } from '../../apps/chess/src/motion.js';

const sanList = (fen: string, moves: string[]) => replay(fen, moves).sans;
const play = (fen: string, ucis: string[]) => replay(fen, ucis).pos;

describe('Chess rules', () => {
  test('square names', () => {
    expect(squareName(0)).toBe('a8');
    expect(squareName(63)).toBe('h1');
    expect(squareIndex('e4')).toBe(36);
    expect(squareIndex('z9')).toBe(-1);
  });

  test('FEN round trip', () => {
    for (const fen of [START_FEN, 'r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1', '8/8/8/8/8/8/8/K6k b - - 12 40']) {
      expect(toFen(parseFen(fen))).toBe(fen);
    }
    expect(() => parseFen('8/8/8 w - - 0 1')).toThrow();
  });

  // Known move-generation totals (perft) for standard test positions.
  test.each([
    ['start', START_FEN, 3, 8902],
    ['kiwipete', 'r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1', 2, 2039],
    ['endgame', '8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1', 4, 43238],
    ['promotions', 'r3k2r/Pppp1ppp/1b3nbN/nP6/BBP1P3/q4N2/Pp1P2PP/R2Q1RK1 w kq - 0 1', 3, 9467],
    ['castling and checks', 'rnbq1k1r/pp1Pbppp/2p5/8/2B5/8/PPP1NnPP/RNBQK2R w KQ - 1 8', 3, 62379],
  ])('perft %s', (_name, fen, depth, nodes) => {
    expect(perft(parseFen(fen), depth)).toBe(nodes);
  });

  test('algebraic notation, castling and checks', () => {
    expect(sanList(START_FEN, ['e2e4', 'e7e5', 'g1f3', 'b8c6', 'f1b5', 'a7a6', 'b5c6', 'd7c6', 'e1g1'])).toEqual([
      'e4', 'e5', 'Nf3', 'Nc6', 'Bb5', 'a6', 'Bxc6', 'dxc6', 'O-O',
    ]);
    // Two knights can reach d2: the file tells them apart.
    const pos = parseFen('4k3/8/8/8/8/8/8/1N2KN2 w - - 0 1');
    const move = legalMoves(pos).find((m) => toUci(m) === 'b1d2')!;
    expect(toSan(pos, move)).toBe('Nbd2');
    // Scholar's mate ends with #.
    expect(sanList(START_FEN, ['e2e4', 'e7e5', 'd1h5', 'b8c6', 'f1c4', 'g8f6', 'h5f7']).pop()).toBe('Qxf7#');
  });

  test('castling rights are lost when the king or rook moves or the rook is taken', () => {
    let pos = parseFen('r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1');
    pos = applyMove(pos, fromUci(pos, 'h1h8')!);
    expect(pos.castling).toBe('Qq');
    pos = applyMove(pos, fromUci(pos, 'e8e7')!);
    expect(pos.castling).toBe('Q');
    // Castling through an attacked square is not allowed.
    const attacked = parseFen('4k3/8/8/8/8/8/5r2/R3K2R w KQ - 0 1');
    expect(fromUci(attacked, 'e1g1')).toBeNull();
    expect(fromUci(attacked, 'e1c1')).not.toBeNull();
  });

  test('en passant and promotion', () => {
    const pos = play(START_FEN, ['e2e4', 'a7a6', 'e4e5', 'd7d5']);
    const ep = fromUci(pos, 'e5d6')!;
    expect(ep.flag).toBe('ep');
    const after = applyMove(pos, ep);
    expect(after.board[squareIndex('d5')]).toBe('');
    expect(after.board[squareIndex('d6')]).toBe('P');
    // The chance is gone a move later.
    expect(fromUci(play(START_FEN, ['e2e4', 'a7a6', 'e4e5', 'd7d5', 'h2h3', 'h7h6']), 'e5d6')).toBeNull();

    const promo = parseFen('8/P6k/8/8/8/8/8/K7 w - - 0 1');
    expect(legalMoves(promo).filter((m) => m.from === squareIndex('a7')).map((m) => m.promo).sort()).toEqual(['b', 'n', 'q', 'r']);
    expect(applyMove(promo, fromUci(promo, 'a7a8n')!).board[0]).toBe('N');
  });

  test('checkmate, stalemate and draws', () => {
    const mate = replay(START_FEN, ['f2f3', 'e7e5', 'g2g4', 'd8h4']);
    expect(gameStatus(mate.pos, mate.keys)).toMatchObject({ over: true, result: '0-1', reason: 'checkmate' });
    expect(gameStatus(parseFen('7k/5Q2/6K1/8/8/8/8/8 b - - 0 1'))).toMatchObject({ over: true, result: '1/2-1/2', reason: 'stalemate' });
    expect(gameStatus(parseFen('8/8/4k3/8/8/2B5/8/4K3 w - - 0 1')).reason).toBe('material');
    expect(gameStatus(parseFen('8/8/4k3/8/8/2B5/8/R3K3 w - - 100 80')).reason).toBe('fifty');
    const shuffle = ['g1f3', 'g8f6', 'f3g1', 'f6g8', 'g1f3', 'g8f6', 'f3g1', 'f6g8'];
    const rep = replay(START_FEN, shuffle);
    expect(gameStatus(rep.pos, rep.keys)).toMatchObject({ over: true, reason: 'repetition' });
    expect(gameStatus(replay(START_FEN, shuffle.slice(0, 7)).pos, replay(START_FEN, shuffle.slice(0, 7)).keys).over).toBe(false);
  });

  test('insufficient material', () => {
    expect(insufficientMaterial(parseFen('8/8/4k3/8/8/8/8/4K3 w - - 0 1').board)).toBe(true);
    expect(insufficientMaterial(parseFen('8/8/4k3/8/8/8/8/4KN2 w - - 0 1').board)).toBe(true);
    // Bishops on the same color cannot mate; on opposite colors they can.
    expect(insufficientMaterial(parseFen('8/8/4kb2/8/8/8/8/2B1K3 w - - 0 1').board)).toBe(true);
    expect(insufficientMaterial(parseFen('8/8/4k1b1/8/8/8/8/2B1K3 w - - 0 1').board)).toBe(false);
    expect(insufficientMaterial(parseFen('8/8/4k3/8/8/8/P7/4K3 w - - 0 1').board)).toBe(false);
  });

  test('repetition keys ignore an en passant square nobody can use', () => {
    const a = play(START_FEN, ['e2e4']);
    expect(positionKey(a)).toBe('rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq -');
  });

  test('captured pieces and material', () => {
    const pos = play(START_FEN, ['e2e4', 'd7d5', 'e4d5', 'd8d5']);
    expect(capturedPieces(pos.board)).toEqual({ w: ['P'], b: ['p'] });
    expect(materialBalance(play(START_FEN, ['e2e4', 'd7d5', 'e4d5']).board)).toBe(1);
  });
});

describe('Chess computer', () => {
  const fixedClock = () => {
    let t = 0;
    return () => (t += 1);
  };

  test('finds mate in one', () => {
    const pos = parseFen('r1bqkb1r/pppp1ppp/2n2n2/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 4 4');
    for (const level of ['medium', 'hard'] as const) {
      expect(toUci(chooseMove(pos, { ...LEVELS[level], timeMs: 1e9, now: fixedClock() }).move!)).toBe('h5f7');
    }
  });

  test('takes a hanging queen and avoids losing its own', () => {
    const free = parseFen('4k3/8/8/3q4/8/8/3R4/4K3 w - - 0 1');
    expect(toUci(chooseMove(free, { depth: 3, timeMs: 1e9 }).move!)).toBe('d2d5');
    // Black's queen is attacked by a pawn: it should step away, not stay or trade itself.
    const attacked = parseFen('4k3/8/8/3q4/4P3/8/8/4K3 b - - 0 1');
    const reply = chooseMove(attacked, { depth: 3, timeMs: 1e9 }).move!;
    expect(reply.from).toBe(squareIndex('d5'));
    const after = applyMove(attacked, reply);
    expect(legalMoves(after).some((m) => m.to === reply.to && m.captured === 'q')).toBe(false);
  });

  test('always returns a legal move and stops on time', () => {
    const pos = play(START_FEN, ['e2e4', 'c7c5', 'g1f3', 'd7d6', 'd2d4', 'c5d4', 'f3d4', 'g8f6', 'b1c3', 'a7a6']);
    let calls = 0;
    const clock = () => (calls += 1) * 1000;
    const result = chooseMove(pos, { depth: 6, timeMs: 50, now: clock });
    expect(legalMoves(pos).some((m) => toUci(m) === toUci(result.move!))).toBe(true);
    expect(result.depth).toBeGreaterThanOrEqual(1);
    expect(chooseMove(parseFen('7k/5Q2/6K1/8/8/8/8/8 b - - 0 1')).move).toBeNull();
  });

  test('easy level varies its moves', () => {
    const seen = new Set<string>();
    let seed = 1;
    const random = () => {
      seed = (seed * 16807) % 2147483647;
      return seed / 2147483647;
    };
    for (let i = 0; i < 12; i += 1) seen.add(toUci(chooseMove(parseFen(START_FEN), { ...LEVELS.easy, random }).move!));
    expect(seen.size).toBeGreaterThan(2);
  });
});

describe('Chess games', () => {
  test('settings and saved games are cleaned', () => {
    expect(cleanSettings({ mode: 'online', side: 'x', level: 'grandmaster' })).toEqual({ mode: 'computer', side: 'w', level: 'medium' });
    expect(cleanGame(null)).toBeNull();
    expect(cleanGame({ moves: ['e2e4', 'bad', 'e7e8q'], human: 'b', result: 'x' })).toMatchObject({
      moves: ['e2e4', 'e7e8q'],
      human: 'b',
      result: null,
      fen: START_FEN,
    });
  });

  test('random side picks either color', () => {
    expect(newGame({ side: 'random' }, () => 0.2).human).toBe('w');
    expect(newGame({ side: 'random' }, () => 0.8).human).toBe('b');
  });

  test('take back returns to your turn', () => {
    const vsComputer = { ...newGame({ mode: 'computer', side: 'w' }), moves: ['e2e4', 'e7e5', 'g1f3', 'b8c6'] };
    expect(takeBack(vsComputer).moves).toEqual(['e2e4', 'e7e5']);
    // Playing Black, the computer's opening move stays.
    const asBlack = { ...newGame({ mode: 'computer', side: 'b' }), moves: ['e2e4'] };
    expect(canTakeBack(asBlack)).toBe(false);
    expect(takeBack({ ...asBlack, moves: ['e2e4', 'e7e5', 'g1f3'] }).moves).toEqual(['e2e4']);
    const friend = { ...newGame({ mode: 'friend' }), moves: ['e2e4', 'e7e5'] };
    expect(takeBack(friend).moves).toEqual(['e2e4']);
    expect(canTakeBack({ ...friend, result: '1-0' })).toBe(false);
  });

  test('results are recorded once, against the computer only', () => {
    const game = { ...newGame({ mode: 'computer', side: 'b', level: 'hard' }), result: '0-1' };
    expect(outcomeFor('0-1', 'b')).toBe('won');
    expect(outcomeFor('1-0', 'b')).toBe('lost');
    expect(outcomeFor('1/2-1/2', 'w')).toBe('drawn');
    const first = recordGame(cleanStats(null), game);
    expect(first.stats.hard).toEqual({ won: 1, drawn: 0, lost: 0 });
    const again = recordGame(first.stats, first.game);
    expect(again.stats).toBe(first.stats);
    const friend = recordGame(first.stats, { ...newGame({ mode: 'friend' }), result: '1-0' });
    expect(friend.stats).toBe(first.stats);
    expect(cleanStats({ easy: { won: -3, drawn: 'x', lost: 2.7 } }).easy).toEqual({ won: 0, drawn: 0, lost: 2 });
  });

  test('move pairs', () => {
    expect(movePairs(['e4', 'e5', 'Nf3'])).toEqual([
      { n: 1, white: 'e4', black: 'e5' },
      { n: 2, white: 'Nf3', black: '' },
    ]);
  });

  test('PGN has the seven tags, escaped names and the result', () => {
    const game = { ...newGame({ mode: 'friend' }), result: '1-0' };
    const pgn = toPgn(game, ['e4', 'e5', 'Nf3'], {
      white: 'Ada "The Countess"',
      black: 'Grace',
      date: new Date(2026, 11, 13),
    });
    expect(pgn).toContain('[Event "Casual game"]');
    expect(pgn).toContain('[Site "sobabear.com"]');
    expect(pgn).toContain('[Date "2026.12.13"]');
    expect(pgn).toContain('[White "Ada \\"The Countess\\""]');
    expect(pgn).toContain('[Black "Grace"]');
    expect(pgn).toContain('[Result "1-0"]');
    expect(pgn).toContain('1. e4 e5 2. Nf3 1-0');
    // An unfinished game is still a valid PGN with a "*" result.
    expect(toPgn({ ...game, result: null }, [], { date: new Date(2026, 0, 2) })).toContain('[Result "*"]');
  });
});

describe('Chess move plans', () => {
  const planFor = (fen: string, moves: string[], uci: string) => {
    const pos = play(fen, moves);
    return movePlan(fromUci(pos, uci)!);
  };

  test('a normal move slides from its start square to its destination', () => {
    const plan = planFor(START_FEN, [], 'e2e4');
    expect(plan).toMatchObject({
      from: squareIndex('e2'),
      to: squareIndex('e4'),
      piece: 'P',
      promo: '',
      companions: [],
      disappearing: [],
    });
  });

  test('a capture fades the captured piece on the destination square', () => {
    const plan = planFor(START_FEN, ['e2e4', 'd7d5'], 'e4d5');
    expect(plan.companions).toEqual([]);
    expect(plan.disappearing).toEqual([{ square: squareIndex('d5'), piece: 'p' }]);
  });

  test('castling moves the rook alongside the king', () => {
    const kingSide = planFor('r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1', [], 'e1g1');
    expect(kingSide.companions).toEqual([
      { from: squareIndex('h1'), to: squareIndex('f1'), piece: 'R' },
    ]);
    const queenSide = planFor('r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1', [], 'e1c1');
    expect(queenSide.companions).toEqual([
      { from: squareIndex('a1'), to: squareIndex('d1'), piece: 'R' },
    ]);
    const blackSide = planFor('r3k2r/8/8/8/8/8/8/R3K2R b KQkq - 0 1', [], 'e8g8');
    expect(blackSide.companions).toEqual([
      { from: squareIndex('h8'), to: squareIndex('f8'), piece: 'r' },
    ]);
  });

  test('en passant fades the pawn on the square it actually leaves', () => {
    const white = planFor(START_FEN, ['e2e4', 'a7a6', 'e4e5', 'd7d5'], 'e5d6');
    expect(white.disappearing).toEqual([{ square: squareIndex('d5'), piece: 'p' }]);
    const black = planFor(START_FEN, ['a2a3', 'e7e5', 'd2d4', 'e5d4', 'c2c4'], 'd4c3');
    expect(black.disappearing).toEqual([{ square: squareIndex('c4'), piece: 'P' }]);
  });

  test('promotion carries the pawn and promotion piece for the arrival swap', () => {
    const plan = planFor('8/P6k/8/8/8/8/8/K7 w - - 0 1', [], 'a7a8q');
    expect(plan).toMatchObject({
      from: squareIndex('a7'),
      to: squareIndex('a8'),
      piece: 'P',
      promo: 'q',
      companions: [],
      disappearing: [],
    });
  });
});
