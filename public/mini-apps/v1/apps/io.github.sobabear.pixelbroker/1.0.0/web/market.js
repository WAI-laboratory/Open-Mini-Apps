/**
 * Pixel Broker — deterministic random numbers and the Morning Wire.
 *
 * News is generated at the start of each trading day and pays off at that
 * day's closing bell. Reliable wire stories carry a signed effect; rumors are
 * right about 70% of the time and carry a smaller move when they fizzle.
 */

import {
  NEWS_TEMPLATES,
  RUMOR_RELIABILITY,
  SCENARIO_IDS,
  STOCK_BY_ID,
  STOCK_IDS,
  clamp,
  round4,
} from './config.js';

/** Seed a mulberry32 stream from a 32-bit integer. */
export function makeRngState(seed) {
  let value = (Number(seed) >>> 0) || 0x9e3779b9;
  value = Math.imul(value ^ (value >>> 16), 0x7feb352d) >>> 0;
  value = Math.imul(value ^ (value >>> 15), 0x846ca68b) >>> 0;
  value = (value ^ (value >>> 16)) >>> 0;
  return value || 0x9e3779b9;
}

/** Advance `state.rngState` and return a float in [0, 1). */
export function nextRandom(state) {
  state.rngState = (state.rngState + 0x6d2b79f5) >>> 0;
  let t = state.rngState;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

/** A roughly normal draw, clamped so one freak roll cannot blow up a run. */
export function gaussian(state) {
  let u = 0;
  while (u === 0) u = nextRandom(state);
  const v = nextRandom(state);
  return clamp(Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v), -3, 3);
}

export function pickRandom(state, items) {
  return items[Math.min(items.length - 1, Math.floor(nextRandom(state) * items.length))];
}

export function randomSeed() {
  try {
    if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
      const buffer = new Uint32Array(1);
      crypto.getRandomValues(buffer);
      return buffer[0] || 1;
    }
  } catch {
    // fall through to time + math
  }
  return ((Date.now() & 0xffffffff) ^ Math.floor(Math.random() * 0xffffffff)) >>> 0 || 1;
}

export function scenarioFor(state) {
  return SCENARIO_IDS.includes(state.scenarioId) ? state.scenarioId : 'rookie';
}

const BASE_WEIGHTS = {
  stockUp: 25,
  stockDown: 23,
  marketUp: 12,
  marketDown: 12,
  rotationDefensive: 7,
  rotationRiskOn: 7,
};

const CATEGORY_TEMPLATES = {
  stockUp: ['stockUp1', 'stockUp2', 'stockUp3'],
  stockDown: ['stockDown1', 'stockDown2', 'stockDown3'],
  marketUp: ['marketUp1', 'marketUp2'],
  marketDown: ['marketDown1', 'marketDown2'],
  rotationDefensive: ['rotationDefensive'],
  rotationRiskOn: ['rotationRiskOn'],
  rumorUp: ['rumorUp'],
  rumorDown: ['rumorDown'],
};

/** Category weights, tuned so all events appear and rumors stay spicy. */
export function categoryWeights(rumorChance = 0.15) {
  const chance = clamp(Number(rumorChance) || 0, 0, 0.45);
  const reliableTotal = Object.values(BASE_WEIGHTS).reduce((sum, weight) => sum + weight, 0);
  const reliableScale = ((1 - chance) * 100) / reliableTotal;
  const weights = Object.fromEntries(
    Object.entries(BASE_WEIGHTS).map(([category, weight]) => [category, weight * reliableScale]),
  );
  // Rumors take exactly `chance` of the total mass, split evenly up and down.
  weights.rumorUp = (chance * 100) / 2;
  weights.rumorDown = (chance * 100) / 2;
  return weights;
}

function pickCategory(state, weights) {
  const entries = Object.entries(weights);
  const total = entries.reduce((sum, [, weight]) => sum + weight, 0);
  let roll = nextRandom(state) * total;
  for (const [category, weight] of entries) {
    roll -= weight;
    if (roll < 0) return category;
  }
  return entries[entries.length - 1][0];
}

function chooseTemplate(state, category) {
  const all = CATEGORY_TEMPLATES[category] || [];
  const recent = Array.isArray(state.recentNews) ? state.recentNews : [];
  const fresh = all.filter((id) => !recent.slice(-3).includes(id));
  return pickRandom(state, fresh.length ? fresh : all);
}

