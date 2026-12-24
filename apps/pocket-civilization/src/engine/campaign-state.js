/**
 * Campaign state constants and pure validation. This module imports only the
 * dependency-free rules data so every other module can depend on it without
 * creating a cycle.
 */

import {
  DIFFICULTIES, INSPIRATIONS, NATIONS, WONDER_TYPES,
} from './campaign-rules.js';

export const TURN_TICKS = 90;
export const LAST_TURN = 160;
// Tuned by measuring rival-only 160-turn runs under the package C balance rules
// (median first-reach turn 139 across the five target seeds, 2026-12-24 recheck).
export const SCIENCE_TARGET = 28;

const TECH_KEYS = Object.freeze([
  'agriculture', 'construction', 'mining', 'transport', 'trade', 'medicine', 'military', 'governance',
]);

const PRODUCTION_ITEMS = Object.freeze([
  'house', 'farm', 'lumberCamp', 'mine', 'storage', 'market',
  'workshop', 'blacksmith', 'barracks', 'watchtower', 'harbor', 'townHall', 'castle',
]);
const UNIT_ITEMS = Object.freeze(['scout', 'warriors', 'settlers']);
const WEALTH_ITEMS = Object.freeze(['wealth']);
const ALL_PRODUCTION_ITEMS = Object.freeze([...PRODUCTION_ITEMS, ...WONDER_TYPES, ...UNIT_ITEMS, ...WEALTH_ITEMS]);
export const TEMPER_VALUES = Object.freeze(['bold', 'balanced', 'calm']);

const OFFER_KINDS = Object.freeze(['trade', 'alliance', 'peace']);
const OUTCOME_RESULTS = Object.freeze(['victory', 'defeat']);
const OUTCOME_KINDS = Object.freeze(['domination', 'science', 'score', 'conquered']);

function int(value, fallback = 0) {
  return typeof value === 'number' && Number.isFinite(value) ? Math.floor(value) : fallback;
}

function positiveInt(value, fallback = 0) {
  return Math.max(0, int(value, fallback));
}

export function isLead(world) {
  return Boolean(world && world.mode === 'lead' && world.campaign);
}

export function isPlayer(world, kingdomId) {
  if (!isLead(world)) return false;
  return world.campaign.kingdomId === kingdomId;
}

export function playerKingdom(world) {
  if (!isLead(world)) return null;
  const kingdomId = world.campaign.kingdomId;
  const list = Array.isArray(world.kingdoms) ? world.kingdoms : [];
  return list.find((kingdom) => kingdom && kingdom.id === kingdomId) || null;
}

export function createCampaignState(kingdomId) {
  return {
    kingdomId,
    turn: 1,
    turnStartTick: 0,
    lastEventId: 0,
    research: null,
    production: {},
    offers: [],
    rivalCapitals: [],
    outcome: null,
    met: [],
    tempers: {},
    nations: {},
    locale: 'en',
    difficulty: 'normal',
    wonders: {},
    rivalWonders: {},
    inspirations: {},
  };
}

/** Deterministic rival personalities from the world seed and kingdom order. */
export function campaignTempers(world, playerId) {
  const rivals = (Array.isArray(world?.kingdoms) ? world.kingdoms : [])
    .filter((kingdom) => kingdom && kingdom.active && kingdom.id !== playerId);
  const out = {};
  let hasBold = false;
  rivals.forEach((kingdom, index) => {
    let h = ((Number(world?.seed) || 0) >>> 0)
      ^ Math.imul((kingdom.id || 0) + 1, 0x9e3779b1)
      ^ Math.imul(index + 1, 0x85ebca6b);
    h = Math.imul(h ^ (h >>> 16), 0x7feb352d) >>> 0;
    h ^= h >>> 15;
    h = Math.imul(h, 0x846ca68b) >>> 0;
    h ^= h >>> 16;
    const temper = TEMPER_VALUES[(h >>> 0) % TEMPER_VALUES.length];
    out[kingdom.id] = temper;
    if (temper === 'bold') hasBold = true;
  });
  if (!hasBold && rivals.length) out[rivals[0].id] = 'bold';
  return out;
}

