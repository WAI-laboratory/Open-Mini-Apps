/**
 * Pocket Evolution — the heritable genome and what it costs.
 *
 * A genome is plain numbers, which makes it cheap to copy, mutate, cross and
 * save. Nothing here rewards a gene by itself: every benefit is paired with a
 * metabolic, movement, fertility or survival cost in `phenotype()`. Selection
 * therefore depends on the world the organism lives in, never on the order of
 * the gene table.
 *
 * The thirteen genes are the twelve biological axes in the brief plus a thermal
 * optimum, so a cooling world can select a colder-adapted lineage instead of
 * only rewarding a wider tolerance.
 */

export const GENE_KEYS = Object.freeze([
  'size',
  'speed',
  'vision',
  'metabolism',
  'aggression',
  'fertility',
  'lifespan',
  'defense',
  'camouflage',
  'intelligence',
  'tolerance',
  'thermalOptimum',
  'diet',
]);

/**
 * min/max are absolute biological limits. `defaultValue` is the middle of the
 * viable range used by the generalist and by imported worlds with missing data.
 */
export const GENES = Object.freeze([
  { key: 'size', min: 0.45, max: 2.2, defaultValue: 1, step: 0.01, unit: 'size' },
  { key: 'speed', min: 0.4, max: 1.9, defaultValue: 1, step: 0.01, unit: 'speed' },
  { key: 'vision', min: 0.35, max: 2.2, defaultValue: 1, step: 0.01, unit: 'vision' },
  { key: 'metabolism', min: 0.5, max: 1.8, defaultValue: 1, step: 0.01, unit: 'metabolism' },
  { key: 'aggression', min: 0, max: 1, defaultValue: 0.35, step: 0.01, unit: 'drive' },
  { key: 'fertility', min: 0.25, max: 1.8, defaultValue: 1, step: 0.01, unit: 'fertility' },
  { key: 'lifespan', min: 0.5, max: 1.8, defaultValue: 1, step: 0.01, unit: 'lifespan' },
  { key: 'defense', min: 0, max: 1, defaultValue: 0.4, step: 0.01, unit: 'drive' },
  { key: 'camouflage', min: 0, max: 1, defaultValue: 0.3, step: 0.01, unit: 'drive' },
  { key: 'intelligence', min: 0.3, max: 2, defaultValue: 1, step: 0.01, unit: 'intelligence' },
  { key: 'tolerance', min: 0.2, max: 1, defaultValue: 0.5, step: 0.01, unit: 'tolerance' },
  { key: 'thermalOptimum', min: 0, max: 1, defaultValue: 0.55, step: 0.01, unit: 'climate' },
  { key: 'diet', min: 0, max: 1, defaultValue: 0.15, step: 0.01, unit: 'diet' },
]);

export const GENE_BY_KEY = Object.freeze(Object.fromEntries(GENES.map((gene) => [gene.key, gene])));
export const DEFAULT_GENOME = Object.freeze(Object.fromEntries(GENES.map((gene) => [gene.key, gene.defaultValue])));

export function clamp(value, min, max) {
  return value < min ? min : value > max ? max : value;
}

export function clampGene(key, value) {
  const gene = GENE_BY_KEY[key];
  if (!gene) return 0;
  const number = Number(value);
  if (!Number.isFinite(number)) return gene.defaultValue;
  return clamp(number, gene.min, gene.max);
}

export function createGenome(overrides = {}) {
  return sanitizeGenome(overrides);
}

/** Accepts partial or damaged input and always returns a complete, finite genome. */
export function sanitizeGenome(input) {
  const source = input && typeof input === 'object' ? input : {};
  const genome = {};
  for (const gene of GENES) genome[gene.key] = clampGene(gene.key, source[gene.key]);
  return genome;
}

export function copyGenome(genome) {
  return sanitizeGenome(genome);
}

export function genomeDistance(a, b) {
  const left = sanitizeGenome(a);
  const right = sanitizeGenome(b);
  let sum = 0;
  for (const gene of GENES) {
    const span = gene.max - gene.min || 1;
    const delta = (left[gene.key] - right[gene.key]) / span;
    sum += delta * delta;
  }
  return Math.sqrt(sum / GENES.length);
}

