/* Logic and long-run behaviour of Pocket Evolution. Browser chrome is covered by the screenshot driver. */
import {
  DEFAULT_GENOME,
  GENES,
  GENE_BY_KEY,
  clampGene,
  createGenome,
  crossoverGenome,
  dietClass,
  geneticDiversity,
  genomeDistance,
  mutateGenome,
  phenotype,
  sanitizeGenome,
  thermalStress,
} from '../../apps/pocket-evolution/src/sim/genome.js';
import { createRng, seedFromText } from '../../apps/pocket-evolution/src/sim/rng.js';
import { SPECIES_PRESETS, SPECIATION_DISTANCE, customDefinition, deriveSpecies, generatedSpeciesName, presetDefinition } from '../../apps/pocket-evolution/src/sim/species.js';
import {
  DEFAULT_HEIGHT,
  DEFAULT_WIDTH,
  averageBiomass,
  generateTerrain,
  isDeepWater,
  isWater,
  passable,
  tileTemperature,
} from '../../apps/pocket-evolution/src/sim/terrain.js';
import {
  PALETTES,
  dirtyPixelRect,
  paintTerrainImage,
  sampleField,
  terrainColorAt,
  terrainGridScale,
} from '../../apps/pocket-evolution/src/sim/terrain-art.js';
import {
  TICK_SECONDS,
  addSpecies,
  advance,
  closestOrganism,
  createWorld,
  findLivingDescendants,
  introduceSpecies,
  killOrganism,
  lineageFor,
  paintWorld,
  populationBySpecies,
  queryRadius,
  rebuildGrid,
  recordSample,
  setPopulationLimit,
  speciesById,
  stepWorld,
  triggerWorldEvent,
} from '../../apps/pocket-evolution/src/sim/world.js';
import {
  CHALLENGES,
  challengeSetup,
  createChallengeState,
  updateChallenge,
} from '../../apps/pocket-evolution/src/sim/challenges.js';
import {
  base64ToBytes,
  bytesToBase64,
  deserializeWorld,
  parseWorldJson,
  serializeWorld,
  worldToJson,
} from '../../apps/pocket-evolution/src/sim/serialize.js';
import { buildSpeciesTree, eventTimeline, seriesFromHistory } from '../../apps/pocket-evolution/src/sim/analytics.js';
import { STRINGS } from '../../apps/pocket-evolution/src/strings.js';

const flatWorld = (seed = 7, climate = 18, limit = 80) => {
  const world = createWorld({ width: 48, height: 64, seed, climate, populationLimit: limit });
  world.elevation.fill(112);
  world.moisture.fill(182);
  world.fertility.fill(190);
  world.heat.fill(0);
  world.biomass.fill(180);
  world.waterLevel = 0.3;
  world.baseWaterLevel = 0.3;
  world.climate = climate;
  world.climateBase = climate;
  recordSample(world);
  return world;
};

const testDefinition = (name: string, overrides: any = {}, extra: any = {}) => ({
  name,
  shape: extra.shape || 'teardrop',
  primary: extra.primary || '#8df7c0',
  secondary: extra.secondary || '#38d9ff',
  reproduction: extra.reproduction || 'asexual',
  mutationRate: extra.mutationRate == null ? 0 : extra.mutationRate,
  genome: { ...DEFAULT_GENOME, ...overrides },
  origin: 'test',
});

const addPopulation = (world: any, name: string, genome: any, count = 4, options: any = {}) =>
  introduceSpecies(world, testDefinition(name, genome), count, { spread: 3, recordSample: false, ...options });

const finiteOrganism = (org: any) =>
  Number.isFinite(org.x) &&
  Number.isFinite(org.y) &&
  Number.isFinite(org.energy) &&
  Number.isFinite(org.health) &&
  Number.isFinite(org.age) &&
  Number.isFinite(org.heading) &&
  Number.isFinite(org.genome.size) &&
  org.health >= 0 &&
  org.energy >= 0;

describe('Pocket Evolution deterministic random numbers', () => {
  test('a seed reproduces the same stream and restores from state', () => {
    const a = createRng(1234);
    const b = createRng(1234);
    const first = Array.from({ length: 20 }, () => a.next());
    const second = Array.from({ length: 20 }, () => b.next());
    expect(first).toEqual(second);
    const state = a.getState();
    const more = a.next();
    a.setState(state);
    expect(a.next()).toBe(more);
  });

  test('text seeds, forks and gaussian draws stay finite and distinct', () => {
    expect(seedFromText('moss-173')).toBe(seedFromText('moss-173'));
    expect(seedFromText('moss-173')).not.toBe(seedFromText('moss-174'));
    const rng = createRng(seedFromText('moss-173'));
    const fork = rng.fork(3);
    expect(fork.next()).not.toBe(rng.next());
    for (let i = 0; i < 200; i += 1) {
      expect(Number.isFinite(rng.gaussian())).toBe(true);
      expect(rng.next()).toBeGreaterThanOrEqual(0);
      expect(rng.next()).toBeLessThan(1);
    }
  });
});

