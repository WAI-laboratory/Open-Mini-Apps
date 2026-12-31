/**
 * Pocket Evolution — species identity, creator presets and divergence naming.
 *
 * A species is a lineage record: a name, a colour and body language for the
 * renderer, a reproduction strategy, a mutation rate and a reference genome.
 * When a descendant drifts far enough from that reference genome it becomes a
 * new species. Because sexual reproduction only happens inside one species,
 * the new record is also a reproductive barrier — divergence is not a label
 * painted on the same interbreeding population.
 */

import {
  DEFAULT_GENOME,
  GENES,
  clamp,
  clampGene,
  createGenome,
  dietClass,
  genomeDistance,
  sanitizeGenome,
} from './genome.js';

export const BODY_SHAPES = Object.freeze([
  { id: 'teardrop', labelKey: 'shapeTeardrop' },
  { id: 'oval', labelKey: 'shapeOval' },
  { id: 'dart', labelKey: 'shapeDart' },
  { id: 'blob', labelKey: 'shapeBlob' },
  { id: 'segmented', labelKey: 'shapeSegmented' },
  { id: 'star', labelKey: 'shapeStar' },
  { id: 'speck', labelKey: 'shapeSpeck' },
]);

export const SHAPE_IDS = Object.freeze(BODY_SHAPES.map((shape) => shape.id));

export const REPRODUCTION_STRATEGIES = Object.freeze(['asexual', 'sexual']);

export const SPECIATION_DISTANCE = 0.1;
export const MAX_LIVING_SPECIES = 22;

/** Primary / secondary colour pairs, chosen for a dark microscope background. */
export const SPECIES_PALETTE = Object.freeze([
  ['#8DF7C0', '#2FD4C8'],
  ['#FFD166', '#FF8A5B'],
  ['#FF7A9A', '#C084FC'],
  ['#9AE6FF', '#4C7DFF'],
  ['#D8F27A', '#6DBE45'],
  ['#FFB4E1', '#8F7BFF'],
  ['#A8B8FF', '#6EE7E0'],
  ['#F3C48B', '#C58B5A'],
  ['#B9FFDA', '#4CC9A7'],
  ['#F7E08D', '#E0A43B'],
]);

function pairAt(index) {
  const pair = SPECIES_PALETTE[((index % SPECIES_PALETTE.length) + SPECIES_PALETTE.length) % SPECIES_PALETTE.length];
  return [pair[0], pair[1]];
}

function preset(id, name, shape, colors, reproduction, mutationRate, genome) {
  return Object.freeze({
    id,
    name,
    shape,
    primary: colors[0],
    secondary: colors[1],
    reproduction,
    mutationRate,
    genome: createGenome({ ...DEFAULT_GENOME, ...genome }),
  });
}

