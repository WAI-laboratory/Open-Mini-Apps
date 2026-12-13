/**
 * Merge Drop game state and rules. No DOM.
 *
 * This module owns the fixed-step loop, the merge system, overflow countdown,
 * scoring and the save format. Rendering, sound and storage are separate.
 */

import {
  CONTAINER,
  DROP_COOLDOWN,
  MAX_VALUE,
  MERGE_GRACE,
  OVERFLOW_GRACE,
  OVERFLOW_SECONDS,
  PHYSICS,
  SPAWN_VALUES,
  ballFor,
  clampAim,
  drawSpawn,
  isBallValue,
  isDateKey,
  mergeScore,
  nextChainStep,
  previousUtcDate,
  randomSeed,
  radiusFor,
} from './rules.js';
import { THEME_IDS } from './themes.js';
import { PhysicsWorld, makeBody } from './physics.js';

export const SAVE_VERSION = 1;
export const CLEAR_2048_BONUS = 20_000;
const CONTACT_SLOP = 1.6;
const MAX_BODIES = 220;

const finite = (value) => typeof value === 'number' && Number.isFinite(value);
const whole = (value, fallback = 0) => (finite(value) ? Math.max(0, Math.floor(value)) : fallback);
const uint32 = (value, fallback = 0) => (finite(value) ? Math.floor(value) >>> 0 : fallback);

export function emptyStats() {
  return {
    version: 1,
    bestScore: 0,
    largestBall: 0,
    bestCombo: 0,
    gamesPlayed: 0,
    totalMerges: 0,
    clears2048: 0,
    dailyBestDate: '',
    dailyBestScore: 0,
    dailyStreak: 0,
    dailyLastDate: '',
    dailyGames: 0,
  };
}

export function cleanStats(raw) {
  const stats = emptyStats();
  if (!raw || typeof raw !== 'object') return stats;
  stats.bestScore = whole(raw.bestScore);
  stats.largestBall = isBallValue(raw.largestBall) ? raw.largestBall : 0;
  stats.bestCombo = Math.min(5, whole(raw.bestCombo));
  stats.gamesPlayed = whole(raw.gamesPlayed);
  stats.totalMerges = whole(raw.totalMerges);
  stats.clears2048 = whole(raw.clears2048);
  stats.dailyBestDate = isDateKey(raw.dailyBestDate) ? raw.dailyBestDate : '';
  stats.dailyBestScore = stats.dailyBestDate ? whole(raw.dailyBestScore) : 0;
  stats.dailyStreak = whole(raw.dailyStreak);
  stats.dailyLastDate = isDateKey(raw.dailyLastDate) ? raw.dailyLastDate : '';
  stats.dailyGames = whole(raw.dailyGames);
  return stats;
}

export function cleanSettings(raw) {
  const source = raw && typeof raw === 'object' ? raw : {};
  return {
    sound: source.sound !== false,
    haptics: source.haptics !== false,
    reduceMotion: source.reduceMotion === true,
    theme: THEME_IDS.includes(source.theme) ? source.theme : 'midnight',
  };
}

/**
 * Records a finished run. `stats.totalMerges` is maintained live by the app;
 * this folds the rest into the lifetime records. Daily runs keep their own
 * best and streak, so a lucky practice run never replaces the classic record.
 *
 * `complete: false` is used when a run is abandoned, such as when the player
 * switches mode; the score still counts as a daily best, but the streak does
 * not advance.
 */
export function recordRun(stats, game, { mode = 'classic', date = '', complete = true } = {}) {
  const next = {
    ...stats,
    largestBall: Math.max(stats.largestBall, isBallValue(game.largest) ? game.largest : 0),
    bestCombo: Math.max(stats.bestCombo, Math.min(5, whole(game.bestCombo))),
    gamesPlayed: stats.gamesPlayed + 1,
    clears2048: stats.clears2048 + whole(game.clears2048),
  };

  if (mode === 'daily' && isDateKey(date)) {
    const sameDay = stats.dailyBestDate === date;
    next.dailyBestDate = date;
    next.dailyBestScore = Math.max(sameDay ? stats.dailyBestScore : 0, whole(game.score));
    if (complete) {
      next.dailyGames = stats.dailyGames + 1;
      if (stats.dailyLastDate === date) {
        next.dailyStreak = Math.max(1, stats.dailyStreak);
      } else if (stats.dailyLastDate === previousUtcDate(date)) {
        next.dailyStreak = Math.max(1, stats.dailyStreak) + 1;
      } else {
        next.dailyStreak = 1;
      }
      next.dailyLastDate = date;
    }
    return next;
  }

  next.bestScore = Math.max(stats.bestScore, whole(game.score));
  return next;
}