describe('Pocket Evolution genome', () => {
  test('every biological gene is present, bounded and clamped', () => {
    const required = [
      'size', 'speed', 'vision', 'metabolism', 'aggression', 'fertility', 'lifespan',
      'defense', 'camouflage', 'intelligence', 'tolerance', 'diet',
    ];
    for (const key of required) expect(GENE_BY_KEY[key]).toBeDefined();
    expect(GENE_BY_KEY.thermalOptimum).toBeDefined();
    expect(GENES).toHaveLength(13);
    const genome = sanitizeGenome({ size: 99, speed: -5, vision: NaN, diet: 3 });
    for (const gene of GENES) {
      expect(genome[gene.key]).toBeGreaterThanOrEqual(gene.min);
      expect(genome[gene.key]).toBeLessThanOrEqual(gene.max);
    }
    expect(genome.size).toBe(GENE_BY_KEY.size.max);
    expect(genome.speed).toBe(GENE_BY_KEY.speed.min);
    expect(genome.vision).toBe(GENE_BY_KEY.vision.defaultValue);
  });

  test('mutations are heritable, clamped and not biased toward improvement', () => {
    const rng = createRng(88);
    const base = createGenome({ ...DEFAULT_GENOME, speed: 1, size: 1 });
    const result = mutateGenome(base, 0.5, rng);
    expect(Object.keys(result.genome).sort()).toEqual(GENES.map((gene) => gene.key).sort());
    for (const gene of GENES) {
      expect(result.genome[gene.key]).toBeGreaterThanOrEqual(gene.min);
      expect(result.genome[gene.key]).toBeLessThanOrEqual(gene.max);
    }
    expect(result.mutations.length).toBeGreaterThan(0);
    expect(result.mutations.every((mutation: any) => GENE_BY_KEY[mutation.gene])).toBe(true);
    const none = mutateGenome(base, 0, rng);
    expect(none.genome).toEqual(sanitizeGenome(base));
    expect(none.mutations).toHaveLength(0);
    let total = 0;
    const count = 400;
    for (let i = 0; i < count; i += 1) {
      const draw = createRng(i + 1);
      const outcome = mutateGenome(createGenome({ ...DEFAULT_GENOME, size: 1 }), 0.4, draw);
      total += outcome.genome.size - 1;
    }
    expect(Math.abs(total / count)).toBeLessThan(0.06);
  });

  test('crossover takes each gene from one parent and preserves valid ranges', () => {
    const a = createGenome({ ...DEFAULT_GENOME, size: 1.8, speed: 1.7, diet: 0.9 });
    const b = createGenome({ ...DEFAULT_GENOME, size: 0.5, speed: 0.4, diet: 0.1 });
    const child = crossoverGenome(a, b, createRng(5));
    expect([a.size, b.size]).toContain(child.size);
    expect([a.speed, b.speed]).toContain(child.speed);
    expect([a.diet, b.diet]).toContain(child.diet);
    expect(sanitizeGenome(child)).toEqual(child);
  });

  test('every advantage carries a real cost', () => {
    const base = phenotype(DEFAULT_GENOME);
    const large = phenotype({ ...DEFAULT_GENOME, size: 2 });
    const fast = phenotype({ ...DEFAULT_GENOME, speed: 1.8 });
    const eyes = phenotype({ ...DEFAULT_GENOME, vision: 2 });
    const fertile = phenotype({ ...DEFAULT_GENOME, fertility: 1.8 });
    const armored = phenotype({ ...DEFAULT_GENOME, defense: 0.9 });
    const hidden = phenotype({ ...DEFAULT_GENOME, camouflage: 0.9 });
    const fierce = phenotype({ ...DEFAULT_GENOME, aggression: 1 });
    const hotBlooded = phenotype({ ...DEFAULT_GENOME, metabolism: 1.8 });
    const ancient = phenotype({ ...DEFAULT_GENOME, lifespan: 1.8 });
    const clever = phenotype({ ...DEFAULT_GENOME, intelligence: 2 });
    const hardy = phenotype({ ...DEFAULT_GENOME, tolerance: 1 });
    const tropical = phenotype({ ...DEFAULT_GENOME, thermalOptimum: 0.95 });
    const meat = phenotype({ ...DEFAULT_GENOME, diet: 1 });
    expect(large.maxEnergy).toBeGreaterThan(base.maxEnergy);
    expect(large.basal).toBeGreaterThan(base.basal);
    expect(large.speed).toBeLessThan(base.speed);
    expect(fast.speed).toBeGreaterThan(base.speed);
    expect(fast.moveCost).toBeGreaterThan(base.moveCost);
    expect(eyes.visionRange).toBeGreaterThan(base.visionRange);
    expect(eyes.basal).toBeGreaterThan(base.basal);
    expect(fertile.maxEnergy).toBeLessThan(base.maxEnergy);
    expect(fertile.reproductionCooldown).toBeLessThan(base.reproductionCooldown);
    expect(armored.maxHealth).toBeGreaterThan(base.maxHealth);
    expect(armored.speed).toBeLessThan(base.speed);
    expect(hidden.camouflaged).toBeGreaterThan(base.camouflaged);
    expect(hidden.visionRange).toBeLessThan(base.visionRange);
    expect(hidden.speed).toBeLessThan(base.speed);
    expect(fierce.basal).toBeGreaterThan(base.basal);
    expect(hotBlooded.basal).toBeGreaterThan(base.basal);
    expect(ancient.lifespan).toBeGreaterThan(base.lifespan);
    expect(ancient.basal).toBeGreaterThan(base.basal);
    expect(clever.decisionInterval).toBeLessThan(base.decisionInterval);
    expect(clever.basal).toBeGreaterThan(base.basal);
    expect(hardy.thermalHalfWidth).toBeGreaterThan(base.thermalHalfWidth);
    expect(hardy.maxEnergy).toBeLessThan(base.maxEnergy);
    expect(tropical.thermalOptimum).toBeGreaterThan(base.thermalOptimum);
    expect(meat.plantEfficiency).toBeLessThan(base.plantEfficiency);
    expect(meat.huntDrive).toBeGreaterThan(base.huntDrive);
    expect(dietClass({ ...DEFAULT_GENOME, diet: 0.9 })).toBe('carnivore');
    expect(dietClass({ ...DEFAULT_GENOME, diet: 0.5 })).toBe('omnivore');
    expect(dietClass({ ...DEFAULT_GENOME, diet: 0.1 })).toBe('herbivore');
  });

  test('the phenotype has no hidden species bonus', () => {
    const genome = { ...DEFAULT_GENOME, size: 1.37, speed: 1.21, diet: 0.62 };
    const first = phenotype(genome);
    const second = phenotype({ ...genome });
    for (const key of Object.keys(first)) {
      if (key === 'genome') continue;
      expect(second[key]).toEqual(first[key]);
    }
  });

  test('genetic distance and diversity remain in [0, 1]', () => {
    const a = createGenome(DEFAULT_GENOME);
    const b = createGenome({ ...DEFAULT_GENOME, size: 2.2, diet: 1, thermalOptimum: 0 });
    const distance = genomeDistance(a, b);
    expect(distance).toBeGreaterThan(0);
    expect(distance).toBeLessThanOrEqual(1);
    expect(genomeDistance(a, a)).toBe(0);
    const diversity = geneticDiversity([a, b, createGenome({ ...DEFAULT_GENOME, vision: 2 })]);
    expect(diversity).toBeGreaterThan(0);
    expect(diversity).toBeLessThanOrEqual(1);
    expect(geneticDiversity([a])).toBe(0);
  });

  test('thermal stress measures distance outside the comfort band', () => {
    const org = { thermalOptimum: 18, thermalHalfWidth: 8 };
    expect(thermalStress(org, 25)).toBe(0);
    expect(thermalStress(org, 30)).toBe(4);
    expect(thermalStress(org, 5)).toBe(5);
  });
});

