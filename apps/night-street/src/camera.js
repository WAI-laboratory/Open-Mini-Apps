/**
 * Night Street — walking camera feel: spring-damped look inertia and a
 * step-coupled head bob. Pure state + math, no DOM.
 *
 * `advanceCamera(state, dt, options)` mutates and returns `state`. The same
 * object is passed to `cameraAt(z, state.yaw, state)` so the 2D fallback and
 * the WebGL renderer share the exact same walking motion.
 */
import { MAX_LOOK, clamp, clampLook, damp } from './street.js';

export const LOOK_HOLD = 1.15;
const DRAG_SENSITIVITY = 0.0045;

export function createWalkCamera() {
  return {
    yaw: 0,
    yawTarget: 0,
    yawVel: 0,
    hold: 0,
    bobPhase: 0,
    bobAmp: 0,
    bobX: 0,
    bobY: 0,
    pitch: 0,
    roll: 0,
  };
}

/** Start a pointer drag; momentum from the previous gesture is dropped. */
export function beginCameraDrag(state) {
  state.hold = 0;
  state.yawVel = 0;
}

/** Apply a horizontal pointer delta in CSS pixels. */
export function dragCamera(state, dx) {
  if (!Number.isFinite(dx) || dx === 0) return state;
  const delta = dx * DRAG_SENSITIVITY;
  state.yawTarget = clampLook(state.yawTarget + delta);
  state.yawVel = clamp(state.yawVel * 0.55 + delta * 22, -3.4, 3.4);
  state.hold = 0;
  return state;
}

/** Release the pointer: keep the angular momentum, then recenter after a pause. */
export function endCameraDrag(state) {
  state.hold = LOOK_HOLD;
  return state;
}

/** Keyboard look: a target step plus an angular impulse. */
export function nudgeCamera(state, delta) {
  state.yawTarget = clampLook(state.yawTarget + delta);
  state.yawVel = clamp(state.yawVel + delta * 6, -3.6, 3.6);
  state.hold = LOOK_HOLD;
  return state;
}

/** Jump to a view immediately (used by screenshots and tests). */
export function setCameraYaw(state, yaw, hold = false) {
  const value = clampLook(Number(yaw) || 0);
  state.yaw = value;
  state.yawTarget = value;
  state.yawVel = 0;
  state.hold = hold ? Infinity : 0;
  return state;
}

/**
 * Integrate the camera for one frame.
 * options: { dragging, walking, reduceMotion }
 */
export function advanceCamera(state, dt, options = {}) {
  const { dragging = false, walking = true, reduceMotion = false } = options;
  const step = clamp(Number(dt) || 0, 0, 0.05);
  if (step <= 0) return state;

  if (dragging) {
    state.hold = 0;
  } else if (state.hold > 0) {
    if (state.hold !== Infinity) state.hold = Math.max(0, state.hold - step);
  }

  if (!dragging && state.hold <= 0) {
    state.yawTarget = damp(state.yawTarget, 0, 2.2, step);
    if (Math.abs(state.yawTarget) < 0.001) state.yawTarget = 0;
  }

  // Slightly underdamped for a tactile trail; near-critical when motion is reduced.
  const stiffness = reduceMotion ? 150 : 82;
  const damping = reduceMotion ? 26 : 15.2;
  const acceleration = (state.yawTarget - state.yaw) * stiffness - state.yawVel * damping;
  state.yawVel += acceleration * step;
  state.yaw += state.yawVel * step;
  const limit = MAX_LOOK + 0.07;
  if (state.yaw > limit) {
    state.yaw = limit;
    state.yawVel = Math.min(0, state.yawVel) * 0.5;
  } else if (state.yaw < -limit) {
    state.yaw = -limit;
    state.yawVel = Math.max(0, state.yawVel) * 0.5;
  }
  if (state.yawTarget === 0 && Math.abs(state.yaw) < 0.0005 && Math.abs(state.yawVel) < 0.001) {
    state.yaw = 0;
    state.yawVel = 0;
  }

  const bobTarget = walking && !reduceMotion ? 1 : 0;
  state.bobAmp = damp(state.bobAmp, bobTarget, bobTarget ? 4.5 : 9, step);
  if (state.bobAmp < 0.0005 && bobTarget === 0) state.bobAmp = 0;
  if (state.bobAmp > 0) state.bobPhase += step * 10.6;
  if (state.bobPhase > Math.PI * 2000) state.bobPhase -= Math.PI * 2000;

  const amp = state.bobAmp;
  if (amp === 0) {
    state.bobX = 0;
    state.bobY = 0;
    state.pitch = 0;
    state.roll = 0;
  } else {
    const phase = state.bobPhase;
    state.bobX = Math.sin(phase) * 0.016 * amp;
    state.bobY = Math.sin(phase * 2 + 0.4) * 0.02 * amp;
    state.pitch = Math.sin(phase * 2 + 1.1) * 0.0022 * amp;
    state.roll = Math.sin(phase) * 0.0035 * amp;
  }
  return state;
}
