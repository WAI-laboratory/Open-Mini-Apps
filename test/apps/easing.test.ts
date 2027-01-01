import {
  BEZIER_PRESETS,
  BOUNCE_MAX,
  DEFAULT_SETTINGS,
  DURATION_MAX,
  DURATION_MIN,
  SPRING_PRESETS,
  Y_MAX,
  Y_MIN,
  bezierPresetId,
  clamp,
  clampHandle,
  cleanSettings,
  cssTransition,
  easingRange,
  formatBezier,
  formatNumber,
  isValidBezier,
  roundTo,
  sampleBezier,
  sampleSpring,
  sampleSpringCurve,
  springPresetId,
  springTiming,
} from '../../apps/easing/src/easing.js';
import { STRINGS } from '../../apps/easing/src/strings.js';

const expectClose = (actual: number, expected: number, digits = 5) =>
  expect(actual).toBeCloseTo(expected, digits);

describe('Easing formatting', () => {
  test('formats compact numbers', () => {
    expect(formatNumber(0.4)).toBe('0.4');
    expect(formatNumber(0.4000001)).toBe('0.4');
    expect(formatNumber(-0)).toBe('0');
    expect(formatNumber(1.23456)).toBe('1.235');
    expect(formatNumber(-0.5)).toBe('-0.5');
    expect(formatNumber(0, 2)).toBe('0');
  });

  test('rounds and clamps', () => {
    expect(roundTo(0.1234, 2)).toBe(0.12);
    expect(roundTo(-0.004, 2)).toBe(0);
    expect(clamp(5, 0, 1)).toBe(1);
    expect(clamp(-2, 0, 1)).toBe(0);
  });

  test('formats cubic-bezier timing', () => {
    expect(formatBezier([0.4, 0, 0.2, 1])).toBe('cubic-bezier(0.4, 0, 0.2, 1)');
    expect(formatBezier([0.34, 1.56, 0.64, 1])).toBe('cubic-bezier(0.34, 1.56, 0.64, 1)');
  });

  test('formats a CSS transition from a duration and timing', () => {
    expect(cssTransition(300, 'cubic-bezier(0.4, 0, 0.2, 1)')).toBe(
      'transition: transform 300ms cubic-bezier(0.4, 0, 0.2, 1);',
    );
    expect(cssTransition(333.6, 'linear(0, 1)')).toBe('transition: transform 334ms linear(0, 1);');
  });
});

describe('Bezier validation and handles', () => {
  test('accepts valid curves including overshoot', () => {
    expect(isValidBezier([0.4, 0, 0.2, 1])).toBe(true);
    expect(isValidBezier([0.34, 1.56, 0.64, 1])).toBe(true);
    expect(isValidBezier([0.36, Y_MIN, 1, Y_MAX])).toBe(true);
    expect(() => sampleBezier([0, 0, 1, 1], -1)).not.toThrow();
  });

  test('rejects malformed curves', () => {
    expect(isValidBezier(null)).toBe(false);
    expect(isValidBezier([0, 0, 1])).toBe(false);
    expect(isValidBezier(['0', 0, 1, 1])).toBe(false);
    expect(isValidBezier([NaN, 0, 1, 1])).toBe(false);
    expect(isValidBezier([-0.1, 0, 1, 1])).toBe(false);
    expect(isValidBezier([0, 0, 1.2, 1])).toBe(false);
    expect(isValidBezier([0, Y_MIN - 0.01, 1, 1])).toBe(false);
    expect(isValidBezier([0, 0, 1, Y_MAX + 0.01])).toBe(false);
  });

  test('clamps dragged handles to the editable area and rounds to 2 decimals', () => {
    expect(clampHandle(-1, 9)).toEqual({ x: 0, y: Y_MAX });
    expect(clampHandle(2, -9)).toEqual({ x: 1, y: Y_MIN });
    expect(clampHandle(0.123, -0.456)).toEqual({ x: 0.12, y: -0.46 });
    expect(clampHandle(NaN, NaN)).toEqual({ x: 0, y: 0 });
    expect(clampHandle(0.999, 1.999)).toEqual({ x: 1, y: Y_MAX });
  });
});

