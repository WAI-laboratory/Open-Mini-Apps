/**
 * Forest composition: clearings, canopy clusters, undergrowth and LOD.
 * Pure functions driven by coordinate hashes and vegetation amounts so the
 * same world always grows the same trees and painting/undo restores them.
 */

import { TERRAIN, isWaterCode } from './terrain.js';
import { hash2, gladeAt, groveAt, activeFarmLayout } from './terrain-art.js';

export const TREE_SPECIES = Object.freeze({
  deciduous: ['oak', 'oak_tall', 'maple', 'birch'],
  conifer: ['pine', 'fir'],
  bush: ['bush', 'berry_bush'],
});

/** Trees per tile density by zoom; stays constant around the 12-14 range. */
export function treeDensityForZoom(zoom) {
  if (zoom < 5) return 0.24;
  if (zoom < 8) return 0.36;
  if (zoom < 10) return 0.54;
  if (zoom < 12) return 0.72;
  if (zoom < 16) return 0.86;
  return 1;
}

/**
 * Precomputes clearing strength (0..1) from built tiles, roads, farms and
 * settlement centres. Rebuild when structures change.
 */
export function buildClearingIndex(world, layout = null) {
  const size = world.size;
  const grid = new Float32Array(size * size);
  const farmLayout = layout || activeFarmLayout(world);
  const stampEllipse = (cx, cy, rx, ry, power = 1) => {
    const minX = Math.max(0, Math.floor(cx - rx));
    const maxX = Math.min(size - 1, Math.ceil(cx + rx));
    const minY = Math.max(0, Math.floor(cy - ry));
    const maxY = Math.min(size - 1, Math.ceil(cy + ry));
    for (let y = minY; y <= maxY; y += 1) {
      for (let x = minX; x <= maxX; x += 1) {
        const dx = (x + 0.5 - cx) / rx;
        const dy = (y + 0.5 - cy) / ry;
        const d = Math.sqrt(dx * dx + dy * dy);
        if (d >= 1) continue;
        const v = Math.min(1, (1 - d) * 1.45 + 0.18) * power;
        const o = y * size + x;
        if (v > grid[o]) grid[o] = v;
      }
    }
  };
  // Roads and their shoulders.
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const o = y * size + x;
      if (!world.roads[o]) continue;
      if (grid[o] < 1) grid[o] = 1;
      for (let dy = -1; dy <= 1; dy += 1) {
        const ny = y + dy;
        if (ny < 0 || ny >= size) continue;
        for (let dx = -1; dx <= 1; dx += 1) {
          const nx = x + dx;
          if (nx < 0 || nx >= size) continue;
          const no = ny * size + nx;
          const v = dx === 0 && dy === 0 ? 1 : 0.74;
          if (v > grid[no]) grid[no] = v;
        }
      }
    }
  }
  // Building yards + clear entrances on the south side of every structure.
  for (const building of world.buildings) {
    const cx = building.x + 0.5;
    const cy = building.y + 0.5;
    stampEllipse(cx, cy, 1.28, 1.18, 1);
    stampEllipse(cx, cy + 0.72, 0.7, 1.05, 1);
    if (building.type === 'harbor') {
      // keep the shoreline itself open enough for the dock
      stampEllipse(cx, cy, 1.5, 1.4, 0.8);
    }
  }
  // Every actual active farm plot tile is fully cleared. Tree/bush placement
  // also rejects candidates by their final anchor tile via the same layout, so
  // interpolation at plot edges cannot leak vegetation into furrows.
  for (const index of farmLayout.tiles.keys()) grid[index] = 1;
  // Settlement centres: a small open green around the village core.
  for (const settlement of world.settlements) {
    if (!settlement.alive) continue;
    stampEllipse(settlement.x, settlement.y, 2.6, 2.6, 0.82);
  }
  return grid;
}

