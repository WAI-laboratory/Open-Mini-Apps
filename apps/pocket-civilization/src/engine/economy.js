/**
 * Local production, storage and inter-settlement trade. Everything a
 * settlement owns is made by a building and a worker living in that settlement.
 */

import {
  isLandCode, isWaterCode, isForestCode, seasonOf, seasonGrowth, TERRAIN,
} from './terrain.js';
import { clamp, distance } from './entities.js';
import { countBuildings, storageCapacity } from './buildings.js';
import { recordEvent } from './history.js';
import { isPlayer } from './campaign-state.js';
import { bonus } from './campaign-rules.js';

const RESOURCE_KEYS = ['food', 'wood', 'stone', 'iron'];

function techLevel(kingdom, category) {
  return kingdom?.tech?.[category] || 0;
}

function terrainAround(world, settlement, radius = 5) {
  const counts = { forest: 0, mountain: 0, water: 0, fertile: 0, tiles: 0 };
  const cx = Math.floor(settlement.x);
  const cy = Math.floor(settlement.y);
  for (let dy = -radius; dy <= radius; dy += 1) {
    for (let dx = -radius; dx <= radius; dx += 1) {
      if (dx * dx + dy * dy > radius * radius) continue;
      const x = cx + dx;
      const y = cy + dy;
      if (x < 0 || y < 0 || x >= world.size || y >= world.size) continue;
      const index = y * world.size + x;
      const code = world.terrain[index];
      counts.tiles += 1;
      if (isForestCode(code)) counts.forest += 1;
      if (code === TERRAIN.MOUNTAIN || code === TERRAIN.VOLCANIC) counts.mountain += 1;
      if (isWaterCode(code)) counts.water += 1;
      if (isLandCode(code)) counts.fertile += world.fertility[index] / 100;
    }
  }
  return counts;
}

export function refreshSettlementRates(world, settlement) {
  const around = terrainAround(world, settlement, 5);
  settlement.landQuality = around.tiles ? around.fertile / Math.max(1, around.tiles) : 0.2;
  settlement.forestNearby = around.forest / Math.max(1, around.tiles);
  settlement.mountainNearby = around.mountain / Math.max(1, around.tiles);
  settlement.waterNearby = around.water / Math.max(1, around.tiles);
  const kingdom = world.maps.kingdoms.get(settlement.kingdomId);
  const jobs = settlement.jobCounts || {};
  const farmers = Math.min(jobs.farmer || 0, countBuildings(world, settlement, 'farm'));
  const fishers = Math.min(jobs.fisher || 0, countBuildings(world, settlement, 'harbor'));
  const lumberjacks = Math.min(jobs.lumberjack || 0, countBuildings(world, settlement, 'lumberCamp'));
  const miners = Math.min(jobs.miner || 0, countBuildings(world, settlement, 'mine'));
  const traders = Math.min(jobs.trader || 0, countBuildings(world, settlement, 'market'));
  const markets = countBuildings(world, settlement, 'market');
  const workshops = countBuildings(world, settlement, 'workshop');
  const blacksmiths = countBuildings(world, settlement, 'blacksmith');
  const season = seasonOf(world.tick);
  const growth = seasonGrowth(season);
  const fertility = 0.55 + settlement.landQuality * 1.1;
  const agri = 1 + techLevel(kingdom, 'agriculture') * 0.08;
  const woodBoost = 1 + techLevel(kingdom, 'construction') * 0.06;
  const mining = 1 + techLevel(kingdom, 'mining') * 0.1;
  const trade = 1 + techLevel(kingdom, 'trade') * 0.12;
  const blessed = settlement.blessedUntil > world.tick ? 1.22 : 1;
  const toolBonus = 1 + Math.min(0.28, (settlement.resources.tools || 0) * 0.004);
  const drought = world.weather.droughtUntil > world.tick ? 0.42 : 1;
  const snow = world.weather.snowUntil > world.tick ? 0.6 : 1;
  const rain = world.weather.rainUntil > world.tick ? 1.08 : 1;
  const rates = {
    food: (farmers * 0.18 * fertility * growth * snow + fishers * 0.13 * (season === 3 ? 0.6 : 1)) * agri * blessed * drought * rain * toolBonus
      * (1 + bonus(world, settlement.kingdomId, 'food')),
    wood: lumberjacks * 0.1 * (0.35 + settlement.forestNearby) * woodBoost * blessed * toolBonus,
    stone: miners * 0.055 * (0.5 + settlement.mountainNearby * 2.2) * mining * blessed * toolBonus,
    iron: miners * 0.016 * (0.4 + settlement.mountainNearby * 2.8) * mining * blessed * toolBonus,
    gold: (markets * 0.004 + traders * 0.009) * trade,
    goods: workshops * 0.006 * (settlement.resources.wood > 5 ? 1 : 0) * trade,
  };
  settlement.production = rates;
  settlement.consumption = settlement.population * 0.028;
  settlement.workforce = settlement.workforce || 0;
  settlement.tradeBonus = 1 + settlement.tradeRouteIds.length * 0.05;
}

