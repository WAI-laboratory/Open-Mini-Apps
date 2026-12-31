/**
 * Pocket Pinball rules engine.
 *
 * Owns one game: the physics world, balls, score, multiplier, combo, missions,
 * multiball, drop banks, skill shots and mode timers. Physics emits plain
 * collision/sensor events; this module decides what they are worth. The renderer
 * and audio layer only read state and consume `drainEvents()`.
 *
 * DOM-free so a whole ball can be played in Jest.
 */

import { PHYSICS_STEP, PhysicsWorld, clamp } from './physics.js';
import { buildTable } from './table.js';
import { tableById } from './tables.js';
import { CHAIN_MAX_STEP, CHAIN_MULTIPLIER_EVERY, CHAIN_SHOT_SECONDS, pickNextShot, shotMatches, shotPoints } from './shots.js';

export const MODE_IDS = ['classic', 'time', 'survival', 'zen'];
export const TIME_ATTACK_SECONDS = 180;
export const STARTING_BALLS = 3;
export const MAX_MULTIPLIER = 10;
export const COMBO_WINDOW = 3.2;
export const SKILL_SHOT_SECONDS = 8;
export const BALL_SAVE_SECONDS = 7;

const MISSION_TYPES = new Set([
  'bumpers',
  'orbits',
  'targets',
  'lanes',
  'drops',
  'standups',
  'multiplier',
  'multiball',
  'jackpot',
  'saucer',
]);

function missionGoal(mission) {
  return mission.goal || 1;
}

function freshMissionProgress(mission) {
  switch (mission.type) {
    case 'bumpers':
    case 'lanes':
    case 'standups':
      return { ids: new Set() };
    case 'orbits':
      return { left: false, right: false };
    case 'targets':
    case 'drops':
    case 'multiball':
    case 'jackpot':
    case 'saucer':
      return { count: 0 };
    case 'multiplier':
      return { value: 0 };
    default:
      return { count: 0 };
  }
}

export function missionValue(progress, type) {
  if (!progress) return 0;
  if (progress.ids) return progress.ids.size;
  if (type === 'orbits') return (progress.left ? 1 : 0) + (progress.right ? 1 : 0);
  if (type === 'multiplier') return progress.value || 0;
  return progress.count || 0;
}

function normalizePower(power) {
  return clamp(Number(power) || 0, 0, 1);
}

export class PinballGame {
  constructor({ tableId = 'neon-arcade', mode = 'classic', seed = 1 } = {}) {
    if (!MODE_IDS.includes(mode)) mode = 'classic';
    this.table = buildTable(tableById(tableId));
    this.mode = mode;
    this.seed = seed >>> 0 || 1;
    this.rng = this.createRng(this.seed ^ 0x9e3779b9);
    this.world = new PhysicsWorld(this.table, { seed: this.seed });
    this.events = [];
    this.reset();
  }

  createRng(seed) {
    let s = seed >>> 0;
    return () => {
      s ^= s << 13;
      s ^= s >>> 17;
      s ^= s << 5;
      return (s >>> 0) / 4294967296;
    };
  }

  reset() {
    this.world.clearBalls();
    this.world.releaseAllFlippers();
    this.world.setDifficulty(0);
    this.score = 0;
    this.phase = 'ready';
    this.started = false;
    this.ballsLeft = this.mode === 'zen' ? Infinity : STARTING_BALLS;
    this.ballNumber = 1;
    this.ballsPlayed = 0;
    this.extraBalls = 0;
    this.extraBallsEarned = 0;
    this.extraBallMilestones = new Set();
    this.multiplier = 1;
    this.combo = 0;
    this.comboTimer = 0;
    this.bestCombo = 0;
    this.bonus = 0;
    this.ballBonusAwarded = false;
    this.missionsCompleted = 0;
    this.missionIndex = 0;
    this.missionCycle = 0;
    this.mission = null;
    this.missionProgress = null;
    this.missionTimer = 0;
    this.lanesLit = new Set();
    this.bumpersHit = new Set();
    this.standupsLit = new Set();
    this.starsLit = new Set();
    this.kickerCaptures = 0;
    this.chainRng = this.createRng(this.seed ^ 0x5bd1e995);
    this.chain = { count: 0, best: 0, lit: null, last: null, timer: 0 };
    this.laneCompletions = 0;
    this.inlanes = { left: false, right: false };
    this.dataLit = new Set();
    this.coreCharged = false;
    this.orbitEntered = { left: -99, right: -99 };
    this.orbitDone = { left: false, right: false };
    this.dropState = new Map();
    this.multiball = false;
    this.multiballCount = 0;
    this.multiballStarted = 0;
    this.skillShot = null;
    this.ballSaveTimer = 0;
    this.ballSaveUsed = false;
    this.pendingSpawn = null;
    this.autoLaunchTimer = 0;
    this.modeTime = 0;
    this.timeLeft = this.mode === 'time' ? TIME_ATTACK_SECONDS : 0;
    this.ballTime = 0;
    this.bestBallTime = 0;
    this.survivalPressure = 0;
    this.survivalTick = 0;
    this.survivalNextRaise = 30;
    this.stats = {
      missionsCompleted: 0,
      jackpots: 0,
      multiballs: 0,
      skillShots: 0,
      saucerCaptures: 0,
      spinnerRevs: 0,
      lanesCompleted: 0,
      bumpers: 0,
      dropTargets: 0,
      orbits: 0,
      extraBalls: 0,
    };
    this.result = null;
    this.clock = 0;
    this.lastScoredAt = 0;
    this.startMission(0);
    this.lightNextShot();
    this.events = [];
  }

