/**
 * Pocket Sandbox — starter worlds.
 *
 * Every scene is built from the same public material ids, so a loaded
 * experiment is a perfectly normal sandbox afterward. Coordinates are
 * normalized to the world size, which keeps the scenes usable in portrait,
 * landscape and the tiny preview canvases in the experiment picker.
 */

import {
  ASH,
  CHARCOAL,
  COAL,
  COLD,
  DIRT,
  ELECTRICITY,
  EMPTY,
  FIRE,
  FUNGUS,
  GLASS,
  HEAT,
  ICE,
  LAVA,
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
  WALL,
  WATER,
  WOOD,
} from './materials.js';
import { createRng } from './rng.js';
import { seedForName } from './materials.js';
import { createWorld as createWorldForPreview } from './world.js';

export const EXPERIMENTS = Object.freeze([
  { id: 'volcano', titleKey: 'exp.volcano.title', descKey: 'exp.volcano.desc', accent: '#ff8a4c' },
  { id: 'forest', titleKey: 'exp.forest.title', descKey: 'exp.forest.desc', accent: '#68d391' },
  { id: 'underwater-volcano', titleKey: 'exp.underwater.title', descKey: 'exp.underwater.desc', accent: '#58c7ff' },
  { id: 'rain-cycle', titleKey: 'exp.rain.title', descKey: 'exp.rain.desc', accent: '#8bd7ff' },
  { id: 'forest-fire', titleKey: 'exp.forestFire.title', descKey: 'exp.forestFire.desc', accent: '#ff9b55' },
  { id: 'circuit', titleKey: 'exp.circuit.title', descKey: 'exp.circuit.desc', accent: '#7ce7ff' },
  { id: 'oil-water', titleKey: 'exp.oilWater.title', descKey: 'exp.oilWater.desc', accent: '#e9b36b' },
  { id: 'cave', titleKey: 'exp.cave.title', descKey: 'exp.cave.desc', accent: '#b28bff' },
]);

/** Hidden builders used by challenges and the first-run welcome world. */
export const SCENE_IDS = Object.freeze([
  ...EXPERIMENTS.map((entry) => entry.id),
  'welcome',
  'glass-kiln',
  'greenhouse',
  'village-lava',
  'rain-trial',
  'circuit-trial',
]);

const X = (world, value) => Math.max(0, Math.min(world.width - 1, Math.round(value * (world.width - 1))));
const Y = (world, value) => Math.max(0, Math.min(world.height - 1, Math.round(value * (world.height - 1))));

function rect(world, x0, y0, x1, y1, id, random, chance = 1) {
  const ax = X(world, Math.min(x0, x1));
  const bx = X(world, Math.max(x0, x1));
  const ay = Y(world, Math.min(y0, y1));
  const by = Y(world, Math.max(y0, y1));
  for (let y = ay; y <= by; y += 1) {
    for (let x = ax; x <= bx; x += 1) {
      if (chance < 1 && random && random() >= chance) continue;
      if (id === EMPTY) world.remove(y * world.width + x);
      else world.place(x, y, id);
    }
  }
}

function ellipse(world, cx, cy, rx, ry, id, random, chance = 1) {
  const centerX = X(world, cx);
  const centerY = Y(world, cy);
  const radiusX = Math.max(1, Math.round(rx * world.width));
  const radiusY = Math.max(1, Math.round(ry * world.height));
  for (let y = centerY - radiusY; y <= centerY + radiusY; y += 1) {
    if (y < 0 || y >= world.height) continue;
    for (let x = centerX - radiusX; x <= centerX + radiusX; x += 1) {
      if (x < 0 || x >= world.width) continue;
      const dx = (x - centerX) / radiusX;
      const dy = (y - centerY) / radiusY;
      if (dx * dx + dy * dy > 1) continue;
      if (chance < 1 && random && random() >= chance) continue;
      if (id === EMPTY) world.remove(y * world.width + x);
      else world.place(x, y, id);
    }
  }
}

