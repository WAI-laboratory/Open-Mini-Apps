import {
  CHALLENGE_EMOJI,
  CHALLENGE_IDS,
  MAX_TOTAL,
  angleScore,
  cleanHistory,
  cleanSettings,
  colorScore,
  countScore,
  cssHsl,
  dailyPlan,
  dateKeyFromDayNumber,
  dayNumber,
  formatShareCard,
  halfScore,
  hashString,
  hslToRgb,
  isDateKey,
  lengthScore,
  mulberry32,
  nextReminderAt,
  patternMatches,
  patternScore,
  reactionScore,
  recordResult,
  shiftDateKey,
  streakInfo,
  tierFor,
  timeScore,
  utcDateKey,
} from '../../apps/daily-sense/src/daily.js';

describe('Daily Sense dates and seeds', () => {
  test('UTC date keys and day arithmetic round-trip', () => {
    expect(utcDateKey(new Date('2026-12-29T23:59:59Z'))).toBe('2026-12-29');
    expect(utcDateKey(new Date('2026-12-30T00:00:00Z'))).toBe('2026-12-30');
    expect(isDateKey('2026-12-29')).toBe(true);
    expect(isDateKey('2026-02-30')).toBe(false);
    expect(isDateKey('2026-13-01')).toBe(false);
    expect(isDateKey('2026-12-29 ')).toBe(false);
    expect(isDateKey('')).toBe(false);
    expect(dayNumber('1970-01-01')).toBe(0);
    expect(dateKeyFromDayNumber(0)).toBe('1970-01-01');
    expect(shiftDateKey('2026-12-31', 1)).toBe('2027-01-01');
    expect(shiftDateKey('2026-03-01', -1)).toBe('2026-02-28');
    expect(shiftDateKey('2024-03-01', -1)).toBe('2024-02-29');
  });

  test('hash and PRNG are deterministic', () => {
    expect(hashString('daily-sense:2026-12-29')).toBe(hashString('daily-sense:2026-12-29'));
    expect(hashString('a')).not.toBe(hashString('b'));
    const one = mulberry32(12345);
    const two = mulberry32(12345);
    for (let i = 0; i < 10; i += 1) {
      const value = one();
      expect(value).toBe(two());
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThan(1);
    }
  });
});

