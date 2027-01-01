import {
  AUTO_SPLINE_LENGTH,
  AUTO_WAYPOINTS,
  BANDS,
  CANALS,
  CRYSTAL,
  FOUNTAIN,
  HARBOR,
  LOOP_SECONDS,
  MAX_SEED_LENGTH,
  THEME,
  WATER_Y,
  autoCameraAt,
  boatStateAt,
  cameraBasis,
  clamp,
  generateCity,
  hashString,
  headingOf,
  hexToRgb,
  isHarborAngle,
  landAt,
  mixHex,
  mulberry32,
  normalizeSeed,
  outerRadiusAt,
  polar,
  rgbToHex,
  shadeHex,
  surfaceYAt,
  wrapAngle,
} from '../../apps/atlantis/src/city.js';
import {
  FLOATS_PER_VERTEX,
  MAT,
  buildBirds,
  buildBoatMesh,
  buildCloudField,
  buildLandField,
  buildParticles,
  buildStaticMesh,
  meshStats,
} from '../../apps/atlantis/src/mesh.js';
import {
  mat4FromYawPitchRoll,
  mat4Identity,
  mat4Invert,
  mat4Multiply,
  mat4Perspective,
  srgbToLinear,
} from '../../apps/atlantis/src/math.js';

describe('Atlantis Mediterranean diorama world', () => {
  test('the same seed always builds the same asymmetric island', () => {
    const first = generateCity('atlantis');
    const second = generateCity('  atlantis  ');
    expect(JSON.stringify(first.objects)).toBe(JSON.stringify(second.objects));
    expect(JSON.stringify(first.boats)).toBe(JSON.stringify(second.boats));
    expect(JSON.stringify(first.bunting)).toBe(JSON.stringify(second.bunting));
    const other = generateCity('lemuria');
    expect(JSON.stringify(other.objects)).not.toBe(JSON.stringify(first.objects));
    expect(first.seed).toBe('atlantis');
  });

  test('normalizeSeed trims, collapses spaces and caps length', () => {
    expect(normalizeSeed('  new   atlantis ')).toBe('new atlantis');
    expect(normalizeSeed('아틀란티스')).toBe('아틀란티스');
    expect([...normalizeSeed('a'.repeat(80))]).toHaveLength(MAX_SEED_LENGTH);
    expect(normalizeSeed(null)).toBe('');
  });

  test('harbour wedge and ring canals are water; everything else inside the coast is land', () => {
    expect(CANALS).toHaveLength(4);
    expect(BANDS).toHaveLength(5);
    const harborPoint = polar(HARBOR.angle, 65);
    expect(landAt(harborPoint[0], harborPoint[2])).toBe(false);
    expect(surfaceYAt(harborPoint[0], harborPoint[2])).toBe(WATER_Y);
    const center = polar(0, 12);
    expect(landAt(center[0], center[2])).toBe(true);
    expect(surfaceYAt(center[0], center[2])).toBe(BANDS[0].y);
    for (const canal of CANALS) {
      const p = polar(0.9, (canal.r0 + canal.r1) / 2);
      expect(landAt(p[0], p[2])).toBe(false);
    }
    const outside = polar(0.4, outerRadiusAt(0.4) + 1);
    expect(landAt(outside[0], outside[2])).toBe(false);
    expect(isHarborAngle(HARBOR.angle)).toBe(true);
    // The coastline is visibly irregular, not a perfect ring.
    const radii = [0, 1, 2, 3, 4, 5].map((i) => outerRadiusAt(i * 1.05));
    expect(Math.max(...radii) - Math.min(...radii)).toBeGreaterThan(2);
  });

  test('stats match the generated objects and every requested feature is present', () => {
    const city = generateCity('atlantis');
    const count = (predicate: (o: any) => boolean) => city.objects.filter(predicate).length;
    expect(city.stats.trees).toBe(count((o) => o.kind === 'tree'));
    expect(city.stats.villas).toBe(count((o) => o.kind === 'villa'));
    expect(city.stats.towers).toBe(count((o) => o.kind === 'tower'));
    expect(city.stats.domes).toBe(count((o) => o.kind === 'dome'));
    expect(city.stats.buildings).toBe(city.objects.length - city.stats.trees);
    expect(city.stats.buildings).toBeGreaterThan(35);
    expect(city.stats.trees).toBeGreaterThan(45);
    expect(city.stats.cypress).toBeGreaterThan(8);
    expect(city.stats.palms).toBeGreaterThan(4);
    expect(city.stats.olive).toBeGreaterThan(4);
    expect(city.stats.blossom).toBeGreaterThan(3);
    expect(count((o) => o.kind === 'campanile')).toBe(1);
    expect(count((o) => o.kind === 'church')).toBe(1);
    expect(count((o) => o.kind === 'lighthouse')).toBe(1);
    expect(count((o) => o.kind === 'pavilion')).toBe(2);
    expect(city.bridges.length).toBeGreaterThanOrEqual(15);
    expect(city.stairs.length).toBeGreaterThanOrEqual(18);
    expect(city.docks.length).toBe(3);
    expect(city.boats.length).toBeGreaterThanOrEqual(6);
    expect(city.flags.length).toBeGreaterThanOrEqual(5);
    expect(city.bunting.length).toBeGreaterThanOrEqual(6);
    expect(city.laundry.length).toBeGreaterThanOrEqual(3);
    expect(city.lanterns.length).toBeGreaterThan(35);
    expect(city.flocks.length).toBe(2);
    expect(city.stats.bridges).toBe(city.bridges.length);
    expect(city.stats.boats).toBe(city.boats.length);
    expect(city.stats.lanterns).toBe(city.lanterns.length);
    for (const key of ['cypress', 'palms', 'olive', 'blossom', 'bridges', 'stairs', 'boats', 'lanterns']) {
      expect(city.stats[key]).toBeGreaterThan(0);
    }
  });

  test('objects sit on land, avoid the harbour water, bridges and landmarks, and break the ring layout', () => {
    const city = generateCity('atlantis');
    const landmarks = city.objects.filter((o) => ['campanile', 'church', 'lighthouse', 'pavilion'].includes(o.kind));
    expect(landmarks).toHaveLength(5);
    for (const object of city.objects) {
      expect(Number.isFinite(object.x + object.z + object.y)).toBe(true);
      expect(landAt(object.x, object.z)).toBe(true);
      expect(Math.hypot(object.x, object.z)).toBeLessThan(outerRadiusAt(Math.atan2(object.x, object.z)));
      const band = BANDS.find((b) => Math.hypot(object.x, object.z) >= b.r0 && (b.r1 == null || Math.hypot(object.x, object.z) <= b.r1));
      expect(band).toBeTruthy();
      expect(object.y).toBeCloseTo(band!.y, 5);
      for (const lm of landmarks) {
        if (lm === object) continue;
        expect(Math.hypot(lm.x - object.x, lm.z - object.z)).toBeGreaterThan(2.2);
      }
    }
    const villas = city.objects.filter((o) => o.kind === 'villa');
    const radii = villas.map((o) => Math.hypot(o.x, o.z));
    expect(Math.max(...radii) - Math.min(...radii)).toBeGreaterThan(30);
    const angles = villas.map((o) => o.rot % (Math.PI * 2));
    expect(new Set(angles.map((a) => Math.round(a))).size).toBeGreaterThanOrEqual(6);
    const roofTypes = new Set(villas.map((o) => o.roofType));
    expect(roofTypes.has('gable')).toBe(true);
    expect(roofTypes.has('hip')).toBe(true);
    expect(roofTypes.size).toBeGreaterThanOrEqual(3);
    const wallColors = new Set(villas.map((o) => o.wall));
    expect(wallColors.size).toBeGreaterThanOrEqual(5);
    expect(city.theme.walls).toEqual(THEME.walls);
  });

  test('outer canal bridges stay out of the harbour cut and dock boats stay in water', () => {
    const city = generateCity('atlantis');
    for (const bridge of city.bridges) {
      expect(bridge.rOut).toBeGreaterThan(bridge.rIn);
      if (bridge.canal >= 2) expect(isHarborAngle(bridge.angle, 0.02)).toBe(false);
      const p = polar(bridge.angle, bridge.midRadius);
      expect(landAt(p[0], p[2])).toBe(false);
    }
    for (const boat of city.boats) {
      for (const t of [0, 2.5, 9, 37, 120]) {
        const s = boatStateAt(boat, t);
        expect(Number.isFinite(s.x + s.y + s.z + s.yaw + s.pitch + s.roll)).toBe(true);
        expect(s.y).toBeLessThan(0.1);
        expect(s.y).toBeGreaterThan(-0.1);
        const r = Math.hypot(s.x, s.z);
        expect(r).toBeGreaterThan(36.9);
        expect(r).toBeLessThan(outerRadiusAt(Math.atan2(s.x, s.z)) + 2);
        expect(landAt(s.x, s.z)).toBe(false);
      }
    }
  });

  test('stepped quays, docks, lanterns, flags and crystal lotus are complete', () => {
    const city = generateCity('atlantis');
    for (const stair of city.stairs) {
      expect(stair.steps).toBeGreaterThanOrEqual(4);
      expect(stair.dir[0] ** 2 + stair.dir[1] ** 2).toBeCloseTo(1, 5);
      expect(stair.yTop - stair.steps * stair.rise).toBeGreaterThan(0.1);
      expect(stair.yTop - stair.steps * stair.rise).toBeLessThan(0.4);
    }
    expect(city.docks.some((d) => d.kind === 'wood')).toBe(true);
    expect(city.docks.some((d) => d.kind === 'stone')).toBe(true);
    for (const dock of city.docks) {
      const len = Math.hypot(dock.dir[0], dock.dir[1]);
      expect(len).toBeCloseTo(1, 2);
      expect(landAt(dock.x, dock.z)).toBe(true);
      const end = [dock.x + dock.dir[0] * dock.length, dock.z + dock.dir[1] * dock.length];
      expect(landAt(end[0], end[1])).toBe(false);
    }
    for (const line of city.laundry) {
      expect(line.cloths.length).toBeGreaterThanOrEqual(4);
      for (const cloth of line.cloths) {
        expect(cloth.width).toBeGreaterThan(0.3);
        expect(cloth.length).toBeGreaterThan(0.5);
      }
    }
    expect(city.podium.reduce((sum, tier) => sum + tier.h, 0) + BANDS[0].y).toBeCloseTo(FOUNTAIN.basinY, 5);
    expect(CRYSTAL.topY).toBeGreaterThan(CRYSTAL.waistY);
    expect(CRYSTAL.waistY).toBeGreaterThan(CRYSTAL.lowerY);
    expect(FOUNTAIN.waterY).toBeLessThan(FOUNTAIN.rimTop);
    expect(FOUNTAIN.pedestalTop).toBeLessThan(CRYSTAL.baseY + 0.1);
  });

  test('auto flight follows a closed spline with banking instead of a circular orbit', () => {
    const city = generateCity('atlantis');
    expect(AUTO_WAYPOINTS.length).toBeGreaterThan(10);
    expect(AUTO_SPLINE_LENGTH).toBeGreaterThan(400);
    expect(autoCameraAt(0)).toEqual(autoCameraAt(LOOP_SECONDS));
    expect(autoCameraAt(1)).toEqual(autoCameraAt(LOOP_SECONDS + 1));
    const poses = [];
    for (let i = 0; i < 120; i += 1) poses.push(autoCameraAt((i / 120) * LOOP_SECONDS));
    let maxRadius = 0;
    let minRadius = Infinity;
    let minRoll = Infinity;
    let maxRoll = -Infinity;
    let signChanges = 0;
    let prevSign = 0;
    let maxStep = 0;
    let minStep = Infinity;
    for (let i = 0; i < poses.length; i += 1) {
      const p = poses[i];
      const q = poses[(i + 1) % poses.length];
      expect(Number.isFinite(p.x + p.y + p.z + p.yaw + p.pitch + p.roll)).toBe(true);
      expect(p.y).toBeGreaterThan(4.5);
      expect(p.y).toBeLessThan(45);
      const r = Math.hypot(p.x, p.z);
      maxRadius = Math.max(maxRadius, r);
      minRadius = Math.min(minRadius, r);
      expect(r).toBeLessThan(108);
      expect(Math.abs(p.roll)).toBeLessThanOrEqual(0.341);
      minRoll = Math.min(minRoll, p.roll);
      maxRoll = Math.max(maxRoll, p.roll);
      const sign = Math.abs(p.roll) > 0.02 ? Math.sign(p.roll) : 0;
      if (sign && prevSign && sign !== prevSign) signChanges += 1;
      if (sign) prevSign = sign;
      const step = Math.hypot(q.x - p.x, q.y - p.y, q.z - p.z);
      maxStep = Math.max(maxStep, step);
      minStep = Math.min(minStep, step);
    }
    // Arc-length parameterisation: near-constant speed; radius and altitude vary widely.
    expect(maxStep / minStep).toBeLessThan(1.08);
    expect(maxRadius - minRadius).toBeGreaterThan(65);
    expect(Math.max(...poses.map((p) => p.y)) - Math.min(...poses.map((p) => p.y))).toBeGreaterThan(8);
    // Banking actually alternates left and right.
    expect(Math.max(Math.abs(minRoll), Math.abs(maxRoll))).toBeGreaterThan(0.05);
    expect(signChanges).toBeGreaterThan(2);
    // The route visits the harbour, the central piazza and the campanile side.
    const visited = poses.map((p) => ({ x: p.x, z: p.z }));
    expect(visited.some((p) => Math.hypot(p.x, p.z) < 30)).toBe(true);
    expect(visited.some((p) => p.x > 40 && p.z < 0)).toBe(true);
    expect(visited.some((p) => p.x < -25 && p.z > 15)).toBe(true);
    // Landmark clearance at waypoints (rooftops and towers).
    for (const w of AUTO_WAYPOINTS) {
      const pos = w.pos;
      for (const lm of ['campanile', 'church', 'lighthouse']) {
        const lmObj = city.objects.find((o) => o.kind === lm)!;
        const top = lmObj.y + (lmObj.kind === 'campanile' ? lmObj.h + 5.8 : lmObj.kind === 'church' ? lmObj.h + 9.5 : lmObj.h + 13);
        const d = Math.hypot(pos[0] - lmObj.x, pos[2] - lmObj.z);
        if (d < 6) expect(pos[1]).toBeGreaterThan(top + 0.5);
      }
    }
    // Camera basis stays orthonormal for arbitrary banking.
    for (const roll of [-0.3, 0, 0.3]) {
      const b = cameraBasis({ yaw: 0.7, pitch: -0.2, roll });
      const dot = (a: number[], c: number[]) => a[0] * c[0] + a[1] * c[1] + a[2] * c[2];
      expect(dot(b.forward, b.forward)).toBeCloseTo(1, 6);
      expect(dot(b.right, b.right)).toBeCloseTo(1, 6);
      expect(dot(b.up, b.up)).toBeCloseTo(1, 6);
      expect(dot(b.forward, b.right)).toBeCloseTo(0, 6);
      expect(dot(b.forward, b.up)).toBeCloseTo(0, 6);
      expect(dot(b.right, b.up)).toBeCloseTo(0, 6);
    }
  });

  test('helper functions behave', () => {
    expect(clamp(5, 0, 3)).toBe(3);
    expect(wrapAngle(Math.PI * 2 + 0.1)).toBeCloseTo(0.1, 6);
    expect(wrapAngle(-Math.PI * 2 - 0.1)).toBeCloseTo(-0.1, 6);
    expect(hashString('atlantis')).toBe(hashString('atlantis'));
    expect(hashString('a')).not.toBe(hashString('b'));
    const rng = mulberry32(42);
    const values = [rng(), rng(), rng()];
    values.forEach((value) => {
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThan(1);
    });
    expect(mulberry32(42)()).toBe(values[0]);
    expect(hexToRgb('#ff8000')).toEqual([255, 128, 0]);
    expect(rgbToHex(300, -5, 128)).toBe('#ff0080');
    expect(mixHex('#000000', '#ffffff', 0.5)).toBe('#808080');
    expect(shadeHex('#808080', 2)).toBe('#ffffff');
    expect(headingOf(0)).toEqual({ x: 0, z: -1 });
    for (const yaw of [0, 0.5, -1.2, Math.PI]) {
      const heading = headingOf(yaw);
      expect(Math.hypot(heading.x, heading.z)).toBeCloseTo(1, 6);
      expect(heading.x).toBeCloseTo(Math.sin(yaw), 6);
      expect(heading.z).toBeCloseTo(-Math.cos(yaw), 6);
    }
  });
});

