/**
 * Pocket Sandbox — material registry.
 *
 * This module is the single source of truth for what a material is and how it
 * looks. Movement lives in behaviors.js, pair interactions in reactions.js,
 * and the grid/step loop in world.js. The registry is data only so it can be
 * serialized, tested and rendered without a DOM.
 *
 * Densities are relative (empty air is 0, wall is 100). Temperatures are in
 * arbitrary sandbox degrees: 20 is ambient, water boils around 100 and lava
 * starts around 950.
 */

export const AMBIENT = 20;
export const MIN_TEMP = -200;
export const MAX_TEMP = 1600;

export const EMPTY = 0;
export const WALL = 1;
export const STONE = 2;
export const WOOD = 3;
export const METAL = 4;
export const GLASS = 5;
export const ICE = 6;
export const SAND = 7;
export const DIRT = 8;
export const SALT = 9;
export const SNOW = 10;
export const COAL = 11;
export const CHARCOAL = 12;
export const ASH = 13;
export const WATER = 14;
export const OIL = 15;
export const LAVA = 16;
export const ACID = 17;
export const STEAM = 18;
export const SMOKE = 19;
export const GAS = 20;
export const FIRE = 21;
export const ELECTRICITY = 22;
export const HEAT = 23;
export const COLD = 24;
export const SEED = 25;
export const PLANT = 26;
export const FUNGUS = 27;
export const EXPLOSIVE = 28;
export const VOID = 29;

export const MATERIAL_COUNT = 30;

export const CATEGORIES = ['solid', 'powder', 'liquid', 'gas', 'energy', 'organic', 'special'];

const material = (id, key, category, state, density, base, shine, extra = {}) => ({
  id,
  key,
  category,
  state,
  density,
  base,
  shine,
  temp: AMBIENT,
  flammable: 0,
  ignition: 0,
  burnLife: null,
  heat: 0.15,
  electric: 0,
  flow: 0,
  glow: 0,
  life: null,
  generated: false,
  ...extra,
});

/** Indexed by id. Keep this list in sync with the ids above. */
export const MATERIALS = [
  material(EMPTY, 'empty', 'special', 'empty', 0, [7, 8, 11], [10, 11, 15], {
    hidden: true,
    heat: 0,
  }),
  material(WALL, 'wall', 'solid', 'solid', 100, [63, 72, 86], [96, 108, 126], {
    heat: 0.08,
  }),
  material(STONE, 'stone', 'solid', 'solid', 95, [92, 99, 111], [128, 136, 148], {
    heat: 0.24,
  }),
  material(WOOD, 'wood', 'solid', 'solid', 45, [121, 79, 47], [170, 116, 67], {
    flammable: 0.72,
    ignition: 260,
    burnLife: [70, 150],
    heat: 0.14,
  }),
  material(METAL, 'metal', 'solid', 'solid', 100, [143, 162, 180], [211, 226, 239], {
    heat: 0.98,
    electric: 1,
  }),
  material(GLASS, 'glass', 'solid', 'solid', 80, [128, 199, 208], [196, 242, 242], {
    heat: 0.34,
    generated: true,
  }),
  material(ICE, 'ice', 'solid', 'solid', 55, [139, 214, 238], [214, 249, 255], {
    temp: -14,
    heat: 0.56,
    generated: true,
  }),
  material(SAND, 'sand', 'powder', 'powder', 60, [211, 172, 97], [246, 211, 138], {
    heat: 0.18,
  }),
  material(DIRT, 'dirt', 'powder', 'powder', 66, [105, 73, 46], [151, 107, 66], {
    heat: 0.2,
  }),
  material(SALT, 'salt', 'powder', 'powder', 50, [228, 231, 220], [255, 255, 247], {
    heat: 0.26,
  }),
  material(SNOW, 'snow', 'powder', 'powder', 22, [206, 237, 247], [250, 255, 255], {
    temp: -8,
    heat: 0.3,
  }),
  material(COAL, 'coal', 'powder', 'powder', 48, [45, 49, 59], [82, 88, 100], {
    flammable: 0.86,
    ignition: 305,
    burnLife: [110, 190],
    heat: 0.2,
  }),
  material(CHARCOAL, 'charcoal', 'powder', 'powder', 40, [53, 42, 39], [92, 72, 65], {
    flammable: 0.58,
    ignition: 350,
    burnLife: [80, 150],
    generated: true,
  }),
  material(ASH, 'ash', 'powder', 'powder', 34, [116, 116, 114], [165, 164, 158], {
    generated: true,
  }),
  material(WATER, 'water', 'liquid', 'liquid', 10, [42, 122, 216], [116, 193, 250], {
    temp: 16,
    heat: 0.55,
    electric: 0.68,
    flow: 6,
  }),
  material(OIL, 'oil', 'liquid', 'liquid', 7, [81, 62, 48], [150, 112, 71], {
    flammable: 0.95,
    ignition: 175,
    burnLife: [26, 64],
    flow: 4,
    heat: 0.22,
  }),
  material(LAVA, 'lava', 'liquid', 'liquid', 30, [224, 74, 21], [255, 178, 58], {
    temp: 950,
    heat: 0.82,
    flow: 2,
    glow: 1,
  }),
  material(ACID, 'acid', 'liquid', 'liquid', 11, [116, 203, 56], [185, 255, 112], {
    heat: 0.3,
    electric: 0.46,
    flow: 5,
  }),
  material(STEAM, 'steam', 'gas', 'gas', 1.2, [164, 196, 208], [226, 244, 248], {
    temp: 110,
    heat: 0.46,
    life: [120, 230],
  }),
  material(SMOKE, 'smoke', 'gas', 'gas', 1, [85, 90, 101], [137, 143, 154], {
    temp: 80,
    life: [75, 165],
  }),
  material(GAS, 'gas', 'gas', 'gas', 2, [174, 183, 64], [235, 241, 118], {
    temp: 25,
    flammable: 0.96,
    ignition: 160,
    life: [180, 340],
  }),
  material(FIRE, 'fire', 'energy', 'energy', 1, [249, 126, 27], [255, 236, 142], {
    temp: 620,
    life: [18, 48],
    glow: 1,
    heat: 0.8,
  }),
  material(ELECTRICITY, 'electricity', 'energy', 'energy', 1, [116, 216, 255], [234, 253, 255], {
    temp: 28,
    life: [11, 24],
    glow: 1,
    electric: 1,
  }),
  material(HEAT, 'heat', 'energy', 'energy', 1, [255, 91, 53], [255, 192, 108], {
    temp: 560,
    life: [44, 96],
    glow: 0.82,
    heat: 0.9,
  }),
  material(COLD, 'cold', 'energy', 'energy', 1, [122, 188, 255], [226, 247, 255], {
    temp: -70,
    life: [44, 96],
    glow: 0.55,
    heat: 0.85,
  }),
  material(SEED, 'seed', 'organic', 'powder', 35, [180, 146, 55], [239, 207, 104], {
    flammable: 0.38,
    ignition: 275,
    burnLife: [18, 38],
    heat: 0.15,
  }),
  material(PLANT, 'plant', 'organic', 'solid', 30, [48, 153, 83], [117, 220, 138], {
    flammable: 0.8,
    ignition: 250,
    burnLife: [20, 55],
    heat: 0.1,
  }),
  material(FUNGUS, 'fungus', 'organic', 'solid', 30, [153, 82, 203], [225, 171, 255], {
    flammable: 0.52,
    ignition: 305,
    burnLife: [40, 90],
    heat: 0.1,
  }),
  material(EXPLOSIVE, 'explosive', 'special', 'powder', 55, [196, 48, 60], [255, 129, 107], {
    flammable: 1,
    ignition: 205,
    heat: 0.18,
  }),
  material(VOID, 'void', 'special', 'special', 100, [13, 5, 23], [100, 49, 137], {
    heat: 0,
    glow: 0.32,
  }),
];

