/**
 * Painterly 2.5D Canvas renderer.
 *
 * Ground comes from world-anchored pure sampling (far map + 32px/tile visible
 * chunks); relief, trees, buildings, villagers and animals are composed in a
 * single y-sorted pass with a shared upper-left sun and contact shadows.
 */

import {
  TERRAIN, isWaterCode, isLandCode, seasonOf, DAYS_PER_YEAR, ERA_NAMES,
} from './terrain.js';
import { ANIMAL_INFO, distance } from './entities.js';
import { BUILDING_INFO } from './buildings.js';
import { STAGE_KEYS } from './settlements.js';
import {
  GROUND_SCALE, CHUNK_TILES, CHUNK_PIXELS, MAX_CHUNKS, CHUNK_MIN_ZOOM, farMapScale,
  paintGroundImageData, mountainFeatures, mountainLod, hash2, collectRoadNetwork, rockElevationRange,
  CHUNK_SIGNATURE_MARGIN, farmCropPalette, FARM_ROTATIONS,
  activeFarmLayout, farmStateSignature, farmSideKind, FARM_SIDE_PARCEL, FARM_SIDE_ROAD,
} from './terrain-art.js';
import {
  buildClearingIndex, treeCandidatesForTile, treeDensityForZoom,
} from './vegetation-art.js';
import {
  spriteEntry, buildingVariant, eraStyleFor, drawAtlasSprite, drawVillager, drawAnimalSprite,
} from './sprites.js';
import {
  BUILDING_ART_PX, BUILDING_ART_SIZE, BUILDING_ART_CACHE_LIMIT, buildingArtCacheKey,
  buildingArtLocalAnchors, buildingArtScale, drawBuildingArt, drawConstructionArt, drawMooredBoatArt, drawRuinArt,
} from './building-art.js';
import { villagerLook, villagerLookKey } from './villager-art.js';
import { buildAlphaMask, alphaMaskHit, alphaMaskActive } from './alpha-mask.js';
import {
  settlementStyle, wallLayout, plazaPolygon, kingdomEmblem, wallMaterial, shadeHexCanvas,
  gateEndpoint, avenueLandSegments, gateApproachSegments, settlementGroundExtent, towerMetrics,
  wallRadiusAt, wallPointAt,
} from './settlement-art.js';
import { layoutMapLabels, labelConnector, placeFarCapitalNames } from './map-labels.js';
import {
  TRADE_PALETTE, layoutTradeRoutes, selectedSettlementId, tradeNodeMetrics,
  tradePassAlpha, tradeRouteStyles, weakRouteStyle,
} from './trade-layout.js';
import { powerFootprintTiles, erasePreview as previewErase, eraseEntityRadius } from './powers.js';
import { DISASTER_EFFECT_PADDING, disasterDamageRadius } from './disasters.js';
import {
  advanceStrider, animationLod, fireFrontFlameTiles, harborBoatSpots, humanPose, quantizeHumanPose,
  villagerArmPhases,
} from './motion-art.js';
import {
  weatherState, visibleTileRange, weatherCellRange, weatherPatch, WEATHER_CELL_TILES,
  weatherZoneRange, zoneSampleGate, weatherZoneSample, WEATHER_ZONE_TILES, RAIN_LAYER_CONFIG,
  rainStreaks, snowFlakes, droughtMotes, waterRipple, visualHash, effectAngles,
} from './weather-art.js';
import {
  MAP_COLORS, drawUnit, drawUnitBadge, drawUnitHealth, drawUnitOverlay, drawFogLayer,
  fogActive, fogStateAt, paintFogImage, symbolColor,
} from './unit-art.js';
import { cityOfUnit } from './units.js';
import { regionLoops, traceLoops } from './region-path.js';

export const OVERLAY_IDS = Object.freeze([
  'natural', 'kingdoms', 'population', 'resources', 'trade', 'fertility', 'temperature', 'military', 'growth',
]);

const OUTSIDE_TOP = [15, 47, 65];
const OUTSIDE_BOTTOM = [8, 29, 45];

const HEAT_STOPS = {
  population: [[14, 24, 32], [28, 68, 82], [54, 156, 139], [221, 189, 92], [244, 240, 226]],
  resources: [[22, 38, 31], [61, 112, 55], [190, 167, 64], [213, 122, 58]],
  fertility: [[82, 64, 43], [135, 132, 58], [111, 165, 76], [93, 190, 103]],
  temperature: [[54, 100, 180], [92, 164, 188], [214, 191, 107], [212, 109, 64], [180, 48, 52]],
  military: [[24, 32, 40], [123, 75, 54], [190, 90, 58], [226, 156, 72]],
  growth: [[172, 61, 53], [201, 144, 63], [148, 179, 82], [63, 158, 108]],
};

const CHUNK_BUILD_BUDGET = 1;
const GROUND_SEASON_HOLD_MS = 2400;
const BUILDING_FLAG_TYPES = new Set(['barracks', 'watchtower', 'townHall', 'castle']);
const SMOKE_TYPES = new Set(['house', 'blacksmith', 'townHall', 'workshop']);

function clamp(value, min, max) {
  return value < min ? min : value > max ? max : value;
}

