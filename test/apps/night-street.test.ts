import {
  AWNING_COLORS,
  CHUNK,
  DRAW_CHUNKS,
  EYE,
  FACADES,
  MAX_LOOK,
  NEON_COLORS,
  NEON_WORDS,
  ROAD_HALF,
  SEEDS,
  SHOP_COLORS,
  STREET_HALF,
  WINDOW_COLORS,
  advanceDrop,
  cameraAt,
  cameraSpace,
  chunkRange,
  clampLook,
  createDrops,
  damp,
  generateChunk,
  hashString,
  mixHex,
  mod,
  mulberry32,
  normalizeSeed,
  projectCam,
  projectWorld,
  rgba,
  shadeHex,
  viewMetrics,
  windowRect,
} from '../../apps/night-street/src/street.js';
import {
  FLICKER_TYPES,
  createPuddleField,
  flickerLevel,
  makeFlicker,
  moodForSeed,
  nextRenderScale,
  pickFlickerType,
  puddleCoverage,
  recoverRenderScale,
} from '../../apps/night-street/src/lighting.js';
import {
  advanceCamera,
  beginCameraDrag,
  createWalkCamera,
  dragCamera,
  endCameraDrag,
  nudgeCamera,
  setCameraYaw,
} from '../../apps/night-street/src/camera.js';
import { STRINGS } from '../../apps/night-street/src/strings.js';

describe('Night Street generation', () => {
  test('seeds normalize and fall back to rain', () => {
    expect(normalizeSeed('  Neon!! Street ')).toBe('neon-street');
    expect(normalizeSeed('서울')).toBe('서울');
    expect(normalizeSeed('')).toBe('rain');
    expect(normalizeSeed(null)).toBe('rain');
    expect(normalizeSeed('a'.repeat(60))).toHaveLength(24);
    expect(SEEDS).toContain('rain');
  });

  test('a chunk is deterministic for a seed and differs between seeds', () => {
    const a = generateChunk('rain', 3);
    const b = generateChunk('  RAIN ', 3);
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
    const other = generateChunk('neon', 3);
    expect(JSON.stringify(other)).not.toBe(JSON.stringify(a));
  });

  test('buildings sit inside their chunk with valid materials', () => {
    for (let index = -3; index < 12; index += 1) {
      const chunk = generateChunk('rain', index);
      expect(chunk.index).toBe(index);
      for (const spec of [chunk.left, chunk.right]) {
        expect(spec.z0).toBeGreaterThan(index * CHUNK);
        expect(spec.z1).toBeLessThan((index + 1) * CHUNK);
        expect(spec.length).toBeGreaterThan(10);
        expect(spec.height).toBeGreaterThanOrEqual(6.5);
        expect(spec.height).toBeLessThanOrEqual(24);
        expect(FACADES).toContain(spec.facade);
        expect(spec.cols).toBeGreaterThanOrEqual(2);
        expect(spec.rows).toBeGreaterThanOrEqual(1);
        expect(spec.rows).toBeLessThanOrEqual(7);
        expect(spec.windows).toHaveLength(spec.cols * spec.rows);
        if (spec.shopColor) expect(SHOP_COLORS).toContain(spec.shopColor);
        if (spec.awning) expect(AWNING_COLORS).toContain(spec.awning);
        expect(spec.signs.length).toBeLessThanOrEqual(2);
        for (const sign of spec.signs) {
          expect(NEON_WORDS).toContain(sign.text);
          expect(NEON_COLORS).toContain(sign.color);
          expect(sign.z).toBeGreaterThan(spec.z0);
          expect(sign.z).toBeLessThan(spec.z1);
          expect(sign.y).toBeGreaterThan(3);
          expect(sign.y).toBeLessThan(spec.height);
        }
      }
      expect(chunk.left.side).toBe(-1);
      expect(chunk.right.side).toBe(1);
    }
  });

  test('windows stay on the upper facade and light up across the street', () => {
    let lit = 0;
    let dark = 0;
    for (let index = 0; index < 20; index += 1) {
      const chunk = generateChunk('rain', index);
      for (const spec of [chunk.left, chunk.right]) {
        for (const win of spec.windows) {
          const rect = windowRect(spec, win.c, win.r);
          expect(rect.z - rect.w / 2).toBeGreaterThan(spec.z0);
          expect(rect.z + rect.w / 2).toBeLessThan(spec.z1);
          expect(rect.y - rect.h / 2).toBeGreaterThan(3.4);
          expect(rect.y + rect.h / 2).toBeLessThan(spec.height);
          if (win.color) {
            lit += 1;
            expect(WINDOW_COLORS).toContain(win.color);
          } else {
            dark += 1;
          }
        }
      }
    }
    expect(lit).toBeGreaterThan(80);
    expect(dark).toBeGreaterThan(80);
  });

  test('crosswalks, lantern lines, lamps and vending machines follow the street grid', () => {
    expect(generateChunk('rain', 0).crosswalk).toBe(true);
    expect(generateChunk('rain', 4).crosswalk).toBe(true);
    expect(generateChunk('rain', 1).crosswalk).toBe(false);
    expect(generateChunk('rain', -4).crosswalk).toBe(true);
    expect(generateChunk('rain', 1).lanterns).toBe(true);
    expect(generateChunk('rain', 0).lanterns).toBe(false);
    expect(generateChunk('rain', 4).lanterns).toBe(true);
    let lamps = 0;
    let vending = 0;
    for (let index = 0; index < 30; index += 1) {
      const chunk = generateChunk('neon', index);
      if (chunk.lamp) {
        lamps += 1;
        expect([-1, 1]).toContain(chunk.lamp.side);
        expect(chunk.lamp.z).toBeGreaterThan(index * CHUNK);
        expect(chunk.lamp.z).toBeLessThan((index + 1) * CHUNK);
      }
      if (chunk.vending) {
        vending += 1;
        expect(['#4fe0ff', '#ff7ab3']).toContain(chunk.vending.color);
      }
    }
    expect(lamps).toBeGreaterThan(15);
    expect(vending).toBeGreaterThan(3);
  });

  test('chunkRange covers the walk ahead in order', () => {
    const range = chunkRange(41);
    expect(range.length).toBe(DRAW_CHUNKS + 2);
    for (let i = 1; i < range.length; i += 1) expect(range[i]).toBe(range[i - 1] + 1);
    const first = range[0];
    expect(first * CHUNK).toBeLessThan(41 - 2);
    expect((first + 1) * CHUNK).toBeGreaterThan(41 - 2 - CHUNK);
    expect((range[range.length - 1] + 1) * CHUNK).toBeGreaterThan(41 + 100);
    expect(chunkRange(-20)[0] * CHUNK).toBeLessThan(-20);
  });
});

