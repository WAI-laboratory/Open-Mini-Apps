/**
 * Pocket Sandbox — contact reactions.
 *
 * Every rule is a small module: pair, probability and a function that receives
 * both cells. The simulation checks only the pairs that are actually adjacent,
 * so the cost stays proportional to the occupied cell count rather than the
 * 900 possible material pairs.
 *
 * The rule index is built in both directions. A rule written as (water, lava)
 * runs whether the current cell is the water or the lava, and the apply
 * function always receives the water cell first.
 */

import {
  ACID,
  ASH,
  CHARCOAL,
  COAL,
  COLD,
  DIRT,
  ELECTRICITY,
  EXPLOSIVE,
  FIRE,
  FUNGUS,
  GAS,
  GLASS,
  HEAT,
  ICE,
  LAVA,
  MATERIAL_COUNT,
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
  WATER,
  WOOD,
} from './materials.js';

const rules = [];

function rule(a, b, chance, apply) {
  rules.push({ a, b, chance, apply });
}

// Water and lava make steam and leave a skin of stone.
rule(WATER, LAVA, 1, (w, ax, ay, ai, bx, by, bi) => {
  w.set(ai, STEAM);
  w.setTemp(ai, 150);
  w.set(bi, STONE);
  w.setTemp(bi, 180);
  w.spawnIfEmpty(ax, ay - 1, STEAM);
  w.spawnIfEmpty(bx, by - 1, SMOKE);
  w.record('evaporations');
  w.record('stoneMade');
  return true;
});

// Cold energy freezes water; the cold cell loses a little bite.
rule(WATER, COLD, 0.36, (w, ax, ay, ai, bx, by, bi) => {
  w.set(ai, ICE);
  w.setTemp(ai, -8);
  w.addTemp(bi, 42);
  w.record('frozen');
  return true;
});

rule(ICE, HEAT, 0.5, (w, ax, ay, ai, bx, by, bi) => {
  w.set(ai, WATER);
  w.setTemp(ai, 12);
  w.addTemp(bi, -20);
  w.record('melted');
  return true;
});

rule(WATER, HEAT, 0.45, (w, ax, ay, ai, bx, by, bi) => {
  w.set(ai, STEAM);
  w.setTemp(ai, 140);
  w.addTemp(bi, -60);
  w.record('evaporations');
  return true;
});

rule(STEAM, COLD, 0.52, (w, ax, ay, ai, bx, by, bi) => {
  w.set(ai, WATER);
  w.setTemp(ai, 38);
  w.addTemp(bi, 30);
  w.record('condensations');
  return true;
});

// Extreme heat turns sand into glass. This is intentionally a little forgiving
// so a brush full of heat can make a pane before it fades.
rule(SAND, HEAT, 0.75, (w, ax, ay, ai, bx, by, bi) => {
  w.set(ai, GLASS);
  w.setTemp(ai, 760);
  w.addTemp(bi, -26);
  w.record('glassMade');
  return true;
});

rule(SAND, LAVA, 0.06, (w, ax, ay, ai, bx, by) => {
  w.set(ai, GLASS);
  w.setTemp(ai, 640);
  w.addTemp(by * w.width + bx, 4);
  w.record('glassMade');
  return true;
});

rule(SNOW, HEAT, 0.7, (w, ax, ay, ai, bx, by, bi) => {
  w.set(ai, WATER);
  w.setTemp(ai, 8);
  w.addTemp(bi, -34);
  w.record('melted');
  return true;
});

// Ignition rules. Burning materials are handled by their behavior: the fire
// front starts a slow, visible burn rather than a single-frame swap.
const ignitable = [WOOD, PLANT, SEED, FUNGUS, COAL, CHARCOAL, OIL];
for (const material of ignitable) {
  rule(FIRE, material, 0.9, (w, ax, ay, ai, bx, by, bi) => {
    if (w.life[bi] > 0) return false;
    return w.ignite(bi);
  });
}

rule(LAVA, WOOD, 0.24, (w, ax, ay, ai, bx, by, bi) => w.ignite(bi));
rule(LAVA, PLANT, 0.26, (w, ax, ay, ai, bx, by, bi) => w.ignite(bi));
rule(LAVA, OIL, 0.45, (w, ax, ay, ai, bx, by, bi) => w.ignite(bi));
rule(LAVA, COAL, 0.18, (w, ax, ay, ai, bx, by, bi) => w.ignite(bi));

rule(FIRE, WATER, 0.92, (w, ax, ay, ai, bx, by, bi) => {
  w.set(ai, SMOKE);
  w.setTemp(ai, 120);
  w.addTemp(bi, 18);
  w.record('extinguished');
  return true;
});

rule(FIRE, GAS, 0.92, (w, ax, ay, ai, bx, by, bi, random) => {
  const gx = bx;
  const gy = by;
  w.explode(gx, gy, 2 + Math.floor(random() * 3));
  return true;
});

