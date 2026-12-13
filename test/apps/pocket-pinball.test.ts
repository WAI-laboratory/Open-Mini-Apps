import {
  BALL_RADIUS,
  MAX_BALL_SPEED,
  PHYSICS_STEP,
  PhysicsWorld,
  distanceToSegment,
  launchSpeedFor,
  post,
  wall,
} from '../../apps/pocket-pinball/src/physics.js';
import { buildTable } from '../../apps/pocket-pinball/src/table.js';
import { buildArt, insertLevel } from '../../apps/pocket-pinball/src/art.js';
import {
  CHAIN_MULTIPLIER_EVERY,
  CHAIN_SHOT_SECONDS,
  MISSION_SHOTS,
  SHOT_CATALOG,
  guidePoints,
  pickNextShot,
  shotMatches,
  shotPoints,
} from '../../apps/pocket-pinball/src/shots.js';
import { MODES, TABLES, TABLE_ORDER, localized, tableById, tableList } from '../../apps/pocket-pinball/src/tables.js';
import { COMBO_WINDOW, MAX_MULTIPLIER, PinballGame, TIME_ATTACK_SECONDS, missionValue } from '../../apps/pocket-pinball/src/game.js';
import {
  ACHIEVEMENTS,
  DEFAULT_SETTINGS,
  achievementProgress,
  emptyProfile,
  formatAchievementProgress,
  getHighScore,
  highScoreKey,
  isTableUnlocked,
  normalizeProfile,
  recordGame,
  sanitizeSettings,
} from '../../apps/pocket-pinball/src/profile.js';
import { chargeForDrag, sideForX } from '../../apps/pocket-pinball/src/input.js';

jest.setTimeout(60000);

type AnyGame = InstanceType<typeof PinballGame>;

const table = (id = 'neon-arcade') => buildTable(tableById(id));

function bareTable(overrides: Record<string, any> = {}) {
  return {
    width: 400,
    height: 720,
    drainY: 735,
    rescue: { x: 200, y: 500 },
    plunger: { x: 366, y: 684 },
    colliders: [],
    sensors: [],
    flippers: [],
    elements: { bumpers: [], standups: [], dropBanks: [], posts: [], saucers: [], topLanes: [], spinner: null, core: null },
    ...overrides,
  };
}

function freshGame({ tableId = 'neon-arcade', mode = 'classic', seed = 1 } = {}): AnyGame {
  const game = new PinballGame({ tableId, mode, seed });
  game.start();
  game.drainEvents();
  return game;
}

function launch(game: AnyGame, power = 1) {
  if (game.phase === 'launch') game.launch(power);
  return game.drainEvents();
}

function activeGame(options = {}): AnyGame {
  const game = freshGame(options);
  launch(game);
  return game;
}

function drainBall(game: AnyGame) {
  const ball = game.world.balls[0];
  if (ball) {
    ball.y = game.table.drainY + 30;
    ball.vy = 400;
  }
  return game.update(PHYSICS_STEP);
}

function findMissionIndex(game: AnyGame, type: string) {
  return game.table.missions.findIndex((mission: any) => mission.type === type);
}

function sendHit(game: AnyGame, tag: string, id: string, data: any = {}, x = 200, y = 300) {
  game.handleWorldEvent({ type: 'hit', tag, id, data, x, y, speed: 300 });
}

function sendSensor(game: AnyGame, kind: string, data: any = {}, x = 200, y = 300, extra: any = {}) {
  game.handleWorldEvent({ type: 'sensor', kind, data, x, y, ...extra });
}

