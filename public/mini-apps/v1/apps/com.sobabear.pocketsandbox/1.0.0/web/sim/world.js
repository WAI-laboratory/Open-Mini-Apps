/**
 * Pocket Sandbox — the cellular automaton.
 *
 * The grid is a set of typed arrays. One `step()` advances every occupied cell
 * once: reactions first, then phase changes, then the material's movement or
 * state behavior. Moving both cells marks them for the tick, so nothing is
 * simulated twice and the result is independent of scan direction.
 *
 * Everything that matters is deterministic for a given seed and input
 * sequence. Rendering never mutates the world.
 */

import {
  AMBIENT,
  ELECTRICITY,
  EMPTY,
  EXPLOSIVE,
  FIRE,
  GAS,
  GLASS,
  ICE,
  LAVA,
  MATERIALS,
  MATERIAL_COUNT,
  MAX_TEMP,
  MIN_TEMP,
  SAND,
  SMOKE,
  SNOW,
  STEAM,
  STONE,
  WALL,
  WATER,
  lifetimeFor,
} from './materials.js';
import { BEHAVIORS, TRANSITIONS } from './behaviors.js';
import { RULE_INDEX } from './reactions.js';
import { cellNoise, createRng } from './rng.js';

const CARDINAL_X = [0, -1, 1, 0];
const CARDINAL_Y = [-1, 0, 0, 1];
const EIGHT_X = [0, -1, 1, 0, -1, 1, -1, 1];
const EIGHT_Y = [-1, -1, -1, -1, 0, 0, 1, 1];
const MIN_SIZE = 8;
const MAX_SIZE = 512;

export const MAX_CELLS = 120_000;

export function clampTemperature(value) {
  if (!Number.isFinite(value)) return AMBIENT;
  if (value < MIN_TEMP) return MIN_TEMP;
  if (value > MAX_TEMP) return MAX_TEMP;
  return Math.round(value);
}

export function freshEvents() {
  return {
    glassMade: 0,
    evaporations: 0,
    condensations: 0,
    frozen: 0,
    melted: 0,
    ignitions: 0,
    explosions: 0,
    plantsGrown: 0,
    seedsSprouted: 0,
    corrosion: 0,
    fungusSpreads: 0,
    extinguished: 0,
    stoneMade: 0,
    voidDeletes: 0,
    electricArcs: 0,
    burnedOut: 0,
    sparks: 0,
  };
}

function assertSize(width, height) {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < MIN_SIZE || height < MIN_SIZE) {
    throw new RangeError(`A world must be at least ${MIN_SIZE} × ${MIN_SIZE} cells.`);
  }
  if (width > MAX_SIZE || height > MAX_SIZE) {
    throw new RangeError(`A world cannot be larger than ${MAX_SIZE} cells per side.`);
  }
  if (width * height > MAX_CELLS) {
    throw new RangeError(`A world cannot exceed ${MAX_CELLS} cells.`);
  }
}

/**
 * @param {{width: number, height: number, seed?: number, rngState?: number}} options
 */