/** Key → id, for tests and readable serialization. */
export const MATERIAL_BY_KEY = Object.freeze(
  Object.fromEntries(MATERIALS.map((entry) => [entry.key, entry.id])),
);

/** ids grouped for the picker. Generated materials stay selectable. */
export const CATEGORY_MATERIALS = Object.freeze({
  recent: [],
  solid: [WALL, STONE, WOOD, METAL, GLASS, ICE],
  powder: [SAND, DIRT, SALT, SNOW, COAL, CHARCOAL, ASH],
  liquid: [WATER, OIL, LAVA, ACID],
  gas: [STEAM, SMOKE, GAS],
  energy: [FIRE, ELECTRICITY, HEAT, COLD],
  organic: [SEED, PLANT, FUNGUS],
  special: [EXPLOSIVE, VOID],
});

export const PLACEABLE = MATERIALS.filter((entry) => !entry.hidden);

export function materialOf(id) {
  return MATERIALS[id] || MATERIALS[EMPTY];
}

export function isFluid(id) {
  const state = materialOf(id).state;
  return state === 'liquid' || state === 'gas';
}

export function isLiquid(id) {
  return materialOf(id).state === 'liquid';
}

export function isGas(id) {
  return materialOf(id).state === 'gas';
}

export function isStatic(id) {
  const state = materialOf(id).state;
  return state === 'solid' || state === 'special';
}

export function isConductor(id) {
  return materialOf(id).electric > 0;
}

export function isFlammable(id) {
  return materialOf(id).flammable > 0;
}

/** Default lifetime for transient materials, deterministic given `random`. */
export function lifetimeFor(id, random) {
  const span = materialOf(id).life;
  if (!span) return 0;
  return span[0] + Math.floor(random() * (span[1] - span[0] + 1));
}

export function burnLifeFor(id, random) {
  const span = materialOf(id).burnLife;
  if (!span) return 0;
  return span[0] + Math.floor(random() * (span[1] - span[0] + 1));
}

/** Reasonable seed used by the welcome scene and new worlds. */
export function seedForName(name) {
  let hash = 2166136261;
  const text = String(name || 'pocket-sandbox');
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0) || 1;
}
