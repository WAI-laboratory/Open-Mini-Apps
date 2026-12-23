import { generateWorld, findStartSpots, spawnBand } from '../../apps/pocket-civilization/src/engine/worldgen.js';
import { Rng, hashSeed, nextRandom } from '../../apps/pocket-civilization/src/engine/rng.js';
import { stepWorld, runTicks } from '../../apps/pocket-civilization/src/engine/sim.js';
import { createScenario } from '../../apps/pocket-civilization/src/engine/scenarios.js';
import {
  deserializeWorld, parseWorld, serializeWorld, stringifyWorld, validateWorldGraph,
} from '../../apps/pocket-civilization/src/engine/serialize.js';
import { challengeStatus, CHALLENGE_IDS } from '../../apps/pocket-civilization/src/engine/challenges.js';
import { applyDisaster, ignite, updateDisasters, DISASTER_EFFECT_PADDING, disasterDamageRadius, disasterEffectRadius } from '../../apps/pocket-civilization/src/engine/disasters.js';
import { recordHistory } from '../../apps/pocket-civilization/src/engine/history.js';
import { recordEvent, MAX_EVENTS, MAX_HISTORY } from '../../apps/pocket-civilization/src/engine/history.js';
import { findPath } from '../../apps/pocket-civilization/src/engine/pathfinding.js';
import { createHuman, livingHumans, totalPopulation, isFemale } from '../../apps/pocket-civilization/src/engine/entities.js';
import { foundBandSettlement } from '../../apps/pocket-civilization/src/engine/settlements.js';
import { applyPower, beginStroke, brushTiles, endStroke, erasePreview, undoTerrain, powerFootprintTiles } from '../../apps/pocket-civilization/src/engine/powers.js';
import { isLandCode, isWaterCode, seasonOf, TERRAIN, TERRAIN_COUNT } from '../../apps/pocket-civilization/src/engine/terrain.js';
import {
  CHUNK_BYTES, CHUNK_CACHE_BYTES, CHUNK_PIXELS, CHUNK_SIGNATURE_MARGIN, CHUNK_TILES, FARM_PALETTES,
  FARM_SIDE_PARCEL, FARM_SIDE_SAME,
  GROUND_FIELD_HALO, GROUND_SCALE, MAX_CHUNKS,
  activeFarmLayout, collectRoadNetwork, computeGroundFields, farmCropPalette, farmPlotTiles, farmSideKind,
  farmStateSignature, farmTileStyle, farMapScale, gladeAt, groveAt,
  hillshade, mountainFeatures, mountainLod, paintGroundImageData,
} from '../../apps/pocket-civilization/src/engine/terrain-art.js';
import {
  buildClearingIndex, clearingAt, treeCandidatesForTile, treeDensityForZoom,
} from '../../apps/pocket-civilization/src/engine/vegetation-art.js';
import {
  VILLAGER_HEIGHT_TILES, buildingDrawSize, buildingSortY, villagerHeightPx,
} from '../../apps/pocket-civilization/src/engine/renderer.js';
import { ART, buildingVariant, eraGroupFor, eraStyleFor, spriteEntry } from '../../apps/pocket-civilization/src/engine/sprites.js';
import {
  BUILDING_ART_CACHE_LIMIT, BUILDING_ART_PX, BUILDING_ART_SIZE, CONSTRUCTION_STEPS,
  buildingArtCacheKey, buildingArtLocalAnchors, buildingArtProfile, buildingArtScale, constructionBucket,
  drawMooredBoatArt, roofMaterialForEra,
} from '../../apps/pocket-civilization/src/engine/building-art.js';
import {
  avenueLandSegments, gateAngles, gateEndpoint, gateApproachSegments, kingdomEmblem, plazaPolygon,
  settlementGroundExtent, settlementStyle, towerFooting, towerFootprintOnLand, towerMetrics, wallLayout, wallMaterial,
  wallPointAt, wallRadiusAt,
} from '../../apps/pocket-civilization/src/engine/settlement-art.js';
import {
  labelConnector, labelPlacements, labelPriorityOrder, layoutMapLabels, placeFarCapitalNames, rectsOverlap,
} from '../../apps/pocket-civilization/src/engine/map-labels.js';
import {
  TRADE_PALETTE, collectTradeNodes, layoutTradeRoutes, selectedSettlementId,
  settlementsAtWar, tradeNodeMetrics, tradePassAlpha, tradeRouteCurve,
  tradeRouteStyles, weakRouteStyle,
} from '../../apps/pocket-civilization/src/engine/trade-layout.js';
import {
  advanceStrider, animationLod, fireFrontFlameTiles, harborBoatSpots, humanPose, isCarrying, isWorkingObjective,
  quantizeHumanPose, STRIDE_PERIOD_TILES, villagerArmPhases, villagerArmRig,
} from '../../apps/pocket-civilization/src/engine/motion-art.js';
import {
  ALPHA_MASK_THRESHOLD, alphaMaskActive, alphaMaskHasPixel, alphaMaskHit, buildAlphaMask,
} from '../../apps/pocket-civilization/src/engine/alpha-mask.js';
import {
  DROUGHT_MOTE_COUNT, RAIN_LAYER_CONFIG, SNOW_LAYER_CONFIG, WEATHER_ZONE_TILES, droughtMotes, droughtTuft, effectAngles,
  rainStreaks, snowFlakes, visibleTileRange, visualHash, waterRipple, weatherCellRange, weatherPatch,
  weatherState, weatherZoneRange, weatherZoneSample, zoneSampleGate,
} from '../../apps/pocket-civilization/src/engine/weather-art.js';
import {
  HAIR_TONES, PANTS_TONES, SKIN_TONES, villagerLook, villagerLookKey, villagerPortraitKey,
} from '../../apps/pocket-civilization/src/engine/villager-art.js';
import { BUILDING_TYPES } from '../../apps/pocket-civilization/src/engine/buildings.js';
import fs from 'fs';
import path from 'path';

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

