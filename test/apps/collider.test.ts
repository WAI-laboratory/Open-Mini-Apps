import {
  ACHIEVEMENTS,
  RESEARCH,
  UPGRADES,
  WORKERS,
  buyUpgrade,
  checkAchievements,
  collide,
  dataPerSecond,
  formatDuration,
  formatNumber,
  fundingPerSecond,
  hire,
  infoStatus,
  markRead,
  meetsRequirements,
  newGame,
  research,
  researchVisible,
  restore,
  tick,
  upgradeById,
  upgradeVisible,
  workerVisible,
} from '../../apps/collider/src/collider.js';
import { STRINGS } from '../../apps/collider/src/strings.js';

const rich = (state: any, data = 1e15, money = 1e15) => ({ ...state, lab: { ...state.lab, data, money } });

describe('Collider Clicker', () => {
  test('content matches the original game', () => {
    expect(RESEARCH).toHaveLength(11);
    expect(WORKERS).toHaveLength(8);
    expect(UPGRADES).toHaveLength(63);
    expect(ACHIEVEMENTS).toHaveLength(121);
    expect(new Set(UPGRADES.map((u: any) => u.id)).size).toBe(63);
    expect(new Set(ACHIEVEMENTS.map((a: any) => a.id)).size).toBe(121);
    expect(upgradeById('masters2')).toMatchObject({ cost: 4000, factor: 2 });
    expect(upgradeById('phd1')).toMatchObject({ cost: 6000, constant: 16 });
    expect(upgradeById('summer4')).toMatchObject({ cost: 2e12, factor: 2 });
    expect(upgradeById('lumi12')).toMatchObject({ cost: 8e13, constant: 1.5e8 });
  });

  test('a tap on the detector collects data', () => {
    let state = newGame();
    state = collide(collide(state));
    expect(state.lab).toMatchObject({ clicks: 2, data: 2, dataCollected: 2 });
  });

  test('research costs data, earns reputation and gets dearer', () => {
    let state = { ...newGame(), lab: { ...newGame().lab, data: 15 } };
    expect(researchVisible(state, 'cpv')).toBe(true);
    expect(researchVisible(state, 'jpsi')).toBe(false);
    state = research(state, 'cpv');
    expect(state.lab).toMatchObject({ data: 5, dataSpent: 10, reputation: 1 });
    expect(state.research.cpv).toMatchObject({ level: 1, cost: 18 });
    expect(research(state, 'cpv')).toBe(state);
  });

  test('reputation brings funding and staff bring data every second', () => {
    let state = { ...newGame(), lab: { ...newGame().lab, reputation: 3, money: 100 } };
    expect(fundingPerSecond(state)).toBe(15);
    state = hire(state, 'masters');
    expect(state.lab.money).toBe(60);
    expect(state.workers.masters).toMatchObject({ hired: 1, cost: 60 });
    expect(dataPerSecond(state)).toBe(1);
    state = tick(state, 10);
    expect(state.lab).toMatchObject({ money: 210, data: 10, time: 10000 });
    expect(hire({ ...state, lab: { ...state.lab, money: 0 } }, 'masters').workers.masters.hired).toBe(1);
  });

  test('workers appear at half their cost', () => {
    const state = { ...newGame(), lab: { ...newGame().lab, money: 20 } };
    expect(workerVisible(state, 'masters')).toBe(true);
    expect(workerVisible(state, 'phd')).toBe(false);
  });

  test('upgrades need their requirements and change the right numbers', () => {
    let state = rich(newGame());
    const energy1 = upgradeById('energy1');
    expect(meetsRequirements(state, energy1)).toBe(true);
    expect(meetsRequirements(state, upgradeById('energy2'))).toBe(false);
    state = buyUpgrade(state, 'energy1');
    expect(state.lab.detector).toBe(2);
    expect(state.upgrades.energy1).toBe(true);
    expect(upgradeVisible(state, energy1)).toBe(false);
    expect(buyUpgrade(state, 'energy1')).toBe(state);
    state = buyUpgrade(state, 'lumi1');
    expect(state.lab.detector).toBe(5);

    for (let i = 0; i < 5; i += 1) state = hire(state, 'masters');
    state = buyUpgrade(state, 'masters1');
    expect(state.workers.masters.rate).toBe(3);
    // The second one also needs a PhD student.
    expect(buyUpgrade(state, 'masters2')).toBe(state);
    state = buyUpgrade(hire(state, 'phd'), 'masters2');
    expect(state.workers.masters.rate).toBe(6);

    state = { ...state, research: { ...state.research, cpv: { ...state.research.cpv, level: 5 } } };
    state = buyUpgrade(state, 'cpv1');
    expect(state.research.cpv.reputation).toBe(2);
  });

  test('awards are recorded once with the time they were earned', () => {
    let state = collide(newGame());
    state = { ...state, lab: { ...state.lab, time: 5000 } };
    const first = checkAchievements(state);
    expect(first.fresh).toEqual(['lab-clicks-1']);
    expect(first.state.achievements['lab-clicks-1']).toBe(5000);
    expect(checkAchievements(first.state).fresh).toEqual([]);
  });

  test('articles open up as research levels rise', () => {
    let state = newGame();
    expect(infoStatus(state, 'cpv')).toEqual({ latest: 0, unread: false });
    state = { ...state, research: { ...state.research, cpv: { ...state.research.cpv, level: 6 } } };
    expect(infoStatus(state, 'cpv')).toEqual({ latest: 5, unread: true });
    state = markRead(state, 'cpv');
    expect(infoStatus(state, 'cpv')).toEqual({ latest: 5, unread: false });
    expect(markRead(state, 'cpv')).toBe(state);
  });

  test('restore keeps known fields and drops the rest', () => {
    expect(restore(null)).toEqual(newGame());
    const saved = JSON.parse(JSON.stringify(buyUpgrade(rich(newGame()), 'energy1')));
    saved.lab.data = -5;
    saved.upgrades.hack = true;
    saved.achievements.fake = 1;
    const state = restore(saved);
    expect(state.lab.data).toBe(0);
    expect(state.lab.detector).toBe(2);
    expect(state.upgrades).toEqual({ energy1: true });
    expect(state.achievements).toEqual({});
  });

  test('formats numbers and times', () => {
    expect(formatNumber(999)).toBe('999');
    expect(formatNumber(12.7)).toBe('12');
    expect(formatNumber(1500)).toBe('1.5k');
    expect(formatNumber(2.5e9)).toBe('2.5B');
    expect(formatDuration(65000)).toBe('1:05');
    expect(formatDuration(3725000)).toBe('1:02:05');
  });

  test('every item has English and Korean text, and every article has sections', () => {
    for (const language of ['en', 'ko']) {
      const table = (STRINGS as any)[language];
      for (const r of RESEARCH) {
        expect(table[`research.${r.id}`]).toBeTruthy();
        expect(table[`researchInfo.${r.id}`]).toBeTruthy();
        const article = table[`article.${r.id}`];
        expect(article.sections.length).toBeGreaterThan(0);
        // Every info level unlocks something to read.
        for (const level of r.info) expect(article.sections.some((s: any) => (s.level || 0) <= level)).toBe(true);
        for (const link of article.links) expect(link.url).toMatch(/^https:\/\//);
      }
      for (const w of WORKERS) {
        expect(table[`worker.${w.id}`]).toBeTruthy();
        expect(table[`workerInfo.${w.id}`]).toBeTruthy();
      }
      for (const u of UPGRADES as any[]) {
        if (!u.title) expect(table[`upgrade.${u.id}`]).toBeTruthy();
        expect(table[`upgradeInfo.${u.kind || u.id}`]).toBeTruthy();
      }
      expect(Object.keys(table).sort()).toEqual(Object.keys((STRINGS as any).en).sort());
    }
  });
});
