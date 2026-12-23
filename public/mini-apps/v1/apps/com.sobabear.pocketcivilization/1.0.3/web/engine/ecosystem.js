/**
 * Ecosystem: slow vegetation succession, grazing, predation, reproduction and
 * death. Animals only know what is within a short radius of themselves.
 */

import {
  TERRAIN, MAX_ANIMALS, isLandCode, isWaterCode, isForestCode, seasonOf, seasonGrowth,
} from './terrain.js';
import {
  ANIMAL_INFO, ageOf, createAnimal, removeAnimal, removeHuman, livingAnimals, clamp,
} from './entities.js';
import { animalIndex, humanIndex, buildAnimalIndex, buildHumanIndex } from './spatial.js';
import { recordEvent } from './history.js';

const MAX_VEGETATION = {
  [TERRAIN.DEEP_OCEAN]: 0,
  [TERRAIN.SHALLOW]: 0,
  [TERRAIN.BEACH]: 10,
  [TERRAIN.GRASS]: 76,
  [TERRAIN.FOREST]: 100,
  [TERRAIN.JUNGLE]: 100,
  [TERRAIN.MOUNTAIN]: 12,
  [TERRAIN.DESERT]: 7,
  [TERRAIN.SNOW]: 2,
  [TERRAIN.SWAMP]: 92,
  [TERRAIN.RIVER]: 28,
  [TERRAIN.VOLCANIC]: 3,
};

function tilePassable(world, x, y, land) {
  const tx = Math.floor(x);
  const ty = Math.floor(y);
  if (tx < 0 || ty < 0 || tx >= world.size || ty >= world.size) return false;
  const code = world.terrain[ty * world.size + tx];
  return land ? isLandCode(code) : isWaterCode(code);
}

function growVegetation(world, index) {
  const code = world.terrain[index];
  if (!isLandCode(code)) return;
  const cap = MAX_VEGETATION[code] ?? 50;
  const season = seasonOf(world.tick);
  const growthSeason = seasonGrowth(season);
  const drought = world.weather.droughtUntil > world.tick;
  const rain = world.weather.rainUntil > world.tick;
  const moisture = world.moisture[index] / 255;
  let current = world.vegetation[index];
  if (current < cap) {
    let growth = (0.55 + moisture * 1.5) * growthSeason * (0.35 + world.fertility[index] / 160);
    if (drought) growth *= 0.12;
    if (rain) growth *= 1.4;
    if (code === TERRAIN.DESERT) growth *= 0.2;
    if (code === TERRAIN.SNOW) growth *= 0.1;
    current = Math.min(cap, current + growth);
  } else if (current > cap) {
    current = Math.max(cap, current - 0.4);
  }
  // Seed a neighbouring tile now and then, so forests creep and grasslands heal.
  if (current > 34 && world.rng.chance(0.018)) {
    const x = index % world.size;
    const y = Math.floor(index / world.size);
    const dx = world.rng.int(-1, 1);
    const dy = world.rng.int(-1, 1);
    const nx = x + dx;
    const ny = y + dy;
    if (nx >= 0 && ny >= 0 && nx < world.size && ny < world.size) {
      const neighbor = ny * world.size + nx;
      if (isLandCode(world.terrain[neighbor]) && world.vegetation[neighbor] < (MAX_VEGETATION[world.terrain[neighbor]] ?? 50)) {
        world.vegetation[neighbor] = Math.min(255, world.vegetation[neighbor] + 1.4);
      }
    }
  }
  if (isForestCode(code) && current < 5 && world.rng.chance(0.03)) {
    world.terrain[index] = TERRAIN.GRASS;
    world.revision.terrain += 1;
    world.revision.vegetation += 1;
  }
  if (drought) current = Math.max(0, current - 0.35);
  world.vegetation[index] = Math.round(current);
}

