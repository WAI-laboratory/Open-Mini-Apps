import {
  DAYS_PER_YEAR,
  advance,
  ageInYears,
  equipmentIds,
  expense,
  happiness,
  income,
  itemExpense,
  items,
  jobIds,
  knightGoal,
  lifespan,
  meetsRequirement,
  missing,
  newGame,
  nextAutoSkill,
  permanentUnlocks,
  propertyIds,
  rebirth,
  requiredAge,
  eyeRebirthRequirement,
  restore,
  selectJob,
  selectProperty,
  selectSkill,
  shortNumber,
  skillEffect,
  skillIds,
  speed,
  splitCoins,
  taskIds,
  tick,
  toggleItem,
  togglePause,
  trainingFor,
  xpGain,
  xpRequired,
} from '../../apps/knight-life/src/engine.js';
import { STRINGS } from '../../apps/knight-life/src/strings.js';

const withTraining = (state: any, training: Record<string, number>) => ({
  ...state,
  life: {
    ...state.life,
    training: { ...state.life.training, ...Object.fromEntries(Object.entries(training).map(([id, level]) => [id, { level, xp: 0 }])) },
  },
});

describe("Knight's Life", () => {
  test('the illustrated career follows the real requirements for each promotion', () => {
    expect(knightGoal(newGame())).toEqual({ job: 'Squire', task: 'Strength', level: 5 });
    const trained = withTraining(newGame(), { Strength: 5 });
    expect(knightGoal(trained)).toEqual({ job: 'Squire' });
    const squire = selectJob(trained, 'Squire');
    expect(knightGoal(squire)).toEqual({ job: 'Footman', task: 'Strength', level: 20 });
    const strong = withTraining(squire, { Strength: 20 });
    expect(knightGoal(strong)).toEqual({ job: 'Footman', task: 'Squire', level: 10 });
    const soldier = selectJob(withTraining(strong, { Squire: 10 }), 'Footman');
    expect(knightGoal(soldier)).toEqual({ job: 'Veteran footman', task: 'Concentration', level: 20 });
    expect(knightGoal(withTraining(soldier, { Concentration: 20 }))?.task).toBe('Battle tactics');
  });

  test('a new life starts as a 14-year-old beggar', () => {
    const state = newGame();
    expect(ageInYears(state.life.days)).toBe(14);
    expect(state.life.job).toBe('Beggar');
    expect(state.life.skill).toBe('Concentration');
    expect(lifespan(state)).toBe(70 * DAYS_PER_YEAR);
    expect(income(state)).toBe(5);
    expect(expense(state)).toBe(0);
    expect(happiness(state)).toBe(1);
  });

  test('XP and level formulas match the original', () => {
    const state = newGame();
    expect(xpRequired(state, 'Beggar')).toBe(50);
    expect(xpGain(state, 'Beggar')).toBe(10);
    const leveled = withTraining(state, { Beggar: 10, Concentration: 50 });
    expect(xpRequired(leveled, 'Beggar')).toBe(Math.round(50 * 11 * Math.pow(1.01, 10)));
    expect(income(leveled)).toBe(Math.round(5 * (1 + Math.log10(11))));
    expect(skillEffect(leveled, 'Concentration')).toBeCloseTo(1.5);
    // Concentration boosts skill XP, not job XP.
    expect(xpGain(leveled, 'Productivity')).toBe(15);
    expect(xpGain(leveled, 'Beggar')).toBe(10);
  });

  test('ticks age the hero, pay coins and train the job and skill', () => {
    let state = newGame();
    for (let i = 0; i < 20; i += 1) state = tick(state);
    // One real second: 4 days, or 4 × the time warp (×1 for now).
    expect(state.life.days).toBeCloseTo(14 * DAYS_PER_YEAR + 4);
    expect(state.life.coins).toBeCloseTo(20);
    expect(trainingFor(state, 'Beggar').xp).toBeCloseTo(40);
    expect(trainingFor(state, 'Concentration').xp).toBeCloseTo(40);
  });

  test('leveling up carries extra XP over', () => {
    let state = newGame();
    state = advance(state, 20 * 60);
    expect(trainingFor(state, 'Beggar').level).toBeGreaterThan(5);
    expect(trainingFor(state, 'Beggar').xp).toBeLessThan(xpRequired(state, 'Beggar'));
  });

  test('pausing stops time', () => {
    const paused = togglePause(newGame());
    expect(speed(paused)).toBe(0);
    expect(advance(paused, 100)).toBe(paused);
  });

  test('unlocks follow requirements', () => {
    let state = newGame();
    expect(meetsRequirement(state, 'Farmer')).toBe(false);
    expect(missing(state, 'Farmer')).toEqual([{ kind: 'task', task: 'Beggar', value: 10, have: 0 }]);
    expect(selectJob(state, 'Farmer')).toBe(state);
    state = withTraining(state, { Beggar: 10 });
    expect(meetsRequirement(state, 'Farmer')).toBe(true);
    state = selectJob(state, 'Farmer');
    expect(state.life.job).toBe('Farmer');
    expect(selectSkill(state, 'Meditation')).toBe(state);
  });

  test('the first eye rebirth comes earlier in the first life', () => {
    const state = newGame();
    expect(requiredAge(state, eyeRebirthRequirement)).toBe(55);
    const later = { ...state, legacy: { ...state.legacy, rebirths: { eye: 1, evil: 0 } } };
    expect(requiredAge(later, eyeRebirthRequirement)).toBe(65);
  });

  test('coins run out: you lose your home and items', () => {
    let state = newGame();
    state = { ...state, life: { ...state.life, coins: 10, property: 'Grand palace', items: ['Library'] } };
    expect(expense(state)).toBeGreaterThan(income(state));
    state = tick(state);
    expect(state.life.coins).toBe(0);
    expect(state.life.property).toBe('Homeless');
    expect(state.life.items).toEqual([]);
  });

  test('shop actions need enough coins for a day', () => {
    let state = newGame();
    expect(selectProperty(state, 'Tent')).toBe(state);
    state = { ...state, life: { ...state.life, coins: 100 } };
    state = selectProperty(state, 'Tent');
    expect(state.life.property).toBe('Tent');
    expect(happiness(state)).toBeCloseTo(1.4);
    state = toggleItem(state, 'Book');
    expect(state.life.items).toEqual(['Book']);
    expect(expense(state)).toBe(itemExpense(state, 'Tent') + itemExpense(state, 'Book'));
    state = toggleItem(state, 'Book');
    expect(state.life.items).toEqual([]);
  });

  test('auto-learn picks the lowest unlocked skill', () => {
    let state = withTraining(newGame(), { Concentration: 40, Productivity: 25, Strength: 3 });
    // Bargaining, Meditation and Battle tactics are all level 0; the first wins.
    expect(nextAutoSkill(state)).toBe('Bargaining');
    expect(nextAutoSkill(state, ['Bargaining', 'Meditation', 'Battle tactics'])).toBe('Strength');
    state = advance(state, 25, { autoLearn: true });
    expect(state.life.skill).toBe('Bargaining');
  });

  test('auto-promote moves up within the same line', () => {
    const state = withTraining(newGame(), { Beggar: 10 });
    expect(advance(state, 1, { autoPromote: true }).life.job).toBe('Farmer');
  });

  test('rebirth keeps best levels as bonuses; the shadow path does not', () => {
    let state = withTraining(newGame(), { Beggar: 30, Strength: 50 });
    state = { ...state, life: { ...state.life, days: 56 * DAYS_PER_YEAR, coins: 999 }, unlocked: { Shop: true, Automation: true } };
    const reborn = rebirth(state, false);
    expect(reborn).not.toBe(state);
    expect(ageInYears(reborn.life.days)).toBe(14);
    expect(reborn.life.coins).toBe(0);
    expect(reborn.legacy.rebirths.eye).toBe(1);
    expect(reborn.legacy.bestLevels).toMatchObject({ Beggar: 30, Strength: 50 });
    expect(xpGain(reborn, 'Beggar')).toBe(40);
    expect(reborn.unlocked.Shop).toBe(true);
    for (const id of Object.keys(reborn.unlocked)) {
      if (!permanentUnlocks.includes(id)) expect(meetsRequirement({ ...reborn, unlocked: {} }, id)).toBe(true);
    }

    // The shadow path needs 200 years.
    expect(rebirth(state, true)).toBe(state);
    const old = { ...state, life: { ...state.life, days: 200 * DAYS_PER_YEAR } };
    const shadow = rebirth(old, true);
    expect(shadow.legacy.evil).toBeCloseTo(1);
    expect(shadow.legacy.bestLevels).toEqual({});
    expect(shadow.unlocked['Dark influence']).toBe(true);
  });

  test('restore rebuilds saves and drops what it does not know', () => {
    expect(restore(null)).toEqual(newGame());
    expect(restore({ nonsense: true })).toEqual(newGame());
    const state = withTraining(newGame(), { Beggar: 12 });
    const copy = restore(JSON.parse(JSON.stringify(state)));
    expect(copy.life.training.Beggar).toEqual({ level: 12, xp: 0 });
    expect(copy.unlocked.Farmer).toBe(true);
    const broken = restore({
      ...state,
      life: { ...state.life, job: 'Astronaut', coins: -5, items: ['Book', 'Book', 'Spaceship'], skill: 'Meditation' },
    });
    expect(broken.life.job).toBe('Beggar');
    expect(broken.life.coins).toBe(0);
    expect(broken.life.items).toEqual(['Book']);
    // A skill that is not unlocked falls back to Concentration.
    expect(broken.life.skill).toBe('Concentration');
  });

  test('formats numbers and coins', () => {
    expect(shortNumber(999)).toBe('999');
    expect(shortNumber(1500)).toBe('1.5k');
    expect(shortNumber(2500000)).toBe('2.5M');
    expect(splitCoins(0)).toEqual([{ id: 'copper', amount: 0 }]);
    expect(splitCoins(1234567)).toEqual([
      { id: 'platinum', amount: 1 },
      { id: 'gold', amount: 23 },
      { id: 'silver', amount: 45 },
      { id: 'copper', amount: 67 },
    ]);
  });

  test('every job, skill, item and group has English and Korean text', () => {
    const ids = [...taskIds, ...Object.keys(items)];
    for (const language of ['en', 'ko']) {
      const table = (STRINGS as any)[language];
      for (const id of ids) {
        expect(table[`name.${id}`]).toBeTruthy();
        expect(table[`tip.${id}`]).toBeTruthy();
      }
      for (const group of ['Common work', 'Military', 'The Arcane Association', 'Fundamentals', 'Combat', 'Magic', 'Dark magic', 'Properties', 'Misc']) {
        expect(table[`group.${group}`]).toBeTruthy();
      }
      for (const id of [...skillIds, ...Object.keys(items)]) {
        const stat = (require('../../apps/knight-life/src/content.js') as any).skills[id]?.stat || items[id].stat;
        expect(table[`stat.${stat}`]).toBeTruthy();
      }
      expect(Object.keys(table).sort()).toEqual(Object.keys((STRINGS as any).en).sort());
    }
    expect(jobIds).toHaveLength(20);
    expect(propertyIds.length + equipmentIds.length).toBe(Object.keys(items).length);
  });
});