export const SPECIES_PRESETS = Object.freeze([
  preset('fast-runner', 'Fast Runner', 'dart', ['#8DF7C0', '#38D9FF'], 'sexual', 0.03, {
    size: 0.58,
    speed: 1.82,
    vision: 0.95,
    metabolism: 1.32,
    aggression: 0.08,
    fertility: 1.32,
    lifespan: 0.72,
    defense: 0.12,
    camouflage: 0.22,
    intelligence: 0.72,
    tolerance: 0.48,
    thermalOptimum: 0.55,
    diet: 0.04,
  }),
  preset('giant-herbivore', 'Giant Herbivore', 'oval', ['#D8F27A', '#7BA83D'], 'sexual', 0.02, {
    size: 2.0,
    speed: 0.47,
    vision: 0.82,
    metabolism: 0.88,
    aggression: 0.04,
    fertility: 0.52,
    lifespan: 1.48,
    defense: 0.78,
    camouflage: 0.32,
    intelligence: 0.62,
    tolerance: 0.62,
    thermalOptimum: 0.5,
    diet: 0.02,
  }),
  preset('apex-predator', 'Apex Predator', 'dart', ['#FF7A9A', '#FFD166'], 'sexual', 0.026, {
    size: 1.62,
    speed: 1.52,
    vision: 1.72,
    metabolism: 1.38,
    aggression: 0.86,
    fertility: 0.5,
    lifespan: 1.14,
    defense: 0.54,
    camouflage: 0.36,
    intelligence: 1.48,
    tolerance: 0.48,
    thermalOptimum: 0.55,
    diet: 0.94,
  }),
  preset('swarm', 'Swarm Creature', 'segmented', ['#9AE6FF', '#4C7DFF'], 'asexual', 0.038, {
    size: 0.5,
    speed: 1.18,
    vision: 0.52,
    metabolism: 0.84,
    aggression: 0.14,
    fertility: 1.76,
    lifespan: 0.54,
    defense: 0.18,
    camouflage: 0.58,
    intelligence: 0.55,
    tolerance: 0.55,
    thermalOptimum: 0.56,
    diet: 0.1,
  }),
  preset('survivor', 'Passive Survivor', 'blob', ['#F3C48B', '#7FC8A9'], 'asexual', 0.02, {
    size: 1.12,
    speed: 0.56,
    vision: 0.65,
    metabolism: 0.64,
    aggression: 0.03,
    fertility: 0.56,
    lifespan: 1.72,
    defense: 0.82,
    camouflage: 0.82,
    intelligence: 0.9,
    tolerance: 0.96,
    thermalOptimum: 0.45,
    diet: 0.08,
  }),
  preset('generalist', 'Generalist', 'teardrop', ['#FFCE73', '#77E3D0'], 'sexual', 0.03, {
    size: 1.02,
    speed: 0.98,
    vision: 0.95,
    metabolism: 1,
    aggression: 0.32,
    fertility: 1.02,
    lifespan: 1.02,
    defense: 0.4,
    camouflage: 0.34,
    intelligence: 1.02,
    tolerance: 0.52,
    thermalOptimum: 0.55,
    diet: 0.4,
  }),
  preset('primordial', 'Primordial', 'speck', ['#B9FFDA', '#6DA8FF'], 'asexual', 0.1, {
    size: 0.78,
    speed: 0.9,
    vision: 0.78,
    metabolism: 1.08,
    aggression: 0.24,
    fertility: 1.12,
    lifespan: 0.86,
    defense: 0.3,
    camouflage: 0.36,
    intelligence: 0.58,
    tolerance: 0.55,
    thermalOptimum: 0.55,
    diet: 0.2,
  }),
]);

export const PRESET_IDS = Object.freeze(SPECIES_PRESETS.map((entry) => entry.id));

export function presetFor(id) {
  return SPECIES_PRESETS.find((entry) => entry.id === id) || null;
}

export function presetDefinition(id, paletteIndex = 0) {
  const base = presetFor(id) || presetFor('generalist');
  return {
    name: base.name,
    shape: base.shape,
    primary: base.primary,
    secondary: base.secondary,
    reproduction: base.reproduction,
    mutationRate: base.mutationRate,
    genome: createGenome(base.genome),
    paletteIndex,
    origin: 'preset',
    presetId: base.id,
  };
}

export function customDefinition(overrides = {}) {
  const paletteIndex = Number.isFinite(overrides.paletteIndex) ? overrides.paletteIndex : 5;
  const colors = pairAt(paletteIndex);
  return {
    name: overrides.name || 'New Species',
    shape: SHAPE_IDS.includes(overrides.shape) ? overrides.shape : 'teardrop',
    primary: overrides.primary || colors[0],
    secondary: overrides.secondary || colors[1],
    reproduction: REPRODUCTION_STRATEGIES.includes(overrides.reproduction) ? overrides.reproduction : 'sexual',
    mutationRate: clamp(Number(overrides.mutationRate) || 0.03, 0.004, 0.2),
    genome: sanitizeGenome(overrides.genome),
    paletteIndex,
    origin: overrides.origin || 'custom',
    presetId: null,
  };
}

/** Normalizes anything a sheet or an imported file might provide. */
export function sanitizeDefinition(input) {
  const source = input && typeof input === 'object' ? input : {};
  const result = customDefinition({
    name: String(source.name || 'New Species').slice(0, 48),
    shape: source.shape,
    primary: isHex(source.primary) ? source.primary : undefined,
    secondary: isHex(source.secondary) ? source.secondary : undefined,
    reproduction: source.reproduction,
    mutationRate: source.mutationRate,
    genome: sanitizeGenome(source.genome),
    paletteIndex: Number.isFinite(source.paletteIndex) ? source.paletteIndex : 5,
    origin: source.origin,
  });
  result.presetId = typeof source.presetId === 'string' ? source.presetId : null;
  return result;
}

