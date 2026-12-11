import {
  AMBIENT,
  CATEGORY_MATERIALS,
  EMPTY,
  FIRE,
  GLASS,
  ICE,
  LAVA,
  MATERIALS,
  MATERIAL_BY_KEY,
  MATERIAL_COUNT,
  OIL,
  PLANT,
  SAND,
  SEED,
  STEAM,
  STONE,
  WATER,
  WOOD,
  isFluid,
} from '../../apps/pocket-sandbox/src/sim/materials.js';
import { createWorld } from '../../apps/pocket-sandbox/src/sim/world.js';
import { analyzeCircuit, CHALLENGES, createSession, evaluateChallenge } from '../../apps/pocket-sandbox/src/sim/challenges.js';
import { EXPERIMENTS, applyExperiment, buildExperiment } from '../../apps/pocket-sandbox/src/sim/experiments.js';
import {
  base64ToBytes,
  bytesToBase64,
  decodeRle,
  deserializeWorld,
  encodeRle,
  serializeWorld,
  validateWorldData,
} from '../../apps/pocket-sandbox/src/sim/serialize.js';
import {
  createHistory,
  floodFill,
  forEachLineCell,
  forEachShapeCell,
  paintBrush,
  pickMaterial,
} from '../../apps/pocket-sandbox/src/sim/tools.js';
import {
  chooseSimulationSize,
  needsResize,
  pointToCell,
} from '../../apps/pocket-sandbox/src/sim/layout.js';
import {
  MODES,
  PALETTE,
  densityColor,
  paintGlow,
  paintWorld,
  temperatureColor,
} from '../../apps/pocket-sandbox/src/sim/render.js';
import { STRINGS } from '../../apps/pocket-sandbox/src/strings.js';
import { seedForName } from '../../apps/pocket-sandbox/src/sim/materials.js';

const small = (width = 24, height = 24, seed = 7) => createWorld({ width, height, seed });
const count = (world: any, id: number) => world.counts()[id];
const materialAt = (world: any, x: number, y: number) => world.mat[y * world.width + x];

describe('Pocket Sandbox materials', () => {
  test('the registry contains every required material', () => {
    const required = [
      'wall', 'stone', 'wood', 'metal', 'glass', 'sand', 'dirt', 'salt', 'snow', 'coal',
      'water', 'oil', 'lava', 'acid', 'steam', 'smoke', 'gas', 'fire', 'electricity', 'heat',
      'cold', 'seed', 'plant', 'fungus', 'explosive', 'void', 'ice', 'charcoal',
    ];
    for (const key of required) expect(MATERIAL_BY_KEY[key]).toBeDefined();
    expect(MATERIALS.length).toBe(30);
    expect(MATERIAL_COUNT).toBe(30);
    expect(MATERIALS[GLASS].generated).toBe(true);
    expect(MATERIALS[ICE].generated).toBe(true);
    expect(MATERIALS[EMPTY].hidden).toBe(true);
  });

  test('the material array is indexed by its own ids', () => {
    MATERIALS.forEach((entry, index) => {
      expect(entry.id).toBe(index);
      expect(entry.key).toBeTruthy();
      expect(entry.base).toHaveLength(3);
      expect(entry.shine).toHaveLength(3);
    });
    expect(MATERIAL_BY_KEY[MATERIALS[MATERIALS.length - 1].key]).toBe(MATERIALS.length - 1);
  });

  test('category ids are valid and do not repeat within one category', () => {
    for (const category of Object.keys(CATEGORY_MATERIALS)) {
      const ids = CATEGORY_MATERIALS[category];
      if (!ids.length) continue;
      expect(new Set(ids).size).toBe(ids.length);
      for (const id of ids) expect(MATERIALS[id]).toBeDefined();
    }
    expect(isFluid(WATER)).toBe(true);
    expect(isFluid(SAND)).toBe(false);
  });

  test('English and Korean copy covers every material and challenge', () => {
    for (const locale of ['en', 'ko']) {
      const table = STRINGS[locale];
      for (const material of MATERIALS) {
        if (material.hidden) continue;
        expect(table[`mat.${material.key}.name`]).toBeTruthy();
        expect(table[`mat.${material.key}.desc`]).toBeTruthy();
      }
      for (const challenge of CHALLENGES) {
        expect(table[challenge.titleKey]).toBeTruthy();
        expect(table[challenge.descKey]).toBeTruthy();
        expect(table[challenge.targetKey]).toBeTruthy();
      }
      for (const experiment of EXPERIMENTS) {
        expect(table[experiment.titleKey]).toBeTruthy();
        expect(table[experiment.descKey]).toBeTruthy();
      }
    }
  });
});

