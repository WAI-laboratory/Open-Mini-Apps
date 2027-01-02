/**
 * Pixel Broker — the trading rules, pure and DOM-free.
 *
 * A run is a plain JSON-friendly object. Trading happens at today's price;
 * ringing the closing bell applies today's Morning Wire, pays any dividend,
 * moves prices, and either opens the next day or grades the run.
 */

import {
  DIVIDEND_EVERY,
  SCENARIOS,
  SCENARIO_BY_ID,
  SCENARIO_IDS,
  STAR_THRESHOLDS,
  STOCKS,
  STOCK_BY_ID,
  STOCK_IDS,
  clamp,
  pctChange,
  round2,
  round4,
} from './config.js';
import { gaussian, generateNews, isValidNews, makeRngState, nextRandom, randomSeed } from './market.js';

export const STATE_VERSION = 1;
export const MAX_TRADES = 300;

export function scenarioOf(state) {
  return SCENARIO_BY_ID[state.scenarioId];
}

function emptyPositions() {
  return Object.fromEntries(STOCK_IDS.map((id) => [id, { shares: 0, avgCost: 0 }]));
}

function copyPrices(prices) {
  return Object.fromEntries(STOCK_IDS.map((id) => [id, prices[id]]));
}

export function createRun({ scenarioId = 'rookie', seed } = {}) {
  const scenario = SCENARIO_BY_ID[scenarioId];
  if (!scenario) throw new Error(`Unknown scenario: ${scenarioId}`);
  const runSeed = Number.isFinite(Number(seed)) && Number(seed) > 0 ? Number(seed) >>> 0 : randomSeed();
  const prices = {};
  const state = {
    version: STATE_VERSION,
    scenarioId: scenario.id,
    seed: runSeed,
    rngState: makeRngState(runSeed),
    day: 1,
    days: scenario.days,
    startCash: scenario.startCash,
    goal: scenario.goal,
    cash: scenario.startCash,
    positions: emptyPositions(),
    prices,
    initialPrices: {},
    history: [],
    news: null,
    recentNews: [],
    recentTargets: [],
    dayReport: null,
    trades: [],
    tradesCount: 0,
    realized: 0,
    bestTrade: 0,
    dividends: 0,
    status: 'playing',
    result: null,
  };
  for (const stock of STOCKS) {
    const wiggle = 1 + (nextRandom(state) * 2 - 1) * 0.02;
    prices[stock.id] = Math.max(1, round2(stock.basePrice * wiggle));
  }
  state.initialPrices = copyPrices(prices);
  state.history = [{ prices: copyPrices(prices), index: 100 }];
  state.news = generateNews(state, scenario);
  return state;
}

export function pricesOf(state) {
  return state.prices;
}

export function holdingsValue(state) {
  let total = 0;
  for (const id of STOCK_IDS) total += state.positions[id].shares * state.prices[id];
  return round2(total);
}

export function netWorth(state) {
  return round2(state.cash + STOCK_IDS.reduce((sum, id) => sum + state.positions[id].shares * state.prices[id], 0));
}

export function currentIndex(state) {
  const history = state.history;
  return history.length ? history[history.length - 1].index : 100;
}

export function dayChangePct(state, ticker) {
  const history = state.history;
  if (!history || history.length < 2) return 0;
  const previous = history[history.length - 2].prices[ticker];
  return pctChange(previous, state.prices[ticker]);
}

export function positionOf(state, ticker) {
  const position = state.positions[ticker];
  const price = state.prices[ticker];
  const value = round2(position.shares * price);
  const cost = round2(position.shares * position.avgCost);
  const pnl = round2(value - cost);
  const pnlPct = cost > 0 ? (pnl / cost) * 100 : 0;
  return {
    shares: position.shares,
    avgCost: position.avgCost,
    price,
    value,
    cost,
    pnl,
    pnlPct,
  };
}

