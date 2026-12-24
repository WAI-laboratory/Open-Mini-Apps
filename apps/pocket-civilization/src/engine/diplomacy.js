/**
 * Diplomacy and simplified warfare. Wars move armies and borders, not gore:
 * battles reduce soldiers, damage buildings, and can transfer a settlement.
 */

import { DAYS_PER_YEAR, yearOf } from './terrain.js';
import { activeSettlements, removeHuman, clamp, distance } from './entities.js';
import { countBuildings } from './buildings.js';
import { recordEvent } from './history.js';
import { militaryStrength } from './technology.js';
import { setSettlementKingdom } from './settlements.js';
import { collapseKingdom } from './kingdoms.js';
import { isLead, isPlayer, playerKingdom } from './campaign-state.js';
import { markMet, hasMet } from './fog.js';

function nearestSettlement(world, kingdom) {
  let best = null;
  let bestDistance = Infinity;
  for (const settlement of activeSettlements(world)) {
    if (settlement.kingdomId !== kingdom.id) continue;
    for (const other of activeSettlements(world)) {
      if (other.kingdomId === kingdom.id) continue;
      const d = distance(settlement.x, settlement.y, other.x, other.y);
      if (d < bestDistance) {
        bestDistance = d;
        best = { a: settlement, b: other, distance: d };
      }
    }
  }
  return best;
}

export function ensureRelation(world, a, b) {
  a.relations[b.id] = a.relations[b.id] || { score: 0, state: 'peace', since: world.tick, trade: false };
  b.relations[a.id] = b.relations[a.id] || { score: 0, state: 'peace', since: world.tick, trade: false };
  return a.relations[b.id];
}

function offerCooldown(world, other, kind) {
  const player = playerKingdom(world);
  if (!player) return null;
  const value = player.relations?.[other.id]?.offerCooldown?.[kind]
    ?? other.relations?.[player.id]?.offerCooldown?.[kind];
  return typeof value === 'number' ? value : null;
}

/** Queues a rival offer for the player (campaign mode only). */
export function queueOffer(world, other, kind) {
  if (!isLead(world) || !other?.active) return null;
  const campaign = world.campaign;
  const player = playerKingdom(world);
  if (!player || other.id === player.id || isPlayer(world, other.id)) return null;
  if (!hasMet(world, other.id)) return null;
  if (!['trade', 'alliance', 'peace'].includes(kind)) return null;
  if (campaign.offers.some((offer) => offer.kingdomId === other.id && offer.kind === kind)) return null;
  const declined = offerCooldown(world, other, kind);
  if (declined != null && campaign.turn - declined < 8) return null;
  let id = campaign.turn * 10 + campaign.offers.length + 1;
  while (campaign.offers.some((offer) => offer.id === id)) id += 1;
  const offer = { id, kingdomId: other.id, kind, turn: campaign.turn };
  campaign.offers.push(offer);
  const capital = world.maps?.settlements?.get(player.capitalId);
  recordEvent(world, {
    key: 'offer',
    category: 'diplomacy',
    params: { kingdom: other.name, kind },
    severity: 2,
    kingdomId: player.id,
    settlementId: player.capitalId,
    x: capital?.x,
    y: capital?.y,
  });
  return offer;
}

function setRelation(world, a, b, state, score) {
  ensureRelation(world, a, b);
  for (const [from, to] of [[a, b], [b, a]]) {
    const relation = from.relations[to.id];
    relation.state = state;
    if (score != null) relation.score = score;
    relation.since = world.tick;
    relation.trade = state !== 'war' && relation.trade;
    if (state !== 'war') {
      if (relation.warningTurn != null) delete relation.warningTurn;
      if (relation.warningTick != null) delete relation.warningTick;
    }
  }
  a.atWar = Object.values(a.relations).some((relation) => relation.state === 'war');
  b.atWar = Object.values(b.relations).some((relation) => relation.state === 'war');
}

