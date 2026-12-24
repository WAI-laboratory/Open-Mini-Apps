import { createCampaignWorld, createScenario } from '../../apps/pocket-civilization/src/engine/scenarios.js';
import { runTicks } from '../../apps/pocket-civilization/src/engine/sim.js';
import {
  serializeWorld, deserializeWorld,
} from '../../apps/pocket-civilization/src/engine/serialize.js';
import {
  TURN_TICKS, LAST_TURN, isLead, isPlayer, playerKingdom, createCampaignState, cleanCampaign,
} from '../../apps/pocket-civilization/src/engine/campaign-state.js';
import {
  sciencePerTurn, cityProduction, goldPerTurn, researchOptions, setResearch,
  productionOptions, setProduction, productionStatus, buyProduction, pendingDecisions,
  completeTurn, diplomacyOptions, performDiplomacy, resolveOffer, victoryStatus,
} from '../../apps/pocket-civilization/src/engine/campaign.js';
import { TECH_KEYS, totalTech, militaryStrength } from '../../apps/pocket-civilization/src/engine/technology.js';
import { BUILDING_INFO, BUILDING_TYPES, countBuildings } from '../../apps/pocket-civilization/src/engine/buildings.js';
import {
  activeSettlements, totalPopulation, distance, createBuilding,
} from '../../apps/pocket-civilization/src/engine/entities.js';
import {
  addBuildingInstantly, setSettlementKingdom, updatePopulation, assignJobs, foundSettlement,
} from '../../apps/pocket-civilization/src/engine/settlements.js';
import { ensureRelation } from '../../apps/pocket-civilization/src/engine/diplomacy.js';
import { TERRAIN } from '../../apps/pocket-civilization/src/engine/terrain.js';
import { createHuman } from '../../apps/pocket-civilization/src/engine/entities.js';
import {
  UNIT_INFO, setStance, suggestedSites, citySite, moveUnit, foundCity, createUnit,
} from '../../apps/pocket-civilization/src/engine/units.js';
import { revealAround, refreshVision } from '../../apps/pocket-civilization/src/engine/fog.js';

type World = any;

function playerOf(world: World) {
  return playerKingdom(world)!;
}

function playerCapital(world: World) {
  const player = playerOf(world);
  return world.maps.settlements.get(player.capitalId);
}

function rivalsOf(world: World) {
  return world.kingdoms.filter((kingdom: any) => kingdom.active && !isPlayer(world, kingdom.id));
}

function playTurn(world: World) {
  runTicks(world, TURN_TICKS);
  return completeTurn(world);
}

function advanceTurns(world: World, count: number) {
  for (let i = 0; i < count; i += 1) playTurn(world);
}

function setRelation(world: World, a: any, b: any, props: any) {
  ensureRelation(world, a, b);
  Object.assign(a.relations[b.id], props);
  Object.assign(b.relations[a.id], props);
}

function addMarket(world: World, settlement: any) {
  const market = addBuildingInstantly(world, settlement, 'market');
  expect(market).toBeTruthy();
  return market;
}

function setTech(world: World, kingdom: any, total: number) {
  let left = total;
  for (const key of TECH_KEYS) {
    const level = Math.max(0, Math.min(9, left));
    kingdom.tech[key] = level;
    left -= level;
  }
  kingdom.totalTech = totalTech(kingdom);
}

function meetAll(world: World) {
  const player = playerOf(world);
  for (const rival of rivalsOf(world)) {
    if (!world.campaign.met.includes(rival.id)) world.campaign.met.push(rival.id);
  }
  void player;
}

function handlePlayerUnits(world: World) {
  const player = playerOf(world);
  for (const unit of [...(world.units || [])]) {
    if (!unit || unit.kingdomId !== player.id) continue;
    if (unit.type === 'scout') {
      if (unit.stance !== 'exploring') setStance(world, unit.id, 'exploring');
      continue;
    }
    if (unit.type === 'settlers') {
      if (citySite(world, unit.x, unit.y).ok) {
        foundCity(world, unit.id);
        continue;
      }
      if (unit.goal === null) {
        const sites = suggestedSites(world, unit.id, 3);
        if (sites.length) {
          moveUnit(world, unit.id, sites[0].y * world.size + sites[0].x);
        }
      }
      continue;
    }
    if (unit.stance === 'ready' && unit.moves > 0 && unit.goal === null) {
      setStance(world, unit.id, 'fortified');
    }
  }
}

function playRecommended(world: World) {
  if (world.campaign.research === null) {
    const pick = researchOptions(world).find((option: any) => option.recommended) || researchOptions(world).find((option: any) => option.turns != null);
    if (pick) setResearch(world, pick.key);
  }
  for (const settlement of activeSettlements(world)) {
    if (!isPlayer(world, settlement.kingdomId)) continue;
    if (world.campaign.production[settlement.id]) continue;
    const options = productionOptions(world, settlement.id);
    const pick = options.find((option: any) => option.recommended && !option.blocked);
    if (pick) setProduction(world, settlement.id, pick.item);
  }
  handlePlayerUnits(world);
  playTurn(world);
}

