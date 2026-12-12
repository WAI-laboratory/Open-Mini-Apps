/**
 * Pocket Sandbox — per-material behavior.
 *
 * The world loop calls one function per occupied cell. Behaviors own motion and
 * state changes (burning, plant growth, electric arcs, void deletion). They
 * never touch the DOM. Pair reactions live in reactions.js and run before the
 * behavior so contact chemistry gets the first word.
 */

import {
  ACID,
  ASH,
  CHARCOAL,
  WALL,
  COAL,
  COLD,
  DIRT,
  ELECTRICITY,
  EMPTY,
  EXPLOSIVE,
  FIRE,
  FUNGUS,
  GAS,
  GLASS,
  HEAT,
  ICE,
  LAVA,
  MATERIALS,
  METAL,
  OIL,
  PLANT,
  SALT,
  SAND,
  SEED,
  SMOKE,
  SNOW,
  STEAM,
  STONE,
  VOID,
  WATER,
  WOOD,
  isLiquid,
} from './materials.js';

const DX = [0, -1, 1, 0, -1, 1, -1, 1];
const DY = [-1, -1, -1, -1, 0, 0, 1, 1];
/** Four orthogonal neighbours: up, left, right, down. */
const CARDINAL_DX = [0, -1, 1, 0];
const CARDINAL_DY = [-1, 0, 0, 1];

export function materialDensity(id) {
  return MATERIALS[id] ? MATERIALS[id].density : 0;
}

function inBounds(w, x, y) {
  return x >= 0 && x < w.width && y >= 0 && y < w.height;
}

function canPowderEnter(self, other) {
  if (other === EMPTY) return true;
  const target = MATERIALS[other];
  return (target.state === 'liquid' || target.state === 'gas') && materialDensity(self) > target.density;
}

function canLiquidEnter(self, other) {
  if (other === EMPTY) return true;
  const target = MATERIALS[other];
  return (target.state === 'liquid' || target.state === 'gas') && materialDensity(self) > target.density;
}

function canGasEnter(self, other) {
  if (other === EMPTY) return true;
  const target = MATERIALS[other];
  return target.state === 'liquid' && target.density > materialDensity(self);
}

function trySwap(w, x, y, nx, ny, test) {
  if (!inBounds(w, nx, ny)) return false;
  const j = ny * w.width + nx;
  if (!test(w.mat[j])) return false;
  w.swap(y * w.width + x, j);
  return true;
}

function tryDown(w, x, y, id, test) {
  return trySwap(w, x, y, x, y + 1, (other) => test(id, other));
}

function tryDiagonalDown(w, x, y, id, random, test) {
  const dir = random() < 0.5 ? -1 : 1;
  return (
    trySwap(w, x, y, x + dir, y + 1, (other) => test(id, other)) ||
    trySwap(w, x, y, x - dir, y + 1, (other) => test(id, other))
  );
}

function tryUp(w, x, y, id, test) {
  return trySwap(w, x, y, x, y - 1, (other) => test(id, other));
}

function tryDiagonalUp(w, x, y, id, random, test) {
  const dir = random() < 0.5 ? -1 : 1;
  return (
    trySwap(w, x, y, x + dir, y - 1, (other) => test(id, other)) ||
    trySwap(w, x, y, x - dir, y - 1, (other) => test(id, other))
  );
}

function flowHorizontally(w, x, y, id, random, distance, test) {
  const dir = random() < 0.5 ? -1 : 1;
  let best = -1;
  for (let step = 1; step <= distance; step += 1) {
    const nx = x + dir * step;
    if (nx < 0 || nx >= w.width) break;
    const other = w.mat[y * w.width + nx];
    if (!test(id, other)) break;
    best = nx;
  }
  if (best < 0) return false;
  w.swap(y * w.width + x, y * w.width + best);
  return true;
}

// ---------------------------------------------------------------------------
// Powders
// ---------------------------------------------------------------------------

export function powderStep(w, x, y, i, id, random) {
  if (tryDown(w, x, y, id, canPowderEnter)) return true;
  if (tryDiagonalDown(w, x, y, id, random, canPowderEnter)) return true;
  return false;
}

// ---------------------------------------------------------------------------
// Liquids
// ---------------------------------------------------------------------------