export function isHex(value) {
  return typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value);
}

function hexToRgb(hex) {
  const value = parseInt(String(hex).replace('#', ''), 16);
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
}

function rgbToHsl(r, g, b) {
  const red = r / 255;
  const green = g / 255;
  const blue = b / 255;
  const max = Math.max(red, green, blue);
  const min = Math.min(red, green, blue);
  const lightness = (max + min) / 2;
  if (max === min) return [0, 0, lightness];
  const delta = max - min;
  const saturation = lightness > 0.5 ? delta / (2 - max - min) : delta / (max + min);
  let hue;
  if (max === red) hue = (green - blue) / delta + (green < blue ? 6 : 0);
  else if (max === green) hue = (blue - red) / delta + 2;
  else hue = (red - green) / delta + 4;
  return [hue / 6, saturation, lightness];
}

function hslToHex(h, s, l) {
  const hue = ((h % 1) + 1) % 1;
  const sat = clamp(s, 0, 1);
  const light = clamp(l, 0, 1);
  if (sat === 0) {
    const channel = Math.round(light * 255).toString(16).padStart(2, '0');
    return `#${channel}${channel}${channel}`;
  }
  const q = light < 0.5 ? light * (1 + sat) : light + sat - light * sat;
  const p = 2 * light - q;
  const channel = (t) => {
    let value = t;
    if (value < 0) value += 1;
    if (value > 1) value -= 1;
    if (value < 1 / 6) return p + (q - p) * 6 * value;
    if (value < 1 / 2) return q;
    if (value < 2 / 3) return p + (q - p) * (2 / 3 - value) * 6;
    return p;
  };
  const toHex = (value) => Math.round(value * 255).toString(16).padStart(2, '0');
  return `#${toHex(channel(hue + 1 / 3))}${toHex(channel(hue))}${toHex(channel(hue - 1 / 3))}`;
}

export function shiftColor(hex, hueShift, lightnessDelta = 0) {
  if (!isHex(hex)) return '#8df7c0';
  const [r, g, b] = hexToRgb(hex);
  const [h, s, l] = rgbToHsl(r, g, b);
  return hslToHex(h + hueShift, clamp(s * 1.02, 0.25, 0.95), clamp(l + lightnessDelta, 0.28, 0.82));
}

const TRAIT_PREFIXES = {
  predator: ['Crimson', 'Vesper', 'Ember', 'Dusk', 'Razor', 'Sable'],
  giant: ['Moss', 'Boulder', 'Grove', 'Amber', 'Titan', 'Thorn'],
  swift: ['Swift', 'Dart', 'Zephyr', 'Arrow', 'Skitter', 'Quick'],
  hardy: ['Dune', 'Frost', 'Ridge', 'Stone', 'Tundra', 'Hardy'],
  cryptic: ['Ghost', 'Veil', 'Pale', 'Mist', 'Shade', 'Silent'],
  clever: ['Clever', 'Crafty', 'Wise', 'Bright', 'Cunning', 'Keen'],
  common: ['Tide', 'Sun', 'Meadow', 'Glow', 'Reef', 'Little', 'Dawn', 'Cloud'],
};

const TRAIT_NOUNS = {
  predator: ['Stalker', 'Prowler', 'Fang', 'Hunter', 'Raptor'],
  giant: ['Grazer', 'Browner', 'Muncher', 'Rooter', 'Titan'],
  swift: ['Darter', 'Runner', 'Skitter', 'Drifter', 'Flicker'],
  hardy: ['Crawler', 'Survivor', 'Burrower', 'Wanderer'],
  cryptic: ['Wisp', 'Phantom', 'Glimmer', 'Drifter', 'Shade'],
  clever: ['Forager', 'Weaver', 'Scout', 'Thinker', 'Nibbler'],
  common: ['Nibbler', 'Spore', 'Mote', 'Grazer', 'Drifter', 'Wisp', 'Crawler'],
};

