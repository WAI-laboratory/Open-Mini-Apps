/**
 * Level map decoding carried over from UNDERRUN
 * (Copyright (c) 2018 Dominic Szablewski, MIT License).
 *
 * Each 64x64 map PNG marks terrain and spawns with 12-bit colour keys:
 *   0x888 wall  0x00f offline CPU  0xf00 sentry  0x0f0 player start
 * Everything else that is non-black becomes a floor tile.
 */
export const LEVEL_WIDTH = 64;
export const LEVEL_HEIGHT = 64;
export const TILE_SIZE = 8;

export const COLOR_WALL = 0x888;
export const COLOR_CPU = 0x00f;
export const COLOR_SENTRY = 0xf00;
export const COLOR_PLAYER = 0x0f0;

// Original floor-variant distribution (values are level_data 1..7).
export const FLOOR_ROLLS = [1, 1, 1, 1, 1, 3, 3, 2, 5, 5, 5, 5, 5, 5, 7, 7, 6];

export function colorKeyAt(pixels, index) {
  const offset = index * 4;
  return ((pixels[offset] >> 4) << 8) + ((pixels[offset + 1] >> 4) << 4) + (pixels[offset + 2] >> 4);
}

/**
 * Decode a 64x64 RGBA map into terrain tiles, static geometry descriptors and
 * ordered entity spawns. Consumes `rng` in the same order as the original
 * load_level() so seeds reproduce the original boards.
 */
export function decodeLevel(pixels, levelId, rng) {
  if (!pixels || pixels.length < LEVEL_WIDTH * LEVEL_HEIGHT * 4) {
    throw new Error('Level pixel data must be 64x64 RGBA');
  }
  const tiles = new Uint8Array(LEVEL_WIDTH * LEVEL_HEIGHT);
  const geometry = [];
  const spawns = [];
  let cpusTotal = 0;
  let playerSpawn = null;

  for (let y = 0, index = 0; y < LEVEL_HEIGHT; y += 1) {
    for (let x = 0; x < LEVEL_WIDTH; x += 1, index += 1) {
      const key = colorKeyAt(pixels, index);
      if (key === 0) continue;

      const tile = key === COLOR_WALL
        ? (rng.int(0, 5) < 4 ? 8 : rng.int(8, 17))
        : rng.pick(FLOOR_ROLLS);
      tiles[index] = tile;

      if (tile > 7) {
        geometry.push({ kind: 'block', x: x * TILE_SIZE, z: y * TILE_SIZE, tile: tile - 1 });
      } else if (tile > 0) {
        geometry.push({ kind: 'floor', x: x * TILE_SIZE, z: y * TILE_SIZE, tile: tile - 1 });
        if (rng.int(0, 16 - levelId * 2) === 0) {
          spawns.push({ type: 'spider', x: x * TILE_SIZE, z: y * TILE_SIZE });
        } else if (rng.int(0, 100) === 0) {
          spawns.push({ type: 'health', x: x * TILE_SIZE, z: y * TILE_SIZE });
        }
      }

      if (key === COLOR_CPU) {
        tiles[index] = 8;
        cpusTotal += 1;
        spawns.push({ type: 'cpu', x: x * TILE_SIZE, z: y * TILE_SIZE });
      }
      if (key === COLOR_SENTRY) {
        spawns.push({ type: 'sentry', x: x * TILE_SIZE, z: y * TILE_SIZE });
      }
      if (key === COLOR_PLAYER) {
        const player = { type: 'player', x: x * TILE_SIZE, z: y * TILE_SIZE };
        playerSpawn = player;
        spawns.push(player);
      }
    }
  }

  // Remove spiders that spawned too close to the player start. The random
  // draws above already happened, preserving the original sequence.
  const px = playerSpawn ? playerSpawn.x : 0;
  const pz = playerSpawn ? playerSpawn.z : 0;
  const visibleSpawns = spawns.filter((spawn) => !(
    spawn.type === 'spider'
    && Math.abs(spawn.x - px) < 64
    && Math.abs(spawn.z - pz) < 64
  ));

  return { tiles, geometry, spawns: visibleSpawns, cpusTotal };
}

export function levelSeed(levelId) {
  return (0xbadc0de1 + levelId) | 0;
}
