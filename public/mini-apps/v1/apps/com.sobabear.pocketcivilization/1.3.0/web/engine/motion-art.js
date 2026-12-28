/**
 * Motion helpers: displacement-driven stride (no foot sliding when paused or
 * when speed scales), occupation poses and harbor boat placement on water.
 */

import { TERRAIN, isWaterCode, isLandCode } from './terrain.js';

/** Tiles travelled per full two-step walk cycle. */
export const STRIDE_PERIOD_TILES = 0.56;

/**
 * Advances a strider from actual world displacement once per simulation tick.
 * Rendering several frames inside the same tick holds the established walking
 * pose and facing instead of resetting to an idle/working stance between
 * frames; the next stationary tick clears the stride.
 */
export function advanceStrider(prev, x, y, tick = null) {
  const state = prev || {
    x, y, tick: null, travel: 0, phase: 0, moving: false, facing: 1, back: false, dirX: 0, dirY: 0,
  };
  if (tick != null && state.tick === tick) return state;
  if (tick != null) state.tick = tick;
  const dx = x - state.x;
  const dy = y - state.y;
  const dist = Math.hypot(dx, dy);
  const moving = dist > 0.0006;
  if (moving) {
    state.travel += dist;
    state.phase += (dist / STRIDE_PERIOD_TILES) * Math.PI * 2;
    state.dirX = dx;
    state.dirY = dy;
    if (Math.abs(dx) > Math.abs(dy) * 0.32) state.facing = dx >= 0 ? 1 : -1;
    // Walking north (away from the viewer) shows the back of the figure.
    state.back = dy < -0.0004 && Math.abs(dy) > Math.abs(dx) * 1.15;
  } else {
    state.dirX = 0;
    state.dirY = 0;
    state.back = false;
  }
  state.x = x;
  state.y = y;
  state.moving = moving;
  return state;
}

const WORK_OBJECTIVES = new Set([
  'farm', 'wood', 'stone', 'mine', 'fish', 'build', 'buildWork', 'trade', 'study', 'hunt', 'forage', 'iron',
]);

export function isWorkingObjective(human) {
  if (!human || human.resting) return false;
  if (human.state === 'building') return true;
  return WORK_OBJECTIVES.has(human.objective);
}

/**
 * Pure normalized arm/shoulder phase values consumed by the villager renderer.
 * Walking counterswings arms against the leading foot and tilts the shoulders;
 * carrying reduces free swing, adds a load sway and rocks the shoulders under
 * the weight; working follows the tool's work beat.
 */
export function villagerArmPhases({
  moving = false, working = false, carrying = false, step = 0, workSwing = 0, workTilt = workSwing * 0.12,
} = {}) {
  const armSwing = moving && step ? -step * (carrying ? 0.055 : 0.085) : 0;
  const loadSway = moving && carrying && step ? step * 0.08 : 0;
  const shoulderTilt = working ? workTilt : moving && step ? step * (carrying ? 0.09 : 0.06) : 0;
  return { armSwing, loadSway, shoulderTilt };
}

/** Combines displacement stride with occupation state into renderer options. */
export function humanPose(human, stride, tick, reducedMotion = false) {
  const child = human.occupation === 'child';
  const moving = Boolean(stride?.moving) && !child;
  const working = !moving && !child && isWorkingObjective(human);
  const carrying = !child && isCarrying(human);
  const strideStep = moving ? Math.sin(stride.phase) : 0;
  const step = reducedMotion ? 0 : strideStep;
  // Work beat follows the simulation tick so pausing freezes the tool swing.
  const workPhase = reducedMotion ? 0 : (tick * 0.5 + (human.id | 0) * 1.31);
  const workSwing = working && !reducedMotion ? Math.sin(workPhase) : 0;
  const workTilt = working && !reducedMotion ? Math.sin(workPhase + 0.6) * 0.12 : 0;
  const phases = villagerArmPhases({ moving, working, carrying, step, workSwing, workTilt });
  return {
    moving,
    phase: stride?.phase || 0,
    step,
    facing: stride?.facing === -1 ? -1 : 1,
    back: Boolean(moving && stride?.back),
    dirX: stride?.dirX || 0,
    dirY: stride?.dirY || 0,
    working,
    workPhase,
    workSwing,
    armSwing: phases.armSwing,
    shoulderTilt: phases.shoulderTilt,
    loadSway: phases.loadSway,
    carrying,
    workerKind: human.occupation || 'forager',
    child,
  };
}

