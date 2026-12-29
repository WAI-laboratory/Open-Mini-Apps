import {
  BLEEP_NOTES,
  BPM_DEFAULT,
  BPM_MAX,
  BPM_MIN,
  STEPS,
  SWING_MAX,
  TRACKS,
  activeTracks,
  bleepNote,
  clampBpm,
  clampSwing,
  cleanPattern,
  cleanSettings,
  clearPattern,
  emptyPattern,
  nextSteps,
  patternToText,
  randomPattern,
  starterPattern,
  stepCount,
  stepSeconds,
  toggleStep,
} from '../../apps/pocket-beat/src/beat.js';
import { STRINGS } from '../../apps/pocket-beat/src/strings.js';

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const rowSum = (row: boolean[]) => row.filter(Boolean).length;

describe('Pocket Beat patterns', () => {
  test('an empty pattern has four rows of sixteen silent steps', () => {
    const pattern = emptyPattern();
    expect(Object.keys(pattern)).toEqual(['kick', 'snare', 'hat', 'bleep']);
    for (const id of Object.keys(pattern)) {
      expect(pattern[id]).toHaveLength(STEPS);
      expect(pattern[id].every((on: boolean) => on === false)).toBe(true);
    }
    expect(emptyPattern()).not.toBe(pattern);
  });

  test('cleanPattern repairs junk and always returns fresh rows', () => {
    const cleaned = cleanPattern({
      kick: [true, 1, 0, 'yes'],
      snare: 'nope',
      hat: Array.from({ length: 20 }, () => true),
    });
    expect(cleaned.kick.slice(0, 4)).toEqual([true, true, false, true]);
    expect(cleaned.kick).toHaveLength(STEPS);
    expect(cleaned.snare.every((on: boolean) => on === false)).toBe(true);
    expect(cleaned.hat).toHaveLength(STEPS);
    expect(cleaned.hat.every((on: boolean) => on === true)).toBe(true);
    expect(cleaned.bleep.every((on: boolean) => on === false)).toBe(true);
    expect(cleanPattern(null)).toEqual(emptyPattern());
  });

  test('toggleStep returns a new pattern and leaves the old one alone', () => {
    const before = emptyPattern();
    const after = toggleStep(before, 0, 4);
    expect(after.kick[4]).toBe(true);
    expect(before.kick[4]).toBe(false);
    const again = toggleStep(after, 0, 4);
    expect(again.kick[4]).toBe(false);
    expect(toggleStep(after, 3, 15).bleep[15]).toBe(true);
  });

  test('toggleStep ignores unknown tracks and out-of-range steps', () => {
    const before = starterPattern();
    expect(toggleStep(before, 9, 0)).toEqual(before);
    expect(toggleStep(before, 0, -1)).toEqual(before);
    expect(toggleStep(before, 0, 16)).toEqual(before);
    expect(toggleStep(before, 0, 1.5)).toEqual(before);
  });

  test('activeTracks lists the voices that sound on a step', () => {
    const pattern = emptyPattern();
    pattern.kick[0] = true;
    pattern.hat[0] = true;
    pattern.bleep[4] = true;
    expect(activeTracks(pattern, 0)).toEqual(['kick', 'hat']);
    expect(activeTracks(pattern, 4)).toEqual(['bleep']);
    expect(activeTracks(pattern, 5)).toEqual([]);
    expect(activeTracks(pattern, -1)).toEqual([]);
    expect(activeTracks(null, 0)).toEqual([]);
  });

  test('stepCount counts the steps that are on', () => {
    expect(stepCount(emptyPattern())).toBe(0);
    const pattern = emptyPattern();
    pattern.kick[0] = true;
    pattern.snare[4] = true;
    pattern.snare[12] = true;
    expect(stepCount(pattern)).toBe(3);
    expect(stepCount(clearPattern())).toBe(0);
  });

  test('starterPattern is a gentle four-on-the-floor groove', () => {
    const pattern = starterPattern();
    expect(Object.keys(pattern)).toHaveLength(TRACKS.length);
    expect(pattern.kick).toEqual([true, false, false, false, true, false, false, false, true, false, false, false, true, false, false, false]);
    expect(pattern.snare[4]).toBe(true);
    expect(pattern.snare[12]).toBe(true);
    expect(rowSum(pattern.hat)).toBe(4);
    expect(rowSum(pattern.bleep)).toBe(3);
  });
});