export function declareWar(world, attacker, defender, reason = 'rivalry') {
  if (attacker.id === defender.id) return;
  const existing = attacker.relations?.[defender.id];
  if (existing?.state === 'war') return;
  if (isLead(world)) {
    const player = playerKingdom(world);
    if (player && defender.id === player.id && attacker.id !== player.id) {
      ensureRelation(world, attacker, defender);
      const relation = attacker.relations[defender.id];
      const counterpart = defender.relations[attacker.id];
      const warned = Number.isFinite(relation.warningTurn)
        ? relation.warningTurn
        : Number.isFinite(counterpart.warningTurn) ? counterpart.warningTurn : null;
      const warnedTick = Number.isFinite(relation.warningTick)
        ? relation.warningTick
        : Number.isFinite(counterpart.warningTick) ? counterpart.warningTick : null;
      if (warned == null) {
        relation.warningTurn = world.campaign.turn;
        counterpart.warningTurn = world.campaign.turn;
        relation.warningTick = world.tick;
        counterpart.warningTick = world.tick;
        const capital = world.maps?.settlements?.get(attacker.capitalId);
        markMet(world, attacker.id, capital?.x, capital?.y);
        recordEvent(world, {
          key: 'warning',
          category: 'diplomacy',
          params: { kingdom: attacker.name },
          severity: 2,
          kingdomId: attacker.id,
          settlementId: attacker.capitalId || 0,
          x: capital?.x,
          y: capital?.y,
        });
        return false;
      }
      if (world.campaign.turn - warned < 3) return false;
      if (warnedTick == null || world.tick - warnedTick < 3 * 90) return false;
      delete relation.warningTurn;
      delete counterpart.warningTurn;
      delete relation.warningTick;
      delete counterpart.warningTick;
    }
  }
  setRelation(world, attacker, defender, 'war', -70);
  attacker.relations[defender.id].warStart = world.tick;
  defender.relations[attacker.id].warStart = world.tick;
  attacker.relations[defender.id].lastBattle = world.tick;
  defender.relations[attacker.id].lastBattle = world.tick;
  world.stats.wars += 1;
  if (isLead(world)) {
    const player = playerKingdom(world);
    if (player && attacker.id !== player.id && defender.id === player.id) {
      const capital = world.maps.settlements.get(attacker.capitalId);
      markMet(world, attacker.id, capital?.x, capital?.y);
    }
  }
  const capital = world.maps.settlements.get(attacker.capitalId);
  recordEvent(world, {
    key: 'war',
    category: 'war',
    params: { a: attacker.name, b: defender.name, reason },
    severity: 3,
    kingdomId: attacker.id,
    settlementId: attacker.capitalId,
    x: capital?.x,
    y: capital?.y,
  });
  // Defensive alliances may join the war.
  for (const ally of world.kingdoms) {
    if (!ally.active || ally.id === attacker.id || ally.id === defender.id) continue;
    if (isPlayer(world, ally.id)) continue;
    const bond = defender.relations[ally.id];
    if (bond?.state === 'alliance' && world.rng.chance(0.55)) {
      setRelation(world, ally, attacker, 'war', -60);
      ally.relations[attacker.id].warStart = world.tick;
      attacker.relations[ally.id].warStart = world.tick;
      if (!attacker.relations[ally.id].lastBattle) attacker.relations[ally.id].lastBattle = world.tick;
      if (isLead(world) && isPlayer(world, attacker.id) && !isPlayer(world, ally.id)) {
        const allyCapital = world.maps.settlements.get(ally.capitalId);
        markMet(world, ally.id, allyCapital?.x, allyCapital?.y);
      }
      recordEvent(world, {
        key: 'allianceJoined',
        category: 'war',
        params: { kingdom: ally.name, ally: defender.name, enemy: attacker.name },
        severity: 2,
        kingdomId: ally.id,
        settlementId: ally.capitalId,
        x: world.maps.settlements.get(ally.capitalId)?.x,
        y: world.maps.settlements.get(ally.capitalId)?.y,
      });
    }
  }
}

export function makePeace(world, a, b) {
  if (!a.relations?.[b.id] || a.relations[b.id].state !== 'war') return false;
  setRelation(world, a, b, 'peace', -18);
  a.relations[b.id].trade = false;
  b.relations[a.id].trade = false;
  const capital = world.maps.settlements.get(a.capitalId);
  recordEvent(world, {
    key: 'peace',
    category: 'diplomacy',
    params: { a: a.name, b: b.name },
    severity: 3,
    kingdomId: a.id,
    settlementId: a.capitalId,
    x: capital?.x,
    y: capital?.y,
  });
  return true;
}