export function clearingAt(world, clearing, x, y) {
  if (!clearing) return 0;
  const size = world.size;
  const fx = Math.max(0, Math.min(size - 1.001, x - 0.5));
  const fy = Math.max(0, Math.min(size - 1.001, y - 0.5));
  const ix = Math.floor(fx);
  const iy = Math.floor(fy);
  const tx = fx - ix;
  const ty = fy - iy;
  const a = clearing[iy * size + ix];
  const b = clearing[iy * size + ix + 1];
  const c = clearing[(iy + 1) * size + ix];
  const d = clearing[(iy + 1) * size + ix + 1];
  return (a * (1 - tx) + b * tx) * (1 - ty) + (c * (1 - tx) + d * tx) * ty;
}

function smoothstep(a, b, v) {
  const t = Math.max(0, Math.min(1, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

/**
 * Distance-to-edge factor in 0..1 for woodland softening. Forest tiles measure
 * proximity to non-forest neighbors; non-forest tiles measure proximity to
 * forest so grass fringes can carry saplings and shrubs.
 */
function forestEdgeFactor(world, tx, ty, forestHere) {
  const size = world.size;
  const isWood = (code) => code === TERRAIN.FOREST || code === TERRAIN.JUNGLE;
  let factor = 0;
  for (let dy = -2; dy <= 2; dy += 1) {
    const ny = ty + dy;
    if (ny < 0 || ny >= size) continue;
    for (let dx = -2; dx <= 2; dx += 1) {
      if (!dx && !dy) continue;
      const nx = tx + dx;
      if (nx < 0 || nx >= size) continue;
      const wood = isWood(world.terrain[ny * size + nx]);
      if (forestHere ? wood : !wood) continue;
      const ring = Math.max(Math.abs(dx), Math.abs(dy));
      if (ring === 1) return 1;
      if (factor < 0.55) factor = 0.55;
    }
  }
  return factor;
}

// Per-world tile feature cache (cleared on terrain revision): grove value and
// edge factors are pure world-coordinate functions reused across vegetation
// revision refreshes and camera pans.
const tileFeatureCache = new WeakMap();
function tileFeatures(world, tx, ty, forestHere) {
  const size = world.size;
  const key = `${world.seed | 0}|${size}|${world.revision?.terrain ?? 0}`;
  let cache = tileFeatureCache.get(world);
  if (!cache || cache.key !== key) {
    const count = size * size;
    cache = {
      key,
      grove: new Float32Array(count).fill(-1),
      edgeForest: new Int8Array(count).fill(-1),
      edgeGrass: new Int8Array(count).fill(-1),
    };
    tileFeatureCache.set(world, cache);
  }
  const index = ty * size + tx;
  let grove = cache.grove[index];
  if (grove < 0) {
    grove = groveAt(world, tx + 0.5, ty + 0.5);
    cache.grove[index] = grove;
  }
  const edges = forestHere ? cache.edgeForest : cache.edgeGrass;
  let edge = edges[index];
  if (edge < 0) {
    edge = Math.round(forestEdgeFactor(world, tx, ty, forestHere) * 100);
    edges[index] = edge;
  }
  return { grove, edge: edge / 100 };
}

/** Deterministic tree / bush candidates for one map tile (trees, saplings, shrubs). */
export function treeCandidatesForTile(world, tx, ty, clearing, season = 0, allowFringe = true, farmLayout = null) {
  const size = world.size;
  if (tx < 0 || ty < 0 || tx >= size || ty >= size) return [];
  const index = ty * size + tx;
  const activeFarms = farmLayout || activeFarmLayout(world);
  const farmTiles = activeFarms.tiles;
  if (farmTiles.has(index)) return [];
  const code = world.terrain[index];
  if (isWaterCode(code) || code === TERRAIN.MOUNTAIN || code === TERRAIN.VOLCANIC || code === TERRAIN.SNOW) return [];
  const veg = world.vegetation[index];
  const seed = world.seed | 0;
  const forest = code === TERRAIN.FOREST || code === TERRAIN.JUNGLE;
  const jungle = code === TERRAIN.JUNGLE;
  const swamp = code === TERRAIN.SWAMP;
  const grass = code === TERRAIN.GRASS;
  const desert = code === TERRAIN.DESERT;
  if (!forest && !swamp && !grass) return [];
  if (veg < 4 && !forest) return [];

  const elevation = world.elevation[index];
  const temperature = world.temperature[index];
  const moisture = world.moisture[index];
  const fertility = world.fertility[index];

  // Woodland softening: edge proximity and grove/pocket cluster fields are
  // world-anchored, so the same canopy clusters, open pockets and sapling
  // fringes grow back after panning, reloads and undo.
  const onFarmPlot = (x, y) => farmTiles.has(Math.floor(y) * size + Math.floor(x));
  const features = forest || grass ? tileFeatures(world, tx, ty, forest) : null;
  const edgeFactor = features ? features.edge : 0;
  const grove = features ? features.grove : 0.5;
  const groveT = smoothstep(0.34, 0.76, grove);
  const openPocket = 1 - smoothstep(0.20, 0.32, grove);

  // How many of the three tree slots this tile can grow.
  let tier = 0;
  if (forest) {
    tier = (jungle ? 0.58 : 0.48) + Math.min(1, veg / 100) * 0.4;
    tier *= (1 - openPocket * 0.55) * (0.86 + groveT * 0.36);
    if (edgeFactor > 0.9) tier *= 0.86;
    else if (edgeFactor > 0.4) tier *= 0.94;
  } else if (swamp) tier = veg > 35 ? 0.42 : veg > 18 ? 0.26 : 0;
  else if (grass) tier = veg > 70 ? 0.24 : veg > 48 ? 0.1 : 0;
  else if (desert) tier = 0;
  if (tier <= 0 && !(grass && edgeFactor > 0.35)) return [];

  const lots = [];
  const cold = temperature < 88 && elevation > 128;
  const snowBelt = temperature < 72;
  // Conifer preference grows with elevation/cold and drops in jungles; edges
  // favor lighter broadleaf saplings so the canopy steps down gently.
  const coniferProb = jungle ? 0 : Math.max(0.04, Math.min(0.92, 0.16 + Math.max(0, elevation - 120) / 190 + Math.max(0, 104 - temperature) / 180));

  if (tier > 0) {
    for (let slot = 0; slot < 3; slot += 1) {
      const hPosX = hash2(tx * 7 + slot * 31, ty * 13 + slot * 17, seed + 911);
      const hPosY = hash2(tx * 19 + slot * 11, ty * 5 + slot * 37, seed + 912);
      const rank = hash2(tx * 29 + slot * 13, ty * 23 + slot * 7, seed + 913 + slot * 101);
      const hType = hash2(tx * 3 + slot * 41, ty * 31 + slot * 19, seed + 914);
      const hJit = hash2(tx * 11 + slot * 23, ty * 17 + slot * 29, seed + 915);
      // Slot centres keep clusters readable but jitter them strongly.
      const slotX = slot === 0 ? 0.27 : slot === 1 ? 0.74 : 0.5;
      const slotY = slot === 0 ? 0.3 : slot === 1 ? 0.34 : 0.74;
      const x = tx + slotX + (hPosX - 0.5) * 0.42;
      const y = ty + slotY + (hPosY - 0.5) * 0.36;
      if (onFarmPlot(x, y)) continue;
      const clear = clearingAt(world, clearing, x, y);
      // Clearing removes most candidates; full clearance (yard/road/farm) blocks all.
      if (clear > 0.02 && hJit < clear * 1.22 + 0.02) continue;
      // Sunlit glades thin the canopy so the forest has pockets and views.
      const glade = smoothstep(0.6, 0.74, gladeAt(world, x, y));
      const hGlade = hash2(tx * 17 + slot * 61, ty * 37 + slot * 13, seed + 919);
      if (glade > 0 && hGlade < glade * 0.82) continue;
      // Rank threshold = tile fertility tier minus clearing pressure.
      const effective = tier * (1 - clear * 0.55);
      if (rank > effective) continue;

      const localConiferProb = coniferProb * (1 - edgeFactor * 0.30);
      const conifer = hType < localConiferProb;
      let sprite;
      if (conifer) sprite = hType * 3 % 1 < 0.52 ? 'pine' : 'fir';
      else if (jungle) sprite = hType < 0.35 ? 'oak' : hType < 0.68 ? 'maple' : 'oak_tall';
      else if (cold || snowBelt) {
        // sprinkle a few hardy broadleaf trees between the conifers
        sprite = hType > 0.8 ? 'birch' : hType > 0.5 ? 'oak_tall' : 'oak';
        if (snowBelt && hType > 0.55) sprite = 'fir';
      } else if (edgeFactor > 0.45) {
        sprite = hType < 0.34 ? 'birch' : hType < 0.64 ? 'oak' : hType < 0.84 ? 'maple' : 'pine';
      } else if (hType < 0.26) sprite = 'oak';
      else if (hType < 0.5) sprite = 'oak_tall';
      else if (hType < 0.72) sprite = 'maple';
      else if (hType < 0.86) sprite = 'birch';
      else sprite = 'pine';

      // Scales vary noticeably: big old trees (low rank) and slender saplings.
      // Trees right at the wood edge shrink so the silhouette steps down.
      const scale = Math.max(0.58, Math.min(1.26,
        0.78 + (1 - rank) * 0.34
        + (veg - 60) * 0.0012
        + (hPosX - 0.5) * 0.16
        - clear * 0.12
        + (jungle ? 0.06 : 0)
        - edgeFactor * 0.20));
      // Deciduous trees get a little extra size relative to conifers.
      const sizeScale = sprite === 'pine' || sprite === 'fir' ? scale * 0.94 : scale;
      lots.push({
        kind: 'tree',
        id: `t:${tx}:${ty}:${slot}`,
        tx, ty, slot,
        x, y,
        sprite,
        scale: sizeScale,
        flip: hash2(tx + slot * 53, ty + slot * 71, seed + 916) > 0.5,
        rank,
        tint: hash2(tx + slot * 13, ty * 3 + slot, seed + 917),
        season,
        lush: jungle || moisture > 170,
        sortY: y,
      });
    }
  }

  // Edge saplings: small trees step into clearings and the adjacent meadow.
  const saplingChance = forest
    ? (edgeFactor > 0.35 ? 0.34 + edgeFactor * 0.24 + openPocket * 0.12 : openPocket * 0.22)
    : (edgeFactor > 0.35 ? edgeFactor * 0.34 : 0);
  if (allowFringe && saplingChance > 0) {
    const hSapKind = hash2(tx * 43 + 3, ty * 17 + 5, seed + 931);
    if (hSapKind < saplingChance) {
      const sx = tx + 0.14 + hash2(tx * 11 + 7, ty * 5 + 13, seed + 932) * 0.72;
      const sy = ty + 0.18 + hash2(tx * 23 + 9, ty * 13 + 11, seed + 933) * 0.68;
      const clear = clearingAt(world, clearing, sx, sy);
      const hSkip = hash2(tx * 31 + 2, ty * 19 + 7, seed + 934);
      if (!onFarmPlot(sx, sy) && !(clear > 0.02 && hSkip < clear * 1.25 + 0.02)) {
        const hPick = hash2(tx * 17 + 4, ty * 29 + 1, seed + 935);
        const coniferSap = hPick < coniferProb * 0.62;
        let sprite;
        if (coniferSap) sprite = hPick * 5 % 1 < 0.5 ? 'pine' : 'fir';
        else if (jungle) sprite = hPick < 0.4 ? 'oak' : hPick < 0.75 ? 'maple' : 'oak_tall';
        else if (snowBelt && hPick > 0.6) sprite = 'fir';
        else if (cold) sprite = hPick > 0.72 ? 'birch' : 'oak';
        else sprite = hPick < 0.3 ? 'birch' : hPick < 0.62 ? 'oak' : hPick < 0.84 ? 'maple' : 'oak_tall';
        const sapScale = (forest ? 0.48 : 0.44) + hSkip * 0.22;
        lots.push({
          kind: 'tree',
          id: `t:${tx}:${ty}:4`,
          tx, ty, slot: 4,
          x: sx, y: sy,
          sprite,
          scale: sapScale,
          flip: hash2(tx + 19, ty + 41, seed + 936) > 0.5,
          rank: 0.84 + hSkip * 0.13,
          tint: hash2(tx + 7, ty + 31, seed + 937),
          season,
          lush: jungle || moisture > 170,
          sortY: sy,
        });
      }
    }
  }

  // Undergrowth: shrubs at forest edges, clearings fringes and open pockets.
  const hBushPos = hash2(tx * 37 + 5, ty * 21 + 3, seed + 921);
  const hBushPos2 = hash2(tx * 13 + 9, ty * 29 + 7, seed + 922);
  const hBushKind = hash2(tx * 5 + 11, ty * 19 + 13, seed + 923);
  const hBushRank = hash2(tx * 41 + 1, ty * 7 + 15, seed + 924);
  const gladeHere = smoothstep(0.6, 0.74, gladeAt(world, tx + 0.5, ty + 0.5));
  let bushChance = 0;
  if (forest) bushChance = 0.15 + gladeHere * 0.2 + edgeFactor * 0.22 + openPocket * 0.2;
  else if (grass) bushChance = 0.16 + edgeFactor * 0.32;
  else if (swamp) bushChance = 0.36;
  else if (desert) bushChance = 0;
  if (hBushKind < bushChance) {
    const bx = tx + 0.12 + hBushPos * 0.76;
    const by = ty + 0.14 + hBushPos2 * 0.74;
    const clear = clearingAt(world, clearing, bx, by);
    if (!onFarmPlot(bx, by) && clear < 0.95 && hBushRank >= clear * 1.15 - 0.15) {
      // At forest edges and glades bushes replace filtered trees frequently.
      const edgeBoost = clear > 0.15 && clear < 0.85 ? 0.35 : 0.12;
      if (hBushRank < 0.18 + edgeBoost + gladeHere * 0.3 + edgeFactor * 0.5 + openPocket * 0.25 + (grass ? 0.16 : 0)) {
        lots.push({
          kind: 'bush',
          id: `b:${tx}:${ty}`,
          tx, ty, slot: 9,
          x: bx,
          y: by,
          sprite: hBushPos2 > 0.42 ? 'bush' : 'berry_bush',
          scale: 0.6 + hBushPos * 0.42 - clear * 0.12,
          flip: hBushPos > 0.5,
          rank: 0.25 + hBushRank * 0.62,
          tint: hBushKind,
          season,
          sortY: by,
        });
      }
    }
  }

  // A second low shrub along woodland fringes fills the gap between tall
  // canopy and meadow grass without reading as a solid wall of trees.
  if (allowFringe && (forest || grass) && edgeFactor > 0.35) {
    const h2Pos = hash2(tx * 53 + 7, ty * 27 + 11, seed + 941);
    const h2PosB = hash2(tx * 29 + 13, ty * 43 + 3, seed + 942);
    const h2Kind = hash2(tx * 19 + 17, ty * 37 + 5, seed + 943);
    const h2Chance = forest ? 0.22 + edgeFactor * 0.22 : edgeFactor * 0.24;
    if (h2Kind < h2Chance) {
      const bx2 = tx + 0.14 + h2Pos * 0.72;
      const by2 = ty + 0.16 + h2PosB * 0.7;
      const clear2 = clearingAt(world, clearing, bx2, by2);
      const h2Skip = hash2(tx * 7 + 23, ty * 11 + 19, seed + 944);
      if (!onFarmPlot(bx2, by2) && clear2 < 0.95 && !(clear2 > 0.02 && h2Skip < clear2 * 1.25 + 0.02)) {
        lots.push({
          kind: 'bush',
          id: `b2:${tx}:${ty}`,
          tx, ty, slot: 8,
          x: bx2,
          y: by2,
          sprite: h2PosB > 0.5 ? 'berry_bush' : 'bush',
          scale: 0.52 + h2Pos * 0.36 - clear2 * 0.10,
          flip: h2Pos > 0.5,
          rank: 0.86 + h2Skip * 0.13,
          tint: h2Kind,
          season,
          sortY: by2,
        });
      }
    }
  }
  return lots;
}
