/**
 * Clock math for Timer: countdown formatting, stopwatch laps and Pomodoro
 * phase transitions. Pure functions with no DOM so they can be unit-tested
 * (test/apps/timer.test.ts).
 */

export const SECOND = 1000;
export const MINUTE = 60 * SECOND;
export const HOUR = 60 * MINUTE;

/** Quick-start countdown presets, in minutes. */
export const PRESET_MINUTES = [1, 3, 5, 10, 15, 25, 45, 60];

export const DEFAULT_POMODORO = Object.freeze({
  focus: 25,
  short: 5,
  long: 15,
  longEvery: 4,
  autoStart: true,
});

const clampInt = (value, min, max, fallback) => {
  const number = Number(value);
  if (!Number.isFinite(number)) return fallback;
  return Math.min(max, Math.max(min, Math.round(number)));
};

/** Validates Pomodoro settings; missing or bad fields fall back to defaults. */
export function cleanPomodoro(raw) {
  const source = raw && typeof raw === 'object' ? raw : {};
  return {
    focus: clampInt(source.focus, 1, 180, DEFAULT_POMODORO.focus),
    short: clampInt(source.short, 1, 60, DEFAULT_POMODORO.short),
    long: clampInt(source.long, 1, 120, DEFAULT_POMODORO.long),
    longEvery: clampInt(source.longEvery, 2, 8, DEFAULT_POMODORO.longEvery),
    autoStart: source.autoStart !== false,
  };
}

/** Hours (0–23), minutes (0–59) and seconds (0–59) to milliseconds. */
export function parseDuration(hours, minutes, seconds) {
  const h = clampInt(hours, 0, 23, 0);
  const m = clampInt(minutes, 0, 59, 0);
  const s = clampInt(seconds, 0, 59, 0);
  return h * HOUR + m * MINUTE + s * SECOND;
}

/** "05:00" or "1:05:00" for a countdown; rounds up so it never shows 00:00 early. */
export function formatClock(ms) {
  const safe = Number.isFinite(ms) ? ms : 0;
  const totalSeconds = Math.max(0, Math.ceil(safe / SECOND));
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  const mm = String(minutes).padStart(2, '0');
  const ss = String(seconds).padStart(2, '0');
  return hours > 0 ? `${hours}:${mm}:${ss}` : `${mm}:${ss}`;
}

/** "00:00.00", "01:01.23" or "1:01:01.23" for a stopwatch. */
export function formatStopwatch(ms) {
  const safe = Number.isFinite(ms) ? Math.max(0, ms) : 0;
  const total = Math.floor(safe);
  const centis = Math.floor((total % 1000) / 10);
  const totalSeconds = Math.floor(total / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  const mm = String(minutes).padStart(2, '0');
  const ss = String(seconds).padStart(2, '0');
  const cc = String(centis).padStart(2, '0');
  return hours > 0 ? `${hours}:${mm}:${ss}.${cc}` : `${mm}:${ss}.${cc}`;
}

/** Milliseconds left on a countdown that ends at `endAt`. */
export function countdownRemaining(endAt, now) {
  return Math.max(0, (Number(endAt) || 0) - now);
}

/** Elapsed stopwatch milliseconds from its saved accumulated time and start. */
export function elapsedFrom(stopwatch, now) {
  const saved = stopwatch && typeof stopwatch === 'object' ? stopwatch : {};
  const accumulated = Number.isFinite(saved.accumulatedMs) && saved.accumulatedMs > 0 ? saved.accumulatedMs : 0;
  if (!saved.running) return accumulated;
  const startedAt = Number.isFinite(saved.startedAt) ? saved.startedAt : now;
  return accumulated + Math.max(0, now - startedAt);
}

/** Share of a countdown or session already spent, between 0 and 1. */
export function elapsedFraction(remainingMs, durationMs) {
  if (!(Number.isFinite(durationMs) && durationMs > 0)) return 0;
  const remaining = Math.min(durationMs, Math.max(0, Number.isFinite(remainingMs) ? remainingMs : 0));
  return Math.min(1, Math.max(0, 1 - remaining / durationMs));
}

/** Adds a lap; each lap keeps its split and the running total. */
export function addLap(laps, elapsedMs) {
  const list = Array.isArray(laps) ? laps : [];
  const totalMs = Math.max(0, Math.round(Number.isFinite(elapsedMs) ? elapsedMs : 0));
  const previousTotal = list.length ? list[list.length - 1].totalMs || 0 : 0;
  return [...list, { index: list.length + 1, totalMs, splitMs: Math.max(0, totalMs - previousTotal) }];
}

/** Length of one Pomodoro phase in milliseconds. */
export function phaseDurationMs(settings, phase) {
  const clean = cleanPomodoro(settings);
  if (phase === 'short') return clean.short * MINUTE;
  if (phase === 'long') return clean.long * MINUTE;
  return clean.focus * MINUTE;
}

/** The phase after a completed focus session or break. */
export function nextPhase(phase, completedFocus, settings) {
  const clean = cleanPomodoro(settings);
  const done = Math.max(0, Math.round(Number(completedFocus) || 0));
  if (phase === 'focus') {
    const completed = done + 1;
    return {
      phase: completed % clean.longEvery === 0 ? 'long' : 'short',
      completedFocus: completed,
    };
  }
  return { phase: 'focus', completedFocus: done };
}

/** Skips the current phase without counting a skipped focus session as done. */
export function skipPhase(phase, completedFocus) {
  const done = Math.max(0, Math.round(Number(completedFocus) || 0));
  return phase === 'focus' ? { phase: 'short', completedFocus: done } : { phase: 'focus', completedFocus: done };
}

/** Which focus session of the current long-break round this is (1-based). */
export function focusPosition(completedFocus, longEvery = DEFAULT_POMODORO.longEvery) {
  const every = clampInt(longEvery, 2, 8, DEFAULT_POMODORO.longEvery);
  const done = Math.max(0, Math.round(Number(completedFocus) || 0));
  return (done % every) + 1;
}
