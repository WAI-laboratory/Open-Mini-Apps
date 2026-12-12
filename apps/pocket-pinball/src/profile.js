/**
 * Durable player profile: high scores, lifetime stats, achievements, table
 * unlocks and settings. Plain data and pure functions so it can be migrated,
 * tested and written to IndexedDB without a DOM.
 */

import { MODES, TABLES, TABLE_ORDER } from './tables.js';

export const PROFILE_VERSION = 1;
export const PROFILE_KEY = 'profile';
export const SETTINGS_KEY = 'settings';
export const STORE_KEYS = [PROFILE_KEY, SETTINGS_KEY];

export const DEFAULT_SETTINGS = Object.freeze({
  music: true,
  sfx: true,
  haptics: true,
  tapLaunch: true,
});

export const ACHIEVEMENTS = [
  {
    id: 'first_game',
    name: { en: 'First Game', ko: '첫 게임' },
    description: { en: 'Play your first game of Pocket Pinball.', ko: '포켓 핀볼을 처음 플레이하세요.' },
    target: 1,
    progress: (profile) => profile.stats.games,
  },
  {
    id: 'score_100k',
    name: { en: 'High Roller', ko: '하이 롤러' },
    description: { en: 'Score 100,000 points in one game.', ko: '한 게임에서 100,000점을 획득하세요.' },
    target: 100000,
    progress: (profile) => profile.stats.bestScore,
    unlock: 'deep-space',
  },
  {
    id: 'multiball',
    name: { en: 'Three of a Kind', ko: '세 개의 공' },
    description: { en: 'Activate multiball.', ko: '멀티볼을 활성화하세요.' },
    target: 1,
    progress: (profile) => profile.stats.multiballs,
  },
  {
    id: 'missions_5',
    name: { en: 'Mission Control', ko: '미션 컨트롤' },
    description: { en: 'Complete five missions across all games.', ko: '모든 게임에서 미션 다섯 개를 완료하세요.' },
    target: 5,
    progress: (profile) => profile.stats.totalMissions,
    unlock: 'cyber-city',
  },
  {
    id: 'survive_5',
    name: { en: 'Last Ball Standing', ko: '마지막 공' },
    description: { en: 'Keep a game alive for five minutes.', ko: '한 게임을 5분 동안 이어 가세요.' },
    target: 300,
    progress: (profile) => Math.max(profile.stats.longestSurvival, profile.stats.longestGame),
  },
  {
    id: 'combo_10',
    name: { en: 'Chain Reaction', ko: '연쇄 반응' },
    description: { en: 'Reach a 10× combo.', ko: '10배 콤보에 도달하세요.' },
    target: 10,
    progress: (profile) => profile.stats.bestCombo,
  },
  {
    id: 'jackpot',
    name: { en: 'Jackpot!', ko: '잭팟!' },
    description: { en: 'Score a jackpot.', ko: '잭팟을 터뜨리세요.' },
    target: 1,
    progress: (profile) => profile.stats.jackpots,
  },
  {
    id: 'score_1m',
    name: { en: 'Millionaire', ko: '백만장자' },
    description: { en: 'Score 1,000,000 points in one game.', ko: '한 게임에서 1,000,000점을 획득하세요.' },
    target: 1000000,
    progress: (profile) => profile.stats.bestScore,
    unlock: 'ancient-temple',
  },
];

export const ACHIEVEMENT_IDS = new Set(ACHIEVEMENTS.map((item) => item.id));

export function defaultStats() {
  return {
    games: 0,
    totalScore: 0,
    bestScore: 0,
    totalMissions: 0,
    bestCombo: 0,
    longestSurvival: 0,
    longestGame: 0,
    longestBall: 0,
    multiballs: 0,
    jackpots: 0,
    skillShots: 0,
    spinnerRevs: 0,
    ballsPlayed: 0,
  };
}

export function emptyProfile() {
  return {
    version: PROFILE_VERSION,
    highScores: {},
    stats: defaultStats(),
    achievements: {},
    unlockedTables: ['neon-arcade'],
    gamesByTable: {},
    gamesByMode: {},
    lastPlayed: null,
  };
}