function line(world, x0, y0, x1, y1, id, width = 1) {
  const ax = X(world, x0);
  const ay = Y(world, y0);
  const bx = X(world, x1);
  const by = Y(world, y1);
  const steps = Math.max(Math.abs(bx - ax), Math.abs(by - ay), 1);
  for (let step = 0; step <= steps; step += 1) {
    const t = step / steps;
    const x = Math.round(ax + (bx - ax) * t);
    const y = Math.round(ay + (by - ay) * t);
    const radius = Math.max(0, Math.floor(width / 2));
    for (let oy = -radius; oy <= radius; oy += 1) {
      for (let ox = -radius; ox <= radius; ox += 1) {
        if (!world.inside(x + ox, y + oy)) continue;
        if (id === EMPTY) world.remove((y + oy) * world.width + x + ox);
        else world.place(x + ox, y + oy, id);
      }
    }
  }
}

function tree(world, x, baseY, height, size, random) {
  const trunkWidth = Math.max(1, Math.round(world.width * 0.009));
  const topY = baseY - height;
  rect(world, x - trunkWidth / (world.width - 1), topY, x + trunkWidth / (world.width - 1), baseY, WOOD, random);
  ellipse(world, x, topY, size, size * 0.72, PLANT, random, 0.98);
  ellipse(world, x - size * 0.7, topY + size * 0.35, size * 0.7, size * 0.5, PLANT, random, 0.9);
  ellipse(world, x + size * 0.65, topY + size * 0.4, size * 0.65, size * 0.48, PLANT, random, 0.9);
}

function mushrooms(world, x, y, random) {
  ellipse(world, x, y, 0.024, 0.014, FUNGUS, random, 0.9);
  ellipse(world, x + 0.025, y + 0.014, 0.018, 0.01, FUNGUS, random, 0.8);
}

function prepare(world, id) {
  world.clear();
  world.tick = 0;
  world.seed = seedForName(id);
  world.rng.restore(world.seed);
  const random = createRng(seedForName(`${id}:layout`));
  return random;
}

// ---------------------------------------------------------------------------
// Required experiments
// ---------------------------------------------------------------------------

function volcano(world, random) {
  rect(world, 0, 0.84, 1, 1, STONE, null);
  rect(world, 0, 0.78, 1, 0.86, DIRT, random, 0.55);
  const peakY = Y(world, 0.24);
  const baseY = Y(world, 0.84);
  for (let y = peakY; y <= baseY; y += 1) {
    const t = (y - peakY) / Math.max(1, baseY - peakY);
    const half = 0.36 * t;
    const yn = y / Math.max(1, world.height - 1);
    rect(world, 0.5 - half, yn, 0.5 + half, yn, STONE, null);
  }
  ellipse(world, 0.5, 0.81, 0.16, 0.05, LAVA, null);
  line(world, 0.5, 0.34, 0.5, 0.8, LAVA, 1);
  line(world, 0.5, 0.42, 0.68, 0.78, LAVA, 1);
  line(world, 0.48, 0.54, 0.3, 0.83, LAVA, 1);
  ellipse(world, 0.5, 0.23, 0.05, 0.02, SNOW, random, 0.85);
  for (let i = 0; i < 4; i += 1) {
    tree(world, 0.13 + i * 0.055, 0.82, 0.11 + random() * 0.06, 0.045, random);
  }
  for (let i = 0; i < 3; i += 1) {
    tree(world, 0.79 + i * 0.06, 0.82, 0.1 + random() * 0.05, 0.04, random);
  }
  for (let i = 0; i < 18; i += 1) {
    world.spawnIfEmpty(X(world, 0.47 + random() * 0.08), Y(world, 0.18 + random() * 0.08), random() < 0.55 ? SMOKE : STEAM);
  }
  rect(world, 0.68, 0.78, 0.9, 0.84, ASH, random, 0.5);
}

