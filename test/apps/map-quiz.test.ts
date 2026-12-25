import fs from 'node:fs';
import path from 'node:path';
import {
  EXCLUDED_ISOS,
  buildMap,
  countryView,
  isTargetCountry,
  needsRing,
  ringRadius,
} from '../../apps/map-quiz/src/map.js';
import {
  ALL_CONTINENTS,
  CONTINENTS,
  answer,
  cleanRound,
  countryName,
  nextMissed,
  startRound,
  targetCountries,
} from '../../apps/map-quiz/src/quiz.js';

const ROOT = path.join(__dirname, '../..');
const capitals = JSON.parse(fs.readFileSync(path.join(ROOT, 'apps/map-quiz/src/data/capitals.json'), 'utf8'));
const geojson = JSON.parse(fs.readFileSync(path.join(ROOT, 'apps/map-quiz/src/data/countries.json'), 'utf8'));
const map = buildMap(geojson);
const countries = map.countries;
const byIso = new Map(countries.map((country) => [country.iso, country]));

describe('Map Quiz data', () => {
  test('capitals cover exactly 166 countries with non-empty en and ko', () => {
    const isos = Object.keys(capitals);
    expect(isos).toHaveLength(166);
    for (const iso of isos) {
      expect(iso).toMatch(/^[A-Z]{2}$/);
      expect(typeof capitals[iso].en).toBe('string');
      expect(typeof capitals[iso].ko).toBe('string');
      expect(capitals[iso].en.trim()).not.toBe('');
      expect(capitals[iso].ko.trim()).not.toBe('');
    }
    for (const iso of EXCLUDED_ISOS) expect(capitals[iso]).toBeUndefined();
    const targets = countries.filter((country) => isTargetCountry(country, capitals));
    expect(targets).toHaveLength(166);
    for (const country of targets) expect(capitals[country.iso]).toBeDefined();
    for (const iso of isos) expect(byIso.has(iso)).toBe(true);
    expect(countries).toHaveLength(176);
    expect(countries.some((country) => country.iso === '' && /Northern Cyprus/.test(country.name))).toBe(true);
    expect(countries.some((country) => country.iso === '' && /Somaliland/.test(country.name))).toBe(true);
    expect(countries.some((country) => country.iso === 'AQ')).toBe(false);
  });

  test('reviewed capital fixes are in capitals.json', () => {
    const fixes = {
      KZ: { en: 'Astana', ko: '아스타나' },
      TZ: { en: 'Dodoma', ko: '도도마' },
      BJ: { en: 'Porto-Novo', ko: '포르토노보' },
      LK: { en: 'Sri Jayawardenepura Kotte', ko: '스리자야와르데네푸라코테' },
      DK: { en: 'Copenhagen', ko: '코펜하겐' },
      CO: { en: 'Bogotá', ko: '보고타' },
      UA: { en: 'Kyiv', ko: '키이우' },
      KW: { en: 'Kuwait City', ko: '쿠웨이트시티' },
      GT: { en: 'Guatemala City', ko: '과테말라시티' },
    };
    expect(Object.keys(capitals)).toHaveLength(166);
    for (const [iso, expected] of Object.entries(fixes)) expect(capitals[iso]).toEqual(expected);
  });
});

describe('Map Quiz geometry', () => {
  test('countryView centres Fiji near the date line, Russia wide, all views in the world', () => {
    const fiji = countryView(byIso.get('FJ'));
    expect(fiji[0] + fiji[2] / 2).toBeGreaterThanOrEqual(340);
    expect(fiji[0] + fiji[2] / 2).toBeLessThanOrEqual(360);
    expect(fiji[2]).toBeLessThan(100);
    expect(countryView(byIso.get('RU'))[2]).toBeGreaterThanOrEqual(100);
    for (const country of countries) {
      const [x, y, w, h] = countryView(country);
      expect(w).toBeGreaterThan(0);
      expect(h).toBeGreaterThan(0);
      expect(x).toBeGreaterThanOrEqual(0);
      expect(y).toBeGreaterThanOrEqual(0);
      expect(x + w).toBeLessThanOrEqual(360.0001);
      expect(y + h).toBeLessThanOrEqual(180.0001);
      if (!(w === 360 && h === 180)) expect(w / h).toBeCloseTo(4 / 3, 5);
    }
  });

  test('needsRing marks Luxembourg but not Brazil at 326 px and ringRadius follows the view width', () => {
    const luView = countryView(byIso.get('LU'));
    const brView = countryView(byIso.get('BR'));
    expect(needsRing(byIso.get('LU'), luView, 326)).toBe(true);
    expect(needsRing(byIso.get('BR'), brView, 326)).toBe(false);
    expect(ringRadius(luView, 326)).toBeCloseTo((14 * luView[2]) / 326, 6);
  });
});