describe('Night Street camera and projection', () => {
  test('cameraAt sways gently and looks level from eye height', () => {
    for (const z of [0, 10, 120, -35]) {
      const cam = cameraAt(z, 0.2);
      expect(cam.z).toBe(z);
      expect(cam.yaw).toBe(0.2);
      expect(Math.abs(cam.x)).toBeLessThanOrEqual(0.46);
      expect(cam.eye).toBeGreaterThan(EYE - 0.05);
      expect(cam.eye).toBeLessThan(EYE + 0.05);
    }
    expect(cameraAt(12)).toEqual(cameraAt(12));
  });

  test('cameraSpace rotates around the walker and projectCam maps the horizon', () => {
    const cam = cameraAt(0, 0);
    cam.x = 0;
    const ahead = cameraSpace(cam, 0, EYE, 10);
    expect(ahead[0]).toBeCloseTo(0, 6);
    expect(ahead[1]).toBeCloseTo(0, 6);
    expect(ahead[2]).toBeCloseTo(10, 6);
    const right = cameraSpace(cam, 5, EYE, 0);
    expect(right[0]).toBeCloseTo(5, 6);
    expect(right[2]).toBeCloseTo(0, 6);

    const metrics = viewMetrics(390, 844);
    expect(metrics.cx).toBe(195);
    expect(metrics.horizon).toBe(422);
    expect(metrics.f).toBeGreaterThan(600);
    const [sx, sy] = projectCam(metrics, ahead);
    expect(sx).toBeCloseTo(195, 6);
    expect(sy).toBeCloseTo(422, 6);
    const below = cameraSpace(cam, 0, 0, 10);
    const [, low] = projectCam(metrics, below);
    expect(low).toBeGreaterThan(422);

    // Turning right makes a point on the +x axis straight ahead.
    cam.yaw = Math.PI / 2;
    const turned = cameraSpace(cam, 10, EYE, 0);
    expect(turned[0]).toBeCloseTo(0, 6);
    expect(turned[2]).toBeCloseTo(10, 6);
  });

  test('projectWorld rejects points behind the camera and scales with depth', () => {
    const cam = cameraAt(20, 0);
    const near = projectWorld(cam, 390, 844, cam.x, 1, 25);
    const far = projectWorld(cam, 390, 844, cam.x, 1, 45);
    expect(near).not.toBeNull();
    expect(far).not.toBeNull();
    expect(near!.scale).toBeGreaterThan(far!.scale);
    expect(near!.x).toBeCloseTo(195, 4);
    expect(projectWorld(cam, 390, 844, cam.x, 1, 12)).toBeNull();
    expect(projectWorld(cam, 390, 844, cam.x, 1, 20.01)).toBeNull();
  });

  test('damp eases toward the target and look clamps to the street', () => {
    let value = 0;
    for (let i = 0; i < 40; i += 1) value = damp(value, 1, 6, 0.016);
    expect(value).toBeGreaterThan(0.9);
    expect(value).toBeLessThanOrEqual(1);
    expect(damp(1, 0, 6, 0)).toBe(1);
    expect(clampLook(5)).toBe(MAX_LOOK);
    expect(clampLook(-5)).toBe(-MAX_LOOK);
    expect(clampLook(0.3)).toBe(0.3);
    expect(Math.abs(clampLook(0.3))).toBeLessThanOrEqual(MAX_LOOK);
  });
});