describe('Pocket Civilization 2.5D art pipeline', () => {
  jest.setTimeout(60000);
  type World = any;

  function dawnrest(ticks = 34): World {
    const world = createScenario('first-civilization');
    runTicks(world, ticks);
    return world;
  }

  function arrayChecksum(world: World, fields: string[]): string {
    let h = 0;
    for (const field of fields) {
      const arr = world[field];
      for (let i = 0; i < arr.length; i += 1) h = (Math.imul(h, 31) + arr[i]) | 0;
    }
    return String(h);
  }

  test('ground art is deterministic, region independent and safe at map edges', () => {
    const world = dawnrest();
    const a = paintGroundImageData(world, { x0: 24, y0: 100, tilesW: 4, tilesH: 4, scale: 16, season: 0, detail: true });
    const b = paintGroundImageData(world, { x0: 24, y0: 100, tilesW: 4, tilesH: 4, scale: 16, season: 0, detail: true });
    expect(Array.from(a.data)).toEqual(Array.from(b.data));

    // Same world coordinates painted inside a larger region must match byte-for-byte.
    const larger = paintGroundImageData(world, { x0: 22, y0: 98, tilesW: 8, tilesH: 8, scale: 16, season: 0, detail: true });
    for (const [px, py] of [[0, 0], [31, 17], [40, 50], [63, 63]]) {
      const smallOff = (py * a.width + px) * 4;
      const largeOff = ((py + 32) * larger.width + px + 32) * 4;
      expect([
        larger.data[largeOff], larger.data[largeOff + 1], larger.data[largeOff + 2], larger.data[largeOff + 3],
      ]).toEqual([
        a.data[smallOff], a.data[smallOff + 1], a.data[smallOff + 2], a.data[smallOff + 3],
      ]);
    }

    // Map corners and edges must produce complete opaque buffers.
    for (const [x0, y0] of [[0, 0], [world.size - 4, 0], [0, world.size - 4], [world.size - 4, world.size - 4]]) {
      const edge = paintGroundImageData(world, { x0, y0, tilesW: 4, tilesH: 4, scale: 8, season: 0, detail: true });
      expect(edge.data.length).toBe(32 * 32 * 4);
      for (let i = 3; i < edge.data.length; i += 4) expect(edge.data[i]).toBe(255);
      const fields = computeGroundFields(world, x0, y0, 4, 4, 2, 0);
      expect(fields.land.length).toBe((4 + 4) * (4 + 4));
    }

    // A replay with the same seed exposes the same terrain and textures.
    const replay = dawnrest();
    const c = paintGroundImageData(replay, { x0: 24, y0: 100, tilesW: 4, tilesH: 4, scale: 16, season: 0, detail: true });
    expect(Array.from(c.data)).toEqual(Array.from(a.data));
  });

  test('slope light follows an upper-left sun and water stays water in open sea', () => {
    const litSlope = hillshade(100, 122, 100, 122); // rises toward south-east -> faces north-west
    const shadedSlope = hillshade(122, 100, 122, 100);
    const flat = hillshade(120, 120, 120, 120);
    expect(litSlope).toBeGreaterThan(flat);
    expect(shadedSlope).toBeLessThan(flat);
    expect(litSlope + shadedSlope).toBeCloseTo(1, 5);

    const island = createScenario('island-nations');
    let deep = -1;
    for (let i = 0; i < island.terrain.length; i += 1) {
      if (island.terrain[i] !== TERRAIN.DEEP_OCEAN) continue;
      const x = i % island.size;
      const y = Math.floor(i / island.size);
      if (x < 2 || y < 2 || x >= island.size - 2 || y >= island.size - 2) continue;
      let water = true;
      for (let dy = -1; dy <= 1 && water; dy += 1) {
        for (let dx = -1; dx <= 1; dx += 1) {
          if (![TERRAIN.DEEP_OCEAN, TERRAIN.SHALLOW].includes(island.terrain[(y + dy) * island.size + x + dx])) water = false;
        }
      }
      if (water) { deep = y * island.size + x; break; }
    }
    expect(deep).toBeGreaterThan(0);
    const tx = deep % island.size;
    const ty = Math.floor(deep / island.size);
    const tile = paintGroundImageData(island, { x0: tx, y0: ty, tilesW: 1, tilesH: 1, scale: 8, season: 0, detail: false });
    // Centre pixel of an open-ocean tile is blue, never sand.
    const o = (4 * 8 + 4) * 4;
    expect(tile.data[o + 2]).toBeGreaterThan(tile.data[o] + 25);
  });

  test('village structures paint yards, roads, farm rows and clearings into the ground', () => {
    const world = dawnrest();
    const F = computeGroundFields(world, 22, 101, 10, 8, 2, 0);
    const at = (tx: number, ty: number) => (ty - F.oy) * F.w + (tx - F.ox);
    const house = world.buildings.find((b: any) => b.type === 'house');
    const roadIndex = world.roads.findIndex((v: number) => v > 0);
    const roadX = roadIndex % world.size;
    const roadY = Math.floor(roadIndex / world.size);
    const farm = world.buildings.find((b: any) => b.type === 'farm');
    expect(house).toBeTruthy();
    expect(farm).toBeTruthy();
    expect(roadIndex).toBeGreaterThanOrEqual(0);
    // Building tile has packed earth + full clearing.
    expect(F.dirt[at(house.x, house.y)]).toBeGreaterThan(0.35);
    expect(F.clear[at(house.x, house.y)]).toBeGreaterThan(0.6);
    // Farm tile is marked as a field and must not be overwritten by yard dirt in the pixel pass.
    expect(F.farm[at(farm.x, farm.y)]).toBe(1);
    // Road tile carries a dirt ribbon.
    if (Math.abs(roadX - 26) < 12 && Math.abs(roadY - 104) < 10) {
      expect(F.dirt[at(roadX, roadY)]).toBeGreaterThan(0.5);
    }
    // Far forest tile away from the settlement stays clean floor.
    const forestTile = (() => {
      for (let ty = 60; ty < 75; ty += 1) {
        for (let tx = 40; tx < 60; tx += 1) {
          const i = ty * world.size + tx;
          if (world.terrain[i] === TERRAIN.FOREST && world.vegetation[i] > 40) return { tx, ty };
        }
      }
      return { tx: 0, ty: 0 };
    })();
    const F2 = computeGroundFields(world, forestTile.tx, forestTile.ty, 1, 1, 2, 0);
    const at2 = (tx: number, ty: number) => (ty - F2.oy) * F2.w + (tx - F2.ox);
    expect(F2.dirt[at2(forestTile.tx, forestTile.ty)]).toBeLessThan(0.1);
    expect(F2.clear[at2(forestTile.tx, forestTile.ty)]).toBeLessThan(0.2);
  });

  test('mountain relief is sparse connected ridge art with snowline and shadow instead of a peak grid', () => {
    const world = dawnrest(41);
    const features = mountainFeatures(world);
    let mountainTiles = 0;
    for (const code of world.terrain) if (code === TERRAIN.MOUNTAIN) mountainTiles += 1;
    // Layered ranges: sparse hero summits plus secondary shoulders/low ridges
    // and foothill patches, still far below a per-tile peak grid.
    expect(features.length).toBeGreaterThanOrEqual(12);
    expect(features.length).toBeLessThanOrEqual(Math.ceil(mountainTiles / 20));
    const ids = new Set(features.map((f: any) => f.id));
    expect(ids.size).toBe(features.length);
    const sprites = new Set(features.map((f: any) => f.sprite));
    expect(sprites.has('peak_snow_a') || sprites.has('peak_snow_b') || sprites.has('peak_snow_c') || sprites.has('peak_snow_d')).toBe(true);
    expect([...sprites].some((s) => s.startsWith('peak_rock') || s === 'volcano')).toBe(true);
    expect([...sprites].some((s) => s.startsWith('ridge_'))).toBe(true);
    expect([...sprites].some((s) => s.startsWith('foothill'))).toBe(true);
    // Lit art is never mirrored at runtime: every cell is shaded from the NW sun
    // when painted, so all features keep flip=false.
    expect(features.every((f: any) => f.flip === false)).toBe(true);
    const mainPeaks = features.filter((f: any) => f.id.endsWith(':main'));
    const volcanoes = features.filter((f: any) => f.id.endsWith(':v'));
    // Original criterion restored for the original feature kinds: hero summits
    // plus volcanoes stay under 20 in total and every pair is more than 4 tiles apart.
    const major = features.filter((f: any) => f.id.endsWith(':main') || f.id.endsWith(':v'));
    expect(major.length).toBeLessThan(20);
    expect(major.length).toBe(volcanoes.length + mainPeaks.length);
    for (let i = 0; i < major.length; i += 1) {
      for (let j = i + 1; j < major.length; j += 1) {
        expect(Math.hypot(major[i].x - major[j].x, major[i].y - major[j].y)).toBeGreaterThan(4);
      }
    }
    expect(mainPeaks.length).toBeLessThan(mountainTiles * 0.02);
    expect(mainPeaks.length).toBeGreaterThanOrEqual(4);
    // Nearby hero summits never repeat the same silhouette.
    for (let i = 0; i < mainPeaks.length; i += 1) {
      for (let j = i + 1; j < mainPeaks.length; j += 1) {
        const distance = Math.hypot(mainPeaks[i].x - mainPeaks[j].x, mainPeaks[i].y - mainPeaks[j].y);
        if (distance < 8.5) expect(mainPeaks[i].sprite).not.toBe(mainPeaks[j].sprite);
      }
    }
    const secondaries = features.filter((f: any) => f.id.endsWith(':ridge'));
    expect(secondaries.length).toBeGreaterThanOrEqual(mainPeaks.length);
    expect(secondaries.some((f: any) => f.sprite.startsWith('ridge_'))).toBe(true);
    expect(secondaries.some((f: any) => f.sprite.startsWith('peak_'))).toBe(true);
    // No two relief sprites of any tier collapse onto the same footprint.
    for (let i = 0; i < features.length; i += 1) {
      for (let j = i + 1; j < features.length; j += 1) {
        expect(Math.hypot(features[i].x - features[j].x, features[i].y - features[j].y)).toBeGreaterThan(2.25);
      }
    }
    expect(mainPeaks.some((f: any) => Math.abs((f.x % 1) - 0.5) > 0.05)).toBe(true);
    const near = features.filter((f: any) => f.rank <= mountainLod(11.8)).length;
    const far = features.filter((f: any) => f.rank <= mountainLod(6.2)).length;
    expect(far).toBeLessThanOrEqual(near);
    expect(far).toBeGreaterThanOrEqual(2);
    expect(features.some((f: any) => f.rank > mountainLod(6.2))).toBe(true);
    expect(mountainFeatures(world)).toEqual(features);
    // A second, unrelated seed obeys the same placement, lighting and mix rules.
    const alt = generateWorld({ seed: 'graphics-alt-2', size: 128, type: 'continents', withLife: false });
    const altFeatures = mountainFeatures(alt);
    const altMajor = altFeatures.filter((f: any) => f.id.endsWith(':main') || f.id.endsWith(':v'));
    const altMains = altFeatures.filter((f: any) => f.id.endsWith(':main'));
    expect(altFeatures.every((f: any) => f.flip === false)).toBe(true);
    expect(altMajor.length).toBeLessThan(20);
    expect(altMajor.length).toBeGreaterThanOrEqual(4);
    for (let i = 0; i < altMajor.length; i += 1) {
      for (let j = i + 1; j < altMajor.length; j += 1) {
        expect(Math.hypot(altMajor[i].x - altMajor[j].x, altMajor[i].y - altMajor[j].y)).toBeGreaterThan(4);
      }
    }
    for (let i = 0; i < altMains.length; i += 1) {
      for (let j = i + 1; j < altMains.length; j += 1) {
        const distance = Math.hypot(altMains[i].x - altMains[j].x, altMains[i].y - altMains[j].y);
        if (distance < 8.5) expect(altMains[i].sprite).not.toBe(altMains[j].sprite);
      }
    }
    expect(altFeatures.some((f: any) => f.id.endsWith(':ridge') && f.sprite.startsWith('ridge_'))).toBe(true);
    expect(altFeatures.some((f: any) => f.id.endsWith(':foot'))).toBe(true);
    expect(mountainFeatures(alt)).toEqual(altFeatures);
    // The relief painter itself produces bright snow crests, deep ridge
    // shadows and mid rock tones across a mountain chunk.
    const chunk = paintGroundImageData(world, { x0: 28, y0: 84, tilesW: 12, tilesH: 12, scale: 12, season: 0, detail: false });
    let snowPx = 0;
    let darkPx = 0;
    let midPx = 0;
    for (let i = 0; i < chunk.data.length; i += 4) {
      const r = chunk.data[i];
      const g = chunk.data[i + 1];
      const b = chunk.data[i + 2];
      if (r > 205 && g > 210 && b > 212) snowPx += 1;
      else if (r + g + b < 275) darkPx += 1;
      else if (Math.abs(r - g) < 34 && Math.abs(g - b) < 42) midPx += 1;
    }
    expect(snowPx).toBeGreaterThan(120);
    expect(darkPx).toBeGreaterThan(120);
    expect(midPx).toBeGreaterThan(400);
    // World-anchored relief: two 8-tile chunks match the corresponding halves of
    // a 16-tile band byte for byte, so no mountain shading seam can form.
    const band = paintGroundImageData(world, { x0: 24, y0: 80, tilesW: 16, tilesH: 8, scale: 16, season: 0, detail: true });
    const left = paintGroundImageData(world, { x0: 24, y0: 80, tilesW: 8, tilesH: 8, scale: 16, season: 0, detail: true });
    const right = paintGroundImageData(world, { x0: 32, y0: 80, tilesW: 8, tilesH: 8, scale: 16, season: 0, detail: true });
    const half = 8 * 16;
    for (let y = 0; y < half; y += 1) {
      for (let x = 0; x < half; x += 1) {
        for (let c = 0; c < 4; c += 1) {
          expect(left.data[(y * half + x) * 4 + c]).toBe(band.data[(y * half * 2 + x) * 4 + c]);
          expect(right.data[(y * half + x) * 4 + c]).toBe(band.data[(y * half * 2 + half + x) * 4 + c]);
        }
      }
    }
  });

  test('forest clearings keep entrances open and trees vary across tiles', () => {
    const world = dawnrest();
    const clearing = buildClearingIndex(world);
    const house = world.buildings.find((b: any) => b.type === 'house');
    // Building centre, road shoulder and the south entrance are cleared.
    expect(clearingAt(world, clearing, house.x + 0.5, house.y + 0.5)).toBeGreaterThan(0.85);
    expect(clearingAt(world, clearing, house.x + 0.5, house.y + 0.5 + 0.75)).toBeGreaterThan(0.75);
    const roadIndex = world.roads.findIndex((v: number) => v > 0);
    if (roadIndex >= 0) {
      const rx = (roadIndex % world.size) + 0.5;
      const ry = Math.floor(roadIndex / world.size) + 0.5;
      expect(clearingAt(world, clearing, rx, ry)).toBeGreaterThan(0.9);
    }
    // No candidate overlaps the house footprint or its entrance.
    const nearHouse = treeCandidatesForTile(world, house.x, house.y, clearing, 0);
    for (const c of nearHouse) {
      const dx = c.x - (house.x + 0.5);
      const dy = c.y - (house.y + 0.5);
      expect(Math.hypot(dx, dy)).toBeGreaterThan(0.7);
    }
    const farm = world.buildings.find((b: any) => b.type === 'farm');
    const onFarm = treeCandidatesForTile(world, farm.x, farm.y, clearing, 0);
    for (const c of onFarm) {
      expect(Math.hypot(c.x - (farm.x + 0.5), c.y - (farm.y + 0.5))).toBeGreaterThan(0.75);
    }

    // Sample a forest patch for variety: species, flips, scales and jittered positions.
    const species = new Set<string>();
    const scales = new Set<number>();
    let flips = 0;
    let count = 0;
    for (let ty = 98; ty < 104; ty += 1) {
      for (let tx = 17; tx < 23; tx += 1) {
        const list = treeCandidatesForTile(world, tx, ty, clearing, 0);
        expect(list).toEqual(treeCandidatesForTile(world, tx, ty, clearing, 0));
        for (const c of list) {
          if (c.kind !== 'tree') continue;
          species.add(c.sprite);
          scales.add(Math.round(c.scale * 100));
          if (c.flip) flips += 1;
          count += 1;
          expect(c.x).toBeGreaterThanOrEqual(tx);
          expect(c.x).toBeLessThanOrEqual(tx + 1);
          expect(c.y).toBeGreaterThanOrEqual(ty);
          expect(c.y).toBeLessThanOrEqual(ty + 1);
        }
      }
    }
    expect(count).toBeGreaterThan(25);
    expect(species.size).toBeGreaterThanOrEqual(4);
    expect(scales.size).toBeGreaterThanOrEqual(8);
    expect(flips).toBeGreaterThan(0);
    expect(gladeAt(world, 25.5, 100.5)).toBe(gladeAt(world, 25.5, 100.5));
    expect(gladeAt(world, 3.2, 7.8)).not.toBeCloseTo(gladeAt(world, 60.2, 70.8), 3);
  });

  test('painting a forest and undoing restores canopy, boundaries and resources', () => {
    const world = dawnrest();
    const clearing = buildClearingIndex(world);
    const tx = 21;
    const ty = 109;
    const before = {
      terrain: Array.from(world.terrain),
      vegetation: Array.from(world.vegetation),
      fertility: Array.from(world.fertility),
      moisture: Array.from(world.moisture),
      candidates: treeCandidatesForTile(world, tx, ty, clearing, 0).map((c: any) => c.id),
    };
    // Find a grass tile first.
    const targetX = (() => {
      for (let x = 18; x < 26; x += 1) {
        if (world.terrain[ty * world.size + x] === TERRAIN.GRASS) return x;
      }
      return tx;
    })();
    beginStroke(world, 'forest');
    const result = applyPower(world, 'forest', targetX + 0.5, ty + 0.5, { brush: 3 });
    endStroke(world);
    expect(result.ok).not.toBe(false);
    expect(world.terrain[ty * world.size + targetX]).toBe(TERRAIN.FOREST);
    expect(world.vegetation[ty * world.size + targetX]).toBeGreaterThan(0);
    const paintedIndex = buildClearingIndex(world);
    const afterCandidates = treeCandidatesForTile(world, targetX, ty, paintedIndex, 0);
    expect(afterCandidates.some((c: any) => c.kind === 'tree')).toBe(true);
    // Undo restores terrain, vegetation/resource amount and tree boundary.
    expect(undoTerrain(world)).toBe(true);
    expect(Array.from(world.terrain)).toEqual(before.terrain);
    expect(Array.from(world.vegetation)).toEqual(before.vegetation);
    expect(Array.from(world.fertility)).toEqual(before.fertility);
    expect(Array.from(world.moisture)).toEqual(before.moisture);
    const restoredClearing = buildClearingIndex(world);
    expect(clearing).toEqual(restoredClearing);
    expect(treeCandidatesForTile(world, tx, ty, restoredClearing, 0).map((c: any) => c.id)).toEqual(before.candidates);
  });

  test('art atlases, building set and villager proportions are complete and continuous', () => {
    const appDir = path.resolve(__dirname, '../../apps/pocket-civilization/src');
    for (const name of Object.keys(ART)) {
      const file = path.join(appDir, ART[name].src);
      expect(fs.existsSync(file)).toBe(true);
      expect(fs.statSync(file).size).toBeGreaterThan(1000);
    }
    for (const name of ['oak', 'oak_tall', 'birch', 'maple', 'pine', 'fir', 'bush', 'berry_bush']) {
      expect(spriteEntry('trees', name)).toBeTruthy();
    }
    for (const name of ['peak_snow_a', 'peak_snow_b', 'peak_rock_a', 'peak_rock_b', 'foothill_a', 'foothill_b', 'volcano', 'rock_cluster']) {
      expect(spriteEntry('terrain', name)).toBeTruthy();
    }
    for (const type of BUILDING_TYPES) {
      for (const era of [0, 2, 4]) {
        const sprite = buildingVariant(type, era, 3);
        const entry = spriteEntry('village', sprite);
        expect(entry).toBeTruthy();
        expect(entry.anchorX).toBeGreaterThan(0);
        expect(entry.anchorX).toBeLessThan(entry.w);
        expect(entry.anchorY).toBeGreaterThan(entry.h * 0.6);
        expect(entry.anchorY).toBeLessThanOrEqual(entry.h);
      }
    }
    // Boundary zoom continuity (scene B): heights scale linearly and differ well under 10%.
    const adultA = villagerHeightPx(13.11);
    const adultB = villagerHeightPx(12.9);
    expect(Math.abs(adultA - adultB) / adultA).toBeLessThan(0.1);
    expect(Math.abs(13.11 - 12.9) / 13.11).toBeLessThan(0.05);
    const houseA = buildingDrawSize(buildingVariant('house', 0, 1)).worldH * 13.11;
    const houseB = buildingDrawSize(buildingVariant('house', 0, 1)).worldH * 12.9;
    expect(Math.abs(houseA - houseB) / houseA).toBeLessThan(0.1);
    // First-scene silhouette sizes from the art plan.
    expect(villagerHeightPx(26)).toBeGreaterThanOrEqual(11);
    expect(villagerHeightPx(26)).toBeLessThanOrEqual(15);
    expect(VILLAGER_HEIGHT_TILES).toBeGreaterThan(0.4);
    expect(buildingSortY({ y: 10 })).toBeGreaterThan(10.5);
    // Tree LOD is identical on both sides of the old z=13 switch.
    expect(treeDensityForZoom(13.11)).toBe(treeDensityForZoom(12.9));
  });

  function phase3World(size: number, fill = TERRAIN.GRASS): any {
    const count = size * size;
    return {
      size, seed: 9917, seedText: 'phase3-art', tick: 0,
      terrain: new Uint8Array(count).fill(fill),
      elevation: new Uint8Array(count).fill(130),
      temperature: new Uint8Array(count).fill(140),
      moisture: new Uint8Array(count).fill(130),
      fertility: new Uint8Array(count).fill(80),
      vegetation: new Uint8Array(count).fill(70),
      ore: new Uint8Array(count).fill(60),
      roads: new Uint8Array(count),
      owner: new Uint32Array(count),
      claim: new Uint32Array(count),
      waterDist: new Uint8Array(count),
      revision: { terrain: 1, vegetation: 1, structures: 1, borders: 1 },
      buildings: [], settlements: [], kingdoms: [], humans: [], animals: [], fires: [], effects: [],
      undoStack: [], rngState: 1,
    };
  }

  test('diagonal river chains stay connected while disconnected water tiles are not bridged', () => {
    const size = 24;
    const world = phase3World(size);
    // 8-connected diagonal river chain (the topology generated by worldgen).
    for (let k = 0; k < 5; k += 1) world.terrain[(8 + k) * size + (8 + k)] = TERRAIN.RIVER;
    // Two river tiles with a one-tile land gap between them: no fake channel.
    world.terrain[18 * size + 4] = TERRAIN.RIVER;
    world.terrain[18 * size + 6] = TERRAIN.RIVER;
    const scale = 16;
    const img = paintGroundImageData(world, { x0: 0, y0: 0, tilesW: size, tilesH: size, scale, season: 0, detail: true });
    const pixelAt = (wx: number, wy: number) => {
      const px = Math.min(img.width - 1, Math.max(0, Math.floor(wx * scale)));
      const py = Math.min(img.height - 1, Math.max(0, Math.floor(wy * scale)));
      const o = (py * img.width + px) * 4;
      return [img.data[o], img.data[o + 1], img.data[o + 2]];
    };
    // Every step along the diagonal centreline is water-coloured (blue/teal
    // dominant over red), including the tile corners where diagonals touch.
    for (let k = 0; k < 4; k += 1) {
      for (let step = 1; step < 10; step += 1) {
        const t = step / 10;
        const rgb = pixelAt(8.5 + k + t, 8.5 + k + t);
        expect(rgb[2]).toBeGreaterThan(rgb[0] + 20);
      }
    }
    // The gap tile between the separated river tiles remains land (green over blue).
    const gap = pixelAt(5.5, 18.5);
    expect(gap[1]).toBeGreaterThan(gap[2] - 2);
    // Diagonal width stays continuous along the connected segments (no repeated
    // wide/narrow square beads at tile centers versus corners).
    const widths: number[] = [];
    for (let k = 0; k < 4; k += 1) {
      for (const t of [0.25, 0.5, 0.75]) {
        const cx = 8.5 + k + t;
        const cy = 8.5 + k + t;
        let count = 0;
        for (let d = -1; d <= 1; d += 1 / 16) {
          const rgb = pixelAt(cx + d * 0.70710678, cy - d * 0.70710678);
          if (rgb[2] > rgb[0] + 20) count += 1;
        }
        widths.push(count);
      }
    }
    const wMin = Math.min(...widths);
    const wMax = Math.max(...widths);
    expect(wMin).toBeGreaterThanOrEqual(6);
    expect(wMax - wMin).toBeLessThanOrEqual(4);
    // A bend with diagonal and orthogonal links stays connected through its corner.
    const bend = phase3World(20);
    for (const [tx, ty] of [[4, 4], [5, 5], [5, 6], [6, 6], [6, 7], [7, 8]]) bend.terrain[ty * 20 + tx] = TERRAIN.RIVER;
    const bendImg = paintGroundImageData(bend, { x0: 0, y0: 0, tilesW: 20, tilesH: 20, scale: 16, season: 0, detail: true });
    const bendAt = (wx: number, wy: number) => {
      const px = Math.floor(wx * 16);
      const py = Math.floor(wy * 16);
      const o = (py * bendImg.width + px) * 4;
      return [bendImg.data[o], bendImg.data[o + 1], bendImg.data[o + 2]];
    };
    for (const [ax, ay, bx, by] of [[4.5, 4.5, 5.5, 5.5], [5.5, 5.5, 5.5, 6.5], [5.5, 6.5, 6.5, 6.5], [6.5, 6.5, 6.5, 7.5], [6.5, 7.5, 7.5, 8.5]]) {
      for (let step = 1; step < 8; step += 1) {
        const t = step / 8;
        const rgb = bendAt(ax + (bx - ax) * t, ay + (by - ay) * t);
        expect(rgb[2]).toBeGreaterThan(rgb[0] + 18);
      }
    }
    // The same diagonal chain in the generated review seed paints as one ribbon.
    const alt = generateWorld({ seed: 'graphics-alt-4', size: 128, type: 'continents', withLife: false });
    const river = paintGroundImageData(alt, { x0: 50, y0: 38, tilesW: 14, tilesH: 14, scale: 12, season: 0, detail: true });
    const atAlt = (wx: number, wy: number) => {
      const px = Math.floor((wx - 50) * 12);
      const py = Math.floor((wy - 38) * 12);
      const o = (py * river.width + px) * 4;
      return [river.data[o], river.data[o + 1], river.data[o + 2]];
    };
    for (let step = 1; step < 8; step += 1) {
      const t = step / 8;
      const rgb = atAlt(52.5 + t, 40.5 + t);
      expect(rgb[2]).toBeGreaterThan(rgb[0] + 20);
    }
  });

  test('coast painting layers wet sand, a depth gradient and a shoreline foam line', () => {
    const size = 24;
    const world = phase3World(size, TERRAIN.GRASS);
    for (let y = 0; y < size; y += 1) {
      for (let x = 0; x < size; x += 1) {
        const index = y * size + x;
        if (x < 5) { world.terrain[index] = TERRAIN.DEEP_OCEAN; world.elevation[index] = 40; }
        else if (x < 8) { world.terrain[index] = TERRAIN.SHALLOW; world.elevation[index] = 80; }
        else if (x === 8) { world.terrain[index] = TERRAIN.BEACH; world.elevation[index] = 115; }
        else { world.terrain[index] = TERRAIN.GRASS; world.elevation[index] = 132; }
      }
    }
    // Truly isolated 1-tile and 2-tile grass islands separated by an actual
    // one-tile water lane (x=17) and detached from the mainland; plus a
    // separate isolated beach island for the original sand-colour assertion.
    for (let y = 12; y <= 18; y += 1) {
      for (let x = 14; x <= 22; x += 1) {
        const index = y * size + x;
        if (x < 8) continue;
        world.terrain[index] = TERRAIN.SHALLOW;
        world.elevation[index] = 80;
      }
    }
    for (const [tx, ty] of [[16, 14], [18, 14], [19, 14]]) {
      world.terrain[ty * size + tx] = TERRAIN.GRASS;
      world.elevation[ty * size + tx] = 132;
    }
    world.terrain[17 * size + 16] = TERRAIN.BEACH;
    world.elevation[17 * size + 16] = 115;
    const scale = 16;
    const img = paintGroundImageData(world, { x0: 0, y0: 2, tilesW: size, tilesH: 20, scale, season: 0, detail: true });
    const sample = (wx: number, wy: number) => {
      const px = Math.floor(wx * scale);
      const py = Math.floor((wy - 2) * scale);
      const o = (py * img.width + px) * 4;
      return [img.data[o], img.data[o + 1], img.data[o + 2]];
    };
    const lum = (c: number[]) => c[0] * 0.3 + c[1] * 0.59 + c[2] * 0.11;
    // Deep ocean is blue, the shallow shoal is visibly lighter/greener.
    const deep = sample(2.5, 12.5);
    const shoal = sample(7.25, 12.5);
    expect(deep[2]).toBeGreaterThan(deep[0] + 25);
    expect(shoal[2]).toBeGreaterThan(shoal[0] + 20);
    expect(shoal[1]).toBeGreaterThan(deep[1] + 18);
    // Foam: bright waterline pixels exist along the water side of the coast.
    let foam = 0;
    for (let y = 0; y < 12; y += 0.125) {
      for (let x = 7.35; x <= 8.08; x += 0.04) {
        const c = sample(x, 6.5 + y);
        if (c[0] > 165 && c[1] > 188 && c[2] > 178) foam += 1;
      }
    }
    expect(foam).toBeGreaterThan(3);
    // Wet sand near the waterline is darker than dry sand higher on the beach.
    let wetMin = 999;
    for (let y = 0; y < 12; y += 0.125) {
      for (let x = 8.0; x <= 8.35; x += 0.03) {
        const c = sample(x, 6.5 + y);
        if (c[0] > c[1] && c[1] > c[2] && c[0] > 140) wetMin = Math.min(wetMin, lum(c));
      }
    }
    const dry = sample(8.7, 12.5);
    expect(wetMin).toBeLessThan(lum(dry) - 8);
    // Isolated 1-tile and 2-tile grass islands stay land in their centres, the
    // lane between them is exactly one tile wide, and every 8-neighbour tile
    // around each island (excluding the island itself) is water-coloured.
    const oneTileIsland = [[16, 14]];
    const twoTileIsland = [[18, 14], [19, 14]];
    expect(world.terrain[14 * size + 17]).toBe(TERRAIN.SHALLOW);
    for (const [tx, ty] of [...oneTileIsland, ...twoTileIsland]) {
      const c = sample(tx + 0.5, ty + 0.5);
      expect(c[1]).toBeGreaterThan(c[2] + 8);
    }
    // Horizontal distance from the 1-tile island edge (x=17.0) to the 2-tile
    // island edge (x=18.0) is one tile; its centre and both vertical neighbours
    // must all be water.
    const lane = sample(17.5, 14.5);
    expect(lane[2]).toBeGreaterThan(lane[0] + 20);
    for (const island of [oneTileIsland, twoTileIsland]) {
      const own = new Set(island.map(([tx, ty]) => `${tx},${ty}`));
      const neighbours = new Set<string>();
      for (const [tx, ty] of island) {
        for (let dy = -1; dy <= 1; dy += 1) {
          for (let dx = -1; dx <= 1; dx += 1) {
            if (!dx && !dy) continue;
            const key = `${tx + dx},${ty + dy}`;
            if (!own.has(key)) neighbours.add(key);
          }
        }
      }
      for (const key of neighbours) {
        const [nx, ny] = key.split(',').map(Number);
        const c = sample(nx + 0.5, ny + 0.5);
        expect(c[2]).toBeGreaterThan(c[0] + 20);
      }
    }
    // Original isolated beach example: bright sand colour.
    const beach = sample(16.5, 17.5);
    expect(beach[0]).toBeGreaterThan(170);
    expect(beach[0]).toBeGreaterThan(beach[2] + 20);
    for (const [wx, wy] of [[15.5, 17.5], [17.5, 17.5], [16.5, 16.5], [16.5, 18.5]]) {
      const c = sample(wx, wy);
      expect(c[2]).toBeGreaterThan(c[0] + 20);
    }
  });

  test('woodland clusters, open pockets and fringes soften the forest edge off farm plots', () => {
    const size = 28;
    const world = phase3World(size, TERRAIN.GRASS);
    for (let y = 7; y <= 20; y += 1) {
      for (let x = 7; x <= 20; x += 1) {
        const index = y * size + x;
        world.terrain[index] = TERRAIN.FOREST;
        world.vegetation[index] = 82;
      }
    }
    const clearing = buildClearingIndex(world);
    expect(groveAt(world, 12.5, 12.5)).toBe(groveAt(world, 12.5, 12.5));
    expect(groveAt(world, 8.5, 8.5)).not.toBeCloseTo(groveAt(world, 19.5, 19.5), 4);
    // Deep interior (edgeFactor 0): dense groves hold more trees than open pockets.
    const buckets: Array<{ grove: number; trees: number }> = [];
    for (let y = 10; y <= 17; y += 1) {
      for (let x = 10; x <= 17; x += 1) {
        const list = treeCandidatesForTile(world, x, y, clearing, 0);
        const trees = list.filter((c: any) => c.kind === 'tree' && c.slot < 4).length;
        buckets.push({ grove: groveAt(world, x + 0.5, y + 0.5), trees });
      }
    }
    buckets.sort((a, b) => a.grove - b.grove);
    const quarter = Math.floor(buckets.length / 4);
    const lowAvg = buckets.slice(0, quarter).reduce((sum, b) => sum + b.trees, 0) / quarter;
    const highAvg = buckets.slice(-quarter).reduce((sum, b) => sum + b.trees, 0) / quarter;
    expect(highAvg).toBeGreaterThan(lowAvg + 0.25);
    // Boundary grass tiles carry fringe saplings / shrubs, and boundary forest
    // tiles carry more understory or smaller trees than the deep interior.
    let fringe = 0;
    for (let y = 8; y <= 19; y += 1) {
      for (const [x, y2] of [[6, y], [21, y]] as Array<[number, number]>) {
        const list = treeCandidatesForTile(world, x, y2, clearing, 0);
        fringe += list.filter((c: any) => c.kind === 'bush' || c.slot === 4).length;
      }
    }
    expect(fringe).toBeGreaterThan(6);
    const boundaryUnderstory = [];
    for (let y = 8; y <= 19; y += 1) {
      for (const [x, y2] of [[7, y], [20, y]] as Array<[number, number]>) {
        boundaryUnderstory.push(treeCandidatesForTile(world, x, y2, clearing, 0));
      }
    }
    expect(boundaryUnderstory.some((list) => list.some((c: any) => c.slot === 4 || c.kind === 'bush'))).toBe(true);
    // Ground litter fringe tints grass right outside the wood line.
    const scale = 16;
    const ground = paintGroundImageData(world, { x0: 2, y0: 6, tilesW: 8, tilesH: 16, scale, season: 2, detail: true });
    const gAt = (wx: number, wy: number) => {
      const px = Math.floor((wx - 2) * scale);
      const py = Math.floor((wy - 6) * scale);
      const o = (py * ground.width + px) * 4;
      return [ground.data[o], ground.data[o + 1], ground.data[o + 2]];
    };
    let fringeDiff = 0;
    for (let y = 8; y <= 19; y += 1) {
      const edge = gAt(6.82, y + 0.5);
      const far = gAt(3.5, y + 0.5);
      if (Math.abs(edge[0] - far[0]) + Math.abs(edge[1] - far[1]) + Math.abs(edge[2] - far[2]) > 14) fringeDiff += 1;
    }
    expect(fringeDiff).toBeGreaterThan(4);
    // Finished farm plots block all tree/bush candidates on every owned tile,
    // including outer plot corners next to roads.
    const trade = createScenario('age-of-trade');
    const tradeClearing = buildClearingIndex(trade);
    const farm = trade.buildings.find((b: any) => b.type === 'farm' && b.complete && !b.ruined);
    expect(farm).toBeTruthy();
    const tiles = farmPlotTiles(trade, farm);
    expect(tiles.length).toBeGreaterThan(3);
    for (const tile of tiles) {
      expect(clearingAt(trade, tradeClearing, tile.tx + 0.5, tile.ty + 0.5)).toBeGreaterThan(0.95);
      expect(treeCandidatesForTile(trade, tile.tx, tile.ty, tradeClearing, 0)).toEqual([]);
    }
  });

  test('farm parcels vary direction and crops by season while keeping allowed tiles and states', () => {
    const world = phase3World(96);
    const rots = new Set<number>();
    const crops = new Set<number>();
    const tones = new Set<number>();
    for (let y = 0; y < 48; y += 1) {
      for (let x = 0; x < 48; x += 1) {
        const style = farmTileStyle(world, x, y);
        expect(style).toEqual(farmTileStyle(world, x, y));
        rots.add(style.rot);
        crops.add(style.crop);
        tones.add(style.tone);
        expect(style.variation).toBeGreaterThanOrEqual(0);
        expect(style.variation).toBeLessThan(1);
      }
    }
    expect(rots.size).toBeGreaterThanOrEqual(3);
    expect(crops.size).toBeGreaterThanOrEqual(3);
    expect(tones.size).toBeGreaterThanOrEqual(2);
    // Adjacent tiles frequently share a parcel (coherent fields, not per-tile noise).
    let shared = 0;
    for (let y = 0; y < 40; y += 1) {
      for (let x = 0; x < 40; x += 1) {
        const a = farmTileStyle(world, x, y);
        const b = farmTileStyle(world, x + 1, y);
        if (a.rot === b.rot && a.crop === b.crop && a.tone === b.tone) shared += 1;
      }
    }
    expect(shared).toBeGreaterThan(300);
    // Seasonal and crop palettes are complete, distinct and shared with far overlays.
    expect(FARM_PALETTES.length).toBe(4);
    for (const season of FARM_PALETTES) {
      expect(season.length).toBe(4);
      for (const pal of season) {
        expect(pal.soil.length).toBe(3);
        expect(pal.crest.length).toBe(3);
        expect(pal.tip.length).toBe(3);
        expect(pal.freq).toBeGreaterThan(3);
        expect(pal.coverage).toBeGreaterThan(0.2);
      }
    }
    const springWheat = farmCropPalette(0, 0);
    const autumnWheat = farmCropPalette(0, 2);
    const winterWheat = farmCropPalette(0, 3);
    expect(autumnWheat).toBe(FARM_PALETTES[2][0]);
    expect(autumnWheat.crest[0]).toBeGreaterThan(springWheat.crest[0]);
    expect(autumnWheat.crest[1]).toBeLessThan(springWheat.crest[1]);
    const spread = (c: number[]) => Math.max(...c) - Math.min(...c);
    expect(spread(winterWheat.crest)).toBeLessThan(spread(springWheat.crest));
    // Ground fields keep the real farm ownership and distinguish complete,
    // under-construction and ruined farms without changing farmPlotTiles.
    const trade = createScenario('age-of-trade');
    const farm = trade.buildings.find((b: any) => b.type === 'farm' && b.complete && !b.ruined);
    const owned = farmPlotTiles(trade, farm);
    const center = owned.find((t: any) => t.tx === farm.x && t.ty === farm.y) || owned[0];
    const fieldsFor = (building: any) => {
      const F = computeGroundFields(trade, center.tx - 2, center.ty - 2, 5, 5, 2, 0);
      const o = (center.ty - F.oy) * F.w + (center.tx - F.ox);
      return { farm: F.farm[o], rot: F.farmRot[o], crop: F.farmCrop[o] };
    };
    const complete = fieldsFor(farm);
    expect(complete.farm).toBeGreaterThan(0.6);
    expect(complete.rot).toBe(farmTileStyle(trade, center.tx, center.ty).rot);
    const originalComplete = farm.complete;
    const originalRuined = farm.ruined;
    farm.complete = false;
    farm.progress = 9;
    expect(fieldsFor(farm).farm).toBe(0);
    expect(farmPlotTiles(trade, farm)).toEqual([]);
    farm.complete = true;
    farm.ruined = true;
    expect(fieldsFor(farm).farm).toBe(0);
    expect(farmPlotTiles(trade, farm)).toEqual([]);
    farm.complete = originalComplete;
    farm.ruined = originalRuined;
    // Cache validity covers the wider offshore distance field used by chalk/coast paints.
    expect(GROUND_FIELD_HALO).toBe(2);
    expect(CHUNK_SIGNATURE_MARGIN).toBeGreaterThanOrEqual(GROUND_FIELD_HALO + 4);
  });

  test('farm completion, ruin and neighbouring parcels share layout and refresh clearing', () => {
    const trade = createScenario('age-of-trade');
    runTicks(trade, 800);
    const layout = activeFarmLayout(trade);
    const size = trade.size;
    // Neighbouring tiles owned by farms #265 and #300 share crop/direction/tone,
    // so both the shared classifier and near ground fields treat them as one
    // parcel (no outer headland at the ownership seam).
    const tileA = layout.tiles.get(50 * size + 9);
    const tileB = layout.tiles.get(50 * size + 10);
    expect(tileA && tileB).toBeTruthy();
    expect(tileA.ownerId).toBe(265);
    expect(tileB.ownerId).toBe(300);
    expect([tileA.rot, tileA.crop, tileA.tone]).toEqual([tileB.rot, tileB.crop, tileB.tone]);
    expect(farmSideKind(trade, layout, tileA, 10, 50)).toBe(FARM_SIDE_SAME);
    expect(farmSideKind(trade, layout, tileB, 9, 50)).toBe(FARM_SIDE_SAME);
    const F = computeGroundFields(trade, 5, 46, 10, 10, 2, 0);
    const idxA = (50 - F.oy) * F.w + (9 - F.ox);
    const idxB = (50 - F.oy) * F.w + (10 - F.ox);
    expect(F.farm[idxA]).toBeGreaterThan(0.6);
    expect(F.farm[idxB]).toBeGreaterThan(0.6);
    // Across the #265/#300 seam both sides are the same parcel; (8,50) and
    // (7,50) belong to #265 with different styles, so both sides are a parcel
    // boundary.
    expect(F.farmSides[idxA] & 3).toBe(FARM_SIDE_SAME);
    expect((F.farmSides[idxA] >> 2) & 3).toBe(FARM_SIDE_SAME);
    expect(F.farmSides[idxB] & 3).toBe(FARM_SIDE_SAME);
    const idxW = (50 - F.oy) * F.w + (8 - F.ox);
    const idxP = (50 - F.oy) * F.w + (7 - F.ox);
    expect(F.farmSides[idxW] & 3).toBe(FARM_SIDE_PARCEL);
    expect((F.farmSides[idxP] >> 2) & 3).toBe(FARM_SIDE_PARCEL);
    // Every near-ground farm border bit in this region matches the shared
    // classifier consumed by the far overlay (same / parcel / road / outside).
    for (let gy = 0; gy < F.h; gy += 1) {
      for (let gx = 0; gx < F.w; gx += 1) {
        const o = gy * F.w + gx;
        if (F.farm[o] <= 0.1) continue;
        const tx = F.ox + gx;
        const ty = F.oy + gy;
        const tile = layout.tiles.get(ty * size + tx);
        expect(tile).toBeTruthy();
        const expected = farmSideKind(trade, layout, tile, tx - 1, ty)
          | (farmSideKind(trade, layout, tile, tx + 1, ty) << 2)
          | (farmSideKind(trade, layout, tile, tx, ty - 1) << 4)
          | (farmSideKind(trade, layout, tile, tx, ty + 1) << 6);
        expect(F.farmSides[o]).toBe(expected);
      }
    }
    // Different-style neighbouring farms (281/334 at (38,55)/(39,55)) get a
    // parcel boundary from both sides.
    const tileC = layout.tiles.get(55 * size + 38);
    const tileD = layout.tiles.get(55 * size + 39);
    expect(tileC && tileD).toBeTruthy();
    expect(farmSideKind(trade, layout, tileC, 39, 55)).toBe(FARM_SIDE_PARCEL);
    expect(farmSideKind(trade, layout, tileD, 38, 55)).toBe(FARM_SIDE_PARCEL);

    // Completion/ruin/removal changes the renderer farm-state signature even
    // without bumping simulation revisions, and the shared layout/clearing
    // cache follows immediately.
    const sigInitial = farmStateSignature(trade);
    const farm = trade.buildings.find((b: any) => b.id === 265);
    expect(farm).toBeTruthy();
    const revBefore = trade.revision.structures;
    farm.ruined = true;
    farm.complete = false;
    expect(trade.revision.structures).toBe(revBefore);
    const sigRuined = farmStateSignature(trade);
    expect(sigRuined).not.toBe(sigInitial);
    const ruinedLayout = activeFarmLayout(trade);
    expect(ruinedLayout.key).toBe(sigRuined);
    expect(ruinedLayout.byBuilding.get(265) || []).toEqual([]);
    expect(ruinedLayout.tiles.has(50 * size + 7)).toBe(false);
    const ruinedClearing = buildClearingIndex(trade, ruinedLayout);
    expect(ruinedClearing[50 * size + 7]).toBeLessThan(0.95);
    trade.buildings = trade.buildings.filter((b: any) => b.id !== 265);
    expect(farmStateSignature(trade)).not.toBe(sigRuined);

    // Real tick progression: at tick 159 farm #265 owns 9 plots and no tree,
    // sapling or shrub candidate may anchor in any of them.
    const progressed = createScenario('age-of-trade');
    runTicks(progressed, 159);
    const progressedLayout = activeFarmLayout(progressed);
    const clearing = buildClearingIndex(progressed, progressedLayout);
    const plots = progressedLayout.byBuilding.get(265) || [];
    expect(plots.length).toBe(9);
    for (const tile of plots) {
      expect(clearing[tile.index]).toBe(1);
      expect(treeCandidatesForTile(progressed, tile.tx, tile.ty, clearing, 0, true, progressedLayout)).toEqual([]);
    }
    // Outside the plots the surrounding forest still grows normal candidates.
    let outside = 0;
    for (let ty = 47; ty <= 55; ty += 1) {
      for (let tx = 5; tx <= 13; tx += 1) {
        if (plots.some((t: any) => t.tx === tx && t.ty === ty)) continue;
        outside += treeCandidatesForTile(progressed, tx, ty, clearing, 0, true, progressedLayout).length;
      }
    }
    expect(outside).toBeGreaterThan(0);
  });

  test('ground pipelines never mutate simulation state and stay inside the cache budget', () => {
    const world = dawnrest();
    const before = arrayChecksum(world, ['terrain', 'elevation', 'moisture', 'fertility', 'vegetation', 'roads', 'owner', 'claim']);
    const season = 1;
    paintGroundImageData(world, { x0: 20, y0: 100, tilesW: 4, tilesH: 4, scale: 8, season, detail: true });
    const clearing = buildClearingIndex(world);
    treeCandidatesForTile(world, 25, 102, clearing, season);
    mountainFeatures(world);
    computeGroundFields(world, 20, 100, 4, 4, 2, season);
    const after = arrayChecksum(world, ['terrain', 'elevation', 'moisture', 'fertility', 'vegetation', 'roads', 'owner', 'claim']);
    expect(after).toBe(before);

    expect(GROUND_SCALE).toBe(32);
    expect(CHUNK_TILES).toBe(8);
    expect(CHUNK_PIXELS).toBe(256);
    expect(CHUNK_BYTES).toBe(256 * 256 * 4);
    expect(MAX_CHUNKS).toBe(Math.max(8, Math.floor(CHUNK_CACHE_BYTES / CHUNK_BYTES)));
    expect(MAX_CHUNKS * CHUNK_BYTES).toBeLessThanOrEqual(CHUNK_CACHE_BYTES);
    expect(farMapScale(128)).toBeGreaterThanOrEqual(8);
    expect(farMapScale(256)).toBeGreaterThanOrEqual(5);
  });
});