describe('Daily Sense plans', () => {
  test('each day has three distinct challenges, in the same order every time', () => {
    const dateKey = '2026-12-29';
    const first = dailyPlan(dateKey);
    const second = dailyPlan(dateKey);
    expect(first).toEqual(second);
    expect(first).toHaveLength(3);
    expect(new Set(first.map((item: any) => item.id)).size).toBe(3);
    for (const item of first) expect(CHALLENGE_IDS).toContain(item.id);
  });

  test('eight consecutive days rotate through every challenge type', () => {
    const seen = new Set<string>();
    for (let offset = 0; offset < CHALLENGE_IDS.length; offset += 1) {
      const dateKey = shiftDateKey('2026-12-29', offset);
      for (const challenge of dailyPlan(dateKey)) seen.add(challenge.id);
    }
    expect(seen.size).toBe(CHALLENGE_IDS.length);
    expect(CHALLENGE_IDS).toHaveLength(8);
  });

  test('challenge parameters stay inside their ranges', () => {
    for (let offset = 0; offset < 60; offset += 1) {
      const dateKey = shiftDateKey('2026-01-01', offset);
      for (const challenge of dailyPlan(dateKey)) {
        if (challenge.id === 'time') {
          expect(challenge.targetMs).toBeGreaterThanOrEqual(2000);
          expect(challenge.targetMs).toBeLessThanOrEqual(4000);
          expect(challenge.targetMs % 500).toBe(0);
        }
        if (challenge.id === 'half') {
          expect(challenge.startPos).toBeGreaterThanOrEqual(0.18);
          expect(challenge.startPos).toBeLessThanOrEqual(0.36);
        }
        if (challenge.id === 'color') {
          expect(challenge.target.h).toBeGreaterThanOrEqual(0);
          expect(challenge.target.h).toBeLessThan(360);
          expect(challenge.target.s).toBeGreaterThanOrEqual(48);
          expect(challenge.target.s).toBeLessThanOrEqual(85);
          expect(challenge.target.l).toBeGreaterThanOrEqual(34);
          expect(challenge.target.l).toBeLessThanOrEqual(63);
          expect(challenge.start.h).toBe((challenge.target.h + 140) % 360);
        }
        if (challenge.id === 'count') {
          expect(challenge.actual).toBeGreaterThanOrEqual(24);
          expect(challenge.actual).toBeLessThanOrEqual(83);
          expect(challenge.dots).toHaveLength(challenge.actual);
          const cells = new Set<string>();
          for (const dot of challenge.dots) {
            expect(dot.x).toBeGreaterThan(0);
            expect(dot.x).toBeLessThan(1);
            expect(dot.y).toBeGreaterThan(0);
            expect(dot.y).toBeLessThan(1);
            cells.add(`${Math.floor(dot.x * challenge.cols)}:${Math.floor(dot.y * challenge.rows)}`);
          }
          expect(cells.size).toBe(challenge.actual);
        }
        if (challenge.id === 'angle') {
          expect(challenge.targetDeg).toBeGreaterThanOrEqual(20);
          expect(challenge.targetDeg).toBeLessThanOrEqual(160);
          expect(challenge.startDeg).toBeGreaterThanOrEqual(15);
          expect(challenge.startDeg).toBeLessThanOrEqual(165);
          expect(Number.isInteger(challenge.targetDeg)).toBe(true);
          expect(Number.isInteger(challenge.startDeg)).toBe(true);
        }
        if (challenge.id === 'length') {
          expect(challenge.target).toBeGreaterThanOrEqual(0.25);
          expect(challenge.target).toBeLessThanOrEqual(0.75);
          expect(challenge.start).toBeGreaterThanOrEqual(0.2);
          expect(challenge.start).toBeLessThanOrEqual(0.8);
          expect(Number(challenge.target.toFixed(4))).toBe(challenge.target);
          expect(Number(challenge.start.toFixed(4))).toBe(challenge.start);
        }
        if (challenge.id === 'pattern') {
          expect(challenge.pads).toBe(4);
          expect(challenge.sequence.length).toBeGreaterThanOrEqual(4);
          expect(challenge.sequence.length).toBeLessThanOrEqual(6);
          for (let i = 0; i < challenge.sequence.length; i += 1) {
            expect(Number.isInteger(challenge.sequence[i])).toBe(true);
            expect(challenge.sequence[i]).toBeGreaterThanOrEqual(0);
            expect(challenge.sequence[i]).toBeLessThan(challenge.pads);
            if (i > 0) expect(challenge.sequence[i]).not.toBe(challenge.sequence[i - 1]);
          }
        }
        if (challenge.id === 'reaction') {
          expect([1000, 1400, 1800, 2200, 2600]).toContain(challenge.delayMs);
        }
      }
    }
  });

  test('different days usually produce different plans', () => {
    const a = JSON.stringify(dailyPlan('2026-12-29'));
    const b = JSON.stringify(dailyPlan('2026-12-30'));
    expect(a).not.toBe(b);
  });
});

