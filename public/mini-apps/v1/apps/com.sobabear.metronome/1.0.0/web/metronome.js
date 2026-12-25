/**
 * Pure Metronome timing logic. No DOM, no timers: everything here is
 * deterministic so the schedule and tempo math can be unit-tested.
 */

export const BPM_MIN = 30;
export const BPM_MAX = 300;
export const BEATS_MIN = 1;
export const BEATS_MAX = 12;
export const SUBDIVISIONS = [1, 2, 3, 4];
export const LEVELS = ['accent', 'normal', 'mute'];
export const DEFAULT_SETTINGS = {
  bpm: 120,
  beats: 4,
  subdivision: 1,
  accents: ['accent', 'normal', 'normal', 'normal'],
};

export function clampBpm(value) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return 120;
  return Math.min(BPM_MAX, Math.max(BPM_MIN, Math.round(value)));
}

export function cleanSettings(raw) {
  const source = raw && typeof raw === 'object' ? raw : {};
  const bpm = clampBpm(source.bpm);
  const beats =
    Number.isInteger(source.beats) && source.beats >= BEATS_MIN && source.beats <= BEATS_MAX ? source.beats : 4;
  const subdivision = SUBDIVISIONS.includes(source.subdivision) ? source.subdivision : 1;
  let accents;
  if (Array.isArray(source.accents)) {
    accents = Array.from({ length: beats }, (_, index) =>
      LEVELS.includes(source.accents[index]) ? source.accents[index] : 'normal',
    );
  } else {
    accents = Array.from({ length: beats }, (_, index) => (index === 0 ? 'accent' : 'normal'));
  }
  return { bpm, beats, subdivision, accents };
}

export function cycleLevel(level) {
  if (level === 'accent') return 'normal';
  if (level === 'normal') return 'mute';
  if (level === 'mute') return 'accent';
  return 'normal';
}

export function tapTempo(taps) {
  const list = Array.isArray(taps) ? taps : [];
  let start = 0;
  for (let index = 1; index < list.length; index += 1) {
    if (list[index] - list[index - 1] > 2000) start = index;
  }
  const kept = list.slice(start).slice(-6);
  if (kept.length < 2) return { bpm: null, taps: kept };
  const average = (kept[kept.length - 1] - kept[0]) / (kept.length - 1);
  if (average <= 0) return { bpm: null, taps: kept };
  return { bpm: clampBpm(60000 / average), taps: kept };
}

export function nextClicks(settings, cursor, now, until) {
  if (until <= cursor.time) return { clicks: [], cursor };
  const subdivision = settings.subdivision;
  const total = settings.beats * subdivision;
  const interval = 60 / settings.bpm / subdivision;
  const clicks = [];
  let index = ((cursor.index % total) + total) % total;
  let count = 0;
  for (;;) {
    const time = cursor.time + count * interval;
    if (time >= until) break;
    const beat = Math.floor(index / subdivision);
    const sub = index % subdivision;
    const accent = settings.accents?.[beat] ?? 'normal';
    let level;
    if (accent === 'mute') level = 'mute';
    else if (sub > 0) level = 'sub';
    else level = accent === 'accent' ? 'accent' : 'normal';
    if (time >= now - 0.02) clicks.push({ time, beat, sub, level });
    count += 1;
    index = (index + 1) % total;
  }
  return {
    clicks,
    cursor: { time: cursor.time + count * interval, index },
  };
}
