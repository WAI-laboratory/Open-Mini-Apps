import {
  DEFAULT_SETTINGS,
  clampBpm, cleanSettings, cycleLevel, nextClicks, tapTempo,
} from '../../apps/metronome/src/metronome.js';

const base = (overrides = {}) => ({
  bpm: 120,
  beats: 4,
  subdivision: 1,
  accents: ['accent', 'normal', 'normal', 'normal'],
  ...overrides,
});

describe('Metronome settings', () => {
  test('clampBpm rounds and bounds the tempo', () => {
    expect(clampBpm(29)).toBe(30);
    expect(clampBpm(301)).toBe(300);
    expect(clampBpm(120.6)).toBe(121);
    expect(clampBpm('abc')).toBe(120);
    expect(clampBpm(NaN)).toBe(120);
  });

  test('cleanSettings(null) returns a fresh copy of the defaults', () => {
    const cleaned = cleanSettings(null);
    expect(cleaned).toEqual(DEFAULT_SETTINGS);
    expect(cleaned).not.toBe(DEFAULT_SETTINGS);
  });

  test('cleanSettings repairs invalid fields', () => {
    expect(cleanSettings({ bpm: 90, beats: 3, subdivision: 5, accents: ['mute', 'x'] })).toEqual({
      bpm: 90,
      beats: 3,
      subdivision: 1,
      accents: ['mute', 'normal', 'normal'],
    });
  });

  test('cleanSettings validates beats as an integer from 1 to 12', () => {
    expect(cleanSettings({ beats: 0 }).beats).toBe(4);
    expect(cleanSettings({ beats: 13 }).beats).toBe(4);
    expect(cleanSettings({ beats: 2.5 }).beats).toBe(4);
  });

  test('changing the beat count keeps existing accents and pads or trims', () => {
    const accents = ['accent', 'mute', 'normal', 'normal'];
    expect(cleanSettings({ ...DEFAULT_SETTINGS, accents, beats: 2 }).accents).toEqual(['accent', 'mute']);
    expect(cleanSettings({ ...DEFAULT_SETTINGS, accents, beats: 6 }).accents).toEqual([
      'accent', 'mute', 'normal', 'normal', 'normal', 'normal',
    ]);
  });

  test('cycleLevel cycles accent to normal to mute to accent', () => {
    expect(cycleLevel('accent')).toBe('normal');
    expect(cycleLevel('normal')).toBe('mute');
    expect(cycleLevel('mute')).toBe('accent');
    expect(cycleLevel('x')).toBe('normal');
  });
});

describe('Metronome tap tempo', () => {
  test('averages taps, drops taps after a pause, keeps six and caps the tempo', () => {
    expect(tapTempo([0, 500, 1000, 1500]).bpm).toBe(120);
    expect(tapTempo([0, 500]).bpm).toBe(120);
    expect(tapTempo([0]).bpm).toBeNull();
    const paused = tapTempo([0, 500, 3000, 3600]);
    expect(paused.bpm).toBe(100);
    expect(paused.taps).toEqual([3000, 3600]);
    const nine = Array.from({ length: 9 }, (_, index) => index * 500);
    expect(tapTempo(nine).taps).toHaveLength(6);
    expect(tapTempo([0, 100, 200]).bpm).toBe(300);
  });
});

describe('Metronome click schedule', () => {
  test('schedules clicks from the cursor up to the limit', () => {
    const result = nextClicks(base(), { time: 0, index: 0 }, 0, 2);
    expect(result.clicks.map((click: { time: number }) => click.time)).toEqual([0, 0.5, 1, 1.5]);
    expect(result.clicks.map((click: { level: string }) => click.level)).toEqual(['accent', 'normal', 'normal', 'normal']);
    expect(result.cursor).toEqual({ time: 2, index: 0 });
  });

  test('subdivides each beat', () => {
    const result = nextClicks(base({ subdivision: 2 }), { time: 0, index: 0 }, 0, 1);
    expect(result.clicks).toHaveLength(4);
    expect(result.clicks.map((click: { level: string }) => click.level)).toEqual(['accent', 'sub', 'normal', 'sub']);
    expect(result.clicks[1].time).toBeCloseTo(0.25, 9);
  });

  test('triplets do not accumulate rounding error', () => {
    const settings = base({ bpm: 60, subdivision: 3 });
    const first = nextClicks(settings, { time: 0, index: 0 }, 0, 1);
    expect(first.clicks.map((click: { time: number }) => click.time)).toEqual([0, 1 / 3, 2 / 3]);
    const long = nextClicks(settings, { time: 0, index: 0 }, 0, 30);
    expect(long.clicks[long.clicks.length - 1].time).toBeCloseTo(89 / 3, 9);
  });

  test('mutes every click of a muted beat', () => {
    const settings = base({ subdivision: 2, accents: ['accent', 'mute', 'normal', 'normal'] });
    const result = nextClicks(settings, { time: 0, index: 0 }, 0, 1);
    expect(result.clicks[2].level).toBe('mute');
    expect(result.clicks[3].level).toBe('mute');
  });

  test('skips past clicks after a stall but keeps the grid', () => {
    const result = nextClicks(base(), { time: 0, index: 0 }, 1.0, 1.1);
    expect(result.clicks).toHaveLength(1);
    expect(result.clicks[0].time).toBe(1.0);
    expect(result.clicks[0].beat).toBe(2);
    expect(result.cursor).toEqual({ time: 1.5, index: 3 });
  });

  test('returns nothing when the limit is not past the cursor', () => {
    const cursor = { time: 2, index: 3 };
    const result = nextClicks(base(), cursor, 0, 2);
    expect(result.clicks).toEqual([]);
    expect(result.cursor).toEqual(cursor);
  });

  test('wraps the index at the end of the bar', () => {
    const settings = base({ beats: 3, accents: ['accent', 'normal', 'normal'] });
    const result = nextClicks(settings, { time: 0, index: 2 }, 0, 1);
    expect(result.clicks.map((click: { beat: number }) => click.beat)).toEqual([2, 0]);
  });
});