describe('Pocket Sandbox simulation', () => {
  test('the same seed and the same input produce the same world', () => {
    const a = small(20, 20, 1234);
    const b = small(20, 20, 1234);
    for (const world of [a, b]) {
      paintBrush(world, 10, 4, SAND, 4);
      paintBrush(world, 6, 3, WATER, 5);
      paintBrush(world, 15, 5, FIRE, 3);
    }
    for (let i = 0; i < 50; i += 1) {
      a.step();
      b.step();
    }
    expect(Array.from(a.mat)).toEqual(Array.from(b.mat));
    expect(Array.from(a.temp)).toEqual(Array.from(b.temp));
    expect(Array.from(a.life)).toEqual(Array.from(b.life));
    expect(a.rng.state()).toBe(b.rng.state());
  });

  test('sand falls and settles, water flows, gas rises', () => {
    const world = small(30, 30, 1);
    world.place(5, 2, SAND);
    world.place(12, 20, WATER);
    world.place(20, 25, STEAM);
    const startSandY = 2;
    const startSteamY = 25;
    for (let i = 0; i < 80; i += 1) world.step();
    let sandY = -1;
    let steamY = -1;
    for (let i = 0; i < world.mat.length; i += 1) {
      if (world.mat[i] === SAND) sandY = Math.max(sandY, (i / world.width) | 0);
      if (world.mat[i] === STEAM) steamY = steamY < 0 ? (i / world.width) | 0 : Math.min(steamY, (i / world.width) | 0);
    }
    expect(sandY).toBeGreaterThan(startSandY);
    expect(steamY).toBeLessThan(startSteamY);
    expect(count(world, WATER) + count(world, STEAM)).toBeGreaterThan(0);
  });

  test('water and lava make steam and stone', () => {
    const world = small(20, 20, 9);
    world.place(10, 10, WATER);
    world.place(11, 10, LAVA);
    world.step();
    expect(materialAt(world, 10, 10)).toBe(STEAM);
    expect(materialAt(world, 11, 10)).toBe(STONE);
    expect(world.events.evaporations).toBeGreaterThan(0);
    expect(world.events.stoneMade).toBeGreaterThan(0);
  });

  test('heat turns sand into glass and cold freezes water', () => {
    const world = small(24, 24, 12);
    for (let x = 0; x < world.width; x += 1) world.place(x, 12, STONE);
    world.place(5, 11, SAND);
    world.place(5, 10, MATERIAL_BY_KEY.heat);
    world.place(15, 17, STONE);
    world.place(15, 16, WATER);
    world.place(15, 15, MATERIAL_BY_KEY.cold);
    let glass = 0;
    let ice = 0;
    for (let i = 0; i < 260; i += 1) {
      world.step();
      glass += count(world, GLASS);
      ice += count(world, ICE);
      if (glass && ice) break;
    }
    expect(glass).toBeGreaterThan(0);
    expect(ice).toBeGreaterThan(0);
    expect(world.events.glassMade).toBeGreaterThan(0);
    expect(world.events.frozen).toBeGreaterThan(0);
  });

  test('fire ignites wood and leaves charcoal, ash or smoke', () => {
    const world = small(24, 24, 42);
    for (let x = 8; x < 16; x += 1) world.place(x, 12, WOOD);
    world.place(8, 11, FIRE);
    for (let i = 0; i < 220; i += 1) world.step();
    expect(world.events.ignitions).toBeGreaterThan(0);
    expect(world.events.extinguished + world.events.burnedOut + count(world, MATERIAL_BY_KEY.charcoal)).toBeGreaterThan(0);
    expect(count(world, WOOD)).toBeLessThan(8);
  });

  test('oil, gas, fungus and electrified water all react', () => {
    const oily = small(24, 24, 61);
    for (let x = 0; x < 24; x += 1) oily.place(x, 16, STONE);
    for (let x = 4; x < 20; x += 1) oily.place(x, 15, OIL);
    oily.place(6, 14, FIRE);
    for (let i = 0; i < 80; i += 1) oily.step();
    expect(oily.events.ignitions).toBeGreaterThan(0);
    expect(count(oily, OIL)).toBeLessThan(16);

    const gassy = small(20, 20, 62);
    for (let x = 7; x < 13; x += 1) gassy.place(x, 10, MATERIAL_BY_KEY.gas);
    gassy.place(6, 10, FIRE);
    for (let i = 0; i < 10; i += 1) gassy.step();
    expect(gassy.events.explosions).toBeGreaterThan(0);

    const mouldy = small(24, 12, 63);
    for (let x = 2; x < 22; x += 1) mouldy.place(x, 8, WOOD);
    mouldy.place(2, 7, MATERIAL_BY_KEY.fungus);
    for (let i = 0; i < 2400; i += 1) mouldy.step();
    expect(mouldy.events.fungusSpreads).toBeGreaterThan(0);
    expect(count(mouldy, MATERIAL_BY_KEY.fungus)).toBeGreaterThan(1);
    expect(count(mouldy, WOOD)).toBeLessThan(20);

    const wet = small(20, 20, 64);
    for (let x = 0; x < 20; x += 1) wet.place(x, 15, STONE);
    for (let x = 4; x < 16; x += 1) for (let y = 10; y < 15; y += 1) wet.place(x, y, WATER);
    wet.place(10, 9, MATERIAL_BY_KEY.electricity);
    for (let i = 0; i < 20; i += 1) wet.step();
    let chargedWater = 0;
    for (let i = 0; i < wet.mat.length; i += 1) if (wet.mat[i] === WATER && wet.charge[i] > 0) chargedWater += 1;
    expect(chargedWater).toBeGreaterThan(0);
  });

  test('salt melts ice; acid corrodes metal; void deletes material', () => {
    const world = small(30, 30, 77);
    world.place(4, 5, ICE);
    world.place(4, 4, MATERIAL_BY_KEY.salt);
    for (let x = 0; x < world.width; x += 1) world.place(x, 17, MATERIAL_BY_KEY.metal);
    world.place(15, 16, MATERIAL_BY_KEY.acid);
    world.place(25, 8, STONE);
    world.place(26, 8, MATERIAL_BY_KEY.void);
    let melted = false;
    let corroded = false;
    for (let i = 0; i < 160; i += 1) {
      world.step();
      if (world.events.melted > 0) melted = true;
      if (world.events.corrosion > 0) corroded = true;
    }
    expect(melted || world.events.frozen > 0).toBe(true);
    expect(corroded).toBe(true);
    expect(count(world, STONE)).toBe(0);
  });

  test('seeds sprout and plants grow near water and dirt', () => {
    const world = small(28, 28, 2024);
    for (let x = 6; x < 20; x += 1) world.place(x, 20, MATERIAL_BY_KEY.dirt);
    for (let x = 5; x < 21; x += 1) world.place(x, 22, WATER);
    for (let x = 8; x < 18; x += 2) {
      world.place(x, 19, SEED);
      world.place(x + 1, 19, MATERIAL_BY_KEY.dirt);
    }
    for (let i = 0; i < 700; i += 1) world.step();
    expect(world.events.seedsSprouted).toBeGreaterThan(0);
    expect(count(world, PLANT)).toBeGreaterThan(4);
  });

  test('electricity charges a metal path', () => {
    const world = small(32, 20, 8);
    for (let x = 4; x < 28; x += 1) world.place(x, 10, MATERIAL_BY_KEY.metal);
    world.place(4, 9, MATERIAL_BY_KEY.electricity);
    for (let i = 0; i < 50; i += 1) world.step();
    let charged = 0;
    for (let i = 0; i < world.mat.length; i += 1) if (world.charge[i] > 20) charged += 1;
    expect(charged).toBeGreaterThan(3);
    expect(analyzeCircuit(world).size).toBeGreaterThan(3);
  });

  test('a conductor network energizes all at once and paint energizes metal', () => {
    const world = small(80, 16, 6);
    for (let x = 2; x < 78; x += 1) world.place(x, 8, MATERIAL_BY_KEY.metal);
    world.energize(world.index(2, 8), 255);
    let charged = 0;
    for (let x = 2; x < 78; x += 1) if (world.charge[world.index(x, 8)] > 0) charged += 1;
    expect(charged).toBe(76);
    expect(analyzeCircuit(world).span).toBe(76);
    world.remove(world.index(40, 8));
    world.place(40, 8, MATERIAL_BY_KEY.metal);
    world.charge.fill(0);
    paintBrush(world, 40, 8, MATERIAL_BY_KEY.electricity, 1);
    expect(world.charge[world.index(40, 8)]).toBeGreaterThan(100);
    expect(materialAt(world, 40, 8)).toBe(MATERIAL_BY_KEY.metal);
  });

  test('explosives create a pressure blast', () => {
    const world = small(30, 30, 3);
    for (let x = 10; x < 18; x += 1) for (let y = 10; y < 18; y += 1) world.place(x, y, MATERIAL_BY_KEY.explosive);
    world.place(9, 14, FIRE);
    for (let i = 0; i < 20; i += 1) world.step();
    expect(world.events.explosions).toBeGreaterThan(0);
    expect(count(world, FIRE) + count(world, MATERIAL_BY_KEY.smoke)).toBeGreaterThan(0);
  });

  test('undo history is bounded and restores cells', () => {
    const world = small(20, 20, 5);
    const history = createHistory(3);
    for (let n = 0; n < 6; n += 1) {
      history.push(world);
      world.place(5 + n, 5, SAND);
    }
    expect(history.undoCount).toBe(3);
    expect(world.snapshot().mat.filter((v: number) => v === SAND).length).toBe(6);
    expect(history.undo(world)).toBe(true);
    expect(world.snapshot().mat.filter((v: number) => v === SAND).length).toBe(5);
    expect(history.redo(world)).toBe(true);
    expect(world.snapshot().mat.filter((v: number) => v === SAND).length).toBe(6);
  });
});