describe('Pocket Beat random patterns', () => {
  test('random patterns stay musical across many seeds', () => {
    for (let seed = 1; seed <= 60; seed += 1) {
      const pattern = randomPattern(mulberry32(seed));
      expect(Object.keys(pattern)).toEqual(['kick', 'snare', 'hat', 'bleep']);
      for (const id of Object.keys(pattern)) expect(pattern[id]).toHaveLength(STEPS);
      expect(rowSum(pattern.kick)).toBeGreaterThanOrEqual(2);
      expect(rowSum(pattern.snare)).toBeGreaterThanOrEqual(1);
      expect(rowSum(pattern.hat)).toBeGreaterThanOrEqual(4);
      expect(rowSum(pattern.bleep)).toBeGreaterThanOrEqual(1);
      expect(rowSum(pattern.bleep)).toBeLessThanOrEqual(5);
    }
  });

  test('random patterns are deterministic for a seed and vary between seeds', () => {
    expect(randomPattern(mulberry32(7))).toEqual(randomPattern(mulberry32(7)));
    const a = JSON.stringify(randomPattern(mulberry32(7)));
    const b = JSON.stringify(randomPattern(mulberry32(8)));
    expect(a).not.toBe(b);
  });

  test('extreme random values still give a playable beat', () => {
    const none = randomPattern(() => 0.9999999);
    expect(rowSum(none.kick)).toBeGreaterThanOrEqual(2);
    expect(rowSum(none.snare)).toBeGreaterThanOrEqual(1);
    expect(rowSum(none.hat)).toBeGreaterThanOrEqual(4);
    expect(rowSum(none.bleep)).toBeGreaterThanOrEqual(1);
    const all = randomPattern(() => 0);
    expect(rowSum(all.kick)).toBeGreaterThanOrEqual(2);
    expect(rowSum(all.bleep)).toBeLessThanOrEqual(5);
    const broken = randomPattern(() => NaN);
    expect(rowSum(broken.kick)).toBeGreaterThanOrEqual(2);
  });
});

describe('Pocket Beat timing', () => {
  test('clampBpm and clampSwing keep settings in range', () => {
    expect(clampBpm(59)).toBe(BPM_MIN);
    expect(clampBpm(999)).toBe(BPM_MAX);
    expect(clampBpm(120.4)).toBe(120);
    expect(clampBpm('fast')).toBe(BPM_DEFAULT);
    expect(clampSwing(-1)).toBe(0);
    expect(clampSwing(0.9)).toBe(SWING_MAX);
    expect(clampSwing(0.2)).toBe(0.2);
    expect(clampSwing(0.234)).toBe(0.23);
    expect(cleanSettings(null)).toEqual({ bpm: BPM_DEFAULT, swing: 0 });
    expect(cleanSettings({ bpm: 500, swing: 2 })).toEqual({ bpm: BPM_MAX, swing: SWING_MAX });
  });

  test('a sixteenth note at 120 BPM lasts 0.125 seconds', () => {
    expect(stepSeconds(0, 120, 0)).toBeCloseTo(0.125, 6);
    expect(stepSeconds(1, 120, 0)).toBeCloseTo(0.125, 6);
    expect(stepSeconds(0, 60, 0)).toBeCloseTo(0.25, 6);
  });

  test('swing lengthens even steps and shortens odd ones without changing the loop', () => {
    expect(stepSeconds(0, 120, 0.2)).toBeCloseTo(0.15, 6);
    expect(stepSeconds(1, 120, 0.2)).toBeCloseTo(0.1, 6);
    expect(stepSeconds(2, 120, 0.2)).toBeCloseTo(0.15, 6);
    let total = 0;
    for (let step = 0; step < 16; step += 1) total += stepSeconds(step, 120, 0.2);
    expect(total).toBeCloseTo(2, 6);
  });

  test('nextSteps schedules steps up to the limit and advances the cursor', () => {
    const result = nextSteps({ time: 0, step: 0 }, 0, 0.5, 120, 0);
    expect(result.events.map((event: any) => event.step)).toEqual([0, 1, 2, 3]);
    expect(result.events.map((event: any) => event.time)).toEqual([0, 0.125, 0.25, 0.375]);
    expect(result.cursor.time).toBeCloseTo(0.5, 6);
    expect(result.cursor.step).toBe(4);
  });

  test('nextSteps wraps around after step 15 and applies swing', () => {
    const wrapped = nextSteps({ time: 0, step: 14 }, 0, 0.6, 120, 0);
    expect(wrapped.events.map((event: any) => event.step)).toEqual([14, 15, 0, 1, 2]);
    const swung = nextSteps({ time: 0, step: 14 }, 0, 0.6, 120, 0.2);
    const times = swung.events.map((event: any) => Number(event.time.toFixed(4)));
    expect(times).toEqual([0, 0.15, 0.25, 0.4, 0.5]);
  });

  test('nextSteps skips events that are already in the past', () => {
    const result = nextSteps({ time: 0, step: 0 }, 0.2, 0.4, 120, 0);
    expect(result.events.map((event: any) => event.step)).toEqual([2, 3]);
    expect(result.cursor.time).toBeCloseTo(0.5, 6);
    expect(result.cursor.step).toBe(4);
    const idle = nextSteps({ time: 0.5, step: 4 }, 0.5, 0.4, 120, 0);
    expect(idle.events).toEqual([]);
    expect(idle.cursor).toEqual({ time: 0.5, step: 4 });
  });

  test('nextSteps never spins past a reasonable horizon', () => {
    const result = nextSteps({ time: 0, step: 0 }, 0, 1000, 180, 0);
    expect(result.events.length).toBeLessThanOrEqual(16 * 8);
  });
});