export function economyTick(world, dt = 3) {
  for (const settlement of world.settlements) {
    if (!settlement.alive) continue;
    refreshSettlementRates(world, settlement);
    const rates = settlement.production;
    const capacity = storageCapacity(world, settlement);
    settlement.storageCap = capacity;
    for (const key of RESOURCE_KEYS) {
      const amount = (rates[key] || 0) * dt;
      if (amount <= 0) continue;
      settlement.resources[key] = Math.min(capacity, Math.max(0, settlement.resources[key] + amount));
      world.stats.resourceProduced[key] = (world.stats.resourceProduced[key] || 0) + amount;
    }
    settlement.resources.gold = Math.max(0, settlement.resources.gold + rates.gold * dt);
    settlement.resources.goods = Math.max(0, settlement.resources.goods + rates.goods * dt);
    // A little spoilage keeps huge stockpiles from trivializing scarcity.
    if (settlement.storageCap < 180) {
      settlement.resources.food = Math.max(0, settlement.resources.food - settlement.resources.food * 0.0006 * dt);
    }
    // Workshops and blacksmiths turn iron into tools and weapons.
    const workshops = countBuildings(world, settlement, 'workshop');
    const blacksmiths = countBuildings(world, settlement, 'blacksmith');
    const ironUse = workshops * 0.002 * dt + blacksmiths * 0.003 * dt;
    const spent = Math.min(settlement.resources.iron, ironUse);
    settlement.resources.iron = Math.max(0, settlement.resources.iron - spent);
    if (spent > 0) {
      settlement.resources.tools = Math.max(0, settlement.resources.tools + spent * 0.8);
      if (blacksmiths) settlement.resources.weapons = Math.max(0, settlement.resources.weapons + spent * 0.65);
    }
    // Jewellery-grade gold trickles from trade, but never goes negative.
    settlement.resources.iron = Math.max(0, settlement.resources.iron);
    settlement.resources.stone = Math.max(0, settlement.resources.stone);
    settlement.resources.wood = Math.max(0, settlement.resources.wood);
    settlement.resources.food = Math.max(0, settlement.resources.food);
  }
}

function tradingSettlements(world, settlement) {
  const kingdom = world.maps.kingdoms.get(settlement.kingdomId);
  const market = countBuildings(world, settlement, 'market') + countBuildings(world, settlement, 'harbor');
  if (!market) return [];
  const range = 32 + techLevel(kingdom, 'transport') * 5 + techLevel(kingdom, 'trade') * 3;
  const out = [];
  for (const other of world.settlements) {
    if (!other.alive || other.id === settlement.id) continue;
    // A market can trade with a village; the partner does not need its own
    // market, only something worth carrying.
    if (other.population < 6) continue;
    const d = distance(settlement.x, settlement.y, other.x, other.y);
    if (d > range) continue;
    const otherKingdom = world.maps.kingdoms.get(other.kingdomId);
    if (kingdom && otherKingdom) {
      const relation = kingdom.relations?.[otherKingdom.id];
      if (relation?.state === 'war') continue;
      if ((relation?.score || 0) < -35) continue;
    }
    out.push({ settlement: other, distance: d });
  }
  return out.sort((a, b) => a.distance - b.distance);
}