describe('Pocket Evolution species', () => {
  test('presets provide seven distinct, valid starting strategies', () => {
    expect(SPECIES_PRESETS.map((preset) => preset.id)).toEqual([
      'fast-runner', 'giant-herbivore', 'apex-predator', 'swarm', 'survivor', 'generalist', 'primordial',
    ]);
    for (const preset of SPECIES_PRESETS) {
      expect(preset.genome).toEqual(sanitizeGenome(preset.genome));
      expect(preset.primary).toMatch(/^#[0-9a-f]{6}$/i);
      expect(preset.secondary).toMatch(/^#[0-9a-f]{6}$/i);
    }
    expect(phenotype(SPECIES_PRESETS.find((p) => p.id === 'fast-runner')!.genome).speed).toBeGreaterThan(
      phenotype(SPECIES_PRESETS.find((p) => p.id === 'giant-herbivore')!.genome).speed,
    );
    expect(dietClass(SPECIES_PRESETS.find((p) => p.id === 'apex-predator')!.genome)).toBe('carnivore');
  });

  test('generated names are stable for a seed and do not duplicate a living name', () => {
    const nameA = generatedSpeciesName({ ...DEFAULT_GENOME, speed: 1.8 }, createRng(9), []);
    const nameB = generatedSpeciesName({ ...DEFAULT_GENOME, speed: 1.8 }, createRng(9), []);
    expect(nameA).toBe(nameB);
    const unique = generatedSpeciesName({ ...DEFAULT_GENOME, speed: 1.8 }, createRng(9), [nameA]);
    expect(unique).not.toBe(nameA);
  });
});

describe('Pocket Evolution terrain and resources', () => {
  test('world generation is deterministic, passable and varied', () => {
    const a = generateTerrain(64, 96, 1234, { topology: 'balanced' });
    const b = generateTerrain(64, 96, 1234, { topology: 'balanced' });
    expect(a.elevation).toEqual(b.elevation);
    expect(a.moisture).toEqual(b.moisture);
    expect(a.fertility).toEqual(b.fertility);
    expect(a.biomass).toEqual(b.biomass);
    expect(a.heat).toEqual(b.heat);
    let land = 0;
    let water = 0;
    for (let i = 0; i < a.elevation.length; i += 1) {
      if (a.elevation[i] / 255 < a.waterLevel) water += 1;
      else land += 1;
    }
    expect(land).toBeGreaterThan(water * 2);
    expect(water).toBeGreaterThan(0);
    const world = { ...a, width: 64, height: 96, heat: a.heat, waterLevel: a.waterLevel, climate: a.climate };
    expect(tileTemperature(world as any, 0)).toBeCloseTo(a.climate + (0.5 - a.elevation[0] / 255) * 8, 1);
    const mountain = a.elevation.findIndex((value) => value / 255 > 0.79);
    if (mountain >= 0) expect(passable(world as any, mountain)).toBe(false);
    const deep = a.elevation.findIndex((value) => value / 255 < a.waterLevel - 0.085);
    if (deep >= 0) expect(isDeepWater(world as any, deep)).toBe(true);
  });

  test('plants regrow on fertile land and drought slows them', () => {
    const wet = flatWorld(44, 18);
    wet.biomass.fill(0);
    wet.fertility.fill(230);
    wet.moisture.fill(220);
    const dry = flatWorld(44, 18);
    dry.biomass.fill(0);
    dry.fertility.fill(230);
    dry.moisture.fill(220);
    triggerWorldEvent(dry, 'drought', {});
    const wetBefore = averageBiomass(wet).total;
    const dryBefore = averageBiomass(dry).total;
    advance(wet, 220);
    advance(dry, 220);
    expect(averageBiomass(wet).total).toBeGreaterThan(wetBefore);
    expect(averageBiomass(dry).total).toBeGreaterThan(dryBefore);
    expect(averageBiomass(wet).total).toBeGreaterThan(averageBiomass(dry).total);
  });

  test('entity interaction leaves plants, nutrients and corpses in the same rules', () => {
    const world = flatWorld(77, 18);
    world.biomass.fill(120);
    world.modifiers.plant = 0;
    const species = addPopulation(world, 'Grazer', { diet: 0.05, size: 0.9 }, 2);
    const org = world.organisms[0];
    org.x = 24;
    org.y = 32;
    org.energy = org.maxEnergy * 0.4;
    org.thinkAt = 0;
    advance(world, 80);
    expect(world.counters.meals).toBeGreaterThan(0);
    expect(org.meals).toBeGreaterThan(0);
    killOrganism(world, org, 'removed');
    recordSample(world);
    expect(speciesById(world, species.id).liveCount).toBeLessThan(2);
    expect(world.fertility[Math.floor(org.y) * world.width + Math.floor(org.x)]).toBeGreaterThanOrEqual(190);
  });
});

describe('Pocket Evolution organisms', () => {
  test('metabolism consumes energy and starvation is possible', () => {
    const world = flatWorld(2, 18, 30);
    world.biomass.fill(0);
    world.fertility.fill(0);
    world.modifiers.plant = 0;
    const species = addPopulation(world, 'Starver', { diet: 0.05 }, 1);
    const org = world.organisms[0];
    org.thinkAt = 1e9;
    org.reproduceAt = 1e9;
    const before = org.energy;
    advance(world, 260);
    expect(org.energy).toBeLessThan(before);
    expect(org.energy).toBeGreaterThanOrEqual(0);
    expect(world.organisms.length).toBe(1);
    expect(org.alive || species.liveCount === 0).toBe(true);
  });

  test('an asexual adult reproduces, pays energy and transmits its genome', () => {
    const world = flatWorld(3, 18, 20);
    world.biomass.fill(220);
    const species = addPopulation(world, 'Divider', { size: 1, speed: 0.8, fertility: 1.2 }, 1);
    const parent = world.organisms[0];
    parent.age = parent.maturity + 1;
    parent.energy = parent.maxEnergy;
    parent.health = parent.maxHealth;
    parent.reproduceAt = 0;
    parent.thinkAt = 0;
    const beforeEnergy = parent.energy;
    advance(world, 45);
    expect(world.organisms.length).toBeGreaterThan(1);
    const child = world.organisms.find((entry: any) => entry.id !== parent.id)!;
    expect(child.parentA).toBe(parent.id);
    expect(child.generation).toBe(parent.generation + 1);
    expect(child.genome).toEqual(parent.genome);
    expect(parent.energy).toBeLessThan(beforeEnergy);
    expect(parent.offspring).toBe(1);
    expect(species.liveCount).toBe(2);
  });

  test('sexual reproduction requires a mate and crosses genomes', () => {
    const world = flatWorld(4, 18, 30);
    world.biomass.fill(220);
    const species = introduceSpecies(
      world,
      testDefinition('Crosser', { size: 1.1, speed: 0.9, diet: 0.08 }, { reproduction: 'sexual', mutationRate: 0 }),
      2,
      { spread: 1, recordSample: false },
    );
    const p1 = world.organisms[0];
    const p2 = world.organisms[1];
    for (const org of [p1, p2]) {
      org.x = 24;
      org.y = 32;
      org.age = org.maturity + 1;
      org.energy = org.maxEnergy;
      org.health = org.maxHealth;
      org.reproduceAt = 0;
      org.thinkAt = 0;
    }
    p1.genome = { ...p1.genome, size: 2.1 };
    p2.genome = { ...p2.genome, size: 0.5 };
    const energyA = p1.energy;
    const energyB = p2.energy;
    advance(world, 150);
    const child = world.organisms.find((org: any) => org.parentB != null);
    expect(species.reproduction).toBe('sexual');
    expect(child).toBeDefined();
    expect(child!.parentA).toBe(p1.id);
    expect(child!.parentB).toBe(p2.id);
    expect([p1.genome.size, p2.genome.size]).toContain(child!.genome.size);
    expect(p1.energy).toBeLessThan(energyA);
    expect(p2.energy).toBeLessThan(energyB);
    expect(p1.offspring + p2.offspring).toBeGreaterThanOrEqual(2);
  });

  test('predation damages, kills and feeds a carnivore', () => {
    const world = flatWorld(5, 18, 40);
    world.biomass.fill(220);
    const herbivoreSpecies = addPopulation(world, 'Prey', { size: 0.9, speed: 0.6, defense: 0.1, diet: 0.03 }, 1);
    const predatorSpecies = addPopulation(world, 'Hunter', { size: 1.4, speed: 1.5, vision: 1.5, aggression: 1, diet: 0.98 }, 1);
    const prey = world.organisms.find((org: any) => org.speciesId === herbivoreSpecies.id)!;
    const predator = world.organisms.find((org: any) => org.speciesId === predatorSpecies.id)!;
    prey.x = 24;
    prey.y = 32;
    prey.health = prey.maxHealth * 0.28;
    prey.energy = 1;
    prey.thinkAt = 1e9;
    predator.x = 26;
    predator.y = 32;
    predator.energy = predator.maxEnergy * 0.35;
    predator.thinkAt = 0;
    predator.attackAt = 0;
    const before = predator.energy;
    advance(world, 100);
    expect(world.counters.attacks).toBeGreaterThan(0);
    expect(prey.alive).toBe(false);
    expect(world.archive.some((entry: any) => entry.id === prey.id && entry.deathCause === 'predation')).toBe(true);
    expect(predator.kills).toBeGreaterThan(0);
    expect(predator.energy).toBeGreaterThanOrEqual(before);
  });

  test('population limits stop births even when every adult is ready', () => {
    const world = flatWorld(6, 18, 20);
    world.biomass.fill(240);
    setPopulationLimit(world, 20);
    const species = addPopulation(world, 'Packed', { fertility: 1.8, size: 0.6 }, 20);
    for (const org of world.organisms) {
      org.age = org.maturity + 1;
      org.energy = org.maxEnergy;
      org.health = org.maxHealth;
      org.reproduceAt = 0;
      org.thinkAt = 0;
    }
    advance(world, 120);
    expect(world.organisms.length).toBeLessThanOrEqual(20);
    expect(species.liveCount).toBeLessThanOrEqual(20);
  });

  test('thermal adaptation changes which lineage survives a hot or cold world', () => {
    const run = (climate: number) => {
      const world = flatWorld(61, climate, 60);
      world.biomass.fill(255);
      const cold = addPopulation(world, 'Cold lineage', { thermalOptimum: 0.15, tolerance: 0.3, speed: 0.5, fertility: 0.8 }, 8);
      const warm = addPopulation(world, 'Warm lineage', { thermalOptimum: 0.9, tolerance: 0.3, speed: 0.5, fertility: 0.8 }, 8);
      advance(world, 1100);
      const living = world.organisms;
      const averageThermal = living.length
        ? living.reduce((sum: number, org: any) => sum + org.genome.thermalOptimum, 0) / living.length
        : 0;
      return {
        cold: speciesById(world, cold.id).liveCount,
        warm: speciesById(world, warm.id).liveCount,
        temperature: world.climate,
        averageThermal,
        population: living.length,
      };
    };
    const coldWorld = run(5);
    const hotWorld = run(35);
    expect(coldWorld.temperature).toBe(5);
    expect(hotWorld.temperature).toBe(35);
    expect(coldWorld.cold).toBeGreaterThan(coldWorld.warm);
    expect(hotWorld.warm).toBeGreaterThan(hotWorld.cold);
    expect(coldWorld.population).toBeGreaterThan(0);
    expect(hotWorld.population).toBeGreaterThan(0);
    expect(coldWorld.averageThermal).toBeLessThan(hotWorld.averageThermal);
  });

  test('food availability changes births and population growth', () => {
    const run = (rich: boolean) => {
      const world = flatWorld(71, 19, 80);
      if (rich) {
        world.biomass.fill(255);
        triggerWorldEvent(world, 'abundance', {});
      } else {
        world.biomass.fill(3);
        world.fertility.fill(20);
        world.moisture.fill(30);
        triggerWorldEvent(world, 'foodShortage', {});
        triggerWorldEvent(world, 'drought', {});
      }
      addPopulation(world, rich ? 'Rich grazer' : 'Poor grazer', { diet: 0.05, fertility: 1.2, size: 0.8 }, 14);
      advance(world, 1700);
      return { population: world.organisms.length, births: world.counters.births, deaths: world.counters.deaths, food: world.food };
    };
    const rich = run(true);
    const poor = run(false);
    expect(rich.births).toBeGreaterThan(poor.births);
    expect(rich.population).toBeGreaterThanOrEqual(poor.population);
  });
});

describe('Pocket Evolution world integrity', () => {
  test('same seed and actions replay exactly', () => {
    const run = () => {
      const world = flatWorld(99, 18, 70);
      world.biomass.fill(220);
      addPopulation(world, 'Grazer', { diet: 0.08, speed: 1, size: 1 }, 8);
      addPopulation(world, 'Hunter', { diet: 0.9, speed: 1.4, size: 1.4, aggression: 0.8 }, 3);
      advance(world, 700);
      return world;
    };
    const a = run();
    const b = run();
    expect(a.tick).toBe(b.tick);
    expect(a.time).toBe(b.time);
    expect(a.rng.getState()).toBe(b.rng.getState());
    expect(a.organisms.length).toBe(b.organisms.length);
    for (let i = 0; i < a.organisms.length; i += 1) {
      const left = a.organisms[i];
      const right = b.organisms[i];
      expect(left.id).toBe(right.id);
      expect(left.x).toBeCloseTo(right.x, 10);
      expect(left.y).toBeCloseTo(right.y, 10);
      expect(left.energy).toBeCloseTo(right.energy, 10);
      expect(left.health).toBeCloseTo(right.health, 10);
      expect(left.genome).toEqual(right.genome);
    }
  });

  test('invalid numerical values never enter the population', () => {
    const world = flatWorld(101, 19, 90);
    world.biomass.fill(230);
    addPopulation(world, 'Grazer', { diet: 0.07, speed: 1.1, size: 1 }, 12);
    addPopulation(world, 'Hunter', { diet: 0.92, speed: 1.4, size: 1.3, aggression: 0.9 }, 4);
    advance(world, 1600);
    expect(world.organisms.length).toBeLessThanOrEqual(90);
    expect(world.organisms.length).toBeGreaterThan(0);
    for (const org of world.organisms) {
      expect(finiteOrganism(org)).toBe(true);
      expect(org.health).toBeLessThanOrEqual(org.maxHealth + 1e-9);
      expect(org.energy).toBeLessThanOrEqual(org.maxEnergy + 1e-9);
      for (const gene of GENES) {
        expect(org.genome[gene.key]).toBeGreaterThanOrEqual(gene.min);
        expect(org.genome[gene.key]).toBeLessThanOrEqual(gene.max);
      }
    }
    expect(Number.isFinite(world.climate)).toBe(true);
    expect(Number.isFinite(world.time)).toBe(true);
    expect(Number.isFinite(world.food)).toBe(true);
  });

  test('generations advance and genetic diversity persists', () => {
    const world = flatWorld(202, 19, 100);
    world.biomass.fill(240);
    addPopulation(world, 'Lineage', { diet: 0.05, fertility: 1.3, size: 0.8, speed: 1 }, 18);
    advance(world, 2200);
    expect(world.maxGeneration).toBeGreaterThan(1);
    expect(world.counters.births).toBeGreaterThan(10);
    expect(world.lastSample.diversity).toBeGreaterThan(0);
    const genomes = world.organisms.slice(0, 24).map((org: any) => org.genome);
    expect(geneticDiversity(genomes)).toBeGreaterThan(0);
  });

  test('extinction is a real outcome and is recorded', () => {
    const world = flatWorld(303, 18, 40);
    const species = addPopulation(world, 'Doomed', { diet: 0.05 }, 3);
    for (const org of [...world.organisms]) killOrganism(world, org, 'starvation');
    recordSample(world);
    expect(speciesById(world, species.id).liveCount).toBe(0);
    expect(speciesById(world, species.id).extinctAt).not.toBeNull();
    expect(world.history.events.some((event: any) => event.type === 'extinction' && event.speciesId === species.id)).toBe(true);
  });

  test('spatial queries only return nearby organisms', () => {
    const world = flatWorld(404, 18, 40);
    const species = addPopulation(world, 'Grid', { diet: 0.05 }, 4);
    const a = world.organisms[0];
    const b = world.organisms[1];
    const far = world.organisms[2];
    a.x = 10;
    a.y = 10;
    b.x = 12;
    b.y = 10;
    far.x = 40;
    far.y = 50;
    rebuildGrid(world);
    const count = queryRadius(world, 11, 10, 3);
    const ids = Array.from({ length: count }, (_, index) => world.organisms[world.queryOut[index]].id);
    expect(ids).toContain(a.id);
    expect(ids).toContain(b.id);
    expect(ids).not.toContain(far.id);
    expect(closestOrganism(world, 10.5, 10.5, 2)!.id).toBe(a.id);
    expect(species.liveCount).toBe(4);
  });

  test('editor changes terrain and can remove life without touching unrelated organisms', () => {
    const world = flatWorld(505, 18, 40);
    const species = addPopulation(world, 'Paint', { diet: 0.05 }, 3);
    const org = world.organisms[0];
    org.x = 20;
    org.y = 20;
    const before = world.elevation[20 * world.width + 20];
    paintWorld(world, 'water', 20, 20, 3, { resample: false });
    expect(world.elevation[20 * world.width + 20]).not.toBe(before);
    expect(isDeepWater(world, 20 * world.width + 20)).toBe(true);
    const removed = paintWorld(world, 'remove', 20, 20, 4);
    expect(removed).toBeGreaterThan(0);
    expect(species.liveCount).toBeLessThan(3);
    expect(world.organisms.length).toBeLessThan(3);
  });
});

describe('Pocket Evolution persistence', () => {
  test('base64 helpers round-trip arbitrary bytes without leaking bits', () => {
    for (let length = 0; length < 40; length += 1) {
      const bytes = new Uint8Array(length);
      for (let i = 0; i < length; i += 1) bytes[i] = (i * 37 + length) & 255;
      const encoded = bytesToBase64(bytes);
      expect(base64ToBytes(encoded)).toEqual(bytes);
    }
    expect(base64ToBytes('not base64!')).toBeNull();
  });

  test('save and load preserve terrain, genomes, history and RNG state', () => {
    const world = flatWorld(606, 19, 60);
    world.biomass.fill(220);
    addPopulation(world, 'Save grazer', { diet: 0.06, speed: 1.1, size: 0.9 }, 8);
    advance(world, 130);
    const snapshot = serializeWorld(world, { savedAt: 123 });
    const copy = deserializeWorld(snapshot);
    expect(copy.width).toBe(world.width);
    expect(copy.height).toBe(world.height);
    expect(copy.tick).toBe(world.tick);
    expect(copy.time).toBe(world.time);
    expect(copy.rng.getState()).toBe(world.rng.getState());
    expect(copy.organisms.length).toBe(world.organisms.length);
    expect(copy.species.length).toBe(world.species.length);
    expect(copy.history.samples.length).toBe(world.history.samples.length);
    expect(copy.elevation).toEqual(world.elevation);
    expect(copy.biomass).toEqual(world.biomass);
    for (let i = 0; i < copy.organisms.length; i += 1) {
      expect(copy.organisms[i].genome).toEqual(world.organisms[i].genome);
      expect(copy.organisms[i].x).toBeCloseTo(world.organisms[i].x, 8);
      expect(copy.organisms[i].energy).toBeCloseTo(world.organisms[i].energy, 8);
    }
    advance(world, 80);
    advance(copy, 80);
    expect(copy.tick).toBe(world.tick);
    expect(copy.rng.getState()).toBe(world.rng.getState());
    expect(copy.organisms.length).toBe(world.organisms.length);
    for (let i = 0; i < world.organisms.length; i += 1) {
      expect(copy.organisms[i].x).toBeCloseTo(world.organisms[i].x, 8);
      expect(copy.organisms[i].y).toBeCloseTo(world.organisms[i].y, 8);
      expect(copy.organisms[i].energy).toBeCloseTo(world.organisms[i].energy, 8);
    }
  });

  test('JSON import rejects malformed, foreign and oversized data without throwing', () => {
    expect(parseWorldJson('no').ok).toBe(false);
    expect(parseWorldJson('{"format":"other"}').ok).toBe(false);
    expect(parseWorldJson('{"format":"pocket-evolution-world","version":99}').ok).toBe(false);
    const world = flatWorld(707, 18, 30);
    const json = worldToJson(world);
    const parsed = parseWorldJson(json);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.world.width).toBe(world.width);
      expect(parsed.world.name).toBe(world.name);
    }
  });

  test('lineage stays inspectable after death and finds living descendants', () => {
    const world = flatWorld(808, 18, 60);
    world.biomass.fill(230);
    const species = addPopulation(world, 'Family', { fertility: 1.5, size: 0.8 }, 1);
    const parent = world.organisms[0];
    parent.age = parent.maturity + 1;
    parent.energy = parent.maxEnergy;
    parent.health = parent.maxHealth;
    parent.reproduceAt = 0;
    parent.thinkAt = 0;
    advance(world, 100);
    const child = world.organisms.find((org: any) => org.parentA === parent.id);
    expect(child).toBeDefined();
    killOrganism(world, parent, 'age');
    recordSample(world);
    const lineage = lineageFor(world, parent.id);
    expect(lineage).not.toBeNull();
    expect(lineage!.living).toBe(false);
    expect(lineage!.record.deathCause).toBe('age');
    expect(findLivingDescendants(world, parent.id).length).toBeGreaterThan(0);
    expect(lineageFor(world, 999999)).toBeNull();
    expect(species.liveCount).toBeGreaterThan(0);
  });
});

