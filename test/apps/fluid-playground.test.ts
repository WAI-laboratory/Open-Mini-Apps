import fs from 'fs';
import path from 'path';
import {
  BACKGROUNDS,
  BUILTIN_PRESETS,
  DEFAULT_LOOK,
  DEFAULT_SETTINGS,
  LIMITS,
  MAX_CUSTOM_PRESETS,
  MODE_IDS,
  QUALITY_IDS,
  SYMMETRY_IDS,
  canvasPixelSize,
  colorAt,
  companionColor,
  createRng,
  hexToRgb,
  isHexColor,
  isLightColor,
  lookSnapshot,
  paletteGradient,
  presetPreview,
  qualityProfile,
  randomLook,
  resolutionFor,
  seedSplats,
  shiftPalette,
} from '../../apps/fluid-playground/src/presets.js';
import {
  STORE_KEYS,
  activeWorldLabel,
  defaultCustomName,
  makeCustomPreset,
  nextCustomId,
  sanitizeCustomPresets,
  sanitizeSettings,
  seedForSettings,
  settingsFromPreset,
  settingsWithLook,
} from '../../apps/fluid-playground/src/settings.js';
import {
  ambientEmitters,
  autoInterval,
  burstSplats,
  flowEmitters,
  mirrorSplats,
} from '../../apps/fluid-playground/src/modes.js';
import {
  MAX_POINTERS,
  beginPointer,
  createPointer,
  endPointer,
  movePointer,
  pointerPoint,
} from '../../apps/fluid-playground/src/input.js';
import {
  canShareFiles,
  captureFilename,
  captureSize,
  dataUrlToBlob,
  flipPixels,
} from '../../apps/fluid-playground/src/capture.js';
import {
  INITIAL_LIFECYCLE,
  chooseRenderer,
  lifecycleStatus,
  reduceLifecycle,
  shouldAnimate,
} from '../../apps/fluid-playground/src/lifecycle.js';
import { STRINGS } from '../../apps/fluid-playground/src/strings.js';

const inLimits = (key: string, value: number) => {
  const [min, max] = (LIMITS as Record<string, [number, number]>)[key];
  return Number.isFinite(value) && value >= min && value <= max;
};

