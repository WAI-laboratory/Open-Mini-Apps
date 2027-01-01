/**
 * Atlantis renderer facade.
 *
 * Tries WebGL2 first. If WebGL2 is unavailable, shader setup fails, or the
 * context is lost, it swaps in a fresh canvas and continues with the Canvas 2D
 * painter fallback using the same city and camera state.
 */
import { createWebGL2Renderer } from './gl-renderer.js';
import { createFallback2dRenderer } from './fallback2d.js';

function createCanvasElement(source) {
  const canvas = document.createElement('canvas');
  canvas.id = source?.id || 'at-canvas';
  canvas.className = source?.className || 'at-canvas';
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('tabindex', '0');
  const describedBy = source?.getAttribute('aria-describedby');
  if (describedBy) canvas.setAttribute('aria-describedby', describedBy);
  if (source?.getAttribute('aria-label')) canvas.setAttribute('aria-label', source.getAttribute('aria-label'));
  return canvas;
}

export function createAtlantisRenderer(stage, options = {}) {
  const { city, label = '', forceMode = null, onModeChange = null } = options;
  if (!stage) throw new Error('Atlantis stage element is required');
  if (!city) throw new Error('Atlantis city data is required');

  let active = null;
  let mode = 'none';
  let currentCanvas = null;
  let currentLabel = label;
  let lastCamera = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0 };
  let lastTime = 0;
  let hasRendered = false;

  function replaceCanvas() {
    const old = stage.querySelector('canvas.at-canvas');
    const hadFocus = Boolean(old && document.activeElement === old);
    const next = createCanvasElement(old);
    next.setAttribute('aria-label', currentLabel);
    if (old) old.replaceWith(next);
    else stage.appendChild(next);
    currentCanvas = next;
    if (hadFocus) {
      try {
        next.focus({ preventScroll: true });
      } catch {
        // focus is best-effort
      }
    }
    return next;
  }

  function notify() {
    stage.dataset.renderer = mode;
    if (typeof onModeChange === 'function') onModeChange(mode);
  }

  function useFallback(canvas) {
    active = createFallback2dRenderer(canvas, city);
    mode = '2d';
    currentCanvas = canvas;
    if (hasRendered) active.render(lastCamera, lastTime);
    notify();
  }

  function useWebGL2(canvas) {
    active = createWebGL2Renderer(canvas, city, {
      onContextLost: () => {
        if (mode !== 'webgl2') return;
        try {
          active?.dispose?.();
        } catch {
          // a lost context may refuse cleanup calls
        }
        active = null;
        mode = 'none';
        const next = replaceCanvas();
        useFallback(next);
      },
    });
    mode = 'webgl2';
    currentCanvas = canvas;
    notify();
  }

  function boot() {
    const initial = stage.querySelector('canvas.at-canvas');
    if (forceMode !== '2d') {
      const first = initial || replaceCanvas();
      try {
        useWebGL2(first);
        return;
      } catch {
        // Fall through to the 2D painter on a fresh canvas.
        try {
          first.remove();
        } catch {
          // ignore
        }
      }
    }
    useFallback(replaceCanvas());
  }

  boot();

  function render(camera, time) {
    lastCamera = { ...camera };
    lastTime = time;
    hasRendered = true;
    if (active) active.render(camera, time);
  }

  function resize() {
    if (active?.resize) active.resize();
  }

  function setLabel(text) {
    currentLabel = text;
    if (currentCanvas) currentCanvas.setAttribute('aria-label', text);
  }

  function setFrameTime(ms) {
    if (active && typeof active.setFrameTime === 'function') active.setFrameTime(ms);
  }

  function getMode() {
    return mode;
  }

  function getInfo() {
    const info = active?.getInfo ? active.getInfo() : { mode };
    return { ...info, mode, fallback: mode === '2d' };
  }

  function getCanvas() {
    return currentCanvas;
  }

  function dispose() {
    try {
      active?.dispose?.();
    } catch {
      // ignore disposal issues on an already-lost canvas
    }
  }

  return { render, resize, setLabel, setFrameTime, getMode, getInfo, getCanvas, dispose };
}