  start() {
    this.reset();
    this.startBall();
    return this;
  }

  get activePlay() {
    return this.phase === 'playing' && this.world.ballsInPlay > 0;
  }

  get ballsInPlay() {
    return this.world.balls.length;
  }

  get isOver() {
    return this.phase === 'gameover';
  }

  get missionGoal() {
    return this.mission ? missionGoal(this.mission) : 1;
  }

  get missionValue() {
    return missionValue(this.missionProgress, this.mission ? this.mission.type : '');
  }

  emit(type, data = {}) {
    this.events.push({ type, ...data });
    if (this.chain && this.chain.lit && shotMatches(this.chain.lit, type, data)) this.makeChainShot();
  }

  /** Light the next shot in the chain (not the last one, if there is a choice). */
  lightNextShot() {
    const next = pickNextShot(this.table.chain, this.chain, this.chainRng);
    this.chain.lit = next;
    this.chain.timer = CHAIN_SHOT_SECONDS;
    if (next) this.emit('chainLit', { id: next });
  }

  resetChain() {
    this.chain = { count: 0, best: this.chain ? this.chain.best : 0, lit: null, last: null, timer: 0 };
    this.lightNextShot();
  }

  makeChainShot() {
    const id = this.chain.lit;
    const point = shotPoints(this.table, id)[0] || { x: 200, y: 300 };
    this.chain.count += 1;
    if (this.chain.count > this.chain.best) this.chain.best = this.chain.count;
    this.chain.last = id;
    this.chain.lit = null;
    const step = Math.min(this.chain.count, CHAIN_MAX_STEP);
    const amount = this.awardPoints(this.table.scores.chain * step, { x: point.x, y: point.y, source: 'chain', combo: false });
    this.emit('chainShot', { id, count: this.chain.count, amount, x: point.x, y: point.y });
    if (this.chain.count % CHAIN_MULTIPLIER_EVERY === 0) this.multiplierUp();
    this.lightNextShot();
  }

  drainEvents() {
    const events = this.events;
    this.events = [];
    return events;
  }

  startMission(index) {
    const missions = this.table.missions;
    if (!missions.length) return;
    this.missionIndex = ((index % missions.length) + missions.length) % missions.length;
    this.mission = missions[this.missionIndex];
    this.missionProgress = freshMissionProgress(this.mission);
    this.missionTimer = this.mission.seconds || 0;
    if (this.mission.type === 'multiplier') this.missionProgress.value = this.multiplier;
    this.emit('missionStart', { mission: this.mission, index: this.missionIndex, cycle: this.missionCycle });
  }

  resetDropBanks() {
    this.dropState.clear();
    for (const bank of this.table.elements.dropBanks) {
      const down = new Set();
      this.dropState.set(bank.id, { down, resetTimer: 0 });
      for (const target of bank.targets) this.world.setColliderEnabled(target.id, true);
    }
  }

  startBall({ preserveSave = false } = {}) {
    this.world.clearBalls();
    this.world.releaseAllFlippers();
    this.startBallAtPlunger();
    this.phase = 'launch';
    this.combo = 0;
    this.comboTimer = 0;
    this.bonus = 0;
    this.ballBonusAwarded = false;
    this.ballSaveTimer = 0;
    if (!preserveSave) this.ballSaveUsed = false;
    this.skillShot = null;
    this.orbitEntered = { left: -99, right: -99 };
    this.orbitDone = { left: false, right: false };
    this.inlanes = { left: false, right: false };
    this.standupsLit = new Set();
    this.ballTime = 0;
    this.resetDropBanks();
    if (!this.mission) this.startMission(0);
    this.emit('ballStart', {
      ballNumber: this.ballNumber,
      ballsLeft: this.ballsLeft,
      extraBalls: this.extraBalls,
      mode: this.mode,
    });
  }

