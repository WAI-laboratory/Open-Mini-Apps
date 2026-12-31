/**
 * Collider Clicker rules. No DOM.
 *
 * Numbers and progression come from Particle Clicker by Igor Babuschkin,
 * Kevin Dungs, Tadej Novak, Gabor Biro and contributors, made at CERN
 * Webfest 2014 (https://github.com/particle-clicker/particle-clicker,
 * MIT License, Copyright (c) 2014-2016).
 */

export const VISIBILITY = 0.5;

/** Discoveries, cheapest first. `info` lists the levels that reveal more of the article. */
export const RESEARCH = [
  { id: 'cpv', symbol: 'CP', cost: 10, reputation: 1, increase: 1.8, info: [1, 5, 10, 15, 20] },
  { id: 'jpsi', symbol: 'J/ψ', cost: 400, reputation: 6, increase: 1.7, info: [1, 5] },
  { id: 'tau', symbol: 'τ', cost: 1e4, reputation: 33, increase: 1.6, info: [1, 5] },
  { id: 'beauty', symbol: 'b', cost: 2e5, reputation: 185, increase: 1.5, info: [1, 5] },
  { id: 'gluons', symbol: 'g', cost: 3e6, reputation: 1e3, increase: 1.4, info: [1] },
  { id: 'weak', symbol: 'W Z', cost: 3.2e7, reputation: 5.4e3, increase: 1.35, info: [1] },
  { id: 'top', symbol: 't', cost: 1.28e8, reputation: 3e4, increase: 1.3, info: [1] },
  { id: 'boscillations', symbol: 'B B̄', cost: 9e8, reputation: 1.6e5, increase: 1.25, info: [1] },
  { id: 'higgs', symbol: 'H', cost: 5e9, reputation: 9e5, increase: 1.2, info: [1, 5, 10, 15, 20] },
  { id: 'dstars', symbol: 'D*', cost: 2.4e10, reputation: 4.75e6, increase: 1.15, info: [1] },
  { id: 'xib', symbol: 'Ξb', cost: 9e10, reputation: 2.5e7, increase: 1.15, info: [1] },
];

/** People who collect data every second. */
export const WORKERS = [
  { id: 'masters', cost: 40, rate: 1, increase: 1.5 },
  { id: 'phd', cost: 600, rate: 8, increase: 1.45 },
  { id: 'postdocs', cost: 7500, rate: 25, increase: 1.4 },
  { id: 'fellows', cost: 8e4, rate: 100, increase: 1.35 },
  { id: 'permanent', cost: 7e5, rate: 9e3, increase: 1.3 },
  { id: 'profs', cost: 5e6, rate: 1.2e5, increase: 1.25 },
  { id: 'nobel', cost: 3e7, rate: 1.5e6, increase: 1.2 },
  { id: 'summer', cost: 1.25e8, rate: 2e7, increase: 1.15 },
];

const workerIds = WORKERS.map((w) => w.id);
const researchIds = RESEARCH.map((r) => r.id);
const used = (id) => ['upgrade', id, 'used', 1];
const hired = (id, n = 1) => ['worker', id, 'hired', n];

/** Four upgrades per kind of staff: +plus data per second, then ×2 three times, each 10× dearer. */
function workerUpgrades(id, plus, firstCost) {
  return [1, 2, 3, 4].map((n) => ({
    id: `${id}${n}`,
    cost: firstCost * Math.pow(10, n - 1),
    targets: [['worker', id, 'rate']],
    ...(n === 1 ? { constant: plus } : { factor: 2 }),
    requires: n === 1 ? [hired(id, 5)] : [used(`${id}${n - 1}`)],
  }));
}

const ENERGY = ['1.4 GeV', '28 GeV', '45 GeV', '209 GeV', '450 GeV', '800 GeV', '1 TeV', '3.5 TeV', '6 TeV', '8 TeV', '13 TeV', '14 TeV'];
const LUMI = ['1×10³⁰', '2×10³⁰', '4×10³⁰', '6×10³⁰', '1×10³¹', '2×10³¹', '4×10³¹', '8×10³¹', '1×10³²', '4×10³²', '6×10³³', '1×10³⁴'];
const LUMI_PLUS = [3, 15, 75, 375, 1875, 9400, 47000, 235000, 1.2e6, 6e6, 3e7, 1.5e8];

