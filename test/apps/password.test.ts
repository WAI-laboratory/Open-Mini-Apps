import {
  MAX_LENGTH,
  MIN_LENGTH,
  WORD_LIST_SIZE,
  alphabetFor,
  checkOptions,
  entropyBits,
  generatePassphrase,
  generatePassword,
  randomInt,
  secondsToCrack,
  selectedSets,
  shuffle,
  strengthBand,
} from '../../apps/password/src/password.js';

const sequence = (seed = 1) => {
  let value = seed >>> 0;
  return () => {
    value = (value * 1664525 + 1013904223) >>> 0;
    return value;
  };
};

const options = { length: 20, lower: true, upper: true, digits: true, symbols: true, excludeAmbiguous: true, requireEach: true };

describe('Password', () => {
  test('randomInt stays in range', () => {
    const rng = sequence(7);
    for (let i = 0; i < 1000; i += 1) {
      const value = randomInt(10, rng);
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThan(10);
    }
  });

  test('shuffle preserves items', () => {
    const input = ['a', 'b', 'c', 'd', 'e'];
    const out = shuffle(input, sequence(3));
    expect([...out].sort()).toEqual([...input].sort());
    expect(input).toEqual(['a', 'b', 'c', 'd', 'e']);
  });

  test('selected sets and ambiguous exclusion', () => {
    const sets = selectedSets({ lower: true, upper: true, digits: true, symbols: false, excludeAmbiguous: true });
    expect(sets).toHaveLength(3);
    expect(sets[0]).not.toMatch(/[Il1O0o]/);
    expect(alphabetFor(options)).not.toMatch(/[Il1O0o]/);
  });

  test('validates length and classes', () => {
    expect(checkOptions({ ...options, length: MIN_LENGTH - 1 })).toBe('length');
    expect(checkOptions({ ...options, length: MAX_LENGTH + 1 })).toBe('length');
    expect(checkOptions({ ...options, lower: false, upper: false, digits: false, symbols: false })).toBe('classes');
    expect(checkOptions({ ...options, length: 2 })).toBe('length');
    expect(checkOptions(options)).toBeNull();
  });

  test('generated password has the requested length and classes', () => {
    const rng = sequence(11);
    for (let i = 0; i < 200; i += 1) {
      const value = generatePassword(options, rng);
      expect(value).toHaveLength(20);
      expect(value).toMatch(/[a-z]/);
      expect(value).toMatch(/[A-Z]/);
      expect(value).toMatch(/[0-9]/);
      expect(value).toMatch(/[!@#$%^&*()\-_=+\[\]{};:,.?]/);
      expect(value).not.toMatch(/[Il1O0o]/);
    }
  });

  test('can generate without requireEach', () => {
    const value = generatePassword({ ...options, length: 8, requireEach: false, symbols: false }, sequence(4));
    expect(value).toHaveLength(8);
    expect(value).toMatch(/^[A-Za-z0-9]+$/);
  });

  test('passphrase word count and options', () => {
    const rng = sequence(9);
    const phrase = generatePassphrase({ words: 6, separator: '-', capitalize: true, addNumber: true }, rng);
    const parts = phrase.split('-');
    expect(parts).toHaveLength(7);
    expect(parts.slice(0, 6).every((word) => /^[A-Z]/.test(word))).toBe(true);
    expect(parts[6]).toMatch(/^\d{2}$/);
  });

  test('entropy and strength bands', () => {
    const bits = entropyBits(options);
    expect(bits).toBeCloseTo(20 * Math.log2(alphabetFor(options).length), 6);
    expect(entropyBits({ addNumber: true }, { words: 5 })).toBeCloseTo(5 * Math.log2(WORD_LIST_SIZE) + Math.log2(100), 6);
    expect(strengthBand(20)).toBe('weak');
    expect(strengthBand(50)).toBe('fair');
    expect(strengthBand(70)).toBe('strong');
    expect(strengthBand(100)).toBe('veryStrong');
  });

  test('crack time is finite and monotonic', () => {
    expect(secondsToCrack(40, 1e10)).toBeGreaterThan(secondsToCrack(39, 1e10));
    expect(secondsToCrack(0, 1e10)).toBe(0);
    expect(secondsToCrack(40, 0)).toBe(0);
  });
});
