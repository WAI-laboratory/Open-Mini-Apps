/**
 * Fluid Playground — Canvas 2D fallback.
 *
 * Not a second fluid solver: it paints soft, luminous dye clouds that follow
 * touch and drift with their own momentum. It keeps every control useful when
 * WebGL or floating-point render targets are unavailable, and the rest of the
 * app does not need to know which engine is running.
 */

import { captureSize, canvasToBlob } from './capture.js';
import { canvasPixelSize, hexToUnit, isLightColor, qualityProfile } from './presets.js';

const MAX_BLOBS = 420;
const SPRITE_SIZE = 64;

function quantize(color) {
  return color.map((channel) => Math.max(0, Math.min(15, Math.round(channel * 15))));
}

function spriteFor(owner, color, light) {
  const key = `${quantize(color).join(',')}:${light ? 1 : 0}`;
  if (owner.spriteCache.has(key)) return owner.spriteCache.get(key);
  const canvas = document.createElement('canvas');
  canvas.width = SPRITE_SIZE;
  canvas.height = SPRITE_SIZE;
  const ctx = canvas.getContext('2d');
  const center = SPRITE_SIZE / 2;
  const scale = light ? 1.25 : 4.2;
  const [r, g, b] = color.map((channel) => Math.round(Math.min(1, channel * scale) * 255));
  const gradient = ctx.createRadialGradient(center, center, 0, center, center, center);
  gradient.addColorStop(0, `rgba(${r}, ${g}, ${b}, 0.95)`);
  gradient.addColorStop(0.35, `rgba(${r}, ${g}, ${b}, 0.5)`);
  gradient.addColorStop(0.72, `rgba(${r}, ${g}, ${b}, 0.14)`);
  gradient.addColorStop(1, `rgba(${r}, ${g}, ${b}, 0)`);
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, SPRITE_SIZE, SPRITE_SIZE);
  if (owner.spriteCache.size > 96) owner.spriteCache.clear();
  owner.spriteCache.set(key, canvas);
  return canvas;
}

export class CanvasFallback {
  constructor(canvas, config = {}) {
    this.canvas = canvas;
    this.kind = 'canvas2d';
    this.config = { ...config };
    this.context = canvas.getContext('2d', { alpha: false });
    if (!this.context) throw new Error('Canvas 2D is unavailable');
    this.blobs = [];
    this.stars = [];
    this.clock = 0;
    this.dpr = 1;
    this.spriteCache = new Map();
    this.light = isLightColor(config.background || '#03060f');
    this.resizeIfNeeded(true);
    this.makeStars();
  }

  setConfig(next = {}) {
    const previous = this.config;
    this.config = { ...previous, ...next };
    this.light = isLightColor(this.config.background || '#03060f');
    if (previous.stars !== this.config.stars) this.makeStars();
  }

  resizeIfNeeded(force = false) {
    const cssWidth = this.canvas.clientWidth || 320;
    const cssHeight = this.canvas.clientHeight || 480;
    const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
    const quality = this.config.quality || qualityProfile('balanced');
    const target = canvasPixelSize(cssWidth, cssHeight, dpr, Math.min(quality.dprCap || 1.5, 1.5));
    this.dpr = target.scale;
    if (force || this.canvas.width !== target.width || this.canvas.height !== target.height) {
      this.canvas.width = target.width;
      this.canvas.height = target.height;
      this.makeStars();
      return true;
    }
    return false;
  }

  makeStars() {
    const count = Math.round(140 * (Number(this.config.stars) || 0));
    this.stars = [];
    let seed = 17;
    for (let i = 0; i < count; i += 1) {
      seed = (seed * 16807) % 2147483647;
      const x = seed / 2147483647;
      seed = (seed * 16807) % 2147483647;
      const y = seed / 2147483647;
      seed = (seed * 16807) % 2147483647;
      const size = 0.4 + (seed / 2147483647) * 1.4;
      seed = (seed * 16807) % 2147483647;
      this.stars.push({ x, y, size, alpha: 0.25 + (seed / 2147483647) * 0.6 });
    }
  }

  get force() {
    return Number(this.config.force) || 5600;
  }

