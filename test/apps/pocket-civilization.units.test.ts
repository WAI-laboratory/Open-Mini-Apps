import { createCampaignWorld, createScenario } from '../../apps/pocket-civilization/src/engine/scenarios.js';
import { runTicks, stepWorld } from '../../apps/pocket-civilization/src/engine/sim.js';
import {
  serializeWorld, deserializeWorld,
} from '../../apps/pocket-civilization/src/engine/serialize.js';
import {
  TURN_TICKS, isLead, isPlayer, playerKingdom, cleanCampaign,
} from '../../apps/pocket-civilization/src/engine/campaign-state.js';
import {
  sciencePerTurn, cityProduction, productionOptions, setProduction, productionStatus, buyProduction,
  pendingDecisions, completeTurn, diplomacyOptions, victoryStatus, researchOptions, setResearch,
} from '../../apps/pocket-civilization/src/engine/campaign.js';
import {
  UNIT_INFO, createUnit, reachableTiles, pathPreview, moveUnit, setStance, citySite,
  suggestedSites, hasSuggestedSite, cityOfUnit, foundCity, attackPreview, attackTargets, attack, cityDefense, unitsTurn,
} from '../../apps/pocket-civilization/src/engine/units.js';
import {
  revealAround, revealTerritory, isExplored, isVisible, refreshVision, metKingdoms,
} from '../../apps/pocket-civilization/src/engine/fog.js';
import { findPath, tileCost } from '../../apps/pocket-civilization/src/engine/pathfinding.js';
import {
  activeSettlements, totalPopulation, distance, createHuman, ageOf,
} from '../../apps/pocket-civilization/src/engine/entities.js';
import {
  addBuildingInstantly, updatePopulation, assignJobs, setSettlementKingdom, settlementTick, foundSettlement,
  abandonSettlement,
} from '../../apps/pocket-civilization/src/engine/settlements.js';
import { countBuildings } from '../../apps/pocket-civilization/src/engine/buildings.js';
import { ensureRelation, declareWar } from '../../apps/pocket-civilization/src/engine/diplomacy.js';
import { collapseKingdom } from '../../apps/pocket-civilization/src/engine/kingdoms.js';
import { totalTech } from '../../apps/pocket-civilization/src/engine/technology.js';
import { TERRAIN, isLandCode, DAYS_PER_YEAR } from '../../apps/pocket-civilization/src/engine/terrain.js';
import { humanTick } from '../../apps/pocket-civilization/src/engine/agents.js';
import { drawUnitOverlay } from '../../apps/pocket-civilization/src/engine/unit-art.js';
import { regionLoops } from '../../apps/pocket-civilization/src/engine/region-path.js';

type World = any;

const love = (world: World) => playerKingdom(world)!;

function capitalOf(world: World, kingdom: any) {
  return world.maps.settlements.get(kingdom.capitalId);
}

function rivalsOf(world: World) {
  return world.kingdoms.filter((kingdom: any) => kingdom.active && !isPlayer(world, kingdom.id));
}

function playTurn(world: World) {
  runTicks(world, TURN_TICKS);
  return completeTurn(world);
}

function indexOfTile(world: World, x: number, y: number) {
  return y * world.size + x;
}

function passable(world: World, x: number, y: number) {
  if (x < 0 || y < 0 || x >= world.size || y >= world.size) return false;
  return Number.isFinite(tileCost(world.terrain[indexOfTile(world, x, y)]));
}

function clearArea(world: World, cx: number, cy: number, radius: number, code = TERRAIN.GRASS) {
  for (let dy = -radius; dy <= radius; dy += 1) {
    for (let dx = -radius; dx <= radius; dx += 1) {
      const x = cx + dx;
      const y = cy + dy;
      if (x < 1 || y < 1 || x >= world.size - 1 || y >= world.size - 1) continue;
      world.terrain[indexOfTile(world, x, y)] = code;
    }
  }
}

function makeWar(world: World, a: any, b: any) {
  ensureRelation(world, a, b);
  for (const [from, to] of [[a, b], [b, a]]) {
    from.relations[to.id].state = 'war';
    from.relations[to.id].score = -70;
    from.relations[to.id].since = world.tick;
    from.relations[to.id].warStart = world.tick;
  }
  a.atWar = true;
  b.atWar = true;
}

function meetAll(world: World) {
  for (const rival of rivalsOf(world)) {
    if (!world.campaign.met.includes(rival.id)) world.campaign.met.push(rival.id);
  }
}

function addAdults(world: World, settlement: any, kingdom: any, count: number) {
  for (let i = 0; i < count; i += 1) {
    createHuman(world, {
      x: settlement.x,
      y: settlement.y,
      age: 22 + (i % 9),
      sex: i % 2 === 0 ? 'f' : 'm',
      homeId: settlement.id,
      kingdomId: kingdom.id,
    });
  }
  updatePopulation(world, settlement);
  assignJobs(world, settlement);
}

function makeSecondCity(world: World, player: any, capital: any, resources: any = { food: 30, wood: 0, stone: 0, iron: 0 }) {
  const x = Math.max(2, Math.min(world.size - 3, Math.floor(capital.x) + 10));
  const y = Math.max(2, Math.min(world.size - 3, Math.floor(capital.y)));
  const founders = [0, 1, 2].map((index) => createHuman(world, {
    x, y, age: 22 + index, sex: index === 1 ? 'm' : 'f', homeId: 0, kingdomId: player.id,
  }));
  return foundSettlement(world, {
    x, y, founders, kingdomId: player.id, resources, starter: ['farm'],
  });
}

function finishSettlersNow(world: World, settlement: any, entry: any) {
  entry.saved = entry.saved || {};
  entry.saved.settlers = UNIT_INFO.settlers.work - 0.001;
  if (!entry.started) {
    entry.started = true;
    settlement.resources.food = Math.max(0, (settlement.resources.food || 0) - UNIT_INFO.settlers.cost.food);
    settlement.resources.wood = Math.max(0, (settlement.resources.wood || 0) - UNIT_INFO.settlers.cost.wood);
  }
  world.tick = Math.max(world.tick, 95);
  settlementTick(world, settlement);
}

function produceUnit(world: World, settlement: any, item: string) {
  if (item === 'settlers' && settlement.population < UNIT_INFO.settlers.minPopulation) {
    addAdults(world, settlement, love(world), UNIT_INFO.settlers.minPopulation - settlement.population + 1);
  }
  expect(setProduction(world, settlement.id, item)).toBe(true);
  const predicted = productionStatus(world, settlement.id).turns;
  let turns = 0;
  while (world.campaign.production[settlement.id]?.item === item && turns < 40) {
    playTurn(world);
    turns += 1;
  }
  return { turns, predicted };
}

