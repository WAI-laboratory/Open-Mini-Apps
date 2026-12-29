/**
 * Pocket Beat pattern, timing and text model. Pure functions: no DOM and no
 * audio, so every rule here runs in Jest.
 */

export const TRACKS = [
  { id: 'kick', nameKey: 'trackKick', swatch: '#E11D48' },
  { id: 'snare', nameKey: 'trackSnare', swatch: '#D97706' },
  { id: 'hat', nameKey: 'trackHat', swatch: '#0D9488' },
  { id: 'bleep', nameKey: 'trackBleep', swatch: '#8B5CF6' },
];
export const TRACK_COUNT = TRACKS.length;
export const STEPS = 16;

export const BPM_MIN = 60;
export const BPM_MAX = 180;
export const BPM_DEFAULT = 104;
export const SWING_MAX = 0.45;
export const SWING_DEFAULT = 0;

/** One note per four steps: C4, E-flat 4, G4, B-flat 4 (C minor pentatonic). */
export const BLEEP_NOTES = [261.63, 311.13, 392.0, 466.16];

const TRACK_IDS = TRACKS.map((track) => track.id);
const TRACK_LABELS = ['Kick', 'Snare', 'Hat', 'Bleep'];

export function emptyPattern() {
  const pattern = {};
  for (const id of TRACK_IDS) pattern[id] = Array(STEPS).fill(false);
  return pattern;
}

/** Copies a stored pattern into fresh arrays, ignoring anything malformed. */
export function cleanPattern(raw) {
  const pattern = emptyPattern();
  if (!raw || typeof raw !== 'object') return pattern;
  for (const id of TRACK_IDS) {
    const row = raw[id];
    if (!Array.isArray(row)) continue;
    for (let step = 0; step < STEPS; step += 1) pattern[id][step] = Boolean(row[step]);
  }
  return pattern;
}

/** Returns a new pattern with one step flipped. */
export function toggleStep(pattern, trackIndex, step) {
  const next = cleanPattern(pattern);
  const track = TRACKS[trackIndex];
  if (!track || !Number.isInteger(step) || step < 0 || step >= STEPS) return next;
  next[track.id][step] = !next[track.id][step];
  return next;
}

export function clearPattern() {
  return emptyPattern();
}

export function stepCount(pattern) {
  const clean = cleanPattern(pattern);
  let total = 0;
  for (const id of TRACK_IDS) {
    for (const on of clean[id]) if (on) total += 1;
  }
  return total;
}

/** Voices that sound on a step, in track order. */
export function activeTracks(pattern, step) {
  const ids = [];
  if (!pattern || !Number.isInteger(step) || step < 0 || step >= STEPS) return ids;
  for (const id of TRACK_IDS) {
    if (pattern[id] && pattern[id][step]) ids.push(id);
  }
  return ids;
}

/** Frequency of the bleep voice on a step. */
export function bleepNote(step) {
  const n = Number.isFinite(Number(step)) ? Math.trunc(Number(step)) : 0;
  const wrapped = ((n % STEPS) + STEPS) % STEPS;
  return BLEEP_NOTES[Math.floor(wrapped / 4) % BLEEP_NOTES.length];
}

/** The gentle four-on-the-floor beat the app opens with on a fresh install. */
export function starterPattern() {
  const pattern = emptyPattern();
  for (const step of [0, 4, 8, 12]) pattern.kick[step] = true;
  for (const step of [4, 12]) pattern.snare[step] = true;
  for (const step of [2, 6, 10, 14]) pattern.hat[step] = true;
  for (const step of [0, 6, 11]) pattern.bleep[step] = true;
  return pattern;
}

/**
 * Builds a surprise beat that still sounds like a beat: the kick leans on the
 * beats, the snare keeps 2 and 4, hats favor eighths and the bleep stays sparse.
 * `rng` returns numbers in [0, 1) and may be replaced for tests.
 */