  startBallAtPlunger() {
    this.world.spawnLauncherBall();
    this.ballsPlayed += 1;
    this.phase = 'launch';
  }

  scheduleSpawn(delay, options = {}) {
    this.pendingSpawn = {
      delay,
      remaining: delay,
      sameBall: Boolean(options.sameBall),
      autoLaunch: Boolean(options.autoLaunch),
      reason: options.reason || '',
    };
    this.phase = 'between';
  }

  launch(power = 0.62) {
    if (this.phase !== 'launch') return false;
    if (!this.world.ballInLauncher) return false;
    const ball = this.world.launch(normalizePower(power));
    if (!ball) return false;
    this.phase = 'playing';
    this.started = true;
    this.autoLaunchTimer = 0;
    const save = this.mode === 'survival' || this.ballSaveUsed ? 0 : this.mode === 'classic' ? BALL_SAVE_SECONDS : 5;
    this.ballSaveTimer = save;
    const side = this.rng() < 0.5 ? 'left' : 'right';
    this.skillShot = { side, timer: SKILL_SHOT_SECONDS };
    if (!this.mission) this.startMission(0);
    this.emit('launch', {
      power: normalizePower(power),
      ballNumber: this.ballNumber,
      skillSide: side,
    });
    return true;
  }

  pressFlipper(side) {
    this.world.pressFlipper(side);
  }

  releaseFlipper(side) {
    this.world.releaseFlipper(side);
  }

  releaseAllFlippers() {
    this.world.releaseAllFlippers();
  }

  pressPlunger() {
    // The visual/haptic charge is handled by the input layer; the game only
    // needs to know when a press begins so a tap can be detected.
    return this.phase === 'launch';
  }

  awardExtraBall(reason) {
    if (this.extraBallMilestones.has(reason)) return false;
    this.extraBallMilestones.add(reason);
    if (this.mode === 'classic') {
      this.extraBalls += 1;
      this.extraBallsEarned += 1;
      this.stats.extraBalls += 1;
      this.emit('extraBall', { reason, extraBalls: this.extraBalls });
    } else {
      const base = this.table.scores.extraBallPoints;
      const amount = Math.round(base * this.multiplier);
      this.score += amount;
      this.emit('extraBall', { reason, amount, bonusScored: true });
      this.emit('score', { amount, base, x: 200, y: 360, source: 'extraBall' });
      this.checkScoreMilestones();
    }
    return true;
  }

  awardPoints(base, { x = 200, y = 340, source = 'score', combo = true, bonus = 0, label = '' } = {}) {
    let amount = Math.round(base * this.multiplier);
    if (combo) this.registerCombo();
    if (combo && this.combo >= 3) amount += (this.combo - 1) * (this.table.scores.combo || 25);
    this.score += amount;
    this.bonus += bonus;
    this.emit('score', { amount, base, x, y, source, label, multiplier: this.multiplier, combo: this.combo });
    this.checkScoreMilestones();
    return amount;
  }

  registerCombo() {
    this.comboTimer = COMBO_WINDOW;
    this.combo += 1;
    if (this.combo > this.bestCombo) this.bestCombo = this.combo;
    if (this.combo > 0 && this.combo % 5 === 0) {
      this.emit('comboMilestone', { combo: this.combo });
    }
    this.emit('combo', { combo: this.combo, timer: this.comboTimer });
  }

  breakCombo(reason = 'timeout') {
    if (this.combo >= 5) this.emit('comboEnd', { combo: this.combo, best: this.bestCombo, reason });
    this.combo = 0;
    this.comboTimer = 0;
  }

  checkScoreMilestones() {
    if (this.score >= 100000 && !this.extraBallMilestones.has('score100k')) {
      this.awardExtraBall('score100k');
    }
    if (this.score >= 1000000 && !this.extraBallMilestones.has('score1m')) {
      this.awardExtraBall('score1m');
    }
  }

  multiplierUp() {
    if (this.multiplier >= MAX_MULTIPLIER) {
      const base = this.table.scores.maxMultiplier;
      const amount = Math.round(base * this.multiplier);
      this.score += amount;
      this.emit('score', { amount, base, x: 200, y: 570, source: 'maxMultiplier' });
      this.emit('maxMultiplier', { multiplier: this.multiplier });
      return;
    }
    this.multiplier += 1;
    this.emit('multiplier', { multiplier: this.multiplier });
    if (this.mission && this.mission.type === 'multiplier') this.missionProgress.value = this.multiplier;
    this.checkScoreMilestones();
  }

