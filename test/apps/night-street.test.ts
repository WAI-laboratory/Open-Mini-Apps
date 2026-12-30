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
