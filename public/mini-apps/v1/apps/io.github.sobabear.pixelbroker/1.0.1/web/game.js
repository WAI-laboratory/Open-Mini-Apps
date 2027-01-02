/**
 * Pixel Broker — the trading rules, pure and DOM-free.
 *
 * A run is a plain JSON-friendly object. Trading happens at today's price;
 * ringing the closing bell applies today's Morning Wire, pays any dividend,
 * moves prices using market + sector + company factors, records why each
 * stock moved, and either opens the next day or grades the run.
 */

import {
  DIVIDEND_EVERY,
  NEWS_TEMPLATES,
  SCENARIOS,
  SCENARIO_BY_ID,
  SCENARIO_IDS,
  SECTOR_IDS,
  STAR_THRESHOLDS,
  STOCKS,
  STOCK_BY_ID,
  STOCK_IDS,
  annualDividend,
  clamp,
  pctChange,
  round2,
  round4,
} from './config.js';
import { gaussian, generateNews, isValidNews, makeRngState, nextRandom, randomSeed } from './market.js';

export const STATE_VERSION = 2;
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

function defaultRanges(initialPrices) {
  return Object.fromEntries(
    STOCKS.map((stock) => {
      const scale = initialPrices[stock.id] / stock.basePrice;
      return [
        stock.id,
        {
          low: round2(stock.low52 * scale),
          high: round2(stock.high52 * scale),
        },
      ];
    }),
  );
}

function defaultEps() {
  return Object.fromEntries(STOCKS.map((stock) => [stock.id, stock.eps]));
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
    volumes: {},
    eps: defaultEps(),
    ranges: {},
    status: 'playing',
    result: null,
  };
  for (const stock of STOCKS) {
    const wiggle = 1 + (nextRandom(state) * 2 - 1) * 0.02;
    prices[stock.id] = Math.max(1, round2(stock.basePrice * wiggle));
  }
  state.initialPrices = copyPrices(prices);
  state.ranges = defaultRanges(prices);
  for (const stock of STOCKS) {
    state.volumes[stock.id] = Math.round(stock.baseVolume * (0.8 + nextRandom(state) * 0.4));
  }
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