/** Upgrades. `title` is set for names that are formulas and need no translation. */
export const UPGRADES = [
  // Master's students' second upgrade also waits for the first PhD student.
  ...workerUpgrades('masters', 2, 400).map((u) => (u.id === 'masters2' ? { ...u, requires: [used('masters1'), hired('phd')] } : u)),
  ...workerUpgrades('phd', 16, 6000),
  ...workerUpgrades('postdocs', 50, 75000),
  ...workerUpgrades('fellows', 4000, 6e5),
  ...workerUpgrades('permanent', 20000, 6.5e6),
  ...workerUpgrades('profs', 3e5, 5e7),
  ...workerUpgrades('nobel', 3e6, 3e8),
  ...workerUpgrades('summer', 8e7, 2e9),
  {
    id: 'coffee',
    cost: 8e10,
    targets: workerIds.slice(1).map((id) => ['worker', id, 'rate']),
    factor: 2,
    requires: workerIds.slice(1).map((id) => hired(id)),
  },
  ...ENERGY.map((energy, i) => ({
    id: `energy${i + 1}`,
    title: `√s = ${energy}`,
    kind: 'energy',
    cost: 200 * Math.pow(10, i),
    targets: [['lab', 'lab', 'detector']],
    factor: 2,
    requires: i === 0 ? [] : [used(`energy${i}`)],
  })),
  ...LUMI.map((lumi, i) => ({
    id: `lumi${i + 1}`,
    title: `L = ${lumi} cm⁻²s⁻¹`,
    kind: 'lumi',
    cost: 800 * Math.pow(10, i),
    targets: [['lab', 'lab', 'detector']],
    constant: LUMI_PLUS[i],
    requires: i === 0 ? [] : [used(`energy${i}`)],
  })),
  { id: 'sps', cost: 5e5, targets: [['lab', 'lab', 'detector']], factor: 10, requires: [used('energy3'), used('lumi3')] },
  { id: 'tevatron', cost: 5e7, targets: [['lab', 'lab', 'detector']], factor: 10, requires: [used('energy6'), used('lumi6')] },
  { id: 'lhc', cost: 5e10, targets: [['lab', 'lab', 'detector']], factor: 10, requires: [used('energy9'), used('lumi9')] },
  { id: 'cpv1', cost: 7500, targets: [['research', 'cpv', 'reputation']], factor: 2, requires: [['research', 'cpv', 'level', 5]] },
  {
    id: 'inspire',
    cost: 1e12,
    targets: researchIds.map((id) => ['research', id, 'reputation']),
    factor: 2,
    requires: researchIds.map((id) => ['research', id, 'level', 1]),
  },
  { id: 'lhcb', cost: 4e11, targets: [['research', 'cpv', 'reputation']], constant: 1e6, requires: [['research', 'cpv', 'level', 15], used('lhc')] },
];

const LAB_GOALS = [
  ['clicks', [1, 100, 1000, 1e4, 1e5, 1e6]],
  ['dataCollected', [100, 1e4, 1e6, 1e8, 1e10]],
  ['moneyCollected', [100, 1e4, 1e6, 1e8, 1e10]],
  ['dataSpent', [100, 1e4, 1e6, 1e8, 1e10]],
  ['moneySpent', [100, 1e4, 1e6, 1e8, 1e10]],
];

/** Awards: [kind, id, property, threshold]. */
export const ACHIEVEMENTS = [
  ...RESEARCH.flatMap((r) => [1, 5, 25, 50, 100].map((n) => ({ id: `research-${r.id}-${n}`, kind: 'research', target: r.id, property: 'level', threshold: n }))),
  ...WORKERS.flatMap((w) => [1, 5, 25, 50, 100].map((n) => ({ id: `worker-${w.id}-${n}`, kind: 'worker', target: w.id, property: 'hired', threshold: n }))),
  ...LAB_GOALS.flatMap(([property, list]) => list.map((n) => ({ id: `lab-${property}-${n}`, kind: 'lab', target: 'lab', property, threshold: n }))),
];

