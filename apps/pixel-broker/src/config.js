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
    sector: 'tech',
    shares: 420_000_000,
    eps: 1.85,
    low52: 24.1,
    high52: 49.8,
    baseVolume: 18_400_000,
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
    sector: 'industrial',
    shares: 185_000_000,
    eps: 2.45,
    low52: 43.5,
    high52: 94.2,
    baseVolume: 9_600_000,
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
    sector: 'consumer',
    shares: 310_000_000,
    eps: 0.92,
    low52: 12.4,
    high52: 21.8,
    baseVolume: 6_400_000,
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
    sector: 'materials',
    shares: 240_000_000,
    eps: 1.25,
    low52: 17.6,
    high52: 38.9,
    baseVolume: 12_800_000,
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
    sector: 'utilities',
    shares: 520_000_000,
    eps: 3.55,
    low52: 41.8,
    high52: 62.5,
    baseVolume: 5_800_000,
  },
];

export const STOCK_IDS = STOCKS.map((stock) => stock.id);
export const STOCK_BY_ID = Object.fromEntries(STOCKS.map((stock) => [stock.id, stock]));
export const SECTOR_IDS = [...new Set(STOCKS.map((stock) => stock.sector))];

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
 * for simple templates and `reason` is the short "why it moved" label used in
 * the closing report. The strings live in strings.js under
 * news_<id>_head / news_<id>_body, and the reason under <reason>.
 */
export const NEWS_TEMPLATES = {
  stockUp1: { kind: 'stock', tone: 1, category: 'stockUp', reason: 'reasonContractWin' },
  stockUp2: { kind: 'stock', tone: 1, category: 'stockUp', reason: 'reasonAnalystUpgrade' },
  stockUp3: { kind: 'stock', tone: 1, category: 'stockUp', reason: 'reasonHype' },
  stockDown1: { kind: 'stock', tone: -1, category: 'stockDown', reason: 'reasonSetback' },
  stockDown2: { kind: 'stock', tone: -1, category: 'stockDown', reason: 'reasonCostCut' },
  stockDown3: { kind: 'stock', tone: -1, category: 'stockDown', reason: 'reasonSupplyTrouble' },
  earningsBeat: { kind: 'stock', tone: 1, category: 'earningsBeat', reason: 'reasonEarningsBeat' },
  earningsMiss: { kind: 'stock', tone: -1, category: 'earningsMiss', reason: 'reasonEarningsMiss' },
  guidanceCut: { kind: 'stock', tone: -1, category: 'guidanceCut', reason: 'reasonGuidanceCut' },
  regulationRelief: { kind: 'stock', tone: 1, category: 'regulationRelief', reason: 'reasonRegulationRelief' },
  regulationCrackdown: { kind: 'stock', tone: -1, category: 'regulationCrackdown', reason: 'reasonRegulationCrackdown' },
  takeoverBid: { kind: 'stock', tone: 1, category: 'takeoverBid', reason: 'reasonTakeoverBid' },
  cyberAttack: { kind: 'stock', tone: -1, category: 'cyberAttack', reason: 'reasonCyberAttack' },
  marketUp1: { kind: 'market', tone: 1, category: 'marketUp', reason: 'reasonRateCut' },
  marketUp2: { kind: 'market', tone: 1, category: 'marketUp', reason: 'reasonMarketJoy' },
  jobsBoom: { kind: 'market', tone: 1, category: 'jobsBoom', reason: 'reasonJobsBoom' },
  marketDown1: { kind: 'market', tone: -1, category: 'marketDown', reason: 'reasonRateHike' },
  marketDown2: { kind: 'market', tone: -1, category: 'marketDown', reason: 'reasonGlobalJitters' },
  inflationHot: { kind: 'market', tone: -1, category: 'inflationHot', reason: 'reasonInflationHot' },
  warOutbreak: { kind: 'market', tone: 0, category: 'warOutbreak', reason: 'reasonWarOutbreak' },
  peaceDeal: { kind: 'market', tone: 0, category: 'peaceDeal', reason: 'reasonPeaceDeal' },
  tradeTariffs: { kind: 'market', tone: 0, category: 'tradeTariffs', reason: 'reasonTradeTariffs' },
  rotationDefensive: { kind: 'market', tone: 0, category: 'rotationDefensive', reason: 'reasonRotationIn' },
  rotationRiskOn: { kind: 'market', tone: 0, category: 'rotationRiskOn', reason: 'reasonRotationIn' },
  rumorUp: { kind: 'rumor', tone: 1, category: 'rumorUp', reason: 'reasonRumorTrue' },
  rumorDown: { kind: 'rumor', tone: -1, category: 'rumorDown', reason: 'reasonRumorTrue' },
};

export const NEWS_TEMPLATE_IDS = Object.keys(NEWS_TEMPLATES);

export const RUMOR_RELIABILITY = 0.7;

/** Annual dividend used for the dividend-yield statistic. */
export function annualDividend(stock) {
  return round2((Number(stock?.dividend) || 0) * 4);
}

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