describe('Night Street rain and colour helpers', () => {
  test('drops fall, drift left and recycle', () => {
    const drops = createDrops(40, 390, 844, 3);
    expect(drops).toHaveLength(40);
    const drop = drops[1];
    const startX = drop.x;
    const startY = drop.y;
    advanceDrop(drop, 0.1, 390, 844);
    expect(drop.y).toBeGreaterThan(startY);
    expect(drop.x).toBeLessThan(startX);
    drop.y = 900;
    advanceDrop(drop, 0.01, 390, 844);
    expect(drop.y).toBeLessThan(0);
    drop.x = -100;
    advanceDrop(drop, 0.001, 390, 844);
    expect(drop.x).toBeGreaterThan(0);
  });

  test('math and colour helpers behave', () => {
    expect(mod(7, 4)).toBe(3);
    expect(mod(-1, 4)).toBe(3);
    expect(hashString('rain')).toBe(hashString('rain'));
    expect(hashString('rain')).not.toBe(hashString('neon'));
    const rng = mulberry32(5);
    const one = [rng(), rng()];
    expect(mulberry32(5)()).toBe(one[0]);
    expect(one[1]).not.toBe(one[0]);
    expect(mixHex('#000000', '#ffffff', 0.5)).toBe('#808080');
    expect(shadeHex('#808080', 2)).toBe('#ffffff');
    expect(rgba('#336699', 0.5)).toBe('rgba(51,102,153,0.500)');
    expect(ROAD_HALF).toBeLessThan(STREET_HALF);
  });
});