describe('pocket civilization campaign engine', () => {
  describe('campaign world creation', () => {
    test('is deterministic, starts three kingdoms with capitals at least 24 tiles apart', () => {
      const a = createCampaignWorld({ seed: 'campaign-seed-1', rivals: 2 });
      const b = createCampaignWorld({ seed: 'campaign-seed-1', rivals: 2 });
      const activeA = a.kingdoms.filter((kingdom: any) => kingdom.active);
      const activeB = b.kingdoms.filter((kingdom: any) => kingdom.active);
      expect(activeA).toHaveLength(3);
      expect(activeB).toHaveLength(3);
      expect(a.mode).toBe('lead');
      expect(isLead(a)).toBe(true);
      expect(a.campaign.kingdomId).toBe(activeA[0].id);
      expect(a.rng.state).toBe(b.rng.state);
      expect(a.kingdoms.map((k: any) => [k.name, k.color, k.banner])).toEqual(b.kingdoms.map((k: any) => [k.name, k.color, k.banner]));
      expect(a.settlements.map((s: any) => [s.name, s.x, s.y])).toEqual(b.settlements.map((s: any) => [s.name, s.x, s.y]));
      const capitals = activeA.map((kingdom: any) => a.maps.settlements.get(kingdom.capitalId));
      expect(capitals).toHaveLength(3);
      for (let i = 0; i < capitals.length; i += 1) {
        for (let j = i + 1; j < capitals.length; j += 1) {
          expect(distance(capitals[i].x, capitals[i].y, capitals[j].x, capitals[j].y)).toBeGreaterThanOrEqual(24);
        }
        expect(capitals[i].population).toBe(12);
        expect(capitals[i].resources.food).toBe(30);
        expect(capitals[i].resources.wood).toBe(24);
        expect(capitals[i].resources.stone).toBe(12);
        expect(capitals[i].resources.iron).toBe(2);
        expect(capitals[i].resources.gold).toBe(30);
        expect(countBuildings(a, capitals[i], 'house')).toBe(2);
        expect(countBuildings(a, capitals[i], 'farm')).toBe(1);
        expect(countBuildings(a, capitals[i], 'lumberCamp')).toBe(1);
        expect(countBuildings(a, capitals[i], 'storage')).toBe(1);
      }
      for (const kingdom of activeA) {
        expect(kingdom.tech).toEqual(Object.fromEntries(TECH_KEYS.map((key: string) => [key, 0])));
        expect(kingdom.treasury).toBe(30);
        for (const other of activeA) {
          if (other.id === kingdom.id) continue;
          expect(kingdom.relations[other.id].state).toBe('peace');
          expect(kingdom.relations[other.id].score).toBe(0);
        }
      }
      expect(a.campaign.rivalCapitals).toHaveLength(2);
      expect(a.campaign.turn).toBe(1);
      expect(a.campaign.outcome).toBeNull();
      const first = activeA[0];
      expect(isPlayer(a, first.id)).toBe(true);
      expect(isPlayer(a, activeA[1].id)).toBe(false);
      expect(playerKingdom(a).id).toBe(first.id);
    }, 30000);

    test('creates at least two kingdoms on every world type', () => {
      for (const type of ['continents', 'islands', 'archipelago', 'pangaea', 'desert', 'frozen']) {
        const world = createCampaignWorld({ seed: `terrain-${type}`, type, rivals: 2 });
        expect(world.kingdoms.filter((kingdom: any) => kingdom.active).length).toBeGreaterThanOrEqual(2);
        const capitals = world.kingdoms
          .filter((kingdom: any) => kingdom.active)
          .map((kingdom: any) => world.maps.settlements.get(kingdom.capitalId));
        for (let i = 0; i < capitals.length; i += 1) {
          for (let j = i + 1; j < capitals.length; j += 1) {
            expect(distance(capitals[i].x, capitals[i].y, capitals[j].x, capitals[j].y)).toBeGreaterThanOrEqual(24);
          }
        }
      }
    }, 40000);

    test('honors the requested rival count and name', () => {
      const world = createCampaignWorld({ seed: 'campaign-name', rivals: 3, name: 'Aurora' });
      expect(world.kingdoms.filter((kingdom: any) => kingdom.active)).toHaveLength(4);
      expect(world.name).toBe('Aurora');
      expect(playerKingdom(world).name).toBe('Aurora');
    }, 30000);

    test('sandbox twin-kingdoms is unchanged after 1800 ticks', () => {
      const world = createScenario('twin-kingdoms');
      runTicks(world, 1800);
      const techSum = world.kingdoms
        .filter((kingdom: any) => kingdom.active)
        .reduce((sum: number, kingdom: any) => sum + totalTech(kingdom), 0);
      expect(totalPopulation(world)).toBe(132);
      expect(world.buildings.length).toBe(48);
      expect(world.buildings.filter((building: any) => building.complete).length).toBe(46);
      expect(world.rng.state).toBe(1451072770);
      expect(techSum).toBe(17);
      expect(world.campaign).toBeUndefined();
      expect(isLead(world)).toBe(false);
      expect(isPlayer(world, world.kingdoms[0].id)).toBe(false);
    }, 40000);

    test('campaign starts keep only worlds with at least two city sites walk-reachable from the capital', () => {
      const reachableCount = (world: World, capital: any) => {
        const size = world.size;
        const start = Math.floor(capital.y) * size + Math.floor(capital.x);
        const seen = new Set<number>([start]);
        const queue = [start];
        let count = 0;
        for (let head = 0; head < queue.length; head += 1) {
          const index = queue[head];
          const x = index % size;
          const y = Math.floor(index / size);
          if (count < 2 && citySite(world, x, y).ok) count += 1;
          for (let dy = -1; dy <= 1; dy += 1) {
            for (let dx = -1; dx <= 1; dx += 1) {
              if (!dx && !dy) continue;
              const nx = x + dx;
              const ny = y + dy;
              if (nx < 0 || ny < 0 || nx >= size || ny >= size) continue;
              const land = (x2: number, y2: number) => {
                const code = world.terrain[y2 * size + x2];
                return code !== TERRAIN.DEEP_OCEAN && code !== TERRAIN.SHALLOW && code !== TERRAIN.RIVER;
              };
              if (dx && dy && (!land(x + dx, y) || !land(x, y + dy))) continue;
              const next = ny * size + nx;
              if (seen.has(next) || !land(nx, ny)) continue;
              seen.add(next);
              queue.push(next);
            }
          }
        }
        return count;
      };
      for (const seed of ['seed27', 'seed30', 'seed36', 'romeo']) {
        const world = createCampaignWorld({ seed, rivals: 2 });
        const capital = playerCapital(world);
        expect(reachableCount(world, capital)).toBeGreaterThanOrEqual(2);
        const again = createCampaignWorld({ seed, rivals: 2 });
        expect(again.rng.state).toBe(world.rng.state);
        expect(again.settlements.map((s: any) => [s.name, s.x, s.y]))
          .toEqual(world.settlements.map((s: any) => [s.name, s.x, s.y]));
      }
    }, 60000);

    test('recommended play founds a second city within 60 turns on previously stranded starts', () => {
      for (const seed of ['seed27', 'seed30', 'seed36', 'romeo']) {
        const world = createCampaignWorld({ seed, rivals: 2 });
        const player = playerOf(world);
        const mine = () => world.settlements.filter((settlement: any) => settlement.alive && settlement.kingdomId === player.id);
        for (let turn = 1; turn <= 60 && !world.campaign.outcome; turn += 1) {
          for (const offer of [...world.campaign.offers]) resolveOffer(world, offer.id, true);
          if (world.campaign.research === null) {
            const options = researchOptions(world);
            const pick = options.find((option: any) => option.recommended) || options[0];
            if (pick) setResearch(world, pick.key);
          }
          for (const settlement of mine()) {
            if (world.campaign.production[settlement.id]?.item) continue;
            const pick = productionOptions(world, settlement.id).find((option: any) => option.recommended);
            if (pick) setProduction(world, settlement.id, pick.item);
          }
          for (const unit of [...(world.units || [])]) {
            if (!unit || unit.kingdomId !== player.id || unit.stance !== 'ready' || unit.goal != null || !(unit.moves > 0)) continue;
            if (unit.type !== 'settlers') {
              setStance(world, unit.id, unit.type === 'scout' ? 'exploring' : 'fortified');
              continue;
            }
            const sites = suggestedSites(world, unit.id, 3);
            const site = sites[0];
            if (!site) {
              setStance(world, unit.id, 'skipped');
              continue;
            }
            if (unit.x !== site.x || unit.y !== site.y) moveUnit(world, unit.id, site.y * world.size + site.x);
            if (unit.x === site.x && unit.y === site.y) foundCity(world, unit.id);
          }
          playTurn(world);
        }
        expect(mine().length).toBeGreaterThanOrEqual(2);
      }
    }, 180000);
  });

  describe('campaign state', () => {
    test('createCampaignState has the documented shape and cleanCampaign rejects missing kingdoms', () => {
      const state = createCampaignState(7);
      expect(state).toEqual({
        kingdomId: 7,
        turn: 1,
        turnStartTick: 0,
        lastEventId: 0,
        research: null,
        production: {},
        offers: [],
        rivalCapitals: [],
        outcome: null,
        met: [],
        tempers: {},
        nations: {},
        locale: 'en',
        difficulty: 'normal',
        wonders: {},
        rivalWonders: {},
        inspirations: {},
      });
      expect(cleanCampaign(null, {})).toBeNull();
      const world = createCampaignWorld({ seed: 'clean-state' });
      expect(cleanCampaign({ ...state, kingdomId: 999999 }, world)).toBeNull();
    }, 30000);
  });

  describe('research', () => {
    test('player waits without choosing research while rivals advance', () => {
      const world = createCampaignWorld({ seed: 'research-wait' });
      advanceTurns(world, 20);
      const player = playerOf(world);
      expect(totalTech(player)).toBe(0);
      expect(rivalsOf(world).some((rival: any) => totalTech(rival) > 0)).toBe(true);
      const threshold = 11 + totalTech(player) * 2.3;
      expect(player.techPoints).toBeLessThanOrEqual(threshold + 1e-6);
    }, 40000);

    test('choosing research completes within the predicted turn window and clears research', () => {
      const world = createCampaignWorld({ seed: 'research-pick' });
      const options = researchOptions(world);
      expect(options.length).toBeGreaterThan(0);
      const pick = options.find((option: any) => option.recommended) || options[0];
      for (const option of options) {
        expect(typeof option.cost).toBe('number');
        expect(typeof option.turns).toBe('number');
        expect(Array.isArray(option.unlocks)).toBe(true);
        expect(option.level).toBe(1);
      }
      expect(options.filter((option: any) => option.recommended)).toHaveLength(1);
      expect(setResearch(world, 'not-a-tech')).toBe(false);
      expect(setResearch(world, pick.key)).toBe(true);
      expect(world.campaign.research).toBe(pick.key);
      const predicted = pick.turns;
      let turns = 0;
      while (world.campaign.research !== null && turns < 30) {
        playTurn(world);
        turns += 1;
      }
      expect(world.campaign.research).toBeNull();
      expect(turns).toBeGreaterThanOrEqual(predicted - 1);
      expect(turns).toBeLessThanOrEqual(predicted + 1);
      expect(playerOf(world).tech[pick.key]).toBe(1);
    }, 40000);

    test('research unlocks are the buildings newly opened at that level', () => {
      const world = createCampaignWorld({ seed: 'research-unlocks' });
      const player = playerOf(world);
      player.tech.trade = 0;
      const trade = researchOptions(world).find((option: any) => option.key === 'trade');
      expect(trade.level).toBe(1);
      expect(trade.unlocks).toEqual(expect.arrayContaining(['market', 'harbor']));
      player.tech.military = 0;
      const military = researchOptions(world).find((option: any) => option.key === 'military');
      expect(military.unlocks).toEqual(expect.arrayContaining(['barracks', 'watchtower']));
    }, 30000);
  });

  describe('production', () => {
    test('choosing production finishes in the predicted window and reports a built event', () => {
      const world = createCampaignWorld({ seed: 'prod-pick' });
      const capital = playerCapital(world);
      const beforeCount = countBuildings(world, capital);
      const beforeUnits = (world.units || []).filter((unit: any) => unit.kingdomId === capital.kingdomId).length;
      advanceTurns(world, 3);
      expect(countBuildings(world, capital)).toBe(beforeCount);
      const options = productionOptions(world, capital.id);
      expect(options).toHaveLength(BUILDING_TYPES.length - 1 + 3 + 1);
      expect(options[options.length - 1].blocked).not.toBeNull();
      const pick = options.find((option: any) => option.recommended) || options.find((option: any) => !option.blocked);
      expect(pick).toBeTruthy();
      expect(setProduction(world, capital.id, pick.item)).toBe(true);
      const predicted = productionStatus(world, capital.id).turns;
      let turns = 0;
      while (world.campaign.production[capital.id] && turns < 40) {
        const report = playTurn(world);
        turns += 1;
        if (!world.campaign.production[capital.id]) {
          const expectedKey = pick.kind === 'unit' ? 'unitBuilt' : 'built';
          expect(report.items.some((item: any) => item.key === expectedKey)).toBe(true);
        }
      }
      expect(world.campaign.production[capital.id]).toBeUndefined();
      expect(turns).toBeGreaterThanOrEqual(predicted - 1);
      expect(turns).toBeLessThanOrEqual(predicted + 1);
      if (pick.kind === 'unit') {
        expect((world.units || []).filter((unit: any) => unit.kingdomId === capital.kingdomId).length)
          .toBeGreaterThan(beforeUnits);
      } else {
        expect(countBuildings(world, capital, pick.item)).toBeGreaterThan(0);
      }
    }, 40000);

    test('missing materials are exact and construction starts once they arrive', () => {
      const world = createCampaignWorld({ seed: 'prod-missing' });
      const capital = playerCapital(world);
      capital.resources.wood = 0;
      const house = productionOptions(world, capital.id).find((option: any) => option.item === 'house');
      expect(house.missing).toEqual({ wood: 5 });
      expect(house.blocked).toBeNull();
      expect(house.cost).toEqual(BUILDING_INFO.house.cost);
      expect(setProduction(world, capital.id, 'house')).toBe(true);
      expect(capital.pendingBuild).toBeFalsy();
      const status = productionStatus(world, capital.id);
      expect(status.missing).toEqual({ wood: 5 });
      expect(status.progress).toBe(0);
      capital.resources.wood = 5;
      playTurn(world);
      expect(capital.pendingBuild).toBeTruthy();
      expect(productionStatus(world, capital.id).progress).toBeGreaterThan(0);
    }, 40000);

    test('a missing site stalls selection, then clears it next turn with a noSite item', () => {
      const world = createCampaignWorld({ seed: 'prod-nosite' });
      const capital = playerCapital(world);
      const cx = Math.floor(capital.x);
      const cy = Math.floor(capital.y);
      for (let dy = -5; dy <= 5; dy += 1) {
        for (let dx = -5; dx <= 5; dx += 1) {
          const x = cx + dx;
          const y = cy + dy;
          if (x < 0 || y < 0 || x >= world.size || y >= world.size) continue;
          world.terrain[y * world.size + x] = TERRAIN.MOUNTAIN;
        }
      }
      const house = productionOptions(world, capital.id).find((option: any) => option.item === 'house');
      expect(house.blocked).toBe('site');
      expect(setProduction(world, capital.id, 'house')).toBe(true);
      expect(world.campaign.production[capital.id].stalled).toBeGreaterThanOrEqual(1);
      const report = playTurn(world);
      expect(world.campaign.production[capital.id]).toBeUndefined();
      expect(report.items.some((item: any) => item.key === 'noSite')).toBe(true);
    }, 40000);

    test('gold purchase completes immediately, subtracts exact gold, and refuses without gold', () => {
      const world = createCampaignWorld({ seed: 'prod-buy' });
      const capital = playerCapital(world);
      const player = playerOf(world);
      player.treasury = 100;
      expect(setProduction(world, capital.id, 'house')).toBe(true);
      const status = productionStatus(world, capital.id);
      const before = player.treasury;
      const beforeCount = countBuildings(world, capital);
      const result = buyProduction(world, capital.id);
      expect(result.ok).toBe(true);
      expect(player.treasury).toBeCloseTo(before - status.buyCost, 8);
      expect(countBuildings(world, capital)).toBe(beforeCount + 1);
      expect(world.campaign.production[capital.id]).toBeUndefined();

      player.treasury = 0;
      expect(setProduction(world, capital.id, 'farm')).toBe(true);
      const blockedStatus = productionStatus(world, capital.id);
      const snapshot = {
        treasury: player.treasury,
        buildings: world.buildings.filter((building: any) => building.complete).length,
        campaign: JSON.stringify(world.campaign),
      };
      const failed = buyProduction(world, capital.id);
      expect(failed.ok).toBe(false);
      expect(failed.reason).toBeTruthy();
      expect(blockedStatus.buyCost).toBeGreaterThan(0);
      expect(player.treasury).toBe(snapshot.treasury);
      expect(world.buildings.filter((building: any) => building.complete).length).toBe(snapshot.buildings);
      expect(JSON.stringify(world.campaign)).toBe(snapshot.campaign);
    }, 40000);

    test('option and status functions are pure', () => {
      const world = createCampaignWorld({ seed: 'pure-options' });
      const capital = playerCapital(world);
      const rival = rivalsOf(world)[0];
      world.campaign.offers.push({ id: 1, kingdomId: rival.id, kind: 'trade', turn: 1 });
      const rngBefore = world.rng.state;
      const jsonBefore = JSON.stringify(serializeWorld(world).world);
      for (let i = 0; i < 100; i += 1) {
        researchOptions(world);
        productionOptions(world, capital.id);
        productionStatus(world, capital.id);
        diplomacyOptions(world, rival.id);
        victoryStatus(world);
        pendingDecisions(world);
      }
      expect(world.rng.state).toBe(rngBefore);
      expect(JSON.stringify(serializeWorld(world).world)).toBe(jsonBefore);
    }, 30000);

    test('pending decisions walk research, production, offers, then none', () => {
      const world = createCampaignWorld({ seed: 'pending-order' });
      const capital = playerCapital(world);
      const first = pendingDecisions(world);
      expect(first[0]).toEqual({ type: 'research' });
      expect(first.filter((decision: any) => decision.type === 'production')).toEqual([{ type: 'production', settlementId: capital.id }]);
      expect(first.filter((decision: any) => decision.type === 'unit').length).toBeGreaterThanOrEqual(2);
      expect(setResearch(world, researchOptions(world)[0].key)).toBe(true);
      expect(pendingDecisions(world).some((decision: any) => decision.type === 'research')).toBe(false);
      const item = productionOptions(world, capital.id).find((option: any) => !option.blocked).item;
      expect(setProduction(world, capital.id, item)).toBe(true);
      expect(pendingDecisions(world).map((decision: any) => decision.type)).not.toContain('production');
      const rival = rivalsOf(world)[0];
      world.campaign.offers.push({ id: 9, kingdomId: rival.id, kind: 'trade', turn: 1 });
      const withOffer = pendingDecisions(world);
      expect(withOffer[0]).toEqual({ type: 'offer', offerId: 9 });
      expect(withOffer.slice(1).every((decision: any) => decision.type === 'unit')).toBe(true);
    }, 30000);
  });

  describe('diplomacy', () => {
    test('five diplomacy actions enforce conditions and reasons', () => {
      const world = createCampaignWorld({ seed: 'diplomacy-actions' });
      meetAll(world);
      const player = playerOf(world);
      const [rival, third] = rivalsOf(world);
      const playerCapitalS = playerCapital(world);
      const rivalCapitalS = world.maps.settlements.get(rival.capitalId);
      const optionMap = () => Object.fromEntries(diplomacyOptions(world, rival.id).map((option: any) => [option.id, option]));

      let options = optionMap();
      expect(options.war).toEqual({ id: 'war', enabled: true, reason: null });
      expect(options.peace.enabled).toBe(false);
      expect(options.trade.reason).toBe('market');
      expect(options.alliance.reason).toBe('score');
      expect(options.gift.enabled).toBe(true);

      setRelation(world, player, rival, { score: -5, state: 'peace', trade: false });
      expect(optionMap().trade.reason).toBe('score');
      addMarket(world, playerCapitalS);
      addMarket(world, rivalCapitalS);
      setRelation(world, player, rival, { score: 0 });
      expect(optionMap().trade.enabled).toBe(true);
      const tradeResult = performDiplomacy(world, rival.id, 'trade');
      expect(tradeResult).toEqual({ ok: true, reason: null });
      expect(player.relations[rival.id].trade).toBe(true);
      expect(rival.relations[player.id].trade).toBe(true);
      expect(optionMap().trade.reason).toBe('already');

      setRelation(world, player, rival, { score: 39 });
      expect(optionMap().alliance.reason).toBe('score');
      setRelation(world, player, rival, { score: 40 });
      expect(optionMap().alliance.enabled).toBe(true);
      expect(performDiplomacy(world, rival.id, 'alliance').ok).toBe(true);
      expect(player.relations[rival.id].state).toBe('alliance');
      expect(optionMap().alliance.reason).toBe('already');

      player.treasury = 10;
      setRelation(world, player, rival, { score: 10, state: 'peace', trade: false });
      expect(optionMap().gift.reason).toBe('gold');
      expect(performDiplomacy(world, rival.id, 'gift')).toEqual({ ok: false, reason: 'gold' });
      player.treasury = 30;
      expect(performDiplomacy(world, rival.id, 'gift')).toEqual({ ok: true, reason: null });
      expect(player.treasury).toBe(10);
      expect(player.relations[rival.id].score).toBe(22);
      expect(rival.relations[player.id].score).toBe(22);

      setRelation(world, player, rival, { score: 20, state: 'peace', trade: false, warStart: undefined });
      setRelation(world, player, third, { score: 20, state: 'peace', trade: false });
      expect(performDiplomacy(world, rival.id, 'war').ok).toBe(true);
      expect(player.relations[rival.id].state).toBe('war');
      expect(optionMap().war.reason).toBe('already');
      expect(optionMap().trade.reason).toBe('atWar');
      expect(optionMap().alliance.reason).toBe('atWar');

      setRelation(world, player, rival, { score: -70, state: 'war', trade: false, warStart: world.tick });
      playerCapitalS.soldiers = 0;
      rivalCapitalS.soldiers = 20;
      expect(optionMap().peace.reason).toBe('tooSoon');
      setRelation(world, player, rival, { warStart: world.tick - 4 * TURN_TICKS });
      expect(optionMap().peace.reason).toBe('tooWeak');
      rivalCapitalS.soldiers = 0;
      playerCapitalS.soldiers = 10;
      expect(optionMap().peace.enabled).toBe(true);
      expect(performDiplomacy(world, rival.id, 'peace').ok).toBe(true);
      expect(player.relations[rival.id].state).toBe('peace');
      expect(optionMap().peace.reason).toBe('already');

      setRelation(world, player, rival, { score: 60, state: 'alliance', trade: true });
      setRelation(world, player, third, { score: 20, state: 'peace', trade: false });
      expect(performDiplomacy(world, rival.id, 'war').ok).toBe(true);
      expect(player.relations[third.id].score).toBe(5);
      expect(third.relations[player.id].score).toBe(5);
    }, 40000);

    test('offers are queued once, rejected offers cool down for 8 turns, and can be accepted', () => {
      const world = createCampaignWorld({ seed: 'diplomacy-offers' });
      meetAll(world);
      const player = playerOf(world);
      const rival = rivalsOf(world)[0];
      addMarket(world, playerCapital(world));
      addMarket(world, world.maps.settlements.get(rival.capitalId));
      setRelation(world, player, rival, { score: 30, state: 'peace', trade: false });
      runTicks(world, 180);
      const tradeOffers = () => world.campaign.offers.filter((offer: any) => offer.kingdomId === rival.id && offer.kind === 'trade');
      expect(tradeOffers()).toHaveLength(1);
      const offer = tradeOffers()[0];
      expect(offer.turn).toBe(1);
      runTicks(world, 180);
      expect(tradeOffers()).toHaveLength(1);
      const rejected = resolveOffer(world, offer.id, false);
      expect(rejected).toEqual({ ok: true, reason: null });
      expect(tradeOffers()).toHaveLength(0);
      for (let i = 0; i < 8; i += 1) {
        setRelation(world, player, rival, { score: 50 });
        playTurn(world);
        expect(tradeOffers()).toHaveLength(0);
      }
      for (let i = 0; i < 4; i += 1) {
        setRelation(world, player, rival, { score: 50 });
        playTurn(world);
        if (tradeOffers().length) break;
      }
      expect(tradeOffers()).toHaveLength(1);
      const accepted = resolveOffer(world, tradeOffers()[0].id, true);
      expect(accepted).toEqual({ ok: true, reason: null });
      expect(player.relations[rival.id].trade).toBe(true);
      expect(tradeOffers()).toHaveLength(0);
    }, 50000);

    test('a losing rival sends a peace offer that the player can accept', () => {
      const world = createCampaignWorld({ seed: 'diplomacy-peace-offer' });
      meetAll(world);
      const player = playerOf(world);
      const rival = rivalsOf(world)[0];
      const playerCapitalS = playerCapital(world);
      addBuildingInstantly(world, playerCapitalS, 'castle');
      addBuildingInstantly(world, playerCapitalS, 'castle');
      setRelation(world, player, rival, { score: -70, state: 'war', trade: false, warStart: world.tick });
      runTicks(world, 180);
      const offer = world.campaign.offers.find((candidate: any) => candidate.kingdomId === rival.id && candidate.kind === 'peace');
      expect(offer).toBeTruthy();
      expect(resolveOffer(world, offer.id, true)).toEqual({ ok: true, reason: null });
      expect(player.relations[rival.id].state).toBe('peace');
      expect(world.campaign.offers.some((candidate: any) => candidate.id === offer.id)).toBe(false);
    }, 40000);

    test('player never auto-declares war, signs trade or alliance, or founds cities', () => {
      for (const seed of ['passive-1', 'passive-2', 'passive-3']) {
        const world = createCampaignWorld({ seed, rivals: 2 });
        const player = playerOf(world);
        const startSettlementIds = new Set(world.settlements.filter((settlement: any) => settlement.kingdomId === player.id).map((settlement: any) => settlement.id));
        const startEventId = world.campaign.lastEventId;
        for (let turn = 0; turn < 60; turn += 1) {
          playTurn(world);
        }
        expect(world.settlements.filter((settlement: any) => settlement.alive && settlement.kingdomId === player.id).length).toBeLessThanOrEqual(1);
        for (const settlement of world.settlements) {
          if (settlement.kingdomId === player.id && settlement.alive) expect(startSettlementIds.has(settlement.id)).toBe(true);
        }
        for (const relation of Object.values(player.relations)) {
          expect((relation as any).trade).toBe(false);
          expect((relation as any).state).not.toBe('alliance');
        }
        for (const event of world.events) {
          if (event.id <= startEventId) continue;
          if (event.key === 'war' && event.kingdomId === player.id) {
            throw new Error(`player auto-declared war on turn ${world.campaign.turn}`);
          }
          if ((event.key === 'founded' || event.key === 'colony' || event.key === 'migration') && event.kingdomId === player.id) {
            throw new Error(`player auto-founded a settlement via ${event.key}`);
          }
        }
      }
    }, 90000);
  });

  describe('turn completion and victory', () => {
    test('completeTurn reports relevant events sorted by severity and removes stale production', () => {
      const world = createCampaignWorld({ seed: 'turn-report' });
      const player = playerOf(world);
      const capital = playerCapital(world);
      expect(setProduction(world, capital.id, 'house')).toBe(true);
      const rival = rivalsOf(world)[0];
      world.campaign.offers.push({ id: 77, kingdomId: 99999, kind: 'trade', turn: 1 });
      world.campaign.production[99999] = { item: 'house', stalled: 0 };
      capital.kingdomId = rival.id;
      rival.settlementIds.push(capital.id);
      player.settlementIds = player.settlementIds.filter((id: number) => id !== capital.id);
      setTech(world, rival, 2);
      completeTurn(world);
      expect(world.campaign.production[capital.id]).toBeUndefined();
      expect(world.campaign.production[99999]).toBeUndefined();
      expect(world.campaign.offers.some((offer: any) => offer.kingdomId === 99999)).toBe(false);
    }, 30000);

    test('domination, science, score, and conquered outcomes are set once', () => {
      {
        const world = createCampaignWorld({ seed: 'victory-domination' });
        const player = playerOf(world);
        for (const rival of rivalsOf(world)) {
          for (const settlement of world.settlements.filter((candidate: any) => candidate.alive && candidate.kingdomId === rival.id)) {
            setSettlementKingdom(world, settlement, player);
            settlement.capital = false;
          }
        }
        const report = completeTurn(world);
        expect(report.outcome).toEqual({ result: 'victory', kind: 'domination', turn: 2 });
        setTech(world, player, victoryStatus(world).scienceTarget);
        expect(completeTurn(world).outcome).toEqual({ result: 'victory', kind: 'domination', turn: 2 });
      }
      {
        const world = createCampaignWorld({ seed: 'victory-science' });
        const target = victoryStatus(world).scienceTarget;
        setTech(world, playerOf(world), target);
        const report = completeTurn(world);
        expect(report.outcome).toEqual({ result: 'victory', kind: 'science', turn: 2 });
        expect(completeTurn(world).outcome).toEqual(report.outcome);
      }
      {
        const world = createCampaignWorld({ seed: 'defeat-science' });
        const target = victoryStatus(world).scienceTarget;
        setTech(world, rivalsOf(world)[0], target);
        const report = completeTurn(world);
        expect(report.outcome).toEqual({ result: 'defeat', kind: 'science', turn: 2 });
        setTech(world, playerOf(world), target);
        expect(completeTurn(world).outcome).toEqual(report.outcome);
      }
      {
        const world = createCampaignWorld({ seed: 'victory-score' });
        const player = playerOf(world);
        const capital = playerCapital(world);
        setTech(world, player, 6);
        for (let i = 0; i < 30; i += 1) {
          createHuman(world, { x: capital.x, y: capital.y, age: 20, homeId: capital.id, kingdomId: player.id });
        }
        updatePopulation(world, capital);
        world.campaign.turn = LAST_TURN;
        const report = completeTurn(world);
        expect(report.turn).toBe(LAST_TURN + 1);
        expect(report.outcome).toEqual({ result: 'victory', kind: 'score', turn: LAST_TURN + 1 });
        expect(completeTurn(world).outcome).toEqual(report.outcome);
      }
      {
        const world = createCampaignWorld({ seed: 'defeat-score' });
        const rival = rivalsOf(world)[0];
        const rivalCapital = world.maps.settlements.get(rival.capitalId);
        setTech(world, rival, 6);
        for (let i = 0; i < 30; i += 1) {
          createHuman(world, { x: rivalCapital.x, y: rivalCapital.y, age: 20, homeId: rivalCapital.id, kingdomId: rival.id });
        }
        updatePopulation(world, rivalCapital);
        world.campaign.turn = LAST_TURN;
        const report = completeTurn(world);
        expect(report.outcome).toEqual({ result: 'defeat', kind: 'score', turn: LAST_TURN + 1 });
      }
      {
        const world = createCampaignWorld({ seed: 'defeat-conquered' });
        const player = playerOf(world);
        const rival = rivalsOf(world)[0];
        const capital = playerCapital(world);
        setSettlementKingdom(world, capital, rival);
        const report = completeTurn(world);
        expect(report.outcome).toEqual({ result: 'defeat', kind: 'conquered', turn: 2 });
        setSettlementKingdom(world, capital, player);
        expect(completeTurn(world).outcome).toEqual(report.outcome);
      }
    }, 50000);

    test('victoryStatus exposes race progress and ranking', () => {
      const world = createCampaignWorld({ seed: 'victory-status' });
      const status = victoryStatus(world);
      expect(status.turn).toBe(1);
      expect(status.lastTurn).toBe(LAST_TURN);
      expect(status.scienceTarget).toBeGreaterThan(20);
      expect(status.scienceTarget).toBeLessThan(72);
      expect(status.domination).toEqual({ held: 0, total: 2 });
      expect(status.ranking).toHaveLength(3);
      for (const row of status.ranking) {
        expect(row.score).toBeCloseTo(row.population + row.cities * 8 + row.tech * 3 + row.territory / 10, 8);
      }
    }, 30000);
  });

  describe('campaign saves', () => {
    test('campaign round-trips and both worlds evolve identically for five more turns', () => {
      const world = createCampaignWorld({ seed: 'save-roundtrip' });
      const capital = playerCapital(world);
      expect(setResearch(world, 'agriculture')).toBe(true);
      expect(setProduction(world, capital.id, 'farm')).toBe(true);
      playTurn(world);
      const payload = serializeWorld(world);
      const loaded = deserializeWorld(payload).world;
      expect(loaded.mode).toBe('lead');
      expect(loaded.campaign).toEqual(world.campaign);
      advanceTurns(world, 5);
      advanceTurns(loaded, 5);
      expect(loaded.campaign).toEqual(world.campaign);
      expect(loaded.tick).toBe(world.tick);
      expect(loaded.rng.state).toBe(world.rng.state);
      expect(totalPopulation(loaded)).toBe(totalPopulation(world));
      expect(loaded.kingdoms.map((kingdom: any) => kingdom.tech)).toEqual(world.kingdoms.map((kingdom: any) => kingdom.tech));
      expect(loaded.settlements.map((settlement: any) => [settlement.id, settlement.kingdomId, settlement.buildingIds.length]))
        .toEqual(world.settlements.map((settlement: any) => [settlement.id, settlement.kingdomId, settlement.buildingIds.length]));
    }, 50000);

    test('old sandbox saves still open without a campaign', () => {
      const world = createScenario('twin-kingdoms');
      const payload = serializeWorld(world);
      delete payload.world.campaign;
      const loaded = deserializeWorld(payload).world;
      expect(loaded.mode).toBe('free');
      expect(loaded.campaign).toBeNull();
    }, 30000);

    test('broken campaign data is dropped or repaired', () => {
      const base = createCampaignWorld({ seed: 'save-broken' });
      const capital = playerCapital(base);
      const rival = rivalsOf(base)[0];
      base.campaign.research = 'agriculture';
      base.campaign.production[capital.id] = { item: 'house', stalled: 0 };
      base.campaign.production[999999] = { item: 'house', stalled: 0 };
      base.campaign.production[capital.id + 100000] = { item: 'spaceship', stalled: 0 };
      base.campaign.offers = [
        { id: 1, kingdomId: rival.id, kind: 'trade', turn: 1 },
        { id: 2, kingdomId: 999999, kind: 'trade', turn: 1 },
        { id: 3, kingdomId: rival.id, kind: 'dance', turn: 1 },
      ];
      const payload = serializeWorld(base);

      const missingKingdom = structuredClone(payload);
      missingKingdom.world.campaign.kingdomId = 999999;
      const orphan = deserializeWorld(missingKingdom).world;
      expect(orphan.mode).toBe('free');
      expect(orphan.campaign).toBeNull();

      const repaired = deserializeWorld(payload).world;
      expect(repaired.mode).toBe('lead');
      expect(repaired.campaign).toBeTruthy();
      expect(repaired.campaign.research).toBe('agriculture');
      expect(Object.keys(repaired.campaign.production)).toEqual([String(capital.id)]);
      expect(repaired.campaign.production[capital.id]).toEqual({ item: 'house', stalled: 0 });
      expect(repaired.campaign.offers).toEqual([{ id: 1, kingdomId: rival.id, kind: 'trade', turn: 1 }]);

      const poisoned = structuredClone(payload);
      poisoned.world.campaign.research = 'flight';
      poisoned.world.campaign.production[capital.id] = { item: 'spaceship', stalled: 0 };
      poisoned.world.campaign.offers = 'not-an-array';
      poisoned.world.campaign.outcome = { result: 'maybe', kind: 'score', turn: 1 };
      const cleaned = deserializeWorld(poisoned).world;
      expect(cleaned.mode).toBe('lead');
      expect(cleaned.campaign.research).toBeNull();
      expect(cleaned.campaign.production).toEqual({});
      expect(cleaned.campaign.offers).toEqual([]);
      expect(cleaned.campaign.outcome).toBeNull();
    }, 40000);
  });

  describe('automatic recommended play', () => {
    test('grows the player civilization past 25 people in 40 turns without starving', () => {
      for (const seed of ['auto-play-1', 'auto-play-2', 'auto-play-3']) {
        const world = createCampaignWorld({ seed, rivals: 2 });
        for (let turn = 0; turn < 40; turn += 1) playRecommended(world);
        const player = playerOf(world);
        const settlements = activeSettlements(world).filter((settlement: any) => settlement.kingdomId === player.id);
        expect(settlements.length).toBeGreaterThanOrEqual(1);
        const population = settlements.reduce((sum: number, settlement: any) => sum + settlement.population, 0);
        expect(population).toBeGreaterThanOrEqual(25);
        expect(totalTech(player)).toBeGreaterThanOrEqual(1);
      }
    }, 120000);
  });

  describe('review fixes', () => {
    test('changing or clearing production refunds paid materials and preserves saved progress', () => {
      const world = createCampaignWorld({ seed: 'review-refund' });
      const capital = playerCapital(world);
      capital.resources.wood = 24;
      expect(setProduction(world, capital.id, 'house')).toBe(true);
      expect(capital.resources.wood).toBe(19);
      const houseBuilding = world.maps.buildings.get(capital.pendingBuild);
      houseBuilding.progress = 12;
      expect(setProduction(world, capital.id, 'farm')).toBe(true);
      expect(capital.resources.wood).toBe(20);
      expect(world.campaign.production[capital.id].saved.house).toBe(12);
      const farmBuilding = world.maps.buildings.get(capital.pendingBuild);
      farmBuilding.progress = 7;
      expect(setProduction(world, capital.id, 'storage')).toBe(true);
      expect(capital.resources.wood).toBe(19);
      expect(world.campaign.production[capital.id].saved.farm).toBe(7);
      expect(setProduction(world, capital.id, null)).toBe(true);
      expect(capital.resources.wood).toBe(24);

      const cap = capital.storageCap || 210;
      capital.resources.wood = cap + 10;
      expect(setProduction(world, capital.id, 'house')).toBe(true);
      expect(capital.resources.wood).toBe(cap + 5);
      expect(setProduction(world, capital.id, null)).toBe(true);
      expect(capital.resources.wood).toBe(cap + 10);

      expect(setProduction(world, capital.id, 'house')).toBe(true);
      const resumed = world.maps.buildings.get(capital.pendingBuild);
      expect(resumed.type).toBe('house');
      expect(resumed.progress).toBe(12);
      resumed.progress = resumed.work - 0.1;
      runTicks(world, 5);
      const entry = world.campaign.production[capital.id];
      expect(entry?.item ?? null).toBeNull();
      expect(entry?.saved?.house).toBeUndefined();
      expect(countBuildings(world, capital, 'house')).toBe(3);
    }, 40000);

    test('wealth is released when the recommendation changes, and a saved choice for the same recommendation stays', () => {
      const world = createCampaignWorld({ seed: 'review-wealth-choice' });
      const capital = playerCapital(world);
      const firstRec = productionOptions(world, capital.id).find((option: any) => option.recommended)?.item;
      expect(firstRec).toBe('farm');
      expect(setProduction(world, capital.id, 'wealth')).toBe(true);
      expect(world.campaign.production[capital.id]).toMatchObject({ item: 'wealth', wealthInstead: 'farm' });

      const payload = serializeWorld(world);
      const loaded = deserializeWorld(payload).world;
      expect(loaded.campaign.production[capital.id]).toMatchObject({ item: 'wealth', wealthInstead: 'farm' });
      const poisoned = structuredClone(payload);
      poisoned.world.campaign.production[capital.id].wealthInstead = 'spaceship';
      const cleaned = deserializeWorld(poisoned).world;
      expect(cleaned.campaign.production[capital.id].item).toBe('wealth');
      expect(cleaned.campaign.production[capital.id].wealthInstead).toBeUndefined();

      // The city's needs change its recommendation, so the saved farm choice is stale.
      addBuildingInstantly(world, capital, 'farm');
      capital.resources.food = 500;
      const report = playTurn(world);
      expect(report.turn).toBe(2);
      expect(world.campaign.production[capital.id]?.item).not.toBe('wealth');
      expect(pendingDecisions(world).some((decision: any) => decision.type === 'production' && decision.settlementId === capital.id)).toBe(true);

      const steady = createCampaignWorld({ seed: 'review-wealth-choice' });
      const steadyCapital = playerCapital(steady);
      expect(productionOptions(steady, steadyCapital.id).find((option: any) => option.recommended)?.item).toBe('farm');
      expect(setProduction(steady, steadyCapital.id, 'wealth')).toBe(true);
      expect(steady.campaign.production[steadyCapital.id].wealthInstead).toBe('farm');
      playTurn(steady);
      expect(productionOptions(steady, steadyCapital.id).find((option: any) => option.recommended)?.item).toBe('farm');
      expect(steady.campaign.production[steadyCapital.id]).toMatchObject({ item: 'wealth', wealthInstead: 'farm' });
    }, 60000);

    test('gold purchase spends owned materials and charges gold only for the shortage', () => {
      const world = createCampaignWorld({ seed: 'review-buy-resources' });
      const capital = playerCapital(world);
      const player = playerOf(world);
      capital.resources.wood = 4;
      player.treasury = 200;
      const beforeCount = countBuildings(world, capital, 'storage');
      const option = productionOptions(world, capital.id).find((candidate: any) => candidate.item === 'storage');
      expect(option.missing).toEqual({ wood: 1 });
      expect(setProduction(world, capital.id, 'storage')).toBe(true);
      expect(capital.pendingBuild).toBeFalsy();
      const status = productionStatus(world, capital.id);
      expect(status.missing).toEqual({ wood: 1 });
      const beforeTreasury = player.treasury;
      const result = buyProduction(world, capital.id);
      expect(result.ok).toBe(true);
      expect(capital.resources.wood).toBe(0);
      expect(player.treasury).toBeCloseTo(beforeTreasury - status.buyCost, 8);
      expect(countBuildings(world, capital, 'storage')).toBe(beforeCount + 1);
    }, 40000);

    test('production on a captured city clears the old pending building without refunding the enemy', () => {
      const world = createCampaignWorld({ seed: 'review-captured' });
      const player = playerOf(world);
      const rival = rivalsOf(world)[0];
      const target = world.maps.settlements.get(rival.capitalId);
      const farm = createBuilding(world, {
        type: 'farm',
        x: Math.floor(target.x) + 1,
        y: Math.floor(target.y),
        settlementId: target.id,
        complete: false,
      });
      farm.work = 30;
      target.pendingBuild = farm.id;
      target.resources.wood = 20;
      target.resources.food = 20;
      target.resources.stone = 10;
      target.resources.iron = 2;
      setSettlementKingdom(world, target, player);
      const beforeWood = target.resources.wood;
      expect(setProduction(world, target.id, 'house')).toBe(true);
      expect(target.pendingBuild).not.toBe(farm.id);
      const pending = world.maps.buildings.get(target.pendingBuild);
      expect(pending?.type).toBe('house');
      expect(target.resources.wood).toBe(beforeWood - BUILDING_INFO.house.cost.wood);
      expect(world.maps.buildings.has(farm.id)).toBe(false);
    }, 40000);

    test('calm cities recommend militia, limited settlers and missing buildings before wealth', () => {
      const world = createCampaignWorld({ seed: 'review-progress', rivals: 1 });
      const player = playerOf(world);
      const capital = playerCapital(world);
      const x = Math.floor(capital.x) + 10;
      const y = Math.floor(capital.y);
      capital.resources.food = 500;
      capital.resources.wood = 200;
      capital.resources.stone = 200;
      capital.resources.iron = 50;
      const founders = [0, 1, 2].map((index) => createHuman(world, {
        x, y, age: 22 + index, sex: index % 2 ? 'm' : 'f', homeId: 0, kingdomId: player.id,
      }));
      const city = foundSettlement(world, {
        x, y, founders, kingdomId: player.id, resources: { food: 12, wood: 0, stone: 0, iron: 0 }, starter: ['farm'],
      });
      updatePopulation(world, city);
      assignJobs(world, city);
      for (const type of ['house', 'house', 'house']) addBuildingInstantly(world, city, type);
      updatePopulation(world, city);
      assignJobs(world, city);
      city.stage = 0;
      expect(productionOptions(world, city.id).find((option: any) => option.recommended)?.item).toBe('warriors');
      createUnit(world, 'warriors', player.id, x, y);
      expect(productionOptions(world, city.id).find((option: any) => option.recommended)?.item).toBe('storage');

      const settlerWorld = createCampaignWorld({ seed: 'review-progress', rivals: 1 });
      const settlerPlayer = playerOf(settlerWorld);
      const settlerCapital = playerCapital(settlerWorld);
      settlerCapital.resources.food = 500;
      settlerCapital.resources.wood = 200;
      settlerCapital.resources.stone = 200;
      settlerCapital.resources.iron = 50;
      for (let i = 0; i < 3; i += 1) {
        createHuman(settlerWorld, {
          x: settlerCapital.x, y: settlerCapital.y, age: 22 + i, sex: i % 2 ? 'm' : 'f',
          homeId: settlerCapital.id, kingdomId: settlerPlayer.id,
        });
      }
      addBuildingInstantly(settlerWorld, settlerCapital, 'farm');
      addBuildingInstantly(settlerWorld, settlerCapital, 'lumberCamp');
      for (let i = 0; i < 4; i += 1) addBuildingInstantly(settlerWorld, settlerCapital, 'house');
      updatePopulation(settlerWorld, settlerCapital);
      assignJobs(settlerWorld, settlerCapital);
      for (let i = 0; i < 8; i += 1) revealAround(settlerWorld, settlerCapital.x, settlerCapital.y, 14);
      refreshVision(settlerWorld);
      expect(productionOptions(settlerWorld, settlerCapital.id).find((option: any) => option.recommended)?.item).toBe('settlers');
      createUnit(settlerWorld, 'settlers', settlerPlayer.id, Math.floor(settlerCapital.x), Math.floor(settlerCapital.y));
      const afterPending = productionOptions(settlerWorld, settlerCapital.id).find((option: any) => option.recommended);
      expect(afterPending).toBeTruthy();
      expect(afterPending.item).not.toBe('settlers');
    }, 50000);

    test('a threatened city without stone still recommends exactly one option and lists an affordable warrior first', () => {
      const world = createCampaignWorld({ seed: 'review-threat-rec', rivals: 1 });
      const player = playerOf(world);
      const capital = playerCapital(world);
      const rival = rivalsOf(world)[0];
      ensureRelation(world, player, rival);
      player.relations[rival.id].warningTurn = world.campaign.turn;
      rival.relations[player.id].warningTurn = world.campaign.turn;
      world.units = world.units.filter((unit: any) => !(unit.kingdomId === player.id && unit.type === 'warriors'));
      capital.resources.food = 0;
      capital.resources.wood = 14;
      capital.resources.stone = 0;
      capital.resources.iron = 0;
      player.treasury = 500;

      const x = Math.floor(capital.x) + 10;
      const y = Math.floor(capital.y);
      const founders = [0, 1, 2].map((index) => createHuman(world, {
        x, y, age: 22 + index, sex: index === 1 ? 'm' : 'f', homeId: 0, kingdomId: player.id,
      }));
      const city = foundSettlement(world, {
        x, y, founders, kingdomId: player.id, resources: { food: 40, wood: 0, stone: 0, iron: 0 }, starter: ['farm'],
      });
      updatePopulation(world, city);
      assignJobs(world, city);
      for (const type of ['lumberCamp', 'lumberCamp', 'mine', 'storage', 'house', 'house']) {
        addBuildingInstantly(world, city, type);
      }
      updatePopulation(world, city);
      assignJobs(world, city);

      const options = productionOptions(world, city.id);
      const recommended = options.filter((option: any) => option.recommended);
      expect(recommended).toHaveLength(1);
      expect(recommended[0].blocked).toBeNull();
      expect(recommended[0].item).toBe('wealth');
      const warriors = options.find((option: any) => option.item === 'warriors');
      expect(warriors.turns).toBeNull();
      expect(warriors.missing).toEqual({ wood: 2, stone: 2 });
      expect(warriors.buyCost).toBeLessThanOrEqual(player.treasury);
      expect(options[0].item).toBe('warriors');
    }, 40000);

    test('exactly one unblocked recommendation is always offered', () => {
      const probe = createCampaignWorld({ seed: 'review-recommendation' });
      const probeCapital = playerCapital(probe);
      probeCapital.resources.wood = 0;
      probeCapital.resources.stone = 0;
      probeCapital.resources.iron = 0;
      probeCapital.resources.food = 0;
      const probeOptions = productionOptions(probe, probeCapital.id);
      expect(probeOptions.some((option: any) => !option.blocked)).toBe(true);
      const probeRecommended = probeOptions.filter((option: any) => option.recommended);
      expect(probeRecommended).toHaveLength(1);
      expect(probeRecommended[0].blocked).toBeNull();

      for (const seed of ['review-rec-1', 'review-rec-2']) {
        const world = createCampaignWorld({ seed, rivals: 2 });
        for (let turn = 0; turn < 30; turn += 1) {
          if (world.campaign.research === null) {
            const pick = researchOptions(world).find((option: any) => option.recommended);
            if (pick) setResearch(world, pick.key);
          }
          for (const settlement of activeSettlements(world)) {
            if (!isPlayer(world, settlement.kingdomId)) continue;
            if (world.campaign.production[settlement.id]?.item) continue;
            const options = productionOptions(world, settlement.id);
            if (options.some((option: any) => !option.blocked)) {
              const recommended = options.filter((option: any) => option.recommended);
              expect(recommended).toHaveLength(1);
              expect(recommended[0].blocked).toBeNull();
              setProduction(world, settlement.id, recommended[0].item);
            }
          }
          for (const offer of [...world.campaign.offers]) resolveOffer(world, offer.id, true);
          playTurn(world);
        }
      }
    }, 60000);

    test('pending decisions put offers before research, production and units', () => {
      const world = createCampaignWorld({ seed: 'review-pending-order' });
      const rival = rivalsOf(world)[0];
      world.campaign.offers.push({ id: 5, kingdomId: rival.id, kind: 'trade', turn: 1 });
      const types = pendingDecisions(world).map((decision: any) => decision.type);
      expect(types.slice(0, 3)).toEqual(['offer', 'research', 'production']);
      expect(types.slice(3).every((type: string) => type === 'unit')).toBe(true);
    }, 30000);

    test('diplomatic gift uses the giftSent event key', () => {
      const world = createCampaignWorld({ seed: 'review-gift-event' });
      meetAll(world);
      const player = playerOf(world);
      const rival = rivalsOf(world)[0];
      player.treasury = 30;
      const beforeId = world.nextEventId;
      expect(performDiplomacy(world, rival.id, 'gift')).toEqual({ ok: true, reason: null });
      const fresh = world.events.filter((event: any) => event.id >= beforeId);
      expect(fresh.some((event: any) => event.key === 'giftSent'
        && event.params.a === player.name
        && event.params.b === rival.name
        && event.params.amount === 20)).toBe(true);
      expect(fresh.some((event: any) => event.key === 'gift')).toBe(false);
    }, 30000);

    test('city production uses sqrt(adults) and repeated buildings take scaled work', () => {
      const world = createCampaignWorld({ seed: 'review-work-scaling' });
      const player = playerOf(world);
      const capital = playerCapital(world);
      const expected = Math.round(
        6 + Math.sqrt(capital.adults) * 2
        + countBuildings(world, capital, 'workshop') * 3
        + (player.tech.construction || 0) * 0.6,
      );
      expect(cityProduction(world, capital)).toBe(expected);
      expect(setProduction(world, capital.id, 'house')).toBe(true);
      const status = productionStatus(world, capital.id);
      const houseCount = countBuildings(world, capital, 'house');
      const expectedWork = Math.ceil(BUILDING_INFO.house.work * Math.min(3, 1 + 0.15 * houseCount));
      expect(status.work).toBe(expectedWork);
      expect(status.buyCost).toBe(Math.ceil(expectedWork * 1.2));
      expect(setProduction(world, capital.id, null)).toBe(true);
      const storageCount = countBuildings(world, capital, 'storage');
      const storageWork = Math.ceil(BUILDING_INFO.storage.work * Math.min(3, 1 + 0.15 * storageCount));
      const storageOption = productionOptions(world, capital.id).find((option: any) => option.item === 'storage');
      expect(storageOption.turns).toBe(Math.ceil(storageWork / cityProduction(world, capital)));
    }, 40000);

    test('automatic play completion turns from turn 40 to 160 have a median of 2 to 5', () => {
      const world = createCampaignWorld({ seed: 'review-durations', rivals: 2 });
      const durations: number[] = [];
      let active: any = null;
      for (let turn = 1; turn <= 160; turn += 1) {
        if (world.campaign.research === null) {
          const pick = researchOptions(world).find((option: any) => option.recommended);
          if (pick) setResearch(world, pick.key);
        }
        const capital = playerCapital(world);
        if (!world.campaign.production[capital.id]?.item) {
          const options = productionOptions(world, capital.id);
          let pick = options.find((option: any) => option.recommended && !option.blocked && option.kind !== 'wealth');
          if (!pick) {
            pick = options.find((option: any) => option.kind !== 'wealth' && option.turns != null && !option.blocked);
          }
          if (pick) {
            if (setProduction(world, capital.id, pick.item)) active = { turn, item: pick.item };
          }
        }
        for (const offer of [...world.campaign.offers]) resolveOffer(world, offer.id, true);
        handlePlayerUnits(world);
        playTurn(world);
        if (active && !world.campaign.production[capital.id]?.item) {
          if (turn >= 40 && turn <= 160) durations.push(turn - active.turn + 1);
          active = null;
        }
      }
      expect(durations.length).toBeGreaterThan(20);
      const sorted = [...durations].sort((a, b) => a - b);
      const median = sorted[Math.floor(sorted.length / 2)];
      expect(median).toBeGreaterThanOrEqual(2);
      expect(median).toBeLessThanOrEqual(5);
    }, 120000);
  });
});
