/**
 * Knight's Life rules: a pure port of Progress Knight's engine
 * (https://github.com/ihtasham42/progress-knight, Unlicense). No DOM.
 */
import {
  eyeRebirthRequirement,
  featureUnlocks,
  itemGroups,
  items,
  jobGroups,
  jobs,
  levels,
  coins,
  skillGroups,
  skills,
} from './content.js';

export { eyeRebirthRequirement, items, jobs, skills };

export const DAYS_PER_YEAR = 365;
export const TICK_MS = 50;
const UPDATES_PER_SECOND = 1000 / TICK_MS;
const BASE_LIFESPAN = 70 * DAYS_PER_YEAR;
const BASE_XP_PER_DAY = 10;
const tasks = { ...jobs, ...skills };
const entities = { ...jobs, ...skills, ...items };
const own = (object, key) => Object.prototype.hasOwnProperty.call(object, key);

// MARK: - Catalog

function groupMembers(groups, entries) {
  const result = Object.fromEntries(Object.keys(groups).map((group) => [group, []]));
  for (const id of Object.keys(entries)) result[entries[id].category].push(id);
  return result;
}

export const groups = { ...jobGroups, ...skillGroups, ...itemGroups };
export const jobCategories = groupMembers(jobGroups, jobs);
export const skillCategories = groupMembers(skillGroups, skills);
export const itemCategories = groupMembers(itemGroups, items);
export const jobIds = Object.keys(jobs);
export const skillIds = Object.keys(skills);
export const taskIds = [...jobIds, ...skillIds];
export const itemIds = Object.keys(items);
export const isJob = (id) => own(jobs, id);
export const isSkill = (id) => own(skills, id);
export const isTask = (id) => own(tasks, id);
export const isProperty = (id) => own(items, id) && items[id].slot === 'property';
export const propertyIds = itemIds.filter(isProperty);
export const equipmentIds = itemIds.filter((id) => !isProperty(id));

const unlocks = { ...featureUnlocks };
for (const [id, group] of Object.entries(groups)) if (group.unlock) unlocks[id] = group.unlock;
for (const [id, entry] of Object.entries(entities)) {
  unlocks[id] =
    entry.unlock ||
    (entry.expense === undefined ? { requirement: levels() } : { requirement: coins(entry.expense * (entry.savingsDays || 0)) });
}
export const requirementIds = Object.keys(unlocks);
export const requirements = {};
export const permanentUnlocks = [];
for (const id of requirementIds) {
  const { requirement, permanent } = unlocks[id];
  if (requirement.type === 'task' && !requirement.levels.every(([task]) => isTask(task))) throw new Error(`Unknown prerequisite for ${id}`);
  requirements[id] = requirement;
  if (permanent) permanentUnlocks.push(id);
}
export const hasRequirement = (id) => own(requirements, id);

// MARK: - State

const untrained = Object.freeze({ level: 0, xp: 0 });
export const trainingFor = (state, id) => state.life.training[id] || untrained;
export const bestLevelFor = (state, id) => state.legacy.bestLevels[id] || 0;

export function newGame() {
  return {
    life: { coins: 0, days: 14 * DAYS_PER_YEAR, job: 'Beggar', skill: 'Concentration', property: 'Homeless', items: [], training: {} },
    legacy: { evil: 0, rebirths: { eye: 0, evil: 0 }, bestLevels: {} },
    settings: { paused: false, timeWarp: true },
    unlocked: {},
  };
}

// MARK: - Modifiers

const modifiers = [
  ...skillIds.flatMap((id) => skills[id].modifiers.map((effect) => ({ source: { kind: 'skill', id }, effect }))),
  ...itemIds.flatMap((id) => items[id].modifiers.map((effect) => ({ source: { kind: 'item', id }, effect }))),
  { source: { kind: 'evil' }, effect: { stat: 'xp', target: { category: 'Dark magic' }, order: 70 } },
].sort((a, b) => (a.effect.order ?? 100) - (b.effect.order ?? 100));

function matches(effect, id) {
  const target = effect.target;
  if (!target) return true;
  if (target.task) return target.task === id;
  if (target.kind) return target.kind === (isJob(id) ? 'job' : 'skill');
  return target.category === tasks[id].category;
}

const xpModifiers = new Map(taskIds.map((id) => [id, modifiers.filter(({ effect }) => effect.stat === 'xp' && matches(effect, id))]));
const incomeModifiers = new Map(jobIds.map((id) => [id, modifiers.filter(({ effect }) => effect.stat === 'income' && matches(effect, id))]));
const globalModifiers = new Map(
  ['expense', 'happiness', 'evilGain', 'lifespan', 'timeWarp'].map((stat) => [stat, modifiers.filter(({ effect }) => effect.stat === stat)]),
);