describe('Atlantis procedural geometry', () => {
  test('static mesh is deterministic, finite, coloured and within a mobile budget', () => {
    const city = generateCity('atlantis');
    const first = buildStaticMesh(city);
    const second = buildStaticMesh(city);
    expect(first.vertexCount).toBeGreaterThan(30000);
    expect(first.vertexCount).toBeLessThan(220000);
    expect(first.data.length).toBe(first.vertexCount * FLOATS_PER_VERTEX);
    let digestA = 0;
    let digestB = 0;
    for (let i = 0; i < first.data.length; i += 29) {
      digestA = (Math.imul(digestA, 31) + Math.round(first.data[i] * 1000)) | 0;
      digestB = (Math.imul(digestB, 31) + Math.round(second.data[i] * 1000)) | 0;
    }
    expect(first.data.length).toBe(second.data.length);
    expect(digestA).toBe(digestB);
    let minAo = Infinity;
    let maxAo = -Infinity;
    let maxSway = 0;
    let badValues = 0;
    let badNormals = 0;
    const mats = new Set<number>();
    const d = first.data;
    for (let i = 0; i < d.length; i += FLOATS_PER_VERTEX * 3) {
      for (let k = 0; k < 12; k += 1) if (!Number.isFinite(d[i + k])) badValues += 1;
      if (d[i + 6] < 0 || d[i + 7] < 0 || d[i + 8] < 0) badValues += 1;
      minAo = Math.min(minAo, d[i + 9]);
      maxAo = Math.max(maxAo, d[i + 9]);
      maxSway = Math.max(maxSway, d[i + 11]);
      mats.add(Math.round(d[i + 10]));
      const nm = Math.hypot(d[i + 3], d[i + 4], d[i + 5]);
      if (nm < 0.85 || nm > 1.15) badNormals += 1;
    }
    expect(badValues).toBe(0);
    expect(badNormals).toBe(0);
    expect(minAo).toBeGreaterThan(0.4);
    expect(maxAo).toBeLessThanOrEqual(1.3);
    expect(maxSway).toBeGreaterThan(0.6);
    for (const m of [MAT.STONE, MAT.ROOF, MAT.WOOD, MAT.FOLIAGE, MAT.CLOTH, MAT.TERRAIN, MAT.WINDOW, MAT.CRYSTAL, MAT.SEABED, MAT.FLOWER, MAT.LANTERN, MAT.ROCK]) {
      expect(mats.has(m)).toBe(true);
    }
    const bounds = meshStats(first);
    expect(bounds.maxY).toBeGreaterThanOrEqual(CRYSTAL.topY - 0.2);
    expect(bounds.maxY).toBeLessThan(CRYSTAL.topY + 6);
    expect(bounds.minY).toBeLessThan(-10);
    expect(bounds.maxX - bounds.minX).toBeGreaterThan(200);
    expect(bounds.maxZ - bounds.minZ).toBeGreaterThan(200);
  });

  test('boats, particles, birds, distance field and cloud field are valid', () => {
    const city = generateCity('atlantis');
    for (const boat of city.boats) {
      const mesh = buildBoatMesh(city, boat);
      expect(mesh.vertexCount).toBeGreaterThan(150);
      expect(mesh.vertexCount).toBeLessThan(5000);
      expect(mesh.data.every((v: number) => Number.isFinite(v))).toBe(true);
    }
    const particles = buildParticles(city);
    expect(particles.count).toBeGreaterThan(180);
    expect(particles.data).toHaveLength(particles.count * 15);
    expect(particles.data.every((v: number) => Number.isFinite(v))).toBe(true);
    const types = new Set<number>();
    for (let i = 0; i < particles.data.length; i += 15) types.add(particles.data[i + 11]);
    expect([...types].sort()).toEqual([0, 1, 2, 3]);
    const birds = buildBirds(city);
    expect(birds.count).toBeGreaterThanOrEqual(14);
    expect(birds.data).toHaveLength(birds.count * 9);
    expect(birds.data.every((v: number) => Number.isFinite(v))).toBe(true);

    const field = buildLandField(96, 124);
    expect(field.size).toBe(96);
    expect(field.data).toHaveLength(96 * 96);
    // Centre cell is land → distance 0; open sea corner → far from land.
    const mid = (48 * 96 + 48);
    expect(field.data[mid]).toBe(0);
    const corner = field.data[0];
    expect(corner).toBeGreaterThan(180);
    // A canal cell should have a short, non-zero distance to land.
    const canal = polar(0.9, (CANALS[0].r0 + CANALS[0].r1) / 2);
    const gx = Math.floor(((canal[0] + 124) / 248) * 96);
    const gz = Math.floor(((canal[2] + 124) / 248) * 96);
    const cv = field.data[gz * 96 + gx];
    expect(cv).toBeGreaterThan(0);
    expect(cv).toBeLessThan(90);

    const clouds = buildCloudField(64);
    expect(clouds.data).toHaveLength(64 * 64);
    const minC = Math.min(...clouds.data);
    const maxC = Math.max(...clouds.data);
    expect(maxC - minC).toBeGreaterThan(150);
  });

  test('mat4 helpers invert, compose and preserve perspective conventions', () => {
    const p = mat4Perspective(Math.PI / 3, 0.6, 0.2, 400);
    const inv = mat4Invert(p);
    const id = mat4Multiply(p, inv);
    for (let i = 0; i < 4; i += 1) {
      for (let j = 0; j < 4; j += 1) {
        expect(id[i * 4 + j]).toBeCloseTo(i === j ? 1 : 0, 4);
      }
    }
    const model = mat4FromYawPitchRoll(3, 2, 1, Math.PI / 2, 0, 0, 2);
    // Local +Z (bow) maps to +X at yaw π/2, scaled by 2, translated to (3, 2, 1).
    expect(model[8]).toBeCloseTo(2, 5);
    expect(model[9]).toBeCloseTo(0, 5);
    expect(model[10]).toBeCloseTo(0, 5);
    expect(model[12]).toBeCloseTo(3, 5);
    expect(model[13]).toBeCloseTo(2, 5);
    expect(model[14]).toBeCloseTo(1, 5);
    expect(mat4Multiply(mat4Identity(), model)[12]).toBeCloseTo(3, 5);
    expect(srgbToLinear('#ffffff')[0]).toBeCloseTo(1, 6);
    expect(srgbToLinear('#000000')[0]).toBe(0);
    expect(srgbToLinear('#808080')[0]).toBeLessThan(0.25);
  });
});
