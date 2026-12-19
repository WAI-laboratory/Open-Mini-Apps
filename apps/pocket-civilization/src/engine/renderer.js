/**
 * Canvas pixel-art renderer. Terrain, vegetation and territory are cached;
 * entities, water, smoke, trade and weather are drawn per frame with culling.
 */

import {
  TERRAIN, WORLD_TYPES, isLandCode, isWaterCode, isForestCode,
  seasonOf, DAYS_PER_YEAR,
} from './terrain.js';
import { drawHomestead, drawVillager } from './sprites.js';
import { ANIMAL_INFO, distance } from './entities.js';
import { BUILDING_INFO } from './buildings.js';
import { ERA_NAMES } from './terrain.js';
import { STAGE_KEYS } from './settlements.js';

export const OVERLAY_IDS = Object.freeze([
  'natural', 'kingdoms', 'population', 'resources', 'trade', 'fertility', 'temperature', 'military', 'growth',
]);

const PALETTE = {
  [TERRAIN.DEEP_OCEAN]: [18, 50, 78],
  [TERRAIN.SHALLOW]: [46, 111, 140],
  [TERRAIN.BEACH]: [214, 195, 126],
  [TERRAIN.GRASS]: [107, 150, 76],
  [TERRAIN.FOREST]: [61, 112, 64],
  [TERRAIN.JUNGLE]: [43, 105, 60],
  [TERRAIN.MOUNTAIN]: [123, 127, 124],
  [TERRAIN.DESERT]: [212, 176, 106],
  [TERRAIN.SNOW]: [231, 238, 243],
  [TERRAIN.SWAMP]: [83, 107, 66],
  [TERRAIN.RIVER]: [60, 143, 188],
  [TERRAIN.VOLCANIC]: [61, 51, 51],
};

const OUTSIDE = '#0c2b3a';
const SEASON_TREES = [
  ['#4f8f4c', '#6ba65b', '#3d733e'],
  ['#4a8646', '#67a052', '#386c3a'],
  ['#b67a34', '#d19a4b', '#8a5c2c'],
  ['#6f8278', '#87978a', '#53665e'],
];

const BUILDING_COLORS = {
  tent: '#c49a5a',
  house: '#c9a063',
  farm: '#a5b84f',
  lumberCamp: '#9a6b3f',
  mine: '#8b8b84',
  storage: '#b08a52',
  market: '#d7a33f',
  workshop: '#b07d4f',
  blacksmith: '#8c6d54',
  barracks: '#a45a4a',
  watchtower: '#9a9485',
  harbor: '#6f9db0',
  townHall: '#d6b271',
  castle: '#a89a82',
};

function clamp(value, min, max) {
  return value < min ? min : value > max ? max : value;
}