  addMultiballBall(x, y, vx, vy) {
    const ball = this.world.createBall(x, y, { vx, vy });
    ball.age = 0;
    return ball;
  }

  startMultiball() {
    if (this.multiball) {
      const amount = this.awardPoints(this.table.scores.multiballExtend, { x: 200, y: 220, source: 'multiballExtend', combo: true });
      this.emit('multiballExtend', { amount });
      return false;
    }
    this.multiball = true;
    this.multiballStarted = this.clock;
    this.stats.multiballs += 1;
    const spread = this.rng() < 0.5 ? -1 : 1;
    this.addMultiballBall(185, 172, spread * 150, 25);
    this.addMultiballBall(215, 172, -spread * 150, 25);
    this.multiballCount = 3;
    this.lanesLit.clear();
    this.emit('multiball', { count: 3 });
    if (this.mission && this.mission.type === 'multiball') this.missionProgress.count = 1;
    this.checkMission();
    return true;
  }

  endMultiball() {
    if (!this.multiball) return;
    this.multiball = false;
    this.multiballCount = 0;
    this.emit('multiballEnd', {});
  }

  scoreJackpot(source) {
    const amount = this.awardPoints(this.table.scores.jackpot, {
      x: 200,
      y: 300,
      source: 'jackpot',
      combo: false,
      bonus: 0,
    });
    this.stats.jackpots += 1;
    this.emit('jackpot', { amount, source });
    if (this.mission && this.mission.type === 'jackpot') {
      this.missionProgress.count += 1;
      this.checkMission();
    }
    return amount;
  }

  handleWorldEvent(event) {
    switch (event.type) {
      case 'hit':
        this.handleHit(event);
        break;
      case 'sensor':
        this.handleSensor(event);
        break;
      case 'drain':
        this.handleDrain(event);
        break;
      case 'wallHit':
        this.emit('wallHit', { x: event.x, y: event.y, speed: event.speed });
        break;
      case 'flipperHit':
        this.emit('flipperHit', { side: event.side, speed: event.speed, surfaceSpeed: event.surfaceSpeed });
        break;
      case 'ballSearch':
        this.emit('ballSearch', {});
        break;
      case 'ballNudge':
        this.emit('ballNudge', { x: event.x, y: event.y });
        break;
      case 'ballRescued':
        this.emit('ballRescued', { x: event.x, y: event.y });
        break;
      case 'launcherReady':
        if (this.phase === 'playing') {
          this.phase = 'launch';
          this.emit('launcherReady', {});
        }
        break;
      case 'saucerEject':
        this.emit('saucerEject', { x: event.x, y: event.y, id: event.id });
        break;
      default:
        break;
    }
  }

  handleHit(event) {
    const { tag, data, x, y } = event;
    const scores = this.table.scores;
    if (tag === 'bumper') {
      this.stats.bumpers += 1;
      this.emit('bumperHit', { id: event.id, x, y, speed: event.speed });
      this.bumpersHit.add(event.id);
      this.awardPoints(scores.bumper, { x, y, source: 'bumper', bonus: scores.bonusBumper });
      if (this.mission && this.mission.type === 'bumpers') {
        this.missionProgress.ids.add(event.id);
        this.checkMission();
      }
      return;
    }
    if (tag === 'mini') {
      this.emit('miniHit', { id: event.id, x, y, speed: event.speed });
      this.awardPoints(scores.mini, { x, y, source: 'mini', bonus: scores.bonusMini });
      return;
    }
    if (tag === 'sling') {
      this.emit('slingHit', { side: data ? data.side : '', x, y });
      this.awardPoints(scores.sling, { x, y, source: 'sling', bonus: scores.bonusSling });
      return;
    }
    if (tag === 'target') {
      this.handleStandup(event);
      return;
    }
    if (tag === 'drop') {
      this.handleDropTarget(event);
      return;
    }
    if (tag === 'core') {
      this.handleCore(event);
      return;
    }
    if (tag === 'post') {
      this.emit('postHit', { id: event.id, x, y });
    }
  }