describe('Pocket Evolution analytics and challenges', () => {
  test('history series and species trees have finite coordinates', () => {
    const world = flatWorld(909, 18, 70);
    world.biomass.fill(220);
    addPopulation(world, 'Chart', { diet: 0.05, fertility: 1.3 }, 10);
    advance(world, 500);
    const population = seriesFromHistory(world.history, 'population');
    expect(population.length).toBeGreaterThan(0);
    expect(population.every((point: any) => Number.isFinite(point.x) && Number.isFinite(point.y))).toBe(true);
    const tree = buildSpeciesTree(world);
    expect(tree.nodes.length).toBeGreaterThan(0);
    expect(tree.edges.every((edge: any) => Number.isFinite(edge.x1) && Number.isFinite(edge.y1))).toBe(true);
    expect(eventTimeline(world).length).toBeGreaterThanOrEqual(0);
    expect(populationBySpecies(world as any).every((entry) => Number.isFinite(entry.count))).toBe(true);
  });

  test('challenge definitions provide valid setups and evaluations', () => {
    expect(CHALLENGES).toHaveLength(7);
    for (const challenge of CHALLENGES) {
      const setup = challengeSetup(challenge.id);
      expect(setup).not.toBeNull();
      expect(setup.species.length).toBeGreaterThan(0);
      expect(setup.populationLimit).toBeGreaterThanOrEqual(100);
      const world = createWorld({
        width: 72,
        height: 108,
        seed: 1000 + challenge.number.charCodeAt(0),
        topology: setup.terrain.topology,
        climate: setup.terrain.climate,
        populationLimit: setup.populationLimit,
      });
      for (const entry of setup.species) {
        const base = presetDefinition(entry.preset);
        introduceSpecies(
          world,
          {
            ...base,
            name: entry.preset,
            mutationRate: entry.mutationRate == null ? base.mutationRate : entry.mutationRate,
            genome: { ...base.genome, ...(entry.genome || {}) },
          },
          entry.count,
          { recordSample: false, spread: 7 },
        );
      }
      for (const preEvent of setup.preEvents || []) {
        if (preEvent.delay) continue;
        const options: any = {};
        if (preEvent.type === 'meteor') {
          options.radiusScale = preEvent.radiusScale || 0.08;
          options.center = { x: world.width * (preEvent.center?.x || 0.5), y: world.height * (preEvent.center?.y || 0.5) };
        }
        triggerWorldEvent(world, preEvent.type, options);
      }
      recordSample(world);
      expect(world.organisms.length).toBeGreaterThan(0);
      expect(world.species.length).toBeGreaterThan(0);
      expect(world.organisms.every((org: any) => Number.isFinite(org.x) && Number.isFinite(org.energy))).toBe(true);
    }
    const world = flatWorld(1001, 18, 60);
    world.challenge = createChallengeState('hundred-generations', 0);
    addPopulation(world, 'Hundredth generation', { diet: 0.05 }, 2);
    world.maxGeneration = 100;
    const result = updateChallenge(world);
    expect(result.complete).toBe(true);
    expect(world.challenge.status).toBe('complete');

    const balance = flatWorld(1002, 18, 60);
    balance.challenge = createChallengeState('balanced-world', 0);
    balance.time = 30;
    addPopulation(balance, 'Plants', { diet: 0.05 }, 15);
    addPopulation(balance, 'Meat', { diet: 0.95 }, 3);
    balance.challenge.flags.balanceSince = 0;
    const balanceResult = updateChallenge(balance);
    expect(balanceResult.complete).toBe(true);
    expect(balance.challenge.status).toBe('complete');
  });

  test('the English and Korean string tables stay in step', () => {
    const en = Object.keys(STRINGS.en).sort();
    const ko = Object.keys(STRINGS.ko).sort();
    expect(ko).toEqual(en);
    expect(en.every((key) => STRINGS.en[key] && STRINGS.ko[key])).toBe(true);
  });
});