export function randomPattern(rng = Math.random) {
  const pattern = emptyPattern();
  const roll = () => {
    const value = Number(rng());
    if (!Number.isFinite(value)) return 0;
    return Math.min(0.999999, Math.max(0, value));
  };

  let kicks = 0;
  for (let step = 0; step < STEPS; step += 1) {
    const chance = step === 0 ? 0.9 : step % 4 === 0 ? 0.55 : step % 2 === 0 ? 0.14 : 0.08;
    if (roll() < chance) {
      pattern.kick[step] = true;
      kicks += 1;
    }
  }
  if (kicks === 0) {
    pattern.kick[0] = true;
    kicks = 1;
  }
  if (kicks === 1) pattern.kick[pattern.kick[8] ? 4 : 8] = true;

  let snares = 0;
  for (let step = 0; step < STEPS; step += 1) {
    const chance = step === 4 || step === 12 ? 0.8 : step % 2 === 1 ? 0.06 : 0.02;
    if (roll() < chance) {
      pattern.snare[step] = true;
      snares += 1;
    }
  }
  if (snares === 0) pattern.snare[roll() < 0.5 ? 4 : 12] = true;

  let hats = 0;
  for (let step = 0; step < STEPS; step += 1) {
    const chance = step % 2 === 0 ? 0.82 : 0.24;
    if (roll() < chance) {
      pattern.hat[step] = true;
      hats += 1;
    }
  }
  if (hats < 4) {
    for (let step = 0; step < STEPS; step += 2) pattern.hat[step] = true;
  }

  let bleeps = 0;
  for (let step = 0; step < STEPS && bleeps < 5; step += 1) {
    if (roll() < 0.2) {
      pattern.bleep[step] = true;
      bleeps += 1;
    }
  }
  if (bleeps === 0) pattern.bleep[Math.floor(roll() * 4) * 4] = true;

  return pattern;
}

export function clampBpm(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return BPM_DEFAULT;
  return Math.min(BPM_MAX, Math.max(BPM_MIN, Math.round(n)));
}

export function clampSwing(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return SWING_DEFAULT;
  return Math.round(Math.min(SWING_MAX, Math.max(0, n)) * 100) / 100;
}

export function cleanSettings(raw) {
  const r = raw && typeof raw === 'object' ? raw : {};
  return { bpm: clampBpm(r.bpm), swing: clampSwing(r.swing) };
}

/**
 * Length of one 16th-note step in seconds. With swing, the first step of each
 * pair is held longer and the second is shortened, while every pair keeps the
 * same total length so the loop never drifts.
 */
export function stepSeconds(step, bpm, swing) {
  const base = 60 / clampBpm(bpm) / 4;
  const s = clampSwing(swing);
  return step % 2 === 0 ? base * (1 + s) : base * (1 - s);
}

/**
 * Schedules every step that starts before `until`, from the cursor forward.
 * Events whose time already passed by more than 20 ms are skipped while the
 * cursor keeps its exact grid time, like the metronome's scheduler.
 */
export function nextSteps(cursor, now, until, bpm, swing) {
  if (!cursor || until <= cursor.time) {
    return { events: [], cursor: cursor || { time: 0, step: 0 } };
  }
  const events = [];
  let time = cursor.time;
  let step = ((Math.trunc(cursor.step) % STEPS) + STEPS) % STEPS;
  let guard = 0;
  while (time < until && guard < STEPS * 8) {
    if (time >= now - 0.02) events.push({ time, step });
    time += stepSeconds(step, bpm, swing);
    step = (step + 1) % STEPS;
    guard += 1;
  }
  return { events, cursor: { time, step } };
}

/** Text the Copy button puts on the clipboard. */
export function patternToText(pattern, settings) {
  const clean = cleanPattern(pattern);
  const cfg = cleanSettings(settings);
  const lines = [`Pocket Beat - ${cfg.bpm} BPM, swing ${Math.round(cfg.swing * 100)}%`];
  TRACKS.forEach((track, index) => {
    const row = clean[track.id].map((on) => (on ? 'x' : '.')).join('');
    lines.push(`${TRACK_LABELS[index].padEnd(5)} |${row}|`);
  });
  return lines.join('\n');
}