/** Advances a slice of the vegetation field; over a month every tile is visited. */
export function vegetationTick(world) {
  const total = world.terrain.length;
  const batch = Math.max(256, Math.ceil(total / 22));
  let cursor = world.ecosystemCursor || 0;
  for (let i = 0; i < batch; i += 1) {
    growVegetation(world, cursor);
    cursor = (cursor + 1) % total;
  }
  world.ecosystemCursor = cursor;
  if (world.tick % 30 === 0) world.revision.vegetation += 1;
}

function nearbyPredatorPrey(world, animal) {
  const index = animalIndex(world);
  const near = index.query(animal.x, animal.y, 8);
  let best = null;
  let bestDistance = Infinity;
  for (const other of near) {
    if (other.id === animal.id || !other.alive) continue;
    const info = ANIMAL_INFO[other.kind];
    if (!info || info.diet !== 'herb') continue;
    const distance = (other.x - animal.x) ** 2 + (other.y - animal.y) ** 2;
    if (distance < bestDistance) {
      bestDistance = distance;
      best = other;
    }
  }
  return best;
}

function eatVegetation(world, animal) {
  const index = Math.floor(animal.y) * world.size + Math.floor(animal.x);
  if (index < 0 || index >= world.vegetation.length) return false;
  if (world.terrain[index] === TERRAIN.RIVER) return false;
  if (world.vegetation[index] < 3) return false;
  const amount = animal.kind === 'deer' || animal.kind === 'sheep' ? 3 : 1.6;
  world.vegetation[index] = Math.max(0, world.vegetation[index] - amount);
  animal.hunger = Math.max(0, animal.hunger - (animal.kind === 'rabbit' ? 24 : 32));
  return true;
}

function moveAnimal(world, animal) {
  const info = ANIMAL_INFO[animal.kind];
  if (!info) return;
  if (world.tick >= animal.thinkAt) {
    animal.thinkAt = world.tick + world.rng.int(5, 18);
    animal.heading = world.rng.range(0, Math.PI * 2);
    if (info.diet === 'herb' && animal.hunger > 25) {
      // Aim at a greener neighbouring tile.
      let bestHeading = animal.heading;
      let bestFood = -1;
      const index = Math.floor(animal.y) * world.size + Math.floor(animal.x);
      const cx = index % world.size;
      const cy = Math.floor(index / world.size);
      for (let i = 0; i < 8; i += 1) {
        const angle = (i / 8) * Math.PI * 2;
        const nx = Math.floor(cx + Math.cos(angle) * 2);
        const ny = Math.floor(cy + Math.sin(angle) * 2);
        if (nx < 0 || ny < 0 || nx >= world.size || ny >= world.size) continue;
        const other = ny * world.size + nx;
        if (!isLandCode(world.terrain[other])) continue;
        if (world.vegetation[other] > bestFood) {
          bestFood = world.vegetation[other];
          bestHeading = angle;
        }
      }
      animal.heading = bestHeading;
    }
  }
  const speed = info.speed * (animal.hunger > 80 ? 0.55 : 1);
  const nx = animal.x + Math.cos(animal.heading) * speed;
  const ny = animal.y + Math.sin(animal.heading) * speed;
  if (tilePassable(world, nx, ny, info.land)) {
    animal.x = nx;
    animal.y = ny;
  } else {
    animal.heading += world.rng.range(0.6, 2.4);
  }
}

function predatorAttackHuman(world, animal) {
  if (animal.kind !== 'wolf' && animal.kind !== 'bear') return false;
  if (animal.hunger < 45) return false;
  const humans = humanIndex(world).query(animal.x, animal.y, 2);
  const prey = humans.find((human) => human.alive);
  if (!prey) return false;
  if (prey.soldier || prey.occupation === 'hunter') {
    animal.health -= 30;
    prey.health = Math.max(0, prey.health - 4);
    if (animal.health <= 0) removeAnimal(world, animal);
    return true;
  }
  prey.health = Math.max(0, prey.health - world.rng.range(8, 22));
  animal.hunger = Math.max(0, animal.hunger - 14);
  if (prey.health <= 0) {
    removeHuman(world, prey);
    world.stats.deaths += 1;
  }
  if (world.tick - (world.lastPredatorEvent || 0) > 900) {
    world.lastPredatorEvent = world.tick;
    recordEvent(world, {
      key: 'wildlifeAttack',
      category: 'ecology',
      params: { animal: animal.kind, name: prey.name },
      severity: 1,
      settlementId: prey.homeId,
      x: prey.x,
      y: prey.y,
    });
  }
  return true;
}

