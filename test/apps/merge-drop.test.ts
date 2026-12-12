import {
  BALLS,
  CHAIN_WINDOW,
  CONTAINER,
  MAX_VALUE,
  OVERFLOW_SECONDS,
  PROGRESSION,
  SPAWN_TABLE,
  activeChainStep,
  ballFor,
  clampAim,
  dailySeed,
  drawSpawn,
  isDateKey,
  mergeScore,
  nextChainStep,
  nextRandom,
  previousUtcDate,
  utcDateKey,
} from '../../apps/merge-drop/src/rules.js';
import {
  CLEAR_2048_BONUS,
  MergeDropGame,
  cleanSettings,
  cleanStats,
  emptyStats,
  newGame,
  recordRun,
  restoreGame,
} from '../../apps/merge-drop/src/engine.js';
import { makeBody } from '../../apps/merge-drop/src/physics.js';
import { STAGE } from '../../apps/merge-drop/src/renderer.js';
import { THEMES, THEME_IDS, themeFor } from '../../apps/merge-drop/src/themes.js';

jest.setTimeout(60000);

let nextTestId = 100000;

function put(game: MergeDropGame, value: number, x: number, y: number, extra: object = {}) {
  const body = makeBody({ id: nextTestId++, value, x, y, ...extra });
  game.world.add(body);
  game.largest = Math.max(game.largest, value);
  return body;
}

function bodyAt(game: MergeDropGame, value: number) {
  return game.world.bodies.filter((body: any) => body.value === value);
}

function runSteps(game: MergeDropGame, seconds: number, dt = 1 / 60) {
  const events: any[] = [];
  const count = Math.ceil(seconds / dt);
  for (let i = 0; i < count; i += 1) events.push(...game.update(dt));
  return events;
}

function plainBodies(game: MergeDropGame) {
  return game.world.bodies.map((body: any) => ({
    id: body.id,
    value: body.value,
    x: Number(body.x.toFixed(3)),
    y: Number(body.y.toFixed(3)),
    vx: Number(body.vx.toFixed(3)),
    vy: Number(body.vy.toFixed(3)),
  }));
}

function deepestOverlap(game: MergeDropGame) {
  const bodies = game.world.bodies as any[];
  let deepest = 0;
  for (let i = 0; i < bodies.length; i += 1) {
    for (let j = i + 1; j < bodies.length; j += 1) {
      const a = bodies[i];
      const b = bodies[j];
      const distance = Math.hypot(a.x - b.x, a.y - b.y);
      deepest = Math.max(deepest, a.radius + b.radius - distance);
    }
  }
  return deepest;
}