export function liquidStep(w, x, y, i, id, random) {
  if (tryDown(w, x, y, id, canLiquidEnter)) return true;
  if (tryDiagonalDown(w, x, y, id, random, canLiquidEnter)) return true;

  // A lighter liquid caught below a heavier one rises out of the way.
  if (y > 0) {
    const above = w.mat[i - w.width];
    if (isLiquid(above) && materialDensity(above) > materialDensity(id) && random() < 0.32) {
      w.swap(i, i - w.width);
      return true;
    }
  }

  const flow = MATERIALS[id].flow || 3;
  if (flowHorizontally(w, x, y, id, random, flow, canLiquidEnter)) return true;

  // At a wall, an occasional hop up and over keeps shallow puddles lively.
  if (random() < 0.06 && trySwap(w, x, y, x, y - 1, (other) => other === EMPTY)) return true;
  return false;
}

// ---------------------------------------------------------------------------
// Gases
// ---------------------------------------------------------------------------

export function gasStep(w, x, y, i, id, random) {
  if (tryUp(w, x, y, id, canGasEnter)) return true;
  if (tryDiagonalUp(w, x, y, id, random, canGasEnter)) return true;
  if (flowHorizontally(w, x, y, id, random, MATERIALS[id].flow || 3, canGasEnter)) return true;
  return false;
}

// ---------------------------------------------------------------------------
// Helpers shared by organic/element behaviors
// ---------------------------------------------------------------------------

function nearMaterial(w, x, y, material, radius) {
  const r = radius || 1;
  for (let dy = -r; dy <= r; dy += 1) {
    const ny = y + dy;
    if (ny < 0 || ny >= w.height) continue;
    for (let dx = -r; dx <= r; dx += 1) {
      const nx = x + dx;
      if (nx < 0 || nx >= w.width) continue;
      if (w.mat[ny * w.width + nx] === material) return true;
    }
  }
  return false;
}

function consumeNear(w, x, y, material, radius, random, chance) {
  if (random() >= chance) return false;
  const r = radius || 1;
  for (let dy = -r; dy <= r; dy += 1) {
    const ny = y + dy;
    if (ny < 0 || ny >= w.height) continue;
    for (let dx = -r; dx <= r; dx += 1) {
      const nx = x + dx;
      if (nx < 0 || nx >= w.width) continue;
      const j = ny * w.width + nx;
      if (w.mat[j] === material) {
        w.remove(j);
        return true;
      }
    }
  }
  return false;
}

function burnResidue(w, i, id, random) {
  if (id === WOOD) {
    const roll = random();
    if (roll < 0.34) w.set(i, CHARCOAL);
    else if (roll < 0.62) w.set(i, ASH);
    else w.remove(i);
    return;
  }
  if (id === CHARCOAL) {
    if (random() < 0.5) w.set(i, ASH);
    else w.remove(i);
    return;
  }
  w.remove(i);
}

function burningSolid(w, x, y, i, id, random, heat) {
  if (w.life[i] === 0) return false;
  w.life[i] = Math.max(0, w.life[i] - 1);
  if (w.temp[i] < heat) w.temp[i] = heat;
  if (random() < 0.12) w.spawnIfEmpty(x, y - 1, FIRE);
  if (random() < 0.035) w.spawnIfEmpty(x, y - 1, SMOKE);
  if (w.life[i] === 0) burnResidue(w, i, id, random);
  return true;
}

// ---------------------------------------------------------------------------
// Solids and specials
// ---------------------------------------------------------------------------

function woodStep(w, x, y, i, id, random) {
  return burningSolid(w, x, y, i, id, random, 300);
}

function plantStep(w, x, y, i, id, random) {
  if (burningSolid(w, x, y, i, id, random, 280)) return true;
  if (random() >= 0.006) return false;
  if (!nearMaterial(w, x, y, WATER, 3)) return false;

  const dir = random();
  let nx = x;
  let ny = y - 1;
  if (dir < 0.16) nx = x - 1;
  else if (dir < 0.32) nx = x + 1;
  if (!inBounds(w, nx, ny)) return false;
  const j = ny * w.width + nx;
  // A shoot can push up through a shallow film of water; that keeps a wet
  // seedbed from trapping every new sprout under the surface.
  if (w.mat[j] !== EMPTY && w.mat[j] !== WATER) return false;
  w.set(j, PLANT);
  w.setTemp(j, 22);
  consumeNear(w, x, y, WATER, 1, random, 0.018);
  w.record('plantsGrown');
  return true;
}