describe('Cubic-bezier sampling', () => {
  test('linear curve is the identity', () => {
    expect(sampleBezier([0, 0, 1, 1], 0)).toBe(0);
    expect(sampleBezier([0, 0, 1, 1], 1)).toBe(1);
    for (const p of [0.1, 0.25, 0.5, 0.75, 0.9]) expectClose(sampleBezier([0, 0, 1, 1], p), p, 6);
  });

  test('clamps out-of-range progress', () => {
    expect(sampleBezier([0.25, 0.1, 0.25, 1], -2)).toBe(0);
    expect(sampleBezier([0.25, 0.1, 0.25, 1], 2)).toBe(1);
    expect(sampleBezier([0.25, 0.1, 0.25, 1], NaN)).toBe(0);
  });

  test('matches the CSS ease curve', () => {
    expectClose(sampleBezier([0.25, 0.1, 0.25, 1], 0.5), 0.8024033876, 5);
    expect(sampleBezier([0.42, 0, 1, 1], 0.5)).toBeLessThan(0.5);
    expect(sampleBezier([0, 0, 0.58, 1], 0.5)).toBeGreaterThan(0.5);
    const inOut = [0.42, 0, 0.58, 1];
    expectClose(sampleBezier(inOut, 0.5), 0.5, 4);
    expectClose(sampleBezier(inOut, 0.25) + sampleBezier(inOut, 0.75), 1, 4);
  });

  test('overshoots and anticipates outside 0..1', () => {
    const back = [0.34, 1.56, 0.64, 1];
    expect(sampleBezier(back, 0.7)).toBeGreaterThan(1.05);
    expect(easingRange((p: number) => sampleBezier(back, p)).max).toBeGreaterThan(1.05);
    const anticipate = [0.36, 0, 0.66, -0.56];
    expect(sampleBezier(anticipate, 0.1)).toBeLessThan(0);
    expect(easingRange((p: number) => sampleBezier(anticipate, p)).min).toBeLessThan(0);
    expect(sampleBezier(back, 0)).toBe(0);
    expect(sampleBezier(back, 1)).toBe(1);
  });
});

describe('Spring sampling', () => {
  test('starts at 0 and ends at 1', () => {
    for (const bounce of [0, 0.2, 0.4, BOUNCE_MAX]) {
      expect(sampleSpring(0, bounce)).toBe(0);
      expect(sampleSpring(1, bounce)).toBe(1);
      expect(sampleSpring(-1, bounce)).toBe(0);
      expect(sampleSpring(2, bounce)).toBe(1);
    }
  });

  test('critically damped spring is smooth and monotonic', () => {
    expectClose(sampleSpring(0.5, 0), 0.925112772, 4);
    let previous = 0;
    for (let i = 0; i <= 200; i += 1) {
      const value = sampleSpring(i / 200, 0);
      expect(value).toBeGreaterThanOrEqual(previous - 1e-9);
      expect(value).toBeLessThanOrEqual(1.0000001);
      previous = value;
    }
    expect(easingRange((p: number) => sampleSpring(p, 0)).max).toBeLessThanOrEqual(1.0000001);
  });

  test('higher bounce overshoots and oscillates', () => {
    const medium = easingRange((p: number) => sampleSpring(p, 0.4), 400);
    const high = easingRange((p: number) => sampleSpring(p, 0.65), 400);
    expect(medium.max).toBeGreaterThan(1.05);
    expect(high.max).toBeGreaterThan(medium.max);
    expect(high.max).toBeLessThan(1.6);
    expect(high.min).toBeGreaterThanOrEqual(0);
    expect(sampleSpring(0.3, 0.4)).toBeGreaterThan(1.05);
    expect(easingRange((p: number) => sampleSpring(p, 0.65), 400).max).toBeGreaterThan(1.25);
  });

  test('clamps bounce and handles bad input', () => {
    expect(sampleSpring(0.3, 5)).toBe(sampleSpring(0.3, BOUNCE_MAX));
    expect(sampleSpring(0.3, -1)).toBe(sampleSpring(0.3, 0));
    expect(sampleSpring(0.3, NaN)).toBe(sampleSpring(0.3, 0));
    expect(Number.isFinite(sampleSpring(0.4, BOUNCE_MAX))).toBe(true);
  });

  test('samples evenly from 0 to 1', () => {
    const curve = sampleSpringCurve(0.3, 4);
    expect(curve).toHaveLength(5);
    expect(curve[0]).toBe(0);
    expect(curve[4]).toBe(1);
    expect(curve[2]).toBeCloseTo(sampleSpring(0.5, 0.3), 9);
  });

  test('builds a CSS linear() easing with 40 intervals', () => {
    const timing = springTiming(0.35);
    expect(timing.startsWith('linear(0, ')).toBe(true);
    expect(timing.endsWith(', 1)')).toBe(true);
    const numbers = timing
      .slice('linear('.length, -1)
      .split(',')
      .map((part) => Number(part.trim()));
    expect(numbers).toHaveLength(41);
    expect(numbers.every((n) => Number.isFinite(n))).toBe(true);
    expect(numbers[0]).toBe(0);
    expect(numbers[40]).toBe(1);
    expect(Math.max(...numbers)).toBeGreaterThan(1);
    expect(springTiming(0.35, 8).split(',').length).toBeGreaterThan(2);
  });
});