describe('Merge Drop rules', () => {
  test('progression matches the design table', () => {
    expect(BALLS.map((ball) => ball.value)).toEqual([2, 4, 8, 16, 32, 64, 128, 256, 512, 1024, 2048]);
    expect(BALLS.map((ball) => ball.radius)).toEqual([10, 13, 17, 22, 28, 35, 43, 52, 62, 73, 86]);
    expect(PROGRESSION).toEqual(BALLS.map((ball) => ball.value));
    for (let i = 1; i < BALLS.length; i += 1) expect(BALLS[i].value).toBe(BALLS[i - 1].value * 2);
    expect(ballFor(16).radius).toBe(22);
    expect(ballFor(3)).toBeNull();
  });

  test('only low values can fall, with the requested weights', () => {
    expect(SPAWN_TABLE.reduce((sum, entry) => sum + entry.weight, 0)).toBe(100);
    expect(SPAWN_TABLE.map((entry) => entry.value)).toEqual([2, 4, 8, 16, 32]);

    let seed = 7;
    const counts: Record<number, number> = { 2: 0, 4: 0, 8: 0, 16: 0, 32: 0 };
    const total = 100000;
    for (let i = 0; i < total; i += 1) {
      const draw = drawSpawn(seed);
      seed = draw.seed;
      counts[draw.value] += 1;
    }
    for (const entry of SPAWN_TABLE) {
      expect(counts[entry.value] / total).toBeCloseTo(entry.weight / 100, 2);
    }
  });

  test('the seeded generator is stable and in range', () => {
    expect(nextRandom(42)).toEqual(nextRandom(42));
    let seed = 1;
    for (let i = 0; i < 1000; i += 1) {
      const [roll, next] = nextRandom(seed);
      expect(roll).toBeGreaterThanOrEqual(0);
      expect(roll).toBeLessThan(1);
      expect(next >>> 0).toBe(next);
      seed = next;
    }
    expect(drawSpawn(99)).toEqual(drawSpawn(99));
    expect(drawSpawn(99).value).toBeGreaterThanOrEqual(2);
    expect(drawSpawn(99).value).toBeLessThanOrEqual(32);
  });

  test('aiming never starts inside a wall', () => {
    expect(clampAim(-500, 2)).toBe(12);
    expect(clampAim(9999, 32)).toBe(CONTAINER.width - 30);
    expect(clampAim(Number.NaN, 8)).toBe(170);
    expect(clampAim(0, 32)).toBe(30);
  });

  test('merge points double with the ball and cap at five', () => {
    expect(mergeScore(4)).toBe(4);
    expect(mergeScore(8, 2)).toBe(16);
    expect(mergeScore(64, 3)).toBe(192);
    expect(mergeScore(1024, 5)).toBe(5120);
    expect(mergeScore(1024, 9)).toBe(5120);
    expect(mergeScore(2, 0)).toBe(2);
  });

  test('chain steps only continue inside the chain window', () => {
    const parent = { chainStep: 3, chainAt: 10 };
    expect(activeChainStep(parent, 10 + CHAIN_WINDOW - 0.01)).toBe(3);
    expect(activeChainStep(parent, 10 + CHAIN_WINDOW + 0.01)).toBe(0);
    expect(nextChainStep(parent, { chainStep: 0, chainAt: 0 }, 10.1)).toBe(4);
    expect(nextChainStep(parent, { chainStep: 2, chainAt: 10 }, 10.1)).toBe(4);
    expect(nextChainStep({ chainStep: 0 }, { chainStep: 0 }, 20)).toBe(1);
  });

  test('a new game has a deterministic current and next ball', () => {
    const a = newGame(1234);
    const b = newGame(1234);
    expect(a.current).toBe(b.current);
    expect(a.next).toBe(b.next);
    expect([2, 4, 8, 16, 32]).toContain(a.current);
    expect([2, 4, 8, 16, 32]).toContain(a.next);
    expect(a.over).toBe(false);
    expect(a.score).toBe(0);
    expect(a.world.bodies).toHaveLength(0);
  });

  test('stages share one visual coordinate system', () => {
    expect(STAGE.width).toBeGreaterThanOrEqual(CONTAINER.width + STAGE.offsetX * 2);
    expect(STAGE.offsetY).toBeGreaterThan(50);
    expect(STAGE.height).toBeGreaterThanOrEqual(CONTAINER.height + STAGE.offsetY);
  });

  test('daily dates and seeds are stable and calendar-safe', () => {
    expect(utcDateKey(new Date('2026-12-12T23:59:59.000Z'))).toBe('2026-12-12');
    expect(isDateKey('2026-12-12')).toBe(true);
    expect(isDateKey('2026-02-30')).toBe(false);
    expect(isDateKey('2026-1-2')).toBe(false);
    expect(previousUtcDate('2026-01-01')).toBe('2025-12-31');
    expect(previousUtcDate('2024-03-01')).toBe('2024-02-29');
    expect(previousUtcDate('bad')).toBe('');

    const seed = dailySeed('2026-12-12');
    expect(seed).toBe(dailySeed('2026-12-12'));
    expect(seed).not.toBe(dailySeed('2026-12-13'));
    expect(seed >>> 0).toBe(seed);
    expect(newGame(seed).current).toBe(newGame(seed).current);
    expect(newGame(seed).next).toBe(newGame(seed).next);
  });
});