export function maxBuy(state, ticker) {
  const price = state.prices[ticker];
  if (!(price > 0) || state.status !== 'playing') return 0;
  return Math.max(0, Math.floor((state.cash + 1e-9) / price));
}

function cleanQty(qty) {
  const value = Number(qty);
  return Number.isInteger(value) && value > 0 ? value : 0;
}

/** Buy whole shares at today's price. Returns { ok, cost } or { ok:false, reason }. */
export function buy(state, ticker, qty) {
  if (state.status !== 'playing') return { ok: false, reason: 'closed' };
  if (!STOCK_BY_ID[ticker]) return { ok: false, reason: 'stock' };
  const count = cleanQty(qty);
  if (!count) return { ok: false, reason: 'qty' };
  const price = state.prices[ticker];
  const cost = round2(price * count);
  if (cost > state.cash + 1e-9) return { ok: false, reason: 'cash' };
  const position = state.positions[ticker];
  const oldShares = position.shares;
  const nextShares = oldShares + count;
  position.avgCost = round4((oldShares * position.avgCost + count * price) / nextShares);
  position.shares = nextShares;
  state.cash = round2(state.cash - cost);
  state.tradesCount += 1;
  state.trades.push({ day: state.day, ticker, side: 'buy', qty: count, price, pl: 0 });
  if (state.trades.length > MAX_TRADES) state.trades.splice(0, state.trades.length - MAX_TRADES);
  return { ok: true, cost };
}

/** Sell whole shares at today's price, realizing profit or loss. */
export function sell(state, ticker, qty) {
  if (state.status !== 'playing') return { ok: false, reason: 'closed' };
  if (!STOCK_BY_ID[ticker]) return { ok: false, reason: 'stock' };
  const count = cleanQty(qty);
  if (!count) return { ok: false, reason: 'qty' };
  const position = state.positions[ticker];
  if (count > position.shares) return { ok: false, reason: 'shares' };
  const price = state.prices[ticker];
  const proceeds = round2(price * count);
  const pnl = round2((price - position.avgCost) * count);
  state.cash = round2(state.cash + proceeds);
  state.realized = round2(state.realized + pnl);
  if (pnl > state.bestTrade) state.bestTrade = round2(pnl);
  position.shares -= count;
  if (position.shares === 0) position.avgCost = 0;
  state.tradesCount += 1;
  state.trades.push({ day: state.day, ticker, side: 'sell', qty: count, price, pl: pnl });
  if (state.trades.length > MAX_TRADES) state.trades.splice(0, state.trades.length - MAX_TRADES);
  return { ok: true, amount: proceeds, pnl };
}

export function starsFor(scenario, finalNetWorth, won) {
  if (!won) return 0;
  if (finalNetWorth >= scenario.goal * STAR_THRESHOLDS[2]) return 3;
  if (finalNetWorth >= scenario.goal * STAR_THRESHOLDS[1]) return 2;
  return 1;
}

function snapshotNews(news) {
  return {
    templateId: news.templateId,
    kind: news.kind,
    tone: news.tone,
    target: news.target,
    reliability: news.reliability,
    truth: news.truth,
    effects: { ...news.effects },
  };
}

/**
 * Ring the closing bell: pay dividends, apply today's news and noise, record
 * the report and open the next day (or grade the finished run).
 */