export function formAlliance(world, a, b) {
  if (!a?.active || !b?.active || a.id === b.id) return false;
  const relation = ensureRelation(world, a, b);
  if (relation.state === 'war') return false;
  setRelation(world, a, b, 'alliance', Math.max(55, relation.score));
  const capital = world.maps.settlements.get(a.capitalId);
  recordEvent(world, {
    key: 'alliance',
    category: 'diplomacy',
    params: { a: a.name, b: b.name },
    severity: 3,
    kingdomId: a.id,
    settlementId: a.capitalId,
    x: capital?.x,
    y: capital?.y,
  });
  return true;
}

export function closeAllWars(world) {
  let count = 0;
  for (const a of world.kingdoms) {
    if (!a.active) continue;
    for (const [id, relation] of Object.entries(a.relations || {})) {
      if (relation.state !== 'war') continue;
      const b = world.maps.kingdoms.get(Number(id));
      if (!b?.active) continue;
      if (a.id < b.id) {
        makePeace(world, a, b);
        count += 1;
      }
    }
  }
  return count;
}

export function encourageAlliances(world) {
  const active = world.kingdoms.filter((kingdom) => kingdom.active);
  let count = 0;
  for (let i = 0; i < active.length; i += 1) {
    for (let j = i + 1; j < active.length; j += 1) {
      if (active[i].relations?.[active[j].id]?.state === 'war') continue;
      ensureRelation(world, active[i], active[j]);
      active[i].relations[active[j].id].score = clamp(active[i].relations[active[j].id].score + 45, -100, 100);
      active[j].relations[active[i].id].score = active[i].relations[active[j].id].score;
      count += 1;
    }
  }
  return count;
}

function territoryDistanceCache(world) {
  if (world._diplomacyDistanceTick === world.tick) return world._diplomacyDistance || {};
  const cache = {};
  const active = world.kingdoms.filter((kingdom) => kingdom.active);
  for (let i = 0; i < active.length; i += 1) {
    for (let j = i + 1; j < active.length; j += 1) {
      const found = nearestSettlementPair(world, active[i], active[j]);
      cache[`${active[i].id}:${active[j].id}`] = found?.distance ?? 999;
    }
  }
  world._diplomacyDistance = cache;
  world._diplomacyDistanceTick = world.tick;
  return cache;
}

function nearestSettlementPair(world, a, b) {
  let best = Infinity;
  for (const settlement of activeSettlements(world)) {
    if (settlement.kingdomId !== a.id) continue;
    for (const other of activeSettlements(world)) {
      if (other.kingdomId !== b.id) continue;
      best = Math.min(best, distance(settlement.x, settlement.y, other.x, other.y));
    }
  }
  return { distance: best };
}

