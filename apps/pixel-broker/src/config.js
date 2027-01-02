/**
 * Pixel Broker — fictional market, desks and building order.
 *
 * Every company, price and headline is invented for this offline game.
 * The order of STOCKS matches the left-to-right order of the towers in the
 * pixel town and the ticker buttons above the chart.
 */

export const STOCKS = [
  {
    id: 'PIXL',
    name: 'PixelPlay',
    color: '#ff5d8f',
    dark: '#6e1d47',
    light: '#ffc2d6',
    basePrice: 38,
    drift: 0.0028,
    sigma: 0.036,
    beta: 1.35,
    dividend: 0,
    building: 'arcade',
    risk: 'high',
  },
  {
    id: 'BOLT',
    name: 'BoltWorks',
    color: '#ffb347',
    dark: '#6b3b0e',
    light: '#ffe0a8',
    basePrice: 72,
    drift: 0.0032,
    sigma: 0.05,
    beta: 1.6,
    dividend: 0,
    building: 'factory',
    risk: 'high',
  },
  {
    id: 'BREW',
    name: 'Pixel Brew',
    color: '#f0c98a',
    dark: '#5e4224',
    light: '#fff0d2',
    basePrice: 16,
    drift: 0.0012,
    sigma: 0.018,
    beta: 0.6,
    dividend: 0.07,
    building: 'cafe',
    risk: 'low',
  },
  {
    id: 'LUNA',
    name: 'Luna Ore',
    color: '#a78bfa',
    dark: '#3a2a78',
    light: '#d9ccff',
    basePrice: 28,
    drift: 0.002,
    sigma: 0.04,
    beta: 1.25,
    dividend: 0,
    building: 'observatory',
    risk: 'mid',
  },
  {
    id: 'GRID',
    name: 'GridCo',
    color: '#5ee6c3',
    dark: '#13574c',
    light: '#b9f7e8',
    basePrice: 54,
    drift: 0.001,
    sigma: 0.014,
    beta: 0.45,
    dividend: 0.28,
    building: 'power',
    risk: 'low',
  },
];

export const STOCK_IDS = STOCKS.map((stock) => stock.id);
export const STOCK_BY_ID = Object.fromEntries(STOCKS.map((stock) => [stock.id, stock]));

/** BREW and GRID pay shareholders every fifth close. */
export const DIVIDEND_EVERY = 5;

/** Three short desks. The next desk unlocks when the previous one is cleared. */
export const SCENARIOS = [
  {
    id: 'rookie',
    order: 0,
    days: 12,
    startCash: 1000,
    goal: 1300,
    volatility: 0.72,
    eventStrength: 0.9,
    rumorChance: 0.12,
    accent: '#ffd23f',
  },
  {
    id: 'trader',
    order: 1,
    days: 20,
    startCash: 2000,
    goal: 3600,
    volatility: 0.95,
    eventStrength: 1.0,
    rumorChance: 0.16,
    accent: '#5ee6c3',
  },
  {
    id: 'tycoon',
    order: 2,
    days: 28,
    startCash: 5000,
    goal: 13000,
    volatility: 1.15,
    eventStrength: 1.12,
    rumorChance: 0.2,
    accent: '#ff7a9c',
  },
];

export const SCENARIO_IDS = SCENARIOS.map((scenario) => scenario.id);
export const SCENARIO_BY_ID = Object.fromEntries(SCENARIOS.map((scenario) => [scenario.id, scenario]));

export const STAR_THRESHOLDS = [1, 1.15, 1.35];

/**
 * Headline templates. `kind` picks the badge, `tone` is the expected direction
 * and `target` says whether one ticker or the whole town is involved.
 * The strings live in strings.js under news_<id>_head / news_<id>_body.
 */
export const NEWS_TEMPLATES = {
  stockUp1: { kind: 'stock', tone: 1, category: 'stockUp' },
  stockUp2: { kind: 'stock', tone: 1, category: 'stockUp' },
  stockUp3: { kind: 'stock', tone: 1, category: 'stockUp' },
  stockDown1: { kind: 'stock', tone: -1, category: 'stockDown' },
  stockDown2: { kind: 'stock', tone: -1, category: 'stockDown' },
  stockDown3: { kind: 'stock', tone: -1, category: 'stockDown' },
  marketUp1: { kind: 'market', tone: 1, category: 'marketUp' },
  marketUp2: { kind: 'market', tone: 1, category: 'marketUp' },
  marketDown1: { kind: 'market', tone: -1, category: 'marketDown' },
  marketDown2: { kind: 'market', tone: -1, category: 'marketDown' },
  rotationDefensive: { kind: 'market', tone: 0, category: 'rotationDefensive' },
  rotationRiskOn: { kind: 'market', tone: 0, category: 'rotationRiskOn' },
  rumorUp: { kind: 'rumor', tone: 1, category: 'rumorUp' },
  rumorDown: { kind: 'rumor', tone: -1, category: 'rumorDown' },
};

export const NEWS_TEMPLATE_IDS = Object.keys(NEWS_TEMPLATES);

export const RUMOR_RELIABILITY = 0.7;

export const COLORS = Object.freeze({
  bg: '#080b1a',
  panel: '#11162e',
  panel2: '#19203f',
  ink: '#f7f3e8',
  muted: '#9aa3c7',
  line: '#2c3763',
  gold: '#ffd23f',
  green: '#5ee6a8',
  red: '#ff6b7a',
  cyan: '#5ee6c3',
  pink: '#ff7a9c',
  violet: '#a78bfa',
});

export function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

export function round2(value) {
  return Math.round((Number(value) + Number.EPSILON) * 100) / 100;
}

export function round4(value) {
  return Math.round((Number(value) + Number.EPSILON) * 10000) / 10000;
}

export function pctChange(from, to) {
  if (!(from > 0)) return 0;
  return ((to - from) / from) * 100;
}