describe('Pocket Evolution macro ecology', () => {
  test('a seeded multi-generation run does not collapse or overflow', () => {
    for (const seed of [11, 22, 33]) {
      const world = createWorld({ width: 72, height: 108, seed, populationLimit: 120 });
      const starter = introduceSpecies(
        world,
        testDefinition('Seed grazer', { diet: 0.06, fertility: 1.25, size: 0.9, speed: 1 }, { mutationRate: 0.08 }),
        16,
        { spread: 12, recordSample: false },
      );
      introduceSpecies(
        world,
        testDefinition('Seed hunter', { diet: 0.92, size: 1.3, speed: 1.4, aggression: 0.8 }, { mutationRate: 0.05 }),
        4,
        { spread: 12, recordSample: false },
      );
      recordSample(world);
      advance(world, 1800);
      expect(world.organisms.length).toBeGreaterThan(0);
      expect(world.organisms.length).toBeLessThanOrEqual(120);
      expect(world.maxGeneration).toBeGreaterThan(0);
      expect(world.counters.births).toBeGreaterThan(0);
      expect(world.history.samples.length).toBeGreaterThan(10);
      expect(starter.liveCount).toBeGreaterThanOrEqual(0);
      for (const org of world.organisms) {
        expect(Number.isFinite(org.x)).toBe(true);
        expect(Number.isFinite(org.energy)).toBe(true);
      }
    }
  });
});