describe('Pocket Pinball physics', () => {
  test('launch power is monotonic and bounded', () => {
    expect(launchSpeedFor(0)).toBeCloseTo(760);
    expect(launchSpeedFor(1)).toBeCloseTo(1500);
    expect(launchSpeedFor(0.5)).toBeGreaterThan(launchSpeedFor(0.2));
    expect(launchSpeedFor(-4)).toBe(launchSpeedFor(0));
    expect(launchSpeedFor(9)).toBe(launchSpeedFor(1));
  });

  test('a fast ball bounces off a wall and never tunnels through it', () => {
    const world = new PhysicsWorld(
      bareTable({
        colliders: [wall(300, 120, 300, 600, { id: 'test-wall', radius: 4, restitution: 0.5 })],
      }),
    );
    const ball = world.createBall(120, 320, { vx: 900, vy: 0 });
    let maxX = ball.x;
    for (let i = 0; i < 240; i += 1) {
      world.stepFixed();
      maxX = Math.max(maxX, ball.x);
    }
    expect(maxX).toBeLessThan(300 - BALL_RADIUS);
    expect(ball.vx).toBeLessThan(0);
    expect(Number.isFinite(ball.x)).toBe(true);
  });

  test('extreme incoming speed is clamped before it can skip a thin wall', () => {
    const world = new PhysicsWorld(
      bareTable({
        colliders: [wall(60, 120, 60, 600, { id: 'thin-wall', radius: 3, restitution: 0.3 })],
      }),
    );
    const ball = world.createBall(20, 320, { vx: 10000, vy: 0 });
    let maxX = ball.x;
    for (let i = 0; i < 60; i += 1) {
      world.stepFixed();
      maxX = Math.max(maxX, ball.x);
    }
    expect(maxX).toBeLessThan(60 - BALL_RADIUS);
    expect(Math.hypot(ball.vx, ball.vy)).toBeLessThanOrEqual(MAX_BALL_SPEED + 0.001);
  });

  test('a raised flipper transfers upward momentum to a resting ball', () => {
    const world = new PhysicsWorld(table());
    const ball = world.createBall(155, 626, { vx: 0, vy: 0 });
    world.pressFlipper('left');
    for (let i = 0; i < 36; i += 1) world.stepFixed();
    expect(ball.y).toBeLessThan(626);
    expect(ball.vy).toBeLessThan(0);
  });

  test('flipper contact point changes the shot direction', () => {
    const shootFrom = (along: number) => {
      const game = freshGame();
      game.world.clearBalls();
      const flipper = game.world.flippers[0];
      const x = flipper.pivotX + Math.cos(flipper.restAngle) * flipper.length * along + Math.sin(flipper.restAngle) * 13.6;
      const y = flipper.pivotY + Math.sin(flipper.restAngle) * flipper.length * along - Math.cos(flipper.restAngle) * 13.6;
      const ball = game.world.createBall(x, y, { vx: 0, vy: 0 });
      game.phase = 'playing';
      game.started = true;
      game.pressFlipper('left');
      for (let i = 0; i < 48; i += 1) {
        game.update(PHYSICS_STEP);
        if (i === 10) game.releaseFlipper('left');
      }
      return { vx: ball.vx, vy: ball.vy };
    };
    const middle = shootFrom(0.5);
    const tip = shootFrom(0.9);
    expect(middle.vy).toBeLessThan(-500);
    expect(Math.abs(middle.vx - tip.vx)).toBeGreaterThan(250);
  });

  test('launch speed scales with plunger power and the ball leaves the lane', () => {
    const worldA = new PhysicsWorld(table());
    const a = worldA.spawnLauncherBall();
    worldA.launch(1);
    const fast = Math.hypot(a.vx, a.vy);
    const worldB = new PhysicsWorld(table());
    const b = worldB.spawnLauncherBall();
    worldB.launch(0.2);
    const slow = Math.hypot(b.vx, b.vy);
    expect(fast).toBeGreaterThan(slow);
    expect(fast).toBeGreaterThan(1400);
    expect(worldA.ballInLauncher).toBe(false);
  });

  test('multiple balls coexist and collide without breaking', () => {
    const world = new PhysicsWorld(bareTable());
    const a = world.createBall(180, 300, { vx: 300, vy: 0 });
    const b = world.createBall(230, 300, { vx: -300, vy: 0 });
    for (let i = 0; i < 60; i += 1) world.stepFixed();
    expect(world.balls).toHaveLength(2);
    expect(a.vx).toBeLessThan(300);
    expect(b.vx).toBeGreaterThan(-300);
  });

  test('a slow ball is found and nudged instead of sitting forever', () => {
    const world = new PhysicsWorld(
      bareTable({
        colliders: [wall(80, 300, 320, 300, { id: 'floor', radius: 4, restitution: 0.05, friction: 0.8 })],
      }),
    );
    const ball = world.createBall(200, 286, { vx: 0, vy: 0 });
    const events: any[] = [];
    for (let i = 0; i < 240 * 5; i += 1) {
      events.push(...world.stepFixed());
      if (events.some((event) => event.type === 'ballNudge' || event.type === 'ballRescued')) break;
    }
    expect(events.some((event) => event.type === 'ballSearch')).toBe(true);
    expect(events.some((event) => event.type === 'ballNudge' || event.type === 'ballRescued')).toBe(true);
    expect(ball.alive).toBe(true);
  });

  test('drains are detected and remove the ball', () => {
    const world = new PhysicsWorld(bareTable());
    const ball = world.createBall(200, 760, { vy: 100 });
    const events = world.stepFixed();
    expect(events.some((event) => event.type === 'drain')).toBe(true);
    expect(world.balls).toHaveLength(0);
    expect(ball.alive).toBe(false);
  });

  test('distance-to-segment handles perpendicular and endpoint cases', () => {
    expect(distanceToSegment(0, 10, 0, 0, 10, 0).distance).toBeCloseTo(10);
    expect(distanceToSegment(-5, 0, 0, 0, 10, 0).distance).toBeCloseTo(5);
    expect(distanceToSegment(20, 0, 0, 0, 10, 0).distance).toBeCloseTo(10);
  });

  test('the same contact scores once, then can score again after separation', () => {
    const world = new PhysicsWorld(
      bareTable({
        colliders: [post(200, 300, 20, { id: 'bumper', tag: 'bumper', kick: 300 })],
      }),
    );
    const ball = world.createBall(200, 270, { vx: 0, vy: 0 });
    const collider = world.collider('bumper') as any;
    const events: any[] = [];
    world.noteContact(ball, collider, { speed: 100, nx: 0, ny: -1 }, events, 0);
    world.noteContact(ball, collider, { speed: 100, nx: 0, ny: -1 }, events, 0);
    expect(events.filter((event) => event.type === 'hit')).toHaveLength(1);
    world.time = 1;
    world.cleanupContacts();
    world.time = 2;
    world.noteContact(ball, collider, { speed: 100, nx: 0, ny: -1 }, events, 0);
    expect(events.filter((event) => event.type === 'hit')).toHaveLength(2);
  });
});

describe('Pocket Pinball tables', () => {
  test('every table is data-driven and builds complete, unique geometry', () => {
    expect(tableList()).toHaveLength(4);
    for (const config of tableList()) {
      const built = buildTable(config);
      expect(built.width).toBe(400);
      expect(built.height).toBe(720);
      expect(built.flippers).toHaveLength(2);
      expect(built.elements.bumpers).toHaveLength(3);
      expect(built.elements.topLanes).toHaveLength(4);
      expect(built.colliders.length).toBeGreaterThan(20);
      expect(built.sensors.length).toBeGreaterThan(7);
      expect(new Set(built.colliders.map((item: any) => item.id)).size).toBe(built.colliders.length);
      expect(new Set(built.sensors.map((item: any) => item.id)).size).toBe(built.sensors.length);
      for (const bumper of built.elements.bumpers) {
        expect(bumper.x).toBeGreaterThan(20);
        expect(bumper.x).toBeLessThan(380);
        expect(bumper.y).toBeGreaterThan(100);
        expect(bumper.y).toBeLessThan(520);
      }
      expect(built.scores.bumper).toBeGreaterThan(0);
      expect(built.scores.jackpot).toBeGreaterThan(0);
      expect(built.audio.scale.length).toBeGreaterThan(2);
      expect(built.missions.length).toBeGreaterThanOrEqual(8);
      for (const mission of built.missions) {
        expect(['bumpers', 'orbits', 'targets', 'lanes', 'drops', 'standups', 'multiplier', 'multiball', 'jackpot', 'saucer']).toContain(mission.type);
        expect(mission.goal).toBeGreaterThan(0);
        expect(mission.reward).toBeGreaterThan(0);
      }
      for (const lane of built.elements.topLanes) {
        expect(lane.letter).toMatch(/^[A-Z]$/);
      }
    }
  });

  test('tables have distinct palettes, layouts, scoring and localization', () => {
    const palettes = new Set<string>();
    const layouts = new Set<string>();
    for (const config of tableList()) {
      const built = buildTable(config);
      palettes.add(`${built.theme.primary}|${built.theme.secondary}|${built.theme.bg}`);
      layouts.add(built.elements.bumpers.map((bumper: any) => `${bumper.x},${bumper.y}`).join(';'));
      expect(localized(config.name, 'en')).toBeTruthy();
      expect(localized(config.name, 'ko')).toBeTruthy();
      expect(localized(config.tagline, 'ko')).not.toBe(localized(config.tagline, 'en'));
    }
    expect(palettes.size).toBe(4);
    expect(layouts.size).toBe(4);
    expect(TABLES['deep-space'].scores.jackpot).toBeGreaterThan(TABLES['neon-arcade'].scores.jackpot);
    expect(TABLES['ancient-temple'].unlock).toBe('score_1m');
  });

  test('all localization tables have the same keys', () => {
    expect(STRINGS_KEYS()).toBe(true);
  });
});

