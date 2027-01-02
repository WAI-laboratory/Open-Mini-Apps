import {
  DIVIDEND_EVERY,
  NEWS_TEMPLATE_IDS,
  NEWS_TEMPLATES,
  RUMOR_RELIABILITY,
  SCENARIOS,
  SCENARIO_BY_ID,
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
} from '../../apps/pixel-broker/src/config.js';
import {
  advanceDay,
  buy,
  createRun,
  currentIndex,
  dayChangePct,
  holdingsValue,
  maxBuy,
  netWorth,
  positionOf,
  restoreRun,
  scenarioList,
  sell,
  starsFor,
  stockStats,
} from '../../apps/pixel-broker/src/game.js';
import {
  categoryWeights,
  generateNews,
  gaussian,
  isValidNews,
  makeRngState,
  nextRandom,
  randomSeed,
} from '../../apps/pixel-broker/src/market.js';
import {
  deskProgress,
  emptyProfile,
  emptySettings,
  hasWon,
  isUnlocked,
  markIntroSeen,
  nextScenarioId,
  normalizeProfile,
  normalizeSettings,
  previousScenarioId,
  recordResult,
  totalStars,
  unlockRequirement,
} from '../../apps/pixel-broker/src/profile.js';
import {
  DEMO_PRICES,
  HOME_SCENE,
  PIXEL_GLYPHS,
  drawScene,
  mixColor,
  pixelTextWidth,
  sceneLayout,
  sceneProgress,
  skyPalette,
} from '../../apps/pixel-broker/src/render.js';
import { STRINGS } from '../../apps/pixel-broker/src/strings.js';
import { createAudio } from '../../apps/pixel-broker/src/audio.js';

const asAny = (value: any) => value as any;

function followerRun(scenarioId: string, seed: number) {
  const run = createRun({ scenarioId, seed });
  while (run.status === 'playing') {
    for (const id of STOCK_IDS) {
      if (run.positions[id].shares > 0) sell(run, id, run.positions[id].shares);
    }
    const effects = run.news.effects as Record<string, number>;
    const best = STOCK_IDS.filter((id) => effects[id] > 0.005).sort((a, b) => effects[b] - effects[a])[0];
    if (best) {
      const qty = maxBuy(run, best);
      if (qty > 0) buy(run, best, qty);
    }
    advanceDay(run);
  }
  return run;
}

function mockContext() {
  const fills: Array<{ x: number; y: number; w: number; h: number; color: string }> = [];
  const ctx = {
    fillStyle: '#000000',
    globalAlpha: 1,
    imageSmoothingEnabled: true,
    clearRect() {},
    save() {},
    restore() {},
    beginPath() {},
    rect() {},
    clip() {},
    fillRect(x: number, y: number, w: number, h: number) {
      fills.push({ x, y, w, h, color: String(this.fillStyle) });
    },
  };
  return { ctx, fills };
}