// MARK: - State

export function newGame() {
  return {
    lab: {
      detector: 1,
      factor: 5,
      data: 0,
      money: 0,
      reputation: 0,
      clicks: 0,
      moneyCollected: 0,
      moneySpent: 0,
      dataCollected: 0,
      dataSpent: 0,
      time: 0,
    },
    research: Object.fromEntries(RESEARCH.map((r) => [r.id, { level: 0, cost: r.cost, reputation: r.reputation, read: 0 }])),
    workers: Object.fromEntries(WORKERS.map((w) => [w.id, { hired: 0, cost: w.cost, rate: w.rate }])),
    upgrades: {},
    achievements: {},
  };
}

const finite = (value, fallback) => (typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : fallback);

/** Rebuilds a saved game, keeping only known fields, so a damaged save still opens. */
export function restore(raw) {
  const fresh = newGame();
  if (!raw || typeof raw !== 'object') return fresh;
  const lab = Object.fromEntries(Object.entries(fresh.lab).map(([key, value]) => [key, finite(raw.lab && raw.lab[key], value)]));
  const research = Object.fromEntries(
    Object.entries(fresh.research).map(([id, value]) => {
      const saved = (raw.research && raw.research[id]) || {};
      return [id, Object.fromEntries(Object.entries(value).map(([key, v]) => [key, finite(saved[key], v)]))];
    }),
  );
  const workers = Object.fromEntries(
    Object.entries(fresh.workers).map(([id, value]) => {
      const saved = (raw.workers && raw.workers[id]) || {};
      return [id, Object.fromEntries(Object.entries(value).map(([key, v]) => [key, finite(saved[key], v)]))];
    }),
  );
  const upgrades = {};
  for (const u of UPGRADES) if (raw.upgrades && raw.upgrades[u.id] === true) upgrades[u.id] = true;
  const achievements = {};
  for (const a of ACHIEVEMENTS) {
    const time = raw.achievements && raw.achievements[a.id];
    if (typeof time === 'number' && Number.isFinite(time)) achievements[a.id] = time;
  }
  return { lab, research, workers, upgrades, achievements };
}

function value(state, kind, id, property) {
  if (kind === 'lab') return state.lab[property];
  if (kind === 'worker') return state.workers[id][property];
  if (kind === 'research') return state.research[id][property];
  if (kind === 'upgrade') return state.upgrades[id] ? 1 : 0;
  return 0;
}

// MARK: - Actions

export const dataPerSecond = (state) => WORKERS.reduce((sum, w) => sum + state.workers[w.id].hired * state.workers[w.id].rate, 0);
export const fundingPerSecond = (state) => state.lab.reputation * state.lab.factor;
export const staff = (state) => WORKERS.reduce((sum, w) => sum + state.workers[w.id].hired, 0);

/** One tap on the detector. */
export function collide(state) {
  const amount = state.lab.detector;
  return {
    ...state,
    lab: { ...state.lab, clicks: state.lab.clicks + 1, data: state.lab.data + amount, dataCollected: state.lab.dataCollected + amount },
  };
}

/** Passes `seconds` of time: grants arrive and staff collect data. */
export function tick(state, seconds = 1) {
  if (seconds <= 0) return state;
  const grant = fundingPerSecond(state) * seconds;
  const data = dataPerSecond(state) * seconds;
  return {
    ...state,
    lab: {
      ...state.lab,
      money: state.lab.money + grant,
      moneyCollected: state.lab.moneyCollected + grant,
      data: state.lab.data + data,
      dataCollected: state.lab.dataCollected + data,
      time: state.lab.time + seconds * 1000,
    },
  };
}

export function researchVisible(state, id) {
  const r = state.research[id];
  return r.level > 0 || state.lab.data >= r.cost * VISIBILITY;
}