describe('Pocket Sandbox serialization', () => {
  test('base64 and RLE round-trip typed arrays', () => {
    const data = new Uint8Array([0, 0, 1, 1, 1, 255, 255, 0]);
    expect(Array.from(base64ToBytes(bytesToBase64(data)))).toEqual(Array.from(data));
    expect(Array.from(decodeRle(encodeRle(data), data.length))).toEqual(Array.from(data));
    expect(bytesToBase64(new Uint8Array())).toBe('');
  });

  test('a world survives JSON round-trip', () => {
    const world = small(18, 20, 99);
    world.place(4, 4, SAND);
    world.place(5, 4, WATER);
    world.place(6, 5, FIRE);
    world.temp[4 * world.width + 4] = 321;
    world.charge[5 * world.width + 4] = 140;
    const text = JSON.stringify(serializeWorld(world, { name: 'Test World' }));
    const restored = deserializeWorld(JSON.parse(text));
    expect(restored.width).toBe(world.width);
    expect(restored.height).toBe(world.height);
    expect(restored.tick).toBe(world.tick);
    expect(Array.from(restored.mat)).toEqual(Array.from(world.mat));
    expect(Array.from(restored.temp)).toEqual(Array.from(world.temp));
    expect(Array.from(restored.life)).toEqual(Array.from(world.life));
    expect(Array.from(restored.charge)).toEqual(Array.from(world.charge));
    expect(restored.events).toEqual(world.events);
  });

  test('invalid imports are rejected', () => {
    expect(() => validateWorldData(null)).toThrow();
    expect(() => validateWorldData({ format: 'other', version: 1, width: 10, height: 10 })).toThrow();
    expect(() => deserializeWorld({ format: 'pocket-sandbox-world', version: 1, width: 4, height: 4 })).toThrow();
    const base = serializeWorld(small(10, 10), {});
    base.cells.materials = { encoding: 'base64', data: 'not base64!' };
    expect(() => deserializeWorld(base)).toThrow();
  });

  test('resizing preserves the drawing with a centered fit', () => {
    const world = small(30, 50, 12);
    for (let x = 10; x < 20; x += 1) for (let y = 30; y < 40; y += 1) world.place(x, y, WOOD);
    const before = count(world, WOOD);
    world.resize(50, 30);
    expect(world.width).toBe(50);
    expect(world.height).toBe(30);
    expect(count(world, WOOD)).toBeGreaterThan(0);
    expect(count(world, WOOD)).toBeLessThanOrEqual(before);
    world.resize(60, 60);
    expect(world.width).toBe(60);
    expect(count(world, WOOD)).toBeGreaterThan(0);
  });

  test('serialization is deterministic and compact', () => {
    const world = small(60, 80, 44);
    for (let x = 0; x < 60; x += 1) for (let y = 40; y < 50; y += 1) world.place(x, y, SAND);
    const now = '2026-01-01T00:00:00.000Z';
    const one = JSON.stringify(serializeWorld(world, { name: 'A', savedAt: now }));
    const two = JSON.stringify(serializeWorld(world, { name: 'A', savedAt: now }));
    expect(one).toBe(two);
    expect(one.length).toBeLessThan(500_000);
  });
});

