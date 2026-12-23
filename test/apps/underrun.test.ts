import { createRng } from '../../apps/underrun/src/random.js';
import {
  COLOR_CPU,
  COLOR_PLAYER,
  COLOR_SENTRY,
  COLOR_WALL,
  LEVEL_HEIGHT,
  LEVEL_WIDTH,
  colorKeyAt,
  decodeLevel,
  levelSeed,
} from '../../apps/underrun/src/levels.js';
import {
  aimAngleFromMouse,
  aimAngleFromStick,
  aimAngleFromViewMouse,
  canvasCssSize,
  clampMove,
  formatScore,
  formatTime,
  keyboardMove,
  playerAimAnchor,
  playerSpriteForAngle,
  pointerToCanvas,
  projectToCanvas,
  shiftYFor,
  stickVector,
  viewportFor,
} from '../../apps/underrun/src/controls.js';
import {
  PROFILE_KEY,
  defaultProfile,
  recordFinish,
  recordSector,
  runScore,
  sanitizeProfile,
} from '../../apps/underrun/src/profile.js';
import { Simulation } from '../../apps/underrun/src/simulation.js';
import { STRINGS } from '../../apps/underrun/src/strings.js';

function emptyMap() {
  return new Uint8Array(LEVEL_WIDTH * LEVEL_HEIGHT * 4);
}

function paint(map, x, y, kind) {
  const offset = (x + y * LEVEL_WIDTH) * 4;
  const colors = {
    player: [0, 0xf0, 0],
    cpu: [0, 0, 0xf0],
    sentry: [0xf0, 0, 0],
    wall: [0x80, 0x80, 0x80],
    floor: [0x20, 0x20, 0x30],
  };
  const [r, g, b] = colors[kind];
  map[offset] = r;
  map[offset + 1] = g;
  map[offset + 2] = b;
  map[offset + 3] = 255;
}

function makeMap(cells = []) {
  const map = emptyMap();
  paint(map, 2, 2, 'player');
  for (const [x, y, kind] of cells) paint(map, x, y, kind);
  return map;
}

function stubRenderer() {
  return {
    beginGeometry: jest.fn(),
    pushFloor: jest.fn(),
    pushBlock: jest.fn(),
    commitGeometry: jest.fn(),
    beginFrame: jest.fn(),
    endFrame: jest.fn(),
    pushSprite: jest.fn(),
    pushLight: jest.fn(),
  };
}

function makeSim(cells = [], { levelId = 1, keep = [] } = {}) {
  const renderer = stubRenderer();
  const audio = { play: jest.fn() };
  const events = [];
  const sim = new Simulation({ renderer, audio, onEvent: (event) => events.push(event) });
  sim.loadLevel(levelId, makeMap(cells), { intro: false });
  sim.entities = sim.entities.filter(
    (entity) => entity === sim.player || keep.includes(entity.constructor.name),
  );
  return { sim, renderer, audio, events };
}

function tick(sim, input, seconds, dt = 1 / 60) {
  const count = Math.max(1, Math.round(seconds / dt));
  for (let i = 0; i < count; i += 1) sim.update(dt, input);
}

const MOVE_RIGHT = { move: { x: 1, z: 0 }, aimAngle: 0, shoot: false };
const SHOOT_RIGHT = { move: { x: 0, z: 0 }, aimAngle: 0, shoot: true };