function cleanOffer(raw, world, playerId, seenIds, seenPairs) {
  if (!raw || typeof raw !== 'object') return null;
  const id = positiveInt(raw.id, 0);
  const kingdomId = positiveInt(raw.kingdomId, 0);
  const kind = OFFER_KINDS.includes(raw.kind) ? raw.kind : null;
  const turn = positiveInt(raw.turn, 0);
  if (!id || !kingdomId || kingdomId === playerId || !kind || !turn) return null;
  if (seenIds.has(id)) return null;
  const pairKey = `${kingdomId}:${kind}`;
  if (seenPairs.has(pairKey)) return null;
  const kingdom = Array.isArray(world.kingdoms)
    ? world.kingdoms.find((candidate) => candidate && candidate.id === kingdomId && candidate.active)
    : null;
  if (!kingdom) return null;
  seenIds.add(id);
  seenPairs.add(pairKey);
  return { id, kingdomId, kind, turn };
}

function entriesOf(raw) {
  return raw && typeof raw === 'object' && !Array.isArray(raw) ? Object.entries(raw) : [];
}

/** Nations, difficulty, wonders and inspirations. Campaigns saved by 1.1.0 have none of these. */
function cleanRules(raw, world, activeRivals) {
  const nations = {};
  for (const [id, key] of entriesOf(raw.nations)) {
    if (Object.hasOwn(NATIONS, key) && (world.kingdoms || []).some((kingdom) => kingdom?.id === Number(id))) nations[id] = key;
  }
  const wonders = {};
  const rivalWonders = {};
  for (const [type, id] of entriesOf(raw.wonders)) {
    // A fallen city keeps its entry: a wonder is never built twice.
    if (WONDER_TYPES.includes(type) && positiveInt(id, 0)) wonders[type] = positiveInt(id, 0);
  }
  for (const [id, project] of entriesOf(raw.rivalWonders)) {
    if (!WONDER_TYPES.includes(project?.item) || !activeRivals.some((rival) => rival.id === Number(id))) continue;
    rivalWonders[id] = { item: project.item, progress: Number.isFinite(project.progress) ? Math.max(0, project.progress) : 0 };
  }
  const inspirations = {};
  for (const [key, value] of entriesOf(raw.inspirations)) {
    if (!Object.hasOwn(INSPIRATIONS, key) || !value) continue;
    inspirations[key] = { done: Math.min(INSPIRATIONS[key].length, positiveInt(value.done, 0)), ready: value.ready === true };
  }
  return {
    nations,
    locale: raw.locale === 'ko' ? 'ko' : 'en',
    difficulty: typeof raw.difficulty === 'string' && Object.hasOwn(DIFFICULTIES, raw.difficulty) ? raw.difficulty : 'normal',
    wonders,
    rivalWonders,
    inspirations,
  };
}

/**
 * Validates saved campaign state against the live world. Returns a normalized
 * state, or null when there is no campaign to restore.
 */
