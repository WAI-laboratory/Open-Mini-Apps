import {
  BLOCK,
  CITY_SIZE,
  MAX_SEED_LENGTH,
  PITCH,
  SEED_WORDS,
  THEMES,
  dailySeedWord,
  decodeLaunchSeed,
  generateCity,
  hashString,
  hexToRgb,
  mulberry32,
  normalizeSeed,
  rgba,
  shuffleSeedWord,
  utcDateKey,
} from '../../apps/seed-city/src/city.js';
import { slugForFilename, photoFilename } from '../../apps/seed-city/src/deliver.js';

describe('Seed City seeds and helpers', () => {
  test('UTC date keys and daily words are deterministic', () => {
    expect(utcDateKey(new Date('2026-12-29T23:59:59Z'))).toBe('2026-12-29');
    const word = dailySeedWord(new Date('2026-12-29T10:00:00Z'));
    expect(SEED_WORDS).toContain(word);
    expect(dailySeedWord(new Date('2026-12-29T22:00:00Z'))).toBe(word);
    expect(dailySeedWord(new Date('2026-12-30T10:00:00Z'))).not.toBe(word);
  });

  test('normalizeSeed trims, collapses spaces and caps length', () => {
    expect(normalizeSeed('  New   York  ')).toBe('New York');
    expect(normalizeSeed('서울')).toBe('서울');
    expect(normalizeSeed(null)).toBe('');
    expect(normalizeSeed('   ')).toBe('');
    expect([...normalizeSeed('a'.repeat(100))]).toHaveLength(MAX_SEED_LENGTH);
    expect([...normalizeSeed('가'.repeat(80))]).toHaveLength(MAX_SEED_LENGTH);
  });

  test('shuffleSeedWord always returns another valid word', () => {
    let seed = 7;
    const random = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };
    for (let i = 0; i < 200; i += 1) {
      const current = SEED_WORDS[i % SEED_WORDS.length];
      const next = shuffleSeedWord(current, random);
      expect(SEED_WORDS).toContain(next);
      expect(next).not.toBe(current);
    }
    expect(shuffleSeedWord('only', () => 0)).toBe(SEED_WORDS[0]);
  });

  test('launch links decode the seed parameter and reject junk', () => {
    const payload = Buffer.from(JSON.stringify({ path: '/city', params: { seed: '부산' } }), 'utf8').toString('base64url');
    expect(decodeLaunchSeed(payload)).toBe('부산');
    const numeric = Buffer.from(JSON.stringify({ params: { seed: 42 } }), 'utf8').toString('base64url');
    expect(decodeLaunchSeed(numeric)).toBe('42');
    expect(decodeLaunchSeed(Buffer.from(JSON.stringify({ params: {} }), 'utf8').toString('base64url'))).toBe('');
    expect(decodeLaunchSeed('not base64 !!')).toBe('');
    expect(decodeLaunchSeed('')).toBe('');
    expect(decodeLaunchSeed(null as any)).toBe('');
    expect(decodeLaunchSeed(undefined as any)).toBe('');
  });

  test('photo filenames are safe and timestamped', () => {
    expect(slugForFilename('New York!')).toBe('new-york');
    expect(slugForFilename('  SEOUL  ')).toBe('seoul');
    expect(slugForFilename('서울')).toBe('city');
    expect(slugForFilename('')).toBe('city');
    expect(slugForFilename('a'.repeat(80))).toHaveLength(24);
    const stamp = new Date(2026, 11, 29, 17, 30, 5);
    expect(photoFilename('Seoul', stamp)).toBe('seed-city-seoul-20261229-1730.png');
    expect(photoFilename('부산', stamp)).toBe('seed-city-city-20261229-1730.png');
  });

  test('hash, PRNG and color helpers behave', () => {
    expect(hashString('seed-city:seoul')).toBe(hashString('seed-city:seoul'));
    expect(hashString('a')).not.toBe(hashString('b'));
    const one = mulberry32(99);
    const two = mulberry32(99);
    for (let i = 0; i < 8; i += 1) expect(one()).toBe(two());
    expect(hexToRgb('#ff0000')).toEqual([1, 0, 0]);
    expect(hexToRgb('#000')).toEqual([0, 0, 0]);
    expect(hexToRgb('#ffffff')).toEqual([1, 1, 1]);
    const [r, g, b] = hexToRgb('#336699');
    expect(r).toBeCloseTo(0x33 / 255, 5);
    expect(g).toBeCloseTo(0x66 / 255, 5);
    expect(b).toBeCloseTo(0x99 / 255, 5);
    expect(hexToRgb('nope')).toEqual([0, 0, 0]);
    expect(rgba('#336699', 0.5)).toBe('rgba(51, 102, 153, 0.5)');
  });
});

