import { createCampaignWorld } from '../../apps/pocket-civilization/src/engine/scenarios.js';
import { runTicks } from '../../apps/pocket-civilization/src/engine/sim.js';
import { parseWorld, stringifyWorld } from '../../apps/pocket-civilization/src/engine/serialize.js';
import { cleanCampaign, playerKingdom, TURN_TICKS } from '../../apps/pocket-civilization/src/engine/campaign-state.js';
import {
  buyProduction, completeTurn, growthStatus, inspirationStatus, productionOptions, researchOptions, setProduction,
} from '../../apps/pocket-civilization/src/engine/campaign.js';
import {
  bonus, DIFFICULTIES, hasNationRules, INSPIRATIONS, NATION_KEYS, NATIONS, WONDER_TYPES, WONDERS,
} from '../../apps/pocket-civilization/src/engine/campaign-rules.js';
import { TECH_KEYS, techCost } from '../../apps/pocket-civilization/src/engine/technology.js';
import { addBuildingInstantly } from '../../apps/pocket-civilization/src/engine/settlements.js';
import { triggerRebellion } from '../../apps/pocket-civilization/src/engine/kingdoms.js';
import { maxMoves, UNIT_INFO, unitWork } from '../../apps/pocket-civilization/src/engine/units.js';
import { drawWonderArt } from '../../apps/pocket-civilization/src/engine/wonder-art.js';
import { bonusText } from '../../apps/pocket-civilization/src/campaign-text.js';
import { STRINGS } from '../../apps/pocket-civilization/src/strings.js';

const start = (options: any = {}): any => createCampaignWorld({ seed: 'nations', nation: 'egypt', ...options });
const player = (world: any): any => playerKingdom(world);
const capital = (world: any): any => world.maps.settlements.get(player(world).capitalId);
const rivals = (world: any): any[] => world.kingdoms.filter((kingdom: any) => kingdom.active && kingdom.id !== player(world).id);
const option = (world: any, city: any, item: string): any => productionOptions(world, city.id).find((entry: any) => entry.item === item);
const learnAll = (kingdom: any) => { for (const key of TECH_KEYS) kingdom.tech[key] = 3; };
const playTurn = (world: any): any => { runTicks(world, TURN_TICKS); return completeTurn(world); };
const lookup = (locale: 'en' | 'ko', key: string): any => (STRINGS as any)[locale][key];