describe('Pixel Broker config', () => {
  test('five fictional stocks and three ordered desks are well formed', () => {
    expect(STOCKS).toHaveLength(5);
    expect(new Set(STOCK_IDS).size).toBe(5);
    expect([...SECTOR_IDS].sort()).toEqual(['consumer', 'industrial', 'materials', 'tech', 'utilities']);
    for (const stock of STOCKS) {
      expect(stock.id).toMatch(/^[A-Z]{4}$/);
      expect(stock.basePrice).toBeGreaterThan(0);
      expect(stock.sigma).toBeGreaterThan(0);
      expect(stock.beta).toBeGreaterThan(0);
      expect(stock.color).toMatch(/^#[0-9a-f]{6}$/i);
      // Real-stock style fundamentals.
      expect(SECTOR_IDS).toContain(stock.sector);
      expect(stock.shares).toBeGreaterThan(0);
      expect(stock.eps).toBeGreaterThan(0);
      expect(stock.low52).toBeLessThan(stock.basePrice);
      expect(stock.high52).toBeGreaterThan(stock.basePrice);
      expect(stock.baseVolume).toBeGreaterThan(0);
      expect(stock.basePrice / stock.eps).toBeGreaterThan(5);
      expect(NEWS_TEMPLATE_IDS.length).toBeGreaterThan(10);
    }
    expect(annualDividend(STOCK_BY_ID.BREW)).toBeCloseTo(0.28, 6);
    expect(annualDividend(STOCK_BY_ID.GRID)).toBeCloseTo(1.12, 6);
    expect(annualDividend(STOCK_BY_ID.PIXL)).toBe(0);
    expect(scenarioList().map((desk) => desk.id)).toEqual(['rookie', 'trader', 'tycoon']);
    expect(SCENARIOS.every((desk, index, list) => index === 0 || desk.startCash > list[index - 1].startCash)).toBe(true);
    for (const desk of SCENARIOS) {
      expect(desk.goal).toBeGreaterThan(desk.startCash);
      expect(desk.days).toBeGreaterThan(0);
      expect(desk.rumorChance).toBeGreaterThan(0);
      expect(desk.rumorChance).toBeLessThan(0.5);
    }
    expect(SCENARIO_BY_ID.rookie).toMatchObject({ days: 12, startCash: 1000, goal: 1300 });
    expect(STOCK_BY_ID.BREW.dividend).toBeGreaterThan(0);
    expect(STOCK_BY_ID.GRID.dividend).toBeGreaterThan(0);
    expect(STAR_THRESHOLDS[0]).toBe(1);
  });

  test('rounding and percentage helpers behave predictably', () => {
    expect(round2(1.005)).toBe(1.01);
    expect(round2(2.675)).toBe(2.68);
    expect(pctChange(100, 110)).toBeCloseTo(10, 6);
    expect(pctChange(0, 10)).toBe(0);
    expect(clamp(5, 0, 3)).toBe(3);
    expect(clamp(-2, 0, 3)).toBe(0);
  });
});

describe('Pixel Broker market', () => {
  test('same seed gives the same run; different seeds differ', () => {
    const a = createRun({ scenarioId: 'rookie', seed: 42 });
    const b = createRun({ scenarioId: 'rookie', seed: 42 });
    const c = createRun({ scenarioId: 'rookie', seed: 43 });
    expect(a).toEqual(b);
    expect(a.prices).not.toEqual(c.prices);
    expect(a.news).toEqual(b.news);
    expect(a.cash).toBe(1000);
    expect(a.day).toBe(1);
    expect(a.status).toBe('playing');
    expect(a.history).toHaveLength(1);
    expect(a.history[0].index).toBe(100);
    expect(a.initialPrices).toEqual(a.prices);
    for (const id of STOCK_IDS) {
      expect(a.prices[id]).toBeGreaterThan(0);
      expect(Math.abs(a.prices[id] / STOCK_BY_ID[id].basePrice - 1)).toBeLessThanOrEqual(0.021);
    }
    // Every starting desk can afford at least one share of every stock.
    for (const desk of SCENARIOS) {
      for (const id of STOCK_IDS) expect(maxBuy(createRun({ scenarioId: desk.id, seed: 7 }), id)).toBeGreaterThan(0);
    }
  });

  test('rng helpers are deterministic and bounded', () => {
    const a = { rngState: makeRngState(99) };
    const b = { rngState: makeRngState(99) };
    for (let index = 0; index < 20; index += 1) expect(nextRandom(a)).toBe(nextRandom(b));
    for (let index = 0; index < 200; index += 1) {
      const roll = nextRandom(a);
      expect(roll).toBeGreaterThanOrEqual(0);
      expect(roll).toBeLessThan(1);
      const g = gaussian(a);
      expect(g).toBeGreaterThanOrEqual(-3);
      expect(g).toBeLessThanOrEqual(3);
    }
    expect(randomSeed()).toBeGreaterThan(0);
    expect(makeRngState(0)).toBeGreaterThan(0);
  });

  test('news categories cover the full probability space', () => {
    const weights = categoryWeights(0.16);
    const total = Object.values(weights).reduce((sum, value) => sum + value, 0);
    expect(total).toBeCloseTo(100, 6);
    expect(weights.rumorUp).toBeGreaterThan(0);
    expect(weights.rumorDown).toBe(weights.rumorUp);
    expect(categoryWeights(0).rumorUp).toBe(0);
    expect(categoryWeights(5).rumorUp).toBeGreaterThan(categoryWeights(0.12).rumorUp);
  });

  test('every generated news item is valid and follows its template rules', () => {
    const counts: Record<string, number> = {};
    const seen = new Set<string>();
    for (const scenarioId of ['rookie', 'trader', 'tycoon']) {
      const scenario = SCENARIO_BY_ID[scenarioId];
      for (let seed = 1; seed <= 150; seed += 1) {
        const run = createRun({ scenarioId, seed });
        for (let guard = 0; guard < 40 && run.status === 'playing'; guard += 1) {
          const news = run.news;
          expect(isValidNews(news)).toBe(true);
          const template = NEWS_TEMPLATES[news.templateId];
          expect(template).toBeTruthy();
          expect(news.kind).toBe(template.kind);
          expect(news.tone).toBe(template.tone);
          seen.add(news.templateId);
          counts[template.category] = (counts[template.category] || 0) + 1;
          const effects = news.effects as Record<string, number>;
          const values = STOCK_IDS.map((id) => effects[id]);
          expect(values.every((value) => Number.isFinite(value))).toBe(true);
          expect(Math.max(...values.map(Math.abs))).toBeLessThanOrEqual(0.2);
          if (template.kind === 'stock') {
            expect(STOCK_IDS).toContain(news.target);
            expect(effects[news.target]).not.toBe(0);
            expect(news.reliability).toBe(1);
            expect(news.truth).toBeNull();
            // Only the named stock gets a company-specific effect.
            for (const id of STOCK_IDS) if (id !== news.target) expect(effects[id]).toBe(0);
          } else if (template.kind === 'rumor') {
            expect(STOCK_IDS).toContain(news.target);
            expect(news.reliability).toBe(RUMOR_RELIABILITY);
            expect(typeof news.truth).toBe('boolean');
            if (news.truth) expect(Math.sign(effects[news.target])).toBe(news.tone);
            else expect(Math.sign(effects[news.target])).toBe(-news.tone);
          } else {
            expect(news.target).toBeNull();
            expect(news.reliability).toBe(1);
            if (template.category === 'warOutbreak') {
              expect(effects.BOLT).toBeGreaterThan(0);
              expect(effects.LUNA).toBeGreaterThan(0);
              expect(effects.GRID).toBeGreaterThan(0);
              expect(effects.PIXL).toBeLessThan(0);
              expect(effects.BREW).toBeGreaterThan(0);
            } else if (template.category === 'peaceDeal') {
              expect(effects.PIXL).toBeGreaterThan(0);
              expect(effects.BOLT).toBeGreaterThan(0);
              expect(effects.LUNA).toBeGreaterThan(0);
              expect(effects.GRID).toBeLessThan(0);
              expect(effects.BREW).toBeLessThan(0);
            } else if (template.category === 'tradeTariffs') {
              expect(effects.BOLT).toBeLessThan(0);
              expect(effects.LUNA).toBeLessThan(0);
              expect(effects.GRID).toBeGreaterThan(0);
              expect(effects.BREW).toBeGreaterThan(0);
              expect(effects.PIXL).toBeLessThan(0);
            } else if (news.tone !== 0) {
              expect(Math.sign(effects.BOLT)).toBe(news.tone);
              expect(Math.abs(effects.BOLT)).toBeGreaterThan(Math.abs(effects.GRID));
            }
          }
          advanceDay(run);
        }
      }
    }
    for (const templateId of NEWS_TEMPLATE_IDS) expect(seen.has(templateId)).toBe(true);
    for (const category of [
      'stockUp',
      'stockDown',
      'earningsBeat',
      'earningsMiss',
      'guidanceCut',
      'regulationRelief',
      'regulationCrackdown',
      'takeoverBid',
      'cyberAttack',
      'marketUp',
      'jobsBoom',
      'marketDown',
      'inflationHot',
      'warOutbreak',
      'peaceDeal',
      'tradeTariffs',
      'rotationDefensive',
      'rotationRiskOn',
      'rumorUp',
      'rumorDown',
    ]) {
      expect(counts[category]).toBeGreaterThan(0);
    }
  });

  test('generateNews avoids immediate repeats and validates junk', () => {
    const run = createRun({ scenarioId: 'rookie', seed: 3 });
    const scenario = SCENARIO_BY_ID.rookie;
    const first = run.news.templateId;
    const second = generateNews(run, scenario);
    expect(second.templateId).not.toBe(first);
    expect(isValidNews(null)).toBe(false);
    expect(isValidNews({})).toBe(false);
    expect(isValidNews({ ...run.news, templateId: 'nope' })).toBe(false);
    expect(isValidNews({ ...run.news, effects: { ...run.news.effects, PIXL: NaN } })).toBe(false);
    expect(isValidNews({ ...run.news, target: 'NOPE' })).toBe(false);
  });
});

describe('Pixel Broker trading rules', () => {
  test('buying spends cash, tracks average cost and records the trade', () => {
    const run = createRun({ scenarioId: 'rookie', seed: 54 });
    const price = run.prices.PIXL;
    const started = run.cash;
    const firstQty = Math.max(1, Math.floor(maxBuy(run, 'PIXL') / 2));
    const first = buy(run, 'PIXL', firstQty);
    expect(first).toEqual({ ok: true, cost: round2(price * firstQty) });
    expect(run.cash).toBe(round2(started - first.cost));
    expect(positionOf(run, 'PIXL').shares).toBe(firstQty);
    expect(positionOf(run, 'PIXL').avgCost).toBe(round2(price));

    const second = buy(run, 'PIXL', 1);
    expect(second.ok).toBe(true);
    const position = positionOf(run, 'PIXL');
    expect(position.shares).toBe(firstQty + 1);
    expect(position.avgCost).toBeCloseTo(price, 6);
    expect(run.tradesCount).toBe(2);
    expect(run.trades.filter((trade) => trade.side === 'buy')).toHaveLength(2);
    expect(netWorth(run)).toBeCloseTo(started, 1);
  });

  test('average cost blends different prices and selling realizes profit', () => {
    const run = createRun({ scenarioId: 'rookie', seed: 54 });
    run.cash = 100000;
    const p1 = 10;
    const p2 = 20;
    run.prices.PIXL = p1;
    expect(buy(run, 'PIXL', 10).ok).toBe(true);
    run.prices.PIXL = p2;
    expect(buy(run, 'PIXL', 10).ok).toBe(true);
    expect(positionOf(run, 'PIXL').avgCost).toBe(15);
    run.prices.PIXL = 30;
    const sale = sell(run, 'PIXL', 5);
    expect(sale).toEqual({ ok: true, amount: 150, pnl: 75 });
    expect(run.realized).toBe(75);
    expect(run.bestTrade).toBe(75);
    expect(positionOf(run, 'PIXL').shares).toBe(15);
    expect(positionOf(run, 'PIXL').avgCost).toBe(15);
    const rest = sell(run, 'PIXL', 15);
    expect(rest.ok).toBe(true);
    expect(positionOf(run, 'PIXL').shares).toBe(0);
    expect(run.positions.PIXL.avgCost).toBe(0);
    expect(run.realized).toBe(300);
    expect(run.bestTrade).toBe(225);
  });

  test('orders reject bad quantities, overspending and overselling', () => {
    const run = createRun({ scenarioId: 'rookie', seed: 54 });
    expect(buy(run, 'PIXL', 0)).toEqual({ ok: false, reason: 'qty' });
    expect(buy(run, 'PIXL', -3)).toEqual({ ok: false, reason: 'qty' });
    expect(buy(run, 'PIXL', 1.5)).toEqual({ ok: false, reason: 'qty' });
    expect(buy(run, 'PIXL', '2' as any)).toEqual({ ok: true, cost: round2(run.prices.PIXL * 2) });
    const tooMany = maxBuy(run, 'PIXL') + 1;
    expect(buy(run, 'PIXL', tooMany)).toEqual({ ok: false, reason: 'cash' });
    expect(buy(run, 'NOPE', 1)).toEqual({ ok: false, reason: 'stock' });
    expect(sell(run, 'PIXL', 99)).toEqual({ ok: false, reason: 'shares' });
    expect(sell(run, 'PIXL', 0)).toEqual({ ok: false, reason: 'qty' });
    expect(run.cash).toBeGreaterThanOrEqual(0);
    expect(run.tradesCount).toBe(1);
  });

  test('max buy leaves enough cash for the exact share count', () => {
    for (let seed = 1; seed <= 30; seed += 1) {
      const run = createRun({ scenarioId: 'rookie', seed });
      for (const id of STOCK_IDS) {
        const qty = maxBuy(run, id);
        expect(qty).toBeGreaterThan(0);
        expect(round2(qty * run.prices[id])).toBeLessThanOrEqual(run.cash);
        expect(round2((qty + 1) * run.prices[id])).toBeGreaterThan(run.cash);
      }
    }
  });

  test('finished runs refuse trades and advanceDay is a no-op', () => {
    const run = followerRun('rookie', 54);
    expect(run.status).toBe('won');
    const snapshot = JSON.stringify(run);
    expect(buy(run, 'PIXL', 1)).toEqual({ ok: false, reason: 'closed' });
    expect(sell(run, 'PIXL', 1)).toEqual({ ok: false, reason: 'closed' });
    advanceDay(run);
    expect(JSON.stringify(run)).toBe(snapshot);
  });
});

describe('Pixel Broker days, news and dividends', () => {
  test('ringing the bell moves prices, records history and opens the next day', () => {
    const run = createRun({ scenarioId: 'rookie', seed: 54 });
    const before = { ...run.prices };
    const news = run.news;
    advanceDay(run);
    expect(run.day).toBe(2);
    expect(run.status).toBe('playing');
    expect(run.history).toHaveLength(2);
    expect(run.dayReport.day).toBe(1);
    expect(run.dayReport.news).toEqual(news);
    expect(run.dayReport.netWorth).toBe(netWorth(run));
    expect(run.history[1].prices).toEqual(run.prices);
    for (const id of STOCK_IDS) {
      expect(run.prices[id]).not.toBe(before[id]);
      expect(run.prices[id]).toBeGreaterThanOrEqual(1);
      expect(run.dayReport.changes[id]).toBeCloseTo(pctChange(before[id], run.prices[id]), 6);
      expect(dayChangePct(run, id)).toBeCloseTo(run.dayReport.changes[id], 6);
    }
    const ratios = STOCK_IDS.map((id) => run.prices[id] / run.initialPrices[id]);
    expect(run.history[1].index).toBe(round2((ratios.reduce((a, b) => a + b, 0) / ratios.length) * 100));
    expect(run.dayReport.index).toBe(run.history[1].index);
    expect(run.news.templateId).not.toBe(news.templateId);
  });

  test('BREW and GRID pay dividends only on every fifth close', () => {
    const run = createRun({ scenarioId: 'rookie', seed: 54 });
    run.cash = 5000;
    buy(run, 'BREW', 100);
    buy(run, 'GRID', 10);
    while (run.day < DIVIDEND_EVERY) {
      advanceDay(run);
      expect(run.dayReport.dividends.total).toBe(0);
    }
    const beforeCash = run.cash;
    const expected = round2(100 * STOCK_BY_ID.BREW.dividend + 10 * STOCK_BY_ID.GRID.dividend);
    advanceDay(run);
    expect(run.day).toBe(DIVIDEND_EVERY + 1);
    expect(run.dayReport.dividends.total).toBe(expected);
    expect(run.dayReport.dividends.byStock).toEqual({
      BREW: round2(100 * STOCK_BY_ID.BREW.dividend),
      GRID: round2(10 * STOCK_BY_ID.GRID.dividend),
    });
    expect(run.dividends).toBe(expected);
    expect(run.cash).toBe(round2(beforeCash + expected));
    // Prices still moved; cash rose by exactly the dividend at the close.
    expect(run.cash).toBeGreaterThan(beforeCash);
    expect(run.dayReport.netWorth).toBe(netWorth(run));
  });

  test('holding no dividend stocks pays nothing on dividend day', () => {
    const run = createRun({ scenarioId: 'rookie', seed: 54 });
    buy(run, 'PIXL', 1);
    while (run.day <= DIVIDEND_EVERY) advanceDay(run);
    expect(run.dividends).toBe(0);
    expect(run.dayReport.dividends.total).toBe(0);
    expect(run.dayReport.dividends.byStock).toEqual({});
  });

  test('a news-following run on seed 52 clears Rookie Desk with three stars', () => {
    const run = followerRun('rookie', 52);
    expect(run.status).toBe('won');
    expect(run.day).toBe(12);
    expect(run.history).toHaveLength(13);
    expect(run.result.won).toBe(true);
    expect(run.result.finalNetWorth).toBe(1829.23);
    expect(run.result.stars).toBe(3);
    expect(run.result.trades).toBe(17);
    expect(run.result.bestTrade).toBe(149.28);
    expect(run.result.profit).toBe(829.23);
    expect(run.result.profit).toBe(round2(run.result.finalNetWorth - 1000));
    expect(run.result.returnPct).toBeCloseTo(82.923, 3);
    expect(run.result.indexReturnPct).toBe(20.24);
    expect(run.result.indexReturnPct).toBe(round2(currentIndex(run) - 100));
    expect(run.result.goal).toBe(1300);
    expect(run.result.startCash).toBe(1000);
    expect(run.result.dividends).toBe(0);
    expect(run.dayReport.day).toBe(12);
  });

  test('doing nothing loses, and the result explains why', () => {
    const run = createRun({ scenarioId: 'rookie', seed: 12345 });
    while (run.status === 'playing') advanceDay(run);
    expect(run.status).toBe('lost');
    expect(run.result.won).toBe(false);
    expect(run.result.stars).toBe(0);
    expect(run.result.finalNetWorth).toBe(1000);
    expect(run.result.profit).toBe(0);
    expect(run.tradesCount).toBe(0);
    expect(run.history).toHaveLength(13);
  });

  test('Trader and Tycoon desks have different lengths and grading', () => {
    const trader = followerRun('trader', 3);
    expect(trader.status).toBe('won');
    expect(trader.day).toBe(20);
    expect(trader.result.stars).toBe(3);
    expect(trader.result.finalNetWorth).toBe(6259.95);
    expect(trader.result.dividends).toBe(24.08);
    expect(trader.history).toHaveLength(21);

    const tycoon = followerRun('tycoon', 21);
    expect(tycoon.status).toBe('won');
    expect(tycoon.day).toBe(28);
    expect(tycoon.result.stars).toBe(3);
    expect(tycoon.result.finalNetWorth).toBe(19655.92);
    expect(tycoon.history).toHaveLength(29);
  });

  test('stars follow the goal tiers and never appear on a loss', () => {
    const scenario = SCENARIO_BY_ID.rookie;
    expect(starsFor(scenario, scenario.goal - 1, false)).toBe(0);
    expect(starsFor(scenario, scenario.goal, true)).toBe(1);
    expect(starsFor(scenario, scenario.goal * 1.15, true)).toBe(2);
    expect(starsFor(scenario, scenario.goal * 1.35, true)).toBe(3);
  });
});

describe('Pixel Broker fundamentals and move drivers', () => {
  test('a new run starts with realistic volumes, EPS, ranges and stats', () => {
    const run = createRun({ scenarioId: 'rookie', seed: 52 });
    for (const stock of STOCKS) {
      const id = stock.id;
      expect(run.eps[id]).toBe(stock.eps);
      expect(Number.isInteger(run.volumes[id])).toBe(true);
      expect(run.volumes[id]).toBeGreaterThan(stock.baseVolume * 0.75);
      expect(run.volumes[id]).toBeLessThan(stock.baseVolume * 1.25);
      expect(run.ranges[id].low).toBeLessThan(run.prices[id]);
      expect(run.ranges[id].high).toBeGreaterThan(run.prices[id]);
      const stats = stockStats(run, id);
      expect(stats.price).toBe(run.prices[id]);
      expect(stats.eps).toBe(stock.eps);
      expect(stats.pe).toBeCloseTo(run.prices[id] / stock.eps, 6);
      expect(stats.marketCap).toBeCloseTo(run.prices[id] * stock.shares, 2);
      expect(stats.beta).toBe(stock.beta);
      expect(stats.dividendYieldPct).toBeCloseTo((annualDividend(stock) / run.prices[id]) * 100, 6);
      expect(stats.volume).toBe(run.volumes[id]);
      expect(stats.rangePct).toBeGreaterThan(0);
      expect(stats.rangePct).toBeLessThan(100);
    }
    expect(stockStats(run, 'PIXL').dividendYieldPct).toBe(0);
    expect(stockStats(run, 'BREW').dividendYieldPct).toBeGreaterThan(1);
    expect(stockStats(run, 'GRID').dividendYieldPct).toBeGreaterThan(1.5);
    expect(stockStats(run, 'GRID').marketCap).toBeGreaterThan(stockStats(run, 'BREW').marketCap);
    // Different seed gives different starting volumes.
    const other = createRun({ scenarioId: 'rookie', seed: 53 });
    expect(other.volumes).not.toEqual(run.volumes);
  });

  test('closing day updates volumes, ranges and explains every stock move', () => {
    const run = createRun({ scenarioId: 'rookie', seed: 52 });
    const beforeVolumes = { ...run.volumes };
    advanceDay(run);
    const report = run.dayReport;
    expect(Object.keys(report.reasons).sort()).toEqual([...STOCK_IDS].sort());
    expect(Object.keys(report.volumes).sort()).toEqual([...STOCK_IDS].sort());
    expect(Object.keys(report.sectorShockPct).sort()).toEqual([...SECTOR_IDS].sort());
    expect(Number.isFinite(report.marketShockPct)).toBe(true);
    for (const id of STOCK_IDS) {
      expect(report.volumes[id]).toBeGreaterThan(0);
      expect(report.volumes[id]).not.toBe(beforeVolumes[id]);
      expect(run.ranges[id].low).toBeLessThanOrEqual(run.prices[id]);
      expect(run.ranges[id].high).toBeGreaterThanOrEqual(run.prices[id]);
      const reason = report.reasons[id];
      expect(typeof reason.key).toBe('string');
      expect(reason.key.startsWith('reason')).toBe(true);
      if (reason.sector !== null) expect(SECTOR_IDS).toContain(reason.sector);
    }
    // The wire's stock-specific event drives the target's reason.
    expect(report.reasons.BOLT.key).toBe('reasonContractWin');
    expect(report.reasons.BOLT.tone).toBe(1);
  });

  test('earnings events drive the reason and adjust EPS; fizzled rumors explain reversals', () => {
    const run = createRun({ scenarioId: 'rookie', seed: 52 });
    const baseEps = STOCK_BY_ID.PIXL.eps;
    const effects = Object.fromEntries(STOCK_IDS.map((id) => [id, 0]));
    run.news = {
      templateId: 'earningsMiss',
      kind: 'stock',
      tone: -1,
      target: 'PIXL',
      reliability: 1,
      truth: null,
      effects: { ...effects, PIXL: -0.09 },
    };
    advanceDay(run);
    expect(run.dayReport.reasons.PIXL).toMatchObject({ key: 'reasonEarningsMiss', tone: -1, sector: null });
    expect(run.eps.PIXL).toBe(round4(baseEps * 0.95));
    expect(stockStats(run, 'PIXL').pe).toBeCloseTo(run.prices.PIXL / run.eps.PIXL, 6);
    // Unaffected stocks fall back to market, sector or order-flow drivers.
    for (const id of ['BOLT', 'BREW', 'LUNA', 'GRID']) {
      expect(['reasonMarketUp', 'reasonMarketDown', 'reasonSectorUp', 'reasonSectorDown', 'reasonNoNews', 'reasonQuiet']).toContain(run.dayReport.reasons[id].key);
    }

    const beat = createRun({ scenarioId: 'rookie', seed: 52 });
    beat.news = {
      templateId: 'earningsBeat',
      kind: 'stock',
      tone: 1,
      target: 'BOLT',
      reliability: 1,
      truth: null,
      effects: { ...effects, BOLT: 0.1 },
    };
    advanceDay(beat);
    expect(beat.dayReport.reasons.BOLT).toMatchObject({ key: 'reasonEarningsBeat', tone: 1 });
    expect(beat.eps.BOLT).toBe(round4(STOCK_BY_ID.BOLT.eps * 1.04));

    const fizzle = createRun({ scenarioId: 'rookie', seed: 52 });
    fizzle.news = {
      templateId: 'rumorUp',
      kind: 'rumor',
      tone: 1,
      target: 'GRID',
      reliability: RUMOR_RELIABILITY,
      truth: false,
      effects: { ...effects, GRID: -0.3 },
    };
    advanceDay(fizzle);
    expect(fizzle.prices.GRID).toBeLessThan(fizzle.history[0].prices.GRID);
    expect(fizzle.dayReport.reasons.GRID).toMatchObject({ key: 'reasonRumorFalse', tone: -1 });

    const war = createRun({ scenarioId: 'rookie', seed: 52 });
    war.news = {
      templateId: 'warOutbreak',
      kind: 'market',
      tone: 0,
      target: null,
      reliability: 1,
      truth: null,
      effects: { PIXL: -0.03, BOLT: 0.05, BREW: 0.01, LUNA: 0.04, GRID: 0.04 },
    };
    advanceDay(war);
    for (const id of STOCK_IDS) expect(war.dayReport.reasons[id].key).toBe('reasonWarOutbreak');
  });

  test('52-week ranges widen when a price makes a new high or low', () => {
    const run = createRun({ scenarioId: 'rookie', seed: 52 });
    const effects = Object.fromEntries(STOCK_IDS.map((id) => [id, 0]));
    run.news = {
      templateId: 'takeoverBid',
      kind: 'stock',
      tone: 1,
      target: 'PIXL',
      reliability: 1,
      truth: null,
      effects: { ...effects, PIXL: 0.6 },
    };
    const previousHigh = run.ranges.PIXL.high;
    advanceDay(run);
    expect(run.prices.PIXL).toBeGreaterThan(previousHigh);
    expect(run.ranges.PIXL.high).toBe(run.prices.PIXL);
    expect(run.dayReport.reasons.PIXL.key).toBe('reasonTakeoverBid');
  });
});

describe('Pixel Broker save and restore', () => {
  test('a saved run round-trips and continues identically', () => {
    const run = createRun({ scenarioId: 'trader', seed: 12 });
    buy(run, 'PIXL', 3);
    advanceDay(run);
    sell(run, 'PIXL', 1);
    advanceDay(run);
    const saved = JSON.parse(JSON.stringify(run));
    const restored = restoreRun(saved);
    expect(restored).toEqual(run);
    expect(restored.dayReport.reasons).toEqual(run.dayReport.reasons);
    advanceDay(run);
    advanceDay(restored);
    expect(restored).toEqual(run);
    expect(netWorth(restored)).toBe(netWorth(run));
  });

  test('restoreRun rejects corrupted, finished or inconsistent data', () => {
    const base = createRun({ scenarioId: 'rookie', seed: 54 });
    expect(restoreRun(null)).toBeNull();
    expect(restoreRun({})).toBeNull();
    expect(restoreRun({ ...base, version: 3 })).toBeNull();
    expect(restoreRun({ ...base, scenarioId: 'nope' })).toBeNull();
    expect(restoreRun({ ...base, status: 'won' })).toBeNull();
    expect(restoreRun({ ...base, day: 0 })).toBeNull();
    expect(restoreRun({ ...base, day: 2 })).toBeNull();
    expect(restoreRun({ ...base, days: 99 })).toBeNull();
    expect(restoreRun({ ...base, cash: -5 })).toBeNull();
    expect(restoreRun({ ...base, prices: { ...base.prices, PIXL: 0 } })).toBeNull();
    expect(restoreRun({ ...base, history: [{ prices: { ...base.prices }, index: 80 }] })).toBeNull();
    expect(restoreRun({ ...base, positions: { ...base.positions, PIXL: { shares: -1, avgCost: 1 } } })).toBeNull();
    expect(restoreRun({ ...base, positions: { ...base.positions, PIXL: { shares: 2, avgCost: 0 } } })).toBeNull();
    expect(restoreRun({ ...base, positions: { ...base.positions, PIXL: { shares: 0, avgCost: 5 } } })).toBeNull();
    expect(restoreRun({ ...base, news: { ...base.news, templateId: 'fake' } })).toBeNull();
    expect(restoreRun({ ...base, news: null })).toBeNull();
    expect(restoreRun({ ...base, rngState: -1 })).toBeNull();
    expect(restoreRun({ ...base, trades: [{ day: 1, ticker: 'PIXL', side: 'hold', qty: 1, price: 1, pl: 0 }] })).toBeNull();
    expect(restoreRun({ ...base, tradesCount: -1 })).toBeNull();
    const finished = followerRun('rookie', 52);
    expect(restoreRun(finished)).toBeNull();
    // Version 2 saves require valid fundamentals, volumes and ranges.
    const { volumes: _volumes, ...missingVolumes } = base;
    expect(restoreRun(missingVolumes)).toBeNull();
    const { eps: _eps, ...missingEps } = base;
    expect(restoreRun(missingEps)).toBeNull();
    const { ranges: _ranges, ...missingRanges } = base;
    expect(restoreRun(missingRanges)).toBeNull();
    expect(restoreRun({ ...base, volumes: { ...base.volumes, PIXL: 0 } })).toBeNull();
    expect(restoreRun({ ...base, eps: { ...base.eps, BREW: -1 } })).toBeNull();
    expect(restoreRun({ ...base, ranges: { ...base.ranges, LUNA: { low: 30, high: 20 } } })).toBeNull();
  });

  test('version 1 saves from 1.0.0 upgrade automatically', () => {
    const fresh = createRun({ scenarioId: 'rookie', seed: 52 });
    const legacy = JSON.parse(JSON.stringify(fresh));
    legacy.version = 1;
    delete legacy.volumes;
    delete legacy.eps;
    delete legacy.ranges;
    const upgraded = restoreRun(legacy);
    expect(upgraded).not.toBeNull();
    expect(upgraded.version).toBe(2);
    expect(upgraded.volumes).toEqual(Object.fromEntries(STOCKS.map((stock) => [stock.id, stock.baseVolume])));
    expect(upgraded.eps).toEqual(Object.fromEntries(STOCKS.map((stock) => [stock.id, stock.eps])));
    for (const stock of STOCKS) {
      expect(upgraded.ranges[stock.id].low).toBeLessThanOrEqual(upgraded.prices[stock.id]);
      expect(upgraded.ranges[stock.id].high).toBeGreaterThanOrEqual(upgraded.prices[stock.id]);
    }
    // Once upgraded, it advances exactly like the original run (same RNG state).
    advanceDay(fresh);
    advanceDay(upgraded);
    expect(upgraded.prices).toEqual(fresh.prices);
    expect(upgraded.dayReport.changes).toEqual(fresh.dayReport.changes);
    expect(upgraded.dayReport.reasons).toEqual(fresh.dayReport.reasons);
    expect(upgraded.news).toEqual(fresh.news);
  });

  test('restoreRun keeps the last report so why-it-moved survives reloads and strips junk', () => {
    const run = createRun({ scenarioId: 'rookie', seed: 52 });
    advanceDay(run);
    const raw = JSON.parse(JSON.stringify(run));
    raw.extraJunk = 'ignored';
    const restored = restoreRun(raw);
    expect(restored).not.toBeNull();
    expect(restored.dayReport).toEqual(run.dayReport);
    expect(restored.dayReport.reasons.BOLT.key).toBe('reasonContractWin');
    expect(asAny(restored).extraJunk).toBeUndefined();
    expect(restored.day).toBe(2);
    expect(restored.cash).toBe(run.cash);

    // A corrupt or legacy report without drivers is simply dropped.
    const corrupt = JSON.parse(JSON.stringify(run));
    corrupt.dayReport = { day: 1, changes: run.dayReport.changes };
    const withoutReport = restoreRun(corrupt);
    expect(withoutReport).not.toBeNull();
    expect(withoutReport.dayReport).toBeNull();
    // A v1 save from 1.0.0 has an old report shape and is dropped instead of failing the run.
    const legacy = JSON.parse(JSON.stringify(run));
    legacy.version = 1;
    delete legacy.volumes;
    delete legacy.eps;
    delete legacy.ranges;
    legacy.dayReport = { day: 1, changes: run.dayReport.changes, news: run.dayReport.news, dividends: run.dayReport.dividends, netWorth: run.dayReport.netWorth };
    const upgraded = restoreRun(legacy);
    expect(upgraded).not.toBeNull();
    expect(upgraded.dayReport).toBeNull();
  });
});

describe('Pixel Broker profile and unlocks', () => {
  test('a fresh profile starts with only Rookie open', () => {
    const profile = emptyProfile();
    expect(isUnlocked(profile, 'rookie')).toBe(true);
    expect(isUnlocked(profile, 'trader')).toBe(false);
    expect(isUnlocked(profile, 'tycoon')).toBe(false);
    expect(isUnlocked(profile, 'nope')).toBe(false);
    expect(totalStars(profile)).toBe(0);
    expect(deskProgress(profile, 'rookie')).toMatchObject({ wins: 0, runs: 0, bestStars: 0, bestNetWorth: 0 });
    expect(nextScenarioId('rookie')).toBe('trader');
    expect(nextScenarioId('tycoon')).toBeNull();
    expect(previousScenarioId('trader')).toBe('rookie');
    expect(previousScenarioId('rookie')).toBeNull();
    expect(unlockRequirement('trader').id).toBe('rookie');
    expect(unlockRequirement('rookie')).toBeNull();
  });

  test('recording results keeps the best run and unlocks later desks', () => {
    let profile = emptyProfile();
    profile = recordResult(profile, 'rookie', { won: false, stars: 0, finalNetWorth: 980, returnPct: -2 });
    expect(hasWon(profile, 'rookie')).toBe(false);
    expect(isUnlocked(profile, 'trader')).toBe(false);
    expect(deskProgress(profile, 'rookie')).toMatchObject({ wins: 0, runs: 1, bestStars: 0, bestNetWorth: 980 });

    profile = recordResult(profile, 'rookie', { won: true, stars: 2, finalNetWorth: 1500, returnPct: 50 });
    expect(hasWon(profile, 'rookie')).toBe(true);
    expect(isUnlocked(profile, 'trader')).toBe(true);
    expect(isUnlocked(profile, 'tycoon')).toBe(false);
    expect(deskProgress(profile, 'rookie')).toMatchObject({ wins: 1, runs: 2, bestStars: 2, bestNetWorth: 1500, bestReturnPct: 50 });

    profile = recordResult(profile, 'rookie', { won: true, stars: 1, finalNetWorth: 1320, returnPct: 32 });
    expect(deskProgress(profile, 'rookie')).toMatchObject({ wins: 2, runs: 3, bestStars: 2, bestNetWorth: 1500 });

    profile = recordResult(profile, 'trader', { won: true, stars: 3, finalNetWorth: 6000, returnPct: 200 });
    expect(isUnlocked(profile, 'tycoon')).toBe(true);
    expect(totalStars(profile)).toBe(5);
    expect(recordResult(profile, 'nope', { won: true, stars: 3 })).toEqual(profile);
    expect(recordResult(profile, 'rookie', null)).toEqual(profile);
  });

  test('profile and settings normalize untrusted values', () => {
    const profile = normalizeProfile({
      seenIntro: 1,
      desks: {
        rookie: { wins: '2', runs: 3.9, bestNetWorth: '1500.456', bestStars: 9, bestReturnPct: '40' },
        trader: { wins: -4, runs: null, bestStars: -1 },
        nope: { wins: 100 },
      },
    });
    expect(profile.seenIntro).toBe(true);
    expect(profile.desks.rookie).toEqual({ wins: 2, runs: 3, bestNetWorth: 1500.46, bestStars: 3, bestReturnPct: 40 });
    expect(profile.desks.trader).toEqual({ wins: 0, runs: 0, bestNetWorth: 0, bestStars: 0, bestReturnPct: 0 });
    expect(profile.desks.nope).toBeUndefined();
    expect(normalizeProfile('junk')).toEqual(emptyProfile());
    expect(normalizeProfile(null)).toEqual(emptyProfile());
    expect(markIntroSeen(profile).seenIntro).toBe(true);
    expect(normalizeSettings(null)).toEqual(emptySettings());
    expect(normalizeSettings({ sound: false })).toEqual({ version: 1, sound: false });
    expect(normalizeSettings({ sound: 'yes' })).toEqual({ version: 1, sound: true });
  });
});

describe('Pixel Broker pixel renderer helpers', () => {
  test('bitmap font covers letters, digits and symbols', () => {
    const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789.,:;!?+-%$/()*=<>';
    for (const char of chars) {
      const glyph = PIXEL_GLYPHS[char];
      expect(glyph).toBeDefined();
      expect(glyph).toHaveLength(5);
      expect(glyph.every((row: boolean[]) => row.length === 3)).toBe(true);
    }
    expect(typeof PIXEL_GLYPHS[' ']).toBe('undefined');
    expect(pixelTextWidth('PIXL', 2)).toBe(30);
    expect(pixelTextWidth('', 2)).toBe(0);
  });

  test('color mixing accepts hex, rgb strings and clamps', () => {
    expect(mixColor('#ff0000', '#0000ff', 0)).toBe('rgb(255,0,0)');
    expect(mixColor('#ff0000', '#0000ff', 1)).toBe('rgb(0,0,255)');
    expect(mixColor('#000000', '#ffffff', 0.5)).toBe('rgb(128,128,128)');
    // Regression: palette entries are rgb() strings and are mixed again in the sky.
    expect(mixColor('rgb(39,67,127)', '#ffffff', 0)).toBe('rgb(39,67,127)');
    expect(mixColor('rgb(39,67,127)', 'rgb(92,128,194)', 0.5)).toBe('rgb(66,98,161)');
    expect(mixColor('nope', '#ffffff', 1)).toBe('rgb(255,255,255)');
  });

  test('sky palettes interpolate cleanly from dawn to night', () => {
    const dawn = skyPalette(0);
    const night = skyPalette(1);
    expect(dawn.top).toBe('rgb(39,68,127)');
    expect(night.star).toBe(1);
    expect(dawn.star).toBe(0);
    expect(night.lit).toBe(1);
    for (let step = 0; step <= 10; step += 1) {
      const palette = skyPalette(step / 10);
      for (const key of ['top', 'mid', 'low', 'horizon', 'sun', 'cloud']) {
        expect(palette[key]).toMatch(/^rgb\(\d+,\d+,\d+\)$/);
      }
      expect(palette.star).toBeGreaterThanOrEqual(0);
      expect(palette.star).toBeLessThanOrEqual(1);
      expect(palette.lit).toBeGreaterThanOrEqual(0);
      expect(palette.lit).toBeLessThanOrEqual(1);
    }
  });

  test('scene layout keeps every tower on canvas and grows them with price', () => {
    for (const [height, mode] of [[112, 'game'], [200, 'home']]) {
      const layout = sceneLayout(256, height, { ...HOME_SCENE, mode, prices: DEMO_PRICES, initialPrices: HOME_SCENE.initialPrices });
      expect(layout.buildings).toHaveLength(5);
      for (const building of layout.buildings) {
        expect(building.x).toBeGreaterThanOrEqual(0);
        expect(building.x + building.w).toBeLessThanOrEqual(256);
        expect(building.top).toBeGreaterThanOrEqual(0);
        expect(building.top + building.height).toBe(layout.baseY);
        expect(building.hit.w).toBeGreaterThan(building.w);
        expect(building.hit.y).toBeLessThan(building.top);
      }
      const cheap = sceneLayout(256, height, { ...HOME_SCENE, mode, prices: { ...DEMO_PRICES, PIXL: 10 } });
      const rich = sceneLayout(256, height, { ...HOME_SCENE, mode, prices: { ...DEMO_PRICES, PIXL: 200 } });
      const middle = layout.buildings.find((b: any) => b.id === 'PIXL');
      expect(cheap.buildings.find((b: any) => b.id === 'PIXL').height).toBeLessThan(middle.height);
      expect(rich.buildings.find((b: any) => b.id === 'PIXL').height).toBeGreaterThan(middle.height);
    }
  });

  test('scene progress follows the desk clock and result mood', () => {
    expect(sceneProgress({ mode: 'home' })).toBe(0.5);
    expect(sceneProgress({ ...HOME_SCENE })).toBe(0.52);
    expect(sceneProgress({ mode: 'result', status: 'won', days: 12 })).toBe(0.16);
    expect(sceneProgress({ mode: 'result', status: 'lost', days: 12 })).toBe(0.94);
    const early = sceneProgress({ mode: 'game', day: 1, days: 12 });
    const late = sceneProgress({ mode: 'game', day: 12, days: 12 });
    expect(early).toBeGreaterThanOrEqual(0);
    expect(late).toBeLessThanOrEqual(1);
    expect(late).toBeGreaterThan(early);
  });

  test('drawScene paints a real sky (not black) and all five signs', () => {
    const { ctx, fills } = mockContext();
    const layout = drawScene(ctx, 256, 112, {
      mode: 'game',
      phase: 0.2,
      prices: DEMO_PRICES,
      initialPrices: HOME_SCENE.initialPrices,
      changes: { PIXL: 1, BOLT: 0, BREW: -1, LUNA: 2, GRID: 0.5 },
      selected: 'PIXL',
      day: 4,
      days: 12,
      status: 'playing',
      showBroker: true,
      tape: true,
    }, 0, [], true);
    expect(layout.buildings).toHaveLength(5);
    const skyBands = fills.filter((fill) => fill.x === 0 && fill.w === 256 && fill.y < 30 && fill.h > 4);
    expect(skyBands.length).toBeGreaterThan(4);
    for (const band of skyBands) {
      expect(band.color).not.toBe('rgb(0,0,0)');
      expect(band.color).toMatch(/^rgb\(\d+,\d+,\d+\)|^#[0-9a-f]{6}$/i);
    }
    // Sign lettering is drawn in the light sign colors for every tower.
    const signPixels = fills.filter((fill) => fill.w <= 3 && fill.h <= 3 && fill.y > 10 && fill.y < 80);
    expect(signPixels.length).toBeGreaterThan(100);
    // Ticker tape fills the bottom strip.
    expect(fills.some((fill) => fill.x === 0 && fill.y === 102 && fill.w === 256)).toBe(true);
  });
});

describe('Pixel Broker audio helper', () => {
  test('silent fallback and toggling never throw without WebAudio', () => {
    const audio = createAudio(true, null);
    expect(audio.isEnabled()).toBe(true);
    expect(() => audio.unlock()).not.toThrow();
    expect(() => audio.play('buy')).not.toThrow();
    audio.setEnabled(false);
    expect(audio.isEnabled()).toBe(false);
    expect(() => audio.play('bell')).not.toThrow();
    audio.setEnabled(true);
    expect(audio.isEnabled()).toBe(true);
    expect(audio.context).toBeNull();
  });
});

describe('Pixel Broker localization and manifest', () => {
  const locales = ['en', 'ko', 'ja', 'zh-Hans', 'zh-Hant', 'fr', 'es', 'pt-BR', 'ru', 'nl', 'ar'];
  const placeholders = (value: string) => (value.match(/\{\w+\}/g) || []).sort();

  test('all eleven locales share the same non-empty keys and placeholders', () => {
    expect(Object.keys(STRINGS).sort()).toEqual([...locales].sort());
    const tables = STRINGS as Record<string, Record<string, string>>;
    const keys = Object.keys(tables.en);
    expect(keys.length).toBeGreaterThan(150);
    for (const locale of locales) {
      expect(Object.keys(tables[locale]).sort()).toEqual([...keys].sort());
      for (const key of keys) {
        expect(typeof tables[locale][key]).toBe('string');
        expect(tables[locale][key].trim().length).toBeGreaterThan(0);
        expect(placeholders(tables[locale][key])).toEqual(placeholders(tables.en[key]));
      }
    }
    // Every news template has a headline, a body and a reason label in every locale.
    for (const templateId of NEWS_TEMPLATE_IDS) {
      const reasonKey = NEWS_TEMPLATES[templateId].reason;
      for (const locale of locales) {
        expect(tables[locale][`news_${templateId}_head`]).toBeTruthy();
        expect(tables[locale][`news_${templateId}_body`]).toBeTruthy();
        expect(tables[locale][reasonKey]).toBeTruthy();
      }
    }
    for (const key of ['reasonMarketUp', 'reasonMarketDown', 'reasonSectorUp', 'reasonSectorDown', 'reasonNoNews', 'reasonQuiet', 'reasonRotationIn', 'reasonRotationOut', 'reasonRumorTrue', 'reasonRumorFalse']) {
      for (const locale of locales) expect(tables[locale][key]).toBeTruthy();
    }
    for (const sector of SECTOR_IDS) {
      for (const locale of locales) expect(tables[locale][`sector_${sector}`]).toBeTruthy();
    }
  });

  test('every desk, stock descriptor and how-to step is translated', () => {
    const tables = STRINGS as Record<string, Record<string, string>>;
    for (const locale of locales) {
      for (const desk of SCENARIOS) {
        expect(tables[locale][`desk_${desk.id}`]).toBeTruthy();
        expect(tables[locale][`desk_${desk.id}Tag`]).toBeTruthy();
      }
      for (const stock of STOCKS) expect(tables[locale][`stock_${stock.id.toLowerCase()}Desc`]).toBeTruthy();
      for (const step of [1, 2, 3, 4]) {
        expect(tables[locale][`howStep${step}Title`]).toBeTruthy();
        expect(tables[locale][`howStep${step}Body`]).toBeTruthy();
      }
    }
  });

  test('manifest is complete for all locales and keeps runtime 1 / offline full', () => {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const fs = require('fs');
    const path = require('path');
    const manifest = JSON.parse(fs.readFileSync(path.join(__dirname, '../../apps/pixel-broker/miniapp.json'), 'utf8'));
    expect(manifest.id).toBe('io.github.sobabear.pixelbroker');
    expect(manifest.slug).toBe('pixel-broker');
    expect(manifest.version).toBe('1.0.1');
    expect(['draft', 'published']).toContain(manifest.status);
    expect(manifest.category).toBe('games');
    expect(manifest.runtime).toBe(1);
    expect(manifest.offline).toBe('full');
    expect(manifest.executionMode).toBe('packaged-web');
    expect(manifest.network).toEqual([]);
    expect(manifest.permissions).toEqual([]);
    expect(manifest.ageRating).toBe('4+');
    expect(manifest.privacy.collectsData).toBe(false);
    expect(manifest.tags.filter((tag: string) => /[가-힣]/.test(tag)).length).toBeGreaterThan(3);
    expect(manifest.tags).toContain('pixel art');
    expect(manifest.tags).toContain('주식 게임');
    const expected = [...locales].sort();
    for (const field of ['name', 'subtitle', 'description', 'releaseNotes']) {
      expect(Object.keys(manifest[field]).sort()).toEqual(expected);
      for (const code of locales) expect(manifest[field][code].trim().length).toBeGreaterThan(0);
    }
    for (const code of locales) expect(manifest.name[code].length).toBeLessThanOrEqual(30);
    expect(Object.keys(manifest.privacy.summary).sort()).toEqual(expected);
    for (const code of locales) expect(manifest.privacy.summary[code].trim().length).toBeGreaterThan(0);
    expect(fs.existsSync(path.join(__dirname, '../../apps/pixel-broker/icon.svg'))).toBe(true);
  });
});