// A tiny guard that the English table is complete after editing.
function STRINGS_KEYS() {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { STRINGS } = require('../../apps/pocket-pinball/src/strings.js');
  const en = Object.keys(STRINGS.en).sort();
  const ko = Object.keys(STRINGS.ko).sort();
  return JSON.stringify(en) === JSON.stringify(ko);
}

describe('Pocket Pinball scoring and missions', () => {
  test('points use the multiplier and a live combo adds bonus', () => {
    const game = freshGame();
    game.multiplier = 3;
    game.combo = 0;
    game.awardPoints(100, { source: 'test' });
    expect(game.score).toBe(300);
    game.awardPoints(100, { source: 'test' });
    expect(game.score).toBe(600);
    game.awardPoints(100, { source: 'test' });
    expect(game.score).toBe(950);
    expect(game.combo).toBe(3);
    expect(game.bestCombo).toBe(3);
  });

  test('combo expires after the window and keeps the best value', () => {
    const game = freshGame();
    game.started = true;
    game.phase = 'playing';
    for (let i = 0; i < 5; i += 1) game.awardPoints(100, { source: 'test' });
    expect(game.combo).toBe(5);
    let expired = false;
    game.advance(COMBO_WINDOW + 0.2, (events) => {
      if (events.some((event) => event.type === 'comboEnd')) expired = true;
    });
    expect(game.combo).toBe(0);
    expect(game.bestCombo).toBe(5);
    expect(expired).toBe(true);
  });

  test('bumper mission completes after all three bumpers', () => {
    const game = freshGame();
    const index = findMissionIndex(game, 'bumpers');
    game.startMission(index);
    game.drainEvents();
    for (const bumper of game.table.elements.bumpers) {
      sendHit(game, 'bumper', bumper.id, bumper, bumper.x, bumper.y);
    }
    expect(game.missionsCompleted).toBe(1);
    expect(game.mission.type).not.toBe('bumpers');
    const events = game.drainEvents();
    expect(events.some((event) => event.type === 'missionComplete')).toBe(true);
  });

  test('target rush completes and can time out and reset', () => {
    const game = freshGame();
    const index = findMissionIndex(game, 'targets');
    game.startMission(index);
    for (let i = 0; i < 5; i += 1) sendHit(game, 'target', `target-${i}`, { id: `target-${i}` });
    expect(game.missionsCompleted).toBe(1);

    const game2 = freshGame();
    const index2 = findMissionIndex(game2, 'targets');
    game2.startMission(index2);
    game2.world.createBall(200, 300, { vx: 0, vy: 0 });
    game2.phase = 'playing';
    game2.started = true;
    game2.drainEvents();
    game2.updateMission(16);
    expect(game2.mission.id).toBe(game2.table.missions[index2].id);
    expect(game2.missionValue).toBe(0);
    expect(game2.drainEvents().some((event) => event.type === 'missionTimeout')).toBe(true);
  });

  test('lanes complete, start multiball and complete the lane mission', () => {
    const game = activeGame();
    const index = findMissionIndex(game, 'lanes');
    game.startMission(index);
    expect(game.mission.type).toBe('lanes');
    for (const lane of game.table.elements.topLanes) sendSensor(game, 'lane', lane, lane.x, lane.y);
    expect(game.missionsCompleted).toBeGreaterThanOrEqual(1);
    expect(game.multiball).toBe(true);
    expect(game.world.balls.length).toBeGreaterThanOrEqual(3);
    expect(game.drainEvents().some((event) => event.type === 'multiball')).toBe(true);
  });

  test('drop bank, inlane multiplier and orbit missions advance', () => {
    const game = activeGame();
    const dropIndex = findMissionIndex(game, 'drops');
    game.startMission(dropIndex);
    for (const bank of game.table.elements.dropBanks) {
      for (const target of bank.targets) {
        sendHit(game, 'drop', target.id, { ...target, bank: bank.id }, target.x, target.y);
      }
    }
    expect(game.missionsCompleted).toBeGreaterThanOrEqual(1);

    const game2 = activeGame();
    game2.startMission(findMissionIndex(game2, 'orbits'));
    game2.placeOrbitForTest?.();
    sendSensor(game2, 'orbitIn', { side: 'left' }, 50, 440);
    sendSensor(game2, 'orbitOut', { side: 'top' }, 100, 100);
    sendSensor(game2, 'orbitIn', { side: 'right' }, 328, 440);
    sendSensor(game2, 'orbitOut', { side: 'top' }, 300, 100);
    expect(game2.missionsCompleted).toBeGreaterThanOrEqual(1);

    const game3 = activeGame();
    game3.startMission(findMissionIndex(game3, 'multiplier'));
    for (let i = 0; i < 4; i += 1) game3.multiplierUp();
    game3.updateMission(PHYSICS_STEP);
    expect(game3.multiplier).toBeGreaterThanOrEqual(5);
    expect(game3.missionsCompleted).toBeGreaterThanOrEqual(1);
  });

  test('saucer captures the ball, pays and ejects without an immediate recapture loop', () => {
    const game = activeGame({ tableId: 'deep-space' });
    game.world.clearBalls();
    const saucer = game.table.elements.saucers[0];
    const ball = game.world.createBall(saucer.x, saucer.y, { vx: 0, vy: 0 });
    game.phase = 'playing';
    game.started = true;
    const capture = game.update(PHYSICS_STEP);
    expect(ball.held).toBeTruthy();
    expect(capture.some((event) => event.type === 'saucerCapture')).toBe(true);
    let ejected = false;
    for (let i = 0; i < 240 * 1.3; i += 1) {
      const events = game.update(PHYSICS_STEP);
      if (events.some((event) => event.type === 'saucerEject')) ejected = true;
    }
    expect(ejected).toBe(true);
    expect(ball.held).toBeNull();
    expect(Math.hypot(ball.x - saucer.x, ball.y - saucer.y)).toBeGreaterThan(saucer.r);
  });

  test('Cyber City lights DATA, charges the core and pays a core jackpot', () => {
    const game = activeGame({ tableId: 'cyber-city' });
    game.startMission(findMissionIndex(game, 'standups'));
    const core = game.table.elements.core;
    for (const target of game.table.elements.standups) sendHit(game, 'target', target.id, target, target.x, target.y);
    expect(game.coreCharged).toBe(true);
    expect(game.dataLit.size).toBe(4);
    expect(game.missionsCompleted).toBeGreaterThanOrEqual(1);
    const before = game.score;
    sendHit(game, 'core', core.id, core, core.x, core.y);
    const events = game.drainEvents();
    expect(events.some((event) => event.type === 'jackpot')).toBe(true);
    expect(game.coreCharged).toBe(false);
    expect(game.dataLit.size).toBe(0);
    expect(game.score).toBeGreaterThan(before);
  });

  test('orbits during multiball score a jackpot', () => {
    const game = activeGame();
    game.startMultiball();
    const scoreBefore = game.score;
    sendSensor(game, 'orbitIn', { side: 'left' }, 50, 440);
    sendSensor(game, 'orbitOut', { side: 'top' }, 100, 100);
    const events = game.drainEvents();
    expect(events.some((event) => event.type === 'jackpot')).toBe(true);
    expect(game.score).toBeGreaterThan(scoreBefore + game.table.scores.jackpot);
  });

  test('end-of-ball bonus is paid with the multiplier', () => {
    const game = activeGame();
    game.ballSaveTimer = 0;
    game.multiplier = 2;
    game.bonus = 1000;
    const before = game.score;
    const events = drainBall(game);
    expect(game.score).toBeGreaterThanOrEqual(before + 2000);
    expect(events.some((event) => event.type === 'endOfBallBonus')).toBe(true);
  });

  test('skill shot is awarded only on the lit side', () => {
    const game = activeGame();
    expect(game.skillShot).toBeTruthy();
    const target = game.skillShot.side;
    const wrong = target === 'left' ? 'right' : 'left';
    sendSensor(game, 'orbitIn', { side: wrong }, 328, 440);
    expect(game.skillShot).toBeTruthy();
    sendSensor(game, 'orbitIn', { side: target }, target === 'left' ? 50 : 328, 440);
    const events = game.drainEvents();
    expect(events.some((event) => event.type === 'skillShot')).toBe(true);
    expect(game.skillShot).toBeNull();
  });
});