function hexRgb(hex) {
  const value = parseInt(String(hex).slice(1), 16);
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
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

function formatShort(n) {
  if (n >= 10000) return `${Math.round(n / 1000)}k`;
  if (n >= 1000) return `${(n / 1000).toFixed(1)}k`;
  return String(Math.round(n));
}

/** Shared character height in tiles (adult). Kept in one place for render + pick + tests. */
export const VILLAGER_HEIGHT_TILES = 0.56;

export function villagerHeightPx(zoom, child = false) {
  return zoom * VILLAGER_HEIGHT_TILES * (child ? 0.72 : 1);
}

/** Building drawn footprint in tiles (scale 1). */
export function buildingDrawSize(spriteName) {
  const entry = spriteEntry('village', spriteName);
  if (!entry) return { worldW: 1.4, worldH: 1.4, entry: null };
  return { worldW: entry.worldW, worldH: entry.worldH, entry };
}

/** World anchor for a building sprite (front-bottom of its visual footprint). */
export function buildingAnchor(building) {
  return { x: building.x + 0.5, y: building.y + 0.82 };
}

export function buildingSortY(building) {
  return building.y + 0.82;
}

// Trees up to this many tiles south of a unit stay behind it, so a forest never hides the unit.
const UNIT_FRONT = 2;

export class WorldRenderer {
  constructor(canvas, world) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { alpha: false });
    this.world = world;
    this.dpr = Math.min(2, (typeof window !== 'undefined' && window.devicePixelRatio) || 1);
    this.width = 1;
    this.height = 1;
    this.viewInsets = { top: 0, bottom: 0 };
    this.usableHeight = 1;
    this.viewOffsetY = 0;
    this.camera = { x: world.size / 2, y: world.size / 2, zoom: 4 };
    this.overlay = 'natural';
    this.selection = null;
    this.hover = null;
    this.brush = 0;
    this.tool = null;
    this.showLabels = true;
    this.reducedMotion = false;
    this.stageNames = null;
    this.tradeLayerCanvas = null;
    this.tradeLayerCtx = null;

    // Ground caches
    this.farCanvas = null;
    this.farScale = 8;
    this.farKey = '';
    this.farSeason = null;
    this.farDirty = false;
    this.bandLayers = null;
    this.farStructures = null;
    this.structuresKey = '';
    this.lastTerrainBuild = -1e9;
    this.farEpoch = 0;
    this.chunks = new Map();
    this.chunkClock = 0;
    this.priorityChunks = new Map();
    this.eraseOverlay = null;
    this.activeChunks = [];
    this.chunksActive = false;
    this.chunksCoverView = false;
    this.groundSeason = null;
    this.seasonLastRepaint = -1e9;
    this.chunkArea = { x0: 0, y0: 0, x1: -1, y1: -1 };

    // Derived world caches
    this.clearingIndex = null;
    this.clearingKey = '';
    this.farmLayout = null;
    this.mountainList = [];
    this.mountainKey = '';
    this.treeTileCache = new Map();
    this.treeCacheKey = '';

    // Overlay caches
    this.territorySoft = null;
    this.territoryStrong = null;
    this.bordersRevision = -1;
    this.heatCanvas = null;
    this.heatMode = '';
    this.heatRevision = '';
    this.territorySignature = '';

    // Shared soft shadow sprite
    this.shadowBlob = null;
    // Displacement-driven character gait states (cleared on world swap)
    this.striderStates = new Map();
    this.animalStrider = new Map();
    this.settlementLayouts = new Map();
    this.settlementGrounds = new Map();
    this.settlementGroundClock = 0;
    this.textMeasureCache = new Map();
    this.boatSpots = null;
    this.boatKey = '';
    this.smokeBudget = 0;
    // One visible-object list drives both drawing and hit testing in order.
    this.lastFrameObjects = [];
    // Reusable mid-distance villager gait frames (simplified, shared looks).
    this.villagerFrames = new Map();
    // Memoised pure appearances keyed by stored identity + occupation + kingdom.
    this.villagerLooks = new Map();
    // Era-aware building / construction / ruin art cache (bounded; 192px each).
    this.buildingArtFrames = new Map();
    // Alpha occupancy masks for visual picking/selection, built once per cached frame on demand.
    this.buildingArtMasks = new WeakMap();
    this.buildingArtStats = { hits: 0, misses: 0, generated: 0, evictions: 0, drawCalls: 0, masks: 0 };
    this.unitOverlay = null;
    this.unitAnimations = new Map();
    this.fogCanvas = null;
    this.fogKey = '';
    this.noFogExport = false;

    this.resize(canvas.clientWidth || 390, canvas.clientHeight || 844);
  }

  setWorld(world) {
    this.world = world;
    this.selection = null;
    this.unitOverlay = null;
    this.unitAnimations.clear();
    this.fogCanvas = null;
    this.fogKey = '';
    this.noFogExport = false;
    this.farCanvas = null;
    this.farKey = '';
    this.farSeason = null;
    this.farDirty = false;
    this.bandLayers = null;
    this.farStructures = null;
    this.structuresKey = '';
    this.lastTerrainBuild = -1e9;
    this.chunks.clear();
    this.priorityChunks.clear();
    this.eraseOverlay = null;
    this.activeChunks = [];
    this.chunksActive = false;
    this.chunksCoverView = false;
    this.groundSeason = null;
    this.seasonLastRepaint = -1e9;
    this.clearingIndex = null;
    this.clearingKey = '';
    this.farmLayout = null;
    this.mountainList = [];
    this.mountainKey = '';
    this.treeTileCache.clear();
    this.treeCacheKey = '';
    this.territorySoft = null;
    this.territoryStrong = null;
    this.bordersRevision = -1;
    this.heatCanvas = null;
    this.heatMode = '';
    this.heatRevision = '';
    this.camera = { x: world.size / 2, y: world.size / 2, zoom: this.minZoom() * 1.15 };
    this.striderStates.clear();
    this.animalStrider.clear();
    this.settlementLayouts.clear();
    this.settlementGrounds.clear();
    this.textMeasureCache.clear();
    this.boatSpots = null;
    this.boatKey = '';
    this.lastLabels = [];
    this.lastFrameObjects = [];
    this.unitBadges = [];
    this.villagerFrames.clear();
    this.villagerLooks.clear();
    this.buildingArtFrames.clear();
    this.buildingArtMasks = new WeakMap();
  }

  lookFor(human, uniform) {
    const key = `${human.id}|${human.sex || ''}|${human.occupation || ''}|${uniform || ''}`;
    let look = this.villagerLooks.get(key);
    if (!look) {
      look = villagerLook(human, uniform);
      this.villagerLooks.set(key, look);
      if (this.villagerLooks.size > 1200) {
        // Drop old entries; identities still alive are cheap to re-resolve.
        let drop = 300;
        for (const oldKey of this.villagerLooks.keys()) {
          this.villagerLooks.delete(oldKey);
          drop -= 1;
          if (drop <= 0) break;
        }
      }
    }
    return look;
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
    this.ctx.imageSmoothingEnabled = true;
    this.applyInsets();
  }

  /**
   * Reflects the actual HUD panels: the visible map area sits between the top
   * bar and the bottom stack. Changing insets never moves the camera target;
   * the world simply recentres inside the remaining map area.
   */
  setViewInsets(insets) {
    const top = Math.max(0, Math.round(insets?.top || 0));
    const bottom = Math.max(0, Math.round(insets?.bottom || 0));
    if (top === this.viewInsets.top && bottom === this.viewInsets.bottom) return false;
    this.viewInsets = { top, bottom };
    this.applyInsets();
    return true;
  }

  applyInsets() {
    const clampBottom = Math.min(this.viewInsets.bottom, Math.max(0, this.height - 140));
    const clampTop = Math.min(this.viewInsets.top, Math.max(0, this.height - 140));
    this.usableHeight = Math.max(120, this.height - clampTop - clampBottom);
    this.viewOffsetY = clampTop + this.usableHeight / 2 - this.height / 2;
  }

  minZoom() {
    const world = this.world;
    if (!world) return 1;
    return Math.min(this.width, this.usableHeight) / world.size;
  }

  fitZoom() {
    const world = this.world;
    if (!world) return 1;
    return Math.min(this.width / world.size, this.usableHeight / world.size) * 0.93;
  }

  maxZoom() {
    return 28;
  }

  setCamera(camera) {
    const size = this.world.size;
    const zoom = clamp(camera.zoom, this.minZoom() * 0.85, this.maxZoom());
    const halfW = this.width / (2 * zoom);
    const halfH = this.usableHeight / (2 * zoom);
    this.camera.zoom = zoom;
    this.camera.x = size * zoom <= this.width ? size / 2 : clamp(camera.x, halfW, size - halfW);
    this.camera.y = size * zoom <= this.usableHeight ? size / 2 : clamp(camera.y, halfH, size - halfH);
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
      y: (sy - this.height / 2 - this.viewOffsetY) / this.camera.zoom + this.camera.y,
    };
  }

  worldToScreen(x, y) {
    return {
      x: (x - this.camera.x) * this.camera.zoom + this.width / 2,
      y: (y - this.camera.y) * this.camera.zoom + this.height / 2 + this.viewOffsetY,
    };
  }

  visibleWorldRect(padding = 0) {
    const zoom = this.camera.zoom;
    const halfW = this.width / (2 * zoom) + padding;
    const halfH = this.usableHeight / (2 * zoom) + padding;
    return {
      minX: this.camera.x - halfW,
      maxX: this.camera.x + halfW,
      minY: this.camera.y - halfH,
      maxY: this.camera.y + halfH,
    };
  }

  visibleTiles(padding = 2) {
    const rect = this.visibleWorldRect(padding);
    const size = this.world.size;
    return {
      minX: clamp(Math.floor(rect.minX), 0, size - 1),
      minY: clamp(Math.floor(rect.minY), 0, size - 1),
      maxX: clamp(Math.ceil(rect.maxX), 0, size - 1),
      maxY: clamp(Math.ceil(rect.maxY), 0, size - 1),
    };
  }

  setOverlay(mode) {
    this.overlay = OVERLAY_IDS.includes(mode) ? mode : 'natural';
    this.heatMode = '';
  }

  setSelection(selection) {
    this.selection = selection;
  }

  setUnitOverlay(overlay) {
    this.unitOverlay = overlay || null;
  }

  animateUnit(unitId, fromX, fromY, toX, toY, duration = 320) {
    if (!unitId) return;
    if (!(duration > 0) || (fromX === toX && fromY === toY)) {
      this.unitAnimations.delete(unitId);
      return;
    }
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    this.unitAnimations.set(unitId, {
      fromX: fromX + 0.5,
      fromY: fromY + 0.5,
      toX: toX + 0.5,
      toY: toY + 0.5,
      start: now,
      duration: Math.min(400, duration),
    });
  }

  unitPosition(unit, scene) {
    const current = { x: unit.x + 0.5, y: unit.y + 0.5 };
    const anim = this.unitAnimations.get(unit.id);
    if (!anim || !scene.live) return current;
    const now = scene.now || 0;
    const progress = Math.min(1, Math.max(0, (now - anim.start) / anim.duration));
    if (progress >= 1) {
      this.unitAnimations.delete(unit.id);
      return current;
    }
    const eased = progress < 0.5 ? 2 * progress * progress : 1 - (-2 * progress + 2) ** 2 / 2;
    return {
      x: anim.fromX + (anim.toX - anim.fromX) * eased,
      y: anim.fromY + (anim.toY - anim.fromY) * eased,
    };
  }

  fogVisible() {
    return !this.noFogExport && fogActive(this.world);
  }

  settlementKnown(settlement, fogOn = this.fogVisible()) {
    if (!settlement || !settlement.alive) return false;
    if (!fogOn) return true;
    const world = this.world;
    if (fogStateAt(world, settlement.x, settlement.y) < 1) return false;
    const playerId = world.campaign?.kingdomId;
    if (!playerId || settlement.kingdomId === playerId) return true;
    const met = Array.isArray(world.campaign?.met) ? world.campaign.met : [];
    return met.includes(settlement.kingdomId);
  }

  ensureFogCanvas() {
    const world = this.world;
    const key = `${world.size}|${world.fogRevision || 0}|${world.mode}|${world.explored?.length || 0}`;
    if (this.fogCanvas && this.fogKey === key) return this.fogCanvas;
    if (typeof document === 'undefined') return null;
    const canvas = document.createElement('canvas');
    canvas.width = world.size;
    canvas.height = world.size;
    const ctx = canvas.getContext('2d');
    const image = ctx.createImageData(world.size, world.size);
    paintFogImage(image, world);
    ctx.putImageData(image, 0, 0);
    this.fogCanvas = canvas;
    this.fogKey = key;
    return canvas;
  }

  setBrush(brush) {
    this.brush = brush;
  }

  setTool(tool) {
    this.tool = tool;
  }

  markChunksForTiles(indices, ttl = 240) {
    const world = this.world;
    if (!world) return;
    const size = world.size;
    const expiry = this.chunkClock + ttl;
    const mark = (cx, cy) => {
      if (cx < 0 || cy < 0) return;
      if (cx * CHUNK_TILES >= size || cy * CHUNK_TILES >= size) return;
      this.priorityChunks.set(`${cx}|${cy}`, expiry);
    };
    for (const index of indices) {
      const tx = index % size;
      const ty = Math.floor(index / size);
      mark(Math.floor(tx / CHUNK_TILES), Math.floor(ty / CHUNK_TILES));
    }
    // Pending edit/restore keys are separate from the 64-image chunk cache:
    // a long stroke must not lose its first keys before they are built. Keys
    // expire by TTL instead of being evicted in insertion order.
  }

  /** Marks chunks touched by an edit so they build before centre/seasonal work. */
  markEditedArea(x, y, brush = 1, tool = null) {
    const world = this.world;
    if (!world) return;
    const size = world.size;
    this.markChunksForTiles(powerFootprintTiles(world, tool, x, y, brush));
    if (tool === 'erase') {
      const radius = eraseEntityRadius(brush) + 1;
      const tiles = [];
      const minX = Math.max(0, Math.floor(x - radius));
      const maxX = Math.min(size - 1, Math.floor(x + radius));
      const minY = Math.max(0, Math.floor(y - radius));
      const maxY = Math.min(size - 1, Math.floor(y + radius));
      for (let ty = minY; ty <= maxY; ty += 1) {
        for (let tx = minX; tx <= maxX; tx += 1) tiles.push(ty * size + tx);
      }
      this.markChunksForTiles(tiles);
    }
  }

  invalidateAll() {
    // Keep the existing far canvas as an immediate fallback and mark it dirty;
    // primary far views, exports and thumbnails rebuild it before drawing.
    this.farDirty = true;
    this.bandLayers = null;
    this.lastTerrainBuild = -1e9;
    this.heatMode = '';
    this.heatRevision = '';
    this.structuresKey = '';
    this.treeTileCache.clear();
  }

  // -------------------------------------------------------------------------
  // Caches
  // -------------------------------------------------------------------------

  ensureCaches(now = 0, seasonOverride = null, options = {}) {
    const world = this.world;
    if (!world) return;
    const { chunks: buildChunks = true } = options || {};
    let season;
    if (seasonOverride != null) {
      // Exports/thumbnails always reflect the true current season and never
      // depend on wall-clock hold state or mutate it.
      season = seasonOverride;
    } else {
      // Seasonal ground is expensive to repaint across every visible chunk.
      // Normal play changes season every ~90s, but fast-forward (120 ticks/s)
      // flips every 0.75s; hold the ground palette for a short wall-clock window
      // so it refreshes every few fast seasons instead of repainting forever.
      const actualSeason = seasonOf(world.tick);
      const clock = Number.isFinite(now) ? now : 0;
      if (this.groundSeason == null) {
        this.groundSeason = actualSeason;
        this.seasonLastRepaint = clock;
      } else if (this.groundSeason !== actualSeason && clock - this.seasonLastRepaint >= GROUND_SEASON_HOLD_MS) {
        this.groundSeason = actualSeason;
        this.seasonLastRepaint = clock;
      }
      season = this.groundSeason;
    }

    // Farm completion/ruin/removal can change active plots without bumping
    // simulation revisions, so the clearing index and tree candidates are
    // keyed by the shared farm-state signature as well (computed cheaply from
    // buildings; the world layout itself is cached until this key changes).
    const farmKey = farmStateSignature(world);
    const clearKey = `${world.seed}|${world.size}|${world.revision.structures}|${world.revision.terrain}|${farmKey}`;
    if (!this.clearingIndex || this.clearingKey !== clearKey) {
      this.farmLayout = activeFarmLayout(world);
      this.clearingIndex = buildClearingIndex(world, this.farmLayout);
      this.clearingKey = clearKey;
      this.treeTileCache.clear();
    }
    const treeKey = `${world.seed}|${world.size}|${world.revision.terrain}|${world.revision.structures}|${farmKey}|${Math.floor(world.revision.vegetation / 6)}|${season}`;
    if (this.treeCacheKey !== treeKey) {
      this.treeCacheKey = treeKey;
      this.treeTileCache.clear();
    }
    const mountainKey = `${world.seed}|${world.size}|${world.revision.terrain}`;
    if (this.mountainKey !== mountainKey) {
      this.mountainKey = mountainKey;
      this.mountainList = mountainFeatures(world);
    }

    this.ensureFarGround(season, now, seasonOverride != null);
    if (buildChunks) {
      this.ensureChunks(now, season);
      this.ensureBandGround(season);
    }

    if (!this.territorySoft || this.bordersRevision !== world.revision.borders || this.territorySignature !== this.kingdomColorsKey()) {
      this.buildTerritoryCache();
      this.bordersRevision = world.revision.borders;
      this.territorySignature = this.kingdomColorsKey();
    }

    if (this.overlay !== 'natural' && this.overlay !== 'kingdoms' && this.overlay !== 'trade') {
      const heatStamp = `${this.overlay}|${world.revision.borders}|${world.revision.vegetation}|${Math.floor(world.tick / 60)}|${world.size}`;
      if (this.heatMode !== this.overlay || this.heatRevision !== heatStamp) {
        this.buildHeatCache(this.overlay);
        this.heatMode = this.overlay;
        this.heatRevision = heatStamp;
      }
    }
  }

  kingdomColorsKey() {
    const world = this.world;
    let key = '';
    for (const kingdom of world.kingdoms) key += `${kingdom.id}:${kingdom.color}:${kingdom.active ? 1 : 0};`;
    return key;
  }

  chunkGridPlan() {
    const world = this.world;
    if (!world) return null;
    const size = world.size;
    const zoom = this.camera.zoom;
    const rect = this.visibleWorldRect(0.25);
    const tx0 = clamp(Math.floor(rect.minX), 0, size - 1);
    const tx1 = clamp(Math.floor(rect.maxX), 0, size - 1);
    const ty0 = clamp(Math.floor(rect.minY), 0, size - 1);
    const ty1 = clamp(Math.floor(rect.maxY), 0, size - 1);
    const cx0 = Math.floor(tx0 / CHUNK_TILES);
    const cx1 = Math.floor(tx1 / CHUNK_TILES);
    const cy0 = Math.floor(ty0 / CHUNK_TILES);
    const cy1 = Math.floor(ty1 / CHUNK_TILES);
    const totalChunks = (cx1 - cx0 + 1) * (cy1 - cy0 + 1);
    return {
      zoom, rect, tx0, tx1, ty0, ty1, cx0, cx1, cy0, cy1, totalChunks,
      eligible: zoom >= CHUNK_MIN_ZOOM && totalChunks <= MAX_CHUNKS,
    };
  }

  /** Whether this frame's main ground layer is the far map (chunks inactive). */
  farGroundNeeded() {
    const plan = this.chunkGridPlan();
    return !plan || !plan.eligible;
  }

  ensureFarGround(season, now = 0, exact = false) {
    const world = this.world;
    if (!world) return;
    const farKey = `${world.seed}|${world.size}|${world.revision.terrain}|${season}`;
    const primary = exact || this.farGroundNeeded();
    const canBuild = exact || this.farDirty || now - this.lastTerrainBuild > 220;
    if (!this.farCanvas || (primary && (this.farDirty || this.farKey !== farKey) && canBuild)) {
      this.buildFarMap(season, now, farKey);
    }
    this.ensureFarStructures(season);
  }

  /**
   * Ground behind translucent HUD bands when near chunks cover the usable map.
   * Paints only the visible top/bottom world strips at far-map resolution; the
   * full far map stays reserved for primary far zoom, exports and thumbnails.
   */
  ensureBandGround(season) {
    const world = this.world;
    const plan = this.chunkGridPlan();
    const hasBands = this.viewInsets.top > 0 || this.viewInsets.bottom > 0 || this.usableHeight < this.height;
    if (!world || !plan || !plan.eligible || !hasBands) {
      this.bandLayers = null;
      return;
    }
    const width = this.width;
    const height = this.height;
    const zoom = this.camera.zoom;
    const offsetY = this.viewOffsetY;
    const bandTop = height / 2 + offsetY - this.usableHeight / 2;
    const bandBottom = height / 2 + offsetY + this.usableHeight / 2;
    const rects = {
      top: bandTop > 0.5 ? { x: 0, y: 0, w: width, h: bandTop } : null,
      bottom: bandBottom < height - 0.5 ? { x: 0, y: Math.min(height, bandBottom), w: width, h: Math.max(0, height - bandBottom) } : null,
    };
    const prev = this.bandLayers;
    const next = { top: null, bottom: null };
    const size = world.size;
    for (const name of ['top', 'bottom']) {
      const rect = rects[name];
      if (!rect || rect.h <= 0.5) continue;
      const w0 = this.screenToWorld(rect.x, rect.y);
      const w1 = this.screenToWorld(rect.x + rect.w, rect.y + rect.h);
      const minX = Math.min(w0.x, w1.x);
      const maxX = Math.max(w0.x, w1.x);
      const minY = Math.min(w0.y, w1.y);
      const maxY = Math.max(w0.y, w1.y);
      if (maxX <= 0 || maxY <= 0 || minX >= size || minY >= size) continue;
      const tx0 = clamp(Math.floor(minX), 0, size - 1);
      const ty0 = clamp(Math.floor(minY), 0, size - 1);
      const tx1 = clamp(Math.ceil(maxX), 0, size);
      const ty1 = clamp(Math.ceil(maxY), 0, size);
      const tilesW = tx1 - tx0;
      const tilesH = ty1 - ty0;
      if (tilesW <= 0 || tilesH <= 0) continue;
      const key = `${world.seed}|${world.size}|${world.revision.terrain}|${season}|${tx0},${ty0},${tilesW},${tilesH}`;
      const cached = prev && prev[name] && prev[name].key === key ? prev[name] : null;
      if (cached) {
        next[name] = cached;
        continue;
      }
      const scale = farMapScale(world.size);
      const canvas = this.buildBandGround(tx0, ty0, tilesW, tilesH, season, scale);
      next[name] = { key, canvas, tx0, ty0, tilesW, tilesH, scale };
    }
    this.bandLayers = next;
  }

  buildBandGround(tx0, ty0, tilesW, tilesH, season, scale) {
    const world = this.world;
    const result = paintGroundImageData(world, {
      x0: tx0, y0: ty0, tilesW, tilesH, scale, season, detail: false, includeStructures: false,
    });
    if (typeof document === 'undefined') return { width: result.width, height: result.height };
    const canvas = document.createElement('canvas');
    canvas.width = result.width;
    canvas.height = result.height;
    const ctx = canvas.getContext('2d');
    ctx.putImageData(new ImageData(result.data, result.width, result.height), 0, 0);
    return canvas;
  }

  buildFarMap(season, now, key) {
    const world = this.world;
    const scale = farMapScale(world.size);
    const pixels = world.size * scale;
    const result = paintGroundImageData(world, {
      x0: 0, y0: 0, tilesW: world.size, tilesH: world.size, scale, season, detail: false, includeStructures: false,
    });
    let canvas;
    if (typeof document !== 'undefined') {
      canvas = this.farCanvas && this.farCanvas.width === pixels && this.farCanvas.height === pixels
        ? this.farCanvas
        : document.createElement('canvas');
      canvas.width = pixels;
      canvas.height = pixels;
      const ctx = canvas.getContext('2d');
      const image = new ImageData(result.data, result.width, result.height);
      ctx.putImageData(image, 0, 0);
    } else {
      canvas = { width: pixels, height: pixels };
    }
    this.farCanvas = canvas;
    this.farScale = scale;
    this.farKey = key;
    this.farSeason = season;
    this.farDirty = false;
    this.lastTerrainBuild = now;
    this.farEpoch += 1;
    this.structuresKey = '';
  }

  /**
   * Cheap low-resolution overlay for yards, roads and farm plots on the far
   * map, so simulation-time building changes never repaint the whole terrain.
   */
  ensureFarStructures(season) {
    if (typeof document === 'undefined') return;
    const world = this.world;
    let completeCount = 0;
    let ruinedCount = 0;
    for (const b of world.buildings) {
      if (b.complete) completeCount += 1;
      if (b.ruined) ruinedCount += 1;
    }
    const key = `${world.seed}|${world.size}|${world.revision.structures}|${world.revision.terrain}|${season}|${world.settlements.length}|${world.buildings.length}|${completeCount}|${ruinedCount}`;
    if (this.structuresKey === key && this.farStructures) return;
    this.structuresKey = key;
    // Far structure overlay: small test worlds keep 4 px/tile; 128 maps get
    // sharper far farm parcels at z=6.2 while 256 maps keep 4 px/tile so
    // seasonal rebuilds stay inside the frame budget. (Territory washes are a
    // separate layer and stay at their original 4 px/tile resolution.)
    const scale = world.size <= 32 ? 4 : world.size <= 128 ? 8 : 4;
    const side = world.size * scale;
    const canvas = this.farStructures || document.createElement('canvas');
    canvas.width = side;
    canvas.height = side;
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, side, side);
    const S = (v) => v * scale;
    // Settlement yards.
    for (const settlement of world.settlements) {
      if (!settlement.alive) continue;
      const g = ctx.createRadialGradient(S(settlement.x), S(settlement.y), S(0.2), S(settlement.x), S(settlement.y), S(1.9));
      g.addColorStop(0, 'rgba(184,152,106,0.62)');
      g.addColorStop(1, 'rgba(184,152,106,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(S(settlement.x), S(settlement.y), S(1.9), 0, Math.PI * 2);
      ctx.fill();
    }
    // Road ribbons follow the connected tile graph (straight / corner / crossing).
    this.paintRoads(ctx, 0, 0, world.size, scale, true);
    // Buildings: soft yards and organic farm parcels. Completed farms share
    // the world-anchored parcel plan and seasonal crop palettes with the near
    // ground painter; construction and ruins never draw a finished field.
    const rgbCss = (rgb, mul = 1) => `rgb(${Math.max(0, Math.min(255, Math.round(rgb[0] * mul)))},${Math.max(0, Math.min(255, Math.round(rgb[1] * mul)))},${Math.max(0, Math.min(255, Math.round(rgb[2] * mul)))})`;
    const farmLayout = activeFarmLayout(world);
    for (const building of world.buildings) {
      const cx = S(building.x + 0.5);
      const cy = S(building.y + 0.5);
      if (building.type === 'farm' && building.complete && !building.ruined) {
        const tiles = farmLayout.byBuilding.get(building.id) || [];
        if (tiles.length) {
          const sideOf = (tile, dx, dy) => farmSideKind(world, farmLayout, tile, tile.tx + dx, tile.ty + dy);
          ctx.save();
          ctx.beginPath();
          for (const tile of tiles) ctx.rect(S(tile.tx), S(tile.ty), S(1), S(1));
          ctx.clip();
          for (const tile of tiles) {
            const st = tile;
            const pal = farmCropPalette(st.crop, season);
            const rotDef = FARM_ROTATIONS[st.rot];
            const x0 = S(tile.tx);
            const y0 = S(tile.ty);
            const tl = S(1);
            const wSide = sideOf(tile, -1, 0);
            const eSide = sideOf(tile, 1, 0);
            const nSide = sideOf(tile, 0, -1);
            const sSide = sideOf(tile, 0, 1);
            const soilTone = 0.94 + st.tone * 0.025 + st.variation * 0.08;
            const crestTone = 0.92 + st.tone * 0.022 + st.variation * 0.07;
            // Wavy outer headland edge: small world-anchored insets let the
            // real terrain show through instead of a hard tile-square outline.
            const fseed = (world.seed | 0) + 1701;
            const outerMargin = (edgeId) => (0.02 + hash2(tile.tx * 7 + edgeId * 13, tile.ty * 11 - edgeId * 5, fseed) * 0.075) * scale;
            const mlM = wSide === 2 ? outerMargin(0) : 0;
            const mrM = eSide === 2 ? outerMargin(1) : 0;
            const mtM = nSide === 2 ? outerMargin(2) : 0;
            const mbM = sSide === 2 ? outerMargin(3) : 0;
            // Grassy-earth headland base.
            ctx.fillStyle = rgbCss([pal.soil[0] * 0.78 + 122 * 0.22, pal.soil[1] * 0.78 + 134 * 0.22, pal.soil[2] * 0.78 + 82 * 0.22], soilTone * 0.90);
            ctx.fillRect(x0 + mlM, y0 + mtM, tl - mlM - mrM, tl - mtM - mbM);
            // Access strip where the field meets a real road.
            const roadStrip = 0.14 * scale;
            ctx.fillStyle = rgbCss([184, 152, 106], 0.94);
            if (wSide === FARM_SIDE_ROAD) ctx.fillRect(x0, y0, roadStrip, tl);
            if (eSide === FARM_SIDE_ROAD) ctx.fillRect(x0 + tl - roadStrip, y0, roadStrip, tl);
            if (nSide === FARM_SIDE_ROAD) ctx.fillRect(x0, y0, tl, roadStrip);
            if (sSide === FARM_SIDE_ROAD) ctx.fillRect(x0, y0 + tl - roadStrip, tl, roadStrip);
            const insetFor = (kind, margin) => (kind === 0 ? 0 : kind === FARM_SIDE_PARCEL ? 0.05 * scale : kind === FARM_SIDE_ROAD ? 0.14 * scale : margin + 0.085 * scale);
            const il = insetFor(wSide, mlM);
            const ir = insetFor(eSide, mrM);
            const it = insetFor(nSide, mtM);
            const ib = insetFor(sSide, mbM);
            const cw = tl - il - ir;
            const ch = tl - it - ib;
            if (cw > 0.8 && ch > 0.8) {
              ctx.fillStyle = rgbCss(pal.soil, soilTone);
              ctx.fillRect(x0 + il, y0 + it, cw, ch);
              ctx.save();
              ctx.beginPath();
              ctx.rect(x0 + il, y0 + it, cw, ch);
              ctx.clip();
              const rows = st.crop === 0 ? 4 : st.crop === 1 ? 3 : st.crop === 2 ? 3 : 3;
              const sinA = rotDef.sin;
              const cosA = rotDef.cos;
              const nxv = -sinA;
              const nyv = cosA;
              const alongC = cosA * (tile.tx + 0.5) + sinA * (tile.ty + 0.5);
              const projC = nxv * (tile.tx + 0.5) + nyv * (tile.ty + 0.5);
              const phaseOff = rotDef.phase / 6.2831853;
              const reach = 2.6;
              const pMin = projC - 1.5;
              const pMax = projC + 1.5;
              const k0 = Math.floor(pMin * rows - phaseOff) - 1;
              const k1 = Math.ceil(pMax * rows - phaseOff) + 1;
              const spacingPx = scale / rows;
              ctx.lineCap = 'butt';
              for (let k = k0; k <= k1; k += 1) {
                const proj = (k + phaseOff) / rows;
                const px0 = (nxv * proj + cosA * (alongC - reach)) * scale;
                const py0 = (nyv * proj + sinA * (alongC - reach)) * scale;
                const px1 = (nxv * proj + cosA * (alongC + reach)) * scale;
                const py1 = (nyv * proj + sinA * (alongC + reach)) * scale;
                ctx.strokeStyle = rgbCss(pal.crest, crestTone);
                ctx.lineWidth = Math.max(0.8, spacingPx * (st.crop === 2 ? 0.34 : 0.58));
                ctx.beginPath();
                ctx.moveTo(px0, py0);
                ctx.lineTo(px1, py1);
                ctx.stroke();
                if (st.crop !== 2) {
                  ctx.strokeStyle = rgbCss(pal.tip, crestTone);
                  ctx.globalAlpha = 0.42;
                  ctx.lineWidth = Math.max(0.5, spacingPx * 0.18);
                  ctx.beginPath();
                  ctx.moveTo(px0, py0);
                  ctx.lineTo(px1, py1);
                  ctx.stroke();
                  ctx.globalAlpha = 1;
                }
              }
              ctx.restore();
            }
          }
          // Dark baulks between neighbouring parcels and a soft outer edge.
          ctx.lineCap = 'round';
          for (const tile of tiles) {
            const east = sideOf(tile, 1, 0);
            const south = sideOf(tile, 0, 1);
            ctx.strokeStyle = 'rgba(78, 58, 38, 0.80)';
            ctx.lineWidth = Math.max(0.8, scale * 0.075);
            ctx.beginPath();
            if (east === FARM_SIDE_PARCEL) {
              ctx.moveTo(S(tile.tx + 1), S(tile.ty));
              ctx.lineTo(S(tile.tx + 1), S(tile.ty + 1));
            }
            if (south === FARM_SIDE_PARCEL) {
              ctx.moveTo(S(tile.tx), S(tile.ty + 1));
              ctx.lineTo(S(tile.tx + 1), S(tile.ty + 1));
            }
            ctx.stroke();
          }
          ctx.restore();
        }
        continue;
      }
      if (building.ruined && !building.complete) continue;
      if (building.complete) {
        if (building.type === 'market') {
          ctx.fillStyle = 'rgba(196, 178, 142, 0.72)';
          ctx.beginPath();
          ctx.arc(cx, cy + S(0.1), S(1.15), 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = 'rgba(96, 82, 62, 0.5)';
          ctx.lineWidth = 0.7;
          ctx.stroke();
        } else if (building.type === 'townHall' || building.type === 'castle') {
          const r = S(building.type === 'castle' ? 1.45 : 1.15);
          ctx.fillStyle = building.type === 'castle' ? 'rgba(150, 150, 140, 0.7)' : 'rgba(208, 196, 166, 0.75)';
          ctx.beginPath();
          ctx.ellipse(cx, cy + S(0.15), r, r * 0.66, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = building.type === 'castle' ? 'rgba(66, 66, 62, 0.55)' : 'rgba(244, 214, 132, 0.55)';
          ctx.lineWidth = 0.8;
          ctx.stroke();
        } else if (building.type === 'blacksmith') {
          ctx.fillStyle = 'rgba(86, 78, 72, 0.68)';
          ctx.beginPath();
          ctx.ellipse(cx, cy + S(0.1), S(0.82), S(0.58), 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = 'rgba(236, 132, 54, 0.32)';
          ctx.beginPath();
          ctx.arc(cx, cy + S(0.2), S(0.34), 0, Math.PI * 2);
          ctx.fill();
        } else if (building.type === 'barracks') {
          ctx.fillStyle = 'rgba(182, 156, 110, 0.58)';
          ctx.beginPath();
          ctx.ellipse(cx, cy + S(0.1), S(1.05), S(0.7), 0, 0, Math.PI * 2);
          ctx.fill();
        } else if (building.type === 'workshop' || building.type === 'storage') {
          ctx.fillStyle = 'rgba(184, 156, 112, 0.52)';
          ctx.fillRect(S(building.x - 0.25), S(building.y + 0.1), S(1.5), S(1.05));
        }
      }
      const g = ctx.createRadialGradient(cx, cy, S(0.1), cx, cy, S(0.95));
      g.addColorStop(0, 'rgba(184,152,106,0.72)');
      g.addColorStop(1, 'rgba(184,152,106,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(cx, cy, S(0.95), 0, Math.PI * 2);
      ctx.fill();
    }
    this.farStructures = canvas;
  }

  chunkTerrainSignature(cx, cy) {
    const world = this.world;
    const size = world.size;
    let h = 2166136261;
    const mix = (v) => {
      h ^= v | 0;
      h = Math.imul(h, 16777619);
    };
    mix(size);
    // Ground painting samples warped tile fields (halo 2) and the 4-tile
    // offshore distance field, so signatures cover the matching 6-tile ring.
    const tx0 = Math.max(0, cx * CHUNK_TILES - CHUNK_SIGNATURE_MARGIN);
    const ty0 = Math.max(0, cy * CHUNK_TILES - CHUNK_SIGNATURE_MARGIN);
    const tx1 = Math.min(size - 1, (cx + 1) * CHUNK_TILES - 1 + CHUNK_SIGNATURE_MARGIN);
    const ty1 = Math.min(size - 1, (cy + 1) * CHUNK_TILES - 1 + CHUNK_SIGNATURE_MARGIN);
    mix(tx0); mix(ty0); mix(tx1); mix(ty1);
    for (let ty = ty0; ty <= ty1; ty += 1) {
      let o = ty * size + tx0;
      for (let tx = tx0; tx <= tx1; tx += 1, o += 1) {
        mix(world.terrain[o]);
        mix(world.elevation[o]);
        mix(world.moisture[o]);
        mix(world.fertility[o]);
        mix(world.temperature[o]);
        mix(world.roads[o]);
      }
    }
    // Buildings only paint within 2.6 tiles of their tile plus the 2-tile field
    // halo, so their signature reach stays at 5 tiles instead of inheriting the
    // wider terrain ring (a completion therefore refreshes fewer chunks).
    const chunkX0 = cx * CHUNK_TILES;
    const chunkY0 = cy * CHUNK_TILES;
    const chunkX1 = chunkX0 + CHUNK_TILES - 1;
    const chunkY1 = chunkY0 + CHUNK_TILES - 1;
    const bx0 = chunkX0 - 5;
    const by0 = chunkY0 - 5;
    const bx1 = chunkX1 + 5;
    const by1 = chunkY1 + 5;
    for (const b of world.buildings) {
      if (b.x < bx0 || b.y < by0 || b.x > bx1 || b.y > by1) continue;
      mix(b.id); mix(b.x); mix(b.y);
      const type = b.type || '';
      let tc = 0;
      for (let i = 0; i < type.length; i += 1) tc = (tc * 31 + type.charCodeAt(i)) | 0;
      mix(tc);
      // Only farm state changes the painted ground (farm plots appear when a
      // farm completes and disappear when ruined); ordinary houses keep the
      // same yard/clearing while building, so their completion does not force
      // nearby ground chunks to repaint during fast simulation.
      if (b.type === 'farm') mix((b.complete ? 1 : 0) | (b.ruined ? 2 : 0));
    }
    for (const s of world.settlements) {
      if (!s.alive) continue;
      if (s.x < chunkX0 - 6 || s.y < chunkY0 - 6 || s.x > chunkX1 + 6 || s.y > chunkY1 + 6) continue;
      mix(s.id); mix(Math.round(s.x * 10)); mix(Math.round(s.y * 10));
    }
    // Mountain relief shading normalises elevations against the global rock
    // range, so a chunk that can show rock must also be validated against that
    // range (O(1) cached lookup). Chunks far from any rock keep stable
    // signatures and normal local-only invalidation after ordinary edits.
    let rockNear = false;
    const rx0 = Math.max(0, cx * CHUNK_TILES - 3);
    const ry0 = Math.max(0, cy * CHUNK_TILES - 3);
    const rx1 = Math.min(size - 1, (cx + 1) * CHUNK_TILES + 2);
    const ry1 = Math.min(size - 1, (cy + 1) * CHUNK_TILES + 2);
    for (let ty = ry0; ty <= ry1 && !rockNear; ty += 1) {
      let o = ty * size + rx0;
      for (let tx = rx0; tx <= rx1; tx += 1, o += 1) {
        const code = world.terrain[o];
        if (code === TERRAIN.MOUNTAIN || code === TERRAIN.VOLCANIC) { rockNear = true; break; }
      }
    }
    if (rockNear) {
      const range = rockElevationRange(world);
      mix(range.mMin);
      mix(range.mSpan);
    }
    return `${h >>> 0}`;
  }

  chunkBuilderSignature(cx, cy, season) {
    return `${season}|${this.chunkTerrainSignature(cx, cy)}`;
  }

  ensureChunks(now, season) {
    const world = this.world;
    this.chunkClock += 1;
    for (const [key, expiry] of this.priorityChunks) {
      if (expiry < this.chunkClock) this.priorityChunks.delete(key);
    }
    const plan = this.chunkGridPlan();
    if (!plan || !plan.eligible) {
      this.chunksActive = false;
      this.chunksCoverView = false;
      this.activeChunks = [];
      return;
    }
    this.chunksActive = true;
    const { cx0, cx1, cy0, cy1, totalChunks } = plan;
    const visible = [];
    const priorityJobs = [];
    const urgent = [];
    const seasonal = [];
    for (let cy = cy0; cy <= cy1; cy += 1) {
      for (let cx = cx0; cx <= cx1; cx += 1) {
        const key = `${cx}|${cy}`;
        const isPriority = this.priorityChunks.has(key);
        const terrainSig = this.chunkTerrainSignature(cx, cy);
        const sig = `${season}|${terrainSig}`;
        const entry = this.chunks.get(key);
        if (entry && entry.sig === sig) {
          entry.used = this.chunkClock;
          entry.epoch = this.farEpoch;
          visible.push(entry);
          if (isPriority) this.priorityChunks.delete(key);
        } else if (entry) {
          entry.used = this.chunkClock;
          entry.epoch = this.farEpoch;
          const job = { cx, cy, key, sig, terrainSig, oldEntry: entry };
          if (isPriority) {
            // Edited/restored area: build first even when it is far from the
            // camera; skip the stale layer while its replacement is painted.
            priorityJobs.push(job);
          } else if (entry.terrainSig !== terrainSig) {
            // Terrain/road/building edit: rebuild now and skip the stale layer
            // instead of letting an old chunk cover the new ground for frames.
            urgent.push(job);
          } else {
            // Seasonal refresh: keep the previous season's chunk visible until
            // its replacement is painted inside the frame budget.
            visible.push(entry);
            seasonal.push(job);
          }
        } else {
          const job = { cx, cy, key, sig, terrainSig, oldEntry: null };
          if (isPriority) {
            // Uncreated chunk under a fresh edit: build it before the nearest
            // centre chunks so the first rendered frame shows the edit.
            priorityJobs.push(job);
          } else {
            seasonal.push(job);
          }
        }
      }
    }
    const distToCamera = (job) => Math.hypot(
      (job.cx + 0.5) * CHUNK_TILES - this.camera.x,
      (job.cy + 0.5) * CHUNK_TILES - this.camera.y,
    );
    // Edited/restored priority chunks keep the larger budget so strokes appear
    // immediately; background structure/season-driven refreshes stay smaller so
    // dense cities never stall a frame rebuilding eight ground chunks at once.
    const PRIORITY_FRAME_BUDGET = 8;
    const URGENT_FRAME_BUDGET = 4;
    priorityJobs.sort((a, b) => distToCamera(a) - distToCamera(b));
    let priorityBuilt = 0;
    for (const job of priorityJobs) {
      if (priorityBuilt < PRIORITY_FRAME_BUDGET) {
        const entry = this.buildChunk(job.cx, job.cy, job.sig, season, job.key, job.terrainSig);
        if (entry) {
          visible.push(entry);
          priorityBuilt += 1;
          this.priorityChunks.delete(job.key);
          continue;
        }
      }
      // The frame budget ran out: keep the priority key for later frames and
      // leave an already-built layer visible until its replacement arrives.
      if (job.oldEntry) visible.push(job.oldEntry);
    }
    urgent.sort((a, b) => distToCamera(a) - distToCamera(b));
    let urgentBuilt = 0;
    for (const job of urgent) {
      if (priorityBuilt + urgentBuilt >= URGENT_FRAME_BUDGET) break;
      const entry = this.buildChunk(job.cx, job.cy, job.sig, season, job.key, job.terrainSig);
      if (!entry) continue;
      visible.push(entry);
      urgentBuilt += 1;
    }
    if (seasonal.length) {
      // Nearest to the camera centre first so detail appears where the eye is.
      seasonal.sort((a, b) => distToCamera(a) - distToCamera(b));
      // Keep seasonal chunk refreshes inside the frame budget; an urgent edit
      // already used this frame's paint allowance.
      const budget = priorityBuilt + urgentBuilt > 0 ? 0 : CHUNK_BUILD_BUDGET;
      for (let i = 0; i < seasonal.length && i < budget; i += 1) {
        const job = seasonal[i];
        const entry = this.buildChunk(job.cx, job.cy, job.sig, season, job.key, job.terrainSig);
        if (!entry) continue;
        if (job.oldEntry) {
          const oldIndex = visible.indexOf(job.oldEntry);
          if (oldIndex >= 0) visible[oldIndex] = entry;
          else visible.push(entry);
        } else {
          visible.push(entry);
        }
      }
    }
    this.chunksCoverView = visible.length >= totalChunks;
    // LRU eviction.
    if (this.chunks.size > MAX_CHUNKS) {
      const entries = [...this.chunks.entries()].sort((a, b) => a[1].used - b[1].used);
      let over = this.chunks.size - MAX_CHUNKS;
      for (const [key, entry] of entries) {
        if (over <= 0) break;
        if (entry.used === this.chunkClock) continue;
        this.chunks.delete(key);
        over -= 1;
      }
    }
    visible.sort((a, b) => (a.cy - b.cy) || (a.cx - b.cx));
    this.activeChunks = visible;
  }

  /**
   * Paints connected road ribbons in chunk-local pixels. Segments are emitted
   * from the world road graph so adjacent chunks rasterise identical geometry
   * at their shared border, and right-edge roads never wrap to the next row.
   */
  paintRoads(ctx, x0, y0, tilesSpan, scale, farMode = false) {
    const world = this.world;
    const network = collectRoadNetwork(world, x0 - 1, y0 - 1, x0 + tilesSpan, y0 + tilesSpan);
    if (!network.nodes.length) return;
    const px = (wx) => (wx - x0) * scale;
    const py = (wy) => (wy - y0) * scale;
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    const drawLayer = (width, color, dash = null) => {
      ctx.strokeStyle = color;
      ctx.fillStyle = color;
      ctx.lineWidth = width;
      ctx.setLineDash(dash || []);
      ctx.beginPath();
      for (const seg of network.segments) {
        ctx.moveTo(px(seg.x1), py(seg.y1));
        ctx.lineTo(px(seg.x2), py(seg.y2));
      }
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.beginPath();
      const r = Math.max(0.2, width / 2);
      for (const node of network.nodes) {
        const nx = px(node.x);
        const ny = py(node.y);
        if (nx + r < 0 || ny + r < 0 || nx - r > ctx.canvas.width || ny - r > ctx.canvas.height) continue;
        ctx.moveTo(nx + r, ny);
        ctx.arc(nx, ny, r, 0, Math.PI * 2);
      }
      ctx.fill();
    };
    // Packed earth shoulder, main path and a sunlit worn centre.
    drawLayer(scale * 0.46, farMode ? 'rgba(96, 74, 50, 0.5)' : 'rgba(82, 64, 44, 0.55)');
    drawLayer(scale * 0.38, farMode ? 'rgba(170, 133, 89, 0.96)' : '#a68258');
    drawLayer(scale * 0.29, farMode ? 'rgba(196, 157, 106, 0.94)' : '#c19a69');
    drawLayer(scale * 0.11, 'rgba(230, 202, 154, 0.34)', [scale * 0.42, scale * 0.34]);
    if (!farMode) {
      // Small pebbles / wheel ruts keep the ribbon from reading as a flat line.
      ctx.fillStyle = 'rgba(92, 70, 48, 0.4)';
      for (const node of network.nodes) {
        const bx = px(node.x);
        const by = py(node.y);
        if (bx < -scale || by < -scale || bx > ctx.canvas.width + scale || by > ctx.canvas.height + scale) continue;
        for (let k = 0; k < 3; k += 1) {
          const h1 = hash2(node.tx * 7 + k * 31, node.ty * 13 + k * 17, 301 + k);
          const h2 = hash2(node.tx * 19 + k * 11, node.ty * 5 + k * 29, 307 + k);
          const rx = bx + (h1 - 0.5) * scale * 0.68;
          const ry = by + (h2 - 0.5) * scale * 0.68;
          const r = scale * (0.022 + h1 * 0.02);
          ctx.beginPath();
          ctx.arc(rx, ry, r, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      // Edge grass tufts break the outline where the path meets open ground.
      ctx.strokeStyle = 'rgba(96, 126, 70, 0.55)';
      ctx.lineWidth = Math.max(1, scale * 0.035);
      for (let i = 0; i < network.nodes.length; i += 2) {
        const node = network.nodes[i];
        const bx = px(node.x) + scale * 0.24;
        const by = py(node.y) + scale * (i % 4 === 0 ? -0.23 : 0.24);
        ctx.beginPath();
        ctx.moveTo(bx, by);
        ctx.lineTo(bx + scale * 0.05, by - scale * 0.07);
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  buildChunk(cx, cy, sig, season, key, terrainSig = null) {
    const world = this.world;
    let canvas;
    if (typeof document !== 'undefined') {
      canvas = document.createElement('canvas');
      canvas.width = CHUNK_PIXELS;
      canvas.height = CHUNK_PIXELS;
      const ctx = canvas.getContext('2d');
      const result = paintGroundImageData(world, {
        x0: cx * CHUNK_TILES, y0: cy * CHUNK_TILES,
        tilesW: CHUNK_TILES, tilesH: CHUNK_TILES,
        scale: GROUND_SCALE, season, detail: true,
      });
      const image = new ImageData(result.data, result.width, result.height);
      ctx.putImageData(image, 0, 0);
      this.paintRoads(ctx, cx * CHUNK_TILES, cy * CHUNK_TILES, CHUNK_TILES, GROUND_SCALE, false);
    } else {
      canvas = { width: CHUNK_PIXELS, height: CHUNK_PIXELS };
    }
    const entry = {
      cx, cy, canvas, sig, terrainSig: terrainSig ?? this.chunkTerrainSignature(cx, cy),
      used: this.chunkClock, epoch: this.farEpoch,
    };
    this.chunks.set(key, entry);
    return entry;
  }

  buildTerritoryCache() {
    const world = this.world;
    // Territory washes stay at their original 4 px/tile resolution (restored
    // from phase 3); only the far structure/farm overlay uses a sharper scale.
    const scale = 4;
    const side = world.size * scale;
    const rawSoft = document.createElement('canvas');
    const strong = document.createElement('canvas');
    rawSoft.width = side; rawSoft.height = side;
    strong.width = side; strong.height = side;
    const softCtx = rawSoft.getContext('2d');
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
        const px = tx * scale;
        const py = ty * scale;
        softCtx.globalAlpha = owner ? 0.16 : 0.05;
        softCtx.fillStyle = color;
        softCtx.fillRect(px, py, scale, scale);
        strongCtx.globalAlpha = owner ? 0.2 : 0.07;
        strongCtx.fillStyle = color;
        strongCtx.fillRect(px, py, scale, scale);
        if (!owner) continue;
        const edges = [
          [tx === 0 || world.owner[index - 1] !== owner, px, py, 2, scale],
          [ty === 0 || world.owner[index - world.size] !== owner, px, py, scale, 2],
          [tx === world.size - 1 || world.owner[index + 1] !== owner, px + scale - 2, py, 2, scale],
          [ty === world.size - 1 || world.owner[index + world.size] !== owner, px, py + scale - 2, scale, 2],
        ];
        for (const [edge, ex, ey, ew, eh] of edges) {
          if (!edge) continue;
          softCtx.globalAlpha = 0.62;
          softCtx.fillStyle = color;
          softCtx.fillRect(ex, ey, ew, eh);
          strongCtx.globalAlpha = 0.96;
          strongCtx.fillStyle = color;
          strongCtx.fillRect(ex, ey, ew, eh);
        }
      }
    }
    // Soft layer gets a gentle blur so natural-mode borders read as painted
    // territory washes rather than tile-sized rectangles.
    let soft = rawSoft;
    try {
      soft = document.createElement('canvas');
      soft.width = side; soft.height = side;
      const sctx = soft.getContext('2d');
      if ('filter' in sctx) {
        sctx.filter = 'blur(1.6px)';
        sctx.drawImage(rawSoft, 0, 0);
        sctx.filter = 'none';
      } else {
        sctx.drawImage(rawSoft, 0, 0);
      }
    } catch {
      soft = rawSoft;
    }
    this.territorySoft = soft;
    this.territoryStrong = strong;
    this.borderPaths = world.mode === 'lead' ? world.kingdoms.filter((kingdom) => kingdom.active).map((kingdom) => {
      const path = new Path2D();
      traceLoops(path, regionLoops(world.size, (x, y) => world.owner[y * world.size + x] === kingdom.id));
      return { color: kingdom.color, path };
    }) : [];
  }

  /** Campaign borders: a crisp line in the nation color with a faint band inside it. */
  drawBorders(ctx, ox, oy, zoom) {
    ctx.save();
    ctx.translate(ox, oy);
    ctx.scale(zoom, zoom);
    ctx.lineJoin = 'round';
    for (const { color, path } of this.borderPaths) {
      ctx.save();
      // Clipped to its own land, so two neighbors' lines sit side by side.
      ctx.clip(path);
      ctx.strokeStyle = color;
      ctx.globalAlpha = 0.22;
      ctx.lineWidth = 1.8;
      ctx.stroke(path);
      ctx.globalAlpha = 1;
      ctx.strokeStyle = MAP_COLORS.casing;
      ctx.lineWidth = 8 / zoom;
      ctx.stroke(path);
      ctx.strokeStyle = color;
      ctx.lineWidth = 5.5 / zoom;
      ctx.stroke(path);
      ctx.restore();
    }
    ctx.restore();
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
    const values = new Float32Array(count);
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
          if (code === TERRAIN.FOREST || code === TERRAIN.JUNGLE) value += 18;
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
      data[offset + 3] = values[i] <= 0 ? 0 : Math.round(clamp(0.18 + t * 0.68, 0, 0.86) * 255);
    }
    ctx.putImageData(image, 0, 0);
    this.heatCanvas = canvas;
  }

  // -------------------------------------------------------------------------
  // Scene
  // -------------------------------------------------------------------------

  drawScene(ctx, width, height, camera, options = {}) {
    const world = this.world;
    const zoom = camera.zoom;
    const offsetY = options.viewOffsetY || 0;
    const ox = width / 2 - camera.x * zoom;
    const oy = height / 2 - camera.y * zoom + offsetY;
    const overlay = options.overlay || 'natural';
    const now = options.now || 0;
    const season = options.season != null ? options.season : (this.groundSeason != null ? this.groundSeason : seasonOf(world.tick));
    // One distance/effect decision per rendered frame, shared by every layer.
    const frameLod = animationLod(zoom);
    const fogOn = options.fog === false ? false : this.fogVisible();
    ctx.save();
    ctx.imageSmoothingEnabled = true;
    if ('imageSmoothingQuality' in ctx) ctx.imageSmoothingQuality = 'high';

    // Deep sea outside the map: soft vertical gradient + slow glints.
    const seaGrad = ctx.createLinearGradient(0, 0, 0, height);
    seaGrad.addColorStop(0, `rgb(${OUTSIDE_TOP[0]},${OUTSIDE_TOP[1]},${OUTSIDE_TOP[2]})`);
    seaGrad.addColorStop(1, `rgb(${OUTSIDE_BOTTOM[0]},${OUTSIDE_BOTTOM[1]},${OUTSIDE_BOTTOM[2]})`);
    ctx.fillStyle = seaGrad;
    ctx.fillRect(0, 0, width, height);
    if (!this.reducedMotion && !options.staticSea && frameLod.waterSparkle) {
      ctx.fillStyle = 'rgba(120,186,198,0.10)';
      for (let i = 0; i < 46; i += 1) {
        const drift = now * 0.006 * ((i % 5) + 1);
        const gx = ((i * 149.7 + drift) % (width + 60)) - 30;
        const gy = (i * 97.3 + Math.sin(now / 1800 + i) * 4) % height;
        const len = 8 + (i % 5) * 5;
        ctx.fillRect(Math.round(gx), Math.round(gy), len, 1);
      }
    }

    // Near ground chunks (visible area at high zoom). When they fully cover the
    // usable map area the far map / structure wash underneath would only be
    // overdrawn there, but translucent HUD bands still need far ground.
    const chunkList = options.chunks || null;
    const chunksCover = Boolean(chunkList && chunkList.length && this.chunksCoverView);
    const drawFarStructures = () => {
      if (this.farStructures) ctx.drawImage(this.farStructures, ox, oy, world.size * zoom, world.size * zoom);
    };
    const drawFarLayers = () => {
      if (this.farCanvas) ctx.drawImage(this.farCanvas, ox, oy, world.size * zoom, world.size * zoom);
      drawFarStructures();
    };
    if (!chunksCover) {
      drawFarLayers();
    } else {
      const usableHeight = options.usableHeight != null ? options.usableHeight : height;
      const bandTop = height / 2 + offsetY - usableHeight / 2;
      const bandBottom = height / 2 + offsetY + usableHeight / 2;
      if (usableHeight < height - 0.5) {
        const bands = options.bandLayers !== undefined ? options.bandLayers : this.bandLayers;
        if (bands && (bands.top || bands.bottom)) {
          const drawBand = (y, h, entry) => {
            if (h <= 0.5) return;
            ctx.save();
            ctx.beginPath();
            ctx.rect(0, y, width, h);
            ctx.clip();
            if (entry?.canvas?.width) {
              ctx.drawImage(
                entry.canvas,
                ox + entry.tx0 * zoom, oy + entry.ty0 * zoom,
                entry.tilesW * zoom, entry.tilesH * zoom,
              );
            }
            drawFarStructures();
            ctx.restore();
          };
          if (bands.top) drawBand(0, Math.max(0, bandTop), bands.top);
          if (bands.bottom) drawBand(Math.min(height, bandBottom), Math.max(0, height - bandBottom), bands.bottom);
        } else {
          ctx.save();
          ctx.beginPath();
          ctx.rect(0, 0, width, Math.max(0, bandTop));
          ctx.rect(0, Math.min(height, bandBottom), width, Math.max(0, height - bandBottom));
          ctx.clip();
          drawFarLayers();
          ctx.restore();
        }
      }
    }
    if (chunkList && chunkList.length) {
      const tileSpan = CHUNK_TILES * zoom;
      for (const chunk of chunkList) {
        const dx = ox + chunk.cx * tileSpan;
        const dy = oy + chunk.cy * tileSpan;
        if (dx > width + 2 || dy > height + 2 || dx + tileSpan < -2 || dy + tileSpan < -2) continue;
        // Slight overlap hides subpixel seams between chunks.
        ctx.drawImage(chunk.canvas, dx, dy, tileSpan + 0.6, tileSpan + 0.6);
      }
    }

    // Weather ground response (world-anchored, visible range only) sits above
    // the ground and below territory/heat/trade/label/selection layers.
    this.drawWeatherGround(ctx, width, height, now, ox, oy, zoom);

    // Territory overlays.
    if (overlay === 'kingdoms' && this.territoryStrong) {
      if (this.territorySoft) {
        ctx.globalAlpha = 0.8;
        ctx.drawImage(this.territorySoft, ox, oy, world.size * zoom, world.size * zoom);
      }
      ctx.globalAlpha = 1;
      ctx.drawImage(this.territoryStrong, ox, oy, world.size * zoom, world.size * zoom);
      ctx.globalAlpha = 1;
    } else if (this.territorySoft && overlay !== 'military' && world.mode !== 'lead') {
      ctx.globalAlpha = 0.9;
      ctx.drawImage(this.territorySoft, ox, oy, world.size * zoom, world.size * zoom);
      ctx.globalAlpha = 1;
    }


    if (this.heatCanvas && ['population', 'resources', 'fertility', 'temperature', 'military', 'growth'].includes(overlay)) {
      ctx.globalAlpha = overlay === 'military' ? 0.92 : 0.74;
      ctx.drawImage(this.heatCanvas, ox, oy, world.size * zoom, world.size * zoom);
      ctx.globalAlpha = 1;
    }

    const scene = {
      width, height, camera, zoom, now, ox, oy, overlay, season, options, lod: frameLod,
      live: options.live !== false,
      fog: fogOn,
      unitOverlay: this.unitOverlay,
    };
    // Farm plots only appear once their farm is built (partially tilled while building).
    this.drawConstructionGround(ctx, scene);
    // Settlement growth ground: paving, avenues, fences/walls, towers.
    const settlementFrames = this.buildSettlementFrames(scene);
    this.drawSettlementGroundsCached(ctx, settlementFrames, scene);
    // Landmark ground accents (market plaza, castle court, smithy, yards) are
    // vector-painted above chunks; at far zoom the structures overlay carries them.
    if (zoom >= 5) this.drawBuildingGroundAccents(ctx, scene);

    // Animated water sparkle and shore pulses.
    if (!this.reducedMotion && !options.staticWater) {
      this.drawWaterAnimation(ctx, width, height, camera, now, ox, oy, zoom, options, frameLod);
    }

    const selection = options.selection || null;
    const tradeAlpha = tradePassAlpha(overlay, zoom);
    const tradeTransition = tradeAlpha.below > 0 && tradeAlpha.above > 0;
    // Natural/kingdoms and the below-object trade pass sit under boats and
    // miniatures in the pre-phase-8 slot; the above-object trade pass draws
    // after objects. tradePassAlpha cross-fades both trade passes between
    // TRADE_FADE_START_ZOOM and TRADE_FADE_END_ZOOM; inside that band the
    // decoration is rendered once into a reused layer and composited twice.
    // Labels and selection ring always draw later, on top.
    if (tradeTransition) {
      this.renderTradeLayer(width, height, camera, now, overlay, ox, oy, zoom, selection);
    }
    if (tradeAlpha.below > 0) {
      if (tradeTransition) this.compositeTradeLayer(ctx, tradeAlpha.below, width, height);
      else this.drawTrade(ctx, width, height, camera, now, overlay, ox, oy, zoom, selection);
    }
    this.drawHarborBoats(ctx, width, height, camera, now, overlay, ox, oy, zoom, frameLod);

    // Objects, contact shadows, then y-sorted sprites.
    const objects = this.collectObjects(scene, settlementFrames);
    this.drawContactShadows(ctx, objects, scene);
    this.drawObjects(ctx, objects, scene);
    if (this.borderPaths?.length) this.drawBorders(ctx, ox, oy, zoom);
    if (tradeAlpha.above > 0) {
      if (tradeTransition) this.compositeTradeLayer(ctx, tradeAlpha.above, width, height);
      else this.drawTrade(ctx, width, height, camera, now, overlay, ox, oy, zoom, selection);
    }
    // Whole-map markers for capitals and major cities (drawn + pickable together).
    const cityMarkers = this.collectFarCityMarkers(scene);
    this.drawFarCityMarkers(ctx, cityMarkers, scene);

    this.drawFires(ctx, width, height, camera, now, ox, oy, zoom);
    this.drawEffects(ctx, width, height, camera, now, ox, oy, zoom);
    this.drawWeather(ctx, width, height, now);
    if (fogOn) {
      drawFogLayer(ctx, this.ensureFogCanvas(), world, { ox, oy, zoom, width, height });
    }
    // Movement range and fog sit below labels; path and target overlays also stay
    // under settlement art and names so text is never crossed by range strokes.
    if (this.unitOverlay) {
      drawUnitOverlay(ctx, world, this.unitOverlay, {
        ox, oy, zoom, now, reducedMotion: this.reducedMotion,
      });
    }
    if (world.mode === 'lead') {
      this.drawCityPlates(ctx, width, height, scene);
      // A unit behind a name plate shows its badge just above the plate, so neither hides the other.
      for (const badge of scene.badges) {
        const plate = scene.live && this.lastLabels.find(({ x, y, w, h }) => badge.x > x - badge.r && badge.x < x + w + badge.r
          && badge.y > y - badge.r && badge.y < y + h + badge.r);
        if (plate) badge.y = plate.y - badge.r - 2;
        badge.draw(badge.y);
      }
    } else this.drawSettlements(ctx, width, height, camera, now, options, ox, oy, zoom);
    this.drawSelection(ctx, width, height, camera, options, ox, oy, zoom);
    this.drawBrush(ctx, width, height, camera, options, ox, oy, zoom);
    ctx.restore();
  }

  // -------------------------------------------------------------------------
  // Settlement growth ground art (stage + capital independent)
  // -------------------------------------------------------------------------

  buildSettlementFrames(scene) {
    const world = this.world;
    const { zoom, ox, oy, width, height } = scene;
    const frames = [];
    if (zoom < 2.2) return frames;
    for (const settlement of world.settlements) {
      if (!settlement.alive) continue;
      const layoutKey = `${world.seed}|${world.size}|${world.revision.terrain}|${world.revision.structures}|${settlement.id}|${settlement.x}|${settlement.y}|${settlement.stage}|${settlement.capital ? 1 : 0}`;
      let cached = this.settlementLayouts.get(settlement.id);
      if (!cached || cached.key !== layoutKey) {
        const style = settlementStyle(settlement);
        const layout = wallLayout(world, settlement, style);
        cached = { key: layoutKey, style, layout };
        this.settlementLayouts.set(settlement.id, cached);
      }
      const { style, layout } = cached;
      const groundExtent = settlementGroundExtent(settlement, style, layout, world);
      const margin = groundExtent * zoom + 8;
      const sx = ox + settlement.x * zoom;
      const sy = oy + settlement.y * zoom;
      if (sx < -margin || sy < -margin || sx > width + margin || sy > height + margin) continue;
      const raw = world.maps.kingdoms.get(settlement.kingdomId);
      const kingdom = raw && raw.active ? raw : null;
      frames.push({
        settlement, style, layout, kingdom, emblem: kingdomEmblem(kingdom), sx, sy, groundExtent,
      });
    }
    return frames;
  }

  /**
   * Settlement ground art is vector-painted once into a world-anchored
   * offscreen canvas (32 px/tile, same density as ground chunks) and reused
   * until stage, capital, kingdom colours or terrain/structures change.
   */
  drawSettlementGroundsCached(ctx, frames, scene) {
    if (!frames.length) return;
    const world = this.world;
    const { zoom, ox, oy } = scene;
    const SCALE = 32;
    const PIXEL_BUDGET = 2_600_000; // ~10 MiB of RGBA canvases
    const detail = zoom >= 10 ? 'fine' : 'coarse';
    this.settlementGroundClock += 1;
    for (const frame of frames) {
      const { settlement, style, emblem } = frame;
      const extent = frame.groundExtent || settlementGroundExtent(settlement, style, frame.layout, world);
      const size = Math.ceil(extent * 2 * SCALE);
      const key = `${world.seed}|${world.size}|${world.revision.terrain}|${world.revision.structures}|${settlement.id}|${settlement.x}|${settlement.y}|${style.stage}|${style.capital ? 1 : 0}|${style.wallR}|${style.paving}|${emblem.color}|${emblem.pattern}|${emblem.symbol}|${emblem.active ? 1 : 0}|${detail}|${size}`;
      let entry = this.settlementGrounds.get(settlement.id);
      if (!entry || entry.key !== key) {
        if (typeof document === 'undefined') continue;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const cctx = canvas.getContext('2d');
        const fakeFrame = { ...frame, sx: size / 2, sy: size / 2, groundExtent: extent };
        const fakeScene = { ...scene, zoom: SCALE, width: size, height: size, settlementDetail: detail };
        this.drawSettlementGrounds(cctx, [fakeFrame], fakeScene);
        entry = { key, canvas, extent: size / (2 * SCALE), size, used: this.settlementGroundClock };
        this.settlementGrounds.set(settlement.id, entry);
        // Evict least-recently-used settlement grounds beyond the pixel budget.
        let pixels = 0;
        for (const e of this.settlementGrounds.values()) pixels += e.canvas.width * e.canvas.height;
        if (pixels > PIXEL_BUDGET) {
          const sorted = [...this.settlementGrounds.entries()].sort((a, b) => a[1].used - b[1].used);
          for (const [id, old] of sorted) {
            if (pixels <= PIXEL_BUDGET || id === settlement.id) break;
            pixels -= old.canvas.width * old.canvas.height;
            this.settlementGrounds.delete(id);
          }
        }
      } else {
        entry.used = this.settlementGroundClock;
      }
      if (!entry) continue;
      // Exact world origin and scale: canvas pixel density is SCALE px/tile,
      // its centre maps to the settlement anchor and width scales by zoom/SCALE.
      const drawScale = zoom / SCALE;
      const dx = ox + settlement.x * zoom - (entry.size / 2) * drawScale;
      const dy = oy + settlement.y * zoom - (entry.size / 2) * drawScale;
      ctx.drawImage(entry.canvas, dx, dy, entry.size * drawScale, entry.size * drawScale);
    }
  }

  /**
   * Distinct ground treatment for finished civic buildings: market paving,
   * town hall / castle forecourts, smithy soot & forge glow, barracks yard,
   * workshop/storage yards and stepped plinths under major halls.
   */
  drawBuildingGroundAccents(ctx, scene) {
    const world = this.world;
    const { zoom, ox, oy, width, height } = scene;
    if (zoom < 4) return;
    const drawCobblePatch = (cx, cy, rx, ry, fill, rim, rings = 0) => {
      ctx.save();
      ctx.fillStyle = fill;
      ctx.beginPath();
      ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
      ctx.fill();
      if (rim) {
        ctx.strokeStyle = rim;
        ctx.lineWidth = Math.max(0.9, zoom * 0.045);
        ctx.beginPath();
        ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
        ctx.stroke();
      }
      if (rings) {
        ctx.strokeStyle = 'rgba(84, 74, 62, 0.32)';
        ctx.lineWidth = Math.max(0.7, zoom * 0.03);
        for (let k = 1; k <= rings; k += 1) {
          ctx.beginPath();
          ctx.ellipse(cx, cy, rx * (k / (rings + 0.5)), ry * (k / (rings + 0.5)), 0, 0, Math.PI * 2);
          ctx.stroke();
        }
      }
      ctx.restore();
    };
    for (const building of world.buildings) {
      if (!building.complete || building.ruined) continue;
      const type = building.type;
      if (!['market', 'townHall', 'castle', 'blacksmith', 'barracks', 'workshop', 'storage', 'harbor', 'farm'].includes(type)) continue;
      const cx = ox + (building.x + 0.5) * zoom;
      const cy = oy + (building.y + 0.62) * zoom;
      if (cx < -zoom * 3 || cy < -zoom * 3 || cx > width + zoom * 3 || cy > height + zoom * 3) continue;
      if (type === 'market') {
        drawCobblePatch(cx, cy, zoom * 1.18, zoom * 0.86, 'rgba(198, 182, 148, 0.78)', 'rgba(88, 74, 56, 0.55)', 2);
        // Striped awning mats around the stalls.
        for (let k = 0; k < 4; k += 1) {
          const a = 0.4 + k * 1.45;
          const mx = cx + Math.cos(a) * zoom * 0.92;
          const my = cy + Math.sin(a) * zoom * 0.58;
          ctx.fillStyle = k % 2 ? 'rgba(176, 82, 64, 0.78)' : 'rgba(214, 176, 96, 0.8)';
          ctx.fillRect(mx - zoom * 0.18, my - zoom * 0.09, zoom * 0.36, zoom * 0.18);
        }
      } else if (type === 'townHall') {
        drawCobblePatch(cx, cy - zoom * 0.05, zoom * 1.34, zoom * 0.92, 'rgba(212, 200, 172, 0.82)', 'rgba(240, 208, 122, 0.68)', 3);
        // Broad front steps / plaza apron.
        ctx.fillStyle = 'rgba(170, 160, 140, 0.72)';
        for (let k = 0; k < 3; k += 1) {
          const w = zoom * (1.55 - k * 0.16);
          ctx.fillRect(cx - w / 2, cy + zoom * (0.42 + k * 0.1), w, zoom * 0.075);
        }
      } else if (type === 'castle') {
        drawCobblePatch(cx, cy - zoom * 0.02, zoom * 1.62, zoom * 1.12, 'rgba(166, 166, 154, 0.86)', 'rgba(64, 66, 64, 0.62)', 2);
        // Courtyard diamond tiles + gate path.
        ctx.strokeStyle = 'rgba(236, 230, 212, 0.34)';
        ctx.lineWidth = Math.max(0.8, zoom * 0.035);
        for (let k = -1; k <= 1; k += 1) {
          ctx.beginPath();
          ctx.moveTo(cx + k * zoom * 0.52, cy - zoom * 0.95);
          ctx.lineTo(cx + k * zoom * 0.52, cy + zoom * 0.95);
          ctx.stroke();
        }
        ctx.fillStyle = 'rgba(92, 88, 80, 0.55)';
        ctx.fillRect(cx - zoom * 0.28, cy + zoom * 0.62, zoom * 0.56, zoom * 0.95);
        ctx.fillStyle = 'rgba(206, 172, 92, 0.5)';
        ctx.fillRect(cx - zoom * 0.08, cy + zoom * 0.62, zoom * 0.16, zoom * 0.95);
      } else if (type === 'blacksmith') {
        drawCobblePatch(cx, cy, zoom * 0.86, zoom * 0.62, 'rgba(76, 70, 66, 0.76)', 'rgba(44, 42, 42, 0.5)', 0);
        const glow = ctx.createRadialGradient(cx + zoom * 0.1, cy + zoom * 0.22, 1, cx + zoom * 0.1, cy + zoom * 0.22, zoom * 0.5);
        glow.addColorStop(0, 'rgba(255, 150, 62, 0.5)');
        glow.addColorStop(1, 'rgba(255, 120, 40, 0)');
        ctx.fillStyle = glow;
        ctx.beginPath();
        ctx.arc(cx + zoom * 0.1, cy + zoom * 0.22, zoom * 0.5, 0, Math.PI * 2);
        ctx.fill();
        // Tool rack / anvil silhouettes.
        ctx.fillStyle = '#3f3a38';
        ctx.fillRect(cx - zoom * 0.56, cy + zoom * 0.12, zoom * 0.26, zoom * 0.1);
        ctx.fillRect(cx - zoom * 0.45, cy + zoom * 0.2, zoom * 0.06, zoom * 0.16);
      } else if (type === 'barracks') {
        drawCobblePatch(cx, cy, zoom * 1.12, zoom * 0.76, 'rgba(178, 156, 116, 0.64)', 'rgba(92, 76, 54, 0.45)', 0);
        // Training dummies / fence posts.
        ctx.fillStyle = 'rgba(112, 82, 54, 0.85)';
        for (let k = 0; k < 4; k += 1) {
          const a = 0.5 + k * 0.55;
          ctx.fillRect(cx + Math.cos(a) * zoom * 0.94 - 1, cy + Math.sin(a) * zoom * 0.58 - zoom * 0.16, Math.max(1.2, zoom * 0.055), zoom * 0.18);
        }
      } else if (type === 'workshop' || type === 'storage') {
        ctx.fillStyle = 'rgba(186, 158, 114, 0.58)';
        ctx.beginPath();
        ctx.ellipse(cx, cy, zoom * 0.92, zoom * 0.64, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = 'rgba(96, 76, 52, 0.4)';
        ctx.lineWidth = Math.max(0.8, zoom * 0.035);
        ctx.setLineDash([zoom * 0.18, zoom * 0.12]);
        ctx.stroke();
        ctx.setLineDash([]);
      } else if (type === 'harbor') {
        drawCobblePatch(cx, cy, zoom * 0.9, zoom * 0.62, 'rgba(170, 158, 134, 0.66)', 'rgba(84, 72, 56, 0.45)', 0);
      }
      void type;
    }
  }

  /** Partially tilled ground under a farm that is still under construction. */
  drawConstructionGround(ctx, scene) {
    const world = this.world;
    const { zoom, ox, oy, width, height, season } = scene;
    if (zoom < 4) return;
    for (const building of world.buildings) {
      if (building.type !== 'farm' || building.complete || building.ruined) continue;
      const sx = ox + (building.x + 0.5) * zoom;
      const sy = oy + (building.y + 0.5) * zoom;
      if (sx < -zoom * 2 || sy < -zoom * 2 || sx > width + zoom * 2 || sy > height + zoom * 2) continue;
      const total = Math.max(1, building.work || BUILDING_INFO.farm?.work || 30);
      const progress = Math.max(0.08, Math.min(1, (building.progress || 0) / total));
      const w = zoom * 0.86;
      ctx.save();
      ctx.fillStyle = 'rgba(112, 82, 56, 0.9)';
      ctx.fillRect(sx - w / 2, sy - w * 0.44, w, w * 0.88);
      ctx.strokeStyle = 'rgba(66, 48, 34, 0.5)';
      ctx.lineWidth = Math.max(0.8, zoom * 0.05);
      ctx.strokeRect(sx - w / 2, sy - w * 0.44, w, w * 0.88);
      const crop = season === 2 ? 'rgba(226, 184, 86, 0.9)' : season === 3 ? 'rgba(152, 132, 98, 0.85)' : 'rgba(146, 176, 82, 0.9)';
      ctx.fillStyle = crop;
      const rows = 4;
      for (let k = 0; k < rows; k += 1) {
        if ((k + 0.5) / rows > progress + 0.08) break;
        ctx.fillRect(sx - w * 0.42, sy - w * 0.38 + k * w * 0.2, w * 0.84, Math.max(1, w * 0.11));
      }
      ctx.restore();
    }
  }

  settlementLandClip(ctx, world, settlement, sx, sy, zoom, clipExtent) {
    const size = world.size;
    const tx0 = Math.floor(settlement.x - clipExtent);
    const tx1 = Math.ceil(settlement.x + clipExtent);
    const ty0 = Math.floor(settlement.y - clipExtent);
    const ty1 = Math.ceil(settlement.y + clipExtent);
    ctx.beginPath();
    for (let ty = ty0; ty <= ty1; ty += 1) {
      for (let tx = tx0; tx <= tx1; tx += 1) {
        if (tx < 0 || ty < 0 || tx >= size || ty >= size) continue;
        if (!isLandCode(world.terrain[ty * size + tx])) continue;
        ctx.rect(
          sx + (tx - settlement.x) * zoom - 0.25,
          sy + (ty - settlement.y) * zoom - 0.25,
          zoom + 0.5, zoom + 0.5,
        );
      }
    }
    ctx.clip();
  }

  settlementRibbonSides(points, widthFn, seed, jitterAmp) {
    const n = points.length;
    const left = [];
    const right = [];
    const cum = [0];
    for (let i = 1; i < n; i += 1) {
      cum[i] = cum[i - 1] + Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y);
    }
    const total = cum[n - 1] || 1;
    for (let i = 0; i < n; i += 1) {
      const prev = points[Math.max(0, i - 1)];
      const next = points[Math.min(n - 1, i + 1)];
      let tx = next.x - prev.x;
      let ty = next.y - prev.y;
      const len = Math.hypot(tx, ty) || 1;
      tx /= len;
      ty /= len;
      const nx = -ty;
      const ny = tx;
      const t = cum[i] / total;
      const half = Math.max(0.01, widthFn(t)) * 0.5;
      const fade = (i === 0 || i === n - 1) ? 0.35 : 1;
      const edgeL = (Math.sin(points[i].x * 2.7 + points[i].y * 1.9 + seed) * 0.6
        + Math.sin(points[i].x * 4.6 - points[i].y * 3.7 + seed * 1.7) * 0.4) * jitterAmp * fade;
      const edgeR = (Math.sin(points[i].x * 2.3 - points[i].y * 3.1 + seed * 0.7) * 0.6
        + Math.sin(points[i].x * 5.1 + points[i].y * 2.9 + seed * 1.3) * 0.4) * jitterAmp * fade;
      left.push({ x: points[i].x + nx * (half + edgeL), y: points[i].y + ny * (half + edgeL) });
      right.push({ x: points[i].x - nx * (half + edgeR), y: points[i].y - ny * (half + edgeR) });
    }
    return { left, right };
  }

  settlementRibbonPath(ctx, settlement, sx, sy, zoom, points, widthFn, seed, jitterAmp) {
    const { left, right } = this.settlementRibbonSides(points, widthFn, seed, jitterAmp);
    const mapX = (x) => sx + (x - settlement.x) * zoom;
    const mapY = (y) => sy + (y - settlement.y) * zoom;
    ctx.beginPath();
    ctx.moveTo(mapX(left[0].x), mapY(left[0].y));
    for (let i = 1; i < left.length; i += 1) ctx.lineTo(mapX(left[i].x), mapY(left[i].y));
    for (let i = right.length - 1; i >= 0; i -= 1) ctx.lineTo(mapX(right[i].x), mapY(right[i].y));
    ctx.closePath();
    return { left, right };
  }

  fillSettlementRibbon(ctx, settlement, sx, sy, zoom, points, widthFn, fillStyle, seed, jitterAmp) {
    this.settlementRibbonPath(ctx, settlement, sx, sy, zoom, points, widthFn, seed, jitterAmp);
    ctx.fillStyle = fillStyle;
    ctx.fill();
  }

  strokeSettlementOffsetLine(ctx, settlement, sx, sy, zoom, points, offsetFactor, widthFn, seed, strokeStyle, lineWidth, dash = null, dashOffset = 0) {
    const n = points.length;
    if (n < 2) return;
    const cum = [0];
    for (let i = 1; i < n; i += 1) {
      cum[i] = cum[i - 1] + Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y);
    }
    const total = cum[n - 1] || 1;
    const mapX = (x) => sx + (x - settlement.x) * zoom;
    const mapY = (y) => sy + (y - settlement.y) * zoom;
    ctx.save();
    ctx.strokeStyle = strokeStyle;
    ctx.lineWidth = lineWidth;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    if (dash) {
      ctx.setLineDash(dash);
      ctx.lineDashOffset = dashOffset;
    }
    ctx.beginPath();
    for (let i = 0; i < n; i += 1) {
      const prev = points[Math.max(0, i - 1)];
      const next = points[Math.min(n - 1, i + 1)];
      let tx = next.x - prev.x;
      let ty = next.y - prev.y;
      const len = Math.hypot(tx, ty) || 1;
      tx /= len;
      ty /= len;
      const t = cum[i] / total;
      const off = offsetFactor * widthFn(t) + Math.sin(points[i].x * 3.1 + points[i].y * 2.3 + seed) * 0.014;
      const wx = points[i].x - ty * off;
      const wy = points[i].y + tx * off;
      if (i === 0) ctx.moveTo(mapX(wx), mapY(wy));
      else ctx.lineTo(mapX(wx), mapY(wy));
    }
    ctx.stroke();
    ctx.restore();
  }

  drawEarthPath(ctx, settlement, sx, sy, zoom, points, { widthAt, seed, fine, edgeTufts = true, fadeTail = false }) {
    if (!points || points.length < 2) return;
    const mapX = (x) => sx + (x - settlement.x) * zoom;
    const mapY = (y) => sy + (y - settlement.y) * zoom;
    const widthFn = (t) => {
      let w = widthAt(t);
      if (fadeTail && t > 0.86) w *= 1 - ((t - 0.86) / 0.14) * 0.34;
      return w;
    };
    // Grass-to-dirt halo, shoulder, packed earth, worn centre and sunlit crown
    // share the chunk road palette so settlement paths meet real roads cleanly.
    this.fillSettlementRibbon(ctx, settlement, sx, sy, zoom, points, (t) => widthFn(t) * 1.34 + 0.14, 'rgba(112, 102, 66, 0.22)', seed + 1.7, 0.05);
    this.fillSettlementRibbon(ctx, settlement, sx, sy, zoom, points, (t) => widthFn(t) * 1.14 + 0.05, 'rgba(118, 92, 62, 0.32)', seed + 2.9, 0.042);
    this.fillSettlementRibbon(ctx, settlement, sx, sy, zoom, points, (t) => widthFn(t) + 0.1, 'rgba(82, 64, 44, 0.54)', seed + 4.1, 0.038);
    this.fillSettlementRibbon(ctx, settlement, sx, sy, zoom, points, widthFn, 'rgba(166, 130, 88, 0.97)', seed + 5.3, 0.032);
    this.fillSettlementRibbon(ctx, settlement, sx, sy, zoom, points, (t) => widthFn(t) * 0.68, 'rgba(193, 154, 105, 0.94)', seed + 6.7, 0.028);
    this.fillSettlementRibbon(ctx, settlement, sx, sy, zoom, points, (t) => widthFn(t) * 0.26, 'rgba(230, 202, 154, 0.3)', seed + 8.1, 0.02);
    if (fine) {
      for (const side of [-1, 1]) {
        this.strokeSettlementOffsetLine(
          ctx, settlement, sx, sy, zoom, points, side * 0.23, widthFn, seed + (side > 0 ? 11 : 13),
          'rgba(96, 72, 48, 0.36)', Math.max(0.7, zoom * 0.032), [zoom * 0.26, zoom * 0.2], seed * 0.37 + side,
        );
      }
      const n = points.length;
      for (let i = 2; i < n - 1; i += 3) {
        const p = points[i];
        const t = i / (n - 1);
        const w = widthFn(t);
        const h1 = hash2(p.x * 13.7, p.y * 11.3, seed + 31);
        const h2 = hash2(p.x * 7.1, p.y * 17.9, seed + 37);
        if (h1 <= 0.35) continue;
        const prev = points[i - 1];
        const next = points[i + 1];
        let tx = next.x - prev.x;
        let ty = next.y - prev.y;
        const l = Math.hypot(tx, ty) || 1;
        tx /= l;
        ty /= l;
        const off = (h2 - 0.5) * w * 0.7;
        const px = mapX(p.x - ty * off);
        const py = mapY(p.y + tx * off);
        ctx.fillStyle = h1 > 0.7 ? 'rgba(92, 70, 48, 0.34)' : 'rgba(232, 206, 158, 0.3)';
        ctx.beginPath();
        ctx.ellipse(px, py, Math.max(0.5, zoom * (0.014 + h2 * 0.016)), Math.max(0.35, zoom * 0.01), 0, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    if (edgeTufts) {
      const n = points.length;
      const step = fine ? 2 : 4;
      ctx.save();
      ctx.lineCap = 'round';
      for (let i = 1; i < n - 1; i += step) {
        const p = points[i];
        const prev = points[i - 1];
        const next = points[i + 1];
        let tx = next.x - prev.x;
        let ty = next.y - prev.y;
        const l = Math.hypot(tx, ty) || 1;
        tx /= l;
        ty /= l;
        const nx = -ty;
        const ny = tx;
        const t = i / (n - 1);
        const half = widthFn(t) * 0.5;
        for (const side of [-1, 1]) {
          const h = hash2(p.x * 9.3 + side * 2.1, p.y * 8.7, seed + 43 + side * 5);
          if (h < (fine ? 0.42 : 0.3)) continue;
          const edgeX = p.x + nx * side * (half + 0.03);
          const edgeY = p.y + ny * side * (half + 0.03);
          const ex = mapX(edgeX);
          const ey = mapY(edgeY);
          const len = zoom * (fine ? 0.07 + h * 0.07 : 0.09 + h * 0.06);
          ctx.strokeStyle = side < 0 ? 'rgba(78, 110, 62, 0.56)' : 'rgba(136, 158, 86, 0.48)';
          ctx.lineWidth = Math.max(0.6, zoom * 0.024);
          ctx.beginPath();
          ctx.moveTo(ex, ey);
          ctx.lineTo(
            ex + nx * side * len * 0.6 + tx * len * (h - 0.5),
            ey + ny * side * len * 0.6 + ty * len * (h - 0.5),
          );
          ctx.stroke();
        }
      }
      ctx.restore();
    }
  }

  drawStoneAvenue(ctx, settlement, sx, sy, zoom, points, style, emblem, { widthAt, seed, fine, apron = false }) {
    if (!points || points.length < 2) return;
    const grand = style.paving === 'grand';
    const lite = style.paving === 'cobbleLite';
    const shoulder = grand ? 'rgba(64, 58, 50, 0.58)' : 'rgba(62, 54, 46, 0.52)';
    const body = grand ? 'rgba(226, 212, 184, 0.97)' : lite ? 'rgba(198, 184, 156, 0.95)' : 'rgba(210, 194, 166, 0.96)';
    const worn = grand ? 'rgba(246, 234, 208, 0.42)' : 'rgba(242, 228, 200, 0.34)';
    this.fillSettlementRibbon(ctx, settlement, sx, sy, zoom, points, (t) => widthAt(t) + 0.14, shoulder, seed + 1.3, 0.025);
    this.fillSettlementRibbon(ctx, settlement, sx, sy, zoom, points, widthAt, body, seed + 2.7, 0.02);
    this.fillSettlementRibbon(ctx, settlement, sx, sy, zoom, points, (t) => widthAt(t) * 0.52, worn, seed + 3.9, 0.018);
    this.strokeSettlementOffsetLine(ctx, settlement, sx, sy, zoom, points, -0.44, widthAt, seed + 5.1, 'rgba(248, 238, 214, 0.5)', Math.max(0.6, zoom * 0.035));
    this.strokeSettlementOffsetLine(ctx, settlement, sx, sy, zoom, points, 0.44, widthAt, seed + 6.3, 'rgba(40, 36, 30, 0.32)', Math.max(0.6, zoom * 0.035));
    ctx.save();
    this.settlementRibbonPath(ctx, settlement, sx, sy, zoom, points, widthAt, seed + 2.7, 0.02);
    ctx.clip();
    if (fine) {
      const n = points.length;
      const cum = [0];
      for (let i = 1; i < n; i += 1) {
        cum[i] = cum[i - 1] + Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y);
      }
      const total = cum[n - 1] || 1;
      const mapX = (x) => sx + (x - settlement.x) * zoom;
      const mapY = (y) => sy + (y - settlement.y) * zoom;
      const jointStep = apron ? 0.2 : 0.24;
      let nextAt = jointStep * 0.5;
      ctx.strokeStyle = 'rgba(86, 74, 58, 0.34)';
      ctx.lineWidth = Math.max(0.55, zoom * 0.026);
      for (let i = 1; i < n; i += 1) {
        while (cum[i] >= nextAt && nextAt < total) {
          const span = Math.max(1e-6, cum[i] - cum[i - 1]);
          const t = (nextAt - cum[i - 1]) / span;
          const cx = points[i - 1].x + (points[i].x - points[i - 1].x) * t;
          const cy = points[i - 1].y + (points[i].y - points[i - 1].y) * t;
          let tx = points[i].x - points[i - 1].x;
          let ty = points[i].y - points[i - 1].y;
          const l = Math.hypot(tx, ty) || 1;
          tx /= l;
          ty /= l;
          const nx = -ty;
          const ny = tx;
          const w = widthAt(nextAt / total) * 0.52;
          ctx.beginPath();
          ctx.moveTo(mapX(cx + nx * w), mapY(cy + ny * w));
          ctx.lineTo(mapX(cx - nx * w), mapY(cy - ny * w));
          ctx.stroke();
          nextAt += jointStep;
        }
      }
      ctx.strokeStyle = 'rgba(86, 74, 58, 0.26)';
      ctx.lineWidth = Math.max(0.5, zoom * 0.022);
      for (const off of [-0.2, 0.2]) {
        this.strokeSettlementOffsetLine(ctx, settlement, sx, sy, zoom, points, off, widthAt, seed + 8.3, 'rgba(86, 74, 58, 0.26)', Math.max(0.5, zoom * 0.022));
      }
    }
    if (style.capital) {
      this.strokeSettlementOffsetLine(
        ctx, settlement, sx, sy, zoom, points, 0, widthAt, seed + 9.1,
        fine ? 'rgba(242, 208, 118, 0.86)' : 'rgba(242, 208, 118, 0.9)',
        Math.max(0.75, zoom * 0.05), [zoom * 0.36, zoom * 0.26], seed * 0.2,
      );
    }
    ctx.restore();
    void emblem;
  }

  drawStoneApproach(ctx, settlement, sx, sy, zoom, points, style, emblem, { seed, fine }) {
    if (!points || points.length < 2) return;
    const near = [];
    const far = [];
    const splitDist = 0.52;
    let acc = 0;
    let splitDone = false;
    near.push(points[0]);
    for (let i = 1; i < points.length; i += 1) {
      const a = points[i - 1];
      const b = points[i];
      const d = Math.hypot(b.x - a.x, b.y - a.y);
      if (!splitDone && acc + d >= splitDist) {
        const t = (splitDist - acc) / Math.max(1e-6, d);
        const mid = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
        near.push(mid);
        far.push(mid, b);
        splitDone = true;
      } else if (!splitDone) {
        near.push(b);
      } else {
        far.push(b);
      }
      acc += d;
    }
    const mapX = (x) => sx + (x - settlement.x) * zoom;
    const mapY = (y) => sy + (y - settlement.y) * zoom;
    if (near.length >= 2) {
      this.drawStoneAvenue(ctx, settlement, sx, sy, zoom, near, style, emblem, {
        widthAt: (t) => 0.6 - 0.08 * t, seed: seed + 1.1, fine, apron: true,
      });
      const last = near[near.length - 1];
      const prev = near[near.length - 2];
      let tx = last.x - prev.x;
      let ty = last.y - prev.y;
      const l = Math.hypot(tx, ty) || 1;
      tx /= l;
      ty /= l;
      const nx = -ty;
      const ny = tx;
      const w = 0.26;
      ctx.strokeStyle = 'rgba(74, 64, 52, 0.55)';
      ctx.lineWidth = Math.max(0.8, zoom * 0.045);
      ctx.beginPath();
      ctx.moveTo(mapX(last.x + nx * w), mapY(last.y + ny * w));
      ctx.lineTo(mapX(last.x - nx * w), mapY(last.y - ny * w));
      ctx.stroke();
      ctx.strokeStyle = 'rgba(248, 238, 214, 0.5)';
      ctx.lineWidth = Math.max(0.5, zoom * 0.022);
      ctx.beginPath();
      ctx.moveTo(mapX(last.x + nx * w - tx * 0.04), mapY(last.y + ny * w - ty * 0.04));
      ctx.lineTo(mapX(last.x - nx * w - tx * 0.04), mapY(last.y - ny * w - ty * 0.04));
      ctx.stroke();
    }
    if (far.length >= 2) {
      this.drawEarthPath(ctx, settlement, sx, sy, zoom, far, {
        widthAt: (t) => 0.5 + (0.34 - 0.5) * t,
        seed: seed + 7.3, fine, edgeTufts: true, fadeTail: true,
      });
    }
  }

  drawEarthYard(ctx, settlement, sx, sy, zoom, style, poly, seed, fine) {
    const R = style.plaza * zoom;
    const cx = sx;
    const cy = sy;
    const makeLoop = (scale, count, wobble, phase) => {
      const pts = [];
      for (let i = 0; i < count; i += 1) {
        const a = (i / count) * Math.PI * 2;
        const r = R * scale * (1
          + Math.sin(a * 3 + seed * 0.7 + phase) * wobble
          + Math.sin(a * 5 - seed * 0.4 + phase * 1.7) * wobble * 0.55);
        pts.push({ x: cx + Math.cos(a) * r, y: cy + Math.sin(a) * r * 0.92 });
      }
      return pts;
    };
    const outer = makeLoop(1.16, 36, 0.06, 0.4);
    const inner = makeLoop(0.68, 28, 0.05, 1.1);
    const fillPoly = (pts) => {
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      for (let i = 1; i < pts.length; i += 1) ctx.lineTo(pts[i].x, pts[i].y);
      ctx.closePath();
    };
    const grad = ctx.createRadialGradient(cx - R * 0.18, cy - R * 0.22, R * 0.06, cx, cy, R * 1.32);
    grad.addColorStop(0, 'rgba(228, 198, 150, 0.86)');
    grad.addColorStop(0.5, 'rgba(204, 170, 124, 0.74)');
    grad.addColorStop(0.78, 'rgba(170, 138, 96, 0.46)');
    grad.addColorStop(0.92, 'rgba(120, 108, 72, 0.18)');
    grad.addColorStop(1, 'rgba(120, 108, 72, 0)');
    fillPoly(outer);
    ctx.fillStyle = grad;
    ctx.fill();
    fillPoly(inner);
    ctx.fillStyle = 'rgba(232, 204, 158, 0.26)';
    ctx.fill();
    ctx.save();
    fillPoly(outer);
    ctx.clip();
    const shade = ctx.createRadialGradient(cx + R * 0.3, cy + R * 0.32, R * 0.1, cx + R * 0.25, cy + R * 0.25, R * 1.05);
    shade.addColorStop(0, 'rgba(78, 58, 38, 0.16)');
    shade.addColorStop(0.55, 'rgba(78, 58, 38, 0.06)');
    shade.addColorStop(1, 'rgba(78, 58, 38, 0)');
    ctx.fillStyle = shade;
    ctx.fillRect(cx - R * 1.4, cy - R * 1.4, R * 2.8, R * 2.8);
    if (fine) {
      ctx.strokeStyle = 'rgba(104, 78, 52, 0.26)';
      ctx.lineWidth = Math.max(0.8, zoom * 0.032);
      ctx.lineCap = 'round';
      for (const [rr, a0, a1] of [[0.5, 0.35, 1.15], [0.58, 3.35, 4.15]]) {
        ctx.beginPath();
        ctx.ellipse(cx, cy, R * rr, R * rr * 0.9, 0, a0, a1);
        ctx.stroke();
      }
    }
    ctx.restore();
    const count = fine ? 16 : 8;
    for (let i = 0; i < count; i += 1) {
      const a = hash2(seed + i * 13.1, i * 7.7, 191) * Math.PI * 2;
      const rr = Math.sqrt(hash2(i * 11.3, seed + i * 5.9, 193)) * 0.78;
      const px = cx + Math.cos(a) * R * rr;
      const py = cy + Math.sin(a) * R * rr * 0.92;
      const h = hash2(seed + i * 3.1, i * 9.7, 197);
      if (h > 0.45) {
        ctx.fillStyle = h > 0.75 ? 'rgba(104, 78, 52, 0.32)' : 'rgba(234, 208, 160, 0.34)';
        ctx.beginPath();
        ctx.ellipse(px, py, Math.max(0.6, zoom * (0.014 + h * 0.018)), Math.max(0.4, zoom * 0.01), h * 3, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.strokeStyle = 'rgba(228, 198, 146, 0.32)';
        ctx.lineWidth = Math.max(0.5, zoom * 0.02);
        ctx.beginPath();
        ctx.moveTo(px, py);
        ctx.lineTo(px + zoom * (0.05 + h * 0.05), py - zoom * 0.025);
        ctx.stroke();
      }
    }
    ctx.save();
    ctx.lineCap = 'round';
    const step = fine ? 1 : 2;
    for (let i = 0; i < poly.length; i += step) {
      const p = outer[i];
      const q = outer[(i + 1) % outer.length];
      const mx = (p.x + q.x) / 2;
      const my = (p.y + q.y) / 2;
      const ox = mx - cx;
      const oy = my - cy;
      const ol = Math.hypot(ox, oy) || 1;
      const ux = ox / ol;
      const uy = oy / ol;
      const h = hash2(seed + i * 7.3, i * 3.1, 199);
      if (h < 0.22) continue;
      const len = zoom * (0.08 + h * 0.07);
      ctx.strokeStyle = i % 2 ? 'rgba(78, 110, 62, 0.5)' : 'rgba(134, 156, 84, 0.42)';
      ctx.lineWidth = Math.max(0.6, zoom * 0.024);
      ctx.beginPath();
      ctx.moveTo(mx, my);
      ctx.lineTo(mx + ux * len * 0.7 - uy * len * 0.3 * (h - 0.5), my + uy * len * 0.7 + ux * len * 0.3 * (h - 0.5));
      ctx.stroke();
      if (fine && h > 0.55) {
        ctx.beginPath();
        ctx.moveTo(mx + ux * len * 0.2, my + uy * len * 0.2);
        ctx.lineTo(mx + ux * len * 0.8 - ux * len * 0.3, my + uy * len * 0.8 + uy * len * 0.1);
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  drawStonePlaza(ctx, settlement, sx, sy, zoom, style, poly, emblem, seed, fine, R) {
    const grand = style.paving === 'grand';
    const cobble = style.paving === 'cobble';
    const lite = style.paving === 'cobbleLite';
    const pathPoly = () => {
      ctx.beginPath();
      ctx.moveTo(poly[0].x, poly[0].y);
      for (let i = 1; i < poly.length; i += 1) ctx.lineTo(poly[i].x, poly[i].y);
      ctx.closePath();
    };
    ctx.save();
    ctx.lineJoin = 'round';
    ctx.strokeStyle = 'rgba(106, 90, 62, 0.24)';
    ctx.lineWidth = Math.max(2, zoom * 0.34);
    pathPoly();
    ctx.stroke();
    ctx.strokeStyle = 'rgba(82, 70, 48, 0.2)';
    ctx.lineWidth = Math.max(1.2, zoom * 0.18);
    pathPoly();
    ctx.stroke();
    ctx.restore();
    const g = ctx.createRadialGradient(sx - R * 0.3, sy - R * 0.34, R * 0.06, sx, sy, R * 1.04);
    if (grand) {
      g.addColorStop(0, 'rgba(240, 228, 200, 0.98)');
      g.addColorStop(0.56, 'rgba(214, 198, 168, 0.96)');
      g.addColorStop(0.86, 'rgba(168, 152, 128, 0.94)');
      g.addColorStop(1, 'rgba(116, 102, 84, 0.92)');
    } else if (cobble) {
      g.addColorStop(0, 'rgba(218, 204, 176, 0.97)');
      g.addColorStop(0.58, 'rgba(188, 172, 146, 0.94)');
      g.addColorStop(0.86, 'rgba(136, 124, 106, 0.92)');
      g.addColorStop(1, 'rgba(94, 84, 72, 0.9)');
    } else {
      g.addColorStop(0, 'rgba(208, 194, 166, 0.94)');
      g.addColorStop(0.6, 'rgba(172, 158, 134, 0.9)');
      g.addColorStop(0.88, 'rgba(124, 112, 96, 0.86)');
      g.addColorStop(1, 'rgba(96, 84, 70, 0.84)');
    }
    pathPoly();
    ctx.fillStyle = g;
    ctx.fill();
    pathPoly();
    ctx.strokeStyle = 'rgba(46, 40, 34, 0.62)';
    ctx.lineWidth = Math.max(1, zoom * 0.1);
    ctx.stroke();
    ctx.save();
    pathPoly();
    ctx.clip();
    ctx.strokeStyle = 'rgba(255, 244, 216, 0.32)';
    ctx.lineWidth = Math.max(1, zoom * 0.06);
    ctx.beginPath();
    ctx.ellipse(sx, sy, R * 0.94, R * 0.9, 0, Math.PI * 0.98, Math.PI * 1.72);
    ctx.stroke();
    const rings = fine
      ? (grand
        ? [{ r0: 0.18, r1: 0.44, n: 10 }, { r0: 0.44, r1: 0.66, n: 14 }, { r0: 0.66, r1: 0.86, n: 18 }]
        : cobble
          ? [{ r0: 0.2, r1: 0.46, n: 9 }, { r0: 0.46, r1: 0.68, n: 12 }, { r0: 0.68, r1: 0.86, n: 16 }]
          : [{ r0: 0.26, r1: 0.55, n: 8 }, { r0: 0.55, r1: 0.82, n: 12 }])
      : (grand || cobble
        ? [{ r0: 0.22, r1: 0.58, n: 8 }, { r0: 0.58, r1: 0.88, n: 12 }]
        : [{ r0: 0.3, r1: 0.86, n: 8 }]);
    const baseTone = grand ? [236, 224, 198] : cobble ? [214, 200, 174] : [204, 190, 164];
    for (let ring = 0; ring < rings.length; ring += 1) {
      const { r0, r1, n } = rings[ring];
      const offset = (ring % 2) * (Math.PI / n) + (style.seed % 5) * 0.05;
      for (let k = 0; k < n; k += 1) {
        const a0 = offset + (k / n) * Math.PI * 2;
        const a1 = offset + ((k + 1) / n) * Math.PI * 2;
        const p1 = { x: sx + Math.cos(a0) * r0 * R, y: sy + Math.sin(a0) * r0 * R * 0.94 };
        const p2 = { x: sx + Math.cos(a1) * r0 * R, y: sy + Math.sin(a1) * r0 * R * 0.94 };
        const p3 = { x: sx + Math.cos(a1) * r1 * R, y: sy + Math.sin(a1) * r1 * R * 0.94 };
        const p4 = { x: sx + Math.cos(a0) * r1 * R, y: sy + Math.sin(a0) * r1 * R * 0.94 };
        const tone = (hash2(seed + ring * 23.1 + k * 7.3, k * 11.7 + ring * 5.9, 211) - 0.5) * (fine ? 16 : 20);
        ctx.beginPath();
        ctx.moveTo(p1.x, p1.y);
        ctx.lineTo(p2.x, p2.y);
        ctx.lineTo(p3.x, p3.y);
        ctx.lineTo(p4.x, p4.y);
        ctx.closePath();
        ctx.fillStyle = `rgba(${Math.round(baseTone[0] + tone)},${Math.round(baseTone[1] + tone)},${Math.round(baseTone[2] + tone)},${fine ? 0.3 : 0.34})`;
        ctx.fill();
        if (fine) {
          ctx.strokeStyle = 'rgba(82, 72, 58, 0.3)';
          ctx.lineWidth = Math.max(0.5, zoom * 0.024);
          ctx.stroke();
        }
      }
    }
    const ringRadii = rings.map((ring) => ring.r1);
    for (let i = 0; i < ringRadii.length; i += 1) {
      const rr = ringRadii[i] * R;
      ctx.strokeStyle = 'rgba(80, 70, 58, 0.4)';
      ctx.lineWidth = Math.max(0.7, zoom * 0.045);
      ctx.beginPath();
      ctx.ellipse(sx, sy, rr, rr * 0.94, 0, 0, Math.PI * 2);
      ctx.stroke();
      if (fine || i === ringRadii.length - 1) {
        ctx.strokeStyle = 'rgba(250, 240, 216, 0.3)';
        ctx.lineWidth = Math.max(0.6, zoom * 0.03);
        ctx.beginPath();
        ctx.ellipse(sx - zoom * 0.035, sy - zoom * 0.04, rr, rr * 0.94, 0, Math.PI * 1.02, Math.PI * 1.65);
        ctx.stroke();
      }
    }
    if (grand) {
      ctx.fillStyle = 'rgba(246, 234, 206, 0.52)';
      ctx.beginPath();
      ctx.ellipse(sx, sy, R * 0.34, R * 0.32, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(170, 138, 74, 0.72)';
      ctx.lineWidth = Math.max(1, zoom * 0.06);
      ctx.stroke();
    } else if (fine) {
      ctx.strokeStyle = 'rgba(250, 240, 216, 0.32)';
      ctx.lineWidth = Math.max(0.7, zoom * 0.035);
      ctx.beginPath();
      ctx.ellipse(sx, sy, R * 0.2, R * 0.19, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
    const spokes = fine ? (grand ? 14 : cobble ? 10 : 8) : (grand || cobble ? 8 : 6);
    for (let k = 0; k < spokes; k += 1) {
      const a = (k / spokes) * Math.PI * 2 + (style.seed % 5) * 0.07;
      ctx.strokeStyle = k % 2 === 0 ? 'rgba(80, 70, 58, 0.32)' : 'rgba(250, 240, 216, 0.18)';
      ctx.lineWidth = Math.max(0.7, zoom * 0.04);
      ctx.beginPath();
      ctx.moveTo(sx + Math.cos(a) * R * 0.2, sy + Math.sin(a) * R * 0.19);
      ctx.lineTo(sx + Math.cos(a) * R * 0.95, sy + Math.sin(a) * R * 0.9);
      ctx.stroke();
    }
    ctx.restore();
    if (style.gold) {
      ctx.strokeStyle = 'rgba(240, 206, 116, 0.94)';
      ctx.lineWidth = Math.max(1, zoom * 0.14);
      ctx.beginPath();
      ctx.ellipse(sx, sy, R * 0.76, R * 0.72, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(255, 246, 200, 0.62)';
      ctx.lineWidth = Math.max(0.7, zoom * 0.04);
      ctx.beginPath();
      ctx.ellipse(sx - zoom * 0.04, sy - zoom * 0.04, R * 0.76, R * 0.72, 0, Math.PI * 1.04, Math.PI * 1.62);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(120, 96, 48, 0.5)';
      ctx.lineWidth = Math.max(0.7, zoom * 0.04);
      ctx.beginPath();
      ctx.ellipse(sx, sy, R * 0.64, R * 0.6, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
    void emblem;
  }

  drawGatePassages(ctx, settlement, style, layout, emblem, sx, sy, zoom, seed, fine) {
    const grand = style.paving === 'grand';
    const mapX = (x) => sx + (x - settlement.x) * zoom;
    const mapY = (y) => sy + (y - settlement.y) * zoom;
    const fillQuad = (pts, fill) => {
      ctx.beginPath();
      ctx.moveTo(mapX(pts[0].x), mapY(pts[0].y));
      for (let i = 1; i < pts.length; i += 1) ctx.lineTo(mapX(pts[i].x), mapY(pts[i].y));
      ctx.closePath();
      ctx.fillStyle = fill;
      ctx.fill();
    };
    for (const g of layout.gates) {
      const Rg = wallRadiusAt(settlement, style, g);
      const dx = Math.cos(g);
      const dy = Math.sin(g);
      const tx = -dy;
      const ty = dx;
      const rIn = Rg - 0.34;
      const rOut = Rg + 0.34;
      const pw = 0.33;
      const P = (r, t) => ({ x: settlement.x + dx * r + tx * t, y: settlement.y + dy * r + ty * t });
      const quad = (r0, r1, half) => [P(r0, -half), P(r1, -half), P(r1, half), P(r0, half)];
      const floor = quad(rIn, rOut, pw);
      fillQuad(floor, grand ? 'rgba(204, 190, 164, 0.97)' : 'rgba(194, 180, 154, 0.96)');
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(mapX(floor[0].x), mapY(floor[0].y));
      for (let i = 1; i < floor.length; i += 1) ctx.lineTo(mapX(floor[i].x), mapY(floor[i].y));
      ctx.closePath();
      ctx.clip();
      const seSide = (tx * 0.7 + ty * 0.7) >= 0 ? 1 : -1;
      fillQuad([P(rIn, seSide * pw), P(rOut, seSide * pw), P(rOut, seSide * pw * 0.2), P(rIn, seSide * pw * 0.2)], 'rgba(28, 30, 36, 0.34)');
      ctx.strokeStyle = 'rgba(86, 74, 58, 0.36)';
      ctx.lineWidth = Math.max(0.6, zoom * 0.028);
      for (const rr of [Rg - 0.14, Rg + 0.14]) {
        const a = P(rr, -pw);
        const b = P(rr, pw);
        ctx.beginPath();
        ctx.moveTo(mapX(a.x), mapY(a.y));
        ctx.lineTo(mapX(b.x), mapY(b.y));
        ctx.stroke();
      }
      ctx.restore();
      for (const side of [-1, 1]) {
        const a = P(rIn, side * pw);
        const b = P(rOut, side * pw);
        ctx.strokeStyle = 'rgba(54, 52, 48, 0.8)';
        ctx.lineWidth = Math.max(1.1, zoom * 0.055);
        ctx.beginPath();
        ctx.moveTo(mapX(a.x), mapY(a.y));
        ctx.lineTo(mapX(b.x), mapY(b.y));
        ctx.stroke();
        const ia = P(rIn, side * (pw - 0.035));
        const ib = P(rOut, side * (pw - 0.035));
        ctx.strokeStyle = 'rgba(232, 222, 198, 0.4)';
        ctx.lineWidth = Math.max(0.5, zoom * 0.022);
        ctx.beginPath();
        ctx.moveTo(mapX(ia.x), mapY(ia.y));
        ctx.lineTo(mapX(ib.x), mapY(ib.y));
        ctx.stroke();
      }
      for (const [r0, r1, alpha] of [[rIn - 0.03, rIn + 0.07, 0.95], [rOut - 0.07, rOut + 0.03, 0.98]]) {
        const slab = quad(r0, r1, pw + 0.025);
        fillQuad(slab, `rgba(240, 228, 202, ${alpha})`);
        const e0 = P(r1, -(pw + 0.025));
        const e1 = P(r1, pw + 0.025);
        ctx.strokeStyle = 'rgba(58, 52, 44, 0.6)';
        ctx.lineWidth = Math.max(0.8, zoom * 0.035);
        ctx.beginPath();
        ctx.moveTo(mapX(e0.x), mapY(e0.y));
        ctx.lineTo(mapX(e1.x), mapY(e1.y));
        ctx.stroke();
        const j0 = P(r0, 0);
        const j1 = P(r1, 0);
        ctx.strokeStyle = 'rgba(104, 92, 74, 0.4)';
        ctx.lineWidth = Math.max(0.5, zoom * 0.022);
        ctx.beginPath();
        ctx.moveTo(mapX(j0.x), mapY(j0.y));
        ctx.lineTo(mapX(j1.x), mapY(j1.y));
        ctx.stroke();
        if (style.gold) {
          const g0 = P(r1 - 0.02, -(pw + 0.025));
          const g1 = P(r1 - 0.02, pw + 0.025);
          ctx.strokeStyle = 'rgba(242, 206, 114, 0.78)';
          ctx.lineWidth = Math.max(0.55, zoom * 0.022);
          ctx.beginPath();
          ctx.moveTo(mapX(g0.x), mapY(g0.y));
          ctx.lineTo(mapX(g1.x), mapY(g1.y));
          ctx.stroke();
        }
      }
    }
    void emblem; void seed; void fine;
  }

  drawTimberGateThresholds(ctx, settlement, style, layout, sx, sy, zoom, fine) {
    const mapX = (x) => sx + (x - settlement.x) * zoom;
    const mapY = (y) => sy + (y - settlement.y) * zoom;
    for (const g of layout.gates) {
      const Rg = wallRadiusAt(settlement, style, g);
      const dx = Math.cos(g);
      const dy = Math.sin(g);
      const tx = -dy;
      const ty = dx;
      const P = (r, t) => ({ x: settlement.x + dx * r + tx * t, y: settlement.y + dy * r + ty * t });
      const pts = [P(Rg - 0.05, -0.3), P(Rg + 0.05, -0.3), P(Rg + 0.05, 0.3), P(Rg - 0.05, 0.3)];
      ctx.beginPath();
      ctx.moveTo(mapX(pts[0].x), mapY(pts[0].y));
      for (let i = 1; i < pts.length; i += 1) ctx.lineTo(mapX(pts[i].x), mapY(pts[i].y));
      ctx.closePath();
      ctx.fillStyle = style.wall === 2 ? 'rgba(92, 68, 44, 0.5)' : 'rgba(116, 86, 56, 0.42)';
      ctx.fill();
      if (fine) {
        ctx.strokeStyle = 'rgba(64, 46, 30, 0.42)';
        ctx.lineWidth = Math.max(0.6, zoom * 0.024);
        ctx.beginPath();
        ctx.moveTo(mapX(pts[1].x), mapY(pts[1].y));
        ctx.lineTo(mapX(pts[2].x), mapY(pts[2].y));
        ctx.stroke();
      }
    }
  }

  drawSettlementWalls(ctx, settlement, style, layout, emblem, sx, sy, zoom, seed, fine) {
    const material = wallMaterial(style);
    if (material === 'none' || !layout.arcs.length) return;
    const map = (p) => ({ x: sx + (p.x - settlement.x) * zoom, y: sy + (p.y - settlement.y) * zoom });
    for (const arc of layout.arcs) {
      const pts = arc.points.map(map);
      if (pts.length < 2) continue;
      const trace = (dx, dy) => {
        ctx.beginPath();
        ctx.moveTo(pts[0].x + dx, pts[0].y + dy);
        for (let i = 1; i < pts.length; i += 1) ctx.lineTo(pts[i].x + dx, pts[i].y + dy);
      };
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      if (material === 'fence') {
        trace(zoom * 0.09, zoom * 0.07);
        ctx.strokeStyle = 'rgba(22, 20, 16, 0.32)';
        ctx.lineWidth = Math.max(1.2, zoom * 0.14);
        ctx.stroke();
        trace(0, 0);
        ctx.strokeStyle = '#785431';
        ctx.lineWidth = Math.max(1.1, zoom * 0.09);
        ctx.stroke();
        trace(-zoom * 0.02, -zoom * 0.024);
        ctx.strokeStyle = '#cfa068';
        ctx.lineWidth = Math.max(0.7, zoom * 0.04);
        ctx.stroke();
        for (let i = 0; i < pts.length; i += 3) {
          const p = pts[i];
          const pw = Math.max(1.1, zoom * 0.09);
          const ph = Math.max(2, zoom * 0.27);
          ctx.fillStyle = 'rgba(28, 22, 16, 0.5)';
          ctx.fillRect(p.x - pw * 0.5 + pw * 0.4, p.y - ph + ph * 0.18, pw, ph);
          ctx.fillStyle = '#7a5532';
          ctx.fillRect(p.x - pw / 2, p.y - ph, pw, ph);
          ctx.fillStyle = '#cda06a';
          ctx.fillRect(p.x - pw / 2, p.y - ph, pw * 0.42, ph);
          ctx.fillStyle = '#5e4126';
          ctx.beginPath();
          ctx.moveTo(p.x - pw * 0.7, p.y - ph);
          ctx.lineTo(p.x, p.y - ph - pw * 0.9);
          ctx.lineTo(p.x + pw * 0.7, p.y - ph);
          ctx.closePath();
          ctx.fill();
        }
      } else if (material === 'palisade') {
        trace(zoom * 0.14, zoom * 0.105);
        ctx.strokeStyle = 'rgba(20, 18, 14, 0.4)';
        ctx.lineWidth = Math.max(1.8, zoom * 0.2);
        ctx.stroke();
        trace(0, 0);
        ctx.strokeStyle = '#5f4329';
        ctx.lineWidth = Math.max(1.4, zoom * 0.17);
        ctx.stroke();
        trace(-zoom * 0.008, -zoom * 0.012);
        ctx.strokeStyle = '#916640';
        ctx.lineWidth = Math.max(1.1, zoom * 0.13);
        ctx.stroke();
        trace(-zoom * 0.036, -zoom * 0.042);
        ctx.strokeStyle = '#c8945e';
        ctx.lineWidth = Math.max(0.9, zoom * 0.055);
        ctx.stroke();
        if (fine) {
          ctx.strokeStyle = 'rgba(56, 38, 24, 0.58)';
          ctx.lineWidth = Math.max(0.7, zoom * 0.036);
          for (let i = 0; i < pts.length; i += 2) {
            const a = pts[i];
            const b = pts[Math.min(pts.length - 1, i + 1)];
            const nx = -(b.y - a.y);
            const ny = b.x - a.x;
            const len = Math.hypot(nx, ny) || 1;
            ctx.beginPath();
            ctx.moveTo(a.x - (nx / len) * zoom * 0.105, a.y - (ny / len) * zoom * 0.105);
            ctx.lineTo(a.x + (nx / len) * zoom * 0.105, a.y + (ny / len) * zoom * 0.105);
            ctx.stroke();
          }
        }
        for (let i = 1; i < pts.length; i += 3) {
          const p = pts[i];
          const rx = p.x - sx;
          const ry = p.y - sy;
          const rl = Math.hypot(rx, ry) || 1;
          const ux = rx / rl;
          const uy = ry / rl;
          ctx.fillStyle = '#a97b4b';
          ctx.beginPath();
          ctx.moveTo(p.x + ux * zoom * 0.05 - uy * zoom * 0.085, p.y + uy * zoom * 0.05 + ux * zoom * 0.085);
          ctx.lineTo(p.x + ux * zoom * 0.17, p.y + uy * zoom * 0.17);
          ctx.lineTo(p.x + ux * zoom * 0.05 + uy * zoom * 0.085, p.y + uy * zoom * 0.05 - ux * zoom * 0.085);
          ctx.closePath();
          ctx.fill();
        }
      } else {
        const scaleW = material === 'grandStone' ? 1.18 : style.wall >= 4 ? 1.06 : 1;
        const baseW = zoom * 0.3 * scaleW;
        trace(zoom * 0.2, zoom * 0.15);
        ctx.strokeStyle = 'rgba(18, 22, 24, 0.42)';
        ctx.lineWidth = baseW * 1.14;
        ctx.stroke();
        trace(0, 0);
        ctx.strokeStyle = 'rgba(36, 38, 38, 0.72)';
        ctx.lineWidth = baseW * 1.2;
        ctx.stroke();
        trace(0, 0);
        ctx.strokeStyle = material === 'grandStone' ? '#7f7a70' : '#726e65';
        ctx.lineWidth = baseW;
        ctx.stroke();
        trace(-zoom * 0.045, -zoom * 0.055);
        ctx.strokeStyle = material === 'grandStone' ? '#b6ab95' : '#a49c88';
        ctx.lineWidth = baseW * 0.64;
        ctx.stroke();
        trace(-zoom * 0.08, -zoom * 0.095);
        ctx.strokeStyle = 'rgba(246, 236, 212, 0.64)';
        ctx.lineWidth = Math.max(1, baseW * 0.2);
        ctx.stroke();
        if (style.gold) {
          trace(-zoom * 0.08, -zoom * 0.095);
          ctx.strokeStyle = 'rgba(242, 206, 114, 0.95)';
          ctx.lineWidth = Math.max(1, baseW * 0.25);
          ctx.setLineDash([zoom * (fine ? 0.3 : 0.44), zoom * (fine ? 0.24 : 0.32)]);
          ctx.stroke();
          ctx.setLineDash([]);
        }
        if (style.wall >= 3) {
          const step = fine ? 2 : 3;
          const cw = zoom * (fine ? 0.14 : 0.18);
          const ch = zoom * (fine ? 0.1 : 0.12);
          for (let i = 0; i < pts.length; i += step) {
            const p = pts[i];
            const my = p.y - baseW * 0.62 - ch * 0.42;
            ctx.fillStyle = 'rgba(38, 38, 34, 0.5)';
            ctx.fillRect(p.x - cw / 2 - zoom * 0.012, my + ch * 0.3, cw + zoom * 0.024, ch * 0.52);
            ctx.fillStyle = material === 'grandStone' ? 'rgba(218, 208, 188, 0.92)' : 'rgba(204, 196, 176, 0.88)';
            ctx.fillRect(p.x - cw / 2, my, cw, ch * 0.76);
            ctx.fillStyle = 'rgba(92, 86, 76, 0.45)';
            ctx.fillRect(p.x - cw / 2, my + ch * 0.56, cw, ch * 0.2);
          }
        }
        if (fine) {
          ctx.strokeStyle = 'rgba(76, 72, 64, 0.36)';
          ctx.lineWidth = Math.max(0.7, zoom * 0.03);
          for (let i = 1; i < pts.length; i += 3) {
            const p = pts[i];
            ctx.beginPath();
            ctx.moveTo(p.x, p.y - baseW * 0.3);
            ctx.lineTo(p.x, p.y + baseW * 0.42);
            ctx.stroke();
          }
        }
      }
    }
    if ((material === 'stone' || material === 'grandStone') && layout.gates.length) {
      const scaleW = material === 'grandStone' ? 1.18 : style.wall >= 4 ? 1.06 : 1;
      const baseW = zoom * 0.3 * scaleW;
      for (const arc of layout.arcs) {
        for (const end of [arc.points[0], arc.points[arc.points.length - 1]]) {
          if (!end) continue;
          const nearGate = layout.gates.some((g) => Math.abs(Math.atan2(Math.sin(g - end.angle), Math.cos(g - end.angle))) < 0.62);
          if (!nearGate) continue;
          const p = map(end);
          const rx = end.x - settlement.x;
          const ry = end.y - settlement.y;
          const rl = Math.hypot(rx, ry) || 1;
          const ux = rx / rl;
          const uy = ry / rl;
          const tx = -uy;
          const ty = ux;
          const half = baseW * 0.62;
          const thick = Math.max(1.2, zoom * 0.055);
          const corners = [
            { x: p.x - ux * half - tx * thick, y: p.y - uy * half - ty * thick },
            { x: p.x + ux * half - tx * thick, y: p.y + uy * half - ty * thick },
            { x: p.x + ux * half + tx * thick, y: p.y + uy * half + ty * thick },
            { x: p.x - ux * half + tx * thick, y: p.y - uy * half + ty * thick },
          ];
          ctx.fillStyle = 'rgba(18, 22, 24, 0.3)';
          ctx.beginPath();
          ctx.moveTo(corners[0].x + zoom * 0.05, corners[0].y + zoom * 0.04);
          for (let i = 1; i < corners.length; i += 1) ctx.lineTo(corners[i].x + zoom * 0.05, corners[i].y + zoom * 0.04);
          ctx.closePath();
          ctx.fill();
          ctx.fillStyle = '#68645b';
          ctx.beginPath();
          ctx.moveTo(corners[0].x, corners[0].y);
          for (let i = 1; i < corners.length; i += 1) ctx.lineTo(corners[i].x, corners[i].y);
          ctx.closePath();
          ctx.fill();
          ctx.strokeStyle = 'rgba(34, 34, 32, 0.66)';
          ctx.lineWidth = Math.max(0.7, zoom * 0.03);
          ctx.stroke();
          ctx.strokeStyle = 'rgba(232, 222, 198, 0.55)';
          ctx.lineWidth = Math.max(0.55, zoom * 0.026);
          ctx.beginPath();
          ctx.moveTo(corners[0].x, corners[0].y);
          ctx.lineTo(corners[1].x, corners[1].y);
          ctx.stroke();
        }
      }
    }
    void emblem; void seed;
  }

  drawSettlementTowerBase(ctx, tower, settlement, style, emblem, sx, sy, zoom, seed, fine) {
    const tx = sx + (tower.x - settlement.x) * zoom;
    const ty = sy + (tower.y - settlement.y) * zoom;
    const m = towerMetrics(style, tower);
    const r = m.radius * zoom;
    ctx.save();
    ctx.fillStyle = 'rgba(16, 20, 20, 0.34)';
    ctx.beginPath();
    ctx.ellipse(tx + r * 0.95, ty + r * 0.27, r * 1.55, r * 0.62, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(16, 20, 20, 0.17)';
    ctx.beginPath();
    ctx.ellipse(tx + r * 0.45, ty + r * 0.12, r * 1.22, r * 0.48, 0, 0, Math.PI * 2);
    ctx.fill();
    if (!m.stone) {
      ctx.fillStyle = 'rgba(70, 52, 34, 0.55)';
      ctx.beginPath();
      ctx.ellipse(tx, ty, r * 0.95, r * 0.42, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(150, 112, 72, 0.95)';
      ctx.fillRect(tx - r * 0.62, ty - r * 0.28, r * 1.24, r * 0.22);
      ctx.fillStyle = 'rgba(204, 162, 108, 0.85)';
      ctx.fillRect(tx - r * 0.62, ty - r * 0.28, r * 0.5, r * 0.22);
      ctx.restore();
      return;
    }
    const slab = (cx, cy, halfW, ry, depth, topCol, frontCol, strokeAlpha = 0.5) => {
      ctx.fillStyle = frontCol;
      ctx.beginPath();
      ctx.ellipse(cx, cy + depth, halfW, ry, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillRect(cx - halfW, cy, halfW * 2, depth);
      const tg = ctx.createLinearGradient(cx - halfW, cy - ry, cx + halfW, cy + ry);
      tg.addColorStop(0, topCol[0]);
      tg.addColorStop(0.55, topCol[1]);
      tg.addColorStop(1, topCol[2]);
      ctx.fillStyle = tg;
      ctx.beginPath();
      ctx.ellipse(cx, cy, halfW, ry, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = `rgba(38, 36, 32, ${strokeAlpha})`;
      ctx.lineWidth = Math.max(0.7, zoom * 0.03);
      ctx.beginPath();
      ctx.ellipse(cx, cy + depth, halfW, ry, 0, 0.08 * Math.PI, 0.92 * Math.PI);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(248, 238, 214, 0.48)';
      ctx.lineWidth = Math.max(0.55, zoom * 0.022);
      ctx.beginPath();
      ctx.ellipse(cx, cy, halfW * 0.97, ry * 0.97, 0, Math.PI * 1.04, Math.PI * 1.74);
      ctx.stroke();
    };
    slab(tx + r * 0.08, ty + 0.16 * zoom, r * 1.45, r * 0.52, 0.14 * zoom, ['#c4baa4', '#a89f8b', '#827d70'], '#6f6a60', 0.55);
    slab(tx + r * 0.04, ty + 0.02 * zoom, r * 1.2, r * 0.44, 0.12 * zoom, ['#d6ccb6', '#b8ae99', '#928c7e'], '#807a6d', 0.5);
    if (!m.turret) {
      ctx.fillStyle = 'rgba(58, 52, 44, 0.35)';
      ctx.beginPath();
      ctx.ellipse(tx + r * 0.2, ty + r * 0.62, r * 0.55, r * 0.2, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#b9af9a';
      ctx.fillRect(tx - r * 0.18, ty + r * 0.44, r * 0.72, Math.max(1.2, zoom * 0.06));
      ctx.fillStyle = '#d8ceb8';
      ctx.fillRect(tx - r * 0.18, ty + r * 0.36, r * 0.72, Math.max(1.0, zoom * 0.05));
    }
    if (style.gold) {
      ctx.strokeStyle = 'rgba(242, 206, 114, 0.88)';
      ctx.lineWidth = Math.max(0.8, zoom * 0.045);
      ctx.beginPath();
      ctx.ellipse(tx + r * 0.04, ty + 0.02 * zoom, r * 1.2, r * 0.44, 0, 0.12 * Math.PI, 0.88 * Math.PI);
      ctx.stroke();
    }
    ctx.restore();
    void emblem; void seed; void fine;
  }

  drawSettlementTowerBody(ctx, tower, settlement, style, emblem, sx, sy, zoom, seed, fine) {
    const tx = sx + (tower.x - settlement.x) * zoom;
    const ty = sy + (tower.y - settlement.y) * zoom;
    const m = towerMetrics(style, tower);
    const u = zoom;
    const r = m.radius * u;
    const bodyBase = ty - 0.015 * u;
    const yT = bodyBase - m.shaftH * u;
    const sideX = m.sideX * u;
    const sideY = m.sideY * u;
    const bottomHalf = r * 1.02;
    const topHalf = r * 0.9;
    const xL = tx - bottomHalf;
    const xR = tx + bottomHalf;
    const xLT = tx - topHalf;
    const xRT = tx + topHalf;
    const poly = (pts, fill, stroke, lw) => {
      ctx.beginPath();
      ctx.moveTo(pts[0][0], pts[0][1]);
      for (let i = 1; i < pts.length; i += 1) ctx.lineTo(pts[i][0], pts[i][1]);
      ctx.closePath();
      ctx.fillStyle = fill;
      ctx.fill();
      if (stroke) {
        ctx.strokeStyle = stroke;
        ctx.lineWidth = lw;
        ctx.stroke();
      }
    };
    const strokePolyPath = (pts) => {
      ctx.beginPath();
      ctx.moveTo(pts[0][0], pts[0][1]);
      for (let i = 1; i < pts.length; i += 1) ctx.lineTo(pts[i][0], pts[i][1]);
      ctx.closePath();
      ctx.stroke();
    };
    const strokeLine = (a, b, color, lw) => {
      ctx.strokeStyle = color;
      ctx.lineWidth = lw;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
    };
    if (!m.stone) {
      const woodFront = ctx.createLinearGradient(xL, yT, xR, bodyBase);
      woodFront.addColorStop(0, '#c8985f');
      woodFront.addColorStop(0.55, '#9c6f44');
      woodFront.addColorStop(1, '#76502f');
      poly([[xL, bodyBase], [xR, bodyBase], [xRT, yT], [xLT, yT]], woodFront, 'rgba(46, 30, 18, 0.7)', Math.max(0.7, u * 0.03));
      const woodSide = ctx.createLinearGradient(xR, yT, xR + sideX, bodyBase + sideY);
      woodSide.addColorStop(0, '#74512f');
      woodSide.addColorStop(1, '#4c3520');
      poly([[xR, bodyBase], [xR + sideX, bodyBase + sideY], [xRT + sideX, yT + sideY], [xRT, yT]], woodSide, 'rgba(46, 30, 18, 0.7)', Math.max(0.7, u * 0.03));
      if (fine) {
        ctx.strokeStyle = 'rgba(70, 46, 26, 0.5)';
        ctx.lineWidth = Math.max(0.5, u * 0.022);
        ctx.beginPath();
        ctx.moveTo(xL + 2, bodyBase - 2);
        ctx.lineTo(xRT - 2, yT + 2);
        ctx.moveTo(xR - 2, bodyBase - 2);
        ctx.lineTo(xLT + 2, yT + 2);
        ctx.stroke();
      }
      ctx.fillStyle = '#5a3f25';
      ctx.fillRect(xL - r * 0.08, yT + 0.02 * u, (xR - xL) + r * 0.16, 0.07 * u);
      const yTop = yT - m.parapetH * u;
      const ov = m.roofOver * u;
      const A = { x: xLT - ov, y: yTop + ov * 0.32 };
      const B = { x: xRT + ov * 0.35, y: yTop + ov * 0.32 };
      const C = { x: B.x + sideX + ov * 0.45, y: B.y + sideY - ov * 0.05 };
      const P = { x: tx + sideX * 0.42, y: yTop - m.roofH * u };
      poly([[P.x, P.y], [A.x, A.y], [B.x, B.y]], style.gold ? '#c79a54' : '#b98a4c', 'rgba(50, 34, 20, 0.75)', Math.max(0.7, u * 0.032));
      poly([[P.x, P.y], [B.x, B.y], [C.x, C.y]], style.gold ? '#8d6838' : '#7e5a32', 'rgba(50, 34, 20, 0.75)', Math.max(0.7, u * 0.032));
      strokeLine(P, B, 'rgba(240, 214, 166, 0.45)', Math.max(0.6, u * 0.026));
      ctx.fillStyle = style.gold ? '#f2d277' : '#d8bd7e';
      ctx.beginPath();
      ctx.arc(P.x, P.y - m.finial * u * 0.5, Math.max(1, r * 0.16), 0, Math.PI * 2);
      ctx.fill();
      return;
    }
    const frontGrad = ctx.createLinearGradient(xL, yT, xR, bodyBase);
    if (style.gold) {
      frontGrad.addColorStop(0, '#e0d3b5');
      frontGrad.addColorStop(0.45, '#bdb39d');
      frontGrad.addColorStop(1, '#9d9788');
    } else {
      frontGrad.addColorStop(0, '#d7cdb7');
      frontGrad.addColorStop(0.45, '#b3aa96');
      frontGrad.addColorStop(1, '#938d80');
    }
    poly([[xL, bodyBase], [xR, bodyBase], [xRT, yT], [xLT, yT]], frontGrad, null, 0);
    const sideGrad = ctx.createLinearGradient(xR, yT, xR + sideX, bodyBase + sideY);
    sideGrad.addColorStop(0, '#8a8579');
    sideGrad.addColorStop(1, '#5f615c');
    poly([[xR, bodyBase], [xR + sideX, bodyBase + sideY], [xRT + sideX, yT + sideY], [xRT, yT]], sideGrad, null, 0);
    ctx.strokeStyle = 'rgba(34, 34, 32, 0.62)';
    ctx.lineWidth = Math.max(0.75, u * 0.032);
    strokePolyPath([[xL, bodyBase], [xR, bodyBase], [xRT, yT], [xLT, yT]]);
    strokePolyPath([[xR, bodyBase], [xR + sideX, bodyBase + sideY], [xRT + sideX, yT + sideY], [xRT, yT]]);
    strokeLine({ x: xRT, y: yT }, { x: xRT + sideX, y: yT + sideY }, 'rgba(34, 34, 32, 0.45)', Math.max(0.6, u * 0.026));
    const rows = fine ? 4 : 2;
    for (let row = 1; row < rows; row += 1) {
      const f = row / rows;
      const yF = bodyBase + (yT - bodyBase) * f;
      const xLF = xL + (xLT - xL) * f;
      const xRF = xR + (xRT - xR) * f;
      ctx.strokeStyle = 'rgba(74, 70, 62, 0.32)';
      ctx.lineWidth = Math.max(0.5, u * 0.022);
      ctx.beginPath();
      ctx.moveTo(xLF, yF);
      ctx.lineTo(xRF, yF);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(xRF, yF);
      ctx.lineTo(xRF + sideX, yF + sideY);
      ctx.stroke();
      if (fine) {
        const y0 = bodyBase + (yT - bodyBase) * ((row - 1) / rows);
        const bands = 3;
        for (let k = 1; k < bands; k += 1) {
          const shift = (hash2(seed + row * 13.1, k * 7.7, 223) - 0.5) * 0.25;
          const fx = (k / bands + shift) * 2 - 1;
          const ax = tx + fx * bottomHalf * (1 - ((row - 1) / rows) * 0.12);
          const bx = tx + fx * bottomHalf * (1 - (row / rows) * 0.12);
          ctx.strokeStyle = 'rgba(74, 70, 62, 0.24)';
          ctx.lineWidth = Math.max(0.45, u * 0.018);
          ctx.beginPath();
          ctx.moveTo(ax, y0);
          ctx.lineTo(bx, yF);
          ctx.stroke();
        }
      }
    }
    if (fine) {
      for (const [qx, side] of [[xL, 1], [xR, -1]]) {
        for (let k = 0; k < 4; k += 1) {
          const f0 = k / 4;
          const f1 = (k + 0.5) / 4;
          const y0 = bodyBase + (yT - bodyBase) * f0;
          const y1 = bodyBase + (yT - bodyBase) * f1;
          const x0 = qx + (tx + side * topHalf - qx) * f0;
          const x1 = qx + (tx + side * topHalf - qx) * f1;
          ctx.fillStyle = k % 2 ? 'rgba(236, 226, 206, 0.26)' : 'rgba(70, 66, 58, 0.2)';
          ctx.beginPath();
          ctx.moveTo(x0, y0);
          ctx.lineTo(x0 + side * Math.max(1.2, r * 0.14), y0);
          ctx.lineTo(x1 + side * Math.max(1.2, r * 0.12), y1);
          ctx.lineTo(x1, y1);
          ctx.closePath();
          ctx.fill();
        }
      }
    }
    const drawSlit = (cx, cy, w, h, frameAlpha = 0.5) => {
      ctx.fillStyle = '#2e3038';
      ctx.beginPath();
      ctx.moveTo(cx - w / 2, cy + h / 2);
      ctx.lineTo(cx - w / 2, cy - h / 2 + w * 0.5);
      ctx.quadraticCurveTo(cx, cy - h / 2 - w * 0.35, cx + w / 2, cy - h / 2 + w * 0.5);
      ctx.lineTo(cx + w / 2, cy + h / 2);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = `rgba(238, 228, 204, ${frameAlpha})`;
      ctx.lineWidth = Math.max(0.5, u * 0.018);
      ctx.beginPath();
      ctx.moveTo(cx - w / 2, cy - h / 2 + w * 0.5);
      ctx.quadraticCurveTo(cx, cy - h / 2 - w * 0.35, cx + w / 2, cy - h / 2 + w * 0.5);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(236, 226, 202, 0.34)';
      ctx.beginPath();
      ctx.moveTo(cx - w * 0.65, cy + h / 2 + 0.5);
      ctx.lineTo(cx + w * 0.65, cy + h / 2 + 0.5);
      ctx.stroke();
    };
    if (fine) {
      const sw = Math.max(1.2, r * 0.24);
      const sh = Math.max(2.2, m.shaftH * u * 0.24);
      drawSlit(tx - r * 0.32, bodyBase - m.shaftH * u * 0.68, sw, sh);
      drawSlit(tx - r * 0.32, bodyBase - m.shaftH * u * 0.36, sw, sh);
      const sx0 = xR + sideX * 0.55;
      const sy0 = bodyBase + sideY * 0.55 - m.shaftH * u * 0.5;
      drawSlit(sx0, sy0, sw * 0.85, sh * 0.9, 0.35);
    } else {
      const sw = Math.max(1.4, r * 0.34);
      const sh = Math.max(2.6, m.shaftH * u * 0.28);
      drawSlit(tx - r * 0.12, bodyBase - m.shaftH * u * 0.56, sw, sh, 0.4);
    }
    if (!m.turret) {
      const dw = Math.max(2.2, r * 0.56);
      const dh = Math.min(m.shaftH * u * 0.4, r * 1.35);
      const dx0 = tx - dw * 0.5;
      const dy1 = bodyBase;
      const dy0 = bodyBase - dh;
      ctx.fillStyle = '#3a2f2a';
      ctx.beginPath();
      ctx.moveTo(dx0, dy1);
      ctx.lineTo(dx0, dy0 + dw * 0.5);
      ctx.quadraticCurveTo(tx, dy0 - dw * 0.2, dx0 + dw, dy0 + dw * 0.5);
      ctx.lineTo(dx0 + dw, dy1);
      ctx.closePath();
      ctx.fill();
      if (fine) {
        ctx.strokeStyle = 'rgba(182, 138, 88, 0.55)';
        ctx.lineWidth = Math.max(0.5, u * 0.02);
        ctx.beginPath();
        ctx.moveTo(tx, dy0 + dw * 0.35);
        ctx.lineTo(tx, dy1);
        ctx.stroke();
        ctx.strokeStyle = 'rgba(232, 222, 198, 0.42)';
        ctx.beginPath();
        ctx.moveTo(dx0, dy0 + dw * 0.5);
        ctx.quadraticCurveTo(tx, dy0 - dw * 0.2, dx0 + dw, dy0 + dw * 0.5);
        ctx.stroke();
      }
    }
    if (tower.gate != null) {
      const bw = Math.max(2.2, r * 0.46);
      const bh = Math.min(m.shaftH * u * 0.42, u * 0.46);
      const bx = tx + r * 0.28;
      const by = yT + u * 0.06;
      const col = emblem?.color || '#b65a45';
      ctx.fillStyle = 'rgba(20, 20, 18, 0.25)';
      ctx.fillRect(bx - bw / 2 + u * 0.025, by + u * 0.02, bw, bh);
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.moveTo(bx - bw / 2, by);
      ctx.lineTo(bx + bw / 2, by);
      ctx.lineTo(bx + bw / 2, by + bh);
      ctx.lineTo(bx, by + bh - bw * 0.35);
      ctx.lineTo(bx - bw / 2, by + bh);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = 'rgba(20, 20, 18, 0.18)';
      ctx.fillRect(bx, by, bw / 2, bh * 0.9);
      ctx.strokeStyle = style.gold ? 'rgba(242, 206, 114, 0.92)' : 'rgba(244, 234, 210, 0.5)';
      ctx.lineWidth = Math.max(0.55, u * 0.02);
      ctx.beginPath();
      ctx.moveTo(bx - bw / 2, by);
      ctx.lineTo(bx + bw / 2, by);
      ctx.stroke();
      if (style.gold) {
        ctx.beginPath();
        ctx.moveTo(bx, by + bh * 0.15);
        ctx.lineTo(bx, by + bh * 0.72);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(bx - bw * 0.28, by + bh * 0.42);
        ctx.lineTo(bx + bw * 0.28, by + bh * 0.42);
        ctx.stroke();
      }
    }
    const yTop = yT - m.parapetH * u;
    const xLP = xLT - r * 0.06;
    const xRP = xRT + r * 0.06;
    const parGrad = ctx.createLinearGradient(xLP, yTop, xRP, yT);
    parGrad.addColorStop(0, '#ddd2b8');
    parGrad.addColorStop(0.5, '#bdb39c');
    parGrad.addColorStop(1, '#938e80');
    poly([[xLP, yT], [xRP, yT], [xRP, yTop], [xLP, yTop]], parGrad, 'rgba(40, 38, 34, 0.5)', Math.max(0.6, u * 0.026));
    poly([[xRP, yT], [xRP + sideX, yT + sideY], [xRP + sideX, yTop + sideY], [xRP, yTop]], '#6f6c62', 'rgba(40, 38, 34, 0.5)', Math.max(0.6, u * 0.026));
    if (m.hasRoof) {
      if (fine) {
        const blocks = 4;
        for (let k = 0; k < blocks; k += 1) {
          const bx = xLP + ((k + 0.5) * (xRP - xLP)) / blocks;
          ctx.fillStyle = 'rgba(62, 58, 52, 0.42)';
          ctx.fillRect(bx - Math.max(0.8, r * 0.08), yT + 0.005 * u, Math.max(1.4, r * 0.16), Math.max(1.0, u * 0.05));
        }
      }
    } else {
      ctx.fillStyle = 'rgba(44, 42, 38, 0.5)';
      ctx.beginPath();
      ctx.ellipse(tx, yTop, topHalf * 0.95, topHalf * 0.32, 0, 0, Math.PI * 2);
      ctx.fill();
      const merlons = 4;
      for (let k = 0; k < merlons; k += 1) {
        const mx = xLP + ((k + 0.25) * (xRP - xLP)) / merlons;
        const mw = (xRP - xLP) / (merlons * 1.6);
        const mh = Math.max(1.2, u * 0.12);
        ctx.fillStyle = k % 2 ? '#d4c9b0' : '#c4b9a2';
        ctx.fillRect(mx - mw / 2, yTop - mh, mw, mh);
        ctx.fillStyle = 'rgba(56, 52, 46, 0.45)';
        ctx.fillRect(mx - mw / 2, yTop - mh * 0.28, mw, mh * 0.28);
      }
      ctx.strokeStyle = 'rgba(248, 238, 214, 0.55)';
      ctx.lineWidth = Math.max(0.55, u * 0.022);
      ctx.beginPath();
      ctx.moveTo(xLP, yTop);
      ctx.lineTo(xRP, yTop);
      ctx.stroke();
    }
    if (m.hasRoof) {
      const ov = m.roofOver * u;
      const A = { x: xLT - ov, y: yTop + ov * 0.32 };
      const B = { x: xRT + ov * 0.35, y: yTop + ov * 0.32 };
      const C = { x: B.x + sideX + ov * 0.42, y: B.y + sideY - ov * 0.04 };
      const P = { x: tx + sideX * 0.45, y: yTop - m.roofH * u };
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(xLP, yTop);
      ctx.lineTo(xRP, yTop);
      ctx.lineTo(xRP + sideX, yTop + sideY);
      ctx.lineTo(xLP, yTop);
      ctx.closePath();
      ctx.clip();
      const shade = ctx.createLinearGradient(0, yTop, 0, yTop + 0.22 * u);
      shade.addColorStop(0, 'rgba(18, 22, 30, 0.42)');
      shade.addColorStop(1, 'rgba(18, 22, 30, 0)');
      ctx.fillStyle = shade;
      ctx.fillRect(xLP - r, yTop, (xRP - xLP) + sideX + r * 2, 0.24 * u);
      ctx.restore();
      const litGrad = ctx.createLinearGradient(A.x, A.y, B.x, B.y);
      if (style.gold) {
        litGrad.addColorStop(0, '#b7c9e8');
        litGrad.addColorStop(0.55, '#8da5d0');
        litGrad.addColorStop(1, '#7389b3');
      } else {
        litGrad.addColorStop(0, '#a5b4ca');
        litGrad.addColorStop(0.55, '#8494ab');
        litGrad.addColorStop(1, '#6d7c92');
      }
      poly([[P.x, P.y], [A.x, A.y], [B.x, B.y]], litGrad, 'rgba(26, 32, 44, 0.78)', Math.max(0.75, u * 0.034));
      const shadeGrad = ctx.createLinearGradient(P.x, P.y, C.x, C.y);
      if (style.gold) {
        shadeGrad.addColorStop(0, '#4c6089');
        shadeGrad.addColorStop(1, '#344665');
      } else {
        shadeGrad.addColorStop(0, '#5d6b82');
        shadeGrad.addColorStop(1, '#424f63');
      }
      poly([[P.x, P.y], [B.x, B.y], [C.x, C.y]], shadeGrad, 'rgba(26, 32, 44, 0.78)', Math.max(0.75, u * 0.034));
      strokeLine(P, B, style.gold ? 'rgba(246, 224, 164, 0.6)' : 'rgba(226, 236, 248, 0.45)', Math.max(0.6, u * 0.026));
      strokeLine(A, B, style.gold ? 'rgba(242, 206, 114, 0.92)' : 'rgba(244, 234, 214, 0.5)', Math.max(0.7, u * 0.04));
      strokeLine(B, C, style.gold ? 'rgba(200, 164, 84, 0.8)' : 'rgba(210, 204, 190, 0.35)', Math.max(0.6, u * 0.03));
      if (fine) {
        ctx.save();
        ctx.beginPath();
        ctx.moveTo(P.x, P.y);
        ctx.lineTo(A.x, A.y);
        ctx.lineTo(B.x, B.y);
        ctx.closePath();
        ctx.clip();
        ctx.strokeStyle = 'rgba(28, 38, 54, 0.22)';
        ctx.lineWidth = Math.max(0.45, u * 0.018);
        for (const f of [0.36, 0.66]) {
          ctx.beginPath();
          ctx.moveTo(P.x + (A.x - P.x) * f, P.y + (A.y - P.y) * f);
          ctx.lineTo(P.x + (B.x - P.x) * f, P.y + (B.y - P.y) * f);
          ctx.stroke();
        }
        ctx.restore();
        ctx.save();
        ctx.beginPath();
        ctx.moveTo(P.x, P.y);
        ctx.lineTo(B.x, B.y);
        ctx.lineTo(C.x, C.y);
        ctx.closePath();
        ctx.clip();
        ctx.strokeStyle = 'rgba(18, 24, 36, 0.24)';
        ctx.lineWidth = Math.max(0.45, u * 0.018);
        for (const f of [0.4, 0.7]) {
          ctx.beginPath();
          ctx.moveTo(P.x + (B.x - P.x) * f, P.y + (B.y - P.y) * f);
          ctx.lineTo(P.x + (C.x - P.x) * f, P.y + (C.y - P.y) * f);
          ctx.stroke();
        }
        ctx.restore();
      }
      if (style.gold) {
        strokeLine(P, { x: P.x, y: P.y - m.finial * u }, '#f2d277', Math.max(0.8, u * 0.04));
        ctx.fillStyle = '#f2d277';
        ctx.beginPath();
        ctx.arc(P.x, P.y - m.finial * u * 0.55, Math.max(1.1, r * 0.16), 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = 'rgba(255, 246, 200, 0.8)';
        ctx.beginPath();
        ctx.arc(P.x - Math.max(0.4, r * 0.05), P.y - m.finial * u * 0.6, Math.max(0.5, r * 0.06), 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.fillStyle = '#d8bd7e';
        ctx.beginPath();
        ctx.arc(P.x, P.y - m.finial * u * 0.4, Math.max(0.9, r * 0.11), 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  drawSettlementGrounds(ctx, frames, scene) {
    if (!frames.length) return;
    const { zoom } = scene;
    const detail = scene.settlementDetail || (zoom >= 10 ? 'fine' : 'coarse');
    const fine = detail !== 'coarse';
    const world = this.world;
    for (const frame of frames) {
      const { settlement, style, layout, emblem, sx, sy } = frame;
      const groundExtent = frame.groundExtent || settlementGroundExtent(settlement, style, layout, world);
      const clipExtent = groundExtent + 0.35;
      const R = style.plaza * zoom;
      const earth = style.paving === 'earth';
      const stoneWall = style.wall >= 3;
      const seed = (style.seed | 0) + 17;
      const toScreen = (p) => ({
        x: sx + (p.x - settlement.x) * zoom,
        y: sy + (p.y - settlement.y) * zoom,
      });

      ctx.save();

      // ---- Ground pass: avenues, plaza, walls, gate passage, crest ----
      // Paving, approaches, wall foundations and thresholds stay clipped to
      // land tiles and the map boundary.
      ctx.save();
      this.settlementLandClip(ctx, world, settlement, sx, sy, zoom, clipExtent);

      if (style.wall > 0) {
        for (const g of layout.gates) {
          const dirX = Math.cos(g);
          const dirY = Math.sin(g);
          const startR = style.plaza * (earth ? 0.45 : 0.52);
          const start = { x: settlement.x + dirX * startR, y: settlement.y + dirY * startR };
          const end = gateEndpoint(settlement, style, g);
          const insideSegs = avenueLandSegments(world, start.x, start.y, end.x, end.y, 0.08);
          if (earth) {
            const mouthW = Math.min(0.78, 0.56 + style.plaza * 0.12);
            const gateW = style.stage <= 1 ? 0.36 : 0.4;
            for (const seg of insideSegs) {
              this.drawEarthPath(ctx, settlement, sx, sy, zoom, seg, {
                widthAt: (t) => mouthW + (gateW - mouthW) * Math.pow(t, 0.85),
                seed: seed + g * 31, fine, edgeTufts: true,
              });
            }
          } else {
            for (const seg of insideSegs) {
              this.drawStoneAvenue(ctx, settlement, sx, sy, zoom, seg, style, emblem, {
                widthAt: (t) => (0.66 - 0.08 * t) * (style.capital ? 1.04 : 1),
                seed: seed + g * 29, fine,
              });
            }
          }
          const outsideSegs = gateApproachSegments(world, settlement, style, g);
          for (const seg of outsideSegs) {
            if (earth) {
              const startW = style.stage <= 1 ? 0.36 : 0.44;
              const endW = style.stage <= 1 ? 0.26 : 0.3;
              this.drawEarthPath(ctx, settlement, sx, sy, zoom, seg, {
                widthAt: (t) => startW + (endW - startW) * t,
                seed: seed + g * 37 + 5, fine, edgeTufts: true, fadeTail: true,
              });
            } else {
              this.drawStoneApproach(ctx, settlement, sx, sy, zoom, seg, style, emblem, {
                seed: seed + g * 41, fine,
              });
            }
          }
        }
      }

      const poly = plazaPolygon(settlement, style).map(toScreen);
      if (earth) {
        this.drawEarthYard(ctx, settlement, sx, sy, zoom, style, poly, seed, fine);
      } else {
        this.drawStonePlaza(ctx, settlement, sx, sy, zoom, style, poly, emblem, seed, fine, R);
      }

      if (stoneWall) {
        this.drawGatePassages(ctx, settlement, style, layout, emblem, sx, sy, zoom, seed, fine);
      } else if (style.wall > 0) {
        this.drawTimberGateThresholds(ctx, settlement, style, layout, sx, sy, zoom, fine);
      }
      this.drawSettlementWalls(ctx, settlement, style, layout, emblem, sx, sy, zoom, seed, fine);

      if (style.crest && zoom >= 4) {
        const mainGate = layout.gates.length ? layout.gates[0] : Math.PI / 2;
        const mx = sx + Math.cos(mainGate) * style.plaza * 0.5 * zoom;
        const my = sy + Math.sin(mainGate) * style.plaza * 0.42 * zoom;
        const mr = zoom * (style.capital ? 0.44 : 0.36);
        ctx.fillStyle = 'rgba(14, 20, 22, 0.3)';
        ctx.beginPath();
        ctx.ellipse(mx + mr * 0.22, my + mr * 0.16, mr * 1.1, mr * 0.88, 0.2, 0, Math.PI * 2);
        ctx.fill();
        if (style.capital) {
          ctx.strokeStyle = 'rgba(244, 212, 120, 0.9)';
          ctx.lineWidth = Math.max(1, zoom * 0.085);
          ctx.beginPath();
          ctx.ellipse(mx, my, mr * 1.32, mr * 1.42, 0, 0, Math.PI * 2);
          ctx.stroke();
        }
        drawCrestShield(ctx, mx, my, mr, mr * 1.14, emblem, {
          gold: style.capital, pattern: zoom >= 7.5 && fine, simple: zoom < 6.2 || !fine,
        });
      }
      ctx.restore();

      // ---- Towers: base/plinth clipped to land, upper body and roof free ----
      if (layout.towers.length) {
        ctx.save();
        this.settlementLandClip(ctx, world, settlement, sx, sy, zoom, clipExtent);
        for (const tower of layout.towers) {
          this.drawSettlementTowerBase(ctx, tower, settlement, style, emblem, sx, sy, zoom, seed, fine);
        }
        ctx.restore();
        for (const tower of layout.towers) {
          this.drawSettlementTowerBody(ctx, tower, settlement, style, emblem, sx, sy, zoom, seed, fine);
        }
      }
      ctx.restore();
    }
  }

  // -------------------------------------------------------------------------
  // Animation layers
  // -------------------------------------------------------------------------

  drawWaterAnimation(ctx, width, height, camera, now, ox, oy, zoom, options, lodOverride = null) {
    const lod = lodOverride || animationLod(zoom);
    if (!lod.waterSparkle) return;
    const world = this.world;
    const bounds = this.visibleTiles(1);
    const seed = world.seed | 0;
    const detailLevel = lod.shoreFoam;
    ctx.save();
    ctx.lineCap = 'round';
    for (let ty = bounds.minY; ty <= bounds.maxY; ty += 1) {
      for (let tx = bounds.minX; tx <= bounds.maxX; tx += 1) {
        const index = ty * world.size + tx;
        const code = world.terrain[index];
        if (!isWaterCode(code)) continue;
        const sx = ox + tx * zoom;
        const sy = oy + ty * zoom;
        if (sx > width + zoom || sy > height + zoom || sx + zoom < -zoom || sy + zoom < -zoom) continue;
        const h = hash2(tx, ty, seed + 113);
        if (h < 0.24) {
          const phase = now / 640 + h * 30;
          const pulse = Math.max(0, Math.sin(phase));
          if (pulse > 0.12) {
            const gx = sx + zoom * (0.18 + hash2(tx, ty, seed + 114) * 0.5);
            const gy = sy + zoom * (0.22 + hash2(tx, ty, seed + 115) * 0.5);
            const len = zoom * (0.15 + h * 0.45);
            ctx.strokeStyle = `rgba(206,238,240,${(0.34 * pulse).toFixed(3)})`;
            ctx.lineWidth = Math.max(0.9, zoom * 0.045);
            ctx.beginPath();
            ctx.moveTo(gx, gy);
            ctx.quadraticCurveTo(gx + len * 0.5, gy - zoom * 0.045, gx + len, gy);
            ctx.stroke();
          }
        }
        if (detailLevel) {
          // Foam pulse aligned to the actual shoreline normal (8-neighbour sum)
          // so it hugs diagonal, curved and harbour edges alike.
          let vx = 0;
          let vy = 0;
          for (let dy = -1; dy <= 1; dy += 1) {
            for (let dx = -1; dx <= 1; dx += 1) {
              if (!dx && !dy) continue;
              const nx = tx + dx;
              const ny = ty + dy;
              if (nx < 0 || ny < 0 || nx >= world.size || ny >= world.size) continue;
              const nc = world.terrain[ny * world.size + nx];
              if (isWaterCode(nc)) continue;
              const len = Math.hypot(dx, dy);
              vx += dx / len;
              vy += dy / len;
            }
          }
          const mag = Math.hypot(vx, vy);
          if (mag > 0.01) {
            vx /= mag;
            vy /= mag;
            const hn = hash2(tx, ty, seed + 127);
            if (hn < 0.62) {
              const pulse = 0.5 + 0.5 * Math.sin(now / 1150 + hn * 24 + tx * 0.27 + ty * 0.19);
              const a = 0.1 + pulse * 0.26;
              const cx0 = sx + zoom * (0.5 + vx * 0.39);
              const cy0 = sy + zoom * (0.5 + vy * 0.39);
              const tanX = -vy;
              const tanY = vx;
              const half = zoom * (0.17 + hn * 0.2) * (0.65 + pulse * 0.35);
              const bow = zoom * (0.045 + 0.04 * Math.sin(now / 900 + hn * 17)) * (pulse - 0.5);
              ctx.strokeStyle = `rgba(240,250,247,${a.toFixed(3)})`;
              ctx.lineWidth = Math.max(0.9, zoom * 0.05);
              ctx.beginPath();
              ctx.moveTo(cx0 - tanX * half, cy0 - tanY * half);
              ctx.quadraticCurveTo(cx0 + vx * bow, cy0 + vy * bow, cx0 + tanX * half, cy0 + tanY * half);
              ctx.stroke();
            }
          }
        }
      }
    }
    ctx.restore();
    void camera;
    void options;
  }

  // -------------------------------------------------------------------------
  // Object collection + sorting
  // -------------------------------------------------------------------------

  treeCandidates(tx, ty, season) {
    // Edge saplings and second shrubs are a close-up softening layer; below
    // z=16 they are neither drawn nor allocated, keeping dense city pans light.
    const fringe = this.camera.zoom >= 16 ? 1 : 0;
    const key = `${tx}|${ty}|${fringe}`;
    let list = this.treeTileCache.get(key);
    if (!list) {
      list = treeCandidatesForTile(this.world, tx, ty, this.clearingIndex, season, fringe === 1, this.farmLayout);
      if (this.treeTileCache.size > 6000) this.treeTileCache.clear();
      this.treeTileCache.set(key, list);
    }
    return list;
  }

  collectObjects(scene, settlementFrames = []) {
    const world = this.world;
    const { zoom, ox, oy, width, height, season, now } = scene;
    const margin = 3;
    const rect = {
      minX: -ox / zoom - margin,
      maxX: (width - ox) / zoom + margin,
      minY: -oy / zoom - margin,
      maxY: (height - oy) / zoom + margin,
    };
    const objects = [];
    const fogOn = Boolean(scene.fog);
    const tileState = (x, y) => (fogOn ? fogStateAt(world, x, y) : 2);
    const exploredAt = (x, y) => !fogOn || tileState(x, y) >= 1;
    const visibleAt = (x, y) => !fogOn || tileState(x, y) === 2;

    // Mountains / relief.
    const lod = mountainLod(zoom);
    for (const f of this.mountainList) {
      if (f.rank > lod) continue;
      if (fogOn && !exploredAt(f.x, f.y)) continue;
      if (f.x < rect.minX - 1.5 || f.x > rect.maxX + 1.5 || f.y < rect.minY || f.y > rect.maxY + 2.6) continue;
      objects.push({ kind: 'mountain', order: 0, id: f.id, sortY: f.y, f });
    }

    // Trees + bushes.
    if (zoom >= 3.4) {
      const density = treeDensityForZoom(zoom);
      const threshold = density * 0.95;
      const tx0 = clamp(Math.floor(rect.minX), 0, world.size - 1);
      const tx1 = clamp(Math.floor(rect.maxX), 0, world.size - 1);
      const ty0 = clamp(Math.floor(rect.minY), 0, world.size - 1);
      const ty1 = clamp(Math.floor(rect.maxY), 0, world.size - 1);
      for (let ty = ty0; ty <= ty1; ty += 1) {
        for (let tx = tx0; tx <= tx1; tx += 1) {
          if (fogOn && !exploredAt(tx + 0.5, ty + 0.5)) continue;
          const list = this.treeCandidates(tx, ty, season);
          for (let i = 0; i < list.length; i += 1) {
            const c = list[i];
            const limit = c.kind === 'bush' ? 0.25 + density * 0.75 : threshold;
            if (c.rank > limit) continue;
            if (c.x < rect.minX - 1 || c.x > rect.maxX + 1 || c.y < rect.minY - 0.5 || c.y > rect.maxY + 1.8) continue;
            objects.push({ kind: c.kind, order: 1, id: c.id, sortY: c.sortY, c });
          }
        }
      }
    }

    // Buildings.
    if (zoom >= 2.2) {
      for (const building of world.buildings) {
        if (fogOn && !exploredAt(building.x, building.y)) continue;
        const anchor = buildingAnchor(building);
        if (anchor.x < rect.minX - 3 || anchor.x > rect.maxX + 3 || anchor.y < rect.minY - 0.5 || anchor.y > rect.maxY + 3.5) continue;
        objects.push({
          kind: 'building', order: 2, id: `b${building.id}`, sortY: buildingSortY(building), b: building, anchor,
        });
      }
    }

    // Settlement standards (crests) sort with buildings by foot position.
    if (zoom >= 5) {
      for (const frame of settlementFrames) {
        if (fogOn && !this.settlementKnown(frame.settlement, true)) continue;
        for (let i = 0; i < frame.layout.banners.length; i += 1) {
          const banner = frame.layout.banners[i];
          objects.push({
            kind: 'banner', order: 2, id: `sb${frame.settlement.id}:${i}`, sortY: banner.y, frame, banner, index: i,
          });
        }
      }
    }

    // Humans + animals.
    if (zoom >= 5) {
      for (const human of world.humans) {
        if (!human.alive) continue;
        if (fogOn && !visibleAt(human.x, human.y)) continue;
        if (human.x < rect.minX - 0.6 || human.x > rect.maxX + 0.6 || human.y < rect.minY - 0.4 || human.y > rect.maxY + 0.8) continue;
        objects.push({ kind: 'human', order: 3, id: `h${human.id}`, sortY: human.y, h: human });
      }
    }
    if (zoom >= 4.2) {
      for (const animal of world.animals) {
        if (!animal.alive) continue;
        if (fogOn && !visibleAt(animal.x, animal.y)) continue;
        if (animal.x < rect.minX - 0.8 || animal.x > rect.maxX + 0.8 || animal.y < rect.minY - 0.4 || animal.y > rect.maxY + 0.8) continue;
        objects.push({ kind: 'animal', order: 4, id: `a${animal.id}`, sortY: animal.y, a: animal });
      }
    }
    // Campaign units (visible only: rivals appear in current sight, player units always light their tile).
    for (const unit of world.units || []) {
      if (!unit) continue;
      if (fogOn && !visibleAt(unit.x + 0.5, unit.y + 0.5)) continue;
      // Units in a city are shown by its name plate, unless one is selected or still walking in.
      if (scene.unitOverlay?.selectedUnitId !== unit.id && !this.unitAnimations.has(unit.id) && cityOfUnit(world, unit)) continue;
      if (unit.x + 0.5 < rect.minX - 1 || unit.x + 0.5 > rect.maxX + 1 || unit.y + 0.5 < rect.minY - 1 || unit.y + 0.5 > rect.maxY + 1.6) continue;
      objects.push({ kind: 'unit', order: 5, id: `u${unit.id}`, sortY: unit.y + 0.5 + UNIT_FRONT, u: unit });
    }

    objects.sort((a, b) => {
      if (a.sortY !== b.sortY) return a.sortY - b.sortY;
      if (a.order !== b.order) return a.order - b.order;
      return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
    });
    void now;
    return objects;
  }

  getShadowBlob() {
    if (this.shadowBlob) return this.shadowBlob;
    if (typeof document === 'undefined') return null;
    const canvas = document.createElement('canvas');
    canvas.width = 128;
    canvas.height = 80;
    const ctx = canvas.getContext('2d');
    const g = ctx.createRadialGradient(64, 40, 4, 64, 40, 60);
    g.addColorStop(0, 'rgba(10, 22, 26, 1)');
    g.addColorStop(0.55, 'rgba(10, 22, 26, 0.72)');
    g.addColorStop(1, 'rgba(10, 22, 26, 0)');
    ctx.fillStyle = g;
    ctx.save();
    ctx.translate(64, 40);
    ctx.scale(1, 0.56);
    ctx.beginPath();
    ctx.arc(0, 0, 58, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    this.shadowBlob = canvas;
    return canvas;
  }

  drawShadow(ctx, sx, sy, rx, ry, alpha) {
    if (rx <= 0.4 || ry <= 0.2 || alpha <= 0.01) return;
    const blob = this.getShadowBlob();
    if (!blob) return;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(sx, sy);
    ctx.scale(rx / 64, ry / 40);
    ctx.drawImage(blob, -64, -40, 128, 80);
    ctx.restore();
  }

  drawContactShadows(ctx, objects, scene) {
    const { ox, oy, zoom, now } = scene;
    for (let i = 0; i < objects.length; i += 1) {
      const o = objects[i];
      if (o.kind === 'mountain') {
        if (zoom < 6.1) continue;
        const entry = spriteEntry('terrain', o.f.sprite);
        if (!entry) continue;
        const sx = ox + o.f.x * zoom;
        const sy = oy + o.f.y * zoom;
        const w = entry.worldW * zoom * o.f.scale;
        const spriteName = o.f.sprite;
        // Cast shadow falls lower-right from the NW sun; low ridges and grassy
        // foothills cast shorter, softer shadows, and the feathered sprite foot
        // is left to melt into the ground without a second hard contact blob.
        const tall = spriteName === 'volcano' || spriteName.startsWith('peak') ? 1
          : spriteName.startsWith('ridge') ? 0.55 : 0.36;
        this.drawShadow(ctx, sx + w * 0.26 * tall, sy + w * 0.11 * tall, w * (0.52 + 0.12 * tall), w * (0.18 + 0.07 * tall), 0.27);
        this.drawShadow(ctx, sx + w * 0.09, sy + w * 0.03, w * (0.36 + 0.04 * tall), w * 0.11, 0.12);
      } else if (o.kind === 'tree' || o.kind === 'bush') {
        if (o.kind === 'tree' && zoom < 7) continue;
        if (o.kind === 'bush' && zoom < 8.5) continue;
        const entry = spriteEntry('trees', o.c.sprite);
        if (!entry) continue;
        const sx = ox + o.c.x * zoom;
        const sy = oy + o.c.y * zoom;
        const w = entry.worldW * zoom * o.c.scale;
        const isBush = o.kind === 'bush';
        this.drawShadow(ctx, sx + w * (isBush ? 0.15 : 0.21), sy + zoom * 0.03, w * (isBush ? 0.42 : 0.46), w * (isBush ? 0.16 : 0.19), isBush ? 0.28 : 0.33);
      } else if (o.kind === 'building') {
        const info = this.buildingVisual(o.b, now);
        const w = info.worldW * zoom * info.scale;
        const sx = ox + o.anchor.x * zoom;
        const sy = oy + o.anchor.y * zoom;
        // Directional cast shadow toward the lower-right (NW sun) plus a tight
        // contact occlusion at the foot so every building sits on its plot.
        const tall = info.entry ? Math.max(0.75, Math.min(1.7, info.entry.worldH / 1.45)) : 1;
        this.drawShadow(ctx, sx + w * 0.17 * tall, sy + w * 0.055 * tall, w * 0.6 * info.shadowW, w * 0.25 * (0.85 + tall * 0.15), 0.42);
        this.drawShadow(ctx, sx + w * 0.025, sy + w * 0.012, w * 0.42 * info.shadowW, w * 0.145, 0.46);
      } else if (o.kind === 'human') {
        const sx = ox + o.h.x * zoom;
        const sy = oy + o.h.y * zoom;
        const child = o.h.occupation === 'child';
        const hgt = villagerHeightPx(zoom, child);
        this.drawShadow(ctx, sx + hgt * 0.13, sy + zoom * 0.012, Math.max(1.2, hgt * 0.32), Math.max(0.7, hgt * 0.13), 0.36);
      } else if (o.kind === 'animal') {
        if (zoom < 7) continue;
        const info = ANIMAL_INFO[o.a.kind] || ANIMAL_INFO.rabbit;
        const sx = ox + o.a.x * zoom;
        const sy = oy + o.a.y * zoom;
        const w = zoom * (o.a.kind === 'fish' ? 0.46 : o.a.kind === 'rabbit' ? 0.4 : info.size === 2 ? 0.72 : info.size === 1 ? 0.56 : 0.34);
        this.drawShadow(ctx, sx + w * 0.12, sy + zoom * 0.015, w * 0.44, w * 0.18, 0.32);
      }
    }
  }

  drawObjects(ctx, objects, scene) {
    const { ox, oy, zoom, now, season } = scene;
    // The live draw pass publishes exactly what it drew this frame; picking
    // walks this same list in reverse draw order instead of recomputing
    // visibility. Offscreen exports/thumbnails must leave it untouched.
    if (scene.live) {
      this.lastFrameObjects = objects;
      this.unitBadges = [];
    }
    scene.badges = [];
    this.smokeBudget = 28;
    for (let i = 0; i < objects.length; i += 1) {
      const o = objects[i];
      if (o.kind === 'mountain') {
        const sx = ox + o.f.x * zoom;
        const sy = oy + o.f.y * zoom;
        drawAtlasSprite(ctx, 'terrain', o.f.sprite, sx, sy, zoom, { scale: o.f.scale, flip: o.f.flip });
      } else if (o.kind === 'tree' || o.kind === 'bush') {
        const sx = ox + o.c.x * zoom;
        const sy = oy + o.c.y * zoom;
        drawAtlasSprite(ctx, 'trees', o.c.sprite, sx, sy, zoom, {
          scale: o.c.scale, flip: o.c.flip, season,
        });
      } else if (o.kind === 'building') {
        this.drawBuildingSprite(ctx, o.b, ox + o.anchor.x * zoom, oy + o.anchor.y * zoom, zoom, now, null, scene.lod);
      } else if (o.kind === 'banner') {
        this.drawSettlementBanner(ctx, o.frame, o.banner, o.index, scene);
      } else if (o.kind === 'human') {
        this.drawHumanSprite(ctx, o.h, ox + o.h.x * zoom, oy + o.h.y * zoom, zoom, now, scene.options?.selection || null);
      } else if (o.kind === 'animal') {
        const sx = ox + o.a.x * zoom;
        const sy = oy + o.a.y * zoom;
        this.drawAnimal(ctx, o.a, sx, sy, zoom, now, scene.lod);
      } else if (o.kind === 'unit') {
        const unit = o.u;
        const pos = this.unitPosition(unit, scene);
        const sx = ox + pos.x * zoom;
        const sy = oy + pos.y * zoom;
        const kingdom = this.world.maps?.kingdoms?.get(unit.kingdomId);
        const selected = scene.unitOverlay?.selectedUnitId === unit.id
          || (scene.options?.selection?.type === 'unit' && scene.options.selection.id === unit.id);
        const badge = drawUnit(ctx, unit, {
          sx, sy, zoom,
          color: kingdom?.color || '#c9a55a',
          own: unit.kingdomId === this.world.campaign?.kingdomId,
          selected,
          now,
          reducedMotion: this.reducedMotion || Boolean(scene.options?.staticWater),
        });
        badge.id = unit.id;
        scene.badges.push(badge);
        if (scene.live) this.unitBadges.push(badge);
      }
    }
  }

  buildingVisual(building, now = 0) {
    const world = this.world;
    const settlement = world.maps.settlements.get(building.settlementId);
    const rawKingdom = settlement ? world.maps.kingdoms.get(settlement.kingdomId) : null;
    // Unaffiliated or fallen settlements keep the early material style.
    const kingdom = rawKingdom && rawKingdom.active ? rawKingdom : null;
    const era = kingdom?.era ?? 0;
    const eraStyle = eraStyleFor(building.type, era, building.id);
    const complete = Boolean(building.complete);
    const ruined = Boolean(building.ruined);
    let mode = 'building';
    let sprite;
    let scale = 1;
    let ghost = null;
    let progress = 1;
    if (ruined) {
      // Anything damaged beyond repair keeps its type + era-material ruin.
      mode = 'ruin';
      sprite = 'ruin';
      ghost = null;
      scale = 1;
    } else if (!complete) {
      mode = 'construction';
      sprite = 'scaffold';
      ghost = buildingVariant(building.type, era, building.id);
      scale = 1;
      const total = Math.max(1, building.work || BUILDING_INFO[building.type]?.work || 30);
      progress = Math.max(0.06, Math.min(1, (building.progress || 0) / total));
    } else {
      sprite = buildingVariant(building.type, era, building.id);
      if (building.type === 'house') {
        // slight per-building size variety keeps rows of houses from looking cloned
        const v = (building.id * 2654435761 % 1000) / 1000;
        scale = 0.95 + v * 0.09;
      }
    }
    // Construction and ruins use the real building type's footprint (so a
    // small farm never gets the castle's scaffold / shadow footprint).
    const entryName = mode === 'building' ? sprite : buildingVariant(building.type, era, building.id);
    const entry = spriteEntry('village', entryName);
    const worldW = entry ? entry.worldW * scale : 1.4;
    const worldH = entry ? entry.worldH * scale : 1.4;
    const shadowW = entry?.shadowW || 1;
    const tintStyle = sprite === 'farm_prop' || sprite === 'scaffold' || sprite === 'ruin' ? null : eraStyle;
    const artScale = buildingArtScale(building.type, era);
    const localAnchors = buildingArtLocalAnchors(building.type, era, building.id);
    const anchors = {
      flag: localAnchors.flag && entry ? { x: entry.anchorX + localAnchors.flag.x * artScale, y: entry.anchorY + localAnchors.flag.y * artScale } : null,
      smoke: localAnchors.smoke && entry ? { x: entry.anchorX + localAnchors.smoke.x * artScale, y: entry.anchorY + localAnchors.smoke.y * artScale } : null,
    };
    void now;
    return {
      sprite, ghost, scale, entry, worldW, worldH, shadowW, kingdom, era, eraStyle, tintStyle,
      complete, ruined, progress, settlement, mode, anchors, artScale,
    };
  }

  /** Returns the cached procedural art canvas for a building state (or null without DOM). */
  buildingArtFrame(info, building) {
    if (typeof document === 'undefined') return null;
    const kind = info.mode || 'building';
    const key = buildingArtCacheKey(kind, building.type, info.era, building.id, info.progress);
    let frame = this.buildingArtFrames.get(key);
    if (frame) {
      this.buildingArtStats.hits += 1;
      // Refresh insertion order so frequently seen styles survive eviction.
      this.buildingArtFrames.delete(key);
      this.buildingArtFrames.set(key, frame);
      return frame;
    }
    const canvas = document.createElement('canvas');
    canvas.width = BUILDING_ART_PX;
    canvas.height = BUILDING_ART_PX;
    const c = canvas.getContext('2d');
    const entry = info.entry;
    const ax = entry ? entry.anchorX : 128;
    const ay = entry ? entry.anchorY : 226;
    const s = BUILDING_ART_PX / BUILDING_ART_SIZE;
    const artScale = info.artScale || 1;
    c.save();
    c.scale(s, s);
    c.translate(ax, ay);
    c.scale(artScale, artScale);
    if (kind === 'ruin') drawRuinArt(c, building.type, info.era, building.id);
    else if (kind === 'construction') drawConstructionArt(c, building.type, info.era, building.id, info.progress);
    else drawBuildingArt(c, building.type, info.era, building.id);
    c.restore();
    this.buildingArtFrames.set(key, canvas);
    const stats = this.buildingArtStats;
    stats.misses += 1;
    stats.generated += 1;
    if (this.buildingArtFrames.size > BUILDING_ART_CACHE_LIMIT) {
      // Drop the oldest quarter (keys are cheap to regenerate).
      let drop = Math.ceil(BUILDING_ART_CACHE_LIMIT / 4);
      for (const oldKey of this.buildingArtFrames.keys()) {
        this.buildingArtFrames.delete(oldKey);
        stats.evictions += 1;
        drop -= 1;
        if (drop <= 0) break;
      }
    }
    return canvas;
  }

  /** Per-frame alpha bitmask, generated once lazily (never per rendered frame). */
  buildingArtMask(frame) {
    if (!frame) return null;
    const cached = this.buildingArtMasks.get(frame);
    if (cached) return cached;
    try {
      const width = frame.width;
      const height = frame.height;
      const data = frame.getContext('2d').getImageData(0, 0, width, height).data;
      const mask = buildAlphaMask(data, width, height);
      this.buildingArtMasks.set(frame, mask);
      this.buildingArtStats.masks += 1;
      return mask;
    } catch {
      return null;
    }
  }

  /** World-space rectangle covered by the cached 192px frame (anchor based). */
  buildingArtWorldRect(info, anchor) {
    const entry = info.entry;
    const ax = entry ? entry.anchorX / entry.w : 0.5;
    const ay = entry ? entry.anchorY / entry.h : 0.9;
    return {
      left: anchor.x - info.worldW * ax,
      top: anchor.y - info.worldH * ay,
      width: info.worldW,
      height: info.worldH,
    };
  }

  /**
   * Visual hit test against the cached frame's alpha mask. Returns true/false,
   * or null when no canvas is available (unit/SSR fallback keeps the old box).
   */
  buildingArtHitTest(info, anchor, building, wx, wy) {
    const rect = this.buildingArtWorldRect(info, anchor);
    if (rect.width <= 0 || rect.height <= 0) return false;
    // Reject coordinates outside the full frame rectangle before any frame or
    // mask lookup so an empty-land tap never decodes piles of 192px frames.
    if (wx < rect.left || wx >= rect.left + rect.width || wy < rect.top || wy >= rect.top + rect.height) {
      return false;
    }
    if (typeof document === 'undefined') return null;
    let frame = null;
    try {
      frame = this.buildingArtFrame(info, building);
    } catch {
      frame = null;
    }
    if (!frame) return null;
    const mask = this.buildingArtMask(frame);
    if (!mask) return null;
    return alphaMaskHit(mask, rect, wx, wy);
  }

  drawSettlementBanner(ctx, frame, banner, index, scene) {
    const { zoom, ox, oy, now } = scene;
    const { settlement, style, emblem } = frame;
    const baseX = ox + banner.x * zoom;
    const baseY = oy + banner.y * zoom;
    const main = banner.main;
    const tall = main ? (style.capital ? 1.55 : 1.24) : (style.capital ? 1.0 : 0.88);
    const poleH = zoom * tall;
    ctx.save();
    // Foot shadow + plinth.
    ctx.fillStyle = 'rgba(18, 24, 22, 0.3)';
    ctx.beginPath();
    ctx.ellipse(baseX + zoom * 0.08, baseY + zoom * 0.04, zoom * 0.24, zoom * 0.1, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(148, 138, 120, 0.9)';
    ctx.beginPath();
    ctx.ellipse(baseX, baseY, zoom * 0.15, zoom * 0.065, 0, 0, Math.PI * 2);
    ctx.fill();
    // Pole with sunlit edge.
    ctx.strokeStyle = '#6e5033';
    ctx.lineWidth = Math.max(1.3, zoom * 0.075);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(baseX, baseY);
    ctx.lineTo(baseX, baseY - poleH);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(220, 178, 118, 0.7)';
    ctx.lineWidth = Math.max(0.7, zoom * 0.025);
    ctx.beginPath();
    ctx.moveTo(baseX - zoom * 0.02, baseY);
    ctx.lineTo(baseX - zoom * 0.02, baseY - poleH);
    ctx.stroke();
    // Flag (pattern + emblem for close standards).
    const fw = zoom * (main ? (style.capital ? 0.86 : 0.68) : 0.5);
    const fh = zoom * (main ? (style.capital ? 0.5 : 0.4) : 0.32);
    const lod = scene.lod || animationLod(zoom);
    const wave = this.reducedMotion || !lod.flags
      ? 0 : Math.sin(now / 460 + settlement.id * 1.3 + index * 1.7) * fh * 0.22;
    drawBannerFlag(ctx, baseX + zoom * 0.015, baseY - poleH + zoom * 0.04, fw, fh, emblem, wave, {
      detailed: zoom >= 8,
      glyph: zoom >= 7,
      main,
    });
    // Finial: gold spear for every standard; crown on capitals.
    ctx.fillStyle = style.gold ? '#f2d277' : '#e0bf76';
    ctx.beginPath();
    ctx.arc(baseX, baseY - poleH - zoom * 0.02, Math.max(1.2, zoom * 0.075), 0, Math.PI * 2);
    ctx.fill();
    if (style.gold) {
      ctx.strokeStyle = '#f2d277';
      ctx.fillStyle = '#f2d277';
      const cr = Math.max(1, zoom * 0.065);
      ctx.beginPath();
      ctx.moveTo(baseX - cr * 1.4, baseY - poleH - zoom * 0.02);
      ctx.lineTo(baseX - cr * 1.45, baseY - poleH - cr * 1.7);
      ctx.lineTo(baseX - cr * 0.5, baseY - poleH - cr * 0.9);
      ctx.lineTo(baseX, baseY - poleH - cr * 2.1);
      ctx.lineTo(baseX + cr * 0.5, baseY - poleH - cr * 0.9);
      ctx.lineTo(baseX + cr * 1.45, baseY - poleH - cr * 1.7);
      ctx.lineTo(baseX + cr * 1.4, baseY - poleH - zoom * 0.02);
      ctx.closePath();
      ctx.fill();
    }
    // Long pennant streams on the main capital standard.
    if (main && style.capital && zoom >= 7) {
      ctx.strokeStyle = emblem.color;
      ctx.lineWidth = Math.max(1, zoom * 0.06);
      ctx.lineCap = 'round';
      for (let k = 0; k < 2; k += 1) {
        ctx.beginPath();
        ctx.moveTo(baseX + fw * 0.86, baseY - poleH + zoom * (0.07 + k * 0.12));
        ctx.quadraticCurveTo(
          baseX + fw * 1.15, baseY - poleH + zoom * (0.02 + k * 0.14) + wave,
          baseX + fw * 1.35, baseY - poleH + zoom * (0.16 + k * 0.11) - wave * 0.6,
        );
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  drawBuildingSprite(ctx, building, sx, sy, zoom, now, styleOverride = null, lodOverride = null) {
    const info = styleOverride || this.buildingVisual(building, now);
    const lod = lodOverride || animationLod(zoom);
    const entry = info.entry;
    // Procedural era-aware art, cached per type / era / finish / progress bucket.
    let frame = null;
    try {
      frame = this.buildingArtFrame(info, building);
    } catch {
      frame = null;
    }
    if (frame && entry) {
      const destW = info.worldW * zoom;
      const destH = info.worldH * zoom;
      const dx = sx - destW * (entry.anchorX / entry.w);
      const dy = sy - destH * (entry.anchorY / entry.h);
      ctx.drawImage(frame, dx, dy, destW, destH);
      this.buildingArtStats.drawCalls += 1;
      this.drawBuildingFixtures(ctx, building, info, { x: dx, y: dy, w: destW, h: destH }, zoom, now, lod);
      return;
    }
    if (info.ghost) {
      // Ghost walls rise from the foundation as construction progresses,
      // under an always-visible timber scaffold.
      const ghostEntry = spriteEntry('village', info.ghost);
      if (ghostEntry) {
        const scale = 0.95;
        const destW = ghostEntry.worldW * zoom * scale;
        const destH = ghostEntry.worldH * zoom * scale;
        const dx = sx - destW * (ghostEntry.anchorX / ghostEntry.w);
        const dy = sy - destH * (ghostEntry.anchorY / ghostEntry.h);
        const rise = Math.max(0.1, info.progress * 0.88);
        ctx.save();
        ctx.beginPath();
        ctx.rect(dx - 2, dy + destH * (1 - rise), destW + 4, destH * rise + 3);
        ctx.clip();
        drawAtlasSprite(ctx, 'village', info.ghost, sx, sy, zoom, {
          scale, alpha: 0.92, eraStyle: info.ghost === 'farm_prop' ? null : info.eraStyle,
        });
        ctx.restore();
      }
      drawAtlasSprite(ctx, 'village', info.sprite, sx, sy, zoom, { scale: info.scale, alpha: 0.97 });
      // A few foundation stones around the footprint make the site read.
      ctx.save();
      ctx.fillStyle = 'rgba(120, 104, 84, 0.55)';
      const rw = zoom * 0.5;
      for (let k = 0; k < 5; k += 1) {
        const a = k * 1.37 + building.id;
        const rr = rw * (0.55 + (k % 3) * 0.16);
        ctx.beginPath();
        ctx.ellipse(sx + Math.cos(a) * rr, sy - zoom * 0.05 + Math.sin(a) * rr * 0.36, Math.max(1, zoom * 0.07), Math.max(0.8, zoom * 0.045), 0, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
      return;
    }
    const rect = drawAtlasSprite(ctx, 'village', info.sprite, sx, sy, zoom, {
      scale: info.scale, eraStyle: info.tintStyle,
    });
    if (!rect) return;
    this.drawBuildingFixtures(ctx, building, info, rect, zoom, now, lod);
  }

  /** Kingdom pennant + chimney/forge smoke anchored to the current art. */
  drawBuildingFixtures(ctx, building, info, rect, zoom, now, lod) {
    const entry = info.entry;
    const anchors = info.anchors || {};
    const live = info.mode === 'building' && info.complete && !info.ruined;
    // Waving kingdom pennant on poles (also gives unaffiliated camps a small flag).
    if (live && BUILDING_FLAG_TYPES.has(building.type) && anchors.flag && entry) {
      const emblem = kingdomEmblem(info.kingdom);
      const fx = rect.x + (anchors.flag.x / entry.w) * rect.w;
      const fy = rect.y + (anchors.flag.y / entry.h) * rect.h;
      const fw = rect.w * 0.1;
      const fh = rect.w * 0.062;
      const wave = this.reducedMotion || !lod.flags
        ? 0 : Math.sin(now / 420 + building.id * 1.7) * fh * 0.24;
      contextFlag(ctx, fx, fy, fw, fh, wave, emblem, zoom >= 14);
    }
    // Chimney / forge smoke (near LOD + per-frame budget; early open roofs have no stack).
    if (live && SMOKE_TYPES.has(building.type) && anchors.smoke && !this.reducedMotion
      && lod.smoke && this.smokeBudget > 0 && entry) {
      this.smokeBudget -= 1;
      const bx = rect.x + (anchors.smoke.x / entry.w) * rect.w;
      const by = rect.y + (anchors.smoke.y / entry.h) * rect.h;
      const t = now / 1400 + building.id * 1.31;
      ctx.save();
      for (let i = 0; i < 3; i += 1) {
        const rise = ((t + i * 0.34) % 1);
        const px = bx + Math.sin(t * 2.2 + i * 1.3) * zoom * 0.16 + rise * zoom * 0.18;
        const py = by - rise * zoom * 0.8;
        const r = zoom * (0.07 + rise * 0.12);
        ctx.fillStyle = `rgba(236, 232, 220, ${(0.34 * (1 - rise)).toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(px, py, r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
  }

  /**
   * Mid-distance villagers (H < 9.5px, not the selected resident) reuse
   * pre-rendered gait frames from a bounded shared cache keyed by the same
   * appearance (id/sex/occupation/kingdom colour) as the near/vector path plus
   * quantised stride/work phase. A resident never swaps palettes or role gear
   * when crossing the cache boundary or becoming selected.
   */
  drawCachedVillagerSprite(ctx, human, sx, sy, H, pose, uniform, carrying, lookOverride = null) {
    const look = lookOverride || this.lookFor(human, uniform);
    const source = pose || {};
    const poseCarrying = carrying != null ? Boolean(carrying) : Boolean(source.carrying);
    const withArms = typeof source.armSwing === 'number' && typeof source.shoulderTilt === 'number'
      && typeof source.loadSway === 'number'
      ? { ...source, carrying: poseCarrying }
      : {
        ...source,
        carrying: poseCarrying,
        ...villagerArmPhases({
          moving: Boolean(source.moving),
          working: Boolean(source.working),
          carrying: poseCarrying,
          step: Number(source.step) || 0,
          workSwing: Number(source.workSwing) || 0,
          workTilt: Boolean(source.working) ? (Number(source.workSwing) || 0) * 0.12 : 0,
        }),
      };
    const q = quantizeHumanPose(withArms);
    if (typeof document === 'undefined') {
      drawVillager(ctx, human, sx, sy, H, q.step, uniform, {
        look, pose: q, facing: q.facing === -1 ? -1 : 1, moving: q.moving, carrying: q.carrying,
        detail: false, back: q.back, working: q.working, workSwing: q.workSwing,
      });
      return;
    }
    const key = `${villagerLookKey(look)}|${q.carrying ? 1 : 0}|${q.moving ? 1 : 0}|${q.back ? 1 : 0}|${q.facing === -1 ? -1 : 1}|${q.working ? 1 : 0}|${q.step}|${q.workSwing}|${q.shoulderTilt.toFixed(3)}|${q.armSwing.toFixed(3)}|${q.loadSway.toFixed(3)}`;
    let frame = this.villagerFrames.get(key);
    if (!frame) {
      const canvas = document.createElement('canvas');
      canvas.width = 34;
      canvas.height = 38;
      const fctx = canvas.getContext('2d');
      drawVillager(fctx, human, 17, 31, 18, q.step, uniform, {
        look,
        pose: q,
        facing: q.facing === -1 ? -1 : 1,
        moving: q.moving,
        carrying: q.carrying,
        detail: false,
        back: q.back,
        working: q.working,
        workSwing: q.workSwing,
      });
      frame = canvas;
      this.villagerFrames.set(key, frame);
      if (this.villagerFrames.size > 1800) {
        // Drop the oldest fifth; keys are cheap to regenerate.
        let drop = 360;
        for (const oldKey of this.villagerFrames.keys()) {
          this.villagerFrames.delete(oldKey);
          drop -= 1;
          if (drop <= 0) break;
        }
      }
    }
    const scale = H / 18;
    ctx.drawImage(frame, sx - 17 * scale, sy - 31 * scale, 34 * scale, 38 * scale);
  }

  drawHumanSprite(ctx, human, sx, sy, zoom, now, selection = null) {
    const world = this.world;
    const kingdom = world.maps.kingdoms.get(human.kingdomId);
    // Gait phase advances only by actual world displacement, never wall time:
    // pausing or changing speed can never make feet slide in place.
    let stride = this.striderStates.get(human.id);
    stride = advanceStrider(stride, human.x, human.y, world.tick);
    this.striderStates.set(human.id, stride);
    if (this.striderStates.size > 1800) {
      for (const id of this.striderStates.keys()) {
        if (!world.maps.humans.get(id)?.alive) this.striderStates.delete(id);
      }
    }
    const pose = humanPose(human, stride, world.tick, this.reducedMotion);
    const child = pose.child;
    const uniform = kingdom?.color || null;
    const look = this.lookFor(human, uniform);
    if (zoom < 8) {
      // Lightweight marker at mid zoom: same palette, occupation hat silhouette
      // and feet baseline as the sprite that takes over at zoom 8.
      const H = villagerHeightPx(zoom, child);
      ctx.fillStyle = 'rgba(20,28,30,0.4)';
      ctx.beginPath();
      ctx.ellipse(sx, sy, Math.max(1.5, H * 0.26), Math.max(0.8, H * 0.1), 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = look.tunicDark;
      ctx.fillRect(sx - H * 0.18, sy - H * 0.66, Math.max(1, H * 0.36), Math.max(1.2, H * 0.66));
      ctx.fillStyle = look.tunic;
      ctx.fillRect(sx - H * 0.15, sy - H * 0.66, Math.max(0.8, H * 0.24), Math.max(1.2, H * 0.6));
      ctx.fillStyle = look.skin;
      ctx.beginPath();
      ctx.arc(sx, sy - H * 0.82, Math.max(0.9, H * 0.19), 0, Math.PI * 2);
      ctx.fill();
      if (look.headwear) {
        ctx.fillStyle = look.headwear;
        ctx.beginPath();
        ctx.ellipse(sx, sy - H * 0.92, H * (look.occupation === 'farmer' ? 0.34 : 0.22), Math.max(0.7, H * 0.1), 0, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.fillStyle = look.hair;
        ctx.beginPath();
        ctx.arc(sx, sy - H * 0.87, Math.max(0.7, H * 0.16), Math.PI, Math.PI * 2);
        ctx.fill();
      }
      return;
    }
    const H = villagerHeightPx(zoom, child);
    const carrying = pose.carrying;
    const selected = selection?.type === 'human' && selection.id === human.id;
    if (!selected && H < 9.5) {
      this.drawCachedVillagerSprite(ctx, human, sx, sy, H, pose, uniform, carrying, look);
      return;
    }
    ctx.save();
    drawVillager(ctx, human, sx, sy, H, pose.step, uniform, {
      look,
      pose,
      facing: pose.facing,
      moving: pose.moving,
      carrying,
      detail: H >= 9.5,
      back: pose.back,
      working: pose.working,
      workSwing: pose.workSwing,
    });
    ctx.restore();
  }

  drawAnimal(ctx, animal, sx, sy, zoom, now, lodOverride = null) {
    const info = ANIMAL_INFO[animal.kind] || ANIMAL_INFO.rabbit;
    const water = animal.kind === 'fish';
    if (zoom < 7) {
      ctx.fillStyle = info.color;
      const px = Math.max(2, Math.round(zoom * (info.size === 2 ? 0.72 : info.size === 1 ? 0.56 : 0.36) * 0.75));
      ctx.fillRect(Math.round(sx - px / 2), Math.round(sy - px / 2), px, Math.max(1.4, px * 0.62));
      return;
    }
    let stride = this.animalStrider.get(animal.id);
    stride = advanceStrider(stride, animal.x, animal.y, this.world.tick);
    this.animalStrider.set(animal.id, stride);
    const lod = lodOverride || animationLod(zoom);
    const animate = !this.reducedMotion && lod.animals;
    const moving = animate && stride.moving;
    const width = zoom * (water ? 0.46 : animal.kind === 'rabbit' ? 0.42 : info.size === 2 ? 0.74 : info.size === 1 ? 0.58 : 0.36);
    const phase = moving ? stride.phase * (animal.kind === 'rabbit' ? 1.15 : 0.85) : 0;
    // Fish bob follows simulation ticks so pausing freezes it and reduced motion omits it.
    const bob = water && animate ? Math.sin(this.world.tick * 0.16 + animal.id) * zoom * 0.022 : 0;
    drawAnimalSprite(ctx, animal, sx, sy, width, {
      phase,
      moving,
      facing: stride.facing === -1 ? -1 : 1,
      bob,
      detail: zoom >= 12,
    });
  }

  // -------------------------------------------------------------------------
  // Trade, settlements, effects, weather, UI overlays
  // -------------------------------------------------------------------------

  /**
   * Renders the transition-band trade decoration once into a reused
   * transparent layer canvas, so its outline and core are faded together when
   * composited below and above objects at different alphas.
   */
  renderTradeLayer(width, height, camera, now, overlay, ox, oy, zoom, selection) {
    const dpr = this.dpr || 1;
    const pixelW = Math.max(1, Math.floor(width * dpr));
    const pixelH = Math.max(1, Math.floor(height * dpr));
    if (!this.tradeLayerCanvas
      || this.tradeLayerCanvas.width !== pixelW || this.tradeLayerCanvas.height !== pixelH) {
      this.tradeLayerCanvas = document.createElement('canvas');
      this.tradeLayerCanvas.width = pixelW;
      this.tradeLayerCanvas.height = pixelH;
      this.tradeLayerCtx = this.tradeLayerCanvas.getContext('2d');
    }
    const layerCtx = this.tradeLayerCtx;
    layerCtx.setTransform(1, 0, 0, 1, 0, 0);
    layerCtx.clearRect(0, 0, pixelW, pixelH);
    layerCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.drawTrade(layerCtx, width, height, camera, now, overlay, ox, oy, zoom, selection);
  }

  /** Composites the transition trade layer at one fade alpha. */
  compositeTradeLayer(ctx, alpha, width, height) {
    if (!(alpha > 0) || !this.tradeLayerCanvas) return;
    ctx.save();
    ctx.globalAlpha *= alpha;
    ctx.drawImage(this.tradeLayerCanvas, 0, 0, width, height);
    ctx.restore();
  }

  drawTrade(ctx, width, height, camera, now, overlay, ox, oy, zoom, selection) {
    const world = this.world;
    const tradeMode = overlay === 'trade';
    if (!tradeMode && overlay !== 'natural' && overlay !== 'kingdoms') return;
    const layout = layoutTradeRoutes(world, tradeMode ? selection : null, {
      width, height, ox, oy, zoom,
    });
    if (this.fogVisible()) {
      const kept = layout.routes.filter((entry) => this.settlementKnown(entry.a, true) && this.settlementKnown(entry.b, true));
      if (kept.length !== layout.routes.length) {
        layout.routes = kept;
        layout.hasIncident = kept.some((entry) => entry.incident);
        const connected = new Set();
        for (const entry of kept) { connected.add(entry.a.id); connected.add(entry.b.id); }
        layout.nodes = layout.nodes.filter((node) => connected.has(node.settlement.id));
      }
    }
    if (!layout.routes.length) return;
    const styles = tradeMode ? tradeRouteStyles(zoom) : null;
    const weakStyle = tradeMode ? null : weakRouteStyle(zoom);

    const paintRoute = (entry, style) => {
      const { x1, y1, x2, y2, cx, cy } = entry;
      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.lineDashOffset = 0;
      const trace = () => {
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.quadraticCurveTo(cx, cy, x2, y2);
      };
      if (style.glow) {
        ctx.setLineDash([]);
        ctx.strokeStyle = style.glow;
        ctx.lineWidth = style.glowWidth;
        trace();
        ctx.stroke();
      }
      ctx.setLineDash(style.dash);
      if (style.halo) {
        ctx.strokeStyle = style.halo;
        ctx.lineWidth = style.haloWidth;
        trace();
        ctx.stroke();
      }
      ctx.strokeStyle = style.core;
      ctx.lineWidth = style.coreWidth;
      trace();
      ctx.stroke();
      ctx.restore();
    };

    if (!tradeMode) {
      // Natural/kingdoms: one quiet dashed hint per route, no dark outline,
      // independent of selection.
      for (const entry of layout.routes) paintRoute(entry, weakStyle);
      return;
    }

    if (layout.hasIncident) {
      for (const entry of layout.routes) if (!entry.incident) paintRoute(entry, styles.dim);
      for (const entry of layout.routes) if (entry.incident) paintRoute(entry, styles.strong);
    } else {
      for (const entry of layout.routes) paintRoute(entry, styles.base);
    }

    // Neutral endpoint nodes mark the settlements an active route connects.
    // They are pure relation decoration: never pickable, no direction or cargo.
    const nodePalette = TRADE_PALETTE.node;
    const metrics = tradeNodeMetrics(zoom);
    const drawNode = (node) => {
      const { settlement } = node;
      const emphasized = layout.hasIncident && node.emphasis;
      const dimmed = layout.hasIncident && !node.emphasis;
      const sx = ox + settlement.x * zoom;
      const sy = oy + settlement.y * zoom;
      const raw = world.maps.kingdoms?.get(settlement.kingdomId);
      const activeKingdom = raw && raw.active ? raw : null;
      const { color } = kingdomEmblem(activeKingdom);
      const R = emphasized ? metrics.strongR : metrics.baseR;
      ctx.save();
      ctx.setLineDash([]);
      ctx.lineDashOffset = 0;
      if (dimmed) ctx.globalAlpha *= metrics.dimAlpha;
      if (emphasized) {
        ctx.fillStyle = nodePalette.emphasisGlow;
        ctx.beginPath();
        ctx.arc(sx, sy, R + metrics.emphasisGlowOffset, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = nodePalette.emphasisHalo;
        ctx.lineWidth = metrics.emphasisHaloWidth;
        ctx.beginPath();
        ctx.arc(sx, sy, R + metrics.emphasisRingOffset, 0, Math.PI * 2);
        ctx.stroke();
        ctx.strokeStyle = nodePalette.emphasisRing;
        ctx.lineWidth = metrics.emphasisRingWidth;
        ctx.beginPath();
        ctx.arc(sx, sy, R + metrics.emphasisRingOffset, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.fillStyle = emphasized ? nodePalette.seatEmphasis : nodePalette.seat;
      ctx.beginPath();
      ctx.arc(sx, sy, R + metrics.seatOffset, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(sx, sy, R, 0, Math.PI * 2);
      ctx.fill();
      // Upper-left sun catch keeps the node in the miniature light direction.
      ctx.fillStyle = nodePalette.sunCatch;
      ctx.beginPath();
      ctx.arc(sx - R * metrics.sunOffsetX, sy - R * metrics.sunOffsetY, R * metrics.sunScale, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = emphasized ? nodePalette.rimEmphasis : nodePalette.rim;
      ctx.lineWidth = emphasized ? metrics.rimEmphasisWidth : metrics.rimWidth;
      ctx.beginPath();
      ctx.arc(sx, sy, R, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = emphasized ? nodePalette.centerEmphasis : nodePalette.center;
      ctx.beginPath();
      ctx.arc(sx, sy, Math.max(metrics.centerMin, R * metrics.centerScale), 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    };
    for (const node of layout.nodes) drawNode(node);
    void camera;
    void now;
  }

  /**
   * Moored boats are independent of trade routes: any completed harbor beside
   * water gets a boat, cached by terrain + structures revision so raising,
   * lowering or undoing terrain recomputes the water moorings.
   */
  drawHarborBoats(ctx, width, height, camera, now, overlay, ox, oy, zoom, lodOverride = null) {
    if (overlay !== 'natural' && overlay !== 'kingdoms' && overlay !== 'trade') return;
    const lod = lodOverride || animationLod(zoom);
    if (!lod.boats) return;
    let completeHarbors = 0;
    for (const settlement of this.world.settlements) {
      if (!settlement.alive) continue;
      for (const id of settlement.buildingIds) {
        const b = this.world.maps.buildings.get(id);
        if (b && b.type === 'harbor' && b.complete && !b.ruined) completeHarbors += 1;
      }
    }
    const world = this.world;
    const boatKey = `${world.seed}|${world.size}|${world.revision.terrain}|${world.revision.structures}|${completeHarbors}`;
    if (!this.boatSpots || this.boatKey !== boatKey) {
      this.boatSpots = harborBoatSpots(world);
      this.boatKey = boatKey;
    }
    this.drawHarborDocks(ctx, width, height, ox, oy, zoom);
    const animate = !this.reducedMotion && lod.boatBob;
    for (const spot of this.boatSpots) {
      const sx = ox + spot.x * zoom;
      const sy = oy + spot.y * zoom;
      if (sx < -40 || sy < -40 || sx > width + 40 || sy > height + 40) continue;
      const harbor = world.maps.buildings.get(spot.harborId);
      const harborSettlement = harbor ? world.maps.settlements.get(harbor.settlementId) : null;
      const rawKingdom = harborSettlement ? world.maps.kingdoms.get(harborSettlement.kingdomId) : null;
      const kingdom = rawKingdom && rawKingdom.active ? rawKingdom : null;
      this.drawBoat(ctx, sx, sy, zoom * 0.84, animate ? now : 0, spot.harborId, {
        animate,
        flip: Math.cos(spot.heading) < -0.2,
        shallow: spot.shallow,
        era: kingdom?.era ?? 0,
        finish: harbor ? Math.abs(harbor.id) % 3 : 0,
      });
    }
    void camera;
  }

  /** Wooden quay planks linking completed harbors to their moored water. */
  drawHarborDocks(ctx, width, height, ox, oy, zoom) {
    const world = this.world;
    if (!this.boatSpots || !this.boatSpots.length) return;
    for (const spot of this.boatSpots) {
      const b = world.maps.buildings.get(spot.harborId);
      if (!b) continue;
      const startX = ox + (b.x + 0.5) * zoom;
      const startY = oy + (b.y + 0.58) * zoom;
      const tx = ox + (spot.tileX + 0.5) * zoom;
      const ty = oy + (spot.tileY + 0.5) * zoom;
      if (Math.max(startX, tx) < -60 || Math.max(startY, ty) < -60
        || Math.min(startX, tx) > width + 60 || Math.min(startY, ty) > height + 60) continue;
      const dx = tx - (ox + (b.x + 0.5) * zoom);
      const dy = ty - (oy + (b.y + 0.5) * zoom);
      const len = Math.hypot(dx, dy);
      if (len < 0.05) continue;
      const angle = Math.atan2(dy, dx);
      ctx.save();
      ctx.translate(startX, startY);
      ctx.rotate(angle);
      const deckW = zoom * 0.34;
      const deckLen = len * 0.92 + zoom * 0.08;
      // Support shadow on water/land.
      ctx.fillStyle = 'rgba(18, 30, 34, 0.24)';
      ctx.fillRect(zoom * 0.06, deckW * 0.28, deckLen, deckW * 0.85);
      ctx.fillStyle = '#8c603c';
      ctx.fillRect(zoom * 0.02, -deckW / 2, deckLen, deckW);
      ctx.fillStyle = '#b78254';
      ctx.fillRect(zoom * 0.02, -deckW / 2, deckLen, deckW * 0.44);
      // Individual planks.
      ctx.strokeStyle = 'rgba(64, 42, 28, 0.62)';
      ctx.lineWidth = Math.max(0.8, zoom * 0.035);
      const step = zoom * 0.17;
      for (let x = zoom * 0.08; x < deckLen; x += step) {
        ctx.beginPath();
        ctx.moveTo(x, -deckW / 2);
        ctx.lineTo(x, deckW / 2);
        ctx.stroke();
      }
      // Mooring posts at the seaward end.
      ctx.fillStyle = '#5c3f2a';
      ctx.fillRect(deckLen - zoom * 0.04, -deckW * 0.62, zoom * 0.09, deckW * 0.3);
      ctx.fillRect(deckLen - zoom * 0.04, deckW * 0.32, zoom * 0.09, deckW * 0.3);
      ctx.fillStyle = '#dfc491';
      ctx.fillRect(deckLen - zoom * 0.035, -deckW * 0.6, zoom * 0.03, deckW * 0.26);
      ctx.restore();
    }
  }

  drawBoat(ctx, sx, sy, size, now, seed, opts = {}) {
    const animate = opts.animate !== false && now !== 0;
    const bob = animate ? Math.sin(now / 700 + seed) * size * 0.05 : 0;
    ctx.save();
    ctx.translate(sx, sy + bob);
    if (opts.flip) ctx.scale(-1, 1);
    drawMooredBoatArt(ctx, size, {
      era: opts.era || 0,
      finish: opts.finish || 0,
      animate,
      now,
      seed,
      shallow: Boolean(opts.shallow),
    });
    ctx.restore();
  }

  drawSettlements(ctx, width, height, camera, now, options, ox, oy, zoom) {
    const world = this.world;
    if (options.labels === false || zoom < 4.5) {
      this.lastLabels = [];
      return;
    }
    // Selected target → capitals → largest population.
    const selectedId = selectedSettlementId(world, options.selection);
    const fontFamily = "-apple-system, BlinkMacSystemFont, 'Segoe UI', system-ui, sans-serif";
    const fontSize = Math.round(clamp(zoom * 0.82, 9.5, 13) * 10) / 10;
    const subSize = Math.max(7.5, fontSize - 3.5);
    const titleFont = `700 ${fontSize}px ${fontFamily}`;
    const subFont = `700 ${subSize}px ${fontFamily}`;
    const crestW = Math.max(9, fontSize * 1.02);
    const padX = Math.max(5, fontSize * 0.52);
    const titleH = Math.round(fontSize + 8.5);
    const showSub = zoom >= 6.2;
    const subH = showSub ? Math.round(subSize + 5.5) : 0;
    const candidates = [];
    const measure = (font, text) => {
      const key = `${font}|${text}`;
      let width = this.textMeasureCache.get(key);
      if (width == null) {
        ctx.font = font;
        width = ctx.measureText(text).width;
        if (this.textMeasureCache.size > 3000) this.textMeasureCache.clear();
        this.textMeasureCache.set(key, width);
      }
      return width;
    };
    ctx.save();
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    const fogOn = this.fogVisible();
    for (const settlement of world.settlements) {
      if (!settlement.alive) continue;
      if (fogOn && !this.settlementKnown(settlement, true)) continue;
      const sx = ox + settlement.x * zoom;
      const sy = oy + settlement.y * zoom;
      if (sx < -130 || sy < -130 || sx > width + 130 || sy > height + 130) continue;
      const titleW = Math.ceil(measure(titleFont, settlement.name)) + crestW + padX * 2;
      const stage = this.stageNames?.[settlement.stage] || STAGE_KEYS[settlement.stage] || 'camp';
      const stageLabel = String(stage).toUpperCase();
      let subLabel = stageLabel;
      if (typeof this.labelDetail === 'function') {
        const detail = this.labelDetail(settlement);
        if (typeof detail === 'string' && detail.length) subLabel = detail;
      }
      const subW = showSub ? Math.ceil(measure(subFont, subLabel)) + 12 : 0;
      const isSelected = settlement.id === selectedId;
      const rank = isSelected ? 0 : (settlement.capital ? 1 : 2);
      candidates.push({
        id: settlement.id,
        settlement,
        x: sx,
        y: sy,
        w: titleW,
        h: titleH,
        subW,
        subH,
        rank,
        capital: Boolean(settlement.capital),
        population: settlement.population || 0,
        gapUp: Math.max(11, zoom * 1.45),
        gapDown: Math.max(8, zoom * 0.55),
        gapSide: Math.max(15, zoom * 1.05),
        stageLabel,
        subLabel,
      });
    }
    const insets = options.labelInsets || this.viewInsets || { top: 0, bottom: 0 };
    const placed = layoutMapLabels(candidates, {
      width, height, top: insets.top || 0, bottom: insets.bottom || 0, margin: 5, pad: 3,
    });
    const byId = new Map(candidates.map((c) => [c.id, c]));
    this.lastLabels = placed.map((p) => ({
      id: p.id,
      x: p.x,
      y: p.y,
      w: p.w,
      h: p.h,
      placement: p.placement,
      capital: p.capital,
      rank: p.rank,
      titleH,
      subH,
    }));
    for (const p of placed) {
      const cand = byId.get(p.id);
      if (!cand) continue;
      const settlement = cand.settlement;
      const kingdom = world.maps.kingdoms.get(settlement.kingdomId);
      const activeKingdom = kingdom && kingdom.active ? kingdom : null;
      const emblem = kingdomEmblem(activeKingdom);
      const color = activeKingdom?.color || '#e8d6a4';
      const selected = p.rank === 0;
      const capital = settlement.capital;
      ctx.save();
      // Connector when the label had to move away from its usual above spot.
      if (p.placement !== 'above') {
        const connector = labelConnector({
          ...p,
          anchorX: cand.x,
          anchorY: cand.y - zoom * 0.35,
          titleW: p.titleW,
          titleH: p.titleH,
        });
        if (connector) {
          ctx.strokeStyle = 'rgba(244, 226, 178, 0.42)';
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(connector.x1, connector.y1);
          ctx.lineTo(connector.x2, connector.y2);
          ctx.stroke();
          ctx.fillStyle = 'rgba(244, 226, 178, 0.6)';
          ctx.beginPath();
          ctx.arc(connector.x2, connector.y2, 1.4, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      // Pill shadow + body.
      const radius = p.titleH / 2;
      ctx.fillStyle = 'rgba(3, 12, 15, 0.34)';
      roundRectPath(ctx, p.x + 1.5, p.y + 2.5, p.titleW, p.titleH, radius);
      ctx.fill();
      ctx.fillStyle = selected ? 'rgba(24, 36, 28, 0.93)' : 'rgba(7, 22, 26, 0.86)';
      roundRectPath(ctx, p.x, p.y, p.titleW, p.titleH, radius);
      ctx.fill();
      if (selected) {
        ctx.strokeStyle = 'rgba(255, 224, 130, 0.3)';
        ctx.lineWidth = 4.5;
        roundRectPath(ctx, p.x, p.y, p.titleW, p.titleH, radius);
        ctx.stroke();
      }
      ctx.strokeStyle = selected || capital
        ? 'rgba(248, 218, 128, 0.95)'
        : options.overlay === 'kingdoms' ? color : 'rgba(230, 206, 146, 0.4)';
      ctx.lineWidth = selected ? 1.7 : capital ? 1.35 : options.overlay === 'kingdoms' ? 1.3 : 1;
      roundRectPath(ctx, p.x + 0.5, p.y + 0.5, p.titleW - 1, p.titleH - 1, radius - 0.5);
      ctx.stroke();
      // Crest shield.
      const cr = Math.max(3.4, fontSize * 0.34);
      const cx = p.x + padX + cr;
      const cy = p.y + p.titleH / 2;
      drawCrestShield(ctx, cx, cy, cr, cr * 1.14, emblem, {
        gold: capital, simple: zoom < 8.5, pattern: zoom >= 12,
      });
      // Name.
      ctx.font = titleFont;
      ctx.fillStyle = capital ? '#ffeab0' : '#f7eed8';
      ctx.fillText(settlement.name, p.x + padX + crestW, p.y + p.titleH / 2 + 0.7);
      // Stage pill.
      if (showSub && p.subW > 0) {
        const sx0 = Math.round(p.x + (p.titleW - p.subW) / 2);
        const sy0 = Math.round(p.y + p.titleH + 3);
        ctx.fillStyle = 'rgba(7, 22, 26, 0.68)';
        roundRectPath(ctx, sx0, sy0, p.subW, p.subH, p.subH / 2);
        ctx.fill();
        ctx.strokeStyle = selected || capital ? 'rgba(248, 218, 128, 0.36)' : 'rgba(230, 206, 146, 0.22)';
        ctx.lineWidth = 0.8;
        roundRectPath(ctx, sx0 + 0.4, sy0 + 0.4, p.subW - 0.8, p.subH - 0.8, (p.subH - 0.8) / 2);
        ctx.stroke();
        ctx.font = subFont;
        ctx.fillStyle = 'rgba(244, 234, 208, 0.88)';
        ctx.textAlign = 'center';
        if ((settlement.siege || 0) > 0 && p.subW > 0) {
          const frac = Math.max(0, Math.min(1, settlement.siege / 100));
          ctx.save();
          roundRectPath(ctx, sx0, sy0, p.subW, p.subH, p.subH / 2);
          ctx.clip();
          ctx.fillStyle = 'rgba(255, 112, 86, 0.34)';
          ctx.fillRect(sx0, sy0, p.subW * frac, p.subH);
          ctx.restore();
          ctx.fillStyle = 'rgba(255, 226, 214, 0.96)';
        }
        ctx.fillText(cand.subLabel, sx0 + p.subW / 2, sy0 + p.subH / 2 + 0.6);
        ctx.textAlign = 'left';
      }
      ctx.restore();
    }
    ctx.restore();
    void now;
  }

  /** Campaign name plates: population, name, current work, and the units inside the city. */
  drawCityPlates(ctx, width, height, scene) {
    const world = this.world;
    const { options, ox, oy, zoom } = scene;
    const fogOn = this.fogVisible();
    const font = "-apple-system, BlinkMacSystemFont, system-ui, 'Apple SD Gothic Neo', 'Noto Sans KR', sans-serif";
    const titleFont = `700 14px ${font}`;
    const subFont = `600 12px ${font}`;
    const badgeR = 11;
    const badgeStep = 32;
    const showPlates = options.labels !== false && zoom >= 4.5;
    const selectedCity = selectedSettlementId(world, options.selection);
    const selectedUnit = scene.unitOverlay?.selectedUnitId || 0;
    const garrisons = new Map();
    for (const unit of world.units || []) {
      const city = cityOfUnit(world, unit);
      if (!city || this.unitAnimations.has(unit.id) || (fogOn && fogStateAt(world, unit.x, unit.y) !== 2)) continue;
      if (!garrisons.has(city.id)) garrisons.set(city.id, []);
      garrisons.get(city.id).push(unit);
    }
    const measure = (fontName, text) => {
      ctx.font = fontName;
      return Math.ceil(ctx.measureText(text).width);
    };
    ctx.save();
    ctx.textBaseline = 'middle';
    const cities = [];
    for (const settlement of world.settlements) {
      if (!settlement.alive || (fogOn && !this.settlementKnown(settlement, true))) continue;
      const x = ox + settlement.x * zoom;
      const y = oy + settlement.y * zoom;
      if (x < -130 || y < -130 || x > width + 130 || y > height + 130) continue;
      const units = garrisons.get(settlement.id) || [];
      const pop = String(Math.round(settlement.population || 0));
      const popW = Math.max(24, measure(titleFont, pop) + 12);
      const name = settlement.capital ? `★ ${settlement.name}` : settlement.name;
      const sub = (zoom >= 6.2 && this.labelDetail?.(settlement)) || '';
      const plateW = Math.max(popW + measure(titleFont, name) + 16, sub ? measure(subFont, sub) + 16 : 0);
      const siege = Math.min(100, settlement.siege || 0);
      cities.push({
        id: settlement.id, settlement, x, y, units, pop, popW, name, sub, siege, plateW,
        w: plateW + (units.length ? 6 + units.length * badgeStep : 0),
        h: sub ? 44 : 24,
        rank: settlement.id === selectedCity ? 0 : settlement.capital ? 1 : 2,
        capital: Boolean(settlement.capital),
        population: settlement.population || 0,
        gapUp: Math.max(11, zoom * 1.45), gapDown: Math.max(8, zoom * 0.55), gapSide: Math.max(15, zoom * 1.05),
      });
    }
    const insets = options.labelInsets || this.viewInsets || { top: 0, bottom: 0 };
    const placed = new Map((showPlates ? layoutMapLabels(cities, {
      width, height, top: insets.top || 0, bottom: insets.bottom || 0, margin: 5, pad: 4,
    }) : []).map((label) => [label.id, label]));
    if (scene.live) {
      this.lastLabels = [...placed.values()].map((label) => ({
        id: label.id, x: label.x, y: label.y, w: label.w, h: label.h,
        placement: label.placement, capital: label.capital, rank: label.rank, titleH: label.titleH, subH: 0,
      }));
    }
    for (const city of cities) {
      const label = placed.get(city.id);
      const color = world.maps.kingdoms.get(city.settlement.kingdomId)?.color || '#c9a55a';
      let badgeX = city.x - ((city.units.length - 1) * badgeStep) / 2;
      let badgeY = city.y - zoom * 0.9;
      if (label) {
        const { x, y } = label;
        ctx.fillStyle = MAP_COLORS.casing;
        roundRectPath(ctx, x, y, city.plateW, city.h, 4);
        ctx.fill();
        ctx.save();
        ctx.clip();
        ctx.fillStyle = color;
        ctx.fillRect(x, y, city.popW, 24);
        if (city.siege > 0) {
          ctx.fillStyle = MAP_COLORS.attack;
          ctx.fillRect(x, y + city.h - 3, city.plateW * city.siege / 100, 3);
        }
        ctx.restore();
        ctx.strokeStyle = label.rank === 0 ? MAP_COLORS.route : color;
        ctx.lineWidth = label.rank === 0 ? 2.5 : 1.5;
        roundRectPath(ctx, x, y, city.plateW, city.h, 4);
        ctx.stroke();
        ctx.textAlign = 'center';
        ctx.font = titleFont;
        ctx.fillStyle = symbolColor(color);
        ctx.fillText(city.pop, x + city.popW / 2, y + 12.5);
        ctx.textAlign = 'left';
        ctx.fillStyle = '#fffaee';
        ctx.fillText(city.name, x + city.popW + 8, y + 12.5);
        if (city.sub) {
          ctx.font = subFont;
          ctx.fillStyle = city.siege > 0 ? MAP_COLORS.attack : '#cdbe9c';
          ctx.fillText(city.sub, x + 8, y + 33.5);
        }
        badgeX = x + city.plateW + 6 + badgeStep / 2;
        badgeY = y + 12;
      }
      for (const unit of city.units) {
        drawUnitBadge(ctx, badgeX, badgeY, badgeR, color, unit.type, {
          own: unit.kingdomId === world.campaign.kingdomId, selected: unit.id === selectedUnit,
        });
        drawUnitHealth(ctx, unit, badgeX, badgeY + badgeR + 5, 22);
        if (scene.live) this.unitBadges.push({ id: unit.id, x: badgeX, y: badgeY });
        badgeX += badgeStep;
      }
    }
    ctx.restore();
  }

  drawFires(ctx, width, height, camera, now, ox, oy, zoom) {
    const fires = this.world.fires;
    if (!fires || !fires.length) return;
    const worldSize = this.world.size;
    const time = this.reducedMotion ? 0 : now;
    const seed = this.world.seed | 0;
    // Group 8-connected burning tiles into coherent fire fronts. Each front
    // keeps one soft ground glow restricted to its burning bounds, draws real
    // burning-tile fronts at near zoom and simplifies to extent + hot center
    // at far zoom. Only tiles present in world.fires contribute.
    const lookup = new Map();
    const entries = [];
    for (let i = 0; i < fires.length; i += 1) {
      const fire = fires[i];
      const fx = Math.floor(fire.x);
      const fy = Math.floor(fire.y);
      const key = fx * (worldSize + 2) + fy;
      lookup.set(key, entries.length);
      entries.push({ fire, fx, fy, cluster: -1, neighbors: 0 });
    }
    const clusters = [];
    const stack = [];
    for (let i = 0; i < entries.length; i += 1) {
      const seedEntry = entries[i];
      if (seedEntry.cluster >= 0) continue;
      const cid = clusters.length;
      const members = [];
      seedEntry.cluster = cid;
      stack.push(seedEntry);
      while (stack.length) {
        const cur = stack.pop();
        members.push(cur);
        let neighbors = 0;
        for (let dy = -1; dy <= 1; dy += 1) {
          for (let dx = -1; dx <= 1; dx += 1) {
            if (!dx && !dy) continue;
            const nKey = (cur.fx + dx) * (worldSize + 2) + (cur.fy + dy);
            const ni = lookup.get(nKey);
            if (ni == null) continue;
            neighbors += 1;
            const other = entries[ni];
            if (other.cluster < 0) {
              other.cluster = cid;
              stack.push(other);
            }
          }
        }
        cur.neighbors = neighbors;
      }
      let sxSum = 0;
      let sySum = 0;
      let minSX = Infinity;
      let maxSX = -Infinity;
      let minSY = Infinity;
      let maxSY = -Infinity;
      for (const m of members) {
        const sx = ox + (m.fx + 0.5) * zoom;
        const sy = oy + (m.fy + 0.5) * zoom;
        m.sx = sx;
        m.sy = sy;
        sxSum += sx;
        sySum += sy;
        if (sx < minSX) minSX = sx;
        if (sx > maxSX) maxSX = sx;
        if (sy < minSY) minSY = sy;
        if (sy > maxSY) maxSY = sy;
      }
      clusters.push({
        members,
        cx: sxSum / members.length,
        cy: sySum / members.length,
        minSX, maxSX, minSY, maxSY,
        id: cid,
      });
    }
    clusters.sort((a, b) => a.cy - b.cy || a.cx - b.cx);
    const near = zoom >= 8.5;
    let smokeBudget = 64;
    const drawNearTongue = (bx, by, hgt, wid, lean, outer, mid, inner, innerH, asym, curl) => {
      const lw = wid * asym;
      const rw = wid * (1 - asym);
      ctx.fillStyle = outer;
      ctx.beginPath();
      ctx.moveTo(bx - lw, by);
      ctx.bezierCurveTo(bx - lw * 1.08, by - hgt * 0.3, bx - lw * 0.35 + lean * 0.3, by - hgt * 0.58, bx + lean, by - hgt);
      ctx.bezierCurveTo(bx + rw * 0.26 + lean * 0.72 + curl * wid, by - hgt * 0.55, bx + rw * 0.92, by - hgt * 0.3, bx + rw, by);
      ctx.quadraticCurveTo(bx + rw * 0.55, by + hgt * 0.09, bx + rw * 0.2, by + hgt * 0.055);
      ctx.lineTo(bx - lw * 0.3, by + hgt * 0.045);
      ctx.quadraticCurveTo(bx - lw * 0.72, by + hgt * 0.07, bx - lw, by);
      ctx.closePath();
      ctx.fill();
      if (!mid) return;
      const mh = hgt * (0.62 + asym * 0.06);
      const ml = lw * 0.58;
      const mr = rw * 0.64;
      ctx.fillStyle = mid;
      ctx.beginPath();
      ctx.moveTo(bx - ml, by + hgt * 0.02);
      ctx.bezierCurveTo(bx - ml * 1.06, by - mh * 0.3, bx - ml * 0.15 + lean * 0.4, by - mh * 0.58, bx + lean * 0.9, by - mh);
      ctx.bezierCurveTo(bx + mr * 0.34 + lean * 0.7 + curl * wid * 0.5, by - mh * 0.5, bx + mr * 0.95, by - mh * 0.26, bx + mr, by + hgt * 0.015);
      ctx.quadraticCurveTo(bx + mr * 0.45, by + hgt * 0.065, bx + mr * 0.12, by + hgt * 0.04);
      ctx.closePath();
      ctx.fill();
      if (!inner || innerH <= 0.02) return;
      const ih = hgt * innerH;
      const iw = wid * 0.24;
      ctx.fillStyle = inner;
      ctx.beginPath();
      ctx.moveTo(bx - iw * 0.5, by + hgt * 0.015);
      ctx.quadraticCurveTo(bx - iw * 0.34, by - ih * 0.48, bx + lean * 0.62, by - ih);
      ctx.quadraticCurveTo(bx + iw * 0.46 + curl * iw * 0.3, by - ih * 0.36, bx + iw * 0.42, by - ih * 0.04);
      ctx.closePath();
      ctx.fill();
    };
    ctx.save();
    for (const cluster of clusters) {
      const margin = zoom * (near ? 4.5 : 2.8);
      if (cluster.maxSX < -margin || cluster.maxSY < -margin
        || cluster.minSX > width + margin || cluster.minSY > height + margin) continue;
      const coreMembers = cluster.members.filter((m) => m.neighbors >= 3);
      const pool = coreMembers.length ? coreMembers : cluster.members;
      let poolCx = 0;
      let poolCy = 0;
      for (const m of pool) { poolCx += m.sx; poolCy += m.sy; }
      poolCx /= pool.length;
      poolCy /= pool.length;
      // Representative anchor is always an actual connected burning tile, so
      // hollow rings/U-shaped fronts never put their brightest light in water.
      let anchor = pool[0];
      let bestAnchorDist = Infinity;
      for (const m of pool) {
        const dx = m.sx - poolCx;
        const dy = m.sy - poolCy;
        const d = dx * dx + dy * dy;
        if (d + 1e-6 < bestAnchorDist || (Math.abs(d - bestAnchorDist) <= 1e-6
          && (m.fy < anchor.fy || (m.fy === anchor.fy && m.fx < anchor.fx)))) {
          bestAnchorDist = d;
          anchor = m;
        }
      }
      // Batched soft glow on actual burning tiles only.
      ctx.fillStyle = 'rgba(244, 112, 42, 0.14)';
      ctx.beginPath();
      for (const m of cluster.members) {
        const core = clamp((m.neighbors - 1) / 4.5, 0, 1);
        const r = zoom * (0.55 + core * 0.18);
        ctx.moveTo(m.sx + r, m.sy);
        ctx.arc(m.sx, m.sy, r, 0, Math.PI * 2);
      }
      ctx.fill();
      // One radial halo per connected front, anchored on an actual burning tile.
      const glowR = zoom * (0.95 + Math.min(2.6, anchor.neighbors * 0.22));
      ctx.save();
      ctx.translate(anchor.sx, anchor.sy);
      const glow = ctx.createRadialGradient(0, 0, Math.min(glowR * 0.16, zoom * 0.28), 0, 0, glowR);
      glow.addColorStop(0, 'rgba(255, 152, 64, 0.2)');
      glow.addColorStop(0.55, 'rgba(242, 106, 40, 0.085)');
      glow.addColorStop(1, 'rgba(242, 106, 40, 0)');
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(0, 0, glowR, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      if (!near) {
        // Far LOD: simplified burn extent (actual burning tiles) + representative
        // flames and smoke anchored on actual burning tiles of the front.
        ctx.beginPath();
        for (const m of cluster.members) {
          const core = clamp((m.neighbors - 1) / 4.5, 0, 1);
          const r = zoom * (0.25 + core * 0.08);
          ctx.moveTo(m.sx + r, m.sy);
          ctx.arc(m.sx, m.sy, r, 0, Math.PI * 2);
        }
        ctx.fillStyle = 'rgba(218, 88, 36, 0.34)';
        ctx.fill();
        ctx.beginPath();
        for (const m of cluster.members) {
          if (m.neighbors < 3) continue;
          const r = zoom * 0.14;
          ctx.moveTo(m.sx + r, m.sy);
          ctx.arc(m.sx, m.sy, r, 0, Math.PI * 2);
        }
        ctx.fillStyle = 'rgba(255, 176, 84, 0.45)';
        ctx.fill();
        const sizeFactor = clamp(Math.sqrt(cluster.members.length) * 0.16, 0.35, 1.15);
        const fh = zoom * (0.7 + sizeFactor * 0.9);
        const fw = zoom * (0.38 + sizeFactor * 0.25);
        const flicker = Math.sin(time / 190 + cluster.id * 1.7) * 0.1;
        const drawFarFlame = (fx, baseY, fscale, outer, mid, inner) => {
          const h = fh * fscale;
          const w = fw * fscale;
          const lean = w * (0.16 + flicker * 0.4);
          ctx.fillStyle = outer;
          ctx.beginPath();
          ctx.moveTo(fx - w * 0.55, baseY);
          ctx.bezierCurveTo(fx - w * 0.45, baseY - h * 0.28, fx + lean * 0.3 - w * 0.16, baseY - h * 0.58, fx + lean, baseY - h);
          ctx.bezierCurveTo(fx + w * 0.18 + lean * 0.5, baseY - h * 0.5, fx + w * 0.62, baseY - h * 0.24, fx + w * 0.52, baseY);
          ctx.closePath();
          ctx.fill();
          ctx.fillStyle = mid;
          ctx.beginPath();
          ctx.moveTo(fx - w * 0.3, baseY - zoom * 0.01);
          ctx.bezierCurveTo(fx - w * 0.22, baseY - h * 0.28, fx + lean * 0.4 - w * 0.1, baseY - h * 0.48, fx + lean * 0.78, baseY - h * 0.72);
          ctx.bezierCurveTo(fx + w * 0.2, baseY - h * 0.38, fx + w * 0.34, baseY - h * 0.18, fx + w * 0.3, baseY - zoom * 0.01);
          ctx.closePath();
          ctx.fill();
          ctx.fillStyle = inner;
          ctx.beginPath();
          ctx.moveTo(fx - w * 0.13, baseY - zoom * 0.02);
          ctx.quadraticCurveTo(fx - w * 0.1, baseY - h * 0.24, fx + lean * 0.55, baseY - h * 0.42);
          ctx.quadraticCurveTo(fx + w * 0.16, baseY - h * 0.2, fx + w * 0.12, baseY - zoom * 0.03);
          ctx.closePath();
          ctx.fill();
        };
        const adjacent = cluster.members
          .filter((m) => m !== anchor && Math.abs(m.fx - anchor.fx) <= 1 && Math.abs(m.fy - anchor.fy) <= 1)
          .sort((a, b) => (b.neighbors - a.neighbors) || (a.fx - b.fx) || (a.fy - b.fy));
        const flames = [{ m: anchor, scale: 1, palette: ['#bf3c1f', '#ef832b', '#ffd88c'] }];
        if (adjacent.length) {
          flames.push({ m: adjacent[0], scale: 0.72, palette: ['#c44020', '#e67326', '#ffcf78'] });
          if (adjacent[1]) flames.push({ m: adjacent[1], scale: 0.62, palette: ['#b8381e', '#e67326', '#ffcf78'] });
        } else {
          // Single burning tile: side tongues stay within its footprint.
          flames.push({ m: anchor, x: anchor.sx - fw * 0.28, scale: 0.62, palette: ['#b8381e', '#e67326', '#ffcf78'] });
          flames.push({ m: anchor, x: anchor.sx + fw * 0.27, scale: 0.56, palette: ['#c44020', '#e67326', '#ffcf78'] });
        }
        for (const f of flames) {
          drawFarFlame(f.x != null ? f.x : f.m.sx, f.m.sy + zoom * 0.12, f.scale, f.palette[0], f.palette[1], f.palette[2]);
        }
        if (!this.reducedMotion && smokeBudget > 0 && cluster.members.length >= 4) {
          const puffs = Math.min(smokeBudget, 3);
          for (let k = 0; k < puffs; k += 1) {
            const rise = (((time / 3800) + k * 0.29 + cluster.id * 0.17) % 1 + 1) % 1;
            const pxx = anchor.sx + rise * zoom * (1.1 + k * 0.35);
            const pyy = anchor.sy - zoom * (0.35 + rise * 1.4);
            const rx = zoom * (0.3 + rise * 0.7);
            const ry = zoom * (0.16 + rise * 0.22) * (1 - rise * 0.2);
            ctx.fillStyle = `rgba(88, 82, 78, ${(0.2 * (1 - rise)).toFixed(3)})`;
            ctx.beginPath();
            ctx.ellipse(pxx, pyy, rx, ry, 0.22, 0, Math.PI * 2);
            ctx.fill();
          }
          smokeBudget -= puffs;
        }
        continue;
      }

      // Near LOD: flame bases, asymmetric tongues, small ember bundle, tapered smoke.
      const flameTiles = fireFrontFlameTiles(cluster.members);
      const tongues = [];
      const bases = [];
      const interiorEmbers = [];
      let emberCount = 0;
      for (const m of flameTiles) {
        const { fx, fy, sx, sy, neighbors } = m;
        const core = clamp((neighbors - 1) / 4.5, 0, 1);
        const h = hash2(fx + 1, fy + 3, seed + 743);
        const h2 = hash2(fx + 17, fy + 9, seed + 747);
        const h3 = hash2(fx + 5, fy + 21, seed + 751);
        const intensity = clamp(Number(m.fire.intensity) || 1, 0.5, 1.5);
        bases.push({ sx, sy, width: zoom * (0.25 + h2 * 0.11) });
        const count = neighbors <= 3 && h2 > 0.35 ? 2 : 1;
        for (let k = 0; k < count; k += 1) {
          const kk = k * 9;
          const jx = (hash2(fx + kk + 2, fy + kk + 7, seed + 761) - 0.5) * zoom * 0.58;
          const jy = (hash2(fx + kk + 4, fy + kk + 3, seed + 763) - 0.5) * zoom * 0.24;
          const baseY = sy + zoom * 0.12 + jy + (k === 1 ? zoom * 0.05 : 0);
          const baseX = sx + jx + (k === 1 ? (h - 0.5) * zoom * 0.24 : 0);
          const phase = time / 210 * (0.72 + intensity * 0.25) + fx * 1.7 + fy * 1.1 + (h + k * 0.4) * 6.28;
          const sway = Math.sin(phase) * zoom * (0.035 + h3 * 0.045) + zoom * 0.035 * (0.5 + h3);
          const hgt = zoom * (0.4 + core * 0.17 + hash2(fx + kk + 8, fy + kk + 5, seed + 767) * 0.3)
            * (0.86 + intensity * 0.16);
          const wid = zoom * (0.34 + hash2(fx + kk + 6, fy + kk + 9, seed + 769) * 0.21 + core * 0.07);
          const lean = ((hash2(fx + kk + 9, fy + kk + 1, seed + 775) - 0.5) * 0.55) * wid + sway;
          const asym = 0.27 + h * 0.2;
          const hot = core > 0.18 && h3 > 0.26 && k === 0;
          tongues.push({
            baseY,
            baseX,
            hgt: hgt * (k === 1 ? 0.82 : 1),
            wid: wid * (k === 1 ? 0.82 : 1),
            lean,
            asym,
            curl: (h2 - 0.5) * 0.44,
            outer: neighbors <= 3 ? (k === 0 ? '#c44020' : '#b6381e') : (h3 > 0.45 ? '#bd3c20' : '#ac341d'),
            mid: h3 > 0.5 ? '#ef832b' : '#e67326',
            inner: hot ? '#ffd382' : null,
            innerH: hot ? 0.18 + core * 0.08 + h3 * 0.04 : 0,
          });
        }
        const emberPhase = time / 420 + h * 9.3 + fx * 0.7;
        const ember = (emberPhase % 1 + 1) % 1;
        if (neighbors <= 5 && h2 > 0.52 && ember > 0.55 && emberCount < 12) {
          m.ember = { rise: (ember - 0.55) / 0.45, ox: (h2 - 0.5) * zoom * 0.55 };
          emberCount += 1;
        } else {
          m.ember = null;
        }
      }
      for (const m of cluster.members) {
        if (m.neighbors < 6) continue;
        const h = hash2(m.fx + 3, m.fy + 11, seed + 773);
        if (h < 0.46) continue;
        interiorEmbers.push({ x: m.sx + (h - 0.5) * zoom * 0.4, y: m.sy + zoom * 0.02, r: Math.max(0.7, zoom * 0.035) });
      }
      if (bases.length) {
        ctx.fillStyle = 'rgba(40, 20, 16, 0.32)';
        ctx.beginPath();
        for (const b of bases) {
          ctx.moveTo(b.sx + b.width, b.sy + zoom * 0.12);
          ctx.ellipse(b.sx, b.sy + zoom * 0.12, b.width, zoom * 0.095, 0, 0, Math.PI * 2);
        }
        ctx.fill();
        ctx.fillStyle = 'rgba(244, 118, 46, 0.42)';
        ctx.beginPath();
        for (const b of bases) {
          ctx.moveTo(b.sx + b.width * 0.62, b.sy + zoom * 0.11);
          ctx.ellipse(b.sx, b.sy + zoom * 0.11, b.width * 0.62, zoom * 0.055, 0, 0, Math.PI * 2);
        }
        ctx.fill();
      }
      if (interiorEmbers.length) {
        ctx.fillStyle = 'rgba(255, 172, 86, 0.36)';
        ctx.beginPath();
        for (const e of interiorEmbers) {
          ctx.moveTo(e.x + e.r, e.y);
          ctx.arc(e.x, e.y, e.r, 0, Math.PI * 2);
        }
        ctx.fill();
      }
      tongues.sort((a, b) => a.baseY - b.baseY);
      for (const t of tongues) {
        drawNearTongue(t.baseX, t.baseY, t.hgt, t.wid, t.lean, t.outer, t.mid, t.inner, t.innerH, t.asym, t.curl);
      }
      const emberSources = cluster.members.filter((m) => m.ember);
      if (emberSources.length) {
        ctx.fillStyle = 'rgba(255, 204, 114, 0.82)';
        ctx.beginPath();
        for (const m of emberSources) {
          const { rise, ox: ex } = m.ember;
          const ex1 = m.sx + ex + rise * zoom * 0.56;
          const ey1 = m.sy - zoom * (0.4 + rise * 1.08);
          const r1 = Math.max(0.8, zoom * 0.034 * (1 - rise * 0.35));
          ctx.moveTo(ex1 + r1, ey1);
          ctx.arc(ex1, ey1, r1, 0, Math.PI * 2);
          if (rise < 0.55) {
            const r2 = r1 * 0.62;
            const ex2 = ex1 - zoom * 0.11 - rise * zoom * 0.1;
            const ey2 = ey1 + zoom * 0.12;
            ctx.moveTo(ex2 + r2, ey2);
            ctx.arc(ex2, ey2, r2, 0, Math.PI * 2);
          }
        }
        ctx.fill();
      }
      if (!this.reducedMotion && smokeBudget > 0) {
        const coreMembers = cluster.members.filter((m) => m.neighbors >= 2);
        const sources = coreMembers.length ? coreMembers : cluster.members;
        const sourceCount = Math.min(smokeBudget >= 12 && sources.length > 1 ? 2 : 1, sources.length);
        const perSource = sourceCount > 1 ? 6 : 9;
        const cycle = ((time / 4200) % 1 + 1) % 1;
        for (let s = 0; s < sourceCount; s += 1) {
          const src = sources[(s * 7 + cluster.id * 3) % sources.length];
          const h = hash2(src.fx + s * 5, src.fy + cluster.id * 7, seed + 751);
          for (let j = 0; j < perSource; j += 1) {
            const rise = (((j / perSource) + cycle) % 1 + 1) % 1;
            const envelope = Math.pow(Math.sin(Math.PI * rise), 0.7);
            const alpha = 0.24 * envelope * (0.68 + h * 0.32);
            if (alpha < 0.012) continue;
            const wind = rise * zoom * (0.95 + h * 0.55);
            const pxx = src.sx + wind + Math.sin(time / 1500 + rise * 5 + s * 2.1) * zoom * 0.16;
            const pyy = src.sy - zoom * (0.28 + rise * 3.15);
            const rx = zoom * (0.22 + rise * 0.5) * (0.9 + h * 0.2);
            const ry = zoom * (0.13 + Math.sin(Math.PI * rise) * 0.12) * (0.9 + h * 0.2);
            ctx.fillStyle = rise < 0.35
              ? `rgba(86, 78, 72, ${alpha.toFixed(3)})`
              : `rgba(78, 78, 80, ${alpha.toFixed(3)})`;
            ctx.beginPath();
            ctx.ellipse(pxx, pyy, rx, ry, 0.2 + rise * 0.18, 0, Math.PI * 2);
            ctx.fill();
          }
        }
        smokeBudget -= sourceCount * perSource;
      }
    }
    ctx.restore();
    void camera;
  }

  drawEffects(ctx, width, height, camera, now, ox, oy, zoom) {
    const tick = this.world.tick;
    const time = this.reducedMotion ? 0 : now;
    for (const effect of this.world.effects) {
      const span = Math.max(1, effect.until - effect.started);
      const age = Math.max(0, Math.min(1, (tick - effect.started) / span));
      if (age >= 1) continue;
      const sx = ox + effect.x * zoom;
      const sy = oy + effect.y * zoom;
      const pad = Math.max(90, zoom * ((effect.radius || 0) + 3));
      if (sx < -pad || sy < -pad || sx > width + pad || sy > height + pad) continue;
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
      } else if (effect.type === 'meteor') {
        const seed = (effect.id || 0) * 131 + 17;
        const R = zoom * clamp(effect.radius || 5, 2, 12) * 0.5;
        const fade = Math.max(0, 1 - age);
        ctx.save();
        // Local afterglow at the impact point (no full-screen flash).
        const glowR = R * (0.82 + age * 0.28);
        const glow = ctx.createRadialGradient(sx, sy, Math.min(glowR * 0.08, zoom * 0.24), sx, sy, glowR);
        const glowA = Math.pow(fade, 0.95);
        glow.addColorStop(0, `rgba(255, 206, 120, ${(0.56 * glowA).toFixed(3)})`);
        glow.addColorStop(0.28, `rgba(244, 126, 54, ${(0.36 * glowA).toFixed(3)})`);
        glow.addColorStop(0.62, `rgba(196, 74, 32, ${(0.14 * glowA).toFixed(3)})`);
        glow.addColorStop(1, 'rgba(196, 74, 32, 0)');
        ctx.fillStyle = glow;
        ctx.beginPath();
        ctx.arc(sx, sy, glowR, 0, Math.PI * 2);
        ctx.fill();
        // Curved tapering meteor tail (fades quickly after the strike).
        const tailLife = clamp(1 - age / 0.4, 0, 1);
        if (tailLife > 0.02) {
          const headR = zoom * (0.3 + 0.04 * (1 - age));
          const ux = -0.84;
          const uy = -0.542;
          const px = 0.542;
          const py = -0.84;
          const L = Math.max(zoom * 1.15, R * 1.12 * (0.5 + tailLife * 0.5));
          const w0 = headR * 0.95 * tailLife;
          const bend = L * 0.075;
          const tx = sx + ux * L;
          const ty = sy + uy * L;
          const cx1 = sx + ux * L * 0.52 + px * bend;
          const cy1 = sy + uy * L * 0.52 + py * bend;
          const cx2 = sx + ux * L * 0.5 - px * bend * 0.45;
          const cy2 = sy + uy * L * 0.5 - py * bend * 0.45;
          const tail = ctx.createLinearGradient(sx, sy, tx, ty);
          tail.addColorStop(0, `rgba(255, 232, 178, ${(0.72 * tailLife).toFixed(3)})`);
          tail.addColorStop(0.42, `rgba(255, 144, 60, ${(0.46 * tailLife).toFixed(3)})`);
          tail.addColorStop(1, 'rgba(182, 68, 30, 0)');
          ctx.fillStyle = tail;
          ctx.beginPath();
          ctx.moveTo(sx + px * w0, sy + py * w0);
          ctx.quadraticCurveTo(cx1 + px * w0 * 0.42, cy1 + py * w0 * 0.42, tx, ty);
          ctx.quadraticCurveTo(cx2 - px * w0 * 0.12, cy2 - py * w0 * 0.12, sx - px * w0, sy - py * w0);
          ctx.closePath();
          ctx.fill();
          const coreW = w0 * 0.3;
          ctx.fillStyle = `rgba(255, 250, 222, ${(0.62 * tailLife).toFixed(3)})`;
          ctx.beginPath();
          ctx.moveTo(sx + px * coreW, sy + py * coreW);
          ctx.quadraticCurveTo(cx1 + px * coreW * 0.5, cy1 + py * coreW * 0.5, tx, ty);
          ctx.quadraticCurveTo(cx2 - px * coreW * 0.15, cy2 - py * coreW * 0.15, sx - px * coreW, sy - py * coreW);
          ctx.closePath();
          ctx.fill();
        }
        // Impact dust ring + warm dust puffs (deterministic, local to R).
        // Reduced motion freezes the decorative dust geometry at a fixed phase
        // while the stage fade still follows the real effect age.
        const decorAge = this.reducedMotion ? 0.45 : age;
        const dustT = clamp(age / 0.78, 0, 1);
        const motionT = clamp(decorAge / 0.78, 0, 1);
        if (dustT < 1) {
          const dustA = Math.pow(1 - dustT, 0.95);
          const dustBurst = 0.55 + 0.45 * clamp(age * 6, 0, 1);
          ctx.strokeStyle = `rgba(182, 136, 94, ${(0.32 * dustA * dustBurst).toFixed(3)})`;
          ctx.lineWidth = Math.max(1, zoom * 0.045);
          ctx.beginPath();
          ctx.ellipse(sx, sy + R * 0.12, R * (0.22 + motionT * 0.88), R * (0.15 + motionT * 0.48), 0, 0, Math.PI * 2);
          ctx.stroke();
          const puffs = effectAngles(seed, 16);
          for (let i = 0; i < puffs.length; i += 1) {
            const p = puffs[i];
            const dist = R * (0.12 + p.length * (0.16 + motionT * 0.7));
            const pxp = sx + Math.cos(p.angle) * dist;
            const pyp = sy + Math.sin(p.angle) * dist * 0.62 - R * motionT * (0.05 + (i % 3) * 0.03);
            const pr = R * (0.13 + p.width * 0.14) * (0.45 + motionT * 0.75);
            const pa = dustA * dustBurst * (0.32 + (i % 4) * 0.055);
            ctx.fillStyle = i % 3 === 0
              ? `rgba(158, 116, 82, ${pa.toFixed(3)})`
              : `rgba(104, 90, 80, ${pa.toFixed(3)})`;
            ctx.beginPath();
            ctx.ellipse(pxp, pyp, pr, pr * 0.66, p.angle * 0.35, 0, Math.PI * 2);
            ctx.fill();
          }
        }
        // Hot core / persistent smoldering afterglow.
        const coreR = zoom * (0.42 - age * 0.12);
        const coreLife = Math.max(0, 1 - age * 1.35);
        if (coreR > 0.2 && coreLife > 0) {
          ctx.fillStyle = age < 0.25
            ? `rgba(255, 247, 216, ${(0.9 * coreLife).toFixed(3)})`
            : `rgba(255, 198, 116, ${(0.78 * coreLife).toFixed(3)})`;
          ctx.beginPath();
          ctx.arc(sx, sy, coreR, 0, Math.PI * 2);
          ctx.fill();
        }
        const emberAlpha = 0.72 * Math.pow(fade, 1.05) * (0.84 + 0.16 * Math.sin(time / 140 + seed));
        if (emberAlpha > 0.01) {
          const embers = effectAngles(seed + 7, 10);
          ctx.fillStyle = `rgba(255, 176, 86, ${emberAlpha.toFixed(3)})`;
          ctx.beginPath();
          for (let i = 0; i < embers.length; i += 1) {
            const e = embers[i];
            const dist = R * (0.1 + e.length * 0.36);
            const ex = sx + Math.cos(e.angle) * dist;
            const ey = sy + Math.sin(e.angle) * dist * 0.6;
            const er = Math.max(0.7, zoom * (0.035 + (i % 3) * 0.012));
            ctx.moveTo(ex + er, ey);
            ctx.arc(ex, ey, er, 0, Math.PI * 2);
          }
          ctx.fill();
        }
        ctx.restore();
      } else if (effect.type === 'lightning') {
        const seed = (effect.id || 0) * 197 + 29;
        const fade = Math.pow(Math.max(0, 1 - age), 0.85);
        const R = zoom * Math.max(2.2, effect.radius || 3);
        // Local cool light source around the strike.
        const lightR = R * (1.0 + age * 0.35);
        const light = ctx.createRadialGradient(sx, sy, 0, sx, sy, lightR);
        light.addColorStop(0, `rgba(226, 240, 255, ${(0.52 * fade).toFixed(3)})`);
        light.addColorStop(0.36, `rgba(160, 200, 255, ${(0.2 * fade).toFixed(3)})`);
        light.addColorStop(1, 'rgba(120, 170, 255, 0)');
        ctx.fillStyle = light;
        ctx.beginPath();
        ctx.arc(sx, sy, lightR, 0, Math.PI * 2);
        ctx.fill();
        const skyH = clamp(zoom * 9.5, 70, 185);
        const topX = sx + skyH * 0.16;
        const topY = sy - skyH;
        const segs = 6;
        const pts = [{ x: topX, y: topY }];
        for (let i = 1; i < segs; i += 1) {
          const t = i / segs;
          const jitter = (visualHash(i, 5, seed) - 0.5) * Math.min(zoom * 1.15, 18) * (1 - t * 0.2);
          pts.push({ x: topX + (sx - topX) * t + jitter, y: topY + (sy - topY) * t });
        }
        pts.push({ x: sx, y: sy });
        ctx.save();
        ctx.lineJoin = 'round';
        ctx.lineCap = 'round';
        const traceBolt = (points) => {
          ctx.beginPath();
          ctx.moveTo(points[0].x, points[0].y);
          for (let i = 1; i < points.length; i += 1) ctx.lineTo(points[i].x, points[i].y);
          ctx.stroke();
        };
        ctx.strokeStyle = `rgba(176, 212, 255, ${(0.42 * fade).toFixed(3)})`;
        ctx.lineWidth = Math.max(2.4, zoom * 0.17);
        traceBolt(pts);
        ctx.strokeStyle = `rgba(255, 255, 255, ${(0.95 * fade).toFixed(3)})`;
        ctx.lineWidth = Math.max(1, zoom * 0.062);
        traceBolt(pts);
        // Thin branches from mid-bolt nodes.
        ctx.strokeStyle = `rgba(224, 240, 255, ${(0.72 * fade).toFixed(3)})`;
        ctx.lineWidth = Math.max(0.8, zoom * 0.03);
        for (let b = 0; b < 3; b += 1) {
          const node = pts[1 + ((b * 2 + 1) % (pts.length - 2))];
          const side = b % 2 === 0 ? 1 : -1;
          const len = skyH * (0.16 + visualHash(b, 9, seed) * 0.16);
          const down = skyH * (0.08 + visualHash(b, 11, seed) * 0.1);
          const midX = node.x + side * len * 0.52;
          const midY = node.y + down * 0.35;
          ctx.beginPath();
          ctx.moveTo(node.x, node.y);
          ctx.lineTo(midX, midY);
          ctx.lineTo(node.x + side * len, node.y + down + len * 0.25);
          ctx.stroke();
        }
        // Ground flare + small sparks at the impact point.
        ctx.strokeStyle = `rgba(238, 246, 255, ${(0.68 * fade).toFixed(3)})`;
        ctx.lineWidth = Math.max(0.9, zoom * 0.035);
        ctx.beginPath();
        for (let i = 0; i < 6; i += 1) {
          const a = -Math.PI + (i / 5) * Math.PI + (visualHash(i, 3, seed) - 0.5) * 0.3;
          const len = zoom * (0.28 + visualHash(i, 7, seed) * 0.34);
          ctx.moveTo(sx + Math.cos(a) * zoom * 0.08, sy + Math.sin(a) * zoom * 0.04);
          ctx.lineTo(sx + Math.cos(a) * len, sy + Math.sin(a) * len * 0.42);
        }
        ctx.stroke();
        ctx.restore();
      } else if (effect.type === 'earthquake') {
        const seed = (effect.id || 0) * 233 + 41;
        // effect.radius includes visual padding; cracks/dust stay inside the
        // actual human/animal/building damage radius.
        const paddedRadius = effect.radius || (4 + DISASTER_EFFECT_PADDING.earthquake);
        const R = zoom * Math.max(1, disasterDamageRadius('earthquake', paddedRadius));
        const grow = clamp(age / 0.32, 0.2, 1);
        const fade = age > 0.72 ? clamp((1 - age) / 0.28, 0, 1) : 1;
        // Ground fissures inside the actual effect radius (batched strokes).
        const cracks = effectAngles(seed, 10);
        ctx.save();
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        for (let pass = 0; pass < 2; pass += 1) {
          ctx.strokeStyle = pass === 0
            ? `rgba(46, 30, 22, ${(0.72 * fade).toFixed(3)})`
            : `rgba(210, 158, 98, ${(0.48 * fade).toFixed(3)})`;
          ctx.lineWidth = pass === 0 ? Math.max(1.5, zoom * 0.095) : Math.max(0.75, zoom * 0.036);
          ctx.beginPath();
          for (let ci = 0; ci < cracks.length; ci += 1) {
            const c = cracks[ci];
            const startR = R * (0.05 + visualHash(ci, 2, seed) * 0.08);
            const endR = Math.min(R * 0.95, R * (0.35 + c.length * 0.6) * grow);
            const steps = 5;
            let prevX = sx + Math.cos(c.angle) * startR;
            let prevY = sy + Math.sin(c.angle) * startR * 0.72;
            ctx.moveTo(prevX, prevY);
            for (let s = 1; s <= steps; s += 1) {
              const t = s / steps;
              const radius = startR + (endR - startR) * t;
              const ang = c.angle + c.bend * t + (visualHash(s, ci, seed) - 0.5) * 0.22;
              const x = sx + Math.cos(ang) * radius;
              const y = sy + Math.sin(ang) * radius * 0.72;
              ctx.lineTo(x, y);
              prevX = x;
              prevY = y;
            }
          }
          ctx.stroke();
        }
        // Dust puffs rising along the shaken radius (deterministic, no shake).
        // Reduced motion freezes decorative dust/rubble geometry at one phase
        // while the spread envelope still follows the real effect age.
        const dustEnvelope = Math.sin(Math.PI * clamp(age * 1.05, 0, 1));
        const motionAge = this.reducedMotion ? 0.5 : age;
        if (dustEnvelope > 0.02) {
          const puffs = effectAngles(seed + 3, 18);
          for (let i = 0; i < puffs.length; i += 1) {
            const p = puffs[i];
            const ang = p.angle + motionAge * 0.35 * (i % 2 === 0 ? 1 : -1);
            const dist = R * (0.16 + p.length * 0.68);
            const px = sx + Math.cos(ang) * dist;
            const py = sy + Math.sin(ang) * dist * 0.66 - R * motionAge * (0.1 + (i % 3) * 0.055);
            const life = ((motionAge * 1.25 + visualHash(i, 4, seed)) % 1);
            const radial = Math.hypot(px - sx, py - sy) / R;
            const prRaw = zoom * (0.28 + life * 0.36) * (0.75 + p.width * 0.4);
            const pr = Math.min(prRaw, R * Math.max(0.03, 0.94 - radial));
            const pa = 0.48 * Math.pow(1 - life, 1.0) * dustEnvelope;
            ctx.fillStyle = i % 3 === 0
              ? `rgba(198, 168, 130, ${pa.toFixed(3)})`
              : `rgba(160, 138, 114, ${pa.toFixed(3)})`;
            ctx.beginPath();
            ctx.ellipse(px, py, pr, pr * 0.62, p.angle * 0.25, 0, Math.PI * 2);
            ctx.fill();
          }
          // Small rubble flecks inside the crack field (batched single fill).
          ctx.fillStyle = `rgba(70, 50, 38, ${(0.55 * fade * dustEnvelope).toFixed(3)})`;
          ctx.beginPath();
          for (let i = 0; i < 10; i += 1) {
            const a = visualHash(i, 6, seed) * Math.PI * 2;
            const d = R * (0.15 + visualHash(i, 8, seed) * 0.55);
            const rx = sx + Math.cos(a) * d;
            const ry = sy + Math.sin(a) * d * 0.7 - R * motionAge * 0.06;
            const r = Math.max(0.8, zoom * 0.035);
            ctx.moveTo(rx + r, ry);
            ctx.arc(rx, ry, r, 0, Math.PI * 2);
          }
          ctx.fill();
        }
        ctx.restore();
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

  drawWeatherGround(ctx, width, height, now, ox, oy, zoom) {
    const world = this.world;
    const state = weatherState(world);
    if (!state.any && !state.winter) return;
    const size = world.size;
    const mapLeft = ox;
    const mapTop = oy;
    const mapSpan = size * zoom;
    if (mapLeft > width || mapTop > height || mapLeft + mapSpan < 0 || mapTop + mapSpan < 0) return;
    const clock = this.reducedMotion ? 0 : now;
    const seed = world.seed | 0;
    const terrain = world.terrain;
    ctx.save();
    ctx.beginPath();
    ctx.rect(mapLeft, mapTop, mapSpan, mapSpan);
    ctx.clip();
    // Uniform wash stays on the ground layer, under territory/heat/trade/labels.
    if (state.winter) {
      ctx.fillStyle = 'rgba(214,232,244,0.06)';
      ctx.fillRect(mapLeft, mapTop, mapSpan, mapSpan);
    }
    if (state.rain) {
      ctx.fillStyle = 'rgba(56,84,96,0.185)';
      ctx.fillRect(mapLeft, mapTop, mapSpan, mapSpan);
      ctx.fillStyle = 'rgba(126,146,150,0.075)';
      ctx.fillRect(mapLeft, mapTop, mapSpan, mapSpan);
    }
    if (state.snow) {
      ctx.fillStyle = 'rgba(204,228,246,0.16)';
      ctx.fillRect(mapLeft, mapTop, mapSpan, mapSpan);
      ctx.fillStyle = 'rgba(238,247,255,0.065)';
      ctx.fillRect(mapLeft, mapTop, mapSpan, mapSpan);
    }
    if (state.drought) {
      ctx.fillStyle = 'rgba(205,148,74,0.175)';
      ctx.fillRect(mapLeft, mapTop, mapSpan, mapSpan);
      ctx.fillStyle = 'rgba(238,194,112,0.06)';
      ctx.fillRect(mapLeft, mapTop, mapSpan, mapSpan);
    }
    // World-anchored ground patches (visible cells only, bounded by screen).
    if (zoom >= 5) {
      const range = weatherCellRange(ox, oy, zoom, width, height, size, WEATHER_CELL_TILES);
      const drawPatches = (kindSalt, density, styleOuter, styleInner) => {
        if (range.maxCX < range.minCX || range.maxCY < range.minCY) return;
        for (let cy = range.minCY; cy <= range.maxCY; cy += 1) {
          for (let cx = range.minCX; cx <= range.maxCX; cx += 1) {
            const patch = weatherPatch(cx, cy, seed, kindSalt);
            if (patch.gate >= density) continue;
            const tx = Math.floor(patch.x);
            const ty = Math.floor(patch.y);
            if (tx < 0 || ty < 0 || tx >= size || ty >= size) continue;
            if (!isLandCode(terrain[ty * size + tx])) continue;
            const px = ox + patch.x * zoom;
            const py = oy + patch.y * zoom;
            const rx = patch.rx * zoom;
            const ry = patch.ry * zoom;
            ctx.fillStyle = styleOuter[patch.tone % styleOuter.length];
            ctx.beginPath();
            ctx.ellipse(px, py, rx, ry, 0, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = styleInner[patch.tone % styleInner.length];
            ctx.beginPath();
            ctx.ellipse(px - rx * 0.12, py - ry * 0.16, rx * 0.56, ry * 0.54, 0, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      };
      if (state.rain) {
        drawPatches(11, 0.28,
          ['rgba(166,200,216,0.085)', 'rgba(182,216,228,0.1)', 'rgba(148,186,204,0.08)'],
          ['rgba(214,236,244,0.06)', 'rgba(226,242,248,0.07)', 'rgba(198,226,238,0.055)']);
      }
      if (state.snow) {
        drawPatches(23, 0.28,
          ['rgba(232,244,252,0.15)', 'rgba(242,250,255,0.17)', 'rgba(220,238,250,0.13)'],
          ['rgba(255,255,255,0.09)', 'rgba(255,255,255,0.1)', 'rgba(244,251,255,0.08)']);
      }
      if (state.drought) {
        drawPatches(37, 0.3,
          ['rgba(196,128,56,0.14)', 'rgba(184,116,48,0.145)', 'rgba(210,146,70,0.125)'],
          ['rgba(228,174,88,0.085)', 'rgba(220,160,78,0.08)', 'rgba(238,190,106,0.075)']);
      }
    }
    // Near-distance rain ripples on visible water tiles. Decoration is sampled
    // from world-fixed zones (uniform across the viewport, pan-stable, bounded).
    if (state.rain && zoom >= 9) {
      const zoneTiles = WEATHER_ZONE_TILES;
      const gate = zoneSampleGate(zoom, width, height, 118, zoneTiles);
      const zones = weatherZoneRange(ox, oy, zoom, width, height, size, zoneTiles);
      const tiles = visibleTileRange(ox, oy, zoom, width, height, size);
      if (zones.maxZX >= zones.minZX && zones.maxZY >= zones.minZY
        && tiles.maxX >= tiles.minX && tiles.maxY >= tiles.minY) {
        ctx.lineWidth = Math.max(0.7, zoom * 0.022);
        for (let zy = zones.minZY; zy <= zones.maxZY; zy += 1) {
          for (let zx = zones.minZX; zx <= zones.maxZX; zx += 1) {
            const sample = weatherZoneSample(zx, zy, seed, 11, zoneTiles);
            if (sample.gate >= gate) continue;
            const tx = sample.tx;
            const ty = sample.ty;
            if (tx < tiles.minX || tx > tiles.maxX || ty < tiles.minY || ty > tiles.maxY) continue;
            if (tx < 0 || ty < 0 || tx >= size || ty >= size) continue;
            if (!isWaterCode(terrain[ty * size + tx])) continue;
            const ripple = waterRipple(tx, ty, seed, clock);
            const cx = ox + (tx + 0.5 + (sample.u - 0.5) * 0.46) * zoom;
            const cy = oy + (ty + 0.5 + (sample.v - 0.5) * 0.34) * zoom;
            const r = zoom * (0.065 + ripple.phase * 0.145);
            ctx.strokeStyle = `rgba(200,232,242,${(0.25 * (1 - ripple.phase)).toFixed(3)})`;
            ctx.beginPath();
            ctx.ellipse(cx, cy, r, r * 0.42, 0, 0, Math.PI * 2);
            ctx.stroke();
          }
        }
      }
    }
    // Dry grass tufts on visible land tiles for drought. Same world-fixed zone
    // sampling as ripples, batched by tone (3 moveTo subpaths per tuft).
    if (state.drought && zoom >= 8) {
      const zoneTiles = WEATHER_ZONE_TILES;
      const gate = zoneSampleGate(zoom, width, height, 110, zoneTiles);
      const zones = weatherZoneRange(ox, oy, zoom, width, height, size, zoneTiles);
      const tiles = visibleTileRange(ox, oy, zoom, width, height, size);
      if (zones.maxZX >= zones.minZX && zones.maxZY >= zones.minZY
        && tiles.maxX >= tiles.minX && tiles.maxY >= tiles.minY) {
        const tufts = [];
        for (let zy = zones.minZY; zy <= zones.maxZY; zy += 1) {
          for (let zx = zones.minZX; zx <= zones.maxZX; zx += 1) {
            const sample = weatherZoneSample(zx, zy, seed, 37, zoneTiles);
            if (sample.gate >= gate) continue;
            const tx = sample.tx;
            const ty = sample.ty;
            if (tx < tiles.minX || tx > tiles.maxX || ty < tiles.minY || ty > tiles.maxY) continue;
            if (tx < 0 || ty < 0 || tx >= size || ty >= size) continue;
            if (!isLandCode(terrain[ty * size + tx])) continue;
            tufts.push({
              x: ox + (tx + 0.16 + sample.u * 0.68) * zoom,
              y: oy + (ty + 0.2 + sample.v * 0.66) * zoom,
              lean: (sample.tone - 0.5) * 0.5,
              tone: (sample.gate * 17) % 2 < 1 ? 0 : 1,
            });
          }
        }
        const blade = Math.max(1.2, zoom * 0.115);
        ctx.lineCap = 'round';
        ctx.lineWidth = Math.max(0.65, zoom * 0.024);
        for (let tone = 0; tone < 2; tone += 1) {
          ctx.strokeStyle = tone === 0 ? 'rgba(224,190,116,0.44)' : 'rgba(154,116,58,0.36)';
          ctx.beginPath();
          for (const t of tufts) {
            if (t.tone !== tone) continue;
            ctx.moveTo(t.x, t.y);
            ctx.quadraticCurveTo(t.x + t.lean * blade * 0.5, t.y - blade * 0.9, t.x + t.lean * blade * 1.25, t.y - blade * 1.65);
            ctx.moveTo(t.x + blade * 0.5, t.y);
            ctx.lineTo(t.x + blade * 0.32 + t.lean * blade * 0.7, t.y - blade * 1.15);
            ctx.moveTo(t.x - blade * 0.5, t.y);
            ctx.lineTo(t.x - blade * 0.42 + t.lean * blade * 0.5, t.y - blade * 0.9);
          }
          ctx.stroke();
        }
      }
    }
    ctx.restore();
  }

  drawWeather(ctx, width, height, now) {
    const state = weatherState(this.world);
    if (!state.any) return;
    // Reduced-motion keeps real weather visible as a frozen pattern instead of removing it.
    const clock = this.reducedMotion ? 0 : now;
    if (state.rain) {
      const layers = rainStreaks(clock, width, height);
      for (const cfg of RAIN_LAYER_CONFIG) {
        const streaks = layers[cfg.id];
        if (!streaks || !streaks.length) continue;
        ctx.strokeStyle = cfg.stroke;
        ctx.lineWidth = cfg.lineWidth;
        ctx.lineCap = 'round';
        ctx.beginPath();
        for (const s of streaks) {
          ctx.moveTo(s.x, s.y);
          ctx.lineTo(s.x + s.dx, s.y + s.dy);
        }
        ctx.stroke();
        if (cfg.highlight) {
          ctx.strokeStyle = cfg.highlight.stroke;
          ctx.lineWidth = cfg.highlight.lineWidth;
          ctx.beginPath();
          for (const s of streaks) {
            ctx.moveTo(s.x + s.dx * 0.28, s.y + s.dy * 0.25);
            ctx.lineTo(s.x + s.dx * 0.92, s.y + s.dy * 0.9);
          }
          ctx.stroke();
        }
      }
    }
    if (state.snow) {
      const layers = snowFlakes(clock, width, height);
      for (const id of ['far', 'mid', 'near']) {
        const flakes = layers[id];
        if (!flakes || !flakes.length) continue;
        for (const f of flakes) {
          if (f.halo) {
            ctx.fillStyle = `rgba(228,244,254,${(f.alpha * 0.26).toFixed(3)})`;
            ctx.beginPath();
            ctx.arc(f.x, f.y, f.r * 2.1, 0, Math.PI * 2);
            ctx.fill();
          }
          ctx.fillStyle = `rgba(246,251,255,${f.alpha.toFixed(3)})`;
          ctx.beginPath();
          ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }
    if (state.drought) {
      const motes = droughtMotes(clock, width, height);
      for (const m of motes) {
        ctx.fillStyle = `rgba(224,184,116,${m.alpha.toFixed(3)})`;
        ctx.beginPath();
        ctx.ellipse(m.x, m.y, m.rx, m.ry, -0.16, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  // -------------------------------------------------------------------------
  // Far-zoom city markers (capitals + major cities, zoom < 2.2)
  // -------------------------------------------------------------------------

  collectFarCityMarkers(scene) {
    const { zoom, ox, oy, width, height, options } = scene;
    if (zoom >= 2.2 || options?.markers === false) return [];
    const world = this.world;
    const fogOn = this.fogVisible();
    const markers = [];
    for (const settlement of world.settlements) {
      if (!settlement.alive) continue;
      if (fogOn && !this.settlementKnown(settlement, true)) continue;
      const capital = Boolean(settlement.capital);
      const major = (settlement.stage || 0) >= 3;
      if (!capital && !major) continue;
      const sx = ox + settlement.x * zoom;
      const sy = oy + settlement.y * zoom;
      const radiusPx = capital ? 8.2 : (settlement.stage || 0) >= 4 ? 6.6 : 5.6;
      const margin = radiusPx + 26;
      if (sx < -margin || sy < -margin || sx > width + margin || sy > height + margin) continue;
      const raw = world.maps.kingdoms.get(settlement.kingdomId);
      const kingdom = raw && raw.active ? raw : null;
      markers.push({
        kind: 'cityMarker',
        id: `cm${settlement.id}`,
        order: 9,
        sortY: settlement.y,
        settlement,
        capital,
        major,
        selected: options?.selection?.type === 'settlement' && options.selection.id === settlement.id,
        population: settlement.population || 0,
        sx,
        sy,
        radiusPx,
        rWorld: (radiusPx + 2.5) / zoom,
        emblem: kingdomEmblem(kingdom),
      });
    }
    markers.sort((a, b) => (a.settlement.y - b.settlement.y) || (a.settlement.id - b.settlement.id));
    return markers;
  }

  drawFarCityMarkers(ctx, markers, scene) {
    if (!markers.length) return;
    const fontFamily = "-apple-system, BlinkMacSystemFont, 'Segoe UI', system-ui, sans-serif";
    const showLabels = scene?.options?.labels !== false;
    const viewport = {
      width: scene?.width ?? this.width,
      height: scene?.height ?? this.height,
      top: (scene?.options?.labelInsets || this.viewInsets || { top: 0, bottom: 0 }).top || 0,
      bottom: (scene?.options?.labelInsets || this.viewInsets || { top: 0, bottom: 0 }).bottom || 0,
      margin: 3,
      pad: 2,
    };
    let nameById = new Map();
    if (showLabels) {
      ctx.save();
      ctx.font = `700 8.5px ${fontFamily}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const measured = markers.map((marker) => ({
        ...marker,
        textWidth: marker.capital ? ctx.measureText(marker.settlement.name).width : 0,
      }));
      const placed = placeFarCapitalNames(measured, viewport);
      ctx.restore();
      nameById = new Map(placed.map((label) => [label.id, label]));
    }
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const marker of markers) {
      const { sx, sy, radiusPx: r, capital, settlement, emblem } = marker;
      const color = emblem?.color || '#c8873c';
      ctx.save();
      // Soft disc shadow + dark seat keep tiny markers readable on sea or snow.
      ctx.fillStyle = 'rgba(4, 14, 18, 0.42)';
      ctx.beginPath();
      ctx.ellipse(sx + 0.8, sy + r * 0.32, r * 1.12, r * 0.82, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(sx, sy, r + 2.2, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(8, 20, 24, 0.82)';
      ctx.fill();
      ctx.beginPath();
      ctx.arc(sx, sy, r, 0, Math.PI * 2);
      ctx.fillStyle = color;
      ctx.fill();
      ctx.strokeStyle = capital ? '#f6d67e' : 'rgba(244, 234, 208, 0.86)';
      ctx.lineWidth = capital ? 2 : 1.4;
      ctx.stroke();
      // Inner glyph: crown for capitals, keep tower for major cities.
      ctx.fillStyle = '#fff4d2';
      if (capital) {
        const s = r * 0.52;
        ctx.beginPath();
        ctx.moveTo(sx - s, sy + s * 0.55);
        ctx.lineTo(sx - s * 1.05, sy - s * 0.35);
        ctx.lineTo(sx - s * 0.35, sy + s * 0.02);
        ctx.lineTo(sx, sy - s * 0.62);
        ctx.lineTo(sx + s * 0.35, sy + s * 0.02);
        ctx.lineTo(sx + s * 1.05, sy - s * 0.35);
        ctx.lineTo(sx + s, sy + s * 0.55);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = 'rgba(255, 244, 210, 0.35)';
        ctx.fillRect(sx - s * 0.86, sy - s * 0.05, s * 0.84, s * 0.16);
      } else {
        const s = r * 0.48;
        ctx.fillRect(sx - s * 0.72, sy - s * 0.2, s * 1.44, s * 1.15);
        ctx.fillRect(sx - s * 0.95, sy - s * 0.68, s * 0.46, s * 0.5);
        ctx.fillRect(sx - s * 0.23, sy - s * 0.68, s * 0.46, s * 0.5);
        ctx.fillRect(sx + s * 0.49, sy - s * 0.68, s * 0.46, s * 0.5);
        ctx.fillStyle = color;
        ctx.fillRect(sx - s * 0.17, sy + s * 0.32, s * 0.34, s * 0.63);
      }
      // Collision-checked capital name pill (labels off keeps the symbol only).
      const pill = nameById.get(marker.id);
      if (pill) {
        const name = settlement.name;
        ctx.fillStyle = 'rgba(6, 18, 22, 0.78)';
        roundRectPath(ctx, pill.x, pill.y, pill.w, pill.h, 6);
        ctx.fill();
        ctx.strokeStyle = 'rgba(246, 214, 126, 0.5)';
        ctx.lineWidth = 0.8;
        roundRectPath(ctx, pill.x + 0.4, pill.y + 0.4, pill.w - 0.8, pill.h - 0.8, 5.6);
        ctx.stroke();
        ctx.font = `700 8.5px ${fontFamily}`;
        ctx.fillStyle = '#ffeab0';
        ctx.fillText(name, pill.x + pill.w / 2, pill.y + 6.4);
      }
      ctx.restore();
    }
    ctx.restore();
    // Markers are drawn after y-sorted objects, so append them to the live
    // visible-object list in draw order; reverse picking hits them first.
    if (scene?.live) this.lastFrameObjects = (this.lastFrameObjects || []).concat(markers);
  }

  drawSelection(ctx, width, height, camera, options, ox, oy, zoom) {
    const selection = options.selection;
    if (!selection) return;
    ctx.save();
    ctx.lineJoin = 'round';
    const drawGold = (stroke, fill = null) => {
      if (fill) {
        ctx.fillStyle = fill;
        ctx.fill();
      }
      ctx.strokeStyle = 'rgba(12, 22, 24, 0.55)';
      ctx.lineWidth = 4.2;
      ctx.stroke();
      ctx.strokeStyle = stroke;
      ctx.lineWidth = 2;
      ctx.stroke();
    };
    if (selection.type === 'human') {
      const human = this.world.maps.humans.get(selection.id);
      if (human?.alive) {
        const sx = ox + human.x * zoom;
        const sy = oy + human.y * zoom;
        const H = villagerHeightPx(zoom, human.occupation === 'child');
        const r = Math.max(7, H * 0.62);
        ctx.beginPath();
        ctx.ellipse(sx, sy - H * 0.36, r, r * 1.12, 0, 0, Math.PI * 2);
        drawGold('rgba(255, 227, 126, 0.98)');
        ctx.beginPath();
        ctx.ellipse(sx, sy, Math.max(4, zoom * 0.22), Math.max(2, zoom * 0.09), 0, 0, Math.PI * 2);
        ctx.strokeStyle = 'rgba(255, 227, 126, 0.85)';
        ctx.lineWidth = 1.6;
        ctx.stroke();
      }
    } else if (selection.type === 'animal') {
      const animal = this.world.maps.animals.get(selection.id);
      if (animal?.alive) {
        const sx = ox + animal.x * zoom;
        const sy = oy + animal.y * zoom;
        ctx.beginPath();
        ctx.ellipse(sx, sy - zoom * 0.12, Math.max(6, zoom * 0.34), Math.max(5, zoom * 0.22), 0, 0, Math.PI * 2);
        drawGold('rgba(255, 227, 126, 0.98)');
      }
    } else if (selection.type === 'settlement') {
      const settlement = this.world.maps.settlements.get(selection.id);
      if (settlement?.alive) {
        const sx = ox + settlement.x * zoom;
        const sy = oy + settlement.y * zoom;
        ctx.beginPath();
        ctx.ellipse(sx, sy, Math.max(14, zoom * 1.5), Math.max(10, zoom * 1.05), 0, 0, Math.PI * 2);
        drawGold('rgba(255, 227, 126, 0.95)', 'rgba(255, 227, 126, 0.06)');
      }
    } else if (selection.type === 'building') {
      const building = this.world.maps.buildings.get(selection.id);
      if (building) {
        const info = this.buildingVisual(building);
        const anchor = buildingAnchor(building);
        const sx = ox + anchor.x * zoom;
        const sy = oy + anchor.y * zoom;
        const entry = info.entry;
        let frame = null;
        try { frame = this.buildingArtFrame(info, building); } catch { frame = null; }
        const mask = frame ? this.buildingArtMask(frame) : null;
        if (mask && alphaMaskActive(mask)) {
          const region = this.buildingArtWorldRect(info, anchor);
          const x = ox + (region.left + (mask.minX / mask.width) * region.width) * zoom;
          const y = oy + (region.top + (mask.minY / mask.height) * region.height) * zoom;
          const x1 = ox + (region.left + ((mask.maxX + 1) / mask.width) * region.width) * zoom;
          const y1 = oy + (region.top + ((mask.maxY + 1) / mask.height) * region.height) * zoom;
          const pad = Math.max(1.5, zoom * 0.06);
          roundRectPath(ctx, x - pad, y - pad, Math.max(4, x1 - x) + pad * 2, Math.max(4, y1 - y) + pad * 2, Math.min(8, zoom * 0.3));
          drawGold('rgba(255, 227, 126, 0.96)', 'rgba(255, 227, 126, 0.05)');
        } else {
          const w = info.worldW * zoom;
          const h = info.worldH * zoom;
          const axF = entry ? entry.anchorX / entry.w : 0.5;
          const ayF = entry ? entry.anchorY / entry.h : 0.9;
          const x = sx - w * axF + w * 0.1;
          const y = sy - h * ayF + h * 0.12;
          const bw = w * 0.8;
          const bh = h * 0.75;
          roundRectPath(ctx, x, y, bw, bh, Math.min(8, zoom * 0.3));
          drawGold('rgba(255, 227, 126, 0.96)', 'rgba(255, 227, 126, 0.05)');
        }
      }
    } else if (selection.type === 'tile') {
      const sx = ox + selection.x * zoom;
      const sy = oy + selection.y * zoom;
      roundRectPath(ctx, sx + 1, sy + 1, zoom - 2, zoom - 2, Math.min(5, zoom * 0.18));
      drawGold('rgba(255, 227, 126, 0.96)', 'rgba(255, 227, 126, 0.07)');
    }
    ctx.restore();
  }

  /**
   * Brush ring drawn as the exact clipped tile footprint that `applyPower`
   * will edit (shared `brushTiles`), so touch and mouse both see which edge
   * tiles are included near the map border.
   */
  drawBrush(ctx, width, height, camera, options, ox, oy, zoom) {
    if (!options.brush || !options.hover) return;
    const world = this.world;
    const tool = options.tool !== undefined ? options.tool : this.tool;
    const isErase = tool === 'erase';
    const overlay = isErase ? this.eraseOverlay : null;
    let preview = null;
    let erasePoints = null;
    let tiles;
    if (isErase) {
      if (overlay && overlay.preview) {
        preview = overlay.preview;
        tiles = preview.tiles;
        erasePoints = overlay.points && overlay.points.length ? overlay.points : [options.hover];
      } else {
        preview = previewErase(world, options.hover.x, options.hover.y, options.brush);
        tiles = preview.tiles;
        erasePoints = [options.hover];
      }
    } else {
      tiles = powerFootprintTiles(world, tool, options.hover.x, options.hover.y, options.brush);
    }
    if (!tiles.length) return;
    const size = world.size;
    const selected = new Set(tiles);
    const hasTile = (tx, ty) => tx >= 0 && ty >= 0 && tx < size && ty < size && selected.has(ty * size + tx);
    const traceBoundary = () => {
      ctx.beginPath();
      for (const index of tiles) {
        const tx = index % size;
        const ty = (index - tx) / size;
        const x = ox + tx * zoom;
        const y = oy + ty * zoom;
        if (!hasTile(tx, ty - 1)) { ctx.moveTo(x, y); ctx.lineTo(x + zoom, y); }
        if (!hasTile(tx + 1, ty)) { ctx.moveTo(x + zoom, y); ctx.lineTo(x + zoom, y + zoom); }
        if (!hasTile(tx, ty + 1)) { ctx.moveTo(x + zoom, y + zoom); ctx.lineTo(x, y + zoom); }
        if (!hasTile(tx - 1, ty)) { ctx.moveTo(x, y + zoom); ctx.lineTo(x, y); }
      }
    };
    ctx.save();
    ctx.fillStyle = 'rgba(255, 226, 132, 0.13)';
    for (const index of tiles) {
      const tx = index % size;
      const ty = (index - tx) / size;
      ctx.fillRect(ox + tx * zoom, oy + ty * zoom, zoom, zoom);
    }
    // Subtle cell grid inside multi-tile footprints.
    if (tiles.length > 1) {
      ctx.strokeStyle = 'rgba(250, 222, 138, 0.18)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (const index of tiles) {
        const tx = index % size;
        const ty = (index - tx) / size;
        ctx.strokeRect(ox + tx * zoom + 0.5, oy + ty * zoom + 0.5, zoom - 1, zoom - 1);
      }
      ctx.stroke();
    }
    traceBoundary();
    ctx.strokeStyle = 'rgba(12, 22, 24, 0.62)';
    ctx.lineWidth = 3.6;
    ctx.lineJoin = 'round';
    ctx.stroke();
    ctx.strokeStyle = 'rgba(252, 224, 140, 0.96)';
    ctx.lineWidth = 1.7;
    ctx.setLineDash([5, 3]);
    traceBoundary();
    ctx.stroke();
    ctx.setLineDash([]);
    const hx = ox + options.hover.x * zoom;
    const hy = oy + options.hover.y * zoom;
    if (options.hover.x >= 0 && options.hover.y >= 0 && options.hover.x < size && options.hover.y < size) {
      ctx.fillStyle = '#ffe48a';
      ctx.beginPath();
      ctx.arc(hx, hy, 1.7, 0, Math.PI * 2);
      ctx.fill();
    }
    if (isErase && preview) {
      const radius = preview.radius || eraseEntityRadius(options.brush);
      // Entity deletion radius (1.5+ tiles) is deliberately distinct from the
      // one-tile ground footprint shown above.
      for (const point of erasePoints) {
        const cx = ox + point.x * zoom;
        const cy = oy + point.y * zoom;
        const r = radius * zoom;
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(255, 126, 92, 0.10)';
        ctx.fill();
        ctx.strokeStyle = 'rgba(12, 22, 24, 0.55)';
        ctx.lineWidth = 3.2;
        ctx.setLineDash([]);
        ctx.stroke();
        ctx.strokeStyle = 'rgba(255, 138, 100, 0.96)';
        ctx.lineWidth = 1.5;
        ctx.setLineDash([4, 3]);
        ctx.stroke();
        ctx.setLineDash([]);
      }
      const markBuilding = (id) => {
        const b = world.maps?.buildings?.get(id) || world.buildings.find((entry) => entry.id === id);
        if (!b) return;
        const x = ox + b.x * zoom;
        const y = oy + b.y * zoom;
        ctx.fillStyle = 'rgba(255, 112, 82, 0.22)';
        ctx.fillRect(x + 0.5, y + 0.5, zoom - 1, zoom - 1);
        ctx.strokeStyle = 'rgba(255, 156, 118, 0.98)';
        ctx.lineWidth = 2;
        ctx.strokeRect(x + 1, y + 1, zoom - 2, zoom - 2);
        ctx.beginPath();
        ctx.moveTo(x + zoom * 0.28, y + zoom * 0.28);
        ctx.lineTo(x + zoom * 0.72, y + zoom * 0.72);
        ctx.moveTo(x + zoom * 0.72, y + zoom * 0.28);
        ctx.lineTo(x + zoom * 0.28, y + zoom * 0.72);
        ctx.stroke();
      };
      const markCreature = (x, y, r) => {
        const cx = ox + x * zoom;
        const cy = oy + y * zoom;
        const radiusPx = Math.max(4, zoom * r);
        ctx.beginPath();
        ctx.arc(cx, cy, radiusPx, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(255, 112, 82, 0.24)';
        ctx.fill();
        ctx.strokeStyle = 'rgba(255, 164, 126, 0.98)';
        ctx.lineWidth = 1.8;
        ctx.stroke();
      };
      for (const id of preview.buildings || []) markBuilding(id);
      for (const id of preview.humans || []) {
        const human = world.maps?.humans?.get(id) || world.humans.find((entry) => entry.id === id);
        if (human?.alive) markCreature(human.x, human.y, 0.3);
      }
      for (const id of preview.animals || []) {
        const animal = world.maps?.animals?.get(id) || world.animals.find((entry) => entry.id === id);
        if (animal?.alive) markCreature(animal.x, animal.y, 0.26);
      }
      // Keep the one-tile ground footprint visible over target highlights.
      ctx.strokeStyle = 'rgba(12, 22, 24, 0.62)';
      ctx.lineWidth = 3.4;
      ctx.setLineDash([]);
      traceBoundary();
      ctx.stroke();
      ctx.strokeStyle = 'rgba(252, 224, 140, 0.96)';
      ctx.lineWidth = 1.7;
      ctx.setLineDash([5, 3]);
      traceBoundary();
      ctx.stroke();
      ctx.setLineDash([]);
      // Record what the live game canvas actually painted for this gesture.
      // Offscreen exports/thumbnails and proxy test contexts never count; each
      // new gesture owns a fresh overlay object, so old gestures are ignored.
      if (overlay && ctx === this.ctx && options.live !== false) {
        overlay.drawnPoints = erasePoints.length;
        overlay.drawnBrush = preview.brush;
      }
    }
    ctx.restore();
  }

  // -------------------------------------------------------------------------
  // Picking (visual, draw-order reverse)
  // -------------------------------------------------------------------------

  /**
   * Returns the topmost visible object at a world point by walking the actual
   * drawn object list in reverse draw order. Hidden/off-zoom objects are not
   * in the list, and villager hit boxes cover the full drawn head-to-foot
   * height (0.56 tile adults, 0.72x children) so the head, body and feet all
   * select the resident.
   */
  pickObject(wx, wy) {
    const objects = this.lastFrameObjects || [];
    for (let i = objects.length - 1; i >= 0; i -= 1) {
      const o = objects[i];
      if (o.kind === 'cityMarker') {
        const dx = wx - o.settlement.x;
        const dy = wy - o.settlement.y;
        if (dx * dx + dy * dy <= o.rWorld * o.rWorld) {
          return { type: 'settlement', id: o.settlement.id };
        }
      } else if (o.kind === 'human') {
        const human = o.h;
        const child = human.occupation === 'child';
        const h = VILLAGER_HEIGHT_TILES * (child ? 0.72 : 1);
        const halfW = Math.max(0.16, h * 0.3);
        if (Math.abs(human.x - wx) <= halfW && wy <= human.y + 0.04 && wy >= human.y - h) {
          return { type: 'human', id: human.id };
        }
      } else if (o.kind === 'building') {
        const info = this.buildingVisual(o.b);
        const anchor = o.anchor || buildingAnchor(o.b);
        const visualHit = this.buildingArtHitTest(info, anchor, o.b, wx, wy);
        if (visualHit === true) {
          return { type: 'building', id: o.b.id };
        }
        if (visualHit === false) continue;
        // Legacy box fallback only when no cached canvas/mask exists (SSR/tests without DOM).
        const entry = info.entry;
        const axF = entry ? entry.anchorX / entry.w : 0.5;
        const ayF = entry ? entry.anchorY / entry.h : 0.9;
        const w = info.worldW;
        const h = info.worldH;
        const left = anchor.x - axF * w + w * 0.08;
        const right = anchor.x + (1 - axF) * w - w * 0.08;
        const top = anchor.y - ayF * h + h * 0.04;
        const bottom = anchor.y + h * 0.05;
        if (wx >= left && wx <= right && wy >= top && wy <= bottom) {
          return { type: 'building', id: o.b.id };
        }
      } else if (o.kind === 'animal') {
        const animal = o.a;
        const info = ANIMAL_INFO[animal.kind] || ANIMAL_INFO.rabbit;
        const r = info.kind === 'fish' ? 0.3 : info.size === 2 ? 0.42 : 0.3;
        if (Math.abs(animal.x - wx) <= r && Math.abs(animal.y - wy) <= r * 0.8) {
          return { type: 'animal', id: animal.id };
        }
      } else if (o.kind === 'unit') {
        const unit = o.u;
        const zoom = this.camera?.zoom || 8;
        const r = Math.max(0.62, 17 / zoom);
        const dx = wx - (unit.x + 0.5);
        const dy = wy - (unit.y + 0.5);
        if (Math.abs(dx) <= r && dy <= r * 0.72 && dy >= -r * 1.15) {
          return { type: 'unit', id: unit.id };
        }
      }
    }
    return null;
  }

  /** The unit whose badge is under a finger at this screen point, or 0. */
  unitAtScreen(x, y) {
    let best = 0;
    let bestDistance = 22;
    for (const badge of this.unitBadges) {
      const d = Math.hypot(badge.x - x, badge.y - y);
      if (d < bestDistance) [best, bestDistance] = [badge.id, d];
    }
    return best;
  }

  /** The city whose name plate is at this screen point, or 0. */
  cityAtScreen(x, y) {
    const pad = 6;
    return this.lastLabels.find((label) => x >= label.x - pad && x <= label.x + label.w + pad
      && y >= label.y - pad && y <= label.y + label.h + pad)?.id || 0;
  }

  // -------------------------------------------------------------------------
  // Frame + export
  // -------------------------------------------------------------------------

  render(now) {
    this.ensureCaches(now);
    const world = this.world;
    if (world.revision.heatStamp == null) world.revision.heatStamp = 0;
    this.drawScene(this.ctx, this.width, this.height, this.camera, {
      now,
      overlay: this.overlay,
      selection: this.selection,
      brush: this.brush,
      tool: this.tool,
      hover: this.hover,
      labels: this.showLabels,
      viewOffsetY: this.viewOffsetY,
      usableHeight: this.usableHeight,
      chunks: this.chunksActive ? this.activeChunks : null,
      live: true,
    });
  }

  /** A PNG-ready full map with a footer of world facts. */
  exportCanvas(overlay = this.overlay, footer = null) {
    const now = typeof performance !== 'undefined' ? performance.now() : 0;
    const previousOverlay = this.overlay;
    const previousReduced = this.reducedMotion;
    const previousNoFog = this.noFogExport;
    const previousUnitOverlay = this.unitOverlay;
    const exportOverlay = OVERLAY_IDS.includes(overlay) ? overlay : 'natural';
    this.overlay = exportOverlay;
    this.reducedMotion = true;
    this.noFogExport = true;
    this.unitOverlay = null;
    try {
      const world = this.world;
      const exportSeason = seasonOf(world.tick);
      this.invalidateAll();
      this.ensureCaches(now, exportSeason, { chunks: false });
      const scale = clamp(Math.floor(1400 / world.size), 5, 12);
      const mapSize = world.size * scale;
      const canvas = document.createElement('canvas');
      canvas.width = mapSize;
      canvas.height = mapSize + 84;
      const ctx = canvas.getContext('2d');
      this.drawScene(ctx, mapSize, mapSize, { x: world.size / 2, y: world.size / 2, zoom: scale }, {
        now: 0,
        season: exportSeason,
        overlay: exportOverlay,
        selection: null,
        brush: 0,
        hover: null,
        labels: true,
        viewOffsetY: 0,
        staticWater: true,
        staticSea: true,
        labelInsets: { top: 0, bottom: 0 },
        fog: false,
        live: false,
      });
      ctx.fillStyle = '#0d2028';
      ctx.fillRect(0, mapSize, mapSize, 84);
      ctx.fillStyle = '#f1e5c4';
      ctx.font = '600 24px -apple-system, BlinkMacSystemFont, system-ui, sans-serif';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText((footer?.title || world.name).slice(0, 38), 24, mapSize + 28);
      const population = world.humans.reduce((sum, human) => (human.alive ? sum + 1 : sum), 0);
      const settlements = world.settlements.filter((settlement) => settlement.alive).length;
      const kingdoms = world.kingdoms.filter((kingdom) => kingdom.active).length;
      ctx.fillStyle = 'rgba(241,229,196,0.7)';
      ctx.font = '500 15px -apple-system, BlinkMacSystemFont, system-ui, sans-serif';
      const line = footer?.line || `Year ${Math.floor(world.tick / DAYS_PER_YEAR)}  ·  ${population} people  ·  ${settlements} settlements  ·  ${kingdoms} kingdoms  ·  seed ${world.seedText}`;
      ctx.fillText(line, 24, mapSize + 61);
      return canvas;
    } finally {
      this.overlay = previousOverlay;
      this.reducedMotion = previousReduced;
      this.noFogExport = previousNoFog;
      this.unitOverlay = previousUnitOverlay;
    }
  }

  thumbnail() {
    const previousReduced = this.reducedMotion;
    this.reducedMotion = true;
    try {
      const canvas = document.createElement('canvas');
      canvas.width = 360;
      canvas.height = 220;
      const ctx = canvas.getContext('2d');
      const world = this.world;
      const now = typeof performance !== 'undefined' ? performance.now() : 0;
      const season = seasonOf(world.tick);
      // Always paint from the factual current terrain/season; chunks and the
      // live pick list stay untouched for this offscreen render.
      this.ensureCaches(now, season, { chunks: false });
      const scale = Math.min(360 / world.size, 220 / world.size) * 1.12;
      const center = world.settlements.find((settlement) => settlement.alive) || { x: world.size / 2, y: world.size / 2 };
      this.drawScene(ctx, 360, 220, { x: center.x, y: center.y, zoom: scale }, {
        now: 0,
        season,
        overlay: 'natural',
        selection: null,
        brush: 0,
        hover: null,
        labels: false,
        markers: false,
        viewOffsetY: 0,
        staticWater: true,
        staticSea: true,
        labelInsets: { top: 0, bottom: 0 },
        fog: this.fogVisible(),
        live: false,
      });
      return canvas.toDataURL('image/jpeg', 0.64);
    } catch {
      return null;
    } finally {
      this.reducedMotion = previousReduced;
    }
  }
}

// ---------------------------------------------------------------------------
// Small drawing helpers
// ---------------------------------------------------------------------------

function roundRectPath(ctx, x, y, w, h, r) {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.lineTo(x + w - rr, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rr);
  ctx.lineTo(x + w, y + h - rr);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
  ctx.lineTo(x + rr, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rr);
  ctx.lineTo(x, y + rr);
  ctx.quadraticCurveTo(x, y, x + rr, y);
  ctx.closePath();
}

function contextFlag(ctx, x, y, w, h, wave, emblem, detailed = false) {
  drawBannerFlag(ctx, x, y, w, h, emblem, wave, { detailed, glyph: detailed, main: false });
}

function drawBannerGlyph(ctx, symbol, cx, cy, r, color) {
  const s = ((symbol % 8) + 8) % 8;
  ctx.save();
  ctx.fillStyle = color;
  ctx.strokeStyle = color;
  ctx.lineWidth = Math.max(0.7, r * 0.24);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  if (s === 0) { // star
    for (let i = 0; i < 10; i += 1) {
      const a = -Math.PI / 2 + (i * Math.PI) / 5;
      const rr = i % 2 === 0 ? r : r * 0.44;
      const px = cx + Math.cos(a) * rr;
      const py = cy + Math.sin(a) * rr;
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();
  } else if (s === 1) { // triangle / mountain
    ctx.moveTo(cx, cy - r);
    ctx.lineTo(cx + r * 0.92, cy + r * 0.72);
    ctx.lineTo(cx - r * 0.92, cy + r * 0.72);
    ctx.closePath();
    ctx.fill();
  } else if (s === 2) { // ring
    ctx.arc(cx, cy, r * 0.72, 0, Math.PI * 2);
    ctx.fill();
  } else if (s === 3) { // diamond
    ctx.moveTo(cx, cy - r);
    ctx.lineTo(cx + r * 0.72, cy);
    ctx.lineTo(cx, cy + r);
    ctx.lineTo(cx - r * 0.72, cy);
    ctx.closePath();
    ctx.fill();
  } else if (s === 4) { // sun
    ctx.arc(cx, cy, r * 0.42, 0, Math.PI * 2);
    ctx.fill();
    for (let i = 0; i < 8; i += 1) {
      const a = (i / 8) * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * r * 0.62, cy + Math.sin(a) * r * 0.62);
      ctx.lineTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
      ctx.stroke();
    }
  } else if (s === 5) { // crescent
    ctx.lineWidth = Math.max(1, r * 0.42);
    ctx.beginPath();
    ctx.arc(cx, cy, r * 0.66, Math.PI * 0.28, Math.PI * 1.72);
    ctx.stroke();
  } else if (s === 6) { // cross / plus
    ctx.fillRect(cx - r * 0.26, cy - r, r * 0.52, r * 2);
    ctx.fillRect(cx - r, cy - r * 0.26, r * 2, r * 0.52);
  } else { // hall / chevron
    ctx.moveTo(cx - r * 0.9, cy + r * 0.65);
    ctx.lineTo(cx - r * 0.9, cy - r * 0.1);
    ctx.lineTo(cx, cy - r * 0.95);
    ctx.lineTo(cx + r * 0.9, cy - r * 0.1);
    ctx.lineTo(cx + r * 0.9, cy + r * 0.65);
    ctx.lineTo(cx + r * 0.32, cy + r * 0.65);
    ctx.lineTo(cx + r * 0.32, cy + r * 0.12);
    ctx.lineTo(cx - r * 0.32, cy + r * 0.12);
    ctx.lineTo(cx - r * 0.32, cy + r * 0.65);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
}

function drawBannerFlag(ctx, x, y, w, h, emblem, wave, opts = {}) {
  const color = emblem?.color || '#b65a45';
  ctx.save();
  // Swallowtail flag with a gentle wave on the fly edge.
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(x + w + wave, y + h * 0.16);
  ctx.quadraticCurveTo(x + w * 0.86 + wave * 1.1, y + h * 0.52, x + w + wave * 0.6, y + h * 0.56);
  ctx.lineTo(x + w * 0.9 + wave * 0.8, y + h);
  ctx.lineTo(x + w * 0.86 + wave * 0.8, y + h * 0.74);
  ctx.lineTo(x, y + h * 0.92);
  ctx.closePath();
  ctx.fillStyle = color;
  ctx.fill();
  // Pattern clipped to the cloth.
  ctx.save();
  ctx.clip();
  const pattern = emblem?.pattern || 0;
  if (opts.detailed && pattern > 0) {
    ctx.fillStyle = 'rgba(255, 246, 218, 0.42)';
    if (pattern === 1) {
      for (let px = x + w * 0.16; px < x + w * 1.1; px += Math.max(2.2, w * 0.28)) ctx.fillRect(px, y - 2, Math.max(1, w * 0.11), h + 6);
    } else if (pattern === 2) {
      for (let py = y + h * 0.2; py < y + h; py += Math.max(2, h * 0.32)) ctx.fillRect(x - 1, py, w * 1.3, Math.max(1, h * 0.11));
    } else if (pattern === 3) {
      ctx.strokeStyle = 'rgba(255, 246, 218, 0.36)';
      ctx.lineWidth = Math.max(1, w * 0.09);
      for (let k = -1; k < 4; k += 1) {
        ctx.beginPath();
        ctx.moveTo(x + w * (k * 0.34), y + h);
        ctx.lineTo(x + w * (k * 0.34 + 0.42), y);
        ctx.stroke();
      }
    } else if (pattern === 4) {
      ctx.fillRect(x + w * 0.4, y - 2, Math.max(1, w * 0.14), h + 6);
      ctx.fillRect(x - 1, y + h * 0.38, w * 1.3, Math.max(1, h * 0.16));
    } else if (pattern === 5) {
      for (let py = y + h * 0.22; py < y + h; py += Math.max(2.4, h * 0.36)) {
        for (let px = x + w * 0.16; px < x + w * 1.05; px += Math.max(2.4, w * 0.3)) {
          ctx.beginPath();
          ctx.arc(px, py, Math.max(0.7, w * 0.06), 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }
  }
  // Sunlit top band and shaded lower fold.
  ctx.fillStyle = 'rgba(255, 246, 216, 0.24)';
  ctx.fillRect(x - 2, y - 2, w * 1.4, h * 0.32);
  ctx.fillStyle = 'rgba(22, 24, 30, 0.22)';
  ctx.beginPath();
  ctx.moveTo(x, y + h * 0.56);
  ctx.lineTo(x + w * 1.3, y + h * 0.58);
  ctx.lineTo(x + w * 1.3, y + h + 4);
  ctx.lineTo(x, y + h + 4);
  ctx.closePath();
  ctx.fill();
  if (opts.glyph) {
    const gr = Math.min(h * 0.29, w * 0.22);
    const gx = x + w * (opts.main ? 0.44 : 0.42) + wave * 0.45;
    const gy = y + h * 0.47;
    if (opts.detailed) {
      ctx.fillStyle = 'rgba(38, 20, 18, 0.32)';
      ctx.beginPath();
      ctx.arc(gx, gy, gr * 1.2, 0, Math.PI * 2);
      ctx.fill();
    }
    drawBannerGlyph(ctx, emblem?.symbol || 0, gx, gy, gr, '#fff3cf');
  }
  ctx.restore();
  // Thin dark hem for readability on bright ground.
  ctx.strokeStyle = 'rgba(38, 24, 20, 0.35)';
  ctx.lineWidth = Math.max(0.6, h * 0.06);
  ctx.stroke();
  ctx.fillStyle = 'rgba(24, 20, 16, 0.42)';
  ctx.beginPath();
  ctx.arc(x, y + h * 0.08, Math.max(0.8, h * 0.11), 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawCrestShield(ctx, cx, cy, rx, ry, emblem, opts = {}) {
  const color = emblem?.color || '#b65a45';
  ctx.save();
  // Shield silhouette with flat top, curved shoulders and pointed base.
  const shape = () => {
    ctx.beginPath();
    ctx.moveTo(cx - rx, cy - ry);
    ctx.lineTo(cx + rx, cy - ry);
    ctx.lineTo(cx + rx, cy + ry * 0.1);
    ctx.quadraticCurveTo(cx + rx * 0.82, cy + ry * 0.72, cx, cy + ry);
    ctx.quadraticCurveTo(cx - rx * 0.82, cy + ry * 0.72, cx - rx, cy + ry * 0.1);
    ctx.closePath();
  };
  shape();
  ctx.fillStyle = opts.simple ? color : shadeHexCanvas(color, 34);
  ctx.fill();
  // Pattern clipped into shield.
  if (!opts.simple) {
    ctx.save();
    ctx.clip();
    const pattern = emblem?.pattern || 0;
    if (pattern > 0 && opts.pattern !== false) {
      ctx.fillStyle = 'rgba(255, 246, 216, 0.34)';
      if (pattern === 1 || pattern === 4) ctx.fillRect(cx - rx * 0.16, cy - ry, Math.max(1, rx * 0.32), ry * 2.2);
      if (pattern === 2 || pattern === 4) ctx.fillRect(cx - rx, cy - ry * 0.08, rx * 2, Math.max(1, ry * 0.22));
      if (pattern === 3) {
        ctx.strokeStyle = 'rgba(255, 246, 216, 0.34)';
        ctx.lineWidth = Math.max(1, rx * 0.22);
        for (let k = -1; k < 3; k += 1) {
          ctx.beginPath();
          ctx.moveTo(cx - rx + k * rx * 0.72, cy + ry);
          ctx.lineTo(cx - rx + k * rx * 0.72 + rx * 0.9, cy - ry);
          ctx.stroke();
        }
      }
      if (pattern === 5) {
        for (let py = cy - ry * 0.6; py < cy + ry * 0.7; py += ry * 0.45) {
          for (let px = cx - rx * 0.5; px <= cx + rx * 0.5; px += rx * 0.5) {
            ctx.beginPath();
            ctx.arc(px, py, Math.max(0.6, rx * 0.1), 0, Math.PI * 2);
            ctx.fill();
          }
        }
      }
    }
    // Split lighting from upper-left.
    ctx.fillStyle = 'rgba(255, 248, 224, 0.2)';
    ctx.beginPath();
    ctx.moveTo(cx - rx, cy - ry);
    ctx.lineTo(cx, cy - ry);
    ctx.lineTo(cx + rx * 0.28, cy + ry);
    ctx.lineTo(cx - rx * 0.3, cy + ry);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = 'rgba(22, 20, 28, 0.22)';
    ctx.beginPath();
    ctx.moveTo(cx + rx * 0.3, cy - ry);
    ctx.lineTo(cx + rx, cy - ry);
    ctx.lineTo(cx + rx, cy + ry * 0.2);
    ctx.lineTo(cx + rx * 0.5, cy + ry * 0.86);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }
  shape();
  ctx.strokeStyle = opts.gold ? '#f2d277' : 'rgba(34, 24, 18, 0.52)';
  ctx.lineWidth = Math.max(0.8, Math.min(rx, ry) * (opts.gold ? 0.24 : 0.16));
  ctx.stroke();
  if (opts.gold) {
    ctx.strokeStyle = 'rgba(255, 244, 194, 0.55)';
    ctx.lineWidth = Math.max(0.5, rx * 0.08);
    ctx.stroke();
  }
  if (!opts.simple && emblem) {
    drawBannerGlyph(ctx, emblem.symbol || 0, cx, cy + ry * 0.02, Math.min(rx, ry) * 0.46, '#fff4d2');
  }
  ctx.restore();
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
