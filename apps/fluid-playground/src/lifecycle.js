/**
 * Fluid Playground — the small state machine that decides whether the canvas
 * should be animating. It keeps pausing, backgrounding and GPU context loss
 * from fighting each other: any one of them is enough to stop the loop.
 */

export const CHOOSE_WEBGL = 'webgl';

/** Picks the renderer after the app has tried to create each context. */
export function chooseRenderer({ webgl2 = false, webgl1 = false } = {}) {
  if (webgl2) return 'webgl2';
  if (webgl1) return 'webgl1';
  return 'canvas2d';
}

export const INITIAL_LIFECYCLE = Object.freeze({
  started: false,
  paused: false,
  hidden: false,
  lost: false,
});

export function reduceLifecycle(state, event) {
  const next = { ...state };
  switch (event) {
    case 'start':
      next.started = true;
      break;
    case 'stop':
      next.started = false;
      break;
    case 'pause':
      next.paused = true;
      break;
    case 'resume':
      next.paused = false;
      break;
    case 'toggle-pause':
      next.paused = !next.paused;
      break;
    case 'hide':
      next.hidden = true;
      break;
    case 'show':
      next.hidden = false;
      break;
    case 'context-lost':
      next.lost = true;
      break;
    case 'context-restored':
      next.lost = false;
      break;
    default:
      break;
  }
  return next;
}

export function shouldAnimate(state) {
  return Boolean(state.started && !state.paused && !state.hidden && !state.lost);
}

/** Short status used by the top pill and the live region. */
export function lifecycleStatus(state) {
  if (state.lost) return 'restoring';
  if (state.hidden) return 'hidden';
  if (state.paused) return 'paused';
  if (!state.started) return 'stopped';
  return 'running';
}