export function updateTradeRoutes(world) {
  // Drop routes whose endpoints died or fell into war.
  world.tradeRoutes = world.tradeRoutes.filter((route) => {
    const a = world.maps.settlements.get(route.a);
    const b = world.maps.settlements.get(route.b);
    if (!a?.alive || !b?.alive) return false;
    const ka = world.maps.kingdoms.get(a.kingdomId);
    const kb = world.maps.kingdoms.get(b.kingdomId);
    if (ka && kb && ka.relations?.[kb.id]?.state === 'war') {
      route.active = false;
      return false;
    }
    return true;
  });
  for (const route of world.tradeRoutes) route.active = true;
  const routeIds = new Set(world.tradeRoutes.map((route) => route.id));
  for (const settlement of world.settlements) {
    settlement.tradeRouteIds = (settlement.tradeRouteIds || []).filter((id) => routeIds.has(id));
    if (!settlement.alive) continue;
    if (settlement.tradeRouteIds.length >= 3) continue;
    const partners = tradingSettlements(world, settlement);
    for (const { settlement: other } of partners) {
      if (settlement.tradeRouteIds.length >= 3) break;
      const existing = world.tradeRoutes.find(
        (route) => (route.a === settlement.id && route.b === other.id) || (route.a === other.id && route.b === settlement.id),
      );
      if (existing) continue;
      if (other.tradeRouteIds.length >= 3) continue;
      const goods = settlement.resources.food > other.resources.food ? 'food'
        : settlement.resources.wood > other.resources.wood ? 'wood'
          : settlement.resources.stone > other.resources.stone ? 'stone' : 'iron';
      const route = {
        id: world.nextRouteId++,
        a: settlement.id,
        b: other.id,
        goods,
        createdTick: world.tick,
        lastTransferTick: world.tick,
        active: true,
        totalMoved: 0,
      };
      world.tradeRoutes.push(route);
      settlement.tradeRouteIds.push(route.id);
      other.tradeRouteIds.push(route.id);
      const ka = world.maps.kingdoms.get(settlement.kingdomId);
      const kb = world.maps.kingdoms.get(other.kingdomId);
      if (ka && kb) {
        ka.relations[kb.id] = ka.relations[kb.id] || { score: 0, state: 'peace', since: world.tick };
        kb.relations[ka.id] = kb.relations[ka.id] || { score: 0, state: 'peace', since: world.tick };
        ka.relations[kb.id].score = Math.min(100, (ka.relations[kb.id].score || 0) + 4);
        kb.relations[ka.id].score = Math.min(100, (kb.relations[ka.id].score || 0) + 4);
      }
      recordEvent(world, {
        key: 'tradeRoute',
        category: 'trade',
        params: { a: settlement.name, b: other.name, goods },
        severity: 1,
        settlementId: settlement.id,
        kingdomId: settlement.kingdomId,
        x: settlement.x,
        y: settlement.y,
      });
      break;
    }
  }
}

