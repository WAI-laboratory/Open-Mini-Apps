import {
  BLACK,
  WHITE,
  backgroundOnWhite,
  contrastRatio,
  cssVariables,
  formatHsl,
  formatOklch,
  formatRgb,
  harmonies,
  hslToRgb,
  mix,
  oklchToRgb,
  parseHex,
  relativeLuminance,
  rgbToHsl,
  rgbToOklch,
  simulate,
  tintsShades,
  toHex,
  wcag,
} from '../../apps/color/src/color.js';

const close = (a, b, digits = 5) => expect(a).toBeCloseTo(b, digits);
const rgb = (r, g, b) => ({ r, g, b, a: 1 });

describe('Color', () => {
  test('parses and formats hex', () => {
    expect(parseHex('#fff')).toEqual(rgb(255, 255, 255));
    expect(parseHex('0f8a7a')).toEqual(rgb(15, 138, 122));
    expect(parseHex('#ff000080')).toEqual({ r: 255, g: 0, b: 0, a: 128 / 255 });
    expect(parseHex('#12')).toBeNull();
    expect(parseHex('nope')).toBeNull();
    expect(toHex(rgb(15, 138, 122))).toBe('#0f8a7a');
    expect(toHex({ r: 255, g: 0, b: 0, a: 0.5 })).toBe('#ff000080');
  });

  test('RGB/HSL round trip', () => {
    const red = rgb(255, 0, 0);
    expect(rgbToHsl(red)).toEqual({ h: 0, s: 100, l: 50 });
    const back = hslToRgb(rgbToHsl(red));
    close(back.r, 255);
    close(back.g, 0);
    close(back.b, 0);
    const teal = rgb(15, 138, 122);
    const hsl = rgbToHsl(teal);
    const round = hslToRgb(hsl);
    close(round.r, teal.r, 4);
    close(round.g, teal.g, 4);
    close(round.b, teal.b, 4);
  });

  test('contrast ratios', () => {
    close(contrastRatio(WHITE, BLACK), 21, 6);
    close(contrastRatio(rgb(119, 119, 119), WHITE), 4.478, 3);
    expect(wcag(4.5)).toEqual({ aaNormal: true, aaLarge: true, aaaNormal: false, aaaLarge: true, ui: true });
    expect(wcag(3)).toEqual({ aaNormal: false, aaLarge: true, aaaNormal: false, aaaLarge: false, ui: true });
    expect(wcag(7)).toEqual({ aaNormal: true, aaLarge: true, aaaNormal: true, aaaLarge: true, ui: true });
  });

  test('alpha is composited for contrast', () => {
    const semi = { ...BLACK, a: 0.5 };
    const ratio = contrastRatio(semi, WHITE);
    expect(ratio).toBeLessThan(21);
    expect(ratio).toBeGreaterThan(1);
  });

  test('uses the painted 8-bit backdrop for transparent background contrast', () => {
    const background = backgroundOnWhite(parseHex('#00000080'));
    expect(background).toEqual(rgb(127, 127, 127));
    close(contrastRatio(WHITE, background), 4.0041, 4);

    const nearThreshold = backgroundOnWhite(parseHex('#01010189'));
    expect(nearThreshold).toEqual(rgb(119, 119, 119));
    expect(wcag(contrastRatio(WHITE, nearThreshold)).aaNormal).toBe(false);
    expect(backgroundOnWhite(parseHex('#ff000000'))).toEqual(WHITE);
  });

  test('relative luminance and OKLCH round trip', () => {
    close(relativeLuminance(WHITE), 1, 6);
    close(relativeLuminance(BLACK), 0, 6);
    for (const color of [rgb(255, 0, 0), rgb(0, 128, 255), rgb(15, 138, 122)]) {
      const ok = rgbToOklch(color);
      const back = oklchToRgb(ok);
      close(back.r, color.r, 1);
      close(back.g, color.g, 1);
      close(back.b, color.b, 1);
      expect(back.clipped).toBe(false);
    }
  });

  test('out-of-gamut OKLCH is clipped and flagged', () => {
    const back = oklchToRgb({ l: 0.7, c: 0.5, h: 40 });
    expect(back.clipped).toBe(true);
    expect(back.r).toBeGreaterThanOrEqual(0);
    expect(back.r).toBeLessThanOrEqual(255);
  });

  test('mixes, tints, shades and harmonies', () => {
    const base = rgb(100, 50, 150);
    expect(mix(base, WHITE, 0.5).r).toBeCloseTo(177.5);
    const swatches = tintsShades(base, 3);
    expect(swatches).toHaveLength(7);
    expect(harmonies(base)).toHaveLength(7);
    expect(cssVariables(base)).toContain('--color-50:');
  });

  test('color-vision simulation preserves alpha and range', () => {
    for (const type of ['deuteranopia', 'protanopia', 'tritanopia', 'achromatopsia']) {
      const out = simulate(rgb(200, 80, 40), type);
      for (const key of ['r', 'g', 'b']) {
        expect(out[key]).toBeGreaterThanOrEqual(0);
        expect(out[key]).toBeLessThanOrEqual(255);
      }
      expect(out.a).toBe(1);
    }
  });

  test('formatting helpers', () => {
    expect(formatRgb(rgb(1, 2, 3))).toBe('rgb(1, 2, 3)');
    expect(formatHsl(rgb(255, 0, 0))).toBe('hsl(0 100% 50%)');
    expect(formatOklch(rgb(255, 0, 0))).toMatch(/^oklch\(/);
  });
});