describe('Pocket Beat bleep notes and text', () => {
  test('the bleep voice climbs a C minor pentatonic arpeggio every four steps', () => {
    expect(BLEEP_NOTES).toEqual([261.63, 311.13, 392.0, 466.16]);
    expect(bleepNote(0)).toBe(261.63);
    expect(bleepNote(3)).toBe(261.63);
    expect(bleepNote(4)).toBe(311.13);
    expect(bleepNote(8)).toBe(392.0);
    expect(bleepNote(12)).toBe(466.16);
    expect(bleepNote(16)).toBe(261.63);
    expect(bleepNote(-1)).toBe(466.16);
    expect(bleepNote('8')).toBe(392.0);
    expect(bleepNote('x')).toBe(261.63);
  });

  test('patternToText prints the tempo, swing and one row per voice', () => {
    const pattern = emptyPattern();
    pattern.kick[0] = true;
    pattern.kick[8] = true;
    pattern.snare[4] = true;
    pattern.snare[12] = true;
    pattern.hat[2] = true;
    pattern.bleep[15] = true;
    expect(patternToText(pattern, { bpm: 110, swing: 0.15 })).toBe(
      [
        'Pocket Beat - 110 BPM, swing 15%',
        'Kick  |x.......x.......|',
        'Snare |....x.......x...|',
        'Hat   |..x.............|',
        'Bleep |...............x|',
      ].join('\n'),
    );
  });

  test('patternToText tolerates missing input', () => {
    expect(patternToText(null, null)).toBe(
      [
        `Pocket Beat - ${BPM_DEFAULT} BPM, swing 0%`,
        'Kick  |................|',
        'Snare |................|',
        'Hat   |................|',
        'Bleep |................|',
      ].join('\n'),
    );
  });

  test('strings and track names are complete in both languages', () => {
    const en = Object.keys(STRINGS.en).sort();
    const ko = Object.keys(STRINGS.ko).sort();
    expect(ko).toEqual(en);
    for (const key of en) {
      expect((STRINGS.en as any)[key]).toBeTruthy();
      expect((STRINGS.ko as any)[key]).toBeTruthy();
    }
    for (const track of TRACKS as any[]) {
      expect((STRINGS.en as any)[track.nameKey]).toBeTruthy();
      expect((STRINGS.ko as any)[track.nameKey]).toBeTruthy();
    }
  });
});