function seedStep(w, x, y, i, id, random) {
  if (powderStep(w, x, y, i, id, random)) return true;
  if (random() >= 0.014) return false;
  if (!nearMaterial(w, x, y, WATER, 3)) return false;
  const below = y + 1 < w.height ? w.mat[i + w.width] : EMPTY;
  const sideDirt =
    (x > 0 && w.mat[i - 1] === DIRT) ||
    (x + 1 < w.width && w.mat[i + 1] === DIRT) ||
    (y > 0 && w.mat[i - w.width] === DIRT);
  if (below !== DIRT && !sideDirt) return false;
  w.set(i, PLANT);
  w.setTemp(i, 22);
  consumeNear(w, x, y, WATER, 1, random, 0.06);
  w.record('seedsSprouted');
  w.record('plantsGrown');
  return true;
}

const FUNGUS_FOOD = Object.freeze([PLANT, WOOD, CHARCOAL, SEED]);

function fungusStep(w, x, y, i, id, random) {
  if (w.life[i] > 0 && burningSolid(w, x, y, i, id, random, 280)) return true;
  if (random() >= 0.012) return false;
  const organic = FUNGUS_FOOD;
  const start = (random() * 4) | 0;
  for (let n = 0; n < 4; n += 1) {
    const d = (start + n) % 4;
    const nx = x + CARDINAL_DX[d];
    const ny = y + CARDINAL_DY[d];
    if (!inBounds(w, nx, ny)) continue;
    const j = ny * w.width + nx;
    if (!organic.includes(w.mat[j])) continue;
    w.set(j, FUNGUS);
    w.setTemp(j, 22);
    w.record('fungusSpreads');
    return true;
  }
  // A quiet lick of growth into an empty pocket.
  if (random() < 0.04) {
    const nx = x + (random() < 0.5 ? -1 : 1);
    const ny = y - 1;
    if (inBounds(w, nx, ny)) {
      const j = ny * w.width + nx;
      if (w.mat[j] === EMPTY) {
        w.set(j, FUNGUS);
        w.setTemp(j, 22);
        return true;
      }
    }
  }
  return false;
}

function voidStep(w, x, y, i, id, random) {
  if (random() >= 0.68) return false;
  const start = (random() * 8) | 0;
  for (let n = 0; n < 8; n += 1) {
    const d = (start + n) % 8;
    const nx = x + DX[d];
    const ny = y + DY[d];
    if (!inBounds(w, nx, ny)) continue;
    const j = ny * w.width + nx;
    if (w.mat[j] === EMPTY || w.mat[j] === VOID || w.mat[j] === WALL) continue;
    w.remove(j);
    w.record('voidDeletes');
    return true;
  }
  return false;
}

// ---------------------------------------------------------------------------
// Liquids with extra state
// ---------------------------------------------------------------------------

function lavaStep(w, x, y, i, id, random) {
  // Lava carries its heat rather than manufacturing it every tick. The
  // temperature pass plus contact with cooler matter slowly turns an old flow
  // into stone; a fresh patch starts around 950°.
  const start = (random() * 4) | 0;
  for (let n = 0; n < 4; n += 1) {
    const d = (start + n) % 4;
    const nx = x + CARDINAL_DX[d];
    const ny = y + CARDINAL_DY[d];
    if (!inBounds(w, nx, ny)) continue;
    w.addTemp(ny * w.width + nx, 22);
  }
  if (random() < 0.06) w.spawnIfEmpty(x, y - 1, SMOKE);
  if (w.temp[i] < 680 && random() < 0.006) {
    w.set(i, STONE);
    w.setTemp(i, 160);
    return true;
  }
  return liquidStep(w, x, y, i, id, random);
}

function oilStep(w, x, y, i, id, random) {
  if (w.life[i] > 0) {
    w.life[i] = Math.max(0, w.life[i] - 1);
    w.temp[i] = Math.max(w.temp[i], 250);
    if (random() < 0.34) {
      w.set(i, FIRE);
      return true;
    }
    if (w.life[i] === 0) {
      w.remove(i);
      w.record('burnedOut');
      return true;
    }
    return true;
  }
  return liquidStep(w, x, y, i, id, random);
}

function acidStep(w, x, y, i, id, random) {
  liquidStep(w, x, y, i, id, random);
  if (random() < 0.035) w.spawnIfEmpty(x, y - 1, SMOKE);
  return true;
}

// ---------------------------------------------------------------------------
// Gases and energy
// ---------------------------------------------------------------------------