  handleStandup(event) {
    const { data, x, y } = event;
    const scores = this.table.scores;
    this.standupsLit.add(event.id);
    this.awardPoints(scores.target, { x, y, source: 'target', bonus: scores.bonusTarget });
    this.emit('targetHit', { id: event.id, x, y, data });
    if (this.mission && this.mission.type === 'targets') {
      this.missionProgress.count += 1;
      this.checkMission();
    }
    if (this.mission && this.mission.type === 'standups') {
      this.missionProgress.ids.add(event.id);
      this.checkMission();
    }
    if (data && data.group && this.table.core && data.group === this.table.core.group) {
      this.dataLit.add(event.id);
      const groupIds = this.table.elements.standups.filter((item) => item.group === data.group).map((item) => item.id);
      if (groupIds.length && groupIds.every((id) => this.dataLit.has(id))) {
        this.coreCharged = true;
        this.emit('coreCharged', {});
      }
    }
  }

  handleDropTarget(event) {
    const bankId = event.data ? event.data.bank : null;
    const targetId = event.data ? event.data.id : event.id;
    const bank = this.table.elements.dropBanks.find((item) => item.id === bankId);
    const state = this.dropState.get(bankId);
    if (!bank || !state || state.down.has(targetId)) return;
    const scores = this.table.scores;
    state.down.add(targetId);
    this.world.setColliderEnabled(event.id, false);
    this.stats.dropTargets += 1;
    this.awardPoints(scores.drop, { x: event.x, y: event.y, source: 'drop', bonus: scores.bonusDrop });
    this.emit('dropHit', { id: targetId, bank: bankId, x: event.x, y: event.y });
    if (this.mission && this.mission.type === 'targets') {
      this.missionProgress.count += 1;
      this.checkMission();
    }
    if (state.down.size >= bank.targets.length) {
      state.resetTimer = 4.2;
      this.awardPoints(scores.bankClear, { x: 200, y: 430, source: 'bankClear', combo: false });
      this.emit('bankClear', { bank: bankId });
      if (this.mission && this.mission.type === 'drops') {
        this.missionProgress.count += 1;
        this.checkMission();
      }
      this.checkScoreMilestones();
    }
  }

  handleCore(event) {
    const { data, x, y } = event;
    this.emit('coreHit', { x, y });
    if (this.coreCharged) {
      this.coreCharged = false;
      this.dataLit.clear();
      const group = this.table.core.group;
      for (const target of this.table.elements.standups) {
        if (target.group === group) this.standupsLit.delete(target.id);
      }
      this.emit('coreDischarged', {});
      this.scoreJackpot('core');
      return;
    }
    this.awardPoints(this.table.scores.core, { x, y, source: 'core', bonus: this.table.scores.bonusCore });
    if (this.mission && this.mission.type === 'targets') {
      this.missionProgress.count += 1;
      this.checkMission();
    }
    if (this.mission && this.mission.type === 'standups') this.checkMission();
    if (this.table.core && this.dataLit.size >= this.table.elements.standups.filter((item) => item.group === this.table.core.group).length) {
      this.coreCharged = true;
      this.emit('coreCharged', {});
    }
  }

