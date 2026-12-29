/**
 * Seed City — compose a shareable PNG: sky gradient + sun glow behind the
 * WebGL canvas, because the canvas itself has a transparent sky.
 */

import { rgba } from './city.js';

export function composeCityPhoto(sourceCanvas, theme, { maxEdge = 1600 } = {}) {
  if (!sourceCanvas || !theme || typeof document === 'undefined') return null;
  const longest = Math.max(sourceCanvas.width, sourceCanvas.height);
  if (!(longest > 0)) return null;
  const scale = Math.min(1, maxEdge / longest);
  const width = Math.max(1, Math.round(sourceCanvas.width * scale));
  const height = Math.max(1, Math.round(sourceCanvas.height * scale));
  const out = document.createElement('canvas');
  out.width = width;
  out.height = height;
  const ctx = out.getContext('2d');
  if (!ctx) return null;

  // The WebGL canvas already includes its sky gradient; the sun glow is
  // screened over it just like the overlay in the app.
  ctx.drawImage(sourceCanvas, 0, 0, width, height);

  const sunX = ((Number.parseFloat(theme.sunX) || 50) / 100) * width;
  const sunY = ((Number.parseFloat(theme.sunY) || 50) / 100) * height;
  const radius = Math.max(width, height) * 0.65;
  const glow = ctx.createRadialGradient(sunX, sunY, 0, sunX, sunY, radius);
  glow.addColorStop(0, theme.sun);
  glow.addColorStop(0.15, rgba(theme.sun, 0.55));
  glow.addColorStop(0.4, rgba(theme.sun, 0.16));
  glow.addColorStop(1, rgba(theme.sun, 0));
  ctx.save();
  ctx.globalCompositeOperation = 'screen';
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, width, height);
  ctx.restore();
  return out;
}

export function canvasToPngBlob(canvas) {
  return new Promise((resolve) => {
    if (!canvas || typeof canvas.toBlob !== 'function') {
      resolve(null);
      return;
    }
    try {
      canvas.toBlob((blob) => resolve(blob || null), 'image/png');
    } catch {
      resolve(null);
    }
  });
}