function forest(world, random) {
  rect(world, 0, 0.76, 1, 1, DIRT, null);
  rect(world, 0, 0.9, 1, 1, STONE, null);
  rect(world, 0, 0.755, 1, 0.765, PLANT, random, 0.6);
  ellipse(world, 0.2, 0.85, 0.11, 0.075, WATER, null);
  ellipse(world, 0.2, 0.9, 0.08, 0.04, STONE, null);
  for (let i = 0; i < 6; i += 1) {
    tree(world, 0.42 + i * 0.085, 0.76, 0.16 + random() * 0.09, 0.075 + random() * 0.02, random);
  }
  rect(world, 0.56, 0.76, 0.74, 0.765, WOOD, null);
  mushrooms(world, 0.63, 0.745, random);
  for (let i = 0; i < 14; i += 1) {
    world.spawnIfEmpty(X(world, 0.3 + random() * 0.55), Y(world, 0.745 + random() * 0.02), SEED);
  }
  for (let i = 0; i < 10; i += 1) {
    world.spawnIfEmpty(X(world, 0.05 + random() * 0.25), Y(world, 0.72 + random() * 0.02), random() < 0.5 ? PLANT : SEED);
  }
}

function underwaterVolcano(world, random) {
  rect(world, 0, 0.2, 1, 1, WATER, null);
  rect(world, 0, 0.8, 1, 1, STONE, null);
  const peakY = Y(world, 0.58);
  const baseY = Y(world, 0.82);
  for (let y = peakY; y <= baseY; y += 1) {
    const t = (y - peakY) / Math.max(1, baseY - peakY);
    const half = 0.27 * t;
    const yn = y / Math.max(1, world.height - 1);
    rect(world, 0.5 - half, yn, 0.5 + half, yn, STONE, null);
  }
  ellipse(world, 0.5, 0.86, 0.12, 0.05, LAVA, null);
  line(world, 0.5, 0.6, 0.5, 0.86, LAVA, 1);
  rect(world, 0.08, 0.78, 0.28, 0.84, STONE, null);
  rect(world, 0.68, 0.76, 0.92, 0.82, DIRT, random, 0.7);
  for (let i = 0; i < 28; i += 1) {
    world.spawnIfEmpty(X(world, 0.38 + random() * 0.25), Y(world, 0.34 + random() * 0.28), STEAM);
  }
  for (let i = 0; i < 5; i += 1) {
    tree(world, 0.72 + i * 0.035, 0.76, 0.035 + random() * 0.025, 0.025, random);
  }
}

function rainCycle(world, random) {
  rect(world, 0, 0.7, 1, 1, WATER, null);
  rect(world, 0, 0.93, 1, 1, STONE, null);
  rect(world, 0, 0.7, 1, 0.72, DIRT, random, 0.8);
  rect(world, 0.36, 0.96, 0.64, 0.99, HEAT, null);
  ellipse(world, 0.22, 0.68, 0.11, 0.04, STONE, null);
  ellipse(world, 0.8, 0.68, 0.1, 0.04, DIRT, random, 0.7);
  for (let i = 0; i < 4; i += 1) {
    tree(world, 0.72 + i * 0.05, 0.69, 0.05 + random() * 0.04, 0.03, random);
  }
  for (let i = 0; i < 22; i += 1) {
    world.spawnIfEmpty(X(world, 0.26 + random() * 0.48), Y(world, 0.14 + random() * 0.22), random() < 0.6 ? COLD : STEAM);
  }
  for (let i = 0; i < 7; i += 1) {
    world.spawnIfEmpty(X(world, 0.12 + random() * 0.75), Y(world, 0.05 + random() * 0.06), COLD);
  }
}