describe('Merge Drop themes', () => {
  test('three complete looks share one palette contract', () => {
    expect(THEME_IDS).toEqual(['midnight', 'blossom', 'lagoon']);
    for (const id of THEME_IDS) {
      const theme = themeFor(id);
      expect(theme.id).toBe(id);
      expect(theme.swatch).toHaveLength(3);
      expect(['stars', 'petals', 'bubbles']).toContain(theme.ambient);
      expect(['crystal', 'bell', 'mallet']).toContain(theme.sound);
      for (const key of ['--accent', '--page-base', '--ui-card-top', '--ui-surface']) expect(typeof theme.css[key]).toBe('string');
      for (const key of ['panelTop', 'panelBottom', 'wall', 'rim', 'ambient']) expect(typeof (theme.stage as any)[key]).toBe('string');
    }
    expect(themeFor('missing' as any).id).toBe('midnight');
  });
});

describe('Merge Drop merging', () => {
  test('two equal touching balls merge once and then stay settled', () => {
    const game = newGame(5);
    put(game, 2, 100, 440);
    put(game, 2, 120, 440);
    const events = runSteps(game, 0.2);
    const merges = events.filter((event: any) => event.type === 'merge');
    expect(merges).toHaveLength(1);
    expect(merges[0].value).toBe(4);
    expect(merges[0].gained).toBe(4);
    expect(merges[0].multiplier).toBe(1);
    expect(bodyAt(game, 4)).toHaveLength(1);
    expect(bodyAt(game, 2)).toHaveLength(0);
    expect(game.score).toBe(4);
    expect(game.merges).toBe(1);

    const later = runSteps(game, 2);
    expect(later.filter((event: any) => event.type === 'merge')).toHaveLength(0);
    expect(bodyAt(game, 4)).toHaveLength(1);
    expect(game.score).toBe(4);
  });

  test('a ball can only enter one merge per pass', () => {
    const game = newGame(5);
    put(game, 2, 100, 440);
    put(game, 2, 120, 440);
    put(game, 2, 140, 440);
    runSteps(game, 0.2);
    expect(game.merges).toBe(1);
    expect(bodyAt(game, 4)).toHaveLength(1);
    expect(bodyAt(game, 2)).toHaveLength(1);
    expect(game.score).toBe(4);
  });

  test('simultaneous pairs all score, without duplicates', () => {
    const game = newGame(6);
    for (const base of [50, 150, 250]) {
      put(game, 2, base, 430);
      put(game, 2, base + 20, 430);
    }
    const events = runSteps(game, 0.2);
    const merges = events.filter((event: any) => event.type === 'merge');
    expect(merges).toHaveLength(3);
    expect(merges.every((event: any) => event.multiplier === 1 && event.value === 4)).toBe(true);
    expect(game.score).toBe(12);
    expect(game.merges).toBe(3);
    expect(bodyAt(game, 4)).toHaveLength(3);
    expect(bodyAt(game, 2)).toHaveLength(0);
  });

  test('a created ball can continue a natural chain', () => {
    const game = newGame(8);
    put(game, 4, 140, 430);
    put(game, 4, 166, 430);
    put(game, 8, 187, 430);
    const events = runSteps(game, 0.3);
    const merges = events.filter((event: any) => event.type === 'merge');
    expect(merges.map((event: any) => event.value)).toEqual([8, 16]);
    expect(merges.map((event: any) => event.multiplier)).toEqual([1, 2]);
    expect(game.score).toBe(8 + 32);
    expect(game.bestCombo).toBe(2);
    expect(bodyAt(game, 16)).toHaveLength(1);
  });

  test('a 2048 pair clears with a bonus and no 4096 body', () => {
    const game = newGame(9);
    put(game, MAX_VALUE, 86, 370);
    put(game, MAX_VALUE, 258, 370);
    const events = runSteps(game, 0.2);
    const clear = events.find((event: any) => event.type === 'clear2048');
    expect(clear).toBeTruthy();
    expect(clear.gained).toBe(CLEAR_2048_BONUS);
    expect(game.world.bodies).toHaveLength(0);
    expect(game.score).toBe(CLEAR_2048_BONUS);
    expect(game.clears2048).toBe(1);
    expect(game.over).toBe(false);
    expect(game.current).toBeGreaterThanOrEqual(2);
  });

  test('different values never merge', () => {
    const game = newGame(10);
    put(game, 2, 100, 430);
    put(game, 4, 115, 430);
    runSteps(game, 0.5);
    expect(game.merges).toBe(0);
    expect(game.world.bodies).toHaveLength(2);
  });

  test('a merge wakes a nearby sleeping ball instead of leaving it floating', () => {
    const game = newGame(21);
    put(game, 32, 120, 430);
    put(game, 32, 176, 430);
    const sleeper = put(game, 4, 148, 382);
    sleeper.asleep = true;
    runSteps(game, 0.15);
    expect(game.merges).toBeGreaterThanOrEqual(1);
    expect(sleeper.asleep).toBe(false);
    runSteps(game, 1);
    expect(Number.isFinite(sleeper.y)).toBe(true);
    expect(sleeper.y).toBeLessThan(CONTAINER.height);
  });
});