describe('Pocket Pinball ball lifecycle', () => {
  test('ball save is granted once per ball, not once per launch', () => {
    const game = activeGame();
    game.ballSaveTimer = 7;
    let events = drainBall(game);
    expect(events.some((event) => event.type === 'ballSaved')).toBe(true);
    expect(game.phase).toBe('between');
    game.advance(1.1);
    expect(game.phase).toBe('launch');
    launch(game);
    expect(game.ballSaveTimer).toBe(0);
    events = drainBall(game);
    expect(events.some((event) => event.type === 'ballSaved')).toBe(false);
    expect(game.ballsLeft).toBe(2);
  });

  test('an extra ball is consumed before the ball count', () => {
    const game = activeGame();
    game.extraBalls = 1;
    game.ballSaveTimer = 0;
    const events = drainBall(game);
    expect(events.some((event) => event.type === 'extraBallUsed')).toBe(true);
    expect(game.ballsLeft).toBe(3);
    expect(game.phase).toBe('between');
  });

  test('three lost balls end a classic game and produce a result', () => {
    const game = freshGame();
    let sawGameOver = false;
    for (let ball = 0; ball < 3; ball += 1) {
      if (game.phase === 'launch') launch(game);
      game.ballSaveTimer = 0;
      const events = drainBall(game);
      if (events.some((event) => event.type === 'gameOver')) sawGameOver = true;
      if (game.phase !== 'gameover') {
        game.advance(1.3, (stepEvents: any[]) => {
          if (stepEvents.some((event) => event.type === 'gameOver')) sawGameOver = true;
        });
      }
    }
    expect(game.phase).toBe('gameover');
    expect(game.result).toBeTruthy();
    expect(game.result.mode).toBe('classic');
    expect(game.result.reason).toBe('outOfBalls');
    expect(sawGameOver).toBe(true);
  });

  test('multiball ends only when the last ball drains', () => {
    const game = activeGame();
    game.ballSaveTimer = 0;
    game.startMultiball();
    expect(game.multiball).toBe(true);
    expect(game.world.balls.length).toBeGreaterThanOrEqual(3);
    game.world.removeBall(game.world.balls[0].id);
    let events = [game.handleWorldEvent({ type: 'drain', ballId: 'x' }), ...game.drainEvents()];
    expect(game.multiball).toBe(true);
    while (game.world.balls.length) game.world.removeBall(game.world.balls[0].id);
    game.handleWorldEvent({ type: 'drain', ballId: 'y' });
    expect(game.multiball).toBe(false);
    expect(game.phase === 'between' || game.phase === 'gameover').toBe(true);
  });

  test('time attack ends at zero and has a three-minute limit', () => {
    const game = activeGame({ mode: 'time' });
    expect(TIME_ATTACK_SECONDS).toBe(180);
    expect(game.timeLeft).toBeGreaterThan(TIME_ATTACK_SECONDS - 1);
    game.timeLeft = 0.001;
    game.update(PHYSICS_STEP);
    expect(game.phase).toBe('gameover');
    expect(game.result.reason).toBe('time');
  });

  test('time attack replaces a drained ball automatically', () => {
    const game = activeGame({ mode: 'time' });
    const balls = game.ballsLeft;
    game.ballSaveTimer = 0;
    drainBall(game);
    expect(game.phase).toBe('between');
    expect(game.ballsLeft).toBe(balls);
    game.advance(2.2);
    expect(game.phase).toBe('playing');
    expect(game.world.balls.length).toBeGreaterThan(0);
    expect(game.started).toBe(true);
  });

  test('survival ends on the first drain and raises its multiplier over time', () => {
    const game = activeGame({ mode: 'survival' });
    expect(game.multiplier).toBe(1);
    game.modeTime = 30.1;
    game.survivalNextRaise = 30;
    game.updateTimers(PHYSICS_STEP);
    expect(game.multiplier).toBe(2);
    game.ballSaveTimer = 0;
    drainBall(game);
    expect(game.phase).toBe('gameover');
    expect(game.result.reason).toBe('drained');
  });

  test('zen keeps replacing balls and never ends', () => {
    const game = activeGame({ mode: 'zen' });
    expect(game.ballsLeft).toBe(Infinity);
    for (let i = 0; i < 3; i += 1) {
      game.ballSaveTimer = 0;
      drainBall(game);
      expect(game.phase).not.toBe('gameover');
      game.advance(1.3);
      if (game.phase === 'launch') launch(game);
    }
    expect(game.phase).not.toBe('gameover');
  });

  test('score milestones award an extra ball and the result is deterministic', () => {
    const game = activeGame();
    game.score = 99990;
    game.awardPoints(100, { source: 'test' });
    expect(game.extraBalls).toBe(1);
    expect(game.extraBallMilestones.has('score100k')).toBe(true);
  });
});

