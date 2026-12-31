/**
 * Shots: the things a player can aim at, described once so the rules and the
 * playfield lights agree.
 *
 *   - the shot chain (game.js) lights one shot at a time; making it pays a
 *     growing bonus and lights the next
 *   - the guide lights (art.js) mark what the current mission still needs
 *
 * DOM-free. A shot is a catalog entry: the game event that means "you made
 * it" and where it sits on the table.
 */

const pointsOf = (list, pick = (item) => item) => (list || []).map((item) => ({ id: item.id, x: pick(item).x, y: pick(item).y }));

export const SHOT_CATALOG = {
  'orbit-left': {
    event: 'orbitComplete',
    side: 'left',
    points: () => [{ id: 'orbit-left', x: 30, y: 440 }],
  },
  'orbit-right': {
    event: 'orbitComplete',
    side: 'right',
    points: () => [{ id: 'orbit-right', x: 326, y: 440 }],
  },
  kicker: {
    event: 'saucerCapture',
    points: (table) => pointsOf(table.elements.saucers),
  },
  drops: {
    event: 'dropHit',
    points: (table) => table.elements.dropBanks.flatMap((bank) => pointsOf(bank.targets)),
  },
  standups: {
    event: 'targetHit',
    points: (table) => pointsOf(table.elements.standups),
  },
  spinner: {
    event: 'spinner',
    points: (table) => (table.elements.spinner ? pointsOf([table.elements.spinner]) : []),
  },
  minis: {
    event: 'miniHit',
    points: (table) => pointsOf(table.elements.minis),
  },
  lanes: {
    event: 'laneHit',
    points: (table) => pointsOf(table.elements.topLanes),
  },
  bumpers: {
    event: 'bumperHit',
    points: (table) => pointsOf(table.elements.bumpers),
  },
};

/** Which shots finish each mission type. */
export const MISSION_SHOTS = {
  bumpers: ['bumpers'],
  orbits: ['orbit-left', 'orbit-right'],
  targets: ['standups', 'drops'],
  lanes: ['lanes'],
  drops: ['drops'],
  standups: ['standups'],
  multiball: ['lanes'],
  jackpot: ['orbit-left', 'orbit-right'],
  saucer: ['kicker'],
};

export function shotPoints(table, id) {
  const shot = SHOT_CATALOG[id];
  return shot ? shot.points(table) : [];
}

/** Does this game event mean the shot was made? */
export function shotMatches(id, type, data = {}) {
  const shot = SHOT_CATALOG[id];
  if (!shot || shot.event !== type) return false;
  if (shot.side && data.side !== shot.side) return false;
  return true;
}

/**
 * The next shot to light: never the one just made or already lit, unless it is
 * the only one there is. `rand` is a 0..1 source so the game stays seeded.
 */
export function pickNextShot(ids, { lit = null, last = null } = {}, rand = Math.random) {
  if (!ids || !ids.length) return null;
  const fresh = ids.filter((id) => id !== lit && id !== last);
  const pool = fresh.length ? fresh : ids.filter((id) => id !== lit);
  const choices = pool.length ? pool : ids;
  return choices[Math.min(choices.length - 1, Math.floor(rand() * choices.length))];
}

/**
 * Points to highlight for the active mission: only what it still needs.
 * `progress` is the game's mission progress (ids Set, or orbit sides).
 */
export function guidePoints(table, mission, progress) {
  if (!mission) return [];
  const ids = MISSION_SHOTS[mission.type] || [];
  const done = progress && progress.ids ? progress.ids : null;
  const out = [];
  for (const id of ids) {
    if (mission.type === 'orbits' && progress) {
      if (id === 'orbit-left' && progress.left) continue;
      if (id === 'orbit-right' && progress.right) continue;
    }
    if (mission.type === 'jackpot' && !progress) continue;
    for (const point of shotPoints(table, id)) {
      if (done && done.has(point.id)) continue;
      out.push({ ...point, shot: id });
    }
  }
  return out;
}

export const CHAIN_SHOT_SECONDS = 16;
export const CHAIN_MULTIPLIER_EVERY = 4;
export const CHAIN_MAX_STEP = 6;