/**
 * Snaps a pose to the small set used by mid-distance cached frames; both the
 * cache key and the drawn frame use the returned pose fields.
 */
export function quantizeHumanPose(pose) {
  if (!pose) return pose;
  const moving = Boolean(pose.moving);
  const working = Boolean(pose.working);
  const carrying = Boolean(pose.carrying);
  const step = moving ? Math.round(Number(pose.step) || 0) : 0;
  const workSwing = working ? Math.round(Number(pose.workSwing) || 0) : 0;
  const workTilt = working ? Math.round((Number(pose.shoulderTilt) || 0) / 0.12) * 0.12 : 0;
  const phases = villagerArmPhases({ moving, working, carrying, step, workSwing, workTilt });
  return {
    ...pose,
    moving,
    working,
    carrying,
    step,
    workSwing,
    armSwing: phases.armSwing,
    shoulderTilt: phases.shoulderTilt,
    loadSway: phases.loadSway,
  };
}

const NEAR_HAND_JOBS = Object.freeze({
  farmer: { x: 0.12, y: 0.19, swingX: 0.42, swingY: 0.05 },
  lumberjack: { x: 0.105, y: 0.16, swingX: 0.33, swingY: 0.04 },
  miner: { x: 0.105, y: 0.17, swingX: 0.33, swingY: 0.04 },
  builder: { x: 0.115, y: 0.185, swingX: 0.38, swingY: 0.05 },
  hunter: { x: 0.15, y: 0.16, swingX: 0.4, swingY: 0.04 },
  fisher: { x: 0.115, y: 0.2, swingX: 0.35, swingY: 0.05 },
  scholar: { x: 0.07, y: 0.17, swingX: 0.36, swingY: 0.05 },
  soldier: { x: 0.145, y: 0.17, swingX: 0.16, swingY: 0.02 },
  leader: { x: 0.13, y: 0.17, swingX: 0.2, swingY: 0.02 },
  trader: { x: 0.095, y: 0.17, swingX: 0.3, swingY: 0.03 },
});

/**
 * Shared pure two-arm rig used by drawVillager (near + cached frames) and
 * unit tests. Coordinates are local sprite pixels relative to the foot anchor.
 * Carrying poses keep both hands and the carried load on the same packShift so
 * grips stay attached while shoulders tilt and the load bobs with the stride.
 */
