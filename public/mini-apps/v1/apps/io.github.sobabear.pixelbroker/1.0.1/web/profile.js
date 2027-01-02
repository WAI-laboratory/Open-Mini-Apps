/**
 * Pixel Broker — local profile and settings helpers.
 * Progress only ever leaves this device through a backup the person exports.
 */

import { SCENARIOS, SCENARIO_BY_ID, SCENARIO_IDS } from './config.js';

export const PROFILE_VERSION = 1;
export const STORE_KEYS = ['profile', 'settings', 'activeRun'];

export function emptyProfile() {
  return { version: PROFILE_VERSION, seenIntro: false, desks: {} };
}

export function emptySettings() {
  return { version: 1, sound: true };
}

function wholeNumber(value, fallback = 0) {
  const number = Number(value);
  return Number.isFinite(number) && number >= 0 ? Math.floor(number) : fallback;
}

function cleanDesk(raw) {
  const netWorth = Number(raw?.bestNetWorth);
  const returnPct = Number(raw?.bestReturnPct);
  return {
    wins: wholeNumber(raw?.wins),
    runs: wholeNumber(raw?.runs),
    bestNetWorth: Number.isFinite(netWorth) && netWorth >= 0 ? Math.round(netWorth * 100) / 100 : 0,
    bestStars: Math.min(3, wholeNumber(raw?.bestStars)),
    bestReturnPct: Number.isFinite(returnPct) ? returnPct : 0,
  };
}

export function normalizeProfile(raw) {
  const profile = emptyProfile();
  if (!raw || typeof raw !== 'object') return profile;
  profile.seenIntro = Boolean(raw.seenIntro);
  const desks = raw.desks && typeof raw.desks === 'object' ? raw.desks : {};
  for (const id of SCENARIO_IDS) {
    if (desks[id] && typeof desks[id] === 'object') profile.desks[id] = cleanDesk(desks[id]);
  }
  return profile;
}

export function normalizeSettings(raw) {
  return { version: 1, sound: raw?.sound !== false };
}

export function deskProgress(profile, scenarioId) {
  return profile?.desks?.[scenarioId] || cleanDesk(null);
}

export function hasWon(profile, scenarioId) {
  return deskProgress(profile, scenarioId).bestStars >= 1;
}

/** Rookie is always open; each later desk needs a win on the one before it. */
export function isUnlocked(profile, scenarioId) {
  const index = SCENARIO_IDS.indexOf(scenarioId);
  if (index < 0) return false;
  if (index === 0) return true;
  return hasWon(profile, SCENARIO_IDS[index - 1]);
}

export function nextScenarioId(scenarioId) {
  const sorted = SCENARIOS.slice().sort((a, b) => a.order - b.order);
  const index = sorted.findIndex((scenario) => scenario.id === scenarioId);
  return index >= 0 && index + 1 < sorted.length ? sorted[index + 1].id : null;
}

export function previousScenarioId(scenarioId) {
  const sorted = SCENARIOS.slice().sort((a, b) => a.order - b.order);
  const index = sorted.findIndex((scenario) => scenario.id === scenarioId);
  return index > 0 ? sorted[index - 1].id : null;
}

export function unlockRequirement(scenarioId) {
  const previous = previousScenarioId(scenarioId);
  return previous ? SCENARIO_BY_ID[previous] : null;
}

/** Record a finished run and return a fresh profile (the input is untouched). */
export function recordResult(profile, scenarioId, result) {
  const next = normalizeProfile(profile);
  if (!SCENARIO_IDS.includes(scenarioId) || !result) return next;
  const desk = deskProgress(next, scenarioId);
  const won = Boolean(result.won);
  const updated = {
    wins: desk.wins + (won ? 1 : 0),
    runs: desk.runs + 1,
    bestNetWorth: Math.max(desk.bestNetWorth, Number(result.finalNetWorth) || 0),
    bestStars: Math.max(desk.bestStars, won ? wholeNumber(result.stars) : 0),
    bestReturnPct: Math.max(desk.bestReturnPct, Number(result.returnPct) || 0),
  };
  next.desks[scenarioId] = cleanDesk(updated);
  return next;
}

export function markIntroSeen(profile) {
  const next = normalizeProfile(profile);
  next.seenIntro = true;
  return next;
}

export function totalStars(profile) {
  return SCENARIO_IDS.reduce((sum, id) => sum + deskProgress(profile, id).bestStars, 0);
}