describe('Underrun RNG and level decoding', () => {
  test('reproduces the original deterministic random sequence', () => {
    const rng = createRng(levelSeed(1));
    expect(Array.from({ length: 6 }, () => rng.int(0, 100))).toEqual([0, 7, 55, 69, 95, 71]);
    rng.reseed(42);
    expect(Array.from({ length: 4 }, () => Number(rng.float().toFixed(6)))).toEqual([
      0.287284, 0.005206, 0.728958, 0.325665,
    ]);
    const again = createRng(levelSeed(1));
    const first = createRng(levelSeed(1));
    expect(Array.from({ length: 20 }, () => again.int(0, 1000))).toEqual(
      Array.from({ length: 20 }, () => first.int(0, 1000)),
    );
  });

  test('stays within bounds and picks array values', () => {
    const rng = createRng(7);
    const values = [5, 10, 15];
    for (let i = 0; i < 500; i += 1) {
      const value = rng.int(3, 9);
      expect(value).toBeGreaterThanOrEqual(3);
      expect(value).toBeLessThanOrEqual(9);
      expect(values).toContain(rng.pick(values));
      expect(rng.float()).toBeGreaterThanOrEqual(0);
      expect(rng.float()).toBeLessThan(1);
    }
  });

  test('maps 12-bit colour keys from the top nibble of each channel', () => {
    const pixels = new Uint8Array([0x80, 0x80, 0x80, 255, 0, 0, 0xf0, 255, 0xf0, 0, 0, 255]);
    expect(colorKeyAt(pixels, 0)).toBe(COLOR_WALL);
    expect(colorKeyAt(pixels, 1)).toBe(COLOR_CPU);
    expect(colorKeyAt(pixels, 2)).toBe(COLOR_SENTRY);
  });

  test('decodes terrain, geometry and ordered spawns like the original loader', () => {
    const map = makeMap([
      [1, 1, 'wall'],
      [3, 2, 'floor'],
      [4, 2, 'cpu'],
      [5, 2, 'sentry'],
    ]);
    const first = decodeLevel(map, 1, createRng(levelSeed(1)));
    const second = decodeLevel(map, 1, createRng(levelSeed(1)));
    expect(first).toEqual(second);
    expect(first.cpusTotal).toBe(1);
    expect(first.tiles[2 + 2 * LEVEL_WIDTH]).toBeLessThanOrEqual(7);
    expect(first.tiles[4 + 2 * LEVEL_WIDTH]).toBe(8);
    expect(first.geometry.some((part) => part.kind === 'block')).toBe(true);
    expect(first.geometry.some((part) => part.kind === 'floor' && part.x === 4 * 8)).toBe(true);
    const spawnPoints = first.spawns.map((spawn) => `${spawn.type}@${spawn.x},${spawn.z}`);
    expect(spawnPoints).toEqual(expect.arrayContaining([
      'player@16,16',
      'cpu@32,16',
      'sentry@40,16',
    ]));
    expect(() => decodeLevel(new Uint8Array(4), 1, createRng(1))).toThrow(/64x64/);
  });
});