export function cleanCampaign(raw, world) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  if (!world || typeof world !== 'object') return null;
  const kingdomId = positiveInt(raw.kingdomId, 0);
  if (!kingdomId) return null;
  const kingdom = Array.isArray(world.kingdoms)
    ? world.kingdoms.find((candidate) => candidate && candidate.id === kingdomId)
    : null;
  if (!kingdom) return null;

  const latestEventId = (() => {
    const events = Array.isArray(world.events) ? world.events : [];
    let max = 0;
    for (const event of events) if (event && Number.isFinite(event.id)) max = Math.max(max, event.id);
    if (Number.isFinite(world.nextEventId)) max = Math.max(max, world.nextEventId - 1);
    return max;
  })();

  let research = TECH_KEYS.includes(raw.research) ? raw.research : null;
  if (research && (kingdom.tech?.[research] || 0) >= 9) research = null;

  const production = {};
  if (raw.production && typeof raw.production === 'object' && !Array.isArray(raw.production)) {
    const settlements = Array.isArray(world.settlements) ? world.settlements : [];
    for (const [key, entry] of Object.entries(raw.production)) {
      const settlementId = positiveInt(Number(key), 0);
      if (!settlementId || !entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
      const cleared = entry.item === null;
      if (!cleared && !ALL_PRODUCTION_ITEMS.includes(entry.item)) continue;
      const settlement = settlements.find((candidate) => candidate && candidate.id === settlementId);
      if (!settlement || !settlement.alive || settlement.kingdomId !== kingdomId) continue;
      const saved = {};
      if (entry.saved && typeof entry.saved === 'object' && !Array.isArray(entry.saved)) {
        for (const [item, value] of Object.entries(entry.saved)) {
          if (!ALL_PRODUCTION_ITEMS.includes(item)) continue;
          if (typeof value !== 'number' || !Number.isFinite(value)) continue;
          saved[item] = Math.max(0, value);
        }
      }
      if (cleared) {
        const reask = ALL_PRODUCTION_ITEMS.includes(entry.reask) ? entry.reask : null;
        if (!Object.keys(saved).length && !reask) continue;
        const normalized = { item: null, stalled: 0 };
        if (Object.keys(saved).length) normalized.saved = saved;
        if (reask) normalized.reask = reask;
        production[settlementId] = normalized;
      } else {
        const normalized = {
          item: entry.item,
          stalled: Math.max(0, int(entry.stalled, 0)),
        };
        if (UNIT_ITEMS.includes(entry.item)) normalized.started = Boolean(entry.started);
        if (entry.item === 'wealth' && ALL_PRODUCTION_ITEMS.includes(entry.wealthInstead) && entry.wealthInstead !== 'wealth') {
          normalized.wealthInstead = entry.wealthInstead;
        }
        if (Object.keys(saved).length) normalized.saved = saved;
        production[settlementId] = normalized;
      }
    }
  }

  const offers = [];
  if (Array.isArray(raw.offers)) {
    const seenIds = new Set();
    const seenPairs = new Set();
    for (const entry of raw.offers) {
      const offer = cleanOffer(entry, world, kingdomId, seenIds, seenPairs);
      if (offer) offers.push(offer);
    }
  }

  const rivalCapitals = [];
  if (Array.isArray(raw.rivalCapitals)) {
    const seenKingdoms = new Set();
    const seenSettlements = new Set();
    const kingdoms = Array.isArray(world.kingdoms) ? world.kingdoms : [];
    const settlements = Array.isArray(world.settlements) ? world.settlements : [];
    for (const entry of raw.rivalCapitals) {
      if (!entry || typeof entry !== 'object') continue;
      const rivalKingdomId = positiveInt(entry.kingdomId, 0);
      const settlementId = positiveInt(entry.settlementId, 0);
      if (!rivalKingdomId || rivalKingdomId === kingdomId || !settlementId) continue;
      if (seenKingdoms.has(rivalKingdomId) || seenSettlements.has(settlementId)) continue;
      if (!kingdoms.some((candidate) => candidate && candidate.id === rivalKingdomId)) continue;
      if (!settlements.some((candidate) => candidate && candidate.id === settlementId)) continue;
      seenKingdoms.add(rivalKingdomId);
      seenSettlements.add(settlementId);
      rivalCapitals.push({ kingdomId: rivalKingdomId, settlementId });
    }
  }

  let outcome = null;
  if (raw.outcome && typeof raw.outcome === 'object' && !Array.isArray(raw.outcome)) {
    const result = OUTCOME_RESULTS.includes(raw.outcome.result) ? raw.outcome.result : null;
    const kind = OUTCOME_KINDS.includes(raw.outcome.kind) ? raw.outcome.kind : null;
    const turn = positiveInt(raw.outcome.turn, 0);
    if (result && kind && turn) outcome = { result, kind, turn };
  }

  const activeRivals = (Array.isArray(world.kingdoms) ? world.kingdoms : [])
    .filter((candidate) => candidate && candidate.active && candidate.id !== kingdomId);
  const met = [];
  if (Array.isArray(raw.met)) {
    for (const value of raw.met) {
      const id = positiveInt(value, 0);
      if (!id || met.includes(id)) continue;
      if (!activeRivals.some((candidate) => candidate.id === id)) continue;
      met.push(id);
    }
  }
  const fallbackTempers = campaignTempers(world, kingdomId);
  const tempers = {};
  for (const rival of activeRivals) {
    const rawTemper = raw.tempers && typeof raw.tempers === 'object' && !Array.isArray(raw.tempers)
      ? raw.tempers[rival.id]
      : null;
    tempers[rival.id] = TEMPER_VALUES.includes(rawTemper) ? rawTemper : fallbackTempers[rival.id];
  }
  if (activeRivals.length && !Object.values(tempers).includes('bold')) {
    tempers[activeRivals[0].id] = 'bold';
  }

  return {
    kingdomId,
    turn: Math.max(1, int(raw.turn, 1)),
    turnStartTick: Math.max(0, Number.isFinite(raw.turnStartTick) ? Math.floor(raw.turnStartTick) : Math.floor(world.tick || 0)),
    lastEventId: Number.isFinite(raw.lastEventId) ? Math.max(0, Math.floor(raw.lastEventId)) : latestEventId,
    research,
    production,
    offers,
    rivalCapitals,
    outcome,
    met,
    tempers,
    ...cleanRules(raw, world, activeRivals),
  };
}