rule(LAVA, GAS, 0.8, (w, ax, ay, ai, bx, by, bi, random) => {
  w.explode(bx, by, 2 + Math.floor(random() * 3));
  return true;
});

rule(FIRE, EXPLOSIVE, 1, (w, ax, ay, ai, bx, by, bi, random) => {
  w.explode(bx, by, 3 + Math.floor(random() * 3));
  return true;
});

rule(HEAT, EXPLOSIVE, 0.42, (w, ax, ay, ai, bx, by, bi, random) => {
  w.explode(bx, by, 2 + Math.floor(random() * 3));
  return true;
});

rule(LAVA, EXPLOSIVE, 1, (w, ax, ay, ai, bx, by, bi, random) => {
  w.explode(bx, by, 3 + Math.floor(random() * 3));
  return true;
});

rule(ELECTRICITY, EXPLOSIVE, 0.5, (w, ax, ay, ai, bx, by, bi, random) => {
  w.explode(bx, by, 2 + Math.floor(random() * 3));
  return true;
});

rule(ACID, METAL, 0.4, (w, ax, ay, ai, bx, by, bi, random) => {
  w.remove(bi);
  if (random() < 0.45) w.remove(ai);
  w.spawnIfEmpty(bx, by - 1, SMOKE);
  w.record('corrosion');
  return true;
});

rule(ACID, STONE, 0.022, (w, ax, ay, ai, bx, by, bi, random) => {
  w.remove(bi);
  if (random() < 0.5) w.remove(ai);
  w.record('corrosion');
  return true;
});

rule(ACID, GLASS, 0.012, (w, ax, ay, ai, bx, by, bi) => {
  w.remove(bi);
  w.remove(ai);
  w.record('corrosion');
  return true;
});

rule(ACID, WOOD, 0.04, (w, ax, ay, ai, bx, by, bi) => {
  w.remove(bi);
  w.remove(ai);
  w.record('corrosion');
  return true;
});

rule(ACID, PLANT, 0.04, (w, ax, ay, ai, bx, by, bi) => {
  w.remove(bi);
  w.remove(ai);
  w.record('corrosion');
  return true;
});

// Salt on ice/snow makes a brine puddle: the classic de-icing result.
rule(SALT, ICE, 0.55, (w, ax, ay, ai, bx, by, bi, random) => {
  w.set(bi, WATER);
  w.setTemp(bi, 8);
  w.addTemp(ai, -18);
  if (random() < 0.34) w.remove(ai);
  w.record('melted');
  return true;
});

rule(SALT, SNOW, 0.55, (w, ax, ay, ai, bx, by, bi, random) => {
  w.set(bi, WATER);
  w.setTemp(bi, 4);
  if (random() < 0.4) w.remove(ai);
  w.record('melted');
  return true;
});

rule(SALT, WATER, 0.0035, (w, ax, ay, ai, bx, by, bi) => {
  w.remove(ai);
  w.addTemp(bi, -3);
  return true;
});

rule(STEAM, ICE, 0.16, (w, ax, ay, ai, bx, by, bi) => {
  w.set(ai, WATER);
  w.setTemp(ai, 34);
  w.addTemp(bi, 8);
  w.record('condensations');
  return true;
});

const fungusFood = [PLANT, WOOD, CHARCOAL, SEED];
for (const material of fungusFood) {
  rule(FUNGUS, material, 0.0018, (w, ax, ay, ai, bx, by, bi) => {
    w.set(bi, FUNGUS);
    w.setTemp(bi, 22);
    w.record('fungusSpreads');
    return true;
  });
}

/** Every rule, mostly for tests and the material detail sheet. */
export const RULES = Object.freeze(rules.map((entry) => Object.freeze({ ...entry })));

/**
 * Flat lookup: RULE_INDEX[a * MATERIAL_COUNT + b] is the list of rules that
 * fire when a cell of material `a` touches a cell of material `b`.
 */
export const RULE_INDEX = (() => {
  const index = new Array(MATERIAL_COUNT * MATERIAL_COUNT).fill(null);
  for (const entry of rules) {
    const forward = (w, ax, ay, ai, bx, by, bi, random) => entry.apply(w, ax, ay, ai, bx, by, bi, random);
    const reverse = (w, ax, ay, ai, bx, by, bi, random) => entry.apply(w, bx, by, bi, ax, ay, ai, random);
    const at = entry.a * MATERIAL_COUNT + entry.b;
    const back = entry.b * MATERIAL_COUNT + entry.a;
    if (!index[at]) index[at] = [];
    if (!index[back]) index[back] = [];
    index[at].push({ chance: entry.chance, apply: forward });
    index[back].push({ chance: entry.chance, apply: reverse });
  }
  return index;
})();

/**
 * Reactions shown in the material detail sheet, de-duplicated by pair.
 * Returns the partner material ids of every rule involving `material`.
 */
export function reactionPartners(material) {
  const partners = new Set();
  for (const entry of rules) {
    if (entry.a === material) partners.add(entry.b);
    else if (entry.b === material) partners.add(entry.a);
  }
  return [...partners];
}