export function advanceDay(state) {
  if (state.status !== 'playing') return state;
  const scenario = scenarioOf(state);
  const closingDay = state.day;
  const previousPrices = { ...state.prices };
  const previousIndex = currentIndex(state);

  let dividendsPaid = 0;
  const dividendByStock = {};
  if (closingDay % DIVIDEND_EVERY === 0) {
    for (const stock of STOCKS) {
      if (!(stock.dividend > 0)) continue;
      const shares = state.positions[stock.id].shares;
      if (shares <= 0) continue;
      const amount = round2(shares * stock.dividend);
      if (amount <= 0) continue;
      dividendByStock[stock.id] = amount;
      dividendsPaid = round2(dividendsPaid + amount);
    }
    state.cash = round2(state.cash + dividendsPaid);
    state.dividends = round2(state.dividends + dividendsPaid);
  }

  const marketShock = clamp(gaussian(state) * 0.011 * scenario.volatility, -0.07, 0.07);
  const nextPrices = {};
  for (const stock of STOCKS) {
    const idio = clamp(gaussian(state) * stock.sigma * scenario.volatility, -0.16, 0.16);
    const newsEffect = Number(state.news?.effects?.[stock.id]) || 0;
    const move = clamp(stock.drift + stock.beta * marketShock + idio + newsEffect, -0.5, 0.6);
    nextPrices[stock.id] = Math.max(1, round2(previousPrices[stock.id] * (1 + move)));
  }

  state.prices = nextPrices;
  const ratios = STOCK_IDS.map((id) => nextPrices[id] / state.initialPrices[id]);
  const newIndex = round2((ratios.reduce((sum, value) => sum + value, 0) / ratios.length) * 100);
  state.history.push({ prices: copyPrices(nextPrices), index: newIndex });

  const changes = {};
  for (const id of STOCK_IDS) changes[id] = pctChange(previousPrices[id], nextPrices[id]);
  const report = {
    day: closingDay,
    changes,
    index: newIndex,
    indexChange: pctChange(previousIndex, newIndex),
    news: state.news ? snapshotNews(state.news) : null,
    dividends: { total: dividendsPaid, byStock: dividendByStock },
    netWorth: 0,
  };
  const worth = netWorth(state);
  report.netWorth = worth;
  state.dayReport = report;

  if (closingDay >= scenario.days) {
    const won = worth >= scenario.goal - 0.005;
    state.status = won ? 'won' : 'lost';
    state.result = {
      won,
      finalNetWorth: worth,
      startCash: scenario.startCash,
      goal: scenario.goal,
      profit: round2(worth - scenario.startCash),
      returnPct: pctChange(scenario.startCash, worth),
      indexReturnPct: round2(newIndex - 100),
      stars: starsFor(scenario, worth, won),
      trades: state.tradesCount,
      dividends: state.dividends,
      bestTrade: state.bestTrade,
      days: scenario.days,
      realized: state.realized,
    };
    return state;
  }

  state.day = closingDay + 1;
  state.news = generateNews(state, scenario);
  return state;
}

function finitePositive(value) {
  return Number.isFinite(value) && value > 0;
}

function validPrices(prices) {
  return Boolean(prices) && typeof prices === 'object' && STOCK_IDS.every((id) => finitePositive(prices[id]));
}

function isIntInRange(value, min, max) {
  return Number.isInteger(value) && value >= min && value <= max;
}

/**
 * Validate an untrusted saved run (for example from IndexedDB) and rebuild a
 * clean copy. Returns null for anything that is not a live, consistent run.
 */