describe('Underrun controls and formatting', () => {
  test('turns a thumb offset into a dead-zoned analog vector', () => {
    expect(stickVector(0, 0, 40)).toMatchObject({ x: 0, y: 0, active: false, strength: 0 });
    expect(stickVector(5, 5, 40).active).toBe(false);
    const full = stickVector(40, 0, 40);
    expect(full.active).toBe(true);
    expect(full.x).toBeCloseTo(1, 5);
    expect(full.y).toBeCloseTo(0, 5);
    const diagonal = stickVector(40, 40, 40);
    expect(diagonal.active).toBe(true);
    expect(Math.hypot(diagonal.x, diagonal.y)).toBeCloseTo(1, 5);
    expect(diagonal.x).toBeCloseTo(Math.SQRT1_2, 4);
    expect(stickVector(10, 0, 0).active).toBe(false);
  });

  test('normalises keyboard movement and diagonal speed', () => {
    expect(keyboardMove(new Set(['ArrowRight']))).toEqual({ x: 1, z: 0 });
    const upLeft = keyboardMove(new Set(['KeyA', 'KeyW']));
    expect(upLeft.x).toBeCloseTo(-Math.SQRT1_2, 5);
    expect(upLeft.z).toBeCloseTo(-Math.SQRT1_2, 5);
    const diagonal = keyboardMove(new Set(['ArrowRight', 'ArrowDown']));
    expect(Math.hypot(diagonal.x, diagonal.z)).toBeCloseTo(1, 5);
    expect(keyboardMove(new Set(['KeyA', 'KeyD']))).toEqual({ x: 0, z: 0 });
    expect(clampMove(1, 0)).toEqual({ x: 1, z: 0 });
    const clamped = clampMove(2, 2);
    expect(Math.hypot(clamped.x, clamped.z)).toBeCloseTo(1, 5);
  });

  test('keeps 16:9 return values, follows box aspect and caps very tall portrait buffers', () => {
    const landscape = { width: 320, height: 180, scaleX: 0.977, scaleY: 1.303, shiftY: 0 };
    expect(viewportFor(1280, 720)).toEqual(landscape);
    expect(viewportFor(844, 390)).toEqual(landscape);
    expect(viewportFor(667, 375)).toEqual(landscape);

    const square = viewportFor(400, 400);
    expect(square).toMatchObject({ width: 320, height: 320, scaleX: 0.977 });
    expect(square.scaleY).toBeCloseTo((1.303 * 180) / 320, 10);
    expect(square.shiftY).toBeCloseTo(1 - square.scaleY, 10);

    const cases = [
      [574, 512, 320, 285],
      [318, 645, 240, 487],
      [375, 400, 240, 256],
      [390, 580, 240, 357],
      [320, 420, 240, 315],
      [375, 800, 240, 512],
    ];
    for (const [cssWidth, cssHeight, expectedWidth, expectedHeight] of cases) {
      const view = viewportFor(cssWidth, cssHeight);
      expect(view.width).toBe(expectedWidth);
      expect(view.height).toBe(expectedHeight);
      expect(view.scaleX).toBeCloseTo((0.977 * 320) / expectedWidth, 10);
      expect(view.scaleY).toBeCloseTo((1.303 * 180) / expectedHeight, 10);
      expect(view.shiftY).toBeGreaterThanOrEqual(0);
    }

    const letterbox = viewportFor(300, 700);
    expect(letterbox).toMatchObject({ width: 240, height: 512 });
    const fitted = canvasCssSize(300, 700, letterbox);
    expect(fitted.width).toBe(300);
    expect(fitted.height).toBeCloseTo((300 * 512) / 240, 8);
    expect(fitted.height).toBeLessThan(700);
    expect((fitted.width / fitted.height) / (letterbox.width / letterbox.height)).toBeCloseTo(1, 8);

    const wideFit = canvasCssSize(667, 375, landscape);
    expect(wideFit.height).toBe(375);
    expect(wideFit.width).toBeCloseTo((375 * 16) / 9, 8);
    expect(wideFit.width).toBeLessThanOrEqual(667);
  });

  test('computes lens shift only when the horizon would show below the HUD', () => {
    expect(viewportFor(1280, 720, 90, 720).shiftY).toBe(0);
    expect(shiftYFor(1.303, 120, 500)).toBe(0);
    expect(shiftYFor(0.6, 0, 400)).toBeCloseTo(0.4, 10);
    expect(shiftYFor(0.6, 100, 1000)).toBeCloseTo(0.2, 10);
    expect(shiftYFor(0.6, 300, 1000)).toBe(0);

    const tall = viewportFor(390, 844, 80, 832);
    expect(tall.shiftY).toBeGreaterThan(0);
    expect(tall.shiftY).toBeCloseTo(1 - tall.scaleY - (2 * 80) / 832, 10);
    const roomy = viewportFor(1280, 720, 80, 720);
    expect(roomy.shiftY).toBe(0);
  });

  test('converts pointers into the current portrait viewport and aims from the projected player position', () => {
    const portrait = viewportFor(364, 593, 90, 591);
    expect(portrait.shiftY).toBeGreaterThan(0);
    const rect = { left: 10, top: 20, width: 364, height: 593 };
    expect(pointerToCanvas(10 + 182, 20 + 296.5, rect, portrait)).toEqual({
      x: portrait.width / 2,
      y: portrait.height / 2,
    });
    expect(pointerToCanvas(-500, 9999, rect, portrait)).toEqual({ x: 0, y: portrait.height });
    expect(pointerToCanvas(10 + 364, 20, rect, portrait)).toEqual({ x: portrait.width, y: 0 });

    const playerX = 16;
    const playerZ = 16;
    const cameraX = -playerX;
    const cameraZ = -playerZ;
    const anchor = playerAimAnchor(playerX, 0, playerZ, cameraX, 0, cameraZ, portrait);
    const projected = projectToCanvas(playerX + 2, 0, playerZ, cameraX, 0, cameraZ, portrait);
    expect(anchor.x).toBeCloseTo(projected.x, 8);
    expect(anchor.y).toBeCloseTo(projected.y, 8);
    const unshifted = projectToCanvas(playerX + 2, 0, playerZ, cameraX, 0, cameraZ, { ...portrait, shiftY: 0 });
    expect(unshifted.y - anchor.y).toBeCloseTo((portrait.shiftY * portrait.height) / 2, 8);
    expect(anchor.y / portrait.height).toBeGreaterThan(0.45);
    expect(anchor.y / portrait.height).toBeLessThan(0.65);

    for (const angle of [-Math.PI / 2, -Math.PI / 4, 0, Math.PI / 3, Math.PI]) {
      const mouseX = anchor.x + Math.cos(angle) * 70;
      const mouseY = anchor.y + Math.sin(angle) * 70;
      const aimed = aimAngleFromViewMouse(mouseX, mouseY, playerX, 0, playerZ, cameraX, 0, cameraZ, portrait);
      const errorDegrees = Math.abs(((aimed - angle) * 180) / Math.PI) % 360;
      expect(Math.min(errorDegrees, 360 - errorDegrees)).toBeLessThan(1);
    }

    const landscape = viewportFor(1280, 720);
    for (const [mouseX, mouseY] of [[210, 70], [250, 160], [30, 40]]) {
      expect(aimAngleFromViewMouse(mouseX, mouseY, playerX, 0, playerZ, cameraX, 0, cameraZ, landscape))
        .toBeCloseTo(aimAngleFromMouse(mouseX, mouseY, playerX, cameraX), 12);
    }
  });

  test('matches the original 320x180 aim anchor within half a pixel in landscape', () => {
    const playerX = 16;
    const playerZ = 16;
    const landscape = viewportFor(1280, 720);
    const projected = projectToCanvas(playerX + 2, 0, playerZ, -playerX, 0, -playerZ, landscape);
    const original = { x: playerX + 6 + -playerX + 160, y: -34 + 180 * 0.8 };
    expect(Math.abs(projected.x - original.x)).toBeLessThan(0.5);
    expect(Math.abs(projected.y - original.y)).toBeLessThan(0.5);
    expect(Math.hypot(projected.x - original.x, projected.y - original.y)).toBeLessThan(0.5);
  });

  test('aims with the original screen anchor and right stick vectors', () => {
    const anchorX = 16 + 6 - 16 + 160;
    expect(aimAngleFromMouse(anchorX + 50, 110, 16, -16)).toBeCloseTo(0, 5);
    expect(aimAngleFromMouse(anchorX + 50, 60, 16, -16)).toBeCloseTo(-Math.PI / 4, 5);
    expect(aimAngleFromStick({ active: true, x: 0, y: -1 })).toBeCloseTo(-Math.PI / 2, 5);
    expect(aimAngleFromStick({ active: false, x: 0, y: 0 })).toBeNull();
    expect(playerSpriteForAngle(0)).toBe(20);
    for (const angle of [-Math.PI, -Math.PI / 2, 0, Math.PI / 2, Math.PI]) {
      const sprite = playerSpriteForAngle(angle);
      expect(Number.isInteger(sprite)).toBe(true);
      expect(sprite).toBeGreaterThanOrEqual(18);
      expect(sprite).toBeLessThanOrEqual(25);
    }
  });

  test('formats scores, times and canvas pointers', () => {
    expect(formatTime(0)).toBe('0:00');
    expect(formatTime(83000)).toBe('1:23');
    expect(formatTime(3599999)).toBe('59:59');
    expect(formatTime(3600000)).toBe('60:00');
    expect(formatTime(-500)).toBe('0:00');
    expect(formatScore(1450)).toBe('001450');
    expect(formatScore(-3)).toBe('000000');
    expect(formatScore(1234567)).toBe('1234567');
    const point = pointerToCanvas(250, 190, { left: 10, top: 10, width: 640, height: 360 });
    expect(point.x).toBeCloseTo(120, 5);
    expect(point.y).toBeCloseTo(90, 5);
    expect(pointerToCanvas(-100, 9999, { left: 0, top: 0, width: 320, height: 180 })).toEqual({ x: 0, y: 180 });
  });
});