  splat(x, y, dx, dy, color, { radius = this.config.brush || 0.24, strength = 1 } = {}) {
    const force = this.force;
    const scale = 1 / Math.max(1500, force);
    const count = Math.abs(dx) + Math.abs(dy) > force * 0.045 ? 2 : 1;
    // The WebGL engine receives an absorption spectrum on light backgrounds;
    // the 2D painter needs the pigment it represents.
    const pigment = Array.isArray(color)
      ? color.slice(0, 3).map((channel) => (this.light ? 1 - Math.min(1, channel) : channel))
      : [0.5, 0.8, 1];
    for (let i = 0; i < count; i += 1) {
      const spread = count > 1 ? (i - 0.5) * 0.012 : 0;
      this.blobs.push({
        x: Math.max(0, Math.min(1, x + spread)),
        y: Math.max(0, Math.min(1, y + spread)),
        vx: dx * scale * (0.9 + Math.random() * 0.2),
        vy: dy * scale * (0.9 + Math.random() * 0.2),
        radius: Math.max(0.012, (radius / 100) * 12.5) * (0.8 + Math.random() * 0.55),
        color: pigment,
        life: 1,
        decay: 0.22 + (Number(this.config.colorFade) || 0.8) * 0.42,
        strength: Math.max(0.15, Math.min(2, strength)),
      });
    }
    if (this.blobs.length > MAX_BLOBS) this.blobs.splice(0, this.blobs.length - MAX_BLOBS);
  }

  step(dt) {
    const delta = Math.min(0.04, Math.max(0.001, Number(dt) || 0.016)) * (Number(this.config.speed) || 1);
    this.clock += delta;
    const fade = 60 * delta;
    for (let i = this.blobs.length - 1; i >= 0; i -= 1) {
      const blob = this.blobs[i];
      blob.x += blob.vx * fade;
      blob.y += blob.vy * fade;
      blob.vx *= 0.986;
      blob.vy *= 0.986;
      blob.vy += 0.000035 * fade;
      blob.life -= blob.decay * delta;
      blob.radius += 0.00055 * delta;
      if (blob.life <= 0 || blob.x < -0.3 || blob.x > 1.3 || blob.y < -0.3 || blob.y > 1.3) {
        this.blobs.splice(i, 1);
      }
    }
  }

  render() {
    const ctx = this.context;
    const { width, height } = this.canvas;
    if (!width || !height) return;
    const config = this.config;
    const light = this.light;
    const bottom = hexToUnit(config.background) || [0, 0, 0];
    const top = hexToUnit(config.background2) || bottom;
    const gradient = ctx.createLinearGradient(0, 0, 0, height);
    gradient.addColorStop(0, `rgb(${top.map((c) => Math.round(c * 255)).join(',')})`);
    gradient.addColorStop(1, `rgb(${bottom.map((c) => Math.round(c * 255)).join(',')})`);
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, width, height);

    if (this.stars.length) {
      ctx.globalCompositeOperation = 'lighter';
      for (const star of this.stars) {
        ctx.globalAlpha = star.alpha * (0.15 + (config.stars || 0) * 0.85);
        ctx.fillStyle = '#dfe8ff';
        const x = star.x * width;
        const y = star.y * height;
        ctx.beginPath();
        ctx.arc(x, y, star.size * this.dpr * 0.6, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    ctx.globalCompositeOperation = light ? 'multiply' : 'lighter';
    const shortEdge = Math.min(width, height);
    for (const blob of this.blobs) {
      const alpha = Math.max(0, Math.min(1, blob.life)) * blob.strength;
      if (alpha <= 0.01) continue;
      const sprite = spriteFor(this, blob.color, light);
      const size = blob.radius * shortEdge * 4.4;
      ctx.globalAlpha = light ? alpha * 0.5 : alpha * 0.85;
      ctx.drawImage(sprite, blob.x * width - size / 2, (1 - blob.y) * height - size / 2, size, size);
      ctx.globalAlpha = light ? alpha * 0.35 : alpha * 0.5;
      ctx.drawImage(sprite, blob.x * width - size * 0.32, (1 - blob.y) * height - size * 0.32, size * 0.64, size * 0.64);
    }

    // A soft vignette keeps the corners from feeling like a flat rectangle.
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
    const vignette = ctx.createRadialGradient(width / 2, height / 2, shortEdge * 0.22, width / 2, height / 2, Math.max(width, height) * 0.72);
    vignette.addColorStop(0, 'rgba(0, 0, 0, 0)');
    vignette.addColorStop(1, light ? 'rgba(40, 30, 20, 0.07)' : 'rgba(0, 0, 0, 0.32)');
    ctx.fillStyle = vignette;
    ctx.fillRect(0, 0, width, height);
  }

  clear() {
    this.blobs.length = 0;
  }

  async capture() {
    const cssWidth = this.canvas.clientWidth || this.canvas.width;
    const cssHeight = this.canvas.clientHeight || this.canvas.height;
    const target = captureSize(cssWidth * 3, cssHeight * 3, 2560);
    const canvas = document.createElement('canvas');
    canvas.width = target.width;
    canvas.height = target.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Could not capture the canvas');
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(this.canvas, 0, 0, target.width, target.height);
    const blob = await canvasToBlob(canvas);
    if (!blob) throw new Error('Could not capture the canvas');
    return { blob, width: target.width, height: target.height };
  }

  dispose() {
    this.blobs.length = 0;
    this.spriteCache.clear();
  }
}

export function createCanvasFallback(canvas, config) {
  return new CanvasFallback(canvas, config);
}
