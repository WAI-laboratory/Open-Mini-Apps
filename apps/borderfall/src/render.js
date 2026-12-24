/**
 * Canvas map renderer for Borderfall.
 *
 * The static terrain is painted once per world and theme into an offscreen
 * canvas at k x k subpixels per tile (smooth coastline, shallow water and
 * relief shading). Ownership is a separate crisp 1 px per tile semi-transparent
 * layer, so territory changes repaint only that small tile bitmap and never
 * the relief. Borders, labels, buildings, attacks, boats, missiles and
 * particles are drawn on top as before. One canvas, one RAF loop, no DOM in
 * the hot path.
 */

import {
  createTerrainFields,
  paintTerrainPixels,
  terrainScaleFor,
} from './terrain.js';

const PALETTES = {
  light: {
    deep: [78, 145, 168],
    ocean: [102, 172, 191],
    shallow: [143, 206, 205],
    foam: [238, 248, 232],
    neutral: [221, 213, 160],
    neutralHigh: [195, 185, 132],
    mountain: [166, 164, 155],
    mountainHigh: [191, 188, 178],
    border: 'rgba(24, 38, 52, 0.4)',
    label: 'rgba(255, 255, 255, 0.95)',
    labelHalo: 'rgba(12, 26, 38, 0.7)',
    iconFill: 'rgba(255, 255, 255, 0.92)',
    iconLine: 'rgba(18, 32, 44, 0.55)',
    accent: '#267a86',
    danger: '#c4472f',
    grid: 'rgba(255, 255, 255, 0.06)',
    fallback: '#a8c0d1',
  },
  dark: {
    deep: [6, 18, 29],
    ocean: [11, 32, 48],
    shallow: [20, 55, 76],
    foam: [58, 116, 140],
    neutral: [60, 61, 47],
    neutralHigh: [79, 74, 53],
    mountain: [101, 98, 89],
    mountainHigh: [124, 119, 107],
    border: 'rgba(0, 0, 0, 0.55)',
    label: 'rgba(248, 250, 252, 0.92)',
    labelHalo: 'rgba(0, 0, 0, 0.75)',
    iconFill: 'rgba(12, 18, 24, 0.88)',
    iconLine: 'rgba(245, 250, 255, 0.55)',
    accent: '#7fd8c8',
    danger: '#ff8467',
    grid: 'rgba(255, 255, 255, 0.04)',
    fallback: '#081522',
  },
};

function hexRgb(hex) {
  const value = hex.replace('#', '');
  return [parseInt(value.slice(0, 2), 16), parseInt(value.slice(2, 4), 16), parseInt(value.slice(4, 6), 16)];
}

function shade(rgb, factor) {
  return [
    Math.max(0, Math.min(255, Math.round(rgb[0] * factor))),
    Math.max(0, Math.min(255, Math.round(rgb[1] * factor))),
    Math.max(0, Math.min(255, Math.round(rgb[2] * factor))),
  ];
}

