/**
 * Pocket Evolution — derivations for the analytics sheet.
 *
 * These are pure (no DOM and no canvas) so the family-tree layout and chart
 * series can be tested without a browser. The renderer paints whatever this
 * returns.
 */

import { phenotype } from './genome.js';

export function seriesFromHistory(history, key) {
  const samples = history?.samples || [];
  return samples.map((sample) => ({
    x: sample.time,
    y: Number.isFinite(sample[key]) ? sample[key] : 0,
  }));
}

export function populationBySpeciesSeries(history) {
  const samples = history?.samples || [];
  const totals = new Map();
  for (const sample of samples) {
    for (const [id, count] of Object.entries(sample.speciesCounts || {})) {
      totals.set(id, (totals.get(id) || 0) + count);
    }
  }
  return [...totals.entries()].sort((a, b) => b[1] - a[1]);
}

export function historySummary(world) {
  const samples = world.history?.samples || [];
  const first = samples[0] || null;
  const last = samples[samples.length - 1] || null;
  const state = world.organisms;
  let avgSize = 0;
  let avgSpeed = 0;
  let avgVision = 0;
  let avgTolerance = 0;
  let avgThermal = 0;
  let count = 0;
  for (const org of state) {
    if (!org.alive) continue;
    count += 1;
    avgSize += org.genome.size;
    avgSpeed += org.genome.speed;
    avgVision += org.genome.vision;
    avgTolerance += org.genome.tolerance;
    avgThermal += org.genome.thermalOptimum;
  }
  if (count) {
    avgSize /= count;
    avgSpeed /= count;
    avgVision /= count;
    avgTolerance /= count;
    avgThermal /= count;
  }
  return {
    first,
    last,
    generations: world.maxGeneration,
    avgSize,
    avgSpeed,
    avgVision,
    avgTolerance,
    avgThermal,
    population: count,
    species: world.species.filter((species) => species.liveCount > 0).length,
    phenotype: count ? phenotype({ size: avgSize, speed: avgSpeed, vision: avgVision, tolerance: avgTolerance, thermalOptimum: avgThermal }) : null,
  };
}

/**
 * A compact tidy tree. Each depth is a row; siblings are spread evenly across
 * a 680-unit canvas. Older species are kept if they have a living descendant;
 * the last 28 records otherwise.
 */
export function buildSpeciesTree(world, options = {}) {
  const maxNodes = options.maxNodes || 28;
  const all = world.species || [];
  let selected = all;
  if (all.length > maxNodes) {
    const livingIds = new Set(all.filter((species) => species.liveCount > 0).map((species) => species.id));
    const keepIds = new Set(livingIds);
    // Walk parents of every living species so its lineage remains visible.
    const byId = new Map(all.map((species) => [species.id, species]));
    for (const species of all) {
      if (!livingIds.has(species.id)) continue;
      let current = species;
      for (let depth = 0; depth < 20 && current && current.parentId; depth += 1) {
        keepIds.add(current.parentId);
        current = byId.get(current.parentId);
      }
    }
    selected = all.filter((species) => keepIds.has(species.id)).slice(-maxNodes);
  }
  const byId = new Map(all.map((species) => [species.id, species]));
  const depthOf = (species) => {
    let depth = 0;
    let current = species;
    const visited = new Set();
    while (current && current.parentId && byId.has(current.parentId) && depth < 16) {
      if (visited.has(current.parentId)) break;
      visited.add(current.parentId);
      current = byId.get(current.parentId);
      depth += 1;
    }
    return depth;
  };
  const rows = new Map();
  for (const species of selected) {
    const depth = depthOf(species);
    if (!rows.has(depth)) rows.set(depth, []);
    rows.get(depth).push(species);
  }
  const nodes = [];
  const edges = [];
  const canvasWidth = 680;
  const maxDepth = Math.max(0, ...rows.keys());
  for (const [depth, list] of [...rows.entries()].sort((a, b) => a[0] - b[0])) {
    list.sort((a, b) => a.bornAt - b.bornAt || String(a.id).localeCompare(String(b.id)));
    list.forEach((species, index) => {
      const x = ((index + 1) / (list.length + 1)) * canvasWidth;
      const y = 34 + depth * 64;
      const node = {
        id: species.id,
        name: species.name,
        x,
        y,
        depth,
        liveCount: species.liveCount,
        peakCount: species.peakCount,
        extinct: Boolean(species.extinctAt),
        color: species.primary,
        bornAt: species.bornAt,
        generation: species.generation,
        rowIndex: index,
      };
      nodes.push(node);
      if (species.parentId && selected.some((entry) => entry.id === species.parentId)) {
        edges.push({ from: species.parentId, to: species.id });
      }
    });
  }
  const nodeById = new Map(nodes.map((node) => [node.id, node]));
  for (const edge of edges) {
    const parent = nodeById.get(edge.from);
    const child = nodeById.get(edge.to);
    if (parent && child) {
      edge.x1 = parent.x;
      edge.y1 = parent.y;
      edge.x2 = child.x;
      edge.y2 = child.y;
      edge.color = child.color;
    }
  }
  return {
    nodes,
    edges: edges.filter((edge) => edge.x1 != null),
    width: canvasWidth,
    height: Math.max(180, 60 + maxDepth * 64),
  };
}

export function eventTimeline(world, limit = 30) {
  return (world.history?.events || []).slice(-limit).reverse();
}

export function traitComparison(world) {
  const living = world.species.filter((species) => species.liveCount > 0);
  if (!living.length) return [];
  return living.map((species) => {
    const members = world.organisms.filter((org) => org.alive && org.speciesId === species.id);
    let size = 0;
    let speed = 0;
    let vision = 0;
    let tolerance = 0;
    let thermal = 0;
    for (const org of members) {
      size += org.genome.size;
      speed += org.genome.speed;
      vision += org.genome.vision;
      tolerance += org.genome.tolerance;
      thermal += org.genome.thermalOptimum;
    }
    const count = members.length || 1;
    return {
      id: species.id,
      name: species.name,
      color: species.primary,
      count: members.length,
      size: size / count,
      speed: speed / count,
      vision: vision / count,
      tolerance: tolerance / count,
      thermal: thermal / count,
    };
  });
}

export function extinctionEvents(world) {
  return (world.history?.events || []).filter((event) => event.type === 'extinction');
}

export function minMax(values) {
  let min = Infinity;
  let max = -Infinity;
  for (const value of values) {
    if (!Number.isFinite(value)) continue;
    if (value < min) min = value;
    if (value > max) max = value;
  }
  if (min === Infinity) return { min: 0, max: 1 };
  if (min === max) return { min: min - 1, max: max + 1 };
  return { min, max };
}