describe('Pocket Civilization waterways and road network (06)', () => {
  function emptyWorld(size: number): World {
    const count = size * size;
    const terrain = new Uint8Array(count).fill(TERRAIN.GRASS);
    const elevation = new Uint8Array(count).fill(130);
    const moisture = new Uint8Array(count).fill(120);
    const fertility = new Uint8Array(count).fill(60);
    const temperature = new Uint8Array(count).fill(140);
    const vegetation = new Uint8Array(count).fill(80);
    const roads = new Uint8Array(count);
    const owner = new Uint32Array(count);
    const claim = new Uint32Array(count);
    const ore = new Uint8Array(count).fill(80);
    return {
      size, seed: 12345, seedText: 'test', tick: 0, terrain, elevation, moisture, fertility, temperature,
      vegetation, roads, owner, claim, ore, revision: { terrain: 1, vegetation: 1, structures: 1, borders: 1 },
      buildings: [], settlements: [], kingdoms: [], humans: [], animals: [], fires: [], effects: [],
      undoStack: [], rngState: 1,
    };
  }

  test('roads join adjacent tiles for straight, corner and crossing shapes without row wrap', () => {
    const world = emptyWorld(8);
    const setRoad = (x: number, y: number) => { world.roads[y * 8 + x] = 1; };
    // straight: (0,0)-(1,0)-(2,0)
    setRoad(0, 0); setRoad(1, 0); setRoad(2, 0);
    // corner at (2,0)-(2,1)
    setRoad(2, 1);
    // crossing centre at (5,4) with four arms
    setRoad(5, 4); setRoad(4, 4); setRoad(6, 4); setRoad(5, 3); setRoad(5, 5);
    // edge road on the rightmost column must never link to the next row
    setRoad(7, 2); setRoad(0, 3);
    const net = collectRoadNetwork(world, 0, 0, 7, 7);
    expect(net.nodes.length).toBe(11);
    expect(net.segments.length).toBe(7);
    const at = (x: number, y: number) => net.segments.filter((s: any) =>
      (s.x1 === x + 0.5 && s.y1 === y + 0.5) || (s.x2 === x + 0.5 && s.y2 === y + 0.5));
    expect(at(1, 0).length).toBe(2);
    expect(at(2, 0).length).toBe(2); // corner shares one horizontal + one vertical
    expect(at(5, 4).length).toBe(4); // crossing
    expect(at(7, 2).length).toBe(0);
    expect(at(0, 3).length).toBe(0);
    // No segment spans the row boundary or leaves the map.
    for (const s of net.segments) {
      expect(Math.max(s.x1, s.x2)).toBeLessThanOrEqual(7.5);
      expect(Math.max(s.y1, s.y2)).toBeLessThanOrEqual(7.5);
      expect(s.horizontal ? s.y1 === s.y2 : s.x1 === s.x2).toBe(true);
      expect(Math.abs(s.x2 - s.x1) + Math.abs(s.y2 - s.y1)).toBeCloseTo(1, 5);
    }
  });

  test('a river painted across a chunk seam stays continuous and the right map edge does not wrap', () => {
    const world = createScenario('first-civilization');
    runTicks(world, 34);
    // Paint a horizontal river across the x=24 chunk boundary (chunks are 8 tiles).
    for (let x = 19; x <= 29; x += 1) {
      const i = 110 * world.size + x;
      world.terrain[i] = TERRAIN.RIVER;
      world.vegetation[i] = 0;
      world.fertility[i] = 0;
    }
    const scale = 16;
    const left = paintGroundImageData(world, { x0: 16, y0: 106, tilesW: 8, tilesH: 8, scale, season: 0, detail: true });
    const right = paintGroundImageData(world, { x0: 24, y0: 106, tilesW: 8, tilesH: 8, scale, season: 0, detail: true });
    const row = Math.floor((110.5 - 106) * scale);
    const colL = left.width - 1;
    const oL = (row * left.width + colL) * 4;
    const oR = (row * right.width) * 4;
    // Both sides of the seam are water-coloured (blue/green dominant over red).
    expect(left.data[oL + 2]).toBeGreaterThan(left.data[oL] + 15);
    expect(right.data[oR + 2]).toBeGreaterThan(right.data[oR] + 15);
    // Neighbouring columns across the seam are continuous, not a different biome.
    expect(Math.abs(left.data[oL] - right.data[oR])).toBeLessThan(28);
    expect(Math.abs(left.data[oL + 1] - right.data[oR + 1])).toBeLessThan(28);
    // Away from the river the same seam row is land (green over blue).
    const landRow = Math.floor((108.5 - 106) * scale);
    const oLL = (landRow * left.width + colL) * 4;
    const oRR = (landRow * right.width) * 4;
    expect(left.data[oLL + 1]).toBeGreaterThanOrEqual(left.data[oLL + 2] - 6);
    expect(right.data[oRR + 1]).toBeGreaterThanOrEqual(right.data[oRR + 2] - 6);
    expect(Math.abs(left.data[oLL] - right.data[oRR])).toBeLessThan(34);

    // Right-edge tile on row 1 must not borrow colour from row 2's left edge.
    const mini = emptyWorld(4);
    for (let i = 0; i < 16; i += 1) {
      mini.terrain[i] = TERRAIN.DEEP_OCEAN;
      mini.elevation[i] = 40;
    }
    mini.terrain[3] = TERRAIN.GRASS; // rightmost tile of row 0
    mini.elevation[3] = 130;
    mini.moisture[3] = 140;
    mini.fertility[3] = 80;
    const tile = paintGroundImageData(mini, { x0: 3, y0: 0, tilesW: 1, tilesH: 1, scale: 8, season: 0, detail: true });
    const center = (4 * 8 + 4) * 4;
    expect(tile.data[center + 1]).toBeGreaterThan(tile.data[center + 2]);
  });
});