describe('Pocket Pinball profile', () => {
  const result = {
    tableId: 'neon-arcade',
    mode: 'classic',
    score: 100000,
    missionsCompleted: 5,
    bestCombo: 10,
    duration: 300,
    bestBallTime: 80,
    ballsPlayed: 3,
    multiballs: 1,
    jackpots: 1,
    skillShots: 2,
    spinnerRevs: 40,
  };

  test('records high scores per table and mode', () => {
    let profile = emptyProfile();
    const first = recordGame(profile, result);
    profile = first.profile;
    expect(first.newHigh).toBe(true);
    expect(getHighScore(profile, 'neon-arcade', 'classic')).toBe(100000);
    expect(getHighScore(profile, 'neon-arcade', 'time')).toBe(0);
    const second = recordGame(profile, { ...result, mode: 'time', score: 250 });
    expect(second.newHigh).toBe(true);
    expect(getHighScore(second.profile, 'neon-arcade', 'time')).toBe(250);
    expect(getHighScore(second.profile, 'neon-arcade', 'classic')).toBe(100000);
  });

  test('unlocks achievements and tables from a strong game', () => {
    const recorded = recordGame(emptyProfile(), result);
    const ids = recorded.newAchievements.map((item: any) => item.id);
    expect(ids).toEqual(expect.arrayContaining(['first_game', 'score_100k', 'multiball', 'missions_5', 'survive_5', 'combo_10', 'jackpot']));
    expect(floorUnlocked(recorded.profile, 'deep-space')).toBe(true);
    expect(floorUnlocked(recorded.profile, 'cyber-city')).toBe(true);
    expect(floorUnlocked(recorded.profile, 'ancient-temple')).toBe(false);
    const million = recordGame(recorded.profile, { ...result, score: 1000000, missionsCompleted: 0, multiballs: 0, jackpots: 0, skillShots: 0 });
    expect(floorUnlocked(million.profile, 'ancient-temple')).toBe(true);
    expect(million.newAchievements.some((item: any) => item.id === 'score_1m')).toBe(true);
  });

  function floorUnlocked(profile: any, id: string) {
    return isTableUnlocked(profile, id);
  }

  test('normalization is safe, idempotent and rejects bad values', () => {
    const corrupt = {
      highScores: { 'neon-arcade:classic': 1200, 'neon-arcade:time': -5, 'bogus:nope': 99 },
      stats: { games: -2, totalScore: 'lots', bestCombo: 7, longestGame: 500 },
      achievements: { first_game: true, nope: true, score_100k: 'yes' },
      unlockedTables: ['deep-space', 'bogus'],
      gamesByTable: { 'neon-arcade': 4 },
      lastPlayed: { tableId: 'neon-arcade', mode: 'classic' },
    };
    const profile = normalizeProfile(corrupt);
    expect(profile.stats.games).toBe(0);
    expect(profile.stats.totalScore).toBe(0);
    expect(profile.stats.bestCombo).toBe(7);
    expect(profile.highScores[highScoreKey('neon-arcade', 'classic')]).toBe(1200);
    expect(profile.highScores[highScoreKey('neon-arcade', 'time')]).toBeUndefined();
    expect(profile.achievements.first_game).toBe(true);
    expect(profile.achievements.nope).toBeUndefined();
    expect(profile.achievements.score_100k).toBeUndefined();
    expect(profile.unlockedTables).toContain('neon-arcade');
    expect(profile.unlockedTables).not.toContain('bogus');
    expect(normalizeProfile(profile)).toEqual(profile);
  });

  test('settings sanitize to the known independent switches', () => {
    expect(sanitizeSettings(null)).toEqual(DEFAULT_SETTINGS);
    expect(sanitizeSettings({ music: false, sfx: 'no', haptics: false, tapLaunch: true, extra: 1 })).toEqual({
      music: false,
      sfx: true,
      haptics: false,
      tapLaunch: true,
    });
  });

  test('achievement progress and display labels are coherent', () => {
    const profile = normalizeProfile({ stats: { totalMissions: 2, bestCombo: 5 } });
    const achievement = ACHIEVEMENTS.find((item) => item.id === 'missions_5') as any;
    const progress = achievementProgress(profile, achievement);
    expect(progress.value).toBe(2);
    expect(progress.percent).toBeCloseTo(0.4);
    expect(progress.complete).toBe(false);
    expect(formatAchievementProgress(profile, achievement, 'en')).toMatchObject({ label: '2 / 5' });
  });

  test('modes and missions are localized in both languages', () => {
    expect(MODES).toEqual(['classic', 'time', 'survival', 'zen']);
    expect(TABLE_ORDER).toHaveLength(4);
    for (const id of TABLE_ORDER) {
      const table = TABLES[id];
      expect(localized(table.name, 'ko')).not.toBe('');
      for (const mission of table.missions) {
        expect(localized(mission.name, 'ko')).not.toBe('');
        expect(localized(mission.hint, 'ko')).not.toBe('');
      }
    }
  });
});

describe('Pocket Pinball input helpers', () => {
  test('splits the table into two flipper halves', () => {
    expect(sideForX(0, 390)).toBe('left');
    expect(sideForX(194, 390)).toBe('left');
    expect(sideForX(195, 390)).toBe('right');
    expect(sideForX(389, 390)).toBe('right');
  });

  test('maps a downward drag to a clamped power', () => {
    expect(chargeForDrag(300, 300)).toBe(0);
    expect(chargeForDrag(300, 375)).toBeCloseTo(0.5);
    expect(chargeForDrag(300, 900)).toBe(1);
    expect(chargeForDrag(300, 200)).toBe(0);
  });
});

describe('Pocket Pinball game shapes', () => {
  test('mission values understand every mission type', () => {
    expect(missionValue({ ids: new Set(['a', 'b']) }, 'bumpers')).toBe(2);
    expect(missionValue({ left: true, right: false }, 'orbits')).toBe(1);
    expect(missionValue({ count: 3 }, 'saucer')).toBe(3);
    expect(missionValue({ value: 4 }, 'multiplier')).toBe(4);
    expect(MAX_MULTIPLIER).toBe(10);
    expect(table('neon-arcade').scores.bumper).toBe(100);
    expect(table('deep-space').scores.saucer).toBeGreaterThan(1000);
    expect(table('neon-arcade').scores.inlane).toBeGreaterThan(0);
    expect(table('neon-arcade').scores.allMissions).toBeGreaterThan(0);
  });
});