function steamStep(w, x, y, i, id, random) {
  w.life[i] = Math.max(0, w.life[i] - 1);
  if (w.life[i] === 0) {
    w.set(i, WATER);
    w.setTemp(i, 70);
    w.record('condensations');
    return true;
  }
  // At the cold top of the world, condensation gets a nudge.
  if (y < 2 && random() < 0.004) {
    w.set(i, WATER);
    w.setTemp(i, 40);
    w.record('condensations');
    return true;
  }
  return gasStep(w, x, y, i, id, random);
}

function smokeStep(w, x, y, i, id, random) {
  w.life[i] = Math.max(0, w.life[i] - 1);
  if (w.life[i] === 0) {
    w.remove(i);
    return true;
  }
  return gasStep(w, x, y, i, id, random);
}

function gasStepWithLife(w, x, y, i, id, random) {
  w.life[i] = Math.max(0, w.life[i] - 1);
  if (w.life[i] === 0) {
    w.remove(i);
    return true;
  }
  return gasStep(w, x, y, i, id, random);
}

function fireStep(w, x, y, i, id, random) {
  w.life[i] = Math.max(0, w.life[i] - 1);
  w.temp[i] = Math.max(w.temp[i], 520 + Math.floor(random() * 160));
  if (w.life[i] === 0) {
    if (random() < 0.34) {
      w.set(i, SMOKE);
      w.setTemp(i, 120);
    } else {
      w.remove(i);
    }
    return true;
  }
  // Flames climb. Occasional sideways flicker avoids perfect columns.
  if (tryUp(w, x, y, id, (other) => other === EMPTY)) return true;
  if (random() < 0.62 && tryDiagonalUp(w, x, y, id, random, (other) => other === EMPTY)) return true;
  if (random() < 0.18) {
    return flowHorizontally(w, x, y, id, random, 1, (self, other) => other === EMPTY);
  }
  return true;
}

function heatStep(w, x, y, i, id, random) {
  w.life[i] = Math.max(0, w.life[i] - 1);
  if (w.life[i] === 0) {
    w.remove(i);
    return true;
  }
  w.temp[i] = 560 + Math.floor(random() * 90);
  const start = (random() * 4) | 0;
  for (let n = 0; n < 4; n += 1) {
    const d = (start + n) % 4;
    const nx = x + CARDINAL_DX[d];
    const ny = y + CARDINAL_DY[d];
    if (!inBounds(w, nx, ny)) continue;
    w.addTemp(ny * w.width + nx, 34);
  }
  // Heat lingers over the surface it is warming instead of rushing away.
  return random() < 0.28 ? gasStep(w, x, y, i, id, random) : true;
}

function coldStep(w, x, y, i, id, random) {
  w.life[i] = Math.max(0, w.life[i] - 1);
  if (w.life[i] === 0) {
    w.remove(i);
    return true;
  }
  w.temp[i] = -60 - Math.floor(random() * 30);
  const start = (random() * 4) | 0;
  for (let n = 0; n < 4; n += 1) {
    const d = (start + n) % 4;
    const nx = x + CARDINAL_DX[d];
    const ny = y + CARDINAL_DY[d];
    if (!inBounds(w, nx, ny)) continue;
    w.addTemp(ny * w.width + nx, -30);
  }
  // Cold air sinks, but it lingers long enough to condense what is above it.
  if (random() >= 0.34) return true;
  if (tryDown(w, x, y, id, canGasEnter)) return true;
  if (tryDiagonalDown(w, x, y, id, random, canGasEnter)) return true;
  return flowHorizontally(w, x, y, id, random, 3, canGasEnter);
}

function electricityStep(w, x, y, i, id, random) {
  w.life[i] = Math.max(0, w.life[i] - 1);
  if (w.life[i] === 0) {
    w.remove(i);
    return true;
  }
  const start = (random() * 8) | 0;
  for (let n = 0; n < 8; n += 1) {
    const d = (start + n) % 8;
    const nx = x + DX[d];
    const ny = y + DY[d];
    if (!inBounds(w, nx, ny)) continue;
    const j = ny * w.width + nx;
    const material = MATERIALS[w.mat[j]];
    if (!material || material.electric <= 0) continue;
    w.energize(j, 240 + Math.floor(random() * 16));
    w.life[i] = Math.max(w.life[i], 3);
    w.record('electricArcs');
    break;
  }
  return true;
}

function explosiveStep(w, x, y, i, id, random) {
  if (w.temp[i] >= MATERIALS[EXPLOSIVE].ignition) {
    w.explode(x, y, 3 + Math.floor(random() * 3));
    return true;
  }
  return powderStep(w, x, y, i, id, random);
}

