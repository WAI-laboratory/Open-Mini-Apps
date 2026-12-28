/**
 * Fog of war for the turn-based campaign: unexplored, explored but out of
 * sight, and currently visible. Sandbox worlds carry no fog arrays and every
 * tile is treated as explored and visible.
 */

import { isLead, isPlayer, playerKingdom } from './campaign-state.js';
import { recordEvent } from './history.js';

// Kept in step with UNIT_INFO[*].sight in units.js. Fog does not import units
// so units can depend on fog without a module cycle.
const UNIT_SIGHT = Object.freeze({ scout: 8, warriors: 5, settlers: 5 });
const TERRITORY_SIGHT = 3;

function inBounds(world, x, y) {
  return x >= 0 && y >= 0 && x < world.size && y < world.size;
}

function forCircle(cx, cy, radius, visit) {
  const r = Math.max(0, Math.floor(radius));
  if (r === 0) {
    visit(cx, cy);
    return;
  }
  const r2 = r * r + 1e-9;
  for (let dy = -r; dy <= r; dy += 1) {
    for (let dx = -r; dx <= r; dx += 1) {
      if (dx * dx + dy * dy <= r2) visit(cx + dx, cy + dy);
    }
  }
}

function kingdomById(world, id) {
  return (world.kingdoms || []).find((kingdom) => kingdom && kingdom.id === id) || null;
}

/** Adds a rival kingdom to campaign.met once and records the met notice. */
export function markMet(world, kingdomId, x, y) {
  if (!isLead(world)) return false;
  const player = playerKingdom(world);
  if (!player) return false;
  const other = kingdomById(world, kingdomId);
  if (!other || !other.active || other.id === player.id) return false;
  const campaign = world.campaign;
  if (!Array.isArray(campaign.met)) campaign.met = [];
  if (campaign.met.includes(other.id)) return false;
  campaign.met.push(other.id);
  const capital = other.capitalId ? world.maps?.settlements?.get(other.capitalId) : null;
  recordEvent(world, {
    key: 'met',
    category: 'diplomacy',
    params: { kingdom: other.name },
    severity: 2,
    kingdomId: player.id,
    settlementId: player.capitalId || 0,
    x: x == null ? capital?.x : x,
    y: y == null ? capital?.y : y,
  });
  return true;
}

export function hasMet(world, kingdomId) {
  if (!isLead(world)) return false;
  return Array.isArray(world.campaign.met) && world.campaign.met.includes(kingdomId);
}

/** Meets a rival when an explored tile belongs to it or holds one of its cities. */
function checkMeetTile(world, index, player) {
  if (!isLead(world)) return;
  const owner = world.owner?.[index] || 0;
  let foundId = 0;
  if (owner && owner !== player.id) {
    const kingdom = kingdomById(world, owner);
    if (kingdom && kingdom.active) foundId = kingdom.id;
  }
  if (!foundId) {
    const x = index % world.size;
    const y = Math.floor(index / world.size);
    for (const settlement of world.settlements || []) {
      if (!settlement || !settlement.alive || settlement.kingdomId === player.id) continue;
      if (!isPlayer(world, settlement.kingdomId) && Math.floor(settlement.x) === x && Math.floor(settlement.y) === y) {
        const kingdom = kingdomById(world, settlement.kingdomId);
        if (kingdom && kingdom.active) {
          foundId = kingdom.id;
          break;
        }
      }
    }
  }
  if (!foundId) return;
  if (world.campaign.met?.includes(foundId)) return;
  markMet(world, foundId);
}

function revealTile(world, index, player) {
  if (world.explored[index]) return 0;
  world.explored[index] = 1;
  world.fogRevision = (Number(world.fogRevision) || 0) + 1;
  checkMeetTile(world, index, player);
  return 1;
}

/** Reveals every tile within radius of a point; returns newly revealed tiles. */
export function revealAround(world, x, y, radius) {
  if (!world?.explored) return 0;
  const player = playerKingdom(world);
  if (!player) return 0;
  const cx = Math.floor(x);
  const cy = Math.floor(y);
  let revealed = 0;
  forCircle(cx, cy, radius, (tx, ty) => {
    if (!inBounds(world, tx, ty)) return;
    revealed += revealTile(world, ty * world.size + tx, player);
  });
  return revealed;
}

/** Reveals all tiles owned by the player; returns newly revealed tiles. */
export function revealTerritory(world) {
  if (!world?.explored) return 0;
  const player = playerKingdom(world);
  if (!player) return 0;
  let revealed = 0;
  for (let index = 0; index < world.explored.length; index += 1) {
    if (world.owner?.[index] !== player.id) continue;
    revealed += revealTile(world, index, player);
  }
  return revealed;
}

/** Recomputes the currently visible tiles from owned land (+3) and units. */
export function refreshVision(world) {
  if (!world?.explored) {
    world && (world.visible = null);
    return 0;
  }
  const count = world.size * world.size;
  if (!world.visible || world.visible.length !== count) world.visible = new Uint8Array(count);
  else world.visible.fill(0);
  world.fogRevision = (Number(world.fogRevision) || 0) + 1;
  if (!isLead(world)) return 0;
  const player = playerKingdom(world);
  if (!player) return 0;

  let visibleCount = 0;
  const light = (tx, ty) => {
    if (!inBounds(world, tx, ty)) return;
    const index = ty * world.size + tx;
    if (!world.visible[index]) {
      world.visible[index] = 1;
      visibleCount += 1;
    }
    revealTile(world, index, player);
  };

  const owned = [];
  for (let index = 0; index < count; index += 1) {
    if (world.owner?.[index] === player.id) owned.push(index);
  }
  for (const index of owned) {
    const x = index % world.size;
    const y = Math.floor(index / world.size);
    forCircle(x, y, TERRITORY_SIGHT, light);
  }
  for (const unit of world.units || []) {
    if (!unit || unit.kingdomId !== player.id) continue;
    const sight = UNIT_SIGHT[unit.type] || 5;
    forCircle(unit.x, unit.y, sight, light);
  }
  return visibleCount;
}

export function isExplored(world, x, y) {
  if (!world?.explored) return true;
  if (!Number.isFinite(x) || !Number.isFinite(y)) return false;
  const tx = Math.floor(x);
  const ty = Math.floor(y);
  if (!inBounds(world, tx, ty)) return false;
  return world.explored[ty * world.size + tx] === 1;
}

export function isVisible(world, x, y) {
  if (!world?.explored) return true;
  if (!world.visible) return false;
  if (!Number.isFinite(x) || !Number.isFinite(y)) return false;
  const tx = Math.floor(x);
  const ty = Math.floor(y);
  if (!inBounds(world, tx, ty)) return false;
  return world.visible[ty * world.size + tx] === 1;
}

export function metKingdoms(world) {
  if (!isLead(world)) return [];
  return Array.isArray(world.campaign.met) ? world.campaign.met.slice() : [];
}

/** Prepares fog arrays for a new campaign and lights the starting territory. */
export function initFog(world) {
  const count = world.size * world.size;
  if (!world.explored || world.explored.length !== count) world.explored = new Uint8Array(count);
  else world.explored.fill(0);
  world.visible = new Uint8Array(count);
  revealTerritory(world);
  refreshVision(world);
  return world.explored;
}