export function tradeTick(world) {
  for (const route of world.tradeRoutes) {
    if (!route.active) continue;
    if (world.tick - route.lastTransferTick < 30) continue;
    const a = world.maps.settlements.get(route.a);
    const b = world.maps.settlements.get(route.b);
    if (!a?.alive || !b?.alive) continue;
    route.lastTransferTick = world.tick;
    const keys = ['food', 'wood', 'stone', 'iron'];
    let bestKey = 'food';
    let bestDiff = -Infinity;
    for (const key of keys) {
      const diff = (a.resources[key] || 0) - (b.resources[key] || 0);
      if (Math.abs(diff) > Math.abs(bestDiff)) {
        bestDiff = diff;
        bestKey = key;
      }
    }
    const from = bestDiff >= 0 ? a : b;
    const to = bestDiff >= 0 ? b : a;
    const available = from.resources[bestKey] || 0;
    const need = Math.max(0, 28 - (to.resources[bestKey] || 0));
    const amount = Math.min(available * 0.18, need * 0.3, 6);
    if (amount <= 0.2) continue;
    from.resources[bestKey] = Math.max(0, available - amount);
    const cap = storageCapacity(world, to);
    to.resources[bestKey] = Math.min(cap, (to.resources[bestKey] || 0) + amount);
    const gold = Math.min(4, 0.8 + amount * 0.28);
    to.resources.gold = Math.max(0, to.resources.gold - gold * 0.45);
    from.resources.gold = Math.max(0, from.resources.gold + gold);
    route.totalMoved += amount;
    world.stats.tradeGold = (world.stats.tradeGold || 0) + gold;
    world.stats.resourceProduced[bestKey] = (world.stats.resourceProduced[bestKey] || 0) + amount;
    const ka = world.maps.kingdoms.get(a.kingdomId);
    const kb = world.maps.kingdoms.get(b.kingdomId);
    if (ka && kb) {
      ka.relations[kb.id] = ka.relations[kb.id] || { score: 0, state: 'peace', since: world.tick };
      kb.relations[ka.id] = kb.relations[ka.id] || { score: 0, state: 'peace', since: world.tick };
      ka.relations[kb.id].score = Math.min(100, (ka.relations[kb.id].score || 0) + 0.3);
      kb.relations[ka.id].score = Math.min(100, (kb.relations[ka.id].score || 0) + 0.3);
    }
  }
}

/** A settlement's daily food surplus (positive means it can grow). */
export function foodBalance(world, settlement) {
  const production = settlement.production.food || 0;
  const need = settlement.population * 0.028;
  return production - need;
}

export function transferResource(from, to, key, amount) {
  const safe = clamp(amount, 0, Math.max(0, from.resources[key] || 0));
  from.resources[key] = Math.max(0, (from.resources[key] || 0) - safe);
  to.resources[key] = Math.max(0, (to.resources[key] || 0) + safe);
  return safe;
}

/** Stock available to a player city: its own plus what other own cities can spare above ten. */
export function pooledResource(world, settlement, key) {
  let available = Math.max(0, settlement.resources?.[key] || 0);
  if (!isPlayer(world, settlement.kingdomId)) return available;
  for (const other of world.settlements || []) {
    if (!other || !other.alive || other.id === settlement.id || other.kingdomId !== settlement.kingdomId) continue;
    available += Math.max(0, (other.resources?.[key] || 0) - 10);
  }
  return available;
}

/** Moves missing materials from the richest player cities, leaving ten in each donor. */
export function pullPlayerResources(world, settlement, cost) {
  if (!isPlayer(world, settlement.kingdomId)) return 0;
  let moved = 0;
  for (const [key, value] of Object.entries(cost || {})) {
    const need = Math.max(0, value - (settlement.resources?.[key] || 0));
    if (need <= 1e-6) continue;
    let deficit = need;
    const donors = (world.settlements || [])
      .filter((other) => other && other.alive && other.id !== settlement.id && other.kingdomId === settlement.kingdomId
        && (other.resources?.[key] || 0) > 10 + 1e-6)
      .sort((a, b) => (b.resources[key] || 0) - (a.resources[key] || 0) || a.id - b.id);
    for (const donor of donors) {
      if (deficit <= 1e-6) break;
      const spare = Math.max(0, (donor.resources[key] || 0) - 10);
      if (spare <= 1e-6) continue;
      const amount = Math.min(deficit, spare);
      moved += transferResource(donor, settlement, key, amount);
      deficit -= amount;
    }
  }
  return moved;
}