describe('Merge Drop overflow and drops', () => {
  test('a drop consumes the current ball and draws a new one', () => {
    const game = newGame(77);
    const before = { current: game.current, next: game.next };
    expect(game.dropAt(170)).toBeTruthy();
    expect(game.canDrop).toBe(false);
    expect(game.world.bodies).toHaveLength(1);
    expect(game.world.bodies[0].value).toBe(before.current);
    expect(game.current).toBe(before.next);
    expect(game.next).not.toBeUndefined();
    expect(game.dropAt(170)).toBeNull();
  });

  test('the waiting ball is kept clear of the walls', () => {
    const game = newGame(78);
    game.dropAt(-999);
    expect(game.world.bodies[0].x).toBeGreaterThanOrEqual(game.world.bodies[0].radius);
    expect(game.world.bodies[0].y).toBeLessThan(0);
  });

  test('a ball above the line starts the countdown, and safety resets it', () => {
    const game = newGame(11);
    const body = put(game, 8, 170, 40, { graceUntil: 0 });
    body.asleep = true;
    runSteps(game, 0.5);
    expect(game.dangerActive).toBe(true);
    expect(game.danger).toBeGreaterThan(0.4);
    expect(game.over).toBe(false);

    game.world.remove(body);
    runSteps(game, 0.2);
    expect(game.dangerActive).toBe(false);
    expect(game.danger).toBe(0);
  });

  test('grace prevents a freshly dropped ball from ending the game', () => {
    const game = newGame(12);
    const body = put(game, 8, 170, 40, { graceUntil: game.time + 0.8 });
    body.asleep = true;
    runSteps(game, 0.5);
    expect(game.dangerActive).toBe(false);
    expect(game.danger).toBe(0);
  });

  test('the game ends after the full overflow countdown', () => {
    const game = newGame(13);
    const body = put(game, 8, 170, 40, { graceUntil: 0 });
    body.asleep = true;
    const events = runSteps(game, OVERFLOW_SECONDS + 0.6);
    expect(game.over).toBe(true);
    expect(events.some((event: any) => event.type === 'gameover')).toBe(true);
    expect(game.overflowLeft).toBe(0);
  });

  test('restarting produces a clean playable game', () => {
    const game = newGame(14);
    game.dropAt(170);
    runSteps(game, 1);
    const restarted = newGame(99);
    expect(restarted.score).toBe(0);
    expect(restarted.bodies).toHaveLength(0);
    expect(restarted.merges).toBe(0);
    expect(restarted.over).toBe(false);
    expect(restarted.canDrop).toBe(true);
    expect(restarted.current).not.toBeUndefined();
  });
});