const isNumber = (value) => typeof value === 'number' && Number.isFinite(value);
const nonNegative = (value) => (isNumber(value) && value > 0 ? value : 0);

export function highScoreKey(tableId, mode) {
  return `${tableId}:${mode}`;
}

export function getHighScore(profile, tableId, mode) {
  const key = highScoreKey(tableId, mode);
  const value = profile && profile.highScores ? profile.highScores[key] : 0;
  return isNumber(value) && value > 0 ? Math.round(value) : 0;
}

export function bestScoreForTable(profile, tableId) {
  let best = 0;
  for (const mode of MODES) best = Math.max(best, getHighScore(profile, tableId, mode));
  return best;
}

export function sanitizeSettings(raw) {
  const source = raw && typeof raw === 'object' ? raw : {};
  const settings = { ...DEFAULT_SETTINGS };
  for (const key of Object.keys(DEFAULT_SETTINGS)) {
    if (typeof source[key] === 'boolean') settings[key] = source[key];
  }
  return settings;
}

/**
 * Coerces anything read from storage into a complete profile. Safe to run
 * twice: the output normalized again is identical.
 */
export function normalizeProfile(raw) {
  const profile = emptyProfile();
  if (!raw || typeof raw !== 'object') return profile;

  const stats = raw.stats && typeof raw.stats === 'object' ? raw.stats : {};
  for (const key of Object.keys(profile.stats)) {
    profile.stats[key] = nonNegative(stats[key]);
  }

  const scores = raw.highScores && typeof raw.highScores === 'object' ? raw.highScores : {};
  for (const tableId of TABLE_ORDER) {
    for (const mode of MODES) {
      const key = highScoreKey(tableId, mode);
      const value = scores[key];
      if (isNumber(value) && value > 0) profile.highScores[key] = Math.round(value);
    }
  }

  const achievements = raw.achievements && typeof raw.achievements === 'object' ? raw.achievements : {};
  for (const [id, value] of Object.entries(achievements)) {
    if (ACHIEVEMENT_IDS.has(id) && value === true) profile.achievements[id] = true;
  }

  const unlocked = new Set(['neon-arcade']);
  for (const achievement of ACHIEVEMENTS) {
    if (achievement.unlock && profile.achievements[achievement.id]) unlocked.add(achievement.unlock);
  }
  if (Array.isArray(raw.unlockedTables)) {
    for (const id of raw.unlockedTables) {
      if (TABLE_ORDER.includes(id)) unlocked.add(id);
    }
  }
  profile.unlockedTables = TABLE_ORDER.filter((id) => unlocked.has(id));

  const gamesByTable = raw.gamesByTable && typeof raw.gamesByTable === 'object' ? raw.gamesByTable : {};
  for (const tableId of TABLE_ORDER) {
    profile.gamesByTable[tableId] = nonNegative(gamesByTable[tableId]);
  }
  const gamesByMode = raw.gamesByMode && typeof raw.gamesByMode === 'object' ? raw.gamesByMode : {};
  for (const mode of MODES) {
    profile.gamesByMode[mode] = nonNegative(gamesByMode[mode]);
  }

  if (raw.lastPlayed && typeof raw.lastPlayed === 'object' && TABLES[raw.lastPlayed.tableId] && MODES.includes(raw.lastPlayed.mode)) {
    profile.lastPlayed = { tableId: raw.lastPlayed.tableId, mode: raw.lastPlayed.mode };
  }

  return profile;
}

export function unlockedTables(profile) {
  const unlocked = new Set(['neon-arcade']);
  for (const achievement of ACHIEVEMENTS) {
    if (achievement.unlock && profile.achievements[achievement.id]) unlocked.add(achievement.unlock);
  }
  for (const id of profile.unlockedTables || []) {
    if (TABLE_ORDER.includes(id)) unlocked.add(id);
  }
  return new Set(unlocked);
}

export function isTableUnlocked(profile, tableId) {
  return unlockedTables(profile).has(tableId);
}

export function achievementProgress(profile, achievement) {
  const value = Math.max(0, achievement.progress(profile) || 0);
  return {
    value,
    target: achievement.target,
    complete: value >= achievement.target,
    percent: achievement.target > 0 ? Math.min(1, value / achievement.target) : 0,
  };
}