describe('Underrun profile and records', () => {
  test('sanitises saved data and defaults to a fresh profile', () => {
    expect(sanitizeProfile(null)).toEqual(defaultProfile());
    expect(PROFILE_KEY).toBe('underrun-profile');
    expect(sanitizeProfile({
      bestScore: '1450',
      bestTimeMs: 83000.4,
      runs: -2,
      checkpoint: 9,
      checkpointRun: { sectorsCleared: 1, systemsRebooted: 9, kills: 4, pickups: -1, elapsedMs: 12000.6 },
      sound: 'quiet',
      extra: true,
    })).toEqual({
      bestScore: 1450,
      bestTimeMs: 83000,
      runs: 0,
      checkpoint: 1,
      checkpointRun: { sectorsCleared: 1, systemsRebooted: 9, kills: 4, pickups: 0, elapsedMs: 12001 },
      sound: true,
    });
    expect(sanitizeProfile({ checkpoint: 3, sound: false })).toMatchObject({ checkpoint: 3, sound: false });
  });

  test('saves checkpoints with run totals and updates campaign records', () => {
    let profile = defaultProfile();
    profile = recordSector(profile, 2, { sectorsCleared: 1, systemsRebooted: 9, kills: 7, pickups: 2, elapsedMs: 42000 });
    expect(profile.checkpoint).toBe(2);
    expect(profile.checkpointRun).toEqual({
      sectorsCleared: 1,
      systemsRebooted: 9,
      kills: 7,
      pickups: 2,
      elapsedMs: 42000,
    });
    profile = recordSector(profile, 99);
    expect(profile.checkpoint).toBe(3);
    expect(profile.checkpointRun.systemsRebooted).toBe(9);
    profile = recordSector(profile, 0, {});
    expect(profile.checkpoint).toBe(1);
    expect(profile.checkpointRun).toEqual({
      sectorsCleared: 0,
      systemsRebooted: 0,
      kills: 0,
      pickups: 0,
      elapsedMs: 0,
    });

    profile = recordSector(profile, 3, { sectorsCleared: 2, systemsRebooted: 15, kills: 10, pickups: 3, elapsedMs: 83000 });
    const finished = recordFinish(profile, { score: 1450, timeMs: 83000 });
    expect(finished).toMatchObject({
      bestScore: 1450,
      bestTimeMs: 83000,
      runs: 1,
      checkpoint: 1,
      checkpointRun: { sectorsCleared: 0, systemsRebooted: 0, kills: 0, pickups: 0, elapsedMs: 0 },
    });

    const slower = recordFinish(finished, { score: 900, timeMs: 95000 });
    expect(slower).toMatchObject({ bestScore: 1450, bestTimeMs: 83000, runs: 2 });

    const faster = recordFinish(slower, { score: 2200, timeMs: 62000 });
    expect(faster).toMatchObject({ bestScore: 2200, bestTimeMs: 62000, runs: 3 });
  });

  test('computes the run score', () => {
    expect(runScore()).toBe(0);
    expect(runScore({ sectorsCleared: 2, systemsRebooted: 9, kills: 7, pickups: 2 })).toBe(
      2 * 500 + 9 * 100 + 7 * 10 + 2 * 5,
    );
  });
});