describe('Pocket Evolution population interaction', () => {
  test('predators reduce prey through the same spatial and energy rules', () => {
    const run = (withPredators: boolean) => {
      const world = flatWorld(1301, 19, 80);
      world.biomass.fill(240);
      const prey = addPopulation(world, 'Prey group', { diet: 0.04, fertility: 1.3, size: 0.8, defense: 0.15 }, 22, { spread: 8 });
      let predators: any = null;
      if (withPredators) {
        predators = addPopulation(world, 'Predator group', { diet: 0.95, size: 1.4, speed: 1.5, vision: 1.5, aggression: 0.9, fertility: 0.7 }, 5, { spread: 9 });
        for (const org of world.organisms.filter((entry: any) => entry.speciesId === predators.id)) {
          org.energy = org.maxEnergy * 0.42;
          org.thinkAt = 0;
        }
      }
      advance(world, 620);
      return {
        prey: speciesById(world, prey.id).liveCount,
        predators: predators ? speciesById(world, predators.id).liveCount : 0,
        attacks: world.counters.attacks,
        predationDeaths: world.archive.filter((entry: any) => entry.deathCause === 'predation').length,
      };
    };
    const noPredators = run(false);
    const withPredators = run(true);
    expect(withPredators.attacks).toBeGreaterThan(0);
    expect(withPredators.predationDeaths).toBeGreaterThan(0);
    expect(withPredators.prey).toBeLessThan(noPredators.prey);
    expect(withPredators.predators).toBeGreaterThanOrEqual(0);
  });
});