  handleSensor(event) {
    const { kind, data, x, y, id } = event;
    const scores = this.table.scores;
    if (kind === 'lane') {
      const laneId = data ? data.id : id;
      const lane = this.table.elements.topLanes.find((item) => item.id === laneId);
      this.awardPoints(scores.lane, { x, y, source: 'lane', bonus: scores.bonusLane });
      this.emit('laneHit', { id: laneId, letter: lane ? lane.letter : '', x, y });
      this.lanesLit.add(laneId);
      if (this.mission && this.mission.type === 'lanes') {
        this.missionProgress.ids.add(laneId);
        this.checkMission();
      }
      if (this.lanesLit.size >= this.table.elements.topLanes.length) {
        this.laneCompletions += 1;
        this.stats.lanesCompleted += 1;
        this.lanesLit.clear();
        this.emit('lanesComplete', {});
        this.awardPoints(this.table.scores.lanesComplete, { x: 200, y: 150, source: 'lanes', combo: false });
        if (!this.multiball) this.startMultiball();
        else this.awardPoints(this.table.scores.lanesMultiball, { x: 200, y: 150, source: 'multiballLanes', combo: false });
      }
      return;
    }
    if (kind === 'star') {
      const starId = data ? data.id : id;
      if (this.starsLit.has(starId)) return;
      this.starsLit.add(starId);
      this.awardPoints(scores.star, { x, y, source: 'star', bonus: scores.bonusStar });
      this.emit('starHit', { id: starId, x, y });
      if (this.starsLit.size >= this.table.elements.stars.length) {
        this.starsLit.clear();
        this.emit('starsComplete', {});
        this.awardPoints(scores.starsComplete, { x: 200, y: 300, source: 'stars', combo: false });
      }
      return;
    }
    if (kind === 'spinner') {
      const revs = event.revs || 1;
      this.stats.spinnerRevs += revs;
      this.emit('spinner', { x, y, revs });
      this.awardPoints(scores.spinner * revs, { x, y, source: 'spinner', bonus: revs * scores.bonusSpinner });
      return;
    }
    if (kind === 'inlane') {
      const side = data ? data.side : 'left';
      if (this.inlanes[side]) return;
      this.inlanes[side] = true;
      this.emit('inlane', { side, x, y });
      this.awardPoints(this.table.scores.inlane, { x, y, source: 'inlane', combo: false });
      if (this.inlanes.left && this.inlanes.right) {
        this.inlanes = { left: false, right: false };
        this.multiplierUp();
        this.emit('inlanesComplete', { multiplier: this.multiplier });
      }
      return;
    }
    if (kind === 'orbitIn') {
      const side = data ? data.side : 'left';
      this.orbitEntered[side] = this.clock;
      this.emit('orbitIn', { side, x, y });
      if (this.skillShot && this.skillShot.side === side && this.skillShot.timer > 0) {
        const amount = this.awardPoints(scores.skill, { x, y, source: 'skill', combo: true });
        this.stats.skillShots += 1;
        this.emit('skillShot', { amount, side });
        this.skillShot = null;
      }
      return;
    }
    if (kind === 'orbitOut') {
      // A loop is complete when one of the orbit entrances was crossed upward
      // recently and the ball then reaches the upper playfield gate.
      const recent = ['left', 'right']
        .filter((orbitSide) => {
          const entered = this.orbitEntered[orbitSide];
          return Number.isFinite(entered) && entered >= 0 && this.clock - entered <= 5;
        })
        .sort((a, b) => this.orbitEntered[b] - this.orbitEntered[a]);
      const side = recent[0];
      if (!side) return;
      this.orbitEntered[side] = -99;
      this.orbitDone[side] = true;
      this.stats.orbits += 1;
      this.emit('orbitComplete', { side, x, y });
      this.awardPoints(scores.orbit, { x, y, source: 'orbit', bonus: scores.bonusOrbit });
      if (this.mission && this.mission.type === 'orbits') {
        this.missionProgress[side] = true;
        this.checkMission();
      }
      if (this.multiball) {
        this.scoreJackpot('orbit');
      }
      return;
    }
    if (kind === 'saucer') {
      this.stats.saucerCaptures += 1;
      this.emit('saucerCapture', { id, x, y });
      const saucer = this.table.elements.saucers.find((item) => item.id === id);
      if (saucer && saucer.multiballEvery) {
        this.kickerCaptures += 1;
        const into = this.kickerCaptures % saucer.multiballEvery;
        if (into === 0) this.startMultiball();
        else this.emit('kickerProgress', { count: into, need: saucer.multiballEvery, x, y });
      }
      this.awardPoints(scores.saucer, { x, y, source: 'saucer', bonus: scores.bonusSaucer });
      if (this.mission && this.mission.type === 'saucer') {
        this.missionProgress.count += 1;
        this.checkMission();
      }
    }
  }

  handleDrain() {
    this.releaseAllFlippers();
    this.emit('drain', { ballsRemaining: this.world.balls.length, multiball: this.multiball });
    this.breakCombo('drain');
    this.skillShot = null;
    if (this.multiball && this.world.balls.length > 0) {
      this.emit('multiballBallLost', { ballsRemaining: this.world.balls.length });
      return;
    }
    if (this.multiball && this.world.balls.length === 0) {
      this.endMultiball();
    }
    this.finishBallTime();
    if (this.ballSaveTimer > 0 && this.mode !== 'survival') {
      this.ballSaveTimer = 0;
      this.ballSaveUsed = true;
      this.emit('ballSaved', {});
      this.scheduleSpawn(0.9, { sameBall: true, reason: 'save' });
      return;
    }
    this.awardEndOfBallBonus();
    this.resetChain();
    if (this.mode === 'zen') {
      this.emit('ballLost', { ballsLeft: Infinity });
      this.scheduleSpawn(1.1, { reason: 'zen' });
      return;
    }
    if (this.mode === 'time') {
      this.emit('ballLost', { ballsLeft: this.ballsLeft });
      if (this.timeLeft <= 0) {
        this.endGame('time');
      } else {
        this.scheduleSpawn(0.8, { reason: 'time', autoLaunch: true });
      }
      return;
    }
    if (this.mode === 'survival') {
      this.emit('ballLost', { ballsLeft: 0 });
      this.endGame('drained');
      return;
    }
    if (this.extraBalls > 0) {
      this.extraBalls -= 1;
      this.emit('extraBallUsed', { extraBalls: this.extraBalls });
      this.scheduleSpawn(1.0, { sameBall: true, reason: 'extra' });
      return;
    }
    this.ballsLeft -= 1;
    this.ballNumber += 1;
    this.emit('ballLost', { ballsLeft: this.ballsLeft });
    if (this.ballsLeft <= 0) {
      this.endGame('outOfBalls');
    } else {
      this.scheduleSpawn(1.15, { reason: 'next' });
    }
  }