describe('Pocket Civilization nations, wonders and inspirations', () => {
  test('every nation is complete and no two share a name, color or city', () => {
    expect(NATION_KEYS).toHaveLength(8);
    const nations = NATION_KEYS.map((key: string) => NATIONS[key]);
    expect(new Set(nations.map((nation: any) => nation.color)).size).toBe(8);
    for (const locale of ['en', 'ko']) {
      expect(new Set(nations.map((nation: any) => nation.name[locale])).size).toBe(8);
      const cities = nations.flatMap((nation: any) => nation.cities[locale]);
      expect(cities).toHaveLength(96);
      expect(new Set(cities).size).toBe(96);
    }
  });

  test('every trait, wonder, goal and event has words in both languages', () => {
    for (const locale of ['en', 'ko'] as const) {
      const t = (key: string, params: any) => String(lookup(locale, key)).replace('{n}', params?.n);
      for (const rule of [...Object.values(NATIONS).map((nation: any) => nation.bonus), ...Object.values(WONDERS)]) {
        expect(bonusText(t, rule)).toMatch(/\d/);
        expect(bonusText(t, rule)).not.toMatch(/undefined|\{/);
      }
      for (const type of WONDER_TYPES) expect(lookup(locale, `building.${type}`)).toBeTruthy();
      for (const [metric] of Object.values(INSPIRATIONS).flat() as any[]) expect(lookup(locale, `campaign.goal.${metric}`)).toBeTruthy();
      for (const key of ['wonder', 'wonderFar', 'wonderLost', 'inspiration']) expect(lookup(locale, `event.${key}`)).toBeTruthy();
      for (const key of Object.keys(DIFFICULTIES)) expect(lookup(locale, `campaign.difficultyHint.${key}`)).toBeTruthy();
      // The attack button text was once overwritten by a later key of the same name.
      expect(typeof lookup(locale, 'campaign.attackNow')).toBe('string');
    }
  });

  test('the chosen nation names the player, and rivals are other nations picked by the seed', () => {
    const world = start({ rivals: 3, locale: 'ko' });
    expect(player(world).name).toBe('이집트');
    expect(capital(world).name).toBe(NATIONS.egypt.cities.ko[0]);
    const keys = Object.values(world.campaign.nations);
    expect(keys).toHaveLength(4);
    expect(new Set(keys).size).toBe(4);
    for (const rival of rivals(world)) expect(rival.name).toBe(NATIONS[world.campaign.nations[rival.id]].name.ko);
    expect(start({ rivals: 3, locale: 'ko' }).campaign.nations).toEqual(world.campaign.nations);
    expect(player(start({ name: 'Aurelia' })).name).toBe('Aurelia');
  }, 60000);

  test('a campaign without a nation keeps the 1.1.0 rules', () => {
    for (const nation of [undefined, 'atlantis', '__proto__']) {
      const world = start({ nation });
      expect(hasNationRules(world)).toBe(false);
      expect(productionOptions(world, capital(world).id).some((entry: any) => entry.kind === 'wonder')).toBe(false);
      expect(researchOptions(world).every((entry: any) => entry.inspiration === null)).toBe(true);
      expect(growthStatus(world, capital(world))).toBeNull();
      for (const key of ['science', 'food', 'strength']) expect(bonus(world, player(world).id, key)).toBe(0);
    }
  }, 60000);

  test('traits reach the numbers they promise, and difficulty only touches rivals', () => {
    const rome = start({ nation: 'rome' });
    expect(unitWork(rome, player(rome).id, 'settlers')).toBe(Math.ceil(UNIT_INFO.settlers.work / 1.5));
    const mongolia = start({ nation: 'mongolia' });
    const unit = mongolia.units.find((entry: any) => entry.kingdomId === player(mongolia).id);
    expect(maxMoves(mongolia, unit)).toBe(UNIT_INFO[unit.type].moves + 2);
    const hard = start({ nation: 'korea', difficulty: 'hard' });
    expect(bonus(hard, player(hard).id, 'science')).toBeCloseTo(0.1);
    const rival = rivals(hard)[0];
    const trait = NATIONS[hard.campaign.nations[rival.id]].bonus.science || 0;
    expect(bonus(hard, rival.id, 'science')).toBeCloseTo(trait + DIFFICULTIES.hard.science);
  }, 60000);

  test('a finished wonder is recorded once, gives its bonus and leaves every production list', () => {
    const world = start();
    const city = capital(world);
    expect(option(world, city, 'pyramids').blocked).toBe('tech');
    learnAll(player(world));
    player(world).treasury = 5000;
    expect(setProduction(world, city.id, 'pyramids')).toBeTruthy();
    expect(buyProduction(world, city.id).ok).toBe(true);
    expect(world.campaign.wonders).toEqual({ pyramids: city.id });
    expect(bonus(world, player(world).id, 'work')).toBeCloseTo(WONDERS.pyramids.work);
    expect(option(world, city, 'pyramids')).toBeUndefined();
    const events = playTurn(world).items.filter((event: any) => event.key === 'wonder');
    expect(events).toHaveLength(1);
    expect(events[0].params).toMatchObject({ building: 'pyramids', settlement: city.name });
  }, 60000);

  test('losing a wonder race returns the work as gold', () => {
    const world = start();
    const city = capital(world);
    const rival = rivals(world)[0];
    learnAll(player(world));
    learnAll(rival);
    world.campaign.turn = 40;
    setProduction(world, city.id, 'library');
    runTicks(world, TURN_TICKS);
    completeTurn(world);
    world.campaign.rivalWonders[rival.id] = { item: 'library', progress: 9999 };
    runTicks(world, TURN_TICKS);
    const items = completeTurn(world).items;
    const lost = items.find((event: any) => event.key === 'wonderLost');
    expect(world.campaign.wonders.library).toBe(rival.capitalId);
    expect(lost.params.building).toBe('library');
    expect(lost.params.amount).toBeGreaterThan(0);
    // An unmet rival is not named.
    expect(items.some((event: any) => event.key === 'wonderFar')).toBe(true);
    expect(world.campaign.production[city.id]?.item).not.toBe('library');
  }, 60000);

  test('reaching an inspiration goal makes the next level 40% cheaper, once', () => {
    const world = start();
    const before = techCost(world, player(world), 'mining');
    expect(inspirationStatus(world, 'mining')).toMatchObject({ metric: 'mines', goal: 1, value: 0, ready: false });
    addBuildingInstantly(world, capital(world), 'mine');
    const items = playTurn(world).items;
    expect(items.some((event: any) => event.key === 'inspiration' && event.params.tech === 'mining')).toBe(true);
    expect(inspirationStatus(world, 'mining')?.ready).toBe(true);
    expect(techCost(world, player(world), 'mining')).toBeCloseTo(before * 0.6);
    expect(researchOptions(world).find((entry: any) => entry.key === 'mining')!.cost).toBeCloseTo(before * 0.6);
    world.campaign.research = 'mining';
    player(world).techPoints = before;
    playTurn(world);
    expect(player(world).tech.mining).toBe(1);
    expect(inspirationStatus(world, 'mining')).toMatchObject({ goal: 3, ready: false });
  }, 60000);

  test('spare food and homes add one citizen a turn, and full homes stop it', () => {
    const world = start();
    const city = capital(world);
    for (let i = 0; i < 3; i += 1) addBuildingInstantly(world, city, 'house');
    city.resources.food = 5000;
    expect(growthStatus(world, city)).toMatchObject({ blocked: null, ready: true });
    const adults = () => world.humans.filter((human: any) => human.alive && human.homeId === city.id).length;
    const before = adults();
    completeTurn(world);
    expect(adults()).toBe(before + 1);
    city.population = 9999;
    expect(growthStatus(world, city)?.blocked).toBe('homes');
  }, 60000);

  test('advice moves on when a shortage cannot be solved by research', () => {
    const world = start();
    const city = capital(world);
    learnAll(player(world));
    player(world).tech.mining = 7;
    city.resources.stone = 0;
    city.resources.iron = 0;
    expect(researchOptions(world).find((entry: any) => entry.recommended)!.key).not.toBe('mining');
  }, 60000);

  test('a breakaway city becomes a nation nobody else plays', () => {
    const world = start();
    const rival = rivals(world)[0];
    const rebel = world.maps.settlements.get(rival.capitalId);
    // Rebellion skips the capital, so move the crown away first.
    rival.capitalId = -1;
    const known = Object.values(world.campaign.nations);
    triggerRebellion(world, rival);
    const newborn = world.maps.kingdoms.get(rebel.kingdomId);
    expect(newborn.id).not.toBe(rival.id);
    const key: any = world.campaign.nations[newborn.id];
    expect(known).not.toContain(key);
    expect(newborn.name).toBe(NATIONS[key].name.en);
  }, 60000);

  test('saves keep the new state, drop unknown values and accept 1.1.0 campaigns', () => {
    const world = start({ difficulty: 'easy', locale: 'ko' });
    world.campaign.wonders.gardens = capital(world).id;
    world.campaign.inspirations.mining = { done: 1, ready: true };
    addBuildingInstantly(world, capital(world), 'gardens');
    const { world: loaded }: any = parseWorld(stringifyWorld(world));
    for (const key of ['nations', 'difficulty', 'locale', 'wonders', 'rivalWonders', 'inspirations']) {
      expect(loaded.campaign[key]).toEqual(world.campaign[key]);
    }
    expect(loaded.buildings.some((building: any) => building.type === 'gardens')).toBe(true);

    const dirty = cleanCampaign({
      ...world.campaign,
      nations: { [player(world).id]: 'atlantis', 999: 'rome' },
      difficulty: 'constructor',
      wonders: { toString: 1, gardens: -4 },
      rivalWonders: { 1: { item: 'castle' } },
      inspirations: { mining: { done: 99, ready: 'yes' }, magic: { done: 1 } },
    }, world);
    expect(dirty).toMatchObject({ nations: {}, difficulty: 'normal', wonders: {}, rivalWonders: {} });
    expect(dirty!.inspirations).toEqual({ mining: { done: INSPIRATIONS.mining.length, ready: false } });

    const old = { ...world.campaign };
    for (const key of ['nations', 'difficulty', 'locale', 'wonders', 'rivalWonders', 'inspirations']) delete old[key];
    world.campaign = cleanCampaign(old, world);
    expect(hasNationRules(world)).toBe(false);
    expect(() => playTurn(world)).not.toThrow();
  }, 60000);

  test('the same choices always play out the same way', () => {
    const run = () => {
      const world = start({ seed: 'replay', difficulty: 'hard' });
      for (let turn = 0; turn < 16; turn += 1) playTurn(world);
      return stringifyWorld(world).replace(/"(savedAt|exportedAt)":[^,]+,/g, '');
    };
    expect(run()).toBe(run());
  }, 60000);

  test('every wonder has a picture, and other buildings are left alone', () => {
    const calls: string[] = [];
    const gradient = { addColorStop() {} };
    const ctx: any = new Proxy({}, {
      get: (_target, key: string) => (...args: any[]) => { calls.push(key); void args; return gradient; },
      set: () => true,
    });
    for (const type of WONDER_TYPES) {
      calls.length = 0;
      expect(drawWonderArt(ctx, type)).toBe(true);
      expect(calls.filter((key) => key === 'fill').length).toBeGreaterThan(5);
      expect(drawWonderArt(ctx, type, 0.3)).toBe(true);
      expect(calls).toContain('clip');
    }
    expect(drawWonderArt(ctx, 'house')).toBe(false);
    expect(drawWonderArt(ctx, 'toString')).toBe(false);
  });
});
export {};