export class MergeDropGame {
  constructor(seed = randomSeed()) {
    this.version = SAVE_VERSION;
    this.seed = uint32(seed);
    this.rng = this.seed;
    this.world = new PhysicsWorld(CONTAINER.width, CONTAINER.height);
    this.time = 0;
    this.accumulator = 0;
    this.nextId = 1;
    this.chainSeq = 1;
    this.score = 0;
    this.bestCombo = 0;
    this.merges = 0;
    this.clears2048 = 0;
    this.largest = 0;
    this.dropCooldown = 0;
    this.danger = 0;
    this.dangerActive = false;
    this.over = false;
    this.overAt = 0;
    this.needsNewGame = true;
  }

  get bodies() {
    return this.world.bodies;
  }

  get currentRadius() {
    return radiusFor(this.current);
  }

  get canDrop() {
    return !this.over && !this.needsNewGame && this.dropCooldown <= 0;
  }

  /** Safe countdown for the overflow warning, in seconds. */
  get overflowLeft() {
    return Math.max(0, OVERFLOW_SECONDS - this.danger);
  }

  /** Seeds the first current and next balls. */
  start() {
    if (!this.needsNewGame) return this;
    const first = drawSpawn(this.rng);
    const second = drawSpawn(first.seed);
    this.current = first.value;
    this.next = second.value;
    this.rng = second.seed;
    this.needsNewGame = false;
    return this;
  }

  /**
   * Releases the current ball at logical x. Returns the drop event, or null
   * when the input is too early or the game is over.
   */
  dropAt(x) {
    if (!this.canDrop) return null;
    const value = this.current;
    const radius = radiusFor(value);
    const px = clampAim(x, value);
    const py = -radius - 3;
    const body = makeBody({
      id: this.nextId,
      value,
      x: px,
      y: py,
      vy: 150,
      graceUntil: this.time + OVERFLOW_GRACE,
      bornAt: this.time,
    });
    this.nextId += 1;
    this.world.add(body);
    this.largest = Math.max(this.largest, value);
    this.current = this.next;
    const drawn = drawSpawn(this.rng);
    this.next = drawn.value;
    this.rng = drawn.seed;
    this.dropCooldown = DROP_COOLDOWN;
    return { type: 'drop', value, x: px, y: py, id: body.id };
  }

  /** Advances the simulation with wall-clock seconds, using fixed physics steps. */
  update(deltaSeconds) {
    if (this.over || this.needsNewGame) return [];
    const events = [];
    this.accumulator += Math.min(0.12, Math.max(0, Number(deltaSeconds) || 0));
    let steps = 0;
    while (this.accumulator >= PHYSICS.fixedStep && steps < PHYSICS.maxStepCount) {
      this.tick(PHYSICS.fixedStep, events);
      this.accumulator -= PHYSICS.fixedStep;
      steps += 1;
      if (this.over) break;
    }
    if (steps === PHYSICS.maxStepCount && this.accumulator >= PHYSICS.fixedStep) this.accumulator = 0;
    return events;
  }

  tick(dt, events) {
    this.time += dt;
    this.dropCooldown = Math.max(0, this.dropCooldown - dt);

    this.processMerges(events);

    const impacts = this.world.step(dt);
    for (const impact of impacts) {
      events.push({ type: 'impact', ...impact });
    }

    this.processMerges(events);
    this.updateOverflow(dt, events);
  }