  finishBallTime() {
    if (this.ballTime > this.bestBallTime) this.bestBallTime = this.ballTime;
    this.ballTime = 0;
  }

  awardEndOfBallBonus() {
    if (this.ballBonusAwarded) return 0;
    this.ballBonusAwarded = true;
    if (!this.bonus) return 0;
    const amount = Math.round(this.bonus * this.multiplier);
    this.score += amount;
    this.emit('endOfBallBonus', { amount, bonus: this.bonus, multiplier: this.multiplier });
    this.bonus = 0;
    this.checkScoreMilestones();
    return amount;
  }

  checkMission() {
    if (!this.mission) return false;
    if (this.missionValue < this.missionGoal) return false;
    const completed = this.mission;
    const cycleBonus = 1 + this.missionCycle * 0.25;
    const reward = Math.round((completed.reward || this.table.scores.mission) * cycleBonus * this.multiplier);
    this.score += reward;
    this.missionsCompleted += 1;
    this.stats.missionsCompleted += 1;
    this.emit('missionComplete', { mission: completed, reward, total: this.missionsCompleted });
    this.emit('score', { amount: reward, base: completed.reward || this.table.scores.mission, x: 200, y: 300, source: 'mission', combo: false });
    if (this.missionsCompleted === 3) this.awardExtraBall('missions3');
    if (this.missionsCompleted === 6) this.awardExtraBall('missions6');
    this.checkScoreMilestones();
    const next = this.missionIndex + 1;
    if (next >= this.table.missions.length) {
      this.missionCycle += 1;
      const finaleBase = this.table.scores.allMissions * this.missionCycle;
      const finale = Math.round(finaleBase * this.multiplier);
      this.score += finale;
      this.emit('missionsCleared', { cycle: this.missionCycle - 1, amount: finale });
      this.emit('score', { amount: finale, base: finaleBase, x: 200, y: 260, source: 'missionsCleared', combo: false });
      this.startMission(0);
    } else {
      this.startMission(next);
    }
    this.checkScoreMilestones();
    return true;
  }

  updateMission(dt) {
    if (!this.mission) return;
    if (this.mission.type === 'multiplier') this.missionProgress.value = this.multiplier;
    if (this.mission.type === 'multiball' && this.multiball) this.missionProgress.count = 1;
    const timed = this.mission.seconds && this.mode !== 'zen';
    if (timed && this.activePlay) {
      this.missionTimer -= dt;
      if (this.missionTimer <= 0) {
        this.missionTimer = this.mission.seconds;
        this.missionProgress = freshMissionProgress(this.mission);
        if (this.mission.type === 'multiplier') this.missionProgress.value = this.multiplier;
        this.emit('missionTimeout', { mission: this.mission });
      }
    }
    this.checkMission();
  }

  updateDropBanks(dt) {
    for (const [bankId, state] of this.dropState) {
      if (state.resetTimer > 0) {
        state.resetTimer -= dt;
        if (state.resetTimer <= 0) {
          const bank = this.table.elements.dropBanks.find((item) => item.id === bankId);
          if (bank) {
            state.down.clear();
            for (const target of bank.targets) this.world.setColliderEnabled(target.id, true);
            this.emit('bankReset', { bank: bankId });
          }
        }
      }
    }
  }