export function diplomacyTick(world) {
  const active = world.kingdoms.filter((kingdom) => kingdom.active);
  const distances = territoryDistanceCache(world);
  for (let i = 0; i < active.length; i += 1) {
    for (let j = i + 1; j < active.length; j += 1) {
      const a = active[i];
      const b = active[j];
      const relation = ensureRelation(world, a, b);
      const counterpart = b.relations[a.id];
      const d = distances[`${a.id}:${b.id}`] ?? distances[`${b.id}:${a.id}`] ?? 999;
      if (relation.state === 'war') {
        relation.score = clamp(relation.score + 1.5, -100, -20);
        counterpart.score = relation.score;
        if (isLead(world)) {
          const player = playerKingdom(world);
          const rival = a.id === player?.id ? b : b.id === player?.id ? a : null;
          if (rival && rival.active && player?.active) {
            const rivalPower = militaryStrength(world, rival);
            const playerPower = militaryStrength(world, player);
            if (playerPower > 1 && rivalPower < playerPower) queueOffer(world, rival, 'peace');
          }
        }
        continue;
      }
      let drift = (d < 10 ? -2.4 : d < 18 ? -1.1 : d < 34 ? 0.15 : 1.1);
      drift += world.rng.range(-1.6, 1.8);
      if (relation.state === 'alliance') drift += 1.4;
      if (relation.trade) drift += 1.1;
      // Shared enemies are a strong bond.
      for (const kingdom of active) {
        if (kingdom.id === a.id || kingdom.id === b.id) continue;
        if (a.relations[kingdom.id]?.state === 'war' && b.relations[kingdom.id]?.state === 'war') drift += 2.4;
      }
      relation.score = clamp(relation.score + drift, -100, 100);
      counterpart.score = relation.score;
      counterpart.state = relation.state;
      // Trade agreement once both realms are market economies and trust exists.
      if (!relation.trade && relation.state !== 'war' && relation.score > 8) {
        const marketA = activeSettlements(world).some((settlement) => settlement.kingdomId === a.id && countBuildings(world, settlement, 'market') + countBuildings(world, settlement, 'harbor') > 0);
        const marketB = activeSettlements(world).some((settlement) => settlement.kingdomId === b.id && countBuildings(world, settlement, 'market') + countBuildings(world, settlement, 'harbor') > 0);
        if (marketA && marketB) {
          const playerA = isPlayer(world, a.id);
          const playerB = isPlayer(world, b.id);
          if (playerA || playerB) {
            queueOffer(world, playerA ? b : a, 'trade');
          } else {
            relation.trade = true;
            counterpart.trade = true;
            recordEvent(world, {
              key: 'tradeAgreement',
              category: 'trade',
              params: { a: a.name, b: b.name },
              severity: 2,
              kingdomId: a.id,
              settlementId: a.capitalId,
              x: world.maps.settlements.get(a.capitalId)?.x,
              y: world.maps.settlements.get(a.capitalId)?.y,
            });
          }
        }
      }
      if (relation.state === 'alliance') {
        if (relation.score < 18) setRelation(world, a, b, 'peace', relation.score);
        continue;
      }
      if (relation.score > 55 && d < 70 && world.rng.chance(0.32)) {
        const playerA = isPlayer(world, a.id);
        const playerB = isPlayer(world, b.id);
        if (playerA || playerB) queueOffer(world, playerA ? b : a, 'alliance');
        else formAlliance(world, a, b);
      } else if (relation.score < -52 && d < 48 && world.rng.chance(0.28)) {
        const strengthA = militaryStrength(world, a);
        const strengthB = militaryStrength(world, b);
        if (strengthA > 1 && strengthB > 1) {
          const attacker = strengthA >= strengthB ? a : b;
          const defender = strengthA >= strengthB ? b : a;
          if (!isPlayer(world, attacker.id)) declareWar(world, attacker, defender, 'border-tension');
        }
      }
      if (d < 9 && relation.score < 0 && world.rng.chance(0.16)) {
        recordEvent(world, {
          key: 'borderDispute',
          category: 'diplomacy',
          params: { a: a.name, b: b.name },
          severity: 1,
          kingdomId: a.id,
          settlementId: a.capitalId,
          x: world.maps.settlements.get(a.capitalId)?.x,
          y: world.maps.settlements.get(a.capitalId)?.y,
        });
      }
    }
  }
  for (const kingdom of active) {
    kingdom.atWar = Object.values(kingdom.relations || {}).some((relation) => relation.state === 'war');
    militaryStrength(world, kingdom);
  }
  const anyWar = active.some((kingdom) => kingdom.atWar);
  if (active.length >= 2 && !anyWar) {
    if (!world.challenges.peaceStartTick) world.challenges.peaceStartTick = world.tick;
  } else {
    world.challenges.peaceStartTick = 0;
  }
}

function pickSoldiers(world, kingdom, count) {
  const soldiers = [];
  for (const human of world.humans) {
    if (!human.alive || human.kingdomId !== kingdom.id || !human.soldier) continue;
    soldiers.push(human);
  }
  world.rng.shuffle(soldiers);
  return soldiers.slice(0, count);
}

function damageBuildings(world, kingdom, amount) {
  const options = [];
  for (const building of world.buildings) {
    const settlement = world.maps.settlements.get(building.settlementId);
    if (!settlement?.alive || settlement.kingdomId !== kingdom.id) continue;
    if (['watchtower', 'barracks', 'market', 'house', 'townHall'].includes(building.type)) options.push(building);
  }
  if (!options.length) return 0;
  world.rng.shuffle(options);
  let damaged = 0;
  for (const building of options.slice(0, amount)) {
    building.hp -= 40 + world.rng.range(0, 50);
    damaged += 1;
    if (building.hp <= 0) {
      building.active = false;
      building.complete = false;
      building.ruined = true;
      const settlement = world.maps.settlements.get(building.settlementId);
      if (settlement) settlement.stability = Math.max(5, settlement.stability - 3);
    }
  }
  return damaged;
}

