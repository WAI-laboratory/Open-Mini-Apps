/**
 * Pocket Evolution — the microscope.
 *
 * Canvas 2D is enough here: terrain paints at k×k sub-cells per tile from
 * bilinearly sampled climate fields and is scaled with smoothing, while
 * organisms are small vector creatures in screen space with a 1px outline
 * and a soft cast shadow.
 * There is no DOM node per organism, no per-frame gradient allocation in the
 * hot path and no simulation work in the renderer. Interpolated positions use
 * the fixed-step accumulator so movement stays smooth at 60 fps.
 */

import { phenotype } from './genome.js';
import { PALETTES, dirtyPixelRect, paintTerrainImage, terrainGridScale } from './terrain-art.js';

const SHADOW_CSS = {
  dark: 'rgba(0, 0, 0, 0.9)',
  light: 'rgba(18, 52, 42, 0.9)',
};

const SHAPE_PATHS = ['teardrop', 'oval', 'dart', 'blob', 'segmented', 'star', 'speck'];

function clamp(value, min, max) {
  return value < min ? min : value > max ? max : value;
}

function hashNoise(x, y, seed) {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(seed | 0, 2246822519);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function mix(a, b, t) {
  const left = a || [0, 0, 0];
  const right = b || left;
  const amount = clamp(t, 0, 1);
  return [left[0] + (right[0] - left[0]) * amount, left[1] + (right[1] - left[1]) * amount, left[2] + (right[2] - left[2]) * amount];
}

function rgbString(rgb, alpha = 1) {
  return alpha >= 1
    ? `rgb(${Math.round(rgb[0])} ${Math.round(rgb[1])} ${Math.round(rgb[2])})`
    : `rgba(${Math.round(rgb[0])}, ${Math.round(rgb[1])}, ${Math.round(rgb[2])}, ${alpha})`;
}

const RGB_CACHE = new Map();

function hexToRgb(hex) {
  const key = String(hex);
  const cached = RGB_CACHE.get(key);
  if (cached) return cached;
  const value = parseInt(key.replace('#', ''), 16);
  const rgb = Number.isFinite(value) ? [(value >> 16) & 255, (value >> 8) & 255, value & 255] : [141, 247, 192];
  RGB_CACHE.set(key, rgb);
  return rgb;
}

function lighten(rgb, amount) {
  return [rgb[0] + (255 - rgb[0]) * amount, rgb[1] + (255 - rgb[1]) * amount, rgb[2] + (255 - rgb[2]) * amount];
}

function darken(rgb, amount) {
  return [rgb[0] * (1 - amount), rgb[1] * (1 - amount), rgb[2] * (1 - amount)];
}

function roundedRect(ctx, x, y, w, h, radius) {
  const r = Math.min(radius, h / 2, w / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function setBodyPath(ctx, shape, rx, ry, wobble, phase) {
  ctx.beginPath();
  switch (shape) {
    case 'oval':
      ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
      break;
    case 'dart':
      ctx.moveTo(rx * 1.18, 0);
      ctx.bezierCurveTo(rx * 0.35, -ry * 0.92, -rx * 0.45, -ry * 0.7, -rx * 0.92, -ry * 0.34);
      ctx.lineTo(-rx * 0.62, 0);
      ctx.lineTo(-rx * 0.92, ry * 0.34);
      ctx.bezierCurveTo(-rx * 0.45, ry * 0.7, rx * 0.35, ry * 0.92, rx * 1.18, 0);
      ctx.closePath();
      break;
    case 'blob': {
      const points = 9;
      for (let i = 0; i <= points; i += 1) {
        const angle = (i / points) * Math.PI * 2;
        const radius = 1 + Math.sin(angle * 3 + phase) * wobble + Math.sin(angle * 5 - phase * 0.7) * wobble * 0.45;
        const x = Math.cos(angle) * rx * radius;
        const y = Math.sin(angle) * ry * radius;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.closePath();
      break;
    }
    case 'segmented': {
      ctx.ellipse(rx * 0.62, 0, rx * 0.42, ry * 0.74, 0, 0, Math.PI * 2);
      ctx.ellipse(0, 0, rx * 0.48, ry, 0, 0, Math.PI * 2);
      ctx.ellipse(-rx * 0.58, 0, rx * 0.38, ry * 0.66, 0, 0, Math.PI * 2);
      break;
    }
    case 'star': {
      const points = 7;
      for (let i = 0; i < points * 2; i += 1) {
        const angle = (i / (points * 2)) * Math.PI * 2;
        const radius = i % 2 === 0 ? 1.08 : 0.62;
        const x = Math.cos(angle) * rx * radius;
        const y = Math.sin(angle) * ry * radius;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.closePath();
      break;
    }
    case 'speck':
      ctx.ellipse(0, 0, rx * 0.82, ry, 0, 0, Math.PI * 2);
      break;
    case 'teardrop':
    default:
      ctx.moveTo(rx * 1.16, 0);
      ctx.bezierCurveTo(rx * 0.5, -ry * 0.9, -rx * 0.56, -ry * 0.85, -rx * 0.98, -ry * 0.28);
      ctx.bezierCurveTo(-rx * 1.05, 0, -rx * 0.8, ry * 0.72, -rx * 0.25, ry * 0.9);
      ctx.bezierCurveTo(rx * 0.45, ry * 0.86, rx * 0.9, ry * 0.4, rx * 1.16, 0);
      ctx.closePath();
      break;
  }
}

function bodyShape(species) {
  return species && SHAPE_PATHS.includes(species.shape) ? species.shape : 'speck';
}

function speciesMapFor(world, cache) {
  if (!cache.map || cache.length !== world.species.length) {
    cache.map = new Map(world.species.map((species) => [species.id, species]));
    cache.length = world.species.length;
  }
  return cache.map;
}

/**
 * Draws one large creature for the species creator. This is the same body
 * language as the simulation, so the preview is an honest silhouette rather
 * than a separate illustration.
 */
export function drawSpeciesPreview(canvas, creature, clock = 0) {
  if (!canvas || !canvas.getContext) return;
  const ctx = canvas.getContext('2d');
  const ratio = Math.min(2, typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1);
  const cssWidth = Math.max(220, canvas.clientWidth || canvas.width || 300);
  const cssHeight = Math.max(120, canvas.clientHeight || canvas.height || 160);
  const pixelWidth = Math.round(cssWidth * ratio);
  const pixelHeight = Math.round(cssHeight * ratio);
  if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
    canvas.width = pixelWidth;
    canvas.height = pixelHeight;
  }
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  const dark = creature.theme !== 'light';
  const pal = dark ? PALETTES.dark : PALETTES.light;
  const background = ctx.createRadialGradient(cssWidth / 2, cssHeight / 2, 8, cssWidth / 2, cssHeight / 2, Math.max(cssWidth, cssHeight) * 0.68);
  background.addColorStop(0, dark ? 'rgba(24, 74, 68, 0.56)' : 'rgba(198, 232, 212, 0.72)');
  background.addColorStop(1, dark ? 'rgba(4, 9, 12, 0.92)' : 'rgba(241, 248, 243, 0.92)');
  ctx.fillStyle = background;
  ctx.fillRect(0, 0, cssWidth, cssHeight);
  ctx.save();
  ctx.globalAlpha = 0.18;
  ctx.strokeStyle = dark ? '#9df7d8' : '#39745f';
  ctx.lineWidth = 1;
  for (let i = 1; i < 5; i += 1) {
    ctx.beginPath();
    ctx.arc(cssWidth / 2, cssHeight / 2, i * Math.min(cssWidth, cssHeight) * 0.09, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.restore();

  const ph = phenotype(creature.genome);
  const radius = Math.min(62, 18 + (ph.radius - 0.7) * 12);
  const pulse = 1 + Math.sin(clock * 1.7) * 0.035;
  const primary = creature.primary || '#8df7c0';
  const secondary = creature.secondary || '#38d9ff';
  const rgb = hexToRgb(primary);
  const second = hexToRgb(secondary);
  const shape = SHAPE_PATHS.includes(creature.shape) ? creature.shape : 'teardrop';
  ctx.save();
  ctx.translate(cssWidth / 2, cssHeight / 2);
  ctx.rotate(-0.16);
  ctx.beginPath();
  ctx.arc(0, 0, radius * 2.15, 0, Math.PI * 2);
  ctx.fillStyle = primary;
  ctx.globalAlpha = dark ? 0.1 : 0.08;
  ctx.fill();
  ctx.globalAlpha = 1;

  ctx.beginPath();
  ctx.moveTo(-radius * 0.85, 0);
  ctx.bezierCurveTo(-radius * 1.3, Math.sin(clock * 1.4) * radius * 0.2, -radius * 2, Math.sin(clock * 1.4 + 1.1) * radius * 0.45, -radius * 2.15, 0);
  ctx.strokeStyle = secondary;
  ctx.globalAlpha = 0.7;
  ctx.lineWidth = radius * 0.12;
  ctx.lineCap = 'round';
  ctx.stroke();
  ctx.globalAlpha = 1;

  if (shape === 'dart' || ph.diet === 'carnivore') {
    ctx.strokeStyle = secondary;
    ctx.globalAlpha = 0.75;
    ctx.lineWidth = radius * 0.1;
    for (const side of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(radius * 0.55, side * radius * 0.42);
      ctx.quadraticCurveTo(radius * 1.2, side * radius, radius * 0.28, side * radius * 0.56);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }
  setBodyPath(ctx, shape, radius * pulse, radius * 0.76 * pulse, 0.05, clock);
  ctx.fillStyle = rgbString(rgb);
  ctx.fill();
  setBodyPath(ctx, shape, radius * pulse * 0.9, radius * 0.62 * pulse, 0.045, clock + 0.8);
  ctx.fillStyle = rgbString(second, 0.36);
  ctx.fill();
  ctx.strokeStyle = dark ? 'rgba(2, 12, 12, 0.5)' : 'rgba(12, 44, 34, 0.34)';
  ctx.lineWidth = Math.max(1, radius * 0.045);
  setBodyPath(ctx, shape, radius * pulse, radius * 0.76 * pulse, 0.05, clock);
  ctx.stroke();
  if (radius > 9) {
    ctx.fillStyle = dark ? '#051012' : '#f8fffb';
    for (const side of [-1, 1]) {
      ctx.beginPath();
      ctx.arc(radius * 0.48, side * radius * 0.26, radius * 0.07, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.restore();

  // A quiet scientific caption: phenotype facts, not a marketing label.
  ctx.font = '500 11px -apple-system, BlinkMacSystemFont, system-ui, sans-serif';
  ctx.fillStyle = dark ? 'rgba(191, 244, 225, 0.66)' : 'rgba(30, 74, 60, 0.64)';
  const diet = ph.diet;
  ctx.fillText(`${diet.toUpperCase()}  ·  ${ph.mass.toFixed(1)} mass  ·  ${ph.speed.toFixed(0)} mm/s`, 14, cssHeight - 14);
  ctx.fillStyle = dark ? 'rgba(191, 244, 225, 0.38)' : 'rgba(30, 74, 60, 0.38)';
  ctx.fillText(`${Math.round(ph.lifespan)}s lifespan  ·  ${Math.round(ph.visionRange)} vision`, 14, cssHeight - 28);
}

export function createRenderer(canvas) {
  const provided = canvas.getContext('2d', { alpha: false, desynchronized: true });
  if (!provided) throw new Error('Canvas 2D is not available.');
  const ctx = provided;
  const terrainCanvas = document.createElement('canvas');
  const terrainCtx = terrainCanvas.getContext('2d', { alpha: false });
  const speciesCache = { map: null, length: -1 };

  const view = { width: 1, height: 1, dpr: 1 };
  const camera = { x: 0, y: 0, zoom: 1 };
  let theme = 'dark';
  let quality = 2;
  let visualTime = 0;
  let lastFrame = 0;
  let terrainAt = 0;
  let lastWorld = null;
  let terrainNeedsFull = true;
  let refreshRow = 0;
  let lastRenderWorldTime = null;
  const REFRESH_STRIPS = 16;
  const REFRESH_INTERVAL = 0.26;
  let vignette = null;
  let motes = [];
  let moteSeed = 1;
  let selectedId = -1;
  let particles = [];
  let particleCap = 220;
  let terrainImage = null;
  let maxParticleQuality = 2;
  let backdropGradient = null;
  const visibleBuffer = [];

  function palette() {
    return PALETTES[theme] || PALETTES.dark;
  }

  function seedMotes() {
    moteSeed = (view.width * 73 + view.height * 19) | 0 || 1;
    const count = quality >= 2 ? 42 : 18;
    motes = [];
    for (let i = 0; i < count; i += 1) {
      const x = hashNoise(i, 11, moteSeed) * view.width;
      const y = hashNoise(i, 29, moteSeed) * view.height;
      motes.push({ x, y, phase: hashNoise(i, 47, moteSeed) * Math.PI * 2, size: 0.5 + hashNoise(i, 71, moteSeed) * 1.1 });
    }
  }

  function buildVignette() {
    if (view.width < 2 || view.height < 2) {
      vignette = null;
      backdropGradient = null;
      return;
    }
    const pal = palette();
    const backdrop = ctx.createLinearGradient(0, 0, 0, view.height);
    backdrop.addColorStop(0, pal.backdropTop);
    backdrop.addColorStop(1, pal.backdrop);
    backdropGradient = backdrop;
    const gradient = ctx.createRadialGradient(
      view.width / 2,
      view.height * 0.46,
      Math.min(view.width, view.height) * 0.22,
      view.width / 2,
      view.height * 0.46,
      Math.max(view.width, view.height) * 0.78,
    );
    const color = palette().vignette;
    gradient.addColorStop(0, 'rgba(0,0,0,0)');
    gradient.addColorStop(0.72, 'rgba(0,0,0,0)');
    gradient.addColorStop(1, color);
    vignette = gradient;
  }

  function resize(width, height, dpr = 1) {
    const cssWidth = Math.max(1, Math.round(width));
    const cssHeight = Math.max(1, Math.round(height));
    const pixelRatio = clamp(dpr || 1, 1, 2);
    view.width = cssWidth;
    view.height = cssHeight;
    view.dpr = pixelRatio;
    canvas.width = Math.round(cssWidth * pixelRatio);
    canvas.height = Math.round(cssHeight * pixelRatio);
    canvas.style.width = `${cssWidth}px`;
    canvas.style.height = `${cssHeight}px`;
    seedMotes();
    buildVignette();
    clampCamera();
  }

  function fitScale(world = lastWorld) {
    if (!world) return 1;
    return Math.max(view.width / world.width, view.height / world.height);
  }

  function currentScale(world = lastWorld) {
    return fitScale(world) * camera.zoom;
  }

  function clampCamera(world = lastWorld) {
    if (!world) return;
    const scale = currentScale(world);
    const halfX = view.width / (2 * scale);
    const halfY = view.height / (2 * scale);
    camera.x = world.width <= halfX * 2 ? world.width / 2 : clamp(camera.x, halfX, world.width - halfX);
    camera.y = world.height <= halfY * 2 ? world.height / 2 : clamp(camera.y, halfY, world.height - halfY);
    camera.zoom = clamp(camera.zoom, 0.82, 7);
  }

  function setWorld(world) {
    lastWorld = world;
    const k = terrainGridScale(world.width, world.height);
    terrainCanvas.width = world.width * k;
    terrainCanvas.height = world.height * k;
    terrainImage = terrainCtx.createImageData(world.width * k, world.height * k);
    camera.x = world.width / 2;
    camera.y = world.height / 2;
    camera.zoom = 1;
    clampCamera(world);
    terrainAt = 0;
    terrainNeedsFull = true;
    refreshRow = 0;
    lastRenderWorldTime = null;
    particles = [];
    speciesCache.map = null;
    speciesCache.length = -1;
    world.pulses.length = 0;
  }

  function worldToScreen(x, y, world = lastWorld) {
    const scale = currentScale(world);
    return {
      x: view.width / 2 + (x - camera.x) * scale,
      y: view.height / 2 + (y - camera.y) * scale,
      scale,
    };
  }

  function screenToWorld(sx, sy, world = lastWorld) {
    const scale = currentScale(world);
    return {
      x: camera.x + (sx - view.width / 2) / scale,
      y: camera.y + (sy - view.height / 2) / scale,
      scale,
    };
  }

  function centerOn(x, y) {
    camera.x += (x - camera.x) * 0.3;
    camera.y += (y - camera.y) * 0.3;
    clampCamera();
  }

  function snapTo(x, y) {
    camera.x = x;
    camera.y = y;
    clampCamera();
  }

  function zoomAt(sx, sy, factor) {
    if (!lastWorld) return;
    const before = screenToWorld(sx, sy);
    camera.zoom = clamp(camera.zoom * factor, 0.82, 7);
    clampCamera();
    const after = screenToWorld(sx, sy);
    camera.x += before.x - after.x;
    camera.y += before.y - after.y;
    clampCamera();
  }

  function panBy(dx, dy) {
    if (!lastWorld) return;
    const scale = currentScale();
    camera.x -= dx / scale;
    camera.y -= dy / scale;
    clampCamera();
  }

  function resetCamera(world = lastWorld) {
    if (!world) return;
    camera.x = world.width / 2;
    camera.y = world.height / 2;
    camera.zoom = 1;
    clampCamera();
  }

  function setTheme(next) {
    const value = next === 'light' ? 'light' : 'dark';
    if (value === theme) return;
    theme = value;
    buildVignette();
    terrainAt = 0;
    terrainNeedsFull = true;
    refreshRow = 0;
    lastRenderWorldTime = null;
  }

  function setQuality(level) {
    quality = clamp(Math.floor(level), 0, 2);
    particleCap = quality >= 2 ? 220 : quality === 1 ? 100 : 34;
    if (quality !== maxParticleQuality) {
      seedMotes();
      maxParticleQuality = quality;
    }
  }

  function setSelected(id) {
    selectedId = id == null ? -1 : Number(id);
  }

  // -------------------------------------------------------------------------
  // Terrain paint
  // -------------------------------------------------------------------------

  function ensureTerrainSurface(world) {
    const k = terrainGridScale(world.width, world.height);
    const outWidth = world.width * k;
    const outHeight = world.height * k;
    let resized = false;
    if (!terrainImage || terrainImage.width !== outWidth || terrainImage.height !== outHeight || terrainCanvas.width !== outWidth || terrainCanvas.height !== outHeight) {
      terrainCanvas.width = outWidth;
      terrainCanvas.height = outHeight;
      terrainImage = terrainCtx.createImageData(outWidth, outHeight);
      resized = true;
    }
    return { k, outWidth, outHeight, resized };
  }

  function paintTerrainPatch(world, rect = null) {
    const surface = ensureTerrainSurface(world);
    const useRect = surface.resized ? null : rect;
    const info = paintTerrainImage(world, palette(), terrainImage.data, useRect);
    if (useRect && info.paintWidth > 0 && info.paintHeight > 0) {
      terrainCtx.putImageData(terrainImage, 0, 0, info.x, info.y, info.paintWidth, info.paintHeight);
    } else {
      terrainCtx.putImageData(terrainImage, 0, 0);
    }
    return surface;
  }

  /** Full terrain repaint (used by tooling and full-dirty transitions). */
  function paintTerrain(world) {
    paintTerrainPatch(world, null);
    terrainAt = visualTime;
    terrainNeedsFull = false;
    refreshRow = 0;
    if (world) {
      world.terrainDirty = false;
      world.terrainDirtyRect = null;
    }
  }

  // -------------------------------------------------------------------------
  // Particles
  // -------------------------------------------------------------------------

  function spawnFromWorld(world, speciesMap) {
    if (!world.pulses.length) return;
    for (const pulse of world.pulses) {
      const species = speciesMap.get(pulse.speciesId);
      const color = species ? species.primary : '#8df7c0';
      if (pulse.type === 'birth') {
        if (particles.length < particleCap) {
          particles.push({
            x: pulse.x,
            y: pulse.y,
            vx: 0,
            vy: 0,
            life: 1.1,
            max: 1.1,
            size: 2.4,
            color,
            kind: 'ring',
          });
        }
      } else if (pulse.type === 'death') {
        const count = quality >= 1 ? 5 : 2;
        for (let i = 0; i < count && particles.length < particleCap; i += 1) {
          const angle = Math.random() * Math.PI * 2;
          const speed = 2 + Math.random() * 5;
          particles.push({
            x: pulse.x,
            y: pulse.y,
            vx: Math.cos(angle) * speed,
            vy: Math.sin(angle) * speed - 1,
            life: 0.8 + Math.random() * 0.7,
            max: 1.5,
            size: 0.7 + Math.random() * 1.2,
            color,
            kind: 'mote',
          });
        }
      }
    }
    world.pulses.length = 0;
  }

  function updateParticles(dt) {
    for (let i = particles.length - 1; i >= 0; i -= 1) {
      const particle = particles[i];
      particle.life -= dt;
      if (particle.life <= 0) {
        particles.splice(i, 1);
        continue;
      }
      particle.x += particle.vx * dt;
      particle.y += particle.vy * dt;
      particle.vy += 1.8 * dt;
      particle.vx *= 0.98;
    }
  }

  function drawParticles(world) {
    if (!particles.length) return;
    for (const particle of particles) {
      const point = worldToScreen(particle.x, particle.y, world);
      if (point.x < -40 || point.x > view.width + 40 || point.y < -40 || point.y > view.height + 40) continue;
      const life = clamp(particle.life / particle.max, 0, 1);
      if (particle.kind === 'ring') {
        const progress = 1 - life;
        ctx.beginPath();
        ctx.arc(point.x, point.y, (3 + progress * 16) * point.scale * 0.6, 0, Math.PI * 2);
        ctx.strokeStyle = particle.color;
        ctx.globalAlpha = life * 0.45;
        ctx.lineWidth = Math.max(0.6, 1.2 * point.scale);
        ctx.stroke();
        ctx.globalAlpha = 1;
      } else {
        ctx.beginPath();
        ctx.arc(point.x, point.y, Math.max(0.5, particle.size * point.scale * 0.7), 0, Math.PI * 2);
        ctx.fillStyle = particle.color;
        ctx.globalAlpha = life * 0.6;
        ctx.fill();
        ctx.globalAlpha = 1;
      }
    }
  }

  // -------------------------------------------------------------------------
  // Organisms
  // -------------------------------------------------------------------------

  function drawTrail(org, x, y, radius, color) {
    if (quality < 1) return;
    const length = Math.min(radius * 5.5, org.speed * currentScale() * 0.22);
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x - Math.cos(org.heading) * length, y - Math.sin(org.heading) * length);
    ctx.strokeStyle = color;
    ctx.globalAlpha = 0.1;
    ctx.lineWidth = Math.max(1, radius * 0.7);
    ctx.lineCap = 'round';
    ctx.stroke();
    ctx.globalAlpha = 1;
  }

  function drawOrganism(org, world, species, alpha) {
    const t = clamp(alpha, 0, 1);
    const wx = org.prevX + (org.x - org.prevX) * t;
    const wy = org.prevY + (org.y - org.prevY) * t;
    const point = worldToScreen(wx, wy, world);
    const radius = Math.max(1.6, org.radius * point.scale);
    if (point.x < -radius * 5 || point.x > view.width + radius * 5 || point.y < -radius * 5 || point.y > view.height + radius * 5) {
      return;
    }
    const pal = palette();
    const primary = species ? species.primary : '#8df7c0';
    const secondary = species ? species.secondary : '#38d9ff';
    const rgb = hexToRgb(primary);
    const second = hexToRgb(secondary);
    const shape = bodyShape(species);
    const phase = org.id * 1.77 + visualTime * (1.2 + org.genome.speed * 0.5);
    const wobble = 0.035 + org.genome.size * 0.012;
    const pulse = 1 + Math.sin(phase * 2.1) * (org.sick ? 0.02 : 0.04);
    const sickTint = org.sick ? [116, 143, 90] : null;
    const bodyColor = sickTint ? mix(rgb, sickTint, 0.4) : rgb;
    const stealth = clamp(org.genome.camouflage, 0, 1);

    drawTrail(org, point.x, point.y, radius, primary);

    ctx.save();
    ctx.translate(point.x, point.y);
    ctx.rotate(org.heading);

    // Soft halo: a cheap translucent disc and rim, not a per-organism gradient.
    if (quality >= 1 && radius > 2.3) {
      ctx.beginPath();
      ctx.arc(0, 0, radius * (1.52 + pulse * 0.04), 0, Math.PI * 2);
      ctx.fillStyle = primary;
      ctx.globalAlpha = (theme === 'dark' ? 0.055 : 0.045) * (1 - stealth * 0.7);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(0, 0, radius * (1.58 + pulse * 0.04), 0, Math.PI * 2);
      ctx.strokeStyle = primary;
      ctx.globalAlpha = (theme === 'dark' ? 0.16 : 0.12) * (1 - stealth * 0.55);
      ctx.lineWidth = Math.max(0.45, radius * 0.025);
      ctx.stroke();
      ctx.globalAlpha = 1;
    }

    // Tail or flagellum: motion language that makes the smallest creatures read.
    if (shape === 'speck' || org.genome.size < 0.72 || quality >= 1) {
      const tailLength = radius * (1.2 + org.genome.size * 0.4);
      ctx.beginPath();
      ctx.moveTo(-radius * 0.75, 0);
      ctx.bezierCurveTo(-radius * 1.2, Math.sin(phase) * radius * 0.4, -tailLength, Math.sin(phase + 1.4) * radius * 0.7, -tailLength - radius * 0.3, 0);
      ctx.strokeStyle = secondary;
      ctx.globalAlpha = 0.6;
      ctx.lineWidth = Math.max(0.5, radius * 0.14);
      ctx.lineCap = 'round';
      ctx.stroke();
      ctx.globalAlpha = 1;
    }

    // Appendages before the body so they sit behind it.
    if (shape === 'dart' || org.dietClass === 'carnivore') {
      ctx.strokeStyle = second;
      ctx.globalAlpha = 0.72;
      ctx.lineWidth = Math.max(0.6, radius * 0.12);
      for (const side of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(radius * 0.55, side * radius * 0.42);
        ctx.quadraticCurveTo(radius * 1.18, side * radius * 0.98, radius * 0.3, side * radius * 0.55);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    } else if (org.genome.vision > 1.15 && radius > 3) {
      ctx.strokeStyle = secondary;
      ctx.globalAlpha = 0.45;
      ctx.lineWidth = Math.max(0.4, radius * 0.08);
      for (const side of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(radius * 0.5, side * radius * 0.55);
        ctx.quadraticCurveTo(radius * 1.2, side * radius * 0.9, radius * 1.4, side * radius * 0.45);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    }

    // Body.
    setBodyPath(ctx, shape, radius * pulse, radius * 0.78 * pulse, wobble, phase);
    ctx.fillStyle = rgbString(bodyColor, 0.84 + (1 - stealth) * 0.16);
    ctx.fill();
    if (quality >= 1) {
      setBodyPath(ctx, shape, radius * pulse * 0.86, radius * 0.62 * pulse, wobble * 0.7, phase + 0.7);
      ctx.fillStyle = rgbString(lighten(second, 0.12), 0.34);
      ctx.fill();
    }
    ctx.lineWidth = 1;
    ctx.strokeStyle = pal.organismOutline;
    setBodyPath(ctx, shape, radius * pulse, radius * 0.78 * pulse, wobble, phase);
    ctx.stroke();
    if (org.genome.defense > 0.62 && quality >= 1) {
      setBodyPath(ctx, shape, radius * pulse * 1.06, radius * 0.84 * pulse, wobble, phase);
      ctx.strokeStyle = rgbString(second, 0.42);
      ctx.lineWidth = Math.max(0.45, radius * 0.045);
      ctx.stroke();
    }

    // Species pattern: a few stable dots or stripes make individuals recognisable.
    if (radius > 3.2 && quality >= 1) {
      ctx.fillStyle = rgbString(darken(second, 0.2), 0.55);
      const dots = (org.id % 3) + 1;
      for (let i = 0; i < dots; i += 1) {
        const angle = (i / dots) * Math.PI * 2 + org.id * 0.71;
        ctx.beginPath();
        ctx.arc(Math.cos(angle) * radius * 0.38, Math.sin(angle) * radius * 0.28, radius * 0.09, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Eyes communicate the direction of attention.
    if (radius > 3.4) {
      const eyeY = radius * 0.29;
      ctx.fillStyle = theme === 'dark' ? '#061014' : '#f7fffa';
      for (const side of [-1, 1]) {
        ctx.beginPath();
        ctx.arc(radius * 0.5, side * eyeY, Math.max(0.5, radius * 0.085), 0, Math.PI * 2);
        ctx.fill();
      }
    }

    if (org.hitFlash > 0 && world.time - org.hitFlash < 0.18) {
      setBodyPath(ctx, shape, radius * 1.08, radius * 0.86, wobble, phase);
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.8)';
      ctx.lineWidth = Math.max(0.8, radius * 0.14);
      ctx.stroke();
    }
    if (org.sick) {
      ctx.beginPath();
      ctx.arc(0, 0, radius * 1.3, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(168, 210, 112, 0.62)';
      ctx.lineWidth = Math.max(0.5, radius * 0.08);
      ctx.setLineDash([radius * 0.3, radius * 0.35]);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    ctx.restore();
  }

  function drawSelection(world) {
    if (selectedId < 0) return;
    const org = world.byId.get(selectedId);
    if (!org || !org.alive) return;
    const point = worldToScreen(org.x, org.y, world);
    const radius = Math.max(5, org.radius * point.scale);
    ctx.save();
    ctx.beginPath();
    ctx.arc(point.x, point.y, radius + 4.5, 0, Math.PI * 2);
    ctx.strokeStyle = theme === 'dark' ? 'rgba(226, 255, 244, 0.86)' : 'rgba(23, 75, 58, 0.76)';
    ctx.lineWidth = 1.1;
    ctx.setLineDash([3, 4]);
    ctx.stroke();
    ctx.setLineDash([]);
    const tag = org.tag || `#${org.id}`;
    ctx.font = '600 11px -apple-system, BlinkMacSystemFont, system-ui, sans-serif';
    const textWidth = ctx.measureText(tag).width;
    const x = point.x - textWidth / 2 - 6;
    const y = point.y - radius - 29;
    roundedRect(ctx, x, y, textWidth + 12, 19, 9);
    ctx.fillStyle = palette().label;
    ctx.fill();
    ctx.fillStyle = palette().labelInk;
    ctx.fillText(tag, x + 6, y + 13);
    ctx.restore();
  }

  function drawScaleBar() {
    if (view.width < 260) return;
    const x = 16;
    const y = view.height - 118;
    const length = 42;
    ctx.save();
    ctx.globalAlpha = 0.48;
    ctx.strokeStyle = theme === 'dark' ? '#d9fff2' : '#265847';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + length, y);
    ctx.moveTo(x, y - 3);
    ctx.lineTo(x, y + 3);
    ctx.moveTo(x + length, y - 3);
    ctx.lineTo(x + length, y + 3);
    ctx.stroke();
    ctx.font = '500 11px -apple-system, BlinkMacSystemFont, system-ui, sans-serif';
    ctx.fillStyle = theme === 'dark' ? '#d9fff2' : '#265847';
    ctx.fillText('1 mm', x, y - 7);
    ctx.restore();
  }

  function drawMotes() {
    if (quality < 1) return;
    const pal = palette();
    ctx.save();
    ctx.fillStyle = pal.mote;
    for (const mote of motes) {
      const x = mote.x + Math.sin(visualTime * 0.07 + mote.phase) * 8;
      const y = mote.y + Math.cos(visualTime * 0.05 + mote.phase * 1.3) * 6;
      ctx.globalAlpha = 0.24 + (Math.sin(visualTime * 0.4 + mote.phase) + 1) * 0.16;
      ctx.beginPath();
      ctx.arc(x, y, mote.size, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  function drawOrganismShadows(world, alpha) {
    if (!visibleBuffer.length) return;
    const pal = palette();
    ctx.save();
    ctx.fillStyle = SHADOW_CSS[theme] || SHADOW_CSS.dark;
    ctx.globalAlpha = pal.organismShadowAlpha || 0.34;
    ctx.beginPath();
    for (const org of visibleBuffer) {
      const t = clamp(alpha, 0, 1);
      const wx = org.prevX + (org.x - org.prevX) * t;
      const wy = org.prevY + (org.y - org.prevY) * t;
      const point = worldToScreen(wx, wy, world);
      const radius = Math.max(1.6, org.radius * point.scale);
      if (point.x < -radius * 5 || point.x > view.width + radius * 5 || point.y < -radius * 5 || point.y > view.height + radius * 5) continue;
      const cx = point.x + radius * 0.18;
      const cy = point.y + radius * 0.32;
      const rx = radius * 1.18;
      const ry = radius * 0.9;
      ctx.moveTo(cx + rx, cy);
      ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
    }
    ctx.fill();
    ctx.restore();
  }

  /**
   * Draws one frame.
   * @param {any} world
   * @param {{alpha?: number, selectedId?: number}} options
   */
  function render(world, options = {}) {
    if (!world || view.width < 2) return;
    if (lastWorld !== world) setWorld(world);
    lastWorld = world;
    const now = performance.now();
    const dt = lastFrame ? Math.min(0.08, (now - lastFrame) / 1000) : 0.016;
    lastFrame = now;
    visualTime += dt;
    selectedId = options.selectedId == null ? selectedId : options.selectedId;
    const alpha = options.alpha == null ? 1 : clamp(options.alpha, 0, 1);
    const speciesMap = speciesMapFor(world, speciesCache);

    const timeAdvanced = lastRenderWorldTime !== null && world.time !== lastRenderWorldTime;
    if (terrainNeedsFull || !terrainImage) {
      paintTerrainPatch(world, null);
      terrainAt = visualTime;
      terrainNeedsFull = false;
      refreshRow = 0;
      world.terrainDirty = false;
      world.terrainDirtyRect = null;
    } else if (world.terrainDirty) {
      const rect = world.terrainDirtyRect ? dirtyPixelRect(world, world.terrainDirtyRect, 1) : null;
      paintTerrainPatch(world, rect);
      terrainAt = visualTime;
      refreshRow = 0;
      world.terrainDirty = false;
      world.terrainDirtyRect = null;
    } else if (timeAdvanced && visualTime - terrainAt > REFRESH_INTERVAL) {
      const k = terrainGridScale(world.width, world.height);
      const outWidth = world.width * k;
      const outHeight = world.height * k;
      const strips = Math.min(REFRESH_STRIPS, outHeight);
      const rowsPerStrip = Math.ceil(outHeight / strips);
      const y = refreshRow * rowsPerStrip;
      if (y < outHeight) {
        paintTerrainPatch(world, { x: 0, y, width: outWidth, height: Math.min(rowsPerStrip, outHeight - y) });
      }
      refreshRow = (refreshRow + 1) % strips;
      terrainAt = visualTime;
    }
    lastRenderWorldTime = world.time;

    ctx.setTransform(view.dpr, 0, 0, view.dpr, 0, 0);
    const pal = palette();
    if (!backdropGradient) buildVignette();
    ctx.fillStyle = backdropGradient || pal.backdrop;
    ctx.fillRect(0, 0, view.width, view.height);

    const scale = currentScale(world);
    const drawX = view.width / 2 - camera.x * scale;
    const drawY = view.height / 2 - camera.y * scale;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = quality >= 1 ? 'high' : 'low';
    ctx.drawImage(terrainCanvas, drawX, drawY, world.width * scale, world.height * scale);

    // A faint water shimmer follows the light cycle without hiding terrain detail.
    if (quality >= 1) {
      ctx.save();
      ctx.globalAlpha = theme === 'dark' ? 0.035 : 0.05;
      ctx.strokeStyle = pal.foam;
      ctx.lineWidth = 1;
      for (let y = 0; y < view.height; y += 46) {
        const offset = Math.sin(visualTime * 0.4 + y * 0.02) * 18;
        ctx.beginPath();
        ctx.moveTo(-20 + offset, y + (visualTime * 3) % 46);
        ctx.lineTo(view.width + 20 + offset, y + (visualTime * 3) % 46);
        ctx.stroke();
      }
      ctx.restore();
    }

    drawMotes();

    // Sort by size so large creatures pass behind small ones, without a DOM
    // and without allocating a fresh array every frame.
    visibleBuffer.length = 0;
    for (const org of world.organisms) {
      if (!org.alive) continue;
      const point = worldToScreen(org.prevX + (org.x - org.prevX) * alpha, org.prevY + (org.y - org.prevY) * alpha, world);
      if (point.x < -40 || point.x > view.width + 40 || point.y < -40 || point.y > view.height + 40) continue;
      visibleBuffer.push(org);
    }
    visibleBuffer.sort((a, b) => a.radius - b.radius || a.id - b.id);
    drawOrganismShadows(world, alpha);
    for (const org of visibleBuffer) drawOrganism(org, world, speciesMap.get(org.speciesId), alpha);

    spawnFromWorld(world, speciesMap);
    updateParticles(dt);
    drawParticles(world);
    drawSelection(world);
    drawScaleBar();

    if (vignette) {
      ctx.fillStyle = vignette;
      ctx.fillRect(0, 0, view.width, view.height);
    }
  }

  function captureThumbnail() {
    const target = document.createElement('canvas');
    target.width = 300;
    target.height = 400;
    const tctx = target.getContext('2d');
    tctx.fillStyle = PALETTES[theme].backdrop;
    tctx.fillRect(0, 0, target.width, target.height);
    const sourceWidth = canvas.width;
    const sourceHeight = canvas.height;
    const sourceAspect = sourceWidth / sourceHeight;
    const targetAspect = target.width / target.height;
    let sx = 0;
    let sy = 0;
    let sw = sourceWidth;
    let sh = sourceHeight;
    if (sourceAspect > targetAspect) {
      sw = sourceHeight * targetAspect;
      sx = (sourceWidth - sw) / 2;
    } else {
      sh = sourceWidth / targetAspect;
      sy = (sourceHeight - sh) / 2;
    }
    tctx.drawImage(canvas, sx, sy, sw, sh, 0, 0, target.width, target.height);
    return target.toDataURL('image/jpeg', 0.72);
  }

  function captureShareImage(world, stats = {}) {
    const target = document.createElement('canvas');
    target.width = 1080;
    target.height = 1350;
    const tctx = target.getContext('2d');
    const sourceWidth = canvas.width;
    const sourceHeight = canvas.height;
    const sourceAspect = sourceWidth / sourceHeight;
    const targetAspect = target.width / target.height;
    let sx = 0;
    let sy = 0;
    let sw = sourceWidth;
    let sh = sourceHeight;
    if (sourceAspect > targetAspect) {
      sw = sourceHeight * targetAspect;
      sx = (sourceWidth - sw) / 2;
    } else {
      sh = sourceWidth / targetAspect;
      sy = (sourceHeight - sh) / 2;
    }
    tctx.drawImage(canvas, sx, sy, sw, sh, 0, 0, target.width, target.height);
    const shade = tctx.createLinearGradient(0, target.height * 0.35, 0, target.height);
    shade.addColorStop(0, 'rgba(2, 8, 10, 0)');
    shade.addColorStop(0.58, 'rgba(2, 8, 10, 0.42)');
    shade.addColorStop(1, 'rgba(2, 8, 10, 0.92)');
    tctx.fillStyle = shade;
    tctx.fillRect(0, 0, target.width, target.height);
    tctx.fillStyle = '#eafff7';
    tctx.font = '600 22px -apple-system, BlinkMacSystemFont, system-ui, sans-serif';
    tctx.fillText('POCKET EVOLUTION', 64, target.height - 154);
    tctx.font = '700 54px -apple-system, BlinkMacSystemFont, system-ui, sans-serif';
    tctx.fillText(String(world.name || 'Petri World').slice(0, 32), 64, target.height - 94);
    tctx.font = '400 24px -apple-system, BlinkMacSystemFont, system-ui, sans-serif';
    tctx.fillStyle = 'rgba(218, 255, 241, 0.76)';
    const line = stats.summary || `${world.organisms.length} organisms · ${world.species.filter((species) => species.liveCount > 0).length} species · generation ${world.maxGeneration}`;
    tctx.fillText(line, 64, target.height - 50);
    return target.toDataURL('image/png');
  }

  return {
    canvas,
    view,
    camera,
    resize,
    setWorld,
    setTheme,
    setQuality,
    setSelected,
    render,
    paintTerrain,
    worldToScreen,
    screenToWorld,
    centerOn,
    snapTo,
    zoomAt,
    panBy,
    resetCamera,
    clampCamera,
    captureThumbnail,
    captureShareImage,
    get quality() {
      return quality;
    },
    get theme() {
      return theme;
    },
  };
}