  updateTimers(dt) {
    this.clock += dt;
    if (!this.started || this.phase === 'gameover' || this.phase === 'ready') {
      this.updateDropBanks(dt);
      return;
    }
    this.modeTime += dt;
    if (this.activePlay) this.ballTime += dt;
    if (this.chain.lit && this.activePlay) {
      this.chain.timer -= dt;
      if (this.chain.timer <= 0) {
        // Nobody is going for it: move the light, keep the chain.
        this.chain.last = this.chain.lit;
        this.lightNextShot();
      }
    }
    if (this.mode === 'time') {
      this.timeLeft = Math.max(0, this.timeLeft - dt);
      if (this.timeLeft <= 0) {
        this.endGame('time');
        return;
      }
    }
    if (this.mode === 'survival') {
      this.survivalTick += dt;
      if (this.survivalTick >= 1) {
        this.survivalTick -= 1;
        this.score += Math.round(this.table.scores.survivalPerSecond * this.multiplier);
      }
      if (this.modeTime >= this.survivalNextRaise) {
        this.survivalNextRaise += 30;
        this.survivalPressure = Math.min(1, this.survivalPressure + 0.08);
        this.world.setDifficulty(this.survivalPressure);
        if (this.multiplier < MAX_MULTIPLIER) {
          this.multiplier += 1;
          this.emit('multiplier', { multiplier: this.multiplier, survival: true });
        }
        this.emit('survivalRaise', { time: this.modeTime, multiplier: this.multiplier });
      }
      this.checkScoreMilestones();
    }
    if (this.autoLaunchTimer > 0 && this.phase === 'launch') {
      this.autoLaunchTimer -= dt;
      if (this.autoLaunchTimer <= 0) this.launch(0.62);
    }
    if (this.comboTimer > 0) {
      this.comboTimer -= dt;
      if (this.comboTimer <= 0) this.breakCombo('timeout');
    }
    if (this.ballSaveTimer > 0 && this.activePlay) {
      this.ballSaveTimer -= dt;
      if (this.ballSaveTimer <= 0) {
        this.ballSaveTimer = 0;
        this.emit('ballSaveEnd', {});
      }
    }
    if (this.skillShot) {
      if (!this.activePlay) {
        // The clock waits while the ball is in the plunger lane.
      } else {
        this.skillShot.timer -= dt;
        if (this.skillShot.timer <= 0) {
          this.skillShot = null;
          this.emit('skillShotExpired', {});
        }
      }
    }
    if (this.pendingSpawn) {
      this.pendingSpawn.remaining -= dt;
      if (this.pendingSpawn.remaining <= 0) {
        const info = this.pendingSpawn;
        this.pendingSpawn = null;
        if (this.mode === 'classic' && !info.sameBall) {
          // ballNumber already advanced when the ball was lost.
        }
        this.startBall({ preserveSave: info.sameBall && info.reason === 'save' });
        if (info.autoLaunch) this.autoLaunchTimer = 0.9;
      }
    }
    this.updateDropBanks(dt);
  }

  update(dt = PHYSICS_STEP) {
    if (this.phase === 'gameover' || this.phase === 'ready') return [];
    const events = this.world.stepFixed(dt);
    for (const event of events) this.handleWorldEvent(event);
    if (this.phase === 'gameover') return this.drainEvents();
    this.updateTimers(dt);
    if (this.phase === 'gameover') return this.drainEvents();
    this.updateMission(dt);
    return this.drainEvents();
  }

  /** Advance the game by a number of seconds at the fixed physics rate. */
  advance(seconds, onStep = null) {
    const steps = Math.max(1, Math.round(seconds / PHYSICS_STEP));
    for (let i = 0; i < steps; i += 1) {
      const events = this.update(PHYSICS_STEP);
      if (onStep) onStep(events);
      if (this.phase === 'gameover') break;
    }
  }

  endGame(reason) {
    if (this.phase === 'gameover') return;
    this.finishBallTime();
    if (!this.ballBonusAwarded) this.awardEndOfBallBonus();
    this.phase = 'gameover';
    this.autoLaunchTimer = 0;
    this.skillShot = null;
    this.world.releaseAllFlippers();
    if (this.multiball) this.endMultiball();
    const duration = Math.round(this.modeTime * 10) / 10;
    this.result = {
      tableId: this.table.id,
      mode: this.mode,
      score: Math.round(this.score),
      missionsCompleted: this.missionsCompleted,
      bestCombo: this.bestCombo,
      duration,
      bestBallTime: Math.round(this.bestBallTime * 10) / 10,
      ballsPlayed: this.ballsPlayed,
      multiballs: this.stats.multiballs,
      jackpots: this.stats.jackpots,
      skillShots: this.stats.skillShots,
      saucerCaptures: this.stats.saucerCaptures,
      spinnerRevs: this.stats.spinnerRevs,
      extraBallsEarned: this.extraBallsEarned,
      reason,
    };
    this.emit('gameOver', { result: this.result });
  }
}

export function createGame(options) {
  return new PinballGame(options).start();
}

export { MISSION_TYPES, missionGoal, freshMissionProgress };