describe('pocket civilization units engine', () => {
  describe('movement and pathfinding', () => {
    test('reachable tiles are passable, cost at most moves, and pathable; forest and river cost more', () => {
      const world = createCampaignWorld({ seed: 'unit-reach' });
      const player = love(world);
      const capital = capitalOf(world, player);
      const cx = Math.floor(capital.x) + 2;
      const cy = Math.floor(capital.y);
      clearArea(world, cx, cy, 9);
      const unit = createUnit(world, 'scout', player.id, cx, cy);
      const moves = UNIT_INFO.scout.moves;
      const start = indexOfTile(world, cx, cy);
      const reachable = reachableTiles(world, unit.id);
      expect(reachable.size).toBeGreaterThan(10);
      for (const [index, cost] of reachable.entries()) {
        expect(index).not.toBe(start);
        expect(cost).toBeLessThanOrEqual(moves + 1e-6);
        expect(cost).toBeGreaterThan(0);
        const x = index % world.size;
        const y = Math.floor(index / world.size);
        expect(passable(world, x, y)).toBe(true);
        expect(isLandCode(world.terrain[index]) || world.terrain[index] === TERRAIN.RIVER).toBe(true);
        expect(findPath(world, start, index)).not.toBeNull();
      }
      expect(reachable.has(indexOfTile(world, cx + 1, cy))).toBe(true);
      expect(reachable.has(indexOfTile(world, cx + moves + 2, cy))).toBe(false);

      const targetX = cx + 7;
      const target = indexOfTile(world, targetX, cy);
      const grassCost = reachable.get(target);
      expect(grassCost).toBeDefined();
      for (let dx = 1; dx <= 7; dx += 1) world.terrain[indexOfTile(world, cx + dx, cy)] = TERRAIN.FOREST;
      const forestCost = reachableTiles(world, unit.id).get(target);
      expect(forestCost === undefined || forestCost > grassCost).toBe(true);
      for (let dx = 1; dx <= 7; dx += 1) world.terrain[indexOfTile(world, cx + dx, cy)] = TERRAIN.RIVER;
      const riverCost = reachableTiles(world, unit.id).get(target);
      expect(riverCost === undefined || riverCost > forestCost).toBe(true);
      for (let dx = 1; dx <= 7; dx += 1) world.terrain[indexOfTile(world, cx + dx, cy)] = TERRAIN.DEEP_OCEAN;
      expect(reachableTiles(world, unit.id).has(target)).toBe(false);
    }, 30000);

    test('a distant goal arrives exactly on the turn pathPreview promises', () => {
      const world = createCampaignWorld({ seed: 'unit-far-goal' });
      const player = love(world);
      const capital = capitalOf(world, player);
      const cx = Math.floor(capital.x) + 3;
      const cy = Math.floor(capital.y) + 3;
      clearArea(world, cx, cy, 26);
      const unit = createUnit(world, 'scout', player.id, cx, cy);
      const targetX = cx + 23;
      const targetIndex = indexOfTile(world, targetX, cy);
      const preview = pathPreview(world, unit.id, targetIndex);
      expect(preview).toBeTruthy();
      expect(preview.path.length).toBe(23);
      expect(preview.turns).toBe(3);
      const startTurn = world.campaign.turn;
      const moved = moveUnit(world, unit.id, targetIndex);
      expect(moved.ok).toBe(true);
      expect(moved.reason).toBeNull();
      expect(unit.x).toBe(cx + UNIT_INFO.scout.moves);
      expect(unit.goal).toBe(targetIndex);
      for (let i = 0; i < preview.turns - 2; i += 1) playTurn(world);
      expect(unit.x).toBeLessThan(targetX);
      expect(unit.goal).toBe(targetIndex);
      playTurn(world);
      expect(unit.x).toBe(targetX);
      expect(unit.y).toBe(cy);
      expect(unit.goal).toBeNull();
      expect(world.campaign.turn - startTurn).toBe(preview.turns - 1);
    }, 40000);

    test('movement rejects water, same-side occupancy, and foreign cities at peace; clears a blocked goal', () => {
      const world = createCampaignWorld({ seed: 'unit-move-rules' });
      const player = love(world);
      const rival = rivalsOf(world)[0];
      const capital = capitalOf(world, player);
      const rivalCapital = capitalOf(world, rival);
      const cx = Math.floor(capital.x) + 3;
      const cy = Math.floor(capital.y) + 2;
      clearArea(world, cx, cy, 12);
      const unit = createUnit(world, 'scout', player.id, cx, cy);
      const other = createUnit(world, 'warriors', player.id, cx + 1, cy);
      const water = indexOfTile(world, cx + 2, cy);
      world.terrain[water] = TERRAIN.SHALLOW;
      expect(moveUnit(world, unit.id, water).ok).toBe(false);
      expect(moveUnit(world, unit.id, indexOfTile(world, cx + 1, cy)).ok).toBe(false);
      expect(unit.x).toBe(cx);
      // The rival capital and two tiles around it are off limits while at peace.
      const rx = Math.floor(rivalCapital.x);
      const ry = Math.floor(rivalCapital.y);
      clearArea(world, rx, ry, 8);
      const nearRival = createUnit(world, 'scout', player.id, rx + 5, ry);
      expect(moveUnit(world, nearRival.id, indexOfTile(world, rx + 2, ry)).ok).toBe(false);
      expect(nearRival.x).toBe(rx + 5);
      makeWar(world, player, rival);
      expect(moveUnit(world, nearRival.id, indexOfTile(world, rx + 2, ry)).ok).toBe(true);
      // A goal whose path disappears is dropped at the next turn.
      const blocked = createUnit(world, 'scout', player.id, cx - 4, cy);
      clearArea(world, cx - 4, cy, 8);
      const goal = indexOfTile(world, cx - 4 + 15, cy);
      expect(moveUnit(world, blocked.id, goal).ok).toBe(true);
      expect(blocked.goal).toBe(goal);
      // Seal progress with a wall of ocean across the map row.
      for (let y = 0; y < world.size; y += 1) {
        const x = cx - 4 + 12;
        if (x >= 0 && x < world.size) world.terrain[indexOfTile(world, x, y)] = TERRAIN.DEEP_OCEAN;
      }
      playTurn(world);
      expect(blocked.goal).toBeNull();
      expect(blocked.stance).toBe('ready');
    }, 40000);

    test('setStance switches between valid stances only', () => {
      const world = createCampaignWorld({ seed: 'unit-stance' });
      const unit = world.units.find((candidate: any) => isPlayer(world, candidate.kingdomId));
      expect(unit).toBeTruthy();
      expect(setStance(world, unit.id, 'fortified')).toBe(true);
      expect(unit.stance).toBe('fortified');
      expect(setStance(world, unit.id, 'exploring')).toBe(true);
      expect(unit.stance).toBe('exploring');
      expect(setStance(world, unit.id, 'skipped')).toBe(true);
      expect(unit.stance).toBe('skipped');
      expect(setStance(world, unit.id, 'dancing')).toBe(false);
      expect(unit.stance).toBe('skipped');
    }, 30000);
  });

  describe('city sites and settlers', () => {
    test('citySite accepts good land and returns each refusal reason', () => {
      const world = createCampaignWorld({ seed: 'unit-sites' });
      const player = love(world);
      const capital = capitalOf(world, player);
      const cx = Math.floor(capital.x);
      const cy = Math.floor(capital.y);

      const waterIndex = indexOfTile(world, 1, 1);
      world.terrain[waterIndex] = TERRAIN.SHALLOW;
      expect(citySite(world, 1, 1)).toMatchObject({ ok: false, reason: 'water' });

      const mountainX = cx + 20;
      const mountainY = cy;
      if (mountainX >= world.size) throw new Error('bad test coordinates');
      world.terrain[indexOfTile(world, mountainX, mountainY)] = TERRAIN.MOUNTAIN;
      expect(citySite(world, mountainX, mountainY)).toMatchObject({ ok: false, reason: 'mountain' });

      let closeTile = null;
      for (let r = 4; r <= 8 && !closeTile; r += 1) {
        for (let dy = -r; dy <= r && !closeTile; dy += 1) {
          for (let dx = -r; dx <= r; dx += 1) {
            if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
            const x = cx + dx;
            const y = cy + dy;
            if (x < 1 || y < 1 || x >= world.size - 1 || y >= world.size - 1) continue;
            const index = indexOfTile(world, x, y);
            world.terrain[index] = TERRAIN.GRASS;
            world.claim[index] = 0;
            world.owner[index] = 0;
            if (distance(x + 0.5, y + 0.5, capital.x, capital.y) < 8.5) {
              closeTile = { x, y };
              break;
            }
          }
        }
      }
      expect(closeTile).toBeTruthy();
      expect(citySite(world, closeTile!.x, closeTile!.y)).toMatchObject({ ok: false, reason: 'tooClose' });

      let farTile = null;
      for (let y = 2; y < world.size - 2 && !farTile; y += 1) {
        for (let x = 2; x < world.size - 2; x += 1) {
          const index = indexOfTile(world, x, y);
          const okDist = activeSettlements(world).every((s: any) => distance(x + 0.5, y + 0.5, s.x, s.y) >= 10);
          if (!okDist) continue;
          world.terrain[index] = TERRAIN.GRASS;
          world.claim[index] = 0;
          world.owner[index] = player.id;
          farTile = { x, y, index };
          break;
        }
      }
      expect(farTile).toBeTruthy();
      expect(citySite(world, farTile!.x, farTile!.y)).toMatchObject({ ok: false, reason: 'own' });
      world.owner[farTile!.index] = rivalsOf(world)[0].id;
      expect(citySite(world, farTile!.x, farTile!.y)).toMatchObject({ ok: false, reason: 'owned' });
      world.owner[farTile!.index] = 0;
      world.claim[farTile!.index] = 0;
      const good = citySite(world, farTile!.x, farTile!.y);
      expect(good.ok).toBe(true);
      expect(good.reason).toBeNull();
      expect(typeof good.score).toBe('number');
      expect(good.score).toBeGreaterThan(-100);

      const sites = suggestedSites(world, createUnit(world, 'scout', player.id, cx + 3, cy).id, 3);
      expect(sites.length).toBeGreaterThan(0);
      expect(sites.length).toBeLessThanOrEqual(3);
      for (const site of sites) {
        expect(citySite(world, site.x, site.y).ok).toBe(true);
        expect(Number.isInteger(site.x)).toBe(true);
        expect(Number.isInteger(site.y)).toBe(true);
      }
      for (let i = 1; i < sites.length; i += 1) expect(sites[i - 1].score).toBeGreaterThanOrEqual(sites[i].score);
    }, 30000);

    test('producing settlers removes three people, makes a unit, and founding a city preserves the people', () => {
      const world = createCampaignWorld({ seed: 'unit-settler' });
      const player = love(world);
      const capital = capitalOf(world, player);
      addAdults(world, capital, player, 4);
      const beforeHumans = world.humans.filter((h: any) => h.alive).length;
      expect(setProduction(world, capital.id, 'settlers')).toBe(true);
      expect(capital.resources.food).toBe(30 - UNIT_INFO.settlers.cost.food);
      expect(capital.resources.wood).toBe(24 - UNIT_INFO.settlers.cost.wood);
      expect(capital.pendingBuild).toBeFalsy();
      const status = productionStatus(world, capital.id);
      expect(status.work).toBe(UNIT_INFO.settlers.work);
      const beforePopulation = capital.population;
      finishSettlersNow(world, capital, world.campaign.production[capital.id]);
      const settler = world.units.find((unit: any) => unit.type === 'settlers' && unit.kingdomId === player.id);
      expect(settler).toBeTruthy();
      expect(settler.people).toHaveLength(3);
      expect(capital.population).toBe(beforePopulation - 3);
      expect(world.humans.filter((h: any) => h.alive).length).toBe(beforeHumans);
      const peopleIds = [...settler.people];
      for (const id of peopleIds) {
        const human = world.maps.humans.get(id);
        expect(human).toBeTruthy();
        expect(human.homeId).toBe(0);
      }
      expect(settler.x).toBeGreaterThanOrEqual(0);
      expect(settler.y).toBeGreaterThanOrEqual(0);
      expect(passable(world, settler.x, settler.y)).toBe(true);
      const built = world.events.find((event: any) => event.key === 'unitBuilt'
        && event.params.settlement === capital.name
        && event.params.unit === 'settlers');
      expect(built).toBeTruthy();

      const sites = suggestedSites(world, settler.id, 3);
      expect(sites.length).toBeGreaterThan(0);
      settler.x = sites[0].x;
      settler.y = sites[0].y;
      // Move the three people with the unit so the people count is exact.
      const claimed = foundCity(world, settler.id);
      expect(claimed.ok).toBe(true);
      expect(claimed.reason).toBeNull();
      expect(typeof claimed.settlementId).toBe('number');
      const founded = world.maps.settlements.get(claimed.settlementId);
      expect(founded).toBeTruthy();
      expect(founded.kingdomId).toBe(player.id);
      expect(founded.population).toBe(3);
      expect(founded.resources.food).toBe(12);
      expect(founded.resources.wood).toBe(10);
      expect(countBuildings(world, founded, 'farm')).toBe(1);
      for (const id of peopleIds) expect(world.maps.humans.get(id).homeId).toBe(founded.id);
      expect(world.units.some((unit: any) => unit.id === settler.id)).toBe(false);
      expect(world.humans.filter((h: any) => h.alive).length).toBe(beforeHumans);
    }, 40000);

    test('settlers wait just before completion while population is below the minimum', () => {
      const world = createCampaignWorld({ seed: 'unit-settler-wait' });
      const player = love(world);
      const capital = capitalOf(world, player);
      addAdults(world, capital, player, 3);
      expect(capital.population).toBeGreaterThanOrEqual(UNIT_INFO.settlers.minPopulation);
      expect(setProduction(world, capital.id, 'settlers')).toBe(true);
      const entry = world.campaign.production[capital.id];
      entry.started = true;
      entry.saved = { settlers: UNIT_INFO.settlers.work - 0.001 };
      // Drop population below 14 without completing the unit.
      const victims = [];
      for (const human of world.humans) {
        if (human.alive && human.homeId === capital.id) victims.push(human);
      }
      for (const human of victims.slice(-4)) {
        human.alive = false;
      }
      for (let i = world.humans.length - 1; i >= 0; i -= 1) {
        if (world.humans[i].alive === false) world.humans.splice(i, 1);
      }
      updatePopulation(world, capital);
      expect(capital.population).toBeLessThan(UNIT_INFO.settlers.minPopulation);
      world.tick = 95;
      settlementTick(world, capital);
      expect(world.units.some((unit: any) => unit.type === 'settlers' && unit.kingdomId === player.id)).toBe(false);
      expect(entry.item).toBe('settlers');
      expect(entry.saved.settlers).toBeLessThan(UNIT_INFO.settlers.work);
      expect(entry.saved.settlers).toBeGreaterThan(UNIT_INFO.settlers.work - 1);
      addAdults(world, capital, player, 4);
      expect(settlementTick(world, capital)).toBeUndefined();
      settleNextTick(world, capital);
      expect(world.units.some((unit: any) => unit.type === 'settlers' && unit.kingdomId === player.id)).toBe(true);
      expect(world.campaign.production[capital.id]).toBeUndefined();
    }, 40000);

    test('a moving settler keeps the same people through a save round-trip and founds with them', () => {
      const world = createCampaignWorld({ seed: 'unit-settler-save' });
      const player = love(world);
      const capital = capitalOf(world, player);
      addAdults(world, capital, player, 4);
      expect(setProduction(world, capital.id, 'settlers')).toBe(true);
      finishSettlersNow(world, capital, world.campaign.production[capital.id]);
      const settler = world.units.find((unit: any) => unit.type === 'settlers' && unit.kingdomId === player.id);
      const site = suggestedSites(world, settler.id, 1)[0];
      expect(site).toBeTruthy();
      const siteIndex = indexOfTile(world, site.x, site.y);
      // Start moving; if the site is already within reach it is still a valid round-trip test.
      moveUnit(world, settler.id, siteIndex);
      const peopleBefore = [...settler.people];
      const payload = serializeWorld(world);
      const loaded = deserializeWorld(payload).world;
      const loadedUnit = loaded.units.find((unit: any) => unit.id === settler.id);
      expect(loadedUnit).toBeTruthy();
      expect(loadedUnit.people).toEqual(peopleBefore);
      for (const id of peopleBefore) expect(loaded.maps.humans.get(id)).toBeTruthy();
      loadedUnit.x = site.x;
      loadedUnit.y = site.y;
      loadedUnit.goal = null;
      const result = foundCity(loaded, loadedUnit.id);
      expect(result.ok).toBe(true);
      const founded = loaded.maps.settlements.get(result.settlementId);
      expect(founded.population).toBe(3);
      for (const id of peopleBefore) {
        expect(founded.kingdomId).toBe(loadedUnit.kingdomId);
        expect(loaded.maps.humans.get(id).homeId).toBe(founded.id);
      }
    }, 50000);

    test('foundCity refuses illegal spots with the citySite reasons', () => {
      const world = createCampaignWorld({ seed: 'unit-found-refuse' });
      const player = love(world);
      const capital = capitalOf(world, player);
      addAdults(world, capital, player, 4);
      expect(setProduction(world, capital.id, 'settlers')).toBe(true);
      finishSettlersNow(world, capital, world.campaign.production[capital.id]);
      const settler = world.units.find((unit: any) => unit.type === 'settlers' && unit.kingdomId === player.id);
      const capitalX = Math.floor(capital.x);
      const capitalY = Math.floor(capital.y);
      settler.x = capitalX + 4;
      settler.y = capitalY;
      world.claim[indexOfTile(world, settler.x, settler.y)] = 0;
      world.owner[indexOfTile(world, settler.x, settler.y)] = 0;
      world.terrain[indexOfTile(world, settler.x, settler.y)] = TERRAIN.GRASS;
      const tooClose = foundCity(world, settler.id);
      expect(tooClose.ok).toBe(false);
      expect(tooClose.reason).toBe('tooClose');
      expect(tooClose.settlementId).toBeNull();
      const waterX = 1;
      const waterY = 1;
      world.terrain[indexOfTile(world, waterX, waterY)] = TERRAIN.DEEP_OCEAN;
      settler.x = waterX;
      settler.y = waterY;
      expect(foundCity(world, settler.id)).toMatchObject({ ok: false, reason: 'water' });
      expect(world.units.some((unit: any) => unit.id === settler.id)).toBe(true);
    }, 40000);
  });

  describe('unit production path', () => {
    test('productionOptions marks kinds, recommends exactly one option, and recommends settlers for one city', () => {
      const world = createCampaignWorld({ seed: 'unit-options' });
      const player = love(world);
      const capital = capitalOf(world, player);
      const options = productionOptions(world, capital.id);
      expect(options).toHaveLength(17);
      expect(options.filter((option: any) => option.kind === 'building')).toHaveLength(13);
      expect(options.filter((option: any) => option.kind === 'unit').map((option: any) => option.item))
        .toEqual(['scout', 'warriors', 'settlers']);
      expect(options.filter((option: any) => option.kind === 'wealth').map((option: any) => option.item))
        .toEqual(['wealth']);
      for (const option of options) {
        expect(['building', 'unit', 'wealth']).toContain(option.kind);
      }
      const recommended = options.filter((option: any) => option.recommended);
      expect(recommended).toHaveLength(1);
      expect(recommended[0].blocked).toBeNull();
      const settlers = options.find((option: any) => option.item === 'settlers');
      expect(settlers.blocked).toBe('population');

      addAdults(world, capital, player, 4);
      for (let i = 0; i < 4; i += 1) addBuildingInstantly(world, capital, 'house');
      addBuildingInstantly(world, capital, 'farm');
      addBuildingInstantly(world, capital, 'lumberCamp');
      capital.resources.food = 500;
      capital.resources.wood = 500;
      capital.resources.stone = 300;
      capital.resources.iron = 50;
      updatePopulation(world, capital);
      assignJobs(world, capital);
      revealAround(world, capital.x, capital.y, 14);
      refreshVision(world);
      const withPeople = productionOptions(world, capital.id);
      const rec = withPeople.filter((option: any) => option.recommended);
      expect(rec).toHaveLength(1);
      expect(rec[0].item).toBe('settlers');
      expect(rec[0].kind).toBe('unit');
      expect(rec[0].blocked).toBeNull();
    }, 30000);

    test('unit production pays, refunds, keeps saved progress, and can be bought with gold', () => {
      const world = createCampaignWorld({ seed: 'unit-production-path' });
      const player = love(world);
      const capital = capitalOf(world, player);
      capital.resources.food = 30;
      capital.resources.wood = 24;
      capital.resources.stone = 12;
      player.treasury = 300;
      expect(setProduction(world, capital.id, 'scout')).toBe(true);
      expect(capital.resources.food).toBe(26);
      expect(capital.resources.wood).toBe(20);
      expect(capital.pendingBuild).toBeFalsy();
      expect(productionStatus(world, capital.id).missing).toEqual({});
      playTurn(world);
      const savedProgress = world.campaign.production[capital.id].saved.scout;
      expect(savedProgress).toBeGreaterThan(0);
      expect(savedProgress).toBeLessThan(UNIT_INFO.scout.work);
      expect(world.campaign.production[capital.id].item).toBe('scout');
      expect(world.campaign.production[capital.id].started).toBe(true);

      // Switch to a building: scout cost is refunded, progress is kept, building pays its cost.
      const beforeSwitch = { food: capital.resources.food, wood: capital.resources.wood };
      expect(setProduction(world, capital.id, 'house')).toBe(true);
      expect(capital.resources.food).toBeCloseTo(beforeSwitch.food + 4, 6);
      expect(capital.resources.wood).toBeCloseTo(beforeSwitch.wood + 4 - 5, 6);
      expect(world.campaign.production[capital.id].saved.scout).toBeCloseTo(savedProgress, 6);
      expect(capital.pendingBuild).toBeTruthy();
      // Switch back to scout: house refunded, scout resumes from saved progress.
      const beforeBack = { food: capital.resources.food, wood: capital.resources.wood };
      expect(setProduction(world, capital.id, 'scout')).toBe(true);
      expect(capital.resources.food).toBeCloseTo(beforeBack.food - 4, 6);
      expect(capital.resources.wood).toBeCloseTo(beforeBack.wood + 5 - 4, 6);
      expect(world.campaign.production[capital.id].saved.scout).toBeCloseTo(savedProgress, 6);
      const status = productionStatus(world, capital.id);
      expect(status.progress).toBeCloseTo(savedProgress, 6);
      expect(status.work).toBe(UNIT_INFO.scout.work);

      const beforeTreasury = player.treasury;
      const beforeCount = world.units.filter((unit: any) => unit.kingdomId === player.id).length;
      const beforeBuyCost = status.buyCost;
      const bought = buyProduction(world, capital.id);
      expect(bought.ok).toBe(true);
      expect(player.treasury).toBeCloseTo(beforeTreasury - beforeBuyCost, 6);
      expect(world.units.filter((unit: any) => unit.kingdomId === player.id).length).toBe(beforeCount + 1);
      expect(world.campaign.production[capital.id]).toBeUndefined();
      expect(capital.pendingBuild).toBeFalsy();
    }, 40000);

    test('units wait for missing materials and start automatically later; noSite stalls a unit cleanly', () => {
      const world = createCampaignWorld({ seed: 'unit-missing' });
      const player = love(world);
      const capital = capitalOf(world, player);
      capital.resources.wood = 0;
      capital.resources.food = 0;
      const option = productionOptions(world, capital.id).find((entry: any) => entry.item === 'scout');
      expect(option.missing).toEqual({ food: 4, wood: 4 });
      expect(setProduction(world, capital.id, 'scout')).toBe(true);
      expect(world.campaign.production[capital.id].started).toBeFalsy();
      expect(capital.resources.wood).toBe(0);
      const status = productionStatus(world, capital.id);
      expect(status.missing).toEqual({ food: 4, wood: 4 });
      capital.resources.food = 4;
      capital.resources.wood = 4;
      playTurn(world);
      const entry = world.campaign.production[capital.id];
      expect(entry.started).toBe(true);
      expect(entry.saved?.scout ?? 0).toBeGreaterThan(0);
    }, 40000);

    test('pendingDecisions puts unit orders after production', () => {
      const world = createCampaignWorld({ seed: 'unit-pending-order' });
      const player = love(world);
      const capital = capitalOf(world, player);
      const decisions = pendingDecisions(world);
      const productionIndex = decisions.findIndex((d: any) => d.type === 'production');
      expect(productionIndex).toBeGreaterThanOrEqual(0);
      const unitDecisions = decisions.filter((d: any) => d.type === 'unit');
      expect(unitDecisions.length).toBeGreaterThanOrEqual(2);
      expect(decisions.slice(-unitDecisions.length).every((d: any) => d.type === 'unit')).toBe(true);
      for (const decision of unitDecisions) {
        const unit = world.units.find((candidate: any) => candidate.id === decision.unitId);
        expect(unit).toBeTruthy();
        expect(unit.kingdomId).toBe(player.id);
        expect(unit.stance).toBe('ready');
        expect(unit.moves).toBeGreaterThan(0);
        expect(unit.goal).toBeNull();
      }
      const rivalUnit = createUnit(world, 'scout', rivalsOf(world)[0].id, Math.floor(capitalOf(world, rivalsOf(world)[0]).x), Math.floor(capitalOf(world, rivalsOf(world)[0]).y));
      expect(pendingDecisions(world).some((d: any) => d.type === 'unit' && d.unitId === rivalUnit.id)).toBe(false);
      expect(pendingDecisions(world).filter((d: any) => d.type === 'unit').length).toBe(unitDecisions.length);
    }, 30000);
  });

  describe('fog of war and meetings', () => {
    test('fog has three states, never shrinks, and sandbox worlds always return visible', () => {
      const world = createCampaignWorld({ seed: 'fog-states' });
      const player = love(world);
      const capital = capitalOf(world, player);
      const cx = Math.floor(capital.x);
      const cy = Math.floor(capital.y);
      expect(world.explored).toBeTruthy();
      expect(isExplored(world, cx, cy)).toBe(true);
      expect(isVisible(world, cx, cy)).toBe(true);
      expect(isVisible(world, cx + 20, cy)).toBe(false);
      const exploredBefore = world.explored.reduce((sum: number, value: number) => sum + (value ? 1 : 0), 0);
      refreshVision(world);
      const exploredAfter = world.explored.reduce((sum: number, value: number) => sum + (value ? 1 : 0), 0);
      expect(exploredAfter).toBeGreaterThanOrEqual(exploredBefore);
      // Explored but outside current vision is the middle state.
      const flip = world.explored.findIndex((value: number, index: number) => value === 1 && world.visible?.[index] === 0);
      if (flip >= 0) {
        const x = flip % world.size;
        const y = Math.floor(flip / world.size);
        expect(isExplored(world, x, y)).toBe(true);
        expect(isVisible(world, x, y)).toBe(false);
      }
      const revealed = revealAround(world, cx, cy, 3);
      expect(typeof revealed).toBe('number');
      expect(revealTerritory(world)).toBeGreaterThanOrEqual(0);
      const sandbox = createScenario('twin-kingdoms');
      expect(sandbox.explored ?? null).toBeNull();
      expect(isExplored(sandbox, 1, 1)).toBe(true);
      expect(isVisible(sandbox, 1, 1)).toBe(true);
      expect(revealAround(sandbox, 1, 1, 5)).toBe(0);
      expect(metKingdoms(sandbox)).toEqual([]);
    }, 40000);

    test('rivals start unmet, a scout moving closer meets them, and war also meets them', () => {
      const world = createCampaignWorld({ seed: 'fog-meet-scout' });
      const player = love(world);
      const rival = rivalsOf(world)[0];
      const rivalCapital = capitalOf(world, rival);
      const rx = Math.floor(rivalCapital.x);
      const ry = Math.floor(rivalCapital.y);
      expect(metKingdoms(world)).toEqual([]);
      expect(diplomacyOptions(world, rival.id)).toEqual([]);
      // Make a clean corridor ground near the rival capital for the test.
      clearArea(world, rx, ry, 16);
      world.claim[indexOfTile(world, rx, ry)] = rivalCapital.id;
      world.owner[indexOfTile(world, rx, ry)] = rival.id;
      const directions = [[13, 0], [-13, 0], [0, 13], [0, -13]];
      const pickDir = directions.find(([dx, dy]) => {
        const x = rx + dx;
        const y = ry + dy;
        return x >= 1 && y >= 1 && x < world.size - 1 && y < world.size - 1;
      }) || [0, 0];
      const startX = rx + pickDir[0];
      const startY = ry + pickDir[1];
      const scout = createUnit(world, 'scout', player.id, startX, startY);
      refreshVision(world);
      expect(metKingdoms(world)).not.toContain(rival.id);
      const stepToX = rx + Math.sign(pickDir[0]) * 5;
      const stepToY = ry + Math.sign(pickDir[1]) * 5;
      const moved = moveUnit(world, scout.id, indexOfTile(world, stepToX, stepToY));
      expect(moved.ok).toBe(true);
      expect(metKingdoms(world)).toContain(rival.id);
      const metEvent = world.events.find((event: any) => event.key === 'met' && event.params.kingdom === rival.name);
      expect(metEvent).toBeTruthy();
      expect(diplomacyOptions(world, rival.id).length).toBeGreaterThan(0);

      // A rival declaring war meets the player even without scouting.
      const world2 = createCampaignWorld({ seed: 'fog-meet-war' });
      const player2 = love(world2);
      const rival2 = rivalsOf(world2)[0];
      expect(metKingdoms(world2)).toEqual([]);
      ensureRelation(world2, rival2, player2);
      rival2.relations[player2.id].score = -80;
      player2.relations[rival2.id].score = -80;
      declareWar(world2, rival2, player2, 'test');
      expect(rival2.relations[player2.id].state).toBe('peace');
      for (let i = 0; i < 5; i += 1) playTurn(world2);
      const calledAgain = declareWar(world2, rival2, player2, 'test');
      if (rival2.relations[player2.id].state !== 'war') {
        playTurn(world2);
        declareWar(world2, rival2, player2, 'test');
      }
      expect(rival2.relations[player2.id].state).toBe('war');
      expect(metKingdoms(world2)).toContain(rival2.id);
      expect(world2.events.some((event: any) => event.key === 'met' && event.params.kingdom === rival2.name)).toBe(true);
    }, 50000);

    test('automatic exploration reveals most of the starting continent within 60 turns for two seeds', () => {
      for (const seed of ['fog-explore-1', 'fog-explore-2']) {
        const world = createCampaignWorld({ seed, rivals: 1 });
        const player = love(world);
        const capital = capitalOf(world, player);
        const scout = world.units.find((unit: any) => unit.type === 'scout' && unit.kingdomId === player.id);
        expect(setStance(world, scout.id, 'exploring')).toBe(true);
        for (let turn = 0; turn < 60; turn += 1) playTurn(world);
        // Find the passable land component containing the player's capital.
        const size = world.size;
        const cx = Math.floor(capital.x);
        const cy = Math.floor(capital.y);
        const start = indexOfTile(world, cx, cy);
        const seen = new Uint8Array(size * size);
        const queue = [start];
        seen[start] = 1;
        let total = 0;
        let known = 0;
        for (let head = 0; head < queue.length; head += 1) {
          const index = queue[head];
          const x = index % size;
          const y = Math.floor(index / size);
          if (!passable(world, x, y)) continue;
          total += 1;
          if (isExplored(world, x, y)) known += 1;
          for (let dy = -1; dy <= 1; dy += 1) {
            for (let dx = -1; dx <= 1; dx += 1) {
              if (!dx && !dy) continue;
              const nx = x + dx;
              const ny = y + dy;
              if (nx < 0 || ny < 0 || nx >= size || ny >= size) continue;
              const next = ny * size + nx;
              if (seen[next]) continue;
              if (!passable(world, nx, ny)) continue;
              seen[next] = 1;
              queue.push(next);
            }
          }
        }
        expect(total).toBeGreaterThan(100);
        expect(known / total).toBeGreaterThanOrEqual(0.8);
      }
    }, 120000);

    test('exploreDone clears exploring when no passable unexplored land remains', () => {
      const world = createCampaignWorld({ seed: 'fog-explore-done', rivals: 1 });
      const player = love(world);
      const scout = world.units.find((unit: any) => unit.type === 'scout' && unit.kingdomId === player.id);
      world.explored.fill(1);
      expect(setStance(world, scout.id, 'exploring')).toBe(true);
      playTurn(world);
      expect(scout.stance).toBe('fortified');
      expect(world.events.some((event: any) => event.key === 'exploreDone')).toBe(true);
    }, 40000);
  });

  describe('combat', () => {
    test('attack preview matches the result, sets moves to zero, and peace refuses', () => {
      const world = createCampaignWorld({ seed: 'unit-combat-preview' });
      const player = love(world);
      const rival = rivalsOf(world)[0];
      const capital = capitalOf(world, player);
      const cx = Math.floor(capital.x) + 4;
      const cy = Math.floor(capital.y) + 4;
      clearArea(world, cx, cy, 10);
      const attacker = createUnit(world, 'warriors', player.id, cx, cy);
      const defender = createUnit(world, 'warriors', rival.id, cx + 1, cy);
      expect(attackTargets(world, attacker.id)).toEqual([]);
      const peace = attack(world, attacker.id, { type: 'unit', id: defender.id });
      expect(peace.ok).toBe(false);
      expect(peace.reason).toBe('peace');
      makeWar(world, player, rival);
      const targets = attackTargets(world, attacker.id);
      expect(targets).toEqual([{ type: 'unit', id: defender.id }]);
      const preview = attackPreview(world, attacker.id, { type: 'unit', id: defender.id });
      expect(preview).toBeTruthy();
      expect(preview.captures).toBe(false);
      const hpBefore = defender.hp;
      const attackerHpBefore = attacker.hp;
      const result = attack(world, attacker.id, { type: 'unit', id: defender.id });
      expect(result.ok).toBe(true);
      expect(result.reason).toBeNull();
      expect(result.damageToTarget).toBe(preview.damageToTarget);
      expect(result.damageToUnit).toBe(preview.damageToUnit);
      expect(defender.hp).toBe(hpBefore - preview.damageToTarget);
      expect(attacker.hp).toBe(attackerHpBefore - preview.damageToUnit);
      expect(attacker.moves).toBe(0);
      expect(result.captured).toBe(false);
    }, 40000);

    test('fortified defenders take less and cityDefense uses the documented formula', () => {
      const world = createCampaignWorld({ seed: 'unit-combat-defense' });
      const player = love(world);
      const rival = rivalsOf(world)[0];
      const capital = capitalOf(world, player);
      const cx = Math.floor(capital.x) + 10;
      const cy = Math.floor(capital.y);
      clearArea(world, cx, cy, 8);
      const attacker = createUnit(world, 'warriors', player.id, cx, cy);
      const defender = createUnit(world, 'warriors', rival.id, cx + 1, cy);
      refreshVision(world);
      makeWar(world, player, rival);
      const normal = attackPreview(world, attacker.id, { type: 'unit', id: defender.id });
      expect(normal).toBeTruthy();
      expect(defender.hp).toBeGreaterThan(0);
      // Use fresh identical defenders to compare fortified damage.
      const worldB = createCampaignWorld({ seed: 'unit-combat-defense' });
      const playerB = love(worldB);
      const rivalB = rivalsOf(worldB)[0];
      const capitalB = capitalOf(worldB, playerB);
      const cxB = Math.floor(capitalB.x) + 10;
      const cyB = Math.floor(capitalB.y);
      clearArea(worldB, cxB, cyB, 8);
      const defenderB = createUnit(worldB, 'warriors', rivalB.id, cxB + 1, cyB);
      const attackerB = createUnit(worldB, 'warriors', playerB.id, cxB, cyB);
      refreshVision(worldB);
      makeWar(worldB, playerB, rivalB);
      defenderB.stance = 'fortified';
      const fortified = attackPreview(worldB, attackerB.id, { type: 'unit', id: defenderB.id });
      expect(fortified).toBeTruthy();
      expect(fortified.damageToTarget).toBeLessThanOrEqual(normal!.damageToTarget);

      const settlement = capital;
      settlement.soldiers = 4;
      const nearbyGarrison = (target: any) => Math.min(4, world.units.filter((unit: any) => unit
        && unit.kingdomId === target.kingdomId && unit.type === 'warriors'
        && Math.hypot(unit.x + 0.5 - target.x, unit.y + 0.5 - target.y) <= 3.5).length);
      const base = 12 + 4 * 2 + nearbyGarrison(settlement) * 18
        + countBuildings(world, settlement, 'watchtower') * 5
        + countBuildings(world, settlement, 'barracks') * 4
        + countBuildings(world, settlement, 'castle') * 14;
      expect(cityDefense(world, settlement)).toBe(base);
      addBuildingInstantly(world, settlement, 'watchtower');
      addBuildingInstantly(world, settlement, 'barracks');
      addBuildingInstantly(world, settlement, 'castle');
      settlement.soldiers = 4;
      const expected = 12 + 4 * 2 + nearbyGarrison(settlement) * 18
        + countBuildings(world, settlement, 'watchtower') * 5
        + countBuildings(world, settlement, 'barracks') * 4
        + countBuildings(world, settlement, 'castle') * 14;
      expect(cityDefense(world, settlement)).toBe(expected);
    }, 40000);

    test('warriors capture a city by siege and the last rival capital gives domination victory', () => {
      const world = createCampaignWorld({ seed: 'unit-siege', rivals: 1 });
      const player = love(world);
      const rival = rivalsOf(world)[0];
      const target = capitalOf(world, rival);
      const tx = Math.floor(target.x);
      const ty = Math.floor(target.y);
      clearArea(world, tx, ty, 6);
      target.soldiers = 0;
      makeWar(world, player, rival);
      const warriors = [];
      const offsets = [[3, 0], [0, 3], [3, 3], [-3, 0], [0, -3], [-3, -3]];
      for (const [dx, dy] of offsets) {
        let x = tx + dx;
        let y = ty + dy;
        if (!passable(world, x, y)) { x = tx + 1; y = ty + 1; }
        const unit = createUnit(world, 'warriors', player.id, x, y);
        if (unit) warriors.push(unit);
      }
      expect(warriors.length).toBeGreaterThan(0);
      let captured = false;
      let rounds = 0;
      while (!captured && rounds < 80) {
        for (const unit of warriors) {
          if (!world.units.includes(unit)) continue;
          const preview = attackPreview(world, unit.id, { type: 'settlement', id: target.id });
          if (!preview) continue;
          expect(preview.captures).toBe(target.siege + preview.damageToTarget >= 100);
          const result = attack(world, unit.id, { type: 'settlement', id: target.id });
          if (result.ok && result.captured) { captured = true; break; }
        }
        if (!captured) playTurn(world);
        rounds += 1;
      }
      expect(captured).toBe(true);
      expect(target.kingdomId).toBe(player.id);
      expect(target.siege).toBe(0);
      const report = playTurn(world);
      expect(report.outcome).toEqual({ result: 'victory', kind: 'domination', turn: report.turn });
    }, 90000);

    test('rival warriors spawn while at war, march to my city and can take it if undefended', () => {
      const world = createCampaignWorld({ seed: 'unit-rival-attack', rivals: 1 });
      const player = love(world);
      const rival = rivalsOf(world)[0];
      const myCapital = capitalOf(world, player);
      const rivalCapital = capitalOf(world, rival);
      // Put the rival capital within marching distance for a bounded test.
      const myX = Math.floor(myCapital.x);
      const myY = Math.floor(myCapital.y);
      let place = null;
      for (let r = 7; r <= 12 && !place; r += 1) {
        for (let dy = -r; dy <= r && !place; dy += 1) {
          for (let dx = -r; dx <= r; dx += 1) {
            if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
            const x = myX + dx;
            const y = myY + dy;
            if (!passable(world, x, y)) continue;
            if (world.claim[indexOfTile(world, x, y)] && indexOfTile(world, x, y) !== indexOfTile(world, Math.floor(rivalCapital.x), Math.floor(rivalCapital.y))) continue;
            place = { x, y };
            break;
          }
        }
      }
      expect(place).toBeTruthy();
      rivalCapital.x = place!.x + 0.5;
      rivalCapital.y = place!.y + 0.5;
      clearArea(world, myX, myY, 16);
      makeWar(world, player, rival);
      // Remove player units so the city is undefended.
      for (const unit of [...world.units]) {
        if (unit.kingdomId === player.id) world.units.splice(world.units.indexOf(unit), 1);
      }
      for (let turn = 0; turn < 70 && myCapital.kingdomId === player.id; turn += 1) playTurn(world);
      expect(myCapital.kingdomId).not.toBe(player.id);
      expect(world.units.some((unit: any) => unit.kingdomId === rival.id && unit.type === 'warriors')).toBe(true);
    }, 120000);

    test('a rival across water does not crash or stall unitsTurn while at war', () => {
      const world = createCampaignWorld({ seed: 'unit-water-war', rivals: 1 });
      const player = love(world);
      const rival = rivalsOf(world)[0];
      const rivalCapital = capitalOf(world, rival);
      const rx = Math.floor(rivalCapital.x);
      const ry = Math.floor(rivalCapital.y);
      // Isolate the rival capital on a tiny island.
      for (let dy = -8; dy <= 8; dy += 1) {
        for (let dx = -8; dx <= 8; dx += 1) {
          const x = rx + dx;
          const y = ry + dy;
          if (x < 0 || y < 0 || x >= world.size || y >= world.size) continue;
          if (Math.abs(dx) <= 1 && Math.abs(dy) <= 1) continue;
          world.terrain[indexOfTile(world, x, y)] = TERRAIN.DEEP_OCEAN;
        }
      }
      makeWar(world, player, rival);
      expect(() => {
        for (let i = 0; i < 12; i += 1) playTurn(world);
      }).not.toThrow();
      const rivalUnits = world.units.filter((unit: any) => unit.kingdomId === rival.id);
      expect(rivalUnits.length).toBeGreaterThan(0);
      expect(rivalUnits.length).toBeLessThanOrEqual(3);
      for (const unit of rivalUnits) expect(Number.isFinite(unit.x) && Number.isFinite(unit.y)).toBe(true);
    }, 80000);
  });

  describe('review fixes', () => {
    test('reachable range is one smooth outline over explored land only', () => {
      const ops: any[] = [];
      const ctx = new Proxy({}, {
        get: (_target, prop) => (...args: any[]) => { ops.push([prop, ...args]); },
        set: () => true,
      });
      const world: any = {
        size: 10,
        units: [{ id: 1, type: 'scout', kingdomId: 1, x: 1, y: 1, hp: 60 }],
        maps: { settlements: new Map() },
        settlements: [],
        explored: new Uint8Array(100).fill(1),
      };
      world.explored[1 * 10 + 3] = 0;
      const reachable = new Map([[1 * 10 + 1, 0], [1 * 10 + 2, 1], [1 * 10 + 3, 2]]);
      drawUnitOverlay(ctx, world, { selectedUnitId: 1, reachable }, { ox: 0, oy: 0, zoom: 10, now: 0, reducedMotion: true });
      expect(ops.filter(([prop]) => prop === 'strokeRect')).toHaveLength(0);
      expect(ops.filter(([prop]) => prop === 'fillRect')).toHaveLength(0);
      expect(ops.filter(([prop]) => prop === 'closePath')).toHaveLength(1);
      const curves = ops.filter(([prop]) => prop === 'quadraticCurveTo');
      expect(curves).toHaveLength(6); // Six corners and edges of a 2x1 region, in tile units.
      for (const [, x, y] of curves) {
        expect(x).toBeGreaterThanOrEqual(1);
        expect(x).toBeLessThanOrEqual(3); // The unexplored third tile stays out.
        expect(y).toBeGreaterThanOrEqual(1);
        expect(y).toBeLessThanOrEqual(2);
      }
    });

    test('region outlines close, keep corner-touching tiles apart, and trace holes', () => {
      const loops = (rows: string[]) => regionLoops(rows.length, (x: number, y: number) => rows[y][x] === '#')
        .map((loop: number[][]) => loop.length).sort((a: number, b: number) => a - b);
      expect(loops(['...', '.#.', '...'])).toEqual([4]);
      expect(loops(['#..', '.#.', '...'])).toEqual([4, 4]);
      expect(loops(['###', '#.#', '###'])).toEqual([4, 12]);
      expect(loops(['...', '...', '...'])).toEqual([]);
    });

    test('a unit belongs to its own city only while it stands inside it', () => {
      const world = createCampaignWorld({ seed: 'unit-in-city', rivals: 1 });
      const player = love(world);
      const capital = capitalOf(world, player);
      const x = Math.floor(capital.x);
      const y = Math.floor(capital.y);
      expect(cityOfUnit(world, { kingdomId: player.id, x, y })?.id).toBe(capital.id);
      expect(cityOfUnit(world, { kingdomId: player.id, x: x + 4, y }) || null).toBeNull();
      expect(cityOfUnit(world, { kingdomId: rivalsOf(world)[0].id, x, y }) || null).toBeNull();
    });

    test('a rival warrior attacks a city whose center is occupied and attacks a blocking unit in reach', () => {
      const world = createCampaignWorld({ seed: 'unit-rival-block', rivals: 1 });
      const player = love(world);
      const rival = rivalsOf(world)[0];
      const myCapital = capitalOf(world, player);
      const cx = Math.floor(myCapital.x);
      const cy = Math.floor(myCapital.y);
      clearArea(world, cx, cy, 12);
      // Remove the starting units so only the blocking unit sits on the city center.
      world.units.length = 0;
      const blocker = createUnit(world, 'warriors', player.id, cx, cy);
      const attacker = createUnit(world, 'warriors', rival.id, cx + 6, cy);
      refreshVision(world);
      makeWar(world, player, rival);
      unitsTurn(world);
      expect(myCapital.siege || 0).toBeGreaterThan(0);
      expect(attacker.x).toBeGreaterThan(cx + 1);
      expect(blocker.hp).toBeGreaterThan(0);

      const world2 = createCampaignWorld({ seed: 'unit-rival-block-2', rivals: 1 });
      const player2 = love(world2);
      const rival2 = rivalsOf(world2)[0];
      const myCapital2 = capitalOf(world2, player2);
      const cx2 = Math.floor(myCapital2.x);
      const cy2 = Math.floor(myCapital2.y);
      clearArea(world2, cx2, cy2, 8);
      world2.units.length = 0;
      const defender = createUnit(world2, 'warriors', player2.id, cx2, cy2);
      const attacker2 = createUnit(world2, 'warriors', rival2.id, cx2 + 1, cy2);
      refreshVision(world2);
      makeWar(world2, player2, rival2);
      const hpBefore = defender.hp;
      unitsTurn(world2);
      expect(defender.hp).toBeLessThan(hpBefore);
      expect(attacker2.moves).toBe(0);
    }, 40000);

    test('a rival alliance that joins a war against the player marks the ally as met', () => {
      const world = createCampaignWorld({ seed: 'unit-alliance-meet', rivals: 2 });
      const player = love(world);
      const [defender, ally] = rivalsOf(world);
      expect(metKingdoms(world)).toEqual([]);
      ensureRelation(world, player, defender);
      ensureRelation(world, defender, ally);
      defender.relations[ally.id].state = 'alliance';
      defender.relations[ally.id].score = 70;
      ally.relations[defender.id].state = 'alliance';
      ally.relations[defender.id].score = 70;
      const originalChance = world.rng.chance;
      world.rng.chance = () => true;
      try {
        declareWar(world, player, defender, 'player');
      } finally {
        world.rng.chance = originalChance;
      }
      expect(ally.relations[player.id].state).toBe('war');
      expect(metKingdoms(world)).toContain(ally.id);
      expect(world.events.some((event: any) => event.key === 'met' && event.params.kingdom === ally.name)).toBe(true);
    }, 30000);

    test('a new city borrows missing materials from the richest player city and leaves ten behind', () => {
      const world = createCampaignWorld({ seed: 'review-transfer' });
      const player = love(world);
      const capital = capitalOf(world, player);
      capital.resources.wood = 400;
      capital.resources.stone = 120;
      const city = makeSecondCity(world, player, capital);
      expect(city.resources.wood).toBe(0);
      const house = productionOptions(world, city.id).find((option: any) => option.item === 'house');
      expect(house.missing).toEqual({});
      expect(house.turns).not.toBeNull();
      expect(house.buyCost).toBe(Math.ceil((house.work || Math.ceil(34 * Math.min(3, 1 + 0.15 * countBuildings(world, city, 'house')))) * 1.2));
      expect(setProduction(world, city.id, 'house')).toBe(true);
      expect(capital.resources.wood).toBe(400 - 5);
      expect(city.pendingBuild).toBeTruthy();
      const status = productionStatus(world, city.id);
      expect(status.missing).toEqual({});
      expect(status.turns).not.toBeNull();
      expect(status.buyCost).toBe(Math.ceil(status.work * 1.2));
      player.treasury = 300;
      const beforeTreasury = player.treasury;
      const beforeBuy = status.buyCost;
      expect(buyProduction(world, city.id)).toEqual({ ok: true, reason: null });
      expect(player.treasury).toBe(beforeTreasury - beforeBuy);

      // Donor cities never drop below ten of a resource.
      const world2 = createCampaignWorld({ seed: 'review-transfer-floor' });
      const player2 = love(world2);
      const capital2 = capitalOf(world2, player2);
      capital2.resources.wood = 12;
      const city2 = makeSecondCity(world2, player2, capital2);
      const storage = productionOptions(world2, city2.id).find((option: any) => option.item === 'storage');
      expect(storage.missing).toEqual({ wood: 3 });
      expect(setProduction(world2, city2.id, 'storage')).toBe(true);
      expect(capital2.resources.wood).toBe(10);
      expect(city2.resources.wood + capital2.resources.wood).toBe(12);
      expect(productionStatus(world2, city2.id).missing).toEqual({ wood: 3 });
    }, 40000);

    test('a player city with a farm keeps a farmer even while it has a builder', () => {
      const world = createCampaignWorld({ seed: 'review-farmer-keep' });
      const player = love(world);
      const capital = capitalOf(world, player);
      const x = Math.floor(capital.x) + 10;
      const y = Math.floor(capital.y);
      const founders = [0, 1, 2].map((index) => createHuman(world, {
        x, y, age: 22 + index, sex: index === 1 ? 'm' : 'f', homeId: 0, kingdomId: player.id,
      }));
      const city = foundSettlement(world, {
        x, y, founders, kingdomId: player.id, resources: { food: 40, wood: 20, stone: 10, iron: 0 }, starter: ['farm'],
      });
      city.pendingBuild = 12345;
      assignJobs(world, city);
      expect(city.jobCounts.farmer).toBeGreaterThanOrEqual(1);
      expect(city.jobCounts.builder).toBeGreaterThanOrEqual(1);
      expect(city.jobCounts.leader).toBe(1);
    }, 30000);

    test('food sharing starts below three turns of grain and leaves donors three turns', () => {
      const world = createCampaignWorld({ seed: 'review-food-three' });
      const player = love(world);
      const capital = capitalOf(world, player);
      const city = makeSecondCity(world, player, capital, { food: 0, wood: 0, stone: 0, iron: 0 });
      city.resources.food = city.population * 3 - 1;
      capital.resources.food = capital.population * 3 + 50;
      const capitalKeep = capital.population * 3;
      completeTurn(world);
      expect(city.resources.food).toBeGreaterThanOrEqual(Math.max(city.population * 4, 30));
      expect(capital.resources.food).toBeGreaterThanOrEqual(capitalKeep);
      expect(capital.resources.food).toBeLessThan(capital.population * 3 + 50);

      const world2 = createCampaignWorld({ seed: 'review-food-three-floor' });
      const player2 = love(world2);
      const capital2 = capitalOf(world2, player2);
      const city2 = makeSecondCity(world2, player2, capital2, { food: 0, wood: 0, stone: 0, iron: 0 });
      city2.resources.food = 1;
      capital2.resources.food = capital2.population * 3 + 4;
      completeTurn(world2);
      expect(capital2.resources.food).toBeCloseTo(capital2.population * 3, 6);
      expect(city2.resources.food).toBeCloseTo(5, 6);
    }, 50000);

    test('turn end shares food from surplus cities and stalled choices are asked again', () => {
      const world = createCampaignWorld({ seed: 'review-food-share' });
      const player = love(world);
      const capital = capitalOf(world, player);
      capital.resources.food = 500;
      const city = makeSecondCity(world, player, capital, { food: 0, wood: 0, stone: 0, iron: 0 });
      playTurn(world);
      expect(city.resources.food).toBeGreaterThanOrEqual(city.population);
      expect(capital.resources.food).toBeLessThan(500);
      const famine = world.events.filter((event: any) => event.key === 'famine' && event.settlementId === city.id);
      expect(famine).toHaveLength(0);

      // A city with no timber income and no stock anywhere cannot finish and is asked again.
      const world2 = createCampaignWorld({ seed: 'review-stalled-reask' });
      const player2 = love(world2);
      const capital2 = capitalOf(world2, player2);
      capital2.resources.wood = 10;
      const city2 = makeSecondCity(world2, player2, capital2, { food: 40, wood: 0, stone: 0, iron: 0 });
      expect(setProduction(world2, city2.id, 'storage')).toBe(true);
      const stalled = productionStatus(world2, city2.id);
      expect(stalled.turns).toBeNull();
      expect(stalled.missing).toEqual({ wood: 5 });
      expect(stalled.buyCost).toBeGreaterThanOrEqual(5 * 3);
      playTurn(world2);
      expect(pendingDecisions(world2).some((decision: any) => decision.type === 'production' && decision.settlementId === city2.id)).toBe(true);
      expect(productionOptions(world2, city2.id).filter((option: any) => option.item !== 'wealth' && option.recommended && option.turns == null)).toEqual([]);
    }, 50000);

    test('suggested city sites only include explored land and disappear under total fog', () => {
      const world = createCampaignWorld({ seed: 'review-sites-fog' });
      const player = love(world);
      const capital = capitalOf(world, player);
      const unit = createUnit(world, 'scout', player.id, Math.floor(capital.x), Math.floor(capital.y));
      for (let i = 0; i < 12; i += 1) revealAround(world, capital.x, capital.y, 16);
      const sites = suggestedSites(world, unit.id, 3);
      expect(sites.length).toBeGreaterThan(0);
      for (const site of sites) expect(isExplored(world, site.x, site.y)).toBe(true);
      world.explored.fill(0);
      revealAround(world, Math.floor(capital.x), Math.floor(capital.y), 1);
      revealTerritory(world);
      const fogged = suggestedSites(world, unit.id, 3);
      expect(fogged).toEqual([]);
      expect(hasSuggestedSite(world, capital.x, capital.y)).toBe(false);
    }, 40000);

    test('wealth pays gold every turn and is recommended instead of endless scouts when no buildings are needed', () => {
      const world = createCampaignWorld({ seed: 'review-wealth' });
      const player = love(world);
      const capital = capitalOf(world, player);
      for (let i = 0; i < 4; i += 1) addBuildingInstantly(world, capital, 'house');
      for (let i = 0; i < 5; i += 1) addBuildingInstantly(world, capital, 'farm');
      addBuildingInstantly(world, capital, 'lumberCamp');
      addBuildingInstantly(world, capital, 'mine');
      addBuildingInstantly(world, capital, 'market');
      updatePopulation(world, capital);
      assignJobs(world, capital);
      capital.resources.food = 500;
      capital.resources.wood = 300;
      capital.resources.stone = 300;
      capital.resources.iron = 50;
      createUnit(world, 'settlers', player.id, Math.floor(capital.x), Math.floor(capital.y));
      const control = deserializeWorld(serializeWorld(world)).world;
      const controlPlayer = love(control);
      const wealthOption = productionOptions(world, capital.id).find((option: any) => option.item === 'wealth');
      expect(wealthOption).toBeTruthy();
      expect(wealthOption.kind).toBe('wealth');
      expect(wealthOption.blocked).toBeNull();
      expect(productionOptions(world, capital.id).find((option: any) => option.recommended)?.item).toBe('wealth');
      expect(setProduction(world, capital.id, 'wealth')).toBe(true);
      expect(productionStatus(world, capital.id).item).toBe('wealth');
      expect(pendingDecisions(world).some((decision: any) => decision.type === 'production' && decision.settlementId === capital.id)).toBe(false);
      player.treasury = 100;
      controlPlayer.treasury = 100;
      playTurn(control);
      playTurn(world);
      const expectedGold = Math.round(cityProduction(world, capital) * 0.25);
      expect(player.treasury - controlPlayer.treasury).toBe(expectedGold);
      expect(world.campaign.production[capital.id].item).toBe('wealth');
      const payload = serializeWorld(world);
      const loaded = deserializeWorld(payload).world;
      expect(loaded.campaign.production[capital.id].item).toBe('wealth');
      expect(loaded.campaign.production[capital.id].wealthInstead).toBeUndefined();

      // No building needs remain: with a scout already alive, recommend wealth; without a scout
      // recommend a scout only while unexplored land remains.
      const late = createCampaignWorld({ seed: 'review-wealth-recommend' });
      const latePlayer = love(late);
      const lateCapital = capitalOf(late, latePlayer);
      for (let i = 0; i < 4; i += 1) addBuildingInstantly(late, lateCapital, 'house');
      for (let i = 0; i < 5; i += 1) addBuildingInstantly(late, lateCapital, 'farm');
      addBuildingInstantly(late, lateCapital, 'lumberCamp');
      addBuildingInstantly(late, lateCapital, 'mine');
      addBuildingInstantly(late, lateCapital, 'market');
      updatePopulation(late, lateCapital);
      assignJobs(late, lateCapital);
      lateCapital.resources.food = 500;
      lateCapital.resources.wood = 300;
      lateCapital.resources.stone = 300;
      lateCapital.resources.iron = 50;
      makeSecondCity(late, latePlayer, lateCapital, { food: 100, wood: 100, stone: 50, iron: 10 });
      const withScout = productionOptions(late, lateCapital.id).find((option: any) => option.recommended);
      expect(withScout?.item).toBe('wealth');
      late.units = late.units.filter((unit: any) => !(unit.kingdomId === latePlayer.id && unit.type === 'scout'));
      const noScout = productionOptions(late, lateCapital.id).find((option: any) => option.recommended);
      expect(noScout?.item).toBe('scout');
      late.explored.fill(1);
      const noLand = productionOptions(late, lateCapital.id).find((option: any) => option.recommended);
      expect(noLand?.item).toBe('wealth');
    }, 50000);

    test('wealth yields to defense when a rival threatens the city', () => {
      const world = createCampaignWorld({ seed: 'review-wealth-threat', rivals: 1 });
      const player = love(world);
      const rival = rivalsOf(world)[0];
      const capital = capitalOf(world, player);
      world.units = (world.units || []).filter((unit: any) => !(unit.kingdomId === player.id && unit.type === 'warriors'));
      expect(setProduction(world, capital.id, 'wealth')).toBe(true);
      makeWar(world, player, rival);
      playTurn(world);
      expect(productionStatus(world, capital.id)?.item).not.toBe('wealth');
      expect(pendingDecisions(world).some((decision: any) => decision.type === 'production' && decision.settlementId === capital.id)).toBe(true);
      const recommended = productionOptions(world, capital.id).find((option: any) => option.recommended);
      expect(['warriors', 'watchtower']).toContain(recommended?.item);
      expect(setProduction(world, capital.id, recommended.item)).toBe(true);
    }, 40000);

    test('settlers are picked from young adults first and include both sexes', () => {
      const world = createCampaignWorld({ seed: 'review-settler-young' });
      const player = love(world);
      const capital = capitalOf(world, player);
      for (const person of [
        { age: 63, sex: 'f' }, { age: 65, sex: 'm' }, { age: 63, sex: 'm' },
        { age: 24, sex: 'f' }, { age: 27, sex: 'm' }, { age: 29, sex: 'f' },
      ]) {
        createHuman(world, {
          x: capital.x, y: capital.y, age: person.age, sex: person.sex, homeId: capital.id, kingdomId: player.id,
        });
      }
      updatePopulation(world, capital);
      assignJobs(world, capital);
      expect(capital.population).toBeGreaterThanOrEqual(14);
      expect(setProduction(world, capital.id, 'settlers')).toBe(true);
      finishSettlersNow(world, capital, world.campaign.production[capital.id]);
      const settler = world.units.find((unit: any) => unit.type === 'settlers' && unit.kingdomId === player.id);
      expect(settler).toBeTruthy();
      const people = settler.people.map((id: number) => world.maps.humans.get(id) || world.humans.find((h: any) => h.id === id));
      expect(people).toHaveLength(3);
      expect(people.every((h: any) => h && h.alive)).toBe(true);
      expect(people.map((h: any) => h.sex).sort()).toEqual(['f', 'f', 'm']);
      for (const human of people) {
        expect(ageOf(world, human)).toBeGreaterThanOrEqual(18);
        expect(ageOf(world, human)).toBeLessThanOrEqual(32);
      }
    }, 40000);

    test('a failing small player city is rescued by two young residents from the largest city', () => {
      const world = createCampaignWorld({ seed: 'review-city-rescue' });
      const player = love(world);
      const capital = capitalOf(world, player);
      createHuman(world, { x: capital.x, y: capital.y, age: 22, sex: 'f', homeId: capital.id, kingdomId: player.id });
      createHuman(world, { x: capital.x, y: capital.y, age: 25, sex: 'm', homeId: capital.id, kingdomId: player.id });
      updatePopulation(world, capital);
      const x = Math.floor(capital.x) + 10;
      const y = Math.floor(capital.y);
      const founders = [0, 1, 2].map(() => createHuman(world, {
        x, y, age: 50, sex: 'm', homeId: 0, kingdomId: player.id,
      }));
      const city = foundSettlement(world, {
        x, y, founders, kingdomId: player.id, resources: { food: 20, wood: 10, stone: 0, iron: 0 }, starter: ['farm'],
      });
      city.foundedTick = 0;
      world.tick = DAYS_PER_YEAR * 4;
      updatePopulation(world, city);
      const capitalBefore = capital.population;
      const cityBefore = city.population;
      expect(cityBefore).toBe(3);

      settlementTick(world, city);
      expect(city.alive).toBe(true);
      expect(city.population).toBe(cityBefore + 2);
      expect(capital.population).toBe(capitalBefore - 2);
      expect(city.collapseSince || 0).toBe(0);
      const moved = world.humans.filter((human: any) => human.alive && human.homeId === city.id);
      expect(moved.some((human: any) => human.sex === 'f' && ageOf(world, human) >= 16 && ageOf(world, human) <= 42)).toBe(true);
      const youngMoved = moved.filter((human: any) => ageOf(world, human) >= 16 && ageOf(world, human) <= 32);
      expect(youngMoved.length).toBeGreaterThanOrEqual(2);
      expect(world.events.some((event: any) => event.key === 'cityFailing' && event.settlementId === city.id)).toBe(false);
    }, 40000);

    test('a failing city with no donor city alerts once and is abandoned without underAttack', () => {
      const world = createCampaignWorld({ seed: 'review-city-failing', rivals: 1 });
      const player = love(world);
      const capital = capitalOf(world, player);
      const x = Math.floor(capital.x) + 10;
      const y = Math.floor(capital.y);
      const founders = [0, 1, 2].map(() => createHuman(world, {
        x, y, age: 50, sex: 'm', homeId: 0, kingdomId: player.id,
      }));
      const city = foundSettlement(world, {
        x, y, founders, kingdomId: player.id, resources: { food: 20, wood: 10, stone: 0, iron: 0 }, starter: ['farm'],
      });
      capital.alive = false;
      city.foundedTick = 0;
      world.tick = DAYS_PER_YEAR * 4;
      updatePopulation(world, city);
      settlementTick(world, city);
      const failing = world.events.filter((event: any) => event.key === 'cityFailing' && event.settlementId === city.id);
      expect(failing).toHaveLength(1);
      expect(failing[0]).toMatchObject({
        key: 'cityFailing', severity: 3, settlementId: city.id, x: city.x, y: city.y,
      });
      expect(failing[0].params.turns).toBeGreaterThan(0);
      settlementTick(world, city);
      expect(world.events.filter((event: any) => event.key === 'cityFailing' && event.settlementId === city.id)).toHaveLength(1);
      world.tick = DAYS_PER_YEAR * 4 + DAYS_PER_YEAR * 2 + 1;
      settlementTick(world, city);
      expect(city.alive).toBe(false);
      expect(world.events.some((event: any) => event.key === 'underAttack' && event.settlementId === city.id)).toBe(false);
      expect(world.events.some((event: any) => event.key === 'abandoned' && event.settlementId === city.id)).toBe(true);
    }, 40000);

    test('abandoning a player city tells the result without a misleading underAttack alert', () => {
      const world = createCampaignWorld({ seed: 'review-abandon-alert', rivals: 1 });
      const player = love(world);
      const capital = capitalOf(world, player);
      const before = world.events.length;
      abandonSettlement(world, capital, 'empty');
      const fresh = world.events.slice(before);
      expect(fresh.some((event: any) => event.key === 'underAttack')).toBe(false);
      expect(fresh.some((event: any) => event.key === 'abandoned' && event.settlementId === capital.id)).toBe(true);

      const world2 = createCampaignWorld({ seed: 'review-collapse-alert', rivals: 1 });
      const player2 = love(world2);
      const before2 = world2.events.length;
      collapseKingdom(world2, player2, 'review');
      const fresh2 = world2.events.slice(before2);
      expect(fresh2.some((event: any) => event.key === 'underAttack')).toBe(false);
      expect(fresh2.some((event: any) => event.key === 'collapse')).toBe(true);
    }, 30000);

    test('attacks on a player city record one underAttack event per turn with kingdom and location', () => {
      const world = createCampaignWorld({ seed: 'review-under-attack', rivals: 1 });
      const player = love(world);
      const rival = rivalsOf(world)[0];
      const capital = capitalOf(world, player);
      const cx = Math.floor(capital.x);
      const cy = Math.floor(capital.y);
      clearArea(world, cx, cy, 8);
      world.units.length = 0;
      makeWar(world, player, rival);
      const first = createUnit(world, 'warriors', rival.id, cx + 2, cy);
      const second = createUnit(world, 'warriors', rival.id, cx, cy + 2);
      refreshVision(world);
      const before = world.events.length;
      attack(world, first.id, { type: 'settlement', id: capital.id });
      attack(world, second.id, { type: 'settlement', id: capital.id });
      const fresh = world.events.slice(before).filter((event: any) => event.key === 'underAttack');
      expect(fresh).toHaveLength(1);
      expect(fresh[0]).toMatchObject({
        key: 'underAttack',
        severity: 3,
        settlementId: capital.id,
        params: { settlement: capital.name, kingdom: rival.name },
        x: capital.x,
        y: capital.y,
      });
      const world2 = createCampaignWorld({ seed: 'review-under-attack-turn', rivals: 1 });
      const player2 = love(world2);
      const rival2 = rivalsOf(world2)[0];
      const capital2 = capitalOf(world2, player2);
      const cx2 = Math.floor(capital2.x);
      const cy2 = Math.floor(capital2.y);
      clearArea(world2, cx2, cy2, 8);
      world2.units.length = 0;
      makeWar(world2, player2, rival2);
      if (!world2.campaign.met.includes(rival2.id)) world2.campaign.met.push(rival2.id);
      createUnit(world2, 'warriors', rival2.id, cx2 + 2, cy2);
      refreshVision(world2);
      const report = playTurn(world2);
      expect(report.items.some((event: any) => event.key === 'underAttack' && event.settlementId === capital2.id)).toBe(true);
      expect(report.items[0].key).toBe('underAttack');
    }, 40000);

    test('a threatened city with no warrior unit recommends warriors, or watchtower when materials are short', () => {
      const world = createCampaignWorld({ seed: 'unit-defend-rec', rivals: 1 });
      const player = love(world);
      const rival = rivalsOf(world)[0];
      const capital = capitalOf(world, player);
      world.units = world.units.filter((unit: any) => !(unit.kingdomId === player.id && unit.type === 'warriors'));
      // A warning alone counts as a threat before war is declared.
      ensureRelation(world, rival, player);
      rival.relations[player.id].warningTurn = world.campaign.turn;
      player.relations[rival.id].warningTurn = world.campaign.turn;
      const underWarning = productionOptions(world, capital.id).find((option: any) => option.recommended);
      expect(underWarning?.item).toBe('warriors');
      expect(underWarning?.blocked).toBeNull();

      // At war with empty stores, recommend the watchtower when it is available.
      makeWar(world, player, rival);
      player.tech.military = 1;
      capital.stage = 2;
      addBuildingInstantly(world, capital, 'mine');
      updatePopulation(world, capital);
      assignJobs(world, capital);
      capital.resources.wood = 0;
      capital.resources.stone = 0;
      const short = productionOptions(world, capital.id).find((option: any) => option.recommended);
      expect(short?.item).toBe('watchtower');
      expect(short?.blocked).toBeNull();
    }, 40000);
  });

  describe('saves, state and purity', () => {
    test('orphaned settler people return home and empty settler units are dropped on load', () => {
      const world = createCampaignWorld({ seed: 'unit-orphan-save' });
      const player = love(world);
      const capital = capitalOf(world, player);
      addAdults(world, capital, player, 4);
      expect(setProduction(world, capital.id, 'settlers')).toBe(true);
      finishSettlersNow(world, capital, world.campaign.production[capital.id]);
      const settler = world.units.find((unit: any) => unit.type === 'settlers' && unit.kingdomId === player.id);
      expect(settler).toBeTruthy();
      const peopleIds = [...settler.people];
      expect(peopleIds).toHaveLength(3);

      const payload = serializeWorld(world);
      payload.world.units = payload.world.units.filter((unit: any) => unit.id !== settler.id);
      const loaded = deserializeWorld(payload).world;
      expect(loaded.units.some((unit: any) => unit.id === settler.id)).toBe(false);
      for (const id of peopleIds) {
        const human = loaded.maps.humans.get(id);
        expect(human).toBeTruthy();
        expect(human.alive).toBe(true);
        expect(human.unitId).toBe(0);
        expect(human.homeId).toBe(capital.id);
        expect(human.kingdomId).toBe(player.id);
      }
      // The freed people are simulated again instead of being skipped forever.
      const before = loaded.maps.humans.get(peopleIds[0]);
      before.thinkAt = 0;
      expect(() => humanTick(loaded)).not.toThrow();

      const emptyPayload = serializeWorld(world);
      const rawSettler = emptyPayload.world.units.find((unit: any) => unit.id === settler.id);
      expect(rawSettler).toBeTruthy();
      rawSettler.people = [];
      const loadedEmpty = deserializeWorld(emptyPayload).world;
      expect(loadedEmpty.units.some((unit: any) => unit.id === settler.id)).toBe(false);
    }, 50000);

    test('campaign state carries validated tempers and met lists; legacy saves reveal territory', () => {
      const world = createCampaignWorld({ seed: 'unit-state-tempers' });
      const player = love(world);
      const rivals = rivalsOf(world);
      expect(world.campaign.met).toEqual([]);
      expect(Object.keys(world.campaign.tempers).sort()).toEqual(rivals.map((r: any) => String(r.id)).sort());
      expect(Object.values(world.campaign.tempers).some((temper: any) => temper === 'bold')).toBe(true);
      for (const temper of Object.values(world.campaign.tempers)) {
        expect(['bold', 'balanced', 'calm']).toContain(temper);
      }
      const again = createCampaignWorld({ seed: 'unit-state-tempers' });
      expect(again.campaign.tempers).toEqual(world.campaign.tempers);

      const raw = { ...world.campaign };
      delete raw.tempers;
      raw.met = [999999, rivals[0].id, rivals[0].id];
      const cleaned = cleanCampaign(raw, world);
      expect(cleaned.tempers).toEqual(world.campaign.tempers);
      expect(cleaned.met).toEqual([rivals[0].id]);

      const payload = serializeWorld(world);
      delete payload.world.arrays.explored;
      payload.world.units = [
        { id: 9001, type: 'scout', kingdomId: 999999, x: 2, y: 2, hp: 60, moves: 10, goal: null, stance: 'ready', people: [] },
        { id: 9002, type: 'dragon', kingdomId: player.id, x: 2, y: 2, hp: 60, moves: 10, goal: null, stance: 'ready', people: [] },
        { id: 9003, type: 'scout', kingdomId: player.id, x: 0, y: 0, hp: 60, moves: 10, goal: null, stance: 'ready', people: [] },
        { id: 9004, type: 'scout', kingdomId: player.id, x: 999, y: 999, hp: 60, moves: 10, goal: null, stance: 'ready', people: [] },
        { id: 9005, type: 'warriors', kingdomId: player.id, x: 5, y: 5, hp: 77, moves: 3, goal: null, stance: 'fortified', people: [] },
      ];
      // Ensure (5,5) is passable for the kept unit and (0,0) is water for the dropped one.
      const savedTerrain = payload.world.arrays.terrain;
      const rawBytes = Buffer.from(savedTerrain, 'base64');
      rawBytes[5 * world.size + 5] = TERRAIN.GRASS;
      rawBytes[0] = TERRAIN.DEEP_OCEAN;
      payload.world.arrays.terrain = rawBytes.toString('base64');
      const loaded = deserializeWorld(payload).world;
      expect(loaded.campaign).toBeTruthy();
      expect(loaded.explored).toBeTruthy();
      expect(isExplored(loaded, Math.floor(capitalOf(loaded, love(loaded)).x), Math.floor(capitalOf(loaded, love(loaded)).y))).toBe(true);
      expect(loaded.units.map((unit: any) => unit.id)).toContain(9005);
      expect(loaded.units.map((unit: any) => unit.id)).not.toContain(9001);
      expect(loaded.units.map((unit: any) => unit.id)).not.toContain(9002);
      expect(loaded.units.map((unit: any) => unit.id)).not.toContain(9003);
      expect(loaded.units.map((unit: any) => unit.id)).not.toContain(9004);
    }, 50000);

    test('option and preview functions never change the world, RNG, or campaign JSON', () => {
      const world = createCampaignWorld({ seed: 'unit-pure' });
      const player = love(world);
      const capital = capitalOf(world, player);
      const rival = rivalsOf(world)[0];
      meetAll(world);
      makeWar(world, player, rival);
      const scout = world.units.find((unit: any) => unit.type === 'scout' && unit.kingdomId === player.id);
      const warrior = world.units.find((unit: any) => unit.type === 'warriors' && unit.kingdomId === player.id);
      const rivalCapital = capitalOf(world, rival);
      const rivalUnit = createUnit(world, 'scout', rival.id, Math.floor(rivalCapital.x) + 1, Math.floor(rivalCapital.y));
      const rngBefore = world.rng.state;
      const jsonBefore = JSON.stringify(serializeWorld(world).world);
      for (let i = 0; i < 20; i += 1) {
        productionOptions(world, capital.id);
        productionStatus(world, capital.id);
        pendingDecisions(world);
        reachableTiles(world, scout.id);
        pathPreview(world, scout.id, indexOfTile(world, Math.floor(capital.x) + 4, Math.floor(capital.y) + 4));
        suggestedSites(world, scout.id, 3);
        citySite(world, Math.floor(capital.x) + 12, Math.floor(capital.y));
        attackPreview(world, warrior.id, { type: 'unit', id: rivalUnit.id });
        attackTargets(world, warrior.id);
        cityDefense(world, rivalCapital);
        victoryStatus(world);
        diplomacyOptions(world, rival.id);
      }
      expect(world.rng.state).toBe(rngBefore);
      expect(JSON.stringify(serializeWorld(world).world)).toBe(jsonBefore);
    }, 40000);
  });
});

function settleNextTick(world: World, settlement: any) {
  world.tick = 100;
  settlementTick(world, settlement);
}