/** Mean pairwise distance in a small sample; 0 for one organism. */
export function geneticDiversity(genomes) {
  if (!Array.isArray(genomes) || genomes.length < 2) return 0;
  let sum = 0;
  let pairs = 0;
  for (let i = 0; i < genomes.length; i += 1) {
    for (let j = i + 1; j < genomes.length; j += 1) {
      sum += genomeDistance(genomes[i], genomes[j]);
      pairs += 1;
    }
  }
  return pairs ? sum / pairs : 0;
}

/**
 * Mutations are gradual and seeded. `mutationRate` is the chance that any one
 * gene changes, so 0.02 means about one mutation in four births. The rate is a
 * property of the species, not of the world, and is inherited.
 */
export function mutateGenome(genome, mutationRate, rng) {
  const next = sanitizeGenome(genome);
  const mutations = [];
  const rate = clamp(Number(mutationRate) || 0, 0, 0.35);
  if (rate <= 0) return { genome: next, mutations };
  for (const gene of GENES) {
    if (!rng.chance(rate)) continue;
    const span = gene.max - gene.min;
    const strength = 0.045 + 0.06 * Math.min(1, rate * 8);
    const delta = rng.gaussian() * span * strength;
    if (Math.abs(delta) < span * 0.002) continue;
    const before = next[gene.key];
    next[gene.key] = clampGene(gene.key, before + delta);
    if (next[gene.key] !== before) {
      mutations.push({ gene: gene.key, delta: next[gene.key] - before });
    }
  }
  return { genome: next, mutations };
}

/** Uniform crossover: each gene comes from one parent, with a seeded coin flip. */
export function crossoverGenome(a, b, rng) {
  const left = sanitizeGenome(a);
  const right = sanitizeGenome(b);
  const child = {};
  for (const gene of GENES) child[gene.key] = rng.chance(0.5) ? left[gene.key] : right[gene.key];
  return child;
}

export function randomGenome(rng, spread = 0.28) {
  const genome = {};
  for (const gene of GENES) {
    const span = gene.max - gene.min;
    const value = gene.defaultValue + rng.gaussian() * span * spread;
    genome[gene.key] = clampGene(gene.key, value);
  }
  return genome;
}

export function averageGenome(genomes) {
  const list = (genomes || []).filter(Boolean);
  if (!list.length) return { ...DEFAULT_GENOME };
  const total = {};
  for (const gene of GENES) total[gene.key] = 0;
  for (const raw of list) {
    const genome = sanitizeGenome(raw);
    for (const gene of GENES) total[gene.key] += genome[gene.key];
  }
  for (const gene of GENES) total[gene.key] /= list.length;
  return sanitizeGenome(total);
}

/** Herbivore, omnivore or carnivore, from the diet gene. */
export function dietClass(genome) {
  const diet = sanitizeGenome(genome).diet;
  if (diet < 0.34) return 'herbivore';
  if (diet < 0.68) return 'omnivore';
  return 'carnivore';
}

/**
 * The complete phenotype. Everything a simulation tick uses is derived here
 * once per organism (and again after load), never recomputed from genes in the
 * hot loop.
 */