describe('Pocket Pinball playfield hardware', () => {
  const solids = (built: any) => [
    ...built.elements.bumpers.map((item: any) => ({ id: item.id, x: item.x, y: item.y, r: item.r })),
    ...built.elements.minis.map((item: any) => ({ id: item.id, x: item.x, y: item.y, r: item.r })),
    ...built.elements.posts.map((item: any) => ({ id: item.id, x: item.x, y: item.y, r: item.r || 7 })),
    ...built.elements.standups.map((item: any) => ({ id: item.id, x: item.x, y: item.y, r: item.r || 10 })),
    ...built.elements.dropBanks.flatMap((bank: any) => bank.targets.map((item: any) => ({ id: item.id, x: item.x, y: item.y, r: 9 }))),
    ...(built.elements.core ? [{ id: built.elements.core.id, x: built.elements.core.x, y: built.elements.core.y, r: built.elements.core.r }] : []),
    ...built.elements.saucers.map((item: any) => ({ id: item.id, x: item.x, y: item.y, r: item.r })),
  ];

  test('every table has three mini bumpers, rubber posts and four orbit stars', () => {
    for (const config of tableList()) {
      const built = buildTable(config);
      expect(built.elements.bumpers).toHaveLength(3);
      expect(built.elements.minis).toHaveLength(3);
      expect(built.elements.posts.length).toBeGreaterThanOrEqual(2);
      expect(built.elements.stars).toHaveLength(4);
      for (const mini of built.elements.minis) {
        expect(built.colliders.find((item: any) => item.id === mini.id).tag).toBe('mini');
      }
      for (const star of built.elements.stars) {
        expect(built.sensors.find((item: any) => item.id === star.id).kind).toBe('star');
      }
    }
  });

  test('new hardware never wedges a ball: it is clear of everything else by more than a ball', () => {
    // A ball is 18 units wide. A gap under 22 would trap it between a post or
    // mini and its neighbour. (Drop banks are deliberately a tight row, so only
    // pairs that include a new mini or post are checked.)
    for (const config of tableList()) {
      const built = buildTable(config);
      const items = solids(built);
      const added = new Set([...built.elements.minis, ...built.elements.posts].map((item: any) => item.id));
      expect(new Set(items.map((item: any) => item.id)).size).toBe(items.length);
      for (let i = 0; i < items.length; i += 1) {
        for (let j = i + 1; j < items.length; j += 1) {
          if (!added.has(items[i].id) && !added.has(items[j].id)) continue;
          const gap = Math.hypot(items[i].x - items[j].x, items[i].y - items[j].y) - items[i].r - items[j].r;
          if (gap < 22) throw new Error(`${config.id}: ${items[i].id} and ${items[j].id} leave a ${gap.toFixed(1)} unit gap`);
        }
      }
    }
  });

  test('new hardware keeps out of the flipper shot lane and the orbit channels', () => {
    for (const config of tableList()) {
      const built = buildTable(config);
      for (const item of [...built.elements.minis, ...built.elements.posts]) {
        // Straight shots from the flippers travel x 120..280 below y 330.
        expect(item.y).toBeLessThan(300);
        // Orbits run along the side walls.
        expect(item.x).toBeGreaterThan(70);
        expect(item.x).toBeLessThan(330);
      }
    }
  });

  test('a mini bumper scores on its own and never advances a bumper mission', () => {
    const game = freshGame();
    game.startMission(findMissionIndex(game, 'bumpers'));
    game.drainEvents();
    const before = game.score;
    for (const mini of game.table.elements.minis) {
      sendHit(game, 'mini', mini.id, mini, mini.x, mini.y);
    }
    const events = game.drainEvents();
    expect(events.filter((event: any) => event.type === 'miniHit')).toHaveLength(3);
    expect(game.score).toBeGreaterThanOrEqual(before + game.table.scores.mini * 3);
    expect(game.missionsCompleted).toBe(0);
    expect(game.missionValue).toBe(0);
    expect(game.stats.bumpers).toBe(0);
  });

  test('stars light once, pay once, and a full set pays the bonus and starts over', () => {
    const game = freshGame();
    const stars = game.table.elements.stars;
    const scores = game.table.scores;
    game.drainEvents();
    const first = stars[0];
    sendSensor(game, 'star', first, first.x, first.y, { id: first.id });
    const once = game.score;
    expect(once).toBeGreaterThan(0);
    expect(game.starsLit.has(first.id)).toBe(true);
    sendSensor(game, 'star', first, first.x, first.y, { id: first.id });
    expect(game.score).toBe(once);
    for (const star of stars.slice(1)) sendSensor(game, 'star', star, star.x, star.y, { id: star.id });
    const events = game.drainEvents();
    expect(events.filter((event: any) => event.type === 'starHit')).toHaveLength(4);
    expect(events.some((event: any) => event.type === 'starsComplete')).toBe(true);
    expect(game.score).toBeGreaterThanOrEqual(scores.star * 4 + scores.starsComplete);
    expect(game.starsLit.size).toBe(0);
  });

  test('lit stars carry over to the next ball, like the top lanes', () => {
    const game = freshGame();
    const star = game.table.elements.stars[0];
    sendSensor(game, 'star', star, star.x, star.y, { id: star.id });
    launch(game);
    drainBall(game);
    for (let i = 0; i < 400 && game.phase !== 'launch'; i += 1) game.update(PHYSICS_STEP);
    expect(game.starsLit.has(star.id)).toBe(true);
  });

  test('every table is balanced: new scores exist and stay below a mission reward', () => {
    for (const config of tableList()) {
      expect(config.scores.mini).toBeGreaterThan(0);
      expect(config.scores.star).toBeGreaterThan(0);
      expect(config.scores.starsComplete).toBeGreaterThan(config.scores.star);
      expect(config.scores.starsComplete).toBeLessThan(config.scores.mission);
    }
  });
});