function forestFire(world, random) {
  rect(world, 0, 0.74, 1, 1, DIRT, null);
  rect(world, 0, 0.9, 1, 1, STONE, null);
  rect(world, 0, 0.735, 1, 0.745, PLANT, random, 0.6);
  ellipse(world, 0.86, 0.84, 0.075, 0.05, WATER, null);
  for (let i = 0; i < 9; i += 1) {
    tree(world, 0.1 + i * 0.088, 0.74, 0.15 + random() * 0.1, 0.068 + random() * 0.022, random);
  }
  rect(world, 0.46, 0.74, 0.63, 0.755, WOOD, null);
  // A visible burning edge on the left: some canopy is already alight, some
  // has collapsed to charcoal, and a smoke column leans over the trees.
  const left = X(world, 0.08);
  const right = X(world, 0.38);
  const top = Y(world, 0.46);
  const bottom = Y(world, 0.75);
  for (let y = top; y <= bottom; y += 1) {
    for (let x = left; x <= right; x += 1) {
      const id = world.mat[y * world.width + x];
      if (id !== PLANT && id !== WOOD) continue;
      const roll = random();
      if (roll < 0.16) world.set(y * world.width + x, FIRE, 620, 24 + Math.floor(random() * 30));
      else if (roll < 0.22) world.set(y * world.width + x, CHARCOAL);
      else if (roll < 0.26) world.set(y * world.width + x, ASH);
    }
  }
  for (let i = 0; i < 18; i += 1) {
    world.spawnIfEmpty(X(world, 0.12 + random() * 0.28), Y(world, 0.5 + random() * 0.2), random() < 0.5 ? FIRE : SMOKE);
  }
  for (let i = 0; i < 20; i += 1) {
    world.spawnIfEmpty(X(world, 0.08 + random() * 0.36), Y(world, 0.35 + random() * 0.2), SMOKE);
  }
  mushrooms(world, 0.52, 0.725, random);
}

function circuit(world, random, options = {}) {
  rect(world, 0, 0.86, 1, 1, WALL, null);
  // Two pads with a deliberate gap in the middle.
  rect(world, 0.1, 0.45, 0.26, 0.55, METAL, null);
  rect(world, 0.74, 0.45, 0.9, 0.55, METAL, null);
  rect(world, 0.26, 0.48, 0.45, 0.52, METAL, null);
  rect(world, 0.55, 0.48, 0.74, 0.52, METAL, null);
  // A shallow water reservoir under the break invites a liquid bridge.
  rect(world, 0.42, 0.63, 0.58, 0.69, WATER, null);
  rect(world, 0.4, 0.68, 0.6, 0.71, GLASS, null);
  for (let i = 0; i < 4; i += 1) {
    world.spawnIfEmpty(X(world, 0.12 + random() * 0.12), Y(world, 0.43), COLD);
  }
  if (!options.empty) {
    for (let i = 0; i < 5; i += 1) {
      world.spawnIfEmpty(X(world, 0.13 + random() * 0.08), Y(world, 0.47 + random() * 0.04), ELECTRICITY);
    }
  }
  rect(world, 0.1, 0.56, 0.26, 0.58, STONE, null);
  rect(world, 0.74, 0.56, 0.9, 0.58, STONE, null);
}

function oilWater(world, random) {
  rect(world, 0.1, 0.9, 0.9, 0.94, STONE, null);
  rect(world, 0.1, 0.3, 0.13, 0.94, STONE, null);
  rect(world, 0.87, 0.3, 0.9, 0.94, STONE, null);
  rect(world, 0.13, 0.61, 0.87, 0.88, WATER, null);
  rect(world, 0.13, 0.36, 0.87, 0.61, OIL, null);
  rect(world, 0.1, 0.89, 0.9, 0.92, SALT, random, 0.5);
  for (let i = 0; i < 14; i += 1) {
    const x = X(world, 0.2 + random() * 0.6);
    const y = Y(world, 0.64 + random() * 0.18);
    if (world.at(x, y) === OIL || world.at(x, y) === WATER) {
      world.spawnIfEmpty(x, y, random() < 0.5 ? WATER : OIL);
    }
  }
  for (let i = 0; i < 5; i += 1) {
    world.spawnIfEmpty(X(world, 0.2 + random() * 0.6), Y(world, 0.62 + random() * 0.16), STEAM);
  }
  rect(world, 0.72, 0.33, 0.86, 0.34, GLASS, null);
}