function captureSettlement(world, winner, loser) {
  const capital = world.maps.settlements.get(winner.capitalId);
  const targets = activeSettlements(world)
    .filter((settlement) => settlement.kingdomId === loser.id)
    .sort((a, b) => distance(a.x, a.y, capital?.x ?? 0, capital?.y ?? 0) - distance(b.x, b.y, capital?.x ?? 0, capital?.y ?? 0));
  if (!targets.length) return null;
  const target = targets[0];
  setSettlementKingdom(world, target, winner);
  target.capital = false;
  target.stability = Math.max(15, target.stability - 18);
  for (const human of world.humans) {
    if (human.alive && human.homeId === target.id) human.kingdomId = winner.id;
  }
  recordEvent(world, {
    key: 'captured',
    category: 'war',
    params: { settlement: target.name, winner: winner.name, loser: loser.name },
    severity: 3,
    settlementId: target.id,
    kingdomId: winner.id,
    x: target.x,
    y: target.y,
  });
  return target;
}

export function warTick(world) {
  const pairs = [];
  const active = world.kingdoms.filter((kingdom) => kingdom.active);
  for (let i = 0; i < active.length; i += 1) {
    for (let j = i + 1; j < active.length; j += 1) {
      if (isPlayer(world, active[i].id) || isPlayer(world, active[j].id)) continue;
      const relation = active[i].relations?.[active[j].id];
      if (relation?.state === 'war') pairs.push([active[i], active[j], relation]);
    }
  }
  for (const [a, b, relation] of pairs) {
    if (!a.active || !b.active) continue;
    if (world.tick - (relation.lastBattle || 0) < 30) continue;
    relation.lastBattle = world.tick;
    b.relations[a.id].lastBattle = world.tick;
    const strengthA = militaryStrength(world, a);
    const strengthB = militaryStrength(world, b);
    const total = strengthA + strengthB || 1;
    const attacker = world.rng.next() < strengthA / total ? a : b;
    const defender = attacker.id === a.id ? b : a;
    const attackerStrength = attacker.id === a.id ? strengthA : strengthB;
    const defenderStrength = attacker.id === a.id ? strengthB : strengthA;
    const ratio = attackerStrength / Math.max(1, defenderStrength);
    const attackerSoldiers = pickSoldiers(world, attacker, 2);
    const defenderSoldiers = pickSoldiers(world, defender, 2);
    for (const soldier of [...attackerSoldiers, ...defenderSoldiers]) {
      soldier.health -= world.rng.range(12, 46);
      if (soldier.health <= 0) {
        removeHuman(world, soldier);
        world.stats.deaths += 1;
      }
    }
    if (world.rng.chance(0.5)) damageBuildings(world, defender, 1);
    else damageBuildings(world, attacker, 1);
    const duration = world.tick - (relation.warStart || relation.since || world.tick);
    if (ratio > 1.45 && duration > DAYS_PER_YEAR * 2 && world.rng.chance(0.16) && world.tick - (relation.lastCapture || 0) > DAYS_PER_YEAR) {
      relation.lastCapture = world.tick;
      captureSettlement(world, attacker, defender);
      const remaining = activeSettlements(world).filter((settlement) => settlement.kingdomId === defender.id);
      if (!remaining.length) {
        collapseKingdom(world, defender, 'conquered');
        makePeace(world, attacker, defender);
      }
    }
    if (world.tick - (relation.lastBattleEvent || 0) > 120) {
      relation.lastBattleEvent = world.tick;
      const capital = world.maps.settlements.get(attacker.capitalId);
      recordEvent(world, {
        key: 'battle',
        category: 'war',
        params: { a: attacker.name, b: defender.name },
        severity: 1,
        kingdomId: attacker.id,
        settlementId: attacker.capitalId,
        x: capital?.x,
        y: capital?.y,
      });
    }
    // Exhausted realms accept peace after a few campaigning seasons.
    if (duration > DAYS_PER_YEAR * 2 && ratio < 2.1 && world.rng.chance(0.09)) {
      makePeace(world, a, b);
    }
  }
}

export function relationSummary(world, kingdom, other) {
  const relation = kingdom.relations?.[other.id];
  if (!relation) return { score: 0, state: 'peace', trade: false };
  return relation;
}

export function allianceCount(world, kingdom) {
  return Object.values(kingdom.relations || {}).filter((relation) => relation.state === 'alliance').length;
}

export function warsFor(world, kingdom) {
  return Object.entries(kingdom.relations || {})
    .filter(([, relation]) => relation.state === 'war')
    .map(([id]) => world.maps.kingdoms.get(Number(id)))
    .filter(Boolean);
}

export function peaceYears(world) {
  if (!world.challenges.peaceStartTick) return 0;
  return Math.max(0, yearOf(world.tick) - yearOf(world.challenges.peaceStartTick));
}