function choose(list, rng) {
  return list[Math.min(list.length - 1, Math.floor(rng.next() * list.length))];
}

export function generatedSpeciesName(genome, rng, existingNames = []) {
  const g = sanitizeGenome(genome);
  let family = 'common';
  if (g.diet > 0.7) family = 'predator';
  else if (g.size > 1.42) family = 'giant';
  else if (g.speed > 1.35) family = 'swift';
  else if (g.tolerance > 0.8) family = 'hardy';
  else if (g.camouflage > 0.72) family = 'cryptic';
  else if (g.intelligence > 1.35) family = 'clever';
  const base = `${choose(TRAIT_PREFIXES[family], rng)} ${choose(TRAIT_NOUNS[family], rng)}`;
  const taken = new Set((existingNames || []).map((name) => String(name).toLowerCase()));
  if (!taken.has(base.toLowerCase())) return base;
  for (let index = 2; index < 40; index += 1) {
    const candidate = `${base} ${roman(index)}`;
    if (!taken.has(candidate.toLowerCase())) return candidate;
  }
  return `${base} ${Math.floor(rng.next() * 900 + 100)}`;
}

function roman(number) {
  const numerals = [
    [10, 'X'],
    [9, 'IX'],
    [5, 'V'],
    [4, 'IV'],
    [1, 'I'],
  ];
  let left = number;
  let out = '';
  for (const [value, glyph] of numerals) {
    while (left >= value) {
      out += glyph;
      left -= value;
    }
  }
  return out;
}

/**
 * Builds a species record. `id` and `bornAt` are supplied by the world so the
 * same seed produces the same identifiers.
 */
export function makeSpeciesRecord({ id, definition, bornAt = 0, parentId = null, generation = 0, origin }) {
  const def = sanitizeDefinition(definition);
  const genome = createGenome(def.genome);
  return {
    id,
    name: def.name,
    parentId,
    bornAt,
    extinctAt: null,
    generation,
    shape: def.shape,
    primary: def.primary,
    secondary: def.secondary,
    reproduction: def.reproduction,
    mutationRate: def.mutationRate,
    typeGenome: genome,
    diet: dietClass(genome),
    liveCount: 0,
    peakCount: 0,
    births: 0,
    deaths: 0,
    origin: origin || def.origin || 'custom',
    presetId: def.presetId || null,
  };
}

/**
 * A daughter species from a drifting descendant. Its type genome is the
 * descendant itself, its name comes from its own traits and its colours drift
 * only slightly, so a lineage still reads as one family on screen.
 */
export function deriveSpecies({ id, parent, genome, bornAt, rng, existingNames }) {
  const hue = (rng.next() - 0.5) * 0.11;
  const light = (rng.next() - 0.5) * 0.08;
  const g = sanitizeGenome(genome);
  return {
    id,
    name: generatedSpeciesName(g, rng, existingNames),
    parentId: parent ? parent.id : null,
    bornAt,
    extinctAt: null,
    generation: parent ? parent.generation + 1 : 1,
    shape: parent ? parent.shape : 'speck',
    primary: parent ? shiftColor(parent.primary, hue, light) : '#8df7c0',
    secondary: parent ? shiftColor(parent.secondary, -hue * 0.7, light * 0.6) : '#38d9ff',
    reproduction: parent ? parent.reproduction : 'asexual',
    mutationRate: parent ? parent.mutationRate : 0.05,
    typeGenome: createGenome(g),
    diet: dietClass(g),
    liveCount: 0,
    peakCount: 0,
    births: 0,
    deaths: 0,
    origin: 'divergent',
    presetId: null,
  };
}

export function speciesSimilarity(a, b) {
  return 1 - genomeDistance(a, b);
}

/** A quick, deterministic sample of the genome for family-tree labels. */
export function speciesSignature(species) {
  const genome = sanitizeGenome(species.typeGenome);
  const signature = [];
  for (const gene of GENES) {
    const span = gene.max - gene.min || 1;
    signature.push(Math.round(((genome[gene.key] - gene.min) / span) * 9));
  }
  return signature.join('');
}

export function clampGenomeValue(key, value) {
  return clampGene(key, value);
}

export { DEFAULT_GENOME, dietClass, genomeDistance };