function hash(x, y, seed = 1) {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(seed | 0, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function hexRgb(hex) {
  const value = parseInt(hex.slice(1), 16);
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
}

function rgbCss(r, g, b, a = 1) {
  return a >= 1 ? `rgb(${r},${g},${b})` : `rgba(${r},${g},${b},${a})`;
}

function shade(rgb, amount) {
  return [clamp(rgb[0] + amount, 0, 255), clamp(rgb[1] + amount, 0, 255), clamp(rgb[2] + amount, 0, 255)];
}

function lerpColor(a, b, t) {
  return [
    Math.round(a[0] + (b[0] - a[0]) * t),
    Math.round(a[1] + (b[1] - a[1]) * t),
    Math.round(a[2] + (b[2] - a[2]) * t),
  ];
}

function gradient(stops, t) {
  if (t <= 0) return stops[0];
  if (t >= 1) return stops[stops.length - 1];
  const scaled = t * (stops.length - 1);
  const index = Math.floor(scaled);
  return lerpColor(stops[index], stops[index + 1], scaled - index);
}

const HEAT_STOPS = {
  population: [[14, 24, 32], [28, 68, 82], [54, 156, 139], [221, 189, 92], [244, 240, 226]],
  resources: [[22, 38, 31], [61, 112, 55], [190, 167, 64], [213, 122, 58]],
  fertility: [[82, 64, 43], [135, 132, 58], [111, 165, 76], [93, 190, 103]],
  temperature: [[54, 100, 180], [92, 164, 188], [214, 191, 107], [212, 109, 64], [180, 48, 52]],
  military: [[24, 32, 40], [123, 75, 54], [190, 90, 58], [226, 156, 72]],
  growth: [[172, 61, 53], [201, 144, 63], [148, 179, 82], [63, 158, 108]],
};

function formatShort(n) {
  if (n >= 10000) return `${Math.round(n / 1000)}k`;
  if (n >= 1000) return `${(n / 1000).toFixed(1)}k`;
  return String(Math.round(n));
}

export class WorldRenderer {
  constructor(canvas, world) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { alpha: false });
    this.world = world;
    this.dpr = Math.min(2, (typeof window !== 'undefined' && window.devicePixelRatio) || 1);
    this.width = 1;
    this.height = 1;
    this.camera = { x: world.size / 2, y: world.size / 2, zoom: 4 };
    this.overlay = 'natural';
    this.selection = null;
    this.hover = null;
    this.brush = 0;
    this.showLabels = true;
    this.reducedMotion = false;
    this.stageNames = null;
    this.cacheTile = 8;
    this.terrainCanvas = null;
    this.vegetationCanvas = null;
    this.structuresCanvas = null;
    this.territorySoft = null;
    this.territoryStrong = null;
    this.heatCanvas = null;
    this.heatMode = '';
    this.revisions = { terrain: -1, vegetation: -1, structures: -1, borders: -1, heat: -1 };
    this.lastVegetationBuild = 0;
    this.lastTerrainBuild = 0;
    this.resize(canvas.clientWidth || 390, canvas.clientHeight || 844);
  }

  setWorld(world) {
    this.world = world;
    this.cacheTile = world.size <= 128 ? 8 : world.size <= 192 ? 6 : 5;
    this.revisions = { terrain: -1, vegetation: -1, structures: -1, borders: -1, heat: -1 };
    this.heatMode = '';
    this.camera = { x: world.size / 2, y: world.size / 2, zoom: this.minZoom() * 1.15 };
    this.selection = null;
  }

  resize(cssWidth, cssHeight) {
    this.width = Math.max(1, Math.round(cssWidth));
    this.height = Math.max(1, Math.round(cssHeight));
    this.dpr = Math.min(2, (typeof window !== 'undefined' && window.devicePixelRatio) || 1);
    this.canvas.width = Math.floor(this.width * this.dpr);
    this.canvas.height = Math.floor(this.height * this.dpr);
    this.canvas.style.width = `${this.width}px`;
    this.canvas.style.height = `${this.height}px`;
    this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    this.ctx.imageSmoothingEnabled = false;
  }

  minZoom() {
    return Math.min(this.width, this.height) / this.world.size;
  }

  fitZoom() {
    return Math.min(this.width / this.world.size, this.height / this.world.size) * 0.92;
  }

  maxZoom() {
    return 28;
  }

  setCamera(camera) {
    const size = this.world.size;
    const zoom = clamp(camera.zoom, this.minZoom() * 0.85, this.maxZoom());
    const halfW = this.width / (2 * zoom);
    const halfH = this.height / (2 * zoom);
    this.camera.zoom = zoom;
    this.camera.x = size * zoom <= this.width ? size / 2 : clamp(camera.x, halfW, size - halfW);
    this.camera.y = size * zoom <= this.height ? size / 2 : clamp(camera.y, halfH, size - halfH);
  }

  getCamera() {
    return { ...this.camera };
  }

  fitWorld() {
    this.setCamera({ x: this.world.size / 2, y: this.world.size / 2, zoom: this.fitZoom() });
  }

  centerOn(x, y, zoom = null) {
    this.setCamera({
      x,
      y,
      zoom: zoom == null ? this.camera.zoom : clamp(zoom, this.minZoom(), this.maxZoom()),
    });
  }

  screenToWorld(sx, sy) {
    return {
      x: (sx - this.width / 2) / this.camera.zoom + this.camera.x,
      y: (sy - this.height / 2) / this.camera.zoom + this.camera.y,
    };
  }

  worldToScreen(x, y) {
    return {
      x: (x - this.camera.x) * this.camera.zoom + this.width / 2,
      y: (y - this.camera.y) * this.camera.zoom + this.height / 2,
    };
  }

  visibleTiles(padding = 2) {
    const zoom = this.camera.zoom;
    const halfW = this.width / zoom / 2;
    const halfH = this.height / zoom / 2;
    return {
      minX: Math.max(0, Math.floor(this.camera.x - halfW) - padding),
      minY: Math.max(0, Math.floor(this.camera.y - halfH) - padding),
      maxX: Math.min(this.world.size - 1, Math.ceil(this.camera.x + halfW) + padding),
      maxY: Math.min(this.world.size - 1, Math.ceil(this.camera.y + halfH) + padding),
    };
  }

  setOverlay(mode) {
    this.overlay = OVERLAY_IDS.includes(mode) ? mode : 'natural';
    this.heatMode = '';
  }

  setSelection(selection) {
    this.selection = selection;
  }

  setBrush(brush) {
    this.brush = brush;
  }

  invalidateAll() {
    this.revisions = { terrain: -1, vegetation: -1, structures: -1, borders: -1, heat: -1 };
    this.heatMode = '';
  }

  ensureCaches(now = 0) {
    const world = this.world;
    if (!world) return;
    if (!this.terrainCanvas || this.revisions.terrain !== world.revision.terrain) {
      if (this.revisions.terrain === -1 || now - this.lastTerrainBuild > 240) {
        this.buildTerrainCache();
        this.revisions.terrain = world.revision.terrain;
        this.lastTerrainBuild = now;
      }
    }
    if (!this.vegetationCanvas || this.revisions.vegetation !== world.revision.vegetation) {
      if (this.revisions.vegetation === -1 || now - this.lastVegetationBuild > 650) {
        this.buildVegetationCache();
        this.revisions.vegetation = world.revision.vegetation;
        this.lastVegetationBuild = now;
      }
    }
    if (!this.structuresCanvas || this.revisions.structures !== world.revision.structures) {
      this.buildStructuresCache();
      this.revisions.structures = world.revision.structures;
    }
    if (!this.territorySoft || this.revisions.borders !== world.revision.borders) {
      this.buildTerritoryCache();
      this.revisions.borders = world.revision.borders;
    }
    if (this.overlay !== 'natural' && this.overlay !== 'kingdoms' && this.overlay !== 'trade') {
      const heatStamp = world.revision.borders * 1000 + world.revision.vegetation + Math.floor(world.tick / 60);
      if (this.heatMode !== this.overlay || this.revisions.heat !== heatStamp) {
        this.buildHeatCache(this.overlay);
        this.heatMode = this.overlay;
        this.revisions.heat = heatStamp;
      }
    }
  }

  buildTerrainCache() {
    const world = this.world;
    const scale = this.cacheTile;
    const size = world.size;
    const canvas = document.createElement('canvas');
    canvas.width = size * scale;
    canvas.height = size * scale;
    const ctx = canvas.getContext('2d');
    const image = ctx.createImageData(canvas.width, canvas.height);
    const data = image.data;
    for (let ty = 0; ty < size; ty += 1) {
      for (let tx = 0; tx < size; tx += 1) {
        const index = ty * size + tx;
        const code = world.terrain[index];
        const base = PALETTE[code] || PALETTE[TERRAIN.GRASS];
        const elevation = world.elevation[index];
        const water = isWaterCode(code);
        const slope = ty > 0 ? world.elevation[index - size] - elevation : 0;
        const seed = world.seed;
        for (let py = 0; py < scale; py += 1) {
          for (let px = 0; px < scale; px += 1) {
            const n = hash(tx * scale + px, ty * scale + py, seed);
            let variation = Math.round((n - 0.5) * 8);
            if (water) {
              const wave = Math.sin((tx + ty) * 0.9 + (px + py) * 0.55) > 0.72;
              variation += wave ? 7 : -3;
            } else {
              variation += Math.round((elevation - 130) * 0.055);
            }
            let rgb = shade(base, variation);
            if (!water && slope > 6) rgb = shade(rgb, 10);
            if (code === TERRAIN.MOUNTAIN) {
              const north = ty > 0 ? world.elevation[index - size] : elevation;
              const west = tx > 0 ? world.elevation[index - 1] : elevation;
              const tones = [
                [58, 68, 66], [66, 76, 73], [74, 84, 81], [83, 93, 89],
                [93, 103, 99], [104, 114, 109], [116, 126, 121], [129, 139, 134],
              ];
              const band = clamp(Math.floor((elevation - 150) / 15), 0, tones.length - 1);
              let rock = tones[band];
              if (py === 0 && elevation - north > 8) rock = shade(rock, -16);
              if (px === 2 && elevation - west > 8) rock = shade(rock, -11);
              if (elevation > 230 && hash(tx * 7 + px, ty * 5 + py, world.seed + 19) > 0.82) rock = shade(rock, 22);
              const edge = (tx > 0 && world.terrain[index - 1] !== TERRAIN.MOUNTAIN && px < 2)
                || (tx < size - 1 && world.terrain[index + 1] !== TERRAIN.MOUNTAIN && px >= scale - 2)
                || (ty > 0 && world.terrain[index - size] !== TERRAIN.MOUNTAIN && py < 2)
                || (ty < size - 1 && world.terrain[index + size] !== TERRAIN.MOUNTAIN && py >= scale - 2);
              if (edge) rock = shade(rock, -24);
              rgb = rock;
            } else if (code === TERRAIN.FOREST || code === TERRAIN.JUNGLE) {
              if (n > 0.87) rgb = shade(rgb, -18);
            } else if (code === TERRAIN.VOLCANIC) {
              if (hash(tx * 13 + px, ty * 17 + py, seed + 9) > 0.93) rgb = [210, 91, 42];
            } else if (code === TERRAIN.RIVER) {
              if (hash(tx * 5 + px, ty * 5 + py, seed + 7) > 0.82) rgb = shade(rgb, 24);
            } else if (code === TERRAIN.DESERT) {
              if (n > 0.91) rgb = shade(rgb, -16);
            } else if (code === TERRAIN.SNOW) {
              if (n > 0.88) rgb = [246, 250, 252];
            }
            const offset = ((ty * scale + py) * canvas.width + (tx * scale + px)) * 4;
            data[offset] = rgb[0];
            data[offset + 1] = rgb[1];
            data[offset + 2] = rgb[2];
            data[offset + 3] = 255;
          }
        }
      }
    }
    ctx.putImageData(image, 0, 0);
    // Draw a few wide, jagged ridges. Tiny per-tile triangles look like tents;
    // one connected silhouette reads as a mountain range at phone scale.
    const candidates = [];
    for (let ty = 1; ty < size - 1; ty += 1) {
      for (let tx = 1; tx < size - 1; tx += 1) {
        const index = ty * size + tx;
        if (world.terrain[index] !== TERRAIN.MOUNTAIN) continue;
        const elevation = world.elevation[index];
        if (elevation < 196) continue;
        const localMax = elevation >= world.elevation[index - 1]
          && elevation >= world.elevation[index + 1]
          && elevation >= world.elevation[index - size]
          && elevation >= world.elevation[index + size];
        if (!localMax && elevation < 228) continue;
        candidates.push({ tx, ty, elevation });
      }
    }
    candidates.sort((a, b) => b.elevation - a.elevation);
    const ridges = [];
    for (const candidate of candidates) {
      if (ridges.length >= 10) break;
      if (ridges.every((other) => Math.hypot(other.tx - candidate.tx, other.ty - candidate.ty) >= 6)) ridges.push(candidate);
    }
    for (const ridge of ridges) {
      const baseX = ridge.tx * scale;
      const baseY = ridge.ty * scale + scale - 1;
      const width = Math.round(scale * (4.2 + (ridge.elevation / 255) * 2.6));
      const height = Math.round(scale * (1.55 + (ridge.elevation / 255) * 1.55));
      const profile = [];
      for (let x = 0; x < width; x += 1) {
        const u = x / (width - 1);
        const peaks = [
          { at: 0.2, width: 0.22, h: 0.55 },
          { at: 0.52, width: 0.19, h: 1 },
          { at: 0.8, width: 0.23, h: 0.68 },
        ];
        let h = 0;
        for (const peak of peaks) {
          const d = Math.abs(u - peak.at) / peak.width;
          if (d < 1) h = Math.max(h, peak.h * (1 - d));
        }
        h *= height;
        h += (hash(ridge.tx * 31 + x, ridge.ty, world.seed + 3) - 0.5) * scale * 0.55;
        profile.push(Math.max(1, Math.round(h)));
      }
      // Soft ground shadow.
      ctx.fillStyle = 'rgba(31,41,39,0.32)';
      for (let x = 0; x < width; x += 1) {
        ctx.fillRect(baseX + x + 2, baseY - profile[x] + 2, 1, profile[x] + 2);
      }
      // Rock face, dark on the left and lit on the right.
      for (let x = 0; x < width; x += 1) {
        const u = x / Math.max(1, width - 1);
        const h = profile[x];
        const top = baseY - h;
        const lit = u < 0.16 ? -26 : u < 0.5 ? -8 : u < 0.8 ? 16 : 28;
        for (let y = 0; y < h; y += 1) {
          const depth = y / h;
          const band = Math.round(lit - depth * 18);
          ctx.fillStyle = `rgb(${112 + band},${124 + band},${119 + band})`;
          ctx.fillRect(baseX + x, top + y, 1, 1);
        }
        ctx.fillStyle = 'rgba(45,56,53,0.85)';
        ctx.fillRect(baseX + x, top, 1, 1);
        if (ridge.elevation > 218 && h > height * 0.58) {
          const snowDepth = Math.max(1, Math.round((h - height * 0.5) * 0.2 + hash(x, ridge.ty, 7) * scale * 0.35));
          ctx.fillStyle = 'rgba(233,240,241,0.94)';
          ctx.fillRect(baseX + x, top, 1, snowDepth);
          if (hash(x, ridge.ty, world.seed + 12) > 0.72) {
            ctx.fillRect(baseX + x, top, 1, snowDepth + 1);
          }
        }
      }
      // A couple of horizontal strata.
      ctx.fillStyle = 'rgba(58,69,65,0.32)';
      for (let x = 0; x < width; x += 1) {
        const h = profile[x];
        if (h > height * 0.35) {
          ctx.fillRect(baseX + x, baseY - Math.round(h * 0.38), 1, 1);
          ctx.fillRect(baseX + x, baseY - Math.round(h * 0.64), 1, 1);
        }
      }
    }
    this.terrainCanvas = canvas;
  }

  buildVegetationCache() {
    const world = this.world;
    const scale = this.cacheTile;
    const canvas = document.createElement('canvas');
    canvas.width = world.size * scale;
    canvas.height = world.size * scale;
    const ctx = canvas.getContext('2d');
    const season = seasonOf(world.tick);
    const colors = SEASON_TREES[season];
    for (let ty = 0; ty < world.size; ty += 1) {
      for (let tx = 0; tx < world.size; tx += 1) {
        const index = ty * world.size + tx;
        const code = world.terrain[index];
        const veg = world.vegetation[index];
        if (isWaterCode(code) || veg < 4) continue;
        const cx = tx * scale;
        const cy = ty * scale;
        if (code === TERRAIN.FOREST || code === TERRAIN.JUNGLE) {
          const amount = code === TERRAIN.JUNGLE && veg > 88 ? 2 : 1;
          const jungle = code === TERRAIN.JUNGLE;
          for (let i = 0; i < amount; i += 1) {
            const px = cx + Math.floor(hash(tx, ty + i * 31, world.seed) * (scale - 4)) + 1;
            const py = cy + Math.floor(hash(tx + i * 41, ty, world.seed + 2) * (scale - 5)) + 2;
            ctx.fillStyle = '#5d3d27';
            ctx.fillRect(px + 1, py + 3, 1, 2);
            ctx.fillStyle = jungle ? '#2f7a48' : colors[0];
            ctx.fillRect(px, py + 1, 4, 2);
            ctx.fillRect(px + 1, py, 2, 3);
            ctx.fillStyle = jungle ? '#4d9b5f' : colors[1];
            ctx.fillRect(px + 1, py, 2, 1);
            ctx.fillRect(px + 2, py + 2, 2, 1);
          }
        } else if (code === TERRAIN.GRASS) {
          const tufts = 1;
          for (let i = 0; i < tufts; i += 1) {
            const px = cx + Math.floor(hash(tx * 3 + i, ty, world.seed) * (scale - 1));
            const py = cy + Math.floor(hash(tx, ty * 5 + i, world.seed + 1) * (scale - 2));
            ctx.fillStyle = colors[2];
            ctx.fillRect(px, py, 1, 2);
            if (hash(tx + i, ty, world.seed + 8) > 0.985) {
              ctx.fillStyle = season === 2 ? '#e2c45a' : '#f0e7c2';
              ctx.fillRect(px + 1, py - 1, 1, 1);
            }
          }
        } else if (code === TERRAIN.SWAMP) {
          const px = cx + Math.floor(hash(tx, ty, world.seed) * (scale - 2));
          const py = cy + Math.floor(hash(tx + 4, ty + 1, world.seed) * (scale - 2));
          ctx.fillStyle = '#748250';
          ctx.fillRect(px, py, 1, 2);
          ctx.fillStyle = '#4f643c';
          ctx.fillRect(px + 1, py - 1, 1, 1);
        } else if (code === TERRAIN.SNOW) {
          const px = cx + Math.floor(hash(tx, ty, world.seed) * scale);
          const py = cy + Math.floor(hash(tx + 2, ty + 3, world.seed) * scale);
          ctx.fillStyle = 'rgba(255,255,255,0.7)';
          ctx.fillRect(px, py, 1, 1);
        }
      }
    }
    this.vegetationCanvas = canvas;
  }

  buildStructuresCache() {
    const world = this.world;
    const scale = this.cacheTile;
    const canvas = document.createElement('canvas');
    canvas.width = world.size * scale;
    canvas.height = world.size * scale;
    const ctx = canvas.getContext('2d');
    for (let ty = 0; ty < world.size; ty += 1) {
      for (let tx = 0; tx < world.size; tx += 1) {
        const index = ty * world.size + tx;
        if (!world.roads[index]) continue;
        if (!isLandCode(world.terrain[index])) continue;
        const cx = tx * scale;
        const cy = ty * scale;
        ctx.fillStyle = '#b49a6a';
        ctx.globalAlpha = 0.42;
        ctx.fillRect(cx + Math.floor(scale / 2) - 1, cy + 3, 2, scale - 3);
        if (world.roads[index + 1]) ctx.fillRect(cx + scale - 3, cy + Math.floor(scale / 2) - 1, 5, 2);
        if (index + world.size < world.roads.length && world.roads[index + world.size]) {
          ctx.fillRect(cx + Math.floor(scale / 2) - 1, cy + scale - 3, 2, 5);
        }
        ctx.globalAlpha = 1;
      }
    }
    this.structuresCanvas = canvas;
  }

  buildTerritoryCache() {
    const world = this.world;
    const scale = 3;
    const width = world.size * scale;
    const soft = document.createElement('canvas');
    const strong = document.createElement('canvas');
    soft.width = width;
    soft.height = width;
    strong.width = width;
    strong.height = width;
    const softCtx = soft.getContext('2d');
    const strongCtx = strong.getContext('2d');
    const colors = new Map();
    for (const kingdom of world.kingdoms) colors.set(kingdom.id, kingdom.color);
    for (let ty = 0; ty < world.size; ty += 1) {
      for (let tx = 0; tx < world.size; tx += 1) {
        const index = ty * world.size + tx;
        const owner = world.owner[index];
        const claim = world.claim[index];
        if (!owner && !claim) continue;
        const color = colors.get(owner) || '#b9a47a';
        softCtx.globalAlpha = owner ? 0.14 : 0.08;
        softCtx.fillStyle = color;
        softCtx.fillRect(tx * scale, ty * scale, scale, scale);
        strongCtx.globalAlpha = owner ? 0.46 : 0.18;
        strongCtx.fillStyle = color;
        strongCtx.fillRect(tx * scale, ty * scale, scale, scale);
        const edges = [
          [tx === 0 || world.owner[index - 1] !== owner, 0, 0, 1, scale],
          [ty === 0 || world.owner[index - world.size] !== owner, 0, 0, scale, 1],
          [tx === world.size - 1 || world.owner[index + 1] !== owner, scale - 1, 0, 1, scale],
          [ty === world.size - 1 || world.owner[index + world.size] !== owner, 0, scale - 1, scale, 1],
        ];
        for (const [edge, ex, ey, ew, eh] of edges) {
          if (!edge || !owner) continue;
          softCtx.globalAlpha = 0.7;
          softCtx.fillStyle = color;
          softCtx.fillRect(tx * scale + ex, ty * scale + ey, ew, eh);
          strongCtx.globalAlpha = 0.96;
          strongCtx.fillStyle = color;
          strongCtx.fillRect(tx * scale + ex, ty * scale + ey, ew, eh);
        }
      }
    }
    softCtx.globalAlpha = 1;
    strongCtx.globalAlpha = 1;
    this.territorySoft = soft;
    this.territoryStrong = strong;
  }

  buildHeatCache(mode) {
    const world = this.world;
    const size = world.size;
    const count = size * size;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    const image = ctx.createImageData(size, size);
    const data = image.data;
    let values = new Float32Array(count);
    let max = 0.0001;
    if (mode === 'population') {
      for (const human of world.humans) {
        if (!human.alive) continue;
        const index = clamp(Math.floor(human.y), 0, size - 1) * size + clamp(Math.floor(human.x), 0, size - 1);
        values[index] += 2;
      }
      for (const settlement of world.settlements) {
        if (!settlement.alive) continue;
        const cx = Math.floor(settlement.x);
        const cy = Math.floor(settlement.y);
        const index = cy * size + cx;
        values[index] += settlement.population * 0.8;
        const spread = Math.max(2, Math.min(8, Math.floor(settlement.claimRadius)));
        for (let dy = -spread; dy <= spread; dy += 1) {
          for (let dx = -spread; dx <= spread; dx += 1) {
            const dist = Math.hypot(dx, dy);
            if (dist > spread) continue;
            const x = cx + dx;
            const y = cy + dy;
            if (x < 0 || y < 0 || x >= size || y >= size) continue;
            values[y * size + x] += settlement.population * 0.28 * (1 - dist / spread);
          }
        }
      }
      for (const value of values) max = Math.max(max, value);
    } else if (mode === 'resources') {
      for (let i = 0; i < count; i += 1) {
        let value = 0;
        if (isLandCode(world.terrain[i])) {
          const code = world.terrain[i];
          value += world.vegetation[i] * 0.35;
          if (isForestCode(code)) value += 18;
          if (code === TERRAIN.MOUNTAIN) value += 22;
          if (world.ore[i] > 130) value += 24;
          value += world.fertility[i] * 0.25;
        } else if (world.terrain[i] === TERRAIN.SHALLOW) {
          value += 16;
        }
        values[i] = value;
        max = Math.max(max, value);
      }
    } else if (mode === 'fertility') {
      for (let i = 0; i < count; i += 1) values[i] = isLandCode(world.terrain[i]) ? world.fertility[i] : 0;
      max = 100;
    } else if (mode === 'temperature') {
      for (let i = 0; i < count; i += 1) values[i] = world.temperature[i];
      max = 255;
    } else if (mode === 'military') {
      const colors = new Map();
      for (const kingdom of world.kingdoms) colors.set(kingdom.id, hexRgb(kingdom.color));
      const influence = new Float32Array(count);
      for (const settlement of world.settlements) {
        if (!settlement.alive) continue;
        const kingdom = world.maps.kingdoms.get(settlement.kingdomId);
        if (!kingdom) continue;
        const strength = Math.max(1, kingdom.military + (settlement.soldiers || 0) * 2);
        const radius = 5 + settlement.stage * 1.6;
        for (let dy = -radius; dy <= radius; dy += 1) {
          for (let dx = -radius; dx <= radius; dx += 1) {
            const dist = Math.sqrt(dx * dx + dy * dy);
            if (dist > radius) continue;
            const x = Math.floor(settlement.x) + dx;
            const y = Math.floor(settlement.y) + dy;
            if (x < 0 || y < 0 || x >= size || y >= size) continue;
            const index = y * size + x;
            const value = strength * (1 - dist / radius);
            if (value > influence[index]) influence[index] = value;
            max = Math.max(max, value);
          }
        }
      }
      const kingdomAt = new Uint32Array(count);
      for (const settlement of world.settlements) {
        if (!settlement.alive) continue;
        const radius = 5 + settlement.stage * 1.6;
        for (let dy = -radius; dy <= radius; dy += 1) {
          for (let dx = -radius; dx <= radius; dx += 1) {
            const x = Math.floor(settlement.x) + dx;
            const y = Math.floor(settlement.y) + dy;
            if (x < 0 || y < 0 || x >= size || y >= size) continue;
            const index = y * size + x;
            if (world.owner[index]) kingdomAt[index] = world.owner[index];
          }
        }
      }
      for (let i = 0; i < count; i += 1) {
        const t = max > 0 ? influence[i] / max : 0;
        const color = colors.get(kingdomAt[i]) || [220, 120, 70];
        const offset = i * 4;
        data[offset] = color[0];
        data[offset + 1] = color[1];
        data[offset + 2] = color[2];
        data[offset + 3] = Math.round(Math.min(0.9, 0.22 + t * 0.68) * 255);
      }
      ctx.putImageData(image, 0, 0);
      this.heatCanvas = canvas;
      return;
    } else if (mode === 'growth') {
      for (let i = 0; i < count; i += 1) values[i] = -2;
      for (const settlement of world.settlements) {
        if (!settlement.alive) continue;
        const radius = 3 + settlement.stage * 1.4;
        for (let dy = -radius; dy <= radius; dy += 1) {
          for (let dx = -radius; dx <= radius; dx += 1) {
            const x = Math.floor(settlement.x) + dx;
            const y = Math.floor(settlement.y) + dy;
            if (x < 0 || y < 0 || x >= size || y >= size) continue;
            const index = y * size + x;
            const dist = Math.sqrt(dx * dx + dy * dy);
            const value = (settlement.growth || 0) + (settlement.stability - 50) * 0.04 - dist * 0.08;
            if (value > values[index]) values[index] = value;
          }
        }
      }
      for (let i = 0; i < count; i += 1) values[i] = clamp((values[i] + 3) / 8, 0, 1);
      max = 1;
    }
    for (let i = 0; i < count; i += 1) {
      const t = mode === 'growth' ? values[i] : values[i] / max;
      const color = gradient(HEAT_STOPS[mode] || HEAT_STOPS.population, clamp(t, 0, 1));
      const offset = i * 4;
      data[offset] = color[0];
      data[offset + 1] = color[1];
      data[offset + 2] = color[2];
      data[offset + 3] = values[i] <= 0 ? 0 : Math.round(clamp(0.16 + t * 0.72, 0, 0.88) * 255);
    }
    ctx.putImageData(image, 0, 0);
    this.heatCanvas = canvas;
  }

  drawScene(ctx, width, height, camera, options = {}) {
    const world = this.world;
    const zoom = camera.zoom;
    const ox = width / 2 - camera.x * zoom;
    const oy = height / 2 - camera.y * zoom;
    const overlay = options.overlay || 'natural';
    const now = options.now || 0;
    ctx.save();
    ctx.imageSmoothingEnabled = false;
    ctx.fillStyle = OUTSIDE;
    ctx.fillRect(0, 0, width, height);
    // The sea continues beyond the map edge. Sparse moving glints keep the
    // background from reading as a dead black band on a phone.
    ctx.fillStyle = 'rgba(95,160,178,0.13)';
    for (let i = 0; i < 90; i += 1) {
      const gx = ((i * 149.7 + now * 0.012) % (width + 40)) - 20;
      const gy = (i * 97.3) % height;
      ctx.fillRect(Math.floor(gx), Math.floor(gy), 2 + (i % 4), 1);
    }
    if (this.terrainCanvas) ctx.drawImage(this.terrainCanvas, ox, oy, world.size * zoom, world.size * zoom);
    if (this.vegetationCanvas) ctx.drawImage(this.vegetationCanvas, ox, oy, world.size * zoom, world.size * zoom);
    this.drawWater(ctx, width, height, camera, now);
    if (overlay === 'kingdoms' && this.territoryStrong) {
      ctx.globalAlpha = 1;
      ctx.drawImage(this.territoryStrong, ox, oy, world.size * zoom, world.size * zoom);
      ctx.globalAlpha = 1;
    } else if (this.territorySoft) {
      ctx.drawImage(this.territorySoft, ox, oy, world.size * zoom, world.size * zoom);
    }
    if (this.heatCanvas && ['population', 'resources', 'fertility', 'temperature', 'military', 'growth'].includes(overlay)) {
      ctx.globalAlpha = overlay === 'military' ? 0.94 : 0.7;
      ctx.drawImage(this.heatCanvas, ox, oy, world.size * zoom, world.size * zoom);
      ctx.globalAlpha = 1;
    }
    if (this.structuresCanvas) ctx.drawImage(this.structuresCanvas, ox, oy, world.size * zoom, world.size * zoom);
    this.drawTrade(ctx, width, height, camera, now, overlay);
    this.drawBuildings(ctx, width, height, camera, now, options);
    this.drawEntities(ctx, width, height, camera, now, options);
    this.drawSettlements(ctx, width, height, camera, now, options);
    this.drawFires(ctx, width, height, camera, now);
    this.drawEffects(ctx, width, height, camera, now);
    this.drawWeather(ctx, width, height, now);
    this.drawSelection(ctx, width, height, camera, options);
    this.drawBrush(ctx, camera, options);
    ctx.restore();
  }

  drawWater(ctx, width, height, camera, now) {
    if (this.reducedMotion) return;
    const world = this.world;
    const zoom = camera.zoom;
    if (zoom < 2.3) return;
    const bounds = this.visibleTiles(1);
    const ox = width / 2 - camera.x * zoom;
    const oy = height / 2 - camera.y * zoom;
    const phase = now / 900;
    ctx.fillStyle = 'rgba(190,230,236,0.46)';
    for (let ty = bounds.minY; ty <= bounds.maxY; ty += 1) {
      for (let tx = bounds.minX; tx <= bounds.maxX; tx += 1) {
        const index = ty * world.size + tx;
        const code = world.terrain[index];
        if (!isWaterCode(code)) continue;
        const seed = hash(tx, ty, world.seed + 4);
        if (seed > 0.16) continue;
        const sx = ox + tx * zoom;
        const sy = oy + ty * zoom;
        const px = sx + zoom * (0.2 + hash(tx, ty, 2) * 0.55);
        const py = sy + zoom * (0.24 + hash(tx, ty, 5) * 0.5) + Math.sin(phase + seed * 20) * 0.8;
        const length = Math.max(1, zoom * (0.18 + seed * 0.6));
        ctx.fillRect(Math.floor(px), Math.floor(py), Math.ceil(length), Math.max(1, Math.round(zoom * 0.09)));
      }
    }
    // Shore foam.
    if (zoom > 4) {
      ctx.fillStyle = 'rgba(240,247,238,0.26)';
      for (let ty = bounds.minY; ty <= bounds.maxY; ty += 1) {
        for (let tx = bounds.minX; tx <= bounds.maxX; tx += 1) {
          const index = ty * world.size + tx;
          if (isWaterCode(world.terrain[index])) continue;
          let nearWater = false;
          for (const other of [index - 1, index + 1, index - world.size, index + world.size]) {
            if (other >= 0 && other < world.terrain.length && isWaterCode(world.terrain[other])) {
              nearWater = true;
              break;
            }
          }
          if (!nearWater) continue;
          const sx = ox + tx * zoom;
          const sy = oy + ty * zoom;
          ctx.fillRect(Math.floor(sx), Math.floor(sy + zoom * 0.8), Math.ceil(zoom * 0.4), 1);
        }
      }
    }
  }

  drawBuildings(ctx, width, height, camera, now, options) {
    const world = this.world;
    const zoom = camera.zoom;
    if (zoom < 2.4) return;
    const originX = width / 2 - camera.x * zoom;
    const originY = height / 2 - camera.y * zoom;
    const halfW = width / 2 + zoom * 3;
    const halfH = height / 2 + zoom * 3;
    for (const building of world.buildings) {
      const sx = originX + (building.x + 0.5) * zoom;
      const sy = originY + (building.y + 0.5) * zoom;
      if (sx < -halfW || sy < -halfH || sx > width + halfW || sy > height + halfH) continue;
      const settlement = world.maps.settlements.get(building.settlementId);
      const kingdom = settlement ? world.maps.kingdoms.get(settlement.kingdomId) : null;
      this.drawBuilding(ctx, building, sx, sy, zoom, kingdom);
      if (!this.reducedMotion && building.complete && building.active && ['house', 'blacksmith', 'workshop', 'townHall'].includes(building.type) && zoom > 7) {
        const t = now / 800 + building.id * 1.7;
        ctx.fillStyle = 'rgba(224,216,200,0.22)';
        for (let i = 0; i < 2; i += 1) {
          const rise = ((t + i * 0.55) % 1);
          const size = Math.max(1, zoom * 0.12 * (1 + rise));
          ctx.fillRect(
            Math.floor(sx + zoom * 0.12 + Math.sin(t * 2 + i) * zoom * 0.14),
            Math.floor(sy - zoom * 0.55 - rise * zoom * 1.5),
            Math.ceil(size), Math.ceil(size),
          );
        }
      }
    }
  }

  drawBuilding(ctx, building, sx, sy, zoom, kingdom) {
    const size = Math.max(3, Math.round(zoom * 0.72));
    const x = Math.round(sx - size / 2);
    const y = Math.round(sy - size / 2);
    const base = BUILDING_COLORS[building.type] || '#b08a52';
    if (zoom >= 13 && building.complete && (building.type === 'house' || building.type === 'farm')) {
      drawHomestead(ctx, building.type, sx, sy, Math.round(zoom));
      return;
    }
    if (building.ruined && !building.complete) {
      ctx.fillStyle = '#5f5b52';
      ctx.fillRect(x, y + size * 0.3, size, Math.max(2, size * 0.5));
      ctx.fillStyle = '#7e776a';
      ctx.fillRect(x + size * 0.2, y + size * 0.25, Math.max(1, size * 0.3), Math.max(1, size * 0.25));
      ctx.fillStyle = '#4d4942';
      ctx.fillRect(x + size * 0.55, y + size * 0.15, Math.max(1, size * 0.3), Math.max(1, size * 0.35));
      return;
    }
    if (!building.complete) {
      const progress = Math.min(1, building.progress / Math.max(1, building.work || BUILDING_INFO[building.type]?.work || 30));
      ctx.fillStyle = 'rgba(30,35,32,0.5)';
      ctx.fillRect(x, y + size * 0.25, size, Math.max(2, size * 0.7));
      ctx.fillStyle = base;
      ctx.fillRect(x, y + size * (0.85 - progress * 0.6), size, Math.max(1, size * progress * 0.6));
      ctx.fillStyle = 'rgba(244,232,198,0.5)';
      ctx.fillRect(x, y + size * 0.18, Math.max(1, size * 0.25), Math.max(1, size * 0.25));
      return;
    }
    ctx.fillStyle = 'rgba(20,28,24,0.34)';
    ctx.fillRect(x + Math.max(1, size * 0.14), y + size * 0.65, size, Math.max(2, size * 0.3));
    if (building.type === 'tent') {
      ctx.fillStyle = base;
      for (let i = 0; i < 3; i += 1) ctx.fillRect(x + size * (0.18 + i * 0.16), y + size * (0.25 + i * 0.17), size * (0.64 - i * 0.32), Math.max(1, size * 0.22));
      ctx.fillStyle = '#614b33';
      ctx.fillRect(x + size * 0.47, y + size * 0.56, Math.max(1, size * 0.1), size * 0.28);
    } else if (building.type === 'farm') {
      ctx.fillStyle = '#776b37';
      ctx.fillRect(x, y + size * 0.15, size, size * 0.72);
      ctx.fillStyle = '#a9b847';
      for (let row = 0; row < 3; row += 1) ctx.fillRect(x + 1, y + size * (0.24 + row * 0.19), size - 2, Math.max(1, size * 0.1));
      if (size > 6) {
        ctx.fillStyle = '#d1bd65';
        ctx.fillRect(x + 1, y + size * 0.08, size - 2, Math.max(1, size * 0.08));
      }
    } else if (building.type === 'lumberCamp') {
      ctx.fillStyle = base;
      ctx.fillRect(x + size * 0.05, y + size * 0.28, size * 0.9, size * 0.52);
      ctx.fillStyle = '#60452b';
      ctx.fillRect(x + size * 0.08, y + size * 0.62, size * 0.55, Math.max(1, size * 0.12));
      ctx.fillStyle = '#3f6d38';
      ctx.fillRect(x + size * 0.72, y + size * 0.36, size * 0.16, size * 0.16);
    } else if (building.type === 'mine') {
      ctx.fillStyle = base;
      for (let i = 0; i < 3; i += 1) ctx.fillRect(x + size * (0.1 + i * 0.12), y + size * (0.3 + i * 0.08), size * (0.8 - i * 0.12), Math.max(1, size * 0.2));
      ctx.fillStyle = '#3d3a37';
      ctx.fillRect(x + size * 0.38, y + size * 0.5, size * 0.25, size * 0.3);
    } else if (building.type === 'storage') {
      ctx.fillStyle = base;
      ctx.fillRect(x + size * 0.12, y + size * 0.27, size * 0.76, size * 0.5);
      ctx.fillStyle = '#7a5b35';
      ctx.fillRect(x + size * 0.12, y + size * 0.42, size * 0.76, Math.max(1, size * 0.08));
      ctx.fillStyle = '#e1c68d';
      ctx.fillRect(x + size * 0.46, y + size * 0.48, Math.max(1, size * 0.08), size * 0.12);
    } else if (building.type === 'market') {
      ctx.fillStyle = base;
      ctx.fillRect(x + size * 0.08, y + size * 0.42, size * 0.84, size * 0.36);
      ctx.fillStyle = '#e4d3a0';
      for (let i = 0; i < 4; i += 1) ctx.fillRect(x + size * (0.1 + i * 0.21), y + size * 0.2, size * 0.16, size * 0.22);
      ctx.fillStyle = '#9d4f3d';
      ctx.fillRect(x + size * 0.31, y + size * 0.28, size * 0.38, Math.max(1, size * 0.1));
    } else if (building.type === 'workshop') {
      ctx.fillStyle = base;
      ctx.fillRect(x + size * 0.1, y + size * 0.32, size * 0.8, size * 0.46);
      ctx.fillStyle = '#584b3c';
      ctx.fillRect(x + size * 0.2, y + size * 0.64, size * 0.6, Math.max(1, size * 0.1));
      ctx.fillStyle = '#d0c298';
      ctx.fillRect(x + size * 0.42, y + size * 0.38, Math.max(1, size * 0.16), Math.max(1, size * 0.16));
    } else if (building.type === 'blacksmith') {
      ctx.fillStyle = base;
      ctx.fillRect(x + size * 0.08, y + size * 0.3, size * 0.84, size * 0.48);
      ctx.fillStyle = '#3b3330';
      ctx.fillRect(x + size * 0.26, y + size * 0.5, size * 0.48, size * 0.28);
      ctx.fillStyle = '#e2843f';
      ctx.fillRect(x + size * 0.44, y + size * 0.44, Math.max(1, size * 0.2), Math.max(1, size * 0.12));
    } else if (building.type === 'barracks') {
      ctx.fillStyle = base;
      ctx.fillRect(x + size * 0.05, y + size * 0.28, size * 0.9, size * 0.52);
      ctx.fillStyle = '#5e3933';
      ctx.fillRect(x + size * 0.15, y + size * 0.18, size * 0.7, Math.max(1, size * 0.15));
      ctx.fillStyle = '#e1c77c';
      ctx.fillRect(x + size * 0.46, y + size * 0.42, Math.max(1, size * 0.1), Math.max(1, size * 0.24));
    } else if (building.type === 'watchtower') {
      ctx.fillStyle = base;
      ctx.fillRect(x + size * 0.32, y + size * 0.12, size * 0.36, size * 0.72);
      ctx.fillStyle = '#655f54';
      ctx.fillRect(x + size * 0.2, y + size * 0.1, size * 0.6, size * 0.16);
      ctx.fillStyle = kingdom?.color || '#d6c9a2';
      ctx.fillRect(x + size * 0.58, y + size * 0.02, Math.max(1, size * 0.05), size * 0.26);
      ctx.fillStyle = '#e3cfa0';
      ctx.fillRect(x + size * 0.38, y + size * 0.42, Math.max(1, size * 0.12), Math.max(1, size * 0.12));
    } else if (building.type === 'harbor') {
      ctx.fillStyle = '#8f7351';
      ctx.fillRect(x + size * 0.04, y + size * 0.54, size * 0.92, Math.max(1, size * 0.12));
      ctx.fillRect(x + size * 0.16, y + size * 0.46, Math.max(1, size * 0.1), size * 0.45);
      ctx.fillRect(x + size * 0.7, y + size * 0.46, Math.max(1, size * 0.1), size * 0.45);
      ctx.fillStyle = '#d9e6e6';
      ctx.fillRect(x + size * 0.78, y + size * 0.15, Math.max(1, size * 0.12), size * 0.35);
    } else if (building.type === 'townHall') {
      ctx.fillStyle = base;
      ctx.fillRect(x + size * 0.04, y + size * 0.3, size * 0.92, size * 0.5);
      ctx.fillStyle = '#7b5a3d';
      ctx.fillRect(x + size * 0.12, y + size * 0.16, size * 0.76, Math.max(1, size * 0.16));
      ctx.fillStyle = kingdom?.color || '#b44e45';
      ctx.fillRect(x + size * 0.72, y, Math.max(1, size * 0.06), size * 0.22);
      ctx.fillStyle = '#f2dfb2';
      ctx.fillRect(x + size * 0.42, y + size * 0.5, Math.max(1, size * 0.16), Math.max(1, size * 0.3));
    } else if (building.type === 'castle') {
      ctx.fillStyle = base;
      ctx.fillRect(x + size * 0.02, y + size * 0.26, size * 0.96, size * 0.56);
      for (let i = 0; i < 4; i += 1) ctx.fillRect(x + size * (0.04 + i * 0.24), y + size * 0.14, size * 0.16, size * 0.18);
      ctx.fillStyle = '#4e4a45';
      ctx.fillRect(x + size * 0.4, y + size * 0.5, size * 0.2, size * 0.31);
      ctx.fillStyle = kingdom?.color || '#b44e45';
      ctx.fillRect(x + size * 0.48, y + size * 0.02, Math.max(1, size * 0.05), size * 0.28);
    } else {
      ctx.fillStyle = base;
      ctx.fillRect(x + size * 0.12, y + size * 0.32, size * 0.76, size * 0.48);
      ctx.fillStyle = '#5c4732';
      ctx.fillRect(x + size * 0.12, y + size * 0.2, size * 0.76, Math.max(1, size * 0.15));
      ctx.fillStyle = '#443e38';
      ctx.fillRect(x + size * 0.43, y + size * 0.55, Math.max(1, size * 0.16), Math.max(1, size * 0.25));
    }
  }

  drawEntities(ctx, width, height, camera, now, options) {
    const world = this.world;
    const zoom = camera.zoom;
    const originX = width / 2 - camera.x * zoom;
    const originY = height / 2 - camera.y * zoom;
    const margin = 20;
    if (zoom >= 5.2) {
      for (const human of world.humans) {
        if (!human.alive) continue;
        const sx = originX + human.x * zoom;
        const sy = originY + human.y * zoom;
        if (sx < -margin || sy < -margin || sx > width + margin || sy > height + margin) continue;
        this.drawHuman(ctx, human, sx, sy, zoom, now);
      }
    } else {
      for (const human of world.humans) {
        if (!human.alive) continue;
        const sx = originX + human.x * zoom;
        const sy = originY + human.y * zoom;
        if (sx < 0 || sy < 0 || sx > width || sy > height) continue;
        const kingdom = world.maps.kingdoms.get(human.kingdomId);
        ctx.fillStyle = kingdom?.color || '#e3cf9b';
        ctx.fillRect(Math.floor(sx), Math.floor(sy), 2, 2);
      }
    }
    for (const animal of world.animals) {
      if (!animal.alive) continue;
      const sx = originX + animal.x * zoom;
      const sy = originY + animal.y * zoom;
      if (sx < -margin || sy < -margin || sx > width + margin || sy > height + margin) continue;
      this.drawAnimal(ctx, animal, sx, sy, zoom, now);
    }
    void options;
  }

  drawHuman(ctx, human, sx, sy, zoom, now) {
    if (zoom >= 13) {
      const size = Math.round(zoom * (human.occupation === 'child' ? 0.7 : 0.94));
      const stride = !this.reducedMotion && human.path?.length ? Math.sign(Math.sin(now / 135 + human.id)) : 0;
      ctx.fillStyle = 'rgba(15,24,30,.4)';
      ctx.fillRect(sx - size * 0.32, sy + size * 0.35, size * 0.64, size * 0.13);
      drawVillager(ctx, human, sx, sy, size, stride, this.world.maps.kingdoms.get(human.kingdomId)?.color);
      if (this.selection?.type === 'human' && this.selection.id === human.id) {
        ctx.strokeStyle = '#ffed83';
        ctx.lineWidth = 2;
        ctx.strokeRect(sx - size * 0.45, sy - size * 0.5, size * 0.9, size);
      }
      return;
    }
    const size = clamp(zoom * 0.52, 3.5, 10);
    const x = Math.round(sx - size / 2);
    const y = Math.round(sy - size / 2);
    const kingdom = this.world.maps.kingdoms.get(human.kingdomId);
    const body = kingdom?.color || '#d8c69c';
    const skin = ['#e5c29b', '#c98f6b', '#8f5d43'][human.id % 3];
    const walk = !this.reducedMotion && human.path ? Math.sin(now / 140 + human.id) * Math.max(1, size * 0.14) : 0;
    ctx.fillStyle = 'rgba(20,25,22,0.3)';
    ctx.fillRect(x, y + size * 0.9, size, Math.max(1, size * 0.16));
    ctx.fillStyle = body;
    ctx.fillRect(x + size * 0.2, y + size * 0.32, size * 0.6, size * 0.42);
    ctx.fillStyle = skin;
    ctx.fillRect(x + size * 0.28, y + size * 0.06, size * 0.44, size * 0.3);
    ctx.fillStyle = human.soldier ? '#d8d3c2' : body;
    ctx.fillRect(x + size * 0.16, y + size * 0.32, size * 0.12, size * 0.24);
    ctx.fillRect(x + size * 0.72, y + size * 0.32, size * 0.12, size * 0.24);
    ctx.fillStyle = '#4c3b2c';
    ctx.fillRect(x + size * 0.24 + walk, y + size * 0.74, Math.max(1, size * 0.16), Math.max(1, size * 0.22));
    ctx.fillRect(x + size * 0.6 - walk, y + size * 0.74, Math.max(1, size * 0.16), Math.max(1, size * 0.22));
    if (human.occupation === 'leader') {
      ctx.fillStyle = '#f2d06b';
      ctx.fillRect(x + size * 0.3, y - size * 0.06, size * 0.4, Math.max(1, size * 0.1));
    }
    if (this.selection?.type === 'human' && this.selection.id === human.id) {
      ctx.strokeStyle = '#f2d06b';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(sx, sy, size * 0.95, 0, Math.PI * 2);
      ctx.stroke();
    }
  }

  drawAnimal(ctx, animal, sx, sy, zoom, now) {
    const info = ANIMAL_INFO[animal.kind] || ANIMAL_INFO.rabbit;
    if (zoom < 4.6) {
      ctx.fillStyle = info.color;
      ctx.fillRect(Math.floor(sx), Math.floor(sy), info.size ? 3 : 2, 2);
      return;
    }
    const size = clamp(zoom * (info.size ? 0.48 : 0.3), 2.5, 8);
    const x = Math.round(sx - size / 2);
    const y = Math.round(sy - size / 2);
    const bob = this.reducedMotion ? 0 : Math.sin(now / 260 + animal.id) * 0.35;
    if (animal.kind === 'fish') {
      ctx.fillStyle = info.color;
      ctx.fillRect(x, y + size * 0.45 + bob, size * 0.8, Math.max(1, size * 0.28));
      ctx.fillRect(x - size * 0.14, y + size * 0.35 + bob, Math.max(1, size * 0.2), size * 0.45);
      return;
    }
    ctx.fillStyle = 'rgba(20,26,22,0.24)';
    ctx.fillRect(x, y + size * 0.8, size, Math.max(1, size * 0.18));
    ctx.fillStyle = info.color;
    ctx.fillRect(x + size * 0.12, y + size * 0.35, size * 0.7, size * 0.4);
    ctx.fillRect(x + size * 0.55, y + size * 0.18, size * 0.38, size * 0.35);
    ctx.fillStyle = '#3c3027';
    if (animal.kind === 'deer') {
      ctx.fillRect(x + size * 0.1, y + size * 0.72, Math.max(1, size * 0.12), size * 0.24);
      ctx.fillRect(x + size * 0.66, y + size * 0.72, Math.max(1, size * 0.12), size * 0.24);
      ctx.fillRect(x + size * 0.68, y + size * 0.02, Math.max(1, size * 0.08), size * 0.22);
      ctx.fillRect(x + size * 0.86, y + size * 0.02, Math.max(1, size * 0.08), size * 0.22);
    } else if (animal.kind === 'sheep') {
      ctx.fillStyle = '#ece6d3';
      ctx.fillRect(x + size * 0.2, y + size * 0.2, size * 0.6, size * 0.35);
    } else if (animal.kind === 'rabbit') {
      ctx.fillRect(x + size * 0.56, y - size * 0.1, Math.max(1, size * 0.16), size * 0.3);
    } else if (animal.kind === 'wolf') {
      ctx.fillRect(x + size * 0.24, y + size * 0.72, Math.max(1, size * 0.1), size * 0.25);
      ctx.fillRect(x + size * 0.62, y + size * 0.72, Math.max(1, size * 0.1), size * 0.25);
    } else if (animal.kind === 'bear') {
      ctx.fillRect(x + size * 0.24, y + size * 0.72, Math.max(1, size * 0.14), size * 0.25);
      ctx.fillRect(x + size * 0.62, y + size * 0.72, Math.max(1, size * 0.14), size * 0.25);
    }
  }

  drawSettlements(ctx, width, height, camera, now, options) {
    const world = this.world;
    const zoom = camera.zoom;
    if (zoom < 2.2) return;
    const originX = width / 2 - camera.x * zoom;
    const originY = height / 2 - camera.y * zoom;
    for (const settlement of world.settlements) {
      if (!settlement.alive) continue;
      const sx = originX + settlement.x * zoom;
      const sy = originY + settlement.y * zoom;
      if (sx < -100 || sy < -100 || sx > width + 100 || sy > height + 100) continue;
      const kingdom = world.maps.kingdoms.get(settlement.kingdomId);
      const color = kingdom?.color || '#e8d6a4';
      ctx.fillStyle = 'rgba(12,20,18,0.44)';
      const ring = Math.max(3, zoom * 0.42);
      ctx.beginPath();
      ctx.arc(sx, sy, ring, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = color;
      ctx.lineWidth = Math.max(1, zoom * 0.12);
      ctx.stroke();
      ctx.fillStyle = color;
      const pole = Math.max(4, zoom * 0.8);
      ctx.fillRect(Math.floor(sx - 0.5), Math.floor(sy - pole), Math.max(1, zoom * 0.11), Math.ceil(pole));
      const flagW = Math.max(4, zoom * 0.55);
      const flagH = Math.max(3, zoom * 0.34);
      const wave = this.reducedMotion ? 0 : Math.sin(now / 500 + settlement.id) * 0.4;
      ctx.fillRect(Math.floor(sx + zoom * 0.08), Math.floor(sy - pole + wave), Math.ceil(flagW), Math.ceil(flagH));
      if (settlement.capital) {
        ctx.fillStyle = '#f0d16a';
        ctx.fillRect(Math.floor(sx - zoom * 0.25), Math.floor(sy - pole - zoom * 0.25), Math.max(2, zoom * 0.18), Math.max(2, zoom * 0.18));
      }
      if (options.labels !== false && zoom >= 4.5) {
        const name = settlement.name;
        const stage = this.stageNames?.[settlement.stage] || STAGE_KEYS[settlement.stage] || 'camp';
        const fontSize = Math.round(clamp(zoom * 0.9, 9, 14));
        ctx.font = `600 ${fontSize}px ui-monospace, SFMono-Regular, Menlo, monospace`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        const text = `${name}`;
        const metrics = ctx.measureText(text);
        const boxW = metrics.width + fontSize * 0.8;
        const boxH = fontSize + 8;
        const labelY = sy - pole - boxH - Math.max(4, zoom * 0.5);
        ctx.fillStyle = 'rgba(8,20,22,0.76)';
        ctx.fillRect(Math.floor(sx - boxW / 2), Math.floor(labelY), Math.ceil(boxW), Math.ceil(boxH));
        ctx.fillStyle = options.overlay === 'kingdoms' ? '#fff6dd' : color;
        ctx.fillRect(Math.floor(sx - boxW / 2), Math.floor(labelY), 2, Math.ceil(boxH));
        ctx.fillStyle = '#f4ecd8';
        ctx.fillText(text, sx, labelY + boxH / 2 + 0.5);
        if (zoom >= 6.2) {
          ctx.font = `500 ${Math.max(8, fontSize - 3)}px ui-monospace, SFMono-Regular, Menlo, monospace`;
          ctx.fillStyle = 'rgba(241,231,207,0.7)';
          ctx.fillText(String(stage).toUpperCase(), sx, labelY + boxH + Math.max(5, fontSize * 0.55));
        }
      }
    }
  }

  drawTrade(ctx, width, height, camera, now, overlay) {
    if (!this.world.tradeRoutes.length) return;
    const zoom = camera.zoom;
    const originX = width / 2 - camera.x * zoom;
    const originY = height / 2 - camera.y * zoom;
    const show = overlay === 'trade' || overlay === 'natural' || overlay === 'kingdoms';
    if (!show) return;
    ctx.save();
    ctx.strokeStyle = overlay === 'trade' ? 'rgba(246,219,140,0.82)' : 'rgba(236,213,158,0.36)';
    ctx.lineWidth = overlay === 'trade' ? Math.max(1.2, zoom * 0.1) : Math.max(0.7, zoom * 0.05);
    ctx.setLineDash(overlay === 'trade' ? [6, 4] : [3, 5]);
    for (const route of this.world.tradeRoutes) {
      const a = this.world.maps.settlements.get(route.a);
      const b = this.world.maps.settlements.get(route.b);
      if (!a?.alive || !b?.alive) continue;
      const ax = originX + a.x * zoom;
      const ay = originY + a.y * zoom;
      const bx = originX + b.x * zoom;
      const by = originY + b.y * zoom;
      if ((ax < -50 && bx < -50) || (ax > width + 50 && bx > width + 50)) continue;
      ctx.beginPath();
      ctx.moveTo(ax, ay);
      ctx.lineTo(bx, by);
      ctx.stroke();
      if (overlay === 'trade') {
        const t = this.reducedMotion ? 0.5 : ((now / 5000) + (route.id * 0.19)) % 1;
        ctx.setLineDash([]);
        ctx.fillStyle = '#f6d98b';
        ctx.fillRect(ax + (bx - ax) * t - 2, ay + (by - ay) * t - 2, 4, 4);
        ctx.fillStyle = 'rgba(246,217,139,0.22)';
        ctx.fillRect(ax + (bx - ax) * t - 5, ay + (by - ay) * t - 5, 10, 10);
      }
    }
    ctx.restore();
    // Little harbor boats.
    if (zoom > 3) {
      for (const settlement of this.world.settlements) {
        if (!settlement.alive) continue;
        const harbor = settlement.buildingIds.some((id) => this.world.maps.buildings.get(id)?.type === 'harbor' && this.world.maps.buildings.get(id)?.complete);
        if (!harbor) continue;
        const sx = originX + settlement.x * zoom;
        const sy = originY + settlement.y * zoom;
        const bob = Math.sin(now / 620 + settlement.id) * 1.5;
        ctx.fillStyle = '#d4e5e6';
        ctx.fillRect(Math.floor(sx + zoom * 0.9), Math.floor(sy - zoom * 0.1 + bob), Math.max(2, zoom * 0.22), Math.max(1, zoom * 0.08));
        ctx.fillStyle = '#efe8d2';
        ctx.fillRect(Math.floor(sx + zoom * 1.0), Math.floor(sy - zoom * 0.42 + bob), 1, Math.max(2, zoom * 0.25));
      }
    }
  }

  drawFires(ctx, width, height, camera, now) {
    const zoom = camera.zoom;
    const originX = width / 2 - camera.x * zoom;
    const originY = height / 2 - camera.y * zoom;
    for (const fire of this.world.fires) {
      const sx = originX + (fire.x + 0.5) * zoom;
      const sy = originY + (fire.y + 0.5) * zoom;
      if (sx < -20 || sy < -20 || sx > width + 20 || sy > height + 20) continue;
      const phase = (this.reducedMotion ? 0 : now / 180) + fire.x * 1.7 + fire.y;
      const size = Math.max(2, zoom * 0.35);
      ctx.fillStyle = '#d7502f';
      ctx.fillRect(Math.floor(sx - size / 2), Math.floor(sy), Math.ceil(size), Math.ceil(size * 0.9));
      ctx.fillStyle = '#f2b13f';
      ctx.fillRect(Math.floor(sx - size * 0.22 + Math.sin(phase) * 1.5), Math.floor(sy - size * 0.35), Math.ceil(size * 0.5), Math.ceil(size * 0.8));
      if (zoom > 6) {
        ctx.fillStyle = 'rgba(70,58,48,0.42)';
        ctx.fillRect(Math.floor(sx + Math.sin(phase * 1.4) * zoom * 0.15), Math.floor(sy - zoom * 0.8), 2, 2);
      }
    }
  }

  drawEffects(ctx, width, height, camera, now) {
    const tick = this.world.tick;
    const zoom = camera.zoom;
    const originX = width / 2 - camera.x * zoom;
    const originY = height / 2 - camera.y * zoom;
    for (const effect of this.world.effects) {
      const age = Math.max(0, Math.min(1, (tick - effect.started) / Math.max(1, effect.until - effect.started)));
      const sx = originX + effect.x * zoom;
      const sy = originY + effect.y * zoom;
      if (sx < -width || sy < -height || sx > width * 2 || sy > height * 2) continue;
      if (effect.type.startsWith('power:')) {
        ctx.strokeStyle = `rgba(246,218,132,${0.8 * (1 - age)})`;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(sx, sy, Math.max(4, zoom * effect.radius * (0.4 + age)), 0, Math.PI * 2);
        ctx.stroke();
        ctx.strokeStyle = `rgba(255,255,255,${0.3 * (1 - age)})`;
        ctx.beginPath();
        ctx.arc(sx, sy, Math.max(2, zoom * effect.radius * (0.18 + age * 0.8)), 0, Math.PI * 2);
        ctx.stroke();
      } else if (effect.type === 'meteor' && age < 0.6) {
        const tail = 40 * (1 - age);
        ctx.strokeStyle = 'rgba(255,177,91,0.9)';
        ctx.lineWidth = Math.max(2, zoom * 0.22);
        ctx.beginPath();
        ctx.moveTo(sx - tail * 1.8, sy - tail * 1.2);
        ctx.lineTo(sx, sy);
        ctx.stroke();
        ctx.fillStyle = `rgba(255,226,150,${1 - age})`;
        ctx.beginPath();
        ctx.arc(sx, sy, Math.max(3, zoom * 0.6), 0, Math.PI * 2);
        ctx.fill();
      } else if (effect.type === 'lightning') {
        ctx.strokeStyle = `rgba(255,255,255,${0.85 * (1 - age)})`;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(sx, sy - 50);
        ctx.lineTo(sx + 10, sy - 20);
        ctx.lineTo(sx - 8, sy - 10);
        ctx.lineTo(sx, sy);
        ctx.stroke();
      } else if (effect.type === 'earthquake') {
        ctx.strokeStyle = `rgba(157,112,66,${0.5 * (1 - age)})`;
        ctx.lineWidth = 1.5;
        for (let i = 0; i < 3; i += 1) {
          ctx.beginPath();
          ctx.arc(sx, sy, zoom * effect.radius * (0.2 + age * (0.6 + i * 0.12)), 0, Math.PI * 2);
          ctx.stroke();
        }
      } else if (effect.type === 'flood') {
        ctx.fillStyle = `rgba(72,142,178,${0.2 * (1 - age)})`;
        ctx.beginPath();
        ctx.arc(sx, sy, zoom * effect.radius, 0, Math.PI * 2);
        ctx.fill();
      } else if (effect.type === 'volcano') {
        ctx.fillStyle = `rgba(73,63,60,${0.35 * (1 - age)})`;
        ctx.beginPath();
        ctx.arc(sx, sy, zoom * effect.radius * (0.5 + age * 0.5), 0, Math.PI * 2);
        ctx.fill();
      } else if (effect.type === 'wildfire') {
        ctx.strokeStyle = `rgba(231,128,55,${0.4 * (1 - age)})`;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(sx, sy, zoom * effect.radius * (0.5 + age), 0, Math.PI * 2);
        ctx.stroke();
      }
    }
  }

  drawWeather(ctx, width, height, now) {
    const weather = this.world.weather;
    const tick = this.world.tick;
    if (!this.reducedMotion && weather.rainUntil > tick) {
      ctx.strokeStyle = 'rgba(185,218,230,0.32)';
      ctx.lineWidth = 1;
      for (let i = 0; i < 55; i += 1) {
        const x = ((i * 137.3 + now * 0.17) % (width + 90)) - 45;
        const y = ((i * 81.7 + now * 0.36) % (height + 90)) - 45;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x - 4, y + 14);
        ctx.stroke();
      }
    }
    if (!this.reducedMotion && weather.snowUntil > tick) {
      ctx.fillStyle = 'rgba(245,250,252,0.72)';
      for (let i = 0; i < 58; i += 1) {
        const x = ((i * 173.1 + now * 0.06 + Math.sin(now / 1000 + i) * 18) % (width + 30)) - 15;
        const y = ((i * 97.3 + now * 0.1) % (height + 30)) - 15;
        ctx.fillRect(Math.floor(x), Math.floor(y), 2, 2);
      }
    }
    if (weather.droughtUntil > tick) {
      ctx.fillStyle = 'rgba(196,141,68,0.07)';
      ctx.fillRect(0, 0, width, height);
    }
    if (weather.snowUntil <= tick && seasonOf(tick) === 3) {
      ctx.fillStyle = 'rgba(225,238,245,0.035)';
      ctx.fillRect(0, 0, width, height);
    }
  }

  drawSelection(ctx, width, height, camera, options) {
    const selection = options.selection;
    if (!selection) return;
    const zoom = camera.zoom;
    const originX = width / 2 - camera.x * zoom;
    const originY = height / 2 - camera.y * zoom;
    let x = null;
    let y = null;
    let radius = 8;
    if (selection.type === 'human') {
      const human = this.world.maps.humans.get(selection.id);
      if (human?.alive) {
        x = originX + human.x * zoom;
        y = originY + human.y * zoom;
        radius = Math.max(8, zoom * 0.9);
      }
    } else if (selection.type === 'animal') {
      const animal = this.world.maps.animals.get(selection.id);
      if (animal?.alive) {
        x = originX + animal.x * zoom;
        y = originY + animal.y * zoom;
        radius = Math.max(6, zoom * 0.7);
      }
    } else if (selection.type === 'settlement') {
      const settlement = this.world.maps.settlements.get(selection.id);
      if (settlement?.alive) {
        x = originX + settlement.x * zoom;
        y = originY + settlement.y * zoom;
        radius = Math.max(12, zoom * 1.4);
      }
    } else if (selection.type === 'building') {
      const building = this.world.maps.buildings.get(selection.id);
      if (building) {
        x = originX + (building.x + 0.5) * zoom;
        y = originY + (building.y + 0.5) * zoom;
        radius = Math.max(7, zoom * 0.75);
      }
    } else if (selection.type === 'tile') {
      x = originX + (selection.x + 0.5) * zoom;
      y = originY + (selection.y + 0.5) * zoom;
      radius = Math.max(6, zoom * 0.65);
    }
    if (x == null) return;
    ctx.strokeStyle = 'rgba(246,214,112,0.95)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(246,214,112,0.3)';
    ctx.beginPath();
    ctx.arc(x, y, radius + 5, 0, Math.PI * 2);
    ctx.stroke();
  }

  drawBrush(ctx, camera, options) {
    if (!options.brush || !options.hover) return;
    const zoom = camera.zoom;
    const originX = this.width / 2 - camera.x * zoom;
    const originY = this.height / 2 - camera.y * zoom;
    const x = originX + options.hover.x * zoom;
    const y = originY + options.hover.y * zoom;
    const radius = Math.max(4, (options.brush * zoom) / 2);
    ctx.strokeStyle = 'rgba(246,218,132,0.9)';
    ctx.lineWidth = 1.5;
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = 'rgba(246,218,132,0.7)';
    ctx.fillRect(Math.floor(x - 1), Math.floor(y - 1), 3, 3);
  }

  render(now) {
    this.ensureCaches(now);
    const world = this.world;
    if (world.revision.heatStamp == null) world.revision.heatStamp = 0;
    this.drawScene(this.ctx, this.width, this.height, this.camera, {
      now,
      overlay: this.overlay,
      selection: this.selection,
      brush: this.brush,
      hover: this.hover,
      labels: this.showLabels,
    });
  }

  /** A PNG-ready full map with a footer of world facts. */
  exportCanvas(overlay = this.overlay, footer = null) {
    this.ensureCaches(performance.now());
    const world = this.world;
    const scale = clamp(Math.floor(1400 / world.size), 5, 12);
    const mapSize = world.size * scale;
    const canvas = document.createElement('canvas');
    canvas.width = mapSize;
    canvas.height = mapSize + 84;
    const ctx = canvas.getContext('2d');
    this.drawScene(ctx, mapSize, mapSize, { x: world.size / 2, y: world.size / 2, zoom: scale }, {
      now: performance.now(),
      overlay,
      selection: null,
      brush: 0,
      hover: null,
      labels: true,
    });
    ctx.fillStyle = '#0d2028';
    ctx.fillRect(0, mapSize, mapSize, 84);
    ctx.fillStyle = '#f1e5c4';
    ctx.font = '600 24px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText((footer?.title || world.name).slice(0, 38), 24, mapSize + 28);
    const population = world.humans.reduce((sum, human) => (human.alive ? sum + 1 : sum), 0);
    const settlements = world.settlements.filter((settlement) => settlement.alive).length;
    const kingdoms = world.kingdoms.filter((kingdom) => kingdom.active).length;
    ctx.fillStyle = 'rgba(241,229,196,0.7)';
    ctx.font = '500 15px ui-monospace, SFMono-Regular, Menlo, monospace';
    const line = footer?.line || `Year ${Math.floor(world.tick / DAYS_PER_YEAR)}  ·  ${population} people  ·  ${settlements} settlements  ·  ${kingdoms} kingdoms  ·  seed ${world.seedText}`;
    ctx.fillText(line, 24, mapSize + 61);
    return canvas;
  }

  thumbnail() {
    try {
      const canvas = document.createElement('canvas');
      canvas.width = 360;
      canvas.height = 220;
      const ctx = canvas.getContext('2d');
      const world = this.world;
      const scale = Math.min(360 / world.size, 220 / world.size) * 1.12;
      const center = world.settlements.find((settlement) => settlement.alive) || { x: world.size / 2, y: world.size / 2 };
      this.drawScene(ctx, 360, 220, { x: center.x, y: center.y, zoom: scale }, {
        now: 0,
        overlay: 'natural',
        selection: null,
        brush: 0,
        hover: null,
        labels: false,
      });
      return canvas.toDataURL('image/jpeg', 0.62);
    } catch {
      return null;
    }
  }
}

export function overlayLabelKey(id) {
  return id;
}

export function overlayStops(id) {
  return HEAT_STOPS[id] || null;
}

export function formatPopulation(value) {
  return formatShort(value);
}

export function worldEraName(world) {
  const era = world.kingdoms.reduce((max, kingdom) => (kingdom.active ? Math.max(max, kingdom.era) : max), 0);
  return ERA_NAMES[era] || ERA_NAMES[0];
}

export function isWaterTile(world, x, y) {
  return isWaterCode(world.terrain[y * world.size + x]);
}

export function tileDistanceSafe(a, b) {
  return distance(a.x, a.y, b.x, b.y);
}