/** Fundamental snapshot shown in the stock panel. */
export function stockStats(state, ticker) {
  const stock = STOCK_BY_ID[ticker];
  const price = state.prices[ticker];
  const eps = state.eps?.[ticker] || stock.eps;
  const range = state.ranges?.[ticker] || { low: stock.low52, high: stock.high52 };
  const volume = state.volumes?.[ticker] || stock.baseVolume;
  const span = range.high - range.low;
  return {
    price,
    eps,
    pe: eps > 0 ? price / eps : 0,
    marketCap: price * stock.shares,
    dividendYieldPct: price > 0 ? (annualDividend(stock) / price) * 100 : 0,
    beta: stock.beta,
    volume,
    low52: range.low,
    high52: range.high,
    rangePct: span > 0 ? clamp(((price - range.low) / span) * 100, 0, 100) : 50,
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

/** Rebuild a clean copy of a saved closing report so "why it moved" survives reloads. */
function sanitizeReport(raw, days) {
  try {
    if (!raw || typeof raw !== 'object' || !isIntInRange(raw.day, 1, days)) return null;
    if (!isValidNews(raw.news)) return null;
    if (!raw.changes || !raw.reasons) return null;
    const changes = {};
    const reasons = {};
    for (const id of STOCK_IDS) {
      if (!Number.isFinite(raw.changes[id])) return null;
      changes[id] = raw.changes[id];
      const reason = raw.reasons[id];
      if (!reason || typeof reason !== 'object' || typeof reason.key !== 'string' || !reason.key.startsWith('reason')) return null;
      reasons[id] = {
        key: reason.key,
        tone: Number.isFinite(reason.tone) ? reason.tone : 0,
        sector: reason.sector && SECTOR_IDS.includes(reason.sector) ? reason.sector : null,
      };
    }
    const news = {
      templateId: raw.news.templateId,
      kind: raw.news.kind,
      tone: raw.news.tone,
      target: raw.news.target ?? null,
      reliability: raw.news.reliability,
      truth: typeof raw.news.truth === 'boolean' ? raw.news.truth : null,
      effects: Object.fromEntries(STOCK_IDS.map((id) => [id, Number(raw.news.effects[id])])),
    };
    const volumes = {};
    for (const id of STOCK_IDS) {
      volumes[id] = finitePositive(raw.volumes?.[id]) ? Math.round(raw.volumes[id]) : STOCK_BY_ID[id].baseVolume;
    }
    const sectorShockPct = {};
    for (const sector of SECTOR_IDS) {
      sectorShockPct[sector] = Number.isFinite(raw.sectorShockPct?.[sector]) ? raw.sectorShockPct[sector] : 0;
    }
    const dividendByStock = {};
    if (raw.dividends?.byStock && typeof raw.dividends.byStock === 'object') {
      for (const id of STOCK_IDS) {
        if (finitePositive(raw.dividends.byStock[id])) dividendByStock[id] = round2(raw.dividends.byStock[id]);
      }
    }
    return {
      day: raw.day,
      changes,
      index: Number.isFinite(raw.index) ? raw.index : 100,
      indexChange: Number.isFinite(raw.indexChange) ? raw.indexChange : 0,
      news,
      reasons,
      volumes,
      marketShockPct: Number.isFinite(raw.marketShockPct) ? raw.marketShockPct : 0,
      sectorShockPct,
      dividends: {
        total: Number.isFinite(raw.dividends?.total) && raw.dividends.total >= 0 ? round2(raw.dividends.total) : 0,
        byStock: dividendByStock,
      },
      netWorth: Number.isFinite(raw.netWorth) && raw.netWorth >= 0 ? round2(raw.netWorth) : 0,
    };
  } catch {
    return null;
  }
}

/** Short "why it moved" label for one stock after a close. */
function stockReason(stock, news, effect, changePct, marketPct, sectorPct, noisePct) {
  const template = news ? NEWS_TEMPLATES[news.templateId] : null;
  const newsPct = effect * 100;
  const nonNewsPct = marketPct + sectorPct + noisePct;
  // The wire only gets the credit (or blame) when its move actually lines up
  // with the close, unless the news shock was large enough to overpower the rest.
  const newsDrives =
    Math.abs(effect) >= 0.006 &&
    (Math.sign(newsPct) === Math.sign(changePct) || Math.abs(newsPct) > Math.abs(nonNewsPct) * 1.5);
  if (news && newsDrives) {
    if (news.kind === 'rumor') {
      return { key: news.truth ? 'reasonRumorTrue' : 'reasonRumorFalse', tone: Math.sign(effect) || 0, sector: null };
    }
    const category = template?.category;
    if (category === 'rotationDefensive' || category === 'rotationRiskOn') {
      return { key: effect >= 0 ? 'reasonRotationIn' : 'reasonRotationOut', tone: Math.sign(effect) || 0, sector: null };
    }
    return { key: template?.reason || 'reasonNoNews', tone: Math.sign(effect) || 0, sector: null };
  }
  const contributions = [
    { type: 'market', value: marketPct },
    { type: 'sector', value: sectorPct },
    { type: 'noise', value: noisePct },
  ].sort((a, b) => Math.abs(b.value) - Math.abs(a.value));
  const top = contributions[0];
  if (top.type === 'market' && Math.abs(top.value) >= 0.15) {
    return { key: top.value >= 0 ? 'reasonMarketUp' : 'reasonMarketDown', tone: top.value >= 0 ? 1 : -1, sector: null };
  }
  if (top.type === 'sector' && Math.abs(top.value) >= 0.2) {
    return {
      key: top.value >= 0 ? 'reasonSectorUp' : 'reasonSectorDown',
      tone: top.value >= 0 ? 1 : -1,
      sector: stock.sector,
    };
  }
  if (Math.abs(changePct) >= 1.0) return { key: 'reasonNoNews', tone: Math.sign(changePct) || 0, sector: null };
  return { key: 'reasonQuiet', tone: 0, sector: null };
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

  // Earnings and guidance surprises also nudge the company's EPS.
  if (state.news?.kind === 'stock' && state.news.target) {
    const factor =
      state.news.templateId === 'earningsBeat'
        ? 1.04
        : state.news.templateId === 'earningsMiss'
          ? 0.95
          : state.news.templateId === 'guidanceCut'
            ? 0.97
            : 1;
    if (factor !== 1) {
      const id = state.news.target;
      state.eps[id] = round4(Math.max(0.05, (state.eps[id] || STOCK_BY_ID[id].eps) * factor));
    }
  }

  const marketShock = clamp(gaussian(state) * 0.011 * scenario.volatility, -0.07, 0.07);
  const sectorShocks = {};
  for (const sector of SECTOR_IDS) {
    sectorShocks[sector] = clamp(gaussian(state) * 0.006 * scenario.volatility, -0.03, 0.03);
  }

  const nextPrices = {};
  const components = {};
  for (const stock of STOCKS) {
    const idio = clamp(gaussian(state) * stock.sigma * scenario.volatility, -0.15, 0.15);
    const newsEffect = Number(state.news?.effects?.[stock.id]) || 0;
    const marketEffect = stock.beta * marketShock;
    const sectorEffect = sectorShocks[stock.sector] || 0;
    const noiseEffect = idio + stock.drift;
    const move = clamp(noiseEffect + marketEffect + sectorEffect + newsEffect, -0.55, 0.65);
    nextPrices[stock.id] = Math.max(1, round2(previousPrices[stock.id] * (1 + move)));
    components[stock.id] = { newsEffect, marketEffect, sectorEffect, noiseEffect, move };
  }

  state.prices = nextPrices;
  const ratios = STOCK_IDS.map((id) => nextPrices[id] / state.initialPrices[id]);
  const newIndex = round2((ratios.reduce((sum, value) => sum + value, 0) / ratios.length) * 100);
  state.history.push({ prices: copyPrices(nextPrices), index: newIndex });

  const changes = {};
  const volumes = {};
  const ranges = {};
  const reasons = {};
  for (const stock of STOCKS) {
    const id = stock.id;
    changes[id] = pctChange(previousPrices[id], nextPrices[id]);
    const component = components[id];
    // Eventful days and big moves trade heavier volume.
    const intensity = 1 + Math.min(2.5, Math.abs(component.move) * 9 + Math.abs(component.newsEffect) * 12);
    volumes[id] = Math.max(1000, Math.round(stock.baseVolume * intensity * (0.75 + nextRandom(state) * 0.5)));
    const previousRange = state.ranges?.[id] || defaultRanges(state.initialPrices)[id];
    ranges[id] = {
      low: round2(Math.min(previousRange.low, nextPrices[id])),
      high: round2(Math.max(previousRange.high, nextPrices[id])),
    };
    reasons[id] = stockReason(
      stock,
      state.news,
      component.newsEffect,
      changes[id],
      component.marketEffect * 100,
      component.sectorEffect * 100,
      component.noiseEffect * 100,
    );
  }
  state.volumes = volumes;
  state.ranges = ranges;

  const report = {
    day: closingDay,
    changes,
    index: newIndex,
    indexChange: pctChange(previousIndex, newIndex),
    news: state.news ? snapshotNews(state.news) : null,
    reasons,
    volumes: { ...volumes },
    marketShockPct: round2(marketShock * 100),
    sectorShockPct: Object.fromEntries(SECTOR_IDS.map((sector) => [sector, round2(sectorShocks[sector] * 100)])),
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
 * clean copy. Version 1 saves from Pixel Broker 1.0.0 are upgraded in place by
 * filling in volumes, EPS and 52-week ranges. Returns null for anything that
 * is not a live, consistent run.
 */
export function restoreRun(raw) {
  try {
    if (!raw || typeof raw !== 'object' || (raw.version !== 1 && raw.version !== STATE_VERSION)) return null;
    const legacy = raw.version === 1;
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

    const fallbackRanges = defaultRanges(raw.initialPrices);
    const volumes = {};
    const eps = {};
    const ranges = {};
    for (const stock of STOCKS) {
      const id = stock.id;
      const volume = raw.volumes?.[id];
      if (finitePositive(volume)) volumes[id] = Math.round(volume);
      else if (legacy) volumes[id] = stock.baseVolume;
      else return null;

      const earning = raw.eps?.[id];
      if (finitePositive(earning)) eps[id] = earning;
      else if (legacy) eps[id] = stock.eps;
      else return null;

      const range = raw.ranges?.[id];
      if (range && finitePositive(range.low) && finitePositive(range.high) && range.high >= range.low) {
        ranges[id] = { low: round2(range.low), high: round2(range.high) };
      } else if (legacy) {
        const lows = history.map((point) => point.prices[id]).concat(raw.prices[id]);
        ranges[id] = {
          low: round2(Math.min(fallbackRanges[id].low, ...lows)),
          high: round2(Math.max(fallbackRanges[id].high, ...lows)),
        };
      } else {
        return null;
      }
    }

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
      dayReport: sanitizeReport(raw.dayReport, scenario.days),
      trades,
      tradesCount: raw.tradesCount,
      realized: round2(numberField(raw.realized)),
      bestTrade: round2(Math.max(0, numberField(raw.bestTrade))),
      dividends: round2(Math.max(0, numberField(raw.dividends))),
      volumes,
      eps,
      ranges,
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