describe('Pocket Evolution environmental events', () => {
  test('a meteor reshapes terrain and damages local life', () => {
    const world = flatWorld(1201, 18, 40);
    world.biomass.fill(200);
    const species = addPopulation(world, 'Impact', { diet: 0.05, size: 1 }, 6);
    for (const [index, org] of world.organisms.entries()) {
      org.x = 20 + (index % 3) * 3;
      org.y = 28 + Math.floor(index / 3) * 3;
      org.health = org.maxHealth;
      org.energy = org.maxEnergy;
    }
    const before = world.elevation[30 * world.width + 24];
    triggerWorldEvent(world, 'meteor', { center: { x: 24, y: 30 }, radiusScale: 0.14 });
    expect(world.events.some((event: any) => event.type === 'meteor')).toBe(true);
    expect(world.elevation[30 * world.width + 24]).not.toBe(before);
    expect(world.biomass[30 * world.width + 24]).toBeLessThan(200);
    const harmed = world.organisms.some((org: any) => org.health < org.maxHealth || !org.alive);
    expect(harmed).toBe(true);
    expect(species.liveCount).toBeLessThanOrEqual(6);
  });

  test('flood raises the water line over low ground', () => {
    const world = flatWorld(1202, 18, 30);
    world.elevation.fill(70);
    world.baseWaterLevel = 0.22;
    world.waterLevel = 0.22;
    world.moisture.fill(220);
    world.fertility.fill(200);
    world.biomass.fill(180);
    triggerWorldEvent(world, 'flood', {});
    advance(world, 2);
    expect(world.waterLevel).toBeGreaterThan(0.22);
    const index = 20 * world.width + 20;
    expect(world.elevation[index] / 255).toBeLessThan(world.waterLevel);
    advance(world, 80);
    expect(world.events.some((event: any) => event.type === 'flood')).toBe(true);
  });

  test('disease spreads through a crowded population and can kill', () => {
    const world = flatWorld(1203, 18, 50);
    world.biomass.fill(220);
    const species = addPopulation(world, 'Crowd', { diet: 0.05, fertility: 0.5 }, 24, { spread: 1 });
    for (let index = 0; index < world.organisms.length; index += 1) {
      const org = world.organisms[index];
      org.x = 20 + (index % 6);
      org.y = 28 + Math.floor(index / 6);
      org.health = org.maxHealth * 0.08;
      org.energy = org.maxEnergy * 0.7;
      org.reproduceAt = 1e9;
    }
    triggerWorldEvent(world, 'disease', {});
    advance(world, 1100);
    const infected = world.organisms.some((org: any) => org.sick);
    const diseaseDeath = world.archive.some((entry: any) => entry.deathCause === 'disease');
    expect(infected || diseaseDeath).toBe(true);
    expect(species.liveCount).toBeLessThanOrEqual(24);
  });

  test('ice age and heat wave actually shift the climate', () => {
    const world = flatWorld(1204, 18, 30);
    const before = world.climate;
    triggerWorldEvent(world, 'iceAge', {});
    advance(world, 40);
    expect(world.climate).toBeLessThan(before);
    triggerWorldEvent(world, 'heatwave', {});
    advance(world, 40);
    expect(world.modifiers.active.length).toBeGreaterThan(0);
    expect(Number.isFinite(world.climate)).toBe(true);
  });
});


describe('Pocket Evolution terrain art', () => {
  test('sub-cell resolution is 4x4 by default, falls back to 3x3 for large worlds and stays under 1M pixels', () => {
    expect(terrainGridScale(112, 208)).toBe(4);
    expect(112 * 208 * 16).toBeLessThanOrEqual(600000);
    expect(terrainGridScale(220, 254)).toBe(3);
    expect(220 * 254 * 16).toBeGreaterThan(600000);
    for (const [width, height] of [[112, 208], [220, 254], [200, 280], [36, 48]] as const) {
      const k = terrainGridScale(width, height);
      expect(width * height * k * k).toBeLessThanOrEqual(1000000);
      expect(k === 4 || k === 3).toBe(true);
    }
    // The largest legal world (56,000 cells) is still within the pixel budget.
    expect(terrainGridScale(200, 280)).toBe(3);
    expect(200 * 280 * 9).toBeLessThanOrEqual(1000000);
  });

  test('sub-cell centre samples classify water and land exactly like isWater across seeds and topologies', () => {
    const topologies = ['balanced', 'islands', 'desert', 'tundra', 'flooded'];
    const palette = PALETTES.dark;
    const out = { r: 0, g: 0, b: 0, water: false };
    let total = 0;
    for (const seed of [3, 41, 907]) {
      for (const topology of topologies) {
        const world = generateTerrain(48, 64, seed, { topology });
        for (let y = 0; y < world.height; y += 1) {
          for (let x = 0; x < world.width; x += 1) {
            const index = y * world.width + x;
            terrainColorAt(world, x + 0.5, y + 0.5, palette, out);
            expect(out.water).toBe(isWater(world, index));
            total += 1;
          }
        }
      }
    }
    expect(total).toBe(3 * 5 * 48 * 64);
  });

  test('bilinear field sampling returns the exact cell value at cell centres and equal inputs give equal pixels', () => {
    const a = generateTerrain(48, 64, 1234, { topology: 'islands' });
    const b = generateTerrain(48, 64, 1234, { topology: 'islands' });
    for (let y = 0; y < a.height; y += 1) {
      for (let x = 0; x < a.width; x += 1) {
        const index = y * a.width + x;
        expect(sampleField(a.elevation, a.width, a.height, x + 0.5, y + 0.5)).toBe(a.elevation[index]);
        expect(sampleField(a.moisture, a.width, a.height, x + 0.5, y + 0.5)).toBe(a.moisture[index]);
        expect(sampleField(a.biomass, a.width, a.height, x + 0.5, y + 0.5)).toBe(a.biomass[index]);
      }
    }
    for (let i = 0; i < 400; i += 1) {
      const fx = ((i * 37) % 1900) / 40 + 0.013;
      const fy = ((i * 53) % 2500) / 40 + 0.017;
      for (const palette of [PALETTES.dark, PALETTES.light]) {
        const first = terrainColorAt(a, fx, fy, palette);
        const second = terrainColorAt(b, fx, fy, palette);
        expect(second).toEqual(first);
        expect(first.r).toBeGreaterThanOrEqual(0);
        expect(first.r).toBeLessThanOrEqual(255);
        expect(first.g).toBeGreaterThanOrEqual(0);
        expect(first.g).toBeLessThanOrEqual(255);
        expect(first.b).toBeGreaterThanOrEqual(0);
        expect(first.b).toBeLessThanOrEqual(255);
      }
    }
  });
});

