import { generateWorld, findStartSpots, spawnBand } from '../../apps/pocket-civilization/src/engine/worldgen.js';
import { Rng, hashSeed, nextRandom } from '../../apps/pocket-civilization/src/engine/rng.js';
import { stepWorld, runTicks } from '../../apps/pocket-civilization/src/engine/sim.js';
import { createScenario } from '../../apps/pocket-civilization/src/engine/scenarios.js';
import {
  deserializeWorld, parseWorld, serializeWorld, stringifyWorld, validateWorldGraph,
} from '../../apps/pocket-civilization/src/engine/serialize.js';
import { challengeStatus, CHALLENGE_IDS } from '../../apps/pocket-civilization/src/engine/challenges.js';
import { applyDisaster, ignite, updateDisasters } from '../../apps/pocket-civilization/src/engine/disasters.js';
import { recordHistory } from '../../apps/pocket-civilization/src/engine/history.js';
import { recordEvent, MAX_EVENTS, MAX_HISTORY } from '../../apps/pocket-civilization/src/engine/history.js';
import { findPath } from '../../apps/pocket-civilization/src/engine/pathfinding.js';
import { createHuman, livingHumans, totalPopulation } from '../../apps/pocket-civilization/src/engine/entities.js';
import { foundBandSettlement } from '../../apps/pocket-civilization/src/engine/settlements.js';
import { applyPower, undoTerrain } from '../../apps/pocket-civilization/src/engine/powers.js';
import { isLandCode, TERRAIN, TERRAIN_COUNT } from '../../apps/pocket-civilization/src/engine/terrain.js';

type World = any;

function allNumbers(...values: any[]): boolean {
  return values.every((value) => typeof value === 'number' && Number.isFinite(value));
}

function assertWorldIntegrity(world: World) {
  expect(world.terrain.length).toBe(world.size * world.size);
  expect(world.owner.length).toBe(world.size * world.size);
  expect(validateWorldGraph(world)).toEqual([]);
  expect(world.events.length).toBeLessThanOrEqual(MAX_EVENTS);
  expect(world.history.length).toBeLessThanOrEqual(MAX_HISTORY);
  expect(world.effects.length).toBeLessThanOrEqual(40);
  expect(world.fires.length).toBeLessThanOrEqual(200);

  const ids = new Set<number>();
  const addId = (entity: any, label: string) => {
    expect(Number.isInteger(entity.id)).toBe(true);
    expect(ids.has(entity.id)).toBe(false);
    ids.add(entity.id);
    expect(entity.id).toBeGreaterThan(0);
    expect(entity).toBeTruthy();
    void label;
  };
  for (const human of world.humans) {
    addId(human, 'human');
    expect(allNumbers(human.x, human.y, human.health, human.hunger, human.energy, human.bornTick)).toBe(true);
    expect(human.health).toBeGreaterThanOrEqual(0);
    expect(human.health).toBeLessThanOrEqual(100);
    expect(human.hunger).toBeGreaterThanOrEqual(0);
    expect(human.hunger).toBeLessThanOrEqual(100);
    for (const value of Object.values(human.inventory)) {
      expect(allNumbers(value)).toBe(true);
      expect(value as number).toBeGreaterThanOrEqual(0);
    }
  }
  for (const animal of world.animals) {
    addId(animal, 'animal');
    expect(allNumbers(animal.x, animal.y, animal.health, animal.hunger)).toBe(true);
  }
  for (const settlement of world.settlements) {
    addId(settlement, 'settlement');
    expect(allNumbers(settlement.x, settlement.y, settlement.stability, settlement.population)).toBe(true);
    for (const value of Object.values(settlement.resources)) {
      expect(allNumbers(value)).toBe(true);
      expect(value as number).toBeGreaterThanOrEqual(0);
    }
  }
  for (const kingdom of world.kingdoms) {
    addId(kingdom, 'kingdom');
    expect(allNumbers(kingdom.treasury, kingdom.military, kingdom.era)).toBe(true);
    for (const level of Object.values(kingdom.tech)) {
      expect(allNumbers(level)).toBe(true);
      expect(level as number).toBeGreaterThanOrEqual(0);
    }
  }
  for (const building of world.buildings) {
    addId(building, 'building');
    expect(allNumbers(building.x, building.y, building.hp, building.progress)).toBe(true);
  }
  for (let i = 0; i < world.terrain.length; i += 1) {
    expect(world.terrain[i]).toBeGreaterThanOrEqual(0);
    expect(world.terrain[i]).toBeLessThan(TERRAIN_COUNT);
  }
}