function coalStep(w, x, y, i, id, random) {
  if (burningSolid(w, x, y, i, id, random, 350)) return true;
  return powderStep(w, x, y, i, id, random);
}

function charcoalStep(w, x, y, i, id, random) {
  if (burningSolid(w, x, y, i, id, random, 330)) return true;
  return powderStep(w, x, y, i, id, random);
}

// ---------------------------------------------------------------------------
// Dispatch
// ---------------------------------------------------------------------------

export const BEHAVIORS = {
  [WALL]: null,
  [STONE]: null,
  [WOOD]: woodStep,
  [METAL]: null,
  [GLASS]: null,
  [ICE]: null,
  [SAND]: (w, x, y, i, id, random) => powderStep(w, x, y, i, id, random),
  [DIRT]: (w, x, y, i, id, random) => powderStep(w, x, y, i, id, random),
  [SALT]: (w, x, y, i, id, random) => powderStep(w, x, y, i, id, random),
  [SNOW]: (w, x, y, i, id, random) => powderStep(w, x, y, i, id, random),
  [COAL]: coalStep,
  [CHARCOAL]: charcoalStep,
  [ASH]: (w, x, y, i, id, random) => powderStep(w, x, y, i, id, random),
  [WATER]: liquidStep,
  [OIL]: oilStep,
  [LAVA]: lavaStep,
  [ACID]: acidStep,
  [STEAM]: steamStep,
  [SMOKE]: smokeStep,
  [GAS]: gasStepWithLife,
  [FIRE]: fireStep,
  [ELECTRICITY]: electricityStep,
  [HEAT]: heatStep,
  [COLD]: coldStep,
  [SEED]: seedStep,
  [PLANT]: plantStep,
  [FUNGUS]: fungusStep,
  [EXPLOSIVE]: explosiveStep,
  [VOID]: voidStep,
};

/** Temperature-driven phase changes, checked before a behavior runs. */
export const TRANSITIONS = {
  [WATER]: [
    { min: 100, chance: 0.08, to: STEAM, temp: 130 },
    { max: 0, chance: 0.035, to: ICE, temp: -6 },
  ],
  [ICE]: [
    { min: 0, chance: 0.05, to: WATER, temp: 6 },
    { min: 60, chance: 0.4, to: WATER, temp: 12 },
  ],
  [SNOW]: [
    { min: 0, chance: 0.07, to: WATER, temp: 4 },
    { min: 70, chance: 0.5, to: STEAM, temp: 112 },
  ],
  [STEAM]: [
    { max: 72, chance: 0.04, to: WATER, temp: 60 },
  ],
  [LAVA]: [
    { max: 600, chance: 0.015, to: STONE, temp: 160 },
  ],
  [SAND]: [
    { min: 900, chance: 0.06, to: GLASS, temp: 940 },
  ],
  [STONE]: [
    { min: 1500, chance: 0.02, to: LAVA, temp: 1400 },
  ],
  [GLASS]: [
    { min: 1500, chance: 0.03, to: LAVA, temp: 1400 },
  ],
  [METAL]: [
    { min: 1500, chance: 0.004, to: LAVA, temp: 1400 },
  ],
};

/** Materials that are removed by the eraser/void, exported for tests. */
export const ORGANIC_MATERIALS = Object.freeze([SEED, PLANT, FUNGUS, WOOD, DIRT, CHARCOAL, ASH]);

/** Kept for tooling/readability when tests inspect movement categories. */
export const MATERIAL_BEHAVIOR_NAMES = Object.freeze({
  [SAND]: 'powder',
  [DIRT]: 'powder',
  [SALT]: 'powder',
  [SNOW]: 'powder',
  [COAL]: 'powder',
  [CHARCOAL]: 'powder',
  [ASH]: 'powder',
  [WATER]: 'liquid',
  [OIL]: 'liquid',
  [LAVA]: 'liquid',
  [ACID]: 'liquid',
  [STEAM]: 'gas',
  [SMOKE]: 'gas',
  [GAS]: 'gas',
  [FIRE]: 'energy',
  [ELECTRICITY]: 'energy',
  [HEAT]: 'energy',
  [COLD]: 'energy',
  [VOID]: 'special',
  [WALL]: 'static',
  [STONE]: 'static',
  [WOOD]: 'static',
  [METAL]: 'static',
  [GLASS]: 'static',
  [ICE]: 'static',
  [SEED]: 'powder',
  [PLANT]: 'static',
  [FUNGUS]: 'static',
  [EXPLOSIVE]: 'powder',
});
