import {
  addLap,
  cleanPomodoro,
  countdownRemaining,
  DEFAULT_POMODORO,
  elapsedFraction,
  elapsedFrom,
  focusPosition,
  formatClock,
  formatStopwatch,
  HOUR,
  MINUTE,
  nextPhase,
  parseDuration,
  phaseDurationMs,
  PRESET_MINUTES,
  SECOND,
  skipPhase,
} from '../../apps/timer/src/timer.js';

describe('Timer', () => {
  test('formats a countdown, rounding up so it never shows 00:00 early', () => {
    expect(formatClock(0)).toBe('00:00');
    expect(formatClock(1)).toBe('00:01');
    expect(formatClock(500)).toBe('00:01');
    expect(formatClock(61_000)).toBe('01:01');
    expect(formatClock(25 * MINUTE)).toBe('25:00');
    expect(formatClock(HOUR)).toBe('1:00:00');
    expect(formatClock(HOUR + 5 * MINUTE + 9 * SECOND)).toBe('1:05:09');
    expect(formatClock(-500)).toBe('00:00');
    expect(formatClock(NaN)).toBe('00:00');
  });

  test('formats a stopwatch with centiseconds', () => {
    expect(formatStopwatch(0)).toBe('00:00.00');
    expect(formatStopwatch(1230)).toBe('00:01.23');
    expect(formatStopwatch(61_230)).toBe('01:01.23');
    expect(formatStopwatch(HOUR + 61_230)).toBe('1:01:01.23');
    expect(formatStopwatch(-50)).toBe('00:00.00');
  });

  test('parses hours, minutes and seconds into milliseconds', () => {
    expect(parseDuration(0, 0, 0)).toBe(0);
    expect(parseDuration(1, 2, 3)).toBe(HOUR + 2 * MINUTE + 3 * SECOND);
    expect(parseDuration(0, 5, 0)).toBe(5 * MINUTE);
    expect(parseDuration(99, 99, 99)).toBe(23 * HOUR + 59 * MINUTE + 59 * SECOND);
    expect(parseDuration(-1, 'abc', undefined)).toBe(0);
    expect(PRESET_MINUTES).toContain(25);
  });

  test('computes countdown remaining and elapsed fraction', () => {
    expect(countdownRemaining(10_000, 4_000)).toBe(6_000);
    expect(countdownRemaining(10_000, 12_000)).toBe(0);
    expect(countdownRemaining(0, 12_000)).toBe(0);
    expect(elapsedFraction(5_000, 10_000)).toBe(0.5);
    expect(elapsedFraction(10_000, 10_000)).toBe(0);
    expect(elapsedFraction(0, 10_000)).toBe(1);
    expect(elapsedFraction(5, 0)).toBe(0);
    expect(elapsedFraction(-10, 10_000)).toBe(1);
  });

  test('tracks stopwatch elapsed time while running and paused', () => {
    expect(elapsedFrom({ running: false, accumulatedMs: 1200, startedAt: 0 }, 9999)).toBe(1200);
    expect(elapsedFrom({ running: true, accumulatedMs: 1200, startedAt: 5000 }, 8000)).toBe(4200);
    expect(elapsedFrom({ running: true, accumulatedMs: 0, startedAt: 5000 }, 4000)).toBe(0);
    expect(elapsedFrom(null, 8000)).toBe(0);
  });

  test('adds laps with splits and totals', () => {
    const first = addLap([], 10_000);
    expect(first).toEqual([{ index: 1, totalMs: 10_000, splitMs: 10_000 }]);
    const second = addLap(first, 23_450);
    expect(second[1]).toEqual({ index: 2, totalMs: 23_450, splitMs: 13_450 });
    expect(addLap('bad', 5.4)).toEqual([{ index: 1, totalMs: 5, splitMs: 5 }]);
  });

  test('cleans Pomodoro settings with defaults and bounds', () => {
    expect(cleanPomodoro()).toEqual(DEFAULT_POMODORO);
    expect(cleanPomodoro({ focus: 50, short: 10, long: 25, longEvery: 3, autoStart: false })).toEqual({
      focus: 50,
      short: 10,
      long: 25,
      longEvery: 3,
      autoStart: false,
    });
    expect(cleanPomodoro({ focus: 0, short: 999, long: 'abc', longEvery: 99 })).toEqual({
      focus: 1,
      short: 60,
      long: 15,
      longEvery: 8,
      autoStart: true,
    });
    expect(cleanPomodoro({ autoStart: 'no' }).autoStart).toBe(true);
  });

  test('runs focus and break phases in a 4-session round', () => {
    const settings = cleanPomodoro({ focus: 25, short: 5, long: 15, longEvery: 4 });
    expect(phaseDurationMs(settings, 'focus')).toBe(25 * MINUTE);
    expect(phaseDurationMs(settings, 'short')).toBe(5 * MINUTE);
    expect(phaseDurationMs(settings, 'long')).toBe(15 * MINUTE);
    expect(phaseDurationMs(settings, 'weird')).toBe(25 * MINUTE);

    expect(nextPhase('focus', 0, settings)).toEqual({ phase: 'short', completedFocus: 1 });
    expect(nextPhase('focus', 1, settings)).toEqual({ phase: 'short', completedFocus: 2 });
    expect(nextPhase('focus', 2, settings)).toEqual({ phase: 'short', completedFocus: 3 });
    expect(nextPhase('focus', 3, settings)).toEqual({ phase: 'long', completedFocus: 4 });
    expect(nextPhase('short', 4, settings)).toEqual({ phase: 'focus', completedFocus: 4 });
    expect(nextPhase('long', 4, settings)).toEqual({ phase: 'focus', completedFocus: 4 });
    expect(nextPhase('focus', 7, settings)).toEqual({ phase: 'long', completedFocus: 8 });
  });

  test('skips the current phase without counting a focus session', () => {
    expect(skipPhase('focus', 2)).toEqual({ phase: 'short', completedFocus: 2 });
    expect(skipPhase('short', 2)).toEqual({ phase: 'focus', completedFocus: 2 });
    expect(skipPhase('long', 3)).toEqual({ phase: 'focus', completedFocus: 3 });
  });

  test('reports the focus position within a long-break round', () => {
    expect(focusPosition(0, 4)).toBe(1);
    expect(focusPosition(1, 4)).toBe(2);
    expect(focusPosition(3, 4)).toBe(4);
    expect(focusPosition(4, 4)).toBe(1);
    expect(focusPosition(5, 3)).toBe(3);
    expect(focusPosition(-2, 4)).toBe(1);
  });
});