describe('Fluid Playground worlds', () => {
  test('ships ten distinct, valid worlds with their own seed composition', () => {
    expect(BUILTIN_PRESETS).toHaveLength(10);
    const ids = new Set(BUILTIN_PRESETS.map((preset: any) => preset.id));
    expect(ids.size).toBe(10);
    const signatures = new Set<string>();
    for (const preset of BUILTIN_PRESETS as any[]) {
      expect(preset.id).toMatch(/^[a-z]+$/);
      expect(preset.seed).toBeTruthy();
      expect(preset.look.palette.length).toBeGreaterThanOrEqual(2);
      expect(preset.look.palette.length).toBeLessThanOrEqual(7);
      expect(preset.look.palette.every(isHexColor)).toBe(true);
      expect(isHexColor(preset.look.background)).toBe(true);
      expect(isHexColor(preset.look.background2)).toBe(true);
      expect(typeof preset.look.rainbow).toBe('boolean');
      for (const key of ['brush', 'force', 'swirl', 'velocityFade', 'colorFade', 'pressure', 'bloom', 'bloomThreshold', 'speed', 'stars', 'vignette']) {
        expect(inLimits(key, preset.look[key])).toBe(true);
      }
      const signature = `${preset.look.palette.join(',')}|${preset.look.background}`;
      expect(signatures.has(signature)).toBe(false);
      signatures.add(signature);

      const splats = seedSplats(preset.seed, preset.look.palette.length, createRng(7));
      expect(splats.length).toBeGreaterThan(4);
      for (const splat of splats) {
        expect(splat.x).toBeGreaterThanOrEqual(0);
        expect(splat.x).toBeLessThanOrEqual(1);
        expect(splat.y).toBeGreaterThanOrEqual(0);
        expect(splat.y).toBeLessThanOrEqual(1);
        expect(Math.abs(splat.vx)).toBeLessThanOrEqual(0.15);
        expect(Math.abs(splat.vy)).toBeLessThanOrEqual(0.15);
        expect(splat.colorIndex).toBeGreaterThanOrEqual(0);
        expect(splat.colorIndex).toBeLessThan(preset.look.palette.length);
        expect(splat.radius).toBeGreaterThanOrEqual(0.3);
        expect(splat.strength).toBeGreaterThan(0.2);
      }
    }
  });

  test('every built-in world, mode, quality and background is localized in English and Korean', () => {
    const en = STRINGS.en as Record<string, string>;
    const ko = STRINGS.ko as Record<string, string>;
    expect(Object.keys(ko).sort()).toEqual(Object.keys(en).sort());
    for (const key of Object.keys(en)) {
      expect(en[key].trim()).not.toBe('');
      expect(ko[key].trim()).not.toBe('');
    }
    for (const preset of BUILTIN_PRESETS as any[]) {
      expect(en[`world.${preset.id}`]).toBeTruthy();
      expect(ko[`world.${preset.id}`]).toBeTruthy();
      expect(en[`world.${preset.id}.desc`]).toBeTruthy();
      expect(ko[`world.${preset.id}.desc`]).toBeTruthy();
    }
    for (const mode of MODE_IDS) {
      expect(en[`mode.${mode}`]).toBeTruthy();
      expect(en[`mode.${mode}.desc`]).toBeTruthy();
      expect(ko[`mode.${mode}`]).toBeTruthy();
    }
    for (const quality of QUALITY_IDS) expect(en[`quality.${quality}`]).toBeTruthy();
    for (const axis of SYMMETRY_IDS) expect(ko[`symmetry.${axis}`]).toBeTruthy();
    for (const background of BACKGROUNDS as any[]) expect(ko[`background.${background.id}`]).toBeTruthy();
  });

  test('every explicit UI string key has a translation', () => {
    const source = fs.readFileSync(path.join(process.cwd(), 'apps/fluid-playground/src/app.js'), 'utf8');
    const keys = new Set([...source.matchAll(/\bt\('([^']+)'/g)].map((match) => match[1]));
    for (const key of keys) {
      expect(STRINGS.en[key as keyof typeof STRINGS.en]).toBeDefined();
      expect(STRINGS.ko[key as keyof typeof STRINGS.ko]).toBeDefined();
    }
  });

  test('the packaged license notice carries the upstream MIT text', () => {
    const notice = fs.readFileSync(path.join(process.cwd(), 'apps/fluid-playground/src/THIRD_PARTY_NOTICES.txt'), 'utf8');
    expect(notice).toContain('Copyright (c) 2017 Pavel Dobryakov');
    expect(notice).toContain('MIT License');
    expect(notice).toContain('THE SOFTWARE IS PROVIDED "AS IS"');
  });
});

describe('Fluid Playground color and quality helpers', () => {
  test('parses colors, luminance and companion shades', () => {
    expect(hexToRgb('#FF8000')).toEqual([255, 128, 0]);
    expect(hexToRgb('blue')).toBeNull();
    expect(isLightColor('#f4f0e7')).toBe(true);
    expect(isLightColor('#03060f')).toBe(false);
    const companion = companionColor('#03060f');
    expect(isHexColor(companion)).toBe(true);
    expect(companion).not.toBe('#03060f');
    const lightCompanion = companionColor('#f4f0e7');
    expect(isHexColor(lightCompanion)).toBe(true);
    expect(isLightColor(lightCompanion)).toBe(true);
  });

  test('builds palette gradients and fluid previews', () => {
    const gradient = paletteGradient(['#34f5c5', '#8b5cf6', '#e879f9']);
    expect(gradient).toContain('linear-gradient');
    expect(gradient).toContain('#34f5c5');
    const preview = presetPreview(BUILTIN_PRESETS[0]);
    expect(preview).toContain('radial-gradient');
    expect(preview).toContain(BUILTIN_PRESETS[0].look.background);
  });

  test('colorAt stays in range, moves over time and supports rainbow', () => {
    const palette = BUILTIN_PRESETS[0].look.palette;
    const a = colorAt(palette, 0.5, 0.2);
    const b = colorAt(palette, 2.4, 0.2);
    expect(a).toHaveLength(3);
    for (const channel of [...a, ...b]) {
      expect(channel).toBeGreaterThanOrEqual(0);
      expect(channel).toBeLessThanOrEqual(1);
    }
    expect(a).not.toEqual(b);
    const rainbow = colorAt(palette, 1.2, 0, true);
    expect(rainbow.every((channel) => channel >= 0 && channel <= 1)).toBe(true);
    expect(colorAt([], 1, 0)).toEqual([0.5, 0.8, 1]);
  });

  test('hue shifts keep a valid, different palette', () => {
    const shifted = shiftPalette(['#3366ff', '#00ffaa', '#101010'], 70);
    expect(shifted).toHaveLength(3);
    expect(shifted.every(isHexColor)).toBe(true);
    expect(shifted[0]).not.toBe('#3366ff');
    expect(shifted[2]).toBe('#101010');
  });

  test('quality profiles trade resolution for smoothness and respect the floor', () => {
    const low = qualityProfile('low');
    const balanced = qualityProfile('balanced');
    const high = qualityProfile('high');
    expect(low.dye).toBeLessThan(balanced.dye);
    expect(balanced.dye).toBeLessThan(high.dye);
    expect(low.sim).toBeLessThan(balanced.sim);
    const degraded = qualityProfile('high', 2);
    expect(degraded.sim).toBeLessThan(high.sim);
    expect(degraded.dye).toBeGreaterThanOrEqual(192);
    expect(degraded.sim).toBeGreaterThanOrEqual(32);
    expect(degraded.dprCap).toBeLessThan(high.dprCap);
  });

  test('canvas backing size caps the pixel ratio and total pixels', () => {
    const phone = canvasPixelSize(390, 844, 3, 2);
    expect(phone.width).toBe(780);
    expect(phone.height).toBe(1688);
    expect(phone.width * phone.height).toBeLessThanOrEqual(2_800_000);
    const huge = canvasPixelSize(2560, 1440, 2, 2);
    expect(huge.width).toBeLessThan(2560);
    expect(huge.height).toBeLessThan(1440);
    expect(huge.width * huge.height).toBeLessThanOrEqual(2_800_000);
    expect(huge.width / huge.height).toBeCloseTo(2560 / 1440, 1);
  });

  test('framebuffer resolution follows the canvas aspect', () => {
    expect(resolutionFor(96, 390, 844)).toEqual({ width: 96, height: 208 });
    expect(resolutionFor(96, 844, 390)).toEqual({ width: 208, height: 96 });
    expect(resolutionFor(96, 500, 500)).toEqual({ width: 96, height: 96 });
  });

  test('random worlds stay valid and match their background mood', () => {
    for (let seed = 1; seed <= 24; seed += 1) {
      const look = randomLook(createRng(seed));
      expect(look.palette.length).toBeGreaterThanOrEqual(3);
      expect(look.palette.length).toBeLessThanOrEqual(6);
      expect(look.palette.every(isHexColor)).toBe(true);
      expect(BACKGROUNDS.some((background: any) => background.color === look.background)).toBe(true);
      for (const key of ['brush', 'force', 'swirl', 'velocityFade', 'colorFade', 'pressure', 'bloom', 'bloomThreshold', 'speed', 'stars', 'vignette']) {
        expect(inLimits(key, look[key])).toBe(true);
      }
      const restored = sanitizeSettings({ ...look, presetId: 'surprise', mode: 'burst', quality: 'low' });
      expect(restored.palette).toEqual(look.palette);
      expect(restored.presetId).toBe('surprise');
      expect(restored.mode).toBe('burst');
      expect(restored.quality).toBe('low');
    }
  });
});

describe('Fluid Playground settings', () => {
  const base = sanitizeSettings(DEFAULT_SETTINGS);

  test('a fresh install starts on Aurora, Ambient, Balanced', () => {
    expect(base.presetId).toBe('aurora');
    expect(base.mode).toBe('ambient');
    expect(base.quality).toBe('balanced');
    expect(base.symmetry).toBe('x');
    expect(base).toEqual(sanitizeSettings(base));
    expect(STORE_KEYS).toEqual(['settings', 'customPresets', 'onboardingDone']);
  });

  test('corrupt values are replaced, clamped or defaulted', () => {
    const bad = sanitizeSettings({
      presetId: 'nope',
      mode: 'dance',
      symmetry: 'diagonal',
      quality: 'ultra',
      palette: ['#ffffff', 'not-a-color'],
      background: 'red',
      background2: '#zzzzzz',
      brush: 999,
      force: -5,
      swirl: Number.NaN,
      velocityFade: 99,
      colorFade: 99,
      pressure: 'wet',
      bloom: null,
      bloomThreshold: 0,
      speed: 'quick',
      stars: -1,
      vignette: 2,
    });
    expect(bad.mode).toBe('ambient');
    expect(bad.symmetry).toBe('x');
    expect(bad.quality).toBe('balanced');
    expect(bad.presetId).toBe('custom');
    expect(bad.palette).toEqual(DEFAULT_LOOK.palette);
    expect(bad.background).toBe(DEFAULT_LOOK.background);
    expect(bad.brush).toBe(LIMITS.brush[1]);
    expect(bad.force).toBe(LIMITS.force[0]);
    expect(bad.swirl).toBe(DEFAULT_LOOK.swirl);
    expect(bad.velocityFade).toBe(LIMITS.velocityFade[1]);
    expect(bad.colorFade).toBe(LIMITS.colorFade[1]);
    expect(bad.pressure).toBe(DEFAULT_LOOK.pressure);
    expect(bad.bloom).toBe(DEFAULT_LOOK.bloom);
    expect(bad.bloomThreshold).toBe(LIMITS.bloomThreshold[0]);
    expect(bad.speed).toBe(DEFAULT_LOOK.speed);
    expect(bad.stars).toBe(0);
    expect(bad.vignette).toBe(1);
  });

  test('serialization round-trips without drift', () => {
    const saved = sanitizeSettings({
      ...base,
      presetId: 'nebula',
      palette: ['#ff3b5c', '#22d3ee', '#ffe14d'],
      background: '#010914',
      background2: '#021b2e',
      mode: 'symmetry',
      symmetry: 'both',
      quality: 'high',
      brush: 0.31,
    });
    const roundTrip = sanitizeSettings(JSON.parse(JSON.stringify(saved)));
    expect(roundTrip).toEqual(saved);
  });

  test('switching a preset keeps the play mode, quality and symmetry', () => {
    const current = { ...base, mode: 'touch', symmetry: 'both', quality: 'high' };
    const ocean = settingsFromPreset(current, BUILTIN_PRESETS[3], { customPresets: [] });
    expect(ocean.presetId).toBe('ocean');
    expect(ocean.palette).toEqual(BUILTIN_PRESETS[3].look.palette);
    expect(ocean.mode).toBe('touch');
    expect(ocean.symmetry).toBe('both');
    expect(ocean.quality).toBe('high');
  });

  test('custom worlds serialize, keep ids and survive a round trip', () => {
    const custom = makeCustomPreset(
      { ...base, palette: ['#34f5c5', '#8b5cf6'], background: '#03060f', background2: '#071226' },
      '  Northern   lights  ',
      { id: 'custom-abc123', seed: 'aurora', createdAt: 1_700_000_000_000 },
    );
    expect(custom.name).toBe('Northern lights');
    expect(custom.id).toBe('custom-abc123');
    expect(custom.seed).toBe('aurora');
    expect(custom.look.palette).toEqual(['#34f5c5', '#8b5cf6']);
    const restored = sanitizeCustomPresets([custom]);
    expect(restored).toHaveLength(1);
    expect(restored[0].name).toBe('Northern lights');
    expect(restored[0].look).toEqual(custom.look);
    const settings = sanitizeSettings({ ...base, presetId: 'custom-abc123' }, { customPresets: restored });
    expect(settings.presetId).toBe('custom-abc123');
    expect(seedForSettings(settings, restored)).toBe('aurora');
  });

  test('custom world list fixes duplicate ids, removes junk and caps length', () => {
    const duplicateIds = sanitizeCustomPresets([
      { id: 'custom-abc123', name: 'First', look: base },
      { id: 'custom-abc123', name: 'Second', look: base },
      { id: 'not a valid id', name: 'Third', look: base },
      { id: 'custom-ok0000', name: '   ', look: base },
    ]);
    expect(duplicateIds).toHaveLength(3);
    expect(duplicateIds.map((entry: any) => entry.name)).toEqual(['First', 'Second', 'Third']);
    expect(new Set(duplicateIds.map((entry: any) => entry.id)).size).toBe(3);

    const filler = Array.from({ length: 30 }, (_, index) => ({
      id: `custom-${index.toString(36)}0000`,
      name: `World ${index}`,
      look: base,
    }));
    const clean = sanitizeCustomPresets(filler);
    expect(clean.length).toBe(MAX_CUSTOM_PRESETS);
    expect(new Set(clean.map((entry: any) => entry.id)).size).toBe(clean.length);
    expect(clean.every((entry: any) => entry.name.length <= 32)).toBe(true);
    const id = nextCustomId(clean, 1_800_000_000_000);
    expect(clean.some((entry: any) => entry.id === id)).toBe(false);
    expect(nextCustomId(clean, 1_800_000_000_000)).toBe(id);
    expect(defaultCustomName(3)).toBe('My world 3');
  });

  test('settingsWithLook and labels describe the active world', () => {
    const look = BUILTIN_PRESETS[5].look;
    const custom = settingsWithLook(base, look, 'surprise', { customPresets: [] });
    expect(custom.presetId).toBe('surprise');
    expect(custom.palette).toEqual(look.palette);
    expect(activeWorldLabel(custom).kind).toBe('surprise');
    expect(activeWorldLabel({ ...base, presetId: 'custom' }).kind).toBe('unsaved');
    expect(activeWorldLabel({ ...base, presetId: 'aurora' }).kind).toBe('builtin');
    expect(activeWorldLabel({ ...base, presetId: 'missing' }).kind).toBe('unsaved');
    expect(seedForSettings({ ...base, presetId: 'rainbow' })).toBe('rainbow');
    expect(seedForSettings({ ...base, presetId: 'custom' })).toBe('custom');
  });

  test('every setting snapshot includes every declared look field', () => {
    const snapshot = lookSnapshot(base);
    for (const key of ['palette', 'background', 'background2', 'brush', 'force', 'swirl', 'velocityFade', 'colorFade', 'pressure', 'bloom', 'bloomThreshold', 'speed', 'rainbow', 'stars', 'vignette']) {
      expect(snapshot).toHaveProperty(key);
    }
    expect(snapshot).not.toHaveProperty('presetId');
    expect(snapshot).not.toHaveProperty('mode');
    expect(snapshot).not.toHaveProperty('quality');
  });
});

describe('Fluid Playground interaction modes', () => {
  test('ambient emitters orbit slowly and stay on screen', () => {
    const early = ambientEmitters(0);
    const later = ambientEmitters(40);
    expect(early).toHaveLength(3);
    expect(later).toHaveLength(3);
    for (const emitter of [...early, ...later]) {
      expect(emitter.x).toBeGreaterThanOrEqual(0);
      expect(emitter.x).toBeLessThanOrEqual(1);
      expect(emitter.y).toBeGreaterThanOrEqual(0);
      expect(emitter.y).toBeLessThanOrEqual(1);
      expect(Number.isFinite(emitter.vx)).toBe(true);
      expect(Number.isFinite(emitter.vy)).toBe(true);
    }
    expect(early.map((emitter: any) => [emitter.x, emitter.y])).not.toEqual(later.map((emitter: any) => [emitter.x, emitter.y]));
  });

  test('flow streams move and wrap around the canvas', () => {
    const emitters = flowEmitters(3.2);
    expect(emitters).toHaveLength(3);
    for (const emitter of emitters) {
      expect(emitter.x).toBeGreaterThanOrEqual(-0.12);
      expect(emitter.x).toBeLessThanOrEqual(1.12);
      expect(Number.isFinite(emitter.vx)).toBe(true);
      expect(Number.isFinite(emitter.vx)).toBe(true);
    }
  });

  test('a burst is balanced, deterministic and colorful', () => {
    const burst = burstSplats(0.5, 0.5, 18, 4);
    expect(burst).toHaveLength(18);
    expect(burstSplats(0.5, 0.5, 18, 4)).toEqual(burst);
    const directionX = burst.reduce((sum: number, splat: any) => sum + splat.vx / Math.hypot(splat.vx, splat.vy), 0);
    const directionY = burst.reduce((sum: number, splat: any) => sum + splat.vy / Math.hypot(splat.vx, splat.vy), 0);
    expect(Math.abs(directionX)).toBeLessThan(0.001);
    expect(Math.abs(directionY)).toBeLessThan(0.001);
    expect(burst.some((splat: any) => splat.vx > 0)).toBe(true);
    expect(burst.some((splat: any) => splat.vx < 0)).toBe(true);
    expect(burst.some((splat: any) => splat.vy > 0)).toBe(true);
    expect(burst.some((splat: any) => splat.vy < 0)).toBe(true);
    for (const splat of burst) {
      expect(Math.abs(splat.vx)).toBeLessThanOrEqual(0.2);
      expect(splat.radius).toBeGreaterThan(0.5);
      expect(splat.colorIndex).toBeGreaterThanOrEqual(0);
    }
    expect(burstSplats(1.2, -0.4, 4, 0).every((splat: any) => splat.x >= 0 && splat.x <= 1 && splat.y >= 0 && splat.y <= 1)).toBe(true);
  });

  test('symmetry mirrors positions and velocities, and deduplicates the center', () => {
    const xMirror = mirrorSplats(0.2, 0.3, 10, 20, 'x');
    expect(xMirror).toHaveLength(2);
    expect(xMirror[1]).toMatchObject({ x: 0.8, y: 0.3, dx: -10, dy: 20 });
    const yMirror = mirrorSplats(0.2, 0.3, 10, 20, 'y');
    expect(yMirror[1]).toMatchObject({ x: 0.2, y: 0.7, dx: 10, dy: -20 });
    const four = mirrorSplats(0.2, 0.3, 10, 20, 'both');
    expect(four).toHaveLength(4);
    expect(four[3]).toMatchObject({ x: 0.8, y: 0.7, dx: -10, dy: -20 });
    expect(mirrorSplats(0.5, 0.5, 0, 0, 'both')).toHaveLength(1);
    expect(mirrorSplats(0.5, 0.2, 1, 1, 'x')).toHaveLength(1);
  });

  test('automatic modes have intervals; direct modes do not', () => {
    expect(autoInterval('ambient')).toBeGreaterThan(0);
    expect(autoInterval('flow')).toBeGreaterThan(0);
    expect(autoInterval('touch')).toBe(0);
    expect(autoInterval('burst')).toBe(0);
    expect(autoInterval('symmetry')).toBe(0);
  });
});

describe('Fluid Playground input', () => {
  test('maps viewport coordinates into texcoord space and clamps edges', () => {
    const rect = { left: 10, top: 20, width: 200, height: 100 };
    expect(pointerPoint(110, 70, rect)).toEqual({ x: 0.5, y: 0.5 });
    expect(pointerPoint(-100, 500, rect)).toEqual({ x: 0, y: 0 });
    expect(pointerPoint(1000, -500, rect)).toEqual({ x: 1, y: 1 });
  });

  test('tracks a pointer, aspect-corrects movement and ends cleanly', () => {
    const pointer = createPointer(7);
    beginPointer(pointer, { x: 0.2, y: 0.3 }, 4, 1000);
    expect(pointer).toMatchObject({ id: 7, x: 0.2, y: 0.3, down: true, colorSeed: 4, startedAt: 1000 });
    pointer.x = 0.2;
    pointer.y = 0.3;
    movePointer(pointer, { x: 0.3, y: 0.4 }, 2);
    expect(pointer.dx).toBeCloseTo(0.1);
    expect(pointer.dy).toBeCloseTo(0.05);
    expect(pointer.moved).toBe(true);
    expect(pointer.distance).toBeGreaterThan(0);
    const portrait = createPointer(8);
    beginPointer(portrait, { x: 0.2, y: 0.3 }, 0, 0);
    movePointer(portrait, { x: 0.3, y: 0.4 }, 0.5);
    expect(portrait.dx).toBeCloseTo(0.05);
    expect(portrait.dy).toBeCloseTo(0.1);
    endPointer(pointer);
    expect(pointer.down).toBe(false);
    expect(pointer.moved).toBe(false);
    expect(MAX_POINTERS).toBeGreaterThanOrEqual(5);
  });
});

describe('Fluid Playground capture helpers', () => {
  test('flips WebGL rows for a 2D canvas', () => {
    const pixels = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16]);
    const flipped = flipPixels(pixels, 2, 2);
    expect([...flipped]).toEqual([9, 10, 11, 12, 13, 14, 15, 16, 1, 2, 3, 4, 5, 6, 7, 8]);
  });

  test('preserves aspect while capping the long edge, and never upscales', () => {
    expect(captureSize(400, 300)).toEqual({ width: 400, height: 300 });
    const capped = captureSize(1170, 2532, 2048);
    expect(capped.height).toBe(2048);
    expect(capped.width).toBe(946);
    expect(capped.width / capped.height).toBeCloseTo(1170 / 2532, 2);
  });

  test('builds a safe file name', () => {
    expect(captureFilename('Aurora', new Date(2026, 11, 8, 17, 30))).toBe('fluid-playground-aurora-2026-12-08-1730.png');
    expect(captureFilename('내 세계', new Date(2026, 0, 2, 3, 4))).toBe('fluid-playground-fluid-2026-01-02-0304.png');
  });

  test('turns a PNG data URL into a blob fallback', () => {
    const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9Zl9sAAAAASUVORK5CYII=';
    const blob = dataUrlToBlob(png);
    expect(blob).not.toBeNull();
    expect(blob?.type).toBe('image/png');
    expect(dataUrlToBlob('data:text/plain;base64,aGk=')).toBeNull();
    expect(dataUrlToBlob('nope')).toBeNull();
  });

  test('detects the Web Share API', () => {
    expect(canShareFiles({ canShare() {}, share() {} })).toBe(true);
    expect(canShareFiles({ share() {} })).toBe(false);
    expect(canShareFiles(null)).toBe(false);
  });
});