describe('Night Street WebGL extensions', () => {
  test('every seed has a cohesive palette with valid neon leads', () => {
    const hex = /^#[0-9a-f]{6}$/i;
    const primaries = new Set<string>();
    const fogs = new Set<string>();
    for (const seed of SEEDS) {
      const mood = moodForSeed(seed);
      expect(mood).toEqual(moodForSeed(seed));
      for (const key of ['skyTop', 'skyMid', 'horizon', 'glow', 'fog', 'primary', 'secondary'] as const) {
        expect(mood[key]).toMatch(hex);
      }
      expect(NEON_COLORS).toContain(mood.primary);
      expect(NEON_COLORS).toContain(mood.secondary);
      expect(mood.fogDensity).toBeGreaterThan(0.008);
      expect(mood.fogDensity).toBeLessThan(0.03);
      primaries.add(mood.primary);
      fogs.add(mood.fog);
    }
    expect(primaries.size).toBeGreaterThanOrEqual(3);
    expect(fogs.size).toBeGreaterThanOrEqual(3);
    expect(moodForSeed('custom-street')).toEqual(moodForSeed('custom-street'));
  });

  test('chunks add deterministic wires, utility poles, AC units, stairs and pipes', () => {
    let wires = 0;
    let poles = 0;
    let acUnits = 0;
    let stairs = 0;
    let pipes = 0;
    for (const seed of ['rain', 'harbor', 'neon']) {
      for (let index = -2; index < 24; index += 1) {
        const chunk = generateChunk(seed, index);
        expect(chunk).toEqual(generateChunk(seed, index));
        expect(Array.isArray(chunk.wires)).toBe(true);
        expect(chunk.wires.length).toBeGreaterThanOrEqual(2);
        expect(chunk.wires.length).toBeLessThanOrEqual(5);
        for (const wire of chunk.wires) {
          expect(wire.z).toBeGreaterThan(index * CHUNK);
          expect(wire.z).toBeLessThan((index + 1) * CHUNK);
          expect(wire.yLeft).toBeGreaterThan(4.6);
          expect(wire.yRight).toBeLessThan(9.5);
          expect(wire.sag).toBeGreaterThan(0.2);
          expect(wire.sag).toBeLessThan(0.9);
          wires += 1;
        }
        if (chunk.utilityPole) {
          poles += 1;
          expect([-1, 1]).toContain(chunk.utilityPole.side);
          expect(chunk.utilityPole.z).toBeGreaterThan(index * CHUNK);
          expect(chunk.utilityPole.z).toBeLessThan((index + 1) * CHUNK);
          expect(chunk.utilityPole.height).toBeGreaterThan(7);
        }
        for (const spec of [chunk.left, chunk.right]) {
          expect(spec.acUnits.length).toBeLessThanOrEqual(3);
          acUnits += spec.acUnits.length;
          for (const unit of spec.acUnits) {
            expect(unit.z).toBeGreaterThan(spec.z0);
            expect(unit.z).toBeLessThan(spec.z1);
            expect(unit.y).toBeGreaterThan(3.1);
            expect(unit.y).toBeLessThan(spec.height);
          }
          if (spec.stairs) {
            stairs += 1;
            expect(spec.stairs.z0).toBeGreaterThan(spec.z0);
            expect(spec.stairs.z1).toBeLessThan(spec.z1);
            expect(spec.stairs.y).toBeGreaterThan(3.2);
          }
          if (spec.pipe) {
            pipes += 1;
            expect(spec.pipe.z).toBeGreaterThanOrEqual(spec.z0);
            expect(spec.pipe.z).toBeLessThanOrEqual(spec.z1);
            expect(spec.pipe.y0).toBeLessThan(0.6);
            expect(spec.pipe.y1).toBeGreaterThan(3);
          }
        }
        for (const side of [chunk.left, chunk.right]) {
          for (const sign of side.signs) {
            expect(FLICKER_TYPES).toContain(sign.flicker.type);
            expect(sign.flicker.phase).toBeGreaterThanOrEqual(0);
            expect(sign.flicker.phase).toBeLessThan(Math.PI * 2);
            expect(typeof sign.blade).toBe('boolean');
          }
        }
      }
    }
    expect(wires).toBeGreaterThan(120);
    expect(poles).toBeGreaterThan(10);
    expect(acUnits).toBeGreaterThan(40);
    expect(stairs).toBeGreaterThan(15);
    expect(pipes).toBeGreaterThan(25);
  });

  test('sign flicker profiles vary across a street', () => {
    const seen = new Set<string>();
    for (let index = 0; index < 120; index += 1) {
      const chunk = generateChunk('rain', index);
      for (const spec of [chunk.left, chunk.right]) {
        for (const sign of spec.signs) seen.add(sign.flicker.type);
      }
    }
    expect(seen.size).toBeGreaterThanOrEqual(4);
    expect(seen.has('steady')).toBe(true);
    const sampled = new Set<string>();
    const rng = mulberry32(42);
    for (let i = 0; i < 240; i += 1) sampled.add(pickFlickerType(rng));
    expect([...sampled].sort()).toEqual([...FLICKER_TYPES].sort());
  });

  test('flicker levels are bounded, deterministic and distinct per profile', () => {
    const profiles = FLICKER_TYPES.map((type, index) => ({
      type,
      phase: index * 0.7,
      seed: 100 + index * 17,
      speed: 0.8 + index * 0.05,
    }));
    for (const profile of profiles) {
      let min = Infinity;
      let max = -Infinity;
      let calmMin = Infinity;
      let calmMax = -Infinity;
      let previous = flickerLevel(profile, 0, false);
      let maxStep = 0;
      for (let i = 0; i < 600; i += 1) {
        const t = i * 0.02;
        const value = flickerLevel(profile, t, false);
        expect(value).toBeGreaterThanOrEqual(0);
        expect(value).toBeLessThanOrEqual(1);
        expect(value).toBe(flickerLevel(profile, t, false));
        min = Math.min(min, value);
        max = Math.max(max, value);
        maxStep = Math.max(maxStep, Math.abs(value - previous));
        previous = value;
        const calm = flickerLevel(profile, t, true);
        expect(calm).toBeGreaterThan(0.55);
        expect(calm).toBeLessThanOrEqual(1);
        calmMin = Math.min(calmMin, calm);
        calmMax = Math.max(calmMax, calm);
      }
      if (profile.type === 'steady') {
        expect(max - min).toBeLessThan(0.25);
      }
      if (profile.type === 'breathe' || profile.type === 'pulse') {
        expect(max - min).toBeGreaterThan(0.15);
      }
      if (profile.type === 'buzz') {
        expect(maxStep).toBeGreaterThan(0.08);
      }
      if (profile.type === 'dying') {
        expect(min).toBeLessThan(0.25);
        expect(max).toBeGreaterThan(0.8);
      }
      if (profile.type === 'stutter') {
        expect(min).toBeLessThan(0.45);
        expect(max).toBeGreaterThan(0.8);
      }
      expect(calmMax - calmMin).toBeLessThanOrEqual((max - min) + 0.001);
    }
    const profile = profiles[0];
    const rng = mulberry32(9);
    expect(makeFlicker(rng)).toEqual(makeFlicker(mulberry32(9)));
  });

  test('quality governor drops faster on very slow frames and caps at 0.67', () => {
    expect(nextRenderScale(1, 12)).toBe(1);
    expect(nextRenderScale(1, 20)).toBeCloseTo(0.94, 5);
    expect(nextRenderScale(1, 28)).toBeCloseTo(0.88, 5);
    expect(nextRenderScale(1, 60)).toBeCloseTo(0.8, 5);
    expect(nextRenderScale(0.72, 60)).toBeCloseTo(0.67, 5);
    expect(nextRenderScale(0.67, 200)).toBe(0.67);
    expect(nextRenderScale(0.84, 18.5)).toBe(0.84);
    expect(recoverRenderScale(0.67, 10)).toBeCloseTo(0.72, 5);
    expect(recoverRenderScale(0.97, 10)).toBe(1);
    expect(recoverRenderScale(0.8, 16)).toBe(0.8);
    expect(recoverRenderScale(1, 8)).toBe(1);
  });

  test('puddle fields are seamless-seeded, varied and cover a sensible area', () => {
    const field = createPuddleField('rain', 48);
    const same = createPuddleField('  RAIN ', 48);
    const other = createPuddleField('harbor', 48);
    expect(field.size).toBe(48);
    expect(field.data.length).toBe(48 * 48 * 4);
    expect(Array.from(field.data)).toEqual(Array.from(same.data));
    expect(Array.from(field.data)).not.toEqual(Array.from(other.data));

    const coverage = puddleCoverage(field, 0.56);
    expect(coverage).toBeGreaterThan(0.12);
    expect(coverage).toBeLessThan(0.56);

    let roughSum = 0;
    let roughSq = 0;
    let normalDeviation = 0;
    const pixels = 48 * 48;
    for (let i = 0; i < field.data.length; i += 4) {
      roughSum += field.data[i + 1];
      roughSq += field.data[i + 1] * field.data[i + 1];
      normalDeviation += Math.abs(field.data[i + 2] - 128) + Math.abs(field.data[i + 3] - 128);
    }
    const mean = roughSum / pixels;
    const variance = roughSq / pixels - mean * mean;
    expect(Math.sqrt(variance)).toBeGreaterThan(8);
    expect(normalDeviation / pixels).toBeGreaterThan(4);
    expect(createPuddleField('rain', 96).size).toBe(96);
  });
});