describe('Presets', () => {
  test('bezier presets are valid and uniquely named', () => {
    const ids = BEZIER_PRESETS.map((preset: { id: string }) => preset.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const preset of BEZIER_PRESETS) {
      expect(isValidBezier(preset.values)).toBe(true);
      expect(bezierPresetId(preset.values)).toBe(preset.id);
    }
    expect(bezierPresetId([0.4, 0, 0.2, 1])).toBe('material');
    expect(bezierPresetId([0, 0, 1, 1])).toBe('linear');
    expect(bezierPresetId([0.123, 0.456, 0.789, 1])).toBeNull();
  });

  test('spring presets stay in range and are uniquely named', () => {
    const ids = SPRING_PRESETS.map((preset: { id: string }) => preset.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const preset of SPRING_PRESETS) {
      expect(preset.bounce).toBeGreaterThanOrEqual(0);
      expect(preset.bounce).toBeLessThanOrEqual(BOUNCE_MAX);
      expect(springPresetId(preset.bounce)).toBe(preset.id);
    }
    expect(springPresetId(0.33)).toBeNull();
  });
});

describe('Settings cleanup', () => {
  test('returns fresh defaults from missing or broken data', () => {
    for (const raw of [undefined, null, 'nope', 42, [], {}]) {
      const clean = cleanSettings(raw);
      expect(clean).toEqual({
        mode: 'bezier',
        bezier: [0.4, 0, 0.2, 1],
        bezierDuration: 300,
        springBounce: 0.35,
        springDuration: 500,
      });
      expect(clean.bezier).not.toBe(DEFAULT_SETTINGS.bezier);
    }
  });

  test('keeps valid settings', () => {
    const saved = {
      mode: 'spring',
      bezier: [0.34, 1.56, 0.64, 1],
      bezierDuration: 420,
      springBounce: 0.4,
      springDuration: 760,
    };
    expect(cleanSettings(saved)).toEqual(saved);
  });

  test('clamps durations and bounce, repairs bad fields', () => {
    const clean = cleanSettings({
      mode: 'other',
      bezier: [2, 0, 1, 1],
      bezierDuration: 9999,
      springBounce: 0.731,
      springDuration: 50,
    });
    expect(clean.mode).toBe('bezier');
    expect(clean.bezier).toEqual([0.4, 0, 0.2, 1]);
    expect(clean.bezierDuration).toBe(DURATION_MAX);
    expect(clean.springBounce).toBe(BOUNCE_MAX);
    expect(clean.springDuration).toBe(DURATION_MIN);

    expect(cleanSettings({ bezierDuration: 354 }).bezierDuration).toBe(350);
    expect(cleanSettings({ bezierDuration: '420' }).bezierDuration).toBe(420);
    expect(cleanSettings({ bezierDuration: NaN }).bezierDuration).toBe(300);
    expect(cleanSettings({ springBounce: -3 }).springBounce).toBe(0);
    expect(cleanSettings({ springBounce: 0.333 }).springBounce).toBe(0.33);
    expect(cleanSettings({ springBounce: NaN }).springBounce).toBe(0.35);
    expect(cleanSettings({ springDuration: 2400 }).springDuration).toBe(DURATION_MAX);
  });
});

describe('Easing Editor copy', () => {
  test('all locales have the same keys and placeholders', () => {
    const locales = ['en', 'ko', 'ja', 'zh-Hans', 'zh-Hant', 'fr', 'es', 'pt-BR', 'ru', 'nl', 'ar'];
    expect(Object.keys(STRINGS).sort()).toEqual([...locales].sort());
    const english = Object.keys(STRINGS.en).sort();
    const placeholders = (text: string) => (text.match(/\{\w+\}/g) || []).sort();
    for (const locale of locales) {
      const table = (STRINGS as Record<string, Record<string, string>>)[locale];
      expect(Object.keys(table).sort()).toEqual(english);
      for (const key of english) {
        expect(table[key].trim().length).toBeGreaterThan(0);
        expect(placeholders(table[key])).toEqual(placeholders(STRINGS.en[key]));
      }
    }
  });

  test('every preset key exists in English', () => {
    for (const preset of [...BEZIER_PRESETS, ...SPRING_PRESETS]) {
      expect(typeof (STRINGS.en as Record<string, string>)[`preset_${preset.id}`]).toBe('string');
    }
  });
});