export function phenotype(rawGenome) {
  const genome = sanitizeGenome(rawGenome);
  const mass = 0.55 + 1.55 * genome.size * genome.size;
  const fertilityCost = 1 - 0.058 * (genome.fertility - 1);
  const maxEnergy =
    (38 + mass * 26 + genome.size * 8) *
    fertilityCost *
    (1 + 0.05 * (genome.lifespan - 1)) *
    (1 - 0.05 * genome.tolerance);
  const maxHealth =
    (16 + mass * 19 + genome.defense * 24 + genome.size * 7) *
    (1 - 0.035 * (genome.fertility - 1));
  const radius = 0.9 + genome.size * 2.6;
  const speed =
    12 *
    genome.speed *
    (1 - 0.12 * (genome.size - 1)) *
    (1 - 0.1 * genome.defense) *
    (1 - 0.05 * genome.camouflage);
  const visionRange = (5 + 15 * genome.vision) * (1 - 0.12 * genome.camouflage);
  const lifespan = 56 + 82 * genome.lifespan + 10 * genome.size;
  const maturity = 4.8 + 4 * genome.size + 1.6 / genome.metabolism;
  const basal =
    (0.09 + mass * 0.055) *
    genome.metabolism *
    (1 + 0.055 * (genome.lifespan - 1)) *
    (1 + 0.05 * genome.defense) *
    (1 + 0.04 * genome.vision) *
    (1 + 0.03 * genome.intelligence) *
    (1 + 0.02 * genome.camouflage) *
    (1 + 0.03 * genome.tolerance) *
    (1 + 0.05 * genome.aggression);
  const moveCost = 0.021 * genome.speed * genome.speed * (0.8 + genome.size * 0.3);
  const attackPower =
    (6 + genome.size * 12) *
    (0.55 + genome.aggression * 0.75) *
    (0.45 + genome.diet * 0.9) *
    (0.85 + genome.intelligence * 0.2);
  const damageReduction = 0.55 * genome.defense;
  const plantEfficiency = clamp(1.08 - 1.3 * genome.diet, 0, 1);
  const huntDrive = genome.diet;
  const digest = 0.75 + 0.35 * genome.metabolism;
  const decisionInterval = 0.34 + 0.9 / (0.6 + genome.intelligence);
  const thermalOptimum = -6 + 42 * genome.thermalOptimum;
  const thermalHalfWidth = 4 + 13 * genome.tolerance;
  const reproductionThreshold = maxEnergy * (0.74 - 0.05 * (genome.fertility - 1));
  const reproductionCooldown = (16 / genome.fertility) * (0.8 + 0.3 * genome.size);
  const reproductionCost = maxEnergy * (0.3 + 0.02 * (genome.lifespan - 1));
  const childEnergy = maxEnergy * 0.22;
  const biteAmount = 7 + 13 * genome.size;
  const foodGain = 0.12 * plantEfficiency * digest * (0.9 + 0.12 * genome.intelligence);
  const camouflaged = 0.6 * genome.camouflage;

  return {
    genome,
    mass,
    radius,
    maxEnergy,
    maxHealth,
    speed,
    visionRange,
    lifespan,
    maturity,
    basal,
    moveCost,
    attackPower,
    damageReduction,
    plantEfficiency,
    huntDrive,
    decisionInterval,
    thermalOptimum,
    thermalHalfWidth,
    reproductionThreshold,
    reproductionCooldown,
    reproductionCost,
    childEnergy,
    biteAmount,
    foodGain,
    camouflaged,
    diet: dietClass(genome),
  };
}

/** °C outside the comfort band; 0 means comfortable. */
export function thermalStress(org, temperatureC) {
  if (!org || !Number.isFinite(temperatureC)) return 0;
  const distance = Math.abs(temperatureC - org.thermalOptimum);
  return Math.max(0, distance - org.thermalHalfWidth);
}

export function genePercent(key, value) {
  const gene = GENE_BY_KEY[key];
  if (!gene) return 0;
  return clamp(((value - gene.min) / (gene.max - gene.min)) * 100, 0, 100);
}

export function traitLabel(genome) {
  const g = sanitizeGenome(genome);
  const traits = [];
  if (g.size > 1.4) traits.push('large');
  if (g.speed > 1.35) traits.push('swift');
  if (g.vision > 1.35) traits.push('keen');
  if (g.defense > 0.65) traits.push('armored');
  if (g.camouflage > 0.65) traits.push('cryptic');
  if (g.aggression > 0.65) traits.push('aggressive');
  if (g.fertility > 1.3) traits.push('fecund');
  if (g.intelligence > 1.35) traits.push('clever');
  if (g.tolerance > 0.75) traits.push('hardy');
  if (traits.length === 0) traits.push(dietClass(g));
  return traits;
}