describe('Night Street walking camera', () => {
  test('drag inertia carries the view after release, clamps and recenters', () => {
    const state = createWalkCamera();
    beginCameraDrag(state);
    dragCamera(state, 60);
    expect(state.yawTarget).toBeGreaterThan(0.2);
    expect(state.yawTarget).toBeLessThanOrEqual(MAX_LOOK);
    for (let i = 0; i < 4; i += 1) advanceCamera(state, 0.016, { dragging: true, walking: true });
    const beforeRelease = state.yaw;
    endCameraDrag(state);
    advanceCamera(state, 0.016, { dragging: false, walking: true });
    expect(state.yaw).toBeGreaterThan(beforeRelease);
    expect(state.hold).toBeGreaterThan(1);
    for (let i = 0; i < 360; i += 1) advanceCamera(state, 0.016, { dragging: false, walking: true });
    expect(Math.abs(state.yawTarget)).toBeLessThan(0.05);
    expect(Math.abs(state.yaw)).toBeLessThan(0.06);

    const clamped = createWalkCamera();
    beginCameraDrag(clamped);
    dragCamera(clamped, 5000);
    expect(clamped.yawTarget).toBe(MAX_LOOK);
    dragCamera(clamped, -10000);
    expect(clamped.yawTarget).toBe(-MAX_LOOK);
  });

  test('keyboard nudges add momentum and hold infinity keeps a view', () => {
    const state = createWalkCamera();
    nudgeCamera(state, 0.4);
    expect(state.hold).toBeGreaterThan(1);
    for (let i = 0; i < 30; i += 1) advanceCamera(state, 0.016, { dragging: false, walking: false });
    expect(state.yaw).toBeGreaterThan(0.2);

    const held = createWalkCamera();
    setCameraYaw(held, 0.5, true);
    for (let i = 0; i < 200; i += 1) advanceCamera(held, 0.016, { dragging: false, walking: false });
    expect(held.yaw).toBeCloseTo(0.5, 2);
    expect(held.yawTarget).toBeCloseTo(0.5, 5);
  });

  test('walking adds subtle head bob that fades when paused or reduced', () => {
    const state = createWalkCamera();
    for (let i = 0; i < 120; i += 1) advanceCamera(state, 0.016, { dragging: false, walking: true });
    expect(state.bobAmp).toBeGreaterThan(0.85);
    expect(Math.abs(state.bobY)).toBeGreaterThan(0.004);
    expect(Math.abs(state.bobX)).toBeLessThan(0.02);
    expect(Math.abs(state.bobY)).toBeLessThan(0.023);
    expect(Math.abs(state.roll)).toBeLessThan(0.005);

    for (let i = 0; i < 120; i += 1) advanceCamera(state, 0.016, { dragging: false, walking: false });
    expect(state.bobAmp).toBeLessThan(0.02);
    expect(Math.abs(state.bobY)).toBeLessThan(0.001);

    const calm = createWalkCamera();
    for (let i = 0; i < 120; i += 1) {
      advanceCamera(calm, 0.016, { dragging: false, walking: true, reduceMotion: true });
      expect(Math.abs(calm.bobX)).toBeLessThan(0.002);
      expect(Math.abs(calm.bobY)).toBeLessThan(0.002);
      expect(calm.roll).toBe(0);
    }
    expect(calm.bobAmp).toBeLessThan(0.01);
  });

  test('cameraAt stays backwards compatible and layers motion when supplied', () => {
    const base = cameraAt(12, 0.2);
    const bobbed = cameraAt(12, 0.2, { bobX: 0.02, bobY: -0.03, pitch: 0.01, roll: -0.004 });
    expect(bobbed.x - base.x).toBeCloseTo(0.02, 6);
    expect(bobbed.eye - base.eye).toBeCloseTo(-0.03, 6);
    expect(bobbed.pitch).toBeCloseTo(0.01, 6);
    expect(bobbed.roll).toBeCloseTo(-0.004, 6);
    expect(base.pitch).toBe(0);
    expect(base.roll).toBe(0);
  });
});

describe('Night Street localization', () => {
  test('all eleven locales keep the same keys and placeholders', () => {
    const locales = ['en', 'ko', 'ja', 'zh-Hans', 'zh-Hant', 'fr', 'es', 'pt-BR', 'ru', 'nl', 'ar'];
    expect(Object.keys(STRINGS).sort()).toEqual([...locales].sort());
    const baseKeys = Object.keys((STRINGS as Record<string, Record<string, string>>).en).sort();
    for (const locale of locales) {
      const table = (STRINGS as Record<string, Record<string, string>>)[locale];
      expect(Object.keys(table).sort()).toEqual(baseKeys);
      for (const key of baseKeys) {
        expect(typeof table[key]).toBe('string');
        expect(table[key].length).toBeGreaterThan(0);
        for (const placeholder of (STRINGS as Record<string, Record<string, string>>).en[key].match(/\{[a-zA-Z]+\}/g) || []) {
          expect(table[key]).toContain(placeholder);
        }
      }
    }
  });
});