describe('Seed City themes', () => {
  test('each theme defines the sky, light and palette the renderer needs', () => {
    expect(new Set(THEMES.map((theme: any) => theme.id)).size).toBe(THEMES.length);
    for (const theme of THEMES as any[]) {
      for (const key of ['skyTop', 'skyMid', 'skyBottom', 'horizon', 'sun', 'ground', 'road', 'lot', 'park', 'water', 'trunk', 'windowLit', 'windowDark']) {
        expect(theme[key]).toMatch(/^#[0-9a-f]{6}$/i);
      }
      expect(theme.sunX).toMatch(/^\d+%$/);
      expect(theme.sunY).toMatch(/^\d+%$/);
      expect(theme.light).toHaveLength(3);
      expect(theme.light.every((value: number) => Number.isFinite(value))).toBe(true);
      expect(theme.buildings.length).toBeGreaterThanOrEqual(4);
      expect(theme.buildings.every((color: string) => /^#[0-9a-f]{6}$/i.test(color))).toBe(true);
      expect(theme.trees.length).toBeGreaterThanOrEqual(2);
      expect(theme.ambient).toBeGreaterThan(0);
      expect(theme.ambient).toBeLessThanOrEqual(1);
      expect(theme.litRate).toBeGreaterThanOrEqual(0);
      expect(theme.litRate).toBeLessThanOrEqual(1);
    }
  });
});

describe('Seed City generation', () => {
  test('the same word always grows the same city', () => {
    const a = generateCity('seoul');
    const b = generateCity('  SEOUL  ');
    expect(a.seed).toBe('seoul');
    expect(b.seed).toBe('SEOUL');
    expect(a.key).toBe(b.key);
    expect(a.hash).toBe(b.hash);
    expect(a.themeId).toBe(b.themeId);
    expect(a.stats).toEqual(b.stats);
    expect(a.camera).toEqual(b.camera);
    expect(a.boxes).toEqual(b.boxes);
  });

  test('different words grow different cities', () => {
    const a = generateCity('seoul');
    const b = generateCity('busan');
    expect(a.hash).not.toBe(b.hash);
    expect(JSON.stringify(a.boxes)).not.toBe(JSON.stringify(b.boxes));
  });

  test('an empty seed falls back to the first seed word', () => {
    const city = generateCity('   ');
    expect(city.seed).toBe(SEED_WORDS[0]);
    expect(generateCity(SEED_WORDS[0]).hash).toBe(city.hash);
  });

  test('cities keep their structural invariants across many seeds', () => {
    const seeds = ['seoul', 'tokyo', 'paris', 'mars', 'atlantis', 'kyoto', 'neon', '서울', '부산', '제주', 'x', 'zzzz', 'hello world', '2026-12-29'];
    const problems: string[] = [];
    const blockIndex = (value: number) => Math.round(value / PITCH + (CITY_SIZE - 1) / 2);
    for (const seed of seeds) {
      const city = generateCity(seed);
      if (city.themeId !== city.theme.id) problems.push(`${seed}: theme id`);
      if (!(city.camera.azimuth >= 0 && city.camera.azimuth < Math.PI * 2)) problems.push(`${seed}: camera azimuth`);
      if (city.stats.blocks !== CITY_SIZE) problems.push(`${seed}: blocks`);
      if (city.stats.boxes !== city.boxes.length) problems.push(`${seed}: box count`);
      if (city.boxes.length <= 600) problems.push(`${seed}: too few boxes ${city.boxes.length}`);

      const kinds = new Set<number>();
      let buildingBoxes = 0;
      let waterBoxes = 0;
      let treeBoxes = 0;
      let tallestBox = 0;
      for (const box of city.boxes) {
        for (const value of [box.x, box.y, box.z, box.sx, box.sy, box.sz, box.seed]) {
          if (!Number.isFinite(value)) problems.push(`${seed}: non-finite value`);
        }
        if (!(box.sx > 0 && box.sy > 0 && box.sz > 0)) problems.push(`${seed}: non-positive size`);
        if (box.color.length !== 3 || box.color.some((channel: number) => !(channel >= 0 && channel <= 1))) {
          problems.push(`${seed}: color range`);
        }
        if (![0, 1, 2, 3].includes(box.kind)) problems.push(`${seed}: kind ${box.kind}`);
        kinds.add(box.kind);
        if (box.kind === 1) {
          buildingBoxes += 1;
          tallestBox = Math.max(tallestBox, box.y + box.sy / 2);
        }
        if (box.kind === 3) waterBoxes += 1;
        if (box.kind === 2) treeBoxes += 1;
      }
      if (!(kinds.has(1) && kinds.has(2) && kinds.has(3))) problems.push(`${seed}: missing kind`);
      if (buildingBoxes <= 80) problems.push(`${seed}: few buildings ${buildingBoxes}`);
      if (waterBoxes <= 5) problems.push(`${seed}: little water ${waterBoxes}`);
      if (treeBoxes < 10) problems.push(`${seed}: few trees ${treeBoxes}`);
      if (city.stats.buildings <= 40) problems.push(`${seed}: buildings stat`);
      if (city.stats.tallest !== Math.round(tallestBox)) problems.push(`${seed}: tallest stat`);
      if (city.stats.tallest <= 50) problems.push(`${seed}: short skyline ${city.stats.tallest}`);
      if (!(city.stats.population > 0 && city.stats.population % 10 === 0)) problems.push(`${seed}: population`);

      // Buildings stay off the river blocks.
      const waterBlocks = new Set(
        city.boxes
          .filter((box: any) => box.kind === 3)
          .map((box: any) => `${blockIndex(box.x)}:${blockIndex(box.z)}`),
      );
      for (const box of city.boxes.filter((item: any) => item.kind === 1)) {
        if (waterBlocks.has(`${blockIndex(box.x)}:${blockIndex(box.z)}`)) {
          problems.push(`${seed}: building in river`);
          break;
        }
      }
    }
    expect(problems).toEqual([]);
  });

  test('roads span the whole city and ground sits below everything', () => {
    const city = generateCity('seoul');
    const longRoads = city.boxes.filter((box: any) => box.kind === 0 && (box.sx > CITY_SIZE * PITCH || box.sz > CITY_SIZE * PITCH));
    expect(longRoads.length).toBeGreaterThanOrEqual((CITY_SIZE + 1) * 2);
    const ground = city.boxes[0];
    expect(ground.kind).toBe(0);
    expect(ground.sx).toBeGreaterThan(CITY_SIZE * PITCH);
    expect(ground.y + ground.sy / 2).toBeCloseTo(0);
    // Lots are BLOCK-sized slabs.
    const lots = city.boxes.filter((box: any) => box.kind === 0 && Math.abs(box.sx - BLOCK) < 0.001 && Math.abs(box.sz - BLOCK) < 0.001);
    expect(lots.length).toBeGreaterThan(200);
  });

  test('seeds produce several different themes and skylines', () => {
    const themes = new Set<string>();
    const tallests = new Set<number>();
    for (let i = 0; i < 30; i += 1) {
      const city = generateCity(`seed-${i}`);
      themes.add(city.themeId);
      tallests.add(city.stats.tallest);
    }
    expect(themes.size).toBeGreaterThanOrEqual(3);
    expect(tallests.size).toBeGreaterThan(10);
  });
});