/**
 * Records one finished game and returns a new profile plus what changed.
 * `now` is optional and only used for lastPlayed; the app passes Date.now().
 */
export function recordGame(rawProfile, result, { now = 0 } = {}) {
  const profile = normalizeProfile(rawProfile);
  const tableId = TABLES[result.tableId] ? result.tableId : 'neon-arcade';
  const mode = MODES.includes(result.mode) ? result.mode : 'classic';
  const score = Math.max(0, Math.round(result.score || 0));
  const duration = Math.max(0, Number(result.duration) || 0);
  const bestCombo = Math.max(0, Math.round(result.bestCombo || 0));
  const bestBall = Math.max(0, Number(result.bestBallTime) || 0);
  const missions = Math.max(0, Math.round(result.missionsCompleted || 0));

  const key = highScoreKey(tableId, mode);
  const previousHigh = profile.highScores[key] || 0;
  const newHigh = score > previousHigh;
  if (newHigh) profile.highScores[key] = score;

  const stats = profile.stats;
  stats.games += 1;
  stats.totalScore += score;
  stats.bestScore = Math.max(stats.bestScore, score);
  stats.totalMissions += missions;
  stats.bestCombo = Math.max(stats.bestCombo, bestCombo);
  stats.longestGame = Math.max(stats.longestGame, duration);
  stats.longestBall = Math.max(stats.longestBall, bestBall);
  if (mode === 'survival') stats.longestSurvival = Math.max(stats.longestSurvival, duration);
  stats.multiballs += Math.max(0, Math.round(result.multiballs || 0));
  stats.jackpots += Math.max(0, Math.round(result.jackpots || 0));
  stats.skillShots += Math.max(0, Math.round(result.skillShots || 0));
  stats.spinnerRevs += Math.max(0, Math.round(result.spinnerRevs || 0));
  stats.ballsPlayed += Math.max(0, Math.round(result.ballsPlayed || 0));
  profile.gamesByTable[tableId] = (profile.gamesByTable[tableId] || 0) + 1;
  profile.gamesByMode[mode] = (profile.gamesByMode[mode] || 0) + 1;
  profile.lastPlayed = { tableId, mode, at: now || undefined };

  const newAchievements = [];
  for (const achievement of ACHIEVEMENTS) {
    if (profile.achievements[achievement.id]) continue;
    if (achievement.progress(profile) >= achievement.target) {
      profile.achievements[achievement.id] = true;
      newAchievements.push(achievement);
    }
  }

  const beforeUnlocked = new Set(profile.unlockedTables);
  const afterUnlocked = unlockedTables(profile);
  profile.unlockedTables = TABLE_ORDER.filter((id) => afterUnlocked.has(id));
  const newTables = [...afterUnlocked].filter((id) => !beforeUnlocked.has(id));

  return {
    profile,
    newHigh,
    highScore: profile.highScores[key] || 0,
    newAchievements,
    newTables,
  };
}

export function achievementById(id) {
  return ACHIEVEMENTS.find((item) => item.id === id) || null;
}

export function formatAchievementProgress(profile, achievement, locale = 'en') {
  const progress = achievementProgress(profile, achievement);
  const isTime = achievement.id === 'survive_5';
  const korean = String(locale || 'en').startsWith('ko');
  const format = (value) => {
    if (isTime) {
      const minutes = Math.floor(value / 60);
      const seconds = Math.floor(value % 60);
      return `${minutes}:${String(seconds).padStart(2, '0')}`;
    }
    return Math.round(value).toLocaleString(korean ? 'ko-KR' : 'en-US');
  };
  return {
    ...progress,
    label: `${format(progress.value)} / ${format(progress.target)}`,
  };
}

/** Which tables are still locked and what would unlock them. */
export function lockedTableInfo(profile, table) {
  if (!table.unlock) return null;
  const achievement = achievementById(table.unlock);
  if (!achievement) return null;
  const unlocked = unlockedTables(profile);
  if (unlocked.has(table.id)) return null;
  return { table, achievement, ...achievementProgress(profile, achievement) };
}