describe('Daily Sense scoring', () => {
  test('time scores: exact hit is 100, 35% off is 0', () => {
    expect(timeScore(3000, 3000)).toBe(100);
    expect(timeScore(3100, 3000)).toBe(90);
    expect(timeScore(2000, 3000)).toBe(5);
    expect(timeScore(1050, 3000)).toBe(0);
    expect(timeScore(0, 3000)).toBe(0);
    expect(timeScore(-5, 3000)).toBe(0);
    expect(timeScore(3000, 0)).toBe(0);
    expect(timeScore(Number.NaN, 3000)).toBe(0);
  });

  test('half scores: midpoint is 100, 20% off is 0', () => {
    expect(halfScore(0.5)).toBe(100);
    expect(halfScore(0.45)).toBe(75);
    expect(halfScore(0.3)).toBe(0);
    expect(halfScore(0.7)).toBe(0);
    expect(halfScore(Number.NaN)).toBe(0);
  });

  test('hsl converts known colors to RGB', () => {
    expect(hslToRgb({ h: 0, s: 100, l: 50 })).toEqual({ r: 255, g: 0, b: 0 });
    expect(hslToRgb({ h: 120, s: 100, l: 50 })).toEqual({ r: 0, g: 255, b: 0 });
    expect(hslToRgb({ h: 240, s: 100, l: 50 })).toEqual({ r: 0, g: 0, b: 255 });
    expect(hslToRgb({ h: 180, s: 0, l: 100 })).toEqual({ r: 255, g: 255, b: 255 });
    expect(hslToRgb({ h: 180, s: 70, l: 0 })).toEqual({ r: 0, g: 0, b: 0 });
    expect(cssHsl({ h: 400, s: 50, l: 50 })).toBe('hsl(40 50% 50%)');
  });

  test('color scores: identical is 100, far apart is 0', () => {
    const target = { h: 210, s: 70, l: 50 };
    expect(colorScore(target, target)).toBe(100);
    expect(colorScore(target, { h: 210, s: 70, l: 52 })).toBeGreaterThan(85);
    expect(colorScore({ h: 0, s: 100, l: 50 }, { h: 180, s: 100, l: 50 })).toBe(0);
    expect(colorScore(null, target)).toBe(0);
  });

  test('count scores: exact is 100, 35% off is 0', () => {
    expect(countScore(60, 60)).toBe(100);
    expect(countScore(66, 60)).toBe(71);
    expect(countScore(81, 60)).toBe(0);
    expect(countScore(39, 60)).toBe(0);
    expect(countScore(10, 0)).toBe(0);
    expect(countScore(Number.NaN, 60)).toBe(0);
  });

  test('angle scores: exact is 100, 45 degrees off is 0', () => {
    expect(angleScore(90, 90)).toBe(100);
    expect(angleScore(98, 90)).toBe(82);
    expect(angleScore(82, 90)).toBe(82);
    expect(angleScore(135, 90)).toBe(0);
    expect(angleScore(45, 90)).toBe(0);
    expect(angleScore(Number.NaN, 90)).toBe(0);
    expect(angleScore(90, Number.NaN)).toBe(0);
  });

  test('length scores: exact is 100, 15% of the bar off is 0', () => {
    expect(lengthScore(0.5, 0.5)).toBe(100);
    expect(lengthScore(0.6, 0.5)).toBe(33);
    expect(lengthScore(0.4, 0.5)).toBe(33);
    expect(lengthScore(0.65, 0.5)).toBe(0);
    expect(lengthScore(0.35, 0.5)).toBe(0);
    expect(lengthScore(Number.NaN, 0.5)).toBe(0);
    expect(lengthScore(0.5, Number.NaN)).toBe(0);
  });

  test('pattern scores: matched positions out of the sequence length', () => {
    expect(patternMatches([0, 1, 2, 3], [0, 1, 2, 3])).toBe(4);
    expect(patternMatches([0, 2, 2, 1], [0, 1, 2, 3])).toBe(2);
    expect(patternMatches([0, 1], [0, 1, 2, 3])).toBe(2);
    expect(patternMatches([0, 1, 2, 3, 1], [0, 1, 2, 3])).toBe(4);
    expect(patternMatches(null, [0])).toBe(0);
    expect(patternMatches([], [])).toBe(0);
    expect(patternScore([0, 1, 2, 3], [0, 1, 2, 3])).toBe(100);
    expect(patternScore([0, 2, 2, 1], [0, 1, 2, 3])).toBe(50);
    expect(patternScore([3, 3, 3], [0, 1, 2])).toBe(0);
    expect(patternScore('nope', [0, 1])).toBe(0);
    expect(patternScore([0, 1], [])).toBe(0);
  });

  test('reaction scores: 250 ms or faster is 100, 800 ms or slower is 0', () => {
    expect(reactionScore(0)).toBe(100);
    expect(reactionScore(250)).toBe(100);
    expect(reactionScore(525)).toBe(50);
    expect(reactionScore(800)).toBe(0);
    expect(reactionScore(1200)).toBe(0);
    expect(reactionScore(-5)).toBe(0);
    expect(reactionScore(Number.NaN)).toBe(0);
  });

  test('tiers map scores to emoji and feedback keys', () => {
    expect(tierFor(100).emoji).toBe('🟩');
    expect(tierFor(90).emoji).toBe('🟩');
    expect(tierFor(89).emoji).toBe('🟨');
    expect(tierFor(70).emoji).toBe('🟨');
    expect(tierFor(69).emoji).toBe('🟧');
    expect(tierFor(50).emoji).toBe('🟧');
    expect(tierFor(49).emoji).toBe('🟥');
    expect(tierFor(0).emoji).toBe('🟥');
    expect(tierFor(Number.NaN).emoji).toBe('🟥');
  });
});