export function createWorld({ width, height, seed = 1, rngState } = {}) {
  assertSize(width, height);
  const size = width * height;
  const rng = createRng(seed);
  if (rngState !== undefined) rng.restore(rngState);

  const world = {
    width,
    height,
    seed: seed >>> 0,
    tick: 0,
    epoch: 0,
    mat: new Uint8Array(size),
    temp: new Int16Array(size).fill(AMBIENT),
    life: new Uint8Array(size),
    charge: new Uint8Array(size),
    stamp: new Uint32Array(size),
    tint: new Uint8Array(size),
    searchMark: new Uint32Array(size),
    searchDepth: new Int32Array(size),
    searchStack: new Int32Array(size),
    searchToken: 0,
    events: freshEvents(),
    rng,
    destroyed: false,
  };

  for (let i = 0; i < size; i += 1) world.tint[i] = cellNoise(i, 7) & 15;

  world.index = (x, y) => y * world.width + x;
  world.inside = (x, y) => x >= 0 && x < world.width && y >= 0 && y < world.height;
  world.at = (x, y) => (world.inside(x, y) ? world.mat[y * world.width + x] : -1);

  world.setTemp = (i, value) => {
    world.temp[i] = clampTemperature(value);
  };

  world.addTemp = (i, delta) => {
    world.temp[i] = clampTemperature(world.temp[i] + delta);
  };

  world.addCharge = (i, amount) => {
    const next = world.charge[i] + amount;
    world.charge[i] = next > 255 ? 255 : next < 0 ? 0 : next;
  };

  /**
   * A contact with a conductor should feel like a circuit closing, not a
   * single spark crawling one cell per frame. Flood the connected conductor
   * network with declining charge so a long wire lights all at once.
   */
  world.energize = (start, strength = 255) => {
    if (!MATERIALS[world.mat[start]] || MATERIALS[world.mat[start]].electric <= 0) return 0;
    world.searchToken = (world.searchToken + 1) >>> 0 || 1;
    const token = world.searchToken;
    const stack = world.searchStack;
    const mark = world.searchMark;
    const depth = world.searchDepth;
    let head = 0;
    let tail = 1;
    stack[0] = start;
    mark[start] = token;
    depth[start] = 0;
    let count = 0;
    while (head < tail && count < 24_000) {
      const i = stack[head];
      head += 1;
      count += 1;
      const level = depth[i];
      const charge = Math.max(110, strength - level * 1.2);
      if (charge > world.charge[i]) world.charge[i] = Math.min(255, charge | 0);
      const x = i % world.width;
      for (let n = 0; n < 4; n += 1) {
        if (n === 0 && x === 0) continue;
        if (n === 1 && x === world.width - 1) continue;
        const j = n === 0 ? i - 1 : n === 1 ? i + 1 : n === 2 ? i - world.width : i + world.width;
        if (j < 0 || j >= world.mat.length) continue;
        if (mark[j] === token) continue;
        const material = MATERIALS[world.mat[j]];
        if (!material || material.electric <= 0) continue;
        mark[j] = token;
        depth[j] = level + 1;
        stack[tail] = j;
        tail += 1;
      }
    }
    return count;
  };

  world.set = (i, id, tempValue, lifeValue, chargeValue) => {
    const next = id >= 0 && id < MATERIAL_COUNT ? id : EMPTY;
    world.mat[i] = next;
    if (next === EMPTY) {
      world.temp[i] = AMBIENT;
      world.life[i] = 0;
      world.charge[i] = 0;
    } else {
      const material = MATERIALS[next];
      world.temp[i] = tempValue === undefined ? material.temp : clampTemperature(tempValue);
      world.life[i] = lifeValue === undefined ? lifetimeFor(next, rng) : lifeValue & 255;
      world.charge[i] = chargeValue === undefined ? 0 : Math.max(0, Math.min(255, chargeValue));
    }
    world.tint[i] = cellNoise(i, 7) & 15;
    world.stamp[i] = world.epoch;
  };

  world.place = (x, y, id, tempValue, lifeValue, chargeValue) => {
    if (!world.inside(x, y)) return false;
    world.set(y * world.width + x, id, tempValue, lifeValue, chargeValue);
    return true;
  };

  world.spawnIfEmpty = (x, y, id) => {
    if (!world.inside(x, y)) return false;
    const i = y * world.width + x;
    if (world.mat[i] !== EMPTY) return false;
    world.set(i, id);
    return true;
  };

  world.remove = (i) => {
    world.mat[i] = EMPTY;
    world.temp[i] = AMBIENT;
    world.life[i] = 0;
    world.charge[i] = 0;
    world.tint[i] = cellNoise(i, 7) & 15;
    world.stamp[i] = world.epoch;
  };

  world.swap = (a, b) => {
    const mat = world.mat[a];
    world.mat[a] = world.mat[b];
    world.mat[b] = mat;
    const temp = world.temp[a];
    world.temp[a] = world.temp[b];
    world.temp[b] = temp;
    const life = world.life[a];
    world.life[a] = world.life[b];
    world.life[b] = life;
    const charge = world.charge[a];
    world.charge[a] = world.charge[b];
    world.charge[b] = charge;
    const tint = world.tint[a];
    world.tint[a] = world.tint[b];
    world.tint[b] = tint;
    world.stamp[a] = world.epoch;
    world.stamp[b] = world.epoch;
  };

  world.record = (name, amount = 1) => {
    if (world.events[name] === undefined) world.events[name] = 0;
    world.events[name] += amount;
  };

  world.ignite = (i) => {
    const id = world.mat[i];
    const material = MATERIALS[id];
    if (!material || !material.burnLife || world.life[i] > 0) return false;
    const span = material.burnLife;
    world.life[i] = span[0] + Math.floor(rng() * (span[1] - span[0] + 1));
    world.temp[i] = clampTemperature(Math.max(world.temp[i], material.ignition + 70));
    world.record('ignitions');
    world.stamp[i] = world.epoch;
    return true;
  };

  world.explode = (cx, cy, radius) => {
    const r = Math.max(1, Math.min(8, Math.round(radius || 2)));
    world.record('explosions');

    // Pressure first: push mobile material outward, then fill the blast with
    // fire and smoke. Stone and metal survive; most other solids break.
    for (let dy = -r; dy <= r; dy += 1) {
      const y = cy + dy;
      if (y < 0 || y >= world.height) continue;
      for (let dx = -r; dx <= r; dx += 1) {
        const x = cx + dx;
        if (x < 0 || x >= world.width) continue;
        const distance = Math.sqrt(dx * dx + dy * dy);
        if (distance > r + 0.35) continue;
        const i = y * world.width + x;
        const id = world.mat[i];
        if (id === EMPTY || id === WALL || id === STONE || id === GLASS) continue;
        const material = MATERIALS[id];
        if (material.burnLife && rng() < 0.72) {
          world.ignite(i);
          continue;
        }
        if (id === WATER) {
          if (rng() < 0.26) {
            world.set(i, STEAM);
            world.setTemp(i, 160);
            world.record('evaporations');
          }
          continue;
        }
        if (id === ICE || id === SNOW) {
          if (rng() < 0.5) world.set(i, WATER, 8);
          continue;
        }
        if (id === LAVA) continue;
        if (material.state === 'solid') {
          if (rng() < 0.55) world.remove(i);
          continue;
        }
        // Movers get shoved one radius outward where possible.
        const tx = cx + dx * 2;
        const ty = cy + dy * 2;
        if (world.inside(tx, ty)) {
          const j = ty * world.width + tx;
          const target = world.mat[j];
          if (target === EMPTY) {
            world.swap(i, j);
            world.stamp[j] = world.epoch;
          } else if (rng() < 0.4) {
            world.remove(i);
          }
        }
      }
    }

    for (let dy = -r; dy <= r; dy += 1) {
      const y = cy + dy;
      if (y < 0 || y >= world.height) continue;
      for (let dx = -r; dx <= r; dx += 1) {
        const x = cx + dx;
        if (x < 0 || x >= world.width) continue;
        const distance = Math.sqrt(dx * dx + dy * dy);
        if (distance > r) continue;
        const i = y * world.width + x;
        if (world.mat[i] === WALL) continue;
        if (distance <= r * 0.55 || rng() < 0.42) {
          world.set(i, rng() < 0.7 ? FIRE : SMOKE);
          world.setTemp(i, 420 + Math.floor(rng() * 260));
        } else if (world.mat[i] === EMPTY && rng() < 0.46) {
          world.set(i, SMOKE);
        }
        world.stamp[i] = world.epoch;
      }
    }
    return true;
  };

  world.diffuseHeat = () => {
    const size = world.width * world.height;
    const samples = Math.min(size, Math.max(900, Math.floor(size * 0.34)));
    for (let s = 0; s < samples; s += 1) {
      const i = (rng() * size) | 0;
      const id = world.mat[i];
      if (id === EMPTY) continue;
      const x = i % world.width;
      const y = (i / world.width) | 0;
      const dir = (rng() * 4) | 0;
      const nx = x + CARDINAL_X[dir];
      const ny = y + CARDINAL_Y[dir];
      if (nx < 0 || nx >= world.width || ny < 0 || ny >= world.height) continue;
      const j = ny * world.width + nx;
      if (world.mat[j] === EMPTY) {
        // A little heat leaks into air so fire warms the space above it.
        const diff = AMBIENT - world.temp[i];
        if (diff > 20 || diff < -20) world.addTemp(i, diff * 0.006);
        continue;
      }
      const diff = world.temp[j] - world.temp[i];
      if (diff > 1 || diff < -1) {
        const conductivity = (MATERIALS[id].heat + MATERIALS[world.mat[j]].heat) * 0.5;
        const exchange = diff * (0.012 + conductivity * 0.11);
        world.addTemp(i, exchange);
        world.addTemp(j, -exchange);
      }
      const pull = (AMBIENT - world.temp[i]) * 0.0016;
      if (pull > 0.4 || pull < -0.4) world.addTemp(i, pull);
    }
  };

  world.propagateCharge = () => {
    const size = world.width * world.height;
    for (let i = 0; i < size; i += 1) {
      let amount = world.charge[i];
      if (amount === 0) continue;
      amount = Math.max(0, amount - 1 - ((rng() * 3) | 0));
      world.charge[i] = amount;
      if (amount === 0) continue;

      const x = i % world.width;
      const y = (i / world.width) | 0;
      const dir = (rng() * 4) | 0;
      const nx = x + CARDINAL_X[dir];
      const ny = y + CARDINAL_Y[dir];
      if (nx >= 0 && nx < world.width && ny >= 0 && ny < world.height) {
        const j = ny * world.width + nx;
        const material = MATERIALS[world.mat[j]];
        if (material && material.electric > 0) {
          const next = amount - 15 + Math.floor(rng() * 12);
          if (next > world.charge[j]) world.charge[j] = Math.max(0, Math.min(255, next));
          world.record('electricArcs');
        }
      }

      if (amount > 135 && rng() < 0.026) {
        const d = (rng() * 8) | 0;
        const ex = x + EIGHT_X[d];
        const ey = y + EIGHT_Y[d];
        if (ex >= 0 && ex < world.width && ey >= 0 && ey < world.height) {
          const j = ey * world.width + ex;
          const id = world.mat[j];
          const material = MATERIALS[id];
          if (id === GAS || id === EXPLOSIVE) {
            world.explode(ex, ey, 2 + Math.floor(rng() * 2));
          } else if (material && material.burnLife && world.life[j] === 0) {
            world.ignite(j);
          } else if (id === WATER) {
            world.addTemp(j, 14);
          } else if (id === EMPTY && amount > 210 && rng() < 0.09) {
            world.set(j, ELECTRICITY, 30, 3 + Math.floor(rng() * 7));
            world.record('sparks');
          }
        }
      }
    }
  };

  world.checkReactions = (x, y, i, id) => {
    const offset = id * MATERIAL_COUNT;
    const start = (rng() * 4) | 0;
    for (let n = 0; n < 4; n += 1) {
      const d = (start + n) & 3;
      const nx = x + CARDINAL_X[d];
      const ny = y + CARDINAL_Y[d];
      if (nx < 0 || nx >= world.width || ny < 0 || ny >= world.height) continue;
      const j = ny * world.width + nx;
      const other = world.mat[j];
      if (other === EMPTY) continue;
      const list = RULE_INDEX[offset + other];
      if (!list) continue;
      for (let k = 0; k < list.length; k += 1) {
        const entry = list[k];
        if (entry.chance < 1 && rng() >= entry.chance) continue;
        if (entry.apply(world, x, y, i, nx, ny, j, rng)) {
          world.stamp[i] = world.epoch;
          world.stamp[j] = world.epoch;
          return true;
        }
      }
    }
    return false;
  };

  world.applyTransition = (i, id) => {
    const list = TRANSITIONS[id];
    if (!list) return false;
    const temp = world.temp[i];
    for (let k = 0; k < list.length; k += 1) {
      const entry = list[k];
      if (entry.min !== undefined && temp < entry.min) continue;
      if (entry.max !== undefined && temp > entry.max) continue;
      if (rng() >= entry.chance) continue;
      world.set(i, entry.to, entry.temp);
      if (id === WATER && entry.to === STEAM) world.record('evaporations');
      else if (id === STEAM && entry.to === WATER) world.record('condensations');
      else if (id === SAND && entry.to === GLASS) world.record('glassMade');
      else if ((id === ICE || id === SNOW) && entry.to === WATER) world.record('melted');
      world.stamp[i] = world.epoch;
      return true;
    }
    return false;
  };

  world.step = () => {
    if (world.destroyed) return world;
    world.tick += 1;
    world.epoch += 1;
    world.propagateCharge();
    world.diffuseHeat();

    const W = world.width;
    const leftToRight = (world.tick & 1) === 0;
    for (let y = world.height - 1; y >= 0; y -= 1) {
      const row = y * W;
      for (let k = 0; k < W; k += 1) {
        const x = leftToRight ? k : W - 1 - k;
        const i = row + x;
        if (world.stamp[i] === world.epoch) continue;
        const id = world.mat[i];
        if (id === EMPTY) continue;

        const material = MATERIALS[id];
        if (material.flammable && world.life[i] === 0 && world.temp[i] >= material.ignition && rng() < 0.09) {
          if (material.burnLife) {
            world.ignite(i);
            continue;
          }
          if (id === GAS || id === EXPLOSIVE) {
            world.explode(x, y, 2 + Math.floor(rng() * 2));
            continue;
          }
        }

        if (world.checkReactions(x, y, i, id)) continue;
        if (world.applyTransition(i, id)) continue;

        const behavior = BEHAVIORS[id];
        if (behavior) {
          const changed = behavior(world, x, y, i, id, rng);
          if (changed) world.stamp[i] = world.epoch;
        }
      }
    }
    return world;
  };

  world.stepMany = (count = 1) => {
    const steps = Math.max(0, Math.floor(count));
    for (let n = 0; n < steps; n += 1) world.step();
    return world;
  };

  world.counts = () => {
    const counts = new Uint32Array(MATERIAL_COUNT);
    for (let i = 0; i < world.mat.length; i += 1) counts[world.mat[i]] += 1;
    return counts;
  };

  world.occupied = () => {
    let total = 0;
    for (let i = 0; i < world.mat.length; i += 1) if (world.mat[i] !== EMPTY) total += 1;
    return total;
  };

  world.snapshot = () => ({
    mat: world.mat.slice(),
    temp: world.temp.slice(),
    life: world.life.slice(),
    charge: world.charge.slice(),
  });

  world.restore = (snapshot) => {
    if (!snapshot || !snapshot.mat || snapshot.mat.length !== world.mat.length) return false;
    world.mat.set(snapshot.mat);
    world.temp.set(snapshot.temp);
    world.life.set(snapshot.life);
    world.charge.set(snapshot.charge);
    world.epoch += 1;
    return true;
  };

  world.clear = () => {
    world.mat.fill(EMPTY);
    world.temp.fill(AMBIENT);
    world.life.fill(0);
    world.charge.fill(0);
    world.events = freshEvents();
    world.epoch += 1;
    world.stamp.fill(0);
  };

  /**
   * Preserve the drawing when the stage changes shape. The old world is scaled
   * uniformly to fit, centered, with empty margins instead of a stretched map.
   */
  world.resize = (nextWidth, nextHeight) => {
    assertSize(nextWidth, nextHeight);
    if (nextWidth === world.width && nextHeight === world.height) return false;
    const old = {
      width: world.width,
      height: world.height,
      mat: world.mat,
      temp: world.temp,
      life: world.life,
      charge: world.charge,
    };
    const size = nextWidth * nextHeight;
    const mat = new Uint8Array(size);
    const temp = new Int16Array(size).fill(AMBIENT);
    const life = new Uint8Array(size);
    const charge = new Uint8Array(size);
    const tint = new Uint8Array(size);
    for (let i = 0; i < size; i += 1) tint[i] = cellNoise(i, 7) & 15;

    const scale = Math.min(nextWidth / old.width, nextHeight / old.height);
    const innerWidth = Math.max(1, Math.min(nextWidth, Math.round(old.width * scale)));
    const innerHeight = Math.max(1, Math.min(nextHeight, Math.round(old.height * scale)));
    const ox = Math.floor((nextWidth - innerWidth) / 2);
    const oy = Math.floor((nextHeight - innerHeight) / 2);

    for (let y = 0; y < innerHeight; y += 1) {
      const sy = Math.min(old.height - 1, Math.floor((y * old.height) / innerHeight));
      for (let x = 0; x < innerWidth; x += 1) {
        const sx = Math.min(old.width - 1, Math.floor((x * old.width) / innerWidth));
        const from = sy * old.width + sx;
        const to = (y + oy) * nextWidth + (x + ox);
        mat[to] = old.mat[from];
        temp[to] = old.temp[from];
        life[to] = old.life[from];
        charge[to] = old.charge[from];
      }
    }

    world.width = nextWidth;
    world.height = nextHeight;
    world.mat = mat;
    world.temp = temp;
    world.life = life;
    world.charge = charge;
    world.tint = tint;
    world.stamp = new Uint32Array(size);
    world.searchMark = new Uint32Array(size);
    world.searchDepth = new Int32Array(size);
    world.searchStack = new Int32Array(size);
    world.searchToken = 0;
    world.epoch = 0;
    return true;
  };

  world.destroy = () => {
    world.destroyed = true;
  };

  return world;
}