function cave(world, random) {
  rect(world, 0, 0.3, 1, 1, STONE, null);
  rect(world, 0, 0.9, 1, 1, WALL, null);
  // Three connected chambers.
  ellipse(world, 0.3, 0.7, 0.14, 0.13, EMPTY, null);
  ellipse(world, 0.65, 0.54, 0.16, 0.1, EMPTY, null);
  ellipse(world, 0.58, 0.85, 0.2, 0.07, EMPTY, null);
  line(world, 0.36, 0.68, 0.56, 0.56, EMPTY, 3);
  line(world, 0.62, 0.62, 0.6, 0.8, EMPTY, 2);
  // A narrow shaft brings a little light and rain into the first room.
  line(world, 0.18, 0.3, 0.18, 0.62, EMPTY, 2);
  // Floors, water, minerals, life.
  ellipse(world, 0.3, 0.82, 0.12, 0.03, DIRT, null);
  ellipse(world, 0.26, 0.78, 0.06, 0.02, WATER, null);
  ellipse(world, 0.58, 0.91, 0.17, 0.025, LAVA, null);
  ellipse(world, 0.65, 0.59, 0.13, 0.025, DIRT, null);
  for (let i = 0; i < 16; i += 1) {
    const x = X(world, 0.16 + random() * 0.26);
    const y = Y(world, 0.63 + random() * 0.15);
    const id = random();
    world.spawnIfEmpty(x, y, id < 0.4 ? SEED : id < 0.7 ? COAL : id < 0.85 ? FUNGUS : SALT);
  }
  for (let i = 0; i < 5; i += 1) {
    tree(world, 0.24 + i * 0.03, 0.77, 0.04 + random() * 0.03, 0.02, random);
  }
  for (let i = 0; i < 8; i += 1) {
    world.spawnIfEmpty(X(world, 0.55 + random() * 0.22), Y(world, 0.56 + random() * 0.04), FUNGUS);
  }
  for (let i = 0; i < 10; i += 1) {
    world.spawnIfEmpty(X(world, 0.15 + random() * 0.75), Y(world, 0.85 + random() * 0.06), COAL);
  }
}

// ---------------------------------------------------------------------------
// Hidden challenge / welcome scenes
// ---------------------------------------------------------------------------

function welcome(world, random) {
  rect(world, 0, 0.78, 1, 1, DIRT, null);
  rect(world, 0, 0.9, 1, 1, STONE, null);
  ellipse(world, 0.2, 0.79, 0.12, 0.055, SAND, random, 0.96);
  ellipse(world, 0.73, 0.83, 0.13, 0.07, WATER, null);
  ellipse(world, 0.73, 0.9, 0.09, 0.03, STONE, null);
  tree(world, 0.43, 0.78, 0.17, 0.075, random);
  tree(world, 0.56, 0.78, 0.12, 0.06, random);
  mushrooms(world, 0.49, 0.765, random);
  // A tiny lava basin with a stone rim.
  ellipse(world, 0.12, 0.8, 0.075, 0.04, STONE, null);
  ellipse(world, 0.12, 0.79, 0.045, 0.024, LAVA, null);
  for (let i = 0; i < 5; i += 1) {
    world.spawnIfEmpty(X(world, 0.1 + random() * 0.05), Y(world, 0.73 + random() * 0.04), random() < 0.6 ? SMOKE : STEAM);
  }
  // Metal and ice are parked as invitations to experiment.
  rect(world, 0.82, 0.76, 0.9, 0.78, METAL, null);
  rect(world, 0.84, 0.715, 0.88, 0.75, ICE, null);
  for (let i = 0; i < 10; i += 1) {
    world.spawnIfEmpty(X(world, 0.28 + random() * 0.3), Y(world, 0.755 + random() * 0.02), random() < 0.5 ? SEED : PLANT);
  }
  for (let i = 0; i < 4; i += 1) {
    world.spawnIfEmpty(X(world, 0.4 + random() * 0.35), Y(world, 0.06 + random() * 0.04), COLD);
  }
}

