/**
 * Map Quiz — pure quiz logic (no DOM).
 *
 * Questions only come from countries with a capital entry. A round has up to
 * 10 questions (Oceania has 6), starts with up to 3 missed countries, and
 * gives every question four unique choices. Wrong choices prefer the same
 * continent. A seeded random generator makes a round reproducible.
 */

export const ALL_CONTINENTS = 'all';
export const CONTINENTS = ['Africa', 'Asia', 'Europe', 'North America', 'South America', 'Oceania'];
export const MODES = ['map', 'capital'];
export const ROUND_LENGTH = 10;
export const MISSED_FIRST = 3;
export const MISSED_CAP = 20;

const ISO_PATTERN = /^[A-Z]{2}$/;

const isIso = (value) => typeof value === 'string' && ISO_PATTERN.test(value);

/** Small seedable PRNG (xmur3 hash → mulberry32). Returns floats in [0, 1). */
export function createRandom(seed = 1) {
  const text = String(seed);
  let h = 1779033703 ^ text.length;
  for (let i = 0; i < text.length; i += 1) {
    h = Math.imul(h ^ text.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  let state = (h ^ (h >>> 16)) >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Fisher–Yates shuffle on a copy, driven by a seeded random function. */
export function shuffle(items, random) {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/** Unique countries that have a capital entry, optionally limited to one continent. */
export function targetCountries(countries, capitals, continent = ALL_CONTINENTS) {
  const seen = new Set();
  const out = [];
  for (const country of countries || []) {
    if (!country || !isIso(country.iso) || seen.has(country.iso)) continue;
    if (!capitals || !Object.hasOwn(capitals, country.iso)) continue;
    if (continent !== ALL_CONTINENTS && country.continent !== continent) continue;
    seen.add(country.iso);
    out.push(country);
  }
  return out;
}

/**
 * Start a round. Missed countries that are still in scope come first (at most
 * 3), then the rest of the pool is shuffled in. Oceania (6 targets) gets a
 * 6-question round instead of repeating countries.
 */
export function startRound({
  countries,
  capitals,
  mode = 'map',
  continent = ALL_CONTINENTS,
  missed = [],
  seed = 1,
} = {}) {
  if (!MODES.includes(mode)) throw new Error(`Unknown mode: ${mode}`);
  if (continent !== ALL_CONTINENTS && !CONTINENTS.includes(continent)) {
    throw new Error(`Unknown continent: ${continent}`);
  }
  const pool = targetCountries(countries, capitals, continent);
  if (pool.length < 4) throw new Error('A round needs at least 4 target countries');
  const byIso = new Map(pool.map((country) => [country.iso, country]));
  const random = createRandom(seed);
  const count = Math.min(ROUND_LENGTH, pool.length);

  const picked = [];
  const pickedSet = new Set();
  for (const iso of Array.isArray(missed) ? missed : []) {
    if (picked.length >= MISSED_FIRST || picked.length >= count) break;
    if (!byIso.has(iso) || pickedSet.has(iso)) continue;
    picked.push(byIso.get(iso));
    pickedSet.add(iso);
  }
  const rest = shuffle(pool.filter((country) => !pickedSet.has(country.iso)), random);
  for (const country of rest) {
    if (picked.length >= count) break;
    picked.push(country);
  }

  const questions = picked.map((country) => {
    const same = shuffle(
      pool.filter((candidate) => candidate.iso !== country.iso && candidate.continent === country.continent),
      random,
    );
    const other = shuffle(
      pool.filter((candidate) => candidate.iso !== country.iso && candidate.continent !== country.continent),
      random,
    );
    const distractors = [];
    const skip = new Set([country.iso]);
    for (const candidate of [...same, ...other]) {
      if (distractors.length >= 3) break;
      if (skip.has(candidate.iso)) continue;
      skip.add(candidate.iso);
      distractors.push(candidate);
    }
    const choices = shuffle([country, ...distractors], random).map((candidate) => candidate.iso);
    return { iso: country.iso, choices };
  });

  return {
    mode,
    continent,
    seed,
    questions,
    index: 0,
    score: 0,
    wrong: [],
  };
}

/**
 * Answer the current question. Returns a new round state with the score,
 * current question index, and wrong-country list updated.
 */
export function answer(state, choiceIso) {
  const question = state && Array.isArray(state.questions) ? state.questions[state.index] : null;
  if (!question) throw new Error('The round is over');
  if (!question.choices.includes(choiceIso)) throw new Error(`Invalid choice: ${choiceIso}`);
  const correct = choiceIso === question.iso;
  const wrong = !correct && !state.wrong.includes(question.iso) ? [...state.wrong, question.iso] : state.wrong;
  return {
    ...state,
    index: state.index + 1,
    score: state.score + (correct ? 1 : 0),
    wrong,
  };
}

/** Validate a stored round. Any invalid shape returns null. */
export function cleanRound(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  if (!MODES.includes(raw.mode)) return null;
  if (raw.continent !== ALL_CONTINENTS && !CONTINENTS.includes(raw.continent)) return null;
  const seedOk = (typeof raw.seed === 'number' && Number.isFinite(raw.seed)) || (typeof raw.seed === 'string' && raw.seed.length > 0);
  if (!seedOk) return null;
  if (!Array.isArray(raw.questions) || raw.questions.length < 1 || raw.questions.length > ROUND_LENGTH) return null;

  const questions = [];
  const seenAnswers = new Set();
  for (const question of raw.questions) {
    if (!question || typeof question !== 'object' || Array.isArray(question)) return null;
    if (!isIso(question.iso) || seenAnswers.has(question.iso)) return null;
    if (!Array.isArray(question.choices) || question.choices.length !== 4) return null;
    if (!question.choices.every(isIso)) return null;
    if (new Set(question.choices).size !== 4) return null;
    if (!question.choices.includes(question.iso)) return null;
    seenAnswers.add(question.iso);
    questions.push({ iso: question.iso, choices: [...question.choices] });
  }

  if (!Number.isInteger(raw.index) || raw.index < 0 || raw.index >= questions.length) return null;
  if (!Number.isInteger(raw.score) || raw.score < 0 || raw.score > raw.index) return null;
  if (!Array.isArray(raw.wrong) || raw.wrong.length > raw.index) return null;
  if (!raw.wrong.every((iso) => isIso(iso) && seenAnswers.has(iso))) return null;
  if (new Set(raw.wrong).size !== raw.wrong.length) return null;

  return {
    mode: raw.mode,
    continent: raw.continent,
    seed: raw.seed,
    questions,
    index: raw.index,
    score: raw.score,
    wrong: [...raw.wrong],
  };
}

/**
 * Carry missed countries into the next round: this round's mistakes go first,
 * countries answered correctly are dropped, and the list stays at 20 max.
 */
export function nextMissed(oldMissed, roundMissed, roundCorrect = []) {
  const seen = new Set();
  const next = [];
  for (const iso of [...(roundMissed || []), ...(oldMissed || [])]) {
    if (!isIso(iso) || seen.has(iso)) continue;
    if ((roundCorrect || []).includes(iso)) continue;
    seen.add(iso);
    next.push(iso);
    if (next.length >= MISSED_CAP) break;
  }
  return next;
}

/**
 * Localized country name via Intl.DisplayNames, falling back to the English
 * map name when Intl is missing, throws, or echoes the ISO code back.
 */
export function countryName(iso, lang = 'en', fallback = iso, IntlImpl = globalThis.Intl) {
  try {
    if (IntlImpl && typeof IntlImpl.DisplayNames === 'function') {
      const names = new IntlImpl.DisplayNames([lang], { type: 'region' });
      const value = names.of(iso);
      if (typeof value === 'string' && value && value.toUpperCase() !== String(iso).toUpperCase()) return value;
    }
  } catch {
    // fall through to the data name
  }
  return fallback || iso;
}