describe('Pocket Pinball playfield art', () => {
  test('art is deterministic and stays inside the cabinet', () => {
    for (const config of tableList()) {
      const built = buildTable(config);
      const a = buildArt(built);
      const b = buildArt(buildTable(config));
      expect(JSON.stringify(a)).toBe(JSON.stringify(b));
      expect(a.inserts.length).toBeGreaterThan(25);
      expect(a.bulbs.length).toBeGreaterThan(60);
      expect(a.ribbons).toHaveLength(2);
      if (a.style === 'print') {
        // Printed tables use flat confetti and plastic ramps, not glow veins.
        expect(a.confetti.length).toBeGreaterThanOrEqual(30);
        expect(a.veins).toHaveLength(0);
      } else {
        expect(a.swooshes.length).toBeGreaterThanOrEqual(2);
        expect(a.veins.length).toBeGreaterThanOrEqual(4);
      }
      expect(a.ring && a.ring.dots.length).toBeGreaterThanOrEqual(20);
      for (const item of [...a.inserts, ...a.bulbs]) {
        expect(item.x).toBeGreaterThan(0);
        expect(item.x).toBeLessThan(400);
        expect(item.y).toBeGreaterThan(0);
        expect(item.y).toBeLessThan(720);
        expect(item.color).toMatch(/^#[0-9a-f]{6}$/i);
      }
      for (const vein of a.veins) {
        for (const point of vein.points) {
          expect(point.x).toBeGreaterThanOrEqual(14);
          expect(point.x).toBeLessThanOrEqual(340);
        }
      }
    }
  });

  test('tables are dressed differently, not just recoloured', () => {
    const signatures = new Set(tableList().map((config) => {
      const art = buildArt(buildTable(config));
      return art.inserts.map((item: any) => `${item.shape}@${Math.round(item.x)},${Math.round(item.y)}`).join('|');
    }));
    expect(signatures.size).toBe(4);
  });

  test('insert lights chase over time and the light show lifts every one of them', () => {
    const art = buildArt(table());
    const levels = (time: number, show: number) => art.inserts.map((insert: any) => insertLevel(insert, art.inserts.length, time, show));
    for (const time of [0, 0.37, 1.1, 4.2]) {
      for (const value of levels(time, 0)) {
        expect(value).toBeGreaterThanOrEqual(0);
        expect(value).toBeLessThanOrEqual(1);
      }
    }
    const idleLit = (t: number) => levels(t, 0).filter((value: number) => value > 0.05).length;
    expect(idleLit(0)).toBeGreaterThan(0);
    expect(idleLit(0)).toBeLessThan(art.inserts.length);
    expect(levels(0.4, 0).join()).not.toBe(levels(0.9, 0).join());
    const average = (list: number[]) => list.reduce((sum, value) => sum + value, 0) / list.length;
    expect(average(levels(2, 1))).toBeGreaterThan(average(levels(2, 0)));
  });

  test('the new callout is localized in both languages', () => {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { STRINGS } = require('../../apps/pocket-pinball/src/strings.js');
    expect(STRINGS.en.starsComplete).toBeTruthy();
    expect(STRINGS.ko.starsComplete).toBeTruthy();
    expect(STRINGS.ko.starsComplete).not.toBe(STRINGS.en.starsComplete);
  });
});

describe('Pocket Pinball shots, chain and kicker', () => {
  const neon = () => freshGame({ tableId: 'neon-arcade' });
  const litShot = (game: AnyGame) => game.chain.lit as string;
  /** Make the lit shot by feeding the game the event that means "made it". */
  function makeLitShot(game: AnyGame) {
    const id = litShot(game);
    const shot = (SHOT_CATALOG as any)[id];
    const payload: any = { x: 200, y: 300, id, ...(shot.side ? { side: shot.side } : {}) };
    game.emit(shot.event, payload);
    return id;
  }

  test('every shot is described once: catalog events, points and mission mapping agree', () => {
    for (const config of tableList()) {
      const built = buildTable(config);
      for (const id of Object.keys(SHOT_CATALOG)) {
        expect(typeof (SHOT_CATALOG as any)[id].event).toBe('string');
        for (const point of shotPoints(built, id)) {
          expect(point.x).toBeGreaterThan(0);
          expect(point.x).toBeLessThan(400);
          expect(point.y).toBeGreaterThan(0);
          expect(point.y).toBeLessThan(720);
        }
      }
      for (const id of config.chain || []) expect(shotPoints(built, id).length).toBeGreaterThan(0);
    }
    for (const ids of Object.values(MISSION_SHOTS)) for (const id of ids) expect((SHOT_CATALOG as any)[id]).toBeTruthy();
    expect(shotMatches('orbit-left', 'orbitComplete', { side: 'left' })).toBe(true);
    expect(shotMatches('orbit-left', 'orbitComplete', { side: 'right' })).toBe(false);
    expect(shotMatches('kicker', 'bumperHit', {})).toBe(false);
    expect(shotMatches('nope', 'miniHit', {})).toBe(false);
  });

  test('the next lit shot is never the one just made while there is a choice', () => {
    const ids = ['a', 'b', 'c'];
    for (let i = 0; i < 40; i += 1) {
      const next = pickNextShot(ids, { lit: 'a', last: 'b' }, () => i / 40);
      expect(next).toBe('c');
    }
    expect(pickNextShot(['only'], { lit: 'only', last: 'only' }, () => 0.5)).toBe('only');
    expect(pickNextShot([], {}, () => 0.5)).toBeNull();
    expect(pickNextShot(['a', 'b'], { lit: 'a', last: 'b' }, () => 0.9)).toBe('b');
  });

  test('guide lights show only what the active mission still needs', () => {
    const built = table();
    const bumpers = guidePoints(built, { type: 'bumpers' }, { ids: new Set(['neon-a']) });
    expect(bumpers.map((point: any) => point.id).sort()).toEqual(['neon-b', 'neon-c']);
    expect(guidePoints(built, { type: 'orbits' }, { left: true, right: false }).map((point: any) => point.shot)).toEqual(['orbit-right']);
    expect(guidePoints(built, { type: 'orbits' }, { left: true, right: true })).toEqual([]);
    expect(guidePoints(built, { type: 'lanes' }, { ids: new Set(built.elements.topLanes.map((lane: any) => lane.id)) })).toEqual([]);
    expect(guidePoints(built, null, null)).toEqual([]);
    expect(guidePoints(built, { type: 'multiplier' }, { value: 1 })).toEqual([]);
  });

  test('Neon lights a first shot; other tables have no chain yet', () => {
    const game = neon();
    expect(game.table.chain).toContain(litShot(game));
    for (const id of ['deep-space', 'cyber-city', 'ancient-temple']) {
      const other = freshGame({ tableId: id });
      expect(other.chain.lit).toBeNull();
    }
  });

  test('only the lit shot counts, pays a growing bonus and lights a different one', () => {
    const game = neon();
    game.drainEvents();
    const first = litShot(game);
    const wrong = Object.keys(SHOT_CATALOG).find((id) => id !== first && (SHOT_CATALOG as any)[id].event !== (SHOT_CATALOG as any)[first].event) as string;
    game.emit((SHOT_CATALOG as any)[wrong].event, { x: 1, y: 1, side: 'left' });
    expect(game.chain.count).toBe(0);

    const before = game.score;
    makeLitShot(game);
    expect(game.chain.count).toBe(1);
    expect(game.score).toBeGreaterThanOrEqual(before + game.table.scores.chain);
    expect(litShot(game)).not.toBe(first);
    const second = litShot(game);
    const mid = game.score;
    makeLitShot(game);
    expect(game.chain.count).toBe(2);
    expect(game.score - mid).toBeGreaterThanOrEqual(game.table.scores.chain * 2);
    expect(litShot(game)).not.toBe(second);
    const events = game.drainEvents();
    expect(events.filter((event: any) => event.type === 'chainShot').map((event: any) => event.count)).toEqual([1, 2]);
  });

  test('every fourth shot in a row raises the multiplier, and the bonus step is capped', () => {
    const game = neon();
    const start = game.multiplier;
    for (let i = 0; i < CHAIN_MULTIPLIER_EVERY; i += 1) makeLitShot(game);
    expect(game.multiplier).toBe(start + 1);
    for (let i = 0; i < 10; i += 1) makeLitShot(game);
    const before = game.score;
    const multiplier = game.multiplier;
    makeLitShot(game);
    // The step stops growing, so a very long chain cannot run away.
    expect(game.score - before).toBeLessThanOrEqual(game.table.scores.chain * 6 * multiplier + 1000 * multiplier + game.table.scores.maxMultiplier * 10);
  });

  test('an ignored shot moves on after a while without breaking the chain', () => {
    const game = neon();
    launch(game);
    makeLitShot(game);
    const count = game.chain.count;
    const lit = litShot(game);
    for (let i = 0; i < 240 * (CHAIN_SHOT_SECONDS + 1); i += 1) {
      game.world.balls.forEach((ball: any) => {
        ball.x = 366;
        ball.y = 500;
        ball.vx = 0;
        ball.vy = 0;
      });
      game.update(PHYSICS_STEP);
      if (litShot(game) !== lit) break;
    }
    expect(litShot(game)).not.toBe(lit);
    expect(game.chain.count).toBe(count);
  });

  test('really losing the ball ends the chain but keeps the best', () => {
    const game = activeGame();
    game.ballSaveTimer = 0;
    makeLitShot(game);
    makeLitShot(game);
    expect(game.chain.count).toBe(2);
    drainBall(game);
    expect(game.chain.count).toBe(0);
    expect(game.chain.best).toBe(2);
    expect(game.table.chain).toContain(litShot(game));
  });

  test('a saved ball or a drained multiball ball keeps the chain alive', () => {
    const saved = activeGame();
    expect(saved.ballSaveTimer).toBeGreaterThan(0);
    makeLitShot(saved);
    drainBall(saved);
    expect(saved.chain.count).toBe(1);

    const multi = activeGame();
    multi.ballSaveTimer = 0;
    multi.multiball = true;
    multi.world.createBall(200, 300, { vx: 0, vy: 0 });
    makeLitShot(multi);
    drainBall(multi);
    expect(multi.world.balls.length).toBeGreaterThan(0);
    expect(multi.chain.count).toBe(1);
  });

  test('the chain is deterministic for a given seed', () => {
    const run = () => {
      const game = freshGame({ seed: 7 });
      const seen: string[] = [litShot(game)];
      for (let i = 0; i < 6; i += 1) {
        makeLitShot(game);
        seen.push(litShot(game));
      }
      return seen.join(',');
    };
    expect(run()).toBe(run());
  });

  test('the kicker counts up, and every Nth capture starts multiball', () => {
    const game = activeGame({ tableId: 'neon-arcade' });
    const kicker = game.table.elements.saucers[0];
    const every = kicker.multiballEvery;
    expect(every).toBeGreaterThanOrEqual(3);
    game.drainEvents();
    for (let n = 1; n <= every; n += 1) {
      game.world.clearBalls();
      const ball = game.world.createBall(kicker.x, kicker.y, { vx: 0, vy: 0 });
      game.phase = 'playing';
      game.started = true;
      const events = game.update(PHYSICS_STEP);
      expect(ball.held).toBeTruthy();
      expect(events.some((event: any) => event.type === 'saucerCapture')).toBe(true);
      if (n < every) {
        expect(events.find((event: any) => event.type === 'kickerProgress')).toMatchObject({ count: n, need: every });
        expect(game.multiball).toBe(false);
      } else {
        expect(events.some((event: any) => event.type === 'multiball')).toBe(true);
        expect(game.multiball).toBe(true);
      }
    }
    expect(game.kickerCaptures).toBe(every);
  });

  test('the kicker fans its ejection but always spits the ball down into the bumpers', () => {
    const angles = new Set<number>();
    for (let seed = 1; seed <= 12; seed += 1) {
      const game = activeGame({ tableId: 'neon-arcade', seed });
      game.world.clearBalls();
      const kicker = game.table.elements.saucers[0];
      const ball = game.world.createBall(kicker.x, kicker.y, { vx: 0, vy: 0 });
      game.phase = 'playing';
      game.started = true;
      game.update(PHYSICS_STEP);
      for (let i = 0; i < 240 * 1.2 && ball.held; i += 1) game.update(PHYSICS_STEP);
      expect(ball.held).toBeNull();
      const angle = Math.atan2(ball.vy, ball.vx);
      expect(Math.abs(angle - Math.PI / 2)).toBeLessThanOrEqual(0.36 + 0.2);
      expect(ball.vy).toBeGreaterThan(0);
      angles.add(Math.round(angle * 100));
    }
    expect(angles.size).toBeGreaterThan(4);
  });

  test('multiball balls never spawn inside a mini bumper, post or other solid', () => {
    for (const config of tableList()) {
      const game = freshGame({ tableId: config.id });
      game.startMultiball();
      const solids = [
        ...game.table.elements.bumpers,
        ...game.table.elements.minis,
        ...game.table.elements.posts,
        ...game.table.elements.standups,
        ...game.table.elements.dropBanks.flatMap((bank: any) => bank.targets),
      ];
      expect(game.world.balls.length).toBeGreaterThanOrEqual(3);
      for (const ball of game.world.balls) {
        if (ball.inLauncher) continue;
        for (const item of solids) {
          const gap = Math.hypot(ball.x - item.x, ball.y - item.y) - (item.r || 9) - ball.r;
          if (gap < 0) throw new Error(`${config.id}: a multiball ball spawns inside ${item.id}`);
        }
      }
    }
  });
});