function chooseTarget(state) {
  const recentTargets = Array.isArray(state.recentTargets) ? state.recentTargets.slice(-2) : [];
  const fresh = STOCK_IDS.filter((id) => !recentTargets.includes(id));
  return pickRandom(state, fresh.length ? fresh : STOCK_IDS);
}

function emptyEffects() {
  return Object.fromEntries(STOCK_IDS.map((id) => [id, 0]));
}

/**
 * Build the news item for the current trading day and update the recent
 * history kept on `state`. Effects are decimal returns added at the close.
 */
export function generateNews(state, scenario) {
  const weights = categoryWeights(scenario.rumorChance);
  let category = pickCategory(state, weights);
  let templateId = chooseTemplate(state, category);
  // Keep a little more variety: reroll once if the same headline just ran.
  if (Array.isArray(state.recentNews) && state.recentNews.slice(-1).includes(templateId)) {
    category = pickCategory(state, weights);
    templateId = chooseTemplate(state, category);
  }
  const template = NEWS_TEMPLATES[templateId];
  const effects = emptyEffects();
  const strength = scenario.eventStrength;
  let target = null;
  let reliability = 1;
  let truth = null;
  let tone = template.tone;

  if (category === 'stockUp' || category === 'stockDown') {
    target = chooseTarget(state);
    const sign = category === 'stockUp' ? 1 : -1;
    const move = (0.055 + nextRandom(state) * 0.035) * strength;
    effects[target] = round4(sign * move);
  } else if (category === 'marketUp' || category === 'marketDown') {
    const sign = category === 'marketUp' ? 1 : -1;
    const move = (0.022 + nextRandom(state) * 0.016) * strength;
    for (const id of STOCK_IDS) effects[id] = round4(sign * move * STOCK_BY_ID[id].beta);
  } else if (category === 'rotationDefensive') {
    const defense = (0.02 + nextRandom(state) * 0.014) * strength;
    const riskOff = (0.022 + nextRandom(state) * 0.014) * strength;
    effects.BREW = round4(defense);
    effects.GRID = round4(defense * 1.15);
    effects.PIXL = round4(-riskOff * 0.45);
    effects.BOLT = round4(-riskOff * 0.9);
    effects.LUNA = round4(-riskOff * 0.35);
  } else if (category === 'rotationRiskOn') {
    const defense = (0.02 + nextRandom(state) * 0.014) * strength;
    const riskOn = (0.022 + nextRandom(state) * 0.014) * strength;
    effects.PIXL = round4(riskOn * 0.85);
    effects.BOLT = round4(riskOn);
    effects.LUNA = round4(riskOn * 0.7);
    effects.BREW = round4(-defense * 0.45);
    effects.GRID = round4(-defense * 0.6);
  } else {
    target = chooseTarget(state);
    const sign = category === 'rumorUp' ? 1 : -1;
    const move = (0.06 + nextRandom(state) * 0.035) * strength;
    reliability = RUMOR_RELIABILITY;
    truth = nextRandom(state) < RUMOR_RELIABILITY;
    effects[target] = round4(truth ? sign * move : -sign * move * 0.25);
    tone = template.tone;
  }

  const news = {
    templateId,
    kind: template.kind,
    tone,
    target,
    reliability,
    truth,
    effects,
  };

  state.recentNews = [...(Array.isArray(state.recentNews) ? state.recentNews : []), templateId].slice(-4);
  state.recentTargets = target
    ? [...(Array.isArray(state.recentTargets) ? state.recentTargets : []), target].slice(-2)
    : Array.isArray(state.recentTargets)
      ? state.recentTargets
      : [];
  return news;
}

/** Basic validation used by restoreRun. */
export function isValidNews(news) {
  if (!news || typeof news !== 'object') return false;
  if (!NEWS_TEMPLATES[news.templateId]) return false;
  if (!news.effects || typeof news.effects !== 'object') return false;
  for (const id of STOCK_IDS) {
    if (!Number.isFinite(news.effects[id])) return false;
  }
  if (news.target !== null && news.target !== undefined && !STOCK_BY_ID[news.target]) return false;
  if (!Number.isFinite(news.reliability)) return false;
  return true;
}