describe('Pocket Sandbox tools and scenes', () => {
  test('line and brush painting are stable', () => {
    const world = small(20, 20, 1);
    paintBrush(world, 10, 10, SAND, 3);
    expect(count(world, SAND)).toBeGreaterThan(1);
    forEachLineCell(0, 0, 5, 5, (x: number, y: number) => world.place(x, y, WATER));
    expect(count(world, WATER)).toBe(6);
    let cells = 0;
    forEachShapeCell('circle', { x: 5, y: 5 }, { x: 12, y: 12 }, 1, () => {
      cells += 1;
    });
    expect(cells).toBeGreaterThan(10);
    expect(pickMaterial(world, 0, 0, 1)).toBe(WATER);
  });

  test('flood fill is bounded and stops at walls', () => {
    const world = small(20, 20, 1);
    for (let x = 4; x <= 15; x += 1) {
      world.place(x, 4, MATERIAL_BY_KEY.wall);
      world.place(x, 15, MATERIAL_BY_KEY.wall);
    }
    for (let y = 5; y < 15; y += 1) {
      world.place(4, y, MATERIAL_BY_KEY.wall);
      world.place(15, y, MATERIAL_BY_KEY.wall);
    }
    expect(floodFill(world, 10, 10, SAND)).toBe(100);
    expect(count(world, SAND)).toBe(100);
  });

  test('all eight experiments build valid, different worlds', () => {
    expect(EXPERIMENTS.length).toBeGreaterThanOrEqual(8);
    const signatures = new Set();
    for (const experiment of EXPERIMENTS) {
      const world = buildExperiment(experiment.id, { width: 120, height: 90 });
      expect(world.width).toBe(120);
      expect(world.height).toBe(90);
      expect(world.occupied()).toBeGreaterThan(40);
      signatures.add(Array.from(world.mat).join(','));
    }
    expect(signatures.size).toBe(EXPERIMENTS.length);
  });

  test('challenge sessions track progress and completion', () => {
    const world = small(40, 40, 10);
    for (let x = 2; x < 20; x += 1) for (let y = 20; y < 22; y += 1) world.place(x, y, MATERIAL_BY_KEY.dirt);
    for (let x = 2; x < 20; x += 1) world.place(x, 22, WATER);
    for (let x = 3; x < 20; x += 4) world.place(x, 19, SEED);
    const grow = createSession('grow', world);
    for (let i = 0; i < 1200; i += 1) world.step();
    const result = evaluateChallenge('grow', world, grow);
    expect(result.progress).toBeGreaterThanOrEqual(0);
    expect(result.progress).toBeLessThanOrEqual(1);
    expect(grow.baseline.plants).toBe(0);
  });

  test('village and firebreak challenges have sensible end states', () => {
    const village = small(20, 20, 4);
    for (let x = 2; x < 12; x += 1) village.place(x, 10, WOOD);
    const villageSession = createSession('village', village);
    for (let x = 2; x < 7; x += 1) village.remove(village.index(x, 10));
    village.tick = villageSession.startTick + 1800;
    const villageResult = evaluateChallenge('village', village, villageSession);
    expect(villageResult.failed).toBe(true);

    const forest = small(24, 24, 5);
    for (let x = 2; x < 22; x += 1) {
      forest.place(x, 8, PLANT);
      forest.place(x, 9, PLANT);
    }
    const fireSession = createSession('firebreak', forest);
    for (let x = 2; x < 17; x += 1) forest.remove(forest.index(x, 8));
    forest.tick = fireSession.startTick + 181;
    const fireResult = evaluateChallenge('firebreak', forest, fireSession);
    expect(fireResult.complete).toBe(true);
  });

  test('circuit challenge recognizes a charged bridge', () => {
    const world = small(40, 20, 2);
    for (let x = 2; x < 38; x += 1) world.place(x, 10, MATERIAL_BY_KEY.metal);
    for (let x = 2; x < 38; x += 1) world.charge[10 * world.width + x] = 220;
    const network = analyzeCircuit(world);
    expect(network.size).toBeGreaterThan(30);
    expect(network.span).toBeGreaterThan(30);
    const session = createSession('circuit', world);
    session.startTick = world.tick - 60;
    const result = evaluateChallenge('circuit', world, session);
    expect(result.complete).toBe(true);
  });
});

