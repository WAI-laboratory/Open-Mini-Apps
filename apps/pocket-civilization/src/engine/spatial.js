/**
 * A small uniform-grid spatial index. Rebuilt at a low frequency for predator
 * searches and local crowd checks, so no system scans every pair of entities.
 */

export class SpatialIndex {
  constructor(size, cell = 8) {
    this.size = size;
    this.cell = cell;
    this.cells = new Map();
  }

  clear() {
    this.cells.clear();
  }

  key(x, y) {
    const cx = Math.max(0, Math.min(this.size - 1, Math.floor(x / this.cell)));
    const cy = Math.max(0, Math.min(this.size - 1, Math.floor(y / this.cell)));
    return cy * 4096 + cx;
  }

  insert(entity) {
    const key = this.key(entity.x, entity.y);
    let bucket = this.cells.get(key);
    if (!bucket) {
      bucket = [];
      this.cells.set(key, bucket);
    }
    bucket.push(entity);
  }

  query(x, y, radius) {
    const out = [];
    const minX = Math.floor((x - radius) / this.cell);
    const maxX = Math.floor((x + radius) / this.cell);
    const minY = Math.floor((y - radius) / this.cell);
    const maxY = Math.floor((y + radius) / this.cell);
    for (let cy = minY; cy <= maxY; cy += 1) {
      for (let cx = minX; cx <= maxX; cx += 1) {
        if (cx < 0 || cy < 0) continue;
        const bucket = this.cells.get(cy * 4096 + cx);
        if (!bucket) continue;
        for (const entity of bucket) {
          const dx = entity.x - x;
          const dy = entity.y - y;
          if (dx * dx + dy * dy <= radius * radius) out.push(entity);
        }
      }
    }
    return out;
  }
}

export function buildAnimalIndex(world) {
  if (!world.spatialAnimals) world.spatialAnimals = new SpatialIndex(world.size, 8);
  world.spatialAnimals.clear();
  for (const animal of world.animals) if (animal.alive) world.spatialAnimals.insert(animal);
  return world.spatialAnimals;
}

export function buildHumanIndex(world) {
  if (!world.spatialHumans) world.spatialHumans = new SpatialIndex(world.size, 8);
  world.spatialHumans.clear();
  for (const human of world.humans) if (human.alive) world.spatialHumans.insert(human);
  return world.spatialHumans;
}

export function humanIndex(world) {
  if (!world.spatialHumans) buildHumanIndex(world);
  return world.spatialHumans;
}

export function animalIndex(world) {
  if (!world.spatialAnimals) buildAnimalIndex(world);
  return world.spatialAnimals;
}