export function villagerArmRig({
  occupation, pose, H, upperX, shoulderY, shoulderW, nearShoulder, farShoulder,
}) {
  const p = pose || {};
  const moving = Boolean(p.moving) && occupation !== 'child';
  const working = Boolean(p.working) && occupation !== 'child';
  const carrying = Boolean(p.carrying);
  const step = Number(p.step) || 0;
  const workSwing = Number(p.workSwing) || 0;
  const armSwing = Number(p.armSwing) || 0;
  const loadSway = Number(p.loadSway) || 0;
  const child = occupation === 'child';
  const hasBasket = occupation === 'forager';
  const hasTraderPack = occupation === 'trader';
  const hasPackLoad = carrying && !hasBasket && !hasTraderPack && !child;
  const gripsPack = hasPackLoad && occupation !== 'soldier';
  const packShift = hasPackLoad
    ? { x: (loadSway * 0.85 - armSwing * 0.3) * H, y: (armSwing * 0.5 - Math.abs(loadSway) * 0.08) * H }
    : { x: 0, y: 0 };

  let farHand;
  if (working) {
    if (occupation === 'farmer' || occupation === 'miner' || occupation === 'builder') {
      farHand = { x: upperX + H * 0.055 + workSwing * H * 0.02, y: shoulderY + H * 0.21 };
    } else if (occupation === 'lumberjack') {
      farHand = { x: upperX + H * 0.07 - workSwing * H * 0.02, y: shoulderY + H * 0.23 };
    } else if (occupation === 'hunter') {
      farHand = { x: upperX + H * 0.035 - workSwing * H * 0.02, y: shoulderY + H * 0.115 };
    } else if (occupation === 'fisher') {
      farHand = { x: upperX + H * 0.045, y: shoulderY + H * 0.225 };
    } else if (occupation === 'soldier') {
      farHand = { x: upperX - H * 0.12, y: shoulderY + H * 0.16 };
    } else if (occupation === 'scholar') {
      farHand = { x: upperX + H * 0.015 + workSwing * H * 0.015, y: shoulderY + H * 0.2 };
    } else if (occupation === 'leader') {
      farHand = { x: upperX - H * 0.105, y: shoulderY + H * 0.2 };
    } else {
      farHand = { x: upperX + H * 0.11 + workSwing * H * 0.02, y: shoulderY + H * 0.255 };
    }
  } else if (gripsPack) {
    farHand = {
      x: upperX - shoulderW * 0.56 + packShift.x,
      y: shoulderY + H * 0.165 + packShift.y,
    };
  } else if (moving) {
    farHand = {
      x: farShoulder.x - armSwing * H * 0.965,
      y: farShoulder.y + H * 0.205 - Math.abs(step) * H * 0.015,
    };
  } else {
    farHand = { x: farShoulder.x - H * 0.008, y: farShoulder.y + H * 0.205 };
  }

  let nearHand;
  if (working) {
    switch (occupation) {
      case 'farmer':
        nearHand = { x: upperX + H * 0.115 + workSwing * H * 0.035, y: shoulderY + H * 0.19 - workSwing * H * 0.025 };
        break;
      case 'lumberjack':
        nearHand = { x: upperX + H * 0.105 + workSwing * H * 0.025, y: shoulderY + H * 0.16 - workSwing * H * 0.055 };
        break;
      case 'miner':
        nearHand = { x: upperX + H * 0.105 + workSwing * H * 0.02, y: shoulderY + H * 0.17 - workSwing * H * 0.05 };
        break;
      case 'builder':
        nearHand = { x: upperX + H * 0.115 + workSwing * H * 0.02, y: shoulderY + H * 0.18 - Math.max(0, workSwing) * H * 0.055 };
        break;
      case 'hunter':
        nearHand = { x: upperX + H * 0.15 + workSwing * H * 0.018, y: shoulderY + H * 0.16 - workSwing * H * 0.018 };
        break;
      case 'fisher':
        nearHand = { x: upperX + H * 0.115, y: shoulderY + H * 0.2 - workSwing * H * 0.02 };
        break;
      case 'scholar':
        nearHand = { x: upperX + H * 0.07 + workSwing * H * 0.02, y: shoulderY + H * 0.17 - workSwing * H * 0.035 };
        break;
      case 'soldier':
        nearHand = { x: upperX + H * 0.145 + workSwing * H * 0.018, y: shoulderY + H * 0.17 - workSwing * H * 0.022 };
        break;
      case 'leader':
        nearHand = { x: upperX + H * 0.13 + workSwing * H * 0.015, y: shoulderY + H * 0.17 - Math.max(0, workSwing) * H * 0.05 };
        break;
      case 'forager':
        nearHand = { x: upperX + H * 0.11 + workSwing * H * 0.035, y: shoulderY + H * 0.245 + Math.max(0, -workSwing) * H * 0.035 };
        break;
      default:
        nearHand = { x: upperX + H * 0.11, y: shoulderY + H * 0.21 };
    }
  } else if (carrying && hasTraderPack) {
    nearHand = {
      x: upperX + H * 0.095 + armSwing * H * 0.45,
      y: nearShoulder.y + H * 0.14 + armSwing * H * 0.25,
    };
  } else if (gripsPack) {
    nearHand = {
      x: upperX + shoulderW * 0.56 + packShift.x,
      y: shoulderY + H * 0.165 + packShift.y,
    };
  } else if (child) {
    nearHand = { x: nearShoulder.x + H * 0.025, y: nearShoulder.y + H * 0.16 };
  } else if (moving) {
    const job = NEAR_HAND_JOBS[occupation];
    if (job) {
      nearHand = {
        x: upperX + H * job.x + armSwing * H * job.swingX,
        y: nearShoulder.y + H * (job.y - 0.03) + armSwing * H * (job.swingY || 0) - Math.abs(step) * H * 0.008,
      };
    } else {
      nearHand = {
        x: nearShoulder.x + armSwing * H,
        y: nearShoulder.y + H * 0.205 - Math.abs(step) * H * 0.015,
      };
    }
  } else {
    const job = NEAR_HAND_JOBS[occupation];
    nearHand = job
      ? { x: upperX + H * job.x, y: nearShoulder.y + H * (job.y - 0.03) }
      : { x: nearShoulder.x + H * 0.006, y: nearShoulder.y + H * 0.21 };
  }

  return {
    nearHand,
    farHand,
    packShift,
    carrying,
    moving,
    working,
    gripsPack,
    hasPackLoad,
  };
}