function mix(a, b, t) {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

function rgba(rgb, alpha) {
  return `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${alpha})`;
}

function withAlpha(hex, alpha) {
  const [r, g, b] = hexRgb(hex);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

const clamp = (value, low, high) => Math.max(low, Math.min(high, value));

export function paletteFor(theme) {
  return PALETTES[theme === 'dark' ? 'dark' : 'light'];
}

export function createMapRenderer(canvas, { world, theme = 'light', onTap = null, preview = false, backdrop = null, frame = false, smooth = false } = {}) {
  const ctx = canvas.getContext('2d', { alpha: false });
  const palette = () => paletteFor(theme);
  const dpr = Math.min(2, typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1);
  let state = null;
  let terrainCanvas = document.createElement('canvas');
  let terrainCtx = null;
  let terrainFields = null;
  let terrainScale = 1;
  let terrainDirty = true;
  let terrainPaints = 0;
  let lastTerrainPaintMs = 0;
  let ownerCanvas = document.createElement('canvas');
  let ownerCtx = null;
  let ownerImage = null;
  let owner32 = null;
  let ownerDirty = true;
  let ownerPaints = 0;
  let lastOwnerPaintMs = 0;
  let borderPath = null;
  let selfPath = null;
  let lastPaint = -1;
  let lastLabelPaint = -1;
  let labels = [];
  let minimapCache = null;
  let minimapTime = 0;
  let marker = -1;
  let markerColor = null;
  let highlight = null;
  let ranges = [];
  let camera = { x: world.width / 2, y: world.height / 2, zoom: 2 };
  let width = 1;
  let height = 1;
  let pointers = new Map();
  let drag = null;
  let pinch = null;
  let destroyed = false;
  let shake = 0;
  let lastFrame = 0;
  let pulseCount = 0;
  const pulses = [];
  const particles = [];
  const flashes = [];
  const attackSeeds = new Map();

  function configure() {
    terrainFields = createTerrainFields(world);
    terrainScale = terrainScaleFor(world);
    terrainCanvas = document.createElement('canvas');
    terrainCtx = terrainCanvas.getContext('2d', { alpha: false });
    terrainDirty = true;
    ownerCanvas = document.createElement('canvas');
    ownerCanvas.width = world.width;
    ownerCanvas.height = world.height;
    ownerCtx = ownerCanvas.getContext('2d');
    ownerImage = ownerCtx.createImageData(world.width, world.height);
    owner32 = new Uint32Array(ownerImage.data.buffer);
    ownerDirty = true;
    borderPath = null;
    selfPath = null;
  }
  configure();

  function resize() {
    const rect = canvas.getBoundingClientRect();
    width = Math.max(1, Math.round(rect.width));
    height = Math.max(1, Math.round(rect.height));
    const pixelWidth = Math.round(width * dpr);
    const pixelHeight = Math.round(height * dpr);
    if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
      canvas.width = pixelWidth;
      canvas.height = pixelHeight;
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.imageSmoothingEnabled = false;
  }

  function fitToScreen(margin = 16) {
    const zoom = Math.min((width - margin * 2) / world.width, (height - margin * 2) / world.height);
    camera.zoom = clamp(zoom, 0.35, 14);
    camera.x = world.width / 2;
    camera.y = world.height / 2;
  }

  function clampCamera() {
    const halfW = width / (2 * camera.zoom);
    const halfH = height / (2 * camera.zoom);
    if (halfW * 2 >= world.width) camera.x = world.width / 2;
    else camera.x = clamp(camera.x, halfW, world.width - halfW);
    if (halfH * 2 >= world.height) camera.y = world.height / 2;
    else camera.y = clamp(camera.y, halfH, world.height - halfH);
    camera.zoom = clamp(camera.zoom, 0.35, 16);
  }

  function centerOn(tile, zoom = 4) {
    if (tile < 0) return;
    camera.x = (tile % world.width) + 0.5;
    camera.y = Math.floor(tile / world.width) + 0.5;
    camera.zoom = clamp(zoom, 0.35, 16);
    clampCamera();
  }

  function zoomAt(factor, clientX, clientY) {
    const rect = canvas.getBoundingClientRect();
    const px = clientX === undefined ? width / 2 : clientX - rect.left;
    const py = clientY === undefined ? height / 2 : clientY - rect.top;
    const beforeX = camera.x + (px - width / 2) / camera.zoom;
    const beforeY = camera.y + (py - height / 2) / camera.zoom;
    camera.zoom = clamp(camera.zoom * factor, 0.35, 16);
    camera.x = beforeX - (px - width / 2) / camera.zoom;
    camera.y = beforeY - (py - height / 2) / camera.zoom;
    clampCamera();
  }

  function screenToTile(clientX, clientY) {
    const rect = canvas.getBoundingClientRect();
    const x = camera.x + (clientX - rect.left - width / 2) / camera.zoom;
    const y = camera.y + (clientY - rect.top - height / 2) / camera.zoom;
    if (x < 0 || y < 0 || x >= world.width || y >= world.height) return -1;
    return Math.floor(y) * world.width + Math.floor(x);
  }

  function worldToScreen(tile) {
    const x = tile % world.width;
    const y = Math.floor(tile / world.width);
    return {
      x: (x + 0.5 - camera.x) * camera.zoom + width / 2,
      y: (y + 0.5 - camera.y) * camera.zoom + height / 2,
    };
  }

  function owners() {
    return state ? state.owner : null;
  }

  function paintTerrainLayer() {
    if (!terrainDirty && terrainCanvas.width > 1) return;
    const start = performance.now();
    const layer = paintTerrainPixels(world, palette(), terrainScale, terrainFields);
    if (terrainCanvas.width !== layer.width || terrainCanvas.height !== layer.height) {
      terrainCanvas.width = layer.width;
      terrainCanvas.height = layer.height;
    }
    terrainCtx = terrainCanvas.getContext('2d', { alpha: false });
    terrainCtx.putImageData(new ImageData(layer.data, layer.width, layer.height), 0, 0);
    terrainDirty = false;
    terrainPaints += 1;
    lastTerrainPaintMs = performance.now() - start;
    minimapCache = null;
  }

  function paintOwner(now) {
    if (!state) return;
    const wanted = ownerDirty || state.mapDirty || lastPaint < 0;
    if (!wanted) return;
    if (now - lastPaint < 90 && lastPaint >= 0) return;
    const start = performance.now();
    const terrain = world.terrain;
    const owner = state.owner;
    const humanId = state.humanId;
    const tick = state.tick;
    const fallout = state.fallout;
    const playerRgb = state.players.map((player) => hexRgb(player.color));
    const border = typeof Path2D === 'function' ? new Path2D() : null;
    const self = typeof Path2D === 'function' ? new Path2D() : null;
    const data = owner32;
    const OWNER_ALPHA = 205;
    const width = world.width;
    const height = world.height;
    for (let tile = 0; tile < terrain.length; tile += 1) {
      const kind = terrain[tile];
      let mine = owner[tile];
      if (kind === 0) mine = -1;
      const fallen = fallout && fallout[tile] > tick;
      if (mine >= 0 && playerRgb[mine]) {
        let rgb = playerRgb[mine];
        if (fallen) rgb = mix(rgb, [128, 116, 94], 0.55);
        else if (mine === humanId) rgb = mix(rgb, shade(rgb, 1.12), 0.08);
        data[tile] = (OWNER_ALPHA << 24) | (Math.round(rgb[2]) << 16) | (Math.round(rgb[1]) << 8) | Math.round(rgb[0]);
      } else if (mine < 0 && fallen) {
        const rgb = [140, 124, 98];
        data[tile] = (108 << 24) | (rgb[2] << 16) | (rgb[1] << 8) | rgb[0];
      } else {
        data[tile] = 0;
      }

      if (!border || mine < 0 || (kind !== 1 && kind !== 2)) continue;
      const x = tile % width;
      const y = (tile / width) | 0;
      if (x + 1 < width) {
        const other = owner[tile + 1];
        if (other !== mine && terrain[tile + 1] !== 0) {
          border.moveTo(x + 1, y);
          border.lineTo(x + 1, y + 1);
          if (mine === humanId) {
            self.moveTo(x + 1, y);
            self.lineTo(x + 1, y + 1);
          }
        }
      }
      if (y + 1 < height) {
        const other = owner[tile + width];
        if (other !== mine && terrain[tile + width] !== 0) {
          border.moveTo(x, y + 1);
          border.lineTo(x + 1, y + 1);
          if (mine === humanId) {
            self.moveTo(x, y + 1);
            self.lineTo(x + 1, y + 1);
          }
        }
      }
      if (x > 0) {
        const other = owner[tile - 1];
        if (other !== mine && terrain[tile - 1] !== 0 && other === -1) {
          border.moveTo(x, y);
          border.lineTo(x, y + 1);
          if (mine === humanId) {
            self.moveTo(x, y);
            self.lineTo(x, y + 1);
          }
        }
      }
      if (y > 0) {
        const other = owner[tile - width];
        if (other !== mine && terrain[tile - width] !== 0 && other === -1) {
          border.moveTo(x, y);
          border.lineTo(x + 1, y);
          if (mine === humanId) {
            self.moveTo(x, y);
            self.lineTo(x + 1, y);
          }
        }
      }
    }
    ownerCtx.putImageData(ownerImage, 0, 0);
    borderPath = border;
    selfPath = self;
    state.mapDirty = false;
    ownerDirty = false;
    lastPaint = now;
    ownerPaints += 1;
    lastOwnerPaintMs = performance.now() - start;
    if (now - lastLabelPaint > 900) {
      lastLabelPaint = now;
      labels = computeLabels();
    }
    minimapCache = null;
  }

  function computeLabels() {
    if (!state) return [];
    const sums = state.players.map(() => ({ x: 0, y: 0, n: 0 }));
    for (let tile = 0; tile < state.owner.length; tile += 1) {
      const owner = state.owner[tile];
      if (owner < 0) continue;
      const entry = sums[owner];
      if (!entry) continue;
      entry.x += tile % world.width;
      entry.y += Math.floor(tile / world.width);
      entry.n += 1;
    }
    return state.players
      .map((player, index) => {
        const entry = sums[index];
        if (!entry || !entry.n || !player.alive) return null;
        return {
          player,
          x: entry.x / entry.n,
          y: entry.y / entry.n,
          n: entry.n,
        };
      })
      .filter(Boolean);
  }

  function drawBorders() {
    if (!borderPath) return;
    ctx.save();
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.strokeStyle = palette().border;
    ctx.lineWidth = clamp(1.05 / camera.zoom, 0.12, 2);
    ctx.stroke(borderPath);
    if (selfPath && state) {
      const human = state.players[state.humanId];
      if (human) {
        ctx.strokeStyle = withAlpha(human.color, theme === 'dark' ? 0.95 : 0.85);
        ctx.lineWidth = clamp(1.9 / camera.zoom, 0.2, 3.2);
        ctx.stroke(selfPath);
      }
    }
    ctx.restore();
  }

  // Sparse, tile-anchored relief marks distinguish impassable mountains and water.
  function drawRelief() {
    const z = camera.zoom;
    if (z < 4) return;
    const left = Math.max(0, Math.floor((camera.x - width / (2 * z)) / 5) * 5);
    const top = Math.max(0, Math.floor((camera.y - height / (2 * z)) / 5) * 5);
    const right = Math.min(world.width, camera.x + width / (2 * z) + 2);
    const bottom = Math.min(world.height, camera.y + height / (2 * z) + 2);
    ctx.save();
    ctx.translate(width / 2 - camera.x * z, height / 2 - camera.y * z);
    ctx.scale(z, z);
    ctx.lineWidth = 0.19;
    for (let row = top; row < bottom; row += 5) {
      for (let col = left; col < right; col += 5) {
        const x = col + (row + col * 3) % 4;
        const y = row + (row * 3 + col) % 4;
        if (x >= world.width || y >= world.height) continue;
        const tile = y * world.width + x;
        const kind = world.terrain[tile];
        if (state.owner[tile] >= 0) continue;
        if (kind === 0) {
          ctx.strokeStyle = '#dbffff69';
          ctx.beginPath();
          ctx.moveTo(x - 1, y);
          ctx.quadraticCurveTo(x - 0.5, y - 0.35, x, y);
          ctx.quadraticCurveTo(x + 0.5, y + 0.35, x + 1, y);
          ctx.stroke();
        } else if (kind === 3) {
          ctx.fillStyle = '#514e50';
          ctx.beginPath();
          ctx.moveTo(x - 1.2, y + 1);
          ctx.lineTo(x, y - 1);
          ctx.lineTo(x + 1.2, y + 1);
          ctx.fill();
          ctx.fillStyle = '#fff9d3';
          ctx.beginPath();
          ctx.moveTo(x - 0.55, y - 0.1);
          ctx.lineTo(x, y - 1);
          ctx.lineTo(x + 0.55, y - 0.1);
          ctx.fill();
        } else if (kind === 2) {
          ctx.fillStyle = theme === 'dark' ? '#a4b78388' : '#5d713987';
          ctx.beginPath();
          ctx.moveTo(x - 0.7, y + 0.6);
          ctx.lineTo(x, y - 0.65);
          ctx.lineTo(x + 0.7, y + 0.6);
          ctx.fill();
        }
      }
    }
    ctx.restore();
  }

  function drawGrid() {
    // A very faint tile grid appears only when zoomed in, for a measured feel.
    if (camera.zoom < 4.2) return;
    const left = Math.max(0, Math.floor(camera.x - width / (2 * camera.zoom)));
    const top = Math.max(0, Math.floor(camera.y - height / (2 * camera.zoom)));
    const right = Math.min(world.width, Math.ceil(camera.x + width / (2 * camera.zoom)));
    const bottom = Math.min(world.height, Math.ceil(camera.y + height / (2 * camera.zoom)));
    if (right - left > 260 || bottom - top > 260) return;
    ctx.save();
    ctx.strokeStyle = palette().grid;
    ctx.lineWidth = 0.6;
    ctx.beginPath();
    for (let x = left; x <= right; x += 1) {
      const sx = (x - camera.x) * camera.zoom + width / 2;
      ctx.moveTo(sx, 0);
      ctx.lineTo(sx, height);
    }
    for (let y = top; y <= bottom; y += 1) {
      const sy = (y - camera.y) * camera.zoom + height / 2;
      ctx.moveTo(0, sy);
      ctx.lineTo(width, sy);
    }
    ctx.stroke();
    ctx.restore();
  }

  function drawLabels() {
    if (!state || camera.zoom < 1.1) return;
    const colors = palette();
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const size = clamp(10 + camera.zoom * 0.7, 10, 15);
    ctx.font = `600 ${size}px -apple-system, BlinkMacSystemFont, system-ui, sans-serif`;
    for (const label of labels) {
      const point = worldToScreen(Math.floor(label.y) * world.width + Math.floor(label.x));
      if (point.x < -80 || point.x > width + 80 || point.y < 20 || point.y > height - 20) continue;
      ctx.lineWidth = 3;
      ctx.strokeStyle = colors.labelHalo;
      ctx.fillStyle = colors.label;
      const text = label.player.name.toUpperCase();
      const capital = worldToScreen(label.player.capital);
      const y = Math.abs(point.x - capital.x) < 50 && Math.abs(point.y - capital.y) < 28
        ? capital.y + 17 : point.y;
      ctx.strokeText(text, point.x, y);
      ctx.fillText(text, point.x, y);
    }
    ctx.restore();
  }

  function drawFort(size, color) {
    ctx.save();
    ctx.scale(size / 12, size / 12);
    ctx.strokeStyle = '#16243a';
    ctx.lineWidth = 1.6;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(0, -4);
    ctx.lineTo(0, -22);
    ctx.stroke();
    ctx.fillStyle = color;
    ctx.fillRect(0, -22, 12, 7);
    ctx.strokeRect(0, -22, 12, 7);
    ctx.fillStyle = '#fff4d1';
    ctx.beginPath();
    ctx.moveTo(-11, 5);
    for (const [x, y] of [[-11,-10],[-6,-10],[-6,-5],[-3,-5],[-3,-12],[3,-12],[3,-5],[6,-5],[6,-10],[11,-10],[11,5]]) ctx.lineTo(x, y);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#233147';
    ctx.fillRect(-3, -2, 6, 7);
    ctx.restore();
  }

  function drawCapital(player) {
    const point = worldToScreen(player.capital);
    if (point.x < -20 || point.x > width + 20 || point.y < -20 || point.y > height + 20) return;
    const human = state && player.id === state.humanId;
    const size = human ? 14 : clamp(camera.zoom * 2, 5, 12);
    ctx.save();
    ctx.translate(point.x, point.y);
    drawFort(size, player.color);
    ctx.restore();
  }

  function drawBuilding(building) {
    const player = state && state.players[building.owner];
    if (!player) return;
    const point = worldToScreen(building.tile);
    if (point.x < -20 || point.x > width + 20 || point.y < -20 || point.y > height + 20) return;
    const progress = state ? (state.tick - building.startedAt) / Math.max(1, building.completeAt - building.startedAt) : 1;
    const complete = progress >= 1;
    const size = clamp(camera.zoom * 2.1, 7, 15);
    ctx.save();
    ctx.translate(point.x, point.y);
    ctx.globalAlpha = complete ? 1 : 0.68;
    ctx.fillStyle = palette().iconFill;
    ctx.strokeStyle = player.color;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    if (building.type === 'city') {
      ctx.rect(-size * 0.55, -size * 0.55, size * 1.1, size * 1.1);
    } else if (building.type === 'port') {
      ctx.arc(0, 0, size * 0.55, 0, Math.PI * 2);
    } else if (building.type === 'factory') {
      for (let i = 0; i < 6; i += 1) {
        const angle = (Math.PI / 3) * i - Math.PI / 6;
        const px = Math.cos(angle) * size * 0.62;
        const py = Math.sin(angle) * size * 0.62;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
    } else if (building.type === 'defense') {
      ctx.moveTo(0, -size * 0.7);
      ctx.lineTo(size * 0.66, -size * 0.3);
      ctx.lineTo(size * 0.5, size * 0.35);
      ctx.lineTo(0, size * 0.75);
      ctx.lineTo(-size * 0.5, size * 0.35);
      ctx.lineTo(-size * 0.66, -size * 0.3);
      ctx.closePath();
    } else {
      // silo: up-pointing launch triangle
      ctx.moveTo(0, -size * 0.7);
      ctx.lineTo(size * 0.66, size * 0.55);
      ctx.lineTo(-size * 0.66, size * 0.55);
      ctx.closePath();
    }
    ctx.fill();
    ctx.stroke();
    if (!complete) {
      ctx.strokeStyle = withAlpha(player.color, 0.95);
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, size * 1.05, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * clamp(progress, 0, 1));
      ctx.stroke();
    } else if (building.level > 1) {
      ctx.fillStyle = palette().labelHalo;
      ctx.font = '600 8px -apple-system, BlinkMacSystemFont, system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(building.level), 0, size * 1.25);
    }
    ctx.restore();
  }

  function drawAttack(attack, now) {
    if (!state) return;
    const attacker = state.players[attack.attacker];
    if (!attacker) return;
    const from = worldToScreen(attack.source ?? attacker.capital);
    const to = worldToScreen(attack.target);
    if ((from.x < -60 && to.x < -60) || (from.x > width + 60 && to.x > width + 60)) return;
    if ((from.y < -60 && to.y < -60) || (from.y > height + 60 && to.y > height + 60)) return;
    const midX = (from.x + to.x) / 2;
    const midY = (from.y + to.y) / 2;
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const length = Math.sqrt(dx * dx + dy * dy) || 1;
    const bend = Math.min(46, length * 0.16);
    const controlX = midX - (dy / length) * bend;
    const controlY = midY + (dx / length) * bend;
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.setLineDash([5, 7]);
    ctx.lineDashOffset = -((now / 32) % 12);
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.32)';
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.moveTo(from.x, from.y);
    ctx.quadraticCurveTo(controlX, controlY, to.x, to.y);
    ctx.stroke();
    ctx.strokeStyle = withAlpha(attacker.color, 0.9);
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.setLineDash([]);
    const angle = Math.atan2(to.y - controlY, to.x - controlX);
    const pulse = 6 + Math.sin(now / 260) * 1.6;
    ctx.fillStyle = withAlpha(attacker.color, 0.16);
    ctx.strokeStyle = withAlpha(attacker.color, 0.85);
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.arc(to.x, to.y, pulse + 2, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    const flow = ((now / 1200 + attack.id * 0.17) % 1);
    const flowX = (1 - flow) * (1 - flow) * from.x + 2 * (1 - flow) * flow * controlX + flow * flow * to.x;
    const flowY = (1 - flow) * (1 - flow) * from.y + 2 * (1 - flow) * flow * controlY + flow * flow * to.y;
    ctx.fillStyle = withAlpha(attacker.color, 0.8);
    ctx.beginPath();
    ctx.arc(flowX, flowY, 2.1, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = withAlpha(attacker.color, 0.95);
    ctx.beginPath();
    ctx.moveTo(to.x + Math.cos(angle) * 8, to.y + Math.sin(angle) * 8);
    ctx.lineTo(to.x + Math.cos(angle + 2.5) * 6, to.y + Math.sin(angle + 2.5) * 6);
    ctx.lineTo(to.x + Math.cos(angle - 2.5) * 6, to.y + Math.sin(angle - 2.5) * 6);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  function drawBoat(boat) {
    if (!state) return;
    const owner = state.players[boat.owner];
    if (!owner) return;
    const from = worldToScreen(boat.from);
    const to = worldToScreen(boat.to);
    const p = clamp(boat.progress, 0, 1);
    const x = from.x + (to.x - from.x) * p;
    const y = from.y + (to.y - from.y) * p;
    const angle = Math.atan2(to.y - from.y, to.x - from.x);
    ctx.save();
    ctx.globalAlpha = 0.8;
    ctx.setLineDash([3, 8]);
    ctx.strokeStyle = withAlpha(owner.color, 0.5);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(from.x, from.y);
    ctx.lineTo(to.x, to.y);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.translate(x, y);
    ctx.rotate(angle);
    ctx.fillStyle = withAlpha(owner.color, 0.95);
    ctx.strokeStyle = 'rgba(0,0,0,0.45)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(6, 0);
    ctx.lineTo(-4, 3.6);
    ctx.lineTo(-2.5, 0);
    ctx.lineTo(-4, -3.6);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  function drawMissile(missile, now) {
    if (!state) return;
    const owner = state.players[missile.owner];
    if (!owner) return;
    const from = worldToScreen(missile.from);
    const to = worldToScreen(missile.to);
    const p = clamp(missile.progress, 0, 1);
    const arc = Math.sin(p * Math.PI) * 46;
    const x = from.x + (to.x - from.x) * p;
    const y = from.y + (to.y - from.y) * p - arc;
    ctx.save();
    ctx.strokeStyle = withAlpha(owner.color, 0.45);
    ctx.lineWidth = 1.2;
    ctx.setLineDash([2, 5]);
    ctx.beginPath();
    ctx.moveTo(from.x, from.y);
    ctx.quadraticCurveTo((from.x + to.x) / 2, Math.min(from.y, to.y) - 70, to.x, to.y);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = withAlpha(owner.color, 0.95);
    ctx.beginPath();
    ctx.arc(x, y, 2.6, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.5)';
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    ctx.arc(x, y, 6, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  function drawTradeShip(ship) {
    if (!state || camera.zoom < 1.8) return;
    const from = worldToScreen(ship.from);
    const to = worldToScreen(ship.to);
    const p = clamp(ship.progress, 0, 1);
    const x = from.x + (to.x - from.x) * p;
    const y = from.y + (to.y - from.y) * p;
    ctx.save();
    ctx.fillStyle = 'rgba(255, 238, 190, 0.8)';
    ctx.beginPath();
    ctx.arc(x, y, 1.6, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function drawRanges() {
    for (const range of ranges) {
      const point = worldToScreen(range.tile);
      const radius = range.radius * camera.zoom;
      ctx.save();
      ctx.strokeStyle = range.color || palette().accent;
      ctx.fillStyle = withAlpha(range.color || palette().accent, 0.06);
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 6]);
      ctx.beginPath();
      ctx.arc(point.x, point.y, radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }
  }

  function drawEffects(now, dt) {
    // Expansion pulses: source-over so a crowded front glows, never whites out.
    ctx.save();
    ctx.globalCompositeOperation = 'source-over';
    for (const pulse of pulses) {
      const age = (now - pulse.start) / 900;
      if (age >= 1) continue;
      const point = worldToScreen(pulse.tile);
      if (point.x < -20 || point.x > width + 20 || point.y < -20 || point.y > height + 20) continue;
      const radius = 2.5 + age * 5.5;
      ctx.fillStyle = rgba(hexRgb(pulse.color), (1 - age) * 0.22);
      ctx.beginPath();
      ctx.arc(point.x, point.y, radius, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
    ctx.save();
    ctx.globalCompositeOperation = theme === 'dark' ? 'lighter' : 'source-over';
    // Particles.
    for (const particle of particles) {
      const age = (now - particle.start) / particle.life;
      if (age >= 1) continue;
      const x = particle.x + particle.vx * age;
      const y = particle.y + particle.vy * age + particle.gravity * age * age;
      const point = worldToScreen(Math.floor(y) * world.width + Math.floor(x));
      ctx.fillStyle = rgba(hexRgb(particle.color), (1 - age) * particle.alpha);
      ctx.beginPath();
      ctx.arc(point.x, point.y, particle.size * (1 - age * 0.4), 0, Math.PI * 2);
      ctx.fill();
    }
    // Nuke flashes.
    for (const flash of flashes) {
      const age = (now - flash.start) / flash.life;
      if (age >= 1) continue;
      const point = worldToScreen(flash.tile);
      const radius = flash.radius * camera.zoom * (0.3 + age * 1.8);
      const gradient = ctx.createRadialGradient(point.x, point.y, 0, point.x, point.y, radius);
      gradient.addColorStop(0, rgba(hexRgb(flash.color), (1 - age) * 0.75));
      gradient.addColorStop(0.5, rgba(hexRgb(flash.color), (1 - age) * 0.24));
      gradient.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = gradient;
      ctx.beginPath();
      ctx.arc(point.x, point.y, radius, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
    // Drop dead effects occasionally.
    if (pulses.length > 180) pulses.splice(0, pulses.length - 180);
    if (particles.length > 360) particles.splice(0, particles.length - 360);
    if (flashes.length > 24) flashes.splice(0, flashes.length - 24);
    shake = Math.max(0, shake - dt * 42);
  }

  function drawFrame() {
    const mapX = width / 2 - camera.x * camera.zoom;
    const mapY = height / 2 - camera.y * camera.zoom;
    const mapW = world.width * camera.zoom;
    const mapH = world.height * camera.zoom;
    const pad = 7;
    const radius = 6;
    const x = mapX - pad;
    const y = mapY - pad;
    const w = mapW + pad * 2;
    const h = mapH + pad * 2;
    ctx.save();
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(x, y, w, h, radius);
    else ctx.rect(x, y, w, h);
    ctx.fillStyle = 'rgba(4, 10, 15, 0.32)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.restore();
  }

  function draw(now) {
    if (destroyed) return;
    resizeIfNeeded();
    if (terrainDirty) paintTerrainLayer();
    if (state) paintOwner(now);
    const dt = lastFrame ? Math.min(0.1, (now - lastFrame) / 1000) : 0;
    lastFrame = now;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = backdrop || palette().fallback;
    ctx.fillRect(0, 0, width, height);
    if (frame) drawFrame();
    const jitterX = shake ? (Math.random() - 0.5) * shake : 0;
    const jitterY = shake ? (Math.random() - 0.5) * shake : 0;
    ctx.save();
    ctx.translate(width / 2 + jitterX, height / 2 + jitterY);
    ctx.scale(camera.zoom, camera.zoom);
    ctx.translate(-camera.x, -camera.y);
    if (terrainCanvas.width > 1) {
      if (smooth) {
        ctx.shadowColor = 'rgba(0, 0, 0, 0.45)';
        ctx.shadowBlur = 26;
      }
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(terrainCanvas, 0, 0, world.width, world.height);
      if (state && ownerCanvas.width) {
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(ownerCanvas, 0, 0, world.width, world.height);
      }
      ctx.imageSmoothingEnabled = false;
      ctx.shadowBlur = 0;
      ctx.shadowColor = 'transparent';
    }
    ctx.restore();
    if (state) {
      ctx.save();
      ctx.translate(width / 2 + jitterX, height / 2 + jitterY);
      ctx.scale(camera.zoom, camera.zoom);
      ctx.translate(-camera.x, -camera.y);
      drawBorders();
      ctx.restore();
    }
    if (state) drawRelief();
    drawGrid();
    drawRanges();
    if (state) {
      const attacks = state.attacks.filter((attack) => attack.attacker !== undefined);
      for (const attack of attacks) drawAttack(attack, now);
      for (const boat of state.boats) drawBoat(boat);
      for (const missile of state.missiles) drawMissile(missile, now);
      for (const ship of state.tradeShips) drawTradeShip(ship);
      for (const player of state.players) {
        if (!player.alive) continue;
        if (player.tiles < 1) continue;
        drawCapital(player);
      }
      for (const building of state.buildings) drawBuilding(building);
      drawLabels();
    }
    drawEffects(now, dt);
    if (marker >= 0) drawMarker(now);
    if (highlight) drawHighlight();
  }

  function drawMarker(now) {
    const point = worldToScreen(marker);
    const pulse = 1 + Math.sin(now / 320) * 0.12;
    ctx.save();
    ctx.translate(point.x, point.y);
    ctx.strokeStyle = markerColor || palette().accent;
    ctx.fillStyle = withAlpha(markerColor || palette().accent, 0.2);
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0, 0, 9 * pulse, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    drawFort(16, markerColor || palette().accent);
    ctx.restore();
  }

  function drawHighlight() {
    const point = worldToScreen(highlight.tile);
    const radius = (highlight.radius || 1.2) * camera.zoom;
    ctx.save();
    ctx.strokeStyle = highlight.valid ? palette().accent : palette().danger;
    ctx.fillStyle = highlight.valid ? withAlpha(palette().accent, 0.14) : withAlpha(palette().danger, 0.14);
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(point.x, point.y, Math.max(7, radius), 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  function resizeIfNeeded() {
    const rect = canvas.getBoundingClientRect();
    if (Math.round(rect.width) === width && Math.round(rect.height) === height) return;
    resize();
  }

  function addParticles(tile, color, count, power) {
    const x = (tile % world.width) + 0.5;
    const y = Math.floor(tile / world.width) + 0.5;
    for (let i = 0; i < count; i += 1) {
      const angle = Math.random() * Math.PI * 2;
      const speed = (0.3 + Math.random()) * power;
      particles.push({
        x,
        y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        gravity: 0.06,
        size: 1 + Math.random() * 2.2,
        color,
        alpha: 0.55 + Math.random() * 0.4,
        life: 450 + Math.random() * 500,
        start: performance.now(),
      });
    }
  }

  function handleEvents(events, now = performance.now()) {
    if (!state) return;
    let fronts = 0;
    for (const event of events) {
      if (event.type === 'front') {
        fronts += 1;
        if (fronts % 3 !== 1 && events.length > 40) continue;
        if (pulses.length >= 180) continue;
        const player = state.players[event.owner];
        if (!player) continue;
        pulses.push({ tile: event.tile, color: player.color, start: now });
        pulseCount += 1;
        if (pulseCount % 6 === 0) addParticles(event.tile, player.color, 1, 0.65);
      } else if (event.type === 'nukeImpact') {
        ownerDirty = true;
        const attacker = state.players[event.owner];
        flashes.push({ tile: event.tile, color: attacker ? attacker.color : '#ffbb66', radius: event.outer, start: now, life: 1200 });
        shake = Math.min(18, 8 + event.outer * 0.16);
        addParticles(event.tile, '#ffd18a', 34, 3.4);
        addParticles(event.tile, '#ff7a45', 20, 2.2);
      } else if (event.type === 'landing') {
        const player = state.players[event.owner];
        if (player) {
          flashes.push({ tile: event.tile, color: player.color, radius: 7, start: now, life: 500 });
          addParticles(event.tile, player.color, 8, 1.4);
        }
      } else if (event.type === 'built') {
        const player = state.players[event.owner];
        if (player) addParticles(event.building.tile, player.color, 4, 0.6);
      } else if (event.type === 'attackStarted') {
        const player = state.players[event.attacker];
        if (player) addParticles(event.target, player.color, 3, 0.5);
      }
    }
  }

  function drawMinimap(target) {
    if (!target || !state) return;
    const now = performance.now();
    if (now - minimapTime < 320) return;
    minimapTime = now;
    const rect = target.getBoundingClientRect();
    const pixelWidth = Math.max(1, Math.round(rect.width * dpr));
    const pixelHeight = Math.max(1, Math.round(rect.height * dpr));
    if (target.width !== pixelWidth || target.height !== pixelHeight) {
      target.width = pixelWidth;
      target.height = pixelHeight;
    }
    const context = target.getContext('2d');
    context.imageSmoothingEnabled = true;
    context.clearRect(0, 0, target.width, target.height);
    if (terrainCanvas.width > 1) context.drawImage(terrainCanvas, 0, 0, target.width, target.height);
    if (ownerCanvas.width) context.drawImage(ownerCanvas, 0, 0, target.width, target.height);
    const visibleLeft = camera.x - width / (2 * camera.zoom);
    const visibleTop = camera.y - height / (2 * camera.zoom);
    const visibleWidth = width / camera.zoom;
    const visibleHeight = height / camera.zoom;
    context.strokeStyle = 'rgba(255, 255, 255, 0.85)';
    context.lineWidth = Math.max(1, dpr * 0.9);
    context.strokeRect(
      (visibleLeft / world.width) * target.width,
      (visibleTop / world.height) * target.height,
      (visibleWidth / world.width) * target.width,
      (visibleHeight / world.height) * target.height,
    );
    const human = state.players[state.humanId];
    if (human) {
      context.fillStyle = human.color;
      const x = ((human.capital % world.width) / world.width) * target.width;
      const y = (Math.floor(human.capital / world.width) / world.height) * target.height;
      context.beginPath();
      context.arc(x, y, Math.max(2, dpr * 1.2), 0, Math.PI * 2);
      context.fill();
    }
  }

  function minimapTile(target, clientX, clientY) {
    const rect = target.getBoundingClientRect();
    const x = Math.floor(((clientX - rect.left) / rect.width) * world.width);
    const y = Math.floor(((clientY - rect.top) / rect.height) * world.height);
    if (x < 0 || y < 0 || x >= world.width || y >= world.height) return -1;
    return y * world.width + x;
  }

  function onPointerDown(event) {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    canvas.setPointerCapture?.(event.pointerId);
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (pointers.size === 1) {
      drag = { startX: event.clientX, startY: event.clientY, x: event.clientX, y: event.clientY, moved: 0, time: performance.now() };
      canvas.style.cursor = 'grabbing';
    } else if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      pinch = {
        distance: Math.hypot(a.x - b.x, a.y - b.y),
        zoom: camera.zoom,
        centerX: (a.x + b.x) / 2,
        centerY: (a.y + b.y) / 2,
        cameraX: camera.x,
        cameraY: camera.y,
      };
      drag = null;
    }
    event.preventDefault();
  }

  function onPointerMove(event) {
    if (!pointers.has(event.pointerId)) return;
    const previous = pointers.get(event.pointerId);
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (pointers.size === 2 && pinch) {
      const [a, b] = [...pointers.values()];
      const distance = Math.hypot(a.x - b.x, a.y - b.y);
      const rect = canvas.getBoundingClientRect();
      const centerX = (a.x + b.x) / 2 - rect.left;
      const centerY = (a.y + b.y) / 2 - rect.top;
      const factor = distance / Math.max(1, pinch.distance);
      const beforeX = pinch.cameraX + (centerX - width / 2) / pinch.zoom;
      const beforeY = pinch.cameraY + (centerY - height / 2) / pinch.zoom;
      camera.zoom = clamp(pinch.zoom * factor, 0.35, 16);
      camera.x = beforeX - (centerX - width / 2) / camera.zoom;
      camera.y = beforeY - (centerY - height / 2) / camera.zoom;
      clampCamera();
    } else if (pointers.size === 1 && drag) {
      const dx = event.clientX - previous.x;
      const dy = event.clientY - previous.y;
      drag.moved += Math.abs(dx) + Math.abs(dy);
      if (drag.moved > 5) {
        camera.x -= dx / camera.zoom;
        camera.y -= dy / camera.zoom;
        clampCamera();
      }
    }
    event.preventDefault();
  }

  function onPointerUp(event) {
    const wasSingle = pointers.size === 1;
    pointers.delete(event.pointerId);
    if (pointers.size < 2) pinch = null;
    if (wasSingle && drag) {
      const elapsed = performance.now() - drag.time;
      if (drag.moved < 8 && elapsed < 700) {
        const tile = screenToTile(event.clientX, event.clientY);
        if (tile >= 0 && onTap) onTap(tile, { x: event.clientX, y: event.clientY });
      }
    }
    if (!pointers.size) {
      drag = null;
      canvas.style.cursor = '';
    }
    event.preventDefault();
  }

  function onPointerCancel(event) {
    pointers.delete(event.pointerId);
    if (!pointers.size) {
      drag = null;
      pinch = null;
    }
  }

  function onWheel(event) {
    event.preventDefault();
    zoomAt(Math.exp(-event.deltaY * 0.0012), event.clientX, event.clientY);
  }

  function onContextMenu(event) {
    event.preventDefault();
  }

  function onKeyDown(event) {
    if (event.target !== canvas) return;
    const step = 22 / camera.zoom;
    if (event.key === 'ArrowLeft') camera.x -= step;
    else if (event.key === 'ArrowRight') camera.x += step;
    else if (event.key === 'ArrowUp') camera.y -= step;
    else if (event.key === 'ArrowDown') camera.y += step;
    else if (event.key === '+' || event.key === '=') camera.zoom *= 1.2;
    else if (event.key === '-') camera.zoom /= 1.2;
    else return;
    clampCamera();
    event.preventDefault();
  }

  const options = { passive: false };
  canvas.addEventListener('pointerdown', onPointerDown, options);
  canvas.addEventListener('pointermove', onPointerMove, options);
  canvas.addEventListener('pointerup', onPointerUp, options);
  canvas.addEventListener('pointercancel', onPointerCancel, options);
  canvas.addEventListener('wheel', onWheel, options);
  canvas.addEventListener('contextmenu', onContextMenu);
  canvas.addEventListener('keydown', onKeyDown);
  if (typeof ResizeObserver === 'function') {
    const observer = new ResizeObserver(() => resize());
    observer.observe(canvas);
    canvas.__borderfallObserver = observer;
  }

  resize();

  return {
    setState(next) {
      const changedWorld = state ? state.world !== next.world : Boolean(next && next.world && next.world !== world);
      if (next && next.world) world = next.world;
      state = next;
      if (changedWorld) configure();
      lastPaint = -1;
      ownerDirty = true;
      if (state) state.mapDirty = true;
    },
    getState() {
      return state;
    },
    setTheme(next) {
      if (next === theme) return;
      theme = next === 'dark' ? 'dark' : 'light';
      terrainDirty = true;
      lastPaint = -1;
      ownerDirty = true;
      if (state) state.mapDirty = true;
    },
    getStats() {
      return {
        terrainScale,
        terrainPixels: terrainCanvas.width * terrainCanvas.height,
        terrainPaints,
        lastTerrainPaintMs,
        ownerPaints,
        lastOwnerPaintMs,
        terrainDirty,
        ownerDirty,
      };
    },
    setMarker(tile, color = null) {
      marker = tile;
      markerColor = color;
    },
    clearMarker() {
      marker = -1;
      markerColor = null;
    },
    setHighlight(tile, { valid = true, radius = 1.2 } = {}) {
      highlight = tile >= 0 ? { tile, valid, radius } : null;
    },
    clearHighlight() {
      highlight = null;
    },
    setRanges(list) {
      ranges = Array.isArray(list) ? list : [];
    },
    clearRanges() {
      ranges = [];
    },
    handleEvents,
    draw,
    drawMinimap,
    minimapTile,
    fitToScreen() {
      fitToScreen();
    },
    centerOn,
    zoomBy(factor) {
      zoomAt(factor);
    },
    resize,
    screenToTile,
    worldToScreen,
    getCamera() {
      return { ...camera };
    },
    getWorld() {
      return world;
    },
    setWorld(nextWorld) {
      world = nextWorld;
      configure();
      labels = [];
      lastPaint = -1;
    },
    spawnBurst(tile, color, count = 8, power = 1.4) {
      addParticles(tile, color, count, power);
    },
    destroy() {
      destroyed = true;
      canvas.removeEventListener('pointerdown', onPointerDown, options);
      canvas.removeEventListener('pointermove', onPointerMove, options);
      canvas.removeEventListener('pointerup', onPointerUp, options);
      canvas.removeEventListener('pointercancel', onPointerCancel, options);
      canvas.removeEventListener('wheel', onWheel, options);
      canvas.removeEventListener('contextmenu', onContextMenu);
      canvas.removeEventListener('keydown', onKeyDown);
      if (canvas.__borderfallObserver) canvas.__borderfallObserver.disconnect();
      canvas.__borderfallObserver = null;
      pointers = new Map();
      pulses.length = 0;
      particles.length = 0;
      flashes.length = 0;
    },
  };
}

/** A neutral terrain-only preview canvas, used by menu and setup thumbnails. */
export function createPreviewBitmap(world, theme, targetWidth = 340) {
  const scale = Math.min(1, targetWidth / world.width);
  const layer = paintTerrainPixels(world, paletteFor(theme), scale);
  const canvas = document.createElement('canvas');
  canvas.width = layer.width;
  canvas.height = layer.height;
  const ctx = canvas.getContext('2d');
  ctx.putImageData(new ImageData(layer.data, layer.width, layer.height), 0, 0);
  return canvas;
}