export function skillEffect(state, id) {
  const { effect } = skills[id];
  const { level } = trainingFor(state, id);
  if (effect.type === 'linear') return 1 + effect.perLevel * level;
  const scaled = Math.log(level + 1) / Math.log(effect.base);
  return Math.max(effect.minimum, 1 + scaled / effect.divisor);
}

export const isItemActive = (state, id) => (isProperty(id) ? state.life.property === id : state.life.items.includes(id));

function sourceMultiplier(state, source) {
  if (source.kind === 'skill') return skillEffect(state, source.id);
  if (source.kind === 'item') return isItemActive(state, source.id) ? items[source.id].effect : 1;
  return state.legacy.evil;
}

const product = (state, active = [], initial = 1) => active.reduce((value, { source }) => value * sourceMultiplier(state, source), initial);

/** The sources that currently change a value, for the "why" breakdown. */
function describeModifiers(state, active = []) {
  return active
    .map(({ source }) => ({ id: source.kind === 'evil' ? 'evil' : source.id, multiplier: sourceMultiplier(state, source) }))
    .filter(({ multiplier }) => multiplier !== 1);
}

export const globalMultiplier = (state, stat, initial = 1) => product(state, globalModifiers.get(stat), initial);
export const happiness = (state) => globalMultiplier(state, 'happiness');
export const evilGain = (state) => globalMultiplier(state, 'evilGain');
export const lifespan = (state) => globalMultiplier(state, 'lifespan', BASE_LIFESPAN);
export const timeWarpMultiplier = (state) => globalMultiplier(state, 'timeWarp');
export const ageInYears = (days) => Math.floor(days / DAYS_PER_YEAR);

// MARK: - Engine

export function requiredAge(state, rule) {
  if (rule.firstLifeValue === undefined) return rule.value;
  const { rebirths, evil, bestLevels } = state.legacy;
  return rebirths.eye > 0 || rebirths.evil > 0 || evil > 0 || Object.keys(bestLevels).length > 0 ? rule.value : rule.firstLifeValue;
}

export function xpRequired(state, id) {
  const { level } = trainingFor(state, id);
  return Math.round(tasks[id].maxXp * (level + 1) * Math.pow(1.01, level));
}

const rebirthXpMultiplier = (state, id) => 1 + bestLevelFor(state, id) / 10;

export function xpGain(state, id) {
  const initial = rebirthXpMultiplier(state, id) * happiness(state);
  return Math.round(BASE_XP_PER_DAY * product(state, xpModifiers.get(id), initial));
}

export function xpBreakdown(state, id) {
  return {
    base: BASE_XP_PER_DAY,
    rebirth: rebirthXpMultiplier(state, id),
    happiness: happiness(state),
    happinessSources: describeModifiers(state, globalModifiers.get('happiness')),
    modifiers: describeModifiers(state, xpModifiers.get(id)),
    total: xpGain(state, id),
  };
}

export function income(state, id = state.life.job) {
  const initial = 1 + Math.log10(trainingFor(state, id).level + 1);
  return Math.round(jobs[id].income * product(state, incomeModifiers.get(id), initial));
}

export const itemExpense = (state, id) => Math.round(items[id].expense * globalMultiplier(state, 'expense'));

export const expense = (state) => state.life.items.reduce((total, id) => total + itemExpense(state, id), itemExpense(state, state.life.property));

export function meetsRequirement(state, id) {
  const rule = requirements[id];
  if (!rule || state.unlocked[id]) return true;
  switch (rule.type) {
    case 'age':
      return ageInYears(state.life.days) >= requiredAge(state, rule);
    case 'evil':
      return state.legacy.evil >= rule.value;
    case 'coins':
      return state.life.coins >= rule.value;
    case 'task':
      return rule.levels.every(([task, level]) => trainingFor(state, task).level >= level);
    default:
      return false;
  }
}

export function updateUnlocks(state) {
  const fresh = requirementIds.filter((id) => !state.unlocked[id] && meetsRequirement(state, id));
  if (fresh.length === 0) return state;
  return { ...state, unlocked: { ...state.unlocked, ...Object.fromEntries(fresh.map((id) => [id, true])) } };
}

export function nextAutoSkill(state, skipped = []) {
  let lowest;
  for (const id of skillIds) {
    if (!meetsRequirement(state, id) || skipped.includes(id)) continue;
    if (!lowest || trainingFor(state, id).level < trainingFor(state, lowest).level) lowest = id;
  }
  return lowest;
}

function nextJob(state) {
  const path = jobCategories[jobs[state.life.job].category];
  const next = path[path.indexOf(state.life.job) + 1];
  return next && meetsRequirement(state, next) ? next : state.life.job;
}

/** In-game days per real second. */
export function speed(state) {
  if (state.settings.paused || state.life.days >= lifespan(state)) return 0;
  return 4 * (state.settings.timeWarp ? timeWarpMultiplier(state) : 1);
}