  /**
   * Finds touching equal balls in a deterministic order, removes each pair,
   * awards points and creates the next ball. Then repeats, so a new ball can
   * immediately complete its own chain without waiting out a cooldown.
   */
  processMerges(events) {
    let guard = 0;
    while (guard < 64) {
      guard += 1;
      const pairs = this.findPairs();
      if (!pairs.length) return;

      const used = new Set();
      const accepted = [];
      for (const pair of pairs) {
        if (used.has(pair.a.id) || used.has(pair.b.id)) continue;
        used.add(pair.a.id);
        used.add(pair.b.id);
        accepted.push(pair);
      }

      for (const { a, b } of accepted) {
        a.pending = true;
        b.pending = true;
        this.world.remove(a);
        this.world.remove(b);
        this.merges += 1;

        const step = nextChainStep(a, b, this.time);
        const multiplier = Math.min(5, step);
        const midpointX = (a.x * a.mass + b.x * b.mass) / (a.mass + b.mass);
        const midpointY = (a.y * a.mass + b.y * b.mass) / (a.mass + b.mass);
        const momentumX = (a.vx * a.mass + b.vx * b.mass) / (a.mass + b.mass);
        const momentumY = (a.vy * a.mass + b.vy * b.mass) / (a.mass + b.mass);

        if (a.value === MAX_VALUE) {
          const gained = CLEAR_2048_BONUS * multiplier;
          this.score += gained;
          this.clears2048 += 1;
          this.bestCombo = Math.max(this.bestCombo, multiplier);
          this.world.wakeAround(midpointX, midpointY, 120);
          events.push({
            type: 'clear2048',
            x: midpointX,
            y: midpointY,
            value: MAX_VALUE,
            step,
            multiplier,
            gained,
          });
          continue;
        }

        const value = a.value * 2;
        const spec = ballFor(value);
        if (!spec) continue;
        const child = makeBody({
          id: this.nextId,
          value,
          x: midpointX,
          y: Math.min(midpointY, CONTAINER.height - spec.radius),
          vx: momentumX * 0.75,
          vy: momentumY * 0.75 - 18,
          angle: (a.angle + b.angle) / 2,
          angularVelocity: (a.angularVelocity + b.angularVelocity) * 0.35,
          graceUntil: this.time + MERGE_GRACE,
          chainId: this.chainSeq,
          chainStep: step,
          chainAt: this.time,
          bornAt: this.time,
        });
        child.x = Math.max(spec.radius, Math.min(CONTAINER.width - spec.radius, child.x));
        this.nextId += 1;
        this.chainSeq += 1;
        this.world.add(child);
        // Removing the parents can leave a sleeping neighbour unsupported.
        this.world.wakeAround(midpointX, midpointY, spec.radius + 40);
        this.largest = Math.max(this.largest, value);
        const gained = mergeScore(value, step);
        this.score += gained;
        this.bestCombo = Math.max(this.bestCombo, multiplier);
        events.push({
          type: 'merge',
          x: midpointX,
          y: midpointY,
          value,
          from: a.value,
          id: child.id,
          step,
          multiplier,
          gained,
        });
      }
    }
  }

  findPairs() {
    const bodies = this.world.bodies;
    const pairs = [];
    for (let i = 0; i < bodies.length; i += 1) {
      const a = bodies[i];
      if (a.pending) continue;
      for (let j = i + 1; j < bodies.length; j += 1) {
        const b = bodies[j];
        if (b.pending || a.value !== b.value) continue;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const reach = a.radius + b.radius + CONTACT_SLOP;
        const distanceSq = dx * dx + dy * dy;
        if (distanceSq > reach * reach) continue;
        pairs.push({ a, b, distanceSq, lower: Math.min(a.id, b.id), higher: Math.max(a.id, b.id) });
      }
    }
    // Closest contact first; id breaks ties so every device chooses the same pair.
    pairs.sort((p, q) => p.distanceSq - q.distanceSq || p.lower - q.lower || p.higher - q.higher);
    return pairs;
  }

  updateOverflow(dt, events) {
    let above = null;
    for (const body of this.world.bodies) {
      if (body.pending) continue;
      if (this.time < body.graceUntil) continue;
      if (body.y - body.radius < CONTAINER.overflowY) {
        above = body;
        break;
      }
    }
    if (above) {
      if (!this.dangerActive) {
        this.dangerActive = true;
        events.push({ type: 'danger' });
      }
      this.danger += dt;
      if (this.danger >= OVERFLOW_SECONDS && !this.over) {
        this.over = true;
        this.overAt = this.time;
        this.danger = OVERFLOW_SECONDS;
        events.push({ type: 'gameover' });
      }
    } else {
      if (this.dangerActive) events.push({ type: 'safe' });
      this.danger = 0;
      this.dangerActive = false;
    }
  }