function nextSeed(base: string, n: number): string {
  return `${base}-${n}`;
}

describe('Pocket Civilization engine', () => {
  jest.setTimeout(240000);

  describe('seeded world generation', () => {
    test('the same seed reproduces the same terrain, people and RNG', () => {
      const a = generateWorld({ seed: 'repeatable-seed', size: 128, type: 'continents', withLife: true });
      const b = generateWorld({ seed: 'repeatable-seed', size: 128, type: 'continents', withLife: true });
      expect(Array.from(a.terrain)).toEqual(Array.from(b.terrain));
      expect(Array.from(a.elevation)).toEqual(Array.from(b.elevation));
      expect(Array.from(a.moisture)).toEqual(Array.from(b.moisture));
      expect(Array.from(a.vegetation)).toEqual(Array.from(b.vegetation));
      expect(a.humans.map((human: any) => human.name)).toEqual(b.humans.map((human: any) => human.name));
      expect(a.animals.map((animal: any) => `${animal.kind}:${animal.x.toFixed(3)}`)).toEqual(b.animals.map((animal: any) => `${animal.kind}:${animal.x.toFixed(3)}`));
      expect(a.rngState).toBe(b.rngState);
      expect(a.size).toBe(128);
      expect(a.seedText).toBe('repeatable-seed');
      expect(a.format).toBe('pocket-civilization');
      assertWorldIntegrity(a);
    });

    test('different seeds produce different worlds', () => {
      const a = generateWorld({ seed: 'one', size: 128, type: 'continents', withLife: true });
      const b = generateWorld({ seed: 'two', size: 128, type: 'continents', withLife: true });
      expect(Array.from(a.terrain)).not.toEqual(Array.from(b.terrain));
      expect(a.humans.map((human: any) => human.name)).not.toEqual(b.humans.map((human: any) => human.name));
    });

    test('every world type has coherent land, water and climate', () => {
      for (const type of ['continents', 'islands', 'archipelago', 'pangaea', 'desert', 'frozen', 'random', 'empty']) {
        const world = generateWorld({ seed: `type-${type}`, size: 96, type, withLife: type !== 'empty' });
        const counts = new Array(TERRAIN_COUNT).fill(0);
        for (const code of world.terrain) counts[code] += 1;
        if (type === 'empty') {
          expect(counts[TERRAIN.GRASS]).toBe(96 * 96);
          expect(world.humans.length).toBe(0);
          expect(world.animals.length).toBe(0);
          continue;
        }
        const land = world.terrain.reduce((sum: number, code: number) => sum + (isLandCode(code) ? 1 : 0), 0);
        expect(land).toBeGreaterThan(world.size * world.size * 0.08);
        expect(counts[TERRAIN.DEEP_OCEAN] + counts[TERRAIN.SHALLOW]).toBeGreaterThan(0);
        expect(counts[TERRAIN.MOUNTAIN]).toBeGreaterThan(0);
        expect(counts[TERRAIN.VOLCANIC]).toBeGreaterThan(0);
        if (type === 'desert') expect(counts[TERRAIN.DESERT]).toBeGreaterThan(100);
        if (type === 'frozen') expect(counts[TERRAIN.SNOW]).toBeGreaterThan(100);
        expect(world.humans.length).toBeGreaterThan(0);
        expect(world.animals.length).toBeGreaterThan(0);
        assertWorldIntegrity(world);
      }
    });

    test('the RNG is deterministic and its state can be restored', () => {
      expect(nextRandom(42)).toEqual(nextRandom(42));
      const a = new Rng(hashSeed('pickle'));
      const b = new Rng(hashSeed('pickle'));
      const valuesA = Array.from({ length: 200 }, () => a.next());
      const valuesB = Array.from({ length: 200 }, () => b.next());
      expect(valuesA).toEqual(valuesB);
      expect(valuesA.every((value) => value >= 0 && value < 1)).toBe(true);
      const restored = new Rng(a.state);
      expect(restored.next()).toBe(a.next());
    });

    test('pathfinding stays on land and respects walls of water', () => {
      const world = generateWorld({ seed: 'path-test', size: 96, type: 'islands', withLife: true });
      const spots = findStartSpots(world, 2, { minDistance: 2 });
      expect(spots.length).toBeGreaterThan(0);
      const start = spots[0].index;
      let goal = -1;
      for (let i = 0; i < world.terrain.length; i += 1) {
        if (i !== start && isLandCode(world.terrain[i]) && Math.hypot((i % 96) - (start % 96), Math.floor(i / 96) - Math.floor(start / 96)) > 5) {
          goal = i;
          break;
        }
      }
      expect(goal).toBeGreaterThan(0);
      const path = findPath(world, start, goal, { limit: 1600 });
      if (path) {
        let previous = start;
        for (const index of path) {
          expect(isLandCode(world.terrain[index])).toBe(true);
          const px = previous % 96;
          const py = Math.floor(previous / 96);
          const nx = index % 96;
          const ny = Math.floor(index / 96);
          expect(Math.max(Math.abs(nx - px), Math.abs(ny - py))).toBe(1);
          previous = index;
        }
        expect(previous).toBe(goal);
      }
    });
  });

  describe('agents and living settlements', () => {
    test('people gather food and wood, reproduce and survive in a suitable world', () => {
      const world = generateWorld({ seed: 'agent-test', size: 128, type: 'continents', withLife: true });
      const populationBefore = totalPopulation(world);
      runTicks(world, 360 * 4);
      assertWorldIntegrity(world);
      expect(totalPopulation(world)).toBeGreaterThan(populationBefore);
      expect(world.stats.births).toBeGreaterThan(0);
      expect(world.stats.resourceProduced.food).toBeGreaterThan(0);
      expect(world.stats.resourceProduced.wood).toBeGreaterThan(0);
      expect(world.settlements.some((settlement: any) => settlement.alive)).toBe(true);
      expect(world.events.some((event: any) => event.key === 'founded')).toBe(true);
      for (const settlement of world.settlements.filter((candidate: any) => candidate.alive)) {
        expect(settlement.resources.food).toBeGreaterThanOrEqual(0);
        expect(settlement.resources.wood).toBeGreaterThanOrEqual(0);
        expect(settlement.stability).toBeGreaterThanOrEqual(0);
        expect(settlement.stability).toBeLessThanOrEqual(100);
      }
      const human = livingHumans(world).find((candidate: any) => candidate.objective);
      expect(human).toBeTruthy();
      expect(typeof human.name).toBe('string');
    }, 30000);

    test('a band can establish a settlement and claim land', () => {
      const world = generateWorld({ seed: 'founding-test', size: 128, type: 'islands', withLife: false });
      const spots = findStartSpots(world, 1, { minDistance: 2 });
      expect(spots.length).toBe(1);
      const band = spawnBand(world, spots[0], 6);
      const settlement = foundBandSettlement(world, band[0], band.slice(1));
      expect(settlement).toBeTruthy();
      expect(settlement.alive).toBe(true);
      expect(settlement.population).toBeGreaterThan(0);
      let claimed = 0;
      for (const value of world.claim) if (value === settlement.id) claimed += 1;
      expect(claimed).toBeGreaterThan(0);
      expect(world.events.some((event: any) => event.key === 'founded' && event.settlementId === settlement.id)).toBe(true);
      runTicks(world, 360);
      assertWorldIntegrity(world);
    }, 30000);

    test('kingdoms form, claim territory and raise cities over a century', () => {
      const world = createScenario('island-nations');
      expect(world).toBeTruthy();
      runTicks(world, 360 * 20);
      assertWorldIntegrity(world);
      const active = world.kingdoms.filter((kingdom: any) => kingdom.active);
      expect(active.length).toBeGreaterThanOrEqual(2);
      let owned = 0;
      for (const owner of world.owner) if (owner) owned += 1;
      expect(owned).toBeGreaterThan(20);
      expect(world.settlements.filter((settlement: any) => settlement.alive).length).toBeGreaterThanOrEqual(3);
      const largest = Math.max(...world.settlements.filter((settlement: any) => settlement.alive).map((settlement: any) => settlement.population));
      expect(largest).toBeGreaterThan(10);
      expect(world.events.some((event: any) => event.category === 'kingdom')).toBe(true);
      expect(world.stats.founded).toBeGreaterThan(0);
    }, 60000);
  });


    test('god powers change life, terrain, weather and can be undone', () => {
      const world = generateWorld({ seed: 'power-test', size: 96, type: 'empty', withLife: false });
      const center = world.size / 2;
      const beforePeople = livingHumans(world).length;
      const humans = applyPower(world, 'humans', center, center, { brush: 3 });
      expect(humans.ok).toBe(true);
      expect(livingHumans(world).length).toBeGreaterThan(beforePeople);
      const settlement = applyPower(world, 'settlement', center + 3, center + 3, { brush: 1 });
      expect(settlement.ok).toBe(true);
      expect(world.settlements.some((candidate: any) => candidate.alive)).toBe(true);

      const index = Math.floor(center) * world.size + Math.floor(center);
      const elevation = world.elevation[index];
      const raised = applyPower(world, 'raise', center, center, { brush: 3 });
      expect(raised.ok).toBe(true);
      expect(world.elevation[index]).toBeGreaterThan(elevation);
      expect(undoTerrain(world)).toBe(true);
      expect(world.elevation[index]).toBe(elevation);

      applyPower(world, 'rain', center, center, { brush: 3 });
      expect(world.weather.rainUntil).toBeGreaterThan(world.tick);
      applyPower(world, 'fertility', center, center, { brush: 3 });
      expect(world.fertility[index]).toBeGreaterThan(0);
      runTicks(world, 30);
      assertWorldIntegrity(world);
    }, 30000);

  describe('economy, trade and technology', () => {
    test('markets open trade routes, transfer goods and generate gold', () => {
      const world = createScenario('age-of-trade');
      runTicks(world, 360 * 20);
      assertWorldIntegrity(world);
      expect(world.tradeRoutes.length).toBeGreaterThanOrEqual(3);
      expect(world.stats.tradeGold).toBeGreaterThan(0);
      expect(world.events.some((event: any) => event.key === 'tradeRoute')).toBe(true);
      for (const route of world.tradeRoutes) {
        expect(world.maps.settlements.get(route.a)?.alive).toBe(true);
        expect(world.maps.settlements.get(route.b)?.alive).toBe(true);
        expect(route.goods).toMatch(/^(food|wood|stone|iron)$/);
        expect(route.totalMoved).toBeGreaterThanOrEqual(0);
      }
      const challenges = challengeStatus(world);
      expect(challenges).toHaveLength(CHALLENGE_IDS.length);
      const trading = challenges.find((challenge: any) => challenge.id === 'tradingAge');
      expect(trading.complete).toBe(true);
      expect(trading.value).toBeGreaterThanOrEqual(1);
      expect(challenges.every((challenge: any) => challenge.value >= 0 && challenge.value <= 1)).toBe(true);
    }, 60000);

    test('kingdoms discover technologies and advance eras at different rates', () => {
      const world = createScenario('age-of-trade');
      runTicks(world, 360 * 30);
      assertWorldIntegrity(world);
      const active = world.kingdoms.filter((kingdom: any) => kingdom.active);
      expect(active.length).toBeGreaterThan(0);
      expect(active.some((kingdom: any) => Object.values(kingdom.tech).some((level: any) => level > 0))).toBe(true);
      expect(active.some((kingdom: any) => kingdom.era > 0)).toBe(true);
      const totals = active.map((kingdom: any) => Object.values(kingdom.tech).reduce((sum: number, level: any) => sum + level, 0));
      expect(new Set(totals).size).toBeGreaterThan(1);
      expect(world.events.some((event: any) => event.category === 'technology')).toBe(true);
    }, 60000);
  });

  describe('ecology and disasters', () => {
    test('animals graze, reproduce and survive long enough to shape the world', () => {
      const world = generateWorld({ seed: 'ecology-test', size: 128, type: 'continents', withLife: true });
      const start = world.animals.filter((animal: any) => animal.alive).length;
      expect(start).toBeGreaterThan(20);
      runTicks(world, 360 * 12);
      assertWorldIntegrity(world);
      const end = world.animals.filter((animal: any) => animal.alive).length;
      expect(end).toBeGreaterThan(0);
      expect(world.stats.animalBirths).toBeGreaterThan(0);
      expect(world.vegetation.some((value: number) => value > 0)).toBe(true);
    }, 40000);

    test('meteors, fire, drought and flood change real state', () => {
      const world = createScenario('age-of-trade');
      const settlement = world.settlements.find((candidate: any) => candidate.alive);
      expect(settlement).toBeTruthy();
      const before = settlement.resources.food;
      const outcome = applyDisaster(world, 'meteor', settlement.x + 1, settlement.y + 1, { radius: 4, source: 'test' });
      expect(outcome).toBeTruthy();
      expect(world.fires.length).toBeGreaterThan(0);
      expect(world.events.some((event: any) => event.key === 'disaster')).toBe(true);
      updateDisasters(world);
      runTicks(world, 20);
      assertWorldIntegrity(world);
      expect(world.effects.length).toBeLessThanOrEqual(40);

      const wet = world.vegetation.reduce((sum: number, value: number) => sum + value, 0);
      applyDisaster(world, 'drought', world.size / 2, world.size / 2, { radius: 8, source: 'test' });
      expect(world.weather.droughtUntil).toBeGreaterThan(world.tick);
      const dry = world.vegetation.reduce((sum: number, value: number) => sum + value, 0);
      expect(dry).toBeLessThan(wet);
      ignite(world, settlement.x, settlement.y, 2);
      expect(world.fires.length).toBeGreaterThan(0);
      runTicks(world, 90);
      assertWorldIntegrity(world);
      expect(settlement.resources.food).toBeGreaterThanOrEqual(0);
      expect(before).toBeGreaterThanOrEqual(0);
    }, 40000);
  });

  describe('save, load and import', () => {
    test('a full world round-trips without losing terrain, state or references', () => {
      const world = createScenario('twin-kingdoms');
      runTicks(world, 360 * 3);
      const payload = serializeWorld(world, { name: 'Round Trip', settings: { speed: 2 } });
      expect(payload.format).toBe('pocket-civilization-save');
      expect(payload.meta.name).toBe('Round Trip');
      const loaded = deserializeWorld(payload);
      assertWorldIntegrity(loaded.world);
      expect(loaded.world.tick).toBe(world.tick);
      expect(loaded.world.rngState).toBe(world.rngState);
      expect(loaded.world.size).toBe(world.size);
      expect(Array.from(loaded.world.terrain)).toEqual(Array.from(world.terrain));
      expect(Array.from(loaded.world.vegetation)).toEqual(Array.from(world.vegetation));
      expect(Array.from(loaded.world.owner)).toEqual(Array.from(world.owner));
      expect(totalPopulation(loaded.world)).toBe(totalPopulation(world));
      expect(loaded.world.kingdoms.map((kingdom: any) => [kingdom.name, kingdom.tech, kingdom.era])).toEqual(world.kingdoms.map((kingdom: any) => [kingdom.name, kingdom.tech, kingdom.era]));
      expect(loaded.world.tradeRoutes.length).toBe(world.tradeRoutes.length);
      expect(loaded.world.events.length).toBe(world.events.length);
      const json = stringifyWorld(world);
      const parsed = parseWorld(json);
      expect(parsed.world.tick).toBe(world.tick);
      expect(totalPopulation(parsed.world)).toBe(totalPopulation(world));
      const loadedWorld = loaded.world;
      runTicks(world, 60);
      runTicks(loadedWorld, 60);
      expect(loadedWorld.tick).toBe(world.tick);
      expect(loadedWorld.rngState).toBe(world.rngState);
      expect(totalPopulation(loadedWorld)).toBe(totalPopulation(world));
      expect(loadedWorld.events.length).toBe(world.events.length);
    }, 30000);


    test('first-release 16-bit ownership arrays still load', () => {
      const world = createScenario('age-of-trade');
      const payload = serializeWorld(world);
      const count = world.size * world.size;
      for (const field of ['owner', 'claim']) {
        const values = world[field];
        const bytes = Buffer.alloc(count * 2);
        for (let i = 0; i < count; i += 1) bytes.writeUInt16LE(Math.min(65535, values[i]), i * 2);
        payload.world.arrays[field] = bytes.toString('base64');
      }
      const loaded = deserializeWorld(payload).world;
      expect(Array.from(loaded.owner)).toEqual(Array.from(world.owner));
      expect(Array.from(loaded.claim)).toEqual(Array.from(world.claim));
    }, 30000);

    test('malformed saves are rejected or repaired, never trusted', () => {
      const world = createScenario('first-civilization');
      const payload = serializeWorld(world);
      expect(() => deserializeWorld(null)).toThrow();
      expect(() => deserializeWorld({ format: 'wrong' })).toThrow();
      expect(() => parseWorld('{not json')).toThrow();

      const broken = structuredClone(payload);
      broken.world.arrays.terrain = 'AAAA';
      expect(() => deserializeWorld(broken)).toThrow();

      const duplicate = structuredClone(payload);
      duplicate.world.humans.push(structuredClone(duplicate.world.humans[0]));
      expect(() => deserializeWorld(duplicate)).toThrow();

      const repaired = structuredClone(payload);
      for (const settlement of repaired.world.settlements) settlement.resources.food = -999;
      const bytes = Buffer.from(repaired.world.arrays.terrain, 'base64');
      bytes[0] = 250;
      repaired.world.arrays.terrain = bytes.toString('base64');
      const loaded = deserializeWorld(repaired);
      expect(loaded.world.settlements.every((settlement: any) => settlement.resources.food >= 0)).toBe(true);
      expect(loaded.world.terrain[0]).toBeLessThan(TERRAIN_COUNT);
      expect(validateWorldGraph(loaded.world)).toEqual([]);
    }, 30000);

    test('history and events stay bounded and downsample old points', () => {
      const world = createScenario('first-civilization');
      const interval = world.historyInterval;
      for (let i = 0; i < 900; i += 1) {
        world.tick += interval;
        recordHistory(world, true);
      }
      expect(world.history.length).toBeLessThanOrEqual(MAX_HISTORY);
      expect(world.historyInterval).toBeGreaterThan(interval);
      for (let i = 0; i < MAX_EVENTS + 150; i += 1) {
        world.tick += 1;
        recordEvent(world, { key: 'world', category: 'world', params: { n: i }, severity: 1 });
      }
      expect(world.events.length).toBeLessThanOrEqual(MAX_EVENTS);
      assertWorldIntegrity(world);
    }, 30000);
  });

  describe('long-run acceptance', () => {
    test('multiple seeds grow civilisations without invalid state', () => {
      for (const [seed, type] of [['island-a', 'islands'], ['island-b', 'islands'], ['continent-c', 'continents']]) {
        const world = generateWorld({ seed, size: 128, type, withLife: true, bands: 5 });
        const initialPopulation = totalPopulation(world);
        runTicks(world, 360 * 15);
        assertWorldIntegrity(world);
        expect(totalPopulation(world)).toBeGreaterThan(initialPopulation);
        expect(world.settlements.filter((settlement: any) => settlement.alive).length).toBeGreaterThan(0);
        expect(world.kingdoms.filter((kingdom: any) => kingdom.active).length).toBeGreaterThan(0);
        expect(world.animals.filter((animal: any) => animal.alive).length).toBeGreaterThan(0);
        expect(world.events.length).toBeGreaterThan(3);
        const payload = serializeWorld(world);
        const loaded = deserializeWorld(payload);
        expect(validateWorldGraph(loaded.world)).toEqual([]);
        expect(totalPopulation(loaded.world)).toBe(totalPopulation(world));
      }
    }, 90000);

    test('an island world can be saved and restored after an autonomous run', () => {
      const world = generateWorld({ seed: 'final-acceptance-island', size: 128, type: 'islands', withLife: true, bands: 5 });
      runTicks(world, 360 * 20);
      const summary = {
        population: totalPopulation(world),
        settlements: world.settlements.filter((settlement: any) => settlement.alive).length,
        kingdoms: world.kingdoms.filter((kingdom: any) => kingdom.active).length,
        events: world.events.length,
      };
      expect(summary.settlements).toBeGreaterThanOrEqual(2);
      expect(summary.kingdoms).toBeGreaterThanOrEqual(1);
      expect(summary.events).toBeGreaterThan(8);
      const loaded = deserializeWorld(serializeWorld(world)).world;
      expect(totalPopulation(loaded)).toBe(summary.population);
      expect(loaded.events.length).toBe(summary.events);
      runTicks(loaded, 60);
      assertWorldIntegrity(loaded);
    }, 60000);

    test('500 active humans simulate at a usable headless speed', () => {
      const world = createScenario('age-of-trade');
      runTicks(world, 360 * 30);
      // A populated market scenario should already be near the target; top up
      // with real people rather than claiming an unreachable population target.
      const settlement = world.settlements.filter((candidate: any) => candidate.alive).sort((a: any, b: any) => b.population - a.population)[0];
      expect(settlement).toBeTruthy();
      let extra = 0;
      while (livingHumans(world).length < 505 && extra < 700) {
        createHuman(world, {
          x: settlement.x + (extra % 5) - 2,
          y: settlement.y + Math.floor(extra / 5) % 5 - 2,
          age: 20 + (extra % 20),
          homeId: settlement.id,
          kingdomId: settlement.kingdomId,
        });
        extra += 1;
      }
      expect(livingHumans(world).length).toBeGreaterThanOrEqual(500);
      const start = Date.now();
      for (let i = 0; i < 90; i += 1) stepWorld(world);
      const elapsed = Date.now() - start;
      // Generous on CI, intentionally measured rather than assumed.
      expect(elapsed).toBeLessThan(12000);
      expect(livingHumans(world).length).toBeGreaterThan(0);
      assertWorldIntegrity(world);
      // Keep the measured number in the test log for performance regressions.
      // eslint-disable-next-line no-console
      console.log(`500-agent benchmark: 90 days in ${elapsed}ms (${Math.round((90 / elapsed) * 1000)} days/s)`);
    }, 120000);
  });
});