describe('Merge Drop persistence', () => {
  test('a snapshot restores the same running game', () => {
    const game = newGame(314);
    for (let i = 0; i < 8; i += 1) {
      game.dropCooldown = 0;
      game.dropAt(70 + i * 25);
      runSteps(game, 0.4);
    }
    const snapshot = game.snapshot({ aimX: 144 });
    const restored = restoreGame(snapshot);
    expect(restored).not.toBeNull();
    expect(restored!.score).toBe(game.score);
    expect(restored!.current).toBe(game.current);
    expect(restored!.next).toBe(game.next);
    expect(restored!.rng).toBe(game.rng);
    expect(plainBodies(restored!)).toEqual(plainBodies(game));
    expect(restored!.snapshot().bodies).toEqual(game.snapshot().bodies);
  });

  test('a restored game continues deterministically', () => {
    const game = newGame(2718);
    for (let i = 0; i < 5; i += 1) {
      game.dropCooldown = 0;
      game.dropAt(100 + i * 30);
      runSteps(game, 0.5);
    }
    const restored = restoreGame(game.snapshot())!;
    for (const instance of [game, restored]) {
      instance.dropCooldown = 0;
      instance.dropAt(180);
      runSteps(instance, 0.8);
    }
    const a = plainBodies(game);
    const b = plainBodies(restored);
    expect(b.map((body: any) => body.value)).toEqual(a.map((body: any) => body.value));
    for (let i = 0; i < a.length; i += 1) {
      expect(b[i].id).toBe(a[i].id);
      expect(b[i].x).toBeCloseTo(a[i].x, 1);
      expect(b[i].y).toBeCloseTo(a[i].y, 1);
      expect(b[i].vx).toBeCloseTo(a[i].vx, 0);
      expect(b[i].vy).toBeCloseTo(a[i].vy, 0);
    }
    expect(restored.score).toBe(game.score);
    expect(restored.current).toBe(game.current);
  });

  test('damaged saves are rejected instead of half-loaded', () => {
    const game = newGame(4);
    game.dropAt(170);
    runSteps(game, 0.2);
    const good = game.snapshot();
    expect(restoreGame(good)).not.toBeNull();
    expect(restoreGame(null)).toBeNull();
    expect(restoreGame({ ...good, version: 99 })).toBeNull();
    expect(restoreGame({ ...good, current: 3 })).toBeNull();
    expect(restoreGame({ ...good, bodies: 'nope' } as any)).toBeNull();
    expect(restoreGame({ ...good, bodies: [{ ...good.bodies[0], value: 7 }] })).toBeNull();
    expect(restoreGame({ ...good, bodies: [{ ...good.bodies[0], x: Number.NaN }] })).toBeNull();
    expect(restoreGame({ ...good, bodies: [{ ...good.bodies[0], id: 0 }] })).toBeNull();
    expect(restoreGame({ ...good, bodies: [{ ...good.bodies[0], y: 99999 }] })).toBeNull();
    expect(restoreGame({ ...good, seed: Number.NaN })).toBeNull();
    expect(restoreGame({ ...good, score: Infinity })).toBeNull();
    expect(restoreGame({ ...good, time: -1 })).toBeNull();
    expect(restoreGame({ ...good, bodies: [good.bodies[0], good.bodies[0]] })).toBeNull();
  });

  test('stats keep only sensible values and fold a finished run in', () => {
    const stats = cleanStats({
      bestScore: 123.9,
      largestBall: 512,
      bestCombo: 9,
      gamesPlayed: 4,
      totalMerges: 18,
      clears2048: 1,
      junk: true,
    });
    expect(stats).toEqual({
      version: 1,
      bestScore: 123,
      largestBall: 512,
      bestCombo: 5,
      gamesPlayed: 4,
      totalMerges: 18,
      clears2048: 1,
      dailyBestDate: '',
      dailyBestScore: 0,
      dailyStreak: 0,
      dailyLastDate: '',
      dailyGames: 0,
    });
    expect(cleanStats({ largestBall: 3 })).toEqual(emptyStats());

    const game = newGame(1);
    game.score = 500;
    game.largest = 256;
    game.bestCombo = 3;
    game.clears2048 = 1;
    const next = recordRun(stats, game);
    expect(next.bestScore).toBe(500);
    expect(next.largestBall).toBe(512);
    expect(next.bestCombo).toBe(5);
    expect(next.gamesPlayed).toBe(5);
    expect(next.clears2048).toBe(2);
    expect(next.dailyBestScore).toBe(0);
  });

  test('daily records stay separate and streaks advance once per day', () => {
    let records = emptyStats();
    const game = newGame(3);
    game.largest = 64;
    game.bestCombo = 2;

    game.score = 120;
    records = recordRun(records, game, { mode: 'daily', date: '2026-12-12', complete: true });
    expect(records.bestScore).toBe(0);
    expect(records.dailyBestDate).toBe('2026-12-12');
    expect(records.dailyBestScore).toBe(120);
    expect(records.dailyStreak).toBe(1);
    expect(records.dailyGames).toBe(1);

    game.score = 80;
    records = recordRun(records, game, { mode: 'daily', date: '2026-12-12', complete: true });
    expect(records.dailyBestScore).toBe(120);
    expect(records.dailyStreak).toBe(1);
    expect(records.dailyGames).toBe(2);

    game.score = 200;
    records = recordRun(records, game, { mode: 'daily', date: '2026-12-13', complete: true });
    expect(records.dailyBestScore).toBe(200);
    expect(records.dailyStreak).toBe(2);
    expect(records.dailyGames).toBe(3);

    game.score = 300;
    records = recordRun(records, game, { mode: 'daily', date: '2026-12-14', complete: false });
    expect(records.dailyBestScore).toBe(300);
    expect(records.dailyStreak).toBe(2);
    expect(records.dailyGames).toBe(3);

    game.score = 400;
    records = recordRun(records, game, { mode: 'daily', date: '2026-12-16', complete: true });
    expect(records.dailyBestScore).toBe(400);
    expect(records.dailyStreak).toBe(1);
    expect(records.dailyGames).toBe(4);

    game.score = 500;
    records = recordRun(records, game, { mode: 'classic' });
    expect(records.bestScore).toBe(500);
    expect(records.dailyBestScore).toBe(400);
    expect(records.dailyStreak).toBe(1);
  });

  test('settings fall back safely', () => {
    expect(cleanSettings(null)).toEqual({ sound: true, haptics: true, reduceMotion: false, theme: 'midnight' });
    expect(cleanSettings({ sound: false, haptics: false, reduceMotion: true, theme: 'blossom' })).toEqual({
      sound: false,
      haptics: false,
      reduceMotion: true,
      theme: 'blossom',
    });
    expect(cleanSettings({ theme: 'unknown' }).theme).toBe('midnight');
  });
});