function animalDecision(world, animal) {
  const info = ANIMAL_INFO[animal.kind];
  const age = ageOf(world, animal);
  if (age > info.lifespan) {
    removeAnimal(world, animal);
    return;
  }
  if (animal.health <= 0) {
    removeAnimal(world, animal);
    return;
  }
  animal.hunger = Math.min(100, animal.hunger + 0.09);
  if (animal.kind === 'fish') {
    if (world.rng.chance(0.015)) animal.hunger = Math.max(0, animal.hunger - 6);
  } else if (animal.hunger > 28) {
    if (info.diet === 'herb') {
      if (!eatVegetation(world, animal)) {
        animal.health = Math.max(0, animal.health - 0.02);
      }
    } else if (animal.hunger > 38) {
      const prey = nearbyPredatorPrey(world, animal);
      if (prey) {
        const distance = Math.hypot(prey.x - animal.x, prey.y - animal.y);
        if (distance < 1.7) {
          removeAnimal(world, prey);
          world.stats.predated = (world.stats.predated || 0) + 1;
          animal.hunger = Math.max(0, animal.hunger - (animal.kind === 'bear' ? 55 : 42));
        } else {
          animal.heading = Math.atan2(prey.y - animal.y, prey.x - animal.x);
        }
      } else if (predatorAttackHuman(world, animal)) {
        // Handled above; no prey animal was available.
      } else if (world.rng.chance(0.25)) {
        animal.health = Math.max(0, animal.health - 0.4);
      }
    }
  }
  if (animal.hunger > 92) animal.health = Math.max(0, animal.health - 0.15);
  if (world.tick >= animal.breedAt && animal.hunger < 55 && age > 1.2 && age < info.lifespan * 0.82) {
    const living = livingAnimals(world).length;
    const sameKind = livingAnimals(world).reduce((sum, other) => (other.kind === animal.kind ? sum + 1 : sum), 0);
    const crowdBoost = sameKind < 8 ? 4 : sameKind < 20 ? 1.8 : 1;
    if (living < MAX_ANIMALS && world.rng.chance(info.breed * 4.2 * crowdBoost)) {
      const nx = clamp(animal.x + world.rng.range(-1.2, 1.2), 1, world.size - 2);
      const ny = clamp(animal.y + world.rng.range(-1.2, 1.2), 1, world.size - 2);
      if (tilePassable(world, nx, ny, info.land)) {
        createAnimal(world, animal.kind, nx, ny, { age: 0 });
        world.stats.animalBirths = (world.stats.animalBirths || 0) + 1;
        animal.breedAt = world.tick + 220 + world.rng.int(0, 260);
        animal.hunger = Math.min(100, animal.hunger + 8);
      }
    } else {
      animal.breedAt = world.tick + 90 + world.rng.int(0, 160);
    }
  }
}

export function animalTick(world) {
  if (world.tick % 8 === 0) buildAnimalIndex(world);
  if (world.tick % 17 === 0) buildHumanIndex(world);
  for (const animal of world.animals) {
    if (!animal.alive) continue;
    animate(world, animal);
  }
}

function animate(world, animal) {
  moveAnimal(world, animal);
  // Stagger decisions so not every animal eats on the same day.
  if (world.tick % 4 === animal.id % 4) animalDecision(world, animal);
}

export function ecosystemTick(world) {
  vegetationTick(world);
  animalTick(world);
  if (world.weather.droughtUntil && world.tick > world.weather.droughtUntil) world.weather.droughtUntil = 0;
  if (world.weather.rainUntil && world.tick > world.weather.rainUntil) world.weather.rainUntil = 0;
  if (world.weather.snowUntil && world.tick > world.weather.snowUntil) world.weather.snowUntil = 0;
  if (world.weather.heatUntil && world.tick > world.weather.heatUntil) world.weather.heatUntil = 0;
}