export function restoreRun(raw) {
  try {
    if (!raw || typeof raw !== 'object' || raw.version !== STATE_VERSION) return null;
    if (!SCENARIO_IDS.includes(raw.scenarioId)) return null;
    const scenario = SCENARIO_BY_ID[raw.scenarioId];
    if (raw.status !== 'playing') return null;
    if (!isIntInRange(raw.day, 1, scenario.days)) return null;
    if (raw.days !== scenario.days || raw.startCash !== scenario.startCash || raw.goal !== scenario.goal) return null;
    if (!Number.isInteger(raw.rngState) || raw.rngState < 0 || raw.rngState > 0xffffffff) return null;
    if (!Number.isFinite(raw.cash) || raw.cash < -0.005) return null;
    if (!validPrices(raw.prices) || !validPrices(raw.initialPrices)) return null;
    if (!Array.isArray(raw.history) || raw.history.length !== raw.day) return null;
    if (!raw.positions || typeof raw.positions !== 'object') return null;

    const positions = {};
    for (const id of STOCK_IDS) {
      const position = raw.positions[id];
      if (!position || typeof position !== 'object') return null;
      if (!Number.isInteger(position.shares) || position.shares < 0) return null;
      if (!Number.isFinite(position.avgCost) || position.avgCost < 0) return null;
      if (position.shares === 0 && Math.abs(position.avgCost) > 1e-9) return null;
      if (position.shares > 0 && !(position.avgCost > 0)) return null;
      positions[id] = { shares: position.shares, avgCost: position.avgCost };
    }

    const history = [];
    for (let index = 0; index < raw.history.length; index += 1) {
      const point = raw.history[index];
      if (!point || typeof point !== 'object' || !validPrices(point.prices) || !finitePositive(point.index)) return null;
      if (index === 0 && Math.abs(point.index - 100) > 0.001) return null;
      history.push({ prices: copyPrices(point.prices), index: point.index });
    }
    const latest = history[history.length - 1];
    for (const id of STOCK_IDS) {
      if (Math.abs(latest.prices[id] - raw.prices[id]) > 0.001) return null;
    }

    if (!isValidNews(raw.news)) return null;
    const news = {
      templateId: raw.news.templateId,
      kind: raw.news.kind,
      tone: raw.news.tone,
      target: raw.news.target ?? null,
      reliability: raw.news.reliability,
      truth: typeof raw.news.truth === 'boolean' ? raw.news.truth : null,
      effects: Object.fromEntries(STOCK_IDS.map((id) => [id, Number(raw.news.effects[id])])),
    };

    const recentNews = Array.isArray(raw.recentNews)
      ? raw.recentNews.filter((id) => typeof id === 'string').slice(-4)
      : [];
    const recentTargets = Array.isArray(raw.recentTargets)
      ? raw.recentTargets.filter((id) => STOCK_BY_ID[id]).slice(-2)
      : [];

    const trades = [];
    if (Array.isArray(raw.trades)) {
      for (const trade of raw.trades.slice(-MAX_TRADES)) {
        if (!trade || typeof trade !== 'object') return null;
        if (!STOCK_BY_ID[trade.ticker]) return null;
        if (trade.side !== 'buy' && trade.side !== 'sell') return null;
        if (!isIntInRange(trade.day, 1, scenario.days)) return null;
        if (!Number.isInteger(trade.qty) || trade.qty <= 0) return null;
        if (!finitePositive(trade.price)) return null;
        if (!Number.isFinite(trade.pl)) return null;
        trades.push({ day: trade.day, ticker: trade.ticker, side: trade.side, qty: trade.qty, price: trade.price, pl: trade.pl });
      }
    }

    const numberField = (value, fallback = 0) => (Number.isFinite(value) ? value : fallback);
    if (!Number.isInteger(raw.tradesCount) || raw.tradesCount < trades.length) return null;
    if (!Number.isFinite(raw.realized) || !Number.isFinite(raw.bestTrade) || !Number.isFinite(raw.dividends)) return null;

    return {
      version: STATE_VERSION,
      scenarioId: scenario.id,
      seed: Number.isFinite(raw.seed) ? raw.seed >>> 0 : 1,
      rngState: raw.rngState >>> 0,
      day: raw.day,
      days: scenario.days,
      startCash: scenario.startCash,
      goal: scenario.goal,
      cash: round2(raw.cash),
      positions,
      prices: copyPrices(raw.prices),
      initialPrices: copyPrices(raw.initialPrices),
      history,
      news,
      recentNews,
      recentTargets,
      dayReport: null,
      trades,
      tradesCount: raw.tradesCount,
      realized: round2(numberField(raw.realized)),
      bestTrade: round2(Math.max(0, numberField(raw.bestTrade))),
      dividends: round2(Math.max(0, numberField(raw.dividends))),
      status: 'playing',
      result: null,
    };
  } catch {
    return null;
  }
}

export function scenarioList() {
  return SCENARIOS.slice().sort((a, b) => a.order - b.order);
}