describe('Daily Sense history, streaks and sharing', () => {
  const dayOne = '2026-12-27';
  const dayTwo = '2026-12-28';
  const dayThree = '2026-12-29';

  function fullScores(value: number) {
    const scores: Record<string, number> = {};
    for (const challenge of dailyPlan(dayThree)) scores[challenge.id] = value;
    return scores;
  }

  test('recordResult stores the day and keeps only the best total', () => {
    const first = recordResult({}, dayThree, fullScores(80), 1000);
    expect(first.improved).toBe(true);
    expect(first.entry.total).toBe(240);
    expect(first.history[dayThree].total).toBe(240);

    const worse = recordResult(first.history, dayThree, fullScores(50), 2000);
    expect(worse.improved).toBe(false);
    expect(worse.entry.total).toBe(240);
    expect(worse.history[dayThree].playedAt).toBe(1000);

    const better = recordResult(first.history, dayThree, fullScores(95), 3000);
    expect(better.improved).toBe(true);
    expect(better.entry.total).toBe(285);
    expect(better.history[dayThree].total).toBe(285);
    expect(better.entry.scores).toEqual(fullScores(95));
  });

  test('recordResult rounds and clamps scores', () => {
    const scores = fullScores(101);
    const firstKey = dailyPlan(dayThree)[0].id;
    scores[firstKey] = -20;
    const recorded = recordResult({}, dayThree, scores);
    expect(recorded.entry.scores[firstKey]).toBe(0);
    expect(recorded.entry.total).toBe(200);
  });

  test('cleanHistory drops broken entries and recomputes totals', () => {
    const plan = dailyPlan(dayThree);
    const scores: Record<string, number> = {};
    for (const challenge of plan) scores[challenge.id] = 70;
    const cleaned = cleanHistory({
      [dayThree]: { scores, total: 999, playedAt: 123 },
      'not-a-date': { scores, total: 300 },
      '2026-02-30': { scores, total: 300 },
      [dayOne]: { scores: { time: 50 }, total: 50 },
      [dayTwo]: null,
    });
    expect(Object.keys(cleaned)).toEqual([dayThree]);
    expect(cleaned[dayThree].total).toBe(210);
    expect(cleaned[dayThree].playedAt).toBe(123);
    expect(cleanHistory(null)).toEqual({});
    expect(cleanHistory([])).toEqual({});
  });

  test('streaks count today or yesterday and remember the best run', () => {
    const scores = fullScores(80);
    let history = recordResult({}, dayOne, scores).history;
    history = recordResult(history, dayTwo, scores).history;
    expect(streakInfo(history, dayTwo)).toEqual({ current: 2, best: 2, playedToday: true });
    expect(streakInfo(history, dayThree)).toEqual({ current: 2, best: 2, playedToday: false });
    expect(streakInfo(history, '2026-12-30')).toEqual({ current: 0, best: 2, playedToday: false });

    history = recordResult(history, '2026-12-30', scores).history;
    expect(streakInfo(history, '2026-12-30')).toEqual({ current: 1, best: 2, playedToday: true });
    expect(streakInfo(history, dayThree)).toEqual({ current: 2, best: 2, playedToday: false });
    expect(streakInfo({}, dayThree)).toEqual({ current: 0, best: 0, playedToday: false });
    expect(streakInfo(history, 'bad')).toEqual({ current: 0, best: 0, playedToday: false });
  });

  test('share card shows the day, emoji per challenge, total and optional streak', () => {
    const plan = dailyPlan(dayThree);
    const scores: Record<string, number> = {};
    scores[plan[0].id] = 95;
    scores[plan[1].id] = 75;
    scores[plan[2].id] = 20;
    const entry = { scores, total: 190, playedAt: 1 };
    const lines = formatShareCard({ dateKey: dayThree, entry, streak: 4 }).split('\n');
    expect(lines[0]).toBe('Daily Sense · 2026-12-29');
    expect(lines[1]).toBe(`${CHALLENGE_EMOJI[plan[0].id]}🟩 ${CHALLENGE_EMOJI[plan[1].id]}🟨 ${CHALLENGE_EMOJI[plan[2].id]}🟥`);
    expect(lines[2]).toBe(`190/${MAX_TOTAL} · 🔥 4`);
    expect(formatShareCard({ dateKey: dayThree, entry }).split('\n')[2]).toBe('190/300');
    expect(formatShareCard({ dateKey: 'bad', entry })).toBe('');
    expect(formatShareCard({ dateKey: dayThree, entry: null })).toBe('');
  });

  test('settings are sanitized and nextReminderAt picks the next local time', () => {
    expect(cleanSettings(null)).toEqual({ reminderEnabled: false, reminderTime: '09:00' });
    expect(cleanSettings({ reminderEnabled: 1, reminderTime: '25:00' })).toEqual({ reminderEnabled: true, reminderTime: '09:00' });
    expect(cleanSettings({ reminderEnabled: true, reminderTime: '21:30' })).toEqual({ reminderEnabled: true, reminderTime: '21:30' });

    const morning = new Date(2026, 11, 29, 8, 0, 0, 0);
    const at = new Date(nextReminderAt(morning.getTime(), 9, 0));
    expect([at.getFullYear(), at.getMonth(), at.getDate(), at.getHours(), at.getMinutes()]).toEqual([2026, 11, 29, 9, 0]);

    const after = new Date(2026, 11, 29, 9, 0, 30, 0);
    const nextDay = new Date(nextReminderAt(after.getTime(), 9, 0));
    expect([nextDay.getMonth(), nextDay.getDate(), nextDay.getHours(), nextDay.getMinutes()]).toEqual([11, 30, 9, 0]);

    const almost = new Date(2026, 11, 29, 8, 59, 30, 0);
    expect(new Date(nextReminderAt(almost.getTime(), 9, 0)).getDate()).toBe(30);
  });
});