  /** Plain snapshot, safe for IndexedDB. */
  snapshot(extra = {}) {
    return {
      version: SAVE_VERSION,
      seed: this.seed,
      rng: this.rng,
      current: this.current,
      next: this.next,
      nextId: this.nextId,
      chainSeq: this.chainSeq,
      score: this.score,
      bestCombo: this.bestCombo,
      merges: this.merges,
      clears2048: this.clears2048,
      largest: this.largest,
      time: Math.round(this.time * 1000) / 1000,
      bodies: this.world.bodies.map((body) => ({
        id: body.id,
        value: body.value,
        x: round(body.x),
        y: round(body.y),
        vx: round(body.vx),
        vy: round(body.vy),
        angle: round(body.angle),
        av: round(body.angularVelocity),
        chainId: body.chainId,
        chainStep: body.chainStep,
        chainAt: round(body.chainAt),
      })),
      ...extra,
    };
  }
}

function round(value) {
  return Math.round(value * 1_000_000) / 1_000_000;
}

export function newGame(seed = randomSeed()) {
  return new MergeDropGame(seed).start();
}

/**
 * Restores a saved game, or returns null when any field is unusable. Unknown
 * extra fields (such as the last aim position) are ignored.
 */
export function restoreGame(raw) {
  if (!raw || typeof raw !== 'object' || raw.version !== SAVE_VERSION) return null;
  if (!Array.isArray(raw.bodies) || raw.bodies.length > MAX_BODIES) return null;
  if (!SPAWN_VALUES.includes(raw.current) || !SPAWN_VALUES.includes(raw.next)) return null;
  if (!finite(raw.seed) || !finite(raw.rng) || !finite(raw.time) || !finite(raw.score) || !finite(raw.nextId)) return null;
  if (raw.time < 0 || raw.time > 1_000_000_000) return null;
  const score = whole(raw.score);
  if (score > 1e12) return null;
  const nextId = whole(raw.nextId, 1);
  if (nextId < 1 || nextId > 1e9) return null;

  const game = new MergeDropGame(uint32(raw.seed));
  game.rng = uint32(raw.rng);
  game.time = raw.time;
  game.current = raw.current;
  game.next = raw.next;
  game.needsNewGame = false;
  game.score = score;
  game.bestCombo = Math.min(5, whole(raw.bestCombo));
  game.merges = whole(raw.merges);
  game.clears2048 = whole(raw.clears2048);
  game.largest = isBallValue(raw.largest) ? raw.largest : 0;
  game.chainSeq = Math.min(1e9, Math.max(1, whole(raw.chainSeq, 1)));
  game.nextId = nextId;

  const ids = new Set();
  const bodies = [];
  for (const saved of raw.bodies) {
    if (!saved || typeof saved !== 'object') return null;
    if (!isBallValue(saved.value) || !finite(saved.id)) return null;
    const id = Math.floor(saved.id);
    if (id <= 0 || id > 1_000_000_000 || ids.has(id)) return null;
    ids.add(id);
    const spec = ballFor(saved.value);
    if (!finite(saved.x) || !finite(saved.y) || !finite(saved.vx) || !finite(saved.vy)) return null;
    if (saved.x < -100 || saved.x > CONTAINER.width + 100 || saved.y < -500 || saved.y > CONTAINER.height + 100) return null;
    if (Math.abs(saved.vx) > 3000 || Math.abs(saved.vy) > 3000) return null;
    const angle = finite(saved.angle) ? saved.angle : 0;
    const av = finite(saved.av) ? saved.av : 0;
    const body = makeBody({
      id,
      value: saved.value,
      x: Math.max(spec.radius, Math.min(CONTAINER.width - spec.radius, saved.x)),
      y: Number.isFinite(saved.y) ? saved.y : 0,
      vx: saved.vx,
      vy: saved.vy,
      angle,
      angularVelocity: av,
      chainId: whole(saved.chainId),
      chainStep: Math.min(5, whole(saved.chainStep)),
      chainAt: finite(saved.chainAt) ? Math.max(0, saved.chainAt) : 0,
      graceUntil: game.time + 0.4,
      bornAt: 0,
    });
    bodies.push(body);
    game.largest = Math.max(game.largest, saved.value);
  }

  bodies.sort((a, b) => a.id - b.id);
  for (const body of bodies) game.world.add(body);
  game.nextId = Math.max(game.nextId, 1, ...bodies.map((body) => body.id + 1));
  game.over = false;
  game.needsNewGame = false;
  return game;
}