function train(state, id, rate) {
  if (rate === 0) return;
  const current = trainingFor(state, id);
  const xp = current.xp + (xpGain(state, id) * rate) / UPDATES_PER_SECOND;
  if (xp === 0 && current.level === 0) return;
  const task = { level: current.level, xp };
  state.life.training[id] = task;
  let target = xpRequired(state, id);
  if (task.xp < target) return;
  let excess = task.xp - target;
  while (excess >= 0) {
    task.level += 1;
    target = xpRequired(state, id);
    if (!Number.isFinite(target)) {
      task.xp = excess;
      return;
    }
    excess -= target;
  }
  task.xp = target + excess;
}

/** Advances the game by one 50 ms tick. */
export function tick(previous, { autoPromote = false, autoLearn = false, autoSkill } = {}) {
  const state = { ...previous, life: { ...previous.life, training: { ...previous.life.training } } };
  state.life.days = Math.min(state.life.days + speed(state) / UPDATES_PER_SECOND, lifespan(state));
  if (autoPromote) state.life.job = nextJob(state);
  if (autoLearn && autoSkill && meetsRequirement(state, autoSkill)) state.life.skill = autoSkill;

  train(state, state.life.job, speed(state));
  state.life.coins += (income(state) * speed(state)) / UPDATES_PER_SECOND;
  train(state, state.life.skill, speed(state));
  state.life.coins -= (expense(state) * speed(state)) / UPDATES_PER_SECOND;
  if (state.life.coins < 0) {
    state.life.coins = 0;
    state.life.property = 'Homeless';
    state.life.items = [];
  }
  state.life.days = Math.min(state.life.days, lifespan(state));
  return updateUnlocks(state);
}

/**
 * Runs `ticks` ticks with automation, rescanning the auto-learn skill once a
 * second like the original. Stops early when nothing can change.
 */
export function advance(state, ticks, automation = {}) {
  const { autoPromote = false, autoLearn = false, skippedSkills = [] } = automation;
  let next = state;
  let autoSkill = autoLearn ? nextAutoSkill(next, skippedSkills) : undefined;
  for (let i = 0; i < ticks; i += 1) {
    if (speed(next) === 0) {
      // Time stands still, but automation can still pick the next job or skill.
      if (autoPromote || autoLearn) next = tick(next, { autoPromote, autoLearn, autoSkill });
      break;
    }
    next = tick(next, { autoPromote, autoLearn, autoSkill });
    if (autoLearn && (i + 1) % UPDATES_PER_SECOND === 0) autoSkill = nextAutoSkill(next, skippedSkills);
  }
  return next;
}

export function rebirth(state, embraceEvil) {
  const rule = embraceEvil ? 'Rebirth note 3' : 'Rebirth note 2';
  if (!meetsRequirement(state, rule)) return state;
  const fresh = newGame();
  if (!embraceEvil) {
    for (const id of taskIds) {
      const best = Math.max(trainingFor(state, id).level, bestLevelFor(state, id));
      if (best > 0) fresh.legacy.bestLevels[id] = best;
    }
  }
  fresh.unlocked = Object.fromEntries(permanentUnlocks.filter((id) => state.unlocked[id]).map((id) => [id, true]));
  fresh.settings = state.settings;
  fresh.legacy.rebirths = {
    eye: state.legacy.rebirths.eye + Number(!embraceEvil),
    evil: state.legacy.rebirths.evil + Number(embraceEvil),
  };
  fresh.legacy.evil = state.legacy.evil + (embraceEvil ? evilGain(state) : 0);
  return updateUnlocks(fresh);
}

// MARK: - Actions

export const selectJob = (state, id) => (isJob(id) && meetsRequirement(state, id) ? { ...state, life: { ...state.life, job: id } } : state);
export const selectSkill = (state, id) => (isSkill(id) && meetsRequirement(state, id) ? { ...state, life: { ...state.life, skill: id } } : state);

export function selectProperty(state, id) {
  if (!isProperty(id) || !meetsRequirement(state, id)) return state;
  if (state.life.property !== id && state.life.coins < itemExpense(state, id)) return state;
  return { ...state, life: { ...state.life, property: id } };
}

export function toggleItem(state, id) {
  if (!equipmentIds.includes(id)) return state;
  const active = state.life.items.includes(id);
  if (!active && (!meetsRequirement(state, id) || state.life.coins < itemExpense(state, id))) return state;
  const list = active ? state.life.items.filter((item) => item !== id) : [...state.life.items, id];
  return { ...state, life: { ...state.life, items: list } };
}

export const togglePause = (state) => ({ ...state, settings: { ...state.settings, paused: !state.settings.paused } });
export const toggleWarp = (state) => ({ ...state, settings: { ...state.settings, timeWarp: !state.settings.timeWarp } });