describe('Map Quiz rounds', () => {
  const base = { countries, capitals, mode: 'map', continent: ALL_CONTINENTS, missed: [], seed: 20261225 };

  test('startRound is seed-stable, has 4 unique choices including the answer, respects continent and missed order', () => {
    const a = startRound(base);
    const b = startRound(base);
    expect(b).toEqual(a);
    expect(startRound({ ...base, seed: 20261226 })).not.toEqual(a);
    expect(a.questions).toHaveLength(10);

    for (const mode of ['map', 'capital']) {
      for (const continent of [ALL_CONTINENTS, ...CONTINENTS]) {
        const round = startRound({ ...base, mode, continent, seed: 7 });
        const pool = targetCountries(countries, capitals, continent);
        const poolIsos = new Set(pool.map((country) => country.iso));
        expect(round.questions).toHaveLength(Math.min(10, pool.length));
        for (const question of round.questions) {
          expect(question.choices).toHaveLength(4);
          expect(new Set(question.choices).size).toBe(4);
          expect(question.choices).toContain(question.iso);
          expect(poolIsos.has(question.iso)).toBe(true);
          for (const choice of question.choices) expect(poolIsos.has(choice)).toBe(true);
          if (mode === 'capital') {
            const labels = question.choices.map((iso) => capitals[iso].ko);
            expect(labels).toContain(capitals[question.iso].ko);
            expect(new Set(labels).size).toBe(4);
            for (const iso of question.choices) expect(capitals[iso].en.trim()).not.toBe('');
          }
        }
      }
    }

    expect(startRound({ ...base, continent: 'Oceania' }).questions).toHaveLength(6);

    const missed = startRound({ ...base, missed: ['ZZ', 'BR', 'IN', 'US', 'AU', 'FR'] });
    expect(missed.questions.slice(0, 3).map((question) => question.iso)).toEqual(['BR', 'IN', 'US']);
    expect(missed.questions.map((question) => question.iso)).not.toContain('AU');

    const first = a.questions[0];
    const correct = answer(a, first.iso);
    expect(correct.score).toBe(1);
    expect(correct.index).toBe(1);
    expect(correct.wrong).toEqual([]);
    const wrongChoice = first.choices.find((iso) => iso !== first.iso);
    const wrong = answer(a, wrongChoice);
    expect(wrong.score).toBe(0);
    expect(wrong.wrong).toEqual([first.iso]);
  });

  test('cleanRound accepts a valid round and rejects five corrupted shapes', () => {
    const round = startRound(base);
    expect(cleanRound(round)).toEqual(round);
    const answered = answer(round, round.questions[0].iso);
    expect(cleanRound(answered)).toEqual(answered);

    const short = { ...round, questions: [] };
    expect(cleanRound(short)).toBeNull();

    const badIso = structuredClone(round);
    badIso.questions[0].iso = 'ZZZ';
    badIso.questions[0].choices[0] = 'ZZZ';
    expect(cleanRound(badIso)).toBeNull();

    const duplicateChoice = structuredClone(round);
    duplicateChoice.questions[0].choices = [
      duplicateChoice.questions[0].choices[0],
      duplicateChoice.questions[0].choices[0],
      duplicateChoice.questions[0].choices[1],
      duplicateChoice.questions[0].choices[2],
    ];
    expect(cleanRound(duplicateChoice)).toBeNull();

    expect(cleanRound({ ...round, index: round.questions.length })).toBeNull();
    expect(cleanRound({ ...round, index: -1 })).toBeNull();
    expect(cleanRound(null)).toBeNull();
    expect(cleanRound(undefined)).toBeNull();
  });

  test('countryName uses Intl.DisplayNames and falls back to the data name', () => {
    const fakeIntl = {
      DisplayNames: class {
        constructor(locales: string[], options: any) {
          expect(locales).toEqual(['ko']);
          expect(options).toEqual({ type: 'region' });
        }
        of(iso: string) {
          return iso === 'KR' ? '대한민국' : iso;
        }
      },
    };
    expect(countryName('KR', 'ko', 'South Korea', fakeIntl)).toBe('대한민국');
    expect(countryName('US', 'ko', 'United States', fakeIntl)).toBe('United States');
    expect(countryName('KR', 'ko', 'South Korea', {})).toBe('South Korea');
    expect(countryName('KR', 'ko', 'South Korea', null)).toBe('South Korea');
    const throwing = {
      DisplayNames: class {
        constructor() {
          throw new Error('no Intl data');
        }
      },
    };
    expect(countryName('KR', 'ko', 'South Korea', throwing)).toBe('South Korea');
  });

  test('nextMissed prepends this round mistakes, drops correct answers, and caps at 20', () => {
    expect(nextMissed(['FR', 'DE'], ['BR', 'IN'], [])).toEqual(['BR', 'IN', 'FR', 'DE']);
    expect(nextMissed(['FR', 'DE'], ['BR'], ['FR'])).toEqual(['BR', 'DE']);
    expect(nextMissed(['FR', 'DE'], [], ['FR', 'DE'])).toEqual([]);
    expect(nextMissed(['FR'], ['BR', 'BR'], ['DE'])).toEqual(['BR', 'FR']);

    const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
    const many = Array.from({ length: 25 }, (_, i) => `${letters[Math.floor(i / 2) % 26]}${letters[i]}`);
    const capped = nextMissed(many, ['ZY', 'ZX', 'ZW'], []);
    expect(capped).toHaveLength(20);
    expect(capped.slice(0, 3)).toEqual(['ZY', 'ZX', 'ZW']);
    expect(new Set(capped).size).toBe(20);

    let growing: string[] = [];
    for (let i = 0; i < 25; i += 1) growing = nextMissed(growing, [many[i]], []);
    expect(growing).toHaveLength(20);
    expect(growing[0]).toBe(many[24]);
  });
});