/** Wildlife returns from the edges when the land has grown too quiet. */
export function wildlifeTick(world) {
  if (world.tick < 300 || world.tick % 300 !== 0) return 0;
  const counts = animalCounts(world);
  const total = Object.values(counts).reduce((sum, value) => sum + value, 0);
  if (total >= 100) return 0;
  const rng = world.rng;
  const prey = (counts.deer || 0) + (counts.rabbit || 0) + (counts.sheep || 0);
  const minimums = { deer: 8, rabbit: 7, sheep: 6, fish: 7, wolf: 2, bear: 1 };
  const needs = Object.entries(minimums)
    .filter(([kind, target]) => (counts[kind] || 0) < target && (kind !== 'wolf' && kind !== 'bear' ? true : prey > 12))
    .map(([kind, target]) => ({ kind, deficit: target - (counts[kind] || 0) }))
    .sort((a, b) => b.deficit - a.deficit);
  if (!needs.length) return 0;
  let added = 0;
  for (const need of needs) {
    const amount = Math.min(2, Math.max(1, Math.ceil(need.deficit / 2)));
    for (let i = 0; i < amount; i += 1) {
      let spot = -1;
      // Try the edges first, then any quiet refuge. Island maps often have no
      // walkable land on the outer ring, so an edge-only rule would trap land
      // animals in permanent extinction.
      for (let attempt = 0; attempt < 90; attempt += 1) {
        const edge = rng.int(0, 3);
        let x = 0;
        let y = 0;
        if (edge === 0) { x = rng.int(0, world.size - 1); y = rng.int(0, 3); }
        else if (edge === 1) { x = rng.int(0, world.size - 1); y = world.size - 1 - rng.int(0, 3); }
        else if (edge === 2) { x = rng.int(0, 3); y = rng.int(0, world.size - 1); }
        else { x = world.size - 1 - rng.int(0, 3); y = rng.int(0, world.size - 1); }
        const index = y * world.size + x;
        const code = world.terrain[index];
        if (need.kind === 'fish' ? (code === TERRAIN.SHALLOW || code === TERRAIN.DEEP_OCEAN) : isLandCode(code)) {
          spot = index;
          break;
        }
      }
      if (spot < 0) {
        for (let attempt = 0; attempt < 220; attempt += 1) {
          const x = rng.int(0, world.size - 1);
          const y = rng.int(0, world.size - 1);
          const index = y * world.size + x;
          const code = world.terrain[index];
          const passable = need.kind === 'fish' ? (code === TERRAIN.SHALLOW || code === TERRAIN.DEEP_OCEAN) : isLandCode(code);
          if (!passable) continue;
          let quiet = true;
          for (const settlement of world.settlements) {
            if (!settlement.alive) continue;
            if (Math.hypot(settlement.x - x, settlement.y - y) < 5) {
              quiet = false;
              break;
            }
          }
          if (!quiet) continue;
          spot = index;
          break;
        }
      }
      if (spot < 0) continue;
      createAnimal(world, need.kind, (spot % world.size) + rng.range(0.2, 0.8), Math.floor(spot / world.size) + rng.range(0.2, 0.8), { age: rng.range(1, 3) });
      added += 1;
    }
    if (added >= 10) break;
  }
  if (added) {
    world.stats.wildlifeReturned = (world.stats.wildlifeReturned || 0) + added;
    if (world.tick % 900 === 0) {
      recordEvent(world, {
        key: 'wildlifeReturn',
        category: 'ecology',
        params: { n: added },
        severity: 1,
      });
    }
  }
  return added;
}

export function animalCounts(world) {
  const counts = {};
  for (const kind of Object.keys(ANIMAL_INFO)) counts[kind] = 0;
  for (const animal of world.animals) if (animal.alive) counts[animal.kind] = (counts[animal.kind] || 0) + 1;
  return counts;
}