function glassKiln(world, random) {
  rect(world, 0, 0.82, 1, 1, STONE, null);
  ellipse(world, 0.5, 0.72, 0.28, 0.12, SAND, null);
  rect(world, 0.12, 0.5, 0.15, 0.82, WALL, null);
  rect(world, 0.85, 0.5, 0.88, 0.82, WALL, null);
  for (let i = 0; i < 12; i += 1) {
    world.spawnIfEmpty(X(world, 0.2 + random() * 0.6), Y(world, 0.62 + random() * 0.16), SAND);
  }
}

function greenhouse(world, random) {
  rect(world, 0, 0.72, 1, 0.8, DIRT, null);
  rect(world, 0, 0.8, 1, 0.84, WATER, null);
  rect(world, 0, 0.84, 1, 1, STONE, null);
  // Surface pools give newly rooted plants water inside their reach.
  for (let i = 0; i < 5; i += 1) {
    ellipse(world, 0.12 + i * 0.19, 0.716, 0.025, 0.008, WATER, null, 0.75);
  }
  for (let i = 0; i < 12; i += 1) {
    ellipse(world, 0.09 + i * 0.075, 0.708, 0.011, 0.005, SEED, null);
  }
  for (let i = 0; i < 6; i += 1) {
    world.spawnIfEmpty(X(world, 0.1 + random() * 0.8), Y(world, 0.7), SEED);
  }
}

function villageLava(world, random) {
  rect(world, 0, 0.82, 1, 1, STONE, null);
  rect(world, 0, 0.78, 1, 0.84, DIRT, random, 0.85);
  // A shelf of lava that starts spilling off its lip.
  rect(world, 0.08, 0.18, 0.55, 0.22, STONE, null);
  rect(world, 0.1, 0.13, 0.52, 0.18, LAVA, null);
  rect(world, 0.08, 0.22, 0.1, 0.82, STONE, null);
  line(world, 0.53, 0.2, 0.6, 0.5, LAVA, 2);
  // Village huts.
  const hut = (x, w, h) => {
    rect(world, x, 0.78 - h, x + w, 0.78, WOOD, null);
    ellipse(world, x + w / 2, 0.78 - h, w * 0.7, h * 0.35, PLANT, random, 0.9);
  };
  hut(0.61, 0.08, 0.12);
  hut(0.73, 0.075, 0.1);
  hut(0.82, 0.09, 0.14);
  rect(world, 0.58, 0.74, 0.92, 0.76, PLANT, random, 0.6);
  ellipse(world, 0.52, 0.8, 0.04, 0.02, WATER, null);
  for (let i = 0; i < 10; i += 1) {
    world.spawnIfEmpty(X(world, 0.82 + random() * 0.12), Y(world, 0.66 + random() * 0.08), random() < 0.5 ? SEED : PLANT);
  }
}

function rainTrial(world, random) {
  rect(world, 0, 0.74, 1, 0.94, WATER, null);
  rect(world, 0, 0.94, 1, 1, STONE, null);
  rect(world, 0.1, 0.72, 0.22, 0.76, DIRT, random, 0.8);
  tree(world, 0.14, 0.73, 0.06, 0.03, random);
  // The trial starts calm: the player has to add the heat and the cold.
}

function circuitTrial(world, random) {
  circuit(world, random, { empty: true });
}

const BUILDERS = {
  volcano,
  forest,
  'underwater-volcano': underwaterVolcano,
  'rain-cycle': rainCycle,
  'forest-fire': forestFire,
  circuit,
  'oil-water': oilWater,
  cave,
  welcome,
  'glass-kiln': glassKiln,
  greenhouse,
  'village-lava': villageLava,
  'rain-trial': rainTrial,
  'circuit-trial': circuitTrial,
};

export function applyExperiment(world, id) {
  const builder = BUILDERS[id];
  if (!builder) throw new Error(`Unknown experiment: ${id}`);
  const random = prepare(world, id);
  builder(world, random);
  return world;
}

/** Build a standalone world, used by tests and preview thumbnails. */
export function buildExperiment(id, { width = 96, height = 64, seed } = {}) {
  const world = createWorldForPreview({ width, height, seed: seed || seedForName(id) });
  return applyExperiment(world, id);
}