describe('Fluid Playground lifecycle', () => {
  test('starts stopped and animates only when started, visible, unpaused and not lost', () => {
    let state = { ...INITIAL_LIFECYCLE };
    expect(shouldAnimate(state)).toBe(false);
    state = reduceLifecycle(state, 'start');
    expect(shouldAnimate(state)).toBe(true);
    state = reduceLifecycle(state, 'pause');
    expect(shouldAnimate(state)).toBe(false);
    state = reduceLifecycle(state, 'hide');
    state = reduceLifecycle(state, 'resume');
    expect(shouldAnimate(state)).toBe(false);
    state = reduceLifecycle(state, 'show');
    expect(shouldAnimate(state)).toBe(true);
    state = reduceLifecycle(state, 'context-lost');
    expect(shouldAnimate(state)).toBe(false);
    expect(lifecycleStatus(state)).toBe('restoring');
    state = reduceLifecycle(state, 'context-restored');
    expect(shouldAnimate(state)).toBe(true);
    state = reduceLifecycle(state, 'stop');
    expect(shouldAnimate(state)).toBe(false);
  });

  test('chooses the best renderer and names clear statuses', () => {
    expect(chooseRenderer({ webgl2: true, webgl1: true })).toBe('webgl2');
    expect(chooseRenderer({ webgl1: true })).toBe('webgl1');
    expect(chooseRenderer({})).toBe('canvas2d');
    expect(lifecycleStatus({ ...INITIAL_LIFECYCLE, started: true })).toBe('running');
    expect(lifecycleStatus({ ...INITIAL_LIFECYCLE, started: true, paused: true })).toBe('paused');
    expect(lifecycleStatus({ ...INITIAL_LIFECYCLE, started: true, hidden: true })).toBe('hidden');
    expect(lifecycleStatus({ ...INITIAL_LIFECYCLE, started: true, lost: true })).toBe('restoring');
  });
});