describe('Pocket Sandbox layout and rendering', () => {
  test('simulation size fits the stage and max cell budget', () => {
    const phone = chooseSimulationSize(390, 540);
    expect(phone.width * phone.height).toBeLessThanOrEqual(46_000);
    expect(phone.width).toBeGreaterThan(60);
    const landscape = chooseSimulationSize(844, 390);
    expect(landscape.width * landscape.height).toBeLessThanOrEqual(46_000);
    expect(needsResize(100, 100, 102, 102)).toBe(false);
    expect(needsResize(100, 100, 130, 130)).toBe(true);
  });

  test('pointer mapping clamps outside touches', () => {
    expect(pointToCell(50, 50, { left: 0, top: 0, width: 100, height: 100 }, 10, 20)).toMatchObject({ x: 5, y: 10, inside: true });
    const out = pointToCell(-50, 200, { left: 0, top: 0, width: 100, height: 100 }, 10, 20);
    expect(out.inside).toBe(false);
    expect(out.x).toBe(0);
    expect(out.y).toBe(19);
  });

  test('visualization modes produce a full pixel buffer', () => {
    const world = small(16, 16, 1);
    world.place(8, 8, LAVA);
    for (const mode of MODES) {
      const pixels = new Uint32Array(16 * 16);
      paintWorld(world, mode, 1000, pixels);
      expect(pixels.length).toBe(256);
      expect(pixels[8 * 16 + 8]).not.toBe(0);
    }
    expect(PALETTE[MATERIALS.length - 1][15]).toBeTruthy();
    expect(temperatureColor(1000)).not.toBe(temperatureColor(-50));
    expect(densityColor(90)).not.toBe(densityColor(10));
  });

  test('only emitters contribute to the bloom buffer', () => {
    const world = small(20, 20, 2);
    world.place(5, 10, LAVA);
    world.place(10, 10, WATER);
    world.place(15, 10, SAND);
    const glow = new Uint32Array(20 * 20);
    paintGlow(world, 1000, glow);
    expect(glow[10 * 20 + 5]).not.toBe(0);
    expect(glow[10 * 20 + 10]).toBe(0);
    expect(glow[10 * 20 + 15]).toBe(0);
  });
});
