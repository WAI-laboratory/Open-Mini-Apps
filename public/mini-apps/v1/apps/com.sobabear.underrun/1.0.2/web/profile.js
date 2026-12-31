/** Durable profile for Underrun: records, sound preference and checkpoint. */
export const PROFILE_KEY = 'underrun-profile';
export const TOTAL_SECTORS = 3;

function nonNegativeInt(value, fallback = 0) {
  const number = Number(value);
  if (!Number.isFinite(number) || number < 0) return fallback;
  return Math.min(0x7fffffff, Math.round(number));
}

/** Accumulated run totals up to the saved checkpoint sector. */
export function sanitizeRun(value) {
  return {
    sectorsCleared: nonNegativeInt(value?.sectorsCleared),
    systemsRebooted: nonNegativeInt(value?.systemsRebooted),
    kills: nonNegativeInt(value?.kills),
    pickups: nonNegativeInt(value?.pickups),
    elapsedMs: nonNegativeInt(value?.elapsedMs),
  };
}

export function defaultProfile() {
  return {
    bestScore: 0,
    bestTimeMs: 0,
    runs: 0,
    checkpoint: 1,
    checkpointRun: sanitizeRun(null),
    sound: true,
  };
}

export function sanitizeProfile(value) {
  const base = defaultProfile();
  if (!value || typeof value !== 'object') return base;
  const checkpoint = Number(value.checkpoint);
  return {
    bestScore: nonNegativeInt(value.bestScore),
    bestTimeMs: nonNegativeInt(value.bestTimeMs),
    runs: nonNegativeInt(value.runs),
    checkpoint: Number.isInteger(checkpoint) && checkpoint >= 1 && checkpoint <= TOTAL_SECTORS
      ? checkpoint
      : 1,
    checkpointRun: sanitizeRun(value.checkpointRun),
    sound: typeof value.sound === 'boolean' ? value.sound : true,
  };
}

/** Save the next sector (1-based) and the run totals earned up to it. */
export function recordSector(profile, nextSector, run = null) {
  const current = sanitizeProfile(profile);
  const sector = Math.min(TOTAL_SECTORS, Math.max(1, Math.trunc(Number(nextSector) || 1)));
  return {
    ...current,
    checkpoint: sector,
    checkpointRun: run === null ? current.checkpointRun : sanitizeRun(run),
  };
}

export function recordFinish(profile, { score = 0, timeMs = 0 } = {}) {
  const current = sanitizeProfile(profile);
  const safeScore = nonNegativeInt(score);
  const safeTime = nonNegativeInt(timeMs);
  const bestTime = safeTime > 0 && (current.bestTimeMs === 0 || safeTime < current.bestTimeMs)
    ? safeTime
    : current.bestTimeMs;
  return {
    ...current,
    checkpoint: 1,
    checkpointRun: sanitizeRun(null),
    runs: current.runs + 1,
    bestScore: Math.max(current.bestScore, safeScore),
    bestTimeMs: bestTime,
  };
}

/** Run score: 500 per cleared sector, 100 per rebooted system, 10 per kill, 5 per repair. */
export function runScore({ sectorsCleared = 0, systemsRebooted = 0, kills = 0, pickups = 0 } = {}) {
  return Math.max(0, sectorsCleared) * 500
    + Math.max(0, systemsRebooted) * 100
    + Math.max(0, kills) * 10
    + Math.max(0, pickups) * 5;
}