describe('Pocket Civilization settlement growth (07)', () => {
  type World = any;

  function gridWorld(size: number, terrainCode = TERRAIN.GRASS): World {
    const count = size * size;
    return {
      size, seed: 77, seedText: 'growth', tick: 0,
      terrain: new Uint8Array(count).fill(terrainCode),
      elevation: new Uint8Array(count).fill(130),
      moisture: new Uint8Array(count).fill(120),
      fertility: new Uint8Array(count).fill(60),
      temperature: new Uint8Array(count).fill(140),
      vegetation: new Uint8Array(count).fill(80),
      roads: new Uint8Array(count),
      owner: new Uint32Array(count),
      claim: new Uint32Array(count),
      ore: new Uint8Array(count).fill(80),
      buildings: [], settlements: [], kingdoms: [], humans: [], animals: [],
      // never mutated by the pure settlement layout helpers
      revision: { terrain: 1, vegetation: 1, structures: 1, borders: 1 },
    };
  }

  test('stage and capital are applied independently from actual settlement fields', () => {
    const base = { id: 9, x: 16.5, y: 16.5, name: 'Test', stage: 0, kingdomId: 0, capital: false, alive: true };
    const s0 = settlementStyle(base);
    const s1 = settlementStyle({ ...base, stage: 1 });
    const s2 = settlementStyle({ ...base, stage: 2 });
    const s4 = settlementStyle({ ...base, stage: 4 });
    const s5 = settlementStyle({ ...base, stage: 5 });
    const cap0 = settlementStyle({ ...base, stage: 0, capital: true });
    const cap3 = settlementStyle({ ...base, stage: 3, capital: true });
    expect([s0.wall, s1.wall, s2.wall, s4.wall, s5.wall]).toEqual([0, 1, 2, 4, 5]);
    expect(s0.wallR).toBe(0);
    expect(s1.wallR).toBeLessThan(s2.wallR);
    expect(s2.wallR).toBeLessThan(s4.wallR);
    expect(s4.wallR).toBeLessThan(s5.wallR);
    expect(s1.banners).toBeLessThan(s5.banners);
    // Capital adds crest, gold trim, extra banners and a slightly larger ring even at stage 0.
    expect(cap0.capital).toBe(true);
    expect(cap0.crest).toBe(true);
    expect(s0.crest).toBe(false);
    expect(cap0.gold).toBe(true);
    expect(cap0.banners).toBe(s0.banners + 1);
    // Stage 3 capital gets grand paving; non-capital town stays cobble.
    expect(cap3.paving).toBe('grand');
    expect(settlementStyle({ ...base, stage: 3 }).paving).toBe('cobble');
    expect(wallMaterial(s0)).toBe('none');
    expect(wallMaterial(s1)).toBe('fence');
    expect(wallMaterial({ wall: 2 })).toBe('palisade');
    expect(wallMaterial(s4)).toBe('stone');
    expect(wallMaterial(s5)).toBe('grandStone');
    expect(plazaPolygon(base, s5).length).toBe(16);
  });

  test('gates follow real roads and walls stay on land, never crossing water', () => {
    const world = gridWorld(40);
    const settlement = { id: 5, x: 20.5, y: 20.5, stage: 4, capital: false, alive: true };
    // Roads leaving east and west plus one north.
    for (let x = 22; x < 27; x += 1) world.roads[20 * 40 + x] = 1;
    for (let x = 15; x < 19; x += 1) world.roads[20 * 40 + x] = 1;
    for (let y = 15; y < 18; y += 1) world.roads[y * 40 + 20] = 1;
    const style = settlementStyle(settlement);
    const gates = gateAngles(world, settlement, style);
    expect(gates.length).toBe(style.roads);
    const hasNear = (angle: number) => gates.some((g: number) => Math.abs(Math.atan2(Math.sin(g - angle), Math.cos(g - angle))) < 0.35);
    expect(hasNear(0)).toBe(true); // east road
    expect(hasNear(Math.PI)).toBe(true); // west road
    expect(hasNear(-Math.PI / 2)).toBe(true); // north road
    const layout = wallLayout(world, settlement, style, gates);
    expect(layout.arcs.length).toBeGreaterThan(0);
    expect(layout.towers.length).toBeGreaterThan(0);
    for (const arc of layout.arcs) {
      for (const p of arc.points) {
        expect(isLandCode(world.terrain[Math.floor(p.y) * 40 + Math.floor(p.x)])).toBe(true);
      }
    }
    expect(layout.banners.length).toBeGreaterThan(0);
    for (const b of layout.banners) {
      expect(isLandCode(world.terrain[Math.floor(b.y) * 40 + Math.floor(b.x)])).toBe(true);
    }
    // Carve a river through the western wall: no arc/tower/banner may sit in water.
    for (let y = 12; y < 30; y += 1) {
      for (let x = 16; x <= 18; x += 1) world.terrain[y * 40 + x] = TERRAIN.RIVER;
    }
    const coastal = wallLayout(world, settlement, style, gates);
    for (const arc of coastal.arcs) {
      for (const p of arc.points) {
        const code = world.terrain[Math.floor(p.y) * 40 + Math.floor(p.x)];
        expect(isWaterCode(code)).toBe(false);
      }
    }
    for (const t of coastal.towers) {
      expect(isWaterCode(world.terrain[Math.floor(t.y) * 40 + Math.floor(t.x)])).toBe(false);
    }
    for (const b of coastal.banners) {
      expect(isWaterCode(world.terrain[Math.floor(b.y) * 40 + Math.floor(b.x)])).toBe(false);
    }
  });

  test('gates align with a single east/west/north/south road and share the avenue endpoint', () => {
    const size = 16;
    const count = size * size;
    const makeWorld = () => ({
      size, seed: 7, seedText: 'gates',
      terrain: new Uint8Array(count).fill(TERRAIN.GRASS),
      elevation: new Uint8Array(count).fill(130),
      roads: new Uint8Array(count),
      buildings: [], settlements: [], kingdoms: [],
    });
    const settlement = { id: 1, x: 8.5, y: 8.5, stage: 1, capital: false, alive: true };
    const norm = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
    const cases: Array<[string, number, number, number]> = [
      ['east', 10, 8, 0],
      ['west', 6, 8, Math.PI],
      ['north', 8, 6, -Math.PI / 2],
      ['south', 8, 10, Math.PI / 2],
    ];
    for (const [name, rx, ry, expected] of cases) {
      const world = makeWorld();
      world.roads[ry * size + rx] = 1;
      const style = settlementStyle(settlement);
      const gates = gateAngles(world, settlement as any, style);
      expect(gates.length).toBe(style.roads);
      let nearest = gates[0];
      for (const g of gates) if (Math.abs(norm(g - expected)) < Math.abs(norm(nearest - expected))) nearest = g;
      expect(Math.abs(norm(nearest - expected))).toBeLessThan(0.19);
      const layout = wallLayout(world, settlement as any, style, gates);
      const gateHalf = Math.min(0.42, 0.34 / Math.max(1, style.wallR));
      for (const arc of layout.arcs) {
        for (const p of arc.points) {
          const diff = Math.abs(norm(p.angle - nearest));
          expect(diff).toBeGreaterThanOrEqual(gateHalf - 1e-6);
          expect(isWaterCode(world.terrain[Math.floor(p.y) * size + Math.floor(p.x)])).toBe(false);
        }
      }
      const end = gateEndpoint(settlement as any, style, nearest);
      const r = wallRadiusAt(settlement as any, style, nearest) + 0.32;
      expect(end.x).toBeCloseTo(settlement.x + Math.cos(nearest) * r, 6);
      expect(end.y).toBeCloseTo(settlement.y + Math.sin(nearest) * r, 6);
      const wp = wallPointAt(settlement as any, style, nearest);
      expect(Math.hypot(wp.x - settlement.x, wp.y - settlement.y)).toBeCloseTo(wallRadiusAt(settlement as any, style, nearest), 6);
      // The avenue endpoint points out along the same gate bearing as the road.
      expect(Math.abs(norm(Math.atan2(end.y - settlement.y, end.x - settlement.x) - expected))).toBeLessThan(0.19);
      expect(name.length).toBeGreaterThan(0);
    }
    // Organic wall outline is not a perfect compass circle.
    const style = settlementStyle(settlement);
    const radii = [0, 0.6, 1.4, 2.2, 3.1].map((a) => wallRadiusAt(settlement as any, style, a));
    expect(Math.max(...radii) - Math.min(...radii)).toBeGreaterThan(0.04);
  });

  test('all 14 building types exist and every era is distinct for the same house id', () => {
    expect(BUILDING_TYPES.length).toBe(14);
    expect(eraGroupFor(0)).toBe(0);
    expect(eraGroupFor(1)).toBe(0);
    expect(eraGroupFor(2)).toBe(1);
    expect(eraGroupFor(3)).toBe(1);
    expect(eraGroupFor(4)).toBe(2);
    expect(eraGroupFor(5)).toBe(2);
    const early = eraStyleFor('house', 0, 1);
    const middle = eraStyleFor('house', 2, 1);
    const late = eraStyleFor('house', 5, 1);
    expect(early.roofRgb).not.toEqual(middle.roofRgb);
    expect(middle.roofRgb).not.toEqual(late.roofRgb);
    expect(late.metal).toBe(true);
    expect(eraStyleFor('market', 4, 1).roofRgb).not.toEqual(eraStyleFor('market', 4, 2).roofRgb);
    expect(eraStyleFor('market', 4, 1).finish).not.toBe(eraStyleFor('market', 4, 2).finish);
    expect(eraStyleFor('farm', 4, 1).roofAlpha).toBe(0);
    // Within each material pair the roof finish, window count and chimney
    // count advance with the era for the same building id.
    expect([0, 1, 2, 3, 4, 5].map((e) => eraStyleFor('house', e, 1).windows)).toEqual([1, 2, 2, 3, 3, 4]);
    expect([0, 1, 2, 3, 4, 5].map((e) => eraStyleFor('house', e, 1).chimneys)).toEqual([0, 1, 1, 2, 1, 2]);
    for (const [a, b] of [[0, 1], [2, 3], [4, 5]]) {
      expect(eraStyleFor('house', a, 1).roofRgb).not.toEqual(eraStyleFor('house', b, 1).roofRgb);
      expect(eraStyleFor('house', a, 1).windows).not.toBe(eraStyleFor('house', b, 1).windows);
      expect(eraStyleFor('house', a, 1).chimneys).not.toBe(eraStyleFor('house', b, 1).chimneys);
    }
    // Same id across all six eras yields six different house shells/styles.
    for (const id of [1, 2, 7]) {
      const variants = [0, 1, 2, 3, 4, 5].map((e) => buildingVariant('house', e, id));
      expect(new Set(variants).size).toBe(6);
      expect(variants[5]).toBe('house_brick');
      const styles = [0, 1, 2, 3, 4, 5].map((e) => {
        const st = eraStyleFor('house', e, id);
        return `${st.roofRgb.join(',')}|${st.windows}|${st.chimneys}`;
      });
      expect(new Set(styles).size).toBe(6);
    }
    for (const type of BUILDING_TYPES) {
      for (const era of [0, 1, 2, 3, 4, 5]) {
        // house uses its era-specific atlas variants; others share the atlas
        // sprite and receive the era finish at draw time.
        const sprite = buildingVariant(type, era, 7);
        expect(spriteEntry('village', sprite)).toBeTruthy();
        expect(eraStyleFor(type, era, 7).windows).toBeGreaterThanOrEqual(1);
      }
    }
    const emblem = kingdomEmblem({ color: '#c8873c', banner: { pattern: 3, symbol: 5 }, active: true });
    expect(emblem.color).toBe('#c8873c');
    expect(emblem.pattern).toBe(3);
    expect(emblem.symbol).toBe(5);
    const neutral = kingdomEmblem(null);
    expect(neutral.active).toBe(false);
    expect(neutral.color).toMatch(/^#/);
  });
});

describe('Pocket Civilization map labels, motion and harbors (08–09)', () => {
  test('labels follow selected → capital → population priority and avoid collisions/panels', () => {
    const candidates = [
      { id: 1, x: 100, y: 150, w: 70, h: 20, subH: 14, subW: 34, rank: 2, population: 10, capital: false, gapUp: 15, gapDown: 8, gapSide: 16 },
      { id: 2, x: 104, y: 156, w: 88, h: 20, subH: 14, subW: 36, rank: 2, population: 140, capital: false, gapUp: 15, gapDown: 8, gapSide: 16 },
      { id: 3, x: 108, y: 160, w: 84, h: 20, subH: 14, subW: 30, rank: 0, population: 5, capital: false, gapUp: 15, gapDown: 8, gapSide: 16 },
      { id: 4, x: 110, y: 170, w: 94, h: 20, subH: 14, subW: 40, rank: 1, population: 40, capital: true, gapUp: 15, gapDown: 8, gapSide: 16 },
      { id: 5, x: 120, y: 190, w: 78, h: 20, subH: 14, subW: 30, rank: 2, population: 90, capital: false, gapUp: 15, gapDown: 8, gapSide: 16 },
    ];
    const order = labelPriorityOrder(candidates).map((c: any) => c.id);
    expect(order[0]).toBe(3); // selected target first
    expect(order[1]).toBe(4); // capital next
    expect(order.slice(2, 4)).toEqual([2, 5]); // then largest populations
    const viewport = { width: 390, height: 844, top: 100, bottom: 220, margin: 5, pad: 3 };
    const placed = layoutMapLabels(candidates, viewport);
    expect(placed.length).toBeGreaterThan(0);
    expect(placed[0].id).toBe(3);
    expect(placed.some((p: any) => p.id === 4)).toBe(true);
    // No overlaps and all boxes strictly inside the safe map area.
    for (let i = 0; i < placed.length; i += 1) {
      const a = placed[i];
      expect(a.x).toBeGreaterThanOrEqual(5);
      expect(a.y).toBeGreaterThanOrEqual(105);
      expect(a.x + a.w).toBeLessThanOrEqual(385);
      expect(a.y + a.h).toBeLessThanOrEqual(844 - 220 - 5);
      for (let j = i + 1; j < placed.length; j += 1) {
        expect(rectsOverlap(a, placed[j], 3)).toBe(false);
      }
    }
    // Labels inside the top/bottom panel bands are rejected outright.
    const blocked = layoutMapLabels([
      { id: 9, x: 50, y: 30, w: 70, h: 20, subH: 0, subW: 0, rank: 1, population: 5, capital: true, gapUp: 15, gapDown: 8, gapSide: 16 },
    ], { width: 200, height: 400, top: 100, bottom: 100, margin: 5 });
    expect(blocked.length).toBe(0);
    // When space is too cramped and every fallback collides, non-selected labels are omitted.
    const cramped = [];
    for (let k = 0; k < 10; k += 1) {
      cramped.push({ id: k, x: 100 + k, y: 200, w: 160, h: 20, subH: 12, subW: 40, rank: k === 0 ? 0 : 2, population: 10, capital: false, gapUp: 15, gapDown: 8, gapSide: 10 });
    }
    const fitted = layoutMapLabels(cramped, { width: 260, height: 320, top: 0, bottom: 0, margin: 5 });
    expect(fitted.length).toBeGreaterThan(0);
    expect(fitted.length).toBeLessThan(10);
    expect(fitted[0].id).toBe(0);
    expect(labelPlacements(candidates[0]).length).toBeGreaterThanOrEqual(6);
    const base = { id: 1, x: 20, y: 120, w: 80, h: 20, titleW: 70, titleH: 20, anchorX: 160, anchorY: 140 };
    expect(labelConnector({ ...base, placement: 'above' })).toEqual({ x1: 80, y1: 140, x2: 160, y2: 140 });
    expect(labelConnector({ ...base, placement: 'above-far' })).toEqual({ x1: 80, y1: 140, x2: 160, y2: 140 });
    expect(labelConnector({ ...base, placement: 'below' })).toEqual({ x1: 80, y1: 120, x2: 160, y2: 140 });
    expect(labelConnector({ ...base, placement: 'right' })).toEqual({ x1: 20, y1: 130, x2: 160, y2: 140 });
    expect(labelConnector({ ...base, placement: 'left' })).toEqual({ x1: 90, y1: 130, x2: 160, y2: 140 });
    // Too close: no connector is emitted.
    expect(labelConnector({ ...base, placement: 'above', anchorX: 80, anchorY: 144 })).toBeNull();
    // Layout output carries the fields the renderer forwards into labelConnector.
    const placedRound2 = layoutMapLabels([
      { id: 1, x: 154, y: 150, w: 70, h: 20, subH: 0, subW: 0, rank: 1, population: 5, capital: true, gapUp: 20, gapDown: 8, gapSide: 16 },
      { id: 2, x: 156, y: 152, w: 70, h: 20, subH: 0, subW: 0, rank: 2, population: 4, capital: false, gapUp: 20, gapDown: 8, gapSide: 16 },
    ], { width: 390, height: 844, top: 0, bottom: 0, margin: 5, pad: 3 });
    const moved = placedRound2.find((p: any) => p.placement !== 'above');
    expect(moved).toBeTruthy();
    const line = labelConnector({ ...moved, anchorY: moved.anchorY - 10 });
    expect(line).toBeTruthy();
    expect(line!.x2).toBe(moved.anchorX);
    expect(line!.y2).toBe(moved.anchorY - 10);
  });

  test('stride advances only with real displacement; working and carrying poses follow occupation', () => {
    // Stationary frames keep the phase frozen (no marching in place / foot sliding).
    let state = advanceStrider(null, 10, 10, 1);
    expect(state.moving).toBe(false);
    expect(state.phase).toBe(0);
    for (let t = 2; t <= 6; t += 1) state = advanceStrider(state, 10, 10, t);
    expect(state.phase).toBe(0);
    expect(state.moving).toBe(false);
    // Distance between consecutive ticks advances phase proportionally.
    const d = 0.14;
    state = advanceStrider(state, 10 + d, 10, 7);
    expect(state.moving).toBe(true);
    expect(state.phase).toBeCloseTo((d / STRIDE_PERIOD_TILES) * Math.PI * 2, 5);
    expect(state.facing).toBe(1);
    const afterFirst = state.phase;
    // Same tick, repeated renders: pose, direction and walking flag persist.
    const heldA = advanceStrider(state, 10 + d, 10, 7);
    const heldB = advanceStrider(heldA, 10 + d, 10, 7);
    expect(heldB).toBe(heldA);
    expect(heldB.moving).toBe(true);
    expect(heldB.phase).toBe(afterFirst);
    // Next stationary tick clears the stride while keeping the phase.
    state = advanceStrider(heldB, 10 + d, 10, 8);
    expect(state.phase).toBe(afterFirst);
    expect(state.moving).toBe(false);
    // Walking left flips facing; walking north holds the back view within its tick.
    state = advanceStrider(state, 9.6, 10, 9);
    expect(state.facing).toBe(-1);
    expect(state.back).toBe(false);
    state = advanceStrider(state, 9.6, 9.6, 10);
    expect(state.back).toBe(true);
    expect(state.moving).toBe(true);
    const northHeld = advanceStrider(state, 9.6, 9.6, 10);
    expect(northHeld.moving).toBe(true);
    expect(northHeld.back).toBe(true);
    const northStopped = advanceStrider(northHeld, 9.6, 9.6, 11);
    expect(northStopped.moving).toBe(false);
    expect(northStopped.phase).toBe(northHeld.phase);
    // Split movement equals one big movement of the same total distance.
    let a = advanceStrider(null, 0, 0, 1);
    let b = advanceStrider(null, 0, 0, 1);
    a = advanceStrider(a, 0.25, 0, 2);
    b = advanceStrider(b, 0.1, 0, 2);
    b = advanceStrider(b, 0.25, 0, 3);
    expect(b.phase).toBeCloseTo(a.phase, 5);

    const farmer = { id: 3, occupation: 'farmer', objective: 'farm', state: 'idle', resting: false, inventory: { food: 0, wood: 0, stone: 0, goods: 0 } };
    const workingPose = humanPose(farmer, { moving: false, phase: 0, facing: 1, back: false }, 100, false);
    expect(workingPose.working).toBe(true);
    expect(workingPose.workSwing).not.toBe(0);
    expect(workingPose.step).toBe(0);
    const reduced = humanPose(farmer, { moving: false, phase: 0, facing: 1, back: false }, 100, true);
    expect(reduced.working).toBe(true);
    expect(reduced.workSwing).toBe(0);
    const walkingPose = humanPose(farmer, { moving: true, phase: 1.2, facing: -1, back: false, dirX: -0.1, dirY: 0 }, 100, false);
    expect(walkingPose.moving).toBe(true);
    expect(walkingPose.working).toBe(false);
    expect(walkingPose.facing).toBe(-1);
    expect(walkingPose.step).toBeCloseTo(Math.sin(1.2), 5);
    const childPose = humanPose({ id: 8, occupation: 'child', objective: 'play' }, { moving: true, phase: 2 }, 100, false);
    expect(childPose.moving).toBe(false);
    expect(isWorkingObjective({ objective: 'farm', resting: false })).toBe(true);
    expect(isWorkingObjective({ objective: 'idle', resting: false })).toBe(false);
    expect(isWorkingObjective({ objective: 'farm', resting: true })).toBe(false);
    // Base villagers carry nothing; loaded foragers/traders/builder loads carry.
    expect(isCarrying({ occupation: 'forager', inventory: { food: 0.4, wood: 0, stone: 0, goods: 0 } })).toBe(false);
    expect(isCarrying({ occupation: 'forager', inventory: { food: 2.2, wood: 1, stone: 0, goods: 0 } })).toBe(true);
    expect(isCarrying({ occupation: 'builder', inventory: { food: 0, wood: 9, stone: 0, goods: 0 } })).toBe(true);
    expect(isCarrying({ occupation: 'trader', inventory: {} })).toBe(true);
  });

  test('villager look is resolved from stored id, sex, occupation and kingdom colour', () => {
    const base = { id: 4242, sex: 'f', occupation: 'forager' };
    const free = villagerLook(base, null);
    const same = villagerLook({ ...base }, null);
    expect(villagerLookKey(same)).toBe(villagerLookKey(free));
    expect(same).toEqual(free);
    expect(free.female).toBe(true);
    expect(free.child).toBe(false);
    expect(free.key).toBe(villagerLookKey(free));
    // Legacy 'female' saves resolve to the same look as 'f'.
    expect(villagerLookKey(villagerLook({ ...base, sex: 'female' }, null))).toBe(villagerLookKey(free));
    const male = villagerLook({ ...base, sex: 'm' }, null);
    expect(male.female).toBe(false);
    expect(villagerLookKey(male)).not.toBe(villagerLookKey(free));
    // Same identity keeps skin, hair, pants and build across job and kingdom changes.
    const farmer = villagerLook({ ...base, occupation: 'farmer' }, '#3f6fa0');
    const miner = villagerLook({ ...base, occupation: 'miner' }, '#3f6fa0');
    expect(miner.skin).toBe(farmer.skin);
    expect(miner.hair).toBe(farmer.hair);
    expect(miner.pants).toBe(farmer.pants);
    expect(miner.skinIdx).toBe(free.skinIdx);
    expect(miner.hairIdx).toBe(free.hairIdx);
    expect(miner.pantsIdx).toBe(free.pantsIdx);
    expect(miner.hairStyle).toBe(free.hairStyle);
    expect(miner.occupation).toBe('miner');
    expect(villagerLookKey(miner)).not.toBe(villagerLookKey(farmer));
    expect(miner.headwear).not.toBe(farmer.headwear);
    // Kingdom colour only re-tints the shared garment family.
    const kingdom = villagerLook(base, '#3f6fa0');
    const otherKingdom = villagerLook(base, '#c24e42');
    expect(kingdom.tunic).not.toBe(free.tunic);
    expect(otherKingdom.skin).toBe(kingdom.skin);
    expect(otherKingdom.hair).toBe(kingdom.hair);
    expect(otherKingdom.pants).toBe(kingdom.pants);
    expect(otherKingdom.tunic).not.toBe(kingdom.tunic);
    expect(villagerLookKey(otherKingdom)).not.toBe(villagerLookKey(kingdom));
    // Child build and unknown occupation fallback.
    const child = villagerLook({ id: 4242, sex: 'f', occupation: 'child' }, '#3f6fa0');
    expect(child.child).toBe(true);
    expect(villagerLook({ id: 4242, sex: 'f', occupation: 'child' }, null).tunic).not.toBe(free.tunic);
    expect(villagerLookKey(child)).not.toBe(villagerLookKey(kingdom));
    expect(villagerLook({ id: 7, occupation: 'astronaut' }, null).occupation).toBe('forager');
    // Palette indices stay in range and a small crowd keeps plenty of individual variety.
    const keys = new Set<string>();
    for (let id = 1; id <= 60; id += 1) {
      const look = villagerLook({ id, sex: id % 2 ? 'm' : 'f', occupation: ['forager', 'farmer', 'hunter'][id % 3] }, null);
      expect(look.skinIdx).toBeGreaterThanOrEqual(0);
      expect(look.skinIdx).toBeLessThan(SKIN_TONES.length);
      expect(look.hairIdx).toBeLessThan(HAIR_TONES.length);
      expect(look.pantsIdx).toBeLessThan(PANTS_TONES.length);
      keys.add(villagerLookKey(look));
    }
    expect(keys.size).toBeGreaterThan(30);
    // Unaffiliated tunics vary by id even with the same visible role/palette;
    // the resolved colour must be part of the cache key (#16/#19 collision).
    for (const occupation of ['forager', 'farmer']) {
      const a = villagerLook({ id: 16, sex: 'm', occupation }, null);
      const b = villagerLook({ id: 19, sex: 'm', occupation }, null);
      expect(a.tunic).not.toBe(b.tunic);
      expect(villagerLookKey(a)).not.toBe(villagerLookKey(b));
      expect(villagerLookKey(a).includes(a.tunic)).toBe(true);
    }
    // The key intentionally has no resident id so identical looks share cache frames.
    expect(villagerLookKey({ ...free, id: 99999 })).toBe(villagerLookKey(free));
    expect(villagerLookKey({ ...free, key: undefined, tunic: '#123456' })).not.toBe(villagerLookKey(free));
    // Portrait redraw key covers id, art version and every appearance input.
    const portraitBase = { id: 42, sex: 'f', occupation: 'forager' };
    expect(villagerPortraitKey(portraitBase, null, 1)).toBe(villagerPortraitKey({ ...portraitBase }, null, 1));
    expect(villagerPortraitKey(portraitBase, null, 1)).not.toBe(villagerPortraitKey(portraitBase, null, 2));
    expect(villagerPortraitKey(portraitBase, null, 1)).not.toBe(villagerPortraitKey({ ...portraitBase, id: 43 }, null, 1));
    expect(villagerPortraitKey(portraitBase, null, 1)).not.toBe(villagerPortraitKey({ ...portraitBase, sex: 'm' }, null, 1));
    expect(villagerPortraitKey(portraitBase, null, 1)).not.toBe(villagerPortraitKey({ ...portraitBase, occupation: 'farmer' }, null, 1));
    expect(villagerPortraitKey(portraitBase, '#3f6fa0', 1)).not.toBe(villagerPortraitKey(portraitBase, '#c24e42', 1));
    expect(villagerPortraitKey(portraitBase, '#3f6fa0', 1)).not.toBe(villagerPortraitKey(portraitBase, null, 1));
  });

  test('humanPose links arm counter-swing, load state and work beat to fixed-step ticks', () => {
    const farmer = {
      id: 3, occupation: 'farmer', objective: 'farm', state: 'idle', resting: false,
      inventory: { food: 0, wood: 0, stone: 0, goods: 0 },
    };
    const movingStride = { moving: true, phase: Math.PI / 2, facing: 1, back: false, dirX: 0.1, dirY: 0 };
    const walking = humanPose(farmer, movingStride, 100, false);
    expect(walking.step).toBeCloseTo(1, 5);
    expect(walking.armSwing).toBeCloseTo(-0.085, 5);
    expect(walking.shoulderTilt).toBeCloseTo(0.06, 5);
    expect(walking.loadSway).toBe(0);
    expect(walking.carrying).toBe(false);
    // Opposite phase reverses the arm swing and shoulder tilt.
    const walkingBackHalf = humanPose(farmer, { ...movingStride, phase: -Math.PI / 2 }, 100, false);
    expect(walkingBackHalf.armSwing).toBeCloseTo(0.085, 5);
    expect(walkingBackHalf.shoulderTilt).toBeCloseTo(-0.06, 5);
    const loaded = humanPose(
      { ...farmer, objective: 'idle', inventory: { food: 0, wood: 4, stone: 0, goods: 0 } },
      { ...movingStride, moving: false },
      100,
      false,
    );
    expect(loaded.carrying).toBe(true);
    expect(loaded.moving).toBe(false);
    expect(loaded.step).toBe(0);
    expect(loaded.armSwing).toBe(0);
    expect(loaded.loadSway).toBe(0);
    expect(loaded.working).toBe(false);
    // A loaded walker still rocks shoulders and sways the load at stride extremes.
    const builder = { ...farmer, id: 11, occupation: 'builder', objective: 'deposit', inventory: { food: 0, wood: 5, stone: 0, goods: 0 } };
    const carryPlus = humanPose(builder, { ...movingStride, phase: Math.PI / 2 }, 100, false);
    const carryMinus = humanPose(builder, { ...movingStride, phase: -Math.PI / 2 }, 100, false);
    expect(carryPlus.carrying).toBe(true);
    expect(carryPlus.armSwing).toBeCloseTo(-0.055, 5);
    expect(carryPlus.loadSway).toBeCloseTo(0.08, 5);
    expect(carryPlus.shoulderTilt).toBeCloseTo(0.09, 5);
    expect(carryMinus.armSwing).toBeCloseTo(0.055, 5);
    expect(carryMinus.loadSway).toBeCloseTo(-0.08, 5);
    expect(carryMinus.shoulderTilt).toBeCloseTo(-0.09, 5);
    // Paused tick: repeated calls keep the exact same work pose; the next tick advances it.
    const idleStride = { moving: false, phase: 0, facing: 1, back: false };
    const workA = humanPose(farmer, idleStride, 100, false);
    const workB = humanPose(farmer, idleStride, 100, false);
    expect(workB).toEqual(workA);
    expect(workA.working).toBe(true);
    expect(workA.shoulderTilt).not.toBe(0);
    const workNext = humanPose(farmer, idleStride, 101, false);
    expect(workNext.workSwing).not.toBe(workA.workSwing);
    // Reduced motion removes all swing/tilt while preserving the working state.
    const reduced = humanPose(farmer, idleStride, 100, true);
    expect(reduced.working).toBe(true);
    expect(reduced.armSwing).toBe(0);
    expect(reduced.shoulderTilt).toBe(0);
    expect(reduced.loadSway).toBe(0);
    expect(reduced.workSwing).toBe(0);
    expect(reduced.step).toBe(0);
    const reducedWalking = humanPose(builder, movingStride, 100, true);
    expect(reducedWalking.moving).toBe(true);
    expect(reducedWalking.armSwing).toBe(0);
    expect(reducedWalking.shoulderTilt).toBe(0);
    expect(reducedWalking.loadSway).toBe(0);
    expect(reducedWalking.step).toBe(0);
  });

  test('shared arm rig drives both hands and keeps carrier grips attached to the load', () => {
    const H = 60;
    const rigFor = (occupation, pose) => {
      const shoulderY = -H * 0.645;
      const shoulderW = H * 0.168 * 1.06;
      const upperX = pose.carrying ? H * 0.018 : 0;
      const shoulderLift = pose.shoulderTilt * H * 0.55;
      const nearShoulder = { x: upperX + shoulderW * 0.9, y: shoulderY + H * 0.03 + shoulderLift };
      const farShoulder = { x: upperX - shoulderW * 0.9, y: shoulderY + H * 0.03 - shoulderLift };
      return {
        nearShoulder,
        farShoulder,
        rig: villagerArmRig({ occupation, pose, H, upperX, shoulderY, shoulderW, nearShoulder, farShoulder }),
      };
    };
    const walker = { id: 3, occupation: 'farmer', objective: 'farm', state: 'idle', resting: false, inventory: {} };
    const plus = humanPose(walker, { moving: true, phase: Math.PI / 2, facing: 1, back: false }, 50, false);
    const minus = humanPose(walker, { moving: true, phase: -Math.PI / 2, facing: 1, back: false }, 50, false);
    const walkPlus = rigFor('farmer', plus);
    const walkMinus = rigFor('farmer', minus);
    // Shoulders tilt opposite ways and the free arms counter-swing between extremes.
    expect(walkPlus.nearShoulder.y - walkMinus.nearShoulder.y).toBeGreaterThan(2);
    expect(walkPlus.farShoulder.y - walkMinus.farShoulder.y).toBeLessThan(-2);
    expect(walkPlus.rig.nearHand.x - walkMinus.rig.nearHand.x).toBeLessThan(-2);
    expect(walkPlus.rig.farHand.x - walkMinus.rig.farHand.x).toBeGreaterThan(2);
    expect(walkPlus.rig.packShift).toEqual({ x: 0, y: 0 });

    const builder = { id: 11, occupation: 'builder', objective: 'deposit', state: 'idle', resting: false, inventory: { wood: 5 } };
    const carryPlusPose = humanPose(builder, { moving: true, phase: Math.PI / 2, facing: 1, back: false }, 50, false);
    const carryMinusPose = humanPose(builder, { moving: true, phase: -Math.PI / 2, facing: 1, back: false }, 50, false);
    const carryPlus = rigFor('builder', carryPlusPose).rig;
    const carryMinus = rigFor('builder', carryMinusPose).rig;
    expect(carryPlus.gripsPack).toBe(true);
    expect(carryPlus.hasPackLoad).toBe(true);
    // Both hands and the pack move with the same shift: grip offsets stay fixed.
    expect(carryPlus.packShift.x - carryMinus.packShift.x).toBeGreaterThan(5);
    expect(carryPlus.packShift.y).not.toBe(carryMinus.packShift.y);
    const offset = (hand, shift) => ({ x: +(hand.x - shift.x).toFixed(6), y: +(hand.y - shift.y).toFixed(6) });
    expect(offset(carryPlus.nearHand, carryPlus.packShift)).toEqual(offset(carryMinus.nearHand, carryMinus.packShift));
    expect(offset(carryPlus.farHand, carryPlus.packShift)).toEqual(offset(carryMinus.farHand, carryMinus.packShift));
    expect(carryPlus.nearHand.x - carryMinus.nearHand.x).toBeGreaterThan(5);
    expect(carryPlus.farHand.x - carryMinus.farHand.x).toBeGreaterThan(5);
    // Shoulder rig rocks under the load too.
    const carryPlusRig = rigFor('builder', carryPlusPose);
    const carryMinusRig = rigFor('builder', carryMinusPose);
    expect(carryPlusRig.nearShoulder.y - carryMinusRig.nearShoulder.y).toBeGreaterThan(3);
    expect(carryPlusRig.farShoulder.y - carryMinusRig.farShoulder.y).toBeLessThan(-3);
    // Quantized cache poses are pure, repeatable and consistent with the same formulas.
    const qPlus = quantizeHumanPose(carryPlusPose);
    const qMinus = quantizeHumanPose(carryMinusPose);
    expect(qPlus).toEqual(quantizeHumanPose(carryPlusPose));
    expect(qPlus.step).toBe(1);
    expect(qMinus.step).toBe(-1);
    expect(qPlus.armSwing).toBeCloseTo(carryPlusPose.armSwing, 6);
    expect(qPlus.loadSway).toBeCloseTo(carryPlusPose.loadSway, 6);
    expect(qPlus.shoulderTilt).toBeCloseTo(carryPlusPose.shoulderTilt, 6);
    expect(qMinus.shoulderTilt).toBeCloseTo(carryMinusPose.shoulderTilt, 6);
    // Idle/reduced-motion helpers stay zero.
    const idlePhases = villagerArmPhases({ moving: false, working: false, carrying: true, step: 0, workSwing: 0 });
    expect(idlePhases).toEqual({ armSwing: 0, loadSway: 0, shoulderTilt: 0 });
  });

  test('boats moor only on water adjacent to completed harbors and animation LOD thins with distance', () => {
    const world = createScenario('island-nations');
    const spots = harborBoatSpots(world);
    expect(spots.length).toBeGreaterThan(0);
    for (const spot of spots) {
      const idx = Math.floor(spot.y) * world.size + Math.floor(spot.x);
      expect(isLandCode(world.terrain[idx])).toBe(false);
      const harbor = world.maps.buildings.get(spot.harborId);
      expect(harbor.type).toBe('harbor');
      expect(harbor.complete).toBe(true);
      expect(harbor.ruined).not.toBe(true);
      const dist = Math.hypot(spot.x - (harbor.x + 0.5), spot.y - (harbor.y + 0.5));
      expect(dist).toBeLessThanOrEqual(1.55);
      expect(Math.max(Math.abs(spot.tileX - harbor.x), Math.abs(spot.tileY - harbor.y))).toBe(1);
    }
    expect(world.tradeRoutes.length).toBe(0); // boats do not depend on trade routes
    // Raising tile (77,80) beside harbor 117 on day 1200 never leaves a boat on land.
    const day = createScenario('island-nations');
    runTicks(day, 1200);
    const beforeSpots = harborBoatSpots(day).map((s: any) => [s.harborId, s.tileX, s.tileY]);
    expect(beforeSpots).toContainEqual([117, 77, 80]);
    applyPower(day, 'mountain', 77.5, 80.5, { brush: 1 });
    expect(day.terrain[80 * day.size + 77]).toBe(TERRAIN.MOUNTAIN);
    const moved = harborBoatSpots(day);
    expect(moved.length).toBeGreaterThan(0);
    for (const spot of moved) {
      const idx = Math.floor(spot.y) * day.size + Math.floor(spot.x);
      expect(isLandCode(day.terrain[idx])).toBe(false);
      expect(`${spot.tileX},${spot.tileY}`).not.toBe('77,80');
    }
    expect(harborBoatSpots(day).map((s: any) => [s.harborId, s.tileX, s.tileY])).toContainEqual([117, 78, 81]);
    undoTerrain(day);
    expect(day.terrain[80 * day.size + 77]).not.toBe(TERRAIN.MOUNTAIN);
    expect(harborBoatSpots(day).map((s: any) => [s.harborId, s.tileX, s.tileY])).toContainEqual([117, 77, 80]);
    // Making every harbor under construction removes boats (no phantom dock boats).
    const unfinished = createScenario('island-nations');
    for (const building of unfinished.buildings) {
      if (building.type === 'harbor') building.complete = false;
    }
    expect(harborBoatSpots(unfinished).length).toBe(0);

    // Harbor on dry land with no nearby water gets no boat.
    const dry = createScenario('island-nations');
    const anyHarbor = dry.buildings.find((b: any) => b.type === 'harbor');
    if (anyHarbor) {
      for (let dy = -4; dy <= 4; dy += 1) {
        for (let dx = -4; dx <= 4; dx += 1) {
          const tx = anyHarbor.x + dx;
          const ty = anyHarbor.y + dy;
          if (tx < 0 || ty < 0 || tx >= dry.size || ty >= dry.size) continue;
          dry.terrain[ty * dry.size + tx] = TERRAIN.GRASS;
        }
      }
      const drySpots = harborBoatSpots(dry).filter((s: any) => s.harborId === anyHarbor.id);
      expect(drySpots.length).toBe(0);
    }

    // Every LOD threshold flips exactly at its boolean boundary.
    const thresholds: Array<[string, number]> = [
      ['banners', 5], ['flags', 7.5], ['boats', 5.5], ['boatBob', 9],
      ['waterSparkle', 6.5], ['shoreFoam', 8.5], ['animals', 11], ['smoke', 12],
    ];
    for (const [key, value] of thresholds) {
      if (key === 'flags') {
        expect(animationLod(value - 0.01).flags).toBe(false);
        expect(animationLod(value).flags).toBe(true);
        continue;
      }
      expect((animationLod(value - 0.01) as any)[key]).toBe(false);
      expect((animationLod(value) as any)[key]).toBe(true);
    }
    expect(animationLod(4).boats).toBe(false);
    expect(animationLod(4.99).boats).toBe(false);
    expect(animationLod(5.5).boats).toBe(true);
    const near = animationLod(26);
    const mid = animationLod(11);
    const far = animationLod(6.2);
    expect(near.flags && near.smoke && near.waterSparkle && near.shoreFoam && near.animals && near.boats).toBe(true);
    expect(mid.flags).toBe(true);
    expect(mid.animals).toBe(true);
    expect(mid.smoke).toBe(false);
    expect(far.flags).toBe(false);
    expect(far.smoke).toBe(false);
    expect(far.animals).toBe(false);
    expect(far.waterSparkle).toBe(false);
    expect(far.shoreFoam).toBe(false);
    expect(far.boats).toBe(true);
    expect(far.boatBob).toBe(false);
  });
});

describe('Pocket Civilization 1.0.2 saves and render independence (10)', () => {
  type World = any;
  const fixture = path.resolve(__dirname, '../fixtures/pocket-civilization-1.0.2.json');

  function digest(world: World): string {
    let h = 0;
    const mix = (v: number) => { h = (Math.imul(h, 31) + (v | 0)) | 0; };
    mix(world.tick);
    mix(world.rngState | 0);
    mix(world.rngStateHi | 0);
    for (let i = 0; i < world.terrain.length; i += 1) {
      mix(world.terrain[i]); mix(world.vegetation[i]); mix(world.fertility[i]);
    }
    for (const human of world.humans) {
      if (!human.alive) continue;
      mix(human.id); mix(Math.round(human.x * 1000)); mix(Math.round(human.y * 1000));
      mix(Math.round(human.hunger * 10)); mix(human.occupation.length);
    }
    for (const settlement of world.settlements) {
      if (!settlement.alive) continue;
      mix(settlement.id); mix(settlement.stage); mix(Math.round(settlement.population * 10));
      mix(Math.round((settlement.resources?.food || 0) * 10));
    }
    mix(world.buildings.length); mix(world.events.length);
    return String(h >>> 0);
  }

  test('a real 1.0.2 save opens, re-saves and replays identically', () => {
    expect(fs.existsSync(fixture)).toBe(true);
    const payload = JSON.parse(fs.readFileSync(fixture, 'utf8'));
    const loaded = deserializeWorld(payload);
    const world = loaded.world;
    expect(validateWorldGraph(world)).toEqual([]);
    expect(world.tick).toBe(34);
    expect(world.humans.filter((h: any) => h.alive).length).toBeGreaterThanOrEqual(11);
    expect(world.buildings.length).toBe(6);
    expect(world.settlements.filter((s: any) => s.alive)[0].name).toBe('Dawnrest');
    // Save again (current 1.0.3 format) and replay both copies.
    const resaved = serializeWorld(world, { name: world.name });
    const reloaded = deserializeWorld(resaved).world;
    expect(validateWorldGraph(reloaded)).toEqual([]);
    const beforeDigest = digest(world);
    expect(digest(reloaded)).toBe(beforeDigest);
    runTicks(world, 140);
    runTicks(reloaded, 140);
    expect(world.tick).toBe(174);
    // Entity ids shift by the loader's collision-repair +1, so compare the
    // simulation outcome fields that matter to play: RNG, land, people and
    // settlement stores stay identical.
    expect(reloaded.rngState).toBe(world.rngState);
    expect(Array.from(reloaded.terrain)).toEqual(Array.from(world.terrain));
    expect(reloaded.humans.filter((h: any) => h.alive).length).toBe(world.humans.filter((h: any) => h.alive).length);
    expect(reloaded.settlements.map((s: any) => [s.population, s.stage, Math.round(s.resources.food * 100), Math.round(s.resources.wood * 100)]))
      .toEqual(world.settlements.map((s: any) => [s.population, s.stage, Math.round(s.resources.food * 100), Math.round(s.resources.wood * 100)]));
    expect(reloaded.animals.filter((a: any) => a.alive).length).toBe(world.animals.filter((a: any) => a.alive).length);
    // Output is still accepted by the current parser / validator after replay.
    const again = deserializeWorld(serializeWorld(reloaded));
    expect(validateWorldGraph(again.world)).toEqual([]);
    expect(again.world.tick).toBe(174);
  });

  test('varied view-only art calls never change simulation results', () => {
    const a = createScenario('first-civilization');
    const b = createScenario('first-civilization');
    runTicks(a, 34);
    runTicks(b, 34);
    expect(digest(a)).toBe(digest(b));
    // Advance A plainly, and B with art/caching calls between each tick batch.
    const totals = [17, 23, 31, 29];
    for (const n of totals) {
      runTicks(a, n);
      for (let i = 0; i < n; i += 1) {
        runTicks(b, 1);
        const season = seasonOf(b.tick);
        paintGroundImageData(b, { x0: 20, y0: 100, tilesW: 4, tilesH: 4, scale: 8, season, detail: true });
        const clearing = buildClearingIndex(b);
        for (let ty = 102; ty < 106; ty += 1) {
          for (let tx = 22; tx < 27; tx += 1) treeCandidatesForTile(b, tx, ty, clearing, season);
        }
        mountainFeatures(b);
        for (const s of b.settlements) {
          if (!s.alive) continue;
          const style = settlementStyle(s);
          wallLayout(b, s, style);
        }
        harborBoatSpots(b);
      }
    }
    expect(a.tick).toBe(134);
    expect(b.tick).toBe(a.tick);
    expect(digest(b)).toBe(digest(a));
  });
});


describe('Pocket Civilization round 2 brush footprint and LOD booleans', () => {
  test('brushTiles returns the exact clipped footprint used by powers and the brush ring', () => {
    const size = 8;
    const world: any = { size };
    const center = brushTiles(world, 3.4, 3.6, 1);
    expect(center).toEqual([3 * size + 3]);
    const nine = brushTiles(world, 3.4, 3.6, 3);
    expect(nine.length).toBe(9);
    expect(nine).toContain(2 * size + 2);
    expect(nine).toContain(4 * size + 4);
    const big = brushTiles(world, 3.5, 3.5, 5);
    expect(big.length).toBeGreaterThan(9);
    // Near the top-left edge the same footprint is clipped, never wrapped.
    const clipped = brushTiles(world, 0.2, 0.2, 3);
    expect(clipped.sort((a, b) => a - b)).toEqual([0, 1, size, size + 1]);
    // Near the bottom-right edge no index crosses the map boundary.
    const clipped2 = brushTiles(world, 7.8, 7.8, 3);
    expect(clipped2.sort((a, b) => a - b)).toEqual([6 * size + 6, 6 * size + 7, 7 * size + 6, 7 * size + 7]);
    for (const idx of [...nine, ...big, ...clipped, ...clipped2]) {
      expect(idx).toBeGreaterThanOrEqual(0);
      expect(idx).toBeLessThan(size * size);
    }
  });

  test('power application on an inside-edge brush clips cleanly while out-of-map centers would touch edge tiles if unguarded', () => {
    const world = createScenario('first-civilization');
    runTicks(world, 34);
    // The app layer rejects centers outside [0,size); verify what the edge
    // brush does when its center is legitimately inside the first tile.
    const before = Array.from(world.elevation);
    const undoBefore = world.undoStack.length;
    applyPower(world, 'raise', 0.4, 64.5, { brush: 3 });
    expect(world.undoStack.length).toBe(undoBefore + 1);
    expect(world.elevation[64 * world.size + 0]).toBe(Math.min(255, before[64 * world.size + 0] + 16));
    expect(world.elevation[63 * world.size + 0]).toBe(Math.min(255, before[63 * world.size + 0] + 16));
    expect(world.elevation[65 * world.size + 1]).toBe(Math.min(255, before[65 * world.size + 1] + 16));
    // Untouched tiles keep their original elevation.
    expect(world.elevation[64 * world.size + 2]).toBe(before[64 * world.size + 2]);
    undoTerrain(world);
    expect(Array.from(world.elevation)).toEqual(before);
  });
});


describe('Pocket Civilization round 3 shared footprints, farms, sex, labels and fire fronts', () => {
  test('powerFootprintTiles matches the applied footprint for tool and brush size', () => {
    const world = createScenario('first-civilization');
    runTicks(world, 34);
    const at = { x: 16.5, y: 107.5 };
    const size = world.size;
    const sortAsc = (arr: number[]) => [...arr].sort((a, b) => a - b);
    // Trees, vegetation and fertility enforce a minimum brush of 2.
    for (const id of ['trees', 'vegetation', 'fertility']) {
      expect(sortAsc(powerFootprintTiles(world, id, at.x, at.y, 1)))
        .toEqual(sortAsc(brushTiles(world, at.x, at.y, 2)));
      expect(powerFootprintTiles(world, id, at.x, at.y, 1)).toHaveLength(9);
    }
    // River paints its starting cross-section: brush 3 is a five-tile cross,
    // not the nine-tile default circle; downstream path is not predicted.
    const river3 = powerFootprintTiles(world, 'river', at.x, at.y, 3);
    const cx = Math.floor(at.x);
    const cy = Math.floor(at.y);
    expect(sortAsc(river3)).toEqual(sortAsc([
      cy * size + cx, cy * size + cx - 1, cy * size + cx + 1,
      (cy - 1) * size + cx, (cy + 1) * size + cx,
    ]));
    expect(powerFootprintTiles(world, 'river', at.x, at.y, 1)).toEqual([cy * size + cx]);
    // Ordinary terrain powers keep the default circular footprint.
    expect(powerFootprintTiles(world, 'raise', at.x, at.y, 1)).toEqual([cy * size + cx]);
    expect(sortAsc(powerFootprintTiles(world, 'raise', at.x, at.y, 3)))
      .toEqual(sortAsc(brushTiles(world, at.x, at.y, 3)));
    expect(sortAsc(powerFootprintTiles(world, 'erase', at.x, at.y, 3)))
      .toEqual(sortAsc(brushTiles(world, at.x, at.y, 3)));
    expect(sortAsc(powerFootprintTiles(world, 'unknown-tool', at.x, at.y, 3)))
      .toEqual(sortAsc(brushTiles(world, at.x, at.y, 3)));

    // Applying trees with size 1 edits exactly the nine preview tiles.
    const patch = createScenario('first-civilization');
    runTicks(patch, 34);
    for (let dy = -1; dy <= 1; dy += 1) {
      for (let dx = -1; dx <= 1; dx += 1) {
        const idx = (cy + dy) * size + (cx + dx);
        patch.terrain[idx] = TERRAIN.GRASS;
        patch.vegetation[idx] = 10;
      }
    }
    applyPower(patch, 'trees', at.x, at.y, { brush: 1 });
    const expected = sortAsc(powerFootprintTiles(patch, 'trees', at.x, at.y, 1));
    const changed: number[] = [];
    for (const idx of expected) {
      if (patch.terrain[idx] === TERRAIN.FOREST && patch.vegetation[idx] === 85) changed.push(idx);
    }
    expect(sortAsc(changed)).toEqual(expected);
    expect(changed).toHaveLength(9);
  });

  test('farmPlotTiles uses the land, road and other-building rules shared by far overlays', () => {
    const world = createScenario('island-nations');
    const farm = world.buildings.find((b: any) => b.id === 115);
    expect(farm).toBeTruthy();
    const tiles = farmPlotTiles(world, farm);
    const got = tiles.map((tile: any) => `${tile.tx},${tile.ty}`).sort();
    // 78,81 is water; 77,81 has harbor+road; 77,83 has house+road; 78,83 has storage+road.
    expect(got).toEqual(['76,81', '76,82', '76,83', '77,82', '78,82']);
    expect(tiles.find((tile: any) => tile.tx === 77 && tile.ty === 82)?.corner).toBe(false);
    expect(tiles.find((tile: any) => tile.tx === 76 && tile.ty === 81)?.corner).toBe(true);
    const claimed = new Set(tiles.map((tile: any) => tile.index));
    expect(farmPlotTiles(world, farm, claimed)).toEqual([]);
    // A ruined or incomplete farm owns no far plot tiles.
    expect(farmPlotTiles(world, { ...farm, complete: false })).toEqual([]);
    expect(farmPlotTiles(world, { ...farm, complete: true, ruined: true })).toEqual([]);
  });

  test('isFemale classifies live f/m saves and legacy female/male spellings alike', () => {
    expect(isFemale({ sex: 'f' })).toBe(true);
    expect(isFemale({ sex: 'female' })).toBe(true);
    expect(isFemale({ sex: 'm' })).toBe(false);
    expect(isFemale({ sex: 'male' })).toBe(false);
    expect(isFemale({})).toBe(false);
    expect(isFemale(null)).toBe(false);
  });

  test('placeFarCapitalNames keeps far capital pills inside panels, names and medallions', () => {
    const markers = [
      { id: 'a', sx: 100, sy: 100, radiusPx: 8, capital: true, textWidth: 48, population: 10, selected: false },
      { id: 'b', sx: 104, sy: 101, radiusPx: 8, capital: true, textWidth: 48, population: 9, selected: false },
      { id: 'c', sx: 200, sy: 200, radiusPx: 6, capital: true, textWidth: 40, population: 8, selected: false },
    ];
    const viewport = { width: 300, height: 260, top: 40, bottom: 50, margin: 3, pad: 2 };
    const placed = placeFarCapitalNames(markers, viewport);
    expect(placed.length).toBeGreaterThanOrEqual(2);
    for (const label of placed) {
      expect(label.x).toBeGreaterThanOrEqual(3);
      expect(label.y).toBeGreaterThanOrEqual(43);
      expect(label.x + label.w).toBeLessThanOrEqual(297);
      expect(label.y + label.h).toBeLessThanOrEqual(207);
    }
    for (let i = 0; i < placed.length; i += 1) {
      for (let j = i + 1; j < placed.length; j += 1) {
        expect(rectsOverlap(placed[i], placed[j], 2)).toBe(false);
      }
      for (const marker of markers) {
        const box = { x: marker.sx - marker.radiusPx - 2, y: marker.sy - marker.radiusPx - 2, w: (marker.radiusPx + 2) * 2, h: (marker.radiusPx + 2) * 2 };
        expect(rectsOverlap(placed[i], box, 0)).toBe(false);
      }
    }
    const bottom = placeFarCapitalNames([
      { id: 'z', sx: 50, sy: 205, radiusPx: 8, capital: true, textWidth: 30, population: 1, selected: false },
    ], { width: 120, height: 260, top: 0, bottom: 50, margin: 3, pad: 2 });
    expect(bottom).toHaveLength(1);
    expect(bottom[0].y + bottom[0].h).toBeLessThanOrEqual(207);
    expect(bottom[0].placement).not.toBe('below');
    const impossible = placeFarCapitalNames([
      { id: 'q', sx: 50, sy: 130, radiusPx: 20, capital: true, textWidth: 300, population: 1, selected: false },
    ], { width: 100, height: 260, top: 0, bottom: 0, margin: 3, pad: 2 });
    expect(impossible).toEqual([]);
  });

  test('fireFrontFlameTiles restricts flames to the fire-front boundary', () => {
    const members: any[] = [];
    for (let dy = 0; dy < 3; dy += 1) {
      for (let dx = 0; dx < 3; dx += 1) {
        const fx = 10 + dx;
        const fy = 20 + dy;
        let neighbors = 0;
        for (let oy = -1; oy <= 1; oy += 1) {
          for (let ox = -1; ox <= 1; ox += 1) {
            if (!ox && !oy) continue;
            const nx = fx + ox;
            const ny = fy + oy;
            if (nx >= 10 && nx <= 12 && ny >= 20 && ny <= 22) neighbors += 1;
          }
        }
        members.push({ fx, fy, neighbors });
      }
    }
    const selected = fireFrontFlameTiles(members);
    expect(selected.length).toBeGreaterThan(0);
    expect(selected.length).toBeLessThan(members.length);
    expect(selected.some((m: any) => m.fx === 11 && m.fy === 21)).toBe(false);
    expect(selected.every((m: any) => m.neighbors < 8)).toBe(true);
  });
});


describe('Pocket Civilization round 4 erase preview, coastal gates and band ground', () => {
  test('erasePreview predicts exactly the tiles, buildings, people and animals removed by applyPower', () => {
    const cases = [
      { brush: 1, x: 77.5, y: 82.5 },
      { brush: 3, x: 77.2, y: 82.8 },
      { brush: 5, x: 78.1, y: 81.7 },
      { brush: 7, x: 77.5, y: 82.5 },
      { brush: 1, x: 0.2, y: 0.2 },
      { brush: 3, x: 127.8, y: 127.8 },
      { brush: 5, x: 78.85, y: 82.15 },
      { brush: 7, x: 77.15, y: 82.85 },
    ];
    for (const entry of cases) {
      const world = createScenario('island-nations');
      const preview = erasePreview(world, entry.x, entry.y, entry.brush);
      const buildingIds = world.buildings.map((b: any) => b.id);
      const humanIds = world.humans.filter((h: any) => h.alive).map((h: any) => h.id);
      const animalIds = world.animals.filter((a: any) => a.alive).map((a: any) => a.id);
      applyPower(world, 'erase', entry.x, entry.y, { brush: entry.brush });
      const removedBuildings = buildingIds.filter((id: number) => !world.buildings.some((b: any) => b.id === id)).sort((a: number, b: number) => a - b);
      const removedHumans = humanIds.filter((id: number) => !world.humans.find((h: any) => h.id === id)?.alive).sort((a: number, b: number) => a - b);
      const removedAnimals = animalIds.filter((id: number) => !world.animals.find((a: any) => a.id === id)?.alive).sort((a: number, b: number) => a - b);
      expect([...preview.buildings].sort((a, b) => a - b)).toEqual(removedBuildings);
      expect([...preview.humans].sort((a, b) => a - b)).toEqual(removedHumans);
      expect([...preview.animals].sort((a, b) => a - b)).toEqual(removedAnimals);
      expect([...preview.tiles].sort((a, b) => a - b)).toEqual([...powerFootprintTiles(world, 'erase', entry.x, entry.y, entry.brush)].sort((a, b) => a - b));
    }
    // The reviewed size-1 tap previews one tile but a 1.5-tile entity radius.
    const repro = createScenario('island-nations');
    const preview = erasePreview(repro, 77.5, 82.5, 1);
    expect(preview.tiles).toEqual([82 * repro.size + 77]);
    expect(preview.radius).toBe(1.5);
    expect([...preview.buildings].sort((a, b) => a - b)).toEqual([113, 115, 116, 117]);
    expect(preview.humans.length).toBe(13);
  });

  test('coastal gates prefer land roads and avenue segments exclude water and off-map points', () => {
    const world = createScenario('island-nations');
    const tide = world.settlements.find((s: any) => s.name === 'Tidehold');
    const style = settlementStyle(tide);
    const gates = gateAngles(world, tide, style);
    expect(gates.length).toBeGreaterThan(0);
    expect(gates.length).toBeLessThanOrEqual(style.roads);
    for (const angle of gates) {
      const end = gateEndpoint(tide, style, angle);
      const tx = Math.floor(end.x);
      const ty = Math.floor(end.y);
      expect(tx).toBeGreaterThanOrEqual(0);
      expect(ty).toBeGreaterThanOrEqual(0);
      expect(tx).toBeLessThan(world.size);
      expect(ty).toBeLessThan(world.size);
      expect(isLandCode(world.terrain[ty * world.size + tx])).toBe(true);
      const startX = tide.x + Math.cos(angle) * style.plaza * 0.7;
      const startY = tide.y + Math.sin(angle) * style.plaza * 0.7;
      const segments = avenueLandSegments(world, startX, startY, end.x, end.y);
      for (const segment of segments) {
        expect(segment.length).toBeGreaterThanOrEqual(2);
        for (const point of segment) {
          expect(point.x).toBeGreaterThanOrEqual(0);
          expect(point.y).toBeGreaterThanOrEqual(0);
          expect(point.x).toBeLessThan(world.size);
          expect(point.y).toBeLessThan(world.size);
          expect(isLandCode(world.terrain[Math.floor(point.y) * world.size + Math.floor(point.x)])).toBe(true);
        }
      }
    }
    // Even a forced bearing toward the northern water is clipped at the shore.
    const partial = avenueLandSegments(world, tide.x, tide.y, 78.37, 79.62);
    let total = 0;
    for (const segment of partial) {
      total += segment.length;
      for (const point of segment) {
        expect(point.x).toBeGreaterThanOrEqual(0);
        expect(point.y).toBeGreaterThanOrEqual(0);
        expect(point.x).toBeLessThan(world.size);
        expect(point.y).toBeLessThan(world.size);
        expect(isLandCode(world.terrain[Math.floor(point.y) * world.size + Math.floor(point.x)])).toBe(true);
      }
    }
    expect(total).toBeGreaterThanOrEqual(2);
    const offMap = avenueLandSegments(world, 0.4, 0.4, -3, -2);
    for (const segment of offMap) {
      for (const point of segment) {
        expect(point.x).toBeGreaterThanOrEqual(0);
        expect(point.y).toBeGreaterThanOrEqual(0);
        expect(point.x).toBeLessThan(world.size);
        expect(point.y).toBeLessThan(world.size);
      }
    }
  });
});


describe('Pocket Civilization era building art (graphics phase 5)', () => {
  test('profiles and cache keys are deterministic and cover 14 types × 6 eras × 3 finishes', () => {
    expect(BUILDING_ART_SIZE).toBe(256);
    expect(BUILDING_ART_PX).toBe(192);
    expect(BUILDING_ART_CACHE_LIMIT).toBe(192);
    expect(CONSTRUCTION_STEPS).toBe(12);
    for (const type of BUILDING_TYPES) {
      const keys = new Set();
      for (let era = 0; era < 6; era += 1) {
        for (const id of [3, 4, 5]) {
          const p = buildingArtProfile(type, era, id);
          expect(p.type).toBe(type);
          expect(p.era).toBe(era);
          expect(p.group).toBe(era >= 4 ? 2 : era >= 2 ? 1 : 0);
          expect(p.roofMaterial).toBe(roofMaterialForEra(era));
          expect(p.finish).toBe(id % 3);
          expect(p.variant).toBeGreaterThanOrEqual(0);
          expect(p.variant).toBeLessThan(4);
          expect(p.seed).toBe(buildingArtProfile(type, era, id).seed);
          expect(p.mirror === 1 || p.mirror === -1).toBe(true);
          const key = buildingArtCacheKey('building', type, era, id);
          expect(key).toBe(buildingArtCacheKey('building', type, era, id));
          expect(keys.has(key)).toBe(false);
          keys.add(key);
        }
      }
      expect(keys.size).toBe(18);
      // Same id across all six eras stays distinct for every type.
      const perEra = [0, 1, 2, 3, 4, 5].map((era) => buildingArtCacheKey('building', type, era, 11));
      expect(new Set(perEra).size).toBe(6);
    }
    // Era clamping, deterministic finish variants and kind separation.
    expect(buildingArtProfile('house', -4, 9).era).toBe(0);
    expect(buildingArtProfile('house', 99, 9).era).toBe(5);
    expect(buildingArtCacheKey('ruin', 'house', 4, 11)).not.toBe(buildingArtCacheKey('building', 'house', 4, 11));
    expect(buildingArtCacheKey('ruin', 'house', 4, 11)).toBe(buildingArtCacheKey('ruin', 'house', 4, 11));
    expect(buildingArtCacheKey('construction', 'house', 4, 11, 0.5)).toBe(buildingArtCacheKey('construction', 'house', 4, 11, 0.51));
  });

  test('construction buckets advance monotonically with progress and follow the 12 structural steps', () => {
    expect(constructionBucket(-1)).toBe(0);
    expect(constructionBucket(0)).toBe(0);
    expect(constructionBucket(0.02)).toBe(0);
    expect(constructionBucket(0.09)).toBe(1);
    expect(constructionBucket(0.1)).toBe(1);
    expect(constructionBucket(0.5)).toBe(6);
    expect(constructionBucket(0.9)).toBe(10);
    expect(constructionBucket(0.999)).toBe(11);
    expect(constructionBucket(1)).toBe(11);
    expect(constructionBucket(5)).toBe(11);
    let prev = -1;
    for (let i = 0; i <= 100; i += 1) {
      const bucket = constructionBucket(i / 100);
      expect(bucket).toBeGreaterThanOrEqual(prev);
      expect(bucket).toBeGreaterThanOrEqual(0);
      expect(bucket).toBeLessThan(CONSTRUCTION_STEPS);
      prev = bucket;
    }
    // Table checkpoints 10% / 50% / 90% land in three structural phases.
    expect([0.1, 0.5, 0.9].map(constructionBucket)).toEqual([1, 6, 10]);
    expect([0.1, 0.5, 0.9].map((p) => buildingArtCacheKey('construction', 'castle', 4, 2, p)).every((k, i, a) => i === 0 || a[i - 1] !== k)).toBe(true);
  });

  test('art scales, flag/smoke anchors and cell coordinates stay valid for every type and era', () => {
    const flagged = new Set(['barracks', 'watchtower', 'townHall', 'castle']);
    for (const type of BUILDING_TYPES) {
      for (let era = 0; era < 6; era += 1) {
        const scale = buildingArtScale(type, era);
        expect(scale).toBeGreaterThanOrEqual(1);
        expect(scale).toBeLessThanOrEqual(1.4);
        expect(buildingArtScale(type, era)).toBe(scale);
        // Small farm and tall castle scaffolds use the same real type footprint.
        for (const id of [7, 8, 9]) {
          const sprite = buildingVariant(type, era, id);
          const entry = spriteEntry('village', sprite);
          expect(entry).toBeTruthy();
          const anchors = buildingArtLocalAnchors(type, era, id);
          if (flagged.has(type)) {
            expect(anchors.flag).toBeTruthy();
            const fx = entry.anchorX + anchors.flag.x * scale;
            const fy = entry.anchorY + anchors.flag.y * scale;
            expect(fx).toBeGreaterThan(0);
            expect(fx).toBeLessThan(256);
            expect(fy).toBeGreaterThan(0);
            expect(fy).toBeLessThan(entry.anchorY);
          } else {
            expect(anchors.flag).toBeNull();
          }
          if (anchors.smoke) {
            const sx = entry.anchorX + anchors.smoke.x * scale;
            const sy = entry.anchorY + anchors.smoke.y * scale;
            expect(sx).toBeGreaterThan(0);
            expect(sx).toBeLessThan(256);
            expect(sy).toBeGreaterThan(0);
            expect(sy).toBeLessThan(entry.anchorY);
          }
        }
      }
    }
    // Early open house roof has no chimney/smoke; industrial workshop/mill does.
    expect(buildingArtLocalAnchors('house', 0, 3).smoke).toBeNull();
    for (let era = 1; era < 6; era += 1) expect(buildingArtLocalAnchors('house', era, 3).smoke).not.toBeNull();
    expect(buildingArtLocalAnchors('blacksmith', 0, 3).smoke).not.toBeNull();
    expect(buildingArtLocalAnchors('blacksmith', 5, 3).smoke).not.toBeNull();
    expect(buildingArtLocalAnchors('workshop', 0, 3).smoke).toBeNull();
    expect(buildingArtLocalAnchors('workshop', 5, 3).smoke).not.toBeNull();
    expect(buildingArtLocalAnchors('market', 4, 3)).toEqual({ flag: null, smoke: null });
    expect(buildingArtLocalAnchors('farm', 5, 3)).toEqual({ flag: null, smoke: null });
  });
});


describe('Pocket Civilization phase 5b cache inputs, castle flag anchors and harbor moorings', () => {
  test('every visual profile input is fixed by the cache key for building, construction and ruin', () => {
    const kinds = ['building', 'construction', 'ruin'];
    for (const type of BUILDING_TYPES) {
      for (let era = 0; era < 6; era += 1) {
        for (const kind of kinds) {
          const visibleByKey = new Map();
          for (let id = 1; id <= 24; id += 1) {
            const key = buildingArtCacheKey(kind, type, era, id, 0.5);
            const p = buildingArtProfile(type, era, id);
            const visible = [p.finish, p.variant, p.mirror, p.seed, p.group, p.sub, p.roofMaterial].join('|');
            if (visibleByKey.has(key)) expect(visibleByKey.get(key)).toBe(visible);
            else visibleByKey.set(key, visible);
          }
          // Construction progress only changes the structural bucket.
          if (kind === 'construction') {
            expect(buildingArtCacheKey(kind, type, era, 1, 0.1)).not.toBe(buildingArtCacheKey(kind, type, era, 1, 0.5));
            expect(buildingArtCacheKey(kind, type, era, 1, 0.5)).toBe(buildingArtCacheKey(kind, type, era, 1, 0.51));
          }
        }
      }
    }
    // The review pair #1/#4: same finishes/variant -> same seed and same key inputs.
    const p1 = buildingArtProfile('house', 4, 1);
    const p4 = buildingArtProfile('house', 4, 4);
    expect(buildingArtCacheKey('building', 'house', 4, 1)).toBe('b|house|4|1|2');
    expect(buildingArtCacheKey('building', 'house', 4, 4)).toBe('b|house|4|1|2');
    expect([p4.finish, p4.variant, p4.mirror, p4.seed]).toEqual([p1.finish, p1.variant, p1.mirror, p1.seed]);
    // Different key inputs keep the neighbourhood variety: 3 finishes x 4 variants.
    const keys = new Set();
    const variants = new Set();
    const finishes = new Set();
    for (let id = 1; id <= 48; id += 1) {
      const p = buildingArtProfile('house', 4, id);
      keys.add(buildingArtCacheKey('building', 'house', 4, id));
      variants.add(p.variant);
      finishes.add(p.finish);
    }
    expect(keys.size).toBe(12);
    expect([...variants].sort()).toEqual([0, 1, 2, 3]);
    expect([...finishes].sort()).toEqual([0, 1, 2]);
    // All four gable/door-side combinations remain available.
    const combos = new Set([0, 1, 2, 3].map((v) => `${(v & 1) === 0 ? 'gable' : 'hip'}:${(v & 2) === 0 ? 'right' : 'left'}`));
    expect(combos.size).toBe(4);
  });

  test('castle flag anchor is the painted model pole tip for eras 0..5 and all finishes', () => {
    const flagY = [-152, -172, -190, -198, -214, -222];
    for (let era = 0; era < 6; era += 1) {
      for (const [id, finish] of [[411, 0], [412, 1], [413, 2]]) {
        const anchor = buildingArtLocalAnchors('castle', era, id).flag;
        expect(anchor.y).toBe(flagY[era]);
        expect(anchor.x).toBe(era === 0 ? 4 : 17 + (finish === 2 ? 1 : 0));
      }
    }
    // Same key collision pairs still get identical anchors.
    expect(buildingArtLocalAnchors('castle', 4, 1)).toEqual(buildingArtLocalAnchors('castle', 4, 4));
    // Other flags and smoke anchors are untouched.
    for (const type of ['barracks', 'watchtower', 'townHall']) expect(buildingArtLocalAnchors(type, 4, 5).flag).toBeTruthy();
    expect(buildingArtLocalAnchors('house', 2, 5).smoke).toBeTruthy();
    expect(buildingArtLocalAnchors('blacksmith', 5, 5).smoke).toBeTruthy();
    expect(buildingArtLocalAnchors('workshop', 5, 5).smoke).toBeTruthy();
    expect(buildingArtLocalAnchors('house', 0, 5).smoke).toBeNull();
  });

  test('moored harbor spots stay one per completed coastal harbor and zero when invalid', () => {
    const world = createScenario('island-nations');
    const spots = harborBoatSpots(world);
    const counts: Record<number, number> = {};
    for (const spot of spots) counts[spot.harborId] = (counts[spot.harborId] || 0) + 1;
    for (const count of Object.values(counts)) expect(count).toBe(1);
    expect(counts[117]).toBe(1);
    expect(counts[146]).toBe(1);
    expect(spots.every((spot: any) => typeof spot.heading === 'number')).toBe(true);
    // Ruined harbor and incomplete harbor produce zero.
    const ruined = createScenario('island-nations');
    const h117 = ruined.buildings.find((b: any) => b.id === 117);
    h117.ruined = true;
    expect(harborBoatSpots(ruined).filter((s: any) => s.harborId === 117)).toHaveLength(0);
    const unfinished = createScenario('island-nations');
    const h146 = unfinished.buildings.find((b: any) => b.id === 146);
    h146.complete = false;
    expect(harborBoatSpots(unfinished).filter((s: any) => s.harborId === 146)).toHaveLength(0);
    // Exported era-aware boat helper exists for the real-water draw path.
    expect(typeof drawMooredBoatArt).toBe('function');
  });
});

describe('Pocket Civilization phase 6 alpha mask pure functions', () => {
  function rgba(alphaValues: number[], width: number, height: number) {
    const data = new Uint8ClampedArray(width * height * 4);
    for (let i = 0; i < alphaValues.length; i += 1) data[i * 4 + 3] = alphaValues[i];
    return data;
  }

  test('alpha threshold treats 8 as clear and 9 as opaque', () => {
    expect(ALPHA_MASK_THRESHOLD).toBe(8);
    const mask = buildAlphaMask(rgba([0, 8, 9, 255], 4, 1), 4, 1);
    expect(alphaMaskActive(mask)).toBe(true);
    expect(mask.minX).toBe(2);
    expect(mask.maxX).toBe(3);
    expect(mask.minY).toBe(0);
    expect(mask.maxY).toBe(0);
    expect(alphaMaskHasPixel(mask, 0, 0)).toBe(false);
    expect(alphaMaskHasPixel(mask, 1, 0)).toBe(false);
    expect(alphaMaskHasPixel(mask, 2, 0)).toBe(true);
    expect(alphaMaskHasPixel(mask, 3, 0)).toBe(true);
  });

  test('packed bits cross byte boundary cleanly at pixels 7 and 8', () => {
    const alphas = new Array(16).fill(0);
    alphas[7] = 9;
    alphas[8] = 9;
    const mask = buildAlphaMask(rgba(alphas, 16, 1), 16, 1);
    expect(mask.bits.length).toBe(2);
    expect(mask.bits[0]).toBe(128);
    expect(mask.bits[1]).toBe(1);
    expect(alphaMaskHasPixel(mask, 6, 0)).toBe(false);
    expect(alphaMaskHasPixel(mask, 7, 0)).toBe(true);
    expect(alphaMaskHasPixel(mask, 8, 0)).toBe(true);
    expect(alphaMaskHasPixel(mask, 9, 0)).toBe(false);
    expect(alphaMaskHasPixel(mask, 7, 1)).toBe(false);
    expect(alphaMaskHasPixel(mask, -1, 0)).toBe(false);
    expect(alphaMaskHasPixel(mask, 16, 0)).toBe(false);
  });

  test('world lookup includes top-left and excludes right/bottom edge', () => {
    const mask = buildAlphaMask(rgba(new Array(4).fill(255), 2, 2), 2, 2);
    const rect = { left: 10, top: 20, width: 4, height: 4 };
    expect(alphaMaskHit(mask, rect, 10, 20)).toBe(true);
    expect(alphaMaskHit(mask, rect, 13.999, 23.999)).toBe(true);
    expect(alphaMaskHit(mask, rect, 14, 20)).toBe(false);
    expect(alphaMaskHit(mask, rect, 10, 24)).toBe(false);
    expect(alphaMaskHit(mask, rect, 9.999, 20)).toBe(false);
    expect(alphaMaskHit(mask, rect, 10, 19.999)).toBe(false);
    expect(alphaMaskHit(mask, { left: 0, top: 0, width: 0, height: 4 }, 0, 0)).toBe(false);
  });

  test('fully transparent mask is inactive and never hits', () => {
    const mask = buildAlphaMask(rgba(new Array(6).fill(8), 3, 2), 3, 2);
    expect(mask.minX).toBe(3);
    expect(mask.minY).toBe(2);
    expect(mask.maxX).toBe(-1);
    expect(mask.maxY).toBe(-1);
    expect(alphaMaskActive(mask)).toBe(false);
    expect(alphaMaskHasPixel(mask, 0, 0)).toBe(false);
    expect(alphaMaskHit(mask, { left: 0, top: 0, width: 3, height: 2 }, 1, 1)).toBe(false);
  });
});

describe('Pocket Civilization phase 6 pure weather helpers', () => {
  test('weatherState uses actual until fields and winter only outside active snow', () => {
    const world: any = { tick: 100, weather: { rainUntil: 0, snowUntil: 0, droughtUntil: 0 } };
    expect(weatherState(world)).toMatchObject({ rain: false, snow: false, drought: false, winter: false, any: false });
    world.weather = { rainUntil: 101, snowUntil: 0, droughtUntil: 0 };
    expect(weatherState(world)).toMatchObject({ rain: true, snow: false, drought: false, any: true });
    world.weather = { rainUntil: 100, snowUntil: 0, droughtUntil: 0 };
    expect(weatherState(world).rain).toBe(false);
    world.tick = 270; // season 3
    expect(weatherState(world)).toMatchObject({ snow: false, winter: true });
    world.weather = { rainUntil: 0, snowUntil: 400, droughtUntil: 0 };
    expect(weatherState(world)).toMatchObject({ snow: true, winter: false });
    world.tick = 280;
    world.weather = { rainUntil: 0, snowUntil: 280, droughtUntil: 0 };
    expect(weatherState(world)).toMatchObject({ snow: false, winter: true });
    world.weather = { rainUntil: 0, snowUntil: 0, droughtUntil: 281 };
    expect(weatherState(world)).toMatchObject({ drought: true, winter: true });
  });

  test('rain streaks have three distance layers with distinct length/speed/width', () => {
    expect(RAIN_LAYER_CONFIG.map((l: any) => l.count)).toEqual([40, 30, 18]);
    const a = rainStreaks(1000, 390, 844);
    const b = rainStreaks(1000, 390, 844);
    expect(a).toEqual(b);
    const avgLen = (arr: any[]) => arr.reduce((sum, s) => sum + s.dy, 0) / arr.length;
    const farLen = avgLen(a.far);
    const midLen = avgLen(a.mid);
    const nearLen = avgLen(a.near);
    expect(farLen).toBeLessThan(midLen);
    expect(midLen).toBeLessThan(nearLen);
    const moved = (id: string) => {
      const later = rainStreaks(1100, 390, 844);
      const delta = later[id].map((s: any, i: number) => Math.hypot(s.x - a[id][i].x, s.y - a[id][i].y));
      return delta.reduce((sum: number, v: number) => sum + v, 0) / delta.length;
    };
    const farMove = moved('far');
    const midMove = moved('mid');
    const nearMove = moved('near');
    expect(farMove).toBeLessThan(midMove);
    expect(midMove).toBeLessThan(nearMove);
    expect(RAIN_LAYER_CONFIG[0].lineWidth).toBeLessThan(RAIN_LAYER_CONFIG[1].lineWidth);
    expect(RAIN_LAYER_CONFIG[1].lineWidth).toBeLessThan(RAIN_LAYER_CONFIG[2].lineWidth);
    expect(RAIN_LAYER_CONFIG[0].stroke).toBe('rgba(180,214,228,0.2)');
    expect(RAIN_LAYER_CONFIG[1].stroke).toBe('rgba(196,228,240,0.31)');
    expect(RAIN_LAYER_CONFIG[2].stroke).toBe('rgba(218,242,250,0.42)');
    expect(RAIN_LAYER_CONFIG[2].highlight).toEqual({ lineWidth: 0.6, stroke: 'rgba(240,250,255,0.26)' });
    // rainStreaks no longer invents an unused per-streak alpha.
    expect(a.far[0].alpha).toBeUndefined();
    expect(a.far[0].lineWidth).toBeUndefined();
  });

  test('snowflakes vary size, speed and opacity across and within layers', () => {
    expect(SNOW_LAYER_CONFIG.map((l: any) => l.count)).toEqual([42, 32, 18]);
    const flakes = snowFlakes(2000, 390, 844);
    expect(flakes).toEqual(snowFlakes(2000, 390, 844));
    const avg = (arr: any[], key: string) => arr.reduce((sum, f) => sum + f[key], 0) / arr.length;
    expect(avg(flakes.far, 'r')).toBeLessThan(avg(flakes.mid, 'r'));
    expect(avg(flakes.mid, 'r')).toBeLessThan(avg(flakes.near, 'r'));
    expect(avg(flakes.far, 'alpha')).toBeLessThan(avg(flakes.mid, 'alpha'));
    expect(avg(flakes.mid, 'alpha')).toBeLessThan(avg(flakes.near, 'alpha'));
    const nearAlphas = new Set(flakes.near.map((f: any) => f.alpha.toFixed(3)));
    expect(nearAlphas.size).toBeGreaterThan(4);
    const later = snowFlakes(2100, 390, 844);
    const speedOf = (id: string) => {
      const n = flakes[id].length;
      let total = 0;
      for (let i = 0; i < n; i += 1) {
        const dy = later[id][i].y - flakes[id][i].y;
        const wrapped = dy < -400 ? dy + 904 : dy;
        total += wrapped;
      }
      return total / n;
    };
    expect(speedOf('far')).toBeLessThan(speedOf('mid'));
    expect(speedOf('mid')).toBeLessThan(speedOf('near'));
    expect(flakes.near.every((f: any) => f.halo === true)).toBe(true);
    expect(flakes.far.every((f: any) => f.halo === false)).toBe(true);
  });

  test('drought motes are sparse, warm and deterministic', () => {
    const motes = droughtMotes(3000, 390, 844);
    expect(motes.length).toBe(DROUGHT_MOTE_COUNT);
    expect(motes.length).toBeLessThan(24);
    expect(motes).toEqual(droughtMotes(3000, 390, 844));
    expect(motes.some((m: any) => m.alpha < 0.15)).toBe(true);
    expect(motes.some((m: any) => m.alpha > 0.2)).toBe(true);
    expect(motes.every((m: any) => m.rx > m.ry)).toBe(true);
  });

  test('visible ranges, patches, ripples and effect angles are deterministic and bounded', () => {
    expect(visibleTileRange(0, 0, 10, 390, 844, 128)).toEqual({ minX: 0, minY: 0, maxX: 39, maxY: 84 });
    const shifted = visibleTileRange(-500, -500, 10, 390, 844, 128);
    expect(shifted).toEqual({ minX: 50, minY: 50, maxX: 89, maxY: 127 });
    expect(visibleTileRange(-1000, -2000, 10, 390, 844, 128).maxX).toBeLessThan(0);
    const cells = weatherCellRange(0, 0, 10, 390, 844, 128, 4);
    expect(cells.cellTiles).toBe(4);
    expect(cells.minCX).toBe(0);
    expect(cells.maxCX).toBe(9);
    expect(cells.maxCY).toBe(21);
    const p = weatherPatch(3, 4, 1234, 11);
    expect(p).toEqual(weatherPatch(3, 4, 1234, 11));
    expect(p.x).toBeGreaterThanOrEqual(12);
    expect(p.x).toBeLessThan(16);
    expect(p.rx).toBeGreaterThan(0);
    expect(p.ry).toBeLessThan(p.rx);
    const r0 = waterRipple(10, 11, 55, 0);
    expect(r0).toEqual(waterRipple(10, 11, 55, 0));
    expect(r0.phase).toBeGreaterThanOrEqual(0);
    expect(r0.phase).toBeLessThan(1);
    expect(waterRipple(10, 11, 55, 1500).phase).toBeCloseTo(r0.phase, 10);
    expect(waterRipple(10, 11, 55, 750).phase).not.toBeCloseTo(r0.phase, 2);
    expect(droughtTuft(4, 5, 77)).toEqual(droughtTuft(4, 5, 77));
    const angles = effectAngles(999, 9);
    expect(angles).toEqual(effectAngles(999, 9));
    expect(angles).toHaveLength(9);
    expect(angles.every((a: any) => a.angle >= 0 && a.angle < Math.PI * 2 && a.length >= 0.45 && a.length <= 0.95)).toBe(true);
    expect(visualHash(1, 2, 3)).toBeGreaterThanOrEqual(0);
    expect(visualHash(1, 2, 3)).toBeLessThan(1);
    expect(visualHash(1, 2, 3)).not.toBe(visualHash(2, 1, 3));
  });

  test('world-fixed decoration zones sample uniformly and ignore pan/scan order', () => {
    expect(WEATHER_ZONE_TILES).toBe(2);
    const size = 128;
    const zoom = 9;
    const a = weatherZoneRange(-90, 0, zoom, 390, 844, size);
    const b = weatherZoneRange(-90, -9, zoom, 390, 844, size);
    expect(a).toEqual({ minZX: 5, minZY: 0, maxZX: 26, maxZY: 46, zoneTiles: 2 });
    expect(b).toEqual({ minZX: 5, minZY: 0, maxZX: 26, maxZY: 47, zoneTiles: 2 });
    const gate = zoneSampleGate(zoom, 390, 844, 118);
    expect(gate).toBeGreaterThan(0.1);
    expect(gate).toBeLessThan(0.2);
    expect(zoneSampleGate(zoom, 390, 844, 100000)).toBe(0.85);
    const sample = weatherZoneSample(10, 12, 1234, 11);
    expect(sample).toEqual(weatherZoneSample(10, 12, 1234, 11));
    expect(sample.tx).toBeGreaterThanOrEqual(20);
    expect(sample.tx).toBeLessThan(22);
    expect(sample.ty).toBeGreaterThanOrEqual(24);
    expect(sample.ty).toBeLessThan(26);
    expect(sample.u).toBeGreaterThanOrEqual(0);
    expect(sample.u).toBeLessThan(1);
    // Same world zone yields the same screen-space mark before/after a one-tile pan.
    const seed = 777;
    const sy0 = 0;
    const sy1 = -zoom;
    const marks0 = new Map();
    for (let zy = a.minZY; zy <= a.maxZY; zy += 1) {
      for (let zx = a.minZX; zx <= a.maxZX; zx += 1) {
        const s = weatherZoneSample(zx, zy, seed, 11);
        if (s.gate >= gate) continue;
        const x = -90 + (s.tx + 0.5 + (s.u - 0.5) * 0.46) * zoom;
        const y = sy0 + (s.ty + 0.5 + (s.v - 0.5) * 0.34) * zoom;
        marks0.set(`${zx}|${zy}`, [x.toFixed(3), y.toFixed(3)]);
      }
    }
    let checked = 0;
    for (let zy = b.minZY; zy <= b.maxZY; zy += 1) {
      for (let zx = b.minZX; zx <= b.maxZX; zx += 1) {
        const key = `${zx}|${zy}`;
        if (!marks0.has(key)) continue;
        const s = weatherZoneSample(zx, zy, seed, 11);
        const x = -90 + (s.tx + 0.5 + (s.u - 0.5) * 0.46) * zoom;
        const y = sy1 + (s.ty + 0.5 + (s.v - 0.5) * 0.34) * zoom;
        expect([x.toFixed(3), (y - sy1).toFixed(3)]).toEqual(marks0.get(key));
        checked += 1;
      }
    }
    expect(checked).toBeGreaterThan(50);
  });

  test('disaster visual padding is explicit and keeps damage radii intact', () => {
    expect(DISASTER_EFFECT_PADDING).toMatchObject({ earthquake: 2, meteor: 4, flood: 1, volcano: 3, wildfire: 2 });
    for (const [type, padding] of Object.entries(DISASTER_EFFECT_PADDING)) {
      expect(disasterEffectRadius(type, 5)).toBe(5 + padding);
      expect(disasterDamageRadius(type, 5 + padding)).toBe(5);
    }
    expect(disasterDamageRadius('earthquake', 7)).toBe(5);
    expect(disasterEffectRadius('earthquake', 5)).toBe(7);
    // Actual power path stores the same padded effect radius (brush 4 -> damage 5 -> effect 7).
    for (const [brush, damage, effectRadius] of [[1, 2, 4], [3, 4, 6], [4, 5, 7], [5, 6, 8], [7, 8, 10]]) {
      const w = createScenario('first-civilization');
      runTicks(w, 34);
      const town = w.settlements.find((a: any) => a.alive);
      applyPower(w, 'earthquake', town.x, town.y, { brush });
      const quake = w.effects.find((e: any) => e.type === 'earthquake');
      expect(quake.radius).toBe(effectRadius);
      expect(disasterDamageRadius('earthquake', quake.radius)).toBe(damage);
    }
    const natural = createScenario('first-civilization');
    runTicks(natural, 34);
    const ns = natural.settlements.find((a: any) => a.alive);
    applyDisaster(natural, 'earthquake', ns.x, ns.y, { radius: 4, source: 'nature' });
    const naturalQuake = natural.effects.find((e: any) => e.type === 'earthquake');
    expect(naturalQuake.radius).toBe(6);
    expect(disasterDamageRadius('earthquake', naturalQuake.radius)).toBe(4);
  });
});

describe('Pocket Civilization graphics phase 7 settlement ground geometry', () => {
  function makeLandWorld(size = 40) {
    const count = size * size;
    return {
      size, seed: 77, seedText: 'phase7', tick: 0,
      terrain: new Uint8Array(count).fill(TERRAIN.GRASS),
      elevation: new Uint8Array(count).fill(130),
      moisture: new Uint8Array(count).fill(120),
      fertility: new Uint8Array(count).fill(60),
      temperature: new Uint8Array(count).fill(140),
      vegetation: new Uint8Array(count).fill(80),
      roads: new Uint8Array(count),
      owner: new Uint32Array(count),
      claim: new Uint32Array(count),
      ore: new Uint8Array(count).fill(80),
      buildings: [], settlements: [], kingdoms: [], humans: [], animals: [],
      revision: { terrain: 1, vegetation: 1, structures: 1, borders: 1 },
    } as World;
  }

  test('age-of-trade towers rest on land and the cache extent contains roofs, shadows and approaches', () => {
    const world = createScenario('age-of-trade');
    runTicks(world, 10800);
    for (const name of ['Amberport', 'Copperwick']) {
      const settlement = world.settlements.find((s: any) => s.name === name);
      expect(settlement).toBeTruthy();
      const style = settlementStyle(settlement);
      const layout = wallLayout(world, settlement, style);
      expect(layout.towers.length).toBeGreaterThan(0);
      const extent = settlementGroundExtent(settlement, style, layout, world);
      expect(extent).toBeGreaterThan(style.wallR + 1.2);
      expect(extent * 2 * 32).toBeLessThan(480);
      for (const tower of layout.towers) {
        const m = towerMetrics(style, tower);
        expect(towerFootprintOnLand(world, tower.x, tower.y, m.radius)).toBe(true);
        expect(isLandCode(world.terrain[Math.floor(tower.y) * world.size + Math.floor(tower.x)])).toBe(true);
        expect(tower.y - (m.topAbove + 0.06)).toBeGreaterThanOrEqual(settlement.y - extent - 1e-6);
        expect(tower.x - (m.radius + m.roofOver + 0.08)).toBeGreaterThanOrEqual(settlement.x - extent - 1e-6);
        expect(tower.x + Math.max(m.radius + m.sideX + m.roofOver * 0.7 + 0.08, m.radius * 2.55))
          .toBeLessThanOrEqual(settlement.x + extent + 1e-6);
        expect(tower.y + Math.max(m.radius * 0.95, 0.3)).toBeLessThanOrEqual(settlement.y + extent + 1e-6);
      }
      for (const gate of layout.gates) {
        const end = gateEndpoint(settlement, style, gate);
        const start = {
          x: settlement.x + Math.cos(gate) * style.plaza * 0.52,
          y: settlement.y + Math.sin(gate) * style.plaza * 0.52,
        };
        const inside = avenueLandSegments(world, start.x, start.y, end.x, end.y, 0.08);
        expect(inside.length).toBeGreaterThan(0);
        for (const segment of inside) {
          for (const p of segment) {
            expect(isLandCode(world.terrain[Math.floor(p.y) * world.size + Math.floor(p.x)])).toBe(true);
            expect(Math.abs(p.x - settlement.x)).toBeLessThanOrEqual(extent);
            expect(Math.abs(p.y - settlement.y)).toBeLessThanOrEqual(extent);
          }
        }
        const outside = gateApproachSegments(world, settlement, style, gate);
        expect(outside.length).toBeGreaterThan(0);
        let reachesOutsideWall = false;
        for (const segment of outside) {
          for (const p of segment) {
            expect(isLandCode(world.terrain[Math.floor(p.y) * world.size + Math.floor(p.x)])).toBe(true);
            expect(Math.abs(p.x - settlement.x)).toBeLessThanOrEqual(extent);
            expect(Math.abs(p.y - settlement.y)).toBeLessThanOrEqual(extent);
            if (Math.hypot(p.x - settlement.x, p.y - settlement.y) > style.wallR + 0.5) reachesOutsideWall = true;
          }
        }
        expect(reachesOutsideWall).toBe(true);
      }
      if (name === 'Amberport') {
        // Narrow northern coast candidates are nudged inward to a land footing.
        expect(layout.towers.some((t: any) => t.adjusted)).toBe(true);
      }
    }
  });

  test('Dawnrest paths meet real gates/entrances without decorative field roads', () => {
    const world = createScenario('first-civilization');
    runTicks(world, 34);
    const settlement = world.settlements.find((s: any) => s.alive);
    const style = settlementStyle(settlement);
    expect(style.paving).toBe('earth');
    expect(style.stage).toBe(1);
    const layout = wallLayout(world, settlement, style);
    expect(layout.gates.length).toBeGreaterThan(0);
    for (const gate of layout.gates) {
      const end = gateEndpoint(settlement, style, gate);
      const start = {
        x: settlement.x + Math.cos(gate) * style.plaza * 0.45,
        y: settlement.y + Math.sin(gate) * style.plaza * 0.45,
      };
      const inside = avenueLandSegments(world, start.x, start.y, end.x, end.y, 0.08);
      expect(inside.length).toBeGreaterThan(0);
      const last = inside[inside.length - 1];
      const tip = last[last.length - 1];
      expect(Math.hypot(tip.x - end.x, tip.y - end.y)).toBeLessThan(0.12);
      // No outside stub in the starting fields: only real road tiles stop at the gate.
      expect(gateApproachSegments(world, settlement, style, gate)).toEqual([]);
      let nearestRoad = Infinity;
      for (let ty = 0; ty < world.size; ty += 1) {
        for (let tx = 0; tx < world.size; tx += 1) {
          if (!world.roads[ty * world.size + tx]) continue;
          nearestRoad = Math.min(nearestRoad, Math.hypot(tx + 0.5 - end.x, ty + 0.5 - end.y));
        }
      }
      expect(nearestRoad).toBeLessThan(0.8);
    }
  });

  test('coastal gates stay on land and river edits clip the outside approach', () => {
    const coast = createScenario('island-nations');
    const tide = coast.settlements.find((s: any) => s.name === 'Tidehold');
    const style = settlementStyle(tide);
    const layout = wallLayout(coast, tide, style);
    expect(layout.gates.length).toBeGreaterThan(0);
    for (const gate of layout.gates) {
      const end = gateEndpoint(tide, style, gate);
      const outside = gateApproachSegments(coast, tide, style, gate);
      expect(outside.length).toBeGreaterThan(0);
      const first = outside[0][0];
      expect(Math.hypot(first.x - end.x, first.y - end.y)).toBeLessThan(0.12);
      for (const segment of outside) {
        for (const p of segment) {
          expect(isLandCode(coast.terrain[Math.floor(p.y) * coast.size + Math.floor(p.x)])).toBe(true);
        }
      }
    }
    const world = makeLandWorld(40);
    const settlement = { id: 5, x: 20.5, y: 20.5, stage: 4, capital: false, alive: true };
    const cityStyle = settlementStyle(settlement);
    for (let ty = 14; ty <= 27; ty += 1) world.terrain[ty * 40 + 25] = TERRAIN.RIVER;
    const segments = gateApproachSegments(world, settlement as any, cityStyle, 0);
    expect(segments.length).toBeGreaterThan(0);
    let reachedRiver = false;
    for (const segment of segments) {
      for (const p of segment) {
        expect(isLandCode(world.terrain[Math.floor(p.y) * 40 + Math.floor(p.x)])).toBe(true);
        if (p.x >= 25) reachedRiver = true;
      }
    }
    expect(reachedRiver).toBe(false);
  });
});


describe('Pocket Civilization graphics phase 7b coastal footing and gate approaches', () => {
  function makeWorld(size, fillCode = TERRAIN.GRASS) {
    const count = size * size;
    return {
      size, seed: 77, seedText: 'phase7b', tick: 0,
      terrain: new Uint8Array(count).fill(fillCode),
      elevation: new Uint8Array(count).fill(130),
      moisture: new Uint8Array(count).fill(120),
      fertility: new Uint8Array(count).fill(60),
      temperature: new Uint8Array(count).fill(140),
      vegetation: new Uint8Array(count).fill(80),
      roads: new Uint8Array(count),
      owner: new Uint32Array(count),
      claim: new Uint32Array(count),
      ore: new Uint8Array(count).fill(80),
      buildings: [], settlements: [], kingdoms: [], humans: [], animals: [],
      revision: { terrain: 1, vegetation: 1, structures: 1, borders: 1 },
    } as World;
  }

  test('tower footprint covers plinth width and south front steps on land tiles only', () => {
    const world = makeWorld(32);
    const radius = towerMetrics({ wall: 5, gold: true }, { kind: 'stone', turret: false }).radius;
    const fp = towerFooting(radius);
    expect(fp.front).toBeGreaterThan(fp.back);
    expect(towerFootprintOnLand(world, 10.5, 10.5, radius)).toBe(true);
    // South-facing front step reaches tile row 11; turning it to water invalidates the footing.
    const frontTile = Math.floor(10.5 + fp.front) * 32 + Math.floor(10.5);
    expect(frontTile).toBe(11 * 32 + 10);
    world.terrain[frontTile] = TERRAIN.OCEAN;
    expect(towerFootprintOnLand(world, 10.5, 10.5, radius)).toBe(false);
    world.terrain[frontTile] = TERRAIN.GRASS;
    // A side tile inside the plinth width is also required.
    const sideTile = Math.floor(10.5) * 32 + Math.floor(10.5 + fp.halfWidth);
    world.terrain[sideTile] = TERRAIN.OCEAN;
    expect(towerFootprintOnLand(world, 10.5, 10.5, radius)).toBe(false);
    // Out of map is never a valid footing.
    expect(towerFootprintOnLand(world, 0.2, 0.2, radius)).toBe(false);
  });

  test('coastal tower candidates require a real footing; no centre-only fallback survives', () => {
    const world = makeWorld(32, TERRAIN.DEEP_OCEAN);
    const settlement = { id: 11, x: 16.5, y: 16.5, stage: 5, capital: true };
    const style = settlementStyle(settlement);
    // Isolated land tiles where the east gate tower centres land, but plinths cannot fit.
    world.terrain[17 * 32 + 20] = TERRAIN.GRASS;
    world.terrain[15 * 32 + 20] = TERRAIN.GRASS;
    expect(isLandCode(world.terrain[17 * 32 + 20])).toBe(true);
    const layout = wallLayout(world, settlement as any, style, [0]);
    expect(layout.towers.length).toBe(0);
    for (const tower of layout.towers) {
      const m = towerMetrics(style, tower);
      expect(towerFootprintOnLand(world, tower.x, tower.y, m.radius)).toBe(true);
    }
  });

  test('age-of-trade edits at (6,57) and (37,56) keep every tower footing valid and undo cleanly', () => {
    const world = createScenario('age-of-trade');
    runTicks(world, 10800);
    const amber = world.settlements.find((s: any) => s.id === 219);
    const copper = world.settlements.find((s: any) => s.id === 243);
    expect(amber).toBeTruthy();
    expect(copper).toBeTruthy();
    for (const [settlement, editX, editY, expectedCount, expectedEditedCount] of [
      [amber, 6, 57, 18, 18],
      [copper, 37, 56, 14, 13],
    ] as any[]) {
      const style = settlementStyle(settlement);
      const before = wallLayout(world, settlement, style);
      expect(before.towers.length).toBe(expectedCount);
      for (const t of before.towers) {
        expect(towerFootprintOnLand(world, t.x, t.y, towerMetrics(style, t).radius)).toBe(true);
      }
      const beforePositions = before.towers.map((t: any) => [t.x, t.y]);
      const saved = world.terrain.slice();
      applyPower(world, 'ocean', editX + 0.5, editY + 0.5, { brush: 1 });
      expect(world.terrain[editY * world.size + editX]).not.toBe(saved[editY * world.size + editX]);
      const edited = wallLayout(world, settlement, style);
      expect(edited.towers.length).toBe(expectedEditedCount);
      for (const t of edited.towers) {
        expect(towerFootprintOnLand(world, t.x, t.y, towerMetrics(style, t).radius)).toBe(true);
      }
      undoTerrain(world);
      expect(Array.from(world.terrain)).toEqual(Array.from(saved));
      const restored = wallLayout(world, settlement, style);
      expect(restored.towers.map((t: any) => [t.x, t.y])).toEqual(beforePositions);
    }
  });

  test('gate approaches stop at the first water break and keep clear gates and connected roads', () => {
    const world = makeWorld(32);
    const settlement = { id: 6, x: 16.5, y: 16.5, stage: 5, capital: true };
    const style = settlementStyle(settlement);
    const gates = wallLayout(world, settlement as any, style).gates;
    const east = gates.find((g: number) => Math.abs(g) < 1e-6);
    expect(east).toBeDefined();
    const clear = gateApproachSegments(world, settlement as any, style, east);
    expect(clear.length).toBe(1);
    expect(clear[0][clear[0].length - 1].x).toBeGreaterThan(22);
    // Other gates still have connected approaches in the clear control world.
    for (const g of gates.filter((a: number) => Math.abs(a - east) > 1e-6)) {
      const parts = gateApproachSegments(world, settlement as any, style, g);
      expect(parts.length).toBe(1);
      for (const p of parts[0]) {
        expect(isLandCode(world.terrain[Math.floor(p.y) * 32 + Math.floor(p.x)])).toBe(true);
      }
    }
    for (let y = 0; y < 32; y += 1) world.terrain[y * 32 + 21] = TERRAIN.RIVER;
    expect(gateApproachSegments(world, settlement as any, style, east)).toEqual([]);
    // Early hamlet road detection only counts a road connected on the gate side.
    const hamlet = { id: 9, x: 16.5, y: 16.5, stage: 1, capital: false };
    const hamletStyle = settlementStyle(hamlet);
    const hamletWorld = makeWorld(32);
    wallLayout(hamletWorld, hamlet as any, hamletStyle, [0]);
    hamletWorld.roads[16 * 32 + 19] = 1;
    expect(gateApproachSegments(hamletWorld, hamlet as any, hamletStyle, 0).length).toBe(1);
    const cutWorld = makeWorld(32);
    for (let y = 0; y < 32; y += 1) cutWorld.terrain[y * 32 + 19] = TERRAIN.RIVER;
    cutWorld.roads[16 * 32 + 20] = 1;
    expect(gateApproachSegments(cutWorld, hamlet as any, hamletStyle, 0)).toEqual([]);
  });
});

describe('Pocket Civilization graphics phase 8 gate approach tile traversal', () => {
  function makeWorld(size, fillCode = TERRAIN.GRASS) {
    const count = size * size;
    return {
      size, seed: 78, seedText: 'phase8', tick: 0,
      terrain: new Uint8Array(count).fill(fillCode),
      roads: new Uint8Array(count),
    } as any;
  }
  const allLandPoints = (world: any, parts: any[]) => {
    for (const segment of parts) {
      for (const p of segment) {
        expect(isLandCode(world.terrain[Math.floor(p.y) * world.size + Math.floor(p.x)])).toBe(true);
      }
    }
  };

  test('shallow diagonal river edit between 0.08 samples clips the connected approach without resuming', () => {
    const world = makeWorld(32);
    const settlement = { id: 6, x: 16.5, y: 16.5, stage: 5, capital: true };
    const style = settlementStyle(settlement as any);
    const angle = wallLayout(world, settlement as any, style).gates.find((g: number) => Math.abs(g - 1.6607963267948966) < 1e-6);
    expect(angle).toBeDefined();
    const end = gateEndpoint(settlement as any, style, angle);
    const crossingX = end.x + (22 - end.y) * Math.cos(angle) / Math.sin(angle);
    expect(crossingX).toBeGreaterThan(16);
    const clear = gateApproachSegments(world, settlement as any, style, angle);
    expect(clear.length).toBe(1);
    expect(clear[0].length).toBe(18);
    expect(clear[0][clear[0].length - 1].y).toBeGreaterThan(22.4);
    allLandPoints(world, clear);
    // The centerline enters (16,22) just past y=22 and leaves at y≈22.037:
    // far shorter than the old 0.08 sample spacing.
    world.terrain[22 * 32 + 16] = TERRAIN.RIVER;
    const river = gateApproachSegments(world, settlement as any, style, angle);
    expect(river.length).toBe(1);
    const last = river[0][river[0].length - 1];
    expect(last.y).toBeLessThanOrEqual(22 + 1e-8);
    expect(last.y).toBeGreaterThan(21.8);
    expect(river[0].length).toBeGreaterThan(2);
    allLandPoints(world, river);
  });

  test('corner-only tile touch continues while actual interior entry breaks, for diagonal gates', () => {
    const settlement = { id: 6, x: 16.5, y: 16.5, stage: 4, capital: false };
    const style = settlementStyle(settlement as any);
    const angle = Math.PI / 4;
    const world = makeWorld(32);
    const clear = gateApproachSegments(world, settlement as any, style, angle);
    expect(clear.length).toBe(1);
    expect(clear[0].length).toBe(18);
    const end = clear[0][clear[0].length - 1];
    expect(end.x).toBeGreaterThan(20.3);
    expect(end.y).toBeGreaterThan(20.3);
    // The line runs exactly through the lattice corner (20,20) from (19,19)
    // into (20,20); the two orthogonal neighbours are touched only at the corner.
    world.terrain[19 * 32 + 20] = TERRAIN.RIVER;
    world.terrain[20 * 32 + 19] = TERRAIN.RIVER;
    const corner = gateApproachSegments(world, settlement as any, style, angle);
    expect(corner.length).toBe(1);
    expect(corner[0].length).toBe(18);
    expect(corner[0][corner[0].length - 1].x).toBeCloseTo(end.x, 8);
    expect(corner[0][corner[0].length - 1].y).toBeCloseTo(end.y, 8);
    // Turning the diagonal tile the ray actually occupies into water breaks
    // at the tile boundary y=x=20 and does not resume.
    world.terrain[19 * 32 + 20] = TERRAIN.GRASS;
    world.terrain[20 * 32 + 19] = TERRAIN.GRASS;
    world.terrain[20 * 32 + 20] = TERRAIN.RIVER;
    const interior = gateApproachSegments(world, settlement as any, style, angle);
    expect(interior.length).toBe(1);
    const last = interior[0][interior[0].length - 1];
    expect(last.x).toBeLessThanOrEqual(20 - 1e-6);
    expect(last.y).toBeLessThanOrEqual(20 - 1e-6);
    expect(last.x).toBeGreaterThan(19.9);
    allLandPoints(world, interior);
  });

  test('vertical, reverse and westward gates clip at the first water tile boundary', () => {
    const settlement = { id: 6, x: 16.5, y: 16.5, stage: 5, capital: true };
    const style = settlementStyle(settlement as any);
    for (const [angle, waterX, waterY, axis, sign] of [
      [Math.PI / 2, 16, 22, 'y', 1],
      [-Math.PI / 2, 16, 10, 'y', -1],
      [Math.PI, 10, 16, 'x', -1],
      [0, 22, 16, 'x', 1],
    ] as any[]) {
      const world = makeWorld(32);
      const clear = gateApproachSegments(world, settlement as any, style, angle);
      expect(clear.length).toBe(1);
      expect(clear[0].length).toBe(18);
      const clearEnd = clear[0][clear[0].length - 1];
      if (axis === 'y') expect(sign > 0 ? clearEnd.y : -clearEnd.y).toBeGreaterThan(sign > 0 ? 22.5 : -10.2);
      else expect(sign > 0 ? clearEnd.x : -clearEnd.x).toBeGreaterThan(sign > 0 ? 22.2 : -10.6);
      world.terrain[waterY * 32 + waterX] = TERRAIN.RIVER;
      const clipped = gateApproachSegments(world, settlement as any, style, angle);
      expect(clipped.length).toBe(1);
      const last = clipped[0][clipped[0].length - 1];
      // Entering the water tile from the gate side stops before its near boundary.
      if (axis === 'y' && sign > 0) expect(last.y).toBeLessThanOrEqual(22 + 1e-8);
      if (axis === 'y' && sign < 0) expect(last.y).toBeGreaterThanOrEqual(11 - 1e-8);
      if (axis === 'x' && sign > 0) expect(last.x).toBeLessThanOrEqual(22 + 1e-8);
      if (axis === 'x' && sign < 0) expect(last.x).toBeGreaterThanOrEqual(11 - 1e-8);
      expect(clipped[0].length).toBeLessThan(clear[0].length);
      allLandPoints(world, clipped);
    }
  });

  test('early hamlet road detection only accepts a road connected before a shallow river break', () => {
    const hamlet = { id: 9, x: 0, y: 0, stage: 1, capital: false };
    const style = settlementStyle(hamlet as any);
    const angle = 1.6607963267948966;
    const offset = gateEndpoint(hamlet as any, style, angle);
    const wantedEnd = { x: 16.094, y: 20.0 };
    const settlement = { ...hamlet, x: wantedEnd.x - offset.x, y: wantedEnd.y - offset.y };
    const end = gateEndpoint(settlement as any, style, angle);
    expect(end.x).toBeCloseTo(wantedEnd.x, 8);
    expect(end.y).toBeCloseTo(wantedEnd.y, 8);
    // River tile (16,21) clips only ~0.044 tiles of centerline before the far bank.
    const river = () => {
      const world = makeWorld(32);
      world.terrain[21 * 32 + 16] = TERRAIN.RIVER;
      return world;
    };
    const open = makeWorld(32);
    expect(gateApproachSegments(open, settlement as any, style, angle)).toEqual([]);
    const connected = river();
    connected.roads[20 * 32 + 16] = 1;
    const approach = gateApproachSegments(connected, settlement as any, style, angle);
    expect(approach.length).toBe(1);
    expect(approach[0][approach[0].length - 1].y).toBeLessThan(21);
    allLandPoints(connected, approach);
    // A road tile reached only after the missed thin crossing is not connected.
    const farBank = river();
    farBank.roads[21 * 32 + 15] = 1;
    expect(gateApproachSegments(farBank, settlement as any, style, angle)).toEqual([]);
  });
});

describe('Pocket Civilization graphics phase 8b trade layout', () => {
  function makeTradeWorld() {
    const settlements = new Map([
      [1, { id: 1, name: 'One', x: 10, y: 10, alive: true, kingdomId: 10 }],
      [2, { id: 2, name: 'Two', x: 20, y: 20, alive: true, kingdomId: 10 }],
      [3, { id: 3, name: 'Three', x: 30, y: 30, alive: true, kingdomId: 10 }],
      [4, { id: 4, name: 'Dead', x: 25, y: 25, alive: false, kingdomId: 10 }],
      [5, { id: 5, name: 'Enemy', x: 15, y: 15, alive: true, kingdomId: 20 }],
      [6, { id: 6, name: 'FarA', x: 5000, y: 5000, alive: true, kingdomId: 10 }],
      [7, { id: 7, name: 'FarB', x: 5200, y: 5100, alive: true, kingdomId: 10 }],
    ]);
    const kingdoms = new Map([
      [10, { id: 10, color: '#4f8fca', active: true, relations: { 20: { state: 'peace', score: 0 } } }],
      [20, { id: 20, color: '#d95f4b', active: true, relations: { 10: { state: 'peace', score: 0 } } }],
    ]);
    const buildings = new Map([[101, { id: 101, settlementId: 2 }]]);
    const humans = new Map([[201, { id: 201, homeId: 3 }]]);
    return {
      tradeRoutes: [
        { id: 3, a: 2, b: 3, active: true },
        { id: 1, a: 1, b: 2, active: true },
        { id: 2, a: 1, b: 3, active: false },
        { id: 4, a: 1, b: 4, active: true },
        { id: 6, a: 6, b: 7, active: true },
      ],
      maps: { settlements, kingdoms, buildings, humans },
    } as any;
  }
  const view = { width: 390, height: 844, ox: 0, oy: 0, zoom: 1 };

  test('selectedSettlementId resolves settlement, building and resident selections once', () => {
    const world = makeTradeWorld();
    expect(selectedSettlementId(world, null)).toBe(0);
    expect(selectedSettlementId(world, { type: 'settlement', id: 2 })).toBe(2);
    expect(selectedSettlementId(world, { type: 'building', id: 101 })).toBe(2);
    expect(selectedSettlementId(world, { type: 'human', id: 201 })).toBe(3);
    expect(selectedSettlementId(world, { type: 'human', id: 999 })).toBe(0);
    expect(selectedSettlementId(world, { type: 'kingdom', id: 10 })).toBe(0);
    expect(selectedSettlementId(world, { type: 'tile', x: 1, y: 2 })).toBe(0);
    expect(selectedSettlementId({ maps: {} }, { type: 'building', id: 1 })).toBe(0);
  });

  test('settlementsAtWar detects war in either relation direction and ignores missing kingdoms', () => {
    const world = makeTradeWorld();
    const a = world.maps.settlements.get(1);
    const b = world.maps.settlements.get(5);
    expect(settlementsAtWar(world, a, b)).toBe(false);
    world.maps.kingdoms.get(10).relations[20].state = 'war';
    expect(settlementsAtWar(world, a, b)).toBe(true);
    world.maps.kingdoms.get(10).relations[20].state = 'peace';
    world.maps.kingdoms.get(20).relations[10].state = 'war';
    expect(settlementsAtWar(world, a, b)).toBe(true);
    world.maps.kingdoms.get(20).relations[10].state = 'peace';
    expect(settlementsAtWar(world, a, { id: 8, kingdomId: 0 })).toBe(false);
    expect(settlementsAtWar(world, a, { id: 9, kingdomId: 99 })).toBe(false);
  });

  test('layoutTradeRoutes filters hidden routes, sorts by id, and is neutral to array order and a/b swaps', () => {
    const world = makeTradeWorld();
    const layout = layoutTradeRoutes(world, null, view);
    expect(layout.hasIncident).toBe(false);
    expect(layout.routes.map((entry: any) => entry.route.id)).toEqual([1, 3]);
    expect(layout.routes.every((entry: any) => entry.incident === false)).toBe(true);
    // A route between two kingdoms becomes visible at peace and hides immediately at war.
    world.tradeRoutes.push({ id: 5, a: 1, b: 5, active: true });
    const peaceIds = layoutTradeRoutes(world, null, view).routes.map((entry: any) => entry.route.id);
    expect(peaceIds).toEqual([1, 3, 5]);
    world.maps.kingdoms.get(10).relations[20].state = 'war';
    expect(layoutTradeRoutes(world, null, view).routes.map((entry: any) => entry.route.id)).toEqual([1, 3]);
    world.maps.kingdoms.get(10).relations[20].state = 'peace';
    // Reversed array order and swapped a/b produce identical sorted geometry.
    world.tradeRoutes = world.tradeRoutes.filter((route: any) => route.id !== 5);
    const base = layoutTradeRoutes(world, null, view);
    const geometry = (entryLayout: any) => ({
      hasIncident: entryLayout.hasIncident,
      routes: entryLayout.routes.map((entry: any) => ({
        id: entry.route.id, incident: entry.incident,
        x1: entry.x1, y1: entry.y1, x2: entry.x2, y2: entry.y2,
        cx: entry.cx, cy: entry.cy,
      })),
      nodes: entryLayout.nodes.map((node: any) => [node.settlement.id, node.emphasis]),
    });
    world.tradeRoutes = [...world.tradeRoutes].reverse();
    expect(geometry(layoutTradeRoutes(world, null, view))).toEqual(geometry(base));
    world.tradeRoutes = world.tradeRoutes.map((route: any) => ({ ...route, a: route.b, b: route.a }));
    expect(geometry(layoutTradeRoutes(world, null, view))).toEqual(geometry(base));
  });

  test('selection marks direct routes and endpoint nodes; isolated selection keeps base weights', () => {
    const world = makeTradeWorld();
    const layout = layoutTradeRoutes(world, { type: 'settlement', id: 1 }, view);
    expect(layout.hasIncident).toBe(true);
    expect(layout.routes.map((entry: any) => [entry.route.id, entry.incident])).toEqual([[1, true], [3, false]]);
    expect(layout.nodes.map((node: any) => [node.settlement.id, node.emphasis])).toEqual([
      [1, true], [2, true], [3, false],
    ]);
    const isolated = layoutTradeRoutes(world, { type: 'settlement', id: 5 }, view);
    expect(isolated.hasIncident).toBe(false);
    expect(isolated.nodes.every((node: any) => node.emphasis === false)).toBe(true);
    const building = layoutTradeRoutes(world, { type: 'building', id: 101 }, view);
    expect(building.routes.map((entry: any) => [entry.route.id, entry.incident])).toEqual([[1, true], [3, true]]);
    const human = layoutTradeRoutes(world, { type: 'human', id: 201 }, view);
    expect(human.routes.map((entry: any) => [entry.route.id, entry.incident])).toEqual([[1, false], [3, true]]);
    expect(selectedSettlementId(world, { type: 'tile', x: 1, y: 1 })).toBe(0);
  });

  test('tradeRouteCurve canonicalizes screen endpoint order and stays symmetric under a/b swap', () => {
    const entry = {
      route: { id: 7, a: 2, b: 1 },
      ax: 200, ay: 80, bx: 40, by: 300,
    };
    const curve = tradeRouteCurve(entry, 6.2);
    expect([curve.x1, curve.y1, curve.x2, curve.y2]).toEqual([40, 300, 200, 80]);
    const swapped = tradeRouteCurve({ ...entry, route: { ...entry.route, a: 1, b: 2 } }, 6.2);
    expect(swapped).toEqual(curve);
    const vertical = tradeRouteCurve({ route: { id: 1, a: 1, b: 2 }, ax: 50, ay: 20, bx: 50, by: 70 }, 8);
    expect([vertical.x1, vertical.y1, vertical.x2, vertical.y2]).toEqual([50, 20, 50, 70]);
    // Sign uses (a+b+id) parity: deterministic and independent of a/b order.
    const odd = tradeRouteCurve({ route: { id: 2, a: 1, b: 2 }, ax: 0, ay: 0, bx: 100, by: 0 }, 4);
    const even = tradeRouteCurve({ route: { id: 1, a: 1, b: 2 }, ax: 0, ay: 0, bx: 100, by: 0 }, 4);
    expect(Math.sign(odd.cy)).toBe(-Math.sign(even.cy));
  });

  test('tradePassAlpha cross-fades above and below passes across the transition band', () => {
    expect(tradePassAlpha('trade', 6.2)).toEqual({ above: 1, below: 0 });
    expect(tradePassAlpha('trade', 7)).toEqual({ above: 1, below: 0 });
    const start = tradePassAlpha('trade', 7.5);
    expect(start.above).toBeCloseTo(0.75, 8);
    expect(start.below).toBeCloseTo(0.25, 8);
    const mid = tradePassAlpha('trade', 8);
    expect(mid.above).toBeCloseTo(0.5, 8);
    expect(mid.below).toBeCloseTo(0.5, 8);
    const end = tradePassAlpha('trade', 8.5);
    expect(end.above).toBeCloseTo(0.25, 8);
    expect(end.below).toBeCloseTo(0.75, 8);
    expect(tradePassAlpha('trade', 9)).toEqual({ above: 0, below: 1 });
    expect(tradePassAlpha('trade', 26)).toEqual({ above: 0, below: 1 });
    let previous = 1;
    for (let z = 7; z <= 9.001; z += 0.05) {
      const alpha = tradePassAlpha('trade', Number(z.toFixed(3)));
      expect(alpha.above).toBeLessThanOrEqual(previous + 1e-9);
      expect(alpha.above).toBeGreaterThanOrEqual(0);
      expect(alpha.below).toBeCloseTo(1 - alpha.above, 8);
      previous = alpha.above;
    }
    for (const overlay of ['natural', 'kingdoms', 'population']) {
      for (const zoom of [6.2, 7.5, 8, 8.5, 26]) {
        expect(tradePassAlpha(overlay, zoom)).toEqual({ above: 0, below: 1 });
      }
    }
  });

  test('weakRouteStyle is one halo-free core; tradeRouteStyles exposes fixed palette trade styles', () => {
    const weak = weakRouteStyle(6.2);
    expect(weak.core).toBe(TRADE_PALETTE.weak.core);
    expect(weak.coreWidth).toBeGreaterThan(0);
    expect(weak.halo).toBeFalsy();
    expect(weak.glow).toBeFalsy();
    const trade = tradeRouteStyles(6.2);
    expect(trade.base.halo).toBe(TRADE_PALETTE.trade.base.halo);
    expect(trade.base.core).toBe(TRADE_PALETTE.trade.base.core);
    expect(trade.dim.halo).toBe(TRADE_PALETTE.trade.dim.halo);
    expect(trade.dim.core).toBe(TRADE_PALETTE.trade.dim.core);
    expect(trade.strong.halo).toBe(TRADE_PALETTE.trade.strong.halo);
    expect(trade.strong.core).toBe(TRADE_PALETTE.trade.strong.core);
    expect(trade.strong.glow).toBe(TRADE_PALETTE.trade.strong.glow);
    for (const style of [trade.base, trade.dim, trade.strong]) {
      expect(style.dash.length).toBe(2);
      expect(style.dash.every((value: number) => value > 0)).toBe(true);
      expect(style.haloWidth).toBeGreaterThan(style.coreWidth);
    }
    expect(trade.strong.glowWidth).toBeGreaterThan(trade.strong.haloWidth);
    expect(tradeRouteStyles(26).base.coreWidth).toBeGreaterThanOrEqual(tradeRouteStyles(6.2).base.coreWidth);
    const nodes = tradeNodeMetrics(6.2);
    expect(nodes.baseR).toBeGreaterThan(0);
    expect(nodes.strongR).toBeGreaterThan(nodes.baseR);
    expect(nodes.dimAlpha).toBeGreaterThan(0);
    expect(nodes.dimAlpha).toBeLessThanOrEqual(1);
    expect(nodes.emphasisRingOffset).toBeGreaterThan(0);
    expect(nodes.emphasisHaloWidth).toBeGreaterThan(0);
    expect(nodes.rimEmphasisWidth).toBeGreaterThan(nodes.rimWidth);
    expect(tradeNodeMetrics(26).baseR).toBeGreaterThanOrEqual(tradeNodeMetrics(6.2).baseR);
  });

  test('collectTradeNodes deduplicates endpoints, ORs emphasis and sorts by settlement id', () => {
    const a = { id: 3 };
    const b = { id: 1 };
    const c = { id: 2 };
    const nodes = collectTradeNodes([
      { a, b, incident: false },
      { a, b: c, incident: true },
    ]);
    expect(nodes.map((node: any) => [node.settlement.id, node.emphasis])).toEqual([
      [1, false], [2, true], [3, true],
    ]);
  });
});
