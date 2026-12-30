import {
  BRIDGE_ANGLES,
  CANAL_RADII,
  CRYSTAL,
  FARM_SECTORS,
  MAX_SEED_LENGTH,
  OUTER_RING,
  RING_RADII,
  autoCameraAt,
  clamp,
  generateCity,
  hashString,
  headingOf,
  hexToRgb,
  mixHex,
  mulberry32,
  nearBridge,
  normalizeSeed,
  rgbToHex,
  shadeHex,
  wrapAngle,
} from '../../apps/atlantis/src/city.js';

describe('Atlantis city generation', () => {
  test('the same seed always builds the same island', () => {
    const first = generateCity('atlantis');
    const second = generateCity('  atlantis  ');
    expect(JSON.stringify(first.objects)).toBe(JSON.stringify(second.objects));
    expect(JSON.stringify(first.farm)).toBe(JSON.stringify(second.farm));
    expect(first.seed).toBe('atlantis');
    const other = generateCity('lemuria');
    expect(JSON.stringify(other.objects)).not.toBe(JSON.stringify(first.objects));
  });

  test('normalizeSeed trims, collapses spaces and caps length', () => {
    expect(normalizeSeed('  new   atlantis ')).toBe('new atlantis');
    expect(normalizeSeed('아틀란티스')).toBe('아틀란티스');
    expect([...normalizeSeed('a'.repeat(80))]).toHaveLength(MAX_SEED_LENGTH);
    expect(normalizeSeed(null)).toBe('');
  });

  test('stats match the generated objects', () => {
    const city = generateCity('atlantis');
    expect(city.objects.length).toBeGreaterThan(80);
    const count = (kind: string) => city.objects.filter((o: any) => o.kind === kind).length;
    expect(city.stats.trees).toBe(count('tree'));
    expect(city.stats.villas).toBe(count('villa'));
    expect(city.stats.towers).toBe(count('tower'));
    expect(city.stats.domes).toBe(count('dome'));
    expect(city.stats.pavilions).toBe(count('pavilion'));
    expect(city.stats.buildings).toBe(city.objects.length - city.stats.trees);
    expect(city.stats.buildings).toBeGreaterThan(40);
    expect(city.stats.trees).toBeGreaterThan(30);
    for (const kind of ['villa', 'tower', 'dome', 'tree']) expect(count(kind)).toBeGreaterThan(0);
  });

  test('objects sit on land rings, never in a canal or on a bridge lane', () => {
    const city = generateCity('atlantis');
    const bands = [...RING_RADII, OUTER_RING];
    for (const object of city.objects) {
      expect(Number.isFinite(object.x)).toBe(true);
      expect(Number.isFinite(object.z)).toBe(true);
      const radius = Math.hypot(object.x, object.z);
      const angle = Math.atan2(object.x, object.z);
      const onLand = bands.some(([inner, outer]) => radius >= inner + 1 && radius <= outer - 1);
      expect(onLand).toBe(true);
      expect(nearBridge(angle, radius)).toBe(false);
      expect(BRIDGE_ANGLES.some((b) => Math.abs(wrapAngle(angle - b)) < 0.02)).toBe(false);
    }
  });

  test('canals, bridges, farmland, glints and peaks are complete', () => {
    const city = generateCity('atlantis');
    expect(CANAL_RADII).toHaveLength(4);
    expect(BRIDGE_ANGLES).toHaveLength(8);
    expect(city.farm).toHaveLength(FARM_SECTORS);
    for (const wedge of city.farm) {
      expect(wedge.outer).toBe(OUTER_RING[1]);
      expect(wedge.a1 - wedge.a0).toBeGreaterThan(Math.PI * 2 / FARM_SECTORS);
      expect(city.theme.farm).toContain(wedge.color);
    }
    expect(city.glints.length).toBeGreaterThan(60);
    for (const glint of city.glints) {
      const canal = CANAL_RADII[glint.canal];
      expect(glint.radius).toBeGreaterThanOrEqual(canal[0] + 1);
      expect(glint.radius).toBeLessThanOrEqual(canal[1] - 1);
    }
    expect(city.mountains.length).toBeGreaterThan(30);
    for (const peak of city.mountains) {
      expect(peak.height).toBeGreaterThan(8);
      expect(Math.hypot(peak.x, peak.z)).toBeGreaterThan(150);
    }
    expect(CRYSTAL.topY).toBeGreaterThan(CRYSTAL.waistY);
    expect(city.podium).toHaveLength(3);
    expect(city.podium.reduce((sum: number, tier: any) => sum + tier.h, 0)).toBeCloseTo(CRYSTAL.baseY, 5);
  });

  test('villa and tower specs stay in a drawable range', () => {
    const city = generateCity('atlantis');
    for (const object of city.objects) {
      if (object.kind === 'villa') {
        expect(object.w).toBeGreaterThan(2);
        expect(object.d).toBeGreaterThan(2);
        expect(object.h).toBeGreaterThan(1);
        expect(city.theme.walls).toContain(object.wall);
        expect(city.theme.roofs).toContain(object.roof);
      } else if (object.kind === 'tower') {
        expect(object.tiers).toBeGreaterThanOrEqual(4);
        expect(object.tiers).toBeLessThanOrEqual(7);
        expect(object.radius).toBeGreaterThan(1);
      } else if (object.kind === 'dome') {
        expect(object.radius).toBeGreaterThan(1.5);
        expect(city.theme.domes).toContain(object.dome);
      } else if (object.kind === 'tree') {
        expect(object.blobs.length).toBeGreaterThanOrEqual(3);
        expect(city.theme.blossoms).toContain(object.color);
      }
    }
  });

  test('the scenic camera orbits above the city and looks down toward it', () => {
    for (const t of [0, 10, 40, 95, 200]) {
      const camera = autoCameraAt(t);
      expect(Number.isFinite(camera.x + camera.y + camera.z + camera.yaw + camera.pitch)).toBe(true);
      const radius = Math.hypot(camera.x, camera.z);
      expect(radius).toBeGreaterThan(70);
      expect(radius).toBeLessThan(115);
      expect(camera.y).toBeGreaterThan(30);
      expect(camera.pitch).toBeLessThan(0);
      expect(camera.pitch).toBeGreaterThan(-0.5);
    }
    expect(autoCameraAt(12)).toEqual(autoCameraAt(12));
    expect(autoCameraAt(12)).not.toEqual(autoCameraAt(40));
  });

  test('headingOf returns a unit forward vector matching the yaw convention', () => {
    for (const yaw of [0, 0.5, -1.2, Math.PI]) {
      const heading = headingOf(yaw);
      expect(Math.hypot(heading.x, heading.z)).toBeCloseTo(1, 6);
      expect(heading.x).toBeCloseTo(Math.sin(yaw), 6);
      expect(heading.z).toBeCloseTo(-Math.cos(yaw), 6);
    }
    expect(headingOf(0)).toEqual({ x: 0, z: -1 });
  });

  test('hash, PRNG, color mixing and angle helpers behave', () => {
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
    expect(mixHex('#000000', '#ffffff', 2)).toBe('#ffffff');
    expect(shadeHex('#808080', 2)).toBe('#ffffff');
    expect(shadeHex('#808080', 0)).toBe('#000000');
    expect(clamp(5, 0, 3)).toBe(3);
    expect(wrapAngle(Math.PI * 2 + 0.1)).toBeCloseTo(0.1, 6);
    expect(wrapAngle(-Math.PI * 2 - 0.1)).toBeCloseTo(-0.1, 6);
    expect(nearBridge(0, 50)).toBe(true);
    expect(nearBridge(Math.PI / 8, 50)).toBe(false);
  });
});