describe('Merge Drop simulation stability', () => {
  test('many seeded drops never produce invalid bodies or duplicate scores', () => {
    for (const seed of [1, 2, 3]) {
      const game = newGame(seed);
      let mergeEvents = 0;
      for (let i = 0; i < 220 && !game.over; i += 1) {
        game.dropCooldown = 0;
        const x = 40 + ((i * 53 + seed * 31) % 260);
        game.dropAt(x);
        runSteps(game, 0.75);
        if (game.over) break;

        for (const body of game.world.bodies as any[]) {
          expect(Number.isFinite(body.x)).toBe(true);
          expect(Number.isFinite(body.y)).toBe(true);
          expect(Number.isFinite(body.vx)).toBe(true);
          expect(Number.isFinite(body.vy)).toBe(true);
          expect(body.x).toBeGreaterThanOrEqual(body.radius - 0.01);
          expect(body.x).toBeLessThanOrEqual(CONTAINER.width - body.radius + 0.01);
          expect(body.y).toBeLessThanOrEqual(CONTAINER.height - body.radius + 0.5);
        }
        mergeEvents += game.merges;
        game.merges = 0;
      }
      expect(mergeEvents).toBeGreaterThan(0);
      expect(Number.isFinite(game.score)).toBe(true);
      expect(game.score).toBeGreaterThanOrEqual(0);
      expect(game.score).toBeLessThanOrEqual(1e12);

      // After a quiet second, nothing may remain deeply stuck inside another ball.
      runSteps(game, 1);
      expect(deepestOverlap(game)).toBeLessThan(6);
    }
  });

  test('two games from one seed stay identical frame for frame', () => {
    const a = newGame(2026);
    const b = newGame(2026);
    for (const game of [a, b]) {
      game.dropCooldown = 0;
      game.dropAt(111);
      runSteps(game, 0.5);
      game.dropCooldown = 0;
      game.dropAt(230);
      runSteps(game, 0.5);
      game.dropCooldown = 0;
      game.dropAt(62);
      runSteps(game, 1.2);
    }
    expect(a.snapshot()).toEqual(b.snapshot());
  });
});