describe('Underrun simulation', () => {
  test('loads the level, builds geometry and renders through the renderer', () => {
    const { sim, renderer } = makeSim([[5, 2, 'wall'], [3, 2, 'cpu']], { keep: ['CpuEntity'] });
    expect(renderer.beginGeometry).toHaveBeenCalledTimes(1);
    expect(renderer.pushFloor).toHaveBeenCalled();
    expect(renderer.pushBlock).toHaveBeenCalled();
    expect(renderer.commitGeometry).toHaveBeenCalledTimes(1);
    expect(sim.cpusTotal).toBe(1);
    expect(sim.camera.x).toBe(-16);
    expect(sim.camera.y).toBeCloseTo(0, 5);
    expect(sim.camera.z).toBe(-16);

    sim.render(0.016);
    expect(renderer.beginFrame).toHaveBeenCalledWith(-16, -16);
    expect(renderer.pushSprite).toHaveBeenCalled();
    expect(renderer.pushLight).toHaveBeenCalled();
    expect(renderer.endFrame).toHaveBeenCalledWith(-16, -10, -46);
  });

  test('moves with analog input, slows against the original friction and stops at walls', () => {
    const open = makeSim();
    tick(open.sim, MOVE_RIGHT, 1);
    const openX = open.sim.player.x;
    expect(openX).toBeGreaterThan(35);
    expect(openX).toBeLessThan(38);
    expect(open.sim.player.z).toBe(16);

    const blocked = makeSim([[5, 2, 'wall']]);
    tick(blocked.sim, MOVE_RIGHT, 2);
    expect(blocked.sim.player.x).toBeGreaterThan(33);
    expect(blocked.sim.player.x).toBeLessThan(34);
    expect(blocked.sim.player.vx).toBe(0);

    tick(blocked.sim, { move: { x: -1, z: 0 }, aimAngle: 0, shoot: false }, 0.5);
    expect(blocked.sim.player.x).toBeLessThan(33);
  });

  test('rotates and fires plasma while the trigger is held', () => {
    const { sim, audio } = makeSim();
    tick(sim, SHOOT_RIGHT, 0.25);
    const shots = sim.entities.filter((entity) => entity.constructor.name === 'PlayerPlasmaEntity');
    expect(shots.length).toBeGreaterThanOrEqual(2);
    expect(audio.play).toHaveBeenCalledWith('shoot');
    expect(shots[0].x).toBeGreaterThan(sim.player.x - 1);
    expect(sim.player.sprite).toBe(playerSpriteForAngle(0));

    const before = sim.entities.length;
    tick(sim, { move: { x: 0, z: 0 }, aimAngle: Math.PI / 2, shoot: true }, 0.12);
    expect(sim.entities.length).toBeGreaterThanOrEqual(before);
    expect(sim.player.sprite).toBe(playerSpriteForAngle(Math.PI / 2));
  });

  test('damages sentries with player plasma and kills a spider', () => {
    const { sim, audio, events } = makeSim([[5, 2, 'sentry']], { keep: ['SentryEntity'] });
    const sentry = sim.entities.find((entity) => entity.constructor.name === 'SentryEntity');
    expect(sentry.health).toBe(20);
    tick(sim, SHOOT_RIGHT, 0.6);
    expect(sentry.health).toBeLessThan(20);
    expect(audio.play).toHaveBeenCalledWith('hit');

    const hunt = makeSim();
    hunt.sim.spawnFromDescriptor({ type: 'spider', x: 36, z: 16 });
    tick(hunt.sim, SHOOT_RIGHT, 1.5);
    expect(hunt.events.some((event) => event.type === 'kill' && event.kind === 'spider')).toBe(true);
    expect(hunt.audio.play).toHaveBeenCalledWith('explode');
  });

  test('reboots a system core on contact, then clears the sector when the last core is online', () => {
    const { sim, events, audio } = makeSim([[4, 2, 'cpu']], { keep: ['CpuEntity'] });
    expect(sim.remainingSystems()).toBe(1);
    expect(sim.phase).toBe('playing');
    tick(sim, MOVE_RIGHT, 1.5);
    expect(sim.cpusRebooted).toBe(1);
    expect(sim.phase).toBe('cleared');
    expect(sim.remainingSystems()).toBe(0);
    expect(events.map((event) => event.type)).toEqual(['reboot', 'levelCleared']);
    expect(events[0]).toMatchObject({ done: 1, total: 1, remaining: 0 });
    expect(events[1]).toMatchObject({ final: false });
    expect(audio.play).toHaveBeenCalledWith('beep');

    const x = sim.player.x;
    tick(sim, MOVE_RIGHT, 0.5);
    expect(sim.player.x).toBe(x);

    const multi = makeSim([[4, 2, 'cpu'], [4, 4, 'cpu']], { keep: ['CpuEntity'] });
    expect(multi.sim.cpusTotal).toBe(2);
    expect(multi.sim.rebootRemainingSystems()).toBe(2);
    expect(multi.sim.cpusRebooted).toBe(2);
    expect(multi.sim.phase).toBe('cleared');
    expect(multi.events.filter((event) => event.type === 'reboot')).toHaveLength(2);
    expect(multi.events.at(-1)).toMatchObject({ type: 'levelCleared' });
  });

  test('heals once per repair cell and caps hull at five', () => {
    const { sim, events, audio } = makeSim();
    tick(sim, { move: { x: 0, z: 0 } }, 1 / 60);
    sim.player.receiveDamage(sim.player, 1);
    expect(sim.player.health).toBe(4);
    expect(events.some((event) => event.type === 'damage')).toBe(true);

    sim.spawnFromDescriptor({ type: 'health', x: sim.player.x + 4, z: sim.player.z });
    tick(sim, { move: { x: 0, z: 0 } }, 1 / 60);
    expect(sim.player.health).toBe(5);
    expect(events.filter((event) => event.type === 'pickup')).toHaveLength(1);
    expect(audio.play).toHaveBeenCalledWith('pickup');

    sim.spawnFromDescriptor({ type: 'health', x: sim.player.x + 4, z: sim.player.z });
    tick(sim, { move: { x: 0, z: 0 } }, 1 / 60);
    expect(sim.player.health).toBe(5);
    expect(events.filter((event) => event.type === 'pickup')).toHaveLength(2);
  });

  test('grants brief damage invulnerability and emits playerDied at zero hull', () => {
    const { sim, events } = makeSim();
    tick(sim, { move: { x: 0, z: 0 } }, 1 / 60);
    sim.player.receiveDamage(sim.player, 1);
    sim.player.receiveDamage(sim.player, 1);
    expect(sim.player.health).toBe(4);
    expect(events.filter((event) => event.type === 'damage')).toHaveLength(1);

    tick(sim, { move: { x: 0, z: 0 } }, 2.1);
    sim.player.receiveDamage(sim.player, 4);
    expect(sim.player.health).toBe(0);
    expect(sim.player.dead).toBe(true);
    expect(sim.phase).toBe('dying');
    expect(events.some((event) => event.type === 'playerDied')).toBe(true);

    const before = { x: sim.player.x, z: sim.player.z };
    tick(sim, MOVE_RIGHT, 0.5);
    expect({ x: sim.player.x, z: sim.player.z }).toEqual(before);
  });
});

describe('Underrun strings', () => {
  test('English and Korean share every key and placeholder', () => {
    const en = STRINGS.en;
    const ko = STRINGS.ko;
    expect(Object.keys(ko).sort()).toEqual(Object.keys(en).sort());
    for (const key of Object.keys(en)) {
      expect(typeof en[key]).toBe('string');
      expect(en[key].length).toBeGreaterThan(0);
      expect(ko[key].length).toBeGreaterThan(0);
      const placeholders = (text) => [...text.matchAll(/\{(\w+)\}/g)].map((match) => match[1]).sort();
      expect(placeholders(ko[key])).toEqual(placeholders(en[key]));
    }
  });
});