export function research(state, id) {
  const r = state.research[id];
  const spec = RESEARCH.find((x) => x.id === id);
  if (!r || state.lab.data < r.cost) return state;
  return {
    ...state,
    lab: {
      ...state.lab,
      data: state.lab.data - r.cost,
      dataSpent: state.lab.dataSpent + r.cost,
      reputation: state.lab.reputation + r.reputation,
    },
    research: { ...state.research, [id]: { ...r, level: r.level + 1, cost: Math.floor(r.cost * spec.increase) } },
  };
}

/** The info levels unlocked so far, and whether there is something not yet read. */
export function infoStatus(state, id) {
  const spec = RESEARCH.find((x) => x.id === id);
  const r = state.research[id];
  const unlocked = spec.info.filter((level) => r.level >= level);
  const latest = unlocked.length ? unlocked[unlocked.length - 1] : 0;
  return { latest, unread: latest > r.read };
}

export function markRead(state, id) {
  const { latest } = infoStatus(state, id);
  const r = state.research[id];
  if (latest <= r.read) return state;
  return { ...state, research: { ...state.research, [id]: { ...r, read: latest } } };
}

export function workerVisible(state, id) {
  const w = state.workers[id];
  return w.hired > 0 || state.lab.money >= w.cost * VISIBILITY;
}

export function hire(state, id) {
  const w = state.workers[id];
  const spec = WORKERS.find((x) => x.id === id);
  if (!w || state.lab.money < w.cost) return state;
  return {
    ...state,
    lab: { ...state.lab, money: state.lab.money - w.cost, moneySpent: state.lab.moneySpent + w.cost },
    workers: { ...state.workers, [id]: { ...w, hired: w.hired + 1, cost: Math.floor(w.cost * spec.increase) } },
  };
}

export const upgradeById = (id) => UPGRADES.find((u) => u.id === id);

export function meetsRequirements(state, upgrade) {
  return upgrade.requires.every(([kind, id, property, threshold]) => value(state, kind, id, property) >= threshold);
}

export function upgradeVisible(state, upgrade) {
  return !state.upgrades[upgrade.id] && meetsRequirements(state, upgrade) && state.lab.money >= upgrade.cost * VISIBILITY;
}

export function buyUpgrade(state, id) {
  const upgrade = upgradeById(id);
  if (!upgrade || state.upgrades[id] || !meetsRequirements(state, upgrade) || state.lab.money < upgrade.cost) return state;
  const next = {
    ...state,
    lab: { ...state.lab, money: state.lab.money - upgrade.cost, moneySpent: state.lab.moneySpent + upgrade.cost },
    workers: { ...state.workers },
    research: { ...state.research },
    upgrades: { ...state.upgrades, [id]: true },
  };
  const apply = (current) => current * (upgrade.factor || 1) + (upgrade.constant || 0);
  for (const [kind, target, property] of upgrade.targets) {
    if (kind === 'lab') next.lab[property] = apply(next.lab[property]);
    else if (kind === 'worker') next.workers[target] = { ...next.workers[target], [property]: apply(next.workers[target][property]) };
    else if (kind === 'research') next.research[target] = { ...next.research[target], [property]: apply(next.research[target][property]) };
  }
  return next;
}

/** Records awards newly earned. Returns { state, fresh } with the new award ids. */
export function checkAchievements(state) {
  const fresh = ACHIEVEMENTS.filter((a) => !(a.id in state.achievements) && value(state, a.kind, a.target, a.property) >= a.threshold).map((a) => a.id);
  if (fresh.length === 0) return { state, fresh };
  const achievements = { ...state.achievements };
  for (const id of fresh) achievements[id] = state.lab.time;
  return { state: { ...state, achievements }, fresh };
}

// MARK: - Formatting

const PREFIXES = [
  [1e24, 'Y'],
  [1e21, 'Z'],
  [1e18, 'E'],
  [1e15, 'P'],
  [1e12, 'T'],
  [1e9, 'B'],
  [1e6, 'M'],
  [1e3, 'k'],
];

export function formatNumber(number) {
  const abs = Math.abs(number);
  for (const [magnitude, label] of PREFIXES) if (abs >= magnitude) return (number / magnitude).toFixed(1) + label;
  return String(Math.floor(number));
}

export function formatDuration(ms) {
  const total = Math.floor(ms / 1000);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`;
}