describe('Pocket Evolution terrain paint consistency', () => {
  test('painted sub-cell pixels match terrainColorAt for both themes', () => {
    for (const topology of ['balanced', 'islands', 'flooded']) {
      const world = generateTerrain(48, 64, 77, { topology });
      const k = terrainGridScale(world.width, world.height);
      const width = world.width * k;
      const height = world.height * k;
      for (const palette of [PALETTES.dark, PALETTES.light]) {
        const data = new Uint8ClampedArray(width * height * 4);
        const info = paintTerrainImage(world, palette, data);
        expect(info.width).toBe(width);
        expect(info.height).toBe(height);
        for (let i = 0; i < 300; i += 1) {
          const sx = (i * 29) % width;
          const sy = (i * 47) % height;
          const expected = terrainColorAt(world, (sx + 0.5) / k, (sy + 0.5) / k, palette);
          const offset = (sy * width + sx) * 4;
          expect([data[offset], data[offset + 1], data[offset + 2], data[offset + 3]]).toEqual([expected.r, expected.g, expected.b, 255]);
        }
      }
    }
  });
});


describe('Pocket Evolution terrain region painting', () => {
  test('painting in horizontal strips produces the same pixels as one full paint', () => {
    const world = generateTerrain(48, 64, 77, { topology: 'islands' });
    const k = terrainGridScale(world.width, world.height);
    const width = world.width * k;
    const height = world.height * k;
    for (const palette of [PALETTES.dark, PALETTES.light]) {
      const full = new Uint8ClampedArray(width * height * 4);
      const strips = new Uint8ClampedArray(width * height * 4);
      paintTerrainImage(world, palette, full);
      const bandCount = 8;
      const rowsPerBand = Math.ceil(height / bandCount);
      for (let y = 0; y < height; y += rowsPerBand) {
        const h = Math.min(rowsPerBand, height - y);
        const info = paintTerrainImage(world, palette, strips, { x: 0, y, width, height: h });
        expect(info.paintWidth).toBe(width);
        expect(info.paintHeight).toBe(h);
      }
      expect(Buffer.compare(Buffer.from(strips), Buffer.from(full))).toBe(0);
    }
  });

  test('painting a sub-rectangle matches the full paint inside and leaves outside pixels untouched', () => {
    const world = generateTerrain(48, 64, 19, { topology: 'balanced' });
    const k = terrainGridScale(world.width, world.height);
    const width = world.width * k;
    const height = world.height * k;
    const palette = PALETTES.dark;
    const full = new Uint8ClampedArray(width * height * 4);
    paintTerrainImage(world, palette, full);
    const rect = { x: 37, y: 51, width: 123, height: 77 };
    const partial = new Uint8ClampedArray(width * height * 4).fill(127);
    const info = paintTerrainImage(world, palette, partial, rect);
    expect(info).toMatchObject({ x: rect.x, y: rect.y, paintWidth: rect.width, paintHeight: rect.height });
    for (let sy = 0; sy < height; sy += 1) {
      for (let sx = 0; sx < width; sx += 1) {
        const offset = (sy * width + sx) * 4;
        const inside = sx >= rect.x && sx < rect.x + rect.width && sy >= rect.y && sy < rect.y + rect.height;
        if (inside) {
          expect(partial[offset]).toBe(full[offset]);
          expect(partial[offset + 1]).toBe(full[offset + 1]);
          expect(partial[offset + 2]).toBe(full[offset + 2]);
          expect(partial[offset + 3]).toBe(255);
        } else {
          expect(partial[offset]).toBe(127);
          expect(partial[offset + 1]).toBe(127);
          expect(partial[offset + 2]).toBe(127);
          expect(partial[offset + 3]).toBe(127);
        }
      }
    }
  });

  test('repainting only the brush dirty rect after painting equals a full repaint', () => {
    const beforeWorld = generateTerrain(48, 64, 13, { topology: 'balanced' });
    const paintedWorld = generateTerrain(48, 64, 13, { topology: 'balanced' });
    const k = terrainGridScale(paintedWorld.width, paintedWorld.height);
    const width = paintedWorld.width * k;
    const height = paintedWorld.height * k;
    const palette = PALETTES.dark;
    const partial = new Uint8ClampedArray(width * height * 4);
    paintTerrainImage(beforeWorld, palette, partial);
    expect(paintedWorld.terrainDirtyRect).toBeFalsy();
    paintWorld(paintedWorld, 'forest', 20, 25, 4, { resample: false });
    expect(paintedWorld.terrainDirty).toBe(true);
    expect(paintedWorld.terrainDirtyRect).not.toBeNull();
    const cellRect = paintedWorld.terrainDirtyRect;
    expect(cellRect.maxX - cellRect.minX + 1).toBeLessThan(paintedWorld.width / 2);
    expect(cellRect.maxY - cellRect.minY + 1).toBeLessThan(paintedWorld.height / 2);
    const pixelRect = dirtyPixelRect(paintedWorld, cellRect, 1);
    paintTerrainImage(paintedWorld, palette, partial, pixelRect);
    const full = new Uint8ClampedArray(width * height * 4);
    paintTerrainImage(paintedWorld, palette, full);
    expect(Buffer.compare(Buffer.from(partial), Buffer.from(full))).toBe(0);
  });
});