export function isCarrying(human) {
  if (!human) return false;
  if (human.occupation === 'trader') return true;
  const inv = human.inventory;
  if (!inv) return false;
  const total = (inv.wood || 0) + (inv.food || 0) + (inv.stone || 0) + (inv.goods || 0) + (inv.iron || 0);
  return total >= 1.6;
}

/** Thresholds deciding when ambient motion is worth drawing. */
export function animationLod(zoom) {
  return {
    flags: zoom >= 7.5,
    smoke: zoom >= 12,
    waterSparkle: zoom >= 6.5,
    shoreFoam: zoom >= 8.5,
    animals: zoom >= 11,
    boats: zoom >= 5.5,
    boatBob: zoom >= 9,
    banners: zoom >= 5,
  };
}

/**
 * Boats are moored on a water tile immediately adjacent (one ring) to a
 * *complete* harbor building. Each spot sits slightly off the shore toward
 * open water, never on land.
 */
export function harborBoatSpots(world) {
  const size = world.size;
  const spots = [];
  const used = new Set();
  for (const settlement of world.settlements) {
    if (!settlement.alive) continue;
    const harbors = [];
    for (const id of settlement.buildingIds || []) {
      const building = world.maps?.buildings?.get(id) || world.buildings.find((b) => b.id === id);
      if (!building) continue;
      if (building.type !== 'harbor' || !building.complete || building.ruined) continue;
      harbors.push(building);
    }
    for (const harbor of harbors) {
      // Only the 8 tiles directly adjacent to the dock count as harbor water.
      let best = null;
      let bestScore = Infinity;
      for (let dy = -1; dy <= 1; dy += 1) {
        for (let dx = -1; dx <= 1; dx += 1) {
          if (!dx && !dy) continue;
          const tx = harbor.x + dx;
          const ty = harbor.y + dy;
          if (tx < 0 || ty < 0 || tx >= size || ty >= size) continue;
          const idx = ty * size + tx;
          const code = world.terrain[idx];
          if (!isWaterCode(code) || code === TERRAIN.RIVER) continue;
          const key = `${tx}|${ty}`;
          const dist = Math.hypot(dx, dy);
          const score = (code === TERRAIN.SHALLOW ? 0 : 0.35) + dist * 0.05 + (used.has(key) ? 4 : 0);
          if (score < bestScore) {
            bestScore = score;
            best = { tx, ty, dx, dy, dist, code };
          }
        }
      }
      if (!best) continue;
      // Ensure there is actual land at the harbor tile itself (not a phantom dock).
      const harborIdx = harbor.y * size + harbor.x;
      if (!isLandCode(world.terrain[harborIdx]) && !world.roads[harborIdx]) continue;
      const len = best.dist || 1;
      const ux = best.dx / len;
      const uy = best.dy / len;
      // Mooring point on the water tile, pulled 0.34 tile away from the dock.
      const x = best.tx + 0.5 + ux * 0.28;
      const y = best.ty + 0.5 + uy * 0.28;
      const fx = Math.floor(x);
      const fy = Math.floor(y);
      if (!isWaterCode(world.terrain[fy * size + fx])) continue;
      used.add(`${best.tx}|${best.ty}`);
      spots.push({
        settlementId: settlement.id,
        harborId: harbor.id,
        x, y, tileX: best.tx, tileY: best.ty,
        heading: Math.atan2(uy, ux),
        shallow: best.code === TERRAIN.SHALLOW,
      });
    }
  }
  return spots;
}

/**
 * Fire-front flame sites: only tiles on the outside edge of a connected fire
 * cluster (fewer than 8 burning neighbors) carry drawn tongues. Interior tiles
 * are represented by the shared soft glow so terrain and rivers stay visible.
 */
export function fireFrontFlameTiles(members, limit = 28) {
  const edge = members.filter((member) => (member.neighbors || 0) < 8);
  if (edge.length <= limit) return edge;
  return edge.filter((member, index) => (member.neighbors || 0) <= 3
    || ((member.fx * 13 + member.fy * 7 + index * 5) % 2 === 0));
}