/** The first locked entry in a list: the next thing to aim for. */
export const nextLocked = (state, ids) => ids.find((id) => !state.unlocked[id]);

/** What is still missing for a requirement, as plain data for the UI. */
export function missing(state, id) {
  const rule = requirements[id];
  if (!rule) return [];
  switch (rule.type) {
    case 'age':
      return [{ kind: 'age', value: requiredAge(state, rule) }];
    case 'evil':
      return [{ kind: 'evil', value: rule.value, have: state.legacy.evil }];
    case 'coins':
      return [{ kind: 'coins', value: rule.value, have: state.life.coins }];
    default:
      return rule.levels
        .map(([task, level]) => ({ kind: 'task', task, value: level, have: trainingFor(state, task).level }))
        .filter((part) => part.have < part.value);
  }
}

// Show a reachable step, including the prerequisite for a locked skill.
export function knightGoal(state) {
  const path = ['Beggar', 'Squire', 'Footman', 'Veteran footman', 'Knight'];
  const at = path.indexOf(state.life.job);
  if (at < 0 || at === path.length - 1) return null;
  const job = path[at + 1];
  if (meetsRequirement(state, job)) return { job };
  const needs = missing(state, job);
  const next = needs.find((part) => isSkill(part.task)) || needs[0];
  const step = meetsRequirement(state, next.task) ? next : missing(state, next.task)[0];
  return { job, task: step.task, level: step.value };
}

// MARK: - Saving

const number = (value, fallback = 0) => (typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : fallback);
const pick = (value, ids, fallback) => (ids.includes(value) ? value : fallback);

/**
 * Rebuilds a state from stored data, dropping anything unknown, so a damaged
 * or older save still opens. Returns a new game for nothing usable.
 */
export function restore(raw) {
  const fresh = newGame();
  if (!raw || typeof raw !== 'object' || !raw.life || !raw.legacy) return fresh;
  const life = raw.life;
  const legacy = raw.legacy;
  const state = {
    life: {
      coins: number(life.coins),
      days: number(life.days, fresh.life.days),
      job: pick(life.job, jobIds, 'Beggar'),
      skill: pick(life.skill, skillIds, 'Concentration'),
      property: pick(life.property, propertyIds, 'Homeless'),
      items: Array.isArray(life.items) ? [...new Set(life.items.filter((id) => equipmentIds.includes(id)))] : [],
      training: {},
    },
    legacy: {
      evil: number(legacy.evil),
      rebirths: {
        eye: Math.floor(number(legacy.rebirths && legacy.rebirths.eye)),
        evil: Math.floor(number(legacy.rebirths && legacy.rebirths.evil)),
      },
      bestLevels: {},
    },
    settings: {
      paused: Boolean(raw.settings && raw.settings.paused),
      timeWarp: !(raw.settings && raw.settings.timeWarp === false),
    },
    unlocked: {},
  };
  const training = life.training || {};
  const best = legacy.bestLevels || {};
  for (const id of taskIds) {
    const entry = training[id];
    if (entry && (number(entry.level) > 0 || number(entry.xp) > 0)) state.life.training[id] = { level: Math.floor(number(entry.level)), xp: number(entry.xp) };
    if (number(best[id]) > 0) state.legacy.bestLevels[id] = Math.floor(number(best[id]));
  }
  for (const id of requirementIds) if (raw.unlocked && raw.unlocked[id] === true) state.unlocked[id] = true;
  const unlocked = updateUnlocks(state);
  return meetsRequirement(unlocked, unlocked.life.skill) ? unlocked : { ...unlocked, life: { ...unlocked.life, skill: 'Concentration' } };
}

// MARK: - Formatting

const SUFFIXES = ['', 'k', 'M', 'B', 'T', 'q', 'Q', 'Sx', 'Sp', 'Oc'];

export function shortNumber(value) {
  if (value < 1000) return String(Math.floor(value));
  const tier = Math.floor(Math.log10(value) / 3);
  return SUFFIXES[tier] ? (value / Math.pow(1000, tier)).toFixed(1) + SUFFIXES[tier] : value.toExponential(1);
}

export const DENOMINATIONS = [
  { id: 'emerald', size: 100000000 },
  { id: 'platinum', size: 1000000 },
  { id: 'gold', size: 10000 },
  { id: 'silver', size: 100 },
  { id: 'copper', size: 1 },
];

/** Splits coins into denominations, largest first, dropping zeros: [{ id, amount }]. */
export function splitCoins(value) {
  let remaining = Math.floor(Math.max(0, value));
  const parts = [];
  for (const { id, size } of DENOMINATIONS) {
    const amount = Math.floor(remaining / size);
    remaining %= size;
    if (amount > 0) parts.push({ id, amount });
  }
  return parts.length ? parts : [{ id: 'copper', amount: 0 }];
}
